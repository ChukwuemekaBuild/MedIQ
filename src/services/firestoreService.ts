import {
  collection,
  doc,
  getDocs,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  orderBy,
  onSnapshot,
  arrayUnion,
  increment,
} from "firebase/firestore";
import { auth, db, handleFirestoreError, OperationType } from "../firebase";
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
  StudyGroup,
  GroupMessage,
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
  CommunityAttachment,
  CommunitySession,
  SessionRegistration,
  SessionDiscussionMessage,
  GroupMembership,
  GroupAnnouncement,
  GroupInvitation,
  ModerationRecord,
  DirectMessageThread,
  DirectMessage,
  AppNotification,
  PracticeChallengeAttempt,
  TutorHelpRequest,
  DedupReviewRecord,
  DedupExclusionRecord,
  QuestionBackupSnapshot,
  DedupSettingsRecord,
} from "../types";
import { writeBatch, startAfter, DocumentSnapshot } from "firebase/firestore";
import { buildStarterCourses } from "../data/initialCourses";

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

// ==========================================
// TEXTBOOKS
// ==========================================
export async function fetchTextbooks(includeAll = false): Promise<TextbookRecord[]> {
  try {
    const q = includeAll
      ? query(collection(db, "textbooks"), limit(50))
      : query(collection(db, "textbooks"), where("status", "==", "ready"), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, "textbooks");
  }
}

export async function saveTextbook(record: TextbookRecord, chunks: TextbookChunk[] = []): Promise<void> {
  try {
    const ref = doc(db, "textbooks", record.id);
    const { chapters, ...meta } = record;
    await setDoc(ref, clean({ ...meta, createdAt: record.createdAt || new Date().toISOString() }));

    for (let i = 0; i < chunks.length; i++) {
      const ch = chunks[i];
      const chunkId = ch.id || `ch_${i}`;
      await setDoc(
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
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `textbooks/${record.id}`);
  }
}

export async function fetchTextbookChunks(textbookId: string): Promise<TextbookChunk[]> {
  try {
    const q = query(
      collection(db, "textbooks", textbookId, "chunks"),
      orderBy("orderIndex", "asc"),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, `textbooks/${textbookId}/chunks`);
  }
}

export async function updateTextbookStatus(id: string, status: TextbookRecord["status"]) {
  try {
    await updateDoc(doc(db, "textbooks", id), { status, updatedAt: new Date().toISOString() });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `textbooks/${id}`);
  }
}

export async function deleteTextbook(id: string) {
  try {
    await deleteDoc(doc(db, "textbooks", id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `textbooks/${id}`);
  }
}

// ==========================================
// QUESTIONS
// ==========================================
export async function fetchBankQuestions(includePending = false, maxLimit = 5000): Promise<Question[]> {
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
    if (cursor) {
      constraints.push(startAfter(cursor));
    }
    constraints.push(limit(pageSize + 1));
    const snap = await getDocs(query(collection(db, "questions"), ...constraints));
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
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, "questions/batch");
    }
  }
}

export async function deleteBankQuestion(id: string) {
  try {
    await deleteDoc(doc(db, "questions", id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `questions/${id}`);
  }
}

// ==========================================
// QUIZ ATTEMPTS & ACTIVE SESSIONS
// ==========================================
export async function fetchUserAttempts(uid: string): Promise<QuizAttempt[]> {
  try {
    const q = query(
      collection(db, "quizAttempts"),
      where("userId", "==", uid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) }))
      .sort((a, b) => (b.createdAt || b.date || "").localeCompare(a.createdAt || a.date || ""));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, "quizAttempts");
  }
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
  } catch {
    // Non-fatal background snapshot
  }
}

export async function clearActiveExamSession(uid: string) {
  try {
    await deleteDoc(doc(db, "activeExamSessions", `session_${uid}`));
  } catch {
    // Ignore missing session
  }
}

export async function loadActiveExamSession(uid: string): Promise<Record<string, any> | null> {
  try {
    const snap = await getDoc(doc(db, "activeExamSessions", `session_${uid}`));
    return snap.exists() ? (snap.data() as Record<string, any>) : null;
  } catch {
    return null;
  }
}

// ==========================================
// EXPLORE SEARCH HISTORY
// ==========================================
export async function fetchSearchHistory(uid: string): Promise<ExploreResult[]> {
  try {
    const q = query(collection(db, "searchHistory"), where("userId", "==", uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) }))
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, "searchHistory");
  }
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
    return id;
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `searchHistory/${id}`);
  }
}

export async function toggleSearchSaved(id: string, saved: boolean) {
  try {
    await updateDoc(doc(db, "searchHistory", id), { saved });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `searchHistory/${id}`);
  }
}

// ==========================================
// AI TUTOR CONVERSATIONS
// ==========================================
export async function fetchTutorConversations(uid: string): Promise<TutorConversation[]> {
  try {
    const q = query(collection(db, "tutorConversations"), where("userId", "==", uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) }))
      .sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, "tutorConversations");
  }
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
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `tutorConversations/${conv.id}`);
  }
}

export async function deleteTutorConversation(id: string) {
  try {
    await deleteDoc(doc(db, "tutorConversations", id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `tutorConversations/${id}`);
  }
}

// ==========================================
// FLASHCARDS (SM-2)
// ==========================================
export async function fetchFlashcards(uid: string): Promise<Flashcard[]> {
  try {
    const q = query(collection(db, "flashcards"), where("userId", "==", uid), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, "flashcards");
  }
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
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `flashcards/${card.id}`);
  }
}

export async function updateFlashcard(id: string, data: Partial<Flashcard>): Promise<void> {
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
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `flashcards/${id}`);
  }
}

export async function fetchPublicFlashcards(courseCode?: string): Promise<Flashcard[]> {
  try {
    const constraints: any[] = [where("isPublic", "==", true)];
    if (courseCode && courseCode !== "ALL") {
      constraints.push(where("courseCode", "==", courseCode.trim().toUpperCase()));
    }
    constraints.push(limit(120));
    const snap = await getDocs(query(collection(db, "flashcards"), ...constraints));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as Flashcard));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, "flashcards");
  }
}

