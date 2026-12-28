"use client";

import { format } from "date-fns";
import { Check, RotateCcw, UserRoundPen } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fromISODate } from "@/lib/dates";
import { describeRepeat, type Person } from "@/lib/domain/chore";
import type { ISODate } from "@/lib/domain/models";

import { dueLabel, type MyTurn } from "../my-chores";
import { PersonButtons } from "./person-buttons";

interface MyTurnDialogProps {
  entry: MyTurn | null;
  today: ISODate;
  /** Who handed it over, when someone did. */
  handedBy: string | null;
  /** Others in the building who can take it. */
  others: Person[];
  showBuilding: boolean;
  onClose: () => void;
  onDone: () => void;
  onUndo: () => void;
  onHandOff: (person: Person) => void;
}

/** One of the person's dates: where and when, notes, and Done, Undo or Hand off. */
export function MyTurnDialog({ entry, onClose, ...props }: MyTurnDialogProps) {
  return (
    <Dialog open={entry !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-sm">{entry && <Details key={entry.turn.id} entry={entry} onClose={onClose} {...props} />}</DialogContent>
    </Dialog>
  );
}

function Details({ entry, today, handedBy, others, showBuilding, onClose, onDone, onUndo, onHandOff }: MyTurnDialogProps & { entry: MyTurn }) {
  const [handingOff, setHandingOff] = useState(false);
  const { turn, chore, room, building } = entry;
  const when = format(fromISODate(turn.dueOn), "EEEE, MMMM d");
  const where = [showBuilding && building?.name, room].filter(Boolean).join(" · ");
  const act = (run: () => void) => () => {
    run();
    onClose();
  };

  if (handingOff) {
    return (
      <>
        <DialogHeader>
          <DialogTitle className="font-heading text-lg font-bold">Hand off “{chore.title}”</DialogTitle>
          <DialogDescription>
            {when}. Who should take it? This hands over only this date, right away.
          </DialogDescription>
        </DialogHeader>
        <PersonButtons people={others} buttonClassName="h-11" onPick={(person) => act(() => onHandOff(person))()} />
        <DialogFooter>
          <Button variant="ghost" className="h-11 sm:h-8" onClick={() => setHandingOff(false)}>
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
        <DialogDescription>{[when, where].filter(Boolean).join(" · ")}</DialogDescription>
      </DialogHeader>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
        <dt className="text-muted-foreground">Status</dt>
        <dd>{dueLabel(turn, today)}</dd>
        <dt className="text-muted-foreground">Repeats</dt>
        <dd>{describeRepeat(chore.repeat)}</dd>
        {handedBy && (
          <>
            <dt className="text-muted-foreground">From</dt>
            <dd>Handed over by {handedBy}</dd>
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
          <Button variant="outline" className="h-11 sm:h-8" onClick={act(onUndo)}>
            <RotateCcw data-icon="inline-start" />
            Undo
          </Button>
        ) : (
          <>
            <Button className="h-11 sm:h-8" onClick={act(onDone)}>
              <Check data-icon="inline-start" />
              Done
            </Button>
            <Button variant="outline" className="h-11 sm:h-8" onClick={() => setHandingOff(true)}>
              <UserRoundPen data-icon="inline-start" />
              Hand off
            </Button>
          </>
        )}
      </DialogFooter>
    </>
  );
}
