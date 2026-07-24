import { describe, expect, it } from "vitest";
import { getCrystallographicView } from "../../src/core/camera";
import { createCell, dot, norm } from "../../src/core/math";

describe("crystallographic camera vectors", () => {
  it("uses direct vectors and reciprocal plane normals", () => {
    const cell = createCell(4, 5, 6, 80, 95, 105);
    for (const axis of ["a", "b", "c", "a*", "b*", "c*"] as const) {
      const first = getCrystallographicView(cell, axis);
      const second = getCrystallographicView(cell, axis);
      expect(first).toEqual(second);
      expect(norm(first.forward)).toBeCloseTo(1);
      expect(norm(first.up)).toBeCloseTo(1);
      expect(dot(first.forward, first.up)).toBeCloseTo(0, 12);
    }
    const a = getCrystallographicView(cell, "a").forward;
    expect(a[0]).toBeCloseTo(1);
    expect(a[1]).toBeCloseTo(0);
    expect(a[2]).toBeCloseTo(0);
    const aStar = getCrystallographicView(cell, "a*").forward;
    const b = [
      cell.fractionalToCartesian[1],
      cell.fractionalToCartesian[4],
      cell.fractionalToCartesian[7],
    ] as const;
    const c = [
      cell.fractionalToCartesian[2],
      cell.fractionalToCartesian[5],
      cell.fractionalToCartesian[8],
    ] as const;
    expect(dot(aStar, b)).toBeCloseTo(0, 12);
    expect(dot(aStar, c)).toBeCloseTo(0, 12);
  });
});
