// supabase/functions/_shared/google/access.ts
// Gets a Gmail access token for a person from their saved Google connection, when they may not be
// signed in (the reminder job). The app's own version is lib/google/tokens.ts. No Deno and no Node
// in here, so it's tested with the app's tests (lib/google/function-access.test.ts).

const GMAIL_SEND = "https://www.googleapis.com/auth/gmail.send";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const TIMEOUT_MS = 15_000;

/** Our Google client, and the key that unlocks saved connections. The same values the app uses. */
export type GoogleKeys = { clientId: string; clientSecret: string; tokenKey: string };

/** A row of public.google_connections. */
export type SavedConnection = { refresh_token_enc: string; scopes: string[]; status: string };

export type ConnectionStore = {
  load: (userId: string) => Promise<SavedConnection | null>;
  /** Marks it expired, so the app asks them to reconnect. Only if it's still this same connection. */
  expire: (userId: string, connection: SavedConnection) => Promise<void>;
};

/** A token that can send from this person's Gmail, or null if it isn't connected or has expired. */
export async function gmailAccessToken(store: ConnectionStore, userId: string, keys: GoogleKeys): Promise<string | null> {
  const connection = await store.load(userId);
  if (!connection || connection.status !== "connected" || !connection.scopes.includes(GMAIL_SEND)) return null;

  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: keys.clientId,
      client_secret: keys.clientSecret,
      refresh_token: await decryptToken(connection.refresh_token_enc, keys.tokenKey),
      grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = (await response.json().catch(() => ({}))) as { access_token?: string; scope?: string; error?: string };
  if (body.error === "invalid_grant") {
    await store.expire(userId, connection);
    return null;
  }
  if (!response.ok || !body.access_token) throw new Error(`Google didn't give a Gmail token: ${response.status} ${body.error ?? ""}`.trim());
  // They may have taken the permission away at Google.
  if (body.scope && !body.scope.split(" ").includes(GMAIL_SEND)) return null;
  return body.access_token;
}

/** Reads what lib/google/crypto.ts wrote: "v1.<iv>.<tag>.<ciphertext>", AES-256-GCM, each part base64url. */
export async function decryptToken(stored: string, tokenKey: string): Promise<string> {
  const [version, iv, tag, data] = stored.split(".");
  if (version !== "v1" || !iv || !tag || data === undefined) throw new Error("Not an encrypted Google token");
  const key = await crypto.subtle.importKey("raw", bytes(tokenKey), "AES-GCM", false, ["decrypt"]);
  // Web Crypto wants the tag at the end of the ciphertext.
  const sealed = new Uint8Array([...bytes(data), ...bytes(tag)]);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes(iv) }, key, sealed));
}

/** Bytes from base64 or base64url. */
function bytes(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}