export async function deleteFlashcard(id: string) {
  try {
    await deleteDoc(doc(db, "flashcards", id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `flashcards/${id}`);
  }
}

// ==========================================
// STUDY PLANS
// ==========================================
export async function fetchStudyPlans(uid: string): Promise<StudyPlan[]> {
  try {
    const q = query(collection(db, "studyPlans"), where("userId", "==", uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, "studyPlans");
  }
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
    return id;
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `studyPlans/${id}`);
  }
}

export async function deleteStudyPlan(id: string) {
  try {
    await deleteDoc(doc(db, "studyPlans", id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `studyPlans/${id}`);
  }
}

// ==========================================
// STUDENT NOTES & BOOKMARKS
// ==========================================
export async function fetchNotes(uid: string): Promise<StudentNote[]> {
  try {
    const q = query(collection(db, "notes"), where("userId", "==", uid), limit(150));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) }))
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, "notes");
  }
}

export async function saveNote(uid: string, note: Omit<StudentNote, "id" | "userId" | "createdAt"> & { id?: string }): Promise<string> {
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
    return id;
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `notes/${id}`);
  }
}

export async function deleteNote(id: string) {
  try {
    await deleteDoc(doc(db, "notes", id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `notes/${id}`);
  }
}

// ==========================================
// ACADEMIC RESOURCES
// ==========================================
export async function fetchResources(): Promise<AcademicResource[]> {
  try {
    const snap = await getDocs(query(collection(db, "resources"), limit(100)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, "resources");
  }
}

export async function saveResource(resource: AcademicResource) {
  try {
    await setDoc(doc(db, "resources", resource.id), clean(resource));
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `resources/${resource.id}`);
  }
}

export async function deleteResource(id: string) {
  try {
    await deleteDoc(doc(db, "resources", id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `resources/${id}`);
  }
}

// ==========================================
// STUDY GROUPS & MESSAGES
// ==========================================
export async function fetchStudyGroups(): Promise<StudyGroup[]> {
  try {
    const snap = await getDocs(query(collection(db, "studyGroups"), limit(50)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, "studyGroups");
  }
}

export async function createStudyGroup(group: StudyGroup) {
  try {
    await setDoc(doc(db, "studyGroups", group.id), clean(group));
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, `studyGroups/${group.id}`);
  }
}

export async function fetchGroupMessages(groupId: string): Promise<GroupMessage[]> {
  try {
    const q = query(
      collection(db, "studyGroups", groupId, "messages"),
      orderBy("createdAt", "asc"),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, `studyGroups/${groupId}/messages`);
  }
}

export async function sendGroupMessage(groupId: string, msg: GroupMessage) {
  try {
    await setDoc(doc(db, "studyGroups", groupId, "messages", msg.id), clean(msg));
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, `studyGroups/${groupId}/messages/${msg.id}`);
  }
}

export async function flagGroupMessage(groupId: string, messageId: string) {
  try {
    await updateDoc(doc(db, "studyGroups", groupId, "messages", messageId), { flagged: true });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `studyGroups/${groupId}/messages/${messageId}`);
  }
}

// ==========================================
// CHALLENGES & LEADERBOARD
// ==========================================
export async function fetchChallenges(includeInactive = false): Promise<ChallengeRecord[]> {
  try {
    const q = includeInactive
      ? query(collection(db, "challenges"), limit(50))
      : query(collection(db, "challenges"), where("active", "==", true), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, "challenges");
  }
}

export async function saveChallenge(challenge: ChallengeRecord) {
  try {
    await setDoc(doc(db, "challenges", challenge.id), clean(challenge));
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `challenges/${challenge.id}`);
  }
}

export async function fetchLeaderboard(): Promise<ChallengeSubmission[]> {
  try {
    const snap = await getDocs(query(collection(db, "challengeSubmissions"), limit(100)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) }))
      .sort((a, b) => b.score / (b.total || 1) - a.score / (a.total || 1));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, "challengeSubmissions");
  }
}

export async function saveChallengeSubmission(sub: ChallengeSubmission) {
  try {
    await setDoc(doc(db, "challengeSubmissions", sub.id), clean(sub));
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
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, "examConfigs/global");
  }
}

export async function fetchExamConfigFromDb(): Promise<JambConfig | null> {
  try {
    const snap = await getDoc(doc(db, "examConfigs", "global"));
    return snap.exists() ? (snap.data() as JambConfig) : null;
  } catch {
    return null;
  }
}

export async function saveAiProviderConfig(cfg: AiProviderConfig) {
  try {
    await setDoc(
      doc(db, "aiProviderConfigs", "default"),
      clean({ ...cfg, updatedAt: new Date().toISOString() })
    );
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, "aiProviderConfigs/default");
  }
}

export async function fetchAiProviderConfig(): Promise<AiProviderConfig | null> {
  try {
    const snap = await getDoc(doc(db, "aiProviderConfigs", "default"));
    return snap.exists() ? (snap.data() as AiProviderConfig) : null;
  } catch {
    return null;
  }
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
  } catch {
    // Non-blocking telemetry
  }
}

export async function fetchAiUsageLogs(): Promise<any[]> {
  try {
    const snap = await getDocs(query(collection(db, "aiUsageLogs"), limit(100)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) }))
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, "aiUsageLogs");
  }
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
  } catch {
    // Non-blocking audit
  }
}

export async function fetchAuditLogs(): Promise<AuditLog[]> {
  try {
    const snap = await getDocs(query(collection(db, "auditLogs"), limit(100)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) }))
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, "auditLogs");
  }
}

export async function fetchAllUsersForAdmin(): Promise<any[]> {
  try {
    const snap = await getDocs(query(collection(db, "users"), limit(100)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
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
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `dailyRevisions/${uid}_${dateKey}`);
  }
}

export async function fetchDailyRevisions(uid: string): Promise<string[]> {
  try {
    const q = query(collection(db, "dailyRevisions"), where("userId", "==", uid), limit(60));
    const snap = await getDocs(q);
    return snap.docs.filter((d) => d.data().completed).map((d) => d.data().dateKey as string);
  } catch {
    return [];
  }
}

// ==========================================
// DYNAMIC COURSES (Course-code driven)
// ==========================================
export async function fetchCourses(includeInactive = false): Promise<AcademicCourse[]> {
  try {
    const q = includeInactive
      ? query(collection(db, "courses"), limit(200))
      : query(collection(db, "courses"), where("isActive", "==", true), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) } as AcademicCourse))
      .sort((a, b) => (a.code || "").localeCompare(b.code || ""));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, "courses");
  }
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
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `courses/${courseId}`);
  }
}

