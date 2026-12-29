import { describe, expect, it } from "vitest";

import { googleFailedPath, invitePath } from "@/lib/supabase/routes";

import { googleCallbackUrl } from "./google";

describe("Google sign-in from an invite", () => {
  it("comes back through /auth/callback to the invite", () => {
    const url = new URL(googleCallbackUrl("http://localhost:3000", invitePath("tok_123")));
    expect(url.origin + url.pathname).toBe("http://localhost:3000/auth/callback");
    expect(url.searchParams.get("next")).toBe("/invite/tok_123");
  });

  it("goes back to the invite when Google fails or is cancelled", () => {
    expect(googleFailedPath("/invite/tok_123")).toBe("/invite/tok_123?error=google");
  });

  it("goes to log in, as before, when it didn't come from an invite", () => {
    expect(googleFailedPath("/app")).toBe("/login?error=google");
    expect(googleFailedPath("/onboarding")).toBe("/login?error=google");
    expect(googleFailedPath("/invite/tok/extra")).toBe("/login?error=google");
  });
});
