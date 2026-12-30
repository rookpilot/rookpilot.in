"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { createClient } from "@/lib/supabase/client";

import { choreEmailsFromRow, saveOptimistically, writeNotificationSettings } from "../notification-settings";
import { browserTimeZone } from "../reminders";

/**
 * Whether the person gets chore emails, from public.notification_settings: on unless they
 * turned it off. Null while loading. Used on My chores and in Settings; both change the same
 * value. Saving writes only this value (and the time zone), so building reminders stay as they are.
 */
export function useChoreEmails() {
  const [on, setOn] = useState<boolean | null>(null);
  // Whether a row exists yet: the first save inserts it, later ones update it.
  const saved = useRef(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error } = await createClient().from("notification_settings").select("chore_emails").maybeSingle();
      if (cancelled) return;
      if (error) console.error("Loading chore email settings failed", error);
      saved.current = Boolean(data);
      setOn(choreEmailsFromRow(data));
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /** Shows the change right away, and goes back with a message if saving fails. */
  async function save(next: boolean) {
    await saveOptimistically(on, next, setOn, async () => {
      const { error, exists } = await writeNotificationSettings(createClient(), { chore_emails: next }, saved.current, browserTimeZone());
      saved.current = exists;
      return error;
    }, (error) => {
      console.error("Saving chore email settings failed", error);
      toast.error("Couldn't save that. Try again.");
    });
  }

  return { on, save };
}
