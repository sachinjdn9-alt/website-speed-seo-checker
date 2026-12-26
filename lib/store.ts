// Account + saved-report storage.
//
// Production: set DATABASE_URL to any Postgres (Neon, Supabase, Vercel
// Postgres). Tables are created automatically on first use — no manual SQL.
// Local development / tests: without DATABASE_URL a JSON file store is used
// (CHECKER_DATA_FILE, default .data/checker.json). The file store is refused
// in production because serverless filesystems are ephemeral: accounts would
// silently vanish. Set DATABASE_URL before deploying accounts.

import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { CheckResult } from "./engine";

export interface User {
  id: string;
  email: string;
  name: string | null;
  /** Null for email-OTP-only accounts. Existing password users keep theirs. */
  passwordHash: string | null;
  createdAt: string;
}

export interface LoginCode {
  id: string;
  email: string;
  codeHash: string;
  expiresAt: string;
  attempts: number;
  consumedAt: string | null;
  createdAt: string;
}

export interface EntitlementRecord {
  paymentId: string;
  userId: string;
  emailHash: string;
  plan: "pro";
  source: "razorpay" | "manual";
  paidAt: string;
  expiresAt: string;
  createdAt: string;
}

export interface AdminUser {
  id: string;
  username: string;
  passwordHash: string;
  mustChangePassword: boolean;
  failedAttempts: number;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface AdminSession {
  tokenHash: string;
  adminId: string;
  csrfHash: string;
  expiresAt: string;
  createdAt: string;
}

export interface DashboardUser {
  id: string;
  email: string;
  name: string | null;
  createdAt: string;
  reportCount: number;
  proExpiresAt: string | null;
}

export interface Session {
  tokenHash: string;
  userId: string;
  expiresAt: string;
  createdAt: string;
}

export interface SavedReport {
  id: string;
  userId: string;
  url: string;
  finalUrl: string;
  speedScore: number;
  seoScore: number;
  createdAt: string;
  result: CheckResult;
}

export type ReportSummary = Omit<SavedReport, "result" | "userId">;

export interface Store {
  createUser(user: Omit<User, "id" | "createdAt">): Promise<User>;
  findUserByEmail(email: string): Promise<User | null>;
  findUserById(id: string): Promise<User | null>;
  createSession(session: Session): Promise<void>;
  findSession(tokenHash: string): Promise<Session | null>;
  deleteSession(tokenHash: string): Promise<void>;
  saveReport(report: Omit<SavedReport, "id" | "createdAt">): Promise<SavedReport>;
  listReports(userId: string, limit?: number): Promise<ReportSummary[]>;
  getReport(userId: string, id: string): Promise<SavedReport | null>;
  deleteReport(userId: string, id: string): Promise<boolean>;
  /** Atomically claim one anonymous free check. Returns the new used
   *  count, or null when the limit is already reached. */
  claimAnonymousCheck(keyHash: string, limit: number): Promise<number | null>;
  /** Give a claimed slot back (the check itself failed). */
  releaseAnonymousCheck(keyHash: string): Promise<void>;
  anonymousCheckCount(keyHash: string): Promise<number>;
  // Email OTP login
  getOrCreateOtpUser(email: string): Promise<User>;
  createLoginCode(email: string, codeHash: string, expiresAt: string): Promise<void>;
  countRecentCodes(email: string, sinceIso: string): Promise<number>;
  lastCodeAt(email: string): Promise<string | null>;
  latestLoginCode(email: string): Promise<LoginCode | null>;
  incrementCodeAttempts(id: string): Promise<void>;
  consumeCode(id: string): Promise<void>;
  deleteUser(userId: string): Promise<void>;
  // Paid Pro entitlements (Razorpay or manual admin grant)
  saveEntitlement(
    userId: string,
    record: Omit<EntitlementRecord, "userId" | "createdAt">,
  ): Promise<"saved" | "exists" | "conflict">;
  listEntitlements(userId: string): Promise<EntitlementRecord[]>;
  revokeEntitlement(userId: string, paymentId: string): Promise<boolean>;
  // Free-account daily check quota
  claimUserCheck(userId: string, day: string, limit: number): Promise<number | null>;
  releaseUserCheck(userId: string, day: string): Promise<void>;
  userCheckCount(userId: string, day: string): Promise<number>;
  // Admin
  findAdminByUsername(username: string): Promise<AdminUser | null>;
  findAdminById(id: string): Promise<AdminUser | null>;
  createAdmin(username: string, passwordHash: string, mustChange: boolean): Promise<AdminUser | null>;
  updateAdminPassword(id: string, passwordHash: string): Promise<void>;
  recordAdminFailure(id: string, lockedUntil: string | null): Promise<void>;
  recordAdminSuccess(id: string): Promise<void>;
  createAdminSession(session: AdminSession): Promise<void>;
  findAdminSession(tokenHash: string): Promise<AdminSession | null>;
  deleteAdminSession(tokenHash: string): Promise<void>;
  deleteAdminSessionsExcept(adminId: string, keepTokenHash: string): Promise<void>;
  adminAudit(adminId: string | null, action: string, detail: string): Promise<void>;
  listDashboardUsers(search: string, limit: number): Promise<DashboardUser[]>;
  listPayments(limit: number): Promise<(EntitlementRecord & { email: string })[]>;
  dashboardCounts(): Promise<{ users: number; proUsers: number; reports: number; payments: number }>;
  listAudit(limit: number): Promise<{ action: string; detail: string; createdAt: string }[]>;
}

export class StoreNotConfiguredError extends Error {
  constructor() {
    super(
      "Accounts are not configured on this deployment yet. Set DATABASE_URL (any Postgres, e.g. a free Neon or Supabase database) in the server environment, then redeploy.",
    );
    this.name = "StoreNotConfiguredError";
  }
}

export class EmailTakenError extends Error {
  constructor() {
    super("An account with this email already exists. Try logging in instead.");
    this.name = "EmailTakenError";
  }
}

// ---------- JSON file store (local dev / tests only) ----------

interface FileData {
  users: User[];
  sessions: Session[];
  reports: SavedReport[];
  anonChecks: Record<string, { count: number; updatedAt: string }>;
  loginCodes: LoginCode[];
  entitlements: EntitlementRecord[];
  checkUsage: Record<string, number>;
  adminUsers: AdminUser[];
  adminSessions: AdminSession[];
  audit: { adminId: string | null; action: string; detail: string; createdAt: string }[];
}

class FileStore implements Store {
  private file: string;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(file: string) {
    this.file = file;
  }

