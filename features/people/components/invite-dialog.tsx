"use client";

import { Check, Copy } from "lucide-react";
import { useId, useRef, useState } from "react";

import { FormField } from "@/components/form/form-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import type { IssuedInvite } from "@/features/invites/api";
import { daysLeft, inviteErrorKey, inviteErrorMessage, inviteLink, isValidEmail, ROLE_DESCRIPTIONS, ROLE_LABELS } from "@/features/invites/invites";
import type { BuildingRole } from "@/lib/domain/chore";
import type { Building } from "@/lib/domain/models";
import { cn } from "@/lib/utils";

import { copyText, inviteActions } from "../invite-actions";

/** Which step is open: the form, or the link of a new or existing invite. */
export type InviteDialogState =
  | { step: "create" }
  /** `copyFailed`: copying from the list didn't work, so the link opens here, selected. */
  | { step: "link"; invite: Pick<IssuedInvite, "email" | "token" | "expiresAt">; copyFailed?: boolean };

interface InviteDialogProps {
  state: InviteDialogState | null;
  building: Building;
  onChange: (state: InviteDialogState | null) => void;
}

/** "Invite someone": an email and Member or Owner, then the link to copy and send. */
export function InviteDialog({ state, building, onChange }: InviteDialogProps) {
  return (
    <Dialog open={state !== null} onOpenChange={(open) => !open && onChange(null)}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-md">
        {state?.step === "create" && <CreateInvite building={building} onCreated={(invite) => onChange({ step: "link", invite })} />}
        {state?.step === "link" && <InviteLink key={state.invite.token} invite={state.invite} copyFailed={state.copyFailed ?? false} />}
      </DialogContent>
    </Dialog>
  );
}

const ROLES: BuildingRole[] = ["member", "owner"];

function CreateInvite({ building, onCreated }: { building: Building; onCreated: (invite: IssuedInvite) => void }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<BuildingRole>("member");
  const [emailError, setEmailError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // State updates land after a render, so a fast second press could slip past `pending`.
  const sending = useRef(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    if (!isValidEmail(email)) {
      setEmailError("Enter an email address like name@example.com.");
      return;
    }
    sending.current = true;
    setPending(true);
    setFormError(null);
    try {
      onCreated(await inviteActions.create(building.id, email, role));
    } catch (error) {
      // What they typed stays, so they can fix it and try again.
      const message = inviteErrorMessage(error);
      if (inviteErrorKey(error) === "invalid_email") setEmailError(message);
      else setFormError(message);
    } finally {
      sending.current = false;
      setPending(false);
    }
  }

  return (
    <form noValidate className="flex flex-col gap-4" onSubmit={submit} aria-busy={pending}>
      <DialogHeader>
        <DialogTitle className="font-heading text-lg font-bold">Invite someone</DialogTitle>
        <DialogDescription>They join {building.name} once they open the link and sign up or log in with this email.</DialogDescription>
      </DialogHeader>

      <FormField
        label="Email"
        type="email"
        inputMode="email"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        placeholder="name@example.com"
        value={email}
        error={emailError}
        onChange={(e) => {
          setEmail(e.target.value);
          setEmailError(undefined);
          setFormError(null);
        }}
      />

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium">They join as</legend>
        {ROLES.map((value) => (
          <RoleCard key={value} role={value} checked={role === value} onSelect={() => setRole(value)} />
        ))}
      </fieldset>

      {formError && (
        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {formError}
        </p>
      )}

      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Cancel
          </Button>
        </DialogClose>
        <Button type="submit" disabled={pending}>
          {pending ? "Creating invite…" : "Create invite"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** A radio button drawn as a card with what the role can do. Arrow keys move between them. */
function RoleCard({ role, checked, onSelect }: { role: BuildingRole; checked: boolean; onSelect: () => void }) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      className={cn(
        "flex cursor-pointer items-start gap-3 rounded-lg border px-3.5 py-3 transition-colors hover:bg-muted/50 has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50",
        checked && "border-foreground ring-1 ring-foreground",
      )}
    >
      <input id={id} type="radio" name="invite-role" value={role} checked={checked} onChange={onSelect} className="mt-0.5 size-4 accent-foreground" />
      <span className="flex flex-col">
        <span className="text-sm font-semibold">{ROLE_LABELS[role]}</span>
        <span className="text-sm text-muted-foreground">{ROLE_DESCRIPTIONS[role]}</span>
      </span>
    </label>
  );
}

function InviteLink({ invite, copyFailed }: { invite: Pick<IssuedInvite, "email" | "token" | "expiresAt">; copyFailed: boolean }) {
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
        <DialogTitle className="font-heading text-lg font-bold">Invite ready for {invite.email}</DialogTitle>
        <DialogDescription>
          Send them this link. It works for {days} more {days === 1 ? "day" : "days"}, and only for that email address.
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
