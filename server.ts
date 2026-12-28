import express, { Request, Response, NextFunction } from "express";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import multer from "multer";
import JSZip from "jszip";
import { z } from "zod";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";
import {
  ALL_AI_TASKS,
  APPROVED_MODELS,
  CACHE_TTL_MS,
  FREE_ONLY_MODE,
  MODEL_FLASH_LITE,
  MODEL_HELIUM,
  MODEL_METADATA,
  MONTHLY_EXPENDITURE_NAIRA,
  adminUpsertProvider,
  buildCacheKey,
  clearAiSafetyAlerts,
  clearModelCooldown,
  executeAiInteraction,
  extractRetryDelay,
  getAiConfig,
  getCacheStats,
  getEngineSettings,
  getInFlightCount,
  getUsageSummary,
  hashDigest,
  invalidateCache,
  isApprovedModel,
  isModelCoolingDown,
  isRateLimitError,
  listSafeProviders,
  refreshProviderModelsAndPricing,
  resolvePreferredModel,
  runDevTestPrompt,
  testProviderConnection,
  updateAiConfig,
  updateRoutingAndLimits,
  verifyAdminRequest,
  verifySignedInRequest,
} from "./server/aiEngine";
import {
  checkSingleSessionQuestion,
  createCbtSession,
  getStoredCbtSession,
  gradeStoredCbtSession,
  verifySessionToken,
} from "./server/cbtEngine";
import {
  filterGeneratedQuestionsSemantically,
  getDedupExclusions,
  getDedupHistory,
  getDedupSettings,
  removeDedupExclusion,
  runServerAudit,
  runServerImportAnalysis,
  saveDedupSettings,
  upsertDedupExclusion,
} from "./server/dedupEngine";

dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json({ limit: "25mb" }));

// CORS allowlist so static deployments (e.g., GitHub Pages) can call this backend safely
const EXTRA_ALLOWED_ORIGINS = (process.env.CORS_ALLOWED_ORIGINS || "")
  .split(",")
  .map((o) => o.trim().replace(/\/+$/, ""))
  .filter(Boolean);

function isOriginAllowed(origin: string): boolean {
  if (!origin) return false;
  const normalized = origin.replace(/\/+$/, "");
  if (EXTRA_ALLOWED_ORIGINS.includes(normalized)) return true;
  if (normalized === "https://chukwuemekabuild.github.io") return true;
  try {
    const parsed = new URL(normalized);
    if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") return true;
    if (parsed.protocol === "https:" && /\.run\.app$/i.test(parsed.hostname)) return true;
  } catch {
    return false;
  }
  return false;
}

