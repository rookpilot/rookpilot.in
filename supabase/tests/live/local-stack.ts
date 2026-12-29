import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";

/*
 * For tests against the running local Supabase: its address and keys, and throwaway accounts.
 * The address and publishable key come from .env.local; the secret key and Mailpit address from
 * `supabase status` (or SUPABASE_SECRET_KEY and MAILPIT_URL, if set).
 */

let status: Record<string, string> | null = null;
function supabaseStatus(): Record<string, string> {
  status ??= JSON.parse(execFileSync("npx", ["supabase", "status", "-o", "json"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
  return status!;
}

export function localStack() {
  const env = Object.fromEntries(
    readFileSync(".env.local", "utf8")
      .split("\n")
      .filter((line) => line.includes("=") && !line.startsWith("#"))
      .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
  );
  return {
    url: env.NEXT_PUBLIC_SUPABASE_URL as string,
    key: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY as string,
    secretKey: () => process.env.SUPABASE_SECRET_KEY ?? supabaseStatus().SECRET_KEY,
    mailpitUrl: () => process.env.MAILPIT_URL ?? supabaseStatus().MAILPIT_URL,
  };
}

export type Client = SupabaseClient<Database>;

const options = { auth: { persistSession: false, autoRefreshToken: false } };

/** Makes confirmed accounts that exist only for this test, and removes them (and what they own) after. */
export function throwawayAccounts() {
  const stack = localStack();
  const admin = createClient<Database>(stack.url, stack.secretKey(), options);
  const made: string[] = [];
  const run = crypto.randomUUID().slice(0, 8);

  async function account(name: string): Promise<{ id: string; email: string; client: Client }> {
    const email = `${name.toLowerCase().replace(/\W+/g, "-")}-${run}@rookpilot.test`;
    const { data, error } = await admin.auth.admin.createUser({ email, password: "password123", email_confirm: true, user_metadata: { full_name: name } });
    if (error) throw error;
    made.push(data.user.id);
    const client = createClient<Database>(stack.url, stack.key, options);
    const signIn = await client.auth.signInWithPassword({ email, password: "password123" });
    if (signIn.error) throw signIn.error;
    return { id: data.user.id, email, client };
  }

  async function removeAll() {
    for (const id of made) {
      await admin.from("buildings").delete().eq("created_by", id);
      await admin.auth.admin.deleteUser(id);
    }
  }

  return { admin, account, removeAll, run };
}

/** A building of the owner's, with these addresses invited. Returns the invite ids, in order. */
export async function buildingWithInvites(owner: Client, name: string, emails: string[]): Promise<{ buildingId: string; inviteIds: string[] }> {
  const buildingId = crypto.randomUUID();
  const { error } = await owner.from("buildings").insert({ id: buildingId, name, type: "house" });
  if (error) throw error;
  const inviteIds: string[] = [];
  for (const email of emails) {
    const { data, error: inviteError } = await owner.rpc("create_invite", { p_building_id: buildingId, p_email: email, p_role: "member" });
    if (inviteError) throw inviteError;
    inviteIds.push(data[0].id);
  }
  return { buildingId, inviteIds };
}
