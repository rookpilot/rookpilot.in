"use client";

import { Mail } from "lucide-react";

import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useAccount } from "@/features/auth/hooks/use-account";

import { useReminderSettings } from "../hooks/use-reminder-settings";
import { isLastMilestone, MILESTONE_INFO, MILESTONES, withMilestone } from "../reminders";

/** Email reminders for tasks: one switch for email, then one per reminder while it's on. */
export function Reminders() {
  const { settings, save } = useReminderSettings();
  const account = useAccount();

  if (!settings) return <Skeleton className="h-20 rounded-xl" />;

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-3.5 rounded-[14px] p-3 transition-colors hover:bg-muted motion-reduce:transition-none">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl border bg-card">
          <Mail className="size-5 text-muted-foreground" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">Email</span>
          <span className="block truncate text-xs text-muted-foreground">
            {account?.email ? `Sent to ${account.email}` : "Sent to your account's email"}
          </span>
        </span>
        <Switch
          aria-label="Email reminders"
          checked={settings.emailEnabled}
          onCheckedChange={(on) => void save({ ...settings, emailEnabled: on })}
        />
      </div>

      {settings.emailEnabled && (
        <ul className="ml-[3.75rem] flex flex-col divide-y rounded-[14px] border" aria-label="Which reminders">
          {MILESTONES.map((milestone) => {
            const { name, description } = MILESTONE_INFO[milestone];
            const last = isLastMilestone(settings, milestone);
            return (
              <li key={milestone} className="flex items-center gap-3 px-3 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm">{name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {last ? "Keep at least one on, or turn email off" : description}
                  </span>
                </span>
                <Switch
                  aria-label={name}
                  checked={settings.milestones.includes(milestone)}
                  disabled={last}
                  onCheckedChange={(on) => void save(withMilestone(settings, milestone, on))}
                />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
