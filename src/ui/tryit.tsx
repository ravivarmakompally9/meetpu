import { ReactNode, useEffect, useRef, useState } from 'react';
import { Radar, Check, Crosshair, EyeOff, FileText, Heart, LifeBuoy, MapPin, Monitor, RotateCcw, Send, Smartphone, Users, X } from 'lucide-react';
import { Depth, needsText, scoreParts, sevOf } from '../sim/triage';
import { Incident, TEAM_LABEL, sim } from '../sim/engine';
import { LngLat, km, off } from '../sim/geo';
import type { MapFocus, MapHandle } from '../map/MapView';
import { ChannelIcon, TeamIcon, useSim } from './common';

/**
 * "Try it yourself": nothing is scripted. The person testing plays every role in turn:
 * the control room, a resident, a relative, the rescue crew and the family.
 * Their own words go through the same triage, matching and dispatch as the real system.
 */
type Role = 'control' | 'resident' | 'relative' | 'crew' | 'family';
const ROLE: Record<Role, { label: string; color: string; icon: ReactNode }> = {
  control: { label: 'Control room officer', color: '#1a73e8', icon: <Monitor size={13} aria-hidden /> },
  resident: { label: 'Resident in the flood', color: '#e8710a', icon: <Smartphone size={13} aria-hidden /> },
  relative: { label: 'Relative in another city', color: '#8e44d8', icon: <Users size={13} aria-hidden /> },
  crew: { label: 'Rescue boat crew', color: '#1e8e3e', icon: <LifeBuoy size={13} aria-hidden /> },
  family: { label: 'Family checking', color: '#c5221f', icon: <Heart size={13} aria-hidden /> },
};

const rnd4 = () => String(1000 + Math.floor(Math.random() * 8999));
const fresh = () => ({ zone: 'velachery', depth: 'waist' as Depth, here: null as LngLat | null, phone: '98765 x' + rnd4(), text: '', incId: null as string | null, civic: false,
  relPhone: '99001 x' + rnd4(), relText: '', relDone: false, relSkipped: false, relMerged: null as boolean | null, look: '', looked: null as string | null, people: 3, peopleFor: '' as string, view: null as number | null, ack: new Set<number>() });
export const T = fresh();
export const resetTry = () => { Object.assign(T, fresh()); };

const inc = (): Incident | undefined => (T.incId ? sim.incidents.find(i => i.id === T.incId) : undefined);
const team = () => { const i = inc(); return i?.team ? sim.teams.find(t => t.id === i.team) : undefined; };
const zone = () => sim.zones[T.zone];
const etaOf = () => { const t = team(); return t?.trip ? Math.max(0, Math.round(t.trip.start + t.trip.dur - sim.tf)) : null; };
const digits = (s: string) => s.replace(/\D/g, '');

/** ready = the action is complete; the step counts as done once the tester has seen the result and pressed Next */
interface Step { role: Role; title: string; ready: () => boolean; optional?: boolean; next: string }
const STEPS: Step[] = [
  { role: 'control', title: 'Mark where it is flooding', ready: () => zone().s === 'flood', next: 'Next: warn the people there' },
  { role: 'control', title: 'Warn every home there', ready: () => zone().checkinAt != null, next: 'Next: become a resident' },
  { role: 'resident', title: 'Ask for help in your own words', ready: () => !!inc(), next: 'Next: a relative asks too' },
  { role: 'relative', title: 'A relative reports you too', ready: () => T.relDone || T.relSkipped, optional: true, next: 'Next: back to the control room' },
  { role: 'control', title: 'Send a rescue team', ready: () => !!inc() && inc()!.status !== 'new', next: 'Next: become the rescue crew' },
  { role: 'crew', title: 'Reach them and rescue them', ready: () => inc()?.status === 'rescued', next: 'Next: the family checks' },
  { role: 'family', title: 'Check that they are safe', ready: () => !!T.looked && T.looked.startsWith('Rescued'), next: 'Next: review' },
  { role: 'control', title: 'Review: is anyone still missing?', ready: () => false, next: '' },
];
const isDone = (k: number) => k < STEPS.length - 1 && STEPS[k].ready() && T.ack.has(k);

