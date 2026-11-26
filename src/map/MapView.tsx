import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import maplibregl, { GeoJSONSource, Map as MLMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { sim, HH, VUL_TYPES, Incident, Team } from '../sim/engine';
import { LngLat, ahead, blob, ellipse, off } from '../sim/geo';
import { GAP_META } from '../ui/gaps';
import { sevOf } from '../sim/triage';
import { PIN_SVG, TEAM_SVG } from '../ui/icons';

export type SelRef = { type: 'incident' | 'zone' | 'site' | 'team' | 'camp'; id: string } | null;
export interface Layers { people: boolean; flood: boolean; zones: boolean; teams: boolean; heat: boolean; radar: boolean; satellite: boolean }
/** What a guided story is pointing at. Everything else on the map is dimmed. */
export interface MapFocus { inc?: string | null; team?: string | null; zone?: string | null }
export interface MapHandle {
  flyTo: (c: LngLat, zoom?: number) => void;
  fitArea: (poly: LngLat[]) => void;
  fitPoints: (pts: LngLat[], maxZoom?: number) => void;
  /** The underlying map, for views that draw their own layers (the go-live forecast). */
  getMap: () => MLMap | null;
}
interface Props {
  selected: SelRef; onSelect: (r: SelRef) => void; tool: 'pan' | 'lasso'; onLasso: (poly: LngLat[]) => void; onCancelTool: () => void;
  area: LngLat[] | null; layers: Layers; scenarioId: string; gapsMode: boolean; focus: MapFocus | null; storyMode: boolean;
  /** "Click where you are" while testing as a resident */
  picking?: boolean; onPick?: (c: LngLat) => void; here?: LngLat | null; tryMode?: boolean;
}

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
const PEOPLE_COLOR = ['match', ['get', 's'], HH.UNKNOWN, '#b9c2c9', HH.UNREACHED, '#7d8a95', HH.SAFE, '#1e8e3e', HH.NEED, '#d93025', HH.RESCUED, '#1a73e8', HH.SILENT, '#8e44d8', '#b9c2c9'];
const TEAM_COLOR: Record<string, string> = { boat: '#1a73e8', tractor: '#8a5a00', ambulance: '#d93025', foot: '#1e8e3e' };
/** Route colours carry meaning, not team type: blue = help on the way, green = taking people to safety. */
const ROUTE_COLOR: Record<string, string> = { out: '#1a73e8', drop: '#1e8e3e', stage: '#80868b' };
// "Marching ants" dash steps, so a route visibly flows towards where the team is going
const DASH: number[][] = [[0, 4, 3], [0.5, 4, 2.5], [1, 4, 2], [1.5, 4, 1.5], [2, 4, 1], [2.5, 4, 0.5], [3, 4, 0], [0, 0.5, 3, 3.5], [0, 1, 3, 3], [0, 1.5, 3, 2.5], [0, 2, 3, 2], [0, 2.5, 3, 1.5], [0, 3, 3, 1], [0, 3.5, 3, 0.5]];

const NEED_WORD: Record<string, string> = { labour: 'In labour', oxygen: 'On oxygen', dialysis: 'Needs dialysis', injury: 'Injured', emerg: 'Medical emergency', bedridden: 'Bedridden', elderly: 'Elderly', infant: 'Child', pregnant: 'Pregnant', trapped: 'Trapped', noroad: 'No road' };
const NEED_ORDER = ['labour', 'oxygen', 'dialysis', 'injury', 'emerg', 'bedridden', 'elderly', 'infant', 'pregnant', 'trapped', 'noroad'];
const mins = (m: number) => { m = Math.max(0, Math.round(m)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const shortName = (n: string) => n.replace(/ (Corporation School|Corporation|relief camp|School|Community Hall)$/i, '').replace(/^Govt\.? /, '');

function pinNeeds(i: Incident) {
  if (i.cat === 'patrol') return 'Area patrol';
  const w = NEED_ORDER.filter(k => i.flags.has(k) && !(k === 'pregnant' && i.flags.has('labour'))).map(k => NEED_WORD[k]);
  if (i.depth === 'waist' || i.depth === 'chest') w.push(`${i.depth[0].toUpperCase()}${i.depth.slice(1)}-deep`);
  return w.slice(0, 2).join(' · ') || (i.cat === 'supplies' ? 'Needs supplies' : 'Needs help');
}
function etaLeft(t: Team | undefined) { return t?.trip ? Math.max(1, Math.round(t.trip.start + t.trip.dur - sim.tf)) : null; }

function glyph(draw: (c: CanvasRenderingContext2D) => void, size = 44) {
  const cv = document.createElement('canvas'); cv.width = size; cv.height = size;
  const c = cv.getContext('2d')!; draw(c); return c.getImageData(0, 0, size, size);
}
function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
function addIcons(map: MLMap) {
  const badge = (bg: string, fg: string, letter: string) => glyph(c => {
    c.shadowColor = 'rgba(0,0,0,.35)'; c.shadowBlur = 4; c.shadowOffsetY = 1;
    roundRect(c, 4, 4, 36, 36, 9); c.fillStyle = bg; c.fill(); c.shadowColor = 'transparent';
    c.lineWidth = 3; c.strokeStyle = '#fff'; c.stroke();
    c.fillStyle = fg; c.font = '700 20px Inter, Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(letter, 22, 23);
  });
  map.addImage('site-hospital', badge('#ffffff', '#d93025', 'H'), { pixelRatio: 2 });
  map.addImage('site-dialysis', badge('#ffffff', '#d93025', 'D'), { pixelRatio: 2 });
  map.addImage('site-elders', badge('#ffffff', '#d93025', 'E'), { pixelRatio: 2 });
  map.addImage('site-transit', badge('#ffffff', '#3c4043', 'T'), { pixelRatio: 2 });
  map.addImage('camp', glyph(c => {
    c.shadowColor = 'rgba(0,0,0,.35)'; c.shadowBlur = 4; c.shadowOffsetY = 1;
    roundRect(c, 4, 4, 36, 36, 9); c.fillStyle = '#1e8e3e'; c.fill(); c.shadowColor = 'transparent'; c.lineWidth = 3; c.strokeStyle = '#fff'; c.stroke();
    c.fillStyle = '#fff'; c.beginPath(); c.moveTo(22, 11); c.lineTo(34, 32); c.lineTo(10, 32); c.closePath(); c.fill();
    c.fillStyle = '#1e8e3e'; c.beginPath(); c.moveTo(22, 21); c.lineTo(27, 32); c.lineTo(17, 32); c.closePath(); c.fill();
  }), { pixelRatio: 2 });
}

type Pin = { mk: maplibregl.Marker; el: HTMLElement; html: string; cls: string; doneAt?: number };
type Snap = { seek: number; inc: Map<string, { st: string; n: number }>; zones: Map<string, { c: boolean; s: boolean; r: boolean }>; teams: Map<string, { st: string; people: number; camp: string | null }> };

/** Frame every zone of the current scenario inside the map's own area. */
function fitScenario(map: MLMap) {
  const zs = sim.sc.zones; if (!zs.length) return;
  map.resize(); // measure the map's own grid cell first
  const b = new maplibregl.LngLatBounds(zs[0].c, zs[0].c);
  zs.forEach(z => { const dx = z.rx / (111320 * Math.cos((z.c[1] * Math.PI) / 180)), dy = z.ry / 110540; b.extend([z.c[0] - dx, z.c[1] - dy]); b.extend([z.c[0] + dx, z.c[1] + dy]); });
  map.fitBounds(b, { padding: { top: 60, bottom: 50, left: 40, right: 40 }, duration: 0, maxZoom: 13.2 });
}

const MapView = forwardRef<MapHandle, Props>(function MapView(props, ref) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const ready = useRef(false);
  const propsRef = useRef(props); propsRef.current = props;
  const markers = useRef<Record<string, maplibregl.Marker>>({});
  const pins = useRef<Record<string, Pin>>({});
  const lasso = useRef<LngLat[] | null>(null);
  const radarUrl = useRef<string | null>(null);
  const hover = useRef<maplibregl.Popup | null>(null);
  const [loaded, setLoaded] = useState(false);
  const refreshRef = useRef<(force?: boolean) => void>(() => {});

  const pad = () => {
    // panels are docked beside the map now, so the map only needs a little breathing room
    return { top: 70, bottom: 60, left: 60, right: 60 };
  };
  useImperativeHandle(ref, () => ({
    getMap: () => (ready.current ? mapRef.current : null),
    flyTo: (c, zoom) => mapRef.current?.flyTo({ center: c, zoom: zoom ?? Math.max(mapRef.current.getZoom(), 14.5), duration: 900, essential: true }),
    fitArea: poly => {
      const b = new maplibregl.LngLatBounds(poly[0], poly[0]); poly.forEach(p => b.extend(p));
      mapRef.current?.fitBounds(b, { padding: 70, duration: 700, maxZoom: 15.5 });
    },
    fitPoints: (pts, maxZoom = 15.3) => {
      const map = mapRef.current; if (!map || !pts.length) return;
      const b = new maplibregl.LngLatBounds(pts[0], pts[0]); pts.forEach(p => b.extend(p));
      map.fitBounds(b, { padding: pad(), duration: 1400, maxZoom, essential: true });
    },
  }));

  /* ---------- create the map once ---------- */
  useEffect(() => {
    ready.current = false;
    const sc = sim.sc;
    const map = new maplibregl.Map({
      container: el.current!, style: 'https://tiles.openfreemap.org/styles/positron',
      center: sc.view.c, zoom: sc.view.z, attributionControl: { compact: true }, maxPitch: 60,
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');
    hover.current = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 14, className: 'map-tip' });
    const box = map.getContainer();
    const zoomClass = () => { const z = map.getZoom(); box.classList.toggle('z-far', z < 12.2); box.classList.toggle('z-mid', z >= 12.2 && z < 13.3); box.classList.toggle('z-near', z >= 13.3); };
    map.on('zoom', zoomClass); zoomClass();

    map.on('load', () => {
      fitScenario(map); requestAnimationFrame(() => fitScenario(map));
      addIcons(map);
      const firstSymbol = map.getStyle().layers.find(l => l.type === 'symbol')?.id;
      map.addSource('sat', { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, maxzoom: 19, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics' });
      map.addLayer({ id: 'sat', type: 'raster', source: 'sat', layout: { visibility: 'none' } }, firstSymbol);
      ['zones', 'zlabels', 'flood', 'people', 'gaps', 'river', 'area', 'lasso', 'routes', 'sites', 'camps', 'inc', 'sel', 'heat', 'flights', 'waves'].forEach(s => map.addSource(s, { type: 'geojson', data: EMPTY }));
      map.addLayer({ id: 'zones-fill', type: 'fill', source: 'zones', paint: { 'fill-color': ['match', ['get', 'st'], 'flood', '#d93025', 'watch', '#f9ab00', 'silent', '#8e44d8', 'recede', '#1a73e8', '#000'], 'fill-opacity': ['match', ['get', 'st'], 'flood', 0.07, 'watch', 0.08, 'silent', 0.16, 'recede', 0.05, 0] } }, firstSymbol);
      map.addLayer({ id: 'river', type: 'line', source: 'river', paint: { 'line-color': '#4a90d9', 'line-width': 3, 'line-opacity': 0.55 } }, firstSymbol);
      map.addLayer({ id: 'flood-fill', type: 'fill', source: 'flood', paint: { 'fill-color': '#2f7ee0', 'fill-opacity': 0.26 } }, firstSymbol);
      map.addLayer({ id: 'flood-line', type: 'line', source: 'flood', paint: { 'line-color': '#1a5fb4', 'line-width': 1.2, 'line-opacity': 0.55 } }, firstSymbol);
      map.addLayer({ id: 'zones-line', type: 'line', source: 'zones', paint: { 'line-color': ['match', ['get', 'st'], 'flood', '#c5221f', 'watch', '#e37400', 'silent', '#8e44d8', 'recede', '#1a73e8', '#9aa0a6'], 'line-width': ['match', ['get', 'st'], 'clear', 1, 2], 'line-dasharray': [3, 2], 'line-opacity': 0.9 } });
      map.addLayer({ id: 'zones-silent', type: 'line', source: 'zones', filter: ['==', ['get', 'st'], 'silent'], paint: { 'line-color': '#8e44d8', 'line-width': 5, 'line-opacity': 0.6, 'line-blur': 2 } });
      map.addLayer({ id: 'people', type: 'circle', source: 'people', paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 1, 13, 1.8, 15, 3.2, 17, 5.5],
        'circle-color': PEOPLE_COLOR as any, 'circle-opacity': ['interpolate', ['linear'], ['zoom'], 11, 0.55, 14, 0.9],
        'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 13, ['case', ['==', ['get', 'v'], 1], 0.6, 0], 16, ['case', ['==', ['get', 'v'], 1], 1.6, 0.7]], 'circle-stroke-color': ['case', ['==', ['get', 'v'], 1], '#202124', '#ffffff'] } });
      map.addLayer({ id: 'people-vul', type: 'circle', source: 'people', layout: { visibility: 'none' }, filter: ['all', ['==', ['get', 'v'], 1], ['in', ['get', 's'], ['literal', [HH.UNKNOWN, HH.UNREACHED, HH.SILENT]]]],
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 2.6, 14, 5, 17, 8], 'circle-color': '#c5221f', 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 } });
      map.addLayer({ id: 'waves', type: 'line', source: 'waves', paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-opacity': ['get', 'o'] } });
      map.addLayer({ id: 'gap-area', type: 'fill', source: 'gaps', filter: ['==', ['geometry-type'], 'Polygon'], layout: { visibility: 'none' }, paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.13 } });
      map.addLayer({ id: 'gap-area-line', type: 'line', source: 'gaps', filter: ['==', ['geometry-type'], 'Polygon'], layout: { visibility: 'none' }, paint: { 'line-color': ['get', 'color'], 'line-width': 2.5, 'line-dasharray': [2, 1.5] } });
      map.addLayer({ id: 'heat', type: 'heatmap', source: 'heat', layout: { visibility: 'none' }, paint: {
        'heatmap-weight': ['/', ['get', 'score'], 100], 'heatmap-intensity': 1.4, 'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 10, 20, 15, 60],
        'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(0,0,0,0)', 0.25, 'rgba(249,171,0,.45)', 0.6, 'rgba(232,113,10,.65)', 1, 'rgba(217,48,37,.85)'] } });
      map.addLayer({ id: 'zones-label', type: 'symbol', source: 'zlabels', layout: { 'text-field': ['step', ['zoom'], '', 12.3, ['get', 'label']], 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 11, 10, 14, 13], 'text-letter-spacing': 0.06, 'text-transform': 'uppercase', 'text-offset': [0, -0.2], 'text-allow-overlap': false },
        paint: { 'text-color': ['match', ['get', 'st'], 'flood', '#a50e0e', 'watch', '#9a5b00', 'silent', '#6a1fb0', '#3c4043'], 'text-halo-color': '#fff', 'text-halo-width': 1.8 } });
      map.addLayer({ id: 'area-fill', type: 'fill', source: 'area', paint: { 'fill-color': '#1a73e8', 'fill-opacity': 0.08 } });
      map.addLayer({ id: 'area-line', type: 'line', source: 'area', paint: { 'line-color': '#1a73e8', 'line-width': 2.5 } });
      map.addLayer({ id: 'lasso', type: 'line', source: 'lasso', paint: { 'line-color': '#1a73e8', 'line-width': 2.5, 'line-dasharray': [2, 1.5] } });
      map.addLayer({ id: 'routes-casing', type: 'line', source: 'routes', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 9, 'line-opacity': ['*', 0.95, ['get', 'f']] } });
      map.addLayer({ id: 'routes', type: 'line', source: 'routes', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 5, 'line-opacity': ['get', 'f'] } });
      map.addLayer({ id: 'routes-flow', type: 'line', source: 'routes', layout: { 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 2.2, 'line-opacity': ['*', 0.95, ['get', 'f']], 'line-dasharray': DASH[0] } });
      map.addLayer({ id: 'flight-trail', type: 'line', source: 'flights', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': '#1a73e8', 'line-width': 1.4, 'line-opacity': ['get', 'o'], 'line-dasharray': [1, 2] } });
      map.addLayer({ id: 'flight-dot', type: 'circle', source: 'flights', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 4, 'circle-color': '#1a73e8', 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5, 'circle-opacity': ['get', 'o'] } });
      map.addLayer({ id: 'sites-ring', type: 'circle', source: 'sites', filter: ['==', ['get', 'st'], 'open'], paint: { 'circle-radius': 22, 'circle-color': 'rgba(217,48,37,0.12)', 'circle-stroke-color': '#d93025', 'circle-stroke-width': 2 } });
      map.addLayer({ id: 'sites', type: 'symbol', source: 'sites', layout: { 'icon-image': ['get', 'icon'], 'icon-size': 1, 'icon-allow-overlap': true, 'text-field': ['step', ['zoom'], '', 13, ['get', 'label']], 'text-font': ['Noto Sans Bold'], 'text-size': 11.5, 'text-offset': [0, 1.6], 'text-anchor': 'top', 'text-optional': true, 'text-max-width': 12 },
        paint: { 'text-color': ['match', ['get', 'st'], 'open', '#c5221f', 'ack', '#9a5b00', 'handled', '#137333', '#3c4043'], 'text-halo-color': '#fff', 'text-halo-width': 1.6 } });
      map.addLayer({ id: 'camps', type: 'symbol', source: 'camps', layout: { 'icon-image': 'camp', 'icon-allow-overlap': true, 'text-field': ['step', ['zoom'], '', 13, ['get', 'label']], 'text-font': ['Noto Sans Bold'], 'text-size': 11.5, 'text-offset': [0, 1.6], 'text-anchor': 'top', 'text-optional': true, 'text-max-width': 12 },
        paint: { 'text-color': '#137333', 'text-halo-color': '#fff', 'text-halo-width': 1.8 } });
      map.addLayer({ id: 'sel', type: 'circle', source: 'sel', paint: { 'circle-radius': 22, 'circle-color': 'rgba(26,115,232,0.12)', 'circle-stroke-color': '#1a73e8', 'circle-stroke-width': 2.5 } });
      // closed and rescued cases stay as small green dots; open ones are drawn as people pins (DOM markers)
      map.addLayer({ id: 'inc', type: 'circle', source: 'inc', filter: ['in', ['get', 'st'], ['literal', ['rescued', 'closed']]], paint: { 'circle-radius': 4.5, 'circle-color': '#1e8e3e', 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5, 'circle-opacity': 0.8 } });
      map.addLayer({ id: 'gap-pin', type: 'circle', source: 'gaps', filter: ['==', ['geometry-type'], 'Point'], layout: { visibility: 'none' }, paint: { 'circle-radius': 13, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5 } });
      map.addLayer({ id: 'gap-rank', type: 'symbol', source: 'gaps', filter: ['==', ['geometry-type'], 'Point'], layout: { visibility: 'none', 'text-field': ['to-string', ['get', 'rank']], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-allow-overlap': true, 'text-ignore-placement': true }, paint: { 'text-color': '#fff' } });
      // start with the map credits folded into the (i) button so they don't cover the layer switcher
      map.getContainer().querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
      ready.current = true; setLoaded(true);
      refresh(true);
      setLayers(propsRef.current.layers);
      fetch('https://api.rainviewer.com/public/weather-maps.json').then(r => r.json()).then(j => {
        const f = j?.radar?.past?.slice(-1)[0]; if (f) radarUrl.current = `${j.host}${f.path}/256/{z}/{x}/{y}/2/1_1.png`;
        setLayers(propsRef.current.layers);
      }).catch(() => {});
    });

    /* clicks and hover */
    const pick = (e: maplibregl.MapMouseEvent) => map.queryRenderedFeatures(e.point, { layers: ['inc', 'sites', 'camps'].filter(l => map.getLayer(l)) })[0];
    map.on('click', e => {
      if (propsRef.current.picking) { propsRef.current.onPick?.([e.lngLat.lng, e.lngLat.lat]); return; }
      if (propsRef.current.tool === 'lasso') return;
      const f = pick(e);
      if (f) { const p = f.properties as any; propsRef.current.onSelect({ type: f.layer.id === 'inc' ? 'incident' : f.layer.id === 'sites' ? 'site' : 'camp', id: p.id }); return; }
      const z = map.queryRenderedFeatures(e.point, { layers: ['zones-fill'] })[0];
      if (z) propsRef.current.onSelect({ type: 'zone', id: (z.properties as any).id });
    });
    const HH_LABEL = ['No check-in sent yet', 'Not reached yet', 'Replied safe', 'Needs help', 'Rescued', 'Silent zone, no contact'];
    map.on('mousemove', e => {
      if (propsRef.current.tool === 'lasso' || propsRef.current.picking) { hover.current!.remove(); if (propsRef.current.picking) map.getCanvas().style.cursor = 'crosshair'; return; }
      const f = pick(e);
      map.getCanvas().style.cursor = f ? 'pointer' : '';
      const tip = (html: string) => hover.current!.setLngLat(e.lngLat).setHTML(html).addTo(map);
      if (f) {
        const p = f.properties as any;
        if (f.layer.id === 'inc') return void tip(`<b>${p.ref} · ${p.st === 'rescued' ? 'Rescued' : 'Closed'}</b><br><span>${p.needs}</span>`);
        if (f.layer.id === 'sites') { const s = sim.sites.find(x => x.id === p.id); return void tip(`<b>${s?.n}</b><br><span>${s?.d}</span><br><span>${s?.st === 'open' ? 'Alert open: needs action' : s?.st === 'ack' ? 'Acknowledged' : s?.st === 'handled' ? 'Handled' : 'No alert'}</span>`); }
        if (f.layer.id === 'camps') { const c = sim.camps.find(x => x.id === p.id); return void tip(`<b>Shelter · ${c?.n}</b><br><span>${c?.occ} of ${c?.cap} places used</span>`); }
      }
      const h = map.getZoom() >= 13.5 ? map.queryRenderedFeatures([[e.point.x - 4, e.point.y - 4], [e.point.x + 4, e.point.y + 4]], { layers: ['people'] })[0] : null;
      if (h) { const i = (h.properties as any).i as number, v = sim.vul[i]; return void tip(`<b>Household HH-${100000 + i}</b><br><span>${HH_LABEL[sim.hhStatus(i)]}${v >= 0 ? ' · ' + VUL_TYPES[v] + ' registered' : ''}</span>`); }
      const z = map.queryRenderedFeatures(e.point, { layers: ['zones-fill'] })[0];
      if (z) { const zz = sim.zones[(z.properties as any).id]; if (zz && zz.s !== 'clear') { const c = sim.zoneCounts(zz.def.id); const st = zz.silent ? 'Silent: no contact for 60 min' : zz.s === 'flood' ? `Flooded · ${zz.d}-deep water` : zz.s === 'watch' ? 'On watch: flooding expected' : 'Water receding';
        return void tip(`<b>${zz.def.n}</b> · ${st}<br><span>${c.total.toLocaleString('en-IN')} households · ${Math.round(((c.safe + c.rescued) / c.total) * 100)}% accounted for</span>`); } }
      hover.current!.remove();
    });

    /* freehand area select */
    const cv = map.getCanvasContainer();
    const down = (ev: MouseEvent) => {
      if (propsRef.current.tool !== 'lasso' || ev.button !== 0) return;
      ev.preventDefault(); const r = cv.getBoundingClientRect();
      const ll = map.unproject([ev.clientX - r.left, ev.clientY - r.top]); lasso.current = [[ll.lng, ll.lat]];
    };
    const move = (ev: MouseEvent) => {
      if (!lasso.current) return;
      const r = cv.getBoundingClientRect(), ll = map.unproject([ev.clientX - r.left, ev.clientY - r.top]);
      lasso.current.push([ll.lng, ll.lat]);
      (map.getSource('lasso') as GeoJSONSource)?.setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [...lasso.current, lasso.current[0]] } });
    };
    const up = () => {
      if (!lasso.current) return;
      const poly = lasso.current; lasso.current = null;
      (map.getSource('lasso') as GeoJSONSource)?.setData(EMPTY);
      if (poly.length > 5) propsRef.current.onLasso([...poly, poly[0]]); else propsRef.current.onCancelTool();
    };
    cv.addEventListener('mousedown', down); window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);

    /* ---------- moments on the map: short labels where something just happened ---------- */
    let fxLive = 0;
    const fx = (c: LngLat, kind: string, text: string, ms = 3600) => {
      if (!sim.animate || fxLive > 16) return;
      const d = document.createElement('div'); d.className = `fx fx-${kind}`; d.innerHTML = `<i></i><i class="i2"></i><span>${esc(text)}</span>`;
      const mk = new maplibregl.Marker({ element: d, anchor: 'center' }).setLngLat(c).addTo(map); fxLive++;
      setTimeout(() => { mk.remove(); fxLive--; }, ms);
    };
    const waves: { c: LngLat; rx: number; ry: number; rot: number; at: number; color: string }[] = [];
    const snap: Snap = { seek: -1, inc: new Map(), zones: new Map(), teams: new Map() };
    function diff() {
      const quiet = snap.seek !== sim.seekN || !sim.animate;
      if (quiet) { snap.inc.clear(); snap.zones.clear(); snap.teams.clear(); snap.seek = sim.seekN; }
      const near = map.getZoom() >= 12.2;
      sim.incidents.forEach(i => {
        const p = snap.inc.get(i.id);
        if (!quiet) {
          const fo = propsRef.current.focus?.inc === i.id;
          if (!p) { if (near || fo) fx(i.c, 'sos', i.cat === 'patrol' ? 'Patrol requested' : `New SOS · ${i.msgs[0].ch}`); }
          else {
            if (i.msgs.length > p.n) { const m = i.msgs[i.msgs.length - 1]; if (near || fo) fx(i.c, m.ch === 'Outbound' ? 'out' : 'merge', m.ch === 'Outbound' ? 'Message sent to caller' : `+1 ${m.ch} · same case (${i.msgs.length})`); }
            if (p.st === 'new' && i.status === 'assigned' && (near || fo)) fx(i.c, 'assign', `${i.team} assigned`);
            if (p.st !== 'onscene' && i.status === 'onscene') fx(i.c, 'arrive', `${i.team} has reached them`);
            if (p.st !== 'rescued' && i.status === 'rescued' && i.cat !== 'patrol') fx(i.c, 'rescue', i.cat === 'supplies' ? 'Supplies delivered' : `${i.people || 2} people safe`, 4200);
          }
        }
        snap.inc.set(i.id, { st: i.status, n: i.msgs.length });
      });
      sim.zoneList.forEach(z => {
        const p = snap.zones.get(z.def.id), now = { c: z.checkinAt != null, s: z.silent, r: z.restoredAt != null };
        if (!quiet && p) {
          if (!p.c && now.c) { fx(z.def.c, 'ask', `"Are you safe?" sent to ${z.def.hh.toLocaleString('en-IN')} homes`, 4200); const t = performance.now(); [0, 650, 1300].forEach(d => waves.push({ c: z.def.c, rx: z.def.rx, ry: z.def.ry, rot: z.def.rot, at: t + d, color: '#1a73e8' })); }
          if (!p.s && now.s) { fx(z.def.c, 'silent', 'No contact for 60 min', 4500); const t = performance.now(); [0, 700].forEach(d => waves.push({ c: z.def.c, rx: z.def.rx, ry: z.def.ry, rot: z.def.rot, at: t + d, color: '#8e44d8' })); }
          if (!p.r && now.r) fx(z.def.c, 'restored', 'Contact restored · replies arriving', 4500);
        }
        snap.zones.set(z.def.id, now);
      });
      sim.teams.forEach(t => {
        const p = snap.teams.get(t.id);
        if (!quiet && p && p.st === 'drop' && t.st !== 'drop' && p.camp) { const cp = sim.camps.find(c => c.id === p.camp); if (cp) fx(cp.c, 'drop', `+${p.people} people at ${shortName(cp.n)}`, 4200); }
        snap.teams.set(t.id, { st: t.st, people: t.trip?.people || 0, camp: t.trip?.camp || null });
      });
    }

    /* ---------- people pins: one per open request ---------- */
    function syncPins() {
      const now = performance.now(), focus = propsRef.current.focus, sel = propsRef.current.selected;
      const seen = new Set<string>();
      sim.incidents.forEach(i => {
        seen.add(i.id);
        const live = i.status === 'new' || i.status === 'assigned' || i.status === 'onscene';
        let p = pins.current[i.id];
        if (!live) {
          if (!p) return;
          if (i.status === 'rescued' && sim.animate && i.cat !== 'patrol') {
            if (!p.doneAt) {
              p.doneAt = now; p.el.className = 'pin done' + (focus?.inc === i.id ? ' focus' : ''); p.mk.getElement().style.zIndex = focus?.inc === i.id ? '60' : '25';
              p.el.innerHTML = `<span class="pin-head">${PIN_SVG.done}</span><span class="pin-tag"><b>Rescued</b><small>${i.people || 2} people safe${i.shelter ? ' · going to ' + esc(shortName(i.shelter)) : ''}</small></span>`;
            }
          } else { p.mk.remove(); delete pins.current[i.id]; }
          return;
        }
        if (!p) {
          // the outer element belongs to MapLibre (it positions it); our classes go on the inner one
          const outer = document.createElement('div'), d = document.createElement('div'); outer.appendChild(d);
          outer.addEventListener('click', ev => { ev.stopPropagation(); propsRef.current.onSelect({ type: 'incident', id: i.id }); });
          const mk = new maplibregl.Marker({ element: outer, anchor: 'center' }).setLngLat(i.c).addTo(map);
          p = pins.current[i.id] = { mk, el: d, html: '', cls: '' };
        }
        const s = sim.score(i), sev = sevOf(s), team = i.team ? sim.teams.find(t => t.id === i.team) : undefined;
        const eta = etaLeft(team);
        const status = i.status === 'new' ? `Waiting ${mins(sim.m - i.t0)}` : i.status === 'assigned' ? `${i.team} coming · ${eta ?? '…'} min` : `${i.team} is with them`;
        const merged = i.msgs.length > 1 ? ` · ${i.msgs.length} messages` : '';
        const count = i.cat === 'patrol' ? '' : `<b>${i.people ?? '?'}</b>`;
        const badge = team ? `<span class="pin-badge" style="background:${TEAM_COLOR[team.type]}">${TEAM_SVG[team.type]}</span>` : '';
        const html = `<span class="pin-pulse"></span><span class="pin-head">${PIN_SVG[i.cat] || PIN_SVG.rescue}${count}</span>${badge}<span class="pin-tag"><b>${esc(pinNeeds(i))}</b><small>${esc(status + merged)}</small></span>`;
        const cls = `pin v-${sev} s-${i.status}${focus?.inc === i.id ? ' focus' : ''}${sel?.type === 'incident' && sel.id === i.id ? ' sel' : ''}`;
        if (p.html !== html) { p.el.innerHTML = html; p.html = html; p.el.setAttribute('aria-label', `${i.ref}: ${pinNeeds(i)}, ${status}`); p.el.setAttribute('role', 'button'); }
        if (p.cls !== cls) { p.el.className = cls; p.cls = cls; p.mk.getElement().style.zIndex = String(focus?.inc === i.id ? 60 : sev === 'critical' ? 30 : sev === 'high' ? 20 : 10); }
      });
      Object.keys(pins.current).forEach(id => { if (!seen.has(id)) { pins.current[id].mk.remove(); delete pins.current[id]; } });
    }

    /* sim → map */
    let pend = false, lastPeople = 0;
    function refresh(force = false) {
      if (!ready.current || mapRef.current !== map) return;
      const m = map;
      const zf: GeoJSON.Feature[] = [], ff: GeoJSON.Feature[] = [];
      sim.zoneList.forEach((z, i) => {
        const st = z.silent ? 'silent' : z.s;
        zf.push({ type: 'Feature', properties: { id: z.def.id, st }, geometry: { type: 'Polygon', coordinates: [ellipse(z.def.c, z.def.rx * 1.15, z.def.ry * 1.15, z.def.rot)] } });
        if (z.floodAt != null) {
          const df = z.d === 'chest' ? 1 : z.d === 'waist' ? 0.86 : 0.68;
          let lv = Math.min(1, (sim.tf - z.floodAt) / 55) * df;
          if (z.recedeAt != null) lv *= Math.max(0.35, 1 - (sim.tf - z.recedeAt) / 140);
          if (lv > 0.02) {
            ff.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [blob(z.def.c, z.def.rx, z.def.ry, z.def.rot, 0.25 + 0.75 * lv, 11 + i)] } });
            ff.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [blob([z.def.c[0] + 0.004, z.def.c[1] - 0.003], z.def.rx * 0.5, z.def.ry * 0.45, z.def.rot + 40, 0.2 + 0.8 * lv, 99 + i)] } });
          }
        }
      });
      (m.getSource('zones') as GeoJSONSource).setData({ type: 'FeatureCollection', features: zf });
      const zlabel = (z: typeof sim.zoneList[number]) => {
        if (z.silent) return `${z.def.n} · no contact ${mins(sim.m - (z.checkinAt ?? sim.m))}`;
        if (z.restoredAt != null && z.s === 'flood') return `${z.def.n} · contact restored`;
        if (z.s === 'flood' && z.checkinAt != null) { const c = sim.zoneCounts(z.def.id); return `${z.def.n} · ${Math.round(((c.safe + c.rescued) / c.total) * 100)}% safe`; }
        if (z.s === 'flood') return `${z.def.n} · flooded`;
        return z.def.n;
      };
      (m.getSource('zlabels') as GeoJSONSource).setData({ type: 'FeatureCollection', features: sim.zoneList.map(z => ({ type: 'Feature', properties: { st: z.silent ? 'silent' : z.s, label: zlabel(z) }, geometry: { type: 'Point', coordinates: [z.def.c[0], z.def.c[1] + (z.def.ry * 1.05) / 110540] } })) });
      (m.getSource('flood') as GeoJSONSource).setData({ type: 'FeatureCollection', features: ff });
      (m.getSource('river') as GeoJSONSource).setData(sim.sc.river ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: sim.sc.river } } : EMPTY);
      const inc = sim.incidents.map(i => {
        const s = sim.score(i);
        return { type: 'Feature' as const, properties: { id: i.id, ref: i.ref, st: i.status, score: s, needs: pinNeeds(i) + (i.people ? ` · ${i.people} people` : '') }, geometry: { type: 'Point' as const, coordinates: i.c } };
      });
      (m.getSource('inc') as GeoJSONSource).setData({ type: 'FeatureCollection', features: inc });
      (m.getSource('heat') as GeoJSONSource).setData({ type: 'FeatureCollection', features: inc.filter(f => f.properties.st === 'new' || f.properties.st === 'assigned') });
      (m.getSource('sites') as GeoJSONSource).setData({ type: 'FeatureCollection', features: sim.sites.map(s => ({ type: 'Feature', properties: { id: s.id, st: s.st, icon: 'site-' + s.kind, label: s.n + (s.st === 'open' ? ' · ALERT' : '') }, geometry: { type: 'Point', coordinates: s.c } })) });
      (m.getSource('camps') as GeoJSONSource).setData({ type: 'FeatureCollection', features: sim.camps.filter(c => c.open).map(c => ({ type: 'Feature', properties: { id: c.id, label: `Shelter · ${shortName(c.n)}\n${c.occ} / ${c.cap} people` }, geometry: { type: 'Point', coordinates: c.c } })) });
      const now = performance.now();
      if (force || now - lastPeople > 900) {
        lastPeople = now;
        const pf: GeoJSON.Feature[] = new Array(sim.hhN);
        for (let i = 0; i < sim.hhN; i++) pf[i] = { type: 'Feature', properties: { s: sim.hhStatus(i), v: sim.vul[i] >= 0 ? 1 : 0, i }, geometry: { type: 'Point', coordinates: [sim.hx[i], sim.hy[i]] } };
        (m.getSource('people') as GeoJSONSource).setData({ type: 'FeatureCollection', features: pf });
      }
      if (propsRef.current.gapsMode) {
        const gf: GeoJSON.Feature[] = [], perPoint: Record<string, number> = {};
        sim.gaps().slice(0, 14).forEach((g, i) => {
          const color = GAP_META[g.kind].color;
          if (g.area) gf.push({ type: 'Feature', properties: { color, rank: i + 1 }, geometry: { type: 'Polygon', coordinates: [g.area] } });
          if (g.where) { const k = g.where.join(','); const n = perPoint[k] = (perPoint[k] || 0) + 1; const p = n > 1 ? off(g.where, (n - 1) * 330, 0) : g.where;
            gf.push({ type: 'Feature', properties: { color, rank: i + 1, id: g.id }, geometry: { type: 'Point', coordinates: p } }); }
        });
        (m.getSource('gaps') as GeoJSONSource).setData({ type: 'FeatureCollection', features: gf });
      }
      diff();
      syncPins();
      updateSel();
    }
    refreshRef.current = refresh;
    const unsub = sim.subscribe(() => { if (pend) return; pend = true; requestAnimationFrame(() => { pend = false; refresh(); }); });

    /* animation: vehicles, routes, pulses, message trails, check-in waves */
    let raf = 0, lastRoutes = 0, dashStep = -1, lastDash = 0;
    const frame = (now: number) => {
      if (ready.current) {
        const showTeams = propsRef.current.layers.teams, focus = propsRef.current.focus;
        sim.teams.forEach(t => {
          let mk = markers.current[t.id];
          if (t.st === 'away' || !showTeams) { if (mk) { mk.remove(); delete markers.current[t.id]; } return; }
          const { p, heading } = sim.teamPos(t);
          if (!mk) {
            const d = document.createElement('button'); d.className = 'veh'; d.setAttribute('aria-label', `Team ${t.id}`);
            d.innerHTML = `<span class="veh-dir"></span><span class="veh-ic" style="background:${TEAM_COLOR[t.type]}">${TEAM_SVG[t.type]}</span><span class="veh-id"><b></b><em></em></span>`;
            d.addEventListener('click', ev => { ev.stopPropagation(); propsRef.current.onSelect({ type: 'team', id: t.id }); });
            mk = new maplibregl.Marker({ element: d, anchor: 'center' }).setLngLat(p).addTo(map); markers.current[t.id] = mk;
          }
          mk.setLngLat(p);
          const elx = mk.getElement();
          const dark = t.darkUntil > sim.m;
          const isFocus = !!focus && focus.team === t.id;
          elx.classList.toggle('moving', !!t.trip && !dark); elx.classList.toggle('idle', t.st === 'idle'); elx.classList.toggle('dark', dark);
          elx.classList.toggle('busy', t.st !== 'idle'); elx.classList.toggle('to-shelter', t.st === 'drop'); elx.classList.toggle('going', t.st === 'out'); elx.classList.toggle('focus', isFocus);
          elx.style.zIndex = isFocus ? '70' : t.st !== 'idle' ? '40' : '5';
          const inc = t.inc ? sim.incidents.find(i => i.id === t.inc) : undefined, eta = etaLeft(t);
          const task = dark ? `no signal ${sim.m - t.lastFix} min`
            : t.st === 'out' && t.trip?.kind === 'stage' ? `moving closer · ${eta} min`
            : t.st === 'out' ? (inc?.cat === 'patrol' ? `patrol · ${eta} min away` : `→ ${inc?.people ?? '?'} people · ${eta} min`)
            : t.st === 'scene' ? (inc?.cat === 'patrol' ? 'checking homes' : 'rescuing now')
            : t.st === 'drop' ? `${t.trip?.people ?? ''} on board → ${shortName(sim.camps.find(c => c.id === t.trip?.camp)?.n || 'shelter')}` : '';
          const idEl = elx.querySelector('.veh-id b') as HTMLElement, taskEl = elx.querySelector('.veh-id em') as HTMLElement;
          if (idEl.textContent !== t.id) idEl.textContent = t.id;
          if (taskEl.textContent !== task) taskEl.textContent = task;
          elx.classList.toggle('sel', propsRef.current.selected?.type === 'team' && propsRef.current.selected.id === t.id);
          (elx.querySelector('.veh-dir') as HTMLElement).style.transform = `rotate(${heading}deg)`;
        });
        if (now - lastRoutes > 200) {
          lastRoutes = now;
          const rf = sim.teams.filter(t => t.trip && showTeams && !(t.darkUntil > sim.m)).map(t => {
            const tr = t.trip!, path = tr.path.length > 1 ? tr.path : [tr.from, tr.to];
            const u = Math.max(0, Math.min(1, (sim.tf - tr.start) / tr.dur));
            const f = !focus ? 1 : focus.team === t.id ? 1 : 0.18;
            return { type: 'Feature' as const, properties: { kind: tr.kind, color: ROUTE_COLOR[tr.kind], f }, geometry: { type: 'LineString' as const, coordinates: ahead(path, u) } };
          });
          (map.getSource('routes') as GeoJSONSource).setData({ type: 'FeatureCollection', features: rf });
        }
        if (now - lastDash > 55) { lastDash = now; dashStep = (dashStep + 1) % DASH.length; map.setPaintProperty('routes-flow', 'line-dasharray', DASH[dashStep]); }
        const ph = (now % 1600) / 1600;
        if (map.getLayer('sites-ring')) {
          map.setPaintProperty('sites-ring', 'circle-stroke-opacity', 0.9 - ph * 0.7);
          map.setPaintProperty('sites-ring', 'circle-radius', 18 + ph * 12);
          map.setPaintProperty('zones-silent', 'line-opacity', 0.25 + 0.55 * Math.abs(Math.sin((now / 900) * Math.PI)));
        }
        // fade out rescued pins after a few seconds
        Object.entries(pins.current).forEach(([id, p]) => { if (p.doneAt && now - p.doneAt > 6000 && propsRef.current.focus?.inc !== id) { p.mk.remove(); delete pins.current[id]; } });
        const fl: GeoJSON.Feature[] = [];
        sim.flights = sim.flights.filter(f => now - f.at < 2600);
        sim.flights.forEach(f => {
          const u = Math.min(1, (now - f.at) / 1400), e = 1 - (1 - u) ** 3, o = u < 1 ? 1 : Math.max(0, 1 - (now - f.at - 1400) / 1200);
          const cur: LngLat = [f.from[0] + (f.to[0] - f.from[0]) * e, f.from[1] + (f.to[1] - f.from[1]) * e];
          fl.push({ type: 'Feature', properties: { o: o * 0.8 }, geometry: { type: 'LineString', coordinates: [f.from, cur] } });
          if (u < 1) fl.push({ type: 'Feature', properties: { o }, geometry: { type: 'Point', coordinates: cur } });
        });
        (map.getSource('flights') as GeoJSONSource)?.setData({ type: 'FeatureCollection', features: fl });
        const wf: GeoJSON.Feature[] = [];
        for (let k = waves.length - 1; k >= 0; k--) {
          const w = waves[k], u = (now - w.at) / 2200;
          if (u > 1) { waves.splice(k, 1); continue; }
          if (u < 0) continue;
          const s = 0.12 + u * 1.05;
          wf.push({ type: 'Feature', properties: { o: 0.9 * (1 - u), color: w.color }, geometry: { type: 'LineString', coordinates: ellipse(w.c, w.rx * s, w.ry * s, w.rot) } });
        }
        (map.getSource('waves') as GeoJSONSource)?.setData({ type: 'FeatureCollection', features: wf });
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    // the clock runs on a timer, not on animation frames, so the operation keeps going in a background tab
    let lastTick = performance.now();
    const clockTimer = setInterval(() => { const n = performance.now(); sim.tick(Math.min(2, (n - lastTick) / 1000)); lastTick = n; }, 200);

    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape' && lasso.current) { lasso.current = null; (map.getSource('lasso') as GeoJSONSource)?.setData(EMPTY); propsRef.current.onCancelTool(); } };
    window.addEventListener('keydown', key);
    return () => {
      ready.current = false; cancelAnimationFrame(raf); clearInterval(clockTimer); unsub();
      Object.values(markers.current).forEach(m => m.remove()); markers.current = {};
      Object.values(pins.current).forEach(p => p.mk.remove()); pins.current = {};
      window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); window.removeEventListener('keydown', key); map.remove();
    };
  }, []);

  /* ---------- prop-driven updates ---------- */
  function updateSel() {
    const map = mapRef.current; if (!map || !ready.current) return;
    const s = propsRef.current.selected;
    const inc = s?.type === 'incident' ? sim.incidents.find(i => i.id === s.id) : null;
    (map.getSource('sel') as GeoJSONSource).setData(inc ? { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: inc.c } } : EMPTY);
  }
  function setLayers(l: Layers) {
    const map = mapRef.current; if (!map || !ready.current) return;
    const vis = (ids: string[], on: boolean) => ids.forEach(id => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'));
    vis(['people'], l.people); vis(['flood-fill', 'flood-line', 'river'], l.flood); vis(['zones-fill', 'zones-line', 'zones-label', 'zones-silent'], l.zones);
    vis(['routes', 'routes-casing', 'routes-flow'], l.teams); vis(['heat'], l.heat); vis(['sat'], l.satellite);
    if (radarUrl.current && map.isStyleLoaded() && !map.getSource('radar')) {
      map.addSource('radar', { type: 'raster', tiles: [radarUrl.current], tileSize: 256, maxzoom: 7, attribution: 'Radar © RainViewer' });
      map.addLayer({ id: 'radar', type: 'raster', source: 'radar', paint: { 'raster-opacity': 0.6 }, layout: { visibility: 'none' } }, 'zones-fill');
    }
    vis(['radar'], l.radar);
  }
  useEffect(() => { setLayers(props.layers); }, [props.layers]);
  useEffect(() => {
    const map = mapRef.current; if (!map || !ready.current) return;
    const on = props.gapsMode;
    const vis = (id: string, v: boolean) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', v ? 'visible' : 'none');
    ['gap-area', 'gap-area-line', 'gap-pin', 'gap-rank', 'people-vul'].forEach(id => vis(id, on));
    map.setFilter('people', on ? ['in', ['get', 's'], ['literal', [HH.UNKNOWN, HH.UNREACHED, HH.SILENT]]] : null);
    map.setPaintProperty('inc', 'circle-opacity', on ? 0.25 : 0.8);
    map.setPaintProperty('flood-fill', 'fill-opacity', on ? 0.1 : 0.26);
    map.setPaintProperty('zones-fill', 'fill-opacity', on ? 0 : ['match', ['get', 'st'], 'flood', 0.07, 'watch', 0.08, 'silent', 0.16, 'recede', 0.05, 0]);
    map.setPaintProperty('zones-line', 'line-opacity', on ? 0.35 : 0.9);
    map.getContainer().classList.toggle('gaps-on', on);
    refreshRef.current(true);
  }, [props.gapsMode]);
  useEffect(() => {
    const map = mapRef.current; if (!map) return;
    map.getContainer().classList.toggle('has-focus', !!props.focus);
    refreshRef.current();
  }, [props.focus?.inc, props.focus?.team, props.focus?.zone, !!props.focus]);
  useEffect(() => { updateSel(); refreshRef.current(); }, [props.selected]);
  useEffect(() => {
    const map = mapRef.current; if (!map || !ready.current) return;
    (map.getSource('area') as GeoJSONSource).setData(props.area ? { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [props.area] } } : EMPTY);
  }, [props.area]);
  const hereMk = useRef<maplibregl.Marker | null>(null);
  useEffect(() => {
    const map = mapRef.current; if (!map) return;
    if (!props.here) { hereMk.current?.remove(); hereMk.current = null; return; }
    if (!hereMk.current) {
      const d = document.createElement('div'); d.className = 'here-mk'; d.innerHTML = '<span class="here-dot"></span><span class="here-tag">You are here</span>';
      hereMk.current = new maplibregl.Marker({ element: d, anchor: 'center' }).setLngLat(props.here).addTo(map);
    } else hereMk.current.setLngLat(props.here);
  }, [props.here?.[0], props.here?.[1]]);
  useEffect(() => {
    const map = mapRef.current; if (!map) return;
    map.getCanvas().style.cursor = props.picking ? 'crosshair' : '';
    map.getContainer().classList.toggle('picking', !!props.picking);
  }, [props.picking]);
  useEffect(() => {
    const map = mapRef.current; if (!map) return;
    if (props.tool === 'lasso') { map.dragPan.disable(); map.getCanvas().style.cursor = 'crosshair'; }
    else { map.dragPan.enable(); map.getCanvas().style.cursor = ''; }
  }, [props.tool]);
  useEffect(() => {
    const map = mapRef.current; if (!map) return;
    Object.values(markers.current).forEach(m => m.remove()); markers.current = {};
    Object.values(pins.current).forEach(p => p.mk.remove()); pins.current = {};
    map.jumpTo({ pitch: 0, bearing: 0 }); fitScenario(map);
  }, [props.scenarioId]);

  return (<>
    <div ref={el} className="map" aria-label="Operations map" />
    {!loaded && <div className="map-loading" role="status"><span className="spinner" aria-hidden /> Loading map…</div>}
  </>);
});

export default MapView;
