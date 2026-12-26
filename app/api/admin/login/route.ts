import { NextResponse } from "next/server";
import { adminLogin, adminOriginOk } from "@/lib/admin";
import { clientKey, rateLimited } from "@/lib/auth";
import { readJson } from "@/lib/payment-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!adminOriginOk(request)) {
    return NextResponse.json({ error: "Request not allowed." }, { status: 403 });
  }
  if (rateLimited(clientKey(request, "admin-login"), 20, 15 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many attempts. Please wait." }, { status: 429 });
  }
  const body = await readJson(request);
  const result = await adminLogin(body?.username, body?.password);
  if (!result.ok) {
    if (result.reason === "locked") {
      return NextResponse.json(
        { error: "Admin login is locked for 15 minutes after repeated failures." },
        { status: 423 },
      );
    }
    if (result.reason === "unconfigured") {
      return NextResponse.json(
        { error: "Admin is not configured. Set DATABASE_URL, ADMIN_USERNAME and ADMIN_PASSWORD_HASH, then redeploy." },
        { status: 503 },
      );
    }
    return NextResponse.json(
      { error: "Username or password is incorrect." },
      { status: 401 },
    );
  }
  const response = NextResponse.json({
    ok: true,
    username: result.admin.username,
    mustChangePassword: result.admin.mustChangePassword,
    csrf: result.csrf,
  });
  response.headers.set("set-cookie", result.cookie);
  return response;
}
