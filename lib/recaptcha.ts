// Google reCAPTCHA v2 ("I'm not a robot" checkbox) verification.
//
// Keys come only from the environment, never from code:
//   NEXT_PUBLIC_RECAPTCHA_SITE_KEY  public site key (browser widget)
//   RECAPTCHA_SECRET_KEY            secret key (server only, never NEXT_PUBLIC_)
//
// Create a v2 checkbox key pair at https://www.google.com/recaptcha/admin
// and add the production domains (speed.shiviteq.co.in,
// website-speed-seo-checker.vercel.app, localhost for local testing).
//
// Behaviour: when both keys are set, a valid token is required. When
// neither is set, reCAPTCHA is off (local dev / before keys are created).
// When only one is set, verification fails closed with a 503 so a
// half-configured deployment cannot silently run without bot protection.

export type RecaptchaResult =
  | { ok: true; configured: boolean }
  | { ok: false; status: number; error: string };

export function recaptchaConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY?.trim() &&
      process.env.RECAPTCHA_SECRET_KEY?.trim(),
  );
}

function clientIp(request: Request): string | undefined {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined;
}

export async function verifyRecaptcha(
  request: Request,
  token: unknown,
): Promise<RecaptchaResult> {
  const siteKey = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY?.trim();
  const secret = process.env.RECAPTCHA_SECRET_KEY?.trim();
  if (!siteKey && !secret) return { ok: true, configured: false };
  if (!siteKey || !secret) {
    return {
      ok: false,
      status: 503,
      error:
        "reCAPTCHA is only half configured on this deployment. Set both NEXT_PUBLIC_RECAPTCHA_SITE_KEY and RECAPTCHA_SECRET_KEY, then redeploy.",
    };
  }
  if (typeof token !== "string" || !token.trim() || token.length > 4096) {
    return {
      ok: false,
      status: 400,
      error: "Please complete the reCAPTCHA check first, then try again.",
    };
  }
  try {
    const params = new URLSearchParams({ secret, response: token });
    const ip = clientIp(request);
    if (ip) params.set("remoteip", ip);
    const res = await fetch("https://www.google.com/recaptcha/api/siteverify", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: params,
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      return {
        ok: false,
        status: 503,
        error: "reCAPTCHA verification is unavailable right now. Please try again in a minute.",
      };
    }
    const data = (await res.json()) as { success?: boolean };
    if (data.success !== true) {
      return {
        ok: false,
        status: 403,
        error: "reCAPTCHA verification failed. Please tick the box again and retry.",
      };
    }
    return { ok: true, configured: true };
  } catch {
    return {
      ok: false,
      status: 503,
      error: "reCAPTCHA verification is unavailable right now. Please try again in a minute.",
    };
  }
}
