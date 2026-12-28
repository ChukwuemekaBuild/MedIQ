import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Award,
  Clock,
  Eye,
  EyeOff,
  Loader2,
  Play,
  Trophy,
  AlertCircle,
  CheckCircle2,
  Flame,
  Zap,
  ShieldCheck,
  Target,
  Swords,
  Printer,
  Star,
} from "lucide-react";
import { useFirebase } from "../contexts/FirebaseContext";
import {
  fetchChallenges,
  fetchLeaderboard,
  fetchPracticeChallengeAttempts,
  makeDocId,
  saveChallengeSubmission,
  savePracticeChallengeAttempt,
} from "../services/firestoreService";
import {
  AcademicCourse,
  ChallengeRecord,
  ChallengeSubmission,
  PracticeChallengeAttempt,
  Question,
} from "../types";
import { MOCK_QUESTIONS } from "../data/mockData";
import { selectDiverseQuestionsForSession } from "../../shared/semanticDedup";

interface ChallengeArenaProps {
  bankQuestions?: Question[];
  courses?: AcademicCourse[];
  onOpenAuth?: () => void;
}

type ArenaTab = "home" | "official" | "practice" | "leaderboards" | "battles" | "achievements";
type ActiveSession = {
  isPractice: boolean;
  challenge: ChallengeRecord;
  practiceMode?: "quick" | "subject" | "mixed";
  courseCode?: string;
};

