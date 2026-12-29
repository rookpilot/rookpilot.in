"use client";

import { Check, CircleAlert, Copy } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { DialogClose, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { inviteLink } from "@/features/invites/invites";
import type { IssuedInvite } from "@/features/invites/api";
import type { BuildingRole } from "@/lib/domain/chore";
import type { Building } from "@/lib/domain/models";
import { cn } from "@/lib/utils";

import { copyText, inviteActions } from "../invite-actions";
import { outcomeHeadline, outcomeMessage, retryTasks, type InviteOutcome } from "../invite-batch";

interface InviteResultsProps {
  building: Building;
  outcomes: InviteOutcome[];
  role: BuildingRole;
  onChange: (outcomes: InviteOutcome[]) => void;
  /** Copying failed: show this invite's link, selected, to copy by hand. */
  onShowLink: (invite: IssuedInvite) => void;
}

/** How it went for each person. Short when every email went out. */
export function InviteResults({ building, outcomes, role, onChange, onShowLink }: InviteResultsProps) {
  const [pending, setPending] = useState(false);
  const retrying = useRef(false);
  const allSent = outcomes.every((o) => o.status === "sent");
  const retry = retryTasks(outcomes);

  async function tryAgain() {
    if (retrying.current) return;
    retrying.current = true;
    setPending(true);
    try {
      const again = await inviteActions.inviteMany(building.id, retry, role);
      const byEmail = new Map(again.map((o) => [o.email, o]));
      onChange(outcomes.map((o) => byEmail.get(o.email) ?? o));
    } finally {
      retrying.current = false;
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-4" aria-busy={pending}>
      <DialogHeader>
        <DialogTitle className="font-heading text-lg font-bold">{outcomeHeadline(outcomes)}</DialogTitle>
        <DialogDescription>
          {allSent
            ? "Each person gets an email with their link. It works for 7 days."
            : "Here's how it went for each person. Copy a link to send it yourself."}
        </DialogDescription>
      </DialogHeader>

      {!allSent && (
        <ul className="flex max-h-[50svh] flex-col divide-y overflow-y-auto rounded-lg border">
          {outcomes.map((outcome) => (
            <li key={outcome.email}>
              <OutcomeRow outcome={outcome} onShowLink={onShowLink} />
            </li>
          ))}
        </ul>
      )}

      <DialogFooter>
        {retry.length > 0 && (
          <Button type="button" variant="outline" disabled={pending} onClick={() => void tryAgain()}>
            {pending ? "Trying again…" : retry.length > 1 ? `Try again for ${retry.length}` : "Try again"}
          </Button>
        )}
        <DialogClose asChild>
          <Button type="button" autoFocus>
            Done
          </Button>
        </DialogClose>
      </DialogFooter>
    </div>
  );
}

function OutcomeRow({ outcome, onShowLink }: { outcome: InviteOutcome; onShowLink: (invite: IssuedInvite) => void }) {
  const ok = outcome.status === "sent";
  const Icon = ok ? Check : CircleAlert;

  async function copy(invite: IssuedInvite) {
    if (await copyText(inviteLink(window.location.origin, invite.token))) toast.success(`Invite link for ${invite.email} copied.`);
    else onShowLink(invite);
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
      <Icon aria-hidden className={cn("size-4 shrink-0", ok ? "text-muted-foreground" : "text-overdue")} />
      <span className="min-w-0 flex-[1_1_12rem]">
        <span className="block truncate text-sm font-medium">{outcome.email}</span>
        <span className="block text-xs text-muted-foreground">{outcomeMessage(outcome)}</span>
      </span>
      {outcome.status === "not_sent" && (
        <Button variant="outline" size="sm" onClick={() => void copy(outcome.invite)} aria-label={`Copy link for ${outcome.email}`}>
          <Copy data-icon="inline-start" />
          Copy link
        </Button>
      )}
    </div>
  );
}
