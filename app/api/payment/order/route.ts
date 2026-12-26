import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { clientKey, currentUser, genuineEmailProblem, normalizeEmail, rateLimited, sameOrigin } from "@/lib/auth";
import { emailHash, PRODUCT_ID } from "@/lib/payment-core";
import { paymentConfig, paymentNotConfigured, razorpayFetch, readJson } from "@/lib/payment-server";
import { PRO_PLAN } from "@/lib/plans";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "Cross-site request rejected." }, { status: 403 });
  }
  const { configured, keyId } = paymentConfig();
  if (!configured) return paymentNotConfigured();
  if (rateLimited(clientKey(request, "pay-order"), 10, 60 * 60 * 1000)) {
    return NextResponse.json(
      { error: "Too many payment attempts. Please try again later." },
      { status: 429 },
    );
  }
  const body = await readJson(request);
  // Logged-in checkout is locked to the account email so Pro lands on
  // the account. Guests enter their email and can claim later.
  const user = await currentUser(request).catch(() => null);
  const email = user ? user.email : normalizeEmail(body?.email);
  if (genuineEmailProblem(email)) {
    return NextResponse.json(
      { error: "Enter a valid genuine email for Pro access." },
      { status: 400 },
    );
  }
  try {
    const { status, json } = await razorpayFetch("/orders", {
      method: "POST",
      body: JSON.stringify({
        amount: PRO_PLAN.amountPaise,
        currency: "INR",
        receipt: "speed_pro_" + randomBytes(8).toString("hex"),
        notes: { plan: "pro", email_hash: emailHash(email), product: PRODUCT_ID },
      }),
    });
    if (status < 200 || status >= 300 || typeof json.id !== "string") {
      return NextResponse.json(
        { error: "Payment could not be started. Please try again." },
        { status: 502 },
      );
    }
    return NextResponse.json({
      keyId,
      orderId: json.id,
      amount: PRO_PLAN.amountPaise,
      currency: "INR",
      plan: "pro",
      email,
      name: "Shiviteq Speed & SEO Checker",
      description: "Pro plan, ₹99 for 30 days, no auto-renewal",
    });
  } catch {
    return NextResponse.json(
      { error: "Payment could not be started. Please try again." },
      { status: 502 },
    );
  }
}
