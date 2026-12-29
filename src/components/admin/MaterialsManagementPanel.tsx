import React, { useMemo, useState } from "react";
import {
  AcademicCourse,
  LearningMaterial,
  MaterialType,
  UploadHistoryRecord,
} from "../../types";
import { MATERIAL_TYPES, SEMESTERS } from "../../data/initialCourses";
import {
  deleteMaterial,
  logAdminAction,
  makeDocId,
  saveMaterial,
  saveUploadHistory,
} from "../../services/firestoreService";
import { auth } from "../../firebase";
import {
  Edit,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Loader2,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";

interface MaterialsManagementPanelProps {
  courses: AcademicCourse[];
  materials: LearningMaterial[];
  uploadHistory: UploadHistoryRecord[];
  adminUid: string;
  adminEmail?: string;
  onMaterialsChange: (items: LearningMaterial[]) => void;
  onHistoryAdded: (rec: UploadHistoryRecord) => void;
  onFlash: (type: "ok" | "err", text: string) => void;
  onSyncGlobal?: () => void;
}

export const MaterialsManagementPanel: React.FC<MaterialsManagementPanelProps> = ({
  courses,
  materials,
  uploadHistory,
  adminUid,
  adminEmail,
  onMaterialsChange,
  onHistoryAdded,
  onFlash,
  onSyncGlobal,
}) => {
  const [editing, setEditing] = useState<LearningMaterial | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [courseId, setCourseId] = useState(courses[0]?.id || "");
  const [semester, setSemester] = useState<string>("First Semester");
  const [topic, setTopic] = useState("");
  const [materialType, setMaterialType] = useState<MaterialType>("pdf");
  const [isPublished, setIsPublished] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  const [search, setSearch] = useState("");
  const [courseFilter, setCourseFilter] = useState("All");
  const [previewItem, setPreviewItem] = useState<LearningMaterial | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const selectedCourse = courses.find((c) => c.id === courseId) || courses[0];

  const resetForm = () => {
    setEditing(null);
    setTitle("");
    setDescription("");
    setTopic("");
    setMaterialType("pdf");
    setIsPublished(true);
    setFile(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCourse) {
      onFlash("err", "Please create at least one course in Course Management before uploading materials.");
      return;
    }
    if (!editing && !file) {
      onFlash("err", "Please select a file to upload.");
      return;
    }

    setUploading(true);
    try {
      let fileName = editing?.fileName || "";
      let storedFileName = editing?.storedFileName || "";
      let fileUrl = editing?.fileUrl || "";
      let mimeType = editing?.mimeType || "";
      let fileSizeBytes = editing?.fileSizeBytes || 0;

      if (file) {
        const currentUser = auth.currentUser;
        if (!currentUser) {
          throw new Error("You must be signed in as an administrator to upload learning materials.");
        }
        let token = "";
        try {
          token = await currentUser.getIdToken();
        } catch {
          throw new Error("Your sign-in session expired. Please sign in again.");
        }
        if (!token) {
          throw new Error("Unable to retrieve administrator credentials. Please sign in again.");
        }

        const fd = new FormData();
        fd.append("file", file);
        const resp = await fetch("/api/materials/upload", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
          },
          body: fd,
        });
        const json = await resp.json().catch(() => null);
        if (!resp.ok || !json?.success || !json?.file) {
          const fallbackErr =
            resp.status === 401
              ? "Sign-in session expired or unauthorized. Please re-authenticate."
              : resp.status === 403
              ? "Access denied: Administrator privileges required to upload learning materials."
              : `File upload failed (HTTP ${resp.status}).`;
          throw new Error(json?.error || fallbackErr);
        }
        fileName = json.file.originalName;
        storedFileName = json.file.storedFileName;
        fileUrl = json.file.fileUrl;
        mimeType = json.file.mimeType;
        fileSizeBytes = json.file.size;

        // Clean up old disk file if replacing
        if (editing?.storedFileName && editing.storedFileName !== storedFileName) {
          fetch(`/api/materials/files/${encodeURIComponent(editing.storedFileName!)}`, {
            method: "DELETE",
            headers: { Authorization: `Bearer ${token}` },
          }).catch(() => {});
        }
      }

      const mat: LearningMaterial = {
        id: editing?.id || makeDocId("mat"),
        title: title.trim() || fileName.replace(/\.[^.]+$/, ""),
        description: description.trim(),
        courseId: selectedCourse.id,
        courseCode: selectedCourse.code,
        courseTitle: selectedCourse.title,
        academicLevel: selectedCourse.academicLevel,
        semester: semester || selectedCourse.semester,
        topic: topic.trim() || "General",
        materialType,
        fileName,
        storedFileName,
        fileUrl,
        mimeType,
        fileSizeBytes,
        isPublished,
        uploadedBy: editing?.uploadedBy || adminUid,
        createdAt: editing?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await saveMaterial(mat, adminUid);

      if (file) {
        const hist: UploadHistoryRecord = {
          id: makeDocId("hist_mat"),
          bankScope: "materials",
          fileName: mat.fileName,
          format: materialType.toUpperCase(),
          courseCode: selectedCourse.code,
          totalRows: 1,
          importedCount: 1,
          skippedCount: 0,
          errorCount: 0,
          errors: [],
          uploadedBy: adminUid,
          uploadedByEmail: adminEmail,
          createdAt: new Date().toISOString(),
        };
        await saveUploadHistory(hist);
        onHistoryAdded(hist);
      }

      await logAdminAction(
        adminUid,
        adminEmail,
        editing ? "UPDATE_MATERIAL" : "UPLOAD_MATERIAL",
        `${mat.courseCode}: ${mat.title}`
      );

      const next = editing
        ? materials.map((m) => (m.id === mat.id ? mat : m))
        : [mat, ...materials];
      onMaterialsChange(next);
      onSyncGlobal?.();
      resetForm();
      onFlash("ok", editing ? "Learning material updated." : `Uploaded "${mat.title}" to persistent storage.`);
    } catch (err: any) {
      onFlash("err", err?.message || "Failed to save learning material.");
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (mat: LearningMaterial) => {
    try {
      await deleteMaterial(mat.id);
      if (mat.storedFileName) {
        const tok = await auth.currentUser?.getIdToken().catch(() => null);
        await fetch(`/api/materials/files/${encodeURIComponent(mat.storedFileName)}`, {
          method: "DELETE",
          headers: tok ? { Authorization: `Bearer ${tok}` } : {},
        }).catch(() => {});
      }
      await logAdminAction(adminUid, adminEmail, "DELETE_MATERIAL", `${mat.courseCode}: ${mat.title}`);
      onMaterialsChange(materials.filter((m) => m.id !== mat.id));
      onSyncGlobal?.();
      onFlash("ok", `Removed "${mat.title}".`);
    } catch (err: any) {
      onFlash("err", err?.message || "Could not delete material.");
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return materials.filter((m) => {
      if (courseFilter !== "All" && m.courseId !== courseFilter) return false;
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.courseCode.toLowerCase().includes(q) ||
        m.fileName.toLowerCase().includes(q) ||
        m.topic.toLowerCase().includes(q)
      );
    });
  }, [materials, search, courseFilter]);

  const matHistory = uploadHistory.filter((h) => h.bankScope === "materials");
  const safeUrl = (u: string) => (/^(\/|https?:\/\/)/i.test(u) ? u : "#");

  return (
    <div className="space-y-6 text-xs">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3.5 h-fit"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Upload className="w-4 h-4 text-teal-600" />
              {editing ? "Edit / Replace Material" : "Upload Learning Material"}
            </h2>
            {editing && (
              <button type="button" onClick={resetForm} className="text-slate-500 flex items-center gap-1">
                <X className="w-3.5 h-3.5" /> Cancel
              </button>
            )}
          </div>
          <p className="text-[11px] text-slate-500">
            Files are stored persistently on server disk (PDF, DOCX, PPTX, TXT, images up to 25 MB) — never crammed into Firestore documents.
          </p>

          <div>
            <label className="block font-semibold mb-1">Course *</label>
            <select
              required
              value={courseId || selectedCourse?.id || ""}
              onChange={(e) => {
                setCourseId(e.target.value);
                const c = courses.find((x) => x.id === e.target.value);
                if (c) setSemester(c.semester);
              }}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            >
              {courses.length === 0 ? (
                <option value="">No courses yet — add one first</option>
              ) : (
                courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.title} ({c.academicLevel})
                  </option>
                ))
              )}
            </select>
          </div>

          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Material Title (e.g. Week 1 Lecture Notes)"
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
          />

          <div className="grid grid-cols-2 gap-2.5">
            <select value={materialType} onChange={(e) => setMaterialType(e.target.value as MaterialType)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
              {MATERIAL_TYPES.map((mt) => <option key={mt.value} value={mt.value}>{mt.label}</option>)}
            </select>
            <select value={semester} onChange={(e) => setSemester(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
              {SEMESTERS.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>

          <input
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="Topic / Module (optional)"
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
          />

          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Brief description..."
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
          />

          <div>
            <label className="block font-semibold mb-1">
              {editing ? "Replace File (optional)" : "Select File *"}
            </label>
            <input
              type="file"
              accept=".pdf,.docx,.pptx,.txt,.png,.jpg,.jpeg,.webp,.gif"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="w-full text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-teal-600 file:text-white file:font-semibold"
            />
          </div>

          <label className="flex items-center gap-2 font-semibold cursor-pointer">
            <input type="checkbox" checked={isPublished} onChange={(e) => setIsPublished(e.target.checked)} />
            <span>Publish immediately to students</span>
          </label>

          <button
            type="submit"
            disabled={uploading || courses.length === 0}
            className="w-full py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white font-semibold flex items-center justify-center gap-2"
          >
            {uploading && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{editing ? "Save Changes" : "Upload Material"}</span>
          </button>
        </form>

        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search materials..."
                  className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <select value={courseFilter} onChange={(e) => setCourseFilter(e.target.value)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                <option value="All">All Courses</option>
                {courses.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
              </select>
            </div>

            {filtered.length === 0 ? (
              <div className="py-10 text-center text-slate-500">
                <FileText className="w-6 h-6 mx-auto text-slate-400 mb-2" />
                No learning materials uploaded yet.
              </div>
            ) : (
              <div className="space-y-2.5">
                {filtered.map((m) => (
                  <div key={m.id} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-[10px] font-bold uppercase text-teal-600 dark:text-teal-400">
                        {m.courseCode} • {m.materialType} • {m.isPublished ? "Published" : "Hidden"}
                      </p>
                      <p className="font-bold text-slate-900 dark:text-white truncate">{m.title}</p>
                      <p className="text-[11px] text-slate-500 truncate">{m.fileName}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => setPreviewItem(m)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
                      >
                        View
                      </button>
                      <button
                        onClick={async () => {
                          try {
                            const updated = { ...m, isPublished: !m.isPublished };
                            await saveMaterial(updated, adminUid);
                            onMaterialsChange(materials.map((x) => (x.id === m.id ? updated : x)));
                            onSyncGlobal?.();
                            onFlash("ok", updated.isPublished ? "Material published." : "Material hidden.");
                          } catch (err: any) {
                            onFlash("err", err?.message || "Could not update material visibility.");
                          }
                        }}
                        className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700"
                        title="Toggle visibility"
                      >
                        {m.isPublished ? <EyeOff className="w-3.5 h-3.5 text-amber-600" /> : <Eye className="w-3.5 h-3.5 text-emerald-600" />}
                      </button>
                      <button
                        onClick={() => {
                          setEditing(m);
                          setTitle(m.title);
                          setDescription(m.description);
                          setCourseId(m.courseId);
                          setSemester(m.semester);
                          setTopic(m.topic);
                          setMaterialType(m.materialType);
                          setIsPublished(m.isPublished);
                          setFile(null);
                        }}
                        className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700"
                        title="Edit / Replace"
                      >
                        <Edit className="w-3.5 h-3.5" />
                      </button>
                      {confirmDeleteId === m.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            onClick={async () => {
                              setConfirmDeleteId(null);
                              await handleDelete(m);
                            }}
                            className="px-2 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-bold"
                          >
                            Confirm
                          </button>
                          <button
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 text-[10px] font-bold"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => setConfirmDeleteId(m.id)}
                          className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600"
                          title="Delete"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {previewItem && (
              <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
                <div className="flex items-center justify-between px-4 py-2 bg-slate-100 dark:bg-slate-800">
                  <span className="font-semibold truncate">{previewItem.title}</span>
                  <div className="flex items-center gap-3 shrink-0">
                    <a href={safeUrl(previewItem.fileUrl)} target="_blank" rel="noopener noreferrer" className="text-teal-600 font-semibold flex items-center gap-1">
                      <ExternalLink className="w-3.5 h-3.5" /> Open
                    </a>
                    <button onClick={() => setPreviewItem(null)} className="text-slate-500 font-semibold">Close</button>
                  </div>
                </div>
                {/\.(png|jpg|jpeg|webp|gif)$/i.test(previewItem.fileName) ? (
                  <div className="p-4 flex justify-center bg-slate-50 dark:bg-slate-950">
                    <img src={safeUrl(previewItem.fileUrl)} alt={previewItem.title} className="max-h-80 object-contain rounded" />
                  </div>
                ) : (
                  <iframe title={previewItem.title} src={safeUrl(previewItem.fileUrl)} className="w-full h-80 border-0" />
                )}
              </div>
            )}
          </div>

          {matHistory.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Recent Material Uploads</h3>
              {matHistory.slice(0, 6).map((h) => (
                <div key={h.id} className="flex items-center justify-between text-[11px] py-1 border-b border-slate-100 dark:border-slate-800 last:border-0">
                  <span className="truncate">{h.courseCode} • {h.fileName}</span>
                  <span className="text-slate-400 shrink-0">{new Date(h.createdAt).toLocaleDateString()}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
