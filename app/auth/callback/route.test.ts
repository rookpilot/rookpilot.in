import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { createClient } from "@/lib/supabase/server";

import { GET } from "./route";

/** Supabase where exchanging Google's code works, or not. */
function fakeSupabase(exchanges = true) {
  const exchangeCodeForSession = vi.fn(async () => ({ error: exchanges ? null : { message: "bad code" } }));
  vi.mocked(createClient).mockResolvedValue({ auth: { exchangeCodeForSession } } as unknown as Awaited<ReturnType<typeof createClient>>);
  return exchangeCodeForSession;
}

const callback = (query: string) => GET(new NextRequest(`http://localhost:3000/auth/callback?${query}`));
const NEXT = `next=${encodeURIComponent("/invite/tok_123")}`;

describe("GET /auth/callback", () => {
  it("finishes the sign-in and goes on to the invite", async () => {
    fakeSupabase();
    expect((await callback(`code=abc&${NEXT}`)).headers.get("location")).toBe("http://localhost:3000/invite/tok_123");
  });

  it("takes someone who cancelled at Google back to their invite, with the message", async () => {
    const exchange = fakeSupabase();
    const response = await callback(`error=access_denied&error_description=cancelled&${NEXT}`);
    expect(response.headers.get("location")).toBe("http://localhost:3000/invite/tok_123?error=google");
    expect(exchange).not.toHaveBeenCalled();
  });

  it("takes them back to their invite when the sign-in fails", async () => {
    fakeSupabase(false);
    expect((await callback(`code=abc&${NEXT}`)).headers.get("location")).toBe("http://localhost:3000/invite/tok_123?error=google");
  });

  it("sends a failure without an invite to log in, as before", async () => {
    fakeSupabase(false);
    expect((await callback("code=abc&next=/app")).headers.get("location")).toBe("http://localhost:3000/login?error=google");
    expect((await callback("error=access_denied")).headers.get("location")).toBe("http://localhost:3000/login?error=google");
  });

  it("never follows an unsafe next", async () => {
    fakeSupabase();
    expect((await callback("code=abc&next=https://evil.example")).headers.get("location")).toBe("http://localhost:3000/app");
  });
});
