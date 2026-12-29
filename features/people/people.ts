import { shiftDays } from "@/lib/dates";
import type { AppData } from "@/lib/data/types";
import type { Person } from "@/lib/domain/chore";

import { selectPeople, selectTurns, type TurnEntry } from "@/features/chores/events";

/** "Coming up" on the People tab: today and the 7 days after it. */
export const SOON_DAYS = 7;

/** Someone's open dates: overdue ones, and those from today through the next 7 days. Soonest first. */
export interface PersonLoad {
  overdue: TurnEntry[];
  soon: TurnEntry[];
}

export function selectPersonLoad(data: AppData, buildingId: string, userId: string): PersonLoad {
  const last = shiftDays(data.today, SOON_DAYS);
  const open = selectTurns(data, buildingId, userId).filter(({ turn }) => !turn.doneAt);
  return {
    overdue: open.filter(({ turn }) => turn.dueOn < data.today),
    soon: open.filter(({ turn }) => turn.dueOn >= data.today && turn.dueOn <= last),
  };
}

/** One row on the People tab. */
export interface PersonRow {
  person: Person;
  /** Missing when emails couldn't be loaded. */
  email: string | null;
  isYou: boolean;
  overdue: number;
  soon: number;
}

/** The building's owners and members, each with the signed-in person first and the rest A–Z. */
export function selectPeopleRows(data: AppData, buildingId: string): { owners: PersonRow[]; members: PersonRow[] } {
  const rows = selectPeople(data, buildingId).map((person): PersonRow => {
    const load = selectPersonLoad(data, buildingId, person.userId);
    return {
      person,
      email: data.emails[person.userId] ?? null,
      isYou: person.userId === data.userId,
      overdue: load.overdue.length,
      soon: load.soon.length,
    };
  });
  return { owners: rows.filter((r) => r.person.role === "owner"), members: rows.filter((r) => r.person.role === "member") };
}

/** Whether this is the building's only owner. They can't be made a member or removed. */
export function isOnlyOwner(data: AppData, buildingId: string, userId: string): boolean {
  const owners = data.people.filter((p) => p.buildingId === buildingId && p.role === "owner");
  return owners.length === 1 && owners[0].userId === userId;
}

/** Whether they have a chore or an open date, which removing them would leave unassigned. */
export function hasUnfinishedChores(data: AppData, buildingId: string, userId: string): boolean {
  return (
    data.chores.some((c) => c.buildingId === buildingId && c.assigneeId === userId) ||
    data.choreTurns.some((t) => t.buildingId === buildingId && t.assigneeId === userId && !t.doneAt)
  );
}
