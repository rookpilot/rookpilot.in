import { isValidEmail, ROLE_DESCRIPTIONS } from "@/features/invites/invites";
import { emailListError, parseEmailList } from "@/features/people/invite-batch";
import type { PendingChange } from "@/lib/agent/nodes/humanReview";
import type { Decision } from "@/lib/agent/state";
import type { AppData } from "@/lib/data/types";
import { formatShortDate } from "@/lib/dates";
import { ROOM_KIND_LABELS, type RoomKind } from "@/lib/domain/room";
import { formatRepeat, type RepeatRule } from "@/lib/domain/schedule";
import type { BuildingRole } from "@/lib/domain/chore";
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
  edit?: "text" | "longtext" | "number" | "date" | "select";
  /** The raw value, for the edit input. For a select, the matching option's value. */
  value: unknown;
  /** For a select: what to pick from. */
  options?: { value: string; label: string }[];
  /** For a list, like email addresses: one per line on the card. `text` still has them all. */
  items?: string[];
  /** For a text edit: what's wrong with a new value, or null when it's fine. Checked before it's sent. */
  check?: (value: string) => string | null;
  /** A whole message: shown under its label at full width with its line breaks, and a taller edit box. */
  message?: boolean;
};

export type ChangeView = {
  title: string;
  record?: string;
  fields: Field[];
  /** What the main button says, when it isn't Confirm. Also after editing: "Save and send". */
  action?: string;
};

const TITLES: Record<string, string | ((input: Record<string, unknown>) => string)> = {
  create_work: (input) => (input.kind === "repair" ? "New repair" : "New project"),
  update_work: "Change project or repair",
  delete_work: "Delete project or repair",
  create_schedule: "New schedule",
  update_schedule: "Change schedule",
  complete_schedule: "Mark done",
  delete_schedule: "Delete schedule",
  create_contact: "New pro",
  update_contact: "Change pro",
  delete_contact: "Delete pro",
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

/** The addresses in an invite's `emails` text, as typed. */
const emailsIn = (input: Record<string, unknown>) => (typeof input.emails === "string" ? input.emails.split(/[\s,;]+/).filter(Boolean) : []);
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
    return value.map((id) => data?.contacts.find((c) => c.id === id)?.name ?? "Unknown pro").join(", ");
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
  if (change.tool === "invite_people") return describeInvite(change);
  if (change.tool === "send_email") return describeEmail(change);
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

/**
 * Inviting people: the addresses, editable as one text, and the role as a select. Role shows
 * even when Claude left it out, as Member: the tool's own default.
 */
function describeInvite(change: PendingChange): ChangeView {
  const emails = emailsIn(change.input);
  const role = choiceField(change, "role", change.input.role ?? "member");
  return {
    title: emails.length === 1 ? "Invite someone" : "Invite people",
    fields: [
      {
        key: "emails",
        label: emails.length === 1 ? "Email" : "Emails",
        text: emails.join(", "),
        // One per line, so a long list reads easily on a narrow card.
        items: emails,
        edit: "longtext",
        value: change.input.emails,
        check: (value) => emailListError(parseEmailList(value)),
      },
      role ?? { key: "role", label: "Role", text: change.input.role === "owner" ? "Owner" : "Member", value: change.input.role ?? "member" },
    ],
  };
}

const notEmpty = (what: string) => (value: string) => (value.trim() ? null : `The email needs a ${what}.`);

/** An email to a pro: the whole thing, as it will be sent, and every part editable. */
function describeEmail({ input }: PendingChange): ChangeView {
  const field = (key: string, label: string, rest: Partial<Field>): Field => ({ key, label, text: String(input[key] ?? ""), value: input[key] ?? "", edit: "text", ...rest });
  return {
    title: "New email",
    action: "Send",
    fields: [
      field("to", "To", { check: (value) => (isValidEmail(value) ? null : "Enter one email address, like name@example.com.") }),
      field("subject", "Subject", { check: notEmpty("subject") }),
      field("message", "Message", { edit: "longtext", message: true, check: notEmpty("message") }),
    ],
  };
}

/** A plain line under the fields about what the change means, with the card's unsaved `edits`. */
export function changeNote(change: PendingChange, edits: Record<string, string> = {}): string | undefined {
  if (change.tool === "send_email") return "Sent from your Gmail. Replies go to your inbox.";
  if (change.tool !== "invite_people") return undefined;
  const role: BuildingRole = (edits.role ?? change.input.role) === "owner" ? "owner" : "member";
  const what = ROLE_DESCRIPTIONS[role];
  return `${role === "owner" ? "An owner" : "A member"} ${what.charAt(0).toLowerCase()}${what.slice(1)}`;
}

/**
 * The change as it was sent: once answered with edits, the person's values over Claude's, so the
 * card shows what actually ran. Confirmed and cancelled changes are shown as Claude asked.
 */
export function answeredChange(change: PendingChange, decision: Decision | undefined): PendingChange {
  return decision?.action === "edit" ? { ...change, input: { ...change.input, ...decision.input } } : change;
}
