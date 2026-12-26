// Password + session auth (dependency-free, node:crypto).
//
// Passwords: scrypt with per-user salt, stored as scrypt$N$r$p$salt$hash.
// Sessions: random 32-byte token in an httpOnly cookie; only its SHA-256
// hash is stored server-side, so a database leak does not leak live sessions.

import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { getStore, type User } from "./store.ts";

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

const DISPOSABLE_EMAIL_DOMAINS = new Set([
  "10minutemail.com", "10minutemail.net", "dispostable.com", "dropmail.me",
  "emailondeck.com", "fakeinbox.com", "getairmail.com", "getnada.com",
  "guerrillamail.com", "guerrillamail.net", "guerrillamail.org",
  "inboxkitten.com", "mailcatch.com", "maildrop.cc", "mailinator.com",
  "mailinator.net", "mailnesia.com", "mintemail.com", "moakt.com",
  "mohmal.com", "mytemp.email", "sharklasers.com", "spam4.me",
  "spamgourmet.com", "temp-mail.org", "tempail.com", "tempmail.com",
  "tempmail.net", "tempmailo.com", "throwawaymail.com", "trashmail.com",
  "yopmail.com", "yopmail.fr", "yopmail.net",
]);
const RESERVED_EMAIL_DOMAINS = new Set([
  "example.com", "example.net", "example.org", "invalid", "localhost",
  "test.com", "test.net", "test.org",
]);

export function emailDomain(email: string): string {
  return email.slice(email.lastIndexOf("@") + 1).toLowerCase();
}

export function isDisposableEmail(email: string): boolean {
  const domain = emailDomain(email);
  return [...DISPOSABLE_EMAIL_DOMAINS].some(
    (blocked) => domain === blocked || domain.endsWith(`.${blocked}`),
  );
}

export function isValidEmail(email: string): boolean {
  if (!email || email.length > 254 || email !== email.trim().toLowerCase()) return false;
  const at = email.lastIndexOf("@");
  if (at <= 0 || at !== email.indexOf("@")) return false;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (local.length > 64 || domain.length > 253) return false;
  // Conservative, genuine-mailbox syntax: no leading/trailing/consecutive dots,
  // no spaces or shell/header punctuation, and a real-looking public domain.
  if (!/^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/.test(local)) return false;
  const labels = domain.split(".");
  if (labels.length < 2) return false;
  if (labels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return false;
  const tld = labels[labels.length - 1];
  if (!/^[a-z]{2,63}$/.test(tld)) return false;
  if (RESERVED_EMAIL_DOMAINS.has(domain) || domain.endsWith(".invalid") || domain.endsWith(".test") || domain.endsWith(".local")) return false;
  return true;
}

export function genuineEmailProblem(email: string): string | null {
  if (!isValidEmail(email)) return "Enter a valid email address.";
  if (isDisposableEmail(email)) {
    return "Please use a genuine personal or business email. Temporary/disposable email addresses are not allowed.";
  }
  return null;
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
  plan: "free" | "pro";
  planExpiresAt: string | null;
}

export function publicUserWithPlan(
  user: User, paid: boolean, expiresAt: string | null,
): PublicUser {
  return {
    id: user.id, email: user.email, name: user.name,
    plan: paid ? "pro" : "free", planExpiresAt: expiresAt,
  };
}

export function publicUser(user: User): PublicUser {
  return publicUserWithPlan(user, false, null);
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

// ---------- Email OTP login (same flow as the resume builder) ----------

export function authSecret(): string {
  return (process.env.AUTH_SECRET || process.env.ENTITLEMENT_SIGNING_SECRET || "").trim();
}

import { createMailer } from "./mailer.ts";
import {
  OTP_COOLDOWN_MS, OTP_MAX_ATTEMPTS, OTP_MAX_PER_HOUR, OTP_TTL_MS,
  generateOtp, hashOtp, otpMatches,
} from "./otp-core.ts";
import { accountsConfigured, type User as StoreUser } from "./store.ts";

export function otpConfigured(): boolean {
  return accountsConfigured() && createMailer().configured && authSecret().length >= 32;
}

export type RequestCodeResult =
  | { ok: true }
  | { ok: false; reason: "invalid" | "rate" | "send" };

// Generic by design: never reveals whether an account exists. Signup
// and login are the same flow; genuine-email rules still apply.
export async function requestLoginCode(
  rawEmail: unknown, now = new Date(),
): Promise<RequestCodeResult> {
  const email = normalizeEmail(rawEmail);
  if (genuineEmailProblem(email)) return { ok: false, reason: "invalid" };
  const store = getStore();
  const since = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
  const [recent, lastAt] = await Promise.all([
    store.countRecentCodes(email, since),
    store.lastCodeAt(email),
  ]);
  if (recent >= OTP_MAX_PER_HOUR) return { ok: false, reason: "rate" };
  if (lastAt && now.getTime() - new Date(lastAt).getTime() < OTP_COOLDOWN_MS) {
    return { ok: false, reason: "rate" };
  }
  const code = generateOtp();
  await store.createLoginCode(
    email, hashOtp(email, code, authSecret()),
    new Date(now.getTime() + OTP_TTL_MS).toISOString(),
  );
  try {
    await createMailer().sendOtp(email, code);
  } catch {
    return { ok: false, reason: "send" };
  }
  return { ok: true };
}

export type VerifyCodeResult =
  | { ok: true; user: StoreUser }
  | { ok: false; reason: "invalid" };

export async function verifyLoginCode(
  rawEmail: unknown, rawCode: unknown, now = new Date(),
): Promise<VerifyCodeResult> {
  const email = normalizeEmail(rawEmail);
  if (!isValidEmail(email) || typeof rawCode !== "string" || !/^\d{6}$/.test(rawCode)) {
    return { ok: false, reason: "invalid" };
  }
  const store = getStore();
  const record = await store.latestLoginCode(email);
  if (!record || record.consumedAt) return { ok: false, reason: "invalid" };
  if (new Date(record.expiresAt).getTime() <= now.getTime()) {
    return { ok: false, reason: "invalid" };
  }
  if (record.attempts >= OTP_MAX_ATTEMPTS) return { ok: false, reason: "invalid" };
  if (!otpMatches(email, rawCode, record.codeHash, authSecret())) {
    await store.incrementCodeAttempts(record.id);
    return { ok: false, reason: "invalid" };
  }
  await store.consumeCode(record.id);
  // Existing password account with this email is reused as-is; a new
  // email gets an OTP-only account (passwordHash null).
  const user = await store.getOrCreateOtpUser(email);
  return { ok: true, user };
}
