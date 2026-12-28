import React from "react";
import heroImg from "../assets/images/hero_medical_research_1798199633826.jpg";
import { MediqLogo } from "./MediqLogo";
import { WhatsAppChannelButton } from "./WhatsAppChannelButton";
import {
  ArrowRight,
  BookOpen,
  Brain,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  GraduationCap,
  Layers,
  LineChart,
  MessageSquare,
  Trophy,
  Users,
} from "lucide-react";

interface LandingPageProps {
  onGetStarted: () => void;
  onExplore: () => void;
  onOpenQuiz: (subject?: string, topic?: string, bankScope?: "course" | "english") => void;
  onOpenAiAssistant: () => void;
  onNavigate?: (tab: string) => void;
}

const ACADEMIC_PATHWAYS = [
  {
    id: "jamb",
    title: "JAMB / UTME",
    description:
      "Use of English, UTME subject combinations, timed CBT simulations, and performance tracking for UTME readiness.",
    actionLabel: "Start JAMB CBT",
    targetTab: "quiz-engine",
    subject: "Use of English",
    bankScope: "english" as const,
    icon: ClipboardCheck,
    tone: "bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300",
  },
  {
    id: "university",
    title: "University",
    description:
      "Organised by faculty, department, semester, and course code with course-specific question banks and CBT mocks.",
    actionLabel: "Browse Course Banks",
    targetTab: "course-library",
    icon: GraduationCap,
    tone: "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300",
  },
];

const FEATURED_EXAM_TOOLS = [
  {
    id: "quiz-engine",
    rank: "01",
    title: "CBT Examination Centre",
    subtitle:
      "Timed CBT simulations for JAMB/UTME, Use of English, and University course codes with instant marking and printable PDF reports.",
    cta: "Launch CBT Centre",
    icon: ClipboardCheck,
    featured: true,
    tone: "bg-teal-600 text-white",
  },
  {
    id: "past-questions",
    rank: "02",
    title: "Past Questions",
    subtitle:
      "Review previous examination questions organised by academic pathway, institution, subject, course code, topic, and examination year.",
    cta: "Browse Past Questions",
    icon: BookOpen,
    featured: false,
    tone: "bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300",
  },
  {
    id: "course-library",
    rank: "03",
    title: "Course Question Banks",
    subtitle:
      "Validated, strictly separated subject and course-code banks with full explanations, search filters, and Digital Library files.",
    cta: "Explore Course Banks",
    icon: GraduationCap,
    featured: false,
    tone: "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300",
  },
  {
    id: "challenges",
    rank: "04",
    title: "Challenge Arena",
    subtitle:
      "Test your speed and accuracy in timed academic sprints and competitive peer challenges with live leaderboards.",
    cta: "Enter Arena",
    icon: Trophy,
    featured: false,
    tone: "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300",
  },
];

const LEARNING_TOOLS = [
  {
    id: "flashcards",
    title: "Smart Flashcards",
    subtitle: "Spaced repetition revision decks, saved cards, and recall progress tracking.",
    icon: Layers,
    tone: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300",
  },
  {
    id: "analytics",
    title: "Performance Analytics",
    subtitle: "Real examination scores, subject breakdown, weak-topic insights, and readiness trends.",
    icon: LineChart,
    tone: "bg-violet-50 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300",
  },
  {
    id: "study-planner",
    title: "Study Planner",
    subtitle: "Weekly revision timetables, daily study goals, examination dates, and consistency streaks.",
    icon: Calendar,
    tone: "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300",
  },
  {
    id: "ai-tutor",
    title: "AI Tutor",
    subtitle: "Step-by-step academic explanations, exam question help, and voice interaction support.",
    icon: Brain,
    tone: "bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300",
  },
];

