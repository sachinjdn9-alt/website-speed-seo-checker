import nodemailer from "nodemailer";

export interface Mailer {
  configured: boolean;
  sendOtp(email: string, code: string): Promise<void>;
}

function otpText(code: string): string {
  return [
    "Your Shiviteq Speed & SEO Checker login code is: " + code,
    "",
    "It expires in 10 minutes. If you did not ask for this code, ignore this email.",
    "",
    "Shiviteq · speed.shiviteq.co.in",
  ].join("\n");
}

// Email sending, server only. SMTP (SMTP_HOST, SMTP_PORT, SMTP_USER,
// SMTP_PASS, SMTP_FROM) or Resend (RESEND_API_KEY + EMAIL_FROM).
// Hostinger/Laravel-style MAIL_HOST, MAIL_PORT, MAIL_USERNAME,
// MAIL_PASSWORD, MAIL_FROM_ADDRESS are fallbacks so the existing
// Shiviteq mailbox settings can be reused; SMTP_* wins when both set.
export function mailConfigFromEnv(env: Record<string, string | undefined> = process.env) {
  const first = (...values: (string | undefined)[]) =>
    values.map((v) => (v || "").trim()).find(Boolean) || "";
  return {
    smtpHost: first(env.SMTP_HOST, env.MAIL_HOST),
    smtpPort: Number(first(env.SMTP_PORT, env.MAIL_PORT) || 587),
    smtpUser: first(env.SMTP_USER, env.MAIL_USERNAME),
    smtpPass: env.SMTP_PASS || env.MAIL_PASSWORD || "",
    from: first(env.SMTP_FROM, env.MAIL_FROM_ADDRESS, env.EMAIL_FROM),
    resendKey: (env.RESEND_API_KEY || "").trim(),
  };
}

export function createMailer(env: Record<string, string | undefined> = process.env): Mailer {
  const { smtpHost, smtpPort, smtpUser, smtpPass, from, resendKey } = mailConfigFromEnv(env);
  if (smtpHost && smtpUser && smtpPass && from && Number.isFinite(smtpPort) && smtpPort > 0) {
    const transport = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      auth: { user: smtpUser, pass: smtpPass },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });
    return {
      configured: true,
      async sendOtp(email, code) {
        await transport.sendMail({
          from, to: email,
          subject: code + " is your Shiviteq login code",
          text: otpText(code),
        });
      },
    };
  }
  if (resendKey && from) {
    return {
      configured: true,
      async sendOtp(email, code) {
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: "Bearer " + resendKey, "Content-Type": "application/json" },
          body: JSON.stringify({
            from, to: [email],
            subject: code + " is your Shiviteq login code",
            text: otpText(code),
          }),
          signal: AbortSignal.timeout(15000),
        });
        if (!res.ok) throw new Error("email send failed: " + res.status);
      },
    };
  }
  return {
    configured: false,
    async sendOtp() { throw new Error("email not configured"); },
  };
}
