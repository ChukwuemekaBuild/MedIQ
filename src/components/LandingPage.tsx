import React from "react";
import heroImg from "../assets/images/hero_medical_research_1798199633826.jpg";
import { MediqLogo } from "./MediqLogo";
import { WhatsAppChannelButton } from "./WhatsAppChannelButton";
import {
  ArrowRight,
  BookOpen,
  Brain,
  Calendar,
  ClipboardCheck,
  FlaskConical,
  Layers,
  LineChart,
  Search,
  Sparkles,
  CheckCircle2,
  Activity,
  GraduationCap,
} from "lucide-react";

interface LandingPageProps {
  onGetStarted: () => void;
  onExplore: () => void;
  onOpenQuiz: () => void;
  onOpenMlTools: () => void;
  onOpenAiAssistant: () => void;
  onNavigate?: (tab: string) => void;
}

const QUICK_GOALS = [
  {
    id: "course-library",
    title: "Browse Course Library",
    subtitle: "Courses by code, materials & Use of English bank",
    icon: GraduationCap,
    tone: "bg-teal-50 text-teal-700 dark:bg-teal-950/70 dark:text-teal-300",
  },
  {
    id: "explore",
    title: "Explore a topic",
    subtitle: "Search textbooks & verified academic sources",
    icon: Search,
    tone: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300",
  },
  {
    id: "ai-tutor",
    title: "Ask the AI Tutor",
    subtitle: "Step-by-step explanations & voice mode",
    icon: Brain,
    tone: "bg-sky-50 text-sky-700 dark:bg-sky-950/70 dark:text-sky-300",
  },
  {
    id: "quiz-engine",
    title: "Take a CBT quiz",
    subtitle: "Timed exam mode with PDF review reports",
    icon: ClipboardCheck,
    tone: "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300",
  },
  {
    id: "flashcards",
    title: "Review flashcards",
    subtitle: "Smart spaced repetition decks",
    icon: Layers,
    tone: "bg-amber-50 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300",
  },
  {
    id: "study-planner",
    title: "Plan my week",
    subtitle: "Build a custom timetable & daily streak",
    icon: Calendar,
    tone: "bg-rose-50 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300",
  },
];

