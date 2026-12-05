import { NextResponse } from "next/server";
import {
  buildSessionCookieOptions,
  createSessionToken,
  isRequestAuthenticated,
  isWriteAuthEnforced,
  verifyAdminPassword,
} from "@/lib/security/auth";

export async function GET(request: Request) {
  return NextResponse.json({
    enforced: isWriteAuthEnforced(),
    authenticated: isRequestAuthenticated(request),
  });
}

export async function POST(request: Request) {
  if (!isWriteAuthEnforced()) {
    return NextResponse.json({
      ok: true,
      enforced: false,
      authenticated: true,
    });
  }

  try {
    const body = (await request.json()) as { password?: string };
    const password = typeof body.password === "string" ? body.password : "";

    if (!verifyAdminPassword(password)) {
      return NextResponse.json(
        { error: "Senha de administrador incorreta." },
        { status: 401 }
      );
    }

    const token = createSessionToken();
    const res = NextResponse.json({
      ok: true,
      enforced: true,
      authenticated: true,
    });
    res.cookies.set({
      ...buildSessionCookieOptions(),
      value: token,
    });
    return res;
  } catch {
    return NextResponse.json(
      { error: "Requisição inválida." },
      { status: 400 }
    );
  }
}

export async function DELETE() {
  const res = NextResponse.json({
    ok: true,
    enforced: isWriteAuthEnforced(),
    authenticated: !isWriteAuthEnforced(),
  });
  res.cookies.set({
    ...buildSessionCookieOptions(0),
    value: "",
  });
  return res;
}
