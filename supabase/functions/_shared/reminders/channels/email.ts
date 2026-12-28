// supabase/functions/_shared/reminders/channels/email.ts
// Sends one email through Resend. Returns Resend's email id.

import type { EmailMessage } from "../templates.ts";

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const FROM = Deno.env.get("REMINDERS_FROM") ?? "Rookpilot <onboarding@resend.dev>";

export async function sendEmail(to: string, message: EmailMessage, idempotencyKey: string): Promise<string> {
  if (!RESEND_API_KEY) throw new Error("RESEND_API_KEY isn't set");
  const response = await fetch("https://api.resend.com/emails", {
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
  if (!response.ok) throw new Error(`Resend ${response.status}: ${body.message ?? "send failed"}`);
  return body.id;
}
