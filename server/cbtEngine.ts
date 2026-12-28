import crypto from "crypto";
import fs from "fs";
import path from "path";
import { selectDiverseQuestionsForSession } from "../shared/semanticDedup";

export type OptionLetter = "A" | "B" | "C" | "D";

export interface CbtCandidateQuestion {
  id: string;
  question: string;
  passage?: string;
  questionType?: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  correct_answer: string;
  subject: string;
  topic: string;
  difficulty: string;
  explanation?: string;
  reasoning?: string;
  source?: {
    title?: string;
    author?: string;
    reference?: string;
    year?: number;
    url?: string;
  };
  sourceClassification?: string;
  reviewStatus?: string;
  courseId?: string;
  courseCode?: string;
  courseTitle?: string;
  academicLevel?: string;
  semester?: string;
  examCategory?: string;
  institution?: string;
  examYear?: number;
  diagramUrl?: string;
  dedupClusterId?: string;
  dedupStatus?: string;
  duplicateOfId?: string;
}

export interface SanitizedSessionQuestion {
  id: string;
  question: string;
  passage?: string;
  questionType: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  optionOrder: OptionLetter[];
  optionsShuffled: boolean;
  subject: string;
  topic: string;
  difficulty: string;
  courseId?: string;
  courseCode?: string;
  courseTitle?: string;
  academicLevel?: string;
  examCategory?: string;
  institution?: string;
  examYear?: number;
  diagramUrl?: string;
  source?: {
    title?: string;
    author?: string;
    reference?: string;
    year?: number;
    url?: string;
  };
  sourceClassification?: string;
}

interface StoredAnswerKey {
  questionId: string;
  shuffledCorrectAnswer: OptionLetter;
  originalCorrectAnswer: OptionLetter;
  optionOrder: OptionLetter[];
  optionsShuffled: boolean;
  explanation: string;
  reasoning?: string;
  source?: CbtCandidateQuestion["source"];
  examYear?: number;
  topic: string;
  subject: string;
  courseCode?: string;
}

export interface StoredCbtSession {
  sessionId: string;
  userId: string;
  sessionType: "cbt" | "past_questions";
  mode: "Timed CBT" | "Practice";
  createdAt: string;
  expiresAt: string;
  gradedAt?: string;
  durationSeconds: number;
  requestedCount: number;
  selectedCount: number;
  totalPoolCount: number;
  insufficientBank: boolean;
  unseenPoolExhausted: boolean;
  filters: CbtSessionFilters;
  questions: SanitizedSessionQuestion[];
  answerKeys: Record<string, StoredAnswerKey>;
}

export interface CbtSessionFilters {
  bankScope?: "course" | "english" | "all";
  pathway?: string;
  subject?: string;
  courseCode?: string;
  topic?: string;
  difficulty?: string;
  examYear?: string;
  institution?: string;
}

export interface StartCbtSessionInput {
  userId: string;
  sessionType: "cbt" | "past_questions";
  mode: "Timed CBT" | "Practice";
  requestedCount: number;
  durationMinutes?: number;
  shuffleOptions?: boolean;
  filters?: CbtSessionFilters;
  recentQuestionIds?: string[];
  candidateQuestions: CbtCandidateQuestion[];
}

const DATA_DIR = path.resolve(process.cwd(), "data");
const SESSIONS_FILE = path.join(DATA_DIR, "cbt_sessions.json");
const SECRET_FILE = path.join(DATA_DIR, ".cbt_secret");
const SESSION_TTL_MS = 72 * 60 * 60 * 1000;
const MAX_STORED_SESSIONS = 1500;
const LETTERS: OptionLetter[] = ["A", "B", "C", "D"];

const POSITIONAL_OPTION_PATTERN =
  /\b(all of the above|none of the above|all the above|none of these|all of these|both [a-d] and [a-d]|neither [a-d] nor [a-d]|only [a-d] and [a-d]|[a-d] and [a-d] only|above options?|above statements?|options? [a-d](?:\s*(?:and|or|,)\s*[a-d])+)\b/i;

