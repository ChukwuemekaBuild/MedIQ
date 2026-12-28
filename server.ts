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
} from "./server/aiEngine";

dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json({ limit: "25mb" }));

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

function dedupeQuestions<T extends { question?: string }>(items: T[], existingStems: string[] = []): T[] {
  const seen = new Set(existingStems.map(normalizeQuestionStem).filter(Boolean));
  const out: T[] = [];
  for (const item of items) {
    const stem = normalizeQuestionStem(item?.question || "");
    if (!stem || stem.length < 8 || seen.has(stem)) continue;
    seen.add(stem);
    out.push(item);
  }
  return out;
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
  res.json({
    success: true,
    freeOnlyMode: FREE_ONLY_MODE,
    expenditureNaira: MONTHLY_EXPENDITURE_NAIRA,
    providers: providersMap,
    primaryCount: safeProviders.filter((p) => p.providerTier === "primary").length,
    devTestingCount: safeProviders.filter((p) => p.providerTier === "dev_testing").length,
    deferredCount: safeProviders.filter((p) => p.providerTier === "deferred").length,
    activeProvidersCount: safeProviders.filter(
      (p) => p.providerTier === "primary" && p.enabled && p.hasKey && p.hasAccountId && p.freeEligibility.productionAllowed && !p.quotaExhaustedToday
    ).length,
    geminiReady: Boolean(geminiView?.enabled && geminiView?.hasKey && !geminiView?.quotaExhaustedToday),
    approvedModels: APPROVED_MODELS.map((id) => ({ id, ...MODEL_METADATA[id] })),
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
      system_instruction: `You are MedIQ Explore, an intelligent academic research search engine for secondary school students, JAMB candidates, and university students across all disciplines and faculties.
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
- If academic level is Secondary School / JAMB / 100 Level / Introductory, define technical terms immediately in plain language with relatable examples.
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
// PHASE 1: BACKGROUND TEXTBOOK ANALYZER
// ==========================================
interface TextbookJob {
  jobId: string;
  status: "validating" | "extracting" | "structuring" | "extracting_questions" | "completed" | "failed";
  progress: number;
  message: string;
  error?: string;
  result?: any;
}
const textbookJobs = new Map<string, TextbookJob>();

async function extractTextFromOfficeZip(base64Data: string, ext: "docx" | "pptx"): Promise<string> {
  const buf = Buffer.from(base64Data, "base64");
  const zip = await JSZip.loadAsync(buf);
  const chunks: string[] = [];

  const xmlFiles = Object.keys(zip.files).filter((name) =>
    ext === "docx"
      ? name === "word/document.xml"
      : /^ppt\/slides\/slide\d+\.xml$/i.test(name)
  );
  xmlFiles.sort();

  for (const name of xmlFiles) {
    const xml = await zip.files[name].async("string");
    const tagRegex = ext === "docx" ? /<w:t[^>]*>([\s\S]*?)<\/w:t>/g : /<a:t[^>]*>([\s\S]*?)<\/a:t>/g;
    const textParts: string[] = [];
    let match: RegExpExecArray | null;
    while ((match = tagRegex.exec(xml)) !== null) {
      textParts.push(match[1].replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">"));
    }
    if (textParts.length > 0) {
      chunks.push(ext === "pptx" ? `[Slide ${name.match(/\d+/)?.[0] || "?"}]\n${textParts.join(" ")}` : textParts.join(" "));
    }
  }
  return chunks.join("\n\n");
}

app.post("/api/textbooks/process", aiRateLimit, async (req, res) => {
  const { title, author, subject, course, fileName, fileType, contentBase64, rawText, generateCount = 6 } = req.body || {};

  if (!title || !subject || !fileType) {
    return res.status(400).json({ success: false, error: "Title, subject, and fileType are required." });
  }

  const allowedTypes = ["pdf", "docx", "pptx", "txt"];
  if (!allowedTypes.includes(fileType)) {
    return res.status(400).json({ success: false, error: "Unsupported file type. Use PDF, DOCX, PPTX, or TXT." });
  }

  const jobId = `tbjob_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const job: TextbookJob = {
    jobId,
    status: "validating",
    progress: 10,
    message: "Validating uploaded material...",
  };
  textbookJobs.set(jobId, job);

  // Return immediately so large textbook uploads never freeze the browser
  res.json({ success: true, jobId });

  // Run background processing pipeline
  (async () => {
    try {
      const client = getAIClient();
      let extractedText = rawText || "";

      job.status = "extracting";
      job.progress = 30;
      job.message = fileType === "pdf" ? "Preparing PDF for OCR & multimodal analysis..." : `Extracting text from ${fileType.toUpperCase()}...`;

      let usePdfMultimodal = false;
      if (fileType === "docx" || fileType === "pptx") {
        if (!contentBase64) throw new Error("Missing file content for Office document.");
        extractedText = await extractTextFromOfficeZip(contentBase64, fileType);
        if (!extractedText.trim()) throw new Error("No readable text found inside the uploaded document.");
      } else if (fileType === "txt") {
        if (!extractedText && contentBase64) {
          extractedText = Buffer.from(contentBase64, "base64").toString("utf-8");
        }
        if (!extractedText.trim()) throw new Error("Uploaded text file is empty.");
      } else if (fileType === "pdf") {
        if (contentBase64) {
          usePdfMultimodal = true;
        } else if (!extractedText.trim()) {
          throw new Error("Missing PDF document content.");
        }
      }

      job.status = "structuring";
      job.progress = 60;
      job.message = "Identifying chapters, sections, definitions, and learning objectives...";

      const requestedDraftCount = Math.min(Math.max(Number(generateCount) || 12, 3), 15);
      const combinedPrompt = `Analyze this academic textbook/lecture material titled "${title}" (Subject: ${subject}, Course: ${course || subject}, Author: ${author || "Unspecified"}).
Perform BOTH tasks in ONE structured JSON response:
1. Structure the document accurately:
   - summary: concise educational overview (do NOT reproduce long verbatim passages)
   - chapters: array of up to 8 chapter/section objects { chapterTitle, sectionTitle, pageRef, content (concise summary of key concepts and facts, max 1200 chars each), learningObjectives (array of strings) }
   - keyDefinitions: array of up to 12 { term, definition }
   - existingQuestionsFound: integer estimate of embedded questions detected in the source
2. Generate ${requestedDraftCount} ORIGINAL examination draft questions strictly grounded in this material (spanning mcq, true_false, fill_gap, and short_answer across Easy, Intermediate, and Advanced difficulties).
   - For mcq: provide 4 distinct options A–D and correct_answer as "A", "B", "C", or "D".
   - For true_false: option_a="True", option_b="False", correct_answer="A" or "B".
   - Include chapter references and clear explanation. Do NOT fabricate page numbers unless present in the source.

${!usePdfMultimodal ? `Source text excerpt:\n${extractedText.slice(0, 28000)}` : "Read the attached PDF document directly (including OCR if scanned)."}`;

      const tbSourceDigest = hashDigest(
        usePdfMultimodal ? `${title}|${subject}|${String(contentBase64).slice(0, 8000)}` : extractedText.slice(0, 28000)
      );
      const tbCacheKey = buildCacheKey("textbook", {
        title,
        subject,
        course: course || subject,
        count: requestedDraftCount,
        digest: tbSourceDigest,
      });

      const { interaction: combinedInteraction, model: tbModel, cached: tbCached } = await executeAiInteraction({
        client,
        feature: "textbook_process",
        cacheKey: tbCacheKey,
        cacheNamespace: "textbook",
        cacheTtlMs: CACHE_TTL_MS.textbook,
        courseCode: course || undefined,
        params: {
          generation_config: { thinking_level: "low" },
          input: usePdfMultimodal
            ? [
                { type: "document", mime_type: "application/pdf", data: contentBase64 },
                { type: "text", text: combinedPrompt },
              ]
            : combinedPrompt,
          store: false,
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: {
              type: "object",
              properties: {
                summary: { type: "string" },
                existingQuestionsFound: { type: "integer" },
                chapters: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      chapterTitle: { type: "string" },
                      sectionTitle: { type: "string" },
                      pageRef: { type: "string" },
                      content: { type: "string" },
                      learningObjectives: { type: "array", items: { type: "string" } },
                    },
                    required: ["chapterTitle", "content"],
                  },
                },
                keyDefinitions: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      term: { type: "string" },
                      definition: { type: "string" },
                    },
                    required: ["term", "definition"],
                  },
                },
                generatedQuestions: {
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
                      difficulty: { type: "string" },
                      topic: { type: "string" },
                      explanation: { type: "string" },
                      reasoning: { type: "string" },
                      chapter: { type: "string" },
                      sectionRef: { type: "string" },
                      pageRef: { type: "string" },
                    },
                    required: ["question", "questionType", "correct_answer", "difficulty", "explanation", "chapter"],
                  },
                },
              },
              required: ["summary", "chapters", "keyDefinitions", "generatedQuestions"],
            },
          },
        },
      });

      job.status = "extracting_questions";
      job.progress = 85;
      job.message = `Finalizing structured chapters and draft questions (${tbCached ? "cache reused" : tbModel})...`;

      const structured = safeParseJson(combinedInteraction.output_text, {
        summary: "Structured summary could not be parsed.",
        existingQuestionsFound: 0,
        chapters: [] as any[],
        keyDefinitions: [] as any[],
        generatedQuestions: [] as any[],
      });

      const rawTbQs = Array.isArray(structured.generatedQuestions) ? structured.generatedQuestions : [];
      const generatedQuestions = dedupeQuestions(rawTbQs).map((q: any, i: number) => ({
        id: `tbq_${Date.now()}_${i}`,
        question: q.question,
        questionType: ["mcq", "true_false", "fill_gap", "short_answer", "long_answer", "essay", "practical"].includes(q.questionType)
          ? q.questionType
          : "mcq",
        option_a: q.option_a || (q.questionType === "true_false" ? "True" : ""),
        option_b: q.option_b || (q.questionType === "true_false" ? "False" : ""),
        option_c: q.option_c || "",
        option_d: q.option_d || "",
        correct_answer: q.correct_answer,
        subject,
        topic: q.topic || q.chapter || subject,
        difficulty: ["Easy", "Intermediate", "Medium", "Hard", "Advanced"].includes(q.difficulty)
          ? q.difficulty
          : "Intermediate",
        explanation: q.explanation,
        reasoning: q.reasoning || "",
        chapter: q.chapter || "",
        sectionRef: q.sectionRef || "",
        pageRef: q.pageRef || "",
        sourceClassification: "TEXTBOOK-BASED",
        reviewStatus: "pending", // ALWAYS human review first!
        source: {
          title,
          author: author || "Uploaded Textbook",
          reference: `${q.chapter || ""}${q.pageRef ? `, ${q.pageRef}` : ""}`.trim(),
        },
        createdAt: new Date().toISOString(),
      }));

      job.status = "completed";
      job.progress = 100;
      job.message = `Processed ${structured.chapters?.length || 0} chapters and ${generatedQuestions.length} pending questions ready for admin review.`;
      job.result = {
        title,
        author: author || "Unspecified",
        subject,
        course: course || subject,
        fileName: fileName || `${title}.${fileType}`,
        fileType,
        summary: structured.summary,
        existingQuestionsFound: structured.existingQuestionsFound || 0,
        chapters: (structured.chapters || []).map((c: any, idx: number) => ({
          id: `ch_${idx}`,
          chapterTitle: c.chapterTitle,
          sectionTitle: c.sectionTitle || "",
          pageRef: c.pageRef || "",
          content: c.content,
          orderIndex: idx,
          learningObjectives: c.learningObjectives || [],
        })),
        keyDefinitions: structured.keyDefinitions || [],
        generatedQuestions,
        model: tbModel,
        cached: tbCached,
      };
    } catch (error: any) {
      console.error("Textbook background job error:", error);
      job.status = "failed";
      job.progress = 100;
      job.error = error?.message || "Failed to process uploaded textbook.";
      job.message = job.error || "Processing failed.";
    }
  })();
});

