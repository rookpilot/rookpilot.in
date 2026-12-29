import { describe, expect, it } from "vitest";

import type { InviteDetails } from "./api";
import type { JoinView } from "./join";
import { estimateTextWidth, fitSignText, houseFor, SIGN_TEXT_MAX } from "./scene";

const details: InviteDetails = { buildingName: "Elm Street house", inviterName: "Alex", email: "nia@example.com", role: "member", expired: false, joinedAs: null };

describe("which house each state shows", () => {
  const cases: [JoinView, ReturnType<typeof houseFor>][] = [
    [{ kind: "signed-out", details }, { lights: true, door: "open", sign: "Elm Street house" }],
    [{ kind: "can-join", details, signedInAs: "nia@example.com" }, { lights: true, door: "open", sign: "Elm Street house" }],
    [{ kind: "already-joined", details, role: "owner" }, { lights: true, door: "open", sign: "Elm Street house" }],
    [{ kind: "wrong-email", details, signedInAs: "sam@example.com" }, { lights: true, door: "shut", sign: "Elm Street house" }],
    [{ kind: "expired", details }, { lights: false, door: "shut", sign: "Elm Street house" }],
    // We don't know the building, so there's no sign.
    [{ kind: "gone" }, { lights: false, door: "shut", sign: null }],
    // The same dark house while loading or after a failure, so nothing jumps.
    [{ kind: "loading" }, { lights: false, door: "shut", sign: null }],
    [{ kind: "failed" }, { lights: false, door: "shut", sign: null }],
  ];
  it.each(cases)("$kind", (view, house) => {
    expect(houseFor(view)).toEqual(house);
  });
});

describe("fitting the name on the sign", () => {
  // A pretend measurement: every character is 10 wide, "…" too.
  const tenEach = (text: string) => Array.from(text).length * 10;

  it("keeps a name that fits as it is", () => {
    expect(fitSignText("Elm house", 116, tenEach)).toBe("Elm house");
    expect(fitSignText("  Elm   house ", 116, tenEach)).toBe("Elm house");
  });

  it("cuts a long name short with an ellipsis that still fits", () => {
    const fitted = fitSignText("The Old Rectory at Long Meadow", 116, tenEach);
    expect(fitted).toBe("The Old Re…");
    expect(tenEach(fitted)).toBeLessThanOrEqual(116);
  });

  it("doesn't leave a space before the ellipsis", () => {
    expect(fitSignText("Abcdefghi jklmnop", 116, tenEach)).toBe("Abcdefghi…");
  });

  it("never cuts an emoji in half", () => {
    expect(fitSignText("🏠🏠🏠🏠🏠🏠🏠🏠🏠🏠🏠🏠🏠🏠", 116, tenEach)).toBe("🏠".repeat(10) + "…");
  });

  it("copes with one very wide character", () => {
    expect(fitSignText("W", 5, () => 50)).toBe("…");
  });

  it("guesses wide before the browser can measure, so the first paint never overflows", () => {
    // Real Public Sans semibold at 14px is about 115 wide for this name.
    expect(estimateTextWidth("Elm Street house")).toBeGreaterThanOrEqual(115);
    const long = fitSignText("Wimbledon Mansions, Flat 12", SIGN_TEXT_MAX, estimateTextWidth);
    expect(long.endsWith("…")).toBe(true);
    expect(estimateTextWidth(long)).toBeLessThanOrEqual(SIGN_TEXT_MAX);
  });
});
