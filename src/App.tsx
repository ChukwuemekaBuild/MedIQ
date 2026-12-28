import React, { useState, useEffect } from "react";
import {
  AcademicCourse,
  Announcement,
  AppNotification,
  EnglishQuestion,
  JambConfig,
  LearningMaterial,
  MaterialBookmark,
  PlatformConfig,
  Question,
  QuestionBookmark,
  QuizAttempt,
  UserProfile,
} from "./types";
import { INITIAL_USER_PROFILE, DEFAULT_JAMB_CONFIG } from "./data/mockData";
import {
  getStoredAttempts,
  isOnline as checkOnlineStatus,
  syncOfflineAttempts,
} from "./utils/offlineStorage";
import { useFirebase } from "./contexts/FirebaseContext";
import {
  batchDeleteNotifications,
  batchMarkNotificationsRead,
  deleteBookmark,
  deleteMaterialBookmark,
  deleteUserNotification,
  fetchAnnouncements,
  fetchBankQuestions,
  fetchCourses,
  fetchEnglishQuestions,
  fetchExamConfigFromDb,
  fetchMaterialBookmarks,
  fetchMaterials,
  fetchPlatformConfig,
  fetchUserAttempts,
  fetchUserBookmarks,
  fetchUserNotifications,
  makeDocId,
  saveBookmark,
  saveExamConfigToDb,
  saveMaterialBookmark,
  saveQuizAttempt,
} from "./services/firestoreService";
import { findNavItem } from "./data/navigation";
import { ArrowLeft, ChevronRight } from "lucide-react";

// Layout Components
import { Navbar } from "./components/Navbar";
import { WorkspaceSidebar } from "./components/WorkspaceSidebar";
import { MobileBottomNav } from "./components/MobileBottomNav";
import { Footer } from "./components/Footer";

// Core Views (Preserved)
import { LandingPage } from "./components/LandingPage";
import { StudentDashboard } from "./components/StudentDashboard";
import { PractitionerDashboard } from "./components/PractitionerDashboard";
import { QuizEngine } from "./components/QuizEngine";
import { AiAssistant } from "./components/AiAssistant";
import { AdminPortal } from "./components/AdminPortal";

// Upgraded Ecosystem Modules
import { MediqExplore } from "./components/MediqExplore";
import { CourseLibrary } from "./components/CourseLibrary";
import { AiTutor } from "./components/AiTutor";
import { QuestionGenerator } from "./components/QuestionGenerator";
import { SmartFlashcards } from "./components/SmartFlashcards";
import { AnalyticsAndWeakness } from "./components/AnalyticsAndWeakness";
import { StudyPlannerAndRevision } from "./components/StudyPlannerAndRevision";
import { NotesAndResources } from "./components/NotesAndResources";
import { ChallengeArena } from "./components/ChallengeArena";
import { PastQuestionsHub } from "./components/PastQuestionsHub";

// Modals
import { AuthModal } from "./components/AuthModal";
import { SearchModal } from "./components/SearchModal";
import { NotificationsModal } from "./components/NotificationsModal";
import { UserProfileModal } from "./components/UserProfileModal";

