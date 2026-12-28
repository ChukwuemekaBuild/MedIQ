import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  FileText,
  FlaskConical,
  HelpCircle,
  KeyRound,
  Layers,
  ListChecks,
  Loader2,
  Lock,
  MessageSquare,
  Printer,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  AlertCircle,
  CheckCircle2,
  Globe,
  Eye,
  FileImage,
  X,
} from "lucide-react";
import { useFirebase } from "../contexts/FirebaseContext";
import {
  deleteStudentUploadDoc,
  fetchStudentUploads,
  logAiUsage,
  makeDocId,
  saveStudentUpload,
  updateStudentUploadMeta,
} from "../services/firestoreService";
import { AcademicCourse, PlatformConfig, StudentUpload } from "../types";
import { MarkdownView } from "./MarkdownView";

interface MyUploadsProps {
  courses: AcademicCourse[];
  platformConfig: PlatformConfig;
  onOpenAuth: () => void;
}

type ToolId =
  | "summarize_all"
  | "summarize_chapters"
  | "explain_simple"
  | "definitions"
  | "key_points"
  | "revision_notes"
  | "practice_questions"
  | "flashcards"
  | "formulas"
  | "exam_topics"
  | "ask";

const AI_TOOLS: { id: ToolId; label: string; shortDesc: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "summarize_all", label: "Summarize All", shortDesc: "Full document overview", icon: FileText },
  { id: "summarize_chapters", label: "Chapter Breakdown", shortDesc: "Section-by-section summary", icon: Layers },
  { id: "explain_simple", label: "Explain Simply", shortDesc: "Plain-language concepts", icon: Sparkles },
  { id: "definitions", label: "Key Definitions", shortDesc: "Academic glossary", icon: BookOpen },
  { id: "key_points", label: "Key Points", shortDesc: "High-yield bullets", icon: ListChecks },
  { id: "revision_notes", label: "Revision Notes", shortDesc: "Exam-ready notes", icon: CheckCircle2 },
  { id: "practice_questions", label: "Practice Questions", shortDesc: "MCQs & short answers", icon: HelpCircle },
  { id: "flashcards", label: "Flashcards", shortDesc: "Front/back study cards", icon: KeyRound },
  { id: "formulas", label: "Formulas & Equations", shortDesc: "Variables & relationships", icon: FlaskConical },
  { id: "exam_topics", label: "Important Topics", shortDesc: "Prioritized exam focus", icon: ExternalLink },
];

