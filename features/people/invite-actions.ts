import { cancelInvite, createInvite, renewInvite, type IssuedInvite } from "@/features/invites/api";
import { reloadAppData } from "@/lib/data/store";
import type { BuildingRole } from "@/lib/domain/chore";
import { createClient } from "@/lib/supabase/client";

/*
 * Invite changes from the People tab. Unlike other changes these wait for the database: it can
 * refuse (they're already in, or already invited) and it makes the link. Each one then reloads
 * the owner's data so the list matches what's saved. A refusal is thrown for the dialog to show.
 */
export const inviteActions = {
  async create(buildingId: string, email: string, role: BuildingRole): Promise<IssuedInvite> {
    const invite = await createInvite(createClient(), buildingId, email, role);
    void reloadAppData();
    return invite;
  },
  async renew(inviteId: string): Promise<IssuedInvite> {
    const invite = await renewInvite(createClient(), inviteId);
    void reloadAppData();
    return invite;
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
