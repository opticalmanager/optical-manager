/**
 * Bounded LRU + TTL cache for aggregated dashboard year portions.
 * Closed historical years are immutable and safely cached for 5 minutes;
 * active current-year / full distinct rollups use a short 20-second TTL.
 */
interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const MAX_CACHE_ENTRIES = 250;
const globalCacheKey = "__opticalManagerDashboardPortionCache";

function getStore(): Map<string, CacheEntry<any>> {
  const g = globalThis as any;
  if (!g[globalCacheKey]) {
    g[globalCacheKey] = new Map<string, CacheEntry<any>>();
  }
  return g[globalCacheKey];
}

export function getCachedPortion<T>(key: string): T | null {
  const store = getStore();
  const entry = store.get(key);
  if (!entry) return null;

  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    return null;
  }

  // Refresh LRU recency
  store.delete(key);
  store.set(key, entry);
  return entry.value as T;
}

export function setCachedPortion<T>(key: string, value: T, ttlMs: number): void {
  const store = getStore();
  if (store.has(key)) {
    store.delete(key);
  } else if (store.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = store.keys().next().value;
    if (oldestKey) store.delete(oldestKey);
  }
  store.set(key, { value, expiresAt: Date.now() + ttlMs });
}

export function clearDashboardPortionCache(): void {
  getStore().clear();
}
