import type { Metadata } from "next";
import { LegalPage } from "../legal";
export const metadata: Metadata = { title: "Refund Policy - Shiviteq Speed & SEO Checker" };
export default function Refund() {
  return (
    <LegalPage title="Refund Policy">
      <h2>Digital service</h2>
      <p>Pro (₹99/month, 30 days, one-time payment with no auto-renewal) unlocks unlimited checks, advanced SEO analysis, larger history and PDF export immediately after payment. Because access is delivered instantly, we generally do not refund payments after Pro features have been used.</p>
      <h2>When we refund</h2>
      <ul>
        <li>Duplicate payment for the same Pro period.</li>
        <li>Payment deducted but Pro was not unlocked and we cannot restore it.</li>
        <li>A technical fault on our side that prevents checks or PDF export and cannot be fixed within a reasonable time.</li>
      </ul>
      <h2>How to ask</h2>
      <p>Email <a href="mailto:support@shiviteq.co.in">support@shiviteq.co.in</a> within 7 days of payment with the email used at checkout and your Razorpay payment ID (starts with pay_). Approved refunds go back to the original payment method through Razorpay, usually within 5 to 10 business days after approval.</p>
      <h2>Failed payments</h2>
      <p>If a payment fails or is cancelled, Pro is not unlocked. If money was deducted for a failed payment, your bank or Razorpay normally reverses it automatically; contact us with the payment ID if it does not return.</p>
    </LegalPage>
  );
}
