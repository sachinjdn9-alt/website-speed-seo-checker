import type { CheckResult, Issue } from "./engine";
import { ACCESS } from "./plans.ts";

export type AccessTier = "anonymous" | "free" | "pro";

export { ACCESS };

export function todayKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Server-side redaction by tier. The browser never receives gated
 * detail, so hiding in the UI is not the enforcement.
 * - anonymous: full speed detail + SEO score/count only.
 * - free account: detailed SEO issues/checklist/headings, but the
 *   advanced SEO/keyword analysis is Pro-only.
 * - pro: everything.
 */
export function redactForTier(result: CheckResult, tier: AccessTier): CheckResult {
  if (tier === "pro") return result;
  if (tier === "free") return { ...result, advancedSeo: null };
  const speedOnly = (issues: Issue[]) => issues.filter((i) => i.category === "speed");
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
    seoIssueCount: result.issues.filter((i) => i.category === "seo").length,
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