function Bar({ id }: { id: string }) {
  const c = sim.zoneCounts(id), w = (n: number) => `${(n / c.total) * 100}%`, p = Math.round(((c.safe + c.rescued) / c.total) * 100);
  return <div className="story-bars"><div><div className="lbl">{sim.zones[id].def.n}<span>{p}% accounted for · {c.total.toLocaleString('en-IN')} homes</span></div>
    <div className="story-bar"><i style={{ width: w(c.safe + c.rescued), background: '#1e8e3e' }} /><i style={{ width: w(c.need), background: '#d93025' }} /></div></div>
    <div className="story-key"><span><i style={{ background: '#1e8e3e' }} />Safe</span><span><i style={{ background: '#d93025' }} />Needs help</span><span><i style={{ background: '#b9c2c9' }} />No reply yet</span></div></div>;
}

/** What the resident's phone has received so far, built from the live case. */
function PhoneThread() {
  const z = zone(), i = inc(), t = team();
  const msgs: { t: number; me?: boolean; text: string; ch?: string }[] = [];
  if (z.checkinAt != null) msgs.push({ t: z.checkinAt, text: `Flood alert for ${z.def.n}. Are you safe? Reply 1 Safe, 2 Need help, 3 Urgent.` });
  if (i) {
    i.msgs.filter(m => m.from.includes(T.phone)).forEach(m => msgs.push({ t: m.t, me: true, text: m.text }));
    const sev = sevOf(sim.score(i));
    msgs.push({ t: i.t0, text: `Received. Your reference is ${i.ref}. Priority: ${sev[0].toUpperCase() + sev.slice(1)}. We will message you when a team is assigned.` });
    if (i.assignedAt != null && t) msgs.push({ t: i.assignedAt, text: `Rescue team ${t.id} (${t.crew}) is coming, about ${i.eta} min. Stay on the highest floor you can reach.` });
    if (i.arrivedAt != null) msgs.push({ t: i.arrivedAt, text: 'The rescue team has reached your location.' });
    if (i.status === 'rescued' && i.closedAt != null) msgs.push({ t: i.closedAt, text: `You are marked rescued and are being taken to ${i.shelter || 'a shelter'}. Your family can check your status with your phone number.` });
    i.msgs.filter(m => m.ch === 'Outbound').forEach(m => msgs.push({ t: m.t, text: m.text }));
  }
  if (!msgs.length) return null;
  msgs.sort((a, b) => a.t - b.t);
  return (
    <div className="try-phone">
      <div className="try-phone-head"><Smartphone size={13} aria-hidden /> Resident's phone · {T.phone}</div>
      <div className="try-phone-body">{msgs.map((m, k) => <div key={k} className={`bub ${m.me ? 'me' : 'bot'}`}><span>{m.text}</span><time>{sim.clock(m.t)}</time></div>)}</div>
    </div>
  );
}

