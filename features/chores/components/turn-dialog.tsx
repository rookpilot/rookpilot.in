"use client";

import { format } from "date-fns";
import { Check, Pencil, RotateCcw, UserRoundPen } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fromISODate } from "@/lib/dates";
import type { AppData } from "@/lib/data/types";
import { describeRepeat, type Person } from "@/lib/domain/chore";

import { personName, type TurnEntry } from "../events";

interface TurnDialogProps {
  entry: TurnEntry | null;
  data: AppData;
  people: Person[];
  onClose: () => void;
  onComplete: () => void;
  onReopen: () => void;
  /** To someone, or to nobody (null). */
  onHandOff: (toUserId: string | null) => void;
  onEdit: () => void;
}

/** One date of a chore: who has it, and Done, Undo, reassigning just this date, or editing the chore. */
export function TurnDialog({ entry, onClose, ...props }: TurnDialogProps) {
  return (
    <Dialog open={entry !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-sm">{entry && <TurnDetails key={entry.turn.id} entry={entry} onClose={onClose} {...props} />}</DialogContent>
    </Dialog>
  );
}

function TurnDetails({ entry, data, people, onClose, onComplete, onReopen, onHandOff, onEdit }: TurnDialogProps & { entry: TurnEntry }) {
  const [reassigning, setReassigning] = useState(false);
  const { turn, chore } = entry;
  const name = (id: string | null) => personName(data, chore.buildingId, id);
  const room = chore.spaceId ? data.spaces.find((s) => s.id === chore.spaceId)?.name : undefined;
  const when = format(fromISODate(turn.dueOn), "EEEE, MMMM d");
  const act = (run: () => void) => () => {
    run();
    onClose();
  };

  if (reassigning) {
    const others = people.filter((p) => p.userId !== turn.assigneeId);
    return (
      <>
        <DialogHeader>
          <DialogTitle className="font-heading text-lg font-bold">Reassign “{chore.title}”</DialogTitle>
          <DialogDescription>
            {when}. Who should do it? This changes only this date.
          </DialogDescription>
        </DialogHeader>
        {others.length === 0 && <p className="text-sm text-muted-foreground">Nobody else is in this building yet.</p>}
        <ul className="flex flex-col gap-1">
          {others.map((person) => (
            <li key={person.userId}>
              <Button variant="outline" className="w-full justify-start" onClick={act(() => onHandOff(person.userId))}>
                @{name(person.userId) === "You" ? `${person.name} (you)` : person.name}
              </Button>
            </li>
          ))}
          {turn.assigneeId && (
            <li>
              <Button variant="outline" className="w-full justify-start" onClick={act(() => onHandOff(null))}>
                No one
              </Button>
            </li>
          )}
        </ul>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setReassigning(false)}>
            Back
          </Button>
        </DialogFooter>
      </>
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="font-heading text-lg font-bold">{chore.title}</DialogTitle>
        <DialogDescription>{[when, room].filter(Boolean).join(" · ")}</DialogDescription>
      </DialogHeader>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
        <dt className="text-muted-foreground">Who</dt>
        <dd>
          {turn.assigneeId ? name(turn.assigneeId) : "Nobody yet"}
          {turn.handedFrom && <span className="text-muted-foreground">, handed over by {name(turn.handedFrom)}</span>}
        </dd>
        <dt className="text-muted-foreground">Repeats</dt>
        <dd>{chore.active ? describeRepeat(chore.repeat) : `${describeRepeat(chore.repeat)} (paused)`}</dd>
        {turn.doneAt && (
          <>
            <dt className="text-muted-foreground">Done</dt>
            <dd>
              {turn.doneBy ? `By ${name(turn.doneBy)}` : "Yes"}, {format(new Date(turn.doneAt), "MMM d")}
            </dd>
          </>
        )}
        {chore.notes && (
          <>
            <dt className="text-muted-foreground">Notes</dt>
            <dd className="whitespace-pre-line">{chore.notes}</dd>
          </>
        )}
      </dl>
      <DialogFooter className="flex-wrap gap-2 sm:justify-start">
        {turn.doneAt ? (
          <Button variant="outline" onClick={act(onReopen)}>
            <RotateCcw data-icon="inline-start" />
            Undo
          </Button>
        ) : (
          <>
            <Button onClick={act(onComplete)}>
              <Check data-icon="inline-start" />
              Done
            </Button>
            <Button variant="outline" onClick={() => setReassigning(true)}>
              <UserRoundPen data-icon="inline-start" />
              Reassign this date
            </Button>
          </>
        )}
        <Button variant="ghost" onClick={act(onEdit)}>
          <Pencil data-icon="inline-start" />
          Edit chore
        </Button>
      </DialogFooter>
    </>
  );
}
