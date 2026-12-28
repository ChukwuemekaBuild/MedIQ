import type {
  AiExecutionEnvironment,
  ModelFreeStatus,
  ProviderModelEntry,
  StoredProviderConfig,
} from "./types";
import { BLOCKED_PROVIDER_PATTERN, FREE_ONLY_MODE } from "./types";
import { safeFetchJson } from "./adapters/openaiCompatibleAdapter";

export interface FreeGuardResult {
  allowed: boolean;
  reason?: string;
  severity?: "warning" | "critical";
  suspendProvider?: boolean;
}

const KNOWN_PAID_ZAI_PATTERN = /^glm-(?:5|4-plus|4-air|4-long|4-0520|4v-plus|zero)/i;

/**
 * Blocks banned paid-first providers everywhere (ID or display name).
 */
export function isBlockedPaidProvider(id?: string, displayName?: string): boolean {
  const combined = `${id || ""} ${displayName || ""}`.trim();
  return BLOCKED_PROVIDER_PATTERN.test(combined);
}

/**
 * Returns the permitted execution environments for a provider.
 */
export function getAllowedEnvironmentsForProvider(
  provider: StoredProviderConfig
): AiExecutionEnvironment[] {
  if (provider.freeEligibility.suspendedForPricingRisk) return [];
  if (provider.providerTier === "deferred" || provider.deferred) {
    return ["testing"];
  }
  if (
    provider.providerTier === "dev_testing" ||
    provider.freeEligibility.restrictedToTesting ||
    !provider.freeEligibility.productionAllowed
  ) {
    return ["development", "testing"];
  }
  return ["production", "development", "testing"];
}

/**
 * Validates whether a model may be saved or called under immutable FREE-ONLY MODE.
 * Strictly separates "production" student traffic from "development" / "testing" runs.
 */