export const LandingPage: React.FC<LandingPageProps> = ({
  onGetStarted,
  onExplore,
  onOpenQuiz,
  onOpenMlTools,
  onOpenAiAssistant,
  onNavigate,
}) => {
  const go = (tab: string, fallback: () => void) => {
    if (onNavigate) onNavigate(tab);
    else fallback();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* HERO SECTION */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-10 lg:pt-12 lg:pb-14">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden shadow-xs grid grid-cols-1 lg:grid-cols-12">
          <div className="lg:col-span-7 p-7 sm:p-10 lg:p-12 flex flex-col justify-center space-y-6">
            <div className="space-y-4">
              <MediqLogo size="lg" showTagline={false} />
              <p className="text-xs font-bold uppercase tracking-widest text-teal-600 dark:text-teal-400">
                Welcome to MedIQ
              </p>
              <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-slate-900 dark:text-white leading-[1.12]">
                Your intelligent workspace for academic learning and exam success.
              </h1>
              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                Built for Secondary School, JAMB, and University students across all disciplines. Study course materials, practise with course-code CBT banks and Use of English, learn from an AI tutor, and track weak topics.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3">
              <button
                onClick={() => go("student-dashboard", onGetStarted)}
                className="px-6 py-3 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors shadow-xs"
              >
                <span>Open My Dashboard</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                onClick={() => go("quiz-engine", onOpenQuiz)}
                className="px-6 py-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
              >
                <ClipboardCheck className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                <span>Quick Practice Quiz</span>
              </button>
              <WhatsAppChannelButton variant="hero" />
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-500 dark:text-slate-400 pt-1">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-teal-600" /> Grounded textbook answers
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-teal-600" /> Printable PDF reports
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-teal-600" /> Offline quiz support
              </span>
            </div>
          </div>

          <div className="lg:col-span-5 relative min-h-[240px] lg:min-h-full bg-slate-900">
            <img
              src={heroImg}
              alt="Medical research microscope and clinical learning environment"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/15 to-transparent" />
            <div className="absolute bottom-5 left-5 right-5 text-white space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-teal-300">
                Built for Every Academic Pathway
              </p>
              <p className="text-sm font-medium text-white/95 leading-snug">
                Secondary School, JAMB Preparation, and University courses managed dynamically by code.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* QUICK LAUNCH: WHAT WOULD YOU LIKE TO DO TODAY? */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pb-12 space-y-5">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
              What would you like to do today?
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              Pick a task to jump right in—no setup required.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {QUICK_GOALS.map((goal) => {
            const Icon = goal.icon;
            return (
              <button
                key={goal.id}
                onClick={() => go(goal.id, onExplore)}
                className="group text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-400 dark:hover:border-teal-600 rounded-2xl p-5 transition-all hover:shadow-sm flex items-start gap-4"
              >
                <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${goal.tone}`}>
                  <Icon className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-teal-700 dark:group-hover:text-teal-300 transition-colors">
                      {goal.title}
                    </h3>
                    <ArrowRight className="w-4 h-4 text-slate-300 dark:text-slate-600 group-hover:text-teal-600 group-hover:translate-x-0.5 transition-all shrink-0" />
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {goal.subtitle}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 3 SIMPLE STEPS */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pb-16">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 flex flex-col justify-between">
            <div className="space-y-2.5">
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-teal-600 text-white text-xs font-bold flex items-center justify-center tabular-nums">
                  1
                </span>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">Learn Clearly</h3>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Read uploaded course materials, search academic sources, ask the AI tutor, and explore interactive labs.
              </p>
            </div>
            <button
              onClick={() => go("ai-tutor", onOpenAiAssistant)}
              className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline flex items-center gap-1 w-fit"
            >
              <BookOpen className="w-3.5 h-3.5" /> Start learning
            </button>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 flex flex-col justify-between">
            <div className="space-y-2.5">
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-sky-600 text-white text-xs font-bold flex items-center justify-center tabular-nums">
                  2
                </span>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">Practise Smarter</h3>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Take timed CBT quizzes, generate custom questions, review spaced flashcards, and join timed challenges.
              </p>
            </div>
            <button
              onClick={() => go("question-generator", onOpenQuiz)}
              className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline flex items-center gap-1 w-fit"
            >
              <Sparkles className="w-3.5 h-3.5" /> Generate practice questions
            </button>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 flex flex-col justify-between">
            <div className="space-y-2.5">
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-emerald-600 text-white text-xs font-bold flex items-center justify-center tabular-nums">
                  3
                </span>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">Improve Daily</h3>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Spot weak topics from your real quiz scores, organize personal notes, and stay consistent with a weekly plan.
              </p>
            </div>
            <button
              onClick={() => go("analytics", onOpenMlTools)}
              className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1 w-fit"
            >
              <LineChart className="w-3.5 h-3.5" /> View progress insights
            </button>
          </div>
        </div>

        {/* Subtle educational lab link */}
        <div className="mt-5 rounded-2xl bg-slate-900 dark:bg-slate-900/90 border border-slate-800 text-white p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-teal-500/20 text-teal-300 flex items-center justify-center shrink-0">
              <FlaskConical className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold">Hands-on Virtual Lab & ML Predictor</h3>
              <p className="text-xs text-slate-300 mt-0.5">
                Simulate microscopy slides, enzyme kinetics curves, and educational heart disease risk modeling.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              onClick={() => go("virtual-lab", onOpenMlTools)}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors"
            >
              Virtual Lab
            </button>
            <button
              onClick={() => go("healthcare-ai", onOpenMlTools)}
              className="px-4 py-2 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-semibold transition-colors"
            >
              Open ML Tool
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
