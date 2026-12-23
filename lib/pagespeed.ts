// Google PageSpeed Insights (Lighthouse) integration — the primary score
// source when the site owner sets a free PAGESPEED_API_KEY (their own Google
// Cloud key; anonymous quota is shared and usually exhausted). Runs both
// mobile and desktop strategies and extracts category scores, lab metrics,
// and opportunities/diagnostics with exact estimated savings (ms / KB) plus
// fix guidance. Without a key, or if Google errors, the API route falls back
// to the clearly labeled Shiviteq estimate from lib/engine.ts.

export interface PageSpeedAudit {
  id: string;
  title: string;
  displayValue: string;
  description: string;
  savingsMs: number | null;
  savingsBytes: number | null;
  fix: string[];
}

export interface PageSpeedStrategyResult {
  strategy: "mobile" | "desktop";
  scores: {
    performance: number | null;
    seo: number | null;
    accessibility: number | null;
    bestPractices: number | null;
  };
  metrics: { label: string; value: string }[];
  opportunities: PageSpeedAudit[];
  diagnostics: PageSpeedAudit[];
  /** Final rendered screenshot (data URI) from Lighthouse, when available. */
  screenshot: string | null;
  /** The actual LCP element Lighthouse identified, when available. */
  lcpElement: { url: string | null; snippet: string | null } | null;
}

export interface PageSpeedResult {
  mobile: PageSpeedStrategyResult | null;
  desktop: PageSpeedStrategyResult | null;
}

interface LighthouseAudit {
  id?: string;
  title?: string;
  description?: string;
  displayValue?: string;
  score?: number | null;
  scoreDisplayMode?: string;
  details?: {
    type?: string;
    overallSavingsMs?: number;
    overallSavingsBytes?: number;
    data?: string;
    items?: {
      node?: { snippet?: string; nodeLabel?: string };
      url?: string;
    }[];
  };
}

// Fix guidance for the Lighthouse audits that matter most. Anything not
// listed falls back to Google's own audit description.
const FIXES: Record<string, string[]> = {
  "render-blocking-resources": [
    "Inline critical CSS for above-the-fold content and load the rest asynchronously.",
    "Add defer/async to scripts not needed for first paint.",
    "Remove unused CSS/JS so each page loads only what it uses.",
  ],
  "unused-javascript": [
    "Remove unused apps/plugins/widgets — each ships its own JavaScript.",
    "Code-split so page-specific code only loads on that page type.",
    "Load chat/review/social widgets on interaction instead of page load.",
  ],
  "unused-css-rules": [
    "Remove unused theme/page-builder CSS, or split it per template.",
    "Use a CSS purging step (PurgeCSS/Tailwind) in your build.",
  ],
  "modern-image-formats": [
    "Convert PNG/JPG photos to WebP or AVIF (25-50% smaller at same quality).",
    "Serve modern formats automatically via your image CDN parameters.",
  ],
  "uses-optimized-images": [
    "Compress images to quality ~75-82 and resize to displayed dimensions.",
    "Re-export oversized hero/product images at the size they actually render.",
  ],
  "uses-responsive-images": [
    "Add srcset/sizes so phones download small versions, not desktop files.",
    "Use your platform's image resizing URLs (Shopify image_url, Next/Image, Cloudflare Images).",
  ],
  "offscreen-images": [
    "Add loading=\"lazy\" to below-the-fold images.",
    "Keep the hero image eager with fetchpriority=\"high\".",
  ],
  "unminified-css": ["Minify CSS in your build/theme settings and serve it compressed."],
  "unminified-javascript": ["Minify JavaScript in your build/theme settings and serve it compressed."],
  "uses-text-compression": [
    "Enable Brotli (preferred) or gzip for HTML, CSS, JS and JSON on the server/CDN.",
  ],
  "server-response-time": [
    "Enable full-page/CDN caching so HTML is served ready-made.",
    "Reduce server work: remove heavy apps/plugins, upgrade hosting if CPU-bound.",
    "Serve from a CDN region near your visitors.",
  ],
  redirects: [
    "Link directly to final URLs and collapse http/www redirects into one hop.",
  ],
  "uses-long-cache-ttl": [
    "Serve static assets with long Cache-Control lifetimes and hashed filenames.",
  ],
  "total-byte-weight": [
    "Start with the heaviest resources in the report; fixing the top 3 removes most weight.",
    "Compress/resize images, remove unused JS, subset fonts.",
  ],
  "dom-size": [
    "Trim mega-menus, hidden sections and page-builder markup.",
    "Paginate long grids instead of rendering everything at once.",
  ],
  "mainthread-work-breakdown": [
    "Reduce JavaScript execution: remove unused scripts, split code, defer widgets.",
    "Break up long tasks and avoid heavy layout thrashing in theme code.",
  ],
  "bootup-time": [
    "Cut JavaScript size and third-party scripts; defer everything non-critical.",
  ],
  "third-party-summary": [
    "Remove or delay trackers/chat/review embeds that do not drive revenue.",
    "Load third parties on interaction or via a tag manager with delay triggers.",
  ],
  "font-display": [
    "Add font-display: swap so text renders immediately in a fallback font.",
    "Preload the main font file and subset weights you actually use.",
  ],
  "efficient-animated-content": [
    "Replace animated GIFs with muted looping MP4/WebM video.",
  ],
  "duplicated-javascript": [
    "Deduplicate libraries loaded by multiple apps/themes (e.g. two jQuery copies).",
  ],
  "legacy-javascript": [
    "Serve modern JavaScript to modern browsers (module/nomodule or updated build targets).",
  ],
  "prioritize-lcp-image": [
    "Preload the hero/LCP image and give it fetchpriority=\"high\".",
    "Do not lazy-load the LCP image.",
  ],
  "lcp-lazy-loaded": [
    "Remove loading=\"lazy\" from the hero/LCP image; load it first.",
  ],
  "uses-rel-preconnect": [
    "Add preconnect hints only for the 1-2 critical third-party origins.",
  ],
  "uses-rel-preload": ["Preload key fonts/hero image so the browser discovers them early."],
  "unsized-images": [
    "Add width/height attributes (or CSS aspect-ratio) to reserve image space and prevent layout shift.",
  ],
  "non-composited-animations": [
    "Animate transform/opacity only; avoid animating width/height/top/left.",
  ],
};

