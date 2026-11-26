import { useCallback, useEffect, useRef, useState } from 'react';
import MapView, { Layers, MapHandle, SelRef } from './map/MapView';
import { sim } from './sim/engine';
import { LngLat } from './sim/geo';
import { HelpDialog, Legend, LayersControl, Mode, NavRail, SimBar, Toasts, TopBar, View } from './ui/chrome';
import { LeftPanel, QFilter, QSort, queue } from './ui/panels';
import { DetailDrawer } from './ui/drawers';
import { ActivityView, CasesView, ReportsView, SheltersView, TeamsView } from './ui/views';
import { CitizenPanel, Tour } from './ui/extras';
import { Situation } from './ui/situation';
import { GapsPanel } from './ui/gaps';
import { ArrowLeft } from 'lucide-react';
import { Story, StoryKind } from './ui/story';
import { TryIt, Welcome, T as TRY, resetTry } from './ui/tryit';
import { GoLive } from './ui/golive';
import type { MapFocus } from './map/MapView';

const welcomeSeen = () => { try { return localStorage.getItem('meetpu-welcome') === '1'; } catch { return false; } };
const markWelcome = () => { try { localStorage.setItem('meetpu-welcome', '1'); } catch { /* storage blocked */ } };
const tourSeen = () => { try { return localStorage.getItem('meetpu-tour') === '1'; } catch { return false; } };
const markTour = () => { try { localStorage.setItem('meetpu-tour', '1'); } catch { /* storage blocked */ } };

