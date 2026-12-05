"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import type { GoogleService } from "@/lib/google/scopes";
import { createClient } from "@/lib/supabase/client";

import { SERVICE_SHORT_NAMES, withoutService, type GoogleConnection } from "../google-connection";

type State = { loading: true } | { loading: false; connection: GoogleConnection | null };

/** The person's Google connection (never the token), and ways to turn it off. */
export function useGoogleConnection() {
  const [state, setState] = useState<State>({ loading: true });

  const load = useCallback(async () => {
    const supabase = createClient();
    const { data: claims } = await supabase.auth.getClaims();
    const userId = claims?.claims.sub;
    if (!userId) return null;
    const { data, error } = await supabase.from("google_connections").select("google_email, scopes, status").eq("user_id", userId).maybeSingle();
    if (error) console.error("Loading the Google connection failed", error);
    if (!data) return null;
    return { email: data.google_email, scopes: data.scopes, status: data.status === "expired" ? "expired" : "connected" } satisfies GoogleConnection;
  }, []);

  const reload = useCallback(async () => setState({ loading: false, connection: await load() }), [load]);

  useEffect(() => {
    let cancelled = false;
    void load().then((connection) => {
      if (!cancelled) setState({ loading: false, connection });
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  /** Turns off one service right away; goes back if the server refuses. */
  async function turnOff(service: GoogleService) {
    setState((current) => (current.loading ? current : { loading: false, connection: withoutService(current.connection, service) }));
    const response = await fetch(`/api/google/disconnect?service=${service}`, { method: "POST" }).catch(() => null);
    if (response?.ok) toast.success(`${SERVICE_SHORT_NAMES[service]} turned off`);
    else toast.error("Couldn't turn that off. Try again.");
    await reload();
  }

  /** Revokes the whole Google account at Google and forgets it. */
  async function disconnect() {
    const response = await fetch("/api/google/disconnect", { method: "POST" }).catch(() => null);
    if (response?.ok) toast.success("Google disconnected");
    else toast.error("Couldn't disconnect Google. Try again.");
    await reload();
  }

  return { ...state, turnOff, disconnect };
}
