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
  isTimeoutError,
  isTransientHttpError,
} from "./base";

function buildCloudflareMessages(request: AiUnifiedRequest): { role: string; content: string }[] {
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
        message: "Cloudflare Workers AI text models do not accept raw images or PDFs via this route.",
        status: 400,
        providerId: "cloudflare",
        model: request.model,
      });
    }
    messages.push({ role: "user", content: textParts });
  }
  return messages;
}

function getAccountId(provider: StoredProviderConfig): string {
  return (
    provider.accountId?.trim() ||
    (provider.envAccountIdName ? process.env[provider.envAccountIdName]?.trim() : "") ||
    ""
  );
}

export const cloudflareAdapter: ProviderAdapter = {
  kind: "cloudflare_workers_ai",

  async execute(
    provider: StoredProviderConfig,
    apiToken: string,
    request: AiUnifiedRequest
  ): Promise<AiUnifiedResponse> {
    const start = Date.now();
    const accountId = getAccountId(provider);
    if (!accountId || !/^[a-f0-9]{16,64}$/i.test(accountId)) {
      throw new ProviderRequestError({
        message: "Cloudflare Workers AI requires a valid Account ID alongside the API token.",
        status: 400,
        providerId: provider.id,
        model: request.model,
      });
    }
    const modelPath = String(request.model || "").trim();
    if (!modelPath.startsWith("@cf/")) {
      throw new ProviderRequestError({
        message: `Cloudflare Workers AI model must start with "@cf/" (got "${modelPath}").`,
        status: 400,
        providerId: provider.id,
        model: modelPath,
      });
    }

    const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${modelPath}`;
    const check = await validateSafeEndpointUrl(url, "api.cloudflare.com");
    if (!check.ok || !check.normalizedUrl) {
      throw new ProviderRequestError({
        message: check.error || "Cloudflare endpoint blocked.",
        status: 400,
        providerId: provider.id,
        model: modelPath,
      });
    }

    const body: Record<string, any> = {
      messages: buildCloudflareMessages(request),
    };
    if (request.maxTokens || provider.requestSettings.maxTokens) {
      body.max_tokens = request.maxTokens ?? provider.requestSettings.maxTokens;
    }
    if (request.temperature !== undefined || provider.requestSettings.temperature !== undefined) {
      body.temperature = request.temperature ?? provider.requestSettings.temperature;
    }

    const attemptTimeoutMs = Math.max(1000, request.timeoutMs || provider.requestSettings.timeoutMs || 16_000);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), attemptTimeoutMs);
    try {
      const resp = await fetch(check.normalizedUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiToken}`,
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

      if (!resp.ok || json?.success === false) {
        const cfErr = redactSecretFromText(
          json?.errors?.[0]?.message || json?.messages?.[0]?.message || rawText.slice(0, 350) || `HTTP ${resp.status}`,
          apiToken
        );
        const timeoutHit = resp.status === 504 || resp.status === 408;
        const isRL = !timeoutHit && (isRateLimitText(resp.status, cfErr) || /neuron|daily.*limit|quota/i.test(cfErr));
        const isAuth = !timeoutHit && (resp.status === 401 || resp.status === 403);
        const finalStatus = isRL ? 429 : resp.status || 502;
        throw new ProviderRequestError({
          message: `Cloudflare Workers AI (${modelPath}): ${cfErr}`,
          status: finalStatus,
          providerId: provider.id,
          model: modelPath,
          retryAfter: timeoutHit ? undefined : retryAfter || extractRetryAfterFromText(cfErr),
          isRateLimit: isRL,
          isAuthError: isAuth,
          isTimeout: timeoutHit,
          isRetryable: !timeoutHit && !isRL && !isAuth && isTransientHttpError(finalStatus, cfErr),
        });
      }

      const result = json?.result || {};
      const text =
        typeof result.response === "string"
          ? result.response
          : typeof result === "string"
          ? result
          : result?.choices?.[0]?.message?.content || "";
      const usage = result?.usage || {};
      const inputTokens = Number(usage.prompt_tokens) || undefined;
      const outputTokens = Number(usage.completion_tokens) || undefined;
      return {
        text,
        citations: [],
        inputTokens,
        outputTokens,
        totalTokens:
          Number(usage.total_tokens) ||
          (inputTokens !== undefined && outputTokens !== undefined ? inputTokens + outputTokens : undefined),
        latencyMs: Date.now() - start,
      };
    } catch (err: any) {
      if (err instanceof ProviderRequestError) throw err;
      const timeoutHit = isTimeoutError(err);
      throw new ProviderRequestError({
        message: redactSecretFromText(
          timeoutHit
            ? `Cloudflare Workers AI (${modelPath}) timed out after ${Math.max(1, Math.round(attemptTimeoutMs / 1000))}s.`
            : err?.message || "Cloudflare Workers AI request failed.",
          apiToken
        ),
        status: timeoutHit ? 504 : 502,
        providerId: provider.id,
        model: modelPath,
        isTimeout: timeoutHit,
        isRetryable: !timeoutHit,
      });
    } finally {
      clearTimeout(timer);
    }
  },

  async testConnectivity(
    provider: StoredProviderConfig,
    apiToken: string,
    model?: string
  ): Promise<ProviderConnectivityResult> {
    const checkedAt = new Date().toISOString();
    const testedModel = model || provider.defaultModel || "@cf/meta/llama-3.1-8b-instruct";
    const start = Date.now();
    const accountId = getAccountId(provider);
    if (!accountId) {
      return {
        ok: false,
        status: "not_configured",
        latencyMs: 0,
        message: "Cloudflare Account ID is required alongside the API token.",
        testedModel,
        checkedAt,
      };
    }
    try {
      await this.execute(provider, apiToken, {
        model: testedModel,
        input: "Respond with OK.",
        maxTokens: 12,
        temperature: 0,
        timeoutMs: 15_000,
      });
      return {
        ok: true,
        status: "connection_tested",
        latencyMs: Date.now() - start,
        message: `Connected to Cloudflare Workers AI (${testedModel}) within free daily neuron allowance.`,
        testedModel,
        checkedAt,
      };
    } catch (err: any) {
      const isRL = err instanceof ProviderRequestError && err.isRateLimit;
      return {
        ok: false,
        status: isRL ? "quota_exhausted" : "temporarily_unavailable",
        latencyMs: Date.now() - start,
        message: err?.message || "Failed to connect to Cloudflare Workers AI.",
        testedModel,
        checkedAt,
      };
    }
  },
};
