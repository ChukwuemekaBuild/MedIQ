import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Ban,
  Check,
  CheckCheck,
  Edit3,
  FileText,
  Flag,
  Loader2,
  Mail,
  Paperclip,
  Reply,
  Search,
  Send,
  Trash2,
  User,
  X,
} from "lucide-react";
import { useFirebase } from "../../contexts/FirebaseContext";
import {
  createNotification,
  createOrGetDmThread,
  deleteCommunityAttachment,
  deleteDmMessage,
  deleteDmThread,
  isSafeHttpOrLocalUrl,
  makeDocId,
  markDmThreadRead,
  sendDmMessage,
  subscribeDmMessages,
  subscribeDmThreads,
  updateDmMessageText,
  uploadCommunityAttachment,
} from "../../services/firestoreService";
import { DirectMessage, DirectMessageThread, PlatformConfig } from "../../types";

export interface ChatPublicProfile {
  id: string;
  fullName: string;
  department?: string;
  levelOrYear?: string;
  institution?: string;
}

interface PrivateChatPanelProps {
  publicProfiles: ChatPublicProfile[];
  platformConfig: PlatformConfig;
  blockedIds: string[];
  onToggleBlock: (targetId: string) => void;
  onReportMessage: (msg: DirectMessage, threadId: string) => void;
  /** Optional peer selected from elsewhere in Community (e.g., Discussions) */
  initialPeer?: { id: string; fullName: string } | null;
  onClearInitialPeer?: () => void;
  onUnreadTotalChange?: (count: number) => void;
}