export function TryIt({ mapRef, picking, setPicking, onFocus, onExit, onRestart, onGaps, onReports }: {
  mapRef: React.RefObject<MapHandle>; picking: boolean; setPicking: (b: boolean) => void; onFocus: (f: MapFocus | null) => void;
  onExit: () => void; onRestart: () => void; onGaps: () => void; onReports: () => void;
}) {
  useSim();
  const [, force] = useState(0); const rerender = () => force(x => x + 1);
  const listRef = useRef<HTMLOListElement>(null);
  const auto = STEPS.findIndex((_, k) => !isDone(k));
  const cur = auto < 0 ? STEPS.length - 1 : auto;
  const shown = T.view ?? cur;
  const i = inc(), t = team();

  // keep the camera and the highlight on the case being tested
  const lastCur = useRef(-1);
  useEffect(() => {
    onFocus(i ? { inc: i.id, team: i.team } : null);
    if (lastCur.current === cur) return; lastCur.current = cur; T.view = null;
    const z = zone();
    if (cur === 1 || cur === 2) mapRef.current?.fitPoints([off(z.def.c, -z.def.rx, -z.def.ry), off(z.def.c, z.def.rx, z.def.ry)], 14.2);
    if (cur === 3 && i) mapRef.current?.fitPoints([i.c], 15.2);
    if (cur === 5 && i && t) mapRef.current?.fitPoints([i.c, sim.teamPos(t).p], 15);
    if (cur === 6 && i && t?.trip) mapRef.current?.fitPoints([i.c, t.trip.to], 14.5);
    setTimeout(() => listRef.current?.querySelector('.now')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 60);
  }, [cur, i?.team, i?.status]);

  const body = (k: number): ReactNode => {
    const z = zone();
    switch (k) {
      case 0: if (z.s === 'flood') return <><p className="try-good"><Check size={14} aria-hidden /> {z.def.n} is marked flooded ({z.d}-deep). The area turns red on the map and the water spreads.</p><p>Notice the homes are still grey: Meetpu does not yet know if anyone there is safe.</p></>;
      return <>
        <p>In real life this comes from IMD warnings, rain gauges and reports from the field. Here, <b>you</b> decide where the water is.</p>
        <label className="try-field">Area<select value={T.zone} onChange={e => { T.zone = e.target.value; rerender(); const zz = sim.zones[e.target.value].def; mapRef.current?.flyTo(zz.c, 13.6); }}>
          {sim.zoneList.map(zz => <option key={zz.def.id} value={zz.def.id}>{zz.def.n} · {zz.def.hh.toLocaleString('en-IN')} homes</option>)}</select></label>
        <div className="try-field">Water depth<div className="seg">{(['knee', 'waist', 'chest'] as Depth[]).map(d => <button key={d!} aria-pressed={T.depth === d} onClick={() => { T.depth = d; rerender(); }}>{d![0].toUpperCase() + d!.slice(1)}</button>)}</div></div>
        <button className="btn primary" onClick={() => sim.declareFlood(T.zone, T.depth)}>Mark {z.def.n} as flooded</button>
      </>;
      case 1: return <>
        <p>Nobody knows yet who is safe: every home in {z.def.n} is <b style={{ color: '#7d8a95' }}>grey</b>. Send one message to all of them by SMS and WhatsApp.</p>
        <div className="story-quote sms"><small><ChannelIcon ch="SMS" size={12} /> SMS to {z.def.hh.toLocaleString('en-IN')} homes</small><q>Flood alert for {z.def.n}. Are you safe? Reply 1 Safe, 2 Need help, 3 Urgent.</q></div>
        {z.checkinAt == null ? <button className="btn primary" onClick={() => sim.sendCheckin(T.zone)}><Send size={14} aria-hidden /> Send to {z.def.hh.toLocaleString('en-IN')} homes</button>
          : <><Bar id={T.zone} /><p className="muted small">Watch the dots turn green as replies arrive. (Other homes' replies are simulated so you can see them come in.)</p></>}
      </>;
      case 2: {
        if (i) {
          const parts = scoreParts(i, sim.m), s = sim.score(i);
          return <>
            <p>Sent. This is what Meetpu understood from <b>your words</b>, with no form to fill:</p>
            <div className="try-understood">
              <div><small>Needs</small><b>{needsText(i)}</b></div>
              <div><small>People</small><b>{i.people ?? 'Not given: it will ask you'}</b></div>
              <div><small>Water</small><b>{i.depth ? i.depth[0].toUpperCase() + i.depth.slice(1) + ' level' : 'Not given'}</b></div>
              <div><small>Area</small><b>{i.zone ? sim.zones[i.zone].def.n : 'Location needed'}</b></div>
            </div>
            <div className="story-big"><b className={s >= 70 ? 'crit' : s >= 45 ? '' : ''} style={s < 70 ? { color: s >= 45 ? '#e8710a' : '#b88a00' } : undefined}>{s}</b><span>urgency of 100 · {sevOf(s)}</span></div>
            {parts.length > 0 && <ul className="story-parts">{parts.map(([n, l]) => <li key={l}><b>+{n}</b><span>{l}</span></li>)}</ul>}
            <p className="muted small">Your request is now the pin on the map and a case in the list on the left.</p>
          </>;
        }
        return <>
          <p>Now <b>you are a resident</b> in {z.def.n}. Water is coming into your home. Send a message the way you would on WhatsApp.</p>
          <div className="try-field">1. Where are you?
            <div className="try-row">
              <button className={`btn small ${picking ? 'primary' : ''}`} onClick={() => setPicking(!picking)}><Crosshair size={13} aria-hidden /> {picking ? 'Click on the map…' : T.here ? 'Change on the map' : 'Pick on the map'}</button>
              <button className="btn small" onClick={() => { T.here = off(z.def.c, 260, -180); setPicking(false); mapRef.current?.fitPoints([T.here], 15.2); rerender(); }}>Use a street in {z.def.n}</button>
            </div>
            {T.here && <small className="try-ok"><MapPin size={12} aria-hidden /> Location shared</small>}
          </div>
          <label className="try-field">2. Your phone number<input value={T.phone} onChange={e => { T.phone = e.target.value; rerender(); }} /></label>
          <label className="try-field">3. Your message, in your own words
            <textarea rows={3} value={T.text} placeholder="Who is with you? How deep is the water? Anyone sick, old, pregnant or a baby?" onChange={e => { T.text = e.target.value; T.civic = false; rerender(); }} /></label>
          <div className="try-chips">{['My father is on oxygen, 4 of us at home, water at waist level', 'Ground floor, my mother is bedridden, water rising fast', 'We are 6 people on the terrace with 2 kids, need a boat'].map(x =>
            <button key={x} onClick={() => { T.text = x; rerender(); }}>{x}</button>)}</div>
          {T.civic && <p className="warn-box">That reads as a civic complaint (trees, power, drainage), so it went to the GCC zone team, not the rescue queue. Describe who needs rescue to continue.</p>}
          <button className="btn primary" disabled={!T.here || !T.text.trim()} onClick={() => {
            const r = sim.citizenSos(T.here!, T.text.trim(), T.phone, 'WhatsApp');
            if (!r) { T.civic = true; rerender(); return; }
            T.incId = r.id; setPicking(false); rerender();
          }}><Send size={14} aria-hidden /> Send for help</button>
          {(!T.here || !T.text.trim()) && <small className="muted">{!T.here ? 'Set your location first.' : 'Write your message.'}</small>}
        </>;
      }
      case 3: {
        if (T.relDone) return T.relMerged
          ? <><p className="try-good"><Check size={14} aria-hidden /> Merged into your case <b>{i?.ref}</b>: {i?.msgs[i.msgs.length - 1].why?.toLowerCase() || 'same family'}.</p><p>Two people, two phones, <b>one case</b>. Only one team will be sent.</p></>
          : <p>That became a separate case, because the place and words did not match closely enough. An officer can link them by hand.</p>;
        if (!T.relText) T.relText = `My parents at ${i?.addr || (i?.zone ? sim.zones[i.zone].def.n : 'home')} are stuck, water is rising, please help`;
        return <>
          <p>Your son, in Bengaluru, cannot reach you. He sends his own message from his phone. Edit it if you like.</p>
          <label className="try-field">His phone<input value={T.relPhone} onChange={e => { T.relPhone = e.target.value; rerender(); }} /></label>
          <label className="try-field">His message<textarea rows={2} value={T.relText} onChange={e => { T.relText = e.target.value; rerender(); }} /></label>
          <div className="try-row">
            <button className="btn primary" disabled={!i} onClick={() => {
              const r = sim.citizenSos(off(T.here!, 40, 30), T.relText.trim(), T.relPhone, 'SMS');
              T.relDone = true; T.relMerged = !!r && r.id === T.incId; rerender();
            }}><Send size={14} aria-hidden /> Send as relative</button>
            <button className="btn ghost" onClick={() => { T.relSkipped = true; T.ack.add(3); rerender(); }}>Skip</button>
          </div>
        </>;
      }
      case 4: {
        if (!i) return <p>First send a request for help as the resident.</p>;
        if (i.status !== 'new') return <p className="try-good"><Check size={14} aria-hidden /> {i.team} is on the way. The resident has already been told by SMS.</p>;
        const best = sim.bestTeam(i), need = sim.needType(i);
        const opts = sim.teamOptions(i).filter(o => !(need === 'boat' && o.team.type === 'foot')).slice(0, 4);
        return <>
          <p>Back in the <b>control room</b>. Meetpu suggests the nearest team that can handle this. You decide.</p>
          <div className="try-case"><b>{i.ref} · {i.zone ? sim.zones[i.zone].def.n : ''}</b><span>{needsText(i)} · {i.people ?? '?'} people · urgency {sim.score(i)}</span></div>
          <p className="muted small">Needs a {TEAM_LABEL[need].toLowerCase()} because of {need === 'boat' ? 'deep water or no road' : i.cat === 'medical' ? 'the medical need' : 'the request type'}.</p>
          <div className="try-teams">{opts.map(o => (
            <button key={o.team.id} className={`try-team ${o.team === best ? 'best' : ''}`} onClick={() => sim.officerAssign(i.id, o.team.id)}>
              <span className={`team-ic t-${o.team.type}`}><TeamIcon type={o.team.type} size={14} /></span>
              <span><b>{o.team.id} · {TEAM_LABEL[o.team.type]}</b><small>{o.team.crew} · {o.dist.toFixed(1)} km · about {o.eta} min</small></span>
              {o.team === best ? <em>Best match</em> : !o.fits ? <em className="warn">Not ideal</em> : null}
            </button>))}
            {!opts.length && <p className="warn-box">No team is free right now.</p>}</div>
        </>;
      }
      case 5: {
        if (!i || !t) return <p>First send a team from the control room.</p>;
        const eta = etaOf();
        if (T.peopleFor !== i.id) { T.people = i.people ?? 2; T.peopleFor = i.id; }
        return <div className="try-crew">
          <div className="try-crew-head"><TeamIcon type={t.type} size={14} /> Rescue app · {t.id} · {t.crew}</div>
          <div className="try-crew-task"><small>Your task</small><b>{i.ref} · {i.addr || (i.zone ? sim.zones[i.zone].def.n : '')}</b><span>{needsText(i)} · {i.people ?? '?'} people</span>
            <q>{i.msgs.filter(m => m.ch !== 'Outbound').slice(-1)[0]?.text}</q></div>
          {i.status === 'assigned' && <><div className="story-big"><b className="blue">{eta}</b><span>min to reach them</span></div><p className="muted small">Follow the blue line on the map. Your position is shared with the control room automatically.</p></>}
          {i.status === 'onscene' && <>
            <p className="try-good"><Check size={14} aria-hidden /> You have arrived.</p>
            <div className="try-field">How many people are on board?<div className="try-stepper">
              <button onClick={() => { T.people = Math.max(1, T.people - 1); rerender(); }} aria-label="Fewer">−</button><b>{T.people}</b><button onClick={() => { T.people = Math.min(30, T.people + 1); rerender(); }} aria-label="More">+</button></div></div>
            <button className="btn primary" onClick={() => sim.fieldRescued(i.id, T.people)}><Check size={14} aria-hidden /> Everyone is on board: rescued</button>
          </>}
          {i.status === 'rescued' && <p className="try-good"><Check size={14} aria-hidden /> Rescued. {t.st === 'drop' && t.inc === i.id ? `Taking ${i.people} people to ${i.shelter}, about ${eta} min.` : `Dropped at ${i.shelter}.`}</p>}
        </div>;
      }
      case 6: {
        if (!i) return <p>First send a request for help.</p>;
        const lookup = () => {
          const d = digits(T.look); if (d.length < 4) { T.looked = 'Enter at least the last 4 digits.'; rerender(); return; }
          const f = sim.incidents.filter(x => x.msgs.some(m => digits(m.from).endsWith(d.slice(-4)))).pop();
          const st: Record<string, string> = { new: 'Request received, waiting for a team', assigned: 'A rescue team is on the way', onscene: 'The rescue team is with them now', rescued: `Rescued${f?.shelter ? ` · taken to ${f.shelter}` : ''}`, closed: 'Marked safe' };
          T.looked = f ? `${st[f.status]} · reference ${f.ref} · last update ${sim.clock(Math.max(f.last, f.assignedAt ?? 0, f.arrivedAt ?? 0, f.closedAt ?? 0))}. For privacy, the exact location is not shown.` : 'No request from this number.';
          rerender();
        };
        if (!T.look) T.look = T.phone;
        return <>
          <p>A cousin abroad opens <b>Check on family</b> and types the resident's phone number. No login, no location shown.</p>
          <div className="try-row"><input className="try-input" value={T.look} onChange={e => { T.look = e.target.value; rerender(); }} aria-label="Phone number" /><button className="btn primary" onClick={lookup}>Check</button></div>
          {T.looked && <p className="lookup-res">{T.looked}</p>}
        </>;
      }
      default: {
        if (!i) return <p>Run the steps above first.</p>;
        const c = sim.countRange(sim.zoneIdx(zone())), p = Math.round(((c.safe + c.rescued) / c.total) * 100);
        const row = (label: string, at: number | null) => <div><b>{at == null ? '–' : sim.clock(at)}</b><small>{label}{at != null && at !== i.t0 ? ` (+${at - i.t0} min)` : ''}</small></div>;
        return <>
          <p>Your case, from first message to safety:</p>
          <div className="story-summary">{row('Message received', i.t0)}{row('Team sent', i.assignedAt)}{row('Team arrived', i.arrivedAt)}{row('Rescued', i.closedAt)}</div>
          <p><b>{p}%</b> of homes in {zone().def.n} are accounted for. <b>{(c.unknown + c.unreached).toLocaleString('en-IN')}</b> have not replied yet. Those are the people the control room must still find.</p>
          <div className="try-row"><button className="btn primary" onClick={onGaps}><EyeOff size={14} aria-hidden /> Show what's missing</button><button className="btn" onClick={onReports}><FileText size={14} aria-hidden /> Open the report</button></div>
          <p className="muted small">Keep going: mark another area, send more messages from different phones, or send two requests and see which one Meetpu puts first.</p>
        </>;
      }
    }
  };

  const role = ROLE[STEPS[shown].role];
  return (
    <aside className="story try" aria-label="Try it yourself">
      <header>
        <div><div className="kicker"><Check size={12} aria-hidden /> Try it yourself · nothing is scripted</div>
          <h2>Run a flood rescue yourself</h2>
          <div className="try-you" style={{ background: role.color }}>{role.icon} You are now: {role.label}</div></div>
        <button className="icon-btn" onClick={onExit} aria-label="Leave your test"><X size={18} /></button>
      </header>
      <ol className="story-steps" ref={listRef}>
        {STEPS.map((s, k) => {
          const done = isDone(k), r = ROLE[s.role];
          return (
            <li key={k} className={`story-step ${k === shown ? 'now' : done ? 'done' : ''}`}>
              <span className="n" style={k === shown ? { background: r.color, borderColor: r.color } : undefined}>{done && k !== shown ? <Check size={13} /> : k + 1}</span>
              <button className="t try-title" onClick={() => { T.view = k === shown ? null : k; rerender(); }}>
                {s.title}{s.optional && <em> · optional</em>}<span className="try-role" style={{ color: r.color }}>{r.icon} {r.label}</span></button>
              {k === shown && <div className="story-body">{body(k)}
                {s.next && s.ready() && !T.ack.has(k) && <button className="btn primary try-next" onClick={() => { T.ack.add(k); T.view = null; rerender(); }}>{s.next} →</button>}</div>}
            </li>);
        })}
      </ol>
      <div className="story-foot">
        <PhoneThread />
      </div>
    </aside>
  );
}

/* ---------------- start screen: four ways in, clearly labelled ---------------- */
export type WelcomeKey = 'rescue' | 'find' | 'try' | 'explore' | 'golive' | 'tour';
export function Welcome({ onPick, onClose }: { onPick: (k: WelcomeKey) => void; onClose: () => void }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []);
  const cards: { k: WelcomeKey; tag: string; time: string; title: string; text: string; icon: ReactNode }[] = [
    { k: 'try', tag: 'Hands-on', time: '5 min', title: 'Try it yourself', text: 'Run a flood response from start to finish. Nothing is scripted.', icon: <Check size={20} aria-hidden /> },
    { k: 'rescue', tag: 'Guided', time: '2 min', title: 'Watch a rescue', text: 'One family, from first message to shelter.', icon: <LifeBuoy size={20} aria-hidden /> },
    { k: 'find', tag: 'Guided', time: '2 min', title: 'How we find people', text: 'How an area that went silent is reached again.', icon: <Users size={20} aria-hidden /> },
    { k: 'golive', tag: 'Working prototype', time: '5 min', title: 'Prototype: Velachery', text: 'Map the people, predict the water, warn the right homes.', icon: <Radar size={20} aria-hidden /> },
    { k: 'explore', tag: 'Explore', time: 'Any time', title: 'Control room', text: 'A replay of a flood night in Chennai.', icon: <Monitor size={20} aria-hidden /> },
  ];
  return (
    <div className="scrim welcome-scrim" onClick={onClose}>
      <div className="welcome" role="dialog" aria-modal="true" aria-label="Start here" onClick={e => e.stopPropagation()}>
        <div className="welcome-head"><span className="logo" aria-hidden>M</span><div><h2>Meetpu · flood rescue for Chennai</h2>
          <p>Every call for help in one place, the nearest team sent, the family kept informed.</p></div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        <div className="welcome-grid">{cards.map(c => (
          <button key={c.k} className={`welcome-card ${c.k === 'try' ? 'primary' : ''}`} onClick={() => onPick(c.k)}>
            <span className="wc-ic">{c.icon}</span>
            <span className="wc-tag">{c.tag} · {c.time}</span>
            <b>{c.title}</b><span>{c.text}</span>
          </button>))}</div>
        <p className="muted small welcome-foot">Switch any time from the top bar. <button className="linklike" onClick={() => onPick('tour')}>Take the 1-minute tour</button></p>
      </div>
    </div>
  );
}
