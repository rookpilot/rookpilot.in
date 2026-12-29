import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildingWithInvites, throwawayAccounts, type Client } from "./local-stack";

/*
 * The invite email limits when several sends arrive at the same moment. The rules one at a time
 * are in supabase/tests/database/invite_emails.test.sql. Needs local Supabase: npm run db:test.
 * Uses throwaway accounts, so it never uses up the seed logins' daily sends.
 */

const enabled = process.env.SUPABASE_DB_TESTS === "1";

const hintOf = (result: PromiseSettledResult<{ error: { hint?: string } | null }>) =>
  result.status === "fulfilled" ? (result.value.error?.hint ?? "ok") : "threw";

describe.skipIf(!enabled)("invite email limits, with sends at the same time", () => {
  const accounts = enabled ? throwawayAccounts() : null!;
  let owner: { id: string; client: Client };

  beforeAll(async () => {
    owner = await accounts.account("limits-owner");
  });
  afterAll(async () => {
    await accounts.removeAll();
  });

  it("lets only one of several sends to the same address through", async () => {
    const { inviteIds } = await buildingWithInvites(owner.client, "Same address", [`same-${accounts.run}@example.com`]);
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => owner.client.rpc("claim_invite_email", { p_invite_id: inviteIds[0] })));
    expect(results.map(hintOf).sort()).toEqual(["email_too_soon", "email_too_soon", "email_too_soon", "email_too_soon", "email_too_soon", "ok"]);
  });

  it("stops at 50 a day, however many arrive at once", async () => {
    // 1 sent above. Bring it to 45 with older sends from today, then send 10 at once.
    const { error } = await accounts.admin.from("invite_email_log").insert(
      Array.from({ length: 44 }, (_, i) => ({
        sender_id: owner.id,
        building_id: crypto.randomUUID(),
        invite_id: crypto.randomUUID(),
        email: `earlier-${i}@example.com`,
        provider_id: "test",
        claimed_at: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
      })),
    );
    if (error) throw error;
    const emails = Array.from({ length: 10 }, (_, i) => `burst-${i}-${accounts.run}@example.com`);
    const { inviteIds } = await buildingWithInvites(owner.client, "Burst", emails);

    const results = await Promise.allSettled(inviteIds.map((id) => owner.client.rpc("claim_invite_email", { p_invite_id: id })));
    const hints = results.map(hintOf);
    expect(hints.filter((h) => h === "ok")).toHaveLength(5);
    expect(hints.filter((h) => h === "email_limit_reached")).toHaveLength(5);

    const { count } = await accounts.admin.from("invite_email_log").select("id", { count: "exact", head: true }).eq("sender_id", owner.id);
    expect(count).toBe(50);
  });
});
