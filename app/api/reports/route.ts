import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { ACCESS } from "@/lib/access";
import { planForRequest } from "@/lib/payment-server";
import { StoreNotConfiguredError, getStore } from "@/lib/store";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const user = await currentUser(request);
    if (!user) {
      return NextResponse.json({ error: "Log in to see saved reports." }, { status: 401 });
    }
    const plan = await planForRequest(request, user);
    const reports = await getStore().listReports(
      user.id, plan.paid ? ACCESS.proHistory : ACCESS.freeHistory,
    );
    return NextResponse.json({ reports });
  } catch (error) {
    if (error instanceof StoreNotConfiguredError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    console.error("List reports failed", error);
    return NextResponse.json({ error: "Could not load saved reports." }, { status: 500 });
  }
}
