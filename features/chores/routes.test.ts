import { describe, expect, it } from "vitest";

import { myChoresArrival, ownerAppArrival, type Roles } from "./routes";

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
