import { timingSafeEqual } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import { CONNECT_COOKIE, DEFAULT_NEXT, decodeConnectState, resultUrl, saveConnection } from "@/lib/google/connect";
import { exchangeCode } from "@/lib/google/oauth";
import { hasService, parseScopes } from "@/lib/google/scopes";
import { createClient } from "@/lib/supabase/server";

/** Google sends people back here after they grant (or refuse) access. Saves the connection. */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const saved = decodeConnectState(request.cookies.get(CONNECT_COOKIE)?.value);

  const finish = (result: "connected" | "error") => {
    const response = NextResponse.redirect(resultUrl(saved?.next ?? DEFAULT_NEXT, result, origin, saved?.service));
    response.cookies.set(CONNECT_COOKIE, "", { path: "/api/google", maxAge: 0 });
    return response;
  };

  const code = searchParams.get("code");
  if (!saved || !code || !sameState(saved.state, searchParams.get("state"))) return finish("error");

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return finish("error");

  try {
    const tokens = await exchangeCode(code, `${origin}/api/google/callback`);
    // With granular consent the person can untick the service; then there's nothing to save.
    if (!hasService(parseScopes(tokens.scope), saved.service)) return finish("error");
    await saveConnection(supabase, userId, tokens);
    return finish("connected");
  } catch (err) {
    console.error("Google connect failed", err instanceof Error ? err.message : err);
    return finish("error");
  }
}

function sameState(expected: string, actual: string | null): boolean {
  if (!actual) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(actual);
  return a.length === b.length && timingSafeEqual(a, b);
}
