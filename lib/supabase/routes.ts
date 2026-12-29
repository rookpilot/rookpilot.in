/** Pages that need a signed-in account. */
const PRIVATE_PREFIXES = ["/app", "/onboarding", "/my-chores"];
/** Pages only for signed-out people. */
const AUTH_PAGES = ["/login", "/signup"];

export const HOME_PATH = "/app";
export const LOGIN_PATH = "/login";
export const MY_CHORES_PATH = "/my-chores";
export const ONBOARDING_PATH = "/onboarding";
export const SIGNUP_PATH = "/signup";

const matches = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);

/** Where proxy.ts should send this request instead, or null to let it through. */
export function authRedirect(pathname: string, search: string, signedIn: boolean): string | null {
  // There's no landing page yet: the site starts at the app or at sign-up.
  if (pathname === "/") return signedIn ? HOME_PATH : SIGNUP_PATH;
  if (!signedIn && PRIVATE_PREFIXES.some((p) => matches(pathname, p))) {
    return `${LOGIN_PATH}?next=${encodeURIComponent(pathname + search)}`;
  }
  if (signedIn && AUTH_PAGES.some((p) => matches(pathname, p))) {
    // Someone already signed in who follows a log-in link from an invite goes back to it.
    const next = safeNextPath(new URLSearchParams(search).get("next"), HOME_PATH);
    return isInvitePath(next) ? next : HOME_PATH;
  }
  return null;
}

/** A ?next= value that's safe to redirect to: a path on this site, never another site. */
export function safeNextPath(next: string | null | undefined, fallback: string): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}

/** The path of the join page for a token. */
export function invitePath(token: string): string {
  return `/invite/${encodeURIComponent(token)}`;
}

/**
 * After the confirmation email's link: to their open invite if they have one, or where the link
 * says (setting up a building). The email's link is the same for everyone, so the invite is
 * looked up in the database, which also works when the email is opened on another device.
 */
export function afterConfirmPath(next: string, openInviteToken: string | null): string {
  return openInviteToken ? invitePath(openInviteToken) : next;
}

/** Whether a path is a join page, /invite/<token>, and nothing more. */
export function isInvitePath(path: string): boolean {
  return /^\/invite\/[A-Za-z0-9_%-]+$/.test(path);
}

/** After logging in: back where they were headed, like their invite, or home. */
export function afterLoginPath(next: string | null | undefined): string {
  return safeNextPath(next, HOME_PATH);
}

/**
 * After creating an account: back to their invite, or setting up a building. Any other ?next=
 * is ignored, so sign-up without an invite works exactly as before.
 */
export function afterSignupPath(next: string | null | undefined): string {
  const path = safeNextPath(next, ONBOARDING_PATH);
  return isInvitePath(path) ? path : ONBOARDING_PATH;
}

/** A link to log in or sign up that keeps ?next=, so switching between them doesn't lose an invite. */
export function withNext(path: string, next: string | null | undefined): string {
  const safe = safeNextPath(next, "");
  return safe ? `${path}?next=${encodeURIComponent(safe)}` : path;
}

/**
 * Where Google sign-in goes when it fails or is cancelled. From an invite, back to that invite,
 * which shows the message; otherwise to log in, as before.
 */
export function googleFailedPath(next: string): string {
  return isInvitePath(next) ? `${next}?error=google` : `${LOGIN_PATH}?error=google`;
}
