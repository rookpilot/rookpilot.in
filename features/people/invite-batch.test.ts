import { describe, expect, it } from "vitest";

import { InviteEmailError, type IssuedInvite } from "@/features/invites/api";

import {
  emailListError,
  inviteAll,
  outcomeDescription,
  outcomeHeadline,
  outcomeMessage,
  parseEmailList,
  retryTasks,
  sendLabel,
  type InviteOutcome,
  type InviteSteps,
} from "./invite-batch";

describe("reading the addresses typed or pasted", () => {
  it("splits on commas, semicolons, spaces and new lines", () => {
    expect(parseEmailList("ana@example.com, ben@example.com;cy@example.com\n\tdee@example.com  eve@example.com").emails).toEqual([
      "ana@example.com",
      "ben@example.com",
      "cy@example.com",
      "dee@example.com",
      "eve@example.com",
    ]);
  });

  it("takes a list pasted from an email app", () => {
    expect(parseEmailList("Ana Lopez <Ana@Example.com>, Ben <ben@example.com>\ncy@example.com")).toEqual({
      emails: ["ana@example.com", "ben@example.com", "cy@example.com"],
      invalid: [],
    });
    expect(parseEmailList("<ana@example.com>,<ben@example.com>")).toEqual({ emails: ["ana@example.com", "ben@example.com"], invalid: [] });
  });

  it("removes repeats, ignoring case and spaces", () => {
    expect(parseEmailList(" ANA@example.com\nana@example.com,  Ana@Example.COM ").emails).toEqual(["ana@example.com"]);
  });

  it("points out exactly which ones aren't addresses, once each", () => {
    expect(parseEmailList("ana@example.com, ben@, ben@, @x.com, ana@example.com").invalid).toEqual(["ben@", "@x.com"]);
  });

  it("is empty for nothing but separators", () => {
    expect(parseEmailList(" ,\n ; ")).toEqual({ emails: [], invalid: [] });
  });
});

describe("what's wrong with the list", () => {
  it("names one bad address, or several", () => {
    expect(emailListError(parseEmailList("ana@example.com ben@"))).toBe("“ben@” isn't an email address. Fix it or take it out.");
    expect(emailListError(parseEmailList("ben@ cy"))).toBe("These aren't email addresses: “ben@”, “cy”. Fix them or take them out.");
  });

  it("asks for at least one", () => {
    expect(emailListError(parseEmailList("  "))).toBe("Enter an email address like name@example.com.");
  });

  it("takes up to 20 at once", () => {
    const list = (n: number) => parseEmailList(Array.from({ length: n }, (_, i) => `p${i}@example.com`).join(","));
    expect(emailListError(list(20))).toBeNull();
    expect(emailListError(list(21))).toBe("Up to 20 at once. This has 21.");
  });

  it("counts repeats once toward the 20", () => {
    expect(emailListError(parseEmailList(Array.from({ length: 30 }, () => "ana@example.com").join(" ")))).toBeNull();
  });
});

describe("the send button", () => {
  it("says how many", () => {
    expect(sendLabel(0)).toBe("Send invite");
    expect(sendLabel(1)).toBe("Send invite");
    expect(sendLabel(3)).toBe("Send 3 invites");
  });
});

const issued = (email: string): IssuedInvite => ({ id: `id-${email}`, email, role: "member", token: `token-${email}`, expiresAt: "2027-01-05T00:00:00Z" });
const refusal = (hint: string) => Object.assign(new Error(hint), { hint });

