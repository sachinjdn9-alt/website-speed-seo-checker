// End-to-end smoke test against a running checker (dev or production build).
//
//   npm run build
//   CHECKER_DATA_FILE=/tmp/checker-test.json npm run start -- -p 3100
//   BASE_URL=http://127.0.0.1:3100 npm run test:smoke
//
// Verifies: anonymous speed detail free + detailed SEO redaction, 2-free-checks quota then
// sign-up required, register/login/logout, saved history, owner-only
// report + PDF access, advanced SEO fields. Run WITHOUT reCAPTCHA env
// keys (captcha would correctly block these token-less requests).
// Each jar sends a unique user-agent so the IP+UA quota key is isolated
// per run and per visitor.

const BASE = process.env.BASE_URL ?? "http://127.0.0.1:3100";
const CHECK_URL = process.env.CHECK_URL ?? "example.com";
let failures = 0;

function check(name, condition, extra = "") {
  if (condition) {
    console.log(`PASS  ${name}`);
  } else {
    failures++;
    console.error(`FAIL  ${name} ${extra}`);
  }
}

let jarCount = 0;
function jar() {
  let cookie = "";
  const ua = `smoke-test/${Date.now()}-${jarCount++}`;
  return {
    async fetch(path, options = {}) {
      const res = await fetch(`${BASE}${path}`, {
        ...options,
        headers: {
          "content-type": "application/json",
          "user-agent": ua,
          ...(cookie ? { cookie } : {}),
          ...(options.headers ?? {}),
        },
      });
      const setCookie = res.headers.get("set-cookie");
      if (setCookie) cookie = setCookie.split(";")[0];
      return res;
    },
  };
}

const stamp = Date.now();
const emailA = `smoke-a-${stamp}@gmail.com`;
const emailB = `smoke-b-${stamp}@gmail.com`;
const password = "smoke-test-password-1";

// 1. Anonymous check: speed detail free, detailed SEO redacted server-side.
{
  const anon = jar();
  const res = await anon.fetch("/api/check", {
    method: "POST",
    body: JSON.stringify({ url: CHECK_URL }),
  });
  const data = await res.json();
  check("anonymous check succeeds", res.ok && Boolean(data.result), JSON.stringify(data).slice(0, 200));
  check("anonymous detailLocked", data.detailLocked === true);
  check(
    "anonymous issues are speed-only with free evidence/fixes",
    (data.result?.issues ?? []).every((issue) => issue.category === "speed") &&
      ((data.result?.issues ?? []).length === 0 ||
        (data.result.issues[0].evidence.length > 0 && data.result.issues[0].fix.length > 0)),
  );
  check(
    "anonymous detailed SEO withheld, score kept",
    typeof data.result?.seoScore === "number" &&
      data.result.advancedSeo === null &&
      data.result.seoChecks.length === 0 &&
      data.result.seoDetail.headings.length === 0 &&
      data.result.metrics.pageTitle === null &&
      typeof data.result.seoIssueCount === "number",
  );
  check("first free check leaves 1 remaining", data.freeChecksRemaining === 1,
    JSON.stringify(data.freeChecksRemaining));

  const second = await anon.fetch("/api/check", {
    method: "POST",
    body: JSON.stringify({ url: CHECK_URL }),
  });
  const secondData = await second.json();
  check("second free check succeeds, 0 remaining",
    second.ok && secondData.freeChecksRemaining === 0,
    JSON.stringify(secondData).slice(0, 200));

  const third = await anon.fetch("/api/check", {
    method: "POST",
    body: JSON.stringify({ url: CHECK_URL }),
  });
  const thirdData = await third.json();
  check("third anonymous check requires sign-up (401)",
    third.status === 401 && thirdData.signupRequired === true,
    JSON.stringify(thirdData).slice(0, 200));

  const failed = jar();
  const bad = await failed.fetch("/api/check", {
    method: "POST",
    body: JSON.stringify({ url: "http://127.0.0.1/" }),
  });
  check("private-address check rejected", !bad.ok, `status=${bad.status}`);
  const afterBad = await failed.fetch("/api/check", {
    method: "POST",
    body: JSON.stringify({ url: CHECK_URL }),
  });
  const afterBadData = await afterBad.json();
  check("failed check does not burn a free slot",
    afterBad.ok && afterBadData.freeChecksRemaining === 1,
    JSON.stringify(afterBadData).slice(0, 200));

  check("anonymous advanced SEO absent", data.result?.advancedSeo === null);
}

