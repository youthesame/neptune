import { describe, expect, it } from "vitest";
import {
  exponentialZoomFactor,
  isUsableLasso,
  pointInPolygon,
  polygonSignedArea,
  routeLeftDrag,
} from "../../src/viewer/interactions";

const modifiers = (
  patch: Partial<Parameters<typeof routeLeftDrag>[0]> = {},
) => ({ shift: false, meta: false, alt: false, ctrl: false, ...patch });

describe("viewer interaction helpers", () => {
  it("routes exactly one pointerdown modifier and rejects combinations", () => {
    expect(routeLeftDrag(modifiers())).toBe("rotate");
    expect(routeLeftDrag(modifiers({ shift: true }))).toBe("rotate-plane");
    expect(routeLeftDrag(modifiers({ meta: true }))).toBe("pan");
    expect(routeLeftDrag(modifiers({ alt: true }))).toBe("lasso");
    expect(routeLeftDrag(modifiers({ ctrl: true }))).toBe("zoom");
    expect(routeLeftDrag(modifiers({ shift: true, alt: true }))).toBe("noop");
    expect(routeLeftDrag(modifiers({ meta: true, ctrl: true }))).toBe("noop");
  });

  it("computes orientation-independent polygon area and rejects tiny lassos", () => {
    const polygon = [
      { x: 0, y: 0 },
      { x: 8, y: 0 },
      { x: 4, y: 6 },
    ];
    expect(polygonSignedArea(polygon)).toBe(24);
    expect(polygonSignedArea([...polygon].reverse())).toBe(-24);
    expect(isUsableLasso(polygon)).toBe(true);
    expect(isUsableLasso(polygon.slice(0, 2))).toBe(false);
    expect(
      isUsableLasso([
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 0, y: 1 },
      ]),
    ).toBe(false);
  });

  it("selects concave polygon interiors and includes boundary points", () => {
    const concave = [
      { x: 0, y: 0 },
      { x: 8, y: 0 },
      { x: 8, y: 8 },
      { x: 4, y: 4 },
      { x: 0, y: 8 },
    ];
    expect(pointInPolygon({ x: 2, y: 2 }, concave)).toBe(true);
    expect(pointInPolygon({ x: 4, y: 6 }, concave)).toBe(false);
    expect(pointInPolygon({ x: 4, y: 4 }, concave)).toBe(true);
    expect(pointInPolygon({ x: 9, y: 2 }, concave)).toBe(false);
  });

  it("uses reciprocal exponential factors for continuous zoom", () => {
    expect(exponentialZoomFactor(0)).toBe(1);
    expect(exponentialZoomFactor(50)).toBeGreaterThan(1);
    expect(exponentialZoomFactor(50) * exponentialZoomFactor(-50)).toBeCloseTo(
      1,
    );
  });
});
