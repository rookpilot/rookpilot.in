import { afterEach, describe, expect, it, vi } from "vitest";
import { CALENDAR_NOT_CONNECTED, ONLY_MAIN_CALENDAR } from "./calendar";
import { fakeToolContext } from "./fakeContext";
import { findTool } from "./index";

// The calendar tools against a fake Google Calendar (fetch is mocked). The fake context's
// today is 2026-11-20 and its token is "token-calendar".

const API = "https://www.googleapis.com/calendar/v3";
const ZONE = "America/Los_Angeles";
const PRIMARY = "pat@example.com";
const GYM = "gym123@group.calendar.google.com";
const HOLIDAYS = "en.usa#holiday@group.v.calendar.google.com";
const events = (calendarId: string) => `${API}/calendars/${encodeURIComponent(calendarId)}/events`;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const CALENDARS = [
  { id: GYM, summary: "Gym", summaryOverride: "Pat - Gym", accessRole: "owner", selected: true, timeZone: ZONE },
  { id: PRIMARY, summary: PRIMARY, primary: true, accessRole: "owner", selected: true, timeZone: ZONE },
  { id: HOLIDAYS, summary: "Holidays", accessRole: "reader", selected: true, timeZone: ZONE },
  { id: "hidden@group.calendar.google.com", summary: "Old", accessRole: "owner", selected: false, timeZone: ZONE },
];

type Route = (url: URL, init: RequestInit) => Response | undefined;

/**
 * A fake Google Calendar. `calendarList` is the list answer (or a 403 if the scope is missing),
 * `routes` answer everything else; unanswered requests get an empty event list.
 */
function fakeGoogle({ calendarList = json({ items: CALENDARS }), routes = [] as Route[] } = {}) {
  const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async (raw, init = {}) => {
    const url = new URL(raw);
    if (url.pathname.endsWith("/users/me/calendarList")) return calendarList.clone();
    for (const route of routes) {
      const answer = route(url, init);
      if (answer) return answer;
    }
    return json({ timeZone: ZONE, items: [] });
  });
  vi.stubGlobal("fetch", fetchMock);
  /** Requests other than the calendar list and time zone lookups. */
  const calls = () =>
    fetchMock.mock.calls
      .map(([raw, init]) => ({ url: new URL(raw), method: init?.method ?? "GET", body: init?.body ? JSON.parse(init.body as string) : undefined, init: init ?? {} }))
      .filter(({ url }) => !url.pathname.endsWith("/calendarList") && url.searchParams.get("maxResults") !== "1");
  return { fetchMock, calls };
}

const on = (calendarId: string, answer: () => Response, method = "GET"): Route => (url, init) =>
  url.pathname.startsWith(new URL(events(calendarId)).pathname) && (init.method ?? "GET") === method && url.searchParams.get("maxResults") !== "1" ? answer() : undefined;

async function call(name: string, input: Record<string, unknown>, ctx = fakeToolContext({ calendar: true })) {
  const tool = findTool(name)!;
  return tool.run(tool.parse(input), ctx) as Promise<Record<string, unknown>>;
}

const dentist = {
  id: "ev1",
  summary: "Dentist",
  start: { dateTime: "2026-11-21T15:00:00-08:00" },
  end: { dateTime: "2026-11-21T16:00:00-08:00" },
  location: "Main St",
  htmlLink: "https://calendar.google.com/event?eid=ev1",
};
const spin = { id: "ev3", summary: "Spin class", start: { dateTime: "2026-11-21T07:00:00-08:00" }, end: { dateTime: "2026-11-21T08:00:00-08:00" } };
const thanksgiving = { id: "ev2", summary: "Thanksgiving", start: { date: "2026-11-26" }, end: { date: "2026-11-27" } };

afterEach(() => vi.unstubAllGlobals());

describe("list_calendars", () => {
  it("lists the calendars they can add to, main first, without view-only ones", async () => {
    fakeGoogle();
    expect(await call("list_calendars", {})).toEqual({
      calendars: [
        { id: "primary", name: PRIMARY, main: true },
        { id: GYM, name: "Pat - Gym" },
        { id: "hidden@group.calendar.google.com", name: "Old" },
      ],
    });
  });

  it("falls back to the main calendar when the calendar list scope is missing", async () => {
    fakeGoogle({ calendarList: json({ error: { message: "Insufficient Permission" } }, 403) });
    expect(await call("list_calendars", {})).toEqual({ calendars: [{ id: "primary", name: "Main calendar", main: true }], note: ONLY_MAIN_CALENDAR });
  });
});

