import { handOffTurn, type BuildingRole, type Chore, type ChoreTurn } from "@/lib/domain/chore";
import type { Attachment, Building, Contact, ISODate, Item, LogEntry, Schedule, Space, Work } from "@/lib/domain/models";

import type { AppData, NewItems } from "./types";

/** One timer marked done: its log entry and where the timer moves to. */
export interface Completion {
  log: LogEntry;
  lastDoneOn: ISODate;
  nextDueOn: ISODate;
}

export type DataAction =
  | { type: "selectBuilding"; id: string }
  | { type: "addBuilding"; building: Building; spaces: Space[]; items: Item[]; schedules: Schedule[] }
  | { type: "updateBuilding"; id: string; patch: Partial<Omit<Building, "id">> }
  | { type: "deleteBuilding"; id: string }
  | { type: "addSpace"; space: Space }
  | { type: "updateSpace"; id: string; patch: Partial<Pick<Space, "name" | "kind">> }
  | { type: "deleteSpace"; id: string }
  | ({ type: "addItems" } & NewItems)
  | { type: "updateItem"; id: string; patch: Partial<Omit<Item, "id" | "buildingId">> }
  | { type: "deleteItem"; id: string }
  | { type: "addSchedule"; schedule: Schedule }
  | { type: "updateSchedule"; id: string; patch: Partial<Omit<Schedule, "id" | "itemId">> }
  | { type: "deleteSchedule"; id: string }
  | { type: "completeSchedules"; completions: Completion[] }
  | { type: "deleteLog"; id: string }
  | { type: "addContact"; contact: Contact }
  | { type: "updateContact"; id: string; patch: Partial<Omit<Contact, "id">> }
  | { type: "deleteContact"; id: string }
  | { type: "addWork"; work: Work }
  | { type: "updateWork"; id: string; patch: Partial<Omit<Work, "id" | "buildingId" | "kind">> }
  | { type: "deleteWork"; id: string }
  | { type: "addAttachment"; attachment: Attachment }
  | { type: "updateAttachment"; id: string; patch: Partial<Pick<Attachment, "fileName" | "kind">> }
  | { type: "deleteAttachment"; id: string }
  /** Adds or changes a chore. `today` is the person's date when they saved; the database makes the dates. */
  | { type: "saveChore"; chore: Chore; today: ISODate }
  | { type: "deleteChore"; id: string }
  | { type: "completeChoreTurn"; id: string; doneAt: string; doneBy: string }
  | { type: "reopenChoreTurn"; id: string }
  /** One date to someone else in the building, or to nobody (null). */
  | { type: "handOffChoreTurn"; id: string; toUserId: string | null }
  /** Makes someone in a building an owner or a member. The database keeps at least one owner. */
  | { type: "setPersonRole"; buildingId: string; userId: string; role: BuildingRole }
  /** Takes someone out of a building. Their chores and dates become unassigned. */
  | { type: "removePerson"; buildingId: string; userId: string };

/**
 * Files that a delete takes with it: the database removes their rows, and the app
 * removes the stored files. Used by the reducer and by the save code.
 */
export function attachmentsRemovedBy(state: AppData, action: DataAction): Attachment[] {
  const itemsWhere = (match: (item: Item) => boolean) => new Set(state.items.filter(match).map((i) => i.id));
  const filesOfItems = (itemIds: Set<string>) => {
    const logIds = new Set(state.logs.filter((l) => itemIds.has(l.itemId)).map((l) => l.id));
    return state.attachments.filter((a) => (a.itemId && itemIds.has(a.itemId)) || (a.logEntryId && logIds.has(a.logEntryId)));
  };
  switch (action.type) {
    case "deleteBuilding":
      return state.attachments.filter((a) => a.buildingId === action.id);
    case "deleteSpace":
      return filesOfItems(itemsWhere((i) => i.spaceId === action.id));
    case "deleteItem":
      return filesOfItems(new Set([action.id]));
    case "deleteWork":
      return state.attachments.filter((a) => a.workId === action.id);
    case "deleteLog":
      return state.attachments.filter((a) => a.logEntryId === action.id);
    case "deleteAttachment":
      return state.attachments.filter((a) => a.id === action.id);
    default:
      return [];
  }
}

function patchById<T extends { id: string }>(list: T[], id: string, patch: NoInfer<Partial<T>>): T[] {
  return list.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry));
}

/**
 * Removes items with their timers and history. Projects and repairs that pointed at
 * a removed item or room keep their place in the list but lose the link.
 */
