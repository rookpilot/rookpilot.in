import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";

import { decryptToken } from "./crypto";
import { GoogleOAuthError, refreshAccessToken } from "./oauth";
import { hasService, parseScopes, type GoogleService } from "./scopes";

type Client = SupabaseClient<Database>;

/** Access tokens by user, until shortly before they expire. Per server process; fine to lose. */
const cache = new Map<string, { token: string; scopes: string[]; expiresAt: number }>();
const EARLY_MS = 60_000;

/** For tests. */
export function clearGoogleTokenCache() {
  cache.clear();
}

/**
 * A Google access token that can use `service` for this person, or null if they haven't connected
 * it (or Google stopped accepting the refresh token, which marks the connection expired).
 */
export async function getGoogleAccessToken(supabase: Client, userId: string, service: GoogleService): Promise<string | null> {
  const cached = cache.get(userId);
  if (cached && cached.expiresAt > Date.now() && hasService(cached.scopes, service)) return cached.token;

  const { data: row, error } = await supabase
    .from("google_connections")
    .select("refresh_token_enc, scopes, status")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  if (!row || row.status !== "connected" || !hasService(row.scopes, service)) return null;

  try {
    const refreshed = await refreshAccessToken(decryptToken(row.refresh_token_enc));
    // Use only scopes both sides still have: the person may have removed one at Google, or turned a
    // service off in Settings (Google still holds that scope, but we stop using it).
    const scopes = refreshed.scope ? row.scopes.filter((scope) => parseScopes(refreshed.scope).includes(scope)) : row.scopes;
    cache.set(userId, { token: refreshed.access_token, scopes, expiresAt: Date.now() + refreshed.expires_in * 1000 - EARLY_MS });
    return hasService(scopes, service) ? refreshed.access_token : null;
  } catch (err) {
    if (err instanceof GoogleOAuthError && err.code === "invalid_grant") {
      cache.delete(userId);
      const { error: updateError } = await supabase
        .from("google_connections")
        .update({ status: "expired", updated_at: new Date().toISOString() })
        .eq("user_id", userId);
      if (updateError) throw updateError;
      return null;
    }
    throw err;
  }
}

/** Drops this person's cached access token, e.g. after they disconnect. */
export function forgetGoogleAccessToken(userId: string) {
  cache.delete(userId);
}
