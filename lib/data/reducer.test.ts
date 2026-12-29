import { describe, expect, it } from "vitest";

import { daysBetween } from "@/lib/dates";
import { getItemTemplate } from "@/lib/templates/items";

import { buildItems, type IdFactory } from "./builders";
import { dataReducer } from "./reducer";
import { createSampleData } from "./sample-data";

const TODAY = "2026-10-10";

function ids(): IdFactory {
  let n = 0;
  return () => `new-${++n}`;
}

describe("buildItems", () => {
  it("creates one item per unit, numbered, each with its own timers", () => {
    const { items, schedules } = buildItems(
      {
        buildingId: "b",
        spaceId: "s",
        name: "Smoke alarm",
        template: getItemTemplate("smoke_alarm") ?? null,
        count: 2,
        installedOn: null,
        hemisphere: "north",
        today: TODAY,
      },
      ids(),
    );
    expect(items.map((i) => i.name)).toEqual(["Smoke alarm 1", "Smoke alarm 2"]);
    expect(schedules).toHaveLength(6);
    expect(schedules.find((s) => s.title === "Battery")?.nextDueOn).toBe("2027-10-10");
  });

  it("counts from the install date when there is one", () => {
    const { schedules } = buildItems(
      {
        buildingId: "b",
        spaceId: "s",
        name: "Air filter",
        template: getItemTemplate("air_filter") ?? null,
        count: 1,
        installedOn: "2026-09-01",
        hemisphere: "north",
        today: TODAY,
      },
      ids(),
    );
    expect(schedules[0].nextDueOn).toBe("2026-12-01");
  });

  it("gives custom items no timers", () => {
    const { schedules } = buildItems(
      { buildingId: "b", spaceId: "s", name: "Attic fan", template: null, count: 1, installedOn: null, hemisphere: "north", today: TODAY },
      ids(),
    );
    expect(schedules).toEqual([]);
  });
});

describe("sample data", () => {
  it("matches the doc's example house: 26 items and 36 timers", () => {
    const data = createSampleData(TODAY);
    expect(data.items.filter((i) => i.buildingId === "elm")).toHaveLength(26);
    const elmItemIds = new Set(data.items.filter((i) => i.buildingId === "elm").map((i) => i.id));
    expect(data.schedules.filter((s) => elmItemIds.has(s.itemId))).toHaveLength(36);
  });

  it("tags only real contacts and links the house's work to its rooms", () => {
    const data = createSampleData(TODAY);
    const contactIds = new Set(data.contacts.map((c) => c.id));
    const tags = [...data.logs, ...data.work].flatMap((entry) => entry.contactIds);
    expect(tags.length).toBeGreaterThan(0);
    expect(tags.every((id) => contactIds.has(id))).toBe(true);
    expect(data.work.every((w) => w.spaceId !== null)).toBe(true);
  });

  it("logs each recent completion once", () => {
    const data = createSampleData(TODAY);
    expect(data.logs.length).toBeGreaterThan(20);
    expect(data.logs.every((log) => log.doneOn <= TODAY)).toBe(true);
    expect(new Set(data.logs.map((log) => log.scheduleId)).size).toBe(data.logs.length);
  });

  it("has unique ids and a mix of overdue and upcoming timers", () => {
    const data = createSampleData(TODAY);
    const allIds = [...data.spaces, ...data.items, ...data.schedules].map((e) => e.id);
    expect(new Set(allIds).size).toBe(allIds.length);
    expect(data.schedules.some((s) => s.nextDueOn < TODAY)).toBe(true);
    expect(data.schedules.some((s) => s.nextDueOn > TODAY)).toBe(true);
  });

  it("keeps overdue sample timers no more than about a month late", () => {
    const data = createSampleData(TODAY);
    const latest = data.schedules.map((s) => daysBetween(s.nextDueOn, TODAY)).reduce((a, b) => Math.max(a, b), 0);
    expect(latest).toBeLessThanOrEqual(35);
  });
});