app.use((req: Request, res: Response, next: NextFunction) => {
  const origin = typeof req.headers.origin === "string" ? req.headers.origin : "";
  if (origin && isOriginAllowed(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Mediq-User");
    res.setHeader("Access-Control-Max-Age", "600");
  }
  if (req.method === "OPTIONS" && req.path.startsWith("/api/")) {
    return res.status(204).end();
  }
  next();
});

// ==========================================
// CENTRALIZED MULTI-PROVIDER AI ENGINE
// All provider credentials, adapters, routing & fallbacks live in ./server/aiEngine.ts
// ==========================================
function getAIClient(): undefined {
  // Retained as a no-op helper so route handlers never block non-Gemini providers
  // when GEMINI_API_KEY is unset or Gemini is disabled by the administrator.
  return undefined;
}

function loadPublicFirebaseConfig(): { apiKey: string; projectId: string; firestoreDatabaseId: string } {
  try {
    const raw = fs.readFileSync(path.resolve(process.cwd(), "firebase-applet-config.json"), "utf-8");
    const parsed = JSON.parse(raw);
    return {
      apiKey: String(parsed.apiKey || ""),
      projectId: String(parsed.projectId || ""),
      firestoreDatabaseId: String(parsed.firestoreDatabaseId || "(default)"),
    };
  } catch {
    return { apiKey: "", projectId: "", firestoreDatabaseId: "(default)" };
  }
}

function getActorKey(req: Request): string {
  const uidHeader = req.headers["x-mediq-user"];
  if (typeof uidHeader === "string" && uidHeader.trim().length > 0 && uidHeader.length <= 128) {
    return `u:${uidHeader.trim()}`;
  }
  return `ip:${req.ip || "local"}`;
}

function validateGeneratedQuestions(items: any[], questionType: string): any[] {
  const out: any[] = [];
  for (const q of items) {
    if (!q || typeof q.question !== "string") continue;
    const stem = q.question.trim();
    if (stem.length < 8) continue;
    let ans = String(q.correct_answer ?? "").trim();
    if (!ans) continue;
    const exp = String(q.explanation || "").trim();
    if (exp.length < 6) continue;

    if (questionType === "mcq") {
      const opts = [q.option_a, q.option_b, q.option_c, q.option_d].map((o) => String(o || "").trim());
      const uniqueOpts = new Set(opts.map((o) => o.toLowerCase()).filter(Boolean));
      if (opts.some((o) => !o) || uniqueOpts.size < 4) continue;
      ans = ans.toUpperCase().replace(/[^ABCD]/g, "").slice(0, 1);
      if (!["A", "B", "C", "D"].includes(ans)) continue;
    } else if (questionType === "true_false") {
      ans = ans.toUpperCase().startsWith("T") || ans.toUpperCase() === "A" ? "A" : "B";
    }

    out.push({
      ...q,
      question: stem,
      correct_answer: ans,
      explanation: exp,
    });
  }
  return out;
}

// Extract genuine url_citation annotations from Interactions API steps
function extractCitations(interaction: any): { title: string; url: string; accessedAt: string }[] {
  const seen = new Set<string>();
  const sources: { title: string; url: string; accessedAt: string }[] = [];
  const today = new Date().toISOString().split("T")[0];

  for (const step of interaction?.steps ?? []) {
    if (step?.type === "model_output") {
      for (const block of step.content ?? []) {
        if (block?.type === "text") {
          for (const ann of block.annotations ?? []) {
            if (ann?.type === "url_citation" && ann?.url && /^https?:\/\//i.test(ann.url)) {
              if (!seen.has(ann.url)) {
                seen.add(ann.url);
                sources.push({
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
  return sources;
}

// Safely parse JSON text emitted by Gemini
function safeParseJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  const trimmed = raw.trim().replace(/^```json\s*/i, "").replace(/```$/, "").trim();
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    return fallback;
  }
}

// Simple in-memory rate limiter for AI endpoints
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function aiRateLimit(req: Request, res: Response, next: NextFunction) {
  const ip = req.ip || "local";
  const now = Date.now();
  const bucket = rateBuckets.get(ip);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(ip, { count: 1, resetAt: now + 60_000 });
    return next();
  }
  if (bucket.count >= 25) {
    return res.status(429).json({
      success: false,
      code: "RATE_LIMIT",
      error: "Too many AI requests in a short window. Please wait a minute before trying again.",
    });
  }
  bucket.count += 1;
  next();
}

// Safe error message formatter
function handleGeminiError(res: Response, error: any, context: string) {
  if (isRateLimitError(error)) {
    const retryAfter = extractRetryDelay(error);
    console.warn(`[AI Rate Limit] ${context}: quota exceeded${retryAfter ? ` (retry in ${retryAfter})` : ""}.`);
    return res.status(429).json({
      success: false,
      code: "RATE_LIMIT",
      retryAfter: retryAfter || undefined,
      error: retryAfter
        ? `The free-tier AI quota is temporarily exhausted. Please retry in ${retryAfter}, or attach a billing-enabled API key in Settings > Secrets for higher limits.`
        : "The free-tier AI quota is temporarily exhausted. Please wait and retry shortly, or attach a billing-enabled API key in Settings > Secrets for higher limits.",
    });
  }
  console.error(`${context} Error:`, error?.message || error);
  const status = Number(error?.status || error?.code || 500);
  const rawMsg = error?.message || `Failed to complete ${context}. Please check configuration and try again.`;
  const message =
    status === 403 || status === 401
      ? `API key authorization failed for ${context}. Please check your API key in Settings > Secrets.`
      : rawMsg;
  res.status(status >= 400 && status < 600 ? status : 500).json({
    success: false,
    error: message,
  });
}

const CHALLENGE_HMAC_SECRET = process.env.CHALLENGE_HMAC_SECRET || crypto.randomBytes(32).toString("hex");

function normalizeQuestionStem(text: string): string {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function dedupeQuestions<
  T extends {
    id?: string;
    question?: string;
    option_a?: string;
    option_b?: string;
    option_c?: string;
    option_d?: string;
    correct_answer?: string;
    subject?: string;
    topic?: string;
    courseCode?: string;
  }
>(items: T[], existingStems: string[] = []): T[] {
  return filterGeneratedQuestionsSemantically(items, existingStems);
}

function getCurrentPeriodKey(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function computeDirStats(dirPath: string): { fileCount: number; totalBytes: number } {
  let fileCount = 0;
  let totalBytes = 0;
  if (!fs.existsSync(dirPath)) return { fileCount: 0, totalBytes: 0 };
  const walk = (curr: string) => {
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(curr, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(curr, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && !entry.name.endsWith(".meta.json")) {
        try {
          const st = fs.statSync(full);
          fileCount += 1;
          totalBytes += st.size;
        } catch {
          // ignore transient files
        }
      }
    }
  };
  walk(dirPath);
  return { fileCount, totalBytes };
}

// ==========================================
// HEALTH & PROVIDER STATUS
// ==========================================
app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    app: "MEDIQ Intelligent Learning Platform",
    time: new Date().toISOString(),
  });
});

app.get("/api/ai/providers/status", (req, res) => {
  const cfg = getAiConfig();
  const usage = getUsageSummary();
  const safeProviders = listSafeProviders();
  const geminiView = safeProviders.find((p) => p.id === "gemini");
  const providersMap: Record<string, any> = {};
  for (const p of safeProviders) {
    providersMap[p.id] = {
      id: p.id,
      label: p.displayName,
      configured: p.hasKey && p.hasAccountId,
      enabled: p.enabled,
      providerTier: p.providerTier,
      deferred: p.deferred,
      paidOnly: false,
      allowedEnvironments: p.allowedEnvironments,
      connectionStatus: p.connectionStatus,
      restrictedToTesting: p.freeEligibility.restrictedToTesting,
      defaultModel: p.defaultModel,
      coolingDown: p.coolingDown,
      quotaExhaustedToday: p.quotaExhaustedToday,
      searchGrounding: p.capabilities.includes("search_grounding") && cfg.enableExternalSearch,
      ...(p.id === "gemini"
        ? {
            routineModel: cfg.routineModel,
            reasoningModel: cfg.reasoningModel,
            questionGenModel: cfg.questionGenModel,
            tutorModel: cfg.tutorModel,
            exploreModel: cfg.exploreModel,
            textbookModel: cfg.textbookModel,
            fallbackModel: cfg.defaultModel === MODEL_FLASH_LITE ? MODEL_HELIUM : MODEL_FLASH_LITE,
            primaryCoolingDown: isModelCoolingDown(MODEL_HELIUM),
            flashLiteCoolingDown: isModelCoolingDown(MODEL_FLASH_LITE),
          }
        : {}),
    };
  }
  const settings = getEngineSettings();
  const eligibleModels = safeProviders
    .filter((p) => p.providerTier === "primary" && !p.deferred)
    .flatMap((p) =>
      p.models
        .filter((m) => m.freeStatus === "verified_free")
        .map((m) => ({
          id: m.id,
          providerId: p.id,
          providerName: p.displayName,
          label: m.label,
          tier: m.tier,
          capabilities: m.capabilities,
          notes: m.pricing.note || p.freeEligibility.policySummary,
        }))
    );

  res.json({
    success: true,
    freeOnlyMode: FREE_ONLY_MODE,
    expenditureNaira: MONTHLY_EXPENDITURE_NAIRA,
    routingStrategy: settings.routingStrategy || "priority",
    defaultProviderId: settings.defaultRoute?.providerId || "gemini",
    defaultModel: settings.defaultRoute?.model || cfg.defaultModel,
    providers: providersMap,
    primaryCount: safeProviders.filter((p) => p.providerTier === "primary").length,
    approvedProvidersCount: safeProviders.filter((p) => p.providerTier === "primary" && !p.deferred).length,
    devTestingCount: safeProviders.filter((p) => p.providerTier === "dev_testing").length,
    deferredCount: safeProviders.filter((p) => p.providerTier === "deferred").length,
    activeProvidersCount: safeProviders.filter(
      (p) => p.providerTier === "primary" && p.enabled && p.hasKey && p.hasAccountId && p.freeEligibility.productionAllowed && !p.quotaExhaustedToday
    ).length,
    geminiReady: Boolean(geminiView?.enabled && geminiView?.hasKey && !geminiView?.quotaExhaustedToday),
    approvedModels: eligibleModels.length > 0 ? eligibleModels : APPROVED_MODELS.map((id) => ({ id, ...MODEL_METADATA[id] })),
    dailyStats: {
      date: usage.today.date,
      totalRequests: usage.today.totalRequests,
      cacheHits: usage.today.cacheHits,
      rateLimit429Count: usage.today.rateLimit429Count,
      expenditureNaira: MONTHLY_EXPENDITURE_NAIRA,
      avgLatencyMs: usage.today.avgLatencyMs,
      cacheEntries: usage.cache.entries,
    },
  });
});

// Admin-only Nine-Provider FREE-ONLY AI Management
app.get("/api/admin/ai-providers", async (req, res) => {
  const auth = await verifyAdminRequest(req.headers.authorization, loadPublicFirebaseConfig());
  if (!auth.ok) return res.status(403).json({ success: false, error: auth.error || "Forbidden." });
  res.json({
    success: true,
    freeOnlyMode: FREE_ONLY_MODE,
    expenditureNaira: MONTHLY_EXPENDITURE_NAIRA,
    providers: listSafeProviders(),
    settings: getEngineSettings(),
    tasks: ALL_AI_TASKS,
  });
});

app.post("/api/admin/ai-providers", async (req, res) => {
  const auth = await verifyAdminRequest(req.headers.authorization, loadPublicFirebaseConfig());
  if (!auth.ok) return res.status(403).json({ success: false, error: auth.error || "Forbidden." });
  const body = req.body || {};
  const result = await adminUpsertProvider({
    id: body.id,
    displayName: body.displayName,
    enabled: body.enabled,
    allowPrivateTasks: body.allowPrivateTasks,
    accountId: typeof body.accountId === "string" ? body.accountId : undefined,
    baseUrl: body.baseUrl,
    apiKey: typeof body.apiKey === "string" ? body.apiKey : undefined,
    clearApiKey: Boolean(body.clearApiKey),
    models: body.models,
    defaultModel: body.defaultModel,
    capabilities: body.capabilities,
    requestSettings: body.requestSettings,
    freeLimits: body.freeLimits,
    clearPricingSuspension: Boolean(body.clearPricingSuspension),
  });
  if (!result.ok) {
    return res.status(400).json({ success: false, error: result.error });
  }
  res.json({ success: true, provider: result.provider, providers: listSafeProviders() });
});

app.put("/api/admin/ai-providers/:providerId", async (req, res) => {
  const auth = await verifyAdminRequest(req.headers.authorization, loadPublicFirebaseConfig());
  if (!auth.ok) return res.status(403).json({ success: false, error: auth.error || "Forbidden." });
  const providerId = String(req.params.providerId || "").trim();
  const body = req.body || {};
  const result = await adminUpsertProvider({
    id: providerId,
    displayName: body.displayName,
    enabled: body.enabled,
    allowPrivateTasks: body.allowPrivateTasks,
    accountId: typeof body.accountId === "string" ? body.accountId : undefined,
    baseUrl: body.baseUrl,
    apiKey: typeof body.apiKey === "string" ? body.apiKey : undefined,
    clearApiKey: Boolean(body.clearApiKey),
    models: body.models,
    defaultModel: body.defaultModel,
    capabilities: body.capabilities,
    requestSettings: body.requestSettings,
    freeLimits: body.freeLimits,
    clearPricingSuspension: Boolean(body.clearPricingSuspension),
  });
  if (!result.ok) {
    return res.status(400).json({ success: false, error: result.error });
  }
  res.json({ success: true, provider: result.provider, providers: listSafeProviders() });
});

app.post("/api/admin/ai-providers/:providerId/test", async (req, res) => {
  const auth = await verifyAdminRequest(req.headers.authorization, loadPublicFirebaseConfig());
  if (!auth.ok) return res.status(403).json({ success: false, error: auth.error || "Forbidden." });
  const providerId = String(req.params.providerId || "").trim();
  const model = typeof req.body?.model === "string" ? req.body.model.trim() : undefined;
  const result = await testProviderConnection(providerId, model || undefined);
  res.json({ success: true, result, providers: listSafeProviders() });
});

app.post("/api/admin/ai-providers/:providerId/refresh", async (req, res) => {
  const auth = await verifyAdminRequest(req.headers.authorization, loadPublicFirebaseConfig());
  if (!auth.ok) return res.status(403).json({ success: false, error: auth.error || "Forbidden." });
  const providerId = String(req.params.providerId || "").trim();
  const result = await refreshProviderModelsAndPricing(providerId);
  res.json({ success: result.ok, result, providers: listSafeProviders() });
});

// Admin-only isolated dev/test sandbox for free developer keys (Cohere, NVIDIA NIM, etc.)
app.post("/api/admin/ai-providers/:providerId/dev-test", async (req, res) => {
  const auth = await verifyAdminRequest(req.headers.authorization, loadPublicFirebaseConfig());
  if (!auth.ok) return res.status(403).json({ success: false, error: auth.error || "Forbidden." });
  const providerId = String(req.params.providerId || "").trim().toLowerCase();
  const prompt = typeof req.body?.prompt === "string" ? req.body.prompt : "";
  const model = typeof req.body?.model === "string" ? req.body.model.trim() : undefined;
  if (!prompt.trim()) {
    return res.status(400).json({ success: false, error: "Please enter a test prompt." });
  }
  const result = await runDevTestPrompt(
    providerId,
    prompt.slice(0, 1000),
    model || undefined,
    auth.email || auth.uid
  );
  res.json({ success: result.ok, result });
});

app.post("/api/admin/ai-alerts/clear", async (req, res) => {
  const auth = await verifyAdminRequest(req.headers.authorization, loadPublicFirebaseConfig());
  if (!auth.ok) return res.status(403).json({ success: false, error: auth.error || "Forbidden." });
  clearAiSafetyAlerts();
  res.json({ success: true });
});

app.post("/api/admin/ai-routing", async (req, res) => {
  const auth = await verifyAdminRequest(req.headers.authorization, loadPublicFirebaseConfig());
  if (!auth.ok) return res.status(403).json({ success: false, error: auth.error || "Forbidden." });
  try {
    const body = req.body || {};
    const settings = updateRoutingAndLimits(
      {
        routingStrategy:
          body.routingStrategy === "priority" ||
          body.routingStrategy === "availability" ||
          body.routingStrategy === "round_robin"
            ? body.routingStrategy
            : undefined,
        defaultRoute: body.defaultRoute,
        fallbackOrder: body.fallbackOrder,
        taskRoutes: body.taskRoutes,
        globalLimits: body.globalLimits,
        enableExternalSearch: body.enableExternalSearch,
      },
      auth.email || auth.uid
    );
    clearModelCooldown();
    res.json({ success: true, settings });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err?.message || "Invalid routing configuration." });
  }
});

app.get("/api/admin/ai-usage", async (req, res) => {
  const auth = await verifyAdminRequest(req.headers.authorization, loadPublicFirebaseConfig());
  if (!auth.ok) {
    return res.status(403).json({ success: false, error: auth.error || "Forbidden." });
  }
  res.json({ success: true, usage: getUsageSummary() });
});

app.post("/api/admin/ai-config", async (req, res) => {
  const auth = await verifyAdminRequest(req.headers.authorization, loadPublicFirebaseConfig());
  if (!auth.ok) {
    return res.status(403).json({ success: false, error: auth.error || "Forbidden." });
  }
  const body = req.body || {};
  const modelFields = [
    "defaultModel",
    "routineModel",
    "reasoningModel",
    "tutorModel",
    "exploreModel",
    "textbookModel",
    "questionGenModel",
  ];
  for (const field of modelFields) {
    if (body[field] !== undefined && !isApprovedModel(body[field])) {
      return res.status(400).json({
        success: false,
        error: `Invalid model "${body[field]}" for ${field}.`,
      });
    }
  }
  const updated = updateAiConfig(body, auth.email || auth.uid);
  clearModelCooldown();
  res.json({ success: true, config: updated });
});

app.post("/api/admin/ai-cache/invalidate", async (req, res) => {
  const auth = await verifyAdminRequest(req.headers.authorization, loadPublicFirebaseConfig());
  if (!auth.ok) {
    return res.status(403).json({ success: false, error: auth.error || "Forbidden." });
  }
  const { namespace, courseCode } = req.body || {};
  const removed = invalidateCache({ namespace, courseCode });
  res.json({ success: true, removed, cache: getCacheStats() });
});

// ==========================================
// PHASE 1: MEDIQ EXPLORE (Internal + Google Search Grounding)
// ==========================================
const exploreSchema = z.object({
  query: z.string().min(2).max(500),
  internalMatches: z
    .array(
      z.object({
        title: z.string().max(250),
        snippet: z.string().max(1200),
        sourceType: z.string().max(60).optional(),
      })
    )
    .optional(),
  forceExternal: z.boolean().optional(),
});

app.post("/api/ai/explore", aiRateLimit, async (req, res) => {
  const parsed = exploreSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, error: "Invalid search query." });
  }

  try {
    const { query, internalMatches = [], forceExternal = false } = parsed.data;
    const client = getAIClient();
    const hasInternal = internalMatches.length > 0 && !forceExternal;

    const internalContext =
      internalMatches.length > 0
        ? `Internal MedIQ Database Matches:\n${internalMatches
            .map((m, i) => `${i + 1}. [${m.sourceType || "Internal"}] ${m.title}: ${m.snippet}`)
            .join("\n")}`
        : "No strong matches found in the internal MedIQ database.";

    const cfg = getAiConfig();
    const useSearch = cfg.enableExternalSearch;
    const exploreCacheKey = buildCacheKey("explore", {
      query,
      internalHash: hashDigest(internalContext),
      forceExternal,
      useSearch,
    });

    const { interaction, model: usedModel, cached, fallbackUsed } = await executeAiInteraction({
      client,
      feature: "explore",
      actorKey: getActorKey(req),
      cacheKey: exploreCacheKey,
      cacheNamespace: "explore",
      cacheTtlMs: CACHE_TTL_MS.explore,
      bypassCache: forceExternal,
      params: {
        tools: useSearch ? [{ type: "google_search" }] : undefined,
        store: false,
      system_instruction: `You are MedIQ Explore, an intelligent academic research search engine for JAMB/UTME candidates and university students across all disciplines and faculties (including medical and health sciences).
Use the internal MedIQ database matches first. Perform live Google Search to verify, supplement, or answer queries not adequately covered internally.
CRITICAL ACCURACY RULES:
- Clearly distinguish INTERNAL database facts from EXTERNALLY retrieved information.
- Never invent citations, DOIs, textbook page numbers, or URLs.
- Prioritise credible academic sources (OpenStax, Khan Academy, PubMed, NIH, WHO, university resources).
- If reliable evidence is unavailable, state that honestly.
- Remind learners this is educational content, not personalized medical or professional advice.`,
      input: `Student Query: "${query}"

${internalContext}

Organise your response with clear Markdown sections:
### Direct Answer
### Detailed Explanation
### Key Subtopics
### Important Definitions (bullet list "Term: Definition")
### Related Study Questions (3-5 questions)
### Reliability & Scope Note (state clearly whether answered from Internal Database, External Web Search, or both).`,
      },
    });

    const rawText = interaction.output_text || "";
    const externalSources = extractCitations(interaction);

    // Parse sections lightly while preserving full rich markdown text
    const extractSection = (heading: string) => {
      const regex = new RegExp(`###\\s*${heading}[^\\n]*\\n([\\s\\S]*?)(?=\\n###\\s|$)`, "i");
      const match = rawText.match(regex);
      return match ? match[1].trim() : "";
    };

    const directAnswer = extractSection("Direct Answer") || rawText.slice(0, 600);
    const detailedExplanation = extractSection("Detailed Explanation") || rawText;
    const subtopicsRaw = extractSection("Key Subtopics");
    const defsRaw = extractSection("Important Definitions");
    const relatedRaw = extractSection("Related Study Questions");
    const reliabilityNote = extractSection("Reliability");

    const toBullets = (txt: string) =>
      txt
        .split("\n")
        .map((l) => l.replace(/^[-*\d.)\s]+/, "").trim())
        .filter((l) => l.length > 2)
        .slice(0, 8);

    const definitions = toBullets(defsRaw).map((line) => {
      const idx = line.indexOf(":");
      if (idx > 0) {
        return { term: line.slice(0, idx).replace(/\*\*/g, "").trim(), definition: line.slice(idx + 1).trim() };
      }
      return { term: "Key Concept", definition: line };
    });

    const sourceScope: "internal" | "external" | "hybrid" =
      hasInternal && externalSources.length > 0
        ? "hybrid"
        : externalSources.length > 0
        ? "external"
        : hasInternal
        ? "internal"
        : "external";

    res.json({
      success: true,
      model: usedModel,
      cached,
      fallbackUsed,
      result: {
        query,
        sourceScope,
        directAnswer,
        detailedExplanation,
        subtopics: toBullets(subtopicsRaw),
        definitions,
        relatedQuestions: toBullets(relatedRaw),
        internalMatches: internalMatches.map((m) => ({
          title: m.title,
          url: "",
          origin: "internal" as const,
          snippet: m.snippet,
        })),
        externalSources: externalSources.map((s) => ({
          ...s,
          origin: "external" as const,
        })),
        reliabilityNote:
          reliabilityNote ||
          (externalSources.length > 0
            ? `Grounded with ${externalSources.length} verified web source(s). Educational use only.`
            : "Answered using MedIQ AI educational synthesis. Verify critical clinical guidelines independently."),
        createdAt: new Date().toISOString(),
      },
    });
  } catch (error) {
    handleGeminiError(res, error, "MedIQ Explore");
  }
});

