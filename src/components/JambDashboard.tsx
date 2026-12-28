import React, { useState, useEffect } from "react";
import { Announcement, UserProfile, QuizAttempt, JambConfig } from "../types";
import { DEFAULT_JAMB_CONFIG } from "../data/mockData";
import {
  BookOpen,
  Award,
  TrendingUp,
  ArrowRight,
  Flame,
  Calendar,
  Megaphone,
  BarChart3,
  ListOrdered,
  ClipboardCheck,
  GraduationCap,
  Trophy,
  Layers,
  Brain,
  Users,
} from "lucide-react";

interface JambDashboardProps {
  user: UserProfile;
  recentAttempts: QuizAttempt[];
  onStartCbt: (subject?: string) => void;
  onPracticeTopic: (subject: string, topic: string) => void;
  onOpenAiAssistant: () => void;
  onNavigate?: (tab: string) => void;
  onOpenAuth?: () => void;
  announcements?: Announcement[];
  joinedCommunitiesCount?: number;
  isSignedIn?: boolean;
  jambConfig?: JambConfig;
}

export const JambDashboard: React.FC<JambDashboardProps> = ({
  user,
  recentAttempts,
  onStartCbt,
  onOpenAiAssistant,
  onNavigate,
  joinedCommunitiesCount = 0,
  isSignedIn = false,
  jambConfig = DEFAULT_JAMB_CONFIG,
}) => {
  const [timeLeft, setTimeLeft] = useState<{ days: number; hours: number; minutes: number; seconds: number }>({
    days: 0,
    hours: 0,
    minutes: 0,
    seconds: 0,
  });

  useEffect(() => {
    const calculateCountdown = () => {
      const examDate = new Date(jambConfig.examDateIso).getTime();
      const now = new Date().getTime();
      const difference = examDate - now;

      if (difference > 0) {
        setTimeLeft({
          days: Math.floor(difference / (1000 * 60 * 60 * 24)),
          hours: Math.floor((difference % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60)),
          minutes: Math.floor((difference % (1000 * 60 * 60)) / (1000 * 60)),
          seconds: Math.floor((difference % (1000 * 60)) / 1000),
        });
      } else {
        setTimeLeft({ days: 0, hours: 0, minutes: 0, seconds: 0 });
      }
    };

    calculateCountdown();
    const timer = setInterval(calculateCountdown, 1000);
    return () => clearInterval(timer);
  }, [jambConfig.examDateIso]);

  const go = (tab: string) => {
    if (onNavigate) onNavigate(tab);
    else if (tab === "ai-tutor") onOpenAiAssistant();
    else if (tab === "quiz-engine") onStartCbt();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const configuredSubjects =
    user.utmeSubjects && user.utmeSubjects.length > 0
      ? user.utmeSubjects
      : ["Use of English", "Biology", "Chemistry", "Physics"];

  const subjectProgress = configuredSubjects.map((name) => {
    const matched = recentAttempts.filter(
      (a) =>
        a.subject.toLowerCase().includes(name.toLowerCase()) ||
        (name === "Use of English" && a.subject.toLowerCase().includes("english"))
    );
    const questions = matched.reduce((acc, a) => acc + (a.totalQuestions || 0), 0);
    const correct = matched.reduce((acc, a) => acc + (a.correctCount || 0), 0);
    const current = questions > 0 ? Math.round((correct / questions) * 100) : 0;
    return { name, current, questions };
  });

  const formattedExamDate = (() => {
    const parsed = new Date(jambConfig.examDateIso);
    if (Number.isNaN(parsed.getTime())) return String(jambConfig.examYear);
    return parsed.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
  })();

  const totalAttempts = recentAttempts.length;
  const totalQuestionsAnswered = recentAttempts.reduce((acc, a) => acc + (a.totalQuestions || 0), 0);
  const avgAccuracy =
    totalAttempts > 0
      ? Math.round(recentAttempts.reduce((acc, a) => acc + (a.scorePercentage || 0), 0) / totalAttempts)
      : 0;

  // STRICT 9-FEATURE ORDER
  const coreDashboardFeatures = [
    { id: "quiz-engine", label: "1. CBT Examination Centre", desc: "UTME timed mocks, Use of English & PDF reports", icon: ClipboardCheck, tone: "bg-teal-600 text-white" },
    { id: "past-questions", label: "2. Past Questions", desc: "JAMB/UTME past questions by subject, topic & year", icon: BookOpen, tone: "text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/60" },
    { id: "course-library", label: "3. Course Question Banks", desc: "Organised subject & course-code question banks", icon: GraduationCap, tone: "text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/60" },
    { id: "challenges", label: "4. Challenge Arena", desc: "Timed UTME sprints & peer leaderboards", icon: Trophy, tone: "text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60" },
    { id: "flashcards", label: "5. Smart Flashcards", desc: "Spaced repetition recall decks", icon: Layers, tone: "text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60" },
    { id: "analytics", label: "6. Performance Analytics", desc: "Scores, weak topics & exam readiness", icon: TrendingUp, tone: "text-violet-600 dark:text-violet-400 bg-violet-50 dark:bg-violet-950/60" },
    { id: "study-planner", label: "7. Study Planner", desc: "Revision timetables, daily goals & streaks", icon: Calendar, tone: "text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60" },
    { id: "ai-tutor", label: "8. AI Tutor", desc: "Step-by-step explanations & voice mode", icon: Brain, tone: "text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/60" },
    { id: "community", label: "9. Community", desc: isSignedIn ? `${joinedCommunitiesCount} joined · Discussions & study groups` : "Discussions, study groups & peer tutoring", icon: Users, tone: "text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/60" },
  ];

  return (
    <div className="bg-slate-50 dark:bg-slate-950 py-5 sm:py-8 px-4 sm:px-6 lg:px-8 space-y-6 text-slate-900 dark:text-slate-100">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* TOP HEADER & EXAM COUNTDOWN */}
        <section className="bg-slate-900 text-white rounded-2xl p-5 sm:p-6 border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="space-y-2">
            <p className="text-xs font-bold text-teal-400 uppercase tracking-wider">
              JAMB / UTME {jambConfig.examYear} Preparation · Target {user.targetJambScore || jambConfig.targetScoreDefault}/400
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              Welcome, {user.fullName}
            </h1>
            {(user.preferredCourse || user.preferredInstitution) && (
              <p className="text-xs sm:text-sm text-slate-300">
                {user.preferredCourse ? `Course: ${user.preferredCourse}` : ""}
                {user.preferredCourse && user.preferredInstitution ? " · " : ""}
                {user.preferredInstitution || ""}
              </p>
            )}
            <div className="pt-1 flex flex-wrap gap-2.5">
              <button
                onClick={() => onStartCbt()}
                className="min-h-[42px] px-4 py-2 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5"
              >
                <ClipboardCheck className="w-4 h-4" />
                <span>Start CBT Examination</span>
              </button>
              <button
                onClick={() => go("past-questions")}
                className="min-h-[42px] px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5"
              >
                <BookOpen className="w-4 h-4 text-sky-400" />
                <span>Past Questions</span>
              </button>
            </div>
          </div>

          <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-4 shrink-0 flex flex-col items-center justify-center text-center space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-teal-400 uppercase tracking-wider">
              <Calendar className="w-4 h-4" />
              <span>Countdown to UTME</span>
            </div>
            <div className="grid grid-cols-4 gap-2 text-center tabular-nums">
              <div className="bg-slate-900 px-2.5 py-1.5 rounded-lg border border-slate-800">
                <span className="text-lg font-bold text-teal-300">{timeLeft.days}</span>
                <span className="block text-[9px] uppercase text-slate-400">Days</span>
              </div>
              <div className="bg-slate-900 px-2.5 py-1.5 rounded-lg border border-slate-800">
                <span className="text-lg font-bold text-teal-300">{timeLeft.hours}</span>
                <span className="block text-[9px] uppercase text-slate-400">Hrs</span>
              </div>
              <div className="bg-slate-900 px-2.5 py-1.5 rounded-lg border border-slate-800">
                <span className="text-lg font-bold text-teal-300">{timeLeft.minutes}</span>
                <span className="block text-[9px] uppercase text-slate-400">Mins</span>
              </div>
              <div className="bg-slate-900 px-2.5 py-1.5 rounded-lg border border-slate-800">
                <span className="text-lg font-bold text-teal-300">{timeLeft.seconds}</span>
                <span className="block text-[9px] uppercase text-slate-400">Secs</span>
              </div>
            </div>
            <div className="text-[11px] text-slate-400">Exam Date: {formattedExamDate}</div>
          </div>
        </section>

        {/* ANNOUNCEMENTS */}
        {jambConfig.announcements && jambConfig.announcements.length > 0 && (
          <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-xl p-3.5 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
            <Megaphone className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="flex-1 space-y-1">
              <span className="font-bold">UTME Updates:</span>
              <ul className="list-disc list-inside text-[11px] space-y-0.5">
                {jambConfig.announcements.map((ann, idx) => (
                  <li key={idx}>{ann}</li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {/* STRICT 9-FEATURE STUDENT DASHBOARD ORDER */}
        <section className="space-y-3" aria-label="JAMB Dashboard Features">
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
            Examination &amp; Academic Workspace
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {coreDashboardFeatures.map((act) => {
              const Icon = act.icon;
              return (
                <button
                  key={act.label}
                  onClick={() => go(act.id)}
                  className={`bg-white dark:bg-slate-900 border rounded-2xl p-4 text-left transition-all hover:shadow-xs flex items-start gap-3.5 group min-h-[82px] ${
                    act.id === "quiz-engine"
                      ? "sm:col-span-2 lg:col-span-3 border-2 border-teal-500/80"
                      : act.id === "past-questions"
                      ? "border-sky-300 dark:border-sky-800"
                      : "border-slate-200 dark:border-slate-800 hover:border-teal-400"
                  }`}
                >
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${act.tone}`}>
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white group-hover:text-teal-600 dark:group-hover:text-teal-400 truncate">
                        {act.label}
                      </p>
                      <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </div>
                    <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                      {act.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* REAL STATS CARDS GRID */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
            <p className="text-xs font-medium text-slate-500">CBT Accuracy</p>
            <p className="text-2xl font-bold text-teal-600 dark:text-teal-400 tabular-nums">
              {totalAttempts > 0 ? `${avgAccuracy}%` : "—"}
            </p>
            <p className="text-[11px] text-slate-400">{totalAttempts} completed mock(s)</p>
          </div>

          <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
            <p className="text-xs font-medium text-slate-500">Target Score</p>
            <p className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {user.targetJambScore || jambConfig.targetScoreDefault} <span className="text-xs text-slate-400 font-normal">/ 400</span>
            </p>
            <p className="text-[11px] text-slate-400">Configured UTME goal</p>
          </div>

          <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
            <p className="text-xs font-medium text-slate-500">Questions Practised</p>
            <p className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {totalQuestionsAnswered}
            </p>
            <p className="text-[11px] text-slate-400">Across recorded attempts</p>
          </div>

          <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
            <p className="text-xs font-medium text-slate-500">Study Streak</p>
            <p className="text-2xl font-bold text-amber-500 tabular-nums flex items-center gap-1.5">
              <span>{user.learningStreakDays || 0}d</span>
              <Flame className="w-4 h-4" />
            </p>
            <p className="text-[11px] text-slate-400">Daily study days</p>
          </div>
        </section>

        {/* UTME SUBJECT MASTERY */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div>
              <h3 className="font-bold text-slate-900 dark:text-slate-100 text-sm sm:text-base flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                UTME Subject Progress
              </h3>
              <p className="text-slate-500 text-xs">Based on your recorded CBT sessions</p>
            </div>
            <button
              onClick={() => onStartCbt()}
              className="min-h-[38px] px-3.5 py-1.5 bg-teal-600 hover:bg-teal-500 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5"
            >
              <Award className="w-3.5 h-3.5" />
              <span>Start CBT</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {subjectProgress.map((sub) => (
              <div key={sub.name} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="text-slate-800 dark:text-slate-200">{sub.name}</span>
                  <span className="text-slate-500 tabular-nums">
                    {sub.questions > 0 ? `${sub.current}% (${sub.questions} Qs)` : "No attempts yet"}
                  </span>
                </div>
                <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-teal-600 rounded-full transition-all duration-300"
                    style={{ width: `${sub.current}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* RECENT CBT ATTEMPTS TABLE */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <h3 className="font-bold text-slate-800 dark:text-slate-100 text-sm flex items-center gap-2">
              <ListOrdered className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              Examination History
            </h3>
            <button
              onClick={() => onStartCbt()}
              className="text-xs font-bold text-teal-600 dark:text-teal-400 hover:underline flex items-center gap-1"
            >
              <span>New CBT Test</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {recentAttempts.length === 0 ? (
            <p className="text-xs text-slate-500 py-5 text-center">
              You have not completed any CBT examinations yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-600 dark:text-slate-300">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 font-semibold uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="p-3 rounded-l-lg">Date</th>
                    <th className="p-3">Subject</th>
                    <th className="p-3">Score</th>
                    <th className="p-3 rounded-r-lg text-right">Accuracy</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {recentAttempts.slice(0, 8).map((attempt) => (
                    <tr key={attempt.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="p-3 whitespace-nowrap">{attempt.date}</td>
                      <td className="p-3 font-semibold text-teal-600 dark:text-teal-400">{attempt.subject}</td>
                      <td className="p-3 font-mono font-bold tabular-nums">
                        {attempt.correctCount} / {attempt.totalQuestions}
                      </td>
                      <td className="p-3 text-right font-bold tabular-nums">{attempt.scorePercentage}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
