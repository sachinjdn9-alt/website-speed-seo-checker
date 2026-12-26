"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

interface DashUser {
  id: string; email: string; name: string | null; createdAt: string;
  reportCount: number; proExpiresAt: string | null;
}
interface Payment {
  paymentId: string; userId: string; email: string; source: string;
  paidAt: string; expiresAt: string;
}
interface Dashboard {
  counts: { users: number; proUsers: number; reports: number; payments: number };
  users: DashUser[];
  payments: Payment[];
  audit: { action: string; detail: string; createdAt: string }[];
}

export default function AdminClient() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [admin, setAdmin] = useState<string | null>(null);
  const [mustChange, setMustChange] = useState(false);
  const [csrf, setCsrf] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [dash, setDash] = useState<Dashboard | null>(null);
  const [search, setSearch] = useState("");
  const [grantEmail, setGrantEmail] = useState("");
  const [grantDays, setGrantDays] = useState(30);

  const loadDashboard = useCallback(async (q = "") => {
    const res = await fetch("/api/admin/dashboard" + (q ? `?search=${encodeURIComponent(q)}` : ""));
    if (res.ok) setDash((await res.json()) as Dashboard);
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/admin/me");
        const data = (await res.json()) as {
          admin?: { username: string; mustChangePassword: boolean } | null;
        };
        if (data.admin) {
          setAdmin(data.admin.username);
          setMustChange(data.admin.mustChangePassword);
          // CSRF token is issued at login; after a page reload the
          // admin logs in again to mutate. Dashboard read still works.
          if (!data.admin.mustChangePassword) void loadDashboard();
        }
      } catch { /* ignore */ }
    })();
  }, [loadDashboard]);

  async function login(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = (await res.json()) as {
        username?: string; mustChangePassword?: boolean; csrf?: string; error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? "Login failed.");
      setAdmin(data.username ?? username);
      setMustChange(Boolean(data.mustChangePassword));
      setCsrf(data.csrf ?? "");
      setPassword("");
      if (!data.mustChangePassword) void loadDashboard();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Login failed.");
    } finally { setBusy(false); }
  }

  async function changePassword(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/admin/change-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ csrf, currentPassword, newPassword }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not change password.");
      setMustChange(false);
      setCurrentPassword(""); setNewPassword("");
      setNotice("Password changed. Other admin sessions were signed out.");
      void loadDashboard();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not change password.");
    } finally { setBusy(false); }
  }

  async function planAction(body: Record<string, unknown>, success: string) {
    setBusy(true); setError(""); setNotice("");
    try {
      const res = await fetch("/api/admin/users/plan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ csrf, ...body }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Action failed.");
      setNotice(success);
      void loadDashboard(search);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action failed.");
    } finally { setBusy(false); }
  }

  async function logout() {
    await fetch("/api/admin/logout", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ csrf }),
    }).catch(() => undefined);
    setAdmin(null); setDash(null); setCsrf(""); setMustChange(false);
  }

  if (!admin) {
    return (
      <main className="admin-shell">
        <form className="admin-card" onSubmit={(e) => void login(e)}>
          <h1>Shiviteq Checker Admin</h1>
          <p className="muted">Users, Pro plans and payments for speed.shiviteq.co.in.</p>
          <label>Username
            <input value={username} onChange={(e) => setUsername(e.target.value)}
              autoComplete="username" required />
          </label>
          <label>Password
            <input type="password" value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password" required />
          </label>
          {error && <p className="admin-error" role="alert">{error}</p>}
          <button type="submit" className="btn-lime" disabled={busy}>
            {busy ? "Please wait…" : "Log in"}
          </button>
        </form>
      </main>
    );
  }

  if (mustChange) {
    return (
      <main className="admin-shell">
        <form className="admin-card" onSubmit={(e) => void changePassword(e)}>
          <h1>Set your admin password</h1>
          <p className="muted">
            Logged in as {admin}. The temporary password must be changed
            before the dashboard opens.
          </p>
          <label>Current (temporary) password
            <input type="password" value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password" required />
          </label>
          <label>New password (12+ characters)
            <input type="password" value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password" required />
          </label>
          {error && <p className="admin-error" role="alert">{error}</p>}
          <button type="submit" className="btn-lime" disabled={busy}>
            {busy ? "Please wait…" : "Change password"}
          </button>
          <button type="button" className="link-btn" onClick={() => void logout()}>
            Log out
          </button>
        </form>
      </main>
    );
  }

  return (
    <main className="admin-shell admin-wide">
      <div className="admin-head">
        <h1>Checker Admin</h1>
        <span className="muted">{admin}</span>
        <button type="button" className="btn-ghost" onClick={() => void logout()}>
          Log out
        </button>
      </div>
      {error && <p className="admin-error" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}
      {!csrf && (
        <p className="admin-notice">
          You are viewing after a page reload. Log out and log in again to
          grant or revoke plans.
        </p>
      )}
      {dash && (
        <>
          <section className="admin-stats" aria-label="Counts">
            <div><b>{dash.counts.users}</b><span>Users</span></div>
            <div><b>{dash.counts.proUsers}</b><span>Pro users</span></div>
            <div><b>{dash.counts.reports}</b><span>Saved reports</span></div>
            <div><b>{dash.counts.payments}</b><span>Payments/grants</span></div>
          </section>

          <section className="admin-card">
            <h2>Grant Pro</h2>
            <form
              className="admin-grant"
              onSubmit={(e) => {
                e.preventDefault();
                void planAction(
                  { action: "grant", email: grantEmail.trim(), days: grantDays },
                  `Pro granted to ${grantEmail.trim()} for ${grantDays} days.`,
                );
              }}
            >
              <label>Email
                <input type="email" value={grantEmail}
                  onChange={(e) => setGrantEmail(e.target.value)} required />
              </label>
              <label>Days
                <input type="number" min={1} max={365} value={grantDays}
                  onChange={(e) => setGrantDays(Number(e.target.value))} />
              </label>
              <button type="submit" className="btn-lime" disabled={busy || !csrf}>
                Grant Pro
              </button>
            </form>
          </section>

          <section className="admin-card">
            <h2>Users</h2>
            <form
              className="admin-grant"
              onSubmit={(e) => { e.preventDefault(); void loadDashboard(search); }}
            >
              <label>Search email
                <input value={search} onChange={(e) => setSearch(e.target.value)} />
              </label>
              <button type="submit" className="btn-ghost">Search</button>
            </form>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr><th>Email</th><th>Joined</th><th>Reports</th><th>Plan</th><th /></tr>
                </thead>
                <tbody>
                  {dash.users.map((u) => (
                    <tr key={u.id}>
                      <td>{u.email}</td>
                      <td>{new Date(u.createdAt).toLocaleDateString()}</td>
                      <td>{u.reportCount}</td>
                      <td>{u.proExpiresAt
                        ? `Pro until ${new Date(u.proExpiresAt).toLocaleDateString()}`
                        : "Free"}</td>
                      <td>
                        <button
                          type="button" className="btn-ghost" disabled={busy || !csrf}
                          onClick={() => void planAction(
                            { action: "extend", email: u.email, days: 30 },
                            `Pro extended for ${u.email}.`,
                          )}
                        >
                          +30d Pro
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="admin-card">
            <h2>Payments and grants</h2>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr><th>Email</th><th>Payment ID</th><th>Source</th><th>Expires</th><th /></tr>
                </thead>
                <tbody>
                  {dash.payments.map((pay) => (
                    <tr key={pay.paymentId}>
                      <td>{pay.email}</td>
                      <td className="mono small">{pay.paymentId}</td>
                      <td>{pay.source}</td>
                      <td>{new Date(pay.expiresAt).toLocaleDateString()}</td>
                      <td>
                        <button
                          type="button" className="btn-ghost" disabled={busy || !csrf}
                          onClick={() => void planAction(
                            { action: "revoke", userId: pay.userId, paymentId: pay.paymentId },
                            "Pro revoked.",
                          )}
                        >
                          Revoke
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="admin-card">
            <h2>Recent admin activity</h2>
            <ul className="admin-audit">
              {dash.audit.map((a, i) => (
                <li key={i}>
                  <span className="mono small">{a.action}</span> {a.detail}
                  <span className="muted small"> · {new Date(a.createdAt).toLocaleString()}</span>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </main>
  );
}
