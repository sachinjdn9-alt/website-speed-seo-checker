type AnalyticsParams = { plan?: "pro"; value?: number; currency?: "INR" };
type AnalyticsEvent =
  | "login_otp_request" | "login_success" | "checkout_start"
  | "purchase_success" | "check_run" | "pdf_download";

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

const ALLOWED_KEYS = new Set(["plan", "value", "currency"]);

/** GA4 events with non-personal params only. Never pass email, checked
 *  URL, payment ID or report content here. */
export function trackEvent(event: AnalyticsEvent, params: AnalyticsParams = {}) {
  if (typeof window === "undefined" || typeof window.gtag !== "function") return;
  const safe: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(params)) {
    if (!ALLOWED_KEYS.has(key) || value === undefined) continue;
    if (key === "value" && (typeof value !== "number" || !Number.isFinite(value) || value < 0)) continue;
    safe[key] = value;
  }
  window.gtag("event", event, safe);
}
