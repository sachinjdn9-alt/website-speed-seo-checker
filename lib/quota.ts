// Anonymous free-check quota: 2 checks without an account, then a free
// sign-up is required. Enforced on the server, in two layers:
//
// 1. A persisted counter keyed by a SHA-256 hash of IP + user-agent
//    (Postgres in production via lib/store.ts, JSON file locally). Only
//    the hash is stored, never the raw IP. Clearing cookies does not
//    reset this layer.
// 2. A signed httpOnly cookie mirroring the used count, so the same
//    browser stays capped even if its IP address changes.
//
// Logged-in users have no quota (only the general anti-abuse rate limit).
// If no database is configured in production, layer 1 falls back to a
// per-instance in-memory counter so the site keeps working; set
// DATABASE_URL for the durable, cross-instance enforcement.

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { StoreNotConfiguredError, getStore } from "@/lib/store";

export const FREE_ANONYMOUS_CHECKS = 2;
export const FREE_COOKIE = "shiviteq_free_checks";

function clientIp(request: Request): string {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "local"
  );
}

export function anonymousKeyHash(request: Request): string {
  const ua = (request.headers.get("user-agent") ?? "").slice(0, 300);
  return createHash("sha256").update(`${clientIp(request)}\n${ua}`).digest("hex");
}

function signingSecret(): string {
  return (
    process.env.RECAPTCHA_SECRET_KEY?.trim() ||
    process.env.DATABASE_URL?.trim() ||
    "shiviteq-checker-local-dev"
  );
}

function sign(count: number): string {
  return createHmac("sha256", signingSecret()).update(String(count)).digest("base64url");
}

export function freeCookieHeader(used: number): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  const year = 365 * 24 * 60 * 60;
  return `${FREE_COOKIE}=${used}.${sign(used)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${year}${secure}`;
}

/** Used count from the signed cookie, or 0 if absent/invalid. */
export function cookieUsedCount(request: Request): number {
  const cookie = request.headers.get("cookie") ?? "";
  for (const part of cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name !== FREE_COOKIE) continue;
    const [countRaw, signature] = (rest.join("=") || "").split(".");
    const count = Number(countRaw);
    if (!Number.isInteger(count) || count < 0 || count > 1000 || !signature) return 0;
    const expected = Buffer.from(sign(count));
    const actual = Buffer.from(signature);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return 0;
    return count;
  }
  return 0;
}

// Per-instance fallback used only when no store is configured.
const memoryCounts = new Map<string, number>();

export interface QuotaClaim {
  allowed: boolean;
  used: number;
  remaining: number;
  release: () => Promise<void>;
}

/**
 * Claim one anonymous check slot before running the check (so parallel
 * requests cannot slip past the limit). Call release() if the check
 * itself fails, so a typo or a down site does not burn a free check.
 */
export async function claimAnonymousCheck(request: Request): Promise<QuotaClaim> {
  const keyHash = anonymousKeyHash(request);
  const cookieUsed = cookieUsedCount(request);
  const denied = (used: number): QuotaClaim => ({
    allowed: false,
    used,
    remaining: 0,
    release: async () => undefined,
  });
  if (cookieUsed >= FREE_ANONYMOUS_CHECKS) return denied(cookieUsed);

  try {
    const store = getStore();
    const claimed = await store.claimAnonymousCheck(keyHash, FREE_ANONYMOUS_CHECKS);
    if (claimed === null) {
      const used = Math.max(cookieUsed, await store.anonymousCheckCount(keyHash).catch(() => FREE_ANONYMOUS_CHECKS));
      return denied(used);
    }
    const used = Math.max(claimed, cookieUsed + 1);
    return {
      allowed: true,
      used,
      remaining: Math.max(0, FREE_ANONYMOUS_CHECKS - used),
      release: async () => {
        await store.releaseAnonymousCheck(keyHash).catch(() => undefined);
      },
    };
  } catch (error) {
    if (!(error instanceof StoreNotConfiguredError)) throw error;
    const current = memoryCounts.get(keyHash) ?? 0;
    if (current >= FREE_ANONYMOUS_CHECKS) return denied(Math.max(current, cookieUsed));
    memoryCounts.set(keyHash, current + 1);
    const used = Math.max(current + 1, cookieUsed + 1);
    return {
      allowed: true,
      used,
      remaining: Math.max(0, FREE_ANONYMOUS_CHECKS - used),
      release: async () => {
        memoryCounts.set(keyHash, Math.max(0, (memoryCounts.get(keyHash) ?? 1) - 1));
      },
    };
  }
}

/** Remaining free checks for this visitor (for UI messaging). */
export async function freeChecksRemaining(request: Request): Promise<number> {
  const cookieUsed = cookieUsedCount(request);
  let stored = 0;
  try {
    stored = await getStore().anonymousCheckCount(anonymousKeyHash(request));
  } catch {
    stored = memoryCounts.get(anonymousKeyHash(request)) ?? 0;
  }
  return Math.max(0, FREE_ANONYMOUS_CHECKS - Math.max(cookieUsed, stored));
}
