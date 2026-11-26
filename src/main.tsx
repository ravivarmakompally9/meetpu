import { createRoot } from 'react-dom/client';
import { Root } from './ui/resident';
import { sim } from './sim/engine';
import './styles.css';

// Open on a realistic working state: Chennai, 20:30, mid-response, running.
sim.load('chennai');
sim.speed = 2;
sim.seek(150);
sim.setPlaying(true);
if (import.meta.env.DEV) (window as any).sim = sim; // handy for checking the demo from the console

createRoot(document.getElementById('root')!).render(<Root />);