describe("dataReducer", () => {
  it("deletes a room's items and their timers along with the room", () => {
    const data = createSampleData(TODAY);
    const kitchen = data.spaces.find((s) => s.buildingId === "elm" && s.kind === "kitchen")!;
    const kitchenItemIds = new Set(data.items.filter((i) => i.spaceId === kitchen.id).map((i) => i.id));

    const next = dataReducer(data, { type: "deleteSpace", id: kitchen.id });
    expect(next.spaces.some((s) => s.id === kitchen.id)).toBe(false);
    expect(next.items.some((i) => kitchenItemIds.has(i.id))).toBe(false);
    expect(next.schedules.some((s) => kitchenItemIds.has(s.itemId))).toBe(false);
  });

  it("keeps work in a deleted room but unlinks it", () => {
    const data = createSampleData(TODAY);
    const garage = data.work.find((w) => w.id === "work-garage-door")!;
    const next = dataReducer(data, { type: "deleteSpace", id: garage.spaceId! });
    expect(next.work.find((w) => w.id === garage.id)).toMatchObject({ spaceId: null, itemId: null });
  });

  it("deletes an item's timers and history along with the item", () => {
    const data = createSampleData(TODAY);
    const item = data.items[0];
    expect(data.logs.some((log) => log.itemId === item.id)).toBe(true);
    const next = dataReducer(data, { type: "deleteItem", id: item.id });
    expect(next.schedules.some((s) => s.itemId === item.id)).toBe(false);
    expect(next.logs.some((log) => log.itemId === item.id)).toBe(false);
  });

  it("moves linked work with an item to its new room", () => {
    const data = createSampleData(TODAY);
    const garage = data.work.find((w) => w.id === "work-garage-door")!;
    const kitchen = data.spaces.find((s) => s.buildingId === "elm" && s.kind === "kitchen")!;
    const next = dataReducer(data, { type: "updateItem", id: garage.itemId!, patch: { spaceId: kitchen.id } });
    expect(next.work.find((w) => w.id === garage.id)?.spaceId).toBe(kitchen.id);
  });

  it("keeps history when a timer is deleted", () => {
    const data = createSampleData(TODAY);
    const log = data.logs[0];
    const next = dataReducer(data, { type: "deleteSchedule", id: log.scheduleId! });
    expect(next.logs.find((l) => l.id === log.id)?.scheduleId).toBeNull();
  });

  it("logs a completion and moves the timer in one step", () => {
    const data = createSampleData(TODAY);
    const schedule = data.schedules[0];
    const item = data.items.find((i) => i.id === schedule.itemId)!;
    const next = dataReducer(data, {
      type: "completeSchedules",
      completions: [
        {
          log: { id: "done-1", buildingId: "elm", itemId: item.id, scheduleId: schedule.id, title: schedule.title, doneOn: TODAY, note: "", cost: 6, contactIds: [] },
          lastDoneOn: TODAY,
          nextDueOn: "2027-01-10",
        },
      ],
    });
    expect(next.logs.at(-1)?.id).toBe("done-1");
    expect(next.schedules[0]).toMatchObject({ lastDoneOn: TODAY, nextDueOn: "2027-01-10" });
  });

  it("removes a deleted contact's tags but keeps the work", () => {
    const data = createSampleData(TODAY);
    const next = dataReducer(data, { type: "deleteContact", id: "contact-dana" });
    expect(next.contacts.some((c) => c.id === "contact-dana")).toBe(false);
    expect(next.work).toHaveLength(data.work.length);
    expect([...next.work, ...next.logs].some((entry) => entry.contactIds.includes("contact-dana"))).toBe(false);
  });

  it("deletes a building with everything in it and selects another", () => {
    const data = createSampleData(TODAY);
    const next = dataReducer(data, { type: "deleteBuilding", id: "elm" });
    expect(next.currentBuildingId).toBe("pearl");
    for (const list of [next.spaces, next.items, next.logs, next.work]) {
      expect(list.some((entry) => entry.buildingId === "elm")).toBe(false);
    }
    const itemIds = new Set(next.items.map((i) => i.id));
    expect(next.schedules.every((s) => itemIds.has(s.itemId))).toBe(true);
    expect(next.contacts).toHaveLength(data.contacts.length);

    expect(dataReducer(next, { type: "deleteBuilding", id: "pearl" }).currentBuildingId).toBeNull();
  });

  it("selects a newly added building and ignores unknown ids", () => {
    const data = createSampleData(TODAY);
    expect(dataReducer(data, { type: "selectBuilding", id: "missing" }).currentBuildingId).toBe("elm");
    expect(dataReducer(data, { type: "selectBuilding", id: "pearl" }).currentBuildingId).toBe("pearl");
  });
});

