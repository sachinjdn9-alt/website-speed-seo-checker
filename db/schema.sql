-- Reference only: the app creates these tables automatically on first use
-- when DATABASE_URL is set (see lib/store.ts). Run manually only if you
-- prefer provisioning the schema yourself.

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

-- Anonymous free-check quota (2 checks, then free sign-up required).
-- key_hash is a SHA-256 of IP + user-agent; raw IPs are never stored.
CREATE TABLE IF NOT EXISTS checker_anon_checks (
  key_hash TEXT PRIMARY KEY,
  check_count INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Email OTP login (password_hash is nullable for OTP-only accounts;
-- existing password users keep working).
-- ALTER TABLE checker_users ALTER COLUMN password_hash DROP NOT NULL;
CREATE TABLE IF NOT EXISTS checker_login_codes (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Pro entitlements: Razorpay payments and manual admin grants.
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

-- Free-account daily check quota (10/day; Pro unlimited).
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
