import { useMemo, useState } from 'react';
import { ArrowUpCircle, Check, Download, Locate, MapPin, Send, ShieldAlert, Undo2, X } from 'lucide-react';
import { HH, sim, TEAM_LABEL, VUL_TYPES } from '../sim/engine';
import { LngLat, km, polyAreaKm2 } from '../sim/geo';
import { needsText, scoreParts } from '../sim/triage';
import type { SelRef } from '../map/MapView';
import { ChannelIcon, ScoreBadge, Stack, StatusPill, TeamIcon, ago, fmt, useSim } from './common';
import { Dialog } from './chrome';
import { zoneTitle } from './panels';

function Drawer({ title, kicker, onClose, children, footer }: { title: React.ReactNode; kicker?: React.ReactNode; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <aside className="drawer" aria-label="Details">
      <header><div>{kicker && <div className="kicker">{kicker}</div>}<h2>{title}</h2></div><button className="icon-btn" onClick={onClose} aria-label="Close panel (Esc)"><X size={18} /></button></header>
      <div className="drawer-body">{children}</div>
      {footer && <footer className="drawer-foot">{footer}</footer>}
    </aside>
  );
}

export function DetailDrawer({ sel, area, onClose, onSelect, onFly, onClearArea }: { sel: SelRef; area: LngLat[] | null; onClose: () => void; onSelect: (r: SelRef) => void; onFly: (c: LngLat, z?: number) => void; onClearArea: () => void }) {
  useSim();
  if (area) return <AreaDrawer poly={area} onClose={onClearArea} onSelect={onSelect} />;
  if (!sel) return null;
  if (sel.type === 'incident') return <IncidentDrawer id={sel.id} onClose={onClose} onSelect={onSelect} />;
  if (sel.type === 'zone') return <ZoneDrawer id={sel.id} onClose={onClose} onSelect={onSelect} onFly={onFly} />;
  if (sel.type === 'team') return <TeamDrawer id={sel.id} onClose={onClose} onSelect={onSelect} />;
  if (sel.type === 'site') return <SiteDrawer id={sel.id} onClose={onClose} />;
  return <CampDrawer id={sel.id} onClose={onClose} />;
}

