import crypto from "crypto";
import fs from "fs";
import path from "path";
import type { GoogleGenAI } from "@google/genai";
import {
  ALL_AI_TASKS,
  AiCapability,
  AiEngineSettings,
  AiExecutionEnvironment,
  AiInputPart,
  AiTaskKey,
  AiUnifiedRequest,
  FREE_ONLY_MODE,
  MONTHLY_EXPENDITURE_NAIRA,
  ProviderModelEntry,
  ProviderRefreshResult,
  SafeProviderView,
  StoredProviderConfig,
  TaskRoute,
} from "./ai/types";
import { getAdapter } from "./ai/adapters";
import { ProviderRequestError, extractRetryAfterFromText, isRateLimitText } from "./ai/adapters/base";
import { safeFetchJson } from "./ai/adapters/openaiCompatibleAdapter";
import { validateOllamaUrl } from "./ai/security";
import {
  checkFreeModelEligibility,
  estimateCloudflareNeurons,
  getAllowedEnvironmentsForProvider,
  getNextDailyResetUtc,
  isBlockedPaidProvider,
  sanitizeIncomingModelForFreeMode,
  verifyOpenRouterFreeModels,
} from "./ai/freePolicy";
import {
  addSafetyAlert,
  clearSafetyAlerts,
  getEngineSettings,
  getMonthTotals,
  getOrCreateToday,
  getSafetyAlerts,
  getStoredProviderById,
  getStoredProviders,
  getUsageStoreRaw,
  isProviderQuotaExhaustedToday,
  recordAiAttempt,
  recordCacheHit,
  resolveProviderAccountId,
  resolveProviderApiKey,
  saveEngineSettings,
  saveOrUpdateProvider,
  setProviderLastError,
  setProviderLastTest,
  suspendProviderForPricingRisk,
  toSafeProviderView,
} from "./ai/store";
import { redactSecretFromText } from "./ai/security";

export { FREE_ONLY_MODE, MONTHLY_EXPENDITURE_NAIRA, ALL_AI_TASKS, getEngineSettings };

// Backward-compatible exports used by server.ts
export const MODEL_FLASH_LITE = "gemini-3.5-flash-lite" as const;
export const MODEL_HELIUM = "gemini-helium" as const;
export type ApprovedModelId = string;
export const APPROVED_MODELS = [MODEL_FLASH_LITE, MODEL_HELIUM];
export const APPROVED_MODEL_SET = new Set<string>(APPROVED_MODELS);
export type AiFeatureKey = AiTaskKey;

export const FRIENDLY_AI_UNAVAILABLE_MESSAGE =
  "AI features are temporarily unavailable because all free-tier providers are currently busy, unconfigured, or have reached their free quota. Your question banks, CBT exams, flashcards, saved notes, courses, and community features continue working normally.";

export const MODEL_METADATA: Record<string, { label: string; tier: "routine" | "reasoning"; notes: string }> = {
  [MODEL_FLASH_LITE]: {
    label: "Gemini 3.5 Flash-Lite (Free Tier)",
    tier: "routine",
    notes: "Preferred for high-volume batch generation, flashcards, summaries, and explanations.",
  },
  [MODEL_HELIUM]: {
    label: "Gemini Helium (Free Tier)",
    tier: "reasoning",
    notes: "Preferred for advanced tutoring, grounded academic research, textbook OCR, and visual analysis (20 RPD cap).",
  },
};

export function isApprovedModel(id: unknown): id is string {
  if (typeof id !== "string" || !id.trim()) return false;
  const clean = id.trim();
  for (const p of getStoredProviders()) {
    const m = p.models.find((entry) => entry.id === clean);
    if (m && checkFreeModelEligibility(p, m.id).allowed) return true;
  }
  return false;
}

// ==========================================
// PERSISTENT AI CACHE (TTL + SAFE INVALIDATION)
// ==========================================
export const CACHE_TTL_MS = {
  questions: 7 * 24 * 60 * 60 * 1000,
  quiz: 7 * 24 * 60 * 60 * 1000,
  flashcards: 7 * 24 * 60 * 60 * 1000,
  explain: 14 * 24 * 60 * 60 * 1000,
  summary: 14 * 24 * 60 * 60 * 1000,
  explore: 24 * 60 * 60 * 1000,
  textbook: 30 * 24 * 60 * 60 * 1000,
} as const;

const CACHE_MAX_ENTRIES = 300;
const DATA_DIR = path.resolve(process.cwd(), "data");
const CACHE_FILE = path.join(DATA_DIR, "ai_cache.json");

interface CacheEntry {
  key: string;
  namespace: string;
  courseCode?: string;
  providerId?: string;
  model: string;
  value: any;
  createdAt: number;
  expiresAt: number;
  hits: number;
}

const persistentCache = new Map<string, CacheEntry>();

function loadCacheFromDisk() {
  try {
    if (!fs.existsSync(CACHE_FILE)) return;
    const entries = JSON.parse(fs.readFileSync(CACHE_FILE, "utf-8")) as CacheEntry[];
    const now = Date.now();
    for (const e of entries) {
      if (e && e.key && e.expiresAt > now) persistentCache.set(e.key, e);
    }
  } catch {
    // ignore malformed cache file
  }
}
loadCacheFromDisk();

