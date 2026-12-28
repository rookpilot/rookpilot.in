import { calendarHref, type CalendarView } from "@/lib/calendar";
import type { ISODate } from "@/lib/domain/models";

export const SCHEDULE_PATH = "/app/schedule";

export function scheduleHref(view: CalendarView, date?: ISODate): string {
  return calendarHref(SCHEDULE_PATH, view, date);
}
