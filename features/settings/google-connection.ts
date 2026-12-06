import { hasService, isGoogleService, SERVICE_SCOPES, serviceScopes, type GoogleService } from "@/lib/google/scopes";

/** What Settings knows about the Google connection. Never includes the token. */
export interface GoogleConnection {
  email: string | null;
  scopes: string[];
  status: "connected" | "expired";
}

export type ServiceState = { kind: "not_connected" } | { kind: "connected" } | { kind: "expired" };

/** Short names for toasts: "Gmail turned off", "Calendar connected". */
export const SERVICE_SHORT_NAMES: Record<GoogleService, string> = { calendar: "Calendar", gmail: "Gmail" };

/** How one service's row should look. Expired applies to every service the grant covered. */
export function serviceState(connection: GoogleConnection | null, service: GoogleService): ServiceState {
  if (!connection || !hasService(connection.scopes, service)) return { kind: "not_connected" };
  if (connection.status === "expired") return { kind: "expired" };
  return { kind: "connected" };
}

/** The account row shows once at least one service is connected (not expired). */
export function showAccountRow(connection: GoogleConnection | null): boolean {
  return (Object.keys(SERVICE_SCOPES) as GoogleService[]).some((service) => serviceState(connection, service).kind === "connected");
}

/** The connection after turning one service off in Settings, or null if none are left. */
export function withoutService(connection: GoogleConnection | null, service: GoogleService): GoogleConnection | null {
  if (!connection) return null;
  const removed = serviceScopes(service);
  const scopes = connection.scopes.filter((scope) => !removed.includes(scope));
  return (Object.keys(SERVICE_SCOPES) as GoogleService[]).some((s) => hasService(scopes, s)) ? { ...connection, scopes } : null;
}

export function connectHref(service: GoogleService): string {
  return `/api/google/connect?service=${service}&next=${encodeURIComponent("/app/settings")}`;
}

/** The toast for ?google=…&service=… after Google sends the person back, or null. */
export function googleResultToast(result: string | null, service: string | null): { type: "success" | "error"; message: string } | null {
  if (result === "connected") return { type: "success", message: isGoogleService(service) ? `${SERVICE_SHORT_NAMES[service]} connected` : "Google connected" };
  if (result === "error") return { type: "error", message: "Couldn't connect Google. Try again." };
  return null;
}
