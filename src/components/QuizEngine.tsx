import React, { useState, useEffect, useMemo } from "react";
import { MediqLogo } from "./MediqLogo";
import {
  AcademicCourse,
  EnglishQuestion,
  Question,
  QuestionBookmark,
  QuizAttempt,
  QuestionDifficulty,
  UserProfile,
} from "../types";
import { MOCK_SUBJECTS, MOCK_QUESTIONS } from "../data/mockData";
import { ACADEMIC_CATEGORIES, ENGLISH_TOPICS } from "../data/initialCourses";
import {
  saveDownloadedQuiz,
  isQuizDownloaded,
  getOfflineQuestions,
  saveOfflineAttempt,
  isOnline,
  cryptoShuffleLocal,
  getRecentQuestionIds,
  recordRecentQuestionIds,
  clearRecentQuestionIds,
  saveLocalActiveSession,
  loadLocalActiveSession,
  clearLocalActiveSession,
} from "../utils/offlineStorage";
import {
  saveActiveExamSession,
  loadActiveExamSession,
  clearActiveExamSession,
  batchSaveBankQuestions,
  logAiUsage,
} from "../services/firestoreService";
import { generateQuestionBatch } from "../services/questionGeneratorService";
import {
  analyzeImportBatch,
  DedupQuestionInput,
  selectDiverseQuestionsForSession,
} from "../../shared/semanticDedup";
import {
  BookOpen,
  Bookmark,
  CheckCircle2,
  XCircle,
  Clock,
  Download,
  RotateCcw,
  ArrowRight,
  ArrowLeft,
  WifiOff,
  Sparkles,
  FileSpreadsheet,
  Printer,
  FileText,
  Flag,
  Filter,
  Check,
  AlertCircle,
  Pause,
  Play,
  Loader2,
} from "lucide-react";

type CheckedFeedback = {
  isCorrect: boolean;
  correctOption: string;
  originalCorrectAnswer?: string;
  explanation?: string;
  source?: Question["source"];
};

type SessionQuestion = Question & {
  passage?: string;
  optionOrder?: string[];
  optionsShuffled?: boolean;
  originalCorrectAnswer?: string;
};

const POSITIONAL_OPTION_REGEX =
  /\b(all of the above|none of the above|all the above|none of these|all of these|both [a-d] and [a-d]|neither [a-d] nor [a-d]|only [a-d] and [a-d]|[a-d] and [a-d] only|above options?|above statements?|options? [a-d](?:\s*(?:and|or|,)\s*[a-d])+)\b/i;

function isSafeImageSrc(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return (
    trimmed.startsWith("/api/") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://")
  );
}

function shuffleOptionsForQuestion(q: SessionQuestion): SessionQuestion {
  const letters = ["A", "B", "C", "D"] as const;
  const origAns = String(q.correct_answer || "").trim().toUpperCase();
  if (!letters.includes(origAns as any)) return q;
  const opts = [q.option_a, q.option_b, q.option_c, q.option_d];
  if (opts.some((o) => !String(o || "").trim() || POSITIONAL_OPTION_REGEX.test(String(o || "")))) {
    return {
      ...q,
      optionOrder: ["A", "B", "C", "D"],
      optionsShuffled: false,
      originalCorrectAnswer: origAns,
    };
  }
  const entries = cryptoShuffleLocal([
    { orig: "A", text: q.option_a },
    { orig: "B", text: q.option_b },
    { orig: "C", text: q.option_c },
    { orig: "D", text: q.option_d },
  ]);
  const newAnsIdx = entries.findIndex((e) => e.orig === origAns);
  return {
    ...q,
    option_a: entries[0].text,
    option_b: entries[1].text,
    option_c: entries[2].text,
    option_d: entries[3].text,
    optionOrder: entries.map((e) => e.orig),
    optionsShuffled: true,
    originalCorrectAnswer: origAns,
    correct_answer: newAnsIdx >= 0 ? letters[newAnsIdx] : origAns,
  };
}

function englishToSessionQuestion(eq: EnglishQuestion): SessionQuestion {
  return {
    id: eq.id,
    question: eq.question,
    passage: eq.passage,
    questionType: eq.questionType || "mcq",
    option_a: eq.option_a,
    option_b: eq.option_b,
    option_c: eq.option_c,
    option_d: eq.option_d,
    correct_answer: eq.correct_answer,
    subject: "Use of English",
    topic: eq.topic,
    difficulty: eq.difficulty,
    explanation: eq.explanation,
    source: {
      title: "MedIQ Use of English Bank",
      author: "Editorial Team",
      reference: eq.topic,
    },
    sourceClassification: eq.sourceClassification,
    reviewStatus: eq.reviewStatus,
    academicLevel: eq.academicLevel,
    examCategory: eq.examCategory,
    diagramUrl: eq.diagramUrl,
    dedupClusterId: eq.dedupClusterId,
    dedupStatus: eq.dedupStatus,
    duplicateOfId: eq.duplicateOfId,
    createdBy: eq.createdBy,
    createdAt: eq.createdAt,
  };
}

interface QuizEngineProps {
  user?: UserProfile | null;
  initialSubject?: string;
  initialTopic?: string;
  initialBankScope?: "course" | "english";
  userId: string;
  bankQuestions?: Question[];
  courses?: AcademicCourse[];
  englishQuestions?: EnglishQuestion[];
  recentAttempts?: QuizAttempt[];
  bookmarks?: QuestionBookmark[];
  onToggleBookmark?: (q: Question, bankScope: "course" | "english") => void;
  negativeMarkingPenalty?: number;
  passingScorePercent?: number;
  defaultQuestionCount?: number;
  defaultDurationMinutes?: number;
  examInstructions?: string;
  explanationTiming?: "immediate" | "after_submit" | "hidden";
  showAnswersAfterSubmit?: boolean;
  randomizeOrder?: boolean;
  randomizeOptions?: boolean;
  onQuestionsUpdated?: () => void;
  onQuizComplete: (attempt: QuizAttempt) => void;
  onReturnToDashboard: () => void;
  onOpenPastQuestions?: () => void;
}

