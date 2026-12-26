import { NextResponse } from "next/server";
import { ACCESS, redactForTier, todayKey, type AccessTier } from "@/lib/access";
import { clientKey, currentUser, rateLimited, sameOrigin } from "@/lib/auth";
import { runCheck } from "@/lib/engine";
import { planForRequest } from "@/lib/payment-server";
import { FREE_ANONYMOUS_CHECKS, claimAnonymousCheck, freeCookieHeader } from "@/lib/quota";
import { verifyRecaptcha } from "@/lib/recaptcha";
import { getStore } from "@/lib/store";

// Own Shiviteq engine only — no third-party scoring API, no API key.
export const maxDuration = 60;
export const runtime = "nodejs";

/**
 * Access model, enforced here on the server:
 * - Anonymous: 2 free checks, full speed detail + SEO score only.
 * - Free account: detailed SEO, 10 checks/day, latest 10 history.
 * - Pro (₹99/month, 30 days): unlimited checks, full advanced
 *   SEO/keyword analysis, history 50, PDF export.
 * A paid guest cookie also unlocks Pro checks; history/PDF need login.
 */
export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "Cross-site request rejected." }, { status: 403 });
  }
  if (rateLimited(clientKey(request, "check"), 60, 60 * 60 * 1000)) {
    return NextResponse.json(
      { error: "Too many checks from this connection. Please wait a while and try again." },
      { status: 429 },
    );
  }
  let url = "";
  let recaptchaToken: unknown;
  try {
    const body = (await request.json()) as { url?: unknown; recaptchaToken?: unknown };
    url = typeof body.url === "string" ? body.url : "";
    recaptchaToken = body.recaptchaToken;
  } catch {
    return NextResponse.json({ error: "Send JSON like { \"url\": \"example.com\" }" }, { status: 400 });
  }
  if (!url.trim()) return NextResponse.json({ error: "Enter a website URL first." }, { status: 400 });
  if (url.length > 2048) {
    return NextResponse.json({ error: "That URL is too long." }, { status: 400 });
  }

  const user = await currentUser(request).catch(() => null);
  const plan = await planForRequest(request, user);
  const tier: AccessTier = plan.paid ? "pro" : user ? "free" : "anonymous";

  // Claim quota before running so parallel requests cannot bypass it.
  let anonClaim: Awaited<ReturnType<typeof claimAnonymousCheck>> | null = null;
  let freeClaimedDay: string | null = null;
  if (tier === "anonymous") {
    const captcha = await verifyRecaptcha(request, recaptchaToken);
    if (!captcha.ok) {
      return NextResponse.json({ error: captcha.error }, { status: captcha.status });
    }
    anonClaim = await claimAnonymousCheck(request);
    if (!anonClaim.allowed) {
      return NextResponse.json(
        {
          error: `You have used your ${FREE_ANONYMOUS_CHECKS} free checks. Create a free account to keep checking with detailed SEO, or go Pro for unlimited checks.`,
          signupRequired: true,
          freeChecksRemaining: 0,
        },
        { status: 401 },
      );
    }
  } else if (tier === "free" && user) {
    const day = todayKey();
    let claimed: number | null = null;
    try {
      claimed = await getStore().claimUserCheck(user.id, day, ACCESS.freeChecksPerDay);
    } catch (error) {
      console.error("Free quota claim failed", error);
    }
    if (claimed === null) {
      return NextResponse.json(
        {
          error: `Free accounts get ${ACCESS.freeChecksPerDay} checks a day. Go Pro (₹99/month) for unlimited checks, advanced SEO and PDF export, or come back tomorrow.`,
          proRequired: true,
          checksRemainingToday: 0,
        },
        { status: 402 },
      );
    }
    freeClaimedDay = day;
  }

  try {
    const result = await runCheck(url);
    let reportId: string | null = null;
    if (user) {
      try {
        const saved = await getStore().saveReport({
          userId: user.id,
          url: result.inputUrl,
          finalUrl: result.finalUrl,
          speedScore: result.speedScore,
          seoScore: result.seoScore,
          result,
        });
        reportId = saved.id;
      } catch (error) {
        console.error("Saving report failed", error);
      }
    }
    let checksRemainingToday: number | null = null;
    if (tier === "free" && user) {
      const used = await getStore()
        .userCheckCount(user.id, todayKey()).catch(() => ACCESS.freeChecksPerDay);
      checksRemainingToday = Math.max(0, ACCESS.freeChecksPerDay - used);
    }
    const response = NextResponse.json({
      result: redactForTier(result, tier),
      engine: "shiviteq-own-v2",
      tier,
      detailLocked: tier === "anonymous",
      advancedLocked: tier !== "pro",
      reportId,
      freeChecksRemaining: tier === "anonymous" ? anonClaim?.remaining ?? 0 : null,
      checksRemainingToday,
    });
    if (anonClaim) response.headers.set("set-cookie", freeCookieHeader(anonClaim.used));
    return response;
  } catch (error) {
    // A failed check must not burn a quota slot.
    if (anonClaim) await anonClaim.release();
    if (freeClaimedDay && user) {
      await getStore().releaseUserCheck(user.id, freeClaimedDay).catch(() => undefined);
    }
    const message = error instanceof Error ? error.message : "The check failed. Please try again.";
    return NextResponse.json({ error: message }, { status: 422 });
  }
}
