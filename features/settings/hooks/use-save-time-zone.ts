"use client";

import { useEffect } from "react";

import { createClient } from "@/lib/supabase/client";

import { saveTimeZoneIfMissing } from "../notification-settings";
import { browserTimeZone } from "../reminders";

// Once per page load is plenty: a saved time zone is never replaced here.
let started = false;

/**
 * Saves the browser's time zone for someone who has no settings yet, so chore emails arrive on
 * their own "today". Runs once, in the background, after the page has shown: it never blocks or
 * breaks the page, and never changes a setting that's already saved.
 */
export function useSaveTimeZone() {
  useEffect(() => {
    if (started) return;
    started = true;
    let ran = false;
    const timer = setTimeout(() => {
      ran = true;
      void saveTimeZoneIfMissing(createClient(), browserTimeZone()).then((outcome) => {
        if (outcome === "failed") console.warn("Couldn't save your time zone for chore emails. It's tried again next time.");
      });
    }, 1000);
    return () => {
      // Left before it ran (or React's development double run): let the next mount try.
      if (ran) return;
      clearTimeout(timer);
      started = false;
    };
  }, []);
}