/* ---------------- case ---------------- */
function IncidentDrawer({ id, onClose, onSelect }: { id: string; onClose: () => void; onSelect: (r: SelRef) => void }) {
  const inc = sim.incidents.find(i => i.id === id);
  const [pick, setPick] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [closing, setClosing] = useState(false);
  if (!inc) return null;
  const s = sim.score(inc), parts = scoreParts(inc, sim.m), opts = inc.status === 'new' ? sim.teamOptions(inc).slice(0, 3) : [];
  const need = sim.needType(inc), team = inc.team ? sim.teams.find(t => t.id === inc.team) : null;
  const steps: [string, number | null][] = [['Received', inc.t0], ['Team assigned', inc.assignedAt], ['On scene', inc.arrivedAt], [inc.cat === 'supplies' ? 'Delivered' : 'Rescued', inc.status === 'rescued' ? inc.closedAt : null]];
  const chosen = pick || opts.find(o => o.team.type === need || need !== 'boat')?.team.id || opts[0]?.team.id;
  const eta = inc.status === 'assigned' && inc.eta != null ? Math.max(0, Math.round(inc.assignedAt! + inc.eta - sim.tf)) : null;
  return (
    <Drawer onClose={onClose} kicker={<><span className="ref">{inc.ref}</span> <StatusPill status={inc.status} cat={inc.cat} /> <span className="muted">· {inc.cat}</span></>} title={zoneTitle(inc)}
      footer={inc.status === 'new' ? (<>
        <button className="btn primary" disabled={!chosen} onClick={() => chosen && sim.officerAssign(inc.id, chosen)}>Send {chosen || 'a team'}</button>
        <button className="btn" onClick={() => sim.raise(inc.id)}><ArrowUpCircle size={15} aria-hidden /> Raise</button>
        <button className="btn" onClick={() => setClosing(true)}>Close case</button>
      </>) : inc.status === 'assigned' ? (<button className="btn" onClick={() => sim.unassign(inc)}><Undo2 size={15} aria-hidden /> Undo assignment</button>) : undefined}>
      {closing && (
        <Dialog title={`Close ${inc.ref} without a rescue?`} onClose={() => setClosing(false)} actions={<button className="btn" onClick={() => setClosing(false)}>Keep open</button>}>
          <p>Choose why. The caller is told by SMS, and the reason is kept in the activity log.</p>
          <div className="close-reasons">
            {['Caller confirmed they are safe', 'Duplicate of another case', 'False alarm or prank', 'Moved to a shelter on their own'].map(r => (
              <button key={r} className="btn" onClick={() => { sim.closeCase(inc.id, r); setClosing(false); }}>{r}</button>))}
          </div>
        </Dialog>)}
      <section className="score-head">
        <ScoreBadge score={s} size="lg" />
        <div><b>{inc.cat === 'patrol' ? 'Area patrol' : needsText(inc)}</b><span className="muted">{inc.people ? `${inc.people} people · ` : ''}{inc.depth ? `${inc.depth}-deep water · ` : ''}reported {ago(sim.m - inc.t0)} ago</span></div>
      </section>
      <ol className="stepper" aria-label="Progress">
        {steps.map(([l, t], i) => <li key={l} className={t != null ? 'done' : ''}><span className="dot">{t != null ? <Check size={12} /> : i + 1}</span><b>{l}</b><small>{t != null ? sim.clock(t) : '—'}</small></li>)}
      </ol>
      {team && (
        <section className="card team-card">
          <span className={`team-ic t-${team.type}`}><TeamIcon type={team.type} /></span>
          <div><b>{team.id} · {TEAM_LABEL[team.type]}</b><small>{team.crew}</small></div>
          <div className="eta">{eta != null ? <><b>{eta}</b><small>min away</small></> : <small>{inc.status === 'onscene' ? 'On scene' : 'Done'}</small>}</div>
        </section>)}
      {inc.status === 'new' && (
        <section>
          <h3>Choose a team</h3>
          {opts.length === 0 && <p className="warn-box">No team is free right now. The case stays at the top of the queue and is assigned to the next free team.</p>}
          <div className="opts" role="radiogroup" aria-label="Available teams">
            {opts.map(o => (
              <label key={o.team.id} className={`opt ${chosen === o.team.id ? 'on' : ''}`}>
                <input type="radio" name="team" checked={chosen === o.team.id} onChange={() => setPick(o.team.id)} />
                <span className={`team-ic t-${o.team.type}`}><TeamIcon type={o.team.type} size={15} /></span>
                <span><b>{o.team.id}</b> · {TEAM_LABEL[o.team.type]}</span>
                <span className="opt-eta"><b>{o.eta} min</b></span>
                {o.team.type !== need && <span className="opt-warn" title="Not the recommended vehicle for these conditions">Not ideal</span>}
              </label>))}
          </div>
        </section>)}
      <section>
        <h3>What they said{inc.msgs.length > 1 ? <span className="muted"> · {inc.msgs.length} messages merged</span> : null}</h3>
        <ol className="timeline">
          {inc.msgs.map((m, i) => (
            <li key={i}>
              <span className={`tl-ic ${m.ch === 'Outbound' ? 'out' : ''}`}><ChannelIcon ch={m.ch} /></span>
              <div><div className="tl-h"><b>{m.ch}</b><span>{m.from}</span><time>{sim.clock(m.t)}</time></div>
                <p lang={m.lang === 'Tamil' ? 'ta' : 'en'}>{m.text}</p>
                {m.ch === 'Outbound' && <div className="tl-tags"><span className="otag">Sent by control room</span></div>}</div>
            </li>))}
        </ol>
      </section>
      <section>
        <h3>Message the caller</h3>
        <div className="templates">
          {[['Team on the way', 'Help is on the way. Stay on the highest floor you can reach.'],
            ['Share location pin', 'Please share your exact location pin on WhatsApp.'],
            ['Move up now', 'Water is rising in your street. Move to the upper floor or terrace now.'],
            ['Nearest shelter', 'If you can walk safely, the nearest open shelter is listed on Meetpu.']].map(([l, t]) => (
            <button key={l} className="chip" onClick={() => sim.messageCaller(inc.id, t)} title={t}>{l}</button>))}
        </div>
        <form className="msg-form" onSubmit={e => { e.preventDefault(); if (draft.trim()) { sim.messageCaller(inc.id, draft.trim()); setDraft(''); } }}>
          <input value={draft} onChange={e => setDraft(e.target.value)} placeholder="Or write a message" aria-label="Message to caller" />
          <button className="btn small" type="submit" disabled={!draft.trim()}><Send size={13} aria-hidden /> Send</button>
        </form>
      </section>
      <details className="why">
        <summary>Why urgency {s}</summary>
        <div className="reasons">
          {parts.map(([p, t]) => <div key={t}><span>{t}</span><b>+{p}</b></div>)}
        </div>
      </details>
    </Drawer>
  );
}

