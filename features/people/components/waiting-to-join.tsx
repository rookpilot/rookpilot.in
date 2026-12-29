"use client";

import { Copy, Ellipsis, Mail, RotateCw, X } from "lucide-react";
import { useLayoutEffect, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { daysLeft, describeEmailed, describeLinkLife, inviteErrorMessage, inviteLink, ROLE_LABELS, type Invite } from "@/features/invites/invites";

import { copyText, inviteActions } from "../invite-actions";
import { notSentReason } from "../invite-batch";
import type { InviteDialogState } from "./invite-dialog";

interface WaitingToJoinProps {
  /** This building's invites, or null when they couldn't be loaded. */
  invites: Invite[] | null;
  /** Opens the dialog on an invite's link. */
  onShowLink: (state: InviteDialogState) => void;
}

/** "Waiting to join": invites not used yet, with Copy link (or a new link), Resend email and Cancel. */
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
  const [working, setWorking] = useState<"renewing" | "sending" | null>(null);
  const busy = working !== null || cancelling;
  const now = new Date();
  const expired = daysLeft(invite.expiresAt, now) === 0;

  async function copy() {
    if (await copyText(inviteLink(window.location.origin, invite.token))) toast.success(`Invite link for ${invite.email} copied.`);
    // Show the link, selected, so it can be copied by hand.
    else onShowLink({ step: "link", invite, copyFailed: true });
  }

  async function resend() {
    if (busy) return;
    setWorking("sending");
    try {
      await inviteActions.sendEmail(invite.id);
      toast.success(`Invite emailed to ${invite.email}.`);
    } catch (error) {
      toast.error(inviteErrorMessage(error, "The email didn't go out. Try again, or copy the link and send it yourself."));
    } finally {
      setWorking(null);
    }
  }

  async function renew() {
    if (busy) return;
    setWorking("renewing");
    try {
      const { invite: renewed, emailError } = await inviteActions.renew(invite.id);
      if (emailError) onShowLink({ step: "link", invite: renewed, emailFailed: notSentReason(emailError) });
      else toast.success(`New link emailed to ${invite.email}. The old link no longer works.`);
    } catch (error) {
      toast.error(inviteErrorMessage(error, "Couldn't make a new link. Check your connection and try again."));
    } finally {
      setWorking(null);
    }
  }

  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{invite.email}</span>
        <span className={expired ? "block text-xs text-overdue" : "block text-xs text-muted-foreground"}>
          {ROLE_LABELS[invite.role]} · {describeLinkLife(invite.expiresAt, now)}
        </span>
        <span className="block text-xs text-muted-foreground" aria-live="polite">
          {working === "sending" ? "Sending email…" : working === "renewing" ? "Making a new link…" : describeEmailed(invite.emailedAt, now)}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1">
        {expired ? (
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void renew()} aria-label={`Make a new link for ${invite.email} and email it`}>
            <RotateCw data-icon="inline-start" />
            New link
          </Button>
        ) : (
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void copy()} aria-label={`Copy link for ${invite.email}`}>
            <Copy data-icon="inline-start" />
            Copy link
          </Button>
        )}
        <InviteMenu invite={invite} expired={expired} busy={busy} cancelling={cancelling} onResend={resend} onRenew={renew} onCancel={onCancel} />
      </span>
    </div>
  );
}

interface InviteMenuProps {
  invite: Invite;
  expired: boolean;
  busy: boolean;
  cancelling: boolean;
  onResend: () => void;
  onRenew: () => void;
  onCancel: () => void;
}

/** The less-used actions, so each row stays one line of buttons on a phone. */
function InviteMenu({ invite, expired, busy, cancelling, onResend, onRenew, onCancel }: InviteMenuProps) {
  const [open, setOpen] = useState(false);
  // Close it when the page is hidden (Next.js keeps it mounted), like the dialogs.
  useLayoutEffect(() => () => setOpen(false), []);
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" disabled={busy} aria-label={`More for the invite to ${invite.email}`}>
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        {!expired && (
          <>
            <DropdownMenuItem onSelect={onResend}>
              <Mail />
              Resend email
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onRenew}>
              <RotateCw />
              Make a new link
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuItem variant="destructive" onSelect={onCancel}>
          <X />
          {cancelling ? "Cancelling…" : "Cancel invite"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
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
