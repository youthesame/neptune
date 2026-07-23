import type { Int3, Mat3, Rational, UnitCell, Vec3 } from "./model";

export const POSITION_TOLERANCE_ANGSTROM = 1e-5;
export const add = (a: Vec3, b: Vec3): Vec3 => [
  a[0] + b[0],
  a[1] + b[1],
  a[2] + b[2],
];
export const sub = (a: Vec3, b: Vec3): Vec3 => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2],
];
export const scale = (a: Vec3, s: number): Vec3 => [
  a[0] * s,
  a[1] * s,
  a[2] * s,
];
export const dot = (a: Vec3, b: Vec3): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const norm = (a: Vec3): number => Math.hypot(...a);
export const matVec = (m: Mat3, v: Vec3): Vec3 => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];
export const transpose = (m: Mat3): Mat3 => [
  m[0],
  m[3],
  m[6],
  m[1],
  m[4],
  m[7],
  m[2],
  m[5],
  m[8],
];
export const matMul = (a: Mat3, b: Mat3): Mat3 => {
  const bt = transpose(b);
  const out: number[] = [];
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++)
      out.push(
        a[r * 3] * bt[c * 3] +
          a[r * 3 + 1] * bt[c * 3 + 1] +
          a[r * 3 + 2] * bt[c * 3 + 2],
      );
  return out as unknown as Mat3;
};
export const determinant = (m: Mat3): number =>
  m[0] * (m[4] * m[8] - m[5] * m[7]) -
  m[1] * (m[3] * m[8] - m[5] * m[6]) +
  m[2] * (m[3] * m[7] - m[4] * m[6]);
export const inverse = (m: Mat3): Mat3 => {
  const d = determinant(m);
  if (Math.abs(d) < 1e-14) throw new Error("Singular matrix");
  return [
    m[4] * m[8] - m[5] * m[7],
    m[2] * m[7] - m[1] * m[8],
    m[1] * m[5] - m[2] * m[4],
    m[5] * m[6] - m[3] * m[8],
    m[0] * m[8] - m[2] * m[6],
    m[2] * m[3] - m[0] * m[5],
    m[3] * m[7] - m[4] * m[6],
    m[1] * m[6] - m[0] * m[7],
    m[0] * m[4] - m[1] * m[3],
  ].map((x) => x / d) as unknown as Mat3;
};

export function createCell(
  a: number,
  b: number,
  c: number,
  alphaDeg: number,
  betaDeg: number,
  gammaDeg: number,
): UnitCell {
  if (
    ![a, b, c, alphaDeg, betaDeg, gammaDeg].every(Number.isFinite) ||
    a <= 0 ||
    b <= 0 ||
    c <= 0 ||
    alphaDeg <= 0 ||
    alphaDeg >= 180 ||
    betaDeg <= 0 ||
    betaDeg >= 180 ||
    gammaDeg <= 0 ||
    gammaDeg >= 180
  )
    throw new Error("Invalid unit-cell parameters");
  const [al, be, ga] = [alphaDeg, betaDeg, gammaDeg].map(
    (x) => (x * Math.PI) / 180,
  );
  const [ca, cb, cg] = [Math.cos(al), Math.cos(be), Math.cos(ga)];
  const sg = Math.sin(ga);
  let q = 1 + 2 * ca * cb * cg - ca * ca - cb * cb - cg * cg;
  if (q < 0 && q > -1e-12) q = 0;
  if (q < 0 || Math.abs(sg) < 1e-12)
    throw new Error("Impossible unit-cell geometry");
  const m: Mat3 = [
    a,
    b * cg,
    c * cb,
    0,
    b * sg,
    (c * (ca - cb * cg)) / sg,
    0,
    0,
    (c * Math.sqrt(q)) / sg,
  ];
  const volume = determinant(m);
  if (Math.abs(volume) < 1e-10) throw new Error("Singular unit cell");
  return {
    a,
    b,
    c,
    alphaDeg,
    betaDeg,
    gammaDeg,
    fractionalToCartesian: m,
    cartesianToFractional: inverse(m),
    metric: matMul(transpose(m), m),
    volume: Math.abs(volume),
  };
}