export async function deleteCourse(courseId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "courses", courseId));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `courses/${courseId}`);
  }
}

export async function seedInitial100LevelCourses(adminUid: string): Promise<AcademicCourse[]> {
  const starters = buildStarterCourses(adminUid);
  const existing = await fetchCourses(true);
  const existingCodes = new Set(existing.map((c) => c.code.toUpperCase()));
  const created: AcademicCourse[] = [];
  for (const c of starters) {
    if (!existingCodes.has(c.code.toUpperCase())) {
      await saveCourse(c, adminUid);
      created.push(c);
    }
  }
  return created;
}

// ==========================================
// INDEPENDENT ENGLISH QUESTION BANK
// ==========================================
export async function fetchEnglishQuestions(includeAll = false, maxLimit = 5000): Promise<EnglishQuestion[]> {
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
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, "englishQuestions/batch");
    }
  }
}

export async function deleteEnglishQuestion(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "englishQuestions", id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `englishQuestions/${id}`);
  }
}

// ==========================================
// LEARNING MATERIALS (METADATA IN FIRESTORE, FILES ON DISK)
// ==========================================
export async function fetchMaterials(includeUnpublished = false): Promise<LearningMaterial[]> {
  try {
    const q = includeUnpublished
      ? query(collection(db, "materials"), limit(250))
      : query(collection(db, "materials"), where("isPublished", "==", true), limit(250));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) } as LearningMaterial))
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, "materials");
  }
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
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `materials/${mat.id}`);
  }
}

export async function deleteMaterial(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "materials", id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `materials/${id}`);
  }
}

// ==========================================
// UPLOAD HISTORY
// ==========================================
export async function fetchUploadHistory(scope?: "course" | "english" | "materials"): Promise<UploadHistoryRecord[]> {
  try {
    const q = scope
      ? query(collection(db, "uploadHistory"), where("bankScope", "==", scope), limit(100))
      : query(collection(db, "uploadHistory"), limit(150));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) } as UploadHistoryRecord))
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, "uploadHistory");
  }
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
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `uploadHistory/${rec.id}`);
  }
}

// ==========================================
// STUDENT QUESTION BOOKMARKS
// ==========================================
export async function fetchUserBookmarks(uid: string): Promise<QuestionBookmark[]> {
  try {
    const q = query(collection(db, "bookmarks"), where("userId", "==", uid), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) } as QuestionBookmark))
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, "bookmarks");
  }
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
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `bookmarks/${bm.id}`);
  }
}

export async function deleteBookmark(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "bookmarks", id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `bookmarks/${id}`);
  }
}

// Admin helper to update user role (supports moderator, admin, super_admin markers)
export async function adminUpdateUserRole(
  targetUid: string,
  role: "student" | "moderator" | "practitioner" | "educator" | "researcher" | "admin" | "super_admin"
): Promise<void> {
  try {
    await updateDoc(doc(db, "users", targetUid), {
      role,
      updatedAt: new Date().toISOString(),
    });
    if (role === "admin" || role === "super_admin") {
      await setDoc(doc(db, "admins", targetUid), {
        uid: targetUid,
        grantedAt: new Date().toISOString(),
      });
      await setDoc(doc(db, "moderators", targetUid), {
        uid: targetUid,
        grantedAt: new Date().toISOString(),
      });
    } else if (role === "moderator") {
      await deleteDoc(doc(db, "admins", targetUid)).catch(() => {});
      await setDoc(doc(db, "moderators", targetUid), {
        uid: targetUid,
        grantedAt: new Date().toISOString(),
      });
    } else {
      await deleteDoc(doc(db, "admins", targetUid)).catch(() => {});
      await deleteDoc(doc(db, "moderators", targetUid)).catch(() => {});
    }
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
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `users/${targetUid}`);
  }
}

// ==========================================
// MATERIAL BOOKMARKS (Digital Library)
// ==========================================
export async function fetchMaterialBookmarks(uid: string): Promise<import("../types").MaterialBookmark[]> {
  try {
    const q = query(collection(db, "materialBookmarks"), where("userId", "==", uid), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
  } catch {
    return [];
  }
}

export async function saveMaterialBookmark(bm: import("../types").MaterialBookmark): Promise<void> {
  await setDoc(doc(db, "materialBookmarks", bm.id), clean(bm));
}

export async function deleteMaterialBookmark(id: string): Promise<void> {
  await deleteDoc(doc(db, "materialBookmarks", id));
}

// ==========================================
// TEMPORARY STUDENT UPLOADS (My Uploads)
// ==========================================
export async function fetchStudentUploads(uid: string): Promise<import("../types").StudentUpload[]> {
  try {
    const q = query(collection(db, "studentUploads"), where("userId", "==", uid), limit(100));
    const snap = await getDocs(q);
    const now = Date.now();
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) } as import("../types").StudentUpload))
      .filter((item) => !item.expiresAt || new Date(item.expiresAt).getTime() > now)
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, "studentUploads");
  }
}

export async function saveStudentUpload(upload: import("../types").StudentUpload): Promise<void> {
  try {
    await setDoc(doc(db, "studentUploads", upload.id), clean(upload));
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `studentUploads/${upload.id}`);
  }
}

export async function deleteStudentUploadDoc(id: string): Promise<void> {
  await deleteDoc(doc(db, "studentUploads", id));
}

// ==========================================
// MEDIQ COMMUNITY: DISCUSSIONS, REPLIES & MEMBERSHIPS
// ==========================================
export async function fetchDiscussions(courseCode?: string, includeHidden = false): Promise<import("../types").CommunityDiscussion[]> {
  try {
    const q = courseCode && courseCode !== "ALL"
      ? query(collection(db, "discussions"), where("courseCode", "==", courseCode), limit(150))
      : query(collection(db, "discussions"), limit(150));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) } as import("../types").CommunityDiscussion))
      .filter((d) => includeHidden || d.status === "active")
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, "discussions");
  }
}