export const ChallengeArena: React.FC<ChallengeArenaProps> = ({
  bankQuestions = [],
  courses = [],
  onOpenAuth,
}) => {
  const { firebaseUser, profile, updateUserProfileInDb } = useFirebase();
  const activeCourses = useMemo(() => courses.filter((c) => c.isActive), [courses]);

  const [tab, setTab] = useState<ArenaTab>("home");
  const [cadenceFilter, setCadenceFilter] = useState<"all" | "daily" | "weekly" | "subject" | "tournament">("all");
  const [lbFilter, setLbFilter] = useState<"global" | "daily" | "weekly" | "monthly" | "subject">("global");
  const [lbSubject, setLbSubject] = useState("ALL");
  const [practiceCourseCode, setPracticeCourseCode] = useState("");

  const [challenges, setChallenges] = useState<ChallengeRecord[]>([]);
  const [leaderboard, setLeaderboard] = useState<ChallengeSubmission[]>([]);
  const [practiceHistory, setPracticeHistory] = useState<PracticeChallengeAttempt[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [statusMsg, setStatusMsg] = useState("");

  // Active challenge / sprint session
  const [activeSession, setActiveSession] = useState<ActiveSession | null>(null);
  const [challengeQs, setChallengeQs] = useState<Question[]>([]);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, string>>({});
  const [timeLeft, setTimeLeft] = useState(0);
  const [initialDuration, setInitialDuration] = useState(180);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{
    score: number;
    total: number;
    percentage: number;
    xpEarned: number;
    isPractice: boolean;
    receipt?: string;
  } | null>(null);
  const autoSubmittedRef = useRef(false);

  const loadData = async () => {
    if (!firebaseUser) {
      setChallenges([]);
      setLeaderboard([]);
      setPracticeHistory([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [cList, lb, pList] = await Promise.all([
        fetchChallenges(false),
        fetchLeaderboard(),
        fetchPracticeChallengeAttempts(firebaseUser.uid).catch(() => []),
      ]);
      setChallenges(cList);
      setLeaderboard(lb);
      setPracticeHistory(pList);
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to load Challenge Arena data.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [firebaseUser]);

  useEffect(() => {
    if (!activeSession || result) return;
    if (timeLeft <= 0) {
      if (!autoSubmittedRef.current && !submitting) {
        autoSubmittedRef.current = true;
        void handleSubmitChallenge();
      }
      return;
    }
    const timer = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeSession, result, timeLeft, submitting]);

  // Derived student stats
  const myOfficial = useMemo(
    () => (firebaseUser ? leaderboard.filter((s) => s.userId === firebaseUser.uid) : []),
    [leaderboard, firebaseUser]
  );

  const totalXp = useMemo(() => {
    const offXp = myOfficial.reduce((acc, s) => acc + (s.xpEarned ?? Math.round((s.score / (s.total || 1)) * 50)), 0);
    const prXp = practiceHistory.reduce((acc, p) => acc + (p.xpEarned ?? 0), 0);
    return offXp + prXp;
  }, [myOfficial, practiceHistory]);

  const level = Math.floor(totalXp / 250) + 1;
  const xpIntoLevel = totalXp % 250;
  const totalBattles = myOfficial.length + practiceHistory.length;

  const myBestPct = useMemo(() => {
    const pcts = [
      ...myOfficial.map((s) => s.percentage ?? Math.round((s.score / (s.total || 1)) * 100)),
      ...practiceHistory.map((p) => p.percentage),
    ];
    return pcts.length > 0 ? Math.max(...pcts) : 0;
  }, [myOfficial, practiceHistory]);

  const myStreak = useMemo(() => {
    const dates = Array.from(
      new Set([
        ...myOfficial.map((s) => (s.createdAt || "").slice(0, 10)),
        ...practiceHistory.map((p) => (p.createdAt || "").slice(0, 10)),
      ].filter(Boolean))
    ).sort().reverse();
    if (dates.length === 0) return 0;
    let streak = 0;
    const cursor = new Date();
    for (let i = 0; i < 60; i++) {
      const key = cursor.toISOString().slice(0, 10);
      if (dates.includes(key)) {
        streak += 1;
      } else if (i > 0) {
        break;
      }
      cursor.setDate(cursor.getDate() - 1);
    }
    return streak;
  }, [myOfficial, practiceHistory]);

  const myGlobalRank = useMemo(() => {
    if (!firebaseUser || leaderboard.length === 0) return null;
    const bestByUser = new Map<string, number>();
    for (const s of leaderboard) {
      const pct = s.percentage ?? Math.round((s.score / (s.total || 1)) * 100);
      const prev = bestByUser.get(s.userId) ?? -1;
      if (pct > prev) bestByUser.set(s.userId, pct);
    }
    const sorted = Array.from(bestByUser.entries()).sort((a, b) => b[1] - a[1]);
    const idx = sorted.findIndex(([uid]) => uid === firebaseUser.uid);
    return idx >= 0 ? idx + 1 : null;
  }, [leaderboard, firebaseUser]);

  const filteredChallenges = useMemo(() => {
    return challenges.filter((c) => cadenceFilter === "all" || c.cadence === cadenceFilter);
  }, [challenges, cadenceFilter]);

  const leaderboardSubjects = useMemo(() => {
    const set = new Set<string>();
    for (const s of leaderboard) {
      if (s.courseCode) set.add(s.courseCode);
      else if (s.subject) set.add(s.subject);
    }
    for (const c of activeCourses) set.add(c.code);
    return Array.from(set).sort();
  }, [leaderboard, activeCourses]);

  const filteredLeaderboard = useMemo(() => {
    const now = Date.now();
    const todayKey = new Date().toISOString().slice(0, 10);
    const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
    const monthAgo = now - 30 * 24 * 60 * 60 * 1000;

    return leaderboard
      .filter((s) => {
        const ts = new Date(s.createdAt || "").getTime();
        if (lbFilter === "daily") return (s.periodKey || s.createdAt?.slice(0, 10)) === todayKey;
        if (lbFilter === "weekly") return Number.isFinite(ts) && ts >= weekAgo;
        if (lbFilter === "monthly") return Number.isFinite(ts) && ts >= monthAgo;
        if (lbFilter === "subject" && lbSubject !== "ALL") {
          return (
            s.courseCode?.toUpperCase() === lbSubject.toUpperCase() ||
            s.subject?.toUpperCase() === lbSubject.toUpperCase()
          );
        }
        return true;
      })
      .sort((a, b) => {
        const pctA = a.percentage ?? Math.round((a.score / (a.total || 1)) * 100);
        const pctB = b.percentage ?? Math.round((b.score / (b.total || 1)) * 100);
        if (pctB !== pctA) return pctB - pctA;
        return (a.timeTakenSeconds ?? 9999) - (b.timeTakenSeconds ?? 9999);
      });
  }, [leaderboard, lbFilter, lbSubject]);

  const pickQuestionsFor = (subjectOrCode: string, count: number, strictCourse = false): Question[] => {
    const activeBank = bankQuestions.filter(
      (q) => q.reviewStatus !== "archived" && q.dedupStatus !== "archived_duplicate"
    );
    const combined = [...activeBank, ...MOCK_QUESTIONS];
    const target = subjectOrCode.trim().toUpperCase();
    let pool = combined;

    if (target && target !== "ALL" && target !== "MIXED") {
      const matched = combined.filter(
        (q) =>
          (q.courseCode && q.courseCode.toUpperCase() === target) ||
          q.subject?.toUpperCase() === target ||
          q.subject?.toLowerCase().includes(subjectOrCode.toLowerCase())
      );
      if (matched.length > 0 || strictCourse) {
        pool = matched;
      }
    }
    const shuffled = [...pool].sort(() => Math.random() - 0.5);
    const diverse = selectDiverseQuestionsForSession(shuffled);
    return diverse.slice(0, Math.min(count, diverse.length));
  };

  const startOfficialChallenge = (c: ChallengeRecord) => {
    setErrorMsg("");
    setStatusMsg("");
    setResult(null);
    setSelectedAnswers({});
    autoSubmittedRef.current = false;

    const qCount = c.questionCount || 5;
    const chosen = pickQuestionsFor(c.subject || "Mixed", qCount, false);
    if (chosen.length === 0) {
      setErrorMsg("No questions are available for this challenge yet.");
      return;
    }
    const dur = c.durationSeconds || 180;
    setChallengeQs(chosen);
    setInitialDuration(dur);
    setTimeLeft(dur);
    setActiveSession({ isPractice: false, challenge: c });
  };

  const startPracticeSprint = (mode: "quick" | "subject" | "mixed", code?: string) => {
    setErrorMsg("");
    setStatusMsg("");
    setResult(null);
    setSelectedAnswers({});
    autoSubmittedRef.current = false;

    const count = mode === "mixed" ? 10 : 5;
    const target = mode === "subject" && code ? code : "Mixed";
    const chosen = pickQuestionsFor(target, count, mode === "subject" && Boolean(code));

    if (chosen.length === 0) {
      setErrorMsg(
        `No questions are currently available in the ${code} bank. Add or generate questions for ${code} first (strict course isolation enabled).`
      );
      return;
    }

    const dur = count * 35;
    const selectedCourse = activeCourses.find((c) => c.code === code);
    const title =
      mode === "subject" && code
        ? `${code} Practice Sprint`
        : mode === "mixed"
        ? "Mixed 10-Question Practice Arena"
        : "Quick 5-Question Sprint";

    setChallengeQs(chosen);
    setInitialDuration(dur);
    setTimeLeft(dur);
    setActiveSession({
      isPractice: true,
      practiceMode: mode,
      courseCode: code || undefined,
      challenge: {
        id: `practice_${mode}_${Date.now()}`,
        title,
        subject: selectedCourse ? selectedCourse.title : target,
        cadence: "daily",
        durationSeconds: dur,
        active: true,
        xpReward: mode === "mixed" ? 60 : 35,
        createdBy: "practice",
        createdAt: new Date().toISOString(),
      },
    });
  };

  const handleSubmitChallenge = async () => {
    if (!activeSession || submitting) return;
    setSubmitting(true);
    setErrorMsg("");
    const timeTakenSeconds = Math.max(1, initialDuration - timeLeft);

    try {
      const keyMap: Record<string, string> = {};
      const answers = challengeQs.map((q) => {
        keyMap[q.id] = q.correct_answer;
        return {
          questionId: q.id,
          selectedOption: selectedAnswers[q.id] || "",
        };
      });

      const resp = await fetch("/api/challenges/score", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          answers,
          keyMap,
          challengeId: activeSession.challenge.id,
          userId: firebaseUser?.uid || "guest",
          xpReward: activeSession.challenge.xpReward || 50,
        }),
      });
      const json = await resp.json();
      if (!resp.ok || !json.success) {
        throw new Error(json.error || "Failed to score challenge.");
      }

      const scoreData = {
        score: json.score,
        total: json.total,
        percentage: json.percentage,
        xpEarned: json.xpEarned ?? 25,
        isPractice: activeSession.isPractice,
        receipt: json.receipt,
      };
      setResult(scoreData);

      if (firebaseUser) {
        if (activeSession.isPractice) {
          // Always save practice sprints to owner-private collection (never pollutes leaderboards or triggers challengeId rule error!)
          const attempt: PracticeChallengeAttempt = {
            id: makeDocId("pat"),
            userId: firebaseUser.uid,
            displayName:
              profile?.fullName || firebaseUser.displayName || firebaseUser.email?.split("@")[0] || "Learner",
            title: activeSession.challenge.title,
            mode: activeSession.practiceMode || "quick",
            courseCode: activeSession.courseCode,
            subject: activeSession.challenge.subject,
            score: json.score,
            total: json.total,
            percentage: json.percentage,
            xpEarned: json.xpEarned ?? 25,
            timeTakenSeconds,
            createdAt: new Date().toISOString(),
          };
          await savePracticeChallengeAttempt(attempt);
          setPracticeHistory((prev) => [attempt, ...prev]);
          setStatusMsg("Practice sprint saved to My Battles (unranked — does not affect official leaderboards).");
        } else {
          // Official verified challenge stored in challengeSubmissions
          const sub: ChallengeSubmission = {
            id: makeDocId("sub"),
            userId: firebaseUser.uid,
            displayName:
              profile?.showOnLeaderboard === false
                ? "Anonymous Learner"
                : profile?.fullName || firebaseUser.displayName || "Learner",
            challengeId: activeSession.challenge.id,
            challengeTitle: activeSession.challenge.title,
            subject: activeSession.challenge.subject,
            courseCode: activeSession.challenge.eligibleCourses?.[0],
            mode: activeSession.challenge.mode || "timed",
            score: json.score,
            total: json.total,
            percentage: json.percentage,
            xpEarned: json.xpEarned ?? 50,
            timeTakenSeconds,
            receipt: json.receipt,
            periodKey: json.periodKey,
            createdAt: new Date().toISOString(),
          };
          await saveChallengeSubmission(sub);
          setLeaderboard((prev) =>
            [sub, ...prev].sort(
              (a, b) => (b.percentage ?? b.score / (b.total || 1)) - (a.percentage ?? a.score / (a.total || 1))
            )
          );
          setStatusMsg("Official challenge score verified and recorded on the Leaderboard!");
        }
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not submit challenge.");
    } finally {
      setSubmitting(false);
    }
  };

  const togglePrivacy = async () => {
    if (!firebaseUser) {
      onOpenAuth?.();
      return;
    }
    const nextVal = profile?.showOnLeaderboard === false;
    try {
      await updateUserProfileInDb({ showOnLeaderboard: nextVal });
      setStatusMsg(
        nextVal
          ? "Your name will be visible on future leaderboard submissions."
          : "Future submissions will appear as Anonymous Learner."
      );
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not update privacy preference.");
    }
  };

  const badges = [
    { id: "first", title: "First Arena Entry", desc: "Complete 1 challenge or sprint", unlocked: totalBattles >= 1, icon: Swords },
    { id: "sharp", title: "Sharpshooter", desc: "Score 80% or higher in any run", unlocked: myBestPct >= 80, icon: Target },
    { id: "perfect", title: "Flawless Run", desc: "Score 100% on a challenge", unlocked: myBestPct === 100, icon: Star },
    { id: "veteran", title: "Arena Veteran", desc: "Complete 5+ total battles", unlocked: totalBattles >= 5, icon: ShieldCheck },
    { id: "streak", title: "Consistent Scholar", desc: "Maintain a 3+ day streak", unlocked: myStreak >= 3, icon: Flame },
  ];

  const fmtTime = (sec: number) =>
    `${Math.floor(sec / 60)
      .toString()
      .padStart(2, "0")}:${(sec % 60).toString().padStart(2, "0")}`;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-teal-600 dark:text-teal-400">
              Practise Pillar · Competitive Learning
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tracking-tight mt-1">
              Challenge Arena
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Server-scored official competitions and private practice sprints with XP, streaks, and verified rankings.
            </p>
          </div>
          {firebaseUser && (
            <button
              onClick={togglePrivacy}
              className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 shrink-0"
            >
              {profile?.showOnLeaderboard === false ? (
                <>
                  <EyeOff className="w-3.5 h-3.5" /> Leaderboard: Hidden
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5" /> Leaderboard: Visible
                </>
              )}
            </button>
          )}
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

        {!firebaseUser && (
          <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs flex flex-wrap items-center justify-between gap-3">
            <span>Sign in to join official competitions, save your battle history, and earn verified XP & rankings.</span>
            {onOpenAuth && (
              <button
                type="button"
                onClick={onOpenAuth}
                className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-semibold shrink-0"
              >
                Sign In
              </button>
            )}
          </div>
        )}

        {/* ACTIVE SESSION VIEW */}
        {activeSession ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-teal-600 dark:text-teal-400">
                  {activeSession.isPractice
                    ? "Practice Sprint · Unranked (Private)"
                    : `Official ${activeSession.challenge.cadence} Challenge`}
                </p>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  {activeSession.challenge.title}
                </h2>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-mono text-sm font-bold text-slate-900 dark:text-white tabular-nums flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-teal-600" />
                  {fmtTime(timeLeft)}
                </span>
                <button
                  onClick={() => {
                    setActiveSession(null);
                    setResult(null);
                  }}
                  className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white"
                >
                  Exit
                </button>
              </div>
            </div>

            {result ? (
              <div className="py-8 text-center space-y-4">
                <Trophy className="w-10 h-10 text-amber-500 mx-auto" />
                <div className="text-3xl font-bold text-slate-900 dark:text-white tabular-nums">
                  {result.score} / {result.total} ({result.percentage}%)
                </div>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 text-teal-700 dark:text-teal-300 text-xs font-semibold">
                  <Zap className="w-3.5 h-3.5" /> +{result.xpEarned} XP Earned
                </div>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  {result.isPractice
                    ? "Saved privately in My Battles. Practice sprints do not alter official leaderboards."
                    : "Verified server-side with signed receipt and posted to the official leaderboard."}
                </p>
                {result.receipt && !result.isPractice && (
                  <p className="text-[10px] font-mono text-slate-400">
                    Verification Receipt: {result.receipt}
                  </p>
                )}
                <button
                  onClick={() => {
                    setActiveSession(null);
                    setResult(null);
                  }}
                  className="px-5 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold"
                >
                  Back to Arena
                </button>
              </div>
            ) : (
              <div className="space-y-6">
                {challengeQs.map((q, idx) => (
                  <div
                    key={q.id}
                    className="space-y-2.5 pb-4 border-b border-slate-100 dark:border-slate-800 last:border-b-0"
                  >
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                      {idx + 1}. {q.question}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {(
                        [
                          ["A", q.option_a],
                          ["B", q.option_b],
                          ["C", q.option_c],
                          ["D", q.option_d],
                        ] as const
                      )
                        .filter(([, txt]) => Boolean(txt))
                        .map(([letter, txt]) => (
                          <button
                            key={letter}
                            disabled={timeLeft <= 0 || submitting}
                            onClick={() =>
                              setSelectedAnswers((prev) => ({ ...prev, [q.id]: letter }))
                            }
                            className={`text-left px-3.5 py-2.5 rounded-lg border text-xs transition-colors flex gap-2 disabled:opacity-60 ${
                              selectedAnswers[q.id] === letter
                                ? "border-teal-600 bg-teal-50 dark:bg-teal-950/40 text-teal-900 dark:text-teal-200 font-semibold"
                                : "border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                            }`}
                          >
                            <span className="font-mono font-bold">{letter}.</span>
                            <span>{txt}</span>
                          </button>
                        ))}
                    </div>
                  </div>
                ))}

                <button
                  onClick={handleSubmitChallenge}
                  disabled={submitting}
                  className="px-6 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold flex items-center gap-2 disabled:opacity-60"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Submit Challenge Answers</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Navigation Tabs */}
            <div className="flex flex-wrap gap-2 text-xs border-b border-slate-200 dark:border-slate-800 pb-3">
              {[
                { id: "home" as const, label: "Arena Home", icon: Zap },
                { id: "official" as const, label: `Official (${challenges.length})`, icon: Award },
                { id: "practice" as const, label: "Practice Arena", icon: Swords },
                { id: "leaderboards" as const, label: "Leaderboards", icon: Trophy },
                { id: "battles" as const, label: `My Battles (${totalBattles})`, icon: Clock },
                { id: "achievements" as const, label: "Achievements", icon: Star },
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

            {/* TAB: ARENA HOME */}
            {tab === "home" && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                    <p className="text-[11px] font-medium text-slate-500 uppercase">Total XP</p>
                    <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">{totalXp}</p>
                    <p className="text-[11px] text-teal-600 dark:text-teal-400 mt-1">Level {level} · {xpIntoLevel}/250 XP</p>
                  </div>
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                    <p className="text-[11px] font-medium text-slate-500 uppercase">Active Streak</p>
                    <p className="text-2xl font-bold text-amber-600 dark:text-amber-400 mt-1 tabular-nums flex items-center gap-1.5">
                      <Flame className="w-5 h-5" /> {myStreak}d
                    </p>
                    <p className="text-[11px] text-slate-500 mt-1">Keep practicing daily</p>
                  </div>
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                    <p className="text-[11px] font-medium text-slate-500 uppercase">Global Rank</p>
                    <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
                      {myGlobalRank ? `#${myGlobalRank}` : "—"}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-1">{myOfficial.length} official run(s)</p>
                  </div>
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                    <p className="text-[11px] font-medium text-slate-500 uppercase">Best Accuracy</p>
                    <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
                      {myBestPct}%
                    </p>
                    <p className="text-[11px] text-slate-500 mt-1">{totalBattles} total battle(s)</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3">
                    <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <Swords className="w-4 h-4 text-teal-600" /> Quick Practice Sprint
                    </h2>
                    <p className="text-xs text-slate-500">
                      Jump into an instant 5-question server-scored sprint saved privately in My Battles (never alters official rankings).
                    </p>
                    <button
                      onClick={() => startPracticeSprint("quick")}
                      className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Play className="w-3.5 h-3.5" /> Start Quick Sprint
                    </button>
                  </div>

                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3">
                    <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <Trophy className="w-4 h-4 text-amber-500" /> Official Competitions
                    </h2>
                    <p className="text-xs text-slate-500">
                      {challenges.length > 0
                        ? `${challenges.length} live official event(s) open for verified leaderboard entry.`
                        : "No official competitions published right now. Admins can launch Daily, Weekly, Subject, or Tournament events."}
                    </p>
                    <button
                      onClick={() => setTab("official")}
                      className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      Browse Official Events
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* TAB: OFFICIAL CHALLENGES */}
            {tab === "official" && (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-2 text-xs">
                  {(["all", "daily", "weekly", "subject", "tournament"] as const).map((cad) => (
                    <button
                      key={cad}
                      onClick={() => setCadenceFilter(cad)}
                      className={`px-3 py-1.5 rounded-lg font-medium capitalize ${
                        cadenceFilter === cad
                          ? "bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900"
                          : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      {cad}
                    </button>
                  ))}
                </div>

                {loading ? (
                  <div className="p-8 text-xs text-slate-500 flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" /> Loading official challenges...
                  </div>
                ) : filteredChallenges.length === 0 ? (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-3">
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      No Official Challenges Active
                    </p>
                    <p className="text-xs text-slate-500 max-w-md mx-auto">
                      Administrators can publish official Daily, Weekly, Subject, or Tournament competitions from the Admin Portal. You can practice right now in the unranked Practice Arena.
                    </p>
                    <button
                      onClick={() => setTab("practice")}
                      className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold"
                    >
                      Open Practice Arena
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {filteredChallenges.map((c) => (
                      <div
                        key={c.id}
                        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-semibold uppercase tracking-wider text-teal-600 dark:text-teal-400">
                              {c.cadence} • {c.subject}
                            </span>
                            <span className="text-amber-600 dark:text-amber-400 font-semibold">
                              +{c.xpReward || 50} XP
                            </span>
                          </div>
                          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                            {c.title}
                          </h3>
                          {c.description && (
                            <p className="text-xs text-slate-500 line-clamp-2">{c.description}</p>
                          )}
                          <p className="text-[11px] text-slate-400 tabular-nums">
                            {c.questionCount || 5} questions · {Math.round((c.durationSeconds || 180) / 60)} min
                            {c.difficulty ? ` · ${c.difficulty}` : ""}
                          </p>
                        </div>
                        <button
                          onClick={() => startOfficialChallenge(c)}
                          className="w-full py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                        >
                          <Play className="w-3.5 h-3.5" /> Enter Official Challenge
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB: PRACTICE ARENA */}
            {tab === "practice" && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-1.5">
                    <Zap className="w-5 h-5 text-teal-600" />
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">Quick Sprint (5Q)</h3>
                    <p className="text-xs text-slate-500">
                      Fast 3-minute mixed warm-up. Private & unranked.
                    </p>
                  </div>
                  <button
                    onClick={() => startPracticeSprint("quick")}
                    className="w-full py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold"
                  >
                    Start Quick Sprint
                  </button>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <Target className="w-5 h-5 text-indigo-600" />
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">Subject Sprint (5Q)</h3>
                    <p className="text-xs text-slate-500">
                      Strictly isolated to one selected course bank.
                    </p>
                    <select
                      value={practiceCourseCode}
                      onChange={(e) => setPracticeCourseCode(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                    >
                      <option value="">Select a course...</option>
                      {activeCourses.map((c) => (
                        <option key={c.id} value={c.code}>
                          {c.code} — {c.title}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    disabled={!practiceCourseCode}
                    onClick={() => startPracticeSprint("subject", practiceCourseCode)}
                    className="w-full py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold"
                  >
                    Start Course Sprint
                  </button>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-1.5">
                    <Swords className="w-5 h-5 text-amber-500" />
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">Mixed Arena (10Q)</h3>
                    <p className="text-xs text-slate-500">
                      Broad 10-question endurance drill across all topics.
                    </p>
                  </div>
                  <button
                    onClick={() => startPracticeSprint("mixed")}
                    className="w-full py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold"
                  >
                    Start Mixed Sprint
                  </button>
                </div>
              </div>
            )}

            {/* TAB: LEADERBOARDS */}
            {tab === "leaderboards" && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    {(["global", "daily", "weekly", "monthly", "subject"] as const).map((f) => (
                      <button
                        key={f}
                        onClick={() => setLbFilter(f)}
                        className={`px-3 py-1.5 rounded-lg font-medium capitalize ${
                          lbFilter === f
                            ? "bg-teal-600 text-white"
                            : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                  {lbFilter === "subject" && (
                    <select
                      value={lbSubject}
                      onChange={(e) => setLbSubject(e.target.value)}
                      className="px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                    >
                      <option value="ALL">All Subjects</option>
                      {leaderboardSubjects.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {filteredLeaderboard.length === 0 ? (
                  <p className="text-xs text-slate-500 py-8 text-center">
                    No official verified submissions match this filter yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredLeaderboard.slice(0, 30).map((entry, i) => {
                      const pct = entry.percentage ?? Math.round((entry.score / (entry.total || 1)) * 100);
                      return (
                        <div key={entry.id} className="py-3 flex items-center justify-between text-xs gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="w-6 text-slate-400 font-mono font-bold tabular-nums">
                              #{i + 1}
                            </span>
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 dark:text-white truncate">
                                {entry.displayName}
                              </p>
                              <p className="text-[10px] text-slate-400 truncate">
                                {entry.challengeTitle || entry.subject || "Official Challenge"}
                              </p>
                            </div>
                          </div>
                          <div className="text-right shrink-0 tabular-nums">
                            <p className="font-mono font-bold text-teal-600 dark:text-teal-400">
                              {entry.score}/{entry.total} ({pct}%)
                            </p>
                            {entry.timeTakenSeconds !== undefined && (
                              <p className="text-[10px] text-slate-400">{entry.timeTakenSeconds}s</p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* TAB: MY BATTLES */}
            {tab === "battles" && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Official Submissions ({myOfficial.length})
                  </h3>
                  {myOfficial.length === 0 ? (
                    <p className="text-xs text-slate-500">No official submissions recorded yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {myOfficial.map((s) => (
                        <div key={s.id} className="py-2.5 flex items-center justify-between gap-2">
                          <div>
                            <p className="font-semibold text-slate-900 dark:text-white">
                              {s.challengeTitle || s.subject || "Official Challenge"}
                            </p>
                            <p className="text-[10px] text-slate-400">
                              {(s.createdAt || "").slice(0, 10)} · +{s.xpEarned ?? 50} XP
                            </p>
                          </div>
                          <span className="font-mono font-bold text-teal-600 dark:text-teal-400">
                            {s.score}/{s.total}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Practice Sprints — Unranked ({practiceHistory.length})
                  </h3>
                  {practiceHistory.length === 0 ? (
                    <p className="text-xs text-slate-500">No practice sprints completed yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {practiceHistory.map((p) => (
                        <div key={p.id} className="py-2.5 flex items-center justify-between gap-2">
                          <div>
                            <p className="font-semibold text-slate-900 dark:text-white">
                              {p.courseCode ? `${p.courseCode} Sprint` : p.subject}
                            </p>
                            <p className="text-[10px] text-slate-400">
                              {(p.createdAt || "").slice(0, 10)} · {p.mode} · +{p.xpEarned} XP
                            </p>
                          </div>
                          <span className="font-mono font-bold text-slate-700 dark:text-slate-200">
                            {p.score}/{p.total} ({p.percentage}%)
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB: ACHIEVEMENTS */}
            {tab === "achievements" && (
              <div className="space-y-4">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1 flex-1">
                    <p className="text-xs font-semibold text-teal-600 dark:text-teal-400 uppercase">
                      Level {level} Scholar
                    </p>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      {totalXp} Total XP ({250 - xpIntoLevel} XP to Level {level + 1})
                    </p>
                    <div className="w-full max-w-md h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden mt-2">
                      <div
                        className="h-full bg-teal-600 transition-all"
                        style={{ width: `${Math.min(100, (xpIntoLevel / 250) * 100)}%` }}
                      />
                    </div>
                  </div>
                  {myBestPct >= 80 && (
                    <button
                      onClick={() => window.print()}
                      className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold flex items-center gap-1.5 shrink-0 no-print"
                    >
                      <Printer className="w-3.5 h-3.5" /> Print Certificate
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {badges.map((b) => {
                    const Icon = b.icon;
                    return (
                      <div
                        key={b.id}
                        className={`rounded-xl border p-4 space-y-1.5 text-xs ${
                          b.unlocked
                            ? "bg-white dark:bg-slate-900 border-teal-300 dark:border-teal-800"
                            : "bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800 opacity-60"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <Icon className={`w-5 h-5 ${b.unlocked ? "text-teal-600" : "text-slate-400"}`} />
                          <span className="text-[10px] font-bold uppercase text-slate-500">
                            {b.unlocked ? "Unlocked" : "Locked"}
                          </span>
                        </div>
                        <p className="font-bold text-slate-900 dark:text-white">{b.title}</p>
                        <p className="text-slate-500">{b.desc}</p>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
