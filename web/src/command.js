// Builds the Command Centre's action cards and freshness checks from the same JSON files the rest
// of the site uses. Every card keeps the numbers and links it was built from, so nothing is invented.

const HOUR = 3600e3;
const DAY = 24 * HOUR;

export const ageHours = (iso, now = Date.now()) => (iso ? (now - Date.parse(iso)) / HOUR : Infinity);

/** fresh / stale / old for a source, given the hours after which it counts as delayed and out of date. */
export const freshness = (iso, delayedAfter, oldAfter, now = Date.now()) => {
  const h = ageHours(iso, now);
  return h <= delayedAfter ? 'fresh' : h <= oldAfter ? 'stale' : 'old';
};

export function lastPolice(incidents) {
  let best = null;
  for (const i of incidents) if (i.origin === 'police' && (!best || i.ts > best)) best = i.ts;
  return best;
}

const tally = (xs) => {
  const m = new Map();
  for (const x of xs) m.set(x, (m.get(x) || 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]);
};

/** Categories whose last-24h count is well above their average day over the 6 days before. */
export function surges(incidents, now = Date.now()) {
  const recent = new Map();
  const before = new Map();
  for (const i of incidents) {
    const age = now - Date.parse(i.ts);
    if (age < DAY) recent.set(i.category, (recent.get(i.category) || 0) + 1);
    else if (age < 7 * DAY) before.set(i.category, (before.get(i.category) || 0) + 1);
  }
  const out = [];
  for (const [category, n] of recent) {
    const base = (before.get(category) || 0) / 6;
    if (n >= 6 && n >= 1.5 * Math.max(base, 1)) out.push({ category, recent: n, base: Math.round(base * 10) / 10 });
  }
  return out.sort((a, b) => b.recent / Math.max(b.base, 1) - a.recent / Math.max(a.base, 1));
}

/** Reports in the last 7 days that match a protection plan's crime types. */
export function planStats(plan, incidents, now = Date.now()) {
  // A plan with `words` only counts reports whose headline names that group (an older person, a child, a station);
  // the rest count every report of the plan's crime types.
  const list = incidents.filter((i) => now - Date.parse(i.ts) < 7 * DAY && plan.cats.includes(i.category)
    && (!plan.words || plan.words.test(i.title || '')));
  return {
    count: list.length,
    places: tally(list.map((i) => i.place.split(',')[0])).slice(0, 3),
    cats: tally(list.map((i) => i.category)),
    examples: list.filter((i) => i.url && i.title).slice(0, 3),
  };
}

const URGENCY = { high: 100, elevated: 60, normal: 20 };

/**
 * Cards, most urgent first. kind: forecast | scam | spike | surge.
 * Each card: { id, kind, level, title args, why[], category, scam?, sources[], score }
 */
export function buildCards({ prevent, incidents, now = Date.now() }) {
  const cards = [];
  for (const f of (prevent?.forecast || []).filter((r) => r.level !== 'normal').slice(0, 6)) {
    const cutoff = now - 7 * DAY;
    const src = incidents
      .filter((i) => i.url && i.title && i.state === f.state && f.name.startsWith(i.place.split(',')[0]) && Date.parse(i.ts) > cutoff)
      .slice(0, 3);
    cards.push({
      id: `f-${f.name}`, kind: 'forecast', level: f.level, place: f.name.split(',')[0], state: f.state,
      lat: f.lat, lon: f.lon, category: f.top_category, n: f.reports_7d, cats: f.categories, reasons: f.reasons,
      sources: src, score: URGENCY[f.level] + f.reports_7d / 10,
    });
  }
  for (const s of (prevent?.scams || []).filter((r) => r.this_week > 0).slice(0, 4)) {
    const level = s.trend === 'up' || s.trend === 'new' ? 'elevated' : 'normal';
    cards.push({
      id: `s-${s.type}`, kind: 'scam', level, scam: s.type, category: 'Cyber Crime', n: s.this_week, last: s.last_week,
      trend: s.trend, sources: (s.examples || []).slice(0, 3), score: URGENCY[level] + s.this_week * 2,
    });
  }
  for (const sp of prevent?.spikes || []) {
    cards.push({
      id: `sp-${sp.state}`, kind: 'spike', level: 'high', state: sp.state, place: sp.state, n: sp.recent,
      base: Math.round(sp.base), p: sp.p, category: 'Default', sources: [], score: 90 + sp.recent / 5,
    });
  }
  for (const su of surges(incidents, now).slice(0, 2)) {
    cards.push({
      id: `su-${su.category}`, kind: 'surge', level: 'elevated', category: su.category, n: su.recent, base: su.base,
      sources: incidents.filter((i) => i.category === su.category && i.url && i.title && now - Date.parse(i.ts) < DAY).slice(0, 3),
      score: 70 + su.recent / Math.max(su.base, 1),
    });
  }
  // Most urgent first, but mixed by kind so the first screen shows forecasts, scams and rises side by side.
  const byKind = new Map();
  for (const c of cards.sort((a, b) => b.score - a.score)) {
    if (!byKind.has(c.kind)) byKind.set(c.kind, []);
    byKind.get(c.kind).push(c);
  }
  const queues = [...byKind.values()];
  const out = [];
  while (queues.some((q) => q.length)) for (const q of queues) if (q.length) out.push(q.shift());
  return out;
}

