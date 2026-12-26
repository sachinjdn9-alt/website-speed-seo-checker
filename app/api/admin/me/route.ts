import { NextResponse } from "next/server";
import { currentAdmin, ensureAdminSeeded } from "@/lib/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  await ensureAdminSeeded();
  const session = await currentAdmin(request);
  if (!session) {
    return NextResponse.json({ admin: null }, { headers: { "Cache-Control": "no-store" } });
  }
  return NextResponse.json(
    {
      admin: {
        username: session.admin.username,
        mustChangePassword: session.admin.mustChangePassword,
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
