"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  Crown,
  Download,
  Gauge,
  Globe,
  History,
  Image as ImageIcon,
  Loader2,
  Monitor,
  Smartphone,
  Lock,
  Mail,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import { formatBytes, type CheckResult, type Issue } from "@/lib/engine";
import type { PageSpeedResult } from "@/lib/pagespeed";

interface HistoryEntry {
  url: string;
  speedScore: number;
  seoScore: number;
  at: string;
}

const STAGES = [
  "Fetching the page…",
  "Measuring server response time…",
  "Weighing scripts, styles and images…",
  "Auditing title, headings and meta tags…",
  "Checking robots.txt and sitemap…",
  "Scoring speed and SEO…",
];

function scoreColor(score: number): string {
  return score >= 90 ? "var(--good)" : score >= 50 ? "var(--warn)" : "var(--bad)";
}
function scoreWord(score: number): string {
  return score >= 90 ? "Excellent" : score >= 75 ? "Good" : score >= 50 ? "Needs work" : "Poor";
}
function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function SafeImg({ src, alt, className, style }: { src: string; alt: string; className?: string; style?: React.CSSProperties }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div className={`img-fallback ${className ?? ""}`} style={style} role="img" aria-label={alt}>
        Preview image could not be loaded from the checked site.
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} className={className} style={style} loading="lazy" onError={() => setFailed(true)} />
  );
}

function ScoreGauge({ score, label, icon }: { score: number; label: string; icon: ReactNode }) {
  const r = 54;
  const circumference = 2 * Math.PI * r;
  const [shown, setShown] = useState(0);
  useEffect(() => {
    setShown(0);
    const t = setTimeout(() => setShown(score), 60);
    return () => clearTimeout(t);
  }, [score]);
  const color = scoreColor(score);
  return (
    <div className="gauge">
      <div className="ring">
        <svg viewBox="0 0 128 128" role="img" aria-label={`${label} score ${score} out of 100`}>
          <circle cx="64" cy="64" r={r} fill="none" stroke="var(--border)" strokeWidth="10" />
          <circle
            cx="64"
            cy="64"
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="10"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference - (shown / 100) * circumference}
            style={{ transition: "stroke-dashoffset 1.1s cubic-bezier(0.22, 1, 0.36, 1)" }}
          />
        </svg>
        <div className="score">
          <b style={{ color }}>{score}</b>
          <span>/ 100</span>
        </div>
      </div>
      <div className="label">
        {icon}
        {label}
      </div>
      <span className="pill" style={{ color, background: `color-mix(in srgb, ${color} 14%, transparent)` }}>
        {scoreWord(score)}
      </span>
    </div>
  );
}

function ImpactBadge({ issue }: { issue: Issue }) {
  const color =
    issue.impact === "high" ? "var(--bad)" : issue.impact === "medium" ? "var(--warn)" : "var(--dim)";
  return (
    <span className="impact" style={{ color, background: `color-mix(in srgb, ${color} 13%, transparent)` }}>
      {issue.impact} · −{issue.impactPoints} pts
    </span>
  );
}

function Metric({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint: string;
  tone: "good" | "warn" | "bad" | "neutral";
}) {
  const color =
    tone === "good" ? "var(--good)" : tone === "warn" ? "var(--warn)" : tone === "bad" ? "var(--bad)" : "var(--dim)";
  return (
    <div className="metric">
      <div className="m-label">
        <span className="m-dot" style={{ background: color }} aria-hidden />
        {label}
      </div>
      <div className="m-value">{value}</div>
      <div className="m-hint">{hint}</div>
    </div>
  );
}

function buildMarkdownReport(result: CheckResult): string {
  const lines: string[] = [
    `# Speed & SEO Report — ${hostOf(result.finalUrl)}`,
    ``,
    `URL: ${result.finalUrl}`,
    `Checked: ${new Date(result.checkedAt).toLocaleString()}`,
    `Speed score: ${result.speedScore}/100 · SEO score: ${result.seoScore}/100`,
    `Server response (TTFB): ${result.metrics.ttfbMs} ms · Page weight: ${formatBytes(result.metrics.totalWeightBytes)} · Requests: ${result.metrics.requestCount}`,
    ``,
    `## Issues, highest impact first`,
  ];
  for (const issue of result.issues) {
    lines.push(
      ``,
      `### [${issue.category.toUpperCase()}] ${issue.title} (${issue.impact} impact, −${issue.impactPoints} pts)`,
      ``,
      `**What we found**`,
      ...issue.evidence.map((e) => `- ${e}`),
      ``,
      `**Why it matters**`,
      issue.why,
      ``,
      `**How to fix**`,
      ...issue.fix.map((f, i) => `${i + 1}. ${f}`),
    );
  }
  lines.push(``, `## Heaviest resources`, ``);
  for (const r of result.resources.slice(0, 15)) {
    lines.push(`- ${r.bytes !== null ? formatBytes(r.bytes) : "size unknown"} · ${r.type} · ${r.url}`);
  }
  lines.push(``, `Report by Shiviteq — https://shiviteq.co.in`);
  return lines.join("\n");
}

