import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { createClient } from "@/lib/supabase/server";

import { GET } from "./route";

/** Supabase where the email link verifies (or not), and the person has an open invite (or not). */
function fakeSupabase({ verified = true, openInvite = null as string | null, inviteLookupFails = false } = {}) {
  const rpc = vi.fn(async () => (inviteLookupFails ? { data: null, error: { message: "down" } } : { data: openInvite, error: null }));
  const client = {
    auth: { verifyOtp: async () => ({ error: verified ? null : { message: "expired" } }) },
    rpc,
  };
  vi.mocked(createClient).mockResolvedValue(client as unknown as Awaited<ReturnType<typeof createClient>>);
  return rpc;
}

const confirm = (query: string) => GET(new NextRequest(`http://localhost:3000/auth/confirm?${query}`));
const LINK = "token_hash=h&type=email&next=/onboarding";

describe("GET /auth/confirm", () => {
  it("sends someone with no invite on as the email's link says, as before", async () => {
    fakeSupabase();
    expect((await confirm(LINK)).headers.get("location")).toBe("http://localhost:3000/onboarding");
  });

  it("sends someone with an open invite to it, whatever the email's link says", async () => {
    const rpc = fakeSupabase({ openInvite: "tok_123" });
    expect((await confirm(LINK)).headers.get("location")).toBe("http://localhost:3000/invite/tok_123");
    expect(rpc).toHaveBeenCalledWith("open_invite_for_me");
  });

  it("goes on as without an invite when looking one up fails", async () => {
    fakeSupabase({ inviteLookupFails: true });
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await confirm(LINK)).headers.get("location")).toBe("http://localhost:3000/onboarding");
  });

  it("never follows an unsafe next", async () => {
    fakeSupabase();
    expect((await confirm("token_hash=h&type=email&next=https://evil.example")).headers.get("location")).toBe("http://localhost:3000/app");
  });

  it("sends a link that doesn't verify back to log in, without looking for invites", async () => {
    const rpc = fakeSupabase({ verified: false, openInvite: "tok" });
    expect((await confirm(LINK)).headers.get("location")).toBe("http://localhost:3000/login?error=link");
    expect(rpc).not.toHaveBeenCalled();
  });
});
