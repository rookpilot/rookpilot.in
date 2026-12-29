import { describe, expect, it } from "vitest";

import { cleanName, inviteEmail, type InviteEmailInput } from "@/supabase/functions/_shared/invites/template";

import { ROLE_DESCRIPTIONS_FOR_INVITEE } from "./invites";

/* The email the send-invite edge function sends. The template has no Deno in it, so it's tested here. */

const base: InviteEmailInput = {
  inviterName: "Alex",
  buildingName: "Elm Street house",
  email: "nia@example.com",
  role: "member",
  link: "https://rookpilot.in/invite/abc_123-XYZ",
  expiresAt: "2027-01-05T18:00:00Z",
  timeZone: "UTC",
};

describe("the invite email", () => {
  it("says who invited them, where, and until when", () => {
    const email = inviteEmail(base);
    expect(email.subject).toBe("Alex invited you to Elm Street house on Rookpilot");
    expect(email.text).toBe(
      [
        "Alex invited you to join Elm Street house on Rookpilot.",
        "",
        ROLE_DESCRIPTIONS_FOR_INVITEE.member,
        "",
        "View invite: https://rookpilot.in/invite/abc_123-XYZ",
        "",
        "This link works until January 5, and only for nia@example.com.",
        "If you weren't expecting this, you can ignore it.",
      ].join("\n"),
    );
    expect(email.html).toContain('href="https://rookpilot.in/invite/abc_123-XYZ"');
    expect(email.html).toContain(">View invite</a>");
    // The plain link sits under the button, for email apps that hide buttons.
    expect(email.html).toContain(">https://rookpilot.in/invite/abc_123-XYZ</a>");
    expect(email.html).toContain("If you weren&#39;t expecting this, you can ignore it.");
  });

  it("has its own version without an inviter name", () => {
    for (const inviterName of [null, "", "   ", "\n"]) {
      const email = inviteEmail({ ...base, inviterName });
      expect(email.subject).toBe("You're invited to Elm Street house on Rookpilot");
      expect(email.text.startsWith("You're invited to join Elm Street house on Rookpilot.")).toBe(true);
    }
  });

  it("says what each role can do, as the join page does", () => {
    expect(inviteEmail({ ...base, role: "member" }).text).toContain(ROLE_DESCRIPTIONS_FOR_INVITEE.member);
    const owner = inviteEmail({ ...base, role: "owner" });
    expect(owner.text).toContain(ROLE_DESCRIPTIONS_FOR_INVITEE.owner);
    expect(owner.html).toContain("As an owner, you&#39;ll see and change everything");
  });

  it("escapes names in the HTML", () => {
    const email = inviteEmail({ ...base, inviterName: '<img src=x onerror="alert(1)">', buildingName: "Tom & Jerry's <b>place</b>" });
    expect(email.html).not.toContain("<img");
    expect(email.html).not.toContain("<b>");
    expect(email.html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(email.html).toContain("Tom &amp; Jerry&#39;s &lt;b&gt;place&lt;/b&gt;");
    // The subject is plain text, not HTML.
    expect(email.subject).toBe(`<img src=x onerror="alert(1)"> invited you to Tom & Jerry's <b>place</b> on Rookpilot`);
  });

  it("keeps names on one line, so they can't add lines to the subject", () => {
    const email = inviteEmail({ ...base, inviterName: "Alex\r\nBcc: someone@example.com", buildingName: "Elm\u2028house\t2" });
    expect(email.subject).toBe("Alex Bcc: someone@example.com invited you to Elm house 2 on Rookpilot");
    expect(email.subject).not.toMatch(/[\r\n\t\u2028]/);
  });

  it("shortens very long names", () => {
    const email = inviteEmail({ ...base, inviterName: "A".repeat(500), buildingName: "B".repeat(500) });
    expect(email.subject).toBe(`${"A".repeat(59)}… invited you to ${"B".repeat(59)}… on Rookpilot`);
    expect(email.subject.length).toBeLessThan(160);
  });

  it("gives the end date in the sender's time zone, or UTC if it's unknown", () => {
    // 03:00 UTC on Jan 6 is still Jan 5 in Chicago.
    const late = { ...base, expiresAt: "2027-01-06T03:00:00Z" };
    expect(inviteEmail({ ...late, timeZone: "America/Chicago" }).text).toContain("works until January 5,");
    expect(inviteEmail({ ...late, timeZone: "UTC" }).text).toContain("works until January 6,");
    expect(inviteEmail({ ...late, timeZone: "Not/AZone" }).text).toContain("works until January 6,");
  });

  it("escapes the address and the link too", () => {
    const email = inviteEmail({ ...base, email: 'o"neil@example.com', link: 'https://x.test/invite/a"b' });
    expect(email.html).toContain("o&quot;neil@example.com");
    expect(email.html).toContain('href="https://x.test/invite/a&quot;b"');
  });

  it("reads in dark mode", () => {
    const { html } = inviteEmail(base);
    expect(html).toContain('<meta name="color-scheme" content="light dark">');
    expect(html).toContain("@media (prefers-color-scheme: dark)");
  });
});

describe("cleanName", () => {
  it("trims and squeezes spaces, and keeps emoji whole when shortening", () => {
    expect(cleanName("  Ana   Lopez ")).toBe("Ana Lopez");
    expect(cleanName(null)).toBe("");
    const cut = cleanName("🏠".repeat(100));
    expect([...cut]).toHaveLength(60);
    expect(cut.endsWith("🏠…")).toBe(true);
  });
});
