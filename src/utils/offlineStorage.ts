import { Question, QuizAttempt } from "../types";

const OFFLINE_QUIZZES_KEY = "mediq_offline_quizzes";
const OFFLINE_ATTEMPTS_KEY = "mediq_offline_attempts";
const DOWNLOADED_SUBJECTS_KEY = "mediq_downloaded_subjects";

export function isOnline(): boolean {
  return typeof navigator !== "undefined" ? navigator.onLine : true;
}

// Download and cache quiz questions for offline use
export function saveDownloadedQuiz(subject: string, topic: string, questions: Question[]): void {
  try {
    const key = `${subject}___${topic}`;
    const stored = getDownloadedQuizzes();
    stored[key] = questions;
    localStorage.setItem(OFFLINE_QUIZZES_KEY, JSON.stringify(stored));

    // Update list of downloaded subjects/topics
    const downloadedList = getDownloadedSubjectsList();
    if (!downloadedList.includes(key)) {
      downloadedList.push(key);
      localStorage.setItem(DOWNLOADED_SUBJECTS_KEY, JSON.stringify(downloadedList));
    }
  } catch (err) {
    console.error("Failed to save quiz for offline use:", err);
  }
}

export function getDownloadedQuizzes(): Record<string, Question[]> {
  try {
    const raw = localStorage.getItem(OFFLINE_QUIZZES_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function getDownloadedSubjectsList(): string[] {
  try {
    const raw = localStorage.getItem(DOWNLOADED_SUBJECTS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function isQuizDownloaded(subject: string, topic: string): boolean {
  const key = `${subject}___${topic}`;
  const list = getDownloadedSubjectsList();
  return list.includes(key) || list.includes(`${subject}___All`);
}

export function getOfflineQuestions(subject: string, topic: string): Question[] | null {
  const quizzes = getDownloadedQuizzes();
  const key = `${subject}___${topic}`;
  if (quizzes[key] && quizzes[key].length > 0) {
    return quizzes[key];
  }
  // Fallback to subject-level cache
  const subjectKey = `${subject}___All`;
  if (quizzes[subjectKey] && quizzes[subjectKey].length > 0) {
    return quizzes[subjectKey];
  }
  return null;
}

// Save quiz attempt locally when offline or for instant responsiveness
export function saveOfflineAttempt(attempt: QuizAttempt): void {
  try {
    const raw = localStorage.getItem(OFFLINE_ATTEMPTS_KEY);
    const attempts: QuizAttempt[] = raw ? JSON.parse(raw) : [];
    attempts.unshift(attempt);
    localStorage.setItem(OFFLINE_ATTEMPTS_KEY, JSON.stringify(attempts));
  } catch (err) {
    console.error("Failed to save offline attempt:", err);
  }
}

export function getStoredAttempts(): QuizAttempt[] {
  try {
    const raw = localStorage.getItem(OFFLINE_ATTEMPTS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

// Sync unsynced offline attempts when back online
export async function syncOfflineAttempts(): Promise<{ syncedCount: number }> {
  if (!isOnline()) return { syncedCount: 0 };

  const attempts = getStoredAttempts();
  const unsynced = attempts.filter((a) => !a.isSynced);
  if (unsynced.length === 0) return { syncedCount: 0 };

  let syncedCount = 0;
  const updated = attempts.map((a) => {
    if (!a.isSynced) {
      syncedCount++;
      return { ...a, isSynced: true };
    }
    return a;
  });

  try {
    localStorage.setItem(OFFLINE_ATTEMPTS_KEY, JSON.stringify(updated));
  } catch (err) {
    console.error("Failed to update synced offline attempts:", err);
  }
  return { syncedCount };
}

// Cryptographic Fisher-Yates shuffle for offline mode fallback
export function cryptoShuffleLocal<T>(items: T[]): T[] {
  const arr = [...items];
  const hasCrypto = typeof window !== "undefined" && window.crypto && typeof window.crypto.getRandomValues === "function";
  for (let i = arr.length - 1; i > 0; i--) {
    let j: number;
    if (hasCrypto) {
      const rand = new Uint32Array(1);
      window.crypto.getRandomValues(rand);
      j = rand[0] % (i + 1);
    } else {
      j = Math.floor(Math.random() * (i + 1));
    }
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

const RECENT_QIDS_PREFIX = "mediq_recent_qids_v1_";
const ACTIVE_SESSION_PREFIX = "mediq_active_exam_v1_";

export function getRecentQuestionIds(userId: string, scopeKey: string): string[] {
  try {
    const raw = localStorage.getItem(`${RECENT_QIDS_PREFIX}${userId || "guest"}_${scopeKey}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function recordRecentQuestionIds(
  userId: string,
  scopeKey: string,
  newIds: string[],
  maxHistory = 300
): void {
  try {
    const existing = getRecentQuestionIds(userId, scopeKey);
    const merged = Array.from(new Set([...newIds, ...existing])).slice(0, maxHistory);
    localStorage.setItem(`${RECENT_QIDS_PREFIX}${userId || "guest"}_${scopeKey}`, JSON.stringify(merged));
  } catch {
    // Non-fatal
  }
}

export function clearRecentQuestionIds(userId: string, scopeKey: string): void {
  try {
    localStorage.removeItem(`${RECENT_QIDS_PREFIX}${userId || "guest"}_${scopeKey}`);
  } catch {
    // Non-fatal
  }
}

export function saveLocalActiveSession(
  scope: "cbt" | "past_questions",
  userId: string,
  payload: Record<string, any>
): void {
  try {
    localStorage.setItem(
      `${ACTIVE_SESSION_PREFIX}${scope}_${userId || "guest"}`,
      JSON.stringify({ ...payload, savedAt: new Date().toISOString() })
    );
  } catch {
    // Non-fatal
  }
}

export function loadLocalActiveSession(
  scope: "cbt" | "past_questions",
  userId: string
): Record<string, any> | null {
  try {
    const raw = localStorage.getItem(`${ACTIVE_SESSION_PREFIX}${scope}_${userId || "guest"}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function clearLocalActiveSession(scope: "cbt" | "past_questions", userId: string): void {
  try {
    localStorage.removeItem(`${ACTIVE_SESSION_PREFIX}${scope}_${userId || "guest"}`);
  } catch {
    // Non-fatal
  }
}

