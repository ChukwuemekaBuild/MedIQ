/**
 * Shared client-side TTL cache & in-flight request deduplicator for MedIQ.
 *
 * Guarantees:
 * - Zero duplicate simultaneous Firestore requests for the same key.
 * - Sensible TTL expiration with manual invalidation on writes/deletes.
 * - Strict user-scoped key prefixing (`u:<uid>:...`) cleared on logout / account switch
 *   so private student data can never leak across accounts.
 * - Optional sessionStorage persistence for compact shared academic metadata (courses, configs).
 */

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  storedAt: number;
}

const memoryCache = new Map<string, CacheEntry<any>>();
const inFlight = new Map<string, Promise<any>>();
const STORAGE_PREFIX = "mediq_fbcache_v1:";

function readSession<T>(key: string): CacheEntry<T> | null {
  try {
    if (typeof sessionStorage === "undefined") return null;
    const raw = sessionStorage.getItem(STORAGE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEntry<T>;
    if (!parsed || typeof parsed.expiresAt !== "number" || Date.now() > parsed.expiresAt) {
      sessionStorage.removeItem(STORAGE_PREFIX + key);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeSession<T>(key: string, entry: CacheEntry<T>): void {
  try {
    if (typeof sessionStorage === "undefined") return;
    const raw = JSON.stringify(entry);
    // Avoid bloating sessionStorage (> 600 KB per entry)
    if (raw.length > 600_000) return;
    sessionStorage.setItem(STORAGE_PREFIX + key, raw);
  } catch {
    // Quota full or storage disabled; keep in-memory cache working
  }
}

function removeSession(key: string): void {
  try {
    if (typeof sessionStorage === "undefined") return;
    sessionStorage.removeItem(STORAGE_PREFIX + key);
  } catch {
    // ignore
  }
}

export function userCacheKey(uid: string, name: string): string {
  return `u:${uid}:${name}`;
}

export function getCachedValue<T>(key: string, persistInSession = false): { hit: true; value: T } | { hit: false } {
  const now = Date.now();
  const mem = memoryCache.get(key);
  if (mem) {
    if (now <= mem.expiresAt) {
      return { hit: true, value: mem.value as T };
    }
    memoryCache.delete(key);
    removeSession(key);
  }
  if (persistInSession) {
    const stored = readSession<T>(key);
    if (stored) {
      memoryCache.set(key, stored);
      return { hit: true, value: stored.value };
    }
  }
  return { hit: false };
}

export function setCachedValue<T>(key: string, value: T, ttlMs: number, persistInSession = false): void {
  const now = Date.now();
  const entry: CacheEntry<T> = {
    value,
    storedAt: now,
    expiresAt: now + Math.max(1000, ttlMs),
  };
  memoryCache.set(key, entry);
  if (persistInSession) {
    writeSession(key, entry);
  }
}

export async function cachedFetch<T>(
  key: string,
  fetcher: () => Promise<T>,
  options: {
    ttlMs: number;
    forceRefresh?: boolean;
    persistInSession?: boolean;
    onCacheHit?: (value: T) => void;
  }
): Promise<T> {
  const { ttlMs, forceRefresh = false, persistInSession = false, onCacheHit } = options;

  if (!forceRefresh) {
    const existing = getCachedValue<T>(key, persistInSession);
    if (existing.hit) {
      onCacheHit?.(existing.value);
      return existing.value;
    }
  }

  const inflightPromise = inFlight.get(key);
  if (inflightPromise) {
    return inflightPromise as Promise<T>;
  }

  const promise = fetcher()
    .then((result) => {
      setCachedValue(key, result, ttlMs, persistInSession);
      return result;
    })
    .finally(() => {
      inFlight.delete(key);
    });

  inFlight.set(key, promise);
  return promise;
}

export function invalidateCacheKey(key: string): void {
  memoryCache.delete(key);
  removeSession(key);
}

export function invalidateCachePrefix(prefix: string): void {
  for (const key of Array.from(memoryCache.keys())) {
    if (key.startsWith(prefix)) {
      memoryCache.delete(key);
    }
  }
  try {
    if (typeof sessionStorage !== "undefined") {
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith(STORAGE_PREFIX + prefix)) {
          sessionStorage.removeItem(k);
        }
      }
    }
  } catch {
    // ignore
  }
}

/**
 * Clears all cached entries belonging to a specific user (or all users if uid omitted).
 * Always called on logout and when the authenticated account switches.
 */
export function clearUserScopedCache(uid?: string): void {
  const prefix = uid ? `u:${uid}:` : "u:";
  invalidateCachePrefix(prefix);
  for (const key of Array.from(inFlight.keys())) {
    if (key.startsWith(prefix)) {
      inFlight.delete(key);
    }
  }
}

export function clearAllFirebaseCache(): void {
  memoryCache.clear();
  inFlight.clear();
  try {
    if (typeof sessionStorage !== "undefined") {
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith(STORAGE_PREFIX)) {
          sessionStorage.removeItem(k);
        }
      }
    }
  } catch {
    // ignore
  }
}

export function getCacheStats(): { entries: number; inFlight: number } {
  return {
    entries: memoryCache.size,
    inFlight: inFlight.size,
  };
}
