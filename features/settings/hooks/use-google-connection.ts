"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { createClient } from "@/lib/supabase/client";

import type { GoogleConnection } from "../google-connection";

type State = { loading: true } | { loading: false; connection: GoogleConnection | null };

/** The person's Google connection (never the token), and a way to disconnect it. */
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

  useEffect(() => {
    let cancelled = false;
    void load().then((connection) => {
      if (!cancelled) setState({ loading: false, connection });
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  /** Revokes the whole Google account at Google and forgets it. */
  async function disconnect() {
    const response = await fetch("/api/google/disconnect", { method: "POST" }).catch(() => null);
    if (!response?.ok) {
      toast.error("Couldn't disconnect Google. Try again.");
      return;
    }
    toast.success("Google disconnected.");
    setState({ loading: false, connection: await load() });
  }

  return { ...state, disconnect };
}
