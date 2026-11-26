import { ChevronRight, Lasso, MessageCircle } from 'lucide-react';
import { sim } from '../sim/engine';
import type { SelRef } from '../map/MapView';
import { useSim } from './common';
import { rainLabel } from './extras';

/**
 * The right-hand panel when nothing is selected. It answers two questions only:
 * is it getting better or worse, and what needs action now.
 */
export function Situation({ onOpen, onFilter, onGaps, onCitizen, onLasso, lasso }: {
  onOpen: (r: SelRef) => void; onFilter: (f: string) => void; onZones: () => void;
  onGaps: () => void; onCitizen: () => void; onLasso: () => void; lasso: boolean;
}) {
  useSim();
  const t = sim.totals();
  const flooded = sim.zoneList.filter(z => z.s === 'flood').length;
  const silent = sim.zoneList.filter(z => z.silent);
  const gaps = sim.gaps(), urgentGaps = gaps.filter(g => g.sev >= 80).length;
  const critical = sim.openIncidents().filter(i => i.status === 'new' && sim.score(i) >= 70).sort((a, b) => sim.score(b) - sim.score(a));

  // things a person must act on, most urgent first; nothing else
  const act: { k: string; text: string; go: () => void; tone: 'crit' | 'warn' }[] = [
    ...critical.slice(0, 3).map(i => ({ k: i.id, text: `${i.ref} · critical, no team yet`, go: () => onOpen({ type: 'incident', id: i.id }), tone: 'crit' as const })),
    ...silent.map(z => ({ k: z.def.id, text: `${z.def.n}: no contact for ${Math.max(60, sim.m - (z.checkinAt || sim.m))} min`, go: () => onOpen({ type: 'zone', id: z.def.id }), tone: 'warn' as const })),
    ...(gaps.length ? [{ k: 'gaps', text: `${gaps.length} blind spots${urgentGaps ? `, ${urgentGaps} urgent` : ''}`, go: onGaps, tone: 'warn' as const }] : []),
  ];
  const recent = sim.activity.slice(0, 4);

  return (
    <section className="situation" aria-label="Situation now">
      <header className="side-head">
        <div><h2>Situation now</h2><small>{rainLabel(sim.rain)} · {flooded} zone{flooded === 1 ? '' : 's'} flooded</small></div>
      </header>
      <div className="side-body">
        <div className="sit-nums">
          <button onClick={() => onFilter('waiting')} className={t.waiting ? 'warn' : ''}><b>{t.waiting}</b><small>waiting for a team</small></button>
          <button onClick={() => onFilter('critical')} className={t.critical ? 'crit' : ''}><b>{t.critical}</b><small>critical</small></button>
          <div className={t.pct >= 75 ? 'good' : ''}><b>{t.pct}%</b><small>homes accounted for</small></div>
        </div>

        <div className="sit-block">
          <h3>Needs action</h3>
          {act.length ? <ul className="sit-list">{act.map(a => (
            <li key={a.k}><button onClick={a.go}><i className={a.tone} aria-hidden />{a.text}<ChevronRight size={15} aria-hidden /></button></li>))}</ul>
            : <p className="sit-calm">Nothing right now.</p>}
        </div>

        <div className="sit-block">
          <h3>Just now</h3>
          <ul className="sit-recent">{recent.map(a => (
            <li key={a.id + a.t}><button onClick={() => a.ref && onOpen(a.ref as SelRef)} disabled={!a.ref}><span>{a.title}</span><time>{sim.m - a.t < 1 ? 'now' : `${sim.m - a.t} min`}</time></button></li>))}
            {!recent.length && <li className="sit-calm">Nothing yet.</li>}</ul>
        </div>

        <div className="sit-tools">
          <button onClick={onCitizen}><MessageCircle size={15} aria-hidden /> Citizen view</button>
          <button onClick={onLasso} className={lasso ? 'on' : ''} aria-pressed={lasso}><Lasso size={15} aria-hidden /> {lasso ? 'Drag on the map…' : 'Select an area'}</button>
        </div>
      </div>
    </section>
  );
}