// ==========================================
// PHASE 1: CONVERSATIONAL AI TUTOR (Personalized)
// ==========================================
const tutorSchema = z.object({
  message: z.string().min(1).max(4000),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(4000),
      })
    )
    .max(20)
    .optional(),
  discipline: z.string().max(120).optional(),
  subject: z.string().max(120).optional(),
  academicLevel: z.string().max(80).optional(),
  explanationDepth: z.string().max(60).optional(),
});

app.post("/api/ai/tutor", aiRateLimit, async (req, res) => {
  const parsed = tutorSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, error: "Invalid tutor request." });
  }

  try {
    const {
      message,
      history = [],
      discipline = "Medical & Health Sciences",
      subject = "General Medical Science",
      academicLevel = "Undergraduate",
      explanationDepth = "Balanced",
    } = parsed.data;

    const client = getAIClient();

    const sysInstruction = `You are the MedIQ AI Academic Tutor supporting ${discipline} (${subject}).
Student Level: ${academicLevel}.
Preferred Explanation Depth: ${explanationDepth}.

Adaptation rules:
- If academic level is JAMB/UTME / 100 Level / Introductory, define technical terms immediately in plain language with relatable examples.
- If Intermediate / 200-300 Level, include mechanisms, derivations, proofs, worked steps, and structured comparisons.
- If Advanced / 400-500 Level / Research, include analytical depth, edge cases, and exam pitfalls.
- Use clear Markdown headings, bullet points, analogies, and end with 1 short comprehension check question when helpful.
- Note clearly when content is educational (and for health topics, not personal medical advice).`;

    const transcript = history
      .slice(-10)
      .map((m) => `${m.role === "user" ? "Student" : "Tutor"}: ${m.content}`)
      .join("\n\n");

    const fullInput = transcript
      ? `Previous conversation:\n${transcript}\n\nStudent's new message:\n${message}`
      : message;

    const { interaction, model: usedModel, cached, fallbackUsed } = await executeAiInteraction({
      client,
      feature: "tutor",
      actorKey: getActorKey(req),
      cacheKey: null, // Private personalized tutor conversation — never cached globally
      params: {
        system_instruction: sysInstruction,
        input: fullInput,
        store: false,
      },
    });

    res.json({
      success: true,
      reply: interaction.output_text || "I could not generate a response. Please rephrase your question.",
      model: usedModel,
      cached,
      fallbackUsed,
    });
  } catch (error) {
    handleGeminiError(res, error, "AI Tutor");
  }
});



