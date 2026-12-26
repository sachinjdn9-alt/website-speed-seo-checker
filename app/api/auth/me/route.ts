import { NextResponse } from "next/server";
import { currentUser, otpConfigured, publicUserWithPlan } from "@/lib/auth";
import { ACCESS, todayKey } from "@/lib/access";
import { paymentConfig, planForRequest } from "@/lib/payment-server";
import { freeChecksRemaining } from "@/lib/quota";
import { recaptchaConfigured } from "@/lib/recaptcha";
import { accountsConfigured, getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const configured = accountsConfigured();
  const base = {
    accountsConfigured: configured,
    otpConfigured: otpConfigured(),
    paymentConfigured: paymentConfig().configured,
    recaptchaConfigured: recaptchaConfigured(),
  };
  if (!configured) {
    const plan = await planForRequest(request, null).catch(() => null);
    return NextResponse.json({
      ...base,
      user: null,
      plan: plan?.paid ? "pro" : "free",
      planExpiresAt: plan?.expiresAt ?? null,
      freeChecksRemaining: await freeChecksRemaining(request).catch(() => null),
      checksRemainingToday: null,
    }, { headers: { "Cache-Control": "no-store" } });
  }
  try {
    const user = await currentUser(request);
    const plan = await planForRequest(request, user);
    let checksRemainingToday: number | null = null;
    if (user && !plan.paid) {
      const used = await getStore().userCheckCount(user.id, todayKey()).catch(() => 0);
      checksRemainingToday = Math.max(0, ACCESS.freeChecksPerDay - used);
    }
    return NextResponse.json({
      ...base,
      user: user ? publicUserWithPlan(user, plan.paid, plan.expiresAt) : null,
      plan: plan.paid ? "pro" : "free",
      planExpiresAt: plan.expiresAt,
      freeChecksRemaining: user ? null : await freeChecksRemaining(request).catch(() => null),
      checksRemainingToday,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Session check failed", error);
    return NextResponse.json(
      { ...base, user: null, plan: "free", planExpiresAt: null },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
}
