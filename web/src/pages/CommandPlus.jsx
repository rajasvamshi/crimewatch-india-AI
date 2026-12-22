// Command Centre add-ons: the plain-words briefing, "Check my area", the state map, quick search and the guided tour.
// Everything here reads the same JSON files as the rest of the page; nothing is made up.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useJson } from '../data.js';
import { projector, geoPath } from '../command.js';

export const PLUS = {
  en: {
    brief: 'Today in plain words', listen: 'Listen', stop: 'Stop',
    status: { high: 'Needs attention', elevated: 'Watch closely', normal: 'Calm' },
    status_s: { high: 'Several places are well above normal.', elevated: 'Some places are busier than usual.', normal: 'No place is far above normal.' },
    b1: (n, st, c, pct) => `${n.toLocaleString('en-IN')} crime reports came in over the last 24 hours, from ${st} states and UTs. The most common type was ${c} (${pct}%).`,
    b2: (p, n, c) => `${p} needs the most attention: ${n} reports in the last 7 days, mostly ${c}.`,
    b3: (s, n) => `The scam to watch this week is “${s}” (${n} reports). Never share an OTP, and call 1930 at once if you lose money.`,
    b4: {
      police: (p) => `Suggested for police: put extra patrols and awareness drives in ${p} this week.`,
      gov: (p) => `Suggested for government: check lighting, CCTV-free help points and staffing in ${p}.`,
      you: () => 'Suggested for you: tell older family members about the scam above. Save 112 and 1930 in your phone.',
    },
    area: 'Check my area', area_s: 'Pick a state to see what is happening there and what to do.',
    area_ph: 'Type a state, e.g. Delhi', all: 'All India', clear: 'Show all India',
    last7: 'reports in the last 7 days', vs: (n) => `${n} the week before`,
    trend: { up: 'Busier than last week', down: 'Calmer than last week', flat: 'About the same as last week', few: 'Too few reports to compare' },
    top: 'Most reported', hot: 'Places to watch', none_area: 'No reports from this state in the last 7 days.',
    filtering: (s) => `Showing cards for ${s}`,
    map: 'India map, last 7 days', map_s: 'Darker = more reports. Dots = places with a higher-risk forecast. Tap a state to check it.',
    legend_more: 'more reports', legend_less: 'fewer',
    what_colours: 'What do the colours mean?',
    colours: ['Red (High): far more reports than usual for that place. Act today.', 'Amber (Elevated): more than usual. Keep an eye on it.', 'Blue (Normal): about the usual level.'],
    chips: { all: 'All', forecast: 'Forecasts', scam: 'Scams', rise: 'Unusual rises' },
    search: 'Search', search_ph: 'Search a state, place, plan or page…', s_state: 'State', s_place: 'Place', s_plan: 'Plan', s_page: 'Page', no_hits: 'Nothing found',
    tour: 'How to read this page', tour_q: 'New here? Take a 30-second tour.', tour_go: 'Start tour', tour_no: 'Not now', skip: 'Skip', done: 'Done', step: (a, b) => `${a} of ${b}`,
    steps: [
      ['Who are you?', 'Pick Police, Government or Citizen. Every card then tells you what you can do today.'],
      ['Today in plain words', 'A short summary of the whole country. Press Listen to hear it read aloud.'],
      ['Can you trust it?', 'Each source shows how old its data is. Green is fresh, amber is delayed.'],
      ['Stories', 'Tap a circle for a quick story about a group at risk or a place to watch.'],
      ['Check your area', 'Type or tap your state to see its numbers, its trend and what to do.'],
      ['Action cards', 'Each card says what is rising, why, and three things to do. Tap Call to reach the right helpline.'],
    ],
  },
  hi: {
    brief: 'आज की स्थिति, आसान शब्दों में', listen: 'सुनें', stop: 'रोकें',
    status: { high: 'ध्यान ज़रूरी', elevated: 'नज़र रखें', normal: 'शांत' },
    status_s: { high: 'कई जगहों पर रिपोर्ट सामान्य से बहुत ज़्यादा हैं।', elevated: 'कुछ जगहों पर सामान्य से ज़्यादा रिपोर्ट हैं।', normal: 'कोई जगह सामान्य से बहुत ऊपर नहीं है।' },
    b1: (n, st, c, pct) => `पिछले 24 घंटों में ${st} राज्यों और केंद्रशासित प्रदेशों से ${n.toLocaleString('en-IN')} अपराध रिपोर्ट आईं। सबसे आम प्रकार ${c} (${pct}%) रहा।`,
    b2: (p, n, c) => `${p} पर सबसे ज़्यादा ध्यान चाहिए: पिछले 7 दिनों में ${n} रिपोर्ट, ज़्यादातर ${c}।`,
    b3: (s, n) => `इस हफ़्ते “${s}” ठगी से सावधान रहें (${n} रिपोर्ट)। OTP कभी न बताएँ, पैसे जाने पर तुरंत 1930 पर कॉल करें।`,
    b4: {
      police: (p) => `पुलिस के लिए सुझाव: इस हफ़्ते ${p} में गश्त और जागरूकता अभियान बढ़ाएँ।`,
      gov: (p) => `सरकार के लिए सुझाव: ${p} में रोशनी, सहायता केंद्र और स्टाफ़ की जाँच करें।`,
      you: () => 'आपके लिए सुझाव: घर के बुज़ुर्गों को ऊपर वाली ठगी के बारे में बताएँ। 112 और 1930 फ़ोन में सेव करें।',
    },
    area: 'मेरा इलाका देखें', area_s: 'राज्य चुनें और देखें वहाँ क्या हो रहा है और क्या करें।',
    area_ph: 'राज्य लिखें, जैसे Delhi', all: 'पूरा भारत', clear: 'पूरा भारत दिखाएँ',
    last7: 'रिपोर्ट, पिछले 7 दिन', vs: (n) => `उससे पहले के हफ़्ते में ${n}`,
    trend: { up: 'पिछले हफ़्ते से ज़्यादा', down: 'पिछले हफ़्ते से कम', flat: 'पिछले हफ़्ते जितना', few: 'तुलना के लिए रिपोर्ट कम हैं' },
    top: 'सबसे ज़्यादा', hot: 'नज़र रखने वाली जगहें', none_area: 'पिछले 7 दिनों में इस राज्य से कोई रिपोर्ट नहीं।',
    filtering: (s) => `${s} के कार्ड दिखाए जा रहे हैं`,
    map: 'भारत का नक्शा, पिछले 7 दिन', map_s: 'गहरा रंग = ज़्यादा रिपोर्ट। बिंदु = ज़्यादा जोखिम वाली जगहें। राज्य पर टैप करें।',
    legend_more: 'ज़्यादा रिपोर्ट', legend_less: 'कम',
    what_colours: 'रंगों का मतलब क्या है?',
    colours: ['लाल (ऊँचा): उस जगह के लिए सामान्य से बहुत ज़्यादा रिपोर्ट। आज कदम उठाएँ।', 'पीला (बढ़ा हुआ): सामान्य से ज़्यादा। नज़र रखें।', 'नीला (सामान्य): लगभग सामान्य स्तर।'],
    chips: { all: 'सभी', forecast: 'पूर्वानुमान', scam: 'ठगी', rise: 'असामान्य बढ़त' },
    search: 'खोजें', search_ph: 'राज्य, जगह, योजना या पेज खोजें…', s_state: 'राज्य', s_place: 'जगह', s_plan: 'योजना', s_page: 'पेज', no_hits: 'कुछ नहीं मिला',
    tour: 'यह पेज कैसे पढ़ें', tour_q: 'पहली बार? 30 सेकंड का टूर लें।', tour_go: 'टूर शुरू करें', tour_no: 'अभी नहीं', skip: 'छोड़ें', done: 'हो गया', step: (a, b) => `${b} में से ${a}`,
    steps: [
      ['आप कौन हैं?', 'पुलिस, सरकार या नागरिक चुनें। हर कार्ड बताएगा कि आप आज क्या कर सकते हैं।'],
      ['आसान शब्दों में आज', 'पूरे देश का छोटा सार। सुनने के लिए "सुनें" दबाएँ।'],
      ['क्या डेटा भरोसेमंद है?', 'हर स्रोत बताता है कि डेटा कितना पुराना है। हरा = ताज़ा, पीला = देर से।'],
      ['स्टोरी', 'किसी जोखिम वाले समूह या जगह की छोटी स्टोरी के लिए गोले पर टैप करें।'],
      ['अपना इलाका देखें', 'अपना राज्य लिखें या टैप करें: आँकड़े, रुझान और क्या करें।'],
      ['एक्शन कार्ड', 'हर कार्ड बताता है क्या बढ़ रहा है, क्यों, और तीन कदम। सही हेल्पलाइन के लिए "कॉल" दबाएँ।'],
    ],
  },
};

