import type { Chore, ChoreTurn } from "@/lib/domain/chore";
import type { Building } from "@/lib/domain/models";

import type { MyChoresData } from "./my-chores-load";

/** Leo's chores at one house, for tests. Today is 2026-12-10. */
export const TODAY = "2026-12-10";
export const LEO = "leo";
export const MAYA = "maya";

const building: Building = {
  id: "house",
  name: "Elm Street house",
  type: "house",
  address: { line1: "", line2: "", city: "", region: "", postalCode: "", country: "US" },
  beds: null,
  baths: null,
  yearBuilt: null,
  sqft: null,
  hemisphere: "north",
};

const chore = (id: string, title: string, spaceId: string | null = null): Chore => ({
  id,
  buildingId: "house",
  title,
  notes: "",
  spaceId,
  assigneeId: LEO,
  repeat: { kind: "days", count: 1 },
  startsOn: "2026-12-01",
  active: true,
});

export const turn = (id: string, choreId: string, dueOn: string, patch: Partial<ChoreTurn> = {}): ChoreTurn => ({
  id,
  choreId,
  buildingId: "house",
  dueOn,
  assigneeId: LEO,
  handedFrom: null,
  reassigned: false,
  doneAt: null,
  doneBy: null,
  ...patch,
});

export function fixture(): MyChoresData {
  return {
    userId: LEO,
    ownsBuilding: false,
    buildings: [building],
    spaces: [{ id: "garage", buildingId: "house", name: "Garage", kind: "garage" }],
    chores: [chore("trash", "Take out trash", "garage"), chore("plants", "Water the plants")],
    turns: [
      turn("trash-8", "trash", "2026-12-08"),
      turn("trash-9", "trash", "2026-12-09"),
      turn("trash-10", "trash", TODAY),
      turn("plants-10", "plants", TODAY, { handedFrom: MAYA }),
      turn("trash-12", "trash", "2026-12-12"),
    ],
    people: [
      { buildingId: "house", userId: LEO, name: "Leo", role: "member" },
      { buildingId: "house", userId: MAYA, name: "Maya", role: "owner" },
    ],
  };
}