describe("list_calendar_events", () => {
  it("reads every shown calendar for the next 7 days, merged and tagged with its calendar", async () => {
    const google = fakeGoogle({
      routes: [on(PRIMARY, () => json({ items: [dentist] })), on(GYM, () => json({ items: [spin] })), on(HOLIDAYS, () => json({ items: [thanksgiving] }))],
    });
    const output = await call("list_calendar_events", {});

    const listed = google.calls().map(({ url }) => decodeURIComponent(url.pathname.split("/calendars/")[1]));
    expect(listed.sort()).toEqual([`${GYM}/events`, `${HOLIDAYS}/events`, `${PRIMARY}/events`].sort());
    expect(Object.fromEntries(google.calls()[0].url.searchParams)).toEqual({
      timeMin: "2026-11-20T00:00:00-08:00",
      timeMax: "2026-11-27T00:00:00-08:00",
      singleEvents: "true",
      orderBy: "startTime",
      maxResults: "50",
    });
    expect(google.calls()[0].init.headers).toMatchObject({ Authorization: "Bearer token-calendar" });
    expect(output).toEqual({
      time_zone: ZONE,
      events: [
        { id: "ev3", title: "Spin class", start: spin.start.dateTime, end: spin.end.dateTime, all_day: false, calendar_id: GYM, calendar: "Pat - Gym" },
        { id: "ev1", title: "Dentist", start: dentist.start.dateTime, end: dentist.end.dateTime, all_day: false, location: "Main St", link: dentist.htmlLink, calendar_id: "primary", calendar: PRIMARY },
        // All-day: end is the last day, not Google's day after.
        { id: "ev2", title: "Thanksgiving", start: "2026-11-26", end: "2026-11-26", all_day: true, calendar_id: HOLIDAYS, calendar: "Holidays" },
      ],
    });
  });

  it("can look at one calendar, includes the whole end date, searches, and says when there are more", async () => {
    const google = fakeGoogle({ routes: [on(GYM, () => json({ items: [], nextPageToken: "more" }))] });
    const output = await call("list_calendar_events", { start: "2026-12-01", end: "2026-12-07", query: "spin", calendar_id: GYM });

    expect(google.calls()).toHaveLength(1);
    const params = google.calls()[0].url.searchParams;
    expect(params.get("timeMin")).toBe("2026-12-01T00:00:00-08:00");
    expect(params.get("timeMax")).toBe("2026-12-08T00:00:00-08:00");
    expect(params.get("q")).toBe("spin");
    expect(output.note).toMatch(/first 50/);
  });

  it("uses the right offset across a DST change", async () => {
    const google = fakeGoogle();
    await call("list_calendar_events", { start: "2026-07-01", end: "2026-07-01", calendar_id: "primary" });
    expect(google.calls()[0].url.searchParams.get("timeMin")).toBe("2026-07-01T00:00:00-07:00");
  });

  it("still lists the other calendars when one fails", async () => {
    fakeGoogle({ routes: [on(GYM, () => json({}, 404)), on(PRIMARY, () => json({ items: [dentist] }))] });
    const output = await call("list_calendar_events", {});
    expect((output.events as { id: string }[]).map((e) => e.id)).toEqual(["ev1"]);
    expect(output.note).toBe("Couldn't read Pat - Gym.");
  });

  it("reads only the main calendar, and says so, without the calendar list scope", async () => {
    const google = fakeGoogle({ calendarList: json({}, 403), routes: [on("primary", () => json({ items: [dentist] }))] });
    const output = await call("list_calendar_events", {});
    expect(google.calls().map(({ url }) => url.pathname)).toEqual(["/calendar/v3/calendars/primary/events"]);
    expect(output.note).toBe(ONLY_MAIN_CALENDAR);
  });
});

