import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";
import { safeNextPath } from "@/lib/supabase/routes";

import { encryptToken } from "./crypto";
import { emailFromIdToken, type TokenResponse } from "./oauth";
import { isGoogleService, mergeScopes, parseScopes, type GoogleService } from "./scopes";

// Shared by app/api/google/connect and /callback: the short-lived cookie that ties Google's
// answer to the request that started it, and saving what Google granted.

export const CONNECT_COOKIE = "rp_google_connect";
/** Where the person lands afterwards when the link doesn't say. */
export const DEFAULT_NEXT = "/app/settings";
const COOKIE_MAX_AGE = 10 * 60;

export type ConnectState = { state: string; service: GoogleService; next: string };

export function connectCookieOptions(secure: boolean) {
  return { httpOnly: true, secure, sameSite: "lax" as const, path: "/api/google", maxAge: COOKIE_MAX_AGE };
}

export function encodeConnectState(value: ConnectState): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

export function decodeConnectState(raw: string | undefined): ConnectState | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Partial<ConnectState>;
    if (typeof value.state !== "string" || !value.state || !isGoogleService(value.service)) return null;
    return { state: value.state, service: value.service, next: safeNextPath(value.next, DEFAULT_NEXT) };
  } catch {
    return null;
  }
}

/** Where to send the person back to, with ?google=connected|error (and &service=, so the page can name it) added. */
export function resultUrl(next: string, result: "connected" | "error", origin: string, service?: GoogleService): URL {
  const url = new URL(safeNextPath(next, DEFAULT_NEXT), origin);
  url.searchParams.set("google", result);
  if (service) url.searchParams.set("service", service);
  return url;
}

/**
 * Saves the connection: adds the new scopes to any already granted, keeps the old refresh token if
 * Google didn't send a new one, and marks it connected again.
 */
export async function saveConnection(supabase: SupabaseClient<Database>, userId: string, tokens: TokenResponse): Promise<void> {
  const { data: existing, error: readError } = await supabase
    .from("google_connections")
    .select("scopes, refresh_token_enc, google_email")
    .eq("user_id", userId)
    .maybeSingle();
  if (readError) throw readError;

  const refreshTokenEnc = tokens.refresh_token ? encryptToken(tokens.refresh_token) : existing?.refresh_token_enc;
  if (!refreshTokenEnc) throw new Error("Google didn't return a refresh token");

  const { error } = await supabase.from("google_connections").upsert({
    user_id: userId,
    google_email: emailFromIdToken(tokens.id_token) ?? existing?.google_email ?? null,
    scopes: mergeScopes(existing?.scopes ?? [], parseScopes(tokens.scope)),
    refresh_token_enc: refreshTokenEnc,
    status: "connected",
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
}
