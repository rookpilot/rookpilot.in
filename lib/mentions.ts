/*
 * Typing "@" in a text field to pick a person. Only an "@" at the start or after a space
 * counts, so an email address like "sam@home.com" never does.
 */

export interface Mention {
  /** Where the "@" is. */
  start: number;
  /** What's typed after it, up to the caret. */
  query: string;
}

/** A typed "@name" that names exactly one person. It runs from start (the "@") to end. */
export interface TypedMention<T> {
  start: number;
  end: number;
  person: T;
}

const nameParts = (name: string) => name.toLowerCase().split(/[\s-]+/).filter(Boolean);

/** Whether the "@" at this index can start a mention. */
export function isMentionStart(text: string, index: number): boolean {
  return text[index] === "@" && (index === 0 || /\s/.test(text[index - 1]));
}

/** The "@name" being typed just before the caret, or null. */
export function mentionAt(text: string, caret: number): Mention | null {
  const before = text.slice(0, caret);
  const match = /(^|\s)@([^\s@]*)$/.exec(before);
  if (!match) return null;
  return { start: before.length - match[2].length - 1, query: match[2] };
}

/** People whose name has a part starting with the query: "le" finds "Leo" and "Ana Lee". */
export function matchNames<T extends { name: string }>(people: T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return people;
  return people.filter((person) => nameParts(person.name).some((part) => part.startsWith(q)));
}

/**
 * The one person this text names, ignoring case: their whole name, or one part of it that
 * nobody else has. Null when it names nobody, or more than one person.
 */
export function findPerson<T extends { name: string }>(people: T[], typed: string): T | null {
  const q = typed.trim().toLowerCase();
  if (!q) return null;
  const whole = people.filter((p) => p.name.trim().toLowerCase() === q);
  if (whole.length > 0) return whole.length === 1 ? whole[0] : null;
  if (/\s/.test(q)) return null;
  const byPart = people.filter((p) => nameParts(p.name).includes(q));
  return byPart.length === 1 ? byPart[0] : null;
}

/** A typed "@name" that ends right at `end`, as when a space has just been typed after it. */
export function mentionEndingAt<T extends { name: string }>(text: string, end: number, people: T[]): TypedMention<T> | null {
  const longest = Math.max(0, ...people.map((p) => p.name.length));
  for (let start = end - 1; start >= 0 && end - start - 1 <= longest; start--) {
    if (text[start] !== "@") continue;
    // An "@" inside a word, like an email address, ends the search.
    if (!isMentionStart(text, start)) return null;
    const person = findPerson(people, text.slice(start + 1, end));
    if (person) return { start, end, person };
  }
  return null;
}

/** Every "@name" in the text that names exactly one person, first to last, except those at `skip`. */
export function typedMentions<T extends { name: string }>(text: string, people: T[], skip: readonly number[] = []): TypedMention<T>[] {
  const found: TypedMention<T>[] = [];
  const longestFirst = [...people].sort((a, b) => b.name.length - a.name.length);
  for (let start = 0; start < text.length; start++) {
    if (!isMentionStart(text, start) || skip.includes(start)) continue;
    const from = start + 1;
    // A whole name can have a space in it ("@Ana Lee"), so those are tried first.
    const whole = longestFirst.find((p) => {
      const end = from + p.name.length;
      return p.name.length > 0 && text.slice(from, end).toLowerCase() === p.name.toLowerCase() && (end === text.length || /\s/.test(text[end]));
    });
    const end = whole ? from + whole.name.length : from + (/^\S*/.exec(text.slice(from))?.[0].length ?? 0);
    const person = findPerson(people, text.slice(from, end));
    if (person) found.push({ start, end, person });
  }
  return found;
}

/** The text without the part from start to end, and where the caret goes. Tidies the space it leaves. */
export function removeMention(text: string, start: number, end: number): { text: string; caret: number } {
  let before = text.slice(0, start);
  let after = text.slice(end);
  if (before === "") after = after.trimStart();
  else if (after.trim() === "") before = before.trimEnd();
  else if (/\s$/.test(before) && /^\s/.test(after)) after = after.slice(1);
  return { text: before + after, caret: before.length };
}

/**
 * Where a position in the old text is after an edit, or null if the edit replaced it.
 * Keeps track of an "@" the person closed with Escape while they keep typing.
 */
export function shiftIndex(oldText: string, newText: string, index: number): number | null {
  const shortest = Math.min(oldText.length, newText.length);
  let prefix = 0;
  while (prefix < shortest && oldText[prefix] === newText[prefix]) prefix++;
  let suffix = 0;
  while (suffix < shortest - prefix && oldText[oldText.length - 1 - suffix] === newText[newText.length - 1 - suffix]) suffix++;
  if (index < prefix) return index;
  if (index >= oldText.length - suffix) return index + newText.length - oldText.length;
  return null;
}
