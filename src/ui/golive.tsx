import { ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import maplibregl, { GeoJSONSource, Map as MLMap } from 'maplibre-gl';
import { AlertTriangle, CheckCircle2, ChevronRight, CircleDashed, CloudRain, Crosshair, Droplets, Gauge, Home, LifeBuoy, Minus, Pause, Play, Plus, Radio, Ruler, Send, Ship, Trash2, Upload, Waves, X } from 'lucide-react';
import type { MapHandle } from '../map/MapView';
import dem from '../live/velachery.json';
import { Area, DEFAULT_PARAMS, DEPTH, Forecast, Input, LngLat, Person, buildArea, depthWord, runForecast, testStorm, tideCycle } from '../live/model';
import { Home as RegHome, NEEDS, NEED_LABEL, SRC_LABEL, cleanPhone, inside, loadRegister, maskPhone, newId, parseCsv, sampleHomes, saveRegister, toPersons } from '../live/register';

type Source = 'live' | 'michaung' | 'test';
type Tab = 'people' | 'predict' | 'warn' | 'prepare' | 'measure';
interface LiveData { input: Input; fetched: Date; total: number }

const AREA: Area = buildArea(dem as any);
const IST = 'Asia/Kolkata';
const fmtT = (d: Date) => d.toLocaleString('en-IN', { timeZone: IST, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
const fmtH = (d: Date) => d.toLocaleString('en-IN', { timeZone: IST, weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
const at = (f: Forecast, t: number) => new Date(f.start.getTime() + t * 3600_000);
const cm = (m: number) => `${Math.round(m * 100)} cm`;
const fmtN = (n: number) => n.toLocaleString('en-IN');
const DEPTH_COLOR = (d: number) => d < DEPTH.ankle ? '#1e8e3e' : d < DEPTH.knee ? '#5aa2e8' : d < DEPTH.waist ? '#2167c9' : d < DEPTH.chest ? '#123f99' : '#0a2463';

/** The alert ladder. Each step has a measurable trigger, a named owner and the message that goes out. */
export const LEVELS = [
  { n: 'Normal', c: '#1e8e3e', when: 'Less than 64.5 mm of rain expected in the next 24 h, and no street water in the forecast.', who: 'Ward volunteers',
    act: ['Keep the home and vulnerable-people register up to date', 'Send a test SMS and WhatsApp once a month'] },
  { n: 'Watch', c: '#b88a00', when: '64.5 mm or more in the next 24 h (IMD "heavy rain"), or any street water forecast within 48 h.', who: 'GCC zone officer',
    act: ['Check boats, fuel and crew phones', 'Check shelter keys, generators and toilets', 'Put volunteers on call'],
    msg: 'Heavy rain is likely in Velachery from {time}. Keep phones charged and medicines ready. Reply 1 if someone at home will need help to leave.' },
  { n: 'Warn', c: '#e8710a', when: '115.6 mm or more in 24 h (IMD "very heavy rain"), or knee-deep water forecast in any street within 24 h.', who: 'Zone officer + control room',
    act: ['Send "Are you safe?" readiness check to every enrolled home', 'Open the shelters that will stay dry', 'Move boats to the staging points on the map'],
    msg: 'Flood warning for {places}. Water may reach knee level from {time}. Your nearest dry shelter: {shelter}. Reply SAFE, or HELP and the number of people at home.' },
  { n: 'Move vulnerable people', c: '#d93025', when: 'Knee-deep water forecast at the home of anyone on the vulnerable register within 12 h.', who: 'Volunteers + 108 ambulance',
    act: ['Move bedridden, dialysis and oxygen patients first, in daylight', 'Book ambulances for dialysis patients', 'Tell each family where their person was taken'],
    msg: 'Volunteers will come to move {person} to {shelter} before {time}. Pack medicines, ID and a phone charger.' },
  { n: 'Evacuate streets', c: '#a50e0e', when: 'Waist-deep water forecast within 6 h.', who: 'Zone officer + police + power utility (TNPDCL)',
    act: ['Street-by-street evacuation messages', 'Ask the power utility to switch off flooded streets', 'Boats wait at the staging points'],
    msg: 'Leave now. Water in {places} will be waist-deep by {time}. Go to {shelter}. If you cannot leave, reply HELP.' },
  { n: 'Rescue', c: '#6a1b9a', when: 'Waist-deep water now, or SOS messages coming in from the area.', who: 'Control room + NDRF, Fire & Rescue, fishermen',
    act: ['Control room switches to rescue mode', 'Every SOS is read, merged, ranked and assigned', 'Families get updates until their person is safe'] },
];

type St = 'ready' | 'partner' | 'install' | 'todo';
const ST_META: Record<St, { t: string; c: string }> = {
  ready: { t: 'Working in prototype', c: 'var(--safe)' }, partner: { t: 'Needs a partner', c: 'var(--primary-2)' },
  install: { t: 'To install', c: 'var(--high)' }, todo: { t: 'To do before go-live', c: 'var(--muted)' },
};
const SETUP: { g: string; items: { t: string; s: St; d: string }[] }[] = [
  { g: 'Data the forecast needs', items: [
    { t: 'Rain forecast, hourly, 3 days ahead', s: 'ready', d: 'Live now from Open-Meteo (blends ECMWF, GFS and other models). For go-live, IMD district forecasts and nowcasts become the official trigger.' },
    { t: 'Sea level at the drain outlet', s: 'ready', d: 'Live now from the Open-Meteo marine model. For go-live, use INCOIS tide forecasts.' },
    { t: 'Ground height', s: 'partner', d: 'Prototype uses the Copernicus 90 m satellite surface, which includes rooftops. Go-live needs a bare-ground survey at 5 m or better (GCC / TNSDMA drone or LiDAR).' },
    { t: 'Storm-water drain map and capacity', s: 'partner', d: 'From the GCC Storm Water Drain department. Replaces the single "drain capacity" number used here.' },
    { t: 'Lake and drain water-level sensors', s: 'install', d: '4 low-cost ultrasonic sensors with a SIM uplink: Velachery Lake, 2 main drains and 1 rain gauge. They show if the forecast is running ahead or behind.' },
    { t: 'Past flood marks', s: 'todo', d: 'Collect 2015 and 2023 water marks from residents (photo + height on a wall) to check and tune the model street by street.' },
  ] },
  { g: 'People and places', items: [
    { t: 'Home register', s: 'todo', d: 'Phone, map pin, people at home, language, with consent. Target 60% of homes before the monsoon, through residents\' associations, ward volunteers and ration shops.' },
    { t: 'Vulnerable people register', s: 'todo', d: 'Bedridden, dialysis, oxygen, pregnant, disabled. Checked by ASHA workers or doctors. Used only to move them first.' },
    { t: 'Shelters', s: 'partner', d: 'GCC relief centres with capacity, generator and toilets. The forecast checks each one stays dry before it is opened.' },
    { t: 'Boats and crews', s: 'partner', d: 'GCC, Fire & Rescue, NDRF and fishermen volunteers, registered with phone numbers and location sharing.' },
  ] },
  { g: 'Messaging', items: [
    { t: 'SMS sender ID and templates on TRAI DLT', s: 'todo', d: 'Required for bulk SMS in India. Approval takes a few days.' },
    { t: 'WhatsApp Business number', s: 'todo', d: 'Approved message templates for warnings, check-ins and updates.' },
    { t: 'Missed-call number for basic phones', s: 'todo', d: 'A missed call marks the caller as "needs help" at their registered address.' },
    { t: 'Official public alerts stay with the government', s: 'partner', d: 'Meetpu messages enrolled homes. Public alerts go out through NDMA\'s SACHET (Common Alerting Protocol) by the authorities.' },
  ] },
  { g: 'Agreements and running it', items: [
    { t: 'MoU with GCC Zone 13 and TNSDMA', s: 'partner', d: 'Who owns the decision at each alert level, and who can see which data.' },
    { t: '1913 helpline call log feed', s: 'partner', d: 'So phone calls land in the same queue as WhatsApp and SMS.' },
    { t: 'Privacy under the DPDP Act 2023', s: 'todo', d: 'Consent at sign-up, data used only for flood response, exact location shown only to the assigned team, deleted after the season.' },
    { t: 'Hosting with fallbacks', s: 'todo', d: 'Cloud hosting, SMS-only mode when data networks fail, power backup in the control room.' },
    { t: 'Training and a mock drill', s: 'todo', d: 'One full drill in one ward before the north-east monsoon (October to December).' },
  ] },
];
const PLAN = [
  ['Week 1', 'Sign MoU with GCC Zone 13. Get drain map, shelter list and ground survey.'],
  ['Week 2', 'Order sensors. Register SMS sender ID (DLT) and WhatsApp number.'],
  ['Weeks 3–4', 'Enrol homes and the vulnerable register with residents\' associations.'],
  ['Week 5', 'Install sensors. Tune the model with 2015 and 2023 flood marks.'],
  ['Week 6', 'Mock drill in one ward, fix what broke, then go live.'],
];

async function fetchLive(): Promise<LiveData> {
  const lat = 12.9775, lon = 80.2165;
  const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=precipitation&past_days=3&forecast_days=4&timezone=Asia%2FKolkata`);
  if (!r.ok) throw new Error('forecast');
  const j = await r.json();
  const times: string[] = j.hourly.time, rain: number[] = j.hourly.precipitation.map((x: number | null) => x ?? 0);
  const nowKey = new Date().toLocaleString('sv-SE', { timeZone: IST }).slice(0, 13).replace(' ', 'T') + ':00';
  let i0 = times.indexOf(nowKey); if (i0 < 0) i0 = 72;
  const past = rain.slice(Math.max(0, i0 - 72), i0).reduce((s, x) => s + x, 0);
  const next = rain.slice(i0, i0 + 72);
  let tide: number[] = [];
  try {
    const m = await (await fetch(`https://marine-api.open-meteo.com/v1/marine?latitude=12.96&longitude=80.27&hourly=sea_level_height_msl&past_days=1&forecast_days=4&timezone=Asia%2FKolkata`)).json();
    const k = (m.hourly.time as string[]).indexOf(nowKey);
    if (k >= 0) tide = (m.hourly.sea_level_height_msl as (number | null)[]).slice(k, k + 72).map(x => x ?? 0.5);
  } catch { /* fall back to a tide cycle */ }
  if (tide.length < next.length) tide = tideCycle(next.length, new Date().getHours());
  return { input: { start: new Date(times[i0] + ':00+05:30'), rain: next, tide, pastRain: past }, fetched: new Date(), total: next.reduce((s, x) => s + x, 0) };
}

const MICHAUNG: Input = (() => {
  const m = (dem as any).michaung;
  return { start: new Date(m.start + ':00+05:30'), rain: m.rain, tide: m.tide, pastRain: 40 };
})();

/* ------------------------------------------------------------------ map layers */
const SIM_SOURCES = new Set(['zones', 'zlabels', 'flood', 'people', 'gaps', 'river', 'area', 'lasso', 'routes', 'sites', 'camps', 'inc', 'sel', 'heat', 'flights', 'waves', 'radar']);
/** keep the area clear of the panel (right), the timeline (bottom) and the key (left) */
const PAD = { top: 56, bottom: 20, left: 20, right: 20 };
const LV_LAYERS = ['lv-water', 'lv-depth', 'lv-depth-line', 'lv-hit', 'lv-outline', 'lv-stage-ring', 'lv-stage', 'lv-sensors', 'lv-sensor-label', 'lv-people', 'lv-shelters', 'lv-places', 'lv-sel', 'lv-pin'];
const LV_SOURCES = ['lv-cells', 'lv-outline', 'lv-places', 'lv-people', 'lv-shelters', 'lv-stage', 'lv-sensors', 'lv-sel', 'lv-pin'];

function useForecastLayers(mapRef: React.RefObject<MapHandle>, f: Forecast, t: number, onCell: (i: number, c: LngLat) => void, selPerson: string | null, people: Person[], vul: Set<string>, warned: Set<string>, pin: LngLat | null, picking: boolean) {
  const mapR = useRef<MLMap | null>(null);
  const [ready, setReady] = useState(false);
  const cellFC = useRef<GeoJSON.FeatureCollection<GeoJSON.Polygon> | null>(null);
  const cb = useRef(onCell); cb.current = onCell;
  const pickRef = useRef(picking); pickRef.current = picking;

  useEffect(() => {
    let alive = true, tries = 0, hidden: [string, string][] = [];
    const setup = () => {
      const map = mapRef.current?.getMap();
      if (!map) { if (alive && tries++ < 100) setTimeout(setup, 100); return; }
      mapR.current = map;
      // hide the response-room layers while the forecast is on screen
      hidden = map.getStyle().layers.filter(l => 'source' in l && SIM_SOURCES.has((l as any).source)).map(l => [l.id, (map.getLayoutProperty(l.id, 'visibility') as string) || 'visible']);
      hidden.forEach(([id]) => map.setLayoutProperty(id, 'visibility', 'none'));
      const firstSymbol = map.getStyle().layers.find(l => l.type === 'symbol')?.id;
      const E: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
      LV_SOURCES.forEach(s => { if (!map.getSource(s)) map.addSource(s, { type: 'geojson', data: E }); });
      cellFC.current = { type: 'FeatureCollection', features: AREA.cells.map(c => ({ type: 'Feature', id: c.i, properties: { i: c.i, k: c.kind, d: 0 }, geometry: { type: 'Polygon', coordinates: [c.ring] } })) };
      const add = (l: any, before?: string) => { if (!map.getLayer(l.id)) map.addLayer(l, before); };
      add({ id: 'lv-water', type: 'fill', source: 'lv-cells', filter: ['!=', ['get', 'k'], 'land'], paint: { 'fill-color': '#6fb7d4', 'fill-opacity': 0.5 } }, firstSymbol);
      add({ id: 'lv-depth', type: 'fill', source: 'lv-cells', filter: ['==', ['get', 'k'], 'land'], paint: {
        'fill-color': ['step', ['get', 'd'], '#ffffff', 0.1, '#9fcbf3', 0.3, '#4f95e3', 0.6, '#1d5cc4', 1.0, '#0b2f80'],
        'fill-opacity': ['case', ['<', ['get', 'd'], 0.1], 0, 0.72], 'fill-opacity-transition': { duration: 0 } } }, firstSymbol);
      add({ id: 'lv-depth-line', type: 'line', source: 'lv-cells', filter: ['all', ['==', ['get', 'k'], 'land'], ['>=', ['get', 'd'], 0.1]], paint: { 'line-color': '#ffffff', 'line-width': 0.5, 'line-opacity': 0.35 } }, firstSymbol);
      add({ id: 'lv-hit', type: 'fill', source: 'lv-cells', paint: { 'fill-color': '#000', 'fill-opacity': 0 } });
      add({ id: 'lv-outline', type: 'line', source: 'lv-outline', paint: { 'line-color': '#1a73e8', 'line-width': 2, 'line-dasharray': [3, 2], 'line-opacity': 0.8 } });
      add({ id: 'lv-sel', type: 'line', source: 'lv-sel', paint: { 'line-color': '#202124', 'line-width': 2.5 } });
      add({ id: 'lv-stage-ring', type: 'circle', source: 'lv-stage', paint: { 'circle-radius': 17, 'circle-color': 'rgba(26,115,232,.15)', 'circle-stroke-color': '#1a73e8', 'circle-stroke-width': 2, 'circle-opacity': ['get', 'o'], 'circle-stroke-opacity': ['get', 'o'] } });
      add({ id: 'lv-stage', type: 'symbol', source: 'lv-stage', minzoom: 14.3, layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 11.5, 'text-offset': [1.7, 0], 'text-anchor': 'left', 'text-allow-overlap': true, 'text-max-width': 10 },
        paint: { 'text-color': '#1765cc', 'text-halo-color': '#fff', 'text-halo-width': 2, 'text-opacity': ['get', 'o'] } });
      add({ id: 'lv-sensors', type: 'circle', source: 'lv-sensors', paint: { 'circle-radius': 6, 'circle-color': '#8e44d8', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
      add({ id: 'lv-sensor-label', type: 'symbol', source: 'lv-sensors', minzoom: 13.6, layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Regular'], 'text-size': 10.5, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-max-width': 11 }, paint: { 'text-color': '#6a2fa8', 'text-halo-color': '#fff', 'text-halo-width': 1.6 } });
      // every registered home: grey safe, orange water within 12 h, red water now; bigger if someone needs help to leave, blue ring once warned
      add({ id: 'lv-people', type: 'circle', source: 'lv-people', paint: {
        'circle-radius': ['case', ['==', ['get', 'sel'], 1], 9, ['==', ['get', 'v'], 1], 6, 4], 'circle-color': ['match', ['get', 's'], 'wet', '#d93025', 'soon', '#e8710a', '#5f6b76'],
        'circle-stroke-color': ['case', ['==', ['get', 'sel'], 1], '#202124', ['==', ['get', 'w'], 1], '#1a73e8', '#ffffff'], 'circle-stroke-width': ['case', ['==', ['get', 'sel'], 1], 3, ['==', ['get', 'w'], 1], 2.5, 1.5] } });
      add({ id: 'lv-pin', type: 'circle', source: 'lv-pin', paint: { 'circle-radius': 9, 'circle-color': '#202124', 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } });
      add({ id: 'lv-shelters', type: 'symbol', source: 'lv-shelters', layout: { 'icon-image': 'camp', 'icon-allow-overlap': true, 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 11.5, 'text-offset': [0, 1.6], 'text-anchor': 'top', 'text-max-width': 13, 'text-allow-overlap': true },
        paint: { 'text-color': ['get', 'color'], 'text-halo-color': '#fff', 'text-halo-width': 2 } });
      add({ id: 'lv-places', type: 'symbol', source: 'lv-places', layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 12.5, 11, 15, 14], 'text-max-width': 12, 'text-allow-overlap': false, 'text-padding': 4 },
        paint: { 'text-color': ['get', 'color'], 'text-halo-color': 'rgba(255,255,255,.95)', 'text-halo-width': 2.2 } });
      (map.getSource('lv-outline') as GeoJSONSource).setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: AREA.outline } });
      (map.getSource('lv-sensors') as GeoJSONSource).setData({ type: 'FeatureCollection', features: AREA.sensors.map(s => ({ type: 'Feature', properties: { label: `${s.n}\n(to install)` }, geometry: { type: 'Point', coordinates: s.c } })) });
      const click = (e: maplibregl.MapMouseEvent & { features?: any[] }) => { const i = e.features?.[0]?.properties?.i; if (i != null) cb.current(+i, [e.lngLat.lng, e.lngLat.lat]); };
      map.on('click', 'lv-hit', click);
      map.on('mousemove', 'lv-hit', () => { map.getCanvas().style.cursor = pickRef.current ? 'crosshair' : 'pointer'; });
      map.on('mouseleave', 'lv-hit', () => { map.getCanvas().style.cursor = ''; });
      const [[w, s], [e, n]] = AREA.bounds;
      map.fitBounds([[w, s], [e, n]], { padding: PAD, duration: 1200, pitch: 0, bearing: 0 });
      (map as any).__lvClick = click;
      setReady(true);
    };
    setup();
    return () => {
      alive = false;
      const map = mapR.current; if (!map) return;
      const click = (map as any).__lvClick; if (click) map.off('click', 'lv-hit', click);
      LV_LAYERS.forEach(l => { if (map.getLayer(l)) map.removeLayer(l); });
      LV_SOURCES.forEach(s => { if (map.getSource(s)) map.removeSource(s); });
      hidden.forEach(([id, v]) => { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', v); });
      map.getCanvas().style.cursor = '';
    };
  }, []);

  // static-per-forecast layers
  useEffect(() => {
    const map = mapR.current; if (!ready || !map) return;
    (map.getSource('lv-stage') as GeoJSONSource).setData({ type: 'FeatureCollection', features: f.staging.map(s => ({ type: 'Feature', properties: { o: 1, label: `Stage ${s.boats} boat${s.boats > 1 ? 's' : ''} here${s.by != null ? ` by ${fmtH(at(f, s.by))}` : ''}` }, geometry: { type: 'Point', coordinates: s.c } })) });
  }, [ready, f]);

  // per-hour layers
  useEffect(() => {
    const map = mapR.current, fc = cellFC.current; if (!ready || !map || !fc) return;
    const d = f.depth[Math.min(t, f.hours - 1)];
    fc.features.forEach((ft, i) => { ft.properties!.d = d[i]; });
    (map.getSource('lv-cells') as GeoJSONSource).setData(fc);
    (map.getSource('lv-people') as GeoJSONSource).setData({ type: 'FeatureCollection', features: people.map((p, k) => {
      const st = f.peopleStats[k], now = d[p.cell];
      const s = !st ? 'ok' : now >= DEPTH.knee ? 'wet' : st.reach30 != null && st.reach30 > t && st.reach30 - t <= 12 ? 'soon' : 'ok';
      return { type: 'Feature', properties: { s, sel: selPerson === p.id ? 1 : 0, v: vul.has(p.id) ? 1 : 0, w: warned.has(p.id) ? 1 : 0 }, geometry: { type: 'Point', coordinates: p.c } };
    }) });
    (map.getSource('lv-pin') as GeoJSONSource).setData(pin ? { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: pin } } : { type: 'FeatureCollection', features: [] });
    (map.getSource('lv-shelters') as GeoJSONSource).setData({ type: 'FeatureCollection', features: AREA.shelters.map((s, k) => {
      const st = f.shelterStats[k], wet = d[s.cell] >= DEPTH.ankle, risk = st.wetFrom != null;
      return { type: 'Feature', properties: { label: `${s.n.split(' · ')[0]}\n${wet ? 'Water here: do not use' : risk ? `Water from ${fmtH(at(f, st.wetFrom!))}` : 'Stays dry'}`, color: wet ? '#c5221f' : risk ? '#b06000' : '#137333' }, geometry: { type: 'Point', coordinates: s.c } };
    }) });
    const pf = AREA.places.map(p => {
      if (p.water) return { type: 'Feature', properties: { label: p.n, color: '#1b6f8c' }, geometry: { type: 'Point', coordinates: p.c } };
      const ps = f.placeStats.find(x => x.id === p.id)!; const v = ps.series[Math.min(t, f.hours - 1)];
      return { type: 'Feature', properties: { label: `${p.n}\n${v < DEPTH.ankle ? 'Dry' : `${depthWord(v)} · ${cm(v)}`}`, color: v < DEPTH.ankle ? '#3c4043' : v < DEPTH.waist ? '#1a4fa0' : '#0a2463' }, geometry: { type: 'Point', coordinates: p.c } };
    });
    (map.getSource('lv-places') as GeoJSONSource).setData({ type: 'FeatureCollection', features: pf as any });
  }, [ready, f, t, selPerson, people, warned, pin]);

  return { map: mapR, ready };
}

/* ------------------------------------------------------------------ timeline */
function Timeline({ f, t, setT, playing, setPlaying, live }: { f: Forecast; t: number; setT: (n: number) => void; playing: boolean; setPlaying: (b: boolean) => void; live: boolean }) {
  const svg = useRef<SVGSVGElement>(null);
  const W = 1000, Hh = 92, H = f.hours, bw = W / H;
  const maxR = Math.max(12, ...f.rain), maxHomes = Math.max(1000, ...f.homesWet);
  const seek = (e: React.PointerEvent) => { const r = svg.current!.getBoundingClientRect(); setT(Math.max(0, Math.min(H - 1, Math.floor(((e.clientX - r.left) / r.width) * H)))); };
  const homesPath = 'M0,' + Hh + ' ' + f.homesWet.map((v, i) => `L${(i + 0.5) * bw},${Hh - (v / maxHomes) * (Hh - 16)}`).join(' ') + ` L${W},${Hh} Z`;
  const tidePath = f.tide.map((v, i) => `${i ? 'L' : 'M'}${(i + 0.5) * bw},${Hh - 4 - Math.max(0, Math.min(1.4, v)) / 1.4 * 26}`).join(' ');
  const days: { i: number; l: string }[] = [];
  for (let i = 0; i < H; i++) { const d = at(f, i); const hh = +d.toLocaleString('en-GB', { timeZone: IST, hour: '2-digit', hour12: false }); if (hh === 0 || i === 0) days.push({ i, l: d.toLocaleString('en-IN', { timeZone: IST, weekday: 'short', day: 'numeric', month: 'short' }) }); }
  const lv = LEVELS[f.alert[t]];
  const rain24 = f.rain.slice(t, t + 24).reduce((s, x) => s + x, 0);
  return (
    <div className="lv-timeline">
      <div className="lv-tl-head">
        <button className="btn primary sm" onClick={() => { if (!playing && t >= H - 1) setT(0); setPlaying(!playing); }} aria-label={playing ? 'Pause' : 'Play'}>{playing ? <Pause size={15} /> : <Play size={15} />}{playing ? 'Pause' : 'Play the forecast'}</button>
        <b className="lv-tl-time">{fmtT(at(f, t))}</b>
        <span className="muted">{live ? (t === 0 ? 'now' : `in ${t} h`) : `hour ${t} of ${H}`}</span>
        <span className="lv-chip" style={{ background: lv.c }}>Alert: {lv.n}</span>
      </div>
      <svg ref={svg} viewBox={`0 0 ${W} ${Hh + 12}`} preserveAspectRatio="none" className="lv-tl-svg" onPointerDown={e => { (e.target as Element).setPointerCapture?.(e.pointerId); setPlaying(false); seek(e); }} onPointerMove={e => { if (e.buttons) seek(e); }}
        role="slider" aria-label="Forecast hour" aria-valuemin={0} aria-valuemax={H - 1} aria-valuenow={t} tabIndex={0}
        onKeyDown={e => { if (e.key === 'ArrowRight') setT(Math.min(H - 1, t + 1)); if (e.key === 'ArrowLeft') setT(Math.max(0, t - 1)); }}>
        {f.alert.map((a, i) => <rect key={'a' + i} x={i * bw} y={0} width={bw + 0.5} height={7} fill={LEVELS[a].c} />)}
        <path d={homesPath} fill="rgba(29,92,196,.16)" stroke="#1d5cc4" strokeWidth={1.4} vectorEffect="non-scaling-stroke" />
        {f.rain.map((r, i) => r > 0.05 && <rect key={'r' + i} x={i * bw + bw * 0.15} y={Hh - (r / maxR) * (Hh - 16)} width={bw * 0.7} height={(r / maxR) * (Hh - 16)} fill="#5aa2e8" />)}
        <path d={tidePath} fill="none" stroke="#80868b" strokeWidth={1.2} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
        {days.map(d => <line key={'d' + d.i} x1={d.i * bw} x2={d.i * bw} y1={7} y2={Hh} stroke="#d0d6dc" strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
        <rect x={t * bw} y={0} width={bw} height={Hh + 12} fill="rgba(32,33,36,.12)" />
        <line x1={(t + 0.5) * bw} x2={(t + 0.5) * bw} y1={0} y2={Hh + 12} stroke="#202124" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="lv-tl-days">{days.map(d => <span key={d.i} style={{ left: `${(d.i / H) * 100}%` }}>{d.l}</span>)}</div>
      <div className="lv-tl-key">
        <span><i style={{ background: '#5aa2e8' }} /> Rain</span>
        <span><i style={{ background: 'rgba(29,92,196,.3)', border: '1px solid #1d5cc4' }} /> Homes in water</span>
        <span><i className="dash" /> Tide</span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ panel bits */
function Signal({ icon, title, value, note, src }: { icon: ReactNode; title: string; value: ReactNode; note: ReactNode; src: string }) {
  return <div className="lv-sig"><span className="lv-sig-ic">{icon}</span><div><div className="lv-sig-top"><b>{title}</b><span className="lv-src">{src}</span></div><div className="lv-sig-val">{value}</div><small>{note}</small></div></div>;
}
const rainWord = (mm: number) => mm >= 204.5 ? 'extremely heavy (IMD)' : mm >= 115.6 ? 'very heavy (IMD)' : mm >= 64.5 ? 'heavy (IMD)' : mm >= 15.6 ? 'moderate' : mm >= 2.5 ? 'light' : 'little or none';

export function GoLive({ mapRef, onExit, onControlRoom, onTry }: { mapRef: React.RefObject<MapHandle>; onExit: () => void; onControlRoom: () => void; onTry: () => void }) {
  const [src, setSrc] = useState<Source>('michaung');
  const [tab, setTab] = useState<Tab>('people');
  const [testMm, setTestMm] = useState(220);
  const [drain, setDrain] = useState(DEFAULT_PARAMS.drain);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [live, setLive] = useState<LiveData | null>(null);
  const [liveErr, setLiveErr] = useState<string | null>(null);
  const [cell, setCell] = useState<number | null>(null);
  const [person, setPerson] = useState<string | null>(null);
  // the register: real entries typed in here, kept in this browser
  const [homes, setHomesRaw] = useState<RegHome[]>(() => loadRegister());
  const setHomes = (h: RegHome[]) => { setHomesRaw(h); saveRegister(h); };
  const [picking, setPicking] = useState(false);
  const [pin, setPin] = useState<LngLat | null>(null);
  const [phone, setPhone] = useState(''); const [ppl, setPpl] = useState(3); const [needs, setNeeds] = useState<string[]>([]);
  const [lang, setLang] = useState<'English' | 'Tamil'>('English'); const [how, setHow] = useState<'self' | 'volunteer'>('self'); const [consent, setConsent] = useState(false);
  const [formMsg, setFormMsg] = useState<string | null>(null);
  const [csv, setCsv] = useState(''); const [csvMsg, setCsvMsg] = useState<string | null>(null);
  const [warned, setWarned] = useState<Set<string>>(new Set());
  const [sent, setSent] = useState<{ at: number; level: string; n: number; people: number; text: string }[]>([]);

  useEffect(() => {
    let ok = true;
    fetchLive().then(d => { if (ok) setLive(d); }).catch(() => { if (ok) setLiveErr('Could not reach the forecast service. Check the internet connection.'); });
    const iv = setInterval(() => fetchLive().then(d => { if (ok) setLive(d); }).catch(() => {}), 60 * 60_000);
    return () => { ok = false; clearInterval(iv); };
  }, []);

  const input: Input = useMemo(() => {
    if (src === 'live' && live) return live.input;
    if (src === 'test') { const now = new Date(); now.setMinutes(0, 0, 0); return { start: now, rain: testStorm(testMm), tide: tideCycle(72, now.getHours()), pastRain: 30 }; }
    return MICHAUNG;
  }, [src, live, testMm]);
  const persons = useMemo(() => toPersons(homes, AREA), [homes]);
  const area = useMemo(() => ({ ...AREA, people: persons }), [persons]);
  const vul = useMemo(() => new Set(homes.filter(h => h.needs.length).map(h => h.id)), [homes]);
  const f = useMemo(() => runForecast(area, input, { ...DEFAULT_PARAMS, drain }), [area, input, drain]);
  useEffect(() => { setT(src === 'michaung' ? 40 : 0); setPlaying(false); setCell(null); }, [src]);
  useEffect(() => { if (t > f.hours - 1) setT(f.hours - 1); }, [f.hours]);
  useEffect(() => {
    if (!playing) return;
    const iv = setInterval(() => setT(x => { if (x >= f.hours - 1) { setPlaying(false); return x; } return x + 1; }), 260);
    return () => clearInterval(iv);
  }, [playing, f.hours]);

  const { map } = useForecastLayers(mapRef, f, t, (i, c) => { if (picking) { setPin(c); setPicking(false); setFormMsg(null); return; } setCell(i); setPerson(null); }, person, persons, vul, warned, pin, picking);
  useEffect(() => {
    const m = map.current; if (!m || !m.getSource('lv-sel')) return;
    const c = cell != null ? AREA.cells[cell] : null;
    (m.getSource('lv-sel') as GeoJSONSource).setData(c ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: c.ring } } : { type: 'FeatureCollection', features: [] });
  }, [cell, map.current]);
  const fly = (c: [number, number], z = 15.2) => map.current?.flyTo({ center: c, zoom: z, duration: 900, padding: PAD as any });

  const isLive = src === 'live';
  const warnStart = f.alert.findIndex(a => a >= 2);
  const firstKnee = f.firstWet;
  const lead = warnStart >= 0 && firstKnee != null ? firstKnee - warnStart : null;
  const homeById = useMemo(() => Object.fromEntries(homes.map(h => [h.id, h])), [homes]);
  // registered homes that get knee-deep water, soonest first; people who need help to leave come first
  const wetHomes = persons.map((p, k) => ({ p, s: f.peopleStats[k], h: homeById[p.id] })).filter(x => x.s && x.s.reach30 != null).sort((a, b) => a.s.reach30! - b.s.reach30!);
  const atRisk = wetHomes.filter(x => x.h?.needs.length);
  const places = AREA.places.filter(p => !p.water).map(p => ({ p, s: f.placeStats.find(x => x.id === p.id)! })).sort((a, b) => (a.s.firstWet ?? 1e9) - (b.s.firstWet ?? 1e9) || b.s.peak - a.s.peak);
  const peakHomes = f.homesWet[f.peakHour];
  const rain24 = f.rain.slice(t, t + 24).reduce((s, x) => s + x, 0);
  const lakeRise = Math.max(0, f.level[t] - f.level[0]);
  const ladder = f.alert[t];
  const total = f.rain.reduce((s, x) => s + x, 0);
  const selCell = cell != null ? AREA.cells[cell] : null;
  const setupCounts = SETUP.flatMap(g => g.items).reduce((m, i) => { m[i.s] = (m[i.s] || 0) + 1; return m; }, {} as Record<St, number>);
  const setupTotal = SETUP.flatMap(g => g.items).length;
  const firstShelter = AREA.shelters.find((s, k) => f.shelterStats[k].wetFrom == null)?.n ?? 'see the map';
  const worst = places.filter(x => x.s.firstKnee != null).slice(0, 3).map(x => x.p.n).join(', ') || 'low-lying streets';
  const firstWaist = f.maxDepth.findIndex(v => v >= DEPTH.waist);
  const rainStart = f.rain.findIndex(v => v >= 4);
  // each message names the time that matters at that level
  const levelTime = [null, rainStart, firstKnee, atRisk[0]?.s.moveBy ?? null, firstWaist >= 0 ? firstWaist : null, null];
  const [confirmClear, setConfirmClear] = useState(false);
  const placeOf = (c: LngLat) => { let b = AREA.cells[0], bd = Infinity; AREA.cells.forEach(x => { const d = (x.c[0] - c[0]) ** 2 + (x.c[1] - c[1]) ** 2; if (d < bd) { bd = d; b = x; } }); return b.place; };
  const addHome = () => {
    const ph = cleanPhone(phone);
    if (!pin) { setFormMsg('Pin the home on the map first.'); return; }
    if (!inside(AREA, pin)) { setFormMsg('That spot is outside the pilot area.'); return; }
    if (!ph) { setFormMsg('Enter a 10-digit mobile number.'); return; }
    if (!consent) { setFormMsg('The resident has to agree before details are stored.'); return; }
    if (homes.some(h => h.phone === ph)) { setFormMsg('This number is already registered.'); return; }
    setHomes([{ id: newId(), phone: ph, c: pin, people: ppl, needs, lang, src: how, at: new Date().toISOString() }, ...homes]);
    setPin(null); setPhone(''); setNeeds([]); setPpl(3); setConsent(false); setFormMsg('Added. It is on the map now.');
  };
  const importCsv = () => {
    const r = parseCsv(csv, AREA);
    const fresh = r.ok.filter(h => !homes.some(x => x.phone === h.phone));
    setHomes([...fresh, ...homes]);
    setCsvMsg(`${fresh.length} added${r.ok.length - fresh.length ? `, ${r.ok.length - fresh.length} already registered` : ''}${r.bad.length ? `, ${r.bad.length} skipped (${r.bad.slice(0, 2).join('; ')})` : ''}.`);
    if (fresh.length) setCsv('');
  };
  const estByPlace = useMemo(() => { const m: Record<string, number> = {}; AREA.cells.forEach(c => { if (c.kind === 'land') m[c.place] = (m[c.place] || 0) + c.homes; }); return m; }, []);
  const regByPlace = persons.reduce((m, p) => { m[p.place] = (m[p.place] || 0) + 1; return m; }, {} as Record<string, number>);
  const peopleCount = homes.reduce((a, h) => a + h.people, 0);
  // who gets the warning: registered homes whose block takes water within the next 24 hours
  const horizon = Math.min(f.hours - 1, t + 24);
  const recips = persons.filter(p => { for (let k = t; k <= horizon; k++) if (f.depth[k][p.cell] >= DEPTH.ankle) return true; return false; });
  const recipPeople = recips.reduce((a, p) => a + (homeById[p.id]?.people || 0), 0);
  const fill = (m: string, k: number) => { const tt = levelTime[k]; return m.replace('{time}', tt != null && tt >= 0 ? fmtH(at(f, tt)) : 'later today').replace('{places}', worst).replace('{shelter}', firstShelter).replace('{person}', 'your family member'); };

  return (
    <>
      <aside className="lv-panel" aria-label="Prototype: Velachery">
        <header className="lv-head">
          <div>
            <span className="lv-kicker"><Radio size={13} aria-hidden /> Prototype · pilot area</span>
            <h2>Velachery</h2>
          </div>
          <button className="icon-btn" onClick={onExit} aria-label="Close go-live view"><X size={18} /></button>
        </header>
        <div className="lv-src-switch" role="radiogroup" aria-label="Rain input">
          {([['live', 'Live forecast'], ['michaung', 'Michaung 2023'], ['test', 'Test storm']] as [Source, string][]).map(([k, l]) => (
            <button key={k} role="radio" aria-checked={src === k} className={src === k ? 'on' : ''} onClick={() => setSrc(k)}>{l}</button>))}
        </div>
        {src === 'live' && <p className="lv-note">{live ? <><span className="lv-dot" /> Updated {fmtH(live.fetched)}{live.total < 20 ? ' · little rain this week, so no flooding' : ''}</> : liveErr ? <><AlertTriangle size={13} aria-hidden /> Forecast unavailable. Showing Michaung 2023.</> : 'Loading the live forecast…'}</p>}
        {src === 'michaung' && <p className="lv-note">Real hourly rain and tide, 2–5 Dec 2023 · press Play</p>}
        {src === 'test' && <div className="lv-note lv-test"><label>Rain in 24 hours: <b>{testMm} mm</b><input type="range" min={40} max={500} step={10} value={testMm} onChange={e => setTestMm(+e.target.value)} /></label></div>}

        <nav className="lv-tabs" role="tablist">
          {([['people', '1 People'], ['predict', '2 Predict'], ['warn', '3 Warn'], ['prepare', 'Prepare'], ['measure', 'Measure']] as [Tab, string][]).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>))}
        </nav>

        <div className="lv-body">
          {tab === 'people' && <>
            <div className="lv-reg-sum">
              <div><b>{fmtN(homes.length)}</b><small>{homes.length === 1 ? 'home' : 'homes'} registered</small></div>
              <div><b>{fmtN(peopleCount)}</b><small>people</small></div>
              <div><b>{vul.size}</b><small>need help to leave</small></div>
            </div>

            <h3>Add a home</h3>
            <div className="lv-form">
              <button className={`lv-pick ${picking ? 'on' : ''} ${pin ? 'set' : ''}`} onClick={() => { setPicking(!picking); setFormMsg(null); }}>
                <Crosshair size={16} aria-hidden /> {picking ? 'Click the home on the map…' : pin ? `Pinned near ${placeOf(pin)} · change` : 'Pin the home on the map'}</button>
              <label className="lv-field">Mobile number<input value={phone} onChange={e => setPhone(e.target.value)} inputMode="tel" placeholder="10-digit mobile" /></label>
              <div className="lv-field-row"><span>People at home</span>
                <span className="lv-step"><button onClick={() => setPpl(Math.max(1, ppl - 1))} aria-label="Fewer"><Minus size={14} /></button><b>{ppl}</b><button onClick={() => setPpl(Math.min(30, ppl + 1))} aria-label="More"><Plus size={14} /></button></span></div>
              <div className="lv-field">Needs help to leave?
                <div className="lv-chips">{NEEDS.map(([k, l]) => <button key={k} aria-pressed={needs.includes(k)} className={needs.includes(k) ? 'on' : ''} onClick={() => setNeeds(needs.includes(k) ? needs.filter(x => x !== k) : [...needs, k])}>{l}</button>)}</div></div>
              <div className="lv-field-row"><span>Messages in</span>
                <span className="lv-seg">{(['English', 'Tamil'] as const).map(x => <button key={x} className={lang === x ? 'on' : ''} onClick={() => setLang(x)}>{x}</button>)}</span></div>
              <div className="lv-field-row"><span>Added by</span>
                <span className="lv-seg">{([['self', 'Resident'], ['volunteer', 'Volunteer']] as const).map(([k, l]) => <button key={k} className={how === k ? 'on' : ''} onClick={() => setHow(k)}>{l}</button>)}</span></div>
              <label className="lv-consent"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} /> The resident agrees these details are used only for flood alerts and rescue.</label>
              {formMsg && <p className={`lv-formmsg ${formMsg.startsWith('Added') ? 'ok' : ''}`} role="status">{formMsg}</p>}
              <button className="btn primary" onClick={addHome}>Add to register</button>
            </div>

            <details className="lv-more"><summary><Upload size={14} aria-hidden /> Import a ward list (CSV)</summary>
              <textarea className="lv-csv" value={csv} onChange={e => setCsv(e.target.value)} rows={4} placeholder={'phone, latitude, longitude, people, needs\n9840012345, 12.9642, 80.2128, 4, bedridden'} aria-label="CSV rows" />
              <div className="lv-csv-act"><button className="btn sm" onClick={importCsv} disabled={!csv.trim()}>Import</button>{csvMsg && <small role="status">{csvMsg}</small>}</div>
            </details>

            <h3>Coverage by neighbourhood</h3>
            <ul className="lv-cov">{AREA.places.filter(p => !p.water).map(p => { const r = regByPlace[p.n] || 0, e = estByPlace[p.n] || 1; const pc = Math.min(100, (r / e) * 100); return (
              <li key={p.id}><span>{p.n}</span><span className="lv-cov-bar"><i style={{ width: `${Math.max(pc, r ? 2 : 0)}%` }} /></span><small>{r} of ~{fmtN(Math.round(e / 10) * 10)}</small></li>); })}</ul>

            <h3>Register <span className="muted">· newest first</span></h3>
            {homes.length === 0 ? <div className="lv-empty"><p>No homes yet. Add one above, import a list, or load sample homes to try the next steps.</p>
              <button className="btn sm" onClick={() => setHomes(sampleHomes(AREA))}>Load 60 sample homes</button></div>
            : <>
              <ul className="lv-list lv-reg">{homes.slice(0, 8).map(h => (
                <li key={h.id}><button onClick={() => { setPerson(h.id); fly(h.c, 16); }} className={person === h.id ? 'on' : ''}>
                  <span className={`lv-sw round ${h.needs.length ? 'vul' : ''}`} style={{ background: h.needs.length ? '#e8710a' : '#5f6b76' }} />
                  <span className="grow"><b>{maskPhone(h.phone)} · {h.people} {h.people === 1 ? 'person' : 'people'}</b><small>{placeOf(h.c)}{h.needs.length ? ` · ${h.needs.map(x => NEED_LABEL[x]).join(', ')}` : ''} · {SRC_LABEL[h.src]}</small></span></button>
                  <button className="icon-btn sm" aria-label="Remove from register" onClick={() => setHomes(homes.filter(x => x.id !== h.id))}><Trash2 size={14} /></button></li>))}</ul>
              {homes.length > 8 && <p className="muted small">+ {homes.length - 8} more</p>}
              <div className="lv-reg-act">
                {confirmClear ? <><span className="small">Remove all {homes.length} homes?</span><button className="btn sm" onClick={() => { setHomes([]); setWarned(new Set()); setSent([]); setConfirmClear(false); }}>Yes, clear</button><button className="btn sm" onClick={() => setConfirmClear(false)}>Keep</button></>
                  : <><button className="btn sm" onClick={() => setTab('predict')}>Next: predict →</button>{!homes.some(h => h.src === 'sample') && <button className="btn sm" onClick={() => setHomes([...homes, ...sampleHomes(AREA)])}>Add 60 sample homes</button>}<button className="btn sm ghost" onClick={() => setConfirmClear(true)}>Clear register</button></>}
              </div></>}
          </>}

          {selCell && tab === 'predict' && (() => {
            const series = f.depth.map(d => d[selCell.i]); const pk = Math.max(...series); const w = series.findIndex(v => v >= DEPTH.ankle);
            return <div className="lv-cellcard">
              <div className="lv-cc-top"><b>{selCell.kind === 'land' ? `Block near ${selCell.place}` : selCell.place}</b><button className="icon-btn sm" onClick={() => setCell(null)} aria-label="Close"><X size={15} /></button></div>
              {selCell.kind === 'land' ? <div className="lv-cc-grid">
                <div><small>Now</small><b style={{ color: DEPTH_COLOR(series[t]) }}>{series[t] < DEPTH.ankle ? 'Dry' : cm(series[t])}</b></div>
                <div><small>Deepest</small><b style={{ color: DEPTH_COLOR(pk) }}>{pk < DEPTH.ankle ? 'Dry' : cm(pk)}</b></div>
                <div><small>Wet from</small><b>{w < 0 ? '—' : fmtH(at(f, w))}</b></div>
                <div><small>Homes</small><b>{selCell.homes}</b></div>
              </div> : <small className="muted">Natural water storage.</small>}
            </div>;
          })()}

          {tab === 'predict' && <>
            <div className={`lv-verdict ${peakHomes > 0 ? 'bad' : 'ok'}`}>
              {peakHomes > 0 ? <>
                <b>{f.firstWet != null ? `Knee-deep from ${fmtT(at(f, f.firstWet))}` : 'Street water expected'}</b>
                <span>About {fmtN(Math.round(peakHomes / 100) * 100)} homes affected at the peak{lead != null ? ` · warning ${lead} h ahead` : ''}</span>
                <span>{homes.length ? `${wetHomes.length} of ${homes.length} registered homes get knee-deep water` : 'No homes registered yet: add them in People'}</span>
              </> : <><b>No flooding expected</b><span>{Math.round(total)} mm of rain in the next {f.hours} h</span></>}
            </div>

            <div className="lv-inputs">
              <div><small>Rain, next 24 h</small><b>{Math.round(rain24)} mm</b></div>
              <div><small>Ground soaked</small><b>{Math.round(f.wetness[t] * 100)}%</b></div>
              <div><small>Sea level</small><b>{f.tide[t]?.toFixed(1)} m{f.tide[t] > 0.6 ? ' · high' : ''}</b></div>
              <div><small>Drains</small><b>{drain} mm/h</b><input type="range" min={2} max={15} step={1} value={drain} onChange={e => setDrain(+e.target.value)} aria-label="Drain capacity" /></div>
            </div>

            <h3>Streets</h3>
            <ul className="lv-list">{places.filter(x => x.s.peak >= DEPTH.ankle).map(({ p, s }) => (
              <li key={p.id}><button onClick={() => { fly(p.c, 15); setCell(null); }}>
                <span className="lv-sw" style={{ background: DEPTH_COLOR(s.peak) }} />
                <span className="grow"><b>{p.n}</b><small>from {fmtH(at(f, s.firstWet!))}</small></span>
                <span className="lv-depth" style={{ color: DEPTH_COLOR(s.peak) }}>{depthWord(s.peak).replace(' or more', '+')}</span></button></li>))}
              {!places.some(x => x.s.peak >= DEPTH.ankle) && <li className="lv-calm">All streets stay dry.</li>}</ul>

            {atRisk.length > 0 && <><h3>Move first <span className="muted">· {atRisk.length}</span></h3>
              <ul className="lv-list">{atRisk.slice(0, 5).map(({ p, s }) => (
                <li key={p.id}><button className={person === p.id ? 'on' : ''} onClick={() => { setPerson(p.id); setCell(null); fly(p.c, 15.6); }}>
                  <span className="lv-sw round" style={{ background: s.reach30! <= t ? '#d93025' : '#e8710a' }} />
                  <span className="grow"><b>{p.label}</b><small>{p.place}{homeById[p.id] ? ` · ${maskPhone(homeById[p.id].phone)}` : ''}</small></span>
                  <span className="lv-depth"><small>by</small>{fmtH(at(f, s.moveBy!))}</span></button></li>))}</ul></>}

            <h3>Shelters</h3>
            <ul className="lv-list">{AREA.shelters.map((s, k) => { const st = f.shelterStats[k]; return (
              <li key={s.id}><button onClick={() => fly(s.c, 15.4)}>
                {st.wetFrom == null ? <CheckCircle2 size={16} color="#1e8e3e" aria-hidden /> : <AlertTriangle size={16} color="#c5221f" aria-hidden />}
                <span className="grow"><b>{s.n.split(' · ')[1] || s.n}</b></span>
                <span className="lv-depth" style={{ color: st.wetFrom == null ? '#137333' : '#c5221f' }}>{st.wetFrom == null ? 'Dry' : `Floods ${fmtH(at(f, st.wetFrom))}`}</span></button></li>); })}</ul>

            {atRisk.length === 0 && <><h3>Move first</h3><p className="lv-calm">{vul.size ? 'Nobody who needs help to leave gets water in this forecast.' : 'Nobody on the register needs help to leave yet.'}</p></>}

            {f.staging.length > 0 && <><h3>Boats wait at</h3>
              <ul className="lv-list">{f.staging.map((s, k) => (
                <li key={k}><button onClick={() => fly(s.c, 15)}><Ship size={16} color="#1a73e8" aria-hidden />
                  <span className="grow"><b>{s.near}</b><small>{s.boats} boat{s.boats > 1 ? 's' : ''}</small></span>
                  <span className="lv-depth"><small>by</small>{s.by != null ? fmtH(at(f, s.by)) : '—'}</span></button></li>))}</ul></>}

            <details className="lv-more"><summary>How it works</summary>
              <ol className="lv-how">
                <li>Rain on the area, plus run-off from higher ground.</li>
                <li>Minus what the drains carry each hour (less at high tide).</li>
                <li>What's left fills the lowest ground first, block by block.</li>
                <li>Re-runs every hour, 72 hours ahead.</li>
              </ol>
              <p className="muted small">Limits: 90 m satellite height includes rooftops, so dense blocks are under-predicted; drain capacity is assumed. Go-live needs a ground survey and tuning with past flood marks.</p>
            </details>
          </>}

          {tab === 'warn' && <>
            <div className="lv-now" style={{ borderColor: LEVELS[ladder].c }}>
              <small>{fmtT(at(f, t))}</small><b style={{ color: LEVELS[ladder].c }}>{LEVELS[ladder].n}</b>
              <span className="small">{LEVELS[ladder].who}</span>
              <ul>{LEVELS[ladder].act.map(a => <li key={a}>{a}</li>)}</ul>
            </div>

            {homes.length === 0 ? <div className="lv-empty"><p>Nobody to warn yet: the register is empty.</p><button className="btn sm" onClick={() => setTab('people')}>Add homes in People</button></div> : <>
              <div className="lv-reg-sum">
                <div><b>{recips.length}</b><small>{recips.length === 1 ? 'home gets' : 'homes get'} water in 24 h</small></div>
                <div><b>{fmtN(recipPeople)}</b><small>people</small></div>
                <div><b>{recips.filter(p => vul.has(p.id)).length}</b><small>need help to leave</small></div>
              </div>
              {LEVELS[ladder].msg && recips.length > 0 ? <>
                <div className="lv-msg"><small>Message to these homes · SMS and WhatsApp, in their language</small><q>{fill(LEVELS[ladder].msg!, ladder)}</q></div>
                <button className="btn primary" onClick={() => {
                  setWarned(new Set([...warned, ...recips.map(p => p.id)]));
                  setSent([{ at: t, level: LEVELS[ladder].n, n: recips.length, people: recipPeople, text: fill(LEVELS[ladder].msg!, ladder) }, ...sent]);
                }}><Send size={15} aria-hidden /> Send to {recips.length} homes</button>
                <p className="muted small">Prototype: messages are logged here, not delivered. Going live needs the SMS sender ID and WhatsApp number.</p>
              </> : <p className="lv-calm">{recips.length ? 'No message at this alert level. Move the timeline to a later hour.' : 'No registered home gets water in the next 24 hours.'}</p>}

              {recips.length > 0 && <><h3>Who receives it</h3>
                <ul className="lv-list">{recips.slice(0, 6).map(p => { const h = homeById[p.id]; return (
                  <li key={p.id}><button onClick={() => { setPerson(p.id); fly(p.c, 16); }}>
                    <span className="lv-sw round" style={{ background: warned.has(p.id) ? '#1a73e8' : h?.needs.length ? '#e8710a' : '#5f6b76' }} />
                    <span className="grow"><b>{h ? maskPhone(h.phone) : p.id} · {p.place}</b><small>{h?.needs.length ? h.needs.map(x => NEED_LABEL[x]).join(', ') : `${h?.people || 1} people`} · {h?.lang}</small></span>
                    {warned.has(p.id) && <span className="lv-depth" style={{ color: '#1765cc' }}>Warned</span>}</button></li>); })}</ul>
                {recips.length > 6 && <p className="muted small">+ {recips.length - 6} more</p>}</>}

              {sent.length > 0 && <><h3>Sent</h3>
                <ul className="lv-sent">{sent.map((x, k) => <li key={k}><b>{fmtH(at(f, x.at))} · {x.level}</b><span>{x.n} homes · {x.people} people</span></li>)}</ul></>}
            </>}

            <h3>Alert levels</h3>
            <ol className="lv-steps">{LEVELS.map((l, k) => {
              const from = f.alert.findIndex(a => a >= k);
              return <li key={l.n} className={k === ladder ? 'now' : k < ladder ? 'past' : ''} style={{ ['--lc' as any]: l.c }}>
                <details><summary><span className="lv-ld-n">{k}</span><b>{l.n}</b><span className="muted small">{k === 0 ? '' : from >= 0 ? fmtH(at(f, from)) : '—'}</span></summary>
                  <p className="small">{l.when}</p></details></li>;
            })}</ol>
            {ladder === 5 && <button className="btn sm" onClick={onControlRoom}><LifeBuoy size={14} aria-hidden /> Rescue: open the control room</button>}
          </>}

          {tab === 'prepare' && <>
            <div className="lv-ready">
              <div className="story-bar">{(['ready', 'partner', 'install', 'todo'] as St[]).map(s => <i key={s} style={{ width: `${((setupCounts[s] || 0) / setupTotal) * 100}%`, background: ST_META[s].c }} />)}</div>
              <div className="story-key">{(['ready', 'partner', 'install', 'todo'] as St[]).map(s => <span key={s}><i style={{ background: ST_META[s].c }} />{setupCounts[s] || 0} {ST_META[s].t.toLowerCase()}</span>)}</div>
            </div>
            {SETUP.map(g => <div key={g.g} className="lv-setup"><h3>{g.g}</h3><ul>{g.items.map(i => (
              <li key={i.t}><details><summary>{i.s === 'ready' ? <CheckCircle2 size={16} color="#1e8e3e" aria-hidden /> : <CircleDashed size={16} color={ST_META[i.s].c} aria-hidden />}
                <b>{i.t}</b><span className="lv-st" style={{ color: ST_META[i.s].c }}>{ST_META[i.s].t}</span></summary><small>{i.d}</small></details></li>))}</ul></div>)}
            <h3>Six weeks to go live</h3>
            <ol className="lv-plan">{PLAN.map(([w, d]) => <li key={w}><b>{w}</b><span>{d}</span></li>)}</ol>
          </>}

          {tab === 'measure' && <>
            <table className="lv-kpi"><thead><tr><th>Measure</th><th>Target</th><th>Now</th></tr></thead><tbody>
              <tr><td>Warning before knee-deep water</td><td>12 h+</td><td className={lead != null && lead >= 12 ? 'ok' : lead != null ? 'bad' : ''}>{lead != null ? `${lead} h` : '—'}</td></tr>
              <tr><td>Flooded streets that were forecast</td><td>80%+</td><td className="na">after</td></tr>
              <tr><td>False alarms</td><td>≤ 30%</td><td className="na">after</td></tr>
              <tr><td>Vulnerable people moved in time</td><td>100%</td><td>{atRisk.length} to move</td></tr>
              <tr><td>Homes accounted for in 2 h</td><td>80%+</td><td className="na">live</td></tr>
              <tr><td>SOS answered</td><td>&lt; 2 min</td><td className="na">live</td></tr>
              <tr><td>SOS → team assigned</td><td>&lt; 10 min</td><td className="na">live</td></tr>
              <tr><td>SOS → rescued (critical)</td><td>&lt; 60 min</td><td className="na">live</td></tr>
              <tr><td>Families told the outcome</td><td>100%</td><td className="na">live</td></tr>
            </tbody></table>
            <p className="muted small">After each storm: forecast vs reported depth, per ward, within 7 days.</p>
          </>}
        </div>
      </aside>

      <Timeline f={f} t={t} setT={setT} playing={playing} setPlaying={setPlaying} live={isLive} />

      <div className="lv-legend" aria-label="Map key">
        <span><i style={{ background: '#9fcbf3' }} />Ankle</span>
        <span><i style={{ background: '#4f95e3' }} />Knee</span>
        <span><i style={{ background: '#1d5cc4' }} />Waist</span>
        <span><i style={{ background: '#0b2f80' }} />Chest+</span>
        <span><i className="dot" style={{ background: '#e8710a' }} />Move first</span>
        <span><i className="ring" />Boats wait</span>
      </div>
    </>
  );
}
