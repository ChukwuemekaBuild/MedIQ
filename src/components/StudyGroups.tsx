import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  Edit3,
  FileText,
  Flag,
  Globe,
  Loader2,
  Lock,
  LogOut,
  Megaphone,
  MessageSquare,
  Paperclip,
  Plus,
  Reply,
  Search,
  Send,
  Settings,
  Shield,
  Trash2,
  Upload,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useFirebase } from "../contexts/FirebaseContext";
import {
  createNotification,
  createStudyGroup,
  deleteCommunityAttachment,
  deleteGroupAnnouncement,
  deleteGroupMembership,
  deleteGroupMessage,
  deleteStudyGroup,
  flagGroupMessage,
  isSafeHttpOrLocalUrl,
  makeDocId,
  saveGroupAnnouncement,
  saveGroupInvitation,
  saveGroupMembership,
  sendGroupMessage,
  subscribeGroupAnnouncements,
  subscribeGroupInvitationsForUser,
  subscribeGroupMembershipsForGroup,
  subscribeGroupMembershipsForUser,
  subscribeGroupMessages,
  subscribeStudyGroups,
  transferGroupOwnership,
  updateGroupAnnouncement,
  updateGroupInvitation,
  updateGroupMembership,
  updateGroupMessageText,
  updateStudyGroup,
  uploadCommunityAttachment,
} from "../services/firestoreService";
import {
  AcademicCourse,
  GroupAnnouncement,
  GroupInvitation,
  GroupMembership,
  GroupMessage,
  StudyGroup,
} from "../types";

export interface StudyGroupDirectoryProfile {
  id: string;
  fullName: string;
  department?: string;
  levelOrYear?: string;
}

interface StudyGroupsProps {
  onOpenAuth?: () => void;
  courses?: AcademicCourse[];
  publicProfiles?: StudyGroupDirectoryProfile[];
  embedded?: boolean;
  initialGroupId?: string | null;
  onGroupsChange?: (groups: StudyGroup[]) => void;
}

type GroupDetailTab = "chat" | "materials" | "announcements" | "members" | "settings";