export function checkFreeModelEligibility(
  provider: StoredProviderConfig,
  modelId: string,
  options?: { isTestingProbe?: boolean; environment?: AiExecutionEnvironment }
): FreeGuardResult {
  const env: AiExecutionEnvironment =
    options?.environment || (options?.isTestingProbe ? "testing" : "production");
  const isProd = env === "production";

  if (!FREE_ONLY_MODE) {
    return { allowed: false, reason: "FREE-ONLY MODE integrity error.", severity: "critical" };
  }

  if (isBlockedPaidProvider(provider.id, provider.displayName)) {
    return {
      allowed: false,
      reason: `Blocked by FREE-ONLY MODE: "${provider.displayName}" is not permitted.`,
      severity: "critical",
      suspendProvider: true,
    };
  }

  if (provider.freeEligibility.suspendedForPricingRisk) {
    return {
      allowed: false,
      reason:
        provider.freeEligibility.suspensionReason ||
        `${provider.displayName} is temporarily suspended pending free-pricing verification.`,
      severity: "critical",
    };
  }

  // Strictly block deferred providers from production student traffic
  if (isProd && (provider.providerTier === "deferred" || provider.deferred)) {
    return {
      allowed: false,
      reason: `${provider.displayName} is currently deferred for future activation and cannot serve live student production traffic.`,
      severity: "warning",
    };
  }

  // Block production student traffic on free dev/testing tiers (Cohere, NVIDIA NIM, SambaNova Preview)
  if (
    isProd &&
    (provider.providerTier === "dev_testing" ||
      provider.freeEligibility.restrictedToTesting ||
      !provider.freeEligibility.productionAllowed)
  ) {
    return {
      allowed: false,
      reason: `${provider.displayName} is enabled for free development/testing only and cannot serve live student production traffic.`,
      severity: "warning",
    };
  }

  if (isProd && !provider.freeEligibility.verifiedFreeTerms) {
    return {
      allowed: false,
      reason: `${provider.displayName} free-tier eligibility has not been verified yet.`,
      severity: "warning",
    };
  }

  // Provider-specific hard model checks
  if (provider.id === "openrouter") {
    if (modelId !== "openrouter/free" && !modelId.endsWith(":free")) {
      return {
        allowed: false,
        reason: `Blocked by FREE-ONLY MODE: OpenRouter model "${modelId}" must end with ":free" (or be "openrouter/free").`,
        severity: "critical",
      };
    }
  }

  if (provider.id === "zai") {
    if (KNOWN_PAID_ZAI_PATTERN.test(modelId) || !/flash/i.test(modelId)) {
      return {
        allowed: false,
        reason: `Blocked by FREE-ONLY MODE: Z.AI model "${modelId}" is not an explicitly zero-priced Flash variant.`,
        severity: "critical",
      };
    }
  }

  if (provider.id === "cloudflare" && !modelId.startsWith("@cf/")) {
    return {
      allowed: false,
      reason: `Cloudflare Workers AI model "${modelId}" must use a "@cf/..." free-allowance identifier.`,
      severity: "warning",
    };
  }

  // Look up model metadata
  const entry = provider.models.find((m) => m.id === modelId);
  if (!entry) {
    return {
      allowed: false,
      reason: `Blocked by FREE-ONLY MODE: Unknown model "${modelId}" on ${provider.displayName} cannot be used until its free status is verified.`,
      severity: "critical",
    };
  }

  // Local Ollama runs entirely on self-hosted hardware
  if (provider.id === "ollama" && provider.adapter === "ollama") {
    return { allowed: true };
  }

  // Reject any nonzero or unknown pricing on cloud models
  const p = entry.pricing;
  if (
    !p ||
    p.freeTierEligible !== true ||
    p.inputPer1M === null ||
    p.outputPer1M === null ||
    p.inputPer1M > 0 ||
    p.outputPer1M > 0
  ) {
    return {
      allowed: false,
      reason: `Blocked by FREE-ONLY MODE: Model "${modelId}" on ${provider.displayName} has nonzero or unverified pricing.`,
      severity: "critical",
      suspendProvider: p && ((p.inputPer1M ?? 0) > 0 || (p.outputPer1M ?? 0) > 0),
    };
  }

  if (entry.freeStatus === "paid" || entry.freeStatus === "promotional_only") {
    return {
      allowed: false,
      reason: `Blocked by FREE-ONLY MODE: Model "${modelId}" is marked "${entry.freeStatus}".`,
      severity: "critical",
    };
  }

  if (isProd && entry.freeStatus !== "verified_free") {
    return {
      allowed: false,
      reason: `Blocked by FREE-ONLY MODE: Model "${modelId}" on ${provider.displayName} has status "${entry.freeStatus}" (must be "verified_free" for production traffic).`,
      severity: "warning",
    };
  }

  return { allowed: true };
}

/**
 * Validates an incoming model definition before saving it in the store.
 */
export function sanitizeIncomingModelForFreeMode(
  providerId: string,
  model: Partial<ProviderModelEntry> & { id: string }
): { ok: true; entry: ProviderModelEntry } | { ok: false; error: string } {
  const id = String(model.id || "").trim();
  if (!id) return { ok: false, error: "Model ID is required." };

  if (providerId === "openrouter" && id !== "openrouter/free" && !id.endsWith(":free")) {
    return {
      ok: false,
      error: `OpenRouter models must end with ":free" (or be "openrouter/free") under FREE-ONLY MODE.`,
    };
  }
  if (providerId === "zai" && (KNOWN_PAID_ZAI_PATTERN.test(id) || !/flash/i.test(id))) {
    return {
      ok: false,
      error: `Z.AI paid models are blocked under FREE-ONLY MODE. Only explicit $0 Flash models are allowed.`,
    };
  }
  if (providerId === "cloudflare" && !id.startsWith("@cf/")) {
    return { ok: false, error: `Cloudflare Workers AI model IDs must start with "@cf/".` };
  }

  const inputPer1M = model.pricing?.inputPer1M ?? (providerId === "ollama" ? 0 : null);
  const outputPer1M = model.pricing?.outputPer1M ?? (providerId === "ollama" ? 0 : null);
  if ((inputPer1M !== null && inputPer1M > 0) || (outputPer1M !== null && outputPer1M > 0)) {
    return {
      ok: false,
      error: `Blocked by FREE-ONLY MODE: Model "${id}" has nonzero token pricing.`,
    };
  }

  const isLocal = providerId === "ollama";
  // Never let arbitrary custom additions self-declare "verified_free" without verification
  const freeStatus: ModelFreeStatus = isLocal
    ? "verified_free"
    : model.freeStatus === "testing_only"
    ? "testing_only"
    : model.freeStatus === "verified_free" && model.pricing?.verifiedAt
    ? "verified_free"
    : "free_unverified";

  return {
    ok: true,
    entry: {
      id: id.slice(0, 140),
      label: String(model.label || id).trim().slice(0, 140),
      tier:
        model.tier === "reasoning" || model.tier === "multimodal"
          ? model.tier
          : "routine",
      capabilities:
        Array.isArray(model.capabilities) && model.capabilities.length > 0
          ? model.capabilities
          : ["text", "json"],
      freeStatus,
      pricing: {
        inputPer1M: isLocal ? 0 : inputPer1M,
        outputPer1M: isLocal ? 0 : outputPer1M,
        freeTierEligible: isLocal ? true : model.pricing?.freeTierEligible !== false,
        verifiedAt: model.pricing?.verifiedAt,
        note: model.pricing?.note || (isLocal ? "Local model (₦0 external cost)." : "Awaiting free-pricing verification."),
      },
      contextWindow: model.contextWindow,
    },
  };
}

