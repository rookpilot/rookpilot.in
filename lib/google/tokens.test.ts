import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { encryptToken } from "./crypto";
import { SERVICE_SCOPES } from "./scopes";
import { jsonResponse, stubGoogleEnv } from "./testEnv";
import { clearGoogleTokenCache, getGoogleAccessToken } from "./tokens";

type Client = Parameters<typeof getGoogleAccessToken>[0];
type Row = { refresh_token_enc: string; scopes: string[]; status: string };

/** A Supabase client with at most one google_connections row; records updates. */
function fakeSupabase(row: Row | null) {
  const updates: Record<string, unknown>[] = [];
  const client = {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }),
      update: (values: Record<string, unknown>) => ({
        eq: async () => {
          updates.push(values);
          return { error: null };
        },
      }),
    }),
  };
  return { supabase: client as unknown as Client, updates };
}

const calendarRow = () => ({ refresh_token_enc: encryptToken("1//refresh"), scopes: ["openid", SERVICE_SCOPES.calendar], status: "connected" });

beforeEach(() => {
  stubGoogleEnv();
  clearGoogleTokenCache();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("getGoogleAccessToken", () => {
  it("refreshes with the decrypted token and caches the access token", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ access_token: "ya29.abc", expires_in: 3599, scope: `openid ${SERVICE_SCOPES.calendar}`, token_type: "Bearer" }));
    vi.stubGlobal("fetch", fetchMock);
    const { supabase } = fakeSupabase(calendarRow());

    expect(await getGoogleAccessToken(supabase, "user-1", "calendar")).toBe("ya29.abc");
    expect(new URLSearchParams(fetchMock.mock.calls[0][1].body).get("refresh_token")).toBe("1//refresh");
    expect(await getGoogleAccessToken(supabase, "user-1", "calendar")).toBe("ya29.abc");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("returns null when the service isn't granted, without calling Google", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await getGoogleAccessToken(fakeSupabase(calendarRow()).supabase, "user-1", "gmail")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("ignores a scope turned off in Settings that Google still reports", async () => {
    const both = `openid ${SERVICE_SCOPES.calendar} ${SERVICE_SCOPES.gmail}`;
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ access_token: "ya29.abc", expires_in: 3599, scope: both, token_type: "Bearer" })));
    const { supabase } = fakeSupabase(calendarRow());
    expect(await getGoogleAccessToken(supabase, "user-1", "calendar")).toBe("ya29.abc");
    // Served from the cache now, which must not include gmail.
    expect(await getGoogleAccessToken(supabase, "user-1", "gmail")).toBeNull();
  });

  it("returns null when not connected or already expired", async () => {
    vi.stubGlobal("fetch", vi.fn());
    expect(await getGoogleAccessToken(fakeSupabase(null).supabase, "user-1", "calendar")).toBeNull();
    expect(await getGoogleAccessToken(fakeSupabase({ ...calendarRow(), status: "expired" }).supabase, "user-1", "calendar")).toBeNull();
  });

  it("marks the connection expired when Google says invalid_grant", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ error: "invalid_grant" }, 400)));
    const { supabase, updates } = fakeSupabase(calendarRow());

    expect(await getGoogleAccessToken(supabase, "user-1", "calendar")).toBeNull();
    expect(updates).toEqual([expect.objectContaining({ status: "expired" })]);
  });

  it("passes other Google errors on", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ error: "server_error" }, 500)));
    const { supabase, updates } = fakeSupabase(calendarRow());
    await expect(getGoogleAccessToken(supabase, "user-1", "calendar")).rejects.toThrow(/server_error/);
    expect(updates).toEqual([]);
  });
});
