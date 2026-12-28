import type {
  AiUnifiedRequest,
  AiUnifiedResponse,
  ProviderConnectivityResult,
  StoredProviderConfig,
} from "../types";
import { redactSecretFromText, validateSafeEndpointUrl } from "../security";
import {
  ProviderAdapter,
  ProviderRequestError,
  extractRetryAfterFromText,
  isRateLimitText,
} from "./base";

const BUILTIN_HOSTS: Record<string, string> = {
  groq: "api.groq.com",
  openrouter: "openrouter.ai",
  sambanova: "api.sambanova.ai",
  nvidia: "integrate.api.nvidia.com",
  zai: "api.z.ai",
};

function buildMessages(request: AiUnifiedRequest): any[] {
  const messages: any[] = [];
  let sysText = request.systemInstruction || "";
  if (request.jsonSchema?.schema) {
    sysText = `${sysText}\n\nIMPORTANT: Return ONLY valid JSON matching this schema (no markdown fences, no commentary):\n${JSON.stringify(request.jsonSchema.schema)}`.trim();
  }
  if (sysText) {
    messages.push({ role: "system", content: sysText });
  }

  if (typeof request.input === "string") {
    messages.push({ role: "user", content: request.input });
  } else {
    const content: any[] = [];
    for (const part of request.input) {
      if (part.type === "text") {
        content.push({ type: "text", text: part.text || "" });
      } else if (part.type === "image") {
        const mime = part.mimeType || "image/jpeg";
        content.push({
          type: "image_url",
          image_url: { url: `data:${mime};base64,${part.base64Data || ""}` },
        });
      } else if (part.type === "document") {
        throw new ProviderRequestError({
          message: "Direct PDF document input is not supported by this provider adapter.",
          status: 400,
          providerId: "openai_compatible",
          model: request.model,
          isRetryable: false,
        });
      }
    }
    messages.push({ role: "user", content });
  }

  return messages;
}

function getSafeBaseUrlHost(provider: StoredProviderConfig): string | undefined {
  return BUILTIN_HOSTS[provider.id];
}

