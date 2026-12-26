import { NextResponse } from "next/server";
import { adminOriginOk, changeAdminPassword, csrfOk, currentAdmin } from "@/lib/admin";
import { readJson } from "@/lib/payment-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!adminOriginOk(request)) {
    return NextResponse.json({ error: "Request not allowed." }, { status: 403 });
  }
  const session = await currentAdmin(request);
  if (!session) return NextResponse.json({ error: "Log in first." }, { status: 401 });
  const body = await readJson(request);
  if (!csrfOk(request, session.session, body?.csrf)) {
    return NextResponse.json({ error: "Request not allowed." }, { status: 403 });
  }
  const result = await changeAdminPassword(
    session.admin, session.session, body?.currentPassword, body?.newPassword,
  );
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ ok: true, mustChangePassword: false });
}
