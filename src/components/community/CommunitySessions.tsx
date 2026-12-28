import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Bell,
  BellOff,
  Calendar,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  FileText,
  Loader2,
  MessageSquare,
  Paperclip,
  PlayCircle,
  Plus,
  Search,
  Send,
  Trash2,
  UserCheck,
  Users,
  Video,
  X,
  XCircle,
} from "lucide-react";
import { useFirebase } from "../../contexts/FirebaseContext";
import {
  createNotification,
  deleteCommunityAttachment,
  deleteCommunitySession,
  deleteSessionDiscussion,
  deleteSessionRegistration,
  getEffectiveSessionStatus,
  isSafeHttpOrLocalUrl,
  makeDocId,
  saveCommunitySession,
  saveSessionRegistration,
  sendSessionDiscussion,
  subscribeCommunitySessions,
  subscribeSessionDiscussions,
  subscribeSessionRegistrationsForSession,
  subscribeSessionRegistrationsForUser,
  updateCommunitySession,
  updateSessionDiscussionText,
  updateSessionRegistration,
  uploadCommunityAttachment,
} from "../../services/firestoreService";
import {
  AcademicCourse,
  CommunityAttachment,
  CommunitySession,
  SessionDiscussionMessage,
  SessionRegistration,
  SessionStatus,
} from "../../types";

interface CommunitySessionsProps {
  courses: AcademicCourse[];
  onOpenAuth?: () => void;
  /** Optional override when mounted inside Admin/Moderation portal */
  forceManagerMode?: boolean;
  /** Notify parent of live session list updates if desired */
  onSessionsChange?: (sessions: CommunitySession[]) => void;
}

const STATUS_BADGE: Record<SessionStatus, string> = {
  upcoming: "bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800",
  live: "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800",
  completed: "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700",
  cancelled: "bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800",
};

