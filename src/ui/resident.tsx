import { useEffect, useState } from 'react';
import { Monitor } from 'lucide-react';
import App from '../App';
import { CitizenPanel } from './extras';
import { sim } from '../sim/engine';

/** Phones get the resident's side: ask for help, check on family. Laptops get the control room. */
const isPhone = () => window.matchMedia('(max-width: 760px)').matches;
const wantsDesk = () => { try { return sessionStorage.getItem('meetpu-desk') === '1'; } catch { return false; } };

export function Root() {
  const pick = () => (location.hash === '#sos' || (isPhone() && !wantsDesk() && location.hash !== '#room') ? 'resident' : 'room');
  const [view, setView] = useState<'resident' | 'room'>(pick);
  useEffect(() => {
    const upd = () => setView(pick());
    window.addEventListener('hashchange', upd); window.addEventListener('resize', upd);
    return () => { window.removeEventListener('hashchange', upd); window.removeEventListener('resize', upd); };
  }, []);
  return view === 'resident' ? <ResidentApp /> : <App />;
}

export function ResidentApp() {
  // there is no map on the phone page, so it keeps the simulated control room's clock running itself
  useEffect(() => {
    let last = performance.now(); sim.setPlaying(true);
    const iv = setInterval(() => { const n = performance.now(); sim.tick(Math.min(2, (n - last) / 1000)); last = n; }, 200);
    return () => clearInterval(iv);
  }, []);
  return (
    <div className="resident">
      <header className="res-head">
        <span className="logo" aria-hidden>M</span>
        <div><b>Meetpu</b><small>Flood help · Chennai</small></div>
        <button className="res-desk" onClick={() => { try { sessionStorage.setItem('meetpu-desk', '1'); } catch { /* ignore */ } location.hash = '#room'; }}>
          <Monitor size={14} aria-hidden /> Control room</button>
      </header>
      <p className="res-note">Prototype for K! Hacks 4.0. Messages here go to a simulated control room. <b>In a real emergency, call 112.</b></p>
      <CitizenPanel onClose={() => {}} onOpen={() => {}} />
    </div>
  );
}
