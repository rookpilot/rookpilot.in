import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";
import { GmailError, sendWithGmail, type GmailFailure, type GmailMessage } from "@/supabase/functions/_shared/email/gmail";

import { getGoogleAccessToken } from "./tokens";

// The app's one way to send email from a person's own Gmail. Server-only: it needs their saved
// Google connection. Each feature (invites, messages to pros…) writes its own message, and decides
// whether the person has to approve it first.

/** An email to one or more people. */
export type OutgoingEmail = GmailMessage & { to: string[] };

/** How it went for one address. `not_connected`: they haven't connected Gmail, or it expired. */
export type SendResult = { to: string; sent: true; id: string } | { to: string; sent: false; reason: GmailFailure | "not_connected" };

/** Failures that would stop every email after it too. */
const STOPS_THE_REST: GmailFailure[] = ["reconnect", "limit"];

/**
 * Sends from `userId`'s Gmail. Everyone gets their own email, so nobody sees the other addresses,
 * and a repeated address gets one. Says how each went instead of throwing when one fails. Nothing
 * is ever retried here: see GmailFailure for which ones are safe to send again.
 */
export async function sendGmail(supabase: SupabaseClient<Database>, userId: string, { to, ...message }: OutgoingEmail): Promise<SendResult[]> {
  const addresses = [...new Map(to.map((address) => [address.trim().toLowerCase(), address.trim()])).values()];
  if (addresses.length === 0) return [];

  const token = await getGoogleAccessToken(supabase, userId, "gmail");
  if (!token) return addresses.map((address) => ({ to: address, sent: false, reason: "not_connected" }));

  const results: SendResult[] = [];
  let stopped: GmailFailure | null = null;
  // One at a time, so a limit or lost access stops the rest before they're tried.
  for (const address of addresses) {
    if (stopped) {
      results.push({ to: address, sent: false, reason: stopped });
      continue;
    }
    try {
      results.push({ to: address, sent: true, id: await sendWithGmail(token, address, message) });
    } catch (error) {
      if (!(error instanceof GmailError)) throw error;
      // Gmail's own words are for the log only. No addresses or message text.
      console.error("Sending with Gmail failed", { reason: error.reason, error: error.message });
      if (STOPS_THE_REST.includes(error.reason)) stopped = error.reason;
      results.push({ to: address, sent: false, reason: error.reason });
    }
  }
  return results;
}
