import { LngLat, along, bezPath, centroid, ellipse, km, off, pointInPoly, rng } from './geo';
import { Category, DEPTH_RANK, Depth, locTokens, scoreOf, senderId, strongOverlap, triage } from './triage';
import { CampDef, Ev, SCENARIOS, Scenario, SiteDef, TeamType, ZoneDef } from './scenarios';

export type IncStatus = 'new' | 'assigned' | 'onscene' | 'rescued' | 'closed';
export interface Msg { t: number; ch: string; from: string; text: string; lang: string; why: string | null }
export interface Incident {
  id: string; ref: string; c: LngLat; zone: string | null; addr: string | null;
  flags: Set<string>; depth: Depth; people: number | null; cat: Category; msgs: Msg[];
  status: IncStatus; t0: number; last: number; assignedAt: number | null; arrivedAt: number | null; closedAt: number | null;
  team: string | null; bump: number; flashAt: number; checkAt: number | null; key: string | null; eta: number | null; hh: number;
  senders: Set<string>; tokens: Set<string>; shelter: string | null;
}
export interface Civic { ref: string; zone: string | null; text: string; t: number; ch: string; from: string; c: LngLat }
export type TeamState = 'away' | 'idle' | 'out' | 'scene' | 'drop';
export interface Trip { kind: 'out' | 'drop' | 'stage'; from: LngLat; to: LngLat; start: number; dur: number; camp?: string; people?: number; path: LngLat[]; road: boolean }
export interface Team { id: string; crew: string; type: TeamType; pos: LngLat; st: TeamState; arrive: number; trip: Trip | null; inc: string | null; sceneUntil: number; heading: number; lastFix: number; darkUntil: number; darkPos: LngLat | null }
export interface Zone { def: ZoneDef; s: 'clear' | 'watch' | 'flood' | 'recede'; d: Depth; floodAt: number | null; recedeAt: number | null; checkinAt: number | null; silent: boolean; patrolAt: number | null; patrolInc: string | null; restoredAt: number | null; lastMsg: number | null; first: number; count: number }
export interface Site extends SiteDef { st: 'none' | 'open' | 'ack' | 'handled'; openedAt: number | null; by: string | null; note: string | null }
export interface Camp extends CampDef { open: boolean; occ: number }
export type ActKind = 'zone' | 'site' | 'silent' | 'merge' | 'ok' | 'note' | 'action' | 'case';
export interface Activity { id: string; t: number; kind: ActKind; title: string; body: string; ref?: { type: 'incident' | 'zone' | 'site' | 'team'; id: string } }
export interface Toast { id: number; tone: 'critical' | 'info' | 'success'; title: string; body: string; ref?: Activity['ref']; undo?: () => void }
export interface Flight { from: LngLat; to: LngLat; at: number; ch: string }
export type GapKind = 'silent' | 'vulnerable' | 'site' | 'case' | 'desert' | 'team' | 'underreport' | 'nocheckin' | 'feed' | 'shelter' | 'unregistered';
export interface GapAction { label: string; run: () => void }
export interface Gap { id: string; kind: GapKind; sev: number; title: string; detail: string; where: LngLat | null; area?: LngLat[]; ref?: Activity['ref']; since: number | null; action?: GapAction; alt?: GapAction }

/** Household status codes used by the map: 0 no check-in yet, 1 not reached, 2 safe, 3 needs help, 4 rescued, 5 silent zone */
export const HH = { UNKNOWN: 0, UNREACHED: 1, SAFE: 2, NEED: 3, RESCUED: 4, SILENT: 5 } as const;
export const VUL_TYPES = ['Oxygen-dependent', 'On dialysis', 'Bedridden', 'Pregnant', 'Aged 80+', 'Wheelchair user'];
const SPEED: Record<TeamType, number> = { boat: 14, tractor: 14, ambulance: 28, foot: 4 };
export const TEAM_LABEL: Record<TeamType, string> = { boat: 'Boat', tractor: 'Tractor', ambulance: 'Ambulance', foot: 'Foot team' };

class Sim {
  sc!: Scenario; events: Ev[] = [];
  m = 0; tf = 0; ei = 0; playing = false; speed = 3; autoDispatch: 'all' | 'urgent' | 'off' = 'all';
  zones: Record<string, Zone> = {}; zoneList: Zone[] = [];
  incidents: Incident[] = []; byKey: Record<string, Incident> = {}; refN = 1001;
  teams: Team[] = []; sites: Site[] = []; camps: Camp[] = []; activity: Activity[] = [];
  rain = 0; ended = false; version = 0;
  toasts: Toast[] = []; toastN = 0; flights: Flight[] = [];
  history: { m: number; pct: number; open: number; people: number; rain: number }[] = [];
  citizenN = 0;
  civic: Civic[] = []; civicN = 301; dupes = 0; zoneWords = new Set<string>();
  feedDown: { ch: string; from: number; until: number } | null = null; feedQueue: any[] = []; lastByCh: Record<string, number> = {};
  private gapCache: { v: number; list: Gap[] } | null = null;
  hx = new Float64Array(0); hy = new Float64Array(0); hz = new Uint16Array(0); r1 = new Float32Array(0); r2 = new Float32Array(0);
  vul = new Int8Array(0); hinc = new Int32Array(0); ping = new Float32Array(0); hhN = 0;
  private listeners = new Set<() => void>();
  private routeCache = new Map<string, LngLat[]>();
  /** false while a seek replays history, so the map does not play effects for old events */
  animate = false;
  /** bumps on every seek so the map can tell a jump from normal play */
  seekN = 0;

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getVersion = () => this.version;
  emit() { this.version++; this.listeners.forEach(f => f()); }

  /* ---------- lifecycle ---------- */
  load(id: string) {
    this.sc = SCENARIOS.find(s => s.id === id) || SCENARIOS[0];
    if (this.sc.sandbox) { const d = new Date(); d.setSeconds(0, 0); this.sc = { ...this.sc, start: d }; }
    this.events = this.buildEvents();
    this.buildHouseholds();
    this.seek(0);
  }
  private reset() {
    const sc = this.sc;
    this.m = 0; this.tf = 0; this.ei = 0; this.ended = false; this.rain = 0;
    this.incidents = []; this.byKey = {}; this.refN = 1001; this.activity = []; this.flights = []; this.history = [];
    this.feedDown = null; this.feedQueue = []; this.lastByCh = {}; this.gapCache = null;
    this.civic = []; this.civicN = 301; this.dupes = 0;
    this.zoneWords = new Set(sc.zones.flatMap(z => z.n.toLowerCase().replace(/\./g, '').split(/\s+/)).filter(w => !/^(nagar|road|street|t|east)$/.test(w)));
    let first = 0;
    this.zones = {}; this.zoneList = [];
    sc.zones.forEach(def => {
      const z: Zone = { def, s: 'clear', d: null, floodAt: null, recedeAt: null, checkinAt: null, silent: false, patrolAt: null, patrolInc: null, restoredAt: null, lastMsg: null, first, count: def.hh };
      first += def.hh; this.zones[def.id] = z; this.zoneList.push(z);
    });
    this.teams = sc.teams.map(t => ({ id: t.id, crew: t.crew, type: t.type, pos: t.c.slice() as LngLat, st: t.arrive ? 'away' : 'idle', arrive: t.arrive || 0, trip: null, inc: null, sceneUntil: 0, heading: 0, lastFix: 0, darkUntil: -1, darkPos: null }));
    this.sites = sc.sites.map(s => ({ ...s, st: 'none', openedAt: null, by: null, note: null }));
    this.camps = sc.camps.map(c => ({ ...c, open: false, occ: 0 }));
    this.hinc.fill(-1); this.ping.fill(NaN);
  }
  seek(t: number) {
    const wasPlaying = this.playing;
    this.seekN++;
    this.reset();
    this.animate = false;
    this.minute();
    this.advanceTo(t);
    this.animate = true;
    this.playing = wasPlaying && this.tf < this.sc.duration;
    this.emit();
  }
  tick(dtSec: number) {
    if (!this.playing) return;
    const before = this.m;
    this.advanceTo(this.tf + dtSec * this.speed);
    if (this.m !== before || !this.playing) this.emit();
  }
  private advanceTo(target: number) {
    target = Math.min(this.sc.duration, target);
    while (this.m < Math.floor(target)) { this.m++; this.minute(); }
    this.tf = target;
    if (this.tf >= this.sc.duration) this.playing = false;
  }
  setPlaying(on: boolean) { if (on && this.tf >= this.sc.duration) this.seek(0); this.playing = on; this.emit(); }

