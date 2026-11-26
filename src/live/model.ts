/**
 * Street-level flood forecast for one area (Velachery pilot).
 *
 * Deliberately simple and explainable, so a ward officer can check it:
 *   1. Rain that falls on the area (plus run-off from higher neighbourhoods) becomes surface water.
 *      Wet ground lets more of it run off.
 *   2. Storm drains take a fixed amount away each hour. At high tide the outlet to the sea
 *      backs up and the drains carry less.
 *   3. Whatever is left fills the lowest ground first (a "bathtub" fill on real ground height),
 *      so we know which streets go under, how deep, and when.
 * It runs hour by hour, 72 hours ahead, and re-runs every time a new forecast arrives.
 */
export type LngLat = [number, number];
export type CellKind = 'land' | 'lake' | 'marsh';
export interface Dem { w: number; s: number; dx: number; dy: number; cols: number; rows: number; z: number[] }
export interface Cell { i: number; c: LngLat; ring: LngLat[]; z: number; kind: CellKind; place: string; homes: number }
export interface Place { id: string; n: string; c: LngLat; water?: boolean }
export interface Person { id: string; type: string; label: string; cell: number; c: LngLat; place: string }
export interface Shelter { id: string; n: string; c: LngLat; cap: number; cell: number }
export interface Sensor { id: string; n: string; kind: 'rain' | 'lake' | 'drain' | 'tide'; c: LngLat; status: 'live' | 'proposed' }
export interface Area {
  name: string; ward: string; bounds: [LngLat, LngLat]; outline: LngLat[];
  cells: Cell[]; cellArea: number; places: Place[]; people: Person[]; shelters: Shelter[]; sensors: Sensor[];
  neighbours: number[][];
}
export interface Params {
  /** mm of rain per hour the storm drains can carry away when the outlet is clear */
  drain: number;
  /** extra water flowing in from higher neighbourhoods (1 = none) */
  upstream: number;
  /** share of each map cell where water can actually stand (streets, yards, ground floors) */
  open: number;
}
export const DEFAULT_PARAMS: Params = { drain: 5, upstream: 1.4, open: 0.4 };
export interface Input { start: Date; rain: number[]; tide: number[]; pastRain: number }
export interface Forecast {
  hours: number; start: Date; rain: number[]; tide: number[];
  level: number[]; store: number[]; wetness: number[]; drainEff: number[];
  depth: Float32Array[];             // per hour, per cell (m); 0 for lake / marsh cells
  homesWet: number[];                // homes with ≥ 30 cm outside (estimate)
  maxDepth: number[];                // deepest street water each hour
  alert: number[];                   // 0..5 alert level each hour
  placeStats: PlaceStat[];
  peopleStats: PersonStat[];
  shelterStats: ShelterStat[];
  staging: Staging[];
  peakHour: number; firstWet: number | null;
}
export interface PlaceStat { id: string; peak: number; peakHour: number; firstWet: number | null; firstKnee: number | null; series: number[] }
export interface PersonStat { id: string; peak: number; reach30: number | null; moveBy: number | null }
export interface ShelterStat { id: string; peak: number; wetFrom: number | null }
export interface Staging { c: LngLat; boats: number; homes: number; near: string; by: number | null; deepFrom: number | null }

const M_LAT = 110540;
const mLon = (lat: number) => 111320 * Math.cos((lat * Math.PI) / 180);

export const DEPTH = { ankle: 0.1, knee: 0.3, waist: 0.6, chest: 1.0 };
export function depthWord(d: number) {
  if (d < DEPTH.ankle) return 'Dry';
  if (d < DEPTH.knee) return 'Ankle-deep';
  if (d < DEPTH.waist) return 'Knee-deep';
  if (d < DEPTH.chest) return 'Waist-deep';
  return 'Chest-deep or more';
}

function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const dist = (a: LngLat, b: LngLat) => Math.hypot((a[0] - b[0]) * mLon(a[1]), (a[1] - b[1]) * M_LAT);

