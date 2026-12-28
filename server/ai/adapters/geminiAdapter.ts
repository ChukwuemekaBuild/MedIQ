import { GoogleGenAI } from "@google/genai";
import type {
  AiCitation,
  AiUnifiedRequest,
  AiUnifiedResponse,
  ProviderConnectivityResult,
  StoredProviderConfig,
} from "../types";
import { redactSecretFromText } from "../security";
import {
  ProviderAdapter,
  ProviderRequestError,
  extractRetryAfterFromText,
  isRateLimitText,
  isTimeoutError,
  isTransientHttpError,
  withTimeout,
} from "./base";

const clientCache = new Map<string, GoogleGenAI>();

function getGeminiClient(apiKey: string): GoogleGenAI {
  let cached = clientCache.get(apiKey);
  if (!cached) {
    cached = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
    if (clientCache.size > 5) {
      const oldest = clientCache.keys().next().value;
      if (oldest) clientCache.delete(oldest);
    }
    clientCache.set(apiKey, cached);
  }
  return cached;
}

function extractCitations(interaction: any): AiCitation[] {
  const seen = new Set<string>();
  const out: AiCitation[] = [];
  const today = new Date().toISOString().split("T")[0];
  for (const step of interaction?.steps ?? []) {
    if (step?.type === "model_output") {
      for (const block of step.content ?? []) {
        if (block?.type === "text") {
          for (const ann of block.annotations ?? []) {
            if (ann?.type === "url_citation" && ann?.url && /^https?:\/\//i.test(ann.url)) {
              if (!seen.has(ann.url)) {
                seen.add(ann.url);
                out.push({
                  title: ann.title || ann.url,
                  url: ann.url,
                  accessedAt: today,
                });
              }
            }
          }
        }
      }
    }
  }
  return out;
}

function mapInput(input: AiUnifiedRequest["input"]): any {
  if (typeof input === "string") return input;
  return input.map((part) => {
    if (part.type === "image") {
      return {
        type: "image",
        mime_type: part.mimeType || "image/jpeg",
        data: part.base64Data || "",
      };
    }
    if (part.type === "document") {
      return {
        type: "document",
        mime_type: part.mimeType || "application/pdf",
        data: part.base64Data || "",
      };
    }
    return { type: "text", text: part.text || "" };
  });
}

function getErrorDetails(err: any): { status: number; text: string } {
  const rawStatus = Number(err?.status || err?.code || err?.cause?.status || 0);
  const status = Number.isFinite(rawStatus) && rawStatus >= 100 && rawStatus < 600 ? rawStatus : 500;
  const text = [
    err?.message,
    typeof err?.body === "string" ? err.body : "",
    err?.cause?.message,
  ]
    .filter(Boolean)
    .join(" ");
  return { status, text };
}

export const geminiAdapter: ProviderAdapter = {
  kind: "gemini",

  async execute(
    provider: StoredProviderConfig,
    apiKey: string,
    request: AiUnifiedRequest
  ): Promise<AiUnifiedResponse> {
    const start = Date.now();
    const client = getGeminiClient(apiKey);

    const payload: Record<string, any> = {
      model: request.model,
      store: false,
      input: mapInput(request.input),
    };

    if (request.systemInstruction) {
      payload.system_instruction = request.systemInstruction;
    }
    if (request.enableSearch) {
      payload.tools = [{ type: "google_search" }];
    }
    if (request.thinkingLevel) {
      const safeLevel =
        request.model === "gemini-3.5-flash-lite" && request.thinkingLevel === "xhigh"
          ? "high"
          : request.thinkingLevel;
      payload.generation_config = { thinking_level: safeLevel };
    }
    if (request.jsonSchema?.schema) {
      payload.response_format = {
        type: "text",
        mime_type: "application/json",
        schema: request.jsonSchema.schema,
      };
    }

    const attemptTimeoutMs = Math.max(1000, request.timeoutMs || provider.requestSettings.timeoutMs || 16_000);

    try {
      const interaction: any = await withTimeout(
        client.interactions.create(payload as any, {
          retries: { strategy: "none" },
          timeout_ms: attemptTimeoutMs,
        } as any),
        attemptTimeoutMs + 250,
        `Gemini (${request.model})`
      );
      const usage = interaction?.usage || interaction?.usageMetadata || {};
      const inputTokens = Number(usage.input_tokens ?? usage.promptTokenCount ?? usage.prompt_tokens) || undefined;
      const outputTokens = Number(usage.output_tokens ?? usage.candidatesTokenCount ?? usage.completion_tokens) || undefined;
      const totalTokens =
        Number(usage.total_tokens ?? usage.totalTokenCount) ||
        (inputTokens !== undefined && outputTokens !== undefined ? inputTokens + outputTokens : undefined);

      return {
        text: interaction?.output_text || "",
        citations: extractCitations(interaction),
        inputTokens,
        outputTokens,
        totalTokens,
        latencyMs: Date.now() - start,
        rawSteps: Array.isArray(interaction?.steps) ? interaction.steps : [],
      };
    } catch (err: any) {
      const { status, text } = getErrorDetails(err);
      const safeText = redactSecretFromText(text, apiKey);
      const timeoutHit = isTimeoutError(err) || status === 504 || status === 408;
      const isRL = !timeoutHit && isRateLimitText(status, safeText);
      const isAuth = !timeoutHit && (status === 401 || status === 403);
      const finalStatus = timeoutHit ? 504 : isRL ? 429 : status;
      throw new ProviderRequestError({
        message: timeoutHit
          ? `Gemini (${request.model}) timed out after ${Math.max(1, Math.round(attemptTimeoutMs / 1000))}s.`
          : safeText || `Gemini (${request.model}) request failed.`,
        status: finalStatus,
        providerId: provider.id,
        model: request.model,
        retryAfter: timeoutHit ? undefined : extractRetryAfterFromText(safeText),
        isRateLimit: isRL,
        isAuthError: isAuth,
        isTimeout: timeoutHit,
        isRetryable: !timeoutHit && !isRL && !isAuth && isTransientHttpError(finalStatus, safeText),
      });
    }
  },

  async testConnectivity(
    provider: StoredProviderConfig,
    apiKey: string,
    model?: string
  ): Promise<ProviderConnectivityResult> {
    const testedModel = model || provider.defaultModel || "gemini-3.5-flash-lite";
    const checkedAt = new Date().toISOString();
    const start = Date.now();
    try {
      await this.execute(provider, apiKey, {
        model: testedModel,
        input: "Respond with OK.",
        thinkingLevel: "low",
        timeoutMs: 15_000,
      });
      return {
        ok: true,
        status: "connection_tested",
        latencyMs: Date.now() - start,
        message: `Connected to Google Gemini Free Tier (${testedModel}).`,
        testedModel,
        availableModels: provider.models.map((m) => m.id),
        checkedAt,
      };
    } catch (err: any) {
      const isRL = err instanceof ProviderRequestError && err.isRateLimit;
      return {
        ok: false,
        status: isRL ? "quota_exhausted" : "temporarily_unavailable",
        latencyMs: Date.now() - start,
        message: err?.message || "Failed to reach Google Gemini API.",
        testedModel,
        availableModels: provider.models.map((m) => m.id),
        checkedAt,
      };
    }
  },
};
