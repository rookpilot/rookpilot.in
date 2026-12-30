"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { GoogleIcon } from "@/features/auth/components/google-icon";
import { startGoogleSignIn } from "@/features/auth/google";
import { urlErrorMessage } from "@/features/auth/messages";
import { LOGIN_PATH, SIGNUP_PATH, invitePath, withNext } from "@/lib/supabase/routes";

import { InviteActions } from "./invite-frame";
import { TextLink } from "./text-link";

/** The page's buttons: full width and 44px tall, so they're easy to tap. */
export const BIG_BUTTON = "h-11 w-full";

/**
 * The ways in for someone signed out: Google, which comes straight back to this invite, or
 * creating an account or logging in with the email filled in.
 */
export function InviteSignIn({ token }: { token: string }) {
  const next = invitePath(token);
  // Set by /auth/callback when Google sign-in was cancelled or failed.
  const urlError = urlErrorMessage(useSearchParams().get("error"));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function google() {
    if (pending) return;
    setPending(true);
    setError(null);
    const message = await startGoogleSignIn(next);
    // On success the browser is already leaving for Google.
    if (message) {
      setPending(false);
      setError(message);
    }
  }

  const shown = error ?? urlError;
  return (
    <InviteActions>
      {shown && (
        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {shown}
        </p>
      )}
      <Button type="button" variant="outline" size="lg" className={BIG_BUTTON} disabled={pending} onClick={() => void google()}>
        <GoogleIcon className="size-4" />
        Continue with Google
      </Button>
      <Button asChild size="lg" className={BIG_BUTTON}>
        <Link href={withNext(SIGNUP_PATH, next)}>Create account with email</Link>
      </Button>
      <p className="text-sm text-muted-foreground">
        Already have an account? <TextLink href={withNext(LOGIN_PATH, next)}>Log in</TextLink>
      </p>
    </InviteActions>
  );
}