export async function saveDiscussion(discussion: import("../types").CommunityDiscussion): Promise<void> {
  await setDoc(doc(db, "discussions", discussion.id), clean(discussion));
}

export async function updateDiscussion(id: string, data: Record<string, any>): Promise<void> {
  await updateDoc(doc(db, "discussions", id), clean({ ...data, updatedAt: new Date().toISOString() }));
}

export async function deleteDiscussion(id: string): Promise<void> {
  await deleteDoc(doc(db, "discussions", id));
}

export async function fetchDiscussionReplies(discussionId: string): Promise<import("../types").DiscussionReply[]> {
  const q = query(collection(db, "discussions", discussionId, "replies"), orderBy("createdAt", "asc"), limit(150));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as import("../types").DiscussionReply));
}

export async function saveDiscussionReply(discussionId: string, reply: import("../types").DiscussionReply): Promise<void> {
  await setDoc(doc(db, "discussions", discussionId, "replies", reply.id), clean(reply));
}

export async function updateDiscussionReply(discussionId: string, replyId: string, data: Record<string, any>): Promise<void> {
  await updateDoc(doc(db, "discussions", discussionId, "replies", replyId), clean(data));
}

export async function deleteDiscussionReply(discussionId: string, replyId: string): Promise<void> {
  await deleteDoc(doc(db, "discussions", discussionId, "replies", replyId));
}

export async function fetchCommunityMemberships(uid: string): Promise<import("../types").CommunityMembership[]> {
  try {
    const q = query(collection(db, "communityMemberships"), where("userId", "==", uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
  } catch {
    return [];
  }
}

export async function joinCommunity(membership: import("../types").CommunityMembership): Promise<void> {
  await setDoc(doc(db, "communityMemberships", membership.id), clean(membership));
}

export async function leaveCommunity(membershipId: string): Promise<void> {
  await deleteDoc(doc(db, "communityMemberships", membershipId));
}

// ==========================================
// SHARED STUDENT RESOURCES (Separate from Official Library)
// ==========================================
export async function fetchSharedResources(includeHidden = false): Promise<import("../types").SharedResource[]> {
  try {
    const q = includeHidden
      ? query(collection(db, "sharedResources"), limit(150))
      : query(collection(db, "sharedResources"), where("visibility", "==", "shared"), limit(150));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) } as import("../types").SharedResource))
      .filter((r) => includeHidden || r.status === "active")
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  } catch {
    return [];
  }
}

export async function fetchMySharedResources(uid: string): Promise<import("../types").SharedResource[]> {
  try {
    const q = query(collection(db, "sharedResources"), where("ownerId", "==", uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) } as import("../types").SharedResource))
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  } catch {
    return [];
  }
}

export async function saveSharedResource(resource: import("../types").SharedResource): Promise<void> {
  await setDoc(doc(db, "sharedResources", resource.id), clean(resource));
}

export async function updateSharedResource(id: string, data: Record<string, any>): Promise<void> {
  await updateDoc(doc(db, "sharedResources", id), clean(data));
}

export async function deleteSharedResource(id: string): Promise<void> {
  await deleteDoc(doc(db, "sharedResources", id));
}

// ==========================================
// PUBLIC PROFILES & PRIVATE ACADEMIC MESSAGING
// ==========================================
export async function fetchPublicProfiles(): Promise<any[]> {
  try {
    const snap = await getDocs(query(collection(db, "publicProfiles"), limit(150)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
  } catch {
    return [];
  }
}

export async function fetchDmThreads(uid: string): Promise<import("../types").DirectMessageThread[]> {
  try {
    const q = query(collection(db, "dmThreads"), where("participants", "array-contains", uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) } as import("../types").DirectMessageThread))
      .sort((a, b) => (b.lastMessageAt || "").localeCompare(a.lastMessageAt || ""));
  } catch {
    return [];
  }
}

export async function createOrGetDmThread(thread: import("../types").DirectMessageThread): Promise<void> {
  await setDoc(doc(db, "dmThreads", thread.id), clean(thread), { merge: true });
}

export async function fetchDmMessages(threadId: string): Promise<import("../types").DirectMessage[]> {
  const q = query(collection(db, "dmThreads", threadId, "messages"), orderBy("createdAt", "asc"), limit(150));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as import("../types").DirectMessage));
}

export async function sendDmMessage(
  threadId: string,
  msg: DirectMessage,
  recipientId?: string
): Promise<void> {
  const payload = clean({
    ...msg,
    readBy: Array.isArray(msg.readBy) && msg.readBy.length > 0 ? msg.readBy : [msg.senderId],
  });
  await setDoc(doc(db, "dmThreads", threadId, "messages", msg.id), payload);
  const preview = msg.text.trim()
    ? msg.text.trim().slice(0, 140)
    : msg.attachmentName
      ? `Attachment: ${msg.attachmentName}`
      : "New message";
  const updates: Record<string, any> = {
    lastMessage: preview,
    lastMessageAt: msg.createdAt,
    lastSenderId: msg.senderId,
  };
  if (recipientId && recipientId !== msg.senderId) {
    updates[`unreadCounts.${recipientId}`] = increment(1);
  }
  await updateDoc(doc(db, "dmThreads", threadId), updates);
}

export function subscribeDmThreads(
  uid: string,
  onData: (threads: DirectMessageThread[]) => void,
  onError?: (err: any) => void
): () => void {
  const q = query(collection(db, "dmThreads"), where("participants", "array-contains", uid), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as any) } as DirectMessageThread))
        .sort((a, b) => (b.lastMessageAt || "").localeCompare(a.lastMessageAt || ""));
      onData(list);
    },
    (err) => onError?.(err)
  );
}

export function subscribeDmMessages(
  threadId: string,
  onData: (messages: DirectMessage[]) => void,
  onError?: (err: any) => void
): () => void {
  const q = query(
    collection(db, "dmThreads", threadId, "messages"),
    orderBy("createdAt", "asc"),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as DirectMessage)));
    },
    (err) => onError?.(err)
  );
}

