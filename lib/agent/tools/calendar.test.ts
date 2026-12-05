import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CALENDAR_NOT_CONNECTED } from "./calendar";
import { fakeToolContext } from "./fakeContext";
import { findTool } from "./index";

// The calendar tools against a fake Google Calendar (fetch is mocked). The fake context's
// today is 2026-11-20 and its token is "token-calendar".

const EVENTS = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const ZONE = "America/Los_Angeles";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** Answers the time zone lookup (maxResults=1), then each queued answer in order. */
function fakeGoogle(...answers: Response[]) {
  const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async (url) => (url === `${EVENTS}?maxResults=1` ? json({ timeZone: ZONE, items: [] }) : (answers.shift() ?? json({}))));
  vi.stubGlobal("fetch", fetchMock);
  /** The calls other than the time zone lookup. */
  const calls = () =>
    fetchMock.mock.calls
      .filter(([url]) => url !== `${EVENTS}?maxResults=1`)
      .map(([url, init]) => ({ url, method: init?.method ?? "GET", body: init?.body ? JSON.parse(init.body as string) : undefined, init: init ?? {} }));
  return { fetchMock, calls };
}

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
const holiday = { id: "ev2", summary: "Thanksgiving", start: { date: "2026-11-26" }, end: { date: "2026-11-27" } };

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

describe("list_calendar_events", () => {
  it("looks at the next 7 days by default, in the calendar's time zone, and maps events", async () => {
    const google = fakeGoogle(json({ timeZone: ZONE, items: [dentist, holiday] }));
    const output = await call("list_calendar_events", {});

    const url = new URL(google.calls()[0].url);
    expect(Object.fromEntries(url.searchParams)).toEqual({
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
        { id: "ev1", title: "Dentist", start: "2026-11-21T15:00:00-08:00", end: "2026-11-21T16:00:00-08:00", all_day: false, location: "Main St", link: dentist.htmlLink },
        // All-day: end is the last day, not Google's day after.
        { id: "ev2", title: "Thanksgiving", start: "2026-11-26", end: "2026-11-26", all_day: true },
      ],
    });
  });

  it("includes the whole end date, searches, and says when there are more", async () => {
    const google = fakeGoogle(json({ items: [], nextPageToken: "more" }));
    const output = await call("list_calendar_events", { start: "2026-12-01", end: "2026-12-07", query: "plumber" });

    const params = new URL(google.calls()[0].url).searchParams;
    expect(params.get("timeMin")).toBe("2026-12-01T00:00:00-08:00");
    expect(params.get("timeMax")).toBe("2026-12-08T00:00:00-08:00");
    expect(params.get("q")).toBe("plumber");
    expect(output.note).toMatch(/first 50/);
  });

  it("uses the right offset across a DST change", async () => {
    const google = fakeGoogle(json({ items: [] }));
    await call("list_calendar_events", { start: "2026-07-01", end: "2026-07-01" });
    expect(new URL(google.calls()[0].url).searchParams.get("timeMin")).toBe("2026-07-01T00:00:00-07:00");
  });
});

describe("create_calendar_event", () => {
  it("creates a timed event in the calendar's time zone and never emails anyone", async () => {
    const google = fakeGoogle(json(dentist));
    const output = await call("create_calendar_event", { title: "Dentist", start: "2026-11-21T15:00", end: "2026-11-21T16:00", location: "Main St", guessed: false });

    const [request] = google.calls();
    expect(request.method).toBe("POST");
    expect(request.url).toBe(`${EVENTS}?sendUpdates=none`);
    expect(request.body).toEqual({
      summary: "Dentist",
      location: "Main St",
      start: { dateTime: "2026-11-21T15:00", timeZone: ZONE, date: null },
      end: { dateTime: "2026-11-21T16:00", timeZone: ZONE, date: null },
    });
    expect(output).toMatchObject({ id: "ev1", title: "Dentist", all_day: false });
  });

  it("creates an all-day event with Google's exclusive end date", async () => {
    const google = fakeGoogle(json(holiday));
    await call("create_calendar_event", { title: "Thanksgiving", start: "2026-11-26", end: "2026-11-26", guessed: false });
    expect(google.calls()[0].body).toMatchObject({ start: { date: "2026-11-26", dateTime: null }, end: { date: "2026-11-27", dateTime: null } });
  });
});

describe("update_calendar_event", () => {
  it("patches only the fields given", async () => {
    const google = fakeGoogle(json({ ...dentist, summary: "Dentist (moved)" }));
    const output = await call("update_calendar_event", { event_id: "ev1", title: "Dentist (moved)", guessed: false });

    const [request] = google.calls();
    expect(request.method).toBe("PATCH");
    expect(request.url).toBe(`${EVENTS}/ev1?sendUpdates=none`);
    expect(request.body).toEqual({ summary: "Dentist (moved)" });
    expect(output.title).toBe("Dentist (moved)");
  });

  it("turns Google's 404 into a plain error", async () => {
    fakeGoogle(json({ error: { message: "Not Found" } }, 404));
    await expect(call("update_calendar_event", { event_id: "gone", title: "x", guessed: false })).rejects.toThrow("That event wasn't found in Google Calendar");
  });
});

describe("delete_calendar_event", () => {
  it("deletes the event without emailing anyone", async () => {
    const google = fakeGoogle(new Response(null, { status: 204 }));
    expect(await call("delete_calendar_event", { event_id: "ev1" })).toEqual({ deleted: "ev1" });
    expect(google.calls()[0]).toMatchObject({ method: "DELETE", url: `${EVENTS}/ev1?sendUpdates=none` });
  });

  it("names the event and its time on the card", async () => {
    fakeGoogle(json(dentist), json(dentist));
    const tool = findTool("delete_calendar_event")!;
    const ctx = fakeToolContext({ calendar: true });
    expect(await tool.effects!(tool.parse({ event_id: "ev1" }), ctx)).toBe('Deletes "Dentist" (Sat, Nov 21, 3:00 PM – 4:00 PM) from Google Calendar.');
    expect(await tool.record!(tool.parse({ event_id: "ev1" }), ctx)).toBe("Dentist · Sat, Nov 21, 3:00 PM – 4:00 PM");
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
