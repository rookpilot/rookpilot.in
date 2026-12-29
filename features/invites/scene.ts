import type { JoinView } from "./join";

/*
 * The street scene at the top of the join page: what the house shows for each state, and how
 * the building's name fits on the sign over the door.
 */

/** What the house shows. `sign` is the building's name, or null for no sign. */
export interface HouseState {
  lights: boolean;
  door: "open" | "shut";
  sign: string | null;
}

/** Lights on and door open when they're welcome in; dark when the invite is no use. */
export function houseFor(view: JoinView): HouseState {
  switch (view.kind) {
    // Still loading or couldn't load: the same dark house, so the page doesn't jump.
    case "loading":
    case "failed":
    // A link that doesn't work: we don't know the building, so no sign.
    case "gone":
      return { lights: false, door: "shut", sign: null };
    case "expired":
      return { lights: false, door: "shut", sign: view.details.buildingName };
    case "wrong-email":
      return { lights: true, door: "shut", sign: view.details.buildingName };
    case "signed-out":
    case "can-join":
    case "already-joined":
      return { lights: true, door: "open", sign: view.details.buildingName };
  }
}

/** The widest the sign's text may be, in the scene's units, so the sign never touches the windows. */
export const SIGN_TEXT_MAX = 116;
/** Room either side of the text on the sign. */
export const SIGN_PADDING = 8;

/**
 * A rough width of the sign's text (14px, semibold), for before the browser can measure it.
 * It errs wide, so the first guess never overflows.
 */
export function estimateTextWidth(text: string): number {
  let width = 0;
  for (const char of text) {
    if (/[iljtfr.,:;'!|\s]/.test(char)) width += 4.5;
    else if (/[mwMW@]/.test(char)) width += 13;
    else if (/[A-Z0-9]/.test(char)) width += 10;
    else if (/[a-z]/.test(char)) width += 8.5;
    else width += 14; // emoji, other scripts
  }
  return width;
}

/**
 * The longest start of `text` that fits in `max`, ending in "…" when it had to be cut.
 * `measure` gives a string's width; it's the browser's own measurement once it's ready.
 */
export function fitSignText(text: string, max: number, measure: (text: string) => number): string {
  const name = text.replace(/\s+/g, " ").trim();
  if (measure(name) <= max) return name;
  const chars = Array.from(name); // by character, so an emoji isn't cut in half
  // Binary search for the most characters that still fit with the ellipsis.
  let low = 0;
  let high = chars.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (measure(`${chars.slice(0, mid).join("").trimEnd()}…`) <= max) low = mid;
    else high = mid - 1;
  }
  return `${chars.slice(0, low).join("").trimEnd()}…`;
}
