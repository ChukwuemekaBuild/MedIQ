import React, { useEffect, useState } from "react";
import { AcademicCategory, UserProfile } from "../types";
import { ACADEMIC_CATEGORIES, ACADEMIC_LEVELS, SEMESTERS } from "../data/initialCourses";
import { X, User, CheckCircle2, AlertCircle, Loader2 } from "lucide-react";

interface UserProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserProfile;
  onUpdateProfile: (updated: UserProfile) => void | Promise<void>;
}

export const UserProfileModal: React.FC<UserProfileModalProps> = ({
  isOpen,
  onClose,
  user,
  onUpdateProfile,
}) => {
  const [fullName, setFullName] = useState(user.fullName);
  const normalizeCategory = (cat?: string): AcademicCategory =>
    cat === "JAMB Preparation" ? "JAMB Preparation" : "University";
  const normalizeLevel = (lvl?: string): string =>
    ACADEMIC_LEVELS.includes((lvl || "") as any) ? (lvl as string) : "100 Level";

  const [academicCategory, setAcademicCategory] = useState<AcademicCategory>(
    normalizeCategory(user.academicCategory)
  );
  const [institution, setInstitution] = useState(user.institution || "");
  const [faculty, setFaculty] = useState(user.faculty || "");
  const [department, setDepartment] = useState(user.department || "");
  const [levelOrYear, setLevelOrYear] = useState(user.levelOrYear || "100 Level");
  const [semester, setSemester] = useState(user.semester || "First Semester");
  const [bio, setBio] = useState(user.bio || "");
  const [coursesInterestText, setCoursesInterestText] = useState((user.coursesOfInterest || []).join(", "));
  const [showBio, setShowBio] = useState(user.profilePrivacy?.showBio ?? true);
  const [showCourses, setShowCourses] = useState(user.profilePrivacy?.showCourses ?? true);
  const [showStats, setShowStats] = useState(user.profilePrivacy?.showStats ?? true);
  const [successMsg, setSuccessMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setFullName(user.fullName);
      setAcademicCategory(normalizeCategory(user.academicCategory));
      setInstitution(user.institution || "");
      setFaculty(user.faculty || "");
      setDepartment(user.department || "");
      setLevelOrYear(normalizeLevel(user.levelOrYear));
      setSemester(user.semester || "First Semester");
      setBio(user.bio || "");
      setCoursesInterestText((user.coursesOfInterest || []).join(", "));
      setShowBio(user.profilePrivacy?.showBio ?? true);
      setShowCourses(user.profilePrivacy?.showCourses ?? true);
      setShowStats(user.profilePrivacy?.showStats ?? true);
    }
  }, [isOpen, user]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");
    setSaving(true);
    try {
      await onUpdateProfile({
        ...user,
        fullName: fullName.trim() || user.fullName,
        academicCategory,
        institution: institution.trim(),
        faculty: faculty.trim(),
        department: department.trim(),
        levelOrYear,
        semester,
        bio: bio.trim().slice(0, 300),
        coursesOfInterest: coursesInterestText
          .split(",")
          .map((c) => c.trim().toUpperCase())
          .filter(Boolean)
          .slice(0, 12),
        profilePrivacy: { showBio, showCourses, showStats },
      });
      setSuccessMsg("Profile details updated successfully!");
      setTimeout(() => setSuccessMsg(""), 2500);
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not save profile changes. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const isUniversity = academicCategory === "University";

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 text-slate-900 dark:text-slate-100 relative shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
          <h2 className="text-base font-bold flex items-center gap-2">
            <User className="w-5 h-5 text-teal-500" /> Academic Profile Settings
          </h2>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs font-semibold flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold mb-1">Full Name</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
          </div>

          <div>
            <label className="block font-semibold mb-1">Email Address</label>
            <div className="flex items-center gap-2">
              <input
                type="email"
                disabled
                value={user.email}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 text-slate-500 cursor-not-allowed"
              />
              {user.isEmailVerified && (
                <span className="px-2 py-1 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400 text-[10px] font-bold shrink-0">
                  Verified
                </span>
              )}
            </div>
          </div>

          <div>
            <label className="block font-semibold mb-1">Learning Category</label>
            <select
              value={academicCategory}
              onChange={(e) => setAcademicCategory(e.target.value as AcademicCategory)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-medium"
            >
              {ACADEMIC_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-semibold mb-1">Institution / University</label>
            <input
              type="text"
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
              placeholder="e.g. University of Lagos, Ahmadu Bello University"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
          </div>

          {isUniversity && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Faculty (Optional)</label>
                <input
                  type="text"
                  value={faculty}
                  onChange={(e) => setFaculty(e.target.value)}
                  placeholder="e.g. Science, Engineering, Arts"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Department (Optional)</label>
                <input
                  type="text"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  placeholder="e.g. Computer Science, Biology"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">Academic Level</label>
              <select
                value={levelOrYear}
                onChange={(e) => setLevelOrYear(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                {ACADEMIC_LEVELS.map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {lvl}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Semester</label>
              <select
                value={semester}
                onChange={(e) => setSemester(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                {SEMESTERS.map((sem) => (
                  <option key={sem} value={sem}>
                    {sem}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block font-semibold mb-1">Academic Bio (Community Profile)</label>
            <textarea
              rows={2}
              maxLength={300}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Short intro about your study goals..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
          </div>

          <div>
            <label className="block font-semibold mb-1">Courses of Interest (comma-separated codes)</label>
            <input
              type="text"
              value={coursesInterestText}
              onChange={(e) => setCoursesInterestText(e.target.value)}
              placeholder="e.g. BIO101, MTH101, COS101"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-3 space-y-1.5">
            <div className="font-bold text-slate-700 dark:text-slate-200">Community Profile Privacy</div>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={showBio} onChange={(e) => setShowBio(e.target.checked)} />
              <span>Show my academic bio to peers</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={showCourses} onChange={(e) => setShowCourses(e.target.checked)} />
              <span>Show my courses of interest</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={showStats} onChange={(e) => setShowStats(e.target.checked)} />
              <span>Show my helpful answer stats</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white font-bold text-xs shadow-md transition-all flex items-center justify-center gap-2"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{saving ? "Saving..." : "Save Changes"}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
