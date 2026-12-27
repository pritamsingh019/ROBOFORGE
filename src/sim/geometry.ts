import type { Vec2 } from './types';

export function boxPoly(center: Vec2, size: Vec2, yaw = 0): Vec2[] {
  const hx = size.x / 2;
  const hy = size.y / 2;
  return [
    { x: -hx, y: -hy },
    { x: hx, y: -hy },
    { x: hx, y: hy },
    { x: -hx, y: hy },
  ].map((p) => toWorld(p, center, yaw));
}

export function toWorld(p: Vec2, origin: Vec2, th: number): Vec2 {
  const c = Math.cos(th);
  const s = Math.sin(th);
  return { x: origin.x + p.x * c - p.y * s, y: origin.y + p.x * s + p.y * c };
}

export function toLocal(p: Vec2, origin: Vec2, th: number): Vec2 {
  const dx = p.x - origin.x;
  const dy = p.y - origin.y;
  const c = Math.cos(th);
  const s = Math.sin(th);
  return { x: dx * c + dy * s, y: -dx * s + dy * c };
}

export function edges(poly: Vec2[]): [Vec2, Vec2][] {
  return poly.map((a, i) => [a, poly[(i + 1) % poly.length]!]);
}

/** Distance along a unit ray to a convex polygon, or null if it misses. */
export function raycast(origin: Vec2, angle: number, poly: Vec2[]): number | null {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  let best: number | null = null;
  for (const [a, b] of edges(poly)) {
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const det = ex * dy - ey * dx;
    if (Math.abs(det) < 1e-12) continue;
    const ax = a.x - origin.x;
    const ay = a.y - origin.y;
    const dist = (ex * ay - ey * ax) / det;
    const along = (dx * ay - dy * ax) / det;
    if (dist >= 0 && along >= 0 && along <= 1 && (best === null || dist < best)) best = dist;
  }
  return best;
}

/** Separating-axis overlap test for two convex polygons. */
export function polysOverlap(p: Vec2[], q: Vec2[]): boolean {
  for (const poly of [p, q]) {
    for (const [a, b] of edges(poly)) {
      const nx = b.y - a.y;
      const ny = a.x - b.x;
      const [pMin, pMax] = project(p, nx, ny);
      const [qMin, qMax] = project(q, nx, ny);
      if (pMax <= qMin || qMax <= pMin) return false;
    }
  }
  return true;
}

function project(poly: Vec2[], nx: number, ny: number): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const v of poly) {
    const d = v.x * nx + v.y * ny;
    if (d < min) min = d;
    if (d > max) max = d;
  }
  return [min, max];
}

export function closestOnSegment(p: Vec2, a: Vec2, b: Vec2): Vec2 {
  const ex = b.x - a.x;
  const ey = b.y - a.y;
  const len2 = ex * ex + ey * ey;
  const u = len2 === 0 ? 0 : clamp(((p.x - a.x) * ex + (p.y - a.y) * ey) / len2, 0, 1);
  return { x: a.x + u * ex, y: a.y + u * ey };
}

export function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Closest approach of two disjoint convex polygons. `point` lies on `q`; when
 * two faces are parallel it is the middle of the facing stretch.
 */
export function polyGap(p: Vec2[], q: Vec2[]): { gap: number; point: Vec2 } {
  const pairs: { d: number; at: Vec2 }[] = [];
  for (const v of p) {
    for (const [a, b] of edges(q)) {
      const at = closestOnSegment(v, a, b);
      pairs.push({ d: dist(v, at), at });
    }
  }
  for (const v of q) {
    for (const [a, b] of edges(p)) pairs.push({ d: dist(v, closestOnSegment(v, a, b)), at: v });
  }
  const gap = pairs.reduce((min, x) => Math.min(min, x.d), Infinity);
  const touching = pairs.filter((x) => x.d - gap < 1e-6).map((x) => x.at);
  const xs = touching.map((v) => v.x);
  const ys = touching.map((v) => v.y);
  const mid = (v: number[]) => (Math.min(...v) + Math.max(...v)) / 2;
  return { gap, point: { x: mid(xs), y: mid(ys) } };
}

export function distToPolyline(p: Vec2, line: Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i < line.length - 1; i++) {
    best = Math.min(best, dist(p, closestOnSegment(p, line[i]!, line[i + 1]!)));
  }
  return best;
}

/** Andrew's monotone chain; counter-clockwise, without collinear points. */
export function convexHull(points: Vec2[]): Vec2[] {
  const sorted = points.toSorted((a, b) => a.x - b.x || a.y - b.y);
  const half = (list: Vec2[]) => {
    const out: Vec2[] = [];
    for (const p of list) {
      while (out.length >= 2) {
        const [a, b] = [out.at(-2)!, out.at(-1)!];
        if ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) > 1e-12) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.toReversed())];
}

const radii = new WeakMap<Vec2[], number>();

/** Largest distance from `center` to the outline; cached per polygon. */
export function boundingRadius(poly: Vec2[], center: Vec2): number {
  let r = radii.get(poly);
  if (r === undefined) {
    r = Math.max(...poly.map((p) => dist(p, center)));
    radii.set(poly, r);
  }
  return r;
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export const deg = (rad: number): number => (rad * 180) / Math.PI;
export const rad = (d: number): number => (d * Math.PI) / 180;
