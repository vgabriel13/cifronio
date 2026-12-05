interface BucketEntry {
  timestamps: number[];
}

const buckets = new Map<string, BucketEntry>();
const MAX_BUCKETS = 5000;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * In-memory sliding-window rate limiter (edge & serverless compatible).
 * Protects against rapid bursts, credential stuffing, and automated bot floods.
 */
export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  nowMs = Date.now()
): RateLimitResult {
  // Periodic eviction to prevent unbounded memory growth under distributed DDoS
  if (buckets.size > MAX_BUCKETS) {
    const oldestAllowed = nowMs - windowMs;
    for (const [k, entry] of buckets.entries()) {
      if (
        entry.timestamps.length === 0 ||
        entry.timestamps[entry.timestamps.length - 1] < oldestAllowed
      ) {
        buckets.delete(k);
      }
    }
  }

  const cutoff = nowMs - windowMs;
  let entry = buckets.get(key);
  if (!entry) {
    entry = { timestamps: [] };
    buckets.set(key, entry);
  }

  entry.timestamps = entry.timestamps.filter((t) => t > cutoff);

  if (entry.timestamps.length >= limit) {
    const oldestInWindow = entry.timestamps[0];
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldestInWindow + windowMs - nowMs) / 1000)
    );
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
    };
  }

  entry.timestamps.push(nowMs);
  return {
    allowed: true,
    remaining: Math.max(0, limit - entry.timestamps.length),
    retryAfterSeconds: 0,
  };
}

const MALICIOUS_BOT_UA_REGEX =
  /sqlmap|nikto|acunetix|nessus|masscan|zgrab|nmap|dirbuster|gobuster|wfuzz|nuclei|wpscan|hydra|havij|python-requests\/2\..*bot|scrapy/i;

export function isBlockedBotUserAgent(userAgent: string | null): boolean {
  if (!userAgent) return false;
  return MALICIOUS_BOT_UA_REGEX.test(userAgent);
}

/**
 * Verifies same-origin for browser state-changing requests (CSRF defense-in-depth).
 * Requests without an Origin header (e.g. non-browser trusted CLI with Bearer auth)
 * are allowed through and gated by `requireWriteAuth`.
 */
export function isAllowedMutationOrigin(
  originHeader: string | null,
  hostHeader: string | null
): boolean {
  if (!originHeader || !hostHeader) return true;
  try {
    const originHost = new URL(originHeader).host.toLowerCase();
    return originHost === hostHeader.toLowerCase();
  } catch {
    return false;
  }
}
