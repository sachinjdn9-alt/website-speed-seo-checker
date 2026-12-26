import { NextResponse } from "next/server";
import { currentAdmin } from "@/lib/admin";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await currentAdmin(request);
  if (!session) return NextResponse.json({ error: "Log in first." }, { status: 401 });
  if (session.admin.mustChangePassword) {
    return NextResponse.json(
      { error: "Change the temporary admin password first.", mustChangePassword: true },
      { status: 403 },
    );
  }
  const search = (new URL(request.url).searchParams.get("search") || "")
    .trim().toLowerCase().slice(0, 120);
  const store = getStore();
  const [counts, users, payments, audit] = await Promise.all([
    store.dashboardCounts(),
    store.listDashboardUsers(search, 100),
    store.listPayments(100),
    store.listAudit(50),
  ]);
  return NextResponse.json(
    { counts, users, payments, audit },
    { headers: { "Cache-Control": "no-store" } },
  );
}
