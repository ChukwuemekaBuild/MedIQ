import React, { useMemo, useState } from "react";
import { X, Search, Brain, Heart, ArrowRight, Compass, BookOpen } from "lucide-react";
import { MOCK_SUBJECTS, MOCK_QUESTIONS } from "../data/mockData";
import { AcademicCourse, Question } from "../types";

interface SearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectTopic: (subject: string, topic: string) => void;
  onOpenMlTools: () => void;
  onOpenAiAssistant: () => void;
  onNavigate?: (tab: string) => void;
  courses?: AcademicCourse[];
  bankQuestions?: Question[];
}

const FEATURE_SHORTCUTS = [
  { tab: "community", label: "Student Community", desc: "Sessions, discussions & peer chat" },
  { tab: "study-groups", label: "Study Groups", desc: "Course-based collaborative groups" },
  { tab: "course-library", label: "Course Library", desc: "Academic courses & materials" },
  { tab: "quiz-engine", label: "CBT Quiz Engine", desc: "Timed exams & practice tests" },
  { tab: "flashcards", label: "Smart Flashcards", desc: "Spaced-repetition active recall" },
  { tab: "study-planner", label: "Study Planner", desc: "Weekly revision schedules" },
  { tab: "anatomy", label: "Anatomy Explorer", desc: "Interactive 2D organ atlas" },
  { tab: "virtual-lab", label: "Virtual Laboratory", desc: "Microscopy & enzyme kinetics" },
  { tab: "image-learning", label: "Medical Image Learning", desc: "Histology slides & AI analysis" },
  { tab: "textbooks", label: "Textbook Hub", desc: "Uploaded texts & citations" },
  { tab: "notes-resources", label: "Notes & Resources", desc: "Personal study notes library" },
  { tab: "my-uploads", label: "My Uploads", desc: "Manage uploaded study files" },
  { tab: "challenges", label: "Challenge Arena", desc: "Timed sprints & leaderboard" },
];

