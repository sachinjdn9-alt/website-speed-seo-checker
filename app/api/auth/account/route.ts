import { NextResponse } from "next/server";
import { clearSessionCookie, currentUser, sameOrigin } from "@/lib/auth";
import { readJson } from "@/lib/payment-server";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Delete account and all its data: reports, sessions, plan records and
// login codes cascade/are removed. Guest restore by payment ID may
// still work afterwards.
export async function DELETE(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "Cross-site request rejected." }, { status: 403 });
  }
  const user = await currentUser(request).catch(() => null);
  if (!user) return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  const body = await readJson(request);
  if (body?.confirm !== "DELETE") {
    return NextResponse.json(
      { error: "Type DELETE to confirm account deletion." },
      { status: 400 },
    );
  }
  try {
    await getStore().deleteUser(user.id);
  } catch {
    return NextResponse.json(
      { error: "Account could not be deleted right now. Please try again or contact support@shiviteq.co.in." },
      { status: 502 },
    );
  }
  const response = NextResponse.json({
    ok: true,
    message: "Your account, saved reports and plan records have been deleted.",
  });
  response.headers.set("set-cookie", clearSessionCookie());
  return response;
}