// ==========================================
// PHASE 1: ADVANCED AI QUESTION GENERATOR
// ==========================================
app.post("/api/ai/generate-questions", aiRateLimit, async (req, res) => {
  try {
    const {
      subject = "Medical Laboratory Science",
      courseCode = "",
      courseId = "",
      topic = "General",
      count = 5,
      questionType = "mcq",
      difficulty = "Intermediate",
      academicLevel = "University Undergraduate",
      sourceMaterial = "",
      textbookTitle = "",
      existingQuestions = [],
    } = req.body || {};

    const client = getAIClient();
    const normalizedCourseCode = String(courseCode || "").trim().toUpperCase().slice(0, 40);
    const safeSubject = String(subject || normalizedCourseCode || "General").trim().slice(0, 120);
    const hasSource = Boolean(sourceMaterial && String(sourceMaterial).trim().length > 20);
    const avoidList = Array.isArray(existingQuestions)
      ? existingQuestions.slice(0, 40).map((s: any) => String(s || "").slice(0, 220)).filter(Boolean)
      : [];

    const sourceDigest = hasSource ? hashDigest(String(sourceMaterial).trim().slice(0, 14000)) : "none";
    const batchCount = Math.min(Math.max(Number(count) || 15, 1), 15);
    const cacheKey = buildCacheKey("questions", {
      courseCode: normalizedCourseCode,
      subject: safeSubject,
      topic,
      difficulty,
      questionType,
      academicLevel,
      count: batchCount,
      sourceDigest,
    });

    const bypassCache = Boolean(req.body?.bypassCache);
    const { interaction, model: usedModel, cached, fallbackUsed } = await executeAiInteraction({
      client,
      feature: "generate_questions",
      actorKey: getActorKey(req),
      cacheKey,
      cacheNamespace: "questions",
      cacheTtlMs: CACHE_TTL_MS.questions,
      courseCode: normalizedCourseCode || undefined,
      bypassCache,
      params: {
        generation_config: { thinking_level: "low" },
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "array",
            items: {
              type: "object",
              properties: {
                question: { type: "string" },
                questionType: { type: "string" },
                option_a: { type: "string" },
                option_b: { type: "string" },
                option_c: { type: "string" },
                option_d: { type: "string" },
                correct_answer: { type: "string" },
                explanation: { type: "string" },
                reasoning: { type: "string" },
                chapter: { type: "string" },
                pageRef: { type: "string" },
              },
              required: ["question", "questionType", "correct_answer", "explanation"],
            },
          },
        },
        input: `Generate ${batchCount} original, syllabus-accurate ${questionType} examination questions for ${academicLevel} students.
${normalizedCourseCode ? `Course Code: ${normalizedCourseCode}` : ""}
Subject: ${safeSubject}
Topic: ${topic}
Difficulty: ${difficulty}
${hasSource ? `Source Material (${textbookTitle || "Uploaded Material"}):\n${String(sourceMaterial).slice(0, 14000)}` : ""}
${avoidList.length > 0 ? `Do NOT duplicate or closely paraphrase these existing questions:\n${avoidList.map((q) => `- ${q}`).join("\n")}` : ""}

Rules:
- Stay STRICTLY within ${normalizedCourseCode ? `${normalizedCourseCode} (${safeSubject})` : safeSubject}. Never mix unrelated courses.
- For "mcq": provide 4 plausible distinct options A-D and correct_answer as "A", "B", "C", or "D".
- For "true_false": set option_a to "True", option_b to "False", option_c/d to "", correct_answer as "A" or "B".
- For "fill_gap", "short_answer", "long_answer", "essay", "practical": provide clear model answer in correct_answer and empty options.
- Include accurate explanation and reasoning. Only populate chapter/pageRef if explicitly stated in source material.`,
      },
    });

    const rawQs = safeParseJson<any[]>(interaction.output_text, []);
    const validRaw = validateGeneratedQuestions(rawQs, questionType);
    // Filter duplicates against caller's existing bank AFTER cache lookup so caching stays effective
    const deduped = dedupeQuestions(validRaw, avoidList);
    const now = new Date().toISOString();
    const questions = deduped.map((q, idx) => ({
      id: `aigen_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      question: q.question.trim(),
      questionType: q.questionType || questionType,
      option_a: q.option_a || "",
      option_b: q.option_b || "",
      option_c: q.option_c || "",
      option_d: q.option_d || "",
      correct_answer: String(q.correct_answer).trim(),
      subject: safeSubject,
      courseCode: normalizedCourseCode || undefined,
      courseId: courseId ? String(courseId).trim().slice(0, 128) : undefined,
      topic: String(topic || "General").trim(),
      difficulty,
      explanation: String(q.explanation || "").trim(),
      reasoning: String(q.reasoning || "").trim(),
      chapter: String(q.chapter || "").trim(),
      pageRef: String(q.pageRef || "").trim(),
      sourceClassification: hasSource ? "TEXTBOOK-BASED" : "AI-GENERATED",
      reviewStatus: "pending",
      source: {
        title: textbookTitle || "MedIQ AI Generator",
        author: hasSource ? "Grounded Course Material Synthesis" : "Educational AI Synthesis",
        reference: q.chapter || normalizedCourseCode || topic,
      },
      createdAt: now,
    }));

    res.json({
      success: true,
      model: usedModel,
      cached,
      fallbackUsed,
      questions,
      duplicatesFiltered: Math.max(0, rawQs.length - questions.length),
    });
  } catch (error) {
    handleGeminiError(res, error, "AI Question Generator");
  }
});

// ==========================================
// LEGACY-COMPATIBLE AI ENDPOINTS (Upgraded to Interactions API)
// ==========================================
app.post("/api/ai/explain", aiRateLimit, async (req, res) => {
  try {
    const { topic, subject, userType, detailLevel, query } = req.body || {};
    const client = getAIClient();
    const explainCacheKey = buildCacheKey("explain", {
      subject: subject || "Healthcare Science",
      topic: topic || "General Concept",
      detailLevel: detailLevel || "In-depth",
      query: query || "",
    });
    const { interaction, model: usedModel, cached } = await executeAiInteraction({
      client,
      feature: "explain",
      actorKey: getActorKey(req),
      cacheKey: explainCacheKey,
      cacheNamespace: "explain",
      cacheTtlMs: CACHE_TTL_MS.explain,
      params: {
        generation_config: { thinking_level: "low" },
        system_instruction:
          "You are MEDIQ AI, an authoritative, precise medical and healthcare education tutor.",
        input: `User Role: ${userType || "Student"}
Subject: ${subject || "Healthcare Science"}
Topic: ${topic || "General Concept"}
Detail Level: ${detailLevel || "In-depth"}

Query: ${query || `Explain the key clinical and biological concepts of ${topic} in ${subject}.`}

Structure with Markdown headings, bullet points, laboratory/clinical correlations, 3 key takeaways, and an educational disclaimer.`,
        store: false,
      },
    });
    res.json({ success: true, model: usedModel, cached, text: interaction.output_text || "" });
  } catch (error) {
    handleGeminiError(res, error, "AI Explain");
  }
});

app.post("/api/ai/quiz-generator", aiRateLimit, async (req, res) => {
  try {
    const { subject = "Medical Science", courseCode = "", topic = "General", difficulty = "Medium", count = 12 } = req.body || {};
    const client = getAIClient();
    const safeCount = Math.min(Math.max(Number(count) || 12, 1), 15);
    const normalizedCode = String(courseCode || "").trim().toUpperCase().slice(0, 40);
    const cacheKey = buildCacheKey("quiz", {
      courseCode: normalizedCode,
      subject,
      topic,
      difficulty,
      count: safeCount,
    });
    const { interaction, model: usedModel, cached } = await executeAiInteraction({
      client,
      feature: "quiz_generator",
      actorKey: getActorKey(req),
      cacheKey,
      cacheNamespace: "quiz",
      cacheTtlMs: CACHE_TTL_MS.quiz,
      courseCode: normalizedCode || undefined,
      params: {
        generation_config: { thinking_level: "low" },
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "array",
            items: {
              type: "object",
              properties: {
                question: { type: "string" },
                option_a: { type: "string" },
                option_b: { type: "string" },
                option_c: { type: "string" },
                option_d: { type: "string" },
                correct_answer: { type: "string" },
                explanation: { type: "string" },
              },
              required: ["question", "option_a", "option_b", "option_c", "option_d", "correct_answer", "explanation"],
            },
          },
        },
        input: `Generate ${safeCount} academic MCQs strictly for ${normalizedCode ? `${normalizedCode} (${subject})` : subject} on "${topic}" (Difficulty: ${difficulty}).`,
      },
    });

    const raw = dedupeQuestions(validateGeneratedQuestions(safeParseJson<any[]>(interaction.output_text, []), "mcq"));
    const questions = raw.map((q, idx) => ({
      id: `ai-gen-${Date.now()}-${idx}`,
      ...q,
      subject,
      courseCode: normalizedCode || undefined,
      topic,
      difficulty,
      sourceClassification: "AI-GENERATED",
      reviewStatus: "pending",
      source: {
        title: "MEDIQ AI Generator",
        author: "Educational AI Synthesis",
        reference: normalizedCode || topic,
      },
    }));
    res.json({ success: true, model: usedModel, cached, questions });
  } catch (error) {
    handleGeminiError(res, error, "AI Quiz Generator");
  }
});

app.post("/api/ai/flashcards", aiRateLimit, async (req, res) => {
  try {
    const {
      subject = "General",
      courseCode = "",
      topic = "General",
      count = 10,
      sourceText = "",
      sourceTitle = "",
    } = req.body || {};
    const client = getAIClient();
    const safeCount = Math.min(Math.max(Number(count) || 10, 1), 15);
    const normalizedCode = String(courseCode || "").trim().toUpperCase().slice(0, 40);
    const hasSource = Boolean(sourceText && String(sourceText).trim().length > 20);
    const cacheKey = buildCacheKey("flashcards", {
      courseCode: normalizedCode,
      subject,
      topic,
      count: safeCount,
      sourceDigest: hasSource ? hashDigest(String(sourceText).trim().slice(0, 12000)) : "none",
    });

    const { interaction, model: usedModel, cached } = await executeAiInteraction({
      client,
      feature: "flashcards",
      actorKey: getActorKey(req),
      cacheKey,
      cacheNamespace: "flashcards",
      cacheTtlMs: CACHE_TTL_MS.flashcards,
      courseCode: normalizedCode || undefined,
      params: {
        generation_config: { thinking_level: "low" },
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "array",
            items: {
              type: "object",
              properties: {
                front: { type: "string" },
                back: { type: "string" },
                hint: { type: "string" },
              },
              required: ["front", "back"],
            },
          },
        },
        input: `Generate ${safeCount} concise, high-yield study flashcards strictly for ${normalizedCode ? `${normalizedCode} (${subject})` : subject} — ${topic}.
${hasSource ? `Source Material (${sourceTitle || "Course Textbook"}):\n${String(sourceText).slice(0, 12000)}` : ""}`,
      },
    });

    const today = new Date().toISOString().split("T")[0];
    const cards = safeParseJson<any[]>(interaction.output_text, [])
      .filter((c) => c && c.front && c.back)
      .map((c, i) => ({
        id: `fc_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
        front: String(c.front).trim(),
        back: String(c.back).trim(),
        hint: String(c.hint || "").trim(),
        category: subject,
        collection: normalizedCode ? `${normalizedCode} — ${topic}` : topic,
        courseCode: normalizedCode || undefined,
        topic,
        isPublic: false,
        revisionCount: 0,
        sourceType: hasSource ? "TEXTBOOK-BASED" : "AI-GENERATED",
        sourceTitle: sourceTitle ? String(sourceTitle).slice(0, 200) : undefined,
        easeFactor: 2.5,
        intervalDays: 0,
        repetitions: 0,
        nextReviewDate: today,
      }));
    res.json({ success: true, model: usedModel, cached, flashcards: cards });
  } catch (error) {
    handleGeminiError(res, error, "AI Flashcards");
  }
});

