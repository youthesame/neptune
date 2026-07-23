import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  angle,
  createCell,
  matVec,
  periodicDistance,
  rational,
  torsion,
} from "../../src/core/math";
describe("cell mathematics", () => {
  it("builds orthogonal and triclinic cells", () => {
    const c = createCell(10, 11, 12, 80, 91, 103);
    expect(c.volume).toBeGreaterThan(1000);
    const f = [0.2, 0.3, 0.4] as const;
    const round = matVec(
      c.cartesianToFractional,
      matVec(c.fractionalToCartesian, f),
    );
    expect(round).toEqual(
      expect.arrayContaining(f.map((x) => expect.closeTo(x, 10))),
    );
  });
  it("rejects impossible cells", () =>
    expect(() => createCell(1, 1, 1, 10, 10, 170)).toThrow());
  it("finds a boundary-crossing nearest image", () => {
    const c = createCell(10, 10, 10, 90, 90, 90);
    const r = periodicDistance([0.95, 0, 0], [0.05, 0, 0], c);
    expect(r.distance).toBeCloseTo(1);
    expect(r.latticeShift).toEqual([-1, 0, 0]);
  });
  it("parses scientific notation and bounds skewed-cell searches", () => {
    expect(rational("1e-1")).toEqual({ numerator: 1, denominator: 10 });
    const skewed = createCell(100, 100, 100, 90, 90, 0.000001);
    expect(() => periodicDistance([0, 0, 0], [0.5, 0.5, 0], skewed)).toThrow(
      /too skewed/,
    );
  });
  it("round trips random orthogonal cells", () =>
    fc.assert(
      fc.property(
        fc.double({ min: 1, max: 50, noNaN: true }),
        fc.double({ min: -5, max: 5, noNaN: true }),
        fc.double({ min: -5, max: 5, noNaN: true }),
        fc.double({ min: -5, max: 5, noNaN: true }),
        (a, x, y, z) => {
          const c = createCell(a, a + 1, a + 2, 90, 90, 90),
            f = [x, y, z] as const;
          const r = matVec(
            c.cartesianToFractional,
            matVec(c.fractionalToCartesian, f),
          );
          return r.every((v, i) => Math.abs(v - f[i]) < 1e-9);
        },
      ),
    ));
});
describe("measurements", () => {
  it("computes angle and signed torsion", () => {
    expect(angle([1, 0, 0], [0, 0, 0], [0, 1, 0])).toEqual({
      valid: true,
      value: 90,
    });
    const t = torsion([1, 0, 0], [0, 0, 0], [0, 1, 0], [0, 1, 1]);
    expect(t.valid && Math.abs(t.value)).toBeCloseTo(90);
  });
});
