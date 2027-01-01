import { describe, expect, it } from "vitest";
import { InviteEmailError } from "@/features/invites/api";
import { fakeToken, fakeToolContext } from "./fakeContext";
import { findTool } from "./index";

// list_people and invite_people against a made-up building (see fakeContext.ts). Inviting goes
// through the People tab's own batch code, with the database calls faked.

type Ctx = ReturnType<typeof fakeToolContext>;

async function call(name: string, input: Record<string, unknown>, ctx: Ctx = fakeToolContext()) {
  const tool = findTool(name)!;
  return (await tool.run(tool.parse(input), ctx)) as Record<string, unknown>;
}

/** A database refusal, like the ones create_invite sends (a hint the app knows). */
const refusal = (hint: string) => Object.assign(new Error(`refused: ${hint}`), { hint });

/** Makes create or send fail for some addresses. */
function failing(ctx: Ctx, { create = {}, send = {} }: { create?: Record<string, Error>; send?: Record<string, Error> }) {
  const real = ctx.inviteSteps;
  ctx.inviteSteps = (role) => {
    const steps = real(role);
    return {
      create: async (email) => {
        if (create[email]) throw create[email];
        return steps.create(email);
      },
      send: async (inviteId) => {
        const error = send[inviteId.replace("invite-", "")];
        if (error) throw error;
        return steps.send(inviteId);
      },
    };
  };
  return ctx;
}

