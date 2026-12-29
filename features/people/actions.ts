import { dispatch } from "@/lib/data/store";
import type { BuildingRole, Person } from "@/lib/domain/chore";

/** Every change the People tab can make. The store saves it, or reloads and says why it couldn't. */
export const peopleActions = {
  setRole(person: Person, role: BuildingRole) {
    dispatch({ type: "setPersonRole", buildingId: person.buildingId, userId: person.userId, role });
  },
  remove(person: Person) {
    dispatch({ type: "removePerson", buildingId: person.buildingId, userId: person.userId });
  },
};
