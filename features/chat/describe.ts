import type { PendingChange } from "@/lib/agent/nodes/humanReview";
import type { AppData } from "@/lib/data/types";
import { formatShortDate } from "@/lib/dates";
import { ROOM_KIND_LABELS, type RoomKind } from "@/lib/domain/room";
import { formatRepeat, type RepeatRule } from "@/lib/domain/schedule";
import type { WorkStatus } from "@/lib/domain/models";
import { WORK_STATUS_LABELS } from "@/lib/domain/work";

// Turns a change Claude wants to make into what the confirm card shows: a title, and one
// row per field with names instead of ids ("Room: Backyard", not a uuid).

export type Field = {
  key: string;
  label: string;
  /** What the card shows. */
  text: string;
  /** How the person can change it on the card, if they can. Ids, lists and choices can't be edited here, except choices the server sent (select). */
  edit?: "text" | "number" | "date" | "select";
  /** The raw value, for the edit input. For a select, the matching option's value. */
  value: unknown;
  /** For a select: what to pick from. */
  options?: { value: string; label: string }[];
};

export type ChangeView = { title: string; record?: string; fields: Field[] };

const TITLES: Record<string, string | ((input: Record<string, unknown>) => string)> = {
  create_work: (input) => (input.kind === "repair" ? "New repair" : "New project"),
  update_work: "Change project or repair",
  delete_work: "Delete project or repair",
  create_schedule: "New schedule",
  update_schedule: "Change schedule",
  complete_schedule: "Mark done",
  delete_schedule: "Delete schedule",
  create_contact: "New contact",
  update_contact: "Change contact",
  delete_contact: "Delete contact",
  create_room: "New room",
  update_room: "Change room",
  delete_room: "Delete room",
  create_item: "New item",
  update_item: "Change item",
  delete_item: "Delete item",
  create_calendar_event: "New calendar event",
  update_calendar_event: "Change calendar event",
  delete_calendar_event: "Delete calendar event",
};

const LABELS: Record<string, string> = {
  room_id: "Room",
  item_id: "Item",
  performed_by: "Done by",
  planned_on: "Planned",
  finished_on: "Finished",
  installed_on: "Installed",
  next_due_on: "Next due",
  done_on: "Done on",
  contact_ids: "Helped by",
  active: "Active",
  all_day: "All day",
  calendar_id: "Calendar",
  description: "Notes",
};

/** Fields that are choices from a list. Shown nicely, but not editable on the card. */
const CHOICES = new Set(["kind", "status", "performed_by", "active"]);

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const label = (key: string) => LABELS[key] ?? capitalize(key.replaceAll("_", " "));

/** The name of the record an update or delete is about, found by its id. */
function recordName(tool: string, id: unknown, data: AppData | null): string | undefined {
  if (typeof id !== "string" || !data) return undefined;
  const table = tool.split("_").slice(1).join("_");
  const lists: Record<string, { id: string; name?: string; title?: string }[]> = {
    work: data.work,
    schedule: data.schedules,
    contact: data.contacts,
    room: data.spaces,
    item: data.items,
  };
  const found = lists[table]?.find((record) => record.id === id);
  return found?.name ?? found?.title;
}

function show(key: string, value: unknown, data: AppData | null): string {
  if (key === "room_id") return data?.spaces.find((s) => s.id === value)?.name ?? "Unknown room";
  if (key === "item_id") return data?.items.find((i) => i.id === value)?.name ?? "Unknown item";
  if (key === "contact_ids" && Array.isArray(value)) {
    return value.map((id) => data?.contacts.find((c) => c.id === id)?.name ?? "Unknown contact").join(", ");
  }
  if (key === "repeat") return formatRepeat(value as RepeatRule);
  if (key === "status") return WORK_STATUS_LABELS[value as WorkStatus] ?? String(value);
  if (key === "performed_by") return value === "hired" ? "Hired" : "DIY";
  if (key === "kind" && typeof value === "string") return ROOM_KIND_LABELS[value as RoomKind] ?? capitalize(value);
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number" && ["budget", "cost"].includes(key)) return `$${value.toLocaleString()}`;
  if (typeof value === "string" && key.endsWith("_on")) return formatShortDate(value, data?.today);
  if (typeof value === "string" && (key === "start" || key === "end")) return formatEventField(value, data?.today);
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

function editAs(key: string, value: unknown): Field["edit"] {
  if (key === "id" || key.endsWith("_id") || key.endsWith("_ids") || CHOICES.has(key)) return undefined;
  if (typeof value === "number") return "number";
  if (typeof value === "string") return key.endsWith("_on") ? "date" : "text";
  return undefined;
}

/** A calendar event's start or end: a date, or a local time like "2026-12-06T15:00" shown as "Dec 6, 3:00 PM". */
function formatEventField(value: string, today?: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!match) return /^\d{4}-\d{2}-\d{2}$/.test(value) ? formatShortDate(value, today) : value;
  const [, day, hours, minutes] = match;
  const clock = new Date(Date.UTC(2000, 0, 1, Number(hours), Number(minutes))).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
  return `${formatShortDate(day, today)}, ${clock}`;
}

export function describeChange(change: PendingChange, data: AppData | null): ChangeView {
  const title = TITLES[change.tool];
  // Calendar events live in Google, so the server looks up their name (change.record).
  const { id, event_id, ...rest } = change.input;
  const record = change.record ?? (event_id !== undefined ? "Calendar event" : id === undefined ? undefined : (recordName(change.tool, id, data) ?? "Unknown record"));
  return {
    title: typeof title === "function" ? title(change.input) : (title ?? change.tool),
    record,
    fields: Object.entries(rest).map(([key, value]) => choiceField(change, key, value) ?? { key, label: label(key), text: show(key, value, data), edit: editAs(key, value), value }),
  };
}

/** A field picked from a list the server sent (like which calendar): shown by name, maybe switchable. */
function choiceField(change: PendingChange, key: string, value: unknown): Field | undefined {
  const choice = change.choices?.[key];
  if (!choice) return undefined;
  const option = choice.options.find((o) => o.value === value || o.aliases?.includes(String(value)));
  return {
    key,
    label: label(key),
    text: option?.label ?? String(value),
    edit: choice.editable && option ? "select" : undefined,
    value: option?.value ?? value,
    options: choice.options.map(({ value, label }) => ({ value, label })),
  };
}
