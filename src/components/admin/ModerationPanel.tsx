import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Flag,
  FolderOpen,
  Loader2,
  Megaphone,
  MessageSquare,
  Plus,
  Settings,
  Trash2,
  Users,
  Video,
  ShieldAlert,
  ClipboardList,
  Search,
  Ban,
  UserCheck,
  Edit3,
} from "lucide-react";
import { useFirebase } from "../../contexts/FirebaseContext";
import {
  adminSetUserRestricted,
  deleteAnnouncement,
  deleteContentReport,
  deleteDiscussion,
  deleteDiscussionReply,
  deleteGroupMessage,
  deleteSharedResource,
  deleteStudyGroupAdmin,
  fetchAllSessionRegistrations,
  fetchAllUsersForAdmin,
  fetchAnnouncements,
  fetchCommunitySessions,
  fetchContentReports,
  fetchDiscussions,
  fetchGroupMessages,
  fetchModerationRecords,
  fetchPlatformConfig,
  fetchPublicProfiles,
  fetchSharedResources,
  fetchStudyGroups,
  logAdminAction,
  makeDocId,
  saveAnnouncement,
  saveModerationRecord,
  savePlatformConfig,
  updateContentReport,
  updateDiscussion,
  updateSharedResource,
} from "../../services/firestoreService";
import {
  AcademicCourse,
  Announcement,
  CommunityDiscussion,
  CommunitySession,
  ContentReport,
  GroupMessage,
  ModerationRecord,
  PlatformConfig,
  SessionRegistration,
  SharedResource,
  StudyGroup,
} from "../../types";
import { CommunitySessions } from "../community/CommunitySessions";

interface ModerationPanelProps {
  courses: AcademicCourse[];
  isAdmin: boolean;
  onConfigUpdated?: (cfg: PlatformConfig) => void;
  onAnnouncementsUpdated?: (anns: Announcement[]) => void;
}

type ModSubTab =
  | "reports"
  | "sessions"
  | "members"
  | "discussions"
  | "resources"
  | "groups"
  | "announcements"
  | "logs"
  | "policies";