app.post("/api/ai/summary", aiRateLimit, async (req, res) => {
  try {
    const { text, subject, topic } = req.body || {};
    const client = getAIClient();
    const summaryCacheKey = buildCacheKey("summary", {
      subject: subject || "Healthcare",
      topic: topic || "General",
      textDigest: hashDigest(String(text || "").trim().slice(0, 12000)),
    });
    const { interaction, model: usedModel, cached } = await executeAiInteraction({
      client,
      feature: "summary",
      actorKey: getActorKey(req),
      cacheKey: summaryCacheKey,
      cacheNamespace: "summary",
      cacheTtlMs: CACHE_TTL_MS.summary,
      params: {
        generation_config: { thinking_level: "low" },
        store: false,
        input: `Summarize into a high-yield revision study sheet for ${subject || "Healthcare"} (${topic || "General"}):

${text || `Provide a high-yield study sheet for ${topic} in ${subject}.`}

Include: High-Yield Points, Common Exam Pitfalls & Mnemonics, Diagnostic / Laboratory Highlights, and Clinical Correlation Summary.`,
      },
    });
    res.json({ success: true, model: usedModel, cached, summary: interaction.output_text || "" });
  } catch (error) {
    handleGeminiError(res, error, "AI Summary");
  }
});

app.post("/api/ai/study-plan", aiRateLimit, async (req, res) => {
  try {
    const { subjects, examTarget, examDate, hoursPerWeek, weakTopics = [], userType } = req.body || {};
    const client = getAIClient();
    const { interaction, model: usedModel } = await executeAiInteraction({
      client,
      feature: "study_plan",
      actorKey: getActorKey(req),
      cacheKey: null, // Personalized per student — never cached globally
      params: {
        store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            title: { type: "string" },
            overview: { type: "string" },
            weeklySchedule: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  day: { type: "string" },
                  focus: { type: "string" },
                  duration: { type: "string" },
                  activities: { type: "array", items: { type: "string" } },
                },
                required: ["day", "focus", "duration", "activities"],
              },
            },
            highYieldTips: { type: "array", items: { type: "string" } },
          },
          required: ["title", "overview", "weeklySchedule", "highYieldTips"],
        },
      },
      input: `Create a structured weekly study timetable for a ${userType || "Medical Student"} preparing for ${examTarget || "Examinations"}${
        examDate ? ` (Target Date: ${examDate})` : ""
      }.
Subjects: ${Array.isArray(subjects) ? subjects.join(", ") : subjects || "Biochemistry, Hematology, Microbiology"}
Weak Areas to Prioritize: ${Array.isArray(weakTopics) && weakTopics.length > 0 ? weakTopics.join(", ") : "Balanced review"}
Target Hours/Week: ${hoursPerWeek || 15}.`,
      },
    });

    const studyPlan = safeParseJson(interaction.output_text, {
      title: `Study Plan for ${examTarget || "Exams"}`,
      overview: "Custom schedule",
      weeklySchedule: [],
      highYieldTips: [],
    });
    res.json({ success: true, model: usedModel, studyPlan });
  } catch (error) {
    handleGeminiError(res, error, "AI Study Plan");
  }
});

// ==========================================
// PHASE 2: WEAKNESS DETECTOR & PREDICTIVE PRACTICE
// ==========================================
app.post("/api/ai/weakness-analysis", aiRateLimit, async (req, res) => {
  try {
    const { attempts = [], textbookTitles = [] } = req.body || {};
    if (!Array.isArray(attempts) || attempts.length === 0) {
      return res.json({
        success: true,
        analysis: {
          summary: "Complete at least one CBT examination or practice quiz so MedIQ can analyze your real performance data.",
          weakAreas: [],
          revisionPlan: [],
        },
      });
    }

    const client = getAIClient();
    const compact = attempts.slice(0, 30).map((a: any) => ({
      subject: a.subject,
      topic: a.topic,
      scorePercentage: a.scorePercentage,
      correctCount: a.correctCount,
      totalQuestions: a.totalQuestions,
      date: a.date,
    }));

    const { interaction, model: usedModel } = await executeAiInteraction({
      client,
      feature: "weakness_analysis",
      actorKey: getActorKey(req),
      cacheKey: null, // Private student attempt history — never cached globally
      params: {
        generation_config: { thinking_level: "low" },
        store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            summary: { type: "string" },
            weakAreas: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  subject: { type: "string" },
                  topic: { type: "string" },
                  observedAccuracy: { type: "number" },
                  reason: { type: "string" },
                  recommendedChapter: { type: "string" },
                  actionStep: { type: "string" },
                },
                required: ["subject", "topic", "observedAccuracy", "reason", "actionStep"],
              },
            },
            revisionPlan: { type: "array", items: { type: "string" } },
          },
          required: ["summary", "weakAreas", "revisionPlan"],
        },
      },
      input: `Analyze this student's ACTUAL exam attempt history. Do NOT invent scores or make unsupported predictions.
Available Textbooks: ${textbookTitles.join(", ") || "Standard medical curriculum"}
Attempts Data:
${JSON.stringify(compact, null, 2)}

Identify weak topics strictly from the observed accuracy, recommend study actions, and suggest a practical revision sequence.`,
      },
    });

    res.json({
      success: true,
      model: usedModel,
      analysis: safeParseJson(interaction.output_text, { summary: "Insufficient data", weakAreas: [], revisionPlan: [] }),
    });
  } catch (error) {
    handleGeminiError(res, error, "Weakness Analysis");
  }
});

app.post("/api/ai/predictive-exam", aiRateLimit, async (req, res) => {
  try {
    const { subject = "Medical Laboratory Science", syllabusTopics = "", textbookSummary = "" } = req.body || {};
    const client = getAIClient();
    const { interaction, model: usedModel, cached } = await executeAiInteraction({
      client,
      feature: "predictive_exam",
      actorKey: getActorKey(req),
      cacheKey: buildCacheKey("predictive", { subject, syllabus: hashDigest(String(syllabusTopics || "")), tb: hashDigest(String(textbookSummary || "")) }),
      cacheNamespace: "questions",
      cacheTtlMs: CACHE_TTL_MS.questions,
      params: {
        store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            disclaimer: { type: "string" },
            highYieldTopics: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  topic: { type: "string" },
                  rationale: { type: "string" },
                  focusPoints: { type: "array", items: { type: "string" } },
                },
                required: ["topic", "rationale", "focusPoints"],
              },
            },
            practiceQuestions: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  question: { type: "string" },
                  option_a: { type: "string" },
                  option_b: { type: "string" },
                  option_c: { type: "string" },
                  option_d: { type: "string" },
                  correct_answer: { type: "string" },
                  explanation: { type: "string" },
                },
                required: ["question", "option_a", "option_b", "option_c", "option_d", "correct_answer", "explanation"],
              },
            },
          },
          required: ["disclaimer", "highYieldTopics", "practiceQuestions"],
        },
      },
      input: `Generate targeted predictive STUDY RECOMMENDATIONS (explicitly NOT guaranteed future exam questions) for ${subject}.
Syllabus/Past Topics: ${syllabusTopics || "Core curriculum"}
Textbook Context: ${textbookSummary || "Standard medical science syllabus"}
Include 4 high-yield study topics and 5 practice MCQs.`,
      },
    });

    const data = safeParseJson(interaction.output_text, {
      disclaimer: "These are AI-generated study recommendations, not guaranteed examination questions.",
      highYieldTopics: [],
      practiceQuestions: [],
    });
    res.json({ success: true, model: usedModel, cached, data });
  } catch (error) {
    handleGeminiError(res, error, "Predictive Practice");
  }
});



// ==========================================
// PHASE 4: SERVER-SIDE CHALLENGE SCORING (HMAC Receipt + XP)
// ==========================================
app.post("/api/challenges/score", (req, res) => {
  try {
    const {
      answers = [],
      keyMap = {},
      challengeId = "practice",
      userId = "anonymous",
      xpReward = 50,
    } = req.body || {};
    if (!Array.isArray(answers) || !keyMap || typeof keyMap !== "object" || Array.isArray(keyMap)) {
      return res.status(400).json({ success: false, error: "Invalid submission payload." });
    }
    let score = 0;
    const keyTotal = Object.keys(keyMap).length;
    const seenIds = new Set<string>();
    for (const a of answers) {
      if (!a?.questionId || seenIds.has(a.questionId)) continue;
      seenIds.add(a.questionId);
      const selected = String(a.selectedOption || "").trim().toUpperCase();
      const expected = String(keyMap[a.questionId] ?? "").trim().toUpperCase();
      if (expected && selected === expected) {
        score++;
      }
    }
    const total = keyTotal || answers.length || 1;
    const percentage = Math.min(100, Math.max(0, Math.round((score / total) * 100)));
    const safeBaseXp = Math.min(Math.max(Number(xpReward) || 50, 10), 500);
    const xpEarned = Math.round(safeBaseXp * (0.25 + 0.75 * (percentage / 100))) + (percentage === 100 ? 25 : 0);
    const periodKey = getCurrentPeriodKey();
    const receiptPayload = `${challengeId}|${userId}|${score}|${total}|${percentage}|${periodKey}`;
    const receipt = crypto
      .createHmac("sha256", CHALLENGE_HMAC_SECRET)
      .update(receiptPayload)
      .digest("hex")
      .slice(0, 32);

    res.json({
      success: true,
      score,
      total,
      percentage,
      xpEarned,
      periodKey,
      receipt,
    });
  } catch {
    res.status(500).json({ success: false, error: "Failed to calculate challenge score." });
  }
});

