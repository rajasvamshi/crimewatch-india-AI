import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useJson, fmtIST, timeAgo } from '../data.js';
import { useLang, rgb, CATEGORY_HI } from '../i18n.js';
import { useCountUp, reducedMotion } from '../motion.js';
import { SCAMS, SCAM_HI, HELPLINES, playbook } from '../prevent-content.js';
import { PLANS, GOV_ACTIONS, CMD_STRINGS } from '../command-content.js';
import { buildCards, planStats, freshness, lastPolice, stateStats, overallLevel, normState } from '../command.js';
import { PLUS, Briefing, AreaCheck, StateMap, Palette, Tour, useReveal } from './CommandPlus.jsx';
import '../command.css';

const LEVEL = { high: '#e5484d', elevated: '#e3a23b', normal: '#6f9fd8' };

// Line icons (no emoji): one per protection plan and per card kind.
const PATHS = {
  elders: 'M12 4a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM6 21v-3a6 6 0 0 1 12 0v3M18 13l2 8',
  women: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z',
  children: 'M7 8h10l1 13H6zM9 8V6a3 3 0 0 1 6 0v2',
  visitors: 'M5 8h14v12H5zM9 8V5h6v3M8 20v1M16 20v1',
  money: 'M7 3h10v18H7zM11 18h2',
  forecast: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 5a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm0 3.5a.5.5 0 1 0 0 1 .5.5 0 0 0 0-1',
  scam: 'M7 3h10v18H7zM10 8l4 4m0-4l-4 4',
  spike: 'M4 18l5-6 4 3 7-9M15 6h5v5',
  surge: 'M5 20V12M10 20V8M15 20V11M20 20V4',
  place: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zm0-13.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5',
};
const Icon = ({ k, size = 24 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[k] || PATHS.place} /></svg>
);
const ROLES = ['police', 'gov', 'you'];
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};

function useNowIST() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  return now;
}

const Count = ({ to, dec = 0 }) => {
  const v = useCountUp(to);
  return <>{to == null ? '–' : v.toLocaleString('en-IN', { maximumFractionDigits: dec, minimumFractionDigits: dec })}</>;
};

/* ---------------- trust bar ---------------- */
function TrustBar({ meta, incidents, official, s, lang }) {
  const police = lastPolice(incidents);
  const natl = (official?.rows || []).filter((r) => r.level === 'national');
  const year = natl.length ? Math.max(...natl.map((r) => r.year)) : null;
  const items = [
    { k: 'official', label: s.t_official, src: 'NCRB', detail: year ? `Crime in India ${year} · ${s.latest_ed}` : '–', state: year ? 'fresh' : 'old' },
    { k: 'police', label: s.t_police, src: 'Delhi Police', detail: police ? timeAgo(police, lang) : '–', state: freshness(police, 48, 24 * 7) },
    { k: 'news', label: s.t_news, src: 'GDELT', detail: meta ? timeAgo(meta.generated_at, lang) : '–', state: freshness(meta?.generated_at, 8, 30) },
  ];
  return (
    <div className="cmd-trust" role="list" aria-label={s.trust}>
      <span className="cmd-trust-h">{s.trust}</span>
      {items.map((i) => (
        <span key={i.k} role="listitem" className={`tchip t-${i.k} st-${i.state}`} title={s[i.state]}>
          <i aria-hidden="true" />
          <b>{i.label}</b>
          <span>{i.src}</span>
          <em>{i.detail}</em>
          <span className="sr-only">{s[i.state]}</span>
        </span>))}
    </div>
  );
}

/* ---------------- stories ---------------- */
function Stories({ items, onOpen, s }) {
  return (
    <section className="cmd-stories" aria-label={s.stories}>
      {items.map((it, n) => (
        <button key={it.id} className={`story-ring lv-${it.level}`} onClick={() => onOpen(n)}>
          <span className="ring"><span className="face"><Icon k={it.iconKey} size={28} /></span></span>
          <span className="lbl">{it.label}</span>
          {it.badge != null && <span className="badge mono">{it.badge}</span>}
        </button>))}
    </section>
  );
}