const LEVEL = { high: '#e5484d', elevated: '#e3a23b', normal: '#6f9fd8' };

/* ---------------- briefing ---------------- */
export function Briefing({ p, lang, level, lines }) {
  const [speaking, setSpeaking] = useState(false);
  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;
  useEffect(() => () => canSpeak && window.speechSynthesis.cancel(), [canSpeak]);
  const speak = () => {
    if (!canSpeak) return;
    const syn = window.speechSynthesis;
    if (speaking) { syn.cancel(); setSpeaking(false); return; }
    const u = new SpeechSynthesisUtterance([p.status[level], ...lines].join('. '));
    u.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
    u.rate = 0.98;
    u.onend = () => setSpeaking(false);
    u.onerror = () => setSpeaking(false);
    syn.cancel(); syn.speak(u); setSpeaking(true);
  };
  return (
    <section className={`brief lv-${level}`} data-tour="brief" aria-labelledby="brief-h">
      <div className="brief-status">
        <span className="brief-k" id="brief-h">{p.brief}</span>
        <b>{p.status[level]}</b>
        <small>{p.status_s[level]}</small>
        {canSpeak && (
          <button className={`listen${speaking ? ' on' : ''}`} onClick={speak} aria-pressed={speaking}>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
              {speaking ? <path d="M7 6h3v12H7zM14 6h3v12h-3z" /> : <path d="M4 9v6h4l5 4V5L8 9H4zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" />}
            </svg>
            {speaking ? p.stop : p.listen}
            {speaking && <span className="eq" aria-hidden="true"><i /><i /><i /></span>}
          </button>)}
      </div>
      <ol className="brief-lines">{lines.map((l, n) => <li key={n} style={{ '--d': `${n * 90}ms` }}>{l}</li>)}</ol>
    </section>
  );
}

