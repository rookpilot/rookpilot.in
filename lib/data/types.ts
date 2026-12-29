import type { Invite } from "@/features/invites/invites";
import type { Chore, ChoreTurn, Person } from "@/lib/domain/chore";
import type { Attachment, Building, Contact, ISODate, Item, LogEntry, Schedule, Space, Work } from "@/lib/domain/models";

/** Everything the signed-in person can see, loaded from Supabase. */
export interface AppData {
  buildings: Building[];
  spaces: Space[];
  items: Item[];
  schedules: Schedule[];
  logs: LogEntry[];
  work: Work[];
  contacts: Contact[];
  attachments: Attachment[];
  chores: Chore[];
  /** Open dates, and dates due in the last 90 days or later. */
  choreTurns: ChoreTurn[];
  /** Everyone in the buildings the person owns, owners and members. */
  people: Person[];
  /** Emails of the people in owned buildings, by user id. Empty when they couldn't be loaded. */
  emails: Record<string, string>;
  /** Open and expired invites to the buildings the person owns. Null when they couldn't be loaded. */
  invites: Invite[] | null;
  /** Who's signed in, or null before anyone is. */
  userId: string | null;
  /** Buildings where the person is a member, not an owner. Their chores there are on /my-chores. */
  memberOf: string[];
  currentBuildingId: string | null;
  /** The date the data was loaded, used for due-date math. */
  today: ISODate;
}

/** A new item plus the timers created for it. */
export interface NewItems {
  items: Item[];
  schedules: Schedule[];
}
