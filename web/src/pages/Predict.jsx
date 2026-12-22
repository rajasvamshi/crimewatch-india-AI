import { useEffect, useMemo, useRef, useState } from 'react';
import { ScatterplotLayer } from '@deck.gl/layers';
import MapView from '../components/MapView.jsx';
import { useJson, fmtIST, timeAgo } from '../data.js';
import { useLang } from '../i18n.js';
import { playbook } from '../prevent-content.js';
import '../predict.css';

const S = {
  en: {
    title: 'Crime predictions for', sub: 'The chance that at least one new case of each crime is reported in each city, worked out from the last few weeks of news and police reports. It predicts places, never people.',
    tomorrow: 'Tomorrow', today: 'Today', record: 'Track record',
    live: 'Updated {a}. Still changing: it is locked at midnight IST and then checked against what is reported.',
    search: 'Search a city or state', all: 'All crimes', likely: 'Most likely first', unusual: 'Above usual first', none: 'No prediction matches. Try another city or crime.',
    more: 'Show more', chance: 'Chance', where: 'Where', how: 'How', when: 'When', why: 'Why', do: 'What helps',
    usual: 'usually {u}', w7: '{n} new cases in the last 7 days', w1: '{n} in the last 24 hours', w0: 'none in the last 24 hours',
    how_place: 'Methods named in recent headlines here', how_india: 'Too few headlines here, so this is the pattern across India', how_none: 'Recent headlines do not say.',
    when_day: 'Any time on {d}.', when_n: 'Across India, {n} recent headlines about this crime gave a time of day: {l}.', when_none: 'Headlines rarely give the hour, so we do not guess one.',
    night: 'night', morning: 'morning', day: 'daytime', evening: 'evening',
    no_today: 'No forecast was saved before today began, so there is nothing to check yet. The first one covers {d}.',
    locked: 'Saved {a}, before the day began. Reports checked {b}.', yes: 'Reported', no: 'Not reported', notyet: 'Not reported yet',
    sofar: 'of the top {n} reported so far', final_hits: 'of the top {n} were reported', exp: 'expected by the model', cases: 'new cases reported in all',
    missed: 'Reported, but not in our top {n}', gave: 'we gave it {p}', nogave: 'we gave it under 3%',
    waiting: 'Yesterday’s result is final at 6 am IST, once late reports are in.',
    rec_live: 'Real predictions, checked', rec_empty: 'No real prediction has been checked yet. The first result appears here after {d}.',
    rec_bt: 'Practice run on past days', rec_bt_s: 'Before going live, the model replayed {n} past days with everything after each prediction hidden. This shows how it would have done; it is not a real prediction record.',
    date: 'Date', model: 'Our model', simple: 'Simple rule', yest: 'Same as the day before', top_right: 'Top {n} that were right', err: 'Error in the percentages', err_s: 'Lower error is better. The simple rule lists the crimes and cities with the most reports in the last 28 days.',
    tie: 'On picking the top {n}, our model and the simple rule are about equal. Our model’s percentages are more accurate.', cal: 'When we say a percentage, does it happen that often?', said: 'We said', happened: 'It happened', times: 'Predictions',
    note: 'This predicts what will be reported, by the day it is published. Cities with more news coverage score higher, and a report can be about an older crime. Do not use it to judge or stop anyone.',
    err_load: 'Predictions could not be loaded. Please try again after the next hourly update.', loading: 'Loading predictions…', saved: 'See the saved forecast files',
  },
  hi: {
    title: 'अपराध का पूर्वानुमान:', sub: 'हर शहर में हर तरह के अपराध का कम से कम एक नया मामला रिपोर्ट होने की संभावना, पिछले कुछ हफ़्तों की ख़बरों और पुलिस रिपोर्टों से। यह जगहों का अनुमान है, लोगों का कभी नहीं।',
    tomorrow: 'कल', today: 'आज', record: 'अब तक का रिकॉर्ड',
    live: '{a} अपडेट हुआ। अभी बदल रहा है: रात 12 बजे (IST) लॉक होगा, फिर असली रिपोर्टों से मिलाया जाएगा।',
    search: 'शहर या राज्य खोजें', all: 'सभी अपराध', likely: 'सबसे ज़्यादा संभावना पहले', unusual: 'आम से ज़्यादा पहले', none: 'कोई पूर्वानुमान नहीं मिला। दूसरा शहर या अपराध चुनें।',
    more: 'और दिखाएँ', chance: 'संभावना', where: 'कहाँ', how: 'कैसे', when: 'कब', why: 'क्यों', do: 'क्या मदद करेगा',
    usual: 'आम तौर पर {u}', w7: 'पिछले 7 दिनों में {n} नए मामले', w1: 'पिछले 24 घंटों में {n}', w0: 'पिछले 24 घंटों में कोई नहीं',
    how_place: 'यहाँ की हाल की सुर्ख़ियों में बताए गए तरीक़े', how_india: 'यहाँ सुर्ख़ियाँ कम हैं, इसलिए यह पूरे भारत का रुझान है', how_none: 'हाल की सुर्ख़ियों में नहीं बताया गया।',
    when_day: '{d} को किसी भी समय।', when_n: 'पूरे भारत में इस अपराध की {n} सुर्ख़ियों में समय बताया गया: {l}।', when_none: 'सुर्ख़ियों में समय कम ही होता है, इसलिए हम अंदाज़ा नहीं लगाते।',
    night: 'रात', morning: 'सुबह', day: 'दिन', evening: 'शाम',
    no_today: 'आज का दिन शुरू होने से पहले कोई पूर्वानुमान सहेजा नहीं गया था। पहला पूर्वानुमान {d} का है।',
    locked: '{a} को सहेजा गया, दिन शुरू होने से पहले। रिपोर्ट {b} जाँची गईं।', yes: 'रिपोर्ट हुआ', no: 'रिपोर्ट नहीं हुआ', notyet: 'अभी तक नहीं',
    sofar: 'शीर्ष {n} में से अब तक रिपोर्ट हुए', final_hits: 'शीर्ष {n} में से रिपोर्ट हुए', exp: 'मॉडल का अनुमान', cases: 'कुल नए मामले रिपोर्ट हुए',
    missed: 'रिपोर्ट हुए, पर हमारे शीर्ष {n} में नहीं थे', gave: 'हमने {p} बताया था', nogave: 'हमने 3% से कम बताया था',
    waiting: 'कल का नतीजा सुबह 6 बजे (IST) पक्का होगा, जब देर से आई रिपोर्टें मिल जाएँगी।',
    rec_live: 'असली पूर्वानुमान, जाँचे हुए', rec_empty: 'अभी तक किसी असली पूर्वानुमान की जाँच नहीं हुई। पहला नतीजा {d} के बाद यहाँ दिखेगा।',
    rec_bt: 'बीते दिनों पर अभ्यास', rec_bt_s: 'शुरू करने से पहले मॉडल ने {n} बीते दिनों का अनुमान लगाया, जिनमें बाद की जानकारी छिपाई गई थी। यह असली रिकॉर्ड नहीं है।',
    date: 'तारीख़', model: 'हमारा मॉडल', simple: 'सरल नियम', yest: 'पिछले दिन जैसा', top_right: 'शीर्ष {n} में से सही', err: 'प्रतिशत में ग़लती', err_s: 'कम ग़लती बेहतर है। सरल नियम पिछले 28 दिनों में सबसे ज़्यादा रिपोर्ट वाले शहर और अपराध चुनता है।',
    tie: 'शीर्ष {n} चुनने में हमारा मॉडल और सरल नियम लगभग बराबर हैं। हमारे मॉडल के प्रतिशत ज़्यादा सटीक हैं।', cal: 'जो प्रतिशत हम बताते हैं, क्या उतनी बार होता है?', said: 'हमने कहा', happened: 'असल में हुआ', times: 'पूर्वानुमान',
    note: 'यह रिपोर्ट होने का अनुमान है, ख़बर छपने के दिन के हिसाब से। ज़्यादा ख़बरों वाले शहर ऊपर आते हैं, और रिपोर्ट पुराने अपराध की भी हो सकती है। किसी व्यक्ति को परखने या रोकने के लिए इसका इस्तेमाल न करें।',
    err_load: 'पूर्वानुमान लोड नहीं हुए। अगले अपडेट के बाद फिर कोशिश करें।', loading: 'पूर्वानुमान लोड हो रहे हैं…', saved: 'सहेजे गए पूर्वानुमान देखें',
  },
};
const METHOD_HI = {
  Shooting: 'गोलीबारी', 'Stabbing or sharp weapon': 'चाकू या धारदार हथियार', Beating: 'पिटाई', Strangling: 'गला घोंटना', 'Poison, acid or burning': 'ज़हर, तेज़ाब या जलाना',
  'Break-in at a home or shop': 'घर या दुकान में सेंध', 'Snatching on the street': 'सड़क पर झपटमारी', 'Vehicle theft': 'वाहन चोरी', 'Armed hold-up': 'हथियार दिखाकर लूट', 'Theft by staff or a known person': 'कर्मचारी या परिचित द्वारा चोरी', 'Temple, ATM or jewellery target': 'मंदिर, ATM या ज्वेलरी निशाना',
  'Digital arrest call': 'डिजिटल अरेस्ट कॉल', 'Investment or trading offer': 'निवेश या ट्रेडिंग का झाँसा', 'Fake job or visa': 'नकली नौकरी या वीज़ा', 'Fake documents or identity': 'नकली काग़ज़ या पहचान', 'Bank, loan or KYC': 'बैंक, लोन या KYC', 'Property or land': 'ज़मीन या मकान',
  'Cannabis (ganja)': 'गांजा', 'Heroin or opium': 'हेरोइन या अफ़ीम', 'Synthetic drugs': 'सिंथेटिक ड्रग्स', 'Pills, syrup or injections': 'गोलियाँ, सिरप या इंजेक्शन',
  'Ransom demand': 'फिरौती', 'Child or teenager taken': 'बच्चे या किशोर का अपहरण', Trafficking: 'तस्करी',
};
const PAGE = 25;
const LEDGER = 'https://github.com/rajasvamshi/crimewatch-india-AI/tree/main/data/predictions';
const VIEW = { center: [81.5, 22.8], zoom: 3.35, pitch: 0, bearing: 0 };
const pct = (p) => `${Math.round(p * 100)}%`;
const fill = (s, o) => s.replace(/\{(\w+)\}/g, (_, k) => o[k]);
const city = (name) => name.split(',')[0];
const key = (r) => `${r.place}|${r.category}`;
const dayName = (d, lang) => new Date(`${d}T12:00:00+05:30`).toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long' });

