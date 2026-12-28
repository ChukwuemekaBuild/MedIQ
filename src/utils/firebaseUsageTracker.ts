/**
 * Lightweight, zero-cost application-side Firebase usage telemetry.
 *
 * IMPORTANT:
 * - Counters are stored ONLY in localStorage so monitoring NEVER adds extra Firestore reads/writes.
 * - All numbers represent client-side estimates recorded in this browser session/device and are
 *   NOT Google Cloud's authoritative billing totals.
 * - Daily buckets use Pacific Time (`America/Los_Angeles`) to align with Firestore's midnight Pacific quota reset.
 */

const STORAGE_KEY = "mediq_fb_usage_v1";
const MAX_DAYS_RETAINED = 14;

export const FREE_TIER_LIMITS = {
  dailyReads: 50_000,
  dailyWrites: 40_000,
  dailyDeletes: 20_000,
  dailyRealtimeUpdates: 50_000,
};

export interface CollectionUsageBucket {
  reads: number;
  writes: number;
  deletes: number;
  cacheHits: number;
  readsSaved: number;
}

export interface DailyUsageSnapshot {
  dateKey: string; // YYYY-MM-DD (America/Los_Angeles)
  reads: number;
  writes: number;
  deletes: number;
  cacheHits: number;
  readsSaved: number;
  authChecks: number;
  storageUploads: number;
  storageDownloads: number;
  perCollection: Record<string, CollectionUsageBucket>;
}

interface StoredUsageState {
  days: Record<string, DailyUsageSnapshot>;
  updatedAt: string;
}

let activeRealtimeListeners = 0;
let memoryState: StoredUsageState | null = null;
let flushTimer: number | null = null;

function getPacificDateKey(date = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Los_Angeles",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function emptyDay(dateKey: string): DailyUsageSnapshot {
  return {
    dateKey,
    reads: 0,
    writes: 0,
    deletes: 0,
    cacheHits: 0,
    readsSaved: 0,
    authChecks: 0,
    storageUploads: 0,
    storageDownloads: 0,
    perCollection: {},
  };
}

function loadState(): StoredUsageState {
  if (memoryState) return memoryState;
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as StoredUsageState;
        if (parsed && typeof parsed.days === "object" && parsed.days) {
          memoryState = parsed;
          return memoryState;
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  memoryState = { days: {}, updatedAt: new Date().toISOString() };
  return memoryState;
}

function pruneOldDays(state: StoredUsageState): void {
  const keys = Object.keys(state.days).sort();
  while (keys.length > MAX_DAYS_RETAINED) {
    const oldest = keys.shift();
    if (oldest) delete state.days[oldest];
  }
}

function scheduleFlush(): void {
  if (typeof window === "undefined") return;
  if (flushTimer !== null) return;
  flushTimer = window.setTimeout(() => {
    flushTimer = null;
    try {
      const state = loadState();
      pruneOldDays(state);
      state.updatedAt = new Date().toISOString();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore storage quota errors
    }
  }, 500);
}

function getTodayBucket(): DailyUsageSnapshot {
  const state = loadState();
  const key = getPacificDateKey();
  if (!state.days[key]) {
    state.days[key] = emptyDay(key);
  }
  return state.days[key];
}

function getCollectionBucket(day: DailyUsageSnapshot, collectionName: string): CollectionUsageBucket {
  if (!day.perCollection[collectionName]) {
    day.perCollection[collectionName] = {
      reads: 0,
      writes: 0,
      deletes: 0,
      cacheHits: 0,
      readsSaved: 0,
    };
  }
  return day.perCollection[collectionName];
}

export function trackFirestoreRead(collectionName: string, docCount: number): void {
  const safeCount = Math.max(0, Math.floor(docCount));
  const day = getTodayBucket();
  day.reads += safeCount;
  const col = getCollectionBucket(day, collectionName);
  col.reads += safeCount;
  scheduleFlush();
}

export function trackFirestoreWrite(collectionName: string, opCount = 1): void {
  const safeCount = Math.max(0, Math.floor(opCount));
  const day = getTodayBucket();
  day.writes += safeCount;
  const col = getCollectionBucket(day, collectionName);
  col.writes += safeCount;
  scheduleFlush();
}

export function trackFirestoreDelete(collectionName: string, opCount = 1): void {
  const safeCount = Math.max(0, Math.floor(opCount));
  const day = getTodayBucket();
  day.deletes += safeCount;
  const col = getCollectionBucket(day, collectionName);
  col.deletes += safeCount;
  scheduleFlush();
}

export function trackCacheHit(collectionName: string, estimatedDocsSaved: number): void {
  const safeSaved = Math.max(1, Math.floor(estimatedDocsSaved || 1));
  const day = getTodayBucket();
  day.cacheHits += 1;
  day.readsSaved += safeSaved;
  const col = getCollectionBucket(day, collectionName);
  col.cacheHits += 1;
  col.readsSaved += safeSaved;
  scheduleFlush();
}

export function trackAuthCheck(count = 1): void {
  const day = getTodayBucket();
  day.authChecks += Math.max(1, Math.floor(count));
  scheduleFlush();
}

export function trackStorageTransfer(direction: "upload" | "download", count = 1): void {
  const day = getTodayBucket();
  if (direction === "upload") day.storageUploads += count;
  else day.storageDownloads += count;
  scheduleFlush();
}

export function registerRealtimeListener(delta: 1 | -1): void {
  activeRealtimeListeners = Math.max(0, activeRealtimeListeners + delta);
}

export function getActiveRealtimeListenerCount(): number {
  return activeRealtimeListeners;
}

export function getTodayUsageSnapshot(): DailyUsageSnapshot {
  const today = getTodayBucket();
  return {
    ...today,
    perCollection: { ...today.perCollection },
  };
}

export function getRecentDailyUsage(days = 7): DailyUsageSnapshot[] {
  const state = loadState();
  const list: DailyUsageSnapshot[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86_400_000);
    const key = getPacificDateKey(d);
    list.push(state.days[key] ? { ...state.days[key] } : emptyDay(key));
  }
  return list;
}

export function resetLocalUsageCounters(): void {
  memoryState = { days: {}, updatedAt: new Date().toISOString() };
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}