function toLocalDateTimeInput(iso?: string): string {
  if (!iso) {
    const d = new Date(Date.now() + 24 * 3600 * 1000);
    d.setMinutes(0, 0, 0);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export const CommunitySessions: React.FC<CommunitySessionsProps> = ({
  courses,
  onOpenAuth,
  forceManagerMode = false,
  onSessionsChange,
}) => {
  const { firebaseUser, profile, isAdmin, isModerator } = useFirebase();
  const canManageAll =
    forceManagerMode ||
    isAdmin ||
    isModerator ||
    profile?.role === "educator";

  const [sessions, setSessions] = useState<CommunitySession[]>([]);
  const [myRegs, setMyRegs] = useState<SessionRegistration[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Filters
  const [statusFilter, setStatusFilter] = useState<"all" | SessionStatus>("all");
  const [courseFilter, setCourseFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  // Selected session detail drawer
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<"info" | "qa" | "attendees">("info");
  const [qaMessages, setQaMessages] = useState<SessionDiscussionMessage[]>([]);
  const [qaText, setQaText] = useState("");
  const [editingQaId, setEditingQaId] = useState<string | null>(null);
  const [editingQaText, setEditingQaText] = useState("");
  const [sendingQa, setSendingQa] = useState(false);
  const [sessionRegs, setSessionRegs] = useState<SessionRegistration[]>([]);

  // Create/Edit Modal
  const [showForm, setShowForm] = useState(false);
  const [editingSession, setEditingSession] = useState<CommunitySession | null>(null);
  const [fTitle, setFTitle] = useState("");
  const [fDesc, setFDesc] = useState("");
  const [fCourseCode, setFCourseCode] = useState("");
  const [fInstructor, setFInstructor] = useState("");
  const [fScheduledAt, setFScheduledAt] = useState(toLocalDateTimeInput());
  const [fDuration, setFDuration] = useState(60);
  const [fMeetingUrl, setFMeetingUrl] = useState("");
  const [fRecordingUrl, setFRecordingUrl] = useState("");
  const [fStatus, setFStatus] = useState<SessionStatus>("upcoming");
  const [fMaterials, setFMaterials] = useState<CommunityAttachment[]>([]);
  const [uploadingMat, setUploadingMat] = useState(false);
  const [savingForm, setSavingForm] = useState(false);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const matInputRef = useRef<HTMLInputElement>(null);

  // Confirm delete inline
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Subscribe to sessions
  useEffect(() => {
    setLoading(true);
    const unsub = subscribeCommunitySessions(
      (list) => {
        setSessions(list);
        onSessionsChange?.(list);
        setLoading(false);
      },
      (err) => {
        setErrorMsg(err?.message || "Failed to load academic sessions.");
        setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  // Subscribe to current user's registrations
  useEffect(() => {
    if (!firebaseUser) {
      setMyRegs([]);
      return;
    }
    const unsub = subscribeSessionRegistrationsForUser(firebaseUser.uid, setMyRegs);
    return () => unsub();
  }, [firebaseUser]);

  const selectedSession = useMemo(
    () => sessions.find((s) => s.id === selectedId) || null,
    [sessions, selectedId]
  );

  // Subscribe to Q&A and registrations for the active session
  useEffect(() => {
    if (!selectedSession) {
      setQaMessages([]);
      setSessionRegs([]);
      return;
    }
    const unsubQa = subscribeSessionDiscussions(selectedSession.id, setQaMessages);
    const unsubRegs = subscribeSessionRegistrationsForSession(selectedSession.id, setSessionRegs);
    return () => {
      unsubQa();
      unsubRegs();
    };
  }, [selectedSession?.id]);

  const flashSuccess = (msg: string) => {
    setSuccessMsg(msg);
    setErrorMsg("");
    setTimeout(() => setSuccessMsg(""), 4000);
  };

  const myRegBySession = useMemo(() => {
    const map = new Map<string, SessionRegistration>();
    for (const r of myRegs) map.set(r.sessionId, r);
    return map;
  }, [myRegs]);

  const availableCourseCodes = useMemo(() => {
    const set = new Set<string>();
    for (const c of courses) if (c.code) set.add(c.code.toUpperCase());
    for (const s of sessions) if (s.courseCode) set.add(s.courseCode.toUpperCase());
    return Array.from(set).sort();
  }, [courses, sessions]);

  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sessions.filter((s) => {
      const eff = getEffectiveSessionStatus(s);
      if (statusFilter !== "all" && eff !== statusFilter) return false;
      if (courseFilter !== "ALL" && (s.courseCode || "").toUpperCase() !== courseFilter) return false;
      if (q) {
        const hay = `${s.title} ${s.description} ${s.courseCode} ${s.instructorName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sessions, statusFilter, courseFilter, searchQuery]);

  const openCreateForm = () => {
    if (!firebaseUser) {
      onOpenAuth?.();
      return;
    }
    setEditingSession(null);
    setFTitle("");
    setFDesc("");
    setFCourseCode(courses[0]?.code || "GENERAL");
    setFInstructor(profile?.fullName || firebaseUser.displayName || "Instructor");
    setFScheduledAt(toLocalDateTimeInput());
    setFDuration(60);
    setFMeetingUrl("");
    setFRecordingUrl("");
    setFStatus("upcoming");
    setFMaterials([]);
    setShowForm(true);
  };

  const openEditForm = (s: CommunitySession) => {
    setEditingSession(s);
    setFTitle(s.title);
    setFDesc(s.description);
    setFCourseCode(s.courseCode || "GENERAL");
    setFInstructor(s.instructorName || "");
    setFScheduledAt(toLocalDateTimeInput(s.scheduledAt));
    setFDuration(s.durationMinutes || 60);
    setFMeetingUrl(s.meetingUrl || "");
    setFRecordingUrl(s.recordingUrl || "");
    setFStatus(s.status);
    setFMaterials(Array.isArray(s.materials) ? s.materials : []);
    setShowForm(true);
  };

  const handleUploadMaterial = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !firebaseUser) return;
    setUploadingMat(true);
    setErrorMsg("");
    try {
      const att = await uploadCommunityAttachment(file);
      att.uploadedBy = firebaseUser.uid;
      setFMaterials((prev) => [...prev, att]);
      flashSuccess(`Uploaded "${att.fileName}". Save the session to attach it.`);
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to upload material.");
    } finally {
      setUploadingMat(false);
      if (matInputRef.current) matInputRef.current.value = "";
    }
  };

  const handleSaveSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    if (!fTitle.trim() || !fScheduledAt) {
      setErrorMsg("Session title and schedule date/time are required.");
      return;
    }
    if (fMeetingUrl.trim() && !isSafeHttpOrLocalUrl(fMeetingUrl.trim())) {
      setErrorMsg("Meeting link must start with https:// or http://.");
      return;
    }
    if (fRecordingUrl.trim() && !isSafeHttpOrLocalUrl(fRecordingUrl.trim())) {
      setErrorMsg("Recording link must start with https:// or http://.");
      return;
    }
    setSavingForm(true);
    setErrorMsg("");
    try {
      const isoDate = new Date(fScheduledAt).toISOString();
      const now = new Date().toISOString();
      if (editingSession) {
        const wasCancelled = editingSession.status !== "cancelled" && fStatus === "cancelled";
        await updateCommunitySession(editingSession.id, {
          title: fTitle.trim(),
          description: fDesc.trim(),
          courseCode: fCourseCode.trim().toUpperCase() || "GENERAL",
          instructorName: fInstructor.trim() || "Instructor",
          scheduledAt: isoDate,
          durationMinutes: Math.min(Math.max(Number(fDuration) || 60, 15), 480),
          status: fStatus,
          meetingUrl: fMeetingUrl.trim() || undefined,
          recordingUrl: fRecordingUrl.trim() || undefined,
          materials: fMaterials,
        });
        if (wasCancelled) {
          for (const reg of sessionRegs.filter((r) => r.sessionId === editingSession.id)) {
            if (reg.userId !== firebaseUser.uid) {
              createNotification({
                id: makeDocId("notif"),
                userId: reg.userId,
                title: "Session Cancelled",
                message: `"${fTitle.trim()}" (${fCourseCode}) has been cancelled.`,
                type: "session",
                read: false,
                createdAt: now,
              });
            }
          }
        }
        flashSuccess("Session updated.");
      } else {
        const session: CommunitySession = {
          id: makeDocId("sess"),
          title: fTitle.trim(),
          description: fDesc.trim(),
          courseCode: fCourseCode.trim().toUpperCase() || "GENERAL",
          instructorId: firebaseUser.uid,
          instructorName: fInstructor.trim() || profile?.fullName || "Instructor",
          scheduledAt: isoDate,
          durationMinutes: Math.min(Math.max(Number(fDuration) || 60, 15), 480),
          status: fStatus,
          meetingUrl: fMeetingUrl.trim() || undefined,
          recordingUrl: fRecordingUrl.trim() || undefined,
          materials: fMaterials,
          attendeeCount: 0,
          createdBy: firebaseUser.uid,
          createdAt: now,
          updatedAt: now,
        };
        await saveCommunitySession(session);
        setSelectedId(session.id);
        flashSuccess("Academic session scheduled.");
      }
      setShowForm(false);
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not save session.");
    } finally {
      setSavingForm(false);
    }
  };

  const handleToggleRegister = async (session: CommunitySession) => {
    if (!firebaseUser) {
      onOpenAuth?.();
      return;
    }
    setBusyActionId(session.id);
    setErrorMsg("");
    const existing = myRegBySession.get(session.id);
    try {
      if (existing) {
        await deleteSessionRegistration(existing.id);
        await updateCommunitySession(session.id, {
          attendeeCount: Math.max(0, (session.attendeeCount || 1) - 1),
        }).catch(() => {});
        flashSuccess("Registration cancelled.");
      } else {
        const reg: SessionRegistration = {
          id: `${session.id}_${firebaseUser.uid}`,
          sessionId: session.id,
          userId: firebaseUser.uid,
          userName: profile?.fullName || firebaseUser.displayName || "Student",
          userEmail: firebaseUser.email || undefined,
          reminderEnabled: true,
          attended: false,
          registeredAt: new Date().toISOString(),
        };
        await saveSessionRegistration(reg);
        await updateCommunitySession(session.id, {
          attendeeCount: (session.attendeeCount || 0) + 1,
        }).catch(() => {});
        createNotification({
          id: makeDocId("notif"),
          userId: firebaseUser.uid,
          title: "Session Reminder Enabled",
          message: `You are registered for "${session.title}" on ${new Date(session.scheduledAt).toLocaleString()}.`,
          type: "session",
          read: false,
          createdAt: new Date().toISOString(),
        });
        flashSuccess("Registered! A reminder has been added to your notifications.");
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not update registration.");
    } finally {
      setBusyActionId(null);
    }
  };

  const handleToggleReminder = async (session: CommunitySession, reg: SessionRegistration) => {
    try {
      const next = !reg.reminderEnabled;
      await updateSessionRegistration(reg.id, { reminderEnabled: next });
      flashSuccess(next ? "Session reminder turned on." : "Session reminder muted.");
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not update reminder.");
    }
  };

  const handleQuickStatus = async (session: CommunitySession, nextStatus: SessionStatus) => {
    if (!firebaseUser) return;
    setBusyActionId(session.id);
    try {
      await updateCommunitySession(session.id, { status: nextStatus });
      if (nextStatus === "cancelled") {
        const now = new Date().toISOString();
        for (const r of sessionRegs.filter((x) => x.sessionId === session.id)) {
          if (r.userId !== firebaseUser.uid) {
            createNotification({
              id: makeDocId("notif"),
              userId: r.userId,
              title: "Session Cancelled",
              message: `"${session.title}" (${session.courseCode}) has been cancelled.`,
              type: "session",
              read: false,
              createdAt: now,
            });
          }
        }
      }
      flashSuccess(`Session marked as ${nextStatus}.`);
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to update session status.");
    } finally {
      setBusyActionId(null);
    }
  };

  const handleDeleteSession = async (session: CommunitySession) => {
    setBusyActionId(session.id);
    try {
      await deleteCommunitySession(session.id);
      if (selectedId === session.id) setSelectedId(null);
      setConfirmDeleteId(null);
      flashSuccess("Session deleted.");
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to delete session.");
    } finally {
      setBusyActionId(null);
    }
  };

  const handleMarkAttendance = async (reg: SessionRegistration) => {
    try {
      await updateSessionRegistration(reg.id, { attended: !reg.attended });
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not update attendance.");
    }
  };

  const handleSendQa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      onOpenAuth?.();
      return;
    }
    if (!selectedSession || !qaText.trim()) return;
    setSendingQa(true);
    try {
      const msg: SessionDiscussionMessage = {
        id: makeDocId("sqa"),
        sessionId: selectedSession.id,
        authorId: firebaseUser.uid,
        authorName: profile?.fullName || firebaseUser.displayName || "Student",
        authorRole: isAdmin ? "admin" : isModerator ? "moderator" : selectedSession.instructorId === firebaseUser.uid ? "instructor" : "student",
        text: qaText.trim(),
        createdAt: new Date().toISOString(),
      };
      await sendSessionDiscussion(selectedSession.id, msg);
      setQaText("");
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not post question.");
    } finally {
      setSendingQa(false);
    }
  };

  const canEditSession = (s: CommunitySession) =>
    Boolean(firebaseUser && (canManageAll || s.instructorId === firebaseUser.uid));

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Video className="w-5 h-5 text-teal-600" />
            Academic Sessions &amp; Live Tutorials
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Browse upcoming, live, and recorded tutorials. Register to get reminders, materials, and Q&amp;A access.
          </p>
        </div>
        {canManageAll && (
          <button
            onClick={openCreateForm}
            className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
          >
            <Plus className="w-4 h-4" />
            Schedule Session
          </button>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-xl px-4 py-2.5 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span className="flex-1">{errorMsg}</span>
          <button onClick={() => setErrorMsg("")}><X className="w-3.5 h-3.5" /></button>
        </div>
      )}
      {successMsg && (
        <div className="rounded-xl px-4 py-2.5 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search sessions, instructors, or courses..."
            className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
          />
        </div>
        <select
          value={courseFilter}
          onChange={(e) => setCourseFilter(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
        >
          <option value="ALL">All Courses</option>
          {availableCourseCodes.map((code) => (
            <option key={code} value={code}>{code}</option>
          ))}
        </select>
        <div className="flex flex-wrap gap-1">
          {(["all", "upcoming", "live", "completed", "cancelled"] as const).map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold capitalize ${
                statusFilter === st
                  ? "bg-teal-600 text-white"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Create / Edit Form Modal */}
      {showForm && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveSession}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-5 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {editingSession ? "Edit Academic Session" : "Schedule New Academic Session"}
              </h3>
              <button type="button" onClick={() => setShowForm(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="sm:col-span-2 space-y-1">
                <span className="font-semibold">Title *</span>
                <input
                  type="text"
                  required
                  value={fTitle}
                  onChange={(e) => setFTitle(e.target.value)}
                  placeholder="e.g., BIO101 Cell Division Live Revision"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </label>
              <label className="sm:col-span-2 space-y-1">
                <span className="font-semibold">Description</span>
                <textarea
                  rows={2}
                  value={fDesc}
                  onChange={(e) => setFDesc(e.target.value)}
                  placeholder="Topics covered, preparation tips, and Q&A format..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Course Code</span>
                <select
                  value={fCourseCode}
                  onChange={(e) => setFCourseCode(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  <option value="GENERAL">GENERAL</option>
                  {courses.map((c) => (
                    <option key={c.id} value={c.code}>
                      {c.code} — {c.title}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Instructor / Tutor</span>
                <input
                  type="text"
                  value={fInstructor}
                  onChange={(e) => setFInstructor(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Date &amp; Time *</span>
                <input
                  type="datetime-local"
                  required
                  value={fScheduledAt}
                  onChange={(e) => setFScheduledAt(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Duration (minutes)</span>
                <input
                  type="number"
                  min={15}
                  max={480}
                  value={fDuration}
                  onChange={(e) => setFDuration(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Meeting URL (Zoom / Meet / Teams)</span>
                <input
                  type="url"
                  value={fMeetingUrl}
                  onChange={(e) => setFMeetingUrl(e.target.value)}
                  placeholder="https://meet.google.com/..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Recording URL (optional)</span>
                <input
                  type="url"
                  value={fRecordingUrl}
                  onChange={(e) => setFRecordingUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </label>
              <label className="sm:col-span-2 space-y-1">
                <span className="font-semibold">Status</span>
                <select
                  value={fStatus}
                  onChange={(e) => setFStatus(e.target.value as SessionStatus)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  <option value="upcoming">Upcoming</option>
                  <option value="live">Live Now</option>
                  <option value="completed">Completed</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </label>
            </div>

            {/* Materials Upload */}
            <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Session Materials ({fMaterials.length})
                </span>
                <input ref={matInputRef} type="file" className="hidden" onChange={handleUploadMaterial} />
                <button
                  type="button"
                  disabled={uploadingMat}
                  onClick={() => matInputRef.current?.click()}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-xs font-semibold flex items-center gap-1"
                >
                  {uploadingMat ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Paperclip className="w-3.5 h-3.5" />}
                  Upload File
                </button>
              </div>
              {fMaterials.length > 0 && (
                <div className="space-y-1">
                  {fMaterials.map((m) => (
                    <div key={m.id} className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 text-xs">
                      <span className="truncate">{m.fileName}</span>
                      <button
                        type="button"
                        onClick={() => {
                          if (m.storedFileName) deleteCommunityAttachment(m.storedFileName).catch(() => {});
                          setFMaterials((prev) => prev.filter((x) => x.id !== m.id));
                        }}
                        className="text-rose-500 hover:text-rose-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingForm}
                className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold flex items-center gap-1.5"
              >
                {savingForm && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {editingSession ? "Save Changes" : "Create Session"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Main Split Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Session List */}
        <div className="lg:col-span-5 space-y-2.5">
          {loading ? (
            <div className="py-10 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading academic sessions...
            </div>
          ) : filteredSessions.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center space-y-2">
              <Video className="w-7 h-7 text-slate-400 mx-auto" />
              <p className="text-sm font-bold text-slate-900 dark:text-white">No sessions match your filters</p>
              <p className="text-xs text-slate-500">
                {canManageAll
                  ? "Schedule your first academic tutorial or revision session."
                  : "Check back soon for upcoming instructor-led and peer revision sessions."}
              </p>
            </div>
          ) : (
            filteredSessions.map((s) => {
              const eff = getEffectiveSessionStatus(s);
              const isReg = myRegBySession.has(s.id);
              const active = selectedId === s.id;
              return (
                <button
                  key={s.id}
                  onClick={() => {
                    setSelectedId(s.id);
                    setDetailTab("info");
                  }}
                  className={`w-full text-left p-4 rounded-2xl border transition-colors space-y-2 ${
                    active
                      ? "bg-teal-50/70 dark:bg-teal-950/30 border-teal-500"
                      : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-700 dark:text-slate-200">
                        {s.courseCode || "GENERAL"}
                      </span>
                      <span className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${STATUS_BADGE[eff]}`}>
                        {eff}
                      </span>
                    </div>
                    {isReg && (
                      <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-0.5">
                        <CheckCircle2 className="w-3 h-3" /> Registered
                      </span>
                    )}
                  </div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">{s.title}</h3>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="flex items-center gap-1">
                      <Calendar className="w-3 h-3" />
                      {new Date(s.scheduledAt).toLocaleString()}
                    </span>
                    <span className="flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {s.durationMinutes} min
                    </span>
                    <span className="flex items-center gap-1">
                      <Users className="w-3 h-3" />
                      {s.attendeeCount || 0}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500">By {s.instructorName}</p>
                </button>
              );
            })
          )}
        </div>

        {/* Session Detail Panel */}
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 min-h-[420px] flex flex-col">
          {!selectedSession ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center text-slate-500 space-y-2 py-12">
              <Video className="w-8 h-8 text-slate-400" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">Select a session to view details</p>
              <p className="text-xs">Register, join live links, download materials, or ask questions.</p>
            </div>
          ) : (
            (() => {
              const eff = getEffectiveSessionStatus(selectedSession);
              const myReg = myRegBySession.get(selectedSession.id);
              const manager = canEditSession(selectedSession);
              return (
                <div className="flex-1 flex flex-col space-y-4">
                  {/* Top Info */}
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold">
                          {selectedSession.courseCode || "GENERAL"}
                        </span>
                        <span className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${STATUS_BADGE[eff]}`}>
                          {eff}
                        </span>
                      </div>
                      <h2 className="text-lg font-bold text-slate-900 dark:text-white">{selectedSession.title}</h2>
                      <p className="text-xs text-slate-500">
                        Instructor: <strong className="text-slate-700 dark:text-slate-200">{selectedSession.instructorName}</strong> &middot;{" "}
                        {new Date(selectedSession.scheduledAt).toLocaleString()} ({selectedSession.durationMinutes} min)
                      </p>
                    </div>
                    {manager && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => openEditForm(selectedSession)}
                          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                          title="Edit session"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        {eff !== "cancelled" && eff !== "completed" && (
                          <button
                            disabled={busyActionId === selectedSession.id}
                            onClick={() => handleQuickStatus(selectedSession, "cancelled")}
                            className="p-2 rounded-lg border border-amber-200 dark:border-amber-800 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                            title="Cancel session"
                          >
                            <XCircle className="w-4 h-4" />
                          </button>
                        )}
                        {confirmDeleteId === selectedSession.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => handleDeleteSession(selectedSession)}
                              className="px-2 py-1 rounded bg-rose-600 text-white text-[10px] font-bold"
                            >
                              Confirm
                            </button>
                            <button
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 rounded bg-slate-200 dark:bg-slate-700 text-[10px] font-bold"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => setConfirmDeleteId(selectedSession.id)}
                            className="p-2 rounded-lg border border-rose-200 dark:border-rose-800 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                            title="Delete session"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Primary Student Actions */}
                  <div className="flex flex-wrap items-center gap-2">
                    {eff !== "cancelled" && eff !== "completed" && (
                      <button
                        disabled={busyActionId === selectedSession.id}
                        onClick={() => handleToggleRegister(selectedSession)}
                        className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
                          myReg
                            ? "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200"
                            : "bg-teal-600 hover:bg-teal-500 text-white"
                        }`}
                      >
                        {busyActionId === selectedSession.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : myReg ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <UserCheck className="w-3.5 h-3.5" />
                        )}
                        {myReg ? "Registered (Cancel)" : "Register for Session"}
                      </button>
                    )}
                    {myReg && eff !== "cancelled" && (
                      <button
                        onClick={() => handleToggleReminder(selectedSession, myReg)}
                        className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5"
                      >
                        {myReg.reminderEnabled ? <Bell className="w-3.5 h-3.5 text-teal-600" /> : <BellOff className="w-3.5 h-3.5 text-slate-400" />}
                        {myReg.reminderEnabled ? "Reminder On" : "Reminder Off"}
                      </button>
                    )}
                    {selectedSession.meetingUrl && isSafeHttpOrLocalUrl(selectedSession.meetingUrl) && eff !== "cancelled" && (
                      <a
                        href={selectedSession.meetingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Join Live Meeting
                      </a>
                    )}
                    {selectedSession.recordingUrl && isSafeHttpOrLocalUrl(selectedSession.recordingUrl) && (
                      <a
                        href={selectedSession.recordingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5"
                      >
                        <PlayCircle className="w-3.5 h-3.5" />
                        Watch Recording
                      </a>
                    )}
                  </div>

                  {/* Detail Sub-tabs */}
                  <div className="flex gap-1 border-b border-slate-100 dark:border-slate-800 pb-2">
                    {[
                      { id: "info", label: "Details & Materials" },
                      { id: "qa", label: `Q&A (${qaMessages.length})` },
                      ...(manager ? [{ id: "attendees", label: `Registrations (${sessionRegs.length})` }] : []),
                    ].map((t) => (
                      <button
                        key={t.id}
                        onClick={() => setDetailTab(t.id as any)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                          detailTab === t.id
                            ? "bg-teal-600 text-white"
                            : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  {detailTab === "info" && (
                    <div className="space-y-4 text-xs">
                      <p className="text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                        {selectedSession.description || "No detailed description provided yet."}
                      </p>

                      <div className="space-y-2">
                        <h4 className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <FileText className="w-4 h-4 text-teal-600" />
                          Session Materials
                        </h4>
                        {!selectedSession.materials || selectedSession.materials.length === 0 ? (
                          <p className="text-slate-500 italic">No materials uploaded for this session yet.</p>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {selectedSession.materials.map((m) => (
                              <div
                                key={m.id}
                                className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50"
                              >
                                <span className="truncate font-medium">{m.fileName}</span>
                                {isSafeHttpOrLocalUrl(m.fileUrl) && (
                                  <a
                                    href={m.fileUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-teal-600 hover:underline font-bold shrink-0"
                                  >
                                    Open
                                  </a>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {detailTab === "qa" && (
                    <div className="flex-1 flex flex-col space-y-3 min-h-[260px]">
                      <div className="flex-1 overflow-y-auto max-h-[300px] space-y-2 pr-1">
                        {qaMessages.length === 0 ? (
                          <div className="py-10 text-center text-xs text-slate-500">
                            <MessageSquare className="w-6 h-6 mx-auto mb-1 text-slate-400" />
                            No questions yet. Ask the instructor or share a study note!
                          </div>
                        ) : (
                          qaMessages.map((q) => (
                            <div
                              key={q.id}
                              className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-bold text-slate-900 dark:text-white">{q.authorName}</span>
                                  {q.authorRole && q.authorRole !== "student" && (
                                    <span className="px-1.5 py-0.5 rounded bg-teal-100 dark:bg-teal-900/50 text-teal-700 dark:text-teal-300 text-[9px] font-bold uppercase">
                                      {q.authorRole}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-2">
                                  <span className="text-[10px] text-slate-400">
                                    {new Date(q.createdAt).toLocaleString()}
                                  </span>
                                  {q.authorId === firebaseUser?.uid && (
                                    <button
                                      onClick={() => {
                                        setEditingQaId(q.id);
                                        setEditingQaText(q.text);
                                      }}
                                      className="text-slate-400 hover:text-teal-600"
                                      title="Edit message"
                                    >
                                      <Edit3 className="w-3 h-3" />
                                    </button>
                                  )}
                                  {(manager || q.authorId === firebaseUser?.uid) && (
                                    <button
                                      onClick={async () => {
                                        try {
                                          await deleteSessionDiscussion(selectedSession.id, q.id);
                                        } catch (err: any) {
                                          setErrorMsg(err?.message || "Could not delete message.");
                                        }
                                      }}
                                      className="text-slate-400 hover:text-rose-500"
                                      title="Delete message"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              </div>
                              {editingQaId === q.id ? (
                                <div className="flex gap-1.5 pt-1">
                                  <input
                                    value={editingQaText}
                                    onChange={(e) => setEditingQaText(e.target.value)}
                                    className="flex-1 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs"
                                  />
                                  <button
                                    onClick={async () => {
                                      if (!editingQaText.trim()) return;
                                      try {
                                        await updateSessionDiscussionText(selectedSession.id, q.id, editingQaText);
                                        setEditingQaId(null);
                                      } catch (err: any) {
                                        setErrorMsg(err?.message || "Could not update message.");
                                      }
                                    }}
                                    className="px-2 py-1 rounded-lg bg-teal-600 text-white text-[10px] font-bold"
                                  >
                                    Save
                                  </button>
                                  <button
                                    onClick={() => setEditingQaId(null)}
                                    className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 text-[10px] font-bold"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <p className="text-slate-700 dark:text-slate-200 whitespace-pre-wrap">
                                  {q.text}
                                  {q.edited && <span className="ml-1.5 text-[10px] text-slate-400">(edited)</span>}
                                </p>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                      <form onSubmit={handleSendQa} className="flex gap-2">
                        <input
                          type="text"
                          value={qaText}
                          onChange={(e) => setQaText(e.target.value)}
                          placeholder={firebaseUser ? "Ask a question about this session..." : "Sign in to ask a question..."}
                          className="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                        />
                        <button
                          type="submit"
                          disabled={sendingQa || (Boolean(firebaseUser) && !qaText.trim())}
                          className="px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1"
                        >
                          {sendingQa ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                          Post
                        </button>
                      </form>
                    </div>
                  )}

                  {detailTab === "attendees" && manager && (
                    <div className="space-y-2 max-h-[300px] overflow-y-auto text-xs">
                      {sessionRegs.length === 0 ? (
                        <p className="text-slate-500 py-6 text-center">No students have registered yet.</p>
                      ) : (
                        sessionRegs.map((r) => (
                          <div
                            key={r.id}
                            className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700"
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 dark:text-white truncate">{r.userName}</div>
                              <div className="text-[11px] text-slate-500">
                                Registered {new Date(r.registeredAt).toLocaleString()}
                              </div>
                            </div>
                            <button
                              onClick={() => handleMarkAttendance(r)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                                r.attended
                                  ? "bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300"
                                  : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                              }`}
                            >
                              {r.attended ? "Attended" : "Mark Present"}
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              );
            })()
          )}
        </div>
      </div>
    </div>
  );
};
