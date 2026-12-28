/*
 * Typing "@" in a text field to pick a person. Only an "@" at the start or after a space
 * counts, so an email address like "sam@home.com" doesn't open suggestions.
 */

export interface Mention {
  /** Where the "@" is. */
  start: number;
  /** What's typed after it, up to the caret. */
  query: string;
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
  return people.filter((person) => person.name.toLowerCase().split(/[\s-]+/).some((part) => part.startsWith(q)));
}

/** The text with the "@name" removed, and where the caret goes. Collapses the space it leaves. */
export function removeMention(text: string, mention: Mention, caret: number): { text: string; caret: number } {
  let before = text.slice(0, mention.start);
  let after = text.slice(caret);
  if (before.endsWith(" ") && (after.startsWith(" ") || after === "")) before = before.slice(0, -1);
  if (before === "") after = after.trimStart();
  return { text: before + after, caret: before.length };
}
