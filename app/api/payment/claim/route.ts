import { NextResponse } from "next/server";
import { clientKey, currentUser, rateLimited, sameOrigin } from "@/lib/auth";
import {
  paymentConfig, paymentNotConfigured, planForRequest, readJson,
  saveEntitlementToAccount, withEntitlementCookie,
} from "@/lib/payment-server";
import { fetchVerifiedPayment } from "@/lib/payment-verify-shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const generic = () => NextResponse.json(
  { error: "We could not claim that payment for this account. The payment email must match your login email. Check the Razorpay payment ID (starts with pay_), or contact support@shiviteq.co.in." },
  { status: 400 },
);

// Claim a guest payment into the logged-in account. Re-verified with
// Razorpay, product-checked, and the payment email must match.
export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "Cross-site request rejected." }, { status: 403 });
  }
  if (!paymentConfig().configured) return paymentNotConfigured();
  const user = await currentUser(request).catch(() => null);
  if (!user) return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  if (rateLimited(clientKey(request, "pay-claim"), 10, 60 * 60 * 1000)) {
    return NextResponse.json(
      { error: "Too many claim attempts. Please try again later." },
      { status: 429 },
    );
  }
  const body = await readJson(request);
  const paymentId = typeof body?.paymentId === "string" ? body.paymentId.trim() : "";
  if (!/^pay_[A-Za-z0-9]+$/.test(paymentId)) return generic();
  try {
    const evaluated = await fetchVerifiedPayment(paymentId, user.email);
    if (!evaluated.ok) {
      return NextResponse.json(
        { error: evaluated.reason === "expired"
          ? "That Pro payment has expired (30 days). Please buy Pro again for ₹99/month."
          : "We could not claim that payment for this account. The payment email must match your login email. Check the Razorpay payment ID (starts with pay_), or contact support@shiviteq.co.in." },
        { status: 400 },
      );
    }
    const saved = await saveEntitlementToAccount(user, evaluated.entitlement);
    if (saved === "conflict") {
      return NextResponse.json(
        { error: "That payment is already linked to another account. Contact support@shiviteq.co.in if this is wrong." },
        { status: 409 },
      );
    }
    if (saved === "error") {
      return NextResponse.json(
        { error: "Payment verified, but saving it to your account failed. Please try again." },
        { status: 502 },
      );
    }
    const plan = await planForRequest(request, user);
    return withEntitlementCookie(
      NextResponse.json({
        ok: true,
        paid: plan.paid,
        plan: plan.plan,
        expiresAt: plan.expiresAt,
        paymentId,
        message: "Payment claimed. Pro is now saved to your account.",
      }),
      evaluated.entitlement,
    );
  } catch {
    return generic();
  }
}