/* ---------------- zone ---------------- */
function ZoneDrawer({ id, onClose, onSelect, onFly }: { id: string; onClose: () => void; onSelect: (r: SelRef) => void; onFly: (c: LngLat, z?: number) => void }) {
  const z = sim.zones[id]; const [confirm, setConfirm] = useState(false);
  if (!z) return null;
  const c = sim.zoneCounts(id), st = z.silent ? 'silent' : z.s;
  const idx = useMemo(() => [...sim.zoneIdx(z)], [id]);
  const target = idx.filter(i => { const s = sim.hhStatus(i); return s === HH.UNREACHED || s === HH.UNKNOWN || s === HH.SILENT; }).length;
  const open = sim.openIncidents().filter(i => i.zone === id).sort((a, b) => sim.score(b) - sim.score(a));
  const sites = sim.sites.filter(s => km(s.c, z.def.c) < 2);
  return (
    <Drawer onClose={onClose} kicker={<><span className={`zpill z-${st}`}>{st === 'flood' ? `Flooded · ${z.d}` : st}</span> <span className="muted">{z.def.ward}</span></>} title={<>{z.def.n}</>}
      footer={<>
        <button className="btn primary" disabled={!target} onClick={() => setConfirm(true)}><Send size={15} aria-hidden /> Check in {fmt(target)} households</button>
        {z.silent && z.patrolAt == null && <button className="btn danger" onClick={() => sim.sendPatrol(id)}><ShieldAlert size={15} aria-hidden /> Send patrol</button>}
        <button className="btn" onClick={() => onFly(z.def.c, 14)}><Locate size={15} aria-hidden /> Zoom to zone</button>
      </>}>
      <HouseholdSummary c={c} />
      {z.silent && <p className="warn-box">No replies or messages for 60 minutes from {fmt(z.def.hh)} households. Likely power or network outage. {z.patrolAt != null ? `Patrol sent at ${sim.clock(z.patrolAt)}.` : 'Send a patrol to restore contact.'}</p>}
      <section><h3>Open cases ({open.length})</h3>{open.length ? <MiniCases list={open} onSelect={onSelect} /> : <p className="muted">No open cases in this zone.</p>}</section>
      {sites.length > 0 && <section><h3>Critical sites</h3>{sites.map(s => <button key={s.id} className="mini-row" onClick={() => onSelect({ type: 'site', id: s.id })}><MapPin size={14} aria-hidden /><span><b>{s.n}</b><small>{s.d}</small></span><span className={`site-st s-${s.st}`}>{s.st === 'open' ? 'Alert open' : s.st === 'ack' ? 'Acknowledged' : s.st === 'handled' ? 'Handled' : 'No alert'}</span></button>)}</section>}
      <details className="cap"><summary>CAP alert file for SACHET (preview)</summary>
        <p className="muted small">Officials send this through SACHET or Cell Broadcast to every phone in the zone, including people not registered with Meetpu.</p>
        <pre>{`<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2">
  <identifier>MEETPU-${z.def.id.toUpperCase()}-${sim.m}</identifier>
  <sender>meetpu@gcc.example</sender>
  <sent>${sim.dateLabel()} ${sim.clock()} IST</sent>
  <status>Exercise</status><msgType>Alert</msgType><scope>Public</scope>
  <info>
    <language>en-IN</language><category>Met</category><event>Urban flooding</event>
    <urgency>Immediate</urgency><severity>Severe</severity><certainty>Observed</certainty>
    <headline>${z.def.n}: Flood alert</headline>
    <instruction>Move to the upper floor. Reply 1 Safe, 2 Need help, 3 Urgent.</instruction>
    <area><areaDesc>${z.def.n}, ${sim.sc.city}</areaDesc></area>
  </info>
</alert>`}</pre>
      </details>
      {confirm && <BroadcastDialog count={target} where={z.def.n} onClose={() => setConfirm(false)} onSend={() => { sim.broadcast(idx, z.def.n); setConfirm(false); }} />}
    </Drawer>
  );
}

