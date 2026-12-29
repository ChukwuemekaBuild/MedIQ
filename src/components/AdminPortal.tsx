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
  fetchAdminChallengeSubmissions,
  fetchAdminQuizAttempts,
  fetchAiProviderConfig,
  fetchAiUsageLogs,
  fetchAuditLogs,
  fetchBankQuestions,
  fetchChallenges,
  fetchCollectionCount,
  fetchCourses,
  fetchEnglishQuestions,
  fetchMaterials,
  fetchResources,
  fetchUploadHistory,
  fetchUsersPage,
  logAdminAction,
  makeDocId,
  saveAiProviderConfig,
  saveBankQuestion,
  saveChallenge,
  saveDedupExclusion,
  saveResource,
} from "../services/firestoreService";
import { normalizeQuestionText } from "../utils/questionImport";
import { analyzeImportBatch, auditQuestionBank, canonicalPairKey } from "../../shared/semanticDedup";
import { CourseManagementPanel } from "./admin/CourseManagementPanel";
import { EnglishQuestionBankPanel } from "./admin/EnglishQuestionBankPanel";
import { MaterialsManagementPanel } from "./admin/MaterialsManagementPanel";
import { BulkQuestionImportPanel } from "./admin/BulkQuestionImportPanel";
import { AnnouncementsPoliciesPanel } from "./admin/AnnouncementsPoliciesPanel";
import { AiProviderManagementPanel } from "./admin/AiProviderManagementPanel";
import { QuestionQualityControlPanel } from "./admin/QuestionQualityControlPanel";
import { FirebaseUsagePanel } from "./admin/FirebaseUsagePanel";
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
  Database,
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
  | "quality-control"
  | "materials"
  | "students"
  | "exams"
  | "announcements"
  | "analytics"
  | "firebase-usage"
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
  const [section, setSection] = useState<AdminSection>(isAdmin ? "overview" : "announcements");
  const [loading, setLoading] = useState(false);

  // Feedback banner
  const [banner, setBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const flash = (type: "ok" | "err", text: string) => {
    setBanner({ type, text });
    if (type === "ok") {
      window.setTimeout(() => setBanner((b) => (b?.text === text ? null : b)), 5000);
    }
  };

  // Lazy-loaded Firestore Data (per-section to minimise Firebase reads)
  const loadedDatasetsRef = useRef<Set<string>>(new Set());
  const [courses, setCourses] = useState<AcademicCourse[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [englishQuestions, setEnglishQuestions] = useState<EnglishQuestion[]>([]);
  const [materials, setMaterials] = useState<LearningMaterial[]>([]);
  const [uploadHistory, setUploadHistory] = useState<UploadHistoryRecord[]>([]);
  const [resources, setResources] = useState<AcademicResource[]>([]);
  const [challenges, setChallenges] = useState<ChallengeRecord[]>([]);
  const [allUsers, setAllUsers] = useState<any[]>([]);
  const [usersCursor, setUsersCursor] = useState<any>(null);
  const [hasMoreUsers, setHasMoreUsers] = useState(false);
  const [loadingMoreUsers, setLoadingMoreUsers] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [usageLogs, setUsageLogs] = useState<any[]>([]);
  const [adminQuizAttempts, setAdminQuizAttempts] = useState<any[]>([]);
  const [adminChallengeSubs, setAdminChallengeSubs] = useState<any[]>([]);
  const [overviewCounts, setOverviewCounts] = useState<{
    questions?: number;
    english?: number;
    materials?: number;
    users?: number;
    imports?: number;
  }>({});
  const [storageStats, setStorageStats] = useState<{
    materials: { fileCount: number; totalBytes: number };
    studentUploads: { fileCount: number; totalBytes: number };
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
  const [qPathwayFilter, setQPathwayFilter] = useState<"all" | "jamb" | "university" | "legacy">("all");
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
  const [fLearningObjective, setFLearningObjective] = useState("");
  const [fDiagramUrl, setFDiagramUrl] = useState("");
  const [uploadingDiagram, setUploadingDiagram] = useState(false);
  const [allowManualDupOverride, setAllowManualDupOverride] = useState(false);

  // AI Content (Review Queue)
  const [reviewFilter, setReviewFilter] = useState<ReviewStatus | "all">("pending");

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

  const loadStorageStats = async () => {
    if (!firebaseUser || !isAdmin) return;
    try {
      const tok = await firebaseUser.getIdToken();
      const r = await fetch("/api/admin/storage-stats", {
        headers: { Authorization: `Bearer ${tok}` },
      });
      const json = await r.json();
      if (json?.success && json?.storage) setStorageStats(json.storage);
    } catch {
      // ignore transient storage stat errors
    }
  };

  const loadMoreUsers = async () => {
    if (!firebaseUser || !isAdmin || !hasMoreUsers || loadingMoreUsers) return;
    setLoadingMoreUsers(true);
    try {
      const page = await fetchUsersPage({ pageSize: 50, cursor: usersCursor });
      setAllUsers((prev) => {
        const seen = new Set(prev.map((u) => u.id));
        return [...prev, ...page.items.filter((u) => !seen.has(u.id))];
      });
      setUsersCursor(page.lastDoc);
      setHasMoreUsers(page.hasMore);
    } catch (err: any) {
      flash("err", err?.message || "Failed to load more users.");
    } finally {
      setLoadingMoreUsers(false);
    }
  };

  // Lazy per-section Firestore loader: only reads datasets required by the active tab.
  const loadSectionData = async (targetSection: AdminSection, forceRefresh = false) => {
    if (!firebaseUser || (!isAdmin && !isModerator)) return;
    const loaded = loadedDatasetsRef.current;
    const need = (key: string) => forceRefresh || !loaded.has(key);

    if (!isAdmin && isModerator) {
      if (need("courses")) {
        setLoading(true);
        try {
          const dbCourses = await fetchCourses(forceRefresh).catch(() => []);
          setCourses(dbCourses);
          loaded.add("courses");
        } finally {
          setLoading(false);
        }
      }
      if (section !== "announcements") setSection("announcements");
      return;
    }

    const tasks: Promise<void>[] = [];

    if (need("courses")) {
      tasks.push(
        fetchCourses(forceRefresh)
          .then((dbCourses) => {
            setCourses(dbCourses);
            if (dbCourses.length > 0 && !fCourseId) setFCourseId(dbCourses[0].id);
            loaded.add("courses");
          })
          .catch(() => {})
      );
    }

    if (targetSection === "overview" && need("overviewCounts")) {
      tasks.push(
        Promise.all([
          fetchCollectionCount("questions"),
          fetchCollectionCount("englishQuestions"),
          fetchCollectionCount("materials"),
          fetchCollectionCount("users"),
          fetchCollectionCount("uploadHistory"),
        ])
          .then(([qCnt, eCnt, mCnt, uCnt, hCnt]) => {
            setOverviewCounts({
              questions: qCnt,
              english: eCnt,
              materials: mCnt,
              users: uCnt,
              imports: hCnt,
            });
            loaded.add("overviewCounts");
          })
          .catch(() => {})
      );
    }

    if (
      ["questions", "quality-control", "ai-content", "analytics"].includes(targetSection) &&
      need("questions")
    ) {
      tasks.push(
        fetchBankQuestions(forceRefresh, 2500)
          .then((dbQs) => {
            setQuestions(dbQs);
            setOverviewCounts((prev) => ({ ...prev, questions: dbQs.length }));
            loaded.add("questions");
          })
          .catch(() => {})
      );
    }

    if (
      ["english", "quality-control", "analytics"].includes(targetSection) &&
      need("english")
    ) {
      tasks.push(
        fetchEnglishQuestions(forceRefresh, 2000)
          .then((dbEng) => {
            setEnglishQuestions(dbEng);
            setOverviewCounts((prev) => ({ ...prev, english: dbEng.length }));
            loaded.add("english");
          })
          .catch(() => {})
      );
    }

    if (targetSection === "materials" && need("materials")) {
      tasks.push(
        fetchMaterials(forceRefresh)
          .then((dbMats) => {
            setMaterials(dbMats);
            setOverviewCounts((prev) => ({ ...prev, materials: dbMats.length }));
            loaded.add("materials");
          })
          .catch(() => {})
      );
    }

    if (
      ["questions", "english", "materials"].includes(targetSection) &&
      need("history")
    ) {
      tasks.push(
        fetchUploadHistory(undefined, forceRefresh)
          .then((dbHist) => {
            setUploadHistory(dbHist);
            loaded.add("history");
          })
          .catch(() => {})
      );
    }

    if (targetSection === "students" && need("users")) {
      tasks.push(
        fetchUsersPage({ pageSize: 50, cursor: null })
          .then((page) => {
            setAllUsers(page.items);
            setUsersCursor(page.lastDoc);
            setHasMoreUsers(page.hasMore);
            loaded.add("users");
          })
          .catch(() => {})
      );
    }

    if (targetSection === "students" && need("audit")) {
      tasks.push(
        fetchAuditLogs(forceRefresh)
          .then((dbAudit) => {
            setAuditLogs(dbAudit);
            loaded.add("audit");
          })
          .catch(() => {})
      );
    }

    if (targetSection === "exams" && need("exams")) {
      tasks.push(
        Promise.all([fetchResources(forceRefresh), fetchChallenges(forceRefresh)])
          .then(([dbRes, dbCh]) => {
            setResources(dbRes);
            setChallenges(dbCh);
            loaded.add("exams");
          })
          .catch(() => {})
      );
    }

    if (targetSection === "analytics" && need("analytics")) {
      tasks.push(
        Promise.all([
          fetchAiUsageLogs(forceRefresh),
          fetchAdminQuizAttempts(100, forceRefresh),
          fetchAdminChallengeSubmissions(100, forceRefresh),
        ])
          .then(([dbUsage, dbAttempts, dbChallengeSubs]) => {
            setUsageLogs(dbUsage);
            setAdminQuizAttempts(dbAttempts);
            setAdminChallengeSubs(dbChallengeSubs);
            loaded.add("analytics");
          })
          .catch(() => {})
      );
    }

    if (["analytics", "firebase-usage"].includes(targetSection) && need("storage")) {
      tasks.push(
        loadStorageStats().then(() => {
          loaded.add("storage");
        })
      );
    }

    if (["ai-providers", "settings"].includes(targetSection) && need("aiCfg")) {
      tasks.push(
        fetchAiProviderConfig()
          .then((dbCfg) => {
            if (dbCfg) setAiCfg(dbCfg);
            loaded.add("aiCfg");
          })
          .catch(() => {})
      );
    }

    if (tasks.length === 0) return;
    setLoading(true);
    try {
      await Promise.all(tasks);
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
    if (firebaseUser && isAdmin && ["analytics", "ai-providers", "settings"].includes(section)) {
      loadServerAiUsage();
    }
  }, [firebaseUser, isAdmin, section]);

  useEffect(() => {
    loadSectionData(section, false);
  }, [firebaseUser, isAdmin, isModerator, section]);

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
    setFLearningObjective("");
    setFDiagramUrl("");
    setAllowManualDupOverride(false);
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
    setFLearningObjective(q.learningObjective || "");
    setFDiagramUrl(q.diagramUrl || "");
    setAllowManualDupOverride(false);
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

    if (
      manualSemanticWarning?.bestMatch &&
      ["exact", "near", "semantic", "template"].includes(manualSemanticWarning.classification) &&
      !allowManualDupOverride
    ) {
      flash(
        "err",
        `Save blocked: detected ${manualSemanticWarning.classification} duplicate (${manualSemanticWarning.bestMatch.confidence}%) of "${manualSemanticWarning.bestMatch.matchedId}". Edit the question or check the override confirmation below.`
      );
      return;
    }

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
      learningObjective: fLearningObjective.trim() || undefined,
      diagramUrl: fDiagramUrl || undefined,
      sourceClassification: editingQ?.sourceClassification || "VERIFIED",
      reviewStatus: fStatus,
      dedupStatus: allowManualDupOverride ? "kept_both" : editingQ?.dedupStatus,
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
      if (allowManualDupOverride && manualSemanticWarning?.bestMatch?.matchedId) {
        const matchedId = manualSemanticWarning.bestMatch.matchedId;
        await saveDedupExclusion({
          id: makeDocId("excl"),
          pairKey: canonicalPairKey(saved.id, matchedId),
          primaryId: matchedId,
          secondaryId: saved.id,
          decision: "kept_both",
          reason: `Admin override during manual entry (${manualSemanticWarning.classification}, ${manualSemanticWarning.bestMatch.confidence}%)`,
          primaryPreview: manualSemanticWarning.bestMatch.matchedQuestion.slice(0, 200),
          secondaryPreview: saved.question.slice(0, 200),
          createdBy: firebaseUser.uid,
          createdByEmail: firebaseUser.email || undefined,
          createdAt: new Date().toISOString(),
        }).catch(() => undefined);
      }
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
    if (status === "published" || status === "approved") {
      const activeOthers = questions
        .filter(
          (x) =>
            x.id !== q.id &&
            (x.reviewStatus === "published" || x.reviewStatus === "approved") &&
            x.dedupStatus !== "archived_duplicate"
        )
        .map((x) => ({
          id: x.id,
          question: x.question,
          option_a: x.option_a,
          option_b: x.option_b,
          option_c: x.option_c,
          option_d: x.option_d,
          correct_answer: x.correct_answer,
          subject: x.subject,
          topic: x.topic,
          courseId: x.courseId,
          courseCode: x.courseCode,
          explanation: x.explanation,
          learningObjective: x.learningObjective,
          reviewStatus: x.reviewStatus,
          bankScope: "course" as const,
        }));
      if (activeOthers.length > 0) {
        const preCheck = analyzeImportBatch(
          [
            {
              id: q.id,
              rowNumber: 1,
              question: q.question,
              option_a: q.option_a,
              option_b: q.option_b,
              option_c: q.option_c,
              option_d: q.option_d,
              correct_answer: q.correct_answer,
              subject: q.subject,
              topic: q.topic,
              courseId: q.courseId,
              courseCode: q.courseCode,
              explanation: q.explanation,
              learningObjective: q.learningObjective,
              bankScope: "course",
            },
          ],
          activeOthers
        );
        const match = preCheck.results[0];
        if (match && ["exact", "near", "semantic", "template"].includes(match.classification)) {
          flash(
            "err",
            `Publish blocked: ${match.classification} duplicate (${match.bestMatch?.confidence ?? 0}% match) of already active question ${match.bestMatch?.matchedId}. Archive this copy or resolve in Quality Control instead.`
          );
          return;
        }
      }
    }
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



  const classifyQuestionBankPathway = (q: Question): "jamb" | "university" | "legacy" => {
    const cat = `${q.examCategory || ""} ${q.academicLevel || ""}`.toLowerCase();
    if (cat.includes("jamb") || cat.includes("utme")) return "jamb";
    if (
      /\b(secondary\s*school|ss\s*[1-3]|waec|neco)\b/i.test(cat) &&
      !cat.includes("university") &&
      !q.courseCode
    ) {
      return "legacy";
    }
    return "university";
  };

  const bankCounts = useMemo(() => {
    let jamb = 0;
    let university = 0;
    let legacy = 0;
    for (const q of questions) {
      const p = classifyQuestionBankPathway(q);
      if (p === "jamb") jamb++;
      else if (p === "legacy") legacy++;
      else university++;
    }
    return { all: questions.length, jamb, university, legacy };
  }, [questions]);

  // Filtered Questions + Duplicate Detection
  const filteredQuestions = useMemo(() => {
    const s = qSearch.trim().toLowerCase();
    return questions.filter((q) => {
      if (qPathwayFilter !== "all" && classifyQuestionBankPathway(q) !== qPathwayFilter) return false;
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
  }, [questions, qPathwayFilter, qSearch, qCourseFilter, qStatusFilter]);

  const duplicateGroups = useMemo(() => {
    const map = new Map<string, Question[]>();
    for (const q of questions) {
      if (q.reviewStatus === "archived" || q.dedupStatus === "archived_duplicate") continue;
      const fp = normalizeQuestionText(q.question);
      if (!fp) continue;
      const list = map.get(fp) || [];
      list.push(q);
      map.set(fp, list);
    }
    return Array.from(map.values()).filter((g) => g.length > 1);
  }, [questions]);

  const semanticDupSummary = useMemo(() => {
    const active = [
      ...questions
        .filter((q) => q.reviewStatus !== "archived" && q.dedupStatus !== "archived_duplicate")
        .map((q) => ({
          id: q.id,
          question: q.question,
          option_a: q.option_a,
          option_b: q.option_b,
          option_c: q.option_c,
          option_d: q.option_d,
          correct_answer: q.correct_answer,
          subject: q.subject,
          topic: q.topic,
          courseId: q.courseId,
          courseCode: q.courseCode,
          explanation: q.explanation,
          learningObjective: q.learningObjective,
          reviewStatus: q.reviewStatus,
          bankScope: "course" as const,
        })),
      ...englishQuestions
        .filter((q) => q.reviewStatus !== "archived" && q.dedupStatus !== "archived_duplicate")
        .map((q) => ({
          id: q.id,
          question: q.question,
          passage: q.passage,
          option_a: q.option_a,
          option_b: q.option_b,
          option_c: q.option_c,
          option_d: q.option_d,
          correct_answer: q.correct_answer,
          subject: "Use of English",
          topic: q.topic,
          explanation: q.explanation,
          reviewStatus: q.reviewStatus,
          bankScope: "english" as const,
        })),
    ];
    if (active.length === 0) return { pairCount: 0, clusterCount: 0 };
    const r = auditQuestionBank(active);
    return { pairCount: r.pairs.length, clusterCount: r.clusterCount };
  }, [questions, englishQuestions]);

  const manualSemanticWarning = useMemo(() => {
    const stem = fQuestion.trim();
    if (stem.length < 15) return null;
    const active = questions
      .filter(
        (q) =>
          q.id !== editingQ?.id &&
          q.reviewStatus !== "archived" &&
          q.dedupStatus !== "archived_duplicate"
      )
      .map((q) => ({
        id: q.id,
        question: q.question,
        option_a: q.option_a,
        option_b: q.option_b,
        option_c: q.option_c,
        option_d: q.option_d,
        correct_answer: q.correct_answer,
        subject: q.subject,
        topic: q.topic,
        courseId: q.courseId,
        courseCode: q.courseCode,
        explanation: q.explanation,
        learningObjective: q.learningObjective,
        bankScope: "course" as const,
      }));
    if (active.length === 0) return null;
    const res = analyzeImportBatch(
      [
        {
          id: "__manual_draft__",
          rowNumber: 1,
          question: stem,
          option_a: fOptA,
          option_b: fOptB,
          option_c: fOptC,
          option_d: fOptD,
          correct_answer: fCorrect,
          topic: fTopic,
          subject: courses.find((c) => c.id === fCourseId)?.title || fCategory,
          courseCode: courses.find((c) => c.id === fCourseId)?.code,
          explanation: fExplanation,
          learningObjective: fLearningObjective,
          bankScope: "course",
        },
      ],
      active
    );
    const match = res.results[0];
    if (!match || match.classification === "new" || match.classification === "legitimate_variation") {
      return null;
    }
    return match;
  }, [fQuestion, fOptA, fOptB, fOptC, fOptD, fCorrect, fTopic, fCourseId, fCategory, fExplanation, fLearningObjective, editingQ, questions, courses]);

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

  // Navigation strictly scoped by role (Admin sees all; Moderator sees Announcements & Policies only)
  const ALL_NAV_ITEMS: { id: AdminSection; label: string; icon: React.ReactNode; badge?: number; adminOnly?: boolean }[] = [
    { id: "overview", label: "Dashboard Overview", icon: <LayoutDashboard className="w-4 h-4" />, adminOnly: true },
    { id: "courses", label: "Course Management", icon: <GraduationCap className="w-4 h-4" />, badge: courses.length || undefined, adminOnly: true },
    { id: "questions", label: "Question Bank", icon: <ClipboardCheck className="w-4 h-4" />, badge: questions.length || overviewCounts.questions, adminOnly: true },
    { id: "english", label: "English Question Bank", icon: <BookMarked className="w-4 h-4" />, badge: englishQuestions.length || overviewCounts.english, adminOnly: true },
    { id: "quality-control", label: "Question Bank Quality Control", icon: <CopyCheck className="w-4 h-4" />, badge: (loadedDatasetsRef.current.has("questions") ? semanticDupSummary.pairCount : 0) || undefined, adminOnly: true },
    { id: "materials", label: "Digital Library", icon: <FileText className="w-4 h-4" />, badge: materials.length || overviewCounts.materials, adminOnly: true },
    { id: "students", label: "Student Management", icon: <Users className="w-4 h-4" />, badge: allUsers.length || overviewCounts.users, adminOnly: true },
    { id: "exams", label: "Examination Management", icon: <Award className="w-4 h-4" />, adminOnly: true },
    { id: "announcements", label: "Announcements & Policies", icon: <ShieldCheck className="w-4 h-4" /> },
    { id: "analytics", label: "Performance Analytics", icon: <BarChart3 className="w-4 h-4" />, adminOnly: true },
    { id: "firebase-usage", label: "Firebase Usage & Cost", icon: <Database className="w-4 h-4" />, adminOnly: true },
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
          <div className="flex items-center gap-2">
            {loading && (
              <div className="flex items-center gap-1.5 text-xs text-teal-600 font-semibold">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading section...
              </div>
            )}
            <button
              type="button"
              onClick={() => loadSectionData(section, true)}
              disabled={loading}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 disabled:opacity-50"
              title="Refresh data for the current admin section only"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh View
            </button>
          </div>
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
                    { label: "Course Questions", val: loadedDatasetsRef.current.has("questions") ? questions.length : (overviewCounts.questions ?? "—"), sub: loadedDatasetsRef.current.has("questions") ? `${pendingCount} pending` : "Aggregate count", tab: "questions" as AdminSection },
                    { label: "English Questions", val: loadedDatasetsRef.current.has("english") ? englishQuestions.length : (overviewCounts.english ?? "—"), sub: "Independent bank", tab: "english" as AdminSection },
                    { label: "Materials", val: loadedDatasetsRef.current.has("materials") ? materials.length : (overviewCounts.materials ?? "—"), sub: "Persistent files", tab: "materials" as AdminSection },
                    { label: "Registered Users", val: overviewCounts.users ?? (allUsers.length || "—"), sub: "Accounts", tab: "students" as AdminSection },
                    {
                      label: "Quality Control",
                      val: loadedDatasetsRef.current.has("questions") ? semanticDupSummary.pairCount : "Run Audit",
                      sub: loadedDatasetsRef.current.has("questions") ? `${semanticDupSummary.clusterCount} clusters · ${duplicateGroups.length} exact` : "Loads banks on demand",
                      tab: "quality-control" as AdminSection,
                    },
                    { label: "Bulk Imports", val: overviewCounts.imports ?? (uploadHistory.length || "—"), sub: "Audit records", tab: "questions" as AdminSection },
                    { label: "Firebase Usage", val: "Monitor", sub: "Reads, writes & cache", tab: "firebase-usage" as AdminSection },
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
                  {hasMoreUsers && (
                    <div className="pt-2 flex justify-center">
                      <button
                        type="button"
                        onClick={loadMoreUsers}
                        disabled={loadingMoreUsers}
                        className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                      >
                        {loadingMoreUsers && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        Load Next 50 Users
                      </button>
                    </div>
                  )}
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
                    <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                      {(
                        [
                          { id: "all", label: `All Banks (${bankCounts.all})` },
                          { id: "jamb", label: `JAMB / UTME (${bankCounts.jamb})` },
                          { id: "university", label: `University (${bankCounts.university})` },
                          ...(bankCounts.legacy > 0
                            ? [{ id: "legacy" as const, label: `Legacy Retained (${bankCounts.legacy})` }]
                            : []),
                        ] as { id: "all" | "jamb" | "university" | "legacy"; label: string }[]
                      ).map((bt) => (
                        <button
                          key={bt.id}
                          type="button"
                          onClick={() => { setQPathwayFilter(bt.id); setQPage(1); }}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors ${
                            qPathwayFilter === bt.id
                              ? "bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100"
                              : "bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-teal-500"
                          }`}
                        >
                          {bt.label}
                        </button>
                      ))}
                    </div>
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
                    <input value={fLearningObjective} onChange={(e) => setFLearningObjective(e.target.value)} placeholder="Optional learning objective (e.g. Explain how directional selection alters beak depth in Darwin's finches)" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                    <textarea rows={2} value={fExplanation} onChange={(e) => setFExplanation(e.target.value)} placeholder="Detailed explanation for students..." className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                    {manualSemanticWarning?.bestMatch && (
                      <div className="p-3 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold flex items-center gap-1.5">
                            <ShieldAlert className="w-4 h-4 text-amber-600" />
                            Possible {manualSemanticWarning.classification.replace(/_/g, " ")} detected ({manualSemanticWarning.bestMatch.confidence}%)
                          </span>
                          <span className="text-[10px] font-mono">{manualSemanticWarning.bestMatch.matchedId}</span>
                        </div>
                        <p className="text-[11px]">{manualSemanticWarning.bestMatch.matchedQuestion}</p>
                        <p className="text-[10px] opacity-80">
                          {manualSemanticWarning.bestMatch.reasons.join(" • ")}
                        </p>
                        {["exact", "near", "semantic", "template"].includes(manualSemanticWarning.classification) && (
                          <label className="flex items-center gap-2 pt-1 text-[11px] font-semibold cursor-pointer">
                            <input
                              type="checkbox"
                              checked={allowManualDupOverride}
                              onChange={(e) => setAllowManualDupOverride(e.target.checked)}
                            />
                            <span>I reviewed the existing question and confirm this should still be saved (override duplicate guard).</span>
                          </label>
                        )}
                      </div>
                    )}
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
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-bold flex items-center gap-2">
                          <CopyCheck className="w-4 h-4 text-amber-600" /> Exact & Semantic Duplicates ({semanticDupSummary.pairCount} candidate pairs)
                        </h3>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Use Question Bank Quality Control for 5-level semantic, template, and near-duplicate comparison, safe archival, metadata merge, and rollback.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSection("quality-control")}
                        className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-semibold shrink-0 flex items-center gap-1.5"
                      >
                        <ShieldCheck className="w-4 h-4" /> Open Quality Control Console
                      </button>
                    </div>
                    {duplicateGroups.length === 0 ? (
                      <p className="py-6 text-center text-slate-500">
                        No exact normalized duplicate stems in the active course bank. Check Quality Control for paraphrased, semantic, or template clones.
                      </p>
                    ) : (
                      duplicateGroups.map((group, gi) => (
                        <div key={gi} className="p-4 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20 space-y-2">
                          <p className="font-semibold text-slate-900 dark:text-white">{group[0].question}</p>
                          <div className="space-y-1">
                            {group.map((dup) => (
                              <div key={dup.id} className="flex items-center justify-between text-[11px] bg-white/80 dark:bg-slate-900 px-3 py-1.5 rounded-lg">
                                <span>{dup.courseCode || dup.subject} • {dup.reviewStatus} • {dup.id}</span>
                                <button
                                  type="button"
                                  onClick={() => handleStatusQ(dup, "archived")}
                                  className="text-amber-700 dark:text-amber-400 font-semibold"
                                >
                                  Archive copy safely
                                </button>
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

            {/* 4B. QUESTION BANK QUALITY CONTROL */}
            {section === "quality-control" && firebaseUser && (
              <QuestionQualityControlPanel
                questions={questions}
                englishQuestions={englishQuestions}
                courses={courses}
                adminUid={firebaseUser.uid}
                adminEmail={firebaseUser.email || undefined}
                onQuestionsChange={setQuestions}
                onEnglishQuestionsChange={setEnglishQuestions}
                onSyncGlobal={onQuestionsUpdated}
                onFlash={flash}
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
                               <button
                                 type="button"
                                 onClick={async () => {
                                   const makeAdmin = u.role !== "admin" && u.role !== "super_admin";
                                   const nextRole = makeAdmin ? "admin" : "student";
                                   try {
                                     await adminUpdateUserRole(u.id, nextRole);
                                     if (firebaseUser) {
                                       await logAdminAction(firebaseUser.uid, firebaseUser.email || undefined, `ROLE_${nextRole.toUpperCase()}`, u.email || u.id);
                                     }
                                     setAllUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, role: nextRole } : x)));
                                     flash("ok", `${u.fullName} is now ${makeAdmin ? "an Administrator" : "a Student"}.`);
                                   } catch (err: any) {
                                     flash("err", err?.message || "Failed to toggle admin status.");
                                   }
                                 }}
                                 className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-colors ${
                                   u.role === "admin" || u.role === "super_admin"
                                     ? "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-100"
                                     : "bg-teal-50 dark:bg-teal-950/40 border-teal-200 dark:border-teal-800 text-teal-700 dark:text-teal-300 hover:bg-teal-100"
                                 }`}
                                 title={u.role === "admin" || u.role === "super_admin" ? "Revoke Admin" : "Make Admin"}
                               >
                                 {u.role === "admin" || u.role === "super_admin" ? "Revoke Admin" : "Make Admin"}
                               </button>
                             )}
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

            {/* ANNOUNCEMENTS & PLATFORM POLICIES */}
            {section === "announcements" && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
                <AnnouncementsPoliciesPanel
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
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {[
                    { label: "Quiz Attempts", value: adminQuizAttempts.length, sub: "recent (cap 100)" },
                    { label: "Challenge Entries", value: adminChallengeSubs.length, sub: "official (cap 100)" },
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
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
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

            {/* 9. AI CONTENT MANAGEMENT (Review Queue) */}
            {section === "ai-content" && (
              <div className="space-y-4 text-xs">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-sm text-slate-900 dark:text-white">Question Review Queue ({pendingCount})</h3>
                  </div>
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
              </div>
            )}

            {/* 8B. FIREBASE USAGE & COST MONITORING */}
            {section === "firebase-usage" && (
              <FirebaseUsagePanel
                storageStats={storageStats}
                onRefreshStorage={loadStorageStats}
              />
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
