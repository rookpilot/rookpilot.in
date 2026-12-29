import { describe, expect, it } from "vitest";

import { createSampleData } from "@/lib/data/sample-data";

import { groupTurns, personName, selectChoreEvents, selectOverdueChores, selectPeople, selectTurns, whoLabel } from "./events";

const TODAY = "2026-12-28";

describe("chore selectors", () => {
  it("puts the signed-in person first and calls them You", () => {
    const data = createSampleData(TODAY);
    expect(selectPeople(data, "elm").map((p) => p.name)).toEqual(["Alex", "Maya"]);
    expect(personName(data, "elm", "person-alex")).toBe("You");
    expect(personName(data, "elm", "person-maya")).toBe("Maya");
    expect(personName(data, "elm", null)).toBe("Unassigned");
  });

  it("filters dates by person, or by nobody", () => {
    const data = createSampleData(TODAY);
    expect(selectTurns(data, "elm", "person-maya").map((e) => e.turn.id)).toEqual(["turn-trash-past", "turn-trash-today", "turn-trash-next"]);
    expect(selectTurns(data, "elm", "none").map((e) => e.turn.id)).toEqual(["turn-bulb"]);
    expect(selectTurns(data, "pearl")).toEqual([]);
  });

  it("groups open dates as Overdue, Today, Next 7 days, and Later, up to 4 weeks", () => {
    const data = createSampleData(TODAY);
    const late = { ...data.choreTurns[1], id: "late", dueOn: "2026-12-20" };
    const far = { ...data.choreTurns[1], id: "far", dueOn: "2027-01-20" };
    const tooFar = { ...data.choreTurns[1], id: "too-far", dueOn: "2027-02-20" };
    data.choreTurns.push(late, far, tooFar);
    const groups = groupTurns(selectTurns(data, "elm"), TODAY);
    expect(groups.map((g) => [g.label, g.entries.map((e) => e.turn.id)])).toEqual([
      ["Overdue", ["late"]],
      ["Today", ["turn-trash-today"]],
      ["Next 7 days", ["turn-bulb", "turn-trash-next"]],
      ["Later", ["far"]],
    ]);
    expect(selectOverdueChores(data, "elm")).toBe(1);
  });

  it("names a handed-off date with both people, and says the status for screen readers", () => {
    const data = createSampleData(TODAY);
    const handed = { ...data.choreTurns[2], assigneeId: "person-alex", handedFrom: "person-maya", reassigned: true };
    expect(whoLabel(data, handed)).toBe("Maya → You");
    const events = selectChoreEvents(data, "elm", "all", TODAY, TODAY).get(TODAY)!;
    expect(events[0]).toMatchObject({ type: "chore", label: "Take out trash · Maya", status: "today" });
    expect(events[0].type === "chore" && events[0].ariaLabel).toBe("Take out trash, Maya, due today. Open details");
  });

  it("names nobody on a finished date whose person has left, but still on open unassigned ones", () => {
    const data = createSampleData(TODAY);
    // turn-trash-past is done by Maya, seven days ago. Removing her leaves it with nobody on it.
    const past = data.choreTurns.find((t) => t.id === "turn-trash-past")!;
    past.assigneeId = null;
    const event = (id: string, from: string) => selectChoreEvents(data, "elm", "all", from, TODAY).get(from)?.find((e) => e.key === id);
    const done = event("turn-trash-past", past.dueOn)!;
    if (done.type !== "chore") throw new Error("Expected a chore");
    expect(done.label).toBe("Take out trash");
    expect(done.ariaLabel).toBe("Take out trash, done. Open details");

    const open = { ...past, id: "open-nobody", doneAt: null, doneBy: null };
    data.choreTurns.push(open);
    expect(event("open-nobody", past.dueOn)!.label).toBe("Take out trash · Unassigned");
  });
});

