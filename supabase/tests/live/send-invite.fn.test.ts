import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildingWithInvites, localStack, throwawayAccounts, type Client } from "./local-stack";

/*
 * The send-invite and send-reminders edge functions, served locally with emails going to the
 * local mail catcher (never Resend). Off unless SUPABASE_FUNCTION_TESTS=1. To run:
 *   npx supabase functions serve --env-file <file with LOCAL_MAIL_CATCHER_URL=http://inbucket:8025>
 *   SUPABASE_FUNCTION_TESTS=1 npx vitest run supabase/tests/live/send-invite.fn.test.ts
 */

const enabled = process.env.SUPABASE_FUNCTION_TESTS === "1";

type Message = { ID: string; To: { Address: string }[]; Subject: string };

/** Waits for Mailpit to have a message to this address. */
async function mailTo(address: string): Promise<{ subject: string; text: string; html: string }> {
  const mailpit = localStack().mailpitUrl();
  for (let tries = 0; tries < 50; tries++) {
    const { messages } = (await (await fetch(`${mailpit}/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}`)).json()) as { messages: Message[] };
    if (messages.length > 0) {
      const message = await (await fetch(`${mailpit}/api/v1/message/${messages[0].ID}`)).json();
      return { subject: message.Subject, text: message.Text, html: message.HTML };
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`No email to ${address} reached Mailpit`);
}

/** Calls send-invite as `client` (or signed out), and returns the status and the raw body. */
async function callSendInvite(client: Client | null, body: unknown) {
  const { url, key } = localStack();
  const session = client && (await client.auth.getSession()).data.session;
  const response = await fetch(`${url}/functions/v1/send-invite`, {
    method: "POST",
    headers: { apikey: key, "Content-Type": "application/json", ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}) },
    body: JSON.stringify(body),
  });
  return { status: response.status, text: await response.text() };
}

describe.skipIf(!enabled)("the send-invite function", () => {
  const accounts = enabled ? throwawayAccounts() : null!;
  let owner: { id: string; client: Client };
  let member: { id: string; client: Client };
  let stranger: { id: string; client: Client };
  let inviteId: string;
  let invitee: string;
  let token: string;

  beforeAll(async () => {
    [owner, member, stranger] = await Promise.all([accounts.account("Fn Owner"), accounts.account("fn-member"), accounts.account("fn-stranger")]);
    invitee = `fn-invitee-${accounts.run}@example.com`;
    const made = await buildingWithInvites(owner.client, "Function house", [invitee]);
    inviteId = made.inviteIds[0];
    const { error } = await accounts.admin.from("building_members").insert({ building_id: made.buildingId, user_id: member.id, role: "member" });
    if (error) throw error;
    token = (await owner.client.from("building_invites").select("token").eq("id", inviteId).single()).data!.token;
  });
  afterAll(async () => {
    await accounts.removeAll();
  });

  it("answers the browser's CORS preflight", async () => {
    const response = await fetch(`${localStack().url}/functions/v1/send-invite`, {
      method: "OPTIONS",
      headers: { Origin: "http://localhost:3000", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization, apikey, content-type, x-client-info" },
    });
    expect(response.ok).toBe(true);
    expect(response.headers.get("access-control-allow-origin")).toBeTruthy();
  });

  it("refuses someone signed out, a member and a stranger, and sends nothing", async () => {
    expect((await callSendInvite(null, { inviteId })).status).toBe(401);
    for (const caller of [member, stranger]) {
      const { status, text } = await callSendInvite(caller.client, { inviteId });
      expect(status).toBe(404);
      expect(JSON.parse(text).code).toBe("invite_not_found");
    }
    const { count } = await accounts.admin.from("invite_email_log").select("id", { count: "exact", head: true }).eq("invite_id", inviteId);
    expect(count).toBe(0);
  });

  it("takes only an invite id", async () => {
    expect((await callSendInvite(owner.client, { email: "someone@example.com" })).status).toBe(400);
    expect((await callSendInvite(owner.client, { inviteId: crypto.randomUUID() })).status).toBe(404);
  });

  it("emails the owner's invite, without the token in its answer", async () => {
    const { status, text } = await callSendInvite(owner.client, { inviteId, email: "attacker@example.com", link: "https://evil.test" });
    expect(status).toBe(200);
    expect(text).not.toContain(token);
    expect(JSON.parse(text)).toMatchObject({ sent: true });

    const email = await mailTo(invitee);
    expect(email.subject).toBe("Fn Owner invited you to Function house on Rookpilot");
    expect(email.text).toContain(`/invite/${token}`);
    expect(email.html).not.toContain("evil.test");

    const { data } = await owner.client.from("building_invites").select("emailed_at").eq("id", inviteId).single();
    expect(data?.emailed_at).toBeTruthy();
  });

  it("doesn't email twice when the same send is retried", async () => {
    const { status, text } = await callSendInvite(owner.client, { inviteId });
    expect(status).toBe(429);
    expect(JSON.parse(text).code).toBe("email_too_soon");
    expect(text).not.toContain(token);
  });
});

describe.skipIf(!enabled)("the send-reminders function still", () => {
  const accounts = enabled ? throwawayAccounts() : null!;
  afterAll(async () => {
    await accounts.removeAll();
  });

  it("only answers the secret key, and emails what's overdue", async () => {
    const { url, key, secretKey } = localStack();
    const call = (apikey: string, body: unknown) =>
      fetch(`${url}/functions/v1/send-reminders`, { method: "POST", headers: { apikey, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    expect((await call(key, { milestone: "overdue" })).status).toBe(401);
    expect((await call(secretKey(), { milestone: "someday" })).status).toBe(400);

    // Someone with reminders on and a timer two days overdue.
    const person = await accounts.account("reminded");
    const buildingId = crypto.randomUUID();
    const spaceId = crypto.randomUUID();
    const itemId = crypto.randomUUID();
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    for (const [table, row] of [
      ["buildings", { id: buildingId, name: "Reminder house", type: "house" }],
      ["spaces", { id: spaceId, building_id: buildingId, name: "Basement" }],
      ["items", { id: itemId, building_id: buildingId, space_id: spaceId, name: "Furnace" }],
      ["schedules", { building_id: buildingId, item_id: itemId, title: "Replace filter", repeat: { kind: "interval", count: 3, unit: "month" }, next_due_on: twoDaysAgo }],
      ["notification_settings", { email_enabled: true, milestones: ["overdue"], time_zone: "UTC" }],
    ] as const) {
      const { error } = await person.client.from(table).insert(row as never);
      if (error) throw error;
    }

    const response = await call(secretKey(), { milestone: "overdue" });
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(Object.keys(result).sort()).toEqual(["chore_dates_added", "failed", "found", "milestone", "sent", "skipped"]);
    expect(result.sent).toBeGreaterThanOrEqual(1);
    expect((await mailTo(person.email)).subject).toBe("Replace filter (Furnace) is overdue");
    // A second run doesn't send it again.
    await call(secretKey(), { milestone: "overdue" });
    const { count } = await accounts.admin.from("notification_log").select("id", { count: "exact", head: true }).eq("user_id", person.id);
    expect(count).toBe(1);
  });
});
