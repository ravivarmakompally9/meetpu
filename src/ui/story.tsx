import { ReactNode, useEffect, useRef, useState } from 'react';
import { Check, FastForward, Pause, Play, RotateCcw, X } from 'lucide-react';
import { Incident, Team, TEAM_LABEL, sim } from '../sim/engine';
import { scoreParts } from '../sim/triage';
import { LngLat, ellipse, km } from '../sim/geo';
import type { MapFocus, MapHandle } from '../map/MapView';
import { ChannelIcon, useSim } from './common';

export type StoryKind = 'rescue' | 'find';

/**
 * A guided walk-through that plays the live simulation and explains each moment.
 * Steps advance when the simulation reaches them, so what the viewer reads is what the map is showing.
 */
interface Step {
  title: string;
  when: () => boolean;
  body: () => ReactNode;
  hold?: number;           // pause the simulation this long so the viewer can read
  speed?: number;          // simulation speed while this step runs
  focus?: () => { pts: LngLat[]; maxZoom?: number } | null;
  follow?: boolean;        // keep the camera on the focus while this step runs
  mark?: () => MapFocus | null;
  enter?: () => void;
}

const clock = (m: number | null | undefined) => (m == null ? '–' : sim.clock(m));
const pct = (id: string) => { const c = sim.zoneCounts(id); return { safe: c.safe + c.rescued, need: c.need, silent: c.silent, total: c.total, p: Math.round(((c.safe + c.rescued) / c.total) * 100), vul: c.vul }; };

/* ---------------- story 1: one family, from first message to shelter ---------------- */
const FAM_C: LngLat = [80.2135, 12.9748];
const fam = (): Incident | undefined => sim.byKey['family'];
const famTeam = (): Team | undefined => { const f = fam(); return f?.team ? sim.teams.find(t => t.id === f.team) : undefined; };
const famMark = (): MapFocus => ({ inc: fam()?.id ?? null, team: famTeam()?.id ?? null });

function Quote({ m, sms }: { m: { ch: string; from: string; text: string }; sms?: boolean }) {
  return <div className={`story-quote ${sms ? 'sms' : ''}`}><small><ChannelIcon ch={m.ch} size={12} /> {m.ch} · {m.from}</small><q>{m.text}</q></div>;
}
function Chans({ inc }: { inc: Incident }) {
  const by: Record<string, number> = {};
  inc.msgs.filter(m => m.ch !== 'Outbound').forEach(m => { by[m.ch] = (by[m.ch] || 0) + 1; });
  const n = Object.values(by).reduce((a, b) => a + b, 0);
  return <div className="story-chans">{Object.entries(by).map(([ch, k]) => <span key={ch}><ChannelIcon ch={ch} size={12} /> {ch} ×{k}</span>)}<span className="story-arrow">= {n} messages → 1 case</span></div>;
}

