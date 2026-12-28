import { describe, expect, it } from "vitest";

import { matchNames, mentionAt, removeMention } from "./mentions";

const people = [{ name: "Maya" }, { name: "Leo" }, { name: "Ana Lee" }, { name: "Sam" }];

describe("mentionAt", () => {
  it("finds the @name being typed", () => {
    expect(mentionAt("Take out trash @Ma", 18)).toEqual({ start: 15, query: "Ma" });
    expect(mentionAt("@", 1)).toEqual({ start: 0, query: "" });
  });

  it("ignores an @ inside a word, like an email address", () => {
    expect(mentionAt("Email sam@home.com", 18)).toBeNull();
    expect(mentionAt("sam@", 4)).toBeNull();
  });

  it("stops at a space and only looks before the caret", () => {
    expect(mentionAt("@Maya take out trash", 20)).toBeNull();
    expect(mentionAt("@Maya take out trash", 3)).toEqual({ start: 0, query: "Ma" });
  });
});

describe("matchNames", () => {
  it("matches the start of any part of a name, ignoring case", () => {
    expect(matchNames(people, "le").map((p) => p.name)).toEqual(["Leo", "Ana Lee"]);
    expect(matchNames(people, "a").map((p) => p.name)).toEqual(["Ana Lee"]);
    expect(matchNames(people, "am")).toEqual([]);
    expect(matchNames(people, "")).toHaveLength(4);
  });
});

describe("removeMention", () => {
  it("takes the @name out and tidies the space it leaves", () => {
    expect(removeMention("Take out trash @Ma", { start: 15, query: "Ma" }, 18)).toEqual({ text: "Take out trash", caret: 14 });
    expect(removeMention("@Ma take out trash", { start: 0, query: "Ma" }, 3)).toEqual({ text: "take out trash", caret: 0 });
    expect(removeMention("Mop @Le the floor", { start: 4, query: "Le" }, 7)).toEqual({ text: "Mop the floor", caret: 3 });
  });
});
