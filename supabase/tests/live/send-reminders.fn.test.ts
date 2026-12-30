import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Json } from "@/lib/supabase/database.types";

import { localStack, throwawayAccounts, type Client } from "./local-stack";

/*
 * The send-reminders edge function, served locally with emails going to the local mail catcher
 * (never Resend). Off unless SUPABASE_FUNCTION_TESTS=1. It sends whatever is due in the whole
 * local database, so run it against a database whose people may be emailed (the local inbox).
 *   npx supabase functions serve --env-file <file with LOCAL_MAIL_CATCHER_URL=http://inbucket:8025>
 *   SUPABASE_FUNCTION_TESTS=1 npx vitest run supabase/tests/live/send-reminders.fn.test.ts
 */

const enabled = process.env.SUPABASE_FUNCTION_TESTS === "1";

type Summary = { found: number; sent: number; skipped: number; failed: number; chore_dates_added: number | null };

/** Runs one reminder job, as the scheduled job does: with the secret key. */
async function runJob(milestone: "today" | "overdue" | "7_days"): Promise<Summary> {
  const stack = localStack();
  const response = await fetch(`${stack.url}/functions/v1/send-reminders`, {
    method: "POST",
    headers: { apikey: stack.secretKey(), "Content-Type": "application/json" },
    body: JSON.stringify({ milestone }),
  });
  expect(response.status).toBe(200);
  return response.json();
}

type Message = { ID: string; Subject: string };

/** The subjects of every email to this address. The function sends before it answers, so they're all there. */
async function subjectsTo(address: string): Promise<string[]> {
  const mailpit = localStack().mailpitUrl();
  const response = await fetch(`${mailpit}/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}&limit=200`);
  const { messages } = (await response.json()) as { messages: Message[] };
  return messages.map((m) => m.Subject);
}

/** A time zone where it's around noon now, so "today" is the same date for the whole test. */
function noonZone(): { zone: string; today: string; shift: (days: number) => string } {
  const now = new Date();
  const offset = 12 - now.getUTCHours(); // -11 .. 12
  const zone = offset === 0 ? "UTC" : offset > 0 ? `Etc/GMT-${offset}` : `Etc/GMT+${-offset}`;
  const local = new Date(now.getTime() + offset * 3_600_000);
  const shift = (days: number) => new Date(local.getTime() + days * 86_400_000).toISOString().slice(0, 10);
  return { zone, today: shift(0), shift };
}

const utcToday = () => new Date().toISOString().slice(0, 10);

