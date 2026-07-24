import { dot, norm, scale, sub } from "./math";
import type { UnitCell, Vec3 } from "./model";

export type CrystallographicAxis = "a" | "b" | "c" | "a*" | "b*" | "c*";

const normalize = (vector: Vec3): Vec3 => {
  const length = norm(vector);
  if (length < 1e-12) throw new Error("Cannot orient along a zero vector");
  return scale(vector, 1 / length);
};
const column = (
  matrix: UnitCell["fractionalToCartesian"],
  index: number,
): Vec3 => [matrix[index], matrix[index + 3], matrix[index + 6]];
const row = (
  matrix: UnitCell["cartesianToFractional"],
  index: number,
): Vec3 => [matrix[index * 3], matrix[index * 3 + 1], matrix[index * 3 + 2]];
const positiveSign = (vector: Vec3): Vec3 => {
  const largest = [0, 1, 2].sort(
    (a, b) => Math.abs(vector[b]) - Math.abs(vector[a]) || a - b,
  )[0];
  return vector[largest] < 0 ? scale(vector, -1) : vector;
};
const projected = (candidate: Vec3, forward: Vec3): Vec3 =>
  sub(candidate, scale(forward, dot(candidate, forward)));

/**
 * Returns a deterministic crystallographic camera basis. `forward` points in
 * the positive labeled direction, so a camera is placed at center - d·forward.
 * Direct axes use reciprocal duals as preferred up candidates; reciprocal axes
 * use direct vectors. Cartesian axes are only a numerical fallback.
 */
export function getCrystallographicView(
  cell: UnitCell,
  axis: CrystallographicAxis,
): { forward: Vec3; up: Vec3 } {
  const direct = [0, 1, 2].map((index) =>
    column(cell.fractionalToCartesian, index),
  );
  const reciprocal = [0, 1, 2].map((index) =>
    row(cell.cartesianToFractional, index),
  );
  const reciprocalAxis = axis.endsWith("*");
  const axisIndex = "abc".indexOf(axis[0]);
  const forward = normalize(
    reciprocalAxis ? reciprocal[axisIndex] : direct[axisIndex],
  );
  const preferred = reciprocalAxis ? direct : reciprocal;
  const order = [(axisIndex + 1) % 3, (axisIndex + 2) % 3];
  let best: Vec3 | undefined;
  let bestLength = -1;
  for (const index of order) {
    const candidate = projected(preferred[index], forward);
    const length = norm(candidate);
    if (length > bestLength + 1e-12) {
      best = candidate;
      bestLength = length;
    }
  }
  if (!best || bestLength < 1e-10) {
    const cartesian: Vec3[] = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
    best = cartesian
      .map((candidate) => projected(candidate, forward))
      .sort((a, b) => norm(b) - norm(a))[0];
  }
  return { forward, up: normalize(positiveSign(best)) };
}
