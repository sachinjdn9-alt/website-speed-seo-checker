import { NextResponse } from "next/server";
import { paymentConfig, planForRequest } from "@/lib/payment-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const plan = await planForRequest(request);
  return NextResponse.json(
    {
      configured: paymentConfig().configured,
      paid: plan.paid,
      plan: plan.plan,
      expiresAt: plan.expiresAt,
      source: plan.source,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
