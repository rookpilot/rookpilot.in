"use client";

import { DropdownMenu as DropdownMenuPrimitive } from "radix-ui";
import { useId } from "react";

import { CHORE_EMAILS_DESCRIPTION, CHORE_EMAILS_LABEL } from "@/features/settings/notification-settings";

/**
 * The chore emails switch, in the My chores menu: members have no Settings page. A menu
 * checkbox (role menuitemcheckbox) drawn as a switch. Choosing it keeps the menu open, so the
 * change, or its undoing if saving fails, can be seen. The value comes from useChoreEmails in
 * the header, so it's loaded once with the page, not each time the menu opens.
 */
export function ChoreEmailsMenuItem({ on, save }: { on: boolean | null; save: (on: boolean) => void }) {
  const descriptionId = useId();

  return (
    <DropdownMenuPrimitive.CheckboxItem
      checked={on ?? false}
      disabled={on === null}
      aria-label={CHORE_EMAILS_LABEL}
      aria-describedby={descriptionId}
      onSelect={(event) => event.preventDefault()}
      onCheckedChange={(checked) => void save(checked === true)}
      className="group/chore-emails flex min-h-11 cursor-default items-center gap-3 rounded-md px-1.5 py-1.5 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50"
    >
      <span className="min-w-0 flex-1">
        <span className="block">{CHORE_EMAILS_LABEL}</span>
        <span id={descriptionId} className="block text-xs text-muted-foreground">
          {CHORE_EMAILS_DESCRIPTION}
        </span>
      </span>
      {/* Looks like the app's switch; the menu item itself is what's announced and pressed. */}
      <span
        aria-hidden="true"
        className="relative inline-flex h-[18.4px] w-[32px] shrink-0 items-center rounded-full bg-input transition-colors group-data-[state=checked]/chore-emails:bg-primary motion-reduce:transition-none dark:bg-input/80"
      >
        <span className="block size-4 translate-x-px rounded-full bg-background transition-transform group-data-[state=checked]/chore-emails:translate-x-[calc(100%-1px)] motion-reduce:transition-none dark:bg-foreground dark:group-data-[state=checked]/chore-emails:bg-primary-foreground" />
      </span>
    </DropdownMenuPrimitive.CheckboxItem>
  );
}
