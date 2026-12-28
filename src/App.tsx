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
  TextbookRecord,
  UserProfile,
} from "./types";
import { INITIAL_USER_PROFILE, MOCK_QUIZ_ATTEMPTS, DEFAULT_JAMB_CONFIG } from "./data/mockData";
import { isOnline as checkOnlineStatus, syncOfflineAttempts } from "./utils/offlineStorage";
import { useFirebase } from "./contexts/FirebaseContext";
import {
  deleteBookmark,
  deleteMaterialBookmark,
  deleteUserNotification,
  fetchAnnouncements,
  fetchBankQuestions,
  fetchCommunityMemberships,
  fetchCourses,
  fetchEnglishQuestions,
  fetchExamConfigFromDb,
  fetchMaterialBookmarks,
  fetchMaterials,
  fetchPlatformConfig,
  fetchPublicProfiles,
  fetchStudentUploads,
  fetchTextbooks,
  fetchUserAttempts,
  fetchUserBookmarks,
  subscribeUserNotifications,
  makeDocId,
  markNotificationRead,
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
import { HealthcareAiTools } from "./components/HealthcareAiTools";
import { AiAssistant } from "./components/AiAssistant";
import { AdminPortal } from "./components/AdminPortal";

// Upgraded Ecosystem Modules (Phases 1–4)
import { MediqExplore } from "./components/MediqExplore";
import { CourseLibrary } from "./components/CourseLibrary";
import { AiTutor } from "./components/AiTutor";
import { TextbookHub } from "./components/TextbookHub";
import { QuestionGenerator } from "./components/QuestionGenerator";
import { SmartFlashcards } from "./components/SmartFlashcards";
import { AnalyticsAndWeakness } from "./components/AnalyticsAndWeakness";
import { AnatomyExplorer } from "./components/AnatomyExplorer";
import { VirtualLab } from "./components/VirtualLab";
import { MedicalImageLearning } from "./components/MedicalImageLearning";
import { StudyPlannerAndRevision } from "./components/StudyPlannerAndRevision";
import { NotesAndResources } from "./components/NotesAndResources";
import { StudyGroups } from "./components/StudyGroups";
import { ChallengeArena } from "./components/ChallengeArena";
import { MyUploads } from "./components/MyUploads";
import { MediqCommunity } from "./components/MediqCommunity";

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

  // Firestore-backed collections
  const [recentAttempts, setRecentAttempts] = useState<QuizAttempt[]>(MOCK_QUIZ_ATTEMPTS);
  const [bankQuestions, setBankQuestions] = useState<Question[]>([]);
  const [textbooks, setTextbooks] = useState<TextbookRecord[]>([]);
  const [courses, setCourses] = useState<AcademicCourse[]>([]);
  const [englishQuestions, setEnglishQuestions] = useState<EnglishQuestion[]>([]);
  const [materials, setMaterials] = useState<LearningMaterial[]>([]);
  const [bookmarks, setBookmarks] = useState<QuestionBookmark[]>([]);
  const [materialBookmarks, setMaterialBookmarks] = useState<MaterialBookmark[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [firestoreNotifications, setFirestoreNotifications] = useState<AppNotification[]>([]);
  const [studentUploadsCount, setStudentUploadsCount] = useState<number>(0);
  const [joinedCommunitiesCount, setJoinedCommunitiesCount] = useState<number>(0);
  const [publicProfiles, setPublicProfiles] = useState<any[]>([]);
  const [platformConfig, setPlatformConfig] = useState<PlatformConfig>({
    studentUploadRetentionDays: 7,
    maxStudentUploadMb: 15,
    maxLibraryUploadMb: 25,
    allowStudentCommunityPosting: true,
    allowPrivateMessaging: true,
    allowSharedResources: true,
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

  // Load shared published bank questions, courses, English bank, materials, textbooks, and exam config
  const refreshSharedData = async () => {
    if (!firebaseUser) {
      setBankQuestions([]);
      setTextbooks([]);
      setCourses([]);
      setEnglishQuestions([]);
      setMaterials([]);
      setAnnouncements([]);
      return;
    }
    try {
      const [qs, tbs, cfg, crs, eng, mats, anns, pCfg] = await Promise.all([
        fetchBankQuestions(false).catch(() => []),
        fetchTextbooks(false).catch(() => []),
        fetchExamConfigFromDb().catch(() => null),
        fetchCourses(false).catch(() => []),
        fetchEnglishQuestions(false).catch(() => []),
        fetchMaterials(false).catch(() => []),
        fetchAnnouncements(false).catch(() => []),
        fetchPlatformConfig().catch(() => null),
      ]);
      setBankQuestions(qs);
      setTextbooks(tbs);
      setCourses(crs);
      setEnglishQuestions(eng);
      setMaterials(mats);
      setAnnouncements(anns);
      if (cfg) setJambConfig(cfg);
      if (pCfg) setPlatformConfig(pCfg);
    } catch {
      // Non-fatal; offline/guest mode continues smoothly
    }
  };

  useEffect(() => {
    if (!authReady) return;
    refreshSharedData();
  }, [authReady, firebaseUser]);

  // Load personal quiz attempts and bookmarks from Firestore when authenticated
  useEffect(() => {
    if (!firebaseUser) {
      setRecentAttempts(MOCK_QUIZ_ATTEMPTS);
      setBookmarks([]);
      setMaterialBookmarks([]);
      setFirestoreNotifications([]);
      setStudentUploadsCount(0);
      setJoinedCommunitiesCount(0);
      setPublicProfiles([]);
      return;
    }
    fetchUserAttempts(firebaseUser.uid)
      .then((attempts) => {
        setRecentAttempts(attempts);
      })
      .catch(() => {
        // Keep current list on transient error
      });
    fetchUserBookmarks(firebaseUser.uid)
      .then((bms) => {
        setBookmarks(bms);
      })
      .catch(() => {
        // Non-fatal
      });
    fetchMaterialBookmarks(firebaseUser.uid)
      .then(setMaterialBookmarks)
      .catch(() => {});
    fetchStudentUploads(firebaseUser.uid)
      .then((list) => setStudentUploadsCount(list.length))
      .catch(() => {});
    fetchCommunityMemberships(firebaseUser.uid)
      .then((list) => setJoinedCommunitiesCount(list.length))
      .catch(() => {});
    fetchPublicProfiles()
      .then((list) => setPublicProfiles(list))
      .catch(() => {});
    const unsubNotifs = subscribeUserNotifications(firebaseUser.uid, setFirestoreNotifications);
    return () => {
      unsubNotifs();
    };
  }, [firebaseUser]);

  const handleStartQuizWithTopic = (subject: string, topic: string) => {
    setQuizBankScope(subject === "Use of English" ? "english" : "course");
    setQuizSubject(subject);
    setQuizTopic(topic);
    setCurrentTab("quiz-engine");
    window.scrollTo({ top: 0, behavior: "smooth" });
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
        await deleteBookmark(existing.id).catch(() => {});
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
      await deleteBookmark(bookmarkId).catch(() => {});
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
      await deleteMaterialBookmark(existing.id).catch(() => {});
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

        <div className="flex-1 min-w-0 flex flex-col pb-16 lg:pb-0">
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
                onOpenQuiz={() => setCurrentTab("quiz-engine")}
                onOpenMlTools={() => setCurrentTab("healthcare-ai")}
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
              />
            )}

            {currentTab === "my-uploads" && (
              <MyUploads
                courses={courses}
                platformConfig={platformConfig}
                onOpenAuth={() => setAuthModalOpen(true)}
              />
            )}

            {currentTab === "community" && (
              <MediqCommunity
                courses={courses}
                platformConfig={platformConfig}
                onOpenAuth={() => setAuthModalOpen(true)}
              />
            )}

            {currentTab === "explore" && (
              <MediqExplore
                textbooks={textbooks}
                questions={bankQuestions}
                materials={materials}
                onAskTutor={(prompt) => {
                  setTutorInitialPrompt(prompt);
                  setCurrentTab("ai-tutor");
                }}
              />
            )}

            {currentTab === "ai-tutor" && <AiTutor initialPrompt={tutorInitialPrompt} />}
            {currentTab === "textbooks" && <TextbookHub textbooks={textbooks} />}
            {currentTab === "anatomy" && <AnatomyExplorer />}
            {currentTab === "virtual-lab" && <VirtualLab />}
            {currentTab === "image-learning" && <MedicalImageLearning />}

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
                bookmarks={bookmarks}
                onToggleBookmark={handleToggleBookmark}
                negativeMarkingPenalty={jambConfig.negativeMarkingPenalty ?? 0}
                passingScorePercent={jambConfig.passingScorePercent ?? 50}
                defaultQuestionCount={jambConfig.defaultQuestionCount ?? 10}
                examInstructions={jambConfig.examInstructions || ""}
                explanationTiming={jambConfig.explanationTiming || "after_submit"}
                showAnswersAfterSubmit={jambConfig.showAnswersAfterSubmit ?? true}
                randomizeOrder={jambConfig.randomizeOrder ?? false}
                randomizeOptions={jambConfig.randomizeOptions ?? true}
                onQuestionsUpdated={refreshSharedData}
                onQuizComplete={handleQuizComplete}
                onReturnToDashboard={() => setCurrentTab("student-dashboard")}
              />
            )}

            {currentTab === "question-generator" && (
              <QuestionGenerator
                textbooks={textbooks}
                courses={courses}
                existingQuestions={bankQuestions}
                onQuestionsUpdated={refreshSharedData}
              />
            )}
            {currentTab === "flashcards" && (
              <SmartFlashcards courses={courses} textbooks={textbooks} />
            )}

            {currentTab === "challenges" && (
              <ChallengeArena
                bankQuestions={bankQuestions}
                courses={courses}
                onOpenAuth={() => setAuthModalOpen(true)}
              />
            )}

            {currentTab === "healthcare-ai" && <HealthcareAiTools />}

            {currentTab === "ai-assistant" && (
              <AiAssistant userType={activeUser?.userType || "Student"} />
            )}

            {/* IMPROVE PILLAR */}
            {currentTab === "student-dashboard" && (
              <StudentDashboard
                user={activeUser || { ...INITIAL_USER_PROFILE, fullName: "Guest Learner", userType: "University Student" }}
                recentAttempts={recentAttempts}
                jambConfig={jambConfig}
                announcements={announcements}
                studentUploadsCount={studentUploadsCount}
                joinedCommunitiesCount={joinedCommunitiesCount}
                isSignedIn={Boolean(firebaseUser)}
                onStartQuiz={(subject) => {
                  if (subject) {
                    setQuizBankScope(subject === "Use of English" ? "english" : "course");
                    setQuizSubject(subject);
                  }
                  setCurrentTab("quiz-engine");
                }}
                onPracticeTopic={handleStartQuizWithTopic}
                onOpenAiAssistant={() => setCurrentTab("ai-tutor")}
                onNavigate={setCurrentTab}
                onOpenAuth={() => setAuthModalOpen(true)}
              />
            )}

            {currentTab === "analytics" && (
              <AnalyticsAndWeakness
                attempts={recentAttempts}
                textbooks={textbooks}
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

            {currentTab === "study-groups" && (
              <StudyGroups
                courses={courses}
                publicProfiles={publicProfiles}
                onOpenAuth={() => setAuthModalOpen(true)}
              />
            )}

            {currentTab === "practitioner-dashboard" && (
              <PractitionerDashboard
                onOpenMlTools={() => setCurrentTab("healthcare-ai")}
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
        onSelectTab={setCurrentTab}
        onOpenMenu={() => setMobileMenuOpen(true)}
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
        onOpenMlTools={() => setCurrentTab("healthcare-ai")}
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
          firestoreNotifications
            .filter((n) => !n.read)
            .forEach((n) => markNotificationRead(n.id).catch(() => {}));
          setFirestoreNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
        }}
        onDeleteNotification={(id) => {
          if (firestoreNotifications.some((n) => n.id === id)) {
            setFirestoreNotifications((prev) => prev.filter((n) => n.id !== id));
            deleteUserNotification(id).catch(() => {});
          } else {
            setNotifications((prev) => prev.filter((n) => n.id !== id));
          }
        }}
        onClearRead={() => {
          const readRemote = firestoreNotifications.filter((n) => n.read);
          setFirestoreNotifications((prev) => prev.filter((n) => !n.read));
          readRemote.forEach((n) => deleteUserNotification(n.id).catch(() => {}));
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
