import React, { useEffect, useMemo, useState } from "react";
import {
  Calendar,
  CheckCircle2,
  Circle,
  Edit3,
  Flame,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  BookOpen,
  Clock,
  AlertCircle,
} from "lucide-react";
import { useFirebase } from "../contexts/FirebaseContext";
import {
  deleteStudyPlan,
  fetchDailyRevisions,
  fetchStudyPlans,
  logAiUsage,
  markDailyRevisionComplete,
  saveStudyPlan,
} from "../services/firestoreService";
import { QuizAttempt, StudyPlan, StudyPlanDay } from "../types";
import { MOCK_QUESTIONS } from "../data/mockData";

interface StudyPlannerAndRevisionProps {
  attempts: QuizAttempt[];
  onStartQuiz?: (subject?: string) => void;
  onOpenAuth?: () => void;
}

const DAILY_HIGH_YIELD_FACTS = [
  {
    subject: "Hematology",
    term: "Reticulocyte Count",
    definition:
      "Measures young, immature erythrocytes recently released from bone marrow. Corrected reticulocyte count distinguishes hypoproliferative vs. regenerative anemias.",
  },
  {
    subject: "Clinical Chemistry",
    term: "Anion Gap",
    definition:
      "Calculated as [Na+] - ([Cl-] + [HCO3-]). Normal range is typically 8–12 mEq/L (without K+). Elevated in MUDPILES causes of metabolic acidosis.",
  },
  {
    subject: "Microbiology",
    term: "Gram Staining Mechanism",
    definition:
      "Gram-positive bacteria retain crystal violet-iodine complexes inside a thick cross-linked peptidoglycan wall during alcohol decolorization.",
  },
  {
    subject: "Physiology",
    term: "Frank-Starling Law",
    definition:
      "Stroke volume increases in response to an increase in the volume of blood filling the heart (end-diastolic volume) within physiological limits.",
  },
  {
    subject: "Biochemistry",
    term: "Competitive Inhibition",
    definition:
      "A competitive inhibitor binds reversibly to the active site, increasing apparent Km while leaving Vmax unchanged.",
  },
];

function getTodayKey(): string {
  return new Date().toISOString().split("T")[0];
}

function computeStreak(completedDates: string[]): number {
  if (completedDates.length === 0) return 0;
  const set = new Set(completedDates);
  let streak = 0;
  const d = new Date();
  // Allow streak to continue if today isn't completed yet but yesterday is
  if (!set.has(getTodayKey())) {
    d.setDate(d.getDate() - 1);
  }
  while (set.has(d.toISOString().split("T")[0])) {
    streak += 1;
    d.setDate(d.getDate() - 1);
  }
  return streak;
}

