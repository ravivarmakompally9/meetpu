/** Rule-based triage. The full build puts an LLM in front of these rules and keeps them as the fallback. */
export const RX: Record<string, RegExp> = {
  labour: /\blabou?r\b|delivery pain|prasav|பிரசவ/i,
  pregnant: /pregnan|\blabou?r\b|delivery pain|prasav|பிரசவ|கர்ப்ப/i,
  oxygen: /oxygen|ventilator|ஆக்சிஜன்|ஆக்ஸிஜன்/i,
  dialysis: /dialysis|டயாலிசிஸ்/i,
  injury: /injur|bleeding|unconscious|fainted|மயக்க|காயம்/i,
  emerg: /medical emergency|heart attack|chest pain|breathless|seizure|snake ?bite|insulin|மாரடைப்பு|மூச்சு/i,
  elderly: /\belders?\b|elderly|old (man|woman|couple|people|lady)|\baged\b|grand(ma|pa|mother|father)|paati|thatha|\bparents\b|வயதான|முதியவர்|பாட்டி|தாத்தா/i,
  infant: /\bbab(y|ies)\b|infant|newborn|kuzhandhai|குழந்தை|\bkids?\b|children|\bchild\b/i,
  bedridden: /bed ?ridden|wheelchair|disabled|paralys|படுத்த படுக்கை/i,
  trapped: /trapped|\bstuck\b|marooned|terrace|rooftop|on the roof|மாட்டி|சிக்கி/i,
  noroad: /no road|road full|roads? (are )?flooded|ambulance (can'?t|cannot|not able)|vara mudiyala|cannot take|can'?t take|cut off|வழி இல்லை/i,
  rising: /rising|increasing|ஏறுது|அதிகரி/i,
  ground: /ground floor|single floor|independent house|கீழ் தளம்|தரை தளம்/i,
  waterin: /water (entered|inside)|வீட்டுக்குள்|உள்ளே தண்ணீர்/i,
  supplies: /drinking water|\bfood\b|\bmilk\b|medicines?|சாப்பாடு|உணவு|பால்|குடிநீர்/i,
  civic: /tree (fell|fallen|down)|fallen tree|power cut|no power|current illa|drainage|sewage|garbage|street ?light|pothole|மரம் விழு|மின்சாரம் இல்லை/i,
};
export const MED = ['labour', 'oxygen', 'dialysis', 'injury', 'emerg'];
export const VUL = ['elderly', 'infant', 'pregnant', 'bedridden'];
export const FT: Record<string, string> = {
  labour: 'In labour', pregnant: 'Pregnant', oxygen: 'Oxygen-dependent', dialysis: 'Needs dialysis', injury: 'Injured',
  emerg: 'Medical emergency', elderly: 'Elderly', infant: 'Infant or child', bedridden: 'Bedridden', trapped: 'Trapped',
  noroad: 'No road access', ground: 'Ground floor', rising: 'Water rising', urgent: 'Caller marked urgent',
};

export type Depth = 'knee' | 'waist' | 'chest' | null;
export type Category = 'medical' | 'rescue' | 'supplies' | 'patrol' | 'civic';

export function depthOf(t: string): Depth {
  if (/chest[- ]?(level|deep|high)|(up to|till|at) (my |our |the )?chest|neck|மார்பு அளவு|கழுத்து/i.test(t)) return 'chest';
  if (/waist|\bhip\b|இடுப்பு/i.test(t)) return 'waist';
  if (/knee|முழங்கால்/i.test(t)) return 'knee';
  return null;
}
export function peopleOf(t: string): number | null {
  let mx = 0;
  t.replace(/(\d+)\s*(people|persons|members|passengers|பேர்)/gi, (m, n) => { mx = Math.max(mx, +n); return m; });
  t.replace(/(\d+)\s+of us|we are (\d+)|(\d+)\s+in (?:the |our )?(?:family|house|home)/gi, (m, a, b, c) => { mx = Math.max(mx, +(a || b || c)); return m; });
  if (mx) return mx;
  let s = 0;
  t.replace(/(\d+)\s*(elders?|kids?|children|bab(?:y|ies)|adults?|ladies|men|women)/gi, (m, n) => { s += +n; return m; });
  if (s) return s;
  t.replace(/(\d+)\s*(families|houses)/gi, (m, n) => { s += 4 * +n; return m; });
  if (s) return s;
  if (/couple/i.test(t)) return 2 + (RX.infant.test(t) ? 1 : 0);
  return null;
}
export function triage(text: string) {
  const flags = new Set<string>();
  ['labour', 'pregnant', 'oxygen', 'dialysis', 'injury', 'emerg', 'elderly', 'infant', 'bedridden', 'trapped', 'noroad', 'rising', 'ground']
    .forEach(k => { if (RX[k].test(text)) flags.add(k); });
  const depth = depthOf(text);
  const med = MED.some(k => flags.has(k));
  const rescue = ['trapped', 'noroad', 'rising', 'ground'].some(k => flags.has(k)) || RX.waterin.test(text) || depth === 'waist' || depth === 'chest';
  const cat: Category = med ? 'medical' : rescue ? 'rescue' : RX.supplies.test(text) ? 'supplies' : RX.civic.test(text) ? 'civic' : 'rescue';
  const lang = /[஀-௿]/.test(text) ? 'Tamil' : /\b(la|ku|illa|vara|mudiyala|thanni)\b/i.test(text) ? 'Tanglish' : 'English';
  return { flags, depth, people: peopleOf(text), cat, lang };
}

export const DEPTH_RANK: Record<string, number> = { null: 0, knee: 2, waist: 3, chest: 4 };

export interface Scorable { flags: Set<string>; depth: Depth; people: number | null; t0: number; assignedAt: number | null; bump: number; cat: Category }

export function scoreParts(inc: Scorable, now: number): [number, string][] {
  const f = inc.flags, p: [number, string][] = [];
  const med = MED.filter(k => f.has(k));
  if (med.length) p.push([40, 'Life-threatening: ' + med.map(k => FT[k].toLowerCase()).join(', ')]);
  const vul = VUL.filter(k => f.has(k));
  if (vul.length) p.push([20, 'Vulnerable: ' + vul.map(k => FT[k].toLowerCase()).join(', ')]);
  const deep = inc.depth === 'waist' || inc.depth === 'chest';
  if (deep || f.has('rising')) p.push([15, [deep ? `${inc.depth}-deep water` : '', f.has('rising') ? 'water rising' : ''].filter(Boolean).join(', ')]);
  const acc = ['ground', 'trapped', 'noroad'].filter(k => f.has(k));
  if (acc.length) p.push([10, acc.map(k => FT[k].toLowerCase()).join(', ')]);
  if ((inc.people || 0) >= 5) p.push([5, `${inc.people} people`]);
  const end = inc.assignedAt != null ? inc.assignedAt : now;
  const h = Math.floor(Math.max(0, end - inc.t0) / 60);
  if (h > 0) p.push([Math.min(10, 2 * h), `Waiting ${h} h`]);
  if (inc.bump) p.push([inc.bump, inc.cat === 'patrol' ? 'Area patrol requested' : 'Raised by caller or officer']);
  return p;
}
export const scoreOf = (inc: Scorable, now: number) => Math.max(0, Math.min(100, scoreParts(inc, now).reduce((a, x) => a + x[0], 0)));
export type Severity = 'critical' | 'high' | 'medium' | 'low';
export const sevOf = (s: number): Severity => (s >= 70 ? 'critical' : s >= 45 ? 'high' : s >= 25 ? 'medium' : 'low');
export function needsText(inc: { flags: Set<string>; depth: Depth }): string {
  const b: string[] = [];
  ['labour', 'oxygen', 'dialysis', 'injury', 'emerg', 'pregnant', 'elderly', 'infant', 'bedridden', 'trapped', 'noroad', 'ground', 'rising']
    .forEach(k => { if (inc.flags.has(k) && !(k === 'pregnant' && inc.flags.has('labour'))) b.push(FT[k]); });
  if (inc.depth === 'waist' || inc.depth === 'chest') b.push(`${inc.depth[0].toUpperCase()}${inc.depth.slice(1)}-deep water`);
  return b.slice(0, 4).join(' · ') || 'Needs review';
}

/* ---------- duplicate matching helpers ---------- */
const GENERIC = /^(street|road|nagar|main|cross|colony|\d+(st|nd|rd|th)?)$/;
const STOP = new Set(['the', 'and', 'our', 'near', 'with', 'have', 'has', 'for', 'water', 'level', 'house', 'home', 'floor', 'ground', 'please', 'help', 'family', 'people', 'pls', 'incl', 'are', 'from', 'that', 'this', 'there', 'your', 'into', 'stuck', 'my', 'we']);
/** Street and landmark words from an informal address, normalised across English and Tamil. */
export function locTokens(text: string, zoneWords: Set<string>): Set<string> {
  const s = text.toLowerCase().replace(/(\d+)வது/g, ' $1rd ').replace(/தெரு/g, ' street ').replace(/விஜயநகர்/g, ' vijayanagar ').replace(/சாலை/g, ' road ')
    .replace(/\bst\b\.?/g, ' street ').replace(/\brd\b\.?/g, ' road ').replace(/[^a-z0-9\u0B80-\u0BFF\s]/g, ' ');
  const w = s.split(/\s+/).filter(Boolean), out = new Set<string>();
  w.forEach((x, i) => {
    if (['street', 'road', 'nagar', 'colony', 'cross', 'main'].includes(x)) {
      for (let k = Math.max(0, i - 2); k <= i; k++) { const y = w[k]; if (y.length >= 3 && !STOP.has(y) && !zoneWords.has(y)) out.add(y); }
    }
    if (x.length >= 7 && /nagar$|puram$|pet$|pakkam$/.test(x) && !zoneWords.has(x)) out.add(x);
  });
  return out;
}
export function strongOverlap(a: Set<string>, b: Set<string>) {
  const shared = [...a].filter(x => b.has(x));
  return shared.length >= 2 && shared.some(x => !GENERIC.test(x));
}
/** A stable sender id: phone number or social handle. Call logs and forms have none. */
export function senderId(from: string): string | null {
  const ph = from.match(/(\d{5})\s?x(\d{4})/); if (ph) return ph[1] + ph[2];
  const h = from.match(/@[\w.]+/); return h ? h[0].toLowerCase() : null;
}
