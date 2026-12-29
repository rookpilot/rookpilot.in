import { describe, expect, it } from "vitest";

import {
  daysLeft,
  describeEmailed,
  describeLinkLife,
  inviteErrorKey,
  inviteErrorMessage,
  inviteLink,
  isValidEmail,
  normalizeEmail,
  sameEmail,
  selectInvites,
  tokenFromInvitePath,
  type Invite,
} from "./invites";

describe("email checks", () => {
  it("accepts ordinary addresses, with spaces around them", () => {
    expect(isValidEmail("ana@example.com")).toBe(true);
    expect(isValidEmail("  Ana.Lopez+home@mail.example.co.uk ")).toBe(true);
  });

  it("refuses what isn't an email", () => {
    for (const value of ["", "   ", "ana", "ana@", "@example.com", "ana@example", "ana lopez@example.com", "ana@@example.com"]) {
      expect(isValidEmail(value), value).toBe(false);
    }
    expect(isValidEmail(`${"a".repeat(250)}@x.co`)).toBe(false);
  });

  it("stores and compares emails trimmed and lowercase", () => {
    expect(normalizeEmail("  Ana@Example.COM ")).toBe("ana@example.com");
    expect(sameEmail("Ana@Example.com", " ana@example.com")).toBe(true);
    expect(sameEmail("ana@example.com", "ann@example.com")).toBe(false);
    expect(sameEmail("", "")).toBe(false);
    expect(sameEmail(null, "ana@example.com")).toBe(false);
  });
});

describe("how long a link works", () => {
  const now = new Date("2027-01-01T12:00:00Z");

  it("counts a part day as a whole one", () => {
    expect(daysLeft("2027-01-08T12:00:00Z", now)).toBe(7);
    expect(daysLeft("2027-01-02T11:00:00Z", now)).toBe(1);
    expect(daysLeft("2027-01-01T12:00:01Z", now)).toBe(1);
  });

  it("is 0 once it has expired", () => {
    expect(daysLeft("2027-01-01T12:00:00Z", now)).toBe(0);
    expect(daysLeft("2026-12-30T00:00:00Z", now)).toBe(0);
  });

  it("says how many days are left, or that it expired", () => {
    expect(describeLinkLife("2027-01-06T12:00:00Z", now)).toBe("Link works for 5 more days");
    expect(describeLinkLife("2027-01-02T00:00:00Z", now)).toBe("Link works for 1 more day");
    expect(describeLinkLife("2027-01-01T00:00:00Z", now)).toBe("Link expired");
  });
});

describe("links", () => {
  it("builds the link from the browser's own address", () => {
    expect(inviteLink("http://localhost:3000", "abc_DEF-123")).toBe("http://localhost:3000/invite/abc_DEF-123");
    expect(inviteLink("https://rookpilot.in", "t")).toBe("https://rookpilot.in/invite/t");
  });

  it("reads the token only from a join page's path", () => {
    expect(tokenFromInvitePath("/invite/abc_DEF-123")).toBe("abc_DEF-123");
    expect(tokenFromInvitePath("/invite/")).toBeNull();
    expect(tokenFromInvitePath("/invite/abc/def")).toBeNull();
    expect(tokenFromInvitePath("/app")).toBeNull();
    expect(tokenFromInvitePath("/invite/%E0%A4%A")).toBeNull();
  });
});

describe("errors", () => {
  it("says what went wrong, from the database's hint", () => {
    expect(inviteErrorMessage({ code: "23505", hint: "already_member" })).toBe("They're already in this building.");
    expect(inviteErrorMessage({ code: "23505", hint: "already_invited" })).toBe("They already have an invite. Copy its link from the list.");
    expect(inviteErrorMessage({ code: "22023", hint: "invalid_email" })).toBe("Enter an email address like name@example.com.");
    expect(inviteErrorKey({ hint: "wrong_email" })).toBe("wrong_email");
  });

  it("falls back for anything else, like a dropped connection", () => {
    expect(inviteErrorKey(new TypeError("Failed to fetch"))).toBeNull();
    expect(inviteErrorMessage(null, "Try again.")).toBe("Try again.");
    expect(inviteErrorMessage({ hint: "something_new" })).toMatch(/Something went wrong/);
  });
});

describe("selectInvites", () => {
  const invite = (id: string, buildingId: string, createdAt: string): Invite => ({
    id,
    buildingId,
    email: `${id}@example.com`,
    role: "member",
    token: id,
    invitedBy: "u1",
    createdAt,
    expiresAt: "2027-01-08T00:00:00Z",
    emailedAt: null,
  });

  it("gives one building's invites, newest first", () => {
    const list = [invite("a", "b1", "2027-01-01T00:00:00Z"), invite("b", "b2", "2027-01-02T00:00:00Z"), invite("c", "b1", "2027-01-03T00:00:00Z")];
    expect(selectInvites(list, "b1").map((i) => i.id)).toEqual(["c", "a"]);
  });
});

describe("describeEmailed", () => {
  // Built in the machine's own time zone, as the People tab shows them.
  const now = new Date(2026, 11, 29, 15, 0);
  const at = (...parts: [number, number, number, number]) => new Date(...parts).toISOString();

  it("says when the link was last emailed", () => {
    expect(describeEmailed(null, now)).toBe("Not emailed yet");
    expect(describeEmailed(at(2026, 11, 29, 0), now)).toBe("Emailed today");
    expect(describeEmailed(at(2026, 11, 28, 23), now)).toBe("Emailed Dec 28");
    expect(describeEmailed(at(2026, 0, 3, 12), now)).toBe("Emailed Jan 3");
    expect(describeEmailed(at(2025, 11, 29, 12), now)).toBe("Emailed Dec 29, 2025");
  });
});

describe("email errors", () => {
  it("tells the email limits apart from other failures", () => {
    expect(inviteErrorMessage({ hint: "email_too_soon" })).toBe("An email just went to them. Wait a minute before sending another.");
    expect(inviteErrorMessage({ hint: "email_limit_reached" })).toMatch(/^You've sent 50 invite emails in the last 24 hours\./);
    expect(inviteErrorMessage({ hint: "email_link_expired" })).toBe("That invite's link has expired. Make a new link.");
    expect(inviteErrorMessage({ hint: "email_failed" })).toMatch(/^The email didn't go out\./);
  });
});
