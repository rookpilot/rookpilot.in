import { daysBetween } from "@/lib/dates";
import type { AppData } from "@/lib/data/types";
import { turnStatus, type Chore, type ChoreTurn, type Person, type TurnStatus } from "@/lib/domain/chore";
import type { ISODate } from "@/lib/domain/models";
import type { CalendarEvent } from "@/features/schedule/events";

/** Whose dates to show: everyone, nobody yet, or one person's user id. */
export type PersonFilter = "all" | "none" | (string & {});

/** The building's people, with the signed-in person first and the rest A–Z. */
export function selectPeople(data: AppData, buildingId: string): Person[] {
  return data.people
    .filter((p) => p.buildingId === buildingId)
    .sort((a, b) => Number(b.userId === data.userId) - Number(a.userId === data.userId) || a.name.localeCompare(b.name));
}

/** How a person is named on this screen: "You" for the signed-in person, "Unassigned" for nobody. */
export function personName(data: AppData, buildingId: string, userId: string | null): string {
  if (!userId) return "Unassigned";
  if (userId === data.userId) return "You";
  return data.people.find((p) => p.buildingId === buildingId && p.userId === userId)?.name ?? "Someone";
}

/** The building's chores, A–Z, with paused ones last. */
export function selectChores(data: AppData, buildingId: string): Chore[] {
  return data.chores
    .filter((c) => c.buildingId === buildingId)
    .sort((a, b) => Number(b.active) - Number(a.active) || a.title.localeCompare(b.title));
}

/** A date together with its chore. */
export interface TurnEntry {
  turn: ChoreTurn;
  chore: Chore;
}

/** The building's dates for whoever the filter picks, soonest first. */
export function selectTurns(data: AppData, buildingId: string, filter: PersonFilter = "all"): TurnEntry[] {
  const chores = new Map(data.chores.filter((c) => c.buildingId === buildingId).map((c) => [c.id, c]));
  return data.choreTurns
    .filter((t) => chores.has(t.choreId))
    .filter((t) => filter === "all" || (filter === "none" ? t.assigneeId === null : t.assigneeId === filter))
    .map((turn) => ({ turn, chore: chores.get(turn.choreId)! }))
    .sort((a, b) => a.turn.dueOn.localeCompare(b.turn.dueOn) || a.chore.title.localeCompare(b.chore.title));
}

/** Open dates before today, which the sidebar counts. */
export function selectOverdueChores(data: AppData, buildingId: string): number {
  return selectTurns(data, buildingId).filter(({ turn }) => !turn.doneAt && turn.dueOn < data.today).length;
}

const STATUS_WORDS: Record<TurnStatus, string> = {
  done: "done",
  unassigned: "nobody assigned",
  overdue: "overdue",
  today: "due today",
  upcoming: "upcoming",
};

/** "Maya", or "Maya → Leo" for a date Maya handed to Leo. */
export function whoLabel(data: AppData, turn: ChoreTurn): string {
  const to = personName(data, turn.buildingId, turn.assigneeId);
  return turn.handedFrom ? `${personName(data, turn.buildingId, turn.handedFrom)} → ${to}` : to;
}

/** The building's dates between two days (inclusive) as calendar events, by day. */
export function selectChoreEvents(data: AppData, buildingId: string, filter: PersonFilter, from: ISODate, to: ISODate): Map<ISODate, CalendarEvent[]> {
  const byDay = new Map<ISODate, CalendarEvent[]>();
  for (const { turn, chore } of selectTurns(data, buildingId, filter)) {
    if (turn.dueOn < from || turn.dueOn > to) continue;
    const status = turnStatus(turn, data.today);
    // A finished date whose person has left has nobody on it, which isn't worth saying.
    const showWho = turn.assigneeId !== null || !turn.doneAt;
    const event: CalendarEvent = {
      type: "chore",
      key: turn.id,
      date: turn.dueOn,
      label: showWho ? `${chore.title} · ${personName(data, buildingId, turn.assigneeId)}` : chore.title,
      turn,
      status,
      // Color isn't the only signal: the status is in the name too.
      ariaLabel: [chore.title, showWho && whoLabel(data, turn), STATUS_WORDS[status]].filter(Boolean).join(", ") + ". Open details",
    };
    const day = byDay.get(turn.dueOn);
    if (day) day.push(event);
    else byDay.set(turn.dueOn, [event]);
  }
  return byDay;
}

export interface TurnGroup {
  id: "overdue" | "today" | "week" | "later";
  label: string;
  entries: TurnEntry[];
}

/** The list view goes this many days ahead. */
const LIST_DAYS = 28;

const GROUPS: { id: TurnGroup["id"]; label: string; maxDays: number }[] = [
  { id: "overdue", label: "Overdue", maxDays: -1 },
  { id: "today", label: "Today", maxDays: 0 },
  { id: "week", label: "Next 7 days", maxDays: 7 },
  { id: "later", label: "Later", maxDays: LIST_DAYS },
];

/** Open dates, from overdue to four weeks out, grouped by how soon they're due. Empty groups are left out. */
export function groupTurns(entries: TurnEntry[], today: ISODate): TurnGroup[] {
  const groups = GROUPS.map(({ id, label }) => ({ id, label, entries: [] as TurnEntry[] }));
  for (const entry of entries) {
    if (entry.turn.doneAt) continue;
    const days = daysBetween(today, entry.turn.dueOn);
    const index = GROUPS.findIndex((g) => days <= g.maxDays);
    if (index >= 0) groups[index].entries.push(entry);
  }
  return groups.filter((g) => g.entries.length > 0);
}
