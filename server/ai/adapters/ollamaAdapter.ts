import type {
  AiUnifiedRequest,
  AiUnifiedResponse,
  ProviderConnectivityResult,
  StoredProviderConfig,
} from "../types";
import { validateOllamaUrl } from "../security";
import { ProviderAdapter, ProviderRequestError } from "./base";

function getBaseUrl(provider: StoredProviderConfig): string {
  return String(provider.baseUrl || process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434")
    .trim()
    .replace(/\/+$/, "");
}

function buildOllamaMessages(request: AiUnifiedRequest): any[] {
  const messages: any[] = [];
  let sysText = request.systemInstruction || "";
  if (request.jsonSchema?.schema) {
    sysText = `${sysText}\n\nIMPORTANT: Return ONLY valid JSON matching this schema (no markdown fences):\n${JSON.stringify(request.jsonSchema.schema)}`.trim();
  }
  if (sysText) messages.push({ role: "system", content: sysText });

  if (typeof request.input === "string") {
    messages.push({ role: "user", content: request.input });
  } else {
    const textParts: string[] = [];
    const images: string[] = [];
    for (const p of request.input) {
      if (p.type === "text" && p.text) textParts.push(p.text);
      else if (p.type === "image" && p.base64Data) images.push(p.base64Data);
      else if (p.type === "document") {
        throw new ProviderRequestError({
          message: "Ollama does not support raw PDF uploads directly; extract text first.",
          status: 400,
          providerId: "ollama",
          model: request.model,
        });
      }
    }
    const msg: Record<string, any> = { role: "user", content: textParts.join("\n\n") };
    if (images.length > 0) msg.images = images;
    messages.push(msg);
  }
  return messages;
}

export const ollamaAdapter: ProviderAdapter = {
  kind: "ollama",

  async execute(
    provider: StoredProviderConfig,
    _apiKey: string,
    request: AiUnifiedRequest
  ): Promise<AiUnifiedResponse> {
    const start = Date.now();
    const check = validateOllamaUrl(getBaseUrl(provider));
    if (!check.ok || !check.normalizedUrl) {
      throw new ProviderRequestError({
        message: check.error || "Invalid Ollama server URL.",
        status: 400,
        providerId: provider.id,
        model: request.model,
      });
    }

    const body: Record<string, any> = {
      model: request.model,
      messages: buildOllamaMessages(request),
      stream: false,
    };
    if (request.jsonSchema?.schema) {
      body.format = "json";
    }
    const options: Record<string, any> = {};
    if (request.temperature !== undefined || provider.requestSettings.temperature !== undefined) {
      options.temperature = request.temperature ?? provider.requestSettings.temperature;
    }
    if (request.maxTokens || provider.requestSettings.maxTokens) {
      options.num_predict = request.maxTokens ?? provider.requestSettings.maxTokens;
    }
    if (Object.keys(options).length > 0) body.options = options;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), request.timeoutMs || provider.requestSettings.timeoutMs || 60_000);
    try {
      const resp = await fetch(`${check.normalizedUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
        redirect: "manual",
      });
      const rawText = await resp.text();
      let json: any = null;
      try {
        json = rawText ? JSON.parse(rawText) : null;
      } catch {
        json = null;
      }
      if (!resp.ok) {
        throw new ProviderRequestError({
          message: `Ollama (${request.model}): ${json?.error || rawText.slice(0, 300) || `HTTP ${resp.status}`}`,
          status: resp.status || 502,
          providerId: provider.id,
          model: request.model,
          isRetryable: resp.status >= 500,
        });
      }
      const text = json?.message?.content || "";
      const inputTokens = Number(json?.prompt_eval_count) || undefined;
      const outputTokens = Number(json?.eval_count) || undefined;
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
      throw new ProviderRequestError({
        message:
          err?.name === "AbortError"
            ? `Ollama (${request.model}) timed out.`
            : `Ollama local server unreachable at ${check.normalizedUrl}. Start Ollama locally or configure a self-hosted URL.`,
        status: 503,
        providerId: provider.id,
        model: request.model,
        isRetryable: false,
      });
    } finally {
      clearTimeout(timer);
    }
  },

  async testConnectivity(
    provider: StoredProviderConfig,
    _apiKey: string,
    model?: string
  ): Promise<ProviderConnectivityResult> {
    const checkedAt = new Date().toISOString();
    const baseUrl = getBaseUrl(provider);
    const testedModel = model || provider.defaultModel || "";
    const start = Date.now();
    const check = validateOllamaUrl(baseUrl);
    if (!check.ok || !check.normalizedUrl) {
      return {
        ok: false,
        status: "not_configured",
        latencyMs: 0,
        message: check.error || "Invalid Ollama URL.",
        testedModel,
        checkedAt,
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
    try {
      const resp = await fetch(`${check.normalizedUrl}/api/tags`, {
        signal: controller.signal,
        redirect: "manual",
      });
      if (!resp.ok) {
        return {
          ok: false,
          status: "temporarily_unavailable",
          latencyMs: Date.now() - start,
          message: `Ollama server responded with HTTP ${resp.status} at ${check.normalizedUrl}.`,
          testedModel,
          checkedAt,
        };
      }
      const data: any = await resp.json().catch(() => null);
      const availableModels: string[] = Array.isArray(data?.models)
        ? data.models.map((m: any) => String(m?.name || m?.model || "")).filter(Boolean)
        : [];
      if (availableModels.length === 0) {
        return {
          ok: false,
          status: "configured",
          latencyMs: Date.now() - start,
          message: `Ollama is running at ${check.normalizedUrl}, but no local models are pulled yet (run e.g. "ollama pull llama3.2:3b").`,
          testedModel,
          availableModels: [],
          checkedAt,
        };
      }
      const targetModel = testedModel && availableModels.includes(testedModel) ? testedModel : availableModels[0];
      return {
        ok: true,
        status: "free_verified",
        latencyMs: Date.now() - start,
        message: `Connected to local Ollama server (${availableModels.length} model(s) installed; active: ${targetModel}). ₦0 external cost.`,
        testedModel: targetModel,
        availableModels,
        checkedAt,
      };
    } catch {
      return {
        ok: false,
        status: "temporarily_unavailable",
        latencyMs: Date.now() - start,
        message: `No running Ollama server found at ${check.normalizedUrl}. Install and start Ollama locally (or set OLLAMA_BASE_URL) to use local models at ₦0 cost.`,
        testedModel,
        checkedAt,
      };
    } finally {
      clearTimeout(timer);
    }
  },
};
