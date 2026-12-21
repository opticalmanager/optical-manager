import { sql } from "drizzle-orm";
import { db } from "@/lib/drizzle";

const WINDOW_MS = 60_000;
const DEFAULT_MAX_PER_WINDOW = 20;

const ownerBuckets = new Map<string, number[]>();

export type EvaRateLimitScope =
  | "chat"
  | "actions_mutate"
  | "insights_refresh"
  | "bulk_tick"
  | "transcribe";

export interface EvaRateLimitConfig {
  limit: number;
  windowSec: number;
  keyBy: "owner" | "org";
}

export const EVA_RATE_LIMIT_DEFAULTS: Record<EvaRateLimitScope, EvaRateLimitConfig> = {
  chat: { limit: 20, windowSec: 60, keyBy: "owner" },
  actions_mutate: { limit: 30, windowSec: 60, keyBy: "owner" },
  insights_refresh: { limit: 1, windowSec: 300, keyBy: "org" },
  bulk_tick: { limit: 60, windowSec: 60, keyBy: "owner" },
  transcribe: { limit: 30, windowSec: 60, keyBy: "owner" },
};

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
  key?: string;
}

export interface PersistentRateLimitStore {
  incrementWindow(params: {
    key: string;
    windowSec: number;
    nowMs: number;
  }): Promise<{ requestCount: number; windowStartMs: number }>;
}

const drizzleRateLimitStore: PersistentRateLimitStore = {
  async incrementWindow({ key, windowSec, nowMs }) {
    const nowIso = new Date(nowMs).toISOString();
    const res = await db.execute(sql`
      INSERT INTO eva_rate_limits (key, window_start, request_count, updated_at)
      VALUES (${key}, ${nowIso}::timestamptz, 1, ${nowIso}::timestamptz)
      ON CONFLICT (key) DO UPDATE SET
        request_count = CASE
          WHEN eva_rate_limits.window_start + (${windowSec} * INTERVAL '1 second') <= ${nowIso}::timestamptz
            THEN 1
          ELSE eva_rate_limits.request_count + 1
        END,
        window_start = CASE
          WHEN eva_rate_limits.window_start + (${windowSec} * INTERVAL '1 second') <= ${nowIso}::timestamptz
            THEN ${nowIso}::timestamptz
          ELSE eva_rate_limits.window_start
        END,
        updated_at = ${nowIso}::timestamptz
      RETURNING request_count, window_start
    `);

    const rows = Array.isArray(res)
      ? res
      : ((res as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? []);
    const row = (rows[0] ?? {}) as Record<string, unknown>;
    const requestCount = Number(row.request_count ?? 1);
    const windowStartRaw = row.window_start;
    const windowStartMs =
      windowStartRaw instanceof Date
        ? windowStartRaw.getTime()
        : typeof windowStartRaw === "string"
          ? new Date(windowStartRaw).getTime()
          : nowMs;

    return { requestCount, windowStartMs };
  },
};

export function createInMemoryPersistentRateLimitStore(): PersistentRateLimitStore {
  const map = new Map<string, { requestCount: number; windowStartMs: number }>();
  return {
    async incrementWindow({ key, windowSec, nowMs }) {
      const windowMs = windowSec * 1000;
      const existing = map.get(key);
      if (!existing || nowMs - existing.windowStartMs >= windowMs) {
        const fresh = { requestCount: 1, windowStartMs: nowMs };
        map.set(key, fresh);
        return fresh;
      }
      const next = {
        requestCount: existing.requestCount + 1,
        windowStartMs: existing.windowStartMs,
      };
      map.set(key, next);
      return next;
    },
  };
}

let warnedFallback = false;

export interface PersistentRateLimitParams {
  scope: EvaRateLimitScope;
  ownerUserId?: string;
  organizationId: string;
  limit?: number;
  windowSec?: number;
  nowMs?: number;
  store?: PersistentRateLimitStore;
}

/**
 * Atomic, serverless-safe persistent PostgreSQL rate limiter.
 * Falls back safely to in-memory windowing if the migration table is temporarily absent.
 */
export async function checkEvaRateLimitPersistent(
  params: PersistentRateLimitParams
): Promise<RateLimitResult> {
  const cfg = EVA_RATE_LIMIT_DEFAULTS[params.scope];
  const limit = params.limit ?? cfg.limit;
  const windowSec = params.windowSec ?? cfg.windowSec;
  const nowMs = params.nowMs ?? Date.now();
  const store = params.store ?? drizzleRateLimitStore;

  const subject =
    cfg.keyBy === "org"
      ? `org:${params.organizationId}`
      : `owner:${params.ownerUserId || params.organizationId}`;
  const key = `eva:${params.scope}:${subject}`;

  try {
    const { requestCount, windowStartMs } = await store.incrementWindow({
      key,
      windowSec,
      nowMs,
    });

    if (requestCount > limit) {
      const windowEndMs = windowStartMs + windowSec * 1000;
      const retryAfterSeconds = Math.max(1, Math.ceil((windowEndMs - nowMs) / 1000));
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds,
        key,
      };
    }

    // Optional daily org soft guard for chat requests
    if (params.scope === "chat") {
      const dailyLimit = Number(process.env.EVA_DAILY_ORG_REQUEST_LIMIT) || 1000;
      if (dailyLimit > 0) {
        const dayKey = new Date(nowMs).toISOString().slice(0, 10);
        const orgDayKey = `eva:chat_daily:org:${params.organizationId}:${dayKey}`;
        const daily = await store.incrementWindow({
          key: orgDayKey,
          windowSec: 86_400,
          nowMs,
        });
        if (daily.requestCount > dailyLimit) {
          const retryAfterSeconds = Math.max(
            60,
            Math.ceil((daily.windowStartMs + 86_400 * 1000 - nowMs) / 1000)
          );
          return {
            allowed: false,
            remaining: 0,
            retryAfterSeconds,
            key: orgDayKey,
          };
        }
      }
    }

    return {
      allowed: true,
      remaining: Math.max(0, limit - requestCount),
      retryAfterSeconds: 0,
      key,
    };
  } catch {
    if (!warnedFallback) {
      warnedFallback = true;
      console.warn(
        "[eva/rateLimit] eva_rate_limits table unavailable; falling back to in-memory limiter."
      );
    }
    const fallback = checkEvaRateLimit(key, limit, nowMs, windowSec * 1000);
    return { ...fallback, key };
  }
}

/**
 * Synchronous in-memory rate limiter (retained for backwards compatibility & unit tests).
 */
export function checkEvaRateLimit(
  ownerUserId: string,
  maxPerMinute = DEFAULT_MAX_PER_WINDOW,
  nowMs = Date.now(),
  windowMs = WINDOW_MS
): RateLimitResult {
  const cutoff = nowMs - windowMs;
  const timestamps = (ownerBuckets.get(ownerUserId) || []).filter((t) => t > cutoff);

  if (timestamps.length >= maxPerMinute) {
    const oldest = timestamps[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
    ownerBuckets.set(ownerUserId, timestamps);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
    };
  }

  timestamps.push(nowMs);
  ownerBuckets.set(ownerUserId, timestamps);
  return {
    allowed: true,
    remaining: Math.max(0, maxPerMinute - timestamps.length),
    retryAfterSeconds: 0,
  };
}
