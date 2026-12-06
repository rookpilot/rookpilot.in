import { decryptToken } from "@/lib/google/crypto";
import { revokeToken } from "@/lib/google/oauth";
import { isGoogleService, serviceScopes, servicesFor } from "@/lib/google/scopes";
import { forgetGoogleAccessToken } from "@/lib/google/tokens";
import { createClient } from "@/lib/supabase/server";

/**
 * POST /api/google/disconnect?service=calendar|gmail turns off one service: Rookpilot stops using its
 * scope (Google still holds it; turning it back on goes through Google again). Turning off the last
 * service, or POST with no service, disconnects the whole Google account: revokes the grant at Google
 * and deletes the saved token.
 */
export async function POST(request: Request) {
  const serviceParam = new URL(request.url).searchParams.get("service");
  if (serviceParam !== null && !isGoogleService(serviceParam)) return Response.json({ error: "Unknown service" }, { status: 400 });
  const service = serviceParam;

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return Response.json({ error: "Not signed in" }, { status: 401 });

  const { data: row, error } = await supabase
    .from("google_connections")
    .select("refresh_token_enc, scopes")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) return Response.json({ error: "Couldn't load the connection" }, { status: 500 });
  forgetGoogleAccessToken(userId);
  if (!row) return Response.json({ ok: true, disconnected: true });

  if (service) {
    const removed = serviceScopes(service);
    const scopes = row.scopes.filter((scope) => !removed.includes(scope));
    if (servicesFor(scopes).length > 0) {
      const { error: updateError } = await supabase
        .from("google_connections")
        .update({ scopes, updated_at: new Date().toISOString() })
        .eq("user_id", userId);
      if (updateError) return Response.json({ error: "Couldn't turn that off" }, { status: 500 });
      return Response.json({ ok: true, disconnected: false });
    }
  }

  // Delete even if Google refuses: the grant may already be revoked from the Google side.
  try {
    await revokeToken(decryptToken(row.refresh_token_enc));
  } catch (err) {
    console.error("Google revoke failed", err instanceof Error ? err.message : err);
  }
  const { error: deleteError } = await supabase.from("google_connections").delete().eq("user_id", userId);
  if (deleteError) return Response.json({ error: "Couldn't delete the connection" }, { status: 500 });
  return Response.json({ ok: true, disconnected: true });
}
