import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { adminOriginOk, csrfOk, currentAdmin } from "@/lib/admin";
import { normalizeEmail } from "@/lib/auth";
import { emailHash } from "@/lib/payment-core";
import { readJson } from "@/lib/payment-server";
import { PRO_PLAN } from "@/lib/plans";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Grant/extend/revoke Pro manually. Grant creates the account if the
// email has never logged in, so Pro is ready at first OTP login.
export async function POST(request: Request) {
  if (!adminOriginOk(request)) {
    return NextResponse.json({ error: "Request not allowed." }, { status: 403 });
  }
  const session = await currentAdmin(request);
  if (!session) return NextResponse.json({ error: "Log in first." }, { status: 401 });
  if (session.admin.mustChangePassword) {
    return NextResponse.json(
      { error: "Change the temporary admin password first." },
      { status: 403 },
    );
  }
  const body = await readJson(request);
  if (!csrfOk(request, session.session, body?.csrf)) {
    return NextResponse.json({ error: "Request not allowed." }, { status: 403 });
  }
  const store = getStore();
  const action = body?.action;
  try {
    if (action === "grant" || action === "extend") {
      const email = normalizeEmail(body?.email);
      if (!email.includes("@")) {
        return NextResponse.json({ error: "Enter a valid email." }, { status: 400 });
      }
      const daysRaw = typeof body?.days === "number" ? body.days : PRO_PLAN.days;
      const days = Math.min(365, Math.max(1, Math.floor(daysRaw) || PRO_PLAN.days));
      const user = await store.getOrCreateOtpUser(email);
      const now = Date.now();
      const existing = (await store.listEntitlements(user.id))
        .filter((e) => new Date(e.expiresAt).getTime() > now)
        .sort((a, b) => b.expiresAt.localeCompare(a.expiresAt))[0];
      const base = action === "extend" && existing
        ? new Date(existing.expiresAt).getTime() : now;
      const expiresAt = new Date(base + days * 24 * 60 * 60 * 1000).toISOString();
      const paymentId = "manual_" + randomBytes(10).toString("hex");
      await store.saveEntitlement(user.id, {
        paymentId,
        emailHash: emailHash(email),
        plan: "pro",
        source: "manual",
        paidAt: new Date(now).toISOString(),
        expiresAt,
      });
      await store.adminAudit(
        session.admin.id, action === "extend" ? "extend_pro" : "grant_pro",
        `${email} +${days}d until ${expiresAt}`,
      );
      return NextResponse.json({ ok: true, email, expiresAt, paymentId });
    }
    if (action === "revoke") {
      const userId = typeof body?.userId === "string" ? body.userId : "";
      const paymentId = typeof body?.paymentId === "string" ? body.paymentId : "";
      if (!userId || !paymentId) {
        return NextResponse.json({ error: "Missing user or payment." }, { status: 400 });
      }
      const removed = await store.revokeEntitlement(userId, paymentId);
      if (!removed) {
        return NextResponse.json({ error: "Entitlement not found." }, { status: 404 });
      }
      await store.adminAudit(session.admin.id, "revoke_pro", paymentId);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (error) {
    console.error("Admin plan action failed", error);
    return NextResponse.json({ error: "Action failed. Please try again." }, { status: 500 });
  }
}
