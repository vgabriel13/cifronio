import crypto from "crypto";
import { NextResponse } from "next/server";

export const SESSION_COOKIE_NAME = "cifronio_admin_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

function getAdminSecret(): string {
  return (process.env.CIFRONIO_ADMIN_SECRET ?? "").trim();
}

/**
 * Returns true when CIFRONIO_ADMIN_SECRET is configured, meaning all write
 * endpoints (POST/PATCH/DELETE) require a valid signed admin session.
 */
export function isWriteAuthEnforced(): boolean {
  return getAdminSecret().length >= 8;
}

function getSigningKey(): Buffer {
  const secret = getAdminSecret();
  return crypto
    .createHash("sha256")
    .update(`cifronio-session-v1:${secret}`)
    .digest();
}

/**
 * Constant-time comparison against CIFRONIO_ADMIN_SECRET to prevent timing attacks.
 */
export function verifyAdminPassword(candidate: string): boolean {
  const secret = getAdminSecret();
  if (!secret || !candidate) return false;

  const a = crypto.createHash("sha256").update(candidate).digest();
  const b = crypto.createHash("sha256").update(secret).digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * Issues an HMAC-SHA256 signed stateless session token: `<expUnix>.<hmacHex>`.
 */
export function createSessionToken(nowMs = Date.now()): string {
  const exp = Math.floor(nowMs / 1000) + SESSION_TTL_SECONDS;
  const payload = String(exp);
  const sig = crypto
    .createHmac("sha256", getSigningKey())
    .update(payload)
    .digest("hex");
  return `${payload}.${sig}`;
}

export function verifySessionToken(
  token: string | undefined | null,
  nowMs = Date.now()
): boolean {
  if (!token || !isWriteAuthEnforced()) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;

  const [payload, providedSig] = parts;
  if (!/^\d+$/.test(payload) || !/^[a-f0-9]{64}$/i.test(providedSig)) {
    return false;
  }

  const exp = Number(payload);
  if (!Number.isFinite(exp) || exp < Math.floor(nowMs / 1000)) {
    return false;
  }

  const expectedSig = crypto
    .createHmac("sha256", getSigningKey())
    .update(payload)
    .digest("hex");

  const a = Buffer.from(providedSig, "hex");
  const b = Buffer.from(expectedSig, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function parseCookieHeader(cookieHeader: string | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!cookieHeader) return map;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) map.set(k, decodeURIComponent(v));
  }
  return map;
}

export function isRequestAuthenticated(request: Request): boolean {
  if (!isWriteAuthEnforced()) return true;

  // 1. Check signed HttpOnly cookie
  const cookies = parseCookieHeader(request.headers.get("cookie"));
  const cookieToken = cookies.get(SESSION_COOKIE_NAME);
  if (verifySessionToken(cookieToken)) return true;

  // 2. Also allow Bearer token for trusted CLI scripts
  const authHeader = request.headers.get("authorization") ?? "";
  if (authHeader.startsWith("Bearer ")) {
    const bearer = authHeader.slice(7).trim();
    if (verifyAdminPassword(bearer)) return true;
  }

  return false;
}

export function requireWriteAuth(request: Request): NextResponse | null {
  if (isRequestAuthenticated(request)) return null;

  return NextResponse.json(
    {
      error:
        "Acesso restrito: desbloqueie o Modo Edição (cadeado no topo) para salvar, editar ou excluir dados.",
      code: "AUTH_REQUIRED",
    },
    { status: 401 }
  );
}

export function buildSessionCookieOptions(maxAgeSeconds = SESSION_TTL_SECONDS) {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: maxAgeSeconds,
  };
}
