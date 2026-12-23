# Shiviteq Speed & SEO Checker

A free website speed and SEO checker by [Shiviteq](https://shiviteq.co.in), built to
bring in users and convert them to a paid detailed report.

**Free check (like PageSpeed):** enter any URL and get separate **Mobile and
Desktop** speed scores and metrics (each measured with that device's user agent
and network model), an SEO score, measured server response time (TTFB), page
weight, request counts, modeled load/LCP times, a resource **waterfall**
(images/scripts/CSS/fonts with size and loading time), an **image inventory**
with thumbnails, the likely **LCP image**, a page preview (Google screenshot
when PageSpeed is connected), an 18-point SEO checklist with Google-result
preview and heading outline, and the issue list ranked by impact.

**Pro detailed report (paid):** exactly what is impacting the site — the specific
heavy files, missing tags and measured values — why each issue matters, and
step-by-step fix instructions in priority order, plus a downloadable report.

Scores are calculated from live measurements of the real page (the checker fetches
the page, sizes its actual resources, and audits on-page SEO plus robots.txt /
sitemap). Nothing is simulated. When a Google PageSpeed API key is configured,
real Lighthouse scores and lab metrics are shown alongside, clearly labeled.

## Tech stack

- Next.js (App Router) + React + TypeScript
- No database required for v1 (check history is kept in the visitor's browser)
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
| `PAGESPEED_API_KEY` | Free Google PageSpeed Insights API key. When set, official Google Lighthouse results become the **primary** scores: mobile + desktop Performance/SEO/Accessibility/Best Practices, lab metrics (FCP, LCP, CLS, TBT, Speed Index), and opportunities/diagnostics with exact estimated savings (ms/KB) and fixes in the Pro report. Without it, scores are a clearly labeled Shiviteq estimate from live measurements. Setup steps below. |
| `NEXT_PUBLIC_SITE_URL` | Public URL of the deployment, used for canonical/Open Graph tags, robots.txt and sitemap. |
| `LEAD_WEBHOOK_URL` | Receives Pro-report email leads as JSON (`{ email, url, at }`). Point it at a CRM, a Google Sheet webhook, or your own API. Without it, leads are only written to the server log (Vercel → Logs). |

Never commit real keys. `.env.local` is git-ignored; on Vercel use the
Environment Variables settings.

### Get a free Google PageSpeed API key (2 minutes)

Anonymous PageSpeed quota is shared and usually exhausted, so your own free
key is what makes official Lighthouse scores work:

1. Go to the [Google Cloud Console](https://console.cloud.google.com/) and
   create or select a project (any name, e.g. `shiviteq-checker`).
2. Open **APIs & Services → Library**, search **PageSpeed Insights API**, and
   click **Enable**.
3. Open **APIs & Services → Credentials → Create credentials → API key** and
   copy the key. (Recommended: edit the key and restrict it to the PageSpeed
   Insights API.)
4. Locally, put it in `.env.local` as `PAGESPEED_API_KEY=your-key`. On Vercel,
   add it in **Project Settings → Environment Variables** and redeploy.
5. Run a check: the gauges should now say "GOOGLE PAGESPEED (LIGHTHOUSE)"
   with a Mobile/Desktop toggle. If they say "SHIVITEQ ESTIMATE", the key is
   missing or Google rejected it — check Vercel logs.

The free quota (25,000 queries/day at time of writing) is far more than a
checker site needs; each check uses 2 queries (mobile + desktop).

## Project structure

```
app/
  page.tsx              Checker UI (free scores, Pro report, plans, history)
  layout.tsx            SEO metadata (title, description, Open Graph, Twitter)
  globals.css           Shiviteq brand styling, responsive, light + dark
  robots.ts, sitemap.ts SEO files for the checker site itself
  api/check/route.ts    POST { url } -> measured check (+ Lighthouse if key set)
  api/lead/route.ts     POST { email, url } -> Pro-report lead capture
lib/
  engine.ts             The measurement engine: fetch, timing, resource sizing,
                        SEO parsing, scoring, issues with evidence + fixes
  pagespeed.ts          Optional Google PageSpeed Insights (Lighthouse) client
public/
  shiviteq-logo.png     Shiviteq brand logo
```

## How scoring works

When `PAGESPEED_API_KEY` is set, the headline scores are Google's own
Lighthouse scores. The Shiviteq estimate below is the fallback and the
comparison line, calibrated against Google PageSpeed benchmarks in Dec 2026
(shiviteq.co.in: Google mobile Performance 94 / SEO 100, Shiviteq estimate
93 / 99 after calibration).

- **Speed score (estimate)** starts at 100 and deducts points for measured problems:
  slow TTFB, heavy HTML, total page weight, too many requests, render-blocking
  CSS/JS, missing compression, non-HTTPS, oversized or legacy-format images,
  missing lazy-loading/dimensions, many third-party domains, redirect chains,
  and heavy JavaScript. Every deduction is an issue in the report with the exact
  evidence and its point cost, so the score is fully explainable.
- **SEO score** is the weighted pass rate of 18 checks: title, meta description,
  H1, heading order, canonical, indexability, HTTPS, viewport, language, Open
  Graph, Twitter card, structured data, image alt text, robots.txt, sitemap,
  content depth, internal linking, and favicon.

Private/localhost addresses are blocked, fetches are time-boxed, and resource
sizing uses HEAD/range requests so checks stay fast.

## Turning on paid Pro reports

The UI already separates the free check from the Pro detailed report, and email
leads are captured. Two steps remain before charging real money:

1. **Gate the detail server-side.** Today `/api/check` returns the full report
   and the UI locks it behind a clearly labeled demo preview. For production,
   split it into a free summary response (scores, metrics, checklist, issue
   titles) and a detail endpoint that only returns evidence/fixes after payment
   is verified. Store checks in a database (Vercel Postgres, Neon, Supabase…)
   keyed by an unguessable report id.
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
