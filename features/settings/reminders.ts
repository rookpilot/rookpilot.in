// Reminder settings: which task reminders a person gets by email. The send-reminders job reads
// these from public.notification_settings. No row means reminders are off.

export const MILESTONES = ["7_days", "today", "overdue"] as const;
export type Milestone = (typeof MILESTONES)[number];

export const MILESTONE_INFO: Record<Milestone, { name: string; description: string }> = {
  "7_days": { name: "A week before", description: "When a task is due within 7 days" },
  today: { name: "On the due day", description: "On the day a task is due" },
  overdue: { name: "When it's overdue", description: "The day after a task's due date passes" },
};

export interface ReminderSettings {
  emailEnabled: boolean;
  milestones: Milestone[];
}

/** What someone gets before they've changed anything: email off, all three reminders picked. */
export const DEFAULT_REMINDERS: ReminderSettings = { emailEnabled: false, milestones: [...MILESTONES] };

const isMilestone = (value: unknown): value is Milestone => MILESTONES.includes(value as Milestone);

/** A saved row (or none) as settings. Unknown milestones are dropped, and order follows MILESTONES. */
export function fromRow(row: { email_enabled: boolean; milestones: string[] } | null): ReminderSettings {
  if (!row) return DEFAULT_REMINDERS;
  return { emailEnabled: row.email_enabled, milestones: MILESTONES.filter((m) => row.milestones.filter(isMilestone).includes(m)) };
}

/** Turns one reminder on or off. The last one can't be turned off: switch email off instead. */
export function withMilestone(settings: ReminderSettings, milestone: Milestone, on: boolean): ReminderSettings {
  const picked = new Set(settings.milestones);
  if (on) picked.add(milestone);
  else if (picked.size > 1) picked.delete(milestone);
  return { ...settings, milestones: MILESTONES.filter((m) => picked.has(m)) };
}

/** True when this switch is the only reminder left on, so it can't be turned off. */
export const isLastMilestone = (settings: ReminderSettings, milestone: Milestone) =>
  settings.milestones.length === 1 && settings.milestones[0] === milestone;

/** The browser's time zone, so "due today" means the person's today. Null if it can't tell. */
export function browserTimeZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}
