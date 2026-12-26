# Shiviteq Speed & SEO Checker

A free website speed and SEO checker by [Shiviteq](https://shiviteq.co.in), built to
bring in users and convert them to a paid detailed report.

**Free check:** enter any URL and get separate **Mobile and
Desktop** speed scores and metrics (each measured with that device's user agent
and network model), an SEO score, measured server response time (TTFB), page
weight, request counts, modeled load/LCP times, a resource **waterfall**
(images/scripts/CSS/fonts with size and loading time), an **image inventory**
with thumbnails, the likely **LCP image**, exact speed evidence and
step-by-step speed fixes ranked by impact, plus the **SEO score**.

**Detailed SEO (free genuine account):** create an account to see SEO issues,
the 20-point checklist, Google-result preview, heading outline, advanced SEO
and step-by-step SEO fixes. Logged-in checks are saved to account history and
exportable as a PDF (or Markdown). Anonymous responses keep full speed detail
but withhold detailed SEO server-side (only the SEO score and SEO issue count
are returned). Anonymous visitors get **2 free checks** (enforced server-side,
see below), then a free account is required; logged-in users check without a
quota. Sign-up requires a genuine email: strict syntax, disposable/temporary
domains blocked, mail-domain MX checked, and reCAPTCHA verified when keys set.

**Advanced SEO (own engine):** keyword strength (on-page placement + frequency),
content/readability, link profile, schema types, canonical/hreflang structure.
Actual Google ranking is reported as unavailable — it needs a dated ranking
source such as the site owner's Search Console data; keyword strength is never
presented as a ranking.

Scores are Shiviteq own-engine scores from live measurements. No third-party scoring API, no API key, no Google scores. Modeled FCP/LCP/load times are labelled estimates.

## Tech stack

- Next.js (App Router) + React + TypeScript
- Accounts/history need Postgres in production (`DATABASE_URL`, any provider — free Neon/Supabase is enough; tables auto-create). Local dev falls back to a JSON file store. Without `DATABASE_URL`, production free checks still work but accounts refuse rather than lose data on the ephemeral filesystem.
- Deploys to Vercel with zero config

## Run locally

```bash
npm install
cp .env.example .env.local   # optional, see Environment below
npm run dev
```

Open http://localhost:3000

## Deploy: GitHub → Vercel

1. Create a new GitHub repository (for example `shiviteq-speed-seo-checker`).
2. Push this folder to it:

   ```bash
   git init
   git add .
   git commit -m "Shiviteq Speed & SEO Checker"
   git branch -M main
   git remote add origin https://github.com/<your-username>/shiviteq-speed-seo-checker.git
   git push -u origin main
   ```

3. In [Vercel](https://vercel.com), choose **Add New → Project** and import the
   GitHub repository. Framework preset "Next.js" is detected automatically; no
   build settings need changing.
4. Add the environment variables below in **Project Settings → Environment
   Variables**, then deploy.
5. Optional: add a custom domain such as `speed.shiviteq.co.in` in
   **Project Settings → Domains**, and set `NEXT_PUBLIC_SITE_URL` to it.

Every later `git push` to `main` redeploys automatically.

## Environment variables

See [`.env.example`](.env.example). All are optional; the checker works without
any of them.

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SITE_URL` | Public URL of the deployment, used for canonical/Open Graph tags, robots.txt and sitemap. |
| `DATABASE_URL` | Postgres connection string for accounts, sessions and saved reports. Required in production for login/history/PDF. Tables are created automatically. |
| `CHECKER_DATA_FILE` | Local/self-hosted JSON store path (dev only; never on Vercel). |
| `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` + `RECAPTCHA_SECRET_KEY` | Google reCAPTCHA v2 checkbox keys (bot protection on anonymous checks + sign-up). Create at google.com/recaptcha/admin, add domains `speed.shiviteq.co.in`, `website-speed-seo-checker.vercel.app`, `localhost`. Set both in Vercel; neither set = captcha off, only one set = checks fail closed. Secret key is server-only, never `NEXT_PUBLIC_`. |
| `NEXT_PUBLIC_GA_ID` | Google Analytics 4 measurement ID (`G-XXXXXXXXXX`). Optional; leave empty to disable analytics. IP anonymisation is on. No ID is hardcoded. |
| `LEAD_WEBHOOK_URL` | Receives Pro-report email leads as JSON (`{ email, url, at }`). Point it at a CRM, a Google Sheet webhook, or your own API. Without it, leads are only written to the server log (Vercel → Logs). |

Never commit real keys. `.env.local` is git-ignored; on Vercel use the
Environment Variables settings.


## Project structure

```
app/
  page.tsx              Checker UI (free scores, Pro report, plans, history)
  layout.tsx            SEO metadata (title, description, Open Graph, Twitter)
  globals.css           Shiviteq brand styling, responsive, light + dark
  robots.ts, sitemap.ts SEO files for the checker site itself
  api/check/route.ts    POST { url } -> own-engine check (detail gated by login, saved when logged in)
  api/auth/*/route.ts   Register / login / logout / me (scrypt passwords, hashed session tokens)
  api/reports/          Saved history list, owner-only report, owner-only PDF download
  api/lead/route.ts     POST { email, url } -> Pro-interest lead capture
lib/
  engine.ts             The measurement engine: fetch, timing, resource sizing,
                        SEO parsing, scoring, issues with evidence + fixes,
                        advanced SEO (keyword strength, content, links, structure)
  store.ts              Postgres (DATABASE_URL) or local JSON file store
  auth.ts               Password hashing, sessions, origin + rate-limit guards
  recaptcha.ts          reCAPTCHA v2 server verification (env keys only)
  quota.ts              2-free-anonymous-checks quota (hashed IP+UA counter
                        in the store + signed cookie), then sign-up required
  pdf.ts                Dependency-free multi-page PDF report generator
public/
  shiviteq-logo.png     Shiviteq brand logo
```

## How scoring works

Headline scores are Shiviteq own-engine scores, calibrated Dec 2026 so shiviteq.co.in lands ~91–95 mobile (historical Google mobile was 94; that was only a calibration reference, not a runtime dependency).

- **Speed score (Shiviteq)** starts at 100 and deducts points for measured problems:
  slow TTFB, heavy HTML, total page weight, too many requests, render-blocking
  CSS/JS, missing compression, non-HTTPS, oversized or legacy-format images,
  missing lazy-loading/dimensions, many third-party domains, redirect chains,
  and heavy JavaScript. Every deduction is an issue in the report with the exact
  evidence and its point cost, so the score is fully explainable.
- **SEO score** is the weighted pass rate of 20 checks: title, meta description,
  H1, heading order, canonical, indexability, HTTPS, viewport, language, Open
  Graph, Twitter card, structured data, image alt text, robots.txt, sitemap,
  content depth, internal linking, favicon, charset, and responsive images.

Private/localhost addresses are blocked, fetches are time-boxed, and resource
sizing uses HEAD/range requests so checks stay fast.

## Turning on paid Pro reports

The detailed report is gated server-side behind a free account, checks are
saved per user, and PDF export is owner-only. Email leads are captured for
future Pro plans. Remaining before charging real money:

1. **Set `DATABASE_URL` in production** (free Neon/Supabase Postgres) so
   accounts, history and PDF work on the deployed site.
2. **Add payment.** Razorpay (India + international cards/UPI) or Stripe:
   create an order for the report, verify the payment signature/webhook on the
   server, then unlock the detail endpoint for that report. Put keys in
   environment variables (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`,
   `NEXT_PUBLIC_RAZORPAY_KEY_ID`) — placeholders are in `.env.example`.

Suggested funnel: free check → Pro report upsell on the results page → email
capture for visitors not ready to pay → "Shiviteq can fix this for you" service
offer inside the report.

## License

Proprietary — © Shiviteq. All rights reserved.

## Own engine v2

Bounded-concurrency (12) HEAD/range probes shared across mobile/desktop, cache-header + text-compression + DOM + inline-code + third-party-weight audits, modeled FCP/LCP, measureMs/probeCount in metrics. Limitations: no real browser rendering, so no true CLS/TBT/INP or field data; LCP/FCP are modeled from TTFB + render-blocking + LCP-image bytes. 100% efficiency/accuracy is impossible — network distance and server variance change TTFB run to run.


## Accounts, history, PDF, advanced SEO (25 Dec 2026)

Built and smoke-tested locally, **not deployed** — deploy only after approval
plus `DATABASE_URL` set in Vercel. Verify any build with:

```bash
npm run build
CHECKER_DATA_FILE=/tmp/checker-test.json npm run start -- -p 3100
BASE_URL=http://127.0.0.1:3100 npm run test:smoke
```

The smoke test covers anonymous redaction, register/login/logout, saved
history, cross-account report/PDF isolation (404), and PDF validity.
Passwords are scrypt-hashed; session cookies are httpOnly and only token
hashes are stored. Password reset by email is not built yet (needs an email
sender) — add before promoting accounts widely.

## reCAPTCHA, 2 free checks, Analytics, security (25 Dec 2026)

- **2 free checks, then sign-up:** anonymous checks are capped at 2,
  enforced on the server before the check runs (atomic claim in Postgres /
  file store, keyed by a SHA-256 hash of IP + user-agent; raw IPs are never
  stored), plus a signed httpOnly cookie so the same browser stays capped
  if its IP changes. A failed check (bad URL, site down) refunds the slot.
  The third anonymous check returns `401 { signupRequired: true }` and the
  UI opens the free sign-up form. Logged-in users have no quota (only the
  general 60-checks/hour anti-abuse rate limit). Without `DATABASE_URL`
  in production the counter falls back to per-instance memory, so set
  `DATABASE_URL` for durable enforcement. Note the IP+UA key means people
  sharing one connection and browser type share the 2 checks.
- **reCAPTCHA v2 checkbox** on the anonymous check form and the sign-up
  form, verified server-side against Google. Keys are env-only
  (`NEXT_PUBLIC_RECAPTCHA_SITE_KEY`, `RECAPTCHA_SECRET_KEY`); no secret in
  code. Create the key pair and add the production domains before
  deploying, or captcha stays off.
- **Google Analytics 4** loads only when `NEXT_PUBLIC_GA_ID` is a valid
  `G-...` ID, with `anonymize_ip`. A privacy note in the page footer
  explains the quota hash, Analytics and reCAPTCHA.
- **Security hardening:** CSP + HSTS + frame/nosniff/referrer/permissions
  headers on every route; SSRF guards in the engine (public hosts only,
  standard ports only, no URL credentials, DNS answers checked for
  private ranges, redirects re-validated); lead endpoint origin +
  rate-limit + input caps; constant-time login (dummy scrypt verify);
  bounded rate-limiter memory; URL length cap on checks. Passwords are
  scrypt-hashed, session tokens stored only as hashes, report/PDF access
  is owner-only. Still to add before wide promotion: password-reset
  email, and email verification if bot sign-ups appear despite captcha.


## Free speed detail, account-only detailed SEO, responsive fix (26 Dec 2026)

- Anonymous `/api/check` returns full speed detail (evidence, why, fixes,
  waterfall, resources, images) and the SEO score/count only. SEO issues,
  `seoChecks`, `advancedSeo`, headings/snippet/og data and SEO metrics are
  stripped server-side until login.
- Sign-up genuine-email checks: strict address/domain syntax, reserved and
  disposable domains blocked, MX lookup for definitive no-mail domains, plus
  existing reCAPTCHA (when env keys are set), rate limits and scrypt hashing.
- Waterfall responsive fix: grid/flex tracks capped with `minmax(0, 1fr)` /
  `min-width: 0`, bars capped at 100%, long filenames truncate/wrap, and no
  horizontal scroll at 360/390/768 px (verified with headless screenshots).

## Email OTP login + Pro ₹99/month + admin (26 Dec 2026)

Sachin chose **Pro only: ₹99/month**, billed as a one-time Razorpay
payment for 30 days. No Lifetime plan, no auto-renewal claim anywhere.

Access model, enforced server-side in `/api/check`, reports and PDF:

| Tier | Checks | Detail | History | PDF |
| --- | --- | --- | --- | --- |
| Anonymous | 2 free | Speed detail + SEO score | device only | no |
| Free account | 10/day | + detailed SEO issues/checklist | latest 10 | no (Markdown yes) |
| Pro ₹99/month | unlimited | + advanced SEO/keyword analysis | 50 | yes |

- **Email OTP login** like the resume builder: 6 digit code, HMAC-hashed
  storage, 10 min expiry, 5 attempts, 60s cooldown, 5 codes/hour/email
  plus IP limits, generic responses, httpOnly 30-day session. Existing
  password accounts keep working and are reused by OTP login with the
  same email (`password_hash` is now nullable). Account panel shows
  email, plan/expiry, claim payment, logout and delete account.
- **Razorpay** with the same env names as the resume builder
  (`NEXT_PUBLIC_RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`,
  `ENTITLEMENT_SIGNING_SECRET`). Server creates the fixed ₹99 order,
  verifies signature, fetches payment + order, and checks amount,
  captured status, email, refund state and order notes
  (`product: shiviteq-speed-seo-checker`), so a same-price resume
  builder payment cannot unlock checker Pro. Entitlement is saved to
  the account when logged in; guests get a signed cookie and can
  restore/claim with email + payment ID. Cancel/fail never unlocks.
  Without keys, pricing shows "Pro coming soon" and checkout is off.
- **Admin** at `/admin`, seeded from `ADMIN_USERNAME` +
  `ADMIN_PASSWORD_HASH` (resume builder values can be reused; this
  database is separate, so first login here forces a password change).
  Dashboard: users, Pro users, reports, payments/grants, search,
  grant/extend/revoke Pro, audit log. No report content in admin.
- **Legal**: `/terms`, `/privacy`, `/refund`, `/contact` with Pro
  ₹99/month, 30 days, no auto-renewal. GA events: check_run,
  login_otp_request, login_success, checkout_start, purchase_success,
  pdf_download — plan/value only, never email, URL or payment ID.

### Vercel env to add (Sachin, secrets never in chat)

Copy from the resume builder project where noted, Production:

1. `MAIL_HOST=smtp.hostinger.com`, `MAIL_PORT=465`,
   `MAIL_USERNAME=support@shiviteq.co.in`,
   `MAIL_PASSWORD` (Secret, same mailbox password),
   `MAIL_FROM_ADDRESS=support@shiviteq.co.in`
2. `AUTH_SECRET` (Secret, random 32+ chars; or reuse
   `ENTITLEMENT_SIGNING_SECRET` by leaving it unset)
3. `NEXT_PUBLIC_RAZORPAY_KEY_ID` (Config, same test key first),
   `RAZORPAY_KEY_SECRET` (Secret),
   `ENTITLEMENT_SIGNING_SECRET` (Secret, 32+ chars)
4. `ADMIN_USERNAME=shiviteqadmin`, `ADMIN_PASSWORD_HASH` (Secret,
   same hash as resume builder)

`DATABASE_URL` and `NEXT_PUBLIC_GA_ID` are already set. Redeploy,
then test: OTP login, free check (advanced locked), test-mode Pro
purchase, PDF download, restore on another browser, admin login +
password change. Switch Razorpay to live keys only after a successful
test payment, unlock and restore.

### Tests

```bash
npm run typecheck
npm run test:payment      # payment/OTP/mailer/access unit tests
npm run test:auth         # store + OTP service (file store)
npm run build
npm run test:integration  # mocked SMTP + Razorpay, full HTTP flow
BASE_URL=http://127.0.0.1:3100 npm run test:smoke   # server running
npm run test:mobile       # 360/390/428 overflow, server on :3219
```
