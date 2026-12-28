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
  TrendingUp,
  Trophy,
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
  joinedCommunitiesCount?: number;
  isSignedIn?: boolean;
  onStartQuiz: (subject?: string, topic?: string, bankScope?: "course" | "english") => void;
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
  joinedCommunitiesCount = 0,
  isSignedIn = false,
  onStartQuiz,
  onPracticeTopic,
  onOpenAiAssistant,
  onNavigate,
  onOpenAuth,
}) => {
  // Real metrics computed strictly from recentAttempts (zero fabricated statistics)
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
        announcements={announcements}
        joinedCommunitiesCount={joinedCommunitiesCount}
        isSignedIn={isSignedIn}
        onStartCbt={(sub) => onStartQuiz(sub)}
        onPracticeTopic={onPracticeTopic}
        onOpenAiAssistant={onOpenAiAssistant}
        onNavigate={onNavigate}
        onOpenAuth={onOpenAuth}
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

  const firstName = (user.fullName || "Student").split(/\s+/)[0];

  // STRICT 9-FEATURE DASHBOARD ORDER (DO NOT ALTER ORDER)
  const coreDashboardFeatures = [
    {
      id: "quiz-engine",
      order: 1,
      label: "1. CBT Examination Centre",
      desc: "JAMB/UTME & University course-code CBT, Use of English, auto-marking & PDF reports.",
      icon: ClipboardCheck,
      primary: true,
      tone: "text-white bg-teal-600",
    },
    {
      id: "past-questions",
      order: 2,
      label: "2. Past Questions",
      desc: "Previous exam questions by pathway, institution, subject, course code, topic & year.",
      icon: BookOpen,
      primary: false,
      tone: "text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/60",
    },
    {
      id: "course-library",
      order: 3,
      label: "3. Course Question Banks",
      desc: "Validated course-code banks, separated subjects, explanations & Digital Library.",
      icon: GraduationCap,
      primary: false,
      tone: "text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/60",
    },
    {
      id: "challenges",
      order: 4,
      label: "4. Challenge Arena",
      desc: "Timed competitive quizzes, live sprints & leaderboards.",
      icon: Trophy,
      primary: false,
      tone: "text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60",
    },
    {
      id: "flashcards",
      order: 5,
      label: "5. Smart Flashcards",
      desc: "Spaced repetition revision decks, saved cards & recall progress.",
      icon: Layers,
      primary: false,
      tone: "text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60",
    },
    {
      id: "analytics",
      order: 6,
      label: "6. Performance Analytics",
      desc: "Exam scores, subject performance, weak-topic insights & readiness trends.",
      icon: TrendingUp,
      primary: false,
      tone: "text-violet-600 dark:text-violet-400 bg-violet-50 dark:bg-violet-950/60",
    },
    {
      id: "study-planner",
      order: 7,
      label: "7. Study Planner",
      desc: "Study timetables, daily goals, exam dates, revision plans & streaks.",
      icon: Calendar,
      primary: false,
      tone: "text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60",
    },
    {
      id: "ai-tutor",
      order: 8,
      label: "8. AI Tutor",
      desc: "Step-by-step academic help, question explanations & voice interaction.",
      icon: Brain,
      primary: false,
      tone: "text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/60",
    },
    {
      id: "community",
      order: 9,
      label: "9. Community",
      desc: isSignedIn
        ? `${joinedCommunitiesCount} joined course${joinedCommunitiesCount === 1 ? "" : "s"} · Group chats, sessions & peer tutoring`
        : "Community feed, group chats, study groups, sessions & peer tutoring.",
      icon: Users,
      primary: false,
      tone: "text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/60",
    },
  ];

  return (
    <div className="bg-slate-50 dark:bg-slate-950 py-5 sm:py-8 px-4 sm:px-6 lg:px-8 text-slate-900 dark:text-slate-100">
      <div className="max-w-6xl mx-auto space-y-5 sm:space-y-6">
        {/* Guest Sync Banner */}
        {!isSignedIn && onOpenAuth && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-teal-50/80 dark:bg-teal-950/40 border border-teal-200/80 dark:border-teal-800/60 text-xs">
            <div className="flex items-center gap-2.5 text-teal-900 dark:text-teal-200">
              <Cloud className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
              <span>
                <strong>Guest Mode:</strong> Sign in with Google to sync your CBT scores, flashcards, and study plans across devices.
              </span>
            </div>
            <button
              onClick={onOpenAuth}
              className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-semibold shrink-0 self-start sm:self-auto transition-colors"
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

        {/* Greeting Header — CBT Exam as Primary Action */}
        <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-teal-600 dark:text-teal-400">
              {user.academicCategory || user.userType || "Academic Workspace"}
              {user.levelOrYear ? ` · ${user.levelOrYear}` : ""}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tracking-tight">
              {isSignedIn ? `Welcome back, ${firstName}` : "Student Examination Dashboard"}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              Prepare Smarter. Practise Confidently. Excel in Your Examinations.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              onClick={() => onStartQuiz()}
              className="min-h-[44px] px-5 py-2.5 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-semibold transition-colors flex items-center gap-2 shadow-xs whitespace-nowrap"
            >
              <ClipboardCheck className="w-4 h-4 shrink-0" />
              <span>Start CBT Examination</span>
            </button>
            <button
              onClick={() => go("past-questions")}
              className="min-h-[44px] px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center gap-1.5 whitespace-nowrap"
            >
              <BookOpen className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
              <span>Past Questions</span>
            </button>
            <WhatsAppChannelButton variant="button" />
          </div>
        </section>

        {/* STRICT 9-FEATURE STUDENT DASHBOARD ORDER */}
        <section className="space-y-3" aria-label="Student Dashboard Features">
          <div className="flex items-end justify-between gap-2">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                Examination &amp; Academic Workspace
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Start with CBT practice or past questions, then explore your study tools below.
              </p>
            </div>
          </div>

          {/* 1. Prominent Flagship CBT Card + Remaining 8 Ordered Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
            {coreDashboardFeatures.map((act) => {
              const Icon = act.icon;
              if (act.primary) {
                return (
                  <div
                    key={act.label}
                    className="sm:col-span-2 lg:col-span-3 bg-white dark:bg-slate-900 border-2 border-teal-500/80 dark:border-teal-600 rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-xs"
                  >
                    <div className="flex items-start gap-4 min-w-0">
                      <div className="w-12 h-12 rounded-2xl bg-teal-600 text-white flex items-center justify-center shrink-0">
                        <Icon className="w-6 h-6" />
                      </div>
                      <div className="space-y-1 min-w-0">
                        <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                          {act.label}
                        </h3>
                        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                          {act.desc}
                        </p>
                        <div className="flex flex-wrap gap-2 pt-2">
                          <button
                            onClick={() => onStartQuiz("Use of English", "All", "english")}
                            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/50 text-xs font-semibold text-slate-700 dark:text-slate-200"
                          >
                            Use of English CBT
                          </button>
                          <button
                            onClick={() => go("quiz-engine")}
                            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/50 text-xs font-semibold text-slate-700 dark:text-slate-200"
                          >
                            Subject &amp; Course-Code CBT
                          </button>
                        </div>
                      </div>
                    </div>
                    <button
                      onClick={() => go("quiz-engine")}
                      className="min-h-[46px] px-6 py-3 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 shrink-0 transition-colors whitespace-nowrap"
                    >
                      <span>Open CBT Centre</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                );
              }

              return (
                <button
                  key={act.label}
                  onClick={() => go(act.id)}
                  className={`bg-white dark:bg-slate-900 border rounded-2xl p-4 text-left transition-all hover:shadow-xs flex items-start gap-3.5 group min-h-[84px] ${
                    act.order === 2
                      ? "border-sky-300 dark:border-sky-800/80 hover:border-sky-500"
                      : "border-slate-200 dark:border-slate-800 hover:border-teal-400 dark:hover:border-teal-600"
                  }`}
                >
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${act.tone}`}>
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white group-hover:text-teal-600 dark:group-hover:text-teal-400 transition-colors truncate">
                        {act.label}
                      </p>
                      <ArrowRight className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 group-hover:text-teal-600 shrink-0" />
                    </div>
                    <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 leading-relaxed line-clamp-2">
                      {act.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Real Activity Summary Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-1">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Average CBT Score</p>
            <p className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tabular-nums">
              {metrics.count > 0 ? `${metrics.avgScore}%` : "—"}
            </p>
            <p className="text-[11px] text-slate-400">
              {metrics.count > 0 ? `Across ${metrics.count} attempt${metrics.count === 1 ? "" : "s"}` : "No CBT attempts yet"}
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-1">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Questions Answered</p>
            <p className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tabular-nums">
              {metrics.totalQs}
            </p>
            <p className="text-[11px] text-slate-400">Recorded CBT items</p>
          </div>

          <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-1">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Study Streak</p>
            <p className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tabular-nums flex items-center gap-1.5">
              <span>{user.learningStreakDays || 0}d</span>
              <Flame className="w-5 h-5 text-amber-500" />
            </p>
            <p className="text-[11px] text-slate-400">Daily revision streak</p>
          </div>

          <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-1">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Weakest Subject</p>
            <p className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
              {metrics.weakest ? metrics.weakest.subject : "Not enough data"}
            </p>
            <p className="text-[11px] text-slate-400 tabular-nums">
              {metrics.weakest ? `${metrics.weakest.pct}% accuracy` : "Complete a CBT test first"}
            </p>
          </div>
        </section>

        {/* Trend Chart + Weak-Topic Focus (Strictly Real Attempts) */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900 dark:text-white text-sm flex items-center gap-1.5">
                  <TrendingUp className="w-4 h-4 text-teal-600" /> Examination Score Trend
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">Accuracy across your completed CBT sessions</p>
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

            <div className="h-52 w-full">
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
                  <ClipboardCheck className="w-7 h-7 text-slate-400" />
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    No CBT examination history yet
                  </p>
                  <p className="text-xs text-slate-500 max-w-xs">
                    Complete your first CBT session to unlock real performance trends and weak-topic insights.
                  </p>
                  <button
                    onClick={() => onStartQuiz()}
                    className="mt-1 min-h-[40px] px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold"
                  >
                    Start First CBT Test
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Suggested Focus from Real Attempts */}
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
            <div>
              <h3 className="font-bold text-slate-900 dark:text-white text-sm">
                Priority Revision Subjects
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Computed from your lowest-scoring CBT subjects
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
                  Complete a CBT assessment in any subject to highlight weak areas and target your study plan.
                </p>
                <button
                  onClick={() => go("study-planner")}
                  className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline"
                >
                  Open Study Planner →
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Recent Examination History Table */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-slate-900 dark:text-white text-sm">Examination History</h3>
            <button
              onClick={() => onStartQuiz()}
              className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline flex items-center gap-1"
            >
              <span>New CBT exam</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {recentAttempts.length === 0 ? (
            <p className="text-xs text-slate-500 py-5 text-center">
              No completed CBT examinations recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="p-3 rounded-l-lg">Date</th>
                    <th className="p-3">Subject / Course</th>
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
