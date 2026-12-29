"use client";

import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { reloadAppDataFresh } from "@/lib/data/store";
import { createClient } from "@/lib/supabase/client";

import { acceptInvite, loadInviteDetails, type InviteDetails } from "../api";
import { inviteErrorKey, inviteErrorMessage } from "../invites";
import { afterJoinPath, joinView, type DetailsLoad, type JoinView, type Viewer } from "../join";

/** Who's signed in, followed as it changes (logging out here shows the signed-out page). */
function useViewer(): Viewer {
  const [viewer, setViewer] = useState<Viewer>({ status: "loading" });
  useEffect(() => {
    // Fires right away with the current session, then on every change.
    const { data } = createClient().auth.onAuthStateChange((_event, session) => {
      const email = session?.user.email;
      setViewer(session ? { status: "signed-in", email: email ?? "" } : { status: "signed-out" });
    });
    return () => data.subscription.unsubscribe();
  }, []);
  return viewer;
}

/** A load's result, with what it was for, so a result for another token or account is never shown. */
interface Loaded {
  key: string;
  result: { status: "failed" } | { status: "ready"; details: InviteDetails | null };
}

export type JoinState = { status: "idle" } | { status: "pending" } | { status: "joined" } | { status: "error"; message: string };

/**
 * The join page's data and its one action. Opening the link only shows the invite: joining takes
 * the Join button. The details are loaded again when the person signs in or out, since what
 * they see depends on it, and each time the page is shown again.
 */
export function useJoinInvite(token: string) {
  const router = useRouter();
  const viewer = useViewer();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [join, setJoin] = useState<JoinState>({ status: "idle" });
  // State updates land after a render, so a fast second tap could slip past `pending`.
  const joining = useRef(false);

  const viewerKey = viewer.status === "signed-in" ? `in:${viewer.email}` : viewer.status;
  const key = `${token}|${viewerKey}|${attempt}`;

  useEffect(() => {
    if (viewer.status === "loading") return;
    let current = true;
    loadInviteDetails(createClient(), token)
      .then((details) => current && setLoaded({ key, result: { status: "ready", details } }))
      .catch(() => {
        // Not logged with the error: it could include the token.
        console.error("Loading an invite failed");
        if (current) setLoaded({ key, result: { status: "failed" } });
      });
    return () => {
      current = false;
    };
  }, [key, token, viewer.status]);

  // Next.js keeps this page mounted but hidden after leaving it. Forget a join in progress or
  // its error then, so coming back starts fresh.
  useLayoutEffect(
    () => () => {
      setJoin({ status: "idle" });
      joining.current = false;
    },
    [],
  );

  const load: DetailsLoad = loaded?.key === key ? loaded.result : { status: "loading" };
  const view: JoinView = joinView(load, viewer);

  async function accept() {
    if (joining.current) return;
    joining.current = true;
    setJoin({ status: "pending" });
    try {
      const { buildingId, role } = await acceptInvite(createClient(), token);
      setJoin({ status: "joined" });
      // The owner app and My chores decide where to send people from what they loaded. Load
      // fresh, or the old data (not in this building yet) could send them to the wrong place.
      reloadAppDataFresh(role === "owner" ? { selectBuildingId: buildingId } : {});
      router.replace(afterJoinPath(role));
    } catch (error) {
      joining.current = false;
      const reason = inviteErrorKey(error);
      // It expired or went away meanwhile: show that page instead.
      if (reason === "invite_expired" || reason === "invite_not_found") {
        setJoin({ status: "idle" });
        setAttempt((n) => n + 1);
      } else {
        setJoin({ status: "error", message: inviteErrorMessage(error, "Couldn't join. Check your connection and try again.") });
      }
    }
  }

  return {
    view,
    join,
    accept,
    retry: () => setAttempt((n) => n + 1),
    signOut: () => void createClient().auth.signOut(),
  };
}