export const SearchModal: React.FC<SearchModalProps> = ({
  isOpen,
  onClose,
  onSelectTopic,
  onOpenMlTools,
  onOpenAiAssistant,
  onNavigate,
  courses = [],
  bankQuestions = [],
}) => {
  const [query, setQuery] = useState("");

  const q = query.trim().toLowerCase();

  const matchingTabs = useMemo(() => {
    if (!q) return [];
    return FEATURE_SHORTCUTS.filter(
      (f) => f.label.toLowerCase().includes(q) || f.desc.toLowerCase().includes(q)
    ).slice(0, 6);
  }, [q]);

  const matchingCourses = useMemo(() => {
    if (!q) return courses.slice(0, 4);
    return courses
      .filter(
        (c) =>
          c.code.toLowerCase().includes(q) ||
          c.title.toLowerCase().includes(q) ||
          (c.category || "").toLowerCase().includes(q) ||
          (c.description || "").toLowerCase().includes(q) ||
          (c.academicLevel || "").toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [courses, q]);

  const matchingSubjects = useMemo(
    () =>
      MOCK_SUBJECTS.filter(
        (s) =>
          !q ||
          s.name.toLowerCase().includes(q) ||
          s.topics.some((t) => t.toLowerCase().includes(q))
      ),
    [q]
  );

  const matchingQuestions = useMemo(() => {
    if (!q) return [];
    const pool = [...bankQuestions, ...MOCK_QUESTIONS];
    return pool
      .filter(
        (item) =>
          item.question.toLowerCase().includes(q) ||
          item.subject.toLowerCase().includes(q) ||
          item.topic.toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [bankQuestions, q]);

  if (!isOpen) return null;

  const hasResults =
    matchingTabs.length > 0 ||
    matchingCourses.length > 0 ||
    matchingSubjects.length > 0 ||
    matchingQuestions.length > 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-start justify-center pt-16 px-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Global Search"
    >
      <div
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full p-5 sm:p-6 text-slate-900 dark:text-slate-100 relative shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2 flex-1">
            <Search className="w-5 h-5 text-teal-500 shrink-0" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search courses, topics, MCQs, features, or AI tools..."
              className="w-full bg-transparent text-sm font-semibold focus:outline-hidden"
            />
          </div>
          <button
            onClick={onClose}
            aria-label="Close search"
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Quick Shortcut Buttons */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            onClick={() => {
              onOpenMlTools();
              onClose();
            }}
            className="px-3 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 font-semibold flex items-center gap-1.5"
          >
            <Heart className="w-3.5 h-3.5 fill-rose-500" /> Heart Disease ML
          </button>
          <button
            onClick={() => {
              onOpenAiAssistant();
              onClose();
            }}
            className="px-3 py-1.5 rounded-lg bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 font-semibold flex items-center gap-1.5"
          >
            <Brain className="w-3.5 h-3.5" /> AI Tutor
          </button>
          {onNavigate && (
            <button
              onClick={() => {
                onNavigate("community");
                onClose();
              }}
              className="px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-semibold flex items-center gap-1.5"
            >
              <Compass className="w-3.5 h-3.5" /> Community
            </button>
          )}
        </div>

        {/* Results List */}
        <div className="max-h-80 overflow-y-auto space-y-3 pt-2 text-xs">
          {matchingTabs.length > 0 && onNavigate && (
            <div className="space-y-2">
              <span className="font-bold uppercase text-[10px] text-slate-400">Workspace Features</span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {matchingTabs.map((f) => (
                  <button
                    key={f.tab}
                    onClick={() => {
                      onNavigate(f.tab);
                      onClose();
                    }}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 hover:border-teal-500 border border-transparent text-left transition-colors"
                  >
                    <div className="font-bold text-slate-900 dark:text-white flex items-center justify-between gap-2">
                      <span>{f.label}</span>
                      <ArrowRight className="w-3.5 h-3.5 text-teal-500 shrink-0" />
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{f.desc}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {matchingCourses.length > 0 && (
            <div className="space-y-2">
              <span className="font-bold uppercase text-[10px] text-slate-400">Courses</span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {matchingCourses.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => {
                      onSelectTopic(`${c.code} - ${c.title}`, "All");
                      onClose();
                    }}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 hover:border-teal-500 border border-transparent text-left transition-colors"
                  >
                    <div className="font-bold text-teal-600 dark:text-teal-400 flex items-center gap-1.5">
                      <BookOpen className="w-3.5 h-3.5 shrink-0" />
                      <span>{c.code}</span>
                    </div>
                    <div className="font-semibold text-slate-900 dark:text-white truncate mt-0.5">
                      {c.title}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {matchingSubjects.length > 0 && (
            <div className="space-y-2">
              <span className="font-bold uppercase text-[10px] text-slate-400">Matching Subjects & Topics</span>
              {matchingSubjects.map((s) => (
                <div key={s.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-1">
                  <div className="font-bold text-teal-600 dark:text-teal-400">{s.name}</div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {s.topics.map((t, idx) => (
                      <button
                        key={idx}
                        onClick={() => {
                          onSelectTopic(s.name, t);
                          onClose();
                        }}
                        className="px-2.5 py-1 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] hover:border-teal-500 text-slate-700 dark:text-slate-300 flex items-center gap-1"
                      >
                        <span>{t}</span>
                        <ArrowRight className="w-3 h-3 text-slate-400" />
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {matchingQuestions.length > 0 && (
            <div className="space-y-2">
              <span className="font-bold uppercase text-[10px] text-slate-400">Matching MCQs (Click to Practice)</span>
              {matchingQuestions.map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    onSelectTopic(item.subject, item.topic || "All");
                    onClose();
                  }}
                  className="w-full text-left p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 hover:border-teal-500 border border-transparent transition-colors space-y-1"
                >
                  <div className="font-semibold text-slate-900 dark:text-white flex items-start justify-between gap-2">
                    <span>{item.question}</span>
                    <ArrowRight className="w-3.5 h-3.5 text-teal-500 shrink-0 mt-0.5" />
                  </div>
                  <div className="text-[10px] text-slate-400">{item.subject} • {item.topic}</div>
                </button>
              ))}
            </div>
          )}

          {!hasResults && (
            <div className="py-8 text-center text-slate-500">
              No matches found for &ldquo;{query}&rdquo;. Try searching a course code, topic, or tool name.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
