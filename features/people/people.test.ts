import { describe, expect, it } from "vitest";

import { createSampleData } from "@/lib/data/sample-data";
import type { AppData } from "@/lib/data/types";
import type { ChoreTurn } from "@/lib/domain/chore";

import { hasUnfinishedChores, isOnlyOwner, selectPeopleRows, selectPersonLoad } from "./people";

const TODAY = "2026-10-10";

const turn = (id: string, dueOn: string, patch: Partial<ChoreTurn> = {}): ChoreTurn => ({
  id,
  choreId: "chore-trash",
  buildingId: "elm",
  dueOn,
  assigneeId: "person-maya",
  handedFrom: null,
  reassigned: false,
  doneAt: null,
  doneBy: null,
  ...patch,
});

/** Elm Street with Alex (owner, signed in), Maya and two more members, and Maya's dates around today. */
function data(): AppData {
  const base = createSampleData(TODAY);
  return {
    ...base,
    people: [
      ...base.people,
      { buildingId: "elm", userId: "person-zoe", name: "Zoe", role: "member" },
      { buildingId: "elm", userId: "person-ben", name: "Ben", role: "member" },
      { buildingId: "pearl", userId: "person-ana", name: "Ana", role: "owner" },
    ],
    emails: { "person-alex": "alex@example.com", "person-maya": "maya@example.com" },
    invites: [],
    choreTurns: [
      turn("late-2", "2026-10-08"),
      turn("late-1", "2026-10-09"),
      turn("late-done", "2026-10-07", { doneAt: "2026-10-07T10:00:00Z", doneBy: "person-maya" }),
      turn("today", TODAY),
      turn("in-7", "2026-10-17"),
      turn("in-8", "2026-10-18"),
      turn("soon-done", "2026-10-12", { doneAt: "2026-10-09T10:00:00Z", doneBy: "person-maya" }),
      turn("someone-else", "2026-10-11", { assigneeId: "person-zoe" }),
    ],
  };
}

describe("selectPersonLoad", () => {
  it("counts open dates only: overdue before today, and today through 7 days out", () => {
    const load = selectPersonLoad(data(), "elm", "person-maya");
    expect(load.overdue.map((e) => e.turn.id)).toEqual(["late-2", "late-1"]);
    expect(load.soon.map((e) => e.turn.id)).toEqual(["today", "in-7"]);
  });

  it("only counts the person's own dates in that building", () => {
    expect(selectPersonLoad(data(), "elm", "person-zoe").soon.map((e) => e.turn.id)).toEqual(["someone-else"]);
    expect(selectPersonLoad(data(), "pearl", "person-maya")).toEqual({ overdue: [], soon: [] });
  });
});

describe("selectPeopleRows", () => {
  it("splits owners and members, with you first and the rest A–Z, and their counts and emails", () => {
    const { owners, members } = selectPeopleRows(data(), "elm");
    expect(owners.map((r) => [r.person.name, r.isYou, r.email])).toEqual([["Alex", true, "alex@example.com"]]);
    expect(members.map((r) => r.person.name)).toEqual(["Ben", "Maya", "Zoe"]);
    expect(members.find((r) => r.person.name === "Maya")).toMatchObject({ overdue: 2, soon: 2, email: "maya@example.com" });
    // Emails that couldn't be loaded are left out, not guessed.
    expect(members.find((r) => r.person.name === "Ben")).toMatchObject({ overdue: 0, soon: 0, email: null });
  });

  it("puts you first among members too", () => {
    const { members } = selectPeopleRows({ ...data(), userId: "person-zoe" }, "elm");
    expect(members.map((r) => r.person.name)).toEqual(["Zoe", "Ben", "Maya"]);
  });
});

describe("isOnlyOwner and hasUnfinishedChores", () => {
  it("knows the building's only owner", () => {
    expect(isOnlyOwner(data(), "elm", "person-alex")).toBe(true);
    expect(isOnlyOwner(data(), "elm", "person-maya")).toBe(false);
    const two = data();
    two.people = two.people.map((p) => (p.userId === "person-maya" ? { ...p, role: "owner" } : p));
    expect(isOnlyOwner(two, "elm", "person-alex")).toBe(false);
  });

  it("counts a chore or an open date as unfinished, but not finished dates", () => {
    expect(hasUnfinishedChores(data(), "elm", "person-zoe")).toBe(true);
    expect(hasUnfinishedChores(data(), "elm", "person-ben")).toBe(false);
    const onlyDone = { ...data(), chores: [], choreTurns: [turn("done", "2026-10-07", { doneAt: "2026-10-07T10:00:00Z" })] };
    expect(hasUnfinishedChores(onlyDone, "elm", "person-maya")).toBe(false);
  });
});