describe("list_people", () => {
  it("lists who's in the building and the open invites, without their links", async () => {
    const output = await call("list_people", {});
    expect(output).toEqual({
      people: [
        { name: "Pat", email: "pat@example.com", role: "owner", is_you: true },
        { name: "Lee", email: "lee@example.com", role: "member" },
      ],
      invites: [
        { email: "kim@example.com", role: "member", expires_on: "2026-11-25", expired: false, emailed: true },
        { email: "old@example.com", role: "owner", expires_on: "2026-11-08", expired: true, emailed: false },
      ],
    });
    expect(JSON.stringify(output)).not.toContain("secret-token");
  });

  it("says when invites or emails couldn't be loaded, instead of saying there are none", async () => {
    const ctx = fakeToolContext();
    ctx.data = { ...ctx.data, invites: null, emails: {} };
    const output = await call("list_people", {}, ctx);
    expect(output.invites).toBeUndefined();
    expect(output.invites_note).toMatch(/couldn't be loaded/);
    expect(output.emails_note).toMatch(/couldn't be loaded/);
    expect(output.people).toEqual([
      { name: "Pat", role: "owner", is_you: true },
      { name: "Lee", role: "member" },
    ]);
  });

  it("only shows people to the building's owners", async () => {
    const ctx = fakeToolContext();
    ctx.data = { ...ctx.data, people: [] };
    expect(await call("list_people", {}, ctx)).toEqual({ note: "Only the building's owners can see who's in it." });
  });
});

describe("invite_people", () => {
  it("invites as a member unless told otherwise", async () => {
    const ctx = fakeToolContext();
    const output = await call("invite_people", { emails: "ana@example.com", guessed: false }, ctx);
    expect(ctx.invited).toEqual([{ email: "ana@example.com", role: "member" }]);
    expect(output).toEqual({ invited: "1 person", role: "member", results: [{ email: "ana@example.com", result: "Invite sent." }] });
  });

  it("invites several people as owners, reading the list like the People tab", async () => {
    const ctx = fakeToolContext();
    const output = await call("invite_people", { emails: "Ana <ANA@example.com>, leo@example.com; ana@example.com", role: "owner", guessed: false }, ctx);
    expect(ctx.invited).toEqual([
      { email: "ana@example.com", role: "owner" },
      { email: "leo@example.com", role: "owner" },
    ]);
    expect(output.invited).toBe("2 people");
  });

  it("sends nothing when an address is bad, repeated addresses count once, and 20 is the most", async () => {
    const ctx = fakeToolContext();
    await expect(call("invite_people", { emails: "ana@example.com, not-an-email", guessed: false }, ctx)).rejects.toThrow(
      "“not-an-email” isn't an email address. Fix it or take it out. Nothing was sent.",
    );
    const many = Array.from({ length: 21 }, (_, i) => `p${i}@example.com`).join(", ");
    await expect(call("invite_people", { emails: many, guessed: false }, ctx)).rejects.toThrow("Up to 20 at once. This has 21.");
    await expect(call("invite_people", { emails: " , ", guessed: false }, ctx)).rejects.toThrow("Enter an email address");
    expect(ctx.invited).toEqual([]);

    await call("invite_people", { emails: "ana@example.com, ANA@example.com", guessed: false }, ctx);
    expect(ctx.invited).toHaveLength(1);
  });

  it("says who's already in or already invited, and still invites the rest", async () => {
    const ctx = failing(fakeToolContext(), { create: { "lee@example.com": refusal("already_member"), "kim@example.com": refusal("already_invited") } });
    const output = await call("invite_people", { emails: "lee@example.com, kim@example.com, ana@example.com", guessed: false }, ctx);
    expect(output).toEqual({
      invited: "1 person",
      role: "member",
      results: [
        { email: "lee@example.com", result: "Already in this building." },
        { email: "kim@example.com", result: "Already invited. Copy their link under Waiting to join." },
        { email: "ana@example.com", result: "Invite sent." },
      ],
    });
  });

  it("says why an email didn't go out, and where the link is", async () => {
    const ctx = failing(fakeToolContext(), { send: { "ana@example.com": new InviteEmailError("refused", "email_domain_not_verified") } });
    const output = await call("invite_people", { emails: "ana@example.com", guessed: false }, ctx);
    expect(output.results).toEqual([
      {
        email: "ana@example.com",
        result:
          "Invite made, but the email didn't go out. Email isn't fully set up yet, so it can't reach other people. Copy the link and send it yourself. The link is in the People tab, under Waiting to join.",
      },
    ]);
  });

  it("fails the step when no one was invited, saying why for each", async () => {
    const ctx = failing(fakeToolContext(), { create: { "lee@example.com": refusal("already_member"), "zed@example.com": new Error("network down") } });
    await expect(call("invite_people", { emails: "lee@example.com, zed@example.com", guessed: false }, ctx)).rejects.toThrow(
      "No one was invited. lee@example.com: Already in this building. zed@example.com: Something went wrong. Check your connection and try again.",
    );
  });

  it("is refused for someone who isn't an owner: the database decides", async () => {
    const ctx = failing(fakeToolContext(), { create: { "ana@example.com": refusal("not_owner") } });
    await expect(call("invite_people", { emails: "ana@example.com", guessed: false }, ctx)).rejects.toThrow("Only owners of the building can invite people.");
  });

  it("never returns an invite's link, whatever happens", async () => {
    const outputs: unknown[] = [];
    const ctx = failing(fakeToolContext(), { send: { "b@example.com": new InviteEmailError("down", "email_failed") } });
    outputs.push(await call("invite_people", { emails: "a@example.com, b@example.com", guessed: false }, ctx));
    const refused = failing(fakeToolContext(), { create: { "c@example.com": refusal("already_invited") } });
    outputs.push(await call("invite_people", { emails: "c@example.com", guessed: false }, refused).catch((error: Error) => error.message));
    outputs.push(await call("list_people", {}, ctx));

    const text = JSON.stringify(outputs);
    for (const email of ["a@example.com", "b@example.com", "c@example.com"]) expect(text).not.toContain(fakeToken(email));
    expect(text).not.toContain("secret-token");
    expect(text).not.toContain("/invite/");
  });

  it("always asks first, and offers the role as a choice", async () => {
    const tool = findTool("invite_people")!;
    expect(tool.alwaysAsk).toBe(true);
    expect(await tool.choices!(tool.parse({ emails: "a@example.com", guessed: false }), fakeToolContext())).toEqual({
      role: { options: [{ value: "member", label: "Member" }, { value: "owner", label: "Owner" }], editable: true },
    });
  });
});
