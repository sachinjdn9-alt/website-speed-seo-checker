import { NextResponse } from "next/server";
import { clientKey, genuineEmailProblem, normalizeEmail, rateLimited, sameOrigin } from "@/lib/auth";

export const runtime = "nodejs";

// Collects Pro-report interest emails. Set LEAD_WEBHOOK_URL to forward each
// lead as JSON to a CRM / sheet / your own API; without it the lead is only
// logged in the server console (visible in Vercel logs).
export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "Cross-site request rejected." }, { status: 403 });
  }
  if (rateLimited(clientKey(request, "lead"), 10, 60 * 60 * 1000)) {
    return NextResponse.json(
      { error: "Too many requests. Please wait a while and try again." },
      { status: 429 },
    );
  }
  let email = "";
  let url = "";
  try {
    const body = (await request.json()) as { email?: unknown; url?: unknown };
    email = normalizeEmail(body.email);
    url = typeof body.url === "string" ? body.url.trim().slice(0, 2048) : "";
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const emailProblem = genuineEmailProblem(email);
  if (emailProblem) {
    return NextResponse.json({ error: emailProblem }, { status: 400 });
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
