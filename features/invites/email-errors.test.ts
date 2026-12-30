import { describe, expect, it } from "vitest";

import { EmailDomainNotVerifiedError, resendError } from "@/supabase/functions/_shared/email/errors";

/* How the edge functions read Resend's refusals. The module has no Deno in it, so it's tested here. */

const OWNER = "owner@example.com";
// Resend's words, from https://resend.com/docs/api-reference/errors.
const TESTING_ONLY = {
  statusCode: 403,
  name: "validation_error",
  message: `You can only send testing emails to your own email address (${OWNER}). To send emails to other recipients, please verify a domain at resend.com/domains, and change the \`from\` address to an email using this domain.`,
};
const DOMAIN_UNVERIFIED = { statusCode: 403, name: "validation_error", message: "The rookpilot.in domain is not verified. Please, add and verify your domain." };

describe("resendError", () => {
  it("tells apart Resend only sending to its owner, and an unverified domain", () => {
    expect(resendError(403, TESTING_ONLY)).toBeInstanceOf(EmailDomainNotVerifiedError);
    expect(resendError(403, DOMAIN_UNVERIFIED)).toBeInstanceOf(EmailDomainNotVerifiedError);
    // Without a name, the message is enough.
    expect(resendError(403, { message: TESTING_ONLY.message })).toBeInstanceOf(EmailDomainNotVerifiedError);
  });

  it("keeps Resend's words for the log only", () => {
    // The function logs this message and answers the browser with its own code and text.
    expect(resendError(403, TESTING_ONLY).message).toBe(`Resend 403: ${TESTING_ONLY.message}`);
  });

  it("falls back to a plain error for anything else", () => {
    for (const [status, body] of [
      [403, { name: "invalid_api_key", message: "API key is invalid" }],
      [403, { name: "restricted_api_key", message: "This API key is restricted to only send emails" }],
      [422, { name: "validation_error", message: "Invalid `to` field." }],
      [500, { name: "application_error", message: "Something went wrong." }],
      [429, { name: "rate_limit_exceeded", message: "Too many requests." }],
      [502, {}],
      [500, null],
      [403, { name: "validation_error", message: 42 }],
      // The right words with another name aren't this refusal.
      [403, { name: "something_new", message: TESTING_ONLY.message }],
    ] as const) {
      const error = resendError(status, body);
      expect(error).not.toBeInstanceOf(EmailDomainNotVerifiedError);
      expect(error).toBeInstanceOf(Error);
      expect(error.message).toMatch(new RegExp(`^Resend ${status}: `));
    }
    expect(resendError(502, {}).message).toBe("Resend 502: send failed");
  });
});
