// supabase/functions/_shared/reminders/templates.ts
// One template per channel format. Email gets a subject and HTML; a text
// channel (SMS, WhatsApp) would get a short one-liner from headline().
// No Deno here (the app's address is passed in), so the app's tests can check it too
// (features/chores/chore-email.test.ts).

import type { EmailMessage } from "../email/message.ts";
import { emailDocument } from "../email/shell.ts";
import type { DueReminder, Milestone } from "./types.ts";

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const prettyDate = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

const plural = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** Cuts text to `max` characters, by character so an emoji isn't cut in half, ending in "…". */
function shorten(text: string, max: number): string {
  const chars = [...text];
  return chars.length > max ? `${chars.slice(0, max - 1).join("").trimEnd()}…` : text;
}

const MAX_TITLE_LENGTH = 120;
const MAX_NOTES_LENGTH = 600;

/** A chore's title made safe for a subject line: one line, no extra spaces, not too long. */
export function oneLine(text: string): string {
  // Line breaks, tabs and other control characters become spaces, so a title can't add headers.
  // deno-lint-ignore no-control-regex
  const flat = text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();
  return shorten(flat, MAX_TITLE_LENGTH);
}

/** "Replace filter (Furnace) is due in 7 days", "Paint kitchen is planned for today", or "Take out the bins is overdue" */
export function headline(milestone: Milestone, r: DueReminder): string {
  if (r.kind === "chore") {
    const what = oneLine(r.task);
    if (milestone === "today") return `${what} is due today`;
    if (milestone === "overdue") return `${what} is overdue`;
    return `${what} is due in ${plural(r.days_until)}`;
  }
  const what = r.item ? `${r.task} (${r.item})` : r.task;
  if (r.kind === "schedule") {
    if (milestone === "today") return `${what} is due today`;
    if (milestone === "overdue") return `${what} is overdue`;
    return `${what} is due in ${plural(r.days_until)}`;
  }
  if (milestone === "today") return `${what} is planned for today`;
  if (milestone === "overdue") return `${what} is past its planned date`;
  return `${what} is planned in ${plural(r.days_until)}`;
}

/** The button, as in the invite email. The shell's dark styles swap its colors. */
const BUTTON_STYLE = "display:inline-block;background:#171717;color:#ffffff;padding:10px 16px;border-radius:8px;text-decoration:none";

/** Where the email's button goes, and what it says. */
const PAGES = {
  schedule: { path: "/app/schedule", label: "Open your schedule" },
  project: { path: "/app/projects", label: "Open your projects" },
  repair: { path: "/app/repairs", label: "Open your repairs" },
} as const;

/**
 * Where a chore email's links go. Members have /my-chores, where the switch is too. Owners
 * have no /my-chores for buildings they own (it sends them to the Chores tab), so they go to
 * the Chores tab showing only their own dates, and turn emails off in Settings.
 */
export function chorePages(r: Pick<DueReminder, "role" | "user_id">): { open: string; settings: string } {
  if (r.role === "owner") return { open: `/app/chores?person=${encodeURIComponent(r.user_id)}`, settings: "/app/settings" };
  return { open: "/my-chores", settings: "/my-chores" };
}

/** `appUrl` is the app's address, like https://rookpilot.in, without a trailing slash. */
export function emailTemplate(milestone: Milestone, r: DueReminder, appUrl: string): EmailMessage {
  if (r.kind === "chore") return choreEmail(milestone, r, appUrl);
  const subject = headline(milestone, r);
  const where = [r.room, r.building].filter(Boolean).join(" · ");
  const due = `${r.kind === "schedule" ? "Due" : "Planned for"} ${prettyDate(r.due_on)}`;
  const page = PAGES[r.kind];
  const pageUrl = `${appUrl}${page.path}`;
  const settingsUrl = `${appUrl}/app/settings`;
  return {
    subject,
    text: `${subject}\n${where}\n${due}\n\n${page.label}: ${pageUrl}\nChange reminder settings: ${settingsUrl}`,
    html: emailDocument(`      <p style="font-size:18px;font-weight:600;margin:0 0 4px">${escape(subject)}</p>
      <p class="muted" style="margin:0;color:#6b6b6b">${escape(where)} · ${escape(due)}</p>
      <p style="margin:24px 0">
        <a class="button" href="${pageUrl}" style="${BUTTON_STYLE}">${page.label}</a>
      </p>
      <p class="muted" style="font-size:13px;color:#6b6b6b">
        You get this because reminders are on. <a class="muted-link" href="${settingsUrl}" style="color:#6b6b6b">Change reminder settings</a>.
      </p>`),
  };
}

/** One chore date: due today or overdue. Same look as the other reminders. */
function choreEmail(milestone: Milestone, r: DueReminder, appUrl: string): EmailMessage {
  const subject = headline(milestone, r);
  const where = [r.room, r.building].filter(Boolean).join(" · ");
  const due = `Due ${prettyDate(r.due_on)}`;
  const notes = shorten((r.notes ?? "").replace(/\r\n?/g, "\n").trim(), MAX_NOTES_LENGTH);
  const pages = chorePages(r);
  const openUrl = `${appUrl}${pages.open}`;
  const settingsUrl = `${appUrl}${pages.settings}`;
  const label = "Open my chores";
  const why = "You get this because a chore is assigned to you.";

  const text = [
    subject,
    where,
    due,
    ...(notes ? ["", notes] : []),
    "",
    `${label}: ${openUrl}`,
    "",
    why,
    `Turn off chore emails: ${settingsUrl}`,
  ].join("\n");

  const notesHtml = notes
    ? `\n      <p class="note" style="margin:16px 0 0;padding:12px;border-radius:8px;background:#f5f5f5;color:#171717">${escape(notes).replace(/\n/g, "<br>")}</p>`
    : "";
  return {
    subject,
    text,
    html: emailDocument(`      <p style="font-size:18px;font-weight:600;margin:0 0 4px">${escape(subject)}</p>
      <p class="muted" style="margin:0;color:#6b6b6b">${escape(where)} · ${escape(due)}</p>${notesHtml}
      <p style="margin:24px 0">
        <a class="button" href="${escape(openUrl)}" style="${BUTTON_STYLE}">${label}</a>
      </p>
      <p class="muted" style="font-size:13px;color:#6b6b6b">
        ${why} <a class="muted-link" href="${escape(settingsUrl)}" style="color:#6b6b6b">Turn off chore emails</a>.
      </p>`),
  };
}
