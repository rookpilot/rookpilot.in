// supabase/functions/_shared/reminders/templates.ts
// One template per channel format. Email gets a subject and HTML; a text
// channel (SMS, WhatsApp) would get a short one-liner from headline().

import type { DueReminder, Milestone } from "./types.ts";

const APP_URL = Deno.env.get("APP_URL") ?? "http://localhost:3000";

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const prettyDate = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

const plural = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** "Replace filter (Furnace) is due in 7 days", or "Paint kitchen is planned for today" */
export function headline(milestone: Milestone, r: DueReminder): string {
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

/** Where the email's button goes, and what it says. */
const PAGES = {
  schedule: { path: "/app/schedule", label: "Open your schedule" },
  project: { path: "/app/projects", label: "Open your projects" },
  repair: { path: "/app/repairs", label: "Open your repairs" },
} as const;

export type EmailMessage = { subject: string; html: string; text: string };

export function emailTemplate(milestone: Milestone, r: DueReminder): EmailMessage {
  const subject = headline(milestone, r);
  const where = [r.room, r.building].filter(Boolean).join(" · ");
  const due = `${r.kind === "schedule" ? "Due" : "Planned for"} ${prettyDate(r.due_on)}`;
  const page = PAGES[r.kind];
  const pageUrl = `${APP_URL}${page.path}`;
  const settingsUrl = `${APP_URL}/app/settings`;
  return {
    subject,
    text: `${subject}\n${where}\n${due}\n\n${page.label}: ${pageUrl}\nChange reminder settings: ${settingsUrl}`,
    html: `
      <div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;padding:24px;color:#171717">
        <p style="font-size:18px;font-weight:600;margin:0 0 4px">${escape(subject)}</p>
        <p style="margin:0;color:#6b6b6b">${escape(where)} · ${escape(due)}</p>
        <p style="margin:24px 0">
          <a href="${pageUrl}" style="background:#171717;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">${page.label}</a>
        </p>
        <p style="font-size:13px;color:#6b6b6b">
          You get this because reminders are on. <a href="${settingsUrl}" style="color:#6b6b6b">Change reminder settings</a>.
        </p>
      </div>`,
  };
}