const formatBytes = (bytes: number) => {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const getExpiryLabel = (expiresAt: string) => {
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (Number.isNaN(diffMs) || diffMs <= 0) return "Expired";
  const hours = Math.floor(diffMs / (1000 * 60 * 60));
  if (hours < 24) return `${Math.max(1, hours)}h left`;
  const days = Math.ceil(hours / 24);
  return `${days}d left`;
};

export const MyUploads: React.FC<MyUploadsProps> = ({
  courses,
  platformConfig,
  onOpenAuth,
}) => {
  const { firebaseUser } = useFirebase();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [uploads, setUploads] = useState<StudentUpload[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Upload metadata form
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [courseCode, setCourseCode] = useState("");

  // AI study tools state
  const [activeTool, setActiveTool] = useState<ToolId>("summarize_all");
  const [runningTool, setRunningTool] = useState<ToolId | null>(null);
  const [askQuestion, setAskQuestion] = useState("");
  const [allowExternal, setAllowExternal] = useState(false);
  const [externalSources, setExternalSources] = useState<{ title?: string; url?: string }[]>([]);
  const [showPreview, setShowPreview] = useState(false);
  const [editingUploadId, setEditingUploadId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editCourseCode, setEditCourseCode] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const retentionDays = platformConfig.studentUploadRetentionDays || 7;
  const maxUploadMb = platformConfig.maxStudentUploadMb || 15;

  const selectedUpload = useMemo(
    () => uploads.find((u) => u.id === selectedId) || null,
    [uploads, selectedId]
  );

  useEffect(() => {
    if (!firebaseUser) {
      setUploads([]);
      setSelectedId(null);
      return;
    }
    setLoading(true);
    fetchStudentUploads(firebaseUser.uid)
      .then((list) => {
        setUploads(list);
        if (list.length > 0 && !selectedId) setSelectedId(list[0].id);
      })
      .catch((err) => setErrorMsg(err?.message || "Failed to load your private uploads."))
      .finally(() => setLoading(false));
  }, [firebaseUser]);

  const activeOutput = useMemo(() => {
    if (!selectedUpload?.aiOutputs) return "";
    return selectedUpload.aiOutputs[activeTool] || "";
  }, [selectedUpload, activeTool]);

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0] || null;
    setErrorMsg("");
    if (!f) {
      setSelectedFile(null);
      return;
    }
    if (f.size > maxUploadMb * 1024 * 1024) {
      setErrorMsg(`File exceeds the ${maxUploadMb} MB limit for personal uploads.`);
      e.target.value = "";
      return;
    }
    setSelectedFile(f);
    if (!title.trim()) {
      setTitle(f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "));
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      onOpenAuth();
      return;
    }
    if (!selectedFile) {
      setErrorMsg("Please choose a file to upload (PDF, DOCX, PPTX, TXT, PNG, JPG, or WEBP).");
      return;
    }
    setUploading(true);
    setErrorMsg("");
    setSuccessMsg("");

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);
      formData.append("ownerId", firebaseUser.uid);
      formData.append("retentionDays", String(retentionDays));

      const resp = await fetch("/api/student-uploads/upload", {
        method: "POST",
        headers: { "x-user-id": firebaseUser.uid },
        body: formData,
      });
      const json = await resp.json();
      if (!resp.ok || !json.success) {
        throw new Error(json.error || "Upload failed.");
      }

      const uploaded = json.file;
      const record: StudentUpload = {
        id: makeDocId("supl"),
        userId: firebaseUser.uid,
        title: (title.trim() || uploaded.originalName).slice(0, 160),
        fileName: uploaded.originalName,
        storedFileName: uploaded.storedFileName,
        fileUrl: uploaded.fileUrl,
        fileType: uploaded.fileType,
        mimeType: uploaded.mimeType,
        fileSizeBytes: uploaded.size,
        courseCode: courseCode || undefined,
        retentionDays: uploaded.retentionDays || retentionDays,
        expiresAt: uploaded.expiresAt,
        extractedTextPreview: uploaded.extractedPreview || "",
        aiOutputs: {},
        createdAt: new Date().toISOString(),
      };

      await saveStudentUpload(record);
      setUploads((prev) => [record, ...prev]);
      setSelectedId(record.id);
      setSelectedFile(null);
      setTitle("");
      if (fileInputRef.current) fileInputRef.current.value = "";
      setSuccessMsg(`Uploaded privately. This file will automatically expire in ${record.retentionDays} days.`);
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not upload document.");
    } finally {
      setUploading(false);
    }
  };

  const handleSaveMeta = async (item: StudentUpload) => {
    if (!editTitle.trim()) return;
    setErrorMsg("");
    try {
      const nextTitle = editTitle.trim().slice(0, 160);
      const nextCourse = editCourseCode || undefined;
      await updateStudentUploadMeta(item.id, { title: nextTitle, courseCode: nextCourse });
      setUploads((prev) =>
        prev.map((u) =>
          u.id === item.id
            ? { ...u, title: nextTitle, courseCode: nextCourse, updatedAt: new Date().toISOString() }
            : u
        )
      );
      setEditingUploadId(null);
      setSuccessMsg("Document details updated.");
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to update document details.");
    }
  };

  const handleDelete = async (item: StudentUpload) => {
    if (!firebaseUser) return;
    setErrorMsg("");
    setConfirmDeleteId(null);
    try {
      await fetch(
        `/api/student-uploads/files/${encodeURIComponent(firebaseUser.uid)}/${encodeURIComponent(item.storedFileName)}`,
        { method: "DELETE" }
      ).catch(() => {});
      await deleteStudentUploadDoc(item.id);
      setUploads((prev) => {
        const next = prev.filter((u) => u.id !== item.id);
        if (selectedId === item.id) setSelectedId(next[0]?.id || null);
        return next;
      });
      setSuccessMsg("Document permanently removed.");
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to delete document.");
    }
  };

  const handleRunTool = async (tool: ToolId) => {
    if (!firebaseUser || !selectedUpload) return;
    if (tool === "ask" && !askQuestion.trim()) {
      setErrorMsg("Enter a question to ask about your document.");
      return;
    }

    setActiveTool(tool);
    setRunningTool(tool);
    setErrorMsg("");
    setSuccessMsg("");
    setExternalSources([]);

    try {
      const resp = await fetch("/api/student-uploads/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ownerId: firebaseUser.uid,
          storedFileName: selectedUpload.storedFileName,
          fileName: selectedUpload.fileName,
          tool,
          question: tool === "ask" ? askQuestion.trim() : "",
          allowExternalSupplement: tool === "ask" ? allowExternal : false,
        }),
      });
      const json = await resp.json();
      if (!resp.ok || !json.success) {
        throw new Error(json.error || "Analysis failed.");
      }

      const nextOutputs = {
        ...(selectedUpload.aiOutputs || {}),
        [tool]: json.output || "",
      };
      const updatedRecord: StudentUpload = {
        ...selectedUpload,
        aiOutputs: nextOutputs,
        updatedAt: new Date().toISOString(),
      };
      await saveStudentUpload(updatedRecord);
      setUploads((prev) => prev.map((u) => (u.id === updatedRecord.id ? updatedRecord : u)));
      setExternalSources(Array.isArray(json.sources) ? json.sources : []);
      logAiUsage(firebaseUser.uid, `student_upload_${tool}`, json.model || "gemini-helium", "success");
    } catch (err: any) {
      setErrorMsg(err?.message || "AI analysis failed.");
      logAiUsage(firebaseUser.uid, `student_upload_${tool}`, "auto", "error");
    } finally {
      setRunningTool(null);
    }
  };

  const handleExportMarkdown = () => {
    if (!selectedUpload || !activeOutput) return;
    const content = `# ${selectedUpload.title} — ${activeTool.replace(/_/g, " ").toUpperCase()}\n\nSource File: ${selectedUpload.fileName}\nGenerated: ${new Date().toLocaleString()}\n\n---\n\n${activeOutput}\n`;
    const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${selectedUpload.title.replace(/[^a-z0-9]+/gi, "_").toLowerCase()}_${activeTool}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePrintOutput = () => {
    window.print();
  };

  if (!firebaseUser) {
    return (
      <div className="max-w-3xl mx-auto py-12 px-4">
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 sm:p-10 text-center space-y-5 shadow-sm">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 flex items-center justify-center">
            <Lock className="w-7 h-7 text-teal-600 dark:text-teal-400" />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">My Uploads — Private Study Studio</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-lg mx-auto">
              Upload your own lecture notes, PDFs, slides, or images for private AI study analysis. Personal uploads are visible only to you and automatically expire after {retentionDays} days.
            </p>
          </div>
          <button
            onClick={onOpenAuth}
            className="px-6 py-3 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-sm font-bold shadow-md transition-colors"
          >
            Sign In to Access My Uploads
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-10">
      {/* Header & Retention Notice */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400">
            <ShieldCheck className="w-4 h-4" />
            <span>Private Personal Workspace</span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">My Uploads</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
            Analyze your personal study documents with AI without adding them to the official Digital Library.
          </p>
        </div>
        <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 max-w-sm">
          <div className="font-bold flex items-center gap-1.5 mb-0.5">
            <Clock className="w-3.5 h-3.5" />
            Automatic Retention Policy
          </div>
          Files uploaded here are private to your account and automatically deleted after{" "}
          <strong>{retentionDays} days</strong>. You can also delete them anytime.
        </div>
      </div>

      {/* Feedback banners */}
      {errorMsg && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-800 dark:text-rose-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button onClick={() => setErrorMsg("")} className="text-rose-500 hover:text-rose-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {successMsg && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
          <button onClick={() => setSuccessMsg("")} className="text-emerald-600 hover:text-emerald-800">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Upload Form */}
      <form
        onSubmit={handleUploadSubmit}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 grid grid-cols-1 md:grid-cols-12 gap-4 items-end"
      >
        <div className="md:col-span-4 space-y-1.5">
          <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Choose File (PDF, DOCX, PPTX, TXT, Image · Max {maxUploadMb} MB)
          </label>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.docx,.pptx,.txt,.png,.jpg,.jpeg,.webp"
            onChange={handleFilePick}
            className="w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-teal-50 file:text-teal-700 dark:file:bg-teal-950 dark:file:text-teal-300 hover:file:bg-teal-100"
          />
        </div>
        <div className="md:col-span-3 space-y-1.5">
          <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Document Title</label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Week 4 Lecture Slides"
            className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
          />
        </div>
        <div className="md:col-span-3 space-y-1.5">
          <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Course Tag (Optional)</label>
          <select
            value={courseCode}
            onChange={(e) => setCourseCode(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
          >
            <option value="">General / Unassigned</option>
            {courses.map((c) => (
              <option key={c.id} value={c.code}>
                {c.code} — {c.title}
              </option>
            ))}
          </select>
        </div>
        <div className="md:col-span-2">
          <button
            type="submit"
            disabled={uploading || !selectedFile}
            className="w-full py-2.5 px-4 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
          >
            {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            {uploading ? "Uploading..." : "Upload"}
          </button>
        </div>
      </form>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Personal Files List */}
        <div className="lg:col-span-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Your Private Files ({uploads.length})
            </h2>
          </div>

          {loading ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
              <Loader2 className="w-6 h-6 animate-spin mx-auto text-teal-600" />
            </div>
          ) : uploads.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center space-y-2">
              <FileText className="w-8 h-8 mx-auto text-slate-400" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">No personal files yet</p>
              <p className="text-xs text-slate-500">
                Upload lecture notes, handouts, or diagrams above to generate summaries, revision notes, flashcards, and practice questions.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {uploads.map((item) => {
                const active = item.id === selectedId;
                return (
                  <div
                    key={item.id}
                    onClick={() => {
                      setSelectedId(item.id);
                      setShowPreview(false);
                      setExternalSources([]);
                    }}
                    className={`rounded-2xl border p-4 cursor-pointer transition-all ${
                      active
                        ? "border-teal-500 bg-teal-50/70 dark:bg-teal-950/30 shadow-sm"
                        : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className="mt-0.5 p-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-teal-600 dark:text-teal-400 shrink-0">
                          {item.fileType === "image" ? (
                            <FileImage className="w-4 h-4" />
                          ) : (
                            <FileText className="w-4 h-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900 dark:text-white truncate">{item.title}</div>
                          <div className="text-xs text-slate-500 truncate">{item.fileName}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        {confirmDeleteId === item.id ? (
                          <div className="flex items-center gap-1 text-[10px]">
                            <button
                              type="button"
                              onClick={() => handleDelete(item)}
                              className="px-2 py-1 rounded bg-rose-600 text-white font-semibold"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-1.5 py-1 rounded border border-slate-300 dark:border-slate-700"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedId(item.id);
                                setEditingUploadId(item.id);
                                setEditTitle(item.title);
                                setEditCourseCode(item.courseCode || "");
                              }}
                              title="Edit title or course tag"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-teal-600 hover:bg-teal-50 dark:hover:bg-teal-950/40"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(item.id)}
                              title="Delete file permanently"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 uppercase">
                        {item.fileType}
                      </span>
                      <span className="text-slate-500">{formatBytes(item.fileSizeBytes)}</span>
                      {item.courseCode && (
                        <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300">
                          {item.courseCode}
                        </span>
                      )}
                      <span className="ml-auto flex items-center gap-1 text-amber-700 dark:text-amber-400">
                        <Clock className="w-3 h-3" />
                        {getExpiryLabel(item.expiresAt)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: AI Analysis Workspace */}
        <div className="lg:col-span-8 space-y-4">
          {!selectedUpload ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center space-y-3">
              <Sparkles className="w-10 h-10 mx-auto text-teal-500/70" />
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Select or upload a document</h3>
              <p className="text-sm text-slate-500 max-w-md mx-auto">
                Choose any uploaded document on the left to unlock all 11 AI study tools: summaries, chapter breakdowns, simple explanations, definitions, revision notes, practice questions, flashcards, formulas, exam topics, and document Q&amp;A.
              </p>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
              {/* File Toolbar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                {editingUploadId === selectedUpload.id ? (
                  <div className="flex-1 flex flex-wrap items-center gap-2 text-xs">
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                      placeholder="Document title"
                    />
                    <select
                      value={editCourseCode}
                      onChange={(e) => setEditCourseCode(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                    >
                      <option value="">General</option>
                      {courses.map((c) => (
                        <option key={c.id} value={c.code}>
                          {c.code}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => handleSaveMeta(selectedUpload)}
                      className="px-3 py-1.5 rounded-lg bg-teal-600 text-white font-semibold"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingUploadId(null)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div className="min-w-0">
                    <h2 className="text-lg font-bold text-slate-900 dark:text-white truncate">{selectedUpload.title}</h2>
                    <p className="text-xs text-slate-500 truncate">
                      {selectedUpload.fileName} · {formatBytes(selectedUpload.fileSizeBytes)} · Expires{" "}
                      {new Date(selectedUpload.expiresAt).toLocaleDateString()}
                    </p>
                  </div>
                )}
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowPreview((v) => !v)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    {showPreview ? "Hide Preview" : "Preview"}
                  </button>
                  <a
                    href={/^(\/|https?:\/\/)/i.test(selectedUpload.fileUrl || "") ? selectedUpload.fileUrl : "#"}
                    download={selectedUpload.fileName}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download
                  </a>
                </div>
              </div>

              {/* Optional File Preview */}
              {showPreview && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-slate-50 dark:bg-slate-950">
                  {selectedUpload.fileType === "pdf" ? (
                    <iframe
                      src={selectedUpload.fileUrl}
                      title={selectedUpload.title}
                      className="w-full h-96"
                    />
                  ) : selectedUpload.fileType === "image" ? (
                    <img
                      src={selectedUpload.fileUrl}
                      alt={selectedUpload.title}
                      className="max-h-96 mx-auto object-contain p-2"
                    />
                  ) : (
                    <div className="p-4 text-xs text-slate-600 dark:text-slate-300 whitespace-pre-wrap max-h-64 overflow-y-auto">
                      {selectedUpload.extractedTextPreview || "Preview is not available for this binary document. Use the AI tools below to analyze its full content."}
                    </div>
                  )}
                </div>
              )}

              {/* 10 One-Click AI Study Tools */}
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  AI Study Tools (Grounded in Your Document)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                  {AI_TOOLS.map((t) => {
                    const Icon = t.icon;
                    const isSaved = Boolean(selectedUpload.aiOutputs?.[t.id]);
                    const isSelected = activeTool === t.id;
                    const isRunning = runningTool === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        disabled={runningTool !== null}
                        onClick={() => {
                          if (isSaved && activeTool !== t.id) {
                            setActiveTool(t.id);
                          } else {
                            handleRunTool(t.id);
                          }
                        }}
                        className={`p-2.5 rounded-xl border text-left transition-all ${
                          isSelected
                            ? "border-teal-500 bg-teal-50 dark:bg-teal-950/40"
                            : "border-slate-200 dark:border-slate-800 hover:border-teal-400 bg-slate-50/50 dark:bg-slate-800/40"
                        } disabled:opacity-60`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          {isRunning ? (
                            <Loader2 className="w-4 h-4 animate-spin text-teal-600" />
                          ) : (
                            <Icon className={`w-4 h-4 ${isSelected ? "text-teal-600 dark:text-teal-400" : "text-slate-500"}`} />
                          )}
                          {isSaved && <span className="w-2 h-2 rounded-full bg-emerald-500" title="Saved output" />}
                        </div>
                        <div className="text-xs font-bold text-slate-900 dark:text-white leading-tight">{t.label}</div>
                        <div className="text-[10px] text-slate-500 truncate mt-0.5">{t.shortDesc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Tool #11: Ask Your Document */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
                    <MessageSquare className="w-4 h-4 text-teal-600" />
                    <span>Ask a Question About This Document</span>
                  </div>
                  <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowExternal}
                      onChange={(e) => setAllowExternal(e.target.checked)}
                      className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                    />
                    <Globe className="w-3.5 h-3.5 text-slate-500" />
                    Supplement with web search if missing (clearly labeled)
                  </label>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={askQuestion}
                    onChange={(e) => setAskQuestion(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleRunTool("ask");
                      }
                    }}
                    placeholder="Ask anything inside this document..."
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    disabled={runningTool !== null || !askQuestion.trim()}
                    onClick={() => handleRunTool("ask")}
                    className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
                  >
                    {runningTool === "ask" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    Ask
                  </button>
                </div>
              </div>

              {/* Output Panel */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 p-5 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400">
                    Output: {activeTool.replace(/_/g, " ")}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={runningTool !== null}
                      onClick={() => handleRunTool(activeTool)}
                      className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800"
                    >
                      {activeOutput ? "Regenerate" : "Generate"}
                    </button>
                    {activeOutput && (
                      <>
                        <button
                          type="button"
                          onClick={handleExportMarkdown}
                          className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 flex items-center gap-1"
                        >
                          <Download className="w-3 h-3" /> .md
                        </button>
                        <button
                          type="button"
                          onClick={handlePrintOutput}
                          className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 flex items-center gap-1"
                        >
                          <Printer className="w-3 h-3" /> Print
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {runningTool === activeTool ? (
                  <div className="py-10 text-center space-y-2">
                    <Loader2 className="w-7 h-7 animate-spin mx-auto text-teal-600" />
                    <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
                      Reading your document and generating study material...
                    </p>
                  </div>
                ) : activeOutput ? (
                  <>
                    <MarkdownView content={activeOutput} />
                    {externalSources.length > 0 && (
                      <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          External References (Not from Uploaded Document)
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {externalSources.map((src, idx) => (
                            <a
                              key={idx}
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs text-teal-600 dark:text-teal-400 underline hover:text-teal-500"
                            >
                              {src.title || src.url}
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="py-8 text-center text-sm text-slate-500">
                    Click any study tool button above to analyze <strong>{selectedUpload.title}</strong>.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
