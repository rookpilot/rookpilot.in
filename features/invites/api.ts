import type { SupabaseClient } from "@supabase/supabase-js";

import type { BuildingRole } from "@/lib/domain/chore";
import type { Database } from "@/lib/supabase/database.types";

import type { Invite } from "./invites";

type Client = SupabaseClient<Database>;

/*
 * The invite functions in the database. Each one waits for its answer: creating an invite can be
 * refused (already in the building, already invited), so it can't be shown before it's saved.
 * These are the only way the app makes or changes invites.
 */

/** The new or renewed invite's link details. */
export interface IssuedInvite {
  id: string;
  email: string;
  role: BuildingRole;
  token: string;
  expiresAt: string;
}

function issued(rows: { id: string; email: string; role: BuildingRole; token: string; expires_at: string }[] | null): IssuedInvite {
  const row = rows?.[0];
  if (!row) throw new Error("The invite wasn't returned.");
  return { id: row.id, email: row.email, role: row.role, token: row.token, expiresAt: row.expires_at };
}

export async function createInvite(supabase: Client, buildingId: string, email: string, role: BuildingRole): Promise<IssuedInvite> {
  const { data, error } = await supabase.rpc("create_invite", { p_building_id: buildingId, p_email: email, p_role: role });
  if (error) throw error;
  return issued(data);
}

/** A new link and 7 more days. The old link stops working. */
export async function renewInvite(supabase: Client, inviteId: string): Promise<IssuedInvite> {
  const { data, error } = await supabase.rpc("renew_invite", { p_invite_id: inviteId });
  if (error) throw error;
  return issued(data);
}

export async function cancelInvite(supabase: Client, inviteId: string): Promise<void> {
  const { error } = await supabase.rpc("cancel_invite", { p_invite_id: inviteId });
  if (error) throw error;
}

/** Emailing an invite failed. `hint` is a key of the invite errors, like "email_too_soon". */
export class InviteEmailError extends Error {
  constructor(
    message: string,
    readonly hint: string,
  ) {
    super(message);
  }
}

/** The send-invite function's refusals the app tells apart. Anything else: it didn't go out. */
const EMAIL_REFUSALS = [
  "email_too_soon",
  "email_limit_reached",
  "email_not_set_up",
  "email_domain_not_verified",
  "email_unclear",
  "gmail_reconnect",
  "gmail_limit",
  "invite_expired",
  "invite_not_found",
  "not_owner",
];

/**
 * Emails an invite its link, through the send-invite edge function. Resolves only once the email
 * service accepted it, with when. Throws an InviteEmailError otherwise, also when the function is
 * missing or down, so inviting still works with Copy link.
 */
export async function sendInviteEmail(supabase: Client, inviteId: string): Promise<{ emailedAt: string | null }> {
  const { data, error } = await supabase.functions.invoke<{ sent?: boolean; emailedAt?: string | null }>("send-invite", { body: { inviteId } });
  if (!error && data?.sent === true) return { emailedAt: data.emailedAt ?? null };
  // A refusal from the function carries {code, error}. A missing or broken function doesn't.
  const context = (error as { context?: unknown } | null)?.context;
  const body = context instanceof Response ? await context.json().catch(() => null) : null;
  const known = typeof body?.code === "string" && EMAIL_REFUSALS.includes(body.code) ? body.code : "email_failed";
  // An owner is told to make a new link; the join page's "expired" message is for the invitee.
  const code = known === "invite_expired" ? "email_link_expired" : known;
  throw new InviteEmailError(typeof body?.error === "string" ? body.error : "The email didn't go out.", code);
}

/** The invites of the buildings the person owns. The access rules return only those. */
export async function loadInvites(supabase: Client, owned: string[]): Promise<Invite[]> {
  if (owned.length === 0) return [];
  const { data, error } = await supabase
    .from("building_invites")
    .select("id, building_id, email, role, token, invited_by, created_at, expires_at, emailed_at")
    .in("building_id", owned)
    .order("created_at", { ascending: false })
    .order("id");
  if (error) throw error;
  return (data ?? []).map((row) => ({
    id: row.id,
    buildingId: row.building_id,
    email: row.email,
    role: row.role,
    token: row.token,
    invitedBy: row.invited_by,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    emailedAt: row.emailed_at,
  }));
}

/** What the join page shows. Null for a token that doesn't exist (any more). */
export interface InviteDetails {
  buildingName: string;
  /** Null when the person who invited hasn't set a name. */
  inviterName: string | null;
  email: string;
  role: BuildingRole;
  expired: boolean;
  /** The signed-in person's own role in the building, if they're already in it. */
  joinedAs: BuildingRole | null;
}

export async function loadInviteDetails(supabase: Client, token: string): Promise<InviteDetails | null> {
  const { data, error } = await supabase.rpc("invite_details", { p_token: token });
  if (error) throw error;
  const row = data?.[0];
  if (!row) return null;
  return {
    buildingName: row.building_name,
    inviterName: row.inviter_name ?? null,
    email: row.email,
    role: row.role,
    expired: row.expired,
    joinedAs: row.joined_as ?? null,
  };
}

/** Joins the building. Returns where and as what. */
export async function acceptInvite(supabase: Client, token: string): Promise<{ buildingId: string; role: BuildingRole }> {
  const { data, error } = await supabase.rpc("accept_invite", { p_token: token });
  if (error) throw error;
  const row = data?.[0];
  if (!row) throw new Error("Joining didn't return the building.");
  return { buildingId: row.building_id, role: row.role };
}

/** The newest open invite's token for the signed-in person's confirmed email, or null. */
export async function openInviteForMe(supabase: Client): Promise<string | null> {
  const { data, error } = await supabase.rpc("open_invite_for_me");
  if (error) throw error;
  return data ?? null;
}
