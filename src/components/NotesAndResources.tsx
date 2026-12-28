import React, { useEffect, useState } from "react";
import {
  Bookmark,
  BookOpen,
  Edit3,
  ExternalLink,
  FileText,
  Loader2,
  Plus,
  Search,
  Trash2,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";
import { useFirebase } from "../contexts/FirebaseContext";
import {
  deleteNote,
  fetchNotes,
  fetchResources,
  saveNote,
} from "../services/firestoreService";
import { AcademicResource, StudentNote } from "../types";
import { MarkdownView } from "./MarkdownView";

interface NotesAndResourcesProps {
  onOpenAuth?: () => void;
}

const NOTE_TYPES: { id: "all" | StudentNote["noteType"]; label: string }[] = [
  { id: "all", label: "All Notes" },
  { id: "note", label: "Personal" },
  { id: "ai_explanation", label: "AI Explanations" },
  { id: "search_result", label: "Explore Saves" },
  { id: "question", label: "Saved Questions" },
  { id: "resource_bookmark", label: "Bookmarks" },
];

export const NotesAndResources: React.FC<NotesAndResourcesProps> = ({ onOpenAuth }) => {
  const { firebaseUser } = useFirebase();
  const [activeTab, setActiveTab] = useState<"notes" | "resources">("notes");

  const [notes, setNotes] = useState<StudentNote[]>([]);
  const [resources, setResources] = useState<AcademicResource[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [statusMsg, setStatusMsg] = useState("");

  // Filters
  const [noteTypeFilter, setNoteTypeFilter] = useState<"all" | StudentNote["noteType"]>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [resourceTypeFilter, setResourceTypeFilter] = useState<string>("all");

  // New / Edit note form
  const [showNewForm, setShowNewForm] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [nTitle, setNTitle] = useState("");
  const [nSubject, setNSubject] = useState("Hematology");
  const [nContent, setNContent] = useState("");
  const [nSource, setNSource] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Selected note for reading
  const [selectedNote, setSelectedNote] = useState<StudentNote | null>(null);

  useEffect(() => {
    if (!firebaseUser) {
      setNotes([]);
      setSelectedNote(null);
      setResources([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg("");
    Promise.all([
      fetchResources().then(setResources),
      fetchNotes(firebaseUser.uid).then((loaded) => {
        setNotes(loaded);
        if (loaded.length > 0) setSelectedNote(loaded[0]);
      }),
    ])
      .catch((err) => setErrorMsg(err?.message || "Failed to load notes or resources."))
      .finally(() => setLoading(false));
  }, [firebaseUser]);

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      onOpenAuth?.();
      return;
    }
    if (!nTitle.trim() || !nContent.trim()) return;
    setSaving(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const existing = editingNoteId ? notes.find((n) => n.id === editingNoteId) : undefined;
      const payload = {
        id: editingNoteId || undefined,
        title: nTitle.trim(),
        subject: nSubject.trim() || "General",
        noteType: existing?.noteType || ("note" as StudentNote["noteType"]),
        content: nContent.trim(),
        sourceRef: nSource.trim(),
      };
      const id = await saveNote(firebaseUser.uid, payload);
      const savedNote: StudentNote = {
        id,
        userId: firebaseUser.uid,
        title: payload.title,
        subject: payload.subject,
        noteType: payload.noteType,
        content: payload.content,
        sourceRef: payload.sourceRef,
        createdAt: existing?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      setNotes((prev) =>
        existing ? prev.map((n) => (n.id === id ? savedNote : n)) : [savedNote, ...prev]
      );
      setSelectedNote(savedNote);
      setEditingNoteId(null);
      setNTitle("");
      setNContent("");
      setNSource("");
      setShowNewForm(false);
      setStatusMsg(existing ? "Note updated." : "Note saved to your personal library.");
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not save note.");
    } finally {
      setSaving(false);
    }
  };

  const handleStartEditNote = (note: StudentNote) => {
    setEditingNoteId(note.id);
    setNTitle(note.title);
    setNSubject(note.subject);
    setNContent(note.content);
    setNSource(note.sourceRef || "");
    setShowNewForm(true);
    setErrorMsg("");
    setStatusMsg("");
  };

  const handleDeleteNote = async (id: string) => {
    setErrorMsg("");
    try {
      await deleteNote(id, firebaseUser?.uid);
      setConfirmDeleteId(null);
      setNotes((prev) => {
        const next = prev.filter((n) => n.id !== id);
        if (selectedNote?.id === id) setSelectedNote(next[0] || null);
        return next;
      });
      setStatusMsg("Note permanently deleted.");
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to delete note.");
    }
  };

  const handleBookmarkResource = async (res: AcademicResource) => {
    if (!firebaseUser) {
      onOpenAuth?.();
      return;
    }
    setErrorMsg("");
    try {
      const id = await saveNote(firebaseUser.uid, {
        title: res.title,
        subject: res.subject,
        noteType: "resource_bookmark",
        content: `${res.description}${res.url ? `\n\nResource link: ${res.url}` : ""}`,
        sourceRef: res.url || `Resource Library (${res.resourceType})`,
      });
      const created: StudentNote = {
        id,
        userId: firebaseUser.uid,
        title: res.title,
        subject: res.subject,
        noteType: "resource_bookmark",
        content: `${res.description}${res.url ? `\n\nResource link: ${res.url}` : ""}`,
        sourceRef: res.url || `Resource Library (${res.resourceType})`,
        createdAt: new Date().toISOString(),
      };
      setNotes((prev) => [created, ...prev]);
      setStatusMsg(`Bookmarked "${res.title}" into your notes.`);
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not bookmark resource.");
    }
  };

  const filteredNotes = notes.filter((n) => {
    if (noteTypeFilter !== "all" && n.noteType !== noteTypeFilter) return false;
    if (
      searchQuery &&
      !`${n.title} ${n.subject} ${n.content}`.toLowerCase().includes(searchQuery.toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  const filteredResources = resources.filter((r) => {
    if (resourceTypeFilter !== "all" && r.resourceType !== resourceTypeFilter) return false;
    if (
      searchQuery &&
      !`${r.title} ${r.subject} ${r.description}`.toLowerCase().includes(searchQuery.toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  const safeHref = (url?: string) => {
    if (!url) return undefined;
    try {
      const parsed = new URL(url);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return parsed.toString();
      }
    } catch {
      return undefined;
    }
    return undefined;
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-teal-600 dark:text-teal-400">
              Improve Pillar
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tracking-tight mt-1">
              Student Notes & Resource Library
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Review saved AI explanations, Explore research citations, personal notes, and curated academic resources.
            </p>
          </div>
          {activeTab === "notes" && firebaseUser && (
            <button
              onClick={() => {
                if (showNewForm) {
                  setShowNewForm(false);
                  setEditingNoteId(null);
                  setNTitle("");
                  setNContent("");
                  setNSource("");
                } else {
                  setEditingNoteId(null);
                  setNTitle("");
                  setNSubject("Hematology");
                  setNContent("");
                  setNSource("");
                  setShowNewForm(true);
                }
              }}
              className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>{showNewForm ? "Cancel" : "New Note"}</span>
            </button>
          )}
        </div>

        {/* Tabs & Search */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-1">
          <div className="flex items-center gap-1">
            <button
              onClick={() => setActiveTab("notes")}
              className={`px-4 py-2 text-sm font-semibold border-b-2 transition-colors ${
                activeTab === "notes"
                  ? "border-teal-600 text-teal-600 dark:text-teal-400 dark:border-teal-400"
                  : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              }`}
            >
              My Notes ({notes.length})
            </button>
            <button
              onClick={() => setActiveTab("resources")}
              className={`px-4 py-2 text-sm font-semibold border-b-2 transition-colors ${
                activeTab === "resources"
                  ? "border-teal-600 text-teal-600 dark:text-teal-400 dark:border-teal-400"
                  : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              }`}
            >
              Resource Library ({resources.length})
            </button>
          </div>

          <div className="relative w-full sm:w-72 mb-1">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={activeTab === "notes" ? "Search notes..." : "Search resources..."}
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
            />
          </div>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {statusMsg && (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}

        {/* NOTES VIEW */}
        {activeTab === "notes" && (
          <>
            {!firebaseUser ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center space-y-3">
                <FileText className="w-8 h-8 text-slate-400 mx-auto" />
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Sign in to access your saved notes
                </h2>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Your notes, AI Tutor explanations, Explore results, and resource bookmarks are privately stored per account.
                </p>
                <button
                  onClick={onOpenAuth}
                  className="px-5 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold"
                >
                  Sign In with Google
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {showNewForm && (
                  <form
                    onSubmit={handleSaveNote}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <input
                        type="text"
                        required
                        value={nTitle}
                        onChange={(e) => setNTitle(e.target.value)}
                        placeholder="Note title"
                        className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                      />
                      <input
                        type="text"
                        value={nSubject}
                        onChange={(e) => setNSubject(e.target.value)}
                        placeholder="Subject"
                        className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                      />
                    </div>
                    <textarea
                      rows={5}
                      required
                      value={nContent}
                      onChange={(e) => setNContent(e.target.value)}
                      placeholder="Write your revision notes (Markdown supported)..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                    />
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <input
                        type="text"
                        value={nSource}
                        onChange={(e) => setNSource(e.target.value)}
                        placeholder="Optional source reference (textbook, lecture, chapter)"
                        className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                      />
                      <div className="flex items-center gap-2">
                        {editingNoteId && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingNoteId(null);
                              setShowNewForm(false);
                              setNTitle("");
                              setNContent("");
                              setNSource("");
                            }}
                            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                          >
                            Cancel
                          </button>
                        )}
                        <button
                          type="submit"
                          disabled={saving}
                          className="px-5 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                        >
                          {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>{editingNoteId ? "Save Changes" : "Save Note"}</span>
                        </button>
                      </div>
                    </div>
                  </form>
                )}

                {/* Type filters */}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {NOTE_TYPES.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => setNoteTypeFilter(t.id)}
                      className={`px-3 py-1.5 rounded-lg font-medium border transition-colors ${
                        noteTypeFilter === t.id
                          ? "bg-slate-900 text-white border-slate-900 dark:bg-teal-600 dark:border-teal-600"
                          : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {loading ? (
                  <div className="p-12 flex items-center justify-center gap-2 text-xs text-slate-500">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Loading notes...</span>
                  </div>
                ) : filteredNotes.length === 0 ? (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center text-xs text-slate-500">
                    No notes match your filter yet. Create a note or save outputs from AI Tutor and Explore.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    <div className="lg:col-span-4 space-y-2 max-h-[600px] overflow-y-auto pr-1">
                      {filteredNotes.map((note) => (
                        <button
                          key={note.id}
                          onClick={() => setSelectedNote(note)}
                          className={`w-full text-left p-3.5 rounded-xl border transition-colors ${
                            selectedNote?.id === note.id
                              ? "bg-teal-50 dark:bg-teal-950/40 border-teal-500"
                              : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60"
                          }`}
                        >
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                            {note.subject} • {note.noteType.replace("_", " ")}
                          </div>
                          <div className="text-sm font-bold text-slate-900 dark:text-white truncate mt-0.5">
                            {note.title}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate mt-1">
                            {note.content}
                          </div>
                        </button>
                      ))}
                    </div>

                    <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
                      {selectedNote ? (
                        <div className="space-y-4">
                          <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                            <div>
                              <p className="text-[11px] font-semibold uppercase tracking-wider text-teal-600 dark:text-teal-400">
                                {selectedNote.subject} • {selectedNote.noteType.replace("_", " ")}
                              </p>
                              <h2 className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">
                                {selectedNote.title}
                              </h2>
                              {selectedNote.sourceRef && (
                                <p className="text-[11px] text-slate-500 mt-1">
                                  Source: {selectedNote.sourceRef}
                                </p>
                              )}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {confirmDeleteId === selectedNote.id ? (
                                <div className="flex items-center gap-1.5 text-xs">
                                  <button
                                    onClick={() => handleDeleteNote(selectedNote.id)}
                                    className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold"
                                  >
                                    Delete
                                  </button>
                                  <button
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <>
                                  <button
                                    onClick={() => handleStartEditNote(selectedNote)}
                                    className="p-2 rounded-lg text-slate-400 hover:text-teal-600 hover:bg-teal-50 dark:hover:bg-teal-950/40"
                                    title="Edit note"
                                  >
                                    <Edit3 className="w-4 h-4" />
                                  </button>
                                  <button
                                    onClick={() => setConfirmDeleteId(selectedNote.id)}
                                    className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                    title="Delete note"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                          <MarkdownView content={selectedNote.content} />
                        </div>
                      ) : (
                        <p className="text-xs text-slate-500 text-center py-12">
                          Select a note to read its content.
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* RESOURCES VIEW */}
        {activeTab === "resources" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {["all", "guide", "lecture", "syllabus", "image", "link", "reference"].map((t) => (
                <button
                  key={t}
                  onClick={() => setResourceTypeFilter(t)}
                  className={`px-3 py-1.5 rounded-lg font-medium border capitalize transition-colors ${
                    resourceTypeFilter === t
                      ? "bg-slate-900 text-white border-slate-900 dark:bg-teal-600 dark:border-teal-600"
                      : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            {filteredResources.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center space-y-2">
                <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  No published resources found
                </h3>
                <p className="text-xs text-slate-500">
                  Administrators can publish verified guides, lecture links, and syllabi from the Admin Portal.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredResources.map((res) => {
                  const href = safeHref(res.url);
                  return (
                    <div
                      key={res.id}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-1.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-teal-600 dark:text-teal-400">
                          {res.subject} • {res.resourceType}
                        </p>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                          {res.title}
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                          {res.description}
                        </p>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                        <button
                          onClick={() => handleBookmarkResource(res)}
                          className="text-xs font-semibold text-slate-700 dark:text-slate-300 hover:text-teal-600 flex items-center gap-1"
                        >
                          <Bookmark className="w-3.5 h-3.5" /> Bookmark
                        </button>
                        {href && (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline flex items-center gap-1"
                          >
                            Open <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
