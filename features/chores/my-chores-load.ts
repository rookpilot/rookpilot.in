import type { SupabaseClient } from "@supabase/supabase-js";

import { shiftDays } from "@/lib/dates";
import { readAll, signedInRoles } from "@/lib/data/remote";
import { buildingFromRow, choreFromRow, choreTurnFromRow, peopleFromRows, spaceFromRow } from "@/lib/data/rows";
import type { Chore, ChoreTurn, Person } from "@/lib/domain/chore";
import type { Building, ISODate, Space } from "@/lib/domain/models";
import type { Database } from "@/lib/supabase/database.types";

type Client = SupabaseClient<Database>;

/** What /my-chores shows: the person's own dates in buildings where they're a member. */
export interface MyChoresData {
  userId: string;
  /** Whether they also own a building, for the "Manage my buildings" link. */
  ownsBuilding: boolean;
  /** Buildings where they're a member. Buildings they own aren't here. */
  buildings: Building[];
  /** The rooms of those buildings, for names. */
  spaces: Space[];
  /** Chores they have a date of. */
  chores: Chore[];
  /** Their open dates, and their dates due in the last 90 days. */
  turns: ChoreTurn[];
  /** Everyone in those buildings, for handing a date to. */
  people: Person[];
}

/** How far back finished dates are loaded, like the owner's Chores tab. */
const HISTORY_DAYS = 90;

/**
 * The signed-in person's chores in the buildings where they're a member, or null when
 * nobody is signed in. The access rules let an owner read every date in their buildings,
 * so dates are filtered here to this person and to member buildings, explicitly.
 */
export async function loadMyChores(supabase: Client, today: ISODate): Promise<MyChoresData | null> {
  const { userId, owned, memberOf } = await signedInRoles(supabase);
  if (!userId) return null;
  const base = { userId, ownsBuilding: owned.length > 0 };
  if (memberOf.length === 0) return { ...base, buildings: [], spaces: [], chores: [], turns: [], people: [] };

  const since = shiftDays(today, -HISTORY_DAYS);
  const [buildings, spaces, turns, chores, members, profiles] = await Promise.all([
    readAll((from, to) => supabase.from("buildings").select("*").in("id", memberOf).order("created_at").order("id").range(from, to)),
    readAll((from, to) =>
      supabase.from("spaces").select("*").in("building_id", memberOf).order("sort_order").order("created_at").order("id").range(from, to),
    ),
    readAll((from, to) =>
      supabase
        .from("chore_turns")
        .select("*")
        .eq("assignee_id", userId)
        .in("building_id", memberOf)
        .or(`done_at.is.null,due_on.gte.${since}`)
        .order("due_on")
        .order("id")
        .range(from, to),
    ),
    // The access rules only show a member the chores they have a date of.
    readAll((from, to) => supabase.from("chores").select("*").in("building_id", memberOf).order("created_at").order("id").range(from, to)),
    readAll((from, to) =>
      supabase.from("building_members").select("building_id, user_id, role").in("building_id", memberOf).order("building_id").order("user_id").range(from, to),
    ),
    readAll((from, to) => supabase.from("profiles").select("id, full_name").order("id").range(from, to)),
  ]);

  const used = new Set(turns.map((t) => t.chore_id));
  const mine = chores.filter((c) => used.has(c.id)).map(choreFromRow);
  const known = new Set(mine.map((c) => c.id));
  return {
    ...base,
    buildings: buildings.map(buildingFromRow),
    spaces: spaces.map(spaceFromRow),
    chores: mine,
    turns: turns.filter((t) => known.has(t.chore_id)).map(choreTurnFromRow),
    people: peopleFromRows(members, profiles),
  };
}