/** Simple equirectangular projection for India, corrected for latitude so the shape is not stretched. */
export function projector(width, height, bounds = [68, 6.5, 97.5, 37.2]) {
  const [x0, y0, x1, y1] = bounds;
  const k = Math.cos((22 * Math.PI) / 180);
  const sx = width / ((x1 - x0) * k);
  const sy = height / (y1 - y0);
  const s = Math.min(sx, sy);
  const ox = (width - (x1 - x0) * k * s) / 2;
  const oy = (height - (y1 - y0) * s) / 2;
  return ([lon, lat]) => [ox + (lon - x0) * k * s, oy + (y1 - lat) * s];
}

export function geoPath(geometry, project) {
  const rings = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  let d = '';
  for (const poly of rings) {
    for (const ring of poly) {
      ring.forEach((pt, n) => {
        if (n % 2 && n !== ring.length - 1) return; // light simplification: every other vertex
        const [x, y] = project(pt);
        d += `${n ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
      });
      d += 'Z';
    }
  }
  return d;
}

const STATE_ALIAS = { 'Jammu And Kashmir': 'Jammu & Kashmir', 'Andaman And Nicobar Islands': 'Andaman & Nicobar' };
/** Incident state names written the way the state map spells them. */
export const normState = (s) => STATE_ALIAS[s] || s;

/** Per state: reports in the last 7 days, the 7 days before, and the crime mix. */
export function stateStats(incidents, now = Date.now()) {
  const out = new Map();
  for (const i of incidents) {
    if (!i.state) continue;
    const age = now - Date.parse(i.ts);
    if (age >= 14 * DAY || age < 0) continue;
    const k = normState(i.state);
    if (!out.has(k)) out.set(k, { state: k, n7: 0, prev7: 0, cats: new Map(), places: new Map() });
    const r = out.get(k);
    if (age < 7 * DAY) {
      r.n7 += 1;
      r.cats.set(i.category, (r.cats.get(i.category) || 0) + 1);
      const p = i.place.split(',')[0];
      if (p !== k) r.places.set(p, (r.places.get(p) || 0) + 1);
    } else r.prev7 += 1;
  }
  for (const r of out.values()) {
    r.cats = [...r.cats].sort((a, b) => b[1] - a[1]);
    r.places = [...r.places].sort((a, b) => b[1] - a[1]).slice(0, 3);
    r.change = r.prev7 ? (r.n7 - r.prev7) / r.prev7 : null;
    r.trend = r.n7 + r.prev7 < 6 ? 'few' : r.change > 0.2 ? 'up' : r.change < -0.2 ? 'down' : 'flat';
  }
  return out;
}

/** One word for the country today, from the same signals as the cards. */
export function overallLevel(prevent) {
  const f = prevent?.forecast || [];
  if ((prevent?.spikes || []).length || f.filter((r) => r.level === 'high').length >= 3) return 'high';
  if (f.some((r) => r.level !== 'normal')) return 'elevated';
  return 'normal';
}
