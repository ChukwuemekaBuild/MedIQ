import React, { useMemo } from "react";
import { Announcement, UserProfile, QuizAttempt, JambConfig } from "../types";
import { JambDashboard } from "./JambDashboard";
import { WhatsAppChannelButton } from "./WhatsAppChannelButton";
import {
  ArrowRight,
  BookOpen,
  Brain,
  Calendar,
  ClipboardCheck,
  Cloud,
  Flame,
  GraduationCap,
  Layers,
  Megaphone,
  Search,
  Sparkles,
  TrendingUp,
  Upload,
  Users,
} from "lucide-react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

interface StudentDashboardProps {
  user: UserProfile;
  recentAttempts: QuizAttempt[];
  jambConfig?: JambConfig;
  announcements?: Announcement[];
  studentUploadsCount?: number;
  joinedCommunitiesCount?: number;
  isSignedIn?: boolean;
  onStartQuiz: (subject?: string) => void;
  onPracticeTopic: (subject: string, topic: string) => void;
  onOpenAiAssistant: () => void;
  onNavigate?: (tab: string) => void;
  onOpenAuth?: () => void;
}

export const StudentDashboard: React.FC<StudentDashboardProps> = ({
  user,
  recentAttempts,
  jambConfig,
  announcements = [],
  studentUploadsCount = 0,
  joinedCommunitiesCount = 0,
  isSignedIn = false,
  onStartQuiz,
  onPracticeTopic,
  onOpenAiAssistant,
  onNavigate,
  onOpenAuth,
}) => {
  // Compute REAL stats strictly from recentAttempts (zero fabricated percentages!)
  const metrics = useMemo(() => {
    const count = recentAttempts.length;
    const totalQs = recentAttempts.reduce((sum, a) => sum + (a.totalQuestions || 0), 0);
    const avgScore =
      count > 0
        ? Math.round(recentAttempts.reduce((sum, a) => sum + (a.scorePercentage || 0), 0) / count)
        : 0;

    const bySubject = new Map<string, { total: number; correct: number }>();
    for (const a of recentAttempts) {
      const prev = bySubject.get(a.subject) || { total: 0, correct: 0 };
      prev.total += a.totalQuestions || 0;
      prev.correct += a.correctCount || 0;
      bySubject.set(a.subject, prev);
    }
    const ranked = Array.from(bySubject.entries())
      .map(([subject, v]) => ({
        subject,
        pct: v.total > 0 ? Math.round((v.correct / v.total) * 100) : 0,
      }))
      .sort((a, b) => a.pct - b.pct);

    return {
      count,
      totalQs,
      avgScore,
      weakest: ranked[0] || null,
      strongest: ranked.length > 0 ? ranked[ranked.length - 1] : null,
      focusList: ranked.slice(0, 3),
    };
  }, [recentAttempts]);

  if (user.userType === "JAMB Candidate") {
    return (
      <JambDashboard
        user={user}
        recentAttempts={recentAttempts}
        jambConfig={jambConfig}
        onStartCbt={(sub) => onStartQuiz(sub)}
        onPracticeTopic={onPracticeTopic}
        onOpenAiAssistant={onOpenAiAssistant}
      />
    );
  }

  const go = (tab: string) => {
    if (onNavigate) onNavigate(tab);
    else if (tab === "ai-tutor") onOpenAiAssistant();
    else if (tab === "quiz-engine") onStartQuiz();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const chartData = recentAttempts
    .slice(0, 12)
    .reverse()
    .map((attempt, index) => ({
      name: `#${index + 1}`,
      score: attempt.scorePercentage,
      subject: attempt.subject,
    }));

  const firstName = (user.fullName || "Learner").split(/\s+/)[0];

  const quickActions = [
    { id: "course-library", label: "Digital Library", desc: "Courses & official files", icon: GraduationCap, tone: "text-teal-600 dark:text-teal-400 bg-teal-50 dark:bg-teal-950/60" },
    { id: "my-uploads", label: "My Uploads", desc: isSignedIn ? `${studentUploadsCount} private file${studentUploadsCount === 1 ? "" : "s"}` : "Private AI study docs", icon: Upload, tone: "text-cyan-600 dark:text-cyan-400 bg-cyan-50 dark:bg-cyan-950/60" },
    { id: "community", label: "Community", desc: isSignedIn ? `${joinedCommunitiesCount} joined course${joinedCommunitiesCount === 1 ? "" : "s"}` : "Forums & study groups", icon: Users, tone: "text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/60" },
    { id: "ai-tutor", label: "AI Tutor", desc: "Ask & voice learn", icon: Brain, tone: "text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/60" },
    { id: "flashcards", label: "Flashcards", desc: "Quick recall review", icon: Layers, tone: "text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60" },
    { id: "explore", label: "Explore Topic", desc: "Notes & web sources", icon: Search, tone: "text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60" },
    { id: "study-planner", label: "Study Plan", desc: "Schedule & daily goal", icon: Calendar, tone: "text-violet-600 dark:text-violet-400 bg-violet-50 dark:bg-violet-950/60" },
    { id: "question-generator", label: "Generate Qs", desc: "Custom exam practice", icon: Sparkles, tone: "text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60" },
  ];

  return (
    <div className="bg-slate-50 dark:bg-slate-950 py-6 sm:py-8 px-4 sm:px-6 lg:px-8 text-slate-900 dark:text-slate-100">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Friendly Guest Sync Banner */}
        {!isSignedIn && onOpenAuth && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-teal-50/80 dark:bg-teal-950/40 border border-teal-200/80 dark:border-teal-800/60 text-xs">
            <div className="flex items-center gap-2.5 text-teal-900 dark:text-teal-200">
              <Cloud className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
              <span>
                <strong>You're exploring as a guest.</strong> Sign in with Google to save quiz scores, flashcards, and notes to your account.
              </span>
            </div>
            <button
              onClick={onOpenAuth}
              className="px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-semibold shrink-0 self-start sm:self-auto transition-colors"
            >
              Sign In
            </button>
          </div>
        )}

        {/* Live Platform Announcements */}
        {announcements.length > 0 && (
          <div className="space-y-2">
            {announcements.slice(0, 2).map((ann) => (
              <div
                key={ann.id}
                className={`px-4 py-3 rounded-2xl border text-xs flex items-start gap-2.5 ${
                  ann.priority === "urgent"
                    ? "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200"
                    : ann.priority === "important"
                    ? "bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200"
                    : "bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200"
                }`}
              >
                <Megaphone className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <strong className="mr-1.5">{ann.title}</strong>
                  {ann.courseCode && <span className="font-mono text-[10px] mr-1.5">[{ann.courseCode}]</span>}
                  <span>{ann.message}</span>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Greeting Header */}
        <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-teal-600 dark:text-teal-400">
              {user.academicCategory || user.userType || "Academic Workspace"}
              {user.levelOrYear ? ` • ${user.levelOrYear}` : ""}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tracking-tight">
              {isSignedIn ? `Welcome back, ${firstName}` : "Your Study Dashboard"}
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Browse your courses, practise questions, or pick up where you left off.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <WhatsAppChannelButton variant="button" />
            <button
              onClick={() => go("ai-tutor")}
              className="px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center gap-1.5"
            >
              <Brain className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              <span>Ask AI Tutor</span>
            </button>
            <button
              onClick={() => onStartQuiz()}
              className="px-4 py-2.5 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 shadow-xs"
            >
              <ClipboardCheck className="w-4 h-4" />
              <span>Start Quiz</span>
            </button>
          </div>
        </section>

        {/* Key Stats Strip (clean, readable, tabular) */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-1">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Average Score</p>
            <p className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tabular-nums">
              {metrics.count > 0 ? `${metrics.avgScore}%` : "—"}
            </p>
            <p className="text-[11px] text-slate-400">
              {metrics.count > 0 ? `Across ${metrics.count} attempt${metrics.count === 1 ? "" : "s"}` : "No quizzes yet"}
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-1">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Questions Practised</p>
            <p className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tabular-nums">
              {metrics.totalQs}
            </p>
            <p className="text-[11px] text-slate-400">Total answered items</p>
          </div>

          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-1">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Study Streak</p>
            <p className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tabular-nums flex items-center gap-1.5">
              <span>{user.learningStreakDays || 0}d</span>
              <Flame className="w-5 h-5 text-amber-500" />
            </p>
            <p className="text-[11px] text-slate-400">Keep revising daily</p>
          </div>

          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-1">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Focus Area</p>
            <p className="text-lg font-bold text-slate-900 dark:text-white truncate">
              {metrics.weakest ? metrics.weakest.subject : "Balanced"}
            </p>
            <p className="text-[11px] text-slate-400 tabular-nums">
              {metrics.weakest ? `${metrics.weakest.pct}% accuracy` : "Take a quiz to detect"}
            </p>
          </div>
        </section>

        {/* Quick Access Grid */}
        <section className="space-y-3">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">Quick Study Tools</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {quickActions.map((act) => {
              const Icon = act.icon;
              return (
                <button
                  key={act.id}
                  onClick={() => go(act.id)}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-400 dark:hover:border-teal-600 rounded-2xl p-3.5 text-left transition-all hover:shadow-xs space-y-2.5"
                >
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${act.tone}`}>
                    <Icon className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{act.label}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{act.desc}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Trend Chart + Next Best Actions */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900 dark:text-white text-sm flex items-center gap-1.5">
                  <TrendingUp className="w-4 h-4 text-teal-600" /> Score Trend
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">Your recent quiz accuracy over time</p>
              </div>
              {onNavigate && (
                <button
                  onClick={() => go("analytics")}
                  className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline"
                >
                  Full analytics →
                </button>
              )}
            </div>

            <div className="h-56 w-full">
              {chartData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData}>
                    <defs>
                      <linearGradient id="scoreFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#0d9488" stopOpacity={0.2} />
                        <stop offset="95%" stopColor="#0d9488" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.18} />
                    <XAxis dataKey="name" stroke="#94a3b8" fontSize={11} tickLine={false} />
                    <YAxis domain={[0, 100]} stroke="#94a3b8" fontSize={11} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#0f172a",
                        borderColor: "#334155",
                        borderRadius: "10px",
                        color: "#fff",
                        fontSize: "12px",
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="score"
                      stroke="#0d9488"
                      strokeWidth={2.5}
                      fill="url(#scoreFill)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-200 dark:border-slate-700 flex flex-col items-center justify-center text-center p-6 space-y-2">
                  <BookOpen className="w-7 h-7 text-slate-400" />
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    No quiz history yet
                  </p>
                  <p className="text-xs text-slate-500 max-w-xs">
                    Complete your first practice quiz to unlock score trends and weak-topic detection.
                  </p>
                  <button
                    onClick={() => onStartQuiz()}
                    className="mt-1 px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold"
                  >
                    Take First Quiz
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Suggested Focus from Real Attempts */}
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <div>
              <h3 className="font-bold text-slate-900 dark:text-white text-sm">
                Recommended Focus Areas
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Based on your lowest-scoring subjects
              </p>
            </div>

            {metrics.focusList.length > 0 ? (
              <div className="space-y-3">
                {metrics.focusList.map((item) => (
                  <div
                    key={item.subject}
                    className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-slate-900 dark:text-white truncate">
                        {item.subject}
                      </span>
                      <span
                        className={`font-semibold tabular-nums shrink-0 ${
                          item.pct >= 75
                            ? "text-emerald-600 dark:text-emerald-400"
                            : item.pct >= 60
                            ? "text-amber-600 dark:text-amber-400"
                            : "text-rose-600 dark:text-rose-400"
                        }`}
                      >
                        {item.pct}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          item.pct >= 75
                            ? "bg-emerald-500"
                            : item.pct >= 60
                            ? "bg-amber-500"
                            : "bg-rose-500"
                        }`}
                        style={{ width: `${item.pct}%` }}
                      />
                    </div>
                    <button
                      onClick={() => onPracticeTopic(item.subject, "All")}
                      className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline flex items-center gap-1"
                    >
                      <span>Practise {item.subject}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-200 dark:border-slate-700 p-6 text-center space-y-3">
                <p className="text-xs text-slate-500 leading-relaxed">
                  Finish one quiz in any subject and MedIQ will automatically highlight where to spend your revision time.
                </p>
                <button
                  onClick={() => go("study-planner")}
                  className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline"
                >
                  Open Daily Revision →
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Recent Attempts Table */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-slate-900 dark:text-white text-sm">Recent Quiz Attempts</h3>
            <button
              onClick={() => onStartQuiz()}
              className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline flex items-center gap-1"
            >
              <span>New quiz</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {recentAttempts.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              You haven't completed any quizzes yet. Start a short practice session anytime.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="p-3 rounded-l-lg">Date</th>
                    <th className="p-3">Subject</th>
                    <th className="p-3">Score</th>
                    <th className="p-3 rounded-r-lg text-right">Accuracy</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {recentAttempts.slice(0, 8).map((attempt) => (
                    <tr key={attempt.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="p-3 text-slate-500 whitespace-nowrap">{attempt.date}</td>
                      <td className="p-3 font-semibold text-slate-900 dark:text-white">{attempt.subject}</td>
                      <td className="p-3 font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                        {attempt.correctCount} / {attempt.totalQuestions}
                      </td>
                      <td className="p-3 text-right font-bold tabular-nums">
                        <span
                          className={
                            attempt.scorePercentage >= 80
                              ? "text-emerald-600 dark:text-emerald-400"
                              : attempt.scorePercentage >= 60
                              ? "text-amber-600 dark:text-amber-400"
                              : "text-rose-600 dark:text-rose-400"
                          }
                        >
                          {attempt.scorePercentage}%
                        </span>
                      </td>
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
