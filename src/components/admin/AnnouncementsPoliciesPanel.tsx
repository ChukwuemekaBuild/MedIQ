import React, { useEffect, useState } from "react";
import { AcademicCourse, Announcement, PlatformConfig } from "../../types";
import { useFirebase } from "../../contexts/FirebaseContext";
import {
  deleteAnnouncement,
  fetchAnnouncements,
  fetchPlatformConfig,
  logAdminAction,
  makeDocId,
  saveAnnouncement,
  savePlatformConfig,
} from "../../services/firestoreService";
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  Loader2,
  Megaphone,
  Plus,
  RefreshCw,
  Save,
  Settings,
  Trash2,
} from "lucide-react";

interface AnnouncementsPoliciesPanelProps {
  courses: AcademicCourse[];
  isAdmin: boolean;
  onConfigUpdated?: (cfg: PlatformConfig) => void;
  onAnnouncementsUpdated?: (anns: Announcement[]) => void;
}

export const AnnouncementsPoliciesPanel: React.FC<AnnouncementsPoliciesPanelProps> = ({
  courses,
  isAdmin,
  onConfigUpdated,
  onAnnouncementsUpdated,
}) => {
  const { firebaseUser, profile } = useFirebase();
  const [subTab, setSubTab] = useState<"announcements" | "policies">("announcements");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; msg: string } | null>(null);

  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [editingAnnId, setEditingAnnId] = useState<string | null>(null);
  const [annTitle, setAnnTitle] = useState("");
  const [annMsg, setAnnMsg] = useState("");
  const [annPriority, setAnnPriority] = useState<Announcement["priority"]>("normal");
  const [annScope, setAnnScope] = useState<Announcement["targetScope"]>("all");
  const [annCourse, setAnnCourse] = useState("");

  const [policy, setPolicy] = useState<PlatformConfig>({
    studentUploadRetentionDays: 7,
    maxStudentUploadMb: 15,
    maxLibraryUploadMb: 25,
    allowStudentCommunityPosting: false,
    allowPrivateMessaging: false,
    allowSharedResources: false,
  });

  const flash = (type: "ok" | "err", msg: string) => {
    setFeedback({ type, msg });
    setTimeout(() => setFeedback(null), 4000);
  };

  const loadData = async (forceRefresh = false) => {
    setLoading(true);
    try {
      const [anns, cfg] = await Promise.all([
        fetchAnnouncements(true, forceRefresh),
        fetchPlatformConfig(forceRefresh),
      ]);
      setAnnouncements(anns);
      setPolicy(cfg);
    } catch (err: any) {
      flash("err", err?.message || "Failed to load announcements and policies.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData(false);
  }, []);

  const resetAnnForm = () => {
    setEditingAnnId(null);
    setAnnTitle("");
    setAnnMsg("");
    setAnnPriority("normal");
    setAnnScope("all");
    setAnnCourse("");
  };

  const handleSaveAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !annTitle.trim() || !annMsg.trim() || saving) return;
    setSaving(true);
    try {
      const existing = editingAnnId ? announcements.find((a) => a.id === editingAnnId) : undefined;
      const ann: Announcement = {
        id: editingAnnId || makeDocId("ann"),
        title: annTitle.trim().slice(0, 140),
        message: annMsg.trim().slice(0, 1500),
        priority: annPriority,
        targetScope: annScope,
        courseCode: annScope === "course" ? annCourse.trim().toUpperCase() : undefined,
        isActive: existing ? existing.isActive : true,
        authorId: existing ? existing.authorId : firebaseUser.uid,
        authorName: existing ? existing.authorName : profile?.fullName || "Admin",
        createdAt: existing ? existing.createdAt : new Date().toISOString(),
      };
      await saveAnnouncement(ann);
      await logAdminAction(
        firebaseUser.uid,
        firebaseUser.email || undefined,
        editingAnnId ? "EDIT_ANNOUNCEMENT" : "CREATE_ANNOUNCEMENT",
        ann.id,
        undefined,
        ann.title
      );
      const next = editingAnnId
        ? announcements.map((a) => (a.id === editingAnnId ? ann : a))
        : [ann, ...announcements];
      setAnnouncements(next);
      onAnnouncementsUpdated?.(next.filter((a) => a.isActive));
      resetAnnForm();
      flash("ok", editingAnnId ? "Announcement updated." : "Announcement published.");
    } catch (err: any) {
      flash("err", err?.message || "Could not save announcement.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleAnnActive = async (ann: Announcement) => {
    try {
      const updated = { ...ann, isActive: !ann.isActive };
      await saveAnnouncement(updated);
      const next = announcements.map((a) => (a.id === ann.id ? updated : a));
      setAnnouncements(next);
      onAnnouncementsUpdated?.(next.filter((a) => a.isActive));
      flash("ok", updated.isActive ? "Announcement activated." : "Announcement hidden.");
    } catch (err: any) {
      flash("err", err?.message || "Could not update announcement.");
    }
  };

  const handleDeleteAnn = async (ann: Announcement) => {
    try {
      await deleteAnnouncement(ann.id);
      const next = announcements.filter((a) => a.id !== ann.id);
      setAnnouncements(next);
      onAnnouncementsUpdated?.(next.filter((a) => a.isActive));
      if (editingAnnId === ann.id) resetAnnForm();
      flash("ok", "Announcement deleted.");
    } catch (err: any) {
      flash("err", err?.message || "Could not delete announcement.");
    }
  };

  const handleSavePolicies = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !isAdmin || saving) return;
    setSaving(true);
    try {
      const cleaned: PlatformConfig = {
        ...policy,
        studentUploadRetentionDays: Math.min(90, Math.max(1, Number(policy.studentUploadRetentionDays) || 7)),
        maxStudentUploadMb: Math.min(50, Math.max(1, Number(policy.maxStudentUploadMb) || 15)),
        maxLibraryUploadMb: Math.min(100, Math.max(5, Number(policy.maxLibraryUploadMb) || 25)),
        allowStudentCommunityPosting: false,
        allowPrivateMessaging: false,
        allowSharedResources: false,
      };
      await savePlatformConfig(cleaned);
      await logAdminAction(
        firebaseUser.uid,
        firebaseUser.email || undefined,
        "UPDATE_PLATFORM_POLICIES",
        "platformConfig/global"
      );
      setPolicy(cleaned);
      onConfigUpdated?.(cleaned);
      flash("ok", "Upload retention and size policies saved.");
    } catch (err: any) {
      flash("err", err?.message || "Could not save platform policies.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Megaphone className="w-5 h-5 text-teal-600" /> Announcements &amp; Upload Policies
          </h2>
          <p className="text-slate-500 mt-0.5">
            Publish official academic announcements and manage student/library file storage limits.
          </p>
        </div>
        <button
          onClick={() => loadData(true)}
          disabled={loading}
          className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl border flex items-center gap-2 font-semibold ${
            feedback.type === "ok"
              ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300"
              : "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300"
          }`}
        >
          {feedback.type === "ok" ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{feedback.msg}</span>
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <button
          onClick={() => setSubTab("announcements")}
          className={`px-3.5 py-2 rounded-xl font-semibold flex items-center gap-1.5 ${
            subTab === "announcements"
              ? "bg-teal-600 text-white"
              : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
          }`}
        >
          <Megaphone className="w-3.5 h-3.5" />
          <span>Announcements ({announcements.length})</span>
        </button>
        {isAdmin && (
          <button
            onClick={() => setSubTab("policies")}
            className={`px-3.5 py-2 rounded-xl font-semibold flex items-center gap-1.5 ${
              subTab === "policies"
                ? "bg-teal-600 text-white"
                : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Storage Policies</span>
          </button>
        )}
      </div>

      {loading ? (
        <div className="py-10 flex items-center justify-center gap-2 text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading...
        </div>
      ) : subTab === "announcements" ? (
        <div className="space-y-5">
          <form
            onSubmit={handleSaveAnnouncement}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                {editingAnnId ? <Edit3 className="w-4 h-4 text-teal-600" /> : <Plus className="w-4 h-4 text-teal-600" />}
                <span>{editingAnnId ? "Edit Announcement" : "New Official Announcement"}</span>
              </h3>
              {editingAnnId && (
                <button type="button" onClick={resetAnnForm} className="text-slate-500 hover:text-slate-800 font-semibold">
                  Cancel
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                required
                value={annTitle}
                onChange={(e) => setAnnTitle(e.target.value)}
                placeholder="Announcement title"
                className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <select
                value={annPriority}
                onChange={(e) => setAnnPriority(e.target.value as Announcement["priority"])}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="normal">Normal Priority</option>
                <option value="important">Important</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
            <textarea
              required
              rows={2}
              value={annMsg}
              onChange={(e) => setAnnMsg(e.target.value)}
              placeholder="Write the official message displayed on student dashboards..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={annScope}
                  onChange={(e) => setAnnScope(e.target.value as Announcement["targetScope"])}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="all">All Students</option>
                  <option value="course">Specific Course</option>
                </select>
                {annScope === "course" && (
                  <select
                    value={annCourse}
                    onChange={(e) => setAnnCourse(e.target.value)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="">Select course...</option>
                    {courses.map((c) => (
                      <option key={c.id} value={c.code}>
                        {c.code} — {c.title}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white font-semibold flex items-center gap-1.5"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>{editingAnnId ? "Update" : "Publish"}</span>
              </button>
            </div>
          </form>

          {announcements.length === 0 ? (
            <p className="text-center py-8 text-slate-500">No announcements published yet.</p>
          ) : (
            <div className="space-y-2.5">
              {announcements.map((ann) => (
                <div
                  key={ann.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900 dark:text-white">{ann.title}</span>
                      <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {ann.priority}
                      </span>
                      {!ann.isActive && (
                        <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300">
                          Hidden
                        </span>
                      )}
                      {ann.courseCode && (
                        <span className="font-mono text-[10px] text-teal-600 dark:text-teal-400">[{ann.courseCode}]</span>
                      )}
                    </div>
                    <p className="text-slate-600 dark:text-slate-300">{ann.message}</p>
                    <p className="text-[10px] text-slate-400">
                      By {ann.authorName || "Admin"} · {new Date(ann.createdAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => handleToggleAnnActive(ann)}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      {ann.isActive ? "Hide" : "Show"}
                    </button>
                    <button
                      onClick={() => {
                        setEditingAnnId(ann.id);
                        setAnnTitle(ann.title);
                        setAnnMsg(ann.message);
                        setAnnPriority(ann.priority);
                        setAnnScope(ann.targetScope);
                        setAnnCourse(ann.courseCode || "");
                      }}
                      className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                      title="Edit"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleDeleteAnn(ann)}
                      className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      title="Delete"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <form onSubmit={handleSavePolicies} className="space-y-4 max-w-xl">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold mb-1">Student Upload Retention (days)</label>
              <input
                type="number"
                min={1}
                max={90}
                value={policy.studentUploadRetentionDays}
                onChange={(e) => setPolicy((p) => ({ ...p, studentUploadRetentionDays: Number(e.target.value) }))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Max Student Upload (MB)</label>
              <input
                type="number"
                min={1}
                max={50}
                value={policy.maxStudentUploadMb}
                onChange={(e) => setPolicy((p) => ({ ...p, maxStudentUploadMb: Number(e.target.value) }))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Max Library Upload (MB)</label>
              <input
                type="number"
                min={5}
                max={100}
                value={policy.maxLibraryUploadMb}
                onChange={(e) => setPolicy((p) => ({ ...p, maxLibraryUploadMb: Number(e.target.value) }))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white font-semibold flex items-center gap-1.5"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>Save Policies</span>
          </button>
        </form>
      )}
    </div>
  );
};
