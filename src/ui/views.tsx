import { useState } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { sim, TEAM_LABEL, ActKind } from '../sim/engine';
import { needsText } from '../sim/triage';
import type { SelRef } from '../map/MapView';
import { ChannelIcon, ScoreBadge, Stack, StatusPill, TeamIcon, ago, fmt, useSim } from './common';
import { FILTERS, QFilter, queue, zoneTitle } from './panels';
import { LineChart } from './extras';

type Col = 'score' | 'ref' | 'zone' | 'status' | 'people' | 'wait' | 'team';
export function CasesView({ onOpen }: { onOpen: (r: SelRef) => void }) {
  useSim();
  const [filter, setFilter] = useState<QFilter>('all'); const [col, setCol] = useState<Col>('score'); const [dir, setDir] = useState(-1);
  const rows = queue(filter, 'urgency').map(i => ({ i, score: sim.score(i), zone: zoneTitle(i), wait: (i.assignedAt ?? (i.closedAt ?? sim.m)) - i.t0 }));
  rows.sort((a, b) => {
    const v = (r: typeof a) => col === 'score' ? r.score : col === 'ref' ? r.i.ref : col === 'zone' ? r.zone : col === 'status' ? r.i.status : col === 'people' ? (r.i.people || 0) : col === 'wait' ? r.wait : (r.i.team || '');
    const x = v(a), y = v(b); return (x < y ? -1 : x > y ? 1 : 0) * dir;
  });
  const H = ({ c, children, num }: { c: Col; children: React.ReactNode; num?: boolean }) => (
    <th aria-sort={col === c ? (dir > 0 ? 'ascending' : 'descending') : 'none'} className={num ? 'num' : ''}>
      <button onClick={() => { if (col === c) setDir(-dir); else { setCol(c); setDir(c === 'ref' || c === 'zone' ? 1 : -1); } }}>{children}{col === c ? (dir > 0 ? <ArrowUp size={12} /> : <ArrowDown size={12} />) : null}</button>
    </th>);
  return (
    <div className="page">
      <header className="page-head"><div><h1>Cases</h1><p className="muted">Every request after duplicates are merged. Click a row to open it on the map.</p></div>
        <div className="filters">{FILTERS.filter(([f]) => f !== 'civic').map(([f, l]) => <button key={f} className="chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>{l} <span>{queue(f, 'urgency').length}</span></button>)}</div></header>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><H c="score">Urgency</H><H c="ref">Case</H><H c="zone">Location</H><th>Needs</th><H c="people" num>People</H><H c="status">Status</H><H c="wait" num>Waited</H><H c="team">Team</H><th>Channels</th></tr></thead>
          <tbody>
            {rows.map(({ i, score, zone, wait }) => (
              <tr key={i.id} onClick={() => onOpen({ type: 'incident', id: i.id })} tabIndex={0} onKeyDown={e => e.key === 'Enter' && onOpen({ type: 'incident', id: i.id })}>
                <td><ScoreBadge score={score} size="sm" /></td><td className="mono">{i.ref}</td><td>{zone}</td><td className="muted">{i.cat === 'patrol' ? 'Area patrol' : needsText(i)}</td>
                <td className="num">{i.people ?? '—'}</td><td><StatusPill status={i.status} cat={i.cat} /></td><td className="num">{ago(wait)}</td><td>{i.team || '—'}</td>
                <td className="chans">{[...new Set(i.msgs.map(m => m.ch))].map(c => <ChannelIcon key={c} ch={c} />)} {i.msgs.length > 1 && <span className="muted">×{i.msgs.length}</span>}</td>
              </tr>))}
            {!rows.length && <tr><td colSpan={9} className="empty">No cases in this view.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function TeamsView({ onOpen }: { onOpen: (r: SelRef) => void }) {
  useSim();
  const label: Record<string, string> = { idle: 'Available', out: 'En route', scene: 'On scene', drop: 'To shelter', away: 'Arriving' };
  return (
    <div className="page">
      <header className="page-head"><div><h1>Teams</h1><p className="muted">{sim.teams.filter(t => t.st === 'idle').length} available · {sim.teams.filter(t => ['out', 'scene', 'drop'].includes(t.st)).length} active · {sim.teams.filter(t => t.st === 'away').length} arriving</p></div></header>
      <div className="table-wrap"><table className="table">
        <thead><tr><th>Team</th><th>Type</th><th>Crew</th><th>Status</th><th>Task</th><th className="num">ETA</th><th className="num">Done</th><th className="num">People rescued</th></tr></thead>
        <tbody>{sim.teams.map(t => {
          const inc = t.inc ? sim.incidents.find(i => i.id === t.inc) : null, done = sim.incidents.filter(i => i.team === t.id && i.status === 'rescued');
          const eta = t.trip ? Math.max(0, Math.round(t.trip.start + t.trip.dur - sim.tf)) : null;
          return (<tr key={t.id} onClick={() => onOpen({ type: 'team', id: t.id })} tabIndex={0}>
            <td className="mono"><b>{t.id}</b></td><td><span className="inline-ic"><TeamIcon type={t.type} size={14} /> {TEAM_LABEL[t.type]}</span></td><td>{t.crew}</td>
            <td><span className={`tstate s-${t.st}`}>{label[t.st]}</span></td><td>{inc ? `${inc.ref} · ${zoneTitle(inc)}` : '—'}</td><td className="num">{eta != null ? `${eta} min` : '—'}</td>
            <td className="num">{done.length}</td><td className="num">{done.reduce((a, i) => a + (i.people || 2), 0)}</td></tr>);
        })}</tbody></table></div>
    </div>
  );
}

export function SheltersView({ onOpen }: { onOpen: (r: SelRef) => void }) {
  useSim();
  return (
    <div className="page">
      <header className="page-head"><div><h1>Shelters</h1><p className="muted">{fmt(sim.camps.reduce((a, c) => a + c.occ, 0))} people sheltered across {sim.camps.filter(c => c.open).length} open shelters.</p></div></header>
      <div className="table-wrap"><table className="table">
        <thead><tr><th>Shelter</th><th>Status</th><th>Occupancy</th><th className="num">People</th><th className="num">Capacity</th></tr></thead>
        <tbody>{sim.camps.map(c => (<tr key={c.id} onClick={() => onOpen({ type: 'camp', id: c.id })} tabIndex={0}>
          <td><b>{c.n}</b></td><td>{c.open ? <span className="pill pill-rescued">Open</span> : <span className="pill">Opens {sim.clock(c.at)}</span>}</td>
          <td style={{ width: '30%' }}><div className="stack" style={{ height: 8 }}><i className="st-res" style={{ width: `${Math.min(100, (c.occ / c.cap) * 100)}%` }} /></div></td>
          <td className="num">{c.occ}</td><td className="num">{c.cap}</td></tr>))}</tbody></table></div>
    </div>
  );
}

const KIND_LABEL: Record<ActKind, string> = { zone: 'Zones', site: 'Critical sites', silent: 'Silent zones', merge: 'Duplicates', ok: 'Resolved', note: 'Situation', action: 'Officer actions', case: 'Dispatch' };
export function ActivityView({ onOpen }: { onOpen: (r: SelRef) => void }) {
  useSim();
  const [k, setK] = useState<ActKind | 'all'>('all');
  const list = sim.activity.filter(a => k === 'all' || a.kind === k);
  return (
    <div className="page">
      <header className="page-head"><div><h1>Activity log</h1><p className="muted">Everything the system and officers did, newest first. Kept for the after-action review.</p></div>
        <div className="filters"><button className="chip" aria-pressed={k === 'all'} onClick={() => setK('all')}>All</button>{(Object.keys(KIND_LABEL) as ActKind[]).map(x => <button key={x} className="chip" aria-pressed={k === x} onClick={() => setK(x)}>{KIND_LABEL[x]}</button>)}</div></header>
      <ol className="log">
        {list.map(a => (
          <li key={a.id + a.t} className={`k-${a.kind}`}>
            <time>{sim.clock(a.t)}</time><span className="log-kind">{KIND_LABEL[a.kind]}</span>
            <div><b>{a.title}</b><p>{a.body}</p></div>
            {a.ref && <button className="btn small" onClick={() => onOpen(a.ref as SelRef)}>Open</button>}
          </li>))}
        {!list.length && <li className="empty">Nothing logged yet.</li>}
      </ol>
    </div>
  );
}

export function ReportsView() {
  useSim();
  const t = sim.totals();
  const waits = sim.incidents.filter(i => i.assignedAt != null).map(i => i.assignedAt! - i.t0);
  const maxWait = waits.length ? Math.max(...waits) : 0;
  const cards: [string, string, string][] = [
    ['Households accounted for', `${t.pct}%`, `${fmt(t.acc)} of ${fmt(t.N)} in zones that got a check-in`],
    ['Messages received', fmt(t.msgs), `merged into ${fmt(t.cases)} cases (${t.msgs - t.cases} duplicates removed)`],
    ['People rescued', fmt(t.people), `${fmt(t.sheltered)} taken to shelters`],
    ['Median time to assign', t.median == null ? '—' : `${t.median} min`, `longest: ${maxWait} min`],
    ['Critical sites handled', `${sim.sites.filter(s => s.st === 'handled').length} / ${sim.sites.length}`, 'hospitals, dialysis centres, elder homes'],
    ['Callers kept informed', `${(() => { const o = sim.openIncidents(); return o.length ? Math.round((o.filter(i => sim.m - i.last < 120).length / o.length) * 100) : 100; })()}%`, 'open cases with an update in the last 2 h'],
    ['Civic complaints routed', String(sim.civic.length), 'sent to GCC zone teams, kept out of the rescue queue'],
    ['Silent zones resolved', `${sim.zoneList.filter(z => z.restoredAt != null).length} / ${sim.zoneList.filter(z => z.def.silent).length}`, 'contact restored by patrol'],
  ];
  return (
    <div className="page">
      <header className="page-head"><div><h1>After-action report</h1><p className="muted">{sim.sc.name} · as of {sim.clock()}, {sim.dateLabel()} · based on {sim.sc.basedOn.toLowerCase()}</p></div></header>
      <div className="report-cards">{cards.map(([l, v, s]) => <div key={l} className="rcard"><small>{l}</small><b>{v}</b><span>{s}</span></div>)}</div>
      <h2 className="h2">How the night went</h2>
      <div className="charts">
        <LineChart title="Households accounted for" data={sim.history.map(h => ({ m: h.m, v: h.pct }))} max={100} color="#1e8e3e" unit="%" />
        <LineChart title="Open SOS cases" data={sim.history.map(h => ({ m: h.m, v: h.open }))} max={Math.max(5, ...sim.history.map(h => h.open)) + 2} color="#e8710a" unit="" />
        <LineChart title="People rescued" data={sim.history.map(h => ({ m: h.m, v: h.people }))} max={Math.max(10, ...sim.history.map(h => h.people)) + 10} color="#1a73e8" unit="" />
        <LineChart title="Rainfall" data={sim.history.map(h => ({ m: h.m, v: h.rain }))} max={80} color="#5f6b76" unit=" mm/h" />
      </div>
      <h2 className="h2">By zone</h2>
      <div className="table-wrap"><table className="table">
        <thead><tr><th>Zone</th><th>Status</th><th>Accounted for</th><th className="num">Households</th><th className="num">Safe</th><th className="num">Rescued</th><th className="num">Need help</th><th className="num">Not reached</th><th className="num">Check-in sent</th></tr></thead>
        <tbody>{sim.zoneList.map(z => { const c = sim.zoneCounts(z.def.id), st = z.silent ? 'silent' : z.s; return (
          <tr key={z.def.id}><td><b>{z.def.n}</b></td><td><span className={`zpill z-${st}`}>{st}</span></td><td style={{ width: '22%' }}><Stack c={c} /></td>
            <td className="num">{fmt(c.total)}</td><td className="num">{fmt(c.safe)}</td><td className="num">{fmt(c.rescued)}</td><td className="num">{fmt(c.need)}</td><td className="num">{fmt(c.unreached + c.unknown + c.silent)}</td><td className="num">{z.checkinAt != null ? sim.clock(z.checkinAt) : '—'}</td></tr>); })}</tbody></table></div>
      <p className="muted small" style={{ marginTop: 12 }}>Prototype figures from a simulated replay. Places and past-flood facts are real; people, messages and counts are simulated.</p>
    </div>
  );
}