// ==========================================
// ADMIN STORAGE & SYSTEM HEALTH STATS
// ==========================================
app.get("/api/admin/storage-stats", async (req, res) => {
  const auth = await verifyAdminRequest(req.headers.authorization, loadPublicFirebaseConfig());
  if (!auth.ok) return res.status(403).json({ success: false, error: auth.error || "Forbidden." });
  try {
    const materialsDir = path.resolve(process.cwd(), "data", "uploads");
    const sharedDir = path.resolve(process.cwd(), "data", "shared_uploads");
    const materials = computeDirStats(materialsDir);
    const studentUploads = { fileCount: 0, totalBytes: 0 };
    const sharedUploads = computeDirStats(sharedDir);
    const totalFiles = materials.fileCount + studentUploads.fileCount + sharedUploads.fileCount;
    const totalBytes = materials.totalBytes + studentUploads.totalBytes + sharedUploads.totalBytes;

    res.json({
      success: true,
      storage: {
        materials,
        studentUploads,
        sharedUploads,
        totalFiles,
        totalBytes,
        totalMB: Number((totalBytes / (1024 * 1024)).toFixed(2)),
        aiCacheEntries: getCacheStats().entries,
        activeInFlightAI: getInFlightCount(),
        checkedAt: new Date().toISOString(),
      },
    });
  } catch {
    res.status(500).json({ success: false, error: "Failed to compute storage statistics." });
  }
});



// ==========================================
// PERSISTENT FILE STORAGE (Materials & Question Images)
// ==========================================
const UPLOAD_DIR = path.resolve(process.cwd(), "data", "uploads");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const ALLOWED_UPLOAD_EXTS = new Set([
  ".pdf",
  ".docx",
  ".pptx",
  ".txt",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".csv",
  ".xlsx",
  ".json",
]);

const ALLOWED_IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"]);

const MIME_BY_EXT: Record<string, string> = {
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".txt": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".csv": "text/csv; charset=utf-8",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".json": "application/json",
};

const materialStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const safeExt = ALLOWED_UPLOAD_EXTS.has(ext) ? ext : "";
    cb(null, `${Date.now()}_${crypto.randomUUID()}${safeExt}`);
  },
});

const uploadMaterialMiddleware = multer({
  storage: materialStorage,
  limits: { fileSize: 25 * 1024 * 1024 }, // 25 MB max
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    if (!ALLOWED_UPLOAD_EXTS.has(ext)) {
      return cb(new Error("Unsupported file format. Allowed: PDF, DOCX, PPTX, TXT, PNG, JPG, WEBP, GIF, CSV, XLSX, JSON."));
    }
    cb(null, true);
  },
});

const uploadImageMiddleware = multer({
  storage: materialStorage,
  limits: { fileSize: 8 * 1024 * 1024 }, // 8 MB max for question diagrams
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    if (!ALLOWED_IMAGE_EXTS.has(ext)) {
      return cb(new Error("Only PNG, JPG, JPEG, WEBP, or GIF images are allowed."));
    }
    cb(null, true);
  },
});

app.post("/api/materials/upload", (req, res) => {
  uploadMaterialMiddleware.single("file")(req, res, (err: any) => {
    if (err) {
      return res.status(400).json({ success: false, error: err?.message || "File upload failed." });
    }
    const file = (req as any).file as Express.Multer.File | undefined;
    if (!file) {
      return res.status(400).json({ success: false, error: "No file received." });
    }
    res.json({
      success: true,
      file: {
        originalName: path.basename(file.originalname || file.filename),
        storedFileName: file.filename,
        fileUrl: `/api/materials/files/${encodeURIComponent(file.filename)}`,
        mimeType: file.mimetype || MIME_BY_EXT[path.extname(file.filename).toLowerCase()] || "application/octet-stream",
        size: file.size,
      },
    });
  });
});

app.post("/api/questions/upload-image", (req, res) => {
  uploadImageMiddleware.single("image")(req, res, (err: any) => {
    if (err) {
      return res.status(400).json({ success: false, error: err?.message || "Image upload failed." });
    }
    const file = (req as any).file as Express.Multer.File | undefined;
    if (!file) {
      return res.status(400).json({ success: false, error: "No image file received." });
    }
    res.json({
      success: true,
      fileUrl: `/api/materials/files/${encodeURIComponent(file.filename)}`,
      storedFileName: file.filename,
      originalName: path.basename(file.originalname || file.filename),
    });
  });
});

app.get("/api/materials/files/:filename", (req, res) => {
  const requested = path.basename(String(req.params.filename || ""));
  if (!requested || !/^[a-zA-Z0-9._-]+$/.test(requested)) {
    return res.status(400).json({ success: false, error: "Invalid filename." });
  }
  const resolved = path.resolve(UPLOAD_DIR, requested);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep) || !fs.existsSync(resolved)) {
    return res.status(404).json({ success: false, error: "File not found." });
  }
  const ext = path.extname(resolved).toLowerCase();
  const mime = MIME_BY_EXT[ext] || "application/octet-stream";
  const inlineSafe = ext === ".pdf" || ALLOWED_IMAGE_EXTS.has(ext) || ext === ".txt";
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Type", mime);
  res.setHeader(
    "Content-Disposition",
    `${inlineSafe ? "inline" : "attachment"}; filename="${requested}"`
  );
  res.sendFile(resolved);
});

app.delete("/api/materials/files/:filename", async (req, res) => {
  const auth = await verifyAdminRequest(req.headers.authorization, loadPublicFirebaseConfig());
  if (!auth.ok) return res.status(403).json({ success: false, error: auth.error || "Forbidden." });
  const requested = path.basename(String(req.params.filename || ""));
  if (!requested || !/^[a-zA-Z0-9._-]+$/.test(requested)) {
    return res.status(400).json({ success: false, error: "Invalid filename." });
  }
  const resolved = path.resolve(UPLOAD_DIR, requested);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep)) {
    return res.status(400).json({ success: false, error: "Invalid file path." });
  }
  try {
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || "Failed to remove file." });
  }
});





const isSafeSegment = (s: string) => /^[a-zA-Z0-9._-]+$/.test(s);

// ==========================================
// COMMUNITY ATTACHMENTS STORAGE (Chat, Study Groups, Sessions)
// ==========================================
const COMMUNITY_UPLOAD_DIR = path.resolve(process.cwd(), "data", "community_uploads");
fs.mkdirSync(COMMUNITY_UPLOAD_DIR, { recursive: true });

const communityUploadMiddleware = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, COMMUNITY_UPLOAD_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || "").toLowerCase();
      const safeExt = ALLOWED_UPLOAD_EXTS.has(ext) ? ext : "";
      cb(null, `cm_${Date.now()}_${crypto.randomUUID()}${safeExt}`);
    },
  }),
  limits: { fileSize: 15 * 1024 * 1024 }, // 15 MB max
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    if (!ALLOWED_UPLOAD_EXTS.has(ext)) {
      return cb(new Error("Unsupported attachment format. Allowed: PDF, DOCX, PPTX, TXT, PNG, JPG, JPEG, WEBP, GIF, CSV, XLSX, JSON."));
    }
    cb(null, true);
  },
});

app.post("/api/community-uploads/upload", (req, res) => {
  communityUploadMiddleware.single("file")(req, res, (err: any) => {
    if (err) {
      return res.status(400).json({ success: false, error: err?.message || "Attachment upload failed." });
    }
    const file = (req as any).file as Express.Multer.File | undefined;
    if (!file) {
      return res.status(400).json({ success: false, error: "No attachment file received." });
    }
    const ext = path.extname(file.filename).toLowerCase();
    const isImage = ALLOWED_IMAGE_EXTS.has(ext);
    res.json({
      success: true,
      file: {
        originalName: path.basename(file.originalname || file.filename),
        storedFileName: file.filename,
        fileUrl: `/api/community-uploads/files/${encodeURIComponent(file.filename)}`,
        fileType: isImage ? "image" : "file",
        mimeType: file.mimetype || MIME_BY_EXT[ext] || "application/octet-stream",
        size: file.size,
      },
    });
  });
});

app.get("/api/community-uploads/files/:filename", (req, res) => {
  const requested = path.basename(String(req.params.filename || ""));
  if (!isSafeSegment(requested)) {
    return res.status(400).json({ success: false, error: "Invalid filename." });
  }
  const resolved = path.resolve(COMMUNITY_UPLOAD_DIR, requested);
  if (!resolved.startsWith(COMMUNITY_UPLOAD_DIR + path.sep) || !fs.existsSync(resolved)) {
    return res.status(404).json({ success: false, error: "Attachment not found." });
  }
  const ext = path.extname(resolved).toLowerCase();
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Type", MIME_BY_EXT[ext] || "application/octet-stream");
  res.setHeader(
    "Content-Disposition",
    `${ext === ".pdf" || ALLOWED_IMAGE_EXTS.has(ext) || ext === ".txt" ? "inline" : "attachment"}; filename="${requested}"`
  );
  res.sendFile(resolved);
});

app.delete("/api/community-uploads/files/:filename", async (req, res) => {
  const auth = await verifySignedInRequest(req.headers.authorization, loadPublicFirebaseConfig());
  if (!auth.ok) return res.status(401).json({ success: false, error: auth.error || "Authentication required." });
  const requested = path.basename(String(req.params.filename || ""));
  if (!isSafeSegment(requested)) {
    return res.status(400).json({ success: false, error: "Invalid filename." });
  }
  const resolved = path.resolve(COMMUNITY_UPLOAD_DIR, requested);
  if (!resolved.startsWith(COMMUNITY_UPLOAD_DIR + path.sep)) {
    return res.status(400).json({ success: false, error: "Invalid file path." });
  }
  try {
    if (fs.existsSync(resolved)) fs.unlinkSync(resolved);
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || "Failed to remove attachment." });
  }
});

// Shared community study resources storage (data/shared_uploads)
const SHARED_UPLOAD_DIR = path.resolve(process.cwd(), "data", "shared_uploads");
fs.mkdirSync(SHARED_UPLOAD_DIR, { recursive: true });

const sharedResourceStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, SHARED_UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const safeExt = ALLOWED_UPLOAD_EXTS.has(ext) ? ext : "";
    cb(null, `${Date.now()}_${crypto.randomUUID()}${safeExt}`);
  },
});

const sharedResourceUploadMiddleware = multer({
  storage: sharedResourceStorage,
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    if (!ALLOWED_UPLOAD_EXTS.has(ext)) {
      return cb(new Error("Unsupported file format for shared resources."));
    }
    cb(null, true);
  },
});

