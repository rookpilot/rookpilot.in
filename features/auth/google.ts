import { createClient } from "@/lib/supabase/client";

import { authErrorMessage } from "./messages";

/** The address Google comes back to: /auth/callback, which then goes on to `next`. */
export function googleCallbackUrl(origin: string, next: string): string {
  const callback = new URL("/auth/callback", origin);
  callback.searchParams.set("next", next);
  return callback.toString();
}

/**
 * Sends the browser to Google to sign in, then back to `next`. Resolves with a message to show
 * if it couldn't start; on success the browser is already leaving, so it resolves with null.
 * Used by log-in, sign-up and the invite page.
 */
export async function startGoogleSignIn(next: string): Promise<string | null> {
  const { error } = await createClient().auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: googleCallbackUrl(window.location.origin, next) },
  });
  return error ? authErrorMessage(error.code) : null;
}
