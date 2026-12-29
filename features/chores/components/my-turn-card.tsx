import { Check, RotateCcw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { formatShortDate } from "@/lib/dates";
import { turnStatus } from "@/lib/domain/chore";
import type { ISODate } from "@/lib/domain/models";
import { cn } from "@/lib/utils";

import { dueLabel, type MyTurn } from "../my-chores";

const PILL_STYLES = {
  overdue: "bg-overdue-soft text-overdue",
  today: "bg-due-soon-soft text-due-soon",
  upcoming: "bg-ok-soft text-ok",
  done: "bg-ok-soft/60 text-ok",
  unassigned: "bg-work-soft text-work",
} as const;

interface MyTurnCardProps {
  entry: MyTurn;
  today: ISODate;
  /** Who handed it over, when someone did. */
  handedBy: string | null;
  showBuilding: boolean;
  onOpen: () => void;
  onDone: () => void;
  onUndo: () => void;
}

/** One date at the top of the page: what, where, when, and a big Done (or Undo once it's done). */
export function MyTurnCard({ entry, today, handedBy, showBuilding, onOpen, onDone, onUndo }: MyTurnCardProps) {
  const { turn, chore, room, building } = entry;
  const status = turnStatus(turn, today);
  const done = status === "done";
  const details = [showBuilding && building?.name, room, handedBy && `from ${handedBy}`].filter(Boolean).join(" · ");
  const when = formatShortDate(turn.dueOn, today);

  return (
    <li className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3 shadow-xs sm:flex-nowrap sm:p-4">
      <button
        type="button"
        onClick={onOpen}
        aria-label={`${chore.title}, ${dueLabel(turn, today)}. Open details`}
        className="min-w-0 flex-[1_1_12rem] rounded-sm text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <span className={cn("block text-base font-semibold break-words", done && "text-muted-foreground line-through decoration-1")}>{chore.title}</span>
        {details && <span className="block truncate text-sm text-muted-foreground">{details}</span>}
        <span className={cn("mt-1.5 inline-flex rounded-full px-2 py-0.5 font-mono text-[11px] font-medium", PILL_STYLES[status])}>
          {dueLabel(turn, today)}
        </span>
      </button>
      {done ? (
        <Button variant="outline" className="h-11 min-w-24 flex-1 sm:flex-none" aria-label={`Undo: ${chore.title}, ${when}`} onClick={onUndo}>
          <RotateCcw data-icon="inline-start" />
          Undo
        </Button>
      ) : (
        <Button className="h-11 min-w-24 flex-1 text-base sm:flex-none" aria-label={`Done: ${chore.title}, ${when}`} onClick={onDone}>
          <Check data-icon="inline-start" />
          Done
        </Button>
      )}
    </li>
  );
}
