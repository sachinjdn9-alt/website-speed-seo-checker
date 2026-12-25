import { NextResponse } from "next/server";
import { clientKey, currentUser, rateLimited, sameOrigin } from "@/lib/auth";
import { runCheck, type CheckResult, type Issue } from "@/lib/engine";
import { FREE_ANONYMOUS_CHECKS, claimAnonymousCheck, freeCookieHeader } from "@/lib/quota";
import { verifyRecaptcha } from "@/lib/recaptcha";
import { getStore } from "@/lib/store";

// Own Shiviteq engine only — no third-party scoring API, no API key.
// A full check (page fetch + resource sizing) can take a while on slow sites.
export const maxDuration = 60;
export const runtime = "nodejs";

/**
 * Free (anonymous) response: full speed detail (metrics, evidence, fixes,
 * waterfall/resources/images) plus the SEO score only. Detailed SEO
 * (SEO issues, checklist, keyword/content/link analysis, headings and
 * snippet data) is returned only to a logged-in genuine account. This is
 * enforced here on the server, not just hidden in the UI.
 *
 * Anonymous visitors get FREE_ANONYMOUS_CHECKS (2) checks, protected by
 * reCAPTCHA when its env keys are set. After that a free account is
 * required; logged-in users check without a quota.
 */
function redactSeoDetail(result: CheckResult): CheckResult {
  const speedOnly = (issues: Issue[]) => issues.filter((issue) => issue.category === "speed");
  const redactMetrics = <T extends CheckResult["metrics"]>(metrics: T): T => ({
    ...metrics,
    wordCount: 0,
    internalLinks: 0,
    externalLinks: 0,
    pageTitle: null,
    metaDescription: null,
    robotsTxtFound: false,
    sitemapFound: false,
  });
  return {
    ...result,
    metrics: redactMetrics(result.metrics),
    issues: speedOnly(result.issues),
    seoIssueCount: result.issues.filter((issue) => issue.category === "seo").length,
    seoChecks: [],
    seoDetail: { headings: [], ogImage: null },
    advancedSeo: null,
    profiles: {
      mobile: {
        ...result.profiles.mobile,
        metrics: redactMetrics(result.profiles.mobile.metrics),
        issues: speedOnly(result.profiles.mobile.issues),
      },
      desktop: {
        ...result.profiles.desktop,
        metrics: redactMetrics(result.profiles.desktop.metrics),
        issues: speedOnly(result.profiles.desktop.issues),
      },
    },
  };
}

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

  // Anonymous path: reCAPTCHA first, then claim one of the free slots
  // before running the check so parallel requests cannot bypass the cap.
  let claim: Awaited<ReturnType<typeof claimAnonymousCheck>> | null = null;
  if (!user) {
    const captcha = await verifyRecaptcha(request, recaptchaToken);
    if (!captcha.ok) {
      return NextResponse.json({ error: captcha.error }, { status: captcha.status });
    }
    claim = await claimAnonymousCheck(request);
    if (!claim.allowed) {
      return NextResponse.json(
        {
          error: `You have used your ${FREE_ANONYMOUS_CHECKS} free checks. Create a free account to keep checking, with detailed SEO, history and PDF export.`,
          signupRequired: true,
          freeChecksRemaining: 0,
        },
        { status: 401 },
      );
    }
  }

  try {
    const result = await runCheck(url);
    if (!user) {
      const response = NextResponse.json({
        result: redactSeoDetail(result),
        engine: "shiviteq-own-v2",
        detailLocked: true,
        reportId: null,
        freeChecksRemaining: claim?.remaining ?? 0,
      });
      if (claim) response.headers.set("set-cookie", freeCookieHeader(claim.used));
      return response;
    }
    let reportId: string | null = null;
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
      // The check itself succeeded; surface the save failure without
      // discarding the result the user waited for.
      console.error("Saving report failed", error);
    }
    return NextResponse.json({
      result,
      engine: "shiviteq-own-v2",
      detailLocked: false,
      reportId,
      freeChecksRemaining: null,
    });
  } catch (error) {
    // A failed check (bad URL, site down) must not burn a free slot.
    if (claim) await claim.release();
    const message = error instanceof Error ? error.message : "The check failed. Please try again.";
    return NextResponse.json({ error: message }, { status: 422 });
  }
}
