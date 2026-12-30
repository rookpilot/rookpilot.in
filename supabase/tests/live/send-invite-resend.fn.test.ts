import { createServer, type Server } from "node:http";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildingWithInvites, localStack, throwawayAccounts, type Client } from "./local-stack";

/*
 * The send-invite function when Resend refuses, against a stub of Resend this test runs itself
 * (never the real one). Off unless SUPABASE_RESEND_STUB_TESTS=1. To run, serve the functions
 * WITHOUT LOCAL_MAIL_CATCHER_URL, and with these in the env file:
 *   RESEND_API_KEY=re_stub_not_a_real_key
 *   RESEND_API_URL=http://host.docker.internal:55399
 * then: SUPABASE_RESEND_STUB_TESTS=1 npx vitest run supabase/tests/live/send-invite-resend.fn.test.ts
 */

const enabled = process.env.SUPABASE_RESEND_STUB_TESTS === "1";
const STUB_PORT = Number(process.env.RESEND_STUB_PORT ?? 55399);
/** The Resend account owner's address, as Resend puts it in its refusal. It must never reach the browser. */
const OWNER_ADDRESS = "resend-account-owner@example.com";

/** Resend's answers (https://resend.com/docs/api-reference/errors), chosen by the start of the address. */
const ANSWERS: Record<string, { status: number; body: unknown }> = {
  testing: {
    status: 403,
    body: {
      statusCode: 403,
      name: "validation_error",
      message: `You can only send testing emails to your own email address (${OWNER_ADDRESS}). To send emails to other recipients, please verify a domain at resend.com/domains, and change the \`from\` address to an email using this domain.`,
    },
  },
  unverified: {
    status: 403,
    body: { statusCode: 403, name: "validation_error", message: "The rookpilot.in domain is not verified. Please, add and verify your domain." },
  },
  badkey: { status: 403, body: { statusCode: 403, name: "invalid_api_key", message: "API key is invalid" } },
  down: { status: 500, body: { statusCode: 500, name: "application_error", message: "Something went wrong." } },
};

async function callSendInvite(client: Client, inviteId: string) {
  const { url, key } = localStack();
  const session = (await client.auth.getSession()).data.session!;
  const response = await fetch(`${url}/functions/v1/send-invite`, {
    method: "POST",
    headers: { apikey: key, "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({ inviteId }),
  });
  return { status: response.status, text: await response.text() };
}

describe.skipIf(!enabled)("the send-invite function when Resend refuses", () => {
  const accounts = enabled ? throwawayAccounts() : null!;
  const received: string[] = [];
  let stub: Server;
  let owner: Client;
  const invites: Record<string, { id: string; token: string }> = {};

  beforeAll(async () => {
    stub = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        const to: string = JSON.parse(body).to?.[0] ?? "";
        received.push(to);
        const answer = ANSWERS[to.split("-")[0]] ?? ANSWERS.down;
        res.writeHead(answer.status, { "Content-Type": "application/json" }).end(JSON.stringify(answer.body));
      });
    });
    await new Promise<void>((resolve) => stub.listen(STUB_PORT, "::", resolve));

    owner = (await accounts.account("Stub Owner")).client;
    const emails = Object.keys(ANSWERS).map((kind) => `${kind}-${accounts.run}@example.com`);
    const made = await buildingWithInvites(owner, "Stub house", emails);
    for (const [index, kind] of Object.keys(ANSWERS).entries()) {
      const id = made.inviteIds[index];
      invites[kind] = { id, token: (await owner.from("building_invites").select("token").eq("id", id).single()).data!.token };
    }
  });
  afterAll(async () => {
    await accounts?.removeAll();
    await new Promise((resolve) => stub?.close(resolve));
  });

  async function expectFreed(kind: string) {
    const { count } = await accounts.admin.from("invite_email_log").select("id", { count: "exact", head: true }).eq("invite_id", invites[kind].id);
    expect(count).toBe(0);
  }

  for (const kind of ["testing", "unverified"]) {
    it(`says email isn't fully set up when Resend says "${kind}", without Resend's words`, async () => {
      const { status, text } = await callSendInvite(owner, invites[kind].id);
      expect(received).toContain(`${kind}-${accounts.run}@example.com`);
      expect(status).toBe(503);
      expect(JSON.parse(text)).toEqual({
        code: "email_domain_not_verified",
        error: "Email isn't fully set up yet, so it can't reach other people. Copy the link and send it yourself.",
      });
      expect(text).not.toContain(OWNER_ADDRESS);
      expect(text).not.toContain("resend");
      expect(text).not.toContain(invites[kind].token);
      await expectFreed(kind);
      // Freed: asking again right away isn't "too soon", it's the same refusal.
      expect(JSON.parse((await callSendInvite(owner, invites[kind].id)).text).code).toBe("email_domain_not_verified");
    });
  }

  it("keeps the general error for Resend's other refusals", async () => {
    for (const kind of ["badkey", "down"]) {
      const { status, text } = await callSendInvite(owner, invites[kind].id);
      expect(status).toBe(502);
      expect(JSON.parse(text).code).toBe("send_failed");
      expect(text).not.toContain("API key");
      await expectFreed(kind);
    }
  });
});
