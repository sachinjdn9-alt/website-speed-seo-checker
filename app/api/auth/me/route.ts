import { NextResponse } from "next/server";
import { currentUser, publicUser } from "@/lib/auth";
import { freeChecksRemaining } from "@/lib/quota";
import { recaptchaConfigured } from "@/lib/recaptcha";
import { accountsConfigured } from "@/lib/store";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const configured = accountsConfigured();
  if (!configured) {
    return NextResponse.json({
      user: null,
      accountsConfigured: false,
      recaptchaConfigured: recaptchaConfigured(),
      freeChecksRemaining: await freeChecksRemaining(request).catch(() => null),
    });
  }
  try {
    const user = await currentUser(request);
    return NextResponse.json({
      user: user ? publicUser(user) : null,
      accountsConfigured: true,
      recaptchaConfigured: recaptchaConfigured(),
      freeChecksRemaining: user ? null : await freeChecksRemaining(request).catch(() => null),
    });
  } catch (error) {
    console.error("Session check failed", error);
    return NextResponse.json({ user: null, accountsConfigured: configured });
  }
}