export const ModerationPanel: React.FC<ModerationPanelProps> = ({
  courses,
  isAdmin,
  onConfigUpdated,
  onAnnouncementsUpdated,
}) => {
  const { firebaseUser, profile } = useFirebase();
  const [subTab, setSubTab] = useState<ModSubTab>("reports");
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; msg: string } | null>(null);

  const [reports, setReports] = useState<ContentReport[]>([]);
  const [discussions, setDiscussions] = useState<CommunityDiscussion[]>([]);
  const [resources, setResources] = useState<SharedResource[]>([]);
  const [groups, setGroups] = useState<StudyGroup[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [groupMsgs, setGroupMsgs] = useState<GroupMessage[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [sessions, setSessions] = useState<CommunitySession[]>([]);
  const [registrations, setRegistrations] = useState<SessionRegistration[]>([]);
  const [members, setMembers] = useState<any[]>([]);
  const [modLogs, setModLogs] = useState<ModerationRecord[]>([]);
  const [memberSearch, setMemberSearch] = useState("");

  // Announcement composer
  const [annTitle, setAnnTitle] = useState("");
  const [annMsg, setAnnMsg] = useState("");
  const [annPriority, setAnnPriority] = useState<Announcement["priority"]>("normal");
  const [annScope, setAnnScope] = useState<Announcement["targetScope"]>("all");
  const [annCourse, setAnnCourse] = useState("");
  const [editingAnnId, setEditingAnnId] = useState<string | null>(null);

  // Platform Policies (admin-only)
  const [policy, setPolicy] = useState<PlatformConfig>({
    studentUploadRetentionDays: 7,
    maxStudentUploadMb: 15,
    maxLibraryUploadMb: 25,
    allowStudentCommunityPosting: true,
    allowPrivateMessaging: true,
    allowSharedResources: true,
  });

  const refreshAll = async () => {
    setLoading(true);
    try {
      const [rpts, discs, resList, grps, anns, cfg, sessList, regList, memList, logsList] =
        await Promise.all([
          fetchContentReports(),
          fetchDiscussions("ALL", true),
          fetchSharedResources(true),
          fetchStudyGroups(),
          fetchAnnouncements(true),
          fetchPlatformConfig(),
          fetchCommunitySessions(),
          fetchAllSessionRegistrations(),
          isAdmin ? fetchAllUsersForAdmin().catch(() => fetchPublicProfiles()) : fetchPublicProfiles(),
          fetchModerationRecords(),
        ]);
      setReports(rpts);
      setDiscussions(discs);
      setResources(resList);
      setGroups(grps);
      setAnnouncements(anns);
      setPolicy(cfg);
      setSessions(sessList);
      setRegistrations(regList);
      setMembers(memList);
      setModLogs(logsList);
      onAnnouncementsUpdated?.(anns.filter((a) => a.isActive));
    } catch (err: any) {
      setFeedback({ type: "err", msg: err?.message || "Failed to load moderation data." });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshAll();
  }, []);

  useEffect(() => {
    if (!selectedGroupId) {
      setGroupMsgs([]);
      return;
    }
    fetchGroupMessages(selectedGroupId).then(setGroupMsgs).catch(() => setGroupMsgs([]));
  }, [selectedGroupId]);

  const handleResolveReport = async (report: ContentReport, action: "dismissed" | "action_taken") => {
    if (!firebaseUser) return;
    try {
      if (action === "action_taken") {
        if (report.targetType === "discussion") {
          await updateDiscussion(report.targetId, { status: "hidden" }).catch(() => {});
          setDiscussions((prev) =>
            prev.map((d) => (d.id === report.targetId ? { ...d, status: "hidden" } : d))
          );
        } else if (report.targetType === "reply" && report.parentId) {
          await deleteDiscussionReply(report.parentId, report.targetId).catch(() => {});
        } else if (report.targetType === "shared_resource") {
          await updateSharedResource(report.targetId, { status: "hidden" }).catch(() => {});
          setResources((prev) =>
            prev.map((r) => (r.id === report.targetId ? { ...r, status: "hidden" } : r))
          );
        } else if (report.targetType === "group_message" && report.parentId) {
          await deleteGroupMessage(report.parentId, report.targetId).catch(() => {});
        }
      }
      await updateContentReport(report.id, {
        status: action,
        reviewedBy: firebaseUser.uid,
        resolutionNote: action === "action_taken" ? "Content hidden/removed by moderator" : "Reviewed & dismissed",
      });
      setReports((prev) =>
        prev.map((r) => (r.id === report.id ? { ...r, status: action } : r))
      );
      logAdminAction(firebaseUser.uid, firebaseUser.email || undefined, `report_${action}`, report.id);
      if (action === "action_taken") {
        const rec: ModerationRecord = {
          id: makeDocId("mod"),
          targetUserId: report.reporterId,
          targetUserName: report.targetPreview.slice(0, 100),
          action: "remove_content",
          reason: `${report.reason}: ${report.targetPreview.slice(0, 120)}`,
          relatedReportId: report.id,
          moderatorId: firebaseUser.uid,
          moderatorName: profile?.fullName || firebaseUser.displayName || "Moderator",
          createdAt: new Date().toISOString(),
        };
        saveModerationRecord(rec).catch(() => {});
        setModLogs((prev) => [rec, ...prev]);
      }
      setFeedback({ type: "ok", msg: `Report marked as ${action.replace("_", " ")}.` });
    } catch (err: any) {
      setFeedback({ type: "err", msg: err?.message || "Failed to update report." });
    }
  };

  const handleCreateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !annTitle.trim() || !annMsg.trim()) return;
    try {
      const existingAnn = editingAnnId ? announcements.find((a) => a.id === editingAnnId) : undefined;
      const ann: Announcement = {
        id: editingAnnId || makeDocId("ann"),
        title: annTitle.trim(),
        message: annMsg.trim(),
        priority: annPriority,
        targetScope: annScope,
        courseCode: annScope === "course" ? annCourse || undefined : undefined,
        authorId: existingAnn?.authorId || firebaseUser.uid,
        authorName: existingAnn?.authorName || profile?.fullName || firebaseUser.displayName || "Admin",
        isActive: existingAnn ? existingAnn.isActive : true,
        createdAt: existingAnn?.createdAt || new Date().toISOString(),
      };
      await saveAnnouncement(ann);
      const next = editingAnnId
        ? announcements.map((a) => (a.id === editingAnnId ? ann : a))
        : [ann, ...announcements];
      setAnnouncements(next);
      onAnnouncementsUpdated?.(next.filter((a) => a.isActive));
      logAdminAction(
        firebaseUser.uid,
        firebaseUser.email || undefined,
        editingAnnId ? "update_announcement" : "create_announcement",
        ann.id,
        existingAnn?.title,
        ann.title
      );
      setEditingAnnId(null);
      setAnnTitle("");
      setAnnMsg("");
      setFeedback({ type: "ok", msg: editingAnnId ? "Announcement updated." : "Announcement published." });
    } catch (err: any) {
      setFeedback({ type: "err", msg: err?.message || "Failed to save announcement." });
    }
  };

  const handleSavePolicies = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !firebaseUser) return;
    try {
      const sanitized: PlatformConfig = {
        ...policy,
        studentUploadRetentionDays: Math.min(Math.max(Number(policy.studentUploadRetentionDays) || 7, 1), 90),
        maxStudentUploadMb: Math.min(Math.max(Number(policy.maxStudentUploadMb) || 15, 1), 50),
        maxLibraryUploadMb: Math.min(Math.max(Number(policy.maxLibraryUploadMb) || 25, 1), 100),
      };
      await savePlatformConfig(sanitized);
      setPolicy(sanitized);
      onConfigUpdated?.(sanitized);
      logAdminAction(firebaseUser.uid, firebaseUser.email || undefined, "update_platform_policy", "global");
      setFeedback({ type: "ok", msg: "Platform policies updated." });
    } catch (err: any) {
      setFeedback({ type: "err", msg: err?.message || "Could not save platform policies." });
    }
  };

  const openReportCount = reports.filter((r) => r.status === "open").length;

  const handleToggleSuspendMember = async (member: any) => {
    if (!firebaseUser || !isAdmin) return;
    const nextRestricted = !member.isRestricted;
    try {
      await adminSetUserRestricted(member.id, nextRestricted);
      setMembers((prev) =>
        prev.map((m) => (m.id === member.id ? { ...m, isRestricted: nextRestricted } : m))
      );
      const rec: ModerationRecord = {
        id: makeDocId("mod"),
        targetUserId: member.id,
        targetUserName: member.fullName || member.email || member.id,
        action: nextRestricted ? "suspend" : "reinstate",
        reason: nextRestricted ? "Suspended by administrator" : "Reinstated by administrator",
        moderatorId: firebaseUser.uid,
        moderatorName: profile?.fullName || firebaseUser.displayName || "Admin",
        createdAt: new Date().toISOString(),
      };
      logAdminAction(
        firebaseUser.uid,
        firebaseUser.email || undefined,
        nextRestricted ? "suspend_user" : "reinstate_user",
        member.id,
        `isRestricted=${Boolean(member.isRestricted)}`,
        `isRestricted=${nextRestricted}`
      );
      await saveModerationRecord(rec).catch(() => {});
      setModLogs((prev) => [rec, ...prev]);
      setFeedback({
        type: "ok",
        msg: `${member.fullName || "Member"} ${nextRestricted ? "suspended" : "reinstated"}.`,
      });
    } catch (err: any) {
      setFeedback({ type: "err", msg: err?.message || "Could not update member status." });
    }
  };

  return (
    <div className="space-y-5">
      {/* Community Activity & Engagement Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {[
          { label: "Members", value: members.length },
          { label: "Sessions", value: sessions.length },
          { label: "Registrations", value: registrations.length },
          { label: "Study Groups", value: groups.length },
          { label: "Discussions", value: discussions.length },
          { label: "Open Reports", value: openReportCount },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 text-center"
          >
            <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums">{kpi.value}</div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{kpi.label}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          { id: "reports", label: `Reports (${openReportCount} open)`, icon: Flag },
          { id: "sessions", label: `Sessions (${sessions.length})`, icon: Video },
          { id: "members", label: `Members (${members.length})`, icon: ShieldAlert },
          { id: "discussions", label: `Discussions (${discussions.length})`, icon: MessageSquare },
          { id: "resources", label: `Shared Resources (${resources.length})`, icon: FolderOpen },
          { id: "groups", label: `Study Groups (${groups.length})`, icon: Users },
          { id: "announcements", label: "Announcements", icon: Megaphone },
          { id: "logs", label: `Moderation Log (${modLogs.length})`, icon: ClipboardList },
          ...(isAdmin ? [{ id: "policies", label: "Policies & Retention", icon: Settings }] : []),
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id as ModSubTab)}
              className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
                subTab === t.id
                  ? "bg-teal-600 text-white"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {feedback && (
        <div
          className={`rounded-xl px-4 py-2.5 text-xs font-semibold flex items-center gap-2 border ${
            feedback.type === "ok"
              ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
              : "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200"
          }`}
        >
          {feedback.type === "ok" ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{feedback.msg}</span>
        </div>
      )}

      {loading && (
        <div className="py-8 text-center">
          <Loader2 className="w-6 h-6 animate-spin mx-auto text-teal-600" />
        </div>
      )}

      {/* Academic Sessions Management */}
      {!loading && subTab === "sessions" && (
        <CommunitySessions
          courses={courses}
          forceManagerMode
          onSessionsChange={setSessions}
        />
      )}

      {/* Community Members & Suspension Management */}
      {!loading && subTab === "members" && (
        <div className="space-y-3">
          <div className="relative max-w-sm">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={memberSearch}
              onChange={(e) => setMemberSearch(e.target.value)}
              placeholder="Search members by name, email, or department..."
              className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
            />
          </div>
          <div className="space-y-2">
            {members
              .filter((m) => {
                const q = memberSearch.trim().toLowerCase();
                if (!q) return true;
                return `${m.fullName || ""} ${m.email || ""} ${m.department || ""}`.toLowerCase().includes(q);
              })
              .map((m) => (
                <div
                  key={m.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900 dark:text-white truncate">{m.fullName || "Unnamed User"}</span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold uppercase text-slate-600 dark:text-slate-300">
                        {m.role || m.userType || "student"}
                      </span>
                      {m.isRestricted && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 text-[10px] font-bold uppercase">
                          Suspended
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {[m.email, m.department, m.levelOrYear].filter(Boolean).join(" · ") || "Community Member"}
                    </div>
                  </div>
                  {isAdmin && m.id !== firebaseUser?.uid && (
                    <button
                      onClick={() => handleToggleSuspendMember(m)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 border ${
                        m.isRestricted
                          ? "border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50"
                          : "border-rose-300 dark:border-rose-800 text-rose-600 hover:bg-rose-50"
                      }`}
                    >
                      {m.isRestricted ? <UserCheck className="w-3.5 h-3.5" /> : <Ban className="w-3.5 h-3.5" />}
                      {m.isRestricted ? "Reinstate" : "Suspend"}
                    </button>
                  )}
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Moderation Audit Log */}
      {!loading && subTab === "logs" && (
        <div className="space-y-2">
          {modLogs.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500">
              No moderation actions logged yet.
            </div>
          ) : (
            modLogs.map((log) => (
              <div
                key={log.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-bold uppercase text-[10px] mr-2">
                    {log.action.replace("_", " ")}
                  </span>
                  <span className="font-semibold text-slate-900 dark:text-white">{log.targetUserName || log.targetUserId}</span>
                  <span className="text-slate-500"> — {log.reason}</span>
                </div>
                <div className="text-[10px] text-slate-400">
                  By {log.moderatorName} · {new Date(log.createdAt).toLocaleString()}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Reports Queue */}
      {!loading && subTab === "reports" && (
        <div className="space-y-3">
          {reports.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500">
              No content reports submitted yet.
            </div>
          ) : (
            reports.map((r) => (
              <div
                key={r.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 text-[11px] font-bold flex-wrap">
                    <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 uppercase">
                      {r.targetType.replace("_", " ")}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 uppercase">
                      {r.reason}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded uppercase ${
                        r.status === "open"
                          ? "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300"
                          : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                      }`}
                    >
                      {r.status}
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{r.targetPreview}</p>
                  <p className="text-xs text-slate-500">
                    Reported by {r.reporterName} · {new Date(r.createdAt).toLocaleString()}
                    {r.details ? ` — "${r.details}"` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {r.status === "open" && (
                    <>
                      <button
                        onClick={() => handleResolveReport(r, "action_taken")}
                        className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold"
                      >
                        Hide / Remove
                      </button>
                      <button
                        onClick={() => handleResolveReport(r, "dismissed")}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                      >
                        Dismiss
                      </button>
                    </>
                  )}
                  {isAdmin && (
                    <button
                      onClick={async () => {
                        try {
                          await deleteContentReport(r.id);
                          setReports((prev) => prev.filter((x) => x.id !== r.id));
                          setFeedback({ type: "ok", msg: "Report deleted." });
                        } catch (err: any) {
                          setFeedback({ type: "err", msg: err?.message || "Could not delete report." });
                        }
                      }}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-rose-600"
                      title="Delete report"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Discussions Moderation */}
      {!loading && subTab === "discussions" && (
        <div className="space-y-2.5">
          {discussions.map((d) => (
            <div
              key={d.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-[11px] font-bold">
                  <span className="text-indigo-600 dark:text-indigo-400">{d.courseCode}</span>
                  <span className={d.status === "hidden" ? "text-amber-600" : "text-emerald-600"}>{d.status}</span>
                </div>
                <div className="text-sm font-bold text-slate-900 dark:text-white truncate">{d.title}</div>
                <div className="text-xs text-slate-500">By {d.authorName} · {d.replyCount} replies</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={async () => {
                    try {
                      const next = d.status === "hidden" ? "active" : "hidden";
                      await updateDiscussion(d.id, { status: next });
                      setDiscussions((prev) => prev.map((x) => (x.id === d.id ? { ...x, status: next } : x)));
                      setFeedback({ type: "ok", msg: `Discussion marked ${next}.` });
                    } catch (err: any) {
                      setFeedback({ type: "err", msg: err?.message || "Could not update discussion status." });
                    }
                  }}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-amber-600"
                  title="Toggle visibility"
                >
                  {d.status === "hidden" ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                </button>
                <button
                  onClick={async () => {
                    try {
                      await deleteDiscussion(d.id);
                      setDiscussions((prev) => prev.filter((x) => x.id !== d.id));
                      setFeedback({ type: "ok", msg: "Discussion deleted." });
                    } catch (err: any) {
                      setFeedback({ type: "err", msg: err?.message || "Could not delete discussion." });
                    }
                  }}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-rose-600"
                  title="Delete discussion"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Shared Resources Moderation */}
      {!loading && subTab === "resources" && (
        <div className="space-y-2.5">
          {resources.map((r) => (
            <div
              key={r.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-900 dark:text-white truncate">{r.title}</div>
                <div className="text-xs text-slate-500">
                  {r.courseCode} · By {r.ownerName} · {r.visibility} · {r.status}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={async () => {
                    try {
                      const next = r.status === "hidden" ? "active" : "hidden";
                      await updateSharedResource(r.id, { status: next });
                      setResources((prev) => prev.map((x) => (x.id === r.id ? { ...x, status: next } : x)));
                      setFeedback({ type: "ok", msg: `Resource marked ${next}.` });
                    } catch (err: any) {
                      setFeedback({ type: "err", msg: err?.message || "Could not update resource status." });
                    }
                  }}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-amber-600"
                >
                  {r.status === "hidden" ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                </button>
                <button
                  onClick={async () => {
                    try {
                      if (r.storedFileName) {
                        const tok = await firebaseUser?.getIdToken().catch(() => null);
                        await fetch(`/api/shared-resources/files/${encodeURIComponent(r.storedFileName)}`, {
                          method: "DELETE",
                          headers: tok ? { Authorization: `Bearer ${tok}` } : {},
                        }).catch(() => {});
                      }
                      await deleteSharedResource(r.id);
                      setResources((prev) => prev.filter((x) => x.id !== r.id));
                      setFeedback({ type: "ok", msg: "Shared resource deleted." });
                    } catch (err: any) {
                      setFeedback({ type: "err", msg: err?.message || "Could not delete resource." });
                    }
                  }}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-rose-600"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Study Groups Moderation */}
      {!loading && subTab === "groups" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-2.5">
            {groups.map((g) => (
              <div
                key={g.id}
                onClick={() => setSelectedGroupId(g.id)}
                className={`rounded-xl border p-4 cursor-pointer flex items-center justify-between gap-2 ${
                  selectedGroupId === g.id
                    ? "border-teal-500 bg-teal-50/60 dark:bg-teal-950/30"
                    : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                }`}
              >
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 dark:text-white truncate">{g.name}</div>
                  <div className="text-xs text-slate-500 truncate">{g.subject} · {g.description}</div>
                </div>
                <button
                  onClick={async (e) => {
                    e.stopPropagation();
                    try {
                      await deleteStudyGroupAdmin(g.id);
                      setGroups((prev) => prev.filter((x) => x.id !== g.id));
                      if (selectedGroupId === g.id) setSelectedGroupId(null);
                      setFeedback({ type: "ok", msg: "Study group deleted." });
                    } catch (err: any) {
                      setFeedback({ type: "err", msg: err?.message || "Could not delete study group." });
                    }
                  }}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-rose-600 shrink-0"
                  title="Delete group"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Group Messages {selectedGroupId ? `(${groupMsgs.length})` : ""}
            </div>
            {!selectedGroupId ? (
              <p className="text-xs text-slate-500">Select a group to inspect or moderate messages.</p>
            ) : groupMsgs.length === 0 ? (
              <p className="text-xs text-slate-500">No messages in this group.</p>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {groupMsgs.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-lg border p-2.5 flex items-start justify-between gap-2 text-xs ${
                      m.flagged
                        ? "border-amber-300 bg-amber-50 dark:bg-amber-950/30"
                        : "border-slate-200 dark:border-slate-800"
                    }`}
                  >
                    <div>
                      <span className="font-bold">{m.authorName}:</span> {m.text}
                    </div>
                    <button
                      onClick={async () => {
                        try {
                          await deleteGroupMessage(selectedGroupId, m.id);
                          setGroupMsgs((prev) => prev.filter((x) => x.id !== m.id));
                          setFeedback({ type: "ok", msg: "Message deleted." });
                        } catch (err: any) {
                          setFeedback({ type: "err", msg: err?.message || "Could not delete message." });
                        }
                      }}
                      className="text-rose-500 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Announcements */}
      {!loading && subTab === "announcements" && (
        <div className="space-y-4">
          <form
            onSubmit={handleCreateAnnouncement}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
          >
            <div className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Plus className="w-4 h-4 text-teal-600" /> Publish Announcement
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input
                type="text"
                required
                value={annTitle}
                onChange={(e) => setAnnTitle(e.target.value)}
                placeholder="Announcement title"
                className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              />
              <select
                value={annPriority}
                onChange={(e) => setAnnPriority(e.target.value as Announcement["priority"])}
                className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              >
                <option value="normal">Normal Priority</option>
                <option value="important">Important</option>
                <option value="urgent">Urgent</option>
              </select>
              <select
                value={annScope}
                onChange={(e) => setAnnScope(e.target.value as Announcement["targetScope"])}
                className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              >
                <option value="all">All Students</option>
                <option value="course">Specific Course</option>
              </select>
            </div>
            {annScope === "course" && (
              <select
                value={annCourse}
                onChange={(e) => setAnnCourse(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              >
                <option value="">Select course...</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.code}>
                    {c.code} — {c.title}
                  </option>
                ))}
              </select>
            )}
            <textarea
              required
              rows={2}
              value={annMsg}
              onChange={(e) => setAnnMsg(e.target.value)}
              placeholder="Write announcement message..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
            />
            <div className="flex gap-2">
              <button type="submit" className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold">
                {editingAnnId ? "Save Announcement" : "Publish"}
              </button>
              {editingAnnId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingAnnId(null);
                    setAnnTitle("");
                    setAnnMsg("");
                  }}
                  className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-700 text-xs font-bold"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          <div className="space-y-2.5">
            {announcements.map((a) => (
              <div
                key={a.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-center justify-between gap-3"
              >
                <div>
                  <div className="flex items-center gap-2 text-[10px] font-bold uppercase mb-1">
                    <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300">
                      {a.priority}
                    </span>
                    <span className="text-slate-500">{a.targetScope === "course" ? a.courseCode : "All"}</span>
                  </div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white">{a.title}</div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">{a.message}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => {
                      setEditingAnnId(a.id);
                      setAnnTitle(a.title);
                      setAnnMsg(a.message);
                      setAnnPriority(a.priority);
                      setAnnScope(a.targetScope);
                      setAnnCourse(a.courseCode || "");
                    }}
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-teal-600"
                    title="Edit announcement"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    onClick={async () => {
                      try {
                        await deleteAnnouncement(a.id);
                        const next = announcements.filter((x) => x.id !== a.id);
                        setAnnouncements(next);
                        onAnnouncementsUpdated?.(next.filter((x) => x.isActive));
                        if (firebaseUser) {
                          logAdminAction(firebaseUser.uid, firebaseUser.email || undefined, "delete_announcement", a.id, a.title, "deleted");
                        }
                        setFeedback({ type: "ok", msg: "Announcement deleted." });
                      } catch (err: any) {
                        setFeedback({ type: "err", msg: err?.message || "Could not delete announcement." });
                      }
                    }}
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-rose-600"
                    title="Delete announcement"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Platform Policies & Retention (Admin Only) */}
      {!loading && subTab === "policies" && isAdmin && (
        <form
          onSubmit={handleSavePolicies}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 max-w-2xl"
        >
          <h3 className="text-base font-bold text-slate-900 dark:text-white">Platform Policies &amp; Temporary Upload Retention</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <label className="space-y-1">
              <span className="font-semibold">Personal Upload Retention (Days)</span>
              <input
                type="number"
                min={1}
                max={90}
                value={policy.studentUploadRetentionDays}
                onChange={(e) => setPolicy({ ...policy, studentUploadRetentionDays: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold">Max Personal Upload (MB)</span>
              <input
                type="number"
                min={1}
                max={50}
                value={policy.maxStudentUploadMb}
                onChange={(e) => setPolicy({ ...policy, maxStudentUploadMb: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold">Max Library Upload (MB)</span>
              <input
                type="number"
                min={1}
                max={100}
                value={policy.maxLibraryUploadMb}
                onChange={(e) => setPolicy({ ...policy, maxLibraryUploadMb: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </label>
          </div>
          <div className="space-y-2 text-sm">
            {[
              { key: "allowStudentCommunityPosting", label: "Allow students to create community discussions" },
              { key: "allowPrivateMessaging", label: "Allow private academic messaging between students" },
              { key: "allowSharedResources", label: "Allow student-shared resource uploads" },
            ].map((item) => (
              <label key={item.key} className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean((policy as any)[item.key])}
                  onChange={(e) => setPolicy({ ...policy, [item.key]: e.target.checked })}
                  className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                />
                <span>{item.label}</span>
              </label>
            ))}
          </div>
          <button type="submit" className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold">
            Save Platform Policies
          </button>
        </form>
      )}
    </div>
  );
};
