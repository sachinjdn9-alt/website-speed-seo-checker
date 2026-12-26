// Store + OTP service tests against the local JSON file store.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.CHECKER_DATA_FILE = path.join(
  mkdtempSync(path.join(tmpdir(), "checker-auth-")), "data.json",
);
process.env.AUTH_SECRET = "test-auth-secret-at-least-32-characters";
delete process.env.DATABASE_URL;

const { getStore } = await import("../lib/store.ts");
const { hashOtp } = await import("../lib/otp-core.ts");
const { verifyLoginCode, hashPassword, verifyPassword } = await import("../lib/auth.ts");

let failures = 0;
function check(name, cond) {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures++;
}
const store = getStore();
const secret = process.env.AUTH_SECRET;
const email = "otp-user@gmail.com";

// Existing password user keeps working; OTP login reuses the account.
const passwordUser = await store.createUser({
  email, name: "Existing", passwordHash: await hashPassword("correct-password-1"),
});
check("password verify", await verifyPassword("correct-password-1", passwordUser.passwordHash));
check("wrong password rejected", !(await verifyPassword("nope-nope", passwordUser.passwordHash)));

await store.createLoginCode(email, hashOtp(email, "123456", secret),
  new Date(Date.now() + 10 * 60000).toISOString());
check("wrong OTP rejected", !(await verifyLoginCode(email, "000000")).ok);
const good = await verifyLoginCode(email, "123456");
check("correct OTP logs in existing account", good.ok && good.user.id === passwordUser.id);
check("consumed OTP cannot replay", !(await verifyLoginCode(email, "123456")).ok);

// Expired code
const email2 = "expired@gmail.com";
await store.createLoginCode(email2, hashOtp(email2, "222222", secret),
  new Date(Date.now() - 1000).toISOString());
check("expired OTP rejected", !(await verifyLoginCode(email2, "222222")).ok);

// Attempt limit: 5 wrong, then even correct fails
const email3 = "attempts@gmail.com";
await store.createLoginCode(email3, hashOtp(email3, "333333", secret),
  new Date(Date.now() + 10 * 60000).toISOString());
for (let i = 0; i < 5; i++) await verifyLoginCode(email3, "999999");
check("OTP locked after 5 attempts", !(await verifyLoginCode(email3, "333333")).ok);

// New OTP-only account has no password
const email4 = "new-otp@gmail.com";
await store.createLoginCode(email4, hashOtp(email4, "444444", secret),
  new Date(Date.now() + 10 * 60000).toISOString());
const created = await verifyLoginCode(email4, "444444");
check("OTP signup creates account", created.ok && created.user.passwordHash === null);

// Entitlements: save, exists, conflict, revoke
const record = {
  paymentId: "pay_TEST1", emailHash: "a".repeat(64), plan: "pro",
  source: "razorpay", paidAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 30 * 86400000).toISOString(),
};
check("entitlement saved", await store.saveEntitlement(created.user.id, record) === "saved");
check("entitlement duplicate exists", await store.saveEntitlement(created.user.id, record) === "exists");
check("entitlement other account conflict",
  await store.saveEntitlement(passwordUser.id, record) === "conflict");
check("entitlement listed", (await store.listEntitlements(created.user.id)).length === 1);
check("entitlement revoked", await store.revokeEntitlement(created.user.id, "pay_TEST1"));

// Free daily quota claim/release
const day = new Date().toISOString().slice(0, 10);
check("quota claim 1", await store.claimUserCheck(created.user.id, day, 2) === 1);
check("quota claim 2", await store.claimUserCheck(created.user.id, day, 2) === 2);
check("quota claim blocked at limit", await store.claimUserCheck(created.user.id, day, 2) === null);
await store.releaseUserCheck(created.user.id, day);
check("quota release refunds", await store.claimUserCheck(created.user.id, day, 2) === 2);

// Cross-account report isolation + delete cascade
const report = await store.saveReport({
  userId: created.user.id, url: "example.com", finalUrl: "https://example.com/",
  speedScore: 90, seoScore: 80, result: { fake: true },
});
check("owner report", Boolean(await store.getReport(created.user.id, report.id)));
check("other account report null", await store.getReport(passwordUser.id, report.id) === null);
await store.deleteUser(created.user.id);
check("delete removes user", await store.findUserById(created.user.id) === null);
check("delete removes reports", await store.getReport(created.user.id, report.id) === null);

// Admin seed only once
const admin = await store.createAdmin("shiviteqadmin", "scrypt$hash", true);
check("admin seeded", Boolean(admin));
check("second admin seed refused", await store.createAdmin("other", "scrypt$hash", true) === null);

console.log(failures ? `\n${failures} FAILURE(S)` : "\nALL AUTH/STORE TESTS PASSED");
process.exit(failures ? 1 : 0);
