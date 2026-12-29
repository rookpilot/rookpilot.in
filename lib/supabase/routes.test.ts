import { describe, expect, it } from "vitest";

import { afterConfirmPath, afterLoginPath, afterSignupPath, authRedirect, invitePath, isInvitePath, safeNextPath, withNext } from "./routes";

describe("authRedirect", () => {
  it("sends signed-out people from private pages to log in, remembering where they were going", () => {
    expect(authRedirect("/app/schedule", "?view=week", false)).toBe("/login?next=%2Fapp%2Fschedule%3Fview%3Dweek");
    expect(authRedirect("/onboarding", "", false)).toBe("/login?next=%2Fonboarding");
    expect(authRedirect("/my-chores", "?view=month", false)).toBe("/login?next=%2Fmy-chores%3Fview%3Dmonth");
  });

  it("sends signed-in people away from log in and sign up", () => {
    expect(authRedirect("/login", "", true)).toBe("/app");
    expect(authRedirect("/signup", "", true)).toBe("/app");
  });

  it("sends signed-in people on to an invite they were logging in for", () => {
    expect(authRedirect("/login", "?next=%2Finvite%2Fabc", true)).toBe("/invite/abc");
    expect(authRedirect("/signup", "?next=%2Finvite%2Fabc", true)).toBe("/invite/abc");
  });

  it("sends signed-in people home for any other next, as before", () => {
    expect(authRedirect("/login", "?next=%2Fapp%2Fschedule", true)).toBe("/app");
    expect(authRedirect("/login", "?next=https%3A%2F%2Fevil.example", true)).toBe("/app");
    expect(authRedirect("/login", "?next=%2F%2Fevil.example%2Finvite%2Fabc", true)).toBe("/app");
  });

  it("lets anyone open a join page, signed in or out", () => {
    expect(authRedirect("/invite/abc", "", false)).toBeNull();
    expect(authRedirect("/invite/abc", "", true)).toBeNull();
  });

  it("starts the site at the app or at sign-up", () => {
    expect(authRedirect("/", "", true)).toBe("/app");
    expect(authRedirect("/", "", false)).toBe("/signup");
  });

  it("lets everything else through", () => {
    expect(authRedirect("/app", "", true)).toBeNull();
    expect(authRedirect("/my-chores", "", true)).toBeNull();
    expect(authRedirect("/my-chores-old", "", false)).toBeNull();
    expect(authRedirect("/login", "", false)).toBeNull();
    expect(authRedirect("/auth/callback", "?code=x", false)).toBeNull();
    expect(authRedirect("/applications", "", false)).toBeNull();
  });
});

describe("safeNextPath", () => {
  it("keeps paths on this site", () => {
    expect(safeNextPath("/app/contacts?id=1", "/app")).toBe("/app/contacts?id=1");
  });

  it("falls back for missing values and other sites", () => {
    expect(safeNextPath(null, "/app")).toBe("/app");
    expect(safeNextPath("https://evil.example", "/app")).toBe("/app");
    expect(safeNextPath("//evil.example", "/app")).toBe("/app");
    expect(safeNextPath("/\\evil.example", "/app")).toBe("/app");
  });
});

describe("where people go after signing up, logging in, or confirming", () => {
  const invite = "/invite/abc_DEF-123";

  it("knows a join page from other paths", () => {
    expect(isInvitePath(invite)).toBe(true);
    expect(isInvitePath(invitePath("a b"))).toBe(true);
    expect(isInvitePath("/invite/")).toBe(false);
    expect(isInvitePath("/invite/abc/def")).toBe(false);
    expect(isInvitePath("/invite/abc?x=1")).toBe(false);
    expect(isInvitePath("/app")).toBe(false);
  });

  it("sends new accounts to set up a building, unless they came from an invite", () => {
    expect(afterSignupPath(null)).toBe("/onboarding");
    expect(afterSignupPath(invite)).toBe(invite);
    // Any other next is ignored, so sign-up without an invite works as before.
    expect(afterSignupPath("/app/schedule")).toBe("/onboarding");
  });

  it("sends people who log in back where they were headed, or home", () => {
    expect(afterLoginPath(null)).toBe("/app");
    expect(afterLoginPath(invite)).toBe(invite);
    expect(afterLoginPath("/app/schedule?view=week")).toBe("/app/schedule?view=week");
  });

  it("never follows an unsafe next", () => {
    for (const next of ["https://evil.example/invite/abc", "//evil.example/invite/abc", "/\\evil.example", "invite/abc", "javascript:alert(1)"]) {
      expect(afterSignupPath(next), next).toBe("/onboarding");
      expect(afterLoginPath(next), next).toBe("/app");
      expect(withNext("/login", next), next).toBe("/login");
    }
  });

  it("keeps next when switching between log in and sign up", () => {
    expect(withNext("/signup", invite)).toBe("/signup?next=%2Finvite%2Fabc_DEF-123");
    expect(withNext("/login", null)).toBe("/login");
  });

  it("sends a newly confirmed account to its open invite, or on as the email's link says", () => {
    expect(afterConfirmPath("/onboarding", "tok")).toBe("/invite/tok");
    expect(afterConfirmPath("/onboarding", null)).toBe("/onboarding");
  });
});
