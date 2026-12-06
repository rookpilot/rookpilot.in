import * as z from "zod";
import {
  addDays,
  createEvent,
  deleteEvent,
  formatEventTime,
  getCalendarTimeZone,
  getEvent,
  isDateOnly,
  listCalendars,
  listEvents,
  toTimestamp,
  updateEvent,
  type Calendar,
  type CalendarEvent,
} from "@/lib/google/calendar";
import { defineTool, type Choices, type ToolContext } from "./define";

// Google Calendar, only when the person has connected it in Settings. Reads cover every calendar
// they show in Google Calendar; changes go on one calendar they can edit. These are separate from
// Rookpilot's own schedules and reminders.

export const CALENDAR_NOT_CONNECTED = "Google Calendar isn't connected anymore. Ask them to reconnect it in Settings.";
/** Said when Rookpilot can only see the main calendar (connected before the calendar list scope). */
export const ONLY_MAIN_CALENDAR =
  "Only their main calendar is available. To use their other calendars, they can switch Google Calendar off and on in Settings and approve the new permission.";
/** Most events one list returns. */
export const MAX_EVENTS = 50;
/** How far a list looks ahead when Claude doesn't say. */
const DEFAULT_DAYS = 7;

async function token(ctx: ToolContext): Promise<string> {
  const value = await ctx.googleToken("calendar");
  if (!value) throw new Error(CALENDAR_NOT_CONNECTED);
  return value;
}

type CalendarSet = { calendars: Calendar[]; limited: boolean };
const MAIN_ONLY: Calendar = { id: "primary", name: "Main calendar", primary: true, writable: true, selected: true };

/** The person's calendars, looked up once per round of tool calls. */
const calendarCache = new WeakMap<ToolContext, Promise<CalendarSet>>();
function calendarsFor(ctx: ToolContext, access: string): Promise<CalendarSet> {
  let found = calendarCache.get(ctx);
  if (!found) {
    found = listCalendars(access).then((calendars) => (calendars ? { calendars, limited: false } : { calendars: [MAIN_ONLY], limited: true }));
    calendarCache.set(ctx, found);
    found.catch(() => calendarCache.delete(ctx));
  }
  return found;
}

/** "primary" or a calendar's own id. */
const findCalendar = (set: CalendarSet, id: string) => set.calendars.find((c) => c.id === id || (id === "primary" && c.primary));

async function timeZoneOf(access: string, set: CalendarSet, calendarId: string): Promise<string> {
  return findCalendar(set, calendarId)?.timeZone ?? getCalendarTimeZone(access, calendarId);
}

const time = (what: string) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/, "Use YYYY-MM-DD or YYYY-MM-DDTHH:MM")
    .describe(`${what}: YYYY-MM-DD for an all-day event, or YYYY-MM-DDTHH:MM in the person's local time.`);

const eventId = z.string().min(1).describe("The event's id. Look it up with list_calendar_events first.");
const eventCalendar = z.string().min(1).describe("The calendar_id list_calendar_events gave for this event.");

const fields = {
  title: z.string().min(1).describe('What the event is, like "Plumber visit".'),
  start: time("When it starts"),
  end: time("When it ends. For an all-day event, the last day (the same as start for one day)"),
  all_day: z.boolean().optional().describe("true for an all-day event. Defaults to true when start is a date without a time."),
  location: z.string().optional(),
  description: z.string().optional().describe("Notes on the event."),
};

export const listCalendarsTool = defineTool({
  name: "list_calendars",
  kind: "read",
  requires: "calendar",
  description: "List the Google calendars the person can add events to (like Work or Gym), main one first. Use it to pick the calendar a new event fits.",
  input: z.object({}),
  run: async (_input, ctx) => {
    const set = await calendarsFor(ctx, await token(ctx));
    return {
      calendars: set.calendars.filter((c) => c.writable).map((c) => ({ id: c.primary ? "primary" : c.id, name: c.name, ...(c.primary && { main: true }) })),
      ...(set.limited && { note: ONLY_MAIN_CALENDAR }),
    };
  },
});

