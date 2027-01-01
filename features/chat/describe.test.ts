import { describe, expect, it } from "vitest";

import { fakeData } from "@/lib/agent/tools/fakeContext";

import { answeredChange, changeNote, describeChange } from "./describe";

const change = (tool: string, input: Record<string, unknown>, kind: "write" | "delete" = "write") => ({ toolCallId: "t", tool, kind, input });

describe("an email", () => {
  const email = change("send_email", { to: "sam@example.com", subject: "Leak", message: "Hi Sam,\n\nCan you come?" });

  it("shows all of it, editable, with Send as the button", () => {
    const view = describeChange(email, fakeData());
    expect(view).toMatchObject({ title: "New email", action: "Send" });
    expect(view.fields.map(({ label, text, edit }) => ({ label, text, edit }))).toEqual([
      { label: "To", text: "sam@example.com", edit: "text" },
      { label: "Subject", text: "Leak", edit: "text" },
      { label: "Message", text: "Hi Sam,\n\nCan you come?", edit: "longtext" },
    ]);
  });

  it("catches a bad address or an empty part before it's sent", () => {
    const [to, subject, message] = describeChange(email, fakeData()).fields;
    expect(to.check!("sam")).toMatch(/one email address/);
    expect(to.check!("a@example.com, b@example.com")).toMatch(/one email address/);
    expect(to.check!("lee@example.com")).toBeNull();
    expect(subject.check!(" ")).toMatch(/needs a subject/);
    expect(message.check!("")).toMatch(/needs a message/);
  });
});

describe("describeChange", () => {
  it("shows a new project with names instead of ids, and which fields can be edited", () => {
    const view = describeChange(change("create_work", { kind: "project", title: "Fire pit", room_id: "yard", budget: 500, planned_on: "2027-04-01" }), fakeData());

    expect(view.title).toBe("New project");
    expect(view.record).toBeUndefined();
    expect(view.fields.map(({ label, text, edit }) => ({ label, text, edit }))).toEqual([
      { label: "Kind", text: "Project", edit: undefined },
      { label: "Title", text: "Fire pit", edit: "text" },
      { label: "Room", text: "Backyard", edit: undefined },
      { label: "Budget", text: "$500", edit: "number" },
      { label: "Planned", text: "Apr 1, 2027", edit: "date" },
    ]);
  });

  it("names the record an update or delete is about", () => {
    expect(describeChange(change("update_work", { id: "deck", status: "planning" }), fakeData())).toMatchObject({
      title: "Change project or repair",
      record: "Old deck",
      fields: [{ label: "Status", text: "Planning", edit: undefined }],
    });
    expect(describeChange(change("delete_room", { id: "kitchen" }, "delete"), fakeData())).toMatchObject({ title: "Delete room", record: "Kitchen", fields: [] });
  });

  it("shows schedules, contacts, and room kinds in words", () => {
    const view = describeChange(
      change("complete_schedule", { id: "filter", contact_ids: ["sam"], cost: 20 }),
      fakeData(),
    );
    expect(view.record).toBe("Replace filter");
    expect(view.fields.map((f) => f.text)).toEqual(["Sam Rivera", "$20"]);

    expect(describeChange(change("create_schedule", { item_id: "furnace", title: "Check", repeat: { kind: "interval", count: 3, unit: "month" } }), fakeData()).fields[2].text).toBe("every 3 mo");
    expect(describeChange(change("create_room", { name: "Yard", kind: "garden" }), fakeData()).fields[1].text).toBe("Garden or yard");
  });

  it("still works before the app's data has loaded", () => {
    expect(describeChange(change("delete_item", { id: "furnace" }, "delete"), null)).toMatchObject({ title: "Delete item", record: "Unknown record" });
  });

  it("shows calendar events with the name the server looked up and readable times", () => {
    const view = describeChange(
      { ...change("update_calendar_event", { event_id: "ev1", start: "2026-11-21T15:00", end: "2026-11-21T16:00", all_day: false }), record: "Dentist · Sat, Nov 21, 3:00 PM – 4:00 PM" },
      fakeData(),
    );
    expect(view).toMatchObject({ title: "Change calendar event", record: "Dentist · Sat, Nov 21, 3:00 PM – 4:00 PM" });
    expect(view.fields.map(({ label, text, edit }) => ({ label, text, edit }))).toEqual([
      { label: "Start", text: "Nov 21, 3:00 PM", edit: "text" },
      { label: "End", text: "Nov 21, 4:00 PM", edit: "text" },
      { label: "All day", text: "No", edit: undefined },
    ]);
    expect(describeChange(change("delete_calendar_event", { event_id: "ev1" }, "delete"), fakeData())).toMatchObject({ title: "Delete calendar event", record: "Calendar event", fields: [] });
  });

  it("shows the calendar by name, switchable on new events", () => {
    const options = [
      { value: "primary", label: "Pat", aliases: ["pat@example.com"] },
      { value: "gym", label: "Pat - Gym" },
    ];
    const create = describeChange(
      { ...change("create_calendar_event", { calendar_id: "pat@example.com", title: "Spin", start: "2026-11-21T07:00", end: "2026-11-21T08:00" }), choices: { calendar_id: { options, editable: true } } },
      fakeData(),
    );
    expect(create.fields[0]).toEqual({
      key: "calendar_id",
      label: "Calendar",
      text: "Pat",
      edit: "select",
      value: "primary",
      options: [
        { value: "primary", label: "Pat" },
        { value: "gym", label: "Pat - Gym" },
      ],
    });

    const remove = describeChange({ ...change("delete_calendar_event", { event_id: "e", calendar_id: "gym" }, "delete"), choices: { calendar_id: { options, editable: false } } }, fakeData());
    expect(remove.fields).toMatchObject([{ label: "Calendar", text: "Pat - Gym", edit: undefined }]);
  });
});