/**
 * Fetches live OpenRouter model catalog & checks actual prompt/completion token prices.
 */
export async function verifyOpenRouterFreeModels(
  apiKey?: string | null
): Promise<{
  ok: boolean;
  verifiedFree: ProviderModelEntry[];
  blockedPaid: string[];
  error?: string;
}> {
  try {
    const headers: Record<string, string> = {};
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const resp = await safeFetchJson(
      "https://openrouter.ai/api/v1/models",
      { method: "GET", headers },
      12_000,
      "openrouter.ai"
    );
    if (!resp.ok || !Array.isArray(resp.json?.data)) {
      return { ok: false, verifiedFree: [], blockedPaid: [], error: `OpenRouter catalog returned HTTP ${resp.status}.` };
    }
    const nowDate = new Date().toISOString().split("T")[0];
    const verifiedFree: ProviderModelEntry[] = [];
    const blockedPaid: string[] = [];

    for (const raw of resp.json.data) {
      const id = String(raw?.id || "").trim();
      if (!id) continue;
      if (id !== "openrouter/free" && !id.endsWith(":free")) continue;

      const pIn = Number(raw?.pricing?.prompt ?? NaN);
      const pOut = Number(raw?.pricing?.completion ?? NaN);
      if (Number.isFinite(pIn) && Number.isFinite(pOut) && pIn === 0 && pOut === 0) {
        const modality = String(raw?.architecture?.modality || "");
        const hasVision = /image/i.test(modality);
        verifiedFree.push({
          id,
          label: String(raw?.name || id).slice(0, 140),
          tier: /70b|32b|27b|r1|deepseek|thinking|nemotron/i.test(id) ? "reasoning" : "routine",
          capabilities: hasVision ? ["text", "json", "vision"] : ["text", "json"],
          freeStatus: "verified_free",
          contextWindow: Number(raw?.context_length) || undefined,
          pricing: {
            inputPer1M: 0,
            outputPer1M: 0,
            freeTierEligible: true,
            verifiedAt: nowDate,
            note: "Live-verified $0 prompt/$0 completion via OpenRouter /api/v1/models.",
          },
        });
      } else {
        blockedPaid.push(id);
      }
    }

    return { ok: true, verifiedFree: verifiedFree.slice(0, 30), blockedPaid };
  } catch (err: any) {
    return {
      ok: false,
      verifiedFree: [],
      blockedPaid: [],
      error: err?.message || "Could not verify OpenRouter pricing.",
    };
  }
}

/**
 * Estimates neurons used by a Cloudflare Workers AI request (conservative estimate for safety cap).
 */
export function estimateCloudflareNeurons(inputTokens = 500, outputTokens = 300): number {
  const total = Math.max(100, inputTokens + outputTokens);
  // Conservative upper estimate so we stop well before 10,000 free Neurons/day
  return Math.ceil((total / 1000) * 65);
}

/**
 * Returns the next daily UTC midnight reset ISO timestamp.
 */
export function getNextDailyResetUtc(): string {
  const now = new Date();
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0));
  return next.toISOString();
}
