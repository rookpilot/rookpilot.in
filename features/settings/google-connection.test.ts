import { describe, expect, it } from "vitest";

import { SERVICE_SCOPES } from "@/lib/google/scopes";

import { connectHref, googleResultToast, serviceState, showAccountRow, withoutService } from "./google-connection";

const calendarOnly = { email: "pat@example.com", scopes: ["openid", SERVICE_SCOPES.calendar], status: "connected" as const };
const both = { ...calendarOnly, scopes: [...calendarOnly.scopes, SERVICE_SCOPES.gmail] };
const expired = { ...calendarOnly, status: "expired" as const };

describe("serviceState", () => {
  it("is not connected without a row", () => {
    expect(serviceState(null, "calendar")).toEqual({ kind: "not_connected" });
  });

  it("is per service", () => {
    expect(serviceState(calendarOnly, "calendar")).toEqual({ kind: "connected" });
    expect(serviceState(calendarOnly, "gmail")).toEqual({ kind: "not_connected" });
  });

  it("shows expired only for services the grant covered", () => {
    expect(serviceState(expired, "calendar")).toEqual({ kind: "expired" });
    expect(serviceState(expired, "gmail")).toEqual({ kind: "not_connected" });
  });
});

describe("showAccountRow", () => {
  it("shows only once something is connected", () => {
    expect(showAccountRow(null)).toBe(false);
    expect(showAccountRow(expired)).toBe(false);
    expect(showAccountRow(calendarOnly)).toBe(true);
  });
});

describe("withoutService", () => {
  it("drops one service, or the whole connection when it was the last", () => {
    expect(withoutService(both, "gmail")).toEqual(calendarOnly);
    expect(withoutService(calendarOnly, "calendar")).toBeNull();
    expect(withoutService(null, "gmail")).toBeNull();
  });
});

describe("connectHref", () => {
  it("comes back to Settings", () => {
    expect(connectHref("gmail")).toBe("/api/google/connect?service=gmail&next=%2Fapp%2Fsettings");
  });
});

describe("googleResultToast", () => {
  it("names the service that was connected", () => {
    expect(googleResultToast("connected", "calendar")).toEqual({ type: "success", message: "Calendar connected" });
    expect(googleResultToast("connected", "gmail")?.message).toBe("Gmail connected");
    expect(googleResultToast("connected", null)?.message).toBe("Google connected");
  });

  it("maps errors and ignores the rest", () => {
    expect(googleResultToast("error", "gmail")?.type).toBe("error");
    expect(googleResultToast(null, null)).toBeNull();
    expect(googleResultToast("other", null)).toBeNull();
  });
});
