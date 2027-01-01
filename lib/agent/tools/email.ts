import * as z from "zod";
import { isValidEmail } from "@/features/invites/invites";
import type { SendResult } from "@/lib/google/gmail";
import { defineTool } from "./define";

// Emailing a pro from the person's own Gmail, only when they've connected it in Settings. The
// confirm card always shows first, with the whole message, and what they approve is what's sent.

type Reason = Extract<SendResult, { sent: false }>["reason"];

/** Written for Claude to pass on. */
const NOT_SENT: Record<Reason, string> = {
  not_connected: "Nothing was sent. Gmail isn't connected anymore. Ask them to reconnect it in Settings.",
  reconnect: "Nothing was sent. Gmail needs connecting again. Ask them to reconnect it in Settings.",
  limit: "Nothing was sent. Gmail won't send more emails from their address for now. They can try again later.",
  invalid: "Nothing was sent. The address, subject or message can't be sent by email.",
  refused: "Nothing was sent. Gmail refused the email.",
  unknown: "Gmail didn't say whether the email went out. Ask them to check their Sent folder. Don't send it again unless they ask.",
};

export const sendEmail = defineTool({
  name: "send_email",
  kind: "write",
  change: "new",
  // It reaches someone outside the app, so the person always checks it first.
  alwaysAsk: true,
  requires: "gmail",
  description:
    "Email one person, usually a pro, from the person's own Gmail. Replies go to their inbox. They see the whole email and can edit it before it's sent. Get a pro's address from list_contacts, or use one the person gave you. Not for invites: use invite_people.",
  input: z.object({
    to: z.string().min(1).describe("One email address."),
    subject: z.string().min(1).describe("Short, on one line."),
    message: z.string().min(1).describe("The whole message in plain text, without markdown, as the person would write it. Separate paragraphs with a blank line."),
  }),
  run: async (input, ctx) => {
    const to = input.to.trim();
    if (!isValidEmail(to)) throw new Error(`"${to}" isn't an email address. Nothing was sent.`);
    const [result] = await ctx.sendEmail({ to: [to], subject: input.subject, text: input.message });
    if (!result.sent) throw new Error(NOT_SENT[result.reason]);
    return { sent_to: to };
  },
});