function StoryViewer({ items, start, onClose, s, role, lang, cat }) {
  const [idx, setIdx] = useState(start);
  const [slide, setSlide] = useState(0);
  const [paused, setPaused] = useState(false);
  const item = items[idx];
  const slides = item?.slides || [];
  const closeRef = useRef(null);
  const next = useCallback(() => {
    if (slide < slides.length - 1) setSlide(slide + 1);
    else if (idx < items.length - 1) { setIdx(idx + 1); setSlide(0); } else onClose();
  }, [slide, slides.length, idx, items.length, onClose]);
  const prev = () => {
    if (slide > 0) setSlide(slide - 1);
    else if (idx > 0) { setIdx(idx - 1); setSlide(0); }
  };
  useEffect(() => { closeRef.current?.focus(); }, []);
  useEffect(() => {
    if (paused || reducedMotion()) return undefined;
    const id = setTimeout(next, 6500);
    return () => clearTimeout(id);
  }, [next, paused, idx, slide]);
  useEffect(() => {
    const on = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') next();
      if (e.key === 'ArrowLeft') prev();
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });
  if (!item) return null;
  const sl = slides[slide];
  return createPortal(
    <div className="sv-back" role="dialog" aria-modal="true" aria-label={item.label} onClick={onClose}>
      <div className={`sv lv-${item.level}`} onClick={(e) => e.stopPropagation()}
        onPointerDown={() => setPaused(true)} onPointerUp={() => setPaused(false)}>
        <div className="sv-bars">{slides.map((_, k) => (
          <span key={k}><i className={k < slide ? 'done' : k === slide ? (paused ? 'now paused' : 'now') : ''} key={`${idx}-${slide}`} /></span>))}</div>
        <header className="sv-head">
          <span className="ring sm"><span className="face"><Icon k={item.iconKey} size={18} /></span></span>
          <div><b>{item.label}</b><small>{item.sub}</small></div>
          <button ref={closeRef} className="sv-x" onClick={onClose} aria-label={s.close}>×</button>
        </header>
        <div className="sv-body" key={`${idx}-${slide}`}>
          {sl.kind === 'hero' && (<>
            <div className="sv-big mono">{sl.n}</div>
            <p className="sv-cap">{sl.cap}</p>
            {sl.places?.length > 0 && <p className="sv-places"><span>{s.where}</span> {sl.places.map(([p, c]) => <em key={p}>{p} <small>{c}</small></em>)}</p>}
          </>)}
          {sl.kind === 'bars' && (<>
            <h3>{sl.title}</h3>
            <ul className="sv-bars-list">{sl.rows.map(([name, c]) => (
              <li key={name}><span>{sl.fmt ? sl.fmt(name) : cat(name)}</span><i style={{ width: `${(c / sl.rows[0][1]) * 100}%`, background: rgb(name, 0.9) }} /><b className="mono">{c}</b></li>))}</ul>
            {!sl.rows.length && <p className="sv-cap">{s.quiet}</p>}
          </>)}
          {sl.kind === 'list' && (<>
            <h3>{sl.title}</h3>
            <ol className="sv-list">{sl.items.map((x) => <li key={x}>{x}</li>)}</ol>
          </>)}
          {sl.kind === 'call' && (<>
            <h3>{sl.title}</h3>
            <a className="sv-call" href={`tel:${sl.n}`}><span className="mono">{sl.n}</span><small>{sl.label}</small></a>
            <p className="sv-cap">{s.disclaimer}</p>
          </>)}
        </div>
        <button className="sv-tap l" onClick={prev} aria-label={s.prev} />
        <button className="sv-tap r" onClick={next} aria-label={s.next} />
        <footer className="sv-foot"><span className="mono">{role === 'you' ? s.r_you : role === 'gov' ? s.r_gov : s.r_police}</span><span>{lang === 'hi' ? 'टैप करें →' : 'Tap to continue →'}</span></footer>
      </div>
    </div>,
    document.body,
  );
}

/* ---------------- action card ---------------- */
// prevent.json writes its reasons in English; rebuild the two known shapes in Hindi.
const reasonHi = (r, cat) => {
  let m = r.match(/^(\d+) in the last 3 days/);
  if (m) return `पिछले 3 दिनों में ${m[1]} (अपराध अक्सर कुछ दिनों में पास में दोहराता है)`;
  m = r.match(/^mostly (.+) \((\d+) of (\d+)\)$/);
  if (m) {
    const c = Object.keys(CATEGORY_HI).find((k) => k.toLowerCase() === m[1].toLowerCase());
    return `ज़्यादातर ${c ? cat(c) : m[1]} (${m[3]} में से ${m[2]})`;
  }
  return r;
};

