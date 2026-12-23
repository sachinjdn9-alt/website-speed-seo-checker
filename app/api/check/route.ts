import { NextResponse } from "next/server";
import { runCheck } from "@/lib/engine";
import { fetchPageSpeed, type PageSpeedResult } from "@/lib/pagespeed";

// A full check (page fetch + resource sizing + optional Lighthouse) can
// take a while on slow sites; give it room on Vercel.
export const maxDuration = 60;
export const runtime = "nodejs";

export async function POST(request: Request) {
  let url = "";
  try {
    const body = (await request.json()) as { url?: unknown };
    url = typeof body.url === "string" ? body.url : "";
  } catch {
    return NextResponse.json({ error: "Send JSON like { \"url\": \"example.com\" }" }, { status: 400 });
  }
  if (!url.trim()) {
    return NextResponse.json({ error: "Enter a website URL first." }, { status: 400 });
  }

  try {
    const [result, psi] = await Promise.all([
      runCheck(url),
      fetchPageSpeed(url.startsWith("http") ? url : `https://${url.trim()}`, {
        apiKey: process.env.PAGESPEED_API_KEY,
      }).catch(
        (): PageSpeedResult | null => null,
      ),
    ]);
    // NOTE on the free/paid boundary: this response currently includes the
    // full detailed report and the UI locks it behind the Pro preview.
    // Before charging real money, split this into a free summary response
    // plus a detail endpoint that verifies payment (see README).
    return NextResponse.json({ result, psi });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The check failed. Please try again.";
    return NextResponse.json({ error: message }, { status: 422 });
  }
}
