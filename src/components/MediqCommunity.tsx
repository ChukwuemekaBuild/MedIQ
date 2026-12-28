import React, { useEffect, useMemo, useRef, useState } from "react";
import { WhatsAppChannelButton } from "./WhatsAppChannelButton";
import {
  AlertCircle,
  Bookmark,
  CheckCircle2,
  Download,
  Edit3,
  Flag,
  FolderOpen,
  GraduationCap,
  HandHelping,
  Heart,
  Loader2,
  Lock,
  Mail,
  MessageSquare,
  Plus,
  Search,
  Send,
  ShieldAlert,
  Trash2,
  Upload,
  User,
  Users,
  X,
  Ban,
  EyeOff,
  Calendar,
  LayoutDashboard,
  Video,
  ArrowRight,
} from "lucide-react";
import { useFirebase } from "../contexts/FirebaseContext";
import {
  createNotification,
  createOrGetDmThread,
  deleteDiscussion,
  deleteDiscussionReply,
  deleteSharedResource,
  fetchCommunityMemberships,
  fetchDiscussionReplies,
  fetchDiscussions,
  fetchDmMessages,
  fetchDmThreads,
  fetchMySharedResources,
  fetchPublicProfiles,
  fetchSharedResources,
  getEffectiveSessionStatus,
  joinCommunity,
  leaveCommunity,
  makeDocId,
  saveDiscussion,
  saveDiscussionReply,
  saveSharedResource,
  sendDmMessage,
  submitContentReport,
  subscribeCommunitySessions,
  subscribeDmThreads,
  subscribeStudyGroups,
  updateDiscussion,
  updateDiscussionReply,
  updateSharedResource,
} from "../services/firestoreService";
import {
  AcademicCourse,
  CommunityDiscussion,
  CommunityMembership,
  CommunitySession,
  ContentReport,
  DirectMessage,
  DirectMessageThread,
  DiscussionReply,
  PlatformConfig,
  SharedResource,
  StudyGroup,
} from "../types";
import { StudyGroups } from "./StudyGroups";
import { CommunitySessions } from "./community/CommunitySessions";
import { PrivateChatPanel } from "./community/PrivateChatPanel";
import { PeerTutoringPanel } from "./PeerTutoringPanel";

interface MediqCommunityProps {
  courses: AcademicCourse[];
  platformConfig: PlatformConfig;
  onOpenAuth: () => void;
}

type CommunityTab = "overview" | "sessions" | "discussions" | "courses" | "resources" | "groups" | "tutoring" | "messages";

interface PublicProfileView {
  id: string;
  fullName: string;
  userType?: string;
  institution?: string;
  faculty?: string;
  department?: string;
  levelOrYear?: string;
  bio?: string;
  coursesOfInterest?: string[];
  helpfulAnswersCount?: number;
  showBio?: boolean;
  showCourses?: boolean;
  showStats?: boolean;
}

