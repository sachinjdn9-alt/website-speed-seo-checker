import type { Metadata } from "next";
import { LegalPage } from "../legal";
export const metadata: Metadata = { title: "Contact - Shiviteq Speed & SEO Checker" };
export default function Contact() {
  return (
    <LegalPage title="Contact">
      <p>For payment, restore access, refund or product questions, email us:</p>
      <p><a href="mailto:support@shiviteq.co.in">support@shiviteq.co.in</a></p>
      <p>For payment help, include the email you used at checkout and your Razorpay payment ID (starts with pay_). Never send card details, UPI PIN, passwords or OTP codes by email.</p>
      <p>Website: <a href="https://shiviteq.co.in">shiviteq.co.in</a></p>
      <p>We usually reply within 2 business days.</p>
    </LegalPage>
  );
}
