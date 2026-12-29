"use client";

import { Copy, RotateCw } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { daysLeft, describeLinkLife, inviteErrorMessage, inviteLink, ROLE_LABELS, type Invite } from "@/features/invites/invites";

import { copyText, inviteActions } from "../invite-actions";
import type { InviteDialogState } from "./invite-dialog";

interface WaitingToJoinProps {
  /** This building's invites, or null when they couldn't be loaded. */
  invites: Invite[] | null;
  /** Opens the dialog on an invite's link. */
  onShowLink: (state: InviteDialogState) => void;
}

/** "Waiting to join": invites not used yet, with Copy link (or Make a new link) and Cancel. */
export function WaitingToJoin({ invites, onShowLink }: WaitingToJoinProps) {
  const [confirming, setConfirming] = useState<Invite | null>(null);
  /** Invites being cancelled: their buttons are off until the list reloads without them. */
  const [cancelling, setCancelling] = useState<string[]>([]);

  function cancel(invite: Invite) {
    setCancelling((ids) => [...ids, invite.id]);
    inviteActions
      .cancel(invite.id)
      .then(() => toast.success(`Invite for ${invite.email} cancelled. Their link no longer works.`))
      .catch((error) => toast.error(inviteErrorMessage(error, "Couldn't cancel the invite. Check your connection and try again.")))
      .finally(() => setCancelling((ids) => ids.filter((id) => id !== invite.id)));
  }

  if (invites === null) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Couldn&apos;t load the invites waiting to be used. Refresh the page to try again.
      </p>
    );
  }
  if (invites.length === 0) return null;

  return (
    <section aria-labelledby="people-waiting" className="flex flex-col gap-2">
      <div>
        <h2 id="people-waiting" className="text-lg font-semibold">
          Waiting to join
        </h2>
        <p className="text-sm text-muted-foreground">You can assign chores to them once they&apos;ve joined.</p>
      </div>
      <ul className="flex flex-col divide-y overflow-hidden surface">
        {invites.map((invite) => (
          <li key={invite.id}>
            <InviteRow invite={invite} cancelling={cancelling.includes(invite.id)} onShowLink={onShowLink} onCancel={() => setConfirming(invite)} />
          </li>
        ))}
      </ul>
      <ConfirmCancel invite={confirming} onClose={() => setConfirming(null)} onConfirm={cancel} />
    </section>
  );
}

interface InviteRowProps {
  invite: Invite;
  cancelling: boolean;
  onShowLink: (state: InviteDialogState) => void;
  onCancel: () => void;
}

function InviteRow({ invite, cancelling, onShowLink, onCancel }: InviteRowProps) {
  const [renewing, setRenewing] = useState(false);
  const busy = renewing || cancelling;
  const expired = daysLeft(invite.expiresAt, new Date()) === 0;

  async function copy() {
    if (await copyText(inviteLink(window.location.origin, invite.token))) toast.success(`Invite link for ${invite.email} copied.`);
    // Show the link, selected, so it can be copied by hand.
    else onShowLink({ step: "link", invite, copyFailed: true });
  }

  async function renew() {
    if (busy) return;
    setRenewing(true);
    try {
      onShowLink({ step: "link", invite: await inviteActions.renew(invite.id) });
    } catch (error) {
      toast.error(inviteErrorMessage(error, "Couldn't make a new link. Check your connection and try again."));
    } finally {
      setRenewing(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
      <span className="min-w-0 flex-[1_1_12rem]">
        <span className="block truncate text-sm font-medium">{invite.email}</span>
        <span className={expired ? "block text-xs text-overdue" : "block text-xs text-muted-foreground"}>
          {ROLE_LABELS[invite.role]} · {describeLinkLife(invite.expiresAt, new Date())}
        </span>
      </span>
      <span className="flex flex-wrap gap-2">
        {expired ? (
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void renew()} aria-label={`Make a new link for ${invite.email}`}>
            <RotateCw data-icon="inline-start" />
            {renewing ? "Making link…" : "Make a new link"}
          </Button>
        ) : (
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void copy()} aria-label={`Copy link for ${invite.email}`}>
            <Copy data-icon="inline-start" />
            Copy link
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          className="text-destructive hover:text-destructive"
          disabled={busy}
          onClick={onCancel}
          aria-label={`Cancel invite for ${invite.email}`}
        >
          {cancelling ? "Cancelling…" : "Cancel"}
        </Button>
      </span>
    </div>
  );
}

function ConfirmCancel({ invite, onClose, onConfirm }: { invite: Invite | null; onClose: () => void; onConfirm: (invite: Invite) => void }) {
  return (
    <ConfirmDialog
      open={invite !== null}
      onOpenChange={(open) => !open && onClose()}
      title={`Cancel the invite for ${invite?.email ?? ""}?`}
      description="Their link stops working right away. You can invite them again later."
      confirmLabel="Cancel invite"
      cancelLabel="Keep it"
      onConfirm={() => invite && onConfirm(invite)}
    />
  );
}