export const MediqCommunity: React.FC<MediqCommunityProps> = ({
  courses,
  platformConfig,
  onOpenAuth,
}) => {
  const { firebaseUser, profile, isAdmin, isModerator, updateUserProfileInDb } = useFirebase();
  const [activeTab, setActiveTab] = useState<CommunityTab>("overview");
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [globalSearch, setGlobalSearch] = useState("");
  const [liveSessions, setLiveSessions] = useState<CommunitySession[]>([]);
  const [liveGroups, setLiveGroups] = useState<StudyGroup[]>([]);
  const [unreadDmCount, setUnreadDmCount] = useState(0);
  const [chatPeer, setChatPeer] = useState<{ id: string; fullName: string } | null>(null);
  const [openGroupId, setOpenGroupId] = useState<string | null>(null);

  // Shared states
  const [memberships, setMemberships] = useState<CommunityMembership[]>([]);
  const [publicProfiles, setPublicProfiles] = useState<PublicProfileView[]>([]);
  const [viewedProfile, setViewedProfile] = useState<PublicProfileView | null>(null);

  // Discussions
  const [discussions, setDiscussions] = useState<CommunityDiscussion[]>([]);
  const [courseFilter, setCourseFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [loadingDiscussions, setLoadingDiscussions] = useState(false);
  const [showNewDiscussion, setShowNewDiscussion] = useState(false);
  const [discCourse, setDiscCourse] = useState("");
  const [discTopic, setDiscTopic] = useState("");
  const [discTitle, setDiscTitle] = useState("");
  const [discBody, setDiscBody] = useState("");
  const [postingDisc, setPostingDisc] = useState(false);

  // Selected discussion & replies
  const [selectedDisc, setSelectedDisc] = useState<CommunityDiscussion | null>(null);
  const [replies, setReplies] = useState<DiscussionReply[]>([]);
  const [loadingReplies, setLoadingReplies] = useState(false);
  const [replyBody, setReplyBody] = useState("");
  const [replyParentId, setReplyParentId] = useState<string | null>(null);
  const [postingReply, setPostingReply] = useState(false);

  // Edit / Confirm delete state for Discussions, Replies, and Shared Resources
  const [editingDiscId, setEditingDiscId] = useState<string | null>(null);
  const [editDiscTitle, setEditDiscTitle] = useState("");
  const [editDiscBody, setEditDiscBody] = useState("");
  const [confirmDeleteDiscId, setConfirmDeleteDiscId] = useState<string | null>(null);

  const [editingReplyId, setEditingReplyId] = useState<string | null>(null);
  const [editReplyBody, setEditReplyBody] = useState("");
  const [confirmDeleteReplyId, setConfirmDeleteReplyId] = useState<string | null>(null);

  const [editingResId, setEditingResId] = useState<string | null>(null);
  const [editResTitle, setEditResTitle] = useState("");
  const [editResDesc, setEditResDesc] = useState("");
  const [editResTopic, setEditResTopic] = useState("");
  const [confirmDeleteResId, setConfirmDeleteResId] = useState<string | null>(null);

  // Shared Resources
  const [sharedResources, setSharedResources] = useState<SharedResource[]>([]);
  const [myResources, setMyResources] = useState<SharedResource[]>([]);
  const [resFilterCourse, setResFilterCourse] = useState("ALL");
  const [showUploadRes, setShowUploadRes] = useState(false);
  const [resTitle, setResTitle] = useState("");
  const [resDesc, setResDesc] = useState("");
  const [resCourse, setResCourse] = useState("");
  const [resTopic, setResTopic] = useState("");
  const [resVisibility, setResVisibility] = useState<"shared" | "private">("shared");
  const [resFile, setResFile] = useState<File | null>(null);
  const [uploadingRes, setUploadingRes] = useState(false);
  const resFileRef = useRef<HTMLInputElement | null>(null);

  // Direct Messages
  const [dmThreads, setDmThreads] = useState<DirectMessageThread[]>([]);
  const [activeThread, setActiveThread] = useState<DirectMessageThread | null>(null);
  const [dmMessages, setDmMessages] = useState<DirectMessage[]>([]);
  const [dmText, setDmText] = useState("");
  const [dmResourceUrl, setDmResourceUrl] = useState("");
  const [sendingDm, setSendingDm] = useState(false);
  const [peerSearch, setPeerSearch] = useState("");

  // Report modal
  const [reportTarget, setReportTarget] = useState<{
    type: ContentReport["targetType"];
    id: string;
    parentId?: string;
    preview: string;
  } | null>(null);
  const [reportReason, setReportReason] = useState<ContentReport["reason"]>("inappropriate");
  const [reportDetails, setReportDetails] = useState("");
  const [submittingReport, setSubmittingReport] = useState(false);

  const isRestricted = Boolean(profile?.isRestricted);
  const blockedIds = useMemo(() => new Set(profile?.blockedUserIds || []), [profile?.blockedUserIds]);

  const canModerate = isAdmin || isModerator;

  const loadDiscussions = async (code = courseFilter) => {
    setLoadingDiscussions(true);
    try {
      const list = await fetchDiscussions(code, canModerate);
      setDiscussions(list);
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to load discussions.");
    } finally {
      setLoadingDiscussions(false);
    }
  };

  useEffect(() => {
    if (!firebaseUser) return;
    loadDiscussions(courseFilter);
    fetchCommunityMemberships(firebaseUser.uid).then(setMemberships);
    fetchPublicProfiles().then(setPublicProfiles);
    fetchSharedResources(canModerate).then(setSharedResources);
    fetchMySharedResources(firebaseUser.uid).then(setMyResources);
    const unsubSess = subscribeCommunitySessions(setLiveSessions);
    const unsubGrps = subscribeStudyGroups(setLiveGroups);
    const unsubDms = subscribeDmThreads(firebaseUser.uid, (list) => {
      setDmThreads(list);
      const total = list.reduce(
        (acc, t) => acc + Math.max(0, Number(t.unreadCounts?.[firebaseUser.uid] || 0)),
        0
      );
      setUnreadDmCount(total);
    });
    return () => {
      unsubSess();
      unsubGrps();
      unsubDms();
    };
  }, [firebaseUser, canModerate]);

  useEffect(() => {
    if (!firebaseUser) return;
    loadDiscussions(courseFilter);
  }, [courseFilter]);

  useEffect(() => {
    if (!selectedDisc) {
      setReplies([]);
      return;
    }
    setLoadingReplies(true);
    fetchDiscussionReplies(selectedDisc.id)
      .then((list) => setReplies(canModerate ? list : list.filter((r) => r.status === "active")))
      .catch((err) => setErrorMsg(err?.message || "Failed to load replies."))
      .finally(() => setLoadingReplies(false));
  }, [selectedDisc, canModerate]);

  useEffect(() => {
    if (!activeThread) {
      setDmMessages([]);
      return;
    }
    fetchDmMessages(activeThread.id)
      .then(setDmMessages)
      .catch((err) => setErrorMsg(err?.message || "Failed to load messages."));
  }, [activeThread]);

  const filteredDiscussions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return discussions.filter((d) => {
      if (blockedIds.has(d.authorId) && !canModerate) return false;
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        d.body.toLowerCase().includes(q) ||
        d.topic.toLowerCase().includes(q) ||
        d.courseCode.toLowerCase().includes(q)
      );
    });
  }, [discussions, searchQuery, blockedIds, canModerate]);

  const joinedCourseCodes = useMemo(
    () => new Set(memberships.map((m) => m.courseCode.toUpperCase())),
    [memberships]
  );

  const combinedResources = useMemo(() => {
    const byId = new Map<string, SharedResource>();
    sharedResources.forEach((r) => byId.set(r.id, r));
    myResources.forEach((r) => byId.set(r.id, r));
    return Array.from(byId.values())
      .filter((r) => resFilterCourse === "ALL" || r.courseCode === resFilterCourse)
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  }, [sharedResources, myResources, resFilterCourse]);

  const handleToggleMembership = async (course: AcademicCourse) => {
    if (!firebaseUser) return onOpenAuth();
    const existing = memberships.find((m) => m.courseCode.toUpperCase() === course.code.toUpperCase());
    try {
      if (existing) {
        await leaveCommunity(existing.id);
        setMemberships((prev) => prev.filter((m) => m.id !== existing.id));
        setSuccessMsg(`Left ${course.code} Community.`);
      } else {
        const membership: CommunityMembership = {
          id: `${firebaseUser.uid}_${course.id}`,
          userId: firebaseUser.uid,
          courseId: course.id,
          courseCode: course.code.toUpperCase(),
          courseTitle: course.title,
          joinedAt: new Date().toISOString(),
        };
        await joinCommunity(membership);
        setMemberships((prev) => [...prev, membership]);
        setSuccessMsg(`Joined ${course.code} Community.`);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not update community membership.");
    }
  };

  const handleCreateDiscussion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return onOpenAuth();
    if (isRestricted) {
      setErrorMsg("Your account is currently restricted from posting in the community.");
      return;
    }
    if (!platformConfig.allowStudentCommunityPosting && !canModerate) {
      setErrorMsg("Community posting is temporarily paused by an administrator.");
      return;
    }
    if (!discTitle.trim() || !discBody.trim()) return;
    setPostingDisc(true);
    setErrorMsg("");
    try {
      const courseObj = courses.find((c) => c.code === discCourse);
      const disc: CommunityDiscussion = {
        id: makeDocId("disc"),
        courseId: courseObj?.id,
        courseCode: (discCourse || "GENERAL").toUpperCase(),
        courseTitle: courseObj?.title || "General Academic",
        topic: discTopic.trim() || "General",
        title: discTitle.trim(),
        body: discBody.trim(),
        authorId: firebaseUser.uid,
        authorName: profile?.fullName || firebaseUser.displayName || "Student",
        authorRole: isAdmin ? "admin" : isModerator ? "moderator" : "student",
        likes: 0,
        likedBy: [],
        bookmarkedBy: [],
        replyCount: 0,
        status: "active",
        createdAt: new Date().toISOString(),
      };
      await saveDiscussion(disc);
      setDiscussions((prev) => [disc, ...prev]);
      setSelectedDisc(disc);
      setDiscTitle("");
      setDiscBody("");
      setDiscTopic("");
      setShowNewDiscussion(false);
      setSuccessMsg("Discussion published.");
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to post discussion.");
    } finally {
      setPostingDisc(false);
    }
  };

  const handleToggleLikeDiscussion = async (disc: CommunityDiscussion) => {
    if (!firebaseUser) return onOpenAuth();
    const likedBy = new Set(disc.likedBy || []);
    const wasLiked = likedBy.has(firebaseUser.uid);
    if (wasLiked) likedBy.delete(firebaseUser.uid);
    else likedBy.add(firebaseUser.uid);
    const updated = { ...disc, likedBy: Array.from(likedBy), likes: likedBy.size };
    await updateDiscussion(disc.id, { likedBy: updated.likedBy, likes: updated.likes });
    setDiscussions((prev) => prev.map((d) => (d.id === disc.id ? updated : d)));
    if (selectedDisc?.id === disc.id) setSelectedDisc(updated);
    if (!wasLiked && disc.authorId !== firebaseUser.uid) {
      createNotification({
        id: makeDocId("ntf"),
        userId: disc.authorId,
        title: "New upvote on your post",
        message: `${profile?.fullName || "A student"} upvoted "${disc.title}".`,
        type: "reaction",
        read: false,
        linkTab: "community",
        createdAt: new Date().toISOString(),
      });
    }
  };

  const handleToggleBookmarkDiscussion = async (disc: CommunityDiscussion) => {
    if (!firebaseUser) return onOpenAuth();
    const bm = new Set(disc.bookmarkedBy || []);
    if (bm.has(firebaseUser.uid)) bm.delete(firebaseUser.uid);
    else bm.add(firebaseUser.uid);
    const updated = { ...disc, bookmarkedBy: Array.from(bm) };
    await updateDiscussion(disc.id, { bookmarkedBy: updated.bookmarkedBy });
    setDiscussions((prev) => prev.map((d) => (d.id === disc.id ? updated : d)));
    if (selectedDisc?.id === disc.id) setSelectedDisc(updated);
  };

  const handlePostReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !selectedDisc || !replyBody.trim()) return;
    if (isRestricted) {
      setErrorMsg("Your account is restricted from replying.");
      return;
    }
    setPostingReply(true);
    setErrorMsg("");
    try {
      const reply: DiscussionReply = {
        id: makeDocId("rep"),
        discussionId: selectedDisc.id,
        parentReplyId: replyParentId || undefined,
        body: replyBody.trim(),
        authorId: firebaseUser.uid,
        authorName: profile?.fullName || firebaseUser.displayName || "Student",
        authorRole: isAdmin ? "admin" : isModerator ? "moderator" : "student",
        likes: 0,
        likedBy: [],
        isAccepted: false,
        status: "active",
        createdAt: new Date().toISOString(),
      };
      await saveDiscussionReply(selectedDisc.id, reply);
      const nextCount = (selectedDisc.replyCount || 0) + 1;
      await updateDiscussion(selectedDisc.id, { replyCount: nextCount });
      setReplies((prev) => [...prev, reply]);
      setSelectedDisc({ ...selectedDisc, replyCount: nextCount });
      setDiscussions((prev) =>
        prev.map((d) => (d.id === selectedDisc.id ? { ...d, replyCount: nextCount } : d))
      );
      setReplyBody("");
      setReplyParentId(null);

      if (selectedDisc.authorId !== firebaseUser.uid) {
        createNotification({
          id: makeDocId("ntf"),
          userId: selectedDisc.authorId,
          title: "New reply in MedIQ Community",
          message: `${reply.authorName} replied to "${selectedDisc.title}".`,
          type: "reply",
          read: false,
          linkTab: "community",
          createdAt: new Date().toISOString(),
        });
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to post reply.");
    } finally {
      setPostingReply(false);
    }
  };

  const handleMarkAccepted = async (reply: DiscussionReply) => {
    if (!selectedDisc || !firebaseUser) return;
    if (selectedDisc.authorId !== firebaseUser.uid && !canModerate) return;
    try {
      const nextAccepted = !reply.isAccepted;
      await updateDiscussionReply(selectedDisc.id, reply.id, { isAccepted: nextAccepted });
      await updateDiscussion(selectedDisc.id, { acceptedReplyId: nextAccepted ? reply.id : "" });
      setReplies((prev) =>
        prev.map((r) => (r.id === reply.id ? { ...r, isAccepted: nextAccepted } : r))
      );
      setSelectedDisc({ ...selectedDisc, acceptedReplyId: nextAccepted ? reply.id : "" });
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not update accepted answer.");
    }
  };

  const handleDeleteDiscussion = async (disc: CommunityDiscussion) => {
    try {
      await deleteDiscussion(disc.id);
      setDiscussions((prev) => prev.filter((d) => d.id !== disc.id));
      if (selectedDisc?.id === disc.id) setSelectedDisc(null);
      setSuccessMsg("Discussion deleted.");
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not delete discussion.");
    }
  };

  const handleToggleHideDiscussion = async (disc: CommunityDiscussion) => {
    const nextStatus = disc.status === "hidden" ? "active" : "hidden";
    try {
      await updateDiscussion(disc.id, { status: nextStatus });
      setDiscussions((prev) => prev.map((d) => (d.id === disc.id ? { ...d, status: nextStatus } : d)));
      if (selectedDisc?.id === disc.id) setSelectedDisc({ ...disc, status: nextStatus });
      setSuccessMsg(`Discussion marked ${nextStatus}.`);
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not update discussion status.");
    }
  };

  const handleDeleteReply = async (replyId: string) => {
    if (!selectedDisc) return;
    try {
      await deleteDiscussionReply(selectedDisc.id, replyId);
      setReplies((prev) => prev.filter((r) => r.id !== replyId));
      const nextCount = Math.max(0, (selectedDisc.replyCount || 1) - 1);
      await updateDiscussion(selectedDisc.id, { replyCount: nextCount });
      setSelectedDisc({ ...selectedDisc, replyCount: nextCount });
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not remove reply.");
    }
  };

  const handleUploadSharedResource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return onOpenAuth();
    if (isRestricted) {
      setErrorMsg("Your account is restricted from sharing resources.");
      return;
    }
    if (!platformConfig.allowSharedResources && !canModerate) {
      setErrorMsg("Student resource sharing is currently disabled by an administrator.");
      return;
    }
    if (!resFile || !resTitle.trim()) {
      setErrorMsg("Please provide a title and select a file.");
      return;
    }
    setUploadingRes(true);
    setErrorMsg("");
    try {
      const form = new FormData();
      form.append("file", resFile);
      const resp = await fetch("/api/shared-resources/upload", { method: "POST", body: form });
      const json = await resp.json();
      if (!resp.ok || !json.success) throw new Error(json.error || "Upload failed.");

      const f = json.file;
      const ext = (f.originalName.split(".").pop() || "file").toLowerCase();
      const rec: SharedResource = {
        id: makeDocId("shr"),
        title: resTitle.trim(),
        description: resDesc.trim(),
        courseId: courses.find((c) => c.code === resCourse)?.id,
        courseCode: (resCourse || "GENERAL").toUpperCase(),
        topic: resTopic.trim() || "General",
        fileName: f.originalName,
        storedFileName: f.storedFileName,
        fileUrl: f.fileUrl,
        fileType: ext,
        fileSizeBytes: f.size,
        visibility: resVisibility,
        ownerId: firebaseUser.uid,
        ownerName: profile?.fullName || firebaseUser.displayName || "Student",
        status: "active",
        verificationLabel: "student_shared",
        createdAt: new Date().toISOString(),
      };
      await saveSharedResource(rec);
      setMyResources((prev) => [rec, ...prev]);
      if (rec.visibility === "shared") setSharedResources((prev) => [rec, ...prev]);
      setResTitle("");
      setResDesc("");
      setResTopic("");
      setResFile(null);
      if (resFileRef.current) resFileRef.current.value = "";
      setShowUploadRes(false);
      setSuccessMsg(
        rec.visibility === "shared"
          ? "Resource shared with the student community."
          : "Resource saved privately under your shared items."
      );
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to share resource.");
    } finally {
      setUploadingRes(false);
    }
  };

  const handleDeleteSharedResource = async (resItem: SharedResource) => {
    try {
      if (resItem.storedFileName) {
        const tok = await firebaseUser?.getIdToken().catch(() => null);
        await fetch(`/api/shared-resources/files/${encodeURIComponent(resItem.storedFileName)}`, {
          method: "DELETE",
          headers: tok ? { Authorization: `Bearer ${tok}` } : {},
        }).catch(() => {});
      }
      await deleteSharedResource(resItem.id);
      setSharedResources((prev) => prev.filter((r) => r.id !== resItem.id));
      setMyResources((prev) => prev.filter((r) => r.id !== resItem.id));
      setSuccessMsg("Shared resource removed.");
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not remove resource.");
    }
  };

  const handleStartDm = async (peer: PublicProfileView) => {
    if (!firebaseUser) return onOpenAuth();
    if (!platformConfig.allowPrivateMessaging && !canModerate) {
      setErrorMsg("Private messaging is currently disabled by an administrator.");
      return;
    }
    if (blockedIds.has(peer.id)) {
      setErrorMsg("You have blocked this user. Unblock them to send a message.");
      return;
    }
    setChatPeer({ id: peer.id, fullName: peer.fullName || "Student" });
    setActiveTab("messages");
  };

  const handleSendDm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !activeThread || !dmText.trim()) return;
    if (isRestricted) {
      setErrorMsg("Your account is restricted from sending messages.");
      return;
    }
    const peerId = activeThread.participants.find((id) => id !== firebaseUser.uid);
    if (peerId && blockedIds.has(peerId)) {
      setErrorMsg("Unblock this user before sending messages.");
      return;
    }
    setSendingDm(true);
    try {
      const msg: DirectMessage = {
        id: makeDocId("msg"),
        threadId: activeThread.id,
        senderId: firebaseUser.uid,
        senderName: profile?.fullName || firebaseUser.displayName || "Student",
        text: dmText.trim(),
        resourceUrl: dmResourceUrl.trim() || undefined,
        createdAt: new Date().toISOString(),
      };
      await sendDmMessage(activeThread.id, msg);
      setDmMessages((prev) => [...prev, msg]);
      setDmThreads((prev) =>
        prev.map((t) =>
          t.id === activeThread.id
            ? { ...t, lastMessage: msg.text.slice(0, 140), lastMessageAt: msg.createdAt }
            : t
        )
      );
      setDmText("");
      setDmResourceUrl("");
      if (peerId) {
        createNotification({
          id: makeDocId("ntf"),
          userId: peerId,
          title: `New message from ${msg.senderName}`,
          message: msg.text.slice(0, 100),
          type: "comment",
          read: false,
          linkTab: "community",
          createdAt: new Date().toISOString(),
        });
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to send message.");
    } finally {
      setSendingDm(false);
    }
  };

  const handleToggleBlockUser = async (targetUserId: string) => {
    if (!firebaseUser || !profile) return;
    const next = new Set(profile.blockedUserIds || []);
    const willBlock = !next.has(targetUserId);
    if (willBlock) next.add(targetUserId);
    else next.delete(targetUserId);
    await updateUserProfileInDb({ blockedUserIds: Array.from(next) });
    setSuccessMsg(willBlock ? "User blocked." : "User unblocked.");
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !reportTarget) return;
    setSubmittingReport(true);
    try {
      await submitContentReport({
        id: makeDocId("rpt"),
        targetType: reportTarget.type,
        targetId: reportTarget.id,
        parentId: reportTarget.parentId,
        targetPreview: reportTarget.preview.slice(0, 200),
        reason: reportReason,
        details: reportDetails.trim() || undefined,
        reporterId: firebaseUser.uid,
        reporterName: profile?.fullName || firebaseUser.displayName || "Student",
        status: "open",
        createdAt: new Date().toISOString(),
      });
      setReportTarget(null);
      setReportDetails("");
      setSuccessMsg("Report submitted to moderators for review.");
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to submit report.");
    } finally {
      setSubmittingReport(false);
    }
  };

  const openProfileById = (userId: string, fallbackName: string) => {
    const found = publicProfiles.find((p) => p.id === userId);
    setViewedProfile(
      found || {
        id: userId,
        fullName: fallbackName,
        showBio: false,
        showCourses: false,
        showStats: false,
      }
    );
  };

  if (!firebaseUser) {
    return (
      <div className="max-w-3xl mx-auto py-12 px-4">
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 sm:p-10 text-center space-y-5 shadow-sm">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 flex items-center justify-center">
            <Users className="w-7 h-7 text-indigo-600 dark:text-indigo-400" />
          </div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">MedIQ Academic Community</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-lg mx-auto">
            Sign in to join course communities, ask academic questions, collaborate in study groups, share educational resources, and message peers responsibly.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={onOpenAuth}
              className="px-6 py-3 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-sm font-bold shadow-md transition-colors"
            >
              Sign In to Enter Community
            </button>
            <WhatsAppChannelButton variant="hero" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-10">
      {/* Header */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            <GraduationCap className="w-4 h-4" />
            <span>Academic Collaboration Space</span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">MedIQ Community</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Discuss courses, share student notes, collaborate in study groups, and help fellow learners succeed.
          </p>
          <div className="pt-1">
            <WhatsAppChannelButton variant="button" label="Join Our WhatsApp Channel" />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            { id: "overview", label: "Overview", icon: LayoutDashboard },
            { id: "sessions", label: "Sessions", icon: Video },
            { id: "discussions", label: "Discussions", icon: MessageSquare },
            { id: "courses", label: `Courses (${courses.length})`, icon: GraduationCap },
            { id: "resources", label: "Shared Notes", icon: FolderOpen },
            { id: "groups", label: "Study Groups", icon: Users },
            { id: "tutoring", label: "Peer Help", icon: HandHelping },
            { id: "messages", label: "Messages", icon: Mail, badge: unreadDmCount },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as CommunityTab)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors ${
                  active
                    ? "bg-teal-600 text-white shadow-sm"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
                {typeof tab.badge === "number" && tab.badge > 0 && (
                  <span className="ml-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {isRestricted && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-sm text-amber-900 dark:text-amber-200 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          Your account is currently restricted from posting, replying, or uploading shared resources. You can still read community content.
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-800 dark:text-rose-200 flex items-center justify-between">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" /> {errorMsg}
          </span>
          <button onClick={() => setErrorMsg("")}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {successMsg && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200 flex items-center justify-between">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" /> {successMsg}
          </span>
          <button onClick={() => setSuccessMsg("")}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* TAB 0: COMMUNITY OVERVIEW DASHBOARD */}
      {activeTab === "overview" && (() => {
        const upcomingSessionsList = liveSessions.filter((s) => {
          const st = getEffectiveSessionStatus(s);
          return st === "upcoming" || st === "live";
        });
        const interestSet = new Set([
          ...Array.from(joinedCourseCodes),
          ...(profile?.coursesOfInterest || []).map((c) => c.toUpperCase()),
        ]);
        const recommendedGroups = [...liveGroups]
          .filter((g) => g.status !== "closed")
          .sort((a, b) => {
            const aMatch = interestSet.has((a.courseCode || a.subject || "").toUpperCase()) ? 1 : 0;
            const bMatch = interestSet.has((b.courseCode || b.subject || "").toUpperCase()) ? 1 : 0;
            return bMatch - aMatch || (b.memberCount || 0) - (a.memberCount || 0);
          })
          .slice(0, 4);
        const q = globalSearch.trim().toLowerCase();
        const matchingStudents = q
          ? publicProfiles.filter((p) => `${p.fullName} ${p.department || ""}`.toLowerCase().includes(q)).slice(0, 5)
          : [];
        const matchingGroups = q
          ? liveGroups.filter((g) => `${g.name} ${g.courseCode || ""} ${g.topic || ""} ${g.description}`.toLowerCase().includes(q)).slice(0, 5)
          : [];
        const matchingSessions = q
          ? liveSessions.filter((s) => `${s.title} ${s.courseCode || ""} ${s.instructorName}`.toLowerCase().includes(q)).slice(0, 5)
          : [];
        const matchingDiscussions = q
          ? discussions.filter((d) => `${d.title} ${d.courseCode} ${d.topic}`.toLowerCase().includes(q)).slice(0, 5)
          : [];
        return (
          <div className="space-y-5">
            {/* Unified Search */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={globalSearch}
                  onChange={(e) => setGlobalSearch(e.target.value)}
                  placeholder="Search students, study groups, academic sessions, or discussions..."
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm"
                />
              </div>
              {q && (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs pt-1">
                  <div className="space-y-1">
                    <div className="font-bold text-slate-500 uppercase text-[10px]">Students ({matchingStudents.length})</div>
                    {matchingStudents.map((p) => (
                      <button
                        key={p.id}
                        onClick={() => openProfileById(p.id, p.fullName)}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/40 font-semibold truncate"
                      >
                        {p.fullName}
                      </button>
                    ))}
                  </div>
                  <div className="space-y-1">
                    <div className="font-bold text-slate-500 uppercase text-[10px]">Groups ({matchingGroups.length})</div>
                    {matchingGroups.map((g) => (
                      <button
                        key={g.id}
                        onClick={() => {
                          setOpenGroupId(g.id);
                          setActiveTab("groups");
                        }}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/40 font-semibold truncate"
                      >
                        {g.name}
                      </button>
                    ))}
                  </div>
                  <div className="space-y-1">
                    <div className="font-bold text-slate-500 uppercase text-[10px]">Sessions ({matchingSessions.length})</div>
                    {matchingSessions.map((s) => (
                      <button
                        key={s.id}
                        onClick={() => setActiveTab("sessions")}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/40 font-semibold truncate"
                      >
                        {s.title}
                      </button>
                    ))}
                  </div>
                  <div className="space-y-1">
                    <div className="font-bold text-slate-500 uppercase text-[10px]">Discussions ({matchingDiscussions.length})</div>
                    {matchingDiscussions.map((d) => (
                      <button
                        key={d.id}
                        onClick={() => {
                          setSelectedDisc(d);
                          setActiveTab("discussions");
                        }}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/40 font-semibold truncate"
                      >
                        {d.title}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* KPI Summary Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                { label: "Upcoming Sessions", value: upcomingSessionsList.length, icon: Video, tab: "sessions", color: "text-sky-600 bg-sky-50 dark:bg-sky-950/50" },
                { label: "Active Study Groups", value: liveGroups.filter((g) => g.status !== "closed").length, icon: Users, tab: "groups", color: "text-teal-600 bg-teal-50 dark:bg-teal-950/50" },
                { label: "Recent Discussions", value: discussions.length, icon: MessageSquare, tab: "discussions", color: "text-indigo-600 bg-indigo-50 dark:bg-indigo-950/50" },
                { label: "Unread Messages", value: unreadDmCount, icon: Mail, tab: "messages", color: "text-rose-600 bg-rose-50 dark:bg-rose-950/50" },
              ].map((stat) => {
                const Icon = stat.icon;
                return (
                  <button
                    key={stat.label}
                    onClick={() => setActiveTab(stat.tab as CommunityTab)}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-left hover:border-teal-400 transition-colors space-y-2"
                  >
                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${stat.color}`}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums">{stat.value}</div>
                    <div className="text-xs font-medium text-slate-500 flex items-center justify-between">
                      <span>{stat.label}</span>
                      <ArrowRight className="w-3 h-3" />
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Upcoming Sessions & Recommended Groups */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-teal-600" /> Upcoming Academic Sessions
                  </h3>
                  <button onClick={() => setActiveTab("sessions")} className="text-xs font-bold text-teal-600 hover:underline">
                    View all
                  </button>
                </div>
                {upcomingSessionsList.length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 text-center">No upcoming sessions scheduled yet.</p>
                ) : (
                  <div className="space-y-2">
                    {upcomingSessionsList.slice(0, 4).map((s) => (
                      <button
                        key={s.id}
                        onClick={() => setActiveTab("sessions")}
                        className="w-full text-left p-3 rounded-xl border border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{s.title}</div>
                          <div className="text-[11px] text-slate-500">
                            {s.courseCode} · {new Date(s.scheduledAt).toLocaleString()}
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded bg-sky-50 dark:bg-sky-950 text-sky-700 dark:text-sky-300 text-[10px] font-bold uppercase shrink-0">
                          {getEffectiveSessionStatus(s)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Users className="w-4 h-4 text-teal-600" /> Recommended Study Groups
                  </h3>
                  <button onClick={() => setActiveTab("groups")} className="text-xs font-bold text-teal-600 hover:underline">
                    Explore
                  </button>
                </div>
                {recommendedGroups.length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 text-center">No study groups yet. Create one to start collaborating!</p>
                ) : (
                  <div className="space-y-2">
                    {recommendedGroups.map((g) => (
                      <button
                        key={g.id}
                        onClick={() => {
                          setOpenGroupId(g.id);
                          setActiveTab("groups");
                        }}
                        className="w-full text-left p-3 rounded-xl border border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{g.name}</div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {g.courseCode || g.subject} · {g.description}
                          </div>
                        </div>
                        <span className="text-[11px] font-semibold text-slate-500 shrink-0">
                          {g.memberCount || 1} member{(g.memberCount || 1) === 1 ? "" : "s"}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Recent Discussions Preview */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-teal-600" /> Recent Academic Discussions
                </h3>
                <button onClick={() => setActiveTab("discussions")} className="text-xs font-bold text-teal-600 hover:underline">
                  View all
                </button>
              </div>
              {discussions.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">No discussions started yet.</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {discussions.slice(0, 4).map((d) => (
                    <button
                      key={d.id}
                      onClick={() => {
                        setSelectedDisc(d);
                        setActiveTab("discussions");
                      }}
                      className="text-left p-3 rounded-xl border border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 space-y-1"
                    >
                      <div className="flex items-center justify-between text-[10px] font-bold">
                        <span className="text-indigo-600 dark:text-indigo-400">{d.courseCode}</span>
                        <span className="text-slate-400">{d.replyCount} replies</span>
                      </div>
                      <div className="text-xs font-bold text-slate-900 dark:text-white line-clamp-1">{d.title}</div>
                      <div className="text-[11px] text-slate-500">By {d.authorName}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* TAB: ACADEMIC SESSIONS */}
      {activeTab === "sessions" && (
        <CommunitySessions courses={courses} onOpenAuth={onOpenAuth} />
      )}

      {/* TAB 1: DISCUSSIONS */}
      {activeTab === "discussions" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-3">
            <div className="flex flex-wrap gap-2">
              <div className="relative flex-1 min-w-[160px]">
                <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search discussions..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
              </div>
              <select
                value={courseFilter}
                onChange={(e) => setCourseFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
              >
                <option value="ALL">All Courses</option>
                <option value="GENERAL">General</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.code}>
                    {c.code}
                  </option>
                ))}
              </select>
              <button
                onClick={() => setShowNewDiscussion((v) => !v)}
                disabled={isRestricted}
                className="px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> New
              </button>
            </div>

            {showNewDiscussion && (
              <form
                onSubmit={handleCreateDiscussion}
                className="rounded-2xl border border-teal-200 dark:border-teal-800 bg-white dark:bg-slate-900 p-4 space-y-3"
              >
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={discCourse}
                    onChange={(e) => setDiscCourse(e.target.value)}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  >
                    <option value="">General</option>
                    {courses.map((c) => (
                      <option key={c.id} value={c.code}>
                        {c.code} — {c.title}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={discTopic}
                    onChange={(e) => setDiscTopic(e.target.value)}
                    placeholder="Topic (e.g. Week 3)"
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  />
                </div>
                <input
                  type="text"
                  required
                  value={discTitle}
                  onChange={(e) => setDiscTitle(e.target.value)}
                  placeholder="Discussion title or question"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
                />
                <textarea
                  required
                  rows={3}
                  value={discBody}
                  onChange={(e) => setDiscBody(e.target.value)}
                  placeholder="Share context, what you've tried, or your explanation..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowNewDiscussion(false)}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={postingDisc}
                    className="px-4 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-bold flex items-center gap-1.5"
                  >
                    {postingDisc && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Publish
                  </button>
                </div>
              </form>
            )}

            {loadingDiscussions ? (
              <div className="p-8 text-center">
                <Loader2 className="w-6 h-6 animate-spin mx-auto text-teal-600" />
              </div>
            ) : filteredDiscussions.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
                No discussions match your filter yet. Start the first academic conversation!
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[650px] overflow-y-auto pr-1">
                {filteredDiscussions.map((d) => {
                  const selected = selectedDisc?.id === d.id;
                  const liked = (d.likedBy || []).includes(firebaseUser.uid);
                  const bookmarked = (d.bookmarkedBy || []).includes(firebaseUser.uid);
                  return (
                    <div
                      key={d.id}
                      onClick={() => setSelectedDisc(d)}
                      className={`rounded-2xl border p-4 cursor-pointer transition-all ${
                        selected
                          ? "border-teal-500 bg-teal-50/70 dark:bg-teal-950/30"
                          : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300"
                      }`}
                    >
                      <div className="flex items-center gap-2 text-[11px] font-bold mb-1.5 flex-wrap">
                        <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
                          {d.courseCode}
                        </span>
                        <span className="text-slate-500">{d.topic}</span>
                        {d.acceptedReplyId && (
                          <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300">
                            Solved
                          </span>
                        )}
                        {d.status === "hidden" && (
                          <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300">
                            Hidden
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white line-clamp-2">{d.title}</h3>
                      <p className="text-xs text-slate-500 line-clamp-2 mt-1">{d.body}</p>
                      <div className="mt-3 flex items-center justify-between text-[11px] text-slate-500">
                        <span>{d.authorName}</span>
                        <div className="flex items-center gap-3">
                          <span className={`flex items-center gap-1 ${liked ? "text-rose-500 font-bold" : ""}`}>
                            <Heart className="w-3.5 h-3.5" /> {d.likes || 0}
                          </span>
                          <span className="flex items-center gap-1">
                            <MessageSquare className="w-3.5 h-3.5" /> {d.replyCount || 0}
                          </span>
                          {bookmarked && <Bookmark className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Discussion Detail & Nested Replies */}
          <div className="lg:col-span-7">
            {!selectedDisc ? (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center space-y-2">
                <MessageSquare className="w-9 h-9 mx-auto text-slate-400" />
                <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">Select a discussion</h3>
                <p className="text-xs text-slate-500">Read replies, upvote helpful explanations, or post your own answer.</p>
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
                <div className="space-y-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 text-xs font-bold">
                      <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
                        {selectedDisc.courseCode}
                      </span>
                      <span className="text-slate-500">{selectedDisc.topic}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => handleToggleLikeDiscussion(selectedDisc)}
                        className={`p-1.5 rounded-lg border text-xs flex items-center gap-1 ${
                          (selectedDisc.likedBy || []).includes(firebaseUser.uid)
                            ? "border-rose-300 text-rose-600 bg-rose-50 dark:bg-rose-950/30"
                            : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        <Heart className="w-3.5 h-3.5" /> {selectedDisc.likes || 0}
                      </button>
                      <button
                        onClick={() => handleToggleBookmarkDiscussion(selectedDisc)}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                        title="Bookmark"
                      >
                        <Bookmark
                          className={`w-3.5 h-3.5 ${
                            (selectedDisc.bookmarkedBy || []).includes(firebaseUser.uid)
                              ? "text-amber-500 fill-amber-500"
                              : ""
                          }`}
                        />
                      </button>
                      <button
                        onClick={() =>
                          setReportTarget({
                            type: "discussion",
                            id: selectedDisc.id,
                            preview: `${selectedDisc.title}: ${selectedDisc.body}`,
                          })
                        }
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-amber-600"
                        title="Report post"
                      >
                        <Flag className="w-3.5 h-3.5" />
                      </button>
                      {canModerate && (
                        <button
                          onClick={() => handleToggleHideDiscussion(selectedDisc)}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-amber-600"
                          title={selectedDisc.status === "hidden" ? "Restore" : "Hide"}
                        >
                          <EyeOff className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {(selectedDisc.authorId === firebaseUser.uid || canModerate) && (
                        confirmDeleteDiscId === selectedDisc.id ? (
                          <div className="flex items-center gap-1 text-xs">
                            <button
                              onClick={() => {
                                setConfirmDeleteDiscId(null);
                                handleDeleteDiscussion(selectedDisc);
                              }}
                              className="px-2 py-1 rounded bg-rose-600 text-white font-semibold"
                            >
                              Delete
                            </button>
                            <button
                              onClick={() => setConfirmDeleteDiscId(null)}
                              className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              onClick={() => {
                                setEditingDiscId(selectedDisc.id);
                                setEditDiscTitle(selectedDisc.title);
                                setEditDiscBody(selectedDisc.body);
                              }}
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-teal-600"
                              title="Edit post"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => setConfirmDeleteDiscId(selectedDisc.id)}
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-rose-600"
                              title="Delete post"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )
                      )}
                    </div>
                  </div>
                  {editingDiscId === selectedDisc.id ? (
                    <div className="space-y-2">
                      <input
                        value={editDiscTitle}
                        onChange={(e) => setEditDiscTitle(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-bold"
                      />
                      <textarea
                        rows={4}
                        value={editDiscBody}
                        onChange={(e) => setEditDiscBody(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
                      />
                      <div className="flex gap-2">
                        <button
                          onClick={async () => {
                            if (!editDiscTitle.trim() || !editDiscBody.trim()) return;
                            try {
                              await updateDiscussion(selectedDisc.id, {
                                title: editDiscTitle.trim(),
                                body: editDiscBody.trim(),
                                updatedAt: new Date().toISOString(),
                              });
                              const updated = {
                                ...selectedDisc,
                                title: editDiscTitle.trim(),
                                body: editDiscBody.trim(),
                                updatedAt: new Date().toISOString(),
                              };
                              setSelectedDisc(updated);
                              setDiscussions((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
                              setEditingDiscId(null);
                              setSuccessMsg("Discussion updated.");
                            } catch (err: any) {
                              setErrorMsg(err?.message || "Could not update discussion.");
                            }
                          }}
                          className="px-3.5 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-bold"
                        >
                          Save Changes
                        </button>
                        <button
                          onClick={() => setEditingDiscId(null)}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <h2 className="text-lg font-bold text-slate-900 dark:text-white">{selectedDisc.title}</h2>
                      <p className="text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap">{selectedDisc.body}</p>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => openProfileById(selectedDisc.authorId, selectedDisc.authorName)}
                    className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline flex items-center gap-1"
                  >
                    <User className="w-3.5 h-3.5" />
                    {selectedDisc.authorName} · {new Date(selectedDisc.createdAt).toLocaleString()}
                  </button>
                </div>

                {/* Replies list */}
                <div className="space-y-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Replies ({replies.length})
                  </div>
                  {loadingReplies ? (
                    <Loader2 className="w-5 h-5 animate-spin text-teal-600" />
                  ) : replies.length === 0 ? (
                    <p className="text-xs text-slate-500">No replies yet. Be the first to contribute!</p>
                  ) : (
                    <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                      {replies.map((r) => (
                        <div
                          key={r.id}
                          className={`rounded-xl border p-3.5 space-y-2 ${
                            r.parentReplyId ? "ml-6 " : ""
                          }${
                            r.isAccepted
                              ? "border-emerald-300 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/25"
                              : "border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => openProfileById(r.authorId, r.authorName)}
                                className="font-bold text-slate-800 dark:text-slate-100 hover:underline"
                              >
                                {r.authorName}
                              </button>
                              <span className="text-[11px] text-slate-500">
                                {new Date(r.createdAt).toLocaleString()}
                              </span>
                              {r.isAccepted && (
                                <span className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold">
                                  Accepted Answer
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5">
                              {(selectedDisc.authorId === firebaseUser.uid || canModerate) && (
                                <button
                                  onClick={() => handleMarkAccepted(r)}
                                  className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                                >
                                  {r.isAccepted ? "Unaccept" : "Mark Helpful"}
                                </button>
                              )}
                              <button
                                onClick={() => setReplyParentId(r.id)}
                                className="text-[11px] font-semibold text-teal-600 dark:text-teal-400 hover:underline"
                              >
                                Reply
                              </button>
                              <button
                                onClick={() =>
                                  setReportTarget({
                                    type: "reply",
                                    id: r.id,
                                    parentId: selectedDisc.id,
                                    preview: r.body,
                                  })
                                }
                                className="text-slate-400 hover:text-amber-600"
                                title="Report reply"
                              >
                                <Flag className="w-3.5 h-3.5" />
                              </button>
                              {(r.authorId === firebaseUser.uid || canModerate) && (
                                confirmDeleteReplyId === r.id ? (
                                  <div className="flex items-center gap-1 text-[10px]">
                                    <button
                                      onClick={() => {
                                        setConfirmDeleteReplyId(null);
                                        handleDeleteReply(r.id);
                                      }}
                                      className="px-2 py-0.5 rounded bg-rose-600 text-white font-semibold"
                                    >
                                      Delete
                                    </button>
                                    <button
                                      onClick={() => setConfirmDeleteReplyId(null)}
                                      className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700"
                                    >
                                      No
                                    </button>
                                  </div>
                                ) : (
                                  <>
                                    {r.authorId === firebaseUser.uid && (
                                      <button
                                        onClick={() => {
                                          setEditingReplyId(r.id);
                                          setEditReplyBody(r.body);
                                        }}
                                        className="text-slate-400 hover:text-teal-600"
                                        title="Edit reply"
                                      >
                                        <Edit3 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                    <button
                                      onClick={() => setConfirmDeleteReplyId(r.id)}
                                      className="text-slate-400 hover:text-rose-600"
                                      title="Delete reply"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                )
                              )}
                            </div>
                          </div>
                          {editingReplyId === r.id ? (
                            <div className="space-y-2">
                              <textarea
                                rows={2}
                                value={editReplyBody}
                                onChange={(e) => setEditReplyBody(e.target.value)}
                                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                              />
                              <div className="flex gap-2">
                                <button
                                  onClick={async () => {
                                    if (!editReplyBody.trim() || !selectedDisc) return;
                                    try {
                                      await updateDiscussionReply(selectedDisc.id, r.id, {
                                        body: editReplyBody.trim(),
                                        updatedAt: new Date().toISOString(),
                                      });
                                      setReplies((prev) =>
                                        prev.map((x) =>
                                          x.id === r.id
                                            ? { ...x, body: editReplyBody.trim(), updatedAt: new Date().toISOString() }
                                            : x
                                        )
                                      );
                                      setEditingReplyId(null);
                                      setSuccessMsg("Reply updated.");
                                    } catch (err: any) {
                                      setErrorMsg(err?.message || "Could not update reply.");
                                    }
                                  }}
                                  className="px-3 py-1 rounded bg-teal-600 text-white text-[11px] font-semibold"
                                >
                                  Save
                                </button>
                                <button
                                  onClick={() => setEditingReplyId(null)}
                                  className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-[11px]"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <p className="text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap">{r.body}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Reply Composer */}
                <form onSubmit={handlePostReply} className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  {replyParentId && (
                    <div className="flex items-center justify-between text-xs text-teal-700 dark:text-teal-400">
                      <span>Replying to a comment...</span>
                      <button type="button" onClick={() => setReplyParentId(null)} className="underline">
                        Cancel nested reply
                      </button>
                    </div>
                  )}
                  <div className="flex gap-2">
                    <textarea
                      rows={2}
                      disabled={isRestricted}
                      value={replyBody}
                      onChange={(e) => setReplyBody(e.target.value)}
                      placeholder="Write a helpful academic reply..."
                      className="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
                    />
                    <button
                      type="submit"
                      disabled={postingReply || isRestricted || !replyBody.trim()}
                      className="px-4 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5"
                    >
                      {postingReply ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                      Post
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: COURSE COMMUNITIES (AUTOMATIC FROM DYNAMIC COURSES) */}
      {activeTab === "courses" && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {courses.length === 0 ? (
            <div className="col-span-full rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500">
              No courses configured yet. Administrators can add courses in the Admin dashboard, and each course community appears here automatically.
            </div>
          ) : (
            courses.map((course) => {
              const joined = joinedCourseCodes.has(course.code.toUpperCase());
              return (
                <div
                  key={course.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-2.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-xs font-bold">
                        {course.code} Community
                      </span>
                      <span className="text-[11px] font-semibold text-slate-500">{course.academicLevel}</span>
                    </div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">{course.title}</h3>
                    <p className="text-xs text-slate-500 line-clamp-2">{course.description || course.category}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleToggleMembership(course)}
                      className={`flex-1 py-2 rounded-xl text-xs font-bold transition-colors ${
                        joined
                          ? "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-rose-50 hover:text-rose-600"
                          : "bg-teal-600 hover:bg-teal-500 text-white"
                      }`}
                    >
                      {joined ? "Joined · Leave" : "Join Community"}
                    </button>
                    <button
                      onClick={() => {
                        setCourseFilter(course.code);
                        setActiveTab("discussions");
                      }}
                      className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Open Feed
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 3: STUDENT SHARED RESOURCES (SEPARATE FROM OFFICIAL LIBRARY) */}
      {activeTab === "resources" && (
        <div className="space-y-4">
          <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-amber-900 dark:text-amber-200">
              <strong className="block text-sm mb-0.5">Student-Shared Notes &amp; Study Aids (Not Officially Verified)</strong>
              These files are uploaded by students and stored separately from the official Digital Library. Report copyright or misleading material anytime.
            </div>
            <button
              onClick={() => setShowUploadRes((v) => !v)}
              disabled={isRestricted}
              className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
            >
              <Upload className="w-3.5 h-3.5" /> Share Resource
            </button>
          </div>

          {showUploadRes && (
            <form
              onSubmit={handleUploadSharedResource}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 grid grid-cols-1 md:grid-cols-2 gap-3"
            >
              <input
                type="text"
                required
                value={resTitle}
                onChange={(e) => setResTitle(e.target.value)}
                placeholder="Resource title (e.g. MTH101 Midterm Summary Notes)"
                className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              />
              <select
                value={resCourse}
                onChange={(e) => setResCourse(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              >
                <option value="">General</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.code}>
                    {c.code} — {c.title}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={resTopic}
                onChange={(e) => setResTopic(e.target.value)}
                placeholder="Topic / Week"
                className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              />
              <select
                value={resVisibility}
                onChange={(e) => setResVisibility(e.target.value as "shared" | "private")}
                className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              >
                <option value="shared">Shared with Community</option>
                <option value="private">Private (Only Me)</option>
              </select>
              <textarea
                rows={2}
                value={resDesc}
                onChange={(e) => setResDesc(e.target.value)}
                placeholder="Brief description of what this resource covers..."
                className="md:col-span-2 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
              />
              <div className="md:col-span-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <input
                  ref={resFileRef}
                  type="file"
                  required
                  accept=".pdf,.docx,.pptx,.txt,.png,.jpg,.jpeg,.webp"
                  onChange={(e) => setResFile(e.target.files?.[0] || null)}
                  className="text-xs text-slate-600 dark:text-slate-300"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowUploadRes(false)}
                    className="px-3 py-2 text-xs font-semibold text-slate-600"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={uploadingRes}
                    className="px-4 py-2 rounded-xl bg-teal-600 text-white text-xs font-bold flex items-center gap-1.5"
                  >
                    {uploadingRes && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Upload &amp; Save
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="flex items-center gap-2">
            <select
              value={resFilterCourse}
              onChange={(e) => setResFilterCourse(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
            >
              <option value="ALL">All Courses</option>
              <option value="GENERAL">General</option>
              {courses.map((c) => (
                <option key={c.id} value={c.code}>
                  {c.code}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {combinedResources.length === 0 ? (
              <div className="col-span-full rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500">
                No student-shared resources yet.
              </div>
            ) : (
              combinedResources.map((r) => (
                <div
                  key={r.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 flex-wrap text-[10px] font-bold">
                      <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300">
                        Student-Shared
                      </span>
                      <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
                        {r.courseCode}
                      </span>
                      {r.visibility === "private" && (
                        <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center gap-0.5">
                          <Lock className="w-2.5 h-2.5" /> Private
                        </span>
                      )}
                    </div>
                    {editingResId === r.id ? (
                      <div className="space-y-2 text-xs">
                        <input
                          value={editResTitle}
                          onChange={(e) => setEditResTitle(e.target.value)}
                          placeholder="Title"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                        />
                        <input
                          value={editResTopic}
                          onChange={(e) => setEditResTopic(e.target.value)}
                          placeholder="Topic / Week"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                        />
                        <textarea
                          rows={2}
                          value={editResDesc}
                          onChange={(e) => setEditResDesc(e.target.value)}
                          placeholder="Description"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                        />
                        <div className="flex gap-2">
                          <button
                            onClick={async () => {
                              if (!editResTitle.trim()) return;
                              try {
                                const patch = {
                                  title: editResTitle.trim(),
                                  description: editResDesc.trim(),
                                  topic: editResTopic.trim() || "General",
                                };
                                await updateSharedResource(r.id, patch);
                                setSharedResources((prev) => prev.map((x) => (x.id === r.id ? { ...x, ...patch } : x)));
                                setMyResources((prev) => prev.map((x) => (x.id === r.id ? { ...x, ...patch } : x)));
                                setEditingResId(null);
                                setSuccessMsg("Resource updated.");
                              } catch (err: any) {
                                setErrorMsg(err?.message || "Could not update resource.");
                              }
                            }}
                            className="px-3 py-1 rounded-lg bg-teal-600 text-white font-semibold"
                          >
                            Save
                          </button>
                          <button
                            onClick={() => setEditingResId(null)}
                            className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">{r.title}</h3>
                        <p className="text-xs text-slate-500 line-clamp-2">{r.description || r.fileName}</p>
                        <div className="text-[11px] text-slate-500">By {r.ownerName} · {r.topic}</div>
                      </>
                    )}
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                    <a
                      href={/^(\/|https?:\/\/)/i.test(r.fileUrl || "") ? r.fileUrl : "#"}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-bold text-teal-600 dark:text-teal-400 hover:underline flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" /> Open
                    </a>
                    <div className="flex items-center gap-2">
                      {r.ownerId === firebaseUser.uid && (
                        <button
                          onClick={async () => {
                            const nextVis = r.visibility === "shared" ? "private" : "shared";
                            await updateSharedResource(r.id, { visibility: nextVis });
                            setMyResources((prev) =>
                              prev.map((x) => (x.id === r.id ? { ...x, visibility: nextVis } : x))
                            );
                            if (nextVis === "private") {
                              setSharedResources((prev) => prev.filter((x) => x.id !== r.id));
                            } else {
                              setSharedResources((prev) => [{ ...r, visibility: "shared" }, ...prev.filter((x) => x.id !== r.id)]);
                            }
                          }}
                          className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:underline"
                        >
                          Make {r.visibility === "shared" ? "Private" : "Shared"}
                        </button>
                      )}
                      <button
                        onClick={() =>
                          setReportTarget({
                            type: "shared_resource",
                            id: r.id,
                            preview: `${r.title} (${r.fileName})`,
                          })
                        }
                        className="text-slate-400 hover:text-amber-600"
                        title="Report resource"
                      >
                        <Flag className="w-3.5 h-3.5" />
                      </button>
                      {(r.ownerId === firebaseUser.uid || canModerate) && (
                        confirmDeleteResId === r.id ? (
                          <div className="flex items-center gap-1 text-[10px]">
                            <button
                              onClick={() => {
                                setConfirmDeleteResId(null);
                                handleDeleteSharedResource(r);
                              }}
                              className="px-2 py-0.5 rounded bg-rose-600 text-white font-semibold"
                            >
                              Delete
                            </button>
                            <button
                              onClick={() => setConfirmDeleteResId(null)}
                              className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              onClick={() => {
                                setEditingResId(r.id);
                                setEditResTitle(r.title);
                                setEditResDesc(r.description || "");
                                setEditResTopic(r.topic || "");
                              }}
                              className="text-slate-400 hover:text-teal-600"
                              title="Edit resource"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => setConfirmDeleteResId(r.id)}
                              className="text-slate-400 hover:text-rose-600"
                              title="Delete resource"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 4: STUDY GROUPS (Enhanced collaborative groups with roles & materials) */}
      {activeTab === "groups" && (
        <StudyGroups
          embedded
          courses={courses}
          publicProfiles={publicProfiles}
          initialGroupId={openGroupId}
          onOpenAuth={onOpenAuth}
        />
      )}

      {/* PEER & VOLUNTEER TUTORING HELP */}
      {activeTab === "tutoring" && (
        <PeerTutoringPanel courses={courses} onOpenAuth={onOpenAuth} />
      )}

      {/* TAB 5: REAL-TIME PRIVATE STUDENT CHAT */}
      {activeTab === "messages" && (
        <PrivateChatPanel
          publicProfiles={publicProfiles}
          platformConfig={platformConfig}
          blockedIds={Array.from(blockedIds)}
          onToggleBlock={handleToggleBlockUser}
          onReportMessage={(m, threadId) =>
            setReportTarget({
              type: "dm_message",
              id: m.id,
              parentId: threadId,
              preview: m.text,
            })
          }
          initialPeer={chatPeer}
          onClearInitialPeer={() => setChatPeer(null)}
          onUnreadTotalChange={setUnreadDmCount}
        />
      )}

      {/* Member Public Profile Modal */}
      {viewedProfile && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">{viewedProfile.fullName}</h3>
                <p className="text-xs text-slate-500">
                  {[viewedProfile.levelOrYear, viewedProfile.department, viewedProfile.institution]
                    .filter(Boolean)
                    .join(" · ") || "MedIQ Learner"}
                </p>
              </div>
              <button onClick={() => setViewedProfile(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            {viewedProfile.showBio !== false && viewedProfile.bio && (
              <p className="text-sm text-slate-700 dark:text-slate-300">{viewedProfile.bio}</p>
            )}
            {viewedProfile.showCourses !== false && (viewedProfile.coursesOfInterest || []).length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {viewedProfile.coursesOfInterest!.map((c) => (
                  <span key={c} className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-xs font-bold">
                    {c}
                  </span>
                ))}
              </div>
            )}
            {viewedProfile.showStats !== false && typeof viewedProfile.helpfulAnswersCount === "number" && (
              <div className="text-xs text-slate-600 dark:text-slate-300">
                Helpful Answers: <strong>{viewedProfile.helpfulAnswersCount}</strong>
              </div>
            )}
            {viewedProfile.id !== firebaseUser.uid && (
              <div className="flex gap-2 pt-2">
                <button
                  onClick={() => {
                    const target = viewedProfile;
                    setViewedProfile(null);
                    handleStartDm(target);
                  }}
                  className="flex-1 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold"
                >
                  Send Message
                </button>
                <button
                  onClick={() => handleToggleBlockUser(viewedProfile.id)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300"
                >
                  {blockedIds.has(viewedProfile.id) ? "Unblock" : "Block"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Report Modal */}
      {reportTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitReport}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Flag className="w-4 h-4 text-amber-500" /> Report Content
              </h3>
              <button type="button" onClick={() => setReportTarget(null)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <p className="text-xs text-slate-500 bg-slate-50 dark:bg-slate-800 p-2.5 rounded-lg line-clamp-2">
              {reportTarget.preview}
            </p>
            <div>
              <label className="block text-xs font-semibold mb-1">Reason</label>
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value as ContentReport["reason"])}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              >
                <option value="inappropriate">Inappropriate Content</option>
                <option value="misleading">Misleading / Incorrect Info</option>
                <option value="copyright">Copyright Concern</option>
                <option value="spam">Spam or Self-Promotion</option>
                <option value="harassment">Harassment</option>
                <option value="other">Other</option>
              </select>
            </div>
            <textarea
              rows={3}
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder="Optional details to help moderators..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingReport}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold"
              >
                {submittingReport ? "Submitting..." : "Submit Report"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
