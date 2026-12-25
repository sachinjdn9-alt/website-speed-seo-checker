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
  FileDown,
  Gauge,
  Globe,
  History,
  Image as ImageIcon,
  Loader2,
  LogOut,
  Monitor,
  Smartphone,
  Lock,
  Mail,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  User,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import { formatBytes, type CheckResult, type Issue } from "@/lib/engine";

interface HistoryEntry {
  url: string;
  speedScore: number;
  seoScore: number;
  at: string;
}

interface AccountUser {
  id: string;
  email: string;
  name: string | null;
}

interface SavedReportSummary {
  id: string;
  url: string;
  finalUrl: string;
  speedScore: number;
  seoScore: number;
  createdAt: string;
}

const STAGES = [
  "Fetching the page…",
  "Measuring server response time…",
  "Weighing scripts, styles and images…",
  "Auditing title, headings and meta tags…",
  "Checking robots.txt and sitemap…",
  "Scoring speed and SEO…",
];

const RECAPTCHA_SITE_KEY = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY?.trim() || "";

declare global {
  interface Window {
    grecaptcha?: {
      render: (
        el: HTMLElement,
        opts: {
          sitekey: string;
          theme?: string;
          callback: (token: string) => void;
          "expired-callback"?: () => void;
          "error-callback"?: () => void;
        },
      ) => number;
      ready: (cb: () => void) => void;
    };
  }
}

let recaptchaScriptPromise: Promise<void> | null = null;
function loadRecaptchaScript(): Promise<void> {
  if (window.grecaptcha) return Promise.resolve();
  if (!recaptchaScriptPromise) {
    recaptchaScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://www.google.com/recaptcha/api.js?render=explicit";
      script.async = true;
      script.defer = true;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error("reCAPTCHA failed to load"));
      document.head.appendChild(script);
    });
  }
  return recaptchaScriptPromise;
}

/** reCAPTCHA v2 checkbox. Renders only when a site key is configured.
 *  Remount (via key) after each submit: tokens are single-use. */
