import { NextResponse } from "next/server";
import { currentUser, sameOrigin } from "@/lib/auth";
import { redactForTier } from "@/lib/access";
import { planForRequest } from "@/lib/payment-server";
import { StoreNotConfiguredError, getStore } from "@/lib/store";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await currentUser(request);
    if (!user) {
      return NextResponse.json({ error: "Log in to open saved reports." }, { status: 401 });
    }
    const { id } = await params;
    // Owner-scoped lookup: another user's report id returns 404, so report
    // existence is not leaked across accounts.
    const report = await getStore().getReport(user.id, id);
    if (!report) {
      return NextResponse.json({ error: "Report not found." }, { status: 404 });
    }
    return NextResponse.json({
      report: {
        id: report.id,
        url: report.url,
        finalUrl: report.finalUrl,
        speedScore: report.speedScore,
        seoScore: report.seoScore,
        createdAt: report.createdAt,
result: redactForTier(
          report.result,
          (await planForRequest(request, user)).paid ? "pro" : "free",
        ),
      },
    });
  } catch (error) {
    if (error instanceof StoreNotConfiguredError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    console.error("Get report failed", error);
    return NextResponse.json({ error: "Could not load that report." }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "Cross-site request rejected." }, { status: 403 });
  }
  try {
    const user = await currentUser(request);
    if (!user) {
      return NextResponse.json({ error: "Log in first." }, { status: 401 });
    }
    const { id } = await params;
    const deleted = await getStore().deleteReport(user.id, id);
    if (!deleted) {
      return NextResponse.json({ error: "Report not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof StoreNotConfiguredError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    console.error("Delete report failed", error);
    return NextResponse.json({ error: "Could not delete that report." }, { status: 500 });
  }
}
