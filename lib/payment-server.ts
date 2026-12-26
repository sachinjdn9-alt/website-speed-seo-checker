import { NextResponse } from "next/server";
import {
  issueEntitlementToken, verifyEntitlementToken, type Entitlement,
} from "@/lib/payment-core";
import { currentUser } from "@/lib/auth";
import { getStore, type EntitlementRecord, type User } from "@/lib/store";

export const ENTITLEMENT_COOKIE = "shiviteq_checker_entitlement";

export function paymentConfig() {
  const keyId = (process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || "").trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || "").trim();
  const signingSecret = (process.env.ENTITLEMENT_SIGNING_SECRET || "").trim();
  const configured =
    /^rzp_(test|live)_[A-Za-z0-9]+$/.test(keyId) &&
    keySecret.length >= 10 && signingSecret.length >= 32;
  return { keyId, keySecret, signingSecret, configured };
}

function apiBase(): string {
  const override = (process.env.RAZORPAY_API_BASE_URL || "").trim().replace(/\/$/, "");
  // Override exists only for local mocked tests. Only a localhost mock
  // is accepted, never an arbitrary payment endpoint.
  if (override) {
    try {
      const u = new URL(override);
      if (["localhost", "127.0.0.1"].includes(u.hostname)) return override;
    } catch { /* fall through */ }
  }
  return "https://api.razorpay.com/v1";
}

export async function razorpayFetch(
  path: string, init?: RequestInit,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const { keyId, keySecret } = paymentConfig();
  const res = await fetch(apiBase() + path, {
    ...init,
    headers: {
      Authorization: "Basic " + Buffer.from(keyId + ":" + keySecret).toString("base64"),
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
    signal: AbortSignal.timeout(15000),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, json };
}

export function entitlementFromRequest(request: Request): Entitlement | null {
  const { signingSecret, configured } = paymentConfig();
  if (!configured) return null;
  const cookie = request.headers.get("cookie") ?? "";
  for (const part of cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === ENTITLEMENT_COOKIE) {
      return verifyEntitlementToken(rest.join("=") || null, signingSecret);
    }
  }
  return null;
}

export function withEntitlementCookie(res: NextResponse, ent: Entitlement): NextResponse {
  const { signingSecret } = paymentConfig();
  const now = Math.floor(Date.now() / 1000);
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.headers.append(
    "set-cookie",
    `${ENTITLEMENT_COOKIE}=${issueEntitlementToken(ent, signingSecret)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.max(0, ent.exp - now)}${secure}`,
  );
  return res;
}

export interface PlanStatus {
  paid: boolean;
  plan: "pro" | null;
  expiresAt: string | null;
  source: "account" | "cookie" | null;
}

export function bestEntitlement(rows: EntitlementRecord[]): EntitlementRecord | null {
  const now = Date.now();
  return rows
    .filter((r) => new Date(r.expiresAt).getTime() > now)
    .sort((a, b) => b.expiresAt.localeCompare(a.expiresAt))[0] ?? null;
}

/**
 * Current plan: account entitlements first, signed guest cookie as
 * fallback. A cookie whose email hash does not match the logged-in
 * account is ignored, so one user's cookie cannot unlock another's
 * account features (history/PDF stay owner-scoped anyway).
 */
export async function planForRequest(
  request: Request, user?: User | null,
): Promise<PlanStatus> {
  const account = user === undefined
    ? await currentUser(request).catch(() => null) : user;
  if (account) {
    try {
      const best = bestEntitlement(await getStore().listEntitlements(account.id));
      if (best) {
        return { paid: true, plan: "pro", expiresAt: best.expiresAt, source: "account" };
      }
    } catch { /* fall through to cookie */ }
  }
  const ent = entitlementFromRequest(request);
  if (ent) {
    if (account) {
      const { emailHash } = await import("@/lib/payment-core");
      if (ent.emailHash !== emailHash(account.email)) {
        return { paid: false, plan: null, expiresAt: null, source: null };
      }
    }
    return {
      paid: true, plan: "pro",
      expiresAt: new Date(ent.exp * 1000).toISOString(), source: "cookie",
    };
  }
  return { paid: false, plan: null, expiresAt: null, source: null };
}

/** Save a verified payment to the account. Best effort for checkout:
 *  the signed cookie still unlocks and claim can retry later. */
export async function saveEntitlementToAccount(
  user: User, ent: Entitlement,
): Promise<"saved" | "exists" | "conflict" | "error"> {
  try {
    return await getStore().saveEntitlement(user.id, {
      paymentId: ent.paymentId,
      emailHash: ent.emailHash,
      plan: "pro",
      source: "razorpay",
      paidAt: new Date(ent.iat * 1000).toISOString(),
      expiresAt: new Date(ent.exp * 1000).toISOString(),
    });
  } catch {
    return "error";
  }
}

export const paymentNotConfigured = () =>
  NextResponse.json(
    { error: "Payment is coming soon. Pro is not connected yet." },
    { status: 503 },
  );

export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  const text = await request.text().catch(() => "");
  if (!text || text.length > 4096) return null;
  try {
    const v = JSON.parse(text);
    return v && typeof v === "object" ? v as Record<string, unknown> : null;
  } catch { return null; }
}
