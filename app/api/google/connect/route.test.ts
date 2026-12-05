import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { CONNECT_COOKIE, decodeConnectState } from "@/lib/google/connect";
import { stubGoogleEnv } from "@/lib/google/testEnv";
import { createClient } from "@/lib/supabase/server";

import { GET } from "./route";

function signedIn(userId: string | null) {
  const client = { auth: { getClaims: async () => ({ data: userId ? { claims: { sub: userId } } : null }) } };
  vi.mocked(createClient).mockResolvedValue(client as unknown as Awaited<ReturnType<typeof createClient>>);
}

beforeEach(stubGoogleEnv);
afterEach(() => vi.unstubAllEnvs());

describe("GET /api/google/connect", () => {
  it("sends signed-out people to log in, then back here", async () => {
    signedIn(null);
    const response = await GET(new NextRequest("http://localhost:3000/api/google/connect?service=gmail"));
    expect(response.headers.get("location")).toBe("http://localhost:3000/login?next=%2Fapi%2Fgoogle%2Fconnect%3Fservice%3Dgmail");
  });

  it("sends people to Google with a state that matches the cookie", async () => {
    signedIn("user-1");
    const response = await GET(new NextRequest("http://localhost:3000/api/google/connect?service=calendar&next=/app/schedule"));
    const google = new URL(response.headers.get("location")!);
    expect(google.host).toBe("accounts.google.com");
    expect(google.searchParams.get("redirect_uri")).toBe("http://localhost:3000/api/google/callback");

    const cookie = response.cookies.get(CONNECT_COOKIE)!;
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/api/google" });
    expect(decodeConnectState(cookie.value)).toEqual({ state: google.searchParams.get("state"), service: "calendar", next: "/app/schedule" });
  });

  it("ignores an absolute next", async () => {
    signedIn("user-1");
    const response = await GET(new NextRequest("http://localhost:3000/api/google/connect?service=calendar&next=https://evil.example"));
    expect(decodeConnectState(response.cookies.get(CONNECT_COOKIE)!.value)?.next).toBe("/app/settings");
  });

  it("refuses an unknown service", async () => {
    signedIn("user-1");
    const response = await GET(new NextRequest("http://localhost:3000/api/google/connect?service=drive"));
    expect(response.headers.get("location")).toBe("http://localhost:3000/app/settings?google=error");
  });
});