function Detail({ r, d, x, lang, cat }) {
  const m = (n) => (lang === 'hi' ? METHOD_HI[n] || n : n);
  const when = Object.entries(d.when[r.category] || {}).sort((a, b) => b[1] - a[1]);
  const n = when.reduce((a, [, v]) => a + v, 0);
  return (
    <section className="pd-card" aria-live="polite">
      <h3>{cat(r.category)}, {city(r.place)}</h3>
      <p className="pd-status"><b>{pct(r.p)}</b> · {fill(x.usual, { u: pct(r.usual) })}</p>
      <dl>
        <dt>{x.where}</dt><dd>{r.place}</dd>
        <dt>{x.when}</dt><dd>{fill(x.when_day, { d: dayName(d.tomorrow.day, lang) })} {n ? fill(x.when_n, { n, l: when.map(([k, v]) => `${x[k]} ${v}`).join(', ') }) : x.when_none}</dd>
        <dt>{x.how}</dt><dd>{r.how ? <>{r.how.top.map(([k, v]) => `${m(k)} (${v})`).join(', ')}. <span className="pd-status">{r.how.scope === 'place' ? x.how_place : x.how_india}.</span></> : x.how_none}</dd>
        <dt>{x.why}</dt><dd>{fill(x.w7, { n: r.d7 })}, {r.d1 ? fill(x.w1, { n: r.d1 }) : x.w0}.</dd>
        <dt>{x.do}</dt><dd><ul>{playbook(r.category, lang).you.slice(0, 3).map((t) => <li key={t}>{t}</li>)}</ul></dd>
      </dl>
    </section>
  );
}

