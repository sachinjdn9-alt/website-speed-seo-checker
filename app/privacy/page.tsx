import type { Metadata } from "next";
import { LegalPage } from "../legal";
export const metadata: Metadata = { title: "Privacy Policy - Shiviteq Speed & SEO Checker" };
export default function Privacy() {
  return (
    <LegalPage title="Privacy Policy">
      <h2>Checks</h2>
      <p>When you check a URL, our server fetches that public page and its resources to measure speed and audit on-page SEO. Anonymous visitors get 2 free checks; to enforce that limit we store a one-way hash of your IP address and browser type, never the raw address.</p>
      <h2>Account and saved reports</h2>
      <p>Login uses a 6 digit code sent to your email, with no password needed. We store your email, a hashed login code for up to 10 minutes, a hashed session token, your plan and payment records, daily check counts for free accounts, and reports you run while logged in. Saved reports are visible only to your account. Existing password accounts store only a strong one-way password hash. You can delete your account and its saved reports from the account panel.</p>
      <h2>Payments</h2>
      <p>Payments are processed by Razorpay. We receive payment status, amount, payment ID and the email you enter at checkout so we can unlock Pro, save it to your account when you are logged in, and restore or claim access later. We never receive or store card, UPI or bank details. Your paid access cookie contains your plan, expiry, payment ID and a hashed version of your email.</p>
      <h2>Cookies, analytics and bots</h2>
      <p>We use secure cookies to remember your login session, free-check count and paid access. Google reCAPTCHA may be used to block bots. We use Google Analytics 4 to understand visits and product use in aggregate. Analytics events can include running a check, requesting a login code, logging in, starting checkout, completing a purchase and downloading a PDF, with only non-personal details such as plan and purchase value in INR. We never send your email, checked URL, payment ID or report content to Google Analytics. IP anonymization is enabled and Google Signals and ad personalization signals are disabled in our setup. Google may set analytics cookies when this feature is enabled.</p>
      <h2>Your choices</h2>
      <p>You can log out, delete saved reports, or delete your account from the account panel. You can clear cookies in your browser at any time and restore Pro later with your email and payment ID. For privacy questions, email <a href="mailto:support@shiviteq.co.in">support@shiviteq.co.in</a>.</p>
    </LegalPage>
  );
}