app.post("/api/shared-resources/upload", (req, res) => {
  sharedResourceUploadMiddleware.single("file")(req, res, (err: any) => {
    if (err) {
      return res.status(400).json({ success: false, error: err?.message || "Shared resource upload failed." });
    }
    const file = (req as any).file as Express.Multer.File | undefined;
    if (!file) {
      return res.status(400).json({ success: false, error: "No resource file received." });
    }
    const ext = path.extname(file.filename).toLowerCase();
    res.json({
      success: true,
      file: {
        originalName: path.basename(file.originalname || file.filename),
        storedFileName: file.filename,
        fileUrl: `/api/shared-resources/files/${encodeURIComponent(file.filename)}`,
        mimeType: file.mimetype || MIME_BY_EXT[ext] || "application/octet-stream",
        size: file.size,
      },
    });
  });
});

app.get("/api/shared-resources/files/:filename", (req, res) => {
  const requested = path.basename(String(req.params.filename || ""));
  if (!requested || !/^[a-zA-Z0-9._-]+$/.test(requested)) {
    return res.status(400).json({ success: false, error: "Invalid filename." });
  }
  const resolved = path.resolve(SHARED_UPLOAD_DIR, requested);
  if (!resolved.startsWith(SHARED_UPLOAD_DIR + path.sep) || !fs.existsSync(resolved)) {
    return res.status(404).json({ success: false, error: "Shared resource file not found." });
  }
  const ext = path.extname(resolved).toLowerCase();
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Type", MIME_BY_EXT[ext] || "application/octet-stream");
  res.setHeader(
    "Content-Disposition",
    `${ext === ".pdf" || ALLOWED_IMAGE_EXTS.has(ext) || ext === ".txt" ? "inline" : "attachment"}; filename="${requested}"`
  );
  res.sendFile(resolved);
});

app.delete("/api/shared-resources/files/:filename", async (req, res) => {
  const auth = await verifySignedInRequest(req.headers.authorization, loadPublicFirebaseConfig());
  if (!auth.ok) return res.status(401).json({ success: false, error: auth.error || "Authentication required." });
  const requested = path.basename(String(req.params.filename || ""));
  if (!requested || !/^[a-zA-Z0-9._-]+$/.test(requested)) {
    return res.status(400).json({ success: false, error: "Invalid filename." });
  }
  const resolved = path.resolve(SHARED_UPLOAD_DIR, requested);
  if (!resolved.startsWith(SHARED_UPLOAD_DIR + path.sep)) {
    return res.status(400).json({ success: false, error: "Invalid file path." });
  }
  try {
    if (fs.existsSync(resolved)) fs.unlinkSync(resolved);
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || "Failed to remove shared resource." });
  }
});

// ==========================================
// SERVER-SIDE CBT RANDOMISATION, SESSION & GRADING APIs
// ==========================================
const cbtCandidateQuestionSchema = z.object({
  id: z.string().min(1).max(160),
  question: z.string().min(1).max(4000),
  passage: z.string().max(12000).optional(),
  questionType: z.string().max(40).optional(),
  option_a: z.string().max(1000).default(""),
  option_b: z.string().max(1000).default(""),
  option_c: z.string().max(1000).default(""),
  option_d: z.string().max(1000).default(""),
  correct_answer: z.string().min(1).max(40),
  subject: z.string().max(160).default("General"),
  topic: z.string().max(200).default("General"),
  difficulty: z.string().max(60).default("Intermediate"),
  explanation: z.string().max(4000).optional(),
  reasoning: z.string().max(3000).optional(),
  source: z
    .object({
      title: z.string().max(300).optional(),
      author: z.string().max(200).optional(),
      reference: z.string().max(300).optional(),
      year: z.number().int().min(1900).max(2100).optional(),
      url: z.string().max(600).optional(),
    })
    .optional(),
  sourceClassification: z.string().max(80).optional(),
  reviewStatus: z.string().max(40).optional(),
  courseId: z.string().max(160).optional(),
  courseCode: z.string().max(60).optional(),
  courseTitle: z.string().max(250).optional(),
  academicLevel: z.string().max(100).optional(),
  semester: z.string().max(100).optional(),
  examCategory: z.string().max(100).optional(),
  institution: z.string().max(180).optional(),
  examYear: z.number().int().min(1900).max(2100).optional(),
  diagramUrl: z.string().max(600).optional(),
  dedupClusterId: z.string().max(120).optional(),
  dedupStatus: z.string().max(60).optional(),
  duplicateOfId: z.string().max(160).optional(),
});

const startCbtSessionSchema = z.object({
  userId: z.string().min(1).max(160).default("guest"),
  sessionType: z.enum(["cbt", "past_questions"]).default("cbt"),
  mode: z.enum(["Timed CBT", "Practice"]).default("Timed CBT"),
  requestedCount: z.number().int().min(1).max(100).default(10),
  durationMinutes: z.number().int().min(1).max(240).optional(),
  shuffleOptions: z.boolean().optional(),
  filters: z
    .object({
      bankScope: z.enum(["course", "english", "all"]).optional(),
      pathway: z.string().max(120).optional(),
      subject: z.string().max(200).optional(),
      courseCode: z.string().max(60).optional(),
      topic: z.string().max(200).optional(),
      difficulty: z.string().max(60).optional(),
      examYear: z.string().max(20).optional(),
      institution: z.string().max(180).optional(),
    })
    .optional(),
  recentQuestionIds: z.array(z.string().max(160)).max(600).optional(),
  candidateQuestions: z.array(cbtCandidateQuestionSchema).min(1).max(1200),
});

app.post("/api/cbt/sessions/start", (req, res) => {
  try {
    const parsed = startCbtSessionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Invalid CBT session configuration or candidate questions payload.",
      });
    }

    const result = createCbtSession(parsed.data);
    if (result.empty || !result.session || !result.sessionToken) {
      return res.json({
        success: true,
        empty: true,
        totalPoolCount: 0,
        insufficientBank: true,
        unseenPoolExhausted: true,
        session: null,
      });
    }

    const s = result.session;
    res.json({
      success: true,
      empty: false,
      totalPoolCount: s.totalPoolCount,
      insufficientBank: s.insufficientBank,
      unseenPoolExhausted: s.unseenPoolExhausted,
      session: {
        sessionId: s.sessionId,
        sessionToken: result.sessionToken,
        sessionType: s.sessionType,
        mode: s.mode,
        createdAt: s.createdAt,
        expiresAt: s.expiresAt,
        durationSeconds: s.durationSeconds,
        requestedCount: s.requestedCount,
        selectedCount: s.selectedCount,
        totalPoolCount: s.totalPoolCount,
        insufficientBank: s.insufficientBank,
        unseenPoolExhausted: s.unseenPoolExhausted,
        filters: s.filters,
        questions: s.questions,
      },
    });
  } catch {
    res.status(500).json({ success: false, error: "Failed to initialize CBT session." });
  }
});

app.get("/api/cbt/sessions/:sessionId", (req, res) => {
  const sessionId = String(req.params.sessionId || "").trim();
  const token = String(req.headers["x-cbt-token"] || req.query.token || "").trim();
  const requestUserId =
    typeof req.headers["x-mediq-user"] === "string" ? req.headers["x-mediq-user"].trim() : undefined;

  const session = getStoredCbtSession(sessionId);
  if (!session) {
    return res.status(404).json({ success: false, error: "Examination session not found or expired." });
  }
  if (!verifySessionToken(session, token, requestUserId)) {
    return res.status(403).json({ success: false, error: "Invalid examination session token." });
  }

  res.json({
    success: true,
    session: {
      sessionId: session.sessionId,
      sessionType: session.sessionType,
      mode: session.mode,
      createdAt: session.createdAt,
      expiresAt: session.expiresAt,
      gradedAt: session.gradedAt,
      durationSeconds: session.durationSeconds,
      requestedCount: session.requestedCount,
      selectedCount: session.selectedCount,
      totalPoolCount: session.totalPoolCount,
      insufficientBank: session.insufficientBank,
      unseenPoolExhausted: session.unseenPoolExhausted,
      filters: session.filters,
      questions: session.questions,
    },
  });
});

app.post("/api/cbt/sessions/:sessionId/check", (req, res) => {
  const sessionId = String(req.params.sessionId || "").trim();
  const token = String(req.headers["x-cbt-token"] || req.body?.sessionToken || "").trim();
  const requestUserId =
    typeof req.headers["x-mediq-user"] === "string" ? req.headers["x-mediq-user"].trim() : undefined;

  const session = getStoredCbtSession(sessionId);
  if (!session) {
    return res.status(404).json({ success: false, error: "Examination session not found or expired." });
  }
  if (!verifySessionToken(session, token, requestUserId)) {
    return res.status(403).json({ success: false, error: "Invalid examination session token." });
  }
  if (session.mode === "Timed CBT" && !session.gradedAt) {
    return res.status(403).json({
      success: false,
      error: "Individual answer checking is disabled during active Timed CBT examinations.",
    });
  }

  const questionId = String(req.body?.questionId || "").trim();
  const selectedOption = String(req.body?.selectedOption || "").trim();
  if (!questionId || !selectedOption) {
    return res.status(400).json({ success: false, error: "Missing questionId or selectedOption." });
  }

  const checkResult = checkSingleSessionQuestion(session, questionId, selectedOption);
  if (!checkResult) {
    return res.status(404).json({ success: false, error: "Question does not belong to this session." });
  }

  res.json({ success: true, result: checkResult });
});

app.post("/api/cbt/sessions/:sessionId/grade", (req, res) => {
  try {
    const sessionId = String(req.params.sessionId || "").trim();
    const token = String(req.headers["x-cbt-token"] || req.body?.sessionToken || "").trim();
    const requestUserId =
      typeof req.headers["x-mediq-user"] === "string" ? req.headers["x-mediq-user"].trim() : undefined;

    const session = getStoredCbtSession(sessionId);
    if (!session) {
      return res.status(404).json({ success: false, error: "Examination session not found or expired." });
    }
    if (!verifySessionToken(session, token, requestUserId)) {
      return res.status(403).json({ success: false, error: "Invalid examination session token." });
    }

    const answers = req.body?.answers && typeof req.body.answers === "object" ? req.body.answers : {};
    const negativeMarkingPenalty = req.body?.negativeMarkingPenalty ?? 0;
    const passingScorePercent = req.body?.passingScorePercent ?? 50;

    const grading = gradeStoredCbtSession(
      session,
      answers,
      Number(negativeMarkingPenalty) || 0,
      Number(passingScorePercent)
    );
    res.json({ success: true, grading });
  } catch {
    res.status(500).json({ success: false, error: "Failed to grade CBT session." });
  }
});

