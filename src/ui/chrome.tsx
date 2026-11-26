import { useEffect, useMemo, useRef, useState } from 'react';
import { Activity as ActIcon, BarChart3, CheckCircle2, ChevronDown, CircleHelp, Layers as LayersIcon, Lasso, List, Map as MapIcon, Pause, Play, Search, Tent, Truck, X, AlertTriangle, Info, Undo2, Wifi } from 'lucide-react';
import { sim, Toast } from '../sim/engine';
import { SCENARIOS } from '../sim/scenarios';
import type { Layers, SelRef } from '../map/MapView';
import { fmt, useDismiss, useSim } from './common';
import { Sparkline } from './extras';
import { Compass, MessageCircle, EyeOff, PlayCircle, Radar, Settings2 } from 'lucide-react';

export type View = 'map' | 'cases' | 'teams' | 'shelters' | 'activity' | 'reports';

/* ---------------- top bar ---------------- */
export type Mode = 'room' | 'try' | 'story' | 'live';
const MODES: [Mode, string, string][] = [
  ['room', 'Control room', 'The full response screen, replaying a flood night in Chennai'],
  ['try', 'Try it yourself', 'Run a flood response yourself. Nothing is scripted'],
  ['story', 'Guided demo', 'Follow one rescue, or see how silent areas are found, step by step'],
  ['live', 'Prototype: Velachery', 'The real workflow in one area: map people, predict the water, warn the right homes'],
];
export function TopBar({ onPick, searchRef, mode, onMode, onHelp }: { onPick: (r: SelRef) => void; searchRef: React.RefObject<HTMLInputElement>; mode: Mode; onMode: (m: Mode) => void; onHelp: () => void }) {
  useSim();
  const [q, setQ] = useState(''); const [open, setOpen] = useState(false); const [act, setAct] = useState(0); const [feeds, setFeeds] = useState(false); const feedsRef = useRef<HTMLDivElement>(null); useDismiss(feedsRef, feeds, () => setFeeds(false));
  const results = useMemo(() => {
    const s = q.trim().toLowerCase(); if (s.length < 2) return [];
    const out: { r: SelRef; title: string; sub: string; kind: string }[] = [];
    sim.incidents.forEach(i => {
      const zone = i.zone ? sim.zones[i.zone].def.n : '';
      const hay = `${i.ref} ${i.addr || ''} ${zone} ${i.msgs.map(m => m.from + ' ' + m.text).join(' ')}`.toLowerCase();
      if (hay.includes(s)) out.push({ r: { type: 'incident', id: i.id }, title: `${i.ref} · ${i.addr || zone}`, sub: `${zone} · ${i.status === 'new' ? 'waiting' : i.status}`, kind: 'Case' });
    });
    sim.zoneList.forEach(z => { if (`${z.def.n} ${z.def.ward || ''}`.toLowerCase().includes(s)) out.push({ r: { type: 'zone', id: z.def.id }, title: z.def.n, sub: `${z.def.ward || 'Zone'} · ${fmt(z.def.hh)} households`, kind: 'Zone' }); });
    sim.teams.forEach(t => { if (`${t.id} ${t.crew}`.toLowerCase().includes(s)) out.push({ r: { type: 'team', id: t.id }, title: `${t.id} · ${t.crew}`, sub: t.type, kind: 'Team' }); });
    sim.sites.forEach(x => { if (x.n.toLowerCase().includes(s)) out.push({ r: { type: 'site', id: x.id }, title: x.n, sub: x.d, kind: 'Critical site' }); });
    sim.camps.forEach(x => { if (x.n.toLowerCase().includes(s)) out.push({ r: { type: 'camp', id: x.id }, title: x.n, sub: `Shelter · capacity ${x.cap}`, kind: 'Shelter' }); });
    return out.slice(0, 8);
  }, [q, sim.version]);
  const choose = (i: number) => { const r = results[i]; if (!r) return; onPick(r.r); setOpen(false); setQ(''); searchRef.current?.blur(); };
  const live = sim.playing;
  return (
    <header className="topbar">
      <div className="brand"><span className="logo" aria-hidden>M</span><div><b>Meetpu</b><small>{sim.sc.city} · Flood response</small></div></div>
      <nav className="modes" aria-label="What do you want to see">{MODES.map(([k, l, t]) => <button key={k} className={mode === k ? 'on' : ''} aria-current={mode === k ? 'page' : undefined} title={t} onClick={() => onMode(k)}>{l}</button>)}</nav>
      <div className="search" role="combobox" aria-expanded={open && results.length > 0} aria-haspopup="listbox">
        <Search size={16} aria-hidden />
        <input ref={searchRef} value={q} placeholder="Search cases, phones, streets, teams  ( / )" aria-label="Search"
          onChange={e => { setQ(e.target.value); setOpen(true); setAct(0); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); setAct(a => Math.min(results.length - 1, a + 1)); } if (e.key === 'ArrowUp') { e.preventDefault(); setAct(a => Math.max(0, a - 1)); } if (e.key === 'Enter') choose(act); if (e.key === 'Escape') { setQ(''); (e.target as HTMLInputElement).blur(); } }} />
        {q && <button className="icon-btn" aria-label="Clear search" onClick={() => setQ('')}><X size={14} /></button>}
        {open && q.trim().length >= 2 && (
          <ul className="search-results" role="listbox">
            {results.length ? results.map((r, i) => (
              <li key={i} role="option" aria-selected={i === act} className={i === act ? 'act' : ''} onMouseDown={() => choose(i)}>
                <span className="kind">{r.kind}</span><span><b>{r.title}</b><small>{r.sub}</small></span>
              </li>)) : <li className="empty">No matches for “{q}”. Try a case number like MP-1001, a street, or a zone.</li>}
          </ul>)}
      </div>
      <div className="top-right">
        <div className="feeds-wrap" ref={feedsRef}>
        <button className={`live ${live ? 'on' : ''}`} onClick={() => setFeeds(f => !f)} aria-expanded={feeds}>
          <i aria-hidden />{live ? 'Live' : 'Paused'} · {sim.clock()} <ChevronDown size={14} aria-hidden />
        </button>
        {feeds && (
          <div className="popover feeds" role="dialog" aria-label="Data feeds">
            <b>Incoming feeds</b>
            {[['WhatsApp Business', 'Connected'], ['SMS gateway', 'Simulated in prototype'], ['1913 call log', 'Connected'], ['X / social listening', 'Connected'], ['IMD rainfall', 'Connected'], ['Rain radar', 'RainViewer, live'], ['SACHET (CAP export)', 'Ready']].map(([n, s]) => (
              <div key={n} className="feed"><Wifi size={14} aria-hidden /> <span>{n}</span><small>{s}</small></div>))}
            <p className="muted">Prototype: incidents, people and teams are simulated from {sim.sc.basedOn.toLowerCase()}.</p>
          </div>)}
        </div>
        <button className="icon-btn help-btn" onClick={onHelp} title="Start screen and guide" aria-label="Start screen and guide"><CircleHelp size={19} /></button>
        <div className="user" title="Signed in as control room officer"><span className="avatar">GZ</span><div className="lbl"><b>Control room</b><small>GCC Zone 13</small></div></div>
      </div>
    </header>
  );
}

