import React, { useEffect, useMemo, useState } from "react";
import {
  Plus,
  Trash2,
  RotateCw,
  Loader2,
  Flag,
  CheckCircle2,
  Edit3,
  Globe,
  Lock,
  BookOpen,
  X,
  AlertCircle,
  Copy,
  History,
  Layers,
} from "lucide-react";
import { AcademicCourse, Flashcard, TextbookRecord } from "../types";
import { useFirebase } from "../contexts/FirebaseContext";
import {
  fetchFlashcards,
  fetchPublicFlashcards,
  saveFlashcard,
  updateFlashcard,
  deleteFlashcard,
  fetchTextbookChunks,
  makeDocId,
} from "../services/firestoreService";

interface SmartFlashcardsProps {
  courses?: AcademicCourse[];
  textbooks?: TextbookRecord[];
}

// SM-2 spaced repetition calculation + revision tracking
function applySm2(card: Flashcard, quality: 1 | 3 | 4 | 5): Flashcard {
  let reps = card.repetitions ?? 0;
  let interval = card.intervalDays ?? 0;
  let ease = card.easeFactor ?? 2.5;

  if (quality < 3) {
    reps = 0;
    interval = 1;
  } else {
    if (reps === 0) interval = 1;
    else if (reps === 1) interval = 6;
    else interval = Math.round(interval * ease);
    reps += 1;
  }

  ease = Math.max(
    1.3,
    +(ease + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02))).toFixed(2)
  );
  const next = new Date();
  next.setDate(next.getDate() + interval);

  return {
    ...card,
    repetitions: reps,
    intervalDays: interval,
    easeFactor: ease,
    revisionCount: (card.revisionCount ?? 0) + 1,
    lastReviewedAt: new Date().toISOString(),
    isMastered: quality >= 4 && reps >= 2,
    difficult: quality <= 3,
    nextReviewDate: next.toISOString().split("T")[0],
    updatedAt: new Date().toISOString(),
  };
}

