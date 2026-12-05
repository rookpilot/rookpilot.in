import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { decryptToken, encryptToken } from "./crypto";
import { stubGoogleEnv } from "./testEnv";

beforeEach(stubGoogleEnv);
afterEach(() => vi.unstubAllEnvs());

describe("token encryption", () => {
  it("round-trips, with a fresh IV each time", () => {
    const a = encryptToken("1//refresh-token");
    const b = encryptToken("1//refresh-token");
    expect(a).not.toBe(b);
    expect(a).not.toContain("refresh-token");
    expect(decryptToken(a)).toBe("1//refresh-token");
  });

  it("refuses a changed value", () => {
    const [version, iv, tag, data] = encryptToken("1//refresh-token").split(".");
    const flipped = Buffer.from(data, "base64url");
    flipped[0] ^= 1;
    expect(() => decryptToken([version, iv, tag, flipped.toString("base64url")].join("."))).toThrow();
    expect(() => decryptToken("not-encrypted")).toThrow();
  });

  it("refuses a value encrypted with another key", () => {
    const stored = encryptToken("1//refresh-token");
    vi.stubEnv("GOOGLE_TOKEN_KEY", Buffer.alloc(32, 9).toString("base64"));
    expect(() => decryptToken(stored)).toThrow();
  });

  it("needs a 32-byte key", () => {
    vi.stubEnv("GOOGLE_TOKEN_KEY", Buffer.alloc(16).toString("base64"));
    expect(() => encryptToken("x")).toThrow(/32 bytes/);
  });
});