/* ---------------- navigation rail ---------------- */
export function NavRail({ view, setView, onHelp }: { view: View; setView: (v: View) => void; onHelp: () => void }) {
  useSim();
  const t = sim.totals();
  const items: [View, string, JSX.Element, number?][] = [
    ['map', 'Map', <MapIcon size={20} />], ['cases', 'Cases', <List size={20} />, t.waiting], ['teams', 'Teams', <Truck size={20} />],
    ['shelters', 'Shelters', <Tent size={20} />], ['activity', 'Activity', <ActIcon size={20} />], ['reports', 'Reports', <BarChart3 size={20} />],
  ];
  return (
    <nav className="rail" aria-label="Main">
      {items.map(([v, label, icon, badge]) => (
        <button key={v} className={view === v ? 'on' : ''} aria-current={view === v ? 'page' : undefined} onClick={() => setView(v)}>
          {icon}<span>{label}</span>{badge ? <em aria-label={`${badge} waiting`}>{badge}</em> : null}
        </button>))}
      <button className="help" onClick={onHelp} aria-label="Keyboard shortcuts and help"><CircleHelp size={20} /><span>Help</span></button>
    </nav>
  );
}

/* ---------------- KPI strip ---------------- */
export function KpiBar({ onFilter }: { onFilter: (f: string) => void }) {
  useSim();
  const t = sim.totals();
  const h = sim.history.slice(-24);
  const k: [string, string, string, string | undefined, string | undefined, string, JSX.Element | null][] = [
    ['Accounted for', `${t.pct}%`, `${fmt(t.acc)} of ${fmt(t.N)} households`, t.pct >= 75 ? 'good' : undefined, undefined, 'Households in flood zones that replied safe or were rescued. The goal is 100%: nobody unaccounted for.', <Sparkline values={h.map(x => x.pct)} color="#1e8e3e" />],
    ['Open SOS', String(t.open), `${t.waiting} waiting for a team`, undefined, 'all', 'Requests for help still open after duplicates are merged. Click to see them.', <Sparkline values={h.map(x => x.open)} color="#e8710a" />],
    ['Critical', String(t.critical), 'waiting, score 70+', t.critical ? 'bad' : undefined, 'critical', 'Life-threatening cases with no team yet. This should stay at 0.', null],
    ['Rescued', fmt(t.people), `${fmt(t.sheltered)} in shelters`, undefined, undefined, 'People brought out by rescue teams so far.', <Sparkline values={h.map(x => x.people)} color="#1a73e8" />],
    ['Teams busy', `${t.active}/${t.teamN}`, 'en route or on scene', undefined, undefined, 'Boats, tractors, ambulances and foot teams currently on a task.', null],
    ['Silent zones', String(t.silent), 'no contact for 60 min', t.silent ? 'warn' : undefined, undefined, 'Flooded zones where nobody has replied or messaged for 60 minutes: likely power or network failure.', null],
  ];
  return (
    <div className="kpis" role="region" aria-label="Key numbers">
      {k.map(([l, v, sub, tone, f, help, spark]) => (
        <button key={l} className={`kpi ${tone || ''}`} onClick={() => f && onFilter(f)} disabled={!f} title={help}>
          <small>{l}</small><span className="kpi-v"><b>{v}</b>{spark}</span><span className="kpi-sub">{sub}</span>
        </button>))}
    </div>
  );
}

