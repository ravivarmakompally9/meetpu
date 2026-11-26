/**
 * The home register: how people get onto the map before a flood.
 * Entries come from a resident's own sign-up (WhatsApp / web form), a volunteer's door-to-door visit,
 * or a ward list imported from a residents' association. Stored in this browser for the prototype.
 */
import type { Area, LngLat, Person } from './model';

export type Source = 'self' | 'volunteer' | 'import' | 'sample';
export interface Home { id: string; phone: string; c: LngLat; people: number; needs: string[]; lang: 'English' | 'Tamil'; src: Source; at: string }

export const NEEDS: [string, string][] = [
  ['bedridden', 'Bedridden'], ['dialysis', 'Dialysis'], ['oxygen', 'On oxygen'], ['pregnant', 'Pregnant'],
  ['wheelchair', 'Wheelchair'], ['infant', 'Baby at home'], ['alone', 'Elderly, alone'],
];
export const NEED_LABEL = Object.fromEntries(NEEDS) as Record<string, string>;
export const SRC_LABEL: Record<Source, string> = { self: 'Resident', volunteer: 'Volunteer visit', import: 'Ward list', sample: 'Sample' };

const KEY = 'meetpu-register';
export function loadRegister(): Home[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
export function saveRegister(list: Home[]) { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* storage blocked: keep in memory */ } }

/** Indian mobile number: 10 digits starting 6–9 (a leading +91 or 0 is allowed). */
export function cleanPhone(p: string): string | null {
  const d = p.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}
export const maskPhone = (p: string) => `${p.slice(0, 5)} xx${p.slice(-3)}`;
export const inside = (a: Area, c: LngLat) => c[0] >= a.bounds[0][0] && c[0] <= a.bounds[1][0] && c[1] >= a.bounds[0][1] && c[1] <= a.bounds[1][1];
let n = 0;
export const newId = () => `h${Date.now().toString(36)}${(n++).toString(36)}`;

/** CSV rows: phone, latitude, longitude, people, needs (needs separated by ; ). A header row is skipped. */
export function parseCsv(text: string, a: Area): { ok: Home[]; bad: string[] } {
  const ok: Home[] = [], bad: string[] = [];
  text.split(/\r?\n/).map(l => l.trim()).filter(Boolean).forEach((line, i) => {
    const [ph, la, lo, pe, ne] = line.split(',').map(x => (x || '').trim());
    if (i === 0 && /phone/i.test(ph)) return;
    const phone = cleanPhone(ph), lat = parseFloat(la), lon = parseFloat(lo);
    if (!phone) { bad.push(`Row ${i + 1}: phone number`); return; }
    if (!isFinite(lat) || !isFinite(lon) || !inside(a, [lon, lat])) { bad.push(`Row ${i + 1}: location outside Velachery`); return; }
    const needs = (ne || '').split(/[;|]/).map(x => x.trim().toLowerCase()).map(x => NEEDS.find(([k, l]) => k === x || l.toLowerCase() === x)?.[0]).filter(Boolean) as string[];
    ok.push({ id: newId(), phone, c: [lon, lat], people: Math.max(1, Math.min(30, parseInt(pe) || 1)), needs, lang: 'English', src: 'import', at: new Date().toISOString() });
  });
  return { ok, bad };
}

/** A believable starting register for trying the prototype: clearly marked as sample data. */
export function sampleHomes(a: Area, count = 60): Home[] {
  let s = 7; const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const land = a.cells.filter(c => c.kind === 'land' && c.z < 13);
  const out: Home[] = [];
  for (let k = 0; k < count; k++) {
    let cell = land[Math.floor(r() * land.length)];
    for (let t = 0; t < 2; t++) { const alt = land[Math.floor(r() * land.length)]; if (alt.z < cell.z) cell = alt; }
    const needs = r() < 0.4 ? [NEEDS[Math.floor(r() * NEEDS.length)][0]] : [];
    out.push({ id: `s${k}`, phone: `9${Math.floor(100000000 + r() * 899999999)}`, c: [cell.c[0] + (r() - 0.5) * 0.0009, cell.c[1] + (r() - 0.5) * 0.0009], people: 1 + Math.floor(r() * 5), needs, lang: r() < 0.6 ? 'Tamil' : 'English', src: 'sample', at: new Date().toISOString() });
  }
  return out;
}

/** Register entries become the people the forecast checks, block by block. */
export function toPersons(homes: Home[], a: Area): Person[] {
  const near = (c: LngLat) => { let b = 0, bd = Infinity; a.cells.forEach(x => { const d = (x.c[0] - c[0]) ** 2 + (x.c[1] - c[1]) ** 2; if (d < bd) { bd = d; b = x.i; } }); return b; };
  return homes.map(h => {
    const cell = near(h.c);
    return { id: h.id, type: h.needs[0] || 'home', label: h.needs.length ? h.needs.map(x => NEED_LABEL[x]).join(' · ') : `Home, ${h.people} ${h.people === 1 ? 'person' : 'people'}`, cell, c: h.c, place: a.cells[cell].place };
  });
}
