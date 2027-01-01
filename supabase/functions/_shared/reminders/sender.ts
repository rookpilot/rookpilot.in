// supabase/functions/_shared/reminders/sender.ts
// Whose Gmail a reminder goes out from:
// - a building reminder: the person's own, to themselves.
// - a chore: an owner of the building, the earliest one with Gmail connected.

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { GmailSenders } from "../google/senders.ts";
import type { DueReminder } from "./types.ts";

export async function reminderToken(admin: SupabaseClient, senders: GmailSenders, r: DueReminder): Promise<string | null> {
  if (!r.chore_turn_id) return senders(r.user_id);

  const turn = await admin.from("chore_turns").select("building_id").eq("id", r.chore_turn_id).single();
  if (turn.error) throw new Error(`Finding the chore's building failed: ${turn.error.message}`);
  const owners = await admin
    .from("building_members")
    .select("user_id")
    .eq("building_id", turn.data.building_id)
    .eq("role", "owner")
    .order("created_at")
    .order("user_id");
  if (owners.error) throw new Error(`Finding the building's owners failed: ${owners.error.message}`);
  for (const owner of owners.data) {
    const token = await senders(owner.user_id);
    if (token) return token;
  }
  return null;
}
