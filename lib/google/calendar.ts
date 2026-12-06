// A small Google Calendar API v3 client for the agent's calendar tools, with plain fetch.
// Every events call takes a calendar id; "primary" is the person's main calendar.
// https://developers.google.com/workspace/calendar/api/v3/reference/events

const API = "https://www.googleapis.com/calendar/v3";
const eventsUrl = (calendarId: string) => `${API}/calendars/${encodeURIComponent(calendarId)}/events`;

/** One of the person's calendars. */
export type Calendar = {
  id: string;
  /** Their own name for it if they set one, else the calendar's. */
  name: string;
  primary: boolean;
  /** They can add and change events on it. */
  writable: boolean;
  /** Shown in their Google Calendar (ticked in the side list). */
  selected: boolean;
  timeZone?: string;
};

type GoogleCalendarListEntry = { id: string; summary?: string; summaryOverride?: string; primary?: boolean; accessRole?: string; selected?: boolean; timeZone?: string };

/** A plain-words error from Google Calendar. The message is written for Claude to pass on. */
export class GoogleCalendarError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "GoogleCalendarError";
  }
}

/** An event as Claude sees it. All-day events use dates, and `end` is the last day (not the day after). */
export type CalendarEvent = {
  id: string;
  title: string;
  start: string;
  end: string;
  all_day: boolean;
  location?: string;
  description?: string;
  link?: string;
};

type GoogleTime = { date?: string; dateTime?: string; timeZone?: string };
type GoogleEvent = { id: string; summary?: string; start?: GoogleTime; end?: GoogleTime; location?: string; description?: string; htmlLink?: string };

/** What a create or update sends. Start and end are dates (all-day) or local times in the calendar's zone. */
export type EventFields = { title?: string; start?: string; end?: string; all_day?: boolean; location?: string; description?: string };

async function request<T>(token: string, url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.body ? { "Content-Type": "application/json" } : {}), ...init.headers },
    cache: "no-store",
  });
  if (response.ok) return (response.status === 204 ? undefined : await response.json()) as T;
  if (response.status === 401) throw new GoogleCalendarError(401, "Google Calendar didn't accept Rookpilot's access. Ask them to reconnect it in Settings.");
  if (response.status === 403) throw new GoogleCalendarError(403, "Google Calendar didn't allow that. Rookpilot can only change events on calendars they can edit.");
  if (response.status === 404 || response.status === 410) throw new GoogleCalendarError(response.status, "That event wasn't found in Google Calendar. List the events again to get its id.");
  const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
  throw new GoogleCalendarError(response.status, `Google Calendar couldn't do that${body?.error?.message ? `: ${body.error.message}` : "."}`);
}

/**
 * The calendar's own time zone. Read from an event list, which the calendar.events scope allows
 * (calendars.get needs a broader scope than we ask for).
 */
export async function getCalendarTimeZone(token: string, calendarId = "primary"): Promise<string> {
  const data = await request<{ timeZone?: string }>(token, `${eventsUrl(calendarId)}?maxResults=1`);
  return data.timeZone ?? "UTC";
}

/**
 * The person's calendars, main one first. Null if Rookpilot doesn't have the calendar list scope
 * (people who connected Calendar before it was asked for).
 */
export async function listCalendars(token: string): Promise<Calendar[] | null> {
  try {
    const data = await request<{ items?: GoogleCalendarListEntry[] }>(token, `${API}/users/me/calendarList?minAccessRole=reader`);
    return (data.items ?? [])
      .map((entry) => ({
        id: entry.id,
        name: entry.summaryOverride || entry.summary || entry.id,
        primary: entry.primary === true,
        writable: entry.accessRole === "owner" || entry.accessRole === "writer",
        selected: entry.selected === true || entry.primary === true,
        ...(entry.timeZone && { timeZone: entry.timeZone }),
      }))
      .sort((a, b) => Number(b.primary) - Number(a.primary));
  } catch (error) {
    if (error instanceof GoogleCalendarError && error.status === 403) return null;
    throw error;
  }
}

/** Events that overlap [timeMin, timeMax), soonest first, recurring events expanded. */
export async function listEvents(token: string, options: { timeMin: string; timeMax: string; query?: string; max: number; calendarId?: string }): Promise<{ events: CalendarEvent[]; timeZone: string; more: boolean }> {
  const params = new URLSearchParams({
    timeMin: options.timeMin,
    timeMax: options.timeMax,
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: String(options.max),
  });
  if (options.query) params.set("q", options.query);
  const data = await request<{ items?: GoogleEvent[]; timeZone?: string; nextPageToken?: string }>(token, `${eventsUrl(options.calendarId ?? "primary")}?${params}`);
  return { events: (data.items ?? []).map(toCalendarEvent), timeZone: data.timeZone ?? "UTC", more: Boolean(data.nextPageToken) };
}

export async function getEvent(token: string, calendarId: string, id: string): Promise<CalendarEvent> {
  return toCalendarEvent(await request<GoogleEvent>(token, `${eventsUrl(calendarId)}/${encodeURIComponent(id)}`));
}