function getProviderHeaders(provider: StoredProviderConfig, apiKey: string): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${apiKey}`,
  };
  if (provider.id === "openrouter") {
    headers["X-Title"] = "MedIQ Learning Platform";
  }
  return headers;
}

export async function safeFetchJson(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  allowBuiltInHost?: string
): Promise<{ status: number; ok: boolean; json: any; rawText: string; retryAfter?: string }> {
  const check = await validateSafeEndpointUrl(url, allowBuiltInHost);
  if (!check.ok || !check.normalizedUrl) {
    throw new Error(check.error || "Endpoint URL blocked by security policy.");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(check.normalizedUrl, {
      ...init,
      signal: controller.signal,
      redirect: "manual",
    });

    if (resp.status >= 300 && resp.status < 400) {
      throw new Error(`Provider endpoint redirected unexpectedly (HTTP ${resp.status}).`);
    }

    const retryAfter = resp.headers.get("retry-after") || undefined;
    const rawText = await resp.text();
    if (rawText.length > 8 * 1024 * 1024) {
      throw new Error("Provider response exceeded maximum allowed size.");
    }
    let json: any = null;
    try {
      json = rawText ? JSON.parse(rawText) : null;
    } catch {
      json = null;
    }
    return { status: resp.status, ok: resp.ok, json, rawText, retryAfter };
  } finally {
    clearTimeout(timer);
  }
}

export const openaiCompatibleAdapter: ProviderAdapter = {
  kind: "openai_compatible",

  async execute(
    provider: StoredProviderConfig,
    apiKey: string,
    request: AiUnifiedRequest
  ): Promise<AiUnifiedResponse> {
    const start = Date.now();
    const baseUrl = String(provider.baseUrl || "").replace(/\/+$/, "");
    if (!baseUrl) {
      throw new ProviderRequestError({
        message: `${provider.displayName} is missing an API endpoint URL.`,
        status: 400,
        providerId: provider.id,
        model: request.model,
      });
    }

    // Hard OpenRouter free-only check right at the adapter boundary too
    if (provider.id === "openrouter" && request.model !== "openrouter/free" && !request.model.endsWith(":free")) {
      throw new ProviderRequestError({
        message: `Blocked by FREE-ONLY MODE: OpenRouter model "${request.model}" does not have the :free suffix.`,
        status: 403,
        providerId: provider.id,
        model: request.model,
      });
    }

    const hasImages = Array.isArray(request.input) && request.input.some((p) => p.type === "image");
    if (hasImages && !provider.capabilities.includes("vision")) {
      throw new ProviderRequestError({
        message: `${provider.displayName} does not support image input.`,
        status: 400,
        providerId: provider.id,
        model: request.model,
      });
    }

    const body: Record<string, any> = {
      model: request.model,
      messages: buildMessages(request),
    };

    if (request.temperature !== undefined || provider.requestSettings.temperature !== undefined) {
      body.temperature = request.temperature ?? provider.requestSettings.temperature;
    }
    if (request.maxTokens || provider.requestSettings.maxTokens) {
      body.max_tokens = request.maxTokens ?? provider.requestSettings.maxTokens;
    }
    if (request.jsonSchema?.schema && provider.id !== "nvidia") {
      body.response_format = { type: "json_object" };
    }

    try {
      let resp = await safeFetchJson(
        `${baseUrl}/chat/completions`,
        {
          method: "POST",
          headers: getProviderHeaders(provider, apiKey),
          body: JSON.stringify(body),
        },
        request.timeoutMs || provider.requestSettings.timeoutMs || 45_000,
        getSafeBaseUrlHost(provider)
      );

      // Some free models reject response_format: { type: "json_object" } even when they emit valid JSON via system instructions.
      if (
        !resp.ok &&
        resp.status === 400 &&
        body.response_format &&
        /response_format|json_object|json mode|unsupported/i.test(
          String(resp.json?.error?.message || resp.json?.message || resp.rawText || "")
        )
      ) {
        delete body.response_format;
        resp = await safeFetchJson(
          `${baseUrl}/chat/completions`,
          {
            method: "POST",
            headers: getProviderHeaders(provider, apiKey),
            body: JSON.stringify(body),
          },
          request.timeoutMs || provider.requestSettings.timeoutMs || 45_000,
          getSafeBaseUrlHost(provider)
        );
      }

      if (!resp.ok) {
        const errMsg = redactSecretFromText(
          resp.json?.error?.message ||
            resp.json?.message ||
            resp.rawText.slice(0, 400) ||
            `HTTP ${resp.status}`,
          apiKey
        );
        const isRL = isRateLimitText(resp.status, errMsg);
        const isAuth = resp.status === 401 || resp.status === 403;
        throw new ProviderRequestError({
          message: `${provider.displayName} (${request.model}): ${errMsg}`,
          status: isRL ? 429 : resp.status,
          providerId: provider.id,
          model: request.model,
          retryAfter: resp.retryAfter || extractRetryAfterFromText(errMsg),
          isRateLimit: isRL,
          isAuthError: isAuth,
          isRetryable: !isRL && !isAuth && resp.status >= 500,
        });
      }

      const choice = resp.json?.choices?.[0];
      const rawContent = choice?.message?.content;
      const text =
        typeof rawContent === "string"
          ? rawContent
          : Array.isArray(rawContent)
          ? rawContent.map((c: any) => (typeof c === "string" ? c : c?.text || "")).join("")
          : "";

      const usage = resp.json?.usage || {};
      const inputTokens = Number(usage.prompt_tokens) || undefined;
      const outputTokens = Number(usage.completion_tokens) || undefined;
      const totalTokens =
        Number(usage.total_tokens) ||
        (inputTokens !== undefined && outputTokens !== undefined ? inputTokens + outputTokens : undefined);

      return {
        text,
        citations: [],
        inputTokens,
        outputTokens,
        totalTokens,
        latencyMs: Date.now() - start,
      };
    } catch (err: any) {
      if (err instanceof ProviderRequestError) throw err;
      const msg = redactSecretFromText(
        err?.name === "AbortError"
          ? `${provider.displayName} (${request.model}) timed out.`
          : err?.message || `Failed to call ${provider.displayName}.`,
        apiKey
      );
      throw new ProviderRequestError({
        message: msg,
        status: err?.name === "AbortError" ? 504 : 502,
        providerId: provider.id,
        model: request.model,
        isRetryable: true,
      });
    }
  },

  async testConnectivity(
    provider: StoredProviderConfig,
    apiKey: string,
    model?: string
  ): Promise<ProviderConnectivityResult> {
    const testedModel = model || provider.defaultModel || provider.models[0]?.id || "";
    const checkedAt = new Date().toISOString();
    const baseUrl = String(provider.baseUrl || "").replace(/\/+$/, "");
    const start = Date.now();

    if (!baseUrl) {
      return {
        ok: false,
        status: "not_configured",
        latencyMs: 0,
        message: "API endpoint base URL is missing.",
        testedModel,
        checkedAt,
      };
    }

    let availableModels: string[] | undefined;
    try {
      const modelsResp = await safeFetchJson(
        `${baseUrl}/models`,
        {
          method: "GET",
          headers: getProviderHeaders(provider, apiKey),
        },
        10_000,
        getSafeBaseUrlHost(provider)
      );
      if (modelsResp.status === 401 || modelsResp.status === 403) {
        return {
          ok: false,
          status: "temporarily_unavailable",
          latencyMs: Date.now() - start,
          message: `Authentication rejected by ${provider.displayName} (HTTP ${modelsResp.status}). Check your API key.`,
          testedModel,
          checkedAt,
        };
      }
      if (modelsResp.ok && Array.isArray(modelsResp.json?.data)) {
        availableModels = modelsResp.json.data
          .map((m: any) => String(m?.id || "").trim())
          .filter(Boolean)
          .filter((id: string) =>
            provider.id === "openrouter" ? id === "openrouter/free" || id.endsWith(":free") : true
          )
          .slice(0, 100);
      }
    } catch (err: any) {
      if (/blocked|not allowed|HTTPS|credentials|redirected|DNS/i.test(err?.message || "")) {
        return {
          ok: false,
          status: "temporarily_unavailable",
          latencyMs: Date.now() - start,
          message: err.message,
          testedModel,
          checkedAt,
        };
      }
    }

    if (!testedModel) {
      return {
        ok: false,
        status: "free_unverified",
        latencyMs: Date.now() - start,
        message: "Select a verified free model before running a connectivity test.",
        testedModel: "",
        availableModels,
        checkedAt,
      };
    }

    try {
      await this.execute(provider, apiKey, {
        model: testedModel,
        input: "Respond with OK.",
        maxTokens: 16,
        temperature: 0,
        timeoutMs: 15_000,
      });
      const isTestingOnly = provider.freeEligibility.restrictedToTesting;
      return {
        ok: true,
        status: isTestingOnly ? "restricted_to_testing" : "connection_tested",
        latencyMs: Date.now() - start,
        message: isTestingOnly
          ? `Connected to ${provider.displayName} (${testedModel}). Provider is restricted to non-production testing only per its free-tier terms.`
          : `Connected to ${provider.displayName} (${testedModel}).`,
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
        message: err?.message || `Failed to verify ${provider.displayName} (${testedModel}).`,
        testedModel,
        availableModels,
        checkedAt,
      };
    }
  },
};
