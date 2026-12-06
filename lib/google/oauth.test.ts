import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GoogleOAuthError, buildAuthUrl, emailFromIdToken, refreshAccessToken } from "./oauth";
import { jsonResponse, stubGoogleEnv } from "./testEnv";

beforeEach(stubGoogleEnv);
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("buildAuthUrl", () => {
  it("asks for offline access to one service (with its calendar list scope) plus the email", () => {
    const url = new URL(buildAuthUrl({ service: "calendar", state: "abc", redirectUri: "http://localhost:3000/api/google/callback" }));
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: "client-123.apps.googleusercontent.com",
      redirect_uri: "http://localhost:3000/api/google/callback",
      response_type: "code",
      scope: "openid email https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly",
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "true",
      state: "abc",
    });
  });

  it("uses the Gmail compose scope for gmail", () => {
    const url = new URL(buildAuthUrl({ service: "gmail", state: "s", redirectUri: "http://x/cb" }));
    expect(url.searchParams.get("scope")).toBe("openid email https://www.googleapis.com/auth/gmail.compose");
  });

  it("explains missing settings", () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "");
    expect(() => buildAuthUrl({ service: "gmail", state: "s", redirectUri: "http://x/cb" })).toThrow(/GOOGLE_CLIENT_ID/);
  });
});

describe("refreshAccessToken", () => {
  it("posts the refresh token and turns Google's error into a GoogleOAuthError", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ error: "invalid_grant", error_description: "Token has been expired or revoked." }, 400));
    vi.stubGlobal("fetch", fetchMock);

    const error = await refreshAccessToken("1//r").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GoogleOAuthError);
    expect((error as GoogleOAuthError).code).toBe("invalid_grant");

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://oauth2.googleapis.com/token");
    const body = new URLSearchParams(init.body as URLSearchParams);
    expect(body.get("grant_type")).toBe("refresh_token");
    expect(body.get("refresh_token")).toBe("1//r");
  });
});

describe("emailFromIdToken", () => {
  it("reads the email claim", () => {
    const payload = Buffer.from(JSON.stringify({ email: "pat@example.com" })).toString("base64url");
    expect(emailFromIdToken(`h.${payload}.sig`)).toBe("pat@example.com");
    expect(emailFromIdToken(undefined)).toBeNull();
    expect(emailFromIdToken("garbage")).toBeNull();
  });
});
