import { HOME_PATH, MY_CHORES_PATH } from "@/lib/supabase/routes";

export const CHORES_PATH = "/app/chores";

/** What a page knows about the signed-in person's buildings. */
export type Roles =
  | { status: "loading" }
  /** Loading failed, so nothing is known. It doesn't mean they have no buildings. */
  | { status: "failed" }
  | { status: "ready"; ownsBuilding: boolean; memberSomewhere: boolean };

/** What a page does with someone: wait to find out, show itself, or send them elsewhere. */
export type Arrival = { show: false } | { show: true } | { show: false; redirect: string };

/**
 * The owner app (/app). Owners stay, and so does someone in no building, who sees "Add your
 * first building". Someone who is only a member somewhere goes to their chores. A failed
 * load shows the owner app as before, with its error, instead of guessing.
 */
export function ownerAppArrival(roles: Roles): Arrival {
  if (roles.status === "loading") return { show: false };
  if (roles.status === "failed") return { show: true };
  if (!roles.ownsBuilding && roles.memberSomewhere) return { show: false, redirect: MY_CHORES_PATH };
  return { show: true };
}

/**
 * The member page (/my-chores). Someone who isn't a member anywhere goes to the owner's
 * Chores tab if they own a building, or to the app otherwise. A failed load stays and shows
 * its retry. Never sends back to /app someone /app would send here, so there's no loop.
 */
export function myChoresArrival(roles: Roles): Arrival {
  if (roles.status === "loading") return { show: false };
  if (roles.status === "failed" || roles.memberSomewhere) return { show: true };
  return { show: false, redirect: roles.ownsBuilding ? CHORES_PATH : HOME_PATH };
}
