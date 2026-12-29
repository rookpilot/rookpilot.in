import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { AppData } from "@/lib/data/types";

/*
 * The real owner store and the real arrival rules, with Supabase faked. Walks through what the
 * two pages do when someone's roles change while the app is open, counting redirects.
 */

const loadAppData = vi.fn();
vi.mock("@/lib/data/remote", () => ({ loadAppData: (...args: unknown[]) => loadAppData(...args), persist: vi.fn() }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: {
      onAuthStateChange: (callback: (event: string, session: unknown) => void) => {
        callback("INITIAL_SESSION", { user: { id: "leo" } });
        return { data: { subscription: { unsubscribe() {} } } };
      },
    },
  }),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function loaded(patch: Partial<AppData>): Omit<AppData, "currentBuildingId"> {
  return {
    buildings: [],
    spaces: [],
    items: [],
    schedules: [],
    logs: [],
    work: [],
    contacts: [],
    attachments: [],
    chores: [],
    choreTurns: [],
    people: [],
    userId: "leo",
    emails: {},
    invites: [],
    memberOf: [],
    today: "2026-12-10",
    ...patch,
  };
}

const building = (id: string) => ({
  id,
  name: id,
  type: "house" as const,
  address: { line1: "", line2: "", city: "", region: "", postalCode: "", country: "US" },
  beds: null,
  baths: null,
  yearBuilt: null,
  sqft: null,
  hemisphere: "north" as const,
});

/** The modules each test loads. Importing them the first time is slow, so it's done once up front. */
const loadModules = () => Promise.all([import("@/lib/data/store"), import("./routes"), import("@/lib/data/selectors")]);

/** A fresh copy of the store and rules, since the store keeps its state in the module. */
async function app() {
  vi.resetModules();
  const [store, routes, selectors] = await loadModules();
  const redirects: string[] = [];
  /** What /app does right now: null while it waits or shows, or where it sends them. */
  function visitOwnerApp() {
    const { data, failed } = store.appDataState();
    const arrival = routes.ownerAppArrival(routes.ownerRoles(data, failed));
    if ("redirect" in arrival) redirects.push(arrival.redirect);
    return { arrival, building: data ? selectors.selectCurrentBuilding(data) : undefined };
  }
  /** What /my-chores does with the roles its own fresh load found. */
  function visitMyChores(ownsBuilding: boolean, memberSomewhere: boolean) {
    const arrival = routes.myChoresArrival({ status: "ready", ownsBuilding, memberSomewhere });
    if ("redirect" in arrival) {
      store.reloadAppDataFresh();
      redirects.push(arrival.redirect);
    }
    return arrival;
  }
  return { store, redirects, visitOwnerApp, visitMyChores };
}

describe("leaving /my-chores after someone's roles change", () => {
  let storage: Map<string, string>;

  // Transforms the modules once, so each test's time limit covers only the test. After this,
  // app()'s reset only re-runs them, which takes milliseconds.
  beforeAll(async () => {
    await loadModules();
  }, 30_000);

  beforeEach(() => {
    loadAppData.mockReset();
    storage = new Map();
    vi.stubGlobal("window", {
      localStorage: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v) },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("lands a removed member on /app with Add your first building, after one redirect", async () => {
    const { redirects, visitOwnerApp, visitMyChores } = await app();
    // A member-only person opens /app and is sent to their chores.
    loadAppData.mockResolvedValue(loaded({ memberOf: ["elm"] }));
    visitOwnerApp();
    await flush();
    await flush();
    expect(visitOwnerApp().arrival).toEqual({ show: false, redirect: "/my-chores" });
    redirects.length = 0;

    // An owner removes them. Back on the tab, /my-chores reloads and finds no building.
    loadAppData.mockResolvedValue(loaded({ memberOf: [] }));
    expect(visitMyChores(false, false)).toEqual({ show: false, redirect: "/app" });

    // /app waits for its own fresh load instead of using what it had...
    expect(visitOwnerApp().arrival).toEqual({ show: false });
    await flush();
    await flush();
    // ...then shows the owner app with no building, which asks them to add one.
    expect(visitOwnerApp()).toEqual({ arrival: { show: true }, building: null });
    expect(redirects).toEqual(["/app"]);
    expect(loadAppData).toHaveBeenCalledTimes(2);
  });

  it("lands someone who still owns a building on /app/chores, with their building still selected", async () => {
    const { redirects, visitOwnerApp, visitMyChores } = await app();
    storage.set("rookpilot:building", "moms");
    loadAppData.mockResolvedValue(loaded({ buildings: [building("first"), building("moms")], memberOf: ["elm"] }));
    visitOwnerApp();
    await flush();
    await flush();
    expect(visitOwnerApp().building?.id).toBe("moms");

    loadAppData.mockResolvedValue(loaded({ buildings: [building("first"), building("moms")], memberOf: [] }));
    expect(visitMyChores(true, false)).toEqual({ show: false, redirect: "/app/chores" });
    expect(visitOwnerApp().arrival).toEqual({ show: false });
    await flush();
    await flush();
    expect(visitOwnerApp().arrival).toEqual({ show: true });
    expect(visitOwnerApp().building?.id).toBe("moms");
    expect(redirects).toEqual(["/app/chores"]);
  });

  it("shows the owner app's failed state, not a redirect, when that fresh load fails", async () => {
    const { redirects, visitOwnerApp, visitMyChores } = await app();
    vi.spyOn(console, "error").mockImplementation(() => {});
    loadAppData.mockResolvedValue(loaded({ memberOf: ["elm"] }));
    visitOwnerApp();
    await flush();
    await flush();
    redirects.length = 0;

    loadAppData.mockRejectedValue(new Error("offline"));
    visitMyChores(false, false);
    await flush();
    await flush();
    expect(visitOwnerApp().arrival).toEqual({ show: true });
    expect(redirects).toEqual(["/app"]);
  });

  it("doesn't load twice when the owner app hasn't loaded anything yet", async () => {
    const { visitOwnerApp, visitMyChores } = await app();
    loadAppData.mockResolvedValue(loaded({}));
    // Opened straight on /my-chores: the owner store hasn't started, so its first load is fresh anyway.
    visitMyChores(false, false);
    visitOwnerApp();
    await flush();
    await flush();
    expect(visitOwnerApp().arrival).toEqual({ show: true });
    expect(loadAppData).toHaveBeenCalledTimes(1);
  });
});
