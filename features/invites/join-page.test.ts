import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { InviteDetails } from "./api";
import { InviteFrame } from "./components/invite-frame";
import { INVITE_EXAMPLES } from "./components/invite-panel";
import { ViewContent } from "./components/join-invite";
import { ROLE_DESCRIPTIONS_FOR_INVITEE } from "./invites";
import { invitePanelFor, type JoinView } from "./join";

/* What the join page shows in each state, rendered to HTML on the server (no browser needed). */

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useParams: () => ({ token: "tok" }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => createElement("a", { href, ...props }, children),
}));
vi.mock("next/image", () => ({ default: (props: { alt: string }) => createElement("img", { alt: props.alt }) }));

const details: InviteDetails = { buildingName: "Elm Street house", inviterName: "Test Owner", email: "ana@example.com", role: "member", expired: false, joinedAs: null };
const owner: InviteDetails = { ...details, role: "owner" };

/** The page's text, without tags, as one line. */
function render(view: JoinView): string {
  const join = { status: "idle" } as const;
  const content = createElement(ViewContent, { view, token: "tok", join, accept: async () => {}, retry: () => {}, signOut: () => {} });
  // InviteFrame has no hooks, so it can be called directly.
  return renderToStaticMarkup(InviteFrame({ panel: invitePanelFor(view), children: content }));
}
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&apos;/g, "'").replace(/\s+/g, " ");

describe("the join page", () => {
  it("shows an invited person who they're joining, as what, and the ways in", () => {
    const html = render({ kind: "signed-out", details });
    const page = text(html);
    expect(page).toContain("Test Owner invited you to Elm Street house");
    expect(page).toContain(ROLE_DESCRIPTIONS_FOR_INVITEE.member);
    expect(page).toContain("ana@example.com Joining as a member");
    expect(page).toContain("Continue with Google");
    expect(page).toContain("Create account with email");
    expect(page).toContain("Already have an account? Log in");
    // Sign-up and log-in come back to the invite, with the email filled in there.
    expect(html).toContain('href="/signup?next=%2Finvite%2Ftok"');
    expect(html).toContain('href="/login?next=%2Finvite%2Ftok"');
    // Nothing joins until they press Join.
    expect(page).not.toContain("Join Elm Street house");
  });

  it("says an owner joins as an owner, with examples for running a building", () => {
    const page = text(render({ kind: "signed-out", details: owner }));
    expect(page).toContain("ana@example.com Joining as an owner");
    expect(page).toContain(ROLE_DESCRIPTIONS_FOR_INVITEE.owner);
    expect(page).toContain(INVITE_EXAMPLES.owner.caption);
    expect(INVITE_EXAMPLES.owner.rows.map((row) => row.detail.split(" · ")[0])).toEqual(["Timer", "Repair", "Chore"]);
  });

  it("offers Join only to someone logged in with the right email", () => {
    const page = text(render({ kind: "can-join", details, signedInAs: "ana@example.com" }));
    expect(page).toContain("You're logged in as ana@example.com");
    expect(page).toContain("Join Elm Street house");
    expect(page).toContain("Set up your own building instead");
    expect(page).not.toContain("Continue with Google");
  });

  it("keeps the other states' wording and actions", () => {
    expect(text(render({ kind: "wrong-email", details, signedInAs: "partner@example.com" }))).toContain(
      "This invite is for another email It was sent to ana@example.com , but you're logged in as partner@example.com . Log out and you'll come straight back here. Log out and continue Go to my account",
    );
    expect(text(render({ kind: "expired", details }))).toContain(
      "This invite has expired Links work for 7 days. Ask Test Owner to send you a new one for Elm Street house. Go to Rookpilot",
    );
    expect(text(render({ kind: "gone" }))).toContain("This invite link doesn't work");
    expect(text(render({ kind: "already-joined", details, role: "member" }))).toContain("You're already in Elm Street house");
    expect(text(render({ kind: "already-joined", details, role: "member" }))).toContain("Go to My chores");
    const failed = render({ kind: "failed" });
    expect(failed).toContain('role="alert"');
    expect(text(failed)).toContain("Couldn't load this invite Check your connection and try again. Try again");
    const loading = render({ kind: "loading" });
    expect(loading).toContain('role="status"');
    expect(text(loading)).toContain("Loading your invite");
  });

  it("shows the example panel only while they're invited or ready to join, hidden from screen readers", () => {
    const shown: JoinView[] = [
      { kind: "signed-out", details },
      { kind: "can-join", details, signedInAs: "ana@example.com" },
    ];
    const plain: JoinView[] = [
      { kind: "loading" },
      { kind: "failed" },
      { kind: "gone" },
      { kind: "expired", details },
      { kind: "already-joined", details, role: "member" },
      { kind: "wrong-email", details, signedInAs: "partner@example.com" },
    ];
    for (const view of shown) {
      const html = render(view);
      expect(text(html)).toContain(INVITE_EXAMPLES.member.caption);
      expect(html).toMatch(/<aside[^>]*aria-hidden="true"/);
    }
    for (const view of plain) {
      const html = render(view);
      expect(html).not.toContain(INVITE_EXAMPLES.member.caption);
      // The panel is still there, empty, so the layout doesn't move.
      expect(html).toMatch(/<aside[^>]*aria-hidden="true"[^>]*><\/aside>/);
    }
  });

  it("labels the examples as examples", () => {
    for (const role of ["member", "owner"] as const) {
      expect(INVITE_EXAMPLES[role].rows).toHaveLength(3);
      expect(INVITE_EXAMPLES[role].caption).toMatch(/^Example/);
    }
  });
});