function ActionCard({ c, role, s, lang, cat, saved, onSave }) {
  const [shared, setShared] = useState(false);
  const L = lang === 'hi' ? 'hi' : 'en';
  const scamName = c.scam ? (lang === 'hi' ? SCAM_HI[c.scam] || c.scam : c.scam) : null;
  const title = c.kind === 'forecast' ? s.f_title(c.place)
    : c.kind === 'scam' ? s.s_title(scamName)
      : c.kind === 'spike' ? s.sp_title(c.state)
        : s.su_title(cat(c.category));
  const why = c.kind === 'forecast' ? [s.r7(c.n), ...(c.reasons || []).slice(1).map((r) => (lang === 'hi' ? reasonHi(r, cat) : r))]
    : c.kind === 'scam' ? [s.wk(c.n, c.last), SCAMS[c.scam]?.[L]?.how].filter(Boolean)
      : c.kind === 'spike' ? [s.sp_why(c.n, c.base), lang === 'hi' ? 'सांख्यिकीय जाँच (पॉइसन) में असामान्य' : `Statistically unusual (Poisson test, p ${c.p < 0.001 ? "< 0.001" : `= ${c.p}`})`]
        : [s.su_why(c.n, c.base)];
  const pb = playbook(c.category, lang);
  const actions = role === 'you' ? (c.kind === 'scam' ? [SCAMS[c.scam]?.[L]?.act, ...pb.you.slice(0, 2)] : pb.you)
    : role === 'gov' ? GOV_ACTIONS[c.kind][L]
      : pb.gov;
  const helpline = c.kind === 'scam' || ['Cyber Crime', 'Fraud'].includes(c.category) ? HELPLINES[1]
    : ['Sexual violence', 'Domestic Violence'].includes(c.category) ? HELPLINES[2]
      : c.category === 'Kidnapping' ? HELPLINES[3] : HELPLINES[0];
  const share = async () => {
    const url = `${window.location.origin}${window.location.pathname}#/command`;
    const text = `${title}. ${actions.filter(Boolean)[0] || ''}`;
    try {
      if (navigator.share) await navigator.share({ title: 'CrimeWatch India', text, url });
      else { await navigator.clipboard.writeText(`${text} ${url}`); setShared(true); setTimeout(() => setShared(false), 1800); }
    } catch { /* cancelled */ }
  };
  return (
    <article className={`acard lv-${c.level}`}>
      <header>
        <span className="av" aria-hidden="true"><Icon k={c.kind} size={20} /></span>
        <div className="who">
          <b>{c.place || (c.kind === 'scam' ? (lang === 'hi' ? 'भारत · ऑनलाइन' : 'India · online') : lang === 'hi' ? 'भारत' : 'India')}</b>
          <small>{s[`k_${c.kind}`]}{c.state && c.place !== c.state ? ` · ${c.state}` : ''}</small>
        </div>
        <span className={`lvl lv-${c.level}`}>{s[`level_${c.level}`]}</span>
      </header>
      <div className="acard-hero">
        <div className="metric"><span className="mono"><Count to={c.n} /></span><small>{c.kind === 'scam' ? (lang === 'hi' ? 'इस हफ़्ते' : 'this week') : c.kind === 'forecast' ? (lang === 'hi' ? '7 दिन' : 'in 7 days') : '24 h'}</small></div>
        <h3>{title}</h3>
        {c.cats && <div className="mix" aria-hidden="true">{c.cats.map(([k, v]) => <i key={k} style={{ flex: v, background: rgb(k, 0.95) }} title={`${cat(k)} ${v}`} />)}</div>}
        {c.cats && <p className="mix-l">{c.cats.slice(0, 3).map(([k, v]) => <span key={k}><i style={{ background: rgb(k) }} />{cat(k)} {v}</span>)}</p>}
      </div>
      <div className="acard-sec">
        <h4>{s.why}</h4>
        <ul className="why">{why.map((w) => <li key={w}>{w}</li>)}</ul>
      </div>
      <div className="acard-sec do">
        <h4>{s.todo} · <span>{s[`r_${role}`]}</span></h4>
        <ol>{actions.filter(Boolean).map((a) => <li key={a}>{a}</li>)}</ol>
      </div>
      {c.sources?.length > 0 && (
        <details className="acard-src">
          <summary>{s.sources} ({c.sources.length})</summary>
          <ul>{c.sources.map((x) => (
            <li key={x.url}><a href={x.url} target="_blank" rel="noopener noreferrer">{x.title}</a><small>{x.place?.split(',')[0]} · {fmtIST(x.ts)}</small></li>))}</ul>
        </details>)}
      <footer>
        <a className="call" href={`tel:${helpline.n}`}><span className="mono">{helpline.n}</span>{s.call}</a>
        <button onClick={share} className="ghost">{shared ? s.copied : s.share}</button>
        <button onClick={onSave} className={`ghost${saved ? ' on' : ''}`} aria-pressed={saved}>{saved ? s.saved : s.save}</button>
      </footer>
    </article>
  );
}

