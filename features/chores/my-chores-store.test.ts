import { describe, expect, it, vi } from "vitest";

import { fixture, MAYA } from "./my-chores.fixture";
import { selectMyTurns } from "./my-chores";
import type { MyChoresData } from "./my-chores-load";
import { createMyChoresStore, type MyChoresApi } from "./my-chores-store";

const NOW = new Date(2026, 11, 10, 9);

/** A fake server holding one copy of the data, with hooks to hold or fail calls. */
function fakeApi(saved: MyChoresData = fixture()) {
  const calls: string[] = [];
  const api: MyChoresApi & { saved: MyChoresData; calls: string[] } = {
    saved,
    calls,
    load: vi.fn(async () => structuredClone(api.saved)),
    complete: vi.fn(async (id: string) => {
      calls.push(`complete ${id}`);
      api.saved.turns = api.saved.turns.map((t) => (t.id === id && !t.doneAt ? { ...t, doneAt: NOW.toISOString(), doneBy: api.saved.userId } : t));
    }),
    reopen: vi.fn(async (id: string) => {
      calls.push(`reopen ${id}`);
      api.saved.turns = api.saved.turns.map((t) => (t.id === id ? { ...t, doneAt: null, doneBy: null } : t));
    }),
    handOff: vi.fn(async (id: string, to: string) => {
      calls.push(`handOff ${id} ${to}`);
      api.saved.turns = api.saved.turns.map((t) => (t.id === id ? { ...t, assigneeId: to, handedFrom: t.assigneeId } : t));
    }),
  };
  return api;
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

async function ready(api = fakeApi(), onError = vi.fn()) {
  const store = createMyChoresStore(api, { now: () => NOW, onError });
  await store.load();
  return { store, api, onError, turn: (id: string) => store.getSnapshot().data!.turns.find((t) => t.id === id)! };
}

describe("my chores store", () => {
  it("loads, and shows the failed state with nothing on screen when that fails", async () => {
    const api = fakeApi();
    api.load = vi.fn().mockRejectedValueOnce(new Error("offline")).mockImplementation(async () => structuredClone(api.saved));
    const store = createMyChoresStore(api, { now: () => NOW });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await store.load();
    expect(store.getSnapshot()).toMatchObject({ status: "failed", data: null });
    await store.load();
    expect(store.getSnapshot().status).toBe("ready");
  });

  it("marks a date done on screen at once, and a quick second tap does nothing", async () => {
    const { store, api, turn } = await ready();
    expect(store.complete("trash-10")).toBe(true);
    expect(turn("trash-10").doneAt).toBe(NOW.toISOString());
    expect(store.complete("trash-10")).toBe(false);
    await flush();
    expect(api.calls).toEqual(["complete trash-10"]);
  });

  it("undoes a done date", async () => {
    const { store, api, turn } = await ready();
    store.complete("trash-10");
    expect(store.reopen("trash-10")).toBe(true);
    expect(turn("trash-10").doneAt).toBeNull();
    await flush();
    expect(api.calls).toEqual(["complete trash-10", "reopen trash-10"]);
    expect(api.saved.turns.find((t) => t.id === "trash-10")?.doneAt).toBeNull();
  });

  it("hands a date off: it leaves the list right away, and finished dates can't be handed off", async () => {
    const { store, api } = await ready();
    expect(store.handOff("trash-10", MAYA)).toBe(true);
    expect(selectMyTurns(store.getSnapshot().data!).map((e) => e.turn.id)).not.toContain("trash-10");
    store.complete("trash-12");
    expect(store.handOff("trash-12", MAYA)).toBe(false);
    await flush();
    expect(api.calls).toEqual(["handOff trash-10 maya", "complete trash-12"]);
  });

  it("says so and reloads what's saved when a save fails", async () => {
    const { store, api, onError, turn } = await ready();
    vi.spyOn(console, "error").mockImplementation(() => {});
    api.complete = vi.fn().mockRejectedValueOnce(new Error("nope"));
    store.complete("trash-10");
    expect(turn("trash-10").doneAt).not.toBeNull();
    await flush();
    await flush();
    expect(onError).toHaveBeenCalledWith("Couldn't save that change. Showing what's saved.");
    expect(turn("trash-10").doneAt).toBeNull();
  });

  it("doesn't let a reload that started earlier undo a newer change", async () => {
    const { store, api, turn } = await ready();
    // The reload reads the server before the change is saved...
    let release!: () => void;
    const before = structuredClone(api.saved);
    api.load = vi.fn().mockImplementationOnce(() => new Promise<MyChoresData>((resolve) => (release = () => resolve(before)))).mockImplementation(async () => structuredClone(api.saved));
    const reload = store.load();
    await flush();
    store.complete("trash-10");
    release();
    await reload;
    // ...so it reads again once the save is done, and the change stays.
    expect(turn("trash-10").doneAt).not.toBeNull();
    expect(api.load).toHaveBeenCalledTimes(2);
  });

  it("clears everything on sign-out, and a load in flight doesn't bring it back", async () => {
    const { store, api } = await ready();
    let release!: () => void;
    api.load = vi.fn(() => new Promise<MyChoresData>((resolve) => (release = () => resolve(fixture()))));
    const reload = store.load();
    await flush();
    store.clear();
    release();
    await reload;
    expect(store.getSnapshot()).toMatchObject({ status: "loading", data: null });
  });

  it("picks up the new date when the tab comes back the next day", async () => {
    let now = NOW;
    const store = createMyChoresStore(fakeApi(), { now: () => now });
    expect(store.getSnapshot().today).toBe("2026-12-10");
    now = new Date(2026, 11, 11, 7);
    store.refreshToday();
    expect(store.getSnapshot().today).toBe("2026-12-11");
  });
});
