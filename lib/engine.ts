// Website speed + SEO checker engine.
//
// Measures a real page over HTTP: server response time, HTML size and
// compression, the actual subresources the page references (with real byte
// sizes from HEAD/range requests), and on-page SEO signals parsed from the
// HTML plus robots.txt / sitemap.xml. Scores are a transparent weighted
// deduction model over those measurements — every deduction becomes an
// issue carrying the exact evidence found and step-by-step fixes. Nothing
// here is simulated; if a value could not be measured it is reported as
// unknown rather than guessed.
//
// This file is dependency-free (fetch + regex) so the same engine ships in
// the Muse artifact and in the standalone Next.js app for GitHub/Vercel.

export type Impact = "high" | "medium" | "low";
export type CheckStatus = "pass" | "warn" | "fail";

export interface Issue {
  id: string;
  category: "speed" | "seo";
  title: string;
  impact: Impact;
  /** Score points this issue costs in its category. */
  impactPoints: number;
  /** Exact evidence: the specific values/resources/elements found. */
  evidence: string[];
  why: string;
  /** Step-by-step fix instructions. */
  fix: string[];
}

export interface SeoCheck {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
}

export interface ResourceInfo {
  url: string;
  type: "script" | "style" | "image" | "font" | "other";
  bytes: number | null;
  thirdParty: boolean;
  renderBlocking: boolean;
  /** Measured time for the size probe request, ms. */
  durationMs: number;
  /** Position in document order (waterfall ordering). */
  order: number;
}

export interface ImageInfo {
  url: string;
  alt: string | null;
  width: string | null;
  height: string | null;
  loading: string | null;
  fetchPriority: string | null;
  format: string;
  bytes: number | null;
  /** Modeled download time on the profile's network, ms. */
  estDownloadMs: number | null;
  /** How many times this image appears on the page. */
  count: number;
}

export type Device = "mobile" | "desktop";

export interface DeviceProfile {
  device: Device;
  speedScore: number;
  metrics: Metrics;
  /** Speed issues for this device (SEO issues are shared, top-level). */
  issues: Issue[];
  resources: ResourceInfo[];
  images: ImageInfo[];
  /** Likely largest-contentful-paint image (fetchpriority=high, else largest early image). */
  lcpImage: ImageInfo | null;
}

export interface SeoDetail {
  headings: { level: number; text: string }[];
  ogImage: string | null;
}

export interface Metrics {
  statusCode: number;
  https: boolean;
  redirectCount: number;
  ttfbMs: number;
  htmlDownloadMs: number;
  htmlBytes: number;
  compression: string | null;
  cacheControl: string | null;
  server: string | null;
  requestCount: number;
  scriptCount: number;
  styleCount: number;
  imageCount: number;
  fontCount: number;
  thirdPartyCount: number;
  thirdPartyDomains: string[];
  renderBlockingCount: number;
  measuredResourceBytes: number;
  totalWeightBytes: number;
  unmeasuredResources: number;
  wordCount: number;
  internalLinks: number;
  externalLinks: number;
  pageTitle: string | null;
  metaDescription: string | null;
  robotsTxtFound: boolean;
  sitemapFound: boolean;
  /** Modeled full-load time on this device profile's network, ms. */
  estLoadMs: number;
  /** Modeled largest-contentful-paint time, ms (null when no LCP image found). */
  estLcpMs: number | null;
}

export interface CheckResult {
  inputUrl: string;
  finalUrl: string;
  checkedAt: string;
  /** Mobile profile headline scores (kept for history/back-compat). */
  speedScore: number;
  seoScore: number;
  metrics: Metrics;
  issues: Issue[];
  seoChecks: SeoCheck[];
  /** Heaviest measured resources first (mobile profile). */
  resources: ResourceInfo[];
  images: ImageInfo[];
  lcpImage: ImageInfo | null;
  seoDetail: SeoDetail;
  /** Separate mobile and desktop measurements. */
  profiles: { mobile: DeviceProfile; desktop: DeviceProfile };
}

const UA =
  "Mozilla/5.0 (compatible; ShiviteqSpeedSEOChecker/1.0; +https://shiviteq.co.in)";
// Device profiles mirror Lighthouse: mobile = Moto G Power class phone on
// throttled 4G; desktop = desktop Chrome on faster broadband. The page is
// fetched with each device's user agent because servers often vary HTML,
// images, and scripts by device.
const DEVICE_UA: Record<Device, string> = {
  mobile:
    "Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36 ShiviteqSpeedSEOChecker/1.0",
  desktop:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 ShiviteqSpeedSEOChecker/1.0",
};
// Modeled network per profile (Lighthouse throttling presets, approx.):
// mobile 1.6 Mbps / 150ms RTT, desktop 10 Mbps / 40ms RTT.
const DEVICE_NETWORK: Record<Device, { bytesPerMs: number; rttMs: number }> = {
  mobile: { bytesPerMs: 200, rttMs: 150 },
  desktop: { bytesPerMs: 1250, rttMs: 40 },
};

export function normalizeUrl(raw: string): URL {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("Enter a website URL first.");
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new Error(`"${raw}" does not look like a valid URL. Try something like example.com`);
  }
  assertPublicHost(url);
  return url;
}

function assertPublicHost(url: URL): void {
  const host = url.hostname.toLowerCase();
  const blocked =
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    !host.includes(".") ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^0\./.test(host) ||
    host === "::1" ||
    host.startsWith("[::1]");
  if (blocked) {
    throw new Error("That address is not a public website, so it cannot be checked.");
  }
}

