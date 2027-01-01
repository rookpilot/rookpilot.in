import type { BuildingRole } from "@/lib/domain/chore";
import { invitePath } from "@/lib/supabase/routes";

/** An open or expired invite, as owners see it on the People tab. */
export interface Invite {
  id: string;
  buildingId: string;
  /** Trimmed and lowercase. */
  email: string;
  role: BuildingRole;
  token: string;
  invitedBy: string;
  createdAt: string;
  expiresAt: string;
  /** When the link was last emailed to them. Null: not emailed yet, or a new link since. */
  emailedAt: string | null;
}

/** The same check the database makes: something@something.something, no spaces. */
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LENGTH = 254;

/** An email as invites store it: trimmed and lowercase. */
export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function isValidEmail(value: string): boolean {
  const email = value.trim();
  return email.length <= MAX_EMAIL_LENGTH && EMAIL_PATTERN.test(email);
}

/** Whether two emails are the same address, ignoring case and spaces around them. */
export function sameEmail(a: string | null | undefined, b: string | null | undefined): boolean {
  return Boolean(a && b) && normalizeEmail(a!) === normalizeEmail(b!);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days an invite still works, counting a part day as one. 0 once it has expired. */
export function daysLeft(expiresAt: string, now: Date): number {
  const left = new Date(expiresAt).getTime() - now.getTime();
  return left > 0 ? Math.ceil(left / DAY_MS) : 0;
}

/** "Link works for 5 more days", "Link works for 1 more day" or "Link expired". */
export function describeLinkLife(expiresAt: string, now: Date): string {
  const days = daysLeft(expiresAt, now);
  if (days === 0) return "Link expired";
  return `Link works for ${days} more ${days === 1 ? "day" : "days"}`;
}

/** "Emailed today", "Emailed Dec 29", "Emailed Dec 29, 2025" or "Not emailed yet", in the browser's time zone. */
export function describeEmailed(emailedAt: string | null, now: Date): string {
  if (!emailedAt) return "Not emailed yet";
  const sent = new Date(emailedAt);
  if (sent.toDateString() === now.toDateString()) return "Emailed today";
  const sameYear = sent.getFullYear() === now.getFullYear();
  return `Emailed ${sent.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) })}`;
}

export const ROLE_LABELS: Record<BuildingRole, string> = { member: "Member", owner: "Owner" };

/** What each role can do, on the invite dialog and the join page. */
export const ROLE_DESCRIPTIONS: Record<BuildingRole, string> = {
  member: "Sees only the chores assigned to them.",
  owner: "Sees and changes everything, like you.",
};

/** The same, said to the person joining. */
export const ROLE_DESCRIPTIONS_FOR_INVITEE: Record<BuildingRole, string> = {
  member: "As a member, you'll see the chores assigned to you, mark them done and hand them to someone else.",
  owner: "As an owner, you'll see and change everything: repairs, projects, costs, chores and who's in the building.",
};


/** The full link to send, built from the browser's own address so it works on any host. */
export function inviteLink(origin: string, token: string): string {
  return new URL(invitePath(token), origin).toString();
}

/** The building's invites, newest first. */
export function selectInvites(invites: Invite[], buildingId: string): Invite[] {
  return invites.filter((i) => i.buildingId === buildingId).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
}

/** What to say when the database turns down an invite change, keyed by the hint it sends. */
const INVITE_ERRORS: Record<string, string> = {
  invalid_email: "Enter an email address like name@example.com.",
  already_member: "They're already in this building.",
  already_invited: "They already have an invite. Copy its link from the list.",
  too_many_invites: "This building has 50 open invites. Cancel some before inviting more.",
  not_owner: "Only owners of the building can invite people.",
  invite_not_found: "That invite wasn't found. It may have been used or cancelled.",
  invite_expired: "That invite has expired. Ask for a new link.",
  email_unconfirmed: "Confirm your email first, then open this link again.",
  wrong_email: "This invite is for another email address.",
  not_signed_in: "Log in to join.",
  // Emailing an invite (the send-invite function).
  email_too_soon: "An email just went to them. Wait a minute before sending another.",
  email_limit_reached: "You've sent 50 invite emails in the last 24 hours. Copy the link and send it yourself, or try again tomorrow.",
  email_link_expired: "That invite's link has expired. Make a new link.",
  email_not_set_up: "Connect Gmail in Settings to email invites from your address, or copy the link and send it yourself.",
  // No Gmail connected, and Resend's testing mode: until a domain is verified it only delivers to the account owner.
  email_domain_not_verified: "Connect Gmail in Settings to email invites from your address, or copy the link and send it yourself.",
  // Sending from the owner's own Gmail.
  email_unclear: "Gmail didn't say whether the email went out. Check your Sent folder before sending it again.",
  gmail_reconnect: "Connect Gmail again in Settings, or copy the link and send it yourself.",
  gmail_limit: "Gmail won't send more emails from your address for now. Copy the link and send it yourself, or try again tomorrow.",
  email_failed: "The email didn't go out. Try again, or copy the link and send it yourself.",
};

/** The hint key from a database error, like "already_member", or null. */
export function inviteErrorKey(error: unknown): string | null {
  const hint = (error as { hint?: unknown } | null)?.hint;
  return typeof hint === "string" && hint in INVITE_ERRORS ? hint : null;
}

export function inviteErrorMessage(error: unknown, fallback = "Something went wrong. Check your connection and try again."): string {
  const key = inviteErrorKey(error);
  return key ? INVITE_ERRORS[key] : fallback;
}

/** The token in a join page's path, or null for any other path. */
export function tokenFromInvitePath(path: string): string | null {
  const match = /^\/invite\/([A-Za-z0-9_%-]+)$/.exec(path);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}