export async function markDmThreadRead(
  threadId: string,
  uid: string,
  messages: DirectMessage[]
): Promise<void> {
  const now = new Date().toISOString();
  try {
    await updateDoc(doc(db, "dmThreads", threadId), {
      [`unreadCounts.${uid}`]: 0,
      [`lastReadAt.${uid}`]: now,
    });
  } catch {
    // Non-blocking if thread doc missing field
  }
  const unreadFromPeer = messages.filter(
    (m) => m.senderId !== uid && !(Array.isArray(m.readBy) && m.readBy.includes(uid))
  );
  if (unreadFromPeer.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const m of unreadFromPeer.slice(-40)) {
      batch.update(doc(db, "dmThreads", threadId, "messages", m.id), {
        readBy: arrayUnion(uid),
      });
    }
    await batch.commit();
  } catch {
    // Fallback silently if message already deleted or offline
  }
}

export async function deleteDmMessage(threadId: string, messageId: string): Promise<void> {
  await deleteDoc(doc(db, "dmThreads", threadId, "messages", messageId));
}

// ==========================================
// REPORTS, NOTIFICATIONS, ANNOUNCEMENTS & PLATFORM CONFIG
// ==========================================
export async function submitContentReport(report: import("../types").ContentReport): Promise<void> {
  await setDoc(doc(db, "contentReports", report.id), clean(report));
}

export async function fetchContentReports(): Promise<import("../types").ContentReport[]> {
  try {
    const snap = await getDocs(query(collection(db, "contentReports"), limit(200)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) } as import("../types").ContentReport))
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  } catch {
    return [];
  }
}

export async function updateContentReport(id: string, data: Record<string, any>): Promise<void> {
  await updateDoc(doc(db, "contentReports", id), clean({ ...data, updatedAt: new Date().toISOString() }));
}

export async function fetchUserNotifications(uid: string): Promise<import("../types").AppNotification[]> {
  try {
    const q = query(collection(db, "notifications"), where("userId", "==", uid), limit(80));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) } as import("../types").AppNotification))
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  } catch {
    return [];
  }
}

export async function createNotification(notif: import("../types").AppNotification): Promise<void> {
  try {
    await setDoc(doc(db, "notifications", notif.id), clean(notif));
  } catch {
    // Non-blocking notification
  }
}

export async function markNotificationRead(id: string): Promise<void> {
  await updateDoc(doc(db, "notifications", id), { read: true });
}

export async function fetchAnnouncements(includeInactive = false): Promise<import("../types").Announcement[]> {
  try {
    const snap = await getDocs(query(collection(db, "announcements"), limit(60)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) } as import("../types").Announcement))
      .filter((a) => includeInactive || a.isActive)
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  } catch {
    return [];
  }
}

export async function saveAnnouncement(ann: import("../types").Announcement): Promise<void> {
  await setDoc(doc(db, "announcements", ann.id), clean(ann));
}

export async function deleteAnnouncement(id: string): Promise<void> {
  await deleteDoc(doc(db, "announcements", id));
}

export async function fetchPlatformConfig(): Promise<import("../types").PlatformConfig> {
  try {
    const snap = await getDoc(doc(db, "platformConfig", "global"));
    if (snap.exists()) return snap.data() as import("../types").PlatformConfig;
  } catch {
    // Fallback defaults
  }
  return {
    studentUploadRetentionDays: 7,
    maxStudentUploadMb: 15,
    maxLibraryUploadMb: 25,
    allowStudentCommunityPosting: true,
    allowPrivateMessaging: true,
    allowSharedResources: true,
  };
}

export async function savePlatformConfig(cfg: import("../types").PlatformConfig): Promise<void> {
  await setDoc(doc(db, "platformConfig", "global"), clean({ ...cfg, updatedAt: new Date().toISOString() }));
}

export async function deleteStudyGroupAdmin(groupId: string): Promise<void> {
  await deleteDoc(doc(db, "studyGroups", groupId));
}

export async function deleteGroupMessage(groupId: string, messageId: string): Promise<void> {
  await deleteDoc(doc(db, "studyGroups", groupId, "messages", messageId));
}

// ==========================================
// COMMUNITY ATTACHMENTS (Express Disk Storage)
// ==========================================
export function isSafeHttpOrLocalUrl(url?: string): boolean {
  if (!url || typeof url !== "string") return false;
  return /^(\/|https?:\/\/)/i.test(url.trim());
}

export async function uploadCommunityAttachment(file: File): Promise<CommunityAttachment> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch("/api/community-uploads/upload", {
    method: "POST",
    body: form,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.success === false) {
    throw new Error(data?.error || "Failed to upload attachment.");
  }
  const uploaded = data?.file || data;
  const mime = String(uploaded.mimeType || file.type || "application/octet-stream");
  const isImage = uploaded.fileType === "image" || mime.startsWith("image/");
  return {
    id: makeDocId("att"),
    fileName: String(uploaded.originalName || uploaded.fileName || file.name),
    storedFileName: String(uploaded.storedFileName || ""),
    fileUrl: String(uploaded.fileUrl || ""),
    fileType: isImage ? "image" : "file",
    mimeType: mime,
    sizeBytes: Number(uploaded.size ?? uploaded.fileSizeBytes ?? file.size ?? 0),
    uploadedBy: auth.currentUser?.uid || "",
    uploadedAt: new Date().toISOString(),
  };
}

export async function deleteCommunityAttachment(storedFileName: string): Promise<void> {
  if (!storedFileName) return;
  const headers: Record<string, string> = {};
  const token = await auth.currentUser?.getIdToken().catch(() => null);
  if (token) headers.Authorization = `Bearer ${token}`;
  await fetch(`/api/community-uploads/files/${encodeURIComponent(storedFileName)}`, {
    method: "DELETE",
    headers,
  }).catch(() => {});
}

