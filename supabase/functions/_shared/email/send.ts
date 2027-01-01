// supabase/functions/_shared/email/send.ts
// Sends one email, for every function that emails (reminders, invites). Returns the email's id.
//
// From a person's own Gmail when the caller passes their token (google/senders.ts), else through
// Resend, unless LOCAL_MAIL_CATCHER_URL is set: then it goes to the local mail catcher
// (Mailpit, http://127.0.0.1:54324) so emails can be read without a Resend domain. That only
// works against local Supabase; anywhere else it refuses to send at all.
//
// RESEND_API_URL points Resend's calls somewhere else, for tests that stub Resend's answers. It
// too is only read against local Supabase.

import { EmailDomainNotVerifiedError, EmailNotSetUpError, resendError } from "./errors.ts";
import { GmailError, sendWithGmail } from "./gmail.ts";
import type { EmailMessage } from "./message.ts";

export type { EmailMessage };
export { EmailDomainNotVerifiedError, EmailNotSetUpError, GmailError };

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const FROM = Deno.env.get("REMINDERS_FROM") ?? "Rookpilot <onboarding@resend.dev>";
const MAIL_CATCHER_URL = Deno.env.get("LOCAL_MAIL_CATCHER_URL");

/**
 * `gmailToken` finds whose Gmail to send from, or null for none. Gmail has no idempotency key: on a
 * GmailError with reason "unknown" the email may have gone out, so callers mustn't send it again.
 */
export async function sendEmail(to: string, message: EmailMessage, idempotencyKey: string, gmailToken: () => Promise<string | null>): Promise<string> {
  // Checked first, so local tests never reach Google.
  if (MAIL_CATCHER_URL) return sendToMailCatcher(MAIL_CATCHER_URL, to, message);
  const token = await gmailToken();
  return token ? `gmail:${await sendWithGmail(token, to, message)}` : sendWithResend(to, message, idempotencyKey);
}

async function sendWithResend(to: string, message: EmailMessage, idempotencyKey: string): Promise<string> {
  if (!RESEND_API_KEY) throw new EmailNotSetUpError("RESEND_API_KEY isn't set");
  const base = (isLocalSupabase() && Deno.env.get("RESEND_API_URL")) || "https://api.resend.com";
  const response = await fetch(new URL("/emails", base), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
      "User-Agent": "rookpilot-reminders/1.0",
      // Resend drops a repeat of the same key for 24 hours: a second safety net.
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify({ from: FROM, to: [to], subject: message.subject, html: message.html, text: message.text }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw resendError(response.status, body);
  return body.id;
}

/** Local Supabase reaches its own services by these names; the hosted project never does. */
const LOCAL_HOSTS = ["kong", "localhost", "127.0.0.1", "host.docker.internal"];

function isLocalSupabase(): boolean {
  try {
    return LOCAL_HOSTS.includes(new URL(Deno.env.get("SUPABASE_URL") ?? "").hostname);
  } catch {
    return false;
  }
}

/** "Rookpilot <hi@example.com>" → { Name: "Rookpilot", Email: "hi@example.com" } */
function splitAddress(address: string): { Name: string; Email: string } {
  const match = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(address);
  return match ? { Name: match[1], Email: match[2] } : { Name: "", Email: address.trim() };
}

async function sendToMailCatcher(url: string, to: string, message: EmailMessage): Promise<string> {
  if (!isLocalSupabase()) throw new Error("LOCAL_MAIL_CATCHER_URL is set, but this isn't local Supabase. Remove it.");
  const response = await fetch(new URL("/api/v1/send", url), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ From: splitAddress(FROM), To: [{ Email: to }], Subject: message.subject, HTML: message.html, Text: message.text }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Mail catcher ${response.status}: ${body.Error ?? "send failed"}`);
  return `local:${body.ID}`;
}