function Tomorrow({ d, x, lang, cat }) {
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [order, setOrder] = useState('likely');
  const [count, setCount] = useState(PAGE);
  const [picked, setPicked] = useState(null);
  const [flyTo, setFlyTo] = useState(null);
  const side = useRef(null);
  const rows = d.tomorrow.rows;
  const cats = useMemo(() => [...new Set(rows.map((r) => r.category))].sort(), [rows]);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const found = rows.filter((r) => (!type || r.category === type) && (!needle || `${r.place} ${r.state}`.toLowerCase().includes(needle)));
    return order === 'unusual' ? found.sort((a, b) => (b.p - b.usual) - (a.p - a.usual)) : found;
  }, [rows, q, type, order]);
  const sel = list.find((r) => key(r) === picked) || list[0];
  const pick = (r, fromMap) => {
    setPicked(key(r));
    if (!fromMap) setFlyTo({ center: [r.lon, r.lat], zoom: 5.5 });
    if (window.innerWidth <= 900) side.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };
  const layers = useMemo(() => {
    const best = new Map(); // one circle per city: its most likely crime among those listed
    for (const r of list) if (!(best.get(r.place)?.p >= r.p)) best.set(r.place, r);
    return [new ScatterplotLayer({ id: 'pd', data: [...best.values()].sort((a, b) => a.p - b.p), getPosition: (r) => [r.lon, r.lat], radiusUnits: 'pixels',
      getRadius: (r) => 3 + Math.sqrt(r.p) * 13, getFillColor: (r) => [227, 162, 59, 70 + r.p * 150], stroked: true, lineWidthUnits: 'pixels',
      getLineWidth: (r) => (r.place === sel?.place ? 2.5 : 1), getLineColor: (r) => (r.place === sel?.place ? [255, 255, 255, 255] : [14, 17, 21, 255]),
      pickable: true, onClick: ({ object }) => object && pick(object, true), updateTriggers: { getLineWidth: sel?.place, getLineColor: sel?.place } })];
  }, [list, sel?.place]);
  return (
    <>
      <div className="pd-filters">
        <input type="search" value={q} onChange={(e) => { setQ(e.target.value); setCount(PAGE); }} placeholder={x.search} aria-label={x.search} />
        <select value={type} onChange={(e) => { setType(e.target.value); setCount(PAGE); }} aria-label={x.all}>
          <option value="">{x.all}</option>{cats.map((c) => <option key={c} value={c}>{cat(c)}</option>)}
        </select>
        <select value={order} onChange={(e) => { setOrder(e.target.value); setCount(PAGE); setPicked(null); }} aria-label={x[order]}>
          <option value="likely">{x.likely}</option><option value="unusual">{x.unusual}</option>
        </select>
      </div>
      {!list.length ? <p className="pd-note">{x.none}</p> : (
        <div className="pd-grid">
          <div>
            <ol className="pd-list">
              {list.slice(0, count).map((r) => (
                <li key={key(r)}>
                  <button className="pd-row" aria-pressed={r === sel} onClick={() => pick(r)}>
                    <span><b>{cat(r.category)}</b><small>{r.place}</small></span>
                    <span className="pd-track" aria-hidden="true"><i style={{ width: pct(r.p) }} /></span>
                    <span className="p">{pct(r.p)}</span>
                  </button>
                </li>))}
            </ol>
            {list.length > count && <p><button className="btn ghost small" onClick={() => setCount(count + PAGE)}>{x.more} ({list.length - count})</button></p>}
          </div>
          <div className="pd-side" ref={side}>
            <div className="pd-map"><MapView layers={layers} view={VIEW} flyTo={flyTo} /></div>
            <Detail r={sel} d={d} x={x} lang={lang} cat={cat} />
          </div>
        </div>)}
    </>
  );
}