/** Never emails anyone (sendUpdates=none). */
export async function createEvent(token: string, calendarId: string, fields: EventFields & { title: string; start: string; end: string }, timeZone: string): Promise<CalendarEvent> {
  const event = await request<GoogleEvent>(token, `${eventsUrl(calendarId)}?sendUpdates=none`, { method: "POST", body: JSON.stringify(toGoogleBody(fields, timeZone)) });
  return toCalendarEvent(event);
}

/** Changes only the given fields (PATCH). Never emails anyone. */
export async function updateEvent(token: string, calendarId: string, id: string, fields: EventFields, timeZone: string): Promise<CalendarEvent> {
  const event = await request<GoogleEvent>(token, `${eventsUrl(calendarId)}/${encodeURIComponent(id)}?sendUpdates=none`, {
    method: "PATCH",
    body: JSON.stringify(toGoogleBody(fields, timeZone)),
  });
  return toCalendarEvent(event);
}

export async function deleteEvent(token: string, calendarId: string, id: string): Promise<void> {
  await request<void>(token, `${eventsUrl(calendarId)}/${encodeURIComponent(id)}?sendUpdates=none`, { method: "DELETE" });
}

// Times

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const HAS_OFFSET = /(Z|[+-]\d{2}:?\d{2})$/i;

export const isDateOnly = (value: string) => DATE.test(value);

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The zone's UTC offset at an instant, like "-08:00". */
function offsetAt(instant: Date, timeZone: string): string {
  const name = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" }).formatToParts(instant).find((part) => part.type === "timeZoneName")?.value ?? "GMT";
  const offset = name.replace("GMT", "");
  return offset === "" ? "+00:00" : offset;
}

const offsetMinutes = (offset: string) => {
  const [, sign, h, m] = /([+-])(\d{2}):?(\d{2})/.exec(offset) ?? [, "+", "00", "00"];
  return (sign === "-" ? -1 : 1) * (Number(h) * 60 + Number(m));
};

/**
 * A date or local time in `timeZone` as an RFC 3339 timestamp with an offset, which events.list
 * needs. A date means midnight. Values that already have an offset are kept.
 */
export function toTimestamp(value: string, timeZone: string): string {
  if (HAS_OFFSET.test(value)) return value;
  const local = isDateOnly(value) ? `${value}T00:00:00` : value.length === 16 ? `${value}:00` : value;
  // Guess with the offset at that wall time read as UTC, then correct once for DST changes.
  const asUtc = new Date(`${local}Z`);
  let offset = offsetAt(asUtc, timeZone);
  offset = offsetAt(new Date(asUtc.getTime() - offsetMinutes(offset) * 60_000), timeZone);
  return `${local}${offset}`;
}

function toGoogleBody(fields: EventFields, timeZone: string) {
  const body: Record<string, unknown> = {};
  if (fields.title !== undefined) body.summary = fields.title;
  if (fields.location !== undefined) body.location = fields.location;
  if (fields.description !== undefined) body.description = fields.description;

  const allDay = fields.all_day ?? (fields.start ? isDateOnly(fields.start) : fields.end ? isDateOnly(fields.end) : undefined);
  // Setting one kind of time clears the other, so an event can switch between all-day and timed.
  const time = (value: string, end: boolean): GoogleTime | Record<string, unknown> =>
    allDay ? { date: end ? addDays(value.slice(0, 10), 1) : value.slice(0, 10), dateTime: null, timeZone: null } : { dateTime: isDateOnly(value) ? `${value}T00:00:00` : value, timeZone, date: null };
  if (fields.start) body.start = time(fields.start, false);
  if (fields.end) body.end = time(fields.end, true);
  return body;
}

function toCalendarEvent(event: GoogleEvent): CalendarEvent {
  const allDay = Boolean(event.start?.date);
  const start = event.start?.date ?? event.start?.dateTime ?? "";
  const end = allDay && event.end?.date ? addDays(event.end.date, -1) : (event.end?.dateTime ?? event.end?.date ?? start);
  return {
    id: event.id,
    title: event.summary ?? "(No title)",
    start,
    end,
    all_day: allDay,
    ...(event.location && { location: event.location }),
    ...(event.description && { description: event.description }),
    ...(event.htmlLink && { link: event.htmlLink }),
  };
}

/** "Sat, Dec 6, 3:00 – 4:00 PM" or "Sat, Dec 6" for an all-day event, in the calendar's zone. */
export function formatEventTime(event: Pick<CalendarEvent, "start" | "end" | "all_day">, timeZone?: string): string {
  if (event.all_day) {
    const day = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
    return event.end && event.end !== event.start ? `${day(event.start)} – ${day(event.end)}` : day(event.start);
  }
  const start = new Date(event.start);
  const end = new Date(event.end);
  if (Number.isNaN(start.getTime())) return event.start;
  const date = start.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone });
  const time = (d: Date) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone });
  return Number.isNaN(end.getTime()) ? `${date}, ${time(start)}` : `${date}, ${time(start)} – ${time(end)}`;
}
