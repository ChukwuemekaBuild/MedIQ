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

const BUILTIN_HOSTS: Record<string, string> = {
  groq: "api.groq.com",
  openrouter: "openrouter.ai",
  nvidia: "integrate.api.nvidia.com",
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

const GROQ_DEFAULT_SPEC = {
  contextWindow: 8_192,
  maxCompletionTokens: 2_048,
  freeTpmLimit: 6_000,
  defaultMaxTokens: 1_024,
  maxCeiling: 1_500,
  minStructuredTokens: 450,
};

interface GroqModelSpec {
  contextWindow: number;
  maxCompletionTokens: number;
  freeTpmLimit: number;
  defaultMaxTokens: number;
  maxCeiling: number;
  minStructuredTokens: number;
}

const GROQ_MODEL_SPECS: Record<string, GroqModelSpec> = {
  "qwen/qwen3.8-27b": {
    contextWindow: 131_072,
    maxCompletionTokens: 16_384,
    freeTpmLimit: 8_000,
    defaultMaxTokens: 900,
    maxCeiling: 950,
    minStructuredTokens: 420,
  },
  "openai/gpt-oss-20b": {
    contextWindow: 131_072,
    maxCompletionTokens: 65_536,
    freeTpmLimit: 8_000,
    defaultMaxTokens: 1_200,
    maxCeiling: 1_500,
    minStructuredTokens: 550,
  },
  "openai/gpt-oss-120b": {
    contextWindow: 131_072,
    maxCompletionTokens: 65_536,
    freeTpmLimit: 8_000,
    defaultMaxTokens: 1_200,
    maxCeiling: 1_500,
    minStructuredTokens: 550,
  },
};

interface TokenBudgetState {
  limitTokens: number;
  remainingTokens: number;
  resetAt: number;
}

const providerTokenBudgets = new Map<string, TokenBudgetState>();

function parseShortResetDurationMs(raw: string | null | undefined): number {
  if (!raw) return 60_000;
  let ms = 0;
  const h = raw.match(/(\d+(?:\.\d+)?)h/i);
  const m = raw.match(/(\d+(?:\.\d+)?)m(?!s)/i);
  const msPart = raw.match(/(\d+(?:\.\d+)?)ms/i);
  const s = raw.match(/(\d+(?:\.\d+)?)s/i);
  if (h) ms += parseFloat(h[1]) * 3_600_000;
  if (m) ms += parseFloat(m[1]) * 60_000;
  if (msPart) ms += parseFloat(msPart[1]);
  if (s) ms += parseFloat(s[1]) * 1_000;
  if (ms <= 0 && /^\d+$/.test(raw.trim())) ms = Number(raw.trim()) * 1_000;
  return ms > 0 ? Math.min(ms, 120_000) : 60_000;
}

function recordTokenBudgetHeaders(providerId: string, headers: Headers) {
  const limitRaw = headers.get("x-ratelimit-limit-tokens");
  const remRaw = headers.get("x-ratelimit-remaining-tokens");
  const resetRaw = headers.get("x-ratelimit-reset-tokens");
  const limitTokens = Number(limitRaw);
  const remainingTokens = Number(remRaw);
  if (Number.isFinite(limitTokens) && limitTokens > 0 && Number.isFinite(remainingTokens) && remainingTokens >= 0) {
    providerTokenBudgets.set(providerId, {
      limitTokens,
      remainingTokens,
      resetAt: Date.now() + parseShortResetDurationMs(resetRaw),
    });
  }
}

export function clearProviderTokenBudget(providerId?: string) {
  if (!providerId) providerTokenBudgets.clear();
  else providerTokenBudgets.delete(providerId);
}

function estimateMessagesPromptTokens(messages: any[]): number {
  let chars = 0;
  for (const m of messages) {
    if (typeof m?.content === "string") {
      chars += m.content.length;
    } else if (Array.isArray(m?.content)) {
      for (const part of m.content) {
        if (typeof part?.text === "string") chars += part.text.length;
        else if (part?.type === "image_url") chars += 1_200;
      }
    }
  }
  return Math.ceil(chars / 3.2) + messages.length * 8 + 32;
}

function resolveGroqMaxTokens(params: {
  model: string;
  messages: any[];
  requestedMaxTokens?: number;
  isStructuredJson: boolean;
}): { ok: true; maxTokens: number } | { ok: false; retryAfter: string; reason: string } {
  const spec = GROQ_MODEL_SPECS[params.model] || GROQ_DEFAULT_SPEC;
  const estimatedPromptTokens = estimateMessagesPromptTokens(params.messages);
  const contextHeadroom = spec.contextWindow - estimatedPromptTokens - 128;

  if (contextHeadroom < 64) {
    return {
      ok: false,
      retryAfter: "5s",
      reason: `Prompt (~${estimatedPromptTokens} tokens) exceeds safe context headroom for Groq (${params.model}).`,
    };
  }

  const now = Date.now();
  const tracked = providerTokenBudgets.get("groq");
  const effectiveTpmLimit = tracked && tracked.limitTokens > 0 ? Math.min(spec.freeTpmLimit, tracked.limitTokens) : spec.freeTpmLimit;
  const remainingWindowTokens =
    tracked && tracked.resetAt > now ? tracked.remainingTokens : effectiveTpmLimit;
  const tpmHeadroom = remainingWindowTokens - estimatedPromptTokens - 120;

  const requested =
    params.requestedMaxTokens && params.requestedMaxTokens > 0
      ? Math.round(params.requestedMaxTokens)
      : spec.defaultMaxTokens;
  const desired = Math.min(requested, spec.maxCeiling, spec.maxCompletionTokens);
  const minRequired = params.isStructuredJson
    ? Math.min(desired, spec.minStructuredTokens)
    : Math.min(desired, 64);

  if (tpmHeadroom < minRequired) {
    const resetWaitSec =
      tracked && tracked.resetAt > now ? Math.max(2, Math.ceil((tracked.resetAt - now) / 1000)) : 20;
    return {
      ok: false,
      retryAfter: `${resetWaitSec}s`,
      reason: `Groq (${params.model}) free-tier token headroom (${Math.max(0, tpmHeadroom)} tokens left after ~${estimatedPromptTokens} prompt tokens) is below the ${minRequired} tokens required.`,
    };
  }

  const safeTokens = Math.max(minRequired, Math.min(desired, contextHeadroom, tpmHeadroom));
  return { ok: true, maxTokens: safeTokens };
}

export async function safeFetchJson(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  allowBuiltInHost?: string
): Promise<{
  status: number;
  ok: boolean;
  json: any;
  rawText: string;
  retryAfter?: string;
  headers: Headers;
}> {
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

    const retryAfter =
      resp.headers.get("retry-after") || resp.headers.get("x-ratelimit-reset-tokens") || undefined;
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
    return { status: resp.status, ok: resp.ok, json, rawText, retryAfter, headers: resp.headers };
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

    const messages = buildMessages(request);
    const body: Record<string, any> = {
      model: request.model,
      messages,
    };

    if (request.temperature !== undefined || provider.requestSettings.temperature !== undefined) {
      body.temperature = request.temperature ?? provider.requestSettings.temperature;
    }

    if (provider.id === "groq") {
      const tokenCheck = resolveGroqMaxTokens({
        model: request.model,
        messages,
        requestedMaxTokens: request.maxTokens ?? provider.requestSettings.maxTokens,
        isStructuredJson: Boolean(request.jsonSchema?.schema),
      });
      if (tokenCheck.ok === false) {
        throw new ProviderRequestError({
          message: tokenCheck.reason,
          status: 429,
          providerId: provider.id,
          model: request.model,
          retryAfter: tokenCheck.retryAfter,
          isRateLimit: true,
          isRetryable: false,
        });
      }
      body.max_tokens = tokenCheck.maxTokens;
    } else if (request.maxTokens || provider.requestSettings.maxTokens) {
      body.max_tokens = request.maxTokens ?? provider.requestSettings.maxTokens;
    }

    if (
      request.jsonSchema?.schema &&
      request.jsonSchema.schema.type !== "array" &&
      provider.id !== "nvidia"
    ) {
      body.response_format = { type: "json_object" };
    }

    const attemptTimeoutMs = Math.max(1000, request.timeoutMs || provider.requestSettings.timeoutMs || 16_000);
    const attemptDeadlineAt = start + attemptTimeoutMs;

    try {
      let resp = await safeFetchJson(
        `${baseUrl}/chat/completions`,
        {
          method: "POST",
          headers: getProviderHeaders(provider, apiKey),
          body: JSON.stringify(body),
        },
        attemptTimeoutMs,
        getSafeBaseUrlHost(provider)
      );
      recordTokenBudgetHeaders(provider.id, resp.headers);

      // Some free models reject response_format: { type: "json_object" } even when they emit valid JSON via system instructions.
      const remainingMs = attemptDeadlineAt - Date.now();
      if (
        !resp.ok &&
        resp.status === 400 &&
        body.response_format &&
        remainingMs > 1500 &&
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
          remainingMs,
          getSafeBaseUrlHost(provider)
        );
        recordTokenBudgetHeaders(provider.id, resp.headers);
      }

      if (!resp.ok) {
        const errMsg = redactSecretFromText(
          resp.json?.error?.message ||
            resp.json?.message ||
            resp.rawText.slice(0, 400) ||
            `HTTP ${resp.status}`,
          apiKey
        );
        const timeoutHit = resp.status === 504 || resp.status === 408;
        const isRL = !timeoutHit && isRateLimitText(resp.status, errMsg);
        const isAuth = !timeoutHit && (resp.status === 401 || resp.status === 403);
        throw new ProviderRequestError({
          message: `${provider.displayName} (${request.model}): ${errMsg}`,
          status: isRL ? 429 : resp.status,
          providerId: provider.id,
          model: request.model,
          retryAfter: timeoutHit ? undefined : resp.retryAfter || extractRetryAfterFromText(errMsg),
          isRateLimit: isRL,
          isAuthError: isAuth,
          isTimeout: timeoutHit,
          isRetryable: !timeoutHit && !isRL && !isAuth && isTransientHttpError(resp.status, errMsg),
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
      const timeoutHit = isTimeoutError(err);
      const msg = redactSecretFromText(
        timeoutHit
          ? `${provider.displayName} (${request.model}) timed out after ${Math.max(1, Math.round(attemptTimeoutMs / 1000))}s.`
          : err?.message || `Failed to call ${provider.displayName}.`,
        apiKey
      );
      const nonRetryableLocal = /blocked by security policy|redirected unexpectedly|maximum allowed size/i.test(msg);
      throw new ProviderRequestError({
        message: msg,
        status: timeoutHit ? 504 : 502,
        providerId: provider.id,
        model: request.model,
        isTimeout: timeoutHit,
        isRetryable: !timeoutHit && !nonRetryableLocal,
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
