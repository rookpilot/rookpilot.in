"use client";

import { Check, Copy } from "lucide-react";
import { useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import type { IssuedInvite } from "@/features/invites/api";
import { daysLeft, inviteLink } from "@/features/invites/invites";
import type { BuildingRole } from "@/lib/domain/chore";
import type { Building } from "@/lib/domain/models";
import { cn } from "@/lib/utils";

import { copyText } from "../invite-actions";
import type { InviteOutcome } from "../invite-batch";
import { InviteForm } from "./invite-form";
import { InviteResults } from "./invite-results";

/** Which step is open: the form, how sending went, or the link of a new or existing invite. */
export type InviteDialogState =
  | { step: "create" }
  | { step: "results"; outcomes: InviteOutcome[]; role: BuildingRole }
  /**
   * `copyFailed`: copying from the list didn't work, so the link opens here, selected.
   * `emailFailed`: a new link was made but the email didn't go out; says why, or "".
   */
  | { step: "link"; invite: Pick<IssuedInvite, "email" | "token" | "expiresAt">; copyFailed?: boolean; emailFailed?: string };

interface InviteDialogProps {
  state: InviteDialogState | null;
  building: Building;
  onChange: (state: InviteDialogState | null) => void;
}

/** "Invite people": addresses and Member or Owner, then how sending went, or one invite's link. */
export function InviteDialog({ state, building, onChange }: InviteDialogProps) {
  return (
    <Dialog open={state !== null} onOpenChange={(open) => !open && onChange(null)}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-md">
        {state?.step === "create" && <InviteForm building={building} onDone={(outcomes, role) => onChange({ step: "results", outcomes, role })} />}
        {state?.step === "results" && (
          <InviteResults
            building={building}
            outcomes={state.outcomes}
            role={state.role}
            onChange={(outcomes) => onChange({ ...state, outcomes })}
            onShowLink={(invite) => onChange({ step: "link", invite, copyFailed: true })}
          />
        )}
        {state?.step === "link" && (
          <InviteLink key={state.invite.token} invite={state.invite} copyFailed={state.copyFailed ?? false} emailFailed={state.emailFailed} />
        )}
      </DialogContent>
    </Dialog>
  );
}

interface InviteLinkProps {
  invite: Pick<IssuedInvite, "email" | "token" | "expiresAt">;
  copyFailed: boolean;
  emailFailed?: string;
}

function InviteLink({ invite, copyFailed, emailFailed }: InviteLinkProps) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">(copyFailed ? "failed" : "idle");
  const link = inviteLink(window.location.origin, invite.token);
  const days = daysLeft(invite.expiresAt, new Date());

  async function copyLink() {
    const copied = await copyText(link);
    setCopy(copied ? "copied" : "failed");
    // Leave the link selected, so it can be copied by hand.
    if (!copied) selectLink();
  }

  function selectLink() {
    input.current?.focus();
    input.current?.select();
  }

  return (
    <div className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle className="font-heading text-lg font-bold">
          {emailFailed === undefined ? `Invite link for ${invite.email}` : `New link for ${invite.email}`}
        </DialogTitle>
        <DialogDescription>
          {emailFailed === undefined
            ? "Send them this link. "
            : `The email didn't go out. ${emailFailed ? `${emailFailed} ` : ""}Copy the link and send it yourself. `}
          It works for {days} more {days === 1 ? "day" : "days"}, and only for that email address.
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={inputId}>Invite link</Label>
        <input
          ref={input}
          id={inputId}
          readOnly
          value={link}
          // Opened because copying from the list failed: start with the link selected.
          autoFocus={copyFailed}
          onFocus={(e) => e.currentTarget.select()}
          className="h-10 w-full min-w-0 rounded-lg border border-input bg-muted/40 px-2.5 font-mono text-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        />
        <p aria-live="polite" className={cn("text-xs", copy === "failed" ? "text-destructive" : "text-muted-foreground")}>
          {copy === "copied" && "Link copied. Paste it into a message to them."}
          {copy === "failed" && "Couldn't copy. The link is selected: copy it with Ctrl+C, or ⌘C on a Mac."}
        </p>
      </div>

      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Close
          </Button>
        </DialogClose>
        <Button type="button" onClick={() => void copyLink()} autoFocus={!copyFailed}>
          {copy === "copied" ? <Check data-icon="inline-start" /> : <Copy data-icon="inline-start" />}
          {copy === "copied" ? "Copied" : "Copy link"}
        </Button>
      </DialogFooter>
    </div>
  );
}