function cleanDescription(description: string | undefined): string {
  if (!description) return "";
  // Strip markdown links: [text](url) -> text
  return description.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").trim();
}

export function parseLighthouse(
  strategy: "mobile" | "desktop",
  lighthouse: {
    categories?: Record<string, { score?: number | null }>;
    audits?: Record<string, LighthouseAudit>;
  },
): PageSpeedStrategyResult {
  const score = (name: string) => {
    const value = lighthouse.categories?.[name]?.score;
    return typeof value === "number" ? Math.round(value * 100) : null;
  };
  const audits = lighthouse.audits ?? {};
  const metricDefs: [string, string][] = [
    ["first-contentful-paint", "First Contentful Paint"],
    ["largest-contentful-paint", "Largest Contentful Paint"],
    ["total-blocking-time", "Total Blocking Time"],
    ["cumulative-layout-shift", "Cumulative Layout Shift"],
    ["speed-index", "Speed Index"],
    ["interactive", "Time to Interactive"],
    ["server-response-time", "Server Response Time"],
  ];
  const metrics = metricDefs
    .filter(([id]) => audits[id]?.displayValue)
    .map(([id, label]) => ({ label, value: audits[id]?.displayValue ?? "" }));

  const toAudit = (id: string, audit: LighthouseAudit): PageSpeedAudit => ({
    id,
    title: audit.title ?? id,
    displayValue: audit.displayValue ?? "",
    description: cleanDescription(audit.description),
    savingsMs:
      typeof audit.details?.overallSavingsMs === "number" && audit.details.overallSavingsMs > 0
        ? Math.round(audit.details.overallSavingsMs)
        : null,
    savingsBytes:
      typeof audit.details?.overallSavingsBytes === "number" && audit.details.overallSavingsBytes > 0
        ? Math.round(audit.details.overallSavingsBytes)
        : null,
    fix: FIXES[id] ?? (audit.description ? [cleanDescription(audit.description)] : []),
  });

  const entries = Object.entries(audits);
  const opportunities = entries
    .filter(
      ([, audit]) =>
        audit.details?.type === "opportunity" &&
        ((audit.details.overallSavingsMs ?? 0) > 0 || (audit.details.overallSavingsBytes ?? 0) > 0),
    )
    .map(([id, audit]) => toAudit(id, audit))
    .sort((a, b) => (b.savingsMs ?? 0) - (a.savingsMs ?? 0))
    .slice(0, 10);

  const opportunityIds = new Set(opportunities.map((o) => o.id));
  const diagnosticIds = [
    "total-byte-weight",
    "dom-size",
    "mainthread-work-breakdown",
    "bootup-time",
    "third-party-summary",
    "network-requests",
    "critical-request-chains",
    "uses-long-cache-ttl",
    "font-display",
    "unsized-images",
    "prioritize-lcp-image",
    "lcp-lazy-loaded",
  ];
  const diagnostics = diagnosticIds
    .filter((id) => {
      const audit = audits[id];
      return (
        audit &&
        !opportunityIds.has(id) &&
        audit.scoreDisplayMode !== "notApplicable" &&
        (audit.score === null || audit.score === undefined || audit.score < 1)
      );
    })
    .map((id) => toAudit(id, audits[id] as LighthouseAudit))
    .slice(0, 8);

  const screenshotData = audits["final-screenshot"]?.details?.data;
  const lcpItem = audits["largest-contentful-paint-element"]?.details?.items?.[0];
  const lcpUrl =
    lcpItem?.url ??
    lcpItem?.node?.snippet?.match(/src=["']([^"']+)["']/)?.[1] ??
    null;

  return {
    strategy,
    screenshot:
      typeof screenshotData === "string" && screenshotData.startsWith("data:image")
        ? screenshotData
        : null,
    lcpElement: lcpItem
      ? { url: lcpUrl, snippet: lcpItem.node?.snippet ?? lcpItem.node?.nodeLabel ?? null }
      : null,
    scores: {
      performance: score("performance"),
      seo: score("seo"),
      accessibility: score("accessibility"),
      bestPractices: score("best-practices"),
    },
    metrics,
    opportunities,
    diagnostics,
  };
}

