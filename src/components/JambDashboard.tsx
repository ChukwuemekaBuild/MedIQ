import React, { useState, useEffect } from "react";
import { UserProfile, QuizAttempt, JambConfig } from "../types";
import { DEFAULT_JAMB_CONFIG } from "../data/mockData";
import {
  BookOpen,
  Award,
  Clock,
  TrendingUp,
  RotateCcw,
  Sparkles,
  ArrowRight,
  Flame,
  CheckCircle2,
  Calendar,
  Zap,
  Target,
  Megaphone,
  BarChart3,
  ListOrdered,
} from "lucide-react";

interface JambDashboardProps {
  user: UserProfile;
  recentAttempts: QuizAttempt[];
  onStartCbt: (subject?: string) => void;
  onPracticeTopic: (subject: string, topic: string) => void;
  onOpenAiAssistant: () => void;
  jambConfig?: JambConfig;
}

export const JambDashboard: React.FC<JambDashboardProps> = ({
  user,
  recentAttempts,
  onStartCbt,
  onPracticeTopic,
  onOpenAiAssistant,
  jambConfig = DEFAULT_JAMB_CONFIG,
}) => {
  // Calculate exam countdown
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
        const days = Math.floor(difference / (1000 * 60 * 60 * 24));
        const hours = Math.floor((difference % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
        const minutes = Math.floor((difference % (1000 * 60 * 60)) / (1000 * 60));
        const seconds = Math.floor((difference % (1000 * 60)) / 1000);
        setTimeLeft({ days, hours, minutes, seconds });
      } else {
        setTimeLeft({ days: 0, hours: 0, minutes: 0, seconds: 0 });
      }
    };

    calculateCountdown();
    const timer = setInterval(calculateCountdown, 1000);
    return () => clearInterval(timer);
  }, [jambConfig.examDateIso]);

  // Derive Subject Progress Metrics from real quiz attempts
  const subjectSpecs = [
    { name: "Use of English", target: 80, color: "bg-teal-500" },
    { name: "Biology", target: 85, color: "bg-emerald-500" },
    { name: "Chemistry", target: 80, color: "bg-amber-500" },
    { name: "Physics", target: 75, color: "bg-rose-500" },
  ];

  const subjectProgress = subjectSpecs.map((spec) => {
    const matched = recentAttempts.filter((a) =>
      a.subject.toLowerCase().includes(spec.name.toLowerCase()) ||
      (spec.name === "Use of English" && a.subject.toLowerCase().includes("english"))
    );
    const questions = matched.reduce((acc, a) => acc + (a.totalQuestions || 0), 0);
    const correct = matched.reduce((acc, a) => acc + (a.correctCount || 0), 0);
    const current = questions > 0 ? Math.round((correct / questions) * 100) : 0;
    return { ...spec, current, questions };
  });

  const formattedExamDate = (() => {
    const parsed = new Date(jambConfig.examDateIso);
    if (Number.isNaN(parsed.getTime())) return String(jambConfig.examYear);
    return parsed.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
  })();

  const estimatedTotalScore = Math.round(
    (subjectProgress.reduce((acc, s) => acc + s.current, 0) / (subjectProgress.length * 100)) * 400
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 py-8 px-4 sm:px-6 lg:px-8 space-y-6 text-slate-900 dark:text-slate-100">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* TOP HEADER & EXAM COUNTDOWN */}
        <section className="bg-gradient-to-r from-slate-900 via-teal-950 to-slate-900 text-white rounded-2xl p-6 shadow-xl border border-teal-800/40 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-teal-500/20 text-teal-300 border border-teal-500/30 text-xs font-bold uppercase tracking-wider">
                JAMB UTME {jambConfig.examYear} Portal
              </span>
              <span className="text-xs text-slate-300">• Target: {user.targetJambScore || 320} / 400</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
              Welcome back, {user.fullName} 👋
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 max-w-xl">
              Targeting <strong className="text-teal-300">{user.preferredCourse || "Medicine & Surgery"}</strong> at <strong className="text-teal-300">{user.preferredInstitution || "University of Lagos (UNILAG)"}</strong>.
            </p>
          </div>

          {/* COUNTDOWN WIDGET */}
          <div className="bg-slate-950/80 border border-teal-500/30 rounded-xl p-4 shrink-0 flex flex-col items-center justify-center text-center space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-teal-400 uppercase tracking-wider">
              <Calendar className="w-4 h-4" />
              <span>Countdown to UTME</span>
            </div>
            <div className="grid grid-cols-4 gap-2 text-center">
              <div className="bg-slate-900 px-3 py-1.5 rounded-lg border border-slate-800">
                <span className="text-xl font-extrabold text-teal-300">{timeLeft.days}</span>
                <span className="block text-[9px] uppercase text-slate-400">Days</span>
              </div>
              <div className="bg-slate-900 px-3 py-1.5 rounded-lg border border-slate-800">
                <span className="text-xl font-extrabold text-teal-300">{timeLeft.hours}</span>
                <span className="block text-[9px] uppercase text-slate-400">Hrs</span>
              </div>
              <div className="bg-slate-900 px-3 py-1.5 rounded-lg border border-slate-800">
                <span className="text-xl font-extrabold text-teal-300">{timeLeft.minutes}</span>
                <span className="block text-[9px] uppercase text-slate-400">Mins</span>
              </div>
              <div className="bg-slate-900 px-3 py-1.5 rounded-lg border border-slate-800">
                <span className="text-xl font-extrabold text-teal-300">{timeLeft.seconds}</span>
                <span className="block text-[9px] uppercase text-slate-400">Secs</span>
              </div>
            </div>
            <div className="text-[10px] text-slate-400">Exam Starts: {formattedExamDate}</div>
          </div>
        </section>

        {/* ANNOUNCEMENTS BANNER */}
        {jambConfig.announcements && jambConfig.announcements.length > 0 && (
          <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-xl p-3.5 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
            <Megaphone className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="flex-1 space-y-1">
              <span className="font-bold text-amber-900 dark:text-amber-300">JAMB Official Updates:</span>
              <ul className="list-disc list-inside text-[11px] space-y-0.5 text-amber-800 dark:text-amber-300/90">
                {jambConfig.announcements.map((ann, idx) => (
                  <li key={idx}>{ann}</li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {/* STATS CARDS GRID */}
        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-1">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Estimated Score</p>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-black text-teal-600 dark:text-teal-400">{estimatedTotalScore}</span>
              <span className="text-[11px] text-slate-400">/ 400</span>
            </div>
            <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">On Track for Admission</p>
          </div>

          <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-1">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Target Score</p>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-black text-slate-900 dark:text-white">{user.targetJambScore || 320}</span>
              <span className="text-[11px] text-slate-400">/ 400</span>
            </div>
            <p className="text-[10px] text-teal-600 dark:text-teal-400 font-medium">Top 5% Band</p>
          </div>

          <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-1">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">CBT Accuracy</p>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-black text-slate-900 dark:text-white">{user.averageScorePercentage}%</span>
            </div>
            <p className="text-[10px] text-slate-500">Practice average</p>
          </div>

          <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-1">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">UTME Questions</p>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-black text-slate-900 dark:text-white">{user.questionsAnswered}</span>
            </div>
            <p className="text-[10px] text-slate-500">Solved total</p>
          </div>

          <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-1">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Mock Exams</p>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-black text-slate-900 dark:text-white">{user.quizAttemptsCount}</span>
            </div>
            <p className="text-[10px] text-slate-500">Completed</p>
          </div>

          <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-1">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Study Streak</p>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-black text-orange-500">{user.learningStreakDays}d</span>
              <Flame className="w-4 h-4 text-orange-500 fill-orange-500 inline" />
            </div>
            <p className="text-[10px] text-orange-600 dark:text-orange-400 font-semibold">Active Streak</p>
          </div>
        </section>

        {/* UTME SUBJECT MASTERY & QUICK LAUNCHERS */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left 2 Cols: UTME Subjects Progress */}
          <div className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="font-bold text-slate-900 dark:text-slate-100 text-base flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                  UTME Subject Mastery Progress
                </h3>
                <p className="text-slate-500 text-xs">Based on CBT practice accuracy and mock performance</p>
              </div>
              <button
                onClick={() => onStartCbt()}
                className="px-3 py-1.5 bg-teal-600 hover:bg-teal-500 text-white rounded-lg text-xs font-semibold shadow-xs flex items-center gap-1.5"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Start Full CBT</span>
              </button>
            </div>

            <div className="space-y-4">
              {subjectProgress.map((sub, idx) => (
                <div key={idx} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-slate-800 dark:text-slate-200">{sub.name}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-slate-400 text-[11px]">{sub.questions} Qs solved</span>
                      <span className="font-bold text-teal-600 dark:text-teal-400">{sub.current}%</span>
                    </div>
                  </div>
                  <div className="h-2.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full ${sub.color} rounded-full transition-all duration-500`}
                      style={{ width: `${sub.current}%` }}
                    ></div>
                  </div>
                </div>
              ))}
            </div>

            <div className="pt-2 flex flex-wrap gap-2">
              <button
                onClick={() => onStartCbt("Use of English")}
                className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 text-xs font-semibold"
              >
                Practice English
              </button>
              <button
                onClick={() => onStartCbt("Biology")}
                className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 text-xs font-semibold"
              >
                Practice Biology
              </button>
              <button
                onClick={() => onStartCbt("Chemistry")}
                className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 text-xs font-semibold"
              >
                Practice Chemistry
              </button>
              <button
                onClick={() => onStartCbt("Physics")}
                className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 text-xs font-semibold"
              >
                Practice Physics
              </button>
            </div>
          </div>

          {/* Right Col: AI Study Planner & High-Yield Weak Topics */}
          <div className="space-y-6">
            <div className="bg-gradient-to-br from-indigo-900 to-slate-900 text-white rounded-2xl p-5 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-teal-400">
                  AI Revision Assistant
                </span>
                <Sparkles className="w-4 h-4 text-teal-400" />
              </div>
              <h4 className="font-bold text-sm">Personalized UTME Study Plan</h4>
              <p className="text-xs text-indigo-200 leading-relaxed">
                Focus on high-yield <strong className="text-white">Organic Chemistry Mechanisms</strong> and <strong className="text-white">Physics Motion Equations</strong> this week to reach 320+.
              </p>
              <button
                onClick={onOpenAiAssistant}
                className="w-full py-2 bg-teal-500 hover:bg-teal-400 text-slate-950 font-bold text-xs rounded-xl transition-all shadow-sm flex items-center justify-center gap-1.5"
              >
                <span>Generate Custom Study Schedule</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Target Institution Card */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 shadow-xs">
              <h4 className="font-bold text-xs uppercase tracking-wider text-slate-400">UTME Target Details</h4>
              <div className="space-y-2 text-xs">
                <div className="flex justify-between border-b border-slate-100 dark:border-slate-800 pb-1.5">
                  <span className="text-slate-500">Choice Institution:</span>
                  <span className="font-bold text-slate-800 dark:text-slate-200">{user.preferredInstitution || "UNILAG"}</span>
                </div>
                <div className="flex justify-between border-b border-slate-100 dark:border-slate-800 pb-1.5">
                  <span className="text-slate-500">Choice Course:</span>
                  <span className="font-bold text-teal-600 dark:text-teal-400">{user.preferredCourse || "Medicine & Surgery"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Cut-Off Estimate:</span>
                  <span className="font-mono font-bold text-amber-600 dark:text-amber-400">285+ Cut-off</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* RECENT CBT ATTEMPTS TABLE */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <h3 className="font-bold text-slate-800 dark:text-slate-100 text-sm flex items-center gap-2">
              <ListOrdered className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              Recent CBT Mock & Practice Tests
            </h3>
            <button
              onClick={() => onStartCbt()}
              className="text-xs font-bold text-teal-600 dark:text-teal-400 hover:underline flex items-center gap-1"
            >
              <span>Take New CBT Test</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-600 dark:text-slate-300">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 font-semibold uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="p-3 rounded-l-lg">Date</th>
                  <th className="p-3">Subject</th>
                  <th className="p-3">Score</th>
                  <th className="p-3">Accuracy</th>
                  <th className="p-3">Time Spent</th>
                  <th className="p-3 rounded-r-lg">Sync Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {recentAttempts.map((attempt) => (
                  <tr key={attempt.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="p-3 font-medium text-slate-900 dark:text-white">{attempt.date}</td>
                    <td className="p-3 font-semibold text-teal-600 dark:text-teal-400">{attempt.subject}</td>
                    <td className="p-3 font-mono font-bold">
                      {attempt.correctCount} / {attempt.totalQuestions}
                    </td>
                    <td className="p-3 font-bold">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          attempt.scorePercentage >= 80
                            ? "bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400"
                            : attempt.scorePercentage >= 60
                            ? "bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-400"
                            : "bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-400"
                        }`}
                      >
                        {attempt.scorePercentage}%
                      </span>
                    </td>
                    <td className="p-3">{Math.round(attempt.timeTakenSeconds / 60)} mins</td>
                    <td className="p-3 text-[10px] text-slate-500">
                      {attempt.isSynced ? "Synced Online" : "Cached Offline"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};
