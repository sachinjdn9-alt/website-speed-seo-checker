import type { Metadata } from "next";
import { LegalPage } from "../legal";
export const metadata: Metadata = { title: "Terms of Service - Shiviteq Speed & SEO Checker" };
export default function Terms() {
  return (
    <LegalPage title="Terms of Service">
      <h2>The service</h2>
      <p>Shiviteq Speed &amp; SEO Checker measures a public web page live with Shiviteq own engine and reports speed and on-page SEO scores, issues and fixes. Scores are our own measurements and estimates, not Google scores, and response times vary with network distance. We do not guarantee rankings, traffic or sales.</p>
      <h2>Plans and prices</h2>
      <ul>
        <li><b>Free, ₹0:</b> 2 checks without an account with full speed detail and SEO score. A free account adds detailed SEO findings, 10 checks a day and your latest 10 saved reports.</li>
        <li><b>Pro, ₹99/month:</b> unlimited checks, full advanced SEO and keyword analysis, saved history of 50 reports and PDF export for 30 days from payment. This is a one-time payment for 30 days, not an auto-renewing subscription. Nothing is charged again automatically; access ends after 30 days unless you buy again.</li>
      </ul>
      <p>Payments are processed securely by Razorpay. We never see or store your card, UPI or bank details. Prices are in Indian Rupees and include applicable taxes unless shown otherwise at checkout.</p>
      <h2>Access and restore</h2>
      <p>Pro is linked to the email you enter at checkout. If you are logged in, Pro is saved to your account and works on any phone after login. Guests get a secure access cookie in the browser. Keep your Razorpay payment ID (starts with pay_) safe. On a new phone or browser, log in and claim the payment, or use Restore access with the same email and payment ID.</p>
      <h2>Accounts</h2>
      <p>Accounts use email login codes, no password needed. Existing password accounts keep working. Keep your email account secure, because anyone with access to your email can log in. Saved reports are visible only to your account. You can delete your account and its saved reports from the account panel; deleting also removes plan records, though guest restore by payment ID may still work.</p>
      <h2>Fair use</h2>
      <p>Check only sites you own or have permission to test. Do not overload the service, bypass plan limits, or use it to attack other sites. We may limit or stop access for misuse. Fair-use rate limits apply even on Pro.</p>
      <h2>Refunds</h2>
      <p>See our <a href="/refund">Refund Policy</a>. Because Pro unlocks immediately, refunds are limited to the cases described there.</p>
      <h2>Contact</h2>
      <p>Questions: <a href="mailto:support@shiviteq.co.in">support@shiviteq.co.in</a></p>
    </LegalPage>
  );
}
