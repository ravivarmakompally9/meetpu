import { Clock, Users } from 'lucide-react';
import { Incident, sim, TEAM_LABEL } from '../sim/engine';
import { needsText } from '../sim/triage';
import type { SelRef } from '../map/MapView';
import { ChannelIcon, ScoreBadge, Stack, StatusPill, TeamIcon, ago, fmt, useSim } from './common';

export type QFilter = 'all' | 'critical' | 'waiting' | 'medical' | 'enroute' | 'closed' | 'civic';
export type QSort = 'urgency' | 'waiting' | 'newest';
export const FILTERS: [QFilter, string][] = [['all', 'All open'], ['waiting', 'Waiting'], ['critical', 'Critical'], ['medical', 'Medical'], ['enroute', 'Team en route'], ['closed', 'Closed'], ['civic', 'Civic → GCC']];

export function queue(filter: QFilter, sort: QSort): Incident[] {
  if (filter === 'civic') return [];
  const open = (i: Incident) => i.status === 'new' || i.status === 'assigned' || i.status === 'onscene';
  let l = sim.incidents.filter(i => {
    if (filter === 'all') return open(i);
    if (filter === 'critical') return open(i) && sim.score(i) >= 70;
    if (filter === 'waiting') return i.status === 'new';
    if (filter === 'medical') return open(i) && i.cat === 'medical';
    if (filter === 'enroute') return i.status === 'assigned' || i.status === 'onscene';
    return !open(i);
  });
  const rank = (i: Incident) => (i.status === 'new' ? 0 : 1);
  if (sort === 'urgency') l.sort((a, b) => rank(a) - rank(b) || sim.score(b) - sim.score(a));
  if (sort === 'waiting') l.sort((a, b) => rank(a) - rank(b) || a.t0 - b.t0);
  if (sort === 'newest') l.sort((a, b) => b.t0 - a.t0);
  return l;
}

export function zoneTitle(i: Incident) {
  const z = i.zone ? sim.zones[i.zone].def.n : 'Location needed';
  return i.addr && i.addr !== z ? `${i.addr}, ${z}` : z;
}

export function LeftPanel(p: {
  tab: 'cases' | 'zones' | 'teams'; setTab: (t: 'cases' | 'zones' | 'teams') => void; filter: QFilter; setFilter: (f: QFilter) => void; sort: QSort; setSort: (s: QSort) => void;
  selected: SelRef; onSelect: (r: SelRef) => void;
}) {
  useSim();
  const list = queue(p.filter, p.sort);
  const counts: Record<QFilter, number> = { all: 0, critical: 0, waiting: 0, medical: 0, enroute: 0, closed: 0, civic: 0 };
  FILTERS.forEach(([f]) => { counts[f] = queue(f, 'urgency').length; });
  counts.civic = sim.civic.length;
  return (
    <aside className="left" aria-label="Operations list">
      <div className="tabs" role="tablist">
        {(['cases', 'zones', 'teams'] as const).map(t => (
          <button key={t} role="tab" aria-selected={p.tab === t} onClick={() => p.setTab(t)}>
            {t === 'cases' ? `Cases ${counts.all}` : t === 'zones' ? 'Zones' : 'Teams'}
          </button>))}
      </div>
      {p.tab === 'cases' && (<>
        <div className="filters">
          {FILTERS.filter(([f]) => f === 'all' || f === 'waiting' || f === 'critical' || f === p.filter).map(([f, l]) => <button key={f} className="chip" aria-pressed={p.filter === f} onClick={() => p.setFilter(f)}>{l} <span>{counts[f]}</span></button>)}
        </div>
        <div className="list" role="list">
          {p.filter === 'civic' && <p className="muted small" style={{ margin: '0 4px 4px' }}>Fallen trees, power cuts and drainage are sent to GCC zone teams, so they never crowd the rescue queue.</p>}
          {p.filter === 'civic' && sim.civic.map(c => (
            <div key={c.ref} role="listitem" className="case civic-card"><div className="case-main" style={{ cursor: 'default' }}>
              <span className="score score-low score-sm"><b>–</b><small>Civic</small></span>
              <span className="case-body"><span className="case-top"><span className="ref">{c.ref}</span><span className="pill pill-assigned">Sent to GCC</span></span>
                <b className="case-title">{c.zone ? `Near ${sim.zones[c.zone].def.n}` : 'Outside the flood zones'}</b><span className="case-needs">{c.text}</span>
                <span className="case-meta"><span><ChannelIcon ch={c.ch} size={12} /> {c.ch}</span><span>{sim.clock(c.t)}</span></span></span>
            </div></div>))}
          {p.filter === 'civic' && !sim.civic.length && <div className="empty-state"><b>No civic complaints yet</b></div>}
          {p.filter !== 'civic' && list.length === 0 && <div className="empty-state"><b>{sim.incidents.length ? 'Nothing in this view' : 'No requests yet'}</b><span>{sim.incidents.length ? 'Try another filter.' : 'Requests for help appear here as they arrive.'}</span></div>}
          {list.map(i => <CaseCard key={i.id} inc={i} sel={p.selected?.type === 'incident' && p.selected.id === i.id} onSelect={p.onSelect} />)}
        </div>
      </>)}
      {p.tab === 'zones' && <ZoneList onSelect={p.onSelect} selected={p.selected} />}
      {p.tab === 'teams' && <TeamList onSelect={p.onSelect} selected={p.selected} />}
    </aside>
  );
}