function HouseholdSummary({ c }: { c: ReturnType<typeof sim.countRange> }) {
  const pct = c.total ? Math.round(((c.safe + c.rescued) / c.total) * 100) : 0;
  return (
    <section>
      <div className="big-stat"><b>{pct}%</b><span>of {fmt(c.total)} households accounted for</span></div>
      <Stack c={c} height={10} />
      <dl className="hh-grid">
        <div><dt><i className="dot" style={{ background: '#1e8e3e' }} />Safe</dt><dd>{fmt(c.safe)}</dd></div>
        <div><dt><i className="dot" style={{ background: '#1a73e8' }} />Rescued</dt><dd>{fmt(c.rescued)}</dd></div>
        <div><dt><i className="dot" style={{ background: '#d93025' }} />Need help</dt><dd>{fmt(c.need)}</dd></div>
        <div><dt><i className="dot" style={{ background: '#7d8a95' }} />Not reached</dt><dd>{fmt(c.unreached + c.unknown)}</dd></div>
        {c.silent > 0 && <div><dt><i className="dot" style={{ background: '#8e44d8' }} />Silent</dt><dd>{fmt(c.silent)}</dd></div>}
        <div><dt><i className="dot ring" />Vulnerable, not yet safe</dt><dd>{fmt(c.vul)}</dd></div>
      </dl>
    </section>
  );
}

function MiniCases({ list, onSelect }: { list: ReturnType<typeof sim.openIncidents>; onSelect: (r: SelRef) => void }) {
  return <div className="mini-list">{list.slice(0, 8).map(i => (
    <button key={i.id} className="mini-row" onClick={() => onSelect({ type: 'incident', id: i.id })}>
      <ScoreBadge score={sim.score(i)} size="sm" /><span><b>{i.ref} · {zoneTitle(i)}</b><small>{i.cat === 'patrol' ? 'Area patrol' : needsText(i)}</small></span><StatusPill status={i.status} cat={i.cat} />
    </button>))}{list.length > 8 && <p className="muted small">and {list.length - 8} more</p>}</div>;
}

export function BroadcastDialog({ count, where, onClose, onSend }: { count: number; where: string; onClose: () => void; onSend: () => void }) {
  return (
    <Dialog title={`Send "Are you safe?" to ${fmt(count)} households?`} onClose={onClose}
      actions={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={onSend}><Send size={15} aria-hidden /> Send to {fmt(count)} households</button></>}>
      <p>Goes to households in <b>{where}</b> that have not replied yet, by SMS and WhatsApp. Households that already replied are skipped.</p>
      <div className="preview">
        <small>Message preview</small>
        <p>Flood alert. Are you safe? Reply 1 Safe, 2 Need help, 3 Urgent. – Meetpu, Greater Chennai Corporation</p>
      </div>
      <p className="muted small">This cannot be unsent. Replies appear on the map within minutes.</p>
    </Dialog>
  );
}

