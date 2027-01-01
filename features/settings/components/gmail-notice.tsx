"use client";

import { MailWarning } from "lucide-react";

import { Button } from "@/components/ui/button";

import { connectHref, serviceState } from "../google-connection";
import { useGoogleConnection } from "../hooks/use-google-connection";

/** Shown on Home when Gmail was connected and stopped working: nothing else would say reminders stopped. */
export function GmailNotice() {
  const google = useGoogleConnection();
  if (google.loading || serviceState(google.connection, "gmail").kind !== "expired") return null;
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-[14px] border border-amber-600/30 bg-amber-500/10 px-3 py-2.5">
      <MailWarning className="size-5 shrink-0 text-amber-700 dark:text-amber-500" aria-hidden="true" />
      <p className="min-w-0 flex-1 basis-48 text-sm">
        <span className="block font-medium">Reconnect Gmail</span>
        <span className="block text-xs text-muted-foreground">Your reminders, chore emails and invites are paused until you do.</span>
      </p>
      <Button size="sm" variant="outline" className="rounded-full" onClick={() => window.location.assign(connectHref("gmail"))}>
        Reconnect
      </Button>
    </div>
  );
}
