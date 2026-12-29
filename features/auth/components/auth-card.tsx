"use client";

import { MailCheck } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useState } from "react";

import { FormField } from "@/components/form/form-field";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import type { InviteDetails } from "@/features/invites/api";
import { safeNextPath, withNext } from "@/lib/supabase/routes";

import { useAuthForm } from "../hooks/use-auth-form";
import { urlErrorMessage } from "../messages";
import type { AuthMode } from "../types";
import { MIN_PASSWORD_LENGTH } from "../validation";
import { GoogleIcon } from "./google-icon";
import { InviteFromUrl } from "./invite-from-url";

const COPY: Record<AuthMode, { title: string; subtitle: string; submit: string; pending: string; switchPrompt: string; switchLabel: string; switchHref: string; joinPrompt: string }> = {
  signup: {
    title: "Create your account",
    subtitle: "Set up your building in a few minutes.",
    submit: "Create account",
    pending: "Creating account…",
    switchPrompt: "Already have an account?",
    switchLabel: "Log in",
    switchHref: "/login",
    joinPrompt: "Create an account to join",
  },
  login: {
    title: "Welcome back",
    subtitle: "Log in to see what's due.",
    submit: "Log in",
    pending: "Logging in…",
    switchPrompt: "New to Rookpilot?",
    switchLabel: "Create an account",
    switchHref: "/signup",
    joinPrompt: "Log in to join",
  },
};

export function AuthCard({ mode }: { mode: AuthMode }) {
  const copy = COPY[mode];
  const { values, errors, formError, pending, sentTo, setField, prefillEmail, handleSubmit, continueWithGoogle, startOver } = useAuthForm(mode);
  /** The invite they came from, if any, read from ?next=. */
  const [invite, setInvite] = useState<InviteDetails | null>(null);
  const onInvite = useCallback(
    (found: InviteDetails | null) => {
      setInvite(found);
      if (found) prefillEmail(found.email);
    },
    [prefillEmail],
  );

  const page = sentTo ? (
    <CheckEmail email={sentTo} joining={invite?.buildingName ?? null} onStartOver={startOver} />
  ) : (
    <div className="flex w-full max-w-sm flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <h1 className="text-3xl font-bold tracking-[-0.02em]">{copy.title}</h1>
        <p className="text-sm text-muted-foreground">{invite ? `${copy.joinPrompt} ${invite.buildingName}.` : copy.subtitle}</p>
      </div>

      <Suspense>
        <UrlError />
      </Suspense>

      <Button type="button" variant="outline" size="lg" className="h-10" disabled={pending} onClick={continueWithGoogle}>
        <GoogleIcon className="size-4" />
        Continue with Google
      </Button>

      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <Separator className="flex-1" />
        or with email
        <Separator className="flex-1" />
      </div>

      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
        {mode === "signup" && (
          <FormField
            label="Name"
            autoComplete="name"
            value={values.name}
            error={errors.name}
            onChange={(e) => setField("name", e.target.value)}
          />
        )}
        <FormField
          label="Email"
          type="email"
          autoComplete="email"
          value={values.email}
          error={errors.email}
          onChange={(e) => setField("email", e.target.value)}
        />
        <FormField
          label="Password"
          type="password"
          autoComplete={mode === "signup" ? "new-password" : "current-password"}
          value={values.password}
          error={errors.password}
          hint={mode === "signup" ? `At least ${MIN_PASSWORD_LENGTH} characters.` : undefined}
          onChange={(e) => setField("password", e.target.value)}
        />
        {formError && <FormError>{formError}</FormError>}
        <Button type="submit" size="lg" className="mt-1 h-10" disabled={pending}>
          {pending ? copy.pending : copy.submit}
        </Button>
      </form>

      <p className="text-center text-sm text-muted-foreground">
        {copy.switchPrompt}{" "}
        <Suspense fallback={<SwitchLink href={copy.switchHref} label={copy.switchLabel} />}>
          <SwitchLinkWithNext href={copy.switchHref} label={copy.switchLabel} />
        </Suspense>
      </p>
    </div>
  );

  return (
    <>
      <Suspense>
        <InviteFromUrl onInvite={onInvite} />
      </Suspense>
      {page}
    </>
  );
}

function SwitchLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="font-semibold text-primary underline-offset-4 hover:underline">
      {label}
    </Link>
  );
}

/** The link to the other form, keeping ?next= so an invite isn't lost. Reads the URL, so it renders in Suspense. */
function SwitchLinkWithNext({ href, label }: { href: string; label: string }) {
  const next = safeNextPath(useSearchParams().get("next"), "");
  return <SwitchLink href={withNext(href, next)} label={label} />;
}

function FormError({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
      {children}
    </p>
  );
}

/** Shows why someone landed back here, e.g. an expired email link. Reads the URL, so it renders in Suspense. */
function UrlError() {
  const message = urlErrorMessage(useSearchParams().get("error"));
  return message ? <FormError>{message}</FormError> : null;
}

function CheckEmail({ email, joining, onStartOver }: { email: string; joining: string | null; onStartOver: () => void }) {
  return (
    <div className="flex w-full max-w-sm flex-col gap-6">
      <span className="flex size-11 items-center justify-center rounded-full bg-primary-soft text-primary">
        <MailCheck className="size-5" aria-hidden="true" />
      </span>
      <div className="flex flex-col gap-1.5">
        <h1 className="text-3xl font-bold tracking-[-0.02em]">Check your email</h1>
        <p className="text-sm text-muted-foreground">
          We sent a link to <span className="font-medium text-foreground">{email}</span>. Open it to confirm your account and{" "}
          {joining ? `join ${joining}` : "set up your first building"}.
        </p>
      </div>
      <p className="text-sm text-muted-foreground">
        Wrong address?{" "}
        <button type="button" onClick={onStartOver} className="font-semibold text-primary underline-offset-4 hover:underline">
          Start over
        </button>
      </p>
    </div>
  );
}