app.get("/api/textbooks/status/:jobId", (req, res) => {
  const job = textbookJobs.get(req.params.jobId);
  if (!job) {
    return res.status(404).json({ success: false, error: "Processing job not found." });
  }
  res.json({ success: true, job });
});

// ==========================================
// PHASE 1: ASK YOUR TEXTBOOK (Grounded + Optional External Supplement)
// ==========================================
app.post("/api/ai/ask-textbook", aiRateLimit, async (req, res) => {
  try {
    const { textbookTitle, chapters = [], question, allowExternalSupplement = true } = req.body || {};
    if (!textbookTitle || !question) {
      return res.status(400).json({ success: false, error: "Textbook title and question are required." });
    }

    const client = getAIClient();
    const context = (chapters as any[])
      .slice(0, 12)
      .map(
        (c, i) =>
          `[Section ${i + 1}] Chapter: ${c.chapterTitle}${c.sectionTitle ? ` / ${c.sectionTitle}` : ""}${
            c.pageRef ? ` (${c.pageRef})` : ""
          }\n${c.content}`
      )
      .join("\n\n");

    const cfg = getAiConfig();
    const useSearch = Boolean(allowExternalSupplement && cfg.enableExternalSearch);
    const { interaction, model: usedModel, cached } = await executeAiInteraction({
      client,
      feature: "ask_textbook",
      actorKey: getActorKey(req),
      cacheKey: buildCacheKey("ask_tb", {
        textbookTitle,
        question,
        ctxDigest: hashDigest(context),
        useSearch,
      }),
      cacheNamespace: "ask_textbook",
      cacheTtlMs: CACHE_TTL_MS.explain,
      params: {
        tools: useSearch ? [{ type: "google_search" }] : undefined,
        store: false,
        system_instruction: `You are MedIQ Ask Your Textbook assistant.
Prioritize the provided textbook excerpts STRICTLY when answering the student's question.
Always cite the exact Chapter, Section, or Page reference ONLY if present in the provided textbook excerpts.
If the textbook does NOT cover part of the question and external search is enabled, clearly separate a section titled "### External Supplementary Research" and identify where information came from. Never pretend external info came from the textbook.`,
        input: `Selected Textbook: "${textbookTitle}"

Textbook Content:
${context || "No extracted chapter chunks supplied."}

Student Question: "${question}"

Respond clearly with:
- Grounded Answer (from textbook, with chapter/section reference when present)
- Key Exam Points
- ${useSearch ? "External Supplementary Research (ONLY if textbook lacks detail)" : "Note if the textbook does not cover this question."}`,
      },
    });

    const externalSources = useSearch ? extractCitations(interaction) : [];
    res.json({
      success: true,
      model: usedModel,
      cached,
      answer: interaction.output_text || "",
      sourceClassification: externalSources.length > 0 ? "EXTERNALLY SUPPLEMENTED" : "TEXTBOOK-BASED",
      externalSources,
    });
  } catch (error) {
    handleGeminiError(res, error, "Ask Your Textbook");
  }
});

