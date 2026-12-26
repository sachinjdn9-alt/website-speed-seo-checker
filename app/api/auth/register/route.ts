import { NextResponse } from "next/server";
import { resolveMx } from "node:dns/promises";
import {
  clientKey,
  createSessionCookie,
  hashPassword,
  emailDomain,
  genuineEmailProblem,
  normalizeEmail,
  passwordProblem,
  publicUserWithPlan,
  rateLimited,
  sameOrigin,
} from "@/lib/auth";
import { verifyRecaptcha } from "@/lib/recaptcha";
import { EmailTakenError, StoreNotConfiguredError, getStore } from "@/lib/store";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "Cross-site request rejected." }, { status: 403 });
  }
  if (rateLimited(clientKey(request, "register"), 10, 60 * 60 * 1000)) {
    return NextResponse.json(
      { error: "Too many sign-up attempts. Please wait a while and try again." },
      { status: 429 },
    );
  }
  let body: { email?: unknown; password?: unknown; name?: unknown; recaptchaToken?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const captcha = await verifyRecaptcha(request, body.recaptchaToken);
  if (!captcha.ok) {
    return NextResponse.json({ error: captcha.error }, { status: captcha.status });
  }
  const email = normalizeEmail(body.email);
  const emailProblem = genuineEmailProblem(email);
  if (emailProblem) {
    return NextResponse.json({ error: emailProblem }, { status: 400 });
  }
  // Genuine-account check: the domain must be able to receive mail.
  // Definitive no-MX answers are rejected. Transient DNS failures do not
  // lock out genuine users; syntax + disposable-domain + reCAPTCHA and
  // rate limits still apply.
  try {
    const mx = await Promise.race([
      resolveMx(emailDomain(email)),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(Object.assign(new Error("MX lookup timed out"), { code: "ETIMEOUT" })), 3000),
      ),
    ]);
    if (!mx.length || mx.every((record) => !record.exchange || record.exchange === ".")) {
      return NextResponse.json(
        { error: "That email domain cannot receive mail. Please use a genuine personal or business email." },
        { status: 400 },
      );
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === "ENOTFOUND" || code === "ENODATA") {
      return NextResponse.json(
        { error: "That email domain cannot receive mail. Please use a genuine personal or business email." },
        { status: 400 },
      );
    }
  }
  const problem = passwordProblem(body.password);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  const name =
    typeof body.name === "string" && body.name.trim()
      ? body.name.trim().slice(0, 80)
      : null;

  try {
    const user = await getStore().createUser({
      email,
      name,
      passwordHash: await hashPassword(body.password as string),
    });
    const response = NextResponse.json({ user: publicUserWithPlan(user, false, null) }, { status: 201 });
    response.headers.set("set-cookie", await createSessionCookie(user.id));
    return response;
  } catch (error) {
    if (error instanceof EmailTakenError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    if (error instanceof StoreNotConfiguredError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    console.error("Register failed", error);
    return NextResponse.json(
      { error: "Could not create the account. Please try again." },
      { status: 500 },
    );
  }
}