export default function App() {
  const [view, setView] = useState<View>('map');
  const [sel, setSel] = useState<SelRef>(null);
  const [area, setArea] = useState<LngLat[] | null>(null);
  const [tool, setTool] = useState<'pan' | 'lasso'>('pan');
  const [layers, setLayers] = useState<Layers>({ people: true, flood: true, zones: true, teams: true, heat: false, radar: false, satellite: false });
  const [tab, setTab] = useState<'cases' | 'zones' | 'teams'>('cases');
  const [filter, setFilter] = useState<QFilter>('all');
  const [sort, setSort] = useState<QSort>('urgency');
  const [help, setHelp] = useState(false);
  const [scen, setScen] = useState(sim.sc.id);
  const [tour, setTour] = useState(false);
  const [citizen, setCitizen] = useState(false);
  const [gaps, setGaps] = useState(false);
  const [story, setStory] = useState<StoryKind | null>(null);
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const [tryOn, setTryOn] = useState(false);
  const [picking, setPicking] = useState(false);
  const [welcome, setWelcome] = useState(false);
  const [live, setLive] = useState(false);
  const [narrowOk, setNarrowOk] = useState(false);
  const [, bump] = useState(0);
  // first visit: show the start screen so a new viewer knows what is a demo and what they can try themselves
  useEffect(() => { if (!welcomeSeen()) { const t = setTimeout(() => setWelcome(true), 900); return () => clearTimeout(t); } }, []);
  const mapRef = useRef<MapHandle>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const locate = (r: SelRef): { c: LngLat; z: number } | null => {
    if (!r) return null;
    if (r.type === 'incident') { const i = sim.incidents.find(x => x.id === r.id); return i ? { c: i.c, z: 15 } : null; }
    if (r.type === 'zone') { const z = sim.zones[r.id]; return z ? { c: z.def.c, z: 13.8 } : null; }
    if (r.type === 'team') { const t = sim.teams.find(x => x.id === r.id); return t ? { c: sim.teamPos(t).p, z: 14.5 } : null; }
    if (r.type === 'site') { const s = sim.sites.find(x => x.id === r.id); return s ? { c: s.c, z: 15 } : null; }
    const c = sim.camps.find(x => x.id === r.id); return c ? { c: c.c, z: 15 } : null;
  };
  const open = useCallback((r: SelRef, fly = true) => {
    setView('map'); setArea(null); setTool('pan'); setSel(r); setCitizen(false);
    if (r?.type === 'incident') setTab('cases');
    const l = locate(r); if (l && fly) setTimeout(() => mapRef.current?.flyTo(l.c, l.z), 30);
    if (r?.type === 'incident') setTimeout(() => document.getElementById(`case-${r.id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 60);
  }, []);
  const clearUi = () => { setView('map'); setSel(null); setArea(null); setCitizen(false); setGaps(false); setTool('pan'); setPicking(false); };
  const startLive = () => {
    clearUi(); setStory(null); setFocus(null);
    if (tryOn || sim.sc.id !== 'chennai') { setTryOn(false); sim.load('chennai'); setScen('chennai'); sim.speed = 2; sim.autoDispatch = 'all'; sim.seek(150); }
    sim.setPlaying(false); setLive(true);
  };
  const exitLive = () => { setLive(false); sim.setPlaying(true); };
  const startTry = () => {
    setLive(false); clearUi(); setStory(null); resetTry();
    sim.load('sandbox'); setScen('sandbox'); sim.speed = 1; sim.autoDispatch = 'off'; sim.setPlaying(true);
    setTryOn(true); setTab('cases'); setFilter('all');
  };
  const backToDemo = () => {
    setLive(false); clearUi(); setTryOn(false); setFocus(null);
    sim.load('chennai'); setScen('chennai'); sim.speed = 2; sim.autoDispatch = 'all'; sim.seek(150); sim.setPlaying(true);
  };
  const startStory = (k: StoryKind) => {
    setLive(false); clearUi(); setTryOn(false);
    if (sim.sc.id !== 'chennai') { sim.load('chennai'); setScen('chennai'); }
    setStory(k);
  };
  const onScenario = (id: string) => {
    if (id === 'sandbox') { startTry(); return; }
    setStory(null); setTryOn(false); sim.autoDispatch = 'all'; sim.speed = 2;
    sim.load(id); setScen(id); setSel(null); setArea(null); setTool('pan'); setGaps(false); sim.setPlaying(true);
  };

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
      if (document.querySelector('.scrim')) return;
      if (live) { if (e.key === 'Escape') exitLive(); return; }
      if (story) { if (e.key === 'Escape') setStory(null); return; }
      if (picking && e.key === 'Escape') { setPicking(false); return; }
      if (e.key === '/') { e.preventDefault(); searchRef.current?.focus(); }
      else if (e.key === 's' || e.key === 'S') { setView('map'); setSel(null); setTool(x => (x === 'lasso' ? 'pan' : 'lasso')); }
      else if (e.key === 'Escape') { setTool('pan'); setArea(null); setCitizen(false); setSel(x => { if (!x) setGaps(false); return null; }); }
      else if (e.key === '?') setHelp(true);
      else if (e.key === 'g' || e.key === 'G') { setView('map'); setCitizen(false); setArea(null); setSel(null); setGaps(x => !x); }
      else if (e.key === ' ') { e.preventDefault(); sim.setPlaying(!sim.playing); }
      else if (e.key === 'j' || e.key === 'k') {
        const l = queue(filter, sort); if (!l.length) return;
        const cur = sel?.type === 'incident' ? l.findIndex(i => i.id === sel.id) : -1;
        const n = e.key === 'j' ? Math.min(l.length - 1, cur + 1) : Math.max(0, cur - 1);
        open({ type: 'incident', id: l[n].id });
      } else if (e.key === 'a' || e.key === 'A') {
        if (sel?.type === 'incident') sim.officerAssign(sel.id);
      }
    };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [filter, sort, sel, open, story, picking, live]);

  const liveOn = view === 'map' && live;
  const storyOn = view === 'map' && !!story && !liveOn;
  const tryActive = view === 'map' && tryOn && !storyOn && !liveOn;
  const mode: Mode = live ? 'live' : story ? 'story' : tryOn ? 'try' : 'room';
  const onMode = (m: Mode) => {
    setView('map');
    if (m === 'try') startTry();
    else if (m === 'story') startStory('rescue');
    else if (m === 'live') startLive();
    else { if (live) exitLive(); setStory(null); if (tryOn) backToDemo(); }
  };
  const toCases = (f: string) => { setTab('cases'); setFilter(f as QFilter); };
  const showGaps = () => { setSel(null); setArea(null); setCitizen(false); setTool('pan'); setGaps(true); };

  // The right-hand panel always holds exactly one thing
  const side = storyOn ? <Story kind={story!} mapRef={mapRef} onFocus={setFocus} onExit={() => setStory(null)} onSwitch={k => setStory(k)} />
    : tryActive ? <TryIt mapRef={mapRef} picking={picking} setPicking={setPicking} onFocus={setFocus} onExit={backToDemo} onRestart={startTry}
        onGaps={() => { setSel(null); setArea(null); setGaps(true); }} onReports={() => setView('reports')} />
    : citizen ? <CitizenPanel onClose={() => setCitizen(false)} onOpen={r => open(r)} />
    : (sel || area) ? <>
        {gaps && <button className="back-gaps" onClick={() => { setSel(null); setArea(null); }}><ArrowLeft size={15} aria-hidden /> Back to what's missing</button>}
        <DetailDrawer sel={sel} area={area} onClose={() => setSel(null)} onClearArea={() => setArea(null)} onSelect={r => open(r)} onFly={(c, z) => mapRef.current?.flyTo(c, z)} /></>
    : gaps ? <GapsPanel onClose={() => setGaps(false)} onOpen={r => open(r)} onFocus={g => { if (g.area) mapRef.current?.fitArea(g.area); else if (g.where) mapRef.current?.flyTo(g.where, 15); }} />
    : <Situation onOpen={r => open(r)} onFilter={toCases} onZones={() => setTab('zones')} onGaps={showGaps}
        onCitizen={() => { setSel(null); setArea(null); setTool('pan'); setGaps(false); setCitizen(true); }}
        onLasso={() => { setSel(null); setCitizen(false); setTool(t => (t === 'lasso' ? 'pan' : 'lasso')); }} lasso={tool === 'lasso'} />;

  return (
    <div className="app">
      <TopBar mode={mode} onMode={onMode} onHelp={() => setWelcome(true)} onPick={r => open(r)} searchRef={searchRef} />
      <div className="shell">
        <NavRail view={view} setView={v => { setView(v); if (v !== 'map') setTool('pan'); }} onHelp={() => setHelp(true)} />
        <main className={`stage ${view === 'map' ? '' : 'page-mode'} ${storyOn ? 'story-mode' : ''} ${tryActive ? 'try-mode' : ''} ${liveOn ? 'live-mode' : ''} ${gaps ? 'gaps-mode' : ''}`}>
          <MapView ref={mapRef} selected={sel} onSelect={r => { if (!story && !picking) open(r, false); }} tool={tool} scenarioId={scen}
            onLasso={poly => { setTool('pan'); setSel(null); setArea(poly); mapRef.current?.fitArea(poly); }} onCancelTool={() => setTool('pan')} area={area} layers={layers} gapsMode={gaps && view === 'map'} focus={storyOn || tryActive ? focus : null} storyMode={storyOn} tryMode={tryActive}
            picking={tryActive && picking} onPick={c => { TRY.here = c; setPicking(false); bump(x => x + 1); }} here={tryOn ? TRY.here : null} />
          {view === 'map' && (<>
            {!storyOn && !liveOn && !tryActive && <LeftPanel tab={tab} setTab={setTab} filter={filter} setFilter={setFilter} sort={sort} setSort={setSort} selected={sel} onSelect={r => open(r)} />}
            <div className="map-focus" aria-hidden />
            {!liveOn && <div className="map-bl"><Legend /><LayersControl layers={layers} setLayers={setLayers} /></div>}
            {tool === 'lasso' && <div className="map-hint" role="status">Hold and drag on the map to draw around an area. <kbd>Esc</kbd> to cancel.</div>}
            {tryActive && picking && <div className="map-hint" role="status"><b>Click on the map where you are.</b> Press Esc to cancel.</div>}
            {liveOn ? <GoLive mapRef={mapRef} onExit={exitLive} onControlRoom={backToDemo} onTry={startTry} /> : <aside className="side">{side}</aside>}
          </>)}
          {view !== 'map' && (
            <div className="page-layer">
              {view === 'cases' && <CasesView onOpen={open} />}
              {view === 'teams' && <TeamsView onOpen={open} />}
              {view === 'shelters' && <SheltersView onOpen={open} />}
              {view === 'activity' && <ActivityView onOpen={open} />}
              {view === 'reports' && <ReportsView />}
            </div>)}
          {!liveOn && <SimBar onScenario={onScenario} onExitTry={backToDemo} onRestartTry={startTry} />}
          {!storyOn && !tryActive && !liveOn && <div className="map-alerts"><Toasts onOpen={r => open(r)} /></div>}
        </main>
      </div>
      {!narrowOk && (
        <div className="narrow-note" role="dialog" aria-modal="true" aria-label="Window too narrow">
          <div><b>Make the window wider</b>
            <p>Meetpu is a control-room screen built for laptops and desktops, at least 1100 pixels wide. In a narrow window the panels have to sit on top of each other.</p>
            <p className="muted">Widen this window, or open the phone page: ask for help and check on family.</p>
            <div className="narrow-acts"><button className="btn primary" onClick={() => { location.hash = '#sos'; }}>Open the phone page</button><button className="btn" onClick={() => setNarrowOk(true)}>Show it anyway</button></div></div>
        </div>)}
      {help && <HelpDialog onClose={() => setHelp(false)} />}
      {tour && view === 'map' && <Tour onClose={() => { setTour(false); markTour(); }} />}
      {welcome && <Welcome onClose={() => { setWelcome(false); markWelcome(); }} onPick={k => {
        setWelcome(false); markWelcome();
        if (k === 'tour') { onMode('room'); setTimeout(() => setTour(true), 400); } else if (k === 'try') startTry(); else if (k === 'golive') { setView('map'); startLive(); } else if (k === 'rescue' || k === 'find') startStory(k);
        else { if (tryOn || sim.sc.id !== 'chennai') backToDemo(); setStory(null); setTimeout(() => { if (!tourSeen()) setTour(true); }, 400); }
      }} />}
    </div>
  );
}
