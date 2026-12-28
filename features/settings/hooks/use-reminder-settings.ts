"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { createClient } from "@/lib/supabase/client";

import { browserTimeZone, fromRow, type ReminderSettings } from "../reminders";

/**
 * The person's reminder settings, from public.notification_settings. Null while loading.
 * Every save also stores the browser's time zone, so reminders follow the person's own day.
 */
export function useReminderSettings() {
  const [settings, setSettings] = useState<ReminderSettings | null>(null);
  // Whether a row exists yet: the first save inserts it, later ones update it.
  const saved = useRef(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error } = await createClient().from("notification_settings").select("email_enabled, milestones").maybeSingle();
      if (cancelled) return;
      if (error) console.error("Loading reminder settings failed", error);
      saved.current = Boolean(data);
      setSettings(fromRow(data));
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /** Shows the change right away, and goes back if saving fails. */
  async function save(next: ReminderSettings) {
    const previous = settings;
    setSettings(next);
    const error = await write(next);
    if (error) {
      console.error("Saving reminder settings failed", error);
      toast.error("Couldn't save that. Try again.");
      setSettings(previous);
    }
  }

  async function write(next: ReminderSettings) {
    const supabase = createClient();
    const values = { email_enabled: next.emailEnabled, milestones: next.milestones };
    const timeZone = browserTimeZone();
    const send = (withZone: boolean) => {
      const row = withZone && timeZone ? { ...values, time_zone: timeZone } : values;
      return saved.current
        ? // Row-level security limits this to the person's own row; the filter is only there because updates need one.
          supabase.from("notification_settings").update({ ...row, updated_at: new Date().toISOString() }).not("user_id", "is", null)
        : supabase.from("notification_settings").insert(row);
    };
    let { error } = await send(true);
    // A time zone the database doesn't know is refused: keep the old one and save the rest.
    if (error?.code === "23514" && timeZone) ({ error } = await send(false));
    if (!error) saved.current = true;
    return error;
  }

  return { settings, save };
}
