import type { BuildingRole } from "@/lib/domain/chore";
import { HOME_PATH, MY_CHORES_PATH } from "@/lib/supabase/routes";

import type { InviteDetails } from "./api";
import { sameEmail } from "./invites";

/** Who's looking at the join page. */
export type Viewer = { status: "loading" } | { status: "signed-out" } | { status: "signed-in"; email: string };

/** The invite's details: still loading, failed to load, or loaded (null when there's no such invite). */
export type DetailsLoad = { status: "loading" } | { status: "failed" } | { status: "ready"; details: InviteDetails | null };

/** What the join page shows. */
export type JoinView =
  | { kind: "loading" }
  /** Couldn't load: offer a retry, not "invalid invite". */
  | { kind: "failed" }
  /** Unknown, cancelled, replaced by a newer link, or already used. */
  | { kind: "gone" }
  | { kind: "expired"; details: InviteDetails }
  | { kind: "already-joined"; details: InviteDetails; role: BuildingRole }
  | { kind: "signed-out"; details: InviteDetails }
  | { kind: "wrong-email"; details: InviteDetails; signedInAs: string }
  | { kind: "can-join"; details: InviteDetails; signedInAs: string };

export function joinView(load: DetailsLoad, viewer: Viewer): JoinView {
  if (load.status === "loading" || viewer.status === "loading") return { kind: "loading" };
  if (load.status === "failed") return { kind: "failed" };
  const { details } = load;
  if (!details) return { kind: "gone" };
  // Only known for someone signed in, and true whatever state the invite is in.
  if (details.joinedAs) return { kind: "already-joined", details, role: details.joinedAs };
  if (details.expired) return { kind: "expired", details };
  if (viewer.status === "signed-out") return { kind: "signed-out", details };
  if (!sameEmail(viewer.email, details.email)) return { kind: "wrong-email", details, signedInAs: viewer.email };
  return { kind: "can-join", details, signedInAs: viewer.email };
}

/** Where someone goes once they're in: members to their chores, owners to the full app. */
export function afterJoinPath(role: BuildingRole): string {
  return role === "owner" ? HOME_PATH : MY_CHORES_PATH;
}

/** "Alex invited you to Maple House", or without a name, "You're invited to Maple House". */
export function inviteHeadline(details: Pick<InviteDetails, "inviterName" | "buildingName">): string {
  return details.inviterName ? `${details.inviterName} invited you to ${details.buildingName}` : `You're invited to ${details.buildingName}`;
}

/**
 * Which examples the panel beside the page shows: chores for a member, the building for an owner.
 * Only while they're invited or ready to join; every other state leaves the panel plain, so
 * nothing appears and disappears as the page loads.
 */
export function invitePanelFor(view: JoinView): BuildingRole | null {
  return view.kind === "signed-out" || view.kind === "can-join" ? view.details.role : null;
}
