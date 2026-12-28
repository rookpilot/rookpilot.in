"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { createClient } from "@/lib/supabase/client";

import { loadMyChores } from "../my-chores-load";
import { createMyChoresStore, type MyChoresApi, type MyChoresSnapshot, type MyChoresStore } from "../my-chores-store";

async function run(request: PromiseLike<{ error: unknown }>) {
  const { error } = await request;
  if (error) throw error;
}

/** Made in the browser on first use: the page is also pre-rendered on the server. */
const supabaseApi: MyChoresApi = {
  load: (today) => loadMyChores(createClient(), today),
  complete: (turnId) => run(createClient().rpc("complete_chore", { turn_id: turnId })),
  reopen: (turnId) => run(createClient().rpc("reopen_chore", { turn_id: turnId })),
  handOff: (turnId, toUserId) => run(createClient().rpc("hand_off_chore", { turn_id: turnId, to_user: toUserId })),
};

const LOADING: MyChoresSnapshot = { status: "loading", data: null, today: "" };

/**
 * The signed-in person's chores for /my-chores. Loads on sign-in, clears on sign-out or a
 * switch of account, and refreshes the data and the date when the tab is shown again.
 */
export function useMyChores(): { snapshot: MyChoresSnapshot; store: MyChoresStore } {
  const [store] = useState(() => createMyChoresStore(supabaseApi, { onError: (message) => toast.error(message) }));
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, () => LOADING);

  useEffect(() => {
    let loadedFor: string | null = null;
    // Fires right away with the current session, then on every change.
    const { data } = createClient().auth.onAuthStateChange((_event, session) => {
      const userId = session?.user.id ?? null;
      if (userId === loadedFor) return;
      loadedFor = userId;
      store.clear();
      // Leave the auth callback before querying, as Supabase recommends.
      if (userId) setTimeout(() => void store.load(), 0);
    });

    const onVisible = () => {
      if (document.visibilityState !== "visible" || !loadedFor) return;
      store.refreshToday();
      void store.load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      data.subscription.unsubscribe();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [store]);

  return { snapshot, store };
}
