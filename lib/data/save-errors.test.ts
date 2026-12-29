import { describe, expect, it } from "vitest";

import { saveErrorMessage } from "./save-errors";

describe("saveErrorMessage", () => {
  it("says why when the database keeps the building's last owner", () => {
    const error = { code: "P0001", message: "A building needs at least one owner. Make someone else an owner first, or delete the building." };
    expect(saveErrorMessage(error)).toBe(
      "A building needs at least one owner. Make someone else an owner first, or delete the building. Showing what's saved.",
    );
  });

  it("falls back to the general message for anything else", () => {
    expect(saveErrorMessage({ code: "P0001", message: "Something else" })).toBe("Couldn't save that change. Showing what's saved.");
    expect(saveErrorMessage(new Error("offline"))).toBe("Couldn't save that change. Showing what's saved.");
    expect(saveErrorMessage(null)).toBe("Couldn't save that change. Showing what's saved.");
  });
});