export const listCalendarEvents = defineTool({
  name: "list_calendar_events",
  kind: "read",
  requires: "calendar",
  description: `List events on the person's Google calendars, soonest first, from every calendar they show unless you pass calendar_id. Defaults to the next ${DEFAULT_DAYS} days. Use this to answer "what's on my calendar?" and to find an event's id and calendar before changing it.`,
  input: z.object({
    start: time("From").optional(),
    end: time("Until (a date includes that whole day)").optional(),
    query: z.string().optional().describe("Only events matching these words, like a title or place."),
    calendar_id: z.string().optional().describe("Only this calendar (an id from list_calendars)."),
  }),
  run: async (input, ctx) => {
    const access = await token(ctx);
    const set = await calendarsFor(ctx, access);
    const timeZone = await timeZoneOf(access, set, "primary");
    const from = toTimestamp(input.start ?? ctx.today, timeZone);
    const until = toTimestamp(input.end ? (isDateOnly(input.end) ? addDays(input.end, 1) : input.end) : addDays(ctx.today, DEFAULT_DAYS), timeZone);

    const targets = input.calendar_id ? [findCalendar(set, input.calendar_id) ?? { ...MAIN_ONLY, id: input.calendar_id, name: input.calendar_id }] : set.calendars.filter((c) => c.selected);
    const results = await Promise.allSettled(
      targets.map(async (calendar) => {
        const { events, more } = await listEvents(access, { calendarId: calendar.id, timeMin: from, timeMax: until, query: input.query, max: MAX_EVENTS });
        return { events: events.map((event) => withCalendar(event, calendar)), more };
      }),
    );
    // One calendar failing (say a shared one was removed) shouldn't hide the rest.
    const failed = targets.filter((_, i) => results[i].status === "rejected");
    if (failed.length === targets.length && results[0]?.status === "rejected") throw results[0].reason;
    const found = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));

    const all = found.flatMap((r) => r.events).sort((a, b) => startsAt(a, timeZone) - startsAt(b, timeZone));
    const more = all.length > MAX_EVENTS || found.some((r) => r.more);
    const notes = [
      more && `Only the first ${MAX_EVENTS} events. Narrow the dates to see the rest.`,
      failed.length > 0 && `Couldn't read ${failed.map((c) => c.name).join(", ")}.`,
      set.limited && !input.calendar_id && ONLY_MAIN_CALENDAR,
    ].filter(Boolean);
    return { time_zone: timeZone, events: all.slice(0, MAX_EVENTS), ...(notes.length > 0 && { note: notes.join(" ") }) };
  },
});

export const createCalendarEvent = defineTool({
  name: "create_calendar_event",
  kind: "write",
  requires: "calendar",
  description:
    'Add an event to one of the person\'s Google calendars. Nobody else is invited or emailed. Put it on the calendar it fits (a gym class on their gym calendar, from list_calendars), or "primary" for their main calendar. If you picked the calendar yourself and it isn\'t clear from what they said, set guessed to true.',
  input: z.object({ calendar_id: z.string().min(1).describe('The calendar to add it to: an id from list_calendars, or "primary".'), ...fields }),
  choices: async (_input, ctx) => calendarChoices(ctx, true),
  run: async ({ calendar_id, ...event }, ctx) => {
    const access = await token(ctx);
    const set = await calendarsFor(ctx, access);
    const calendar = findCalendar(set, calendar_id);
    if (calendar && !calendar.writable) throw new Error(`"${calendar.name}" is view-only, so events can't be added to it. Pick one from list_calendars.`);
    const created = await createEvent(access, calendar_id, event, await timeZoneOf(access, set, calendar_id));
    return withCalendar(created, calendar ?? { id: calendar_id, name: calendar_id, primary: false });
  },
});

