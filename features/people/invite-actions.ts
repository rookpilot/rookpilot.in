import { cancelInvite, createInvite, renewInvite, sendInviteEmail, type IssuedInvite } from "@/features/invites/api";
import { reloadAppData } from "@/lib/data/store";
import type { BuildingRole } from "@/lib/domain/chore";
import { createClient } from "@/lib/supabase/client";

import { inviteAll, type InviteOutcome, type InviteTask } from "./invite-batch";

/*
 * Invite changes from the People tab. Unlike other changes these wait for the database: it can
 * refuse (they're already in, or already invited) and it makes the link. Emails go through the
 * send-invite edge function. Each one then reloads the owner's data so the list matches what's
 * saved. A refusal is thrown for the dialog to show.
 */
export const inviteActions = {
  /** Creates and emails an invite for each address, a few at a time. Never throws. */
  async inviteMany(buildingId: string, tasks: InviteTask[], role: BuildingRole): Promise<InviteOutcome[]> {
    const supabase = createClient();
    try {
      return await inviteAll(tasks, {
        create: (email) => createInvite(supabase, buildingId, email, role),
        send: (inviteId) => sendInviteEmail(supabase, inviteId),
      });
    } finally {
      void reloadAppData();
    }
  },
  /** Emails the invite's link again. Throws if it didn't go out. */
  async sendEmail(inviteId: string): Promise<void> {
    try {
      await sendInviteEmail(createClient(), inviteId);
    } finally {
      void reloadAppData();
    }
  },
  /** A new link, emailed. `emailError` is set when the link was made but the email didn't go out. */
  async renew(inviteId: string): Promise<{ invite: IssuedInvite; emailError: unknown }> {
    const supabase = createClient();
    const invite = await renewInvite(supabase, inviteId);
    let emailError: unknown = null;
    try {
      await sendInviteEmail(supabase, invite.id);
    } catch (error) {
      emailError = error;
    }
    void reloadAppData();
    return { invite, emailError };
  },
  /** Resolves once the list no longer shows it. */
  async cancel(inviteId: string): Promise<void> {
    try {
      await cancelInvite(createClient(), inviteId);
    } finally {
      // Also after a failure: it may have been used or cancelled somewhere else.
      await reloadAppData();
    }
  },
};

/** Copies text. False when the browser refused, so the caller can leave it selected instead. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
