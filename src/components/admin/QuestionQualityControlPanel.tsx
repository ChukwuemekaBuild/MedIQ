import React, { useEffect, useMemo, useState } from "react";
import {
  AcademicCourse,
  DedupExclusionRecord,
  DedupReviewDecision,
  DedupReviewRecord,
  EnglishQuestion,
  Question,
  QuestionBackupSnapshot,
} from "../../types";
import { MOCK_QUESTIONS } from "../../data/mockData";
import { useFirebase } from "../../contexts/FirebaseContext";
import {
  deleteDedupExclusion,
  fetchDedupExclusions,
  fetchDedupReviews,
  fetchDedupSettingsDoc,
  fetchQuestionBackups,
  logAdminAction,
  makeDocId,
  restoreQuestionBackup,
  saveBankQuestion,
  saveDedupExclusion,
  saveDedupReview,
  saveDedupSettingsDoc,
  saveEnglishQuestion,
  saveQuestionBackup,
} from "../../services/firestoreService";
import { exportDuplicateAuditReport } from "../../utils/questionImport";
import {
  DEFAULT_DEDUP_THRESHOLDS,
  DedupAuditReport,
  DedupQuestionInput,
  DedupThresholds,
  DuplicateCategory,
  DuplicateCluster,
  DuplicatePairFinding,
  auditQuestionBank,
  canonicalPairKey,
} from "../../../shared/semanticDedup";
import {
  AlertTriangle,
  Archive,
  ArrowLeftRight,
  CheckCircle2,
  CopyCheck,
  Download,
  Eye,
  GitMerge,
  History,
  Layers,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from "lucide-react";

interface QuestionQualityControlPanelProps {
  questions: Question[];
  englishQuestions: EnglishQuestion[];
  courses: AcademicCourse[];
  adminUid: string;
  adminEmail?: string;
  onQuestionsChange: React.Dispatch<React.SetStateAction<Question[]>>;
  onEnglishQuestionsChange: React.Dispatch<React.SetStateAction<EnglishQuestion[]>>;
  onSyncGlobal?: () => void;
  onFlash: (type: "ok" | "err", text: string) => void;
}

type QcSubTab = "queue" | "clusters" | "protected" | "backups" | "exclusions" | "settings";

const CATEGORY_META: Record<DuplicateCategory, { label: string; badgeCls: string }> = {
  exact: {
    label: "Exact Duplicate",
    badgeCls: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300 border-rose-200 dark:border-rose-800",
  },
  near: {
    label: "Near Duplicate",
    badgeCls: "bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300 border-orange-200 dark:border-orange-800",
  },
  semantic: {
    label: "Semantic Duplicate",
    badgeCls: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border-amber-200 dark:border-amber-800",
  },
  template: {
    label: "Template Clone",
    badgeCls: "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300 border-violet-200 dark:border-violet-800",
  },
  needs_review: {
    label: "Requires Review",
    badgeCls: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300 border-sky-200 dark:border-sky-800",
  },
  legitimate_variation: {
    label: "Protected Variation",
    badgeCls: "bg-teal-100 text-teal-700 dark:bg-teal-950 dark:text-teal-300 border-teal-200 dark:border-teal-800",
  },
};

function resolveOptionText(q: DedupQuestionInput, letter?: string): string {
  const ans = String(letter || "").trim().toUpperCase();
  if (ans === "A") return q.option_a || "A";
  if (ans === "B") return q.option_b || "B";
  if (ans === "C") return q.option_c || "C";
  if (ans === "D") return q.option_d || "D";
  return letter || "—";
}

function toDedupInputFromCourse(q: Question): DedupQuestionInput {
  return {
    id: q.id,
    question: q.question,
    questionType: q.questionType,
    option_a: q.option_a,
    option_b: q.option_b,
    option_c: q.option_c,
    option_d: q.option_d,
    correct_answer: q.correct_answer,
    subject: q.subject,
    topic: q.topic,
    courseId: q.courseId,
    courseCode: q.courseCode,
    courseTitle: q.courseTitle,
    difficulty: q.difficulty,
    explanation: q.explanation,
    reasoning: q.reasoning,
    learningObjective: q.learningObjective,
    chapter: q.chapter,
    sectionRef: q.sectionRef,
    diagramUrl: q.diagramUrl,
    sourceClassification: q.sourceClassification,
    reviewStatus: q.reviewStatus,
    examCategory: q.examCategory,
    academicLevel: q.academicLevel,
    examYear: q.examYear,
    source: q.source,
    dedupClusterId: q.dedupClusterId,
    dedupStatus: q.dedupStatus,
    duplicateOfId: q.duplicateOfId,
    createdAt: q.createdAt,
    bankScope: "course",
  };
}

function toDedupInputFromEnglish(q: EnglishQuestion): DedupQuestionInput {
  return {
    id: q.id,
    question: q.question,
    passage: q.passage,
    questionType: q.questionType,
    option_a: q.option_a,
    option_b: q.option_b,
    option_c: q.option_c,
    option_d: q.option_d,
    correct_answer: q.correct_answer,
    subject: "Use of English",
    topic: q.topic,
    difficulty: q.difficulty,
    explanation: q.explanation,
    diagramUrl: q.diagramUrl,
    sourceClassification: q.sourceClassification,
    reviewStatus: q.reviewStatus,
    examCategory: q.examCategory,
    academicLevel: q.academicLevel,
    dedupClusterId: q.dedupClusterId,
    dedupStatus: q.dedupStatus,
    duplicateOfId: q.duplicateOfId,
    createdAt: q.createdAt,
    bankScope: "english",
  };
}

function toServerAuditPayloadItem(q: DedupQuestionInput) {
  return {
    id: q.id.slice(0, 160),
    question: q.question.slice(0, 4000),
    passage: q.passage ? q.passage.slice(0, 12000) : undefined,
    questionType: q.questionType ? q.questionType.slice(0, 40) : undefined,
    option_a: q.option_a ? q.option_a.slice(0, 1000) : undefined,
    option_b: q.option_b ? q.option_b.slice(0, 1000) : undefined,
    option_c: q.option_c ? q.option_c.slice(0, 1000) : undefined,
    option_d: q.option_d ? q.option_d.slice(0, 1000) : undefined,
    correct_answer: q.correct_answer ? q.correct_answer.slice(0, 400) : undefined,
    subject: q.subject ? q.subject.slice(0, 160) : undefined,
    topic: q.topic ? q.topic.slice(0, 200) : undefined,
    courseId: q.courseId ? q.courseId.slice(0, 160) : undefined,
    courseCode: q.courseCode ? q.courseCode.slice(0, 60) : undefined,
    courseTitle: q.courseTitle ? q.courseTitle.slice(0, 250) : undefined,
    difficulty: q.difficulty ? q.difficulty.slice(0, 60) : undefined,
    explanation: q.explanation ? q.explanation.slice(0, 4000) : undefined,
    reasoning: q.reasoning ? q.reasoning.slice(0, 3000) : undefined,
    learningObjective: q.learningObjective ? q.learningObjective.slice(0, 500) : undefined,
    chapter: q.chapter ? q.chapter.slice(0, 200) : undefined,
    sectionRef: q.sectionRef ? q.sectionRef.slice(0, 200) : undefined,
    diagramUrl: q.diagramUrl ? q.diagramUrl.slice(0, 600) : undefined,
    sourceClassification: q.sourceClassification ? q.sourceClassification.slice(0, 80) : undefined,
    reviewStatus: q.reviewStatus ? q.reviewStatus.slice(0, 40) : undefined,
    examCategory: q.examCategory ? q.examCategory.slice(0, 100) : undefined,
    academicLevel: q.academicLevel ? q.academicLevel.slice(0, 100) : undefined,
    examYear: typeof q.examYear === "number" ? q.examYear : undefined,
    dedupClusterId: q.dedupClusterId ? q.dedupClusterId.slice(0, 120) : undefined,
    dedupStatus: q.dedupStatus ? q.dedupStatus.slice(0, 60) : undefined,
    duplicateOfId: q.duplicateOfId ? q.duplicateOfId.slice(0, 160) : undefined,
    createdAt: q.createdAt ? q.createdAt.slice(0, 80) : undefined,
    bankScope: q.bankScope,
  };
}

export const QuestionQualityControlPanel: React.FC<QuestionQualityControlPanelProps> = ({
  questions,
  englishQuestions,
  courses,
  adminUid,
  adminEmail,
  onQuestionsChange,
  onEnglishQuestionsChange,
  onSyncGlobal,
  onFlash,
}) => {
  const { firebaseUser } = useFirebase();
  const [subTab, setSubTab] = useState<QcSubTab>("queue");

  // Governance stores
  const [thresholds, setThresholds] = useState<DedupThresholds>({ ...DEFAULT_DEDUP_THRESHOLDS });
  const [exclusions, setExclusions] = useState<DedupExclusionRecord[]>([]);
  const [reviews, setReviews] = useState<DedupReviewRecord[]>([]);
  const [backups, setBackups] = useState<QuestionBackupSnapshot[]>([]);
  const [serverHistory, setServerHistory] = useState<any[]>([]);
  const [loadingGovernance, setLoadingGovernance] = useState(false);

  // Audit execution & results
  const [auditReport, setAuditReport] = useState<DedupAuditReport | null>(null);
  const [auditing, setAuditing] = useState(false);
  const [runAiBorderline, setRunAiBorderline] = useState(true);
  const [dismissedPairs, setDismissedPairs] = useState<Set<string>>(new Set());
  const [busyPairKey, setBusyPairKey] = useState<string | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  // Filters & pagination
  const [catFilter, setCatFilter] = useState<DuplicateCategory | "all">("all");
  const [scopeFilter, setScopeFilter] = useState<"all" | "course" | "english">("all");
  const [courseFilter, setCourseFilter] = useState<string>("All");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 15;
  const [batchArchivingClusterId, setBatchArchivingClusterId] = useState<string | null>(null);

  // Side-by-side comparison modal & retained/merge target choice
  const [inspectPair, setInspectPair] = useState<DuplicatePairFinding | null>(null);
  const [preferredSide, setPreferredSide] = useState<"primary" | "secondary">("primary");
  const [actionNotes, setActionNotes] = useState("");

  // Active (non-archived) pools combined for audit
  const activeCourseQuestions = useMemo(
    () => questions.filter((q) => q.reviewStatus !== "archived" && q.dedupStatus !== "archived_duplicate"),
    [questions]
  );
  const activeEnglishQuestions = useMemo(
    () =>
      englishQuestions.filter(
        (q) => q.reviewStatus !== "archived" && q.dedupStatus !== "archived_duplicate"
      ),
    [englishQuestions]
  );
  const archivedCount = useMemo(
    () =>
      questions.filter((q) => q.reviewStatus === "archived" || q.dedupStatus === "archived_duplicate")
        .length +
      englishQuestions.filter(
        (q) => q.reviewStatus === "archived" || q.dedupStatus === "archived_duplicate"
      ).length,
    [questions, englishQuestions]
  );

  const combinedActiveInputs = useMemo<DedupQuestionInput[]>(
    () => [
      ...activeCourseQuestions.map(toDedupInputFromCourse),
      ...activeEnglishQuestions.map(toDedupInputFromEnglish),
    ],
    [activeCourseQuestions, activeEnglishQuestions]
  );

  const excludedPairSet = useMemo(() => {
    const s = new Set<string>(dismissedPairs);
    for (const ex of exclusions) {
      if (ex.pairKey) s.add(ex.pairKey);
      else if (ex.primaryId && ex.secondaryId) s.add(canonicalPairKey(ex.primaryId, ex.secondaryId));
    }
    return s;
  }, [exclusions, dismissedPairs]);

  // Initial governance load
  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoadingGovernance(true);
      try {
        const [dbExcl, dbRev, dbBackups, dbSettings] = await Promise.all([
          fetchDedupExclusions(500),
          fetchDedupReviews(250),
          fetchQuestionBackups(200),
          fetchDedupSettingsDoc(),
        ]);
        if (!active) return;
        setExclusions(dbExcl);
        setReviews(dbRev);
        setBackups(dbBackups);
        if (dbSettings) {
          setThresholds({
            nearMinScore: dbSettings.nearMinScore,
            semanticMinScore: dbSettings.semanticMinScore,
            templateMinScore: dbSettings.templateMinScore,
            reviewBandLow: dbSettings.reviewBandLow,
            aiVerifyBorderline: dbSettings.aiVerifyBorderline,
            crossCourseCheck: dbSettings.crossCourseCheck,
          });
        }
        if (firebaseUser) {
          const token = await firebaseUser.getIdToken().catch(() => null);
          if (token) {
            const [sRes, hRes] = await Promise.all([
              fetch("/api/dedup/settings", { headers: { Authorization: `Bearer ${token}` } }).catch(() => null),
              fetch("/api/dedup/history", { headers: { Authorization: `Bearer ${token}` } }).catch(() => null),
            ]);
            if (sRes && sRes.ok) {
              const sJson = await sRes.json().catch(() => null);
              if (sJson?.settings && !dbSettings) setThresholds(sJson.settings);
            }
            if (hRes && hRes.ok) {
              const hJson = await hRes.json().catch(() => null);
              if (Array.isArray(hJson?.history)) setServerHistory(hJson.history);
            }
          }
        }
      } finally {
        if (active) setLoadingGovernance(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [firebaseUser]);

  // Run fast local baseline audit on active pool when questions or exclusions load initially
  useEffect(() => {
    if (combinedActiveInputs.length === 0) {
      setAuditReport(null);
      return;
    }
    const report = auditQuestionBank(combinedActiveInputs, {
      thresholds,
      excludedPairKeys: excludedPairSet,
    });
    setAuditReport(report);
  }, [combinedActiveInputs, excludedPairSet]);

  const handleRunAudit = async (withAi = runAiBorderline) => {
    if (combinedActiveInputs.length === 0) {
      onFlash("err", "No active questions available to audit.");
      return;
    }
    setAuditing(true);
    setPage(1);
    try {
      const authToken = firebaseUser ? await firebaseUser.getIdToken().catch(() => null) : null;
      if (authToken && combinedActiveInputs.length <= 5000) {
        const resp = await fetch("/api/dedup/audit", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            questions: combinedActiveInputs.map(toServerAuditPayloadItem),
            thresholds,
            extraExcludedPairKeys: Array.from(excludedPairSet).slice(0, 2000),
            runAiCheck: Boolean(withAi && thresholds.aiVerifyBorderline),
          }),
        });
        const json = await resp.json().catch(() => null);
        if (resp.ok && json?.success && json.report) {
          setAuditReport(json.report);
          const hRes = await fetch("/api/dedup/history", {
            headers: { Authorization: `Bearer ${authToken}` },
          }).catch(() => null);
          if (hRes?.ok) {
            const hJson = await hRes.json().catch(() => null);
            if (Array.isArray(hJson?.history)) setServerHistory(hJson.history);
          }
          onFlash(
            "ok",
            `Semantic audit complete: examined ${json.report.totalExamined} active questions in ${json.report.durationMs}ms (${json.report.pairs.length} candidate pairs, ${json.report.aiVerifiedCount} AI-verified).`
          );
          return;
        }
      }
      // Fallback to local isomorphic engine
      const localReport = auditQuestionBank(combinedActiveInputs, {
        thresholds,
        excludedPairKeys: excludedPairSet,
      });
      setAuditReport(localReport);
      onFlash(
        "ok",
        `Semantic audit complete: examined ${localReport.totalExamined} active questions (${localReport.pairs.length} candidate pairs).`
      );
    } catch (err: any) {
      onFlash("err", err?.message || "Semantic audit failed.");
    } finally {
      setAuditing(false);
    }
  };

  const courseFilterOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of courses) {
      if (c.code) map.set(c.code.toUpperCase(), `${c.code.toUpperCase()} — ${c.title}`);
    }
    for (const q of activeCourseQuestions) {
      const code = (q.courseCode || "").trim().toUpperCase();
      if (code && !map.has(code)) {
        map.set(code, q.subject ? `${code} — ${q.subject}` : code);
      }
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [courses, activeCourseQuestions]);

  const matchesCourseFilter = (q?: DedupQuestionInput) => {
    if (courseFilter === "All" || !q) return true;
    const cf = courseFilter.toUpperCase();
    return (
      (q.courseCode || "").toUpperCase() === cf ||
      (q.courseId || "").toUpperCase() === cf ||
      (q.subject || "").toUpperCase() === cf
    );
  };

  // Filtered queue items
  const activePairs = useMemo(() => {
    if (!auditReport) return [];
    const s = search.trim().toLowerCase();
    return auditReport.pairs.filter((p) => {
      if (excludedPairSet.has(p.pairKey)) return false;
      if (catFilter !== "all" && p.category !== catFilter) return false;
      if (
        scopeFilter !== "all" &&
        p.primaryQuestion.bankScope !== scopeFilter &&
        p.secondaryQuestion.bankScope !== scopeFilter
      ) {
        return false;
      }
      if (
        courseFilter !== "All" &&
        !matchesCourseFilter(p.primaryQuestion) &&
        !matchesCourseFilter(p.secondaryQuestion)
      ) {
        return false;
      }
      if (!s) return true;
      return (
        p.primaryQuestion.question.toLowerCase().includes(s) ||
        p.secondaryQuestion.question.toLowerCase().includes(s) ||
        (p.primaryQuestion.courseCode || "").toLowerCase().includes(s) ||
        (p.secondaryQuestion.courseCode || "").toLowerCase().includes(s) ||
        (p.primaryQuestion.topic || "").toLowerCase().includes(s) ||
        (p.secondaryQuestion.topic || "").toLowerCase().includes(s)
      );
    });
  }, [auditReport, excludedPairSet, catFilter, scopeFilter, courseFilter, search]);

  const totalPages = Math.max(1, Math.ceil(activePairs.length / pageSize));
  const pagedPairs = activePairs.slice((page - 1) * pageSize, page * pageSize);

  const findFullRecord = (id: string, scope?: "course" | "english"): {
    scope: "course" | "english";
    record: Question | EnglishQuestion | null;
  } => {
    if (scope === "english") {
      const e = englishQuestions.find((x) => x.id === id) || null;
      return { scope: "english", record: e };
    }
    const c = questions.find((x) => x.id === id);
    if (c) return { scope: "course", record: c };
    const e = englishQuestions.find((x) => x.id === id) || null;
    return { scope: "english", record: e };
  };

  const persistQuestionRecord = async (scope: "course" | "english", record: Question | EnglishQuestion) => {
    if (scope === "english") {
      const eng = record as EnglishQuestion;
      await saveEnglishQuestion(eng, adminUid);
      onEnglishQuestionsChange((prev) => prev.map((x) => (x.id === eng.id ? eng : x)));
    } else {
      const q = record as Question;
      await saveBankQuestion(q, adminUid);
      onQuestionsChange((prev) => prev.map((x) => (x.id === q.id ? q : x)));
    }
  };

  const createSnapshot = async (
    scope: "course" | "english",
    record: Question | EnglishQuestion,
    action: DedupReviewDecision,
    pairKey: string
  ) => {
    const snap: QuestionBackupSnapshot = {
      id: makeDocId("qbak"),
      bankScope: scope,
      questionId: record.id,
      action,
      relatedPairKey: pairKey,
      previousData: JSON.parse(JSON.stringify(record)),
      createdBy: adminUid,
      createdByEmail: adminEmail,
      createdAt: new Date().toISOString(),
    };
    await saveQuestionBackup(snap);
    setBackups((prev) => [snap, ...prev]);
  };

  const persistExclusionEverywhere = async (
    pair: DuplicatePairFinding,
    decision: "not_duplicate" | "kept_both" | "excluded",
    reason: string
  ) => {
    const rec: DedupExclusionRecord = {
      id: pair.pairKey.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 120),
      pairKey: pair.pairKey,
      primaryId: pair.primaryId,
      secondaryId: pair.secondaryId,
      decision,
      reason,
      primaryPreview: pair.primaryQuestion.question.slice(0, 220),
      secondaryPreview: pair.secondaryQuestion.question.slice(0, 220),
      createdBy: adminUid,
      createdByEmail: adminEmail,
      createdAt: new Date().toISOString(),
    };
    await saveDedupExclusion(rec);
    setExclusions((prev) => [rec, ...prev.filter((x) => x.pairKey !== pair.pairKey)]);

    if (firebaseUser) {
      const token = await firebaseUser.getIdToken().catch(() => null);
      if (token) {
        await fetch("/api/dedup/exclusions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            primaryId: pair.primaryId,
            secondaryId: pair.secondaryId,
            decision,
            reason,
          }),
        }).catch(() => {});
      }
    }
  };

  const executeDecision = async (
    pair: DuplicatePairFinding,
    decision: DedupReviewDecision,
    sideChoice: "primary" | "secondary" = "primary",
    notes?: string
  ) => {
    setBusyPairKey(pair.pairKey);
    const now = new Date().toISOString();
    const clusterId =
      auditReport?.clusterByQuestionId[pair.primaryId] ||
      auditReport?.clusterByQuestionId[pair.secondaryId] ||
      `clu_${pair.primaryId.slice(0, 16)}`;

    try {
      const leftFound = findFullRecord(pair.primaryId, pair.primaryQuestion.bankScope);
      const rightFound = findFullRecord(pair.secondaryId, pair.secondaryQuestion.bankScope);

      const keepFound = sideChoice === "secondary" ? rightFound : leftFound;
      const dropFound = sideChoice === "secondary" ? leftFound : rightFound;

      let retainedId: string | undefined;
      let archivedId: string | undefined;

      if (decision === "confirmed_duplicate" || decision === "retained_preferred") {
        if (!dropFound.record || !keepFound.record) {
          throw new Error("Could not locate full question record in active bank.");
        }
        await createSnapshot(dropFound.scope, dropFound.record, decision, pair.pairKey);

        const archivedRec = {
          ...dropFound.record,
          reviewStatus: "archived" as const,
          dedupStatus: "archived_duplicate" as const,
          duplicateOfId: keepFound.record.id,
          dedupClusterId: clusterId,
          updatedAt: now,
        };
        await persistQuestionRecord(dropFound.scope, archivedRec);

        const retainedRec = {
          ...keepFound.record,
          dedupClusterId: clusterId,
          dedupStatus: keepFound.record.dedupStatus || ("unique" as const),
          updatedAt: now,
        };
        await persistQuestionRecord(keepFound.scope, retainedRec);

        retainedId = keepFound.record.id;
        archivedId = dropFound.record.id;
      } else if (decision === "merged_metadata") {
        if (!keepFound.record || !dropFound.record) {
          throw new Error("Both questions are required to merge metadata safely.");
        }
        // Snapshot BOTH before modifying either
        await createSnapshot(keepFound.scope, keepFound.record, "merged_metadata", pair.pairKey);
        await createSnapshot(dropFound.scope, dropFound.record, "merged_metadata", pair.pairKey);

        const target: any = { ...keepFound.record };
        const src: any = dropFound.record;

        if ((!target.explanation || target.explanation.trim().length < 8) && src.explanation) {
          target.explanation = src.explanation;
        }
        if (!target.reasoning && src.reasoning) target.reasoning = src.reasoning;
        if (!target.diagramUrl && src.diagramUrl) target.diagramUrl = src.diagramUrl;
        if (!target.chapter && src.chapter) target.chapter = src.chapter;
        if (!target.sectionRef && src.sectionRef) target.sectionRef = src.sectionRef;
        if (!target.pageRef && src.pageRef) target.pageRef = src.pageRef;
        if (!target.source?.reference && src.source?.reference && target.source) {
          target.source = { ...target.source, reference: src.source.reference };
        }
        const mergedIds = Array.isArray(target.mergedFromIds) ? [...target.mergedFromIds] : [];
        if (!mergedIds.includes(src.id)) mergedIds.push(src.id);
        target.mergedFromIds = mergedIds;
        target.dedupStatus = "merged_target";
        target.dedupClusterId = clusterId;
        target.updatedAt = now;

        await persistQuestionRecord(keepFound.scope, target);

        const archivedSrc = {
          ...dropFound.record,
          reviewStatus: "archived" as const,
          dedupStatus: "archived_duplicate" as const,
          duplicateOfId: target.id,
          dedupClusterId: clusterId,
          updatedAt: now,
        };
        await persistQuestionRecord(dropFound.scope, archivedSrc);

        retainedId = target.id;
        archivedId = src.id;
      } else if (decision === "kept_both") {
        if (leftFound.record) {
          await persistQuestionRecord(leftFound.scope, {
            ...leftFound.record,
            dedupStatus: "kept_both",
            updatedAt: now,
          });
        }
        if (rightFound.record) {
          await persistQuestionRecord(rightFound.scope, {
            ...rightFound.record,
            dedupStatus: "kept_both",
            updatedAt: now,
          });
        }
        await persistExclusionEverywhere(
          pair,
          "kept_both",
          notes?.trim() || `Kept both (${pair.category}, ${pair.confidence}% similarity).`
        );
      } else if (decision === "not_duplicate" || decision === "excluded") {
        await persistExclusionEverywhere(
          pair,
          decision === "excluded" ? "excluded" : "not_duplicate",
          notes?.trim() ||
            (decision === "excluded"
              ? "Excluded from future duplicate checks by administrator."
              : "Marked not a duplicate by administrator.")
        );
      }

      const reviewRec: DedupReviewRecord = {
        id: makeDocId("drev"),
        pairKey: pair.pairKey,
        primaryId: pair.primaryId,
        secondaryId: pair.secondaryId,
        category: pair.category,
        confidence: pair.confidence,
        decision,
        retainedId,
        archivedId,
        notes: notes?.trim() || undefined,
        actorId: adminUid,
        actorEmail: adminEmail,
        createdAt: now,
      };
      await saveDedupReview(reviewRec);
      setReviews((prev) => [reviewRec, ...prev]);

      await logAdminAction(
        adminUid,
        adminEmail,
        `DEDUP_${decision.toUpperCase()}`,
        pair.pairKey,
        pair.secondaryQuestion.question.slice(0, 160),
        retainedId ? `Retained ${retainedId}, archived ${archivedId}` : decision
      );

      setDismissedPairs((prev) => {
        const next = new Set(prev);
        next.add(pair.pairKey);
        return next;
      });
      if (inspectPair?.pairKey === pair.pairKey) {
        setInspectPair(null);
      }
      setActionNotes("");
      onSyncGlobal?.();
      onFlash(
        "ok",
        decision === "confirmed_duplicate" || decision === "retained_preferred"
          ? `Backup created and duplicate archived safely (${archivedId}).`
          : decision === "merged_metadata"
          ? `Metadata merged into ${retainedId} and duplicate archived with rollback snapshot.`
          : decision === "kept_both"
          ? "Both questions kept and pair excluded from future checks."
          : "Pair marked distinct and excluded from future duplicate checks."
      );
    } catch (err: any) {
      onFlash("err", err?.message || "Failed to execute deduplication action.");
    } finally {
      setBusyPairKey(null);
    }
  };

  const handleRestoreSnapshot = async (snap: QuestionBackupSnapshot) => {
    setRestoringId(snap.id);
    try {
      await restoreQuestionBackup(snap, adminUid, adminEmail);
      const now = new Date().toISOString();
      const restoredObj = { ...snap.previousData, id: snap.questionId, updatedAt: now };
      if (snap.bankScope === "english") {
        onEnglishQuestionsChange((prev) =>
          prev.some((x) => x.id === snap.questionId)
            ? prev.map((x) => (x.id === snap.questionId ? (restoredObj as EnglishQuestion) : x))
            : [restoredObj as EnglishQuestion, ...prev]
        );
      } else {
        onQuestionsChange((prev) =>
          prev.some((x) => x.id === snap.questionId)
            ? prev.map((x) => (x.id === snap.questionId ? (restoredObj as Question) : x))
            : [restoredObj as Question, ...prev]
        );
      }
      setBackups((prev) => prev.map((b) => (b.id === snap.id ? { ...b, restoredAt: now } : b)));
      onSyncGlobal?.();
      onFlash("ok", `Restored question ${snap.questionId} to its pre-action state.`);
    } catch (err: any) {
      onFlash("err", err?.message || "Failed to restore question backup.");
    } finally {
      setRestoringId(null);
    }
  };

  const handleRemoveExclusion = async (ex: DedupExclusionRecord) => {
    try {
      await deleteDedupExclusion(ex.id);
      if (firebaseUser) {
        const token = await firebaseUser.getIdToken().catch(() => null);
        if (token) {
          await fetch(`/api/dedup/exclusions/${encodeURIComponent(ex.pairKey)}`, {
            method: "DELETE",
            headers: { Authorization: `Bearer ${token}` },
          }).catch(() => {});
        }
      }
      setExclusions((prev) => prev.filter((x) => x.id !== ex.id));
      setDismissedPairs((prev) => {
        const next = new Set(prev);
        next.delete(ex.pairKey);
        return next;
      });
      await logAdminAction(adminUid, adminEmail, "DEDUP_REMOVE_EXCLUSION", ex.pairKey);
      onFlash("ok", "Exclusion removed. Pair will be re-evaluated in future audits.");
    } catch (err: any) {
      onFlash("err", err?.message || "Failed to remove exclusion.");
    }
  };

  const handleSaveThresholds = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    const now = new Date().toISOString();
    try {
      await saveDedupSettingsDoc({
        id: "global",
        ...thresholds,
        updatedBy: adminEmail || adminUid,
        updatedAt: now,
      });
      if (firebaseUser) {
        const token = await firebaseUser.getIdToken().catch(() => null);
        if (token) {
          await fetch("/api/dedup/settings", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify(thresholds),
          }).catch(() => {});
        }
      }
      await logAdminAction(adminUid, adminEmail, "UPDATE_DEDUP_SETTINGS", JSON.stringify(thresholds));
      onFlash("ok", "Semantic deduplication thresholds saved.");
      await handleRunAudit(false);
    } catch (err: any) {
      onFlash("err", err?.message || "Failed to save thresholds.");
    } finally {
      setSavingSettings(false);
    }
  };

  const handleExportReport = (format: "csv" | "json") => {
    if (!auditReport) return;
    const rows = activePairs.map((p) => ({
      PairKey: p.pairKey,
      Category: p.category,
      ConfidencePercent: p.confidence,
      RecommendedAction: p.recommendedAction,
      PrimaryID: p.primaryId,
      PrimaryScope: p.primaryQuestion.bankScope || "course",
      PrimaryCourseOrSubject: p.primaryQuestion.courseCode || p.primaryQuestion.subject || "",
      PrimaryTopic: p.primaryQuestion.topic || "",
      PrimaryQuestion: p.primaryQuestion.question,
      PrimaryAnswer: resolveOptionText(p.primaryQuestion, p.primaryQuestion.correct_answer),
      SecondaryID: p.secondaryId,
      SecondaryScope: p.secondaryQuestion.bankScope || "course",
      SecondaryCourseOrSubject: p.secondaryQuestion.courseCode || p.secondaryQuestion.subject || "",
      SecondaryTopic: p.secondaryQuestion.topic || "",
      SecondaryQuestion: p.secondaryQuestion.question,
      SecondaryAnswer: resolveOptionText(p.secondaryQuestion, p.secondaryQuestion.correct_answer),
      LexicalJaccard: p.metrics.lexicalJaccard,
      SemanticConcept: p.metrics.semanticConceptScore,
      TemplateSimilarity: p.metrics.templateSimilarity,
      Reasons: p.reasons.join(" | "),
      AiVerdict: p.aiVerdict || "",
      AiExplanation: p.aiExplanation || "",
    }));
    exportDuplicateAuditReport(
      format,
      rows,
      `MedIQ_Quality_Control_Audit_${new Date().toISOString().slice(0, 10)}`
    );
  };

  const questionById = useMemo(() => {
    const map = new Map<string, DedupQuestionInput>();
    for (const q of combinedActiveInputs) map.set(q.id, q);
    return map;
  }, [combinedActiveInputs]);

  const filteredClusters = useMemo(() => {
    if (!auditReport) return [];
    const s = search.trim().toLowerCase();
    return auditReport.clusters.filter((clu) => {
      const members = clu.memberIds.map((mid) => questionById.get(mid)).filter(Boolean) as DedupQuestionInput[];
      if (courseFilter !== "All" && !members.some((m) => matchesCourseFilter(m))) return false;
      if (!s) return true;
      return members.some(
        (m) =>
          m.question.toLowerCase().includes(s) ||
          (m.courseCode || "").toLowerCase().includes(s) ||
          (m.topic || "").toLowerCase().includes(s)
      );
    });
  }, [auditReport, questionById, courseFilter, search]);

  const courseAuditSummary = useMemo(() => {
    if (courseFilter === "All") return null;
    const activeInCourse = combinedActiveInputs.filter((q) => matchesCourseFilter(q)).length;
    return {
      courseCode: courseFilter,
      activeCount: activeInCourse,
      pairCount: activePairs.length,
      exactCount: activePairs.filter((p) => p.category === "exact").length,
      nearCount: activePairs.filter((p) => p.category === "near").length,
      semanticCount: activePairs.filter((p) => p.category === "semantic").length,
      templateCount: activePairs.filter((p) => p.category === "template").length,
      clusterCount: filteredClusters.length,
    };
  }, [courseFilter, combinedActiveInputs, activePairs, filteredClusters]);

  const handleBatchArchiveCluster = async (clu: DuplicateCluster) => {
    const duplicateIds = clu.memberIds.filter((mid) => mid !== clu.canonicalId);
    if (duplicateIds.length === 0) return;

    setBatchArchivingClusterId(clu.clusterId);
    const now = new Date().toISOString();
    try {
      const canonicalFound = findFullRecord(clu.canonicalId);
      if (!canonicalFound.record) {
        throw new Error(`Canonical question ${clu.canonicalId} could not be located.`);
      }

      // Snapshot canonical record once before merging cluster metadata
      await createSnapshot(
        canonicalFound.scope,
        canonicalFound.record,
        "merged_metadata",
        clu.clusterId
      );

      const mergedIds = Array.isArray((canonicalFound.record as any).mergedFromIds)
        ? [...(canonicalFound.record as any).mergedFromIds]
        : [];
      let archivedCountForCluster = 0;

      for (const dupId of duplicateIds) {
        const dropFound = findFullRecord(dupId);
        if (!dropFound.record) continue;
        const pKey = canonicalPairKey(clu.canonicalId, dupId);
        // Back up EVERY duplicate record prior to archival so student attempts & rollback remain intact
        await createSnapshot(dropFound.scope, dropFound.record, "confirmed_duplicate", pKey);
        await persistQuestionRecord(dropFound.scope, {
          ...dropFound.record,
          reviewStatus: "archived" as const,
          dedupStatus: "archived_duplicate" as const,
          duplicateOfId: clu.canonicalId,
          dedupClusterId: clu.clusterId,
          updatedAt: now,
        });
        if (!mergedIds.includes(dupId)) mergedIds.push(dupId);

        const rev: DedupReviewRecord = {
          id: makeDocId("drev"),
          pairKey: pKey,
          primaryId: clu.canonicalId,
          secondaryId: dupId,
          category: clu.category,
          confidence: Math.round(clu.maxScore * 100),
          decision: "confirmed_duplicate",
          retainedId: clu.canonicalId,
          archivedId: dupId,
          notes: `Batch cluster archive (${clu.clusterId})`,
          actorId: adminUid,
          actorEmail: adminEmail,
          createdAt: now,
        };
        await saveDedupReview(rev);
        setReviews((prev) => [rev, ...prev]);
        setDismissedPairs((prev) => {
          const next = new Set(prev);
          next.add(pKey);
          return next;
        });
        archivedCountForCluster++;
      }

      await persistQuestionRecord(canonicalFound.scope, {
        ...canonicalFound.record,
        dedupClusterId: clu.clusterId,
        dedupStatus: "merged_target",
        mergedFromIds: mergedIds,
        updatedAt: now,
      } as Question | EnglishQuestion);

      await logAdminAction(
        adminUid,
        adminEmail,
        "DEDUP_BATCH_ARCHIVE_CLUSTER",
        clu.clusterId,
        canonicalFound.record.question.slice(0, 160),
        `Kept ${clu.canonicalId}, backed up & archived ${archivedCountForCluster} duplicate(s)`
      );

      onSyncGlobal?.();
      onFlash(
        "ok",
        `Backed up & safely archived ${archivedCountForCluster} duplicate copy(ies) in cluster ${clu.clusterId}. Canonical ${clu.canonicalId} and all student attempts preserved.`
      );
    } catch (err: any) {
      onFlash("err", err?.message || "Failed to archive cluster duplicates.");
    } finally {
      setBatchArchivingClusterId(null);
    }
  };

  return (
    <div className="space-y-5 text-xs">
      {/* Header & Actions */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" /> Question Bank Quality Control
            </p>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">
              Five-Level Semantic Deduplication & Governance
            </h2>
            <p className="text-[11px] text-slate-500 mt-1">
              Auditing{" "}
              <strong className="text-slate-700 dark:text-slate-200">{activeCourseQuestions.length}</strong> active
              Course Bank questions and{" "}
              <strong className="text-slate-700 dark:text-slate-200">{activeEnglishQuestions.length}</strong> active
              English Bank questions ({archivedCount} archived duplicates preserved for historical attempts;{" "}
              {MOCK_QUESTIONS.length} bundled fallback baseline items across {courses.length} active courses).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <label className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 cursor-pointer text-[11px] font-medium">
              <input
                type="checkbox"
                checked={runAiBorderline}
                onChange={(e) => setRunAiBorderline(e.target.checked)}
              />
              <span>AI borderline check (free tier)</span>
            </label>
            <button
              type="button"
              disabled={auditing || combinedActiveInputs.length === 0}
              onClick={() => handleRunAudit(runAiBorderline)}
              className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white font-semibold flex items-center gap-1.5"
            >
              {auditing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {auditing ? "Auditing..." : "Run Semantic Audit"}
            </button>
            {auditReport && activePairs.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => handleExportReport("csv")}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Download className="w-3.5 h-3.5" /> CSV
                </button>
                <button
                  type="button"
                  onClick={() => handleExportReport("json")}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Download className="w-3.5 h-3.5" /> JSON
                </button>
              </>
            )}
          </div>
        </div>

        {/* Real observed metrics grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
          {[
            { label: "Examined", val: auditReport?.totalExamined ?? combinedActiveInputs.length, tone: "text-slate-900 dark:text-white" },
            { label: "Exact", val: activePairs.filter((p) => p.category === "exact").length, tone: "text-rose-600" },
            { label: "Near", val: activePairs.filter((p) => p.category === "near").length, tone: "text-orange-600" },
            { label: "Semantic", val: activePairs.filter((p) => p.category === "semantic").length, tone: "text-amber-600" },
            { label: "Template", val: activePairs.filter((p) => p.category === "template").length, tone: "text-violet-600" },
            { label: "Needs Review", val: activePairs.filter((p) => p.category === "needs_review").length, tone: "text-sky-600" },
            { label: "Protected Vars", val: auditReport?.legitimateVariationCount ?? 0, tone: "text-teal-600" },
            { label: "Clusters", val: auditReport?.clusterCount ?? 0, tone: "text-indigo-600" },
          ].map((m) => (
            <div key={m.label} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-800">
              <span className="text-[10px] text-slate-500 block">{m.label}</span>
              <span className={`text-lg font-bold tabular-nums ${m.tone}`}>{m.val}</span>
            </div>
          ))}
        </div>

        {courseAuditSummary && (
          <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="font-semibold text-indigo-900 dark:text-indigo-200">
              Course Audit ({courseAuditSummary.courseCode}): {courseAuditSummary.activeCount} active questions ·{" "}
              {courseAuditSummary.pairCount} flagged pair(s) ({courseAuditSummary.exactCount}E /{" "}
              {courseAuditSummary.nearCount}N / {courseAuditSummary.semanticCount}S /{" "}
              {courseAuditSummary.templateCount}T) · {courseAuditSummary.clusterCount} cluster(s)
            </span>
            <button
              type="button"
              onClick={() => setCourseFilter("All")}
              className="text-indigo-700 dark:text-indigo-300 font-bold underline"
            >
              Show All Courses
            </button>
          </div>
        )}
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: "queue", label: `Audit Queue (${activePairs.length})`, icon: <CopyCheck className="w-3.5 h-3.5" /> },
          { id: "clusters", label: `Clusters (${filteredClusters.length})`, icon: <Layers className="w-3.5 h-3.5" /> },
          {
            id: "protected",
            label: `Protected Variations (${auditReport?.legitimateVariationCount ?? 0})`,
            icon: <ShieldCheck className="w-3.5 h-3.5" />,
          },
          { id: "backups", label: `Backups & Restore (${backups.length})`, icon: <RotateCcw className="w-3.5 h-3.5" /> },
          { id: "exclusions", label: `Exclusions (${exclusions.length})`, icon: <ShieldAlert className="w-3.5 h-3.5" /> },
          { id: "settings", label: "Thresholds & History", icon: <Settings2 className="w-3.5 h-3.5" /> },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id as QcSubTab)}
            className={`px-3.5 py-2 rounded-xl border font-semibold flex items-center gap-1.5 ${
              subTab === t.id
                ? "bg-teal-600 text-white border-teal-600"
                : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* SUBTAB 1: AUDIT QUEUE */}
      {subTab === "queue" && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2" />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search stem text, course code, or topic..."
                className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <select
              value={catFilter}
              onChange={(e) => {
                setCatFilter(e.target.value as any);
                setPage(1);
              }}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            >
              <option value="all">All Duplicate Categories</option>
              <option value="exact">Exact Duplicate</option>
              <option value="near">Near Duplicate</option>
              <option value="semantic">Semantic Duplicate</option>
              <option value="template">Template Clone</option>
              <option value="needs_review">Requires Review</option>
            </select>
            <select
              value={courseFilter}
              onChange={(e) => {
                setCourseFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-medium"
            >
              <option value="All">All Courses</option>
              {courseFilterOptions.map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </select>
            <select
              value={scopeFilter}
              onChange={(e) => {
                setScopeFilter(e.target.value as any);
                setPage(1);
              }}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            >
              <option value="all">All Banks (Course + English)</option>
              <option value="course">Course Bank Only</option>
              <option value="english">English Bank Only</option>
            </select>
          </div>

          {loadingGovernance ? (
            <div className="py-12 text-center text-slate-500 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading deduplication governance records...
            </div>
          ) : pagedPairs.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
              <p className="font-semibold text-slate-800 dark:text-slate-200">
                No unresolved duplicate candidates match the current filter.
              </p>
              <p className="text-[11px] text-slate-500">
                Run a fresh Semantic Audit after importing or adding new questions, or inspect Protected Variations.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {pagedPairs.map((pair) => {
                const meta = CATEGORY_META[pair.category];
                const isBusy = busyPairKey === pair.pairKey;
                return (
                  <div
                    key={pair.pairKey}
                    className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${meta.badgeCls}`}>
                          {meta.label} · {pair.confidence}%
                        </span>
                        <span className="text-[10px] font-mono text-slate-500">
                          {pair.primaryQuestion.courseCode || pair.primaryQuestion.subject} ↔{" "}
                          {pair.secondaryQuestion.courseCode || pair.secondaryQuestion.subject}
                        </span>
                        {pair.aiVerified && (
                          <span className="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 text-[10px] font-bold">
                            AI Verified: {pair.aiVerdict || "Checked"}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setInspectPair(pair);
                          setPreferredSide("primary");
                          setActionNotes("");
                        }}
                        className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-slate-800 text-white text-[11px] font-semibold flex items-center gap-1"
                      >
                        <Eye className="w-3.5 h-3.5" /> Side-by-Side Compare
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
                        <div className="flex items-center justify-between text-[10px] text-slate-500">
                          <span className="font-bold text-teal-600 dark:text-teal-400">
                            Primary ({pair.primaryId})
                          </span>
                          <span>{pair.primaryQuestion.topic || "General"}</span>
                        </div>
                        <p className="font-medium text-slate-900 dark:text-white line-clamp-3">
                          {pair.primaryQuestion.question}
                        </p>
                        <p className="text-[10px] text-emerald-700 dark:text-emerald-400">
                          Ans: {resolveOptionText(pair.primaryQuestion, pair.primaryQuestion.correct_answer)}
                        </p>
                      </div>
                      <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
                        <div className="flex items-center justify-between text-[10px] text-slate-500">
                          <span className="font-bold text-amber-600 dark:text-amber-400">
                            Candidate ({pair.secondaryId})
                          </span>
                          <span>{pair.secondaryQuestion.topic || "General"}</span>
                        </div>
                        <p className="font-medium text-slate-900 dark:text-white line-clamp-3">
                          {pair.secondaryQuestion.question}
                        </p>
                        <p className="text-[10px] text-emerald-700 dark:text-emerald-400">
                          Ans: {resolveOptionText(pair.secondaryQuestion, pair.secondaryQuestion.correct_answer)}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <p className="text-[10px] text-slate-500 max-w-xl truncate">
                        Signals: {pair.reasons.join(" • ")}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => executeDecision(pair, "confirmed_duplicate", "primary")}
                          className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold disabled:opacity-50 flex items-center gap-1"
                        >
                          <Archive className="w-3 h-3" /> Confirm Duplicate
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => executeDecision(pair, "merged_metadata", "primary")}
                          className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-bold disabled:opacity-50 flex items-center gap-1"
                        >
                          <GitMerge className="w-3 h-3" /> Merge Metadata
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => executeDecision(pair, "kept_both")}
                          className="px-2.5 py-1 rounded-lg border border-teal-300 dark:border-teal-800 text-teal-700 dark:text-teal-300 text-[10px] font-bold disabled:opacity-50"
                        >
                          Keep Both
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => executeDecision(pair, "not_duplicate")}
                          className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-[10px] font-bold disabled:opacity-50"
                        >
                          Not a Duplicate
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => executeDecision(pair, "excluded")}
                          className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-500 text-[10px] font-semibold disabled:opacity-50"
                        >
                          Exclude
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}

              {totalPages > 1 && (
                <div className="flex items-center justify-between pt-2 text-[11px] text-slate-500">
                  <span>
                    Page {page} of {totalPages} ({activePairs.length} candidate pairs)
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => p - 1)}
                      className="px-3 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                    >
                      Prev
                    </button>
                    <button
                      type="button"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => p + 1)}
                      className="px-3 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 2: DUPLICATE CLUSTERS */}
      {subTab === "clusters" && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Layers className="w-4 h-4 text-indigo-600" />
                Concept & Duplicate Clusters ({filteredClusters.length})
              </h3>
              <span className="text-[11px] text-slate-500">
                Runtime CBT, Past Questions, and Challenge Arena sample at most 1 item per cluster per session.
              </span>
            </div>
            <select
              value={courseFilter}
              onChange={(e) => {
                setCourseFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-medium"
            >
              <option value="All">All Courses</option>
              {courseFilterOptions.map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          {filteredClusters.length === 0 ? (
            <p className="py-10 text-center text-slate-500">No active duplicate clusters match the selected filter.</p>
          ) : (
            <div className="space-y-3">
              {filteredClusters.slice(0, 60).map((clu) => {
                const meta = CATEGORY_META[clu.category];
                const isArchiving = batchArchivingClusterId === clu.clusterId;
                const dupMemberCount = clu.memberIds.filter((mid) => mid !== clu.canonicalId).length;
                return (
                  <div
                    key={clu.clusterId}
                    className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${meta.badgeCls}`}>
                          {meta.label}
                        </span>
                        <span className="font-mono text-[11px] font-bold text-slate-700 dark:text-slate-300">
                          {clu.clusterId}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {clu.memberIds.length} questions · Peak score {Math.round(clu.maxScore * 100)}%
                        </span>
                      </div>
                      {dupMemberCount > 0 && (
                        <button
                          type="button"
                          disabled={isArchiving || Boolean(batchArchivingClusterId)}
                          onClick={() => handleBatchArchiveCluster(clu)}
                          className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-[11px] font-bold flex items-center gap-1.5"
                        >
                          {isArchiving ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Archive className="w-3.5 h-3.5" />
                          )}
                          Archive {dupMemberCount} Duplicate(s) (Keep Canonical)
                        </button>
                      )}
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {clu.memberIds.map((mid) => {
                        const q = questionById.get(mid);
                        return (
                          <div key={mid} className="py-2 flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <span className="text-[10px] font-mono font-bold text-teal-600 dark:text-teal-400">
                                {mid === clu.canonicalId ? "★ Canonical" : "Duplicate Member"} · {mid} ·{" "}
                                {q?.courseCode || q?.subject || ""} · {q?.reviewStatus || "published"}
                              </span>
                              <p className="text-slate-800 dark:text-slate-200 mt-0.5">
                                {q?.question || "(Record not loaded in active memory)"}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 3: PROTECTED VARIATIONS */}
      {subTab === "protected" && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-teal-600" />
              Protected Legitimate Variations ({auditReport?.legitimateVariationCount ?? 0})
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Similar-topic pairs intentionally protected from duplicate flagging due to negation/polarity flips, opposing clinical/academic concepts, distinct answers, or separate passages.
            </p>
          </div>
          {!auditReport || auditReport.legitimateSamplePairs.length === 0 ? (
            <p className="py-10 text-center text-slate-500">
              No overlapping legitimate variation pairs detected yet.
            </p>
          ) : (
            <div className="space-y-3">
              {auditReport.legitimateSamplePairs.map((pair) => (
                <div
                  key={pair.pairKey}
                  className="p-4 rounded-xl border border-teal-200 dark:border-teal-900/60 bg-teal-50/40 dark:bg-teal-950/20 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded bg-teal-100 dark:bg-teal-900 text-teal-800 dark:text-teal-200 text-[10px] font-bold">
                      Protected Variation · Similarity {pair.confidence}%
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setInspectPair(pair);
                        setPreferredSide("primary");
                      }}
                      className="text-[11px] font-semibold text-teal-700 dark:text-teal-300 underline"
                    >
                      Inspect Comparison
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="p-2.5 rounded-lg bg-white/90 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                      <p className="font-medium text-slate-900 dark:text-white">{pair.primaryQuestion.question}</p>
                      <p className="text-[10px] text-slate-500 mt-1">
                        Ans: {resolveOptionText(pair.primaryQuestion, pair.primaryQuestion.correct_answer)}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white/90 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                      <p className="font-medium text-slate-900 dark:text-white">{pair.secondaryQuestion.question}</p>
                      <p className="text-[10px] text-slate-500 mt-1">
                        Ans: {resolveOptionText(pair.secondaryQuestion, pair.secondaryQuestion.correct_answer)}
                      </p>
                    </div>
                  </div>
                  <p className="text-[10px] text-teal-800 dark:text-teal-300">
                    Protection reason: {pair.reasons.join(" • ")}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 4: BACKUPS & ROLLBACK */}
      {subTab === "backups" && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-teal-600" />
              Pre-Modification Backup Snapshots & Safe Rollback ({backups.length})
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Every archival or metadata merge automatically creates a full question snapshot before modifying Firestore. Restore any record with one click.
            </p>
          </div>
          {backups.length === 0 ? (
            <p className="py-10 text-center text-slate-500">No backup snapshots recorded yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {backups.map((b) => (
                <div key={b.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[10px] font-bold">
                        {b.bankScope.toUpperCase()} · {b.questionId}
                      </span>
                      <span className="text-[10px] font-bold uppercase text-amber-600">{b.action}</span>
                      {b.restoredAt && (
                        <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300 text-[10px] font-bold">
                          Restored {new Date(b.restoredAt).toLocaleDateString()}
                        </span>
                      )}
                    </div>
                    <p className="font-medium text-slate-900 dark:text-white truncate">
                      {String(b.previousData?.question || "(No stem)")}
                    </p>
                    <p className="text-[10px] text-slate-500">
                      Snapshot taken {new Date(b.createdAt).toLocaleString()} by {b.createdByEmail || b.createdBy}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={restoringId === b.id}
                    onClick={() => handleRestoreSnapshot(b)}
                    className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white font-semibold text-[11px] flex items-center gap-1.5 shrink-0"
                  >
                    {restoringId === b.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="w-3.5 h-3.5" />
                    )}
                    Restore Question
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 5: EXCLUSIONS */}
      {subTab === "exclusions" && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-teal-600" />
            Pair Exclusions ("Not a Duplicate" / "Keep Both") ({exclusions.length})
          </h3>
          {exclusions.length === 0 ? (
            <p className="py-10 text-center text-slate-500">No pair exclusions stored yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {exclusions.map((ex) => (
                <div key={ex.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-teal-100 dark:bg-teal-950 text-teal-700 dark:text-teal-300 text-[10px] font-bold uppercase">
                        {ex.decision.replace(/_/g, " ")}
                      </span>
                      <span className="font-mono text-[10px] text-slate-500">
                        {ex.primaryId} ↔ {ex.secondaryId}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-700 dark:text-slate-300">{ex.reason}</p>
                    {(ex.primaryPreview || ex.secondaryPreview) && (
                      <p className="text-[10px] text-slate-500 truncate">
                        A: {ex.primaryPreview} | B: {ex.secondaryPreview}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveExclusion(ex)}
                    className="px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-800 text-rose-600 font-semibold text-[11px] flex items-center gap-1 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Remove Exclusion
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 6: THRESHOLDS & HISTORY */}
      {subTab === "settings" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleSaveThresholds}
            className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4"
          >
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Settings2 className="w-4 h-4 text-teal-600" />
              Similarity Thresholds
            </h3>
            <div className="space-y-3">
              <div>
                <label className="flex justify-between font-semibold mb-1">
                  <span>Near Duplicate Minimum</span>
                  <span className="font-mono text-teal-600">{Math.round(thresholds.nearMinScore * 100)}%</span>
                </label>
                <input
                  type="range"
                  min={0.55}
                  max={0.95}
                  step={0.01}
                  value={thresholds.nearMinScore}
                  onChange={(e) => setThresholds((t) => ({ ...t, nearMinScore: Number(e.target.value) }))}
                  className="w-full"
                />
              </div>
              <div>
                <label className="flex justify-between font-semibold mb-1">
                  <span>Semantic Duplicate Minimum</span>
                  <span className="font-mono text-teal-600">{Math.round(thresholds.semanticMinScore * 100)}%</span>
                </label>
                <input
                  type="range"
                  min={0.45}
                  max={0.9}
                  step={0.01}
                  value={thresholds.semanticMinScore}
                  onChange={(e) => setThresholds((t) => ({ ...t, semanticMinScore: Number(e.target.value) }))}
                  className="w-full"
                />
              </div>
              <div>
                <label className="flex justify-between font-semibold mb-1">
                  <span>Template Clone Minimum</span>
                  <span className="font-mono text-teal-600">{Math.round(thresholds.templateMinScore * 100)}%</span>
                </label>
                <input
                  type="range"
                  min={0.65}
                  max={0.98}
                  step={0.01}
                  value={thresholds.templateMinScore}
                  onChange={(e) => setThresholds((t) => ({ ...t, templateMinScore: Number(e.target.value) }))}
                  className="w-full"
                />
              </div>
              <div>
                <label className="flex justify-between font-semibold mb-1">
                  <span>Review Queue Band Floor</span>
                  <span className="font-mono text-teal-600">{Math.round(thresholds.reviewBandLow * 100)}%</span>
                </label>
                <input
                  type="range"
                  min={0.35}
                  max={0.8}
                  step={0.01}
                  value={thresholds.reviewBandLow}
                  onChange={(e) => setThresholds((t) => ({ ...t, reviewBandLow: Number(e.target.value) }))}
                  className="w-full"
                />
              </div>
              <label className="flex items-center gap-2 font-semibold cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={thresholds.aiVerifyBorderline}
                  onChange={(e) => setThresholds((t) => ({ ...t, aiVerifyBorderline: e.target.checked }))}
                />
                <span>Enable free-tier AI verification on borderline pairs</span>
              </label>
              <label className="flex items-center gap-2 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={thresholds.crossCourseCheck}
                  onChange={(e) => setThresholds((t) => ({ ...t, crossCourseCheck: e.target.checked }))}
                />
                <span>Detect duplicates across different courses & banks</span>
              </label>
            </div>
            <div className="flex items-center gap-2 pt-2">
              <button
                type="submit"
                disabled={savingSettings}
                className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-semibold flex items-center gap-1.5"
              >
                {savingSettings && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Save & Re-Audit
              </button>
              <button
                type="button"
                onClick={() => setThresholds({ ...DEFAULT_DEDUP_THRESHOLDS })}
                className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold flex items-center gap-1"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Reset Defaults
              </button>
            </div>
          </form>

          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <History className="w-4 h-4 text-teal-600" />
              Recent Admin Review Decisions ({reviews.length}) & Server Audits ({serverHistory.length})
            </h3>
            <div className="max-h-[340px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {reviews.length === 0 && serverHistory.length === 0 ? (
                <p className="py-8 text-center text-slate-500">No review actions or server audits logged yet.</p>
              ) : (
                <>
                  {reviews.slice(0, 30).map((r) => (
                    <div key={r.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-white">
                          {r.decision.replace(/_/g, " ").toUpperCase()} ·{" "}
                          <span className="font-mono text-[10px] text-teal-600">{r.category}</span>
                        </p>
                        <p className="text-[10px] text-slate-500 truncate">
                          {r.primaryId} ↔ {r.secondaryId}
                          {r.archivedId ? ` (archived ${r.archivedId})` : ""}
                        </p>
                      </div>
                      <span className="text-[10px] text-slate-400 shrink-0">
                        {new Date(r.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                  ))}
                  {serverHistory.slice(0, 15).map((h: any) => (
                    <div key={h.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-800 dark:text-slate-200">
                          SERVER AUDIT · {h.totalExamined} examined ({h.exactCount}E / {h.nearCount}N /{" "}
                          {h.semanticCount}S / {h.templateCount}T)
                        </p>
                        <p className="text-[10px] text-slate-500 truncate">
                          By {h.auditedBy} · {h.durationMs}ms · {h.aiVerifiedCount} AI checks
                        </p>
                      </div>
                      <span className="text-[10px] text-slate-400 shrink-0">
                        {new Date(h.auditedAt).toLocaleDateString()}
                      </span>
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SIDE-BY-SIDE COMPARISON & ACTION MODAL */}
      {inspectPair && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-4xl w-full max-h-[92vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${
                      CATEGORY_META[inspectPair.category].badgeCls
                    }`}
                  >
                    {CATEGORY_META[inspectPair.category].label} · {inspectPair.confidence}%
                  </span>
                  {inspectPair.metrics.polarityConflict && (
                    <span className="px-2 py-0.5 rounded bg-teal-100 text-teal-800 text-[10px] font-bold">
                      Polarity / Negation Flip
                    </span>
                  )}
                  {inspectPair.metrics.antonymConflict && (
                    <span className="px-2 py-0.5 rounded bg-teal-100 text-teal-800 text-[10px] font-bold">
                      Opposing Concept
                    </span>
                  )}
                </div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white mt-1">
                  Side-by-Side Semantic Comparison
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectPair(null)}
                className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Preferred Version Selector */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <span className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <ArrowLeftRight className="w-4 h-4 text-teal-600" />
                Preferred Version to Retain / Merge Into:
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreferredSide("primary")}
                  className={`px-3 py-1.5 rounded-lg font-bold text-[11px] border ${
                    preferredSide === "primary"
                      ? "bg-teal-600 text-white border-teal-600"
                      : "bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700"
                  }`}
                >
                  Retain Left ({inspectPair.primaryId})
                </button>
                <button
                  type="button"
                  onClick={() => setPreferredSide("secondary")}
                  className={`px-3 py-1.5 rounded-lg font-bold text-[11px] border ${
                    preferredSide === "secondary"
                      ? "bg-teal-600 text-white border-teal-600"
                      : "bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700"
                  }`}
                >
                  Retain Right ({inspectPair.secondaryId})
                </button>
              </div>
            </div>

            {/* Side-by-side Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[
                { side: "primary" as const, label: "Left Question", q: inspectPair.primaryQuestion },
                { side: "secondary" as const, label: "Right Question", q: inspectPair.secondaryQuestion },
              ].map(({ side, label, q }) => (
                <div
                  key={q.id}
                  className={`p-4 rounded-xl border space-y-2.5 ${
                    preferredSide === side
                      ? "border-teal-500 bg-teal-50/30 dark:bg-teal-950/20"
                      : "border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40"
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px] text-slate-500">
                    <span className="font-bold uppercase">
                      {label} · {q.id}
                    </span>
                    <span>
                      {q.courseCode || q.subject} · {q.topic || "General"}
                    </span>
                  </div>
                  {q.passage && (
                    <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 max-h-24 overflow-y-auto">
                      <strong>Passage:</strong> {q.passage}
                    </div>
                  )}
                  <p className="font-semibold text-sm text-slate-900 dark:text-white">{q.question}</p>
                  <div className="space-y-1 text-[11px]">
                    {(["A", "B", "C", "D"] as const).map((letter) => {
                      const opt =
                        letter === "A"
                          ? q.option_a
                          : letter === "B"
                          ? q.option_b
                          : letter === "C"
                          ? q.option_c
                          : q.option_d;
                      if (!opt) return null;
                      const isAns = String(q.correct_answer || "").trim().toUpperCase() === letter;
                      return (
                        <div
                          key={letter}
                          className={`px-2.5 py-1 rounded border ${
                            isAns
                              ? "border-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 font-semibold text-emerald-800 dark:text-emerald-200"
                              : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                          }`}
                        >
                          {letter}. {opt} {isAns ? "✓" : ""}
                        </div>
                      );
                    })}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400 pt-1">
                    <strong>Explanation:</strong> {q.explanation || "None provided"}
                  </div>
                </div>
              ))}
            </div>

            {/* Similarity Signal Breakdown */}
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
              <h4 className="font-bold text-slate-900 dark:text-white">Hybrid Similarity Signal Breakdown</h4>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px]">
                {[
                  { label: "Overall Score", v: inspectPair.metrics.overallScore },
                  { label: "Semantic Concept", v: inspectPair.metrics.semanticConceptScore },
                  { label: "Lexical Jaccard", v: inspectPair.metrics.lexicalJaccard },
                  { label: "Bigram Dice", v: inspectPair.metrics.bigramDice },
                  { label: "Template Skeleton", v: inspectPair.metrics.templateSimilarity },
                  { label: "Answer Match", v: inspectPair.metrics.correctAnswerScore },
                  { label: "Option Overlap", v: inspectPair.metrics.optionOverlap },
                  { label: "Explanation Overlap", v: inspectPair.metrics.explanationOverlap },
                ].map((m) => (
                  <div key={m.label} className="space-y-1">
                    <div className="flex justify-between">
                      <span className="text-slate-500">{m.label}</span>
                      <span className="font-mono font-bold">{Math.round(m.v * 100)}%</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-teal-600 rounded-full"
                        style={{ width: `${Math.min(100, Math.round(m.v * 100))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                <strong>Classification Signals:</strong> {inspectPair.reasons.join(" • ")}
              </p>
              {inspectPair.aiVerified && (
                <div className="p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-[11px]">
                  <strong>AI Borderline Check ({inspectPair.aiVerdict || "checked"}):</strong>{" "}
                  {inspectPair.aiExplanation || "Verified via free-tier AI adjudication."}
                </div>
              )}
            </div>

            {/* Notes + All 6 Admin Actions */}
            <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-3">
              <input
                value={actionNotes}
                onChange={(e) => setActionNotes(e.target.value)}
                placeholder="Optional audit note (recorded in Dedup Reviews & Exclusions)..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
              {inspectPair.category !== "legitimate_variation" && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busyPairKey === inspectPair.pairKey}
                    onClick={() => executeDecision(inspectPair, "confirmed_duplicate", preferredSide, actionNotes)}
                    className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold flex items-center gap-1.5"
                  >
                    <Archive className="w-3.5 h-3.5" /> Confirm Duplicate (Archive Other)
                  </button>
                  <button
                    type="button"
                    disabled={busyPairKey === inspectPair.pairKey}
                    onClick={() => executeDecision(inspectPair, "retained_preferred", preferredSide, actionNotes)}
                    className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Retain Preferred Version
                  </button>
                  <button
                    type="button"
                    disabled={busyPairKey === inspectPair.pairKey}
                    onClick={() => executeDecision(inspectPair, "merged_metadata", preferredSide, actionNotes)}
                    className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold flex items-center gap-1.5"
                  >
                    <GitMerge className="w-3.5 h-3.5" /> Merge Metadata & Archive Duplicate
                  </button>
                  <button
                    type="button"
                    disabled={busyPairKey === inspectPair.pairKey}
                    onClick={() => executeDecision(inspectPair, "kept_both", preferredSide, actionNotes)}
                    className="px-3.5 py-2 rounded-xl border border-teal-400 text-teal-700 dark:text-teal-300 font-bold"
                  >
                    Keep Both
                  </button>
                  <button
                    type="button"
                    disabled={busyPairKey === inspectPair.pairKey}
                    onClick={() => executeDecision(inspectPair, "not_duplicate", preferredSide, actionNotes)}
                    className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-bold"
                  >
                    Not a Duplicate
                  </button>
                  <button
                    type="button"
                    disabled={busyPairKey === inspectPair.pairKey}
                    onClick={() => executeDecision(inspectPair, "excluded", preferredSide, actionNotes)}
                    className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-500 font-semibold"
                  >
                    Exclude from Future Checks
                  </button>
                </div>
              )}
              <div className="flex items-center justify-between text-[10px] text-slate-500">
                <span className="flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                  Archival & merge actions save a rollback snapshot before updating Firestore and preserve all historical student quiz attempts.
                </span>
                <button
                  type="button"
                  onClick={() => setInspectPair(null)}
                  className="px-3 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1"
                >
                  <XCircle className="w-3.5 h-3.5" /> Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