/* ---------------- map tools, layers, legend ---------------- */
export function MapTools({ tool, setTool, onCitizen, citizen, gaps, onGaps, onStory }: { tool: 'pan' | 'lasso'; setTool: (t: 'pan' | 'lasso') => void; onCitizen: () => void; citizen: boolean; gaps: boolean; onGaps: () => void; onStory: (k: 'rescue' | 'find') => void }) {
  useSim();
  const g = sim.gaps(), urgent = g.filter(x => x.sev >= 80).length;
  return (
    <div className="maptools">
      <button className="tool story-btn" onClick={() => onStory('rescue')} title="Follow one family from their first message to a shelter, step by step"><PlayCircle size={16} aria-hidden /> Watch a rescue</button>
      <button className="tool story-btn alt" onClick={() => onStory('find')} title="See how Meetpu finds homes nobody has heard from"><Radar size={16} aria-hidden /> How we find people</button>
      <button className={`tool gaps-btn ${gaps ? 'on' : ''}`} aria-pressed={gaps} onClick={onGaps} title="Hide what is fine, show only blind spots (G)"><EyeOff size={16} aria-hidden /> Show what's missing {g.length > 0 && <span className={`gap-count ${urgent ? 'hot' : ''}`}>{g.length}</span>} <kbd>G</kbd></button>
      <button className={`tool citizen-btn ${citizen ? 'on' : ''}`} aria-pressed={citizen} onClick={onCitizen} title="Send an SOS the way a resident would"><MessageCircle size={16} aria-hidden /> Citizen view</button>
      <button className={`tool ${tool === 'lasso' ? 'on' : ''}`} aria-pressed={tool === 'lasso'} onClick={() => setTool(tool === 'lasso' ? 'pan' : 'lasso')} title="Select an area (S)">
        <Lasso size={16} aria-hidden /> Select area <kbd>S</kbd>
      </button>
      {tool === 'lasso' && <div className="tool-hint" role="status">Hold and drag on the map to draw around an area. <kbd>Esc</kbd> to cancel.</div>}
    </div>
  );
}
export function LayersControl({ layers, setLayers }: { layers: Layers; setLayers: (l: Layers) => void }) {
  const [open, setOpen] = useState(false); const ref = useRef<HTMLDivElement>(null); useDismiss(ref, open, () => setOpen(false));
  const opts: [keyof Layers, string, string][] = [
    ['people', 'Households', 'Registered homes and their check-in status'], ['flood', 'Flood extent', 'Observed and projected water'],
    ['zones', 'Zones', 'Watch, flooded and silent zones'], ['teams', 'Teams and routes', 'Live position of every rescue team'],
    ['heat', 'SOS heat map', 'Where open requests cluster'], ['radar', 'Live rain radar', 'Real radar from RainViewer, current'],
  ];
  return (
    <div className="layers-ctl" ref={ref}>
      <div className="basemap">
        <button className={!layers.satellite ? 'on' : ''} onClick={() => setLayers({ ...layers, satellite: false })} aria-pressed={!layers.satellite}><span className="thumb map" aria-hidden />Map</button>
        <button className={layers.satellite ? 'on' : ''} onClick={() => setLayers({ ...layers, satellite: true })} aria-pressed={layers.satellite}><span className="thumb sat" aria-hidden />Satellite</button>
        <button className={open ? 'on' : ''} onClick={() => setOpen(o => !o)} aria-expanded={open}><span className="thumb lay" aria-hidden><LayersIcon size={18} /></span>Layers</button>
      </div>
      {open && (
        <div className="popover layers-pop" role="dialog" aria-label="Map layers">
          {opts.map(([k, n, d]) => (
            <label key={k} className="layer-row"><input type="checkbox" checked={layers[k]} onChange={e => setLayers({ ...layers, [k]: e.target.checked })} /><span><b>{n}</b><small>{d}</small></span></label>))}
        </div>)}
    </div>
  );
}
export function Legend() {
  const [open, setOpen] = useState(false); const ref = useRef<HTMLDivElement>(null); useDismiss(ref, open, () => setOpen(false));
  return (
    <div className="legend" ref={ref}>
      <button className="legend-head" onClick={() => setOpen(o => !o)} aria-expanded={open}>Legend <ChevronDown size={14} style={{ transform: open ? 'rotate(180deg)' : undefined }} aria-hidden /></button>
      {open && (
        <div className="legend-body">
          <small>People asking for help</small>
          <span><i className="lg-pin" style={{ background: '#d93025' }}>4</i>Number = people there. Colour = how urgent</span>
          <span><i className="lg-pin" style={{ background: '#d93025' }} />Critical <i className="lg-pin" style={{ background: '#e8710a' }} />High <i className="lg-pin" style={{ background: '#c59a00' }} />Medium</span>
          <span><i className="lg-pin pulse" style={{ background: '#d93025' }} />Pulsing: still waiting for a team</span>
          <span><i className="lg-pin" style={{ background: '#e8710a', boxShadow: '0 0 0 2px #1a73e8' }} />Blue ring: team on the way</span>
          <small>Rescue teams</small>
          <span><i className="lg-line" style={{ background: '#1a73e8' }} />Help on the way (line shrinks as they arrive)</span>
          <span><i className="lg-line" style={{ background: '#1e8e3e' }} />Taking people to a shelter</span>
          <small>Homes</small>
          <span><i className="dot" style={{ background: '#b9c2c9' }} />Not asked yet <i className="dot" style={{ background: '#7d8a95' }} />No reply</span>
          <span><i className="dot" style={{ background: '#1e8e3e' }} />Safe <i className="dot" style={{ background: '#d93025' }} />Needs help <i className="dot" style={{ background: '#1a73e8' }} />Rescued</span>
          <span><i className="dot" style={{ background: '#8e44d8' }} />Silent area: no contact</span>
          <span><i className="dot ring" />Vulnerable person registered <i className="dot" style={{ background: '#2f7ee0', opacity: .5 }} />Flood water</span>
        </div>)}
    </div>
  );
}