export const QuizEngine: React.FC<QuizEngineProps> = ({
  user,
  initialSubject = "Biology",
  initialTopic = "All",
  initialBankScope = "course",
  userId,
  bankQuestions = [],
  courses = [],
  englishQuestions = [],
  recentAttempts = [],
  bookmarks = [],
  onToggleBookmark,
  negativeMarkingPenalty = 0,
  passingScorePercent = 50,
  defaultQuestionCount = 10,
  defaultDurationMinutes = 30,
  examInstructions = "",
  explanationTiming = "after_submit",
  showAnswersAfterSubmit = true,
  randomizeOrder = true,
  randomizeOptions = true,
  onQuestionsUpdated,
  onQuizComplete,
  onReturnToDashboard,
  onOpenPastQuestions,
}) => {
  // Step State: "setup" | "quiz" | "result"
  const [stage, setStage] = useState<"setup" | "quiz" | "result">("setup");

  // Setup Form State
  const [bankScope, setBankScope] = useState<"course" | "english">(initialBankScope);
  const [selectedCategory, setSelectedCategory] = useState<string>(
    user?.academicCategory || "University"
  );
  const [selectedSubject, setSelectedSubject] = useState<string>(
    initialBankScope === "english" ? "Use of English" : initialSubject
  );
  const [selectedTopic, setSelectedTopic] = useState<string>(initialTopic);
  const [selectedDifficulty, setSelectedDifficulty] = useState<QuestionDifficulty | "All">("All");
  const normalizedDefaultCount = ([10, 20, 30, 50].includes(defaultQuestionCount) ? defaultQuestionCount : 10) as 10 | 20 | 30 | 50;
  const [questionCount, setQuestionCount] = useState<10 | 20 | 30 | 50>(normalizedDefaultCount);
  const [quizMode, setQuizMode] = useState<"Practice" | "Timed CBT">("Timed CBT");

  // Active Quiz State
  const [sessionId, setSessionId] = useState<string>("");
  const [sessionToken, setSessionToken] = useState<string>("");
  const [sessionDurationSeconds, setSessionDurationSeconds] = useState<number>(
    Math.max(1, defaultDurationMinutes || 30) * 60
  );
  const [bankNotice, setBankNotice] = useState<string>("");
  const [isStartingQuiz, setIsStartingQuiz] = useState<boolean>(false);
  const [quizQuestions, setQuizQuestions] = useState<SessionQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, "A" | "B" | "C" | "D">>({});
  const [checkedFeedback, setCheckedFeedback] = useState<Record<string, CheckedFeedback>>({});
  const [flaggedQuestions, setFlaggedQuestions] = useState<Record<string, boolean>>({});
  const [showExplanation, setShowExplanation] = useState<Record<string, boolean>>({});
  const [startTime, setStartTime] = useState<number>(0);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [showSubmitModal, setShowSubmitModal] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [isGeneratingCourseQs, setIsGeneratingCourseQs] = useState<boolean>(false);
  const autoSubmittedRef = React.useRef<boolean>(false);

  // Download & Offline State
  const [isDownloaded, setIsDownloaded] = useState<boolean>(false);
  const [downloadSuccessMsg, setDownloadSuccessMsg] = useState<string>("");
  const [offlineErrorMsg, setOfflineErrorMsg] = useState<string>("");

  // Result State
  const [lastAttempt, setLastAttempt] = useState<QuizAttempt | null>(null);
  const [reviewFilter, setReviewFilter] = useState<"all" | "incorrect" | "correct" | "flagged">("all");
  const [exportNotice, setExportNotice] = useState<string>("");

  // Sync incoming navigation params
  useEffect(() => {
    setBankScope(initialBankScope);
    if (initialBankScope === "english") {
      setSelectedSubject("Use of English");
    } else if (initialSubject) {
      setSelectedSubject(initialSubject);
    }
    setSelectedTopic(initialTopic || "All");
  }, [initialBankScope, initialSubject, initialTopic]);

  const activeCourses = useMemo(
    () => courses.filter((c) => c.isActive),
    [courses]
  );

  // Build subject/course options dynamically from Firestore courses + fallback mock subjects
  const subjectOptions = useMemo(() => {
    const out: { value: string; label: string; courseCode?: string; topics: string[] }[] = [];
    const seen = new Set<string>();
    for (const c of activeCourses) {
      const value = `${c.code} - ${c.title}`;
      seen.add(c.code.toUpperCase());
      seen.add(c.title.toLowerCase());
      out.push({
        value,
        label: `${c.code} — ${c.title} (${c.academicLevel})`,
        courseCode: c.code,
        topics: c.topics || [],
      });
    }
    for (const s of MOCK_SUBJECTS) {
      if (seen.has(s.name.toLowerCase())) continue;
      out.push({
        value: s.name,
        label: `${s.name} (${s.category})`,
        topics: s.topics || [],
      });
    }
    return out;
  }, [activeCourses]);

  // If user arrives with a courseCode or title, resolve cleanly to matching option value
  const resolvedSubjectValue = useMemo(() => {
    if (bankScope === "english") return "Use of English";
    const exact = subjectOptions.find((o) => o.value === selectedSubject);
    if (exact) return exact.value;
    const byCodeOrTitle = subjectOptions.find(
      (o) =>
        o.courseCode?.toUpperCase() === selectedSubject.toUpperCase() ||
        o.value.toLowerCase().includes(selectedSubject.toLowerCase())
    );
    return byCodeOrTitle?.value || subjectOptions[0]?.value || selectedSubject;
  }, [bankScope, selectedSubject, subjectOptions]);

  const currentSubjectOption = subjectOptions.find((o) => o.value === resolvedSubjectValue);
  const availableTopics = useMemo(() => {
    if (bankScope === "english") {
      const dynamicEnglishTopics = englishQuestions.map((q) => q.topic).filter(Boolean);
      return Array.from(new Set([...ENGLISH_TOPICS, ...dynamicEnglishTopics]));
    }
    return currentSubjectOption?.topics || [];
  }, [bankScope, currentSubjectOption, englishQuestions]);

  const bookmarkedIds = useMemo(
    () => new Set(bookmarks.map((b) => b.questionId)),
    [bookmarks]
  );

  const combinedQuestions = useMemo<SessionQuestion[]>(() => {
    const map = new Map<string, SessionQuestion>();
    for (const q of bankQuestions) {
      if (q.reviewStatus === "archived" || q.dedupStatus === "archived_duplicate") continue;
      map.set(q.id, q);
    }
    for (const mq of MOCK_QUESTIONS) {
      if (!map.has(mq.id)) map.set(mq.id, mq);
    }
    return Array.from(map.values());
  }, [bankQuestions]);

  const englishPool = useMemo<SessionQuestion[]>(
    () =>
      englishQuestions
        .filter((q) => q.reviewStatus !== "archived" && q.dedupStatus !== "archived_duplicate")
        .map(englishToSessionQuestion),
    [englishQuestions]
  );

  // Persist active session state across refresh/navigation (for both signed-in and guest users)
  const persistActiveCbtSnapshot = (overrides?: Partial<{
    questions: SessionQuestion[];
    selectedAnswers: Record<string, "A" | "B" | "C" | "D">;
    flaggedQuestions: Record<string, boolean>;
    checkedFeedback: Record<string, CheckedFeedback>;
    currentIndex: number;
    elapsedSeconds: number;
    durationSeconds: number;
    sessionId: string;
    sessionToken: string;
    mode: "Practice" | "Timed CBT";
    subject: string;
    topic: string;
    bankScope: "course" | "english";
    bankNotice: string;
  }>) => {
    const qs = overrides?.questions || quizQuestions;
    if (qs.length === 0) return;
    const dur = overrides?.durationSeconds ?? sessionDurationSeconds;
    const elapsed = overrides?.elapsedSeconds ?? elapsedSeconds;
    const payload = {
      sessionId: overrides?.sessionId ?? sessionId,
      sessionToken: overrides?.sessionToken ?? sessionToken,
      bankScope: overrides?.bankScope ?? bankScope,
      subject: overrides?.subject ?? resolvedSubjectValue,
      topic: overrides?.topic ?? selectedTopic,
      difficulty: selectedDifficulty,
      mode: overrides?.mode ?? quizMode,
      durationSeconds: dur,
      remainingSeconds: Math.max(0, dur - elapsed),
      elapsedSeconds: elapsed,
      currentIndex: overrides?.currentIndex ?? currentIndex,
      questionIds: qs.map((q) => q.id),
      questions: qs,
      selectedAnswers: overrides?.selectedAnswers ?? selectedAnswers,
      flaggedQuestions: overrides?.flaggedQuestions ?? flaggedQuestions,
      checkedFeedback: overrides?.checkedFeedback ?? checkedFeedback,
      bankNotice: overrides?.bankNotice ?? bankNotice,
    };
    saveLocalActiveSession("cbt", userId, payload);
    if (userId && userId !== "guest" && isOnline()) {
      saveActiveExamSession(userId, payload);
    }
  };

  // Resume refresh-interrupted CBT session identically (never reshuffle on refresh)
  useEffect(() => {
    if (stage !== "setup") return;
    let active = true;

    const restoreFromSnapshot = (snap: Record<string, any> | null) => {
      if (!active || !snap) return false;
      const allLookup = [...combinedQuestions, ...englishPool];
      let restored: SessionQuestion[] = [];
      if (Array.isArray(snap.questions) && snap.questions.length > 0) {
        restored = snap.questions;
      } else if (Array.isArray(snap.questionIds) && snap.questionIds.length > 0) {
        restored = (snap.questionIds as string[])
          .map((id) => allLookup.find((q) => q.id === id))
          .filter((x): x is SessionQuestion => Boolean(x));
      }
      if (restored.length === 0) return false;

      if (snap.bankScope === "english" || snap.subject === "Use of English") {
        setBankScope("english");
      } else {
        setBankScope("course");
      }
      if (snap.subject) setSelectedSubject(snap.subject);
      setSelectedTopic(snap.topic || "All");
      if (snap.difficulty) setSelectedDifficulty(snap.difficulty);
      setQuizMode(snap.mode === "Practice" ? "Practice" : "Timed CBT");
      setSessionId(snap.sessionId || "");
      setSessionToken(snap.sessionToken || "");
      setSessionDurationSeconds(
        Number(snap.durationSeconds) || Math.max(1, defaultDurationMinutes || 30) * 60
      );
      setBankNotice(snap.bankNotice || "");
      setQuizQuestions(restored);
      setSelectedAnswers(snap.selectedAnswers || {});
      setCheckedFeedback(snap.checkedFeedback || {});
      setFlaggedQuestions(snap.flaggedQuestions || {});
      setCurrentIndex(Math.min(Number(snap.currentIndex) || 0, restored.length - 1));
      const elapsed = Number(snap.elapsedSeconds) || 0;
      setStartTime(Date.now() - elapsed * 1000);
      setElapsedSeconds(elapsed);
      autoSubmittedRef.current = false;
      setStage("quiz");
      return true;
    };

    const localSnap = loadLocalActiveSession("cbt", userId);
    if (restoreFromSnapshot(localSnap)) {
      return () => {
        active = false;
      };
    }

    if (userId && userId !== "guest") {
      loadActiveExamSession(userId).then((snap) => {
        restoreFromSnapshot(snap);
      });
    }

    return () => {
      active = false;
    };
  }, [userId]);

  useEffect(() => {
    setIsDownloaded(isQuizDownloaded(resolvedSubjectValue, selectedTopic));
  }, [resolvedSubjectValue, selectedTopic]);

  const matchesSelectedCourse = (q: SessionQuestion) => {
    if (bankScope === "english") return true;
    const opt = currentSubjectOption;
    if (opt?.courseCode) {
      const targetCode = opt.courseCode.toUpperCase();
      if (q.courseCode) return q.courseCode.toUpperCase() === targetCode;
      return q.subject?.toUpperCase() === targetCode || q.subject?.toUpperCase().startsWith(targetCode + " ");
    }
    const lowerTarget = resolvedSubjectValue.toLowerCase();
    return (
      q.subject.toLowerCase() === lowerTarget ||
      (q.courseTitle ? lowerTarget.includes(q.courseTitle.toLowerCase()) : false)
    );
  };

  const selectedCourseObj = useMemo(
    () =>
      activeCourses.find(
        (c) =>
          currentSubjectOption?.courseCode &&
          c.code.toUpperCase() === currentSubjectOption.courseCode.toUpperCase()
      ) || null,
    [activeCourses, currentSubjectOption]
  );

  // Strict available pool count matching all selected CBT filters
  const filteredPoolForSetup = useMemo(() => {
    const base = bankScope === "english" ? englishPool : combinedQuestions;
    const seenIds = new Set<string>();
    const out: SessionQuestion[] = [];
    for (const q of base) {
      if (seenIds.has(q.id)) continue;
      if (bankScope === "course" && !matchesSelectedCourse(q)) continue;
      if (selectedTopic !== "All" && q.topic !== selectedTopic) continue;
      if (selectedDifficulty !== "All" && q.difficulty !== selectedDifficulty) continue;
      seenIds.add(q.id);
      out.push(q);
    }
    return out;
  }, [
    bankScope,
    englishPool,
    combinedQuestions,
    currentSubjectOption,
    resolvedSubjectValue,
    selectedTopic,
    selectedDifficulty,
  ]);

  const availablePoolCount = filteredPoolForSetup.length;

  // Handle Download for Offline Use
  const handleDownloadQuiz = () => {
    const basePool = bankScope === "english" ? englishPool : combinedQuestions;
    let questionsToCache = basePool.filter(matchesSelectedCourse);
    if (selectedTopic !== "All") {
      questionsToCache = questionsToCache.filter((q) => q.topic === selectedTopic);
    }

    if (questionsToCache.length === 0) {
      questionsToCache = basePool.slice(0, 10);
    }

    saveDownloadedQuiz(resolvedSubjectValue, selectedTopic, questionsToCache);
    setIsDownloaded(true);
    setDownloadSuccessMsg(`Downloaded ${questionsToCache.length} questions for offline access!`);
    setTimeout(() => setDownloadSuccessMsg(""), 3000);
  };

  // Start Quiz Action (Server CSPRNG selection + option shuffling with offline crypto fallback)
  const handleStartQuiz = async () => {
    if (isStartingQuiz) return;
    setOfflineErrorMsg("");
    setBankNotice("");
    setIsStartingQuiz(true);
    autoSubmittedRef.current = false;

    const online = isOnline();
    const scopeKey = `cbt_${bankScope}_${currentSubjectOption?.courseCode || resolvedSubjectValue}_${selectedTopic}_${selectedDifficulty}`;
    const recentIds = getRecentQuestionIds(userId, scopeKey);

    try {
      if (!online) {
        const offlineCached = getOfflineQuestions(resolvedSubjectValue, selectedTopic);
        if (!offlineCached || offlineCached.length === 0) {
          setOfflineErrorMsg(
            "This quiz is not available offline. Connect to the internet and download it first."
          );
          return;
        }
        const uniqueMap = new Map<string, SessionQuestion>();
        for (const q of offlineCached) {
          if (q.reviewStatus === "archived" || q.dedupStatus === "archived_duplicate") continue;
          if (selectedTopic !== "All" && q.topic !== selectedTopic) continue;
          if (selectedDifficulty !== "All" && q.difficulty !== selectedDifficulty) continue;
          if (!uniqueMap.has(q.id)) uniqueMap.set(q.id, q);
        }
        const uniquePool = Array.from(uniqueMap.values());
        if (uniquePool.length === 0) {
          setOfflineErrorMsg("No offline cached questions match the selected topic and difficulty filters.");
          return;
        }
        const recentSet = new Set(recentIds);
        const unseen = cryptoShuffleLocal(uniquePool.filter((q) => !recentSet.has(q.id)));
        const seen = cryptoShuffleLocal(uniquePool.filter((q) => recentSet.has(q.id)));
        const diversePool = selectDiverseQuestionsForSession([...unseen, ...seen]);
        const takeCount = Math.min(questionCount, diversePool.length);
        const combined = cryptoShuffleLocal(diversePool.slice(0, takeCount));
        const prepared = combined.map((q) =>
          randomizeOptions ? shuffleOptionsForQuestion(q) : q
        );

        const notice =
          diversePool.length < questionCount
            ? `Selected ${prepared.length} unique questions (all ${diversePool.length} matching unique-concept questions available offline out of ${questionCount} requested).`
            : "";
        const durationSecs = Math.max(1, defaultDurationMinutes || 30) * 60;

        if (diversePool.filter((q) => !recentSet.has(q.id)).length < takeCount) {
          clearRecentQuestionIds(userId, scopeKey);
        }
        recordRecentQuestionIds(userId, scopeKey, prepared.map((q) => q.id));

        setSessionId("");
        setSessionToken("");
        setSessionDurationSeconds(durationSecs);
        setBankNotice(notice);
        setQuizQuestions(prepared);
        setCurrentIndex(0);
        setSelectedAnswers({});
        setCheckedFeedback({});
        setFlaggedQuestions({});
        setShowExplanation({});
        setStartTime(Date.now());
        setElapsedSeconds(0);
        setIsPaused(false);
        setShowSubmitModal(false);
        setStage("quiz");

        persistActiveCbtSnapshot({
          sessionId: "",
          sessionToken: "",
          questions: prepared,
          selectedAnswers: {},
          flaggedQuestions: {},
          checkedFeedback: {},
          currentIndex: 0,
          elapsedSeconds: 0,
          durationSeconds: durationSecs,
          bankNotice: notice,
        });
        return;
      }

      if (filteredPoolForSetup.length === 0) {
        setOfflineErrorMsg(
          bankScope === "english"
            ? "No published Use of English questions match your selected topic and difficulty filters."
            : `No approved questions match your selected filters for ${currentSubjectOption?.courseCode || resolvedSubjectValue}. Use Generate & Save below or adjust your topic/difficulty filter.`
        );
        return;
      }

      const resp = await fetch("/api/cbt/sessions/start", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-mediq-user": userId || "guest",
        },
        body: JSON.stringify({
          userId: userId || "guest",
          sessionType: "cbt",
          mode: quizMode,
          requestedCount: questionCount,
          durationMinutes: Math.max(1, defaultDurationMinutes || 30),
          shuffleOptions: randomizeOptions,
          filters: {
            bankScope,
            pathway: selectedCategory,
            subject: bankScope === "english" ? "Use of English" : resolvedSubjectValue,
            courseCode: bankScope === "english" ? undefined : currentSubjectOption?.courseCode,
            topic: selectedTopic,
            difficulty: selectedDifficulty,
          },
          recentQuestionIds: recentIds,
          candidateQuestions: filteredPoolForSetup,
        }),
      });

      const data = await resp.json();
      if (!resp.ok || !data?.success) {
        throw new Error(data?.error || "Unable to initialise randomised CBT session.");
      }
      if (data.empty || !data.session || !Array.isArray(data.session.questions) || data.session.questions.length === 0) {
        setOfflineErrorMsg(
          `No valid questions matched ${currentSubjectOption?.courseCode || resolvedSubjectValue} (${selectedTopic} · ${selectedDifficulty}).`
        );
        return;
      }

      const s = data.session;
      const prepared: SessionQuestion[] = s.questions.map((sq: any) => ({
        ...sq,
        correct_answer: "",
        explanation: "",
      }));

      if (s.unseenPoolExhausted) {
        clearRecentQuestionIds(userId, scopeKey);
      }
      recordRecentQuestionIds(userId, scopeKey, prepared.map((q) => q.id));

      const notice = s.insufficientBank
        ? `Selected ${s.selectedCount} unique questions (all ${s.totalPoolCount} available matching your filters out of ${s.requestedCount} requested). No duplicate questions were included.`
        : "";
      const durationSecs = Number(s.durationSeconds) || Math.max(1, defaultDurationMinutes || 30) * 60;

      setSessionId(s.sessionId);
      setSessionToken(s.sessionToken);
      setSessionDurationSeconds(durationSecs);
      setBankNotice(notice);
      setQuizQuestions(prepared);
      setCurrentIndex(0);
      setSelectedAnswers({});
      setCheckedFeedback({});
      setFlaggedQuestions({});
      setShowExplanation({});
      setStartTime(Date.now());
      setElapsedSeconds(0);
      setIsPaused(false);
      setShowSubmitModal(false);
      setStage("quiz");

      persistActiveCbtSnapshot({
        sessionId: s.sessionId,
        sessionToken: s.sessionToken,
        questions: prepared,
        selectedAnswers: {},
        flaggedQuestions: {},
        checkedFeedback: {},
        currentIndex: 0,
        elapsedSeconds: 0,
        durationSeconds: durationSecs,
        bankNotice: notice,
      });
    } catch (err: any) {
      setOfflineErrorMsg(err?.message || "Failed to start CBT assessment.");
    } finally {
      setIsStartingQuiz(false);
    }
  };

  // One-click generate & save questions strictly for the currently selected course
  const handleGenerateForCourse = async () => {
    if (bankScope === "english") return;
    setIsGeneratingCourseQs(true);
    setOfflineErrorMsg("");
    try {
      const code = currentSubjectOption?.courseCode || "";
      const title = selectedCourseObj?.title || resolvedSubjectValue;
      const targetTopic = selectedTopic !== "All" ? selectedTopic : availableTopics[0] || "Core Concepts";
      const existingStems = combinedQuestions
        .filter(matchesSelectedCourse)
        .map((q) => q.question)
        .slice(0, 25);

      const batchCount = Math.min(15, Math.max(12, questionCount));
      const result = await generateQuestionBatch({
        subject: title,
        courseCode: code,
        courseId: selectedCourseObj?.id || "",
        topic: targetTopic,
        count: batchCount,
        questionType: "mcq",
        difficulty: selectedDifficulty === "All" ? "Intermediate" : selectedDifficulty,
        academicLevel: selectedCourseObj?.academicLevel || "100 Level University",
        existingQuestions: existingStems,
      });

      if (!Array.isArray(result.questions) || result.questions.length === 0) {
        throw new Error("No questions were generated.");
      }

      if (userId && userId !== "guest" && isOnline()) {
        logAiUsage(userId, "quiz_engine_generate", result.model, "success");
      }

      const isUserAdmin = user?.role === "admin" || user?.role === "super_admin";
      const allGenerated: SessionQuestion[] = result.questions.map((q: Question) => ({
        ...q,
        courseId: selectedCourseObj?.id || q.courseId,
        courseCode: code || q.courseCode,
        courseTitle: title,
        subject: title,
        reviewStatus: isUserAdmin ? "approved" : "pending",
      }));

      // Deduplicate semantically against active course bank + within batch BEFORE saving to Firestore
      const existingCoursePool: DedupQuestionInput[] = combinedQuestions
        .filter(
          (q) =>
            matchesSelectedCourse(q) &&
            q.reviewStatus !== "archived" &&
            q.dedupStatus !== "archived_duplicate"
        )
        .map((q) => ({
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
          bankScope: "course",
        }));

      const screen = analyzeImportBatch(
        allGenerated.map((q, idx) => ({
          id: q.id || `qe_gen_${idx}`,
          rowNumber: idx + 1,
          question: q.question,
          questionType: q.questionType,
          option_a: q.option_a,
          option_b: q.option_b,
          option_c: q.option_c,
          option_d: q.option_d,
          correct_answer: q.correct_answer,
          subject: title,
          topic: q.topic,
          courseId: q.courseId,
          courseCode: q.courseCode,
          explanation: q.explanation,
          learningObjective: q.learningObjective,
          bankScope: "course",
        })),
        existingCoursePool
      );
      const cleanToSave = allGenerated.filter((_, idx) => {
        const cls = screen.results[idx]?.classification;
        return cls === "new" || cls === "legitimate_variation" || cls === "needs_review";
      });

      // Only persist unique generated items to Firestore
      if (cleanToSave.length > 0 && userId && userId !== "guest" && isOnline()) {
        await batchSaveBankQuestions(cleanToSave, userId).catch(() => {});
        onQuestionsUpdated?.();
      }

      const sessionCandidates = selectDiverseQuestionsForSession(
        cryptoShuffleLocal(cleanToSave.length > 0 ? cleanToSave : allGenerated).map((q) => ({
          ...q,
          bankScope: "course" as const,
        }))
      ) as SessionQuestion[];

      const sessionSlice = sessionCandidates.slice(
        0,
        Math.min(questionCount, sessionCandidates.length)
      );
      const prepared = sessionSlice.map((q) =>
        randomizeOptions ? shuffleOptionsForQuestion(q) : q
      );
      const durationSecs = Math.max(1, defaultDurationMinutes || 30) * 60;

      setSessionId("");
      setSessionToken("");
      setSessionDurationSeconds(durationSecs);
      setBankNotice("");
      setQuizQuestions(prepared);
      setCurrentIndex(0);
      setSelectedAnswers({});
      setCheckedFeedback({});
      setFlaggedQuestions({});
      setShowExplanation({});
      setStartTime(Date.now());
      setElapsedSeconds(0);
      setIsPaused(false);
      setStage("quiz");

      persistActiveCbtSnapshot({
        sessionId: "",
        sessionToken: "",
        questions: prepared,
        selectedAnswers: {},
        flaggedQuestions: {},
        checkedFeedback: {},
        currentIndex: 0,
        elapsedSeconds: 0,
        durationSeconds: durationSecs,
        bankNotice: "",
      });
    } catch (err: any) {
      setOfflineErrorMsg(err?.message || "Failed to generate course-specific questions.");
    } finally {
      setIsGeneratingCourseQs(false);
    }
  };

  // Timer Effect (respects Pause / Resume & saves elapsed progress cleanly every 5s)
  useEffect(() => {
    let timer: any;
    if (stage === "quiz" && !isPaused) {
      timer = setInterval(() => {
        setElapsedSeconds((prev) => {
          const next = prev + 1;
          if (next % 5 === 0) {
            saveLocalActiveSession("cbt", userId, {
              sessionId,
              sessionToken,
              bankScope,
              subject: resolvedSubjectValue,
              topic: selectedTopic,
              difficulty: selectedDifficulty,
              mode: quizMode,
              durationSeconds: sessionDurationSeconds,
              remainingSeconds: Math.max(0, sessionDurationSeconds - next),
              elapsedSeconds: next,
              currentIndex,
              questionIds: quizQuestions.map((q) => q.id),
              questions: quizQuestions,
              selectedAnswers,
              flaggedQuestions,
              checkedFeedback,
              bankNotice,
            });
          }
          return next;
        });
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [stage, isPaused, sessionId, sessionToken, currentIndex, selectedAnswers, flaggedQuestions, checkedFeedback]);

  // Auto-submit when Timed CBT duration reaches zero
  useEffect(() => {
    if (
      stage === "quiz" &&
      quizMode === "Timed CBT" &&
      !isPaused &&
      sessionDurationSeconds > 0 &&
      elapsedSeconds >= sessionDurationSeconds &&
      !autoSubmittedRef.current
    ) {
      autoSubmittedRef.current = true;
      handleFinishQuiz();
    }
  }, [stage, quizMode, isPaused, elapsedSeconds, sessionDurationSeconds]);

  // Persist navigation index when moving between questions
  useEffect(() => {
    if (stage === "quiz" && quizQuestions.length > 0) {
      persistActiveCbtSnapshot({ currentIndex });
    }
  }, [currentIndex]);

  // Handle Option Selection
  const handleSelectOption = async (questionId: string, option: "A" | "B" | "C" | "D") => {
    const nextAnswers = { ...selectedAnswers, [questionId]: option };
    setSelectedAnswers(nextAnswers);

    let nextFeedback = checkedFeedback;
    if (quizMode === "Practice") {
      setShowExplanation((prev) => ({ ...prev, [questionId]: true }));
      if (sessionId && sessionToken && isOnline()) {
        try {
          const resp = await fetch(`/api/cbt/sessions/${encodeURIComponent(sessionId)}/check`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-cbt-token": sessionToken,
              "x-mediq-user": userId || "guest",
            },
            body: JSON.stringify({ questionId, selectedOption: option, sessionToken }),
          });
          const data = await resp.json();
          if (resp.ok && data?.success && data.result) {
            nextFeedback = {
              ...checkedFeedback,
              [questionId]: {
                isCorrect: Boolean(data.result.isCorrect),
                correctOption: data.result.correctOption,
                originalCorrectAnswer: data.result.originalCorrectAnswer,
                explanation: data.result.explanation || "",
                source: data.result.source,
              },
            };
            setCheckedFeedback(nextFeedback);
            setQuizQuestions((prev) =>
              prev.map((q) =>
                q.id === questionId
                  ? {
                      ...q,
                      correct_answer: data.result.correctOption,
                      originalCorrectAnswer: data.result.originalCorrectAnswer,
                      explanation: data.result.explanation || q.explanation,
                    }
                  : q
              )
            );
          }
        } catch {
          // Graceful fallback if connection drops mid-practice
        }
      }
    }

    persistActiveCbtSnapshot({
      selectedAnswers: nextAnswers,
      checkedFeedback: nextFeedback,
    });
  };

  const toggleFlagQuestion = (questionId: string) => {
    setFlaggedQuestions((prev) => {
      const next = { ...prev, [questionId]: !prev[questionId] };
      persistActiveCbtSnapshot({ flaggedQuestions: next });
      return next;
    });
  };

  // Finish Quiz (grades via authoritative server session when available, with offline fallback)
  const handleFinishQuiz = async () => {
    if (quizQuestions.length === 0 || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const total = quizQuestions.length;
      let correctCount = 0;
      let incorrectCount = 0;
      let unansweredCount = 0;
      let scorePct = 0;
      let finalQuestions = quizQuestions;
      let userAnswersPayload: QuizAttempt["userAnswers"] = [];

      let gradedRemotely = false;
      if (isOnline() && sessionId && sessionToken) {
        try {
          const resp = await fetch(`/api/cbt/sessions/${encodeURIComponent(sessionId)}/grade`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-cbt-token": sessionToken,
              "x-mediq-user": userId || "guest",
            },
            body: JSON.stringify({
              sessionToken,
              answers: selectedAnswers,
              negativeMarkingPenalty,
              passingScorePercent,
            }),
          });
          const json = await resp.json();
          if (resp.ok && json?.success && json.grading && Array.isArray(json.grading.results)) {
            correctCount = json.grading.correctCount;
            incorrectCount = json.grading.incorrectCount;
            unansweredCount = json.grading.unansweredCount;
            scorePct = json.grading.scorePercentage;

            const resultMap = new Map<string, any>();
            for (const r of json.grading.results) {
              resultMap.set(r.questionId, r);
            }

            finalQuestions = quizQuestions.map((q) => {
              const r = resultMap.get(q.id);
              if (!r) return q;
              return {
                ...q,
                correct_answer: r.correctOption || q.correct_answer,
                originalCorrectAnswer: r.originalCorrectAnswer || q.originalCorrectAnswer,
                optionOrder: r.optionOrder || q.optionOrder,
                explanation: r.explanation || q.explanation || "",
                source: r.source || q.source,
              };
            });

            userAnswersPayload = finalQuestions.map((q) => {
              const r = resultMap.get(q.id);
              const sel = String(selectedAnswers[q.id] || "").trim().toUpperCase();
              return {
                questionId: q.id,
                selectedOption: sel,
                originalCorrectAnswer: r?.originalCorrectAnswer || q.originalCorrectAnswer,
                optionOrder: r?.optionOrder || q.optionOrder,
                isCorrect: Boolean(r?.isCorrect),
                timeSpentSeconds: Math.round(elapsedSeconds / total),
                isFlagged: !!flaggedQuestions[q.id],
              };
            });
            gradedRemotely = true;
          }
        } catch {
          gradedRemotely = false;
        }
      }

      if (!gradedRemotely && isOnline() && quizQuestions.every((q) => Boolean(q.correct_answer))) {
        try {
          const resp = await fetch("/api/cbt/grade", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              negativeMarkingPenalty,
              passingScorePercent,
              items: quizQuestions.map((q) => ({
                questionId: q.id,
                selectedOption: selectedAnswers[q.id] || "",
                correctAnswer: q.correct_answer,
              })),
            }),
          });
          const json = await resp.json();
          if (resp.ok && json?.success && json.grading) {
            correctCount = json.grading.correctCount;
            incorrectCount = json.grading.incorrectCount;
            unansweredCount = json.grading.unansweredCount;
            scorePct = json.grading.scorePercentage;
            gradedRemotely = true;
          }
        } catch {
          gradedRemotely = false;
        }
      }

      if (!gradedRemotely) {
        finalQuestions.forEach((q) => {
          const ans = String(selectedAnswers[q.id] || "").trim().toUpperCase();
          const expected = String(q.correct_answer || "").trim().toUpperCase();
          if (!ans) {
            unansweredCount++;
          } else if (expected && ans === expected) {
            correctCount++;
          } else {
            incorrectCount++;
          }
        });
        const penalty = Math.max(0, Math.min(Number(negativeMarkingPenalty) || 0, 1));
        const rawNet = Math.max(0, correctCount - incorrectCount * penalty);
        scorePct = Math.min(100, Math.max(0, Math.round((rawNet / total) * 100)));
      }

      if (userAnswersPayload.length === 0) {
        userAnswersPayload = finalQuestions.map((q) => {
          const sel = String(selectedAnswers[q.id] || "").trim().toUpperCase();
          const exp = String(q.correct_answer || "").trim().toUpperCase();
          return {
            questionId: q.id,
            selectedOption: sel,
            originalCorrectAnswer: q.originalCorrectAnswer,
            optionOrder: q.optionOrder,
            isCorrect: Boolean(exp && sel === exp),
            timeSpentSeconds: Math.round(elapsedSeconds / total),
            isFlagged: !!flaggedQuestions[q.id],
          };
        });
      }

      setQuizQuestions(finalQuestions);

      const attempt: QuizAttempt = {
        id: `attempt-${Date.now()}`,
        sessionId: sessionId || undefined,
        userId,
        date: new Date().toISOString().replace("T", " ").slice(0, 16),
        category: bankScope === "english" ? "Use of English" : selectedCategory,
        subject: bankScope === "english" ? "Use of English" : resolvedSubjectValue,
        courseId: bankScope === "english" ? undefined : selectedCourseObj?.id,
        courseCode: bankScope === "english" ? undefined : currentSubjectOption?.courseCode,
        topic: selectedTopic,
        difficulty: selectedDifficulty,
        questionIds: finalQuestions.map((q) => q.id),
        totalQuestions: total,
        correctCount,
        incorrectCount,
        unansweredCount,
        scorePercentage: scorePct,
        timeTakenSeconds: elapsedSeconds,
        mode: quizMode,
        userAnswers: userAnswersPayload,
        isSynced: isOnline(),
      };

      clearLocalActiveSession("cbt", userId);
      if (userId && userId !== "guest") {
        clearActiveExamSession(userId);
      }

      saveOfflineAttempt(attempt);
      setLastAttempt(attempt);
      onQuizComplete(attempt);
      setShowSubmitModal(false);
      setStage("result");
    } finally {
      setIsSubmitting(false);
    }
  };

  // PRINT / EXPORT HANDLERS
  const handlePrint = () => {
    window.print();
  };

  const handleExportMarkdown = () => {
    if (!lastAttempt) return;

    const studentName = user?.fullName || "Student / Candidate";
    const studentType = user?.userType || "Academic Candidate";
    const institution = user?.preferredInstitution || user?.institution || "MEDIQ Learning Network";
    const timeFormatted = `${Math.floor(lastAttempt.timeTakenSeconds / 60)}m ${lastAttempt.timeTakenSeconds % 60}s`;

    let md = `# MEDIQ Platform - Diagnostic Examination & Study Review Report\n\n`;
    md += `**Candidate:** ${studentName} (${studentType})\n`;
    md += `**Institution / Center:** ${institution}\n`;
    md += `**Subject:** ${lastAttempt.subject}\n`;
    md += `**Topic:** ${lastAttempt.topic}\n`;
    md += `**Date:** ${lastAttempt.date}\n`;
    md += `**Mode:** ${lastAttempt.mode || "Timed CBT"}\n`;
    md += `**Score:** ${lastAttempt.scorePercentage}% (${lastAttempt.correctCount}/${lastAttempt.totalQuestions} Correct)\n`;
    md += `**Time Elapsed:** ${timeFormatted}\n`;
    md += `\n---\n\n## Question-by-Question Analysis & Diagnostic Rationale\n\n`;

    quizQuestions.forEach((q, idx) => {
      const selected = selectedAnswers[q.id] || "None Selected";
      const isCorrect = selected === q.correct_answer;
      const statusBadge = isCorrect ? "✓ CORRECT" : "✗ INCORRECT";

      md += `### Question ${idx + 1} [${statusBadge}] - ${q.difficulty} (${q.topic})\n\n`;
      md += `${q.question}\n\n`;
      md += `- A. ${q.option_a}\n`;
      md += `- B. ${q.option_b}\n`;
      md += `- C. ${q.option_c}\n`;
      md += `- D. ${q.option_d}\n\n`;
      md += `**Candidate Answer:** Option ${selected}\n`;
      md += `**Official Answer:** Option ${q.correct_answer}\n\n`;
      md += `**Clinical Rationale:**\n${q.explanation}\n\n`;
      md += `**Source Reference:** ${q.source.title} (${q.source.author}, ${q.source.reference})\n\n`;
      md += `---\n\n`;
    });

    md += `\n*Generated by MEDIQ Exam Engine on ${new Date().toLocaleString()}*\n`;

    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `MEDIQ_Study_Report_${lastAttempt.subject.replace(/\s+/g, "_")}_${new Date().toISOString().slice(0, 10)}.md`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    setExportNotice("Study Report (.md) downloaded successfully!");
    setTimeout(() => setExportNotice(""), 3500);
  };

  const handleExportCsv = () => {
    if (!lastAttempt) return;

    const escapeCsv = (str: string) => `"${(str || "").replace(/"/g, '""')}"`;

    let csv = "Question Number,Subject,Topic,Difficulty,Question Text,Candidate Choice,Correct Choice,Status,Time Spent Seconds,Clinical Rationale,Source Reference\n";

    quizQuestions.forEach((q, idx) => {
      const selected = selectedAnswers[q.id] || "None";
      const isCorrect = selected === q.correct_answer;
      const status = isCorrect ? "Correct" : "Incorrect";
      const timeSpent = Math.round(lastAttempt.timeTakenSeconds / quizQuestions.length);
      const sourceRef = `${q.source.title} by ${q.source.author} (${q.source.reference})`;

      csv += [
        idx + 1,
        escapeCsv(q.subject),
        escapeCsv(q.topic),
        escapeCsv(q.difficulty),
        escapeCsv(q.question),
        escapeCsv(selected),
        escapeCsv(q.correct_answer),
        escapeCsv(status),
        timeSpent,
        escapeCsv(q.explanation),
        escapeCsv(sourceRef),
      ].join(",") + "\n";
    });

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `MEDIQ_Quiz_Diagnostic_${lastAttempt.subject.replace(/\s+/g, "_")}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    setExportNotice("Diagnostic Data (.csv) downloaded successfully!");
    setTimeout(() => setExportNotice(""), 3500);
  };

  // Filtered review questions
  const filteredReviewQuestions = quizQuestions.filter((q) => {
    const isCorrect = selectedAnswers[q.id] === q.correct_answer;
    const isFlagged = !!flaggedQuestions[q.id];

    if (reviewFilter === "incorrect") return !isCorrect;
    if (reviewFilter === "correct") return isCorrect;
    if (reviewFilter === "flagged") return isFlagged;
    return true;
  });

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 py-8 px-4 sm:px-6 lg:px-8 text-slate-900 dark:text-slate-100">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* STAGE 1: SETUP FORM */}
        {stage === "setup" && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-8 shadow-xl space-y-6">
            <div className="border-b border-slate-100 dark:border-slate-800 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <span className="text-xs font-bold text-teal-600 dark:text-teal-400 uppercase tracking-wider">
                  CBT Examination Centre
                </span>
                <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1">
                  Configure Practice &amp; Timed CBT Exam
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Select your academic pathway, subject or course bank, topic, difficulty, and assessment mode.
                </p>
              </div>
              {onOpenPastQuestions && (
                <button
                  type="button"
                  onClick={onOpenPastQuestions}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-teal-500 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 shrink-0 self-start sm:self-auto"
                >
                  <BookOpen className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                  <span>Browse Past Questions</span>
                </button>
              )}
            </div>

            {/* One-tap Examination Pathway Presets */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              {[
                {
                  id: "jamb",
                  label: "JAMB / UTME",
                  sub: "UTME Readiness",
                  apply: () => {
                    setBankScope("course");
                    setSelectedCategory("JAMB / UTME");
                    setSelectedTopic("All");
                  },
                  active: bankScope === "course" && selectedCategory.includes("JAMB"),
                },
                {
                  id: "university",
                  label: "University Courses",
                  sub: "Code-based CBT",
                  apply: () => {
                    setBankScope("course");
                    setSelectedCategory("University");
                    setSelectedTopic("All");
                  },
                  active:
                    bankScope === "course" &&
                    !selectedCategory.includes("JAMB"),
                },
                {
                  id: "english",
                  label: "Use of English",
                  sub: "Independent Bank",
                  apply: () => {
                    setBankScope("english");
                    setSelectedSubject("Use of English");
                    setSelectedTopic("All");
                  },
                  active: bankScope === "english",
                },
              ].map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={preset.apply}
                  className={`p-3 rounded-xl border text-left transition-all min-h-[54px] ${
                    preset.active
                      ? "border-teal-500 bg-teal-50/60 dark:bg-teal-950/30 text-teal-900 dark:text-teal-200"
                      : "border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600"
                  }`}
                >
                  <p className="font-bold leading-tight">{preset.label}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{preset.sub}</p>
                </button>
              ))}
            </div>

            {offlineErrorMsg && (
              <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-medium space-y-2.5">
                <div className="flex items-center gap-2">
                  <WifiOff className="w-4 h-4 shrink-0" />
                  <span>{offlineErrorMsg}</span>
                </div>
                {bankScope === "course" && isOnline() && (
                  <button
                    type="button"
                    disabled={isGeneratingCourseQs}
                    onClick={handleGenerateForCourse}
                    className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white font-semibold inline-flex items-center gap-1.5"
                  >
                    {isGeneratingCourseQs ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {isGeneratingCourseQs
                        ? "Generating & Saving..."
                        : `Generate & Save Questions for ${currentSubjectOption?.courseCode || resolvedSubjectValue}`}
                    </span>
                  </button>
                )}
              </div>
            )}

            {bankScope === "course" && availablePoolCount < questionCount && !offlineErrorMsg && (
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs flex flex-wrap items-center justify-between gap-2">
                <span>
                  {availablePoolCount === 0
                    ? `No approved questions in the ${currentSubjectOption?.courseCode || resolvedSubjectValue} bank yet (strict isolation enabled — other courses will never be mixed in).`
                    : `Only ${availablePoolCount} approved question(s) available for ${currentSubjectOption?.courseCode || resolvedSubjectValue} (${questionCount} requested).`}
                </span>
                {isOnline() && (
                  <button
                    type="button"
                    disabled={isGeneratingCourseQs}
                    onClick={handleGenerateForCourse}
                    className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-60 text-white font-semibold inline-flex items-center gap-1.5 shrink-0"
                  >
                    {isGeneratingCourseQs ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>Generate & Save</span>
                  </button>
                )}
              </div>
            )}

            {downloadSuccessMsg && (
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-medium flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{downloadSuccessMsg}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              {/* Mode Selector */}
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  Examination Mode
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setQuizMode("Timed CBT")}
                    className={`p-3.5 rounded-xl border text-left transition-all ${
                      quizMode === "Timed CBT"
                        ? "border-teal-500 bg-teal-50/50 dark:bg-teal-950/30 text-teal-900 dark:text-teal-200 ring-2 ring-teal-500/20"
                        : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                    }`}
                  >
                    <div className="font-bold text-xs flex items-center justify-between">
                      <span>Timed CBT Mode ({Math.max(1, defaultDurationMinutes || 30)} min)</span>
                      <Clock className="w-3.5 h-3.5 text-teal-500" />
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      Fresh random questions &amp; shuffled options. Answers stay hidden until test submission.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setQuizMode("Practice")}
                    className={`p-3.5 rounded-xl border text-left transition-all ${
                      quizMode === "Practice"
                        ? "border-teal-500 bg-teal-50/50 dark:bg-teal-950/30 text-teal-900 dark:text-teal-200 ring-2 ring-teal-500/20"
                        : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                    }`}
                  >
                    <div className="font-bold text-xs flex items-center justify-between">
                      <span>Interactive Practice</span>
                      <BookOpen className="w-3.5 h-3.5 text-teal-500" />
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      Immediate feedback with clinical explanations and references on every choice.
                    </p>
                  </button>
                </div>
              </div>

              {/* Bank Scope Switcher */}
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  Question Bank
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setBankScope("course");
                      setSelectedTopic("All");
                    }}
                    className={`p-3 rounded-xl border text-left transition-all text-xs ${
                      bankScope === "course"
                        ? "border-teal-500 bg-teal-50/50 dark:bg-teal-950/30 text-teal-900 dark:text-teal-200 ring-2 ring-teal-500/20"
                        : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                    }`}
                  >
                    <p className="font-bold">Course Question Bank</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Dynamic courses by code & title
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBankScope("english");
                      setSelectedSubject("Use of English");
                      setSelectedTopic("All");
                    }}
                    className={`p-3 rounded-xl border text-left transition-all text-xs ${
                      bankScope === "english"
                        ? "border-teal-500 bg-teal-50/50 dark:bg-teal-950/30 text-teal-900 dark:text-teal-200 ring-2 ring-teal-500/20"
                        : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                    }`}
                  >
                    <p className="font-bold">Use of English (Independent)</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {englishPool.length} published English questions
                    </p>
                  </button>
                </div>
              </div>

              {/* Step 1: Category */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  1. Academic Category
                </label>
                <select
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs focus:ring-2 focus:ring-teal-500 font-medium"
                >
                  {ACADEMIC_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              {/* Step 2: Course / Subject */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  2. {bankScope === "english" ? "Bank" : "Course / Subject"}
                </label>
                {bankScope === "english" ? (
                  <div className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/70 text-xs font-bold text-teal-700 dark:text-teal-300">
                    Use of English — Dedicated Bank
                  </div>
                ) : (
                  <select
                    value={resolvedSubjectValue}
                    onChange={(e) => {
                      setSelectedSubject(e.target.value);
                      setSelectedTopic("All");
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs focus:ring-2 focus:ring-teal-500 font-medium"
                  >
                    {subjectOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Step 3: Topic */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  3. Select Topic
                </label>
                <select
                  value={selectedTopic}
                  onChange={(e) => setSelectedTopic(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs focus:ring-2 focus:ring-teal-500 font-medium"
                >
                  <option value="All">
                    All Topics in {bankScope === "english" ? "Use of English" : resolvedSubjectValue}
                  </option>
                  {availableTopics.map((t, i) => (
                    <option key={i} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              {/* Step 4: Difficulty */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  4. Select Difficulty
                </label>
                <select
                  value={selectedDifficulty}
                  onChange={(e) => setSelectedDifficulty(e.target.value as QuestionDifficulty | "All")}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs focus:ring-2 focus:ring-teal-500 font-medium"
                >
                  <option value="All">All Difficulties (Balanced)</option>
                  <option value="Easy">Easy</option>
                  <option value="Medium">Medium</option>
                  <option value="Hard">Hard</option>
                  <option value="Advanced">Advanced (High-Yield Board Level)</option>
                </select>
              </div>

              {/* Step 5: Question Count */}
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                  5. Number of Questions
                </label>
                <div className="grid grid-cols-4 gap-3">
                  {[10, 20, 30, 50].map((num) => (
                    <button
                      key={num}
                      type="button"
                      onClick={() => setQuestionCount(num as any)}
                      className={`py-2.5 rounded-xl font-bold text-xs border transition-all ${
                        questionCount === num
                          ? "bg-teal-600 text-white border-teal-600 shadow-sm"
                          : "bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      {num} Questions
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Offline PWA Download Action Bar */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
              <div>
                <p className="font-bold text-slate-900 dark:text-white">Offline PWA Examination Pack</p>
                <p className="text-[11px] text-slate-500">
                  {isDownloaded
                    ? "✓ Questions are cached locally for offline testing"
                    : "Save questions offline to practice without active internet"}
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownloadQuiz}
                className="px-4 py-2 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-300 font-semibold text-xs flex items-center gap-1.5 shrink-0"
              >
                <Download className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                <span>{isDownloaded ? "Re-Download Pack" : "Download Pack"}</span>
              </button>
            </div>

            {/* Admin-configured Exam Instructions */}
            {examInstructions && (
              <div className="p-4 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-xs text-indigo-900 dark:text-indigo-200 space-y-1">
                <p className="font-bold flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5" /> Exam Instructions
                </p>
                <p className="leading-relaxed whitespace-pre-line">{examInstructions}</p>
              </div>
            )}

            {/* Start Button */}
            <button
              onClick={handleStartQuiz}
              disabled={isStartingQuiz}
              className="w-full py-3.5 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 disabled:opacity-60 text-white font-bold text-sm shadow-lg shadow-teal-600/20 transition-all flex items-center justify-center gap-2"
            >
              {isStartingQuiz ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Preparing Randomised Exam...</span>
                </>
              ) : (
                <>
                  <span>Start Assessment ({quizMode})</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            {/* Real Examination History inside CBT Examination Centre */}
            <div className="border-t border-slate-100 dark:border-slate-800 pt-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Examination History ({recentAttempts.length})
                </h2>
                <span className="text-[11px] text-slate-500">
                  Recorded real CBT &amp; practice attempts
                </span>
              </div>

              {recentAttempts.length === 0 ? (
                <div className="p-4 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 text-xs text-slate-500 text-center">
                  No CBT attempts recorded yet. Complete an examination above to build your score history.
                </div>
              ) : (
                <div className="space-y-2">
                  {recentAttempts.slice(0, 5).map((attempt) => {
                    const passed = attempt.scorePercentage >= passingScorePercent;
                    return (
                      <div
                        key={attempt.id}
                        className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="font-bold text-slate-900 dark:text-white truncate">
                            {attempt.subject}
                            {attempt.topic && attempt.topic !== "All" ? ` · ${attempt.topic}` : ""}
                          </p>
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            {attempt.date} • {attempt.mode || "CBT"} • {attempt.correctCount}/
                            {attempt.totalQuestions} correct
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`px-2.5 py-1 rounded-lg font-bold tabular-nums ${
                              passed
                                ? "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300"
                                : "bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300"
                            }`}
                          >
                            {attempt.scorePercentage}%
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              if (attempt.subject === "Use of English") {
                                setBankScope("english");
                                setSelectedSubject("Use of English");
                              } else {
                                setBankScope("course");
                                setSelectedSubject(attempt.subject);
                              }
                              setSelectedTopic(attempt.topic || "All");
                              window.scrollTo({ top: 0, behavior: "smooth" });
                            }}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-teal-500 font-semibold text-slate-700 dark:text-slate-200"
                          >
                            Select
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* STAGE 2: ACTIVE QUESTION INTERFACE */}
        {stage === "quiz" && quizQuestions.length > 0 && (
          <div className="space-y-6">
            {/* Top Progress & Timer Bar */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm flex items-center justify-between text-xs">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => {
                    clearLocalActiveSession("cbt", userId);
                    if (userId && userId !== "guest") clearActiveExamSession(userId);
                    setStage("setup");
                  }}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-white"
                  title="Exit Quiz"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <span className="font-bold text-slate-900 dark:text-white">
                  Question {currentIndex + 1} of {quizQuestions.length}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-teal-100 dark:bg-teal-950 text-teal-700 dark:text-teal-300 text-[10px] font-semibold">
                  {quizQuestions[currentIndex].difficulty}
                </span>
              </div>

              <div className="flex items-center gap-2 sm:gap-3">
                {onToggleBookmark && (
                  <button
                    onClick={() => onToggleBookmark(quizQuestions[currentIndex], bankScope)}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                      bookmarkedIds.has(quizQuestions[currentIndex].id)
                        ? "bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300 border border-teal-300 dark:border-teal-800"
                        : "text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    }`}
                    title="Bookmark this question for later revision"
                  >
                    <Bookmark
                      className={`w-3.5 h-3.5 ${
                        bookmarkedIds.has(quizQuestions[currentIndex].id) ? "fill-current" : ""
                      }`}
                    />
                    <span className="hidden sm:inline">
                      {bookmarkedIds.has(quizQuestions[currentIndex].id) ? "Saved" : "Save"}
                    </span>
                  </button>
                )}

                <button
                  onClick={() => toggleFlagQuestion(quizQuestions[currentIndex].id)}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                    flaggedQuestions[quizQuestions[currentIndex].id]
                      ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border border-amber-300 dark:border-amber-800"
                      : "text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  }`}
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">
                    {flaggedQuestions[quizQuestions[currentIndex].id] ? "Flagged" : "Flag"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsPaused((p) => !p)}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold"
                  title={isPaused ? "Resume timer" : "Pause timer"}
                >
                  {isPaused ? <Play className="w-3.5 h-3.5 text-emerald-500" /> : <Pause className="w-3.5 h-3.5 text-amber-500" />}
                  <span className="hidden sm:inline">{isPaused ? "Resume" : "Pause"}</span>
                </button>

                {(() => {
                  const displaySecs =
                    quizMode === "Timed CBT"
                      ? Math.max(0, sessionDurationSeconds - elapsedSeconds)
                      : elapsedSeconds;
                  const lowTime = quizMode === "Timed CBT" && displaySecs <= 120;
                  return (
                    <div
                      className={`flex items-center gap-2 font-mono font-bold px-2.5 py-1 rounded-lg ${
                        lowTime
                          ? "bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                      }`}
                      title={quizMode === "Timed CBT" ? "Remaining exam time" : "Elapsed practice time"}
                    >
                      <Clock className={`w-4 h-4 ${lowTime ? "text-rose-500" : "text-teal-500"}`} />
                      <span>
                        {Math.floor(displaySecs / 60)
                          .toString()
                          .padStart(2, "0")}
                        :{(displaySecs % 60).toString().padStart(2, "0")}
                      </span>
                    </div>
                  );
                })()}
              </div>
            </div>

            {bankNotice && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs font-medium flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{bankNotice}</span>
              </div>
            )}

            {/* Question Palette Navigation Bar */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 shadow-xs">
              <div className="flex items-center justify-between text-[11px] text-slate-500 font-semibold mb-2">
                <span>Question Palette:</span>
                <span>{Object.keys(selectedAnswers).length} of {quizQuestions.length} answered</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {quizQuestions.map((q, idx) => {
                  const isCurrent = idx === currentIndex;
                  const isAns = !!selectedAnswers[q.id];
                  const isFlg = !!flaggedQuestions[q.id];

                  let btnCls = "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300";
                  if (isFlg) {
                    btnCls = "bg-amber-500 text-white font-bold";
                  } else if (isAns) {
                    btnCls = "bg-teal-600 text-white font-bold";
                  }

                  if (isCurrent) {
                    btnCls += " ring-2 ring-indigo-500 ring-offset-2 dark:ring-offset-slate-900";
                  }

                  return (
                    <button
                      key={q.id}
                      onClick={() => setCurrentIndex(idx)}
                      className={`w-7 h-7 rounded-lg text-xs font-semibold flex items-center justify-center transition-all ${btnCls}`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Question Card */}
            {(() => {
              const q = quizQuestions[currentIndex];
              const isAnswered = !!selectedAnswers[q.id];
              const selectedOpt = selectedAnswers[q.id];

              return (
                <div className="relative bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 shadow-xl space-y-6">
                  {isPaused && (
                    <div className="absolute inset-0 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm rounded-2xl flex flex-col items-center justify-center gap-3 p-6 text-center">
                      <Pause className="w-8 h-8 text-amber-500" />
                      <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                        Assessment Paused
                      </h3>
                      <p className="text-xs text-slate-500 max-w-xs">
                        Your timer and answers are safely paused. Click below whenever you are ready to continue.
                      </p>
                      <button
                        type="button"
                        onClick={() => setIsPaused(false)}
                        className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-bold text-xs flex items-center gap-2"
                      >
                        <Play className="w-4 h-4" />
                        Resume Assessment
                      </button>
                    </div>
                  )}
                  {/* Question Header */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs text-slate-400">
                      <span>{q.courseCode ? `${q.courseCode} • ` : ""}{q.subject} • {q.topic}</span>
                      <span className="font-mono text-[11px]">Q.{currentIndex + 1}</span>
                    </div>
                    {q.passage && (
                      <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs leading-relaxed text-slate-700 dark:text-slate-200 whitespace-pre-line">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400 mb-1">
                          Comprehension Passage
                        </p>
                        {q.passage}
                      </div>
                    )}
                    {isSafeImageSrc(q.diagramUrl) && (
                      <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 max-w-md">
                        <img
                          src={q.diagramUrl}
                          alt="Question diagram"
                          className="w-full h-auto max-h-64 object-contain"
                        />
                      </div>
                    )}
                    <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-relaxed">
                      {q.question}
                    </h2>
                  </div>

                  {/* Options A, B, C, D */}
                  {(() => {
                    const feedback = checkedFeedback[q.id];
                    const resolvedCorrect = feedback?.correctOption || q.correct_answer || "";
                    const resolvedExplanation = feedback?.explanation || q.explanation || "";
                    const resolvedSource = feedback?.source || q.source;
                    const hasPracticeVerdict = quizMode === "Practice" && isAnswered && Boolean(resolvedCorrect);

                    return (
                      <>
                        <div className="space-y-3">
                          {[
                            { key: "A", label: q.option_a },
                            { key: "B", label: q.option_b },
                            { key: "C", label: q.option_c },
                            { key: "D", label: q.option_d },
                          ].map((opt) => {
                            const isSelected = selectedOpt === opt.key;
                            const isCorrect = Boolean(resolvedCorrect && opt.key === resolvedCorrect);

                            let btnStyle =
                              "bg-slate-50 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/60";

                            if (hasPracticeVerdict) {
                              if (isCorrect) {
                                btnStyle =
                                  "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-500 text-emerald-900 dark:text-emerald-200 font-bold";
                              } else if (isSelected) {
                                btnStyle =
                                  "bg-rose-50 dark:bg-rose-950/60 border-rose-500 text-rose-900 dark:text-rose-200 font-bold";
                              } else {
                                btnStyle = "opacity-50 bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800";
                              }
                            } else if (isSelected) {
                              btnStyle =
                                "bg-teal-50 dark:bg-teal-950/40 border-teal-500 text-teal-900 dark:text-teal-200 font-bold ring-1 ring-teal-500";
                            }

                            return (
                              <button
                                key={opt.key}
                                onClick={() => handleSelectOption(q.id, opt.key as any)}
                                className={`w-full p-4 rounded-xl border text-left text-xs font-medium transition-all flex items-start gap-3 ${btnStyle}`}
                              >
                                <span
                                  className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs font-extrabold shrink-0 ${
                                    hasPracticeVerdict && isCorrect
                                      ? "bg-emerald-600 text-white"
                                      : hasPracticeVerdict && isSelected
                                      ? "bg-rose-600 text-white"
                                      : isSelected
                                      ? "bg-teal-600 text-white"
                                      : "bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200"
                                  }`}
                                >
                                  {opt.key}
                                </span>
                                <span className="pt-0.5 leading-relaxed">{opt.label}</span>
                              </button>
                            );
                          })}
                        </div>

                        {/* Immediate Practice Rationale & Citation */}
                        {hasPracticeVerdict && explanationTiming !== "hidden" && (
                          <div
                            className={`p-4 rounded-xl border text-xs space-y-2 ${
                              selectedOpt === resolvedCorrect
                                ? "bg-emerald-50/80 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200"
                                : "bg-rose-50/80 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200"
                            }`}
                          >
                            <div className="flex items-center gap-2 font-bold text-sm">
                              {selectedOpt === resolvedCorrect ? (
                                <>
                                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                                  <span>Correct Answer!</span>
                                </>
                              ) : (
                                <>
                                  <XCircle className="w-4 h-4 text-rose-600" />
                                  <span>Incorrect. Correct Option is {resolvedCorrect}</span>
                                </>
                              )}
                            </div>

                            {resolvedExplanation && <p className="leading-relaxed">{resolvedExplanation}</p>}

                            {resolvedSource?.title && (
                              <div className="pt-2 border-t border-slate-200/60 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                                <strong>Source Reference:</strong> {resolvedSource.title}
                                {resolvedSource.author ? ` (${resolvedSource.author}` : ""}
                                {resolvedSource.reference ? `, ${resolvedSource.reference}` : ""}
                                {resolvedSource.author ? ")" : ""}
                              </div>
                            )}
                          </div>
                        )}
                      </>
                    );
                  })()}

                  {/* Navigation Buttons */}
                  <div className="flex items-center justify-between pt-4 border-t border-slate-100 dark:border-slate-800">
                    <button
                      disabled={currentIndex === 0}
                      onClick={() => setCurrentIndex((prev) => Math.max(prev - 1, 0))}
                      className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 disabled:opacity-40 text-xs font-semibold"
                    >
                      Previous
                    </button>

                    <div className="flex items-center gap-2">
                      {currentIndex < quizQuestions.length - 1 ? (
                        <button
                          onClick={() => setCurrentIndex((prev) => prev + 1)}
                          className="px-5 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold"
                        >
                          Next Question
                        </button>
                      ) : null}

                      <button
                        onClick={() => setShowSubmitModal(true)}
                        className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-md"
                      >
                        Submit Test
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* SUBMIT CONFIRMATION MODAL */}
            {showSubmitModal && (
              <div
                className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50"
                onClick={() => !isSubmitting && setShowSubmitModal(false)}
                role="dialog"
                aria-modal="true"
              >
                <div
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl"
                  onClick={(e) => e.stopPropagation()}
                >
                  <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <AlertCircle className="w-5 h-5 text-teal-600" />
                    Confirm Test Submission
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    You have answered <strong>{Object.keys(selectedAnswers).length}</strong> of <strong>{quizQuestions.length}</strong> questions.
                    {Object.keys(selectedAnswers).length < quizQuestions.length && (
                      <span className="block mt-1 text-amber-600 dark:text-amber-400 font-semibold">
                        Notice: You still have {quizQuestions.length - Object.keys(selectedAnswers).length} unanswered question(s).
                      </span>
                    )}
                  </p>

                  <div className="flex items-center justify-end gap-3 pt-2">
                    <button
                      disabled={isSubmitting}
                      onClick={() => setShowSubmitModal(false)}
                      className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold disabled:opacity-50"
                    >
                      Continue Quiz
                    </button>
                    <button
                      disabled={isSubmitting}
                      onClick={handleFinishQuiz}
                      className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold shadow-md"
                    >
                      {isSubmitting ? "Grading..." : "Finish & Grade"}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* STAGE 3: QUIZ RESULT SCREEN & PRINTABLE REPORT */}
        {stage === "result" && lastAttempt && (
          <div className="space-y-6">
            {/* EXPORT NOTIFICATION TOAST */}
            {exportNotice && (
              <div className="no-print p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-bold flex items-center justify-between shadow-sm animate-fade-in">
                <div className="flex items-center gap-2">
                  <Check className="w-4 h-4 text-emerald-600" />
                  <span>{exportNotice}</span>
                </div>
              </div>
            )}

            {/* PRINT / EXPORT ACTION BAR (Hidden in print) */}
            <div className="no-print bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-md flex flex-col sm:flex-row items-center justify-between gap-4">
              <div>
                <span className="text-[10px] uppercase font-bold text-teal-600 dark:text-teal-400 tracking-wider">
                  Diagnostic Performance Summary
                </span>
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                  Assessment Completed
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={handlePrint}
                  className="px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-bold text-xs shadow-md transition-all flex items-center gap-1.5"
                  title="Print official report or save as PDF"
                >
                  <Printer className="w-4 h-4" />
                  <span>Print / Save PDF</span>
                </button>

                <button
                  onClick={handleExportMarkdown}
                  className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-xs border border-slate-200 dark:border-slate-700 flex items-center gap-1.5"
                  title="Download Markdown Study Sheet for Notion / Obsidian"
                >
                  <FileText className="w-3.5 h-3.5 text-teal-500" />
                  <span>Study Sheet (.md)</span>
                </button>

                <button
                  onClick={handleExportCsv}
                  className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-xs border border-slate-200 dark:border-slate-700 flex items-center gap-1.5"
                  title="Download CSV for spreadsheet analytics"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-500" />
                  <span>CSV Data</span>
                </button>
              </div>
            </div>

            {/* MAIN PRINTABLE SCORECARD REPORT */}
            <div className="printable-report bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 shadow-xl space-y-6 text-slate-900 dark:text-slate-100">
              {/* PRINT HEADER: Platform Branding & Candidate Info */}
              <div className="border-b border-slate-200 dark:border-slate-800 pb-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-3">
                      <MediqLogo size="sm" showTagline={false} />
                      <span className="font-extrabold text-sm tracking-tight text-slate-900 dark:text-white uppercase">
                        MEDIQ Intelligent Learning & Exam Platform
                      </span>
                    </div>
                    <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white mt-1">
                      Official Examination & Revision Report
                    </h1>
                  </div>

                  <div className="text-right text-xs text-slate-500 shrink-0">
                    <p className="font-mono">Date: {lastAttempt.date}</p>
                    <p className="font-mono text-[11px]">ID: {lastAttempt.id}</p>
                  </div>
                </div>

                {/* Candidate Metadata Banner */}
                <div className="bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase font-bold block">Candidate Name</span>
                    <span className="font-bold text-slate-900 dark:text-white truncate block">
                      {user?.fullName || "Candidate / Student"}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase font-bold block">User Pathway</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate block">
                      {user?.userType || "Academic Candidate"}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase font-bold block">Subject / Topic</span>
                    <span className="font-medium text-teal-600 dark:text-teal-400 truncate block">
                      {lastAttempt.subject}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase font-bold block">Target / Center</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate block">
                      {user?.preferredInstitution || user?.institution || "MEDIQ Network"}
                    </span>
                  </div>
                </div>
              </div>

              {/* Score & Diagnostic Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-center">
                <div className="p-3.5 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800">
                  <span className="text-2xl font-black text-teal-600 dark:text-teal-400">
                    {lastAttempt.scorePercentage}%
                  </span>
                  <div className="text-[10px] font-bold text-teal-700 dark:text-teal-300 uppercase tracking-wider">
                    Overall Accuracy
                  </div>
                  <div
                    className={`mt-1 text-[10px] font-extrabold uppercase ${
                      lastAttempt.scorePercentage >= passingScorePercent
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-rose-600 dark:text-rose-400"
                    }`}
                  >
                    {lastAttempt.scorePercentage >= passingScorePercent
                      ? `Passed (≥${passingScorePercent}%)`
                      : `Below Pass (${passingScorePercent}%)`}
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
                    {lastAttempt.correctCount}
                  </span>
                  <div className="text-[10px] text-slate-500 font-semibold uppercase">Correct Answers</div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <span className="text-2xl font-black text-rose-600 dark:text-rose-400">
                    {lastAttempt.incorrectCount}
                  </span>
                  <div className="text-[10px] text-slate-500 font-semibold uppercase">Incorrect / Missed</div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <span className="text-2xl font-black text-slate-900 dark:text-white">
                    {Math.round(lastAttempt.timeTakenSeconds / 60)}m {lastAttempt.timeTakenSeconds % 60}s
                  </span>
                  <div className="text-[10px] text-slate-500 font-semibold uppercase">Total Time</div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 col-span-2 sm:col-span-1">
                  <span className="text-2xl font-black text-indigo-600 dark:text-indigo-400">
                    {Math.round(lastAttempt.timeTakenSeconds / lastAttempt.totalQuestions)}s
                  </span>
                  <div className="text-[10px] text-slate-500 font-semibold uppercase">Avg Pace / Question</div>
                </div>
              </div>

              {/* Clinical & Academic Performance Recommendation */}
              <div className="p-4 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800/60 space-y-1.5 print-break-inside-avoid">
                <h3 className="text-xs font-bold text-teal-900 dark:text-teal-200 flex items-center gap-1.5 uppercase tracking-wider">
                  <Sparkles className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                  Academic Advisor Assessment & Next Steps
                </h3>
                <p className="text-xs text-teal-950 dark:text-teal-100 leading-relaxed">
                  {lastAttempt.scorePercentage >= 85
                    ? `Outstanding mastery in ${lastAttempt.subject}! You have demonstrated exceptional conceptual grasp. Recommend proceeding to advanced practice questions and full-length timed mock exams.`
                    : lastAttempt.scorePercentage >= 65
                    ? `Good performance (${lastAttempt.scorePercentage}%) in ${lastAttempt.subject}. Focus your revision on the ${lastAttempt.incorrectCount} missed questions and review the cited textbook references below.`
                    : `Your score of ${lastAttempt.scorePercentage}% in ${lastAttempt.subject} indicates foundational gaps in ${lastAttempt.topic || "this module"}. Recommend dedicated study of highlighted clinical rationales and retaking a focused topic drill.`}
                </p>
              </div>

              {/* REVIEW MODE FILTER TABS (Hidden in print) */}
              <div className="no-print border-t border-slate-100 dark:border-slate-800 pt-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Filter className="w-4 h-4 text-teal-500" />
                    Question Review & Rationales ({filteredReviewQuestions.length})
                  </h3>

                  <div className="flex flex-wrap gap-1.5">
                    <button
                      onClick={() => setReviewFilter("all")}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                        reviewFilter === "all"
                          ? "bg-teal-600 text-white shadow-xs"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      All ({quizQuestions.length})
                    </button>
                    <button
                      onClick={() => setReviewFilter("incorrect")}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                        reviewFilter === "incorrect"
                          ? "bg-rose-600 text-white shadow-xs"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      Mistakes &amp; Unanswered ({lastAttempt.incorrectCount + (lastAttempt.unansweredCount || 0)})
                    </button>
                    <button
                      onClick={() => setReviewFilter("correct")}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                        reviewFilter === "correct"
                          ? "bg-emerald-600 text-white shadow-xs"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      Correct ({lastAttempt.correctCount})
                    </button>
                    <button
                      onClick={() => setReviewFilter("flagged")}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                        reviewFilter === "flagged"
                          ? "bg-amber-600 text-white shadow-xs"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      Flagged ({Object.values(flaggedQuestions).filter(Boolean).length})
                    </button>
                  </div>
                </div>
              </div>

              {/* ITEM-BY-ITEM QUESTION ANALYSIS */}
              <div className="space-y-4 pt-2">
                {(stage === "result" ? filteredReviewQuestions : quizQuestions).map((q, idx) => {
                  const selectedOpt = selectedAnswers[q.id];
                  const isCorrect = selectedOpt === q.correct_answer;
                  const isFlg = !!flaggedQuestions[q.id];
                  const realIndex = quizQuestions.findIndex((orig) => orig.id === q.id) + 1;

                  return (
                    <div
                      key={q.id}
                      className={`p-5 rounded-xl border transition-all print-break-inside-avoid space-y-3 ${
                        isCorrect
                          ? "bg-emerald-50/30 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/60"
                          : "bg-rose-50/30 dark:bg-rose-950/20 border-rose-200 dark:border-rose-800/60"
                      }`}
                    >
                      {/* Question Item Header */}
                      <div className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-black text-slate-900 dark:text-white">
                            Question #{realIndex}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 text-[10px] font-semibold">
                            {q.topic}
                          </span>
                          {isFlg && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                              Flagged
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          {onToggleBookmark && (
                            <button
                              type="button"
                              onClick={() => onToggleBookmark(q, bankScope)}
                              className={`no-print p-1 rounded-md border text-[11px] flex items-center gap-1 ${
                                bookmarkedIds.has(q.id)
                                  ? "border-teal-400 text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60"
                                  : "border-slate-200 dark:border-slate-700 text-slate-400 hover:text-teal-600"
                              }`}
                              title="Bookmark question"
                            >
                              <Bookmark className={`w-3 h-3 ${bookmarkedIds.has(q.id) ? "fill-current" : ""}`} />
                            </button>
                          )}
                          {isCorrect ? (
                            <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-bold text-[11px] flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Correct
                            </span>
                          ) : (
                            <span className="px-2.5 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 font-bold text-[11px] flex items-center gap-1">
                              <XCircle className="w-3.5 h-3.5" /> Incorrect
                            </span>
                          )}
                        </div>
                      </div>

                      {q.passage && (
                        <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-[11px] leading-relaxed text-slate-700 dark:text-slate-300 whitespace-pre-line">
                          {q.passage}
                        </div>
                      )}
                      {isSafeImageSrc(q.diagramUrl) && (
                        <div className="rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 max-w-sm">
                          <img
                            src={q.diagramUrl}
                            alt="Question diagram"
                            className="w-full h-auto max-h-52 object-contain"
                          />
                        </div>
                      )}

                      {/* Question Stem */}
                      <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-relaxed">
                        {q.question}
                      </p>

                      {/* Options Grid */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        {[
                          { key: "A", label: q.option_a },
                          { key: "B", label: q.option_b },
                          { key: "C", label: q.option_c },
                          { key: "D", label: q.option_d },
                        ].map((opt) => {
                          const isCand = selectedOpt === opt.key;
                          const isRight = opt.key === String(q.correct_answer || "").trim().toUpperCase();

                          let style = "bg-white dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300";
                          if (showAnswersAfterSubmit && isRight) {
                            style = "bg-emerald-100/70 dark:bg-emerald-900/40 border-emerald-400 dark:border-emerald-600 font-bold text-emerald-950 dark:text-emerald-100";
                          } else if (showAnswersAfterSubmit && isCand && !isRight) {
                            style = "bg-rose-100/70 dark:bg-rose-900/40 border-rose-400 dark:border-rose-600 font-bold text-rose-950 dark:text-rose-100";
                          } else if (!showAnswersAfterSubmit && isCand) {
                            style = "bg-sky-50 dark:bg-sky-950/40 border-sky-300 dark:border-sky-700 font-semibold text-sky-950 dark:text-sky-100";
                          }

                          return (
                            <div
                              key={opt.key}
                              className={`p-2.5 rounded-lg border flex items-start gap-2 ${style}`}
                            >
                              <span className="w-5 h-5 rounded flex items-center justify-center font-bold text-[11px] shrink-0 bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100">
                                {opt.key}
                              </span>
                              <span className="leading-tight pt-0.5">{opt.label}</span>
                              {showAnswersAfterSubmit && isRight && <span className="ml-auto text-[10px] text-emerald-600 dark:text-emerald-400 font-extrabold shrink-0">✓ Key</span>}
                              {showAnswersAfterSubmit && isCand && !isRight && <span className="ml-auto text-[10px] text-rose-600 dark:text-rose-400 font-bold shrink-0">Your Choice</span>}
                              {!showAnswersAfterSubmit && isCand && <span className="ml-auto text-[10px] text-sky-600 dark:text-sky-400 font-bold shrink-0">Selected</span>}
                            </div>
                          );
                        })}
                      </div>

                      {/* Explanation & Source Citation */}
                      {showAnswersAfterSubmit && explanationTiming !== "hidden" && (
                        <div className="bg-white/80 dark:bg-slate-800/90 rounded-lg p-3 border border-slate-200 dark:border-slate-700 text-xs space-y-1.5">
                          <div className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5 text-teal-500" />
                            <span>Explanation &amp; Rationale:</span>
                          </div>
                          <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                            {q.explanation}
                          </p>
                          <div className="pt-1.5 border-t border-slate-100 dark:border-slate-700/60 text-[11px] text-slate-500 dark:text-slate-400">
                            <strong>Reference:</strong> {q.source?.title || "MedIQ Bank"} ({q.source?.author || "Academic Committee"}{q.source?.reference ? `, ${q.source.reference}` : ""})
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* PRINT FOOTER / CERTIFICATION STAMP */}
              <div className="pt-6 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-slate-400">
                <div>
                  <p>© {new Date().getFullYear()} MEDIQ Learning & Intelligence Platform.</p>
                  <p>Certified Diagnostic Quiz Report for Personal & Academic Study Review.</p>
                </div>
                <div className="text-right font-mono text-[10px]">
                  Generated: {new Date().toLocaleString()}
                </div>
              </div>
            </div>

            {/* Bottom Actions Bar */}
            <div className="no-print flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                onClick={handlePrint}
                className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-bold text-xs shadow-md flex items-center gap-2"
              >
                <Printer className="w-4 h-4" />
                <span>Print / Save PDF Report</span>
              </button>

              <button
                onClick={() => setStage("setup")}
                className="px-5 py-2.5 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-bold text-xs hover:bg-slate-300 dark:hover:bg-slate-700 flex items-center gap-2"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Retake / New Test</span>
              </button>

              <button
                onClick={onReturnToDashboard}
                className="px-5 py-2.5 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-bold text-xs hover:bg-slate-300 dark:hover:bg-slate-700"
              >
                Return to Dashboard
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
