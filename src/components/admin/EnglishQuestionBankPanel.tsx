import React, { useMemo, useState } from "react";
import {
  EnglishQuestion,
  QuestionDifficulty,
  ReviewStatus,
  UploadHistoryRecord,
} from "../../types";
import { ACADEMIC_CATEGORIES, ACADEMIC_LEVELS, ENGLISH_TOPICS } from "../../data/initialCourses";
import {
  batchSaveEnglishQuestions,
  deleteEnglishQuestion,
  logAdminAction,
  makeDocId,
  saveEnglishQuestion,
  saveUploadHistory,
} from "../../services/firestoreService";
import {
  downloadTemplate,
  exportDuplicateAuditReport,
  ImportParseSummary,
  normalizeQuestionText,
  parseQuestionFile,
  runSemanticImportCheck,
  SemanticImportRowState,
} from "../../utils/questionImport";
import { useFirebase } from "../../contexts/FirebaseContext";
import {
  analyzeImportBatch,
  canonicalPairKey,
  DedupQuestionInput,
} from "../../../shared/semanticDedup";
import { saveDedupExclusion } from "../../services/firestoreService";
import {
  AlertCircle,
  BookMarked,
  CheckCircle2,
  Download,
  Edit,
  Eye,
  ImagePlus,
  Loader2,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from "lucide-react";

interface EnglishQuestionBankPanelProps {
  englishQuestions: EnglishQuestion[];
  uploadHistory: UploadHistoryRecord[];
  adminUid: string;
  adminEmail?: string;
  onQuestionsChange: (items: EnglishQuestion[]) => void;
  onHistoryAdded: (rec: UploadHistoryRecord) => void;
  onFlash: (type: "ok" | "err", text: string) => void;
  onSyncGlobal?: () => void;
}

export const EnglishQuestionBankPanel: React.FC<EnglishQuestionBankPanelProps> = ({
  englishQuestions,
  uploadHistory,
  adminUid,
  adminEmail,
  onQuestionsChange,
  onHistoryAdded,
  onFlash,
  onSyncGlobal,
}) => {
  const [subTab, setSubTab] = useState<"manage" | "upload" | "manual" | "history">("manage");

  // Search/filter & pagination
  const [search, setSearch] = useState("");
  const [topicFilter, setTopicFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState<ReviewStatus | "all">("all");
  const [page, setPage] = useState(1);
  const pageSize = 20;

  // Manual form
  const [editing, setEditing] = useState<EnglishQuestion | null>(null);
  const [passage, setPassage] = useState("");
  const [question, setQuestion] = useState("");
  const [optA, setOptA] = useState("");
  const [optB, setOptB] = useState("");
  const [optC, setOptC] = useState("");
  const [optD, setOptD] = useState("");
  const [correct, setCorrect] = useState("A");
  const [explanation, setExplanation] = useState("");
  const [topic, setTopic] = useState<string>(ENGLISH_TOPICS[0]);
  const [difficulty, setDifficulty] = useState<QuestionDifficulty>("Medium");
  const [academicLevel, setAcademicLevel] = useState<string>("100 Level");
  const [examCategory, setExamCategory] = useState<string>("JAMB Preparation");
  const [diagramUrl, setDiagramUrl] = useState("");
  const [reviewStatus, setReviewStatus] = useState<ReviewStatus>("published");
  const [uploadingImg, setUploadingImg] = useState(false);
  const [allowManualDupOverride, setAllowManualDupOverride] = useState(false);

  const { firebaseUser } = useFirebase();
  // Independent bulk upload state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportParseSummary | null>(null);
  const [semanticRows, setSemanticRows] = useState<SemanticImportRowState[]>([]);
  const [importCounts, setImportCounts] = useState<{
    total: number;
    newCount: number;
    exactCount: number;
    nearCount: number;
    semanticCount: number;
    templateCount: number;
    needsReviewCount: number;
    legitimateVariationCount: number;
    errorCount: number;
  } | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [inspectRow, setInspectRow] = useState<SemanticImportRowState | null>(null);
  const [importStatus, setImportStatus] = useState<ReviewStatus>("published");
  const [importing, setImporting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const existingNormalized = useMemo(
    () => new Set(englishQuestions.map((q) => normalizeQuestionText(q.question))),
    [englishQuestions]
  );

  const existingEnglishDedupInputs: DedupQuestionInput[] = useMemo(
    () =>
      englishQuestions
        .filter((q) => q.reviewStatus !== "archived" && q.dedupStatus !== "archived_duplicate")
        .map((q) => ({
          id: q.id,
          question: q.question,
          passage: q.passage,
          option_a: q.option_a,
          option_b: q.option_b,
          option_c: q.option_c,
          option_d: q.option_d,
          correct_answer: q.correct_answer,
          subject: "Use of English",
          topic: q.topic,
          explanation: q.explanation,
          reviewStatus: q.reviewStatus,
          bankScope: "english",
        })),
    [englishQuestions]
  );

  const manualSemanticWarning = useMemo(() => {
    const trimmed = question.trim();
    if (trimmed.length < 15) return null;
    const pool = editing
      ? existingEnglishDedupInputs.filter((x) => x.id !== editing.id)
      : existingEnglishDedupInputs;
    if (pool.length === 0) return null;
    const check = analyzeImportBatch(
      [
        {
          id: "manual_draft",
          rowNumber: 1,
          question: trimmed,
          passage: passage.trim() || undefined,
          option_a: optA,
          option_b: optB,
          option_c: optC,
          option_d: optD,
          correct_answer: correct,
          subject: "Use of English",
          topic,
          bankScope: "english",
        },
      ],
      pool
    );
    const first = check.results[0];
    if (first && first.shouldBlockByDefault && first.bestMatch) {
      return first.bestMatch;
    }
    return null;
  }, [question, passage, optA, optB, optC, optD, correct, topic, editing, existingEnglishDedupInputs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return englishQuestions.filter((item) => {
      if (topicFilter !== "All" && item.topic !== topicFilter) return false;
      if (statusFilter !== "all" && item.reviewStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        item.question.toLowerCase().includes(q) ||
        (item.passage || "").toLowerCase().includes(q) ||
        item.topic.toLowerCase().includes(q)
      );
    });
  }, [englishQuestions, search, topicFilter, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageItems = filtered.slice((page - 1) * pageSize, page * pageSize);

  const resetManual = () => {
    setEditing(null);
    setPassage("");
    setQuestion("");
    setOptA("");
    setOptB("");
    setOptC("");
    setOptD("");
    setCorrect("A");
    setExplanation("");
    setTopic(ENGLISH_TOPICS[0]);
    setDifficulty("Medium");
    setDiagramUrl("");
    setReviewStatus("published");
    setAllowManualDupOverride(false);
  };

  const handleImageUpload = async (file: File) => {
    setUploadingImg(true);
    try {
      const fd = new FormData();
      fd.append("image", file);
      const res = await fetch("/api/questions/upload-image", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Image upload failed.");
      setDiagramUrl(json.fileUrl);
      onFlash("ok", "Question diagram uploaded.");
    } catch (err: any) {
      onFlash("err", err?.message || "Failed to upload image.");
    } finally {
      setUploadingImg(false);
    }
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    if (
      manualSemanticWarning &&
      ["exact", "near", "semantic", "template"].includes(manualSemanticWarning.category) &&
      !allowManualDupOverride
    ) {
      onFlash(
        "err",
        `Save blocked: detected ${manualSemanticWarning.category} duplicate (${manualSemanticWarning.confidence}%) of "${manualSemanticWarning.matchedId}". Edit the question or check the override confirmation box.`
      );
      return;
    }
    const rec: EnglishQuestion = {
      id: editing?.id || makeDocId("engq"),
      question: question.trim(),
      passage: passage.trim() || undefined,
      questionType: "mcq",
      option_a: optA.trim(),
      option_b: optB.trim(),
      option_c: optC.trim(),
      option_d: optD.trim(),
      correct_answer: correct.trim().toUpperCase(),
      topic,
      difficulty,
      academicLevel,
      examCategory,
      explanation: explanation.trim(),
      diagramUrl: diagramUrl.trim() || undefined,
      sourceClassification: "VERIFIED",
      reviewStatus,
      dedupStatus: allowManualDupOverride ? "kept_both" : editing?.dedupStatus,
      createdBy: editing?.createdBy || adminUid,
      createdAt: editing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    try {
      await saveEnglishQuestion(rec, adminUid);
      if (allowManualDupOverride && manualSemanticWarning?.matchedId) {
        await saveDedupExclusion({
          id: makeDocId("excl"),
          pairKey: canonicalPairKey(rec.id, manualSemanticWarning.matchedId),
          primaryId: manualSemanticWarning.matchedId,
          secondaryId: rec.id,
          decision: "kept_both",
          reason: `Admin override during English manual entry (${manualSemanticWarning.category}, ${manualSemanticWarning.confidence}%)`,
          primaryPreview: manualSemanticWarning.matchedQuestion.slice(0, 200),
          secondaryPreview: rec.question.slice(0, 200),
          createdBy: adminUid,
          createdByEmail: adminEmail,
          createdAt: new Date().toISOString(),
        }).catch(() => undefined);
      }
      await logAdminAction(adminUid, adminEmail, editing ? "EDIT_ENGLISH_Q" : "CREATE_ENGLISH_Q", rec.id);
      const next = editing
        ? englishQuestions.map((x) => (x.id === rec.id ? rec : x))
        : [rec, ...englishQuestions];
      onQuestionsChange(next);
      onSyncGlobal?.();
      resetManual();
      setSubTab("manage");
      onFlash("ok", editing ? "English question updated." : "English question saved to independent bank.");
    } catch (err: any) {
      onFlash("err", err?.message || "Failed to save English question.");
    }
  };

  const handleFileSelected = async (file: File | null) => {
    setSelectedFile(file);
    setPreview(null);
    setSemanticRows([]);
    setImportCounts(null);
    if (!file) return;
    setAnalyzing(true);
    try {
      const parsed = await parseQuestionFile(file, {
        existingQuestionTexts: existingNormalized,
        defaultSubject: "Use of English",
        defaultAcademicLevel: academicLevel,
        defaultExamCategory: examCategory,
        isEnglish: true,
      });
      setPreview(parsed);
      const authToken = firebaseUser ? await firebaseUser.getIdToken().catch(() => undefined) : undefined;
      const semantic = await runSemanticImportCheck({
        rows: parsed.rows,
        existingQuestions: existingEnglishDedupInputs,
        bankScope: "english",
        authToken,
      });
      setSemanticRows(semantic.rowStates);
      setImportCounts(semantic.counts);
    } catch (err: any) {
      onFlash("err", err?.message || "Could not parse English question file.");
    } finally {
      setAnalyzing(false);
    }
  };

  const toggleRowAction = (rowNumber: number) => {
    setSemanticRows((prev) =>
      prev.map((item) => {
        if (item.row.rowNumber !== rowNumber || item.classification === "error") return item;
        const nextAction = item.action === "import" ? "skip" : "import";
        return {
          ...item,
          action: nextAction,
          overridden: nextAction === "import" && Boolean(item.analysis?.shouldBlockByDefault),
        };
      })
    );
  };

  const newOnlyCount = semanticRows.filter(
    (s) => s.classification === "new" || s.classification === "legitimate_variation"
  ).length;
  const selectedRowsCount = semanticRows.filter(
    (s) => s.action === "import" && s.classification !== "error"
  ).length;

  const handleCommitImport = async (onlyCleanNew = false) => {
    if (!preview || !selectedFile) return;
    const rawValidRows = onlyCleanNew
      ? semanticRows.filter((s) => s.classification === "new" || s.classification === "legitimate_variation")
      : semanticRows.filter((s) => s.action === "import" && s.classification !== "error");

    const finalScreen = analyzeImportBatch(
      rawValidRows.map((item) => ({
        id: `precommit_eng_${item.row.rowNumber}`,
        rowNumber: item.row.rowNumber,
        question: item.row.question,
        passage: item.row.passage,
        option_a: item.row.option_a,
        option_b: item.row.option_b,
        option_c: item.row.option_c,
        option_d: item.row.option_d,
        correct_answer: item.row.correct_answer,
        subject: "Use of English",
        topic: item.row.topic || "Grammar",
        explanation: item.row.explanation,
        bankScope: "english",
      })),
      existingEnglishDedupInputs
    );
    const validRows = rawValidRows.filter((item, idx) => {
      if (item.overridden) return true;
      const cls = finalScreen.results[idx]?.classification;
      return cls === "new" || cls === "legitimate_variation";
    });

    if (validRows.length === 0) {
      onFlash("err", "No valid non-duplicate English questions found to import.");
      return;
    }

    setImporting(true);
    try {
      const now = new Date().toISOString();
      const newQuestions: EnglishQuestion[] = validRows.map((item, i) => {
        const r = item.row;
        return {
          id: makeDocId(`eng_${i}`),
          question: r.question,
          passage: r.passage,
          questionType: "mcq",
          option_a: r.option_a,
          option_b: r.option_b,
          option_c: r.option_c,
          option_d: r.option_d,
          correct_answer: r.correct_answer,
          topic: r.topic || "Grammar",
          difficulty: r.difficulty,
          academicLevel: r.academicLevel || academicLevel,
          examCategory: r.examCategory || examCategory,
          explanation: r.explanation,
          diagramUrl: r.diagramUrl,
          sourceClassification: "VERIFIED",
          reviewStatus: importStatus,
          dedupStatus: item.overridden ? "kept_both" : "unique",
          createdBy: adminUid,
          createdAt: now,
          updatedAt: now,
        };
      });

      await batchSaveEnglishQuestions(newQuestions, adminUid);

      for (let i = 0; i < validRows.length; i++) {
        const item = validRows[i];
        const savedQ = newQuestions[i];
        if (item.overridden && item.analysis?.bestMatch?.matchedSource === "database") {
          const matchedId = item.analysis.bestMatch.matchedId;
          await saveDedupExclusion({
            id: makeDocId("excl"),
            pairKey: canonicalPairKey(savedQ.id, matchedId),
            primaryId: matchedId,
            secondaryId: savedQ.id,
            decision: "kept_both",
            reason: `Overridden during English bulk import (${selectedFile.name})`,
            primaryPreview: item.analysis.bestMatch.matchedQuestion.slice(0, 200),
            secondaryPreview: savedQ.question.slice(0, 200),
            createdBy: adminUid,
            createdByEmail: adminEmail,
            createdAt: now,
          }).catch(() => undefined);
        }
      }

      const errorCount = semanticRows.filter((s) => s.classification === "error").length;
      const skippedCount = Math.max(0, preview.totalRows - newQuestions.length - errorCount);

      const historyRec: UploadHistoryRecord = {
        id: makeDocId("hist_eng"),
        bankScope: "english",
        fileName: selectedFile.name,
        format: preview.format,
        courseCode: "ENG",
        totalRows: preview.totalRows,
        importedCount: newQuestions.length,
        skippedCount,
        errorCount,
        errors: semanticRows
          .filter((s) => s.action === "skip" || s.classification === "error")
          .slice(0, 50)
          .map(
            (s) =>
              `Row ${s.row.rowNumber} [${s.classification}]: ${
                s.row.errorMessage || s.analysis?.bestMatch?.reasons?.[0] || "Duplicate skipped"
              }`
          ),
        uploadedBy: adminUid,
        uploadedByEmail: adminEmail,
        createdAt: now,
      };
      await saveUploadHistory(historyRec);
      await logAdminAction(
        adminUid,
        adminEmail,
        "ENGLISH_BULK_IMPORT",
        `${newQuestions.length} imported from ${selectedFile.name} (${skippedCount} duplicates blocked)`
      );

      onQuestionsChange([...newQuestions, ...englishQuestions]);
      onHistoryAdded(historyRec);
      onSyncGlobal?.();
      setPreview(null);
      setSemanticRows([]);
      setImportCounts(null);
      setSelectedFile(null);
      onFlash(
        "ok",
        `Imported ${newQuestions.length} Use of English question(s). Blocked/skipped ${skippedCount} duplicate(s), ${errorCount} error(s).`
      );
      setSubTab("manage");
    } catch (err: any) {
      onFlash("err", err?.message || "English bulk import failed.");
    } finally {
      setImporting(false);
    }
  };

  const englishHistory = uploadHistory.filter((h) => h.bankScope === "english");

  return (
    <div className="space-y-5 text-xs">
      {/* Header Banner highlighting full independence */}
      <div className="bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-[11px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-300 flex items-center gap-1.5">
            <BookMarked className="w-4 h-4" /> Independent English Question Bank
          </p>
          <p className="text-slate-700 dark:text-slate-200">
            Strictly isolated from Physics, Chemistry, Biology, Mathematics, and other course uploads. Manage comprehension passages, lexis & structure, grammar, oral English, idioms, and register independently.
          </p>
        </div>
        <button
          onClick={() => setSubTab("upload")}
          className="px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-semibold flex items-center gap-1.5 shrink-0"
        >
          <Upload className="w-4 h-4" /> Upload English Questions
        </button>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: "manage", label: `English Bank (${englishQuestions.length})` },
          { id: "upload", label: "Upload English File (CSV / XLSX / JSON)" },
          { id: "manual", label: editing ? "Edit English Question" : "Add English Question" },
          { id: "history", label: `English Upload History (${englishHistory.length})` },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => {
              if (t.id === "manual" && subTab !== "manual") resetManual();
              setSubTab(t.id as any);
            }}
            className={`px-3.5 py-2 rounded-xl font-semibold border transition-colors ${
              subTab === t.id
                ? "bg-sky-600 text-white border-sky-600"
                : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* MANAGE */}
      {subTab === "manage" && (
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
                placeholder="Search English questions or passages..."
                className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <select
              value={topicFilter}
              onChange={(e) => {
                setTopicFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            >
              <option value="All">All English Topics</option>
              {ENGLISH_TOPICS.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as any);
                setPage(1);
              }}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            >
              <option value="all">All Status</option>
              <option value="published">Published</option>
              <option value="draft">Draft</option>
              <option value="pending">Pending</option>
              <option value="archived">Archived</option>
            </select>
          </div>

          {pageItems.length === 0 ? (
            <p className="py-10 text-center text-slate-500">
              No Use of English questions match your filters. Use the independent Upload button to add English questions.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/70 uppercase text-[10px] text-slate-500">
                  <tr>
                    <th className="p-3">Topic</th>
                    <th className="p-3">Question</th>
                    <th className="p-3">Ans</th>
                    <th className="p-3">Status</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pageItems.map((q) => (
                    <tr key={q.id}>
                      <td className="p-3 font-semibold text-sky-600 dark:text-sky-400 whitespace-nowrap">{q.topic}</td>
                      <td className="p-3 max-w-md truncate font-medium text-slate-900 dark:text-white">{q.question}</td>
                      <td className="p-3 font-mono font-bold text-emerald-600">{q.correct_answer}</td>
                      <td className="p-3 uppercase text-[10px] font-bold text-slate-500">{q.reviewStatus}</td>
                      <td className="p-3 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          onClick={async () => {
                            try {
                              const next: ReviewStatus = q.reviewStatus === "published" ? "draft" : "published";
                              if (next === "published") {
                                const others = existingEnglishDedupInputs.filter(
                                  (x) => x.id !== q.id && (x.reviewStatus === "published" || x.reviewStatus === "approved")
                                );
                                if (others.length > 0) {
                                  const pre = analyzeImportBatch(
                                    [
                                      {
                                        id: q.id,
                                        rowNumber: 1,
                                        question: q.question,
                                        passage: q.passage,
                                        option_a: q.option_a,
                                        option_b: q.option_b,
                                        option_c: q.option_c,
                                        option_d: q.option_d,
                                        correct_answer: q.correct_answer,
                                        subject: "Use of English",
                                        topic: q.topic,
                                        explanation: q.explanation,
                                        bankScope: "english",
                                      },
                                    ],
                                    others
                                  );
                                  const m = pre.results[0];
                                  if (m && ["exact", "near", "semantic", "template"].includes(m.classification)) {
                                    onFlash(
                                      "err",
                                      `Publish blocked: ${m.classification} duplicate (${m.bestMatch?.confidence ?? 0}%) of ${m.bestMatch?.matchedId}.`
                                    );
                                    return;
                                  }
                                }
                              }
                              await saveEnglishQuestion({ ...q, reviewStatus: next }, adminUid);
                              onQuestionsChange(englishQuestions.map((x) => (x.id === q.id ? { ...x, reviewStatus: next } : x)));
                              onSyncGlobal?.();
                              onFlash("ok", `English question marked ${next}.`);
                            } catch (err: any) {
                              onFlash("err", err?.message || "Could not update question status.");
                            }
                          }}
                          className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-[10px] font-semibold"
                        >
                          {q.reviewStatus === "published" ? "Unpublish" : "Publish"}
                        </button>
                        <button
                          onClick={() => {
                            setEditing(q);
                            setPassage(q.passage || "");
                            setQuestion(q.question);
                            setOptA(q.option_a);
                            setOptB(q.option_b);
                            setOptC(q.option_c);
                            setOptD(q.option_d);
                            setCorrect(q.correct_answer);
                            setExplanation(q.explanation);
                            setTopic(q.topic);
                            setDifficulty(q.difficulty);
                            setAcademicLevel(q.academicLevel);
                            setExamCategory(q.examCategory);
                            setDiagramUrl(q.diagramUrl || "");
                            setReviewStatus(q.reviewStatus);
                            setSubTab("manual");
                          }}
                          className="p-1.5 rounded bg-slate-100 dark:bg-slate-800"
                          title="Edit"
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </button>
                        {confirmDeleteId === q.id ? (
                          <span className="inline-flex items-center gap-1">
                            <button
                              onClick={async () => {
                                try {
                                  await deleteEnglishQuestion(q.id);
                                  onQuestionsChange(englishQuestions.filter((x) => x.id !== q.id));
                                  onSyncGlobal?.();
                                  onFlash("ok", "English question deleted.");
                                } catch (err: any) {
                                  onFlash("err", err?.message || "Could not delete English question.");
                                } finally {
                                  setConfirmDeleteId(null);
                                }
                              }}
                              className="px-2 py-1 rounded bg-rose-600 text-white text-[10px] font-bold"
                            >
                              Confirm
                            </button>
                            <button
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 rounded bg-slate-200 dark:bg-slate-700 text-[10px] font-bold"
                            >
                              Cancel
                            </button>
                          </span>
                        ) : (
                          <button
                            onClick={() => setConfirmDeleteId(q.id)}
                            className="p-1.5 rounded bg-rose-50 dark:bg-rose-950/60 text-rose-600"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-2 text-[11px] text-slate-500">
              <span>Page {page} of {totalPages} ({filtered.length} total)</span>
              <div className="flex gap-2">
                <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-3 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40">Prev</button>
                <button disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} className="px-3 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40">Next</button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* INDEPENDENT BULK UPLOAD */}
      {subTab === "upload" && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Use of English Bulk Import</h3>
              <p className="text-slate-500 mt-0.5">
                Accepts <strong>.csv</strong>, <strong>.xlsx</strong>, and <strong>.json</strong>. Duplicates and malformed rows are detected before importing.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {(["csv", "xlsx", "json"] as const).map((fmt) => (
                <button
                  key={fmt}
                  onClick={() => downloadTemplate(fmt, "ENG", "Use of English", true)}
                  className="px-3 py-1.5 rounded-lg border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 font-semibold flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" /> .{fmt.toUpperCase()} Template
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select value={academicLevel} onChange={(e) => setAcademicLevel(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
              {ACADEMIC_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
            <select value={examCategory} onChange={(e) => setExamCategory(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
              {ACADEMIC_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <select value={importStatus} onChange={(e) => setImportStatus(e.target.value as ReviewStatus)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
              <option value="published">Import as Published</option>
              <option value="draft">Save as Draft</option>
            </select>
          </div>

          <div className="border-2 border-dashed border-sky-300 dark:border-sky-800 rounded-2xl p-6 text-center space-y-2 bg-sky-50/30 dark:bg-sky-950/15">
            <input
              type="file"
              accept=".csv,.xlsx,.xls,.json"
              onChange={(e) => handleFileSelected(e.target.files?.[0] || null)}
              className="text-xs file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:bg-sky-600 file:text-white file:font-semibold"
            />
            {selectedFile && <p className="text-[11px] text-slate-500">Selected: {selectedFile.name}</p>}
            {analyzing && (
              <p className="text-xs font-semibold text-sky-600 flex items-center justify-center gap-1.5">
                <Loader2 className="w-4 h-4 animate-spin" /> Running semantic & passage-aware duplicate detection...
              </p>
            )}
          </div>

          {preview && importCounts && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 text-center">
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <span className="block text-[10px] uppercase text-slate-500">Total</span>
                  <span className="text-base font-bold tabular-nums">{importCounts.total}</span>
                </div>
                <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800">
                  <span className="block text-[10px] uppercase text-emerald-700 dark:text-emerald-300">New / Valid</span>
                  <span className="text-base font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                    {importCounts.newCount + importCounts.legitimateVariationCount}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800">
                  <span className="block text-[10px] uppercase text-rose-700 dark:text-rose-300">Exact</span>
                  <span className="text-base font-bold text-rose-700 dark:text-rose-300 tabular-nums">{importCounts.exactCount}</span>
                </div>
                <div className="p-2.5 rounded-xl bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-800">
                  <span className="block text-[10px] uppercase text-orange-700 dark:text-orange-300">Near</span>
                  <span className="text-base font-bold text-orange-700 dark:text-orange-300 tabular-nums">{importCounts.nearCount}</span>
                </div>
                <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800">
                  <span className="block text-[10px] uppercase text-amber-700 dark:text-amber-300">Semantic</span>
                  <span className="text-base font-bold text-amber-700 dark:text-amber-300 tabular-nums">{importCounts.semanticCount}</span>
                </div>
                <div className="p-2.5 rounded-xl bg-violet-50 dark:bg-violet-950/40 border border-violet-200 dark:border-violet-800">
                  <span className="block text-[10px] uppercase text-violet-700 dark:text-violet-300">Template</span>
                  <span className="text-base font-bold text-violet-700 dark:text-violet-300 tabular-nums">{importCounts.templateCount}</span>
                </div>
                <div className="p-2.5 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800">
                  <span className="block text-[10px] uppercase text-sky-700 dark:text-sky-300">Review / Err</span>
                  <span className="text-base font-bold text-sky-700 dark:text-sky-300 tabular-nums">
                    {importCounts.needsReviewCount + importCounts.errorCount}
                  </span>
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() =>
                    exportDuplicateAuditReport(
                      "csv",
                      semanticRows.map((s) => ({
                        Row: s.row.rowNumber,
                        Topic: s.row.topic,
                        Question: s.row.question,
                        Classification: s.classification,
                        Action: s.action,
                        ConfidencePct: s.analysis?.bestMatch?.confidence ?? 0,
                        MatchedQuestion: s.analysis?.bestMatch?.matchedQuestion ?? "",
                        Reasons: s.analysis?.bestMatch?.reasons?.join(" | ") || s.row.errorMessage || "New question",
                      })),
                      "MedIQ_English_Import_Dedup_Audit"
                    )
                  }
                  className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold flex items-center gap-1"
                >
                  <Download className="w-3 h-3" /> Export Audit CSV
                </button>
              </div>

              <div className="max-h-72 overflow-y-auto overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-slate-50 dark:bg-slate-800 sticky top-0">
                    <tr>
                      <th className="p-2.5">Row</th>
                      <th className="p-2.5">Topic</th>
                      <th className="p-2.5">Question</th>
                      <th className="p-2.5">Detection</th>
                      <th className="p-2.5">Match</th>
                      <th className="p-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {semanticRows.slice(0, 120).map((s) => {
                      const bm = s.analysis?.bestMatch;
                      return (
                        <tr key={s.row.rowNumber}>
                          <td className="p-2.5 font-mono">{s.row.rowNumber}</td>
                          <td className="p-2.5 whitespace-nowrap">{s.row.topic}</td>
                          <td className="p-2.5 max-w-xs truncate">{s.row.question}</td>
                          <td className="p-2.5 whitespace-nowrap font-bold uppercase text-[10px]">
                            {s.classification === "new" ? (
                              <span className="text-emerald-600">New</span>
                            ) : s.classification === "legitimate_variation" ? (
                              <span className="text-teal-600">Valid Variation</span>
                            ) : s.classification === "error" ? (
                              <span className="text-rose-600">Error</span>
                            ) : (
                              <span className="text-amber-600">
                                {s.classification} ({bm?.confidence || 0}%)
                              </span>
                            )}
                          </td>
                          <td className="p-2.5 max-w-xs truncate text-slate-500">
                            {s.row.errorMessage || bm?.matchedQuestion || "Unique"}
                          </td>
                          <td className="p-2.5 text-right whitespace-nowrap space-x-1.5">
                            {bm && (
                              <button
                                type="button"
                                onClick={() => setInspectRow(s)}
                                className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-[10px] font-semibold inline-flex items-center gap-1"
                              >
                                <Eye className="w-3 h-3" /> Compare
                              </button>
                            )}
                            {s.classification !== "error" && (
                              <button
                                type="button"
                                onClick={() => toggleRowAction(s.row.rowNumber)}
                                className={`px-2 py-1 rounded text-[10px] font-bold ${
                                  s.action === "import"
                                    ? "bg-emerald-600 text-white"
                                    : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                                }`}
                              >
                                {s.action === "import" ? (s.overridden ? "Override: Import" : "Import") : "Skipped (Override)"}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap gap-3">
                <button
                  onClick={() => handleCommitImport(true)}
                  disabled={importing || newOnlyCount === 0}
                  className="px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-semibold flex items-center gap-2"
                >
                  {importing && <Loader2 className="w-4 h-4 animate-spin" />}
                  <ShieldCheck className="w-4 h-4" />
                  <span>Import New Questions Only ({newOnlyCount})</span>
                </button>
                {selectedRowsCount !== newOnlyCount && (
                  <button
                    onClick={() => handleCommitImport(false)}
                    disabled={importing || selectedRowsCount === 0}
                    className="px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-semibold flex items-center gap-2"
                  >
                    {importing && <Loader2 className="w-4 h-4 animate-spin" />}
                    <ShieldAlert className="w-4 h-4" />
                    <span>Import Selected ({selectedRowsCount})</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {inspectRow && inspectRow.analysis?.bestMatch && (
            <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Row #{inspectRow.row.rowNumber} Comparison ({inspectRow.classification} • {inspectRow.analysis.bestMatch.confidence}%)
                  </h4>
                  <button onClick={() => setInspectRow(null)}><X className="w-4 h-4" /></button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 space-y-1">
                    <p className="font-bold text-sky-600 uppercase text-[10px]">Uploaded Row</p>
                    <p className="font-semibold text-slate-900 dark:text-white">{inspectRow.row.question}</p>
                    <p className="text-emerald-600 font-bold">Ans: {inspectRow.row.correct_answer}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-amber-50/50 dark:bg-amber-950/30 space-y-1">
                    <p className="font-bold text-amber-700 uppercase text-[10px]">Matched Question</p>
                    <p className="font-semibold text-slate-900 dark:text-white">{inspectRow.analysis.bestMatch.matchedQuestion}</p>
                    {inspectRow.analysis.bestMatch.reasons.map((r, i) => (
                      <p key={i} className="text-slate-600 dark:text-slate-300">• {r}</p>
                    ))}
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      toggleRowAction(inspectRow.row.rowNumber);
                      setInspectRow(null);
                    }}
                    className="px-4 py-2 rounded-xl bg-sky-600 text-white font-semibold"
                  >
                    {inspectRow.action === "import" ? "Skip Row" : "Override & Import"}
                  </button>
                  <button type="button" onClick={() => setInspectRow(null)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700">
                    Close
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* MANUAL ADD / EDIT */}
      {subTab === "manual" && (
        <form onSubmit={handleSaveManual} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
          <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Plus className="w-4 h-4 text-sky-600" />
            {editing ? "Edit Use of English Question" : "Add Use of English Question"}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <select value={topic} onChange={(e) => setTopic(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
              {ENGLISH_TOPICS.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            <select value={difficulty} onChange={(e) => setDifficulty(e.target.value as QuestionDifficulty)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
              <option value="Easy">Easy</option>
              <option value="Medium">Medium</option>
              <option value="Intermediate">Intermediate</option>
              <option value="Hard">Hard</option>
              <option value="Advanced">Advanced</option>
            </select>
            <select value={academicLevel} onChange={(e) => setAcademicLevel(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
              {ACADEMIC_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
            <select value={reviewStatus} onChange={(e) => setReviewStatus(e.target.value as ReviewStatus)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
              <option value="published">Published</option>
              <option value="draft">Draft</option>
              <option value="pending">Pending Review</option>
            </select>
          </div>

          <textarea
            rows={2}
            value={passage}
            onChange={(e) => setPassage(e.target.value)}
            placeholder="Optional comprehension passage (for Comprehension questions)..."
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
          />

          <textarea
            rows={3}
            required
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Question prompt..."
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
          />

          {manualSemanticWarning && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-[11px] space-y-2">
              <p className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 shrink-0" /> Potential {manualSemanticWarning.category} duplicate detected ({manualSemanticWarning.confidence}% match)
              </p>
              <p className="text-slate-700 dark:text-slate-300">
                Existing: &ldquo;{manualSemanticWarning.matchedQuestion}&rdquo;
              </p>
              {["exact", "near", "semantic", "template"].includes(manualSemanticWarning.category) && (
                <label className="flex items-center gap-2 font-semibold text-amber-900 dark:text-amber-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowManualDupOverride}
                    onChange={(e) => setAllowManualDupOverride(e.target.checked)}
                  />
                  <span>I reviewed this match and still want to save (override duplicate guard).</span>
                </label>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input required value={optA} onChange={(e) => setOptA(e.target.value)} placeholder="Option A" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
            <input required value={optB} onChange={(e) => setOptB(e.target.value)} placeholder="Option B" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
            <input value={optC} onChange={(e) => setOptC(e.target.value)} placeholder="Option C" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
            <input value={optD} onChange={(e) => setOptD(e.target.value)} placeholder="Option D" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <select value={correct} onChange={(e) => setCorrect(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono">
              <option value="A">Correct Answer: A</option>
              <option value="B">Correct Answer: B</option>
              <option value="C">Correct Answer: C</option>
              <option value="D">Correct Answer: D</option>
            </select>
            <label className="flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 cursor-pointer">
              <ImagePlus className="w-4 h-4 text-sky-600" />
              <span className="truncate">{uploadingImg ? "Uploading..." : diagramUrl ? "Image attached ✓" : "Optional image / diagram"}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleImageUpload(f);
                }}
              />
            </label>
          </div>

          <textarea
            rows={2}
            value={explanation}
            onChange={(e) => setExplanation(e.target.value)}
            placeholder="Detailed explanation for students..."
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
          />

          <button type="submit" className="px-6 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-semibold">
            {editing ? "Update English Question" : "Save English Question"}
          </button>
        </form>
      )}

      {/* HISTORY */}
      {subTab === "history" && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">English Upload History</h3>
          {englishHistory.length === 0 ? (
            <p className="py-8 text-center text-slate-500">No English bulk imports recorded yet.</p>
          ) : (
            <div className="space-y-2.5">
              {englishHistory.map((h) => (
                <div key={h.id} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 dark:text-white">{h.fileName} ({h.format})</span>
                    <span className="text-[10px] text-slate-400">{new Date(h.createdAt).toLocaleString()}</span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                    Imported <strong className="text-emerald-600">{h.importedCount}</strong> / {h.totalRows} •
                    Skipped <strong>{h.skippedCount}</strong> • Errors <strong className="text-rose-600">{h.errorCount}</strong>
                  </p>
                  {h.errors?.length > 0 && (
                    <ul className="text-[10px] text-rose-600 dark:text-rose-400 list-disc list-inside space-y-0.5">
                      {h.errors.slice(0, 5).map((err, i) => <li key={i}>{err}</li>)}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