function CaseCard({ inc, sel, onSelect }: { inc: Incident; sel: boolean; onSelect: (r: SelRef) => void }) {
  const s = sim.score(inc);
  const best = inc.status === 'new' ? sim.bestTeam(inc) : null;
  const waited = (inc.assignedAt ?? (inc.closedAt ?? sim.m)) - inc.t0;
  const team = inc.team ? sim.teams.find(t => t.id === inc.team) : null;
  const eta = inc.status === 'assigned' && inc.eta != null ? Math.max(0, Math.round(inc.assignedAt! + inc.eta - sim.tf)) : null;
  // one line that answers "is help coming?"
  const state = inc.status === 'new' ? <span className="cs-wait">Waiting {ago(waited)}</span>
    : inc.status === 'assigned' && team ? <span className="cs-go"><TeamIcon type={team.type} size={12} /> {team.id} on the way{eta != null ? ` · ${eta} min` : ''}</span>
    : inc.status === 'onscene' && team ? <span className="cs-go"><TeamIcon type={team.type} size={12} /> {team.id} is with them</span>
    : <span className="cs-done">{inc.status === 'rescued' ? 'Rescued' : 'Closed'}</span>;
  return (
    <div role="listitem" className={`case ${sel ? 'sel' : ''} ${inc.status === 'rescued' || inc.status === 'closed' ? 'done' : ''} ${sim.m - inc.flashAt < 2 ? 'flash' : ''}`} id={`case-${inc.id}`}>
      <button className="case-main" onClick={() => onSelect({ type: 'incident', id: inc.id })} aria-label={`${inc.ref}, urgency ${s}`}>
        <ScoreBadge score={s} size="sm" />
        <span className="case-body">
          <b className="case-title">{zoneTitle(inc)}</b>
          <span className="case-needs">{inc.cat === 'patrol' ? 'Area patrol' : needsText(inc)}{inc.people ? ` · ${inc.people} people` : ''}</span>
          <span className="case-state">{state}</span>
        </span>
      </button>
      {best && (
        <button className="btn small assign-inline" onClick={() => sim.officerAssign(inc.id, best.id)} title={`Send ${best.id} (${TEAM_LABEL[best.type]})`}>
          Send {best.id}
        </button>)}
    </div>
  );
}

function ZoneList({ onSelect, selected }: { onSelect: (r: SelRef) => void; selected: SelRef }) {
  const order: Record<string, number> = { silent: 0, flood: 1, watch: 2, recede: 3, clear: 4 };
  const zones = [...sim.zoneList].sort((a, b) => order[a.silent ? 'silent' : a.s] - order[b.silent ? 'silent' : b.s]);
  return (
    <div className="list" role="list">
      {zones.map(z => {
        const c = sim.zoneCounts(z.def.id), st = z.silent ? 'silent' : z.s;
        const open = sim.openIncidents().filter(i => i.zone === z.def.id).length;
        const pct = z.checkinAt != null ? Math.round(((c.safe + c.rescued) / c.total) * 100) : null;
        return (
          <button key={z.def.id} role="listitem" className={`zone-row ${selected?.type === 'zone' && selected.id === z.def.id ? 'sel' : ''}`} onClick={() => onSelect({ type: 'zone', id: z.def.id })}>
            <span className="zone-top"><b>{z.def.n}</b><span className={`zpill z-${st}`}>{st === 'flood' ? `Flooded · ${z.d}` : st === 'silent' ? 'Silent' : st === 'watch' ? 'Watch' : st === 'recede' ? 'Receding' : 'Clear'}</span></span>
            <Stack c={c} />
            <span className="zone-meta"><span>{pct == null ? 'No check-in sent' : `${pct}% accounted for`}</span><span>{fmt(c.total)} households</span><span>{open} open</span></span>
          </button>);
      })}
    </div>
  );
}

function TeamList({ onSelect, selected }: { onSelect: (r: SelRef) => void; selected: SelRef }) {
  const label: Record<string, string> = { idle: 'Available', out: 'En route', scene: 'On scene', drop: 'To shelter', away: 'Arriving' };
  const order: Record<string, number> = { out: 0, scene: 1, drop: 2, idle: 3, away: 4 };
  const teams = [...sim.teams].sort((a, b) => order[a.st] - order[b.st]);
  return (
    <div className="list" role="list">
      {teams.map(t => {
        const inc = t.inc ? sim.incidents.find(i => i.id === t.inc) : null;
        const eta = t.trip ? Math.max(0, Math.round(t.trip.start + t.trip.dur - sim.tf)) : null;
        return (
          <button key={t.id} role="listitem" className={`team-row ${selected?.type === 'team' && selected.id === t.id ? 'sel' : ''}`} onClick={() => onSelect({ type: 'team', id: t.id })}>
            <span className={`team-ic t-${t.type}`}><TeamIcon type={t.type} /></span>
            <span className="team-body"><b>{t.id} · {TEAM_LABEL[t.type]}</b><small>{t.crew}</small></span>
            <span className={`tstate s-${t.st}`}>{label[t.st]}{inc ? ` · ${inc.ref}` : ''}{eta != null ? ` · ${eta} min` : ''}</span>
          </button>);
      })}
    </div>
  );
}