// ==========================================
// REAL-TIME STUDY GROUPS, MEMBERSHIPS, ANNOUNCEMENTS & INVITATIONS
// ==========================================
export function subscribeStudyGroups(
  onData: (groups: StudyGroup[]) => void,
  onError?: (err: any) => void
): () => void {
  const q = query(collection(db, "studyGroups"), limit(150));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as any) } as StudyGroup))
        .sort((a, b) => (b.updatedAt || b.createdAt || "").localeCompare(a.updatedAt || a.createdAt || ""));
      onData(list);
    },
    (err) => onError?.(err)
  );
}

export function subscribeGroupMessages(
  groupId: string,
  onData: (messages: GroupMessage[]) => void,
  onError?: (err: any) => void
): () => void {
  const q = query(
    collection(db, "studyGroups", groupId, "messages"),
    orderBy("createdAt", "asc"),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as GroupMessage)));
    },
    (err) => onError?.(err)
  );
}

export async function updateStudyGroup(groupId: string, data: Partial<StudyGroup>): Promise<void> {
  await updateDoc(doc(db, "studyGroups", groupId), clean({ ...data, updatedAt: new Date().toISOString() }));
}

export async function deleteStudyGroup(groupId: string): Promise<void> {
  await deleteDoc(doc(db, "studyGroups", groupId));
}

export async function fetchGroupMembershipsForUser(uid: string): Promise<GroupMembership[]> {
  try {
    const q = query(collection(db, "groupMemberships"), where("userId", "==", uid), limit(150));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as GroupMembership));
  } catch {
    return [];
  }
}

export function subscribeGroupMembershipsForUser(
  uid: string,
  onData: (memberships: GroupMembership[]) => void
): () => void {
  const q = query(collection(db, "groupMemberships"), where("userId", "==", uid), limit(150));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as GroupMembership)));
    },
    () => onData([])
  );
}

export function subscribeGroupMembershipsForGroup(
  groupId: string,
  onData: (memberships: GroupMembership[]) => void,
  onError?: (err: any) => void
): () => void {
  const q = query(collection(db, "groupMemberships"), where("groupId", "==", groupId), limit(250));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as any) } as GroupMembership))
        .sort((a, b) => (a.joinedAt || "").localeCompare(b.joinedAt || ""));
      onData(list);
    },
    (err) => onError?.(err)
  );
}

export async function saveGroupMembership(membership: GroupMembership): Promise<void> {
  await setDoc(doc(db, "groupMemberships", membership.id), clean(membership));
}

export async function updateGroupMembership(
  membershipId: string,
  data: Partial<GroupMembership>
): Promise<void> {
  await updateDoc(doc(db, "groupMemberships", membershipId), clean({ ...data, updatedAt: new Date().toISOString() }));
}

export async function deleteGroupMembership(membershipId: string): Promise<void> {
  await deleteDoc(doc(db, "groupMemberships", membershipId));
}

export function subscribeGroupAnnouncements(
  groupId: string,
  onData: (items: GroupAnnouncement[]) => void,
  onError?: (err: any) => void
): () => void {
  const q = query(
    collection(db, "studyGroups", groupId, "announcements"),
    orderBy("createdAt", "desc"),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as GroupAnnouncement)));
    },
    (err) => onError?.(err)
  );
}

export async function saveGroupAnnouncement(
  groupId: string,
  ann: GroupAnnouncement
): Promise<void> {
  await setDoc(doc(db, "studyGroups", groupId, "announcements", ann.id), clean(ann));
}

export async function deleteGroupAnnouncement(groupId: string, annId: string): Promise<void> {
  await deleteDoc(doc(db, "studyGroups", groupId, "announcements", annId));
}

export function subscribeGroupInvitationsForUser(
  uid: string,
  onData: (invites: GroupInvitation[]) => void
): () => void {
  const q = query(collection(db, "groupInvitations"), where("inviteeId", "==", uid), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as any) } as GroupInvitation))
        .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
      onData(list);
    },
    () => onData([])
  );
}

export async function saveGroupInvitation(invite: GroupInvitation): Promise<void> {
  await setDoc(doc(db, "groupInvitations", invite.id), clean(invite));
}

export async function updateGroupInvitation(
  inviteId: string,
  status: GroupInvitation["status"]
): Promise<void> {
  await updateDoc(doc(db, "groupInvitations", inviteId), {
    status,
    updatedAt: new Date().toISOString(),
  });
}

export async function deleteGroupInvitation(inviteId: string): Promise<void> {
  await deleteDoc(doc(db, "groupInvitations", inviteId));
}

// ==========================================
// COMMUNITY SESSIONS, REGISTRATIONS & Q&A
// ==========================================
export function getEffectiveSessionStatus(session: CommunitySession): CommunitySession["status"] {
  if (session.status === "cancelled") return "cancelled";
  if (session.status === "completed") return "completed";
  const start = new Date(session.scheduledAt).getTime();
  if (!Number.isFinite(start)) return session.status || "upcoming";
  const end = start + Math.max(15, Number(session.durationMinutes) || 60) * 60 * 1000;
  const now = Date.now();
  if (session.status === "live") {
    return now > end ? "completed" : "live";
  }
  if (now >= start && now <= end) return "live";
  if (now > end) return "completed";
  return "upcoming";
}

export async function fetchCommunitySessions(): Promise<CommunitySession[]> {
  try {
    const snap = await getDocs(query(collection(db, "communitySessions"), limit(150)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) } as CommunitySession))
      .sort((a, b) => (a.scheduledAt || "").localeCompare(b.scheduledAt || ""));
  } catch {
    return [];
  }
}

export function subscribeCommunitySessions(
  onData: (sessions: CommunitySession[]) => void,
  onError?: (err: any) => void
): () => void {
  const q = query(collection(db, "communitySessions"), limit(150));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as any) } as CommunitySession))
        .sort((a, b) => (a.scheduledAt || "").localeCompare(b.scheduledAt || ""));
      onData(list);
    },
    (err) => onError?.(err)
  );
}

export async function saveCommunitySession(session: CommunitySession): Promise<void> {
  await setDoc(doc(db, "communitySessions", session.id), clean(session));
}

export async function updateCommunitySession(
  sessionId: string,
  data: Partial<CommunitySession>
): Promise<void> {
  await updateDoc(doc(db, "communitySessions", sessionId), clean({ ...data, updatedAt: new Date().toISOString() }));
}

