import { describe, expect, it } from "vitest";

import { SERVICE_SCOPES } from "@/lib/google/scopes";

import { connectHref, googleResultToast, serviceState } from "./google-connection";

const calendarOnly = { email: "pat@example.com", scopes: ["openid", SERVICE_SCOPES.calendar], status: "connected" as const };

describe("serviceState", () => {
  it("is not connected without a row", () => {
    expect(serviceState(null, "calendar")).toEqual({ kind: "not_connected" });
  });

  it("is per service", () => {
    expect(serviceState(calendarOnly, "calendar")).toEqual({ kind: "connected", email: "pat@example.com" });
    expect(serviceState(calendarOnly, "gmail")).toEqual({ kind: "not_connected" });
  });

  it("shows expired only for services the grant covered", () => {
    const expired = { ...calendarOnly, status: "expired" as const };
    expect(serviceState(expired, "calendar")).toEqual({ kind: "expired" });
    expect(serviceState(expired, "gmail")).toEqual({ kind: "not_connected" });
  });
});

describe("connectHref", () => {
  it("comes back to Settings", () => {
    expect(connectHref("gmail")).toBe("/api/google/connect?service=gmail&next=%2Fapp%2Fsettings");
  });
});

describe("googleResultToast", () => {
  it("maps the callback result", () => {
    expect(googleResultToast("connected")?.type).toBe("success");
    expect(googleResultToast("error")?.type).toBe("error");
    expect(googleResultToast(null)).toBeNull();
    expect(googleResultToast("other")).toBeNull();
  });
});
