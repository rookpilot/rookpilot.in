import { describe, expect, it } from "vitest";

import { emailDocument } from "@/supabase/functions/_shared/email/shell";
import { inviteEmail } from "@/supabase/functions/_shared/invites/template";
import { emailTemplate } from "@/supabase/functions/_shared/reminders/templates";
import type { DueReminder } from "@/supabase/functions/_shared/reminders/types";

/* The document every function email sits in (_shared/email/shell.ts). */

const reminder: DueReminder = {
  user_id: "11111111-1111-1111-1111-111111111111",
  email: "sam@example.com",
  kind: "chore",
  schedule_id: null,
  work_id: null,
  chore_turn_id: "22222222-2222-2222-2222-222222222222",
  task: "Take out the bins",
  item: null,
  room: "Kitchen",
  building: "Home",
  due_on: "2027-01-05",
  days_until: 0,
  channels: ["email"],
  notes: "Green bin too.",
  role: "member",
};

const emails = {
  chore: emailTemplate("today", reminder, "https://rookpilot.in").html,
  schedule: emailTemplate(
    "today",
    { ...reminder, kind: "schedule", schedule_id: "33333333-3333-3333-3333-333333333333", chore_turn_id: null, item: "Furnace", notes: null, role: null },
    "https://rookpilot.in",
  ).html,
  invite: inviteEmail({
    inviterName: "Alex",
    buildingName: "Home",
    email: "nia@example.com",
    role: "member",
    link: "https://rookpilot.in/invite/abc",
    expiresAt: "2027-01-05T18:00:00Z",
    timeZone: "UTC",
  }).html,
};

describe("the email document", () => {
  it("is a full page that fits a phone and knows about dark mode", () => {
    const html = emailDocument("<p>Hi</p>");
    expect(html.startsWith("<!DOCTYPE html>\n<html>")).toBe(true);
    expect(html).toContain('<meta charset="utf-8">');
    expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1">');
    expect(html).toContain('<meta name="color-scheme" content="light dark">');
    expect(html).toContain("@media (prefers-color-scheme: dark)");
    expect(html).toContain('<div class="page" style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;padding:24px;background:#ffffff;color:#171717">\n<p>Hi</p>\n    </div>');
    expect(html.trimEnd().endsWith("</html>")).toBe(true);
  });

  it("has dark styles for the page, grey text, the button, links and notes", () => {
    const html = emailDocument("");
    for (const rule of [".page {", ".muted {", ".button {", ".plain-link {", ".muted-link {", ".note {"]) expect(html).toContain(rule);
  });

  it.each(Object.entries(emails))("wraps the %s email, once", (_, html) => {
    expect(html.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(html.match(/<!DOCTYPE html>/g)).toHaveLength(1);
    expect(html.match(/class="page"/g)).toHaveLength(1);
    expect(html).toContain('class="button"');
  });

  it("marks the reminders' parts for the dark styles", () => {
    for (const html of [emails.chore, emails.schedule]) {
      expect(html).toMatch(/<p class="muted"[^>]*>Kitchen · Home · Due Tue, Jan 5<\/p>/);
      expect(html).toMatch(/<a class="muted-link" href="[^"]+"/);
    }
    expect(emails.chore).toContain('<p class="note"');
    expect(emails.schedule).not.toContain('class="note"');
  });
});