const Links = ({ list }) => list.filter((e) => e.url && e.title).map((e) => <a key={e.url} href={e.url} target="_blank" rel="noopener noreferrer">{e.title}</a>);

function Checked({ s, x, lang, cat }) {
  return (
    <>
      <p className="pd-status">{fill(x.locked, { a: fmtIST(s.made_at), b: fmtIST(s.checked_at) })}</p>
      <div className="pd-figs" style={{ marginTop: 14 }}>
        <div><div className="n">{s.hits}</div><div className="l">{fill(s.final ? x.final_hits : x.sofar, { n: s.top_n })}</div></div>
        <div><div className="n">{Math.round(s.expected_hits)}</div><div className="l">{x.exp}</div></div>
        <div><div className="n">{s.cases}</div><div className="l">{x.cases}</div></div>
      </div>
      <ol className="pd-list">
        {s.top.map((r) => (
          <li key={key(r)} className="pd-check">
            <div><b>{cat(r.category)}</b>, {city(r.place)}<Links list={r.examples} /></div>
            <span className="p">{pct(r.p)}</span>
            <span className={`pd-out ${r.reported ? 'yes' : 'no'}`}>{r.reported ? `✓ ${x.yes} (${r.reported})` : s.final ? `✕ ${x.no}` : x.notyet}</span>
          </li>))}
      </ol>
      {s.missed.length > 0 && (
        <section className="pd-sec"><h2>{fill(x.missed, { n: s.top_n })}</h2>
          <ol className="pd-list">{s.missed.map((r) => (
            <li key={key(r)} className="pd-check"><div><b>{cat(r.category)}</b>, {r.place}<Links list={r.examples} /></div>
              <span className="p">{r.reported}</span><span className="sm">{r.p ? fill(x.gave, { p: pct(r.p) }) : x.nogave}</span></li>))}</ol>
        </section>)}
    </>
  );
}