describe("create_calendar_event", () => {
  it("adds a timed event to the chosen calendar in its time zone, and never emails anyone", async () => {
    const google = fakeGoogle({ routes: [on(GYM, () => json(spin), "POST")] });
    const output = await call("create_calendar_event", { calendar_id: GYM, title: "Spin class", start: "2026-11-21T07:00", end: "2026-11-21T08:00", guessed: false });

    const [request] = google.calls();
    expect(request.method).toBe("POST");
    expect(request.url.href).toBe(`${events(GYM)}?sendUpdates=none`);
    expect(request.body).toEqual({
      summary: "Spin class",
      start: { dateTime: "2026-11-21T07:00", timeZone: ZONE, date: null },
      end: { dateTime: "2026-11-21T08:00", timeZone: ZONE, date: null },
    });
    expect(output).toMatchObject({ id: "ev3", calendar_id: GYM, calendar: "Pat - Gym" });
  });

  it("adds an all-day event with Google's exclusive end date", async () => {
    const google = fakeGoogle({ routes: [on("primary", () => json(thanksgiving), "POST")] });
    const output = await call("create_calendar_event", { calendar_id: "primary", title: "Thanksgiving", start: "2026-11-26", end: "2026-11-26", guessed: false });
    expect(google.calls()[0].body).toMatchObject({ start: { date: "2026-11-26", dateTime: null }, end: { date: "2026-11-27", dateTime: null } });
    expect(output).toMatchObject({ calendar_id: "primary", calendar: PRIMARY });
  });

  it("refuses a view-only calendar", async () => {
    fakeGoogle();
    await expect(call("create_calendar_event", { calendar_id: HOLIDAYS, title: "x", start: "2026-11-26", end: "2026-11-26", guessed: false })).rejects.toThrow('"Holidays" is view-only');
  });

  it("lets the person switch calendars on the card, with names", async () => {
    fakeGoogle();
    const tool = findTool("create_calendar_event")!;
    const input = tool.parse({ calendar_id: GYM, title: "Spin", start: "2026-11-21T07:00", end: "2026-11-21T08:00", guessed: true });
    expect(await tool.choices!(input, fakeToolContext({ calendar: true }))).toEqual({
      calendar_id: {
        editable: true,
        options: [
          { value: "primary", label: PRIMARY, aliases: [PRIMARY] },
          { value: GYM, label: "Pat - Gym" },
          { value: "hidden@group.calendar.google.com", label: "Old" },
        ],
      },
    });
  });
});

describe("update_calendar_event", () => {
  it("patches only the fields given, on the event's own calendar", async () => {
    const google = fakeGoogle({ routes: [on(GYM, () => json({ ...spin, summary: "Spin (moved)" }), "PATCH")] });
    const output = await call("update_calendar_event", { event_id: "ev3", calendar_id: GYM, title: "Spin (moved)", guessed: false });

    const [request] = google.calls();
    expect(request.method).toBe("PATCH");
    expect(request.url.href).toBe(`${events(GYM)}/ev3?sendUpdates=none`);
    expect(request.body).toEqual({ summary: "Spin (moved)" });
    expect(output).toMatchObject({ title: "Spin (moved)", calendar: "Pat - Gym" });
  });

  it("turns Google's 404 into a plain error", async () => {
    fakeGoogle({ routes: [on("primary", () => json({ error: { message: "Not Found" } }, 404), "PATCH")] });
    await expect(call("update_calendar_event", { event_id: "gone", calendar_id: "primary", title: "x", guessed: false })).rejects.toThrow("That event wasn't found in Google Calendar");
  });
});

describe("delete_calendar_event", () => {
  it("deletes the event from its calendar without emailing anyone", async () => {
    const google = fakeGoogle({ routes: [on(GYM, () => new Response(null, { status: 204 }), "DELETE")] });
    expect(await call("delete_calendar_event", { event_id: "ev3", calendar_id: GYM })).toEqual({ deleted: "ev3" });
    expect(google.calls()[0]).toMatchObject({ method: "DELETE" });
    expect(google.calls()[0].url.href).toBe(`${events(GYM)}/ev3?sendUpdates=none`);
  });

  it("names the event, its time and its calendar on the card", async () => {
    fakeGoogle({ routes: [on(GYM, () => json(spin))] });
    const tool = findTool("delete_calendar_event")!;
    const ctx = fakeToolContext({ calendar: true });
    const input = tool.parse({ event_id: "ev3", calendar_id: GYM });
    expect(await tool.effects!(input, ctx)).toBe('Deletes "Spin class" (Sat, Nov 21, 7:00 AM – 8:00 AM) from Pat - Gym.');
    expect(await tool.record!(input, ctx)).toBe("Spin class · Sat, Nov 21, 7:00 AM – 8:00 AM");
    expect((await tool.choices!(input, ctx)).calendar_id.editable).toBe(false);
  });

  it("is always a delete, so it always gets the card", () => {
    expect(findTool("delete_calendar_event")!.change({ event_id: "ev1" })).toBe("delete");
  });
});

describe("when Calendar isn't connected", () => {
  it("returns a friendly error instead of calling Google", async () => {
    const google = fakeGoogle();
    await expect(call("list_calendar_events", {}, fakeToolContext())).rejects.toThrow(CALENDAR_NOT_CONNECTED);
    expect(google.fetchMock).not.toHaveBeenCalled();
  });
});
