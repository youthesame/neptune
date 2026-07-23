import { describe, expect, it } from "vitest";
import { createCell } from "../../src/core/math";
import {
  applySymmetry,
  deduplicateOperations,
  parseSymmetryOperation,
} from "../../src/core/symmetry";
describe("symmetry", () => {
  it("parses fractions, mixed variables, and uppercase", () => {
    const op = parseSymmetryOperation("-X + Y + 1/2, x, Z + .25");
    expect(applySymmetry(op, [0.1, 0.2, 0.3])).toEqual(
      expect.arrayContaining(
        [0.6, 0.1, 0.55].map((x) => expect.closeTo(x, 10)),
      ),
    );
  });
  it("rejects nonlinear expressions", () =>
    expect(() => parseSymmetryOperation("x*y,y,z")).toThrow());
  it("deduplicates integer translations", () => {
    const ops = deduplicateOperations([
      parseSymmetryOperation("x,y,z"),
      parseSymmetryOperation("x+1,y,z"),
    ]);
    expect(ops).toHaveLength(1);
  });
  it("rejects a metric-incompatible operation", () =>
    expect(() =>
      parseSymmetryOperation("y,x,z", 0, createCell(3, 4, 5, 90, 90, 90)),
    ).toThrow());
});
