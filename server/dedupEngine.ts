import fs from "fs";
import path from "path";
import {
  AnalyzedImportItem,
  DEFAULT_DEDUP_THRESHOLDS,
  DedupAuditReport,
  DedupQuestionInput,
  DedupThresholds,
  DuplicateCategory,
  DuplicatePairFinding,
  analyzeImportBatch,
  auditQuestionBank,
  canonicalPairKey,
  extractQuestionFeatures,
} from "../shared/semanticDedup";
import { CACHE_TTL_MS, buildCacheKey, executeAiInteraction } from "./aiEngine";

export interface DedupAuditHistoryEntry {
  id: string;
  auditedAt: string;
  auditedBy: string;
  totalExamined: number;
  courseBankCount: number;
  englishBankCount: number;
  exactCount: number;
  nearCount: number;
  semanticCount: number;
  templateCount: number;
  needsReviewCount: number;
  legitimateVariationCount: number;
  aiVerifiedCount: number;
  clusterCount: number;
  durationMs: number;
}

export interface ServerDedupExclusion {
  pairKey: string;
  primaryId: string;
  secondaryId: string;
  reason: string;
  decision: "not_duplicate" | "kept_both" | "excluded";
  decidedBy: string;
  createdAt: string;
}

interface DedupStoreData {
  settings: DedupThresholds;
  exclusions: Record<string, ServerDedupExclusion>;
  auditHistory: DedupAuditHistoryEntry[];
  aiPairVerdicts: Record<
    string,
    {
      verdict: DuplicateCategory | null;
      explanation: string;
      checkedAt: string;
    }
  >;
}

const DATA_DIR = path.resolve(process.cwd(), "data");
const STORE_FILE = path.join(DATA_DIR, "dedup_store.json");
const MAX_PAIR_CACHE = 5000;
const MAX_AUDIT_HISTORY = 100;
const MAX_AI_CHECKS_PER_RUN = 8;

const inMemoryPairCache = new Map<string, DuplicatePairFinding | null>();
let storeCache: DedupStoreData | null = null;

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function defaultStore(): DedupStoreData {
  return {
    settings: { ...DEFAULT_DEDUP_THRESHOLDS },
    exclusions: {},
    auditHistory: [],
    aiPairVerdicts: {},
  };
}

function loadStore(): DedupStoreData {
  if (storeCache) return storeCache;
  ensureDataDir();
  try {
    if (!fs.existsSync(STORE_FILE)) {
      storeCache = defaultStore();
      return storeCache;
    }
    const raw = fs.readFileSync(STORE_FILE, "utf-8");
    const parsed = JSON.parse(raw);
    storeCache = {
      settings: {
        ...DEFAULT_DEDUP_THRESHOLDS,
        ...(parsed?.settings || {}),
      },
      exclusions: parsed?.exclusions && typeof parsed.exclusions === "object" ? parsed.exclusions : {},
      auditHistory: Array.isArray(parsed?.auditHistory) ? parsed.auditHistory.slice(0, MAX_AUDIT_HISTORY) : [],
      aiPairVerdicts:
        parsed?.aiPairVerdicts && typeof parsed.aiPairVerdicts === "object" ? parsed.aiPairVerdicts : {},
    };
    return storeCache;
  } catch {
    storeCache = defaultStore();
    return storeCache;
  }
}

