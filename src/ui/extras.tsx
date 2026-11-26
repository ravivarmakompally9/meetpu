import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, CloudRain, Droplets, EyeOff, Info, MapPin, Merge, MessageCircle, Radio, Send, ShieldAlert, Siren, Truck, Users, X } from 'lucide-react';
import { ActKind, sim } from '../sim/engine';
import { LngLat } from '../sim/geo';
import { sevOf } from '../sim/triage';
import type { SelRef } from '../map/MapView';
import { fmt, useSim } from './common';

/* ---------------- plain-language situation summary ---------------- */
export function rainLabel(r: number) { return r <= 0 ? 'No rain' : r < 2.5 ? 'Light rain' : r < 15 ? 'Moderate rain' : r < 40 ? 'Heavy rain' : 'Very heavy rain'; }
export function trendPct(minutes = 30) {
  const h = sim.history; if (h.length < 2) return null;
  const now = h[h.length - 1], past = [...h].reverse().find(x => x.m <= now.m - minutes) || h[0];
  return now.pct - past.pct;
}
export function Brief({ onOpen, onFilter, onZones, onGaps }: { onOpen: (r: SelRef) => void; onFilter: (f: string) => void; onZones: () => void; onGaps: () => void }) {
  useSim();
  const t = sim.totals();
  const flooded = sim.zoneList.filter(z => z.s === 'flood' && !z.silent);
  const watch = sim.zoneList.filter(z => z.s === 'watch');
  const silent = sim.zoneList.filter(z => z.silent);
  const tr = trendPct();
  const level = silent.length || t.critical ? 'act' : flooded.length ? 'resp' : watch.length ? 'watch' : 'calm';
  const levelText = { act: 'Needs attention', resp: 'Response under way', watch: 'Preparing', calm: 'Normal' }[level];
  const names = (l: typeof flooded) => l.slice(0, 3).map(z => z.def.n).join(', ') + (l.length > 3 ? ` +${l.length - 3}` : '');
  return (
    <div className="brief" role="status" aria-live="polite">
      <span className={`brief-level lv-${level}`}>{levelText}</span>
      <span className="brief-item"><CloudRain size={15} aria-hidden /> {rainLabel(sim.rain)}{sim.rain > 0 ? ` · ${sim.rain} mm/h` : ''}</span>
      {flooded.length > 0 && <button className="brief-item link" onClick={onZones}><Droplets size={15} aria-hidden /> {flooded.length} zone{flooded.length > 1 ? 's' : ''} flooded: {names(flooded)}</button>}
      {!flooded.length && watch.length > 0 && <button className="brief-item link" onClick={onZones}><Droplets size={15} aria-hidden /> {watch.length} zones on watch</button>}
      {silent.map(z => <button key={z.def.id} className="brief-item link warn" onClick={() => onOpen({ type: 'zone', id: z.def.id })}><Radio size={15} aria-hidden /> {z.def.n}: no contact for {Math.max(60, sim.m - (z.checkinAt || sim.m))} min</button>)}
      <button className="brief-item link" onClick={() => onFilter('all')}><Siren size={15} aria-hidden /> {t.open} SOS open{t.critical ? <b className="crit"> · {t.critical} critical waiting</b> : ' · none critical waiting'}</button>
      {(() => { const g = sim.gaps(), hot = g.filter(x => x.sev >= 80).length; return g.length ? <button className={`brief-item link gapsum ${hot ? 'hot' : ''}`} onClick={onGaps}><EyeOff size={15} aria-hidden /> {g.length} blind spot{g.length > 1 ? 's' : ''}{hot ? `, ${hot} need action now` : ''}</button> : null; })()}
      <span className="brief-item"><Users size={15} aria-hidden /> {t.pct}% of households accounted for{tr != null && tr !== 0 ? <b className={tr > 0 ? 'up' : 'down'}> {tr > 0 ? '▲' : '▼'} {Math.abs(tr)} pts in 30 min</b> : ''}</span>
    </div>
  );
}

