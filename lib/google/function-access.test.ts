import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { decryptToken, gmailAccessToken, type SavedConnection } from "@/supabase/functions/_shared/google/access";

import { encryptToken } from "./crypto";
import { SERVICE_SCOPES } from "./scopes";
import { jsonResponse, stubGoogleEnv } from "./testEnv";

/* How the edge functions get a Gmail token from a connection the app saved. */

const keys = { clientId: "client", clientSecret: "secret", tokenKey: Buffer.alloc(32, 7).toString("base64") };
const fetchMock = vi.fn();

function storeWith(row: SavedConnection | null) {
  const expired: string[] = [];
  return { expired, load: async () => row, expire: async (userId: string) => void expired.push(userId) };
}
const saved = (changes: Partial<SavedConnection> = {}): SavedConnection => ({
  refresh_token_enc: encryptToken("1//refresh-é"),
  scopes: ["openid", SERVICE_SCOPES.gmail],
  status: "connected",
  ...changes,
});

beforeEach(() => {
  stubGoogleEnv();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("the edge functions' Google access", () => {
  it("reads what the app encrypted, and refuses a changed value or another key", async () => {
    const stored = encryptToken("1//refresh-é");
    expect(await decryptToken(stored, keys.tokenKey)).toBe("1//refresh-é");
    await expect(decryptToken(stored, Buffer.alloc(32, 8).toString("base64"))).rejects.toThrow();
    await expect(decryptToken("plain", keys.tokenKey)).rejects.toThrow("Not an encrypted");
  });

  it("gets an access token with the saved one", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ access_token: "ya29", scope: `openid ${SERVICE_SCOPES.gmail}` }));
    expect(await gmailAccessToken(storeWith(saved()), "u", keys)).toBe("ya29");
    expect(new URLSearchParams(fetchMock.mock.calls[0][1].body).get("refresh_token")).toBe("1//refresh-é");
  });

  it("doesn't ask Google when Gmail isn't connected, expired or turned off", async () => {
    for (const row of [null, saved({ status: "expired" }), saved({ scopes: [SERVICE_SCOPES.calendar] })]) {
      expect(await gmailAccessToken(storeWith(row), "u", keys)).toBeNull();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("marks the connection expired only when Google refuses it", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: "invalid_grant" }, 400));
    const refused = storeWith(saved());
    expect(await gmailAccessToken(refused, "u", keys)).toBeNull();
    expect(refused.expired).toEqual(["u"]);

    fetchMock.mockResolvedValue(jsonResponse({}, 503));
    const down = storeWith(saved());
    await expect(gmailAccessToken(down, "u", keys)).rejects.toThrow("503");
    expect(down.expired).toEqual([]);
  });

  it("gives nothing when the permission was taken away at Google", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ access_token: "ya29", scope: "openid" }));
    expect(await gmailAccessToken(storeWith(saved()), "u", keys)).toBeNull();
  });
});
