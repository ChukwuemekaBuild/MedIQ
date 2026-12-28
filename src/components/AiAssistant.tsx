import React, { useState } from "react";
import { Flashcard, StudyPlan } from "../types";
import {
  Sparkles,
  Brain,
  Zap,
  BookOpen,
  FileText,
  Calendar,
  AlertTriangle,
  RotateCw,
  Send,
  Copy,
  Check,
  ChevronRight,
} from "lucide-react";

interface AiAssistantProps {
  userType?: string;
  onStartGeneratedQuiz?: (questions: any[]) => void;
}

export const AiAssistant: React.FC<AiAssistantProps> = ({ userType = "Student" }) => {
  const [activeTab, setActiveTab] = useState<"explain" | "quiz" | "flashcards" | "summary" | "planner">("explain");

  // Tab 1: Concept Explainer State
  const [subjectInput, setSubjectInput] = useState("Biochemistry");
  const [topicInput, setTopicInput] = useState("Enzyme Kinetics");
  const [queryInput, setQueryInput] = useState("");
  const [explainLoading, setExplainLoading] = useState(false);
  const [explainResult, setExplainResult] = useState<string | null>(null);

  // Tab 2: Quiz Generator State
  const [genSubject, setGenSubject] = useState("Medical Laboratory Science");
  const [genTopic, setGenTopic] = useState("Quality Control & Westgard Rules");
  const [genCount, setGenCount] = useState(5);
  const [genLoading, setGenLoading] = useState(false);
  const [generatedQuestions, setGeneratedQuestions] = useState<any[]>([]);

  // Tab 3: Flashcards State
  const [fcSubject, setFcSubject] = useState("Hematology");
  const [fcTopic, setFcTopic] = useState("Iron Deficiency Anemia");
  const [fcLoading, setFcLoading] = useState(false);
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [currentFcIndex, setCurrentFcIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);

  // Tab 4: Summary Generator State
  const [sumText, setSumText] = useState("");
  const [sumLoading, setSumLoading] = useState(false);
  const [summaryResult, setSummaryResult] = useState<string | null>(null);

  // Tab 5: Study Planner State
  const [planExam, setPlanExam] = useState("Medical Licensing & Semester Exams");
  const [planHours, setPlanHours] = useState(15);
  const [planLoading, setPlanLoading] = useState(false);
  const [studyPlanResult, setStudyPlanResult] = useState<StudyPlan | null>(null);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 2000);
  };

  // Handle Explainer Submit
  const handleExplain = async (e: React.FormEvent) => {
    e.preventDefault();
    setExplainLoading(true);
    setExplainResult(null);
    setErrorMsg(null);

    try {
      const res = await fetch("/api/ai/explain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject: subjectInput,
          topic: topicInput,
          query: queryInput,
          userType,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Could not generate explanation. Please try again.");
      }
      setExplainResult(data.text);
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not reach the AI service.");
    } finally {
      setExplainLoading(false);
    }
  };

  // Handle Quiz Gen Submit
  const handleGenQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenLoading(true);
    setGeneratedQuestions([]);
    setErrorMsg(null);

    try {
      const res = await fetch("/api/ai/quiz-generator", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject: genSubject,
          topic: genTopic,
          count: genCount,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Could not generate practice questions. Please try again.");
      }
      setGeneratedQuestions(data.questions || []);
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not reach the AI service.");
    } finally {
      setGenLoading(false);
    }
  };

  // Handle Flashcards Submit
  const handleGenFlashcards = async (e: React.FormEvent) => {
    e.preventDefault();
    setFcLoading(true);
    setFlashcards([]);
    setCurrentFcIndex(0);
    setIsFlipped(false);
    setErrorMsg(null);

    try {
      const res = await fetch("/api/ai/flashcards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject: fcSubject,
          topic: fcTopic,
          count: 6,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Could not generate flashcards. Please try again.");
      }
      setFlashcards(data.flashcards || []);
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not reach the AI service.");
    } finally {
      setFcLoading(false);
    }
  };

  // Handle Summary Submit
  const handleGenSummary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sumText.trim()) {
      setErrorMsg("Please paste some lecture notes or topic text before summarizing.");
      return;
    }
    setSumLoading(true);
    setSummaryResult(null);
    setErrorMsg(null);

    try {
      const res = await fetch("/api/ai/summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: sumText,
          subject: subjectInput,
          topic: topicInput,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Could not generate summary sheet. Please try again.");
      }
      setSummaryResult(data.summary);
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not reach the AI service.");
    } finally {
      setSumLoading(false);
    }
  };

  // Handle Study Plan Submit
  const handleGenPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setPlanLoading(true);
    setStudyPlanResult(null);
    setErrorMsg(null);

    try {
      const res = await fetch("/api/ai/study-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          examTarget: planExam,
          hoursPerWeek: planHours,
          userType,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Could not generate study plan. Please try again.");
      }
      setStudyPlanResult(data.studyPlan);
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not reach the AI service.");
    } finally {
      setPlanLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 py-8 px-4 sm:px-6 lg:px-8 space-y-8">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Banner */}
        <div className="p-6 rounded-2xl bg-gradient-to-r from-teal-900 via-slate-900 to-slate-950 text-white shadow-xl space-y-2">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-teal-800/80 text-teal-300 text-xs font-semibold flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5" /> Powered by Gemini 3.6 AI
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            MEDIQ AI Learning Assistant & Study Tools
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 max-w-2xl">
            Simplify complex medical concepts, generate instant practice MCQs, flip flashcards, and build personalized study plans.
          </p>
        </div>

        {/* Safety Disclaimer Banner */}
        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs flex items-center gap-2.5 shadow-xs">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <p>
            <strong>Educational AI Safety:</strong> MEDIQ AI generated responses are designed strictly for educational review and self-assessment. They do not constitute official clinical advice or professional healthcare consultation.
          </p>
        </div>

        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-[11px] font-bold underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Tool Mode Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto pb-2 border-b border-slate-200 dark:border-slate-800 no-scrollbar text-xs font-bold">
          <button
            onClick={() => setActiveTab("explain")}
            className={`px-4 py-2 rounded-xl flex items-center gap-1.5 transition-all ${
              activeTab === "explain"
                ? "bg-teal-600 text-white shadow-md"
                : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800"
            }`}
          >
            <Brain className="w-4 h-4" /> Concept Explainer
          </button>

          <button
            onClick={() => setActiveTab("quiz")}
            className={`px-4 py-2 rounded-xl flex items-center gap-1.5 transition-all ${
              activeTab === "quiz"
                ? "bg-teal-600 text-white shadow-md"
                : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800"
            }`}
          >
            <Zap className="w-4 h-4" /> AI Quiz Generator
          </button>

          <button
            onClick={() => setActiveTab("flashcards")}
            className={`px-4 py-2 rounded-xl flex items-center gap-1.5 transition-all ${
              activeTab === "flashcards"
                ? "bg-teal-600 text-white shadow-md"
                : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800"
            }`}
          >
            <BookOpen className="w-4 h-4" /> Flashcards
          </button>

          <button
            onClick={() => setActiveTab("summary")}
            className={`px-4 py-2 rounded-xl flex items-center gap-1.5 transition-all ${
              activeTab === "summary"
                ? "bg-teal-600 text-white shadow-md"
                : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800"
            }`}
          >
            <FileText className="w-4 h-4" /> Summary Sheet
          </button>

          <button
            onClick={() => setActiveTab("planner")}
            className={`px-4 py-2 rounded-xl flex items-center gap-1.5 transition-all ${
              activeTab === "planner"
                ? "bg-teal-600 text-white shadow-md"
                : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800"
            }`}
          >
            <Calendar className="w-4 h-4" /> Study Planner
          </button>
        </div>

        {/* TAB 1: CONCEPT EXPLAINER */}
        {activeTab === "explain" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form onSubmit={handleExplain} className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-xl">
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Brain className="w-5 h-5 text-teal-500" /> Explain Medical Concept
              </h2>

              <div>
                <label className="block text-xs font-semibold mb-1">Subject</label>
                <input
                  type="text"
                  value={subjectInput}
                  onChange={(e) => setSubjectInput(e.target.value)}
                  placeholder="e.g. Biochemistry"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Topic / Pathway</label>
                <input
                  type="text"
                  value={topicInput}
                  onChange={(e) => setTopicInput(e.target.value)}
                  placeholder="e.g. Enzyme Inhibition & Kinetics"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Specific Question / Focus (Optional)</label>
                <textarea
                  rows={3}
                  value={queryInput}
                  onChange={(e) => setQueryInput(e.target.value)}
                  placeholder="e.g. Explain how competitive inhibitors alter Km without affecting Vmax in a Lineweaver-Burk plot."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                />
              </div>

              <button
                type="submit"
                disabled={explainLoading}
                className="w-full py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-bold text-xs shadow-md transition-all flex items-center justify-center gap-2"
              >
                {explainLoading ? (
                  <span>Generating Explanation...</span>
                ) : (
                  <>
                    <Send className="w-4 h-4" />
                    <span>Explain Concept</span>
                  </>
                )}
              </button>
            </form>

            <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">AI Explanation</h3>
                {explainResult && (
                  <button
                    type="button"
                    onClick={() => handleCopyText("explain", explainResult)}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    {copiedKey === "explain" ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedKey === "explain" ? "Copied" : "Copy"}
                  </button>
                )}
              </div>

              {explainResult ? (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/80 text-xs leading-relaxed space-y-3 font-sans whitespace-pre-wrap">
                  {explainResult}
                </div>
              ) : (
                <div className="p-8 text-center text-xs text-slate-400">
                  Select a subject and topic on the left to generate an instant clinical explanation.
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: AI QUIZ GENERATOR */}
        {activeTab === "quiz" && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-xl space-y-6">
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Zap className="w-5 h-5 text-amber-500" /> AI Multiple-Choice Question Generator
            </h2>

            <form onSubmit={handleGenQuiz} className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block font-semibold mb-1">Subject</label>
                <input
                  type="text"
                  value={genSubject}
                  onChange={(e) => setGenSubject(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">Topic</label>
                <input
                  type="text"
                  value={genTopic}
                  onChange={(e) => setGenTopic(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">Number of Qs</label>
                <select
                  value={genCount}
                  onChange={(e) => setGenCount(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  <option value={3}>3 Questions</option>
                  <option value={5}>5 Questions</option>
                  <option value={10}>10 Questions</option>
                </select>
              </div>

              <div className="sm:col-span-3">
                <button
                  type="submit"
                  disabled={genLoading}
                  className="w-full py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-bold text-xs shadow-md transition-all"
                >
                  {genLoading ? "Generating MCQs..." : "Generate Practice MCQs"}
                </button>
              </div>
            </form>

            {generatedQuestions.length > 0 && (
              <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                  Generated Questions ({generatedQuestions.length})
                </h3>
                {generatedQuestions.map((q, idx) => (
                  <div key={idx} className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs space-y-2">
                    <p className="font-bold text-slate-900 dark:text-white">
                      Q{idx + 1}. {q.question}
                    </p>
                    <div className="grid grid-cols-2 gap-2 text-[11px] pt-1">
                      <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">A. {q.option_a}</div>
                      <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">B. {q.option_b}</div>
                      <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">C. {q.option_c}</div>
                      <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">D. {q.option_d}</div>
                    </div>
                    <div className="p-2 rounded bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 text-emerald-800 dark:text-emerald-300 text-[11px]">
                      <strong>Correct Answer: Option {q.correct_answer}</strong> — {q.explanation}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: FLASHCARDS */}
        {activeTab === "flashcards" && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-xl space-y-6">
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-teal-500" /> Interactive Flashcards Deck
            </h2>

            <form onSubmit={handleGenFlashcards} className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block font-semibold mb-1">Subject</label>
                <input
                  type="text"
                  value={fcSubject}
                  onChange={(e) => setFcSubject(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">Topic</label>
                <input
                  type="text"
                  value={fcTopic}
                  onChange={(e) => setFcTopic(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={fcLoading}
                  className="w-full py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-bold text-xs shadow-md transition-all"
                >
                  {fcLoading ? "Generating..." : "Generate Flashcards"}
                </button>
              </div>
            </form>

            {flashcards.length > 0 && (
              <div className="max-w-md mx-auto space-y-4 pt-4">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>Card {currentFcIndex + 1} of {flashcards.length}</span>
                  <span>Click card to flip</span>
                </div>

                <div
                  onClick={() => setIsFlipped(!isFlipped)}
                  className="h-56 p-6 rounded-2xl bg-gradient-to-br from-slate-900 to-teal-950 text-white border border-slate-700 shadow-2xl flex items-center justify-center text-center cursor-pointer transition-transform duration-300 hover:scale-[1.02]"
                >
                  <p className="text-sm font-bold leading-relaxed">
                    {isFlipped ? flashcards[currentFcIndex].back : flashcards[currentFcIndex].front}
                  </p>
                </div>

                <div className="flex items-center justify-between">
                  <button
                    disabled={currentFcIndex === 0}
                    onClick={() => {
                      setCurrentFcIndex((p) => p - 1);
                      setIsFlipped(false);
                    }}
                    className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 disabled:opacity-40 text-xs font-bold"
                  >
                    Previous
                  </button>

                  <button
                    onClick={() => setIsFlipped(!isFlipped)}
                    className="px-4 py-2 rounded-lg bg-teal-600 text-white text-xs font-bold"
                  >
                    Flip Card
                  </button>

                  <button
                    disabled={currentFcIndex === flashcards.length - 1}
                    onClick={() => {
                      setCurrentFcIndex((p) => p + 1);
                      setIsFlipped(false);
                    }}
                    className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 disabled:opacity-40 text-xs font-bold"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: SUMMARY SHEET */}
        {activeTab === "summary" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form onSubmit={handleGenSummary} className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-xl">
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <FileText className="w-5 h-5 text-teal-500" /> High-Yield Revision Sheet
              </h2>

              <div>
                <label className="block text-xs font-semibold mb-1">Paste Text / Topic to Summarize</label>
                <textarea
                  rows={6}
                  value={sumText}
                  onChange={(e) => setSumText(e.target.value)}
                  placeholder="Paste medical lecture notes or topic text..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                />
              </div>

              <button
                type="submit"
                disabled={sumLoading || !sumText.trim()}
                className="w-full py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white font-bold text-xs shadow-md transition-all"
              >
                {sumLoading ? "Generating Summary..." : "Generate Summary Sheet"}
              </button>
            </form>

            <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">Summary Sheet Output</h3>
                {summaryResult && (
                  <button
                    type="button"
                    onClick={() => handleCopyText("summary", summaryResult)}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    {copiedKey === "summary" ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedKey === "summary" ? "Copied" : "Copy"}
                  </button>
                )}
              </div>
              {summaryResult ? (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/80 text-xs leading-relaxed font-sans whitespace-pre-wrap">
                  {summaryResult}
                </div>
              ) : (
                <div className="p-8 text-center text-xs text-slate-400">
                  Paste lecture notes on the left to extract key high-yield exam bullet points.
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 5: STUDY PLANNER */}
        {activeTab === "planner" && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-xl space-y-6">
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Calendar className="w-5 h-5 text-teal-500" /> Personalized Weekly Study Schedule
            </h2>

            <form onSubmit={handleGenPlan} className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block font-semibold mb-1">Target Examination</label>
                <input
                  type="text"
                  value={planExam}
                  onChange={(e) => setPlanExam(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">Target Study Hours / Week</label>
                <input
                  type="number"
                  value={planHours}
                  onChange={(e) => setPlanHours(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={planLoading}
                  className="w-full py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-bold text-xs shadow-md transition-all"
                >
                  {planLoading ? "Generating Schedule..." : "Generate Study Plan"}
                </button>
              </div>
            </form>

            {studyPlanResult && (
              <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-slate-800 text-xs">
                <h3 className="font-bold text-sm text-slate-900 dark:text-white">{studyPlanResult.title}</h3>
                <p className="text-slate-500">{studyPlanResult.overview}</p>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {studyPlanResult.weeklySchedule?.map((day, idx) => (
                    <div key={idx} className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 space-y-1">
                      <div className="font-bold text-teal-600 dark:text-teal-400 flex justify-between">
                        <span>{day.day}</span>
                        <span className="text-[10px] text-slate-400">{day.duration}</span>
                      </div>
                      <div className="font-semibold text-slate-900 dark:text-white text-[11px]">{day.focus}</div>
                      <ul className="list-disc list-inside text-[10px] text-slate-500 pt-1 space-y-0.5">
                        {day.activities?.map((act, aIdx) => (
                          <li key={aIdx}>{act}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
