"use client";

import { useRouter, useSearchParams } from "next/navigation";

import { useLocalPreference } from "@/hooks/use-local-preference";
import { calendarHref, isCalendarView, type CalendarView } from "@/lib/calendar";
import type { ISODate } from "@/lib/domain/models";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

interface CalendarViewOptions {
  /** The page's address, like "/app/schedule". */
  path: string;
  /** Where this page remembers its last view, so each page keeps its own. */
  storageKey: string;
  /** The view before anything is picked. */
  defaultView: CalendarView;
  today: ISODate;
}

/**
 * Which view and which week or month a calendar page shows. Both live in the URL so
 * back and links work, next to anything else the page keeps there. With no view in the URL,
 * the last one picked on that page is used.
 */
export function useCalendarView({ path, storageKey, defaultView, today }: CalendarViewOptions) {
  const router = useRouter();
  const params = useSearchParams();
  const [stored, setStored] = useLocalPreference(storageKey);

  const viewParam = params.get("view");
  const dateParam = params.get("date");
  const view: CalendarView = isCalendarView(viewParam) ? viewParam : isCalendarView(stored) ? stored : defaultView;
  const anchor: ISODate = dateParam && ISO_DATE.test(dateParam) ? dateParam : today;

  // Anything else in the URL, like the Chores tab's ?person=, stays.
  const go = (nextView: CalendarView, date: ISODate) => {
    const [, query] = calendarHref(path, nextView, date).split("?");
    const next = new URLSearchParams(query);
    params.forEach((value, key) => {
      if (key !== "view" && key !== "date") next.set(key, value);
    });
    router.replace(`${path}?${next}`, { scroll: false });
  };

  return {
    view,
    anchor,
    setView(next: CalendarView) {
      setStored(next);
      go(next, anchor);
    },
    goTo: (date: ISODate) => go(view, date),
    /** Opens the week containing a day, from a month's "+2 more". */
    showWeek(date: ISODate) {
      setStored("week");
      go("week", date);
    },
  };
}
