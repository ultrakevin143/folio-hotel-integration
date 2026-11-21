import nodemailer from "nodemailer";
import type { VerificationMailer } from "../../application/account-service.js";
export function brevoMailer(): VerificationMailer {
  return { async send(email, token) {
    const { BREVO_SMTP_LOGIN: user, BREVO_SMTP_KEY: pass, BREVO_SENDER_EMAIL: from, BREVO_API_KEY: apiKey } = process.env;
    if (!from || (!apiKey && (!user || !pass))) throw new Error("Brevo email is not configured.");
    const origin = process.env.WEB_ORIGIN ?? "http://127.0.0.1:3100";
    const url = new URL(origin);
    if (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname)) throw new Error("Verification links require HTTPS outside localhost.");
    const link = `${url.origin}/verify-email#${encodeURIComponent(token)}`;
    const text = `Verify your Folio account by opening this link:\n\n${link}\n\nThis link expires in 24 hours and can be used once. If you did not expect this email, contact your administrator.`;
    if (apiKey) {
      const response = await fetch("https://api.brevo.com/v3/smtp/email", { method: "POST", headers: { "api-key": apiKey, "Content-Type": "application/json", "Accept": "application/json" }, body: JSON.stringify({ sender: { email: from, name: "Folio" }, to: [{ email }], subject: "Verify your Folio account", textContent: text }), signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error(`Brevo API rejected the message (${response.status}).`);
      return;
    }
    const transport = nodemailer.createTransport({ host: "smtp-relay.brevo.com", port: 587, secure: false, requireTLS: true, connectionTimeout: 15000, greetingTimeout: 15000, auth: { user, pass } });
    await transport.sendMail({ from, to: email, subject: "Verify your Folio account", text });
  } };
}