const RESCUE: Step[] = [
  {
    title: 'Water is rising in Velachery', when: () => true, speed: 1.2,
    focus: () => ({ pts: [FAM_C, [80.2165, 12.9775]], maxZoom: 14.6 }),
    body: () => <><p>It is <b>{clock(sim.m)}</b>. Velachery is flooding and it is still raining hard.</p><p>Each small dot is a registered home. Watch <b>Vijayanagar 3rd Street</b>, in the middle of the map. A family there is about to ask for help.</p></>,
  },
  {
    title: 'A family asks for help', when: () => !!fam(), hold: 7000, mark: famMark,
    focus: () => ({ pts: [FAM_C], maxZoom: 15.2 }),
    body: () => { const f = fam()!; return <><Quote m={f.msgs[0]} /><p>Meetpu puts a <b>pin</b> on their street and reads the message: <b>elderly, a baby, ground floor</b>. The number on the pin is how many people are there ({f.people ?? '?'}).</p></>; },
  },
  {
    title: 'The same family, reported again', when: () => (fam()?.msgs.length || 0) >= 2, hold: 7000, mark: famMark,
    body: () => { const f = fam()!; return <><Quote m={f.msgs[1]} /><p>Her son in Bengaluru asks too. Different person, different phone, but the <b>same street</b>. Meetpu adds it to the <b>same case</b> instead of making a new one. One family, one boat.</p><Chans inc={f} /></>; },
  },
  {
    title: 'It jumps to the top of the list', when: () => { const f = fam(); return !!f && sim.score(f) >= 70; }, hold: 7000, mark: famMark,
    body: () => { const f = fam()!, s = sim.score(f); return <><div className="story-big"><b className="crit">{s}</b><span>of 100 · Critical</span></div>
      <ul className="story-parts">{scoreParts(f, sim.m).map(([n, l]) => <li key={l}><b>+{n}</b><span>{l}</span></li>)}</ul>
      <p>The son said his father is <b>on oxygen</b>. Every reason is shown, so the officer can see why this family comes first.</p></>; },
  },
  {
    title: 'The nearest boat is sent', when: () => { const f = fam(); return !!f && f.status !== 'new'; }, hold: 7500, mark: famMark,
    focus: () => { const f = fam()!, t = famTeam(); return { pts: [f.c, t?.trip?.from || f.c], maxZoom: 15 }; },
    body: () => { const f = fam()!, t = famTeam(); if (!t) return <p>A team is assigned.</p>;
      const d = t.trip ? km(t.trip.from, f.c).toFixed(1) : '–';
      return <><p><b>{t.id}</b>, a {TEAM_LABEL[t.type].toLowerCase()} with {t.crew}, is free and {d} km away. Meetpu suggests it and the officer approves.</p>
        <Quote m={{ ch: 'SMS', from: 'To Lakshmi', text: `Rescue team ${t.id} is coming, about ${f.eta} min. Stay on the highest floor you can reach.` }} sms />
        <p>The family knows help is coming. They do not need to keep calling.</p></>; },
  },
  {
    title: 'Help is on the way', when: () => true, speed: 1, follow: true, mark: famMark,
    focus: () => { const f = fam()!, t = famTeam(); return { pts: t ? [f.c, sim.teamPos(t).p] : [f.c], maxZoom: 15.2 }; },
    body: () => { const f = fam()!, t = famTeam(); const eta = t?.trip && t.inc === f.id && t.st === 'out' ? Math.max(0, Math.round(t.trip.start + t.trip.dur - sim.tf)) : 0;
      return <><div className="story-big"><b className="blue">{eta}</b><span>min away</span></div>
        <p>The <b style={{ color: '#1a73e8' }}>blue line</b> is the boat's route. It gets shorter as the boat gets closer.</p>
        <p>More people keep reporting this family on X, 1913 and WhatsApp. Each one is added to the same case:</p><Chans inc={f} /></>; },
  },
  {
    title: 'The boat reaches the house', when: () => { const f = fam(); return !!f && (f.status === 'onscene' || f.status === 'rescued'); }, hold: 5000, mark: famMark,
    focus: () => ({ pts: [fam()!.c], maxZoom: 15.6 }),
    body: () => { const f = fam()!; return <><p><b>{f.team}</b> is with the family, {f.arrivedAt! - f.assignedAt!} min after it was sent. The pin turns green on the map as the team marks arrival.</p></>; },
  },
  {
    title: 'Rescued and taken to a shelter', when: () => fam()?.status === 'rescued', hold: 7000, speed: 1.5, follow: true, mark: famMark,
    focus: () => { const f = fam()!, t = famTeam(), cp = sim.camps.find(c => c.id === t?.trip?.camp); return { pts: cp ? [f.c, cp.c] : [f.c], maxZoom: 15 }; },
    body: () => { const f = fam()!; return <><div className="story-big"><b className="green">{f.people || 2}</b><span>people safe</span></div>
      <p>Rescued <b>{f.closedAt! - f.t0} min</b> after the first message. The <b style={{ color: '#1e8e3e' }}>green line</b> shows the boat taking them to <b>{f.shelter}</b>, the nearest open shelter with space.</p></>; },
  },
  {
    title: 'Their family can check', when: () => { const f = fam(), t = famTeam(); return f?.status === 'rescued' && !(t && t.st === 'drop' && t.inc === f.id); }, speed: 1.5, mark: famMark,
    body: () => { const f = fam()!; return <>
      <p>Arjun, in Bengaluru, types his mother's number into <b>Check on family</b> and sees:</p>
      <Quote m={{ ch: 'Web', from: 'Check on family · 98410 x4410', text: `Rescued · taken to ${f.shelter} · reference ${f.ref}` }} sms />
      <p>For privacy, it never shows the exact location.</p>
      <div className="story-summary">
        <div><b>{clock(f.t0)}</b><small>First message</small></div>
        <div><b>{clock(f.assignedAt)}</b><small>Boat sent ({f.assignedAt! - f.t0} min)</small></div>
        <div><b>{clock(f.closedAt)}</b><small>Rescued ({f.closedAt! - f.t0} min)</small></div>
        <div><b>{f.msgs.filter(m => m.ch !== 'Outbound').length} → 1</b><small>Messages → cases</small></div>
      </div></>; },
  },
];