function withoutItems(state: AppData, itemIds: Set<string>, spaceIds = new Set<string>()): Pick<AppData, "items" | "schedules" | "logs" | "work"> {
  return {
    items: state.items.filter((item) => !itemIds.has(item.id)),
    schedules: state.schedules.filter((schedule) => !itemIds.has(schedule.itemId)),
    logs: state.logs.filter((log) => !itemIds.has(log.itemId)),
    work: state.work.map((w) => {
      const lostSpace = w.spaceId !== null && spaceIds.has(w.spaceId);
      const lostItem = w.itemId !== null && itemIds.has(w.itemId);
      if (!lostSpace && !lostItem) return w;
      return { ...w, spaceId: lostSpace ? null : w.spaceId, itemId: null };
    }),
  };
}

/**
 * What the database does when someone leaves a building. The foreign keys unassign their chores
 * and every date they had or handed away, finished ones included. Then tidy_chore_turns fixes
 * the open dates: one with nobody on it has no giver, and a date is handed off exactly when its
 * person differs from the chore's. Finished dates keep the rest, and who marked them done.
 */
function withoutPerson(state: AppData, buildingId: string, userId: string): Pick<AppData, "people" | "chores" | "choreTurns"> {
  const chores = state.chores.map((c) => (c.buildingId === buildingId && c.assigneeId === userId ? { ...c, assigneeId: null } : c));
  const choreAssignee = new Map(chores.map((c) => [c.id, c.assigneeId]));
  const choreTurns = state.choreTurns.map((t): ChoreTurn => {
    if (t.buildingId !== buildingId) return t;
    const assigneeId = t.assigneeId === userId ? null : t.assigneeId;
    const handedFrom = t.handedFrom === userId ? null : t.handedFrom;
    if (t.doneAt) return { ...t, assigneeId, handedFrom };
    // Checked for every open date, since the chore itself may have lost its person.
    return {
      ...t,
      assigneeId,
      handedFrom: assigneeId === null ? null : handedFrom,
      reassigned: assigneeId !== (choreAssignee.get(t.choreId) ?? null),
    };
  });
  return {
    people: state.people.filter((p) => !(p.buildingId === buildingId && p.userId === userId)),
    chores,
    choreTurns,
  };
}

function withoutContact<T extends { contactIds: string[] }>(list: T[], contactId: string): T[] {
  return list.map((entry) =>
    entry.contactIds.includes(contactId) ? { ...entry, contactIds: entry.contactIds.filter((id) => id !== contactId) } : entry,
  );
}

export function dataReducer(state: AppData, action: DataAction): AppData {
  const next = applyAction(state, action);
  const removed = new Set(attachmentsRemovedBy(state, action).map((a) => a.id));
  return removed.size > 0 ? { ...next, attachments: next.attachments.filter((a) => !removed.has(a.id)) } : next;
}

