import { describe, expect, it } from "vitest";

import type { InviteDetails } from "./api";
import { afterJoinPath, inviteHeadline, joinView, type DetailsLoad, type Viewer } from "./join";

const details: InviteDetails = {
  buildingName: "Maple House",
  inviterName: "Alex",
  email: "nia@example.com",
  role: "member",
  expired: false,
  joinedAs: null,
};
const ready = (patch: Partial<InviteDetails> = {}): DetailsLoad => ({ status: "ready", details: { ...details, ...patch } });
const signedIn = (email: string): Viewer => ({ status: "signed-in", email });
const signedOut: Viewer = { status: "signed-out" };

describe("joinView", () => {
  it("waits until both the invite and the session are known", () => {
    expect(joinView({ status: "loading" }, signedOut).kind).toBe("loading");
    expect(joinView(ready(), { status: "loading" }).kind).toBe("loading");
  });

  it("offers a retry when loading failed, instead of calling the invite invalid", () => {
    expect(joinView({ status: "failed" }, signedOut).kind).toBe("failed");
  });

  it("says the link doesn't work for an unknown, cancelled or used token", () => {
    expect(joinView({ status: "ready", details: null }, signedOut).kind).toBe("gone");
    expect(joinView({ status: "ready", details: null }, signedIn("nia@example.com")).kind).toBe("gone");
  });

  it("says an expired invite expired, signed in or out", () => {
    expect(joinView(ready({ expired: true }), signedOut).kind).toBe("expired");
    expect(joinView(ready({ expired: true }), signedIn("nia@example.com")).kind).toBe("expired");
  });

  it("asks someone signed out to create an account or log in", () => {
    expect(joinView(ready(), signedOut)).toEqual({ kind: "signed-out", details });
  });

  it("offers Join to the invited email, ignoring case", () => {
    expect(joinView(ready(), signedIn("Nia@Example.com"))).toEqual({ kind: "can-join", details, signedInAs: "Nia@Example.com" });
  });

  it("tells someone with another email which one the invite is for", () => {
    expect(joinView(ready(), signedIn("sam@example.com"))).toEqual({ kind: "wrong-email", details, signedInAs: "sam@example.com" });
  });

  it("links someone already in the building to the right place, even if the invite expired", () => {
    expect(joinView(ready({ joinedAs: "owner", expired: true }), signedIn("nia@example.com"))).toMatchObject({ kind: "already-joined", role: "owner" });
  });
});

describe("after joining", () => {
  it("sends members to their chores and owners to the app", () => {
    expect(afterJoinPath("member")).toBe("/my-chores");
    expect(afterJoinPath("owner")).toBe("/app");
  });
});

describe("inviteHeadline", () => {
  it("names who invited them, when they have a name", () => {
    expect(inviteHeadline(details)).toBe("Alex invited you to Maple House");
    expect(inviteHeadline({ ...details, inviterName: null })).toBe("You're invited to Maple House");
  });
});