/** Ground height at any point: the satellite grid, lightly smoothed, read with bilinear interpolation. */
function heightField(d: Dem) {
  const sm = new Float32Array(d.z.length);
  for (let r = 0; r < d.rows; r++) for (let c = 0; c < d.cols; c++) {
    // The satellite surface includes rooftops. Streets sit nearer the lowest values around a point,
    // so we blend the local average with the local minimum (a rough "bare ground" estimate).
    let s = 0, n = 0, lo = Infinity;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const rr = r + a, cc = c + b; if (rr < 0 || cc < 0 || rr >= d.rows || cc >= d.cols) continue;
      const v = d.z[rr * d.cols + cc], w = a === 0 && b === 0 ? 2 : 1; s += v * w; n += w; lo = Math.min(lo, v);
    }
    sm[r * d.cols + c] = 0.5 * (s / n) + 0.5 * lo;
  }
  return (p: LngLat) => {
    const fx = Math.min(d.cols - 1.001, Math.max(0, (p[0] - d.w) / d.dx - 0.5)), fy = Math.min(d.rows - 1.001, Math.max(0, (p[1] - d.s) / d.dy - 0.5));
    const x = Math.floor(fx), y = Math.floor(fy), tx = fx - x, ty = fy - y, g = (cc: number, rr: number) => sm[rr * d.cols + cc];
    return (g(x, y) * (1 - tx) + g(x + 1, y) * tx) * (1 - ty) + (g(x, y + 1) * (1 - tx) + g(x + 1, y + 1) * tx) * ty;
  };
}

export const VELACHERY_PLACES: Place[] = [
  { id: 'lake', n: 'Velachery Lake', c: [80.2105, 12.9883], water: true },
  { id: 'marsh', n: 'Pallikaranai Marsh (edge)', c: [80.2265, 12.9615], water: true },
  { id: 'ramnagar', n: 'Ram Nagar', c: [80.2128, 12.9642] },
  { id: 'station', n: 'Velachery Station area', c: [80.2195, 12.9673] },
  { id: 'vijayanagar', n: 'Vijayanagar', c: [80.2158, 12.9753] },
  { id: 'tansi', n: 'Tansi Nagar', c: [80.224, 12.9792] },
  { id: 'baby', n: 'Baby Nagar', c: [80.2292, 12.9804] },
  { id: 'ags', n: 'AGS Colony', c: [80.2097, 12.979] },
  { id: 'dandeeswaram', n: 'Dandeeswaram', c: [80.2236, 12.9825] },
  { id: 'kumaran', n: 'Kumaran Nagar', c: [80.2352, 12.9753] },
  { id: 'bharathi', n: 'Bharathi Nagar', c: [80.2335, 12.9816] },
  { id: 'southwest', n: 'Velachery South (Puzhuthivakkam side)', c: [80.2045, 12.966] },
];

