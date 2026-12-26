import { NextResponse } from "next/server";
import { clientKey, currentUser, normalizeEmail, rateLimited, sameOrigin } from "@/lib/auth";
import { emailHash, validEmail } from "@/lib/payment-core";
import {
  paymentConfig, paymentNotConfigured, readJson,
  saveEntitlementToAccount, withEntitlementCookie,
} from "@/lib/payment-server";
import { fetchVerifiedPayment } from "@/lib/payment-verify-shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const generic = () => NextResponse.json(
  { error: "We could not restore access with those details. Check the email used at payment and the Razorpay payment ID (starts with pay_), or contact support@shiviteq.co.in." },
  { status: 400 },
);

export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "Cross-site request rejected." }, { status: 403 });
  }
  if (!paymentConfig().configured) return paymentNotConfigured();
  const body = await readJson(request);
  const user = await currentUser(request).catch(() => null);
  const email = user ? user.email : normalizeEmail(body?.email);
  const paymentId = typeof body?.paymentId === "string" ? body.paymentId.trim() : "";
  if (
    rateLimited(clientKey(request, "pay-restore"), 10, 60 * 60 * 1000) ||
    (validEmail(email) &&
      rateLimited(`pay-restore-email:${emailHash(email).slice(0, 16)}`, 5, 60 * 60 * 1000))
  ) {
    return NextResponse.json(
      { error: "Too many restore attempts. Please try again later." },
      { status: 429 },
    );
  }
  if (!validEmail(email) || !/^pay_[A-Za-z0-9]+$/.test(paymentId)) return generic();
  try {
    const evaluated = await fetchVerifiedPayment(paymentId, email);
    if (!evaluated.ok) {
      return NextResponse.json(
        { error: evaluated.reason === "expired"
          ? "That Pro payment has expired (30 days). Please buy Pro again for ₹99/month."
          : "We could not restore access with those details. Check the email used at payment and the Razorpay payment ID (starts with pay_), or contact support@shiviteq.co.in." },
        { status: 400 },
      );
    }
    if (user) await saveEntitlementToAccount(user, evaluated.entitlement);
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
