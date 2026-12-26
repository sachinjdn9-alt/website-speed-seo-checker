import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { PRO_PLAN } from "./plans.ts";

export const PRODUCT_ID = "shiviteq-speed-seo-checker";

export type Entitlement = {
  v: 1;
  product: typeof PRODUCT_ID;
  plan: "pro";
  exp: number; // unix seconds; Pro is 30 days, never lifetime
  paymentId: string;
  emailHash: string;
  iat: number;
};

export function normalizeEmail(v: unknown): string {
  return typeof v === "string" ? v.trim().toLowerCase().slice(0, 254) : "";
}
export function validEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 254;
}
export function emailHash(email: string): string {
  return createHash("sha256").update(normalizeEmail(email)).digest("hex");
}
function sign(payloadB64: string, secret: string): string {
  return createHmac("sha256", secret).update(payloadB64).digest("base64url");
}
export function issueEntitlementToken(ent: Entitlement, secret: string): string {
  const payload = Buffer.from(JSON.stringify(ent), "utf8").toString("base64url");
  return payload + "." + sign(payload, secret);
}
export function verifyEntitlementToken(
  token: unknown, secret: string, nowSec = Math.floor(Date.now() / 1000),
): Entitlement | null {
  if (typeof token !== "string" || !secret) return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const expected = Buffer.from(sign(parts[0], secret));
  const given = Buffer.from(parts[1]);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  let ent: Entitlement;
  try { ent = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")); } catch { return null; }
  if (!ent || ent.v !== 1 || ent.product !== PRODUCT_ID || ent.plan !== "pro") return null;
  if (typeof ent.paymentId !== "string" || !/^pay_[A-Za-z0-9]+$/.test(ent.paymentId)) return null;
  if (typeof ent.emailHash !== "string" || !/^[a-f0-9]{64}$/.test(ent.emailHash)) return null;
  if (typeof ent.iat !== "number" || !Number.isFinite(ent.iat)) return null;
  if (typeof ent.exp !== "number" || ent.exp <= nowSec) return null;
  return ent;
}
export function verifyRazorpaySignature(
  orderId: string, paymentId: string, signature: unknown, secret: string,
): boolean {
  if (typeof signature !== "string" || !/^[a-f0-9]{64}$/i.test(signature) || !secret) return false;
  const expected = createHmac("sha256", secret).update(orderId + "|" + paymentId).digest("hex");
  const a = Buffer.from(expected.toLowerCase());
  const b = Buffer.from(signature.toLowerCase());
  return a.length === b.length && timingSafeEqual(a, b);
}

export type RazorpayPayment = {
  id?: unknown; status?: unknown; amount?: unknown; currency?: unknown;
  email?: unknown; order_id?: unknown; created_at?: unknown; amount_refunded?: unknown;
};
export type PaymentEvaluation =
  | { ok: true; entitlement: Entitlement }
  | { ok: false; reason: "invalid" | "expired" };

// Server-side truth check for a payment fetched from Razorpay. Amount
// alone is not enough: the caller must also verify the order notes
// carry this product (see evaluateOrder), because the same Razorpay
// account sells the resume builder at the same ₹99 price.
export function evaluatePayment(
  payment: RazorpayPayment,
  expectedEmail: string,
  nowSec = Math.floor(Date.now() / 1000),
): PaymentEvaluation {
  const created = typeof payment.created_at === "number" ? payment.created_at : NaN;
  const ok =
    typeof payment.id === "string" && /^pay_[A-Za-z0-9]+$/.test(payment.id) &&
    payment.status === "captured" &&
    payment.amount === PRO_PLAN.amountPaise &&
    payment.currency === "INR" &&
    normalizeEmail(payment.email) === normalizeEmail(expectedEmail) &&
    validEmail(normalizeEmail(expectedEmail)) &&
    typeof payment.order_id === "string" && /^order_[A-Za-z0-9]+$/.test(payment.order_id) &&
    Number.isFinite(created) && created > 0 && created <= nowSec + 300 &&
    (payment.amount_refunded === undefined || payment.amount_refunded === 0);
  if (!ok) return { ok: false, reason: "invalid" };
  const exp = created + PRO_PLAN.days * 24 * 60 * 60;
  if (exp <= nowSec) return { ok: false, reason: "expired" };
  return {
    ok: true,
    entitlement: {
      v: 1, product: PRODUCT_ID, plan: "pro", exp,
      paymentId: payment.id as string,
      emailHash: emailHash(expectedEmail),
      iat: created,
    },
  };
}

export function evaluateOrder(
  order: { amount?: unknown; currency?: unknown; notes?: unknown },
  email: string,
): boolean {
  const notes = (order.notes && typeof order.notes === "object")
    ? order.notes as Record<string, unknown> : {};
  return order.amount === PRO_PLAN.amountPaise &&
    order.currency === "INR" &&
    notes.plan === "pro" &&
    notes.product === PRODUCT_ID &&
    notes.email_hash === emailHash(email);
}
