// Small inline SVGs for map markers (DOM, outside React). Stroke icons in the same style as lucide.
const s = (d: string) => `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
export const TEAM_SVG: Record<string, string> = {
  boat: s('<path d="M2 18c1.5 1.3 3 2 4.5 2s3-.7 4.5-2c1.5 1.3 3 2 4.5 2s3-.7 4.5-2"/><path d="M4 14l1-5h14l1 5"/><path d="M12 4v5"/>'),
  tractor: s('<circle cx="7" cy="16" r="3"/><circle cx="18" cy="17" r="2"/><path d="M4 13V8h7l2 5h6v3"/><path d="M9 8V5"/>'),
  ambulance: s('<path d="M3 7h11v9H3z"/><path d="M14 10h4l3 3v3h-7"/><circle cx="7" cy="17" r="1.6"/><circle cx="17" cy="17" r="1.6"/><path d="M8.5 9.5v4M6.5 11.5h4"/>'),
  foot: s('<circle cx="12" cy="4.5" r="2"/><path d="M10 21l1.5-6-2.5-2 1-4h4l2 4h3"/><path d="M13 15l2 6"/>'),
};

// Icons for the "person asking for help" pins. Bigger stroke so they read at a glance.
const p = (d: string, w = 16) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
export const PIN_SVG: Record<string, string> = {
  rescue: p('<circle cx="9" cy="7" r="3.2"/><path d="M3 20v-1.5A4.5 4.5 0 0 1 7.5 14h3a4.5 4.5 0 0 1 4.5 4.5V20"/><path d="M16 4.3a3.2 3.2 0 0 1 0 5.4"/><path d="M21 20v-1.5a4.5 4.5 0 0 0-3-4.2"/>'),
  medical: p('<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>'),
  supplies: p('<path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>'),
  patrol: p('<circle cx="11" cy="11" r="6.5"/><path d="M20.5 20.5l-4.8-4.8"/>'),
  done: p('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 18),
};
