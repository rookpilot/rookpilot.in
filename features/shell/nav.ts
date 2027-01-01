import { CalendarDays, ClipboardCheck, DoorOpen, Hammer, History, House, IdCard, ListChecks, Settings, Users, Wrench, type LucideIcon } from "lucide-react";

import { PEOPLE_PATH } from "@/features/people/routes";
import { MY_CHORES_PATH } from "@/lib/supabase/routes";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Which overdue count shows next to this link: timers or chore dates. */
  overdue?: "schedule" | "chores";
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Building",
    items: [
      { label: "Home", href: "/app", icon: House },
      { label: "Schedule", href: "/app/schedule", icon: CalendarDays, overdue: "schedule" },
      { label: "Chores", href: "/app/chores", icon: ListChecks, overdue: "chores" },
      { label: "Building", href: "/app/building", icon: DoorOpen },
      { label: "History", href: "/app/history", icon: History },
    ],
  },
  {
    label: "Work",
    items: [
      { label: "Projects", href: "/app/projects", icon: Hammer },
      { label: "Repairs", href: "/app/repairs", icon: Wrench },
    ],
  },
  {
    label: "Account",
    items: [
      // Who's in the building. Not Users: that's Pros, the people you hire.
      { label: "People", href: PEOPLE_PATH, icon: IdCard },
      { label: "Pros", href: "/app/contacts", icon: Users },
      { label: "Settings", href: "/app/settings", icon: Settings },
    ],
  },
];

/** Shown only to someone who is also a member of a building, to switch to their own chores. */
export const MEMBER_NAV_GROUP: NavGroup = {
  label: "As a member",
  items: [{ label: "My chores", href: MY_CHORES_PATH, icon: ClipboardCheck }],
};

/** Home only matches exactly; other tabs also match their sub-pages. */
export function isActive(href: string, pathname: string): boolean {
  return href === "/app" ? pathname === "/app" : pathname === href || pathname.startsWith(`${href}/`);
}
