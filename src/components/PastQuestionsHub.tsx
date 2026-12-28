import React, { useEffect, useMemo, useState } from "react";
import {
  AcademicCourse,
  EnglishQuestion,
  Question,
  QuestionBookmark,
  QuizAttempt,
} from "../types";
import { MOCK_QUESTIONS } from "../data/mockData";
import {
  clearLocalActiveSession,
  clearRecentQuestionIds,
  cryptoShuffleLocal,
  getRecentQuestionIds,
  isOnline,
  loadLocalActiveSession,
  recordRecentQuestionIds,
  saveLocalActiveSession,
  saveOfflineAttempt,
} from "../utils/offlineStorage";
import { selectDiverseQuestionsForSession } from "../../shared/semanticDedup";
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Eye,
  EyeOff,
  Filter,
  Loader2,
  RotateCcw,
  Search,
  Shuffle,
  XCircle,
} from "lucide-react";

interface PastQuestionsHubProps {
  userId?: string;
  courses: AcademicCourse[];
  bankQuestions: Question[];
  englishQuestions: EnglishQuestion[];
  bookmarks: QuestionBookmark[];
  onToggleBookmark?: (q: Question, bankScope: "course" | "english") => void;
  onStartCbtPractice: (subject: string, topic?: string, bankScope?: "course" | "english") => void;
  onRecordAttempt?: (attempt: QuizAttempt) => void;
}

type PastQuestionItem = Question & {
  bankScope: "course" | "english";
  passage?: string;
  institution?: string;
  examYear?: number;
  optionOrder?: string[];
  optionsShuffled?: boolean;
  originalCorrectAnswer?: string;
};

type CheckedPqFeedback = {
  isCorrect: boolean;
  correctOption: string;
  originalCorrectAnswer?: string;
  explanation?: string;
  source?: Question["source"];
  examYear?: number;
};

const PAGE_SIZE = 15;
const POSITIONAL_OPTION_REGEX =
  /\b(all of the above|none of the above|all the above|none of these|all of these|both [a-d] and [a-d]|neither [a-d] nor [a-d]|only [a-d] and [a-d]|[a-d] and [a-d] only|above options?|above statements?|options? [a-d](?:\s*(?:and|or|,)\s*[a-d])+)\b/i;

