import { NextResponse } from "next/server";
import {
  clientKey, createSessionCookie, normalizeEmail, otpConfigured,
  publicUserWithPlan, rateLimited, sameOrigin, verifyLoginCode,
} from "@/lib/auth";
import { emailHash } from "@/lib/payment-core";
import { planForRequest, readJson } from "@/lib/payment-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const generic = () => NextResponse.json(
  { error: "That code is not correct or has expired. Check the latest email and try again, or request a new code." },
  { status: 400 },
);

export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "Cross-site request rejected." }, { status: 403 });
  }
  if (!otpConfigured()) {
    return NextResponse.json({ error: "Email login is coming soon." }, { status: 503 });
  }
  const body = await readJson(request);
  const email = normalizeEmail(body?.email);
  if (
    rateLimited(clientKey(request, "otp-verify"), 30, 60 * 60 * 1000) ||
    rateLimited(`otp-verify-email:${emailHash(email).slice(0, 16)}`, 15, 60 * 60 * 1000)
  ) {
    return NextResponse.json(
      { error: "Too many attempts. Please wait and try again." },
      { status: 429 },
    );
  }
  try {
    const result = await verifyLoginCode(email, body?.code);
    if (!result.ok) return generic();
    const plan = await planForRequest(request, result.user);
    const response = NextResponse.json({
      ok: true,
      user: publicUserWithPlan(result.user, plan.paid, plan.expiresAt),
    });
    response.headers.set("set-cookie", await createSessionCookie(result.user.id));
    return response;
  } catch (error) {
    console.error("OTP verify failed", error instanceof Error ? error.message : "unknown");
    return NextResponse.json(
      { error: "Login is unavailable right now. Please try again later." },
      { status: 502 },
    );
  }
}
