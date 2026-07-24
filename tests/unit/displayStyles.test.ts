import { describe, expect, it } from "vitest";
import {
  axisRadius,
  crystallographicAxisSegments,
  effectiveAtomRadius,
  effectiveAtomStyle,
  highlightRadius,
  isClickDistance,
  planBondKinds,
  styleBondKind,
} from "../../src/core/displayStyles";
import type { AtomDisplayStyle } from "../../src/core/model";

const styles: AtomDisplayStyle[] = [
  "ball-and-stick",
  "stick",
  "space-filling",
  "wireframe",
  "atom-only",
];

describe("display styles", () => {
  it("resolves overrides before the global style and otherwise inherits", () => {
    expect(effectiveAtomStyle("a", "stick", { a: "wireframe" })).toBe(
      "wireframe",
    );
    expect(effectiveAtomStyle("b", "stick", { a: "wireframe" })).toBe("stick");
  });

  it("uses all five canonical radius rules", () => {
    const carbon = { element: "C" };
    expect(effectiveAtomRadius(carbon, "ball-and-stick")).toBeCloseTo(0.38);
    expect(effectiveAtomRadius(carbon, "stick")).toBe(0.18);
    expect(effectiveAtomRadius(carbon, "space-filling")).toBeCloseTo(1.7);
    expect(effectiveAtomRadius(carbon, "wireframe")).toBe(0.12);
    expect(effectiveAtomRadius(carbon, "atom-only")).toBeCloseTo(0.38);
  });

  it("plans the complete 25-pair endpoint-style bond matrix", () => {
    for (const a of styles) {
      for (const b of styles) {
        const planned = planBondKinds(a, b);
        const kindA = styleBondKind(a);
        const kindB = styleBondKind(b);
        if (!kindA && !kindB) expect(planned).toBeUndefined();
        else expect(planned).toEqual([kindA ?? kindB, kindB ?? kindA]);
      }
    }
  });

  it("supports mixed halves and lets no-bond endpoints inherit", () => {
    expect(planBondKinds("wireframe", "stick")).toEqual([
      "line",
      "stick-cylinder",
    ]);
    expect(planBondKinds("space-filling", "ball-and-stick")).toEqual([
      "ball-cylinder",
      "ball-cylinder",
    ]);
    expect(planBondKinds("atom-only", "wireframe")).toEqual(["line", "line"]);
    expect(planBondKinds("space-filling", "atom-only")).toBeUndefined();
  });

  it("builds full origin-to-column crystallographic axes", () => {
    expect(crystallographicAxisSegments([1, 2, 3, 4, 5, 6, 7, 8, 9])).toEqual([
      [
        [0, 0, 0],
        [1, 4, 7],
      ],
      [
        [0, 0, 0],
        [2, 5, 8],
      ],
      [
        [0, 0, 0],
        [3, 6, 9],
      ],
    ]);
    expect(axisRadius([1, 2, 3])).toBe(0.04);
    expect(axisRadius([5, 8, 9])).toBeCloseTo(0.06);
    expect(axisRadius([100, 120, 150])).toBe(0.09);
  });

  it("bounds highlight clearance and uses the exact click threshold", () => {
    for (const radius of [0.12, 0.18, 0.38, 1.7]) {
      const highlighted = highlightRadius(radius, "ball-and-stick");
      const clearance = highlighted - radius;
      expect(highlighted).toBeGreaterThan(radius);
      expect(clearance).toBeCloseTo(
        Math.min(0.16, Math.max(0.05, radius * 0.12)),
      );
    }
    expect(highlightRadius(0.18, "stick") - 0.18).toBeCloseTo(0.14);
    expect(isClickDistance(25)).toBe(true);
    expect(isClickDistance(25.0001)).toBe(false);
  });
});