// Legacy stateless fallback for offline packs synced after reconnection
app.post("/api/cbt/grade", (req, res) => {
  try {
    const { items = [], negativeMarkingPenalty = 0, passingScorePercent = 50 } = req.body || {};
    if (!Array.isArray(items) || items.length === 0 || items.length > 200) {
      return res.status(400).json({ success: false, error: "Invalid exam submission items." });
    }
    let correctCount = 0;
    let incorrectCount = 0;
    let unansweredCount = 0;
    const seen = new Set<string>();
    const results: { questionId: string; isCorrect: boolean; selectedOption: string; expected: string }[] = [];

    for (const item of items) {
      const qid = String(item?.questionId || "");
      if (!qid || seen.has(qid)) continue;
      seen.add(qid);
      const selected = String(item?.selectedOption || "").trim().toUpperCase();
      const expected = String(item?.correctAnswer || "").trim().toUpperCase();
      if (!selected) {
        unansweredCount++;
        results.push({ questionId: qid, isCorrect: false, selectedOption: "", expected });
      } else if (expected && selected === expected) {
        correctCount++;
        results.push({ questionId: qid, isCorrect: true, selectedOption: selected, expected });
      } else {
        incorrectCount++;
        results.push({ questionId: qid, isCorrect: false, selectedOption: selected, expected });
      }
    }

    if (seen.size === 0) {
      return res.status(400).json({ success: false, error: "No valid questions found to grade." });
    }
    const total = seen.size;
    const penalty = Math.max(0, Math.min(Number(negativeMarkingPenalty) || 0, 1));
    const netScore = Math.max(0, correctCount - incorrectCount * penalty);
    const scorePercentage = Math.min(100, Math.max(0, Math.round((netScore / total) * 100)));
    const parsedPass =
      passingScorePercent === undefined || passingScorePercent === null || passingScorePercent === ""
        ? 50
        : Number(passingScorePercent);
    const passMark = Number.isFinite(parsedPass) ? Math.min(100, Math.max(0, parsedPass)) : 50;

    res.json({
      success: true,
      grading: {
        totalQuestions: total,
        correctCount,
        incorrectCount,
        unansweredCount,
        scorePercentage,
        passed: scorePercentage >= passMark,
        passMark,
        results,
      },
    });
  } catch {
    res.status(500).json({ success: false, error: "Failed to grade CBT submission." });
  }
});

// ==========================================
// SEMANTIC QUESTION DEDUPLICATION & QUALITY CONTROL APIs
// ==========================================
const dedupQuestionSchema = z.object({
  id: z.string().min(1).max(160),
  question: z.string().min(1).max(4000),
  passage: z.string().max(12000).optional(),
  questionType: z.string().max(40).optional(),
  option_a: z.string().max(1000).optional(),
  option_b: z.string().max(1000).optional(),
  option_c: z.string().max(1000).optional(),
  option_d: z.string().max(1000).optional(),
  correct_answer: z.string().max(400).optional(),
  subject: z.string().max(160).optional(),
  topic: z.string().max(200).optional(),
  courseId: z.string().max(160).optional(),
  courseCode: z.string().max(60).optional(),
  courseTitle: z.string().max(250).optional(),
  difficulty: z.string().max(60).optional(),
  explanation: z.string().max(4000).optional(),
  reasoning: z.string().max(3000).optional(),
  learningObjective: z.string().max(500).optional(),
  chapter: z.string().max(200).optional(),
  sectionRef: z.string().max(200).optional(),
  diagramUrl: z.string().max(600).optional(),
  sourceClassification: z.string().max(80).optional(),
  reviewStatus: z.string().max(40).optional(),
  examCategory: z.string().max(100).optional(),
  academicLevel: z.string().max(100).optional(),
  examYear: z.number().int().min(1900).max(2100).optional(),
  dedupClusterId: z.string().max(120).optional(),
  dedupStatus: z.string().max(60).optional(),
  duplicateOfId: z.string().max(160).optional(),
  createdAt: z.string().max(80).optional(),
  bankScope: z.enum(["course", "english"]).optional(),
});

app.get("/api/dedup/settings", async (req, res) => {
  const auth = await verifyAdminRequest(req.headers.authorization, loadPublicFirebaseConfig());
  if (!auth.ok) return res.status(403).json({ success: false, error: auth.error || "Forbidden." });
  res.json({ success: true, settings: getDedupSettings() });
});

app.post("/api/dedup/settings", async (req, res) => {
  const auth = await verifyAdminRequest(req.headers.authorization, loadPublicFirebaseConfig());
  if (!auth.ok) return res.status(403).json({ success: false, error: auth.error || "Forbidden." });
  const updated = saveDedupSettings(req.body || {});
  res.json({ success: true, settings: updated });
});

app.get("/api/dedup/history", async (req, res) => {
  const auth = await verifyAdminRequest(req.headers.authorization, loadPublicFirebaseConfig());
  if (!auth.ok) return res.status(403).json({ success: false, error: auth.error || "Forbidden." });
  res.json({ success: true, history: getDedupHistory() });
});

app.get("/api/dedup/exclusions", async (req, res) => {
  const auth = await verifyAdminRequest(req.headers.authorization, loadPublicFirebaseConfig());
  if (!auth.ok) return res.status(403).json({ success: false, error: auth.error || "Forbidden." });
  res.json({ success: true, exclusions: getDedupExclusions() });
});

app.post("/api/dedup/exclusions", async (req, res) => {
  const auth = await verifyAdminRequest(req.headers.authorization, loadPublicFirebaseConfig());
  if (!auth.ok) return res.status(403).json({ success: false, error: auth.error || "Forbidden." });
  const primaryId = String(req.body?.primaryId || "").trim();
  const secondaryId = String(req.body?.secondaryId || "").trim();
  if (!primaryId || !secondaryId || primaryId === secondaryId) {
    return res.status(400).json({ success: false, error: "Valid primaryId and secondaryId are required." });
  }
  const decisionRaw = String(req.body?.decision || "not_duplicate");
  const decision =
    decisionRaw === "kept_both" || decisionRaw === "excluded" ? decisionRaw : "not_duplicate";
  const saved = upsertDedupExclusion({
    primaryId,
    secondaryId,
    reason: String(req.body?.reason || "Verified distinct by administrator.").slice(0, 400),
    decision,
    decidedBy: auth.email || auth.uid || "admin",
  });
  res.json({ success: true, exclusion: saved });
});

app.delete("/api/dedup/exclusions/:pairKey", async (req, res) => {
  const auth = await verifyAdminRequest(req.headers.authorization, loadPublicFirebaseConfig());
  if (!auth.ok) return res.status(403).json({ success: false, error: auth.error || "Forbidden." });
  const removed = removeDedupExclusion(decodeURIComponent(String(req.params.pairKey || "")));
  res.json({ success: true, removed });
});

app.post("/api/dedup/audit", async (req, res) => {
  const auth = await verifyAdminRequest(req.headers.authorization, loadPublicFirebaseConfig());
  if (!auth.ok) return res.status(403).json({ success: false, error: auth.error || "Forbidden." });

  const schema = z.object({
    questions: z.array(dedupQuestionSchema).max(5000),
    thresholds: z.record(z.string(), z.any()).optional(),
    extraExcludedPairKeys: z.array(z.string().max(350)).max(2000).optional(),
    runAiCheck: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, error: "Invalid semantic audit payload." });
  }

  try {
    const report = await runServerAudit({
      questions: parsed.data.questions,
      thresholds: parsed.data.thresholds,
      extraExcludedPairKeys: parsed.data.extraExcludedPairKeys,
      runAiCheck: parsed.data.runAiCheck,
      actorEmail: auth.email || auth.uid,
    });
    res.json({ success: true, report });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || "Semantic audit failed." });
  }
});

app.post("/api/dedup/analyze-import", async (req, res) => {
  const auth = await verifyAdminRequest(req.headers.authorization, loadPublicFirebaseConfig());
  if (!auth.ok) return res.status(403).json({ success: false, error: auth.error || "Forbidden." });

  const schema = z.object({
    incomingItems: z.array(dedupQuestionSchema.extend({ rowNumber: z.number().int().min(1) })).max(1500),
    existingQuestions: z.array(dedupQuestionSchema).max(5000),
    thresholds: z.record(z.string(), z.any()).optional(),
    extraExcludedPairKeys: z.array(z.string().max(350)).max(2000).optional(),
    runAiCheck: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, error: "Invalid import analysis payload." });
  }

  try {
    const analysis = await runServerImportAnalysis({
      incomingItems: parsed.data.incomingItems,
      existingQuestions: parsed.data.existingQuestions,
      thresholds: parsed.data.thresholds,
      extraExcludedPairKeys: parsed.data.extraExcludedPairKeys,
      runAiCheck: parsed.data.runAiCheck,
      actorEmail: auth.email || auth.uid,
    });
    res.json({ success: true, analysis });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || "Import semantic analysis failed." });
  }
});

// ==========================================
// VITE MIDDLEWARE & SERVER INITIALIZATION
// ==========================================
async function startServer() {
  // Always return JSON for unknown /api/* routes (never fall through to Vite/SPA HTML)
  app.all("/api/*", (_req, res) => {
    res.status(404).json({ success: false, error: "API endpoint not found." });
  });

  // Ensure unexpected errors on /api/* routes return JSON instead of Express HTML
  app.use((err: any, req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith("/api/")) {
      return res.status(err?.status || 500).json({
        success: false,
        error: err?.message || "Internal server error.",
      });
    }
    next(err);
  });

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use("/MedIQ", express.static(distPath));
    app.use(express.static(distPath));
    app.get(["/MedIQ", "/MedIQ/*", "*"], (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`MEDIQ Platform Server running on http://localhost:${PORT}`);
  });
}

startServer();
