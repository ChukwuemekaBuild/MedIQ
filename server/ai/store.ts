import fs from "fs";
import path from "path";
import type {
  AiEngineSettings,
  AiSafetyAlert,
  AiTaskKey,
  AiTimeoutSettings,
  ProviderConnectionStatus,
  SafeProviderView,
  StoredProviderConfig,
  TaskRoute,
} from "./types";
import { FREE_ONLY_MODE } from "./types";
import { decryptSecret, encryptSecret, maskSecret, redactSecretFromText } from "./security";
import { buildDefaultBuiltInProviders } from "./adapters";
import { getAllowedEnvironmentsForProvider, getNextDailyResetUtc, isBlockedPaidProvider } from "./freePolicy";

const DATA_DIR = path.resolve(process.cwd(), "data");
const PROVIDERS_FILE = path.join(DATA_DIR, "ai_providers.json");
const SETTINGS_FILE = path.join(DATA_DIR, "ai_engine_settings.json");
const LEGACY_CONFIG_FILE = path.join(DATA_DIR, "ai_provider_config.json");
const USAGE_FILE = path.join(DATA_DIR, "ai_usage_stats.json");
const ALERTS_FILE = path.join(DATA_DIR, "ai_safety_alerts.json");

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, "utf-8")) as T;
  } catch {
    return fallback;
  }
}

function writeJsonFileAtomic(filePath: string, data: unknown, mode = 0o600) {
  try {
    ensureDataDir();
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { encoding: "utf-8", mode });
    fs.renameSync(tmp, filePath);
  } catch (err: any) {
    console.warn("[AI Store] Failed to persist file:", path.basename(filePath), err?.message || err);
  }
}

// ==========================================
// SAFETY / FREE-ONLY ALERTS
// ==========================================
let safetyAlerts: AiSafetyAlert[] = readJsonFile<AiSafetyAlert[]>(ALERTS_FILE, []);