describe("chores", () => {
  const data = () => createSampleData(TODAY);
  const turn = (state: ReturnType<typeof data>, id: string) => state.choreTurns.find((t) => t.id === id)!;

  it("shows a saved chore right away and leaves its dates to the database", () => {
    const state = data();
    const chore = { ...state.chores[0], id: "chore-new", title: "Mop" };
    const next = dataReducer(state, { type: "saveChore", chore, today: TODAY });
    expect(next.chores.find((c) => c.id === "chore-new")?.title).toBe("Mop");
    expect(next.choreTurns).toEqual(state.choreTurns);
    const edited = dataReducer(next, { type: "saveChore", chore: { ...chore, title: "Mop floors" }, today: TODAY });
    expect(edited.chores.filter((c) => c.id === "chore-new").map((c) => c.title)).toEqual(["Mop floors"]);
  });

  it("finishes and reopens a date, and finishing twice changes nothing", () => {
    const done = dataReducer(data(), { type: "completeChoreTurn", id: "turn-trash-today", doneAt: "2026-10-10T09:00:00Z", doneBy: "person-alex" });
    expect(turn(done, "turn-trash-today")).toMatchObject({ doneAt: "2026-10-10T09:00:00Z", doneBy: "person-alex" });
    const again = dataReducer(done, { type: "completeChoreTurn", id: "turn-trash-today", doneAt: "2026-10-10T11:00:00Z", doneBy: "person-maya" });
    expect(turn(again, "turn-trash-today").doneBy).toBe("person-alex");
    expect(turn(dataReducer(again, { type: "reopenChoreTurn", id: "turn-trash-today" }), "turn-trash-today")).toMatchObject({ doneAt: null, doneBy: null });
  });

  it("hands one date off with the database's rules", () => {
    const toAlex = dataReducer(data(), { type: "handOffChoreTurn", id: "turn-trash-next", toUserId: "person-alex" });
    expect(turn(toAlex, "turn-trash-next")).toMatchObject({ assigneeId: "person-alex", handedFrom: "person-maya", reassigned: true });
    expect(turn(toAlex, "turn-trash-today").assigneeId).toBe("person-maya");
    const back = dataReducer(toAlex, { type: "handOffChoreTurn", id: "turn-trash-next", toUserId: "person-maya" });
    expect(turn(back, "turn-trash-next")).toMatchObject({ assigneeId: "person-maya", handedFrom: null, reassigned: false });
    const nobody = dataReducer(toAlex, { type: "handOffChoreTurn", id: "turn-trash-next", toUserId: null });
    expect(turn(nobody, "turn-trash-next")).toMatchObject({ assigneeId: null, handedFrom: null, reassigned: true });
  });

  it("deletes a chore with its dates", () => {
    const next = dataReducer(data(), { type: "deleteChore", id: "chore-trash" });
    expect(next.chores.some((c) => c.id === "chore-trash")).toBe(false);
    expect(next.choreTurns.some((t) => t.choreId === "chore-trash")).toBe(false);
  });

  it("keeps a chore when its room is deleted, without the room", () => {
    const state = data();
    const room = state.chores.find((c) => c.id === "chore-trash")!.spaceId!;
    const next = dataReducer(state, { type: "deleteSpace", id: room });
    expect(next.chores.find((c) => c.id === "chore-trash")?.spaceId).toBeNull();
  });

  it("removes a deleted building's chores, dates, and people", () => {
    const next = dataReducer(data(), { type: "deleteBuilding", id: "elm" });
    expect([next.chores.length, next.choreTurns.length, next.people.length]).toEqual([0, 0, 0]);
  });
});

