import { googleEnv } from "./env";
import { IDENTITY_SCOPES, serviceScopes, type GoogleService } from "./scopes";

// Google's OAuth 2.0 web-server flow, with plain fetch.
// https://developers.google.com/identity/protocols/oauth2/web-server

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";

/** An error answer from Google's token endpoint. `code` is Google's, e.g. "invalid_grant". */
export class GoogleOAuthError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    description?: string,
  ) {
    super(`Google OAuth error: ${code}${description ? ` (${description})` : ""}`);
    this.name = "GoogleOAuthError";
  }
}

export type TokenResponse = {
  access_token: string;
  expires_in: number;
  scope: string;
  token_type: string;
  /** Only when Google issues a new one (first consent, or prompt=consent). */
  refresh_token?: string;
  /** Only with the openid scope, i.e. on the code exchange. */
  id_token?: string;
};

/** Where to send someone to grant one service. `prompt=consent` makes Google return a refresh token every time. */
export function buildAuthUrl({ service, state, redirectUri }: { service: GoogleService; state: string; redirectUri: string }): string {
  const params = new URLSearchParams({
    client_id: googleEnv().clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: [...IDENTITY_SCOPES, ...serviceScopes(service)].join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return `${AUTH_URL}?${params}`;
}

async function postToken(body: Record<string, string>): Promise<TokenResponse> {
  const { clientId, clientSecret } = googleEnv();
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...body }),
    cache: "no-store",
  });
  const json = (await response.json().catch(() => ({}))) as Partial<TokenResponse> & { error?: string; error_description?: string };
  if (!response.ok || !json.access_token) {
    throw new GoogleOAuthError(json.error ?? "unknown_error", response.status, json.error_description);
  }
  return json as TokenResponse;
}

export function exchangeCode(code: string, redirectUri: string): Promise<TokenResponse> {
  return postToken({ code, redirect_uri: redirectUri, grant_type: "authorization_code" });
}

/** A fresh access token. Throws GoogleOAuthError "invalid_grant" if the refresh token is revoked or expired. */
export function refreshAccessToken(refreshToken: string): Promise<TokenResponse> {
  return postToken({ refresh_token: refreshToken, grant_type: "refresh_token" });
}

/** Revokes the grant (a refresh token revokes its access tokens too). False if Google refused, e.g. already revoked. */
export async function revokeToken(token: string): Promise<boolean> {
  const response = await fetch(REVOKE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token }),
    cache: "no-store",
  });
  return response.ok;
}

/**
 * The email in the id_token. No signature check: it came straight from Google's token endpoint over
 * TLS, which Google's OpenID docs say is enough. Null if it's missing or unreadable.
 */
export function emailFromIdToken(idToken: string | undefined): string | null {
  const payload = idToken?.split(".")[1];
  if (!payload) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { email?: unknown };
    return typeof claims.email === "string" ? claims.email : null;
  } catch {
    return null;
  }
}