let cacheSaveTimer: NodeJS.Timeout | null = null;
function scheduleCacheFlush() {
  if (cacheSaveTimer) return;
  cacheSaveTimer = setTimeout(() => {
    cacheSaveTimer = null;
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      const now = Date.now();
      const list: CacheEntry[] = [];
      for (const [k, v] of persistentCache.entries()) {
        if (v.expiresAt <= now) persistentCache.delete(k);
        else list.push(v);
      }
      const tmp = `${CACHE_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(list.slice(-CACHE_MAX_ENTRIES), null, 2), "utf-8");
      fs.renameSync(tmp, CACHE_FILE);
    } catch {
      // ignore transient write errors
    }
  }, 500);
}

export function normalizeCacheToken(val: unknown): string {
  return String(val || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s\-_]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function hashDigest(text: string): string {
  if (!text) return "none";
  return crypto.createHash("sha256").update(text).digest("hex").slice(0, 16);
}

export function buildCacheKey(namespace: string, parts: Record<string, unknown>): string {
  const canonical = Object.keys(parts)
    .sort()
    .map((k) => `${k}=${normalizeCacheToken(parts[k])}`)
    .join("|");
  return `${namespace}:${hashDigest(canonical)}`;
}

export function getCachedResult<T>(key: string): { value: T; providerId: string; model: string; createdAt: number } | null {
  const entry = persistentCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    persistentCache.delete(key);
    scheduleCacheFlush();
    return null;
  }
  entry.hits += 1;
  scheduleCacheFlush();
  return {
    value: entry.value as T,
    providerId: entry.providerId || "unknown",
    model: entry.model,
    createdAt: entry.createdAt,
  };
}

export function setCachedResult(
  key: string,
  namespace: string,
  value: any,
  providerId: string,
  model: string,
  ttlMs: number,
  courseCode?: string
) {
  if (persistentCache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = persistentCache.keys().next().value;
    if (oldestKey) persistentCache.delete(oldestKey);
  }
  const now = Date.now();
  persistentCache.set(key, {
    key,
    namespace,
    courseCode: courseCode ? courseCode.toUpperCase() : undefined,
    providerId,
    model,
    value,
    createdAt: now,
    expiresAt: now + ttlMs,
    hits: 0,
  });
  scheduleCacheFlush();
}

export function invalidateCache(opts?: { namespace?: string; courseCode?: string }): number {
  let removed = 0;
  const ns = opts?.namespace?.trim().toLowerCase();
  const code = opts?.courseCode?.trim().toUpperCase();
  for (const [k, v] of persistentCache.entries()) {
    const nsMatch = !ns || v.namespace.toLowerCase() === ns;
    const codeMatch = !code || v.courseCode === code;
    if (nsMatch && codeMatch) {
      persistentCache.delete(k);
      removed += 1;
    }
  }
  scheduleCacheFlush();
  return removed;
}

export function getCacheStats() {
  const now = Date.now();
  const byNamespace: Record<string, number> = {};
  let totalHits = 0;
  let validCount = 0;
  for (const [k, v] of persistentCache.entries()) {
    if (v.expiresAt <= now) {
      persistentCache.delete(k);
      continue;
    }
    validCount += 1;
    totalHits += v.hits || 0;
    byNamespace[v.namespace] = (byNamespace[v.namespace] || 0) + 1;
  }
  return { entries: validCount, maxEntries: CACHE_MAX_ENTRIES, totalHits, byNamespace };
}

// ==========================================
// LEGACY CONFIG ADAPTER (backward-compat)
// ==========================================
export function getAiConfig() {
  const s = getEngineSettings();
  return {
    freeOnlyMode: FREE_ONLY_MODE,
    defaultModel: s.defaultRoute.model,
    routineModel: s.taskRoutes.generate_questions?.model || s.defaultRoute.model,
    reasoningModel: s.taskRoutes.textbook_process?.model || s.defaultRoute.model,
    tutorModel: s.taskRoutes.tutor?.model || s.defaultRoute.model,
    exploreModel: s.taskRoutes.explore?.model || s.defaultRoute.model,
    textbookModel: s.taskRoutes.textbook_process?.model || s.defaultRoute.model,
    questionGenModel: s.taskRoutes.generate_questions?.model || s.defaultRoute.model,
    dailyLimitPerUser: s.globalLimits.dailyRequestsPerUser,
    enableExternalSearch: s.enableExternalSearch,
    updatedAt: s.updatedAt,
    updatedBy: s.updatedBy,
  };
}

export function updateAiConfig(patch: Record<string, unknown>, updatedBy?: string) {
  const cur = getEngineSettings();
  saveEngineSettings(
    {
      freeOnlyMode: FREE_ONLY_MODE,
      globalLimits: {
        ...cur.globalLimits,
        dailyRequestsPerUser:
          patch.dailyLimitPerUser !== undefined
            ? Math.min(1000, Math.max(1, Number(patch.dailyLimitPerUser) || 60))
            : cur.globalLimits.dailyRequestsPerUser,
      },
      enableExternalSearch:
        typeof patch.enableExternalSearch === "boolean"
          ? patch.enableExternalSearch
          : cur.enableExternalSearch,
    },
    updatedBy
  );
  return getAiConfig();
}

export function resolvePreferredModel(feature: AiTaskKey): string {
  const s = getEngineSettings();
  return s.taskRoutes[feature]?.model || s.defaultRoute.model || MODEL_FLASH_LITE;
}

// ==========================================
// COOLDOWNS, PROVIDER RPM LIMITS & CONCURRENCY
// ==========================================
const modelCooldownUntil = new Map<string, number>();
const providerRpmBuckets = new Map<string, { count: number; resetAt: number }>();

function cooldownKey(providerId: string, model?: string) {
  return model ? `${providerId}:${model}` : providerId;
}

export function isRateLimitError(error: any): boolean {
  if (error instanceof ProviderRequestError) return error.isRateLimit;
  const status = Number(error?.status || error?.code || error?.cause?.status || 0);
  const msg = [error?.message, typeof error?.body === "string" ? error.body : ""].filter(Boolean).join(" ");
  return isRateLimitText(status, msg);
}

export function extractRetryDelay(error: any): string | null {
  if (error instanceof ProviderRequestError && error.retryAfter) return error.retryAfter;
  const msg = [error?.message, typeof error?.body === "string" ? error.body : ""].filter(Boolean).join(" ");
  return extractRetryAfterFromText(msg) || null;
}

function parseRetryDelayMs(retryStr: string | null): number {
  if (!retryStr) return 10 * 60 * 1000;
  let ms = 0;
  const h = retryStr.match(/(\d+(?:\.\d+)?)h/i);
  const m = retryStr.match(/(\d+(?:\.\d+)?)m/i);
  const s = retryStr.match(/(\d+(?:\.\d+)?)s/i);
  if (h) ms += parseFloat(h[1]) * 3600_000;
  if (m) ms += parseFloat(m[1]) * 60_000;
  if (s) ms += parseFloat(s[1]) * 1000;
  if (ms <= 0 && /^\d+$/.test(retryStr.trim())) ms = Number(retryStr.trim()) * 1000;
  if (ms <= 0) return 10 * 60 * 1000;
  // Cap cooldown at 6h so exhausted free quotas stay paused
  return Math.min(ms, 6 * 3600_000);
}

export function isModelCoolingDown(keyOrModel: string): boolean {
  const now = Date.now();
  if ((modelCooldownUntil.get(keyOrModel) || 0) > now) return true;
  for (const [k, until] of modelCooldownUntil.entries()) {
    if (until > now && (k === keyOrModel || k.endsWith(`:${keyOrModel}`))) return true;
  }
  return false;
}

export function clearModelCooldown(key?: string) {
  if (!key) {
    modelCooldownUntil.clear();
    return;
  }
  modelCooldownUntil.delete(key);
  for (const k of Array.from(modelCooldownUntil.keys())) {
    if (k.endsWith(`:${key}`)) modelCooldownUntil.delete(k);
  }
}

function isProviderWithinRpm(provider: StoredProviderConfig): boolean {
  const limit = provider.requestSettings.requestsPerMinute;
  if (!limit || limit <= 0) return true;
  const now = Date.now();
  const bucket = providerRpmBuckets.get(provider.id);
  if (!bucket || now > bucket.resetAt) return true;
  return bucket.count < limit;
}

function consumeProviderRpm(providerId: string) {
  const now = Date.now();
  const bucket = providerRpmBuckets.get(providerId);
  if (!bucket || now > bucket.resetAt) {
    providerRpmBuckets.set(providerId, { count: 1, resetAt: now + 60_000 });
  } else {
    bucket.count += 1;
  }
}

// Concurrency Queue & In-flight Dedupe
const MAX_CONCURRENT_AI = 4;
let activeConcurrency = 0;
const concurrencyQueue: (() => void)[] = [];
const aiInFlightRequests = new Map<string, Promise<any>>();

async function withConcurrencySlot<T>(fn: () => Promise<T>): Promise<T> {
  if (activeConcurrency >= MAX_CONCURRENT_AI) {
    await new Promise<void>((resolve) => concurrencyQueue.push(resolve));
  }
  activeConcurrency += 1;
  try {
    return await fn();
  } finally {
    activeConcurrency -= 1;
    const next = concurrencyQueue.shift();
    if (next) next();
  }
}

export function getInFlightCount(): number {
  return activeConcurrency;
}

// ==========================================
// CANDIDATE ROUTE RESOLUTION (STRICT FREE-ONLY)
// ==========================================
function requiredCapabilitiesForRequest(task: AiTaskKey, req: AiUnifiedRequest): AiCapability[] {
  const meta = ALL_AI_TASKS.find((t) => t.key === task);
  const reqCaps = new Set<AiCapability>(meta?.requiredCapabilities || ["text"]);
  if (req.jsonSchema?.schema) reqCaps.add("json");
  if (Array.isArray(req.input)) {
    if (req.input.some((p) => p.type === "image")) reqCaps.add("vision");
    if (req.input.some((p) => p.type === "document")) reqCaps.add("document");
  }
  return Array.from(reqCaps);
}

function providerSupportsCapabilities(provider: StoredProviderConfig, modelId: string, required: AiCapability[]): boolean {
  const modelEntry = provider.models.find((m) => m.id === modelId);
  const caps = new Set<AiCapability>(modelEntry?.capabilities || provider.capabilities || ["text"]);
  for (const r of required) {
    if (!caps.has(r)) return false;
  }
  return true;
}

let roundRobinCursor = 0;

function findProviderRouteForModel(modelId: string): TaskRoute | undefined {
  const clean = String(modelId || "").trim();
  if (!clean) return undefined;
  for (const p of getStoredProviders()) {
    if (p.providerTier !== "primary" || p.deferred) continue;
    if (p.models.some((m) => m.id === clean)) {
      return { providerId: p.id, model: clean };
    }
  }
  return undefined;
}

function getProviderRemainingQuotaRatio(provider: StoredProviderConfig): number {
  const day = getOrCreateToday();
  const month = getMonthTotals();
  const pb = day.byProvider?.[provider.id];
  const reqToday = pb?.requests || 0;
  const reqMonth = month.requestsByProvider?.[provider.id] || 0;
  const ratios: number[] = [];
  if (provider.freeLimits.dailyRequests !== null && provider.freeLimits.dailyRequests > 0) {
    ratios.push(Math.max(0, (provider.freeLimits.dailyRequests - reqToday) / provider.freeLimits.dailyRequests));
  }
  if (provider.freeLimits.monthlyRequests !== null && provider.freeLimits.monthlyRequests > 0) {
    ratios.push(Math.max(0, (provider.freeLimits.monthlyRequests - reqMonth) / provider.freeLimits.monthlyRequests));
  }
  if (provider.freeLimits.dailyNeurons !== undefined && provider.freeLimits.dailyNeurons !== null && provider.freeLimits.dailyNeurons > 0) {
    ratios.push(Math.max(0, (provider.freeLimits.dailyNeurons - (pb?.neuronsUsed || 0)) / provider.freeLimits.dailyNeurons));
  }
  return ratios.length > 0 ? Math.min(...ratios) : 1;
}

function buildCandidateRoutes(
  task: AiTaskKey,
  req: AiUnifiedRequest,
  preferredOverride?: TaskRoute,
  environment: AiExecutionEnvironment = "production"
): { provider: StoredProviderConfig; apiKey: string; model: string }[] {
  const settings = getEngineSettings();
  const taskMeta = ALL_AI_TASKS.find((t) => t.key === task);
  const isPrivateTask = taskMeta ? !taskMeta.cacheable : false;
  const requiredCaps = requiredCapabilitiesForRequest(task, req);

  const orderedRoutes: TaskRoute[] = [];
  if (preferredOverride) orderedRoutes.push(preferredOverride);
  const taskRoute = settings.taskRoutes[task];
  if (taskRoute) orderedRoutes.push(taskRoute);
  if (settings.defaultRoute) orderedRoutes.push(settings.defaultRoute);
  for (const fb of settings.fallbackOrder || []) {
    orderedRoutes.push(fb);
  }

  // Equal eligibility: automatically append any other enabled approved provider & its capable models
  // so no configured provider is ever silently skipped from fallback.
  for (const p of getStoredProviders()) {
    if (environment === "production" && (p.providerTier !== "primary" || p.deferred)) continue;
    if (!p.enabled) continue;
    orderedRoutes.push({ providerId: p.id, model: p.defaultModel });
    for (const m of p.models) {
      orderedRoutes.push({ providerId: p.id, model: m.id });
    }
  }

  const seen = new Set<string>();
  const ready: { provider: StoredProviderConfig; apiKey: string; model: string }[] = [];
  const now = Date.now();

  for (const route of orderedRoutes) {
    if (!route?.providerId || !route?.model) continue;
    const idKey = `${route.providerId}:${route.model}`;
    if (seen.has(idKey)) continue;
    seen.add(idKey);

    if (isBlockedPaidProvider(route.providerId, route.model)) continue;

    const provider = getStoredProviderById(route.providerId);
    if (!provider || !provider.enabled) continue;
    if (isPrivateTask && !provider.allowPrivateTasks) continue;

    // Hard zero-payment & environment-eligibility gate
    const eligibility = checkFreeModelEligibility(provider, route.model, { environment });
    if (!eligibility.allowed) {
      if (eligibility.suspendProvider) {
        suspendProviderForPricingRisk(provider.id, eligibility.reason || "Paid/unverified pricing detected.");
      }
      continue;
    }

    // Credentials check (each provider strictly uses its own key; Cloudflare also requires Account ID)
    if (provider.requiresAccountId && !resolveProviderAccountId(provider)) continue;
    const keyInfo = resolveProviderApiKey(provider);
    if (!keyInfo.apiKey) continue;

    if (!providerSupportsCapabilities(provider, route.model, requiredCaps)) continue;

    // Hard free quota stop (daily, monthly, neurons) — NEVER silently over-run into paid overages
    if (isProviderQuotaExhaustedToday(provider)) continue;

    // Skip rate-limited / cooling-down model until quota resets
    const cd = modelCooldownUntil.get(cooldownKey(provider.id, route.model)) || 0;
    if (cd > now || !isProviderWithinRpm(provider)) continue;

    ready.push({ provider, apiKey: keyInfo.apiKey, model: route.model });
  }

  if (ready.length <= 1) return ready;

  // Keep an explicit caller override first, then apply the selected equal-treatment routing strategy
  const hasExplicitOverride = Boolean(
    preferredOverride &&
      ready[0].provider.id === preferredOverride.providerId &&
      ready[0].model === preferredOverride.model
  );
  const pinned = hasExplicitOverride ? [ready[0]] : [];
  const pool = hasExplicitOverride ? ready.slice(1) : ready;

  // Pick one primary candidate per provider for fair rotation/ranking, keeping secondary models as fallback
  const primaryPerProvider: typeof pool = [];
  const secondaryModels: typeof pool = [];
  const seenProviders = new Set<string>();
  for (const c of pool) {
    if (!seenProviders.has(c.provider.id)) {
      seenProviders.add(c.provider.id);
      primaryPerProvider.push(c);
    } else {
      secondaryModels.push(c);
    }
  }

  const strategy = settings.routingStrategy || "priority";
  if (strategy === "availability" && primaryPerProvider.length > 1) {
    const today = getOrCreateToday();
    primaryPerProvider.sort((a, b) => {
      const aErr = a.provider.lastError ? 1 : 0;
      const bErr = b.provider.lastError ? 1 : 0;
      if (aErr !== bErr) return aErr - bErr;

      const aRatio = getProviderRemainingQuotaRatio(a.provider);
      const bRatio = getProviderRemainingQuotaRatio(b.provider);
      if (Math.abs(aRatio - bRatio) > 0.05) return bRatio - aRatio;

      const ab = today.byProvider?.[a.provider.id];
      const bb = today.byProvider?.[b.provider.id];
      const aLat = ab && ab.latencySamples > 0 ? ab.totalLatencyMs / ab.latencySamples : 1000;
      const bLat = bb && bb.latencySamples > 0 ? bb.totalLatencyMs / bb.latencySamples : 1000;
      return aLat - bLat;
    });
    return [...pinned, ...primaryPerProvider, ...secondaryModels];
  }

  if (strategy === "round_robin" && primaryPerProvider.length > 1) {
    const offset = roundRobinCursor % primaryPerProvider.length;
    roundRobinCursor = (roundRobinCursor + 1) % 1_000_000;
    const rotated = [
      ...primaryPerProvider.slice(offset),
      ...primaryPerProvider.slice(0, offset),
    ];
    return [...pinned, ...rotated, ...secondaryModels];
  }

  return [...pinned, ...pool];
}

// ==========================================
// CENTRAL FREE-ONLY EXECUTION ENGINE
// ==========================================
function paramsToUnifiedRequest(params: Record<string, any>, fallbackModel: string): AiUnifiedRequest {
  let input: string | AiInputPart[] = "";
  if (typeof params.input === "string") {
    input = params.input;
  } else if (Array.isArray(params.input)) {
    input = params.input.map((p: any) => {
      if (p?.type === "image") {
        return { type: "image", mimeType: p.mime_type || p.mimeType || "image/jpeg", base64Data: p.data || p.base64Data || "" };
      }
      if (p?.type === "document") {
        return { type: "document", mimeType: p.mime_type || p.mimeType || "application/pdf", base64Data: p.data || p.base64Data || "" };
      }
      return { type: "text", text: p?.text || "" };
    });
  }

  const enableSearch = Array.isArray(params.tools) && params.tools.some((t: any) => t?.type === "google_search");
  const jsonSchema = params.response_format?.schema
    ? { schema: params.response_format.schema }
    : undefined;

  return {
    model: fallbackModel,
    systemInstruction: typeof params.system_instruction === "string" ? params.system_instruction : undefined,
    input,
    jsonSchema,
    enableSearch,
    thinkingLevel: params.generation_config?.thinking_level,
    timeoutMs: 45_000,
  };
}

export interface ExecuteAiOptions {
  client?: GoogleGenAI;
  feature: AiTaskKey;
  params: Record<string, any>;
  actorKey?: string;
  cacheKey?: string | null;
  cacheNamespace?: string;
  cacheTtlMs?: number;
  courseCode?: string;
  bypassCache?: boolean;
  preferredRouteOverride?: TaskRoute;
  preferredModelOverride?: string;
  environment?: AiExecutionEnvironment;
}

export interface ExecuteAiResult {
  interaction: { output_text: string; steps: any[] };
  providerId: string;
  model: string;
  cached: boolean;
  fallbackUsed: boolean;
  latencyMs: number;
  inputTokens?: number;
  outputTokens?: number;
  expenditureNaira: 0;
}

export async function executeAiInteraction(opts: ExecuteAiOptions): Promise<ExecuteAiResult> {
  if (!FREE_ONLY_MODE) {
    throw new Error("FREE-ONLY MODE integrity check failed.");
  }

  const taskMeta = ALL_AI_TASKS.find((t) => t.key === opts.feature);
  const canCache = Boolean(opts.cacheKey && !opts.bypassCache && (taskMeta?.cacheable ?? true));

  // 1. Check persistent cache first for reusable tasks (never caches private tasks)
  if (canCache && opts.cacheKey) {
    const hit = getCachedResult<any>(opts.cacheKey);
    if (hit) {
      recordCacheHit(opts.feature);
      return {
        interaction: { output_text: hit.value?.output_text || "", steps: hit.value?.steps || [] },
        providerId: hit.providerId,
        model: hit.model,
        cached: true,
        fallbackUsed: false,
        latencyMs: 0,
        expenditureNaira: 0,
      };
    }

    const inflight = aiInFlightRequests.get(opts.cacheKey);
    if (inflight) return inflight as Promise<ExecuteAiResult>;
  }

  const runLive = async (): Promise<ExecuteAiResult> => {
    const executionEnv: AiExecutionEnvironment = opts.environment || "production";
    const baseReq = paramsToUnifiedRequest(opts.params, resolvePreferredModel(opts.feature));
    const override: TaskRoute | undefined =
      opts.preferredRouteOverride ||
      (opts.preferredModelOverride
        ? findProviderRouteForModel(opts.preferredModelOverride)
        : undefined);

    const candidates = buildCandidateRoutes(opts.feature, baseReq, override, executionEnv);
    if (candidates.length === 0) {
      throw new Error(FRIENDLY_AI_UNAVAILABLE_MESSAGE);
    }

    const errors: string[] = [];
    for (let i = 0; i < candidates.length; i++) {
      const { provider, apiKey, model } = candidates[i];
      const isFallback = i > 0;

      // Double-check free-only & environment gate immediately before calling adapter (never retry on paid)
      const guard = checkFreeModelEligibility(provider, model, { environment: executionEnv });
      if (!guard.allowed) {
        if (guard.suspendProvider) {
          suspendProviderForPricingRisk(provider.id, guard.reason || "Blocked non-free model.");
        }
        continue;
      }

      const adapter = getAdapter(provider.adapter);
      const reqForModel: AiUnifiedRequest = {
        ...baseReq,
        model,
        timeoutMs: provider.requestSettings.timeoutMs || 45_000,
        enableSearch: Boolean(baseReq.enableSearch && provider.capabilities.includes("search_grounding")),
      };

      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          consumeProviderRpm(provider.id);
          const response = await withConcurrencySlot(() =>
            adapter.execute(provider, apiKey, reqForModel)
          );
          modelCooldownUntil.delete(cooldownKey(provider.id, model));

          const neuronsUsed =
            provider.id === "cloudflare"
              ? estimateCloudflareNeurons(response.inputTokens, response.outputTokens)
              : 0;

          recordAiAttempt({
            feature: opts.feature,
            providerId: provider.id,
            model,
            actorKey: opts.actorKey,
            outcome: "success",
            isFallback,
            latencyMs: response.latencyMs,
            inputTokens: response.inputTokens,
            outputTokens: response.outputTokens,
            neuronsUsed,
          });
          setProviderLastError(provider.id, null);

          const steps =
            response.rawSteps && response.rawSteps.length > 0
              ? response.rawSteps
              : response.citations.length > 0
              ? [
                  {
                    type: "model_output",
                    content: [
                      {
                        type: "text",
                        text: response.text,
                        annotations: response.citations.map((c) => ({
                          type: "url_citation",
                          title: c.title,
                          url: c.url,
                        })),
                      },
                    ],
                  },
                ]
              : [];

          if (canCache && opts.cacheKey && opts.cacheNamespace && opts.cacheTtlMs && response.text) {
            setCachedResult(
              opts.cacheKey,
              opts.cacheNamespace,
              { output_text: response.text, steps },
              provider.id,
              model,
              opts.cacheTtlMs,
              opts.courseCode
            );
          }

          return {
            interaction: { output_text: response.text, steps },
            providerId: provider.id,
            model,
            cached: false,
            fallbackUsed: isFallback,
            latencyMs: response.latencyMs,
            inputTokens: response.inputTokens,
            outputTokens: response.outputTokens,
            expenditureNaira: 0,
          };
        } catch (err: any) {
          const isRL = isRateLimitError(err);
          const isRetryable =
            err instanceof ProviderRequestError && err.isRetryable && !isRL && attempt === 0;

          if (isRetryable) {
            await new Promise((r) => setTimeout(r, 800 + Math.floor(Math.random() * 400)));
            continue;
          }

          const errText = redactSecretFromText(
            err?.message || `${provider.displayName} (${model}) failed.`,
            apiKey
          );
          errors.push(`${provider.displayName}/${model}`);
          setProviderLastError(provider.id, errText);

          if (isRL) {
            const delayStr = extractRetryDelay(err);
            modelCooldownUntil.set(cooldownKey(provider.id, model), Date.now() + parseRetryDelayMs(delayStr));
            recordAiAttempt({
              feature: opts.feature,
              providerId: provider.id,
              model,
              actorKey: opts.actorKey,
              outcome: "rate_limit",
              isFallback,
              errorText: errText,
            });
            console.warn(
              `[AI Engine • FREE-ONLY] ${opts.feature} on ${provider.id}/${model} hit free quota/429.${
                i + 1 < candidates.length
                  ? ` Falling back to free ${candidates[i + 1].provider.id}/${candidates[i + 1].model}.`
                  : " All free providers exhausted."
              }`
            );
          } else {
            recordAiAttempt({
              feature: opts.feature,
              providerId: provider.id,
              model,
              actorKey: opts.actorKey,
              outcome: "failure",
              isFallback,
              errorText: errText,
            });
          }
          break;
        }
      }
    }

    throw new Error(`${FRIENDLY_AI_UNAVAILABLE_MESSAGE} (Tried: ${errors.join(", ")})`);
  };

  const promise = runLive().finally(() => {
    if (canCache && opts.cacheKey) aiInFlightRequests.delete(opts.cacheKey);
  });

  if (canCache && opts.cacheKey) {
    aiInFlightRequests.set(opts.cacheKey, promise);
  }
  return promise;
}

// ==========================================
// ADMIN PROVIDER MANAGEMENT API HELPERS
// ==========================================
export function listSafeProviders(): SafeProviderView[] {
  return getStoredProviders().map((p) =>
    toSafeProviderView(p, (pid) => {
      const now = Date.now();
      for (const [k, until] of modelCooldownUntil.entries()) {
        if ((k === pid || k.startsWith(`${pid}:`)) && until > now) return true;
      }
      return false;
    })
  );
}

export async function adminUpsertProvider(input: {
  id?: string;
  displayName?: string;
  enabled?: boolean;
  allowPrivateTasks?: boolean;
  accountId?: string;
  baseUrl?: string;
  apiKey?: string;
  clearApiKey?: boolean;
  models?: ProviderModelEntry[];
  defaultModel?: string;
  capabilities?: AiCapability[];
  requestSettings?: Partial<StoredProviderConfig["requestSettings"]>;
  freeLimits?: Partial<StoredProviderConfig["freeLimits"]>;
  clearPricingSuspension?: boolean;
}): Promise<{ ok: boolean; provider?: SafeProviderView; error?: string }> {
  const rawId = String(input.id || "").trim().toLowerCase();
  if (!rawId) return { ok: false, error: "Provider ID is required." };

  if (isBlockedPaidProvider(rawId, input.displayName)) {
    addSafetyAlert({
      level: "critical",
      providerId: rawId,
      message: `Blocked attempt to configure banned paid provider "${input.displayName || rawId}" under FREE-ONLY MODE.`,
    });
    return {
      ok: false,
      error: "OpenAI and Anthropic are prohibited under MedIQ's strict FREE-ONLY MODE.",
    };
  }

  const existing = getStoredProviderById(rawId);
  if (!existing) {
    return {
      ok: false,
      error: `Provider "${rawId}" is not a recognized built-in provider.`,
    };
  }

  // Validate Ollama custom local/self-hosted URL
  let normalizedBaseUrl = existing.baseUrl;
  if (existing.id === "ollama" && input.baseUrl !== undefined) {
    const check = validateOllamaUrl(input.baseUrl);
    if (!check.ok) return { ok: false, error: check.error };
    normalizedBaseUrl = check.normalizedUrl;
  }

  // Validate Cloudflare Account ID format
  if (existing.id === "cloudflare" && typeof input.accountId === "string" && input.accountId.trim().length > 0 && !input.accountId.includes("••••")) {
    if (!/^[a-f0-9]{16,64}$/i.test(input.accountId.trim())) {
      return { ok: false, error: "Cloudflare Account ID must be a 16–64 character hex identifier." };
    }
  }

  // Validate every incoming model strictly for FREE-ONLY compliance
  let cleanModels: ProviderModelEntry[] | undefined;
  if (Array.isArray(input.models)) {
    cleanModels = [];
    for (const m of input.models) {
      if (!m?.id) continue;
      const res = sanitizeIncomingModelForFreeMode(existing.id, m);
      if (res.ok === false) {
        addSafetyAlert({
          level: "warning",
          providerId: existing.id,
          model: m.id,
          message: res.error,
        });
        return { ok: false, error: res.error };
      }
      cleanModels.push(res.entry);
    }
  }

  // Validate defaultModel is free-allowed if changed
  if (input.defaultModel) {
    const checkList = cleanModels || existing.models;
    const found = checkList.find((m) => m.id === input.defaultModel!.trim());
    if (!found) {
      return { ok: false, error: `Model "${input.defaultModel}" must be added to ${existing.displayName} first.` };
    }
    if (found.freeStatus === "paid" || found.freeStatus === "promotional_only") {
      return { ok: false, error: `Paid or promotional model "${input.defaultModel}" cannot be set as default.` };
    }
  }

  const saved = saveOrUpdateProvider({
    id: existing.id,
    enabled: existing.freeEligibility.suspendedForPricingRisk && !input.clearPricingSuspension
      ? false
      : input.enabled,
    allowPrivateTasks: existing.freeEligibility.restrictedToTesting ? false : input.allowPrivateTasks,
    accountId: input.accountId,
    baseUrl: normalizedBaseUrl,
    apiKeyPlaintext: input.apiKey,
    clearApiKey: input.clearApiKey,
    models: cleanModels && cleanModels.length > 0 ? cleanModels : undefined,
    defaultModel: input.defaultModel,
    capabilities: input.capabilities,
    requestSettings: input.requestSettings,
    freeLimits: input.freeLimits,
    ...(input.clearPricingSuspension
      ? {
          freeEligibility: {
            suspendedForPricingRisk: false,
            suspensionReason: undefined,
          },
        }
      : {}),
  });

  if (input.enabled || input.apiKey || input.clearPricingSuspension) {
    clearModelCooldown();
  }

  return {
    ok: true,
    provider: listSafeProviders().find((p) => p.id === saved.id),
  };
}

export async function testProviderConnection(providerId: string, model?: string) {
  const provider = getStoredProviderById(providerId);
  if (!provider) {
    return {
      ok: false,
      status: "not_configured" as const,
      latencyMs: 0,
      message: "Provider not found.",
      testedModel: model || "",
      checkedAt: new Date().toISOString(),
    };
  }
  if (provider.requiresAccountId && !resolveProviderAccountId(provider)) {
    return {
      ok: false,
      status: "not_configured" as const,
      latencyMs: 0,
      message: `${provider.displayName} requires an Account ID before testing.`,
      testedModel: model || provider.defaultModel,
      checkedAt: new Date().toISOString(),
    };
  }
  const keyInfo = resolveProviderApiKey(provider);
  if (!keyInfo.apiKey) {
    return {
      ok: false,
      status: "not_configured" as const,
      latencyMs: 0,
      message: `No API key configured for ${provider.displayName}.`,
      testedModel: model || provider.defaultModel,
      checkedAt: new Date().toISOString(),
    };
  }

  const targetModel = model || provider.defaultModel;
  const eligibility = checkFreeModelEligibility(provider, targetModel, { isTestingProbe: true });
  if (!eligibility.allowed) {
    return {
      ok: false,
      status: "free_unverified" as const,
      latencyMs: 0,
      message: eligibility.reason || "Blocked by FREE-ONLY MODE.",
      testedModel: targetModel,
      checkedAt: new Date().toISOString(),
    };
  }

  const adapter = getAdapter(provider.adapter);
  const result = await adapter.testConnectivity(provider, keyInfo.apiKey, targetModel);

  // Promote status to free_verified ONLY if terms verified & NOT testing-only
  const finalStatus =
    result.ok && provider.freeEligibility.verifiedFreeTerms && !provider.freeEligibility.restrictedToTesting
      ? "free_verified"
      : result.status;

  setProviderLastTest(providerId, {
    status: finalStatus,
    checkedAt: result.checkedAt,
    latencyMs: result.latencyMs,
    message: result.message,
    testedModel: result.testedModel,
    availableModelsCount: result.availableModels?.length,
  });

  return { ...result, status: finalStatus };
}

/**
 * Admin-only development/testing prompt sandbox.
 * Strictly executes under environment: "testing" so free dev/testing providers
 * (Cohere Trial, NVIDIA NIM Developer Access) can be validated without ever serving
 * live student production traffic or altering production routing/fallbacks.
 */
export async function runDevTestPrompt(
  providerId: string,
  prompt: string,
  model?: string,
  actorKey?: string
): Promise<{
  ok: boolean;
  providerId: string;
  model: string;
  environment: "testing";
  text?: string;
  latencyMs: number;
  inputTokens?: number;
  outputTokens?: number;
  status: string;
  message: string;
  expenditureNaira: 0;
}> {
  const cleanPrompt = String(prompt || "").trim().slice(0, 1000);
  if (!cleanPrompt) {
    return {
      ok: false,
      providerId,
      model: model || "",
      environment: "testing",
      latencyMs: 0,
      status: "invalid_prompt",
      message: "Please enter a non-empty test prompt.",
      expenditureNaira: 0,
    };
  }
  const provider = getStoredProviderById(providerId);
  if (!provider) {
    return {
      ok: false,
      providerId,
      model: model || "",
      environment: "testing",
      latencyMs: 0,
      status: "not_configured",
      message: `Unknown provider "${providerId}".`,
      expenditureNaira: 0,
    };
  }
  if (isBlockedPaidProvider(provider.id, provider.displayName)) {
    return {
      ok: false,
      providerId: provider.id,
      model: model || provider.defaultModel,
      environment: "testing",
      latencyMs: 0,
      status: "blocked_paid",
      message: "Blocked by FREE-ONLY MODE.",
      expenditureNaira: 0,
    };
  }
  const targetModel = (model || provider.defaultModel).trim();
  const guard = checkFreeModelEligibility(provider, targetModel, { environment: "testing" });
  if (!guard.allowed) {
    return {
      ok: false,
      providerId: provider.id,
      model: targetModel,
      environment: "testing",
      latencyMs: 0,
      status: "free_unverified",
      message: guard.reason || "Blocked by FREE-ONLY MODE.",
      expenditureNaira: 0,
    };
  }
  if (provider.requiresAccountId && !resolveProviderAccountId(provider)) {
    return {
      ok: false,
      providerId: provider.id,
      model: targetModel,
      environment: "testing",
      latencyMs: 0,
      status: "not_configured",
      message: `${provider.displayName} requires an Account ID before running a dev/test prompt.`,
      expenditureNaira: 0,
    };
  }
  const keyInfo = resolveProviderApiKey(provider);
  if (!keyInfo.apiKey) {
    return {
      ok: false,
      providerId: provider.id,
      model: targetModel,
      environment: "testing",
      latencyMs: 0,
      status: "not_configured",
      message: `No free developer key configured for ${provider.displayName}. Add one in Admin Settings or server Secrets.`,
      expenditureNaira: 0,
    };
  }
  if (isProviderQuotaExhaustedToday(provider)) {
    return {
      ok: false,
      providerId: provider.id,
      model: targetModel,
      environment: "testing",
      latencyMs: 0,
      status: "quota_exhausted",
      message: `${provider.displayName} has reached its configured free quota limit. Paused until reset (${provider.freeQuota.resetSchedule}).`,
      expenditureNaira: 0,
    };
  }
  if (!isProviderWithinRpm(provider)) {
    return {
      ok: false,
      providerId: provider.id,
      model: targetModel,
      environment: "testing",
      latencyMs: 0,
      status: "rate_limited",
      message: `${provider.displayName} is currently at its per-minute free rate limit. Wait a moment and retry.`,
      expenditureNaira: 0,
    };
  }

  const adapter = getAdapter(provider.adapter);
  const started = Date.now();
  try {
    consumeProviderRpm(provider.id);
    const response = await withConcurrencySlot(() =>
      adapter.execute(provider, keyInfo.apiKey!, {
        model: targetModel,
        systemInstruction: "You are responding inside an isolated MedIQ developer sandbox test. Keep your answer concise (1-3 sentences).",
        input: cleanPrompt,
        maxTokens: Math.min(256, provider.requestSettings.maxTokens || 256),
        timeoutMs: Math.min(25_000, provider.requestSettings.timeoutMs || 25_000),
      })
    );
    const latencyMs = response.latencyMs || Date.now() - started;
    const neuronsUsed =
      provider.id === "cloudflare"
        ? estimateCloudflareNeurons(response.inputTokens, response.outputTokens)
        : 0;
    recordAiAttempt({
      feature: "dev_test_sandbox",
      providerId: provider.id,
      model: targetModel,
      actorKey,
      outcome: "success",
      latencyMs,
      inputTokens: response.inputTokens,
      outputTokens: response.outputTokens,
      neuronsUsed,
    });
    return {
      ok: true,
      providerId: provider.id,
      model: targetModel,
      environment: "testing",
      text: response.text,
      latencyMs,
      inputTokens: response.inputTokens,
      outputTokens: response.outputTokens,
      status: "ok",
      message: `Dev/test prompt succeeded on ${provider.displayName} (${targetModel}) in ${latencyMs}ms at ₦0 spend. Production student routing was not modified.`,
      expenditureNaira: 0,
    };
  } catch (err: any) {
    const latencyMs = Date.now() - started;
    const isRL = isRateLimitError(err);
    const errText = err?.message || `${provider.displayName} dev/test prompt failed.`;
    recordAiAttempt({
      feature: "dev_test_sandbox",
      providerId: provider.id,
      model: targetModel,
      actorKey,
      outcome: isRL ? "rate_limit" : "failure",
      latencyMs,
      errorText: errText,
    });
    if (isRL) {
      const delayStr = extractRetryDelay(err);
      modelCooldownUntil.set(cooldownKey(provider.id, targetModel), Date.now() + parseRetryDelayMs(delayStr));
    }
    return {
      ok: false,
      providerId: provider.id,
      model: targetModel,
      environment: "testing",
      latencyMs,
      status: isRL ? "quota_exhausted" : "error",
      message: errText,
      expenditureNaira: 0,
    };
  }
}

/**
 * Refreshes live model availability and pricing checks where the provider exposes an API catalog.
 * Automatically blocks nonzero-pricing models and raises a critical alert if pricing changed.
 */
export async function refreshProviderModelsAndPricing(providerId: string): Promise<ProviderRefreshResult> {
  const checkedAt = new Date().toISOString();
  const provider = getStoredProviderById(providerId);
  if (!provider) {
    return {
      ok: false,
      providerId,
      checkedAt,
      message: "Provider not found.",
      verifiedFreeModels: [],
      blockedPaidModels: [],
      unverifiedModels: [],
    };
  }

  const keyInfo = resolveProviderApiKey(provider);

  // OpenRouter: live zero-pricing verification via public /api/v1/models
  if (provider.id === "openrouter") {
    const res = await verifyOpenRouterFreeModels(keyInfo.apiKey);
    if (!res.ok) {
      return {
        ok: false,
        providerId,
        checkedAt,
        message: res.error || "Failed to refresh OpenRouter free models.",
        verifiedFreeModels: [],
        blockedPaidModels: [],
        unverifiedModels: [],
      };
    }

    let pricingAlert: string | undefined;
    if (res.blockedPaid.length > 0) {
      pricingAlert = `${res.blockedPaid.length} OpenRouter ":free" model(s) reported nonzero pricing and were blocked.`;
      addSafetyAlert({ level: "critical", providerId: "openrouter", message: pricingAlert });
    }

    if (res.verifiedFree.length > 0) {
      saveOrUpdateProvider({
        id: "openrouter",
        models: res.verifiedFree,
        defaultModel: res.verifiedFree.some((m) => m.id === "openrouter/free")
          ? "openrouter/free"
          : res.verifiedFree[0].id,
        lastPricingCheckAt: checkedAt,
      });
    }

    return {
      ok: true,
      providerId,
      checkedAt,
      message: `Live-verified ${res.verifiedFree.length} zero-cost OpenRouter :free model(s)${
        res.blockedPaid.length ? `; blocked ${res.blockedPaid.length} nonzero-price variant(s).` : "."
      }`,
      verifiedFreeModels: res.verifiedFree.map((m) => m.id),
      blockedPaidModels: res.blockedPaid,
      unverifiedModels: [],
      pricingAlert,
    };
  }

  // Ollama: live local /api/tags scan
  if (provider.id === "ollama") {
    const baseUrl = String(provider.baseUrl || process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434").replace(/\/+$/, "");
    const check = validateOllamaUrl(baseUrl);
    if (!check.ok || !check.normalizedUrl) {
      return {
        ok: false,
        providerId,
        checkedAt,
        message: check.error || "Invalid Ollama URL.",
        verifiedFreeModels: [],
        blockedPaidModels: [],
        unverifiedModels: [],
      };
    }
    try {
      const resp = await fetch(`${check.normalizedUrl}/api/tags`, {
        signal: AbortSignal.timeout(5000),
        redirect: "manual",
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data: any = await resp.json();
      const discovered: ProviderModelEntry[] = (Array.isArray(data?.models) ? data.models : [])
        .map((m: any) => String(m?.name || m?.model || "").trim())
        .filter(Boolean)
        .map((id: string) => ({
          id,
          label: `${id} (Local)`,
          tier: /7b|8b|14b|27b|32b|70b/i.test(id) ? "reasoning" : "routine",
          capabilities: /llava|vision|gemma3/i.test(id) ? ["text", "json", "vision"] : ["text", "json"],
          freeStatus: "verified_free" as const,
          pricing: {
            inputPer1M: 0,
            outputPer1M: 0,
            freeTierEligible: true,
            verifiedAt: checkedAt.split("T")[0],
            note: "Local model discovered on running Ollama server (₦0 external cost).",
          },
        }));
      if (discovered.length > 0) {
        saveOrUpdateProvider({
          id: "ollama",
          models: discovered,
          defaultModel: discovered[0].id,
          lastPricingCheckAt: checkedAt,
        });
      }
      return {
        ok: true,
        providerId,
        checkedAt,
        message:
          discovered.length > 0
            ? `Discovered ${discovered.length} local Ollama model(s) at ₦0 external cost.`
            : "Ollama server is reachable but no local models are installed yet.",
        verifiedFreeModels: discovered.map((m) => m.id),
        blockedPaidModels: [],
        unverifiedModels: [],
      };
    } catch {
      return {
        ok: false,
        providerId,
        checkedAt,
        message: `Ollama server is not reachable at ${check.normalizedUrl}. Start Ollama locally or configure a self-hosted server URL.`,
        verifiedFreeModels: [],
        blockedPaidModels: [],
        unverifiedModels: [],
      };
    }
  }

  // Google Gemini: live model availability via x-goog-api-key header (never in query string)
  if (provider.id === "gemini" && keyInfo.apiKey) {
    try {
      const resp = await safeFetchJson(
        "https://generativelanguage.googleapis.com/v1beta/models",
        { method: "GET", headers: { "x-goog-api-key": keyInfo.apiKey } },
        10_000,
        "generativelanguage.googleapis.com"
      );
      if (!resp.ok || !Array.isArray(resp.json?.models)) {
        return {
          ok: false,
          providerId,
          checkedAt,
          message: `Google Gemini /models returned HTTP ${resp.status}.`,
          verifiedFreeModels: [],
          blockedPaidModels: [],
          unverifiedModels: [],
        };
      }
      const liveIds = new Set<string>(
        resp.json.models
          .map((m: any) => String(m?.name || "").replace(/^models\//, "").trim())
          .filter(Boolean)
      );
      const verified = provider.models.filter((m) => liveIds.has(m.id) && m.freeStatus === "verified_free").map((m) => m.id);
      const unverified = provider.models.filter((m) => liveIds.has(m.id) && m.freeStatus !== "verified_free").map((m) => m.id);
      const missing = provider.models.filter((m) => !liveIds.has(m.id)).map((m) => m.id);
      saveOrUpdateProvider({ id: provider.id, lastPricingCheckAt: checkedAt });
      return {
        ok: true,
        providerId,
        checkedAt,
        message: `Checked ${liveIds.size} live model(s) on Google Gemini. ${verified.length} verified free, ${unverified.length} unverified${
          missing.length ? `, ${missing.length} configured model(s) not listed on your key.` : "."
        }`,
        verifiedFreeModels: verified,
        blockedPaidModels: missing,
        unverifiedModels: unverified,
      };
    } catch (err: any) {
      return {
        ok: false,
        providerId,
        checkedAt,
        message: redactSecretFromText(err?.message || "Could not refresh Google Gemini models.", keyInfo.apiKey),
        verifiedFreeModels: [],
        blockedPaidModels: [],
        unverifiedModels: [],
      };
    }
  }

  // Cohere: live model availability via /v1/models
  if (provider.id === "cohere" && keyInfo.apiKey) {
    try {
      const resp = await safeFetchJson(
        "https://api.cohere.com/v1/models",
        { method: "GET", headers: { Authorization: `Bearer ${keyInfo.apiKey}` } },
        10_000,
        "api.cohere.com"
      );
      if (!resp.ok || !Array.isArray(resp.json?.models)) {
        return {
          ok: false,
          providerId,
          checkedAt,
          message: `Cohere /v1/models returned HTTP ${resp.status}.`,
          verifiedFreeModels: [],
          blockedPaidModels: [],
          unverifiedModels: [],
        };
      }
      const liveIds = new Set<string>(resp.json.models.map((m: any) => String(m?.name || "").trim()).filter(Boolean));
      const verified = provider.models.filter((m) => liveIds.has(m.id) && m.freeStatus === "verified_free").map((m) => m.id);
      const unverified = provider.models.filter((m) => liveIds.has(m.id) && m.freeStatus !== "verified_free").map((m) => m.id);
      const missing = provider.models.filter((m) => !liveIds.has(m.id)).map((m) => m.id);
      saveOrUpdateProvider({ id: provider.id, lastPricingCheckAt: checkedAt });
      return {
        ok: true,
        providerId,
        checkedAt,
        message: `Checked ${liveIds.size} live model(s) on Cohere. ${verified.length} verified free, ${unverified.length} unverified${
          missing.length ? `, ${missing.length} configured model(s) not listed on your key.` : "."
        }`,
        verifiedFreeModels: verified,
        blockedPaidModels: missing,
        unverifiedModels: unverified,
      };
    } catch (err: any) {
      return {
        ok: false,
        providerId,
        checkedAt,
        message: redactSecretFromText(err?.message || "Could not refresh Cohere models.", keyInfo.apiKey),
        verifiedFreeModels: [],
        blockedPaidModels: [],
        unverifiedModels: [],
      };
    }
  }

  // Cloudflare Workers AI: live model catalog check when both token and Account ID exist
  if (provider.id === "cloudflare" && keyInfo.apiKey) {
    const accountId = resolveProviderAccountId(provider);
    if (accountId) {
      try {
        const resp = await safeFetchJson(
          `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/models/search?per_page=100`,
          { method: "GET", headers: { Authorization: `Bearer ${keyInfo.apiKey}` } },
          10_000,
          "api.cloudflare.com"
        );
        if (!resp.ok || !Array.isArray(resp.json?.result)) {
          return {
            ok: false,
            providerId,
            checkedAt,
            message: `Cloudflare Workers AI model search returned HTTP ${resp.status}.`,
            verifiedFreeModels: [],
            blockedPaidModels: [],
            unverifiedModels: [],
          };
        }
        const liveIds = new Set<string>(resp.json.result.map((m: any) => String(m?.name || "").trim()).filter(Boolean));
        const verified = provider.models.filter((m) => liveIds.has(m.id) && m.freeStatus === "verified_free").map((m) => m.id);
        const unverified = provider.models.filter((m) => liveIds.has(m.id) && m.freeStatus !== "verified_free").map((m) => m.id);
        const missing = provider.models.filter((m) => !liveIds.has(m.id)).map((m) => m.id);
        saveOrUpdateProvider({ id: provider.id, lastPricingCheckAt: checkedAt });
        return {
          ok: true,
          providerId,
          checkedAt,
          message: `Checked ${liveIds.size} live model(s) on Cloudflare Workers AI. ${verified.length} verified free, ${unverified.length} unverified${
            missing.length ? `, ${missing.length} configured model(s) not listed on your account.` : "."
          }`,
          verifiedFreeModels: verified,
          blockedPaidModels: missing,
          unverifiedModels: unverified,
        };
      } catch (err: any) {
        return {
          ok: false,
          providerId,
          checkedAt,
          message: redactSecretFromText(err?.message || "Could not refresh Cloudflare Workers AI models.", keyInfo.apiKey),
          verifiedFreeModels: [],
          blockedPaidModels: [],
          unverifiedModels: [],
        };
      }
    }
  }

  // Groq / NVIDIA NIM (and other OpenAI-compatible): live /models availability check when key exists
  if (provider.adapter === "openai_compatible" && provider.baseUrl && keyInfo.apiKey) {
    try {
      const host = new URL(provider.baseUrl).hostname;
      const resp = await safeFetchJson(
        `${provider.baseUrl.replace(/\/+$/, "")}/models`,
        { method: "GET", headers: { Authorization: `Bearer ${keyInfo.apiKey}` } },
        10_000,
        host
      );
      if (!resp.ok || !Array.isArray(resp.json?.data)) {
        return {
          ok: false,
          providerId,
          checkedAt,
          message: `${provider.displayName} /models returned HTTP ${resp.status}.`,
          verifiedFreeModels: [],
          blockedPaidModels: [],
          unverifiedModels: [],
        };
      }
      const liveIds = new Set<string>(resp.json.data.map((m: any) => String(m?.id || "").trim()).filter(Boolean));
      const verified = provider.models
        .filter((m) => liveIds.has(m.id) && m.freeStatus === "verified_free")
        .map((m) => m.id);
      const unverified = provider.models
        .filter((m) => liveIds.has(m.id) && m.freeStatus !== "verified_free")
        .map((m) => m.id);
      const missing = provider.models.filter((m) => !liveIds.has(m.id)).map((m) => m.id);
      saveOrUpdateProvider({ id: provider.id, lastPricingCheckAt: checkedAt });
      return {
        ok: true,
        providerId,
        checkedAt,
        message: `Checked ${liveIds.size} live model(s) on ${provider.displayName}. ${verified.length} verified free, ${unverified.length} unverified${
          missing.length ? `, ${missing.length} configured model(s) not listed on your key.` : "."
        }`,
        verifiedFreeModels: verified,
        blockedPaidModels: missing,
        unverifiedModels: unverified,
      };
    } catch (err: any) {
      return {
        ok: false,
        providerId,
        checkedAt,
        message: redactSecretFromText(err?.message || `Could not refresh ${provider.displayName} models.`, keyInfo.apiKey),
        verifiedFreeModels: [],
        blockedPaidModels: [],
        unverifiedModels: [],
      };
    }
  }

  // Fallback for providers without public pricing API or unconfigured key
  saveOrUpdateProvider({ id: provider.id, lastPricingCheckAt: checkedAt });
  return {
    ok: true,
    providerId,
    checkedAt,
    message: `${provider.displayName} catalog reviewed against configured policy (${
      provider.freeEligibility.restrictedToTesting ? "testing-only" : provider.freeEligibility.verifiedFreeTerms ? "free tier verified" : "unverified"
    }). Add an API key to query live account availability.`,
    verifiedFreeModels: provider.models.filter((m) => m.freeStatus === "verified_free").map((m) => m.id),
    blockedPaidModels: provider.models.filter((m) => m.freeStatus === "paid").map((m) => m.id),
    unverifiedModels: provider.models.filter((m) => m.freeStatus !== "verified_free" && m.freeStatus !== "paid").map((m) => m.id),
  };
}

export function updateRoutingAndLimits(patch: Partial<AiEngineSettings>, updatedBy?: string) {
  const validateRoute = (r?: TaskRoute) => {
    if (!r) return { ok: true };
    if (isBlockedPaidProvider(r.providerId, r.model)) {
      return { ok: false, error: `Blocked by FREE-ONLY MODE: "${r.providerId}/${r.model}" is prohibited.` };
    }
    const provider = getStoredProviderById(r.providerId);
    if (!provider) return { ok: false, error: `Unknown provider "${r.providerId}".` };
    if (provider.providerTier === "deferred" || provider.deferred) {
      return {
        ok: false,
        error: `${provider.displayName} is deferred for future activation and cannot be assigned to live student tasks or production fallback.`,
      };
    }
    if (provider.providerTier === "dev_testing" || provider.freeEligibility.restrictedToTesting) {
      return {
        ok: false,
        error: `${provider.displayName} is enabled for free development/testing only and cannot be assigned to live student tasks or production fallback.`,
      };
    }
    const check = checkFreeModelEligibility(provider, r.model, { environment: "production" });
    if (!check.allowed) return { ok: false, error: check.reason || "Model not eligible under FREE-ONLY MODE." };
    return { ok: true };
  };

  if (patch.defaultRoute) {
    const v = validateRoute(patch.defaultRoute);
    if (!v.ok) throw new Error(v.error);
  }
  if (patch.fallbackOrder) {
    for (const r of patch.fallbackOrder) {
      const v = validateRoute(r);
      if (!v.ok) throw new Error(v.error);
    }
  }
  if (patch.taskRoutes) {
    for (const r of Object.values(patch.taskRoutes)) {
      if (!r) continue;
      const v = validateRoute(r);
      if (!v.ok) throw new Error(v.error);
    }
  }
  return saveEngineSettings({ ...patch, freeOnlyMode: FREE_ONLY_MODE }, updatedBy);
}

export function clearAiSafetyAlerts() {
  clearSafetyAlerts();
}

// ==========================================
// COMPREHENSIVE FREE-ONLY USAGE & QUOTA REPORT
// ==========================================
export function getUsageSummary() {
  const today = getOrCreateToday();
  const month = getMonthTotals();
  const settings = getEngineSettings();
  const store = getUsageStoreRaw();
  const avg = (sum: number, n: number) => (n > 0 ? Math.round(sum / n) : 0);

  const byProvider = getStoredProviders().map((p) => {
    const b = today.byProvider?.[p.id];
    const reqToday = b?.requests || 0;
    const reqMonth = month.requestsByProvider?.[p.id] || 0;
    const dailyCap = p.freeLimits.dailyRequests;
    const monthlyCap = p.freeLimits.monthlyRequests;
    const neuronsUsedToday = b?.neuronsUsed || 0;
    const status = toSafeProviderView(p, (pid) => {
      const now = Date.now();
      for (const [k, until] of modelCooldownUntil.entries()) {
        if ((k === pid || k.startsWith(`${pid}:`)) && until > now) return true;
      }
      return false;
    }).connectionStatus;

    return {
      providerId: p.id,
      displayName: p.displayName,
      providerTier: p.providerTier,
      deferred: Boolean(p.deferred),
      paidOnly: false as const,
      allowedEnvironments: getAllowedEnvironmentsForProvider(p),
      enabled: p.enabled,
      status,
      restrictedToTesting: p.freeEligibility.restrictedToTesting,
      requestsToday: reqToday,
      dailyLimit: dailyCap,
      dailyRemaining: dailyCap !== null ? Math.max(0, dailyCap - reqToday) : null,
      requestsMonth: reqMonth,
      monthlyLimit: monthlyCap,
      monthlyRemaining: monthlyCap !== null ? Math.max(0, monthlyCap - reqMonth) : null,
      neuronsUsedToday,
      dailyNeuronLimit: p.freeLimits.dailyNeurons ?? null,
      successesToday: b?.successes || 0,
      failuresToday: b?.failures || 0,
      rateLimited429Today: b?.rateLimited429 || 0,
      avgLatencyMs: avg(b?.totalLatencyMs || 0, b?.latencySamples || 0),
      inputTokensToday: b?.inputTokens || 0,
      outputTokensToday: b?.outputTokens || 0,
      quotaExhausted: isProviderQuotaExhaustedToday(p),
      resetSchedule: p.freeQuota.resetSchedule,
      quotaResetAt: getNextDailyResetUtc(),
      lastError: p.lastError || null,
      lastErrorAt: p.lastErrorAt || null,
      termsNotice: p.freeEligibility.termsNotice || null,
      expenditureNaira: 0,
    };
  });

  const modelQuotaEstimates = getStoredProviders().flatMap((p) =>
    p.models.map((m) => {
      const b = today.byModel?.[`${p.id}:${m.id}`] || today.byModel?.[m.id];
      const used = b?.requests || 0;
      const obs = store.observedLimits[m.id];
      const cd = modelCooldownUntil.get(cooldownKey(p.id, m.id)) || 0;
      return {
        providerId: p.id,
        providerName: p.displayName,
        model: m.id,
        label: m.label,
        tier: m.tier,
        freeStatus: m.freeStatus,
        requestsToday: used,
        successesToday: b?.successes || 0,
        failuresToday: b?.failures || 0,
        rateLimited429Today: b?.rateLimited429 || 0,
        avgLatencyMs: avg(b?.totalLatencyMs || 0, b?.latencySamples || 0),
        inputTokensToday: b?.inputTokens || 0,
        outputTokensToday: b?.outputTokens || 0,
        coolingDown: cd > Date.now(),
        observedDailyLimit: obs?.dailyLimit ?? null,
        estimatedRemaining: obs ? Math.max(0, obs.dailyLimit - used) : null,
        limitNote: obs
          ? `Observed from provider 429 (${obs.dailyLimit}/day on ${obs.observedAt.split("T")[0]}).`
          : m.pricing.note || "Free-tier quota managed by provider.",
      };
    })
  );

  // Build quota + safety alerts
  const alerts: { level: "warning" | "critical"; message: string }[] = getSafetyAlerts().map((a) => ({
    level: a.level,
    message: a.message,
  }));
  const pct = settings.globalLimits.alertThresholdPct || 80;
  for (const row of byProvider) {
    if (row.quotaExhausted) {
      alerts.push({
        level: "critical",
        message: `${row.displayName} reached its free quota limit today. Stopped until reset (${row.resetSchedule}).`,
      });
    } else if (row.dailyLimit && row.requestsToday / row.dailyLimit >= pct / 100) {
      alerts.push({
        level: "warning",
        message: `${row.displayName} is at ${Math.round((row.requestsToday / row.dailyLimit) * 100)}% of its daily free cap (${row.requestsToday}/${row.dailyLimit}).`,
      });
    }
  }

  const history = Object.values(store.days)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 14)
    .map((d) => ({
      date: d.date,
      totalRequests: d.totalRequests,
      successfulRequests: d.successfulRequests,
      failedRequests: d.failedRequests,
      rateLimit429Count: d.rateLimit429Count,
      cacheHits: d.cacheHits,
      fallbackCount: d.fallbackCount,
      avgLatencyMs: avg(d.totalLatencyMs || 0, d.latencySamples || 0),
      expenditureNaira: 0,
    }));

  return {
    freeOnlyMode: FREE_ONLY_MODE,
    expenditureNaira: MONTHLY_EXPENDITURE_NAIRA,
    today: {
      date: today.date,
      totalRequests: today.totalRequests,
      successfulRequests: today.successfulRequests,
      failedRequests: today.failedRequests,
      rateLimit429Count: today.rateLimit429Count,
      cacheHits: today.cacheHits,
      fallbackCount: today.fallbackCount,
      avgLatencyMs: avg(today.totalLatencyMs || 0, today.latencySamples || 0),
      inputTokens: today.inputTokens || 0,
      outputTokens: today.outputTokens || 0,
      expenditureNaira: 0,
      byFeature: today.byFeature,
      lastProviderUsed: today.lastProviderUsed || null,
      lastModelUsed: today.lastModelUsed || null,
      lastError: today.lastError || null,
    },
    month,
    byProvider,
    modelQuotaEstimates,
    alerts,
    history,
    cache: getCacheStats(),
    queue: {
      activeInFlight: activeConcurrency,
      queued: concurrencyQueue.length,
      dedupeEntries: aiInFlightRequests.size,
    },
    config: getAiConfig(),
    settings,
    tasks: ALL_AI_TASKS,
  };
}

// ==========================================
// FIREBASE ADMIN BEARER TOKEN VERIFICATION
// ==========================================
const BOOTSTRAPPED_ADMIN_EMAIL = "chukwuemekavictor726@gmail.com";

export async function verifySignedInRequest(
  authHeader: string | undefined,
  firebaseConfig: { apiKey: string }
): Promise<{ ok: boolean; uid?: string; email?: string; emailVerified?: boolean; error?: string }> {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return { ok: false, error: "Sign-in token required." };
  }
  const idToken = authHeader.slice("Bearer ".length).trim();
  if (!idToken) return { ok: false, error: "Empty authorization token." };

  try {
    const lookupResp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!lookupResp.ok) return { ok: false, error: "Invalid or expired Firebase sign-in token." };
    const lookupJson: any = await lookupResp.json();
    const user = lookupJson?.users?.[0];
    const uid = user?.localId as string | undefined;
    if (!uid) return { ok: false, error: "Token did not resolve to a valid user." };
    return {
      ok: true,
      uid,
      email: String(user?.email || "").toLowerCase(),
      emailVerified: Boolean(user?.emailVerified),
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || "Failed to verify sign-in token." };
  }
}

export async function verifyAdminRequest(
  authHeader: string | undefined,
  firebaseConfig: { apiKey: string; projectId: string; firestoreDatabaseId: string }
): Promise<{ ok: boolean; uid?: string; email?: string; error?: string }> {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return { ok: false, error: "Administrator sign-in token required." };
  }
  const idToken = authHeader.slice("Bearer ".length).trim();
  if (!idToken) return { ok: false, error: "Empty authorization token." };

  try {
    const lookupResp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!lookupResp.ok) return { ok: false, error: "Invalid or expired Firebase sign-in token." };
    const lookupJson: any = await lookupResp.json();
    const user = lookupJson?.users?.[0];
    const uid = user?.localId as string | undefined;
    const email = String(user?.email || "").toLowerCase();
    const emailVerified = Boolean(user?.emailVerified);
    if (!uid) return { ok: false, error: "Token did not resolve to a valid user." };

    if (email === BOOTSTRAPPED_ADMIN_EMAIL && emailVerified) {
      return { ok: true, uid, email };
    }

    const dbId = firebaseConfig.firestoreDatabaseId || "(default)";
    const adminDocUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseConfig.projectId
    )}/databases/${encodeURIComponent(dbId)}/documents/admins/${encodeURIComponent(uid)}`;
    const adminResp = await fetch(adminDocUrl, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (adminResp.ok) return { ok: true, uid, email };

    return { ok: false, error: "Administrator privileges are required for this action." };
  } catch (err: any) {
    return { ok: false, error: err?.message || "Failed to verify administrator token." };
  }
}