function RecaptchaWidget({ onToken }: { onToken: (token: string) => void }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const tokenRef = useRef(onToken);
  tokenRef.current = onToken;
  useEffect(() => {
    if (!RECAPTCHA_SITE_KEY || !boxRef.current) return;
    let cancelled = false;
    loadRecaptchaScript()
      .then(() => {
        if (cancelled || !boxRef.current || !window.grecaptcha) return;
        window.grecaptcha.ready(() => {
          if (cancelled || !boxRef.current || !window.grecaptcha) return;
          if (boxRef.current.childElementCount > 0) return;
          window.grecaptcha.render(boxRef.current, {
            sitekey: RECAPTCHA_SITE_KEY,
            theme: "dark",
            callback: (token) => tokenRef.current(token),
            "expired-callback": () => tokenRef.current(""),
            "error-callback": () => tokenRef.current(""),
          });
        });
      })
      .catch(() => tokenRef.current(""));
    return () => {
      cancelled = true;
    };
  }, []);
  if (!RECAPTCHA_SITE_KEY) return null;
  return <div ref={boxRef} className="recaptcha-box" aria-label="reCAPTCHA verification" />;
}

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
  if (result.advancedSeo) {
    const seo = result.advancedSeo;
    lines.push(``, `## Advanced SEO (own-engine analysis)`, ``, `### Keyword strength (on-page)`);
    for (const keyword of seo.keywords) {
      lines.push(
        `- "${keyword.phrase}" — strength ${keyword.strength}/100, ${keyword.count} uses (${keyword.densityPercent}% density)`,
      );
    }
    lines.push(
      ``,
      `- Content: ~${seo.content.wordCount} words, ${seo.content.paragraphCount} paragraphs, text/HTML ${seo.content.textToHtmlPercent}%`,
      `- Links: ${seo.links.internal} internal, ${seo.links.external} external, ${seo.links.genericAnchors} generic anchors`,
      `- Structured data: ${seo.structure.schemaTypes.join(", ") || "none found"}`,
      `- Google ranking: unavailable. ${seo.ranking.reason}`,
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
  const [strategy, setStrategy] = useState<"mobile" | "desktop">("mobile");
  const [unlocked, setUnlocked] = useState(false);
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState("");
  const [leadSaved, setLeadSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [account, setAccount] = useState<AccountUser | null>(null);
  const [accountsConfigured, setAccountsConfigured] = useState(true);
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "register">("register");
  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [savedReports, setSavedReports] = useState<SavedReportSummary[]>([]);
  const [currentReportId, setCurrentReportId] = useState<string | null>(null);
  const [detailLocked, setDetailLocked] = useState(true);
  const [checkCaptchaToken, setCheckCaptchaToken] = useState("");
  const [authCaptchaToken, setAuthCaptchaToken] = useState("");
  const [captchaReset, setCaptchaReset] = useState(0);
  const [freeRemaining, setFreeRemaining] = useState<number | null>(null);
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

  async function loadSavedReports() {
    try {
      const res = await fetch("/api/reports");
      if (!res.ok) return;
      const data = (await res.json()) as { reports?: SavedReportSummary[] };
      setSavedReports(data.reports ?? []);
    } catch {
      /* ignore */
    }
  }

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/auth/me");
        const data = (await res.json()) as {
          user?: AccountUser | null;
          accountsConfigured?: boolean;
          freeChecksRemaining?: number | null;
        };
        setAccount(data.user ?? null);
        setFreeRemaining(data.freeChecksRemaining ?? null);
        setAccountsConfigured(data.accountsConfigured !== false);
        if (data.user) void loadSavedReports();
      } catch {
        /* ignore */
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
        body: JSON.stringify({ url: value, recaptchaToken: checkCaptchaToken || undefined }),
      });
      const data = (await res.json()) as {
        result?: CheckResult;
        error?: string;
        detailLocked?: boolean;
        reportId?: string | null;
        signupRequired?: boolean;
        freeChecksRemaining?: number | null;
      };
      // reCAPTCHA tokens are single-use: reset the widget either way.
      setCheckCaptchaToken("");
      setCaptchaReset((n) => n + 1);
      if (typeof data.freeChecksRemaining === "number") {
        setFreeRemaining(data.freeChecksRemaining);
      }
      if (!res.ok || !data.result) {
        if (data.signupRequired) {
          setFreeRemaining(0);
          setAuthMode("register");
          setAuthError("");
          setAuthOpen(true);
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
        throw new Error(data.error ?? "The check failed. Please try again.");
      }
      setResult(data.result);
      setStrategy("mobile");
      setDetailLocked(data.detailLocked !== false);
      setUnlocked(data.detailLocked === false);
      setCurrentReportId(data.reportId ?? null);
      if (data.reportId) void loadSavedReports();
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
    if (!account && RECAPTCHA_SITE_KEY && !checkCaptchaToken) {
      setUrlError("Please tick the reCAPTCHA box first, then run the check.");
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

  async function submitAuth(event: FormEvent) {
    event.preventDefault();
    setAuthBusy(true);
    setAuthError("");
    try {
      const res = await fetch(`/api/auth/${authMode}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: authEmail.trim(),
          password: authPassword,
          name: authMode === "register" ? authName.trim() : undefined,
          recaptchaToken:
            authMode === "register" ? authCaptchaToken || undefined : undefined,
        }),
      });
      const data = (await res.json()) as { user?: AccountUser; error?: string };
      setAuthCaptchaToken("");
      setCaptchaReset((n) => n + 1);
      if (!res.ok || !data.user) {
        throw new Error(data.error ?? "Could not complete that. Please try again.");
      }
      setAccount(data.user);
      setFreeRemaining(null);
      setAuthPassword("");
      setAuthOpen(false);
      void loadSavedReports();
      // If a locked result is on screen, re-run it so the detailed report
      // and saved history apply to it straight away.
      if (result && detailLocked) void runCheck(result.finalUrl);
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : "Could not complete that. Try again.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function logout() {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      /* ignore */
    }
    setAccount(null);
    setSavedReports([]);
    setCurrentReportId(null);
    setDetailLocked(true);
    setUnlocked(false);
  }

  async function openSavedReport(id: string) {
    try {
      const res = await fetch(`/api/reports/${id}`);
      const data = (await res.json()) as {
        report?: { id: string; result: CheckResult };
        error?: string;
      };
      if (!res.ok || !data.report) {
        throw new Error(data.error ?? "Could not open that report.");
      }
      setResult(data.report.result);
      setStrategy("mobile");
      setDetailLocked(false);
      setUnlocked(true);
      setCurrentReportId(data.report.id);
      setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
    } catch (error) {
      setUrlError(error instanceof Error ? error.message : "Could not open that report.");
    }
  }

  async function deleteSavedReport(id: string) {
    try {
      const res = await fetch(`/api/reports/${id}`, { method: "DELETE" });
      if (!res.ok) return;
      setSavedReports((prev) => prev.filter((report) => report.id !== id));
      if (currentReportId === id) setCurrentReportId(null);
    } catch {
      /* ignore */
    }
  }

  function downloadPdf(reportId: string | null) {
    if (!reportId) return;
    const a = document.createElement("a");
    a.href = `/api/reports/${reportId}/pdf`;
    a.download = "";
    a.click();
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
    const text = `${hostOf(result.finalUrl)} — Speed ${result.speedScore}/100, SEO ${result.seoScore}/100. TTFB ${result.metrics.ttfbMs}ms, page weight ${formatBytes(result.metrics.totalWeightBytes)}, ${result.issues.length + (result.seoIssueCount ?? 0)} issues found (${high} high impact). Checked with Shiviteq Speed & SEO Checker.`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  const profile = result ? result.profiles[strategy] : null;
  const speedIssues = profile?.issues ?? result?.issues.filter((i) => i.category === "speed") ?? [];
  const seoIssues = result?.issues.filter((i) => i.category === "seo") ?? [];
  const seoIssueCount = result?.seoIssueCount ?? seoIssues.length;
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
          <div className="brand-actions">
            <a className="site" href="https://shiviteq.co.in" target="_blank" rel="noreferrer">
              shiviteq.co.in <ArrowRight size={16} aria-hidden />
            </a>
            {account ? (
              <>
                <span className="account-email" title={account.email}>
                  <User size={15} aria-hidden /> {account.name || account.email}
                </span>
                <button type="button" className="account-btn" onClick={() => void logout()}>
                  <LogOut size={15} aria-hidden /> Log out
                </button>
              </>
            ) : (
              <button
                type="button"
                className="account-btn account-btn-lime"
                onClick={() => {
                  setAuthMode("login");
                  setAuthError("");
                  setAuthOpen((open) => !open);
                }}
                aria-expanded={authOpen}
              >
                <User size={15} aria-hidden /> Log in
              </button>
            )}
          </div>
        </div>
        {authOpen && !account && (
          <div className="wrap">
            <form className="auth-panel" onSubmit={(e) => void submitAuth(e)} noValidate>
              <div className="auth-head">
                <h2>{authMode === "register" ? "Create your free account" : "Welcome back"}</h2>
                <button
                  type="button"
                  className="auth-close"
                  aria-label="Close account form"
                  onClick={() => setAuthOpen(false)}
                >
                  <X size={18} aria-hidden />
                </button>
              </div>
              <p className="auth-sub">
                Speed detail is free. A free account with a genuine email unlocks detailed SEO, saved check history and PDF export. Temporary email addresses are not allowed.
              </p>
              {!accountsConfigured && (
                <p className="form-error" role="alert">
                  <AlertTriangle size={16} aria-hidden /> Accounts are not switched on for this
                  deployment yet — free checks still work.
                </p>
              )}
              {authMode === "register" && (
                <>
                  <label htmlFor="auth-name">Name (optional)</label>
                  <input
                    id="auth-name"
                    type="text"
                    autoComplete="name"
                    placeholder="Your name"
                    value={authName}
                    onChange={(e) => setAuthName(e.target.value)}
                  />
                </>
              )}
              <label htmlFor="auth-email">Email</label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                placeholder="you@company.com"
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                aria-invalid={authError ? true : undefined}
              />
              <label htmlFor="auth-password">Password</label>
              <input
                id="auth-password"
                type="password"
                autoComplete={authMode === "register" ? "new-password" : "current-password"}
                placeholder={authMode === "register" ? "At least 8 characters" : "Your password"}
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                aria-invalid={authError ? true : undefined}
              />
              {authError && (
                <p className="form-error" role="alert">
                  <AlertTriangle size={16} aria-hidden /> {authError}
                </p>
              )}
              {authMode === "register" && (
                <RecaptchaWidget
                  key={`auth-${captchaReset}`}
                  onToken={setAuthCaptchaToken}
                />
              )}
              <button type="submit" className="btn-lime auth-submit" disabled={authBusy}>
                {authBusy ? (
                  <>
                    <Loader2 size={18} className="spin" aria-hidden /> Please wait…
                  </>
                ) : authMode === "register" ? (
                  "Create free account"
                ) : (
                  "Log in"
                )}
              </button>
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  setAuthMode(authMode === "register" ? "login" : "register");
                  setAuthError("");
                }}
              >
                {authMode === "register"
                  ? "Already have an account? Log in"
                  : "New here? Create a free account"}
              </button>
            </form>
          </div>
        )}
      </header>

      <section className="hero">
        <div className="wrap">
          <p className="kicker">
            <Gauge size={16} aria-hidden /> SPEED &amp; SEO CHECKER
          </p>
          <h1>How fast is your website — and can Google find it?</h1>
          <p className="sub">
            Enter any URL for free speed detail and an SEO score, measured live from the real page. Create a free account to see detailed SEO findings and fixes.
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
            {!account && (
              <RecaptchaWidget
                key={`check-${captchaReset}`}
                onToken={setCheckCaptchaToken}
              />
            )}
            {!account && freeRemaining !== null && (
              <p className="free-note" role="status">
                {freeRemaining > 0
                  ? `${freeRemaining} free check${freeRemaining === 1 ? "" : "s"} left without an account. After that, a free account keeps checking unlimited.`
                  : "Your free checks are used. Create a free account to keep checking unlimited, with detailed SEO, history and PDF."}
              </p>
            )}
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
              <Check size={16} className="ok" aria-hidden /> 2 free checks, no sign-up needed
            </span>
            <span>
              <Check size={16} className="ok" aria-hidden /> Measured live from your real page
            </span>
            <span>
              <Check size={16} className="ok" aria-hidden /> Detailed SEO, history + PDF with a free account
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
                    {"SHIVITEQ OWN ENGINE — MEASURED LIVE, NO THIRD-PARTY SCORING API"}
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
                      score={profile?.speedScore ?? result.speedScore}
                      label="Speed score (Shiviteq)"
                      icon={<Zap size={16} style={{ color: "var(--accent)" }} aria-hidden />}
                    />
                    <ScoreGauge
                      score={result.seoScore}
                      label="SEO score"
                      icon={<Search size={16} style={{ color: "var(--accent)" }} aria-hidden />}
                    />
                  </div>
                  <p className="muted small" style={{ textAlign: "center", margin: "12px 0 0" }}>Shiviteq own measurement engine — live fetch, resource sizing, cache/compression/DOM analysis. Modeled FCP/LCP are estimates, not Google scores.</p>

                  <p className="verdict">
                    {speedIssues.length + seoIssueCount === 0
                      ? "No significant issues found — this page is in great shape."
                      : `Found ${speedIssues.length} ${strategy} speed issue${speedIssues.length !== 1 ? "s" : ""} with exact causes and fixes shown free below, plus ${seoIssueCount} SEO issue${seoIssueCount !== 1 ? "s" : ""}. ${detailLocked ? "Your SEO score is free; create a free account to see detailed SEO findings and fixes." : "Detailed SEO findings and fixes are shown below."}`}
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
                    <Metric label="Est. FCP" value={`${(m.estFcpMs / 1000).toFixed(1)}s`} hint="Modeled first content paint" tone={m.estFcpMs <= 1800 ? "good" : m.estFcpMs <= 3000 ? "warn" : "bad"} />
                    <Metric label="DOM / inline code" value={`${m.domNodes} / ${formatBytes(m.inlineScriptStyleBytes)}`} hint={`${m.weakCacheResources} weak-cache · ${m.uncompressedTextResources} uncompressed text`} tone={m.domNodes <= 1500 ? "good" : "warn"} />
                  </div>
                  <AdvancedSections result={result} strategy={strategy} seoLocked={detailLocked} />

                </div>

                {(speedIssues.length > 0 || seoIssueCount > 0) && (
                  <div className="grid-2">
                    <IssueList
                      title="Speed issues"
                      icon={<Zap size={20} style={{ color: "var(--accent)" }} aria-hidden />}
                      issues={speedIssues}
                    />
                    {detailLocked ? (
                      <section aria-label="SEO issues locked" className="card seo-locked-card">
                        <h3 className="section">
                          <Search size={20} style={{ color: "var(--accent)" }} aria-hidden /> SEO issues <span className="count-chip">{seoIssueCount}</span>
                        </h3>
                        <p className="muted small" style={{ lineHeight: 1.6 }}>
                          <Lock size={14} aria-hidden /> Your SEO score above is free. Detailed SEO issues,
                          checklist, keyword strength, headings and fixes unlock after creating a free
                          account with a genuine email.
                        </p>
                        <button
                          type="button"
                          className="btn-lime seo-locked-cta"
                          onClick={() => {
                            setAuthMode("register");
                            setAuthError("");
                            setAuthOpen(true);
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                        >
                          <User size={18} aria-hidden /> Create free account for detailed SEO
                        </button>
                      </section>
                    ) : (
                      <IssueList
                        title="SEO issues"
                        icon={<Search size={20} style={{ color: "var(--accent)" }} aria-hidden />}
                        issues={seoIssues}
                      />
                    )}
                  </div>
                )}

                {!detailLocked && (
                  <>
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
                    {result.advancedSeo && <AdvancedSeoSection result={result} />}
                  </>
                )}

                <section id="pro-report" aria-label="Detailed report" className="pro">
                  <div className="pro-head">
                    <div>
                      <h3>
                        <Crown size={20} style={{ color: "var(--lime-bright)" }} aria-hidden /> {detailLocked ? "Free speed fixes + detailed SEO account" : "Detailed report"}
                      </h3>
                      <p className="pro-sub">
                        {detailLocked
                          ? `Exact speed evidence and step-by-step speed fixes for ${hostOf(result.finalUrl)} are free below. Detailed SEO, saved history and PDF export unlock with a genuine free account.`
                          : `Exactly what is impacting ${hostOf(result.finalUrl)}, with step-by-step fixes in priority order.${currentReportId ? " Saved to your account history." : ""}`}
                      </p>
                    </div>
                    {unlocked && (
                      <div className="btn-row">
                        <button
                          type="button"
                          className="btn-download"
                          onClick={() => downloadPdf(currentReportId)}
                          disabled={!currentReportId}
                          title={currentReportId ? "Download this report as PDF" : "Run a check while logged in to save and export PDF"}
                        >
                          <FileDown size={16} aria-hidden /> Download PDF
                        </button>
                        <button type="button" className="btn-download btn-download-ghost" onClick={downloadReport}>
                          <Download size={16} aria-hidden /> Markdown
                        </button>
                      </div>
                    )}
                  </div>

                  <DetailedReport result={result} device={strategy} includeSeo={unlocked} />
                  {!unlocked && (
                    <>
                      <ul className="pro-features">
                        {[
                          "Detailed SEO issues, checklist and keyword strength",
                          "SEO evidence: missing tags, headings, links and real values",
                          "Step-by-step SEO fix instructions",
                          "Saved history + PDF export with your account",
                        ].map((line) => (
                          <li key={line}>
                            <Sparkles size={16} style={{ color: "var(--lime-bright)", flexShrink: 0, marginTop: 2 }} aria-hidden />
                            {line}
                          </li>
                        ))}
                      </ul>
                      <div className="auth-cta-row">
                        <button
                          type="button"
                          className="btn-lime"
                          onClick={() => {
                            setAuthMode("register");
                            setAuthError("");
                            setAuthOpen(true);
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                        >
                          <User size={18} aria-hidden /> Create free account to unlock
                        </button>
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => {
                            setAuthMode("login");
                            setAuthError("");
                            setAuthOpen(true);
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                        >
                          Already have an account? Log in
                        </button>
                      </div>
                      {leadSaved ? (
                        <p className="saved-note" role="status">
                          <Check size={16} style={{ color: "var(--lime-bright)" }} aria-hidden />
                          Saved — Shiviteq will email you when Pro plans launch.
                        </p>
                      ) : (
                        <form className="lead-form" onSubmit={(e) => void submitLead(e)} noValidate>
                          <label htmlFor="lead-email">Want Pro plans (multi-page audits, monitoring) when they launch? Leave your email</label>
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
                              <Crown size={18} aria-hidden /> Notify me
                            </button>
                          </div>
                          {emailError && (
                            <p className="form-error" role="alert">
                              {emailError}
                            </p>
                          )}
                        </form>
                      )}
                    </>
                  )}
                </section>
              </section>
            ) : (
              <section aria-label="What you get" className="features">
                {[
                  {
                    icon: <Gauge size={24} className="accent-icon" aria-hidden />,
                    title: "Free speed detail + SEO score",
                    body: "Live server response, page weight, requests, waterfall and exact speed fixes, plus your SEO score — no sign-up for speed detail.",
                  },
                  {
                    icon: <Search size={24} className="accent-icon" aria-hidden />,
                    title: "Exact impact, named",
                    body: "Not generic advice: the specific heavy files, missing tags and slow responses found on your page, ranked by impact.",
                  },
                  {
                    icon: <Wrench size={24} className="accent-icon" aria-hidden />,
                    title: "Step-by-step fixes",
                    body: "Create a free account with a genuine email for detailed SEO findings and fixes, saved history and PDF export.",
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

          <section aria-label="Free check and free account" className="plans">
            <h2>Free check. Free account for the answers.</h2>
            <div className="plan-grid">
              <div className="card plan-free">
                <h3>Free</h3>
                <p className="muted small" style={{ margin: "4px 0 0" }}>
                  For a quick health check in seconds.
                </p>
                <ul>
                  {["Full speed detail + exact speed fixes", "SEO score", "Server response, page weight, requests and waterfall", "Speed issue list ranked by impact"].map(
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
                  <Crown size={20} style={{ color: "var(--lime-bright)" }} aria-hidden /> Free account — detailed SEO
                </h3>
                <p className="small" style={{ color: "#cbd5e1", margin: "4px 0 0" }}>
                  For owners who want the fix, not just the score.
                </p>
                <ul>
                  {[
                    "Everything in Free",
                    "Detailed SEO checklist + keyword strength",
                    "SEO evidence and step-by-step SEO fixes",
                    "Heaviest-resources breakdown",
                    "Prioritised action plan + PDF export",
                    "Saved check history in your account",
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
                    if (!account) {
                      setAuthMode("register");
                      setAuthError("");
                      setAuthOpen(true);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    } else if (result) {
                      document.getElementById("pro-report")?.scrollIntoView({ behavior: "smooth" });
                    } else {
                      window.scrollTo({ top: 0, behavior: "smooth" });
                      setTimeout(() => inputRef.current?.focus(), 350);
                    }
                  }}
                >
                  {account ? "See my detailed report" : "Create free account"}
                </button>
              </div>
            </div>
          </section>

          {account && savedReports.length > 0 && (
            <section aria-label="Saved reports" className="history">
              <h2>
                <History size={20} style={{ color: "var(--accent)" }} aria-hidden /> Your saved reports
              </h2>
              <ul className="history-list">
                {savedReports.map((report) => (
                  <li key={report.id}>
                    <button
                      type="button"
                      className="open"
                      aria-label={`Open saved report for ${hostOf(report.finalUrl)}`}
                      onClick={() => void openSavedReport(report.id)}
                    >
                      <span className="host">{hostOf(report.finalUrl)}</span>
                      <span className="when">{new Date(report.createdAt).toLocaleString()}</span>
                    </button>
                    <span className="mono small" style={{ whiteSpace: "nowrap" }}>
                      <b style={{ color: scoreColor(report.speedScore) }}>{report.speedScore}</b>
                      <span className="muted"> speed · </span>
                      <b style={{ color: scoreColor(report.seoScore) }}>{report.seoScore}</b>
                      <span className="muted"> SEO</span>
                    </span>
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() => downloadPdf(report.id)}
                      aria-label={`Download PDF report for ${hostOf(report.finalUrl)}`}
                    >
                      <FileDown size={15} aria-hidden /> PDF
                    </button>
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() => void deleteSavedReport(report.id)}
                      aria-label={`Delete saved report for ${hostOf(report.finalUrl)}`}
                    >
                      <X size={15} aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {history.length > 0 && (
            <section aria-label="Past checks" className="history">
              <h2>
                <History size={20} style={{ color: "var(--accent)" }} aria-hidden /> Past checks on this device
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
              robots.txt and sitemap. Scores are Shiviteq own-engine scores from live measurements with exact deductions shown; modeled FCP/LCP/load times are estimates and response times vary with network distance. No third-party scoring API is used.
            </p>
            <p>
              <strong style={{ color: "var(--text)" }}>Privacy:</strong> anonymous visitors
              get 2 free checks; to enforce that limit we store a one-way hash of your IP
              address and browser type, never the raw address. This site may use Google
              Analytics (with IP anonymisation) to understand visits, and Google reCAPTCHA
              to block bots. Account passwords are stored only as strong one-way hashes,
              and your saved reports are visible only to your account.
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
                  {issue.category === "speed" ? "Exact cause + fix shown free below" : "Detailed SEO unlocks with a free account"}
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

function DetailedReport({ result, device, includeSeo }: { result: CheckResult; device: "mobile" | "desktop"; includeSeo: boolean }) {
  const allIssues = [
    ...result.profiles[device].issues,
    ...(includeSeo ? result.issues.filter((i) => i.category === "seo") : []),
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
        {includeSeo
          ? "This detailed report is saved in your account history — download the PDF above to share it. "
          : "Speed detail above is free. Detailed SEO, saved history and PDF export unlock with a genuine free account. "}
        Want Shiviteq to fix these issues for you? Visit{" "}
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

function AdvancedSeoSection({ result }: { result: CheckResult }) {
  const seo = result.advancedSeo;
  if (!seo) return null;
  return (
    <section aria-label="Advanced SEO analysis" className="card" style={{ marginTop: 24 }}>
      <h3 className="section">
        <Search size={20} style={{ color: "var(--accent)" }} aria-hidden /> Advanced SEO analysis
      </h3>
      <p className="muted small" style={{ margin: "6px 0 0" }}>
        Shiviteq own-engine on-page analysis: keyword strength, content, links and structure.
        Keyword strength is placement + frequency on this page — not search volume and not a Google ranking.
      </p>

      <h4 className="seo-subhead">Keyword strength</h4>
      {seo.keywords.length > 0 ? (
        <ul className="keyword-list">
          {seo.keywords.map((keyword) => (
            <li key={keyword.phrase}>
              <span className="keyword-main">
                <span className="keyword-phrase">{keyword.phrase}</span>
                <span className="muted small">
                  {keyword.count} uses · {keyword.densityPercent}% density
                  {[
                    keyword.inTitle ? "title" : "",
                    keyword.inH1 ? "H1" : "",
                    keyword.inMetaDescription ? "meta" : "",
                    keyword.inHeadings ? "headings" : "",
                    keyword.inUrl ? "URL" : "",
                    keyword.inImageAlt ? "image alt" : "",
                  ]
                    .filter(Boolean)
                    .map((place) => ` · in ${place}`)
                    .join("")}
                </span>
              </span>
              <span className="keyword-bar" aria-label={`Strength ${keyword.strength} out of 100`}>
                <span style={{ width: `${keyword.strength}%` }} />
              </span>
              <b className="mono" style={{ color: scoreColor(keyword.strength) }}>
                {keyword.strength}
              </b>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">Not enough visible text on this page to measure keyword strength.</p>
      )}

      <div className="grid-2" style={{ marginTop: 8 }}>
        <div>
          <h4 className="seo-subhead">Content</h4>
          <dl className="seo-stats">
            <div><dt>Words / paragraphs</dt><dd className="mono">~{seo.content.wordCount} / {seo.content.paragraphCount}</dd></div>
            <div><dt>Avg sentence</dt><dd className="mono">{seo.content.avgSentenceWords} words</dd></div>
            <div><dt>Reading ease</dt><dd className="mono">{seo.content.readingEase !== null ? `${seo.content.readingEase}/100` : "—"}</dd></div>
            <div><dt>Text / HTML</dt><dd className="mono">{seo.content.textToHtmlPercent}%</dd></div>
            <div><dt>Headings (H2)</dt><dd className="mono">{seo.content.headingCount} ({seo.content.h2Count})</dd></div>
          </dl>
        </div>
        <div>
          <h4 className="seo-subhead">Links &amp; structure</h4>
          <dl className="seo-stats">
            <div><dt>Internal links</dt><dd className="mono">{seo.links.internal} ({seo.links.uniqueInternalTargets} pages)</dd></div>
            <div><dt>External / nofollow</dt><dd className="mono">{seo.links.external} / {seo.links.nofollow}</dd></div>
            <div><dt>Generic anchors</dt><dd className="mono">{seo.links.genericAnchors}</dd></div>
            <div><dt>Schema types</dt><dd>{seo.structure.schemaTypes.length ? seo.structure.schemaTypes.join(", ") : "None found"}</dd></div>
            <div><dt>Canonical</dt><dd>{seo.structure.canonicalSelfReferencing === null ? "Missing" : seo.structure.canonicalSelfReferencing ? "Self-referencing" : "Points elsewhere"}</dd></div>
            <div><dt>hreflang / Open Graph</dt><dd className="mono">{seo.structure.hreflangCount} / {seo.structure.openGraphComplete ? "complete" : "incomplete"}</dd></div>
          </dl>
          {seo.links.topInternalTargets.length > 0 && (
            <p className="muted small" style={{ marginTop: 12, overflowWrap: "anywhere" }}>
              Most-linked internal pages:{" "}
              {seo.links.topInternalTargets.map((target) => `${target.url} (${target.count})`).join(" · ")}
            </p>
          )}
        </div>
      </div>

      <p className="ranking-note">
        <Lock size={14} aria-hidden /> <strong>Google ranking: not shown.</strong> {seo.ranking.reason}
      </p>
    </section>
  );
}

function AdvancedSections({ result, strategy, seoLocked }: { result: CheckResult; strategy: "mobile" | "desktop"; seoLocked: boolean }) {
  const [filter, setFilter] = useState<"all" | "image" | "script" | "style" | "font" | "other">("all");
  const profile = result.profiles[strategy];
  const resources = [...profile.resources].sort((a, b) => a.order - b.order);
  const filtered = filter === "all" ? resources : resources.filter((r) => r.type === filter);
  const maxMs = Math.max(1, ...filtered.map((r) => modeledMs(r.bytes, r.durationMs, strategy)));
  const images = profile.images;
  const lcp = profile.lcpImage;
  const previewImage = result.seoDetail.ogImage;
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
                alt={`Social preview image of ${hostOf(result.finalUrl)}`}
              />
              <p className="muted small" style={{ padding: "12px 16px", margin: 0 }}>
                Page preview image (og:image from the checked site)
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

      {!seoLocked && (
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
      )}
    </>
  );
}