function Scorecard({ acc, s, lang }) {
  const ok = acc?.status === 'ok';
  return (
    <section className="cpanel">
      <h3>{s.score}</h3>
      {ok ? (<>
        {[[s.model, acc.model_hit, true], [s.baseline, acc.baseline_hit, false]].map(([k, v, m]) => (
          <div key={k} className="sc-row"><span>{k}</span><span className="sc-bar"><i className={m ? 'm' : ''} style={{ width: `${v * 100}%` }} /></span><b className="mono">{Math.round(v * 100)}%</b></div>))}
        <p className="cap">{acc.model_hit > acc.baseline_hit ? s.beats : s.loses} ({acc.checks?.length || 0} {lang === 'hi' ? 'जाँचें' : 'checks'})</p>
      </>) : <p className="cap">{s.score_build}</p>}
      <p className="cap dim">{s.score_s}</p>
    </section>
  );
}

/* ---------------- page ---------------- */
export default function Command({ go }) {
  const { lang, cat, t } = useLang();
  const s = CMD_STRINGS[lang === 'hi' ? 'hi' : 'en'];
  const L = lang === 'hi' ? 'hi' : 'en';
  const [inc] = useJson('incidents.json');
  const [pv] = useJson('prevent.json');
  const [sum] = useJson('summary.json');
  const [meta] = useJson('meta.json');
  const [official] = useJson('official.json');
  const now = useNowIST();
  const [role, setRole] = useState(() => store.get('cw-role', 'police'));
  const [saved, setSaved] = useState(() => new Set(store.get('cw-saved', [])));
  const [story, setStory] = useState(null);
  const [all, setAll] = useState(false);
  const [area, setArea] = useState(() => store.get('cw-area', null));
  const [chip, setChip] = useState('all');
  const [pal, setPal] = useState(false);
  const [tour, setTour] = useState(false);
  const [ask, setAsk] = useState(() => !store.get('cw-toured', false));
  const p = PLUS[L];
  useEffect(() => store.set('cw-role', role), [role]);
  useEffect(() => store.set('cw-area', area), [area]);
  const endAsk = (start) => { setAsk(false); store.set('cw-toured', true); if (start) setTour(true); };
  const incidents = inc?.incidents || [];
  // Time windows are measured from when the data was generated, the same clock prevent.json used.
  const dataNow = useMemo(() => (inc?.generated_at ? Date.parse(inc.generated_at) : Date.now()), [inc]);
  const cards = useMemo(() => buildCards({ prevent: pv, incidents, now: dataNow }), [pv, incidents, dataNow]);
  const scamWeek = (pv?.scams || []).reduce((a, r) => a + r.this_week, 0);
  const natl = (official?.rows || []).filter((r) => r.level === 'national' && r.crime_rate);
  const rate = natl.length ? natl.reduce((a, r) => (r.year > a.year ? r : a)) : null;
  const stats = useMemo(() => stateStats(incidents, dataNow), [incidents, dataNow]);
  const stateList = useMemo(() => [...stats.keys()].sort(), [stats]);
  const level = overallLevel(pv);

  // Plain-words briefing: built only from numbers already on this page.
  const lines = useMemo(() => {
    const out = [];
    const c24 = sum?.by_category_24h?.[0];
    if (sum && c24) out.push(p.b1(sum.last_24h, sum.states_last_24h, cat(c24[0]), Math.round((c24[1] / Math.max(1, sum.last_24h)) * 100)));
    const top = (pv?.forecast || []).find((f) => f.level !== 'normal') || pv?.forecast?.[0];
    if (top) out.push(p.b2(top.name.split(',')[0], top.reports_7d, cat(top.top_category)));
    const sc = [...(pv?.scams || [])].sort((a, b) => b.this_week - a.this_week)[0];
    if (sc?.this_week) out.push(p.b3(lang === 'hi' ? SCAM_HI[sc.type] || sc.type : sc.type, sc.this_week));
    if (top) out.push(p.b4[role](top.name.split(',')[0]));
    return out;
  }, [sum, pv, p, cat, lang, role]);

  const kindOf = (k) => (k === 'spike' || k === 'surge' ? 'rise' : k);
  const inArea = (c) => !area || c.kind === 'scam' || c.kind === 'surge' || normState(c.state || '') === area;
  const shown = cards.filter((c) => inArea(c) && (chip === 'all' || kindOf(c.kind) === chip));
  const chipN = (k) => cards.filter((c) => inArea(c) && (k === 'all' || kindOf(c.kind) === k)).length;
  useReveal(`${shown.length}-${chip}-${area}-${all}`);

  const storyItems = useMemo(() => {
    const plans = PLANS.map((p) => {
      const st = planStats(p, incidents, dataNow);
      const c = p[L];
      const liveScams = (pv?.scams || []).filter((r) => p.scams.includes(r.type) && r.this_week > 0).map((r) => [r.type, r.this_week]);
      return {
        id: p.id, iconKey: p.id, label: c.name, sub: c.line, badge: st.count, level: st.count >= 40 ? 'high' : st.count >= 10 ? 'elevated' : 'normal',
        slides: [
          { kind: 'hero', n: st.count, cap: p.words ? s.plan_words(p.cats.map(cat).join(', ')) : `${s.live7} · ${p.cats.map(cat).join(', ')}`, places: st.places },
          liveScams.length
            ? { kind: 'bars', title: s.watch, rows: liveScams, fmt: (k) => (lang === 'hi' ? SCAM_HI[k] || k : k) }
            : { kind: 'bars', title: s.watch, rows: st.cats },
          { kind: 'list', title: `${s.todo} · ${s[`r_${role}`]}`, items: role === 'you' ? c.do : c.gov },
          { kind: 'call', title: s.help, n: p.helpline.n, label: p.helpline[L] },
        ],
      };
    });
    const places = (pv?.forecast || []).filter((f) => f.level !== 'normal').slice(0, 5).map((f) => {
      const pb = playbook(f.top_category, lang);
      return {
        id: `p-${f.name}`, iconKey: 'place', label: f.name.split(',')[0], sub: `${s.k_forecast} · ${s[`level_${f.level}`]}`, badge: f.reports_7d, level: f.level,
        slides: [
          { kind: 'hero', n: f.reports_7d, cap: s.live7, places: [] },
          { kind: 'bars', title: s.watch, rows: f.categories },
          { kind: 'list', title: `${s.todo} · ${s[`r_${role}`]}`, items: role === 'you' ? pb.you : role === 'gov' ? GOV_ACTIONS.forecast[L] : pb.gov },
          { kind: 'call', title: s.help, n: '112', label: HELPLINES[0][L] },
        ],
      };
    });
    return [...plans, ...places];
  }, [incidents, pv, L, lang, role, s, cat, dataNow]);

  const toggleSave = (id) => {
    const nx = new Set(saved);
    if (nx.has(id)) nx.delete(id); else nx.add(id);
    setSaved(nx); store.set('cw-saved', [...nx]);
  };
  const pickPlace = (d) => {
    const n = storyItems.findIndex((x) => x.id === `p-${d.name}`);
    if (n >= 0) setStory(n);
  };
  const palItems = [
    ...stateList.map((st) => ({ key: `st-${st}`, kind: p.s_state, label: st, sub: `${stats.get(st).n7} ${p.last7}`, top: stats.get(st).n7 > 80, run: () => { setArea(st); document.querySelector('[data-tour="area"]')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); } })),
    ...storyItems.map((it, n) => ({ key: `story-${it.id}`, kind: it.id.startsWith('p-') ? p.s_place : p.s_plan, label: it.label, sub: it.sub, top: !it.id.startsWith('p-'), run: () => setStory(n) })),
    ...['home', 'map', 'intel', 'prevent', 'trends', 'about'].map((r) => ({ key: `pg-${r}`, kind: p.s_page, label: t(`nav_${r}`), run: () => go(r) })),
  ];
  const clock = new Date(now).toLocaleString(lang === 'hi' ? 'hi-IN' : 'en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });

  return (
    <main id="main" className="cmd">
      <div className="cmd-aurora" aria-hidden="true" />
      <section className="cmd-top">
        <div>
          <p className="cmd-eyebrow">{s.eyebrow}</p>
          <h1 className="display">{s.title}</h1>
          <p className="cmd-lead">{s.lead}</p>
        </div>
        <div className="cmd-ctl">
          <div className="cmd-tools">
            <time className="mono cmd-clock">{clock} IST</time>
            <button className="tool" onClick={() => setPal(true)} aria-label={p.search}>
              <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></svg>
              {p.search}<kbd>Ctrl K</kbd>
            </button>
            <button className="tool" onClick={() => setTour(true)}>
              <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.7M12 17h.01" /></svg>
              {p.tour}
            </button>
          </div>
          <div data-tour="role" className="seg" role="radiogroup" aria-label={s.role}>
            <span className="seg-l">{s.role}</span>
            {ROLES.map((r) => (
              <button key={r} role="radio" aria-checked={role === r} onClick={() => setRole(r)}>{s[`r_${r}`]}</button>))}
          </div>
        </div>
      </section>

      {ask && (
        <div className="tour-ask" role="note">
          <span>{p.tour_q}</span>
          <button className="pri" onClick={() => endAsk(true)}>{p.tour_go}</button>
          <button className="ghost" onClick={() => endAsk(false)}>{p.tour_no}</button>
        </div>)}
      <Briefing p={p} lang={lang} level={level} lines={lines} />
      <div data-tour="trust"><TrustBar meta={meta} incidents={incidents} official={official} s={s} lang={lang} /></div>
      <div data-tour="stories"><Stories items={storyItems} onOpen={setStory} s={s} /></div>

      <section className="cmd-kpis">
        <div className="kpi"><b className="mono"><Count to={sum?.last_24h} /></b><span>{s.k_24h}</span></div>
        <div className="kpi"><b className="mono"><Count to={sum?.states_last_24h} /></b><span>{s.k_states}</span></div>
        <div className="kpi"><b className="mono"><Count to={pv ? scamWeek : null} /></b><span>{s.k_scams}</span></div>
        <div className="kpi off"><b className="mono"><Count to={rate?.crime_rate} dec={1} /></b><span>{s.k_rate}</span></div>
      </section>

      <div className="cmd-grid">
        <section className="cmd-feed" aria-labelledby="feed-h" data-tour="feed">
          <div className="feed-head"><h2 id="feed-h">{s.feed}</h2><p className="cap">{s.feed_s}</p></div>
          <div className="chips" role="tablist" aria-label={s.feed}>
            {['all', 'forecast', 'scam', 'rise'].map((k) => (
              <button key={k} role="tab" aria-selected={chip === k} onClick={() => setChip(k)} disabled={k !== 'all' && !chipN(k)}>
                {p.chips[k]} <span className="mono">{chipN(k)}</span>
              </button>))}
            {area && <span className="area-pill">{p.filtering(area)}<button onClick={() => setArea(null)} aria-label={p.clear}>×</button></span>}
          </div>
          {shown.length === 0 && inc && <p className="cap">{s.none}</p>}
          {(all ? shown : shown.slice(0, 6)).map((c, n) => (
            <div key={c.id} className="reveal" style={{ '--d': `${(n % 3) * 70}ms` }}>
              <ActionCard c={c} role={role} s={s} lang={lang} cat={cat} saved={saved.has(c.id)} onSave={() => toggleSave(c.id)} />
            </div>))}
          {!all && shown.length > 6 && <button className="more-btn" onClick={() => setAll(true)}>{s.more(shown.length - 6)}</button>}
          <p className="cap dim">{s.disclaimer} <a href="#/about">{t('nav_about')}</a></p>
        </section>
        <aside className="cmd-side">
          <AreaCheck p={p} lang={lang} cat={cat} stats={stats} area={area} setArea={setArea} forecast={pv?.forecast} states={stateList} />
          <StateMap p={p} s={s} cat={cat} stats={stats} forecast={pv?.forecast} area={area} setArea={setArea} onPickPlace={pickPlace} />
          <Scorecard acc={pv?.accuracy} s={s} lang={lang} />
          <section className="cpanel">
            <h3>{s.help}</h3>
            <div className="hl-grid">{HELPLINES.map((h) => <a key={h.n} href={`tel:${h.n}`}><b className="mono">{h.n}</b><small>{h[L]}</small></a>)}</div>
          </section>
          <section className="cpanel rules">
            <h3>{s.rules}</h3>
            <ul><li>{s.rule1}</li><li>{s.rule2}</li><li>{s.rule3}</li></ul>
            <button className="link" onClick={() => go('prevent')}>{t('nav_prevent')} →</button>
          </section>
        </aside>
      </div>
      <Palette p={p} open={pal} setOpen={setPal} items={palItems} />
      <Tour p={p} on={tour} setOn={setTour} />
      {story != null && <StoryViewer items={storyItems} start={story} onClose={() => setStory(null)} s={s} role={role} lang={lang} cat={cat} />}
    </main>
  );
}