describe.skipIf(!enabled)("the send-reminders function", () => {
  const accounts = enabled ? throwawayAccounts() : null!;
  const { zone, today, shift } = noonZone();
  let owner: { id: string; email: string; client: Client };
  let ana: { id: string; email: string; client: Client };
  let ben: { id: string; email: string; client: Client };
  const buildingId = crypto.randomUUID();
  const title = (name: string) => `${name} ${accounts.run}`;

  /** Saves a chore as the owner, the way the app does. */
  async function saveChore(chore: { id?: string; title: string; assignee_id: string; repeat: Json; starts_on: string }) {
    const id = chore.id ?? crypto.randomUUID();
    const { error } = await owner.client.rpc("save_chore", { chore: { ...chore, id, building_id: buildingId }, p_today: utcToday() });
    if (error) throw error;
    return id;
  }

  beforeAll(async () => {
    [owner, ana, ben] = await Promise.all([accounts.account("Fn Owner"), accounts.account("fn-ana"), accounts.account("fn-ben")]);
    const { error } = await owner.client.from("buildings").insert({ id: buildingId, name: "Reminder house", type: "house" });
    if (error) throw error;
    const members = await accounts.admin.from("building_members").insert([
      { building_id: buildingId, user_id: ana.id, role: "member" },
      { building_id: buildingId, user_id: ben.id, role: "member" },
    ]);
    if (members.error) throw members.error;
    // Everyone's "today" is the noon zone's. The owner has building reminders on; the members don't.
    const settings = await accounts.admin.from("notification_settings").insert([
      { user_id: owner.id, email_enabled: true, time_zone: zone },
      { user_id: ana.id, email_enabled: false, time_zone: zone },
      { user_id: ben.id, email_enabled: false, time_zone: zone },
    ]);
    if (settings.error) throw settings.error;
  });
  afterAll(async () => {
    await accounts.removeAll();
  });

  it("emails a chore due today exactly once, however often the job runs", async () => {
    await saveChore({ title: title("Take out the bins"), assignee_id: ana.id, repeat: { kind: "once" }, starts_on: today });
    await runJob("today");
    await runJob("today");
    const subject = `${title("Take out the bins")} is due today`;
    expect((await subjectsTo(ana.email)).filter((s) => s === subject)).toHaveLength(1);
    expect((await subjectsTo(ben.email)).filter((s) => s === subject)).toHaveLength(0);
    expect((await subjectsTo(owner.email)).filter((s) => s === subject)).toHaveLength(0);
    const { count } = await accounts.admin.from("notification_log").select("id", { count: "exact", head: true }).eq("user_id", ana.id).eq("milestone", "today");
    expect(count).toBe(1);
  });

  it("emails an overdue chore to whoever it was handed to", async () => {
    const choreId = await saveChore({ title: title("Sweep the steps"), assignee_id: ana.id, repeat: { kind: "once" }, starts_on: shift(-2) });
    const turn = await accounts.admin.from("chore_turns").select("id").eq("chore_id", choreId).single();
    if (turn.error) throw turn.error;
    const handOff = await ana.client.rpc("hand_off_chore", { turn_id: turn.data.id, to_user: ben.id });
    if (handOff.error) throw handOff.error;

    await runJob("overdue");
    const subject = `${title("Sweep the steps")} is overdue`;
    expect((await subjectsTo(ben.email)).filter((s) => s === subject)).toHaveLength(1);
    expect((await subjectsTo(ana.email)).filter((s) => s === subject)).toHaveLength(0);
  });

  it("still sends building reminders", async () => {
    const spaceId = crypto.randomUUID();
    const itemId = crypto.randomUUID();
    const space = await owner.client.from("spaces").insert({ id: spaceId, building_id: buildingId, name: "Basement" });
    if (space.error) throw space.error;
    const item = await owner.client.from("items").insert({ id: itemId, building_id: buildingId, space_id: spaceId, name: "Furnace" });
    if (item.error) throw item.error;
    const schedule = await owner.client.from("schedules").insert({
      building_id: buildingId,
      item_id: itemId,
      title: title("Replace filter"),
      repeat: { kind: "interval", count: 3, unit: "month" },
      next_due_on: today,
    });
    if (schedule.error) throw schedule.error;

    await runJob("today");
    const subject = `${title("Replace filter")} (Furnace) is due today`;
    expect((await subjectsTo(owner.email)).filter((s) => s === subject)).toHaveLength(1);
    // A member never gets building reminders.
    expect((await subjectsTo(ana.email)).filter((s) => s === subject)).toHaveLength(0);
  });

  it("keeps repeating chores' dates 8 weeks ahead", async () => {
    const choreId = await saveChore({ title: title("Water plants"), assignee_id: ana.id, repeat: { kind: "days", count: 7 }, starts_on: utcToday() });
    const later = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
    const before = await accounts.admin.from("chore_turns").select("id", { count: "exact", head: true }).eq("chore_id", choreId).gt("due_on", later);
    expect(before.count).toBeGreaterThan(0);
    // As if it was saved weeks ago: its later dates aren't made yet.
    const removed = await accounts.admin.from("chore_turns").delete().eq("chore_id", choreId).gt("due_on", later);
    if (removed.error) throw removed.error;

    const summary = await runJob("7_days");
    expect(summary.chore_dates_added).toBeGreaterThanOrEqual(before.count!);
    const after = await accounts.admin.from("chore_turns").select("id", { count: "exact", head: true }).eq("chore_id", choreId).gt("due_on", later);
    expect(after.count).toBe(before.count);
    // No chore emails a week ahead.
    expect((await subjectsTo(ana.email)).filter((s) => s.startsWith(title("Water plants")))).toHaveLength(0);
  });
});
