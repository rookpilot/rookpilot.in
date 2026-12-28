// supabase/functions/_shared/reminders/templates.ts
// One template per channel format. Email gets a subject and HTML; a text
// channel (SMS, WhatsApp) would get a short one-liner from headline().

import type { DueReminder, Milestone } from "./types.ts";

const APP_URL = Deno.env.get("APP_URL") ?? "http://localhost:3000";

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const prettyDate = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

/** "Replace filter (Furnace) is due in 7 days" */
export function headline(milestone: Milestone, r: DueReminder): string {
  const what = `${r.task} (${r.item})`;
  if (milestone === "today") return `${what} is due today`;
  if (milestone === "overdue") return `${what} is overdue`;
  return `${what} is due in ${r.days_until} ${r.days_until === 1 ? "day" : "days"}`;
}

export type EmailMessage = { subject: string; html: string; text: string };

export function emailTemplate(milestone: Milestone, r: DueReminder): EmailMessage {
  const subject = headline(milestone, r);
  const where = `${r.room} · ${r.building}`;
  const due = prettyDate(r.due_on);
  const scheduleUrl = `${APP_URL}/app/schedule`;
  const settingsUrl = `${APP_URL}/app/settings`;
  return {
    subject,
    text: `${subject}\n${where}\nDue ${due}\n\nOpen your schedule: ${scheduleUrl}\nChange reminder settings: ${settingsUrl}`,
    html: `
      <div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;padding:24px;color:#171717">
        <p style="font-size:18px;font-weight:600;margin:0 0 4px">${escape(subject)}</p>
        <p style="margin:0;color:#6b6b6b">${escape(where)} · Due ${escape(due)}</p>
        <p style="margin:24px 0">
          <a href="${scheduleUrl}" style="background:#171717;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">Open your schedule</a>
        </p>
        <p style="font-size:13px;color:#6b6b6b">
          You get this because reminders are on. <a href="${settingsUrl}" style="color:#6b6b6b">Change reminder settings</a>.
        </p>
      </div>`,
  };
}
