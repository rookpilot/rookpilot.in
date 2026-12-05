"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { GoogleService } from "@/lib/google/scopes";

import { connectHref, googleResultToast, serviceState, type ServiceState } from "../google-connection";
import { useGoogleConnection } from "../hooks/use-google-connection";

const SERVICES: readonly { service: GoogleService; name: string; description: string }[] = [
  { service: "calendar", name: "Google Calendar", description: "Add, change and remove events" },
  { service: "gmail", name: "Gmail", description: "Save email drafts. Rookpilot never sends email." },
];

/** Connect or disconnect the Google apps Rookpilot can use. */
export function Connections() {
  const google = useGoogleConnection();
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  useGoogleResultToast();

  if (google.loading) return <Skeleton className="h-32 rounded-lg" />;

  return (
    <>
      <ul className="flex flex-col divide-y rounded-lg border">
        {SERVICES.map(({ service, name, description }) => (
          <li key={service} className="flex items-center gap-3 px-3 py-2.5">
            <ServiceRow name={name} description={description} state={serviceState(google.connection, service)} service={service} onDisconnect={() => setConfirmDisconnect(true)} />
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={confirmDisconnect}
        onOpenChange={setConfirmDisconnect}
        title="Disconnect Google?"
        description={`Rookpilot loses access to both Google Calendar and Gmail${google.connection?.email ? ` for ${google.connection.email}` : ""}. You can connect again any time.`}
        confirmLabel="Disconnect"
        onConfirm={() => void google.disconnect()}
      />
    </>
  );
}

interface ServiceRowProps {
  service: GoogleService;
  name: string;
  description: string;
  state: ServiceState;
  onDisconnect: () => void;
}

function ServiceRow({ service, name, description, state, onDisconnect }: ServiceRowProps) {
  const status = state.kind === "connected" ? (state.email ? `Connected as ${state.email}` : "Connected") : state.kind === "expired" ? "Connection expired" : null;
  return (
    <>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{name}</span>
        <span className="block truncate text-xs text-muted-foreground">{description}</span>
        {status && <span className="mt-0.5 block truncate text-xs text-muted-foreground">{status}</span>}
      </span>
      {state.kind === "connected" ? (
        <Button variant="outline" size="sm" onClick={onDisconnect}>
          Disconnect
        </Button>
      ) : (
        <Button asChild variant="outline" size="sm">
          {/* A plain link: the connect route redirects to Google, which client-side navigation can't follow. */}
          <a href={connectHref(service)}>{state.kind === "expired" ? "Reconnect" : "Connect"}</a>
        </Button>
      )}
    </>
  );
}

/** After Google sends the person back with ?google=connected|error: shows a toast and tidies the URL. */
function useGoogleResultToast() {
  useEffect(() => {
    const url = new URL(window.location.href);
    const result = googleResultToast(url.searchParams.get("google"));
    if (!result) return;
    if (result.type === "success") toast.success(result.message);
    else toast.error(result.message);
    url.searchParams.delete("google");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, []);
}
