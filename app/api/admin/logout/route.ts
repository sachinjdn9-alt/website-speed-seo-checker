import { NextResponse } from "next/server";
import { adminLogout, adminOriginOk, csrfOk, currentAdmin } from "@/lib/admin";
import { readJson } from "@/lib/payment-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!adminOriginOk(request)) {
    return NextResponse.json({ error: "Request not allowed." }, { status: 403 });
  }
  const session = await currentAdmin(request);
  const body = await readJson(request);
  if (session && !csrfOk(request, session.session, body?.csrf)) {
    return NextResponse.json({ error: "Request not allowed." }, { status: 403 });
  }
  const response = NextResponse.json({ ok: true });
  response.headers.set("set-cookie", await adminLogout(request));
  return response;
}