/* ---------------- sparkline + chart ---------------- */
export function Sparkline({ values, color, w = 64, h = 18 }: { values: number[]; color: string; w?: number; h?: number }) {
  if (values.length < 2) return null;
  const mx = Math.max(...values, 1), mn = Math.min(...values, 0);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${h - ((v - mn) / (mx - mn || 1)) * (h - 2) - 1}`).join(' ');
  return <svg className="spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden><polyline points={pts} fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" /></svg>;
}
export function LineChart({ title, data, max, color, unit, fmtY }: { title: string; data: { m: number; v: number }[]; max: number; color: string; unit: string; fmtY?: (v: number) => string }) {
  const W = 520, H = 180, L = 40, B = 26, T = 12, R = 12;
  const x0 = sim.sc ? 0 : 0, x1 = sim.sc.duration;
  const X = (m: number) => L + ((m - x0) / (x1 - x0)) * (W - L - R), Y = (v: number) => T + (1 - v / (max || 1)) * (H - T - B);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map(f => Math.round(max * f));
  const hours: number[] = []; for (let m = 0; m <= x1; m += 60) hours.push(m);
  const last = data[data.length - 1];
  return (
    <figure className="chart">
      <figcaption><b>{title}</b>{last && <span>{fmtY ? fmtY(last.v) : last.v}{unit} now</span>}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title}>
        {ticks.map(v => <g key={v}><line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} stroke="#e2e6ea" /><text x={L - 6} y={Y(v) + 4} textAnchor="end" fontSize="10.5" fill="#5f6b76">{fmtY ? fmtY(v) : v}</text></g>)}
        {hours.map(m => <text key={m} x={X(m)} y={H - 8} textAnchor="middle" fontSize="10.5" fill="#5f6b76">{sim.clock(m)}</text>)}
        {data.length > 1 && <path d={'M' + data.map(d => `${X(d.m)},${Y(d.v)}`).join(' L')} fill="none" stroke={color} strokeWidth="2.2" strokeLinejoin="round" />}
        {last && <circle cx={X(last.m)} cy={Y(last.v)} r="4" fill={color} />}
      </svg>
    </figure>
  );
}

/* ---------------- live feed ---------------- */
const KIND_ICON: Record<ActKind, JSX.Element> = {
  zone: <Droplets size={14} />, site: <AlertTriangle size={14} />, silent: <Radio size={14} />, merge: <Merge size={14} />, ok: <CheckCircle2 size={14} />,
  note: <Info size={14} />, action: <Send size={14} />, case: <Truck size={14} />,
};
export function LiveFeed({ onOpen }: { onOpen: (r: SelRef) => void }) {
  useSim();
  const [open, setOpen] = useState(true);
  const items = sim.activity.slice(0, 6);
  return (
    <section className="livefeed" aria-label="What just happened">
      <button className="feed-head" onClick={() => setOpen(o => !o)} aria-expanded={open}><span className="live-dot" aria-hidden /> What just happened <ChevronDown size={14} style={{ transform: open ? 'rotate(180deg)' : undefined, marginLeft: 'auto' }} aria-hidden /></button>
      {open && <ol>
        {items.map(a => (
          <li key={a.id + a.t} className={`fk-${a.kind}`}>
            <button onClick={() => a.ref && onOpen(a.ref as SelRef)} disabled={!a.ref}>
              <span className="fi">{KIND_ICON[a.kind]}</span>
              <span className="ft"><b>{a.title}</b><small>{a.body}</small></span>
              <time>{sim.m - a.t < 1 ? 'now' : `${sim.m - a.t} min`}</time>
            </button>
          </li>))}
        {!items.length && <li className="muted" style={{ padding: 10 }}>Nothing yet.</li>}
      </ol>}
    </section>
  );
}

/* ---------------- guided tour ---------------- */
const STEPS = [
  { sel: '.left', title: 'Who needs help', body: 'Every request, duplicates merged, most urgent first. Waiting cases have a Send button for the nearest free team.' },
  { sel: '.map-focus', title: 'Where they are', body: 'Dots are homes: green safe, red needs help, blue rescued, grey not heard from. Numbered pins are people asking for help. Moving icons are teams.' },
  { sel: '.sit-nums', title: 'Better or worse?', body: 'People waiting, critical cases, and the share of homes accounted for. The goal is nobody unaccounted for.' },
  { sel: '.sit-block', title: 'What needs action', body: 'Only the things someone must act on: critical cases without a team, areas that went silent, blind spots.' },
  { sel: '.simbar', title: 'Replay', body: 'This prototype replays a flood night with simulated people. Play, pause or drag to any moment.' },
];
export function Tour({ onClose }: { onClose: () => void }) {
  const [i, setI] = useState(0); const [rect, setRect] = useState<DOMRect | null>(null);
  const step = STEPS[i];
  useLayoutEffect(() => {
    const upd = () => { const el = document.querySelector(step.sel); setRect(el ? el.getBoundingClientRect() : null); };
    upd(); const iv = setInterval(upd, 400); return () => clearInterval(iv);
  }, [i]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); if (e.key === 'ArrowRight') setI(x => Math.min(STEPS.length - 1, x + 1)); if (e.key === 'ArrowLeft') setI(x => Math.max(0, x - 1)); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []);
  if (!rect) return null;
  const pad = 6, cardW = 340;
  let left = rect.right + 16, top = rect.top;
  if (left + cardW > window.innerWidth - 12) left = Math.max(12, rect.left - cardW - 16);
  if (left < 12 || rect.width > window.innerWidth * 0.5) { left = Math.min(window.innerWidth - cardW - 12, Math.max(12, rect.left + rect.width / 2 - cardW / 2)); top = rect.bottom + 14; }
  if (top + 220 > window.innerHeight) top = Math.max(12, rect.top - 230);
  return (
    <div className="tour" role="dialog" aria-modal="true" aria-label="Guide">
      {(() => { const x0 = rect.left - pad, y0 = rect.top - pad, x1 = rect.right + pad, y1 = rect.bottom + pad; return (<>
        <div className="tour-dim" style={{ left: 0, top: 0, right: 0, height: Math.max(0, y0) }} />
        <div className="tour-dim" style={{ left: 0, top: y1, right: 0, bottom: 0 }} />
        <div className="tour-dim" style={{ left: 0, top: y0, width: Math.max(0, x0), height: y1 - y0 }} />
        <div className="tour-dim" style={{ left: x1, top: y0, right: 0, height: y1 - y0 }} />
        <div className="tour-spot" style={{ left: x0, top: y0, width: x1 - x0, height: y1 - y0 }} />
      </>); })()}
      <div className="tour-card" style={{ left, top, width: cardW }}>
        <small>Guide · {i + 1} of {STEPS.length}</small>
        <h3>{step.title}</h3>
        <p>{step.body}</p>
        <div className="tour-acts">
          <button className="btn" onClick={onClose}>Skip</button>
          <span style={{ flex: 1 }} />
          {i > 0 && <button className="btn" onClick={() => setI(i - 1)}>Back</button>}
          {i < STEPS.length - 1 ? <button className="btn primary" onClick={() => setI(i + 1)} autoFocus>Next</button> : <button className="btn primary" onClick={onClose} autoFocus>Start using Meetpu</button>}
        </div>
      </div>
    </div>
  );
}

/* ---------------- citizen view ---------------- */
type CMsg = { who: 'me' | 'bot' | 'sys'; t: number; text: string; sub?: string; quick?: string[]; queued?: boolean; late?: boolean; sms?: boolean };
type Net = 'online' | 'sms' | 'offline';
const cstore: { msgs: CMsg[]; zone: string; phone: string; incId: string | null; scenario: string; safe: boolean; net: Net; queue: string[]; askPeople: boolean; tab: 'chat' | 'family' } =
  { msgs: [], zone: '', phone: '98400 x' + (1000 + Math.floor(Math.random() * 8999)), incId: null, scenario: '', safe: false, net: 'online', queue: [], askPeople: false, tab: 'chat' };
const QUICK = [
  ['Water inside, elderly', 'Water entered our house, my elderly mother is on the ground floor, water at waist level'],
  ['Pregnant, no road', 'My wife is pregnant and in labour pain, road flooded, ambulance cannot come'],
  ['On the terrace', '5 people on the terrace including 2 children, water rising'],
  ['Bedridden, waist deep', 'Grandmother is bedridden on the ground floor, water at waist level'],
  ['Tree fallen', 'Tree fallen across our street, road blocked, power cut'],
];
const PEOPLE_Q = ['1', '2', '3 to 5', '6 or more'];
const digits = (s: string) => s.replace(/\D/g, '');

export function CitizenPanel({ onClose, onOpen }: { onClose: () => void; onOpen: (r: SelRef) => void }) {
  useSim();
  const [, force] = useState(0); const [text, setText] = useState(''); const [look, setLook] = useState(''); const [lookRes, setLookRes] = useState<string | null>(null);
  if (cstore.scenario !== sim.sc.id) { Object.assign(cstore, { scenario: sim.sc.id, msgs: [], incId: null, safe: false, queue: [], askPeople: false, zone: (sim.zoneList.find(z => z.s === 'flood') || sim.zoneList[0]).def.id }); }
  const zone = sim.zones[cstore.zone];
  const inc = cstore.incId ? sim.incidents.find(i => i.id === cstore.incId) : null;
  const where: LngLat = [zone.def.c[0] + 0.0025, zone.def.c[1] - 0.0015];
  const say = (en: string) => ({ text: en });
  const sms = cstore.net === 'sms';
  // everything below is derived from the live case, so the resident sees exactly what the control room did
  const derived: CMsg[] = [];
  if (zone.checkinAt != null && !inc) derived.push({ who: 'bot', t: zone.checkinAt, sms, ...say(`Flood alert for ${zone.def.n}. Are you safe? Reply 1 Safe, 2 Need help, 3 Urgent.`), quick: cstore.safe ? undefined : ['1 Safe', '2 Need help', '3 Urgent'] });
  if (inc) {
    const team = inc.team ? sim.teams.find(t => t.id === inc.team) : null;
    if (inc.assignedAt != null && team) derived.push({ who: 'bot', t: inc.assignedAt, sms, ...say(`Rescue team ${team.id} (${team.crew}) is assigned. Arriving in about ${inc.eta} minutes. Stay on the highest floor you can reach.`) });
    if (inc.arrivedAt != null) derived.push({ who: 'bot', t: inc.arrivedAt, sms, ...say('The rescue team has reached your location.') });
    if (inc.status === 'rescued' && inc.closedAt != null) derived.push({ who: 'bot', t: inc.closedAt, sms, ...say(`You are marked rescued${inc.shelter ? ` and are being taken to ${inc.shelter}` : ''}. Family can check your status with your phone number.`) });
    inc.msgs.filter(m => m.ch === 'Outbound').forEach(m => derived.push({ who: 'bot', t: m.t, text: m.text, sms }));
  }
  const all = [...cstore.msgs, ...derived].sort((a, b) => a.t - b.t);
  const chat = useRef<HTMLDivElement>(null);
  useEffect(() => { chat.current?.scrollTo({ top: chat.current.scrollHeight }); }, [all.length, cstore.tab]);
  const deliver = (v: string, late = false) => {
    const ch = cstore.net === 'sms' ? 'SMS' : 'WhatsApp';
    if (cstore.askPeople && inc) {
      const n = /^6/.test(v) ? 6 : /^3/.test(v) ? 4 : parseInt(v, 10);
      if (n) { sim.setPeople(inc.id, n); cstore.askPeople = false; cstore.msgs.push({ who: 'bot', t: sim.m, sms, ...say('Thank you, noted on your request.') }); return; }
    }
    if (/^1\b/.test(v) && !inc) { cstore.safe = true; cstore.msgs.push({ who: 'bot', t: sim.m, sms, ...say('Thank you. You are marked safe. Stay indoors.') }); return; }
    const txt = /^2\b/.test(v) ? 'Need help, water entering the house' : /^3\b/.test(v) ? 'Urgent help needed, water rising fast, people trapped' : v;
    const i = sim.citizenSos(where, txt, cstore.phone, ch);
    if (!i) { const c = sim.civic[0]; cstore.msgs.push({ who: 'bot', t: sim.m, sms, ...say(`This looks like a civic complaint, not a rescue. Sent to the GCC zone team as ${c?.ref}.`) }); return; }
    const first = !cstore.incId; cstore.incId = i.id;
    const sev = sevOf(sim.score(i)), sevEn = sev[0].toUpperCase() + sev.slice(1);
    cstore.msgs.push({ who: 'bot', t: sim.m, sms, ...(first ? say(`Received. Your reference is ${i.ref}. Priority: ${sevEn}. We will message you when a team is assigned.`) : say(`Added to your request ${i.ref} (${i.msgs.length} messages). Priority: ${sevEn}.`)) });
    if (first && !i.people) { cstore.askPeople = true; cstore.msgs.push({ who: 'bot', t: sim.m, sms, ...say('How many people are with you?'), quick: PEOPLE_Q }); }
  };
  const send = (raw: string) => {
    const v = raw.trim(); if (!v) return;
    if (cstore.net === 'offline') { cstore.msgs.push({ who: 'me', t: sim.m, text: v, queued: true }); cstore.queue.push(v); }
    else { cstore.msgs.push({ who: 'me', t: sim.m, text: v, sms: cstore.net === 'sms' }); deliver(v); }
    setText(''); force(x => x + 1);
  };
  const setNet = (n: Net) => {
    const wasOff = cstore.net === 'offline'; cstore.net = n;
    if (wasOff && n !== 'offline' && cstore.queue.length) {
      const q = cstore.queue.splice(0);
      cstore.msgs.forEach(m => { if (m.queued) { m.queued = false; m.late = true; } });
      cstore.msgs.push({ who: 'sys', t: sim.m, text: `Signal back · ${q.length} saved message${q.length > 1 ? 's' : ''} sent at ${sim.clock()}` });
      q.forEach(v => deliver(v, true));
    }
    force(x => x + 1);
  };
  const lookup = () => {
    const d = digits(look); if (d.length < 4) { setLookRes('Enter at least the last 4 digits of their phone number.'); return; }
    const found = sim.incidents.filter(i => i.msgs.some(m => digits(m.from).endsWith(d.slice(-4)))).pop();
    if (!found) { setLookRes('No request from this number. If they replied "1 Safe" to a check-in, they are counted as safe. Their exact location is never shown here.'); return; }
    const st: Record<string, string> = { new: 'Request received, waiting for a team', assigned: 'A rescue team is on the way', onscene: 'The rescue team is with them now', rescued: `Rescued${found.shelter ? ` · taken to ${found.shelter}` : ''}`, closed: 'Marked safe' };
    setLookRes(`${st[found.status]} · reference ${found.ref} · last update ${sim.clock(Math.max(found.last, found.assignedAt ?? 0, found.arrivedAt ?? 0, found.closedAt ?? 0))}. For privacy, the exact location is not shown.`);
  };
  return (
    <aside className="drawer citizen" aria-label="Citizen view">
      <header><div><div className="kicker"><MessageCircle size={14} aria-hidden /> <span className="muted">What a resident and their family see</span></div><h2>Citizen view</h2></div><button className="icon-btn" onClick={onClose} aria-label="Close citizen view"><X size={18} /></button></header>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={cstore.tab === 'chat'} onClick={() => { cstore.tab = 'chat'; force(x => x + 1); }}>Ask for help</button>
        <button role="tab" aria-selected={cstore.tab === 'family'} onClick={() => { cstore.tab = 'family'; force(x => x + 1); }}>Check on family</button>
      </div>
      {cstore.tab === 'chat' ? (<>
        <div className="cit-controls">
          <label><MapPin size={14} aria-hidden /> I am in <select value={cstore.zone} onChange={e => { Object.assign(cstore, { zone: e.target.value, msgs: [], incId: null, safe: false, queue: [], askPeople: false }); force(x => x + 1); }}>{sim.zoneList.map(z => <option key={z.def.id} value={z.def.id}>{z.def.n}</option>)}</select></label>
        </div>
        <div className="cit-net" role="group" aria-label="Phone network">
          <span>Network</span>
          {(['online', 'sms', 'offline'] as Net[]).map(n => <button key={n} aria-pressed={cstore.net === n} onClick={() => setNet(n)}>{n === 'online' ? 'Data' : n === 'sms' ? 'SMS only' : 'No signal'}</button>)}
        </div>
        {cstore.net !== 'online' && <div className={`net-banner ${cstore.net}`}>{cstore.net === 'sms' ? 'No mobile data. Messages go by SMS, which still works on weak signal.' : `No signal. Messages are saved on the phone and sent automatically when signal returns${cstore.queue.length ? ` (${cstore.queue.length} waiting)` : ''}.`}</div>}
        <div className="phone-chat" ref={chat}>
          <div className="chat-day">Meetpu · Greater Chennai Corporation · {cstore.phone}</div>
          {!all.length && <div className="chat-empty">Send a message the way a resident would. It goes into the same queue as WhatsApp, SMS and 1913 calls.</div>}
          {all.map((m, i) => m.who === 'sys' ? <div key={i} className="chat-day">{m.text}</div> : (
            <div key={i} className={`bub ${m.who} ${m.queued ? 'queued' : ''}`}>
              {m.sms && <small className="via">SMS</small>}
              <span>{m.text}</span>{m.sub && <small className="sub">{m.sub}</small>}
              <time>{sim.clock(m.t)}{m.queued ? ' · saved, not sent' : m.late ? ' · sent when signal returned' : ''}</time>
              {m.quick && i === all.length - 1 && <div className="quick">{m.quick.map(q => <button key={q} onClick={() => send(q)}>{q}</button>)}</div>}
            </div>))}
        </div>
        <div className="cit-quick">{QUICK.map(([l, v]) => <button key={l} onClick={() => send(v)}>{l}</button>)}</div>
        <form className="cit-compose" onSubmit={e => { e.preventDefault(); send(text); }}>
          <input value={text} onChange={e => setText(e.target.value)} placeholder="Type your message…" aria-label="Message" />
          <button className="btn primary" type="submit" disabled={!text.trim()}><Send size={15} aria-hidden /> Send</button>
        </form>
        {inc && <footer className="drawer-foot"><button className="btn" onClick={() => onOpen({ type: 'incident', id: inc.id })}><ShieldAlert size={15} aria-hidden /> See {inc.ref} in the control room</button></footer>}
      </>) : (
        <div className="drawer-body">
          <section>
            <h3>Is my family member safe?</h3>
            <p className="muted small">For relatives anywhere. Enter their phone number. You see their status, never their location.</p>
            <form className="msg-form" onSubmit={e => { e.preventDefault(); lookup(); }}>
              <input value={look} onChange={e => setLook(e.target.value)} placeholder="Their phone number" aria-label="Phone number" inputMode="tel" />
              <button className="btn primary small" type="submit">Check</button>
            </form>
            <div className="templates" style={{ marginTop: 8 }}>
              <button className="chip" onClick={() => setLook('98410 x4410')}>Try: Lakshmi, Velachery</button>
              <button className="chip" onClick={() => setLook('90030 x7781')}>Try: Selvi, Pulianthope</button>
              <button className="chip" onClick={() => setLook(cstore.phone)}>This phone</button>
            </div>
            {lookRes && <p className="lookup-res" role="status">{lookRes}</p>}
          </section>
        </div>)}
    </aside>
  );
}
