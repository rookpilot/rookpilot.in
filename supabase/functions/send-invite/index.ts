// supabase/functions/send-invite/index.ts
// Emails one invite its link. Called from the browser by a signed-in owner with
//   {"inviteId": "<uuid>"}
// and nothing else: the address, role, token and names all come from the database.
//
// 1. claim_invite_email() runs as the caller: it checks they own the building, the invite is
//    open, and they're within the limits (50 a day per sender, one a minute per address).
// 2. Send it, from the caller's own Gmail if they connected it. 3. Record it, or free the claim if sending failed so they can try again.
//    A refusal Resend explains (no verified domain yet) gets its own code; its text stays here.
// The token is never returned or logged.

// Types for the Supabase edge runtime (Deno.env, etc.) in your editor.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "npm:@supabase/server@1";
import { EmailDomainNotVerifiedError, EmailNotSetUpError, GmailError, sendEmail } from "../_shared/email/send.ts";
import { gmailSenders } from "../_shared/google/senders.ts";
import { inviteEmail, type InviteRole } from "../_shared/invites/template.ts";

const APP_URL = (Deno.env.get("APP_URL") ?? "http://localhost:3000").replace(/\/+$/, "");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The database's refusals (their `hint`), and the status each one answers with. */
const REFUSALS: Record<string, number> = {
  not_owner: 403,
  invite_not_found: 404,
  invite_expired: 410,
  email_too_soon: 429,
  email_limit_reached: 429,
};

type Claim = {
  claim_id: number;
  invite_id: string;
  email: string;
  role: InviteRole;
  token: string;
  expires_at: string;
  building_name: string;
  inviter_name: string | null;
  time_zone: string;
};

const fail = (status: number, code: string, error: string) => Response.json({ error, code }, { status });

export default {
  // auth: "user" = only a signed-in person; ctx.supabase acts as them, so the database's own
  // owner check applies. withSupabase also answers the browser's CORS preflight.
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return fail(405, "method_not_allowed", "Use POST.");
    const { inviteId } = await req.json().catch(() => ({}));
    if (typeof inviteId !== "string" || !UUID.test(inviteId)) return fail(400, "bad_request", 'Send {"inviteId": "<invite id>"}.');

    // 1. Claim it.
    const { data, error } = await ctx.supabase.rpc("claim_invite_email", { p_invite_id: inviteId });
    if (error) {
      const status = REFUSALS[error.hint ?? ""];
      if (status) return fail(status, error.hint!, error.message);
      console.error("Claiming an invite email failed", { inviteId, error: error.message });
      return fail(500, "claim_failed", "Couldn't send the email. Try again.");
    }
    const claim = (data as Claim[] | null)?.[0];
    if (!claim) return fail(500, "claim_failed", "Couldn't send the email. Try again.");

    // 2. Send it. The key is per claim: a retry of this send can't email twice, a later resend can.
    let providerId: string;
    try {
      const link = `${APP_URL}/invite/${encodeURIComponent(claim.token)}`;
      const message = inviteEmail({
        inviterName: claim.inviter_name,
        buildingName: claim.building_name,
        email: claim.email,
        role: claim.role,
        link,
        expiresAt: claim.expires_at,
        timeZone: claim.time_zone,
      });
      const senderId = ctx.userClaims?.id;
      const senders = gmailSenders(ctx.supabaseAdmin);
      providerId = await sendEmail(claim.email, message, `invite-email/${claim.claim_id}`, async () => (senderId ? await senders(senderId) : null));
    } catch (sendError) {
      // 3a. Free the claim, so it doesn't count and they can try again. Not when Gmail gave no clear
      //     answer: it may have gone out.
      const gmail = sendError instanceof GmailError ? sendError.reason : null;
      if (gmail !== "unknown") await ctx.supabaseAdmin.rpc("release_invite_email", { p_claim_id: claim.claim_id });
      // Logged only: Resend's own words can hold the account owner's address.
      const message = sendError instanceof Error ? sendError.message : String(sendError);
      console.error("Invite email failed", { inviteId, claimId: claim.claim_id, error: message });
      if (sendError instanceof EmailNotSetUpError) return fail(503, "email_not_set_up", "Connect Gmail in Settings to email invites from your address, or copy the link and send it yourself.");
      if (sendError instanceof EmailDomainNotVerifiedError) {
        return fail(503, "email_domain_not_verified", "Connect Gmail in Settings to email invites from your address, or copy the link and send it yourself.");
      }
      if (gmail === "unknown") return fail(502, "email_unclear", "Gmail didn't say whether the email went out. Check your Sent folder first.");
      if (gmail === "reconnect") return fail(503, "gmail_reconnect", "Gmail needs connecting again in Settings.");
      if (gmail === "limit") return fail(429, "gmail_limit", "Gmail won't send more emails from your address for now.");
      return fail(502, "send_failed", "The email didn't go out. Try again, or copy the link and send it yourself.");
    }

    // 3b. Record it. The email went out either way, so a failure here is only logged.
    const { data: emailedAt, error: finishError } = await ctx.supabaseAdmin.rpc("finish_invite_email", {
      p_claim_id: claim.claim_id,
      p_provider_id: providerId,
    });
    if (finishError) console.error("Recording an invite email failed", { inviteId, claimId: claim.claim_id, error: finishError.message });
    return Response.json({ sent: true, emailedAt: emailedAt ?? null });
  }),
};
