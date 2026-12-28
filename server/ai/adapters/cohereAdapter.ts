import type {
  AiUnifiedRequest,
  AiUnifiedResponse,
  ProviderConnectivityResult,
  StoredProviderConfig,
} from "../types";
import { redactSecretFromText, validateSafeEndpointUrl } from "../security";
import { safeFetchJson } from "./openaiCompatibleAdapter";
import {
  ProviderAdapter,
  ProviderRequestError,
  extractRetryAfterFromText,
  isRateLimitText,
  isTimeoutError,
  isTransientHttpError,
} from "./base";

function buildCohereMessages(request: AiUnifiedRequest): { role: string; content: string }[] {
  const messages: { role: string; content: string }[] = [];
  let sysText = request.systemInstruction || "";
  if (request.jsonSchema?.schema) {
    sysText = `${sysText}\n\nIMPORTANT: Return ONLY valid JSON matching this schema (no markdown fences, no commentary):\n${JSON.stringify(request.jsonSchema.schema)}`.trim();
  }
  if (sysText) messages.push({ role: "system", content: sysText });

  if (typeof request.input === "string") {
    messages.push({ role: "user", content: request.input });
  } else {
    const textParts = request.input
      .filter((p) => p.type === "text" && p.text)
      .map((p) => p.text!)
      .join("\n\n");
    if (!textParts && request.input.some((p) => p.type !== "text")) {
      throw new ProviderRequestError({
        message: "This Cohere text model does not support raw image or PDF uploads.",
        status: 400,
        providerId: "cohere",
        model: request.model,
      });
    }
    messages.push({ role: "user", content: textParts });
  }
  return messages;
}

