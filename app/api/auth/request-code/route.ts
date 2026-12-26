import { NextResponse } from "next/server";
import {
  clientKey, genuineEmailProblem, normalizeEmail, otpConfigured,
  rateLimited, requestLoginCode, sameOrigin,
} from "@/lib/auth";
import { emailHash } from "@/lib/payment-core";
import { readJson } from "@/lib/payment-server";
import { verifyRecaptcha } from "@/lib/recaptcha";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "Cross-site request rejected." }, { status: 403 });
  }
  if (!otpConfigured()) {
    return NextResponse.json(
      { error: "Email login is coming soon. You can still use password login if you already have an account." },
      { status: 503 },
    );
  }
  const body = await readJson(request);
  const email = normalizeEmail(body?.email);
  if (
    rateLimited(clientKey(request, "otp-code"), 10, 60 * 60 * 1000) ||
    rateLimited(`otp-code-email:${emailHash(email).slice(0, 16)}`, 5, 60 * 60 * 1000)
  ) {
    return NextResponse.json(
      { error: "Too many login codes requested. Please wait and try again." },
      { status: 429 },
    );
  }
  const captcha = await verifyRecaptcha(request, body?.recaptchaToken);
  if (!captcha.ok) {
    return NextResponse.json({ error: captcha.error }, { status: captcha.status });
  }
  const problem = genuineEmailProblem(email);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  try {
    const result = await requestLoginCode(email);
    if (!result.ok && result.reason === "invalid") {
      return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
    }
    if (!result.ok && result.reason === "rate") {
      return NextResponse.json(
        { error: "Too many login codes requested. Please wait a minute and try again." },
        { status: 429 },
      );
    }
    if (!result.ok) {
      return NextResponse.json(
        { error: "We could not send the login code. Please try again in a few minutes." },
        { status: 502 },
      );
    }
    return NextResponse.json({
      ok: true,
      message: "If that email is valid, a 6 digit login code is on its way. It expires in 10 minutes.",
    });
  } catch (error) {
    console.error("OTP request failed", error instanceof Error ? error.message : "unknown");
    return NextResponse.json(
      { error: "Login is unavailable right now. Please try again later." },
      { status: 502 },
    );
  }
}
