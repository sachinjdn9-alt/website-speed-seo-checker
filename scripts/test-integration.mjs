// Full HTTP integration: mocked SMTP (OTP capture) + mocked Razorpay,
// file store, production server. Run after `npm run build`.
//   npm run test:integration
import { spawn } from "node:child_process";
import { createHmac, randomBytes, scryptSync } from "node:crypto";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { SMTPServer } from "smtp-server";

let failures = 0;
function check(name, cond, extra = "") {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${cond ? "" : " " + extra}`);
  if (!cond) failures++;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- Mock SMTP: capture OTP codes by recipient ----
const mailByEmail = new Map();
const smtp = new SMTPServer({
  authOptional: true,
  onAuth(auth, session, callback) { callback(null, { user: auth.username }); },
  disabledCommands: ["STARTTLS"],
  onData(stream, session, callback) {
    let raw = "";
    stream.on("data", (c) => { raw += c; });
    stream.on("end", () => {
      const to = session.envelope.rcptTo[0]?.address?.toLowerCase();
      const match = raw.match(/\b(\d{6})\b/);
      if (to && match) mailByEmail.set(to, match[1]);
      callback();
    });
  },
});
await new Promise((r) => smtp.listen(0, "127.0.0.1", r));
const smtpPort = smtp.server.address().port;

// ---- Mock Razorpay ----
const orders = new Map();
const payments = new Map();
let orderSeq = 0;
const razorpay = createServer(async (req, res) => {
  let body = "";
  for await (const c of req) body += c;
  const json = body ? JSON.parse(body) : {};
  const send = (status, obj) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(obj));
  };
  if (req.method === "POST" && req.url === "/orders") {
    const id = "order_MOCK" + (++orderSeq);
    orders.set(id, { id, amount: json.amount, currency: json.currency, notes: json.notes });
    return send(200, orders.get(id));
  }
  if (req.method === "POST" && req.url === "/__seed") {
    if (json.order) orders.set(json.order.id, json.order);
    payments.set(json.payment.id, json.payment);
    return send(200, { ok: true });
  }
  const payMatch = req.url.match(/^\/payments\/(.+)$/);
  if (req.method === "GET" && payMatch) {
    const payment = payments.get(decodeURIComponent(payMatch[1]));
    return payment ? send(200, payment) : send(404, { error: "not found" });
  }
  const orderMatch = req.url.match(/^\/orders\/(.+)$/);
  if (req.method === "GET" && orderMatch) {
    const order = orders.get(decodeURIComponent(orderMatch[1]));
    return order ? send(200, order) : send(404, { error: "not found" });
  }
  return send(404, {});
});
await new Promise((r) => razorpay.listen(0, "127.0.0.1", r));
const rzpPort = razorpay.address().port;
const seed = (payload) => fetch(`http://127.0.0.1:${rzpPort}/__seed`, {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify(payload),
});

// ---- App server ----
const dataFile = path.join(mkdtempSync(path.join(tmpdir(), "checker-int-")), "data.json");
const adminSalt = randomBytes(16);
const adminHash = "scrypt$16384$8$1$" + adminSalt.toString("base64url") + "$" +
  scryptSync("temp-admin-pass-1", adminSalt, 64, { N: 16384, r: 8, p: 1 }).toString("base64url");
const PORT = 3217;
const BASE = `http://127.0.0.1:${PORT}`;
const env = {
  ...process.env,
  CHECKER_DATA_FILE: dataFile,
  DATABASE_URL: "",
  MAIL_HOST: "127.0.0.1", MAIL_PORT: String(smtpPort),
  MAIL_USERNAME: "support@shiviteq.co.in", MAIL_PASSWORD: "mock-mail-pass",
  MAIL_FROM_ADDRESS: "support@shiviteq.co.in",
  AUTH_SECRET: "integration-auth-secret-at-least-32-chars",
  NEXT_PUBLIC_RAZORPAY_KEY_ID: "rzp_test_mockkey123",
  RAZORPAY_KEY_SECRET: "mock-razorpay-secret",
  ENTITLEMENT_SIGNING_SECRET: "integration-signing-secret-at-least-32c",
  RAZORPAY_API_BASE_URL: `http://127.0.0.1:${rzpPort}`,
  ADMIN_USERNAME: "shiviteqadmin",
  ADMIN_PASSWORD_HASH: adminHash,
  NEXT_PUBLIC_RECAPTCHA_SITE_KEY: "", RECAPTCHA_SECRET_KEY: "",
  NEXT_PUBLIC_GA_ID: "",
};
const server = spawn("node_modules/.bin/next", ["start", "-p", String(PORT)], {
  env, stdio: ["ignore", "pipe", "pipe"],
});
let serverLog = "";
server.stdout.on("data", (c) => { serverLog += c; });
server.stderr.on("data", (c) => { serverLog += c; });

