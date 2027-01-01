import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createInvite } from "@/features/invites/api";
import { findTool } from "@/lib/agent/tools";
import { loadToolContext } from "@/lib/agent/tools/context";

import { localStack, throwawayAccounts, type Client } from "./local-stack";

/*
 * Inviting from chat against the running local Supabase and its send-invite function: the agent's
 * real tool context, with a signed-in client like the chat route's, and emails going to the local
 * mail catcher (never Resend). Claude isn't called: the tools run as if it had asked. Off unless
 * SUPABASE_FUNCTION_TESTS=1 (see send-invite.fn.test.ts for how to serve the functions).
 */

const enabled = process.env.SUPABASE_FUNCTION_TESTS === "1";

/** Whether Mailpit got an email to this address, waiting a little for it. */
async function emailed(address: string): Promise<boolean> {
  const mailpit = localStack().mailpitUrl();
  for (let tries = 0; tries < 50; tries++) {
    const found = await (await fetch(`${mailpit}/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}`)).json();
    if (found.messages?.length) return true;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return false;
}

/** Runs one tool as the agent would, for this person in this building. */
async function runTool(client: Client, buildingId: string, name: string, input: Record<string, unknown>) {
  const tool = findTool(name)!;
  const context = await loadToolContext({ buildingId, supabase: client, today: new Date().toISOString().slice(0, 10) });
  return tool.run(tool.parse(input), context);
}

describe.skipIf(!enabled)("inviting people from chat", () => {
  const accounts = enabled ? throwawayAccounts() : null!;
  let owner: Client;
  let member: Client;
  let buildingId: string;
  let ana: string;
  let leo: string;

  beforeAll(async () => {
    const made = await accounts.account("Chat Owner");
    owner = made.client;
    const joined = await accounts.account("chat-member");
    member = joined.client;
    buildingId = crypto.randomUUID();
    const { error } = await owner.from("buildings").insert({ id: buildingId, name: "Chat house", type: "house" });
    if (error) throw error;
    const added = await accounts.admin.from("building_members").insert({ building_id: buildingId, user_id: joined.id, role: "member" });
    if (added.error) throw added.error;
    ana = `chat-ana-${accounts.run}@example.com`;
    leo = `chat-leo-${accounts.run}@example.com`;
  });
  afterAll(async () => {
    await accounts?.removeAll();
  });

  it("invites and emails each person as the signed-in owner, then People shows them", async () => {
    const output = await runTool(owner, buildingId, "invite_people", { emails: `${ana}, ${leo}`, guessed: false });
    expect(output).toEqual({
      invited: "2 people",
      role: "member",
      results: [
        { email: ana, result: "Invite sent." },
        { email: leo, result: "Invite sent." },
      ],
    });
    // The email went out, so the function got the owner's session from the server client.
    expect(await emailed(ana)).toBe(true);
    expect(await emailed(leo)).toBe(true);

    // What the People tab and list_people read next: both under Waiting to join.
    const people = (await runTool(owner, buildingId, "list_people", {})) as { invites: { email: string; emailed: boolean }[] };
    expect(people.invites.map((i) => [i.email, i.emailed]).sort()).toEqual([
      [ana, true],
      [leo, true],
    ]);

    // Their links are in the database, and never in what the tools returned.
    const { data: tokens } = await owner.from("building_invites").select("token").eq("building_id", buildingId);
    const said = JSON.stringify([output, people]);
    for (const { token } of tokens ?? []) expect(said).not.toContain(token);
  });

  it("says who's already invited, and fails when no one new was invited", async () => {
    await expect(runTool(owner, buildingId, "invite_people", { emails: ana, guessed: false })).rejects.toThrow(
      `No one was invited. ${ana}: Already invited. Copy their link under Waiting to join.`,
    );
  });

  it("is refused for a member: the chat can't act on their building, and the database says no", async () => {
    // The agent only gets buildings the person owns, so a member's chat never reaches the tool.
    await expect(runTool(member, buildingId, "list_people", {})).rejects.toThrow("wasn't found, or this person can't see it");
    // And even asked directly, the database refuses them.
    await expect(createInvite(member, buildingId, `chat-nope-${accounts.run}@example.com`, "member")).rejects.toMatchObject({ hint: "not_owner" });
  });
});