export default function Home() {
  const [url, setUrl] = useState("");
  const [urlError, setUrlError] = useState("");
  const [running, setRunning] = useState(false);
  const [stage, setStage] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState<CheckResult | null>(null);
  const [psi, setPsi] = useState<PageSpeedResult | null>(null);
  const [strategy, setStrategy] = useState<"mobile" | "desktop">("mobile");
  const [unlocked, setUnlocked] = useState(false);
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState("");
  const [leadSaved, setLeadSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("shiviteq-checker-history");
      if (saved) setHistory(JSON.parse(saved) as HistoryEntry[]);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (!running) return;
    setStage(0);
    setElapsed(0);
    const started = Date.now();
    const timer = setInterval(() => {
      setElapsed(Math.floor((Date.now() - started) / 1000));
      setStage(Math.min(STAGES.length - 1, Math.floor((Date.now() - started) / 1400)));
    }, 250);
    return () => clearInterval(timer);
  }, [running]);

  async function runCheck(value: string) {
    setRunning(true);
    setUrlError("");
    try {
      const res = await fetch("/api/check", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: value }),
      });
      const data = (await res.json()) as {
        result?: CheckResult;
        psi?: PageSpeedResult | null;
        error?: string;
      };
      if (!res.ok || !data.result) {
        throw new Error(data.error ?? "The check failed. Please try again.");
      }
      setResult(data.result);
      setPsi(data.psi ?? null);
      setStrategy("mobile");
      setUnlocked(false);
      setLeadSaved(false);
      setHistory((prev) => {
        const next = [
          {
            url: data.result!.finalUrl,
            speedScore: data.result!.speedScore,
            seoScore: data.result!.seoScore,
            at: new Date().toISOString(),
          },
          ...prev.filter((h) => h.url !== data.result!.finalUrl),
        ].slice(0, 10);
        try {
          localStorage.setItem("shiviteq-checker-history", JSON.stringify(next));
        } catch {
          /* ignore */
        }
        return next;
      });
      setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
    } catch (error) {
      setUrlError(error instanceof Error ? error.message : "The check failed. Please try again.");
    } finally {
      setRunning(false);
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const value = url.trim();
    if (!value) {
      setUrlError("Enter a website URL first — for example, yourstore.com");
      inputRef.current?.focus();
      return;
    }
    void runCheck(value);
  }

  async function submitLead(event: FormEvent) {
    event.preventDefault();
    if (!email.trim()) {
      setEmailError("Enter your email so we can send the Pro report details.");
      return;
    }
    try {
      const res = await fetch("/api/lead", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: email.trim(), url: result?.finalUrl ?? url.trim() }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not save that email.");
      setLeadSaved(true);
      setEmailError("");
    } catch (error) {
      setEmailError(error instanceof Error ? error.message : "Could not save that email. Try again.");
    }
  }

  function downloadReport() {
    if (!result) return;
    const blob = new Blob([buildMarkdownReport(result)], { type: "text/markdown" });
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = objectUrl;
    a.download = `shiviteq-speed-seo-report-${hostOf(result.finalUrl)}.md`;
    a.click();
    URL.revokeObjectURL(objectUrl);
  }

  async function copySummary() {
    if (!result) return;
    const high = result.issues.filter((i) => i.impact === "high").length;
    const text = `${hostOf(result.finalUrl)} — Speed ${result.speedScore}/100, SEO ${result.seoScore}/100. TTFB ${result.metrics.ttfbMs}ms, page weight ${formatBytes(result.metrics.totalWeightBytes)}, ${result.issues.length} issues found (${high} high impact). Checked with Shiviteq Speed & SEO Checker.`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  const psiStrategy = psi ? (psi[strategy] ?? psi.mobile ?? psi.desktop) : null;
  const googlePrimary =
    psiStrategy !== null &&
    psiStrategy.scores.performance !== null &&
    psiStrategy.scores.seo !== null;
  const profile = result ? result.profiles[strategy] : null;
  const speedIssues = profile?.issues ?? result?.issues.filter((i) => i.category === "speed") ?? [];
  const seoIssues = result?.issues.filter((i) => i.category === "seo") ?? [];
  const visibleIssues = [...speedIssues, ...seoIssues];
  const highCount = visibleIssues.filter((i) => i.impact === "high").length;
  const m = profile?.metrics ?? result?.metrics;

  return (
    <>
      <header className="brandbar">
        <div className="wrap">
          <a href="https://shiviteq.co.in" target="_blank" rel="noreferrer" aria-label="Shiviteq website">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/shiviteq-logo.png" alt="Shiviteq" />
          </a>
          <a className="site" href="https://shiviteq.co.in" target="_blank" rel="noreferrer">
            shiviteq.co.in <ArrowRight size={16} aria-hidden />
          </a>
        </div>
      </header>

      <section className="hero">
        <div className="wrap">
          <p className="kicker">
            <Gauge size={16} aria-hidden /> SPEED &amp; SEO CHECKER
          </p>
          <h1>How fast is your website — and can Google find it?</h1>
          <p className="sub">
            Enter any URL for a free speed score and SEO score, measured live from the real page. The Pro
            report then shows exactly what is impacting your site and how to fix every issue, step by step.
          </p>
          <form className="check-form" onSubmit={onSubmit} noValidate>
            <label htmlFor="site-url">Website URL</label>
            <div className="check-row">
              <div className="input-shell">
                <Globe size={20} aria-hidden />
                <input
                  ref={inputRef}
                  id="site-url"
                  type="text"
                  inputMode="url"
                  autoComplete="url"
                  autoCapitalize="off"
                  spellCheck={false}
                  placeholder="yourstore.com"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  aria-invalid={urlError ? true : undefined}
                />
              </div>
              <button type="submit" className="btn-lime" disabled={running}>
                {running ? (
                  <>
                    <Loader2 size={20} className="spin" aria-hidden /> Checking…
                  </>
                ) : (
                  <>
                    <Zap size={20} aria-hidden /> Check my site — free
                  </>
                )}
              </button>
            </div>
            {urlError && (
              <p className="form-error" role="alert">
                <AlertTriangle size={16} aria-hidden /> {urlError}
              </p>
            )}
            {running && (
              <p className="stage" role="status">
                <span className="dot" aria-hidden /> {STAGES[stage]}{" "}
                <span className="mono" style={{ color: "#94a3b8" }}>
                  {elapsed}s
                </span>
              </p>
            )}
          </form>
          <div className="hero-points">
            <span>
              <Check size={16} className="ok" aria-hidden /> Free scores, no sign-up
            </span>
            <span>
              <Check size={16} className="ok" aria-hidden /> Measured live from your real page
            </span>
            <button
              type="button"
              className="link-btn"
              disabled={running}
              onClick={() => {
                setUrl("shiviteq.co.in");
                void runCheck("shiviteq.co.in");
              }}
            >
              Try it on shiviteq.co.in
            </button>
          </div>
        </div>
      </section>

      <main>
        <div className="wrap">
          <div ref={resultsRef} style={{ scrollMarginTop: 16 }}>
            {result && m ? (
              <section aria-label="Check results" className="results rise" key={result.checkedAt}>
                <div className="card">
                  <div className="result-head">
                    <div style={{ minWidth: 0 }}>
                      <h2>{hostOf(result.finalUrl)}</h2>
                      <p className="muted small truncate" style={{ margin: "2px 0 0" }}>
                        {result.finalUrl}
                      </p>
                      <p className="muted" style={{ fontSize: 12, margin: "2px 0 0" }}>
                        Checked {new Date(result.checkedAt).toLocaleString()} · HTTP {m.statusCode}
                        {m.redirectCount > 0 &&
                          ` · ${m.redirectCount} redirect${m.redirectCount > 1 ? "s" : ""}`}
                      </p>
                    </div>
                    <div className="btn-row">
                      <button type="button" className="btn-ghost" onClick={() => void copySummary()}>
                        {copied ? (
                          <Check size={16} style={{ color: "var(--good)" }} aria-hidden />
                        ) : (
                          <Copy size={16} aria-hidden />
                        )}
                        {copied ? "Copied" : "Copy summary"}
                      </button>
                      <button
                        type="button"
                        className="btn-ghost"
                        disabled={running}
                        onClick={() => void runCheck(result.finalUrl)}
                      >
                        <RefreshCw size={16} className={running ? "spin" : undefined} aria-hidden /> Re-check
                      </button>
                    </div>
                  </div>

                  <p className="muted" style={{ textAlign: "center", fontSize: 12, fontWeight: 500, letterSpacing: "0.04em", margin: "24px 0 0" }}>
                    {googlePrimary
                      ? `GOOGLE PAGESPEED (LIGHTHOUSE) — ${psiStrategy.strategy.toUpperCase()}`
                      : "SHIVITEQ ESTIMATE — CALCULATED FROM THE LIVE MEASUREMENTS BELOW, CALIBRATED AGAINST GOOGLE PAGESPEED"}
                  </p>
                  <div className="strategy-toggle" role="group" aria-label="Device">
                    {(["mobile", "desktop"] as const).map((option) => (
                      <button
                        key={option}
                        type="button"
                        aria-pressed={strategy === option}
                        className={strategy === option ? "active" : undefined}
                        onClick={() => setStrategy(option)}
                      >
                        {option === "mobile" ? <Smartphone size={15} aria-hidden /> : <Monitor size={15} aria-hidden />}{" "}
                        {option === "mobile" ? "Mobile" : "Desktop"}{" "}
                        <span className="mono" style={{ fontSize: 12, opacity: 0.85 }}>
                          {result.profiles[option].speedScore}
                        </span>
                      </button>
                    ))}
                  </div>
                  <div className="gauges" style={{ marginTop: 12 }}>
                    <ScoreGauge
                      score={googlePrimary ? (psiStrategy.scores.performance as number) : (profile?.speedScore ?? result.speedScore)}
                      label={googlePrimary ? "Performance" : "Speed score (estimate)"}
                      icon={<Zap size={16} style={{ color: "var(--accent)" }} aria-hidden />}
                    />
                    <ScoreGauge
                      score={googlePrimary ? (psiStrategy.scores.seo as number) : result.seoScore}
                      label="SEO score"
                      icon={<Search size={16} style={{ color: "var(--accent)" }} aria-hidden />}
                    />
                  </div>
                  {googlePrimary ? (
                    <p className="muted small" style={{ textAlign: "center", margin: "12px 0 0" }}>
                      Shiviteq estimate for comparison: Speed {profile?.speedScore ?? result.speedScore} · SEO {result.seoScore}
                    </p>
                  ) : (
                    <p className="muted small" style={{ textAlign: "center", margin: "12px 0 0" }}>
                      Google PageSpeed is not connected yet — these are Shiviteq estimates from live
                      measurements. Add a free PAGESPEED_API_KEY to show official Lighthouse scores.
                    </p>
                  )}

                  <p className="verdict">
                    {result.issues.length === 0
                      ? "No significant issues found — this page is in great shape."
                      : `Found ${visibleIssues.length} issue${visibleIssues.length !== 1 ? "s" : ""} (${highCount} high impact): ${speedIssues.length} affecting ${strategy} speed, ${seoIssues.length} affecting SEO. The free list below names them; the Pro report shows the exact cause and fix for each.`}
                  </p>

                  <div className="metrics">
                    <Metric
                      label="Server response (TTFB)"
                      value={`${m.ttfbMs} ms`}
                      hint={m.ttfbMs <= 400 ? "Fast — good" : m.ttfbMs <= 1000 ? "Room to improve" : "Slow — fix first"}
                      tone={m.ttfbMs <= 400 ? "good" : m.ttfbMs <= 1000 ? "warn" : "bad"}
                    />
                    <Metric
                      label="Page weight"
                      value={formatBytes(m.totalWeightBytes)}
                      hint={m.unmeasuredResources > 0 ? `+ ${m.unmeasuredResources} unsized resources` : "HTML + measured resources"}
                      tone={m.totalWeightBytes <= 1_000_000 ? "good" : m.totalWeightBytes <= 2_500_000 ? "warn" : "bad"}
                    />
                    <Metric
                      label="Requests"
                      value={String(m.requestCount)}
                      hint={`${m.scriptCount} scripts · ${m.styleCount} styles · ${m.imageCount} images`}
                      tone={m.requestCount <= 30 ? "good" : m.requestCount <= 70 ? "warn" : "bad"}
                    />
                    <Metric
                      label="HTML size"
                      value={formatBytes(m.htmlBytes)}
                      hint={`Downloaded in ${m.htmlDownloadMs} ms`}
                      tone={m.htmlBytes <= 100_000 ? "good" : m.htmlBytes <= 250_000 ? "warn" : "bad"}
                    />
                    <Metric
                      label="Compression"
                      value={m.compression ?? "None"}
                      hint={m.compression ? "Brotli/gzip active" : "HTML sent uncompressed"}
                      tone={m.compression ? "good" : "bad"}
                    />
                    <Metric
                      label="HTTPS"
                      value={m.https ? "Secure" : "Not secure"}
                      hint={m.https ? "TLS certificate active" : "Plain HTTP — urgent fix"}
                      tone={m.https ? "good" : "bad"}
                    />
                    <Metric
                      label="Render-blocking"
                      value={String(m.renderBlockingCount)}
                      hint="CSS/JS blocking first paint"
                      tone={m.renderBlockingCount <= 3 ? "good" : m.renderBlockingCount <= 6 ? "warn" : "bad"}
                    />
                    <Metric
                      label="Third-party domains"
                      value={String(m.thirdPartyDomains.length)}
                      hint={
                        m.thirdPartyDomains.length
                          ? m.thirdPartyDomains.slice(0, 2).join(", ") + (m.thirdPartyDomains.length > 2 ? "…" : "")
                          : "No external resources"
                      }
                      tone={m.thirdPartyDomains.length <= 3 ? "good" : m.thirdPartyDomains.length <= 6 ? "warn" : "bad"}
                    />
                    <Metric
                      label={`Est. load time (${strategy})`}
                      value={`${(m.estLoadMs / 1000).toFixed(1)}s`}
                      hint={strategy === "mobile" ? "Modeled on throttled 4G" : "Modeled on broadband"}
                      tone={m.estLoadMs <= 3000 ? "good" : m.estLoadMs <= 6000 ? "warn" : "bad"}
                    />
                    <Metric
                      label={`Est. LCP (${strategy})`}
                      value={m.estLcpMs !== null ? `${(m.estLcpMs / 1000).toFixed(1)}s` : "—"}
                      hint="Modeled largest content paint"
                      tone={m.estLcpMs === null ? "neutral" : m.estLcpMs <= 2500 ? "good" : m.estLcpMs <= 4000 ? "warn" : "bad"}
                    />
                  </div>

                  <AdvancedSections result={result} strategy={strategy} psiStrategy={psiStrategy} />

                  {psiStrategy && (
                    <div className="psi" aria-label="Google PageSpeed Lighthouse details">
                      <h3>Google PageSpeed (Lighthouse, {psiStrategy.strategy})</h3>
                      <div className="psi-scores">
                        {(
                          [
                            ["Performance", psiStrategy.scores.performance],
                            ["SEO", psiStrategy.scores.seo],
                            ["Accessibility", psiStrategy.scores.accessibility],
                            ["Best practices", psiStrategy.scores.bestPractices],
                          ] as [string, number | null][]
                        ).map(([label, value]) => (
                          <div className="psi-score" key={label}>
                            <b style={{ color: value !== null ? scoreColor(value) : "var(--dim)" }}>
                              {value ?? "—"}
                            </b>
                            <span>{label}</span>
                          </div>
                        ))}
                      </div>
                      {psiStrategy.metrics.length > 0 && (
                        <div className="psi-metrics">
                          {psiStrategy.metrics.map((metric) => (
                            <div key={metric.label}>
                              <span>{metric.label}</span>
                              <b className="mono">{metric.value}</b>
                            </div>
                          ))}
                        </div>
                      )}
                      {psiStrategy.opportunities.length > 0 && (
                        <>
                          <h4 className="psi-subhead">Opportunities — exact estimated savings</h4>
                          <ul className="psi-audits">
                            {psiStrategy.opportunities.map((audit) => (
                              <li key={audit.id}>
                                <span style={{ minWidth: 0 }}>
                                  <span style={{ fontWeight: 500 }}>{audit.title}</span>
                                  {audit.displayValue && (
                                    <span className="muted small" style={{ display: "block" }}>
                                      {audit.displayValue}
                                    </span>
                                  )}
                                </span>
                                <span className="savings">
                                  {audit.savingsMs !== null && <>−{(audit.savingsMs / 1000).toFixed(2)}s</>}
                                  {audit.savingsMs !== null && audit.savingsBytes !== null && " · "}
                                  {audit.savingsBytes !== null && <>−{formatBytes(audit.savingsBytes)}</>}
                                </span>
                              </li>
                            ))}
                          </ul>
                          <p className="muted small" style={{ margin: "8px 0 0" }}>
                            Step-by-step fixes for these are in the Pro detailed report below.
                          </p>
                        </>
                      )}
                      {psiStrategy.diagnostics.length > 0 && (
                        <>
                          <h4 className="psi-subhead">Diagnostics</h4>
                          <ul className="psi-audits">
                            {psiStrategy.diagnostics.map((audit) => (
                              <li key={audit.id}>
                                <span style={{ fontWeight: 500 }}>{audit.title}</span>
                                {audit.displayValue && <span className="mono small muted">{audit.displayValue}</span>}
                              </li>
                            ))}
                          </ul>
                        </>
                      )}
                    </div>
                  )}

                  {!psi && hostOf(result.finalUrl) === "shiviteq.co.in" && (
                    <div className="psi" aria-label="Accuracy check versus Google PageSpeed">
                      <h3>Accuracy check vs Google PageSpeed</h3>
                      <p className="muted small" style={{ margin: "4px 0 0", lineHeight: 1.55 }}>
                        Google PageSpeed Insights for shiviteq.co.in, checked 23 Dec 2026: mobile Performance{" "}
                        <b>94</b>, SEO <b>100</b> (FCP 1.8s · LCP 2.9s · CLS 0 · TBT 0ms); desktop{" "}
                        <b>100 / 100</b>. This check's Shiviteq estimate: Speed <b>{result.profiles.mobile.speedScore}</b> (
                        {result.speedScore - 94 >= 0 ? "+" : ""}
                        {result.speedScore - 94} vs Google mobile), SEO <b>{result.seoScore}</b> (
                        {result.seoScore - 100 >= 0 ? "+" : ""}
                        {result.seoScore - 100}). Google runs a lab test from its own servers; this checker
                        measures the live page from its server, so small differences are expected.
                      </p>
                    </div>
                  )}
                </div>

                {result.issues.length > 0 && (
                  <div className="grid-2">
                    <IssueList
                      title="Speed issues"
                      icon={<Zap size={20} style={{ color: "var(--accent)" }} aria-hidden />}
                      issues={speedIssues}
                    />
                    <IssueList
                      title="SEO issues"
                      icon={<Search size={20} style={{ color: "var(--accent)" }} aria-hidden />}
                      issues={seoIssues}
                    />
                  </div>
                )}

                <section aria-label="SEO checklist" className="card" style={{ marginTop: 24 }}>
                  <h3 className="section">
                    <ShieldCheck size={20} style={{ color: "var(--accent)" }} aria-hidden /> SEO checklist
                  </h3>
                  <p className="muted small" style={{ margin: "6px 0 0" }}>
                    {result.seoChecks.filter((c) => c.status === "pass").length} of {result.seoChecks.length}{" "}
                    checks passing · ~{m.wordCount} words · {m.internalLinks} internal links
                  </p>
                  <ul className="checklist">
                    {result.seoChecks.map((c) => (
                      <li key={c.id}>
                        <span
                          className="status-dot"
                          style={{
                            background: `color-mix(in srgb, ${c.status === "pass" ? "var(--good)" : c.status === "warn" ? "var(--warn)" : "var(--bad)"} 15%, transparent)`,
                          }}
                        >
                          {c.status === "pass" ? (
                            <Check size={14} style={{ color: "var(--good)" }} aria-hidden />
                          ) : c.status === "warn" ? (
                            <AlertTriangle size={14} style={{ color: "var(--warn)" }} aria-hidden />
                          ) : (
                            <X size={14} style={{ color: "var(--bad)" }} aria-hidden />
                          )}
                        </span>
                        <span style={{ minWidth: 0 }}>
                          <span style={{ fontWeight: 500 }}>{c.label}</span>
                          <span className="detail" title={c.detail}>
                            {c.detail}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>

                <section id="pro-report" aria-label="Pro detailed report" className="pro">
                  <div className="pro-head">
                    <div>
                      <h3>
                        <Crown size={20} style={{ color: "var(--lime-bright)" }} aria-hidden /> Pro detailed report
                      </h3>
                      <p className="pro-sub">
                        Exactly what is impacting {hostOf(result.finalUrl)} — the specific files, tags and values
                        we measured — and the step-by-step fix for every issue, in priority order.
                      </p>
                    </div>
                    {unlocked && (
                      <button type="button" className="btn-download" onClick={downloadReport}>
                        <Download size={16} aria-hidden /> Download report
                      </button>
                    )}
                  </div>

                  {!unlocked ? (
                    <>
                      <ul className="pro-features">
                        {[
                          "Exact evidence: the heaviest files, missing tags, real values",
                          "Why each issue hurts speed or rankings",
                          "Step-by-step fix instructions you can hand to a developer",
                          "Prioritised action plan + downloadable report",
                        ].map((line) => (
                          <li key={line}>
                            <Sparkles size={16} style={{ color: "var(--lime-bright)", flexShrink: 0, marginTop: 2 }} aria-hidden />
                            {line}
                          </li>
                        ))}
                      </ul>
                      {leadSaved ? (
                        <p className="saved-note" role="status">
                          <Check size={16} style={{ color: "var(--lime-bright)" }} aria-hidden />
                          Saved — Shiviteq will email you about the Pro report for {hostOf(result.finalUrl)}.
                        </p>
                      ) : (
                        <form className="lead-form" onSubmit={(e) => void submitLead(e)} noValidate>
                          <label htmlFor="lead-email">Email for Pro report details</label>
                          <div className="lead-row">
                            <div className="input-shell">
                              <Mail size={20} aria-hidden />
                              <input
                                id="lead-email"
                                type="email"
                                autoComplete="email"
                                placeholder="you@company.com"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                aria-invalid={emailError ? true : undefined}
                              />
                            </div>
                            <button type="submit" className="btn-lime">
                              <Crown size={18} aria-hidden /> Get Pro report
                            </button>
                          </div>
                          {emailError && (
                            <p className="form-error" role="alert">
                              {emailError}
                            </p>
                          )}
                        </form>
                      )}
                      <button type="button" className="link-btn preview-link" onClick={() => setUnlocked(true)}>
                        <Lock size={16} aria-hidden /> Preview the full Pro report now (demo — payment not connected yet)
                      </button>
                    </>
                  ) : (
                    <DetailedReport result={result} psi={psiStrategy} device={strategy} />
                  )}
                </section>
              </section>
            ) : (
              <section aria-label="What you get" className="features">
                {[
                  {
                    icon: <Gauge size={24} className="accent-icon" aria-hidden />,
                    title: "Free speed + SEO scores",
                    body: "Live measurement of server response, page weight, requests, and 18 on-page SEO checks — in seconds, no sign-up.",
                  },
                  {
                    icon: <Search size={24} className="accent-icon" aria-hidden />,
                    title: "Exact impact, named",
                    body: "Not generic advice: the specific heavy files, missing tags and slow responses found on your page, ranked by impact.",
                  },
                  {
                    icon: <Wrench size={24} className="accent-icon" aria-hidden />,
                    title: "Step-by-step fixes",
                    body: "The Pro report turns every issue into clear fix steps you or your developer can follow, plus a downloadable report.",
                  },
                ].map((card) => (
                  <div className="card" key={card.title}>
                    {card.icon}
                    <h2>{card.title}</h2>
                    <p>{card.body}</p>
                  </div>
                ))}
              </section>
            )}
          </div>

          <section aria-label="Free and Pro plans" className="plans">
            <h2>Free check. Pro answers.</h2>
            <div className="plan-grid">
              <div className="card plan-free">
                <h3>Free</h3>
                <p className="muted small" style={{ margin: "4px 0 0" }}>
                  For a quick health check, like PageSpeed.
                </p>
                <ul>
                  {["Speed score + SEO score", "Server response, page weight, requests", "18-point SEO checklist", "Issue list ranked by impact"].map(
                    (line) => (
                      <li key={line}>
                        <Check size={16} style={{ color: "var(--good)", flexShrink: 0, marginTop: 2 }} aria-hidden />
                        {line}
                      </li>
                    ),
                  )}
                </ul>
                <button
                  type="button"
                  className="plan-cta plan-cta-ghost"
                  onClick={() => {
                    window.scrollTo({ top: 0, behavior: "smooth" });
                    setTimeout(() => inputRef.current?.focus(), 350);
                  }}
                >
                  Run a free check
                </button>
              </div>
              <div className="plan-pro">
                <h3>
                  <Crown size={20} style={{ color: "var(--lime-bright)" }} aria-hidden /> Pro detailed report
                </h3>
                <p className="small" style={{ color: "#cbd5e1", margin: "4px 0 0" }}>
                  For owners who want the fix, not just the score.
                </p>
                <ul>
                  {[
                    "Everything in Free",
                    "Exact evidence for every issue — files, tags, values",
                    "Why it matters + step-by-step fix instructions",
                    "Heaviest-resources breakdown",
                    "Prioritised action plan + downloadable report",
                  ].map((line) => (
                    <li key={line}>
                      <Check size={16} style={{ color: "var(--lime-bright)", flexShrink: 0, marginTop: 2 }} aria-hidden />
                      {line}
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  className="plan-cta plan-cta-lime"
                  onClick={() => {
                    if (result) {
                      document.getElementById("pro-report")?.scrollIntoView({ behavior: "smooth" });
                    } else {
                      window.scrollTo({ top: 0, behavior: "smooth" });
                      setTimeout(() => inputRef.current?.focus(), 350);
                    }
                  }}
                >
                  {result ? "See my Pro report" : "Check a site to unlock Pro"}
                </button>
              </div>
            </div>
          </section>

          {history.length > 0 && (
            <section aria-label="Past checks" className="history">
              <h2>
                <History size={20} style={{ color: "var(--accent)" }} aria-hidden /> Past checks
              </h2>
              <ul className="history-list">
                {history.map((entry) => (
                  <li key={entry.url + entry.at}>
                    <button
                      type="button"
                      className="open"
                      aria-label={`Re-check ${hostOf(entry.url)}`}
                      onClick={() => {
                        setUrl(entry.url);
                        void runCheck(entry.url);
                      }}
                    >
                      <span className="host">{hostOf(entry.url)}</span>
                      <span className="when">{new Date(entry.at).toLocaleString()}</span>
                    </button>
                    <span className="mono small" style={{ whiteSpace: "nowrap" }}>
                      <b style={{ color: scoreColor(entry.speedScore) }}>{entry.speedScore}</b>
                      <span className="muted"> speed · </span>
                      <b style={{ color: scoreColor(entry.seoScore) }}>{entry.seoScore}</b>
                      <span className="muted"> SEO</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <footer className="site">
            <p style={{ margin: 0 }}>
              <strong style={{ color: "var(--text)" }}>How scores work:</strong> every check fetches the live page,
              measures server response time, HTML and resource sizes, and audits on-page SEO signals plus
              robots.txt and sitemap. When a Google PageSpeed API key is configured, official Lighthouse scores
              (mobile + desktop) are the primary result. Otherwise scores are a Shiviteq estimate calculated
              from the live measurements with the exact deductions shown in the Pro report, calibrated against
              Google PageSpeed benchmarks in Dec 2026; response times vary with network distance.
            </p>
            <p>
              Built by{" "}
              <a href="https://shiviteq.co.in" target="_blank" rel="noreferrer">
                Shiviteq
              </a>{" "}
              · shiviteq.co.in — websites &amp; Shopify apps that help merchants sell smarter.
            </p>
          </footer>
        </div>
      </main>
    </>
  );
}

function IssueList({ title, icon, issues }: { title: string; icon: ReactNode; issues: Issue[] }) {
  return (
    <section aria-label={title} className="card">
      <h3 className="section">
        {icon} {title} <span className="count-chip">{issues.length}</span>
      </h3>
      {issues.length === 0 ? (
        <p className="muted small" style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 12 }}>
          <Check size={16} style={{ color: "var(--good)" }} aria-hidden /> No issues found here.
        </p>
      ) : (
        <ul className="issue-list">
          {issues.map((issue) => (
            <li key={issue.id}>
              <span style={{ minWidth: 0 }}>
                <span className="t">{issue.title}</span>
                <span className="lock-note">
                  <Lock size={12} aria-hidden /> Exact cause + fix in Pro report
                </span>
              </span>
              <ImpactBadge issue={issue} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DetailedIssueCard({ issue, defaultOpen }: { issue: Issue; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="detail-card">
      <button type="button" className="detail-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span style={{ minWidth: 0 }}>
          <span className="cat-chip">{issue.category}</span>
          {issue.title}
        </span>
        <span style={{ display: "flex", gap: 8, alignItems: "center", flexShrink: 0 }}>
          <ImpactBadge issue={issue} />
          <ChevronDown
            size={16}
            aria-hidden
            style={{ color: "#cbd5e1", transform: open ? "rotate(180deg)" : undefined, transition: "transform 0.2s" }}
          />
        </span>
      </button>
      {open && (
        <div className="detail-body">
          <div>
            <h5>Exactly what we found</h5>
            <ul className="evidence">
              {issue.evidence.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          </div>
          <div>
            <h5>Why it matters</h5>
            <p>{issue.why}</p>
          </div>
          <div>
            <h5>How to fix it</h5>
            <ol className="fix-steps">
              {issue.fix.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </div>
  );
}

function DetailedReport({
  result,
  psi,
  device,
}: {
  result: CheckResult;
  psi: PageSpeedResult["mobile"];
  device: "mobile" | "desktop";
}) {
  const allIssues = [
    ...result.profiles[device].issues,
    ...result.issues.filter((i) => i.category === "seo"),
  ].sort((a, b) => b.impactPoints - a.impactPoints);
  const top = allIssues.slice(0, 5);
  return (
    <div>
      {top.length > 0 && (
        <div className="action-plan">
          <h4>
            <Wrench size={16} style={{ color: "var(--lime-bright)" }} aria-hidden /> Fix these first — your action
            plan
          </h4>
          <ol>
            {top.map((issue, i) => (
              <li key={issue.id}>
                <span className="step-num">{i + 1}</span>
                <span>
                  {issue.title}{" "}
                  <span className="mono" style={{ fontSize: 12, color: "#94a3b8" }}>
                    ({issue.category}, −{issue.impactPoints} pts)
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
      <div className="detail-list">
        {allIssues.map((issue, i) => (
          <DetailedIssueCard key={issue.id} issue={issue} defaultOpen={i === 0} />
        ))}
        {allIssues.length === 0 && (
          <p className="small" style={{ display: "flex", gap: 8, alignItems: "center", color: "#e2e8f0" }}>
            <Check size={16} style={{ color: "var(--lime-bright)" }} aria-hidden /> No issues to fix — this page
            passed every check.
          </p>
        )}
      </div>
      {psi && (psi.opportunities.length > 0 || psi.diagnostics.length > 0) && (
        <div className="resources">
          <h4>Google PageSpeed fixes ({psi.strategy}) — exact impact and how to solve</h4>
          <div className="detail-list" style={{ marginTop: 10 }}>
            {[...psi.opportunities, ...psi.diagnostics].map((audit) => (
              <div className="detail-card" key={audit.id}>
                <div className="detail-body" style={{ paddingTop: 14 }}>
                  <div>
                    <h5>
                      {audit.title}
                      {(audit.savingsMs !== null || audit.savingsBytes !== null) && (
                        <span className="mono" style={{ color: "#fcd34d", fontWeight: 600 }}>
                          {" "}
                          — save{" "}
                          {audit.savingsMs !== null && `${(audit.savingsMs / 1000).toFixed(2)}s`}
                          {audit.savingsMs !== null && audit.savingsBytes !== null && " · "}
                          {audit.savingsBytes !== null && formatBytes(audit.savingsBytes)}
                        </span>
                      )}
                    </h5>
                    {audit.displayValue && <p>{audit.displayValue}</p>}
                    {audit.description && <p>{audit.description}</p>}
                  </div>
                  {audit.fix.length > 0 && (
                    <div>
                      <h5>How to fix it</h5>
                      <ol className="fix-steps">
                        {audit.fix.map((step, i) => (
                          <li key={i}>{step}</li>
                        ))}
                      </ol>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {result.profiles[device].resources.length > 0 && (
        <div className="resources">
          <h4>Heaviest resources on the page</h4>
          <ul className="resource-list">
            {result.profiles[device].resources.slice(0, 12).map((r) => (
              <li key={r.url}>
                <span className="size">{r.bytes !== null ? formatBytes(r.bytes) : "unknown"}</span>
                <span className="cat-chip" style={{ marginRight: 0 }}>
                  {r.type}
                </span>
                <span className="rurl" title={r.url}>
                  {r.url}
                </span>
                {r.renderBlocking && <span className="tag tag-blocking">blocking</span>}
                {r.thirdParty && <span className="tag tag-third">3rd-party</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="small" style={{ color: "#94a3b8", marginTop: 20 }}>
        Demo preview unlocked — in production this report opens after payment. Want Shiviteq to fix these issues
        for you? Visit{" "}
        <a href="https://shiviteq.co.in" target="_blank" rel="noreferrer" style={{ color: "#7dd3fc", fontWeight: 500 }}>
          shiviteq.co.in
        </a>
        .
      </p>
    </div>
  );
}

function modeledMs(bytes: number | null, durationMs: number, device: "mobile" | "desktop"): number {
  if (bytes === null) return durationMs;
  return Math.round(bytes / (device === "mobile" ? 200 : 1250) + (device === "mobile" ? 150 : 40));
}

function AdvancedSections({
  result,
  strategy,
  psiStrategy,
}: {
  result: CheckResult;
  strategy: "mobile" | "desktop";
  psiStrategy: PageSpeedResult["mobile"];
}) {
  const [filter, setFilter] = useState<"all" | "image" | "script" | "style" | "font" | "other">("all");
  const profile = result.profiles[strategy];
  const resources = [...profile.resources].sort((a, b) => a.order - b.order);
  const filtered = filter === "all" ? resources : resources.filter((r) => r.type === filter);
  const maxMs = Math.max(1, ...filtered.map((r) => modeledMs(r.bytes, r.durationMs, strategy)));
  const images = profile.images;
  const lcp = profile.lcpImage;
  const screenshot = psiStrategy?.screenshot ?? null;
  const previewImage = screenshot ?? result.seoDetail.ogImage;
  const typeColor: Record<string, string> = {
    image: "#a3e635",
    script: "#fbbf24",
    style: "#38bdf8",
    font: "#c084fc",
    other: "#94a3b8",
  };

  return (
    <>
      {(previewImage || lcp) && (
        <div className={`grid-2${previewImage && lcp ? "" : " single"}`}>
          {previewImage && (
            <div className="card preview-card">
              <SafeImg
                src={previewImage}
                alt={
                  screenshot
                    ? `Google Lighthouse screenshot of ${hostOf(result.finalUrl)} on ${strategy}`
                    : `Social preview image of ${hostOf(result.finalUrl)}`
                }
              />
              <p className="muted small" style={{ padding: "12px 16px", margin: 0 }}>
                {screenshot
                  ? `Google Lighthouse final screenshot (${strategy})`
                  : "Page preview image (og:image — connect Google PageSpeed for a real screenshot)"}
              </p>
            </div>
          )}
          {lcp && (
            <section aria-label="Likely LCP image" className="card">
              <h3 className="section">
                <ImageIcon size={20} style={{ color: "var(--accent)" }} aria-hidden /> Likely LCP image ({strategy})
              </h3>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 16, marginTop: 12 }}>
                <SafeImg
                  src={lcp.url}
                  alt={lcp.alt ?? "Likely largest contentful paint image"}
                  style={{ width: 96, height: 96, minHeight: 96, objectFit: "contain", borderRadius: 12, background: "var(--surface-2)", flexShrink: 0 }}
                />
                <div style={{ minWidth: 0, flex: "1 1 200px", fontSize: 14 }}>
                  <p className="mono" style={{ fontSize: 12, margin: 0, overflowWrap: "anywhere" }} title={lcp.url}>
                    {lcp.url}
                  </p>
                  <p className="mono" style={{ margin: "6px 0 0" }}>
                    {lcp.bytes !== null ? formatBytes(lcp.bytes) : "size unknown"} · {lcp.format.toUpperCase()}
                    {lcp.estDownloadMs !== null && <> · ~{lcp.estDownloadMs}ms on {strategy}</>}
                  </p>
                  <ul className="muted" style={{ margin: "8px 0 0", paddingLeft: 16, fontSize: 12, display: "grid", gap: 4 }}>
                    {(lcp.bytes ?? 0) > 300_000 && <li>Oversized for a hero image — compress/resize it.</li>}
                    {["png", "jpg", "jpeg"].includes(lcp.format) && <li>Legacy format — WebP/AVIF would load faster.</li>}
                    {(lcp.loading ?? "").toLowerCase() === "lazy" && <li>Lazy-loaded LCP image delays largest paint.</li>}
                    {(!lcp.width || !lcp.height) && <li>No width/height — layout shift risk.</li>}
                    {psiStrategy?.lcpElement?.url && <li>Google identified LCP element: {psiStrategy.lcpElement.url}</li>}
                  </ul>
                </div>
              </div>
            </section>
          )}
        </div>
      )}

      {resources.length > 0 && (
        <section aria-label="Resource waterfall" className="card" style={{ marginTop: 24 }}>
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
            <h3 className="section">Resource waterfall ({strategy})</h3>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }} role="group" aria-label="Filter resources by type">
              {(["all", "image", "script", "style", "font", "other"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={filter === option}
                  onClick={() => setFilter(option)}
                  className={`filter-chip${filter === option ? " active" : ""}`}
                >
                  {option === "style" ? "CSS" : option}
                </button>
              ))}
            </div>
          </div>
          <p className="muted small" style={{ margin: "6px 0 0" }}>
            Document order; bar = modeled download time on {strategy === "mobile" ? "throttled 4G" : "broadband"}.
            {filtered.length > 30 && ` Showing first 30 of ${filtered.length}.`}
          </p>
          <ul className="waterfall">
            {filtered.slice(0, 30).map((r) => {
              const ms = modeledMs(r.bytes, r.durationMs, strategy);
              return (
                <li key={r.url}>
                  <div className="wf-head">
                    <span className="mono truncate" title={r.url}>
                      <span className="wf-type" style={{ background: typeColor[r.type] ?? "#94a3b8" }}>
                        {r.type === "style" ? "css" : r.type}
                      </span>
                      {r.url.split("/").pop() || r.url}
                      {r.renderBlocking && <span style={{ color: "var(--bad)", fontWeight: 600 }}> blocking</span>}
                      {r.thirdParty && <span style={{ color: "var(--warn)", fontWeight: 600 }}> 3rd-party</span>}
                    </span>
                    <span className="mono muted" style={{ whiteSpace: "nowrap" }}>
                      {r.bytes !== null ? formatBytes(r.bytes) : "unknown"} · ~{ms}ms
                    </span>
                  </div>
                  <div className="wf-bar">
                    <div
                      style={{
                        width: `${Math.min(100, Math.max(2, (ms / maxMs) * 100))}%`,
                        background: typeColor[r.type] ?? "#94a3b8",
                      }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
          {filtered.length === 0 && <p className="muted small">No {filter} resources on this page.</p>}
        </section>
      )}

      {images.length > 0 && (
        <section aria-label="Image inventory" className="card" style={{ marginTop: 24 }}>
          <h3 className="section">
            <ImageIcon size={20} style={{ color: "var(--accent)" }} aria-hidden /> Images on this page ({images.length})
          </h3>
          <div className="image-grid">
            {images.slice(0, 24).map((img) => (
              <figure key={img.url}>
                <SafeImg src={img.url} alt={img.alt ?? ""} style={{ width: "100%", height: 112, minHeight: 112, objectFit: "contain" }} />
                <figcaption>
                  <span className="mono truncate" title={img.url}>
                    {img.url.split("/").pop()}
                    {img.count > 1 && <span className="muted"> ×{img.count}</span>}
                  </span>
                  <span className="mono" style={{ fontWeight: 600 }}>
                    {img.bytes !== null ? formatBytes(img.bytes) : "unknown"} · {img.format.toUpperCase()}
                    {img.estDownloadMs !== null && <span className="muted" style={{ fontWeight: 400 }}> · ~{img.estDownloadMs}ms</span>}
                  </span>
                  <span className="img-badges">
                    <span style={{ color: img.alt ? "var(--good)" : "var(--bad)" }}>{img.alt ? "alt ✓" : "no alt"}</span>
                    <span className="muted">{img.loading === "lazy" ? "lazy" : "eager"}</span>
                    {img.width && img.height ? (
                      <span className="muted">
                        {img.width}×{img.height}
                      </span>
                    ) : (
                      <span style={{ color: "var(--warn)" }}>no dimensions</span>
                    )}
                  </span>
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      <section aria-label="SEO detail" className="card" style={{ marginTop: 24 }}>
        <h3 className="section">
          <Search size={20} style={{ color: "var(--accent)" }} aria-hidden /> SEO detail
        </h3>
        <div className="grid-2" style={{ marginTop: 16 }}>
          <div>
            <h4 className="muted small" style={{ margin: 0 }}>Google result preview</h4>
            <div className="snippet-preview">
              <p className="muted truncate" style={{ fontSize: 12, margin: 0 }}>{result.finalUrl}</p>
              <p className="snippet-title">{result.metrics.pageTitle ?? "(no title tag)"}</p>
              <p className="muted small" style={{ margin: "4px 0 0", lineHeight: 1.5 }}>
                {result.metrics.metaDescription ??
                  "No meta description — Google will improvise this snippet from page text."}
              </p>
            </div>
            <dl className="seo-stats">
              <div><dt>Words</dt><dd className="mono">~{result.metrics.wordCount}</dd></div>
              <div><dt>Internal / external links</dt><dd className="mono">{result.metrics.internalLinks} / {result.metrics.externalLinks}</dd></div>
              <div><dt>robots.txt</dt><dd>{result.metrics.robotsTxtFound ? "Found" : "Missing"}</dd></div>
              <div><dt>Sitemap</dt><dd>{result.metrics.sitemapFound ? "Found" : "Missing"}</dd></div>
            </dl>
          </div>
          <div>
            <h4 className="muted small" style={{ margin: 0 }}>Heading outline</h4>
            {result.seoDetail.headings.length > 0 ? (
              <ul className="heading-outline">
                {result.seoDetail.headings.map((h, i) => (
                  <li key={i} style={{ paddingLeft: Math.min(h.level - 1, 3) * 12 }}>
                    <span className="mono" style={{ color: "var(--accent)", fontWeight: 600, fontSize: 12 }}>H{h.level}</span>
                    <span style={{ fontWeight: h.level === 1 ? 600 : 400 }}>{h.text}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">No headings found on this page.</p>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
