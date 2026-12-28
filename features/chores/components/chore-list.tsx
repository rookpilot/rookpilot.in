import { Check } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { formatShortDate } from "@/lib/dates";
import { describeDue } from "@/lib/scheduling";
import type { AppData } from "@/lib/data/types";
import { describeRepeat, turnStatus } from "@/lib/domain/chore";
import { cn } from "@/lib/utils";

import { whoLabel, type TurnEntry, type TurnGroup } from "../events";

const DUE_COLORS = { overdue: "text-overdue", today: "text-due-soon", upcoming: "text-ok", unassigned: "text-work", done: "text-muted-foreground" } as const;

interface ChoreListProps {
  groups: TurnGroup[];
  data: AppData;
  onOpen: (entry: TurnEntry) => void;
  onDone: (entry: TurnEntry) => void;
}

/** Open dates grouped as Overdue, Today, Next 7 days, and Later, each with a Done button. */
export function ChoreList({ groups, data, onOpen, onDone }: ChoreListProps) {
  if (groups.length === 0) return <EmptyState>Nothing due in the next four weeks.</EmptyState>;

  return (
    <div className="flex flex-col gap-6">
      {groups.map((group) => (
        <section key={group.id} aria-labelledby={`chores-${group.id}`} className="flex flex-col gap-2">
          <h3 id={`chores-${group.id}`} className="group-label flex items-baseline gap-2">
            {group.label}
            <span className="rounded-full bg-muted px-1.5 tabular-nums">{group.entries.length}</span>
          </h3>
          <ul className="flex flex-col divide-y overflow-hidden surface">
            {group.entries.map((entry) => {
              const status = turnStatus(entry.turn, data.today);
              return (
                <li key={entry.turn.id} className="flex items-center gap-3 px-4 py-2.5">
                  <button type="button" onClick={() => onOpen(entry)} className="min-w-0 flex-1 rounded-sm text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                    <span className="block truncate text-sm font-medium">{entry.chore.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {whoLabel(data, entry.turn)} · {describeRepeat(entry.chore.repeat)}
                    </span>
                  </button>
                  <span className={cn("shrink-0 font-mono text-[11px]", DUE_COLORS[status])}>
                    {status === "unassigned" ? `Unassigned · ${describeDue(entry.turn.dueOn, data.today)}` : describeDue(entry.turn.dueOn, data.today)}
                  </span>
                  <Button variant="outline" size="sm" aria-label={`Done: ${entry.chore.title}, ${formatShortDate(entry.turn.dueOn, data.today)}`} onClick={() => onDone(entry)}>
                    <Check data-icon="inline-start" />
                    Done
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
