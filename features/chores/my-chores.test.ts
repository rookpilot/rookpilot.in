import { describe, expect, it } from "vitest";

import { fixture, LEO, MAYA, TODAY, turn } from "./my-chores.fixture";
import { dueLabel, groupNow, handOffChoices, nameIn, nextUp, selectMyEvents, selectMyTurns } from "./my-chores";

const ids = (entries: { turn: { id: string } }[]) => entries.map((e) => e.turn.id);

describe("groupNow", () => {
  it("puts each missed date on its own card, oldest first, then today's", () => {
    const now = groupNow(selectMyTurns(fixture()), TODAY);
    expect(ids(now.overdue)).toEqual(["trash-8", "trash-9"]);
    expect(ids(now.today)).toEqual(["trash-10", "plants-10"]);
    expect(now.left).toBe(4);
  });

  it("keeps a date finished today, for Undo, but drops ones finished before", () => {
    const data = fixture();
    data.turns = [
      turn("done-today", "trash", "2026-12-09", { doneAt: new Date(2026, 11, 10, 9).toISOString(), doneBy: LEO }),
      turn("done-before", "trash", "2026-12-08", { doneAt: new Date(2026, 11, 8, 9).toISOString(), doneBy: LEO }),
    ];
    const now = groupNow(selectMyTurns(data), TODAY);
    expect(ids(now.overdue)).toEqual(["done-today"]);
    expect(now.left).toBe(0);
  });

  it("is empty when nothing is due, and the next date is up next", () => {
    const data = fixture();
    data.turns = data.turns.filter((t) => t.dueOn > TODAY);
    const turns = selectMyTurns(data);
    expect(groupNow(turns, TODAY)).toEqual({ overdue: [], today: [], left: 0 });
    expect(nextUp(turns, TODAY)?.turn.id).toBe("trash-12");
  });
});

describe("selectMyTurns", () => {
  it("leaves out dates that are someone else's, like one just handed off", () => {
    const data = fixture();
    data.turns[0] = { ...data.turns[0], assigneeId: MAYA };
    expect(ids(selectMyTurns(data))).not.toContain("trash-8");
  });

  it("fills in the room name", () => {
    expect(selectMyTurns(fixture()).find((e) => e.turn.id === "trash-10")?.room).toBe("Garage");
  });
});

describe("selectMyEvents", () => {
  it("labels chips with the chore alone, since they're all the person's own", () => {
    const events = selectMyEvents(selectMyTurns(fixture()), TODAY, "2026-12-09", "2026-12-12");
    expect([...events.keys()]).toEqual(["2026-12-09", TODAY, "2026-12-12"]);
    expect(events.get("2026-12-09")?.[0]).toMatchObject({ type: "chore", label: "Take out trash", status: "overdue" });
  });
});

describe("labels", () => {
  it("describes when a date is due", () => {
    expect(dueLabel(turn("a", "trash", TODAY), TODAY)).toBe("Today");
    expect(dueLabel(turn("a", "trash", "2026-12-08"), TODAY)).toBe("Overdue · Tue, Dec 8");
    expect(dueLabel(turn("a", "trash", "2026-12-08", { doneAt: "2026-12-08T10:00:00Z" }), TODAY)).toBe("Done");
  });

  it("offers everyone else in the building for a hand-off, and names who handed one over", () => {
    expect(handOffChoices(fixture(), "house").map((p) => p.name)).toEqual(["Maya"]);
    expect(nameIn(fixture(), "house", MAYA)).toBe("Maya");
    expect(nameIn(fixture(), "house", "stranger")).toBe("Someone");
  });
});
