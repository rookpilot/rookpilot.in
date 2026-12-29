"use client";

import { ListChecks, Plus, UserMinus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { choresForHref } from "@/features/chores/routes";
import { describeDue } from "@/lib/scheduling";
import type { AppData } from "@/lib/data/types";
import { turnStatus } from "@/lib/domain/chore";
import type { Building } from "@/lib/domain/models";
import { cn } from "@/lib/utils";

import { peopleActions } from "../actions";
import { hasUnfinishedChores, isOnlyOwner, selectPersonLoad, type PersonRow } from "../people";
import { PersonAvatar } from "./person-avatar";

/** How many overdue or coming dates the dialog lists. */
const SHOWN_DATES = 4;

const DUE_STYLES = { overdue: "bg-overdue-soft text-overdue", today: "bg-due-soon-soft text-due-soon", upcoming: "bg-ok-soft text-ok" } as const;

interface PersonDialogProps {
  row: PersonRow | null;
  data: AppData;
  building: Building;
  onClose: () => void;
}

/** One person: who they are, what's due, and making them an owner or member, or removing them, each confirmed first. */
export function PersonDialog({ row, onClose, ...props }: PersonDialogProps) {
  return (
    <Dialog open={row !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">{row && <PersonDetails key={row.person.userId} row={row} onClose={onClose} {...props} />}</DialogContent>
    </Dialog>
  );
}

type Step = "details" | "role" | "remove";

function PersonDetails({ row, data, building, onClose }: PersonDialogProps & { row: PersonRow }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("details");
  const { person, isYou } = row;
  const makingOwner = person.role === "member";

  if (step === "role") {
    return (
      <>
        <DialogHeader>
          <DialogTitle className="font-heading text-lg font-bold">
            Make {person.name} {makingOwner ? "an owner" : "a member"} of {building.name}?
          </DialogTitle>
          <DialogDescription>
            {makingOwner
              ? "Owners see and change everything: costs, projects, chat, chores and people. They could also remove you or delete the building."
              : "They keep their chores, but can no longer see or change anything else in the building."}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setStep("details")} autoFocus>
            Back
          </Button>
          <Button
            onClick={() => {
              peopleActions.setRole(person, makingOwner ? "owner" : "member");
              setStep("details");
            }}
          >
            {makingOwner ? "Make owner" : "Make member"}
          </Button>
        </DialogFooter>
      </>
    );
  }

  if (step === "remove") {
    return (
      <>
        <DialogHeader>
          <DialogTitle className="font-heading text-lg font-bold">
            Remove {person.name} from {building.name}?
          </DialogTitle>
          <DialogDescription>They lose access to {building.name} right away.</DialogDescription>
        </DialogHeader>
        <p className="text-sm">
          {hasUnfinishedChores(data, building.id, person.userId)
            ? "Their unfinished chores become unassigned, so you can give them to someone else."
            : "They have no unfinished chores."}{" "}
          What they already finished stays in the history.
        </p>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setStep("details")} autoFocus>
            Back
          </Button>
          <Button
            variant="destructive"
            onClick={() => {
              peopleActions.remove(person);
              onClose();
            }}
          >
            <UserMinus data-icon="inline-start" />
            Remove {person.name}
          </Button>
        </DialogFooter>
      </>
    );
  }

  const load = selectPersonLoad(data, building.id, person.userId);
  const dates = [...load.overdue, ...load.soon].slice(0, SHOWN_DATES);
  const go = (href: string) => {
    onClose();
    router.push(href);
  };

  return (
    <>
      <DialogHeader>
        <div className="flex items-center gap-3">
          <PersonAvatar name={person.name} size="lg" />
          <div className="min-w-0">
            <DialogTitle className="font-heading text-lg font-bold">{isYou ? `You (${person.name})` : person.name}</DialogTitle>
            <DialogDescription className="truncate">{[row.email, person.role === "owner" ? "Owner" : "Member"].filter(Boolean).join(" · ")}</DialogDescription>
          </div>
        </div>
      </DialogHeader>

      <section aria-labelledby="person-dates" className="flex flex-col gap-2">
        <h3 id="person-dates" className="text-sm font-medium">
          Overdue and coming up
        </h3>
        {dates.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing overdue or in the next 7 days.</p>
        ) : (
          <ul className="flex flex-col divide-y overflow-hidden surface">
            {dates.map(({ turn, chore }) => {
              const status = turnStatus(turn, data.today);
              const tone = status === "overdue" || status === "today" ? status : "upcoming";
              return (
                <li key={turn.id} className="flex items-center gap-3 px-3 py-2">
                  <span className="min-w-0 flex-1 truncate text-sm">{chore.title}</span>
                  <span className={cn("shrink-0 rounded-full px-2 py-0.5 font-mono text-[11px] whitespace-nowrap", DUE_STYLES[tone])}>
                    {describeDue(turn.dueOn, data.today)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => go(choresForHref(person.userId))}>
            <ListChecks data-icon="inline-start" />
            {isYou ? "See your chores" : "See all their chores"}
          </Button>
          <Button variant="outline" onClick={() => go(choresForHref(person.userId, { add: true }))}>
            <Plus data-icon="inline-start" />
            Add a chore
          </Button>
        </div>
      </section>

      <DialogFooter className="flex-wrap items-center gap-2 border-t pt-4 sm:justify-start">
        {isYou ? (
          isOnlyOwner(data, building.id, person.userId) && (
            <p className="flex-1 basis-48 text-sm text-muted-foreground">You&apos;re the only owner, so you can&apos;t leave or become a member.</p>
          )
        ) : (
          <>
            <Button variant="outline" onClick={() => setStep("role")}>
              {makingOwner ? "Make owner" : "Make member"}
            </Button>
            <Button variant="destructive" onClick={() => setStep("remove")}>
              Remove
            </Button>
          </>
        )}
        <Button variant="ghost" className="sm:ml-auto" onClick={onClose}>
          Close
        </Button>
      </DialogFooter>
    </>
  );
}