  /* ---------- seed data ---------- */
  private buildEvents(): Ev[] {
    const sc = this.sc, ev = sc.ev.slice(), r = rng(sc.bg.seed);
    sc.zones.forEach(z => {
      const n = sc.bg.counts[z.id] || 0;
      const flood = sc.ev.find(e => e[1] === 'zone' && e[2].s === 'flood' && e[2].ids.includes(z.id));
      if (!n || !flood) return;
      let t0 = flood[0] + 10;
      if (z.silent) { const pe = sc.ev.find(e => e[1] === 'patrol' && e[2].zone === z.id); t0 = pe ? pe[0] + 40 : t0 + 200; }
      for (let i = 0; i < n; i++) {
        const t = Math.min(sc.duration - 40, Math.round(t0 + r() * Math.min(170, sc.duration - 60 - t0)));
        const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 0.75;
        const c = off(z.c, Math.cos(a) * z.rx * d, Math.sin(a) * z.ry * d);
        const txt = sc.bg.texts[Math.floor(r() * sc.bg.texts.length)].replace('{n}', String(2 + Math.floor(r() * 6)));
        const ch = ['WhatsApp', 'SMS', '1913', 'X', 'App'][Math.floor(r() * 5)];
        const from = ch === '1913' ? '1913 call log' : ch === 'X' ? '@resident' + Math.floor(r() * 900 + 100) : '9' + Math.floor(r() * 9000 + 1000) + ' x' + Math.floor(r() * 9000 + 1000);
        ev.push([t, 'msg', { k: `bg-${z.id}-${i}`, c, ch, from, text: txt, zone: z.id }]);
        if (r() < 0.35) ev.push([t + 3 + Math.floor(r() * 9), 'msg', { k: `bg-${z.id}-${i}`, c: off(c, 120, -80), ch: 'WhatsApp', from: 'Relative', text: txt, zone: z.id, why: 'Same caller location' }]);
      }
    });
    if (!sc.sandbox) ev.push([Math.round(sc.duration * 0.4), 'teamdark', { dur: 25 }]);
    return ev.sort((a, b) => a[0] - b[0]);
  }
  private buildHouseholds() {
    const sc = this.sc, N = sc.zones.reduce((a, z) => a + z.hh, 0), r = rng(sc.bg.seed * 97 + 3);
    this.hhN = N;
    this.hx = new Float64Array(N); this.hy = new Float64Array(N); this.hz = new Uint16Array(N);
    this.r1 = new Float32Array(N); this.r2 = new Float32Array(N); this.vul = new Int8Array(N); this.hinc = new Int32Array(N); this.ping = new Float32Array(N);
    let i = 0;
    sc.zones.forEach((z, zi) => {
      const ro = (z.rot * Math.PI) / 180;
      // households cluster along a few "streets" so the pattern reads like a neighbourhood, not noise
      const streets = 7 + Math.floor(r() * 5), dirs: number[] = [];
      for (let s = 0; s < streets; s++) dirs.push(r() * Math.PI);
      for (let k = 0; k < z.hh; k++) {
        let x: number, y: number;
        if (r() < 0.7) {
          const s = Math.floor(r() * streets), a = dirs[s], t = (r() * 2 - 1), o = (s / streets - 0.5) * 1.6;
          x = (Math.cos(a) * t + Math.cos(a + Math.PI / 2) * o * 0.6) * z.rx * 0.9 + (r() - 0.5) * 60;
          y = (Math.sin(a) * t + Math.sin(a + Math.PI / 2) * o * 0.6) * z.ry * 0.9 + (r() - 0.5) * 60;
        } else {
          const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 0.95; x = Math.cos(a) * z.rx * d; y = Math.sin(a) * z.ry * d;
        }
        if ((x / z.rx) ** 2 + (y / z.ry) ** 2 > 1.05) { const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 0.9; x = Math.cos(a) * z.rx * d; y = Math.sin(a) * z.ry * d; }
        const p = off(z.c, x * Math.cos(ro) - y * Math.sin(ro), x * Math.sin(ro) + y * Math.cos(ro));
        this.hx[i] = p[0]; this.hy[i] = p[1]; this.hz[i] = zi; this.r1[i] = r(); this.r2[i] = r();
        this.vul[i] = r() < 0.035 ? Math.floor(r() * VUL_TYPES.length) : -1;
        i++;
      }
    });
  }

