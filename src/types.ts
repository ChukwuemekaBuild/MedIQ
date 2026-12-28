export type UserType =
  | "JAMB Candidate"
  | "University Student"
  | "Medical/Health Science Student"
  | "Clinical Practitioner"
  | "Educator"
  | "Researcher"
  | "Admin";

export type QuestionDifficulty = "Easy" | "Intermediate" | "Medium" | "Hard" | "Advanced";

export type QuestionType =
  | "mcq"
  | "true_false"
  | "fill_gap"
  | "short_answer"
  | "long_answer"
  | "essay"
  | "practical";

export type SourceClassification =
  | "TEXTBOOK-BASED"
  | "EXTERNALLY SUPPLEMENTED"
  | "AI-GENERATED"
  | "VERIFIED"
  | "STUDENT-CREATED";

export type AcademicCategory =
  | "JAMB Preparation"
  | "University";

export type ReviewStatus = "draft" | "pending" | "approved" | "published" | "rejected" | "archived";

export interface QuestionSource {
  title: string;
  author: string;
  reference: string;
  year?: number;
  url?: string;
}

export interface Question {
  id: string;
  question: string;
  questionType?: QuestionType;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  correct_answer: string;
  subject: string;
  topic: string;
  difficulty: QuestionDifficulty;
  explanation: string;
  reasoning?: string;
  source: QuestionSource;
  sourceClassification?: SourceClassification;
  reviewStatus?: ReviewStatus;
  courseId?: string;
  courseCode?: string;
  courseTitle?: string;
  academicLevel?: string;
  semester?: string;
  examCategory?: string;
  textbookId?: string;
  chapter?: string;
  sectionRef?: string;
  pageRef?: string;
  learningObjective?: string;
  diagramUrl?: string;
  institution?: string;
  examYear?: number;
  isDownloaded?: boolean;
  dedupClusterId?: string;
  dedupStatus?: "unique" | "archived_duplicate" | "kept_both" | "merged_target";
  duplicateOfId?: string;
  mergedFromIds?: string[];
  createdBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Subject {
  id: string;
  name: string;
  category: string;
  description: string;
  topics: string[];
  questionCount: number;
  iconName: string;
}

export interface QuizFilter {
  category: string;
  subject: string;
  topic: string;
  difficulty: QuestionDifficulty | "All";
  questionCount: 10 | 20 | 30 | 50;
  mode: "Practice" | "Timed CBT" | "Mock Exam" | "Revision";
}

export interface UserAnswer {
  questionId: string;
  selectedOption: string;
  originalCorrectAnswer?: string;
  optionOrder?: string[];
  isCorrect: boolean;
  timeSpentSeconds: number;
  isFlagged?: boolean;
}

export interface QuizAttempt {
  id: string;
  sessionId?: string;
  userId: string;
  date: string;
  category: string;
  subject: string;
  courseId?: string;
  courseCode?: string;
  topic: string;
  difficulty: string;
  questionIds?: string[];
  totalQuestions: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount?: number;
  scorePercentage: number;
  timeTakenSeconds: number;
  userAnswers: UserAnswer[];
  isSynced: boolean;
  mode?: "Practice" | "Timed CBT" | "Mock Exam" | "Revision";
}

export interface TopicPerformance {
  topic: string;
  total: number;
  correct: number;
  percentage: number;
}

export interface QuizResult {
  attempt: QuizAttempt;
  questions: Question[];
  recommendations: string[];
  topicBreakdown: TopicPerformance[];
  strongestTopic?: string;
  weakestTopic?: string;
}

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  phone?: string;
  role?: "student" | "moderator" | "practitioner" | "educator" | "researcher" | "admin" | "super_admin";
  userType: UserType;
  isRestricted?: boolean;
  bio?: string;
  coursesOfInterest?: string[];
  blockedUserIds?: string[];
  profilePrivacy?: {
    showBio?: boolean;
    showCourses?: boolean;
    showStats?: boolean;
  };
  academicCategory?: AcademicCategory;
  institution?: string;
  faculty?: string;
  department?: string;
  program?: string;
  levelOrYear?: string;
  semester?: string;
  academicSession?: string;
  matricNumber?: string;

  // JAMB Specific Profile Attributes
  jambYear?: number;
  jambScore?: number;
  targetJambScore?: number;
  preferredInstitution?: string;
  preferredCourse?: string;
  utmeSubjects?: string[];
  stateOfOrigin?: string;

  createdAt: string;
  isEmailVerified: boolean;
  avatarUrl?: string;
  learningStreakDays: number;
  questionsAnswered: number;
  quizAttemptsCount: number;
  averageScorePercentage: number;
  strongestSubject: string;
  weakestSubject: string;
  showOnLeaderboard?: boolean;
  dailyRemindersEnabled?: boolean;
}

