import React, { useMemo, useState } from "react";
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { Loader2, AlertTriangle, ArrowRight, TrendingUp, Target } from "lucide-react";
import { QuizAttempt, TextbookRecord } from "../types";

interface AnalyticsAndWeaknessProps {
  attempts: QuizAttempt[];
  textbooks: TextbookRecord[];
  onPracticeTopic: (subject: string, topic: string) => void;
}

export const AnalyticsAndWeakness: React.FC<AnalyticsAndWeaknessProps> = ({
  attempts,
  textbooks,
  onPracticeTopic,
}) => {
  const [tab, setTab] = useState<"analytics" | "weakness" | "predictive">("analytics");
  const [weakLoading, setWeakLoading] = useState(false);
  const [weakAnalysis, setWeakAnalysis] = useState<any>(null);
  const [weakError, setWeakError] = useState("");

  const [predSubject, setPredSubject] = useState("Medical Laboratory Science");
  const [predSyllabus, setPredSyllabus] = useState("");
  const [predLoading, setPredLoading] = useState(false);
  const [predData, setPredData] = useState<any>(null);
  const [predError, setPredError] = useState("");

  const stats = useMemo(() => {
    const totalAttempts = attempts.length;
    const totalQuestions = attempts.reduce((acc, a) => acc + a.totalQuestions, 0);
    const totalCorrect = attempts.reduce((acc, a) => acc + a.correctCount, 0);
    const totalSeconds = attempts.reduce((acc, a) => acc + (a.timeTakenSeconds || 0), 0);
    const avgScore =
      totalAttempts > 0
        ? Math.round(attempts.reduce((acc, a) => acc + a.scorePercentage, 0) / totalAttempts)
        : 0;

    const bySubjectMap = new Map<string, { total: number; sum: number }>();
    for (const a of attempts) {
      const prev = bySubjectMap.get(a.subject) || { total: 0, sum: 0 };
      bySubjectMap.set(a.subject, { total: prev.total + 1, sum: prev.sum + a.scorePercentage });
    }
    const bySubject = Array.from(bySubjectMap.entries()).map(([subject, v]) => ({
      subject,
      average: Math.round(v.sum / v.total),
      attempts: v.total,
    }));

    const trend = attempts
      .slice()
      .reverse()
      .map((a, idx) => ({
        label: `#${idx + 1}`,
        score: a.scorePercentage,
        subject: a.subject,
      }));

    return { totalAttempts, totalQuestions, totalCorrect, totalSeconds, avgScore, bySubject, trend };
  }, [attempts]);

  const runWeaknessDetector = async () => {
    setWeakLoading(true);
    setWeakError("");
    try {
      const res = await fetch("/api/ai/weakness-analysis", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          attempts,
          textbookTitles: textbooks.map((t) => t.title),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Analysis failed.");
      setWeakAnalysis(data.analysis);
    } catch (err: any) {
      setWeakError(err?.message || "Could not analyze performance.");
    } finally {
      setWeakLoading(false);
    }
  };

  const runPredictiveExam = async (e: React.FormEvent) => {
    e.preventDefault();
    setPredLoading(true);
    setPredError("");
    try {
      const res = await fetch("/api/ai/predictive-exam", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject: predSubject,
          syllabusTopics: predSyllabus,
          textbookSummary: textbooks
            .filter((t) => t.subject.toLowerCase().includes(predSubject.toLowerCase()))
            .map((t) => t.summary)
            .join("\n"),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Failed to generate recommendations.");
      setPredData(data.data);
    } catch (err: any) {
      setPredError(err?.message || "Request failed.");
    } finally {
      setPredLoading(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="border-b border-slate-200 dark:border-slate-800 pb-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-teal-600 dark:text-teal-400">
            Improve · Data-Driven Diagnostics
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            Performance & Weakness Analytics
          </h1>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs">
          {[
            { id: "analytics", label: "Analytics" },
            { id: "weakness", label: "AI Weakness Detector" },
            { id: "predictive", label: "Predictive Practice" },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as any)}
              className={`px-3 py-1.5 rounded-md font-medium whitespace-nowrap ${
                tab === t.id
                  ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                  : "text-slate-600 dark:text-slate-400"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500">Average Score</p>
          <p className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white mt-1">
            {stats.avgScore}%
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500">Exams Completed</p>
          <p className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white mt-1">
            {stats.totalAttempts}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500">Questions Accuracy</p>
          <p className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white mt-1">
            {stats.totalQuestions > 0 ? Math.round((stats.totalCorrect / stats.totalQuestions) * 100) : 0}%
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500">Time Practised</p>
          <p className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white mt-1">
            {Math.round(stats.totalSeconds / 60)} min
          </p>
        </div>
      </div>

      {tab === "analytics" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-teal-600" /> Score Trend Over Time
            </h2>
            <div className="h-64">
              {stats.trend.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={stats.trend}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.15} />
                    <XAxis dataKey="label" fontSize={11} stroke="#94a3b8" />
                    <YAxis domain={[0, 100]} fontSize={11} stroke="#94a3b8" />
                    <Tooltip />
                    <Line type="monotone" dataKey="score" stroke="#0d9488" strokeWidth={2.5} dot={{ r: 4 }} />
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-500">
                  Complete your first quiz to see your improvement trend.
                </div>
              )}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Target className="w-4 h-4 text-sky-600" /> Performance by Subject
            </h2>
            <div className="h-64">
              {stats.bySubject.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={stats.bySubject}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.15} />
                    <XAxis dataKey="subject" fontSize={10} stroke="#94a3b8" />
                    <YAxis domain={[0, 100]} fontSize={11} stroke="#94a3b8" />
                    <Tooltip />
                    <Bar dataKey="average" fill="#0d9488" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-500">
                  Subject breakdowns appear after attempting quizzes.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === "weakness" && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                AI Weakness Detector
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Analyzes only your recorded examination attempts ({attempts.length} attempts found). No fabricated predictions.
              </p>
            </div>
            <button
              onClick={runWeaknessDetector}
              disabled={weakLoading}
              className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-2 self-start"
            >
              {weakLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{weakLoading ? "Analyzing..." : "Run Diagnostic"}</span>
            </button>
          </div>

          {weakError && <p className="text-xs text-rose-600">{weakError}</p>}

          {weakAnalysis && (
            <div className="space-y-4">
              <p className="text-sm text-slate-700 dark:text-slate-300">{weakAnalysis.summary}</p>
              {weakAnalysis.weakAreas?.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {weakAnalysis.weakAreas.map((w: any, i: number) => (
                    <div
                      key={i}
                      className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {w.subject} · {w.topic}
                        </span>
                        <span className="font-mono font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                          {w.observedAccuracy}%
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300">{w.reason}</p>
                      {w.recommendedChapter && (
                        <p className="text-slate-500">Recommended chapter: {w.recommendedChapter}</p>
                      )}
                      <button
                        onClick={() => onPracticeTopic(w.subject, w.topic)}
                        className="text-teal-600 dark:text-teal-400 font-semibold hover:underline flex items-center gap-1"
                      >
                        Practice this topic <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {weakAnalysis.revisionPlan?.length > 0 && (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-white mb-2">
                    Targeted Revision Sequence
                  </h3>
                  <ol className="list-decimal pl-5 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                    {weakAnalysis.revisionPlan.map((step: string, i: number) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {tab === "predictive" && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Predictive practice provides AI-assisted study recommendations based on syllabus and textbook themes. It does NOT claim to know actual future examination questions.
            </span>
          </div>

          <form onSubmit={runPredictiveExam} className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs items-end">
            <label className="space-y-1">
              <span className="font-medium text-slate-600 dark:text-slate-400">Subject</span>
              <input
                type="text"
                value={predSubject}
                onChange={(e) => setPredSubject(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-600 dark:text-slate-400">Syllabus / Focus Areas</span>
              <input
                type="text"
                value={predSyllabus}
                onChange={(e) => setPredSyllabus(e.target.value)}
                placeholder="e.g. Hemostasis, Leukemias, Blood smear"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              />
            </label>
            <button
              type="submit"
              disabled={predLoading}
              className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-semibold flex items-center justify-center gap-2"
            >
              {predLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Generate Practice Set
            </button>
          </form>

          {predError && <p className="text-xs text-rose-600">{predError}</p>}

          {predData && (
            <div className="space-y-5 pt-2">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                {predData.highYieldTopics?.map((t: any, i: number) => (
                  <div key={i} className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 space-y-1.5">
                    <div className="font-semibold text-slate-900 dark:text-white">{t.topic}</div>
                    <p className="text-slate-600 dark:text-slate-300">{t.rationale}</p>
                    <ul className="list-disc pl-4 text-slate-500 space-y-0.5">
                      {t.focusPoints?.map((fp: string, idx: number) => (
                        <li key={idx}>{fp}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>

              {predData.practiceQuestions?.length > 0 && (
                <div className="space-y-3 border-t border-slate-100 dark:border-slate-800 pt-4 text-xs">
                  <h3 className="font-semibold text-slate-900 dark:text-white">
                    Recommended Practice Questions
                  </h3>
                  {predData.practiceQuestions.map((q: any, i: number) => (
                    <div key={i} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                      <p className="font-semibold text-slate-900 dark:text-white">
                        {i + 1}. {q.question}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-slate-600 dark:text-slate-300">
                        <div>A. {q.option_a}</div>
                        <div>B. {q.option_b}</div>
                        <div>C. {q.option_c}</div>
                        <div>D. {q.option_d}</div>
                      </div>
                      <p className="text-emerald-700 dark:text-emerald-400">
                        Answer: {q.correct_answer} — {q.explanation}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
