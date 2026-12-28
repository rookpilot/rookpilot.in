import { shiftDays } from "@/lib/dates";
import type { Chore, ChoreTurn, Person } from "@/lib/domain/chore";
import type { ISODate } from "@/lib/domain/models";

/** The sample owner, who's "signed in" in sample data. */
export const SAMPLE_OWNER_ID = "person-alex";
const MAYA = "person-maya";

/** Two people and two chores at the house, with a few dates either side of today. */
export function sampleChores(buildingId: string, spaceId: string | null, today: ISODate): { people: Person[]; chores: Chore[]; choreTurns: ChoreTurn[] } {
  const chores: Chore[] = [
    {
      id: "chore-trash",
      buildingId,
      title: "Take out trash",
      notes: "Bins go to the curb the night before.",
      spaceId,
      assigneeId: MAYA,
      repeat: { kind: "days", count: 7 },
      startsOn: shiftDays(today, -7),
      active: true,
    },
    { id: "chore-bulb", buildingId, title: "Replace hallway bulb", notes: "", spaceId: null, assigneeId: null, repeat: { kind: "once" }, startsOn: shiftDays(today, 3), active: true },
  ];
  const turn = (id: string, choreId: string, days: number, assigneeId: string | null, done = false): ChoreTurn => ({
    id,
    choreId,
    buildingId,
    dueOn: shiftDays(today, days),
    assigneeId,
    handedFrom: null,
    reassigned: false,
    doneAt: done ? `${shiftDays(today, days)}T18:00:00Z` : null,
    doneBy: done ? assigneeId : null,
  });
  return {
    people: [
      { buildingId, userId: SAMPLE_OWNER_ID, name: "Alex", role: "owner" },
      { buildingId, userId: MAYA, name: "Maya", role: "member" },
    ],
    chores,
    choreTurns: [
      turn("turn-trash-past", "chore-trash", -7, MAYA, true),
      turn("turn-trash-today", "chore-trash", 0, MAYA),
      turn("turn-trash-next", "chore-trash", 7, MAYA),
      turn("turn-bulb", "chore-bulb", 3, null),
    ],
  };
}
