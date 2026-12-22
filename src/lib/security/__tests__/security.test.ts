import { describe, it, expect, beforeEach, afterEach } from "vitest";
import nextConfig from "../../../../next.config";
import {
  sanitizeSearchQuery,
  validateCifraClubUrl,
  validateContentBlocks,
  validateUuidLike,
} from "../validation";
import {
  checkRateLimit,
  isAllowedMutationOrigin,
  isBlockedBotUserAgent,
} from "../rateLimit";
import {
  createSessionToken,
  verifyAdminPassword,
  verifySessionToken,
} from "../auth";

describe("Security Validation Controls", () => {
  it("neutralizes PostgREST filter DSL injection in search queries", () => {
    expect(sanitizeSearchQuery("Zeca,id.eq.1,artist.ilike.*")).toBe(
      "Zeca id eq 1 artist ilike"
    );
    expect(sanitizeSearchQuery("F#m (Capo) %_")).toBe("F#m Capo");
    expect(sanitizeSearchQuery("a".repeat(200)).length).toBeLessThanOrEqual(80);
  });

  it("blocks SSRF, internal IPs, non-allowlisted domains, credentials, and custom ports", () => {
    expect(
      validateCifraClubUrl("http://169.254.169.254/latest/meta-data/").ok
    ).toBe(false);
    expect(validateCifraClubUrl("http://127.0.0.1:3000/api/songs").ok).toBe(
      false
    );
    expect(
      validateCifraClubUrl("https://evil.com/www.cifraclub.com.br/a/b/").ok
    ).toBe(false);
    expect(
      validateCifraClubUrl("https://user:pass@www.cifraclub.com.br/a/b/").ok
    ).toBe(false);
    expect(
      validateCifraClubUrl("https://www.cifraclub.com.br:8080/a/b/").ok
    ).toBe(false);
    expect(validateCifraClubUrl("file:///etc/passwd").ok).toBe(false);

    const valid = validateCifraClubUrl(
      "http://m.cifraclub.com.br/zeca-pagodinho/verdade/?foo=bar#hash"
    );
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.normalizedUrl).toBe(
        "https://www.cifraclub.com.br/zeca-pagodinho/verdade/"
      );
    }
  });

  it("rejects oversized or malformed content_blocks payloads", () => {
    expect(validateContentBlocks([]).ok).toBe(false);
    expect(validateContentBlocks([{ type: "script", html: "<img/>" }]).ok).toBe(
      false
    );

    const tooMany = Array.from({ length: 650 }, () => ({
      type: "section",
      label: "Refrão",
    }));
    expect(validateContentBlocks(tooMany).ok).toBe(false);

    const valid = validateContentBlocks([
      { type: "section", label: "Intro" },
      { type: "chords_only", chords: ["C", "G/B"] },
      {
        type: "lyric_line",
        chords: [{ chord: "Am7", charIndex: 0 }],
        lyric: "Teste válido",
      },
    ]);
    expect(valid.ok).toBe(true);
  });

  it("validates safe IDs and rejects path/query injection strings", () => {
    expect(validateUuidLike("550e8400-e29b-41d4-a716-446655440000")).toBe(true);
    expect(validateUuidLike("../../../etc/passwd")).toBe(false);
    expect(validateUuidLike("1; DROP TABLE songs;--")).toBe(false);
  });
});

describe("Rate Limiting, Bot Filter & CSRF Origin Guard", () => {
  it("enforces sliding-window rate limits and computes retryAfterSeconds", () => {
    const key = `test-bucket-${Date.now()}`;
    const t0 = 1_700_000_000_000;

    expect(checkRateLimit(key, 3, 60_000, t0).allowed).toBe(true);
    expect(checkRateLimit(key, 3, 60_000, t0 + 1000).allowed).toBe(true);
    expect(checkRateLimit(key, 3, 60_000, t0 + 2000).allowed).toBe(true);

    const blocked = checkRateLimit(key, 3, 60_000, t0 + 3000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    // Allowed again once window elapses
    expect(checkRateLimit(key, 3, 60_000, t0 + 61_000).allowed).toBe(true);
  });

  it("identifies malicious scanner user-agents without blocking normal browsers", () => {
    expect(isBlockedBotUserAgent("sqlmap/1.7")).toBe(true);
    expect(isBlockedBotUserAgent("Nuclei - Open-source project")).toBe(true);
    expect(
      isBlockedBotUserAgent(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15"
      )
    ).toBe(false);
  });

  it("blocks cross-origin mutation requests (CSRF defense)", () => {
    expect(
      isAllowedMutationOrigin("https://cifronio.vercel.app", "cifronio.vercel.app")
    ).toBe(true);
    expect(
      isAllowedMutationOrigin("https://evil-attacker.com", "cifronio.vercel.app")
    ).toBe(false);
  });
});

describe("HMAC Signed Admin Session Auth", () => {
  const originalSecret = process.env.CIFRONIO_ADMIN_SECRET;

  beforeEach(() => {
    process.env.CIFRONIO_ADMIN_SECRET = "SuperSecretCifronio2026!";
  });

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.CIFRONIO_ADMIN_SECRET;
    } else {
      process.env.CIFRONIO_ADMIN_SECRET = originalSecret;
    }
  });

  it("verifies passwords in constant time and rejects tampered or expired tokens", () => {
    expect(verifyAdminPassword("SuperSecretCifronio2026!")).toBe(true);
    expect(verifyAdminPassword("wrong-password")).toBe(false);

    const now = 1_700_000_000_000;
    const token = createSessionToken(now);
    expect(verifySessionToken(token, now + 5000)).toBe(true);

    // Tampered payload
    const [exp, sig] = token.split(".");
    expect(verifySessionToken(`${Number(exp) + 9999}.${sig}`, now + 5000)).toBe(
      false
    );

    // Expired token (8 days later)
    expect(
      verifySessionToken(token, now + 8 * 24 * 60 * 60 * 1000)
    ).toBe(false);
  });
});

describe("Security Headers & CSP", () => {
  it("allows Supabase HTTPS and Realtime WebSocket origins in CSP connect-src", async () => {
    const headerRules = await nextConfig.headers?.();
    const globalRule = headerRules?.find((r) => r.source === "/(.*)");
    const csp = globalRule?.headers.find(
      (h) => h.key.toLowerCase() === "content-security-policy"
    )?.value;

    expect(csp).toBeDefined();
    const connectSrc = csp!
      .split(";")
      .map((d) => d.trim())
      .find((d) => d.startsWith("connect-src "));

    expect(connectSrc).toContain("https://*.supabase.co");
    expect(connectSrc).toContain("wss://*.supabase.co");
  });
});
