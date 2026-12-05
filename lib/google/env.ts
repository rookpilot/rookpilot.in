/** Our Google OAuth client and the key that encrypts saved tokens. Server-only. Set in .env.local (see .env.example). */
export function googleEnv() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const tokenKey = process.env.GOOGLE_TOKEN_KEY;
  if (!clientId || !clientSecret || !tokenKey) {
    throw new Error(
      "Missing GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET or GOOGLE_TOKEN_KEY. Copy .env.example to .env.local and fill them in.",
    );
  }
  return { clientId, clientSecret, tokenKey };
}