describe("the invite card", () => {
  const roleChoice = { role: { options: [{ value: "member", label: "Member" }, { value: "owner", label: "Owner" }], editable: true } };
  const invite = (input: Record<string, unknown>) => ({ ...change("invite_people", input), choices: roleChoice });

  it("shows one person, their role as a select, and what the role can do", () => {
    const one = invite({ emails: "ana@example.com", role: "member" });
    const view = describeChange(one, fakeData());
    expect(view.title).toBe("Invite someone");
    expect(view.fields.map(({ label, text, edit }) => ({ label, text, edit }))).toEqual([
      { label: "Email", text: "ana@example.com", edit: "longtext" },
      { label: "Role", text: "Member", edit: "select" },
    ]);
    expect(changeNote(one)).toBe("A member sees only the chores assigned to them.");
  });

  it("lists several people so they wrap between addresses, and shows an owner", () => {
    const many = invite({ emails: "ana@example.com,leo@example.com  kim@example.com", role: "owner" });
    const view = describeChange(many, fakeData());
    expect(view.title).toBe("Invite people");
    expect(view.fields[0]).toMatchObject({
      label: "Emails",
      text: "ana@example.com, leo@example.com, kim@example.com",
      items: ["ana@example.com", "leo@example.com", "kim@example.com"],
    });
    expect(view.fields[1]).toMatchObject({ text: "Owner", value: "owner" });
    expect(changeNote(many)).toBe("An owner sees and changes everything, like you.");
  });

  it("shows Member when Claude left the role out, and follows a role picked while editing", () => {
    const noRole = invite({ emails: "ana@example.com" });
    expect(describeChange(noRole, fakeData()).fields[1]).toMatchObject({ label: "Role", text: "Member", value: "member" });
    expect(changeNote(noRole, { role: "owner" })).toBe("An owner sees and changes everything, like you.");
  });

  it("checks edited emails before they're sent", () => {
    const [emails] = describeChange(invite({ emails: "ana@example.com" }), fakeData()).fields;
    expect(emails.check?.("ana@example.com, leo@example.com")).toBeNull();
    expect(emails.check?.("ana@example")).toBe("“ana@example” isn't an email address. Fix it or take it out.");
    expect(emails.check?.("")).toBe("Enter an email address like name@example.com.");
  });

  it("has no note for other changes", () => {
    expect(changeNote(change("create_work", { kind: "project", title: "Deck" }))).toBeUndefined();
  });
});

describe("an answered card", () => {
  const roleChoice = { role: { options: [{ value: "member", label: "Member" }, { value: "owner", label: "Owner" }], editable: true } };
  const invite = { ...change("invite_people", { emails: "ana@example.com, leo@example.com", role: "member" }), choices: roleChoice };
  const rows = (view: ReturnType<typeof describeChange>) => view.fields.map(({ label, text }) => [label, text]);

  it("shows what was sent after edits: the addresses, the role and its note", () => {
    const sent = answeredChange(invite, { action: "edit", input: { emails: "sam@example.com", role: "owner" } });
    const view = describeChange(sent, fakeData());
    expect(view.title).toBe("Invite someone");
    expect(rows(view)).toEqual([
      ["Email", "sam@example.com"],
      ["Role", "Owner"],
    ]);
    expect(changeNote(sent)).toBe("An owner sees and changes everything, like you.");
  });

  it("shows an edited select and number on any tool", () => {
    const calendars = { calendar_id: { options: [{ value: "primary", label: "Pat" }, { value: "gym", label: "Gym" }], editable: true } };
    const event = { ...change("create_calendar_event", { calendar_id: "primary", title: "Spin" }), choices: calendars };
    expect(rows(describeChange(answeredChange(event, { action: "edit", input: { calendar_id: "gym" } }), fakeData()))).toEqual([
      ["Calendar", "Gym"],
      ["Title", "Spin"],
    ]);

    const project = change("create_work", { kind: "project", title: "Fire pit", budget: 500 });
    expect(rows(describeChange(answeredChange(project, { action: "edit", input: { budget: 750, title: "Big fire pit" } }), fakeData()))).toEqual([
      ["Kind", "Project"],
      ["Title", "Big fire pit"],
      ["Budget", "$750"],
    ]);
  });

  it("keeps Claude's values when plainly confirmed, cancelled, or not answered yet", () => {
    for (const decision of [{ action: "confirm" } as const, { action: "cancel" } as const, undefined]) {
      expect(answeredChange(invite, decision)).toBe(invite);
    }
  });
});