export interface JambConfig {
  examYear: number;
  examDateIso: string;
  targetScoreDefault: number;
  availableSubjects: string[];
  announcements: string[];
  negativeMarkingPenalty?: number;
  passingScorePercent?: number;
  maxAttempts?: number;
  defaultDurationMinutes?: number;
  defaultQuestionCount?: number;
  examInstructions?: string;
  explanationTiming?: "immediate" | "after_submit" | "hidden";
  randomizeOrder?: boolean;
  randomizeOptions?: boolean;
  showAnswersBeforeFinish?: boolean;
  showAnswersAfterSubmit?: boolean;
}

export interface Flashcard {
  id: string;
  userId?: string;
  front: string;
  back: string;
  category: string;
  courseCode?: string;
  topic?: string;
  collection?: string;
  hint?: string;
  isMastered?: boolean;
  isPublic?: boolean;
  difficult?: boolean;
  easeFactor?: number;
  intervalDays?: number;
  repetitions?: number;
  revisionCount?: number;
  lastReviewedAt?: string;
  nextReviewDate?: string;
  sourceType?: SourceClassification;
  sourceTitle?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface StudyPlanDay {
  day: string;
  focus: string;
  duration: string;
  activities: string[];
  completed?: boolean;
}

export interface StudyPlan {
  id?: string;
  userId?: string;
  title: string;
  examTarget?: string;
  examDate?: string;
  hoursPerWeek?: number;
  overview: string;
  weeklySchedule: StudyPlanDay[];
  highYieldTips: string[];
  createdAt?: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  date: string;
  read: boolean;
  type: "quiz" | "study" | "system" | "streak" | "sync";
}

export interface TextbookChunk {
  id: string;
  chapterTitle: string;
  sectionTitle?: string;
  pageRef?: string;
  content: string;
  orderIndex: number;
  definitions?: string[];
  learningObjectives?: string[];
}

export interface TextbookRecord {
  id: string;
  title: string;
  author: string;
  subject: string;
  course?: string;
  fileName: string;
  fileType: "pdf" | "docx" | "pptx" | "txt";
  status: "processing" | "ready" | "archived" | "failed";
  assignedGroup?: string;
  summary: string;
  chapterCount: number;
  extractedQuestionCount: number;
  chapters?: TextbookChunk[];
  keyDefinitions?: { term: string; definition: string }[];
  uploadedBy: string;
  createdAt: string;
  updatedAt?: string;
}

export interface ExploreSource {
  title: string;
  url: string;
  origin: "internal" | "external";
  snippet?: string;
  accessedAt?: string;
}

export interface ExploreResult {
  id?: string;
  query: string;
  sourceScope: "internal" | "external" | "hybrid";
  directAnswer: string;
  detailedExplanation: string;
  subtopics: string[];
  definitions: { term: string; definition: string }[];
  relatedQuestions: string[];
  internalMatches: ExploreSource[];
  externalSources: ExploreSource[];
  reliabilityNote?: string;
  saved?: boolean;
  createdAt: string;
}

export interface TutorMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  suggestedFollowUps?: string[];
}

