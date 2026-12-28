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
});
