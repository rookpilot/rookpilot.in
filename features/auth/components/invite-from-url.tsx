"use client";

import { useSearchParams } from "next/navigation";
import { useEffect } from "react";

import { loadInviteDetails, type InviteDetails } from "@/features/invites/api";
import { tokenFromInvitePath } from "@/features/invites/invites";
import { createClient } from "@/lib/supabase/client";
import { safeNextPath } from "@/lib/supabase/routes";

/**
 * Looks up the invite in ?next=, when log-in or sign-up was opened from one, and reports it so
 * the card can fill in the email and say which building they're joining. Renders nothing.
 * Reads the URL, so it renders in Suspense. Reports null when there's no usable invite.
 */
export function InviteFromUrl({ onInvite }: { onInvite: (invite: InviteDetails | null) => void }) {
  const next = safeNextPath(useSearchParams().get("next"), "");
  const token = tokenFromInvitePath(next);

  useEffect(() => {
    if (!token) {
      onInvite(null);
      return;
    }
    let current = true;
    loadInviteDetails(createClient(), token)
      .then((invite) => current && onInvite(invite && !invite.expired ? invite : null))
      // Only a nicety: the form works the same without it.
      .catch(() => current && onInvite(null));
    return () => {
      current = false;
    };
  }, [token, onInvite]);

  return null;
}