  /* ---------- households ---------- */
  hhStatus(i: number): number {
    const inc = this.hinc[i];
    if (inc >= 0) { const s = this.incidents[inc]?.status; if (s === 'rescued') return HH.RESCUED; if (s === 'closed') return HH.SAFE; if (s) return HH.NEED; }
    const z = this.zoneList[this.hz[i]];
    if (z.silent) return HH.SILENT;
    const p = this.ping[i];
    if (!isNaN(p) && this.r2[i] < 0.78 * (1 - Math.exp(-Math.max(0, this.tf - p) / 18))) return HH.SAFE;
    if (z.checkinAt == null) return isNaN(p) ? HH.UNKNOWN : HH.UNREACHED;
    let reach = z.def.silent ? 0 : z.def.reach || 0.82, from = z.checkinAt;
    if (z.restoredAt != null) { reach = 0.74; from = z.restoredAt; }
    return this.r1[i] < reach * (1 - Math.exp(-Math.max(0, this.tf - from) / 55)) ? HH.SAFE : HH.UNREACHED;
  }
  countRange(idx: Iterable<number>) {
    const c = { total: 0, unknown: 0, unreached: 0, safe: 0, need: 0, rescued: 0, silent: 0, vul: 0, vulTypes: {} as Record<string, number> };
    for (const i of idx) {
      c.total++;
      const s = this.hhStatus(i);
      if (s === HH.UNKNOWN) c.unknown++; else if (s === HH.UNREACHED) c.unreached++; else if (s === HH.SAFE) c.safe++;
      else if (s === HH.NEED) c.need++; else if (s === HH.RESCUED) c.rescued++; else c.silent++;
      if (this.vul[i] >= 0 && s !== HH.SAFE && s !== HH.RESCUED) { c.vul++; const k = VUL_TYPES[this.vul[i]]; c.vulTypes[k] = (c.vulTypes[k] || 0) + 1; }
    }
    return c;
  }
  *zoneIdx(z: Zone) { for (let i = z.first; i < z.first + z.count; i++) yield i; }
  zoneCounts(id: string) { return this.countRange(this.zoneIdx(this.zones[id])); }
  householdsIn(poly: LngLat[]): number[] {
    let minX = 180, maxX = -180, minY = 90, maxY = -90;
    poly.forEach(p => { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); });
    const out: number[] = [];
    for (let i = 0; i < this.hhN; i++) {
      const x = this.hx[i], y = this.hy[i];
      if (x < minX || x > maxX || y < minY || y > maxY) continue;
      if (pointInPoly([x, y], poly)) out.push(i);
    }
    return out;
  }

  /* ---------- helpers ---------- */
  score = (inc: Incident) => scoreOf(inc, this.m);
  clock(min = this.m) { const d = new Date(this.sc.start.getTime() + min * 60000); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
  dateLabel(min = this.m) { return new Date(this.sc.start.getTime() + min * 60000).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); }
  private log(kind: ActKind, title: string, body: string, ref?: Activity['ref'], id?: string) {
    const a: Activity = { id: id || 'a' + Math.random().toString(36).slice(2, 9), t: this.m, kind, title, body, ref };
    const i = this.activity.findIndex(x => x.id === a.id);
    if (i >= 0) this.activity.splice(i, 1);
    this.activity.unshift(a);
    if (this.activity.length > 200) this.activity.length = 200;
  }
  toast(t: Omit<Toast, 'id'>) { if (!this.animate) return; this.toasts.push({ ...t, id: ++this.toastN }); if (this.toasts.length > 30) this.toasts.shift(); }
  nearestZone(c: LngLat): Zone | null { let best: Zone | null = null, bd = 1e9; this.zoneList.forEach(z => { const d = km(c, z.def.c); if (d < bd) { bd = d; best = z; } }); return bd < 4.5 ? best : null; }
  openIncidents() { return this.incidents.filter(i => i.status === 'new' || i.status === 'assigned' || i.status === 'onscene'); }

  /* ---------- intake ---------- */
  /** Duplicate matching: same phone or handle, same street and landmark, or the same spot within 150 m. */
  private match(e: any, zid: string | null, tokens: Set<string>): { inc: Incident; why: string } | null {
    const open = this.incidents.filter(i => (i.status === 'new' || i.status === 'assigned' || i.status === 'onscene') && i.cat !== 'patrol');
    const sid = senderId(e.from || '');
    if (sid) { const h = open.find(i => i.senders.has(sid)); if (h) return { inc: h, why: sid.startsWith('@') ? 'Same social account' : 'Same phone number' }; }
    if (zid) {
      const t = open.find(i => i.zone === zid && strongOverlap(i.tokens, tokens)); if (t) return { inc: t, why: 'Same street and landmark' };
      const p = open.find(i => i.zone === zid && km(i.c, e.c) < 0.15 && this.m - i.last <= 120); if (p) return { inc: p, why: 'Same spot (within 150 m)' };
    }
    if (e.k && this.byKey[e.k] && (this.byKey[e.k].status !== 'rescued' && this.byKey[e.k].status !== 'closed')) return { inc: this.byKey[e.k], why: e.why || 'Linked by an officer' };
    return null;
  }
  ingest(e: any): Incident | null {
    const tr = triage(e.text);
    const zid: string | null = e.zone || this.nearestZone(e.c)?.def.id || null;
    if (zid) this.zones[zid].lastMsg = this.m;
    this.lastByCh[e.ch] = this.m;
    if (tr.cat === 'civic' && !e.cat) {
      const c = { ref: 'C-' + this.civicN++, zone: zid, text: e.text, t: this.m, ch: e.ch, from: e.from, c: e.c };
      this.civic.unshift(c);
      this.log('note', `Civic complaint ${c.ref} sent to GCC zone team`, `${e.text.slice(0, 80)} · not a rescue, kept out of the rescue queue`);
      return null;
    }
    const tokens = locTokens(`${e.addr || ''} ${e.text}`, this.zoneWords);
    const found = e.cat ? null : this.match(e, zid, tokens);
    const msg: Msg = { t: this.m, ch: e.ch, from: e.from, text: e.text, lang: tr.lang, why: found ? found.why : null };
    let inc: Incident;
    if (found) {
      inc = found.inc;
      inc.msgs.push(msg); tr.flags.forEach(f => inc.flags.add(f)); tokens.forEach(t => inc.tokens.add(t));
      const sid = senderId(e.from || ''); if (sid) inc.senders.add(sid);
      if (DEPTH_RANK[String(tr.depth)] > DEPTH_RANK[String(inc.depth)]) inc.depth = tr.depth;
      if (tr.people && (!inc.people || tr.people > inc.people)) inc.people = tr.people;
      if (tr.cat === 'medical') inc.cat = 'medical';
      if (!inc.addr && e.addr) inc.addr = e.addr;
      inc.last = this.m; inc.flashAt = this.m;
      this.dupes++;
      this.log('merge', `${inc.msgs.length} messages merged into ${inc.ref}`, `${[...new Set(inc.msgs.map(x => x.ch))].join(', ')} · matched by ${found.why.toLowerCase()}`, { type: 'incident', id: inc.id }, 'merge-' + inc.id);
    } else {
      const idx = this.incidents.length, sid = senderId(e.from || '');
      inc = {
        id: 'i' + this.refN, ref: 'MP-' + this.refN++, c: e.c, zone: zid, addr: e.addr || null, flags: tr.flags, depth: tr.depth, people: tr.people, cat: e.cat || tr.cat,
        msgs: [msg], status: 'new', t0: this.m, last: this.m, assignedAt: null, arrivedAt: null, closedAt: null, team: null, bump: e.bump || 0,
        flashAt: this.m, checkAt: null, key: e.k || null, eta: null, hh: -1, senders: new Set(sid ? [sid] : []), tokens, shelter: null,
      };
      this.incidents.push(inc); if (e.k) this.byKey[e.k] = inc;
      if (zid) { // link the request to the nearest registered household
        const z = this.zones[zid]; let best = -1, bd = 1e9;
        for (let i = z.first; i < z.first + z.count; i++) { if (this.hinc[i] >= 0) continue; const d = (this.hx[i] - e.c[0]) ** 2 + (this.hy[i] - e.c[1]) ** 2; if (d < bd) { bd = d; best = i; } }
        if (best >= 0) { this.hinc[best] = idx; inc.hh = best; }
      }
      const s = this.score(inc);
      if (s >= 70) this.toast({ tone: 'critical', title: `New critical SOS · ${zid ? this.zones[zid].def.n : 'unknown area'}`, body: needsShort(inc), ref: { type: 'incident', id: inc.id } });
    }
    if (e.k && !this.byKey[e.k]) this.byKey[e.k] = inc;
    if (this.animate) {
      const a = Math.random() * Math.PI * 2, d = 1200 + Math.random() * 1400;
      this.flights.push({ from: off(e.c, Math.cos(a) * d, Math.sin(a) * d), to: inc.c, at: performance.now(), ch: e.ch });
      if (this.flights.length > 40) this.flights.shift();
    }
    return inc;
  }
  setPeople(id: string, n: number) { const inc = this.incidents.find(i => i.id === id); if (inc) { inc.people = n; inc.last = this.m; this.emit(); } }

  /* ---------- dispatch ---------- */
  needType(inc: Incident): TeamType {
    const zd = inc.zone ? this.zones[inc.zone].d : null, d = inc.depth || zd;
    if (inc.cat === 'patrol' || d === 'waist' || d === 'chest' || inc.flags.has('trapped') || inc.flags.has('noroad')) return 'boat';
    if (inc.cat === 'medical') return 'ambulance';
    if (inc.cat === 'supplies') return 'tractor';
    return 'boat';
  }
  teamOptions(inc: Incident) {
    const need = this.needType(inc);
    return this.teams.filter(t => t.st === 'idle' && !(t.darkUntil > this.m)).map(t => {
      const dist = km(t.pos, inc.c);
      const fits = t.type === need || (need === 'boat' && false);
      return { team: t, dist, eta: this.tripMin(t, t.pos, inc.c), fits, cost: dist + (t.type === need ? 0 : 6) + (need === 'boat' && t.type === 'foot' ? 50 : 0) };
    }).sort((a, b) => a.cost - b.cost);
  }
  bestTeam(inc: Incident): Team | null { const o = this.teamOptions(inc).filter(x => !(this.needType(inc) === 'boat' && x.team.type === 'foot')); return o[0]?.team || null; }
  tripMin(t: Team, a: LngLat, b: LngLat) { return Math.max(4, Math.round(((km(a, b) * 1.25) / SPEED[t.type]) * 60)); }
  private routeFor(t: Team, a: LngLat, b: LngLat, trip: Trip) {
    // boats cover short hops through water; longer trips go by road on a truck, like real deployments
    if (t.type === 'boat' && km(a, b) < 2.5) { trip.path = bezPath(a, b, t.id.charCodeAt(1)); return; }
    trip.path = t.type === 'boat' ? bezPath(a, b, t.id.charCodeAt(1)) : [a, b];
    const key = `${t.type}:${a[0].toFixed(4)},${a[1].toFixed(4)};${b[0].toFixed(4)},${b[1].toFixed(4)}`;
    const cached = this.routeCache.get(key);
    if (cached) { trip.path = cached; trip.road = true; return; }
    fetch(`https://router.project-osrm.org/route/v1/driving/${a[0]},${a[1]};${b[0]},${b[1]}?overview=full&geometries=geojson`)
      .then(r => r.json()).then(j => {
        const coords = j?.routes?.[0]?.geometry?.coordinates as LngLat[] | undefined;
        if (coords && coords.length > 1) { const p = [a, ...coords, b] as LngLat[]; this.routeCache.set(key, p); trip.path = p; trip.road = true; this.emit(); }
      }).catch(() => { /* straight line fallback */ });
  }
  assign(inc: Incident, team?: Team | null, by: 'auto' | 'officer' = 'auto'): boolean {
    team = team || this.bestTeam(inc);
    if (!team || team.st !== 'idle' || inc.status !== 'new') return false;
    const dur = this.tripMin(team, team.pos, inc.c);
    const trip: Trip = { kind: 'out', from: team.pos.slice() as LngLat, to: inc.c, start: this.m, dur, path: [], road: false };
    this.routeFor(team, team.pos, inc.c, trip);
    team.st = 'out'; team.inc = inc.id; team.trip = trip;
    inc.status = 'assigned'; inc.team = team.id; inc.assignedAt = this.m; inc.eta = dur; inc.last = this.m; inc.checkAt = null;
    this.log('case', `${team.id} assigned to ${inc.ref}`, `${by === 'auto' ? 'Suggested by Meetpu, approved' : 'Assigned by officer'} · ETA ${dur} min`, { type: 'incident', id: inc.id });
    return true;
  }
  unassign(inc: Incident) {
    if (inc.status !== 'assigned' || !inc.team) return;
    const t = this.teams.find(x => x.id === inc.team)!;
    t.pos = this.teamPos(t).p; t.trip = null; t.st = 'idle'; t.inc = null;
    inc.status = 'new'; inc.team = null; inc.assignedAt = null; inc.eta = null;
    this.log('action', `Assignment undone for ${inc.ref}`, `${t.id} is available again`, { type: 'incident', id: inc.id });
    this.emit();
  }
  teamPos(t: Team, real = false): { p: LngLat; heading: number } {
    if (!real && t.darkUntil > this.m && t.darkPos) return { p: t.darkPos, heading: t.heading };
    if (!t.trip) return { p: t.pos, heading: t.heading };
    const u = Math.max(0, Math.min(1, (this.tf - t.trip.start) / t.trip.dur));
    const r = along(t.trip.path.length > 1 ? t.trip.path : [t.trip.from, t.trip.to], u);
    t.heading = r.heading;
    return r;
  }

  /* ---------- officer actions ---------- */
  officerAssign(incId: string, teamId?: string) {
    const inc = this.incidents.find(i => i.id === incId); if (!inc) return false;
    const team = teamId ? this.teams.find(t => t.id === teamId) : this.bestTeam(inc);
    const ok = this.assign(inc, team, 'officer');
    if (ok) { this.toast({ tone: 'success', title: `${team ? team.id : inc.team} assigned to ${inc.ref}`, body: `ETA ${inc.eta} min · family notified by SMS`, ref: { type: 'incident', id: inc.id }, undo: () => this.unassign(inc) }); }
    this.emit(); return ok;
  }
  raise(incId: string, by = 10) { const inc = this.incidents.find(i => i.id === incId); if (inc) { inc.bump += by; this.log('action', `Priority raised on ${inc.ref}`, `+${by} by officer`, { type: 'incident', id: inc.id }); this.emit(); } }
  ackSite(id: string) { this.fire('site', { id, s: 'ack', by: 'Control room officer' }); this.emit(); }
  handleSite(id: string) { this.fire('site', { id, s: 'handled', note: 'Confirmed by control room officer' }); this.emit(); }
  sendPatrol(zoneId: string) { this.fire('patrol', { zone: zoneId }); this.emit(); }
  broadcast(idx: number[], label: string): number {
    let n = 0;
    idx.forEach(i => { const s = this.hhStatus(i); if (s === HH.UNREACHED || s === HH.UNKNOWN || s === HH.SILENT) { this.ping[i] = this.m; n++; } });
    this.log('action', `"Are you safe?" sent to ${n.toLocaleString('en-IN')} households`, `${label} · SMS and WhatsApp`);
    this.toast({ tone: 'success', title: `Check-in sent to ${n.toLocaleString('en-IN')} households`, body: 'Replies will appear on the map as they arrive.' });
    this.emit(); return n;
  }
  areaPatrol(poly: LngLat[], label: string) {
    const c = centroid(poly);
    const inc = this.ingest({ c, ch: 'Officer', from: 'Control room', text: `Area patrol: ${label}`, cat: 'patrol', bump: 45 })!;
    inc.addr = 'Area patrol';
    this.assign(inc, null, 'officer');
    this.toast({ tone: 'success', title: `Patrol dispatched · ${inc.team || 'waiting for a free boat'}`, body: label, ref: { type: 'incident', id: inc.id } });
    this.emit(); return inc;
  }
  messageCaller(incId: string, text: string) {
    const inc = this.incidents.find(i => i.id === incId); if (!inc) return;
    inc.msgs.push({ t: this.m, ch: 'Outbound', from: 'Control room', text, lang: 'English', why: null });
    this.log('action', `Message sent to ${inc.ref}`, text, { type: 'incident', id: inc.id });
    this.toast({ tone: 'success', title: `Message sent · ${inc.ref}`, body: 'By SMS and WhatsApp to every number on this case.' });
    this.emit();
  }
  closeCase(incId: string, reason: string) {
    const inc = this.incidents.find(i => i.id === incId); if (!inc || inc.status !== 'new') return;
    inc.status = 'closed'; inc.closedAt = this.m;
    inc.msgs.push({ t: this.m, ch: 'Outbound', from: 'Control room', text: `Case closed: ${reason}`, lang: 'English', why: null });
    this.log('action', `${inc.ref} closed`, reason, { type: 'incident', id: inc.id });
    this.emit();
  }
  citizenSos(c: LngLat, text: string, phone: string, ch = 'WhatsApp') {
    const inc = this.ingest({ c, ch, from: `You · ${phone}`, text });
    this.emit(); return inc;
  }
  private releaseFeed() {
    const q = this.feedQueue.splice(0), ch = this.feedDown?.ch; this.feedDown = null;
    q.forEach(p => this.ingest(p));
    this.log('ok', `${ch} feed restored`, q.length ? `${q.length} delayed message${q.length > 1 ? 's' : ''} moved into the queue, oldest first` : 'No messages were waiting');
  }
  restoreFeed() { if (this.feedDown) { this.releaseFeed(); this.emit(); } }
  callTeam(id: string) {
    const t = this.teams.find(x => x.id === id); if (!t) return;
    t.darkUntil = this.m; t.lastFix = this.m; t.darkPos = null;
    this.log('action', `Reached ${t.id} by radio`, 'Position confirmed and updated', { type: 'team', id: t.id });
    this.toast({ tone: 'success', title: `${t.id} reached by radio`, body: 'Position updated on the map.' }); this.emit();
  }
  preposition(teamId: string, c: LngLat, label: string) {
    const t = this.teams.find(x => x.id === teamId); if (!t || t.st !== 'idle') return;
    const trip: Trip = { kind: 'stage', from: t.pos.slice() as LngLat, to: c, start: this.m, dur: this.tripMin(t, t.pos, c), path: [], road: false };
    this.routeFor(t, t.pos, c, trip); t.trip = trip; t.st = 'out';
    this.log('action', `${t.id} moving to ${label}`, `Staging closer to the flooded area · ${trip.dur} min`, { type: 'team', id: t.id });
    this.toast({ tone: 'success', title: `${t.id} moving to ${label}`, body: `Arrives in about ${trip.dur} min.` }); this.emit();
  }
  openShelter(id: string) { const c = this.camps.find(x => x.id === id); if (c && !c.open) { c.open = true; c.at = this.m; this.log('ok', `Shelter opened: ${c.n}`, `Capacity ${c.cap}`); this.emit(); } }

  /** Blind spots: what the control room does not know yet, ranked by risk. */
  gaps(): Gap[] {
    if (this.gapCache && this.gapCache.v === this.version) return this.gapCache.list;
    const m = this.m, out: Gap[] = [];
    const area = (z: Zone) => ellipse(z.def.c, z.def.rx * 1.15, z.def.ry * 1.15, z.def.rot);
    const idxWhere = (z: Zone, ok: (s: number, i: number) => boolean) => { const r: number[] = []; for (let i = z.first; i < z.first + z.count; i++) if (ok(this.hhStatus(i), i)) r.push(i); return r; };
    const notReached = (s: number) => s === HH.UNREACHED || s === HH.UNKNOWN || s === HH.SILENT;
    const freeBoats = this.teams.filter(t => t.st === 'idle' && t.type === 'boat' && !(t.darkUntil > m));
    this.zoneList.forEach(z => {
      const id = z.def.id, n = z.def.n, flooded = z.s === 'flood' || z.s === 'recede';
      if (z.silent) {
        const mins = m - (z.checkinAt || m);
        out.push({ id: 'silent-' + id, kind: 'silent', sev: z.patrolAt == null ? 95 : 70, title: `${n} has gone silent`, area: area(z), where: z.def.c, since: (z.checkinAt || m) + 60, ref: { type: 'zone', id },
          detail: `${z.def.hh.toLocaleString('en-IN')} households in a flooded zone, no replies or messages for ${mins} min. Power or phone networks are probably down. ${z.patrolAt != null ? `Patrol sent at ${this.clock(z.patrolAt)}.` : ''}`,
          action: z.patrolAt == null ? { label: 'Send patrol', run: () => this.sendPatrol(id) } : undefined });
        return;
      }
      if (z.s === 'flood' && z.checkinAt == null) out.push({ id: 'nocheck-' + id, kind: 'nocheckin', sev: 72, title: `${n} is flooded but nobody has been asked "Are you safe?"`, detail: `${z.def.hh.toLocaleString('en-IN')} households have not been contacted. Without a check-in they stay grey on the map.`, area: area(z), where: z.def.c, since: z.floodAt, ref: { type: 'zone', id },
        action: { label: 'Send check-in', run: () => this.broadcast([...this.zoneIdx(z)], n) } });
      if (flooded && z.checkinAt != null && m - z.checkinAt >= 30) {
        const idx = idxWhere(z, (s, i) => this.vul[i] >= 0 && notReached(s));
        if (idx.length) {
          const by: Record<string, number> = {}; idx.forEach(i => { const k = VUL_TYPES[this.vul[i]]; by[k] = (by[k] || 0) + 1; });
          const lifeCritical = idx.filter(i => this.vul[i] <= 1 || this.vul[i] === 3).length;
          out.push({ id: 'vul-' + id, kind: 'vulnerable', sev: Math.min(92, 48 + Math.min(20, idx.length) + (lifeCritical ? 14 + Math.min(10, lifeCritical) : 0)), title: `${idx.length} vulnerable ${idx.length > 1 ? 'people' : 'person'} in ${n} not reached`, where: z.def.c, area: area(z), since: z.checkinAt + 30, ref: { type: 'zone', id },
            detail: Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(' · ') + '. Registered before the monsoon, no reply since the check-in.',
            action: { label: 'Call them first', run: () => this.broadcast(idx, `Vulnerable households in ${n}`) }, alt: { label: 'Send patrol', run: () => this.areaPatrol(area(z), `vulnerable households in ${n}`) } });
        }
      }
      if (z.s === 'flood') {
        const opts = freeBoats.map(t => ({ t, eta: this.tripMin(t, t.pos, z.def.c) })).sort((a, b) => a.eta - b.eta);
        const waiting = this.incidents.filter(i => i.zone === id && i.status === 'new').length;
        if (opts.length && opts[0].eta > 30 && waiting > 0) out.push({ id: 'desert-' + id, kind: 'desert', sev: 62 + Math.min(20, waiting * 5), title: `No free boat can reach ${n} within 30 min`, area: area(z), where: z.def.c, since: null, ref: { type: 'zone', id },
          detail: opts.length ? `Nearest free boat is ${opts[0].t.id}, ${opts[0].eta} min away.${waiting ? ` ${waiting} request${waiting > 1 ? 's' : ''} waiting here.` : ''}` : `Every boat is busy.${waiting ? ` ${waiting} request${waiting > 1 ? 's' : ''} waiting here.` : ''} Ask NDRF or volunteers for more boats.`,
          action: opts.length ? { label: `Move ${opts[0].t.id} here`, run: () => this.preposition(opts[0].t.id, off(z.def.c, 0, -z.def.ry * 0.4), n) } : undefined });
      }
      if (z.s === 'flood' && z.floodAt != null && z.checkinAt != null) {
        const hours = (m - z.floodAt) / 60, df = z.d === 'chest' ? 1.4 : z.d === 'waist' ? 1 : 0.6;
        const expected = z.def.hh * 0.0035 * df * hours;
        const received = this.incidents.filter(i => i.zone === id).reduce((a, i) => a + i.msgs.filter(x => x.t >= (z.floodAt as number) && x.ch !== 'Outbound').length, 0);
        if (hours >= 1 && expected >= 3 && received < 0.35 * expected) out.push({ id: 'under-' + id, kind: 'underreport', sev: 57, title: `${n}: far fewer calls for help than expected`, area: area(z), where: z.def.c, since: z.floodAt + 60, ref: { type: 'zone', id },
          detail: `${received} message${received === 1 ? '' : 's'} in ${hours.toFixed(1)} h. Flooding this deep usually brings about ${Math.round(expected)}. Elderly residents and homes without smartphones often cannot ask.`,
          action: { label: 'Send patrol', run: () => this.areaPatrol(area(z), `under-reporting area in ${n}`) }, alt: { label: 'Re-send check-in', run: () => this.broadcast(idxWhere(z, s => notReached(s)), n) } });
      }
      const cov = z.def.regCov ?? 0.88;
      if (flooded && cov < 0.75) out.push({ id: 'unreg-' + id, kind: 'unregistered', sev: 38, title: `About ${Math.round(z.def.hh * (1 / cov - 1)).toLocaleString('en-IN')} homes in ${n} are not in the registry`, area: area(z), where: z.def.c, since: null, ref: { type: 'zone', id },
        detail: `Registry covers about ${Math.round(cov * 100)}% of homes here (estimate from census and building footprints). Unregistered homes get no check-in and do not appear as dots.`,
        action: { label: 'Send door-to-door team', run: () => this.areaPatrol(area(z), `door-to-door check in ${n}`) } });
    });
    const watchNo = this.zoneList.filter(z => z.s === 'watch' && z.checkinAt == null);
    if (watchNo.length) out.push({ id: 'watch-unwarned', kind: 'nocheckin', sev: 34, title: `${watchNo.length} zone${watchNo.length > 1 ? 's' : ''} on flood watch, residents not warned yet`, where: watchNo[0].def.c, since: null,
      detail: `${watchNo.map(z => z.def.n).join(', ')}: ${watchNo.reduce((a, z) => a + z.def.hh, 0).toLocaleString('en-IN')} households. A check-in now tells people to move up and shows who needs help before the water arrives.`,
      action: { label: `Warn ${watchNo.length > 1 ? 'all ' + watchNo.length : 'residents'}`, run: () => watchNo.forEach(z => this.broadcast([...this.zoneIdx(z)], z.def.n)) } });
    const floodedZones = this.zoneList.filter(z => z.s === 'flood' && !z.silent);
    const waitingAll = this.incidents.filter(i => i.status === 'new').length;
    if (floodedZones.length && !freeBoats.length) out.push({ id: 'no-boats', kind: 'desert', sev: waitingAll ? 78 : 56, title: `Every boat is busy${waitingAll ? `, ${waitingAll} request${waitingAll > 1 ? 's' : ''} waiting` : ''}`, where: null, since: null,
      detail: `${floodedZones.length} flooded zones have no free boat in reach. The next boat frees up when a current rescue ends. Ask NDRF, the fisheries department or volunteer fishermen for more boats.`,
      action: { label: 'Request more boats', run: () => { this.log('action', 'More boats requested', 'Request sent to NDRF and the district fisheries office'); this.toast({ tone: 'success', title: 'Request for more boats sent', body: 'NDRF and the district fisheries office notified.' }); this.emit(); } } });
    this.sites.forEach(s => {
      if (s.st === 'open') out.push({ id: 'site-' + s.id, kind: 'site', sev: 86 + Math.min(9, Math.floor((m - (s.openedAt || m)) / 5)), title: `${s.n}: flood alert not acknowledged`, detail: `${s.d}. Open for ${m - (s.openedAt || m)} min with no confirmation from anyone.`, where: s.c, since: s.openedAt, ref: { type: 'site', id: s.id },
        action: { label: 'Acknowledge', run: () => this.ackSite(s.id) } });
      if (s.st === 'ack' && m - (s.openedAt || m) > 60) out.push({ id: 'site-' + s.id, kind: 'site', sev: 52, title: `${s.n}: acknowledged, not confirmed safe`, detail: `Acknowledged by ${s.by}. No confirmation that patients were moved or power secured.`, where: s.c, since: s.openedAt, ref: { type: 'site', id: s.id },
        action: { label: 'Mark handled', run: () => this.handleSite(s.id) } });
    });
    this.incidents.forEach(inc => {
      if (inc.status !== 'new' && inc.status !== 'assigned') return;
      const sc = this.score(inc), wait = m - inc.t0, quiet = m - inc.last, why: string[] = [];
      let sev = 0;
      if (inc.status === 'new' && sc >= 70 && wait >= 3) { sev = 90; why.push(`critical, waiting ${wait} min`); }
      else if (inc.status === 'new' && wait >= 20) { sev = 44 + Math.round(sc / 3) + Math.min(15, Math.round(wait / 6)); why.push(`waiting ${wait} min for a team`); }
      if (!inc.zone) { sev = Math.max(sev, 60); why.push('location missing'); }
      if (inc.status === 'new' && !inc.people && inc.cat !== 'patrol') { sev = Math.max(sev, 40); why.push('headcount missing'); }
      if (quiet >= 45) { sev = Math.max(sev, 42); why.push(`no contact for ${quiet} min`); }
      if (!sev) return;
      const best = inc.status === 'new' ? this.bestTeam(inc) : null;
      out.push({ id: 'case-' + inc.id, kind: 'case', sev, title: `${inc.ref} · ${inc.zone ? this.zones[inc.zone].def.n : 'unknown area'}: ${why[0]}`, detail: [needsShort(inc), ...why.slice(1)].join(' · ') + (inc.status === 'new' && !best ? ' · no suitable team free' : ''),
        where: inc.c, since: inc.t0, ref: { type: 'incident', id: inc.id },
        action: why.some(w => w.includes('missing') || w.includes('contact')) ? { label: 'Ask the caller', run: () => this.messageCaller(inc.id, 'Please reply with your exact location pin and how many people are with you.') }
          : best ? { label: `Assign ${best.id}`, run: () => this.officerAssign(inc.id, best.id) } : undefined });
    });
    this.teams.forEach(t => {
      const age = m - t.lastFix;
      if (t.darkUntil > m && age >= 5) out.push({ id: 'team-' + t.id, kind: 'team', sev: 60 + Math.min(20, age), title: `${t.id} has not reported its position for ${age} min`, where: t.darkPos || t.pos, since: t.lastFix, ref: { type: 'team', id: t.id },
        detail: `${t.crew}. Last seen ${this.nearestZone(t.darkPos || t.pos)?.def.n ? 'near ' + this.nearestZone(t.darkPos || t.pos)!.def.n : 'on route'}${t.inc ? `, heading to ${this.incidents.find(i => i.id === t.inc)?.ref}` : ''}. Phone battery or signal may be gone.`,
        action: { label: 'Call on radio', run: () => this.callTeam(t.id) } });
    });
    if (this.feedDown) out.push({ id: 'feed', kind: 'feed', sev: 80, title: `No messages from the ${this.feedDown.ch} feed for ${m - this.feedDown.from} min`, where: null, since: this.feedDown.from,
      detail: `Other channels are active, so this is the connection, not the people. ${this.feedQueue.length} message${this.feedQueue.length === 1 ? ' is' : 's are'} waiting at the gateway.`,
      action: { label: 'Reconnect feed', run: () => this.restoreFeed() } });
    this.camps.forEach(c => {
      if (c.open && c.occ / c.cap > 0.85) { const next = this.camps.find(x => !x.open); out.push({ id: 'camp-' + c.id, kind: 'shelter', sev: 48, title: `${c.n} is almost full`, detail: `${c.occ} of ${c.cap} places used. Rescued people will be sent further away.`, where: c.c, since: null,
        action: next ? { label: `Open ${next.n}`, run: () => this.openShelter(next.id) } : undefined }); }
    });
    out.sort((a, b) => b.sev - a.sev);
    this.gapCache = { v: this.version, list: out };
    return out;
  }

  testSos(c: LngLat, text: string) { const inc = this.ingest({ c, ch: 'App', from: 'Test SOS from the map', text }); this.emit(); return inc; }

  /* ---------- simulation minute ---------- */
  private minute() {
    const m = this.m;
    while (this.ei < this.events.length && this.events[this.ei][0] <= m) { const [, type, p] = this.events[this.ei++]; this.fire(type, p); }
    this.teams.forEach(t => { if (!(t.darkUntil > m)) { t.lastFix = m; t.darkPos = null; } });
    if (this.feedDown && m >= this.feedDown.until) this.releaseFeed();
    this.camps.forEach(c => { if (!c.open && m >= c.at) { c.open = true; this.log('ok', `Shelter open: ${c.n}`, `Capacity ${c.cap}`); } });
    this.teams.forEach(t => { if (t.st === 'away' && m >= t.arrive) { t.st = 'idle'; this.log('ok', `${t.id} checked in`, `${t.crew} · ${TEAM_LABEL[t.type]} ready`, { type: 'team', id: t.id }); } });
    if (this.autoDispatch !== 'off') {
      this.incidents.filter(i => i.status === 'new').sort((a, b) => this.score(b) - this.score(a)).forEach(inc => {
        const s = this.score(inc);
        if (this.autoDispatch === 'urgent' && s < 45) return;
        const wait = s >= 70 ? 1 : s >= 45 ? 3 : s >= 25 ? 8 : 14;
        if (m - inc.t0 >= wait) this.assign(inc);
      });
    }
    this.teams.forEach(t => {
      const tr = t.trip; if (!tr || m < tr.start + tr.dur) return;
      t.pos = tr.to.slice() as LngLat;
      if (tr.kind === 'stage') { t.trip = null; t.st = 'idle'; this.log('ok', `${t.id} in position`, 'Staged closer to the flooded area', { type: 'team', id: t.id }); return; }
      if (tr.kind === 'out') {
        const inc = this.incidents.find(i => i.id === t.inc); t.trip = null; t.st = 'scene';
        // in your own test the crew confirms the rescue themselves; in replays it takes about 8 minutes
        t.sceneUntil = this.sc.sandbox && inc && inc.cat !== 'patrol' ? Infinity : m + 8;
        if (inc) { inc.status = 'onscene'; inc.arrivedAt = m; if (inc.cat === 'patrol' && inc.zone) this.patrolArrived(inc.zone); }
      } else {
        const camp = this.camps.find(c => c.id === tr.camp); if (camp) camp.occ += tr.people || 0;
        t.trip = null; t.st = 'idle'; t.inc = null;
      }
    });
    this.teams.forEach(t => { if (t.st === 'scene' && m >= t.sceneUntil) this.finishScene(t); });
    this.zoneList.forEach(z => {
      if (z.def.silent && z.s === 'flood' && z.checkinAt != null && !z.silent && z.restoredAt == null && m - z.checkinAt >= 60 && (z.lastMsg == null || z.lastMsg < z.checkinAt)) {
        z.silent = true;
        this.log('silent', `Silent zone: ${z.def.n}`, `${z.def.hh.toLocaleString('en-IN')} households · no replies or messages for 60 min · likely power or network outage`, { type: 'zone', id: z.def.id }, 'silent-' + z.def.id);
        this.toast({ tone: 'critical', title: `Silent zone · ${z.def.n}`, body: 'No contact for 60 minutes. Consider sending a patrol.', ref: { type: 'zone', id: z.def.id } });
      }
      // fallback when no boat could be sent: a foot or police patrol gets through within about 45 min
      if (z.patrolAt != null && z.restoredAt == null && m - z.patrolAt >= 45 && !this.incidents.find(i => i.id === z.patrolInc)?.team) this.patrolArrived(z.def.id);
    });
    this.afterMinute(m);
  }
  /** The crew is done at the scene: mark the case rescued and take people to the nearest open shelter. */
  private finishScene(t: Team) {
    const m = this.m;
    {
      const inc = this.incidents.find(i => i.id === t.inc);
      if (inc) { inc.status = 'rescued'; inc.closedAt = m; this.log('ok', `${inc.ref} ${inc.cat === 'supplies' ? 'supplies delivered' : inc.cat === 'patrol' ? 'patrol complete' : 'rescued'}`, `${inc.people || 2} people · team ${t.id}`, { type: 'incident', id: inc.id }); }
      const camps = this.camps.filter(c => c.open);
      if (inc && inc.cat !== 'supplies' && inc.cat !== 'patrol' && camps.length) {
        camps.sort((a, b) => km(t.pos, a.c) - km(t.pos, b.c));
        const cp = camps[0]; inc.shelter = cp.n; const trip: Trip = { kind: 'drop', from: t.pos.slice() as LngLat, to: cp.c, start: m, dur: this.tripMin(t, t.pos, cp.c), camp: cp.id, people: inc.people || 2, path: [], road: false };
        this.routeFor(t, t.pos, cp.c, trip); t.st = 'drop'; t.trip = trip;
      } else { t.st = 'idle'; t.inc = null; }
    }
  }
  private afterMinute(m: number) {
    if (m % 5 === 0) { const t = this.totals(); this.history.push({ m, pct: t.pct, open: t.open, people: t.people, rain: this.rain }); }
    this.incidents.forEach(inc => {
      if (inc.status !== 'new') return;
      if (inc.checkAt == null && m - inc.last >= 120) inc.checkAt = m;
      else if (inc.checkAt != null && m - inc.checkAt >= 8) { inc.checkAt = null; inc.last = m; inc.bump += 10; this.log('case', `${inc.ref} still needs help`, 'Replied 2 to the 2-hour check-in. Priority raised by 10.', { type: 'incident', id: inc.id }); }
    });
  }
  private fire(type: string, p: any) {
    const zn = (id: string) => this.zones[id]?.def.n || id;
    if (type === 'rain') this.rain = p.mm;
    if (type === 'note') this.log('note', p.t, p.p);
    if (type === 'zone') p.ids.forEach((id: string) => {
      const z = this.zones[id]; if (!z) return;
      if (p.s === 'flood' && z.s !== 'flood') { z.floodAt = this.m; this.log('zone', `${zn(id)} flooded`, 'Depth reports and sensors confirm flooding', { type: 'zone', id }); }
      if (p.s === 'watch' && z.s === 'clear') this.log('zone', `${zn(id)} on watch`, 'Rain forecast plus past flood extents', { type: 'zone', id });
      if (p.s === 'recede') { z.recedeAt = this.m; this.log('ok', `${zn(id)}: water receding`, 'Zone stays open until every household is accounted for', { type: 'zone', id }); }
      z.s = p.s; if (p.d) z.d = p.d; if (p.s === 'flood' && !z.d) z.d = 'knee';
    });
    if (type === 'checkin') p.ids.forEach((id: string) => { const z = this.zones[id]; if (z && z.checkinAt == null) { z.checkinAt = this.m; this.log('action', `"Are you safe?" sent to ${z.def.hh.toLocaleString('en-IN')} households`, `${zn(id)} · reply 1 Safe, 2 Need help, 3 Urgent`, { type: 'zone', id }); } });
    if (type === 'site') {
      const s = this.sites.find(x => x.id === p.id); if (!s) return;
      s.st = p.s; if (p.s === 'open') s.openedAt = this.m; if (p.by) s.by = p.by; if (p.note) s.note = p.note;
      this.log('site', p.s === 'open' ? `Critical site in flood zone: ${s.n}` : p.s === 'ack' ? `${s.n} acknowledged` : `${s.n} handled`, p.s === 'open' ? s.d : p.s === 'ack' ? `By ${s.by}` : String(s.note), { type: 'site', id: s.id }, 'site-' + s.id);
      if (p.s === 'open') this.toast({ tone: 'critical', title: `Critical site · ${s.n}`, body: s.d, ref: { type: 'site', id: s.id } });
    }
    if (type === 'msg') { if (this.feedDown && this.m < this.feedDown.until && p.ch === this.feedDown.ch) this.feedQueue.push(p); else this.ingest(p); }
    if (type === 'feeddown') this.feedDown = { ch: p.ch, from: this.m, until: this.m + p.dur };
    if (type === 'teamdark') {
      const onPatrol = (x: Team) => this.incidents.find(i => i.id === x.inc)?.cat === 'patrol';
      const t = this.teams.find(x => x.type === 'boat' && (x.st === 'out' || x.st === 'drop') && !onPatrol(x)) || this.teams.find(x => x.type === 'boat' && x.st === 'idle');
      if (t) { t.darkPos = this.teamPos(t, true).p; t.darkUntil = this.m + p.dur; }
    }
    if (type === 'patrol') { const z = this.zones[p.zone]; if (z && z.silent && z.patrolAt == null) { z.patrolAt = this.m; this.dispatchPatrol(z); this.log('silent', `Patrol sent: ${zn(p.zone)}`, 'Boat team with satellite phone · contact expected in 30 min', { type: 'zone', id: p.zone }, 'silent-' + p.zone); } }
    if (type === 'end') { this.ended = true; this.log('note', 'Operations summary ready', 'Open Reports for the after-action summary'); }
  }

  /* ---------- actions for your own test ---------- */
  declareFlood(id: string, d: Depth) {
    const z = this.zones[id]; if (!z) return;
    this.fire('zone', { ids: [id], s: 'flood', d });
    this.toast({ tone: 'critical', title: `${z.def.n} marked flooded`, body: `${d ? d[0].toUpperCase() + d.slice(1) + '-deep water' : 'Flooding'} · ${z.def.hh.toLocaleString('en-IN')} registered homes` });
    this.emit();
  }
  sendCheckin(id: string) {
    const z = this.zones[id]; if (!z || z.checkinAt != null) return;
    this.fire('checkin', { ids: [id] });
    this.toast({ tone: 'success', title: `"Are you safe?" sent to ${z.def.hh.toLocaleString('en-IN')} homes`, body: `${z.def.n} · replies will turn homes green or red` });
    this.emit();
  }
  /** The rescue crew confirms on their phone that everyone is on board. */
  fieldRescued(incId: string, people: number) {
    const inc = this.incidents.find(i => i.id === incId); const t = inc?.team ? this.teams.find(x => x.id === inc.team) : null;
    if (!inc || !t || t.st !== 'scene') return;
    inc.people = people; this.finishScene(t); this.emit();
  }

  /** A boat goes into a silent zone with a satellite phone. Contact comes back when it gets there. */
  private dispatchPatrol(z: Zone) {
    const inc = this.ingest({ c: z.def.c, ch: 'Officer', from: 'Control room', text: `Area patrol: ${z.def.n}`, cat: 'patrol', bump: 45, zone: z.def.id })!;
    inc.addr = 'Area patrol'; z.patrolInc = inc.id;
    this.assign(inc, null, 'officer');
  }
  private patrolArrived(id: string) {
    const z = this.zones[id];
    if (!z || z.patrolAt == null || z.restoredAt != null) return;
    z.restoredAt = this.m; z.silent = false;
    this.log('ok', `Contact restored: ${z.def.n}`, 'Patrol reached the zone. Check-in replies are arriving.', { type: 'zone', id }, 'silent-' + id);
  }

  /* ---------- totals ---------- */
  totals() {
    let N = 0, acc = 0;
    this.zoneList.forEach(z => { if (z.checkinAt != null) { const c = this.zoneCounts(z.def.id); N += c.total; acc += c.safe + c.rescued; } });
    const open = this.openIncidents();
    const waits = this.incidents.filter(i => i.assignedAt != null).map(i => i.assignedAt! - i.t0).sort((a, b) => a - b);
    const rescued = this.incidents.filter(i => i.status === 'rescued' && i.cat !== 'patrol');
    return {
      pct: N ? Math.round((acc / N) * 100) : 0, N, acc, open: open.length,
      critical: open.filter(i => i.status === 'new' && this.score(i) >= 70).length,
      waiting: open.filter(i => i.status === 'new').length,
      median: waits.length ? waits[Math.floor((waits.length - 1) / 2)] : null,
      people: rescued.reduce((a, i) => a + (i.people || 2), 0),
      silent: this.zoneList.filter(z => z.silent).length,
      active: this.teams.filter(t => t.st === 'out' || t.st === 'scene' || t.st === 'drop').length,
      teamN: this.teams.filter(t => t.st !== 'away').length,
      msgs: this.incidents.reduce((a, i) => a + i.msgs.length, 0), cases: this.incidents.length,
      sheltered: this.camps.reduce((a, c) => a + c.occ, 0),
    };
  }
}

export function needsShort(inc: Incident) {
  const k = ['labour', 'oxygen', 'dialysis', 'injury', 'emerg', 'elderly', 'infant', 'bedridden', 'trapped', 'noroad'].filter(x => inc.flags.has(x));
  const map: Record<string, string> = { labour: 'in labour', oxygen: 'oxygen-dependent', dialysis: 'needs dialysis', injury: 'injured', emerg: 'medical emergency', elderly: 'elderly', infant: 'child', bedridden: 'bedridden', trapped: 'trapped', noroad: 'no road access' };
  return k.slice(0, 3).map(x => map[x]).join(', ') || 'needs review';
}

export const sim = new Sim();
