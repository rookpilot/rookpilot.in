import { describe, expect, it } from "vitest";

import { chorePages, emailTemplate, headline } from "@/supabase/functions/_shared/reminders/templates";
import type { DueReminder } from "@/supabase/functions/_shared/reminders/types";

/* The chore emails the send-reminders edge function sends. The template has no Deno in it, so it's tested here. */

const APP = "https://rookpilot.in";

const chore: DueReminder = {
  user_id: "11111111-1111-1111-1111-111111111111",
  email: "sam@example.com",
  kind: "chore",
  schedule_id: null,
  work_id: null,
  chore_turn_id: "22222222-2222-2222-2222-222222222222",
  task: "Take out the bins",
  item: null,
  room: "Kitchen",
  building: "Elm Street house",
  due_on: "2027-01-05",
  days_until: 0,
  channels: ["email"],
  notes: "",
  role: "member",
};

describe("chore headlines", () => {
  it("says due today or overdue", () => {
    expect(headline("today", chore)).toBe("Take out the bins is due today");
    expect(headline("overdue", { ...chore, days_until: -2 })).toBe("Take out the bins is overdue");
  });

  it("puts a title on one line, so it can't break the subject", () => {
    expect(headline("today", { ...chore, task: "Bins\r\nBcc: someone@example.com\tnow " })).toBe("Bins Bcc: someone@example.com now is due today");
  });

  it("shortens a very long title", () => {
    const subject = headline("today", { ...chore, task: "a".repeat(300) });
    expect(subject).toBe(`${"a".repeat(119)}… is due today`);
  });
});

describe("the chore email", () => {
  it("has the chore, room, building, date, button and footer, in HTML and plain text", () => {
    const email = emailTemplate("today", chore, APP);
    expect(email.subject).toBe("Take out the bins is due today");
    expect(email.text).toBe(
      [
        "Take out the bins is due today",
        "Kitchen · Elm Street house",
        "Due Tue, Jan 5",
        "",
        "Open my chores: https://rookpilot.in/my-chores",
        "",
        "You get this because a chore is assigned to you.",
        "Turn off chore emails: https://rookpilot.in/my-chores",
      ].join("\n"),
    );
    expect(email.html).toContain("Kitchen · Elm Street house · Due Tue, Jan 5");
    expect(email.html).toContain('href="https://rookpilot.in/my-chores"');
    expect(email.html).toContain(">Open my chores</a>");
    expect(email.html).toContain("You get this because a chore is assigned to you.");
    expect(email.html).toContain(">Turn off chore emails</a>");
  });

  it("says overdue with the date it was due", () => {
    const email = emailTemplate("overdue", { ...chore, due_on: "2027-01-03", days_until: -2 }, APP);
    expect(email.subject).toBe("Take out the bins is overdue");
    expect(email.text).toContain("Due Sun, Jan 3");
  });

  it("leaves out an empty room", () => {
    const email = emailTemplate("today", { ...chore, room: null }, APP);
    expect(email.text.split("\n")[1]).toBe("Elm Street house");
  });

  it("escapes what people typed", () => {
    const email = emailTemplate(
      "today",
      { ...chore, task: `<b>Bins</b> & "cans"`, room: "<i>Hall</i>", building: "Tom's", notes: "<script>alert(1)</script>" },
      APP,
    );
    expect(email.html).not.toMatch(/<b>|<i>|<script>/);
    expect(email.html).toContain("&lt;b&gt;Bins&lt;/b&gt; &amp; &quot;cans&quot; is due today");
    expect(email.html).toContain("&lt;i&gt;Hall&lt;/i&gt; · Tom&#39;s");
    expect(email.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  it("shows notes with their line breaks, and shortens very long ones", () => {
    const email = emailTemplate("today", { ...chore, notes: "Green bin too.\r\nLid shut." }, APP);
    expect(email.text).toContain("Due Tue, Jan 5\n\nGreen bin too.\nLid shut.\n\nOpen my chores");
    expect(email.html).toContain(">Green bin too.<br>Lid shut.</p>");

    const long = emailTemplate("today", { ...chore, notes: "x".repeat(2000) }, APP);
    expect(long.text).toContain(`${"x".repeat(599)}…`);
    expect(long.text).not.toContain("x".repeat(600));
  });

  it("has no notes box without notes", () => {
    expect(emailTemplate("today", chore, APP).html).not.toContain('class="note"');
  });
});

describe("where a chore email's links go", () => {
  it("sends members to My chores, where the switch also is", () => {
    expect(chorePages(chore)).toEqual({ open: "/my-chores", settings: "/my-chores" });
  });

  it("sends owners to their own dates on the Chores tab, and to Settings to turn it off", () => {
    const owner = { ...chore, role: "owner" as const };
    expect(chorePages(owner)).toEqual({ open: `/app/chores?person=${chore.user_id}`, settings: "/app/settings" });
    const email = emailTemplate("today", owner, APP);
    expect(email.html).toContain(`href="https://rookpilot.in/app/chores?person=${chore.user_id}"`);
    expect(email.text).toContain("Turn off chore emails: https://rookpilot.in/app/settings");
  });
});

describe("the other reminders", () => {
  const schedule: DueReminder = {
    ...chore,
    kind: "schedule",
    schedule_id: "33333333-3333-3333-3333-333333333333",
    chore_turn_id: null,
    task: "Replace filter",
    item: "Furnace",
    room: "Basement",
    building: "Home",
    days_until: 7,
    notes: null,
    role: null,
  };

  it("read as before", () => {
    expect(headline("7_days", schedule)).toBe("Replace filter (Furnace) is due in 7 days");
    expect(headline("today", { ...schedule, kind: "project", item: null, task: "Paint kitchen" })).toBe("Paint kitchen is planned for today");
    const email = emailTemplate("overdue", schedule, APP);
    expect(email.subject).toBe("Replace filter (Furnace) is overdue");
    expect(email.text).toBe(
      "Replace filter (Furnace) is overdue\nBasement · Home\nDue Tue, Jan 5\n\nOpen your schedule: https://rookpilot.in/app/schedule\nChange reminder settings: https://rookpilot.in/app/settings",
    );
    expect(email.html).toContain("You get this because reminders are on.");
  });
});
