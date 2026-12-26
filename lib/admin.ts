import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { hashPassword, verifyPassword } from "@/lib/auth";
import { getStore, type AdminSession, type AdminUser } from "@/lib/store";

export const ADMIN_COOKIE = "shiviteq_checker_admin";
const SESSION_MS = 12 * 60 * 60 * 1000;
const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;

const DUMMY_HASH =
  "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

function tokenHash(token: string): string {
  return createHash("sha256").update("checker-admin:" + token).digest("hex");
}
function csrfHash(csrf: string): string {
  return createHash("sha256").update("checker-admin-csrf:" + csrf).digest("hex");
}

/**
 * Seed the first admin from ADMIN_USERNAME + ADMIN_PASSWORD_HASH env
 * (same values as the resume builder can be reused; this database is
 * separate, so first login here also forces a password change).
 * Seeding never overwrites an existing admin.
 */
export async function ensureAdminSeeded(): Promise<void> {
  const username = (process.env.ADMIN_USERNAME || "").trim();
  const hash = (process.env.ADMIN_PASSWORD_HASH || "").trim();
  if (!username || !hash.startsWith("scrypt$")) return;
  try {
    await getStore().createAdmin(username, hash, true);
  } catch { /* store not configured; admin page explains */ }
}

export type AdminLoginResult =
  | { ok: true; admin: AdminUser; cookie: string; csrf: string }
  | { ok: false; reason: "invalid" | "locked" | "unconfigured" };

export async function adminLogin(
  username: unknown, password: unknown,
): Promise<AdminLoginResult> {
  await ensureAdminSeeded();
  const name = typeof username === "string" ? username.trim().slice(0, 80) : "";
  const pass = typeof password === "string" ? password : "";
  let admin: AdminUser | null = null;
  try {
    admin = name ? await getStore().findAdminByUsername(name) : null;
  } catch {
    return { ok: false, reason: "unconfigured" };
  }
  if (admin?.lockedUntil && new Date(admin.lockedUntil).getTime() > Date.now()) {
    return { ok: false, reason: "locked" };
  }
  const ok = await verifyPassword(pass, admin?.passwordHash ?? DUMMY_HASH);
  if (!admin || !ok) {
    if (admin) {
      const failures = admin.failedAttempts + 1;
      await getStore().recordAdminFailure(
        admin.id,
        failures >= MAX_FAILURES
          ? new Date(Date.now() + LOCK_MS).toISOString() : null,
      ).catch(() => undefined);
      await getStore().adminAudit(admin.id, "login_failed", admin.username)
        .catch(() => undefined);
    }
    return { ok: false, reason: "invalid" };
  }
  await getStore().recordAdminSuccess(admin.id);
  const token = randomBytes(32).toString("base64url");
  const csrf = randomBytes(24).toString("base64url");
  await getStore().createAdminSession({
    tokenHash: tokenHash(token),
    adminId: admin.id,
    csrfHash: csrfHash(csrf),
    expiresAt: new Date(Date.now() + SESSION_MS).toISOString(),
    createdAt: new Date().toISOString(),
  });
  await getStore().adminAudit(admin.id, "login", admin.username).catch(() => undefined);
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return {
    ok: true,
    admin,
    csrf,
    cookie: `${ADMIN_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_MS / 1000}${secure}`,
  };
}

export function adminTokenFromRequest(request: Request): string | null {
  const cookie = request.headers.get("cookie") ?? "";
  for (const part of cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === ADMIN_COOKIE) return rest.join("=") || null;
  }
  return null;
}

export async function currentAdmin(
  request: Request,
): Promise<{ admin: AdminUser; session: AdminSession } | null> {
  const token = adminTokenFromRequest(request);
  if (!token) return null;
  try {
    const store = getStore();
    const session = await store.findAdminSession(tokenHash(token));
    if (!session) return null;
    if (new Date(session.expiresAt).getTime() <= Date.now()) {
      await store.deleteAdminSession(session.tokenHash).catch(() => undefined);
      return null;
    }
    const admin = await store.findAdminById(session.adminId);
    return admin ? { admin, session } : null;
  } catch {
    return null;
  }
}

export function csrfOk(request: Request, session: AdminSession, provided: unknown): boolean {
  if (typeof provided !== "string" || !provided) return false;
  const expected = Buffer.from(session.csrfHash);
  const given = Buffer.from(csrfHash(provided));
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Strict origin for admin mutations: Origin header is required. */
export function adminOriginOk(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || !host) return false;
  try { return new URL(origin).host === host; } catch { return false; }
}

export async function adminLogout(request: Request): Promise<string> {
  const token = adminTokenFromRequest(request);
  if (token) await getStore().deleteAdminSession(tokenHash(token)).catch(() => undefined);
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${ADMIN_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`;
}

export async function changeAdminPassword(
  admin: AdminUser, session: AdminSession,
  current: unknown, next: unknown,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (typeof next !== "string" || next.length < 12) {
    return { ok: false, error: "Use a new password of at least 12 characters." };
  }
  if (next.length > 200) return { ok: false, error: "That password is too long." };
  const currentOk = typeof current === "string" &&
    await verifyPassword(current, admin.passwordHash);
  if (!currentOk) return { ok: false, error: "Current password is incorrect." };
  if (await verifyPassword(next, admin.passwordHash)) {
    return { ok: false, error: "Choose a different password from the current one." };
  }
  const store = getStore();
  await store.updateAdminPassword(admin.id, await hashPassword(next));
  await store.deleteAdminSessionsExcept(admin.id, session.tokenHash);
  await store.adminAudit(admin.id, "password_changed", admin.username)
    .catch(() => undefined);
  return { ok: true };
}
