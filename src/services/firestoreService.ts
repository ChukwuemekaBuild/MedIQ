import {
  collection,
  doc,
  documentId,
  getCountFromServer,
  getDocs,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  orderBy,
  writeBatch,
  startAfter,
  DocumentSnapshot,
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "../firebase";
import {
  TextbookRecord,
  TextbookChunk,
  Question,
  QuizAttempt,
  ExploreResult,
  TutorConversation,
  Flashcard,
  StudyPlan,
  StudentNote,
  AcademicResource,
  ChallengeRecord,
  ChallengeSubmission,
  AiProviderConfig,
  AuditLog,
  JambConfig,
  AcademicCourse,
  EnglishQuestion,
  LearningMaterial,
  UploadHistoryRecord,
  QuestionBookmark,
  MaterialBookmark,
  StudentUpload,
  AppNotification,
  Announcement,
  PlatformConfig,
  PracticeChallengeAttempt,
  DedupReviewRecord,
  DedupExclusionRecord,
  QuestionBackupSnapshot,
  DedupSettingsRecord,
} from "../types";
import { buildStarterCourses } from "../data/initialCourses";
import {
  cachedFetch,
  invalidateCacheKey,
  invalidateCachePrefix,
  userCacheKey,
} from "../utils/firebaseCache";
import {
  trackCacheHit,
  trackFirestoreDelete,
  trackFirestoreRead,
  trackFirestoreWrite,
} from "../utils/firebaseUsageTracker";

export const makeDocId = (prefix: string) =>
  `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

// Helper to safely strip undefined fields before Firestore writes
function clean<T extends Record<string, any>>(obj: T): T {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

const TTL = {
  CONFIG: 30 * 60_000, // 30m
  COURSES: 15 * 60_000, // 15m
  MATERIALS: 15 * 60_000, // 15m
  QUESTIONS: 10 * 60_000, // 10m
  ANNOUNCEMENTS: 10 * 60_000, // 10m
  CHALLENGES: 10 * 60_000, // 10m
  USER_DATA: 5 * 60_000, // 5m
  ATTEMPTS: 3 * 60_000, // 3m
  LEADERBOARD: 2 * 60_000, // 2m
  ADMIN_LIST: 3 * 60_000, // 3m
  NOTIFICATIONS: 2 * 60_000, // 2m
};

// Generic server-side count helper (1 billed read unit per up to 1,000 index entries)
export async function fetchCollectionCount(
  collectionName: string,
  constraints: any[] = []
): Promise<number> {
  try {
    const q = constraints.length
      ? query(collection(db, collectionName), ...constraints)
      : collection(db, collectionName);
    const snap = await getCountFromServer(q);
    trackFirestoreRead(collectionName, 1);
    return snap.data().count;
  } catch {
    return 0;
  }
}

export function isSafeHttpOrLocalUrl(url?: string): boolean {
  if (!url || typeof url !== "string") return false;
  return /^(\/|https?:\/\/)/i.test(url.trim());
}

// ==========================================
// TEXTBOOKS
// ==========================================
export async function fetchTextbooks(includeAll = false, forceRefresh = false): Promise<TextbookRecord[]> {
  const key = includeAll ? "textbooks:all" : "textbooks:ready";
  return cachedFetch(
    key,
    async () => {
      try {
        const q = includeAll
          ? query(collection(db, "textbooks"), limit(50))
          : query(collection(db, "textbooks"), where("status", "==", "ready"), limit(50));
        const snap = await getDocs(q);
        trackFirestoreRead("textbooks", snap.docs.length);
        return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      } catch (e) {
        handleFirestoreError(e, OperationType.LIST, "textbooks");
      }
    },
    {
      ttlMs: TTL.MATERIALS,
      forceRefresh,
      onCacheHit: (v) => trackCacheHit("textbooks", v.length || 1),
    }
  );
}

export async function saveTextbook(record: TextbookRecord, chunks: TextbookChunk[] = []): Promise<void> {
  try {
    const ref = doc(db, "textbooks", record.id);
    const { chapters, ...meta } = record;
    const batch = writeBatch(db);
    batch.set(ref, clean({ ...meta, createdAt: record.createdAt || new Date().toISOString() }));

    for (let i = 0; i < Math.min(chunks.length, 400); i++) {
      const ch = chunks[i];
      const chunkId = ch.id || `ch_${i}`;
      batch.set(
        doc(db, "textbooks", record.id, "chunks", chunkId),
        clean({
          chapterTitle: ch.chapterTitle.slice(0, 200),
          sectionTitle: (ch.sectionTitle || "").slice(0, 200),
          pageRef: (ch.pageRef || "").slice(0, 80),
          content: ch.content.slice(0, 12000),
          orderIndex: i,
        })
      );
    }
    await batch.commit();
    trackFirestoreWrite("textbooks", 1 + Math.min(chunks.length, 400));
    invalidateCachePrefix("textbooks:");
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `textbooks/${record.id}`);
  }
}

export async function fetchTextbookChunks(textbookId: string, forceRefresh = false): Promise<TextbookChunk[]> {
  const key = `textbooks:chunks:${textbookId}`;
  return cachedFetch(
    key,
    async () => {
      try {
        const q = query(
          collection(db, "textbooks", textbookId, "chunks"),
          orderBy("orderIndex", "asc"),
          limit(100)
        );
        const snap = await getDocs(q);
        trackFirestoreRead("textbooks/chunks", snap.docs.length);
        return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      } catch (e) {
        handleFirestoreError(e, OperationType.LIST, `textbooks/${textbookId}/chunks`);
      }
    },
    {
      ttlMs: TTL.MATERIALS,
      forceRefresh,
      onCacheHit: (v) => trackCacheHit("textbooks/chunks", v.length || 1),
    }
  );
}

export async function updateTextbookStatus(id: string, status: TextbookRecord["status"]) {
  try {
    await updateDoc(doc(db, "textbooks", id), { status, updatedAt: new Date().toISOString() });
    trackFirestoreWrite("textbooks", 1);
    invalidateCachePrefix("textbooks:");
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `textbooks/${id}`);
  }
}

export async function deleteTextbook(id: string) {
  try {
    await deleteDoc(doc(db, "textbooks", id));
    trackFirestoreDelete("textbooks", 1);
    invalidateCachePrefix("textbooks:");
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `textbooks/${id}`);
  }
}

// ==========================================
// QUESTIONS (CACHED + PAGINATED)
// ==========================================
export async function fetchBankQuestions(
  includePending = false,
  maxLimit = 2500,
  forceRefresh = false
): Promise<Question[]> {
  const key = `questions:${includePending ? "all" : "pub"}:${maxLimit}`;
  return cachedFetch(
    key,
    async () => {
      try {
        const pageSize = Math.min(500, Math.max(1, maxLimit));
        const all: Question[] = [];
        let cursor: DocumentSnapshot | null = null;
        while (all.length < maxLimit) {
          const batchLimit = Math.min(pageSize, maxLimit - all.length);
          const constraints: any[] = [];
          if (!includePending) {
            constraints.push(where("reviewStatus", "in", ["approved", "published"]));
          }
          if (cursor) {
            constraints.push(startAfter(cursor));
          }
          constraints.push(limit(batchLimit));
          const snap = await getDocs(query(collection(db, "questions"), ...constraints));
          trackFirestoreRead("questions", snap.docs.length);
          if (snap.empty) break;
          for (const d of snap.docs) {
            all.push({ id: d.id, ...(d.data() as any) });
          }
          if (snap.docs.length < batchLimit) break;
          cursor = snap.docs[snap.docs.length - 1];
        }
        return all;
      } catch (e) {
        handleFirestoreError(e, OperationType.LIST, "questions");
      }
    },
    {
      ttlMs: TTL.QUESTIONS,
      forceRefresh,
      onCacheHit: (v) => trackCacheHit("questions", v.length || 1),
    }
  );
}

export async function fetchBankQuestionsPage(options: {
  includeAll?: boolean;
  pageSize?: number;
  cursor?: DocumentSnapshot | null;
  courseId?: string;
}): Promise<{ items: Question[]; lastDoc: DocumentSnapshot | null; hasMore: boolean }> {
  const { includeAll = false, pageSize = 50, cursor = null, courseId } = options;
  try {
    const constraints: any[] = [];
    if (!includeAll) {
      constraints.push(where("reviewStatus", "in", ["approved", "published"]));
    }
    if (courseId) {
      constraints.push(where("courseId", "==", courseId));
    }
    constraints.push(orderBy(documentId()));
    if (cursor) {
      constraints.push(startAfter(cursor));
    }
    constraints.push(limit(pageSize + 1));
    const snap = await getDocs(query(collection(db, "questions"), ...constraints));
    trackFirestoreRead("questions", snap.docs.length);
    const hasMore = snap.docs.length > pageSize;
    const docs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    return {
      items: docs.map((d) => ({ id: d.id, ...(d.data() as any) })),
      lastDoc: docs.length > 0 ? docs[docs.length - 1] : null,
      hasMore,
    };
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, "questions");
  }
}

export async function saveBankQuestion(question: Question, uid: string): Promise<void> {
  try {
    await setDoc(
      doc(db, "questions", question.id),
      clean({
        question: question.question.slice(0, 2000),
        questionType: question.questionType || "mcq",
        option_a: (question.option_a || "").slice(0, 500),
        option_b: (question.option_b || "").slice(0, 500),
        option_c: (question.option_c || "").slice(0, 500),
        option_d: (question.option_d || "").slice(0, 500),
        correct_answer: String(question.correct_answer).slice(0, 1000),
        subject: (question.subject || question.courseCode || "General").slice(0, 120),
        topic: (question.topic || "General").slice(0, 160),
        difficulty: question.difficulty || "Intermediate",
        explanation: (question.explanation || "").slice(0, 3000),
        reasoning: (question.reasoning || "").slice(0, 2000),
        source: question.source || {
          title: "MedIQ Bank",
          author: "Academic Committee",
          reference: "",
        },
        sourceClassification: question.sourceClassification || "AI-GENERATED",
        reviewStatus: question.reviewStatus || "pending",
        courseId: (question.courseId || "").slice(0, 128),
        courseCode: (question.courseCode || "").slice(0, 40),
        courseTitle: (question.courseTitle || "").slice(0, 200),
        academicLevel: (question.academicLevel || "").slice(0, 80),
        semester: (question.semester || "").slice(0, 80),
        examCategory: (question.examCategory || "").slice(0, 80),
        diagramUrl: (question.diagramUrl || "").slice(0, 500),
        textbookId: question.textbookId || "",
        chapter: (question.chapter || "").slice(0, 200),
        sectionRef: (question.sectionRef || "").slice(0, 200),
        pageRef: (question.pageRef || "").slice(0, 80),
        learningObjective: question.learningObjective ? question.learningObjective.slice(0, 500) : undefined,
        dedupClusterId: question.dedupClusterId ? question.dedupClusterId.slice(0, 120) : undefined,
        dedupStatus: question.dedupStatus || undefined,
        duplicateOfId: question.duplicateOfId ? question.duplicateOfId.slice(0, 160) : undefined,
        mergedFromIds: Array.isArray(question.mergedFromIds) ? question.mergedFromIds.slice(0, 30) : undefined,
        createdBy: question.createdBy || uid,
        createdAt: question.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })
    );
    trackFirestoreWrite("questions", 1);
    invalidateCachePrefix("questions:");
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `questions/${question.id}`);
  }
}

export async function batchSaveBankQuestions(questions: Question[], uid: string): Promise<void> {
  const chunkSize = 400; // safely below Firestore 500-op batch limit
  for (let i = 0; i < questions.length; i += chunkSize) {
    const chunk = questions.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    const now = new Date().toISOString();
    for (const q of chunk) {
      batch.set(
        doc(db, "questions", q.id),
        clean({
          question: q.question.slice(0, 2000),
          questionType: q.questionType || "mcq",
          option_a: (q.option_a || "").slice(0, 500),
          option_b: (q.option_b || "").slice(0, 500),
          option_c: (q.option_c || "").slice(0, 500),
          option_d: (q.option_d || "").slice(0, 500),
          correct_answer: String(q.correct_answer).slice(0, 1000),
          subject: (q.subject || q.courseCode || "General").slice(0, 120),
          topic: (q.topic || "General").slice(0, 160),
          difficulty: q.difficulty || "Medium",
          explanation: (q.explanation || "").slice(0, 3000),
          reasoning: (q.reasoning || "").slice(0, 2000),
          source: q.source || { title: "Bulk Import", author: "Admin", reference: q.courseCode || "Import" },
          sourceClassification: q.sourceClassification || "VERIFIED",
          reviewStatus: q.reviewStatus || "published",
          courseId: (q.courseId || "").slice(0, 128),
          courseCode: (q.courseCode || "").slice(0, 40),
          courseTitle: (q.courseTitle || "").slice(0, 200),
          academicLevel: (q.academicLevel || "").slice(0, 80),
          semester: (q.semester || "").slice(0, 80),
          examCategory: (q.examCategory || "").slice(0, 80),
          diagramUrl: (q.diagramUrl || "").slice(0, 500),
          textbookId: q.textbookId || undefined,
          chapter: q.chapter ? q.chapter.slice(0, 200) : undefined,
          sectionRef: q.sectionRef ? q.sectionRef.slice(0, 200) : undefined,
          pageRef: q.pageRef ? q.pageRef.slice(0, 80) : undefined,
          learningObjective: q.learningObjective ? q.learningObjective.slice(0, 500) : undefined,
          dedupClusterId: q.dedupClusterId ? q.dedupClusterId.slice(0, 120) : undefined,
          dedupStatus: q.dedupStatus || undefined,
          duplicateOfId: q.duplicateOfId ? q.duplicateOfId.slice(0, 160) : undefined,
          mergedFromIds: Array.isArray(q.mergedFromIds) ? q.mergedFromIds.slice(0, 30) : undefined,
          createdBy: q.createdBy || uid,
          createdAt: q.createdAt || now,
          updatedAt: now,
        })
      );
    }
    try {
      await batch.commit();
      trackFirestoreWrite("questions", chunk.length);
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, "questions/batch");
    }
  }
  invalidateCachePrefix("questions:");
}

export async function deleteBankQuestion(id: string) {
  try {
    await deleteDoc(doc(db, "questions", id));
    trackFirestoreDelete("questions", 1);
    invalidateCachePrefix("questions:");
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `questions/${id}`);
  }
}

// ==========================================
// QUIZ ATTEMPTS & ACTIVE SESSIONS
// ==========================================
export async function fetchUserAttempts(uid: string, forceRefresh = false): Promise<QuizAttempt[]> {
  const key = userCacheKey(uid, "attempts");
  return cachedFetch(
    key,
    async () => {
      try {
        const q = query(
          collection(db, "quizAttempts"),
          where("userId", "==", uid),
          limit(100)
        );
        const snap = await getDocs(q);
        trackFirestoreRead("quizAttempts", snap.docs.length);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) }))
          .sort((a, b) => (b.createdAt || b.date || "").localeCompare(a.createdAt || a.date || ""));
      } catch (e) {
        handleFirestoreError(e, OperationType.LIST, "quizAttempts");
      }
    },
    {
      ttlMs: TTL.ATTEMPTS,
      forceRefresh,
      onCacheHit: (v) => trackCacheHit("quizAttempts", v.length || 1),
    }
  );
}

export async function saveQuizAttempt(attempt: QuizAttempt, uid: string): Promise<void> {
  try {
    await setDoc(
      doc(db, "quizAttempts", attempt.id),
      clean({
        userId: uid,
        subject: attempt.subject.slice(0, 120),
        courseId: attempt.courseId ? attempt.courseId.slice(0, 128) : undefined,
        courseCode: attempt.courseCode ? attempt.courseCode.trim().toUpperCase().slice(0, 40) : undefined,
        topic: (attempt.topic || "All").slice(0, 160),
        mode: attempt.mode || "Timed CBT",
        difficulty: attempt.difficulty || "All",
        sessionId: attempt.sessionId ? attempt.sessionId.slice(0, 128) : undefined,
        questionIds: Array.isArray(attempt.questionIds) ? attempt.questionIds.slice(0, 100) : undefined,
        totalQuestions: attempt.totalQuestions,
        correctCount: attempt.correctCount,
        incorrectCount: attempt.incorrectCount,
        unansweredCount: attempt.unansweredCount ?? 0,
        scorePercentage: attempt.scorePercentage,
        timeTakenSeconds: attempt.timeTakenSeconds,
        date: attempt.date,
        isSynced: true,
        userAnswers: (attempt.userAnswers || []).slice(0, 100),
        createdAt: new Date().toISOString(),
      })
    );
    trackFirestoreWrite("quizAttempts", 1);
    invalidateCacheKey(userCacheKey(uid, "attempts"));
    invalidateCachePrefix("admin:attempts");
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, `quizAttempts/${attempt.id}`);
  }
}

export async function saveActiveExamSession(uid: string, payload: Record<string, any>) {
  try {
    await setDoc(
      doc(db, "activeExamSessions", `session_${uid}`),
      clean({ ...payload, userId: uid, updatedAt: new Date().toISOString() })
    );
    trackFirestoreWrite("activeExamSessions", 1);
  } catch {
    // Non-fatal background snapshot
  }
}

export async function clearActiveExamSession(uid: string) {
  try {
    await deleteDoc(doc(db, "activeExamSessions", `session_${uid}`));
    trackFirestoreDelete("activeExamSessions", 1);
  } catch {
    // Ignore missing session
  }
}

export async function loadActiveExamSession(uid: string): Promise<Record<string, any> | null> {
  try {
    const snap = await getDoc(doc(db, "activeExamSessions", `session_${uid}`));
    trackFirestoreRead("activeExamSessions", 1);
    return snap.exists() ? (snap.data() as Record<string, any>) : null;
  } catch {
    return null;
  }
}

// ==========================================
// EXPLORE SEARCH HISTORY
// ==========================================
export async function fetchSearchHistory(uid: string, forceRefresh = false): Promise<ExploreResult[]> {
  const key = userCacheKey(uid, "searchHistory");
  return cachedFetch(
    key,
    async () => {
      try {
        const q = query(collection(db, "searchHistory"), where("userId", "==", uid), limit(40));
        const snap = await getDocs(q);
        trackFirestoreRead("searchHistory", snap.docs.length);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) }))
          .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
      } catch (e) {
        handleFirestoreError(e, OperationType.LIST, "searchHistory");
      }
    },
    {
      ttlMs: TTL.USER_DATA,
      forceRefresh,
      onCacheHit: (v) => trackCacheHit("searchHistory", v.length || 1),
    }
  );
}

export async function saveSearchResult(uid: string, result: ExploreResult): Promise<string> {
  const id = result.id || makeDocId("srch");
  try {
    await setDoc(
      doc(db, "searchHistory", id),
      clean({
        userId: uid,
        query: result.query.slice(0, 500),
        sourceScope: result.sourceScope,
        directAnswer: result.directAnswer.slice(0, 8000),
        detailedExplanation: (result.detailedExplanation || "").slice(0, 8000),
        subtopics: (result.subtopics || []).slice(0, 10),
        definitions: (result.definitions || []).slice(0, 10),
        relatedQuestions: (result.relatedQuestions || []).slice(0, 8),
        internalMatches: (result.internalMatches || []).slice(0, 10),
        externalSources: (result.externalSources || []).slice(0, 10),
        reliabilityNote: (result.reliabilityNote || "").slice(0, 500),
        saved: Boolean(result.saved),
        createdAt: result.createdAt || new Date().toISOString(),
      })
    );
    trackFirestoreWrite("searchHistory", 1);
    invalidateCacheKey(userCacheKey(uid, "searchHistory"));
    return id;
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `searchHistory/${id}`);
  }
}

export async function toggleSearchSaved(id: string, saved: boolean, uid?: string) {
  try {
    await updateDoc(doc(db, "searchHistory", id), { saved });
    trackFirestoreWrite("searchHistory", 1);
    if (uid) invalidateCacheKey(userCacheKey(uid, "searchHistory"));
    else invalidateCachePrefix("u:");
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `searchHistory/${id}`);
  }
}

// ==========================================
// AI TUTOR CONVERSATIONS
// ==========================================
export async function fetchTutorConversations(uid: string, forceRefresh = false): Promise<TutorConversation[]> {
  const key = userCacheKey(uid, "tutorConvs");
  return cachedFetch(
    key,
    async () => {
      try {
        const q = query(collection(db, "tutorConversations"), where("userId", "==", uid), limit(40));
        const snap = await getDocs(q);
        trackFirestoreRead("tutorConversations", snap.docs.length);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) }))
          .sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
      } catch (e) {
        handleFirestoreError(e, OperationType.LIST, "tutorConversations");
      }
    },
    {
      ttlMs: TTL.USER_DATA,
      forceRefresh,
      onCacheHit: (v) => trackCacheHit("tutorConversations", v.length || 1),
    }
  );
}

export async function saveTutorConversation(conv: TutorConversation): Promise<void> {
  try {
    await setDoc(
      doc(db, "tutorConversations", conv.id),
      clean({
        ...conv,
        title: conv.title.slice(0, 200),
        messages: conv.messages.slice(-40),
        updatedAt: new Date().toISOString(),
      })
    );
    trackFirestoreWrite("tutorConversations", 1);
    if (conv.userId) invalidateCacheKey(userCacheKey(conv.userId, "tutorConvs"));
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `tutorConversations/${conv.id}`);
  }
}

export async function deleteTutorConversation(id: string, uid?: string) {
  try {
    await deleteDoc(doc(db, "tutorConversations", id));
    trackFirestoreDelete("tutorConversations", 1);
    if (uid) invalidateCacheKey(userCacheKey(uid, "tutorConvs"));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `tutorConversations/${id}`);
  }
}

// ==========================================
// FLASHCARDS (SM-2)
// ==========================================
export async function fetchFlashcards(uid: string, forceRefresh = false): Promise<Flashcard[]> {
  const key = userCacheKey(uid, "flashcards");
  return cachedFetch(
    key,
    async () => {
      try {
        const q = query(collection(db, "flashcards"), where("userId", "==", uid), limit(200));
        const snap = await getDocs(q);
        trackFirestoreRead("flashcards", snap.docs.length);
        return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      } catch (e) {
        handleFirestoreError(e, OperationType.LIST, "flashcards");
      }
    },
    {
      ttlMs: TTL.USER_DATA,
      forceRefresh,
      onCacheHit: (v) => trackCacheHit("flashcards", v.length || 1),
    }
  );
}

export async function saveFlashcard(uid: string, card: Flashcard): Promise<void> {
  try {
    const now = new Date().toISOString();
    await setDoc(
      doc(db, "flashcards", card.id),
      clean({
        userId: uid,
        front: card.front.slice(0, 1000),
        back: card.back.slice(0, 2000),
        category: card.category.slice(0, 120),
        collection: (card.collection || card.category).slice(0, 120),
        courseCode: card.courseCode ? card.courseCode.trim().toUpperCase().slice(0, 40) : undefined,
        topic: card.topic ? card.topic.trim().slice(0, 160) : undefined,
        hint: (card.hint || "").slice(0, 400),
        difficult: Boolean(card.difficult),
        isMastered: Boolean(card.isMastered),
        isPublic: Boolean(card.isPublic),
        easeFactor: card.easeFactor ?? 2.5,
        intervalDays: card.intervalDays ?? 0,
        repetitions: card.repetitions ?? 0,
        revisionCount: card.revisionCount ?? 0,
        lastReviewedAt: card.lastReviewedAt || undefined,
        nextReviewDate: card.nextReviewDate || now.split("T")[0],
        sourceType: card.sourceType || "STUDENT-CREATED",
        sourceTitle: card.sourceTitle ? card.sourceTitle.slice(0, 200) : undefined,
        createdAt: card.createdAt || now,
        updatedAt: now,
      })
    );
    trackFirestoreWrite("flashcards", 1);
    invalidateCacheKey(userCacheKey(uid, "flashcards"));
    if (card.isPublic) invalidateCachePrefix("flashcards:public");
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `flashcards/${card.id}`);
  }
}

export async function updateFlashcard(id: string, data: Partial<Flashcard>, uid?: string): Promise<void> {
  try {
    const payload: Record<string, any> = { updatedAt: new Date().toISOString() };
    if (data.front !== undefined) payload.front = data.front.slice(0, 1000);
    if (data.back !== undefined) payload.back = data.back.slice(0, 2000);
    if (data.category !== undefined) payload.category = data.category.slice(0, 120);
    if (data.collection !== undefined) payload.collection = data.collection.slice(0, 120);
    if (data.courseCode !== undefined) payload.courseCode = data.courseCode.trim().toUpperCase().slice(0, 40);
    if (data.topic !== undefined) payload.topic = data.topic.trim().slice(0, 160);
    if (data.hint !== undefined) payload.hint = data.hint.slice(0, 400);
    if (data.difficult !== undefined) payload.difficult = Boolean(data.difficult);
    if (data.isMastered !== undefined) payload.isMastered = Boolean(data.isMastered);
    if (data.isPublic !== undefined) payload.isPublic = Boolean(data.isPublic);
    if (data.easeFactor !== undefined) payload.easeFactor = data.easeFactor;
    if (data.intervalDays !== undefined) payload.intervalDays = data.intervalDays;
    if (data.repetitions !== undefined) payload.repetitions = data.repetitions;
    if (data.revisionCount !== undefined) payload.revisionCount = data.revisionCount;
    if (data.lastReviewedAt !== undefined) payload.lastReviewedAt = data.lastReviewedAt;
    if (data.nextReviewDate !== undefined) payload.nextReviewDate = data.nextReviewDate;
    if (data.sourceType !== undefined) payload.sourceType = data.sourceType;
    if (data.sourceTitle !== undefined) payload.sourceTitle = data.sourceTitle.slice(0, 200);
    await updateDoc(doc(db, "flashcards", id), clean(payload));
    trackFirestoreWrite("flashcards", 1);
    if (uid) invalidateCacheKey(userCacheKey(uid, "flashcards"));
    if (data.isPublic !== undefined) invalidateCachePrefix("flashcards:public");
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `flashcards/${id}`);
  }
}

export async function fetchPublicFlashcards(courseCode?: string, forceRefresh = false): Promise<Flashcard[]> {
  const scope = courseCode && courseCode !== "ALL" ? courseCode.trim().toUpperCase() : "ALL";
  const key = `flashcards:public:${scope}`;
  return cachedFetch(
    key,
    async () => {
      try {
        const constraints: any[] = [where("isPublic", "==", true)];
        if (scope !== "ALL") {
          constraints.push(where("courseCode", "==", scope));
        }
        constraints.push(limit(80));
        const snap = await getDocs(query(collection(db, "flashcards"), ...constraints));
        trackFirestoreRead("flashcards", snap.docs.length);
        return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as Flashcard));
      } catch (e) {
        handleFirestoreError(e, OperationType.LIST, "flashcards");
      }
    },
    {
      ttlMs: TTL.MATERIALS,
      forceRefresh,
      onCacheHit: (v) => trackCacheHit("flashcards", v.length || 1),
    }
  );
}

export async function deleteFlashcard(id: string, uid?: string) {
  try {
    await deleteDoc(doc(db, "flashcards", id));
    trackFirestoreDelete("flashcards", 1);
    if (uid) invalidateCacheKey(userCacheKey(uid, "flashcards"));
    invalidateCachePrefix("flashcards:public");
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `flashcards/${id}`);
  }
}

// ==========================================
// STUDY PLANS
// ==========================================
export async function fetchStudyPlans(uid: string, forceRefresh = false): Promise<StudyPlan[]> {
  const key = userCacheKey(uid, "studyPlans");
  return cachedFetch(
    key,
    async () => {
      try {
        const q = query(collection(db, "studyPlans"), where("userId", "==", uid), limit(30));
        const snap = await getDocs(q);
        trackFirestoreRead("studyPlans", snap.docs.length);
        return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      } catch (e) {
        handleFirestoreError(e, OperationType.LIST, "studyPlans");
      }
    },
    {
      ttlMs: TTL.USER_DATA,
      forceRefresh,
      onCacheHit: (v) => trackCacheHit("studyPlans", v.length || 1),
    }
  );
}

export async function saveStudyPlan(uid: string, plan: StudyPlan): Promise<string> {
  const id = plan.id || makeDocId("plan");
  try {
    await setDoc(
      doc(db, "studyPlans", id),
      clean({
        userId: uid,
        title: plan.title.slice(0, 200),
        examTarget: (plan.examTarget || plan.title).slice(0, 200),
        examDate: plan.examDate || "",
        hoursPerWeek: plan.hoursPerWeek ?? 15,
        overview: plan.overview || "",
        weeklySchedule: plan.weeklySchedule || [],
        highYieldTips: plan.highYieldTips || [],
        createdAt: plan.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })
    );
    trackFirestoreWrite("studyPlans", 1);
    invalidateCacheKey(userCacheKey(uid, "studyPlans"));
    return id;
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `studyPlans/${id}`);
  }
}

export async function deleteStudyPlan(id: string, uid?: string) {
  try {
    await deleteDoc(doc(db, "studyPlans", id));
    trackFirestoreDelete("studyPlans", 1);
    if (uid) invalidateCacheKey(userCacheKey(uid, "studyPlans"));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `studyPlans/${id}`);
  }
}

// ==========================================
// STUDENT NOTES
// ==========================================
export async function fetchNotes(uid: string, forceRefresh = false): Promise<StudentNote[]> {
  const key = userCacheKey(uid, "notes");
  return cachedFetch(
    key,
    async () => {
      try {
        const q = query(collection(db, "notes"), where("userId", "==", uid), limit(150));
        const snap = await getDocs(q);
        trackFirestoreRead("notes", snap.docs.length);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) }))
          .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
      } catch (e) {
        handleFirestoreError(e, OperationType.LIST, "notes");
      }
    },
    {
      ttlMs: TTL.USER_DATA,
      forceRefresh,
      onCacheHit: (v) => trackCacheHit("notes", v.length || 1),
    }
  );
}

export async function saveNote(
  uid: string,
  note: Omit<StudentNote, "id" | "userId" | "createdAt"> & { id?: string }
): Promise<string> {
  const id = note.id || makeDocId("note");
  try {
    await setDoc(
      doc(db, "notes", id),
      clean({
        userId: uid,
        title: note.title.slice(0, 200),
        subject: note.subject.slice(0, 120),
        noteType: note.noteType,
        content: note.content.slice(0, 10000),
        sourceRef: (note.sourceRef || "").slice(0, 500),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })
    );
    trackFirestoreWrite("notes", 1);
    invalidateCacheKey(userCacheKey(uid, "notes"));
    return id;
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `notes/${id}`);
  }
}

export async function deleteNote(id: string, uid?: string) {
  try {
    await deleteDoc(doc(db, "notes", id));
    trackFirestoreDelete("notes", 1);
    if (uid) invalidateCacheKey(userCacheKey(uid, "notes"));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `notes/${id}`);
  }
}

// ==========================================
// ACADEMIC RESOURCES
// ==========================================
export async function fetchResources(forceRefresh = false): Promise<AcademicResource[]> {
  return cachedFetch(
    "resources:all",
    async () => {
      try {
        const snap = await getDocs(query(collection(db, "resources"), limit(100)));
        trackFirestoreRead("resources", snap.docs.length);
        return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      } catch (e) {
        handleFirestoreError(e, OperationType.LIST, "resources");
      }
    },
    {
      ttlMs: TTL.MATERIALS,
      forceRefresh,
      persistInSession: true,
      onCacheHit: (v) => trackCacheHit("resources", v.length || 1),
    }
  );
}

export async function saveResource(resource: AcademicResource) {
  try {
    await setDoc(doc(db, "resources", resource.id), clean(resource));
    trackFirestoreWrite("resources", 1);
    invalidateCacheKey("resources:all");
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `resources/${resource.id}`);
  }
}

export async function deleteResource(id: string) {
  try {
    await deleteDoc(doc(db, "resources", id));
    trackFirestoreDelete("resources", 1);
    invalidateCacheKey("resources:all");
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `resources/${id}`);
  }
}

// ==========================================
// CHALLENGES & LEADERBOARD
// ==========================================
export async function fetchChallenges(includeInactive = false, forceRefresh = false): Promise<ChallengeRecord[]> {
  const key = includeInactive ? "challenges:all" : "challenges:active";
  return cachedFetch(
    key,
    async () => {
      try {
        const q = includeInactive
          ? query(collection(db, "challenges"), limit(50))
          : query(collection(db, "challenges"), where("active", "==", true), limit(50));
        const snap = await getDocs(q);
        trackFirestoreRead("challenges", snap.docs.length);
        return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      } catch (e) {
        handleFirestoreError(e, OperationType.LIST, "challenges");
      }
    },
    {
      ttlMs: TTL.CHALLENGES,
      forceRefresh,
      onCacheHit: (v) => trackCacheHit("challenges", v.length || 1),
    }
  );
}

export async function saveChallenge(challenge: ChallengeRecord) {
  try {
    await setDoc(doc(db, "challenges", challenge.id), clean(challenge));
    trackFirestoreWrite("challenges", 1);
    invalidateCachePrefix("challenges:");
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `challenges/${challenge.id}`);
  }
}

export async function deleteChallenge(id: string): Promise<void> {
  await deleteDoc(doc(db, "challenges", id));
  trackFirestoreDelete("challenges", 1);
  invalidateCachePrefix("challenges:");
}

export async function fetchLeaderboard(forceRefresh = false): Promise<ChallengeSubmission[]> {
  return cachedFetch(
    "challenges:leaderboard",
    async () => {
      try {
        const snap = await getDocs(query(collection(db, "challengeSubmissions"), limit(100)));
        trackFirestoreRead("challengeSubmissions", snap.docs.length);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) }))
          .sort((a, b) => b.score / (b.total || 1) - a.score / (a.total || 1));
      } catch (e) {
        handleFirestoreError(e, OperationType.LIST, "challengeSubmissions");
      }
    },
    {
      ttlMs: TTL.LEADERBOARD,
      forceRefresh,
      onCacheHit: (v) => trackCacheHit("challengeSubmissions", v.length || 1),
    }
  );
}

export async function saveChallengeSubmission(sub: ChallengeSubmission) {
  try {
    await setDoc(doc(db, "challengeSubmissions", sub.id), clean(sub));
    trackFirestoreWrite("challengeSubmissions", 1);
    invalidateCacheKey("challenges:leaderboard");
    invalidateCachePrefix("admin:challengeSubs");
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, `challengeSubmissions/${sub.id}`);
  }
}

// ==========================================
// ADMIN CONFIG, USAGE & AUDIT LOGS
// ==========================================
export async function saveExamConfigToDb(config: JambConfig) {
  try {
    await setDoc(
      doc(db, "examConfigs", "global"),
      clean({ ...config, updatedAt: new Date().toISOString() })
    );
    trackFirestoreWrite("examConfigs", 1);
    invalidateCacheKey("config:exam");
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, "examConfigs/global");
  }
}

export async function fetchExamConfigFromDb(forceRefresh = false): Promise<JambConfig | null> {
  return cachedFetch(
    "config:exam",
    async () => {
      try {
        const snap = await getDoc(doc(db, "examConfigs", "global"));
        trackFirestoreRead("examConfigs", 1);
        return snap.exists() ? (snap.data() as JambConfig) : null;
      } catch {
        return null;
      }
    },
    {
      ttlMs: TTL.CONFIG,
      forceRefresh,
      persistInSession: true,
      onCacheHit: () => trackCacheHit("examConfigs", 1),
    }
  );
}

export async function saveAiProviderConfig(cfg: AiProviderConfig) {
  try {
    await setDoc(
      doc(db, "aiProviderConfigs", "default"),
      clean({ ...cfg, updatedAt: new Date().toISOString() })
    );
    trackFirestoreWrite("aiProviderConfigs", 1);
    invalidateCacheKey("config:aiProvider");
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, "aiProviderConfigs/default");
  }
}

export async function fetchAiProviderConfig(forceRefresh = false): Promise<AiProviderConfig | null> {
  return cachedFetch(
    "config:aiProvider",
    async () => {
      try {
        const snap = await getDoc(doc(db, "aiProviderConfigs", "default"));
        trackFirestoreRead("aiProviderConfigs", 1);
        return snap.exists() ? (snap.data() as AiProviderConfig) : null;
      } catch {
        return null;
      }
    },
    {
      ttlMs: TTL.CONFIG,
      forceRefresh,
      onCacheHit: () => trackCacheHit("aiProviderConfigs", 1),
    }
  );
}

export async function logAiUsage(uid: string, feature: string, model: string, status: "success" | "error") {
  try {
    await setDoc(doc(db, "aiUsageLogs", makeDocId("usage")), {
      userId: uid,
      feature,
      model,
      status,
      createdAt: new Date().toISOString(),
    });
    trackFirestoreWrite("aiUsageLogs", 1);
    invalidateCacheKey("admin:aiUsageLogs");
  } catch {
    // Non-blocking telemetry
  }
}

export async function fetchAiUsageLogs(forceRefresh = false): Promise<any[]> {
  return cachedFetch(
    "admin:aiUsageLogs",
    async () => {
      try {
        const snap = await getDocs(query(collection(db, "aiUsageLogs"), limit(60)));
        trackFirestoreRead("aiUsageLogs", snap.docs.length);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) }))
          .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
      } catch (e) {
        handleFirestoreError(e, OperationType.LIST, "aiUsageLogs");
      }
    },
    {
      ttlMs: TTL.ADMIN_LIST,
      forceRefresh,
      onCacheHit: (v) => trackCacheHit("aiUsageLogs", v.length || 1),
    }
  );
}

export async function logAdminAction(
  actorId: string,
  actorEmail: string | undefined,
  action: string,
  target: string,
  previousValue?: string,
  updatedValue?: string
) {
  try {
    await setDoc(
      doc(db, "auditLogs", makeDocId("audit")),
      clean({
        actorId,
        actorEmail: actorEmail || "",
        action: action.slice(0, 160),
        target: target.slice(0, 200),
        previousValue: previousValue ? previousValue.slice(0, 2000) : undefined,
        updatedValue: updatedValue ? updatedValue.slice(0, 2000) : undefined,
        createdAt: new Date().toISOString(),
      })
    );
    trackFirestoreWrite("auditLogs", 1);
    invalidateCacheKey("admin:auditLogs");
  } catch {
    // Non-blocking audit
  }
}

export async function fetchAuditLogs(forceRefresh = false): Promise<AuditLog[]> {
  return cachedFetch(
    "admin:auditLogs",
    async () => {
      try {
        const snap = await getDocs(query(collection(db, "auditLogs"), limit(60)));
        trackFirestoreRead("auditLogs", snap.docs.length);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) }))
          .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
      } catch (e) {
        handleFirestoreError(e, OperationType.LIST, "auditLogs");
      }
    },
    {
      ttlMs: TTL.ADMIN_LIST,
      forceRefresh,
      onCacheHit: (v) => trackCacheHit("auditLogs", v.length || 1),
    }
  );
}

export async function fetchAllUsersForAdmin(pageSize = 50, forceRefresh = false): Promise<any[]> {
  const key = `admin:users:${pageSize}`;
  return cachedFetch(
    key,
    async () => {
      try {
        const snap = await getDocs(query(collection(db, "users"), limit(pageSize)));
        trackFirestoreRead("users", snap.docs.length);
        return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      } catch (e) {
        handleFirestoreError(e, OperationType.LIST, "users");
      }
    },
    {
      ttlMs: TTL.ADMIN_LIST,
      forceRefresh,
      onCacheHit: (v) => trackCacheHit("users", v.length || 1),
    }
  );
}

export async function fetchUsersPage(options: {
  pageSize?: number;
  cursor?: DocumentSnapshot | null;
}): Promise<{ items: any[]; lastDoc: DocumentSnapshot | null; hasMore: boolean }> {
  const { pageSize = 50, cursor = null } = options;
  try {
    const constraints: any[] = [orderBy(documentId())];
    if (cursor) constraints.push(startAfter(cursor));
    constraints.push(limit(pageSize + 1));
    const snap = await getDocs(query(collection(db, "users"), ...constraints));
    trackFirestoreRead("users", snap.docs.length);
    const hasMore = snap.docs.length > pageSize;
    const docs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    return {
      items: docs.map((d) => ({ id: d.id, ...(d.data() as any) })),
      lastDoc: docs.length > 0 ? docs[docs.length - 1] : null,
      hasMore,
    };
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, "users");
  }
}

export async function markDailyRevisionComplete(uid: string, dateKey: string) {
  try {
    await setDoc(doc(db, "dailyRevisions", `${uid}_${dateKey}`), {
      userId: uid,
      dateKey,
      completed: true,
      createdAt: new Date().toISOString(),
    });
    trackFirestoreWrite("dailyRevisions", 1);
    invalidateCacheKey(userCacheKey(uid, "dailyRevisions"));
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `dailyRevisions/${uid}_${dateKey}`);
  }
}

export async function fetchDailyRevisions(uid: string, forceRefresh = false): Promise<string[]> {
  const key = userCacheKey(uid, "dailyRevisions");
  return cachedFetch(
    key,
    async () => {
      try {
        const q = query(collection(db, "dailyRevisions"), where("userId", "==", uid), limit(60));
        const snap = await getDocs(q);
        trackFirestoreRead("dailyRevisions", snap.docs.length);
        return snap.docs.filter((d) => d.data().completed).map((d) => d.data().dateKey as string);
      } catch {
        return [];
      }
    },
    {
      ttlMs: TTL.USER_DATA,
      forceRefresh,
      onCacheHit: (v) => trackCacheHit("dailyRevisions", v.length || 1),
    }
  );
}

// ==========================================
// DYNAMIC COURSES (Course-code driven, cached)
// ==========================================
export async function fetchCourses(includeInactive = false, forceRefresh = false): Promise<AcademicCourse[]> {
  const key = includeInactive ? "courses:all" : "courses:active";
  return cachedFetch(
    key,
    async () => {
      try {
        const q = includeInactive
          ? query(collection(db, "courses"), limit(200))
          : query(collection(db, "courses"), where("isActive", "==", true), limit(200));
        const snap = await getDocs(q);
        trackFirestoreRead("courses", snap.docs.length);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) } as AcademicCourse))
          .sort((a, b) => (a.code || "").localeCompare(b.code || ""));
      } catch (e) {
        handleFirestoreError(e, OperationType.LIST, "courses");
      }
    },
    {
      ttlMs: TTL.COURSES,
      forceRefresh,
      persistInSession: true,
      onCacheHit: (v) => trackCacheHit("courses", v.length || 1),
    }
  );
}

export async function saveCourse(course: AcademicCourse, uid: string): Promise<void> {
  try {
    await setDoc(
      doc(db, "courses", course.id),
      clean({
        code: course.code.trim().toUpperCase().slice(0, 40),
        title: course.title.trim().slice(0, 200),
        description: (course.description || "").trim().slice(0, 2000),
        academicLevel: (course.academicLevel || "100 Level").slice(0, 80),
        semester: (course.semester || "First Semester").slice(0, 80),
        category: (course.category || "University").slice(0, 80),
        outlineSummary: (course.outlineSummary || "").slice(0, 4000),
        topics: (course.topics || []).map((t) => t.trim()).filter(Boolean).slice(0, 80),
        isActive: Boolean(course.isActive),
        createdBy: course.createdBy || uid,
        createdAt: course.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })
    );
    trackFirestoreWrite("courses", 1);
    invalidateCachePrefix("courses:");
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `courses/${course.id}`);
  }
}

export async function toggleCourseActive(courseId: string, isActive: boolean): Promise<void> {
  try {
    await updateDoc(doc(db, "courses", courseId), {
      isActive,
      updatedAt: new Date().toISOString(),
    });
    trackFirestoreWrite("courses", 1);
    invalidateCachePrefix("courses:");
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `courses/${courseId}`);
  }
}

export async function deleteCourse(courseId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "courses", courseId));
    trackFirestoreDelete("courses", 1);
    invalidateCachePrefix("courses:");
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `courses/${courseId}`);
  }
}

export async function seedInitial100LevelCourses(adminUid: string): Promise<AcademicCourse[]> {
  const starters = buildStarterCourses(adminUid);
  const existing = await fetchCourses(true, true);
  const existingCodes = new Set(existing.map((c) => c.code.toUpperCase()));
  const toCreate = starters.filter((c) => !existingCodes.has(c.code.toUpperCase()));
  if (toCreate.length === 0) return [];
  const batch = writeBatch(db);
  const now = new Date().toISOString();
  for (const c of toCreate) {
    batch.set(
      doc(db, "courses", c.id),
      clean({
        code: c.code.trim().toUpperCase().slice(0, 40),
        title: c.title.trim().slice(0, 200),
        description: (c.description || "").trim().slice(0, 2000),
        academicLevel: (c.academicLevel || "100 Level").slice(0, 80),
        semester: (c.semester || "First Semester").slice(0, 80),
        category: (c.category || "University").slice(0, 80),
        outlineSummary: (c.outlineSummary || "").slice(0, 4000),
        topics: (c.topics || []).map((t) => t.trim()).filter(Boolean).slice(0, 80),
        isActive: Boolean(c.isActive),
        createdBy: adminUid,
        createdAt: c.createdAt || now,
        updatedAt: now,
      })
    );
  }
  await batch.commit();
  trackFirestoreWrite("courses", toCreate.length);
  invalidateCachePrefix("courses:");
  return toCreate;
}

// ==========================================
// INDEPENDENT ENGLISH QUESTION BANK (CACHED)
// ==========================================
export async function fetchEnglishQuestions(
  includeAll = false,
  maxLimit = 2000,
  forceRefresh = false
): Promise<EnglishQuestion[]> {
  const key = `englishQuestions:${includeAll ? "all" : "pub"}:${maxLimit}`;
  return cachedFetch(
    key,
    async () => {
      try {
        const pageSize = Math.min(500, Math.max(1, maxLimit));
        const all: EnglishQuestion[] = [];
        let cursor: DocumentSnapshot | null = null;
        while (all.length < maxLimit) {
          const batchLimit = Math.min(pageSize, maxLimit - all.length);
          const constraints: any[] = [];
          if (!includeAll) {
            constraints.push(where("reviewStatus", "in", ["approved", "published"]));
          }
          if (cursor) {
            constraints.push(startAfter(cursor));
          }
          constraints.push(limit(batchLimit));
          const snap = await getDocs(query(collection(db, "englishQuestions"), ...constraints));
          trackFirestoreRead("englishQuestions", snap.docs.length);
          if (snap.empty) break;
          for (const d of snap.docs) {
            all.push({ id: d.id, ...(d.data() as any) } as EnglishQuestion);
          }
          if (snap.docs.length < batchLimit) break;
          cursor = snap.docs[snap.docs.length - 1];
        }
        return all;
      } catch (e) {
        handleFirestoreError(e, OperationType.LIST, "englishQuestions");
      }
    },
    {
      ttlMs: TTL.QUESTIONS,
      forceRefresh,
      onCacheHit: (v) => trackCacheHit("englishQuestions", v.length || 1),
    }
  );
}

export async function saveEnglishQuestion(q: EnglishQuestion, uid: string): Promise<void> {
  try {
    await setDoc(
      doc(db, "englishQuestions", q.id),
      clean({
        question: q.question.slice(0, 2000),
        passage: (q.passage || "").slice(0, 5000),
        questionType: q.questionType || "mcq",
        option_a: (q.option_a || "").slice(0, 500),
        option_b: (q.option_b || "").slice(0, 500),
        option_c: (q.option_c || "").slice(0, 500),
        option_d: (q.option_d || "").slice(0, 500),
        correct_answer: String(q.correct_answer).slice(0, 1000),
        topic: (q.topic || "Grammar").slice(0, 160),
        difficulty: q.difficulty || "Medium",
        academicLevel: (q.academicLevel || "100 Level").slice(0, 80),
        examCategory: (q.examCategory || "JAMB Preparation").slice(0, 80),
        explanation: (q.explanation || "").slice(0, 3000),
        diagramUrl: (q.diagramUrl || "").slice(0, 500),
        sourceClassification: q.sourceClassification || "VERIFIED",
        reviewStatus: q.reviewStatus || "published",
        dedupClusterId: q.dedupClusterId ? q.dedupClusterId.slice(0, 120) : undefined,
        dedupStatus: q.dedupStatus || undefined,
        duplicateOfId: q.duplicateOfId ? q.duplicateOfId.slice(0, 160) : undefined,
        mergedFromIds: Array.isArray(q.mergedFromIds) ? q.mergedFromIds.slice(0, 30) : undefined,
        createdBy: q.createdBy || uid,
        createdAt: q.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })
    );
    trackFirestoreWrite("englishQuestions", 1);
    invalidateCachePrefix("englishQuestions:");
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `englishQuestions/${q.id}`);
  }
}

export async function batchSaveEnglishQuestions(questions: EnglishQuestion[], uid: string): Promise<void> {
  const chunkSize = 400;
  for (let i = 0; i < questions.length; i += chunkSize) {
    const chunk = questions.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    const now = new Date().toISOString();
    for (const q of chunk) {
      batch.set(
        doc(db, "englishQuestions", q.id),
        clean({
          question: q.question.slice(0, 2000),
          passage: (q.passage || "").slice(0, 5000),
          questionType: q.questionType || "mcq",
          option_a: (q.option_a || "").slice(0, 500),
          option_b: (q.option_b || "").slice(0, 500),
          option_c: (q.option_c || "").slice(0, 500),
          option_d: (q.option_d || "").slice(0, 500),
          correct_answer: String(q.correct_answer).slice(0, 1000),
          topic: (q.topic || "Grammar").slice(0, 160),
          difficulty: q.difficulty || "Medium",
          academicLevel: (q.academicLevel || "100 Level").slice(0, 80),
          examCategory: (q.examCategory || "JAMB Preparation").slice(0, 80),
          explanation: (q.explanation || "").slice(0, 3000),
          diagramUrl: (q.diagramUrl || "").slice(0, 500),
          sourceClassification: q.sourceClassification || "VERIFIED",
          reviewStatus: q.reviewStatus || "published",
          dedupClusterId: q.dedupClusterId ? q.dedupClusterId.slice(0, 120) : undefined,
          dedupStatus: q.dedupStatus || undefined,
          duplicateOfId: q.duplicateOfId ? q.duplicateOfId.slice(0, 160) : undefined,
          mergedFromIds: Array.isArray(q.mergedFromIds) ? q.mergedFromIds.slice(0, 30) : undefined,
          createdBy: uid,
          createdAt: q.createdAt || now,
          updatedAt: now,
        })
      );
    }
    try {
      await batch.commit();
      trackFirestoreWrite("englishQuestions", chunk.length);
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, "englishQuestions/batch");
    }
  }
  invalidateCachePrefix("englishQuestions:");
}

export async function deleteEnglishQuestion(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "englishQuestions", id));
    trackFirestoreDelete("englishQuestions", 1);
    invalidateCachePrefix("englishQuestions:");
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `englishQuestions/${id}`);
  }
}

// ==========================================
// LEARNING MATERIALS (CACHED)
// ==========================================
export async function fetchMaterials(includeUnpublished = false, forceRefresh = false): Promise<LearningMaterial[]> {
  const key = includeUnpublished ? "materials:all" : "materials:pub";
  return cachedFetch(
    key,
    async () => {
      try {
        const q = includeUnpublished
          ? query(collection(db, "materials"), limit(200))
          : query(collection(db, "materials"), where("isPublished", "==", true), limit(200));
        const snap = await getDocs(q);
        trackFirestoreRead("materials", snap.docs.length);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) } as LearningMaterial))
          .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
      } catch (e) {
        handleFirestoreError(e, OperationType.LIST, "materials");
      }
    },
    {
      ttlMs: TTL.MATERIALS,
      forceRefresh,
      persistInSession: true,
      onCacheHit: (v) => trackCacheHit("materials", v.length || 1),
    }
  );
}

export async function saveMaterial(mat: LearningMaterial, uid: string): Promise<void> {
  try {
    await setDoc(
      doc(db, "materials", mat.id),
      clean({
        title: mat.title.trim().slice(0, 200),
        description: (mat.description || "").trim().slice(0, 2000),
        courseId: mat.courseId.slice(0, 128),
        courseCode: mat.courseCode.trim().toUpperCase().slice(0, 40),
        courseTitle: (mat.courseTitle || "").slice(0, 200),
        academicLevel: (mat.academicLevel || "100 Level").slice(0, 80),
        semester: (mat.semester || "First Semester").slice(0, 80),
        topic: (mat.topic || "General").slice(0, 160),
        materialType: mat.materialType,
        fileName: mat.fileName.slice(0, 240),
        storedFileName: (mat.storedFileName || "").slice(0, 240),
        fileUrl: mat.fileUrl.slice(0, 600),
        mimeType: (mat.mimeType || "").slice(0, 120),
        fileSizeBytes: mat.fileSizeBytes ?? 0,
        isPublished: Boolean(mat.isPublished),
        uploadedBy: mat.uploadedBy || uid,
        createdAt: mat.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })
    );
    trackFirestoreWrite("materials", 1);
    invalidateCachePrefix("materials:");
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `materials/${mat.id}`);
  }
}

export async function deleteMaterial(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "materials", id));
    trackFirestoreDelete("materials", 1);
    invalidateCachePrefix("materials:");
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `materials/${id}`);
  }
}

// ==========================================
// UPLOAD HISTORY
// ==========================================
export async function fetchUploadHistory(
  scope?: "course" | "english" | "materials",
  forceRefresh = false
): Promise<UploadHistoryRecord[]> {
  const key = `admin:uploadHistory:${scope || "all"}`;
  return cachedFetch(
    key,
    async () => {
      try {
        const q = scope
          ? query(collection(db, "uploadHistory"), where("bankScope", "==", scope), limit(60))
          : query(collection(db, "uploadHistory"), limit(60));
        const snap = await getDocs(q);
        trackFirestoreRead("uploadHistory", snap.docs.length);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) } as UploadHistoryRecord))
          .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
      } catch (e) {
        handleFirestoreError(e, OperationType.LIST, "uploadHistory");
      }
    },
    {
      ttlMs: TTL.ADMIN_LIST,
      forceRefresh,
      onCacheHit: (v) => trackCacheHit("uploadHistory", v.length || 1),
    }
  );
}

export async function saveUploadHistory(rec: UploadHistoryRecord): Promise<void> {
  try {
    await setDoc(
      doc(db, "uploadHistory", rec.id),
      clean({
        bankScope: rec.bankScope,
        fileName: rec.fileName.slice(0, 240),
        format: rec.format.slice(0, 40),
        courseCode: (rec.courseCode || "").slice(0, 40),
        totalRows: Math.max(0, rec.totalRows),
        importedCount: Math.max(0, rec.importedCount),
        skippedCount: Math.max(0, rec.skippedCount),
        errorCount: Math.max(0, rec.errorCount),
        errors: (rec.errors || []).slice(0, 100).map((e) => String(e).slice(0, 300)),
        uploadedBy: rec.uploadedBy,
        uploadedByEmail: (rec.uploadedByEmail || "").slice(0, 200),
        createdAt: rec.createdAt || new Date().toISOString(),
      })
    );
    trackFirestoreWrite("uploadHistory", 1);
    invalidateCachePrefix("admin:uploadHistory:");
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `uploadHistory/${rec.id}`);
  }
}

// ==========================================
// STUDENT QUESTION BOOKMARKS (CACHED)
// ==========================================
export async function fetchUserBookmarks(uid: string, forceRefresh = false): Promise<QuestionBookmark[]> {
  const key = userCacheKey(uid, "bookmarks");
  return cachedFetch(
    key,
    async () => {
      try {
        const q = query(collection(db, "bookmarks"), where("userId", "==", uid), limit(200));
        const snap = await getDocs(q);
        trackFirestoreRead("bookmarks", snap.docs.length);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) } as QuestionBookmark))
          .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
      } catch (e) {
        handleFirestoreError(e, OperationType.LIST, "bookmarks");
      }
    },
    {
      ttlMs: TTL.USER_DATA,
      forceRefresh,
      onCacheHit: (v) => trackCacheHit("bookmarks", v.length || 1),
    }
  );
}

export async function saveBookmark(bm: QuestionBookmark): Promise<void> {
  try {
    await setDoc(
      doc(db, "bookmarks", bm.id),
      clean({
        userId: bm.userId,
        questionId: bm.questionId.slice(0, 128),
        bankScope: bm.bankScope,
        courseCode: (bm.courseCode || "").slice(0, 40),
        subject: bm.subject.slice(0, 160),
        topic: (bm.topic || "General").slice(0, 160),
        questionPreview: bm.questionPreview.slice(0, 500),
        correctAnswer: (bm.correctAnswer || "").slice(0, 500),
        explanation: (bm.explanation || "").slice(0, 2000),
        createdAt: bm.createdAt || new Date().toISOString(),
      })
    );
    trackFirestoreWrite("bookmarks", 1);
    invalidateCacheKey(userCacheKey(bm.userId, "bookmarks"));
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `bookmarks/${bm.id}`);
  }
}

export async function deleteBookmark(id: string, uid?: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "bookmarks", id));
    trackFirestoreDelete("bookmarks", 1);
    if (uid) invalidateCacheKey(userCacheKey(uid, "bookmarks"));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `bookmarks/${id}`);
  }
}

// ==========================================
// ADMIN USER MANAGEMENT (BATCHED, NO MODERATOR NOISE)
// ==========================================
export async function adminUpdateUserRole(
  targetUid: string,
  role: "student" | "moderator" | "practitioner" | "educator" | "researcher" | "admin" | "super_admin"
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, "users", targetUid), {
      role,
      updatedAt: new Date().toISOString(),
    });
    if (role === "admin" || role === "super_admin") {
      batch.set(doc(db, "admins", targetUid), {
        uid: targetUid,
        grantedAt: new Date().toISOString(),
      });
    } else {
      batch.delete(doc(db, "admins", targetUid));
    }
    await batch.commit();
    trackFirestoreWrite("users", 2);
    invalidateCachePrefix("admin:users:");
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function adminSetUserRestricted(targetUid: string, isRestricted: boolean): Promise<void> {
  try {
    await updateDoc(doc(db, "users", targetUid), {
      isRestricted,
      updatedAt: new Date().toISOString(),
    });
    trackFirestoreWrite("users", 1);
    invalidateCachePrefix("admin:users:");
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function adminDeleteUserRecord(targetUid: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "admins", targetUid)).catch(() => {});
    await deleteDoc(doc(db, "users", targetUid));
    trackFirestoreDelete("users", 1);
    invalidateCachePrefix("admin:users:");
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `users/${targetUid}`);
  }
}

// ==========================================
// MATERIAL BOOKMARKS (Digital Library)
// ==========================================
export async function fetchMaterialBookmarks(uid: string, forceRefresh = false): Promise<MaterialBookmark[]> {
  const key = userCacheKey(uid, "materialBookmarks");
  return cachedFetch(
    key,
    async () => {
      try {
        const q = query(collection(db, "materialBookmarks"), where("userId", "==", uid), limit(150));
        const snap = await getDocs(q);
        trackFirestoreRead("materialBookmarks", snap.docs.length);
        return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      } catch {
        return [];
      }
    },
    {
      ttlMs: TTL.USER_DATA,
      forceRefresh,
      onCacheHit: (v) => trackCacheHit("materialBookmarks", v.length || 1),
    }
  );
}

export async function saveMaterialBookmark(bm: MaterialBookmark): Promise<void> {
  await setDoc(doc(db, "materialBookmarks", bm.id), clean(bm));
  trackFirestoreWrite("materialBookmarks", 1);
  invalidateCacheKey(userCacheKey(bm.userId, "materialBookmarks"));
}

export async function deleteMaterialBookmark(id: string, uid?: string): Promise<void> {
  await deleteDoc(doc(db, "materialBookmarks", id));
  trackFirestoreDelete("materialBookmarks", 1);
  if (uid) invalidateCacheKey(userCacheKey(uid, "materialBookmarks"));
}

// ==========================================
// TEMPORARY STUDENT UPLOADS (My Uploads)
// ==========================================
export async function fetchStudentUploads(uid: string, forceRefresh = false): Promise<StudentUpload[]> {
  const key = userCacheKey(uid, "studentUploads");
  return cachedFetch(
    key,
    async () => {
      try {
        const q = query(collection(db, "studentUploads"), where("userId", "==", uid), limit(60));
        const snap = await getDocs(q);
        trackFirestoreRead("studentUploads", snap.docs.length);
        const now = Date.now();
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) } as StudentUpload))
          .filter((item) => !item.expiresAt || new Date(item.expiresAt).getTime() > now)
          .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
      } catch (e) {
        handleFirestoreError(e, OperationType.LIST, "studentUploads");
      }
    },
    {
      ttlMs: TTL.USER_DATA,
      forceRefresh,
      onCacheHit: (v) => trackCacheHit("studentUploads", v.length || 1),
    }
  );
}

export async function saveStudentUpload(upload: StudentUpload): Promise<void> {
  try {
    await setDoc(doc(db, "studentUploads", upload.id), clean(upload));
    trackFirestoreWrite("studentUploads", 1);
    invalidateCacheKey(userCacheKey(upload.userId, "studentUploads"));
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `studentUploads/${upload.id}`);
  }
}

export async function deleteStudentUploadDoc(id: string, uid?: string): Promise<void> {
  await deleteDoc(doc(db, "studentUploads", id));
  trackFirestoreDelete("studentUploads", 1);
  if (uid) invalidateCacheKey(userCacheKey(uid, "studentUploads"));
}

export async function updateStudentUploadMeta(
  id: string,
  data: { title?: string; courseCode?: string },
  uid?: string
): Promise<void> {
  await updateDoc(
    doc(db, "studentUploads", id),
    clean({
      title: data.title?.trim().slice(0, 160),
      courseCode: data.courseCode?.trim().toUpperCase() || undefined,
      updatedAt: new Date().toISOString(),
    })
  );
  trackFirestoreWrite("studentUploads", 1);
  if (uid) invalidateCacheKey(userCacheKey(uid, "studentUploads"));
}

// ==========================================
// NOTIFICATIONS (ONE-TIME LAZY FETCH, NO REAL-TIME LISTENER)
// ==========================================
export async function fetchUserNotifications(uid: string, forceRefresh = false): Promise<AppNotification[]> {
  const key = userCacheKey(uid, "notifications");
  return cachedFetch(
    key,
    async () => {
      try {
        const q = query(collection(db, "notifications"), where("userId", "==", uid), limit(40));
        const snap = await getDocs(q);
        trackFirestoreRead("notifications", snap.docs.length);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) } as AppNotification))
          .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
      } catch {
        return [];
      }
    },
    {
      ttlMs: TTL.NOTIFICATIONS,
      forceRefresh,
      onCacheHit: (v) => trackCacheHit("notifications", v.length || 1),
    }
  );
}

export async function markNotificationRead(id: string, uid?: string): Promise<void> {
  await updateDoc(doc(db, "notifications", id), { read: true });
  trackFirestoreWrite("notifications", 1);
  if (uid) invalidateCacheKey(userCacheKey(uid, "notifications"));
}

export async function deleteUserNotification(id: string, uid?: string): Promise<void> {
  await deleteDoc(doc(db, "notifications", id));
  trackFirestoreDelete("notifications", 1);
  if (uid) invalidateCacheKey(userCacheKey(uid, "notifications"));
}

export async function batchMarkNotificationsRead(ids: string[], uid?: string): Promise<void> {
  if (ids.length === 0) return;
  const batch = writeBatch(db);
  for (const id of ids.slice(0, 400)) {
    batch.update(doc(db, "notifications", id), { read: true });
  }
  await batch.commit();
  trackFirestoreWrite("notifications", Math.min(ids.length, 400));
  if (uid) invalidateCacheKey(userCacheKey(uid, "notifications"));
}

export async function batchDeleteNotifications(ids: string[], uid?: string): Promise<void> {
  if (ids.length === 0) return;
  const batch = writeBatch(db);
  for (const id of ids.slice(0, 400)) {
    batch.delete(doc(db, "notifications", id));
  }
  await batch.commit();
  trackFirestoreDelete("notifications", Math.min(ids.length, 400));
  if (uid) invalidateCacheKey(userCacheKey(uid, "notifications"));
}

// ==========================================
// ANNOUNCEMENTS & PLATFORM CONFIG (CACHED)
// ==========================================
export async function fetchAnnouncements(includeInactive = false, forceRefresh = false): Promise<Announcement[]> {
  const key = includeInactive ? "announcements:all" : "announcements:active";
  return cachedFetch(
    key,
    async () => {
      try {
        const snap = await getDocs(query(collection(db, "announcements"), limit(30)));
        trackFirestoreRead("announcements", snap.docs.length);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) } as Announcement))
          .filter((a) => includeInactive || a.isActive)
          .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
      } catch {
        return [];
      }
    },
    {
      ttlMs: TTL.ANNOUNCEMENTS,
      forceRefresh,
      persistInSession: !includeInactive,
      onCacheHit: (v) => trackCacheHit("announcements", v.length || 1),
    }
  );
}

export async function saveAnnouncement(ann: Announcement): Promise<void> {
  await setDoc(doc(db, "announcements", ann.id), clean(ann));
  trackFirestoreWrite("announcements", 1);
  invalidateCachePrefix("announcements:");
}

export async function deleteAnnouncement(id: string): Promise<void> {
  await deleteDoc(doc(db, "announcements", id));
  trackFirestoreDelete("announcements", 1);
  invalidateCachePrefix("announcements:");
}

export async function fetchPlatformConfig(forceRefresh = false): Promise<PlatformConfig> {
  return cachedFetch(
    "config:platform",
    async () => {
      try {
        const snap = await getDoc(doc(db, "platformConfig", "global"));
        trackFirestoreRead("platformConfig", 1);
        if (snap.exists()) return snap.data() as PlatformConfig;
      } catch {
        // Fallback defaults
      }
      return {
        studentUploadRetentionDays: 7,
        maxStudentUploadMb: 15,
        maxLibraryUploadMb: 25,
        allowStudentCommunityPosting: false,
        allowPrivateMessaging: false,
        allowSharedResources: false,
      };
    },
    {
      ttlMs: TTL.CONFIG,
      forceRefresh,
      persistInSession: true,
      onCacheHit: () => trackCacheHit("platformConfig", 1),
    }
  );
}

export async function savePlatformConfig(cfg: PlatformConfig): Promise<void> {
  await setDoc(doc(db, "platformConfig", "global"), clean({ ...cfg, updatedAt: new Date().toISOString() }));
  trackFirestoreWrite("platformConfig", 1);
  invalidateCacheKey("config:platform");
}

// ==========================================
// PRACTICE CHALLENGE ATTEMPTS (PRIVATE, UNRANKED)
// ==========================================
export async function savePracticeChallengeAttempt(attempt: PracticeChallengeAttempt): Promise<void> {
  try {
    await setDoc(
      doc(db, "practiceChallengeAttempts", attempt.id),
      clean({
        userId: attempt.userId,
        displayName: (attempt.displayName || "Learner").slice(0, 120),
        title: (attempt.title || "Practice Sprint").slice(0, 160),
        mode: attempt.mode,
        courseCode: attempt.courseCode ? attempt.courseCode.trim().toUpperCase().slice(0, 40) : undefined,
        subject: attempt.subject.slice(0, 120),
        score: attempt.score,
        total: attempt.total,
        percentage: attempt.percentage,
        xpEarned: attempt.xpEarned,
        timeTakenSeconds: attempt.timeTakenSeconds,
        createdAt: attempt.createdAt || new Date().toISOString(),
      })
    );
    trackFirestoreWrite("practiceChallengeAttempts", 1);
    invalidateCacheKey(userCacheKey(attempt.userId, "practiceChallenges"));
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, `practiceChallengeAttempts/${attempt.id}`);
  }
}

export async function fetchPracticeChallengeAttempts(
  uid: string,
  forceRefresh = false
): Promise<PracticeChallengeAttempt[]> {
  const key = userCacheKey(uid, "practiceChallenges");
  return cachedFetch(
    key,
    async () => {
      try {
        const q = query(
          collection(db, "practiceChallengeAttempts"),
          where("userId", "==", uid),
          limit(60)
        );
        const snap = await getDocs(q);
        trackFirestoreRead("practiceChallengeAttempts", snap.docs.length);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) } as PracticeChallengeAttempt))
          .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
      } catch (e) {
        handleFirestoreError(e, OperationType.LIST, "practiceChallengeAttempts");
      }
    },
    {
      ttlMs: TTL.ATTEMPTS,
      forceRefresh,
      onCacheHit: (v) => trackCacheHit("practiceChallengeAttempts", v.length || 1),
    }
  );
}

// ==========================================
// ADMIN ANALYTICS (CAPPED & CACHED)
// ==========================================
export async function fetchAdminQuizAttempts(maxLimit = 100, forceRefresh = false): Promise<QuizAttempt[]> {
  const key = `admin:attempts:${maxLimit}`;
  return cachedFetch(
    key,
    async () => {
      try {
        const snap = await getDocs(query(collection(db, "quizAttempts"), limit(maxLimit)));
        trackFirestoreRead("quizAttempts", snap.docs.length);
        return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as QuizAttempt));
      } catch {
        return [];
      }
    },
    {
      ttlMs: TTL.ADMIN_LIST,
      forceRefresh,
      onCacheHit: (v) => trackCacheHit("quizAttempts", v.length || 1),
    }
  );
}

export async function fetchAdminChallengeSubmissions(
  maxLimit = 100,
  forceRefresh = false
): Promise<ChallengeSubmission[]> {
  const key = `admin:challengeSubs:${maxLimit}`;
  return cachedFetch(
    key,
    async () => {
      try {
        const snap = await getDocs(query(collection(db, "challengeSubmissions"), limit(maxLimit)));
        trackFirestoreRead("challengeSubmissions", snap.docs.length);
        return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as ChallengeSubmission));
      } catch {
        return [];
      }
    },
    {
      ttlMs: TTL.ADMIN_LIST,
      forceRefresh,
      onCacheHit: (v) => trackCacheHit("challengeSubmissions", v.length || 1),
    }
  );
}

// ==========================================
// SEMANTIC DEDUPLICATION GOVERNANCE, BACKUPS & ROLLBACK
// ==========================================
export async function fetchDedupReviews(maxLimit = 200, forceRefresh = false): Promise<DedupReviewRecord[]> {
  const key = `admin:dedupReviews:${maxLimit}`;
  return cachedFetch(
    key,
    async () => {
      try {
        const snap = await getDocs(query(collection(db, "dedupReviews"), limit(maxLimit)));
        trackFirestoreRead("dedupReviews", snap.docs.length);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) } as DedupReviewRecord))
          .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
      } catch {
        return [];
      }
    },
    {
      ttlMs: TTL.ADMIN_LIST,
      forceRefresh,
      onCacheHit: (v) => trackCacheHit("dedupReviews", v.length || 1),
    }
  );
}

export async function saveDedupReview(record: DedupReviewRecord): Promise<void> {
  try {
    await setDoc(
      doc(db, "dedupReviews", record.id),
      clean({
        pairKey: record.pairKey.slice(0, 340),
        primaryId: record.primaryId.slice(0, 160),
        secondaryId: record.secondaryId.slice(0, 160),
        category: record.category.slice(0, 60),
        confidence: record.confidence,
        decision: record.decision,
        retainedId: record.retainedId ? record.retainedId.slice(0, 160) : undefined,
        archivedId: record.archivedId ? record.archivedId.slice(0, 160) : undefined,
        notes: record.notes ? record.notes.slice(0, 500) : undefined,
        actorId: record.actorId.slice(0, 128),
        actorEmail: record.actorEmail ? record.actorEmail.slice(0, 200) : undefined,
        createdAt: record.createdAt || new Date().toISOString(),
      })
    );
    trackFirestoreWrite("dedupReviews", 1);
    invalidateCachePrefix("admin:dedupReviews:");
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `dedupReviews/${record.id}`);
  }
}

export async function fetchDedupExclusions(maxLimit = 400, forceRefresh = false): Promise<DedupExclusionRecord[]> {
  const key = `admin:dedupExclusions:${maxLimit}`;
  return cachedFetch(
    key,
    async () => {
      try {
        const snap = await getDocs(query(collection(db, "dedupExclusions"), limit(maxLimit)));
        trackFirestoreRead("dedupExclusions", snap.docs.length);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) } as DedupExclusionRecord))
          .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
      } catch {
        return [];
      }
    },
    {
      ttlMs: TTL.ADMIN_LIST,
      forceRefresh,
      onCacheHit: (v) => trackCacheHit("dedupExclusions", v.length || 1),
    }
  );
}

export async function saveDedupExclusion(record: DedupExclusionRecord): Promise<void> {
  try {
    await setDoc(
      doc(db, "dedupExclusions", record.id),
      clean({
        pairKey: record.pairKey.slice(0, 340),
        primaryId: record.primaryId.slice(0, 160),
        secondaryId: record.secondaryId.slice(0, 160),
        decision: record.decision,
        reason: record.reason.slice(0, 400),
        primaryPreview: record.primaryPreview ? record.primaryPreview.slice(0, 240) : undefined,
        secondaryPreview: record.secondaryPreview ? record.secondaryPreview.slice(0, 240) : undefined,
        createdBy: record.createdBy.slice(0, 128),
        createdByEmail: record.createdByEmail ? record.createdByEmail.slice(0, 200) : undefined,
        createdAt: record.createdAt || new Date().toISOString(),
      })
    );
    trackFirestoreWrite("dedupExclusions", 1);
    invalidateCachePrefix("admin:dedupExclusions:");
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `dedupExclusions/${record.id}`);
  }
}

export async function deleteDedupExclusion(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "dedupExclusions", id));
    trackFirestoreDelete("dedupExclusions", 1);
    invalidateCachePrefix("admin:dedupExclusions:");
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `dedupExclusions/${id}`);
  }
}

export async function fetchQuestionBackups(maxLimit = 150, forceRefresh = false): Promise<QuestionBackupSnapshot[]> {
  const key = `admin:questionBackups:${maxLimit}`;
  return cachedFetch(
    key,
    async () => {
      try {
        const snap = await getDocs(query(collection(db, "questionBackups"), limit(maxLimit)));
        trackFirestoreRead("questionBackups", snap.docs.length);
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) } as QuestionBackupSnapshot))
          .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
      } catch {
        return [];
      }
    },
    {
      ttlMs: TTL.ADMIN_LIST,
      forceRefresh,
      onCacheHit: (v) => trackCacheHit("questionBackups", v.length || 1),
    }
  );
}

export async function saveQuestionBackup(snapshot: QuestionBackupSnapshot): Promise<void> {
  try {
    await setDoc(
      doc(db, "questionBackups", snapshot.id),
      clean({
        bankScope: snapshot.bankScope,
        questionId: snapshot.questionId.slice(0, 160),
        action: snapshot.action,
        relatedPairKey: snapshot.relatedPairKey ? snapshot.relatedPairKey.slice(0, 340) : undefined,
        previousData: snapshot.previousData,
        restoredAt: snapshot.restoredAt || undefined,
        createdBy: snapshot.createdBy.slice(0, 128),
        createdByEmail: snapshot.createdByEmail ? snapshot.createdByEmail.slice(0, 200) : undefined,
        createdAt: snapshot.createdAt || new Date().toISOString(),
      })
    );
    trackFirestoreWrite("questionBackups", 1);
    invalidateCachePrefix("admin:questionBackups:");
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `questionBackups/${snapshot.id}`);
  }
}

export async function restoreQuestionBackup(
  snapshot: QuestionBackupSnapshot,
  adminUid: string,
  adminEmail?: string
): Promise<void> {
  try {
    const targetCol = snapshot.bankScope === "english" ? "englishQuestions" : "questions";
    const now = new Date().toISOString();
    const restoredPayload: Record<string, any> = clean({
      ...snapshot.previousData,
      updatedAt: now,
    });
    delete restoredPayload.id;

    const batch = writeBatch(db);
    batch.set(doc(db, targetCol, snapshot.questionId), restoredPayload);
    batch.set(
      doc(db, "questionBackups", snapshot.id),
      clean({
        ...snapshot,
        restoredAt: now,
      })
    );
    batch.set(
      doc(db, "auditLogs", makeDocId("audit")),
      clean({
        actorId: adminUid,
        actorEmail: adminEmail,
        action: "RESTORE_DEDUP_BACKUP",
        target: `${targetCol}/${snapshot.questionId}`,
        previousValue: "archived_or_merged",
        updatedValue: `restored_from_${snapshot.id}`,
        createdAt: now,
      })
    );
    await batch.commit();
    trackFirestoreWrite(targetCol, 3);
    invalidateCachePrefix("questions:");
    invalidateCachePrefix("englishQuestions:");
    invalidateCachePrefix("admin:questionBackups:");
    invalidateCacheKey("admin:auditLogs");
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `questionBackups/restore/${snapshot.id}`);
  }
}

export async function fetchDedupSettingsDoc(forceRefresh = false): Promise<DedupSettingsRecord | null> {
  return cachedFetch(
    "config:dedupSettings",
    async () => {
      try {
        const snap = await getDoc(doc(db, "dedupSettings", "global"));
        trackFirestoreRead("dedupSettings", 1);
        if (!snap.exists()) return null;
        return { id: snap.id, ...(snap.data() as any) } as DedupSettingsRecord;
      } catch {
        return null;
      }
    },
    {
      ttlMs: TTL.CONFIG,
      forceRefresh,
      onCacheHit: () => trackCacheHit("dedupSettings", 1),
    }
  );
}

export async function saveDedupSettingsDoc(settings: DedupSettingsRecord): Promise<void> {
  try {
    await setDoc(
      doc(db, "dedupSettings", "global"),
      clean({
        nearMinScore: settings.nearMinScore,
        semanticMinScore: settings.semanticMinScore,
        templateMinScore: settings.templateMinScore,
        reviewBandLow: settings.reviewBandLow,
        aiVerifyBorderline: settings.aiVerifyBorderline,
        crossCourseCheck: settings.crossCourseCheck,
        updatedBy: settings.updatedBy ? settings.updatedBy.slice(0, 200) : undefined,
        updatedAt: settings.updatedAt || new Date().toISOString(),
      })
    );
    trackFirestoreWrite("dedupSettings", 1);
    invalidateCacheKey("config:dedupSettings");
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, "dedupSettings/global");
  }
}
