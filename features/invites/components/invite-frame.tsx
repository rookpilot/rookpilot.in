import { Skeleton } from "@/components/ui/skeleton";
import { AuthSplit } from "@/features/auth/components/auth-split";
import type { BuildingRole } from "@/lib/domain/chore";

import { InvitePanel } from "./invite-panel";

/**
 * The join page's frame, the same split as log in: the logo and the page's text and actions on
 * the left, and on wide screens a quiet panel with examples for `panel`'s role, or plain.
 */
export function InviteFrame({ panel, children }: { panel: BuildingRole | null; children: React.ReactNode }) {
  return (
    <AuthSplit aside={panel && <InvitePanel role={panel} />} asideDecorative>
      <div className="flex w-full max-w-sm flex-col gap-6">{children}</div>
    </AuthSplit>
  );
}

/** Heading and the lines under it. */
export function InviteText({ title, children, role }: { title: string; children?: React.ReactNode; role?: "alert" }) {
  return (
    <div className="flex flex-col gap-1.5" role={role}>
      <h1 className="text-3xl font-bold tracking-[-0.02em] text-balance [overflow-wrap:anywhere]">{title}</h1>
      {children}
    </div>
  );
}

/** A line of text under the heading. */
export function Line({ children }: { children: React.ReactNode }) {
  return <p className="text-sm/6 text-pretty text-muted-foreground [overflow-wrap:anywhere]">{children}</p>;
}

/** An email or name inside a line, in the text color. */
export function Strong({ children }: { children: React.ReactNode }) {
  return <strong className="font-semibold text-foreground">{children}</strong>;
}

/** Who the invite is for and as what: the email, and "Joining as a member". */
export function InviteeRow({ email, children }: { email: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border px-3 py-2.5">
      <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold uppercase">
        {Array.from(email)[0]}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="text-sm font-semibold [overflow-wrap:anywhere]">{email}</span>
        <span className="text-sm text-muted-foreground">{children}</span>
      </span>
    </div>
  );
}

/** The buttons, one under the other, 44px tall. */
export function InviteActions({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-col gap-3">{children}</div>;
}

/** Placeholders the size of the heading, line and first button, so nothing jumps when the invite arrives. */
export function LoadingContent() {
  return (
    <div className="flex flex-col gap-6" role="status" aria-busy="true">
      <span className="sr-only">Loading your invite</span>
      <div className="flex flex-col gap-2.5">
        <Skeleton className="h-9 w-4/5" />
        <Skeleton className="h-5 w-full" />
      </div>
      <Skeleton className="h-11 w-full" />
    </div>
  );
}

/** The whole page while the URL is read: placeholders and a plain panel. */
export function InviteLoading() {
  return (
    <InviteFrame panel={null}>
      <LoadingContent />
    </InviteFrame>
  );
}
