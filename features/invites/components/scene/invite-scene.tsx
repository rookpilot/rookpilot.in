import { cn } from "@/lib/utils";

import type { HouseState } from "../../scene";
import { SCENE_COLORS } from "./colors";
import { House } from "./house";
import { Ground, StreetBehind } from "./street";

/*
 * The drawn street at the top of the join page. Decorative: the text below says everything, so
 * screen readers skip it.
 *
 * The sky fills the whole width. The street is one wide drawing scaled to the scene's height and
 * centred on the house, so a short window shows the whole house smaller instead of cutting its
 * roof off, and a very wide one shows more neighbours instead of gaps.
 */
export function InviteScene({ lights, door, sign, className }: HouseState & { className?: string }) {
  return (
    <div className={cn(SCENE_COLORS, "relative overflow-hidden", className)} data-lights={lights ? "on" : "off"} aria-hidden="true">
      <svg
        viewBox="-2560 0 6400 420"
        preserveAspectRatio="xMidYMax meet"
        className="absolute bottom-0 left-1/2 block h-full w-auto max-w-none -translate-x-1/2"
        style={{ aspectRatio: "6400 / 420" }}
        focusable="false"
      >
        <StreetBehind />
        <Ground />
        <House open={door === "open"} sign={sign} />
      </svg>
    </div>
  );
}
