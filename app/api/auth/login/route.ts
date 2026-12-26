import { NextResponse } from "next/server";
import {
  clientKey,
  createSessionCookie,
  isValidEmail,
  normalizeEmail,
  publicUserWithPlan,
  rateLimited,
  sameOrigin,
  verifyPassword,
} from "@/lib/auth";
import { planForRequest } from "@/lib/payment-server";
import { StoreNotConfiguredError, getStore } from "@/lib/store";

export const runtime = "nodejs";

// Valid-format scrypt hash of a throwaway password, used only to keep
// login timing constant when the email has no account.
const DUMMY_HASH =
  "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "Cross-site request rejected." }, { status: 403 });
  }
  let body: { email?: unknown; password?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const email = normalizeEmail(body.email);
  const password = typeof body.password === "string" ? body.password : "";
  if (
    rateLimited(clientKey(request, "login"), 20, 15 * 60 * 1000) ||
    rateLimited(`login-email:${email}`, 10, 15 * 60 * 1000)
  ) {
    return NextResponse.json(
      { error: "Too many login attempts. Please wait 15 minutes and try again." },
      { status: 429 },
    );
  }
  if (!isValidEmail(email) || !password) {
    return NextResponse.json(
      { error: "Enter your email and password." },
      { status: 400 },
    );
  }
  try {
    const user = await getStore().findUserByEmail(email);
    // Same message and same scrypt work either way, so neither the
    // response nor its timing reveals which emails have accounts.
    const passwordOk = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !passwordOk) {
      return NextResponse.json(
        { error: "Email or password is incorrect." },
        { status: 401 },
      );
    }
    const plan = await planForRequest(request, user);
    const response = NextResponse.json({
      user: publicUserWithPlan(user, plan.paid, plan.expiresAt),
    });
    response.headers.set("set-cookie", await createSessionCookie(user.id));
    return response;
  } catch (error) {
    if (error instanceof StoreNotConfiguredError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    console.error("Login failed", error);
    return NextResponse.json(
      { error: "Could not log in. Please try again." },
      { status: 500 },
    );
  }
}