export const PrivateChatPanel: React.FC<PrivateChatPanelProps> = ({
  publicProfiles,
  platformConfig,
  blockedIds,
  onToggleBlock,
  onReportMessage,
  initialPeer,
  onClearInitialPeer,
  onUnreadTotalChange,
}) => {
  const { firebaseUser, profile, isAdmin, isModerator } = useFirebase();
  const [threads, setThreads] = useState<DirectMessageThread[]>([]);
  const [selectedThread, setSelectedThread] = useState<DirectMessageThread | null>(null);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [showDirectory, setShowDirectory] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  // Composer state
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<DirectMessage | null>(null);
  const [pendingAttachment, setPendingAttachment] = useState<{
    name: string;
    storedFileName: string;
    url: string;
    mimeType: string;
    sizeBytes: number;
  } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingMsgText, setEditingMsgText] = useState("");
  const [confirmDeleteThread, setConfirmDeleteThread] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Subscribe to DM threads in real-time
  useEffect(() => {
    if (!firebaseUser) {
      setThreads([]);
      setSelectedThread(null);
      setLoadingThreads(false);
      onUnreadTotalChange?.(0);
      return;
    }
    setLoadingThreads(true);
    const unsub = subscribeDmThreads(
      firebaseUser.uid,
      (list) => {
        setThreads(list);
        setLoadingThreads(false);
        const totalUnread = list.reduce(
          (acc, t) => acc + Math.max(0, Number(t.unreadCounts?.[firebaseUser.uid] || 0)),
          0
        );
        onUnreadTotalChange?.(totalUnread);
      },
      (err) => {
        setErrorMsg(err?.message || "Failed to sync conversations.");
        setLoadingThreads(false);
      }
    );
    return () => unsub();
  }, [firebaseUser]);

  // Keep selectedThread synced with latest thread doc
  useEffect(() => {
    if (!selectedThread) return;
    const latest = threads.find((t) => t.id === selectedThread.id);
    if (latest) setSelectedThread(latest);
  }, [threads]);

  // Open chat if parent requested a peer
  useEffect(() => {
    if (!initialPeer || !firebaseUser) return;
    startThreadWith(initialPeer.id, initialPeer.fullName).finally(() => onClearInitialPeer?.());
  }, [initialPeer, firebaseUser]);

  // Subscribe to active thread messages in real-time
  useEffect(() => {
    if (!selectedThread || !firebaseUser) {
      setMessages([]);
      return;
    }
    setLoadingMessages(true);
    const unsub = subscribeDmMessages(
      selectedThread.id,
      (list) => {
        setMessages(list);
        setLoadingMessages(false);
        markDmThreadRead(selectedThread.id, firebaseUser.uid, list).catch(() => {});
      },
      (err) => {
        setErrorMsg(err?.message || "Failed to sync messages.");
        setLoadingMessages(false);
      }
    );
    return () => unsub();
  }, [selectedThread?.id, firebaseUser?.uid]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  const startThreadWith = async (peerId: string, peerName: string) => {
    if (!firebaseUser || peerId === firebaseUser.uid) return;
    if (blockedIds.includes(peerId)) {
      setErrorMsg("Unblock this student before sending a message.");
      return;
    }
    const pair = [firebaseUser.uid, peerId].sort();
    const threadId = `dm_${pair[0]}_${pair[1]}`;
    const existing = threads.find((t) => t.id === threadId);
    if (existing) {
      setSelectedThread(existing);
      setShowDirectory(false);
      return;
    }
    const now = new Date().toISOString();
    const thread: DirectMessageThread = {
      id: threadId,
      participants: pair,
      participantNames: {
        [firebaseUser.uid]: profile?.fullName || firebaseUser.displayName || "Student",
        [peerId]: peerName || "Student",
      },
      lastMessage: "",
      lastMessageAt: now,
      unreadCounts: { [firebaseUser.uid]: 0, [peerId]: 0 },
      createdAt: now,
    };
    try {
      await createOrGetDmThread(thread);
      setSelectedThread(thread);
      setShowDirectory(false);
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not start conversation.");
    }
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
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
      setErrorMsg(err?.message || "Failed to upload attachment.");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !selectedThread) return;
    if (!text.trim() && !pendingAttachment) return;
    const peerId = selectedThread.participants.find((p) => p !== firebaseUser.uid);
    if (peerId && blockedIds.includes(peerId)) {
      setErrorMsg("Unblock this user before sending messages.");
      return;
    }
    setSending(true);
    setErrorMsg("");
    try {
      const now = new Date().toISOString();
      const isImg = Boolean(pendingAttachment?.mimeType?.startsWith("image/"));
      const msg: DirectMessage = {
        id: makeDocId("dm"),
        threadId: selectedThread.id,
        senderId: firebaseUser.uid,
        senderName: profile?.fullName || firebaseUser.displayName || "Student",
        text: text.trim() || (pendingAttachment ? `Shared a file: ${pendingAttachment.name}` : ""),
        createdAt: now,
        readBy: [firebaseUser.uid],
        ...(replyTo
          ? {
              replyToId: replyTo.id,
              replyToPreview: replyTo.text.slice(0, 120),
              replyToSender: replyTo.senderName,
            }
          : {}),
        ...(pendingAttachment
          ? {
              attachmentUrl: pendingAttachment.url,
              attachmentName: pendingAttachment.name,
              attachmentType: isImg ? "image" : "file",
              attachmentMime: pendingAttachment.mimeType,
            }
          : {}),
      };
      const prevPeerUnread = peerId ? Number(selectedThread.unreadCounts?.[peerId] || 0) : 0;
      await sendDmMessage(selectedThread.id, msg, peerId);

      // Avoid spamming notifications for every single rapid chat bubble
      if (peerId && prevPeerUnread === 0) {
        createNotification({
          id: makeDocId("notif"),
          userId: peerId,
          title: `New message from ${msg.senderName}`,
          message: msg.text.slice(0, 120),
          type: "message",
          read: false,
          createdAt: now,
        });
      }

      setText("");
      setReplyTo(null);
      setPendingAttachment(null);
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to send message.");
    } finally {
      setSending(false);
    }
  };

  const filteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter((t) => {
      const peerId = t.participants.find((p) => p !== firebaseUser?.uid) || "";
      const peerName = (t.participantNames?.[peerId] || "Student").toLowerCase();
      return peerName.includes(q) || (t.lastMessage || "").toLowerCase().includes(q);
    });
  }, [threads, searchQuery, firebaseUser?.uid]);

  const filteredDirectory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return publicProfiles.filter((p) => {
      if (p.id === firebaseUser?.uid) return false;
      if (!q) return true;
      return `${p.fullName} ${p.department || ""} ${p.institution || ""}`.toLowerCase().includes(q);
    });
  }, [publicProfiles, searchQuery, firebaseUser?.uid]);

  if (!platformConfig.allowPrivateMessaging && !isAdmin && !isModerator) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-2">
        <Mail className="w-8 h-8 text-slate-400 mx-auto" />
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">Private Messaging Disabled</h3>
        <p className="text-xs text-slate-500">An administrator has temporarily paused private student messaging.</p>
      </div>
    );
  }

  const activePeerId = selectedThread?.participants.find((p) => p !== firebaseUser?.uid) || "";
  const activePeerName = activePeerId ? selectedThread?.participantNames?.[activePeerId] || "Student" : "Student";
  const isActivePeerBlocked = Boolean(activePeerId && blockedIds.includes(activePeerId));

  return (
    <div className="space-y-3">
      {errorMsg && (
        <div className="rounded-xl px-4 py-2.5 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span className="flex-1">{errorMsg}</span>
          <button onClick={() => setErrorMsg("")}><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[540px]">
        {/* Left sidebar: conversations + directory */}
        <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex flex-col space-y-3">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={showDirectory ? "Find a student..." : "Search chats..."}
                className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
              />
            </div>
            <button
              onClick={() => setShowDirectory((v) => !v)}
              className={`px-3 py-2 rounded-xl text-xs font-bold shrink-0 ${
                showDirectory
                  ? "bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-white"
                  : "bg-teal-600 text-white hover:bg-teal-500"
              }`}
            >
              {showDirectory ? "Chats" : "New"}
            </button>
          </div>

          <div className="flex-1 overflow-y-auto space-y-1.5 max-h-[440px]">
            {showDirectory ? (
              filteredDirectory.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8">No matching students found.</p>
              ) : (
                filteredDirectory.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => startThreadWith(p.id, p.fullName)}
                    className="w-full text-left p-2.5 rounded-xl border border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center gap-2.5"
                  >
                    <div className="w-8 h-8 rounded-full bg-teal-100 dark:bg-teal-950 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
                      <User className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{p.fullName}</div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {[p.department, p.levelOrYear].filter(Boolean).join(" · ") || "Student"}
                      </div>
                    </div>
                  </button>
                ))
              )
            ) : loadingThreads ? (
              <div className="py-10 text-center">
                <Loader2 className="w-5 h-5 animate-spin mx-auto text-teal-600" />
              </div>
            ) : filteredThreads.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500 space-y-2">
                <Mail className="w-6 h-6 text-slate-400 mx-auto" />
                <p>No conversations yet.</p>
                <button
                  onClick={() => setShowDirectory(true)}
                  className="text-teal-600 dark:text-teal-400 font-bold hover:underline"
                >
                  Start a chat with a classmate
                </button>
              </div>
            ) : (
              filteredThreads.map((t) => {
                const peerId = t.participants.find((p) => p !== firebaseUser?.uid) || "";
                const peerName = t.participantNames?.[peerId] || "Student";
                const unread = firebaseUser ? Math.max(0, Number(t.unreadCounts?.[firebaseUser.uid] || 0)) : 0;
                const active = selectedThread?.id === t.id;
                return (
                  <button
                    key={t.id}
                    onClick={() => setSelectedThread(t)}
                    className={`w-full text-left p-3 rounded-xl border transition-colors flex items-center justify-between gap-2 ${
                      active
                        ? "bg-teal-50 dark:bg-teal-950/40 border-teal-500"
                        : "border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-slate-900 dark:text-white truncate">{peerName}</span>
                        {blockedIds.includes(peerId) && (
                          <span className="text-[9px] px-1 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-600 font-bold">
                            Blocked
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 truncate mt-0.5">
                        {t.lastMessage || "No messages yet"}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      {t.lastMessageAt && (
                        <span className="text-[10px] text-slate-400">
                          {new Date(t.lastMessageAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                        </span>
                      )}
                      {unread > 0 && (
                        <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-teal-600 text-white text-[10px] font-bold flex items-center justify-center">
                          {unread}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right panel: Active conversation */}
        <div className="lg:col-span-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden">
          {!selectedThread ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-10 text-slate-500 space-y-2">
              <Mail className="w-8 h-8 text-slate-400" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">Select a conversation</p>
              <p className="text-xs">Messages sync in real time with read receipts and file attachments.</p>
            </div>
          ) : (
            <>
              {/* Thread header */}
              <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-teal-100 dark:bg-teal-950 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
                    <User className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">{activePeerName}</h3>
                    <p className="text-[10px] text-slate-500">
                      {isActivePeerBlocked ? "Blocked student" : "Private academic conversation"}
                    </p>
                  </div>
                </div>
                {activePeerId && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => onToggleBlock(activePeerId)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 border ${
                        isActivePeerBlocked
                          ? "border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300"
                          : "border-rose-200 dark:border-rose-800 text-rose-600"
                      }`}
                    >
                      <Ban className="w-3.5 h-3.5" />
                      {isActivePeerBlocked ? "Unblock" : "Block"}
                    </button>
                    {confirmDeleteThread ? (
                      <div className="flex items-center gap-1">
                        <button
                          onClick={async () => {
                            try {
                              await deleteDmThread(selectedThread.id);
                              setSelectedThread(null);
                              setConfirmDeleteThread(false);
                            } catch (err: any) {
                              setErrorMsg(err?.message || "Could not delete conversation.");
                            }
                          }}
                          className="px-2 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-bold"
                        >
                          Delete
                        </button>
                        <button
                          onClick={() => setConfirmDeleteThread(false)}
                          className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 text-[10px] font-bold"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setConfirmDeleteThread(true)}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600"
                        title="Delete conversation"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Messages */}
              <div className="flex-1 p-4 space-y-2.5 overflow-y-auto max-h-[380px] bg-slate-50/40 dark:bg-slate-950/30">
                {loadingMessages ? (
                  <div className="py-12 text-center">
                    <Loader2 className="w-5 h-5 animate-spin mx-auto text-teal-600" />
                  </div>
                ) : messages.length === 0 ? (
                  <p className="py-12 text-center text-xs text-slate-500">
                    Say hello to start your study conversation!
                  </p>
                ) : (
                  messages.map((m) => {
                    const isMine = m.senderId === firebaseUser?.uid;
                    const readByPeer = Boolean(
                      isMine && activePeerId && Array.isArray(m.readBy) && m.readBy.includes(activePeerId)
                    );
                    const isImage =
                      Boolean(m.attachmentUrl) &&
                      (m.attachmentType === "image" ||
                        m.attachmentMime?.startsWith("image/") ||
                        /\.(png|jpe?g|gif|webp)$/i.test(m.attachmentUrl || ""));
                    return (
                      <div key={m.id} className={`flex ${isMine ? "justify-end" : "justify-start"}`}>
                        <div
                          className={`group max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs space-y-1.5 shadow-sm ${
                            isMine
                              ? "bg-teal-600 text-white rounded-br-sm"
                              : "bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-bl-sm"
                          }`}
                        >
                          {m.replyToPreview && (
                            <div
                              className={`px-2 py-1 rounded-lg border-l-2 text-[11px] ${
                                isMine
                                  ? "bg-teal-700/60 border-teal-200 text-teal-50"
                                  : "bg-slate-100 dark:bg-slate-700 border-teal-500 text-slate-600 dark:text-slate-300"
                              }`}
                            >
                              <span className="font-bold">{m.replyToSender || "Message"}: </span>
                              <span className="line-clamp-2">{m.replyToPreview}</span>
                            </div>
                          )}

                          {m.attachmentUrl && isSafeHttpOrLocalUrl(m.attachmentUrl) && (
                            <div className="space-y-1">
                              {isImage ? (
                                <a href={m.attachmentUrl} target="_blank" rel="noopener noreferrer">
                                  <img
                                    src={m.attachmentUrl}
                                    alt={m.attachmentName || "Attachment"}
                                    className="rounded-xl max-h-52 object-cover border border-white/20"
                                  />
                                </a>
                              ) : (
                                <a
                                  href={m.attachmentUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-[11px] font-semibold ${
                                    isMine
                                      ? "bg-teal-700/60 border-teal-400/40 text-white"
                                      : "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-teal-700 dark:text-teal-300"
                                  }`}
                                >
                                  <FileText className="w-4 h-4 shrink-0" />
                                  <span className="truncate">{m.attachmentName || "Download file"}</span>
                                </a>
                              )}
                            </div>
                          )}

                          {editingMsgId === m.id ? (
                            <div className="space-y-1.5 min-w-[200px]">
                              <input
                                value={editingMsgText}
                                onChange={(e) => setEditingMsgText(e.target.value)}
                                className="w-full px-2 py-1 rounded-lg bg-white text-slate-900 text-xs"
                              />
                              <div className="flex justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (!editingMsgText.trim()) return;
                                    try {
                                      await updateDmMessageText(selectedThread.id, m.id, editingMsgText);
                                      setEditingMsgId(null);
                                    } catch (err: any) {
                                      setErrorMsg(err?.message || "Could not update message.");
                                    }
                                  }}
                                  className="px-2 py-0.5 rounded bg-emerald-500 text-white text-[10px] font-bold"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingMsgId(null)}
                                  className="px-2 py-0.5 rounded bg-white/20 text-white text-[10px] font-bold"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            m.text && (
                              <p className="whitespace-pre-wrap leading-relaxed">
                                {m.text}
                                {m.edited && <span className="ml-1.5 text-[10px] opacity-75">(edited)</span>}
                              </p>
                            )
                          )}

                          <div
                            className={`flex items-center justify-end gap-2 text-[10px] ${
                              isMine ? "text-teal-100" : "text-slate-400"
                            }`}
                          >
                            <span>
                              {new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                            </span>
                            {isMine &&
                              (readByPeer ? (
                                <CheckCheck className="w-3.5 h-3.5 text-emerald-200" aria-label="Read" />
                              ) : (
                                <Check className="w-3 h-3 opacity-80" aria-label="Sent" />
                              ))}
                            <button
                              type="button"
                              onClick={() => setReplyTo(m)}
                              className="opacity-70 hover:opacity-100"
                              title="Reply"
                            >
                              <Reply className="w-3 h-3" />
                            </button>
                            {isMine && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMsgId(m.id);
                                  setEditingMsgText(m.text);
                                }}
                                className="opacity-70 hover:opacity-100"
                                title="Edit message"
                              >
                                <Edit3 className="w-3 h-3" />
                              </button>
                            )}
                            {isMine ? (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await deleteDmMessage(selectedThread.id, m.id);
                                  } catch (err: any) {
                                    setErrorMsg(err?.message || "Could not delete message.");
                                  }
                                }}
                                className="opacity-70 hover:opacity-100"
                                title="Delete message"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onReportMessage(m, selectedThread.id)}
                                className="opacity-70 hover:opacity-100"
                                title="Report message"
                              >
                                <Flag className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Composer */}
              <form onSubmit={handleSend} className="p-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                {replyTo && (
                  <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px]">
                    <span className="truncate">
                      Replying to <strong>{replyTo.senderName}</strong>: {replyTo.text}
                    </span>
                    <button type="button" onClick={() => setReplyTo(null)}>
                      <X className="w-3.5 h-3.5 text-slate-400" />
                    </button>
                  </div>
                )}
                {pendingAttachment && (
                  <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 text-[11px]">
                    <span className="truncate font-semibold text-teal-800 dark:text-teal-200">
                      Attached: {pendingAttachment.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        deleteCommunityAttachment(pendingAttachment.storedFileName).catch(() => {});
                        setPendingAttachment(null);
                      }}
                    >
                      <X className="w-3.5 h-3.5 text-teal-600" />
                    </button>
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,.pdf,.doc,.docx,.ppt,.pptx,.txt,.csv,.xlsx"
                    className="hidden"
                    onChange={handleUploadFile}
                  />
                  <button
                    type="button"
                    disabled={uploading || isActivePeerBlocked}
                    onClick={() => fileInputRef.current?.click()}
                    className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                    title="Attach image or document"
                  >
                    {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Paperclip className="w-4 h-4" />}
                  </button>
                  <input
                    type="text"
                    disabled={isActivePeerBlocked}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder={isActivePeerBlocked ? "Unblock this user to message..." : "Write a message..."}
                    className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs disabled:opacity-60"
                  />
                  <button
                    type="submit"
                    disabled={sending || isActivePeerBlocked || (!text.trim() && !pendingAttachment)}
                    className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5"
                  >
                    {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                    <span className="hidden sm:inline">Send</span>
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
