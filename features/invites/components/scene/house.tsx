"use client";

import { useLayoutEffect, useRef, useState } from "react";

import { estimateTextWidth, fitSignText, SIGN_PADDING, SIGN_TEXT_MAX } from "../../scene";
import { GLASS } from "./colors";

/*
 * The house in the middle of the street, in the scene's 1280 × 420 units. Its windows light up
 * or go dark with the scene's data-lights.
 */

function Chimney() {
  return (
    <>
      <path d="M724 96h34v74h-34z" fill="var(--wall2)" />
      <path d="M718 88h46v12h-46z" fill="var(--roof)" />
    </>
  );
}

function WallsAndRoof() {
  return (
    <>
      <rect x="490" y="196" width="300" height="200" fill="var(--wall)" />
      <path d="M730 196h60v200h-60z" fill="var(--wall2)" />
      <path d="M462 204L640 74L818 204z" fill="var(--roof)" />
      <path d="M524 196L640 112L756 196z" fill="var(--wall)" />
      {/* The round attic window. */}
      <circle cx="640" cy="164" r="17" fill="var(--trim)" />
      <circle cx="640" cy="164" r="12" className={GLASS} />
    </>
  );
}

/** A four-pane window with its sill. (x, y) is its frame's top left. */
function Window({ x, y }: { x: number; y: number }) {
  return (
    <>
      <rect x={x} y={y} width="54" height="66" fill="var(--trim)" />
      <rect x={x + 5} y={y + 5} width="44" height="56" className={GLASS} />
      <path d={`M${x + 27} ${y + 5}v56M${x + 5} ${y + 33}h44`} stroke="var(--trim)" strokeWidth="4" />
      <rect x={x - 4} y={y + 66} width="62" height="6" fill="var(--wall2)" />
    </>
  );
}

/** The front door: open with warm light inside, or shut with panels and a knob. */
function Door({ open }: { open: boolean }) {
  return (
    <>
      <path d="M592 278h96l10 -16H582z" fill="var(--roof)" />
      <rect x="603" y="283" width="74" height="100" fill="var(--trim)" />
      {open ? (
        <>
          <rect x="610" y="290" width="60" height="92" fill="var(--lit)" />
          <path d="M610 290l22 9v88l-22 -5z" fill="var(--door)" />
          <circle cx="627" cy="343" r="2.5" fill="#fff" />
        </>
      ) : (
        <>
          <rect x="610" y="290" width="60" height="92" fill="var(--door)" />
          <path d="M619 300h18v30h-18zM643 300h18v30h-18zM619 340h18v32h-18zM643 340h18v32h-18z" fill="none" stroke="#fff" strokeOpacity=".3" strokeWidth="2" />
          <circle cx="662" cy="337" r="3" fill="#fff" />
        </>
      )}
    </>
  );
}

/** The steps, the light falling out of an open door, and the bushes either side. */
function Front({ open }: { open: boolean }) {
  return (
    <>
      <path d="M592 382h96v7H592zM580 389h120v8H580z" fill="var(--trim)" />
      {open && <path d="M610 382h60l46 38H564z" fill="var(--lit)" opacity=".35" />}
      <ellipse cx="528" cy="394" rx="36" ry="15" fill="var(--tree)" />
      <ellipse cx="752" cy="394" rx="36" ry="15" fill="var(--tree)" />
    </>
  );
}

/**
 * The building's name on a sign between the upper windows. A long name is cut short with "…"
 * so the sign never touches the windows; the full name is in the heading below. It's measured
 * by the browser before it paints, with a cautious guess until then.
 */
function Sign({ name }: { name: string }) {
  const measurer = useRef<SVGTextElement>(null);
  const [text, setText] = useState(() => fitSignText(name, SIGN_TEXT_MAX, estimateTextWidth));
  const [width, setWidth] = useState(() => Math.min(estimateTextWidth(text), SIGN_TEXT_MAX));

  useLayoutEffect(() => {
    const element = measurer.current;
    if (!element) return;
    let current = true;
    const measure = (value: string) => {
      element.textContent = value;
      return element.getComputedTextLength();
    };
    const fit = () => {
      if (!current) return;
      const fitted = fitSignText(name, SIGN_TEXT_MAX, measure);
      setText(fitted);
      setWidth(Math.min(measure(fitted), SIGN_TEXT_MAX));
    };
    fit();
    // Again once the web font has loaded, as it's a little wider or narrower than the fallback.
    void document.fonts?.ready.then(fit);
    return () => {
      current = false;
    };
  }, [name]);

  const signWidth = width + SIGN_PADDING * 2;
  const font = { fontFamily: "var(--font-sans)", fontSize: 14, fontWeight: 600 };
  return (
    <>
      <rect x={640 - signWidth / 2} y="214" width={signWidth} height="34" rx="5" fill="var(--roof)" />
      <text x="640" y="236" textAnchor="middle" fill="#fff" style={font}>
        {text}
      </text>
      {/* Only for measuring: never seen. */}
      <text ref={measurer} x="0" y="0" visibility="hidden" style={font} />
    </>
  );
}

export function House({ open, sign }: { open: boolean; sign: string | null }) {
  return (
    <>
      <Chimney />
      <WallsAndRoof />
      <Window x={506} y={209} />
      <Window x={720} y={209} />
      <Window x={506} y={303} />
      <Window x={720} y={303} />
      {sign && <Sign key={sign} name={sign} />}
      <Door open={open} />
      <Front open={open} />
    </>
  );
}