function shufflePqOptions(q: PastQuestionItem): PastQuestionItem {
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

export const PastQuestionsHub: React.FC<PastQuestionsHubProps> = ({
  userId = "guest",
  courses,
  bankQuestions,
  englishQuestions,
  bookmarks,
  onToggleBookmark,
  onStartCbtPractice,
  onRecordAttempt,
}) => {
  // Archive Filter State
  const [pathwayFilter, setPathwayFilter] = useState<string>("All");
  const [institutionFilter, setInstitutionFilter] = useState<string>("All");
  const [subjectFilter, setSubjectFilter] = useState<string>("All");
  const [topicFilter, setTopicFilter] = useState<string>("All");
  const [yearFilter, setYearFilter] = useState<string>("All");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [revealAll, setRevealAll] = useState<boolean>(false);
  const [page, setPage] = useState<number>(1);

  // Randomised Practice Session State
  const [viewMode, setViewMode] = useState<"browse" | "practice" | "result">("browse");
  const [practiceCount, setPracticeCount] = useState<number>(10);
  const [shuffleOptionsEnabled, setShuffleOptionsEnabled] = useState<boolean>(true);
  const [isStartingPractice, setIsStartingPractice] = useState<boolean>(false);
  const [practiceError, setPracticeError] = useState<string>("");
  const [practiceNotice, setPracticeNotice] = useState<string>("");

  const [sessionId, setSessionId] = useState<string>("");
  const [sessionToken, setSessionToken] = useState<string>("");
  const [practiceQuestions, setPracticeQuestions] = useState<PastQuestionItem[]>([]);
  const [practiceIndex, setPracticeIndex] = useState<number>(0);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, "A" | "B" | "C" | "D">>({});
  const [checkedFeedback, setCheckedFeedback] = useState<Record<string, CheckedPqFeedback>>({});
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [isSubmittingPractice, setIsSubmittingPractice] = useState<boolean>(false);
  const [completedAttempt, setCompletedAttempt] = useState<QuizAttempt | null>(null);
  const [resultFilter, setResultFilter] = useState<"all" | "incorrect" | "correct">("all");

  const bookmarkedIds = useMemo(
    () => new Set(bookmarks.map((b) => b.questionId)),
    [bookmarks]
  );

  // Merge validated course questions, English bank, and starter fallback questions (deduplicated)
  const allQuestions = useMemo<PastQuestionItem[]>(() => {
    const map = new Map<string, PastQuestionItem>();

    const isLegacySecondary = (q: { examCategory?: string; academicLevel?: string }): boolean => {
      const cat = `${q.examCategory || ""} ${q.academicLevel || ""}`.toLowerCase();
      return (
        cat.includes("secondary") ||
        cat.includes("ss1") ||
        cat.includes("ss2") ||
        cat.includes("ss3") ||
        cat.includes("waec") ||
        cat.includes("neco")
      );
    };

    const inferPathway = (q: { examCategory?: string; academicLevel?: string; courseCode?: string; subject?: string }): string => {
      const cat = `${q.examCategory || ""} ${q.academicLevel || ""}`.toLowerCase();
      if (cat.includes("jamb") || cat.includes("utme")) return "JAMB/UTME";
      if (q.courseCode || cat.includes("university") || cat.includes("level")) return "University";
      return "General";
    };

    const courseByCode = new Map<string, AcademicCourse>();
    for (const c of courses) {
      courseByCode.set(c.code.toUpperCase(), c);
    }

    const pushCourseQ = (q: Question) => {
      if (q.reviewStatus === "archived" || q.dedupStatus === "archived_duplicate") return;
      if (map.has(q.id)) return;
      const matchedCourse = q.courseCode ? courseByCode.get(q.courseCode.toUpperCase()) : undefined;
      const resolvedCategory = q.examCategory || matchedCourse?.category || q.academicLevel || matchedCourse?.academicLevel || "";
      if (isLegacySecondary({ examCategory: resolvedCategory, academicLevel: q.academicLevel || matchedCourse?.academicLevel })) return;
      const anyQ = q as Question & { institution?: string; examYear?: number };
      const resolvedYear = anyQ.examYear || q.source?.year;
      map.set(q.id, {
        ...q,
        bankScope: q.subject === "Use of English" ? "english" : "course",
        examCategory: inferPathway({
          examCategory: resolvedCategory,
          academicLevel: q.academicLevel || matchedCourse?.academicLevel,
          courseCode: q.courseCode,
          subject: q.subject,
        }),
        institution: anyQ.institution || "",
        examYear: resolvedYear && Number.isFinite(Number(resolvedYear)) ? Number(resolvedYear) : undefined,
      });
    };

    for (const q of bankQuestions) pushCourseQ(q);
    for (const eq of englishQuestions) {
      if (eq.reviewStatus === "archived" || eq.dedupStatus === "archived_duplicate") continue;
      if (map.has(eq.id)) continue;
      map.set(eq.id, {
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
        topic: eq.topic || "General",
        difficulty: eq.difficulty,
        explanation: eq.explanation,
        source: {
          title: "MedIQ Use of English Bank",
          author: "Academic Committee",
          reference: eq.topic || "Use of English",
        },
        sourceClassification: eq.sourceClassification,
        reviewStatus: eq.reviewStatus,
        academicLevel: eq.academicLevel,
        examCategory: inferPathway({ examCategory: eq.examCategory || "JAMB UTME", academicLevel: eq.academicLevel }),
        dedupClusterId: eq.dedupClusterId,
        dedupStatus: eq.dedupStatus,
        duplicateOfId: eq.duplicateOfId,
        bankScope: "english",
      });
    }
    for (const mq of MOCK_QUESTIONS) pushCourseQ(mq);

    return Array.from(map.values());
  }, [bankQuestions, englishQuestions, courses]);

  const pathways = useMemo(() => {
    const base = ["All", "JAMB/UTME", "University"];
    const extras = new Set(
      allQuestions.map((q) => q.examCategory).filter((v): v is string => Boolean(v && !base.includes(v)))
    );
    return [...base, ...Array.from(extras)];
  }, [allQuestions]);

  const institutions = useMemo(() => {
    const set = new Set(allQuestions.map((q) => q.institution).filter((v): v is string => Boolean(v && v.trim())));
    return ["All", ...Array.from(set).sort()];
  }, [allQuestions]);

  const subjectOptions = useMemo(() => {
    const set = new Set<string>();
    for (const q of allQuestions) {
      if (pathwayFilter !== "All" && q.examCategory !== pathwayFilter) continue;
      const label = q.courseCode ? `${q.courseCode} — ${q.subject}` : q.subject;
      if (label) set.add(label);
    }
    return ["All", ...Array.from(set).sort()];
  }, [allQuestions, pathwayFilter]);

  const topicOptions = useMemo(() => {
    const set = new Set<string>();
    for (const q of allQuestions) {
      if (pathwayFilter !== "All" && q.examCategory !== pathwayFilter) continue;
      const subjLabel = q.courseCode ? `${q.courseCode} — ${q.subject}` : q.subject;
      if (subjectFilter !== "All" && subjLabel !== subjectFilter) continue;
      if (q.topic) set.add(q.topic);
    }
    return ["All", ...Array.from(set).sort()];
  }, [allQuestions, pathwayFilter, subjectFilter]);

  const yearOptions = useMemo(() => {
    const set = new Set<number>();
    for (const q of allQuestions) {
      if (q.examYear && q.examYear > 1900) set.add(q.examYear);
    }
    return ["All", ...Array.from(set).sort((a, b) => b - a).map(String)];
  }, [allQuestions]);

  const filtered = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return allQuestions.filter((q) => {
      if (pathwayFilter !== "All" && q.examCategory !== pathwayFilter) return false;
      if (institutionFilter !== "All" && q.institution !== institutionFilter) return false;
      const subjLabel = q.courseCode ? `${q.courseCode} — ${q.subject}` : q.subject;
      if (subjectFilter !== "All" && subjLabel !== subjectFilter) return false;
      if (topicFilter !== "All" && q.topic !== topicFilter) return false;
      if (yearFilter !== "All" && String(q.examYear || "") !== yearFilter) return false;
      if (!query) return true;
      return (
        q.question.toLowerCase().includes(query) ||
        q.subject.toLowerCase().includes(query) ||
        q.topic.toLowerCase().includes(query) ||
        (q.courseCode || "").toLowerCase().includes(query) ||
        (q.source?.reference || "").toLowerCase().includes(query)
      );
    });
  }, [allQuestions, pathwayFilter, institutionFilter, subjectFilter, topicFilter, yearFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  // Restore any interrupted Past Questions randomised practice session identically on refresh
  useEffect(() => {
    const snap = loadLocalActiveSession("past_questions", userId);
    if (!snap || !Array.isArray(snap.questions) || snap.questions.length === 0) return;

    setSessionId(snap.sessionId || "");
    setSessionToken(snap.sessionToken || "");
    setPracticeQuestions(snap.questions);
    setPracticeIndex(Math.min(Number(snap.currentIndex) || 0, snap.questions.length - 1));
    setSelectedAnswers(snap.selectedAnswers || {});
    setCheckedFeedback(snap.checkedFeedback || {});
    setElapsedSeconds(Number(snap.elapsedSeconds) || 0);
    setPracticeNotice(snap.practiceNotice || "");
    if (snap.pathwayFilter) setPathwayFilter(snap.pathwayFilter);
    if (snap.subjectFilter) setSubjectFilter(snap.subjectFilter);
    if (snap.topicFilter) setTopicFilter(snap.topicFilter);
    if (snap.yearFilter) setYearFilter(snap.yearFilter);
    setViewMode("practice");
  }, [userId]);

  const persistPracticeSnapshot = (overrides?: Partial<{
    questions: PastQuestionItem[];
    currentIndex: number;
    selectedAnswers: Record<string, "A" | "B" | "C" | "D">;
    checkedFeedback: Record<string, CheckedPqFeedback>;
    elapsedSeconds: number;
    sessionId: string;
    sessionToken: string;
    practiceNotice: string;
  }>) => {
    const qs = overrides?.questions || practiceQuestions;
    if (qs.length === 0) return;
    saveLocalActiveSession("past_questions", userId, {
      sessionId: overrides?.sessionId ?? sessionId,
      sessionToken: overrides?.sessionToken ?? sessionToken,
      questions: qs,
      questionIds: qs.map((q) => q.id),
      currentIndex: overrides?.currentIndex ?? practiceIndex,
      selectedAnswers: overrides?.selectedAnswers ?? selectedAnswers,
      checkedFeedback: overrides?.checkedFeedback ?? checkedFeedback,
      elapsedSeconds: overrides?.elapsedSeconds ?? elapsedSeconds,
      practiceNotice: overrides?.practiceNotice ?? practiceNotice,
      pathwayFilter,
      subjectFilter,
      topicFilter,
      yearFilter,
    });
  };

  // Practice Timer
  useEffect(() => {
    if (viewMode !== "practice") return;
    const timer = setInterval(() => {
      setElapsedSeconds((prev) => {
        const next = prev + 1;
        if (next % 5 === 0) {
          saveLocalActiveSession("past_questions", userId, {
            sessionId,
            sessionToken,
            questions: practiceQuestions,
            questionIds: practiceQuestions.map((q) => q.id),
            currentIndex: practiceIndex,
            selectedAnswers,
            checkedFeedback,
            elapsedSeconds: next,
            practiceNotice,
            pathwayFilter,
            subjectFilter,
            topicFilter,
            yearFilter,
          });
        }
        return next;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [viewMode, sessionId, sessionToken, practiceQuestions, practiceIndex, selectedAnswers, checkedFeedback, practiceNotice]);

  useEffect(() => {
    if (viewMode === "practice" && practiceQuestions.length > 0) {
      persistPracticeSnapshot({ currentIndex: practiceIndex });
    }
  }, [practiceIndex]);

  const launchCbtFromFilter = () => {
    if (subjectFilter === "All") {
      onStartCbtPractice(pathwayFilter === "JAMB/UTME" ? "Use of English" : "Biology", "All", "course");
      return;
    }
    if (subjectFilter === "Use of English") {
      onStartCbtPractice("Use of English", topicFilter, "english");
      return;
    }
    const cleanSubject = subjectFilter.includes(" — ") ? subjectFilter.split(" — ")[0] : subjectFilter;
    onStartCbtPractice(cleanSubject, topicFilter, "course");
  };

  const handleStartRandomPractice = async () => {
    if (isStartingPractice) return;
    setPracticeError("");
    setPracticeNotice("");

    if (filtered.length === 0) {
      setPracticeError("No past questions match your current filters.");
      return;
    }

    setIsStartingPractice(true);
    const requested = practiceCount <= 0 ? Math.min(filtered.length, 50) : practiceCount;
    const scopeKey = `pq_${pathwayFilter}_${subjectFilter}_${topicFilter}_${yearFilter}`;
    const recentIds = getRecentQuestionIds(userId, scopeKey);

    try {
      if (!isOnline()) {
        const recentSet = new Set(recentIds);
        const unseen = cryptoShuffleLocal(filtered.filter((q) => !recentSet.has(q.id)));
        const seen = cryptoShuffleLocal(filtered.filter((q) => recentSet.has(q.id)));
        const diversePool = selectDiverseQuestionsForSession([...unseen, ...seen]);
        const takeCount = Math.min(requested, diversePool.length);
        const combined = cryptoShuffleLocal(diversePool.slice(0, takeCount));
        const prepared = combined.map((q) =>
          shuffleOptionsEnabled ? shufflePqOptions(q) : q
        );

        if (diversePool.filter((q) => !recentSet.has(q.id)).length < takeCount) {
          clearRecentQuestionIds(userId, scopeKey);
        }
        recordRecentQuestionIds(userId, scopeKey, prepared.map((q) => q.id));

        const notice =
          diversePool.length < requested
            ? `Selected ${prepared.length} unique past questions (all ${diversePool.length} matching unique past questions available out of ${requested} requested).`
            : "";

        setSessionId("");
        setSessionToken("");
        setPracticeQuestions(prepared);
        setPracticeIndex(0);
        setSelectedAnswers({});
        setCheckedFeedback({});
        setElapsedSeconds(0);
        setPracticeNotice(notice);
        setCompletedAttempt(null);
        setViewMode("practice");

        persistPracticeSnapshot({
          sessionId: "",
          sessionToken: "",
          questions: prepared,
          currentIndex: 0,
          selectedAnswers: {},
          checkedFeedback: {},
          elapsedSeconds: 0,
          practiceNotice: notice,
        });
        return;
      }

      const parsedCourseCode = subjectFilter.includes(" — ")
        ? subjectFilter.split(" — ")[0].trim()
        : undefined;

      const resp = await fetch("/api/cbt/sessions/start", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-mediq-user": userId || "guest",
        },
        body: JSON.stringify({
          userId: userId || "guest",
          sessionType: "past_questions",
          mode: "Practice",
          requestedCount: requested,
          shuffleOptions: shuffleOptionsEnabled,
          filters: {
            pathway: pathwayFilter,
            subject: subjectFilter,
            courseCode: parsedCourseCode,
            topic: topicFilter,
            examYear: yearFilter,
            institution: institutionFilter,
          },
          recentQuestionIds: recentIds,
          candidateQuestions: filtered,
        }),
      });

      const data = await resp.json();
      if (!resp.ok || !data?.success) {
        throw new Error(data?.error || "Unable to initialise randomised Past Questions session.");
      }
      if (data.empty || !data.session || !Array.isArray(data.session.questions) || data.session.questions.length === 0) {
        setPracticeError("No valid past questions matched these filters.");
        return;
      }

      const s = data.session;
      const prepared: PastQuestionItem[] = s.questions.map((sq: any) => ({
        ...sq,
        correct_answer: "",
        explanation: "",
        bankScope: sq.subject === "Use of English" ? "english" : "course",
      }));

      if (s.unseenPoolExhausted) clearRecentQuestionIds(userId, scopeKey);
      recordRecentQuestionIds(userId, scopeKey, prepared.map((q) => q.id));

      const notice = s.insufficientBank
        ? `Selected ${s.selectedCount} unique past questions (all ${s.totalPoolCount} available matching your filters out of ${s.requestedCount} requested). Original wording and years are preserved verbatim.`
        : "";

      setSessionId(s.sessionId);
      setSessionToken(s.sessionToken);
      setPracticeQuestions(prepared);
      setPracticeIndex(0);
      setSelectedAnswers({});
      setCheckedFeedback({});
      setElapsedSeconds(0);
      setPracticeNotice(notice);
      setCompletedAttempt(null);
      setViewMode("practice");

      persistPracticeSnapshot({
        sessionId: s.sessionId,
        sessionToken: s.sessionToken,
        questions: prepared,
        currentIndex: 0,
        selectedAnswers: {},
        checkedFeedback: {},
        elapsedSeconds: 0,
        practiceNotice: notice,
      });
    } catch (err: any) {
      setPracticeError(err?.message || "Failed to start randomised Past Questions practice.");
    } finally {
      setIsStartingPractice(false);
    }
  };

  const handleSelectPracticeOption = async (questionId: string, option: "A" | "B" | "C" | "D") => {
    const nextAnswers = { ...selectedAnswers, [questionId]: option };
    setSelectedAnswers(nextAnswers);

    let nextFeedback = checkedFeedback;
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
              examYear: data.result.examYear,
            },
          };
          setCheckedFeedback(nextFeedback);
          setPracticeQuestions((prev) =>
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
        // Offline fallback handles grading on completion
      }
    }

    persistPracticeSnapshot({
      selectedAnswers: nextAnswers,
      checkedFeedback: nextFeedback,
    });
  };

  const handleFinishPractice = async () => {
    if (practiceQuestions.length === 0 || isSubmittingPractice) return;
    setIsSubmittingPractice(true);
    try {
      const total = practiceQuestions.length;
      let correctCount = 0;
      let incorrectCount = 0;
      let unansweredCount = 0;
      let scorePct = 0;
      let finalQuestions = practiceQuestions;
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
              negativeMarkingPenalty: 0,
              passingScorePercent: 50,
            }),
          });
          const json = await resp.json();
          if (resp.ok && json?.success && json.grading && Array.isArray(json.grading.results)) {
            correctCount = json.grading.correctCount;
            incorrectCount = json.grading.incorrectCount;
            unansweredCount = json.grading.unansweredCount;
            scorePct = json.grading.scorePercentage;

            const resultMap = new Map<string, any>();
            for (const r of json.grading.results) resultMap.set(r.questionId, r);

            finalQuestions = practiceQuestions.map((q) => {
              const r = resultMap.get(q.id);
              if (!r) return q;
              return {
                ...q,
                correct_answer: r.correctOption || q.correct_answer,
                originalCorrectAnswer: r.originalCorrectAnswer || q.originalCorrectAnswer,
                optionOrder: r.optionOrder || q.optionOrder,
                explanation: r.explanation || q.explanation || "",
                source: r.source || q.source,
                examYear: r.examYear || q.examYear,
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
              };
            });
            gradedRemotely = true;
          }
        } catch {
          gradedRemotely = false;
        }
      }

      if (!gradedRemotely) {
        finalQuestions.forEach((q) => {
          const sel = String(selectedAnswers[q.id] || "").trim().toUpperCase();
          const exp = String(checkedFeedback[q.id]?.correctOption || q.correct_answer || "")
            .trim()
            .toUpperCase();
          if (!sel) unansweredCount++;
          else if (exp && sel === exp) correctCount++;
          else incorrectCount++;
        });
        scorePct = total > 0 ? Math.round((correctCount / total) * 100) : 0;
        userAnswersPayload = finalQuestions.map((q) => {
          const sel = String(selectedAnswers[q.id] || "").trim().toUpperCase();
          const exp = String(checkedFeedback[q.id]?.correctOption || q.correct_answer || "")
            .trim()
            .toUpperCase();
          return {
            questionId: q.id,
            selectedOption: sel,
            originalCorrectAnswer: q.originalCorrectAnswer,
            optionOrder: q.optionOrder,
            isCorrect: Boolean(exp && sel === exp),
            timeSpentSeconds: Math.round(elapsedSeconds / total),
          };
        });
      }

      setPracticeQuestions(finalQuestions);

      const attempt: QuizAttempt = {
        id: `pq-attempt-${Date.now()}`,
        sessionId: sessionId || undefined,
        userId,
        date: new Date().toISOString().replace("T", " ").slice(0, 16),
        category: pathwayFilter !== "All" ? pathwayFilter : "Past Questions",
        subject: subjectFilter !== "All" ? subjectFilter : "Past Questions Mixed",
        topic: topicFilter !== "All" ? topicFilter : "All",
        difficulty: yearFilter !== "All" ? `Year ${yearFilter}` : "All",
        questionIds: finalQuestions.map((q) => q.id),
        totalQuestions: total,
        correctCount,
        incorrectCount,
        unansweredCount,
        scorePercentage: scorePct,
        timeTakenSeconds: elapsedSeconds,
        mode: "Practice",
        userAnswers: userAnswersPayload,
        isSynced: isOnline(),
      };

      clearLocalActiveSession("past_questions", userId);
      saveOfflineAttempt(attempt);
      onRecordAttempt?.(attempt);
      setCompletedAttempt(attempt);
      setResultFilter("all");
      setViewMode("result");
    } finally {
      setIsSubmittingPractice(false);
    }
  };

  // ==========================================
  // VIEW 2: ACTIVE RANDOMISED PAST QUESTIONS PRACTICE
  // ==========================================
  if (viewMode === "practice" && practiceQuestions.length > 0) {
    const q = practiceQuestions[practiceIndex];
    const selectedOpt = selectedAnswers[q.id];
    const feedback = checkedFeedback[q.id];
    const resolvedCorrect = feedback?.correctOption || q.correct_answer || "";
    const resolvedExp = feedback?.explanation || q.explanation || "";
    const resolvedSource = feedback?.source || q.source;
    const isAnswered = Boolean(selectedOpt && resolvedCorrect);
    const isSaved = bookmarkedIds.has(q.id);

    return (
      <div className="bg-slate-50 dark:bg-slate-950 py-5 sm:py-8 px-4 sm:px-6 lg:px-8 text-slate-900 dark:text-slate-100">
        <div className="max-w-4xl mx-auto space-y-5">
          {/* Header bar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => {
                  clearLocalActiveSession("past_questions", userId);
                  setViewMode("browse");
                }}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white shrink-0"
                title="Exit Practice Session"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <p className="font-bold text-slate-900 dark:text-white">
                  Past Questions Practice · Question {practiceIndex + 1} of {practiceQuestions.length}
                </p>
                <p className="text-[11px] text-slate-500 truncate">
                  {q.courseCode ? `${q.courseCode} · ` : ""}
                  {q.subject}
                  {q.topic ? ` · ${q.topic}` : ""}
                  {q.examYear ? ` · ${q.examYear}` : ""}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {onToggleBookmark && (
                <button
                  type="button"
                  onClick={() => onToggleBookmark(q, q.bankScope)}
                  className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1 ${
                    isSaved
                      ? "border-teal-400 text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/40"
                      : "border-slate-200 dark:border-slate-700 text-slate-500 hover:text-teal-600"
                  }`}
                >
                  <Bookmark className={`w-3.5 h-3.5 ${isSaved ? "fill-current" : ""}`} />
                  <span className="hidden sm:inline">{isSaved ? "Saved" : "Save"}</span>
                </button>
              )}

              <div className="flex items-center gap-1.5 font-mono font-bold bg-slate-100 dark:bg-slate-800 px-2.5 py-1.5 rounded-lg text-slate-700 dark:text-slate-200">
                <Clock className="w-3.5 h-3.5 text-teal-500" />
                <span>
                  {Math.floor(elapsedSeconds / 60)
                    .toString()
                    .padStart(2, "0")}
                  :{(elapsedSeconds % 60).toString().padStart(2, "0")}
                </span>
              </div>
            </div>
          </div>

          {practiceNotice && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{practiceNotice}</span>
            </div>
          )}

          {/* Question Palette */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
            <div className="flex items-center justify-between text-[11px] text-slate-500 font-semibold mb-2">
              <span>Session Navigator</span>
              <span>
                {Object.keys(selectedAnswers).length} of {practiceQuestions.length} answered
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {practiceQuestions.map((item, idx) => {
                const isCur = idx === practiceIndex;
                const ans = selectedAnswers[item.id];
                const fb = checkedFeedback[item.id];
                const key = fb?.correctOption || item.correct_answer;
                let cls = "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300";
                if (ans && key) {
                  cls = ans === key ? "bg-emerald-600 text-white font-bold" : "bg-rose-600 text-white font-bold";
                } else if (ans) {
                  cls = "bg-teal-600 text-white font-bold";
                }
                if (isCur) cls += " ring-2 ring-indigo-500 ring-offset-2 dark:ring-offset-slate-900";
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setPracticeIndex(idx)}
                    className={`w-7 h-7 rounded-lg text-xs font-semibold flex items-center justify-center ${cls}`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Question Card */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-7 space-y-5 shadow-md">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>
                {q.courseCode ? `${q.courseCode} · ` : ""}
                {q.subject}
                {q.topic ? ` · ${q.topic}` : ""}
              </span>
              <span className="font-semibold text-teal-700 dark:text-teal-400 tabular-nums">
                {q.examYear ? `Exam Year: ${q.examYear}` : q.examCategory || "Past Question"}
              </span>
            </div>

            {q.passage && (
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs leading-relaxed text-slate-700 dark:text-slate-200 whitespace-pre-line">
                {q.passage}
              </div>
            )}

            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-relaxed">
              {q.question}
            </h2>

            <div className="space-y-2.5">
              {[
                { key: "A", label: q.option_a },
                { key: "B", label: q.option_b },
                { key: "C", label: q.option_c },
                { key: "D", label: q.option_d },
              ].map((opt) => {
                const isSelected = selectedOpt === opt.key;
                const isRight = Boolean(resolvedCorrect && opt.key === resolvedCorrect);
                let style =
                  "bg-slate-50 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/60";
                if (isAnswered) {
                  if (isRight) {
                    style =
                      "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-500 text-emerald-900 dark:text-emerald-200 font-bold";
                  } else if (isSelected) {
                    style =
                      "bg-rose-50 dark:bg-rose-950/60 border-rose-500 text-rose-900 dark:text-rose-200 font-bold";
                  } else {
                    style = "opacity-60 bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800";
                  }
                } else if (isSelected) {
                  style =
                    "bg-teal-50 dark:bg-teal-950/40 border-teal-500 text-teal-900 dark:text-teal-200 font-bold";
                }

                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => handleSelectPracticeOption(q.id, opt.key as any)}
                    className={`w-full p-3.5 rounded-xl border text-left text-xs font-medium transition-all flex items-start gap-3 ${style}`}
                  >
                    <span
                      className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs font-extrabold shrink-0 ${
                        isAnswered && isRight
                          ? "bg-emerald-600 text-white"
                          : isAnswered && isSelected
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

            {isAnswered && (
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
                      <span>Incorrect. Correct Answer: Option {resolvedCorrect}</span>
                    </>
                  )}
                </div>
                {resolvedExp && <p className="leading-relaxed">{resolvedExp}</p>}
                {(resolvedSource?.title || q.examYear) && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                    Source: {resolvedSource?.title || "Past Question Archive"}
                    {resolvedSource?.reference ? ` · ${resolvedSource.reference}` : ""}
                    {q.examYear ? ` (${q.examYear})` : ""}
                  </p>
                )}
              </div>
            )}

            <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                disabled={practiceIndex === 0}
                onClick={() => setPracticeIndex((i) => Math.max(0, i - 1))}
                className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 disabled:opacity-40 text-xs font-semibold"
              >
                Previous
              </button>

              <div className="flex items-center gap-2">
                {practiceIndex < practiceQuestions.length - 1 && (
                  <button
                    type="button"
                    onClick={() => setPracticeIndex((i) => Math.min(practiceQuestions.length - 1, i + 1))}
                    className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold"
                  >
                    Next
                  </button>
                )}
                <button
                  type="button"
                  disabled={isSubmittingPractice}
                  onClick={handleFinishPractice}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold"
                >
                  {isSubmittingPractice ? "Saving..." : "Finish & Save Session"}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ==========================================
  // VIEW 3: PRACTICE SESSION SUMMARY & REVIEW
  // ==========================================
  if (viewMode === "result" && completedAttempt) {
    const reviewed = practiceQuestions.filter((q) => {
      const isRight = selectedAnswers[q.id] === q.correct_answer;
      if (resultFilter === "correct") return isRight;
      if (resultFilter === "incorrect") return !isRight;
      return true;
    });

    return (
      <div className="bg-slate-50 dark:bg-slate-950 py-5 sm:py-8 px-4 sm:px-6 lg:px-8 text-slate-900 dark:text-slate-100">
        <div className="max-w-4xl mx-auto space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5 shadow-md">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400">
                  Past Questions Practice Summary
                </p>
                <h1 className="text-xl font-extrabold text-slate-900 dark:text-white mt-0.5">
                  {completedAttempt.subject}
                </h1>
                <p className="text-xs text-slate-500 mt-0.5">
                  Saved to your performance tracker · {completedAttempt.date}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleStartRandomPractice}
                  className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  <span>New Random Session</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("browse")}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Back to Archive</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              <div className="p-3.5 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800">
                <p className="text-2xl font-black text-teal-600 dark:text-teal-400">
                  {completedAttempt.scorePercentage}%
                </p>
                <p className="text-[11px] font-semibold text-slate-500">Accuracy</p>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
                  {completedAttempt.correctCount}
                </p>
                <p className="text-[11px] font-semibold text-slate-500">Correct</p>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <p className="text-2xl font-black text-rose-600 dark:text-rose-400">
                  {completedAttempt.incorrectCount + (completedAttempt.unansweredCount || 0)}
                </p>
                <p className="text-[11px] font-semibold text-slate-500">Missed / Skipped</p>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <p className="text-2xl font-black text-slate-900 dark:text-white">
                  {Math.floor(completedAttempt.timeTakenSeconds / 60)}m{" "}
                  {completedAttempt.timeTakenSeconds % 60}s
                </p>
                <p className="text-[11px] font-semibold text-slate-500">Duration</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <span className="text-xs font-bold">Question Review ({reviewed.length})</span>
              <div className="flex gap-1.5 text-xs">
                {(["all", "incorrect", "correct"] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setResultFilter(tab)}
                    className={`px-3 py-1 rounded-lg font-semibold capitalize ${
                      resultFilter === tab
                        ? "bg-teal-600 text-white"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              {reviewed.map((q, idx) => {
                const chosen = selectedAnswers[q.id] || "None";
                const isRight = chosen === q.correct_answer;
                return (
                  <div
                    key={q.id}
                    className={`p-4 rounded-xl border text-xs space-y-2 ${
                      isRight
                        ? "border-emerald-200 dark:border-emerald-800 bg-emerald-50/30 dark:bg-emerald-950/20"
                        : "border-rose-200 dark:border-rose-800 bg-rose-50/30 dark:bg-rose-950/20"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="font-bold text-slate-900 dark:text-white">
                        Q{idx + 1} · {q.courseCode ? `${q.courseCode} · ` : ""}
                        {q.subject}
                        {q.examYear ? ` · ${q.examYear}` : ""}
                      </span>
                      <span className={isRight ? "text-emerald-600 font-bold" : "text-rose-600 font-bold"}>
                        Your Answer: {chosen} · Correct: {q.correct_answer}
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">{q.question}</p>
                    {q.explanation && (
                      <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{q.explanation}</p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ==========================================
  // VIEW 1: PAST QUESTIONS ARCHIVE & SESSION LAUNCHER
  // ==========================================
  return (
    <div className="bg-slate-50 dark:bg-slate-950 py-5 sm:py-8 px-4 sm:px-6 lg:px-8 text-slate-900 dark:text-slate-100">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Header */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-sky-600 dark:text-sky-400 flex items-center gap-1.5">
              <BookOpen className="w-4 h-4" /> Examination Archive
            </p>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
              Past Questions
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-2xl">
              Review examination questions or launch a randomised, duplicate-free practice session preserving original wording and exam years.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              onClick={() => setRevealAll((v) => !v)}
              className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
            >
              {revealAll ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              <span>{revealAll ? "Hide All Answers" : "Reveal Answers"}</span>
            </button>
            <button
              onClick={launchCbtFromFilter}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shadow-xs"
            >
              <ClipboardCheck className="w-4 h-4" />
              <span>Timed CBT Mode</span>
            </button>
          </div>
        </section>

        {/* Pathway Quick Selector */}
        <section className="flex flex-wrap items-center gap-2" aria-label="Filter by academic pathway">
          {pathways.map((p) => (
            <button
              key={p}
              onClick={() => {
                setPathwayFilter(p);
                setSubjectFilter("All");
                setTopicFilter("All");
                setPage(1);
              }}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap ${
                pathwayFilter === p
                  ? "bg-teal-600 text-white border-teal-600 shadow-xs"
                  : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-teal-400"
              }`}
            >
              {p}
            </button>
          ))}
        </section>

        {/* Search, Structured Filters & Randomised Practice Launcher */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
            <Filter className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            <span>Filter Past Questions</span>
            <span className="ml-auto text-slate-500 tabular-nums font-normal">
              {filtered.length} question{filtered.length === 1 ? "" : "s"} found
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="relative sm:col-span-2 lg:col-span-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Search keyword, code, topic..."
                className="w-full min-h-[42px] pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs focus:ring-2 focus:ring-teal-500 focus:outline-hidden"
              />
            </div>

            <select
              value={subjectFilter}
              onChange={(e) => {
                setSubjectFilter(e.target.value);
                setTopicFilter("All");
                setPage(1);
              }}
              aria-label="Filter by subject or course code"
              className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium"
            >
              {subjectOptions.map((s) => (
                <option key={s} value={s}>
                  {s === "All" ? "All Subjects & Course Codes" : s}
                </option>
              ))}
            </select>

            <select
              value={topicFilter}
              onChange={(e) => {
                setTopicFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by topic"
              className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium"
            >
              {topicOptions.map((t) => (
                <option key={t} value={t}>
                  {t === "All" ? "All Topics" : t}
                </option>
              ))}
            </select>

            <select
              value={yearFilter}
              onChange={(e) => {
                setYearFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by examination year"
              className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y === "All" ? "All Available Years" : `Year: ${y}`}
                </option>
              ))}
            </select>

            {institutions.length > 1 && (
              <select
                value={institutionFilter}
                onChange={(e) => {
                  setInstitutionFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by institution"
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium"
              >
                {institutions.map((inst) => (
                  <option key={inst} value={inst}>
                    {inst === "All" ? "All Institutions" : inst}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Randomised Practice Session Bar */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
                <Shuffle className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                <span>Randomised Practice:</span>
              </div>
              <select
                value={practiceCount}
                onChange={(e) => setPracticeCount(Number(e.target.value))}
                aria-label="Number of past questions for practice session"
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold"
              >
                {[5, 10, 15, 20, 30].map((n) => (
                  <option key={n} value={n}>
                    {n} Questions
                  </option>
                ))}
                <option value={0}>All Matching ({Math.min(filtered.length, 50)})</option>
              </select>
              <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={shuffleOptionsEnabled}
                  onChange={(e) => setShuffleOptionsEnabled(e.target.checked)}
                  className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                />
                <span>Shuffle answer options</span>
              </label>
            </div>

            <button
              type="button"
              disabled={filtered.length === 0 || isStartingPractice}
              onClick={handleStartRandomPractice}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs shrink-0"
            >
              {isStartingPractice ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Preparing Session...</span>
                </>
              ) : (
                <>
                  <Shuffle className="w-3.5 h-3.5" />
                  <span>Start Randomised Practice</span>
                </>
              )}
            </button>
          </div>

          {practiceError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-medium">
              {practiceError}
            </div>
          )}
        </section>

        {/* Questions List */}
        {pageItems.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-3">
            <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              No past questions match these filters
            </h2>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Try clearing one of your filters or switch academic pathway to explore available questions.
            </p>
            <button
              onClick={() => {
                setPathwayFilter("All");
                setInstitutionFilter("All");
                setSubjectFilter("All");
                setTopicFilter("All");
                setYearFilter("All");
                setSearchQuery("");
                setPage(1);
              }}
              className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <section className="space-y-4">
            {pageItems.map((q, idx) => {
              const isRevealed = revealAll || Boolean(revealedIds[q.id]);
              const number = (safePage - 1) * PAGE_SIZE + idx + 1;
              const isSaved = bookmarkedIds.has(q.id);
              const correctKey = String(q.correct_answer || "").trim().toUpperCase();

              return (
                <article
                  key={q.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3.5"
                >
                  {/* Clean typographic metadata row (no pill clutter) */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                        Question {number}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-teal-700 dark:text-teal-400">
                        {q.courseCode ? `${q.courseCode} (${q.subject})` : q.subject}
                      </span>
                      {q.topic && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate max-w-[220px]">{q.topic}</span>
                        </>
                      )}
                      {q.examYear && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums font-medium">{q.examYear}</span>
                        </>
                      )}
                      {q.examCategory && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{q.examCategory}</span>
                        </>
                      )}
                    </div>

                    {onToggleBookmark && (
                      <button
                        onClick={() => onToggleBookmark(q, q.bankScope)}
                        className={`min-h-[36px] px-2.5 py-1 rounded-lg border text-xs font-medium flex items-center gap-1 shrink-0 transition-colors ${
                          isSaved
                            ? "border-teal-400 text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/40"
                            : "border-slate-200 dark:border-slate-700 text-slate-500 hover:text-teal-600"
                        }`}
                      >
                        <Bookmark className={`w-3.5 h-3.5 ${isSaved ? "fill-current" : ""}`} />
                        <span>{isSaved ? "Saved" : "Save"}</span>
                      </button>
                    )}
                  </div>

                  {q.passage && (
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs leading-relaxed text-slate-700 dark:text-slate-300 whitespace-pre-line">
                      {q.passage}
                    </div>
                  )}

                  <p className="text-sm font-semibold text-slate-900 dark:text-white leading-relaxed">
                    {q.question}
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    {[
                      { key: "A", label: q.option_a },
                      { key: "B", label: q.option_b },
                      { key: "C", label: q.option_c },
                      { key: "D", label: q.option_d },
                    ].map((opt) => {
                      const isRight = isRevealed && opt.key === correctKey;
                      return (
                        <div
                          key={opt.key}
                          className={`p-3 rounded-xl border flex items-start gap-2.5 transition-colors ${
                            isRight
                              ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 dark:border-emerald-700 text-emerald-950 dark:text-emerald-100 font-semibold"
                              : "bg-slate-50/70 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200"
                          }`}
                        >
                          <span
                            className={`w-5 h-5 rounded flex items-center justify-center text-[11px] font-bold shrink-0 ${
                              isRight
                                ? "bg-emerald-600 text-white"
                                : "bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200"
                            }`}
                          >
                            {opt.key}
                          </span>
                          <span className="leading-snug flex-1">{opt.label}</span>
                          {isRight && (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      onClick={() =>
                        setRevealedIds((prev) => ({ ...prev, [q.id]: !prev[q.id] }))
                      }
                      className="min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 flex items-center gap-1.5 transition-colors"
                    >
                      {isRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      <span>{isRevealed ? "Hide Answer & Explanation" : "Show Answer & Explanation"}</span>
                    </button>

                    <button
                      onClick={() =>
                        onStartCbtPractice(
                          q.courseCode || q.subject,
                          q.topic || "All",
                          q.bankScope
                        )
                      }
                      className="text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-teal-600 dark:hover:text-teal-400"
                    >
                      Practise this topic in CBT →
                    </button>
                  </div>

                  {isRevealed && (
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs space-y-1.5">
                      <p className="font-bold text-emerald-700 dark:text-emerald-400">
                        Correct Answer: Option {correctKey}
                      </p>
                      {q.explanation && (
                        <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                          {q.explanation}
                        </p>
                      )}
                      {q.source?.title && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                          Source: {q.source.title}
                          {q.source.reference ? ` · ${q.source.reference}` : ""}
                          {q.source.year ? ` (${q.source.year})` : ""}
                        </p>
                      )}
                    </div>
                  )}
                </article>
              );
            })}

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between pt-2">
                <button
                  disabled={safePage <= 1}
                  onClick={() => {
                    setPage((p) => Math.max(1, p - 1));
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5"
                >
                  <ChevronLeft className="w-4 h-4" /> Previous
                </button>
                <span className="text-xs text-slate-500 tabular-nums">
                  Page {safePage} of {totalPages}
                </span>
                <button
                  disabled={safePage >= totalPages}
                  onClick={() => {
                    setPage((p) => Math.min(totalPages, p + 1));
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5"
                >
                  Next <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
};