export function App() {
  const { firebaseUser, profile, authReady, isAdmin, isModerator, signOutUser, updateUserProfileInDb } = useFirebase();

  const [currentTab, setCurrentTab] = useState<string>("landing");
  const [guestUser, setGuestUser] = useState<UserProfile | null>(null);
  const activeUser = profile || guestUser;

  const [jambConfig, setJambConfig] = useState<JambConfig>(DEFAULT_JAMB_CONFIG);

  // Airy Light Mode by default for comfortable reading, persisted in localStorage
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("mediq_theme");
      return saved === "dark";
    } catch {
      return false;
    }
  });

  // Persistent Sidebar Collapse & Mobile Drawer
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("mediq_sidebar_collapsed") === "true";
    } catch {
      return false;
    }
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);

  const [online, setOnline] = useState<boolean>(true);

  // Modals
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [searchModalOpen, setSearchModalOpen] = useState<boolean>(false);
  const [notificationsModalOpen, setNotificationsModalOpen] = useState<boolean>(false);
  const [profileModalOpen, setProfileModalOpen] = useState<boolean>(false);

  // Quiz Navigation Params
  const [quizSubject, setQuizSubject] = useState<string>("Biology");
  const [quizTopic, setQuizTopic] = useState<string>("All");
  const [quizBankScope, setQuizBankScope] = useState<"course" | "english">("course");
  const [tutorInitialPrompt, setTutorInitialPrompt] = useState<string>("");

  // Persistent & local quiz attempts (no fabricated stats)
  const [recentAttempts, setRecentAttempts] = useState<QuizAttempt[]>(() => getStoredAttempts());
  const [bankQuestions, setBankQuestions] = useState<Question[]>([]);
  const [courses, setCourses] = useState<AcademicCourse[]>([]);
  const [englishQuestions, setEnglishQuestions] = useState<EnglishQuestion[]>([]);
  const [materials, setMaterials] = useState<LearningMaterial[]>([]);
  const [bookmarks, setBookmarks] = useState<QuestionBookmark[]>([]);
  const [materialBookmarks, setMaterialBookmarks] = useState<MaterialBookmark[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [firestoreNotifications, setFirestoreNotifications] = useState<AppNotification[]>([]);
  const [, setPlatformConfig] = useState<PlatformConfig>({
    studentUploadRetentionDays: 7,
    maxStudentUploadMb: 15,
    maxLibraryUploadMb: 25,
    allowStudentCommunityPosting: false,
    allowPrivateMessaging: false,
    allowSharedResources: false,
  });

  const [notifications, setNotifications] = useState([
    {
      id: "n1",
      title: "Welcome to MedIQ",
      message: "Press Ctrl+K anytime to quickly search subjects, topics, quizzes, or AI tools.",
      timestamp: "Just now",
      read: false,
      type: "system" as const,
    },
    {
      id: "n2",
      title: "Offline Sync Ready",
      message: "Downloaded quiz packs work offline and sync scores when connectivity returns.",
      timestamp: "Recently",
      read: false,
      type: "sync" as const,
    },
  ]);

  useEffect(() => {
    if (darkMode) document.documentElement.classList.add("dark");
    else document.documentElement.classList.remove("dark");
    try {
      localStorage.setItem("mediq_theme", darkMode ? "dark" : "light");
    } catch {
      // Ignore storage errors
    }
  }, [darkMode]);

  useEffect(() => {
    try {
      localStorage.setItem("mediq_sidebar_collapsed", String(sidebarCollapsed));
    } catch {
      // Ignore storage errors
    }
  }, [sidebarCollapsed]);

  // Global Ctrl+K / Cmd+K search shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchModalOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        setSearchModalOpen(false);
        setAuthModalOpen(false);
        setNotificationsModalOpen(false);
        setProfileModalOpen(false);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    const handleOnline = () => {
      setOnline(true);
      syncOfflineAttempts();
    };
    const handleOffline = () => setOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    setOnline(checkOnlineStatus());

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  // Load lightweight shared metadata on sign-in (cached; avoids downloading thousands of questions on dashboard load)
  const loadCoreSharedData = async (forceRefresh = false) => {
    if (!firebaseUser) {
      setBankQuestions([]);
      setCourses([]);
      setEnglishQuestions([]);
      setMaterials([]);
      setAnnouncements([]);
      return;
    }
    try {
      const [cfg, crs, anns, pCfg] = await Promise.all([
        fetchExamConfigFromDb(forceRefresh).catch(() => null),
        fetchCourses(false, forceRefresh).catch(() => []),
        fetchAnnouncements(false, forceRefresh).catch(() => []),
        fetchPlatformConfig(forceRefresh).catch(() => null),
      ]);
      setCourses(crs);
      setAnnouncements(anns);
      if (cfg) setJambConfig(cfg);
      if (pCfg) setPlatformConfig(pCfg);
    } catch {
      // Non-fatal; offline/guest mode continues smoothly
    }
  };

  // Lazy loaders invoked only when a view actually needs heavy banks/materials
  const ensureQuestionsLoaded = async (forceRefresh = false) => {
    if (!firebaseUser) return;
    try {
      const [qs, eng] = await Promise.all([
        fetchBankQuestions(false, 2500, forceRefresh).catch(() => []),
        fetchEnglishQuestions(false, 2000, forceRefresh).catch(() => []),
      ]);
      setBankQuestions(qs);
      setEnglishQuestions(eng);
    } catch {
      // Non-fatal
    }
  };

  const ensureMaterialsLoaded = async (forceRefresh = false) => {
    if (!firebaseUser) return;
    try {
      const mats = await fetchMaterials(false, forceRefresh).catch(() => []);
      setMaterials(mats);
    } catch {
      // Non-fatal
    }
  };

  const ensureBookmarksLoaded = async (forceRefresh = false) => {
    if (!firebaseUser) return;
    try {
      const [bms, mbms] = await Promise.all([
        fetchUserBookmarks(firebaseUser.uid, forceRefresh).catch(() => []),
        fetchMaterialBookmarks(firebaseUser.uid, forceRefresh).catch(() => []),
      ]);
      setBookmarks(bms);
      setMaterialBookmarks(mbms);
    } catch {
      // Non-fatal
    }
  };

  const refreshSharedData = async () => {
    await Promise.all([
      loadCoreSharedData(true),
      ensureQuestionsLoaded(true),
      ensureMaterialsLoaded(true),
    ]);
  };

  useEffect(() => {
    if (!authReady) return;
    loadCoreSharedData(false);
  }, [authReady, firebaseUser?.uid]);

  // Load personal quiz attempts lazily (cached 3m) when authenticated
  useEffect(() => {
    if (!firebaseUser) {
      setRecentAttempts(getStoredAttempts());
      setBookmarks([]);
      setMaterialBookmarks([]);
      setFirestoreNotifications([]);
      return;
    }
    fetchUserAttempts(firebaseUser.uid)
      .then((attempts) => {
        setRecentAttempts(attempts);
      })
      .catch(() => {
        // Keep current list on transient error
      });
  }, [firebaseUser?.uid]);

  // Lazily load heavy question banks, materials & bookmarks only for tabs/modals that need them
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    const needsQuestions =
      searchModalOpen ||
      ["quiz-engine", "past-questions", "course-library", "challenges", "explore", "question-generator"].includes(currentTab);
    const needsMaterials = ["course-library", "explore"].includes(currentTab);
    const needsBookmarks = ["quiz-engine", "past-questions", "course-library"].includes(currentTab);

    if (needsQuestions) {
      ensureQuestionsLoaded(false);
    }
    if (needsMaterials) {
      ensureMaterialsLoaded(false);
    }
    if (needsBookmarks) {
      ensureBookmarksLoaded(false);
    }
  }, [authReady, firebaseUser?.uid, currentTab, searchModalOpen]);

  // Lazy one-time cached notifications fetch when opening Notifications modal (replaces persistent onSnapshot)
  useEffect(() => {
    if (!notificationsModalOpen || !firebaseUser) return;
    fetchUserNotifications(firebaseUser.uid)
      .then(setFirestoreNotifications)
      .catch(() => {});
  }, [notificationsModalOpen, firebaseUser?.uid]);

  const handleOpenCbtQuiz = (
    subject?: string,
    topic?: string,
    bankScope?: "course" | "english"
  ) => {
    if (bankScope === "english" || subject === "Use of English") {
      setQuizBankScope("english");
      setQuizSubject("Use of English");
    } else if (subject) {
      setQuizBankScope("course");
      setQuizSubject(subject);
    } else if (bankScope) {
      setQuizBankScope(bankScope);
    }
    setQuizTopic(topic || "All");
    setCurrentTab("quiz-engine");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleStartQuizWithTopic = (subject: string, topic: string) => {
    handleOpenCbtQuiz(subject, topic);
  };

  const handleStartCourseQuiz = (courseCode: string, courseTitle: string, topic?: string) => {
    setQuizBankScope("course");
    setQuizSubject(`${courseCode} - ${courseTitle}`);
    setQuizTopic(topic || "All");
    setCurrentTab("quiz-engine");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleStartEnglishQuiz = (topic?: string) => {
    setQuizBankScope("english");
    setQuizSubject("Use of English");
    setQuizTopic(topic || "All");
    setCurrentTab("quiz-engine");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleToggleBookmark = async (q: Question, bankScope: "course" | "english") => {
    const existing = bookmarks.find((b) => b.questionId === q.id);
    if (existing) {
      setBookmarks((prev) => prev.filter((b) => b.id !== existing.id));
      if (firebaseUser) {
        await deleteBookmark(existing.id, firebaseUser.uid).catch(() => {});
      }
      return;
    }
    if (!firebaseUser) {
      setAuthModalOpen(true);
      return;
    }
    const newBookmark: QuestionBookmark = {
      id: makeDocId("bm"),
      userId: firebaseUser.uid,
      questionId: q.id,
      bankScope,
      courseCode: q.courseCode || "",
      subject: bankScope === "english" ? "Use of English" : q.subject,
      topic: q.topic || "General",
      questionPreview: q.question.slice(0, 480),
      correctAnswer: String(q.correct_answer || ""),
      explanation: (q.explanation || "").slice(0, 1800),
      createdAt: new Date().toISOString(),
    };
    setBookmarks((prev) => [newBookmark, ...prev]);
    await saveBookmark(newBookmark).catch(() => {});
  };

  const handleRemoveBookmark = async (bookmarkId: string) => {
    setBookmarks((prev) => prev.filter((b) => b.id !== bookmarkId));
    if (firebaseUser) {
      await deleteBookmark(bookmarkId, firebaseUser.uid).catch(() => {});
    }
  };

  const handleToggleMaterialBookmark = async (mat: LearningMaterial) => {
    if (!firebaseUser) {
      setAuthModalOpen(true);
      return;
    }
    const existing = materialBookmarks.find((b) => b.materialId === mat.id);
    if (existing) {
      setMaterialBookmarks((prev) => prev.filter((b) => b.id !== existing.id));
      await deleteMaterialBookmark(existing.id, firebaseUser.uid).catch(() => {});
      return;
    }
    const bm: MaterialBookmark = {
      id: `${firebaseUser.uid}_${mat.id}`,
      userId: firebaseUser.uid,
      materialId: mat.id,
      title: mat.title,
      courseCode: mat.courseCode,
      fileUrl: mat.fileUrl,
      materialType: mat.materialType,
      createdAt: new Date().toISOString(),
    };
    setMaterialBookmarks((prev) => [bm, ...prev]);
    await saveMaterialBookmark(bm).catch(() => {});
  };

  const handleQuizComplete = async (newAttempt: QuizAttempt) => {
    setRecentAttempts((prev) => [newAttempt, ...prev]);

    if (firebaseUser) {
      try {
        await saveQuizAttempt(newAttempt, firebaseUser.uid);
        const currentCount = profile?.quizAttemptsCount ?? 0;
        const currentQs = profile?.questionsAnswered ?? 0;
        const currentAvg = profile?.averageScorePercentage ?? 0;
        const nextCount = currentCount + 1;
        const nextAvg = Math.round((currentAvg * currentCount + newAttempt.scorePercentage) / nextCount);
        await updateUserProfileInDb({
          quizAttemptsCount: nextCount,
          questionsAnswered: currentQs + newAttempt.totalQuestions,
          averageScorePercentage: nextAvg,
        });
      } catch {
        // Offline copy already saved via offlineStorage
      }
      return;
    }

    if (guestUser) {
      const updatedCount = guestUser.quizAttemptsCount + 1;
      const updatedTotalQs = guestUser.questionsAnswered + newAttempt.totalQuestions;
      const updatedAvg = Math.round(
        (guestUser.averageScorePercentage * guestUser.quizAttemptsCount + newAttempt.scorePercentage) /
          updatedCount
      );
      setGuestUser({
        ...guestUser,
        quizAttemptsCount: updatedCount,
        questionsAnswered: updatedTotalQs,
        averageScorePercentage: updatedAvg,
      });
    }
  };

  const handleUpdateJambConfig = async (cfg: JambConfig) => {
    setJambConfig(cfg);
    if (firebaseUser && isAdmin) {
      await saveExamConfigToDb(cfg).catch(() => {});
    }
  };

  const handleLogout = async () => {
    if (firebaseUser) {
      await signOutUser();
    }
    setGuestUser(null);
    setCurrentTab("landing");
  };

  const mergedNotifications = [
    ...firestoreNotifications.map((n) => ({
      id: n.id,
      title: n.title,
      message: n.message,
      timestamp: new Date(n.createdAt).toLocaleString(),
      read: n.read,
      type: (n.type === "quiz" || n.type === "sync" ? n.type : "system") as "quiz" | "study" | "system" | "sync",
    })),
    ...notifications,
  ];
  const unreadCount = mergedNotifications.filter((n) => !n.read).length;
  const activeNavMeta = findNavItem(currentTab);
  const showBreadcrumb = currentTab !== "landing" && currentTab !== "student-dashboard";

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-sans flex flex-col selection:bg-teal-500 selection:text-white">
      <Navbar
        currentTab={currentTab}
        onSelectTab={setCurrentTab}
        user={activeUser}
        isAdmin={isAdmin}
        isModerator={isModerator}
        onOpenAuth={() => setAuthModalOpen(true)}
        onLogout={handleLogout}
        onOpenSearch={() => setSearchModalOpen(true)}
        onOpenNotifications={() => setNotificationsModalOpen(true)}
        onOpenProfile={() => setProfileModalOpen(true)}
        onOpenMobileMenu={() => setMobileMenuOpen(true)}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode(!darkMode)}
        isOnline={online}
        unreadNotificationsCount={unreadCount}
      />

      {/* Main Workspace Frame: Collapsible Sidebar + Content */}
      <div className="flex flex-1 min-w-0">
        <WorkspaceSidebar
          currentTab={currentTab}
          onSelectTab={setCurrentTab}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
          isSignedIn={Boolean(firebaseUser)}
          isAdmin={isAdmin}
          isModerator={isModerator}
          onOpenAuth={() => setAuthModalOpen(true)}
        />

        <div className="flex-1 min-w-0 flex flex-col pb-20 lg:pb-0">
          {/* Calm Orientation Breadcrumb inside sub-views */}
          {showBreadcrumb && activeNavMeta && (
            <div className="bg-white/80 dark:bg-slate-900/60 border-b border-slate-200/80 dark:border-slate-800/80 px-4 sm:px-6 lg:px-8 h-11 flex items-center justify-between gap-4 no-print">
              <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 min-w-0">
                <button
                  onClick={() => setCurrentTab("student-dashboard")}
                  className="hover:text-teal-600 dark:hover:text-teal-400 font-medium whitespace-nowrap"
                >
                  Dashboard
                </button>
                <ChevronRight className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 shrink-0" />
                <span className="capitalize hidden sm:inline whitespace-nowrap">{activeNavMeta.pillar}</span>
                <ChevronRight className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 hidden sm:inline shrink-0" />
                <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                  {activeNavMeta.label}
                </span>
              </div>
              <button
                onClick={() => setCurrentTab("student-dashboard")}
                className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Back</span>
              </button>
            </div>
          )}

          <main className="flex-1 min-w-0">
            {currentTab === "landing" && (
              <LandingPage
                onGetStarted={() => setCurrentTab("student-dashboard")}
                onExplore={() => setCurrentTab("explore")}
                onOpenQuiz={handleOpenCbtQuiz}
                onOpenAiAssistant={() => setCurrentTab("ai-tutor")}
                onNavigate={setCurrentTab}
              />
            )}

            {/* LEARN PILLAR */}
            {currentTab === "course-library" && (
              <CourseLibrary
                courses={courses}
                questions={bankQuestions}
                englishQuestions={englishQuestions}
                materials={materials}
                attempts={recentAttempts}
                bookmarks={bookmarks}
                materialBookmarks={materialBookmarks}
                isSignedIn={Boolean(firebaseUser)}
                onStartCourseQuiz={handleStartCourseQuiz}
                onStartEnglishQuiz={handleStartEnglishQuiz}
                onRemoveBookmark={handleRemoveBookmark}
                onToggleMaterialBookmark={handleToggleMaterialBookmark}
                onOpenAuth={() => setAuthModalOpen(true)}
                onNavigate={setCurrentTab}
              />
            )}

            {currentTab === "explore" && (
              <MediqExplore
                questions={bankQuestions}
                materials={materials}
                onAskTutor={(prompt) => {
                  setTutorInitialPrompt(prompt);
                  setCurrentTab("ai-tutor");
                }}
              />
            )}

            {currentTab === "ai-tutor" && <AiTutor initialPrompt={tutorInitialPrompt} />}

            {/* PRACTISE PILLAR */}
            {currentTab === "quiz-engine" && (
              <QuizEngine
                user={activeUser}
                initialSubject={quizSubject}
                initialTopic={quizTopic}
                initialBankScope={quizBankScope}
                userId={firebaseUser?.uid || activeUser?.id || "guest"}
                bankQuestions={bankQuestions}
                courses={courses}
                englishQuestions={englishQuestions}
                recentAttempts={recentAttempts}
                bookmarks={bookmarks}
                onToggleBookmark={handleToggleBookmark}
                negativeMarkingPenalty={jambConfig.negativeMarkingPenalty ?? 0}
                passingScorePercent={jambConfig.passingScorePercent ?? 50}
                defaultQuestionCount={jambConfig.defaultQuestionCount ?? 10}
                defaultDurationMinutes={jambConfig.defaultDurationMinutes ?? 30}
                examInstructions={jambConfig.examInstructions || ""}
                explanationTiming={jambConfig.explanationTiming || "after_submit"}
                showAnswersAfterSubmit={jambConfig.showAnswersAfterSubmit ?? true}
                randomizeOrder={jambConfig.randomizeOrder ?? true}
                randomizeOptions={jambConfig.randomizeOptions ?? true}
                onQuestionsUpdated={refreshSharedData}
                onQuizComplete={handleQuizComplete}
                onReturnToDashboard={() => setCurrentTab("student-dashboard")}
                onOpenPastQuestions={() => setCurrentTab("past-questions")}
              />
            )}

            {currentTab === "past-questions" && (
              <PastQuestionsHub
                userId={firebaseUser?.uid || activeUser?.id || "guest"}
                courses={courses}
                bankQuestions={bankQuestions}
                englishQuestions={englishQuestions}
                bookmarks={bookmarks}
                onToggleBookmark={handleToggleBookmark}
                onStartCbtPractice={(subject, topic, scope) =>
                  handleOpenCbtQuiz(subject, topic, scope)
                }
                onRecordAttempt={handleQuizComplete}
              />
            )}

            {currentTab === "question-generator" && (
              <QuestionGenerator
                courses={courses}
                existingQuestions={bankQuestions}
                onQuestionsUpdated={refreshSharedData}
              />
            )}
            {currentTab === "flashcards" && (
              <SmartFlashcards courses={courses} />
            )}

            {currentTab === "challenges" && (
              <ChallengeArena
                bankQuestions={bankQuestions}
                courses={courses}
                onOpenAuth={() => setAuthModalOpen(true)}
              />
            )}

            {currentTab === "ai-assistant" && (
              <AiAssistant userType={activeUser?.userType || "Student"} />
            )}

            {/* IMPROVE PILLAR */}
            {currentTab === "student-dashboard" && (
              <StudentDashboard
                user={
                  activeUser || {
                    ...INITIAL_USER_PROFILE,
                    fullName: "Guest Learner",
                    userType: "University Student",
                    institution: "MedIQ Academic Network",
                    learningStreakDays: 0,
                    quizAttemptsCount: recentAttempts.length,
                    questionsAnswered: recentAttempts.reduce((acc, a) => acc + a.totalQuestions, 0),
                    averageScorePercentage:
                      recentAttempts.length > 0
                        ? Math.round(
                            recentAttempts.reduce((acc, a) => acc + a.scorePercentage, 0) /
                              recentAttempts.length
                          )
                        : 0,
                  }
                }
                recentAttempts={recentAttempts}
                jambConfig={jambConfig}
                announcements={announcements}
                isSignedIn={Boolean(firebaseUser)}
                onStartQuiz={handleOpenCbtQuiz}
                onPracticeTopic={handleStartQuizWithTopic}
                onOpenAiAssistant={() => setCurrentTab("ai-tutor")}
                onNavigate={setCurrentTab}
                onOpenAuth={() => setAuthModalOpen(true)}
              />
            )}

            {currentTab === "analytics" && (
              <AnalyticsAndWeakness
                attempts={recentAttempts}
                onPracticeTopic={handleStartQuizWithTopic}
              />
            )}

            {currentTab === "study-planner" && (
              <StudyPlannerAndRevision
                attempts={recentAttempts}
                onStartQuiz={(subject) => {
                  if (subject) setQuizSubject(subject);
                  setCurrentTab("quiz-engine");
                }}
                onOpenAuth={() => setAuthModalOpen(true)}
              />
            )}

            {currentTab === "notes-resources" && (
              <NotesAndResources onOpenAuth={() => setAuthModalOpen(true)} />
            )}

            {currentTab === "practitioner-dashboard" && (
              <PractitionerDashboard
                onOpenAiAssistant={() => setCurrentTab("ai-tutor")}
                onOpenLibrary={() => setCurrentTab("course-library")}
              />
            )}

            {/* ADMIN */}
            {currentTab === "admin-portal" && (
              <AdminPortal
                user={activeUser}
                jambConfig={jambConfig}
                onUpdateJambConfig={handleUpdateJambConfig}
                onPlatformConfigUpdated={setPlatformConfig}
                onAnnouncementsUpdated={setAnnouncements}
                onReturnToDashboard={() => setCurrentTab("student-dashboard")}
                onOpenAuth={() => setAuthModalOpen(true)}
                onQuestionsUpdated={refreshSharedData}
              />
            )}
          </main>

          <Footer onSelectTab={setCurrentTab} />
        </div>
      </div>

      {/* Thumb-friendly Bottom Navigation on Mobile */}
      <MobileBottomNav
        currentTab={currentTab}
        isSignedIn={Boolean(firebaseUser)}
        isProfileOpen={profileModalOpen}
        onSelectTab={setCurrentTab}
        onOpenProfile={() => {
          if (activeUser) setProfileModalOpen(true);
          else setAuthModalOpen(true);
        }}
      />

      {/* Modals */}
      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onLoginSuccess={(loggedUser) => setGuestUser(loggedUser)}
      />

      <SearchModal
        isOpen={searchModalOpen}
        onClose={() => setSearchModalOpen(false)}
        onSelectTopic={handleStartQuizWithTopic}
        onOpenAiAssistant={() => setCurrentTab("ai-tutor")}
        onNavigate={(tab) => setCurrentTab(tab)}
        courses={courses}
        bankQuestions={bankQuestions}
      />

      <NotificationsModal
        isOpen={notificationsModalOpen}
        onClose={() => setNotificationsModalOpen(false)}
        notifications={mergedNotifications}
        onMarkAllAsRead={() => {
          setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
          const unreadRemoteIds = firestoreNotifications.filter((n) => !n.read).map((n) => n.id);
          if (unreadRemoteIds.length > 0 && firebaseUser) {
            batchMarkNotificationsRead(unreadRemoteIds, firebaseUser.uid).catch(() => {});
          }
          setFirestoreNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
        }}
        onDeleteNotification={(id) => {
          if (firestoreNotifications.some((n) => n.id === id)) {
            setFirestoreNotifications((prev) => prev.filter((n) => n.id !== id));
            deleteUserNotification(id, firebaseUser?.uid).catch(() => {});
          } else {
            setNotifications((prev) => prev.filter((n) => n.id !== id));
          }
        }}
        onClearRead={() => {
          const readRemoteIds = firestoreNotifications.filter((n) => n.read).map((n) => n.id);
          setFirestoreNotifications((prev) => prev.filter((n) => !n.read));
          if (readRemoteIds.length > 0 && firebaseUser) {
            batchDeleteNotifications(readRemoteIds, firebaseUser.uid).catch(() => {});
          }
          setNotifications((prev) => prev.filter((n) => !n.read));
        }}
      />

      {activeUser && (
        <UserProfileModal
          isOpen={profileModalOpen}
          onClose={() => setProfileModalOpen(false)}
          user={activeUser}
          onUpdateProfile={async (updated) => {
            if (firebaseUser) {
              await updateUserProfileInDb(updated);
            } else {
              setGuestUser(updated);
            }
          }}
        />
      )}
    </div>
  );
}

export default App;
