import { Suspense } from "react";

import { PageLoading } from "@/components/page-loading";
import { JoinInvite } from "@/features/invites/components/join-invite";

/**
 * Where an invite link opens. It works signed out. Everything is loaded in the browser, after
 * the token is read from the URL, so the page itself is the same for every invite.
 */
export default function InvitePage() {
  return (
    <Suspense fallback={<PageLoading label="Loading your invite" />}>
      <JoinInvite />
    </Suspense>
  );
}
