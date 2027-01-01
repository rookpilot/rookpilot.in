// supabase/functions/_shared/email/gmail.ts
// Sends one email from a person's own Gmail, with their access token. Knows nothing about invites,
// reminders or pros: each feature writes its own message. No Deno and no Node in here, so the app
// and the edge functions can both use it.
// https://developers.google.com/workspace/gmail/api/guides/sending

import type { EmailMessage } from "./message.ts";

const SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";
const TIMEOUT_MS = 20_000;

/** An email from Gmail. Without `html` it goes out as plain text, like one typed by hand. */
export type GmailMessage = Omit<EmailMessage, "html"> & { html?: string };

/**
 * Why Gmail didn't send:
 * - `invalid`: the address, subject or message can't be sent. Nothing was sent.
 * - `reconnect`: Gmail doesn't accept our access. They need to connect it again. Nothing was sent.
 * - `limit`: too many emails for now. Nothing was sent.
 * - `refused`: Gmail said no for another reason. Nothing was sent.
 * - `unknown`: no clear answer, so it may have gone out. Never send it again without asking.
 */
export type GmailFailure = "invalid" | "reconnect" | "limit" | "refused" | "unknown";

export class GmailError extends Error {
  readonly reason: GmailFailure;
  constructor(reason: GmailFailure, message: string) {
    super(message);
    this.name = "GmailError";
    this.reason = reason;
  }
}

/** Sends it and returns Gmail's id for it. Tries once: Gmail can't drop a repeat, so a retry could send twice. */
export async function sendWithGmail(accessToken: string, to: string, message: GmailMessage): Promise<string> {
  const raw = base64(buildEmail(to, message)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  let response: Response;
  try {
    response = await fetch(SEND_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ raw }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw new GmailError("unknown", `Gmail didn't answer: ${error instanceof Error ? error.message : String(error)}`);
  }
  const body = (await response.json().catch(() => null)) as GmailAnswer | null;
  if (!response.ok) throw gmailError(response.status, body);
  return body?.id ?? "";
}

type GmailAnswer = { id?: string; error?: { message?: string; errors?: { reason?: string }[]; details?: { reason?: string }[] } };

const LIMIT_REASONS = ["dailyLimitExceeded", "rateLimitExceeded", "userRateLimitExceeded", "quotaExceeded"];
const ACCESS_REASONS = ["insufficientPermissions", "ACCESS_TOKEN_SCOPE_INSUFFICIENT"];

/** What a refusal means. https://developers.google.com/workspace/gmail/api/guides/handle-errors */
export function gmailError(status: number, body: GmailAnswer | null): GmailError {
  const error = body?.error;
  const reasons = [...(error?.errors ?? []), ...(error?.details ?? [])].map((e) => e.reason ?? "");
  const detail = `Gmail ${status}: ${error?.message ?? "send failed"}`;
  if (status >= 500) return new GmailError("unknown", detail);
  if (status === 429 || reasons.some((r) => LIMIT_REASONS.includes(r))) return new GmailError("limit", detail);
  if (status === 401 || reasons.some((r) => ACCESS_REASONS.includes(r))) return new GmailError("reconnect", detail);
  return new GmailError("refused", detail);
}

/**
 * The email as Gmail wants it (RFC 2822). There's no From line: Gmail fills in the person's own
 * address. Throws instead of cleaning up an address or subject that could add lines of its own.
 */
export function buildEmail(to: string, { subject, text, html }: GmailMessage): string {
  const address = to.trim();
  // One plain address: no names, lists, spaces or control characters.
  if (!/^[\x21-\x7e]+$/.test(address) || !/^[^@,;:<>()[\]"\\]+@[^@,;:<>()[\]"\\]+$/.test(address)) {
    throw new GmailError("invalid", "That isn't an email address Gmail can send to.");
  }
  if (/[\p{Cc}\u2028\u2029]/u.test(subject)) throw new GmailError("invalid", "The subject has to be one line.");
  if (!subject.trim()) throw new GmailError("invalid", "The email needs a subject.");
  if (!text.trim()) throw new GmailError("invalid", "The email needs a message.");

  const headers = [`To: ${address}`, `Subject: ${encodeHeader(subject.trim())}`, "MIME-Version: 1.0"];
  if (html === undefined) return [...headers, ...part("text/plain", text)].join("\r\n");

  const boundary = `rookpilot-${crypto.randomUUID()}`;
  return [
    ...headers,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    ...part("text/plain", text),
    `--${boundary}`,
    ...part("text/html", html),
    `--${boundary}--`,
    "",
  ].join("\r\n");
}

/** One version of the message. Base64, so any language, emoji or long line arrives as written. */
function part(type: string, content: string): string[] {
  const lines = base64(content.replace(/\r\n|\r|\n/g, "\r\n")).match(/.{1,76}/g) ?? [];
  return [`Content-Type: ${type}; charset="UTF-8"`, "Content-Transfer-Encoding: base64", "", ...lines];
}

/** A header's text. Anything beyond plain ASCII is encoded in short pieces, never splitting a character (RFC 2047). */
function encodeHeader(value: string): string {
  if (/^[\x20-\x7e]*$/.test(value) && value.length <= 200 && !value.includes("=?")) return value;
  const pieces: string[] = [];
  let piece = "";
  for (const char of value) {
    if (new TextEncoder().encode(piece + char).length > 45) {
      pieces.push(piece);
      piece = "";
    }
    piece += char;
  }
  return [...pieces, piece].map((p) => `=?UTF-8?B?${base64(p)}?=`).join("\r\n ");
}

/** Base64 of the text's UTF-8 bytes. */
function base64(value: string): string {
  let binary = "";
  for (const byte of new TextEncoder().encode(value)) binary += String.fromCharCode(byte);
  return btoa(binary);
}