/* ---------------- story 2: how we find people nobody has heard from ---------------- */
const FZ = ['perungudi', 'madipakkam', 'perumbakkam'];
const zArea = (id: string) => { const z = sim.zones[id].def; return ellipse(z.c, z.rx * 1.1, z.ry * 1.1, z.rot); };
let patrolInc: string | null = null;
const patrolTeam = () => { const i = sim.incidents.find(x => x.id === patrolInc); return i?.team || null; };
function Bars({ ids }: { ids: string[] }) {
  return <div className="story-bars">{ids.map(id => { const c = pct(id), w = (n: number) => `${(n / c.total) * 100}%`; return (
    <div key={id}><div className="lbl">{sim.zones[id].def.n}<span>{c.p}% safe · {c.total.toLocaleString('en-IN')} homes</span></div>
      <div className="story-bar"><i style={{ width: w(c.safe), background: '#1e8e3e' }} /><i style={{ width: w(c.need), background: '#d93025' }} /><i style={{ width: w(c.silent), background: '#8e44d8' }} /></div></div>); })}
    <div className="story-key"><span><i style={{ background: '#1e8e3e' }} />Replied safe or rescued</span><span><i style={{ background: '#d93025' }} />Needs help</span><span><i style={{ background: '#8e44d8' }} />Silent</span><span><i style={{ background: '#b9c2c9' }} />No reply yet</span></div></div>;
}

