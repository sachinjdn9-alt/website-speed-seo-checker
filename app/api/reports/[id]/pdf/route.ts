import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { buildReportPdf, reportPdfFilename } from "@/lib/pdf";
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
      return NextResponse.json(
        { error: "Log in to download the PDF report." },
        { status: 401 },
      );
    }
const plan = await planForRequest(request, user);
    if (!plan.paid) {
      return NextResponse.json(
        { error: "PDF export is a Pro feature (₹99/month). Upgrade to download PDF reports.", proRequired: true },
        { status: 402 },
      );
    }
    const { id } = await params;
    const report = await getStore().getReport(user.id, id);
    if (!report) {
      return NextResponse.json({ error: "Report not found." }, { status: 404 });
    }
    const pdf = buildReportPdf(report.result);
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="${reportPdfFilename(report.result)}"`,
        "content-length": String(pdf.length),
        "cache-control": "private, no-store",
      },
    });
  } catch (error) {
    if (error instanceof StoreNotConfiguredError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    console.error("PDF export failed", error);
    return NextResponse.json({ error: "Could not generate the PDF." }, { status: 500 });
  }
}
