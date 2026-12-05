import { describe, expect, it } from "vitest";

import { decodeConnectState, encodeConnectState, resultUrl } from "./connect";
import { mergeScopes, servicesFor, SERVICE_SCOPES } from "./scopes";

describe("connect state cookie", () => {
  it("round-trips", () => {
    const value = { state: "abc", service: "gmail" as const, next: "/app/settings" };
    expect(decodeConnectState(encodeConnectState(value))).toEqual(value);
  });

  it("drops a next that points at another site", () => {
    for (const next of ["https://evil.example", "//evil.example", "/\\evil.example"]) {
      expect(decodeConnectState(encodeConnectState({ state: "abc", service: "calendar", next }))?.next).toBe("/app/settings");
    }
  });

  it("rejects junk and unknown services", () => {
    expect(decodeConnectState(undefined)).toBeNull();
    expect(decodeConnectState("not-base64-json")).toBeNull();
    expect(decodeConnectState(Buffer.from(JSON.stringify({ state: "a", service: "drive", next: "/" })).toString("base64url"))).toBeNull();
  });
});

describe("resultUrl", () => {
  it("stays on this site and keeps the existing query", () => {
    expect(resultUrl("/app/settings?tab=account", "connected", "http://localhost:3000").href).toBe("http://localhost:3000/app/settings?tab=account&google=connected");
    expect(resultUrl("https://evil.example/x", "error", "http://localhost:3000").href).toBe("http://localhost:3000/app/settings?google=error");
    expect(resultUrl("/app/settings", "connected", "http://localhost:3000", "gmail").href).toBe("http://localhost:3000/app/settings?google=connected&service=gmail");
  });
});

describe("scopes", () => {
  it("merges and maps scopes to services", () => {
    const merged = mergeScopes(["openid", SERVICE_SCOPES.calendar], ["openid", SERVICE_SCOPES.gmail]);
    expect(merged).toEqual(["openid", SERVICE_SCOPES.calendar, SERVICE_SCOPES.gmail]);
    expect(servicesFor(merged)).toEqual(["calendar", "gmail"]);
    expect(servicesFor(["openid"])).toEqual([]);
  });
});
