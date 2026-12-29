"use client";

import { Building2, LinkIcon, MailWarning, RotateCw } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";

import { PageLoading } from "@/components/page-loading";
import { Button } from "@/components/ui/button";
import { LOGIN_PATH, ONBOARDING_PATH, SIGNUP_PATH, invitePath, withNext } from "@/lib/supabase/routes";

import type { InviteDetails } from "../api";
import { useJoinInvite, type JoinState } from "../hooks/use-join-invite";
import { ROLE_DESCRIPTIONS_FOR_INVITEE, ROLE_LABELS } from "../invites";
import { afterJoinPath, inviteHeadline } from "../join";

/** /invite/<token>: who invited them where, and the way in for whoever is looking. */
export function JoinInvite() {
  const { token } = useParams<{ token: string }>();
  const { view, join, accept, retry, signOut } = useJoinInvite(token);

  switch (view.kind) {
    case "loading":
      return <PageLoading label="Loading your invite" />;
    case "failed":
      return (
        <Screen icon={<RotateCw />} title="Couldn't load this invite" role="alert">
          <p>Check your connection and try again.</p>
          <Actions>
            <Button size="lg" className="h-11" onClick={retry}>
              Try again
            </Button>
          </Actions>
        </Screen>
      );
    case "gone":
      return (
        <Screen icon={<LinkIcon />} title="This invite link doesn't work">
          <p>It may have been used already, cancelled, or replaced by a newer link. Ask the person who invited you for a new one.</p>
          <IntoTheApp />
        </Screen>
      );
    case "expired":
      return (
        <Screen icon={<LinkIcon />} title="This invite has expired">
          <p>
            Invite links work for 7 days. Ask {view.details.inviterName ?? "the person who invited you"} for a new link to{" "}
            {view.details.buildingName}.
          </p>
          <IntoTheApp />
        </Screen>
      );
    case "already-joined":
      return (
        <Screen icon={<Building2 />} title={`You're already in ${view.details.buildingName}`}>
          <p>You&apos;re {view.role === "owner" ? "an owner" : "a member"} there, so there&apos;s nothing more to do.</p>
          <Actions>
            <Button asChild size="lg" className="h-11">
              <Link href={afterJoinPath(view.role)}>{view.role === "owner" ? `Open ${view.details.buildingName}` : "Go to My chores"}</Link>
            </Button>
          </Actions>
        </Screen>
      );
    case "signed-out":
      return (
        <Invited details={view.details}>
          <p>
            This invite is for <Strong>{view.details.email}</Strong>. Create an account or log in with that email to join.
          </p>
          <Actions>
            <Button asChild size="lg" className="h-11">
              <Link href={withNext(SIGNUP_PATH, invitePath(token))}>Create account</Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="h-11">
              <Link href={withNext(LOGIN_PATH, invitePath(token))}>Log in</Link>
            </Button>
          </Actions>
        </Invited>
      );
    case "wrong-email":
      return (
        <Screen icon={<MailWarning />} title="This invite is for another email">
          <p>
            {view.details.inviterName ?? "Someone"} invited <Strong>{view.details.email}</Strong> to {view.details.buildingName}, but you&apos;re
            logged in as <Strong>{view.signedInAs}</Strong>.
          </p>
          <p>Log out, then log in or create an account with {view.details.email}. You&apos;ll come back to this page.</p>
          <Actions>
            <Button size="lg" className="h-11" onClick={signOut}>
              Log out
            </Button>
            <Button asChild size="lg" variant="ghost" className="h-11">
              <Link href="/">Go to Rookpilot</Link>
            </Button>
          </Actions>
        </Screen>
      );
    case "can-join":
      return (
        <Invited details={view.details}>
          <p>
            You&apos;re logged in as <Strong>{view.signedInAs}</Strong>.
          </p>
          <JoinError join={join} />
          <Actions>
            <Button size="lg" className="h-11" disabled={join.status === "pending" || join.status === "joined"} onClick={() => void accept()}>
              {join.status === "pending" ? "Joining…" : join.status === "joined" ? "Joined" : `Join ${view.details.buildingName}`}
            </Button>
          </Actions>
          <p>
            Not what you expected?{" "}
            <Link href={ONBOARDING_PATH} className="font-medium text-foreground underline underline-offset-4 hover:text-primary">
              Set up your own building instead
            </Link>
            .
          </p>
        </Invited>
      );
  }
}

/** The invite itself: who, where, and what the role can do. */
function Invited({ details, children }: { details: InviteDetails; children: React.ReactNode }) {
  return (
    <Screen icon={<Building2 />} eyebrow={`Invite · ${ROLE_LABELS[details.role]}`} title={inviteHeadline(details)}>
      <p>{ROLE_DESCRIPTIONS_FOR_INVITEE[details.role]}</p>
      {children}
    </Screen>
  );
}

interface ScreenProps {
  icon: React.ReactNode;
  eyebrow?: string;
  title: string;
  role?: "alert";
  children: React.ReactNode;
}

function Screen({ icon, eyebrow, title, role, children }: ScreenProps) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-4 py-10">
      <div className="flex flex-col gap-4" role={role}>
        <span className="flex size-11 items-center justify-center rounded-full bg-primary-soft text-primary [&_svg]:size-5" aria-hidden="true">
          {icon}
        </span>
        <div className="flex flex-col gap-1.5">
          {eyebrow && <p className="eyebrow">{eyebrow}</p>}
          <h1 className="text-3xl font-bold tracking-[-0.02em] text-balance">{title}</h1>
        </div>
        <div className="flex flex-col gap-4 text-sm text-muted-foreground">{children}</div>
      </div>
    </main>
  );
}

function Actions({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-col gap-2 sm:flex-row">{children}</div>;
}

function Strong({ children }: { children: React.ReactNode }) {
  return <span className="font-medium break-all text-foreground">{children}</span>;
}

function IntoTheApp() {
  return (
    <Actions>
      <Button asChild size="lg" className="h-11">
        <Link href="/">Go to Rookpilot</Link>
      </Button>
    </Actions>
  );
}

function JoinError({ join }: { join: JoinState }) {
  if (join.status !== "error") return null;
  return (
    <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
      {join.message}
    </p>
  );
}
