import { describe, expect, it } from "vitest";

import { describeRepeat, handOffTurn, isValidRepeat, turnStatus, type ChoreTurn } from "./chore";

const turn = (patch: Partial<ChoreTurn> = {}): ChoreTurn => ({
  id: "t1",
  choreId: "c1",
  buildingId: "b1",
  dueOn: "2026-12-28",
  assigneeId: "maya",
  handedFrom: null,
  reassigned: false,
  doneAt: null,
  doneBy: null,
  ...patch,
});

describe("describeRepeat", () => {
  it("says how often in plain words", () => {
    expect(describeRepeat({ kind: "weekly", count: 1, weekdays: [2] })).toBe("Every Tue");
    expect(describeRepeat({ kind: "weekly", count: 2, weekdays: [4, 1] })).toBe("Every 2 weeks on Mon, Thu");
    expect(describeRepeat({ kind: "weekly", count: 1, weekdays: [0, 1, 2, 3, 4, 5, 6] })).toBe("Every day");
    expect(describeRepeat({ kind: "days", count: 3 })).toBe("Every 3 days");
    expect(describeRepeat({ kind: "days", count: 1 })).toBe("Every day");
    expect(describeRepeat({ kind: "monthly", day: 31 })).toBe("Monthly on day 31");
    expect(describeRepeat({ kind: "once" })).toBe("One time");
  });
});

describe("isValidRepeat", () => {
  it("uses the database's limits", () => {
    expect(isValidRepeat({ kind: "days", count: 365 })).toBe(true);
    expect(isValidRepeat({ kind: "days", count: 366 })).toBe(false);
    expect(isValidRepeat({ kind: "days", count: 0 })).toBe(false);
    expect(isValidRepeat({ kind: "days", count: 1.5 })).toBe(false);
    expect(isValidRepeat({ kind: "weekly", count: 52, weekdays: [1] })).toBe(true);
    expect(isValidRepeat({ kind: "weekly", count: 53, weekdays: [1] })).toBe(false);
    expect(isValidRepeat({ kind: "weekly", count: 1, weekdays: [] })).toBe(false);
    expect(isValidRepeat({ kind: "monthly", day: 31 })).toBe(true);
    expect(isValidRepeat({ kind: "monthly", day: 32 })).toBe(false);
  });
});

describe("turnStatus", () => {
  const today = "2026-12-28";
  it("is done, unassigned, overdue, today, or upcoming", () => {
    expect(turnStatus(turn({ doneAt: "2026-12-28T10:00:00Z", dueOn: "2026-12-01" }), today)).toBe("done");
    expect(turnStatus(turn({ assigneeId: null, dueOn: "2026-12-01" }), today)).toBe("unassigned");
    expect(turnStatus(turn({ dueOn: "2026-12-27" }), today)).toBe("overdue");
    expect(turnStatus(turn({ dueOn: today }), today)).toBe("today");
    expect(turnStatus(turn({ dueOn: "2026-12-29" }), today)).toBe("upcoming");
  });
});

describe("handOffTurn", () => {
  it("keeps the first giver through later hand-offs", () => {
    const toLeo = handOffTurn(turn(), "leo", "maya");
    expect(toLeo).toMatchObject({ assigneeId: "leo", handedFrom: "maya", reassigned: true });
    expect(handOffTurn(toLeo, "sam", "maya")).toMatchObject({ assigneeId: "sam", handedFrom: "maya", reassigned: true });
  });

  it("clears the giver when it comes back to them, or is unassigned", () => {
    const toLeo = handOffTurn(turn(), "leo", "maya");
    expect(handOffTurn(toLeo, "maya", "maya")).toMatchObject({ assigneeId: "maya", handedFrom: null, reassigned: false });
    expect(handOffTurn(toLeo, null, "maya")).toMatchObject({ assigneeId: null, handedFrom: null, reassigned: true });
  });

  it("changes nothing for the same person or a finished date", () => {
    const same = turn();
    expect(handOffTurn(same, "maya", "maya")).toBe(same);
    const done = turn({ doneAt: "2026-12-28T10:00:00Z" });
    expect(handOffTurn(done, "leo", "maya")).toBe(done);
  });

  it("is not handed off when it goes to the chore's person, even from someone else", () => {
    expect(handOffTurn(turn({ assigneeId: null }), "maya", "maya")).toMatchObject({ assigneeId: "maya", handedFrom: null, reassigned: false });
  });
});
