import React, { useMemo, useState } from "react";
import {
  AcademicCourse,
  EnglishQuestion,
  LearningMaterial,
  MaterialBookmark,
  Question,
  QuestionBookmark,
  QuizAttempt,
} from "../types";
import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  ClipboardCheck,
  Download,
  ExternalLink,
  FileText,
  GraduationCap,
  Layers,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";

interface CourseLibraryProps {
  courses: AcademicCourse[];
  questions: Question[];
  englishQuestions: EnglishQuestion[];
  materials: LearningMaterial[];
  attempts: QuizAttempt[];
  bookmarks: QuestionBookmark[];
  materialBookmarks?: MaterialBookmark[];
  isSignedIn: boolean;
  onStartCourseQuiz: (courseCode: string, courseTitle: string, topic?: string) => void;
  onStartEnglishQuiz: (topic?: string) => void;
  onRemoveBookmark?: (bookmarkId: string) => void;
  onToggleMaterialBookmark?: (mat: LearningMaterial) => void;
  onOpenAuth?: () => void;
  onNavigate?: (tab: string) => void;
}

function formatFileSize(bytes?: number) {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const CourseLibrary: React.FC<CourseLibraryProps> = ({
  courses,
  questions,
  englishQuestions,
  materials,
  attempts,
  bookmarks,
  materialBookmarks = [],
  isSignedIn,
  onStartCourseQuiz,
  onStartEnglishQuiz,
  onRemoveBookmark,
  onToggleMaterialBookmark,
  onOpenAuth,
  onNavigate,
}) => {
  const [search, setSearch] = useState("");
  const [levelFilter, setLevelFilter] = useState("All");
  const [semesterFilter, setSemesterFilter] = useState("All");
  const [activeTab, setActiveTab] = useState<"courses" | "library" | "english" | "bookmarks">("courses");
  const [selectedCourse, setSelectedCourse] = useState<AcademicCourse | null>(null);
  const [previewMaterial, setPreviewMaterial] = useState<LearningMaterial | null>(null);
  const [libSearch, setLibSearch] = useState("");
  const [libCourseFilter, setLibCourseFilter] = useState("All");
  const [libTypeFilter, setLibTypeFilter] = useState("All");

  const bookmarkedMatIds = useMemo(
    () => new Set(materialBookmarks.map((b) => b.materialId)),
    [materialBookmarks]
  );

  const publishedMaterials = useMemo(() => {
    const q = libSearch.trim().toLowerCase();
    return materials
      .filter((m) => m.isPublished)
      .filter((m) => libCourseFilter === "All" || m.courseCode.toUpperCase() === libCourseFilter)
      .filter((m) => libTypeFilter === "All" || m.materialType === libTypeFilter)
      .filter(
        (m) =>
          !q ||
          m.title.toLowerCase().includes(q) ||
          (m.description || "").toLowerCase().includes(q) ||
          (m.topic || "").toLowerCase().includes(q) ||
          m.courseCode.toLowerCase().includes(q)
      );
  }, [materials, libSearch, libCourseFilter, libTypeFilter]);

  const visibleCourses = useMemo(() => {
    return courses.filter((c) => c.isActive);
  }, [courses]);

  const levels = useMemo(() => {
    const set = new Set(visibleCourses.map((c) => c.academicLevel).filter(Boolean));
    return ["All", ...Array.from(set)];
  }, [visibleCourses]);

  const semesters = useMemo(() => {
    const set = new Set(visibleCourses.map((c) => c.semester).filter(Boolean));
    return ["All", ...Array.from(set)];
  }, [visibleCourses]);

  const filteredCourses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return visibleCourses.filter((c) => {
      if (levelFilter !== "All" && c.academicLevel !== levelFilter) return false;
      if (semesterFilter !== "All" && c.semester !== semesterFilter) return false;
      if (!q) return true;
      return (
        c.code.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        (c.description || "").toLowerCase().includes(q) ||
        (c.topics || []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [visibleCourses, search, levelFilter, semesterFilter]);

  const statsForCourse = (course: AcademicCourse) => {
    const qCount = questions.filter(
      (q) =>
        q.reviewStatus !== "archived" &&
        q.dedupStatus !== "archived_duplicate" &&
        (q.courseId === course.id ||
          (q.courseCode && q.courseCode.toUpperCase() === course.code.toUpperCase()) ||
          q.subject.toLowerCase() === course.title.toLowerCase())
    ).length;

    const mList = materials.filter(
      (m) =>
        m.isPublished &&
        (m.courseId === course.id || m.courseCode.toUpperCase() === course.code.toUpperCase())
    );

    const relatedAttempts = attempts.filter(
      (a) =>
        a.subject.toUpperCase().includes(course.code.toUpperCase()) ||
        a.subject.toLowerCase() === course.title.toLowerCase()
    );
    const avgScore =
      relatedAttempts.length > 0
        ? Math.round(
            relatedAttempts.reduce((s, a) => s + (a.scorePercentage || 0), 0) / relatedAttempts.length
          )
        : null;

    return { qCount, mList, attemptCount: relatedAttempts.length, avgScore };
  };

  const englishTopics = useMemo(() => {
    const map = new Map<string, number>();
    for (const q of englishQuestions) {
      map.set(q.topic || "General", (map.get(q.topic || "General") || 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [englishQuestions]);

  // Detail View for a Selected Course
  if (selectedCourse) {
    const st = statsForCourse(selectedCourse);
    const courseTopics = selectedCourse.topics || [];
    const safeUrl = (url: string) => (/^(\/|https?:\/\/)/i.test(url) ? url : "#");

    return (
      <div className="bg-slate-50 dark:bg-slate-950 py-6 sm:py-8 px-4 sm:px-6 lg:px-8">
        <div className="max-w-6xl mx-auto space-y-6">
          <button
            onClick={() => {
              setSelectedCourse(null);
              setPreviewMaterial(null);
            }}
            className="text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-teal-600 flex items-center gap-1.5"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Course Library</span>
          </button>

          {/* Course Hero */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400">
                <span className="font-mono">{selectedCourse.code}</span>
                <span className="text-slate-300 dark:text-slate-700">•</span>
                <span>{selectedCourse.academicLevel}</span>
                <span className="text-slate-300 dark:text-slate-700">•</span>
                <span>{selectedCourse.semester}</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                {selectedCourse.code} — {selectedCourse.title}
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {selectedCourse.description || selectedCourse.outlineSummary || "Course materials and practice question bank."}
              </p>
              <div className="flex flex-wrap items-center gap-5 pt-2 text-xs text-slate-500 tabular-nums">
                <span><strong className="text-slate-900 dark:text-white">{st.qCount}</strong> questions</span>
                <span><strong className="text-slate-900 dark:text-white">{st.mList.length}</strong> materials</span>
                <span><strong className="text-slate-900 dark:text-white">{courseTopics.length}</strong> topics</span>
                {st.avgScore !== null && (
                  <span>
                    Accuracy: <strong className="text-teal-600 dark:text-teal-400">{st.avgScore}%</strong> ({st.attemptCount} attempts)
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row lg:flex-col gap-2.5 shrink-0">
              <button
                onClick={() => onStartCourseQuiz(selectedCourse.code, selectedCourse.title, "All")}
                className="px-5 py-3 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <ClipboardCheck className="w-4 h-4" />
                <span>Start {selectedCourse.code} Quiz</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Topics List */}
            <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 h-fit">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">Course Topics</h2>
                <p className="text-xs text-slate-500 mt-0.5">Select any topic to practise focused questions.</p>
              </div>
              {courseTopics.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">No topics listed yet for this course.</p>
              ) : (
                <div className="space-y-2">
                  {courseTopics.map((topic) => (
                    <button
                      key={topic}
                      onClick={() => onStartCourseQuiz(selectedCourse.code, selectedCourse.title, topic)}
                      className="w-full text-left px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-teal-400 dark:hover:border-teal-600 hover:bg-teal-50/40 dark:hover:bg-teal-950/20 flex items-center justify-between gap-3 transition-colors group"
                    >
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">{topic}</span>
                      <span className="text-[11px] font-semibold text-teal-600 dark:text-teal-400 opacity-80 group-hover:opacity-100 shrink-0">
                        Practise →
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Materials List */}
            <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">Uploaded Learning Materials</h2>
                <p className="text-xs text-slate-500 mt-0.5">Course outlines, lecture notes, PDFs, slides, and diagrams.</p>
              </div>

              {st.mList.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-8 text-center text-xs text-slate-500 space-y-1">
                  <FileText className="w-6 h-6 mx-auto text-slate-400 mb-2" />
                  <p className="font-semibold text-slate-700 dark:text-slate-200">No learning materials published yet</p>
                  <p>Check back once your administrator uploads lecture files for {selectedCourse.code}.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {st.mList.map((mat) => {
                    const url = safeUrl(mat.fileUrl);
                    const canPreview =
                      url !== "#" &&
                      (mat.materialType === "pdf" ||
                        mat.materialType === "image" ||
                        /\.(pdf|png|jpg|jpeg|webp|gif|txt)$/i.test(mat.fileName));
                    return (
                      <div
                        key={mat.id}
                        className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400">
                            <span>{mat.materialType}</span>
                            {mat.topic && (
                              <>
                                <span className="text-slate-300 dark:text-slate-700">•</span>
                                <span className="text-slate-500">{mat.topic}</span>
                              </>
                            )}
                            {mat.fileSizeBytes ? (
                              <span className="text-slate-400 font-normal">
                                {formatFileSize(mat.fileSizeBytes)}
                              </span>
                            ) : null}
                          </div>
                          <p className="text-sm font-bold text-slate-900 dark:text-white truncate">{mat.title}</p>
                          {mat.description && (
                            <p className="text-xs text-slate-500 line-clamp-2">{mat.description}</p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {onToggleMaterialBookmark && (
                            <button
                              onClick={() => onToggleMaterialBookmark(mat)}
                              title={bookmarkedMatIds.has(mat.id) ? "Remove bookmark" : "Bookmark material"}
                              className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700"
                            >
                              <Bookmark
                                className={`w-3.5 h-3.5 ${
                                  bookmarkedMatIds.has(mat.id)
                                    ? "text-amber-500 fill-amber-500"
                                    : "text-slate-500"
                                }`}
                              />
                            </button>
                          )}
                          {canPreview && (
                            <button
                              onClick={() => setPreviewMaterial(mat)}
                              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-700"
                            >
                              Preview
                            </button>
                          )}
                          <a
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            download={mat.fileName}
                            className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold flex items-center gap-1"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Open</span>
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {previewMaterial && (
                <div className="mt-4 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden bg-white dark:bg-slate-950">
                  <div className="flex items-center justify-between px-4 py-2.5 bg-slate-100 dark:bg-slate-800 text-xs">
                    <span className="font-semibold truncate">{previewMaterial.title}</span>
                    <div className="flex items-center gap-3 shrink-0">
                      <a
                        href={safeUrl(previewMaterial.fileUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-teal-600 dark:text-teal-400 font-semibold flex items-center gap-1"
                      >
                        <ExternalLink className="w-3.5 h-3.5" /> Full view
                      </a>
                      <button
                        onClick={() => setPreviewMaterial(null)}
                        className="text-slate-500 hover:text-slate-900 dark:hover:text-white font-semibold"
                      >
                        Close
                      </button>
                    </div>
                  </div>
                  {/\.(png|jpg|jpeg|webp|gif)$/i.test(previewMaterial.fileName) ||
                  previewMaterial.materialType === "image" ? (
                    <div className="p-4 flex justify-center bg-slate-50 dark:bg-slate-900">
                      <img
                        src={safeUrl(previewMaterial.fileUrl)}
                        alt={previewMaterial.title}
                        className="max-h-96 rounded-lg object-contain"
                      />
                    </div>
                  ) : (
                    <iframe
                      title={previewMaterial.title}
                      src={safeUrl(previewMaterial.fileUrl)}
                      className="w-full h-96 border-0"
                    />
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-slate-50 dark:bg-slate-950 py-6 sm:py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
          <div className="space-y-1">
            <p className="text-xs font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400 flex items-center gap-1.5">
              <GraduationCap className="w-4 h-4" /> Academic Question Banks &amp; Library
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tracking-tight">
              Course Question Banks
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Browse active courses by code, practise independent Use of English topics, or access curated digital study materials.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0 text-xs">
            <button
              onClick={() => setActiveTab("courses")}
              className={`px-3.5 py-2 rounded-xl font-semibold transition-colors ${
                activeTab === "courses"
                  ? "bg-teal-600 text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
              }`}
            >
              Courses ({visibleCourses.length})
            </button>
            <button
              onClick={() => setActiveTab("library")}
              className={`px-3.5 py-2 rounded-xl font-semibold transition-colors ${
                activeTab === "library"
                  ? "bg-teal-600 text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
              }`}
            >
              Digital Library ({materials.filter((m) => m.isPublished).length})
            </button>
            <button
              onClick={() => setActiveTab("english")}
              className={`px-3.5 py-2 rounded-xl font-semibold transition-colors ${
                activeTab === "english"
                  ? "bg-teal-600 text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
              }`}
            >
              Use of English ({englishQuestions.length})
            </button>
            <button
              onClick={() => setActiveTab("bookmarks")}
              className={`px-3.5 py-2 rounded-xl font-semibold transition-colors flex items-center gap-1.5 ${
                activeTab === "bookmarks"
                  ? "bg-teal-600 text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" />
              <span>Saved ({bookmarks.length + materialBookmarks.length})</span>
            </button>
          </div>
        </div>

        {onNavigate && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs">
            {[
              { id: "past-questions", label: "Past Questions" },
              { id: "flashcards", label: "Smart Flashcards" },
              { id: "analytics", label: "Performance Analytics" },
              { id: "study-planner", label: "Study Planner" },
              { id: "ai-tutor", label: "AI Tutor" },
            ].map((tool) => (
              <button
                key={tool.id}
                type="button"
                onClick={() => onNavigate(tool.id)}
                className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-500 text-slate-700 dark:text-slate-200 font-semibold whitespace-nowrap shrink-0 transition-colors"
              >
                {tool.label}
              </button>
            ))}
          </div>
        )}

        {/* Official Digital Library Tab */}
        {activeTab === "library" && (
          <div className="space-y-4">
            <div className="rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/30 px-4 py-3 text-xs text-teal-900 dark:text-teal-200">
              <strong>Official Digital Library:</strong> Curated course outlines, lecture notes, slides, and reference guides published by academic administrators.
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5" />
                <input
                  type="text"
                  value={libSearch}
                  onChange={(e) => setLibSearch(e.target.value)}
                  placeholder="Search library by title, topic, description, or course code..."
                  className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
              </div>
              <select
                value={libCourseFilter}
                onChange={(e) => setLibCourseFilter(e.target.value)}
                className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
              >
                <option value="All">All Courses</option>
                {visibleCourses.map((c) => (
                  <option key={c.id} value={c.code.toUpperCase()}>
                    {c.code}
                  </option>
                ))}
              </select>
              <select
                value={libTypeFilter}
                onChange={(e) => setLibTypeFilter(e.target.value)}
                className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
              >
                <option value="All">All File Types</option>
                <option value="pdf">PDF</option>
                <option value="docx">DOCX</option>
                <option value="pptx">PPTX</option>
                <option value="image">Image</option>
                <option value="notes">Notes</option>
                <option value="outline">Outline</option>
                <option value="video">Video</option>
              </select>
            </div>

            {publishedMaterials.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-10 text-center text-xs text-slate-500">
                <FileText className="w-7 h-7 mx-auto text-slate-400 mb-2" />
                No official library materials match your filters.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {publishedMaterials.map((mat) => {
                  const url = /^(\/|https?:\/\/)/i.test(mat.fileUrl) ? mat.fileUrl : "#";
                  const saved = bookmarkedMatIds.has(mat.id);
                  return (
                    <div
                      key={mat.id}
                      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider">
                          <span className="text-teal-600 dark:text-teal-400 font-mono">
                            {mat.courseCode} • {mat.materialType}
                          </span>
                          <span className="text-slate-400 font-normal">{formatFileSize(mat.fileSizeBytes)}</span>
                        </div>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white line-clamp-2">{mat.title}</h3>
                        <p className="text-xs text-slate-500 line-clamp-2">{mat.description || mat.topic}</p>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <div className="flex items-center gap-2">
                          <a
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            download={mat.fileName}
                            className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold flex items-center gap-1"
                          >
                            <Download className="w-3.5 h-3.5" /> Open
                          </a>
                          {(mat.materialType === "pdf" || mat.materialType === "image") && (
                            <button
                              onClick={() => setPreviewMaterial(mat)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                            >
                              Preview
                            </button>
                          )}
                        </div>
                        {onToggleMaterialBookmark && (
                          <button
                            onClick={() => onToggleMaterialBookmark(mat)}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700"
                            title={saved ? "Remove bookmark" : "Bookmark material"}
                          >
                            <Bookmark
                              className={`w-3.5 h-3.5 ${saved ? "text-amber-500 fill-amber-500" : "text-slate-400"}`}
                            />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {previewMaterial && (
              <div className="mt-4 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden bg-white dark:bg-slate-950">
                <div className="flex items-center justify-between px-4 py-2.5 bg-slate-100 dark:bg-slate-800 text-xs">
                  <span className="font-semibold truncate">{previewMaterial.title}</span>
                  <button
                    onClick={() => setPreviewMaterial(null)}
                    className="text-slate-500 hover:text-slate-900 dark:hover:text-white font-semibold"
                  >
                    Close
                  </button>
                </div>
                {previewMaterial.materialType === "image" ? (
                  <img
                    src={previewMaterial.fileUrl}
                    alt={previewMaterial.title}
                    className="max-h-96 mx-auto object-contain p-4"
                  />
                ) : (
                  <iframe
                    title={previewMaterial.title}
                    src={previewMaterial.fileUrl}
                    className="w-full h-96 border-0"
                  />
                )}
              </div>
            )}
          </div>
        )}

        {/* Courses Tab */}
        {activeTab === "courses" && (
          <div className="space-y-5">
            {!isSignedIn && (
              <div className="p-4 rounded-2xl bg-teal-50/80 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <p className="text-teal-900 dark:text-teal-200">
                  <strong>Sign in to view all live courses and uploaded materials.</strong> Your quiz history, bookmarks, and progress will sync automatically.
                </p>
                {onOpenAuth && (
                  <button
                    onClick={onOpenAuth}
                    className="px-4 py-1.5 rounded-lg bg-teal-600 text-white font-semibold shrink-0"
                  >
                    Sign In
                  </button>
                )}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by course code (e.g. BIO101, MTH101) or title..."
                  className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
              </div>
              <select
                value={levelFilter}
                onChange={(e) => setLevelFilter(e.target.value)}
                className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
              >
                {levels.map((lv) => (
                  <option key={lv} value={lv}>
                    {lv === "All" ? "All Levels" : lv}
                  </option>
                ))}
              </select>
              <select
                value={semesterFilter}
                onChange={(e) => setSemesterFilter(e.target.value)}
                className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
              >
                {semesters.map((sm) => (
                  <option key={sm} value={sm}>
                    {sm === "All" ? "All Semesters" : sm}
                  </option>
                ))}
              </select>
            </div>

            {filteredCourses.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-12 text-center space-y-2">
                <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
                <h3 className="text-sm font-bold text-slate-800 dark:text-white">
                  {visibleCourses.length === 0 ? "No active courses published yet" : "No courses match your search"}
                </h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  {visibleCourses.length === 0
                    ? "Administrators can initialize the starter 100 Level catalogue (BIO101, CHE101, MTH101, GST111, PHY101, COS101) or create custom courses inside the Admin Portal."
                    : "Try clearing the search query or switching your level and semester filters."}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {filteredCourses.map((course) => {
                  const st = statsForCourse(course);
                  return (
                    <div
                      key={course.id}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-400 dark:hover:border-teal-600 rounded-2xl p-5 flex flex-col justify-between gap-4 transition-all hover:shadow-sm"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
                          <span className="font-mono text-teal-600 dark:text-teal-400 tracking-wide">
                            {course.code}
                          </span>
                          <span className="text-slate-400 font-medium">{course.academicLevel}</span>
                        </div>
                        <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                          {course.title}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                          {course.description || "Structured course topics, study resources, and practice tests."}
                        </p>
                      </div>

                      <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                          <span>{st.qCount} Qs • {st.mList.length} files</span>
                          <span>{st.avgScore !== null ? `${st.avgScore}% avg` : course.semester}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => setSelectedCourse(course)}
                            className="flex-1 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold"
                          >
                            Open Course
                          </button>
                          <button
                            onClick={() => onStartCourseQuiz(course.code, course.title, "All")}
                            className="flex-1 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold"
                          >
                            Practise
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Independent Use of English Bank */}
        {activeTab === "english" && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div className="space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" /> Independent Question Bank
                </p>
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">Use of English</h2>
                <p className="text-xs text-slate-500">
                  Separate English bank covering comprehension, lexis and structure, grammar, oral English, synonyms, antonyms, register, and idioms.
                </p>
              </div>
              <button
                onClick={() => onStartEnglishQuiz("All")}
                className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold shrink-0"
              >
                Start Full English Practice
              </button>
            </div>

            {englishTopics.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-10 text-center space-y-2 text-xs text-slate-500">
                <Layers className="w-7 h-7 mx-auto text-slate-400" />
                <p className="font-semibold text-slate-700 dark:text-slate-200">
                  No published Use of English questions yet
                </p>
                <p>Administrators can upload English questions via the independent English Question Bank tab.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {englishTopics.map(([topic, count]) => (
                  <button
                    key={topic}
                    onClick={() => onStartEnglishQuiz(topic)}
                    className="text-left p-4 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-teal-400 dark:hover:border-teal-600 bg-slate-50/60 dark:bg-slate-800/40 flex items-center justify-between gap-2 transition-colors"
                  >
                    <div>
                      <p className="text-xs font-bold text-slate-900 dark:text-white">{topic}</p>
                      <p className="text-[11px] text-slate-500 tabular-nums">{count} question{count === 1 ? "" : "s"}</p>
                    </div>
                    <span className="text-xs font-semibold text-teal-600 dark:text-teal-400">Practise →</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Saved Bookmarks Tab */}
        {activeTab === "bookmarks" && (
          <div className="space-y-6">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Bookmarked Library Materials ({materialBookmarks.length})</h2>
                <p className="text-xs text-slate-500 mt-0.5">Official Digital Library files you saved for quick access.</p>
              </div>
              {materialBookmarks.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-700 rounded-xl">
                  <FileText className="w-6 h-6 mx-auto text-slate-400 mb-2" />
                  No bookmarked library materials yet. Save any file from the Digital Library tab.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {materialBookmarks.map((mb) => {
                    const matObj = materials.find((m) => m.id === mb.materialId);
                    const safeHref = /^(\/|https?:\/\/)/i.test(mb.fileUrl) ? mb.fileUrl : "#";
                    return (
                      <div
                        key={mb.id}
                        className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0 space-y-1">
                          <span className="font-mono font-bold text-teal-600 dark:text-teal-400 text-[10px] uppercase">
                            {mb.courseCode} • {mb.materialType}
                          </span>
                          <p className="text-sm font-bold text-slate-900 dark:text-white truncate">{mb.title}</p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <a
                            href={safeHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-semibold flex items-center gap-1"
                          >
                            <Download className="w-3.5 h-3.5" /> Open
                          </a>
                          {onToggleMaterialBookmark && matObj && (
                            <button
                              onClick={() => onToggleMaterialBookmark(matObj)}
                              className="p-1.5 text-slate-400 hover:text-rose-600"
                              title="Remove material bookmark"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Bookmarked Questions ({bookmarks.length})</h2>
                <p className="text-xs text-slate-500 mt-0.5">Review difficult questions you saved during practice or exams.</p>
              </div>
              {bookmarks.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-700 rounded-xl">
                  <Bookmark className="w-6 h-6 mx-auto text-slate-400 mb-2" />
                  No bookmarked questions yet. Click the bookmark button on any question inside the CBT Engine to save it here.
                </div>
              ) : (
                <div className="space-y-3">
                  {bookmarks.map((bm) => (
                    <div
                      key={bm.id}
                      className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-teal-600 dark:text-teal-400">
                          {bm.bankScope === "english" ? "Use of English" : bm.courseCode || bm.subject} • {bm.topic}
                        </span>
                        {onRemoveBookmark && (
                          <button
                            onClick={() => onRemoveBookmark(bm.id)}
                            className="p-1 text-slate-400 hover:text-rose-600"
                            title="Remove bookmark"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">{bm.questionPreview}</p>
                      <p className="text-slate-600 dark:text-slate-300">
                        Answer: <strong className="font-mono text-emerald-600 dark:text-emerald-400">{bm.correctAnswer}</strong>
                        {bm.explanation ? ` — ${bm.explanation}` : ""}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
