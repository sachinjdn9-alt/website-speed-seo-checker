import { NextResponse } from "next/server";
import { clientKey, currentUser, normalizeEmail, rateLimited, sameOrigin } from "@/lib/auth";
import {
  evaluateOrder, evaluatePayment, validEmail, verifyRazorpaySignature,
} from "@/lib/payment-core";
import {
  paymentConfig, paymentNotConfigured, razorpayFetch, readJson,
  saveEntitlementToAccount, withEntitlementCookie,
} from "@/lib/payment-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const generic = () => NextResponse.json(
  { error: "We could not verify this payment. If money was deducted, wait a few minutes and use Restore access with your email and payment ID, or contact support@shiviteq.co.in." },
  { status: 400 },
);

export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "Cross-site request rejected." }, { status: 403 });
  }
  const { configured, keySecret } = paymentConfig();
  if (!configured) return paymentNotConfigured();
  if (rateLimited(clientKey(request, "pay-verify"), 20, 60 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many attempts. Please try again later." }, { status: 429 });
  }
  const body = await readJson(request);
  const email = normalizeEmail(body?.email);
  const orderId = typeof body?.orderId === "string" ? body.orderId : "";
  const paymentId = typeof body?.paymentId === "string" ? body.paymentId : "";
  if (
    !validEmail(email) ||
    !/^order_[A-Za-z0-9]+$/.test(orderId) ||
    !/^pay_[A-Za-z0-9]+$/.test(paymentId)
  ) return generic();
  if (!verifyRazorpaySignature(orderId, paymentId, body?.signature, keySecret)) {
    return generic();
  }
  try {
    const [paymentRes, orderRes] = await Promise.all([
      razorpayFetch("/payments/" + encodeURIComponent(paymentId)),
      razorpayFetch("/orders/" + encodeURIComponent(orderId)),
    ]);
    if (paymentRes.status !== 200 || orderRes.status !== 200) return generic();
    if (paymentRes.json.order_id !== orderId) return generic();
    // Product + plan + email are checked against the order notes, so a
    // resume-builder payment at the same price cannot unlock Pro here.
    if (!evaluateOrder(orderRes.json, email)) return generic();
    const evaluated = evaluatePayment(paymentRes.json, email);
    if (!evaluated.ok) return generic();
    const user = await currentUser(request).catch(() => null);
    if (user && user.email === email) {
      await saveEntitlementToAccount(user, evaluated.entitlement);
    }
    // Idempotent: expiry derives from the payment itself, so a
    // duplicate verify issues the same entitlement.
    return withEntitlementCookie(
      NextResponse.json({
        paid: true,
        plan: "pro",
        expiresAt: new Date(evaluated.entitlement.exp * 1000).toISOString(),
        paymentId,
      }),
      evaluated.entitlement,
    );
  } catch {
    return generic();
  }
}