// 2. Register user A, run a check, verify save + detail + PDF.
const userA = jar();
let reportId = null;
{
  const res = await userA.fetch("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ email: emailA, password, name: "Smoke A" }),
  });
  const data = await res.json();
  check("register A", res.status === 201 && data.user?.email === emailA, JSON.stringify(data));

  const dup = await jar().fetch("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ email: emailA, password }),
  });
  check("duplicate register rejected (409)", dup.status === 409);

  const me = await (await userA.fetch("/api/auth/me")).json();
  check("me returns A", me.user?.email === emailA);

  const res2 = await userA.fetch("/api/check", {
    method: "POST",
    body: JSON.stringify({ url: CHECK_URL }),
  });
  const data2 = await res2.json();
  reportId = data2.reportId;
  check("logged-in check unlocks detail", data2.detailLocked === false);
  check("logged-in check saved (reportId)", Boolean(reportId));
  check(
    "logged-in issue detail present",
    (data2.result?.issues ?? []).some((issue) => issue.evidence.length > 0 && issue.fix.length > 0) ||
      (data2.result?.issues ?? []).length === 0,
  );
  check(
    "logged-in detailed SEO present with honest ranking",
    Boolean(data2.result?.advancedSeo) &&
      data2.result.advancedSeo.ranking.status === "unavailable" &&
      Array.isArray(data2.result.advancedSeo.keywords) &&
      data2.result.seoChecks.length > 0,
  );
  const disposable = await jar().fetch("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ email: `smoke-${stamp}@mailinator.com`, password }),
  });
  check("disposable email rejected (400)", disposable.status === 400);
  const fake = await jar().fetch("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ email: "not-an-email", password }),
  });
  check("invalid email rejected (400)", fake.status === 400);

  const list = await (await userA.fetch("/api/reports")).json();
  check("saved history lists the report", (list.reports ?? []).some((r) => r.id === reportId));

  const one = await userA.fetch(`/api/reports/${reportId}`);
  check("owner can open saved report", one.ok);

  const pdfRes = await userA.fetch(`/api/reports/${reportId}/pdf`);
  const pdf = Buffer.from(await pdfRes.arrayBuffer());
  check(
    "owner PDF downloads and is a real PDF",
    pdfRes.ok &&
      (pdfRes.headers.get("content-type") ?? "").includes("application/pdf") &&
      pdf.subarray(0, 5).toString() === "%PDF-" &&
      pdf.length > 2000,
    `status=${pdfRes.status} bytes=${pdf.length}`,
  );
}

// 3. User B cannot touch A's report or PDF.
{
  const userB = jar();
  const res = await userB.fetch("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ email: emailB, password }),
  });
  check("register B", res.status === 201);
  const list = await (await userB.fetch("/api/reports")).json();
  check("B history is empty", (list.reports ?? []).length === 0);
  const stolen = await userB.fetch(`/api/reports/${reportId}`);
  check("B cannot open A's report (404)", stolen.status === 404);
  const stolenPdf = await userB.fetch(`/api/reports/${reportId}/pdf`);
  check("B cannot download A's PDF (404)", stolenPdf.status === 404);
  const deleted = await userB.fetch(`/api/reports/${reportId}`, { method: "DELETE" });
  check("B cannot delete A's report (404)", deleted.status === 404);
}

// 4. Wrong password, logout, anonymous gates.
{
  const wrong = await jar().fetch("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: emailA, password: "wrong-password-123" }),
  });
  check("wrong password rejected (401)", wrong.status === 401);

  const login = jar();
  const ok = await login.fetch("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: emailA, password }),
  });
  check("login A works", ok.ok);
  await login.fetch("/api/auth/logout", { method: "POST" });
  const me = await (await login.fetch("/api/auth/me")).json();
  check("after logout me is null", me.user === null);
  const reports = await login.fetch("/api/reports");
  check("after logout reports require login (401)", reports.status === 401);
}

console.log(failures ? `\n${failures} FAILURE(S)` : "\nALL SMOKE TESTS PASSED");
process.exit(failures ? 1 : 0);