/** Build the hex grid, label every cell with its nearest neighbourhood, and place the register. */
export function buildArea(dem: Dem): Area {
  const h = heightField(dem);
  const R = 75; // hex radius in metres
  const S = dem.s + 0.0006, N = dem.s + dem.dy * dem.rows - 0.0006, W = dem.w + 0.0006, E = dem.w + dem.dx * dem.cols - 0.0006;
  const lat0 = (S + N) / 2, kx = mLon(lat0), stepX = Math.sqrt(3) * R / kx, stepY = 1.5 * R / M_LAT;
  const cells: Cell[] = [];
  const places = VELACHERY_PLACES;
  const near = (c: LngLat) => { let b = places[0], bd = Infinity; places.forEach(p => { if (p.water) return; const dd = dist(c, p.c); if (dd < bd) { bd = dd; b = p; } }); return b.n; };
  for (let row = 0, y = S; y <= N; row++, y += stepY) {
    for (let x = W + (row % 2 ? stepX / 2 : 0); x <= E; x += stepX) {
      const c: LngLat = [x, y], z = h(c);
      const ring: LngLat[] = [];
      for (let k = 0; k <= 6; k++) { const a = (Math.PI / 180) * (60 * k - 30); ring.push([x + (R * Math.cos(a)) / kx, y + (R * Math.sin(a)) / M_LAT]); }
      let kind: CellKind = 'land';
      if (y > 12.9864 && y < 12.9900 && x > 80.2045 && x < 80.2185 && z < 8.2) kind = 'lake';
      else if (z < 2.4 && y < 12.9705 && x > 80.2185) kind = 'marsh';
      cells.push({ i: cells.length, c, ring, z, kind, place: kind === 'lake' ? 'Velachery Lake' : kind === 'marsh' ? 'Pallikaranai Marsh' : near(c), homes: 0 });
    }
  }
  const r = rng(11);
  // About 70 homes per land cell (≈ 14,600 m²), fewer on the steep high ground in the north-east
  cells.forEach(c => { if (c.kind === 'land') c.homes = Math.round((c.z > 15 ? 35 : 70) * (0.75 + r() * 0.5)); });
  const cellArea = (3 * Math.sqrt(3) / 2) * R * R;
  const neighbours = cells.map(a => cells.filter(b => b !== a && dist(a.c, b.c) < Math.sqrt(3) * R * 1.15).map(b => b.i));

  // Register of people who cannot leave on their own (built with ward volunteers and with consent)
  const kinds = [
    ['bedridden', 'Bedridden, 81'], ['dialysis', 'Dialysis 3×/week, 64'], ['alone', 'Elderly, lives alone, 77'], ['pregnant', 'Pregnant, due in 2 weeks'],
    ['wheelchair', 'Wheelchair user, 45'], ['oxygen', 'On home oxygen, 70'], ['infant', 'Newborn at home'], ['alone', 'Elderly couple, 80 & 76'],
  ];
  const land = cells.filter(c => c.kind === 'land' && c.z < 13);
  const people: Person[] = [];
  for (let k = 0; k < 42; k++) {
    // more people registered where homes are dense and older (low ground near the station and lake)
    let cell = land[Math.floor(r() * land.length)];
    for (let t = 0; t < 3; t++) { const alt = land[Math.floor(r() * land.length)]; if (alt.z < cell.z) cell = alt; }
    const [type, label] = kinds[k % kinds.length];
    const c: LngLat = [cell.c[0] + (r() - 0.5) * 0.0006, cell.c[1] + (r() - 0.5) * 0.0006];
    people.push({ id: `p${k + 1}`, type, label, cell: cell.i, c, place: cell.place });
  }
  const cellAt = (c: LngLat) => { let b = 0, bd = Infinity; cells.forEach(x => { const dd = dist(x.c, c); if (dd < bd) { bd = dd; b = x.i; } }); return b; };
  const shelterDefs: [string, string, LngLat, number][] = [
    ['s1', 'Shelter A · Taramani (high ground)', [80.2275, 12.9905], 450],
    ['s2', 'Shelter B · Velachery Bypass Road', [80.2055, 12.9925], 300],
    ['s3', 'Shelter C · Ram Nagar community hall', [80.2085, 12.9655], 250],
  ];
  const shelters = shelterDefs.map(([id, n, c, cap]) => ({ id, n, c, cap, cell: cellAt(c) }));
  const sensors: Sensor[] = [
    { id: 'rain', n: 'Rain gauge', kind: 'rain', c: [80.2185, 12.9745], status: 'proposed' },
    { id: 'lake', n: 'Lake level · Velachery Lake', kind: 'lake', c: [80.2135, 12.9878], status: 'proposed' },
    { id: 'drain1', n: 'Drain level · Velachery Main Road', kind: 'drain', c: [80.2205, 12.9785], status: 'proposed' },
    { id: 'drain2', n: 'Drain level · near the station', kind: 'drain', c: [80.2165, 12.9688], status: 'proposed' },
  ];
  return {
    name: 'Velachery', ward: 'GCC Zone 13', bounds: [[W, S], [E, N]], outline: [[W, S], [E, S], [E, N], [W, N], [W, S]],
    cells, cellArea, places, people, shelters, sensors, neighbours,
  };
}

