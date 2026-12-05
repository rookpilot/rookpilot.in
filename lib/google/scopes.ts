/** The Google services Rookpilot can connect, and the one scope each needs. */
export const SERVICE_SCOPES = {
  calendar: "https://www.googleapis.com/auth/calendar.events",
  gmail: "https://www.googleapis.com/auth/gmail.compose",
} as const;

export type GoogleService = keyof typeof SERVICE_SCOPES;

/** Asked for with every service, so we learn which Google account was connected. */
export const IDENTITY_SCOPES = ["openid", "email"];

export function isGoogleService(value: unknown): value is GoogleService {
  return typeof value === "string" && Object.hasOwn(SERVICE_SCOPES, value);
}

export function hasService(scopes: readonly string[], service: GoogleService): boolean {
  return scopes.includes(SERVICE_SCOPES[service]);
}

/** Which services a list of granted scopes covers. */
export function servicesFor(scopes: readonly string[]): GoogleService[] {
  return (Object.keys(SERVICE_SCOPES) as GoogleService[]).filter((service) => hasService(scopes, service));
}

/** Google's space-separated scope string as a list. */
export function parseScopes(scope: string | null | undefined): string[] {
  return (scope ?? "").split(" ").filter(Boolean);
}

export function mergeScopes(a: readonly string[], b: readonly string[]): string[] {
  return [...new Set([...a, ...b])];
}