describe("people", () => {
  const data = () => createSampleData(TODAY);
  const turn = (state: ReturnType<typeof data>, id: string) => state.choreTurns.find((t) => t.id === id)!;
  const remove = (state: ReturnType<typeof data>, userId: string) => dataReducer(state, { type: "removePerson", buildingId: "elm", userId });

  it("changes someone's role in that building only", () => {
    const next = dataReducer(data(), { type: "setPersonRole", buildingId: "elm", userId: "person-maya", role: "owner" });
    expect(next.people.find((p) => p.userId === "person-maya")?.role).toBe("owner");
    const elsewhere = dataReducer(data(), { type: "setPersonRole", buildingId: "pearl", userId: "person-maya", role: "owner" });
    expect(elsewhere.people.find((p) => p.userId === "person-maya")?.role).toBe("member");
  });

  it("drops the invites of an owner made a member or removed there, as the database does", () => {
    const invite = (id: string, buildingId: string, invitedBy: string) => ({
      id,
      buildingId,
      invitedBy,
      email: `${id}@example.com`,
      role: "member" as const,
      token: id,
      createdAt: TODAY,
      expiresAt: "2026-10-17T00:00:00Z",
      emailedAt: null,
    });
    const state = { ...data(), invites: [invite("a", "elm", "person-alex"), invite("b", "elm", "person-maya"), invite("c", "pearl", "person-maya")] };
    const demoted = dataReducer(state, { type: "setPersonRole", buildingId: "elm", userId: "person-maya", role: "member" });
    expect(demoted.invites?.map((i) => i.id)).toEqual(["a", "c"]);
    const promoted = dataReducer(state, { type: "setPersonRole", buildingId: "elm", userId: "person-maya", role: "owner" });
    expect(promoted.invites?.map((i) => i.id)).toEqual(["a", "b", "c"]);
    expect(remove(state, "person-maya").invites?.map((i) => i.id)).toEqual(["a", "c"]);
    expect(remove({ ...state, invites: null }, "person-maya").invites).toBeNull();
  });

  it("removes someone and unassigns their chore and every date they had, finished ones too", () => {
    const next = remove(data(), "person-maya");
    expect(next.people.map((p) => p.userId)).toEqual(["person-alex"]);
    expect(next.chores.find((c) => c.id === "chore-trash")?.assigneeId).toBeNull();
    expect(turn(next, "turn-trash-today")).toMatchObject({ assigneeId: null, handedFrom: null, reassigned: false });
    // Finished dates stay, with when they were done and by whom.
    const before = turn(data(), "turn-trash-past");
    expect(turn(next, "turn-trash-past")).toEqual({ ...before, assigneeId: null });
  });

  it("keeps a date they handed away with its new person, without a giver", () => {
    const handed = dataReducer(data(), { type: "handOffChoreTurn", id: "turn-trash-next", toUserId: "person-alex" });
    expect(turn(remove(handed, "person-maya"), "turn-trash-next")).toMatchObject({ assigneeId: "person-alex", handedFrom: null, reassigned: true });
  });

  it("unassigns a date handed to them, and clears its giver", () => {
    const handed = dataReducer(data(), { type: "handOffChoreTurn", id: "turn-trash-next", toUserId: "person-alex" });
    const next = remove(handed, "person-alex");
    expect(turn(next, "turn-trash-next")).toMatchObject({ assigneeId: null, handedFrom: null, reassigned: true });
    // Maya's other dates and her chore are untouched.
    expect(next.chores.find((c) => c.id === "chore-trash")?.assigneeId).toBe("person-maya");
    expect(turn(next, "turn-trash-today")).toEqual(turn(handed, "turn-trash-today"));
  });

  it("stops counting a date as handed off once its chore has nobody either", () => {
    const unassigned = dataReducer(data(), { type: "handOffChoreTurn", id: "turn-trash-today", toUserId: null });
    expect(turn(unassigned, "turn-trash-today").reassigned).toBe(true);
    expect(turn(remove(unassigned, "person-maya"), "turn-trash-today")).toMatchObject({ assigneeId: null, reassigned: false });
  });
});