function saveStore(data: DedupStoreData) {
  ensureDataDir();
  // Trim aiPairVerdicts if too large
  const verdictKeys = Object.keys(data.aiPairVerdicts);
  if (verdictKeys.length > MAX_PAIR_CACHE) {
    for (const k of verdictKeys.slice(0, verdictKeys.length - MAX_PAIR_CACHE)) {
      delete data.aiPairVerdicts[k];
    }
  }
  data.auditHistory = data.auditHistory.slice(0, MAX_AUDIT_HISTORY);
  storeCache = data;
  try {
    const tmp = `${STORE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf-8");
    fs.renameSync(tmp, STORE_FILE);
  } catch {
    // Non-fatal; in-memory state stays active
  }
}

export function getDedupSettings(): DedupThresholds {
  return { ...loadStore().settings };
}

export function saveDedupSettings(patch: Partial<DedupThresholds>): DedupThresholds {
  const store = loadStore();
  const clamp = (val: unknown, min: number, max: number, fallback: number): number => {
    const num = Number(val);
    if (!Number.isFinite(num)) return fallback;
    return Number(Math.min(max, Math.max(min, num)).toFixed(2));
  };

  store.settings = {
    nearMinScore: clamp(patch.nearMinScore, 0.55, 0.98, store.settings.nearMinScore),
    semanticMinScore: clamp(patch.semanticMinScore, 0.45, 0.95, store.settings.semanticMinScore),
    templateMinScore: clamp(patch.templateMinScore, 0.6, 0.99, store.settings.templateMinScore),
    reviewBandLow: clamp(patch.reviewBandLow, 0.35, 0.85, store.settings.reviewBandLow),
    aiVerifyBorderline:
      typeof patch.aiVerifyBorderline === "boolean"
        ? patch.aiVerifyBorderline
        : store.settings.aiVerifyBorderline,
    crossCourseCheck:
      typeof patch.crossCourseCheck === "boolean"
        ? patch.crossCourseCheck
        : store.settings.crossCourseCheck,
  };
  saveStore(store);
  inMemoryPairCache.clear();
  return { ...store.settings };
}

export function getDedupHistory(): DedupAuditHistoryEntry[] {
  return [...loadStore().auditHistory];
}

export function getDedupExclusions(): ServerDedupExclusion[] {
  return Object.values(loadStore().exclusions).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function upsertDedupExclusion(entry: Omit<ServerDedupExclusion, "pairKey" | "createdAt">): ServerDedupExclusion {
  const store = loadStore();
  const pairKey = canonicalPairKey(entry.primaryId, entry.secondaryId);
  const full: ServerDedupExclusion = {
    ...entry,
    pairKey,
    createdAt: new Date().toISOString(),
  };
  store.exclusions[pairKey] = full;
  saveStore(store);
  return full;
}

export function removeDedupExclusion(pairKey: string): boolean {
  const store = loadStore();
  if (!store.exclusions[pairKey]) return false;
  delete store.exclusions[pairKey];
  saveStore(store);
  return true;
}

async function verifyBorderlinePairWithFreeAi(
  qA: DedupQuestionInput,
  qB: DedupQuestionInput,
  actorKey: string
): Promise<{ verdict: DuplicateCategory | null; explanation: string } | null> {
  try {
    const fA = extractQuestionFeatures(qA);
    const fB = extractQuestionFeatures(qB);
    const verdictCacheKey = buildCacheKey("dedup_pair", {
      a: fA.fingerprintHash,
      b: fB.fingerprintHash,
      qa: qA.question.slice(0, 180),
      qb: qB.question.slice(0, 180),
    });

    const store = loadStore();
    const cachedVerdict = store.aiPairVerdicts[verdictCacheKey];
    if (cachedVerdict) {
      return {
        verdict: cachedVerdict.verdict,
        explanation: cachedVerdict.explanation,
      };
    }

    const prompt = `Compare these two academic examination questions and decide whether they test substantially the same knowledge/fact or are distinct legitimate variations.
Question 1 (${qA.courseCode || qA.subject || "General"}):
Stem: ${qA.question}
Options: A) ${qA.option_a || ""} | B) ${qA.option_b || ""} | C) ${qA.option_c || ""} | D) ${qA.option_d || ""}
Correct Answer: ${qA.correct_answer || ""}

Question 2 (${qB.courseCode || qB.subject || "General"}):
Stem: ${qB.question}
Options: A) ${qB.option_a || ""} | B) ${qB.option_b || ""} | C) ${qB.option_c || ""} | D) ${qB.option_d || ""}
Correct Answer: ${qB.correct_answer || ""}

Classify strictly as ONE of:
- "semantic": different wording, same underlying question/fact/concept
- "template": same template structure with different substituted numbers/entities
- "legitimate_variation": opposite condition (NOT/EXCEPT), distinct factual answer, or genuinely different concept
- "needs_review": ambiguous

