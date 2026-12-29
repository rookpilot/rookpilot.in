import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";

import { openInviteForMe } from "@/features/invites/api";
import { createClient } from "@/lib/supabase/server";
import { afterConfirmPath, HOME_PATH, LOGIN_PATH, safeNextPath } from "@/lib/supabase/routes";

/**
 * The link in the confirmation email lands here. It confirms the email and signs the person in,
 * then sends them to their invite if one is waiting for this email, or on as the link says.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const next = safeNextPath(searchParams.get("next"), HOME_PATH);

  if (tokenHash && type) {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    if (!error) return NextResponse.redirect(new URL(afterConfirmPath(next, await findOpenInvite(supabase)), request.url));
  }

  return NextResponse.redirect(new URL(`${LOGIN_PATH}?error=link`, request.url));
}

/** Their open invite's token, or null. A failure only means they go on as they would without one. */
async function findOpenInvite(supabase: Awaited<ReturnType<typeof createClient>>): Promise<string | null> {
  try {
    return await openInviteForMe(supabase);
  } catch {
    // Not logged: the error could include the token.
    console.error("Looking up an open invite after confirming an email failed");
    return null;
  }
}
