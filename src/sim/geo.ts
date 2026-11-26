export type LngLat = [number, number];

export const off = (c: LngLat, dx: number, dy: number): LngLat => [
  c[0] + dx / (111320 * Math.cos((c[1] * Math.PI) / 180)),
  c[1] + dy / 110540,
];

export function km(a: LngLat, b: LngLat): number {
  const R = 6371, t = Math.PI / 180;
  const dLa = (b[1] - a[1]) * t, dLo = (b[0] - a[0]) * t;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(a[1] * t) * Math.cos(b[1] * t) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Organic closed outline around a centre, used for flood extents. */
export function blob(c: LngLat, rx: number, ry: number, rot: number, scale: number, seed: number): LngLat[] {
  const pts: LngLat[] = [], r = rng(seed), s1 = r() * 6, s2 = r() * 6, s3 = r() * 6, ro = (rot * Math.PI) / 180;
  for (let i = 0; i <= 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const n = 1 + 0.16 * Math.sin(3 * a + s1) + 0.09 * Math.sin(5 * a + s2) + 0.05 * Math.sin(9 * a + s3);
    const x = Math.cos(a) * rx * n * scale, y = Math.sin(a) * ry * n * scale;
    pts.push(off(c, x * Math.cos(ro) - y * Math.sin(ro), x * Math.sin(ro) + y * Math.cos(ro)));
  }
  pts[pts.length - 1] = pts[0];
  return pts;
}

export function ellipse(c: LngLat, rx: number, ry: number, rot: number): LngLat[] {
  const pts: LngLat[] = [], ro = (rot * Math.PI) / 180;
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * Math.PI * 2, x = Math.cos(a) * rx, y = Math.sin(a) * ry;
    pts.push(off(c, x * Math.cos(ro) - y * Math.sin(ro), x * Math.sin(ro) + y * Math.cos(ro)));
  }
  return pts;
}

export const bez = (a: LngLat, k: LngLat, b: LngLat, u: number): LngLat => {
  const v = 1 - u;
  return [v * v * a[0] + 2 * v * u * k[0] + u * u * b[0], v * v * a[1] + 2 * v * u * k[1] + u * u * b[1]];
};

export function ctrlFor(a: LngLat, b: LngLat, seed: number): LngLat {
  const m: LngLat = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], dx = b[0] - a[0], dy = b[1] - a[1], s = (seed % 2 ? 1 : -1) * 0.16;
  return [m[0] - dy * s, m[1] + dx * s];
}

export function bezPath(a: LngLat, b: LngLat, seed: number): LngLat[] {
  const k = ctrlFor(a, b, seed), out: LngLat[] = [];
  for (let i = 0; i <= 32; i++) out.push(bez(a, k, b, i / 32));
  return out;
}

export function pointInPoly(p: LngLat, poly: LngLat[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function polyAreaKm2(poly: LngLat[]): number {
  if (poly.length < 3) return 0;
  const o = poly[0], kx = 111.32 * Math.cos((o[1] * Math.PI) / 180), ky = 110.54;
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    s += (a[0] - o[0]) * kx * ((b[1] - o[1]) * ky) - (b[0] - o[0]) * kx * ((a[1] - o[1]) * ky);
  }
  return Math.abs(s / 2);
}

export function bearing(a: LngLat, b: LngLat): number {
  const t = Math.PI / 180, y = Math.sin((b[0] - a[0]) * t) * Math.cos(b[1] * t);
  const x = Math.cos(a[1] * t) * Math.sin(b[1] * t) - Math.sin(a[1] * t) * Math.cos(b[1] * t) * Math.cos((b[0] - a[0]) * t);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Point and heading at a fraction (0..1) of a polyline's length. */
export function along(path: LngLat[], frac: number): { p: LngLat; heading: number } {
  if (path.length < 2) return { p: path[0], heading: 0 };
  const seg: number[] = [];
  let total = 0;
  for (let i = 1; i < path.length; i++) { const d = km(path[i - 1], path[i]); seg.push(d); total += d; }
  let target = Math.max(0, Math.min(1, frac)) * total;
  for (let i = 0; i < seg.length; i++) {
    if (target <= seg[i] || i === seg.length - 1) {
      const u = seg[i] ? Math.min(1, target / seg[i]) : 0, a = path[i], b = path[i + 1];
      return { p: [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u], heading: bearing(a, b) };
    }
    target -= seg[i];
  }
  return { p: path[path.length - 1], heading: 0 };
}

/** The part of a polyline still ahead of fraction `frac`, so a route line shrinks as a team moves along it. */
export function ahead(path: LngLat[], frac: number): LngLat[] {
  if (path.length < 2) return path;
  const seg: number[] = [];
  let total = 0;
  for (let i = 1; i < path.length; i++) { const d = km(path[i - 1], path[i]); seg.push(d); total += d; }
  let target = Math.max(0, Math.min(1, frac)) * total;
  for (let i = 0; i < seg.length; i++) {
    if (target <= seg[i] || i === seg.length - 1) {
      const u = seg[i] ? Math.min(1, target / seg[i]) : 0, a = path[i], b = path[i + 1];
      const out: LngLat[] = [[a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u], ...path.slice(i + 1)];
      return out.length > 1 ? out : [out[0], out[0]];
    }
    target -= seg[i];
  }
  return [path[path.length - 1], path[path.length - 1]];
}

export const centroid = (poly: LngLat[]): LngLat => {
  let x = 0, y = 0; poly.forEach(p => { x += p[0]; y += p[1]; });
  return [x / poly.length, y / poly.length];
};