export const updateCalendarEvent = defineTool({
  name: "update_calendar_event",
  kind: "write",
  requires: "calendar",
  description: "Change an event on the person's Google Calendar. Only send the fields that change. When moving it, send both start and end.",
  input: z.object({ event_id: eventId, calendar_id: eventCalendar, ...partial(fields) }),
  record: async (input, ctx) => cardName(await eventDetails(input.calendar_id, input.event_id, ctx)),
  choices: async (_input, ctx) => calendarChoices(ctx, false),
  run: async ({ event_id, calendar_id, ...changes }, ctx) => {
    const access = await token(ctx);
    const set = await calendarsFor(ctx, access);
    const updated = await updateEvent(access, calendar_id, event_id, changes, await timeZoneOf(access, set, calendar_id));
    return withCalendar(updated, findCalendar(set, calendar_id) ?? { id: calendar_id, name: calendar_id, primary: false });
  },
});

export const deleteCalendarEvent = defineTool({
  name: "delete_calendar_event",
  kind: "delete",
  requires: "calendar",
  description: "Delete an event from the person's Google Calendar.",
  input: z.object({ event_id: eventId, calendar_id: eventCalendar }),
  record: async (input, ctx) => cardName(await eventDetails(input.calendar_id, input.event_id, ctx)),
  effects: async (input, ctx) => {
    const event = await eventDetails(input.calendar_id, input.event_id, ctx);
    return event ? `Deletes "${event.title}" (${event.when}) from ${event.calendar}.` : undefined;
  },
  choices: async (_input, ctx) => calendarChoices(ctx, false),
  run: async (input, ctx) => {
    await deleteEvent(await token(ctx), input.calendar_id, input.event_id);
    return { deleted: input.event_id };
  },
});

function partial<T extends Record<string, z.ZodType>>(shape: T) {
  return Object.fromEntries(Object.entries(shape).map(([key, value]) => [key, value.optional()])) as { [K in keyof T]: z.ZodOptional<T[K]> };
}

/** Tags an event with its calendar, so Claude can say where it is and change it there. */
function withCalendar(event: CalendarEvent, calendar: Pick<Calendar, "id" | "name" | "primary">) {
  return { ...event, calendar_id: calendar.primary ? "primary" : calendar.id, calendar: calendar.name };
}

/** When an event starts, for sorting events from several calendars. All-day events start at midnight. */
function startsAt(event: CalendarEvent, timeZone: string): number {
  return new Date(event.all_day ? toTimestamp(event.start, timeZone) : event.start).getTime();
}

/**
 * The calendar field on the confirm card, by name. On a new event the person can switch it to any
 * calendar they can edit. Empty if the calendars can't be read.
 */
async function calendarChoices(ctx: ToolContext, editable: boolean): Promise<Choices> {
  try {
    const set = await calendarsFor(ctx, await token(ctx));
    const calendars = editable ? set.calendars.filter((c) => c.writable) : set.calendars;
    const options = calendars.map((c) => ({ value: c.primary ? "primary" : c.id, label: c.name, ...(c.primary && { aliases: [c.id] }) }));
    return { calendar_id: { options, editable: editable && !set.limited && options.length > 1 } };
  } catch {
    return {};
  }
}

/** The event's title, time and calendar, for the confirm card. Undefined if it can't be read. */
async function eventDetails(calendarId: string, id: string, ctx: ToolContext): Promise<{ title: string; when: string; calendar: string } | undefined> {
  try {
    const access = await token(ctx);
    const set = await calendarsFor(ctx, access);
    const [event, timeZone] = await Promise.all([getEvent(access, calendarId, id), timeZoneOf(access, set, calendarId)]);
    return { title: event.title, when: formatEventTime(event, timeZone), calendar: findCalendar(set, calendarId)?.name ?? "Google Calendar" };
  } catch {
    return undefined;
  }
}

/** "Dentist · Sat, Dec 6, 3:00 – 4:00 PM" */
const cardName = (event: { title: string; when: string } | undefined) => event && `${event.title} · ${event.when}`;
