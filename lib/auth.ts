// Password + session auth (dependency-free, node:crypto).
//
// Passwords: scrypt with per-user salt, stored as scrypt$N$r$p$salt$hash.
// Sessions: random 32-byte token in an httpOnly cookie; only its SHA-256
// hash is stored server-side, so a database leak does not leak live sessions.

import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { getStore, type User } from "@/lib/store";

const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number },
) => Promise<Buffer>;

export const SESSION_COOKIE = "shiviteq_checker_session";
const SESSION_DAYS = 30;

export function normalizeEmail(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().toLowerCase() : "";
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

export function passwordProblem(password: unknown): string | null {
  if (typeof password !== "string" || password.length < 8) {
    return "Use a password of at least 8 characters.";
  }
  if (password.length > 200) return "That password is too long.";
  return null;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const N = 16384;
  const r = 8;
  const p = 1;
  const hash = await scryptAsync(password, salt, 64, { N, r, p });
  return `scrypt$${N}$${r}$${p}$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, nRaw, rRaw, pRaw, saltRaw, hashRaw] = parts;
  const expected = Buffer.from(hashRaw ?? "", "base64url");
  if (!expected.length) return false;
  try {
    const actual = await scryptAsync(
      password,
      Buffer.from(saltRaw ?? "", "base64url"),
      expected.length,
      { N: Number(nRaw), r: Number(rRaw), p: Number(pRaw) },
    );
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export interface PublicUser {
  id: string;
  email: string;
  name: string | null;
}

export function publicUser(user: User): PublicUser {
  return { id: user.id, email: user.email, name: user.name };
}

export async function createSessionCookie(userId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await getStore().createSession({
    tokenHash: tokenHash(token),
    userId,
    expiresAt: expiresAt.toISOString(),
    createdAt: new Date().toISOString(),
  });
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 24 * 60 * 60}${secure}`;
}

export function clearSessionCookie(): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

export function sessionTokenFromRequest(request: Request): string | null {
  const cookie = request.headers.get("cookie") ?? "";
  for (const part of cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE) return rest.join("=") || null;
  }
  return null;
}

export async function currentUser(request: Request): Promise<User | null> {
  const token = sessionTokenFromRequest(request);
  if (!token) return null;
  const store = getStore();
  const session = await store.findSession(tokenHash(token));
  if (!session) return null;
  if (new Date(session.expiresAt).getTime() <= Date.now()) {
    await store.deleteSession(session.tokenHash).catch(() => undefined);
    return null;
  }
  return store.findUserById(session.userId);
}

export async function destroySession(request: Request): Promise<void> {
  const token = sessionTokenFromRequest(request);
  if (token) await getStore().deleteSession(tokenHash(token));
}

/**
 * Reject cross-site POSTs: when an Origin header is present it must match
 * the Host. SameSite=Lax cookies already block most CSRF; this is depth.
 */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const host = request.headers.get("host");
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

// Small in-memory rate limiter (per server instance). Enough to slow
// credential stuffing on a small deployment; a shared store can replace it.
const attempts = new Map<string, { count: number; resetAt: number }>();

export function rateLimited(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  // Bound memory: sweep expired entries when the map grows large.
  if (attempts.size > 5000) {
    for (const [k, v] of attempts) if (v.resetAt <= now) attempts.delete(k);
  }
  const entry = attempts.get(key);
  if (!entry || entry.resetAt <= now) {
    attempts.set(key, { count: 1, resetAt: now + windowMs });
    return false;
  }
  entry.count++;
  return entry.count > limit;
}

export function clientKey(request: Request, scope: string): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return `${scope}:${forwarded || "local"}`;
}
