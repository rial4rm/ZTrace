type WindowUnit = "s" | "m" | "h";
type WindowString = `${number} ${WindowUnit}`;

type InMemoryLimiter = {
  requests: number;
  windowMs: number;
  buckets: Map<string, number[]>;
};

const MAX_BUCKETS = 10000;
const DEFAULT_WINDOWS = {
  clientAuth: "1 m" as WindowString,
  commandPoll: "1 m" as WindowString,
  download: "1 h" as WindowString,
  login: "1 m" as WindowString,
};

function parseWindow(window: WindowString): number {
  const [amountRaw, unit] = window.split(" ") as [string, WindowUnit];
  const amount = Number(amountRaw);
  if (!Number.isFinite(amount) || amount <= 0) return 60000;
  if (unit === "s") return amount * 1000;
  if (unit === "m") return amount * 60_000;
  return amount * 3_600_000;
}

function makeRatelimit(requests: number, window: WindowString): InMemoryLimiter {
  return {
    requests,
    windowMs: parseWindow(window),
    buckets: new Map<string, number[]>(),
  };
}

function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

// ─── Rate limiters (in-memory) ────────────────────────────────────────────────
// Note: this is process-local. In multi-instance deployments, use sticky routing
// or move to a shared store.
// Defaults are intentionally more forgiving for desktop-client retry patterns.
export const clientAuthLimiter = makeRatelimit(
  envInt("RATE_LIMIT_CLIENT_AUTH_REQUESTS", 20),
  DEFAULT_WINDOWS.clientAuth
);
export const commandPollLimiter = makeRatelimit(
  envInt("RATE_LIMIT_COMMAND_POLL_REQUESTS", 120),
  DEFAULT_WINDOWS.commandPoll
);
export const downloadLimiter = makeRatelimit(
  envInt("RATE_LIMIT_DOWNLOAD_REQUESTS", 30),
  DEFAULT_WINDOWS.download
);
export const loginLimiter = makeRatelimit(
  envInt("RATE_LIMIT_LOGIN_REQUESTS", 30),
  DEFAULT_WINDOWS.login
);

// ─── Helper ───────────────────────────────────────────────────────────────────
export async function checkRateLimit(
  limiter: InMemoryLimiter | null,
  identifier: string
): Promise<{ success: boolean; limit: number; remaining: number; reset: number } | null> {
  if (process.env.SKIP_RATE_LIMIT === "true") return null;
  if (!limiter) return null;

  const now = Date.now();
  const windowStart = now - limiter.windowMs;
  const key = identifier || "anonymous";

  const prev = limiter.buckets.get(key) ?? [];
  const kept = prev.filter((ts) => ts > windowStart);
  const success = kept.length < limiter.requests;

  if (success) {
    kept.push(now);
  }
  limiter.buckets.set(key, kept);

  // Opportunistic cleanup to prevent unbounded memory growth.
  if (limiter.buckets.size > MAX_BUCKETS) {
    for (const [bucketKey, hits] of limiter.buckets) {
      const active = hits.filter((ts) => ts > windowStart);
      if (active.length === 0) limiter.buckets.delete(bucketKey);
      else limiter.buckets.set(bucketKey, active);
      if (limiter.buckets.size <= MAX_BUCKETS) break;
    }
  }

  const oldestKept = kept[0];
  const reset = oldestKept ? oldestKept + limiter.windowMs : now + limiter.windowMs;
  const remaining = Math.max(0, limiter.requests - kept.length);

  return {
    success,
    limit: limiter.requests,
    remaining,
    reset,
  };
}

/**
 * Returns a 429 Response with Retry-After header.
 */
export function rateLimitResponse(reset: number): Response {
  const retryAfter = Math.max(1, Math.ceil((reset - Date.now()) / 1000));
  return new Response(
    JSON.stringify({ error: "Too many requests", retryAfter }),
    {
      status: 429,
      headers: {
        "Content-Type": "application/json",
        "Retry-After": String(retryAfter),
      },
    }
  );
}
