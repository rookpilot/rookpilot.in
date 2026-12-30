"use client";

import { ListChecks } from "lucide-react";
import { useId } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";

import { useChoreEmails } from "../hooks/use-chore-emails";
import { CHORE_EMAILS_DESCRIPTION, CHORE_EMAILS_LABEL } from "../notification-settings";

/** Chore emails, under Reminders: the same switch members have on My chores. */
export function ChoreEmails() {
  const { on, save } = useChoreEmails();
  const id = useId();

  if (on === null) return <Skeleton className="h-[68px] rounded-xl" />;

  return (
    <div className="flex items-center gap-3.5 rounded-[14px] p-3 transition-colors hover:bg-muted motion-reduce:transition-none">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl border bg-card">
        <ListChecks className="size-5 text-muted-foreground" aria-hidden="true" />
      </span>
      <label htmlFor={id} className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{CHORE_EMAILS_LABEL}</span>
        <span className="block text-xs text-muted-foreground">{CHORE_EMAILS_DESCRIPTION}</span>
      </label>
      <Switch id={id} checked={on} onCheckedChange={(next) => void save(next)} />
    </div>
  );
}
