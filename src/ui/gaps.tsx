import { useState } from 'react';
import { AlertTriangle, Antenna, EyeOff, Hospital, MapPinOff, Radio, Tent, Timer, UserRoundSearch, Users, VolumeX, Waves, X, Crosshair } from 'lucide-react';
import { Gap, GapKind, sim } from '../sim/engine';
import type { SelRef } from '../map/MapView';
import { useSim } from './common';

export const GAP_META: Record<GapKind, { label: string; color: string; icon: JSX.Element; who: string }> = {
  silent: { label: 'Silent area', color: '#8e44d8', icon: <VolumeX size={16} />, who: 'Control room · patrol' },
  site: { label: 'Critical site', color: '#d93025', icon: <Hospital size={16} />, who: 'Control room · hospital' },
  case: { label: 'Stuck case', color: '#e8710a', icon: <Timer size={16} />, who: 'Control room' },
  feed: { label: 'Feed down', color: '#b3261e', icon: <Antenna size={16} />, who: 'Control room · IT' },
  vulnerable: { label: 'Vulnerable not reached', color: '#c5221f', icon: <UserRoundSearch size={16} />, who: 'Control room · field teams' },
  desert: { label: 'No boat nearby', color: '#e37400', icon: <Waves size={16} />, who: 'Control room · NDRF' },
  team: { label: 'Team not reporting', color: '#5f6368', icon: <Radio size={16} />, who: 'Control room · team lead' },
  nocheckin: { label: 'Not warned', color: '#b88a00', icon: <AlertTriangle size={16} />, who: 'Control room' },
  underreport: { label: 'Too quiet', color: '#9a5b00', icon: <EyeOff size={16} />, who: 'Control room · NGOs' },
  shelter: { label: 'Shelter full', color: '#1e8e3e', icon: <Tent size={16} />, who: 'NGOs · revenue dept' },
  unregistered: { label: 'Not in registry', color: '#5f6b76', icon: <MapPinOff size={16} />, who: 'NGOs · ward office' },
};
export const urgency = (sev: number) => (sev >= 80 ? 'now' : sev >= 55 ? 'soon' : 'check');
const URG_LABEL = { now: 'Act now', soon: 'Soon', check: 'Check' };

export function GapsPanel({ onClose, onOpen, onFocus }: { onClose: () => void; onOpen: (r: SelRef) => void; onFocus: (g: Gap) => void }) {
  useSim();
  const gaps = sim.gaps();
  const [filter, setFilter] = useState<'all' | 'now' | 'soon' | 'check'>('all');
  const counts = { now: 0, soon: 0, check: 0 }; gaps.forEach(g => counts[urgency(g.sev)]++);
  const list = gaps.filter(g => filter === 'all' || urgency(g.sev) === filter);
  return (
    <aside className="drawer gaps" aria-label="What's missing">
      <header>
        <div><div className="kicker"><EyeOff size={14} aria-hidden /> <span className="muted">Blind spots, ranked by risk</span></div><h2>What's missing</h2></div>
        <button className="icon-btn" onClick={onClose} aria-label="Leave the gaps view (G)"><X size={18} /></button>
      </header>
      <p className="gaps-intro">Everything that is fine is dimmed. What remains is what the control room does not know yet. Fix the top one first.</p>
      <div className="filters">
        <button className="chip" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All <span>{gaps.length}</span></button>
        <button className="chip urg-now" aria-pressed={filter === 'now'} onClick={() => setFilter('now')}>Act now <span>{counts.now}</span></button>
        <button className="chip" aria-pressed={filter === 'soon'} onClick={() => setFilter('soon')}>Soon <span>{counts.soon}</span></button>
        <button className="chip" aria-pressed={filter === 'check'} onClick={() => setFilter('check')}>Check <span>{counts.check}</span></button>
      </div>
      <ol className="gap-list">
        {list.map(g => {
          const meta = GAP_META[g.kind], u = urgency(g.sev), rank = gaps.indexOf(g) + 1;
          return (
            <li key={g.id} className={`gap u-${u}`}>
              <div className="gap-rank" style={{ background: meta.color }} aria-label={`Rank ${rank}`}>{rank}</div>
              <div className="gap-body">
                <div className="gap-top"><span className="gap-kind" style={{ color: meta.color }}>{meta.icon}{meta.label}</span><span className={`urg urg-${u}`}>{URG_LABEL[u]}</span>{g.since != null && sim.m - g.since > 0 && <span className="gap-age">for {sim.m - g.since} min</span>}</div>
                <b className="gap-title">{g.title}</b>
                <p className="gap-detail">{g.detail}</p>
                <div className="gap-acts">
                  {g.action && <button className="btn primary small" onClick={g.action.run}>{g.action.label}</button>}
                  {g.alt && <button className="btn small" onClick={g.alt.run}>{g.alt.label}</button>}
                  {(g.where || g.area) && <button className="btn small" onClick={() => onFocus(g)}><Crosshair size={13} aria-hidden /> Show</button>}
                  {g.ref && <button className="btn small ghost" onClick={() => onOpen(g.ref as SelRef)}>Details</button>}
                </div>
                <small className="gap-who"><Users size={12} aria-hidden /> {meta.who}</small>
              </div>
            </li>);
        })}
        {!list.length && <li className="gap-empty"><b>No blind spots{filter !== 'all' ? ' in this group' : ''} right now.</b><span>Every flooded area is reporting, every vulnerable person has been reached, and every request has a team.</span></li>}
      </ol>
    </aside>
  );
}
