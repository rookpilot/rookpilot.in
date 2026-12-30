"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { createClient } from "@/lib/supabase/client";

import { saveOptimistically, writeNotificationSettings } from "../notification-settings";
import { browserTimeZone, fromRow, type ReminderSettings } from "../reminders";

/**
 * The person's reminder settings, from public.notification_settings. Null while loading.
 * Every save also stores the browser's time zone, so reminders follow the person's own day.
 * The row may already exist before Settings is first opened (the app saves the time zone, and
 * My chores saves chore emails); it's read like any other, with building reminders still off.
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
    await saveOptimistically(settings, next, setSettings, () => write(next), (error) => {
      console.error("Saving reminder settings failed", error);
      toast.error("Couldn't save that. Try again.");
    });
  }

  /** Writes only these two values (and the time zone), so chore emails stay as they are. */
  async function write(next: ReminderSettings) {
    const values = { email_enabled: next.emailEnabled, milestones: next.milestones };
    const { error, exists } = await writeNotificationSettings(createClient(), values, saved.current, browserTimeZone());
    saved.current = exists;
    return error;
  }

  return { settings, save };
}
