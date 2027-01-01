"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useState, type ComponentType, type SVGProps } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { GmailIcon, GoogleCalendarIcon, GoogleIcon } from "@/components/icons/google";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import type { GoogleService } from "@/lib/google/scopes";

import { connectHref, googleResultToast, serviceState, showAccountRow, type ServiceState } from "../google-connection";
import { useGoogleConnection } from "../hooks/use-google-connection";

const SERVICES: readonly { service: GoogleService; name: string; description: string; Icon: ComponentType<SVGProps<SVGSVGElement>> }[] = [
  { service: "calendar", name: "Google Calendar", description: "Add, change and remove events", Icon: GoogleCalendarIcon },
  { service: "gmail", name: "Gmail", description: "Sends your invites, reminders, chore emails, and messages you approve. Can't read your email.", Icon: GmailIcon },
];

/** The Google apps Rookpilot can use: one switch each, and the Google account once at the top. */
export function Connections() {
  const google = useGoogleConnection();
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [opening, setOpening] = useState<GoogleService | null>(null);
  useGoogleResultToast();

  // Coming back from Google with the Back button can restore this page as it was: drop the spinner.
  useEffect(() => {
    const reset = (event: PageTransitionEvent) => event.persisted && setOpening(null);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  if (google.loading) return <Skeleton className="h-36 rounded-xl" />;
  const { connection } = google;

  function connect(service: GoogleService) {
    setOpening(service);
    // A full page load: the connect route redirects to Google, which client-side navigation can't follow.
    window.location.assign(connectHref(service));
  }

  return (
    <div className="flex flex-col gap-2.5">
      {showAccountRow(connection) && (
        <div className="flex items-center gap-3 rounded-[14px] bg-muted px-3 py-2.5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] border bg-card">
            <GoogleIcon className="size-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm">{connection?.email ?? "Google"}</span>
            <span className="block text-xs text-muted-foreground">Google account</span>
          </span>
          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => setConfirmDisconnect(true)}>
            Disconnect
          </Button>
        </div>
      )}

      <ul className="flex flex-col gap-1.5">
        {SERVICES.map(({ service, name, description, Icon }) => (
          <ServiceRow
            key={service}
            name={name}
            description={description}
            icon={<Icon className="size-[26px]" />}
            state={serviceState(connection, service)}
            opening={opening === service}
            onConnect={() => connect(service)}
            onTurnOff={() => void google.turnOff(service)}
          />
        ))}
      </ul>

      <ConfirmDialog
        open={confirmDisconnect}
        onOpenChange={setConfirmDisconnect}
        title="Disconnect Google?"
        description={`Rookpilot loses access to Google Calendar and Gmail${connection?.email ? ` for ${connection.email}` : ""}. You can connect again any time.`}
        confirmLabel="Disconnect"
        onConfirm={() => void google.disconnect()}
      />
    </div>
  );
}

interface ServiceRowProps {
  name: string;
  description: string;
  icon: React.ReactNode;
  state: ServiceState;
  opening: boolean;
  onConnect: () => void;
  onTurnOff: () => void;
}

function ServiceRow({ name, description, icon, state, opening, onConnect, onTurnOff }: ServiceRowProps) {
  return (
    <li className="flex items-center gap-3.5 rounded-[14px] p-3 transition-colors hover:bg-muted motion-reduce:transition-none">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl border bg-card">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{name}</span>
        <span className="block text-xs text-muted-foreground">{description}</span>
        {opening ? (
          <span className="mt-0.5 block text-xs text-muted-foreground">Opening Google…</span>
        ) : state.kind === "connected" ? (
          <Status className="text-muted-foreground">Connected</Status>
        ) : state.kind === "expired" ? (
          <Status className="text-amber-700 dark:text-amber-500">Connection expired</Status>
        ) : null}
      </span>
      {opening ? (
        <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none" aria-label="Connecting" />
      ) : state.kind === "expired" ? (
        <Button variant="outline" size="sm" className="rounded-full" onClick={onConnect}>
          Reconnect
        </Button>
      ) : (
        <Switch aria-label={name} checked={state.kind === "connected"} onCheckedChange={(on) => (on ? onConnect() : onTurnOff())} />
      )}
    </li>
  );
}

function Status({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span className={`mt-0.5 flex items-center gap-1.5 text-xs ${className}`}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
      {children}
    </span>
  );
}

/** After Google sends the person back with ?google=connected|error: shows a toast and tidies the URL. */
function useGoogleResultToast() {
  useEffect(() => {
    const url = new URL(window.location.href);
    const result = googleResultToast(url.searchParams.get("google"), url.searchParams.get("service"));
    if (!result) return;
    if (result.type === "success") toast.success(result.message);
    else toast.error(result.message);
    url.searchParams.delete("google");
    url.searchParams.delete("service");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, []);
}
