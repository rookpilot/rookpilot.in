import { describe, expect, it } from "vitest";

import { findPerson, matchNames, mentionAt, mentionEndingAt, removeMention, shiftIndex, typedMentions } from "./mentions";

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
    expect(removeMention("Take out trash @Ma", 15, 18)).toEqual({ text: "Take out trash", caret: 14 });
    expect(removeMention("@Ma take out trash", 0, 3)).toEqual({ text: "take out trash", caret: 0 });
    expect(removeMention("Mop @Le the floor", 4, 7)).toEqual({ text: "Mop the floor", caret: 4 });
  });
});

describe("findPerson", () => {
  const crew = [{ name: "Maya" }, { name: "Leo Park" }, { name: "Leo Diaz" }, { name: "Ana Lee" }];

  it("matches a whole name or a part only one person has, ignoring case", () => {
    expect(findPerson(crew, "maya")).toEqual({ name: "Maya" });
    expect(findPerson(crew, "Ana")).toEqual({ name: "Ana Lee" });
    expect(findPerson(crew, "LEE")).toEqual({ name: "Ana Lee" });
    expect(findPerson(crew, "Leo Park")).toEqual({ name: "Leo Park" });
  });

  it("doesn't pick on part of a name, a shared first name, or nobody", () => {
    expect(findPerson(crew, "May")).toBeNull();
    expect(findPerson(crew, "Leo")).toBeNull();
    expect(findPerson(crew, "Sam")).toBeNull();
    expect(findPerson(crew, "")).toBeNull();
  });

  it("prefers a whole name over a shared part", () => {
    expect(findPerson([{ name: "Leo" }, { name: "Leo Park" }], "leo")).toEqual({ name: "Leo" });
  });
});

describe("mentionEndingAt", () => {
  const crew = [{ name: "Maya" }, { name: "Leo Park" }, { name: "Leo Diaz" }];

  it("finds the name just typed, including a name with a space in it", () => {
    expect(mentionEndingAt("Trash @Maya", 11, crew)).toEqual({ start: 6, end: 11, person: { name: "Maya" } });
    expect(mentionEndingAt("@leo park", 9, crew)).toEqual({ start: 0, end: 9, person: { name: "Leo Park" } });
  });

  it("ignores a partial or shared name, and an email address", () => {
    expect(mentionEndingAt("Trash @May", 10, crew)).toBeNull();
    expect(mentionEndingAt("Trash @Leo", 10, crew)).toBeNull();
    expect(mentionEndingAt("Email maya@Maya", 15, crew)).toBeNull();
  });
});

describe("typedMentions", () => {
  const crew = [{ name: "Maya" }, { name: "Ana Lee" }, { name: "Leo Park" }, { name: "Leo Diaz" }];

  it("finds whole @names anywhere in the text", () => {
    expect(typedMentions("@Maya take out trash", crew)).toEqual([{ start: 0, end: 5, person: { name: "Maya" } }]);
    expect(typedMentions("Mop @ana lee today", crew)).toEqual([{ start: 4, end: 12, person: { name: "Ana Lee" } }]);
  });

  it("leaves out partial and shared names, emails, and closed ones", () => {
    expect(typedMentions("Mop @Ma and @Leo", crew)).toEqual([]);
    expect(typedMentions("Ask maya@home.com", crew)).toEqual([]);
    expect(typedMentions("@Maya mop", crew, [0])).toEqual([]);
  });
});

describe("shiftIndex", () => {
  it("follows a position through edits before and after it", () => {
    expect(shiftIndex("a @b", "xa @b", 2)).toBe(3);
    expect(shiftIndex("a @b", "a @bc", 2)).toBe(2);
    expect(shiftIndex("ab @c", "a @c", 3)).toBe(2);
  });

  it("is null once the character there is deleted", () => {
    expect(shiftIndex("a @b", "a b", 2)).toBeNull();
    expect(shiftIndex("a @", "a ", 2)).toBeNull();
  });
});
