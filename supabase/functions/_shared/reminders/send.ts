// supabase/functions/_shared/reminders/send.ts
// sendMessage: sends one reminder on every channel the person turned on.
// Each channel = how to format + how to send. Adding Slack later = one entry.

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { GmailError, sendEmail } from "../email/send.ts";
import type { GmailSenders } from "../google/senders.ts";
import { reminderToken } from "./sender.ts";
import { emailTemplate } from "./templates.ts";
import type { Channel, DueReminder, Milestone } from "./types.ts";

type Send = (milestone: Milestone, r: DueReminder, idempotencyKey: string, gmailToken: () => Promise<string | null>) => Promise<string>;

/** The address the emails' links open, without a trailing slash. */
const APP_URL = (Deno.env.get("APP_URL") ?? "http://localhost:3000").replace(/\/+$/, "");

const CHANNELS: Record<Channel, Send> = {
  email: (milestone, r, key, gmailToken) => sendEmail(r.email, emailTemplate(milestone, r, APP_URL), key, gmailToken),
  // slack:    (milestone, r, key) => sendSlack(r.slack_webhook, slackTemplate(milestone, r)),
  // sms:      (milestone, r, key) => sendSms(r.phone, headline(milestone, r)),
};

export type SendResult = { channel: Channel; ok: boolean; skipped?: boolean; error?: string };

export async function sendMessage(db: SupabaseClient, senders: GmailSenders, milestone: Milestone, r: DueReminder): Promise<SendResult[]> {
  const results: SendResult[] = [];

  for (const channel of r.channels) {
    const send = CHANNELS[channel];
    if (!send) continue;
    // Exactly one of schedule_id, work_id and chore_turn_id is set: what the reminder is about.
    const row = {
      user_id: r.user_id,
      schedule_id: r.schedule_id,
      work_id: r.work_id,
      chore_turn_id: r.chore_turn_id,
      milestone,
      due_on: r.due_on,
      channel,
    };

    // 1. Claim it first. The log's unique key means a rerun (or a slow
    //    overlapping run) can't send the same reminder twice.
    const { data: claim, error: claimError } = await db.from("notification_log").insert(row).select("id").single();
    if (claimError || !claim) {
      const duplicate = claimError?.code === "23505";
      results.push({ channel, ok: duplicate, skipped: duplicate, error: duplicate ? undefined : claimError?.message });
      continue;
    }

    // 2. Send. One channel failing doesn't stop the others.
    try {
      const key = [r.user_id, r.schedule_id ?? r.work_id ?? r.chore_turn_id, milestone, r.due_on, channel].join(":");
      const providerId = await send(milestone, r, key, () => reminderToken(db, senders, r));
      await db.from("notification_log").update({ provider_id: providerId }).eq("id", claim.id);
      results.push({ channel, ok: true });
    } catch (error) {
      // 3. Free the claim, so the next run tries again. Not when Gmail gave no clear answer: it may
      //    have gone out, and a missed reminder is better than the same one twice.
      const mayHaveSent = error instanceof GmailError && error.reason === "unknown";
      if (!mayHaveSent) await db.from("notification_log").delete().eq("id", claim.id);
      results.push({ channel, ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return results;
}