const sessionsMap = new Map<string, StoredCbtSession>();
let cachedSecret: string | null = null;
let storeLoaded = false;

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function getSessionSecret(): string {
  if (process.env.CBT_SESSION_SECRET && process.env.CBT_SESSION_SECRET.length >= 16) {
    return process.env.CBT_SESSION_SECRET;
  }
  if (cachedSecret) return cachedSecret;
  ensureDataDir();
  try {
    if (fs.existsSync(SECRET_FILE)) {
      const existing = fs.readFileSync(SECRET_FILE, "utf-8").trim();
      if (existing.length >= 32) {
        cachedSecret = existing;
        return cachedSecret;
      }
    }
    const generated = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(SECRET_FILE, generated, { mode: 0o600 });
    cachedSecret = generated;
    return cachedSecret;
  } catch {
    cachedSecret = crypto.randomBytes(32).toString("hex");
    return cachedSecret;
  }
}

function loadSessionsFromDisk() {
  if (storeLoaded) return;
  storeLoaded = true;
  ensureDataDir();
  try {
    if (!fs.existsSync(SESSIONS_FILE)) return;
    const raw = fs.readFileSync(SESSIONS_FILE, "utf-8");
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    const now = Date.now();
    for (const item of parsed) {
      if (!item || typeof item.sessionId !== "string") continue;
      if (item.expiresAt && new Date(item.expiresAt).getTime() < now) continue;
      sessionsMap.set(item.sessionId, item);
    }
  } catch {
    // Start clean if file is missing or unreadable
  }
}

