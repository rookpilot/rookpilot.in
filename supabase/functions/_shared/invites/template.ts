// supabase/functions/_shared/invites/template.ts
// The invite email: who invited them and where, what their role can do, and the link.
// No imports and no Deno, so the app's tests can check it too (features/invites/invite-email.test.ts).

export type InviteRole = "member" | "owner";

export type InviteEmailInput = {
  /** The name of whoever made the invite. Null or blank when they haven't set one. */
  inviterName: string | null;
  buildingName: string;
  /** Who the invite is for. Only this address can use it. */
  email: string;
  role: InviteRole;
  /** The join page, /invite/<token>. */
  link: string;
  expiresAt: string;
  /** For the end date, like "America/Chicago". Falls back to UTC. */
  timeZone: string;
};

/** The same wording as the join page (ROLE_DESCRIPTIONS_FOR_INVITEE in features/invites/invites.ts). */
const ROLE_LINES: Record<InviteRole, string> = {
  member: "As a member, you'll see the chores assigned to you, mark them done and hand them to someone else.",
  owner: "As an owner, you'll see and change everything: repairs, projects, costs, chores and who's in the building.",
};

const MAX_NAME_LENGTH = 60;

/** A name someone typed, made safe for a subject line: one line, no extra spaces, not too long. */
export function cleanName(name: string | null | undefined): string {
  // Line breaks, tabs and other control characters become spaces, so a name can't add headers.
  // deno-lint-ignore no-control-regex
  const oneLine = (name ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();
  const chars = [...oneLine]; // by character, so an emoji isn't cut in half
  return chars.length > MAX_NAME_LENGTH ? `${chars.slice(0, MAX_NAME_LENGTH - 1).join("").trimEnd()}…` : oneLine;
}

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** "January 5", in the given time zone. */
function endDate(expiresAt: string, timeZone: string): string {
  const date = new Date(expiresAt);
  try {
    return date.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone });
  } catch {
    return date.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
  }
}

export function inviteEmail(input: InviteEmailInput): { subject: string; html: string; text: string } {
  const inviter = cleanName(input.inviterName);
  const building = cleanName(input.buildingName) || "a building";
  const subject = inviter ? `${inviter} invited you to ${building} on Rookpilot` : `You're invited to ${building} on Rookpilot`;
  const intro = inviter
    ? `${inviter} invited you to join ${building} on Rookpilot.`
    : `You're invited to join ${building} on Rookpilot.`;
  const roleLine = ROLE_LINES[input.role];
  const until = `This link works until ${endDate(input.expiresAt, input.timeZone)}, and only for ${input.email}.`;
  const ignore = "If you weren't expecting this, you can ignore it.";
  const link = escape(input.link);

  return {
    subject,
    text: `${intro}\n\n${roleLine}\n\nView invite: ${input.link}\n\n${until}\n${ignore}`,
    // The same simple look as the reminder emails. Light by default; email apps in dark mode
    // that read the media query get light text on dark instead.
    html: `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light dark">
    <meta name="supported-color-schemes" content="light dark">
    <style>
      @media (prefers-color-scheme: dark) {
        .page { background: #171717 !important; color: #f5f5f5 !important; }
        .muted { color: #a3a3a3 !important; }
        .button { background: #f5f5f5 !important; color: #171717 !important; }
        .plain-link { color: #f5f5f5 !important; }
      }
    </style>
  </head>
  <body style="margin:0;padding:0">
    <div class="page" style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;padding:24px;background:#ffffff;color:#171717">
      <p style="font-size:18px;font-weight:600;margin:0 0 8px">${escape(intro)}</p>
      <p style="margin:0">${escape(roleLine)}</p>
      <p style="margin:24px 0 12px">
        <a class="button" href="${link}" style="display:inline-block;background:#171717;color:#ffffff;padding:10px 16px;border-radius:8px;text-decoration:none">View invite</a>
      </p>
      <p class="muted" style="margin:0 0 24px;font-size:13px;color:#6b6b6b;word-break:break-all">
        Or open this link: <a class="plain-link" href="${link}" style="color:#171717">${link}</a>
      </p>
      <p class="muted" style="margin:0 0 4px;font-size:13px;color:#6b6b6b">${escape(until)}</p>
      <p class="muted" style="margin:0;font-size:13px;color:#6b6b6b">${escape(ignore)}</p>
    </div>
  </body>
</html>`,
  };
}