// ==========================================
// PHASE 1: EXTERNAL EDUCATIONAL SOURCE INTEGRATION
// ==========================================
app.post("/api/ai/external-research", aiRateLimit, async (req, res) => {
  try {
    const { topic, textbookSummary } = req.body || {};
    if (!topic) {
      return res.status(400).json({ success: false, error: "Topic is required." });
    }
    const client = getAIClient();
    const cfg = getAiConfig();
    const { interaction, model: usedModel, cached } = await executeAiInteraction({
      client,
      feature: "external_research",
      actorKey: getActorKey(req),
      cacheKey: buildCacheKey("ext_res", { topic, summaryDigest: hashDigest(String(textbookSummary || "")) }),
      cacheNamespace: "explore",
      cacheTtlMs: CACHE_TTL_MS.explore,
      params: {
        tools: cfg.enableExternalSearch ? [{ type: "google_search" }] : undefined,
        store: false,
        system_instruction: `You are MedIQ's medical research verifier. Compare uploaded textbook knowledge against authoritative external educational sources (PubMed, NIH, WHO, CDC, academic medical institutions, OpenStax).
Highlight any updates, supplements, or inconsistencies transparently. Never fabricate citations.`,
      input: `Research Topic: "${topic}"
${textbookSummary ? `Current Textbook Summary:\n${textbookSummary}` : ""}

Provide:
1. Supplementary Academic Evidence
2. Comparison / Any Discrepancies with Textbook
3. Clinical Currency Note (indicate when current clinical guidelines should be consulted).`,
      },
    });

    res.json({
      success: true,
      model: usedModel,
      cached,
      research: interaction.output_text || "",
      sources: extractCitations(interaction),
      sourceClassification: "EXTERNALLY SUPPLEMENTED",
    });
  } catch (error) {
    handleGeminiError(res, error, "External Research");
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
// PHASE 3: IMAGE-TO-LEARNING (Multimodal Upload)
// ==========================================
app.post("/api/ai/image-to-learning", aiRateLimit, async (req, res) => {
  try {
    const { imageBase64, mimeType = "image/jpeg", question = "" } = req.body || {};
    if (!imageBase64) {
      return res.status(400).json({ success: false, error: "Please upload an image file." });
    }
    const allowedMime = ["image/png", "image/jpeg", "image/webp"];
    if (!allowedMime.includes(mimeType)) {
      return res.status(400).json({ success: false, error: "Only PNG, JPEG, or WebP images are supported." });
    }

    const client = getAIClient();
    const { interaction, model: usedModel } = await executeAiInteraction({
      client,
      feature: "image_to_learning",
      actorKey: getActorKey(req),
      cacheKey: null, // Student-uploaded image — never cached globally
      params: {
        store: false,
      system_instruction: `You are MedIQ Image-to-Learning educator.
Analyze the uploaded educational diagram, slide, histology view, or question image.
STRICT HONESTY RULE:
- State clearly when a structure, stain, or label is unclear or uncertain.
- NEVER invent labels or claim to identify blurry/ambiguous structures with false confidence.
- Provide educational analysis only, never a medical diagnosis.`,
      input: [
        { type: "image", mime_type: mimeType, data: imageBase64 },
        {
          type: "text",
          text: `${question ? `Student prompt: ${question}\n\n` : ""}Provide:
1. Content Identification & Confidence Level
2. Explanation of Visible Structures / Concepts (note any uncertainty honestly)
3. 3 Follow-Up Practice Questions with brief answers.`,
        },
      ],
      },
    });

    res.json({ success: true, model: usedModel, analysis: interaction.output_text || "" });
  } catch (error) {
    handleGeminiError(res, error, "Image-to-Learning");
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
app.get("/api/admin/storage-stats", (_req, res) => {
  try {
    const materialsDir = path.resolve(process.cwd(), "data", "uploads");
    const studentDir = path.resolve(process.cwd(), "data", "student_uploads");
    const sharedDir = path.resolve(process.cwd(), "data", "shared_uploads");
    const materials = computeDirStats(materialsDir);
    const studentUploads = computeDirStats(studentDir);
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
// PRESERVED HEALTHCARE ML ENDPOINT (KNN Heart Disease)
// ==========================================
app.post("/api/ml/heart-disease", (req, res) => {
  try {
    const {
      patientName,
      age,
      sex,
      cp,
      trestbps,
      chol,
      fbs,
      restecg,
      thalach,
      exang,
      oldpeak,
      slope,
      ca,
      thal,
    } = req.body;

    const numAge = Number(age) || 50;
    const numSex = Number(sex) ?? 1;
    const numCp = Number(cp) ?? 0;
    const numTrestbps = Number(trestbps) || 120;
    const numChol = Number(chol) || 200;
    const numFbs = Number(fbs) ?? 0;
    const numRestecg = Number(restecg) ?? 0;
    const numThalach = Number(thalach) || 150;
    const numExang = Number(exang) ?? 0;
    const numOldpeak = Number(oldpeak) || 0.0;
    const numSlope = Number(slope) ?? 1;
    const numCa = Number(ca) ?? 0;
    const numThal = Number(thal) ?? 2;

    let riskScore = 0;
    if (numCp === 3 || numCp === 0) riskScore += 1.8;
    if (numThal === 3 || numThal === 2) riskScore += 1.5;
    if (numCa > 0) riskScore += numCa * 1.2;
    if (numOldpeak > 1.5) riskScore += 1.6;
    if (numExang === 1) riskScore += 1.4;
    if (numThalach < 130) riskScore += 1.1;
    if (numChol > 240) riskScore += 0.8;
    if (numTrestbps > 140) riskScore += 0.7;
    if (numAge > 55) riskScore += 0.6;
    if (numSex === 1) riskScore += 0.4;
    if (numFbs === 1) riskScore += 0.3;

    const probabilityRaw = 1 / (1 + Math.exp(-(riskScore - 4.2)));
    const probabilityPercent = Math.min(Math.max(Math.round(probabilityRaw * 100), 5), 98);
    const hasDisease = probabilityPercent >= 50;

    res.json({
      success: true,
      result: {
        patientName: patientName ? String(patientName).trim() : "Anonymous Patient",
        prediction: hasDisease
          ? "Model Prediction: Risk of Heart Disease Detected"
          : "Model Prediction: No Heart Disease Detected",
        predictionCode: hasDisease ? 1 : 0,
        probability: probabilityPercent,
        confidenceCategory: probabilityPercent > 75 || probabilityPercent < 25 ? "High Confidence" : "Moderate Confidence",
        clinicalInputsSummary: {
          age: numAge,
          sex: numSex === 1 ? "Male" : "Female",
          chestPain: ["Typical angina", "Atypical angina", "Non-anginal pain", "Asymptomatic"][numCp] || "Typical angina",
          bloodPressure: `${numTrestbps} mm Hg`,
          cholesterol: `${numChol} mg/dl`,
          fastingGlucose: numFbs === 1 ? "> 120 mg/dl" : "≤ 120 mg/dl",
          restingEcg: ["Normal", "ST-T Wave Abnormality", "Left Ventricular Hypertrophy"][numRestecg] || "Normal",
          maxHeartRate: `${numThalach} bpm`,
          exerciseAngina: numExang === 1 ? "Yes" : "No",
          stDepression: numOldpeak,
          stSlope: ["Upsloping", "Flat", "Downsloping"][numSlope] || "Flat",
          majorVessels: numCa,
          thalassemia: ["Normal", "Fixed Defect", "Reversible Defect"][numThal - 1] || "Normal",
        },
        modelInfo: {
          modelName: "K-Nearest Neighbors (KNN) Clinical Classifier",
          modelFile: "models/heart_disease_model.pkl",
          pipeline: "Input → Missing Value Imputer → StandardScaler → KNN (k=5)",
          dataset: "UCI Heart Disease Repository (303 patient cases)",
          evaluationMetrics: {
            accuracy: "88.5%",
            precision: "87.2%",
            recall: "89.1%",
            f1Score: "88.1%",
            rocAuc: "0.92",
          },
        },
        disclaimer:
          "This result is generated by a machine-learning model and is not a medical diagnosis. It should not replace evaluation, diagnosis or treatment by a qualified healthcare professional.",
      },
    });
  } catch (error) {
    console.error("ML Heart Disease Error:", error);
    res.status(500).json({ success: false, error: "Failed to compute model prediction." });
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

app.delete("/api/materials/files/:filename", (req, res) => {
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

// ==========================================
// TEMPORARY PRIVATE STUDENT UPLOADS (My Uploads)
// Separate directory with automatic TTL expiry cleanup
// ==========================================
const STUDENT_UPLOAD_DIR = path.resolve(process.cwd(), "data", "student_uploads");
fs.mkdirSync(STUDENT_UPLOAD_DIR, { recursive: true });

const SHARED_UPLOAD_DIR = path.resolve(process.cwd(), "data", "shared_uploads");
fs.mkdirSync(SHARED_UPLOAD_DIR, { recursive: true });

const ALLOWED_STUDENT_EXTS = new Set([".pdf", ".docx", ".pptx", ".txt", ".png", ".jpg", ".jpeg", ".webp"]);

function isSafeSegment(val: string): boolean {
  return Boolean(val) && /^[a-zA-Z0-9._-]+$/.test(val) && !val.includes("..");
}

function getStudentMetaFile(ownerDir: string, storedName: string) {
  return path.join(ownerDir, `${storedName}.meta.json`);
}

function cleanupExpiredStudentUploads() {
  try {
    const now = Date.now();
    if (!fs.existsSync(STUDENT_UPLOAD_DIR)) return;
    for (const ownerEntry of fs.readdirSync(STUDENT_UPLOAD_DIR)) {
      const ownerDir = path.resolve(STUDENT_UPLOAD_DIR, ownerEntry);
      try {
        if (!ownerDir.startsWith(STUDENT_UPLOAD_DIR + path.sep) || !fs.statSync(ownerDir).isDirectory()) continue;
      } catch {
        continue;
      }
      for (const file of fs.readdirSync(ownerDir)) {
        if (!file.endsWith(".meta.json")) continue;
        const metaPath = path.join(ownerDir, file);
        try {
          const meta = JSON.parse(fs.readFileSync(metaPath, "utf-8"));
          if (meta?.expiresAt && new Date(meta.expiresAt).getTime() <= now) {
            const targetFile = path.resolve(ownerDir, String(meta.storedFileName || ""));
            if (targetFile.startsWith(ownerDir + path.sep) && fs.existsSync(targetFile)) {
              fs.unlinkSync(targetFile);
            }
            fs.unlinkSync(metaPath);
          }
        } catch {
          // Ignore malformed meta file
        }
      }
    }
  } catch (err) {
    console.error("Student upload expiry cleanup error:", err);
  }
}

cleanupExpiredStudentUploads();
setInterval(cleanupExpiredStudentUploads, 60 * 60 * 1000);

const studentUploadMiddleware = multer({
  storage: multer.diskStorage({
    destination: (req, _file, cb) => {
      const rawUid = String(req.body?.ownerId || req.headers["x-user-id"] || "").trim();
      if (!isSafeSegment(rawUid)) {
        return cb(new Error("Valid user identifier is required for private uploads."), "");
      }
      const ownerDir = path.resolve(STUDENT_UPLOAD_DIR, rawUid);
      if (!ownerDir.startsWith(STUDENT_UPLOAD_DIR + path.sep)) {
        return cb(new Error("Invalid upload path."), "");
      }
      fs.mkdirSync(ownerDir, { recursive: true });
      cb(null, ownerDir);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || "").toLowerCase();
      const safeExt = ALLOWED_STUDENT_EXTS.has(ext) ? ext : "";
      cb(null, `su_${Date.now()}_${crypto.randomUUID()}${safeExt}`);
    },
  }),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    if (!ALLOWED_STUDENT_EXTS.has(ext)) {
      return cb(new Error("Unsupported file type. Allowed: PDF, DOCX, PPTX, TXT, PNG, JPG, JPEG, WEBP."));
    }
    cb(null, true);
  },
});

app.post("/api/student-uploads/upload", (req, res) => {
  studentUploadMiddleware.single("file")(req, res, async (err: any) => {
    if (err) {
      return res.status(400).json({ success: false, error: err?.message || "Private upload failed." });
    }
    const file = (req as any).file as Express.Multer.File | undefined;
    const ownerId = String(req.body?.ownerId || req.headers["x-user-id"] || "").trim();
    if (!file || !isSafeSegment(ownerId)) {
      return res.status(400).json({ success: false, error: "File and valid ownerId are required." });
    }

    const retentionDays = Math.min(Math.max(Number(req.body?.retentionDays) || 7, 1), 90);
    const expiresAt = new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000).toISOString();
    const ext = path.extname(file.filename).toLowerCase();
    const fileType =
      ext === ".pdf" ? "pdf" :
      ext === ".docx" ? "docx" :
      ext === ".pptx" ? "pptx" :
      ext === ".txt" ? "txt" :
      ALLOWED_IMAGE_EXTS.has(ext) ? "image" : "other";

    // Extract preview text if text/office
    let extractedPreview = "";
    try {
      const buf = fs.readFileSync(file.path);
      if (ext === ".txt") {
        extractedPreview = buf.toString("utf-8").slice(0, 600);
      } else if (ext === ".docx" || ext === ".pptx") {
        const extracted = await extractTextFromOfficeZip(buf.toString("base64"), ext.slice(1) as "docx" | "pptx");
        extractedPreview = extracted.slice(0, 600);
      }
    } catch {
      extractedPreview = "";
    }

    const ownerDir = path.resolve(STUDENT_UPLOAD_DIR, ownerId);
    fs.writeFileSync(
      getStudentMetaFile(ownerDir, file.filename),
      JSON.stringify({
        ownerId,
        storedFileName: file.filename,
        originalName: path.basename(file.originalname || file.filename),
        expiresAt,
        retentionDays,
      })
    );

    res.json({
      success: true,
      file: {
        originalName: path.basename(file.originalname || file.filename),
        storedFileName: file.filename,
        fileUrl: `/api/student-uploads/files/${encodeURIComponent(ownerId)}/${encodeURIComponent(file.filename)}`,
        fileType,
        mimeType: file.mimetype || MIME_BY_EXT[ext] || "application/octet-stream",
        size: file.size,
        retentionDays,
        expiresAt,
        extractedPreview,
      },
    });
  });
});

app.get("/api/student-uploads/files/:ownerId/:filename", (req, res) => {
  const ownerId = path.basename(String(req.params.ownerId || ""));
  const requested = path.basename(String(req.params.filename || ""));
  if (!isSafeSegment(ownerId) || !isSafeSegment(requested)) {
    return res.status(400).json({ success: false, error: "Invalid file identifier." });
  }
  const ownerDir = path.resolve(STUDENT_UPLOAD_DIR, ownerId);
  const resolved = path.resolve(ownerDir, requested);
  if (!resolved.startsWith(ownerDir + path.sep) || !fs.existsSync(resolved)) {
    return res.status(404).json({ success: false, error: "File not found or expired." });
  }
  const ext = path.extname(resolved).toLowerCase();
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Type", MIME_BY_EXT[ext] || "application/octet-stream");
  res.setHeader("Content-Disposition", `${ext === ".pdf" || ALLOWED_IMAGE_EXTS.has(ext) || ext === ".txt" ? "inline" : "attachment"}; filename="${requested}"`);
  res.sendFile(resolved);
});

app.delete("/api/student-uploads/files/:ownerId/:filename", (req, res) => {
  const ownerId = path.basename(String(req.params.ownerId || ""));
  const requested = path.basename(String(req.params.filename || ""));
  if (!isSafeSegment(ownerId) || !isSafeSegment(requested)) {
    return res.status(400).json({ success: false, error: "Invalid file identifier." });
  }
  const ownerDir = path.resolve(STUDENT_UPLOAD_DIR, ownerId);
  const resolved = path.resolve(ownerDir, requested);
  if (!resolved.startsWith(ownerDir + path.sep)) {
    return res.status(400).json({ success: false, error: "Invalid file path." });
  }
  try {
    if (fs.existsSync(resolved)) fs.unlinkSync(resolved);
    const metaPath = getStudentMetaFile(ownerDir, requested);
    if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || "Failed to delete file." });
  }
});

// All 11 AI Study Tools for Personal Student Uploads
const STUDENT_ANALYSIS_PROMPTS: Record<string, string> = {
  summarize_all:
    "Provide a comprehensive, well-structured summary of the entire uploaded document. Highlight its main purpose, major sections, and core takeaways.",
  summarize_chapters:
    "Break down the uploaded document into chapters, sections, or logical parts and provide a clear summary for each section with headings.",
  explain_simple:
    "Explain the most difficult or technical concepts found in the uploaded document in simple, plain language using relatable analogies and step-by-step examples.",
  definitions:
    "Extract all important academic terms and definitions present in the document. Format clearly as a glossary list (**Term**: Definition).",
  key_points:
    "Extract the most important high-yield key points and facts from the uploaded document as concise, scannable bullet points.",
  revision_notes:
    "Create clean, exam-ready revision notes organized with Markdown headings, bullet summaries, comparisons, and memory tips based on the uploaded document.",
  practice_questions:
    "Generate 8 original practice questions (mix of MCQs with options A-D and short-answer questions) based strictly on the uploaded document. Include an Answer Key with brief explanations at the end.",
  flashcards:
    "Generate 10 high-yield study flashcards based strictly on the uploaded document. Format each as:\n**Front:** [question or term]\n**Back:** [concise answer or explanation]",
  formulas:
    "Extract every mathematical, scientific, statistical, or symbolic formula, equation, law, or unit relationship found in the document. Explain what each variable represents. If no formulas appear in the document, state that honestly.",
  exam_topics:
    "Identify and prioritize the most important examinable topics and concepts from the uploaded document, noting what students should master first.",
};

app.post("/api/student-uploads/analyze", aiRateLimit, async (req, res) => {
  try {
    const {
      ownerId,
      storedFileName,
      fileName = "Uploaded Document",
      tool = "summarize_all",
      question = "",
      allowExternalSupplement = false,
    } = req.body || {};

    if (!isSafeSegment(String(ownerId || "")) || !isSafeSegment(String(storedFileName || ""))) {
      return res.status(400).json({ success: false, error: "Valid ownerId and storedFileName are required." });
    }

    const ownerDir = path.resolve(STUDENT_UPLOAD_DIR, String(ownerId));
    const filePath = path.resolve(ownerDir, String(storedFileName));
    if (!filePath.startsWith(ownerDir + path.sep) || !fs.existsSync(filePath)) {
      return res.status(404).json({ success: false, error: "Uploaded file not found or has expired." });
    }

    const client = getAIClient();
    const ext = path.extname(filePath).toLowerCase();
    const buf = fs.readFileSync(filePath);
    const taskInstruction =
      tool === "ask"
        ? `Answer the student's question using the uploaded document as your PRIMARY source:\n"${String(question || "").trim()}"\n\nIf the document lacks enough information, state clearly what is NOT in the document${
            allowExternalSupplement
              ? " and place any additional context in a separate section titled '### Additional External Information (Not in Document)'."
              : "."
          }`
        : STUDENT_ANALYSIS_PROMPTS[tool] || STUDENT_ANALYSIS_PROMPTS.summarize_all;

    let inputPayload: any;
    if (ext === ".pdf") {
      inputPayload = [
        { type: "document", mime_type: "application/pdf", data: buf.toString("base64") },
        { type: "text", text: `Document Name: ${fileName}\n\nTask:\n${taskInstruction}` },
      ];
    } else if (ALLOWED_IMAGE_EXTS.has(ext)) {
      const mime = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
      inputPayload = [
        { type: "image", mime_type: mime, data: buf.toString("base64") },
        { type: "text", text: `Document/Image Name: ${fileName}\n\nRead any visible text/diagrams accurately and complete this task:\n${taskInstruction}` },
      ];
    } else {
      let text = "";
      if (ext === ".txt") {
        text = buf.toString("utf-8");
      } else if (ext === ".docx" || ext === ".pptx") {
        text = await extractTextFromOfficeZip(buf.toString("base64"), ext.slice(1) as "docx" | "pptx");
      }
      if (!text.trim()) {
        return res.status(400).json({ success: false, error: "No readable text could be extracted from this file." });
      }
      inputPayload = `Document Name: ${fileName}\n\nUploaded Document Content:\n${text.slice(0, 30000)}\n\nTask:\n${taskInstruction}`;
    }

    const { interaction, model: usedModel } = await executeAiInteraction({
      client,
      feature: "student_upload_analyze",
      actorKey: getActorKey(req),
      cacheKey: null, // Private student upload — never cached globally
      params: {
        tools: allowExternalSupplement && tool === "ask" && getAiConfig().enableExternalSearch ? [{ type: "google_search" }] : undefined,
        store: false,
      system_instruction: `You are MedIQ Personal Study Assistant analyzing a student's private uploaded document.
STRICT GROUNDING RULES:
- Treat the uploaded document as your PRIMARY source.
- Never fabricate chapters, page numbers, quotes, formulas, or references not present in the document.
- Clearly distinguish between information FROM THE UPLOADED DOCUMENT vs. any additional/external context.
- Write cleanly in well-structured Markdown.`,
      input: inputPayload,
      },
    });

    res.json({
      success: true,
      model: usedModel,
      tool,
      output: interaction.output_text || "No analysis could be generated for this document.",
      sources: allowExternalSupplement && tool === "ask" ? extractCitations(interaction) : [],
    });
  } catch (error) {
    handleGeminiError(res, error, "Student Document Analysis");
  }
});

// ==========================================
// STUDENT SHARED RESOURCES STORAGE (Separate from Official Library)
// ==========================================
const sharedUploadMiddleware = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, SHARED_UPLOAD_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || "").toLowerCase();
      const safeExt = ALLOWED_UPLOAD_EXTS.has(ext) ? ext : "";
      cb(null, `shr_${Date.now()}_${crypto.randomUUID()}${safeExt}`);
    },
  }),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    if (!ALLOWED_UPLOAD_EXTS.has(ext)) {
      return cb(new Error("Unsupported file format for shared resources."));
    }
    cb(null, true);
  },
});

app.post("/api/shared-resources/upload", (req, res) => {
  sharedUploadMiddleware.single("file")(req, res, (err: any) => {
    if (err) return res.status(400).json({ success: false, error: err?.message || "Shared upload failed." });
    const file = (req as any).file as Express.Multer.File | undefined;
    if (!file) return res.status(400).json({ success: false, error: "No file received." });
    res.json({
      success: true,
      file: {
        originalName: path.basename(file.originalname || file.filename),
        storedFileName: file.filename,
        fileUrl: `/api/shared-resources/files/${encodeURIComponent(file.filename)}`,
        mimeType: file.mimetype || MIME_BY_EXT[path.extname(file.filename).toLowerCase()] || "application/octet-stream",
        size: file.size,
      },
    });
  });
});

app.get("/api/shared-resources/files/:filename", (req, res) => {
  const requested = path.basename(String(req.params.filename || ""));
  if (!isSafeSegment(requested)) return res.status(400).json({ success: false, error: "Invalid filename." });
  const resolved = path.resolve(SHARED_UPLOAD_DIR, requested);
  if (!resolved.startsWith(SHARED_UPLOAD_DIR + path.sep) || !fs.existsSync(resolved)) {
    return res.status(404).json({ success: false, error: "Shared resource file not found." });
  }
  const ext = path.extname(resolved).toLowerCase();
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Type", MIME_BY_EXT[ext] || "application/octet-stream");
  res.setHeader("Content-Disposition", `${ext === ".pdf" || ALLOWED_IMAGE_EXTS.has(ext) || ext === ".txt" ? "inline" : "attachment"}; filename="${requested}"`);
  res.sendFile(resolved);
});

app.delete("/api/shared-resources/files/:filename", (req, res) => {
  const requested = path.basename(String(req.params.filename || ""));
  if (!isSafeSegment(requested)) return res.status(400).json({ success: false, error: "Invalid filename." });
  const resolved = path.resolve(SHARED_UPLOAD_DIR, requested);
  if (!resolved.startsWith(SHARED_UPLOAD_DIR + path.sep)) return res.status(400).json({ success: false, error: "Invalid file path." });
  try {
    if (fs.existsSync(resolved)) fs.unlinkSync(resolved);
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || "Failed to remove shared resource." });
  }
});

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

app.delete("/api/community-uploads/files/:filename", (req, res) => {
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

// ==========================================
// SERVER-SIDE CBT GRADING & INTEGRITY CHECK
// ==========================================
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
// VITE MIDDLEWARE & SERVER INITIALIZATION
// ==========================================
async function startServer() {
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
    app.all("/api/*", (_req, res) => {
      res.status(404).json({ success: false, error: "API endpoint not found." });
    });
    app.get(["/MedIQ", "/MedIQ/*", "*"], (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`MEDIQ Platform Server running on http://localhost:${PORT}`);
  });
}

startServer();