describe("inviting several people", () => {
  it("keeps going when some fail, and says how it went for each", async () => {
    const sent: string[] = [];
    const steps: InviteSteps = {
      async create(email) {
        if (email === "in@example.com") throw refusal("already_member");
        if (email === "asked@example.com") throw refusal("already_invited");
        if (email === "full@example.com") throw refusal("too_many_invites");
        if (email === "offline@example.com") throw new TypeError("Failed to fetch");
        return issued(email);
      },
      async send(inviteId) {
        if (inviteId === "id-bounce@example.com") throw new InviteEmailError("Resend 500", "email_failed");
        if (inviteId === "id-limit@example.com") throw new InviteEmailError("limit", "email_limit_reached");
        sent.push(inviteId);
      },
    };
    const emails = ["ok@example.com", "in@example.com", "asked@example.com", "full@example.com", "offline@example.com", "bounce@example.com", "limit@example.com"];
    const outcomes = await inviteAll(emails.map((email) => ({ email })), steps);

    expect(outcomes.map((o) => [o.email, o.status])).toEqual([
      ["ok@example.com", "sent"],
      ["in@example.com", "already_member"],
      ["asked@example.com", "already_invited"],
      ["full@example.com", "failed"],
      ["offline@example.com", "failed"],
      ["bounce@example.com", "not_sent"],
      ["limit@example.com", "not_sent"],
    ]);
    expect(sent).toEqual(["id-ok@example.com"]);
    expect(outcomes.map(outcomeMessage)).toEqual([
      "Invite sent.",
      "Already in this building.",
      "Already invited. Copy their link under Waiting to join.",
      "This building has 50 open invites. Cancel some before inviting more.",
      "Something went wrong. Check your connection and try again.",
      "Invite made, but the email didn't go out. Copy the link and send it yourself.",
      "Invite made, but the email didn't go out. You've sent 50 invite emails in the last 24 hours. Copy the link and send it yourself.",
    ]);
    expect(outcomeHeadline(outcomes)).toBe("Invites sent to 1 of 7 people");
  });

  it("never says sent when the email didn't go out", async () => {
    const outcomes = await inviteAll([{ email: "a@example.com" }], {
      create: async (email) => issued(email),
      send: async () => Promise.reject(new InviteEmailError("down", "email_failed")),
    });
    expect(outcomes[0].status).toBe("not_sent");
    expect(outcomeHeadline(outcomes)).toBe("Invite not sent");
  });

  it("tries again without making the invites twice", async () => {
    const outcomes: InviteOutcome[] = [
      { email: "ok@example.com", status: "sent" },
      { email: "in@example.com", status: "already_member" },
      { email: "bounce@example.com", status: "not_sent", invite: issued("bounce@example.com"), reason: "", retry: true },
      { email: "offline@example.com", status: "failed", reason: "Something went wrong." },
    ];
    const tasks = retryTasks(outcomes);
    expect(tasks).toEqual([{ email: "bounce@example.com", invite: issued("bounce@example.com") }, { email: "offline@example.com" }]);

    const created: string[] = [];
    const again = await inviteAll(tasks, {
      create: async (email) => (created.push(email), issued(email)),
      send: async () => undefined,
    });
    expect(created).toEqual(["offline@example.com"]);
    expect(again.every((o) => o.status === "sent")).toBe(true);
  });

  it("keeps the order given, however long each takes", async () => {
    const delays: Record<string, number> = { "a@example.com": 30, "b@example.com": 0, "c@example.com": 10, "d@example.com": 0 };
    const outcomes = await inviteAll(Object.keys(delays).map((email) => ({ email })), {
      create: (email) => new Promise((resolve) => setTimeout(() => resolve(issued(email)), delays[email])),
      send: async () => undefined,
    });
    expect(outcomes.map((o) => o.email)).toEqual(["a@example.com", "b@example.com", "c@example.com", "d@example.com"]);
  });

  it("does nothing for an empty list", async () => {
    expect(await inviteAll([], { create: async () => Promise.reject(new Error("no")), send: async () => undefined })).toEqual([]);
  });
});

describe("when Gmail isn't connected", () => {
  const SETUP = "Connect Gmail in Settings to email invites. Copy the link and send it yourself.";
  const failWith = (codes: Record<string, string>): InviteSteps => ({
    create: async (email) => issued(email),
    send: async (inviteId) => {
      const code = codes[inviteId.slice(3)];
      if (code) throw new InviteEmailError("refused", code);
    },
  });

  it("says to connect Gmail when Resend only reaches its owner", async () => {
    const outcomes = await inviteAll([{ email: "a@example.com" }], failWith({ "a@example.com": "email_domain_not_verified" }));
    expect(outcomes[0]).toMatchObject({ status: "not_sent", retry: false });
    expect(outcomeMessage(outcomes[0])).toBe(`Invite made, but the email didn't go out. ${SETUP}`);
  });

  it("puts the reason for one person under the title, not only in the list", async () => {
    const outcomes = await inviteAll([{ email: "a@example.com" }], failWith({ "a@example.com": "email_domain_not_verified" }));
    expect(outcomeHeadline(outcomes)).toBe("Invite not sent");
    expect(outcomeDescription(outcomes)).toContain(SETUP);
  });

  it("offers no Try again when Gmail not being connected is the only failure", async () => {
    const outcomes = await inviteAll(
      [{ email: "a@example.com" }, { email: "b@example.com" }, { email: "c@example.com" }],
      failWith({ "a@example.com": "email_domain_not_verified", "b@example.com": "email_not_set_up" }),
    );
    expect(outcomes.map((o) => o.status)).toEqual(["not_sent", "not_sent", "sent"]);
    expect(retryTasks(outcomes)).toEqual([]);
  });

  it("offers no Try again when Gmail may have sent it, and doesn't say it didn't go out", async () => {
    const outcomes = await inviteAll([{ email: "a@example.com" }], failWith({ "a@example.com": "email_unclear" }));
    expect(retryTasks(outcomes)).toEqual([]);
    expect(outcomeMessage(outcomes[0])).toBe("Invite made. Gmail didn't say whether it went out, so check your Sent folder.");
  });

  it("still offers Try again for the failures a retry could fix", async () => {
    const outcomes = await inviteAll(
      [{ email: "a@example.com" }, { email: "b@example.com" }, { email: "c@example.com" }],
      failWith({ "a@example.com": "email_domain_not_verified", "b@example.com": "email_failed", "c@example.com": "email_too_soon" }),
    );
    expect(retryTasks(outcomes).map((t) => t.email)).toEqual(["b@example.com", "c@example.com"]);
    expect(outcomeDescription(outcomes)).toBe("Here's how it went for each person. Copy a link to send it yourself.");
  });
});

describe("the headline", () => {
  const sent = (email: string): InviteOutcome => ({ email, status: "sent" });
  it("is short when everything went out", () => {
    expect(outcomeHeadline([sent("a@example.com")])).toBe("Invite sent to a@example.com");
    expect(outcomeHeadline([sent("a@example.com"), sent("b@example.com"), sent("c@example.com")])).toBe("Invites sent to 3 people");
  });

  it("says when none went out", () => {
    expect(outcomeHeadline([{ email: "a@example.com", status: "already_member" }, { email: "b@example.com", status: "already_invited" }])).toBe(
      "No invites sent",
    );
  });
});
