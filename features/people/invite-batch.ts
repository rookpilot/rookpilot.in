import type { IssuedInvite } from "@/features/invites/api";
import { inviteErrorKey, inviteErrorMessage, isValidEmail, normalizeEmail } from "@/features/invites/invites";

/*
 * Inviting several people at once from the People tab: reading the addresses typed or pasted,
 * then creating and emailing each invite. One address failing doesn't stop the others.
 */

/** How many addresses one batch can take. */
export const MAX_INVITES_AT_ONCE = 20;

export interface EmailList {
  /** Valid addresses, trimmed, lowercase and without repeats, in the order typed. */
  emails: string[];
  /** What was typed that isn't an email address, as typed, without repeats. */
  invalid: string[];
}

/** Splits what was typed or pasted on commas, semicolons, spaces and new lines. */
export function parseEmailList(text: string): EmailList {
  const emails: string[] = [];
  const invalid: string[] = [];
  // "Ana Lopez <ana@example.com>", as copied from an email app, counts as the address inside.
  for (const part of text.replace(/[^,;\n<>]*<([^<>\s]+)>/g, " $1 ").split(/[\s,;]+/)) {
    if (!part) continue;
    if (!isValidEmail(part)) {
      if (!invalid.includes(part)) invalid.push(part);
      continue;
    }
    const email = normalizeEmail(part);
    if (!emails.includes(email)) emails.push(email);
  }
  return { emails, invalid };
}

/** What's wrong with the list, or null when it can be sent. */
export function emailListError(list: EmailList): string | null {
  if (list.invalid.length === 1) return `“${list.invalid[0]}” isn't an email address. Fix it or take it out.`;
  if (list.invalid.length > 1) return `These aren't email addresses: ${list.invalid.map((v) => `“${v}”`).join(", ")}. Fix them or take them out.`;
  if (list.emails.length === 0) return "Enter an email address like name@example.com.";
  if (list.emails.length > MAX_INVITES_AT_ONCE) return `Up to ${MAX_INVITES_AT_ONCE} at once. This has ${list.emails.length}.`;
  return null;
}

/** "Send invite" or "Send 3 invites". */
export function sendLabel(count: number): string {
  return count > 1 ? `Send ${count} invites` : "Send invite";
}

/** How it went for one address. */
export type InviteOutcome =
  | { email: string; status: "sent" }
  | { email: string; status: "already_member" }
  | { email: string; status: "already_invited" }
  /**
   * The invite exists, but the email didn't go out. Its link can be copied instead. `reason` may
   * be "". `retry` is false when trying again can't help, like when Gmail isn't connected.
   */
  | { email: string; status: "not_sent"; invite: IssuedInvite; reason: string; retry: boolean }
  /** No invite was made. */
  | { email: string; status: "failed"; reason: string };

/** One address to do: a new one, or an invite made earlier whose email didn't go out. */
export type InviteTask = { email: string; invite?: IssuedInvite };

export interface InviteSteps {
  create: (email: string) => Promise<IssuedInvite>;
  send: (inviteId: string) => Promise<unknown>;
}

/** Creates (unless it exists) and emails one invite, and says how it went. Never throws. */
export async function inviteOne(task: InviteTask, steps: InviteSteps): Promise<InviteOutcome> {
  let invite = task.invite;
  if (!invite) {
    try {
      invite = await steps.create(task.email);
    } catch (error) {
      const key = inviteErrorKey(error);
      if (key === "already_member" || key === "already_invited") return { email: task.email, status: key };
      return { email: task.email, status: "failed", reason: inviteErrorMessage(error) };
    }
  }
  try {
    await steps.send(invite.id);
    return { email: task.email, status: "sent" };
  } catch (error) {
    return { email: task.email, status: "not_sent", invite, reason: notSentReason(error), retry: canRetry(error) };
  }
}

const NOT_SENT_REASONS: Record<string, string> = {
  email_limit_reached: "You've sent 50 invite emails in the last 24 hours.",
  email_too_soon: "An email just went to them, so wait a minute before trying again.",
  email_not_set_up: "Connect Gmail in Settings to email invites.",
  email_domain_not_verified: "Connect Gmail in Settings to email invites.",
  email_unclear: "Gmail didn't say whether it went out, so check your Sent folder.",
  gmail_reconnect: "Gmail needs connecting again in Settings.",
  gmail_limit: "Gmail won't send more emails from your address for now.",
};

/** Why an email didn't go out, when it's worth saying, or "". */
export function notSentReason(error: unknown): string {
  return NOT_SENT_REASONS[inviteErrorKey(error) ?? ""] ?? "";
}

/**
 * Failures where trying again right away can't help (Gmail isn't connected, or is at its limit), or
 * could email them twice (Gmail didn't say whether it went out).
 */
const NO_RETRY = ["email_not_set_up", "email_domain_not_verified", "email_unclear", "gmail_reconnect", "gmail_limit"];

export function canRetry(error: unknown): boolean {
  return !NO_RETRY.includes(inviteErrorKey(error) ?? "");
}

/** A few at a time: quick for 20, gentle on the database. Results stay in the order given. */
export async function inviteAll(tasks: InviteTask[], steps: InviteSteps, atOnce = 3): Promise<InviteOutcome[]> {
  const outcomes: InviteOutcome[] = new Array(tasks.length);
  let next = 0;
  async function worker() {
    while (next < tasks.length) {
      const index = next++;
      outcomes[index] = await inviteOne(tasks[index], steps);
    }
  }
  await Promise.all(Array.from({ length: Math.min(atOnce, tasks.length) }, worker));
  return outcomes;
}

/**
 * The ones worth trying again: the email didn't go out, or the invite couldn't be made. Not
 * emails where a retry can't help (see canRetry).
 */
export function retryTasks(outcomes: InviteOutcome[]): InviteTask[] {
  return outcomes.flatMap((o): InviteTask[] =>
    o.status === "not_sent" ? (o.retry ? [{ email: o.email, invite: o.invite }] : []) : o.status === "failed" ? [{ email: o.email }] : [],
  );
}

/** The dialog's title once it's done: short when everything went out. */
export function outcomeHeadline(outcomes: InviteOutcome[]): string {
  const sent = outcomes.filter((o) => o.status === "sent").length;
  if (sent === outcomes.length) return sent === 1 ? `Invite sent to ${outcomes[0].email}` : `Invites sent to ${sent} people`;
  if (sent === 0) return outcomes.length === 1 ? "Invite not sent" : "No invites sent";
  return `Invites sent to ${sent} of ${outcomes.length} people`;
}

/** The line under the dialog's title once it's done. For one person, why it didn't go out. */
export function outcomeDescription(outcomes: InviteOutcome[]): string {
  if (outcomes.every((o) => o.status === "sent")) return "Each person gets an email with their link. It works for 7 days.";
  if (outcomes.length === 1) return outcomeMessage(outcomes[0]);
  return "Here's how it went for each person. Copy a link to send it yourself.";
}

/** One person's line in the results. */
export function outcomeMessage(outcome: InviteOutcome): string {
  switch (outcome.status) {
    case "sent":
      return "Invite sent.";
    case "already_member":
      return "Already in this building.";
    case "already_invited":
      return "Already invited. Copy their link under Waiting to join.";
    case "not_sent":
      // It may have gone out, so don't say it didn't.
      if (outcome.reason === NOT_SENT_REASONS.email_unclear) return `Invite made. ${outcome.reason}`;
      return ["Invite made, but the email didn't go out.", outcome.reason, "Copy the link and send it yourself."].filter(Boolean).join(" ");
    case "failed":
      return outcome.reason;
  }
}