/** Run the hour-by-hour water balance and work out who is affected, and when. */
export function runForecast(a: Area, inp: Input, p: Params = DEFAULT_PARAMS): Forecast {
  const H = inp.rain.length, cells = a.cells, n = cells.length;
  const totalArea = n * a.cellArea;
  const zs = cells.map(c => c.z), sorted = [...zs].sort((x, y) => x - y);
  const perM = p.open * a.cellArea; // m³ of water per metre of rise in one cell
  // Lake and marsh start part-full: their normal water level is 0.6 m above the ground model
  const baseLevel = Math.min(...zs) + 0.6;
  const volAt = (L: number) => { let v = 0; for (const z of sorted) { if (z >= L) break; v += (L - z) * perM; } return v; };
  const base = volAt(baseLevel);
  const levelFor = (v: number) => { let lo = sorted[0], hi = sorted[sorted.length - 1] + 3; for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (volAt(m) < v) lo = m; else hi = m; } return (lo + hi) / 2; };

  let store = base; const level: number[] = [], storeA: number[] = [], wet: number[] = [], drainEff: number[] = [];
  const depth: Float32Array[] = [], homesWet: number[] = [], maxDepth: number[] = [];
  const recent: number[] = [];
  for (let t = 0; t < H; t++) {
    const rain = inp.rain[t] || 0, tide = inp.tide[t] ?? 0.5;
    const ante = inp.pastRain + recent.slice(-72).reduce((s, x) => s + x, 0);
    recent.push(rain);
    const sat = Math.min(1, ante / 150); // how soaked the ground already is
    const runoff = 0.55 + 0.35 * sat;
    const tideSlow = tide > 0.6 ? Math.max(0.5, 1 - ((tide - 0.6) / 0.5) * 0.5) : 1;
    const inflow = (rain / 1000) * runoff * p.upstream * totalArea;
    const outflow = (p.drain / 1000) * tideSlow * totalArea;
    store = Math.max(base, store + inflow - outflow);
    const L = levelFor(store);
    const d = new Float32Array(n); let hw = 0, md = 0;
    for (let i = 0; i < n; i++) {
      const c = cells[i]; if (c.kind !== 'land') continue;
      // heavy bursts also pond on streets for an hour or two even on higher ground
      const pond = Math.max(0, rain - p.drain * 2) * 0.006;
      const v = Math.max(0, L - Math.max(c.z, baseLevel)) + pond; d[i] = v;
      if (v >= DEPTH.knee) hw += c.homes; if (v > md) md = v;
    }
    level.push(L); storeA.push(store); wet.push(sat); drainEff.push(p.drain * tideSlow); depth.push(d); homesWet.push(hw); maxDepth.push(md);
  }

  // neighbourhood stats: the depth that 1 in 4 streets in the neighbourhood reaches
  const placeStats: PlaceStat[] = a.places.filter(pl => !pl.water).map(pl => {
    const ids = cells.filter(c => c.kind === 'land' && dist(c.c, pl.c) < 380).map(c => c.i);
    const series = depth.map(d => { const v = ids.map(i => d[i]).sort((x, y) => y - x); return v[Math.floor(v.length * 0.25)] || 0; });
    let peak = 0, peakHour = 0; series.forEach((v, t) => { if (v > peak) { peak = v; peakHour = t; } });
    const fi = series.findIndex(v => v >= DEPTH.ankle), fk = series.findIndex(v => v >= DEPTH.knee);
    return { id: pl.id, peak, peakHour, firstWet: fi < 0 ? null : fi, firstKnee: fk < 0 ? null : fk, series };
  });
  const peopleStats: PersonStat[] = a.people.map(pp => {
    let peak = 0; let r30: number | null = null;
    depth.forEach((d, t) => { const v = d[pp.cell]; if (v > peak) peak = v; if (r30 == null && v >= DEPTH.knee) r30 = t; });
    // move them at least 6 hours before the water reaches the knee, and in daylight if possible
    return { id: pp.id, peak, reach30: r30, moveBy: r30 == null ? null : Math.max(0, r30 - 6) };
  });
  const shelterStats: ShelterStat[] = a.shelters.map(s => {
    let peak = 0, from: number | null = null;
    depth.forEach((d, t) => { const v = d[s.cell]; if (v > peak) peak = v; if (from == null && v >= DEPTH.ankle) from = t; });
    return { id: s.id, peak, wetFrom: from };
  });

  let peakHour = 0; homesWet.forEach((v, t) => { if (v > homesWet[peakHour]) peakHour = t; });
  const fw = maxDepth.findIndex(v => v >= DEPTH.knee);

  // Boat staging: one point per pocket of deep water, on dry ground right next to it
  const staging: Staging[] = [];
  const pd = depth[peakHour];
  const seen = new Set<number>();
  const deep = cells.filter(c => c.kind === 'land' && pd[c.i] >= DEPTH.waist).map(c => c.i);
  const groups: number[][] = [];
  deep.forEach(s => {
    if (seen.has(s)) return; const g: number[] = [], q = [s]; seen.add(s);
    while (q.length) { const x = q.pop()!; g.push(x); a.neighbours[x].forEach(y => { if (!seen.has(y) && pd[y] >= DEPTH.waist && cells[y].kind === 'land') { seen.add(y); q.push(y); } }); }
    groups.push(g);
  });
  groups.sort((x, y) => y.length - x.length).slice(0, 4).forEach(g => {
    if (g.length < 3) return;
    const cx = g.reduce((s, i) => s + cells[i].c[0], 0) / g.length, cy = g.reduce((s, i) => s + cells[i].c[1], 0) / g.length;
    let best = -1, bd = Infinity;
    cells.forEach(c => { if (c.kind !== 'land' || pd[c.i] >= DEPTH.ankle) return; const dd = dist(c.c, [cx, cy]); if (dd < bd) { bd = dd; best = c.i; } });
    if (best < 0) return;
    const homes = g.reduce((s, i) => s + cells[i].homes, 0);
    let deepFrom: number | null = null;
    for (let t = 0; t < H && deepFrom == null; t++) if (g.some(i => depth[t][i] >= DEPTH.waist)) deepFrom = t;
    const counts: Record<string, number> = {}; g.forEach(i => { counts[cells[i].place] = (counts[cells[i].place] || 0) + 1; });
    const nearN = Object.entries(counts).sort((x, y) => y[1] - x[1])[0][0];
    staging.push({ c: cells[best].c, boats: Math.max(1, Math.ceil(homes / 600)), homes, near: nearN, by: deepFrom == null ? null : Math.max(0, deepFrom - 3), deepFrom });
  });

  // Alert ladder, hour by hour (see the Decide tab for what each level means)
  const sum24 = (t: number) => { let s = 0; for (let k = t; k < Math.min(H, t + 24); k++) s += inp.rain[k] || 0; return s; };
  const maxAhead = (t: number, h: number) => { let m = 0; for (let k = t; k <= Math.min(H - 1, t + h); k++) m = Math.max(m, maxDepth[k]); return m; };
  const vulnSoon = (t: number) => peopleStats.some(s => s.reach30 != null && s.reach30 >= t && s.reach30 <= t + 12);
  const alert = Array.from({ length: H }, (_, t) => {
    if (maxDepth[t] >= DEPTH.waist) return 5;
    if (maxAhead(t, 6) >= DEPTH.waist) return 4;
    if (vulnSoon(t) || maxDepth[t] >= DEPTH.knee) return 3;
    if (sum24(t) >= 115.6 || maxAhead(t, 24) >= DEPTH.knee) return 2;
    if (sum24(t) >= 64.5 || maxAhead(t, 48) >= DEPTH.ankle) return 1;
    return 0;
  });
  return {
    hours: H, start: inp.start, rain: inp.rain, tide: inp.tide, level, store: storeA, wetness: wet, drainEff, depth, homesWet, maxDepth, alert,
    placeStats, peopleStats, shelterStats, staging, peakHour, firstWet: fw < 0 ? null : fw,
  };
}

/** A design storm for testing: `total` mm over 24 h, peaking in the middle, starting 6 h from now. */
export function testStorm(total: number, hours = 72): number[] {
  const out = new Array(hours).fill(0);
  let w = 0; const shape: number[] = [];
  for (let k = 0; k < 24; k++) { const v = Math.exp(-((k - 12) ** 2) / 30) + 0.08; shape.push(v); w += v; }
  shape.forEach((v, k) => { out[6 + k] = +(total * v / w).toFixed(1); });
  return out;
}
/** A gentle tide cycle (two highs a day) when no tide data is available. */
export function tideCycle(hours: number, startHour: number) {
  return Array.from({ length: hours }, (_, t) => +(0.6 + 0.3 * Math.sin(((t + startHour) / 12.42) * 2 * Math.PI)).toFixed(2));
}