async function fetchStrategy(
  url: string,
  strategy: "mobile" | "desktop",
  key: string | undefined,
): Promise<PageSpeedStrategyResult> {
  const params = new URLSearchParams({ url, strategy });
  if (key) params.set("key", key);
  for (const category of ["performance", "seo", "accessibility", "best-practices"]) {
    params.append("category", category);
  }
  const res = await fetch(
    `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${params.toString()}`,
    { signal: AbortSignal.timeout(55_000) },
  );
  if (!res.ok) {
    throw new Error(`PageSpeed API (${strategy}) answered HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    lighthouseResult?: {
      categories?: Record<string, { score?: number | null }>;
      audits?: Record<string, LighthouseAudit>;
    };
  };
  if (!data.lighthouseResult) {
    throw new Error(`PageSpeed API (${strategy}) returned no Lighthouse result`);
  }
  return parseLighthouse(strategy, data.lighthouseResult);
}

/**
 * With an API key: official Lighthouse results (primary scores).
 * Without a key: returns null (caller uses the Shiviteq estimate), unless
 * allowAnonymous is set for an explicit user-requested live comparison —
 * anonymous quota is shared and often exhausted, in which case this throws
 * and the caller shows that honestly instead of faking Google scores.
 */
export async function fetchPageSpeed(
  url: string,
  options: { apiKey?: string; allowAnonymous?: boolean } = {},
): Promise<PageSpeedResult | null> {
  const key = options.apiKey;
  if (!key && !options.allowAnonymous) return null;
  const [mobile, desktop] = await Promise.all([
    fetchStrategy(url, "mobile", key).catch(() => null),
    fetchStrategy(url, "desktop", key).catch(() => null),
  ]);
  if (!mobile && !desktop) {
    throw new Error("Google PageSpeed could not analyse this URL right now (its free anonymous quota is often exhausted — an API key removes that limit).");
  }
  return { mobile, desktop };
}
