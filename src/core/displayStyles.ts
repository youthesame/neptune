import { getElement } from "./elements";
import type {
  AtomDisplayStyle,
  AtomStyleOverrides,
  DisplayAtom,
} from "./model";

export type BondKind = "line" | "ball-cylinder" | "stick-cylinder";

export const effectiveAtomStyle = (
  stableId: string,
  globalStyle: AtomDisplayStyle,
  overrides: AtomStyleOverrides,
): AtomDisplayStyle => overrides[stableId] ?? globalStyle;

export const effectiveAtomRadius = (
  atom: Pick<DisplayAtom, "element">,
  style: AtomDisplayStyle,
): number => {
  if (style === "stick") return 0.18;
  if (style === "wireframe") return 0.12;
  const element = getElement(atom.element);
  return style === "space-filling" ? element.vdw : element.ball;
};

export const styleBondKind = (
  style: AtomDisplayStyle,
): BondKind | undefined => {
  if (style === "wireframe") return "line";
  if (style === "ball-and-stick") return "ball-cylinder";
  if (style === "stick") return "stick-cylinder";
  return undefined;
};

export const planBondKinds = (
  styleA: AtomDisplayStyle,
  styleB: AtomDisplayStyle,
): readonly [BondKind, BondKind] | undefined => {
  const a = styleBondKind(styleA);
  const b = styleBondKind(styleB);
  if (!a && !b) return undefined;
  return [a ?? b!, b ?? a!];
};

export const highlightRadius = (
  radius: number,
  style: AtomDisplayStyle,
): number =>
  radius +
  Math.min(0.16, Math.max(style === "stick" ? 0.14 : 0.05, radius * 0.12));

export const axisRadius = (lengths: readonly number[]): number =>
  Math.min(0.09, Math.max(0.04, Math.min(...lengths) * 0.012));

export const crystallographicAxisSegments = (
  matrix: readonly number[],
): readonly (readonly [
  readonly [number, number, number],
  readonly [number, number, number],
])[] => [
  [
    [0, 0, 0],
    [matrix[0], matrix[3], matrix[6]],
  ],
  [
    [0, 0, 0],
    [matrix[1], matrix[4], matrix[7]],
  ],
  [
    [0, 0, 0],
    [matrix[2], matrix[5], matrix[8]],
  ],
];

export const CLICK_DISTANCE_PX = 5;
export const CLICK_DISTANCE_SQUARED = CLICK_DISTANCE_PX ** 2;
export const isClickDistance = (distanceSquared: number): boolean =>
  distanceSquared <= CLICK_DISTANCE_SQUARED;