export const cohereAdapter: ProviderAdapter = {
  kind: "cohere_v2",

  async execute(
    provider: StoredProviderConfig,
    apiKey: string,
    request: AiUnifiedRequest
  ): Promise<AiUnifiedResponse> {
    const start = Date.now();
    const url = "https://api.cohere.com/v2/chat";
    const check = await validateSafeEndpointUrl(url, "api.cohere.com");
    if (!check.ok || !check.normalizedUrl) {
      throw new ProviderRequestError({
        message: check.error || "Cohere endpoint blocked.",
        status: 400,
        providerId: provider.id,
        model: request.model,
      });
    }

    const body: Record<string, any> = {
      model: request.model,
      messages: buildCohereMessages(request),
    };
    if (request.temperature !== undefined || provider.requestSettings.temperature !== undefined) {
      body.temperature = request.temperature ?? provider.requestSettings.temperature;
    }
    if (request.maxTokens || provider.requestSettings.maxTokens) {
      body.max_tokens = request.maxTokens ?? provider.requestSettings.maxTokens;
    }
    if (request.jsonSchema?.schema && request.jsonSchema.schema.type !== "array") {
      body.response_format = { type: "json_object" };
    }

    const attemptTimeoutMs = Math.max(1000, request.timeoutMs || provider.requestSettings.timeoutMs || 16_000);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), attemptTimeoutMs);
    try {
      const resp = await fetch(check.normalizedUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
        redirect: "manual",
      });
      const retryAfter = resp.headers.get("retry-after") || undefined;
      const rawText = await resp.text();
      let json: any = null;
      try {
        json = rawText ? JSON.parse(rawText) : null;
      } catch {
        json = null;
      }

      if (!resp.ok) {
        const msg = redactSecretFromText(
          json?.message || rawText.slice(0, 350) || `HTTP ${resp.status}`,
          apiKey
        );
        const timeoutHit = resp.status === 504 || resp.status === 408;
        const isRL = !timeoutHit && isRateLimitText(resp.status, msg);
        const isAuth = !timeoutHit && (resp.status === 401 || resp.status === 403);
        throw new ProviderRequestError({
          message: `Cohere (${request.model}): ${msg}`,
          status: isRL ? 429 : resp.status,
          providerId: provider.id,
          model: request.model,
          retryAfter: timeoutHit ? undefined : retryAfter || extractRetryAfterFromText(msg),
          isRateLimit: isRL,
          isAuthError: isAuth,
          isTimeout: timeoutHit,
          isRetryable: !timeoutHit && !isRL && !isAuth && isTransientHttpError(resp.status, msg),
        });
      }

      const contentArr = json?.message?.content;
      const text = Array.isArray(contentArr)
        ? contentArr.map((c: any) => c?.text || "").join("")
        : typeof contentArr === "string"
        ? contentArr
        : "";
      const tokens = json?.usage?.tokens || json?.usage?.billed_units || {};
      const inputTokens = Number(tokens.input_tokens) || undefined;
      const outputTokens = Number(tokens.output_tokens) || undefined;
      return {
        text,
        citations: [],
        inputTokens,
        outputTokens,
        totalTokens:
          inputTokens !== undefined && outputTokens !== undefined ? inputTokens + outputTokens : undefined,
        latencyMs: Date.now() - start,
      };
    } catch (err: any) {
      if (err instanceof ProviderRequestError) throw err;
      const timeoutHit = isTimeoutError(err);
      throw new ProviderRequestError({
        message: redactSecretFromText(
          timeoutHit
            ? `Cohere (${request.model}) timed out after ${Math.max(1, Math.round(attemptTimeoutMs / 1000))}s.`
            : err?.message || "Cohere request failed.",
          apiKey
        ),
        status: timeoutHit ? 504 : 502,
        providerId: provider.id,
        model: request.model,
        isTimeout: timeoutHit,
        isRetryable: !timeoutHit,
      });
    } finally {
      clearTimeout(timer);
    }
  },

  async testConnectivity(
    provider: StoredProviderConfig,
    apiKey: string,
    model?: string
  ): Promise<ProviderConnectivityResult> {
    const checkedAt = new Date().toISOString();
    const testedModel = model || provider.defaultModel || "command-r7b-12-2024";
    const start = Date.now();
    try {
      const mResp = await safeFetchJson(
        "https://api.cohere.com/v1/models",
        {
          method: "GET",
          headers: { Authorization: `Bearer ${apiKey}` },
        },
        10_000,
        "api.cohere.com"
      );
      if (mResp.status === 401 || mResp.status === 403) {
        return {
          ok: false,
          status: "temporarily_unavailable",
          latencyMs: Date.now() - start,
          message: `Cohere authentication failed (HTTP ${mResp.status}). Check your Cohere API key.`,
          testedModel,
          checkedAt,
        };
      }
      let availableModels: string[] | undefined;
      if (mResp.ok && Array.isArray(mResp.json?.models)) {
        availableModels = mResp.json.models
          .map((m: any) => String(m?.name || ""))
          .filter(Boolean)
          .slice(0, 80);
      }
      await this.execute(provider, apiKey, {
        model: testedModel,
        input: "Respond with OK.",
        maxTokens: 12,
        temperature: 0,
        timeoutMs: 15_000,
      });
      const isTestingOnly = provider.freeEligibility.restrictedToTesting;
      return {
        ok: true,
        status: isTestingOnly ? "restricted_to_testing" : "connection_tested",
        latencyMs: Date.now() - start,
        message: isTestingOnly
          ? `Connected to Cohere (${testedModel}). Provider is currently restricted to non-production testing only.`
          : `Connected to Cohere (${testedModel}). Respect free trial limits (20 RPM, 1,000 calls/month).`,
        testedModel,
        availableModels,
        checkedAt,
      };
    } catch (err: any) {
      const isRL = err instanceof ProviderRequestError && err.isRateLimit;
      return {
        ok: false,
        status: isRL ? "quota_exhausted" : "temporarily_unavailable",
        latencyMs: Date.now() - start,
        message: redactSecretFromText(err?.message || "Failed to verify Cohere connection.", apiKey),
        testedModel,
        checkedAt,
      };
    }
  },
};