function applyAction(state: AppData, action: DataAction): AppData {
  switch (action.type) {
    case "selectBuilding":
      return state.buildings.some((b) => b.id === action.id) ? { ...state, currentBuildingId: action.id } : state;

    case "addBuilding":
      return {
        ...state,
        buildings: [...state.buildings, action.building],
        spaces: [...state.spaces, ...action.spaces],
        items: [...state.items, ...action.items],
        schedules: [...state.schedules, ...action.schedules],
        currentBuildingId: action.building.id,
      };
    case "updateBuilding":
      return { ...state, buildings: patchById(state.buildings, action.id, action.patch) };
    case "deleteBuilding": {
      const keep = <T extends { buildingId: string }>(list: T[]) => list.filter((entry) => entry.buildingId !== action.id);
      const itemIds = new Set(state.items.filter((i) => i.buildingId === action.id).map((i) => i.id));
      const buildings = state.buildings.filter((b) => b.id !== action.id);
      return {
        ...state,
        buildings,
        spaces: keep(state.spaces),
        items: keep(state.items),
        schedules: state.schedules.filter((s) => !itemIds.has(s.itemId)),
        logs: keep(state.logs),
        work: keep(state.work),
        chores: keep(state.chores),
        choreTurns: keep(state.choreTurns),
        people: keep(state.people),
        currentBuildingId: state.currentBuildingId === action.id ? (buildings[0]?.id ?? null) : state.currentBuildingId,
      };
    }

    case "addSpace":
      return { ...state, spaces: [...state.spaces, action.space] };
    case "updateSpace":
      return { ...state, spaces: patchById(state.spaces, action.id, action.patch) };
    case "deleteSpace": {
      const itemIds = new Set(state.items.filter((item) => item.spaceId === action.id).map((item) => item.id));
      return {
        ...state,
        spaces: state.spaces.filter((s) => s.id !== action.id),
        ...withoutItems(state, itemIds, new Set([action.id])),
        // Chores in the room stay; they just lose the room.
        chores: state.chores.map((c) => (c.spaceId === action.id ? { ...c, spaceId: null } : c)),
      };
    }

    case "addItems":
      return { ...state, items: [...state.items, ...action.items], schedules: [...state.schedules, ...action.schedules] };
    case "updateItem": {
      const moved = action.patch.spaceId;
      return {
        ...state,
        items: patchById(state.items, action.id, action.patch),
        // Work linked to the item follows it to its new room.
        work: moved ? state.work.map((w) => (w.itemId === action.id ? { ...w, spaceId: moved } : w)) : state.work,
      };
    }
    case "deleteItem":
      return { ...state, ...withoutItems(state, new Set([action.id])) };

    case "addSchedule":
      return { ...state, schedules: [...state.schedules, action.schedule] };
    case "updateSchedule":
      return { ...state, schedules: patchById(state.schedules, action.id, action.patch) };
    case "deleteSchedule":
      return {
        ...state,
        schedules: state.schedules.filter((s) => s.id !== action.id),
        // History stays; it just no longer points at a timer.
        logs: state.logs.map((log) => (log.scheduleId === action.id ? { ...log, scheduleId: null } : log)),
      };
    case "completeSchedules": {
      const byId = new Map(action.completions.map((c) => [c.log.scheduleId, c]));
      return {
        ...state,
        logs: [...state.logs, ...action.completions.map((c) => c.log)],
        schedules: state.schedules.map((s) => {
          const done = byId.get(s.id);
          return done ? { ...s, lastDoneOn: done.lastDoneOn, nextDueOn: done.nextDueOn } : s;
        }),
      };
    }
    case "deleteLog":
      return { ...state, logs: state.logs.filter((log) => log.id !== action.id) };

    case "addContact":
      return { ...state, contacts: [...state.contacts, action.contact] };
    case "updateContact":
      return { ...state, contacts: patchById(state.contacts, action.id, action.patch) };
    case "deleteContact":
      // The work and logs stay; only the tag is removed.
      return {
        ...state,
        contacts: state.contacts.filter((c) => c.id !== action.id),
        logs: withoutContact(state.logs, action.id),
        work: withoutContact(state.work, action.id),
      };

    case "addWork":
      return { ...state, work: [...state.work, action.work] };
    case "updateWork":
      return { ...state, work: patchById(state.work, action.id, action.patch) };
    case "deleteWork":
      return { ...state, work: state.work.filter((w) => w.id !== action.id) };

    case "addAttachment":
      return { ...state, attachments: [...state.attachments, action.attachment] };
    case "updateAttachment":
      return { ...state, attachments: patchById(state.attachments, action.id, action.patch) };
    case "deleteAttachment":
      // Removed by dataReducer through attachmentsRemovedBy.
      return state;

    case "saveChore": {
      // Only the chore shows right away. The dates come from the database, reloaded after the save.
      const exists = state.chores.some((c) => c.id === action.chore.id);
      return { ...state, chores: exists ? patchById(state.chores, action.chore.id, action.chore) : [...state.chores, action.chore] };
    }
    case "deleteChore":
      // Its dates go with it, history included.
      return {
        ...state,
        chores: state.chores.filter((c) => c.id !== action.id),
        choreTurns: state.choreTurns.filter((t) => t.choreId !== action.id),
      };
    case "completeChoreTurn":
      return {
        ...state,
        // Finishing one that's already done changes nothing, as in the database.
        choreTurns: state.choreTurns.map((t) => (t.id === action.id && !t.doneAt ? { ...t, doneAt: action.doneAt, doneBy: action.doneBy } : t)),
      };
    case "reopenChoreTurn":
      return { ...state, choreTurns: patchById(state.choreTurns, action.id, { doneAt: null, doneBy: null }) };
    case "handOffChoreTurn": {
      const chores = new Map(state.chores.map((c) => [c.id, c]));
      return {
        ...state,
        choreTurns: state.choreTurns.map((t) =>
          t.id === action.id ? handOffTurn(t, action.toUserId, chores.get(t.choreId)?.assigneeId ?? null) : t,
        ),
      };
    }

    case "setPersonRole":
      return {
        ...state,
        people: state.people.map((p) => (p.buildingId === action.buildingId && p.userId === action.userId ? { ...p, role: action.role } : p)),
        invites: action.role === "member" ? withoutInvitesBy(state.invites, action.buildingId, action.userId) : state.invites,
      };
    case "removePerson":
      return { ...state, ...withoutPerson(state, action.buildingId, action.userId), invites: withoutInvitesBy(state.invites, action.buildingId, action.userId) };
  }
}

/** Without the invites someone made in a building, as the database does when an owner is made a member or removed. */
function withoutInvitesBy(invites: AppData["invites"], buildingId: string, userId: string): AppData["invites"] {
  return invites && invites.filter((i) => !(i.buildingId === buildingId && i.invitedBy === userId));
}
