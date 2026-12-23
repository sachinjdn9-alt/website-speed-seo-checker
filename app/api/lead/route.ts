import { NextResponse } from "next/server";

export const runtime = "nodejs";

// Collects Pro-report interest emails. Set LEAD_WEBHOOK_URL to forward each
// lead as JSON to a CRM / sheet / your own API; without it the lead is only
// logged in the server console (visible in Vercel logs).
export async function POST(request: Request) {
  let email = "";
  let url = "";
  try {
    const body = (await request.json()) as { email?: unknown; url?: unknown };
    email = typeof body.email === "string" ? body.email.trim() : "";
    url = typeof body.url === "string" ? body.url.trim() : "";
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  }

  const lead = { email, url, at: new Date().toISOString() };
  const webhook = process.env.LEAD_WEBHOOK_URL;
  if (webhook) {
    try {
      await fetch(webhook, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(lead),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      console.error("Lead webhook failed", lead);
    }
  } else {
    console.log("Pro report lead", lead);
  }
  return NextResponse.json({ ok: true });
}
