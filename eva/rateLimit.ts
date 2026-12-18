const WINDOW_MS = 60_000;
const DEFAULT_MAX_PER_WINDOW = 20;

const ownerBuckets = new Map<string, number[]>();

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export function checkEvaRateLimit(
  ownerUserId: string,
  maxPerMinute = DEFAULT_MAX_PER_WINDOW,
  nowMs = Date.now()
): RateLimitResult {
  const cutoff = nowMs - WINDOW_MS;
  const timestamps = (ownerBuckets.get(ownerUserId) || []).filter((t) => t > cutoff);

  if (timestamps.length >= maxPerMinute) {
    const oldest = timestamps[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + WINDOW_MS - nowMs) / 1000));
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
