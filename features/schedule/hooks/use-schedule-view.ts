"use client";

import { useCalendarView } from "@/hooks/use-calendar-view";
import type { ISODate } from "@/lib/domain/models";

import { SCHEDULE_PATH } from "../routes";

/** The Schedule's view and date. It opens on the list until another view is picked. */
export function useScheduleView(today: ISODate) {
  return useCalendarView({ path: SCHEDULE_PATH, storageKey: "rookpilot.schedule.view", defaultView: "list", today });
}
