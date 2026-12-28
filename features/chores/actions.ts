import { toISODate } from "@/lib/dates";
import { dispatch, newId } from "@/lib/data/store";
import type { AppData } from "@/lib/data/types";
import type { Chore, ChoreTurn } from "@/lib/domain/chore";
import type { Building } from "@/lib/domain/models";

export type ChoreForm = Omit<Chore, "id" | "buildingId">;

/** Every change the Chores tab can make. */
export function createChoreActions(data: AppData, building: Building) {
  const clean = (form: ChoreForm): ChoreForm => ({ ...form, title: form.title.trim(), notes: form.notes.trim() });

  /** The browser's date right now, not when the page loaded: a tab can stay open for days. */
  const today = () => toISODate(new Date());

  return {
    /** Adds a chore, or changes `existing`. */
    save(form: ChoreForm, existing?: Chore): string {
      const id = existing?.id ?? newId();
      dispatch({ type: "saveChore", chore: { id, buildingId: building.id, ...clean(form) }, today: today() });
      return id;
    },
    setActive(chore: Chore, active: boolean) {
      dispatch({ type: "saveChore", chore: { ...chore, active }, today: today() });
    },
    remove(id: string) {
      dispatch({ type: "deleteChore", id });
    },
    complete(turn: ChoreTurn) {
      if (!data.userId) return;
      dispatch({ type: "completeChoreTurn", id: turn.id, doneAt: new Date().toISOString(), doneBy: data.userId });
    },
    reopen(turn: ChoreTurn) {
      dispatch({ type: "reopenChoreTurn", id: turn.id });
    },
    /** One date to someone else, or to nobody (null). */
    handOff(turn: ChoreTurn, toUserId: string | null) {
      dispatch({ type: "handOffChoreTurn", id: turn.id, toUserId });
    },
  };
}

export type ChoreActions = ReturnType<typeof createChoreActions>;
