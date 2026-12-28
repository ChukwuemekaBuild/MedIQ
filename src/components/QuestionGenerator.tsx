import React, { useMemo, useState } from "react";
import {
  Loader2,
  Send,
  CheckCircle2,
  AlertCircle,
  BookOpen,
  BookmarkPlus,
  Trash2,
  Pencil,
  Save,
  X,
  Eye,
  EyeOff,
  RefreshCw,
  AlertTriangle,
  Layers,
} from "lucide-react";
import {
  AcademicCourse,
  Question,
  QuestionType,
  QuestionDifficulty,
  TextbookRecord,
} from "../types";
import { useFirebase } from "../contexts/FirebaseContext";
import {
  saveBankQuestion,
  batchSaveBankQuestions,
  fetchTextbookChunks,
  logAiUsage,
} from "../services/firestoreService";
import { generateQuestionBatch } from "../services/questionGeneratorService";
import { analyzeImportBatch, DedupQuestionInput } from "../../shared/semanticDedup";

interface QuestionGeneratorProps {
  textbooks?: TextbookRecord[];
  courses?: AcademicCourse[];
  existingQuestions?: Question[];
  onStartPracticeWithGenerated?: (questions: Question[]) => void;
  onQuestionsUpdated?: () => void;
}

function normalizeStem(text: string): string {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export const QuestionGenerator: React.FC<QuestionGeneratorProps> = ({
  textbooks = [],
  courses = [],
  existingQuestions = [],
  onStartPracticeWithGenerated,
  onQuestionsUpdated,
}) => {
  const { firebaseUser, isAdmin } = useFirebase();
  const activeCourses = useMemo(() => courses.filter((c) => c.isActive), [courses]);

  const [selectedCourseId, setSelectedCourseId] = useState<string>(
    activeCourses[0]?.id || ""
  );
  const [customSubject, setCustomSubject] = useState("Biology");
  const [topic, setTopic] = useState("");
  const [questionType, setQuestionType] = useState<QuestionType>("mcq");
  const [difficulty, setDifficulty] = useState<QuestionDifficulty>("Intermediate");
  const [academicLevel, setAcademicLevel] = useState("100 Level University");
  const [count, setCount] = useState(12);
  const [selectedTextbookId, setSelectedTextbookId] = useState("");
  const [sourceMaterial, setSourceMaterial] = useState("");
  const [loading, setLoading] = useState(false);
  const [savingAll, setSavingAll] = useState(false);
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [generated, setGenerated] = useState<Question[]>([]);
  const [reservePool, setReservePool] = useState<Question[]>([]);
  const [lastModel, setLastModel] = useState<string>("");
  const [lastCached, setLastCached] = useState<boolean>(false);
  const [lastFallback, setLastFallback] = useState<boolean>(false);
  const [submittedIds, setSubmittedIds] = useState<Record<string, boolean>>({});
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [showAllAnswers, setShowAllAnswers] = useState(false);
  const [notice, setNotice] = useState("");

  // Edit modal state
  const [editing, setEditing] = useState<Question | null>(null);

  const selectedCourse = useMemo(
    () => activeCourses.find((c) => c.id === selectedCourseId) || null,
    [activeCourses, selectedCourseId]
  );

  const courseLabel = selectedCourse
    ? `${selectedCourse.code} — ${selectedCourse.title}`
    : customSubject;

  const existingCourseQuestions = useMemo(() => {
    const active = existingQuestions.filter(
      (q) => q.reviewStatus !== "archived" && q.dedupStatus !== "archived_duplicate"
    );
    return selectedCourse
      ? active.filter(
          (q) =>
            (q.courseCode && q.courseCode.toUpperCase() === selectedCourse.code.toUpperCase()) ||
            q.courseId === selectedCourse.id
        )
      : active;
  }, [existingQuestions, selectedCourse]);

  const existingCourseStems = useMemo(
    () => new Set(existingCourseQuestions.map((q) => normalizeStem(q.question)).filter(Boolean)),
    [existingCourseQuestions]
  );

  const existingCourseDedupInputs = useMemo<DedupQuestionInput[]>(
    () =>
      existingCourseQuestions.map((q) => ({
        id: q.id,
        question: q.question,
        questionType: q.questionType,
        option_a: q.option_a,
        option_b: q.option_b,
        option_c: q.option_c,
        option_d: q.option_d,
        correct_answer: q.correct_answer,
        subject: q.subject,
        topic: q.topic,
        courseId: q.courseId,
        courseCode: q.courseCode,
        explanation: q.explanation,
        learningObjective: q.learningObjective,
        reviewStatus: q.reviewStatus,
        bankScope: "course",
      })),
    [existingCourseQuestions]
  );

  const toDedupCandidate = (q: Question, rowNumber: number): DedupQuestionInput & { rowNumber: number } => ({
    id: q.id || `draft_${rowNumber}`,
    rowNumber,
    question: q.question,
    questionType: q.questionType,
    option_a: q.option_a,
    option_b: q.option_b,
    option_c: q.option_c,
    option_d: q.option_d,
    correct_answer: q.correct_answer,
    subject: selectedCourse ? selectedCourse.title : q.subject,
    topic: q.topic,
    courseId: selectedCourse?.id || q.courseId,
    courseCode: selectedCourse?.code || q.courseCode,
    explanation: q.explanation,
    learningObjective: q.learningObjective,
    bankScope: "course",
  });

  const matchingTextbooks = useMemo(() => {
    if (!selectedCourse) return textbooks;
    const code = selectedCourse.code.toUpperCase();
    const title = selectedCourse.title.toLowerCase();
    const preferred = textbooks.filter(
      (tb) =>
        tb.subject?.toUpperCase().includes(code) ||
        tb.course?.toUpperCase().includes(code) ||
        tb.subject?.toLowerCase().includes(title)
    );
    return preferred.length > 0 ? preferred : textbooks;
  }, [textbooks, selectedCourse]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    setNotice("");
    setGenerated([]);
    setReservePool([]);
    setSubmittedIds({});
    setRevealedIds({});

    try {
      let combinedSource = sourceMaterial;
      let textbookTitle = "";
      if (selectedTextbookId) {
        const tb = textbooks.find((t) => t.id === selectedTextbookId);
        if (tb) {
          textbookTitle = tb.title;
          const chunks =
            tb.chapters && tb.chapters.length > 0
              ? tb.chapters
              : firebaseUser
              ? await fetchTextbookChunks(tb.id)
              : [];
          combinedSource =
            chunks.map((c) => `${c.chapterTitle}: ${c.content}`).join("\n\n") || tb.summary;
        }
      }

      const effectiveTopic = topic.trim() || selectedCourse?.topics?.[0] || "Core Concepts";
      const topicNorm = effectiveTopic.toLowerCase();
      const prioritizedStems = [
        ...existingCourseQuestions.filter((q) => (q.topic || "").toLowerCase().includes(topicNorm)),
        ...existingCourseQuestions.filter((q) => !(q.topic || "").toLowerCase().includes(topicNorm)),
      ]
        .map((q) => q.question)
        .filter(Boolean)
        .slice(0, 40);
      const batchRequestCount = Math.min(15, Math.max(12, count));

      const result = await generateQuestionBatch({
        subject: selectedCourse ? selectedCourse.title : customSubject,
        courseCode: selectedCourse?.code || "",
        courseId: selectedCourse?.id || "",
        topic: effectiveTopic,
        count: batchRequestCount,
        questionType,
        difficulty,
        academicLevel: selectedCourse?.academicLevel || academicLevel,
        sourceMaterial: combinedSource,
        textbookTitle,
        existingQuestions: prioritizedStems,
      });

      const items: Question[] = result.questions.map((q: Question) => ({
        ...q,
        courseId: selectedCourse?.id || q.courseId,
        courseCode: selectedCourse?.code || q.courseCode,
        courseTitle: selectedCourse?.title || q.courseTitle,
        subject: selectedCourse ? selectedCourse.title : q.subject,
        academicLevel: selectedCourse?.academicLevel || academicLevel,
        semester: selectedCourse?.semester || "",
      }));

      // Semantic + template dedup screening against full course bank & within generated batch
      const dedupScreen = analyzeImportBatch(
        items.map((q, idx) => toDedupCandidate(q, idx + 1)),
        existingCourseDedupInputs
      );
      const cleanItems = items.filter((_, idx) => {
        const cls = dedupScreen.results[idx]?.classification;
        return cls === "new" || cls === "legitimate_variation";
      });
      const screenedCount = items.length - cleanItems.length;

      const visible = cleanItems.slice(0, count);
      const extras = cleanItems.slice(count);
      setGenerated(visible);
      setReservePool(extras);
      setLastModel(result.model);
      setLastCached(result.cached);
      setLastFallback(result.fallbackUsed);

      const parts: string[] = [];
      if (result.cached) parts.push("Reused cached batch (0 new AI requests).");
      if (extras.length > 0) parts.push(`${extras.length} extra question(s) queued in reserve for instant swaps.`);
      if (result.duplicatesFiltered + screenedCount > 0) {
        parts.push(`Filtered ${result.duplicatesFiltered + screenedCount} exact/semantic/template duplicate(s).`);
      }
      if (visible.length === 0) {
        setError("All generated drafts overlapped existing bank questions. Try another topic or click Generate again.");
      } else if (parts.length > 0) {
        setNotice(parts.join(" "));
      }
      if (firebaseUser) logAiUsage(firebaseUser.uid, "question_generator", result.model, "success");
    } catch (err: any) {
      setError(err?.message || "Failed to generate questions.");
      if (firebaseUser) logAiUsage(firebaseUser.uid, "question_generator", lastModel || "gemini-3.5-flash-lite", "error");
    } finally {
      setLoading(false);
    }
  };

  const handleRegenerateOne = async (target: Question) => {
    // 1. Prefer instant swap from reserve pool (zero extra AI API call)
    if (reservePool.length > 0) {
      const [nextItem, ...rest] = reservePool;
      setReservePool(rest);
      setGenerated((prev) => prev.map((item) => (item.id === target.id ? nextItem : item)));
      setSubmittedIds((prev) => {
        const next = { ...prev };
        delete next[target.id];
        return next;
      });
      setNotice(`Swapped from reserve batch (0 extra AI requests · ${rest.length} left in reserve).`);
      setTimeout(() => setNotice(""), 2800);
      return;
    }

    // 2. Reserve empty — request a reusable batch of 12 instead of a wasteful count:1 call
    setRegeneratingId(target.id);
    setError("");
    try {
      const avoid = [
        ...Array.from(existingCourseStems).slice(0, 20),
        ...generated.map((g) => g.question),
      ];
      const result = await generateQuestionBatch({
        subject: selectedCourse ? selectedCourse.title : customSubject,
        courseCode: selectedCourse?.code || target.courseCode || "",
        courseId: selectedCourse?.id || target.courseId || "",
        topic: target.topic || topic || "Core Concepts",
        count: 12,
        questionType: target.questionType || questionType,
        difficulty: target.difficulty || difficulty,
        academicLevel: selectedCourse?.academicLevel || academicLevel,
        sourceMaterial,
        existingQuestions: avoid,
        bypassCache: true,
      });

      if (!result.questions[0]) {
        throw new Error("Could not generate a fresh replacement batch.");
      }
      const mapped = result.questions.map((q) => ({
        ...q,
        courseId: selectedCourse?.id || target.courseId,
        courseCode: selectedCourse?.code || target.courseCode,
        courseTitle: selectedCourse?.title || target.courseTitle,
        subject: selectedCourse ? selectedCourse.title : target.subject,
      }));
      const regenPool = [
        ...existingCourseDedupInputs,
        ...generated.filter((g) => g.id !== target.id).map((g, i) => toDedupCandidate(g, 900 + i)),
      ];
      const regenScreen = analyzeImportBatch(
        mapped.map((q, i) => toDedupCandidate(q, i + 1)),
        regenPool
      );
      const cleanMapped = mapped.filter((_, i) => {
        const cls = regenScreen.results[i]?.classification;
        return cls === "new" || cls === "legitimate_variation";
      });
      if (cleanMapped.length === 0) {
        throw new Error("Replacement batch overlapped existing questions. Please try again or pick a subtopic.");
      }
      const [replacement, ...newReserve] = cleanMapped;
      setGenerated((prev) => prev.map((item) => (item.id === target.id ? replacement : item)));
      setReservePool(newReserve);
      setLastModel(result.model);
      setLastCached(result.cached);
      setLastFallback(result.fallbackUsed);
      setSubmittedIds((prev) => {
        const next = { ...prev };
        delete next[target.id];
        return next;
      });
      setNotice(`Replaced question and cached ${newReserve.length} verified unique item(s) in reserve.`);
      setTimeout(() => setNotice(""), 3000);
      if (firebaseUser) logAiUsage(firebaseUser.uid, "question_generator", result.model, "success");
    } catch (err: any) {
      setError(err?.message || "Failed to regenerate item.");
    } finally {
      setRegeneratingId(null);
    }
  };

  const submitForReview = async (q: Question) => {
    if (!firebaseUser) {
      setError("Sign in to save questions to the course bank.");
      return;
    }
    const check = analyzeImportBatch([toDedupCandidate(q, 1)], existingCourseDedupInputs);
    const res = check.results[0];
    if (res && ["exact", "near", "semantic", "template"].includes(res.classification)) {
      setError(
        `Blocked save: ${res.classification} duplicate (${res.bestMatch?.confidence ?? 0}% match) of existing question "${res.bestMatch?.matchedQuestion?.slice(0, 90) || res.bestMatch?.matchedId}".`
      );
      return;
    }
    try {
      await saveBankQuestion(
        {
          ...q,
          courseId: selectedCourse?.id || q.courseId,
          courseCode: selectedCourse?.code || q.courseCode,
          courseTitle: selectedCourse?.title || q.courseTitle,
          subject: selectedCourse ? selectedCourse.title : q.subject,
          reviewStatus: isAdmin ? "approved" : "pending",
          sourceClassification: q.sourceClassification || "AI-GENERATED",
        },
        firebaseUser.uid
      );
      setSubmittedIds((prev) => ({ ...prev, [q.id]: true }));
      onQuestionsUpdated?.();
      setNotice(
        isAdmin
          ? `Question saved and approved in the ${selectedCourse?.code || q.subject} bank.`
          : "Submitted to the Admin Review Queue for approval before publishing."
      );
      setTimeout(() => setNotice(""), 3500);
    } catch (err: any) {
      setError(err?.message || "Could not save question.");
    }
  };

  const handleSaveAll = async () => {
    if (!firebaseUser) {
      setError("Sign in to save generated questions to Firestore.");
      return;
    }
    const unsaved = generated.filter((q) => !submittedIds[q.id]);
    if (unsaved.length === 0) return;

    const batchScreen = analyzeImportBatch(
      unsaved.map((q, idx) => toDedupCandidate(q, idx + 1)),
      existingCourseDedupInputs
    );
    const cleanUnsaved = unsaved.filter((_, idx) => {
      const cls = batchScreen.results[idx]?.classification;
      return cls === "new" || cls === "legitimate_variation" || cls === "needs_review";
    });
    const blockedCount = unsaved.length - cleanUnsaved.length;
    if (cleanUnsaved.length === 0) {
      setError(
        `Blocked all ${blockedCount} draft(s): detected as exact, near, semantic, or template duplicates of existing bank questions.`
      );
      return;
    }

    setSavingAll(true);
    setError("");
    try {
      const prepared = cleanUnsaved.map((q) => ({
        ...q,
        courseId: selectedCourse?.id || q.courseId,
        courseCode: selectedCourse?.code || q.courseCode,
        courseTitle: selectedCourse?.title || q.courseTitle,
        subject: selectedCourse ? selectedCourse.title : q.subject,
        reviewStatus: (isAdmin ? "approved" : "pending") as Question["reviewStatus"],
        sourceClassification: q.sourceClassification || "AI-GENERATED",
      }));
      await batchSaveBankQuestions(prepared, firebaseUser.uid);
      const nextMap = { ...submittedIds };
      for (const q of prepared) nextMap[q.id] = true;
      setSubmittedIds(nextMap);
      onQuestionsUpdated?.();
      setNotice(
        (isAdmin
          ? `Saved & approved ${prepared.length} question(s) into ${selectedCourse?.code || "the question bank"}.`
          : `Submitted ${prepared.length} question(s) to the Admin Review Queue.`) +
          (blockedCount > 0 ? ` (${blockedCount} duplicate draft(s) skipped.)` : "")
      );
    } catch (err: any) {
      setError(err?.message || "Batch save failed.");
    } finally {
      setSavingAll(false);
    }
  };

  const handleDeleteDraft = (id: string) => {
    setGenerated((prev) => prev.filter((q) => q.id !== id));
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setGenerated((prev) => prev.map((q) => (q.id === editing.id ? editing : q)));
    setEditing(null);
    setNotice("Draft question updated.");
    setTimeout(() => setNotice(""), 2000);
  };

  const duplicateDraftIds = useMemo(() => {
    if (generated.length === 0 || existingCourseDedupInputs.length === 0) return new Set<string>();
    const res = analyzeImportBatch(
      generated.map((q, idx) => toDedupCandidate(q, idx + 1)),
      existingCourseDedupInputs
    );
    const flagged = new Set<string>();
    res.results.forEach((r, idx) => {
      if (["exact", "near", "semantic", "template"].includes(r.classification)) {
        flagged.add(generated[idx].id);
      }
    });
    return flagged;
  }, [generated, existingCourseDedupInputs]);

  const isDuplicateOfBank = (q: Question) =>
    existingCourseStems.has(normalizeStem(q.question)) || duplicateDraftIds.has(q.id);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="border-b border-slate-200 dark:border-slate-800 pb-5 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-teal-600 dark:text-teal-400">
            Practise · Course-Isolated Question Synthesis
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            AI Question Generator
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-2xl">
            Generate duplicate-checked questions locked strictly to a selected course code, textbook, or uploaded lecture notes. Preview, edit, regenerate, or save permanently to the bank.
          </p>
        </div>
        {selectedCourse && (
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 py-2 rounded-lg shrink-0">
            <Layers className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            <span>
              {selectedCourse.code}: {existingCourseStems.size} existing in bank
            </span>
          </div>
        )}
      </div>

      <form
        onSubmit={handleGenerate}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 text-xs"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {activeCourses.length > 0 ? (
            <label className="space-y-1">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                Course (strict bank isolation)
              </span>
              <select
                value={selectedCourseId}
                onChange={(e) => {
                  setSelectedCourseId(e.target.value);
                  const found = activeCourses.find((c) => c.id === e.target.value);
                  if (found?.topics?.length) setTopic(found.topics[0]);
                }}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-medium"
              >
                <option value="">Custom Subject (not linked to a course)</option>
                {activeCourses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.title}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className="space-y-1">
              <span className="font-medium text-slate-700 dark:text-slate-300">Subject</span>
              <input
                type="text"
                required
                value={customSubject}
                onChange={(e) => setCustomSubject(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              />
            </label>
          )}

          {activeCourses.length > 0 && !selectedCourseId && (
            <label className="space-y-1">
              <span className="font-medium text-slate-700 dark:text-slate-300">Custom Subject</span>
              <input
                type="text"
                required
                value={customSubject}
                onChange={(e) => setCustomSubject(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              />
            </label>
          )}

          <label className="space-y-1">
            <span className="font-medium text-slate-700 dark:text-slate-300">Topic / Chapter</span>
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder={selectedCourse?.topics?.[0] || "e.g., Cell Structure & Organelles"}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
            />
          </label>

          <label className="space-y-1">
            <span className="font-medium text-slate-700 dark:text-slate-300">Question Format</span>
            <select
              value={questionType}
              onChange={(e) => setQuestionType(e.target.value as QuestionType)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
            >
              <option value="mcq">Multiple-Choice (MCQ)</option>
              <option value="true_false">True / False</option>
              <option value="fill_gap">Fill-in-the-Gap</option>
              <option value="short_answer">Short Answer</option>
              <option value="long_answer">Long Answer</option>
              <option value="essay">Essay</option>
              <option value="practical">Practical / Application</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="font-medium text-slate-700 dark:text-slate-300">Difficulty</span>
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as QuestionDifficulty)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
            >
              <option value="Easy">Easy</option>
              <option value="Intermediate">Intermediate</option>
              <option value="Advanced">Advanced</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="font-medium text-slate-700 dark:text-slate-300">Academic Level</span>
            <select
              value={academicLevel}
              onChange={(e) => setAcademicLevel(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
            >
              <option>JAMB / Pre-University</option>
              <option>100 Level University</option>
              <option>University Undergraduate</option>
              <option>Clinical / Final Year</option>
              <option>Postgraduate / Licensing</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="font-medium text-slate-700 dark:text-slate-300">Number of Questions</span>
            <select
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
            >
              <option value={5}>5 (fetches 12, 7 in reserve)</option>
              <option value={10}>10 (fetches 12, 2 in reserve)</option>
              <option value={12}>12 (recommended batch)</option>
              <option value={15}>15 (full batch)</option>
            </select>
          </label>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-1">
          <label className="space-y-1">
            <span className="font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-teal-600" />
              Source Textbook (optional — prioritizes textbook-grounded items)
            </span>
            <select
              value={selectedTextbookId}
              onChange={(e) => setSelectedTextbookId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
            >
              <option value="">Generate from course syllabus / pasted notes</option>
              {matchingTextbooks.map((tb) => (
                <option key={tb.id} value={tb.id}>
                  {tb.title} ({tb.subject})
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              Or paste lecture notes excerpt (optional)
            </span>
            <textarea
              rows={2}
              value={sourceMaterial}
              onChange={(e) => setSourceMaterial(e.target.value)}
              placeholder="Paste syllabus bullets or lecture notes..."
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white font-semibold flex items-center gap-2"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            <span>
              {loading
                ? `Generating for ${selectedCourse?.code || customSubject}...`
                : `Generate ${courseLabel}`}
            </span>
          </button>
          {loading && (
            <span className="text-[11px] text-slate-500">
              Checking against existing bank items & filtering duplicates...
            </span>
          )}
        </div>
      </form>

      {error && (
        <div className="p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {generated.length > 0 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Generated Drafts ({generated.length})
                </h2>
                {lastModel && (
                  <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-mono text-slate-600 dark:text-slate-300">
                    {lastModel}{lastCached ? " · cached" : ""}{lastFallback ? " · fallback" : ""}
                  </span>
                )}
                {reservePool.length > 0 && (
                  <span className="px-2 py-0.5 rounded bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 text-[11px] font-medium text-teal-700 dark:text-teal-300">
                    {reservePool.length} in reserve
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                Answers stay hidden until toggled so you can self-test before saving.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => setShowAllAnswers((prev) => !prev)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium flex items-center gap-1.5"
              >
                {showAllAnswers ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{showAllAnswers ? "Hide Keys" : "Reveal All Keys"}</span>
              </button>
              <button
                type="button"
                onClick={handleSaveAll}
                disabled={savingAll || generated.every((q) => submittedIds[q.id])}
                className="px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white font-semibold flex items-center gap-1.5"
              >
                {savingAll ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>
                  {isAdmin ? "Approve & Save All" : "Submit All for Review"}
                </span>
              </button>
              {onStartPracticeWithGenerated && (
                <button
                  type="button"
                  onClick={() => onStartPracticeWithGenerated(generated)}
                  className="px-3 py-1.5 rounded-lg border border-teal-500 text-teal-700 dark:text-teal-300 font-semibold"
                >
                  Practice Drafts
                </button>
              )}
            </div>
          </div>

          {generated.map((q, idx) => {
            const duplicate = isDuplicateOfBank(q);
            const revealed = showAllAnswers || Boolean(revealedIds[q.id]);
            const sourceBadge =
              q.sourceClassification === "VERIFIED"
                ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                : q.sourceClassification === "TEXTBOOK-BASED"
                ? "bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300"
                : "bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300";

            return (
              <div
                key={q.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-2 text-slate-500">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      #{idx + 1} · {q.courseCode || selectedCourse?.code || q.subject}
                    </span>
                    <span>{q.questionType?.toUpperCase()}</span>
                    <span>· {q.difficulty}</span>
                    <span className={`px-2 py-0.5 rounded font-semibold ${sourceBadge}`}>
                      {q.sourceClassification}
                    </span>
                    {duplicate && (
                      <span className="px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 font-semibold flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3" /> Possible duplicate
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setRevealedIds((prev) => ({ ...prev, [q.id]: !prev[q.id] }))
                      }
                      className="text-slate-600 dark:text-slate-300 hover:underline flex items-center gap-1"
                    >
                      {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      {revealed ? "Hide Key" : "Show Key"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditing(q)}
                      className="text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
                    >
                      <Pencil className="w-3.5 h-3.5" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRegenerateOne(q)}
                      disabled={regeneratingId === q.id}
                      className="text-amber-600 dark:text-amber-400 hover:underline flex items-center gap-1 disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${regeneratingId === q.id ? "animate-spin" : ""}`}
                      />
                      Regenerate
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteDraft(q.id)}
                      className="text-rose-600 dark:text-rose-400 hover:underline flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Remove
                    </button>
                    <button
                      type="button"
                      onClick={() => submitForReview(q)}
                      disabled={submittedIds[q.id]}
                      className="text-teal-600 dark:text-teal-400 hover:underline font-medium flex items-center gap-1 disabled:text-emerald-600"
                    >
                      {submittedIds[q.id] ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" /> Saved
                        </>
                      ) : (
                        <>
                          <BookmarkPlus className="w-3.5 h-3.5" /> {isAdmin ? "Approve & Save" : "Submit"}
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <p className="text-sm font-semibold text-slate-900 dark:text-white">{q.question}</p>

                {(q.option_a || q.option_b) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {["option_a", "option_b", "option_c", "option_d"].map((key, i) => {
                      const val = (q as any)[key];
                      if (!val) return null;
                      const letter = ["A", "B", "C", "D"][i];
                      return (
                        <div
                          key={key}
                          className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200"
                        >
                          <strong className="font-mono mr-1.5">{letter}.</strong>
                          {val}
                        </div>
                      );
                    })}
                  </div>
                )}

                {revealed && (
                  <div className="p-3 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900 text-emerald-900 dark:text-emerald-200 space-y-1">
                    <div>
                      <strong>Answer:</strong> {q.correct_answer}
                    </div>
                    <div>
                      <strong>Explanation:</strong> {q.explanation}
                    </div>
                    {q.reasoning && (
                      <div className="text-[11px] opacity-90">
                        <strong>Reasoning:</strong> {q.reasoning}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* INLINE EDIT MODAL */}
      {editing && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setEditing(null)}
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveEdit}
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-3 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Edit Draft Question</h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="block space-y-1">
              <span className="font-semibold">Question Stem</span>
              <textarea
                rows={3}
                required
                value={editing.question}
                onChange={(e) => setEditing({ ...editing, question: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(["option_a", "option_b", "option_c", "option_d"] as const).map((k, i) => (
                <label key={k} className="block space-y-1">
                  <span className="font-semibold">Option {["A", "B", "C", "D"][i]}</span>
                  <input
                    type="text"
                    value={(editing as any)[k] || ""}
                    onChange={(e) => setEditing({ ...editing, [k]: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                  />
                </label>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <span className="font-semibold">Correct Answer</span>
                <input
                  type="text"
                  required
                  value={String(editing.correct_answer)}
                  onChange={(e) => setEditing({ ...editing, correct_answer: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-semibold">Topic</span>
                <input
                  type="text"
                  value={editing.topic}
                  onChange={(e) => setEditing({ ...editing, topic: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="font-semibold">Explanation</span>
              <textarea
                rows={3}
                value={editing.explanation}
                onChange={(e) => setEditing({ ...editing, explanation: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-semibold"
              >
                Apply Changes
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