function persistSessionsToDisk() {
  ensureDataDir();
  const now = Date.now();
  for (const [sid, sess] of sessionsMap.entries()) {
    if (new Date(sess.expiresAt).getTime() < now) {
      sessionsMap.delete(sid);
    }
  }
  while (sessionsMap.size > MAX_STORED_SESSIONS) {
    const oldestKey = sessionsMap.keys().next().value;
    if (!oldestKey) break;
    sessionsMap.delete(oldestKey);
  }
  try {
    const tmp = `${SESSIONS_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(Array.from(sessionsMap.values())), "utf-8");
    fs.renameSync(tmp, SESSIONS_FILE);
  } catch {
    // Non-fatal; in-memory session stays active
  }
}

export function cryptoShuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const temp = arr[i];
    arr[i] = arr[j];
    arr[j] = temp;
  }
  return arr;
}

export function normalizeQuestionStem(text: string): string {
  return String(text || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[^\w\s]/g, "")
    .trim();
}

export function hasPositionalOptionReference(q: CbtCandidateQuestion): boolean {
  const opts = [q.option_a, q.option_b, q.option_c, q.option_d];
  return opts.some((opt) => POSITIONAL_OPTION_PATTERN.test(String(opt || "")));
}

function normalizeAnswerLetter(raw: string): OptionLetter | null {
  const cleaned = String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/[^ABCD]/g, "")
    .slice(0, 1);
  if (cleaned === "A" || cleaned === "B" || cleaned === "C" || cleaned === "D") {
    return cleaned;
  }
  return null;
}

function matchesFilters(q: CbtCandidateQuestion, filters: CbtSessionFilters): boolean {
  const cat = `${q.examCategory || ""} ${q.academicLevel || ""}`.toLowerCase();
  const isLegacySchoolLevel =
    /\b(secondary\s*school|ss\s*[1-3]|waec|neco)\b/i.test(cat) &&
    !cat.includes("jamb") &&
    !cat.includes("utme") &&
    !cat.includes("university") &&
    !q.courseCode;
  if (isLegacySchoolLevel) return false;

  const pathway = String(filters.pathway || "All").trim();
  if (pathway && pathway !== "All") {
    const target = pathway.toLowerCase();
    if (target.includes("jamb") || target.includes("utme")) {
      if (!cat.includes("jamb") && !cat.includes("utme")) return false;
    } else if (target.includes("university")) {
      if (!q.courseCode && !cat.includes("university") && !cat.includes("level")) {
        return false;
      }
    } else if (!cat.includes(target)) {
      return false;
    }
  }

  const courseCodeFilter = String(filters.courseCode || "").trim().toUpperCase();
  const subjectFilter = String(filters.subject || "All").trim();
  if (filters.bankScope === "english") {
    if (
      String(q.subject || "").toLowerCase() !== "use of english" &&
      !String(q.examCategory || "").toLowerCase().includes("english")
    ) {
      return false;
    }
  } else if (courseCodeFilter) {
    const qCode = String(q.courseCode || "").trim().toUpperCase();
    const qSubject = String(q.subject || "").trim().toUpperCase();
    if (qCode) {
      if (qCode !== courseCodeFilter) return false;
    } else if (qSubject !== courseCodeFilter && !qSubject.startsWith(`${courseCodeFilter} `)) {
      return false;
    }
  } else if (subjectFilter && subjectFilter !== "All") {
    const lowerTarget = subjectFilter.toLowerCase();
    const qSubject = String(q.subject || "").trim().toLowerCase();
    const qCourseTitle = String(q.courseTitle || "").trim().toLowerCase();
    const qLabel = q.courseCode ? `${q.courseCode} — ${q.subject}`.toLowerCase() : qSubject;
    const qDashLabel = q.courseCode ? `${q.courseCode} - ${q.courseTitle || q.subject}`.toLowerCase() : qSubject;
    if (
      qSubject !== lowerTarget &&
      qCourseTitle !== lowerTarget &&
      qLabel !== lowerTarget &&
      qDashLabel !== lowerTarget &&
      !lowerTarget.includes(` — ${qSubject}`) &&
      !(qCourseTitle && lowerTarget.includes(qCourseTitle))
    ) {
      return false;
    }
  }

  const topicFilter = String(filters.topic || "All").trim();
  if (topicFilter && topicFilter !== "All") {
    if (String(q.topic || "").trim().toLowerCase() !== topicFilter.toLowerCase()) {
      return false;
    }
  }

  const diffFilter = String(filters.difficulty || "All").trim();
  if (diffFilter && diffFilter !== "All") {
    if (String(q.difficulty || "").trim().toLowerCase() !== diffFilter.toLowerCase()) {
      return false;
    }
  }

  const yearFilter = String(filters.examYear || "All").trim();
  if (yearFilter && yearFilter !== "All") {
    const qYear = q.examYear || q.source?.year;
    if (!qYear || String(qYear) !== yearFilter) {
      return false;
    }
  }

  const instFilter = String(filters.institution || "All").trim();
  if (instFilter && instFilter !== "All") {
    if (String(q.institution || "").trim().toLowerCase() !== instFilter.toLowerCase()) {
      return false;
    }
  }

  return true;
}

function deduplicateQuestions(candidates: CbtCandidateQuestion[]): CbtCandidateQuestion[] {
  const seenIds = new Set<string>();
  const seenStems = new Set<string>();
  const valid: CbtCandidateQuestion[] = [];

  for (const q of candidates) {
    if (!q || typeof q.id !== "string" || typeof q.question !== "string") continue;
    if (q.reviewStatus === "archived" || q.dedupStatus === "archived_duplicate") continue;
    const id = q.id.trim();
    const stemNorm = normalizeQuestionStem(q.question);
    const ans = normalizeAnswerLetter(q.correct_answer);
    if (!id || stemNorm.length < 4 || !ans) continue;
    if (
      !String(q.option_a || "").trim() ||
      !String(q.option_b || "").trim() ||
      !String(q.option_c || "").trim() ||
      !String(q.option_d || "").trim()
    ) {
      continue;
    }
    if (seenIds.has(id) || seenStems.has(stemNorm)) continue;
    seenIds.add(id);
    seenStems.add(stemNorm);
    valid.push(q);
  }
  return valid;
}

function shuffleQuestionOptions(
  q: CbtCandidateQuestion,
  allowShuffle: boolean
): {
  sanitized: SanitizedSessionQuestion;
  answerKey: StoredAnswerKey;
} {
  const originalCorrect = normalizeAnswerLetter(q.correct_answer) || "A";
  const qType = String(q.questionType || "mcq").toLowerCase();
  const canShuffle =
    allowShuffle &&
    qType === "mcq" &&
    !hasPositionalOptionReference(q);

  const rawEntries: { orig: OptionLetter; text: string }[] = [
    { orig: "A", text: q.option_a },
    { orig: "B", text: q.option_b },
    { orig: "C", text: q.option_c },
    { orig: "D", text: q.option_d },
  ];

  const finalEntries = canShuffle ? cryptoShuffle(rawEntries) : rawEntries;
  const newAnsIdx = finalEntries.findIndex((e) => e.orig === originalCorrect);
  const shuffledCorrect = newAnsIdx >= 0 ? LETTERS[newAnsIdx] : originalCorrect;
  const optionOrder = finalEntries.map((e) => e.orig);
  const resolvedYear = q.examYear || q.source?.year;

  return {
    sanitized: {
      id: q.id,
      question: q.question,
      passage: q.passage,
      questionType: q.questionType || "mcq",
      option_a: finalEntries[0].text,
      option_b: finalEntries[1].text,
      option_c: finalEntries[2].text,
      option_d: finalEntries[3].text,
      optionOrder,
      optionsShuffled: canShuffle,
      subject: q.subject,
      topic: q.topic,
      difficulty: q.difficulty,
      courseId: q.courseId,
      courseCode: q.courseCode,
      courseTitle: q.courseTitle,
      academicLevel: q.academicLevel,
      examCategory: q.examCategory,
      institution: q.institution,
      examYear: resolvedYear,
      diagramUrl: q.diagramUrl,
      source: q.source,
      sourceClassification: q.sourceClassification,
    },
    answerKey: {
      questionId: q.id,
      shuffledCorrectAnswer: shuffledCorrect,
      originalCorrectAnswer: originalCorrect,
      optionOrder,
      optionsShuffled: canShuffle,
      explanation: q.explanation || "",
      reasoning: q.reasoning,
      source: q.source,
      examYear: resolvedYear,
      topic: q.topic,
      subject: q.subject,
      courseCode: q.courseCode,
    },
  };
}

export function signSessionToken(sessionId: string, userId: string, createdAt: string): string {
  const secret = getSessionSecret();
  return crypto
    .createHmac("sha256", secret)
    .update(`${sessionId}:${userId}:${createdAt}`)
    .digest("hex");
}

export function verifySessionToken(
  session: StoredCbtSession,
  token: string,
  requestUserId?: string
): boolean {
  if (!token || typeof token !== "string") return false;
  if (
    requestUserId &&
    session.userId !== "guest" &&
    requestUserId !== "guest" &&
    session.userId !== requestUserId
  ) {
    return false;
  }
  const expected = signSessionToken(session.sessionId, session.userId, session.createdAt);
  const tokenBuf = Buffer.from(token);
  const expectedBuf = Buffer.from(expected);
  if (tokenBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(tokenBuf, expectedBuf);
}

export function createCbtSession(input: StartCbtSessionInput): {
  empty: boolean;
  totalPoolCount: number;
  insufficientBank: boolean;
  unseenPoolExhausted: boolean;
  session: StoredCbtSession | null;
  sessionToken: string | null;
} {
  loadSessionsFromDisk();

  const filters = input.filters || {};
  const deduped = deduplicateQuestions(input.candidateQuestions || []);
  const filteredPool = deduped.filter((q) => matchesFilters(q, filters));

  if (filteredPool.length === 0) {
    return {
      empty: true,
      totalPoolCount: 0,
      insufficientBank: true,
      unseenPoolExhausted: true,
      session: null,
      sessionToken: null,
    };
  }

  const requestedCount = Math.max(1, Math.min(100, Math.floor(input.requestedCount || 10)));
  const recentSet = new Set((input.recentQuestionIds || []).map((id) => String(id).trim()));

  const unseen = cryptoShuffle(filteredPool.filter((q) => !recentSet.has(q.id)));
  const seen = cryptoShuffle(filteredPool.filter((q) => recentSet.has(q.id)));
  const diversePool = selectDiverseQuestionsForSession([...unseen, ...seen]);
  const diverseUnseenCount = diversePool.filter((q) => !recentSet.has(q.id)).length;

  const takeCount = Math.min(requestedCount, diversePool.length);
  const combinedSlice = diversePool.slice(0, takeCount);

  // Final cryptographic shuffle so unseen and seen questions mix unpredictably
  const selectedQuestions = cryptoShuffle(combinedSlice);

  const allowOptionShuffle = input.shuffleOptions !== false;
  const sanitizedQuestions: SanitizedSessionQuestion[] = [];
  const answerKeys: Record<string, StoredAnswerKey> = {};

  for (const q of selectedQuestions) {
    const { sanitized, answerKey } = shuffleQuestionOptions(q, allowOptionShuffle);
    sanitizedQuestions.push(sanitized);
    answerKeys[q.id] = answerKey;
  }

  const now = new Date();
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();
  const sessionId = `cbt_${crypto.randomUUID()}`;
  const defaultMinutes = Math.max(1, Math.min(240, Number(input.durationMinutes) || selectedQuestions.length));
  const durationSeconds = defaultMinutes * 60;

  const session: StoredCbtSession = {
    sessionId,
    userId: input.userId || "guest",
    sessionType: input.sessionType,
    mode: input.mode,
    createdAt,
    expiresAt,
    durationSeconds,
    requestedCount,
    selectedCount: sanitizedQuestions.length,
    totalPoolCount: diversePool.length,
    insufficientBank: diversePool.length < requestedCount,
    unseenPoolExhausted: diverseUnseenCount < takeCount,
    filters,
    questions: sanitizedQuestions,
    answerKeys,
  };

  sessionsMap.set(sessionId, session);
  persistSessionsToDisk();

  const sessionToken = signSessionToken(sessionId, session.userId, createdAt);
  return {
    empty: false,
    totalPoolCount: diversePool.length,
    insufficientBank: session.insufficientBank,
    unseenPoolExhausted: session.unseenPoolExhausted,
    session,
    sessionToken,
  };
}

export function getStoredCbtSession(sessionId: string): StoredCbtSession | null {
  loadSessionsFromDisk();
  const session = sessionsMap.get(sessionId);
  if (!session) return null;
  if (new Date(session.expiresAt).getTime() < Date.now()) {
    sessionsMap.delete(sessionId);
    persistSessionsToDisk();
    return null;
  }
  return session;
}

export function checkSingleSessionQuestion(
  session: StoredCbtSession,
  questionId: string,
  selectedOption: string
) {
  const key = session.answerKeys[questionId];
  if (!key) {
    return null;
  }
  const normalizedSelected = normalizeAnswerLetter(selectedOption);
  const isCorrect = normalizedSelected === key.shuffledCorrectAnswer;
  return {
    questionId,
    selectedOption: normalizedSelected || "",
    isCorrect,
    correctOption: key.shuffledCorrectAnswer,
    originalCorrectAnswer: key.originalCorrectAnswer,
    optionOrder: key.optionOrder,
    explanation: key.explanation,
    reasoning: key.reasoning,
    source: key.source,
    examYear: key.examYear,
  };
}

export function gradeStoredCbtSession(
  session: StoredCbtSession,
  answers: Record<string, string>,
  negativeMarkingPenalty = 0,
  passingScorePercent = 50
) {
  let correctCount = 0;
  let incorrectCount = 0;
  let unansweredCount = 0;

  const results: {
    questionId: string;
    selectedOption: string;
    correctOption: OptionLetter;
    originalCorrectAnswer: OptionLetter;
    optionOrder: OptionLetter[];
    isCorrect: boolean;
    explanation: string;
    reasoning?: string;
    source?: CbtCandidateQuestion["source"];
    examYear?: number;
  }[] = [];

  for (const q of session.questions) {
    const key = session.answerKeys[q.id];
    if (!key) continue;
    const rawSel = answers && typeof answers === "object" ? answers[q.id] : "";
    const selected = normalizeAnswerLetter(String(rawSel || "")) || "";
    const isCorrect = Boolean(selected && selected === key.shuffledCorrectAnswer);

    if (!selected) {
      unansweredCount++;
    } else if (isCorrect) {
      correctCount++;
    } else {
      incorrectCount++;
    }

    results.push({
      questionId: q.id,
      selectedOption: selected,
      correctOption: key.shuffledCorrectAnswer,
      originalCorrectAnswer: key.originalCorrectAnswer,
      optionOrder: key.optionOrder,
      isCorrect,
      explanation: key.explanation,
      reasoning: key.reasoning,
      source: key.source,
      examYear: key.examYear,
    });
  }

  const totalQuestions = results.length;
  const penalty = Math.max(0, Math.min(Number(negativeMarkingPenalty) || 0, 1));
  const netScore = Math.max(0, correctCount - incorrectCount * penalty);
  const scorePercentage =
    totalQuestions > 0
      ? Math.min(100, Math.max(0, Math.round((netScore / totalQuestions) * 100)))
      : 0;
  const parsedPass = Number(passingScorePercent);
  const passMark = Number.isFinite(parsedPass) ? Math.min(100, Math.max(0, parsedPass)) : 50;

  session.gradedAt = new Date().toISOString();
  sessionsMap.set(session.sessionId, session);
  persistSessionsToDisk();

  return {
    sessionId: session.sessionId,
    totalQuestions,
    correctCount,
    incorrectCount,
    unansweredCount,
    scorePercentage,
    passed: scorePercentage >= passMark,
    passMark,
    results,
  };
}
