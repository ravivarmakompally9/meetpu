import { RefObject, useEffect, useSyncExternalStore } from 'react';
import { Ambulance, Footprints, MessageCircle, MessageSquare, Phone, Sailboat, Smartphone, Tractor, AtSign, FileSpreadsheet, Globe, Radio } from 'lucide-react';
import { sim } from '../sim/engine';
import { Severity, sevOf } from '../sim/triage';

export const useSim = () => useSyncExternalStore(sim.subscribe, sim.getVersion);

/** Every pop-up closes the same way: Esc, or a click anywhere outside it. */
export function useDismiss(ref: RefObject<HTMLElement>, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('mousedown', down); document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key, true); };
  }, [open]);
}

export const SEV_LABEL: Record<Severity, string> = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low' };
export function ScoreBadge({ score, size = 'md' }: { score: number; size?: 'sm' | 'md' | 'lg' }) {
  const sev = sevOf(score);
  return <span className={`score score-${sev} score-${size}`} title={`Urgency ${score} of 100 · ${SEV_LABEL[sev]}`}><b>{score}</b><small>{SEV_LABEL[sev]}</small></span>;
}

export const STATUS_LABEL: Record<string, string> = { new: 'Waiting', assigned: 'Team en route', onscene: 'On scene', rescued: 'Rescued', closed: 'Safe' };
export function StatusPill({ status, cat }: { status: string; cat?: string }) {
  const label = status === 'rescued' && cat === 'supplies' ? 'Delivered' : status === 'rescued' && cat === 'patrol' ? 'Done' : STATUS_LABEL[status] || status;
  return <span className={`pill pill-${status}`}>{label}</span>;
}

export function ChannelIcon({ ch, size = 14 }: { ch: string; size?: number }) {
  const p = { size, 'aria-hidden': true } as any;
  if (ch === 'WhatsApp') return <MessageCircle {...p} />;
  if (ch === 'SMS') return <MessageSquare {...p} />;
  if (ch === '1913' || ch === 'Call') return <Phone {...p} />;
  if (ch === 'X') return <AtSign {...p} />;
  if (ch === 'App') return <Smartphone {...p} />;
  if (ch === 'Sheet') return <FileSpreadsheet {...p} />;
  if (ch === 'Web') return <Globe {...p} />;
  return <Radio {...p} />;
}
export function TeamIcon({ type, size = 16 }: { type: string; size?: number }) {
  const p = { size, 'aria-hidden': true } as any;
  if (type === 'boat') return <Sailboat {...p} />;
  if (type === 'tractor') return <Tractor {...p} />;
  if (type === 'ambulance') return <Ambulance {...p} />;
  return <Footprints {...p} />;
}

export function Stack({ c, height = 8 }: { c: { total: number; safe: number; rescued: number; need: number; unreached: number; silent: number; unknown: number }; height?: number }) {
  const w = (v: number) => `${c.total ? (v / c.total) * 100 : 0}%`;
  return (
    <div className="stack" style={{ height }} role="img" aria-label={`${c.safe} safe, ${c.rescued} rescued, ${c.need} need help, ${c.unreached + c.silent + c.unknown} not reached`}>
      <i className="st-safe" style={{ width: w(c.safe) }} /><i className="st-res" style={{ width: w(c.rescued) }} /><i className="st-need" style={{ width: w(c.need) }} />
      <i className="st-silent" style={{ width: w(c.silent) }} />
    </div>
  );
}

export const fmt = (n: number) => n.toLocaleString('en-IN');
export const ago = (min: number) => (min < 1 ? 'just now' : min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`);