export function addSafetyAlert(alert: Omit<AiSafetyAlert, "id" | "createdAt">): AiSafetyAlert {
  const entry: AiSafetyAlert = {
    id: `alert_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    ...alert,
  };
  safetyAlerts = [entry, ...safetyAlerts].slice(0, 50);
  writeJsonFileAtomic(ALERTS_FILE, safetyAlerts, 0o600);
  return entry;
}

export function getSafetyAlerts(): AiSafetyAlert[] {
  return safetyAlerts.slice(0, 30);
}

export function clearSafetyAlerts() {
  safetyAlerts = [];
  writeJsonFileAtomic(ALERTS_FILE, safetyAlerts, 0o600);
}

// ==========================================
// PROVIDER CONFIG STORE (6 Approved Free-Only Providers)
// ==========================================
let providers: StoredProviderConfig[] = (() => {
  const defaults = buildDefaultBuiltInProviders();
  const saved = readJsonFile<any[]>(PROVIDERS_FILE, []);
  if (!Array.isArray(saved) || saved.length === 0) {
    return defaults;
  }
  const byId = new Map<string, StoredProviderConfig>();
  for (const d of defaults) byId.set(d.id, d);

  for (const s of saved) {
    if (!s?.id || typeof s.id !== "string") continue;
    // Hard-strip banned paid providers (OpenAI, Anthropic, Claude)
    if (isBlockedPaidProvider(s.id, s.displayName)) continue;

    const def = byId.get(s.id);
    if (def) {
      const upgradedFromDevTesting =
        def.providerTier === "primary" &&
        (s.providerTier === "dev_testing" || s.freeEligibility?.restrictedToTesting === true);

      let mergedModels =
        Array.isArray(s.models) && s.models.length > 0
          ? upgradedFromDevTesting
            ? s.models.map((m: any) =>
                m?.freeStatus === "testing_only"
                  ? {
                      ...m,
                      freeStatus: "verified_free",
                      capabilities:
                        def.id === "nvidia" && Array.isArray(m.capabilities) && !m.capabilities.includes("json")
                          ? [...m.capabilities, "json"]
                          : m.capabilities,
                    }
                  : m
              )
            : s.models
          : def.models;

      let resolvedDefaultModel = typeof s.defaultModel === "string" && s.defaultModel.trim() ? s.defaultModel.trim() : def.defaultModel;

      // Migrate retired / invalid built-in model IDs from persisted snapshots
      if (def.id === "cohere") {
        const hadLegacy404 = mergedModels.some((m: any) => m?.id === "c4ai-command-r7b-12-2024");
        if (hadLegacy404 || resolvedDefaultModel === "c4ai-command-r7b-12-2024") {
          const withoutLegacy = mergedModels.filter((m: any) => m?.id !== "c4ai-command-r7b-12-2024");
          const existingIds = new Set(withoutLegacy.map((m: any) => m?.id));
          mergedModels = [...def.models.filter((m) => !existingIds.has(m.id)), ...withoutLegacy];
          if (resolvedDefaultModel === "c4ai-command-r7b-12-2024") {
            resolvedDefaultModel = def.defaultModel;
          }
        }
      } else if (def.id === "nvidia") {
        const retiredNvidia = new Set(["nvidia/llama-3.1-nemotron-nano-8b-v1", "meta/llama-3.3-70b-instruct"]);
        if (mergedModels.some((m: any) => retiredNvidia.has(m?.id)) || retiredNvidia.has(resolvedDefaultModel)) {
          const activeSaved = mergedModels.filter((m: any) => !retiredNvidia.has(m?.id));
          const existingIds = new Set(activeSaved.map((m: any) => m?.id));
          mergedModels = [...def.models.filter((m) => !existingIds.has(m.id)), ...activeSaved];
          if (retiredNvidia.has(resolvedDefaultModel)) {
            resolvedDefaultModel = def.defaultModel;
          }
        }
      } else if (def.id === "openrouter") {
        const retiredOpenRouter = new Set(["google/gemma-3-27b-it:free"]);
        if (mergedModels.some((m: any) => retiredOpenRouter.has(m?.id)) || retiredOpenRouter.has(resolvedDefaultModel)) {
          const activeSaved = mergedModels.filter((m: any) => !retiredOpenRouter.has(m?.id));
          const existingIds = new Set(activeSaved.map((m: any) => m?.id));
          mergedModels = [...activeSaved, ...def.models.filter((m) => !existingIds.has(m.id))];
          if (retiredOpenRouter.has(resolvedDefaultModel)) {
            resolvedDefaultModel = def.defaultModel;
          }
        }
      }

      const mergedCapabilities =
        upgradedFromDevTesting
          ? Array.from(new Set([...(Array.isArray(s.capabilities) ? s.capabilities : []), ...def.capabilities]))
          : Array.isArray(s.capabilities) && s.capabilities.length > 0
          ? s.capabilities
          : def.capabilities;

      byId.set(s.id, {
        ...def,
        ...s,
        builtIn: true,
        providerTier: def.providerTier,
        adapter: def.adapter,
        requiresApiKey: def.requiresApiKey,
        requiresAccountId: def.requiresAccountId,
        envKeyName: def.envKeyName,
        envKeyAliases: def.envKeyAliases,
        envAccountIdName: def.envAccountIdName,
        baseUrl: def.baseUrl,
        defaultModel: resolvedDefaultModel,
        enabled: upgradedFromDevTesting ? true : typeof s.enabled === "boolean" ? s.enabled : def.enabled,
        allowPrivateTasks: upgradedFromDevTesting
          ? def.allowPrivateTasks
          : typeof s.allowPrivateTasks === "boolean"
          ? s.allowPrivateTasks
          : def.allowPrivateTasks,
        models: mergedModels,
        capabilities: mergedCapabilities,
        requestSettings: {
          ...def.requestSettings,
          ...(s.requestSettings || {}),
          timeoutMs:
            !s.requestSettings?.timeoutMs ||
            s.requestSettings.timeoutMs === 45_000 ||
            s.requestSettings.timeoutMs === 30_000
              ? def.requestSettings.timeoutMs
              : s.requestSettings.timeoutMs,
        },
        freeLimits: { ...def.freeLimits, ...(s.freeLimits || {}) },
        freeQuota: def.freeQuota,
        freeEligibility: {
          ...def.freeEligibility,
          ...(s.freeEligibility?.suspendedForPricingRisk
            ? {
                suspendedForPricingRisk: true,
                suspensionReason: s.freeEligibility.suspensionReason,
              }
            : {}),
          // Preserve admin-saved productionAllowed for primary providers
          restrictedToTesting: def.freeEligibility.restrictedToTesting,
          productionAllowed:
            def.providerTier !== "primary" || def.freeEligibility.restrictedToTesting
              ? false
              : upgradedFromDevTesting
              ? true
              : s.freeEligibility?.productionAllowed ?? def.freeEligibility.productionAllowed,
        },
        lastTest:
          upgradedFromDevTesting && s.lastTest?.status === "restricted_to_testing"
            ? { ...s.lastTest, status: "connection_tested" }
            : s.lastTest,
      });
    }
    // Note: keep only built-in free providers (do not load unverified external paid custom endpoints)
  }
  return Array.from(byId.values());
})();

function persistProviders() {
  writeJsonFileAtomic(PROVIDERS_FILE, providers, 0o600);
}

export function getStoredProviders(): StoredProviderConfig[] {
  return providers;
}

export function getStoredProviderById(id: string): StoredProviderConfig | undefined {
  return providers.find((p) => p.id === id);
}

export function resolveProviderApiKey(provider: StoredProviderConfig): {
  apiKey: string | null;
  source: "stored" | "env" | "none" | "local";
  mask: string | null;
} {
  if (!provider.requiresApiKey) {
    return { apiKey: "local", source: "local", mask: null };
  }
  if (provider.encryptedApiKey) {
    const decrypted = decryptSecret(provider.encryptedApiKey);
    if (decrypted && decrypted.trim().length > 0) {
      return {
        apiKey: decrypted.trim(),
        source: "stored",
        mask: provider.encryptedApiKey.mask || maskSecret(decrypted),
      };
    }
  }
  const candidateEnvNames = [
    ...(provider.envKeyName ? [provider.envKeyName] : []),
    ...(Array.isArray(provider.envKeyAliases) ? provider.envKeyAliases : []),
  ];
  for (const envName of candidateEnvNames) {
    const envVal = process.env[envName];
    if (envVal && envVal.trim().length > 0) {
      return { apiKey: envVal.trim(), source: "env", mask: maskSecret(envVal) };
    }
  }
  return { apiKey: null, source: "none", mask: null };
}

export function resolveProviderAccountId(provider: StoredProviderConfig): string | null {
  if (provider.accountId?.trim()) return provider.accountId.trim();
  if (provider.envAccountIdName) {
    const envVal = process.env[provider.envAccountIdName]?.trim();
    if (envVal) return envVal;
  }
  return null;
}

export function isProviderQuotaExhaustedToday(provider: StoredProviderConfig): boolean {
  const day = getOrCreateToday();
  const month = getMonthTotals();
  const pb = day.byProvider?.[provider.id];
  const reqToday = pb?.requests || 0;
  const neuronsToday = pb?.neuronsUsed || 0;
  const reqMonth = month.requestsByProvider?.[provider.id] || 0;

  if (provider.freeLimits.dailyRequests !== null && reqToday >= provider.freeLimits.dailyRequests) {
    return true;
  }
  if (provider.freeLimits.monthlyRequests !== null && reqMonth >= provider.freeLimits.monthlyRequests) {
    return true;
  }
  if (
    provider.freeLimits.dailyNeurons !== undefined &&
    provider.freeLimits.dailyNeurons !== null &&
    neuronsToday >= provider.freeLimits.dailyNeurons
  ) {
    return true;
  }
  return false;
}

export function computeProviderStatus(
  provider: StoredProviderConfig,
  isCoolingDown: (providerId: string) => boolean
): ProviderConnectionStatus {
  const keyInfo = resolveProviderApiKey(provider);
  const accountIdOk = !provider.requiresAccountId || Boolean(resolveProviderAccountId(provider));

  if (provider.freeEligibility.suspendedForPricingRisk) {
    return "temporarily_unavailable";
  }
  if (provider.requiresApiKey && (!keyInfo.apiKey || !accountIdOk)) {
    return "not_configured";
  }
  if (isProviderQuotaExhaustedToday(provider) || isCoolingDown(provider.id)) {
    return "quota_exhausted";
  }
  if (provider.freeEligibility.restrictedToTesting) {
    return "restricted_to_testing";
  }
  if (!provider.freeEligibility.verifiedFreeTerms) {
    return "free_unverified";
  }
  if (!provider.enabled) {
    return "disabled";
  }
  if (provider.lastTest?.status === "temporarily_unavailable") {
    return "temporarily_unavailable";
  }
  if (provider.lastTest?.status === "free_verified") {
    return "free_verified";
  }
  if (provider.lastTest?.status === "connection_tested") {
    return "connection_tested";
  }
  return "configured";
}

export function toSafeProviderView(
  provider: StoredProviderConfig,
  isCoolingDown: (providerId: string) => boolean
): SafeProviderView {
  const keyInfo = resolveProviderApiKey(provider);
  const accountId = resolveProviderAccountId(provider);
  const quotaExhausted = isProviderQuotaExhaustedToday(provider);
  const connectionStatus = computeProviderStatus(provider, isCoolingDown);

  return {
    id: provider.id,
    displayName: provider.displayName,
    builtIn: provider.builtIn,
    providerTier: provider.providerTier,
    paidOnly: false,
    allowedEnvironments: getAllowedEnvironmentsForProvider(provider),
    adapter: provider.adapter,
    enabled: provider.enabled,
    allowPrivateTasks: provider.allowPrivateTasks,
    requiresApiKey: provider.requiresApiKey,
    requiresAccountId: provider.requiresAccountId,
    accountId: accountId ? `${accountId.slice(0, 4)}••••${accountId.slice(-4)}` : undefined,
    hasAccountId: !provider.requiresAccountId || Boolean(accountId),
    baseUrl: provider.baseUrl,
    hasKey: Boolean(keyInfo.apiKey),
    keySource: keyInfo.source,
    keyMask: keyInfo.mask,
    models: provider.models,
    defaultModel: provider.defaultModel,
    capabilities: provider.capabilities,
    requestSettings: provider.requestSettings,
    freeLimits: provider.freeLimits,
    freeQuota: provider.freeQuota,
    freeEligibility: provider.freeEligibility,
    connectionStatus,
    coolingDown: isCoolingDown(provider.id),
    quotaExhaustedToday: quotaExhausted,
    quotaResetAt: getNextDailyResetUtc(),
    lastTest: provider.lastTest,
    lastError: provider.lastError,
    lastErrorAt: provider.lastErrorAt,
    lastPricingCheckAt: provider.lastPricingCheckAt,
    createdAt: provider.createdAt,
    updatedAt: provider.updatedAt,
  };
}

export function saveOrUpdateProvider(
  incoming: Omit<Partial<StoredProviderConfig>, "requestSettings" | "freeLimits" | "freeEligibility"> & {
    id: string;
    apiKeyPlaintext?: string;
    clearApiKey?: boolean;
    accountId?: string;
    requestSettings?: Partial<StoredProviderConfig["requestSettings"]>;
    freeLimits?: Partial<StoredProviderConfig["freeLimits"]>;
    freeEligibility?: Partial<StoredProviderConfig["freeEligibility"]>;
  }
): StoredProviderConfig {
  const now = new Date().toISOString();
  const existingIdx = providers.findIndex((p) => p.id === incoming.id);
  if (existingIdx < 0) {
    throw new Error(`Unknown provider "${incoming.id}". Only the 6 approved built-in providers are supported.`);
  }
  const existing = providers[existingIdx];

  let encryptedApiKey = existing.encryptedApiKey ?? null;
  let clearLastTest = false;
  if (incoming.clearApiKey) {
    encryptedApiKey = null;
    clearLastTest = true;
  } else if (typeof incoming.apiKeyPlaintext === "string" && incoming.apiKeyPlaintext.trim().length > 0) {
    encryptedApiKey = encryptSecret(incoming.apiKeyPlaintext.trim());
    clearLastTest = true;
  }

  const next: StoredProviderConfig = {
    ...existing,
    enabled: typeof incoming.enabled === "boolean" ? incoming.enabled : existing.enabled,
    allowPrivateTasks:
      typeof incoming.allowPrivateTasks === "boolean"
        ? incoming.allowPrivateTasks
        : existing.allowPrivateTasks,
    accountId:
      typeof incoming.accountId === "string" && incoming.accountId.trim().length > 0 && !incoming.accountId.includes("••••")
        ? incoming.accountId.trim()
        : existing.accountId,
    baseUrl: existing.baseUrl,
    encryptedApiKey,
    models: Array.isArray(incoming.models) && incoming.models.length > 0 ? incoming.models : existing.models,
    defaultModel: incoming.defaultModel ? incoming.defaultModel.trim() : existing.defaultModel,
    capabilities:
      Array.isArray(incoming.capabilities) && incoming.capabilities.length > 0
        ? incoming.capabilities
        : existing.capabilities,
    requestSettings: {
      ...existing.requestSettings,
      ...(incoming.requestSettings || {}),
    },
    freeLimits: {
      ...existing.freeLimits,
      ...(incoming.freeLimits || {}),
    },
    freeEligibility: {
      ...existing.freeEligibility,
      ...(incoming.freeEligibility || {}),
      // Immutable policy locks: testing-only providers cannot become production via ordinary updates
      restrictedToTesting: existing.freeEligibility.restrictedToTesting,
      productionAllowed: existing.freeEligibility.restrictedToTesting
        ? false
        : incoming.freeEligibility?.productionAllowed ?? existing.freeEligibility.productionAllowed,
    },
    lastTest: clearLastTest ? undefined : incoming.lastTest ?? existing.lastTest,
    lastPricingCheckAt: incoming.lastPricingCheckAt ?? existing.lastPricingCheckAt,
    updatedAt: now,
  };

  providers[existingIdx] = next;
  persistProviders();
  return next;
}

export function setProviderLastTest(
  providerId: string,
  lastTest: NonNullable<StoredProviderConfig["lastTest"]>
) {
  const p = getStoredProviderById(providerId);
  if (!p) return;
  p.lastTest = lastTest;
  if (lastTest.status === "free_verified" || lastTest.status === "connection_tested") {
    p.lastError = undefined;
    p.lastErrorAt = undefined;
  } else if (lastTest.message) {
    const keyInfo = resolveProviderApiKey(p);
    p.lastError = redactSecretFromText(lastTest.message, keyInfo.apiKey).slice(0, 320);
    p.lastErrorAt = lastTest.checkedAt;
  }
  p.updatedAt = new Date().toISOString();
  persistProviders();
}

export function setProviderLastError(providerId: string, errorText: string | null) {
  const p = getStoredProviderById(providerId);
  if (!p) return;
  if (!errorText) {
    if (!p.lastError && !p.lastErrorAt) return;
    p.lastError = undefined;
    p.lastErrorAt = undefined;
  } else {
    const keyInfo = resolveProviderApiKey(p);
    p.lastError = redactSecretFromText(errorText, keyInfo.apiKey).slice(0, 320);
    p.lastErrorAt = new Date().toISOString();
  }
  p.updatedAt = new Date().toISOString();
  persistProviders();
}

export function suspendProviderForPricingRisk(providerId: string, reason: string) {
  const p = getStoredProviderById(providerId);
  if (!p) return;
  p.enabled = false;
  p.freeEligibility.suspendedForPricingRisk = true;
  p.freeEligibility.suspensionReason = reason;
  p.updatedAt = new Date().toISOString();
  persistProviders();
  addSafetyAlert({
    level: "critical",
    providerId,
    message: reason,
  });
}

// ==========================================
// ROUTING, FALLBACK ORDER & GLOBAL LIMITS
// ==========================================
function clampMs(val: unknown, fallback: number, min: number, max: number): number {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

export const DEFAULT_AI_TIMEOUTS: AiTimeoutSettings = {
  interactiveAttemptMs: clampMs(process.env.AI_INTERACTIVE_TIMEOUT_MS, 18_000, 5_000, 30_000),
  interactiveDeadlineMs: clampMs(process.env.AI_INTERACTIVE_DEADLINE_MS, 36_000, 10_000, 60_000),
  heavyAttemptMs: clampMs(process.env.AI_HEAVY_TIMEOUT_MS, 25_000, 8_000, 45_000),
  heavyDeadlineMs: clampMs(process.env.AI_HEAVY_DEADLINE_MS, 45_000, 15_000, 90_000),
};

function sanitizeTimeouts(
  incoming?: Partial<AiTimeoutSettings>,
  base: AiTimeoutSettings = DEFAULT_AI_TIMEOUTS
): AiTimeoutSettings {
  const interactiveAttemptMs = clampMs(incoming?.interactiveAttemptMs, base.interactiveAttemptMs, 5_000, 30_000);
  const interactiveDeadlineMs = Math.max(
    interactiveAttemptMs,
    clampMs(incoming?.interactiveDeadlineMs, base.interactiveDeadlineMs, 10_000, 60_000)
  );
  const heavyAttemptMs = clampMs(incoming?.heavyAttemptMs, base.heavyAttemptMs, 8_000, 45_000);
  const heavyDeadlineMs = Math.max(
    heavyAttemptMs,
    clampMs(incoming?.heavyDeadlineMs, base.heavyDeadlineMs, 15_000, 90_000)
  );
  return {
    interactiveAttemptMs,
    interactiveDeadlineMs,
    heavyAttemptMs,
    heavyDeadlineMs,
  };
}

function buildDefaultSettings(): AiEngineSettings {
  const legacy = readJsonFile<any>(LEGACY_CONFIG_FILE, null);
  const routineModel = "gemini-3.5-flash-lite";
  const reasoningModel = "gemini-helium";

  return {
    freeOnlyMode: FREE_ONLY_MODE,
    routingStrategy: "priority",
    defaultRoute: { providerId: "gemini", model: routineModel },
    fallbackOrder: [
      { providerId: "gemini", model: routineModel },
      { providerId: "groq", model: "qwen/qwen3.8-27b" },
      { providerId: "openrouter", model: "openrouter/free" },
      { providerId: "cohere", model: "command-r7b-12-2024" },
      { providerId: "nvidia", model: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning" },
      { providerId: "cloudflare", model: "@cf/meta/llama-3.1-8b-instruct" },
    ],
    taskRoutes: {
      generate_questions: { providerId: "gemini", model: routineModel },
      quiz_generator: { providerId: "gemini", model: routineModel },
      flashcards: { providerId: "gemini", model: routineModel },
      explain: { providerId: "gemini", model: routineModel },
      summary: { providerId: "gemini", model: routineModel },
      study_plan: { providerId: "gemini", model: routineModel },
      weakness_analysis: { providerId: "gemini", model: routineModel },
      predictive_exam: { providerId: "gemini", model: routineModel },
      tutor: { providerId: "gemini", model: routineModel },
      explore: { providerId: "gemini", model: routineModel },
      external_research: { providerId: "gemini", model: reasoningModel },
      ask_textbook: { providerId: "gemini", model: reasoningModel },
      textbook_process: { providerId: "gemini", model: reasoningModel },
      image_to_learning: { providerId: "gemini", model: reasoningModel },
      student_upload_analyze: { providerId: "gemini", model: reasoningModel },
    },
    globalLimits: {
      dailyRequestsPerUser:
        typeof legacy?.dailyLimitPerUser === "number" ? legacy.dailyLimitPerUser : 60,
      alertThresholdPct: 80,
    },
    timeouts: { ...DEFAULT_AI_TIMEOUTS },
    enableExternalSearch:
      typeof legacy?.enableExternalSearch === "boolean" ? legacy.enableExternalSearch : true,
    updatedAt: new Date().toISOString(),
  };
}

let engineSettings: AiEngineSettings = (() => {
  const defaults = buildDefaultSettings();
  const saved = readJsonFile<Partial<AiEngineSettings>>(SETTINGS_FILE, {});
  const validRoute = (r?: TaskRoute) => {
    if (!r?.providerId || !r?.model || isBlockedPaidProvider(r.providerId, r.model)) return false;
    const p = getStoredProviderById(r.providerId);
    return Boolean(p && p.providerTier === "primary" && p.freeEligibility.productionAllowed);
  };

  const cleanFallback = Array.isArray(saved.fallbackOrder)
    ? saved.fallbackOrder.filter((r) => validRoute(r))
    : defaults.fallbackOrder;

  const cleanTaskRoutes: Partial<Record<AiTaskKey, TaskRoute>> = { ...defaults.taskRoutes };
  for (const [k, r] of Object.entries(saved.taskRoutes || {}) as [AiTaskKey, TaskRoute | undefined][]) {
    if (r && validRoute(r)) cleanTaskRoutes[k] = r;
  }

  const validStrategy =
    saved.routingStrategy === "availability" || saved.routingStrategy === "round_robin"
      ? saved.routingStrategy
      : "priority";

  return {
    freeOnlyMode: FREE_ONLY_MODE,
    routingStrategy: validStrategy,
    defaultRoute: validRoute(saved.defaultRoute) ? saved.defaultRoute! : defaults.defaultRoute,
    fallbackOrder: cleanFallback.length > 0 ? cleanFallback : defaults.fallbackOrder,
    taskRoutes: cleanTaskRoutes,
    globalLimits: {
      dailyRequestsPerUser:
        typeof saved.globalLimits?.dailyRequestsPerUser === "number"
          ? saved.globalLimits.dailyRequestsPerUser
          : defaults.globalLimits.dailyRequestsPerUser,
      alertThresholdPct:
        typeof saved.globalLimits?.alertThresholdPct === "number"
          ? saved.globalLimits.alertThresholdPct
          : defaults.globalLimits.alertThresholdPct,
    },
    timeouts: sanitizeTimeouts(saved.timeouts, defaults.timeouts),
    enableExternalSearch:
      typeof saved.enableExternalSearch === "boolean"
        ? saved.enableExternalSearch
        : defaults.enableExternalSearch,
    updatedAt: saved.updatedAt || defaults.updatedAt,
    updatedBy: saved.updatedBy,
  };
})();

export function getEngineSettings(): AiEngineSettings {
  return {
    ...JSON.parse(JSON.stringify(engineSettings)),
    freeOnlyMode: FREE_ONLY_MODE,
  };
}

export function saveEngineSettings(patch: Partial<AiEngineSettings>, updatedBy?: string): AiEngineSettings {
  const nextStrategy =
    patch.routingStrategy === "priority" ||
    patch.routingStrategy === "availability" ||
    patch.routingStrategy === "round_robin"
      ? patch.routingStrategy
      : engineSettings.routingStrategy || "priority";

  const next: AiEngineSettings = {
    // FREE_ONLY_MODE can NEVER be turned off
    freeOnlyMode: FREE_ONLY_MODE,
    routingStrategy: nextStrategy,
    defaultRoute: patch.defaultRoute || engineSettings.defaultRoute,
    fallbackOrder: Array.isArray(patch.fallbackOrder) ? patch.fallbackOrder : engineSettings.fallbackOrder,
    taskRoutes: patch.taskRoutes ? { ...engineSettings.taskRoutes, ...patch.taskRoutes } : engineSettings.taskRoutes,
    globalLimits: patch.globalLimits
      ? {
          dailyRequestsPerUser:
            typeof patch.globalLimits.dailyRequestsPerUser === "number"
              ? Math.max(1, Math.floor(patch.globalLimits.dailyRequestsPerUser))
              : engineSettings.globalLimits.dailyRequestsPerUser,
          alertThresholdPct:
            typeof patch.globalLimits.alertThresholdPct === "number"
              ? Math.min(100, Math.max(10, Math.floor(patch.globalLimits.alertThresholdPct)))
              : engineSettings.globalLimits.alertThresholdPct,
        }
      : engineSettings.globalLimits,
    timeouts: patch.timeouts
      ? sanitizeTimeouts(patch.timeouts, engineSettings.timeouts || DEFAULT_AI_TIMEOUTS)
      : engineSettings.timeouts || DEFAULT_AI_TIMEOUTS,
    enableExternalSearch:
      typeof patch.enableExternalSearch === "boolean"
        ? patch.enableExternalSearch
        : engineSettings.enableExternalSearch,
    updatedAt: new Date().toISOString(),
    updatedBy: updatedBy || engineSettings.updatedBy,
  };
  engineSettings = next;
  writeJsonFileAtomic(SETTINGS_FILE, engineSettings, 0o600);
  return getEngineSettings();
}

// ==========================================
// USAGE, LATENCY, TOKENS & QUOTA TRACKING (₦0 ALWAYS)
// ==========================================
export interface UsageMetricsBucket {
  requests: number;
  successes: number;
  failures: number;
  rateLimited429: number;
  cacheHits?: number;
  totalLatencyMs: number;
  latencySamples: number;
  inputTokens: number;
  outputTokens: number;
  neuronsUsed?: number;
}

export interface DailyUsageRecord {
  date: string;
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  rateLimit429Count: number;
  cacheHits: number;
  fallbackCount: number;
  totalLatencyMs: number;
  latencySamples: number;
  inputTokens: number;
  outputTokens: number;
  byProvider: Record<string, UsageMetricsBucket>;
  byModel: Record<string, UsageMetricsBucket>;
  byFeature: Record<string, UsageMetricsBucket>;
  byActor: Record<string, number>;
  lastProviderUsed?: string;
  lastModelUsed?: string;
  lastError?: string;
  updatedAt: string;
}

interface ObservedLimit {
  dailyLimit: number;
  observedAt: string;
}

interface UsageStore {
  days: Record<string, DailyUsageRecord>;
  observedLimits: Record<string, ObservedLimit>;
}

const usageStore: UsageStore = readJsonFile<UsageStore>(USAGE_FILE, {
  days: {},
  observedLimits: {},
});

let usageSaveTimer: NodeJS.Timeout | null = null;
function scheduleUsageFlush() {
  if (usageSaveTimer) return;
  usageSaveTimer = setTimeout(() => {
    usageSaveTimer = null;
    const keys = Object.keys(usageStore.days).sort();
    while (keys.length > 62) {
      const oldest = keys.shift();
      if (oldest) delete usageStore.days[oldest];
    }
    writeJsonFileAtomic(USAGE_FILE, usageStore, 0o600);
  }, 400);
}

function emptyBucket(): UsageMetricsBucket {
  return {
    requests: 0,
    successes: 0,
    failures: 0,
    rateLimited429: 0,
    cacheHits: 0,
    totalLatencyMs: 0,
    latencySamples: 0,
    inputTokens: 0,
    outputTokens: 0,
    neuronsUsed: 0,
  };
}

function ensureBucket(key: string, parent: Record<string, any>, prop: string): UsageMetricsBucket {
  if (!parent[prop]) parent[prop] = {};
  const target = parent[prop] as Record<string, UsageMetricsBucket>;
  if (!target[key]) {
    target[key] = emptyBucket();
  } else {
    target[key].totalLatencyMs = target[key].totalLatencyMs || 0;
    target[key].latencySamples = target[key].latencySamples || 0;
    target[key].inputTokens = target[key].inputTokens || 0;
    target[key].outputTokens = target[key].outputTokens || 0;
    target[key].neuronsUsed = target[key].neuronsUsed || 0;
  }
  return target[key];
}

export function getTodayKey(): string {
  return new Date().toISOString().split("T")[0];
}

export function getCurrentMonthKey(): string {
  return getTodayKey().slice(0, 7);
}

export function getOrCreateToday(): DailyUsageRecord {
  const date = getTodayKey();
  if (!usageStore.days[date]) {
    usageStore.days[date] = {
      date,
      totalRequests: 0,
      successfulRequests: 0,
      failedRequests: 0,
      rateLimit429Count: 0,
      cacheHits: 0,
      fallbackCount: 0,
      totalLatencyMs: 0,
      latencySamples: 0,
      inputTokens: 0,
      outputTokens: 0,
      byProvider: {},
      byModel: {},
      byFeature: {},
      byActor: {},
      updatedAt: new Date().toISOString(),
    };
  }
  const d = usageStore.days[date];
  d.byProvider = d.byProvider || {};
  d.byModel = d.byModel || {};
  d.byFeature = d.byFeature || {};
  d.byActor = d.byActor || {};
  d.totalLatencyMs = d.totalLatencyMs || 0;
  d.latencySamples = d.latencySamples || 0;
  d.inputTokens = d.inputTokens || 0;
  d.outputTokens = d.outputTokens || 0;
  return d;
}

export function recordCacheHit(feature: string) {
  const day = getOrCreateToday();
  day.cacheHits += 1;
  const fb = ensureBucket(feature, day, "byFeature");
  fb.cacheHits = (fb.cacheHits || 0) + 1;
  day.updatedAt = new Date().toISOString();
  scheduleUsageFlush();
}

export function recordAiAttempt(params: {
  feature: string;
  providerId: string;
  model: string;
  actorKey?: string;
  outcome: "success" | "failure" | "rate_limit";
  isFallback?: boolean;
  latencyMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  neuronsUsed?: number;
  errorText?: string;
}) {
  const day = getOrCreateToday();
  const inTok = params.inputTokens || 0;
  const outTok = params.outputTokens || 0;
  const neurons = params.neuronsUsed || 0;
  const lat = params.latencyMs || 0;

  day.totalRequests += 1;
  if (params.isFallback) day.fallbackCount += 1;
  if (params.actorKey) day.byActor[params.actorKey] = (day.byActor[params.actorKey] || 0) + 1;
  if (lat > 0) {
    day.totalLatencyMs += lat;
    day.latencySamples += 1;
  }
  day.inputTokens += inTok;
  day.outputTokens += outTok;

  const pb = ensureBucket(params.providerId, day, "byProvider");
  const mb = ensureBucket(`${params.providerId}:${params.model}`, day, "byModel");
  const fb = ensureBucket(params.feature, day, "byFeature");

  for (const b of [pb, mb, fb]) {
    b.requests += 1;
    if (lat > 0) {
      b.totalLatencyMs += lat;
      b.latencySamples += 1;
    }
    b.inputTokens += inTok;
    b.outputTokens += outTok;
    b.neuronsUsed = (b.neuronsUsed || 0) + neurons;
  }

  if (params.outcome === "success") {
    day.successfulRequests += 1;
    pb.successes += 1;
    mb.successes += 1;
    fb.successes += 1;
    day.lastProviderUsed = params.providerId;
    day.lastModelUsed = params.model;
  } else if (params.outcome === "rate_limit") {
    day.failedRequests += 1;
    day.rateLimit429Count += 1;
    pb.failures += 1;
    pb.rateLimited429 += 1;
    mb.failures += 1;
    mb.rateLimited429 += 1;
    fb.failures += 1;
    fb.rateLimited429 += 1;
    if (params.errorText) {
      day.lastError = params.errorText.slice(0, 260);
      const limitMatch = params.errorText.match(/limit:\s*(\d+)\s+requests\s+per\s+day/i);
      if (limitMatch) {
        usageStore.observedLimits[params.model] = {
          dailyLimit: Number(limitMatch[1]),
          observedAt: new Date().toISOString(),
        };
      }
    }
  } else {
    day.failedRequests += 1;
    pb.failures += 1;
    mb.failures += 1;
    fb.failures += 1;
    if (params.errorText) day.lastError = params.errorText.slice(0, 260);
  }

  day.updatedAt = new Date().toISOString();
  scheduleUsageFlush();
}

export function getMonthTotals(monthKey = getCurrentMonthKey()) {
  let requests = 0;
  let successes = 0;
  let failures = 0;
  let rateLimited429 = 0;
  let cacheHits = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  const requestsByProvider: Record<string, number> = {};

  for (const [date, d] of Object.entries(usageStore.days)) {
    if (!date.startsWith(monthKey)) continue;
    requests += d.totalRequests || 0;
    successes += d.successfulRequests || 0;
    failures += d.failedRequests || 0;
    rateLimited429 += d.rateLimit429Count || 0;
    cacheHits += d.cacheHits || 0;
    inputTokens += d.inputTokens || 0;
    outputTokens += d.outputTokens || 0;
    for (const [pid, b] of Object.entries(d.byProvider || {})) {
      requestsByProvider[pid] = (requestsByProvider[pid] || 0) + (b.requests || 0);
    }
  }
  return {
    month: monthKey,
    requests,
    successes,
    failures,
    rateLimited429,
    cacheHits,
    inputTokens,
    outputTokens,
    expenditureNaira: 0,
    requestsByProvider,
  };
}

export function getUsageStoreRaw(): UsageStore {
  return usageStore;
}
