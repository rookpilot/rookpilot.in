// supabase/functions/_shared/email/errors.ts
// Why an email didn't go out, for the functions that email. No Deno in here, so it's unit tested
// with the app's tests (features/invites/email-errors.test.ts).

/** The email isn't set up here: no Resend key. Nothing was sent. */
export class EmailNotSetUpError extends Error {}

/**
 * Resend won't send to this address until a domain is verified: the account still sends from
 * resend.dev, which only reaches the account owner's own address, or the `from` domain isn't
 * verified. Trying again can't help. The message is Resend's own and holds the owner's address:
 * log it, never send it to the browser.
 */
export class EmailDomainNotVerifiedError extends Error {}

/*
 * Resend answers both with 403 and name "validation_error" (https://resend.com/docs/api-reference/errors):
 *   "You can only send testing emails to your own email address (…). To send emails to other
 *    recipients, please verify a domain at resend.com/domains, …"
 *   "The example.com domain is not verified. Please, add and verify your domain."
 */
const DOMAIN_NOT_VERIFIED = [/only send testing emails to your own email/i, /domain is not verified/i, /verify a domain/i];

/** The error for a refused Resend send: one of the above, or a plain Error with the status. */
export function resendError(status: number, body: unknown): Error {
  const { name, message } = (body ?? {}) as { name?: unknown; message?: unknown };
  const text = typeof message === "string" ? message : "";
  const detail = `Resend ${status}: ${text || "send failed"}`;
  const nameFits = name === undefined || name === "validation_error";
  if (status === 403 && nameFits && DOMAIN_NOT_VERIFIED.some((pattern) => pattern.test(text))) return new EmailDomainNotVerifiedError(detail);
  return new Error(detail);
}
