import { evaluateOrder, evaluatePayment, type Entitlement } from "@/lib/payment-core";
import { razorpayFetch } from "@/lib/payment-server";

export type FetchedPayment =
  | { ok: true; entitlement: Entitlement }
  | { ok: false; reason: "invalid" | "expired" };

/**
 * Fetch a payment AND its order from Razorpay and verify both. The
 * order-notes product check is what stops a same-price payment for
 * another Shiviteq product from unlocking Pro here.
 */
export async function fetchVerifiedPayment(
  paymentId: string, email: string,
): Promise<FetchedPayment> {
  const paymentRes = await razorpayFetch("/payments/" + encodeURIComponent(paymentId));
  if (paymentRes.status !== 200) return { ok: false, reason: "invalid" };
  const orderId = paymentRes.json.order_id;
  if (typeof orderId !== "string" || !/^order_[A-Za-z0-9]+$/.test(orderId)) {
    return { ok: false, reason: "invalid" };
  }
  const orderRes = await razorpayFetch("/orders/" + encodeURIComponent(orderId));
  if (orderRes.status !== 200) return { ok: false, reason: "invalid" };
  if (!evaluateOrder(orderRes.json, email)) return { ok: false, reason: "invalid" };
  return evaluatePayment(paymentRes.json, email);
}
