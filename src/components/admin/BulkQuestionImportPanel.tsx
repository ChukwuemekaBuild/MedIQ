import React, { useMemo, useState } from "react";
import { AcademicCourse, Question, ReviewStatus, UploadHistoryRecord } from "../../types";
import { ACADEMIC_CATEGORIES, ACADEMIC_LEVELS } from "../../data/initialCourses";
import {
  batchSaveBankQuestions,
  logAdminAction,
  makeDocId,
  saveUploadHistory,
} from "../../services/firestoreService";
import {
  downloadTemplate,
  ImportParseSummary,
  normalizeQuestionText,
  parseQuestionFile,
} from "../../utils/questionImport";
import { AlertCircle, CheckCircle2, Download, Loader2, Upload } from "lucide-react";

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
  const [courseId, setCourseId] = useState(courses[0]?.id || "");
  const [academicLevel, setAcademicLevel] = useState("100 Level");
  const [examCategory, setExamCategory] = useState("University");
  const [publishMode, setPublishMode] = useState<ReviewStatus>("published");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportParseSummary | null>(null);
  const [importing, setImporting] = useState(false);

  const selectedCourse = courses.find((c) => c.id === courseId) || courses[0];

  const existingTexts = useMemo(
    () => new Set(questions.map((q) => normalizeQuestionText(q.question))),
    [questions]
  );

  const handleFileChange = async (file: File | null) => {
    setSelectedFile(file);
    setPreview(null);
    if (!file) return;
    try {
      const parsed = await parseQuestionFile(file, {
        existingQuestionTexts: existingTexts,
        defaultSubject: selectedCourse ? `${selectedCourse.code} - ${selectedCourse.title}` : "General",
        defaultCourseCode: selectedCourse?.code || "",
        defaultAcademicLevel: selectedCourse?.academicLevel || academicLevel,
        defaultExamCategory: selectedCourse?.category || examCategory,
      });
      setPreview(parsed);
    } catch (err: any) {
      onFlash("err", err?.message || "Failed to parse uploaded file.");
    }
  };

  const handleImport = async () => {
    if (!preview || !selectedFile) return;
    const valid = preview.rows.filter((r) => r.status === "valid");
    if (valid.length === 0) {
      onFlash("err", "No valid new questions to import.");
      return;
    }

    setImporting(true);
    try {
      const now = new Date().toISOString();
      const newQuestions: Question[] = valid.map((r, i) => {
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

      const hist: UploadHistoryRecord = {
        id: makeDocId("hist_q"),
        bankScope: "course",
        fileName: selectedFile.name,
        format: preview.format,
        courseCode: selectedCourse?.code || "MIXED",
        totalRows: preview.totalRows,
        importedCount: newQuestions.length,
        skippedCount: preview.duplicateCount,
        errorCount: preview.errorCount,
        errors: preview.rows
          .filter((r) => r.status !== "valid")
          .slice(0, 50)
          .map((r) => `Row ${r.rowNumber}: ${r.errorMessage}`),
        uploadedBy: adminUid,
        uploadedByEmail: adminEmail,
        createdAt: now,
      };
      await saveUploadHistory(hist);
      await logAdminAction(
        adminUid,
        adminEmail,
        "BULK_QUESTION_IMPORT",
        `${newQuestions.length} imported into ${hist.courseCode}`
      );

      onImported(newQuestions);
      onHistoryAdded(hist);
      setPreview(null);
      setSelectedFile(null);
      onFlash(
        "ok",
        `Imported ${newQuestions.length} question(s). Skipped ${hist.skippedCount} duplicate(s), ${hist.errorCount} error(s).`
      );
    } catch (err: any) {
      onFlash("err", err?.message || "Bulk import failed.");
    } finally {
      setImporting(false);
    }
  };

  const courseHistory = uploadHistory.filter((h) => h.bankScope === "course");

  return (
    <div className="space-y-5 text-xs">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Upload className="w-4 h-4 text-teal-600" /> Bulk Course Question Import (CSV / XLSX / JSON)
            </h3>
            <p className="text-slate-500 mt-0.5">
              For course-code question banks only. Use the dedicated <strong>English Question Bank</strong> tab for Use of English uploads.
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
        </div>

        {preview && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                <span className="block text-[10px] uppercase text-slate-500">Total Rows</span>
                <span className="text-lg font-bold tabular-nums">{preview.totalRows}</span>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800">
                <span className="block text-[10px] uppercase text-emerald-700 dark:text-emerald-300">Valid New</span>
                <span className="text-lg font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">{preview.validCount}</span>
              </div>
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800">
                <span className="block text-[10px] uppercase text-amber-700 dark:text-amber-300">Duplicates</span>
                <span className="text-lg font-bold text-amber-700 dark:text-amber-300 tabular-nums">{preview.duplicateCount}</span>
              </div>
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800">
                <span className="block text-[10px] uppercase text-rose-700 dark:text-rose-300">Errors</span>
                <span className="text-lg font-bold text-rose-700 dark:text-rose-300 tabular-nums">{preview.errorCount}</span>
              </div>
            </div>

            <div className="max-h-72 overflow-y-auto overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
              <table className="w-full text-left text-[11px]">
                <thead className="bg-slate-50 dark:bg-slate-800 sticky top-0">
                  <tr>
                    <th className="p-2.5">Row</th>
                    <th className="p-2.5">Course</th>
                    <th className="p-2.5">Question</th>
                    <th className="p-2.5">Ans</th>
                    <th className="p-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {preview.rows.slice(0, 120).map((r) => (
                    <tr key={r.rowNumber}>
                      <td className="p-2.5 font-mono">{r.rowNumber}</td>
                      <td className="p-2.5 font-mono">{r.courseCode || selectedCourse?.code || "—"}</td>
                      <td className="p-2.5 max-w-xs truncate">{r.question}</td>
                      <td className="p-2.5 font-mono font-bold">{r.correct_answer}</td>
                      <td className="p-2.5">
                        {r.status === "valid" ? (
                          <span className="text-emerald-600 font-semibold flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> Ready</span>
                        ) : (
                          <span className={`${r.status === "duplicate" ? "text-amber-600" : "text-rose-600"} font-semibold flex items-center gap-1`}>
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" /> {r.errorMessage}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <button
              onClick={handleImport}
              disabled={importing || preview.validCount === 0}
              className="px-6 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white font-semibold flex items-center gap-2"
            >
              {importing && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Import {preview.validCount} Valid Question(s)</span>
            </button>
          </div>
        )}
      </div>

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
