import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { normalizeEmail } from "./payment-core.ts";

export const OTP_TTL_MS = 10 * 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_MAX_PER_HOUR = 5;
export const OTP_COOLDOWN_MS = 60 * 1000;

export function generateOtp(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}
export function hashOtp(email: string, code: string, secret: string): string {
  return createHmac("sha256", secret)
    .update("checker-otp:" + normalizeEmail(email) + ":" + code).digest("hex");
}
export function otpMatches(email: string, code: unknown, storedHash: string, secret: string): boolean {
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) return false;
  const expected = Buffer.from(hashOtp(email, code, secret));
  const given = Buffer.from(storedHash || "");
  return expected.length === given.length && timingSafeEqual(expected, given);
}