export const LandingPage: React.FC<LandingPageProps> = ({
  onGetStarted,
  onExplore,
  onOpenQuiz,
  onOpenAiAssistant,
  onNavigate,
}) => {
  const go = (tab: string, fallback?: () => void) => {
    if (onNavigate) onNavigate(tab);
    else if (fallback) fallback();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* SECTION A: HERO */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-5 pb-8 sm:pt-8 sm:pb-10 lg:pt-10 lg:pb-12">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden shadow-xs grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 p-6 sm:p-9 lg:p-11 flex flex-col justify-center space-y-5">
            <div className="space-y-3.5">
              <MediqLogo size="md" showTagline={false} />
              <p className="text-xs font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400">
                Examination Preparation &amp; CBT Platform
              </p>
              <h1 className="text-2xl sm:text-4xl lg:text-[40px] font-bold tracking-tight text-slate-900 dark:text-white leading-[1.14]">
                Prepare Smarter. Practise Confidently. Excel in Your Examinations.
              </h1>
              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                MedIQ brings together CBT practice, past questions, organised course question banks and intelligent academic learning in one platform for JAMB/UTME and University students across all disciplines.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3">
              <button
                onClick={() => go("quiz-engine", () => onOpenQuiz())}
                className="min-h-[46px] px-6 py-3 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors shadow-xs whitespace-nowrap"
              >
                <ClipboardCheck className="w-4 h-4 shrink-0" />
                <span>Start CBT Practice</span>
              </button>
              <button
                onClick={() => go("student-dashboard", onGetStarted)}
                className="min-h-[46px] px-5 py-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
              >
                <span>Open My Dashboard</span>
                <ArrowRight className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
              </button>
              <WhatsAppChannelButton variant="hero" />
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-500 dark:text-slate-400 pt-1">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-teal-600 shrink-0" /> Timed CBT simulations
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-teal-600 shrink-0" /> Printable PDF reports
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-teal-600 shrink-0" /> Offline quiz support
              </span>
            </div>
          </div>

          <div className="hidden lg:block lg:col-span-5 relative min-h-[320px] bg-slate-900">
            <img
              src={heroImg}
              alt="Academic study and CBT examination preparation workspace"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/20 to-transparent" />
            <div className="absolute bottom-6 left-6 right-6 text-white space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-teal-300">
                Built for Every Academic Pathway
              </p>
              <p className="text-sm font-medium text-white/95 leading-snug">
                JAMB/UTME and University courses organised by faculty, department, subject, and course code.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION B: EXAMINATION PATHWAYS */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pb-10 space-y-4">
        <div>
          <h2 className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white">
            Choose Your Examination Pathway
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Structured preparation for JAMB/UTME candidates and University disciplines.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {ACADEMIC_PATHWAYS.map((pathway) => {
            const Icon = pathway.icon;
            return (
              <div
                key={pathway.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${pathway.tone}`}>
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {pathway.title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {pathway.description}
                  </p>
                </div>
                <button
                  onClick={() => {
                    if (pathway.subject) {
                      onOpenQuiz(pathway.subject, "All", pathway.bankScope);
                    } else {
                      go(pathway.targetTab);
                    }
                  }}
                  className="min-h-[40px] w-fit px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/50 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:text-teal-700 dark:hover:text-teal-300 flex items-center gap-1.5 transition-colors"
                >
                  <span>{pathway.actionLabel}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* SECTION C: FEATURED EXAMINATION TOOLS */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pb-10 space-y-4">
        <div>
          <h2 className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white">
            Featured Examination Tools
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Start with full CBT simulations, explore past questions, and master course banks.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {FEATURED_EXAM_TOOLS.map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.id}
                onClick={() => go(tool.id, onExplore)}
                className={`group text-left rounded-2xl p-5 sm:p-6 transition-all flex items-start gap-4 border ${
                  tool.featured
                    ? "md:col-span-2 bg-teal-50/60 dark:bg-teal-950/25 border-teal-300 dark:border-teal-800 hover:border-teal-500"
                    : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-teal-400 dark:hover:border-teal-600"
                }`}
              >
                <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${tool.tone}`}>
                  <Icon className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white group-hover:text-teal-700 dark:group-hover:text-teal-300 transition-colors">
                      {tool.rank}. {tool.title}
                    </h3>
                    <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-teal-600 transition-colors shrink-0" />
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {tool.subtitle}
                  </p>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 dark:text-teal-400 pt-1">
                    {tool.cta}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* SECTION D: LEARNING AND IMPROVEMENT TOOLS */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pb-10 space-y-4">
        <div>
          <h2 className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white">
            Learning &amp; Improvement Tools
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Reinforce weak topics, retain key concepts, and get guided academic support.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {LEARNING_TOOLS.map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.id}
                onClick={() => go(tool.id, tool.id === "ai-tutor" ? onOpenAiAssistant : onExplore)}
                className="group text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-400 dark:hover:border-teal-600 rounded-2xl p-5 transition-all flex flex-col justify-between gap-3"
              >
                <div className="space-y-2.5">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${tool.tone}`}>
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-teal-600 dark:group-hover:text-teal-400 transition-colors">
                    {tool.title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {tool.subtitle}
                  </p>
                </div>
                <span className="text-xs font-semibold text-teal-600 dark:text-teal-400 flex items-center gap-1">
                  <span>Open</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* SECTION E: COMMUNITY */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pb-12">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5">
              <Users className="w-4 h-4" /> Academic Community
            </p>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
              Collaborate in Course Study Groups &amp; Peer Discussions
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Join topic discussions, course group chats, live study sessions, peer tutoring, and official announcements alongside your examination preparation.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              onClick={() => go("community")}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-100 text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <MessageSquare className="w-4 h-4" />
              <span>Open Community</span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
