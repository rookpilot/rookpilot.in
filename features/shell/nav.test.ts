import { describe, expect, it } from "vitest";

import { PEOPLE_PATH } from "@/features/people/routes";

import { NAV_GROUPS } from "./nav";

describe("the sidebar", () => {
  it("lists People first under Account, at the same address", () => {
    const labels = (group: string) => NAV_GROUPS.find((g) => g.label === group)?.items.map((item) => item.label);
    expect(NAV_GROUPS.map((g) => g.label)).toEqual(["Building", "Work", "Account"]);
    expect(labels("Building")).toEqual(["Home", "Schedule", "Chores", "Building", "History"]);
    expect(labels("Account")).toEqual(["People", "Pros", "Settings"]);
    expect(NAV_GROUPS.flatMap((g) => g.items).find((item) => item.label === "People")?.href).toBe(PEOPLE_PATH);
    expect(PEOPLE_PATH).toBe("/app/people");
  });

  it("gives the command menu the same order", () => {
    // The command menu lists NAV_GROUPS' items in order, so People comes right after Repairs.
    const all = NAV_GROUPS.flatMap((g) => g.items).map((item) => item.label);
    expect(all.slice(all.indexOf("Repairs"))).toEqual(["Repairs", "People", "Pros", "Settings"]);
  });
});
