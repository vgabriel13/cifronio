import { NextResponse, type NextRequest } from "next/server";
import {
  checkRateLimit,
  isAllowedMutationOrigin,
  isBlockedBotUserAgent,
} from "@/lib/security/rateLimit";

function getClientIp(request: NextRequest): string {
  const xff = request.headers.get("x-forwarded-for");
  if (xff) {
    return xff.split(",")[0].trim();
  }
  return request.headers.get("x-real-ip") ?? "unknown";
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const method = request.method.toUpperCase();
  const ua = request.headers.get("user-agent");

  // 1. Block known automated vulnerability scanners & malicious scraping bots
  if (isBlockedBotUserAgent(ua)) {
    return new NextResponse("Forbidden", { status: 403 });
  }

  // 2. API protection: CSRF Origin check + tiered sliding-window rate limits
  if (pathname.startsWith("/api/")) {
    const isMutating =
      method === "POST" || method === "PATCH" || method === "PUT" || method === "DELETE";

    if (
      isMutating &&
      !isAllowedMutationOrigin(
        request.headers.get("origin"),
        request.headers.get("host")
      )
    ) {
      return NextResponse.json(
        { error: "Origem da requisição não permitida." },
        { status: 403 }
      );
    }

    const ip = getClientIp(request);
    let bucketKey = `api-read:${ip}`;
    let limit = 120;
    let windowMs = 60_000;

    if (pathname === "/api/auth/session" && method === "POST") {
      // Strict brute-force protection on login
      bucketKey = `auth:${ip}`;
      limit = 5;
      windowMs = 15 * 60_000;
    } else if (pathname === "/api/extract") {
      bucketKey = `extract:${ip}`;
      limit = 15;
      windowMs = 60_000;
    } else if (isMutating) {
      bucketKey = `api-write:${ip}`;
      limit = 30;
      windowMs = 60_000;
    }

    const rl = checkRateLimit(bucketKey, limit, windowMs);
    if (!rl.allowed) {
      return NextResponse.json(
        {
          error:
            "Muitas requisições em pouco tempo. Aguarde alguns segundos e tente novamente.",
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(rl.retryAfterSeconds),
          },
        }
      );
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/api/:path*", "/cifra/:path*", "/importar", "/repertorios/:path*", "/"],
};
