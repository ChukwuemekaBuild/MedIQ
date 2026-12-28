import React, { useMemo, useState } from "react";
import { AcademicCourse, LearningMaterial, Question } from "../../types";
import { ACADEMIC_CATEGORIES, ACADEMIC_LEVELS, SEMESTERS } from "../../data/initialCourses";
import {
  deleteCourse,
  logAdminAction,
  makeDocId,
  saveCourse,
  seedInitial100LevelCourses,
  toggleCourseActive,
} from "../../services/firestoreService";
import {
  AlertTriangle,
  Edit,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";

interface CourseManagementPanelProps {
  courses: AcademicCourse[];
  questions: Question[];
  materials: LearningMaterial[];
  adminUid: string;
  adminEmail?: string;
  onCoursesChange: (courses: AcademicCourse[]) => void;
  onFlash: (type: "ok" | "err", text: string) => void;
  onSyncGlobal?: () => void;
}

export const CourseManagementPanel: React.FC<CourseManagementPanelProps> = ({
  courses,
  questions,
  materials,
  adminUid,
  adminEmail,
  onCoursesChange,
  onFlash,
  onSyncGlobal,
}) => {
  const [search, setSearch] = useState("");
  const [levelFilter, setLevelFilter] = useState("All");
  const [semesterFilter, setSemesterFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);

  // Add / Edit form
  const [editing, setEditing] = useState<AcademicCourse | null>(null);
  const [code, setCode] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [academicLevel, setAcademicLevel] = useState<string>("100 Level");
  const [semester, setSemester] = useState<string>("First Semester");
  const [category, setCategory] = useState<string>("University");
  const [outlineSummary, setOutlineSummary] = useState("");
  const [topicsInput, setTopicsInput] = useState("");
  const [isActive, setIsActive] = useState(true);

  // Delete confirmation modal
  const [pendingDelete, setPendingDelete] = useState<AcademicCourse | null>(null);

  const resetForm = () => {
    setEditing(null);
    setCode("");
    setTitle("");
    setDescription("");
    setAcademicLevel("100 Level");
    setSemester("First Semester");
    setCategory("University");
    setOutlineSummary("");
    setTopicsInput("");
    setIsActive(true);
  };

  const startEdit = (course: AcademicCourse) => {
    setEditing(course);
    setCode(course.code);
    setTitle(course.title);
    setDescription(course.description || "");
    setAcademicLevel(course.academicLevel || "100 Level");
    setSemester(course.semester || "First Semester");
    setCategory(course.category || "University");
    setOutlineSummary(course.outlineSummary || "");
    setTopicsInput((course.topics || []).join(", "));
    setIsActive(course.isActive);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const countDeps = (course: AcademicCourse) => {
    const qCount = questions.filter(
      (q) =>
        q.courseId === course.id ||
        (q.courseCode && q.courseCode.toUpperCase() === course.code.toUpperCase())
    ).length;
    const mCount = materials.filter(
      (m) => m.courseId === course.id || m.courseCode.toUpperCase() === course.code.toUpperCase()
    ).length;
    return { qCount, mCount };
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = code.trim().toUpperCase();
    const cleanTitle = title.trim();
    if (!cleanCode || !cleanTitle) {
      onFlash("err", "Course code and course title are required.");
      return;
    }

    const dup = courses.find(
      (c) => c.code.toUpperCase() === cleanCode && c.id !== editing?.id
    );
    if (dup) {
      onFlash("err", `Course code "${cleanCode}" already exists (${dup.title}).`);
      return;
    }

    setSaving(true);
    const parsedTopics = topicsInput
      .split(/[,;\n]/)
      .map((t) => t.trim())
      .filter(Boolean);

    const record: AcademicCourse = {
      id: editing?.id || makeDocId("course"),
      code: cleanCode,
      title: cleanTitle,
      description: description.trim(),
      academicLevel,
      semester,
      category,
      outlineSummary: outlineSummary.trim(),
      topics: parsedTopics,
      isActive,
      createdBy: editing?.createdBy || adminUid,
      createdAt: editing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    try {
      await saveCourse(record, adminUid);
      await logAdminAction(
        adminUid,
        adminEmail,
        editing ? "EDIT_COURSE" : "CREATE_COURSE",
        `${record.code} - ${record.title}`
      );
      const next = editing
        ? courses.map((c) => (c.id === record.id ? record : c))
        : [...courses, record];
      next.sort((a, b) => a.code.localeCompare(b.code));
      onCoursesChange(next);
      onSyncGlobal?.();
      onFlash("ok", editing ? `Updated course ${record.code}.` : `Added course ${record.code} — ${record.title}.`);
      resetForm();
    } catch (err: any) {
      onFlash("err", err?.message || "Failed to save course.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (course: AcademicCourse) => {
    try {
      const nextVal = !course.isActive;
      await toggleCourseActive(course.id, nextVal);
      await logAdminAction(
        adminUid,
        adminEmail,
        nextVal ? "ACTIVATE_COURSE" : "DEACTIVATE_COURSE",
        course.code
      );
      onCoursesChange(courses.map((c) => (c.id === course.id ? { ...c, isActive: nextVal } : c)));
      onSyncGlobal?.();
      onFlash(
        "ok",
        nextVal
          ? `${course.code} is now active and visible to students.`
          : `${course.code} deactivated. Existing questions and materials are preserved.`
      );
    } catch (err: any) {
      onFlash("err", err?.message || "Could not update course status.");
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    try {
      await deleteCourse(pendingDelete.id);
      await logAdminAction(adminUid, adminEmail, "DELETE_COURSE", pendingDelete.code);
      onCoursesChange(courses.filter((c) => c.id !== pendingDelete.id));
      onSyncGlobal?.();
      onFlash(
        "ok",
        `Deleted course ${pendingDelete.code}. Historical attempt records remain intact.`
      );
      setPendingDelete(null);
    } catch (err: any) {
      onFlash("err", err?.message || "Failed to delete course.");
    }
  };

  const handleSeedStarters = async () => {
    setSeeding(true);
    try {
      const added = await seedInitial100LevelCourses(adminUid);
      if (added.length === 0) {
        onFlash("ok", "All 6 starter 100 Level courses (BIO101, CHE101, MTH101, GST111, PHY101, COS101) already exist.");
      } else {
        await logAdminAction(
          adminUid,
          adminEmail,
          "SEED_STARTER_COURSES",
          added.map((c) => c.code).join(", ")
        );
        const merged = [...courses, ...added].sort((a, b) => a.code.localeCompare(b.code));
        onCoursesChange(merged);
        onSyncGlobal?.();
        onFlash("ok", `Added ${added.length} starter 100 Level course(s): ${added.map((c) => c.code).join(", ")}.`);
      }
    } catch (err: any) {
      onFlash("err", err?.message || "Failed to initialize starter courses.");
    } finally {
      setSeeding(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return courses.filter((c) => {
      if (levelFilter !== "All" && c.academicLevel !== levelFilter) return false;
      if (semesterFilter !== "All" && c.semester !== semesterFilter) return false;
      if (statusFilter === "active" && !c.isActive) return false;
      if (statusFilter === "inactive" && c.isActive) return false;
      if (!q) return true;
      return (
        c.code.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        (c.topics || []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [courses, search, levelFilter, semesterFilter, statusFilter]);

  return (
    <div className="space-y-6 text-xs">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Course Editor Form */}
        <form
          onSubmit={handleSave}
          className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3.5 h-fit"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Plus className="w-4 h-4 text-teal-600" />
              {editing ? `Edit Course: ${editing.code}` : "Add New Course"}
            </h2>
            {editing && (
              <button
                type="button"
                onClick={resetForm}
                className="text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center gap-1"
              >
                <X className="w-3.5 h-3.5" /> Cancel
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Course Code *</label>
              <input
                required
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="e.g. BIO101"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono uppercase"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Academic Level</label>
              <select
                value={academicLevel}
                onChange={(e) => setAcademicLevel(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                {ACADEMIC_LEVELS.map((lv) => (
                  <option key={lv} value={lv}>{lv}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Course Title *</label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. General Biology"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Semester</label>
              <select
                value={semester}
                onChange={(e) => setSemester(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                {SEMESTERS.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                {ACADEMIC_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Description</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Brief overview of what students will learn..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Topics & Subtopics (comma-separated)
            </label>
            <textarea
              rows={2}
              value={topicsInput}
              onChange={(e) => setTopicsInput(e.target.value)}
              placeholder="Cell Structure, Genetics, Ecology..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Course Outline Summary</label>
            <textarea
              rows={2}
              value={outlineSummary}
              onChange={(e) => setOutlineSummary(e.target.value)}
              placeholder="Key modules and learning outcomes..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
          </div>

          <label className="flex items-center gap-2 font-semibold cursor-pointer">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
            <span>Active (visible to students in Course Library)</span>
          </label>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white font-semibold flex items-center justify-center gap-2"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{editing ? "Save Course Changes" : "Create Course"}</span>
          </button>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={seeding}
              onClick={handleSeedStarters}
              className="w-full py-2 rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/30 text-teal-700 dark:text-teal-300 font-semibold flex items-center justify-center gap-1.5 hover:bg-teal-100 dark:hover:bg-teal-950/60"
            >
              {seeding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              <span>Initialize Starter 100L Catalogue</span>
            </button>
            <p className="text-[10px] text-slate-500 mt-1.5 text-center">
              Adds BIO101, CHE101, MTH101, GST111, PHY101, COS101 if missing.
            </p>
          </div>
        </form>

        {/* Course Directory Table */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search code, title, or topic..."
                className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <select
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            >
              <option value="All">All Levels</option>
              {ACADEMIC_LEVELS.map((lv) => (
                <option key={lv} value={lv}>{lv}</option>
              ))}
            </select>
            <select
              value={semesterFilter}
              onChange={(e) => setSemesterFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            >
              <option value="All">All Semesters</option>
              {SEMESTERS.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            >
              <option value="all">All Status</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>

          {filtered.length === 0 ? (
            <div className="p-10 text-center text-slate-500 border border-dashed border-slate-200 dark:border-slate-700 rounded-xl">
              No courses found. Create a course on the left or initialize the starter 100 Level catalogue.
            </div>
          ) : (
            <div className="space-y-2.5">
              {filtered.map((course) => {
                const deps = countDeps(course);
                return (
                  <div
                    key={course.id}
                    className={`p-4 rounded-xl border transition-colors ${
                      course.isActive
                        ? "border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/30"
                        : "border-amber-200 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20"
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-teal-700 dark:text-teal-300">
                            {course.code}
                          </span>
                          <span className="font-bold text-slate-900 dark:text-white text-sm">
                            {course.title}
                          </span>
                          <span
                            className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                              course.isActive
                                ? "bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300"
                                : "bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300"
                            }`}
                          >
                            {course.isActive ? "Active" : "Hidden"}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500">
                          {course.academicLevel} • {course.semester} • {course.category}
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                          <strong>{deps.qCount}</strong> question{deps.qCount === 1 ? "" : "s"} •{" "}
                          <strong>{deps.mCount}</strong> material{deps.mCount === 1 ? "" : "s"} •{" "}
                          <strong>{(course.topics || []).length}</strong> topic{(course.topics || []).length === 1 ? "" : "s"}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => startEdit(course)}
                          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                          title="Edit course"
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleToggleActive(course)}
                          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                          title={course.isActive ? "Deactivate (hide from students)" : "Activate (show to students)"}
                        >
                          {course.isActive ? <EyeOff className="w-3.5 h-3.5 text-amber-600" /> : <Eye className="w-3.5 h-3.5 text-emerald-600" />}
                        </button>
                        <button
                          onClick={() => setPendingDelete(course)}
                          className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 hover:bg-rose-100"
                          title="Delete course"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Delete Confirmation Modal with Dependency Check */}
      {pendingDelete && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center gap-3 text-rose-600 dark:text-rose-400">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h3 className="text-base font-bold">Delete {pendingDelete.code} — {pendingDelete.title}?</h3>
            </div>
            {(() => {
              const deps = countDeps(pendingDelete);
              return (
                <div className="text-xs text-slate-600 dark:text-slate-300 space-y-2 leading-relaxed">
                  <p>
                    This course currently has <strong>{deps.qCount} linked question(s)</strong> and{" "}
                    <strong>{deps.mCount} uploaded material(s)</strong>.
                  </p>
                  <p>
                    Deleting removes the course from the catalogue while preserving existing question records, materials, and student quiz histories so no academic data is silently wiped. If you only want to hide it from students, cancel and choose <strong>Deactivate</strong> instead.
                  </p>
                </div>
              );
            })()}
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                onClick={() => setPendingDelete(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
