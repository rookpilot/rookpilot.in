import { hasService, type GoogleService } from "@/lib/google/scopes";

/** What Settings knows about the Google connection. Never includes the token. */
export interface GoogleConnection {
  email: string | null;
  scopes: string[];
  status: "connected" | "expired";
}

export type ServiceState = { kind: "not_connected" } | { kind: "connected"; email: string | null } | { kind: "expired" };

/** How one service's row should look. Expired applies to every service the grant covered. */
export function serviceState(connection: GoogleConnection | null, service: GoogleService): ServiceState {
  if (!connection || !hasService(connection.scopes, service)) return { kind: "not_connected" };
  if (connection.status === "expired") return { kind: "expired" };
  return { kind: "connected", email: connection.email };
}

export function connectHref(service: GoogleService): string {
  return `/api/google/connect?service=${service}&next=${encodeURIComponent("/app/settings")}`;
}

/** The toast for ?google= after Google sends the person back, or null. */
export function googleResultToast(value: string | null): { type: "success" | "error"; message: string } | null {
  if (value === "connected") return { type: "success", message: "Google connected." };
  if (value === "error") return { type: "error", message: "Couldn't connect Google. Try again." };
  return null;
}