function Record({ d, x, lang, cat }) {
  const b = d.backtest;
  const last = d.results[d.results.length - 1];
  const first = d.today || d.checking || d.tomorrow;
  const short = (day) => new Date(`${day}T12:00:00+05:30`).toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });
  return (
    <>
      <h2>{x.rec_live}</h2>
      {!last ? <p className="pd-note" style={{ marginTop: 0 }}>{fill(x.rec_empty, { d: dayName(first.day, lang) })}</p> : (
        <>
          <div className="pd-scroll"><table className="pd-table">
            <thead><tr><th>{x.date}</th><th>{x.model}</th><th>{x.exp}</th><th>{x.simple}</th></tr></thead>
            <tbody>{[...d.results].reverse().map((r) => <tr key={r.day}><td>{short(r.day)}</td><td>{r.hits} / {r.top_n}</td><td>{Math.round(r.expected_hits)}</td><td>{r.simple_hits} / {r.top_n}</td></tr>)}</tbody>
          </table></div>
          <section className="pd-sec"><h2>{dayName(last.day, lang)}</h2><Checked s={last} x={x} lang={lang} cat={cat} /></section>
        </>)}
      {d.checking && <p className="pd-note">{x.waiting}</p>}
      <p className="pd-note"><a href={LEDGER} target="_blank" rel="noopener noreferrer">{x.saved}</a></p>
      {b && (
        <section className="pd-sec">
          <h2>{x.rec_bt}</h2>
          <p className="pd-note" style={{ margin: '0 0 14px' }}>{fill(x.rec_bt_s, { n: b.days.length })}</p>
          <div className="pd-scroll"><table className="pd-table">
            <thead><tr><th /><th>{fill(x.top_right, { n: b.top_n })}</th><th>{x.err}</th></tr></thead>
            <tbody>{[['model', x.model], ['average', x.simple], ['yesterday', x.yest]].map(([k, l]) => (
              <tr key={k}><td>{l}</td><td>{pct(b.mean[k].hit_rate)}</td><td>{b.mean[k].log_loss.toFixed(3)}</td></tr>))}</tbody>
          </table></div>
          <p className="pd-note">{x.err_s} {Math.abs(b.mean.model.hit_rate - b.mean.average.hit_rate) < 0.03 && b.mean.model.log_loss < b.mean.average.log_loss && fill(x.tie, { n: b.top_n })}</p>
          <h2 style={{ marginTop: 28 }}>{x.cal}</h2>
          <div className="pd-scroll"><table className="pd-table">
            <thead><tr><th>{x.said}</th><th>{x.happened}</th><th>{x.times}</th></tr></thead>
            <tbody>{b.calibration.map((c) => <tr key={c.said}><td>{pct(c.said)}</td><td>{pct(c.happened)}</td><td>{c.n.toLocaleString('en-IN')}</td></tr>)}</tbody>
          </table></div>
        </section>)}
    </>
  );
}

export default function Predict() {
  const { t, cat, lang } = useLang();
  const x = S[lang === 'hi' ? 'hi' : 'en'];
  const [d, error] = useJson('nextday.json');
  const [tab, setTab] = useState('tomorrow');
  useEffect(() => { document.title = `${t('nav_predict')} · CrimeWatch India`; return () => { document.title = 'CrimeWatch India'; }; }, [t]);
  if (!d || d.status !== 'ok') {
    return <main id="main" className="page predict"><h1 className="display">{t('nav_predict')}</h1><p className="sub">{error || d ? x.err_load : x.loading}</p></main>;
  }
  const day = tab === 'today' && d.today ? d.today.day : d.tomorrow.day;
  return (
    <main id="main" className="page predict">
      <h1 className="display">{x.title} {dayName(day, lang)}</h1>
      <p className="sub">{x.sub}</p>
      <div className="pd-bar">
        <div className="seg" role="group">{['tomorrow', 'today', 'record'].map((k) => <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>{x[k]}</button>)}</div>
        {tab === 'tomorrow' && <p className="pd-status">{fill(x.live, { a: timeAgo(d.generated_at, lang) })}</p>}
      </div>
      {tab === 'tomorrow' && <Tomorrow d={d} x={x} lang={lang} cat={cat} />}
      {tab === 'today' && (d.today ? <Checked s={d.today} x={x} lang={lang} cat={cat} /> : <p className="pd-note">{fill(x.no_today, { d: dayName(d.tomorrow.day, lang) })}</p>)}
      {tab === 'record' && <Record d={d} x={x} lang={lang} cat={cat} />}
      <p className="pd-note" style={{ marginTop: 32 }}>{x.note}</p>
    </main>
  );
}