Respond with valid JSON ONLY: {"verdict":"semantic|template|legitimate_variation|needs_review","explanation":"1 concise sentence"}`;

    const { interaction } = await executeAiInteraction({
      client: undefined,
      feature: "explain",
      actorKey,
      cacheKey: verdictCacheKey,
      cacheNamespace: "dedup_verify",
      cacheTtlMs: CACHE_TTL_MS.questions,
      params: {
        generation_config: { thinking_level: "low" },
        system_instruction:
          "You are an academic exam quality control specialist. Be conservative: never mark opposite polarity or distinct answers as semantic duplicates.",
        input: prompt,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              verdict: { type: "string" },
              explanation: { type: "string" },
            },
            required: ["verdict", "explanation"],
          },
        },
        store: false,
      },
    });

    const cleaned = String(interaction.output_text || "")
      .trim()
      .replace(/^```json\s*/i, "")
      .replace(/```$/, "")
      .trim();
    const parsed = JSON.parse(cleaned);
    const vRaw = String(parsed?.verdict || "").trim();
    const allowed: DuplicateCategory[] = ["semantic", "template", "legitimate_variation", "needs_review"];
    const verdict = allowed.includes(vRaw as DuplicateCategory) ? (vRaw as DuplicateCategory) : null;
    const explanation = String(parsed?.explanation || "").trim().slice(0, 240);

    if (verdict) {
      store.aiPairVerdicts[verdictCacheKey] = {
        verdict,
        explanation,
        checkedAt: new Date().toISOString(),
      };
      saveStore(store);
      return { verdict, explanation };
    }
    return null;
  } catch {
    return null;
  }
}

export async function runServerAudit(params: {
  questions: DedupQuestionInput[];
  thresholds?: Partial<DedupThresholds>;
  extraExcludedPairKeys?: string[];
  runAiCheck?: boolean;
  actorEmail?: string;
}): Promise<DedupAuditReport> {
  const store = loadStore();
  const thresholds: DedupThresholds = {
    ...store.settings,
    ...(params.thresholds || {}),
  };

  const excludedSet = new Set<string>([
    ...Object.keys(store.exclusions),
    ...(params.extraExcludedPairKeys || []),
  ]);

  if (inMemoryPairCache.size > MAX_PAIR_CACHE) {
    inMemoryPairCache.clear();
  }

  const report = auditQuestionBank(params.questions, {
    thresholds,
    excludedPairKeys: excludedSet,
    pairCache: inMemoryPairCache,
  });

  // Optional free-tier AI borderline verification (strictly capped and non-blocking)
  let aiVerifiedCount = 0;
  const shouldRunAi = Boolean(params.runAiCheck && thresholds.aiVerifyBorderline);
  if (shouldRunAi) {
    const borderlinePairs = report.pairs.filter((p) => p.needsAiVerification).slice(0, MAX_AI_CHECKS_PER_RUN);
    for (const pair of borderlinePairs) {
      const aiRes = await verifyBorderlinePairWithFreeAi(
        pair.primaryQuestion,
        pair.secondaryQuestion,
        `dedup:${params.actorEmail || "admin"}`
      );
      if (!aiRes) continue;
      aiVerifiedCount += 1;
      pair.aiVerified = true;
      pair.aiVerdict = aiRes.verdict;
      pair.aiExplanation = aiRes.explanation;
      if (aiRes.explanation) {
        pair.reasons.push(`Free AI Check: ${aiRes.explanation}`);
      }
      if (aiRes.verdict === "legitimate_variation" && pair.category === "needs_review") {
        pair.category = "legitimate_variation";
        pair.recommendedAction = "keep_both";
      } else if (aiRes.verdict === "semantic" && pair.category === "needs_review") {
        pair.category = "semantic";
        pair.recommendedAction = "manual_review";
      }
    }

    if (aiVerifiedCount > 0) {
      // Move AI-cleared legitimate variations out of duplicate pairs list
      const keptPairs: DuplicatePairFinding[] = [];
      let movedToLegit = 0;
      for (const p of report.pairs) {
        if (p.category === "legitimate_variation") {
          report.legitimateSamplePairs.unshift(p);
          movedToLegit += 1;
        } else {
          keptPairs.push(p);
        }
      }
      report.pairs = keptPairs;
      report.semanticCount = keptPairs.filter((p) => p.category === "semantic").length;
      report.templateCount = keptPairs.filter((p) => p.category === "template").length;
      report.needsReviewCount = keptPairs.filter((p) => p.category === "needs_review").length;
      report.legitimateVariationCount += movedToLegit;
      report.aiVerifiedCount = aiVerifiedCount;
    }
  }

  const historyEntry: DedupAuditHistoryEntry = {
    id: `audit_${Date.now()}`,
    auditedAt: report.auditedAt,
    auditedBy: params.actorEmail || "admin",
    totalExamined: report.totalExamined,
    courseBankCount: report.courseBankCount,
    englishBankCount: report.englishBankCount,
    exactCount: report.exactCount,
    nearCount: report.nearCount,
    semanticCount: report.semanticCount,
    templateCount: report.templateCount,
    needsReviewCount: report.needsReviewCount,
    legitimateVariationCount: report.legitimateVariationCount,
    aiVerifiedCount: report.aiVerifiedCount,
    clusterCount: report.clusterCount,
    durationMs: report.durationMs,
  };
  store.auditHistory.unshift(historyEntry);
  saveStore(store);

  return report;
}

export async function runServerImportAnalysis(params: {
  incomingItems: (DedupQuestionInput & { rowNumber: number })[];
  existingQuestions: DedupQuestionInput[];
  thresholds?: Partial<DedupThresholds>;
  extraExcludedPairKeys?: string[];
  runAiCheck?: boolean;
  actorEmail?: string;
}): Promise<{
  results: AnalyzedImportItem[];
  counts: {
    total: number;
    newCount: number;
    exactCount: number;
    nearCount: number;
    semanticCount: number;
    templateCount: number;
    needsReviewCount: number;
    legitimateVariationCount: number;
  };
}> {
  const store = loadStore();
  const thresholds: DedupThresholds = {
    ...store.settings,
    ...(params.thresholds || {}),
  };
  const excludedSet = new Set<string>([
    ...Object.keys(store.exclusions),
    ...(params.extraExcludedPairKeys || []),
  ]);

  const analysis = analyzeImportBatch(params.incomingItems, params.existingQuestions, {
    thresholds,
    excludedPairKeys: excludedSet,
  });

  if (params.runAiCheck && thresholds.aiVerifyBorderline) {
    const incomingMap = new Map(params.incomingItems.map((i) => [i.id, i]));
    const existingMap = new Map(params.existingQuestions.map((q) => [q.id, q]));
    const reviewRows = analysis.results
      .filter((r) => r.classification === "needs_review" && r.bestMatch)
      .slice(0, 6);

    for (const row of reviewRows) {
      const qInc = incomingMap.get(row.tempId);
      const qMatch =
        (row.bestMatch && existingMap.get(row.bestMatch.matchedId)) ||
        (row.bestMatch && incomingMap.get(row.bestMatch.matchedId));
      if (!qInc || !qMatch || !row.bestMatch) continue;
      const aiRes = await verifyBorderlinePairWithFreeAi(
        qInc,
        qMatch,
        `dedup_import:${params.actorEmail || "admin"}`
      );
      if (!aiRes) continue;
      row.bestMatch.reasons.push(`Free AI Check: ${aiRes.explanation}`);
      if (aiRes.verdict === "legitimate_variation") {
        row.classification = "legitimate_variation";
        row.shouldBlockByDefault = false;
        row.bestMatch.category = "legitimate_variation";
      } else if (aiRes.verdict === "semantic") {
        row.classification = "semantic";
        row.shouldBlockByDefault = true;
        row.bestMatch.category = "semantic";
      }
    }

    analysis.counts = {
      total: analysis.results.length,
      newCount: analysis.results.filter((r) => r.classification === "new").length,
      exactCount: analysis.results.filter((r) => r.classification === "exact").length,
      nearCount: analysis.results.filter((r) => r.classification === "near").length,
      semanticCount: analysis.results.filter((r) => r.classification === "semantic").length,
      templateCount: analysis.results.filter((r) => r.classification === "template").length,
      needsReviewCount: analysis.results.filter((r) => r.classification === "needs_review").length,
      legitimateVariationCount: analysis.results.filter((r) => r.classification === "legitimate_variation").length,
    };
  }

  return analysis;
}

/**
 * Filters AI-generated questions against existing bank stems and within the newly generated batch
 * using full semantic/near/exact deduplication (allowing legitimate variations).
 */
export function filterGeneratedQuestionsSemantically<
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
    explanation?: string;
    learningObjective?: string;
    chapter?: string;
    sectionRef?: string;
  }
>(items: T[], existingStems: string[] = []): T[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const existingInputs: DedupQuestionInput[] = existingStems
    .filter((s) => typeof s === "string" && s.trim().length >= 8)
    .map((s, idx) => ({
      id: `existing_${idx}`,
      question: s.trim(),
    }));

  const incomingInputs: (DedupQuestionInput & { rowNumber: number })[] = [];
  const itemByTempId = new Map<string, T>();

  items.forEach((item, idx) => {
    const stem = String(item?.question || "").trim();
    if (stem.length < 8) return;
    const tempId = item.id ? String(item.id) : `gen_${idx}`;
    itemByTempId.set(tempId, item);
    incomingInputs.push({
      id: tempId,
      rowNumber: idx + 1,
      question: stem,
      option_a: item.option_a,
      option_b: item.option_b,
      option_c: item.option_c,
      option_d: item.option_d,
      correct_answer: item.correct_answer,
      subject: item.subject,
      topic: item.topic,
      courseCode: item.courseCode,
      explanation: item.explanation,
      learningObjective: item.learningObjective,
      chapter: item.chapter,
      sectionRef: item.sectionRef,
    });
  });

  const { results } = analyzeImportBatch(incomingInputs, existingInputs, {
    thresholds: getDedupSettings(),
  });

  const accepted: T[] = [];
  for (const r of results) {
    if (r.classification === "new" || r.classification === "legitimate_variation") {
      const original = itemByTempId.get(r.tempId);
      if (original) accepted.push(original);
    }
  }
  return accepted;
}
