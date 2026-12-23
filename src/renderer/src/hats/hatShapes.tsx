import { HAT_DEFAULT_SHAPE, type HatShape } from "@shared/hats";

/**
 * Each shaped hat as an SVG outline on a 100 by 100 box, stretched over the
 * hat's box, so the outline is drawn whole whatever the box's size. A mask over
 * a block cut the small shapes at their corners and ran neighbours into one
 * shape (docs/hats.md, "Pane shapes"). The ring the plain dot has is the
 * outline's own stroke, painted under the fill so only its outer half shows,
 * and the svg lets it spill past its box.
 */
export const SHAPE_PATHS: Record<Exclude<HatShape, "default">, { d: string; rule?: "evenodd" }> = {
  bolt: { d: "M60 0 L10 60 L45 60 L35 100 L90 35 L55 35 Z" },
  curve: { d: "M0 100 A50 100 0 0 1 100 100 Z" },
  fox: { d: "M0 100 L0 0 L35 40 L65 40 L100 0 L100 100 Z" },
  frame: { d: "M0 0 H100 V100 H0 Z M25 25 V75 H75 V25 Z", rule: "evenodd" },
  play: { d: "M0 0 L100 50 L0 100 Z" },
  wing: { d: "M0 100 L0 0 L100 40 L100 100 Z" },
  hole: { d: "M0 0 H100 V100 H0 Z M30 30 V70 H70 V30 Z", rule: "evenodd" },
  ex: {
    d: "M15 0 L50 35 L85 0 L100 15 L65 50 L100 85 L85 100 L50 65 L15 100 L0 85 L35 50 L0 15 Z",
  },
  crosshairs: {
    d: "M40 0 H60 V40 H100 V60 H60 V100 H40 V60 H0 V40 H40 Z",
  },
  eye: { d: "M0 50 A50 50 0 0 1 50 0 L100 0 L100 50 A50 50 0 0 1 50 100 L0 100 Z" },
};

/** The outline of a shaped hat; a plain dot is the hat's own rounded box and draws none. */
export function HatShapeSvg({ shape }: { shape: HatShape | undefined }) {
  if (!shape || shape === HAT_DEFAULT_SHAPE) return null;
  const outline = SHAPE_PATHS[shape];
  return (
    <svg
      className="hats-hat-shape"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      width="100%"
      height="100%"
      aria-hidden="true"
    >
      <path d={outline.d} fillRule={outline.rule} />
    </svg>
  );
}
