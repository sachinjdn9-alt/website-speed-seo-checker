// Speed checker plans. Sachin chose Pro only: ₹99/month, billed as a
// one-time Razorpay payment for 30 days. There is no Lifetime plan and
// no auto-renewal: access ends after 30 days unless the user buys again.
export type PlanId = "pro";
export const PRO_PLAN = {
  id: "pro" as PlanId,
  name: "Pro",
  amountPaise: 9900,
  priceLabel: "₹99/month",
  durationLabel: "30 days, one-time payment, no auto-renewal",
  days: 30,
};
export function isPlanId(v: unknown): v is PlanId { return v === "pro"; }

export const ACCESS = {
  anonymousChecks: 2,
  freeChecksPerDay: 10,
  freeHistory: 10,
  proHistory: 50,
} as const;