function jar() {
  const cookies = new Map();
  const ua = `integration/${Date.now()}-${Math.random()}`;
  return {
    async fetch(pathname, options = {}) {
      const res = await fetch(BASE + pathname, {
        ...options,
        headers: {
          "content-type": "application/json",
          "user-agent": ua,
          origin: BASE,
          ...(cookies.size
            ? { cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join("; ") } : {}),
          ...(options.headers ?? {}),
        },
      });
      const setCookies = res.headers.getSetCookie?.() ?? [];
      for (const sc of setCookies) {
        const [pair] = sc.split(";");
        const idx = pair.indexOf("=");
        const name = pair.slice(0, idx).trim();
        const value = pair.slice(idx + 1).trim();
        if (value) cookies.set(name, value); else cookies.delete(name);
      }
      return res;
    },
  };
}
const post = (j, pathname, body) =>
  j.fetch(pathname, { method: "POST", body: JSON.stringify(body) });

try {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(BASE + "/api/auth/me");
      if (res.ok) break;
    } catch { /* not up yet */ }
    await sleep(500);
  }

  const home = await (await fetch(BASE + "/")).text();
  check("pricing shows ₹99/month", home.includes("₹99") && home.includes("/month"));
  check("no Lifetime plan in UI", !/Lifetime/.test(home));
  check("no auto-renewal claim", /no auto-renewal/i.test(home));

  const anon = jar();
  const me0 = await (await anon.fetch("/api/auth/me")).json();
  check("otp configured", me0.otpConfigured === true, JSON.stringify(me0));
  check("payment configured", me0.paymentConfigured === true);

  // OTP login (free account)
  const emailA = "int-a@gmail.com";
  const reqCode = await post(anon, "/api/auth/request-code", { email: emailA });
  check("otp request ok", reqCode.ok, await reqCode.clone().text().catch(() => ""));
  await sleep(300);
  const codeA = mailByEmail.get(emailA);
  check("otp email captured", /^\d{6}$/.test(codeA ?? ""), String(codeA));
  const wrong = await post(anon, "/api/auth/verify-code",
    { email: emailA, code: codeA === "000000" ? "111111" : "000000" });
  check("wrong otp rejected", wrong.status === 400);
  const login = await post(anon, "/api/auth/verify-code", { email: emailA, code: codeA });
  const loginData = await login.json();
  check("otp login free account",
    login.ok && loginData.user?.email === emailA && loginData.user?.plan === "free",
    JSON.stringify(loginData));
  const userA = anon;

  // Free check: detailed SEO yes, advanced no, PDF blocked
  const checkRes = await post(userA, "/api/check", { url: "example.com" });
  const checkData = await checkRes.json();
  check("free check ok", checkRes.ok && Boolean(checkData.result),
    JSON.stringify(checkData).slice(0, 300));
  check("free tier + advanced locked",
    checkData.tier === "free" && checkData.advancedLocked === true &&
    checkData.result?.advancedSeo === null);
  check("free detailed SEO present",
    (checkData.result?.seoChecks?.length ?? 0) > 0);
  const reportId = checkData.reportId;
  check("free report saved", Boolean(reportId));
  const pdfFree = await userA.fetch(`/api/reports/${reportId}/pdf`);
  check("free PDF blocked 402", pdfFree.status === 402, String(pdfFree.status));

  // Free daily quota: seed usage to limit, next check 402
  const data = JSON.parse(readFileSync(dataFile, "utf8"));
  const today = new Date().toISOString().slice(0, 10);
  data.checkUsage[`${loginData.user.id}:${today}`] = 10;
  writeFileSync(dataFile, JSON.stringify(data));
  const quotaRes = await post(userA, "/api/check", { url: "example.com" });
  const quotaData = await quotaRes.json();
  check("free daily quota 402 proRequired",
    quotaRes.status === 402 && quotaData.proRequired === true,
    JSON.stringify(quotaData));

  // Checkout Pro ₹99
  const orderRes = await post(userA, "/api/payment/order", { email: "ignored@gmail.com" });
  const order = await orderRes.json();
  check("order created fixed ₹99", orderRes.ok && order.amount === 9900 && order.plan === "pro",
    JSON.stringify(order));
  const paymentId = "pay_INTTEST1";
  await seed({
    payment: {
      id: paymentId, status: "captured", amount: 9900, currency: "INR",
      email: emailA, order_id: order.orderId,
      created_at: Math.floor(Date.now() / 1000), amount_refunded: 0,
    },
  });
  const signature = createHmac("sha256", "mock-razorpay-secret")
    .update(`${order.orderId}|${paymentId}`).digest("hex");
  const badVerify = await post(userA, "/api/payment/verify", {
    email: emailA, orderId: order.orderId, paymentId, signature: "0".repeat(64),
  });
  check("bad signature rejected", badVerify.status === 400);
  const verify = await post(userA, "/api/payment/verify", {
    email: emailA, orderId: order.orderId, paymentId, signature,
  });
  const verifyData = await verify.json();
  check("payment verified Pro", verify.ok && verifyData.plan === "pro",
    JSON.stringify(verifyData));
  const status = await (await userA.fetch("/api/payment/status")).json();
  check("status account Pro", status.paid && status.source === "account",
    JSON.stringify(status));

  // Pro check: advanced present, quota bypassed, PDF works
  const proCheck = await post(userA, "/api/check", { url: "example.com" });
  const proData = await proCheck.json();
  check("pro check unlimited + advanced",
    proCheck.ok && proData.tier === "pro" && Boolean(proData.result?.advancedSeo),
    JSON.stringify(proData).slice(0, 300));
  const pdfPro = await userA.fetch(`/api/reports/${proData.reportId}/pdf`);
  const pdfBytes = Buffer.from(await pdfPro.arrayBuffer());
  check("pro PDF downloads",
    pdfPro.ok && pdfBytes.subarray(0, 5).toString() === "%PDF-",
    String(pdfPro.status));

  // Guest restore + claim conflict + cross-product rejection
  const guest = jar();
  const restore = await post(guest, "/api/payment/restore",
    { email: emailA, paymentId });
  check("guest restore Pro cookie", restore.ok, String(restore.status));
  const guestStatus = await (await guest.fetch("/api/payment/status")).json();
  check("guest status cookie Pro", guestStatus.paid && guestStatus.source === "cookie");

  const emailB = "int-b@gmail.com";
  const userB = jar();
  await post(userB, "/api/auth/request-code", { email: emailB });
  await sleep(300);
  await post(userB, "/api/auth/verify-code",
    { email: emailB, code: mailByEmail.get(emailB) });
  const claimWrong = await post(userB, "/api/payment/claim", { paymentId });
  check("claim with wrong email rejected", claimWrong.status === 400);
  const stolen = await userB.fetch(`/api/reports/${reportId}`);
  check("cross-account report 404", stolen.status === 404);

  // Resume-builder payment at same price must not unlock checker Pro
  const { createHash } = await import("node:crypto");
  const emailHash = createHash("sha256").update(emailB).digest("hex");
  await seed({
    order: {
      id: "order_RESUME1", amount: 9900, currency: "INR",
      notes: { plan: "pro", product: "shiviteq-ai-resume-builder", email_hash: emailHash },
    },
    payment: {
      id: "pay_RESUME1", status: "captured", amount: 9900, currency: "INR",
      email: emailB, order_id: "order_RESUME1",
      created_at: Math.floor(Date.now() / 1000), amount_refunded: 0,
    },
  });
  const crossRestore = await post(jar(), "/api/payment/restore",
    { email: emailB, paymentId: "pay_RESUME1" });
  check("resume payment cannot restore checker Pro", crossRestore.status === 400);

  // Expired checker payment
  await seed({
    order: {
      id: "order_OLD1", amount: 9900, currency: "INR",
      notes: { plan: "pro", product: "shiviteq-speed-seo-checker", email_hash: emailHash },
    },
    payment: {
      id: "pay_OLD1", status: "captured", amount: 9900, currency: "INR",
      email: emailB, order_id: "order_OLD1",
      created_at: Math.floor(Date.now() / 1000) - 31 * 86400, amount_refunded: 0,
    },
  });
  const expired = await post(jar(), "/api/payment/restore",
    { email: emailB, paymentId: "pay_OLD1" });
  const expiredData = await expired.json();
  check("expired Pro restore rejected with message",
    expired.status === 400 && /expired/.test(expiredData.error ?? ""));

  // Admin: login temp, dashboard blocked, change, grant, revoke
  const admin = jar();
  const adminLogin = await post(admin, "/api/admin/login",
    { username: "shiviteqadmin", password: "temp-admin-pass-1" });
  const adminData = await adminLogin.json();
  check("admin temp login must change",
    adminLogin.ok && adminData.mustChangePassword === true && Boolean(adminData.csrf),
    JSON.stringify(adminData));
  const dashBlocked = await admin.fetch("/api/admin/dashboard");
  check("dashboard blocked before password change", dashBlocked.status === 403);
  const change = await post(admin, "/api/admin/change-password", {
    csrf: adminData.csrf,
    currentPassword: "temp-admin-pass-1",
    newPassword: "new-admin-password-123",
  });
  check("admin password changed", change.ok, String(change.status));
  const dash = await (await admin.fetch("/api/admin/dashboard")).json();
  check("dashboard counts/users/payments",
    dash.counts?.users >= 2 && dash.counts?.proUsers >= 1 &&
    dash.users?.some((u) => u.email === emailA) &&
    dash.payments?.some((pay) => pay.paymentId === paymentId),
    JSON.stringify(dash.counts));
  const grant = await post(admin, "/api/admin/users/plan", {
    csrf: adminData.csrf, action: "grant", email: emailB, days: 30,
  });
  const grantData = await grant.json();
  check("admin grants Pro", grant.ok && Boolean(grantData.paymentId),
    JSON.stringify(grantData));
  const statusB = await (await userB.fetch("/api/payment/status")).json();
  check("granted user is Pro", statusB.paid === true, JSON.stringify(statusB));
  const revoke = await post(admin, "/api/admin/users/plan", {
    csrf: adminData.csrf, action: "revoke",
    userId: dash.users.find((u) => u.email === emailB)?.id ??
      (await (await admin.fetch("/api/admin/dashboard")).json())
        .users.find((u) => u.email === emailB).id,
    paymentId: grantData.paymentId,
  });
  check("admin revokes Pro", revoke.ok, String(revoke.status));
  const noCsrf = await post(admin, "/api/admin/users/plan",
    { action: "grant", email: emailB, days: 30 });
  check("admin mutation without CSRF rejected", noCsrf.status === 403);

  // Legal pages
  for (const page of ["/terms", "/privacy", "/refund", "/contact", "/admin"]) {
    const res = await fetch(BASE + page);
    const text = await res.text();
    check(`page ${page} loads`, res.ok && text.length > 500);
    if (page === "/terms") {
      check("terms Pro ₹99/month no Lifetime",
        text.includes("₹99/month") && !/Lifetime/.test(text));
    }
  }

  // Delete account
  const del = await userB.fetch("/api/auth/account", {
    method: "DELETE", body: JSON.stringify({ confirm: "DELETE" }),
  });
  check("delete account", del.ok, String(del.status));
  const meAfter = await (await userB.fetch("/api/auth/me")).json();
  check("deleted account logged out", meAfter.user === null);
} catch (error) {
  failures++;
  console.error("INTEGRATION ERROR", error);
  console.error(serverLog.slice(-2000));
} finally {
  server.kill("SIGTERM");
  smtp.close();
  razorpay.close();
}

console.log(failures ? `\n${failures} FAILURE(S)` : "\nALL INTEGRATION TESTS PASSED");
process.exit(failures ? 1 : 0);
