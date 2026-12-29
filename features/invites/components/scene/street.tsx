/*
 * The street around the house: neighbours' houses, trees, the ground and the moon (or sun).
 * Drawn on a 1280-wide block, repeated to both sides so wide screens never see an edge.
 */

/** One far house: a tall, plain outline behind the street. */
function FarHouse({ x, width, eaves, peak }: { x: number; width: number; eaves: number; peak: number }) {
  return <path d={`M${x} 420V${eaves}L${x + width / 2} ${peak}L${x + width} ${eaves}V420z`} fill="var(--far)" />;
}

/** One neighbour in front of the far row, with a faint roof. */
function MidHouse({ x, width, top }: { x: number; width: number; top: number }) {
  return (
    <>
      <path d={`M${x} 420V${top}h${width}V420z`} fill="var(--mid)" />
      <path d={`M${x - 10} ${top}l${width / 2 + 10} -62l${width / 2 + 10} 62z`} fill="var(--roof)" opacity=".55" />
    </>
  );
}

function Tree({ x, top, radius }: { x: number; top: number; radius: number }) {
  return (
    <>
      <rect x={x - 4} y={top} width="8" height={420 - top} fill="var(--roof)" />
      <ellipse cx={x} cy={top} rx={radius} ry={radius * 1.25} fill="var(--tree)" />
    </>
  );
}

/*
 * The neighbours on either side of the house, as in the design, in three rows from back to
 * front. Each row is drawn for every block before the next row, so where two blocks meet a
 * tree is never hidden behind the next block's houses.
 */
const FAR_HOUSES = [
  { x: -20, width: 170, eaves: 270, peak: 210 },
  { x: 170, width: 140, eaves: 240, peak: 186 },
  { x: 330, width: 150, eaves: 262, peak: 202 },
  { x: 800, width: 150, eaves: 250, peak: 192 },
  { x: 980, width: 150, eaves: 232, peak: 172 },
  { x: 1140, width: 170, eaves: 268, peak: 210 },
];
const MID_HOUSES = [
  { x: 60, width: 170, top: 300 },
  { x: 270, width: 150, top: 288 },
  { x: 872, width: 160, top: 292 },
  { x: 1070, width: 170, top: 302 },
];
const TREES = [
  { x: 446, top: 318, radius: 34 },
  { x: 838, top: 326, radius: 30 },
  { x: 1050, top: 322, radius: 34 },
  { x: 28, top: 326, radius: 36 },
];
/** In the other blocks there's no house in the middle, so more neighbours stand there. */
const IN_PLACE_OF_THE_HOUSE = {
  far: [{ x: 540, width: 180, eaves: 248, peak: 186 }],
  mid: [
    { x: 500, width: 130, top: 296 },
    { x: 660, width: 130, top: 304 },
  ],
};

/** The house's own block, and copies to both sides, as far as any screen goes. */
const BLOCKS = [-2560, -1280, 0, 1280, 2560];

/** Everything behind the house: the moon (or sun), then the street's rows. */
export function StreetBehind() {
  return (
    <>
      <circle cx="846" cy="92" r="30" fill="var(--orb)" />
      {BLOCKS.map((offset) => (
        <g key={offset} transform={`translate(${offset} 0)`}>
          {[...FAR_HOUSES, ...(offset === 0 ? [] : IN_PLACE_OF_THE_HOUSE.far)].map((house) => (
            <FarHouse key={house.x} {...house} />
          ))}
        </g>
      ))}
      {BLOCKS.map((offset) => (
        <g key={offset} transform={`translate(${offset} 0)`}>
          {[...MID_HOUSES, ...(offset === 0 ? [] : IN_PLACE_OF_THE_HOUSE.mid)].map((house) => (
            <MidHouse key={house.x} {...house} />
          ))}
        </g>
      ))}
      {BLOCKS.map((offset) => (
        <g key={offset} transform={`translate(${offset} 0)`}>
          {TREES.map((tree) => (
            <Tree key={tree.x} {...tree} />
          ))}
        </g>
      ))}
    </>
  );
}

/** The ground the whole street stands on. */
export function Ground() {
  return <rect x="-2560" y="396" width="6400" height="24" fill="var(--ground)" />;
}
