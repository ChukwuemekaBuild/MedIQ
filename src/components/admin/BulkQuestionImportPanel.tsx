import React, { useMemo, useState } from "react";
import { AcademicCourse, Question, ReviewStatus, UploadHistoryRecord } from "../../types";
import { ACADEMIC_CATEGORIES, ACADEMIC_LEVELS } from "../../data/initialCourses";
import { useFirebase } from "../../contexts/FirebaseContext";
import {
  batchSaveBankQuestions,
  logAdminAction,
  makeDocId,
  saveDedupExclusion,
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
import { analyzeImportBatch, canonicalPairKey, DedupQuestionInput } from "../../../shared/semanticDedup";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Eye,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Upload,
  X,
} from "lucide-react";

interface BulkQuestionImportPanelProps {
  courses: AcademicCourse[];
  questions: Question[];
  uploadHistory: UploadHistoryRecord[];
  adminUid: string;
  adminEmail?: string;
  onImported: (items: Question[]) => void;
  onHistoryAdded: (rec: UploadHistoryRecord) => void;
  onFlash: (type: "ok" | "err", text: string) => void;
}

const BADGE_STYLES: Record<string, { label: string; cls: string }> = {
  new: { label: "New", cls: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300" },
  legitimate_variation: { label: "Valid Variation", cls: "bg-teal-100 text-teal-700 dark:bg-teal-950 dark:text-teal-300" },
  exact: { label: "Exact Duplicate", cls: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300" },
  near: { label: "Near Duplicate", cls: "bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300" },
  semantic: { label: "Likely Semantic", cls: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  template: { label: "Possible Template", cls: "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300" },
  needs_review: { label: "Requires Review", cls: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300" },
  error: { label: "Row Error", cls: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300" },
};

export const BulkQuestionImportPanel: React.FC<BulkQuestionImportPanelProps> = ({
  courses,
  questions,
  uploadHistory,
  adminUid,
  adminEmail,
  onImported,
  onHistoryAdded,
  onFlash,
}) => {
  const { firebaseUser } = useFirebase();
  const [courseId, setCourseId] = useState(courses[0]?.id || "");
  const [academicLevel, setAcademicLevel] = useState("100 Level");
  const [examCategory, setExamCategory] = useState("University");
  const [publishMode, setPublishMode] = useState<ReviewStatus>("published");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportParseSummary | null>(null);
  const [semanticRows, setSemanticRows] = useState<SemanticImportRowState[]>([]);
  const [counts, setCounts] = useState<{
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
  const [filterCat, setFilterCat] = useState<string>("all");
  const [analyzing, setAnalyzing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [inspectRow, setInspectRow] = useState<SemanticImportRowState | null>(null);

  const selectedCourse = courses.find((c) => c.id === courseId) || courses[0];

  const existingTexts = useMemo(
    () => new Set(questions.map((q) => normalizeQuestionText(q.question))),
    [questions]
  );

  const existingDedupInputs: DedupQuestionInput[] = useMemo(
    () =>
      questions
        .filter((q) => q.reviewStatus !== "archived" && q.dedupStatus !== "archived_duplicate")
        .map((q) => ({
          id: q.id,
          question: q.question,
          option_a: q.option_a,
          option_b: q.option_b,
          option_c: q.option_c,
          option_d: q.option_d,
          correct_answer: q.correct_answer,
          subject: q.subject,
          topic: q.topic,
          courseId: q.courseId,
          courseCode: q.courseCode,
          explanation: q.explanation,
          learningObjective: q.learningObjective,
          reviewStatus: q.reviewStatus,
          bankScope: "course",
        })),
    [questions]
  );

  const handleFileChange = async (file: File | null) => {
    setSelectedFile(file);
    setPreview(null);
    setSemanticRows([]);
    setCounts(null);
    setFilterCat("all");
    if (!file) return;
    setAnalyzing(true);
    try {
      const parsed = await parseQuestionFile(file, {
        existingQuestionTexts: existingTexts,
        defaultSubject: selectedCourse ? `${selectedCourse.code} - ${selectedCourse.title}` : "General",
        defaultCourseCode: selectedCourse?.code || "",
        defaultAcademicLevel: selectedCourse?.academicLevel || academicLevel,
        defaultExamCategory: selectedCourse?.category || examCategory,
      });
      setPreview(parsed);

      const authToken = firebaseUser ? await firebaseUser.getIdToken().catch(() => undefined) : undefined;
      const semanticResult = await runSemanticImportCheck({
        rows: parsed.rows,
        existingQuestions: existingDedupInputs,
        bankScope: "course",
        authToken,
      });
      setSemanticRows(semanticResult.rowStates);
      setCounts(semanticResult.counts);
    } catch (err: any) {
      onFlash("err", err?.message || "Failed to parse uploaded file.");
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

  const selectedToImport = semanticRows.filter((s) => s.action === "import" && s.classification !== "error");
  const newOnlyCount = semanticRows.filter(
    (s) => s.classification === "new" || s.classification === "legitimate_variation"
  ).length;

  const commitImport = async (onlyCleanNew: boolean) => {
    if (!preview || !selectedFile) return;
    const rawTargets = onlyCleanNew
      ? semanticRows.filter((s) => s.classification === "new" || s.classification === "legitimate_variation")
      : selectedToImport;

    // Defensive final check right before Firestore write against currently loaded bank
    const finalScreen = analyzeImportBatch(
      rawTargets.map((item) => ({
        id: `precommit_${item.row.rowNumber}`,
        rowNumber: item.row.rowNumber,
        question: item.row.question,
        option_a: item.row.option_a,
        option_b: item.row.option_b,
        option_c: item.row.option_c,
        option_d: item.row.option_d,
        correct_answer: item.row.correct_answer,
        subject: item.row.subject,
        topic: item.row.topic,
        courseCode: item.row.courseCode,
        explanation: item.row.explanation,
        learningObjective: item.row.learningObjective,
        bankScope: "course",
      })),
      existingDedupInputs
    );
    const targets = rawTargets.filter((item, idx) => {
      if (item.overridden) return true;
      const cls = finalScreen.results[idx]?.classification;
      return cls === "new" || cls === "legitimate_variation";
    });

    if (targets.length === 0) {
      onFlash("err", "No eligible non-duplicate questions selected to import.");
      return;
    }

    setImporting(true);
    try {
      const now = new Date().toISOString();
      const newQuestions: Question[] = targets.map((item, i) => {
        const r = item.row;
        const matchedCourse =
          courses.find((c) => r.courseCode && c.code.toUpperCase() === r.courseCode.toUpperCase()) ||
          selectedCourse;
        return {
          id: makeDocId(`bq_${i}`),
          question: r.question,
          questionType: "mcq",
          option_a: r.option_a,
          option_b: r.option_b,
          option_c: r.option_c,
          option_d: r.option_d,
          correct_answer: r.correct_answer,
          explanation: r.explanation,
          learningObjective: r.learningObjective,
          topic: r.topic,
          subject: matchedCourse ? matchedCourse.title : r.subject,
          courseId: matchedCourse?.id || "",
          courseCode: matchedCourse?.code || r.courseCode || "",
          courseTitle: matchedCourse?.title || r.subject,
          academicLevel: r.academicLevel || matchedCourse?.academicLevel || academicLevel,
          semester: matchedCourse?.semester || "First Semester",
          examCategory: r.examCategory || examCategory,
          diagramUrl: r.diagramUrl,
          difficulty: r.difficulty,
          sourceClassification: "VERIFIED",
          reviewStatus: publishMode,
          dedupStatus: item.overridden ? "kept_both" : "unique",
          source: {
            title: `Bulk Import (${selectedFile.name})`,
            author: adminEmail || "Administrator",
            reference: matchedCourse?.code || r.courseCode || "Import",
          },
          createdBy: adminUid,
          createdAt: now,
          updatedAt: now,
        };
      });

      await batchSaveBankQuestions(newQuestions, adminUid);

      // Persist admin overrides as exclusions so future audits remember them
      for (let i = 0; i < targets.length; i++) {
        const item = targets[i];
        const savedQ = newQuestions[i];
        if (item.overridden && item.analysis?.bestMatch?.matchedSource === "database") {
          const matchedId = item.analysis.bestMatch.matchedId;
          const pKey = canonicalPairKey(savedQ.id, matchedId);
          await saveDedupExclusion({
            id: makeDocId("excl"),
            pairKey: pKey,
            primaryId: matchedId,
            secondaryId: savedQ.id,
            decision: "kept_both",
            reason: `Overridden during bulk import (${selectedFile.name})`,
            primaryPreview: item.analysis.bestMatch.matchedQuestion.slice(0, 200),
            secondaryPreview: savedQ.question.slice(0, 200),
            createdBy: adminUid,
            createdByEmail: adminEmail,
            createdAt: now,
          }).catch(() => undefined);
        }
      }

      const skippedDuplicateCount = semanticRows.filter(
        (s) => s.action === "skip" && s.classification !== "error"
      ).length;
      const errorCount = semanticRows.filter((s) => s.classification === "error").length;

      const hist: UploadHistoryRecord = {
        id: makeDocId("hist_q"),
        bankScope: "course",
        fileName: selectedFile.name,
        format: preview.format,
        courseCode: selectedCourse?.code || "MIXED",
        totalRows: preview.totalRows,
        importedCount: newQuestions.length,
        skippedCount: onlyCleanNew ? preview.totalRows - newQuestions.length - errorCount : skippedDuplicateCount,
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
      await saveUploadHistory(hist);
      await logAdminAction(
        adminUid,
        adminEmail,
        "BULK_QUESTION_IMPORT",
        `${newQuestions.length} imported into ${hist.courseCode} (${hist.skippedCount} semantic/exact duplicates blocked)`
      );

      onImported(newQuestions);
      onHistoryAdded(hist);
      setPreview(null);
      setSemanticRows([]);
      setCounts(null);
      setSelectedFile(null);
      onFlash(
        "ok",
        `Imported ${newQuestions.length} question(s). Blocked/skipped ${hist.skippedCount} duplicate(s), ${hist.errorCount} error(s).`
      );
    } catch (err: any) {
      onFlash("err", err?.message || "Bulk import failed.");
    } finally {
      setImporting(false);
    }
  };

  const handleExportReport = (fmt: "csv" | "json") => {
    if (semanticRows.length === 0) return;
    const rows = semanticRows.map((s) => ({
      Row: s.row.rowNumber,
      Course: s.row.courseCode || selectedCourse?.code || "",
      Question: s.row.question,
      Classification: s.classification,
      Action: s.action,
      Overridden: s.overridden ? "Yes" : "No",
      ConfidencePct: s.analysis?.bestMatch?.confidence ?? 0,
      MatchedSource: s.analysis?.bestMatch?.matchedSource ?? "",
      MatchedQuestion: s.analysis?.bestMatch?.matchedQuestion ?? "",
      Reasons: s.analysis?.bestMatch?.reasons?.join(" | ") || s.row.errorMessage || "Clean new question",
    }));
    exportDuplicateAuditReport(
      fmt,
      rows,
      `MedIQ_Import_Dedup_Audit_${selectedCourse?.code || "Course"}`
    );
  };

  const displayedRows = useMemo(() => {
    if (filterCat === "all") return semanticRows;
    if (filterCat === "flagged") {
      return semanticRows.filter((s) =>
        ["exact", "near", "semantic", "template", "needs_review"].includes(s.classification)
      );
    }
    return semanticRows.filter((s) => s.classification === filterCat);
  }, [semanticRows, filterCat]);

  const courseHistory = uploadHistory.filter((h) => h.bankScope === "course");

  return (
    <div className="space-y-5 text-xs">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Upload className="w-4 h-4 text-teal-600" /> Bulk Course Question Import (Semantic Dedup Guarded)
            </h3>
            <p className="text-slate-500 mt-0.5">
              Every uploaded row is screened semantically against both the live database and earlier rows in your file before saving.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {(["csv", "xlsx", "json"] as const).map((fmt) => (
              <button
                key={fmt}
                onClick={() =>
                  downloadTemplate(
                    fmt,
                    selectedCourse?.code || "BIO101",
                    selectedCourse?.title || "Biology",
                    false
                  )
                }
                className="px-3 py-1.5 rounded-lg border border-teal-200 dark:border-teal-800 text-teal-700 dark:text-teal-300 font-semibold flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" /> .{fmt.toUpperCase()} Template
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <select
            value={courseId || selectedCourse?.id || ""}
            onChange={(e) => setCourseId(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
          >
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} — {c.title}
              </option>
            ))}
            {courses.length === 0 && <option value="">Default (Course from file)</option>}
          </select>
          <select value={academicLevel} onChange={(e) => setAcademicLevel(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
            {ACADEMIC_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
          <select value={examCategory} onChange={(e) => setExamCategory(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
            {ACADEMIC_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select value={publishMode} onChange={(e) => setPublishMode(e.target.value as ReviewStatus)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
            <option value="published">Publish Immediately</option>
            <option value="draft">Save as Draft</option>
          </select>
        </div>

        <div className="border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-6 text-center space-y-2">
          <input
            type="file"
            accept=".csv,.xlsx,.xls,.json"
            onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
            className="text-xs file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:bg-teal-600 file:text-white file:font-semibold"
          />
          {selectedFile && <p className="text-[11px] text-slate-500">Selected: {selectedFile.name}</p>}
          {analyzing && (
            <p className="text-xs font-semibold text-teal-600 flex items-center justify-center gap-1.5">
              <Loader2 className="w-4 h-4 animate-spin" /> Running semantic & template similarity analysis...
            </p>
          )}
        </div>

        {preview && counts && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 text-center">
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                <span className="block text-[10px] uppercase text-slate-500">Total</span>
                <span className="text-base font-bold tabular-nums">{counts.total}</span>
              </div>
              <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800">
                <span className="block text-[10px] uppercase text-emerald-700 dark:text-emerald-300">New / Valid</span>
                <span className="text-base font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {counts.newCount + counts.legitimateVariationCount}
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800">
                <span className="block text-[10px] uppercase text-rose-700 dark:text-rose-300">Exact</span>
                <span className="text-base font-bold text-rose-700 dark:text-rose-300 tabular-nums">{counts.exactCount}</span>
              </div>
              <div className="p-2.5 rounded-xl bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-800">
                <span className="block text-[10px] uppercase text-orange-700 dark:text-orange-300">Near</span>
                <span className="text-base font-bold text-orange-700 dark:text-orange-300 tabular-nums">{counts.nearCount}</span>
              </div>
              <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800">
                <span className="block text-[10px] uppercase text-amber-700 dark:text-amber-300">Semantic</span>
                <span className="text-base font-bold text-amber-700 dark:text-amber-300 tabular-nums">{counts.semanticCount}</span>
              </div>
              <div className="p-2.5 rounded-xl bg-violet-50 dark:bg-violet-950/40 border border-violet-200 dark:border-violet-800">
                <span className="block text-[10px] uppercase text-violet-700 dark:text-violet-300">Template</span>
                <span className="text-base font-bold text-violet-700 dark:text-violet-300 tabular-nums">{counts.templateCount}</span>
              </div>
              <div className="p-2.5 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800">
                <span className="block text-[10px] uppercase text-sky-700 dark:text-sky-300">Review / Err</span>
                <span className="text-base font-bold text-sky-700 dark:text-sky-300 tabular-nums">
                  {counts.needsReviewCount + counts.errorCount}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: "all", label: `All (${semanticRows.length})` },
                  { id: "new", label: `New (${counts.newCount})` },
                  { id: "flagged", label: "Flagged Duplicates" },
                  { id: "legitimate_variation", label: `Safe Variations (${counts.legitimateVariationCount})` },
                  { id: "error", label: `Errors (${counts.errorCount})` },
                ].map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setFilterCat(f.id)}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${
                      filterCat === f.id
                        ? "bg-teal-600 text-white border-teal-600"
                        : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => handleExportReport("csv")}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold flex items-center gap-1"
                >
                  <Download className="w-3 h-3" /> Audit CSV
                </button>
                <button
                  onClick={() => handleExportReport("json")}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold flex items-center gap-1"
                >
                  <Download className="w-3 h-3" /> Audit JSON
                </button>
              </div>
            </div>

            <div className="max-h-80 overflow-y-auto overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
              <table className="w-full text-left text-[11px]">
                <thead className="bg-slate-50 dark:bg-slate-800 sticky top-0">
                  <tr>
                    <th className="p-2.5">Row</th>
                    <th className="p-2.5">Course</th>
                    <th className="p-2.5">Question</th>
                    <th className="p-2.5">Detection</th>
                    <th className="p-2.5">Match Info</th>
                    <th className="p-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {displayedRows.slice(0, 150).map((s) => {
                    const badge = BADGE_STYLES[s.classification] || BADGE_STYLES.new;
                    const bm = s.analysis?.bestMatch;
                    return (
                      <tr key={s.row.rowNumber}>
                        <td className="p-2.5 font-mono">{s.row.rowNumber}</td>
                        <td className="p-2.5 font-mono">{s.row.courseCode || selectedCourse?.code || "—"}</td>
                        <td className="p-2.5 max-w-xs truncate font-medium text-slate-900 dark:text-white">
                          {s.row.question}
                        </td>
                        <td className="p-2.5 whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${badge.cls}`}>
                            {badge.label}
                            {bm ? ` (${bm.confidence}%)` : ""}
                          </span>
                        </td>
                        <td className="p-2.5 max-w-xs truncate text-slate-500">
                          {s.row.errorMessage ? (
                            <span className="text-rose-600">{s.row.errorMessage}</span>
                          ) : bm ? (
                            <span>
                              {bm.matchedSource === "uploaded_file" ? `File row ${bm.matchedRowNumber}` : "DB"}:{" "}
                              {bm.matchedQuestion}
                            </span>
                          ) : (
                            <span className="text-emerald-600 flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" /> Unique concept
                            </span>
                          )}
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

            <div className="flex flex-wrap items-center gap-3">
              <button
                onClick={() => commitImport(true)}
                disabled={importing || newOnlyCount === 0}
                className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white font-semibold flex items-center gap-2"
              >
                {importing && <Loader2 className="w-4 h-4 animate-spin" />}
                <ShieldCheck className="w-4 h-4" />
                <span>Import New Questions Only ({newOnlyCount})</span>
              </button>

              {selectedToImport.length !== newOnlyCount && (
                <button
                  onClick={() => commitImport(false)}
                  disabled={importing || selectedToImport.length === 0}
                  className="px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-semibold flex items-center gap-2"
                >
                  {importing && <Loader2 className="w-4 h-4 animate-spin" />}
                  <ShieldAlert className="w-4 h-4" />
                  <span>Import Selected ({selectedToImport.length} incl. overrides)</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Side-by-side comparison modal */}
      {inspectRow && inspectRow.analysis?.bestMatch && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-3xl w-full p-5 space-y-4 max-h-[88vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  Upload Row #{inspectRow.row.rowNumber} vs Matched Question
                </h4>
                <p className="text-[11px] text-slate-500">
                  Category: <strong>{inspectRow.classification}</strong> • Confidence:{" "}
                  <strong>{inspectRow.analysis.bestMatch.confidence}%</strong>
                </p>
              </div>
              <button onClick={() => setInspectRow(null)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2">
                <p className="text-[10px] font-bold uppercase text-teal-600">Incoming Upload Row #{inspectRow.row.rowNumber}</p>
                <p className="font-semibold text-slate-900 dark:text-white">{inspectRow.row.question}</p>
                <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                  <li>A) {inspectRow.row.option_a}</li>
                  <li>B) {inspectRow.row.option_b}</li>
                  {inspectRow.row.option_c && <li>C) {inspectRow.row.option_c}</li>}
                  {inspectRow.row.option_d && <li>D) {inspectRow.row.option_d}</li>}
                </ul>
                <p className="text-[11px] font-bold text-emerald-600">Answer: {inspectRow.row.correct_answer}</p>
              </div>

              <div className="p-3.5 rounded-xl bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800 space-y-2">
                <p className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-300">
                  Existing Match (
                  {inspectRow.analysis.bestMatch.matchedSource === "uploaded_file"
                    ? `Uploaded File Row #${inspectRow.analysis.bestMatch.matchedRowNumber}`
                    : `Database • ${inspectRow.analysis.bestMatch.matchedCourseOrSubject || ""}`}
                  )
                </p>
                <p className="font-semibold text-slate-900 dark:text-white">
                  {inspectRow.analysis.bestMatch.matchedQuestion}
                </p>
                {inspectRow.analysis.bestMatch.matchedAnswer && (
                  <p className="text-[11px] font-bold text-emerald-600">
                    Resolved Answer: {inspectRow.analysis.bestMatch.matchedAnswer}
                  </p>
                )}
                <div className="pt-2 space-y-1">
                  <p className="text-[10px] font-bold uppercase text-slate-500">Detection Reasoning</p>
                  {inspectRow.analysis.bestMatch.reasons.map((r, i) => (
                    <p key={i} className="text-[11px] text-slate-600 dark:text-slate-300 flex items-start gap-1">
                      <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" /> {r}
                    </p>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  toggleRowAction(inspectRow.row.rowNumber);
                  setInspectRow(null);
                }}
                className="px-4 py-2 rounded-xl bg-teal-600 text-white font-semibold text-xs"
              >
                {inspectRow.action === "import" ? "Mark as Skip" : "Override & Allow Import"}
              </button>
              <button
                type="button"
                onClick={() => setInspectRow(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold text-xs"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {courseHistory.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2.5">
          <h4 className="text-sm font-bold text-slate-900 dark:text-white">Course Import History</h4>
          {courseHistory.slice(0, 15).map((h) => (
            <div key={h.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
              <div>
                <span className="font-mono font-bold text-teal-600 mr-2">{h.courseCode || "MIXED"}</span>
                <span className="font-semibold text-slate-900 dark:text-white">{h.fileName}</span>
                <span className="text-slate-500 ml-2">
                  +{h.importedCount} imported • {h.skippedCount} skipped • {h.errorCount} errors
                </span>
              </div>
              <span className="text-slate-400 shrink-0">{new Date(h.createdAt).toLocaleString()}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