async function timedFetch(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<{ res: Response; headersMs: number }> {
  const start = performance.now();
  const res = await fetch(url, {
    ...init,
    headers: { "user-agent": UA, accept: "*/*", ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(timeoutMs),
  });
  return { res, headersMs: performance.now() - start };
}

// Fetches a page-controlled URL (subresource, robots.txt, sitemap) safely:
// every hop, including redirects, must be a public HTTP(S) host, so a checked
// site cannot make the server probe private/internal addresses.
async function safeFetch(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<{ res: Response; headersMs: number }> {
  let current = url;
  for (let hop = 0; hop <= 5; hop++) {
    const parsed = new URL(current);
    if (!/^https?:$/.test(parsed.protocol)) {
      throw new Error("Only public http(s) URLs can be fetched.");
    }
    assertPublicHost(parsed);
    const fetched = await timedFetch(current, { ...init, redirect: "manual" }, timeoutMs);
    const { res } = fetched;
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      await res.body?.cancel().catch(() => undefined);
      if (!location) return fetched;
      current = new URL(location, current).toString();
      continue;
    }
    return fetched;
  }
  throw new Error("Too many redirects.");
}

interface PageFetch {
  finalUrl: string;
  statusCode: number;
  redirectCount: number;
  ttfbMs: number;
  htmlDownloadMs: number;
  html: string;
  htmlBytes: number;
  headers: Headers;
}

async function fetchPage(startUrl: URL, device: Device = "mobile"): Promise<PageFetch> {
  let current = startUrl.toString();
  let redirectCount = 0;
  let ttfbMs = 0;
  for (let hop = 0; hop <= 5; hop++) {
    let fetched: { res: Response; headersMs: number };
    try {
      fetched = await timedFetch(
        current,
        { redirect: "manual", headers: { accept: "text/html,application/xhtml+xml", "user-agent": DEVICE_UA[device] } },
        20000,
      );
    } catch {
      throw new Error(
        `Could not reach ${new URL(current).hostname}. Check the domain is correct and the site is online, then try again.`,
      );
    }
    const { res, headersMs } = fetched;
    ttfbMs = headersMs;
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      await res.body?.cancel().catch(() => undefined);
      if (!location) throw new Error(`The site redirected (HTTP ${res.status}) without a destination.`);
      const next = new URL(location, current);
      assertPublicHost(next);
      current = next.toString();
      redirectCount++;
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      throw new Error(
        `The site answered HTTP ${res.status}. Check the URL is public and working, then try again.`,
      );
    }
    const downloadStart = performance.now();
    const buffer = await res.arrayBuffer();
    const htmlDownloadMs = performance.now() - downloadStart;
    const capped = buffer.byteLength > 3_000_000 ? buffer.slice(0, 3_000_000) : buffer;
    const html = new TextDecoder("utf-8", { fatal: false }).decode(capped);
    return {
      finalUrl: current,
      statusCode: res.status,
      redirectCount,
      ttfbMs: Math.round(ttfbMs),
      htmlDownloadMs: Math.round(htmlDownloadMs),
      html,
      htmlBytes: buffer.byteLength,
      headers: res.headers,
    };
  }
  throw new Error("The site redirected too many times to check.");
}

// ---------- HTML parsing helpers ----------

function attr(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return m ? (m[1] ?? m[2] ?? m[3] ?? "") : null;
}

function tags(html: string, name: string): string[] {
  return [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, "gi"))].map((m) => m[0]);
}

function metaContent(html: string, key: string, keyAttr: "name" | "property"): string | null {
  for (const tag of tags(html, "meta")) {
    if ((attr(tag, keyAttr) ?? "").toLowerCase() === key) return attr(tag, "content");
  }
  return null;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .trim();
}

function shortUrl(url: string, max = 90): string {
  return url.length > max ? `${url.slice(0, max - 1)}…` : url;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// ---------- resource inventory ----------

interface RawResource {
  url: string;
  type: ResourceInfo["type"];
  renderBlocking: boolean;
  order: number;
}

function collectResources(html: string, base: URL): RawResource[] {
  const headEnd = html.toLowerCase().indexOf("</head>");
  const seen = new Map<string, RawResource>();
  let orderCounter = 0;
  const add = (raw: string | null, type: ResourceInfo["type"], renderBlocking: boolean) => {
    if (!raw) return;
    const value = raw.trim();
    if (!value || value.startsWith("data:") || value.startsWith("blob:") || value.startsWith("#")) return;
    try {
      const abs = new URL(value, base);
      if (!/^https?:$/.test(abs.protocol)) return;
      assertPublicHost(abs);
      const key = abs.toString();
      const existing = seen.get(key);
      if (existing) existing.renderBlocking = existing.renderBlocking || renderBlocking;
      else seen.set(key, { url: key, type, renderBlocking, order: orderCounter++ });
    } catch {
      /* ignore unparseable resource URLs */
    }
  };

  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    const rel = (attr(tag, "rel") ?? "").toLowerCase();
    const inHead = headEnd === -1 || m.index < headEnd;
    if (rel.includes("stylesheet")) add(attr(tag, "href"), "style", inHead);
    else if (rel.includes("preload") && (attr(tag, "as") ?? "").toLowerCase() === "font")
      add(attr(tag, "href"), "font", false);
    else if (rel.includes("icon")) add(attr(tag, "href"), "other", false);
  }
  for (const m of html.matchAll(/<script\b[^>]*>/gi)) {
    const tag = m[0];
    const src = attr(tag, "src");
    if (!src) continue;
    const inHead = headEnd === -1 || m.index < headEnd;
    const blocking =
      inHead &&
      !/\basync\b/i.test(tag) &&
      !/\bdefer\b/i.test(tag) &&
      (attr(tag, "type") ?? "").toLowerCase() !== "module";
    add(src, "script", blocking);
  }
  for (const tag of tags(html, "img")) {
    const srcset = attr(tag, "srcset");
    const firstSrcset = srcset ? srcset.split(",")[0]?.trim().split(/\s+/)[0] : null;
    add(attr(tag, "src") ?? firstSrcset ?? null, "image", false);
  }
  for (const tag of tags(html, "source")) {
    const srcset = attr(tag, "srcset");
    if (srcset) add(srcset.split(",")[0]?.trim().split(/\s+/)[0] ?? null, "image", false);
  }
  // Fonts referenced from inline CSS.
  for (const m of html.matchAll(/url\((?:"|')?([^"')]+?\.(?:woff2?|ttf|otf))(?:"|')?\)/gi)) {
    add(m[1] ?? null, "font", false);
  }
  return [...seen.values()];
}

async function measureResource(
  resource: RawResource,
  pageHost: string,
  cache: Map<string, { bytes: number | null; durationMs: number }>,
): Promise<ResourceInfo> {
  const cached = cache.get(resource.url);
  let bytes: number | null = cached ? cached.bytes : null;
  const measureStart = performance.now();
  try {
    if (cached) throw new Error("cached");
    const { res } = await safeFetch(resource.url, { method: "HEAD" }, 7000);
    const length = res.headers.get("content-length");
    if (res.ok && length) bytes = Number(length);
    await res.body?.cancel().catch(() => undefined);
  } catch {
    /* fall through to range request */
  }
  if (!cached && (bytes === null || Number.isNaN(bytes))) {
    try {
      const { res } = await safeFetch(
        resource.url,
        { method: "GET", headers: { range: "bytes=0-0" } },
        7000,
      );
      const range = res.headers.get("content-range");
      const total = range?.match(/\/(\d+)$/)?.[1];
      if (total) bytes = Number(total);
      else if (res.ok && res.status === 200) {
        const length = res.headers.get("content-length");
        if (length) bytes = Number(length);
      }
      await res.body?.cancel().catch(() => undefined);
    } catch {
      bytes = null;
    }
  }
  let thirdParty = false;
  try {
    thirdParty = new URL(resource.url).hostname !== pageHost;
  } catch {
    thirdParty = false;
  }
  const finalBytes = bytes !== null && Number.isFinite(bytes) ? bytes : null;
  const durationMs = cached ? cached.durationMs : Math.round(performance.now() - measureStart);
  if (!cached) cache.set(resource.url, { bytes: finalBytes, durationMs });
  return {
    url: resource.url,
    type: resource.type,
    bytes: finalBytes,
    thirdParty,
    renderBlocking: resource.renderBlocking,
    durationMs,
    order: resource.order,
  };
}