export const SmartFlashcards: React.FC<SmartFlashcardsProps> = ({
  courses = [],
  textbooks = [],
}) => {
  const { firebaseUser } = useFirebase();
  const activeCourses = useMemo(() => courses.filter((c) => c.isActive), [courses]);

  const [tab, setTab] = useState<"study" | "decks" | "shared">("study");
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [sharedCards, setSharedCards] = useState<Flashcard[]>([]);
  const [sharedLoading, setSharedLoading] = useState(false);

  const [collectionFilter, setCollectionFilter] = useState("All");
  const [dueOnly, setDueOnly] = useState(false);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Modal Create / Edit state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [savingCard, setSavingCard] = useState(false);
  const [front, setFront] = useState("");
  const [back, setBack] = useState("");
  const [category, setCategory] = useState("General");
  const [courseCode, setCourseCode] = useState("");
  const [topic, setTopic] = useState("");
  const [hint, setHint] = useState("");
  const [isPublic, setIsPublic] = useState(false);

  // AI Generation state
  const [aiCourseCode, setAiCourseCode] = useState("");
  const [aiSubject, setAiSubject] = useState("General Biology");
  const [aiTopic, setAiTopic] = useState("Core Concepts");
  const [aiTextbookId, setAiTextbookId] = useState("");
  const [aiCount, setAiCount] = useState(5);
  const [aiLoading, setAiLoading] = useState(false);

  // Feedback
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(""), 3200);
  };

  useEffect(() => {
    if (!firebaseUser) return;
    fetchFlashcards(firebaseUser.uid)
      .then(setCards)
      .catch((err: any) => setError(err?.message || "Could not load your flashcards."));
  }, [firebaseUser]);

  useEffect(() => {
    if (tab !== "shared") return;
    setSharedLoading(true);
    fetchPublicFlashcards()
      .then((list) => setSharedCards(list))
      .catch((err: any) => setError(err?.message || "Could not load shared flashcards."))
      .finally(() => setSharedLoading(false));
  }, [tab]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && modalOpen && !savingCard) {
        setModalOpen(false);
        setEditingCardId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modalOpen, savingCard]);

  const today = new Date().toISOString().split("T")[0];
  const collections = useMemo(
    () => ["All", ...Array.from(new Set(cards.map((c) => c.collection || c.category || "General")))],
    [cards]
  );

  const visibleCards = useMemo(() => {
    return cards.filter((c) => {
      if (collectionFilter !== "All" && (c.collection || c.category || "General") !== collectionFilter)
        return false;
      if (dueOnly && (c.nextReviewDate || today) > today) return false;
      return true;
    });
  }, [cards, collectionFilter, dueOnly, today]);

  const activeCard = visibleCards.length > 0 ? visibleCards[index % visibleCards.length] : null;
  const dueCount = cards.filter((c) => (c.nextReviewDate || today) <= today).length;
  const masteredCount = cards.filter((c) => c.isMastered).length;
  const totalRevisions = cards.reduce((acc, c) => acc + (c.revisionCount ?? 0), 0);

  const openCreateModal = () => {
    setEditingCardId(null);
    setFront("");
    setBack("");
    setCategory(activeCourses[0]?.title || "General");
    setCourseCode(activeCourses[0]?.code || "");
    setTopic("");
    setHint("");
    setIsPublic(false);
    setError("");
    setModalOpen(true);
  };

  const openEditModal = (card: Flashcard) => {
    setEditingCardId(card.id);
    setCategory(card.category || card.collection || "General");
    setCourseCode(card.courseCode || "");
    setTopic(card.topic || "");
    setFront(card.front);
    setBack(card.back);
    setHint(card.hint || "");
    setIsPublic(Boolean(card.isPublic));
    setError("");
    setModalOpen(true);
  };

  const handleSaveCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!front.trim() || !back.trim()) return;
    setSavingCard(true);
    setError("");

    try {
      const normalizedCode = courseCode.trim().toUpperCase();
      const collectionLabel = normalizedCode
        ? `${normalizedCode}${topic.trim() ? ` — ${topic.trim()}` : ""}`
        : category.trim() || "General";

      if (editingCardId) {
        const existing = cards.find((c) => c.id === editingCardId);
        if (existing) {
          const updatedCard: Flashcard = {
            ...existing,
            front: front.trim(),
            back: back.trim(),
            category: category.trim() || existing.category || "General",
            collection: collectionLabel,
            courseCode: normalizedCode || undefined,
            topic: topic.trim() || undefined,
            hint: hint.trim(),
            isPublic,
            updatedAt: new Date().toISOString(),
          };
          if (firebaseUser) {
            await updateFlashcard(editingCardId, updatedCard, firebaseUser.uid);
          }
          setCards((prev) => prev.map((c) => (c.id === editingCardId ? updatedCard : c)));
          flashNotice("Flashcard updated successfully.");
        }
      } else {
        const newCard: Flashcard = {
          id: makeDocId("fc"),
          userId: firebaseUser?.uid,
          front: front.trim(),
          back: back.trim(),
          category: category.trim() || "General",
          collection: collectionLabel,
          courseCode: normalizedCode || undefined,
          topic: topic.trim() || undefined,
          hint: hint.trim(),
          isPublic,
          easeFactor: 2.5,
          intervalDays: 0,
          repetitions: 0,
          revisionCount: 0,
          nextReviewDate: today,
          sourceType: "STUDENT-CREATED",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        if (firebaseUser) {
          await saveFlashcard(firebaseUser.uid, newCard);
        }
        setCards((prev) => [newCard, ...prev]);
        setIndex(0);
        setFlipped(false);
        flashNotice("Flashcard created and saved.");
      }
      setModalOpen(false);
      setEditingCardId(null);
    } catch (err: any) {
      setError(err?.message || "Failed to save flashcard. Please try again.");
    } finally {
      setSavingCard(false);
    }
  };

  const handleToggleShare = async (card: Flashcard) => {
    const nextPublic = !card.isPublic;
    try {
      if (firebaseUser) {
        await updateFlashcard(card.id, { isPublic: nextPublic }, firebaseUser.uid);
      }
      setCards((prev) => prev.map((c) => (c.id === card.id ? { ...c, isPublic: nextPublic } : c)));
      flashNotice(nextPublic ? "Card is now shared with peers." : "Card set back to private.");
    } catch (err: any) {
      setError(err?.message || "Could not update sharing setting.");
    }
  };

  const handleCopySharedCard = async (card: Flashcard) => {
    if (!firebaseUser) {
      setError("Sign in to copy shared flashcards to your personal deck.");
      return;
    }
    try {
      const clone: Flashcard = {
        ...card,
        id: makeDocId("fc"),
        userId: firebaseUser.uid,
        isPublic: false,
        easeFactor: 2.5,
        intervalDays: 0,
        repetitions: 0,
        revisionCount: 0,
        isMastered: false,
        difficult: false,
        nextReviewDate: today,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await saveFlashcard(firebaseUser.uid, clone);
      setCards((prev) => [clone, ...prev]);
      flashNotice("Copied flashcard into your private deck.");
    } catch (err: any) {
      setError(err?.message || "Could not copy flashcard.");
    }
  };

  const handleGenerateAi = async (e: React.FormEvent) => {
    e.preventDefault();
    setAiLoading(true);
    setError("");
    setNotice("");
    try {
      let sourceText = "";
      let sourceTitle = "";
      if (aiTextbookId) {
        const tb = textbooks.find((t) => t.id === aiTextbookId);
        if (tb) {
          sourceTitle = tb.title;
          const chunks =
            tb.chapters && tb.chapters.length > 0
              ? tb.chapters
              : firebaseUser
              ? await fetchTextbookChunks(tb.id)
              : [];
          sourceText =
            chunks.map((c) => `${c.chapterTitle}: ${c.content}`).join("\n\n") || tb.summary;
        }
      }

      const selectedCourse = activeCourses.find((c) => c.code === aiCourseCode);
      const effectiveSubject = selectedCourse ? selectedCourse.title : aiSubject;
      const effectiveTopic = aiTopic.trim() || selectedCourse?.topics?.[0] || "Core Concepts";

      const res = await fetch("/api/ai/flashcards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject: effectiveSubject,
          courseCode: aiCourseCode,
          topic: effectiveTopic,
          count: aiCount,
          sourceText,
          sourceTitle,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Generation failed.");

      const created: Flashcard[] = (data.flashcards || []).map((c: Flashcard) => ({
        ...c,
        userId: firebaseUser?.uid,
        courseCode: aiCourseCode || undefined,
        topic: effectiveTopic,
        collection: aiCourseCode ? `${aiCourseCode} — ${effectiveTopic}` : effectiveTopic,
        isPublic: false,
        revisionCount: 0,
        createdAt: new Date().toISOString(),
      }));
      if (firebaseUser) {
        for (const c of created) {
          await saveFlashcard(firebaseUser.uid, c);
        }
      }
      setCards((prev) => [...created, ...prev]);
      setIndex(0);
      setFlipped(false);
      setTab("study");
      flashNotice(`Generated and saved ${created.length} flashcard(s).`);
    } catch (err: any) {
      setError(err?.message || "Failed to generate flashcards.");
    } finally {
      setAiLoading(false);
    }
  };

  const handleRate = async (quality: 1 | 3 | 4 | 5) => {
    if (!activeCard) return;
    try {
      const updated = applySm2(activeCard, quality);
      if (firebaseUser) {
        await updateFlashcard(updated.id, updated, firebaseUser.uid);
      }
      setCards((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setFlipped(false);
      setIndex((p) => (p + 1) % Math.max(visibleCards.length, 1));
    } catch (err: any) {
      setError(err?.message || "Could not record review progress.");
    }
  };

  const handleDelete = async (id: string) => {
    try {
      if (firebaseUser) await deleteFlashcard(id, firebaseUser.uid);
      setCards((prev) => prev.filter((c) => c.id !== id));
      setConfirmDeleteId(null);
      setFlipped(false);
      setIndex(0);
      flashNotice("Flashcard deleted.");
    } catch (err: any) {
      setError(err?.message || "Failed to delete flashcard.");
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div>
          <p className="text-xs font-medium text-teal-600 dark:text-teal-400">
            Practise · Spaced Repetition (SM-2 Scheduling)
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            Smart Flashcards
          </h1>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {cards.length} cards · {dueCount} due today · {masteredCount} mastered · {totalRevisions} revisions logged
          </p>
        </div>
        <button
          onClick={openCreateModal}
          className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold flex items-center gap-1.5 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" /> Create Card
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button onClick={() => setError("")} className="text-rose-500 hover:text-rose-700">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* AI deck generator */}
      <form
        onSubmit={handleGenerateAi}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          {activeCourses.length > 0 ? (
            <label className="space-y-1">
              <span className="text-slate-500 font-medium">Course</span>
              <select
                value={aiCourseCode}
                onChange={(e) => {
                  setAiCourseCode(e.target.value);
                  const found = activeCourses.find((c) => c.code === e.target.value);
                  if (found) {
                    setAiSubject(found.title);
                    if (found.topics?.[0]) setAiTopic(found.topics[0]);
                  }
                }}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              >
                <option value="">Any / Custom Subject</option>
                {activeCourses.map((c) => (
                  <option key={c.id} value={c.code}>
                    {c.code} — {c.title}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className="space-y-1">
              <span className="text-slate-500 font-medium">Subject</span>
              <input
                type="text"
                value={aiSubject}
                onChange={(e) => setAiSubject(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              />
            </label>
          )}

          <label className="space-y-1">
            <span className="text-slate-500 font-medium">Topic / Deck Name</span>
            <input
              type="text"
              value={aiTopic}
              onChange={(e) => setAiTopic(e.target.value)}
              placeholder="e.g., Cell Organelles"
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
            />
          </label>

          <label className="space-y-1">
            <span className="text-slate-500 font-medium flex items-center gap-1">
              <BookOpen className="w-3 h-3 text-teal-600" /> Source Textbook (opt.)
            </span>
            <select
              value={aiTextbookId}
              onChange={(e) => setAiTextbookId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
            >
              <option value="">Topic knowledge</option>
              {textbooks.map((tb) => (
                <option key={tb.id} value={tb.id}>
                  {tb.title}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-slate-500 font-medium">Cards</span>
            <select
              value={aiCount}
              onChange={(e) => setAiCount(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
            >
              <option value={5}>5 cards</option>
              <option value={8}>8 cards</option>
              <option value={12}>12 cards</option>
            </select>
          </label>

          <button
            type="submit"
            disabled={aiLoading}
            className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {aiLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{aiLoading ? "Generating..." : "Generate Deck"}</span>
          </button>
        </div>
      </form>

      {/* Section Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div className="flex items-center gap-2 text-xs">
          {[
            { id: "study" as const, label: `Study Mode (${visibleCards.length})`, icon: RotateCw },
            { id: "decks" as const, label: `Deck Browser (${cards.length})`, icon: Layers },
            { id: "shared" as const, label: "Shared Decks", icon: Globe },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`px-3.5 py-2 rounded-lg font-semibold flex items-center gap-1.5 transition-colors ${
                  tab === t.id
                    ? "bg-teal-600 text-white"
                    : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {tab !== "shared" && (
          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={dueOnly}
              onChange={(e) => {
                setDueOnly(e.target.checked);
                setIndex(0);
              }}
            />
            Due for review today only
          </label>
        )}
      </div>

      {/* Collection Filters */}
      {tab !== "shared" && collections.length > 1 && (
        <div className="flex items-center gap-1.5 flex-wrap text-xs">
          {collections.map((col) => (
            <button
              key={col}
              onClick={() => {
                setCollectionFilter(col);
                setIndex(0);
                setFlipped(false);
              }}
              className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                collectionFilter === col
                  ? "bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
              }`}
            >
              {col}
            </button>
          ))}
        </div>
      )}

      {/* TAB 1: STUDY MODE */}
      {tab === "study" && (
        <>
          {!activeCard ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-xs text-slate-500">
              No cards match this filter yet. Create a card manually or generate a deck above.
            </div>
          ) : (
            <div className="max-w-2xl mx-auto space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 tabular-nums">
                <span>
                  Card {(index % visibleCards.length) + 1} of {visibleCards.length} ·{" "}
                  {activeCard.collection || activeCard.category}
                </span>
                <div className="flex items-center gap-3">
                  <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold uppercase">
                    {activeCard.sourceType || "STUDENT-CREATED"}
                  </span>
                  <span>Next: {activeCard.nextReviewDate || today}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setFlipped((f) => !f)}
                className="w-full min-h-[240px] p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-500 transition-colors flex flex-col items-center justify-center text-center space-y-3"
              >
                <span className="text-[11px] font-medium text-teal-600 dark:text-teal-400">
                  {flipped ? "Answer" : "Prompt"} · Click to flip
                </span>
                <p className="text-base sm:text-lg font-semibold text-slate-900 dark:text-white leading-relaxed">
                  {flipped ? activeCard.back : activeCard.front}
                </p>
                {!flipped && activeCard.hint && (
                  <p className="text-xs text-slate-400 italic">Hint: {activeCard.hint}</p>
                )}
              </button>

              {/* Quick action buttons when flipped */}
              {flipped ? (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-2 text-xs font-semibold">
                    <button
                      onClick={() => handleRate(1)}
                      className="py-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800"
                    >
                      Need Practice
                    </button>
                    <button
                      onClick={() => handleRate(5)}
                      className="py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white"
                    >
                      Know It!
                    </button>
                  </div>
                  <div className="grid grid-cols-4 gap-2 text-[11px] font-semibold">
                    <button
                      onClick={() => handleRate(1)}
                      className="py-2 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800"
                    >
                      Again (1d)
                    </button>
                    <button
                      onClick={() => handleRate(3)}
                      className="py-2 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800"
                    >
                      Hard
                    </button>
                    <button
                      onClick={() => handleRate(4)}
                      className="py-2 rounded-lg bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800"
                    >
                      Good
                    </button>
                    <button
                      onClick={() => handleRate(5)}
                      className="py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                    >
                      Easy
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex justify-center">
                  <button
                    onClick={() => setFlipped(true)}
                    className="px-6 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold flex items-center gap-1.5"
                  >
                    <RotateCw className="w-3.5 h-3.5" /> Show Answer
                  </button>
                </div>
              )}

              {/* Persistent card management bar (visible on BOTH front and back!) */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-3">
                  {confirmDeleteId === activeCard.id ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => handleDelete(activeCard.id)}
                        className="px-2.5 py-1 rounded bg-rose-600 text-white font-semibold"
                      >
                        Confirm Delete
                      </button>
                      <button
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => openEditModal(activeCard)}
                        className="text-slate-700 dark:text-slate-200 hover:text-teal-600 font-medium flex items-center gap-1"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleShare(activeCard)}
                        className="text-slate-600 dark:text-slate-300 hover:text-teal-600 font-medium flex items-center gap-1"
                      >
                        {activeCard.isPublic ? (
                          <>
                            <Globe className="w-3.5 h-3.5 text-teal-600" /> Shared
                          </>
                        ) : (
                          <>
                            <Lock className="w-3.5 h-3.5" /> Private
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(activeCard.id)}
                        className="text-rose-500 hover:underline flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete
                      </button>
                    </>
                  )}
                </div>

                <span className="text-slate-400 flex items-center gap-2 tabular-nums">
                  {activeCard.isMastered ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                  ) : activeCard.difficult ? (
                    <Flag className="w-3.5 h-3.5 text-amber-500" />
                  ) : null}
                  <span>Interval: {activeCard.intervalDays ?? 0}d</span>
                  <span>·</span>
                  <span className="flex items-center gap-1">
                    <History className="w-3 h-3" /> {activeCard.revisionCount ?? 0} reviews
                  </span>
                </span>
              </div>
            </div>
          )}
        </>
      )}

      {/* TAB 2: DECK BROWSER */}
      {tab === "decks" && (
        <div className="space-y-3">
          {visibleCards.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-xs text-slate-500">
              No flashcards in this deck yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {visibleCards.map((card) => (
                <div
                  key={card.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                    <span className="font-semibold text-teal-600 dark:text-teal-400 uppercase">
                      {card.courseCode || card.collection || card.category}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="uppercase">{card.sourceType || "STUDENT-CREATED"}</span>
                      <span>· {card.revisionCount ?? 0} reviews</span>
                    </div>
                  </div>
                  <p className="font-semibold text-slate-900 dark:text-white line-clamp-2">
                    {card.front}
                  </p>
                  <p className="text-slate-600 dark:text-slate-400 line-clamp-2">{card.back}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => openEditModal(card)}
                        className="text-indigo-600 dark:text-indigo-400 hover:underline font-medium flex items-center gap-1"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleShare(card)}
                        className="text-slate-600 dark:text-slate-300 hover:text-teal-600 font-medium flex items-center gap-1"
                      >
                        {card.isPublic ? (
                          <>
                            <Globe className="w-3.5 h-3.5 text-teal-600" /> Public
                          </>
                        ) : (
                          <>
                            <Lock className="w-3.5 h-3.5" /> Private
                          </>
                        )}
                      </button>
                      {confirmDeleteId === card.id ? (
                        <button
                          type="button"
                          onClick={() => handleDelete(card.id)}
                          className="text-rose-600 font-bold hover:underline"
                        >
                          Confirm Delete
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(card.id)}
                          className="text-rose-500 hover:underline flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Delete
                        </button>
                      )}
                    </div>
                    <span className="text-[10px] text-slate-400">
                      {card.lastReviewedAt
                        ? `Last: ${card.lastReviewedAt.slice(0, 10)}`
                        : `Due: ${card.nextReviewDate || today}`}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: SHARED COMMUNITY DECKS */}
      {tab === "shared" && (
        <div className="space-y-3">
          {sharedLoading ? (
            <div className="p-8 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading shared flashcards...
            </div>
          ) : sharedCards.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-xs text-slate-500">
              No shared flashcards yet. Toggle any of your cards to Public to help fellow students.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {sharedCards.map((card) => (
                <div
                  key={card.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5 text-xs"
                >
                  <div className="flex items-center justify-between text-[10px] text-slate-500">
                    <span className="font-semibold text-teal-600 dark:text-teal-400 uppercase">
                      {card.courseCode || card.collection || card.category}
                    </span>
                    <span className="uppercase">{card.sourceType || "STUDENT-CREATED"}</span>
                  </div>
                  <p className="font-semibold text-slate-900 dark:text-white">{card.front}</p>
                  <p className="text-slate-600 dark:text-slate-400">{card.back}</p>
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-end">
                    <button
                      type="button"
                      onClick={() => handleCopySharedCard(card)}
                      className="text-teal-600 dark:text-teal-400 hover:underline font-semibold flex items-center gap-1"
                    >
                      <Copy className="w-3.5 h-3.5" /> Save to My Deck
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* DEDICATED CREATE / EDIT MODAL */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !savingCard && setModalOpen(false)}
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveCard}
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 space-y-3.5 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {editingCardId ? "Edit Flashcard" : "Create Flashcard"}
              </h3>
              <button
                type="button"
                disabled={savingCard}
                onClick={() => setModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {activeCourses.length > 0 ? (
                <label className="space-y-1">
                  <span className="font-semibold">Course (optional)</span>
                  <select
                    value={courseCode}
                    onChange={(e) => {
                      setCourseCode(e.target.value);
                      const found = activeCourses.find((c) => c.code === e.target.value);
                      if (found) setCategory(found.title);
                    }}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                  >
                    <option value="">General / No Course</option>
                    {activeCourses.map((c) => (
                      <option key={c.id} value={c.code}>
                        {c.code} — {c.title}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <label className="space-y-1">
                  <span className="font-semibold">Course Code (optional)</span>
                  <input
                    type="text"
                    value={courseCode}
                    onChange={(e) => setCourseCode(e.target.value)}
                    placeholder="e.g. BIO101"
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                  />
                </label>
              )}

              <label className="space-y-1">
                <span className="font-semibold">Topic / Subject</span>
                <input
                  type="text"
                  required
                  value={topic || category}
                  onChange={(e) => {
                    setTopic(e.target.value);
                    if (!courseCode) setCategory(e.target.value);
                  }}
                  placeholder="e.g., Cell Biology"
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="font-semibold">Front (Question / Prompt)</span>
              <textarea
                rows={3}
                required
                value={front}
                onChange={(e) => setFront(e.target.value)}
                placeholder="Enter the question, term, or identification prompt"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              />
            </label>

            <label className="block space-y-1">
              <span className="font-semibold">Back (Answer / Explanation)</span>
              <textarea
                rows={3}
                required
                value={back}
                onChange={(e) => setBack(e.target.value)}
                placeholder="Enter the concise answer or mechanism"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              />
            </label>

            <label className="block space-y-1">
              <span className="font-semibold">Memory Hint (optional)</span>
              <input
                type="text"
                value={hint}
                onChange={(e) => setHint(e.target.value)}
                placeholder="Optional mnemonic or clue"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              />
            </label>

            <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={isPublic}
                onChange={(e) => setIsPublic(e.target.checked)}
              />
              <span>Share this card publicly with other MedIQ students (private by default)</span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={savingCard}
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingCard}
                className="px-5 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white font-semibold flex items-center gap-1.5"
              >
                {savingCard && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {editingCardId ? "Save Changes" : "Create Card"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
