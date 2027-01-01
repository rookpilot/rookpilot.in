// supabase/functions/_shared/google/senders.ts
// Whose Gmail an email goes out from. Make one per request or job run: it looks each person up once.

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { type ConnectionStore, gmailAccessToken, type GoogleKeys, type SavedConnection } from "./access.ts";

/** This person's Gmail access token, or null to send the usual way instead. */
export type GmailSenders = (userId: string) => Promise<string | null>;

function googleKeys(): GoogleKeys | null {
  const clientId = Deno.env.get("GOOGLE_CLIENT_ID");
  const clientSecret = Deno.env.get("GOOGLE_CLIENT_SECRET");
  const tokenKey = Deno.env.get("GOOGLE_TOKEN_KEY");
  return clientId && clientSecret && tokenKey ? { clientId, clientSecret, tokenKey } : null;
}

/** `admin` is the server's own client: the reminder job runs with nobody signed in. */
export function gmailSenders(admin: SupabaseClient): GmailSenders {
  const keys = googleKeys();
  if (!keys) {
    console.warn("GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET or GOOGLE_TOKEN_KEY isn't set, so nothing is sent from Gmail");
    return () => Promise.resolve(null);
  }
  const found = new Map<string, Promise<string | null>>();
  return (userId) => {
    let token = found.get(userId);
    if (!token) found.set(userId, (token = gmailAccessToken(store(admin), userId, keys)));
    return token;
  };
}

function store(admin: SupabaseClient): ConnectionStore {
  return {
    async load(userId) {
      const { data, error } = await admin.from("google_connections").select("refresh_token_enc, scopes, status").eq("user_id", userId).maybeSingle();
      if (error) throw new Error(`Loading a Google connection failed: ${error.message}`);
      return data as SavedConnection | null;
    },
    async expire(userId, connection) {
      const { error } = await admin
        .from("google_connections")
        .update({ status: "expired", updated_at: new Date().toISOString() })
        .eq("user_id", userId)
        // Not if they reconnected in the meantime.
        .eq("refresh_token_enc", connection.refresh_token_enc);
      if (error) console.error("Marking a Google connection expired failed", error.message);
    },
  };
}