export async function deleteCommunitySession(sessionId: string): Promise<void> {
  await deleteDoc(doc(db, "communitySessions", sessionId));
}

export async function fetchSessionRegistrationsForUser(uid: string): Promise<SessionRegistration[]> {
  try {
    const q = query(collection(db, "sessionRegistrations"), where("userId", "==", uid), limit(150));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as SessionRegistration));
  } catch {
    return [];
  }
}

export function subscribeSessionRegistrationsForUser(
  uid: string,
  onData: (regs: SessionRegistration[]) => void
): () => void {
  const q = query(collection(db, "sessionRegistrations"), where("userId", "==", uid), limit(150));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as SessionRegistration)));
    },
    () => onData([])
  );
}

export function subscribeSessionRegistrationsForSession(
  sessionId: string,
  onData: (regs: SessionRegistration[]) => void
): () => void {
  const q = query(collection(db, "sessionRegistrations"), where("sessionId", "==", sessionId), limit(300));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as SessionRegistration)));
    },
    () => onData([])
  );
}

export async function fetchAllSessionRegistrations(): Promise<SessionRegistration[]> {
  try {
    const snap = await getDocs(query(collection(db, "sessionRegistrations"), limit(500)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as SessionRegistration));
  } catch {
    return [];
  }
}

export async function saveSessionRegistration(reg: SessionRegistration): Promise<void> {
  await setDoc(doc(db, "sessionRegistrations", reg.id), clean(reg));
}

export async function updateSessionRegistration(
  regId: string,
  data: Partial<SessionRegistration>
): Promise<void> {
  await updateDoc(doc(db, "sessionRegistrations", regId), clean(data));
}

export async function deleteSessionRegistration(regId: string): Promise<void> {
  await deleteDoc(doc(db, "sessionRegistrations", regId));
}

export function subscribeSessionDiscussions(
  sessionId: string,
  onData: (items: SessionDiscussionMessage[]) => void
): () => void {
  const q = query(
    collection(db, "communitySessions", sessionId, "discussions"),
    orderBy("createdAt", "asc"),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as SessionDiscussionMessage)));
    },
    () => onData([])
  );
}

export async function sendSessionDiscussion(
  sessionId: string,
  msg: SessionDiscussionMessage
): Promise<void> {
  await setDoc(doc(db, "communitySessions", sessionId, "discussions", msg.id), clean(msg));
}

export async function deleteSessionDiscussion(sessionId: string, msgId: string): Promise<void> {
  await deleteDoc(doc(db, "communitySessions", sessionId, "discussions", msgId));
}

// ==========================================
// MODERATION RECORDS & REAL-TIME NOTIFICATIONS
// ==========================================
export async function saveModerationRecord(record: ModerationRecord): Promise<void> {
  await setDoc(doc(db, "moderationRecords", record.id), clean(record));
}

export async function fetchModerationRecords(): Promise<ModerationRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, "moderationRecords"), limit(200)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) } as ModerationRecord))
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  } catch {
    return [];
  }
}

export function subscribeUserNotifications(
  uid: string,
  onData: (items: AppNotification[]) => void
): () => void {
  const q = query(collection(db, "notifications"), where("userId", "==", uid), limit(80));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as any) } as AppNotification))
        .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
      onData(list);
    },
    () => onData([])
  );
}

export function subscribeDiscussions(
  onData: (items: import("../types").CommunityDiscussion[]) => void,
  courseCode?: string,
  includeHidden = false
): () => void {
  const q = courseCode && courseCode !== "ALL"
    ? query(collection(db, "discussions"), where("courseCode", "==", courseCode), limit(150))
    : query(collection(db, "discussions"), limit(150));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as any) } as import("../types").CommunityDiscussion))
        .filter((d) => includeHidden || d.status === "active")
        .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
      onData(list);
    },
    () => onData([])
  );
}

// ==========================================
// GLOBAL CRUD UPDATE / DELETE HELPERS
// ==========================================
export async function updateDmMessageText(threadId: string, messageId: string, newText: string): Promise<void> {
  await updateDoc(doc(db, "dmThreads", threadId, "messages", messageId), {
    text: newText.trim().slice(0, 2500),
    edited: true,
    updatedAt: new Date().toISOString(),
  });
}

export async function deleteDmThread(threadId: string): Promise<void> {
  try {
    const msgs = await getDocs(query(collection(db, "dmThreads", threadId, "messages"), limit(200)));
    if (!msgs.empty) {
      const batch = writeBatch(db);
      msgs.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch {
    // Continue deleting parent thread
  }
  await deleteDoc(doc(db, "dmThreads", threadId));
}

export async function updateGroupMessageText(groupId: string, messageId: string, newText: string): Promise<void> {
  await updateDoc(doc(db, "studyGroups", groupId, "messages", messageId), {
    text: newText.trim().slice(0, 2500),
    edited: true,
    updatedAt: new Date().toISOString(),
  });
}

export async function updateGroupAnnouncement(
  groupId: string,
  annId: string,
  data: Partial<GroupAnnouncement>
): Promise<void> {
  await updateDoc(doc(db, "studyGroups", groupId, "announcements", annId), clean(data));
}

export async function updateSessionDiscussionText(
  sessionId: string,
  msgId: string,
  newText: string
): Promise<void> {
  await updateDoc(doc(db, "communitySessions", sessionId, "discussions", msgId), {
    text: newText.trim().slice(0, 2000),
    edited: true,
    updatedAt: new Date().toISOString(),
  });
}

export async function transferGroupOwnership(
  groupId: string,
  previousOwnerId: string,
  newOwnerId: string,
  newOwnerName: string
): Promise<void> {
  const now = new Date().toISOString();
  await updateDoc(doc(db, "studyGroups", groupId), {
    creatorId: newOwnerId,
    creatorName: newOwnerName,
    adminIds: arrayUnion(newOwnerId),
    updatedAt: now,
  });
  await updateDoc(doc(db, "groupMemberships", `${groupId}_${newOwnerId}`), {
    role: "admin",
    status: "active",
    updatedAt: now,
  }).catch(() => {});
  await updateDoc(doc(db, "groupMemberships", `${groupId}_${previousOwnerId}`), {
    role: "member",
    updatedAt: now,
  }).catch(() => {});
}

export async function deleteUserNotification(id: string): Promise<void> {
  await deleteDoc(doc(db, "notifications", id));
}

export async function updateStudentUploadMeta(
  id: string,
  data: { title?: string; courseCode?: string }
): Promise<void> {
  await updateDoc(
    doc(db, "studentUploads", id),
    clean({
      title: data.title?.trim().slice(0, 160),
      courseCode: data.courseCode?.trim().toUpperCase() || undefined,
      updatedAt: new Date().toISOString(),
    })
  );
}

export async function deleteModerationRecord(id: string): Promise<void> {
  await deleteDoc(doc(db, "moderationRecords", id));
}

export async function deleteContentReport(id: string): Promise<void> {
  await deleteDoc(doc(db, "contentReports", id));
}

export async function deleteChallenge(id: string): Promise<void> {
  await deleteDoc(doc(db, "challenges", id));
}

export async function adminDeleteUserRecord(targetUid: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "admins", targetUid)).catch(() => {});
    await deleteDoc(doc(db, "moderators", targetUid)).catch(() => {});
    await deleteDoc(doc(db, "users", targetUid));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `users/${targetUid}`);
  }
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
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, `practiceChallengeAttempts/${attempt.id}`);
  }
}

