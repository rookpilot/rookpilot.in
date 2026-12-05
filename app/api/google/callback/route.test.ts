import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { CONNECT_COOKIE, encodeConnectState } from "@/lib/google/connect";
import { decryptToken } from "@/lib/google/crypto";
import { SERVICE_SCOPES } from "@/lib/google/scopes";
import { jsonResponse, stubGoogleEnv } from "@/lib/google/testEnv";
import { createClient } from "@/lib/supabase/server";

import { GET } from "./route";

type Upsert = { scopes: string[]; refresh_token_enc: string; google_email: string | null; status: string };

/** A signed-in person with no saved connection yet; records the upsert. */
function fakeSupabase() {
  const upserts: Upsert[] = [];
  const client = {
    auth: { getClaims: async () => ({ data: { claims: { sub: "user-1" } } }) },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
      upsert: async (row: Upsert) => {
        upserts.push(row);
        return { error: null };
      },
    }),
  };
  vi.mocked(createClient).mockResolvedValue(client as unknown as Awaited<ReturnType<typeof createClient>>);
  return upserts;
}

function callback(query: string, cookie = encodeConnectState({ state: "good-state", service: "calendar", next: "/app/settings" })) {
  return new NextRequest(`http://localhost:3000/api/google/callback?${query}`, { headers: { cookie: `${CONNECT_COOKIE}=${cookie}` } });
}

beforeEach(stubGoogleEnv);
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("GET /api/google/callback", () => {
  it("rejects a state that doesn't match the cookie, without calling Google", async () => {
    const upserts = fakeSupabase();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await GET(callback("code=c&state=other-state"));
    expect(response.headers.get("location")).toBe("http://localhost:3000/app/settings?google=error&service=calendar");
    expect(response.headers.get("set-cookie")).toContain(`${CONNECT_COOKIE}=;`);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(upserts).toEqual([]);
  });

  it("rejects a request with no cookie", async () => {
    fakeSupabase();
    const response = await GET(new NextRequest("http://localhost:3000/api/google/callback?code=c&state=good-state"));
    expect(response.headers.get("location")).toBe("http://localhost:3000/app/settings?google=error");
  });

  it("saves the encrypted refresh token, scopes and email", async () => {
    const upserts = fakeSupabase();
    const idToken = `h.${Buffer.from(JSON.stringify({ email: "pat@example.com" })).toString("base64url")}.sig`;
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ access_token: "ya29", expires_in: 3599, refresh_token: "1//new", id_token: idToken, token_type: "Bearer", scope: `openid ${SERVICE_SCOPES.calendar}` }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await GET(callback("code=c&state=good-state"));
    expect(response.headers.get("location")).toBe("http://localhost:3000/app/settings?google=connected&service=calendar");
    expect(new URLSearchParams(fetchMock.mock.calls[0][1].body).get("redirect_uri")).toBe("http://localhost:3000/api/google/callback");
    expect(upserts).toHaveLength(1);
    expect(upserts[0]).toMatchObject({ google_email: "pat@example.com", scopes: ["openid", SERVICE_SCOPES.calendar], status: "connected" });
    expect(decryptToken(upserts[0].refresh_token_enc)).toBe("1//new");
  });

  it("saves nothing if the person unticked the service", async () => {
    const upserts = fakeSupabase();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ access_token: "ya29", expires_in: 3599, refresh_token: "1//new", token_type: "Bearer", scope: "openid email" })));
    const response = await GET(callback("code=c&state=good-state"));
    expect(response.headers.get("location")).toBe("http://localhost:3000/app/settings?google=error&service=calendar");
    expect(upserts).toEqual([]);
  });
});
