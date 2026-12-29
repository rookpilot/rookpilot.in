import { toISODate } from "@/lib/dates";
import { handOffTurn, type ChoreTurn } from "@/lib/domain/chore";
import type { ISODate } from "@/lib/domain/models";

import type { MyChoresData } from "./my-chores-load";

/*
 * The data behind /my-chores, kept apart from the owner app's store. A change shows on screen
 * right away and is saved in the background, one at a time, in order. If a save fails, the
 * screen reloads what's saved. A load waits for pending saves and reads again if a change was
 * made while it ran, so an older load never undoes a newer change.
 */

export interface MyChoresApi {
  /** Null when nobody is signed in. */
  load(today: ISODate): Promise<MyChoresData | null>;
  complete(turnId: string): Promise<void>;
  reopen(turnId: string): Promise<void>;
  handOff(turnId: string, toUserId: string): Promise<void>;
}

export interface MyChoresSnapshot {
  status: "loading" | "failed" | "ready";
  /** Kept while a refresh runs, so the screen doesn't flash. */
  data: MyChoresData | null;
  /** The browser's date, updated when the tab comes back. */
  today: ISODate;
}

interface Options {
  now?: () => Date;
  /** Shown when a save or a refresh fails. */
  onError?: (message: string) => void;
}

export function createMyChoresStore(api: MyChoresApi, { now = () => new Date(), onError = () => {} }: Options = {}) {
  let snapshot: MyChoresSnapshot = { status: "loading", data: null, today: toISODate(now()) };
  let loadToken = 0;
  let saves: Promise<void> = Promise.resolve();
  const listeners = new Set<() => void>();

  function set(next: Partial<MyChoresSnapshot>) {
    snapshot = { ...snapshot, ...next };
    for (const listener of listeners) listener();
  }

  /** Changes one date on screen. */
  function changeTurns(update: (turns: ChoreTurn[]) => ChoreTurn[]) {
    if (snapshot.data) set({ data: { ...snapshot.data, turns: update(snapshot.data.turns) } });
  }

  function findTurn(id: string): ChoreTurn | undefined {
    return snapshot.data?.turns.find((t) => t.id === id);
  }

  async function load() {
    const token = ++loadToken;
    if (!snapshot.data) set({ status: "loading" });
    try {
      let loaded: MyChoresData | null;
      let waitedFor: Promise<void>;
      do {
        waitedFor = saves;
        await waitedFor;
        loaded = await api.load(snapshot.today);
        if (token !== loadToken) return;
      } while (saves !== waitedFor);
      set({ status: "ready", data: loaded });
    } catch (error) {
      if (token !== loadToken) return;
      console.error("Loading chores failed", error);
      // With chores on screen, keep them and say so. With nothing, show the retry.
      if (snapshot.data) onError("Couldn't refresh your chores. Check your connection.");
      else set({ status: "failed" });
    }
  }

  function save(run: () => Promise<void>, what: string) {
    saves = saves.then(run).catch((error) => {
      console.error(`Saving "${what}" failed`, error);
      onError("Couldn't save that change. Showing what's saved.");
      void load();
    });
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    load,
    /** Uses the browser's date again, for a tab left open overnight. */
    refreshToday() {
      const today = toISODate(now());
      if (today !== snapshot.today) set({ today });
    },
    /** Forgets everything, on sign-out or a switch of account. Stops loads in flight. */
    clear() {
      loadToken++;
      set({ status: "loading", data: null });
    },
    /** Returns false when there was nothing to do, like a second tap on Done. */
    complete(turnId: string): boolean {
      const turn = findTurn(turnId);
      const userId = snapshot.data?.userId;
      if (!turn || turn.doneAt || !userId) return false;
      const doneAt = now().toISOString();
      changeTurns((turns) => turns.map((t) => (t.id === turnId ? { ...t, doneAt, doneBy: userId } : t)));
      save(() => api.complete(turnId), "complete");
      return true;
    },
    reopen(turnId: string): boolean {
      const turn = findTurn(turnId);
      if (!turn?.doneAt) return false;
      changeTurns((turns) => turns.map((t) => (t.id === turnId ? { ...t, doneAt: null, doneBy: null } : t)));
      save(() => api.reopen(turnId), "reopen");
      return true;
    },
    /** One date to someone else in its building. It's theirs now, so it leaves this list. */
    handOff(turnId: string, toUserId: string): boolean {
      const data = snapshot.data;
      const turn = findTurn(turnId);
      if (!data || !turn || turn.doneAt || toUserId === turn.assigneeId) return false;
      const chore = data.chores.find((c) => c.id === turn.choreId);
      // Kept with its new person, which drops it from this person's list until the next load.
      changeTurns((turns) => turns.map((t) => (t.id === turnId ? handOffTurn(t, toUserId, chore?.assigneeId ?? null) : t)));
      save(() => api.handOff(turnId, toUserId), "handOff");
      return true;
    },
  };
}

export type MyChoresStore = ReturnType<typeof createMyChoresStore>;