// ---------- robots / sitemap ----------

async function fetchText(url: string, timeoutMs = 8000): Promise<{ ok: boolean; text: string }> {
  try {
    const { res } = await safeFetch(url, {}, timeoutMs);
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      return { ok: false, text: "" };
    }
    const text = (await res.text()).slice(0, 200_000);
    return { ok: true, text };
  } catch {
    return { ok: false, text: "" };
  }
}

// ---------- scoring helpers ----------

function impactFor(points: number): Impact {
  return points >= 10 ? "high" : points >= 5 ? "medium" : "low";
}

function clampScore(score: number): number {
  return Math.max(0, Math.min(100, Math.round(score)));
}

// ---------- main check ----------

async function measureOnce(
  rawUrl: string,
  device: Device,
  cache: Map<string, { bytes: number | null; durationMs: number }>,
): Promise<Omit<CheckResult, "profiles">> {
  const input = normalizeUrl(rawUrl);
  const page = await fetchPage(input, device);
  const finalUrl = new URL(page.finalUrl);
  const html = page.html;
  const https = finalUrl.protocol === "https:";
  const compression = page.headers.get("content-encoding");

  const rawResources = collectResources(html, finalUrl);
  const toMeasure = rawResources.slice(0, 40);
  const measured = await Promise.all(toMeasure.map((r) => measureResource(r, finalUrl.hostname, cache)));
  const measuredBytes = measured.reduce((sum, r) => sum + (r.bytes ?? 0), 0);
  const unmeasured = measured.filter((r) => r.bytes === null).length + Math.max(0, rawResources.length - toMeasure.length);
  const totalWeight = page.htmlBytes + measuredBytes;

  const count = (type: ResourceInfo["type"]) => rawResources.filter((r) => r.type === type).length;
  const thirdPartyDomains = [
    ...new Set(
      measured
        .filter((r) => r.thirdParty)
        .map((r) => {
          try {
            return new URL(r.url).hostname;
          } catch {
            return "";
          }
        })
        .filter(Boolean),
    ),
  ];
  const renderBlocking = measured.filter((r) => r.renderBlocking);

  // SEO parsing
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const pageTitle = titleMatch ? decodeEntities(titleMatch[1] ?? "") : null;
  const metaDescription = metaContent(html, "description", "name");
  const robotsMeta = (metaContent(html, "robots", "name") ?? "").toLowerCase();
  const viewport = metaContent(html, "viewport", "name");
  const canonicalTag = tags(html, "link").find((t) =>
    (attr(t, "rel") ?? "").toLowerCase().includes("canonical"),
  );
  const canonical = canonicalTag ? attr(canonicalTag, "href") : null;
  const htmlTag = html.match(/<html\b[^>]*>/i)?.[0] ?? "";
  const lang = attr(htmlTag, "lang");
  const h1s = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) =>
    decodeEntities((m[1] ?? "").replace(/<[^>]+>/g, " ")),
  );
  const headings = [...html.matchAll(/<h([1-6])\b/gi)].map((m) => Number(m[1]));
  const ogTags = ["og:title", "og:description", "og:image", "og:url", "og:type"].filter(
    (k) => metaContent(html, k, "property"),
  );
  const twitterCard = metaContent(html, "twitter:card", "name");
  const hasJsonLd = /application\/ld\+json/i.test(html);
  const favicon = tags(html, "link").some((t) => (attr(t, "rel") ?? "").toLowerCase().includes("icon"));
  const imgTags = tags(html, "img");
  const imgsNoAlt = imgTags.filter((t) => {
    const alt = attr(t, "alt");
    return alt === null || alt.trim() === "";
  });
  const imgsNoDimensions = imgTags.filter((t) => !attr(t, "width") || !attr(t, "height"));
  const imgsNoLazy = imgTags.filter(
    (t) => (attr(t, "loading") ?? "").toLowerCase() !== "lazy" && (attr(t, "fetchpriority") ?? "").toLowerCase() !== "high",
  );
  const bodyText = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ");
  const wordCount = decodeEntities(bodyText).split(/\s+/).filter(Boolean).length;
  let internalLinks = 0;
  let externalLinks = 0;
  for (const tag of tags(html, "a")) {
    const href = attr(tag, "href");
    if (!href || href.startsWith("#") || /^(mailto|tel|javascript):/i.test(href)) continue;
    try {
      if (new URL(href, finalUrl).hostname === finalUrl.hostname) internalLinks++;
      else externalLinks++;
    } catch {
      /* ignore */
    }
  }

  const origin = finalUrl.origin;
  const robots = await fetchText(`${origin}/robots.txt`);
  const sitemapFromRobots = robots.text.match(/sitemap:\s*(\S+)/i)?.[1];
  const sitemap = await fetchText(sitemapFromRobots ?? `${origin}/sitemap.xml`);
  const robotsBlocksAll = /user-agent:\s*\*[\s\S]*?disallow:\s*\/\s*($|\n)/i.test(robots.text);

  const metrics: Metrics = {
    statusCode: page.statusCode,
    https,
    redirectCount: page.redirectCount,
    ttfbMs: page.ttfbMs,
    htmlDownloadMs: page.htmlDownloadMs,
    htmlBytes: page.htmlBytes,
    compression,
    cacheControl: page.headers.get("cache-control"),
    server: page.headers.get("server"),
    requestCount: rawResources.length + 1,
    scriptCount: count("script"),
    styleCount: count("style"),
    imageCount: count("image"),
    fontCount: count("font"),
    thirdPartyCount: measured.filter((r) => r.thirdParty).length,
    thirdPartyDomains,
    renderBlockingCount: renderBlocking.length,
    measuredResourceBytes: measuredBytes,
    totalWeightBytes: totalWeight,
    unmeasuredResources: unmeasured,
    wordCount,
    internalLinks,
    externalLinks,
    pageTitle,
    metaDescription,
    robotsTxtFound: robots.ok,
    sitemapFound: sitemap.ok,
    estLoadMs: 0,
    estLcpMs: null,
  };

  const issues: Issue[] = [];
  const addIssue = (issue: Omit<Issue, "impact"> & { impact?: Impact }) => {
    issues.push({ ...issue, impact: issue.impact ?? impactFor(issue.impactPoints) });
  };

  // ----- Speed scoring: transparent deductions from measurements -----
  // Calibrated Dec 2026 against Google PageSpeed (Lighthouse) benchmarks so
  // scores land in a comparable range: overlapping penalties for the same
  // root cause are kept small (Lighthouse scores weighted lab metrics, it
  // does not stack audit deductions), while heavy JavaScript, page weight,
  // request count, and slow server response carry the most weight.
  let speed = 100;
  const deduct = (points: number) => {
    speed -= points;
  };
  // Desktop hardware/network is far faster, so weight/request/image/JS
  // penalties count half there (Google desktop scores run higher than
  // mobile for the same page). Server response, compression, HTTPS and
  // redirects count in full on both.
  const scalePoints = (points: number) =>
    device === "desktop" ? Math.max(1, Math.round(points * 0.5)) : points;

  if (page.ttfbMs > 400) {
    const points = page.ttfbMs <= 700 ? 2 : page.ttfbMs <= 1000 ? 5 : page.ttfbMs <= 1500 ? 9 : page.ttfbMs <= 2500 ? 14 : 20;
    deduct(points);
    addIssue({
      id: "ttfb",
      category: "speed",
      title: "Slow server response time (TTFB)",
      impactPoints: points,
      evidence: [
        `Server took ${page.ttfbMs} ms to start responding${page.redirectCount ? ` (after ${page.redirectCount} redirect${page.redirectCount > 1 ? "s" : ""})` : ""}. Good is under 400 ms from the checker; over 1,000 ms is poor.`,
        ...(page.headers.get("server") ? [`Server header: ${page.headers.get("server")}`] : []),
      ],
      why: "Nothing can render until the server sends the first byte, so a slow TTFB delays every other metric — first paint, largest contentful paint, and how fast the page feels.",
      fix: [
        "Enable full-page caching (CDN page cache, or your platform's cache app/plugin) so repeat visitors get a ready-made HTML file.",
        "Put the site behind a CDN with a point of presence near your visitors (Cloudflare, Vercel Edge, Shopify's CDN) to cut network distance.",
        "Reduce server work per request: remove unused apps/plugins, lighten theme code, and upgrade hosting if CPU is saturated.",
        "Remove redirect chains so the browser reaches the final URL in one hop.",
        "Re-run this check after each change and watch TTFB move toward under 400 ms.",
      ],
    });
  }

  if (page.htmlBytes > 100_000) {
    const points = scalePoints(page.htmlBytes <= 200_000 ? 2 : page.htmlBytes <= 400_000 ? 5 : 9);
    deduct(points);
    addIssue({
      id: "html-size",
      category: "speed",
      title: "Heavy HTML document",
      impactPoints: points,
      evidence: [
        `HTML document is ${formatBytes(page.htmlBytes)} before compression is counted in the browser. Lean pages stay under ~100 KB.`,
      ],
      why: "The browser must download and parse the whole HTML before it can build the page. Bloated HTML (inline data, huge menus, page-builder markup) delays first render, especially on mobile.",
      fix: [
        "Remove unused sections, hidden blocks, and page-builder elements that ship markup nobody sees.",
        "Move large inline JSON/config blobs to external files loaded only when needed.",
        "Trim mega-menus and footer link farms; paginate long product/collection grids instead of rendering everything.",
        "Make sure HTML compression (Brotli/gzip) is on — see the compression check in this report.",
      ],
    });
  }

  const weightMb = totalWeight / (1024 * 1024);
  if (totalWeight > 1_000_000) {
    const points = scalePoints(weightMb <= 1.8 ? 3 : weightMb <= 3 ? 7 : weightMb <= 5 ? 12 : 18);
    deduct(points);
    const heaviest = [...measured]
      .filter((r) => r.bytes !== null)
      .sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0))
      .slice(0, 5);
    addIssue({
      id: "page-weight",
      category: "speed",
      title: "Total page weight is high",
      impactPoints: points,
      evidence: [
        `Measured page weight is ${formatBytes(totalWeight)} (HTML ${formatBytes(page.htmlBytes)} + ${formatBytes(measuredBytes)} of resources${unmeasured ? `; ${unmeasured} resource${unmeasured > 1 ? "s" : ""} could not be sized, so the true total is higher` : ""}).`,
        ...heaviest.map((r) => `${formatBytes(r.bytes ?? 0)} — ${r.type} — ${shortUrl(r.url)}`),
      ],
      why: "Every extra megabyte is download time on real visitor connections. Heavy pages bounce more on mobile and cost more to serve.",
      fix: [
        "Start with the heaviest resources listed above — fixing the top 3 usually removes most of the weight.",
        "Compress and resize images to the size they actually display at; serve WebP/AVIF instead of PNG/JPG.",
        "Remove unused JavaScript apps/widgets and defer the rest until after the page is interactive.",
        "Self-host or subset fonts; drop font weights you do not use.",
        "Set a page-weight budget (e.g. under 1.5 MB) and re-check after every theme/app change.",
      ],
    });
  }

  if (metrics.requestCount > 30) {
    const points = scalePoints(metrics.requestCount <= 60 ? 3 : metrics.requestCount <= 100 ? 7 : metrics.requestCount <= 150 ? 12 : 18);
    deduct(points);
    addIssue({
      id: "requests",
      category: "speed",
      title: "Too many resource requests",
      impactPoints: points,
      evidence: [
        `The page references ${metrics.requestCount} resources: ${metrics.scriptCount} scripts, ${metrics.styleCount} stylesheets, ${metrics.imageCount} images, ${metrics.fontCount} fonts.`,
      ],
      why: "Each request adds connection, TLS, and scheduling overhead. Dozens of small files from many apps/themes are a classic cause of slow, janky loads.",
      fix: [
        "Audit installed apps/plugins/widgets and remove any that are not earning their keep — each usually adds its own scripts and styles.",
        "Combine or bundle first-party CSS/JS where your platform allows it.",
        "Lazy-load below-the-fold images and defer non-critical scripts.",
        "Replace icon fonts and image sprites with inline SVG where practical.",
      ],
    });
  }

  if (renderBlocking.length > 3) {
    const points = scalePoints(renderBlocking.length <= 5 ? 2 : renderBlocking.length <= 8 ? 5 : 9);
    deduct(points);
    addIssue({
      id: "render-blocking",
      category: "speed",
      title: "Render-blocking CSS/JS in the page head",
      impactPoints: points,
      evidence: renderBlocking
        .slice(0, 8)
        .map((r) => `${r.type}${r.bytes !== null ? ` (${formatBytes(r.bytes)})` : ""} — ${shortUrl(r.url)}`),
      why: "The browser cannot paint anything until these head resources download and execute, so they directly delay first contentful paint.",
      fix: [
        "Add defer (or async where order does not matter) to scripts that are not needed for first paint.",
        "Inline only the critical CSS for above-the-fold content and load the rest asynchronously.",
        "Remove unused CSS/JS from the theme or page builder; split code so each page loads only what it uses.",
        "Preload the one or two resources that truly are critical (hero image, main font) instead of blocking on everything.",
      ],
    });
  }

  if (!compression) {
    deduct(6);
    addIssue({
      id: "compression",
      category: "speed",
      title: "HTML is not compressed (no Brotli/gzip)",
      impactPoints: 6,
      evidence: ["The HTML response had no Content-Encoding header, so it was sent uncompressed."],
      why: "Text compresses 70-90%. Without Brotli/gzip visitors download several times more HTML/CSS/JS than necessary.",
      fix: [
        "Enable Brotli (preferred) or gzip compression on the server/CDN for HTML, CSS, JS, and JSON.",
        "On Cloudflare: Speed → Optimization → Brotli on. On Nginx/Apache: enable gzip/brotli modules. Most managed hosts (Shopify, Vercel) do this automatically — if yours does not, ask support or move behind a CDN.",
        "Re-run this check and confirm a Content-Encoding: br or gzip response.",
      ],
    });
  }

  if (!https) {
    deduct(6);
    addIssue({
      id: "https-speed",
      category: "speed",
      title: "Page is not served over HTTPS",
      impactPoints: 6,
      evidence: [`Final URL is ${page.finalUrl} (plain HTTP).`],
      why: "Browsers mark HTTP pages 'Not secure', HTTP/2 and HTTP/3 speed features require HTTPS, and Google uses HTTPS as a ranking signal.",
      fix: [
        "Install a TLS certificate (free via Let's Encrypt or your host/CDN) and force HTTPS redirects.",
        "Update internal links, canonical tags, and sitemap URLs to the https:// versions.",
        "Enable HSTS once HTTPS is stable everywhere.",
      ],
    });
  }

  const largeImages = measured.filter((r) => r.type === "image" && (r.bytes ?? 0) > 300_000);
  if (largeImages.length > 0) {
    const points = scalePoints(Math.min(6, 2 + largeImages.length));
    deduct(points);
    addIssue({
      id: "large-images",
      category: "speed",
      title: "Oversized images",
      impactPoints: points,
      evidence: largeImages
        .sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0))
        .slice(0, 6)
        .map((r) => `${formatBytes(r.bytes ?? 0)} — ${shortUrl(r.url)}`),
      why: "Images are usually the largest part of a page. A single multi-hundred-KB hero image can dominate load time and largest contentful paint on mobile.",
      fix: [
        "Resize each image to its displayed dimensions (a 400px-wide slot does not need a 2400px file).",
        "Convert photos to WebP or AVIF and compress to quality ~75-82.",
        "Use responsive srcset/sizes so phones download the small version.",
        "Give the hero image fetchpriority=\"high\" and lazy-load everything below the fold.",
      ],
    });
  }

  const legacyImages = measured.filter(
    (r) => r.type === "image" && /\.(png|jpe?g)(\?|$)/i.test(r.url) && (r.bytes ?? 0) > 150_000,
  );
  if (legacyImages.length > 0) {
    const points = scalePoints(Math.min(4, legacyImages.length));
    deduct(points);
    addIssue({
      id: "image-format",
      category: "speed",
      title: "Images in legacy formats (PNG/JPG)",
      impactPoints: points,
      evidence: legacyImages
        .slice(0, 6)
        .map((r) => `${r.bytes !== null ? formatBytes(r.bytes) : "size unknown"} — ${shortUrl(r.url)}`),
      why: "WebP/AVIF are typically 25-50% smaller than JPG/PNG at the same quality — free speed with no visual change.",
      fix: [
        "Convert these images to WebP (widely supported) or AVIF, keeping JPG only as a fallback if needed.",
        "Use your platform's image CDN URL parameters (e.g. Shopify image_url width/format, Cloudflare Images, Next/Image) to serve modern formats automatically.",
      ],
    });
  }

  if (imgTags.length >= 4 && imgsNoLazy.length > imgTags.length / 2) {
    deduct(scalePoints(2));
    addIssue({
      id: "lazy-load",
      category: "speed",
      title: "Most images are not lazy-loaded",
      impactPoints: scalePoints(2),
      evidence: [
        `${imgsNoLazy.length} of ${imgTags.length} images have neither loading="lazy" nor fetchpriority="high", so the browser downloads them all up front.`,
      ],
      why: "Below-the-fold images compete for bandwidth with the content the visitor actually sees first.",
      fix: [
        "Add loading=\"lazy\" to every image below the first screenful.",
        "Keep the hero/LCP image eager with fetchpriority=\"high\" so it loads first.",
        "Add width/height (or aspect-ratio) to lazy images so the layout does not shift as they load.",
      ],
    });
  }

  if (thirdPartyDomains.length > 3) {
    const points = scalePoints(thirdPartyDomains.length <= 6 ? 3 : 6);
    deduct(points);
    addIssue({
      id: "third-party",
      category: "speed",
      title: "Many third-party domains",
      impactPoints: points,
      evidence: [
        `${metrics.thirdPartyCount} resources load from ${thirdPartyDomains.length} external domains: ${thirdPartyDomains.slice(0, 10).join(", ")}${thirdPartyDomains.length > 10 ? ", …" : ""}`,
      ],
      why: "Each third-party domain needs its own DNS + TLS handshake and its scripts can block the main thread. Chat widgets, trackers, and app embeds are the usual culprits.",
      fix: [
        "List every third-party script and remove or replace the ones not driving revenue (duplicate analytics, unused chat/review widgets).",
        "Load chat, reviews, and social embeds on interaction or after a delay instead of on page load.",
        "Use a tag manager with consent/delay triggers so marketing tags do not block rendering.",
        "Add preconnect hints only for the 1-2 third parties that are truly critical.",
      ],
    });
  }

  if (page.redirectCount > 1) {
    const points = Math.min(4, page.redirectCount);
    deduct(points);
    addIssue({
      id: "redirects",
      category: "speed",
      title: "Redirect chain before the page loads",
      impactPoints: points,
      evidence: [`${page.redirectCount} redirects were followed before reaching ${page.finalUrl}.`],
      why: "Every redirect is a full extra round trip before the browser even starts downloading the page.",
      fix: [
        "Point links, ads, and canonical tags directly at the final URL.",
        "Collapse http→https and www→non-www (or reverse) into a single redirect rule at the CDN/host level.",
      ],
    });
  }

  const bigScripts = measured.filter((r) => r.type === "script" && (r.bytes ?? 0) > 250_000);
  if (bigScripts.length > 0) {
    const points = scalePoints(Math.min(8, 2 + bigScripts.length * 2));
    deduct(points);
    addIssue({
      id: "big-scripts",
      category: "speed",
      title: "Heavy JavaScript files",
      impactPoints: points,
      evidence: bigScripts
        .sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0))
        .slice(0, 6)
        .map((r) => `${formatBytes(r.bytes ?? 0)} — ${shortUrl(r.url)}`),
      why: "Large JS must be downloaded, parsed, and executed on the visitor's phone CPU — it delays interactivity and can freeze scrolling and taps.",
      fix: [
        "Remove unused apps/plugins; check each remaining script actually runs on this page type.",
        "Code-split so product/checkout code does not load on the homepage (and vice versa).",
        "Defer non-critical scripts and load widgets on interaction.",
        "Minify and compress JS, and serve it with long cache lifetimes + hashed filenames.",
      ],
    });
  }

  // ----- SEO checks + scoring -----
  const seoChecks: SeoCheck[] = [];
  let seoEarned = 0;
  let seoPossible = 0;
  const seoCheck = (
    id: string,
    label: string,
    weight: number,
    status: CheckStatus,
    detail: string,
    issue?: { title: string; why: string; fix: string[]; evidence?: string[] },
  ) => {
    seoPossible += weight;
    seoEarned += status === "pass" ? weight : status === "warn" ? weight / 2 : 0;
    seoChecks.push({ id, label, status, detail });
    if (status !== "pass" && issue) {
      addIssue({
        id: `seo-${id}`,
        category: "seo",
        title: issue.title,
        impactPoints: Math.max(1, Math.round(status === "fail" ? weight : weight / 2)),
        evidence: issue.evidence ?? [detail],
        why: issue.why,
        fix: issue.fix,
      });
    }
  };

  const titleLen = pageTitle?.length ?? 0;
  seoCheck(
    "title",
    "Title tag",
    10,
    !pageTitle ? "fail" : titleLen >= 30 && titleLen <= 65 ? "pass" : "warn",
    pageTitle ? `"${pageTitle}" (${titleLen} characters)` : "No <title> tag found",
    {
      title: !pageTitle ? "Missing title tag" : "Title tag length is not ideal",
      why: "The title is the clickable headline in Google results and a strong relevance signal. Missing or truncated titles lose clicks and rankings.",
      fix: [
        "Write a unique title of roughly 30-65 characters: primary keyword first, then brand.",
        "Make every important page's title different — no duplicates across the site.",
        "Avoid keyword stuffing; write for the click as well as the crawler.",
      ],
    },
  );

  const descLen = metaDescription?.length ?? 0;
  seoCheck(
    "meta-description",
    "Meta description",
    10,
    !metaDescription ? "fail" : descLen >= 70 && descLen <= 165 ? "pass" : "warn",
    metaDescription ? `${descLen} characters: "${metaDescription.slice(0, 140)}${descLen > 140 ? "…" : ""}"` : "No meta description found",
    {
      title: !metaDescription ? "Missing meta description" : "Meta description length is not ideal",
      why: "Google often uses the meta description as the result snippet. A missing or poor one means Google improvises — usually with worse click-through.",
      fix: [
        "Write 140-160 characters that summarise the page and include the main keyword naturally.",
        "Add a reason to click: benefit, offer, or proof point.",
        "Keep descriptions unique per page.",
      ],
    },
  );

  seoCheck(
    "h1",
    "Single H1 heading",
    8,
    h1s.length === 1 ? "pass" : h1s.length === 0 ? "fail" : "warn",
    h1s.length === 1 ? `"${h1s[0]}"` : h1s.length === 0 ? "No H1 heading found" : `${h1s.length} H1 headings found`,
    {
      title: h1s.length === 0 ? "Missing H1 heading" : "Multiple H1 headings",
      evidence: h1s.length ? h1s.slice(0, 5).map((h) => `H1: "${h}"`) : ["No <h1> element in the HTML."],
      why: "The H1 tells search engines and visitors what the page is about. Missing or competing H1s dilute that signal.",
      fix: [
        "Use exactly one H1 that matches the page's main topic/keyword.",
        "Demote other top-level headings to H2 and keep a logical H2→H3 hierarchy.",
      ],
    },
  );

  const headingSkips = headings.some((level, i) => i > 0 && level > (headings[i - 1] ?? 1) + 1);
  seoCheck(
    "heading-order",
    "Heading hierarchy",
    4,
    headings.length === 0 ? "fail" : headingSkips ? "warn" : "pass",
    headings.length === 0
      ? "No headings found"
      : headingSkips
        ? "Heading levels skip (e.g. H2 straight to H4)"
        : `${headings.length} headings in logical order`,
    {
      title: "Heading hierarchy skips levels",
      why: "A clean heading outline helps search engines understand page structure and improves accessibility for screen-reader users.",
      fix: ["Nest headings in order (H1 → H2 → H3) without skipping levels for visual size; style with CSS instead."],
    },
  );

  seoCheck(
    "canonical",
    "Canonical tag",
    6,
    canonical ? "pass" : "warn",
    canonical ? canonical : "No canonical link tag",
    {
      title: "Missing canonical tag",
      why: "Without a canonical, duplicate URL versions (parameters, www/non-www, trailing slash) can split ranking signals.",
      fix: [
        "Add <link rel=\"canonical\" href=\"https://your-domain/the-preferred-url\"> to every indexable page.",
        "Make canonicals self-referencing on the preferred version and consistent with sitemap URLs.",
      ],
    },
  );

  seoCheck(
    "indexable",
    "Indexable (no noindex)",
    8,
    robotsMeta.includes("noindex") || robotsBlocksAll ? "fail" : "pass",
    robotsMeta.includes("noindex")
      ? `Meta robots contains "${robotsMeta}"`
      : robotsBlocksAll
        ? "robots.txt disallows all crawling (Disallow: /)"
        : "No noindex directive found",
    {
      title: "Page is blocked from search indexing",
      why: "A noindex directive or a blanket robots.txt block removes the page from Google entirely — catastrophic if unintentional (common after site launches/migrations).",
      fix: [
        "Remove noindex from pages that should rank; check the SEO settings in your CMS/theme.",
        "If robots.txt has 'Disallow: /' for all agents, replace it with targeted rules.",
        "After fixing, request indexing in Google Search Console.",
      ],
    },
  );

  seoCheck(
    "https",
    "HTTPS",
    8,
    https ? "pass" : "fail",
    https ? "Served over HTTPS" : "Served over plain HTTP",
    {
      title: "Not on HTTPS",
      why: "HTTPS is a confirmed Google ranking signal and browsers warn visitors away from HTTP pages.",
      fix: ["Install a TLS certificate, force HTTPS redirects, and update canonical/sitemap/internal URLs to https://."],
    },
  );

  seoCheck(
    "viewport",
    "Mobile viewport",
    6,
    viewport ? "pass" : "fail",
    viewport ? viewport : "No viewport meta tag",
    {
      title: "Missing mobile viewport tag",
      why: "Without a viewport tag the page renders zoomed-out on phones. Google indexes the mobile version first, so this hurts both rankings and conversions.",
      fix: ['Add <meta name="viewport" content="width=device-width, initial-scale=1"> to the head.'],
    },
  );

  seoCheck(
    "lang",
    "Language declared",
    4,
    lang ? "pass" : "warn",
    lang ? `lang="${lang}"` : "No lang attribute on <html>",
    {
      title: "Missing HTML lang attribute",
      why: "The lang attribute helps search engines serve the page to the right language audience and helps screen readers pronounce content.",
      fix: ['Add lang to the html tag, e.g. <html lang="en">.'],
    },
  );

  seoCheck(
    "open-graph",
    "Open Graph tags",
    6,
    ogTags.length >= 4 ? "pass" : ogTags.length > 0 ? "warn" : "fail",
    ogTags.length ? `Present: ${ogTags.join(", ")}` : "No Open Graph tags found",
    {
      title: "Missing/incomplete Open Graph tags",
      evidence: [
        `Found: ${ogTags.length ? ogTags.join(", ") : "none"}. Missing: ${["og:title", "og:description", "og:image", "og:url", "og:type"].filter((k) => !ogTags.includes(k)).join(", ")}`,
      ],
      why: "Open Graph tags control how the page looks when shared on Facebook, WhatsApp, LinkedIn, and X. Without them shares look broken and get fewer clicks.",
      fix: [
        "Add og:title, og:description, og:image (1200×630), og:url, and og:type to every shareable page.",
        "Use an absolute URL for og:image and test with Facebook's Sharing Debugger.",
      ],
    },
  );

  seoCheck(
    "twitter-card",
    "Twitter/X card",
    3,
    twitterCard ? "pass" : "warn",
    twitterCard ? `twitter:card = ${twitterCard}` : "No twitter:card meta tag",
    {
      title: "Missing Twitter/X card tag",
      why: "Without a card tag, links shared on X may show as plain text instead of a rich preview.",
      fix: ['Add <meta name="twitter:card" content="summary_large_image"> plus twitter:title/description/image (or rely on Open Graph fallbacks).'],
    },
  );

  seoCheck(
    "structured-data",
    "Structured data (JSON-LD)",
    6,
    hasJsonLd ? "pass" : "warn",
    hasJsonLd ? "JSON-LD structured data present" : "No JSON-LD structured data found",
    {
      title: "No structured data",
      why: "Structured data makes pages eligible for rich results (product price/availability, reviews, FAQs, breadcrumbs) that stand out and earn more clicks.",
      fix: [
        "Add JSON-LD for your page type: Organization/WebSite on the homepage, Product on product pages, Article on posts, FAQPage where relevant.",
        "Validate with Google's Rich Results Test before shipping.",
      ],
    },
  );

  const altCoverage = imgTags.length === 0 ? 1 : 1 - imgsNoAlt.length / imgTags.length;
  seoCheck(
    "image-alt",
    "Image alt text",
    8,
    imgTags.length === 0 ? "pass" : altCoverage === 1 ? "pass" : altCoverage >= 0.7 ? "warn" : "fail",
    imgTags.length === 0
      ? "No images on the page"
      : `${imgTags.length - imgsNoAlt.length} of ${imgTags.length} images have alt text`,
    {
      title: "Images missing alt text",
      evidence: imgsNoAlt
        .slice(0, 6)
        .map((t) => shortUrl(new URL(attr(t, "src") ?? "(no src)", finalUrl).toString())),
      why: "Alt text is how Google understands images (image search traffic) and how screen readers describe them. Missing alt loses both.",
      fix: [
        "Write short, descriptive alt text for every meaningful image (what it shows, with keywords only where natural).",
        "Use empty alt=\"\" only for purely decorative images.",
        "Name image files descriptively too (blue-running-shoes.webp, not IMG_2041.jpg).",
      ],
    },
  );

  if (imgTags.length > 0 && imgsNoDimensions.length > 0) {
    addIssue({
      id: "image-dimensions",
      category: "speed",
      title: "Images without width/height (layout shift risk)",
      impactPoints: scalePoints(Math.min(3, 1 + Math.floor(imgsNoDimensions.length / 4))),
      evidence: [
        `${imgsNoDimensions.length} of ${imgTags.length} images have no width/height attributes, so the browser cannot reserve space before they load.`,
      ],
      why: "Unreserved image space makes content jump as images load (cumulative layout shift) — a Core Web Vital that affects rankings and annoys visitors mid-tap.",
      fix: [
        "Add width and height attributes matching each image's aspect ratio (CSS can still scale it responsively).",
        "Or set aspect-ratio in CSS on image containers.",
      ],
    });
    deduct(scalePoints(Math.min(3, 1 + Math.floor(imgsNoDimensions.length / 4))));
  }

  seoCheck(
    "robots-txt",
    "robots.txt",
    5,
    robots.ok ? "pass" : "warn",
    robots.ok ? `Found at ${origin}/robots.txt` : "No robots.txt found",
    {
      title: "Missing robots.txt",
      why: "robots.txt guides crawlers to your sitemap and away from admin/checkout areas. Missing it wastes crawl budget and can expose utility pages.",
      fix: [
        "Create /robots.txt allowing public pages, disallowing admin/cart/checkout/search-result URLs.",
        "Add a Sitemap: line pointing to your sitemap.xml.",
      ],
    },
  );

  seoCheck(
    "sitemap",
    "XML sitemap",
    6,
    sitemap.ok ? "pass" : "warn",
    sitemap.ok
      ? `Found at ${sitemapFromRobots ?? `${origin}/sitemap.xml`}`
      : "No sitemap.xml found",
    {
      title: "Missing XML sitemap",
      why: "A sitemap helps Google discover every important page quickly, especially new products/posts and large catalogues.",
      fix: [
        "Generate /sitemap.xml listing all indexable URLs (most platforms do this automatically — check it is enabled).",
        "Reference it in robots.txt and submit it in Google Search Console.",
      ],
    },
  );

  seoCheck(
    "content-depth",
    "Content depth",
    6,
    wordCount >= 300 ? "pass" : wordCount >= 120 ? "warn" : "fail",
    `~${wordCount} words of visible text`,
    {
      title: "Thin page content",
      why: "Pages with very little text give Google little to rank and visitors little reason to trust or buy. Thin pages are a common cause of 'discovered but not indexed'.",
      fix: [
        "Add genuinely useful copy: what it is, who it is for, benefits, FAQs, and proof (reviews, specs, delivery/returns).",
        "Aim for at least 300 words on key landing/product pages; more for competitive topics.",
        "Do not pad with filler — cover the questions buyers actually ask.",
      ],
    },
  );

  seoCheck(
    "internal-links",
    "Internal linking",
    4,
    internalLinks >= 3 ? "pass" : internalLinks > 0 ? "warn" : "fail",
    `${internalLinks} internal links, ${externalLinks} external links`,
    {
      title: "Weak internal linking",
      why: "Internal links distribute ranking authority and help Google (and visitors) discover related pages. Orphan pages rarely rank.",
      fix: [
        "Link from this page to relevant collections, products, and guides with descriptive anchor text.",
        "Make sure important pages are reachable within 3 clicks from the homepage.",
      ],
    },
  );

  seoCheck(
    "favicon",
    "Favicon",
    2,
    favicon ? "pass" : "warn",
    favicon ? "Favicon declared" : "No favicon declared",
    {
      title: "Missing favicon",
      why: "The favicon appears in tabs, bookmarks, and Google mobile results — a small trust and click-through signal.",
      fix: ["Add a favicon (SVG or 32×32/180×180 PNG) and reference it with <link rel=\"icon\">."],
    },
  );

  const seoScore = seoPossible ? clampScore((seoEarned / seoPossible) * 100) : 0;
  const speedScore = clampScore(speed);

  issues.sort((a, b) => b.impactPoints - a.impactPoints);
  const resources = [...measured].sort((a, b) => (b.bytes ?? -1) - (a.bytes ?? -1));

  // Image inventory with thumbnails data + modeled download times.
  const network = DEVICE_NETWORK[device];
  const measuredByUrl = new Map(measured.map((r) => [r.url, r]));
  const images: ImageInfo[] = [];
  for (const tag of imgTags) {
    const srcset = attr(tag, "srcset");
    const rawSrc =
      attr(tag, "src") ?? (srcset ? srcset.split(",")[0]?.trim().split(/\s+/)[0] : null);
    if (!rawSrc || rawSrc.startsWith("data:")) continue;
    let abs: URL;
    try {
      abs = new URL(rawSrc, finalUrl);
      assertPublicHost(abs);
    } catch {
      continue;
    }
    const resource = measuredByUrl.get(abs.toString());
    const bytes = resource?.bytes ?? null;
    const formatMatch = abs.pathname.match(/\.([a-z0-9]+)$/i);
    const existingImage = images.find((img) => img.url === abs.toString());
    if (existingImage) {
      existingImage.count++;
      continue;
    }
    images.push({
      count: 1,
      url: abs.toString(),
      alt: attr(tag, "alt"),
      width: attr(tag, "width"),
      height: attr(tag, "height"),
      loading: attr(tag, "loading"),
      fetchPriority: attr(tag, "fetchpriority"),
      format: formatMatch ? (formatMatch[1] ?? "").toLowerCase() : "unknown",
      bytes,
      estDownloadMs: bytes !== null ? Math.round(bytes / network.bytesPerMs + network.rttMs) : null,
    });
  }
  // LCP element is in the first viewport: lazy-loaded images are normally
  // below the fold, so they are excluded unless marked fetchpriority=high.
  const lcpImage =
    images.find((img) => (img.fetchPriority ?? "").toLowerCase() === "high") ??
    [...images.slice(0, 6)]
      .filter((img) => img.bytes !== null && (img.loading ?? "").toLowerCase() !== "lazy")
      .sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0))[0] ??
    images.find((img) => (img.loading ?? "").toLowerCase() !== "lazy") ??
    null;

  // Modeled load times on this device profile's network.
  const transferMs = totalWeight / network.bytesPerMs;
  metrics.estLoadMs = Math.round(
    page.ttfbMs + transferMs + (metrics.requestCount * network.rttMs) / 6,
  );
  metrics.estLcpMs = lcpImage
    ? Math.round(
        page.ttfbMs +
          renderBlocking.reduce((sum, r) => sum + (r.bytes ?? 0), 0) / network.bytesPerMs +
          (lcpImage.bytes ?? 0) / network.bytesPerMs,
      )
    : null;

  const headingOutline = [...html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)]
    .map((m) => ({
      level: Number(m[1]),
      text: decodeEntities((m[2] ?? "").replace(/<[^>]+>/g, " ")).slice(0, 120),
    }))
    .filter((h) => h.text.length > 0)
    .slice(0, 40);
  const ogImageRaw = metaContent(html, "og:image", "property");
  let ogImage: string | null = null;
  if (ogImageRaw) {
    try {
      const abs = new URL(ogImageRaw, finalUrl);
      assertPublicHost(abs);
      ogImage = abs.toString();
    } catch {
      ogImage = null;
    }
  }

  return {
    inputUrl: input.toString(),
    finalUrl: page.finalUrl,
    checkedAt: new Date().toISOString(),
    speedScore,
    seoScore,
    metrics,
    issues,
    seoChecks,
    resources,
    images,
    lcpImage,
    seoDetail: { headings: headingOutline, ogImage },
  };
}

/**
 * Full check: measures the page separately as mobile and desktop (each with
 * its device user agent and network model), sharing resource-size probes
 * between profiles. Headline scores are the mobile profile, like Google.
 */
export async function runCheck(rawUrl: string): Promise<CheckResult> {
  const cache = new Map<string, { bytes: number | null; durationMs: number }>();
  const mobile = await measureOnce(rawUrl, "mobile", cache);
  const desktop = await measureOnce(rawUrl, "desktop", cache);
  const profileOf = (
    device: Device,
    result: Omit<CheckResult, "profiles">,
  ): DeviceProfile => ({
    device,
    speedScore: result.speedScore,
    metrics: result.metrics,
    issues: result.issues.filter((issue) => issue.category === "speed"),
    resources: result.resources,
    images: result.images,
    lcpImage: result.lcpImage,
  });
  return {
    ...mobile,
    profiles: {
      mobile: profileOf("mobile", mobile),
      desktop: profileOf("desktop", desktop),
    },
  };
}