/* ---------------- check my area ---------------- */
export function AreaCheck({ p, lang, cat, stats, area, setArea, forecast, states }) {
  const [q, setQ] = useState(area || '');
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  useEffect(() => setQ(area || ''), [area]);
  const hits = useMemo(() => {
    const t = q.trim().toLowerCase();
    return states.filter((s) => !t || s.toLowerCase().includes(t) || (t.length > 1 && s.toLowerCase().split(/\s|&/).some((w) => w.startsWith(t)))).slice(0, 8);
  }, [q, states]);
  const r = area ? stats.get(area) : null;
  // skip police-unit names ("Anti-Robbery Cell, Crime Branch") that police releases sometimes give as the place
  const hot = area ? (forecast || []).filter((f) => (f.state === area || f.state?.replace(' And ', ' & ') === area) && !/\b(cell|branch|unit|squad)\b/i.test(f.name)).slice(0, 3) : [];
  const pick = (s) => { setArea(s); setOpen(false); };
  const max = r?.cats?.[0]?.[1] || 1;
  return (
    <section className="cpanel area" data-tour="area" aria-labelledby="area-h">
      <h3 id="area-h">{p.area}</h3>
      <p className="cap">{p.area_s}</p>
      <div className="combo" role="combobox" aria-expanded={open} aria-haspopup="listbox" aria-owns="area-list">
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></svg>
        <input value={q} placeholder={p.area_ph} aria-label={p.area} aria-autocomplete="list" aria-controls="area-list"
          onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 120)}
          onChange={(e) => { setQ(e.target.value); setOpen(true); setHi(0); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(hits.length - 1, h + 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
            else if (e.key === 'Enter' && hits[hi]) pick(hits[hi]);
            else if (e.key === 'Escape') setOpen(false);
          }} />
        {area && <button className="x" onClick={() => { setArea(null); setQ(''); }} aria-label={p.clear}>×</button>}
        {open && hits.length > 0 && (
          <ul id="area-list" role="listbox">
            {hits.map((s, n) => (
              <li key={s} role="option" aria-selected={n === hi} onMouseDown={() => pick(s)} onMouseEnter={() => setHi(n)}>
                <span>{s}</span><small className="mono">{stats.get(s)?.n7 ?? 0}</small>
              </li>))}
          </ul>)}
      </div>
      {area && (r && r.n7 ? (
        <div className="area-res" key={area}>
          <div className="area-big">
            <b className="mono">{r.n7}</b>
            <span>{p.last7}<br /><small>{p.vs(r.prev7)}</small></span>
            <em className={`tr tr-${r.trend}`}>
              {r.trend === 'up' ? '▲' : r.trend === 'down' ? '▼' : '•'} {p.trend[r.trend]}
              {r.change != null && r.trend !== 'few' && <span className="mono"> {r.change > 0 ? '+' : ''}{Math.round(r.change * 100)}%</span>}
            </em>
          </div>
          <h4>{p.top}</h4>
          <ul className="area-bars">{r.cats.slice(0, 4).map(([k, v]) => (
            <li key={k}><span>{cat(k)}</span><i style={{ '--w': `${(v / max) * 100}%` }} /><b className="mono">{v}</b></li>))}</ul>
          {(hot.length > 0 || r.places.length > 0) && (<>
            <h4>{p.hot}</h4>
            <div className="area-tags">
              {hot.map((f) => <span key={f.name} className={`tag lv-${f.level}`}>{f.name.split(',')[0]} · {f.reports_7d}</span>)}
              {!hot.length && r.places.map(([k, v]) => <span key={k} className="tag">{k} · {v}</span>)}
            </div>
          </>)}
        </div>
      ) : <p className="cap">{p.none_area}</p>)}
    </section>
  );
}

