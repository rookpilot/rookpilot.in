import { Suspense } from "react";

import { InviteLoading } from "@/features/invites/components/invite-frame";
import { JoinInvite } from "@/features/invites/components/join-invite";

/**
 * Where an invite link opens. It works signed out. Everything is loaded in the browser, after
 * the token is read from the URL, so the page itself is the same for every invite.
 */
export default function InvitePage() {
  return (
    <Suspense fallback={<InviteLoading />}>
      <JoinInvite />
    </Suspense>
  );
}
