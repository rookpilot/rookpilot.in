// supabase/functions/_shared/reminders/types.ts
// Shared by every reminder job.

export const MILESTONES = ["7_days", "today", "overdue"] as const;
export type Milestone = (typeof MILESTONES)[number];

export const isMilestone = (value: unknown): value is Milestone =>
  MILESTONES.includes(value as Milestone);

/** Where a reminder can go. Add "slack", "sms", "whatsapp" here later. */
export type Channel = "email";

/** One row from reminders_due(): a task one person should hear about. */
export type DueReminder = {
  user_id: string;
  email: string;
  schedule_id: string;
  task: string;       // "Replace filter"
  item: string;       // "Furnace"
  room: string;       // "Basement"
  building: string;   // "Home"
  due_on: string;     // "2027-01-03"
  days_until: number; // negative when overdue
  channels: Channel[];
};
