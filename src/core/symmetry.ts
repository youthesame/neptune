import type {
  Mat3,
  Rational,
  SymmetryOperation,
  UnitCell,
  Vec3,
} from "./model";
import {
  determinant,
  matMul,
  matVec,
  rational,
  rationalNumber,
  transpose,
  wrap01,
} from "./math";

interface Linear {
  coeff: [number, number, number];
  constant: Rational;
}
const addR = (a: Rational, b: Rational): Rational => {
  const n = a.numerator * b.denominator + b.numerator * a.denominator,
    d = a.denominator * b.denominator;
  return rational(`${n}/${d}`);
};
const negR = (a: Rational): Rational => ({
  numerator: -a.numerator,
  denominator: a.denominator,
});
function parseExpression(input: string): Linear {
  const s = input.replace(/\s+/g, "");
  if (!s) throw new Error("Empty coordinate expression");
  const terms = s.match(/[+-]?[^+-]+/g);
  if (!terms) throw new Error(`Invalid expression ${input}`);
  const out: Linear = {
    coeff: [0, 0, 0],
    constant: { numerator: 0, denominator: 1 },
  };
  for (const raw of terms) {
    const sign = raw.startsWith("-") ? -1 : 1;
    const term = raw.replace(/^[+-]/, "");
    const variable = term.toLowerCase().match(/^([xyz])$/);
    if (variable) {
      out.coeff["xyz".indexOf(variable[1])] += sign;
      continue;
    }
    if (/[xyz]/i.test(term))
      throw new Error(`Nonlinear or invalid term ${term}`);
    const r = rational(term);
    out.constant = addR(out.constant, sign < 0 ? negR(r) : r);
  }
  return out;
}
export function parseSymmetryOperation(
  expression: string,
  id = 0,
  cell?: UnitCell,
): SymmetryOperation {
  const parts = expression.split(",");
  if (parts.length !== 3)
    throw new Error("Symmetry operation must contain three components");
  const parsed = parts.map(parseExpression);
  const rotation = parsed.flatMap((p) => p.coeff) as unknown as Mat3;
  const det = determinant(rotation);
  if (Math.abs(Math.abs(det) - 1) > 1e-8)
    throw new Error("Rotation determinant must be +1 or -1");
  if (cell) {
    const transformed = matMul(
      transpose(rotation),
      matMul(cell.metric, rotation),
    );
    const error = Math.max(
      ...transformed.map((x, i) => Math.abs(x - cell.metric[i])),
    );
    if (error > 1e-5 * Math.max(1, ...cell.metric.map(Math.abs)))
      throw new Error("Operation does not preserve the unit-cell metric");
  }
  return {
    id,
    sourceOrdinal: id + 1,
    sourceOrdinalAliases: [id + 1],
    rotation,
    translation: parsed.map(
      (p) => p.constant,
    ) as unknown as SymmetryOperation["translation"],
    sourceExpression: expression.trim(),
  };
}
export const isIdentityOperation = (operation: SymmetryOperation): boolean =>
  operation.rotation.every(
    (value, index) => value === (index % 4 === 0 ? 1 : 0),
  ) &&
  operation.translation.every(
    (value) => value.numerator % value.denominator === 0,
  );

export function resolveSymmetryOperation(
  operations: readonly SymmetryOperation[],
  sourceOrdinal?: number,
): SymmetryOperation | undefined {
  return sourceOrdinal === undefined
    ? operations.find(isIdentityOperation)
    : operations.find(
        (operation) =>
          operation.sourceOrdinal === sourceOrdinal ||
          operation.sourceOrdinalAliases.includes(sourceOrdinal),
      );
}

export const applySymmetry = (op: SymmetryOperation, f: Vec3): Vec3 => {
  const r = matVec(op.rotation, f);
  return [
    r[0] + rationalNumber(op.translation[0]),
    r[1] + rationalNumber(op.translation[1]),
    r[2] + rationalNumber(op.translation[2]),
  ];
};
export const wrapFractional = (f: Vec3): Vec3 => [
  wrap01(f[0]),
  wrap01(f[1]),
  wrap01(f[2]),
];
export function deduplicateOperations(
  ops: readonly SymmetryOperation[],
): SymmetryOperation[] {
  const byKey = new Map<string, SymmetryOperation>();
  const keyFor = (op: SymmetryOperation) =>
    `${op.rotation.join(",")}|${op.translation
      .map((r) => ((rationalNumber(r) % 1) + 1) % 1)
      .map((v) => v.toFixed(9))
      .join(",")}`;
  for (const op of ops) {
    const key = keyFor(op);
    const existing = byKey.get(key);
    if (!existing) byKey.set(key, op);
    else
      byKey.set(key, {
        ...existing,
        sourceOrdinalAliases: [
          ...new Set([
            ...existing.sourceOrdinalAliases,
            ...op.sourceOrdinalAliases,
          ]),
        ].sort((a, b) => a - b),
      });
  }
  const identity = {
    ...parseSymmetryOperation("x,y,z"),
    sourceOrdinal: 0,
    sourceOrdinalAliases: [],
  };
  if (!byKey.has(keyFor(identity))) byKey.set(keyFor(identity), identity);
  return [...byKey.values()]
    .sort((a, b) => a.sourceOrdinal - b.sourceOrdinal)
    .map((operation, id) => ({ ...operation, id }));
}
