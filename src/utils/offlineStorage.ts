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
