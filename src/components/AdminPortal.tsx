import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AcademicCourse,
  AcademicResource,
  AiProviderConfig,
  Announcement,
  AuditLog,
  ChallengeRecord,
  EnglishQuestion,
  JambConfig,
  LearningMaterial,
  PlatformConfig,
  Question,
  QuestionDifficulty,
  ReviewStatus,
  TextbookRecord,
  UploadHistoryRecord,
  UserProfile,
} from "../types";
import { DEFAULT_JAMB_CONFIG } from "../data/mockData";
import { ACADEMIC_CATEGORIES, ACADEMIC_LEVELS, SEMESTERS } from "../data/initialCourses";
import { useFirebase } from "../contexts/FirebaseContext";
import {
  adminDeleteUserRecord,
  adminSetUserRestricted,
  adminUpdateUserRole,
  deleteBankQuestion,
  deleteChallenge,
  deleteResource,
  deleteTextbook,
  fetchAdminChallengeSubmissions,
  fetchAdminDiscussionsCount,
  fetchAdminQuizAttempts,
  fetchAdminStudyGroupsCount,
  fetchAiProviderConfig,
  fetchAiUsageLogs,
  fetchAllUsersForAdmin,
  fetchAuditLogs,
  fetchBankQuestions,
  fetchChallenges,
  fetchCourses,
  fetchEnglishQuestions,
  fetchMaterials,
  fetchResources,
  fetchTextbooks,
  fetchUploadHistory,
  logAdminAction,
  makeDocId,
  saveAiProviderConfig,
  saveBankQuestion,
  saveChallenge,
  saveResource,
  saveTextbook,
  updateTextbookStatus,
} from "../services/firestoreService";
import { normalizeQuestionText } from "../utils/questionImport";
import { CourseManagementPanel } from "./admin/CourseManagementPanel";
import { EnglishQuestionBankPanel } from "./admin/EnglishQuestionBankPanel";
import { MaterialsManagementPanel } from "./admin/MaterialsManagementPanel";
import { BulkQuestionImportPanel } from "./admin/BulkQuestionImportPanel";
import { ModerationPanel } from "./admin/ModerationPanel";
import { AiProviderManagementPanel } from "./admin/AiProviderManagementPanel";
import {
  Activity,
  AlertCircle,
  Archive,
  Award,
  BarChart3,
  BookMarked,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  CopyCheck,
  Cpu,
  Edit,
  Eye,
  FileText,
  GraduationCap,
  ImagePlus,
  LayoutDashboard,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
  XCircle,
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

interface AdminPortalProps {
  user?: UserProfile | null;
  jambConfig?: JambConfig;
  onUpdateJambConfig?: (config: JambConfig) => void;
  onPlatformConfigUpdated?: (cfg: PlatformConfig) => void;
  onAnnouncementsUpdated?: (anns: Announcement[]) => void;
  onReturnToDashboard?: () => void;
  onOpenAuth?: () => void;
  onQuestionsUpdated?: () => void;
}

type AdminSection =
  | "overview"
  | "courses"
  | "questions"
  | "english"
  | "materials"
  | "students"
  | "exams"
  | "moderation"
  | "analytics"
  | "ai-content"
  | "ai-providers"
  | "settings";

export const AdminPortal: React.FC<AdminPortalProps> = ({
  user,
  jambConfig = DEFAULT_JAMB_CONFIG,
  onUpdateJambConfig,
  onPlatformConfigUpdated,
  onAnnouncementsUpdated,
  onReturnToDashboard,
  onOpenAuth,
  onQuestionsUpdated,
}) => {
  const { firebaseUser, isAdmin, isSuperAdmin, isModerator, authReady } = useFirebase();
  const [section, setSection] = useState<AdminSection>(isAdmin ? "overview" : "moderation");
  const [loading, setLoading] = useState(false);

  // Feedback banner
  const [banner, setBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const flash = (type: "ok" | "err", text: string) => {
    setBanner({ type, text });
    if (type === "ok") {
      window.setTimeout(() => setBanner((b) => (b?.text === text ? null : b)), 5000);
    }
  };

  // Persistent Firestore Data
  const [courses, setCourses] = useState<AcademicCourse[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [englishQuestions, setEnglishQuestions] = useState<EnglishQuestion[]>([]);
  const [materials, setMaterials] = useState<LearningMaterial[]>([]);
  const [uploadHistory, setUploadHistory] = useState<UploadHistoryRecord[]>([]);
  const [textbooks, setTextbooks] = useState<TextbookRecord[]>([]);
  const [resources, setResources] = useState<AcademicResource[]>([]);
  const [challenges, setChallenges] = useState<ChallengeRecord[]>([]);
  const [allUsers, setAllUsers] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [usageLogs, setUsageLogs] = useState<any[]>([]);
  const [adminQuizAttempts, setAdminQuizAttempts] = useState<any[]>([]);
  const [adminChallengeSubs, setAdminChallengeSubs] = useState<any[]>([]);
  const [groupsCount, setGroupsCount] = useState<number>(0);
  const [discussionsCount, setDiscussionsCount] = useState<number>(0);
  const [storageStats, setStorageStats] = useState<{
    materials: { fileCount: number; totalBytes: number };
    studentUploads: { fileCount: number; totalBytes: number };
    sharedUploads: { fileCount: number; totalBytes: number };
    totalFiles: number;
    totalBytes: number;
    totalMB: number;
    aiCacheEntries: number;
    activeInFlightAI: number;
    checkedAt: string;
  } | null>(null);
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(null);

  // Question Bank sub-tabs & pagination
  const [qSubTab, setQSubTab] = useState<"list" | "add" | "bulk" | "duplicates">("list");
  const [qSearch, setQSearch] = useState("");
  const [qCourseFilter, setQCourseFilter] = useState("All");
  const [qStatusFilter, setQStatusFilter] = useState<ReviewStatus | "all">("all");
  const [qPage, setQPage] = useState(1);
  const qPageSize = 25;
  const [previewQ, setPreviewQ] = useState<Question | null>(null);
  const [confirmDeleteQId, setConfirmDeleteQId] = useState<string | null>(null);

  // Manual Question Add/Edit Form
  const [editingQ, setEditingQ] = useState<Question | null>(null);
  const [fCourseId, setFCourseId] = useState("");
  const [fTopic, setFTopic] = useState("");
  const [fDifficulty, setFDifficulty] = useState<QuestionDifficulty>("Medium");
  const [fLevel, setFLevel] = useState("100 Level");
  const [fSemester, setFSemester] = useState("First Semester");
  const [fCategory, setFCategory] = useState("University");
  const [fStatus, setFStatus] = useState<ReviewStatus>("published");
  const [fQuestion, setFQuestion] = useState("");
  const [fOptA, setFOptA] = useState("");
  const [fOptB, setFOptB] = useState("");
  const [fOptC, setFOptC] = useState("");
  const [fOptD, setFOptD] = useState("");
  const [fCorrect, setFCorrect] = useState("A");
  const [fExplanation, setFExplanation] = useState("");
  const [fDiagramUrl, setFDiagramUrl] = useState("");
  const [uploadingDiagram, setUploadingDiagram] = useState(false);

  // AI Content (Textbooks + Review Queue)
  const [aiSubTab, setAiSubTab] = useState<"review" | "textbooks">("review");
  const [reviewFilter, setReviewFilter] = useState<ReviewStatus | "all">("pending");
  const [tbTitle, setTbTitle] = useState("");
  const [tbAuthor, setTbAuthor] = useState("");
  const [tbSubject, setTbSubject] = useState("");
  const [tbCourse, setTbCourse] = useState("");
  const [tbFile, setTbFile] = useState<File | null>(null);
  const [jobState, setJobState] = useState<{ id: string; status: string; progress: number; message: string } | null>(null);
  const pollRef = useRef<number | null>(null);

  // Resources & Challenges
  const [editingResId, setEditingResId] = useState<string | null>(null);
  const [confirmDeleteResId, setConfirmDeleteResId] = useState<string | null>(null);
  const [rTitle, setRTitle] = useState("");
  const [rSubject, setRSubject] = useState("");
  const [rType, setRType] = useState<AcademicResource["resourceType"]>("guide");
  const [rDesc, setRDesc] = useState("");
  const [rUrl, setRUrl] = useState("");

  const [editingChallengeId, setEditingChallengeId] = useState<string | null>(null);
  const [confirmDeleteChallengeId, setConfirmDeleteChallengeId] = useState<string | null>(null);
  const [cTitle, setCTitle] = useState("");
  const [cDescription, setCDescription] = useState("");
  const [cSubject, setCSubject] = useState("Mixed");
  const [cCadence, setCCadence] = useState<ChallengeRecord["cadence"]>("daily");
  const [cStatus, setCStatus] = useState<NonNullable<ChallengeRecord["status"]>>("active");
  const [cDifficulty, setCDifficulty] = useState("Medium");
  const [cQuestionCount, setCQuestionCount] = useState(10);
  const [cXpReward, setCXpReward] = useState(100);
  const [cDurationMin, setCDurationMin] = useState(5);

  const [editingTbId, setEditingTbId] = useState<string | null>(null);
  const [editTbTitle, setEditTbTitle] = useState("");
  const [editTbAuthor, setEditTbAuthor] = useState("");
  const [editTbSubject, setEditTbSubject] = useState("");
  const [editTbCourse, setEditTbCourse] = useState("");
  const [confirmDeleteTbId, setConfirmDeleteTbId] = useState<string | null>(null);

  // Exam Settings
  const [cfgYear, setCfgYear] = useState<number>(jambConfig.examYear);
  const [cfgDate, setCfgDate] = useState<string>(jambConfig.examDateIso.slice(0, 16));
  const [cfgTargetDefault, setCfgTargetDefault] = useState<number>(jambConfig.targetScoreDefault);
  const [cfgNegMark, setCfgNegMark] = useState<number>(jambConfig.negativeMarkingPenalty ?? 0);
  const [cfgPassPct, setCfgPassPct] = useState<number>(jambConfig.passingScorePercent ?? 50);
  const [cfgDurationMin, setCfgDurationMin] = useState<number>(jambConfig.defaultDurationMinutes ?? 30);
  const [cfgDefaultCount, setCfgDefaultCount] = useState<number>(jambConfig.defaultQuestionCount ?? 20);
  const [cfgInstructions, setCfgInstructions] = useState<string>(jambConfig.examInstructions || "");
  const [cfgExplanationTiming, setCfgExplanationTiming] = useState<"immediate" | "after_submit" | "hidden">(
    jambConfig.explanationTiming || "after_submit"
  );
  const [cfgShowAnswers, setCfgShowAnswers] = useState<boolean>(jambConfig.showAnswersAfterSubmit ?? true);
  const [cfgRandomize, setCfgRandomize] = useState<boolean>(jambConfig.randomizeOrder ?? true);
  const [cfgRandomizeOpts, setCfgRandomizeOpts] = useState<boolean>(jambConfig.randomizeOptions ?? true);
  const [cfgAnnounce1, setCfgAnnounce1] = useState<string>(jambConfig.announcements[0] || "");
  const [cfgAnnounce2, setCfgAnnounce2] = useState<string>(jambConfig.announcements[1] || "");

  // AI Provider Config & Live Server Usage
  const [providerStatus, setProviderStatus] = useState<
    Record<
      string,
      {
        label?: string;
        configured: boolean;
        defaultModel?: string;
        routineModel?: string;
        reasoningModel?: string;
        fallbackModel?: string;
        primaryCoolingDown?: boolean;
        flashLiteCoolingDown?: boolean;
        searchGrounding?: boolean;
      }
    >
  >({});
  const [approvedModels, setApprovedModels] = useState<
    { id: string; label: string; tier: string; notes: string }[]
  >([
    {
      id: "gemini-3.5-flash-lite",
      label: "Gemini 3.5 Flash-Lite",
      tier: "routine",
      notes: "Preferred for routine high-volume operations (questions, flashcards, summaries).",
    },
    {
      id: "gemini-helium",
      label: "Gemini Helium",
      tier: "reasoning",
      notes: "Preferred for advanced reasoning, tutoring, research, and multimodal analysis.",
    },
  ]);
  const [aiCfg, setAiCfg] = useState<AiProviderConfig>({
    defaultModel: "gemini-3.5-flash-lite",
    routineModel: "gemini-3.5-flash-lite",
    reasoningModel: "gemini-helium",
    tutorModel: "gemini-helium",
    exploreModel: "gemini-helium",
    textbookModel: "gemini-helium",
    questionGenModel: "gemini-3.5-flash-lite",
    dailyLimitPerUser: 60,
    enableExternalSearch: true,
  });
  const [serverAiUsage, setServerAiUsage] = useState<any>(null);
  const [loadingAiUsage, setLoadingAiUsage] = useState(false);
  const [savingAiConfig, setSavingAiConfig] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [confirmClearCache, setConfirmClearCache] = useState(false);

  const loadProviderStatus = async () => {
    try {
      const r = await fetch("/api/ai/providers/status");
      const json = await r.json();
      if (json?.providers) setProviderStatus(json.providers);
      if (Array.isArray(json?.approvedModels) && json.approvedModels.length > 0) {
        setApprovedModels(json.approvedModels);
      }
    } catch {
      // ignore transient status errors
    }
  };

  const loadServerAiUsage = async () => {
    if (!firebaseUser || !isAdmin) return;
    setLoadingAiUsage(true);
    try {
      const idToken = await firebaseUser.getIdToken();
      const r = await fetch("/api/admin/ai-usage", {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const json = await r.json();
      if (r.ok && json?.success && json?.usage) {
        setServerAiUsage(json.usage);
      }
    } catch {
      // ignore if temporarily unreachable
    } finally {
      setLoadingAiUsage(false);
    }
  };

  const loadAdminData = async () => {
    if (!firebaseUser || (!isAdmin && !isModerator)) return;
    setLoading(true);
    try {
      if (!isAdmin && isModerator) {
        const dbCourses = await fetchCourses(true).catch(() => []);
        setCourses(dbCourses);
        setSection("moderation");
        return;
      }
      const [
        dbCourses,
        dbQs,
        dbEng,
        dbMats,
        dbHist,
        dbTbs,
        dbRes,
        dbCh,
        dbCfg,
        dbUsers,
        dbAudit,
        dbUsage,
        dbAttempts,
        dbChallengeSubs,
        dbGroupsCnt,
        dbDiscCnt,
      ] = await Promise.all([
        fetchCourses(true).catch(() => []),
        fetchBankQuestions(true, 1000).catch(() => []),
        fetchEnglishQuestions(true, 1000).catch(() => []),
        fetchMaterials(true).catch(() => []),
        fetchUploadHistory().catch(() => []),
        fetchTextbooks(true).catch(() => []),
        fetchResources().catch(() => []),
        fetchChallenges(true).catch(() => []),
        fetchAiProviderConfig().catch(() => null),
        fetchAllUsersForAdmin().catch(() => []),
        fetchAuditLogs().catch(() => []),
        fetchAiUsageLogs().catch(() => []),
        fetchAdminQuizAttempts(200).catch(() => []),
        fetchAdminChallengeSubmissions(200).catch(() => []),
        fetchAdminStudyGroupsCount().catch(() => 0),
        fetchAdminDiscussionsCount().catch(() => 0),
      ]);
      setCourses(dbCourses);
      if (dbCourses.length > 0 && !fCourseId) setFCourseId(dbCourses[0].id);
      setQuestions(dbQs);
      setEnglishQuestions(dbEng);
      setMaterials(dbMats);
      setUploadHistory(dbHist);
      setTextbooks(dbTbs);
      setResources(dbRes);
      setChallenges(dbCh);
      if (dbCfg) setAiCfg(dbCfg);
      setAllUsers(dbUsers);
      setAuditLogs(dbAudit);
      setUsageLogs(dbUsage);
      setAdminQuizAttempts(dbAttempts);
      setAdminChallengeSubs(dbChallengeSubs);
      setGroupsCount(dbGroupsCnt);
      setDiscussionsCount(dbDiscCnt);
      fetch("/api/admin/storage-stats")
        .then((r) => r.json())
        .then((json) => {
          if (json?.success && json?.storage) setStorageStats(json.storage);
        })
        .catch(() => {});
    } catch (err: any) {
      flash("err", err?.message || "Failed to load admin records.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProviderStatus();
  }, []);

  useEffect(() => {
    if (firebaseUser && isAdmin) {
      loadServerAiUsage();
    }
  }, [firebaseUser, isAdmin, section]);

  useEffect(() => {
    loadAdminData();
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, [firebaseUser, isAdmin, isModerator]);

  // Strict RBAC gate
  if (authReady && !isAdmin && !isModerator) {
    return (
      <div className="min-h-[70vh] bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-rose-100 dark:bg-rose-950 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">Staff Access Required</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            {firebaseUser
              ? `Signed in as ${user?.email || firebaseUser.email}. Only authorized administrators or moderators can access this portal.`
              : "Please sign in with an authorized administrator or moderator Google account to access this console."}
          </p>
          <div className="flex flex-col gap-2">
            {!firebaseUser && onOpenAuth && (
              <button
                onClick={onOpenAuth}
                className="w-full py-2.5 bg-teal-600 hover:bg-teal-500 text-white font-semibold text-xs rounded-xl"
              >
                Sign In with Google
              </button>
            )}
            <button
              onClick={onReturnToDashboard}
              className="w-full py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-semibold text-xs rounded-xl"
            >
              Return to Dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Question CRUD Helpers
  const resetQForm = () => {
    setEditingQ(null);
    setFTopic("");
    setFDifficulty("Medium");
    setFStatus("published");
    setFQuestion("");
    setFOptA("");
    setFOptB("");
    setFOptC("");
    setFOptD("");
    setFCorrect("A");
    setFExplanation("");
    setFDiagramUrl("");
  };

  const startEditQ = (q: Question) => {
    setEditingQ(q);
    setFCourseId(q.courseId || courses.find((c) => c.code === q.courseCode)?.id || courses[0]?.id || "");
    setFTopic(q.topic || "");
    setFDifficulty(q.difficulty || "Medium");
    setFLevel(q.academicLevel || "100 Level");
    setFSemester(q.semester || "First Semester");
    setFCategory(q.examCategory || "University");
    setFStatus(q.reviewStatus || "published");
    setFQuestion(q.question);
    setFOptA(q.option_a);
    setFOptB(q.option_b);
    setFOptC(q.option_c);
    setFOptD(q.option_d);
    setFCorrect(q.correct_answer);
    setFExplanation(q.explanation || "");
    setFDiagramUrl(q.diagramUrl || "");
    setSection("questions");
    setQSubTab("add");
  };

  const handleDiagramUpload = async (file: File) => {
    setUploadingDiagram(true);
    try {
      const fd = new FormData();
      fd.append("image", file);
      const res = await fetch("/api/questions/upload-image", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Upload failed.");
      setFDiagramUrl(json.fileUrl);
      flash("ok", "Question diagram uploaded.");
    } catch (err: any) {
      flash("err", err?.message || "Failed to upload diagram.");
    } finally {
      setUploadingDiagram(false);
    }
  };

  const handleSaveQ = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fQuestion.trim() || !firebaseUser) return;
    const course = courses.find((c) => c.id === fCourseId);
    const saved: Question = {
      id: editingQ?.id || makeDocId("q"),
      question: fQuestion.trim(),
      questionType: "mcq",
      option_a: fOptA.trim(),
      option_b: fOptB.trim(),
      option_c: fOptC.trim(),
      option_d: fOptD.trim(),
      correct_answer: fCorrect.trim().toUpperCase(),
      subject: course ? course.title : editingQ?.subject || "General",
      courseId: course?.id || editingQ?.courseId || "",
      courseCode: course?.code || editingQ?.courseCode || "",
      courseTitle: course?.title || editingQ?.courseTitle || "",
      topic: fTopic.trim() || "General",
      difficulty: fDifficulty,
      academicLevel: course?.academicLevel || fLevel,
      semester: course?.semester || fSemester,
      examCategory: fCategory,
      explanation: fExplanation.trim(),
      diagramUrl: fDiagramUrl || undefined,
      sourceClassification: editingQ?.sourceClassification || "VERIFIED",
      reviewStatus: fStatus,
      source: editingQ?.source || {
        title: course ? `${course.code} Question Bank` : "MedIQ Bank",
        author: user?.fullName || "Administrator",
        reference: fTopic.trim() || "Manual Entry",
      },
      createdBy: editingQ?.createdBy || firebaseUser.uid,
      createdAt: editingQ?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    try {
      await saveBankQuestion(saved, firebaseUser.uid);
      await logAdminAction(
        firebaseUser.uid,
        firebaseUser.email || undefined,
        editingQ ? "EDIT_QUESTION" : "CREATE_QUESTION",
        `${saved.courseCode || saved.subject}: ${saved.id}`
      );
      setQuestions((prev) =>
        prev.some((x) => x.id === saved.id)
          ? prev.map((x) => (x.id === saved.id ? saved : x))
          : [saved, ...prev]
      );
      onQuestionsUpdated?.();
      resetQForm();
      setQSubTab("list");
      flash("ok", editingQ ? "Question updated in database." : "Question saved to database.");
    } catch (err: any) {
      flash("err", err?.message || "Failed to save question.");
    }
  };

  const handleDeleteQ = async (id: string) => {
    try {
      await deleteBankQuestion(id);
      if (firebaseUser) {
        await logAdminAction(firebaseUser.uid, firebaseUser.email || undefined, "DELETE_QUESTION", id);
      }
      setQuestions((prev) => prev.filter((q) => q.id !== id));
      onQuestionsUpdated?.();
      flash("ok", "Question removed.");
    } catch (err: any) {
      flash("err", err?.message || "Could not delete question.");
    }
  };

  const handleStatusQ = async (q: Question, status: ReviewStatus) => {
    if (!firebaseUser) return;
    const updated = { ...q, reviewStatus: status, updatedAt: new Date().toISOString() };
    try {
      await saveBankQuestion(updated, firebaseUser.uid);
      await logAdminAction(firebaseUser.uid, firebaseUser.email || undefined, `Q_${status.toUpperCase()}`, q.id);
      setQuestions((prev) => prev.map((x) => (x.id === q.id ? updated : x)));
      onQuestionsUpdated?.();
      flash("ok", `Question marked as ${status}.`);
    } catch (err: any) {
      flash("err", err?.message || "Failed to update status.");
    }
  };

  // Textbook upload handler (fixed contentBase64 key matching server.ts!)
  const handleTextbookUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tbFile || !firebaseUser) {
      flash("err", "Please select a PDF, DOCX, PPTX, or TXT file.");
      return;
    }
    const ext = tbFile.name.split(".").pop()?.toLowerCase() || "";
    if (!["pdf", "docx", "pptx", "txt"].includes(ext)) {
      flash("err", "Unsupported format. Upload PDF, DOCX, PPTX, or TXT.");
      return;
    }
    setJobState({ id: "", status: "uploading", progress: 10, message: "Reading textbook file..." });
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const res = String(reader.result || "");
          resolve(res.includes(",") ? res.split(",")[1] : res);
        };
        reader.onerror = () => reject(new Error("Could not read file."));
        reader.readAsDataURL(tbFile);
      });
      const resp = await fetch("/api/textbooks/process", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: tbTitle.trim() || tbFile.name.replace(/\.[^.]+$/, ""),
          author: tbAuthor.trim() || "Academic Author",
          subject: tbSubject.trim() || "General",
          course: tbCourse.trim() || tbSubject.trim() || "General",
          fileName: tbFile.name,
          fileType: ext,
          contentBase64: base64,
        }),
      });
      const json = await resp.json();
      if (!resp.ok || !json.success || !json.jobId) {
        throw new Error(json.error || "Failed to start textbook analysis.");
      }
      const jobId = json.jobId;
      setJobState({ id: jobId, status: "processing", progress: 25, message: "Queued for AI extraction..." });
      if (pollRef.current) window.clearInterval(pollRef.current);
      pollRef.current = window.setInterval(async () => {
        try {
          const pollResp = await fetch(`/api/textbooks/status/${jobId}`);
          const pollJson = await pollResp.json();
          const job = pollJson?.job;
          if (!job) return;
          setJobState({ id: jobId, status: job.status, progress: job.progress || 50, message: job.message || "Processing..." });
          if (job.status === "completed" && job.result) {
            if (pollRef.current) window.clearInterval(pollRef.current);
            const tbId = makeDocId("tb");
            const rec: TextbookRecord = {
              id: tbId,
              title: job.result.title,
              author: job.result.author,
              subject: job.result.subject,
              course: job.result.course,
              fileName: job.result.fileName,
              fileType: job.result.fileType,
              status: "ready",
              summary: job.result.summary || "",
              chapterCount: (job.result.chapters || []).length,
              extractedQuestionCount: (job.result.generatedQuestions || []).length,
              keyDefinitions: job.result.keyDefinitions || [],
              uploadedBy: firebaseUser.uid,
              createdAt: new Date().toISOString(),
            };
            await saveTextbook(rec, job.result.chapters || []);
            for (const gq of job.result.generatedQuestions || []) {
              await saveBankQuestion({ ...gq, textbookId: tbId, reviewStatus: "pending" }, firebaseUser.uid);
            }
            await logAdminAction(firebaseUser.uid, firebaseUser.email || undefined, "UPLOAD_TEXTBOOK", rec.title);
            setTextbooks((prev) => [rec, ...prev]);
            setQuestions((prev) => [
              ...(job.result.generatedQuestions || []).map((q: Question) => ({ ...q, textbookId: tbId })),
              ...prev,
            ]);
            setTbTitle("");
            setTbAuthor("");
            setTbFile(null);
            onQuestionsUpdated?.();
            flash("ok", `Indexed "${rec.title}" (${rec.chapterCount} chapters, ${rec.extractedQuestionCount} pending questions).`);
          } else if (job.status === "failed") {
            if (pollRef.current) window.clearInterval(pollRef.current);
            flash("err", job.error || "Textbook processing failed.");
          }
        } catch (err: any) {
          if (pollRef.current) window.clearInterval(pollRef.current);
          flash("err", err?.message || "Lost connection to processing job.");
        }
      }, 2500);
    } catch (err: any) {
      setJobState(null);
      flash("err", err?.message || "Upload failed.");
    }
  };

  // Filtered Questions + Duplicate Detection
  const filteredQuestions = useMemo(() => {
    const s = qSearch.trim().toLowerCase();
    return questions.filter((q) => {
      if (qCourseFilter !== "All" && q.courseId !== qCourseFilter && q.courseCode !== qCourseFilter && q.subject !== qCourseFilter) return false;
      if (qStatusFilter !== "all" && (q.reviewStatus || "published") !== qStatusFilter) return false;
      if (!s) return true;
      return (
        q.question.toLowerCase().includes(s) ||
        (q.courseCode || "").toLowerCase().includes(s) ||
        (q.topic || "").toLowerCase().includes(s) ||
        (q.subject || "").toLowerCase().includes(s)
      );
    });
  }, [questions, qSearch, qCourseFilter, qStatusFilter]);

  const duplicateGroups = useMemo(() => {
    const map = new Map<string, Question[]>();
    for (const q of questions) {
      const fp = normalizeQuestionText(q.question);
      if (!fp) continue;
      const list = map.get(fp) || [];
      list.push(q);
      map.set(fp, list);
    }
    return Array.from(map.values()).filter((g) => g.length > 1);
  }, [questions]);

  const qTotalPages = Math.max(1, Math.ceil(filteredQuestions.length / qPageSize));
  const qPageItems = filteredQuestions.slice((qPage - 1) * qPageSize, qPage * qPageSize);

  const pendingCount = questions.filter((q) => (q.reviewStatus || "published") === "pending").length;
  const reviewList = questions.filter((q) =>
    reviewFilter === "all" ? true : (q.reviewStatus || "published") === reviewFilter
  );

  // Analytics Chart Data
  const courseChartData = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of courses) map.set(c.code, 0);
    for (const q of questions) {
      const key = q.courseCode || q.subject || "Other";
      map.set(key, (map.get(key) || 0) + 1);
    }
    map.set("ENG (Sep.)", englishQuestions.length);
    return Array.from(map.entries())
      .map(([name, count]) => ({ name: name.slice(0, 12), count }))
      .slice(0, 12);
  }, [courses, questions, englishQuestions]);

  // Navigation strictly scoped by role (Admin sees all; Moderator sees Moderation & Announcements only)
  const ALL_NAV_ITEMS: { id: AdminSection; label: string; icon: React.ReactNode; badge?: number; adminOnly?: boolean }[] = [
    { id: "overview", label: "Dashboard Overview", icon: <LayoutDashboard className="w-4 h-4" />, adminOnly: true },
    { id: "courses", label: "Course Management", icon: <GraduationCap className="w-4 h-4" />, badge: courses.length, adminOnly: true },
    { id: "questions", label: "Question Bank", icon: <ClipboardCheck className="w-4 h-4" />, badge: questions.length, adminOnly: true },
    { id: "english", label: "English Question Bank", icon: <BookMarked className="w-4 h-4" />, badge: englishQuestions.length, adminOnly: true },
    { id: "materials", label: "Digital Library", icon: <FileText className="w-4 h-4" />, badge: materials.length, adminOnly: true },
    { id: "students", label: "Student Management", icon: <Users className="w-4 h-4" />, badge: allUsers.length, adminOnly: true },
    { id: "exams", label: "Examination Management", icon: <Award className="w-4 h-4" />, adminOnly: true },
    { id: "moderation", label: "Moderation & Policies", icon: <ShieldCheck className="w-4 h-4" /> },
    { id: "analytics", label: "Performance Analytics", icon: <BarChart3 className="w-4 h-4" />, adminOnly: true },
    { id: "ai-content", label: "AI Content Management", icon: <BookOpen className="w-4 h-4" />, badge: pendingCount || undefined, adminOnly: true },
    { id: "ai-providers", label: "AI Provider Management", icon: <Cpu className="w-4 h-4" />, adminOnly: true },
    { id: "settings", label: "System Settings", icon: <Settings className="w-4 h-4" />, adminOnly: true },
  ];
  const NAV_ITEMS = isAdmin ? ALL_NAV_ITEMS : ALL_NAV_ITEMS.filter((item) => !item.adminOnly);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 py-6 sm:py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" /> Administration Console
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tracking-tight mt-1">
              MedIQ Academic Control Center
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              Manage courses, course question banks, independent English questions, persistent materials, students, exams, and AI tools without editing source code.
            </p>
          </div>
          {loading && (
            <div className="flex items-center gap-1.5 text-xs text-teal-600 font-semibold">
              <Loader2 className="w-4 h-4 animate-spin" /> Syncing database...
            </div>
          )}
        </div>

        {banner && (
          <div
            className={`p-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
              banner.type === "ok"
                ? "bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300"
                : "bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300"
            }`}
          >
            <div className="flex items-center gap-2">
              {banner.type === "ok" ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
              <span>{banner.text}</span>
            </div>
            <button onClick={() => setBanner(null)} className="opacity-70 hover:opacity-100">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* 10-Section Admin Navigation Rail */}
          <aside className="lg:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-2.5 lg:sticky lg:top-20">
            <nav className="flex lg:flex-col gap-1 overflow-x-auto no-scrollbar">
              {NAV_ITEMS.map((item) => {
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => setSection(item.id)}
                    className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? "bg-teal-600 text-white"
                        : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      {item.icon}
                      <span>{item.label}</span>
                    </span>
                    {item.badge !== undefined && (
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md tabular-nums ${
                          active ? "bg-white/20 text-white" : "bg-slate-100 dark:bg-slate-800 text-slate-500"
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* Active Section Workspace */}
          <div className="lg:col-span-9 min-w-0 space-y-6">
            {/* 1. DASHBOARD OVERVIEW */}
            {section === "overview" && (
              <div className="space-y-5">
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                  {[
                    { label: "Active Courses", val: courses.filter((c) => c.isActive).length, sub: `${courses.length} total`, tab: "courses" as AdminSection },
                    { label: "Course Questions", val: questions.length, sub: `${pendingCount} pending`, tab: "questions" as AdminSection },
                    { label: "English Questions", val: englishQuestions.length, sub: "Independent bank", tab: "english" as AdminSection },
                    { label: "Materials", val: materials.length, sub: "Persistent files", tab: "materials" as AdminSection },
                    { label: "Indexed Textbooks", val: textbooks.length, sub: "AI analyzed", tab: "ai-content" as AdminSection },
                    { label: "Registered Users", val: allUsers.length, sub: "Accounts", tab: "students" as AdminSection },
                    { label: "Duplicates Found", val: duplicateGroups.length, sub: "Needs check", tab: "questions" as AdminSection },
                    { label: "Bulk Imports", val: uploadHistory.length, sub: "Audit records", tab: "questions" as AdminSection },
                  ].map((kpi) => (
                    <button
                      key={kpi.label}
                      onClick={() => setSection(kpi.tab)}
                      className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-400 rounded-2xl p-4 space-y-1 transition-colors"
                    >
                      <span className="text-[11px] font-medium text-slate-500 block">{kpi.label}</span>
                      <span className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums block">{kpi.val}</span>
                      <span className="text-[10px] text-teal-600 dark:text-teal-400 font-semibold">{kpi.sub}</span>
                    </button>
                  ))}
                </div>

                {courses.length === 0 && (
                  <div className="bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
                    <div>
                      <h3 className="text-sm font-bold text-teal-900 dark:text-teal-200">
                        Start Your Dynamic Course Catalogue
                      </h3>
                      <p className="text-teal-800/80 dark:text-teal-300/80 mt-0.5">
                        No courses are saved yet. Open Course Management to initialize BIO101, CHE101, MTH101, GST111, PHY101, and COS101 — or create your own unlimited courses.
                      </p>
                    </div>
                    <button
                      onClick={() => setSection("courses")}
                      className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-semibold shrink-0 flex items-center gap-1.5"
                    >
                      <Sparkles className="w-4 h-4" /> Open Course Management
                    </button>
                  </div>
                )}

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 text-xs">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">Quick Administrative Actions</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <button onClick={() => setSection("courses")} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-teal-400 text-left font-semibold flex items-center gap-2">
                      <GraduationCap className="w-4 h-4 text-teal-600" /> Manage Courses
                    </button>
                    <button onClick={() => { setSection("questions"); setQSubTab("bulk"); }} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-teal-400 text-left font-semibold flex items-center gap-2">
                      <Upload className="w-4 h-4 text-teal-600" /> Import Course Qs
                    </button>
                    <button onClick={() => setSection("english")} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-sky-400 text-left font-semibold flex items-center gap-2">
                      <BookMarked className="w-4 h-4 text-sky-600" /> Upload English Qs
                    </button>
                    <button onClick={() => setSection("materials")} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-teal-400 text-left font-semibold flex items-center gap-2">
                      <FileText className="w-4 h-4 text-teal-600" /> Upload Materials
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* 2. COURSE MANAGEMENT */}
            {section === "courses" && firebaseUser && (
              <CourseManagementPanel
                courses={courses}
                questions={questions}
                materials={materials}
                adminUid={firebaseUser.uid}
                adminEmail={firebaseUser.email || undefined}
                onCoursesChange={setCourses}
                onFlash={flash}
                onSyncGlobal={onQuestionsUpdated}
              />
            )}

            {/* 3. QUESTION BANK */}
            {section === "questions" && firebaseUser && (
              <div className="space-y-4 text-xs">
                <div className="flex flex-wrap gap-2">
                  {[
                    { id: "list", label: `Manage Bank (${questions.length})` },
                    { id: "add", label: editingQ ? "Edit Question" : "Add Question Manually" },
                    { id: "bulk", label: "Bulk Import (CSV / XLSX / JSON)" },
                    { id: "duplicates", label: `Duplicates (${duplicateGroups.length})` },
                  ].map((t) => (
                    <button
                      key={t.id}
                      onClick={() => {
                        if (t.id === "add" && qSubTab !== "add") resetQForm();
                        setQSubTab(t.id as any);
                      }}
                      className={`px-3.5 py-2 rounded-xl border font-semibold ${
                        qSubTab === t.id
                          ? "bg-teal-600 text-white border-teal-600"
                          : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {qSubTab === "list" && (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <div className="relative flex-1">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2" />
                        <input
                          value={qSearch}
                          onChange={(e) => { setQSearch(e.target.value); setQPage(1); }}
                          placeholder="Search course code, topic, or question..."
                          className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                        />
                      </div>
                      <select
                        value={qCourseFilter}
                        onChange={(e) => { setQCourseFilter(e.target.value); setQPage(1); }}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                      >
                        <option value="All">All Courses</option>
                        {courses.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.title}</option>)}
                      </select>
                      <select
                        value={qStatusFilter}
                        onChange={(e) => { setQStatusFilter(e.target.value as any); setQPage(1); }}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                      >
                        <option value="all">All Status</option>
                        <option value="published">Published</option>
                        <option value="draft">Draft</option>
                        <option value="pending">Pending</option>
                        <option value="archived">Archived</option>
                      </select>
                    </div>

                    {qPageItems.length === 0 ? (
                      <p className="py-10 text-center text-slate-500">
                        No course questions found. Add manually or import CSV/XLSX/JSON files.
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left">
                          <thead className="bg-slate-50 dark:bg-slate-800/70 uppercase text-[10px] text-slate-500">
                            <tr>
                              <th className="p-3">Course / Topic</th>
                              <th className="p-3">Question</th>
                              <th className="p-3">Ans</th>
                              <th className="p-3">Status</th>
                              <th className="p-3 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {qPageItems.map((q) => (
                              <tr key={q.id}>
                                <td className="p-3 whitespace-nowrap">
                                  <div className="font-mono font-bold text-teal-600 dark:text-teal-400">
                                    {q.courseCode || q.subject}
                                  </div>
                                  <div className="text-[10px] text-slate-500 truncate max-w-[140px]">{q.topic}</div>
                                </td>
                                <td className="p-3 max-w-md truncate font-medium text-slate-900 dark:text-white">{q.question}</td>
                                <td className="p-3 font-mono font-bold text-emerald-600">{q.correct_answer}</td>
                                <td className="p-3 uppercase text-[10px] font-bold text-slate-500">{q.reviewStatus || "published"}</td>
                                <td className="p-3 text-right space-x-1 whitespace-nowrap">
                                  <button onClick={() => setPreviewQ(q)} className="p-1.5 rounded bg-slate-100 dark:bg-slate-800" title="Preview">
                                    <Eye className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    onClick={() => handleStatusQ(q, q.reviewStatus === "published" ? "draft" : "published")}
                                    className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-[10px] font-semibold"
                                  >
                                    {q.reviewStatus === "published" ? "Unpublish" : "Publish"}
                                  </button>
                                  <button onClick={() => startEditQ(q)} className="p-1.5 rounded bg-slate-100 dark:bg-slate-800" title="Edit">
                                    <Edit className="w-3.5 h-3.5" />
                                  </button>
                                  {confirmDeleteQId === q.id ? (
                                    <span className="inline-flex items-center gap-1">
                                      <button
                                        onClick={async () => {
                                          setConfirmDeleteQId(null);
                                          await handleDeleteQ(q.id);
                                        }}
                                        className="px-2 py-1 rounded bg-rose-600 text-white text-[10px] font-bold"
                                      >
                                        Confirm
                                      </button>
                                      <button
                                        onClick={() => setConfirmDeleteQId(null)}
                                        className="px-2 py-1 rounded bg-slate-200 dark:bg-slate-700 text-[10px] font-bold"
                                      >
                                        Cancel
                                      </button>
                                    </span>
                                  ) : (
                                    <button onClick={() => setConfirmDeleteQId(q.id)} className="p-1.5 rounded bg-rose-50 dark:bg-rose-950/60 text-rose-600" title="Delete">
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {qTotalPages > 1 && (
                      <div className="flex items-center justify-between pt-2 text-[11px] text-slate-500">
                        <span>Page {qPage} of {qTotalPages} ({filteredQuestions.length} total)</span>
                        <div className="flex gap-2">
                          <button disabled={qPage <= 1} onClick={() => setQPage((p) => p - 1)} className="px-3 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40">Prev</button>
                          <button disabled={qPage >= qTotalPages} onClick={() => setQPage((p) => p + 1)} className="px-3 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40">Next</button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {qSubTab === "add" && (
                  <form onSubmit={handleSaveQ} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
                    <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <Plus className="w-4 h-4 text-teal-600" />
                      {editingQ ? "Edit Question" : "Add Course Question"}
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <select value={fCourseId} onChange={(e) => setFCourseId(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                        {courses.length === 0 && <option value="">General (no courses yet)</option>}
                        {courses.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.title}</option>)}
                      </select>
                      <input required value={fTopic} onChange={(e) => setFTopic(e.target.value)} placeholder="Topic / Unit" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                      <select value={fDifficulty} onChange={(e) => setFDifficulty(e.target.value as QuestionDifficulty)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                        <option value="Easy">Easy</option>
                        <option value="Medium">Medium</option>
                        <option value="Intermediate">Intermediate</option>
                        <option value="Hard">Hard</option>
                        <option value="Advanced">Advanced</option>
                      </select>
                      <select value={fLevel} onChange={(e) => setFLevel(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                        {ACADEMIC_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
                      </select>
                      <select value={fSemester} onChange={(e) => setFSemester(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                        {SEMESTERS.map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                      <select value={fCategory} onChange={(e) => setFCategory(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                        {ACADEMIC_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </div>
                    <textarea required rows={3} value={fQuestion} onChange={(e) => setFQuestion(e.target.value)} placeholder="Question prompt..." className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input required value={fOptA} onChange={(e) => setFOptA(e.target.value)} placeholder="Option A" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                      <input required value={fOptB} onChange={(e) => setFOptB(e.target.value)} placeholder="Option B" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                      <input value={fOptC} onChange={(e) => setFOptC(e.target.value)} placeholder="Option C" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                      <input value={fOptD} onChange={(e) => setFOptD(e.target.value)} placeholder="Option D" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                      <select value={fCorrect} onChange={(e) => setFCorrect(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono">
                        <option value="A">Correct Answer: A</option>
                        <option value="B">Correct Answer: B</option>
                        <option value="C">Correct Answer: C</option>
                        <option value="D">Correct Answer: D</option>
                      </select>
                      <select value={fStatus} onChange={(e) => setFStatus(e.target.value as ReviewStatus)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                        <option value="published">Publish Immediately</option>
                        <option value="draft">Save as Draft</option>
                        <option value="pending">Pending Review</option>
                      </select>
                      <label className="flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 cursor-pointer">
                        <ImagePlus className="w-4 h-4 text-teal-600" />
                        <span className="truncate">{uploadingDiagram ? "Uploading..." : fDiagramUrl ? "Diagram attached ✓" : "Upload diagram / image"}</span>
                        <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleDiagramUpload(f); }} />
                      </label>
                    </div>
                    <textarea rows={2} value={fExplanation} onChange={(e) => setFExplanation(e.target.value)} placeholder="Detailed explanation for students..." className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                    <button type="submit" className="px-6 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-semibold">
                      {editingQ ? "Update Question" : fStatus === "draft" ? "Save Draft" : "Save & Publish Question"}
                    </button>
                  </form>
                )}

                {qSubTab === "bulk" && (
                  <BulkQuestionImportPanel
                    courses={courses}
                    questions={questions}
                    uploadHistory={uploadHistory}
                    adminUid={firebaseUser.uid}
                    adminEmail={firebaseUser.email || undefined}
                    onImported={(newItems) => {
                      setQuestions((prev) => [...newItems, ...prev]);
                      onQuestionsUpdated?.();
                      setQSubTab("list");
                    }}
                    onHistoryAdded={(h) => setUploadHistory((prev) => [h, ...prev])}
                    onFlash={flash}
                  />
                )}

                {qSubTab === "duplicates" && (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                    <h3 className="text-sm font-bold flex items-center gap-2">
                      <CopyCheck className="w-4 h-4 text-amber-600" /> Detected Duplicate Questions ({duplicateGroups.length})
                    </h3>
                    {duplicateGroups.length === 0 ? (
                      <p className="py-8 text-center text-slate-500">No duplicate questions detected in the course bank.</p>
                    ) : (
                      duplicateGroups.map((group, gi) => (
                        <div key={gi} className="p-4 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20 space-y-2">
                          <p className="font-semibold text-slate-900 dark:text-white">{group[0].question}</p>
                          <div className="space-y-1">
                            {group.map((dup) => (
                              <div key={dup.id} className="flex items-center justify-between text-[11px] bg-white/80 dark:bg-slate-900 px-3 py-1.5 rounded-lg">
                                <span>{dup.courseCode || dup.subject} • {dup.reviewStatus} • {dup.id}</span>
                                <button onClick={() => handleDeleteQ(dup.id)} className="text-rose-600 font-semibold">Delete copy</button>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}

            {/* 4. INDEPENDENT ENGLISH QUESTION BANK */}
            {section === "english" && firebaseUser && (
              <EnglishQuestionBankPanel
                englishQuestions={englishQuestions}
                uploadHistory={uploadHistory}
                adminUid={firebaseUser.uid}
                adminEmail={firebaseUser.email || undefined}
                onQuestionsChange={setEnglishQuestions}
                onHistoryAdded={(h) => setUploadHistory((prev) => [h, ...prev])}
                onFlash={flash}
                onSyncGlobal={onQuestionsUpdated}
              />
            )}

            {/* 5. MATERIALS MANAGEMENT */}
            {section === "materials" && firebaseUser && (
              <MaterialsManagementPanel
                courses={courses}
                materials={materials}
                uploadHistory={uploadHistory}
                adminUid={firebaseUser.uid}
                adminEmail={firebaseUser.email || undefined}
                onMaterialsChange={setMaterials}
                onHistoryAdded={(h) => setUploadHistory((prev) => [h, ...prev])}
                onFlash={flash}
                onSyncGlobal={onQuestionsUpdated}
              />
            )}

            {/* 6. STUDENT MANAGEMENT */}
            {section === "students" && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 text-xs">
                <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">Registered Users & Roles ({allUsers.length})</h2>
                  <div className="max-h-[460px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {allUsers.map((u) => {
                      const targetIsPrivileged = u.role === "admin" || u.role === "super_admin";
                      const canManageTarget = isSuperAdmin || !targetIsPrivileged;
                      const isSelf = u.id === firebaseUser?.uid;
                      return (
                        <div key={u.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                              <span>{u.fullName}</span>
                              {u.role === "super_admin" && (
                                <span className="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-[9px] font-bold uppercase">
                                  Super Admin
                                </span>
                              )}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">{u.email} • {u.levelOrYear || "Learner"}</p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={!canManageTarget || isSelf}
                              title={!canManageTarget ? "Only Super Admins can modify admin accounts" : undefined}
                              onClick={async () => {
                                const nextRestricted = !u.isRestricted;
                                try {
                                  await adminSetUserRestricted(u.id, nextRestricted);
                                  if (firebaseUser) {
                                    await logAdminAction(
                                      firebaseUser.uid,
                                      firebaseUser.email || undefined,
                                      nextRestricted ? "RESTRICT_USER" : "UNRESTRICT_USER",
                                      u.email || u.id
                                    );
                                  }
                                  setAllUsers((prev) =>
                                    prev.map((x) => (x.id === u.id ? { ...x, isRestricted: nextRestricted } : x))
                                  );
                                  flash("ok", `${u.fullName} ${nextRestricted ? "restricted from posting" : "unrestricted"}.`);
                                } catch (err: any) {
                                  flash("err", err?.message || "Failed to update restriction status.");
                                }
                              }}
                              className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border disabled:opacity-40 disabled:cursor-not-allowed ${
                                u.isRestricted
                                  ? "bg-amber-100 dark:bg-amber-950 border-amber-300 text-amber-800 dark:text-amber-300"
                                  : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100"
                              }`}
                            >
                              {u.isRestricted ? "Restricted" : "Restrict"}
                            </button>
                            <select
                              value={u.role || "student"}
                              disabled={!canManageTarget || isSelf}
                              title={!canManageTarget ? "Only Super Admins can change admin or super admin roles" : undefined}
                              onChange={async (e) => {
                                const nextRole = e.target.value as any;
                                try {
                                  await adminUpdateUserRole(u.id, nextRole);
                                  if (firebaseUser) {
                                    await logAdminAction(firebaseUser.uid, firebaseUser.email || undefined, `ROLE_${nextRole.toUpperCase()}`, u.email || u.id);
                                  }
                                  setAllUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, role: nextRole } : x)));
                                  flash("ok", `Updated role for ${u.fullName} to ${nextRole}.`);
                                } catch (err: any) {
                                  flash("err", err?.message || "Failed to update role.");
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              <option value="student">Student</option>
                              <option value="moderator">Moderator</option>
                              <option value="educator">Educator</option>
                              <option value="researcher">Researcher</option>
                              {(isSuperAdmin || u.role === "admin") && <option value="admin">Administrator</option>}
                              {(isSuperAdmin || u.role === "super_admin") && <option value="super_admin">Super Admin</option>}
                            </select>
                            {isSuperAdmin && !isSelf && (
                              confirmDeleteUserId === u.id ? (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      try {
                                        await adminDeleteUserRecord(u.id);
                                        if (firebaseUser) {
                                          await logAdminAction(firebaseUser.uid, firebaseUser.email || undefined, "DELETE_USER", u.email || u.id);
                                        }
                                        setAllUsers((prev) => prev.filter((x) => x.id !== u.id));
                                        setConfirmDeleteUserId(null);
                                        flash("ok", `Deleted user record for ${u.fullName}.`);
                                      } catch (err: any) {
                                        flash("err", err?.message || "Failed to delete user record.");
                                      }
                                    }}
                                    className="px-2 py-1 rounded bg-rose-600 text-white text-[10px] font-bold"
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteUserId(null)}
                                    className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-[10px]"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteUserId(u.id)}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                  title="Delete user record"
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
                </div>
                <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">Audit Logs ({auditLogs.length})</h2>
                  <div className="max-h-[460px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {auditLogs.slice(0, 50).map((log) => (
                      <div key={log.id} className="py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 dark:text-white truncate">{log.action}</p>
                          <p className="text-[10px] text-slate-500 truncate">{log.target}</p>
                        </div>
                        <span className="text-[10px] text-slate-400 shrink-0">{new Date(log.createdAt).toLocaleDateString()}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* 7. EXAMINATION MANAGEMENT */}
            {section === "exams" && (
              <div className="space-y-6 text-xs">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const newCfg: JambConfig = {
                      examYear: Number(cfgYear),
                      examDateIso: new Date(cfgDate).toISOString(),
                      targetScoreDefault: Number(cfgTargetDefault),
                      negativeMarkingPenalty: Number(cfgNegMark),
                      passingScorePercent: Number(cfgPassPct),
                      defaultDurationMinutes: Number(cfgDurationMin),
                      defaultQuestionCount: Number(cfgDefaultCount),
                      examInstructions: cfgInstructions.trim(),
                      explanationTiming: cfgExplanationTiming,
                      showAnswersAfterSubmit: cfgShowAnswers,
                      randomizeOrder: cfgRandomize,
                      randomizeOptions: cfgRandomizeOpts,
                      availableSubjects: jambConfig.availableSubjects,
                      announcements: [cfgAnnounce1, cfgAnnounce2].filter(Boolean),
                    };
                    onUpdateJambConfig?.(newCfg);
                    flash("ok", "Examination and CBT settings saved.");
                  }}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
                >
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">CBT & Examination Rules</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block font-semibold mb-1">Exam Year</label>
                      <input type="number" value={cfgYear} onChange={(e) => setCfgYear(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Target Exam Date</label>
                      <input type="datetime-local" value={cfgDate} onChange={(e) => setCfgDate(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Default Target Score</label>
                      <input type="number" value={cfgTargetDefault} onChange={(e) => setCfgTargetDefault(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Negative Marking (0 = off)</label>
                      <input type="number" step="0.25" min={0} max={1} value={cfgNegMark} onChange={(e) => setCfgNegMark(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Passing Score (%)</label>
                      <input type="number" min={0} max={100} value={cfgPassPct} onChange={(e) => setCfgPassPct(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Default Duration (Minutes)</label>
                      <input type="number" min={5} max={180} value={cfgDurationMin} onChange={(e) => setCfgDurationMin(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Default Question Count</label>
                      <select value={cfgDefaultCount} onChange={(e) => setCfgDefaultCount(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                        <option value={10}>10 Questions</option>
                        <option value={20}>20 Questions</option>
                        <option value={30}>30 Questions</option>
                        <option value={50}>50 Questions</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Explanation Timing</label>
                      <select value={cfgExplanationTiming} onChange={(e) => setCfgExplanationTiming(e.target.value as any)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                        <option value="immediate">Immediate (Practice Mode)</option>
                        <option value="after_submit">After Exam Submission</option>
                        <option value="hidden">Hidden</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">CBT Exam Instructions</label>
                    <textarea rows={2} value={cfgInstructions} onChange={(e) => setCfgInstructions(e.target.value)} placeholder="Instructions displayed to students before starting an exam..." className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                  </div>
                  <div className="flex flex-wrap gap-6">
                    <label className="flex items-center gap-2 font-semibold cursor-pointer">
                      <input type="checkbox" checked={cfgRandomize} onChange={(e) => setCfgRandomize(e.target.checked)} />
                      <span>Randomize question order</span>
                    </label>
                    <label className="flex items-center gap-2 font-semibold cursor-pointer">
                      <input type="checkbox" checked={cfgRandomizeOpts} onChange={(e) => setCfgRandomizeOpts(e.target.checked)} />
                      <span>Randomize answer options (A–D)</span>
                    </label>
                    <label className="flex items-center gap-2 font-semibold cursor-pointer">
                      <input type="checkbox" checked={cfgShowAnswers} onChange={(e) => setCfgShowAnswers(e.target.checked)} />
                      <span>Show correct answers after submit</span>
                    </label>
                  </div>
                  <div className="space-y-2">
                    <label className="block font-semibold">Candidate Announcements</label>
                    <input value={cfgAnnounce1} onChange={(e) => setCfgAnnounce1(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                    <input value={cfgAnnounce2} onChange={(e) => setCfgAnnounce2(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                  </div>
                  <button type="submit" className="px-6 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-semibold">
                    Save Exam Settings
                  </button>
                </form>

                {/* Moderation Section inserted cleanly below via conditional */}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                    <h3 className="text-sm font-bold">Competition Challenges</h3>
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!firebaseUser || !cTitle.trim()) return;
                        const existing = editingChallengeId
                          ? challenges.find((x) => x.id === editingChallengeId)
                          : undefined;
                        const ch: ChallengeRecord = {
                          id: existing?.id || makeDocId("chl"),
                          title: cTitle.trim(),
                          description: cDescription.trim() || undefined,
                          subject: cSubject.trim() || "Mixed",
                          cadence: cCadence,
                          status: cStatus,
                          difficulty: cDifficulty,
                          questionCount: Math.max(3, Math.min(50, Number(cQuestionCount) || 10)),
                          xpReward: Math.max(10, Number(cXpReward) || 100),
                          durationSeconds: Math.max(60, Number(cDurationMin) * 60),
                          active: cStatus === "active",
                          createdBy: existing?.createdBy || firebaseUser.uid,
                          createdAt: existing?.createdAt || new Date().toISOString(),
                          updatedAt: new Date().toISOString(),
                        };
                        await saveChallenge(ch);
                        await logAdminAction(
                          firebaseUser.uid,
                          firebaseUser.email || undefined,
                          existing ? "EDIT_CHALLENGE" : "CREATE_CHALLENGE",
                          ch.id,
                          existing ? JSON.stringify({ title: existing.title, subject: existing.subject, cadence: existing.cadence }) : undefined,
                          JSON.stringify({ title: ch.title, subject: ch.subject, cadence: ch.cadence, status: ch.status })
                        );
                        setChallenges((p) =>
                          existing ? p.map((x) => (x.id === ch.id ? ch : x)) : [ch, ...p]
                        );
                        setCTitle("");
                        setCDescription("");
                        setCStatus("active");
                        setCDifficulty("Medium");
                        setCQuestionCount(10);
                        setCXpReward(100);
                        setEditingChallengeId(null);
                        flash("ok", existing ? "Challenge updated." : "Challenge launched.");
                      }}
                      className="space-y-2"
                    >
                      <input required value={cTitle} onChange={(e) => setCTitle(e.target.value)} placeholder="Challenge title" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                      <input value={cDescription} onChange={(e) => setCDescription(e.target.value)} placeholder="Short challenge rules / description (optional)" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                      <div className="grid grid-cols-3 gap-2">
                        <input value={cSubject} onChange={(e) => setCSubject(e.target.value)} placeholder="Course / Subject" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                        <select value={cCadence} onChange={(e) => setCCadence(e.target.value as any)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                          <option value="daily">Daily</option>
                          <option value="weekly">Weekly</option>
                          <option value="subject">Subject</option>
                          <option value="tournament">Tournament</option>
                        </select>
                        <select value={cStatus} onChange={(e) => setCStatus(e.target.value as any)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                          <option value="upcoming">Upcoming</option>
                          <option value="active">Active</option>
                          <option value="completed">Completed</option>
                          <option value="cancelled">Cancelled</option>
                        </select>
                      </div>
                      <div className="grid grid-cols-4 gap-2">
                        <select value={cDifficulty} onChange={(e) => setCDifficulty(e.target.value)} className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                          <option value="Easy">Easy</option>
                          <option value="Medium">Medium</option>
                          <option value="Hard">Hard</option>
                        </select>
                        <input type="number" min={3} max={50} value={cQuestionCount} onChange={(e) => setCQuestionCount(Number(e.target.value))} title="Question count" placeholder="Qs" className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                        <input type="number" min={10} max={5000} value={cXpReward} onChange={(e) => setCXpReward(Number(e.target.value))} title="XP reward" placeholder="XP" className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                        <input type="number" min={1} max={120} value={cDurationMin} onChange={(e) => setCDurationMin(Number(e.target.value))} title="Duration (minutes)" placeholder="Min" className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                      </div>
                      <div className="flex items-center gap-2">
                        <button type="submit" className="px-4 py-2 rounded-lg bg-teal-600 text-white font-semibold">
                          {editingChallengeId ? "Save Changes" : "Launch Challenge"}
                        </button>
                        {editingChallengeId && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingChallengeId(null);
                              setCTitle("");
                              setCDescription("");
                            }}
                            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </form>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {challenges.map((c) => (
                        <div key={c.id} className="py-2 flex items-center justify-between gap-2">
                          <span className="truncate">
                            <strong>{c.title}</strong>{" "}
                            <span className="text-slate-500">
                              ({c.subject} · {c.cadence} · {c.status || (c.active ? "active" : "paused")} · {c.questionCount || 10}Q · {c.xpReward || 100}XP)
                            </span>
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {confirmDeleteChallengeId === c.id ? (
                              <>
                                <button
                                  onClick={async () => {
                                    await deleteChallenge(c.id);
                                    if (firebaseUser) {
                                      await logAdminAction(
                                        firebaseUser.uid,
                                        firebaseUser.email || undefined,
                                        "DELETE_CHALLENGE",
                                        c.id,
                                        c.title
                                      );
                                    }
                                    setChallenges((p) => p.filter((x) => x.id !== c.id));
                                    setConfirmDeleteChallengeId(null);
                                    flash("ok", "Challenge deleted.");
                                  }}
                                  className="px-2 py-1 rounded bg-rose-600 text-white text-[10px] font-semibold"
                                >
                                  Delete
                                </button>
                                <button
                                  onClick={() => setConfirmDeleteChallengeId(null)}
                                  className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-[10px]"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  onClick={async () => {
                                    const nextActive = !c.active;
                                    const next = { ...c, active: nextActive, status: nextActive ? "active" : "cancelled" } as ChallengeRecord;
                                    await saveChallenge(next);
                                    setChallenges((p) => p.map((x) => (x.id === c.id ? next : x)));
                                  }}
                                  className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-[10px] font-semibold"
                                >
                                  {c.active ? "Pause" : "Activate"}
                                </button>
                                <button
                                  onClick={() => {
                                    setEditingChallengeId(c.id);
                                    setCTitle(c.title);
                                    setCDescription(c.description || "");
                                    setCSubject(c.subject);
                                    setCCadence(c.cadence);
                                    setCStatus(c.status || (c.active ? "active" : "cancelled"));
                                    setCDifficulty(c.difficulty || "Medium");
                                    setCQuestionCount(c.questionCount || 10);
                                    setCXpReward(c.xpReward || 100);
                                    setCDurationMin(Math.max(1, Math.round((c.durationSeconds || 300) / 60)));
                                  }}
                                  className="p-1 rounded text-slate-500 hover:text-teal-600"
                                  title="Edit challenge"
                                >
                                  <Edit className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => setConfirmDeleteChallengeId(c.id)}
                                  className="p-1 rounded text-slate-500 hover:text-rose-600"
                                  title="Delete challenge"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                    <h3 className="text-sm font-bold">Academic Resources</h3>
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!firebaseUser || !rTitle.trim()) return;
                        const existing = editingResId
                          ? resources.find((x) => x.id === editingResId)
                          : undefined;
                        const item: AcademicResource = {
                          id: existing?.id || makeDocId("res"),
                          title: rTitle.trim(),
                          subject: rSubject.trim() || "General",
                          resourceType: rType,
                          description: rDesc.trim(),
                          url: rUrl.trim() || undefined,
                          createdBy: existing?.createdBy || firebaseUser.uid,
                          createdAt: existing?.createdAt || new Date().toISOString(),
                        };
                        await saveResource(item);
                        await logAdminAction(
                          firebaseUser.uid,
                          firebaseUser.email || undefined,
                          existing ? "EDIT_RESOURCE" : "CREATE_RESOURCE",
                          item.id,
                          existing ? existing.title : undefined,
                          item.title
                        );
                        setResources((p) =>
                          existing ? p.map((x) => (x.id === item.id ? item : x)) : [item, ...p]
                        );
                        setRTitle(""); setRDesc(""); setRUrl(""); setEditingResId(null);
                        flash("ok", existing ? "Resource updated." : "Resource published.");
                      }}
                      className="space-y-2"
                    >
                      <input required value={rTitle} onChange={(e) => setRTitle(e.target.value)} placeholder="Title" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                      <div className="grid grid-cols-2 gap-2">
                        <input value={rSubject} onChange={(e) => setRSubject(e.target.value)} placeholder="Course / Subject" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                        <select value={rType} onChange={(e) => setRType(e.target.value as any)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                          <option value="guide">Guide</option>
                          <option value="lecture">Lecture</option>
                          <option value="syllabus">Syllabus</option>
                          <option value="reference">Reference</option>
                          <option value="link">Link</option>
                        </select>
                      </div>
                      <input value={rDesc} onChange={(e) => setRDesc(e.target.value)} placeholder="Short description" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                      <input type="url" value={rUrl} onChange={(e) => setRUrl(e.target.value)} placeholder="https://..." className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                      <div className="flex items-center gap-2">
                        <button type="submit" className="px-4 py-2 rounded-lg bg-teal-600 text-white font-semibold">
                          {editingResId ? "Save Changes" : "Publish Resource"}
                        </button>
                        {editingResId && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingResId(null);
                              setRTitle(""); setRDesc(""); setRUrl("");
                            }}
                            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </form>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {resources.map((r) => (
                        <div key={r.id} className="py-2 flex items-center justify-between gap-2">
                          <span className="truncate">{r.title} <span className="text-slate-400">({r.subject})</span></span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {confirmDeleteResId === r.id ? (
                              <>
                                <button
                                  onClick={async () => {
                                    await deleteResource(r.id);
                                    if (firebaseUser) {
                                      await logAdminAction(
                                        firebaseUser.uid,
                                        firebaseUser.email || undefined,
                                        "DELETE_RESOURCE",
                                        r.id,
                                        r.title
                                      );
                                    }
                                    setResources((p) => p.filter((x) => x.id !== r.id));
                                    setConfirmDeleteResId(null);
                                    flash("ok", "Resource deleted.");
                                  }}
                                  className="px-2 py-1 rounded bg-rose-600 text-white text-[10px] font-semibold"
                                >
                                  Delete
                                </button>
                                <button
                                  onClick={() => setConfirmDeleteResId(null)}
                                  className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-[10px]"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  onClick={() => {
                                    setEditingResId(r.id);
                                    setRTitle(r.title);
                                    setRSubject(r.subject);
                                    setRType(r.resourceType);
                                    setRDesc(r.description || "");
                                    setRUrl(r.url || "");
                                  }}
                                  className="p-1 rounded text-slate-500 hover:text-teal-600"
                                  title="Edit resource"
                                >
                                  <Edit className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => setConfirmDeleteResId(r.id)}
                                  className="p-1 rounded text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                  title="Delete resource"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* MODERATION, ANNOUNCEMENTS & PLATFORM POLICIES */}
            {section === "moderation" && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
                <ModerationPanel
                  courses={courses}
                  isAdmin={isAdmin}
                  onConfigUpdated={onPlatformConfigUpdated}
                  onAnnouncementsUpdated={onAnnouncementsUpdated}
                />
              </div>
            )}

            {/* 8. PERFORMANCE ANALYTICS */}
            {section === "analytics" && (
              <div className="space-y-6 text-xs">
                <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
                  {[
                    { label: "Quiz Attempts", value: adminQuizAttempts.length, sub: "recent (cap 200)" },
                    { label: "Challenge Entries", value: adminChallengeSubs.length, sub: "official (cap 200)" },
                    { label: "Study Groups", value: groupsCount, sub: "active groups" },
                    { label: "Discussions", value: discussionsCount, sub: "community threads" },
                    {
                      label: "Failed AI Ops",
                      value: usageLogs.filter((u) => u.status === "error").length,
                      sub: `of ${usageLogs.length} logged`,
                    },
                    {
                      label: "Disk Storage",
                      value: storageStats ? `${storageStats.totalMB} MB` : "—",
                      sub: storageStats ? `${storageStats.totalFiles} files` : "checking...",
                    },
                  ].map((kpi) => (
                    <div
                      key={kpi.label}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4"
                    >
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{kpi.label}</p>
                      <p className="text-xl font-extrabold text-slate-900 dark:text-white mt-1">{kpi.value}</p>
                      <p className="text-[10px] text-slate-500 mt-0.5">{kpi.sub}</p>
                    </div>
                  ))}
                </div>

                {storageStats && (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 grid grid-cols-2 sm:grid-cols-4 gap-4">
                    <div>
                      <p className="text-[10px] uppercase font-bold text-slate-400">Library Materials</p>
                      <p className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                        {storageStats.materials.fileCount} files ({(storageStats.materials.totalBytes / (1024 * 1024)).toFixed(2)} MB)
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase font-bold text-slate-400">Student Uploads</p>
                      <p className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                        {storageStats.studentUploads.fileCount} files ({(storageStats.studentUploads.totalBytes / (1024 * 1024)).toFixed(2)} MB)
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase font-bold text-slate-400">Shared Resources</p>
                      <p className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                        {storageStats.sharedUploads.fileCount} files ({(storageStats.sharedUploads.totalBytes / (1024 * 1024)).toFixed(2)} MB)
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase font-bold text-slate-400">AI Response Cache</p>
                      <p className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                        {storageStats.aiCacheEntries} cached • {storageStats.activeInFlightAI} active
                      </p>
                    </div>
                  </div>
                )}

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">Question Coverage by Course Code</h2>
                    <p className="text-slate-500">Live counts comparing course banks and the independent Use of English bank.</p>
                  </div>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={courseChartData}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                        <XAxis dataKey="name" stroke="#94a3b8" fontSize={11} />
                        <YAxis stroke="#94a3b8" fontSize={11} />
                        <Tooltip contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155", borderRadius: "8px", color: "#fff", fontSize: "12px" }} />
                        <Bar dataKey="count" fill="#0d9488" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                  <h3 className="text-sm font-bold flex items-center gap-1.5">
                    <Activity className="w-4 h-4 text-teal-600" /> Recent AI Feature Usage ({usageLogs.length})
                  </h3>
                  {usageLogs.length === 0 ? (
                    <p className="py-6 text-center text-slate-500">No AI usage logs yet.</p>
                  ) : (
                    <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                      {usageLogs.slice(0, 30).map((u) => (
                        <div key={u.id} className="py-2 flex items-center justify-between">
                          <span><strong>{u.feature}</strong> <span className="text-slate-500 font-mono">{u.model}</span></span>
                          <span className={u.status === "success" ? "text-emerald-600 font-semibold" : "text-rose-600 font-semibold"}>{u.status}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 9. AI CONTENT MANAGEMENT (Review Queue + Textbooks) */}
            {section === "ai-content" && (
              <div className="space-y-4 text-xs">
                <div className="flex gap-2">
                  <button onClick={() => setAiSubTab("review")} className={`px-3.5 py-2 rounded-xl border font-semibold ${aiSubTab === "review" ? "bg-teal-600 text-white border-teal-600" : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800"}`}>
                    Question Review Queue ({pendingCount})
                  </button>
                  <button onClick={() => setAiSubTab("textbooks")} className={`px-3.5 py-2 rounded-xl border font-semibold ${aiSubTab === "textbooks" ? "bg-teal-600 text-white border-teal-600" : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800"}`}>
                    AI Textbook Analyzer ({textbooks.length})
                  </button>
                </div>

                {aiSubTab === "review" && (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                    <div className="flex flex-wrap gap-2">
                      {(["pending", "draft", "approved", "published", "rejected", "archived", "all"] as const).map((st) => (
                        <button
                          key={st}
                          onClick={() => setReviewFilter(st)}
                          className={`px-3 py-1.5 rounded-lg border capitalize font-semibold ${
                            reviewFilter === st ? "bg-slate-900 text-white dark:bg-teal-600 border-transparent" : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                    {reviewList.length === 0 ? (
                      <p className="py-8 text-center text-slate-500">No questions in "{reviewFilter}" status.</p>
                    ) : (
                      <div className="space-y-3">
                        {reviewList.map((q) => (
                          <div key={q.id} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 space-y-2">
                            <div className="flex justify-between gap-2">
                              <span className="font-semibold text-teal-600">{q.courseCode || q.subject} • {q.topic} • {q.sourceClassification}</span>
                              <span className="uppercase text-[10px] font-bold text-slate-500">{q.reviewStatus}</span>
                            </div>
                            <p className="font-semibold text-sm text-slate-900 dark:text-white">{q.question}</p>
                            <p className="text-slate-600 dark:text-slate-300">Ans: <strong className="font-mono">{q.correct_answer}</strong> — {q.explanation}</p>
                            <div className="flex flex-wrap gap-2">
                              <button onClick={() => handleStatusQ(q, "published")} className="px-3 py-1 rounded-lg bg-teal-600 text-white font-semibold">Publish</button>
                              <button onClick={() => handleStatusQ(q, "approved")} className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-semibold">Approve</button>
                              <button onClick={() => startEditQ(q)} className="px-3 py-1 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold">Edit</button>
                              <button onClick={() => handleStatusQ(q, "rejected")} className="px-3 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-rose-700 font-semibold flex items-center gap-1"><XCircle className="w-3.5 h-3.5" /> Reject</button>
                              <button onClick={() => handleStatusQ(q, "archived")} className="px-3 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 font-semibold flex items-center gap-1"><Archive className="w-3.5 h-3.5" /> Archive</button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {aiSubTab === "textbooks" && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    <form onSubmit={handleTextbookUpload} className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 h-fit">
                      <h3 className="text-sm font-bold flex items-center gap-2"><Upload className="w-4 h-4 text-teal-600" /> Analyze Textbook with Gemini</h3>
                      <input value={tbTitle} onChange={(e) => setTbTitle(e.target.value)} placeholder="Textbook Title" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                      <input value={tbAuthor} onChange={(e) => setTbAuthor(e.target.value)} placeholder="Author / Edition" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                      <div className="grid grid-cols-2 gap-2">
                        <input value={tbSubject} onChange={(e) => setTbSubject(e.target.value)} placeholder="Subject" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                        <input value={tbCourse} onChange={(e) => setTbCourse(e.target.value)} placeholder="Course Code (e.g. BIO101)" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                      </div>
                      <input type="file" accept=".pdf,.docx,.pptx,.txt" onChange={(e) => setTbFile(e.target.files?.[0] || null)} className="w-full text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-teal-600 file:text-white file:font-semibold" />
                      <button type="submit" disabled={Boolean(jobState && ["uploading", "processing", "extracting", "structuring", "extracting_questions"].includes(jobState.status))} className="w-full py-2.5 rounded-xl bg-teal-600 text-white font-semibold disabled:opacity-60">
                        Analyze & Index Textbook
                      </button>
                      {jobState && (
                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-1.5">
                          <div className="flex justify-between font-semibold"><span className="capitalize">{jobState.status}</span><span>{jobState.progress}%</span></div>
                          <div className="h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden"><div className="h-full bg-teal-600 transition-all" style={{ width: `${jobState.progress}%` }} /></div>
                          <p className="text-[11px] text-slate-500">{jobState.message}</p>
                        </div>
                      )}
                    </form>
                    <div className="lg:col-span-7 space-y-3">
                      {textbooks.map((tb) => (
                        <div key={tb.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2">
                          {editingTbId === tb.id ? (
                            <div className="space-y-2">
                              <input value={editTbTitle} onChange={(e) => setEditTbTitle(e.target.value)} placeholder="Title" className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                              <input value={editTbAuthor} onChange={(e) => setEditTbAuthor(e.target.value)} placeholder="Author" className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                              <div className="grid grid-cols-2 gap-2">
                                <input value={editTbSubject} onChange={(e) => setEditTbSubject(e.target.value)} placeholder="Subject" className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                                <input value={editTbCourse} onChange={(e) => setEditTbCourse(e.target.value)} placeholder="Course Code" className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                              </div>
                              <div className="flex gap-2">
                                <button
                                  onClick={async () => {
                                    if (!editTbTitle.trim()) return;
                                    const updated: TextbookRecord = {
                                      ...tb,
                                      title: editTbTitle.trim(),
                                      author: editTbAuthor.trim(),
                                      subject: editTbSubject.trim(),
                                      course: editTbCourse.trim(),
                                    };
                                    await saveTextbook(updated);
                                    if (firebaseUser) {
                                      await logAdminAction(
                                        firebaseUser.uid,
                                        firebaseUser.email || undefined,
                                        "EDIT_TEXTBOOK",
                                        tb.id,
                                        tb.title,
                                        updated.title
                                      );
                                    }
                                    setTextbooks((p) => p.map((x) => (x.id === tb.id ? updated : x)));
                                    setEditingTbId(null);
                                    flash("ok", "Textbook updated.");
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-teal-600 text-white font-semibold"
                                >
                                  Save
                                </button>
                                <button onClick={() => setEditingTbId(null)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold">
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-[10px] font-bold uppercase text-teal-600">{tb.course || tb.subject} • {tb.status}</p>
                                <h4 className="font-bold text-sm truncate">{tb.title}</h4>
                                <p className="text-[11px] text-slate-500">{tb.author ? `${tb.author} • ` : ""}{tb.chapterCount} chapters • {tb.extractedQuestionCount} extracted Qs</p>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {confirmDeleteTbId === tb.id ? (
                                  <>
                                    <button
                                      onClick={async () => {
                                        await deleteTextbook(tb.id);
                                        if (firebaseUser) {
                                          await logAdminAction(
                                            firebaseUser.uid,
                                            firebaseUser.email || undefined,
                                            "DELETE_TEXTBOOK",
                                            tb.id,
                                            tb.title
                                          );
                                        }
                                        setTextbooks((p) => p.filter((x) => x.id !== tb.id));
                                        setConfirmDeleteTbId(null);
                                        flash("ok", "Textbook deleted.");
                                      }}
                                      className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-semibold"
                                    >
                                      Delete
                                    </button>
                                    <button onClick={() => setConfirmDeleteTbId(null)} className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700">
                                      Cancel
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <button
                                      onClick={() => {
                                        setEditingTbId(tb.id);
                                        setEditTbTitle(tb.title);
                                        setEditTbAuthor(tb.author || "");
                                        setEditTbSubject(tb.subject || "");
                                        setEditTbCourse(tb.course || "");
                                      }}
                                      className="p-1.5 rounded-lg text-slate-500 hover:text-teal-600"
                                      title="Edit textbook"
                                    >
                                      <Edit className="w-4 h-4" />
                                    </button>
                                    <button
                                      onClick={async () => {
                                        const next = tb.status === "archived" ? "ready" : "archived";
                                        await updateTextbookStatus(tb.id, next);
                                        if (firebaseUser) {
                                          await logAdminAction(
                                            firebaseUser.uid,
                                            firebaseUser.email || undefined,
                                            next === "archived" ? "ARCHIVE_TEXTBOOK" : "RESTORE_TEXTBOOK",
                                            tb.id,
                                            tb.status,
                                            next
                                          );
                                        }
                                        setTextbooks((p) => p.map((x) => (x.id === tb.id ? { ...x, status: next } : x)));
                                      }}
                                      className="px-3 py-1 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
                                    >
                                      {tb.status === "archived" ? "Restore" : "Archive"}
                                    </button>
                                    <button
                                      onClick={() => setConfirmDeleteTbId(tb.id)}
                                      className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600"
                                      title="Delete textbook"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 10. AI PROVIDER MANAGEMENT & SYSTEM SETTINGS */}
            {(section === "ai-providers" || section === "settings") && (
              <AiProviderManagementPanel
                onNotify={(type, msg) => flash(type, msg)}
                onStatusChanged={() => {
                  loadProviderStatus();
                }}
              />
            )}
          </div>
        </div>
      </div>

      {/* Question Preview Modal */}
      {previewQ && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-mono font-bold text-teal-600">{previewQ.courseCode || previewQ.subject} • {previewQ.topic}</span>
              <button onClick={() => setPreviewQ(null)}><X className="w-4 h-4" /></button>
            </div>
            <p className="text-sm font-bold text-slate-900 dark:text-white">{previewQ.question}</p>
            {previewQ.diagramUrl && /^(\/|https?:\/\/)/i.test(previewQ.diagramUrl) && (
              <img src={previewQ.diagramUrl} alt="Question diagram" className="max-h-48 rounded-lg object-contain mx-auto border border-slate-200 dark:border-slate-700" />
            )}
            <div className="space-y-1.5">
              {["A", "B", "C", "D"].map((letter) => {
                const val = (previewQ as any)[`option_${letter.toLowerCase()}`];
                if (!val) return null;
                const correct = previewQ.correct_answer === letter;
                return (
                  <div key={letter} className={`p-2.5 rounded-lg border ${correct ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 font-semibold" : "border-slate-200 dark:border-slate-700"}`}>
                    <span className="font-mono font-bold mr-2">{letter}.</span> {val}
                  </div>
                );
              })}
            </div>
            {previewQ.explanation && (
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                <strong>Explanation:</strong> {previewQ.explanation}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
