import { Logo } from "@/components/brand/logo";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import type { HouseState } from "../scene";
import { InviteScene } from "./scene/invite-scene";

/** The house while we don't know anything yet: dark, door shut, no sign. */
const DARK_HOUSE: HouseState = { lights: false, door: "shut", sign: null };

/**
 * The join page's frame: the street scene across the top with the logo over it, then the
 * page's text and actions, centred. The scene gets shorter on short screens, so the heading
 * and first button stay in view.
 */
export function InviteFrame({ house, children }: { house: HouseState; children: React.ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col bg-background">
      <div className="relative">
        <InviteScene
          {...house}
          className="h-[clamp(180px,calc(100svh_-_500px),310px)] sm:h-[clamp(200px,calc(100svh_-_330px),420px)]"
        />
        <div className="absolute top-5 left-5 sm:top-7 sm:left-9">
          <Logo className="h-7 sm:h-[30px]" />
        </div>
      </div>
      <main className="mx-auto flex w-full max-w-[640px] flex-col items-center gap-[22px] px-5 pt-7 pb-9 text-center sm:gap-5 sm:px-6 sm:pt-9 sm:pb-11">
        {children}
      </main>
    </div>
  );
}

/** Heading and the lines under it. */
export function InviteText({ title, children, role }: { title: string; children?: React.ReactNode; role?: "alert" }) {
  return (
    <div className="flex w-full flex-col items-center gap-3" role={role}>
      <h1 className="font-heading text-[32px] leading-[1.08] font-bold tracking-[-0.02em] text-balance [overflow-wrap:anywhere] sm:text-[40px]">
        {title}
      </h1>
      {children}
    </div>
  );
}

/** A line of text under the heading. `small` for the "For ana@…" line. */
export function Line({ children, small }: { children: React.ReactNode; small?: boolean }) {
  return (
    <p className={cn("text-pretty text-muted-foreground [overflow-wrap:anywhere]", small ? "text-[15px]" : "text-base leading-[1.55]")}>{children}</p>
  );
}

/** An email or name inside a line, in the text color. */
export function Strong({ children }: { children: React.ReactNode }) {
  return <strong className="font-semibold text-foreground">{children}</strong>;
}

/** The buttons, one under the other. */
export function InviteActions({ children }: { children: React.ReactNode }) {
  return <div className="flex w-full max-w-[380px] flex-col gap-3">{children}</div>;
}

/** Placeholders the size of the heading and first button, so nothing jumps when the invite arrives. */
export function LoadingContent() {
  return (
    <div className="flex w-full flex-col items-center gap-3" role="status" aria-busy="true">
      <span className="sr-only">Loading your invite</span>
      <Skeleton className="h-10 w-full max-w-md" />
      <Skeleton className="h-5 w-full max-w-sm" />
      <Skeleton className="mt-5 h-12 w-full max-w-[380px] rounded-xl" />
    </div>
  );
}

/** The whole page while the URL is read: the dark house and placeholders. */
export function InviteLoading() {
  return (
    <InviteFrame house={DARK_HOUSE}>
      <LoadingContent />
    </InviteFrame>
  );
}
