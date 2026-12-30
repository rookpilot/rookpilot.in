// Saving a person's row in public.notification_settings, shared by building reminders
// (Settings → Reminders), chore emails (My chores and Settings) and the time zone saved when
// someone opens the app. Each screen changes only its own values, so they never undo each other.

import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";

type Client = SupabaseClient<Database>;
type Row = Database["public"]["Tables"]["notification_settings"]["Row"];
export type SettingsValues = Partial<Pick<Row, "email_enabled" | "milestones" | "chore_emails">>;

/** The off switch's wording, the same on My chores and in Settings. */
export const CHORE_EMAILS_LABEL = "Email me about my chores";
export const CHORE_EMAILS_DESCRIPTION = "On the day it's due, and if it goes overdue.";

/** Chore emails are on unless the person turned them off, even with no row at all. */
export const choreEmailsFromRow = (row: Pick<Row, "chore_emails"> | null): boolean => row?.chore_emails ?? true;

type Failure = { code?: string; message: string } | null;

/**
 * Saves some settings, with the browser's time zone, so reminders follow the person's own day.
 * `exists` is whether the row is known to exist: then it's updated, otherwise inserted. If
 * another screen made the row in the meantime, the insert is refused and it updates instead.
 * Returns the error, if any, and whether the row exists now.
 */
export async function writeNotificationSettings(
  supabase: Client,
  values: SettingsValues,
  exists: boolean,
  timeZone: string | null,
): Promise<{ error: Failure; exists: boolean }> {
  let known = exists;
  const send = async (withZone: boolean): Promise<Failure> => {
    const row = withZone && timeZone ? { ...values, time_zone: timeZone } : values;
    // Row-level security limits this to the person's own row; the filter is only there because updates need one.
    const update = async () =>
      (await supabase.from("notification_settings").update({ ...row, updated_at: new Date().toISOString() }).not("user_id", "is", null)).error;
    if (known) return update();
    const { error } = await supabase.from("notification_settings").insert(row);
    if (error?.code !== "23505") return error;
    known = true;
    return update();
  };
  let error = await send(true);
  // A time zone the database doesn't know is refused: keep the old one and save the rest.
  if (error?.code === "23514" && timeZone) error = await send(false);
  return { error, exists: known || !error };
}

export type TimeZoneOutcome = "saved" | "already_saved" | "unknown_zone" | "failed";

/**
 * Saves the browser's time zone if the person has no settings row yet, so chore emails use
 * their own day. Never changes a saved row, and never turns anything on: a new row gets the
 * defaults (building reminders off, chore emails on). Never throws.
 */
export async function saveTimeZoneIfMissing(supabase: Client, timeZone: string | null): Promise<TimeZoneOutcome> {
  if (!timeZone) return "unknown_zone";
  try {
    const { data, error } = await supabase.from("notification_settings").select("user_id").maybeSingle();
    if (error) return "failed";
    if (data) return "already_saved";
    const inserted = await supabase.from("notification_settings").insert({ time_zone: timeZone });
    // Another tab or screen made the row first: theirs stays.
    if (inserted.error?.code === "23505") return "already_saved";
    if (inserted.error?.code === "23514") return "unknown_zone";
    return inserted.error ? "failed" : "saved";
  } catch {
    return "failed";
  }
}

/**
 * Shows `next` right away, then writes it. If writing fails, shows `previous` again and calls
 * `onError`. Returns whether it saved.
 */
export async function saveOptimistically<T>(
  previous: T,
  next: T,
  show: (value: T) => void,
  write: () => Promise<Failure>,
  onError: (error: NonNullable<Failure>) => void,
): Promise<boolean> {
  show(next);
  const error = await write().catch((thrown: unknown) => ({ message: thrown instanceof Error ? thrown.message : String(thrown) }));
  if (!error) return true;
  show(previous);
  onError(error);
  return false;
}
