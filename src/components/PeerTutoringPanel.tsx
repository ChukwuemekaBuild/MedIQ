import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  HandHelping,
  Loader2,
  Plus,
  Trash2,
  UserCheck,
  X,
} from "lucide-react";
import { AcademicCourse, TutorHelpRequest } from "../types";
import { useFirebase } from "../contexts/FirebaseContext";
import {
  deleteTutorHelpRequest,
  fetchTutorHelpRequests,
  makeDocId,
  saveTutorHelpRequest,
  updateTutorHelpRequest,
} from "../services/firestoreService";

interface PeerTutoringPanelProps {
  courses: AcademicCourse[];
  onOpenAuth: () => void;
}

export const PeerTutoringPanel: React.FC<PeerTutoringPanelProps> = ({
  courses,
  onOpenAuth,
}) => {
  const { firebaseUser, profile, isAdmin, isModerator } = useFirebase();
  const [requests, setRequests] = useState<TutorHelpRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [courseFilter, setCourseFilter] = useState("ALL");
  const [showForm, setShowForm] = useState(false);
  const [courseCode, setCourseCode] = useState(courses[0]?.code || "GENERAL");
  const [topic, setTopic] = useState("");
  const [details, setDetails] = useState("");
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadRequests = async (code = courseFilter) => {
    if (!firebaseUser) return;
    setLoading(true);
    setErrorMsg("");
    try {
      const list = await fetchTutorHelpRequests(code);
      setRequests(list);
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not load peer help requests.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!firebaseUser) {
      setRequests([]);
      return;
    }
    loadRequests(courseFilter);
  }, [firebaseUser, courseFilter]);

  useEffect(() => {
    if (courses.length > 0 && courseCode === "GENERAL") {
      setCourseCode(courses[0].code);
    }
  }, [courses]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return onOpenAuth();
    if (!topic.trim() || !details.trim()) return;
    setSaving(true);
    setErrorMsg("");
    setNotice("");
    try {
      const req: TutorHelpRequest = {
        id: makeDocId("help"),
        userId: firebaseUser.uid,
        userName: profile?.fullName || firebaseUser.displayName || "Student",
        courseCode: (courseCode || "GENERAL").toUpperCase(),
        topic: topic.trim(),
        details: details.trim(),
        status: "open",
        createdAt: new Date().toISOString(),
      };
      await saveTutorHelpRequest(req);
      setRequests((prev) => [req, ...prev]);
      setTopic("");
      setDetails("");
      setShowForm(false);
      setNotice("Peer help request posted.");
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to post help request.");
    } finally {
      setSaving(false);
    }
  };

  const handleClaim = async (req: TutorHelpRequest) => {
    if (!firebaseUser) return onOpenAuth();
    setErrorMsg("");
    try {
      const helperName = profile?.fullName || firebaseUser.displayName || "Peer Tutor";
      await updateTutorHelpRequest(req.id, {
        status: "claimed",
        helperId: firebaseUser.uid,
        helperName,
      });
      setRequests((prev) =>
        prev.map((x) =>
          x.id === req.id
            ? { ...x, status: "claimed", helperId: firebaseUser.uid, helperName }
            : x
        )
      );
      setNotice(`You volunteered to help with "${req.topic}".`);
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not claim this request.");
    }
  };

  const handleResolve = async (req: TutorHelpRequest) => {
    if (!firebaseUser) return onOpenAuth();
    setErrorMsg("");
    try {
      await updateTutorHelpRequest(req.id, { status: "resolved" });
      setRequests((prev) =>
        prev.map((x) => (x.id === req.id ? { ...x, status: "resolved" } : x))
      );
      setNotice("Marked as resolved.");
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not update status.");
    }
  };

  const handleDelete = async (id: string) => {
    setErrorMsg("");
    try {
      await deleteTutorHelpRequest(id);
      setRequests((prev) => prev.filter((x) => x.id !== id));
      setConfirmDeleteId(null);
      setNotice("Help request removed.");
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not delete help request.");
    }
  };

  if (!firebaseUser) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-3">
        <HandHelping className="w-8 h-8 text-teal-600 mx-auto" />
        <h3 className="text-base font-bold text-slate-900 dark:text-white">
          Peer & Volunteer Tutoring Help
        </h3>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Sign in to ask peers for help on tough course topics or volunteer to tutor classmates.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold"
        >
          Sign In to Participate
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <HandHelping className="w-4 h-4 text-teal-600" />
            Peer Tutoring Help Requests
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Request one-on-one help on a topic or volunteer to support another student.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={courseFilter}
            onChange={(e) => setCourseFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold"
          >
            <option value="ALL">All Courses</option>
            {courses.map((c) => (
              <option key={c.id} value={c.code}>
                {c.code}
              </option>
            ))}
            <option value="GENERAL">GENERAL</option>
          </select>
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold flex items-center gap-1.5"
          >
            {showForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span>{showForm ? "Cancel" : "Request Help"}</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="px-4 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-medium text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      )}
      {notice && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleCreate}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold mb-1 text-slate-600 dark:text-slate-300">Course</label>
              <select
                value={courseCode}
                onChange={(e) => setCourseCode(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.code}>
                    {c.code} — {c.title}
                  </option>
                ))}
                <option value="GENERAL">GENERAL</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block font-semibold mb-1 text-slate-600 dark:text-slate-300">Topic</label>
              <input
                required
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g. Glycolysis rate-limiting enzymes or Kirchhoff's laws"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
          </div>
          <div>
            <label className="block font-semibold mb-1 text-slate-600 dark:text-slate-300">What do you need help with?</label>
            <textarea
              required
              rows={3}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Explain where you're stuck so a peer tutor can help quickly..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-bold flex items-center gap-1.5 disabled:opacity-60"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Post Request</span>
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="py-10 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-teal-600" />
          <span>Loading peer help requests...</span>
        </div>
      ) : requests.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center text-xs text-slate-500">
          No peer help requests yet for this filter. Post one above if you need a hand!
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {requests.map((req) => {
            const isOwner = req.userId === firebaseUser.uid;
            const isHelper = req.helperId === firebaseUser.uid;
            const canDelete = isOwner || isAdmin || isModerator;
            const canResolve = (isOwner || isHelper || isAdmin || isModerator) && req.status !== "resolved";
            const canClaim = !isOwner && req.status === "open";

            return (
              <div
                key={req.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2.5 flex flex-col justify-between"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60 px-2 py-0.5 rounded">
                      {req.courseCode}
                    </span>
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                        req.status === "resolved"
                          ? "bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300"
                          : req.status === "claimed"
                          ? "bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      {req.status}
                    </span>
                  </div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">{req.topic}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-wrap">{req.details}</p>
                  <p className="text-[11px] text-slate-500">
                    Requested by <strong>{req.userName}</strong> • {new Date(req.createdAt).toLocaleDateString()}
                    {req.helperName && (
                      <>
                        {" "}
                        • Helper: <strong className="text-teal-600 dark:text-teal-400">{req.helperName}</strong>
                      </>
                    )}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  {canClaim && (
                    <button
                      type="button"
                      onClick={() => handleClaim(req)}
                      className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-[11px] font-bold flex items-center gap-1"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>Claim Request</span>
                    </button>
                  )}
                  {canResolve && (
                    <button
                      type="button"
                      onClick={() => handleResolve(req)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Mark Resolved</span>
                    </button>
                  )}
                  {canDelete && (
                    confirmDeleteId === req.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleDelete(req.id)}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-[11px] font-bold"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px]"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(req.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                        title="Delete request"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
