import { randomBytes } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import { CONNECT_COOKIE, DEFAULT_NEXT, connectCookieOptions, encodeConnectState, resultUrl } from "@/lib/google/connect";
import { buildAuthUrl } from "@/lib/google/oauth";
import { isGoogleService } from "@/lib/google/scopes";
import { createClient } from "@/lib/supabase/server";
import { LOGIN_PATH, safeNextPath } from "@/lib/supabase/routes";

/** Starts connecting Google: GET /api/google/connect?service=calendar|gmail&next=/app/settings */
export async function GET(request: NextRequest) {
  const { searchParams, pathname, search, origin, protocol } = request.nextUrl;
  const next = safeNextPath(searchParams.get("next"), DEFAULT_NEXT);

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) {
    return NextResponse.redirect(new URL(`${LOGIN_PATH}?next=${encodeURIComponent(pathname + search)}`, request.url));
  }

  const service = searchParams.get("service");
  if (!isGoogleService(service)) {
    return NextResponse.redirect(resultUrl(next, "error", origin));
  }

  const state = randomBytes(32).toString("base64url");
  const response = NextResponse.redirect(buildAuthUrl({ service, state, redirectUri: `${origin}/api/google/callback` }));
  response.cookies.set(CONNECT_COOKIE, encodeConnectState({ state, service, next }), connectCookieOptions(protocol === "https:"));
  return response;
}
