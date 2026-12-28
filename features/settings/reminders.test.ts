import { describe, expect, it } from "vitest";

import { DEFAULT_REMINDERS, fromRow, isLastMilestone, withMilestone } from "./reminders";

describe("fromRow", () => {
  it("is off with all three reminders when nothing is saved", () => {
    expect(fromRow(null)).toEqual({ emailEnabled: false, milestones: ["7_days", "today", "overdue"] });
  });

  it("reads a saved row, in a fixed order, dropping unknown values", () => {
    expect(fromRow({ email_enabled: true, milestones: ["overdue", "weekly", "7_days"] })).toEqual({
      emailEnabled: true,
      milestones: ["7_days", "overdue"],
    });
  });
});

describe("withMilestone", () => {
  it("turns a reminder off and back on", () => {
    const off = withMilestone(DEFAULT_REMINDERS, "today", false);
    expect(off.milestones).toEqual(["7_days", "overdue"]);
    expect(withMilestone(off, "today", true).milestones).toEqual(["7_days", "today", "overdue"]);
  });

  it("keeps the last reminder on", () => {
    const one = { emailEnabled: true, milestones: ["overdue" as const] };
    expect(withMilestone(one, "overdue", false)).toEqual(one);
    expect(isLastMilestone(one, "overdue")).toBe(true);
    expect(isLastMilestone(DEFAULT_REMINDERS, "overdue")).toBe(false);
  });

  it("doesn't touch the email switch", () => {
    expect(withMilestone({ emailEnabled: true, milestones: ["today"] }, "7_days", true).emailEnabled).toBe(true);
  });
});