/* ---------------- drawn area ---------------- */
function AreaDrawer({ poly, onClose, onSelect }: { poly: LngLat[]; onClose: () => void; onSelect: (r: SelRef) => void }) {
  const [confirm, setConfirm] = useState(false);
  const idx = useMemo(() => sim.householdsIn(poly), [poly]);
  const c = sim.countRange(idx);
  const area = polyAreaKm2(poly);
  const zones = [...new Set(idx.map(i => sim.zoneList[sim.hz[i]].def.n))];
  const where = zones.length ? zones.slice(0, 3).join(', ') + (zones.length > 3 ? ` +${zones.length - 3}` : '') : 'the selected area';
  const inside = (p: LngLat) => { let x = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) x = !x; } return x; };
  const open = sim.openIncidents().filter(i => inside(i.c)).sort((a, b) => sim.score(b) - sim.score(a));
  const sites = sim.sites.filter(s => inside(s.c));
  const teamsIn = sim.teams.filter(t => t.st !== 'away' && inside(sim.teamPos(t).p));
  const target = idx.filter(i => { const s = sim.hhStatus(i); return s === HH.UNREACHED || s === HH.UNKNOWN || s === HH.SILENT; }).length;
  const csv = () => {
    const rows = ['household_id,latitude,longitude,zone,status,vulnerable'];
    const name = ['no check-in', 'not reached', 'safe', 'needs help', 'rescued', 'silent zone'];
    idx.forEach(i => rows.push([`HH-${100000 + i}`, sim.hy[i].toFixed(5), sim.hx[i].toFixed(5), sim.zoneList[sim.hz[i]].def.n, name[sim.hhStatus(i)], sim.vul[i] >= 0 ? VUL_TYPES[sim.vul[i]] : ''].join(',')));
    const url = URL.createObjectURL(new Blob([rows.join('\n')], { type: 'text/csv' }));
    const a = document.createElement('a'); a.href = url; a.download = `meetpu-area-${sim.clock().replace(':', '')}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <Drawer onClose={onClose} kicker={<span className="muted">Selected area · {area.toFixed(2)} km² · {where}</span>} title="Area overview"
      footer={<>
        <button className="btn primary" disabled={!target} onClick={() => setConfirm(true)}><Send size={15} aria-hidden /> Check in {fmt(target)} households</button>
        <button className="btn" onClick={() => sim.areaPatrol(poly, where)}><ShieldAlert size={15} aria-hidden /> Send patrol</button>
        <button className="btn" onClick={csv} disabled={!idx.length}><Download size={15} aria-hidden /> CSV</button>
      </>}>
      {idx.length === 0 ? <p className="muted">No registered households inside this area. Draw around a populated zone.</p> : <HouseholdSummary c={c} />}
      <p className="muted small">About {fmt(Math.round(c.total * 4))} people, at about 4 per household (Census 2011 average for Chennai).</p>
      {c.vul > 0 && (
        <section><h3>Vulnerable people not yet safe ({c.vul})</h3>
          <div className="vul-grid">{Object.entries(c.vulTypes).sort((a, b) => b[1] - a[1]).map(([k, v]) => <span key={k}><b>{v}</b>{k}</span>)}</div>
        </section>)}
      <section><h3>Open cases inside ({open.length})</h3>{open.length ? <MiniCases list={open} onSelect={onSelect} /> : <p className="muted">None.</p>}</section>
      {sites.length > 0 && <section><h3>Critical sites inside</h3>{sites.map(s => <button key={s.id} className="mini-row" onClick={() => onSelect({ type: 'site', id: s.id })}><MapPin size={14} aria-hidden /><span><b>{s.n}</b><small>{s.d}</small></span></button>)}</section>}
      <section><h3>Teams inside now ({teamsIn.length})</h3>{teamsIn.length ? teamsIn.map(t => <button key={t.id} className="mini-row" onClick={() => onSelect({ type: 'team', id: t.id })}><TeamIcon type={t.type} size={14} /><span><b>{t.id}</b><small>{t.crew}</small></span></button>) : <p className="muted">None.</p>}</section>
      {confirm && <BroadcastDialog count={target} where={where} onClose={() => setConfirm(false)} onSend={() => { sim.broadcast(idx, `Selected area (${where})`); setConfirm(false); }} />}
    </Drawer>
  );
}

/* ---------------- team, site, shelter ---------------- */
function TeamDrawer({ id, onClose, onSelect }: { id: string; onClose: () => void; onSelect: (r: SelRef) => void }) {
  const t = sim.teams.find(x => x.id === id); if (!t) return null;
  const inc = t.inc ? sim.incidents.find(i => i.id === t.inc) : null;
  const label: Record<string, string> = { idle: 'Available', out: 'En route to case', scene: 'On scene', drop: 'Taking people to shelter', away: 'Arriving' };
  const eta = t.trip ? Math.max(0, Math.round(t.trip.start + t.trip.dur - sim.tf)) : null;
  const done = sim.incidents.filter(i => i.team === t.id && i.status === 'rescued');
  return (
    <Drawer onClose={onClose} kicker={<span className="muted">{TEAM_LABEL[t.type]}</span>} title={<>{t.id} · {t.crew}</>}>
      {t.darkUntil > sim.m ? <p className="warn-box">No position update for {sim.m - t.lastFix} min. The map shows where {t.id} was last seen. <button className="btn small" onClick={() => sim.callTeam(t.id)}>Call on radio</button></p> : <p className="muted small">Position updated {sim.m - t.lastFix < 1 ? 'just now' : `${sim.m - t.lastFix} min ago`}.</p>}
      <section className="card team-card"><span className={`team-ic t-${t.type}`}><TeamIcon type={t.type} /></span><div><b>{label[t.st]}</b><small>{t.trip?.road ? 'Following road route' : t.trip ? 'Direct water route' : 'Waiting for assignment'}</small></div><div className="eta">{eta != null ? <><b>{eta}</b><small>min</small></> : null}</div></section>
      {inc && <section><h3>Current task</h3><MiniCases list={[inc]} onSelect={onSelect} /></section>}
      <section><h3>Completed tonight ({done.length})</h3>{done.length ? <p>{done.map(i => i.ref).join(', ')} · {done.reduce((a, i) => a + (i.people || 2), 0)} people</p> : <p className="muted">None yet.</p>}</section>
    </Drawer>
  );
}
function SiteDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const s = sim.sites.find(x => x.id === id); if (!s) return null;
  return (
    <Drawer onClose={onClose} kicker={<span className={`site-st s-${s.st}`}>{s.st === 'open' ? 'Alert open' : s.st === 'ack' ? 'Acknowledged' : s.st === 'handled' ? 'Handled' : 'No alert'}</span>} title={s.n}
      footer={s.st === 'open' ? <><button className="btn primary" onClick={() => sim.ackSite(s.id)}>Acknowledge</button><button className="btn" onClick={() => sim.handleSite(s.id)}>Mark handled</button></> : s.st === 'ack' ? <button className="btn primary" onClick={() => sim.handleSite(s.id)}>Mark handled</button> : undefined}>
      <p>{s.d}</p>
      {s.st === 'open' && <p className="warn-box">Inside a flood zone. This alert stays open until someone confirms action. Open for {ago(sim.m - (s.openedAt || sim.m))}.</p>}
      {s.st === 'ack' && <p className="muted">Acknowledged by {s.by}. Waiting for confirmation that patients are safe.</p>}
      {s.st === 'handled' && <p className="ok-box">{s.note}</p>}
    </Drawer>
  );
}
function CampDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const c = sim.camps.find(x => x.id === id); if (!c) return null;
  const pct = Math.min(100, Math.round((c.occ / c.cap) * 100));
  return (
    <Drawer onClose={onClose} kicker={<span className="muted">Shelter</span>} title={c.n}>
      <div className="big-stat"><b>{c.occ}</b><span>of {c.cap} places used</span></div>
      <div className="stack" style={{ height: 10 }}><i className="st-res" style={{ width: `${pct}%` }} /></div>
      <p className="muted small">Rescued people are dropped at the nearest open shelter automatically. {pct > 85 ? 'Nearly full: the next drops go to the next nearest shelter.' : ''}</p>
    </Drawer>
  );
}