const gcd = (a: number, b: number): number => {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a || 1;
};
export function rational(value: string): Rational {
  const t = value.trim();
  if (t.includes("/")) {
    const [ns, ds] = t.split("/");
    const n = Number(ns),
      d = Number(ds);
    if (!Number.isInteger(n) || !Number.isInteger(d) || d === 0)
      throw new Error(`Invalid fraction ${value}`);
    const g = gcd(n, d);
    return { numerator: (d < 0 ? -n : n) / g, denominator: Math.abs(d) / g };
  }
  const n = Number(t);
  if (!Number.isFinite(n)) throw new Error(`Invalid number ${value}`);
  const match = t
    .toLowerCase()
    .match(/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e([+-]?\d+))?$/);
  if (!match) throw new Error(`Invalid number ${value}`);
  const exponent = Number(match[1] ?? 0);
  const decimals = (t.toLowerCase().split("e")[0].split(".")[1] ?? "").length;
  const scale = 10 ** Math.min(9, Math.max(0, decimals - exponent));
  const num = Math.round(n * scale),
    g = gcd(num, scale);
  return { numerator: num / g, denominator: scale / g };
}
export const rationalNumber = (r: Rational): number =>
  r.numerator / r.denominator;
export const wrap01 = (x: number): number => {
  const w = ((x % 1) + 1) % 1;
  return Math.abs(w - 1) < 1e-12 || Math.abs(w) < 1e-12 ? 0 : w;
};

export interface PeriodicDistanceResult {
  readonly distance: number;
  readonly latticeShift: Int3;
  readonly displacementCartesian: Vec3;
}
export function periodicDistance(
  a: Vec3,
  b: Vec3,
  cell: UnitCell,
): PeriodicDistanceResult {
  const df = sub(b, a);
  const initial: Int3 = [
    Math.round(df[0]),
    Math.round(df[1]),
    Math.round(df[2]),
  ];
  let bestShift = initial;
  let bestVec = matVec(cell.fractionalToCartesian, sub(df, initial));
  let best = norm(bestVec);
  const B = cell.cartesianToFractional;
  const rowNorms = [
    Math.hypot(B[0], B[1], B[2]),
    Math.hypot(B[3], B[4], B[5]),
    Math.hypot(B[6], B[7], B[8]),
  ];
  const ranges = rowNorms.map(
    (r, i) =>
      [
        Math.ceil(df[i] - best * r - 1e-12),
        Math.floor(df[i] + best * r + 1e-12),
      ] as const,
  );
  const candidates = ranges.reduce(
    (count, [minimum, maximum]) => count * (maximum - minimum + 1),
    1,
  );
  if (!Number.isSafeInteger(candidates) || candidates > 100_000)
    throw new Error(
      "Unit cell is too skewed for safe minimum-image calculations",
    );
  for (let i = ranges[0][0]; i <= ranges[0][1]; i++)
    for (let j = ranges[1][0]; j <= ranges[1][1]; j++)
      for (let k = ranges[2][0]; k <= ranges[2][1]; k++) {
        const shift: Int3 = [i, j, k];
        const v = matVec(cell.fractionalToCartesian, sub(df, shift));
        const d = norm(v);
        if (d < best - 1e-12) {
          best = d;
          bestShift = shift;
          bestVec = v;
        }
      }
  return {
    distance: best,
    latticeShift: bestShift,
    displacementCartesian: bestVec,
  };
}

export type MeasurementResult =
  | { readonly valid: true; readonly value: number }
  | { readonly valid: false; readonly reason: string };
export const distance = (a: Vec3, b: Vec3): MeasurementResult => ({
  valid: true,
  value: norm(sub(b, a)),
});
export function angle(a: Vec3, v: Vec3, c: Vec3): MeasurementResult {
  const x = sub(a, v),
    y = sub(c, v),
    nx = norm(x),
    ny = norm(y);
  if (nx < 1e-12 || ny < 1e-12)
    return { valid: false, reason: "Coincident points" };
  return {
    valid: true,
    value:
      (Math.acos(Math.max(-1, Math.min(1, dot(x, y) / (nx * ny)))) * 180) /
      Math.PI,
  };
}
export function torsion(a: Vec3, b: Vec3, c: Vec3, d: Vec3): MeasurementResult {
  const b1 = sub(b, a),
    b2 = sub(c, b),
    b3 = sub(d, c),
    n1 = cross(b1, b2),
    n2 = cross(b2, b3);
  if (norm(b2) < 1e-12 || norm(n1) < 1e-12 || norm(n2) < 1e-12)
    return { valid: false, reason: "Collinear or coincident points" };
  const x = dot(n1, n2),
    y = dot(cross(n1, n2), scale(b2, 1 / norm(b2)));
  let value = (Math.atan2(y, x) * 180) / Math.PI;
  if (value <= -180) value = 180;
  return { valid: true, value };
}
