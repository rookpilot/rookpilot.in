import type { AppData } from "@/lib/data/types";
import type { Person } from "@/lib/domain/chore";
import { HOME_PATH, MY_CHORES_PATH } from "@/lib/supabase/routes";

export const CHORES_PATH = "/app/chores";

/*
 * The Chores tab can be opened for one person, from the People tab: ?person=<user id> shows only
 * their dates, and &add=1 also opens "Add a chore" with them picked. Both are in the URL so they
 * survive a refresh and back. The filter chips keep ?person= up to date; closing the add dialog
 * takes &add away, so it doesn't open again.
 */
const PERSON_PARAM = "person";
const ADD_PARAM = "add";

/** The Chores tab showing one person's dates, and with `add`, the add dialog open with them picked. */
export function choresForHref(userId: string, { add = false }: { add?: boolean } = {}): string {
  const params = new URLSearchParams({ [PERSON_PARAM]: userId });
  if (add) params.set(ADD_PARAM, "1");
  return `${CHORES_PATH}?${params}`;
}

/** Whose dates the URL asks for: someone in the building, nobody ("none"), or everyone. */
export interface ChoresParams {
  filter: "all" | "none" | (string & {});
  /** The add dialog should be open. */
  adding: boolean;
  /** Who to pick in it: the person in the URL, if they're in the building. */
  addFor: string | null;
}

/** Reads ?person= and &add= on the Chores tab. Someone who isn't in the building is ignored. */
export function readChoresParams(params: Pick<URLSearchParams, "get">, people: Person[]): ChoresParams {
  const person = params.get(PERSON_PARAM);
  const known = person !== null && people.some((p) => p.userId === person);
  return {
    filter: person === "none" ? "none" : known ? person : "all",
    adding: params.get(ADD_PARAM) === "1",
    addFor: known ? person : null,
  };
}

/**
 * Whether the add dialog the URL asks for shows. Closing it remembers the URL it was closed at,
 * so it stays shut while router.replace takes &add=1 away. Once the URL has no &add=1, that's
 * forgotten, so following the same link again opens it again. `closedAt` is what to remember next.
 */
export function urlAddDialog(adding: boolean, query: string, closedAt: string | null): { open: boolean; closedAt: string | null } {
  if (!adding) return { open: false, closedAt: null };
  return { open: closedAt !== query, closedAt };
}

/** The same URL with a new filter, or without the add dialog. Other values, like the view, stay. */
export function choresHrefWith(params: URLSearchParams, change: { filter?: string; adding?: false }): string {
  const next = new URLSearchParams(params);
  if (change.filter !== undefined) {
    if (change.filter === "all") next.delete(PERSON_PARAM);
    else next.set(PERSON_PARAM, change.filter);
  }
  if (change.adding === false) next.delete(ADD_PARAM);
  const query = next.toString();
  return query ? `${CHORES_PATH}?${query}` : CHORES_PATH;
}

/** What a page knows about the signed-in person's buildings. */
export type Roles =
  | { status: "loading" }
  /** Loading failed, so nothing is known. It doesn't mean they have no buildings. */
  | { status: "failed" }
  | { status: "ready"; ownsBuilding: boolean; memberSomewhere: boolean };

/** The owner store's view of the person: owned buildings are the ones it loads. */
export function ownerRoles(data: AppData | null, failed: boolean): Roles {
  if (data) return { status: "ready", ownsBuilding: data.buildings.length > 0, memberSomewhere: data.memberOf.length > 0 };
  return failed ? { status: "failed" } : { status: "loading" };
}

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
 * its retry. Given the same roles, this and ownerAppArrival never both redirect. The two pages
 * load separately, though, and the owner store keeps what it loaded earlier, so before sending
 * someone away the page reloads the owner store (reloadAppDataFresh). Both then decide from
 * data at least as new as this, and a change of roles can't bounce them back and forth.
 */
export function myChoresArrival(roles: Roles): Arrival {
  if (roles.status === "loading") return { show: false };
  if (roles.status === "failed" || roles.memberSomewhere) return { show: true };
  return { show: false, redirect: roles.ownsBuilding ? CHORES_PATH : HOME_PATH };
}
