import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

import type { Database } from "@/lib/supabase/database.types";

import { choreEmailsFromRow, saveOptimistically, saveTimeZoneIfMissing, writeNotificationSettings } from "./notification-settings";

type Failure = { code?: string; message: string } | null;

/**
 * A stand-in for the Supabase client's notification_settings calls. `row` is what select finds;
 * `insert` and `update` answer with the errors given, in turn. Every write is recorded.
 */
function fakeClient(options: { row?: object | null; selectError?: Failure; insert?: Failure[]; update?: Failure[] } = {}) {
  const writes: { op: "insert" | "update"; values: Record<string, unknown> }[] = [];
  const inserts = [...(options.insert ?? [])];
  const updates = [...(options.update ?? [])];
  const client = {
    from: (table: string) => {
      expect(table).toBe("notification_settings");
      return {
        select: () => ({ maybeSingle: async () => ({ data: options.row ?? null, error: options.selectError ?? null }) }),
        insert: async (values: Record<string, unknown>) => {
          writes.push({ op: "insert", values });
          return { error: inserts.shift() ?? null };
        },
        update: (values: Record<string, unknown>) => ({
          not: async () => {
            writes.push({ op: "update", values });
            return { error: updates.shift() ?? null };
          },
        }),
      };
    },
  };
  return { client: client as unknown as SupabaseClient<Database>, writes };
}

describe("chore emails setting", () => {
  it("is on with no row, and follows a saved row", () => {
    expect(choreEmailsFromRow(null)).toBe(true);
    expect(choreEmailsFromRow({ chore_emails: false })).toBe(false);
    expect(choreEmailsFromRow({ chore_emails: true })).toBe(true);
  });

  it("shows the change, then goes back with a message when saving fails", async () => {
    const shown: boolean[] = [];
    const onError = vi.fn();
    const ok = await saveOptimistically(true, false, (v) => shown.push(v), async () => ({ message: "offline" }), onError);
    expect(ok).toBe(false);
    expect(shown).toEqual([false, true]);
    expect(onError).toHaveBeenCalledWith({ message: "offline" });
  });

  it("goes back when the save throws, too", async () => {
    const shown: boolean[] = [];
    const onError = vi.fn();
    await saveOptimistically(true, false, (v) => shown.push(v), () => Promise.reject(new Error("network")), onError);
    expect(shown).toEqual([false, true]);
    expect(onError).toHaveBeenCalledWith({ message: "network" });
  });

  it("keeps the change when saving works", async () => {
    const shown: boolean[] = [];
    const onError = vi.fn();
    expect(await saveOptimistically(true, false, (v) => shown.push(v), async () => null, onError)).toBe(true);
    expect(shown).toEqual([false]);
    expect(onError).not.toHaveBeenCalled();
  });
});

describe("writeNotificationSettings", () => {
  it("inserts only the values given, with the time zone, when there's no row", async () => {
    const { client, writes } = fakeClient();
    expect(await writeNotificationSettings(client, { chore_emails: false }, false, "America/Chicago")).toEqual({ error: null, exists: true });
    expect(writes).toEqual([{ op: "insert", values: { chore_emails: false, time_zone: "America/Chicago" } }]);
  });

  it("updates an existing row, leaving other settings alone", async () => {
    const { client, writes } = fakeClient();
    await writeNotificationSettings(client, { chore_emails: false }, true, "America/Chicago");
    expect(writes).toHaveLength(1);
    expect(writes[0].op).toBe("update");
    expect(Object.keys(writes[0].values).sort()).toEqual(["chore_emails", "time_zone", "updated_at"]);
  });

  it("updates instead when another screen made the row first", async () => {
    const { client, writes } = fakeClient({ insert: [{ code: "23505", message: "duplicate" }] });
    expect(await writeNotificationSettings(client, { email_enabled: true }, false, "UTC")).toEqual({ error: null, exists: true });
    expect(writes.map((w) => w.op)).toEqual(["insert", "update"]);
  });

  it("saves without the time zone when the database doesn't know it", async () => {
    const { client, writes } = fakeClient({ update: [{ code: "23514", message: "check" }] });
    expect((await writeNotificationSettings(client, { chore_emails: true }, true, "Mars/Base")).error).toBeNull();
    expect(writes[1].values).not.toHaveProperty("time_zone");
    expect(writes[1].values).toHaveProperty("chore_emails", true);
  });

  it("reports a failed save", async () => {
    const { client } = fakeClient({ insert: [{ code: "42501", message: "denied" }] });
    expect(await writeNotificationSettings(client, { chore_emails: false }, false, "UTC")).toEqual({
      error: { code: "42501", message: "denied" },
      exists: false,
    });
  });
});

describe("saveTimeZoneIfMissing", () => {
  it("saves the time zone, and nothing else, when there's no row", async () => {
    const { client, writes } = fakeClient({ row: null });
    expect(await saveTimeZoneIfMissing(client, "Asia/Tokyo")).toBe("saved");
    expect(writes).toEqual([{ op: "insert", values: { time_zone: "Asia/Tokyo" } }]);
  });

  it("never touches a saved row", async () => {
    const { client, writes } = fakeClient({ row: { user_id: "me" } });
    expect(await saveTimeZoneIfMissing(client, "Asia/Tokyo")).toBe("already_saved");
    expect(writes).toEqual([]);
  });

  it("does nothing without a time zone, and keeps a row another tab made first", async () => {
    const empty = fakeClient();
    expect(await saveTimeZoneIfMissing(empty.client, null)).toBe("unknown_zone");
    expect(empty.writes).toEqual([]);
    const raced = fakeClient({ insert: [{ code: "23505", message: "duplicate" }] });
    expect(await saveTimeZoneIfMissing(raced.client, "UTC")).toBe("already_saved");
    expect(raced.writes.map((w) => w.op)).toEqual(["insert"]);
  });

  it("never throws, and doesn't write after a failed read", async () => {
    const { client, writes } = fakeClient({ selectError: { message: "offline" } });
    expect(await saveTimeZoneIfMissing(client, "UTC")).toBe("failed");
    expect(writes).toEqual([]);
    const throwing = { from: () => { throw new Error("boom"); } } as unknown as SupabaseClient<Database>;
    expect(await saveTimeZoneIfMissing(throwing, "UTC")).toBe("failed");
  });
});