export const StudyPlannerAndRevision: React.FC<StudyPlannerAndRevisionProps> = ({
  attempts,
  onStartQuiz,
  onOpenAuth,
}) => {
  const { firebaseUser, profile, updateUserProfileInDb } = useFirebase();
  const [activeTab, setActiveTab] = useState<"planner" | "daily">("planner");

  // Planner state
  const [plans, setPlans] = useState<StudyPlan[]>([]);
  const [loadingPlans, setLoadingPlans] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [statusMsg, setStatusMsg] = useState("");

  // Form state
  const [examTarget, setExamTarget] = useState("Professional Medical Laboratory Science Exam");
  const [examDate, setExamDate] = useState("");
  const [hoursPerWeek, setHoursPerWeek] = useState(14);
  const [subjectsText, setSubjectsText] = useState(
    "Hematology, Clinical Chemistry, Medical Microbiology, Histopathology"
  );
  const [customWeakTopics, setCustomWeakTopics] = useState("");

  // Manual day addition & plan editing
  const [addingPlanId, setAddingPlanId] = useState<string | null>(null);
  const [newDayName, setNewDayName] = useState("Sunday Review");
  const [newDayFocus, setNewDayFocus] = useState("");
  const [newDayDuration, setNewDayDuration] = useState("2 hrs");
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [editPlanTitle, setEditPlanTitle] = useState("");
  const [editPlanOverview, setEditPlanOverview] = useState("");
  const [editPlanDate, setEditPlanDate] = useState("");
  const [editPlanHours, setEditPlanHours] = useState(14);
  const [confirmDeletePlanId, setConfirmDeletePlanId] = useState<string | null>(null);

  // Daily Revision state
  const [completedDates, setCompletedDates] = useState<string[]>([]);
  const [dailySelectedOpt, setDailySelectedOpt] = useState<string | null>(null);
  const [savingRevision, setSavingRevision] = useState(false);

  const todayKey = getTodayKey();
  const isTodayCompleted = completedDates.includes(todayKey);
  const currentStreak = computeStreak(completedDates);

  // Derive weak topics from REAL user attempts
  const detectedWeakTopics = useMemo(() => {
    const stats = new Map<string, { total: number; correct: number }>();
    for (const a of attempts) {
      const key = `${a.subject}: ${a.topic || "General"}`;
      const prev = stats.get(key) || { total: 0, correct: 0 };
      prev.total += a.totalQuestions || 0;
      prev.correct += a.correctCount || 0;
      stats.set(key, prev);
    }
    return Array.from(stats.entries())
      .map(([label, v]) => ({ label, pct: v.total > 0 ? Math.round((v.correct / v.total) * 100) : 0 }))
      .filter((x) => x.pct < 75)
      .sort((a, b) => a.pct - b.pct)
      .slice(0, 5)
      .map((x) => x.label);
  }, [attempts]);

  // Deterministic daily question and fact based on calendar day
  const dayIndex = useMemo(() => {
    const now = new Date();
    const start = new Date(now.getFullYear(), 0, 0);
    const diff = now.getTime() - start.getTime();
    return Math.floor(diff / (1000 * 60 * 60 * 24));
  }, []);

  const dailyQuestion = MOCK_QUESTIONS[dayIndex % MOCK_QUESTIONS.length];
  const dailyFact = DAILY_HIGH_YIELD_FACTS[dayIndex % DAILY_HIGH_YIELD_FACTS.length];

  useEffect(() => {
    if (!firebaseUser) {
      setPlans([]);
      setCompletedDates([]);
      return;
    }
    setLoadingPlans(true);
    Promise.all([fetchStudyPlans(firebaseUser.uid), fetchDailyRevisions(firebaseUser.uid)])
      .then(([loadedPlans, dates]) => {
        setPlans(loadedPlans);
        setCompletedDates(dates);
      })
      .catch((err) => setErrorMsg(err?.message || "Failed to load saved study plans."))
      .finally(() => setLoadingPlans(false));
  }, [firebaseUser]);

  const handleGeneratePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setStatusMsg("");
    setGenerating(true);

    try {
      const subjects = subjectsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const weakTopics = customWeakTopics
        ? customWeakTopics
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : detectedWeakTopics;

      const resp = await fetch("/api/ai/study-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subjects,
          examTarget,
          examDate,
          hoursPerWeek,
          weakTopics,
          userType: profile?.userType || "Medical/Health Science Student",
        }),
      });
      const json = await resp.json();
      if (!resp.ok || !json.success) {
        throw new Error(json.error || "Could not generate study plan.");
      }

      const plan: StudyPlan = {
        ...json.studyPlan,
        examTarget,
        examDate,
        hoursPerWeek,
        weeklySchedule: (json.studyPlan.weeklySchedule || []).map((d: StudyPlanDay) => ({
          ...d,
          completed: false,
        })),
        createdAt: new Date().toISOString(),
      };

      if (firebaseUser) {
        const savedId = await saveStudyPlan(firebaseUser.uid, plan);
        plan.id = savedId;
        await logAiUsage(firebaseUser.uid, "study-plan", json.model || "gemini-3.5-flash-lite", "success");
      } else {
        plan.id = `local_${Date.now()}`;
      }

      setPlans((prev) => [plan, ...prev]);
      setStatusMsg(
        firebaseUser
          ? "Study plan generated and saved to your account."
          : "Study plan generated. Sign in to save across devices."
      );
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to generate study plan.");
      if (firebaseUser) {
        await logAiUsage(firebaseUser.uid, "study-plan", "auto", "error");
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleToggleDay = async (plan: StudyPlan, dayIdx: number) => {
    const updatedSchedule = plan.weeklySchedule.map((d, i) =>
      i === dayIdx ? { ...d, completed: !d.completed } : d
    );
    const updatedPlan = { ...plan, weeklySchedule: updatedSchedule };
    setPlans((prev) => prev.map((p) => (p.id === plan.id ? updatedPlan : p)));
    if (firebaseUser && plan.id && !plan.id.startsWith("local_")) {
      try {
        await saveStudyPlan(firebaseUser.uid, updatedPlan);
      } catch (err: any) {
        setErrorMsg(err?.message || "Failed to sync completion status.");
      }
    }
  };

  const handleAddCustomDay = async (plan: StudyPlan) => {
    if (!newDayFocus.trim()) return;
    const added: StudyPlanDay = {
      day: newDayName.trim() || "Extra Session",
      focus: newDayFocus.trim(),
      duration: newDayDuration.trim() || "1.5 hrs",
      activities: ["Focused review & self-quiz"],
      completed: false,
    };
    const updatedPlan = { ...plan, weeklySchedule: [...plan.weeklySchedule, added] };
    setPlans((prev) => prev.map((p) => (p.id === plan.id ? updatedPlan : p)));
    setAddingPlanId(null);
    setNewDayFocus("");
    if (firebaseUser && plan.id && !plan.id.startsWith("local_")) {
      try {
        await saveStudyPlan(firebaseUser.uid, updatedPlan);
      } catch (err: any) {
        setErrorMsg(err?.message || "Failed to update study plan.");
      }
    }
  };

  const handleStartEditPlan = (plan: StudyPlan) => {
    setEditingPlanId(plan.id || null);
    setEditPlanTitle(plan.title);
    setEditPlanOverview(plan.overview || "");
    setEditPlanDate(plan.examDate || "");
    setEditPlanHours(plan.hoursPerWeek || 14);
  };

  const handleSaveEditPlan = async (plan: StudyPlan) => {
    if (!editPlanTitle.trim()) return;
    const updatedPlan: StudyPlan = {
      ...plan,
      title: editPlanTitle.trim(),
      overview: editPlanOverview.trim(),
      examDate: editPlanDate || undefined,
      hoursPerWeek: Math.max(1, Number(editPlanHours) || 14),
    };
    setPlans((prev) => prev.map((p) => (p.id === plan.id ? updatedPlan : p)));
    setEditingPlanId(null);
    if (firebaseUser && plan.id && !plan.id.startsWith("local_")) {
      try {
        await saveStudyPlan(firebaseUser.uid, updatedPlan);
        setStatusMsg("Study plan updated.");
      } catch (err: any) {
        setErrorMsg(err?.message || "Failed to update study plan.");
      }
    }
  };

  const handleDeleteDay = async (plan: StudyPlan, dayIdx: number) => {
    const updatedPlan: StudyPlan = {
      ...plan,
      weeklySchedule: plan.weeklySchedule.filter((_, i) => i !== dayIdx),
    };
    setPlans((prev) => prev.map((p) => (p.id === plan.id ? updatedPlan : p)));
    if (firebaseUser && plan.id && !plan.id.startsWith("local_")) {
      try {
        await saveStudyPlan(firebaseUser.uid, updatedPlan);
      } catch (err: any) {
        setErrorMsg(err?.message || "Failed to remove session from plan.");
      }
    }
  };

  const handleDeletePlan = async (planId?: string) => {
    if (!planId) return;
    setConfirmDeletePlanId(null);
    setPlans((prev) => prev.filter((p) => p.id !== planId));
    if (firebaseUser && !planId.startsWith("local_")) {
      try {
        await deleteStudyPlan(planId);
        setStatusMsg("Study plan deleted.");
      } catch (err: any) {
        setErrorMsg(err?.message || "Failed to delete study plan.");
      }
    }
  };

  const handleCompleteDailyRevision = async () => {
    if (!firebaseUser) {
      onOpenAuth?.();
      return;
    }
    setSavingRevision(true);
    setErrorMsg("");
    try {
      await markDailyRevisionComplete(firebaseUser.uid, todayKey);
      const nextDates = Array.from(new Set([...completedDates, todayKey]));
      setCompletedDates(nextDates);
      const nextStreak = computeStreak(nextDates);
      await updateUserProfileInDb({ learningStreakDays: nextStreak });
      setStatusMsg(`Daily revision logged. Current streak: ${nextStreak} day(s).`);
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not record daily revision.");
    } finally {
      setSavingRevision(false);
    }
  };

  const last7Days = useMemo(() => {
    const days: { key: string; label: string; done: boolean }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toISOString().split("T")[0];
      days.push({
        key,
        label: d.toLocaleDateString("en-US", { weekday: "short" }),
        done: completedDates.includes(key),
      });
    }
    return days;
  }, [completedDates]);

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
              Study Planner & Daily Revision
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Build an adaptive weekly timetable tied to your quiz performance and protect your daily revision streak.
            </p>
          </div>
          <div className="flex items-center gap-4 text-sm shrink-0">
            <div className="text-right">
              <div className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
                Revision Streak
              </div>
              <div className="text-xl font-bold text-slate-900 dark:text-white tabular-nums flex items-center justify-end gap-1.5">
                <Flame className="w-5 h-5 text-amber-500" />
                <span>{currentStreak}d</span>
              </div>
            </div>
          </div>
        </div>

        {/* Tab Bar */}
        <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800">
          <button
            onClick={() => setActiveTab("planner")}
            className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap ${
              activeTab === "planner"
                ? "border-teal-600 text-teal-600 dark:text-teal-400 dark:border-teal-400"
                : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            }`}
          >
            AI Study Planner
          </button>
          <button
            onClick={() => setActiveTab("daily")}
            className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap ${
              activeTab === "daily"
                ? "border-teal-600 text-teal-600 dark:text-teal-400 dark:border-teal-400"
                : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            }`}
          >
            Daily Revision
          </button>
        </div>

        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-medium flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {statusMsg && (
          <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-medium flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}

        {activeTab === "planner" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Generator Form */}
            <form
              onSubmit={handleGeneratePlan}
              className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 h-fit"
            >
              <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                <Calendar className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Generate New Plan
                </h2>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Target Examination
                </label>
                <input
                  type="text"
                  required
                  value={examTarget}
                  onChange={(e) => setExamTarget(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Exam Date
                  </label>
                  <input
                    type="date"
                    value={examDate}
                    onChange={(e) => setExamDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Hours / Week
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={60}
                    value={hoursPerWeek}
                    onChange={(e) => setHoursPerWeek(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white tabular-nums"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Subjects (comma-separated)
                </label>
                <textarea
                  rows={2}
                  value={subjectsText}
                  onChange={(e) => setSubjectsText(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Weak Topics to Prioritize
                </label>
                <textarea
                  rows={2}
                  value={customWeakTopics}
                  onChange={(e) => setCustomWeakTopics(e.target.value)}
                  placeholder={
                    detectedWeakTopics.length > 0
                      ? `Auto-detected: ${detectedWeakTopics.join(", ")}`
                      : "Leave blank for balanced review"
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                />
                {detectedWeakTopics.length > 0 && (
                  <p className="text-[11px] text-slate-500">
                    Detected from your real quiz attempts: {detectedWeakTopics.join(", ")}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={generating}
                className="w-full py-2.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                {generating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Building Timetable...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Generate Study Plan</span>
                  </>
                )}
              </button>

              {!firebaseUser && (
                <p className="text-[11px] text-slate-500 text-center">
                  <button
                    type="button"
                    onClick={onOpenAuth}
                    className="text-teal-600 dark:text-teal-400 font-semibold hover:underline"
                  >
                    Sign in with Google
                  </button>{" "}
                  to persist plans and checkmarks across sessions.
                </p>
              )}
            </form>

            {/* Saved Plans */}
            <div className="lg:col-span-8 space-y-5">
              {loadingPlans ? (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 flex items-center justify-center gap-2 text-sm text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Loading study plans...</span>
                </div>
              ) : plans.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center space-y-3">
                  <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    No study plans yet
                  </h3>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    Enter your exam target, study hours, and subjects on the left to generate a personalized weekly schedule.
                  </p>
                </div>
              ) : (
                plans.map((plan) => {
                  const completedCount = plan.weeklySchedule.filter((d) => d.completed).length;
                  const pct =
                    plan.weeklySchedule.length > 0
                      ? Math.round((completedCount / plan.weeklySchedule.length) * 100)
                      : 0;
                  return (
                    <div
                      key={plan.id || plan.title}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                        {editingPlanId === plan.id ? (
                          <div className="flex-1 space-y-2 text-xs">
                            <input
                              type="text"
                              value={editPlanTitle}
                              onChange={(e) => setEditPlanTitle(e.target.value)}
                              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-semibold"
                              placeholder="Plan title"
                            />
                            <textarea
                              rows={2}
                              value={editPlanOverview}
                              onChange={(e) => setEditPlanOverview(e.target.value)}
                              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                              placeholder="Overview"
                            />
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                type="date"
                                value={editPlanDate}
                                onChange={(e) => setEditPlanDate(e.target.value)}
                                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                              />
                              <input
                                type="number"
                                min={1}
                                max={60}
                                value={editPlanHours}
                                onChange={(e) => setEditPlanHours(Number(e.target.value))}
                                className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                                placeholder="hrs/wk"
                              />
                              <button
                                onClick={() => handleSaveEditPlan(plan)}
                                className="px-3 py-1.5 rounded-lg bg-teal-600 text-white font-semibold"
                              >
                                Save
                              </button>
                              <button
                                onClick={() => setEditingPlanId(null)}
                                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-1">
                            <h3 className="text-base font-bold text-slate-900 dark:text-white">
                              {plan.title}
                            </h3>
                            <p className="text-xs text-slate-600 dark:text-slate-400">
                              {plan.overview}
                            </p>
                            <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-500 pt-1 tabular-nums">
                              {plan.examDate && <span>Target: {plan.examDate}</span>}
                              <span>{plan.hoursPerWeek || 15} hrs / week</span>
                              <span className="font-semibold text-teal-600 dark:text-teal-400">
                                {completedCount}/{plan.weeklySchedule.length} days complete ({pct}%)
                              </span>
                            </div>
                          </div>
                        )}
                        <div className="flex items-center gap-1 shrink-0 self-start">
                          {confirmDeletePlanId === plan.id ? (
                            <div className="flex items-center gap-1.5 text-xs">
                              <button
                                onClick={() => handleDeletePlan(plan.id)}
                                className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-semibold"
                              >
                                Delete
                              </button>
                              <button
                                onClick={() => setConfirmDeletePlanId(null)}
                                className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <>
                              <button
                                onClick={() => handleStartEditPlan(plan)}
                                className="p-2 rounded-lg text-slate-400 hover:text-teal-600 hover:bg-teal-50 dark:hover:bg-teal-950/40"
                                title="Edit plan"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => setConfirmDeletePlanId(plan.id || null)}
                                className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                title="Delete plan"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Progress track */}
                      <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-teal-600 transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>

                      {/* Days list */}
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {plan.weeklySchedule.map((day, idx) => (
                          <div
                            key={`${day.day}-${idx}`}
                            className="py-3 flex items-start gap-3"
                          >
                            <button
                              onClick={() => handleToggleDay(plan, idx)}
                              className="mt-0.5 text-teal-600 dark:text-teal-400 shrink-0"
                              aria-label={`Mark ${day.day} complete`}
                            >
                              {day.completed ? (
                                <CheckCircle2 className="w-5 h-5" />
                              ) : (
                                <Circle className="w-5 h-5 text-slate-300 dark:text-slate-600" />
                              )}
                            </button>
                            <div className="flex-1 min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span
                                  className={`text-sm font-semibold ${
                                    day.completed
                                      ? "line-through text-slate-400"
                                      : "text-slate-900 dark:text-white"
                                  }`}
                                >
                                  {day.day}: {day.focus}
                                </span>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="text-[11px] text-slate-500 flex items-center gap-1 tabular-nums">
                                    <Clock className="w-3 h-3" /> {day.duration}
                                  </span>
                                  <button
                                    onClick={() => handleDeleteDay(plan, idx)}
                                    className="p-1 rounded text-slate-400 hover:text-rose-600"
                                    title="Remove day from plan"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                              <ul className="space-y-0.5 text-xs text-slate-600 dark:text-slate-400">
                                {(day.activities || []).map((act, aIdx) => (
                                  <li key={aIdx}>• {act}</li>
                                ))}
                              </ul>
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* Add custom session */}
                      {addingPlanId === plan.id ? (
                        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-4 gap-2">
                          <input
                            type="text"
                            value={newDayName}
                            onChange={(e) => setNewDayName(e.target.value)}
                            placeholder="Day label"
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                          />
                          <input
                            type="text"
                            value={newDayFocus}
                            onChange={(e) => setNewDayFocus(e.target.value)}
                            placeholder="Topic / focus"
                            className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                          />
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={newDayDuration}
                              onChange={(e) => setNewDayDuration(e.target.value)}
                              className="w-20 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                            />
                            <button
                              onClick={() => handleAddCustomDay(plan)}
                              className="px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-semibold"
                            >
                              Add
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          onClick={() => setAddingPlanId(plan.id || null)}
                          className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" /> Add Custom Session
                        </button>
                      )}

                      {plan.highYieldTips && plan.highYieldTips.length > 0 && (
                        <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                          <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                            High-Yield Exam Tips
                          </h4>
                          <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
                            {plan.highYieldTips.map((tip, tIdx) => (
                              <li key={tIdx}>• {tip}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {activeTab === "daily" && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Daily Question */}
            <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400">
                    Question of the Day • {todayKey}
                  </p>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white mt-0.5">
                    {dailyQuestion.subject} — {dailyQuestion.topic}
                  </h2>
                </div>
                {onStartQuiz && (
                  <button
                    onClick={() => onStartQuiz(dailyQuestion.subject)}
                    className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline whitespace-nowrap"
                  >
                    Full CBT →
                  </button>
                )}
              </div>

              <p className="text-sm font-medium text-slate-900 dark:text-white leading-relaxed">
                {dailyQuestion.question}
              </p>

              <div className="space-y-2">
                {(
                  [
                    ["A", dailyQuestion.option_a],
                    ["B", dailyQuestion.option_b],
                    ["C", dailyQuestion.option_c],
                    ["D", dailyQuestion.option_d],
                  ] as const
                ).map(([letter, text]) => {
                  const chosen = dailySelectedOpt === letter;
                  const isCorrect = letter === dailyQuestion.correct_answer;
                  let style =
                    "border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800";
                  if (dailySelectedOpt) {
                    if (isCorrect) {
                      style =
                        "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200";
                    } else if (chosen) {
                      style =
                        "border-rose-500 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200";
                    }
                  }
                  return (
                    <button
                      key={letter}
                      onClick={() => setDailySelectedOpt(letter)}
                      className={`w-full text-left px-4 py-3 rounded-xl border text-xs sm:text-sm transition-colors flex items-start gap-3 ${style}`}
                    >
                      <span className="font-mono font-bold shrink-0">{letter}.</span>
                      <span>{text}</span>
                    </button>
                  );
                })}
              </div>

              {dailySelectedOpt && (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1.5 text-xs">
                  <p className="font-bold text-slate-900 dark:text-white">
                    {dailySelectedOpt === dailyQuestion.correct_answer
                      ? "Correct answer!"
                      : `Correct answer is Option ${dailyQuestion.correct_answer}.`}
                  </p>
                  <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                    {dailyQuestion.explanation}
                  </p>
                </div>
              )}

              <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-500">
                  Log today's revision session to keep your learning streak active.
                </p>
                <button
                  onClick={handleCompleteDailyRevision}
                  disabled={isTodayCompleted || savingRevision}
                  className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors ${
                    isTodayCompleted
                      ? "bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 cursor-default"
                      : "bg-teal-600 hover:bg-teal-500 text-white"
                  }`}
                >
                  {savingRevision ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span>{isTodayCompleted ? "Today Completed" : "Complete Daily Revision"}</span>
                </button>
              </div>
            </div>

            {/* Right column: Fact + 7-day history */}
            <div className="space-y-5">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  High-Yield Definition • {dailyFact.subject}
                </p>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {dailyFact.term}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {dailyFact.definition}
                </p>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    7-Day Activity
                  </h3>
                  <span className="text-xs font-semibold text-teal-600 dark:text-teal-400 tabular-nums">
                    {last7Days.filter((d) => d.done).length}/7 days
                  </span>
                </div>
                <div className="grid grid-cols-7 gap-2 text-center">
                  {last7Days.map((d) => (
                    <div key={d.key} className="space-y-1.5">
                      <div
                        className={`h-8 rounded-lg flex items-center justify-center border ${
                          d.done
                            ? "bg-teal-600 border-teal-600 text-white"
                            : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-400"
                        }`}
                      >
                        {d.done ? <CheckCircle2 className="w-4 h-4" /> : null}
                      </div>
                      <span className="text-[10px] font-medium text-slate-500">{d.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
