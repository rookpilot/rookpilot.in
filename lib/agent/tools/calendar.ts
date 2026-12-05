import * as z from "zod";
import {
  addDays,
  createEvent,
  deleteEvent,
  formatEventTime,
  getCalendarTimeZone,
  getEvent,
  isDateOnly,
  listEvents,
  toTimestamp,
  updateEvent,
} from "@/lib/google/calendar";
import { defineTool, type ToolContext } from "./define";

// Google Calendar: the person's primary calendar, only when they've connected it in Settings.
// These are separate from Rookpilot's own schedules and reminders.

export const CALENDAR_NOT_CONNECTED = "Google Calendar isn't connected anymore. Ask them to reconnect it in Settings.";
/** Most events one list returns. */
export const MAX_EVENTS = 50;
/** How far a list looks ahead when Claude doesn't say. */
const DEFAULT_DAYS = 7;

async function token(ctx: ToolContext): Promise<string> {
  const value = await ctx.googleToken("calendar");
  if (!value) throw new Error(CALENDAR_NOT_CONNECTED);
  return value;
}

const time = (what: string) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/, "Use YYYY-MM-DD or YYYY-MM-DDTHH:MM")
    .describe(`${what}: YYYY-MM-DD for an all-day event, or YYYY-MM-DDTHH:MM in the person's local time.`);

const eventId = z.string().min(1).describe("The event's id. Look it up with list_calendar_events first.");

const fields = {
  title: z.string().min(1).describe('What the event is, like "Plumber visit".'),
  start: time("When it starts"),
  end: time("When it ends. For an all-day event, the last day (the same as start for one day)"),
  all_day: z.boolean().optional().describe("true for an all-day event. Defaults to true when start is a date without a time."),
  location: z.string().optional(),
  description: z.string().optional().describe("Notes on the event."),
};

export const listCalendarEvents = defineTool({
  name: "list_calendar_events",
  kind: "read",
  requires: "calendar",
  description: `List events on the person's Google Calendar, soonest first. Defaults to the next ${DEFAULT_DAYS} days. Use this to answer "what's on my calendar?" and to find an event's id before changing it.`,
  input: z.object({
    start: time("From").optional(),
    end: time("Until (a date includes that whole day)").optional(),
    query: z.string().optional().describe("Only events matching these words, like a title or place."),
  }),
  run: async (input, ctx) => {
    const access = await token(ctx);
    const timeZone = await getCalendarTimeZone(access);
    const from = input.start ?? ctx.today;
    const until = input.end ? (isDateOnly(input.end) ? addDays(input.end, 1) : input.end) : addDays(ctx.today, DEFAULT_DAYS);
    const { events, more } = await listEvents(access, { timeMin: toTimestamp(from, timeZone), timeMax: toTimestamp(until, timeZone), query: input.query, max: MAX_EVENTS });
    return { time_zone: timeZone, events, ...(more && { note: `Only the first ${MAX_EVENTS} events. Narrow the dates to see the rest.` }) };
  },
});

export const createCalendarEvent = defineTool({
  name: "create_calendar_event",
  kind: "write",
  requires: "calendar",
  description: "Add an event to the person's Google Calendar. Nobody else is invited or emailed.",
  input: z.object(fields),
  run: async (input, ctx) => {
    const access = await token(ctx);
    return createEvent(access, input, await getCalendarTimeZone(access));
  },
});

export const updateCalendarEvent = defineTool({
  name: "update_calendar_event",
  kind: "write",
  requires: "calendar",
  description: "Change an event on the person's Google Calendar. Only send the fields that change. When moving it, send both start and end.",
  input: z.object({ event_id: eventId, ...partial(fields) }),
  record: async (input, ctx) => cardName(await eventDetails(input.event_id, ctx)),
  run: async ({ event_id, ...changes }, ctx) => {
    const access = await token(ctx);
    return updateEvent(access, event_id, changes, await getCalendarTimeZone(access));
  },
});

export const deleteCalendarEvent = defineTool({
  name: "delete_calendar_event",
  kind: "delete",
  requires: "calendar",
  description: "Delete an event from the person's Google Calendar.",
  input: z.object({ event_id: eventId }),
  record: async (input, ctx) => cardName(await eventDetails(input.event_id, ctx)),
  effects: async (input, ctx) => {
    const event = await eventDetails(input.event_id, ctx);
    return event ? `Deletes "${event.title}" (${event.when}) from Google Calendar.` : undefined;
  },
  run: async (input, ctx) => {
    await deleteEvent(await token(ctx), input.event_id);
    return { deleted: input.event_id };
  },
});

function partial<T extends Record<string, z.ZodType>>(shape: T) {
  return Object.fromEntries(Object.entries(shape).map(([key, value]) => [key, value.optional()])) as { [K in keyof T]: z.ZodOptional<T[K]> };
}

/** The event's title and time, for the confirm card. Undefined if it can't be read. */
async function eventDetails(id: string, ctx: ToolContext): Promise<{ title: string; when: string } | undefined> {
  try {
    const access = await token(ctx);
    const [event, timeZone] = await Promise.all([getEvent(access, id), getCalendarTimeZone(access)]);
    return { title: event.title, when: formatEventTime(event, timeZone) };
  } catch {
    return undefined;
  }
}

/** "Dentist · Sat, Dec 6, 3:00 – 4:00 PM" */
const cardName = (event: { title: string; when: string } | undefined) => event && `${event.title} · ${event.when}`;