  private async read(): Promise<FileData> {
    try {
      const raw = await readFile(this.file, "utf8");
      const parsed = JSON.parse(raw) as Partial<FileData>;
      return {
        users: parsed.users ?? [],
        sessions: parsed.sessions ?? [],
        reports: parsed.reports ?? [],
        anonChecks: parsed.anonChecks ?? {},
        loginCodes: parsed.loginCodes ?? [],
        entitlements: parsed.entitlements ?? [],
        checkUsage: parsed.checkUsage ?? {},
        adminUsers: parsed.adminUsers ?? [],
        adminSessions: parsed.adminSessions ?? [],
        audit: parsed.audit ?? [],
      };
    } catch {
      return {
        users: [], sessions: [], reports: [], anonChecks: {},
        loginCodes: [], entitlements: [], checkUsage: {},
        adminUsers: [], adminSessions: [], audit: [],
      };
    }
  }

  private async write(data: FileData): Promise<void> {
    await mkdir(path.dirname(this.file), { recursive: true });
    await writeFile(this.file, JSON.stringify(data, null, 2), "utf8");
  }

  /** Serialise read-modify-write so concurrent requests cannot clobber. */
  private mutate<T>(fn: (data: FileData) => T): Promise<T> {
    const run = this.queue.then(async () => {
      const data = await this.read();
      const result = fn(data);
      await this.write(data);
      return result;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  async createUser(input: Omit<User, "id" | "createdAt">): Promise<User> {
    return this.mutate((data) => {
      if (data.users.some((u) => u.email === input.email)) throw new EmailTakenError();
      const user: User = { ...input, id: randomUUID(), createdAt: new Date().toISOString() };
      data.users.push(user);
      return user;
    });
  }

  async findUserByEmail(email: string): Promise<User | null> {
    const data = await this.read();
    return data.users.find((u) => u.email === email) ?? null;
  }

  async findUserById(id: string): Promise<User | null> {
    const data = await this.read();
    return data.users.find((u) => u.id === id) ?? null;
  }

  async createSession(session: Session): Promise<void> {
    await this.mutate((data) => {
      data.sessions = data.sessions.filter(
        (s) => new Date(s.expiresAt).getTime() > Date.now(),
      );
      data.sessions.push(session);
    });
  }

  async findSession(tokenHash: string): Promise<Session | null> {
    const data = await this.read();
    return data.sessions.find((s) => s.tokenHash === tokenHash) ?? null;
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await this.mutate((data) => {
      data.sessions = data.sessions.filter((s) => s.tokenHash !== tokenHash);
    });
  }

  async saveReport(input: Omit<SavedReport, "id" | "createdAt">): Promise<SavedReport> {
    return this.mutate((data) => {
      const report: SavedReport = {
        ...input,
        id: randomUUID(),
        createdAt: new Date().toISOString(),
      };
      data.reports.unshift(report);
      // Keep the newest 50 reports per user.
      const mine = data.reports.filter((r) => r.userId === input.userId);
      if (mine.length > 50) {
        const drop = new Set(mine.slice(50).map((r) => r.id));
        data.reports = data.reports.filter((r) => !drop.has(r.id));
      }
      return report;
    });
  }

  async listReports(userId: string, limit = 50): Promise<ReportSummary[]> {
    const data = await this.read();
    return data.reports
      .filter((r) => r.userId === userId)
      .slice(0, limit)
      .map(({ result: _result, userId: _userId, ...summary }) => summary);
  }

  async getReport(userId: string, id: string): Promise<SavedReport | null> {
    const data = await this.read();
    // Owner check is part of the lookup: another user's id returns null.
    return data.reports.find((r) => r.id === id && r.userId === userId) ?? null;
  }

  async deleteReport(userId: string, id: string): Promise<boolean> {
    return this.mutate((data) => {
      const before = data.reports.length;
      data.reports = data.reports.filter((r) => !(r.id === id && r.userId === userId));
      return data.reports.length < before;
    });
  }

  async claimAnonymousCheck(keyHash: string, limit: number): Promise<number | null> {
    return this.mutate((data) => {
      const entry = data.anonChecks[keyHash] ?? { count: 0, updatedAt: "" };
      if (entry.count >= limit) return null;
      entry.count++;
      entry.updatedAt = new Date().toISOString();
      data.anonChecks[keyHash] = entry;
      return entry.count;
    });
  }

  async releaseAnonymousCheck(keyHash: string): Promise<void> {
    await this.mutate((data) => {
      const entry = data.anonChecks[keyHash];
      if (entry) {
        entry.count = Math.max(0, entry.count - 1);
        entry.updatedAt = new Date().toISOString();
      }
    });
  }

  async anonymousCheckCount(keyHash: string): Promise<number> {
    const data = await this.read();
    return data.anonChecks[keyHash]?.count ?? 0;
  }

  async getOrCreateOtpUser(email: string): Promise<User> {
    return this.mutate((data) => {
      const existing = data.users.find((u) => u.email === email);
      if (existing) return existing;
      const user: User = {
        id: randomUUID(), email, name: null, passwordHash: null,
        createdAt: new Date().toISOString(),
      };
      data.users.push(user);
      return user;
    });
  }

  async createLoginCode(email: string, codeHash: string, expiresAt: string): Promise<void> {
    await this.mutate((data) => {
      data.loginCodes = data.loginCodes.filter(
        (c) => new Date(c.createdAt).getTime() > Date.now() - 24 * 60 * 60 * 1000,
      );
      data.loginCodes.push({
        id: randomUUID(), email, codeHash, expiresAt, attempts: 0,
        consumedAt: null, createdAt: new Date().toISOString(),
      });
    });
  }

  async countRecentCodes(email: string, sinceIso: string): Promise<number> {
    const data = await this.read();
    return data.loginCodes.filter((c) => c.email === email && c.createdAt >= sinceIso).length;
  }

  async lastCodeAt(email: string): Promise<string | null> {
    const data = await this.read();
    const mine = data.loginCodes.filter((c) => c.email === email);
    return mine.length ? mine[mine.length - 1].createdAt : null;
  }

  async latestLoginCode(email: string): Promise<LoginCode | null> {
    const data = await this.read();
    const mine = data.loginCodes.filter((c) => c.email === email);
    return mine.length ? mine[mine.length - 1] : null;
  }

  async incrementCodeAttempts(id: string): Promise<void> {
    await this.mutate((data) => {
      const code = data.loginCodes.find((c) => c.id === id);
      if (code) code.attempts++;
    });
  }

  async consumeCode(id: string): Promise<void> {
    await this.mutate((data) => {
      const code = data.loginCodes.find((c) => c.id === id);
      if (code) code.consumedAt = new Date().toISOString();
    });
  }

  async deleteUser(userId: string): Promise<void> {
    await this.mutate((data) => {
      const user = data.users.find((u) => u.id === userId);
      data.users = data.users.filter((u) => u.id !== userId);
      data.sessions = data.sessions.filter((s) => s.userId !== userId);
      data.reports = data.reports.filter((r) => r.userId !== userId);
      data.entitlements = data.entitlements.filter((e) => e.userId !== userId);
      if (user) data.loginCodes = data.loginCodes.filter((c) => c.email !== user.email);
      for (const key of Object.keys(data.checkUsage)) {
        if (key.startsWith(userId + ":")) delete data.checkUsage[key];
      }
    });
  }

  async saveEntitlement(
    userId: string,
    record: Omit<EntitlementRecord, "userId" | "createdAt">,
  ): Promise<"saved" | "exists" | "conflict"> {
    return this.mutate((data) => {
      const existing = data.entitlements.find((e) => e.paymentId === record.paymentId);
      if (existing) return existing.userId === userId ? "exists" : "conflict";
      data.entitlements.push({ ...record, userId, createdAt: new Date().toISOString() });
      return "saved";
    });
  }

  async listEntitlements(userId: string): Promise<EntitlementRecord[]> {
    const data = await this.read();
    return data.entitlements.filter((e) => e.userId === userId);
  }

  async revokeEntitlement(userId: string, paymentId: string): Promise<boolean> {
    return this.mutate((data) => {
      const before = data.entitlements.length;
      data.entitlements = data.entitlements.filter(
        (e) => !(e.userId === userId && e.paymentId === paymentId),
      );
      return data.entitlements.length < before;
    });
  }

  async claimUserCheck(userId: string, day: string, limit: number): Promise<number | null> {
    return this.mutate((data) => {
      const key = userId + ":" + day;
      const count = data.checkUsage[key] ?? 0;
      if (count >= limit) return null;
      data.checkUsage[key] = count + 1;
      return count + 1;
    });
  }

  async releaseUserCheck(userId: string, day: string): Promise<void> {
    await this.mutate((data) => {
      const key = userId + ":" + day;
      data.checkUsage[key] = Math.max(0, (data.checkUsage[key] ?? 0) - 1);
    });
  }

  async userCheckCount(userId: string, day: string): Promise<number> {
    const data = await this.read();
    return data.checkUsage[userId + ":" + day] ?? 0;
  }

  async findAdminByUsername(username: string): Promise<AdminUser | null> {
    const data = await this.read();
    return data.adminUsers.find((a) => a.username === username) ?? null;
  }

  async findAdminById(id: string): Promise<AdminUser | null> {
    const data = await this.read();
    return data.adminUsers.find((a) => a.id === id) ?? null;
  }

  async createAdmin(
    username: string, passwordHash: string, mustChange: boolean,
  ): Promise<AdminUser | null> {
    return this.mutate((data) => {
      if (data.adminUsers.length > 0) return null;
      const admin: AdminUser = {
        id: randomUUID(), username, passwordHash, mustChangePassword: mustChange,
        failedAttempts: 0, lockedUntil: null, lastLoginAt: null,
        createdAt: new Date().toISOString(),
      };
      data.adminUsers.push(admin);
      return admin;
    });
  }

  async updateAdminPassword(id: string, passwordHash: string): Promise<void> {
    await this.mutate((data) => {
      const admin = data.adminUsers.find((a) => a.id === id);
      if (admin) { admin.passwordHash = passwordHash; admin.mustChangePassword = false; }
    });
  }

  async recordAdminFailure(id: string, lockedUntil: string | null): Promise<void> {
    await this.mutate((data) => {
      const admin = data.adminUsers.find((a) => a.id === id);
      if (admin) { admin.failedAttempts++; admin.lockedUntil = lockedUntil; }
    });
  }

  async recordAdminSuccess(id: string): Promise<void> {
    await this.mutate((data) => {
      const admin = data.adminUsers.find((a) => a.id === id);
      if (admin) {
        admin.failedAttempts = 0; admin.lockedUntil = null;
        admin.lastLoginAt = new Date().toISOString();
      }
    });
  }

  async createAdminSession(session: AdminSession): Promise<void> {
    await this.mutate((data) => {
      data.adminSessions = data.adminSessions.filter(
        (s) => new Date(s.expiresAt).getTime() > Date.now(),
      );
      data.adminSessions.push(session);
    });
  }

  async findAdminSession(tokenHash: string): Promise<AdminSession | null> {
    const data = await this.read();
    return data.adminSessions.find((s) => s.tokenHash === tokenHash) ?? null;
  }

  async deleteAdminSession(tokenHash: string): Promise<void> {
    await this.mutate((data) => {
      data.adminSessions = data.adminSessions.filter((s) => s.tokenHash !== tokenHash);
    });
  }

  async deleteAdminSessionsExcept(adminId: string, keepTokenHash: string): Promise<void> {
    await this.mutate((data) => {
      data.adminSessions = data.adminSessions.filter(
        (s) => s.adminId !== adminId || s.tokenHash === keepTokenHash,
      );
    });
  }

  async adminAudit(adminId: string | null, action: string, detail: string): Promise<void> {
    await this.mutate((data) => {
      data.audit.unshift({ adminId, action, detail, createdAt: new Date().toISOString() });
      data.audit = data.audit.slice(0, 200);
    });
  }

  async listDashboardUsers(search: string, limit: number): Promise<DashboardUser[]> {
    const data = await this.read();
    const now = Date.now();
    return data.users
      .filter((u) => !search || u.email.includes(search))
      .slice(-limit).reverse()
      .map((u) => ({
        id: u.id, email: u.email, name: u.name, createdAt: u.createdAt,
        reportCount: data.reports.filter((r) => r.userId === u.id).length,
        proExpiresAt: data.entitlements
          .filter((e) => e.userId === u.id && new Date(e.expiresAt).getTime() > now)
          .map((e) => e.expiresAt).sort().pop() ?? null,
      }));
  }

  async listPayments(limit: number): Promise<(EntitlementRecord & { email: string })[]> {
    const data = await this.read();
    return [...data.entitlements].reverse().slice(0, limit).map((e) => ({
      ...e,
      email: data.users.find((u) => u.id === e.userId)?.email ?? "",
    }));
  }

  async dashboardCounts() {
    const data = await this.read();
    const now = Date.now();
    return {
      users: data.users.length,
      proUsers: new Set(
        data.entitlements
          .filter((e) => new Date(e.expiresAt).getTime() > now)
          .map((e) => e.userId),
      ).size,
      reports: data.reports.length,
      payments: data.entitlements.length,
    };
  }

  async listAudit(limit: number) {
    const data = await this.read();
    return data.audit.slice(0, limit).map(({ action, detail, createdAt }) => ({
      action, detail, createdAt,
    }));
  }
}

// ---------- Postgres store (production) ----------

class PostgresStore implements Store {
  private poolPromise: Promise<import("pg").Pool> | null = null;
  private ready: Promise<void> | null = null;

  private connectionString: string;
  constructor(connectionString: string) { this.connectionString = connectionString; }

  private async pool(): Promise<import("pg").Pool> {
    if (!this.poolPromise) {
      this.poolPromise = (async () => {
        const { Pool } = await import("pg");
        const needsSsl =
          /sslmode=require/.test(this.connectionString) ||
          /neon\.tech|supabase\.co|pooler/.test(this.connectionString);
        return new Pool({
          connectionString: this.connectionString,
          ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
          max: 3,
        });
      })();
    }
    const pool = await this.poolPromise;
    if (!this.ready) {
      this.ready = (async () => {
        await pool.query(`
          CREATE TABLE IF NOT EXISTS checker_users (
            id TEXT PRIMARY KEY,
            email TEXT NOT NULL UNIQUE,
            name TEXT,
            password_hash TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
          );
          CREATE TABLE IF NOT EXISTS checker_sessions (
            token_hash TEXT PRIMARY KEY,
            user_id TEXT NOT NULL REFERENCES checker_users(id) ON DELETE CASCADE,
            expires_at TIMESTAMPTZ NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
          );
          CREATE TABLE IF NOT EXISTS checker_reports (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL REFERENCES checker_users(id) ON DELETE CASCADE,
            url TEXT NOT NULL,
            final_url TEXT NOT NULL,
            speed_score INT NOT NULL,
            seo_score INT NOT NULL,
            result JSONB NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
          );
          CREATE INDEX IF NOT EXISTS checker_reports_user_idx
            ON checker_reports (user_id, created_at DESC);
          CREATE TABLE IF NOT EXISTS checker_anon_checks (
            key_hash TEXT PRIMARY KEY,
            check_count INT NOT NULL DEFAULT 0,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
          );
          -- Email OTP accounts have no password; existing password
          -- users keep working unchanged.
          ALTER TABLE checker_users ALTER COLUMN password_hash DROP NOT NULL;
          CREATE TABLE IF NOT EXISTS checker_login_codes (
            id TEXT PRIMARY KEY,
            email TEXT NOT NULL,
            code_hash TEXT NOT NULL,
            expires_at TIMESTAMPTZ NOT NULL,
            attempts INT NOT NULL DEFAULT 0,
            consumed_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
          );
          CREATE INDEX IF NOT EXISTS checker_login_codes_email_idx
            ON checker_login_codes (email, created_at DESC);
          CREATE TABLE IF NOT EXISTS checker_entitlements (
            payment_id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL REFERENCES checker_users(id) ON DELETE CASCADE,
            email_hash TEXT NOT NULL,
            plan TEXT NOT NULL DEFAULT 'pro',
            source TEXT NOT NULL DEFAULT 'razorpay',
            paid_at TIMESTAMPTZ NOT NULL,
            expires_at TIMESTAMPTZ NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
          );
          CREATE INDEX IF NOT EXISTS checker_entitlements_user_idx
            ON checker_entitlements (user_id, expires_at DESC);
          CREATE TABLE IF NOT EXISTS checker_check_usage (
            user_id TEXT NOT NULL REFERENCES checker_users(id) ON DELETE CASCADE,
            day DATE NOT NULL,
            check_count INT NOT NULL DEFAULT 0,
            PRIMARY KEY (user_id, day)
          );
          CREATE TABLE IF NOT EXISTS checker_admin_users (
            id TEXT PRIMARY KEY,
            username TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            must_change_password BOOLEAN NOT NULL DEFAULT true,
            failed_attempts INT NOT NULL DEFAULT 0,
            locked_until TIMESTAMPTZ,
            last_login_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
          );
          CREATE TABLE IF NOT EXISTS checker_admin_sessions (
            token_hash TEXT PRIMARY KEY,
            admin_id TEXT NOT NULL REFERENCES checker_admin_users(id) ON DELETE CASCADE,
            csrf_hash TEXT NOT NULL,
            expires_at TIMESTAMPTZ NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
          );
          CREATE TABLE IF NOT EXISTS checker_admin_audit (
            id BIGSERIAL PRIMARY KEY,
            admin_id TEXT,
            action TEXT NOT NULL,
            detail TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
          );
        `);
      })();
    }
    await this.ready;
    return pool;
  }

  async createUser(input: Omit<User, "id" | "createdAt">): Promise<User> {
    const pool = await this.pool();
    const user: User = { ...input, id: randomUUID(), createdAt: new Date().toISOString() };
    try {
      await pool.query(
        "INSERT INTO checker_users (id, email, name, password_hash) VALUES ($1,$2,$3,$4)",
        [user.id, user.email, user.name, user.passwordHash],
      );
    } catch (error) {
      if ((error as { code?: string }).code === "23505") throw new EmailTakenError();
      throw error;
    }
    return user;
  }

  async findUserByEmail(email: string): Promise<User | null> {
    const pool = await this.pool();
    const { rows } = await pool.query(
      "SELECT id, email, name, password_hash, created_at FROM checker_users WHERE email = $1",
      [email],
    );
    return rows[0] ? rowToUser(rows[0]) : null;
  }

  async findUserById(id: string): Promise<User | null> {
    const pool = await this.pool();
    const { rows } = await pool.query(
      "SELECT id, email, name, password_hash, created_at FROM checker_users WHERE id = $1",
      [id],
    );
    return rows[0] ? rowToUser(rows[0]) : null;
  }

  async createSession(session: Session): Promise<void> {
    const pool = await this.pool();
    await pool.query("DELETE FROM checker_sessions WHERE expires_at < now()");
    await pool.query(
      "INSERT INTO checker_sessions (token_hash, user_id, expires_at) VALUES ($1,$2,$3)",
      [session.tokenHash, session.userId, session.expiresAt],
    );
  }

  async findSession(tokenHash: string): Promise<Session | null> {
    const pool = await this.pool();
    const { rows } = await pool.query(
      "SELECT token_hash, user_id, expires_at, created_at FROM checker_sessions WHERE token_hash = $1",
      [tokenHash],
    );
    if (!rows[0]) return null;
    return {
      tokenHash: rows[0].token_hash,
      userId: rows[0].user_id,
      expiresAt: new Date(rows[0].expires_at).toISOString(),
      createdAt: new Date(rows[0].created_at).toISOString(),
    };
  }

  async deleteSession(tokenHash: string): Promise<void> {
    const pool = await this.pool();
    await pool.query("DELETE FROM checker_sessions WHERE token_hash = $1", [tokenHash]);
  }

  async saveReport(input: Omit<SavedReport, "id" | "createdAt">): Promise<SavedReport> {
    const pool = await this.pool();
    const report: SavedReport = {
      ...input,
      id: randomUUID(),
      createdAt: new Date().toISOString(),
    };
    await pool.query(
      `INSERT INTO checker_reports (id, user_id, url, final_url, speed_score, seo_score, result)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [
        report.id,
        report.userId,
        report.url,
        report.finalUrl,
        report.speedScore,
        report.seoScore,
        JSON.stringify(report.result),
      ],
    );
    await pool.query(
      `DELETE FROM checker_reports WHERE user_id = $1 AND id NOT IN (
         SELECT id FROM checker_reports WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50
       )`,
      [input.userId],
    );
    return report;
  }

  async listReports(userId: string, limit = 50): Promise<ReportSummary[]> {
    const pool = await this.pool();
    const { rows } = await pool.query(
      `SELECT id, url, final_url, speed_score, seo_score, created_at
       FROM checker_reports WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [userId, limit],
    );
    return rows.map((row) => ({
      id: row.id,
      url: row.url,
      finalUrl: row.final_url,
      speedScore: row.speed_score,
      seoScore: row.seo_score,
      createdAt: new Date(row.created_at).toISOString(),
    }));
  }

  async getReport(userId: string, id: string): Promise<SavedReport | null> {
    const pool = await this.pool();
    const { rows } = await pool.query(
      "SELECT * FROM checker_reports WHERE id = $1 AND user_id = $2",
      [id, userId],
    );
    if (!rows[0]) return null;
    const row = rows[0];
    return {
      id: row.id,
      userId: row.user_id,
      url: row.url,
      finalUrl: row.final_url,
      speedScore: row.speed_score,
      seoScore: row.seo_score,
      createdAt: new Date(row.created_at).toISOString(),
      result: row.result as CheckResult,
    };
  }

  async deleteReport(userId: string, id: string): Promise<boolean> {
    const pool = await this.pool();
    const { rowCount } = await pool.query(
      "DELETE FROM checker_reports WHERE id = $1 AND user_id = $2",
      [id, userId],
    );
    return (rowCount ?? 0) > 0;
  }

  async claimAnonymousCheck(keyHash: string, limit: number): Promise<number | null> {
    const pool = await this.pool();
    // Single atomic statement: parallel requests cannot both take the
    // last free slot.
    const { rows } = await pool.query(
      `INSERT INTO checker_anon_checks (key_hash, check_count) VALUES ($1, 1)
       ON CONFLICT (key_hash) DO UPDATE
         SET check_count = checker_anon_checks.check_count + 1, updated_at = now()
         WHERE checker_anon_checks.check_count < $2
       RETURNING check_count`,
      [keyHash, limit],
    );
    return rows[0] ? Number(rows[0].check_count) : null;
  }

  async releaseAnonymousCheck(keyHash: string): Promise<void> {
    const pool = await this.pool();
    await pool.query(
      "UPDATE checker_anon_checks SET check_count = GREATEST(check_count - 1, 0), updated_at = now() WHERE key_hash = $1",
      [keyHash],
    );
  }

  async anonymousCheckCount(keyHash: string): Promise<number> {
    const pool = await this.pool();
    const { rows } = await pool.query(
      "SELECT check_count FROM checker_anon_checks WHERE key_hash = $1",
      [keyHash],
    );
    return rows[0] ? Number(rows[0].check_count) : 0;
  }

  async getOrCreateOtpUser(email: string): Promise<User> {
    const pool = await this.pool();
    const { rows } = await pool.query(
      `INSERT INTO checker_users (id, email, name, password_hash) VALUES ($1,$2,NULL,NULL)
       ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email
       RETURNING id, email, name, password_hash, created_at`,
      [randomUUID(), email],
    );
    return rowToUser(rows[0]);
  }

  async createLoginCode(email: string, codeHash: string, expiresAt: string): Promise<void> {
    const pool = await this.pool();
    await pool.query(
      "DELETE FROM checker_login_codes WHERE created_at < now() - interval '1 day'",
    );
    await pool.query(
      "INSERT INTO checker_login_codes (id, email, code_hash, expires_at) VALUES ($1,$2,$3,$4)",
      [randomUUID(), email, codeHash, expiresAt],
    );
  }

  async countRecentCodes(email: string, sinceIso: string): Promise<number> {
    const pool = await this.pool();
    const { rows } = await pool.query(
      "SELECT count(*)::int AS n FROM checker_login_codes WHERE email = $1 AND created_at >= $2",
      [email, sinceIso],
    );
    return Number(rows[0].n);
  }

  async lastCodeAt(email: string): Promise<string | null> {
    const pool = await this.pool();
    const { rows } = await pool.query(
      "SELECT created_at FROM checker_login_codes WHERE email = $1 ORDER BY created_at DESC LIMIT 1",
      [email],
    );
    return rows[0] ? new Date(rows[0].created_at).toISOString() : null;
  }

  async latestLoginCode(email: string): Promise<LoginCode | null> {
    const pool = await this.pool();
    const { rows } = await pool.query(
      `SELECT id, email, code_hash, expires_at, attempts, consumed_at, created_at
       FROM checker_login_codes WHERE email = $1 ORDER BY created_at DESC LIMIT 1`,
      [email],
    );
    if (!rows[0]) return null;
    const r = rows[0];
    return {
      id: r.id, email: r.email, codeHash: r.code_hash,
      expiresAt: new Date(r.expires_at).toISOString(),
      attempts: Number(r.attempts),
      consumedAt: r.consumed_at ? new Date(r.consumed_at).toISOString() : null,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async incrementCodeAttempts(id: string): Promise<void> {
    const pool = await this.pool();
    await pool.query(
      "UPDATE checker_login_codes SET attempts = attempts + 1 WHERE id = $1", [id],
    );
  }

  async consumeCode(id: string): Promise<void> {
    const pool = await this.pool();
    await pool.query(
      "UPDATE checker_login_codes SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL",
      [id],
    );
  }

  async deleteUser(userId: string): Promise<void> {
    const pool = await this.pool();
    const user = await this.findUserById(userId);
    await pool.query("DELETE FROM checker_users WHERE id = $1", [userId]);
    if (user) {
      await pool.query("DELETE FROM checker_login_codes WHERE email = $1", [user.email]);
    }
  }

  async saveEntitlement(
    userId: string,
    record: Omit<EntitlementRecord, "userId" | "createdAt">,
  ): Promise<"saved" | "exists" | "conflict"> {
    const pool = await this.pool();
    const { rows } = await pool.query(
      `INSERT INTO checker_entitlements
         (payment_id, user_id, email_hash, plan, source, paid_at, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (payment_id) DO NOTHING
       RETURNING payment_id`,
      [record.paymentId, userId, record.emailHash, record.plan, record.source,
       record.paidAt, record.expiresAt],
    );
    if (rows[0]) return "saved";
    const existing = await pool.query(
      "SELECT user_id FROM checker_entitlements WHERE payment_id = $1",
      [record.paymentId],
    );
    return existing.rows[0]?.user_id === userId ? "exists" : "conflict";
  }

  async listEntitlements(userId: string): Promise<EntitlementRecord[]> {
    const pool = await this.pool();
    const { rows } = await pool.query(
      `SELECT payment_id, user_id, email_hash, plan, source, paid_at, expires_at, created_at
       FROM checker_entitlements WHERE user_id = $1 ORDER BY expires_at DESC`,
      [userId],
    );
    return rows.map(rowToEntitlement);
  }

  async revokeEntitlement(userId: string, paymentId: string): Promise<boolean> {
    const pool = await this.pool();
    const { rowCount } = await pool.query(
      "DELETE FROM checker_entitlements WHERE user_id = $1 AND payment_id = $2",
      [userId, paymentId],
    );
    return (rowCount ?? 0) > 0;
  }

  async claimUserCheck(userId: string, day: string, limit: number): Promise<number | null> {
    const pool = await this.pool();
    const { rows } = await pool.query(
      `INSERT INTO checker_check_usage (user_id, day, check_count) VALUES ($1,$2,1)
       ON CONFLICT (user_id, day) DO UPDATE
         SET check_count = checker_check_usage.check_count + 1
         WHERE checker_check_usage.check_count < $3
       RETURNING check_count`,
      [userId, day, limit],
    );
    return rows[0] ? Number(rows[0].check_count) : null;
  }

  async releaseUserCheck(userId: string, day: string): Promise<void> {
    const pool = await this.pool();
    await pool.query(
      `UPDATE checker_check_usage
       SET check_count = GREATEST(check_count - 1, 0)
       WHERE user_id = $1 AND day = $2`,
      [userId, day],
    );
  }

  async userCheckCount(userId: string, day: string): Promise<number> {
    const pool = await this.pool();
    const { rows } = await pool.query(
      "SELECT check_count FROM checker_check_usage WHERE user_id = $1 AND day = $2",
      [userId, day],
    );
    return rows[0] ? Number(rows[0].check_count) : 0;
  }

  async findAdminByUsername(username: string): Promise<AdminUser | null> {
    const pool = await this.pool();
    const { rows } = await pool.query(
      "SELECT * FROM checker_admin_users WHERE username = $1", [username],
    );
    return rows[0] ? rowToAdmin(rows[0]) : null;
  }

  async findAdminById(id: string): Promise<AdminUser | null> {
    const pool = await this.pool();
    const { rows } = await pool.query(
      "SELECT * FROM checker_admin_users WHERE id = $1", [id],
    );
    return rows[0] ? rowToAdmin(rows[0]) : null;
  }

  async createAdmin(
    username: string, passwordHash: string, mustChange: boolean,
  ): Promise<AdminUser | null> {
    const pool = await this.pool();
    // Only the first admin can ever be seeded this way.
    const { rows } = await pool.query(
      `INSERT INTO checker_admin_users (id, username, password_hash, must_change_password)
       SELECT $1,$2,$3,$4 WHERE NOT EXISTS (SELECT 1 FROM checker_admin_users)
       RETURNING *`,
      [randomUUID(), username, passwordHash, mustChange],
    );
    return rows[0] ? rowToAdmin(rows[0]) : null;
  }

  async updateAdminPassword(id: string, passwordHash: string): Promise<void> {
    const pool = await this.pool();
    await pool.query(
      `UPDATE checker_admin_users
       SET password_hash = $2, must_change_password = false WHERE id = $1`,
      [id, passwordHash],
    );
  }

  async recordAdminFailure(id: string, lockedUntil: string | null): Promise<void> {
    const pool = await this.pool();
    await pool.query(
      `UPDATE checker_admin_users
       SET failed_attempts = failed_attempts + 1, locked_until = $2 WHERE id = $1`,
      [id, lockedUntil],
    );
  }

  async recordAdminSuccess(id: string): Promise<void> {
    const pool = await this.pool();
    await pool.query(
      `UPDATE checker_admin_users
       SET failed_attempts = 0, locked_until = NULL, last_login_at = now() WHERE id = $1`,
      [id],
    );
  }

  async createAdminSession(session: AdminSession): Promise<void> {
    const pool = await this.pool();
    await pool.query("DELETE FROM checker_admin_sessions WHERE expires_at < now()");
    await pool.query(
      `INSERT INTO checker_admin_sessions (token_hash, admin_id, csrf_hash, expires_at)
       VALUES ($1,$2,$3,$4)`,
      [session.tokenHash, session.adminId, session.csrfHash, session.expiresAt],
    );
  }

  async findAdminSession(tokenHash: string): Promise<AdminSession | null> {
    const pool = await this.pool();
    const { rows } = await pool.query(
      "SELECT * FROM checker_admin_sessions WHERE token_hash = $1", [tokenHash],
    );
    if (!rows[0]) return null;
    const r = rows[0];
    return {
      tokenHash: r.token_hash, adminId: r.admin_id, csrfHash: r.csrf_hash,
      expiresAt: new Date(r.expires_at).toISOString(),
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async deleteAdminSession(tokenHash: string): Promise<void> {
    const pool = await this.pool();
    await pool.query(
      "DELETE FROM checker_admin_sessions WHERE token_hash = $1", [tokenHash],
    );
  }

  async deleteAdminSessionsExcept(adminId: string, keepTokenHash: string): Promise<void> {
    const pool = await this.pool();
    await pool.query(
      `DELETE FROM checker_admin_sessions
       WHERE admin_id = $1 AND token_hash <> $2`,
      [adminId, keepTokenHash],
    );
  }

  async adminAudit(adminId: string | null, action: string, detail: string): Promise<void> {
    const pool = await this.pool();
    await pool.query(
      "INSERT INTO checker_admin_audit (admin_id, action, detail) VALUES ($1,$2,$3)",
      [adminId, action, detail.slice(0, 300)],
    );
  }

  async listDashboardUsers(search: string, limit: number): Promise<DashboardUser[]> {
    const pool = await this.pool();
    const { rows } = await pool.query(
      `SELECT u.id, u.email, u.name, u.created_at,
              (SELECT count(*)::int FROM checker_reports r WHERE r.user_id = u.id) AS report_count,
              (SELECT max(e.expires_at) FROM checker_entitlements e
                WHERE e.user_id = u.id AND e.expires_at > now()) AS pro_expires_at
       FROM checker_users u
       WHERE ($1 = '' OR u.email ILIKE '%' || $1 || '%')
       ORDER BY u.created_at DESC LIMIT $2`,
      [search, limit],
    );
    return rows.map((r) => ({
      id: r.id, email: r.email, name: r.name ?? null,
      createdAt: new Date(r.created_at).toISOString(),
      reportCount: Number(r.report_count),
      proExpiresAt: r.pro_expires_at ? new Date(r.pro_expires_at).toISOString() : null,
    }));
  }

  async listPayments(limit: number): Promise<(EntitlementRecord & { email: string })[]> {
    const pool = await this.pool();
    const { rows } = await pool.query(
      `SELECT e.*, u.email FROM checker_entitlements e
       JOIN checker_users u ON u.id = e.user_id
       ORDER BY e.created_at DESC LIMIT $1`,
      [limit],
    );
    return rows.map((r) => ({ ...rowToEntitlement(r), email: r.email }));
  }

  async dashboardCounts() {
    const pool = await this.pool();
    const { rows } = await pool.query(
      `SELECT
         (SELECT count(*)::int FROM checker_users) AS users,
         (SELECT count(DISTINCT user_id)::int FROM checker_entitlements
           WHERE expires_at > now()) AS pro_users,
         (SELECT count(*)::int FROM checker_reports) AS reports,
         (SELECT count(*)::int FROM checker_entitlements) AS payments`,
    );
    const r = rows[0];
    return {
      users: Number(r.users), proUsers: Number(r.pro_users),
      reports: Number(r.reports), payments: Number(r.payments),
    };
  }

  async listAudit(limit: number) {
    const pool = await this.pool();
    const { rows } = await pool.query(
      `SELECT action, detail, created_at FROM checker_admin_audit
       ORDER BY created_at DESC LIMIT $1`,
      [limit],
    );
    return rows.map((r) => ({
      action: r.action, detail: r.detail,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }
}

function rowToUser(row: Record<string, unknown>): User {
  return {
    id: String(row.id),
    email: String(row.email),
    name: row.name ? String(row.name) : null,
    passwordHash: row.password_hash ? String(row.password_hash) : null,
    createdAt: new Date(row.created_at as string).toISOString(),
  };
}

function rowToEntitlement(row: Record<string, unknown>): EntitlementRecord {
  return {
    paymentId: String(row.payment_id),
    userId: String(row.user_id),
    emailHash: String(row.email_hash),
    plan: "pro",
    source: row.source === "manual" ? "manual" : "razorpay",
    paidAt: new Date(row.paid_at as string).toISOString(),
    expiresAt: new Date(row.expires_at as string).toISOString(),
    createdAt: new Date(row.created_at as string).toISOString(),
  };
}

function rowToAdmin(row: Record<string, unknown>): AdminUser {
  return {
    id: String(row.id),
    username: String(row.username),
    passwordHash: String(row.password_hash),
    mustChangePassword: Boolean(row.must_change_password),
    failedAttempts: Number(row.failed_attempts),
    lockedUntil: row.locked_until
      ? new Date(row.locked_until as string).toISOString() : null,
    lastLoginAt: row.last_login_at
      ? new Date(row.last_login_at as string).toISOString() : null,
    createdAt: new Date(row.created_at as string).toISOString(),
  };
}

let cached: Store | null = null;

export function getStore(): Store {
  if (cached) return cached;
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (databaseUrl) {
    cached = new PostgresStore(databaseUrl);
    return cached;
  }
  if (process.env.NODE_ENV === "production" && !process.env.CHECKER_DATA_FILE) {
    throw new StoreNotConfiguredError();
  }
  const file =
    process.env.CHECKER_DATA_FILE ??
    path.join(process.cwd(), ".data", "checker.json");
  cached = new FileStore(path.resolve(/*turbopackIgnore: true*/ file));
  return cached;
}

/** True when accounts can work in this environment (for UI messaging). */
export function accountsConfigured(): boolean {
  return Boolean(
    process.env.DATABASE_URL?.trim() ||
      process.env.CHECKER_DATA_FILE ||
      process.env.NODE_ENV !== "production",
  );
}
