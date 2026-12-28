import { daysBetween } from "@/lib/dates";

import type { ISODate } from "./models";

/*
 * Chores: what an owner sets, and the dates (turns) people do them on. The database works
 * out which dates a chore falls on; the app only describes them and shows the turns.
 */

/** Weekdays, 0 = Sunday, like the database and the calendar. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type ChoreRepeat =
  | { kind: "once" }
  | { kind: "days"; count: number }
  | { kind: "weekly"; count: number; weekdays: Weekday[] }
  /** Short months use their last day. */
  | { kind: "monthly"; day: number };

export type ChoreRepeatKind = ChoreRepeat["kind"];

export interface Chore {
  id: string;
  buildingId: string;
  title: string;
  notes: string;
  spaceId: string | null;
  /** Who does it by default. Null when nobody is assigned yet. */
  assigneeId: string | null;
  repeat: ChoreRepeat;
  /** The first date, or the only one for a one-time chore. */
  startsOn: ISODate;
  /** Paused chores keep their history but get no new dates. */
  active: boolean;
}

/** One date of a chore. It can be handed to someone else without changing the chore. */
export interface ChoreTurn {
  id: string;
  choreId: string;
  buildingId: string;
  dueOn: ISODate;
  assigneeId: string | null;
  /** The first person who handed this date away. */
  handedFrom: string | null;
  /** True when this date's person differs from the chore's. */
  reassigned: boolean;
  /** When it was marked done, as an ISO timestamp. */
  doneAt: string | null;
  doneBy: string | null;
}

export type BuildingRole = "owner" | "member";

/** Someone in a building, with a login. */
export interface Person {
  buildingId: string;
  userId: string;
  /** "Someone" when they haven't set a name. */
  name: string;
  role: BuildingRole;
}

/** The same limits the database checks. */
export const REPEAT_LIMITS = { days: { min: 1, max: 365 }, weeks: { min: 1, max: 52 }, monthDay: { min: 1, max: 31 } } as const;

export const REPEAT_KIND_LABELS: Record<ChoreRepeatKind, string> = {
  once: "One time",
  days: "Every few days",
  weekly: "Weekly",
  monthly: "Monthly",
};

export const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/** "Every Tue", "Every 2 weeks on Mon, Thu", "Every 3 days", "Monthly on day 31", "One time". */
export function describeRepeat(repeat: ChoreRepeat): string {
  switch (repeat.kind) {
    case "once":
      return "One time";
    case "days":
      return repeat.count === 1 ? "Every day" : `Every ${repeat.count} days`;
    case "weekly": {
      const days = [...repeat.weekdays].sort((a, b) => a - b).map((d) => WEEKDAY_SHORT[d]);
      const list = days.length === 7 ? "every day" : days.join(", ");
      if (repeat.count === 1) return days.length === 7 ? "Every day" : `Every ${list}`;
      return `Every ${repeat.count} weeks on ${list}`;
    }
    case "monthly":
      return `Monthly on day ${repeat.day}`;
  }
}

const isWhole = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max;

/** Whether a repeat passes the database's check, so the form can say so before saving. */
export function isValidRepeat(repeat: ChoreRepeat): boolean {
  switch (repeat.kind) {
    case "once":
      return true;
    case "days":
      return isWhole(repeat.count, REPEAT_LIMITS.days.min, REPEAT_LIMITS.days.max);
    case "weekly":
      return (
        isWhole(repeat.count, REPEAT_LIMITS.weeks.min, REPEAT_LIMITS.weeks.max) &&
        repeat.weekdays.length > 0 &&
        new Set(repeat.weekdays).size === repeat.weekdays.length &&
        repeat.weekdays.every((d) => isWhole(d, 0, 6))
      );
    case "monthly":
      return isWhole(repeat.day, REPEAT_LIMITS.monthDay.min, REPEAT_LIMITS.monthDay.max);
  }
}

/**
 * How a date looks: done, open with nobody on it, or open and overdue, due today, or upcoming.
 * Nobody assigned wins over the date, since someone has to pick it up first.
 */
export type TurnStatus = "done" | "unassigned" | "overdue" | "today" | "upcoming";

export function turnStatus(turn: ChoreTurn, today: ISODate): TurnStatus {
  if (turn.doneAt) return "done";
  if (!turn.assigneeId) return "unassigned";
  const days = daysBetween(today, turn.dueOn);
  return days < 0 ? "overdue" : days === 0 ? "today" : "upcoming";
}

/** Open and before today, whether or not anyone has it. */
export function isOverdue(turn: ChoreTurn, today: ISODate): boolean {
  return !turn.doneAt && turn.dueOn < today;
}

/**
 * Handing one date to someone else, or to nobody (null), with the same rules as the
 * database's hand_off_chore: the first giver stays through later hand-offs and clears
 * when the date comes back to them or is unassigned. Returns the turn unchanged when
 * it already has that person, or is done.
 */
export function handOffTurn(turn: ChoreTurn, toUserId: string | null, choreAssigneeId: string | null): ChoreTurn {
  if (turn.doneAt || toUserId === turn.assigneeId) return turn;
  return {
    ...turn,
    assigneeId: toUserId,
    handedFrom: toUserId === null || toUserId === turn.handedFrom ? null : (turn.handedFrom ?? turn.assigneeId),
    reassigned: toUserId !== choreAssigneeId,
  };
}
