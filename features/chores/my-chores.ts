import { format } from "date-fns";

import type { CalendarEvent } from "@/features/schedule/events";
import { formatShortDate, fromISODate, toISODate } from "@/lib/dates";
import { turnStatus, type Chore, type ChoreTurn, type Person, type TurnStatus } from "@/lib/domain/chore";
import type { Building, ISODate } from "@/lib/domain/models";

import type { MyChoresData } from "./my-chores-load";

/** One of the person's dates, with what the screen shows about it. */
export interface MyTurn {
  turn: ChoreTurn;
  chore: Chore;
  building: Building | undefined;
  room: string | undefined;
}

/** Their dates with chores, rooms and buildings filled in, soonest first. */
export function selectMyTurns(data: MyChoresData): MyTurn[] {
  const chores = new Map(data.chores.map((c) => [c.id, c]));
  const buildings = new Map(data.buildings.map((b) => [b.id, b]));
  const rooms = new Map(data.spaces.map((s) => [s.id, s.name]));
  return data.turns
    .filter((t) => t.assigneeId === data.userId && chores.has(t.choreId))
    .map((turn) => {
      const chore = chores.get(turn.choreId)!;
      return { turn, chore, building: buildings.get(turn.buildingId), room: chore.spaceId ? rooms.get(chore.spaceId) : undefined };
    })
    .sort((a, b) => a.turn.dueOn.localeCompare(b.turn.dueOn) || a.chore.title.localeCompare(b.chore.title));
}

/** Marked done on this local date. */
const doneOn = (turn: ChoreTurn, today: ISODate) => turn.doneAt !== null && toISODate(new Date(turn.doneAt)) === today;

export interface NowGroups {
  /** Each missed date on its own, oldest first. */
  overdue: MyTurn[];
  today: MyTurn[];
  /** Open dates in overdue and today. */
  left: number;
}

/**
 * The cards at the top: open dates before today, then today's. A date finished today stays,
 * with Undo, so it doesn't vanish the moment it's tapped.
 */
export function groupNow(turns: MyTurn[], today: ISODate): NowGroups {
  const shown = turns.filter(({ turn }) => turn.dueOn <= today && (!turn.doneAt || doneOn(turn, today)));
  return {
    overdue: shown.filter(({ turn }) => turn.dueOn < today),
    today: shown.filter(({ turn }) => turn.dueOn === today),
    left: shown.filter(({ turn }) => !turn.doneAt).length,
  };
}

/** The first open date after today, for "Next up". */
export function nextUp(turns: MyTurn[], today: ISODate): MyTurn | undefined {
  return turns.find(({ turn }) => !turn.doneAt && turn.dueOn > today);
}

/** "Overdue · Mon, Dec 22", "Today", "Done", "Thu, Jan 2". */
export function dueLabel(turn: ChoreTurn, today: ISODate): string {
  const status = turnStatus(turn, today);
  const day = format(fromISODate(turn.dueOn), "EEE, MMM d");
  if (status === "done") return "Done";
  if (status === "today") return "Today";
  if (status === "overdue") return `Overdue · ${day}`;
  return day;
}

const STATUS_WORDS: Record<TurnStatus, string> = {
  done: "done",
  unassigned: "nobody assigned",
  overdue: "overdue",
  today: "due today",
  upcoming: "upcoming",
};

/** Their dates between two days (inclusive) as calendar events. They're all theirs, so no names. */
export function selectMyEvents(turns: MyTurn[], today: ISODate, from: ISODate, to: ISODate): Map<ISODate, CalendarEvent[]> {
  const byDay = new Map<ISODate, CalendarEvent[]>();
  for (const { turn, chore } of turns) {
    if (turn.dueOn < from || turn.dueOn > to) continue;
    const status = turnStatus(turn, today);
    const event: CalendarEvent = {
      type: "chore",
      key: turn.id,
      date: turn.dueOn,
      label: chore.title,
      turn,
      status,
      ariaLabel: `${chore.title}, ${formatShortDate(turn.dueOn, today)}, ${STATUS_WORDS[status]}. Open details`,
    };
    const day = byDay.get(turn.dueOn);
    if (day) day.push(event);
    else byDay.set(turn.dueOn, [event]);
  }
  return byDay;
}

/** Who else in the building can take a date, A–Z. */
export function handOffChoices(data: MyChoresData, buildingId: string): Person[] {
  return data.people
    .filter((p) => p.buildingId === buildingId && p.userId !== data.userId)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** A person's name in a building, "Someone" if unknown. */
export function nameIn(data: MyChoresData, buildingId: string, userId: string | null): string {
  return data.people.find((p) => p.buildingId === buildingId && p.userId === userId)?.name ?? "Someone";
}
