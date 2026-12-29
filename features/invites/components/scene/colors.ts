/*
 * The street scene's own colors, as CSS variables: day in light mode, night in dark mode (the
 * design's two lists). The page below uses the app's color tokens instead. Written out in full
 * so Tailwind finds them; the .dark class is set before the page paints, so there's no flash.
 */
export const SCENE_COLORS = [
  "[--sky:#cfe0f2] dark:[--sky:#171d2b]",
  "[--sky2:#eaf1f8] dark:[--sky2:#26314a]",
  "[--far:#b9cde2] dark:[--far:#212a3d]",
  "[--mid:#a3bbd4] dark:[--mid:#1c2436]",
  "[--wall:#fbfaf7] dark:[--wall:#35415a]",
  "[--wall2:#e3e4e4] dark:[--wall2:#2a3449]",
  "[--roof:#3a4a66] dark:[--roof:#141a27]",
  "[--trim:#c4cbd6] dark:[--trim:#4a5873]",
  "[--door:#2b4c7e]",
  "[--off:#8fa3bb] dark:[--off:#1d2537]",
  "[--ground:#6d8a74] dark:[--ground:#10141d]",
  "[--tree:#4f7a62] dark:[--tree:#1a2a2b]",
  "[--orb:#fff3cf] dark:[--orb:#e6eaf3]",
  "[--lit:#f6c65b]",
  // A window's glass is lit, or dark when the scene's data-lights is "off".
  "[--window:var(--lit)] data-[lights=off]:[--window:var(--off)]",
  "bg-linear-to-b from-(--sky) to-(--sky2)",
].join(" ");

/** A window's glass. It fades when the lights change, but not when motion is reduced. */
export const GLASS = "[fill:var(--window)] transition-[fill] duration-700 ease-out motion-reduce:transition-none";
