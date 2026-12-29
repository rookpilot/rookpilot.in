// supabase/functions/_shared/reminders/types.ts
// Shared by every reminder job.

export const MILESTONES = ["7_days", "today", "overdue"] as const;
export type Milestone = (typeof MILESTONES)[number];

export const isMilestone = (value: unknown): value is Milestone =>
  MILESTONES.includes(value as Milestone);

/** Where a reminder can go. Add "slack", "sms", "whatsapp" here later. */
export type Channel = "email";

/** What a reminder is about: a repeating task, a project, a repair, or one date of a chore. */
export type ReminderKind = "schedule" | "project" | "repair" | "chore";

/** One row from reminders_due(): something one person should hear about. */
export type DueReminder = {
  user_id: string;
  email: string;
  kind: ReminderKind;
  schedule_id: string | null; // set for schedules
  work_id: string | null;     // set for projects and repairs
  chore_turn_id: string | null; // set for chores: the one date
  task: string;         // "Replace filter"
  item: string | null;  // "Furnace"; projects and repairs may have none, chores never have one
  room: string | null;  // "Basement"; projects, repairs and chores may have none
  building: string;     // "Home"
  due_on: string;     // "2027-01-03"
  days_until: number; // negative when overdue
  channels: Channel[];
  notes: string | null; // chores only: the chore's notes, maybe ""
  role: "owner" | "member" | null; // chores only: their role in the building, for the email's link
};
