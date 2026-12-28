export interface RateLimitOptions {
  limit?: number;
  windowMs?: number;
  nowMs?: number;
}

export interface RateLimitResult {
  allowed: boolean;
  reason?: "honeypot" | "rate_limit";
  remaining: number;
  retryAfterSeconds?: number;
}

const DEFAULT_LIMIT = 5;
const DEFAULT_WINDOW_MS = 60_000;
const MAX_TRACKED_KEYS = 2_000;

const requestLog = new Map<string, number[]>();

function pruneStaleKeys(now: number, windowMs: number): void {
  if (requestLog.size <= MAX_TRACKED_KEYS) return;
  for (const [key, timestamps] of requestLog.entries()) {
    const active = timestamps.filter((t) => now - t < windowMs);
    if (active.length === 0) {
      requestLog.delete(key);
    } else {
      requestLog.set(key, active);
    }
  }
}

/**
 * Lightweight anti-spam guard combining hidden honeypot check with per-key sliding window rate limit.
 */
export function checkHoneypotAndRateLimit(
  key: string,
  honeypotValue: string | undefined,
  options?: RateLimitOptions,
): RateLimitResult {
  if (honeypotValue && honeypotValue.trim().length > 0) {
    return {
      allowed: false,
      reason: "honeypot",
      remaining: 0,
    };
  }

  const limit = options?.limit ?? DEFAULT_LIMIT;
  const windowMs = options?.windowMs ?? DEFAULT_WINDOW_MS;
  const now = options?.nowMs ?? Date.now();
  const normalizedKey = key.trim() || "anonymous";

  pruneStaleKeys(now, windowMs);

  const existing = requestLog.get(normalizedKey) ?? [];
  const recent = existing.filter((timestamp) => now - timestamp < windowMs);

  if (recent.length >= limit) {
    const oldest = recent[0];
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldest + windowMs - now) / 1000),
    );
    requestLog.set(normalizedKey, recent);
    return {
      allowed: false,
      reason: "rate_limit",
      remaining: 0,
      retryAfterSeconds,
    };
  }

  recent.push(now);
  requestLog.set(normalizedKey, recent);

  return {
    allowed: true,
    remaining: Math.max(0, limit - recent.length),
  };
}

export function resetRateLimitStore(): void {
  requestLog.clear();
}

export function extractClientIp(headers: Pick<Headers, "get">): string {
  const cfIp = headers.get("cf-connecting-ip");
  if (cfIp && cfIp.trim()) return cfIp.trim();

  const forwarded = headers.get("x-forwarded-for");
  if (forwarded && forwarded.trim()) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }

  const realIp = headers.get("x-real-ip");
  if (realIp && realIp.trim()) return realIp.trim();

  return "unknown";
}
