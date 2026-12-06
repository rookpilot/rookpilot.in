import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { encryptToken } from "@/lib/google/crypto";
import { CALENDAR_LIST_SCOPE, SERVICE_SCOPES } from "@/lib/google/scopes";
import { jsonResponse, stubGoogleEnv } from "@/lib/google/testEnv";
import { createClient } from "@/lib/supabase/server";

import { POST } from "./route";

/** A signed-in person with this saved connection; records updates and deletes. */
function fakeSupabase(scopes: string[] | null) {
  const updates: Record<string, unknown>[] = [];
  let deleted = false;
  const row = scopes && { refresh_token_enc: encryptToken("1//refresh"), scopes };
  const client = {
    auth: { getClaims: async () => ({ data: { claims: { sub: "user-1" } } }) },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }),
      update: (values: Record<string, unknown>) => ({
        eq: async () => {
          updates.push(values);
          return { error: null };
        },
      }),
      delete: () => ({
        eq: async () => {
          deleted = true;
          return { error: null };
        },
      }),
    }),
  };
  vi.mocked(createClient).mockResolvedValue(client as unknown as Awaited<ReturnType<typeof createClient>>);
  return { updates, wasDeleted: () => deleted };
}

const both = ["openid", "email", SERVICE_SCOPES.calendar, SERVICE_SCOPES.gmail];
const disconnect = (query = "") => POST(new Request(`http://localhost:3000/api/google/disconnect${query}`, { method: "POST" }));

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  stubGoogleEnv();
  fetchMock = vi.fn().mockResolvedValue(jsonResponse({}));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("POST /api/google/disconnect", () => {
  it("turns off one service by removing its scope, without calling Google", async () => {
    const db = fakeSupabase(both);
    const response = await disconnect("?service=gmail");
    expect(await response.json()).toEqual({ ok: true, disconnected: false });
    expect(db.updates).toEqual([expect.objectContaining({ scopes: ["openid", "email", SERVICE_SCOPES.calendar] })]);
    expect(db.wasDeleted()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("removes a service's extra scopes with it", async () => {
    const db = fakeSupabase([...both, CALENDAR_LIST_SCOPE]);
    await disconnect("?service=calendar");
    expect(db.updates).toEqual([expect.objectContaining({ scopes: ["openid", "email", SERVICE_SCOPES.gmail] })]);
  });

  it("revokes and deletes when the last service is turned off", async () => {
    const db = fakeSupabase(["openid", "email", SERVICE_SCOPES.calendar]);
    const response = await disconnect("?service=calendar");
    expect(await response.json()).toEqual({ ok: true, disconnected: true });
    expect(db.updates).toEqual([]);
    expect(db.wasDeleted()).toBe(true);
    expect(fetchMock.mock.calls[0][0]).toBe("https://oauth2.googleapis.com/revoke");
    expect(new URLSearchParams(fetchMock.mock.calls[0][1].body).get("token")).toBe("1//refresh");
  });

  it("revokes and deletes everything with no service", async () => {
    const db = fakeSupabase(both);
    await disconnect();
    expect(db.wasDeleted()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("refuses an unknown service", async () => {
    const db = fakeSupabase(both);
    const response = await disconnect("?service=drive");
    expect(response.status).toBe(400);
    expect(db.updates).toEqual([]);
    expect(db.wasDeleted()).toBe(false);
  });
});
