// Optional Google PageSpeed Insights (Lighthouse) integration.
//
// Anonymous PageSpeed quota is shared and usually exhausted, so this only
// runs when the site owner sets a free PAGESPEED_API_KEY (their own Google
// Cloud key). When present, checks include real Lighthouse category scores
// and lab metrics next to the built-in checker's measurements.

export interface PageSpeedResult {
  strategy: "mobile";
  scores: {
    performance: number | null;
    seo: number | null;
    accessibility: number | null;
    bestPractices: number | null;
  };
  metrics: { label: string; value: string }[];
  opportunities: { title: string; displayValue: string }[];
}

interface LighthouseAudit {
  title?: string;
  displayValue?: string;
  score?: number | null;
  details?: { type?: string; overallSavingsMs?: number };
}

export async function fetchPageSpeed(url: string): Promise<PageSpeedResult | null> {
  const key = process.env.PAGESPEED_API_KEY;
  if (!key) return null;
  const params = new URLSearchParams({
    url,
    strategy: "mobile",
    key,
  });
  for (const category of ["performance", "seo", "accessibility", "best-practices"]) {
    params.append("category", category);
  }
  const res = await fetch(
    `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${params.toString()}`,
    { signal: AbortSignal.timeout(55_000) },
  );
  if (!res.ok) {
    throw new Error(`PageSpeed API answered HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    lighthouseResult?: {
      categories?: Record<string, { score?: number | null }>;
      audits?: Record<string, LighthouseAudit>;
    };
  };
  const lighthouse = data.lighthouseResult;
  if (!lighthouse) throw new Error("PageSpeed API returned no Lighthouse result");
  const score = (name: string) => {
    const value = lighthouse.categories?.[name]?.score;
    return typeof value === "number" ? Math.round(value * 100) : null;
  };
  const audits = lighthouse.audits ?? {};
  const metricDefs: [string, string][] = [
    ["largest-contentful-paint", "Largest Contentful Paint"],
    ["cumulative-layout-shift", "Cumulative Layout Shift"],
    ["total-blocking-time", "Total Blocking Time"],
    ["first-contentful-paint", "First Contentful Paint"],
    ["speed-index", "Speed Index"],
    ["interactive", "Time to Interactive"],
  ];
  const metrics = metricDefs
    .filter(([id]) => audits[id]?.displayValue)
    .map(([id, label]) => ({ label, value: audits[id]?.displayValue ?? "" }));
  const opportunities = Object.values(audits)
    .filter(
      (audit) =>
        audit.details?.type === "opportunity" &&
        (audit.details.overallSavingsMs ?? 0) > 0 &&
        audit.title,
    )
    .sort((a, b) => (b.details?.overallSavingsMs ?? 0) - (a.details?.overallSavingsMs ?? 0))
    .slice(0, 6)
    .map((audit) => ({ title: audit.title ?? "", displayValue: audit.displayValue ?? "" }));
  return {
    strategy: "mobile",
    scores: {
      performance: score("performance"),
      seo: score("seo"),
      accessibility: score("accessibility"),
      bestPractices: score("best-practices"),
    },
    metrics,
    opportunities,
  };
}