const FIND: Step[] = [
  {
    title: 'Three areas start to flood', when: () => true, speed: 2,
    enter: () => { patrolInc = null; },
    focus: () => ({ pts: FZ.flatMap(zArea), maxZoom: 13.4 }),
    body: () => <><p>At <b>{clock(sim.m)}</b>, Perungudi, Madipakkam and Perumbakkam are flooding. That is <b>{FZ.reduce((a, id) => a + sim.zones[id].def.hh, 0).toLocaleString('en-IN')} registered homes</b>.</p><p>Each grey dot is one home. Grey means: <b>we do not know yet</b> if the people there are safe.</p></>,
  },
  {
    title: 'Meetpu asks every home: are you safe?', when: () => sim.zones.perungudi.checkinAt != null, hold: 7000,
    body: () => <><Quote m={{ ch: 'SMS', from: 'To every home in the 3 areas', text: 'Flood alert. Are you safe? Reply 1 Safe, 2 Need help, 3 Urgent.' }} sms />
      <p>The blue waves show the message going out by <b>SMS and WhatsApp</b> to all homes at once. SMS still works when mobile data is down.</p></>,
  },
  {
    title: 'Replies come in', when: () => sim.m >= (sim.zones.perungudi.checkinAt ?? 1e9) + 6, speed: 3,
    body: () => <><p>Each reply turns a dot <b style={{ color: '#1e8e3e' }}>green</b> (safe). A reply of “2” or “3” turns it <b style={{ color: '#d93025' }}>red</b> and becomes a rescue case on the map.</p><Bars ids={FZ} /></>,
  },
  {
    title: 'One area stays quiet', when: () => sim.m >= (sim.zones.perungudi.checkinAt ?? 1e9) + 32, speed: 6, mark: () => ({ zone: 'perumbakkam' }),
    focus: () => ({ pts: zArea('perumbakkam').concat(zArea('perungudi')), maxZoom: 13.6 }),
    body: () => <><p>Look at <b>Perumbakkam</b>, at the bottom. Its neighbours are answering, but it has sent <b>no replies and no messages</b> since the alert.</p><Bars ids={['perungudi', 'perumbakkam']} /><p>In a flooded area, silence is a warning sign, not good news. (Fast-forwarding.)</p></>,
  },
  {
    title: 'Meetpu flags a silent area', when: () => sim.zones.perumbakkam.silent, hold: 8000, speed: 2, mark: () => ({ zone: 'perumbakkam' }),
    focus: () => ({ pts: zArea('perumbakkam'), maxZoom: 14.2 }),
    body: () => { const c = pct('perumbakkam'); return <><p>After <b>60 minutes</b> with no contact, Perumbakkam turns <b style={{ color: '#8e44d8' }}>purple</b>. Power or the phone network is probably down there.</p>
      <div className="story-big"><b style={{ color: '#8e44d8' }}>{c.total.toLocaleString('en-IN')}</b><span>homes unaccounted for · {c.vul} with a vulnerable person</span></div>
      <p>Without Meetpu this area would just look calm. Here it is the top item in <b>Show what's missing</b>.</p></>; },
  },
  {
    title: 'A patrol boat goes in', when: () => true, speed: 4, follow: true,
    enter: () => {
      const z = sim.zones.perumbakkam;
      if (z.patrolAt == null) sim.sendPatrol('perumbakkam');
      patrolInc = z.patrolInc;
    },
    mark: () => ({ zone: 'perumbakkam', team: patrolTeam(), inc: patrolInc }),
    focus: () => { const t = sim.teams.find(x => x.id === patrolTeam()); return { pts: t ? zArea('perumbakkam').concat([sim.teamPos(t).p]) : zArea('perumbakkam'), maxZoom: 14 }; },
    body: () => { const t = sim.teams.find(x => x.id === patrolTeam()); return <><p>The officer clicks <b>Send patrol</b>. {t ? <>The nearest free boat, <b>{t.id}</b>, goes in</> : 'A boat goes in'} with a <b>satellite phone</b> to knock on doors and get people to reply.</p>{t?.trip && t.st === 'out' && <div className="story-big"><b className="blue">{Math.max(0, Math.round(t.trip.start + t.trip.dur - sim.tf))}</b><span>min away</span></div>}<p>Follow the <b style={{ color: '#1a73e8' }}>blue line</b>. Contact comes back when the boat gets there.</p></>; },
  },
  {
    title: 'Contact is back', when: () => sim.zones.perumbakkam.restoredAt != null, hold: 6000, speed: 2, mark: () => ({ zone: 'perumbakkam', team: patrolTeam() }),
    focus: () => ({ pts: zArea('perumbakkam'), maxZoom: 14.2 }),
    body: () => <><p>The patrol reached Perumbakkam. Replies are arriving again: purple dots are turning green, or red where people need help.</p><Bars ids={['perumbakkam']} /></>,
  },
  {
    title: 'Nobody is left unknown', when: () => sim.m >= (sim.zones.perumbakkam.restoredAt ?? 1e9) + 25, speed: 2,
    focus: () => ({ pts: FZ.flatMap(zArea), maxZoom: 13.4 }),
    body: () => <><Bars ids={FZ} /><p>Every flooded home ends up <b>safe</b>, <b>rescued</b> or <b>being checked</b>. The control room always knows which homes it has not heard from, and goes to find them.</p></>,
  },
];

export function Story({ kind, mapRef, onFocus, onExit, onSwitch }: { kind: StoryKind; mapRef: React.RefObject<MapHandle>; onFocus: (f: MapFocus | null) => void; onExit: () => void; onSwitch: (k: StoryKind) => void }) {
  const v = useSim();
  const steps = kind === 'rescue' ? RESCUE : FIND;
  const [i, setI] = useState(0);
  const [hold, setHold] = useState<{ ms: number; key: number } | null>(null);
  const [paused, setPaused] = useState(false);
  const [ff, setFf] = useState(false);
  const pausedRef = useRef(false); pausedRef.current = paused;
  const holdTimer = useRef<number>();
  const listRef = useRef<HTMLOListElement>(null);
  const focusKey = useRef('');
  // refs are the source of truth: a simulation update inside an effect can re-render before state lands
  const iRef = useRef(0), holdRef = useRef(false);
  const setMark = (f: MapFocus | null) => { const k = JSON.stringify(f); if (k !== focusKey.current) { focusKey.current = k; onFocus(f); } };

  const release = () => { window.clearTimeout(holdTimer.current); holdRef.current = false; setHold(null); if (!pausedRef.current) sim.setPlaying(true); };
  const enter = (k: number) => {
    const s = steps[k];
    iRef.current = k; setI(k);
    s.enter?.();
    setFf(false);
    if (s.speed) sim.speed = s.speed;
    setMark(s.mark?.() ?? null);
    const f = s.focus?.(); if (f) mapRef.current?.fitPoints(f.pts, f.maxZoom);
    if (s.hold) { holdRef.current = true; sim.setPlaying(false); setHold({ ms: s.hold, key: Date.now() }); holdTimer.current = window.setTimeout(release, s.hold); }
    setTimeout(() => listRef.current?.querySelector('.now')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 60);
  };

  // start: replay from just before the story begins
  useEffect(() => {
    if (sim.sc.id !== 'chennai') sim.load('chennai');
    sim.autoDispatch = 'all';
    sim.seek(kind === 'rescue' ? 97 : 86);
    sim.setPlaying(true);
    enter(0);
    return () => { window.clearTimeout(holdTimer.current); sim.speed = 2; focusKey.current = ''; onFocus(null); if (!sim.playing) sim.setPlaying(true); };
  }, [kind]);

  // advance when the simulation reaches the next moment
  useEffect(() => {
    const k = iRef.current;
    if (holdRef.current || k >= steps.length - 1) return;
    if (steps[k + 1].when()) enter(k + 1);
    else if (steps[k].mark) setMark(steps[k].mark!());
  }, [v, hold, i]);

  // keep the camera on the action during "follow" steps
  useEffect(() => {
    if (!steps[i].follow) return;
    const t = window.setInterval(() => { const f = steps[i].focus?.(); if (f && !hold) mapRef.current?.fitPoints(f.pts, f.maxZoom); }, 3500);
    return () => window.clearInterval(t);
  }, [i, hold]);

  const togglePause = () => { const p = !paused; setPaused(p); if (p) sim.setPlaying(false); else if (!hold) sim.setPlaying(true); };
  const next = () => { if (hold) release(); else { setFf(true); sim.speed = 8; if (!paused) sim.setPlaying(true); } };
  const last = i === steps.length - 1;

  return (
    <aside className="story" aria-label="Guided story" aria-live="polite">
      <header>
        <div><div className="kicker"><Play size={12} aria-hidden /> {kind === 'rescue' ? 'Watch a rescue' : 'How we find people'} · step {i + 1} of {steps.length}</div>
          <h2>{kind === 'rescue' ? 'One family, from first message to safety' : 'Finding homes nobody has heard from'}</h2></div>
        <button className="icon-btn" onClick={onExit} aria-label="Leave the story"><X size={18} /></button>
      </header>
      <ol className="story-steps" ref={listRef}>
        {steps.map((s, k) => (
          <li key={k} className={`story-step ${k < i ? 'done' : k === i ? 'now' : ''}`}>
            <span className="n">{k < i ? <Check size={13} /> : k + 1}</span>
            <span className="t">{s.title}</span>
            {k === i && <div className="story-body">{s.body()}</div>}
          </li>))}
      </ol>
      <div className="story-foot">
        {hold && !paused && <div className="story-hold" aria-hidden><i key={hold.key} style={{ animationDuration: `${hold.ms}ms` }} /></div>}
        {!last ? (
          <div className="story-ctl">
            <button className="btn small" onClick={togglePause}>{paused ? <><Play size={13} aria-hidden /> Play</> : <><Pause size={13} aria-hidden /> Pause</>}</button>
            <span className="grow">{paused ? 'Paused' : hold ? 'Take a moment to read…' : ff ? 'Fast-forwarding to the next moment…' : `Playing · ${clock(sim.m)}`}</span>
            <button className="btn primary small" onClick={next}><FastForward size={13} aria-hidden /> {hold ? 'Continue' : 'Skip ahead'}</button>
          </div>
        ) : (
          <div className="story-ctl">
            <button className="btn small" onClick={() => { holdRef.current = false; setHold(null); setPaused(false); sim.seek(kind === 'rescue' ? 97 : 86); sim.setPlaying(true); enter(0); }}><RotateCcw size={13} aria-hidden /> Watch again</button>
            <span className="grow" />
            <button className="btn primary small" onClick={() => onSwitch(kind === 'rescue' ? 'find' : 'rescue')}>{kind === 'rescue' ? 'Next: how we find people' : 'Next: watch a rescue'}</button>
          </div>
        )}
      </div>
    </aside>
  );
}