/* ---------------- state map (choropleth + forecast dots) ---------------- */
export function StateMap({ p, s, cat, stats, forecast, area, setArea, onPickPlace }) {
  const [geo] = useJson('india_states.geojson');
  const W = 420, H = 470;
  const project = useMemo(() => projector(W, H), []);
  const paths = useMemo(() => (geo ? geo.features.map((f) => ({ name: f.properties.name, d: geoPath(f.geometry, project) })) : []), [geo, project]);
  const max = Math.max(1, ...[...stats.values()].map((r) => r.n7));
  const dots = (forecast || []).filter((d) => d.level !== 'normal' && !/\b(cell|branch|unit|squad)\b/i.test(d.name)).slice(0, 12);
  const dmax = Math.max(1, ...dots.map((d) => d.reports_7d));
  const [tip, setTip] = useState(null);
  const wrap = useRef(null);
  const move = (e, data) => {
    const b = wrap.current.getBoundingClientRect();
    setTip({ ...data, x: e.clientX - b.left, y: e.clientY - b.top, w: b.width });
  };
  // sqrt scale so a few very busy states don't wash out the rest
  const shade = (n) => (n ? 0.1 + 0.75 * Math.sqrt(n / max) : 0.03);
  return (
    <section className="cpanel cmd-map" data-tour="map">
      <h3>{p.map}</h3>
      <p className="cap">{p.map_s}</p>
      <div className="map-wrap" ref={wrap} onMouseLeave={() => setTip(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={p.map}>
          <g className="states">{paths.map((st) => {
            const r = stats.get(st.name);
            return (
              <path key={st.name} d={st.d} className={area === st.name ? 'sel' : area ? 'dim' : ''}
                style={{ '--shade': shade(r?.n7 || 0) }} tabIndex={0} role="button" aria-label={`${st.name}: ${r?.n7 || 0}`}
                onClick={() => setArea(area === st.name ? null : st.name)}
                onKeyDown={(e) => e.key === 'Enter' && setArea(area === st.name ? null : st.name)}
                onMouseMove={(e) => move(e, { t: st.name, n: r?.n7 || 0, c: r?.cats?.[0]?.[0], tr: r?.trend })} />);
          })}</g>
          <g>{dots.map((d) => {
            const [x, y] = project([d.lon, d.lat]);
            const rr = 3 + 7 * Math.sqrt(d.reports_7d / dmax);
            return (
              <g key={d.name} className={`dot lv-${d.level}`} transform={`translate(${x},${y})`} tabIndex={0} role="button"
                aria-label={`${d.name}: ${d.reports_7d}`} onClick={() => onPickPlace(d)} onKeyDown={(e) => e.key === 'Enter' && onPickPlace(d)}
                onMouseMove={(e) => { e.stopPropagation(); move(e, { t: d.name.split(',')[0], n: d.reports_7d, c: d.top_category, lv: d.level }); }}>
                {d.level === 'high' && <circle className="pulse" r={rr} fill="none" stroke={LEVEL[d.level]} />}
                <circle r={rr} fill={LEVEL[d.level]} stroke="#0e1115" strokeWidth="1.2" />
              </g>);
          })}</g>
        </svg>
        {tip && (
          <div className="map-tip" style={{ left: Math.min(tip.w - 190, tip.x + 14), top: tip.y + 14 }}>
            <b>{tip.t}</b>
            <span><span className="mono">{tip.n}</span> {p.last7}</span>
            {tip.c && <span className="dim">{p.top}: {cat(tip.c)}</span>}
            {tip.tr && tip.tr !== 'few' && <span className={`tr tr-${tip.tr}`}>{p.trend[tip.tr]}</span>}
            {tip.lv && <span className={`lvl lv-${tip.lv}`}>{s[`level_${tip.lv}`]}</span>}
          </div>)}
      </div>
      <div className="ramp"><span>{p.legend_less}</span><i /><span>{p.legend_more}</span></div>
      <details className="colours">
        <summary>{p.what_colours}</summary>
        <ul>{p.colours.map((c, n) => <li key={c}><i style={{ background: Object.values(LEVEL)[n] }} />{c}</li>)}</ul>
      </details>
    </section>
  );
}

/* ---------------- quick search (Ctrl+K) ---------------- */
export function Palette({ p, open, setOpen, items }) {
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const input = useRef(null);
  useEffect(() => {
    const on = (e) => {
      if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !/input|textarea/i.test(e.target.tagName))) { e.preventDefault(); setOpen(true); }
      else if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [setOpen]);
  useEffect(() => { if (open) { setQ(''); setHi(0); setTimeout(() => input.current?.focus(), 10); } }, [open]);
  const hits = useMemo(() => {
    const t = q.trim().toLowerCase();
    const list = t ? items.filter((i) => i.label.toLowerCase().includes(t) || i.sub?.toLowerCase().includes(t)) : items.filter((i) => i.top);
    return list.slice(0, 9);
  }, [q, items]);
  if (!open) return null;
  const run = (i) => { setOpen(false); i.run(); };
  return (
    <div className="pal-back" onMouseDown={() => setOpen(false)}>
      <div className="pal" role="dialog" aria-modal="true" aria-label={p.search} onMouseDown={(e) => e.stopPropagation()}>
        <div className="pal-in">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></svg>
          <input ref={input} value={q} placeholder={p.search_ph} aria-label={p.search}
            onChange={(e) => { setQ(e.target.value); setHi(0); }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(hits.length - 1, h + 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
              else if (e.key === 'Enter' && hits[hi]) run(hits[hi]);
            }} />
          <kbd>Esc</kbd>
        </div>
        <ul role="listbox">
          {hits.length === 0 && <li className="empty">{p.no_hits}</li>}
          {hits.map((i, n) => (
            <li key={i.key} role="option" aria-selected={n === hi} onMouseEnter={() => setHi(n)} onClick={() => run(i)}>
              <span className="k">{i.kind}</span><b>{i.label}</b>{i.sub && <small>{i.sub}</small>}<span className="go" aria-hidden="true">↵</span>
            </li>))}
        </ul>
      </div>
    </div>
  );
}

/* ---------------- guided tour ---------------- */
const TOUR_KEYS = ['role', 'brief', 'trust', 'stories', 'area', 'feed'];

export function Tour({ p, on, setOn }) {
  const [n, setN] = useState(0);
  const [box, setBox] = useState(null);
  useEffect(() => { if (on) setN(0); }, [on]);
  useLayoutEffect(() => {
    if (!on) return undefined;
    const el = document.querySelector(`[data-tour="${TOUR_KEYS[n]}"]`);
    if (!el) return undefined;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const place = () => { const r = el.getBoundingClientRect(); setBox({ x: r.left - 8, y: r.top - 8, w: r.width + 16, h: Math.min(r.height + 16, window.innerHeight * 0.6) }); };
    place();
    const id = setInterval(place, 120);
    const stop = setTimeout(() => clearInterval(id), 900);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, { passive: true });
    return () => { clearInterval(id); clearTimeout(stop); window.removeEventListener('resize', place); window.removeEventListener('scroll', place); };
  }, [on, n]);
  useEffect(() => {
    if (!on) return undefined;
    const k = (e) => { if (e.key === 'Escape') setOn(false); if (e.key === 'ArrowRight') setN((x) => Math.min(TOUR_KEYS.length - 1, x + 1)); if (e.key === 'ArrowLeft') setN((x) => Math.max(0, x - 1)); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [on, setOn]);
  if (!on || !box) return null;
  const [h, body] = p.steps[n];
  const last = n === TOUR_KEYS.length - 1;
  const below = box.y + box.h + 190 < window.innerHeight;
  const cardTop = below ? box.y + box.h + 12 : Math.max(12, box.y - 180);
  const cardLeft = Math.max(12, Math.min(window.innerWidth - 352, box.x));
  return (
    <div className="tour" role="dialog" aria-modal="true" aria-label={p.tour}>
      <div className="tour-hole" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />
      <div className="tour-card" style={{ top: cardTop, left: cardLeft }}>
        <small className="mono">{p.step(n + 1, TOUR_KEYS.length)}</small>
        <h4>{h}</h4>
        <p>{body}</p>
        <div className="tour-dots" aria-hidden="true">{TOUR_KEYS.map((k, i) => <i key={k} className={i === n ? 'on' : ''} />)}</div>
        <div className="tour-btns">
          <button className="ghost" onClick={() => setOn(false)}>{p.skip}</button>
          {n > 0 && <button className="ghost" onClick={() => setN(n - 1)}>←</button>}
          <button className="pri" onClick={() => (last ? setOn(false) : setN(n + 1))}>{last ? p.done : '→'}</button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- scroll reveal ---------------- */
export function useReveal(dep) {
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const els = document.querySelectorAll('.cmd .reveal:not(.in)');
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [dep]);
}
