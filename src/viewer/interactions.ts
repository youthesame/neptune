export interface CanvasPoint {
  readonly x: number;
  readonly y: number;
}

export type LeftDragAction =
  "rotate" | "rotate-plane" | "pan" | "lasso" | "zoom" | "noop";

export interface ModifierState {
  readonly shift: boolean;
  readonly meta: boolean;
  readonly alt: boolean;
  readonly ctrl: boolean;
}

export const routeLeftDrag = ({
  shift,
  meta,
  alt,
  ctrl,
}: ModifierState): LeftDragAction => {
  const count = Number(shift) + Number(meta) + Number(alt) + Number(ctrl);
  if (count > 1) return "noop";
  if (shift) return "rotate-plane";
  if (meta) return "pan";
  if (alt) return "lasso";
  if (ctrl) return "zoom";
  return "rotate";
};

export const polygonSignedArea = (points: readonly CanvasPoint[]): number => {
  let sum = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    sum += current.x * next.y - next.x * current.y;
  }
  return sum / 2;
};

export const isUsableLasso = (
  points: readonly CanvasPoint[],
  minimumArea = 9,
): boolean =>
  points.length >= 3 && Math.abs(polygonSignedArea(points)) >= minimumArea;

const pointOnSegment = (
  point: CanvasPoint,
  a: CanvasPoint,
  b: CanvasPoint,
): boolean => {
  const cross = (point.y - a.y) * (b.x - a.x) - (point.x - a.x) * (b.y - a.y);
  if (Math.abs(cross) > 1e-7) return false;
  const dot = (point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y);
  if (dot < 0) return false;
  const lengthSquared = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  return dot <= lengthSquared;
};

export const pointInPolygon = (
  point: CanvasPoint,
  polygon: readonly CanvasPoint[],
): boolean => {
  let inside = false;
  for (
    let current = 0, previous = polygon.length - 1;
    current < polygon.length;
    previous = current++
  ) {
    const a = polygon[previous];
    const b = polygon[current];
    if (pointOnSegment(point, a, b)) return true;
    const crosses =
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x;
    if (crosses) inside = !inside;
  }
  return inside;
};

export const exponentialZoomFactor = (
  deltaY: number,
  sensitivity = 0.01,
): number => Math.exp(deltaY * sensitivity);