export interface TutorConversation {
  id: string;
  userId: string;
  title: string;
  discipline: string;
  subject: string;
  academicLevel: string;
  explanationDepth: string;
  messages: TutorMessage[];
  saved: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StudentNote {
  id: string;
  userId: string;
  title: string;
  subject: string;
  noteType: "note" | "ai_explanation" | "search_result" | "question" | "resource_bookmark";
  content: string;
  sourceRef?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface AcademicResource {
  id: string;
  title: string;
  subject: string;
  resourceType: "guide" | "lecture" | "syllabus" | "image" | "link" | "reference";
  description: string;
  url?: string;
  createdBy: string;
  createdAt: string;
}

export interface CommunityAttachment {
  id?: string;
  fileName: string;
  storedFileName?: string;
  fileUrl: string;
  fileType: "image" | "file";
  mimeType?: string;
  sizeBytes?: number;
  uploadedBy?: string;
  uploadedByName?: string;
  uploadedAt?: string;
}

export interface StudyGroup {
  id: string;
  name: string;
  subject: string;
  courseCode?: string;
  topic?: string;
  examTarget?: string;
  description: string;
  visibility?: "public" | "private";
  profileImageUrl?: string;
  creatorId: string;
  creatorName?: string;
  adminIds?: string[];
  moderatorIds?: string[];
  memberCount?: number;
  status?: "active" | "closed";
  nextSession?: string;
  materials?: CommunityAttachment[];
  createdAt: string;
  updatedAt?: string;
}

export interface GroupMessage {
  id: string;
  authorId: string;
  authorName: string;
  authorRole?: string;
  text: string;
  replyToId?: string;
  replyToPreview?: string;
  replyToSender?: string;
  attachmentUrl?: string;
  attachmentName?: string;
  attachmentType?: "image" | "file";
  flagged?: boolean;
  edited?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface GroupMembership {
  id: string;
  groupId: string;
  userId: string;
  userName: string;
  userEmail?: string;
  role: "admin" | "moderator" | "member";
  status: "active" | "pending" | "removed";
  joinedAt: string;
  updatedAt?: string;
}

export interface GroupAnnouncement {
  id: string;
  groupId: string;
  title: string;
  body: string;
  authorId: string;
  authorName: string;
  isImportant?: boolean;
  createdAt: string;
}

export interface GroupInvitation {
  id: string;
  groupId: string;
  groupName: string;
  courseCode?: string;
  invitedUserId: string;
  invitedUserName?: string;
  invitedByUserId: string;
  invitedByName: string;
  status: "pending" | "accepted" | "declined";
  createdAt: string;
  updatedAt?: string;
}

export type SessionStatus = "upcoming" | "live" | "completed" | "cancelled";

export interface CommunitySession {
  id: string;
  title: string;
  description: string;
  courseCode: string;
  topic?: string;
  instructorId: string;
  instructorName: string;
  scheduledAt: string; // ISO datetime string
  durationMinutes: number;
  status: SessionStatus;
  meetingUrl?: string;
  recordingUrl?: string;
  materials?: CommunityAttachment[];
  attendeeCount?: number;
  createdBy: string;
  createdAt: string;
  updatedAt?: string;
}

export interface SessionRegistration {
  id: string;
  sessionId: string;
  userId: string;
  userName: string;
  userEmail?: string;
  reminderEnabled: boolean;
  attended?: boolean;
  registeredAt: string;
}

export interface SessionDiscussionMessage {
  id: string;
  sessionId: string;
  authorId: string;
  authorName: string;
  authorRole?: string;
  text: string;
  isQuestion?: boolean;
  edited?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface ModerationRecord {
  id: string;
  targetUserId: string;
  targetUserName?: string;
  action: "warn" | "suspend" | "reinstate" | "remove_content" | "dismiss_report" | "group_close" | "session_cancel";
  reason: string;
  relatedReportId?: string;
  moderatorId: string;
  moderatorName: string;
  createdAt: string;
}

export interface ChallengeRecord {
  id: string;
  title: string;
  description?: string;
  subject: string;
  cadence: "daily" | "weekly" | "subject" | "tournament";
  mode?: "individual" | "friends" | "random" | "subject" | "team" | "tournament" | "mixed";
  status?: "upcoming" | "active" | "completed" | "cancelled";
  eligibleCourses?: string[];
  questionCount?: number;
  difficulty?: string;
  durationSeconds: number;
  maxParticipants?: number;
  startsAt?: string;
  endsAt?: string;
  resultsPublished?: boolean;
  xpReward?: number;
  active: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt?: string;
}

export interface ChallengeSubmission {
  id: string;
  userId: string;
  displayName: string;
  challengeId: string;
  challengeTitle?: string;
  subject?: string;
  courseCode?: string;
  mode?: string;
  score: number;
  total: number;
  percentage?: number;
  xpEarned?: number;
  timeTakenSeconds?: number;
  receipt?: string;
  periodKey?: string;
  createdAt: string;
}

export interface PracticeChallengeAttempt {
  id: string;
  userId: string;
  displayName: string;
  title: string;
  subject: string;
  courseCode?: string;
  mode: string;
  score: number;
  total: number;
  percentage: number;
  xpEarned: number;
  timeTakenSeconds: number;
  createdAt: string;
}

export interface TutorHelpRequest {
  id: string;
  userId: string;
  userName: string;
  courseCode: string;
  topic: string;
  details: string;
  status: "open" | "claimed" | "resolved";
  helperId?: string;
  helperName?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface AiProviderConfig {
  defaultModel: string;
  routineModel?: string;
  reasoningModel?: string;
  tutorModel: string;
  exploreModel: string;
  textbookModel: string;
  questionGenModel: string;
  dailyLimitPerUser: number;
  enableExternalSearch: boolean;
  updatedAt?: string;
}

export interface AuditLog {
  id: string;
  actorId: string;
  actorEmail?: string;
  action: string;
  target: string;
  previousValue?: string;
  updatedValue?: string;
  createdAt: string;
}

export interface HeartDiseaseInput {
  patientName: string;
  age: number;
  sex: number; // 0 = Female, 1 = Male
  cp: number; // 0, 1, 2, 3
  trestbps: number;
  chol: number;
  fbs: number; // 0 or 1
  restecg: number; // 0, 1, 2
  thalach: number;
  exang: number; // 0 or 1
  oldpeak: number;
  slope: number; // 0, 1, 2
  ca: number; // 0, 1, 2, 3
  thal: number; // 1, 2, 3
}

export interface HeartDiseaseResult {
  patientName: string;
  prediction: string;
  predictionCode: number;
  probability: number;
  confidenceCategory: string;
  clinicalInputsSummary: Record<string, string | number>;
  modelInfo: {
    modelName: string;
    modelFile: string;
    pipeline: string;
    dataset: string;
    evaluationMetrics: {
      accuracy: string;
      precision: string;
      recall: string;
      f1Score: string;
      rocAuc: string;
    };
  };
  disclaimer: string;
}

export interface SearchResultItem {
  id: string;
  title: string;
  type: "Subject" | "Topic" | "Question" | "AI Tool" | "Resource";
  description: string;
  linkAction: () => void;
}

export interface AcademicCourse {
  id: string;
  code: string;
  title: string;
  description: string;
  academicLevel: string;
  semester: string;
  category: string;
  topics: string[];
  outlineSummary?: string;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt?: string;
}

export interface EnglishQuestion {
  id: string;
  question: string;
  passage?: string;
  questionType?: QuestionType;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  correct_answer: string;
  topic: string;
  difficulty: QuestionDifficulty;
  academicLevel: string;
  examCategory: string;
  explanation: string;
  diagramUrl?: string;
  sourceClassification: SourceClassification;
  reviewStatus: ReviewStatus;
  dedupClusterId?: string;
  dedupStatus?: "unique" | "archived_duplicate" | "kept_both" | "merged_target";
  duplicateOfId?: string;
  mergedFromIds?: string[];
  createdBy: string;
  createdAt: string;
  updatedAt?: string;
}

export type MaterialType =
  | "pdf"
  | "docx"
  | "pptx"
  | "image"
  | "outline"
  | "notes"
  | "video"
  | "other";

export interface LearningMaterial {
  id: string;
  title: string;
  description: string;
  courseId: string;
  courseCode: string;
  courseTitle: string;
  academicLevel: string;
  semester: string;
  topic: string;
  materialType: MaterialType;
  fileName: string;
  storedFileName?: string;
  fileUrl: string;
  mimeType?: string;
  fileSizeBytes?: number;
  isPublished: boolean;
  uploadedBy: string;
  createdAt: string;
  updatedAt?: string;
}

export interface UploadHistoryRecord {
  id: string;
  bankScope: "course" | "english" | "materials";
  fileName: string;
  format: string;
  courseCode?: string;
  totalRows: number;
  importedCount: number;
  skippedCount: number;
  errorCount: number;
  errors: string[];
  uploadedBy: string;
  uploadedByEmail?: string;
  createdAt: string;
}

export interface QuestionBookmark {
  id: string;
  userId: string;
  questionId: string;
  bankScope: "course" | "english";
  courseCode?: string;
  subject: string;
  topic: string;
  questionPreview: string;
  correctAnswer: string;
  explanation: string;
  createdAt: string;
}

export interface StudentUpload {
  id: string;
  userId: string;
  title: string;
  fileName: string;
  storedFileName: string;
  fileUrl: string;
  fileType: "pdf" | "docx" | "pptx" | "txt" | "image" | "other";
  mimeType: string;
  fileSizeBytes: number;
  courseCode?: string;
  retentionDays: number;
  expiresAt: string;
  extractedTextPreview?: string;
  aiOutputs?: Record<string, string>;
  createdAt: string;
  updatedAt?: string;
}

export interface CommunityDiscussion {
  id: string;
  courseId?: string;
  courseCode: string;
  courseTitle?: string;
  topic: string;
  title: string;
  body: string;
  authorId: string;
  authorName: string;
  authorRole?: string;
  likes: number;
  likedBy?: string[];
  bookmarkedBy?: string[];
  replyCount: number;
  acceptedReplyId?: string;
  status: "active" | "hidden" | "removed";
  isReported?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface DiscussionReply {
  id: string;
  discussionId: string;
  parentReplyId?: string;
  body: string;
  authorId: string;
  authorName: string;
  authorRole?: string;
  likes: number;
  likedBy?: string[];
  isAccepted?: boolean;
  status: "active" | "hidden" | "removed";
  createdAt: string;
}

export interface CommunityMembership {
  id: string;
  userId: string;
  courseId: string;
  courseCode: string;
  courseTitle: string;
  joinedAt: string;
}

export interface SharedResource {
  id: string;
  title: string;
  description: string;
  courseId?: string;
  courseCode: string;
  topic: string;
  fileName: string;
  storedFileName?: string;
  fileUrl: string;
  fileType: string;
  fileSizeBytes?: number;
  visibility: "shared" | "private";
  ownerId: string;
  ownerName: string;
  isReported?: boolean;
  status: "active" | "hidden" | "removed";
  verificationLabel: "student_shared";
  createdAt: string;
}

export interface DirectMessageThread {
  id: string;
  participants: string[];
  participantNames: Record<string, string>;
  lastMessage: string;
  lastMessageAt: string;
  lastSenderId?: string;
  unreadCounts?: Record<string, number>;
  lastReadAt?: Record<string, string>;
  courseContext?: string;
  createdAt: string;
}

export interface DirectMessage {
  id: string;
  threadId: string;
  senderId: string;
  senderName: string;
  text: string;
  resourceUrl?: string;
  attachmentUrl?: string;
  attachmentName?: string;
  attachmentType?: "image" | "file";
  attachmentMime?: string;
  replyToId?: string;
  replyToPreview?: string;
  replyToSender?: string;
  readBy?: string[];
  flagged?: boolean;
  edited?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface ContentReport {
  id: string;
  targetType: "discussion" | "reply" | "shared_resource" | "group_message" | "dm_message" | "user";
  targetId: string;
  parentId?: string;
  targetPreview: string;
  reason: "copyright" | "misleading" | "spam" | "inappropriate" | "harassment" | "other";
  details?: string;
  reporterId: string;
  reporterName: string;
  status: "open" | "reviewed" | "action_taken" | "dismissed";
  resolutionNote?: string;
  reviewedBy?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface AppNotification {
  id: string;
  userId: string;
  title: string;
  message: string;
  type:
    | "reply"
    | "comment"
    | "mention"
    | "group"
    | "reaction"
    | "resource"
    | "announcement"
    | "system"
    | "quiz"
    | "sync"
    | "message"
    | "session"
    | "invitation";
  read: boolean;
  linkTab?: string;
  createdAt: string;
}

export interface Announcement {
  id: string;
  title: string;
  message: string;
  priority: "normal" | "important" | "urgent";
  targetScope: "all" | "course";
  courseCode?: string;
  authorId: string;
  authorName: string;
  isActive: boolean;
  createdAt: string;
}

export interface PlatformConfig {
  studentUploadRetentionDays: number;
  maxStudentUploadMb: number;
  maxLibraryUploadMb: number;
  allowStudentCommunityPosting: boolean;
  allowPrivateMessaging: boolean;
  allowSharedResources: boolean;
  updatedAt?: string;
}

export interface MaterialBookmark {
  id: string;
  userId: string;
  materialId: string;
  title: string;
  courseCode: string;
  fileUrl: string;
  materialType: string;
  createdAt: string;
}

export type DedupReviewDecision =
  | "confirmed_duplicate"
  | "not_duplicate"
  | "kept_both"
  | "retained_preferred"
  | "merged_metadata"
  | "excluded"
  | "restored";

export interface DedupReviewRecord {
  id: string;
  pairKey: string;
  primaryId: string;
  secondaryId: string;
  category: string;
  confidence: number;
  decision: DedupReviewDecision;
  retainedId?: string;
  archivedId?: string;
  notes?: string;
  actorId: string;
  actorEmail?: string;
  createdAt: string;
}

export interface DedupExclusionRecord {
  id: string;
  pairKey: string;
  primaryId: string;
  secondaryId: string;
  decision: "not_duplicate" | "kept_both" | "excluded";
  reason: string;
  primaryPreview?: string;
  secondaryPreview?: string;
  createdBy: string;
  createdByEmail?: string;
  createdAt: string;
}

export interface QuestionBackupSnapshot {
  id: string;
  bankScope: "course" | "english";
  questionId: string;
  action: DedupReviewDecision;
  relatedPairKey?: string;
  previousData: Record<string, any>;
  restoredAt?: string;
  createdBy: string;
  createdByEmail?: string;
  createdAt: string;
}

export interface DedupSettingsRecord {
  id: string;
  nearMinScore: number;
  semanticMinScore: number;
  templateMinScore: number;
  reviewBandLow: number;
  aiVerifyBorderline: boolean;
  crossCourseCheck: boolean;
  updatedBy?: string;
  updatedAt: string;
}
