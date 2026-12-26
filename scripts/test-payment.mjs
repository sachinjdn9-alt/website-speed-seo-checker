// Unit tests: Pro-only payment core, OTP core, mailer env, access tiers.
import { createHmac } from "node:crypto";
import {
  PRODUCT_ID, evaluateOrder, evaluatePayment, emailHash,
  issueEntitlementToken, verifyEntitlementToken, verifyRazorpaySignature,
} from "../lib/payment-core.ts";
import { generateOtp, hashOtp, otpMatches } from "../lib/otp-core.ts";
import { mailConfigFromEnv, createMailer } from "../lib/mailer.ts";
import { redactForTier } from "../lib/access.ts";
import { PRO_PLAN } from "../lib/plans.ts";

let failures = 0;
function check(name, cond) {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures++;
}

check("Pro is ₹99 for 30 days", PRO_PLAN.amountPaise === 9900 && PRO_PLAN.days === 30);
check("price label is ₹99/month", PRO_PLAN.priceLabel === "₹99/month");

const now = Math.floor(Date.now() / 1000);
const email = "buyer@example.org";
const payment = {
  id: "pay_ABC123", status: "captured", amount: 9900, currency: "INR",
  email, order_id: "order_XYZ789", created_at: now - 60, amount_refunded: 0,
};
const evaluated = evaluatePayment(payment, email, now);
check("captured ₹99 payment evaluates", evaluated.ok);
check("expiry is payment + 30 days",
  evaluated.ok && evaluated.entitlement.exp === now - 60 + 30 * 86400);
check("wrong amount rejected", !evaluatePayment({ ...payment, amount: 49900 }, email, now).ok);
check("wrong email rejected", !evaluatePayment(payment, "other@example.org", now).ok);
check("uncaptured rejected", !evaluatePayment({ ...payment, status: "authorized" }, email, now).ok);
check("refunded rejected", !evaluatePayment({ ...payment, amount_refunded: 9900 }, email, now).ok);
check("expired Pro rejected",
  evaluatePayment({ ...payment, created_at: now - 31 * 86400 }, email, now).reason === "expired");

const order = {
  amount: 9900, currency: "INR",
  notes: { plan: "pro", product: PRODUCT_ID, email_hash: emailHash(email) },
};
check("checker order accepted", evaluateOrder(order, email));
check("resume-builder order rejected (same price, other product)",
  !evaluateOrder({ ...order, notes: { ...order.notes, product: "shiviteq-ai-resume-builder" } }, email));
check("order wrong email rejected", !evaluateOrder(order, "other@example.org"));

const secret = "test-signing-secret-at-least-32-chars-long";
const token = issueEntitlementToken(evaluated.entitlement, secret);
check("entitlement token verifies", verifyEntitlementToken(token, secret, now)?.plan === "pro");
check("tampered token rejected",
  verifyEntitlementToken(token.slice(0, -2) + "aa", secret, now) === null);
check("expired token rejected",
  verifyEntitlementToken(token, secret, now + 31 * 86400) === null);
check("wrong secret rejected", verifyEntitlementToken(token, "x".repeat(32), now) === null);

const sig = createHmac("sha256", "rzp-secret")
  .update("order_XYZ789|pay_ABC123").digest("hex");
check("razorpay signature verifies",
  verifyRazorpaySignature("order_XYZ789", "pay_ABC123", sig, "rzp-secret"));
check("bad signature rejected",
  !verifyRazorpaySignature("order_XYZ789", "pay_ABC123", "0".repeat(64), "rzp-secret"));

const code = generateOtp();
check("otp is 6 digits", /^\d{6}$/.test(code));
const hashed = hashOtp(email, code, secret);
check("otp hash matches", otpMatches(email, code, hashed, secret));
check("otp wrong code rejected", !otpMatches(email, "000000" === code ? "111111" : "000000", hashed, secret));
check("otp wrong email rejected", !otpMatches("other@example.org", code, hashed, secret));
check("otp hash is not the code", !hashed.includes(code) || hashed.length === 64);

const mail = mailConfigFromEnv({
  MAIL_HOST: "smtp.hostinger.com", MAIL_PORT: "465",
  MAIL_USERNAME: "support@shiviteq.co.in", MAIL_PASSWORD: "x",
  MAIL_FROM_ADDRESS: "support@shiviteq.co.in",
});
check("Hostinger MAIL_* fallback", mail.smtpHost === "smtp.hostinger.com" && mail.smtpPort === 465);
const mail2 = mailConfigFromEnv({
  SMTP_HOST: "smtp.example.com", MAIL_HOST: "smtp.hostinger.com",
  SMTP_USER: "u", SMTP_PASS: "p", SMTP_FROM: "f@example.com",
});
check("SMTP_* wins over MAIL_*", mail2.smtpHost === "smtp.example.com");
check("mailer unconfigured without env", createMailer({}).configured === false);
check("mailer configured with MAIL_*", createMailer({
  MAIL_HOST: "smtp.hostinger.com", MAIL_PORT: "465",
  MAIL_USERNAME: "support@shiviteq.co.in", MAIL_PASSWORD: "x",
  MAIL_FROM_ADDRESS: "support@shiviteq.co.in",
}).configured === true);

const fakeResult = {
  seoScore: 80, seoIssueCount: 1,
  metrics: { wordCount: 500, internalLinks: 3, externalLinks: 1, pageTitle: "T", metaDescription: "D", robotsTxtFound: true, sitemapFound: true },
  issues: [
    { category: "speed", title: "Slow" },
    { category: "seo", title: "No meta" },
  ],
  seoChecks: [{ id: "title" }],
  seoDetail: { headings: [{ level: 1, text: "Hi" }], ogImage: "x" },
  advancedSeo: { keywords: [{ phrase: "shoes" }] },
  profiles: {
    mobile: { metrics: { wordCount: 500, internalLinks: 3, externalLinks: 1, pageTitle: "T", metaDescription: "D", robotsTxtFound: true, sitemapFound: true }, issues: [{ category: "speed" }, { category: "seo" }] },
    desktop: { metrics: { wordCount: 500, internalLinks: 3, externalLinks: 1, pageTitle: "T", metaDescription: "D", robotsTxtFound: true, sitemapFound: true }, issues: [{ category: "seo" }] },
  },
};
const anon = redactForTier(fakeResult, "anonymous");
check("anonymous: SEO score kept, detail withheld",
  anon.seoScore === 80 && anon.advancedSeo === null && anon.seoChecks.length === 0 &&
  anon.issues.every((i) => i.category === "speed") && anon.metrics.pageTitle === null &&
  anon.profiles.desktop.issues.length === 0);
const free = redactForTier(fakeResult, "free");
check("free: detailed SEO kept, advanced withheld",
  free.seoChecks.length === 1 && free.issues.length === 2 && free.advancedSeo === null);
const pro = redactForTier(fakeResult, "pro");
check("pro: everything kept", pro.advancedSeo !== null && pro.issues.length === 2);

console.log(failures ? `\n${failures} FAILURE(S)` : "\nALL PAYMENT/OTP/ACCESS TESTS PASSED");
process.exit(failures ? 1 : 0);