/* ---------------- simulation bar ---------------- */
export function SimBar({ onScenario, onExitTry, onRestartTry }: { onScenario: (id: string) => void; onExitTry: () => void; onRestartTry: () => void }) {
  useSim();
  const [more, setMore] = useState(false); const moreRef = useRef<HTMLDivElement>(null); useDismiss(moreRef, more, () => setMore(false));
  const sc = sim.sc;
  const play = <button className="play" onClick={() => sim.setPlaying(!sim.playing)} aria-label={sim.playing ? 'Pause' : 'Play'}>{sim.playing ? <Pause size={16} /> : <Play size={16} />}</button>;
  if (sc.sandbox) return (
    <div className="simbar try-bar" role="region" aria-label="Your test controls">
      <span className="sim-tag mine" title="Other homes' replies and team movement are simulated. Your messages and how they are handled are real.">Your test</span>
      {play}
      <div className="sim-time"><b>{sim.clock()}</b><small>60× faster</small></div>
      <span className="grow" />
      <button className="btn small" onClick={onRestartTry}>Start again</button>
    </div>
  );
  return (
    <div className="simbar" role="region" aria-label="Replay controls">
      <span className="sim-tag" title="A replay of a flood night with simulated people and messages">Replay</span>
      {play}
      <div className="sim-time"><b>{sim.clock()}</b></div>
      <input type="range" min={0} max={sc.duration} value={Math.round(sim.tf)} onChange={e => sim.seek(+e.target.value)} aria-label="Replay time" />
      <select value={sim.speed} onChange={e => { sim.speed = +e.target.value; sim.emit(); }} aria-label="Speed">
        <option value={1}>1×</option><option value={2}>2×</option><option value={5}>5×</option><option value={10}>10×</option>
      </select>
      <div className="sim-more" ref={moreRef}>
        <button className="icon-btn" onClick={() => setMore(m => !m)} aria-expanded={more} aria-label="Replay settings" title="Replay settings"><Settings2 size={17} /></button>
        {more && <div className="popover sim-pop" role="dialog" aria-label="Replay settings">
          <label>Flood to replay<select value={sc.id} onChange={e => { onScenario(e.target.value); setMore(false); }}>
            {SCENARIOS.filter(x => !x.sandbox).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          <label>Team assignments<select value={sim.autoDispatch} onChange={e => { sim.autoDispatch = e.target.value as any; sim.emit(); }}>
            <option value="all">Approve every suggestion</option><option value="urgent">Approve high and critical only</option><option value="off">Officer assigns everything</option></select></label>
        </div>}
      </div>
    </div>
  );
}

/* ---------------- toasts ---------------- */
export function Toasts({ onOpen }: { onOpen: (r: SelRef) => void }) {
  useSim();
  const seen = useRef(0); const [items, setItems] = useState<(Toast & { exp: number })[]>([]);
  useEffect(() => {
    const all = sim.toasts.filter(t => t.id > seen.current);
    if (all.length) seen.current = Math.max(...all.map(t => t.id));
    // only confirm what the officer just did; urgent things are listed under "Needs action"
    const fresh = all.filter(t => t.tone !== 'critical');
    if (fresh.length) {
      // never show the same alert twice at once
      setItems(it => { const seenKey = new Set<string>(); return [...fresh.map(t => ({ ...t, exp: Date.now() + (t.tone === 'critical' ? 10000 : 6500) })), ...it].filter(t => { const k = t.title + '|' + t.body; if (seenKey.has(k)) return false; seenKey.add(k); return true; }).slice(0, 4); });
    }
  });
  useEffect(() => { const iv = setInterval(() => setItems(it => it.filter(t => t.exp > Date.now())), 500); return () => clearInterval(iv); }, []);
  const close = (id: number) => setItems(it => it.filter(t => t.id !== id));
  return (
    <div className="toasts" aria-live="polite">
      {items.map(t => (
        <div key={t.id} className={`toast ${t.tone}`}>
          {t.tone === 'critical' ? <AlertTriangle size={18} aria-hidden /> : t.tone === 'success' ? <CheckCircle2 size={18} aria-hidden /> : <Info size={18} aria-hidden />}
          <div><b>{t.title}</b><small>{t.body}</small></div>
          <div className="toast-acts">
            {t.undo && <button onClick={() => { t.undo!(); close(t.id); }}><Undo2 size={14} aria-hidden /> Undo</button>}
            {t.ref && <button onClick={() => { onOpen(t.ref as SelRef); close(t.id); }}>View</button>}
            <button className="icon-btn" aria-label="Dismiss" onClick={() => close(t.id)}><X size={14} /></button>
          </div>
        </div>))}
    </div>
  );
}

/* ---------------- dialogs ---------------- */
export function Dialog({ title, children, onClose, actions }: { title: string; children: React.ReactNode; onClose: () => void; actions: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.querySelector<HTMLElement>('button.primary, button')?.focus(); const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []);
  return (
    <div className="scrim" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <header><h2>{title}</h2><button className="icon-btn" aria-label="Close" onClick={onClose}><X size={18} /></button></header>
        <div className="dialog-body">{children}</div>
        <footer>{actions}</footer>
      </div>
    </div>
  );
}
export function HelpDialog({ onClose }: { onClose: () => void }) {
  const rows = [['/', 'Search cases, streets, zones, teams'], ['S', 'Select an area on the map'], ['J / K', 'Next / previous case in the queue'], ['A', 'Assign the suggested team to the open case'], ['Space', 'Play or pause the simulation'], ['Esc', 'Close panel, cancel drawing'], ['?', 'Show this help']];
  return (
    <Dialog title="Keyboard shortcuts" onClose={onClose} actions={<button className="btn primary" onClick={onClose}>Done</button>}>
      <table className="keys"><tbody>{rows.map(([k, d]) => <tr key={k}><td><kbd>{k}</kbd></td><td>{d}</td></tr>)}</tbody></table>
      <p className="muted">Colours: red = critical or needs help, orange = high, amber = watch, green = safe or done, blue = team en route or rescued, purple = silent zone.</p>
    </Dialog>
  );
}
