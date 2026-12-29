"use client";

import { useEffect, useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { DialogClose, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ROLE_DESCRIPTIONS, ROLE_LABELS } from "@/features/invites/invites";
import type { BuildingRole } from "@/lib/domain/chore";
import type { Building } from "@/lib/domain/models";
import { cn } from "@/lib/utils";

import { inviteActions } from "../invite-actions";
import { emailListError, MAX_INVITES_AT_ONCE, parseEmailList, sendLabel, type InviteOutcome } from "../invite-batch";

const ROLES: BuildingRole[] = ["member", "owner"];

interface InviteFormProps {
  building: Building;
  onDone: (outcomes: InviteOutcome[], role: BuildingRole) => void;
}

/** "Invite people": one or more addresses and Member or Owner. Each person gets an email. */
export function InviteForm({ building, onDone }: InviteFormProps) {
  const fieldId = useId();
  const [text, setText] = useState("");
  const [role, setRole] = useState<BuildingRole>("member");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // State updates land after a render, so a fast second press could slip past `pending`.
  const sending = useRef(false);
  // Closed (or the page hidden) while sending: don't open the dialog again with the results.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const list = parseEmailList(text);
  const count = list.emails.length;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const problem = emailListError(list);
    if (problem) {
      setError(problem);
      return;
    }
    sending.current = true;
    setPending(true);
    try {
      const outcomes = await inviteActions.inviteMany(building.id, list.emails.map((email) => ({ email })), role);
      if (mounted.current) onDone(outcomes, role);
    } finally {
      sending.current = false;
      setPending(false);
    }
  }

  return (
    <form noValidate className="flex flex-col gap-4" onSubmit={submit} aria-busy={pending}>
      <DialogHeader>
        <DialogTitle className="font-heading text-lg font-bold">Invite people</DialogTitle>
        <DialogDescription>
          Each person gets an email with their link. They join {building.name} once they sign up or log in with that email.
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={fieldId}>Email addresses</Label>
        <Textarea
          id={fieldId}
          rows={2}
          inputMode="email"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="name@example.com"
          value={text}
          disabled={pending}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${fieldId}-help`}
          className="max-h-48 min-h-10"
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
        />
        <p id={`${fieldId}-help`} className={cn("text-xs", error ? "text-destructive" : "text-muted-foreground")} aria-live="polite">
          {error ?? `Separate them with commas, spaces or new lines. Up to ${MAX_INVITES_AT_ONCE} at once.`}
        </p>
      </div>

      <fieldset className="flex flex-col gap-2" disabled={pending}>
        <legend className="mb-1.5 text-sm font-medium">{count > 1 ? "They all join as" : "They join as"}</legend>
        {ROLES.map((value) => (
          <RoleCard key={value} role={value} checked={role === value} onSelect={() => setRole(value)} />
        ))}
      </fieldset>

      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Cancel
          </Button>
        </DialogClose>
        <Button type="submit" disabled={pending}>
          {pending ? (count > 1 ? `Sending ${count} invites…` : "Sending invite…") : sendLabel(count)}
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
