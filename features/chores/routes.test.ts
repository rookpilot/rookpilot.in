import { describe, expect, it } from "vitest";

import { choresForHref, choresHrefWith, myChoresArrival, ownerAppArrival, readChoresParams, urlAddDialog, type Roles } from "./routes";

const ready = (ownsBuilding: boolean, memberSomewhere: boolean): Roles => ({ status: "ready", ownsBuilding, memberSomewhere });

describe("ownerAppArrival", () => {
  it("keeps owners in the owner app, whether or not they're also a member somewhere", () => {
    expect(ownerAppArrival(ready(true, false))).toEqual({ show: true });
    expect(ownerAppArrival(ready(true, true))).toEqual({ show: true });
  });

  it("sends someone who is only a member to their chores, without showing the owner app", () => {
    expect(ownerAppArrival(ready(false, true))).toEqual({ show: false, redirect: "/my-chores" });
  });

  it("shows someone in no building the owner app, which asks them to add one", () => {
    expect(ownerAppArrival(ready(false, false))).toEqual({ show: true });
  });

  it("waits while loading, and treats a failed load as unknown rather than owning nothing", () => {
    expect(ownerAppArrival({ status: "loading" })).toEqual({ show: false });
    expect(ownerAppArrival({ status: "failed" })).toEqual({ show: true });
  });
});

describe("myChoresArrival", () => {
  it("shows the page to anyone who is a member somewhere", () => {
    expect(myChoresArrival(ready(false, true))).toEqual({ show: true });
    expect(myChoresArrival(ready(true, true))).toEqual({ show: true });
  });

  it("sends an owner who isn't a member anywhere to the Chores tab, and anyone else to the app", () => {
    expect(myChoresArrival(ready(true, false))).toEqual({ show: false, redirect: "/app/chores" });
    expect(myChoresArrival(ready(false, false))).toEqual({ show: false, redirect: "/app" });
  });

  it("waits while loading, and stays on a failed load to show its retry", () => {
    expect(myChoresArrival({ status: "loading" })).toEqual({ show: false });
    expect(myChoresArrival({ status: "failed" })).toEqual({ show: true });
  });

  it("never sends someone back and forth", () => {
    for (const owns of [true, false]) {
      for (const member of [true, false]) {
        const toMine = ownerAppArrival(ready(owns, member));
        const fromMine = myChoresArrival(ready(owns, member));
        expect("redirect" in toMine && "redirect" in fromMine).toBe(false);
      }
    }
  });
});

describe("the Chores tab's URL for one person", () => {
  const people = [
    { buildingId: "elm", userId: "maya", name: "Maya", role: "member" as const },
    { buildingId: "elm", userId: "alex", name: "Alex", role: "owner" as const },
  ];
  const read = (query: string) => readChoresParams(new URLSearchParams(query), people);

  it("links to one person's dates, with or without the add dialog", () => {
    expect(choresForHref("maya")).toBe("/app/chores?person=maya");
    expect(choresForHref("maya", { add: true })).toBe("/app/chores?person=maya&add=1");
  });

  it("reads the person and the add dialog back", () => {
    expect(read("person=maya")).toEqual({ filter: "maya", adding: false, addFor: "maya" });
    expect(read("person=maya&add=1")).toEqual({ filter: "maya", adding: true, addFor: "maya" });
    expect(read("person=none")).toEqual({ filter: "none", adding: false, addFor: null });
    expect(read("")).toEqual({ filter: "all", adding: false, addFor: null });
  });

  it("ignores someone who isn't in the building", () => {
    expect(read("person=stranger&add=1")).toEqual({ filter: "all", adding: true, addFor: null });
  });

  it("changes the filter or closes the add dialog, keeping the rest of the URL", () => {
    const params = new URLSearchParams("view=week&date=2026-12-10&person=maya&add=1");
    expect(choresHrefWith(params, { adding: false })).toBe("/app/chores?view=week&date=2026-12-10&person=maya");
    expect(choresHrefWith(params, { filter: "alex" })).toBe("/app/chores?view=week&date=2026-12-10&person=alex&add=1");
    expect(choresHrefWith(new URLSearchParams("person=maya"), { filter: "all" })).toBe("/app/chores");
  });
});

describe("urlAddDialog", () => {
  const link = "person=maya&add=1";

  it("opens, stays shut once closed while the URL catches up, then opens again for the same link", () => {
    // Following the link opens it.
    expect(urlAddDialog(true, link, null)).toEqual({ open: true, closedAt: null });
    // Closed: remembered, so it doesn't flash open before &add=1 is gone.
    expect(urlAddDialog(true, link, link)).toEqual({ open: false, closedAt: link });
    // The URL caught up: forgotten.
    expect(urlAddDialog(false, "person=maya", link)).toEqual({ open: false, closedAt: null });
    // The same link again opens it.
    expect(urlAddDialog(true, link, null)).toEqual({ open: true, closedAt: null });
  });

  it("opens for a different link even before the last close was forgotten", () => {
    expect(urlAddDialog(true, "person=leo&add=1", link)).toEqual({ open: true, closedAt: link });
  });
});