export const StudyGroups: React.FC<StudyGroupsProps> = ({
  onOpenAuth,
  courses = [],
  publicProfiles = [],
  embedded = false,
  initialGroupId = null,
  onGroupsChange,
}) => {
  const { firebaseUser, profile, isAdmin, isModerator } = useFirebase();
  const [groups, setGroups] = useState<StudyGroup[]>([]);
  const [myMemberships, setMyMemberships] = useState<GroupMembership[]>([]);
  const [myInvites, setMyInvites] = useState<GroupInvitation[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(initialGroupId);
  const [detailTab, setDetailTab] = useState<GroupDetailTab>("chat");

  // Active group real-time data
  const [messages, setMessages] = useState<GroupMessage[]>([]);
  const [groupMembers, setGroupMembers] = useState<GroupMembership[]>([]);
  const [announcements, setAnnouncements] = useState<GroupAnnouncement[]>([]);

  const [loadingGroups, setLoadingGroups] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Discovery filters
  const [searchQuery, setSearchQuery] = useState("");
  const [courseFilter, setCourseFilter] = useState("ALL");
  const [scopeFilter, setScopeFilter] = useState<"all" | "mine" | "public" | "private">("all");

  // Create group modal
  const [showCreate, setShowCreate] = useState(false);
  const [gName, setGName] = useState("");
  const [gCourseCode, setGCourseCode] = useState("");
  const [gSubject, setGSubject] = useState("");
  const [gTopic, setGTopic] = useState("");
  const [gExamTarget, setGExamTarget] = useState("");
  const [gVisibility, setGVisibility] = useState<"public" | "private">("public");
  const [gDesc, setGDesc] = useState("");
  const [gNextSession, setGNextSession] = useState("");
  const [gImageUrl, setGImageUrl] = useState("");
  const [uploadingCreateImg, setUploadingCreateImg] = useState(false);
  const [uploadingEditImg, setUploadingEditImg] = useState(false);
  const [creating, setCreating] = useState(false);

  // Message composer
  const [messageText, setMessageText] = useState("");
  const [replyTo, setReplyTo] = useState<GroupMessage | null>(null);
  const [pendingAttachment, setPendingAttachment] = useState<{
    name: string;
    storedFileName: string;
    url: string;
    mimeType: string;
    sizeBytes: number;
  } | null>(null);
  const [uploadingChatFile, setUploadingChatFile] = useState(false);
  const [sending, setSending] = useState(false);
  const chatFileRef = useRef<HTMLInputElement>(null);
  const matFileRef = useRef<HTMLInputElement>(null);
  const createImgRef = useRef<HTMLInputElement>(null);
  const editImgRef = useRef<HTMLInputElement>(null);

  // Materials upload
  const [uploadingMat, setUploadingMat] = useState(false);

  // Announcements form
  const [annTitle, setAnnTitle] = useState("");
  const [annBody, setAnnBody] = useState("");
  const [editingAnnId, setEditingAnnId] = useState<string | null>(null);
  const [postingAnn, setPostingAnn] = useState(false);

  // Edit own message
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingMsgText, setEditingMsgText] = useState("");

  // Transfer ownership
  const [transferTargetId, setTransferTargetId] = useState("");

  // Invite student search
  const [inviteQuery, setInviteQuery] = useState("");
  const [invitingUid, setInvitingUid] = useState<string | null>(null);

  // Settings form
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editCourse, setEditCourse] = useState("");
  const [editTopic, setEditTopic] = useState("");
  const [editExam, setEditExam] = useState("");
  const [editVisibility, setEditVisibility] = useState<"public" | "private">("public");
  const [editNextSession, setEditNextSession] = useState("");
  const [editImgUrl, setEditImgUrl] = useState("");
  const [savingSettings, setSavingSettings] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const flash = (msg: string) => {
    setSuccessMsg(msg);
    setErrorMsg("");
    setTimeout(() => setSuccessMsg(""), 4000);
  };

  useEffect(() => {
    if (initialGroupId) setSelectedGroupId(initialGroupId);
  }, [initialGroupId]);

  // Subscribe to study groups
  useEffect(() => {
    if (!firebaseUser) {
      setGroups([]);
      setSelectedGroupId(null);
      setLoadingGroups(false);
      return;
    }
    setLoadingGroups(true);
    const unsub = subscribeStudyGroups(
      (list) => {
        setGroups(list);
        onGroupsChange?.(list);
        setLoadingGroups(false);
      },
      (err) => {
        setErrorMsg(err?.message || "Failed to load study groups.");
        setLoadingGroups(false);
      }
    );
    return () => unsub();
  }, [firebaseUser]);

  // Subscribe to current user's memberships & invitations
  useEffect(() => {
    if (!firebaseUser) {
      setMyMemberships([]);
      setMyInvites([]);
      return;
    }
    const unsubM = subscribeGroupMembershipsForUser(firebaseUser.uid, setMyMemberships);
    const unsubI = subscribeGroupInvitationsForUser(firebaseUser.uid, setMyInvites);
    return () => {
      unsubM();
      unsubI();
    };
  }, [firebaseUser]);

  const selectedGroup = useMemo(
    () => groups.find((g) => g.id === selectedGroupId) || null,
    [groups, selectedGroupId]
  );

  // Sync edit form whenever selectedGroup changes
  useEffect(() => {
    if (!selectedGroup) return;
    setEditName(selectedGroup.name || "");
    setEditDesc(selectedGroup.description || "");
    setEditCourse(selectedGroup.courseCode || "");
    setEditTopic(selectedGroup.topic || "");
    setEditExam(selectedGroup.examTarget || "");
    setEditVisibility(selectedGroup.visibility || "public");
    setEditNextSession(selectedGroup.nextSession || "");
    setEditImgUrl(selectedGroup.profileImageUrl || "");
    setConfirmDelete(false);
  }, [selectedGroup?.id]);

  // Determine user's role in the selected group
  const myMembership = useMemo(
    () => (selectedGroup ? myMemberships.find((m) => m.groupId === selectedGroup.id) : undefined),
    [myMemberships, selectedGroup?.id]
  );
  const isGroupCreator = Boolean(selectedGroup && firebaseUser && selectedGroup.creatorId === firebaseUser.uid);
  const isGroupAdmin = Boolean(
    firebaseUser &&
      selectedGroup &&
      (isAdmin ||
        isGroupCreator ||
        (selectedGroup.adminIds || []).includes(firebaseUser.uid) ||
        myMembership?.role === "admin")
  );
  const isGroupStaff = Boolean(
    firebaseUser &&
      selectedGroup &&
      (isGroupAdmin ||
        isModerator ||
        (selectedGroup.moderatorIds || []).includes(firebaseUser.uid) ||
        myMembership?.role === "moderator")
  );
  const isActiveMember = Boolean(
    selectedGroup && (isGroupAdmin || isGroupStaff || myMembership?.status === "active")
  );
  const isPendingMember = Boolean(myMembership?.status === "pending");

  // Subscribe to selected group's chat, members, and announcements
  useEffect(() => {
    if (!selectedGroup || !firebaseUser) {
      setMessages([]);
      setGroupMembers([]);
      setAnnouncements([]);
      return;
    }
    const canViewPrivate = (selectedGroup.visibility || "public") === "public" || isActiveMember || isGroupStaff;
    if (!canViewPrivate) {
      setMessages([]);
      setGroupMembers([]);
      setAnnouncements([]);
      return;
    }
    setLoadingMessages(true);
    const unsubMsgs = subscribeGroupMessages(
      selectedGroup.id,
      (list) => {
        setMessages(list);
        setLoadingMessages(false);
      },
      () => setLoadingMessages(false)
    );
    const unsubMem = subscribeGroupMembershipsForGroup(selectedGroup.id, setGroupMembers, () => {});
    const unsubAnn = subscribeGroupAnnouncements(selectedGroup.id, setAnnouncements, () => {});
    return () => {
      unsubMsgs();
      unsubMem();
      unsubAnn();
    };
  }, [selectedGroup?.id, firebaseUser?.uid, isActiveMember, isGroupStaff]);

  const myMembershipMap = useMemo(() => {
    const map = new Map<string, GroupMembership>();
    for (const m of myMemberships) map.set(m.groupId, m);
    return map;
  }, [myMemberships]);

  const availableCourseCodes = useMemo(() => {
    const set = new Set<string>();
    for (const c of courses) if (c.code) set.add(c.code.toUpperCase());
    for (const g of groups) if (g.courseCode) set.add(g.courseCode.toUpperCase());
    return Array.from(set).sort();
  }, [courses, groups]);

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return groups.filter((g) => {
      const vis = g.visibility || "public";
      const mem = myMembershipMap.get(g.id);
      const isMine = g.creatorId === firebaseUser?.uid || mem?.status === "active";
      if (scopeFilter === "mine" && !isMine) return false;
      if (scopeFilter === "public" && vis !== "public") return false;
      if (scopeFilter === "private" && vis !== "private") return false;
      if (courseFilter !== "ALL" && (g.courseCode || g.subject || "").toUpperCase() !== courseFilter) return false;
      if (q) {
        const hay = `${g.name} ${g.description} ${g.courseCode || ""} ${g.subject || ""} ${g.topic || ""} ${g.examTarget || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [groups, searchQuery, courseFilter, scopeFilter, myMembershipMap, firebaseUser?.uid]);

  const pendingInvites = useMemo(
    () => myInvites.filter((i) => i.status === "pending"),
    [myInvites]
  );

  const handleUploadImage = async (file: File, target: "create" | "edit") => {
    if (target === "create") setUploadingCreateImg(true);
    else setUploadingEditImg(true);
    setErrorMsg("");
    try {
      const att = await uploadCommunityAttachment(file);
      if (target === "create") setGImageUrl(att.fileUrl);
      else setEditImgUrl(att.fileUrl);
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to upload group image.");
    } finally {
      if (target === "create") setUploadingCreateImg(false);
      else setUploadingEditImg(false);
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      onOpenAuth?.();
      return;
    }
    if (!gName.trim() || !gDesc.trim()) return;
    setCreating(true);
    setErrorMsg("");
    try {
      const now = new Date().toISOString();
      const groupId = makeDocId("grp");
      const chosenCourse = gCourseCode.trim().toUpperCase();
      const group: StudyGroup = {
        id: groupId,
        name: gName.trim(),
        subject: gSubject.trim() || chosenCourse || "General",
        courseCode: chosenCourse || undefined,
        topic: gTopic.trim() || undefined,
        examTarget: gExamTarget.trim() || undefined,
        visibility: gVisibility,
        profileImageUrl: gImageUrl || undefined,
        description: gDesc.trim(),
        creatorId: firebaseUser.uid,
        creatorName: profile?.fullName || firebaseUser.displayName || "Student",
        adminIds: [firebaseUser.uid],
        moderatorIds: [],
        memberCount: 1,
        status: "active",
        materials: [],
        nextSession: gNextSession.trim() || undefined,
        createdAt: now,
        updatedAt: now,
      };
      await createStudyGroup(group);
      await saveGroupMembership({
        id: `${groupId}_${firebaseUser.uid}`,
        groupId,
        userId: firebaseUser.uid,
        userName: profile?.fullName || firebaseUser.displayName || "Student",
        userEmail: firebaseUser.email || undefined,
        role: "admin",
        status: "active",
        joinedAt: now,
      });
      setSelectedGroupId(groupId);
      setGName("");
      setGCourseCode("");
      setGSubject("");
      setGTopic("");
      setGExamTarget("");
      setGDesc("");
      setGNextSession("");
      setGImageUrl("");
      setShowCreate(false);
      flash("Study group created! You are the group administrator.");
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not create study group.");
    } finally {
      setCreating(false);
    }
  };

  const handleJoinOrRequest = async (group: StudyGroup) => {
    if (!firebaseUser) {
      onOpenAuth?.();
      return;
    }
    setErrorMsg("");
    try {
      const isPrivate = group.visibility === "private";
      const membership: GroupMembership = {
        id: `${group.id}_${firebaseUser.uid}`,
        groupId: group.id,
        userId: firebaseUser.uid,
        userName: profile?.fullName || firebaseUser.displayName || "Student",
        userEmail: firebaseUser.email || undefined,
        role: "member",
        status: isPrivate ? "pending" : "active",
        joinedAt: new Date().toISOString(),
      };
      await saveGroupMembership(membership);
      if (!isPrivate) {
        await updateStudyGroup(group.id, {
          memberCount: (group.memberCount || 1) + 1,
        }).catch(() => {});
        setSelectedGroupId(group.id);
        flash(`Joined "${group.name}".`);
      } else {
        createNotification({
          id: makeDocId("notif"),
          userId: group.creatorId,
          title: "New Study Group Request",
          message: `${membership.userName} requested to join "${group.name}".`,
          type: "invitation",
          read: false,
          createdAt: new Date().toISOString(),
        });
        flash("Membership request sent to group admins.");
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not join group.");
    }
  };

  const handleLeaveGroup = async (group: StudyGroup) => {
    const mem = myMembershipMap.get(group.id);
    if (!mem || !firebaseUser) return;
    if (group.creatorId === firebaseUser.uid) {
      setErrorMsg("As the group creator, transfer/delete the group in Settings instead of leaving.");
      return;
    }
    try {
      await deleteGroupMembership(mem.id);
      if (mem.status === "active") {
        await updateStudyGroup(group.id, {
          memberCount: Math.max(0, (group.memberCount || 1) - 1),
        }).catch(() => {});
      }
      flash(`Left "${group.name}".`);
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not leave group.");
    }
  };

  const handleRespondInvite = async (invite: GroupInvitation, accept: boolean) => {
    if (!firebaseUser) return;
    try {
      await updateGroupInvitation(invite.id, accept ? "accepted" : "declined");
      if (accept) {
        await saveGroupMembership({
          id: `${invite.groupId}_${firebaseUser.uid}`,
          groupId: invite.groupId,
          userId: firebaseUser.uid,
          userName: profile?.fullName || firebaseUser.displayName || "Student",
          userEmail: firebaseUser.email || undefined,
          role: "member",
          status: "active",
          joinedAt: new Date().toISOString(),
        });
        const grp = groups.find((g) => g.id === invite.groupId);
        if (grp) {
          await updateStudyGroup(grp.id, { memberCount: (grp.memberCount || 1) + 1 }).catch(() => {});
        }
        setSelectedGroupId(invite.groupId);
        flash(`Joined "${invite.groupName}"!`);
      } else {
        flash("Invitation declined.");
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not respond to invitation.");
    }
  };

  const handleInviteStudent = async (target: StudyGroupDirectoryProfile) => {
    if (!selectedGroup || !firebaseUser) return;
    setInvitingUid(target.id);
    try {
      const invite: GroupInvitation = {
        id: `${selectedGroup.id}_${target.id}`,
        groupId: selectedGroup.id,
        groupName: selectedGroup.name,
        courseCode: selectedGroup.courseCode,
        invitedUserId: target.id,
        invitedUserName: target.fullName,
        invitedByUserId: firebaseUser.uid,
        invitedByName: profile?.fullName || firebaseUser.displayName || "Student",
        status: "pending",
        createdAt: new Date().toISOString(),
      };
      await saveGroupInvitation(invite);
      createNotification({
        id: makeDocId("notif"),
        userId: target.id,
        title: "Study Group Invitation",
        message: `${invite.invitedByName} invited you to join "${selectedGroup.name}".`,
        type: "invitation",
        read: false,
        createdAt: new Date().toISOString(),
      });
      flash(`Invitation sent to ${target.fullName}.`);
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not send invitation.");
    } finally {
      setInvitingUid(null);
    }
  };

  const handleApproveMember = async (mem: GroupMembership) => {
    if (!selectedGroup) return;
    try {
      await updateGroupMembership(mem.id, { status: "active" });
      await updateStudyGroup(selectedGroup.id, { memberCount: (selectedGroup.memberCount || 1) + 1 }).catch(() => {});
      createNotification({
        id: makeDocId("notif"),
        userId: mem.userId,
        title: "Membership Approved",
        message: `You are now a member of "${selectedGroup.name}".`,
        type: "invitation",
        read: false,
        createdAt: new Date().toISOString(),
      });
      flash(`${mem.userName} approved.`);
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not approve member.");
    }
  };

  const handleToggleModerator = async (mem: GroupMembership) => {
    if (!selectedGroup || !isGroupAdmin) return;
    const nextRole = mem.role === "moderator" ? "member" : "moderator";
    const currentMods = new Set(selectedGroup.moderatorIds || []);
    if (nextRole === "moderator") currentMods.add(mem.userId);
    else currentMods.delete(mem.userId);
    try {
      await updateGroupMembership(mem.id, { role: nextRole });
      await updateStudyGroup(selectedGroup.id, { moderatorIds: Array.from(currentMods) });
      flash(`${mem.userName} is now a ${nextRole}.`);
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not update member role.");
    }
  };

  const handleRemoveMember = async (mem: GroupMembership) => {
    if (!selectedGroup || !isGroupAdmin) return;
    try {
      await deleteGroupMembership(mem.id);
      if (mem.status === "active") {
        await updateStudyGroup(selectedGroup.id, {
          memberCount: Math.max(0, (selectedGroup.memberCount || 1) - 1),
          moderatorIds: (selectedGroup.moderatorIds || []).filter((id) => id !== mem.userId),
        }).catch(() => {});
      }
      flash(`${mem.userName} removed from group.`);
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not remove member.");
    }
  };

  const handleUploadChatAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingChatFile(true);
    setErrorMsg("");
    try {
      const att = await uploadCommunityAttachment(file);
      setPendingAttachment({
        name: att.fileName,
        storedFileName: att.storedFileName || "",
        url: att.fileUrl,
        mimeType: att.mimeType || "application/octet-stream",
        sizeBytes: att.sizeBytes || 0,
      });
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not upload attachment.");
    } finally {
      setUploadingChatFile(false);
      if (chatFileRef.current) chatFileRef.current.value = "";
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      onOpenAuth?.();
      return;
    }
    if (!selectedGroup) return;
    if (selectedGroup.status === "closed" && !isGroupStaff) {
      setErrorMsg("This study group is currently closed by its administrator.");
      return;
    }
    if (!messageText.trim() && !pendingAttachment) return;
    setSending(true);
    setErrorMsg("");
    try {
      const msg: GroupMessage = {
        id: makeDocId("msg"),
        authorId: firebaseUser.uid,
        authorName: profile?.fullName || firebaseUser.displayName || "Student",
        authorRole: isGroupAdmin ? "admin" : isGroupStaff ? "moderator" : "member",
        text: messageText.trim() || (pendingAttachment ? `Shared file: ${pendingAttachment.name}` : ""),
        flagged: false,
        createdAt: new Date().toISOString(),
        ...(replyTo
          ? {
              replyToId: replyTo.id,
              replyToPreview: replyTo.text.slice(0, 120),
              replyToSender: replyTo.authorName,
            }
          : {}),
        ...(pendingAttachment
          ? {
              attachmentUrl: pendingAttachment.url,
              attachmentName: pendingAttachment.name,
              attachmentType: pendingAttachment.mimeType.startsWith("image/") ? "image" : "file",
            }
          : {}),
      };
      await sendGroupMessage(selectedGroup.id, msg);
      setMessageText("");
      setReplyTo(null);
      setPendingAttachment(null);
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to send message.");
    } finally {
      setSending(false);
    }
  };

  const handleUploadGroupMaterial = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedGroup || !firebaseUser) return;
    setUploadingMat(true);
    setErrorMsg("");
    try {
      const att = await uploadCommunityAttachment(file);
      att.uploadedBy = firebaseUser.uid;
      const next = [...(selectedGroup.materials || []), att];
      await updateStudyGroup(selectedGroup.id, { materials: next });
      flash(`Uploaded "${att.fileName}" to group materials.`);
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not upload material.");
    } finally {
      setUploadingMat(false);
      if (matFileRef.current) matFileRef.current.value = "";
    }
  };

  const handlePublishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGroup || !firebaseUser || !annTitle.trim() || !annBody.trim()) return;
    setPostingAnn(true);
    try {
      const now = new Date().toISOString();
      if (editingAnnId) {
        await updateGroupAnnouncement(selectedGroup.id, editingAnnId, {
          title: annTitle.trim(),
          body: annBody.trim(),
        });
        setEditingAnnId(null);
        flash("Group announcement updated.");
      } else {
        const ann: GroupAnnouncement = {
          id: makeDocId("gann"),
          groupId: selectedGroup.id,
          title: annTitle.trim(),
          body: annBody.trim(),
          authorId: firebaseUser.uid,
          authorName: profile?.fullName || firebaseUser.displayName || "Admin",
          createdAt: now,
        };
        await saveGroupAnnouncement(selectedGroup.id, ann);
        // Notify active members about important group announcement
        for (const m of groupMembers.filter((x) => x.status === "active" && x.userId !== firebaseUser.uid)) {
          createNotification({
            id: makeDocId("notif"),
            userId: m.userId,
            title: `${selectedGroup.name}: ${ann.title}`,
            message: ann.body.slice(0, 140),
            type: "system",
            read: false,
            createdAt: now,
          });
        }
        flash("Group announcement published.");
      }
      setAnnTitle("");
      setAnnBody("");
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not save announcement.");
    } finally {
      setPostingAnn(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGroup || !isGroupAdmin) return;
    setSavingSettings(true);
    try {
      await updateStudyGroup(selectedGroup.id, {
        name: editName.trim(),
        description: editDesc.trim(),
        courseCode: editCourse.trim().toUpperCase() || undefined,
        subject: editCourse.trim().toUpperCase() || selectedGroup.subject,
        topic: editTopic.trim() || undefined,
        examTarget: editExam.trim() || undefined,
        visibility: editVisibility,
        nextSession: editNextSession.trim() || undefined,
        profileImageUrl: editImgUrl || undefined,
      });
      flash("Group settings updated.");
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not update group settings.");
    } finally {
      setSavingSettings(false);
    }
  };

  const handleToggleClosed = async () => {
    if (!selectedGroup || !isGroupAdmin) return;
    const next = selectedGroup.status === "closed" ? "active" : "closed";
    try {
      await updateStudyGroup(selectedGroup.id, { status: next });
      flash(`Group ${next === "closed" ? "closed" : "reopened"}.`);
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not update group status.");
    }
  };

  const handleDeleteGroup = async () => {
    if (!selectedGroup || !isGroupAdmin) return;
    try {
      await deleteStudyGroup(selectedGroup.id);
      setSelectedGroupId(null);
      setConfirmDelete(false);
      flash("Study group deleted.");
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not delete group.");
    }
  };

  const activeMembers = groupMembers.filter((m) => m.status === "active");
  const pendingRequests = groupMembers.filter((m) => m.status === "pending");
  const existingMemberIds = new Set(groupMembers.map((m) => m.userId));
  const invitableStudents = publicProfiles.filter((p) => {
    if (p.id === firebaseUser?.uid || existingMemberIds.has(p.id)) return false;
    const q = inviteQuery.trim().toLowerCase();
    return !q || `${p.fullName} ${p.department || ""}`.toLowerCase().includes(q);
  });

  const wrapperClass = embedded
    ? "space-y-4"
    : "min-h-screen bg-slate-50 dark:bg-slate-950 py-8 px-4 sm:px-6 lg:px-8";
  const innerClass = embedded ? "space-y-4" : "max-w-6xl mx-auto space-y-5";

  return (
    <div className={wrapperClass}>
      <div className={innerClass}>
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            {!embedded && (
              <p className="text-xs font-semibold uppercase tracking-wider text-teal-600 dark:text-teal-400">
                Collaborative Learning
              </p>
            )}
            <h2 className={`${embedded ? "text-lg" : "text-2xl sm:text-3xl"} font-bold text-slate-900 dark:text-white tracking-tight`}>
              Study Groups &amp; Peer Rooms
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Create public or private groups by course, topic, or exam — with live chat, shared materials, announcements, and roles.
            </p>
          </div>
          <button
            onClick={() => (firebaseUser ? setShowCreate((v) => !v) : onOpenAuth?.())}
            className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{showCreate ? "Close Form" : "Create Group"}</span>
          </button>
        </div>

        {/* Pending Invitations */}
        {pendingInvites.length > 0 && (
          <div className="rounded-2xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/30 p-3.5 space-y-2">
            <h3 className="text-xs font-bold text-indigo-800 dark:text-indigo-200 flex items-center gap-1.5">
              <UserPlus className="w-4 h-4" />
              Pending Study Group Invitations ({pendingInvites.length})
            </h3>
            <div className="space-y-1.5">
              {pendingInvites.map((inv) => (
                <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 rounded-xl px-3 py-2 border border-indigo-100 dark:border-indigo-900 text-xs">
                  <span>
                    <strong>{inv.invitedByName}</strong> invited you to <strong>{inv.groupName}</strong>
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      onClick={() => handleRespondInvite(inv, true)}
                      className="px-2.5 py-1 rounded-lg bg-teal-600 text-white font-bold"
                    >
                      Accept
                    </button>
                    <button
                      onClick={() => handleRespondInvite(inv, false)}
                      className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold"
                    >
                      Decline
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="flex-1">{errorMsg}</span>
            <button onClick={() => setErrorMsg("")}><X className="w-3.5 h-3.5" /></button>
          </div>
        )}
        {successMsg && (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Create Group Form */}
        {showCreate && (
          <form
            onSubmit={handleCreateGroup}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs"
          >
            <input
              type="text"
              required
              value={gName}
              onChange={(e) => setGName(e.target.value)}
              placeholder="Group name *"
              className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
            <select
              value={gCourseCode}
              onChange={(e) => setGCourseCode(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            >
              <option value="">General / Cross-Course</option>
              {courses.map((c) => (
                <option key={c.id} value={c.code}>
                  {c.code} — {c.title}
                </option>
              ))}
            </select>
            <select
              value={gVisibility}
              onChange={(e) => setGVisibility(e.target.value as "public" | "private")}
              className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            >
              <option value="public">Public (Anyone can join)</option>
              <option value="private">Private (Requires approval)</option>
            </select>
            <input
              type="text"
              value={gTopic}
              onChange={(e) => setGTopic(e.target.value)}
              placeholder="Topic focus (optional)"
              className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
            <input
              type="text"
              value={gExamTarget}
              onChange={(e) => setGExamTarget(e.target.value)}
              placeholder="Exam target (e.g. Midterm, Finals)"
              className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
            <input
              type="text"
              value={gNextSession}
              onChange={(e) => setGNextSession(e.target.value)}
              placeholder="Next study session (optional)"
              className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
            <textarea
              required
              rows={2}
              value={gDesc}
              onChange={(e) => setGDesc(e.target.value)}
              placeholder="Group description & study rules *"
              className="sm:col-span-2 lg:col-span-2 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
            <div className="flex flex-col justify-between gap-2">
              <div className="flex items-center gap-2">
                <input
                  ref={createImgRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleUploadImage(f, "create");
                  }}
                />
                <button
                  type="button"
                  disabled={uploadingCreateImg}
                  onClick={() => createImgRef.current?.click()}
                  className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold flex items-center gap-1"
                >
                  {uploadingCreateImg ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                  {gImageUrl ? "Image Added" : "Cover Image"}
                </button>
              </div>
              <button
                type="submit"
                disabled={creating}
                className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-bold flex items-center justify-center gap-1.5"
              >
                {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Create Study Group
              </button>
            </div>
          </form>
        )}

        {/* Discovery Filter Bar */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search groups by name, topic, or exam..."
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
          <div className="flex gap-1">
            {(["all", "mine", "public", "private"] as const).map((sc) => (
              <button
                key={sc}
                onClick={() => setScopeFilter(sc)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold capitalize ${
                  scopeFilter === sc
                    ? "bg-teal-600 text-white"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                }`}
              >
                {sc}
              </button>
            ))}
          </div>
        </div>

        {/* Main Split Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Group List */}
          <div className="lg:col-span-4 space-y-2.5 max-h-[620px] overflow-y-auto pr-0.5">
            {loadingGroups ? (
              <div className="p-8 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading groups...
              </div>
            ) : filteredGroups.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-8 text-center space-y-2">
                <Users className="w-7 h-7 text-slate-400 mx-auto" />
                <p className="text-sm font-bold text-slate-900 dark:text-white">No study groups found</p>
                <p className="text-xs text-slate-500">Create a group or broaden your search filter.</p>
              </div>
            ) : (
              filteredGroups.map((grp) => {
                const mem = myMembershipMap.get(grp.id);
                const isMine = grp.creatorId === firebaseUser?.uid || mem?.status === "active";
                const isPrivate = grp.visibility === "private";
                return (
                  <button
                    key={grp.id}
                    onClick={() => {
                      setSelectedGroupId(grp.id);
                      setDetailTab("chat");
                    }}
                    className={`w-full text-left p-3.5 rounded-2xl border transition-colors space-y-1.5 ${
                      selectedGroupId === grp.id
                        ? "bg-teal-50 dark:bg-teal-950/40 border-teal-500"
                        : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60"
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      {grp.profileImageUrl && isSafeHttpOrLocalUrl(grp.profileImageUrl) ? (
                        <img
                          src={grp.profileImageUrl}
                          alt={grp.name}
                          className="w-10 h-10 rounded-xl object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-xl bg-teal-100 dark:bg-teal-950 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
                          <Users className="w-5 h-5" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10px] font-bold uppercase text-teal-600 dark:text-teal-400">
                            {grp.courseCode || grp.subject}
                          </span>
                          {isPrivate ? (
                            <Lock className="w-3 h-3 text-amber-500" />
                          ) : (
                            <Globe className="w-3 h-3 text-slate-400" />
                          )}
                          {grp.status === "closed" && (
                            <span className="text-[9px] px-1 rounded bg-rose-100 dark:bg-rose-950 text-rose-600 font-bold uppercase">
                              Closed
                            </span>
                          )}
                        </div>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">{grp.name}</h3>
                        <p className="text-[11px] text-slate-500 line-clamp-2">{grp.description}</p>
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-slate-500 pt-1">
                      <span>{grp.memberCount || 1} member{(grp.memberCount || 1) === 1 ? "" : "s"}</span>
                      {isMine ? (
                        <span className="text-emerald-600 dark:text-emerald-400 font-bold">Joined</span>
                      ) : mem?.status === "pending" ? (
                        <span className="text-amber-600 font-bold">Pending approval</span>
                      ) : null}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Group Workspace */}
          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl flex flex-col min-h-[540px] overflow-hidden">
            {!selectedGroup ? (
              <div className="flex-1 flex flex-col items-center justify-center p-12 text-center text-xs text-slate-500 space-y-2">
                <Users className="w-8 h-8 text-slate-400" />
                <p className="font-semibold text-slate-700 dark:text-slate-300">Select or create a study group</p>
                <p>Collaborate with classmates in real time with chat, files, and announcements.</p>
              </div>
            ) : (
              <>
                {/* Group Header */}
                <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {selectedGroup.profileImageUrl && isSafeHttpOrLocalUrl(selectedGroup.profileImageUrl) ? (
                      <img
                        src={selectedGroup.profileImageUrl}
                        alt={selectedGroup.name}
                        className="w-11 h-11 rounded-xl object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-xl bg-teal-100 dark:bg-teal-950 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
                        <Users className="w-5 h-5" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">{selectedGroup.name}</h2>
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold">
                          {selectedGroup.courseCode || selectedGroup.subject}
                        </span>
                        {selectedGroup.visibility === "private" && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                            Private
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 line-clamp-1">{selectedGroup.description}</p>
                      {(selectedGroup.topic || selectedGroup.examTarget || selectedGroup.nextSession) && (
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-slate-500 mt-0.5">
                          {selectedGroup.topic && <span>Topic: {selectedGroup.topic}</span>}
                          {selectedGroup.examTarget && <span>Exam: {selectedGroup.examTarget}</span>}
                          {selectedGroup.nextSession && (
                            <span className="flex items-center gap-0.5">
                              <Calendar className="w-3 h-3" /> {selectedGroup.nextSession}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {isActiveMember && !isGroupCreator ? (
                      <button
                        onClick={() => handleLeaveGroup(selectedGroup)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-rose-600 flex items-center gap-1"
                      >
                        <LogOut className="w-3.5 h-3.5" /> Leave
                      </button>
                    ) : !isActiveMember && !isPendingMember ? (
                      <button
                        onClick={() => handleJoinOrRequest(selectedGroup)}
                        className="px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold flex items-center gap-1"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        {selectedGroup.visibility === "private" ? "Request to Join" : "Join Group"}
                      </button>
                    ) : isPendingMember ? (
                      <span className="px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 text-xs font-bold">
                        Request Pending
                      </span>
                    ) : null}
                  </div>
                </div>

                {/* Private Gate */}
                {selectedGroup.visibility === "private" && !isActiveMember && !isGroupStaff ? (
                  <div className="flex-1 flex flex-col items-center justify-center p-10 text-center space-y-3">
                    <Lock className="w-8 h-8 text-amber-500" />
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">Private Study Group</h3>
                    <p className="text-xs text-slate-500 max-w-sm">
                      This group is private. Request membership so a group administrator can approve your access to chat, shared materials, and announcements.
                    </p>
                    {!isPendingMember && (
                      <button
                        onClick={() => handleJoinOrRequest(selectedGroup)}
                        className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold"
                      >
                        Request Membership
                      </button>
                    )}
                  </div>
                ) : (
                  <>
                    {/* Workspace Sub-tabs */}
                    <div className="px-4 pt-3 pb-2 border-b border-slate-100 dark:border-slate-800 flex flex-wrap gap-1">
                      {[
                        { id: "chat", label: "Chat", icon: MessageSquare },
                        { id: "materials", label: `Materials (${selectedGroup.materials?.length || 0})`, icon: FileText },
                        { id: "announcements", label: `Announcements (${announcements.length})`, icon: Megaphone },
                        { id: "members", label: `Members (${activeMembers.length || selectedGroup.memberCount || 1})${isGroupAdmin && pendingRequests.length > 0 ? ` · ${pendingRequests.length} req` : ""}`, icon: Users },
                        ...(isGroupAdmin ? [{ id: "settings", label: "Settings", icon: Settings }] : []),
                      ].map((t) => {
                        const Icon = t.icon;
                        return (
                          <button
                            key={t.id}
                            onClick={() => setDetailTab(t.id as GroupDetailTab)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 ${
                              detailTab === t.id
                                ? "bg-teal-600 text-white"
                                : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5" />
                            {t.label}
                          </button>
                        );
                      })}
                    </div>

                    {/* CHAT TAB */}
                    {detailTab === "chat" && (
                      <div className="flex-1 flex flex-col">
                        <div className="flex-1 p-4 space-y-2.5 overflow-y-auto max-h-[380px]">
                          {loadingMessages ? (
                            <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
                              <Loader2 className="w-4 h-4 animate-spin" /> Loading group chat...
                            </div>
                          ) : messages.length === 0 ? (
                            <div className="py-12 text-center text-xs text-slate-500 space-y-2">
                              <MessageSquare className="w-6 h-6 text-slate-400 mx-auto" />
                              <p>No messages yet. Start a study discussion!</p>
                            </div>
                          ) : (
                            messages.map((m) => {
                              const isImg =
                                Boolean(m.attachmentUrl) &&
                                (m.attachmentType === "image" || /\.(png|jpe?g|gif|webp)$/i.test(m.attachmentUrl || ""));
                              return (
                                <div
                                  key={m.id}
                                  className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                                    m.flagged
                                      ? "bg-amber-50/70 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800"
                                      : "bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700"
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-bold text-slate-900 dark:text-white">{m.authorName}</span>
                                      {m.authorRole && m.authorRole !== "member" && (
                                        <span className="px-1.5 py-0.5 rounded bg-teal-100 dark:bg-teal-950 text-teal-700 dark:text-teal-300 text-[9px] font-bold uppercase">
                                          {m.authorRole}
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-2 text-[10px]">
                                      <span className="text-slate-400">{new Date(m.createdAt).toLocaleString()}</span>
                                      <button
                                        onClick={() => setReplyTo(m)}
                                        className="text-slate-400 hover:text-teal-600"
                                        title="Reply"
                                      >
                                        <Reply className="w-3 h-3" />
                                      </button>
                                      {m.authorId === firebaseUser?.uid && (
                                        <button
                                          onClick={() => {
                                            setEditingMsgId(m.id);
                                            setEditingMsgText(m.text);
                                          }}
                                          className="text-slate-400 hover:text-teal-600"
                                          title="Edit message"
                                        >
                                          <Edit3 className="w-3 h-3" />
                                        </button>
                                      )}
                                      <button
                                        onClick={async () => {
                                          try {
                                            await flagGroupMessage(selectedGroup.id, m.id);
                                            flash("Message flagged for moderation.");
                                          } catch (err: any) {
                                            setErrorMsg(err?.message || "Could not report message.");
                                          }
                                        }}
                                        disabled={m.flagged}
                                        className={m.flagged ? "text-amber-600 font-semibold" : "text-slate-400 hover:text-amber-600"}
                                        title="Report message"
                                      >
                                        <Flag className="w-3 h-3" />
                                      </button>
                                      {(isGroupStaff || m.authorId === firebaseUser?.uid) && (
                                        <button
                                          onClick={async () => {
                                            try {
                                              await deleteGroupMessage(selectedGroup.id, m.id);
                                            } catch (err: any) {
                                              setErrorMsg(err?.message || "Could not delete message.");
                                            }
                                          }}
                                          className="text-slate-400 hover:text-rose-600"
                                          title="Delete message"
                                        >
                                          <Trash2 className="w-3 h-3" />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                  {m.replyToPreview && (
                                    <div className="px-2 py-1 rounded bg-white/70 dark:bg-slate-900/60 border-l-2 border-teal-500 text-[11px] text-slate-500">
                                      <strong>{m.replyToSender}:</strong> {m.replyToPreview}
                                    </div>
                                  )}
                                  {m.attachmentUrl && isSafeHttpOrLocalUrl(m.attachmentUrl) && (
                                    isImg ? (
                                      <a href={m.attachmentUrl} target="_blank" rel="noopener noreferrer">
                                        <img
                                          src={m.attachmentUrl}
                                          alt={m.attachmentName || "Attachment"}
                                          className="rounded-lg max-h-48 object-cover border border-slate-200 dark:border-slate-700"
                                        />
                                      </a>
                                    ) : (
                                      <a
                                        href={m.attachmentUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-teal-600 font-semibold text-[11px]"
                                      >
                                        <FileText className="w-3.5 h-3.5" />
                                        {m.attachmentName || "Attachment"}
                                      </a>
                                    )
                                  )}
                                  {editingMsgId === m.id ? (
                                    <div className="flex gap-1.5">
                                      <input
                                        value={editingMsgText}
                                        onChange={(e) => setEditingMsgText(e.target.value)}
                                        className="flex-1 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs"
                                      />
                                      <button
                                        onClick={async () => {
                                          if (!editingMsgText.trim()) return;
                                          try {
                                            await updateGroupMessageText(selectedGroup.id, m.id, editingMsgText);
                                            setEditingMsgId(null);
                                          } catch (err: any) {
                                            setErrorMsg(err?.message || "Could not update message.");
                                          }
                                        }}
                                        className="px-2.5 py-1 rounded-lg bg-teal-600 text-white text-[10px] font-bold"
                                      >
                                        Save
                                      </button>
                                      <button
                                        onClick={() => setEditingMsgId(null)}
                                        className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 text-[10px] font-bold"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  ) : (
                                    <p className="text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                                      {m.text}
                                      {m.edited && <span className="ml-1.5 text-[10px] text-slate-400">(edited)</span>}
                                    </p>
                                  )}
                                </div>
                              );
                            })
                          )}
                        </div>
                        <form onSubmit={handleSendMessage} className="p-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                          {replyTo && (
                            <div className="flex items-center justify-between px-3 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px]">
                              <span className="truncate">Replying to <strong>{replyTo.authorName}</strong>: {replyTo.text}</span>
                              <button type="button" onClick={() => setReplyTo(null)}><X className="w-3 h-3" /></button>
                            </div>
                          )}
                          {pendingAttachment && (
                            <div className="flex items-center justify-between px-3 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/40 text-[11px]">
                              <span className="truncate font-semibold text-teal-700 dark:text-teal-300">Attached: {pendingAttachment.name}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  deleteCommunityAttachment(pendingAttachment.storedFileName).catch(() => {});
                                  setPendingAttachment(null);
                                }}
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          )}
                          <div className="flex items-center gap-2">
                            <input
                              ref={chatFileRef}
                              type="file"
                              accept="image/*,.pdf,.doc,.docx,.ppt,.pptx,.txt,.csv,.xlsx"
                              className="hidden"
                              onChange={handleUploadChatAttachment}
                            />
                            <button
                              type="button"
                              disabled={uploadingChatFile || (selectedGroup.status === "closed" && !isGroupStaff)}
                              onClick={() => chatFileRef.current?.click()}
                              className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                              title="Attach file"
                            >
                              {uploadingChatFile ? <Loader2 className="w-4 h-4 animate-spin" /> : <Paperclip className="w-4 h-4" />}
                            </button>
                            <input
                              type="text"
                              disabled={selectedGroup.status === "closed" && !isGroupStaff}
                              value={messageText}
                              onChange={(e) => setMessageText(e.target.value)}
                              placeholder={
                                selectedGroup.status === "closed" && !isGroupStaff
                                  ? "Group chat is closed."
                                  : "Post a study question or insight..."
                              }
                              className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                            />
                            <button
                              type="submit"
                              disabled={sending || (!messageText.trim() && !pendingAttachment)}
                              className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1"
                            >
                              {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                              <span>Send</span>
                            </button>
                          </div>
                        </form>
                      </div>
                    )}

                    {/* MATERIALS TAB */}
                    {detailTab === "materials" && (
                      <div className="p-4 space-y-3 text-xs flex-1 overflow-y-auto">
                        <div className="flex items-center justify-between">
                          <h3 className="font-bold text-slate-900 dark:text-white">Shared Study Materials</h3>
                          {(isActiveMember || isGroupStaff) && (
                            <>
                              <input ref={matFileRef} type="file" className="hidden" onChange={handleUploadGroupMaterial} />
                              <button
                                disabled={uploadingMat}
                                onClick={() => matFileRef.current?.click()}
                                className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-bold flex items-center gap-1"
                              >
                                {uploadingMat ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                                Upload Document
                              </button>
                            </>
                          )}
                        </div>
                        {!selectedGroup.materials || selectedGroup.materials.length === 0 ? (
                          <p className="py-10 text-center text-slate-500">No shared documents yet. Upload lecture notes or practice sheets.</p>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {selectedGroup.materials.map((mat) => (
                              <div key={mat.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="font-semibold truncate">{mat.fileName}</div>
                                  <div className="text-[10px] text-slate-500">
                                    {((mat.sizeBytes || 0) / 1024).toFixed(0)} KB · {mat.uploadedAt ? new Date(mat.uploadedAt).toLocaleDateString() : ""}
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  {isSafeHttpOrLocalUrl(mat.fileUrl) && (
                                    <a href={mat.fileUrl} target="_blank" rel="noopener noreferrer" className="text-teal-600 font-bold hover:underline">
                                      Open
                                    </a>
                                  )}
                                  {(isGroupStaff || mat.uploadedBy === firebaseUser?.uid) && (
                                    <button
                                      onClick={async () => {
                                        try {
                                          if (mat.storedFileName) deleteCommunityAttachment(mat.storedFileName).catch(() => {});
                                          await updateStudyGroup(selectedGroup.id, {
                                            materials: (selectedGroup.materials || []).filter((x) => x.id !== mat.id),
                                          });
                                        } catch (err: any) {
                                          setErrorMsg(err?.message || "Could not remove material.");
                                        }
                                      }}
                                      className="text-rose-500"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* ANNOUNCEMENTS TAB */}
                    {detailTab === "announcements" && (
                      <div className="p-4 space-y-4 text-xs flex-1 overflow-y-auto">
                        {isGroupStaff && (
                          <form onSubmit={handlePublishAnnouncement} className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                            <input
                              type="text"
                              required
                              value={annTitle}
                              onChange={(e) => setAnnTitle(e.target.value)}
                              placeholder="Announcement title"
                              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                            />
                            <textarea
                              rows={2}
                              required
                              value={annBody}
                              onChange={(e) => setAnnBody(e.target.value)}
                              placeholder="Important update for all group members..."
                              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                            />
                            <div className="flex gap-2">
                              <button
                                type="submit"
                                disabled={postingAnn}
                                className="px-3.5 py-1.5 rounded-lg bg-teal-600 text-white font-bold flex items-center gap-1"
                              >
                                {postingAnn && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                {editingAnnId ? "Update Announcement" : "Publish & Notify Members"}
                              </button>
                              {editingAnnId && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingAnnId(null);
                                    setAnnTitle("");
                                    setAnnBody("");
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 font-bold"
                                >
                                  Cancel
                                </button>
                              )}
                            </div>
                          </form>
                        )}
                        {announcements.length === 0 ? (
                          <p className="py-8 text-center text-slate-500">No group announcements yet.</p>
                        ) : (
                          <div className="space-y-2.5">
                            {announcements.map((a) => (
                              <div key={a.id} className="p-3.5 rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/40 dark:bg-indigo-950/20 space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <h4 className="font-bold text-slate-900 dark:text-white">{a.title}</h4>
                                  <div className="flex items-center gap-2">
                                    <span className="text-[10px] text-slate-400">{new Date(a.createdAt).toLocaleString()}</span>
                                    {isGroupStaff && (
                                      <button
                                        onClick={() => {
                                          setEditingAnnId(a.id);
                                          setAnnTitle(a.title);
                                          setAnnBody(a.body);
                                        }}
                                        className="text-teal-600"
                                        title="Edit announcement"
                                      >
                                        <Edit3 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                    {isGroupStaff && (
                                      <button
                                        onClick={async () => {
                                          try {
                                            await deleteGroupAnnouncement(selectedGroup.id, a.id);
                                          } catch (err: any) {
                                            setErrorMsg(err?.message || "Could not delete announcement.");
                                          }
                                        }}
                                        className="text-rose-500"
                                        title="Delete announcement"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                                <p className="text-slate-700 dark:text-slate-300 whitespace-pre-wrap">{a.body}</p>
                                <p className="text-[10px] text-slate-500">Posted by {a.authorName}</p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* MEMBERS TAB */}
                    {detailTab === "members" && (
                      <div className="p-4 space-y-4 text-xs flex-1 overflow-y-auto">
                        {/* Pending Requests (Group Admin Only) */}
                        {isGroupAdmin && pendingRequests.length > 0 && (
                          <div className="space-y-2">
                            <h4 className="font-bold text-amber-700 dark:text-amber-300">
                              Pending Join Requests ({pendingRequests.length})
                            </h4>
                            {pendingRequests.map((req) => (
                              <div key={req.id} className="p-2.5 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-950/20 flex items-center justify-between gap-2">
                                <span className="font-semibold">{req.userName}</span>
                                <div className="flex gap-1.5">
                                  <button onClick={() => handleApproveMember(req)} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold flex items-center gap-1">
                                    <Check className="w-3 h-3" /> Approve
                                  </button>
                                  <button onClick={() => handleRemoveMember(req)} className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 font-bold">
                                    Decline
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Active Member List */}
                        <div className="space-y-2">
                          <h4 className="font-bold text-slate-900 dark:text-white">Members ({activeMembers.length})</h4>
                          {activeMembers.length === 0 ? (
                            <p className="text-slate-500">Creator: {selectedGroup.creatorName || "Group Admin"}</p>
                          ) : (
                            activeMembers.map((m) => (
                              <div key={m.id} className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-slate-900 dark:text-white">{m.userName}</span>
                                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                    m.role === "admin"
                                      ? "bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300"
                                      : m.role === "moderator"
                                        ? "bg-teal-100 dark:bg-teal-950 text-teal-700 dark:text-teal-300"
                                        : "bg-slate-100 dark:bg-slate-800 text-slate-500"
                                  }`}>
                                    {m.role}
                                  </span>
                                </div>
                                {isGroupAdmin && m.userId !== selectedGroup.creatorId && m.userId !== firebaseUser?.uid && (
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      onClick={() => handleToggleModerator(m)}
                                      className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold flex items-center gap-1 hover:bg-slate-50 dark:hover:bg-slate-800"
                                    >
                                      <Shield className="w-3 h-3 text-teal-600" />
                                      {m.role === "moderator" ? "Remove Mod" : "Make Mod"}
                                    </button>
                                    <button
                                      onClick={() => handleRemoveMember(m)}
                                      className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-800 text-rose-600"
                                      title="Remove member"
                                    >
                                      <UserMinus className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                )}
                              </div>
                            ))
                          )}
                        </div>

                        {/* Invite Students */}
                        {(isActiveMember || isGroupStaff) && publicProfiles.length > 0 && (
                          <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-3">
                            <h4 className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                              <UserPlus className="w-4 h-4 text-teal-600" /> Invite Students
                            </h4>
                            <input
                              type="text"
                              value={inviteQuery}
                              onChange={(e) => setInviteQuery(e.target.value)}
                              placeholder="Search students to invite..."
                              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                            />
                            <div className="max-h-44 overflow-y-auto space-y-1.5">
                              {invitableStudents.slice(0, 12).map((s) => (
                                <div key={s.id} className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                                  <div className="min-w-0">
                                    <div className="font-semibold truncate">{s.fullName}</div>
                                    <div className="text-[10px] text-slate-500 truncate">{s.department || "Student"}</div>
                                  </div>
                                  <button
                                    disabled={invitingUid === s.id}
                                    onClick={() => handleInviteStudent(s)}
                                    className="px-2.5 py-1 rounded-lg bg-teal-600 text-white font-bold shrink-0"
                                  >
                                    {invitingUid === s.id ? "Sending..." : "Invite"}
                                  </button>
                                </div>
                              ))}
                              {invitableStudents.length === 0 && (
                                <p className="text-slate-500 text-[11px] py-2">No other students available to invite.</p>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* SETTINGS TAB (Group Admin Only) */}
                    {detailTab === "settings" && isGroupAdmin && (
                      <form onSubmit={handleSaveSettings} className="p-4 space-y-3 text-xs flex-1 overflow-y-auto">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <label className="space-y-1">
                            <span className="font-semibold">Group Name</span>
                            <input type="text" required value={editName} onChange={(e) => setEditName(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                          </label>
                          <label className="space-y-1">
                            <span className="font-semibold">Course Code</span>
                            <select value={editCourse} onChange={(e) => setEditCourse(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                              <option value="">General</option>
                              {courses.map((c) => (
                                <option key={c.id} value={c.code}>{c.code} — {c.title}</option>
                              ))}
                            </select>
                          </label>
                          <label className="space-y-1">
                            <span className="font-semibold">Topic Focus</span>
                            <input type="text" value={editTopic} onChange={(e) => setEditTopic(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                          </label>
                          <label className="space-y-1">
                            <span className="font-semibold">Exam Target</span>
                            <input type="text" value={editExam} onChange={(e) => setEditExam(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                          </label>
                          <label className="space-y-1">
                            <span className="font-semibold">Visibility</span>
                            <select value={editVisibility} onChange={(e) => setEditVisibility(e.target.value as "public" | "private")} className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                              <option value="public">Public</option>
                              <option value="private">Private (approval required)</option>
                            </select>
                          </label>
                          <label className="space-y-1">
                            <span className="font-semibold">Next Session</span>
                            <input type="text" value={editNextSession} onChange={(e) => setEditNextSession(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                          </label>
                        </div>
                        <label className="block space-y-1">
                          <span className="font-semibold">Description</span>
                          <textarea rows={2} required value={editDesc} onChange={(e) => setEditDesc(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                        </label>
                        <div className="flex flex-wrap items-center gap-2">
                          <input ref={editImgRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleUploadImage(f, "edit"); }} />
                          <button type="button" disabled={uploadingEditImg} onClick={() => editImgRef.current?.click()} className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold flex items-center gap-1 disabled:opacity-50">
                            {uploadingEditImg ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                            {uploadingEditImg ? "Uploading..." : "Update Group Image"}
                          </button>
                          <button type="submit" disabled={savingSettings} className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-bold flex items-center gap-1">
                            {savingSettings && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                            Save Changes
                          </button>
                        </div>
                        {(isGroupCreator || isAdmin) && activeMembers.filter((m) => m.userId !== selectedGroup.creatorId).length > 0 && (
                          <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-2">
                            <h4 className="font-bold text-slate-900 dark:text-white">Transfer Ownership</h4>
                            <div className="flex flex-wrap gap-2">
                              <select
                                value={transferTargetId}
                                onChange={(e) => setTransferTargetId(e.target.value)}
                                className="flex-1 min-w-[180px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                              >
                                <option value="">Select new owner...</option>
                                {activeMembers
                                  .filter((m) => m.userId !== selectedGroup.creatorId)
                                  .map((m) => (
                                    <option key={m.id} value={m.userId}>
                                      {m.userName} ({m.role})
                                    </option>
                                  ))}
                              </select>
                              <button
                                type="button"
                                disabled={!transferTargetId}
                                onClick={async () => {
                                  const target = activeMembers.find((m) => m.userId === transferTargetId);
                                  if (!target) return;
                                  try {
                                    await transferGroupOwnership(
                                      selectedGroup.id,
                                      selectedGroup.creatorId,
                                      target.userId,
                                      target.userName
                                    );
                                    setTransferTargetId("");
                                    flash(`Ownership transferred to ${target.userName}.`);
                                  } catch (err: any) {
                                    setErrorMsg(err?.message || "Could not transfer ownership.");
                                  }
                                }}
                                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold"
                              >
                                Transfer
                              </button>
                            </div>
                          </div>
                        )}
                        <div className="border-t border-slate-100 dark:border-slate-800 pt-3 flex flex-wrap gap-2">
                          <button type="button" onClick={handleToggleClosed} className="px-3 py-2 rounded-xl border border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300 font-bold">
                            {selectedGroup.status === "closed" ? "Reopen Group" : "Close Group"}
                          </button>
                          {confirmDelete ? (
                            <div className="flex items-center gap-1.5">
                              <button type="button" onClick={handleDeleteGroup} className="px-3 py-2 rounded-xl bg-rose-600 text-white font-bold">
                                Confirm Delete
                              </button>
                              <button type="button" onClick={() => setConfirmDelete(false)} className="px-3 py-2 rounded-xl bg-slate-200 dark:bg-slate-700 font-bold">
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button type="button" onClick={() => setConfirmDelete(true)} className="px-3 py-2 rounded-xl border border-rose-300 dark:border-rose-800 text-rose-600 font-bold">
                              Delete Group
                            </button>
                          )}
                        </div>
                      </form>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
