import { decryptToken } from "@/lib/google/crypto";
import { revokeToken } from "@/lib/google/oauth";
import { forgetGoogleAccessToken } from "@/lib/google/tokens";
import { createClient } from "@/lib/supabase/server";

/** Disconnects the whole Google account: revokes the grant at Google and deletes the saved token. */
export async function POST() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return Response.json({ error: "Not signed in" }, { status: 401 });

  const { data: row, error } = await supabase
    .from("google_connections")
    .select("refresh_token_enc")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) return Response.json({ error: "Couldn't load the connection" }, { status: 500 });

  if (row) {
    // Delete even if Google refuses: the grant may already be revoked from the Google side.
    try {
      await revokeToken(decryptToken(row.refresh_token_enc));
    } catch (err) {
      console.error("Google revoke failed", err instanceof Error ? err.message : err);
    }
    const { error: deleteError } = await supabase.from("google_connections").delete().eq("user_id", userId);
    if (deleteError) return Response.json({ error: "Couldn't delete the connection" }, { status: 500 });
  }
  forgetGoogleAccessToken(userId);
  return Response.json({ ok: true });
}