export async function fetchPracticeChallengeAttempts(uid: string): Promise<PracticeChallengeAttempt[]> {
  try {
    const q = query(
      collection(db, "practiceChallengeAttempts"),
      where("userId", "==", uid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) } as PracticeChallengeAttempt))
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, "practiceChallengeAttempts");
  }
}

// ==========================================
// PEER / VOLUNTEER TUTORING HELP REQUESTS
// ==========================================
export async function fetchTutorHelpRequests(courseCode?: string): Promise<TutorHelpRequest[]> {
  try {
    const constraints: any[] = [];
    if (courseCode && courseCode !== "ALL") {
      constraints.push(where("courseCode", "==", courseCode.trim().toUpperCase()));
    }
    constraints.push(limit(100));
    const snap = await getDocs(query(collection(db, "tutorHelpRequests"), ...constraints));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) } as TutorHelpRequest))
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, "tutorHelpRequests");
  }
}

export async function saveTutorHelpRequest(req: TutorHelpRequest): Promise<void> {
  try {
    const now = new Date().toISOString();
    await setDoc(
      doc(db, "tutorHelpRequests", req.id),
      clean({
        userId: req.userId,
        userName: req.userName.slice(0, 120),
        courseCode: req.courseCode.trim().toUpperCase().slice(0, 40),
        topic: req.topic.trim().slice(0, 160),
        details: req.details.trim().slice(0, 1500),
        status: req.status || "open",
        helperId: req.helperId || undefined,
        helperName: req.helperName ? req.helperName.slice(0, 120) : undefined,
        createdAt: req.createdAt || now,
        updatedAt: now,
      })
    );
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `tutorHelpRequests/${req.id}`);
  }
}

export async function updateTutorHelpRequest(id: string, data: Partial<TutorHelpRequest>): Promise<void> {
  try {
    await updateDoc(
      doc(db, "tutorHelpRequests", id),
      clean({
        ...data,
        updatedAt: new Date().toISOString(),
      })
    );
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `tutorHelpRequests/${id}`);
  }
}

export async function deleteTutorHelpRequest(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "tutorHelpRequests", id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `tutorHelpRequests/${id}`);
  }
}

// ==========================================
// ADMIN ANALYTICS (CAPPED QUERIES)
// ==========================================
export async function fetchAdminQuizAttempts(maxLimit = 200): Promise<QuizAttempt[]> {
  try {
    const snap = await getDocs(query(collection(db, "quizAttempts"), limit(maxLimit)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as QuizAttempt));
  } catch {
    return [];
  }
}

export async function fetchAdminChallengeSubmissions(maxLimit = 200): Promise<ChallengeSubmission[]> {
  try {
    const snap = await getDocs(query(collection(db, "challengeSubmissions"), limit(maxLimit)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as ChallengeSubmission));
  } catch {
    return [];
  }
}

export async function fetchAdminStudyGroupsCount(): Promise<number> {
  try {
    const snap = await getDocs(query(collection(db, "studyGroups"), limit(500)));
    return snap.size;
  } catch {
    return 0;
  }
}

export async function fetchAdminDiscussionsCount(): Promise<number> {
  try {
    const snap = await getDocs(query(collection(db, "discussions"), limit(500)));
    return snap.size;
  } catch {
    return 0;
  }
}

// ==========================================
// SEMANTIC DEDUPLICATION GOVERNANCE, BACKUPS & ROLLBACK
// ==========================================
export async function fetchDedupReviews(maxLimit = 250): Promise<DedupReviewRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, "dedupReviews"), limit(maxLimit)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) } as DedupReviewRecord))
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  } catch {
    return [];
  }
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
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `dedupReviews/${record.id}`);
  }
}

export async function fetchDedupExclusions(maxLimit = 500): Promise<DedupExclusionRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, "dedupExclusions"), limit(maxLimit)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) } as DedupExclusionRecord))
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  } catch {
    return [];
  }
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
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `dedupExclusions/${record.id}`);
  }
}

export async function deleteDedupExclusion(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "dedupExclusions", id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `dedupExclusions/${id}`);
  }
}

export async function fetchQuestionBackups(maxLimit = 200): Promise<QuestionBackupSnapshot[]> {
  try {
    const snap = await getDocs(query(collection(db, "questionBackups"), limit(maxLimit)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) } as QuestionBackupSnapshot))
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  } catch {
    return [];
  }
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
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `questionBackups/restore/${snapshot.id}`);
  }
}

export async function fetchDedupSettingsDoc(): Promise<DedupSettingsRecord | null> {
  try {
    const snap = await getDoc(doc(db, "dedupSettings", "global"));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as any) } as DedupSettingsRecord;
  } catch {
    return null;
  }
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
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, "dedupSettings/global");
  }
}

