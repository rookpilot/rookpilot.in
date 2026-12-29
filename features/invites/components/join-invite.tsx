"use client";

import Link from "next/link";
import { useParams } from "next/navigation";

import { Button } from "@/components/ui/button";
import { ONBOARDING_PATH } from "@/lib/supabase/routes";

import type { InviteDetails } from "../api";
import { useJoinInvite, type JoinState } from "../hooks/use-join-invite";
import { ROLE_DESCRIPTIONS_FOR_INVITEE } from "../invites";
import { afterJoinPath, inviteHeadline, type JoinView } from "../join";
import { houseFor } from "../scene";
import { InviteActions, InviteFrame, InviteText, Line, LoadingContent, Strong } from "./invite-frame";
import { BIG_BUTTON, InviteSignIn } from "./invite-sign-in";
import { TextLink } from "./text-link";

/** /invite/<token>: who invited them where, and the way in for whoever is looking. */
export function JoinInvite() {
  const { token } = useParams<{ token: string }>();
  const { view, join, accept, retry, signOut } = useJoinInvite(token);
  // One frame for every state, so the house's lights fade instead of the scene being redrawn.
  return (
    <InviteFrame house={houseFor(view)}>
      <ViewContent view={view} token={token} join={join} accept={accept} retry={retry} signOut={signOut} />
    </InviteFrame>
  );
}

interface ViewContentProps {
  view: JoinView;
  token: string;
  join: JoinState;
  accept: () => Promise<void>;
  retry: () => void;
  signOut: () => void;
}

/** The text and actions for each state, under the scene. */
function ViewContent({ view, token, join, accept, retry, signOut }: ViewContentProps) {
  switch (view.kind) {
    case "loading":
      return <LoadingContent />;
    case "failed":
      return (
        <>
          <InviteText title="Couldn't load this invite" role="alert">
            <Line>Check your connection and try again.</Line>
          </InviteText>
          <InviteActions>
            <Button size="lg" className={BIG_BUTTON} onClick={retry}>
              Try again
            </Button>
          </InviteActions>
        </>
      );
    case "gone":
      return (
        <>
          <InviteText title="This invite link doesn't work">
            <Line>It may have been used already, cancelled, or replaced by a newer link. Ask the person who invited you for a new one.</Line>
          </InviteText>
          <IntoTheApp />
        </>
      );
    case "expired":
      return (
        <>
          <InviteText title="This invite has expired">
            <Line>
              Links work for 7 days. Ask {view.details.inviterName ?? "the person who invited you"} to send you a new one for{" "}
              {view.details.buildingName}.
            </Line>
          </InviteText>
          <IntoTheApp />
        </>
      );
    case "already-joined":
      return (
        <>
          <InviteText title={`You're already in ${view.details.buildingName}`}>
            <Line>You&apos;re {view.role === "owner" ? "an owner" : "a member"} there, so there&apos;s nothing more to do.</Line>
          </InviteText>
          <InviteActions>
            <Button asChild size="lg" className={BIG_BUTTON}>
              <Link href={afterJoinPath(view.role)}>{view.role === "owner" ? `Open ${view.details.buildingName}` : "Go to My chores"}</Link>
            </Button>
          </InviteActions>
        </>
      );
    case "signed-out":
      return (
        <>
          <Invited details={view.details}>
            <Line small>
              For <Strong>{view.details.email}</Strong>, joining as {view.details.role === "owner" ? "an owner" : "a member"}
            </Line>
          </Invited>
          <InviteSignIn token={token} />
        </>
      );
    case "wrong-email":
      return (
        <>
          <InviteText title="This invite is for another email">
            <Line>
              It was sent to <Strong>{view.details.email}</Strong>, but you&apos;re logged in as <Strong>{view.signedInAs}</Strong>. Log out and
              you&apos;ll come straight back here.
            </Line>
          </InviteText>
          <InviteActions>
            <Button size="lg" className={BIG_BUTTON} onClick={signOut}>
              Log out and continue
            </Button>
            <Button asChild size="lg" variant="outline" className={BIG_BUTTON}>
              <Link href="/">Go to my account</Link>
            </Button>
          </InviteActions>
        </>
      );
    case "can-join":
      return (
        <>
          <Invited details={view.details}>
            <Line small>
              You&apos;re logged in as <Strong>{view.signedInAs}</Strong>
            </Line>
          </Invited>
          <InviteActions>
            <JoinError join={join} />
            <Button
              size="lg"
              className={BIG_BUTTON}
              disabled={join.status === "pending" || join.status === "joined"}
              onClick={() => void accept()}
            >
              <span className="truncate">
                {join.status === "pending" ? "Joining…" : join.status === "joined" ? "Joined" : `Join ${view.details.buildingName}`}
              </span>
            </Button>
            <p className="text-[15px] text-muted-foreground">
              <TextLink href={ONBOARDING_PATH}>Set up your own building instead</TextLink>
            </p>
          </InviteActions>
        </>
      );
  }
}

/** The invite itself: who invited them where, and what the role can do. */
function Invited({ details, children }: { details: InviteDetails; children: React.ReactNode }) {
  return (
    <InviteText title={inviteHeadline(details)}>
      <Line>{ROLE_DESCRIPTIONS_FOR_INVITEE[details.role]}</Line>
      {children}
    </InviteText>
  );
}

function IntoTheApp() {
  return (
    <InviteActions>
      <Button asChild size="lg" className={BIG_BUTTON}>
        <Link href="/">Go to Rookpilot</Link>
      </Button>
    </InviteActions>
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
