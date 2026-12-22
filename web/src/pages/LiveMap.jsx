import { useEffect, useMemo, useRef, useState } from 'react';
import { ScatterplotLayer, GeoJsonLayer, TextLayer } from '@deck.gl/layers';
import { CollisionFilterExtension } from '@deck.gl/extensions';
import { HexagonLayer, HeatmapLayer } from '@deck.gl/aggregation-layers';
import MapView, { INDIA_VIEW } from '../components/MapView.jsx';
import { useJson, spread, timeAgo, fmtIST } from '../data.js';
import { useLang, colorOf, rgb } from '../i18n.js';
import { useClock } from '../motion.js';
import { hotspots } from '../insights.js';
import { normState } from '../command.js';

// District, city and town layers. Drawn by deck.gl from our own files, so they show even when street tiles can't load.
const GEO_S = {
  en: { show: 'Show on map', borders: 'District borders', dnames: 'District names', towns: 'Cities and towns', district: 'District',
    in_period: 'reports in this period', latest: 'Latest reports', zoom_in: 'Zoom to district', none: 'No reports from this district in this period.',
    top: 'Most reported', geo_src: 'Districts: Local Government Directory (LGD). Cities: Natural Earth.' },
  hi: { show: 'नक्शे पर दिखाएँ', borders: 'ज़िले की सीमाएँ', dnames: 'ज़िलों के नाम', towns: 'शहर और कस्बे', district: 'ज़िला',
    in_period: 'रिपोर्ट, इस अवधि में', latest: 'ताज़ा रिपोर्ट', zoom_in: 'ज़िले पर ज़ूम करें', none: 'इस अवधि में इस ज़िले से कोई रिपोर्ट नहीं।',
    top: 'सबसे ज़्यादा', geo_src: 'ज़िले: स्थानीय सरकार निर्देशिका (LGD)। शहर: Natural Earth।' },
};
const dKey = (name, state) => `${name}|${normState(state || '')}`;
const collide = new CollisionFilterExtension();
const LABEL = {
  fontFamily: '"IBM Plex Sans", system-ui, sans-serif', fontWeight: 600, sizeUnits: 'pixels', billboard: true,
  getTextAnchor: 'middle', getAlignmentBaseline: 'center', outlineWidth: 4, outlineColor: [7, 9, 13, 240],
  fontSettings: { sdf: true, fontSize: 64, buffer: 10, cutoff: 0.22 }, characterSet: 'auto', extensions: [collide], collisionGroup: 'labels',
  parameters: { depthTest: false, depthCompare: 'always' }, // labels sit on top of tilted points, never behind them
};

const PERIODS = { h24: 24, d7: 24 * 7, d30: 24 * 30 };
const HOUR = 3600e3;

export default function LiveMap({ query }) {
  const { t, cat, num, lang } = useLang();
  const [data] = useJson('incidents.json');
  const [mode, setMode] = useState('points');
  const [period, setPeriod] = useState('d7');
  const [cats, setCats] = useState(null); // null = all
  const [origins, setOrigins] = useState({ news: true, police: true });
  const [q, setQ] = useState(query || '');
  const [selected, setSelected] = useState(null);
  const [flyTo, setFlyTo] = useState(null);
  const [cursor, setCursor] = useState(1); // 0..1 position of the timeline's end handle
  const [playing, setPlaying] = useState(false);
  const [hover, setHover] = useState(null);
  const [feedOpen, setFeedOpen] = useState(() => window.innerWidth > 900);
  const [panelOpen, setPanelOpen] = useState(() => window.innerWidth > 900);
  const [tour, setTour] = useState(-1);
  const [zoom, setZoom] = useState(window.innerWidth < 700 ? 3.1 : INDIA_VIEW.zoom);
  const [show, setShow] = useState({ borders: true, dnames: true, towns: true });
  const [district, setDistrict] = useState(null); // dKey of the selected district
  const [hoverD, setHoverD] = useState(null);
  const [dgeo] = useJson('india_districts.geojson');
  const [dlabels] = useJson('district_labels.json');
  const [cities] = useJson('india_cities.json');
  const G = GEO_S[lang === 'hi' ? 'hi' : 'en'];
  const searchRef = useRef(null);
  const clockT = useClock(mode === 'points');

  const all = useMemo(() => (data ? spread(data.incidents) : []), [data]);
  const now = data ? Date.parse(data.generated_at) : Date.now();
  const span = PERIODS[period] * HOUR;
  const end = now - (1 - cursor) * span;
  const start = playing || cursor < 1 ? end - Math.max(span / 12, 6 * HOUR) : now - span;

  const inPeriod = useMemo(
    () => all.filter((i) => { const ts = Date.parse(i.ts); return ts >= now - span && ts <= now; }),
    [all, now, span],
  );
  const counts = useMemo(() => {
    const c = {};
    inPeriod.forEach((i) => { c[i.category] = (c[i.category] || 0) + 1; });
    return Object.entries(c).sort((a, b) => b[1] - a[1]);
  }, [inPeriod]);

  const needle = q.trim().toLowerCase();
  const visible = useMemo(() => inPeriod.filter((i) => {
    const ts = Date.parse(i.ts);
    if (ts < start || ts > end) return false;
    if (cats && !cats.has(i.category)) return false;
    if (!origins[i.origin === 'police' ? 'police' : 'news']) return false;
    if (needle && !`${i.place} ${i.state || ''} ${i.district || ''}`.toLowerCase().includes(needle)) return false;
    return true;
  }), [inPeriod, start, end, cats, origins, needle]);

  // search: fly to the first matching place
  useEffect(() => {
    if (!needle || !visible.length) return;
    const id = setTimeout(() => {
      const f = visible[0];
      setFlyTo({ center: [f.lon, f.lat], zoom: f.precision === 'state' ? 6 : 11.5, pitch: 60 });
    }, 500);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needle]);

  // playback: sweep a window across the period
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setCursor((c) => { if (c >= 1) { setPlaying(false); return 1; } return Math.min(1, c + 0.01); }), 80);
    return () => clearInterval(id);
  }, [playing]);

  const bins = useMemo(() => {
    const n = 48, out = new Array(n).fill(0);
    inPeriod.forEach((i) => { const k = Math.floor(((Date.parse(i.ts) - (now - span)) / span) * n); if (k >= 0 && k < n) out[k] += 1; });
    return out;
  }, [inPeriod, now, span]);
  const maxBin = Math.max(1, ...bins);

  // reports per district, and per city or town, for what is on screen now
  const dCounts = useMemo(() => {
    const m = new Map();
    visible.forEach((i) => { if (i.district) { const k = dKey(i.district, i.district_state || i.state); m.set(k, (m.get(k) || 0) + 1); } });
    return m;
  }, [visible]);
  const maxD = Math.max(1, ...dCounts.values());
  const towns = useMemo(() => {
    const m = new Map();
    visible.forEach((i) => {
      if (i.precision === 'state') return;
      const name = i.place.split(',')[0].trim();
      if (/\b(cell|branch|unit|squad|district)\b/i.test(name)) return;
      const r = m.get(name) || { name, lon: i.lon, lat: i.lat, n: 0 };
      r.n += 1; m.set(name, r);
    });
    return [...m.values()];
  }, [visible]);
  const pickDistrict = (f) => {
    const k = dKey(f.properties.name, f.properties.state);
    setSelected(null); setTour(-1); setDistrict(k);
    const g = f.geometry; const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    let x0 = 180, y0 = 90, x1 = -180, y1 = -90;
    polys.forEach((p) => p[0].forEach(([x, y]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }));
    const z = Math.max(6, Math.min(10.5, Math.log2(360 / Math.max(x1 - x0, (y1 - y0) * 1.2)) - 0.4));
    setFlyTo({ center: [(x0 + x1) / 2, (y0 + y1) / 2], zoom: z, pitch: 35, bearing: 0, duration: 1800 });
  };
  const dFeature = useMemo(() => (district && dgeo ? dgeo.features.find((f) => dKey(f.properties.name, f.properties.state) === district) : null), [district, dgeo]);
  const dReports = useMemo(() => (dFeature ? visible.filter((i) => i.district && dKey(i.district, i.district_state || i.state) === district).sort((a, b) => b.ts.localeCompare(a.ts)) : []), [dFeature, visible, district]);

  const open = (d, zoom) => {
    setSelected(d);
    setFlyTo({ center: [d.plon ?? d.lon, d.plat ?? d.lat], zoom: zoom ?? (d.precision === 'state' ? 6 : 11), pitch: 60, bearing: (Math.random() - 0.5) * 60, duration: 2200 });
  };
  const hot = useMemo(() => (data ? hotspots(data.incidents, { now, top: 8 }) : []), [data, now]);
  const feed = useMemo(() => [...visible].sort((a, b) => b.ts.localeCompare(a.ts)).slice(0, 40), [visible]);

  // hotspot tour: fly to each hotspot in turn and open its latest report
  useEffect(() => {
    if (tour < 0 || !hot.length) return undefined;
    const h = hot[tour % hot.length];
    const first = visible.filter((d) => Math.abs(d.lat - h.lat) < 0.5 && Math.abs(d.lon - h.lon) < 0.5).sort((a, b) => b.ts.localeCompare(a.ts))[0];
    setFlyTo({ center: [h.lon, h.lat], zoom: 10.5, pitch: 62, bearing: (tour * 47) % 360 - 180, duration: 3200 });
    setSelected(first || null);
    const id = setTimeout(() => setTour((k) => k + 1), 7000);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tour, hot]);

  // keyboard: 1-3 views, / search, t tour, f feed, Esc close
  useEffect(() => {
    const on = (e) => {
      if (e.target.tagName === 'INPUT') { if (e.key === 'Escape') e.target.blur(); return; }
      const k = e.key.toLowerCase();
      if (k === '1') setMode('points'); else if (k === '2') setMode('columns'); else if (k === '3') setMode('heat');
      else if (k === '/') { e.preventDefault(); setPanelOpen(true); setTimeout(() => searchRef.current?.focus(), 50); }
      else if (k === 't') setTour((x) => (x < 0 ? 0 : -1));
      else if (k === 'f') setFeedOpen((x) => !x);
      else if (k === 'escape') { setSelected(null); setTour(-1); }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  const geoLayers = useMemo(() => {
    const out = [];
    if (dgeo && show.borders) {
      out.push(new GeoJsonLayer({
        id: 'districts', data: dgeo, pickable: true, stroked: true, filled: true, lineWidthUnits: 'pixels',
        getFillColor: (f) => {
          if (mode !== 'points') return [0, 0, 0, 0];
          const n = dCounts.get(dKey(f.properties.name, f.properties.state)) || 0;
          return n ? [227, 162, 59, Math.round(18 + 120 * Math.sqrt(n / maxD))] : [0, 0, 0, 0];
        },
        getLineColor: (f) => (dKey(f.properties.name, f.properties.state) === district ? [255, 255, 255, 235] : [150, 160, 176, zoom > 6 ? 120 : 70]),
        getLineWidth: (f) => (dKey(f.properties.name, f.properties.state) === district ? 2.5 : 0.6),
        autoHighlight: true, highlightColor: [255, 255, 255, 36],
        onHover: ({ object, x, y }) => setHoverD(object ? { p: object.properties, x, y } : null),
        onClick: ({ object }) => object && pickDistrict(object),
        updateTriggers: { getFillColor: [dCounts, maxD, mode], getLineColor: [district, zoom > 6], getLineWidth: district },
      }));
    }
    return out;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dgeo, show.borders, dCounts, maxD, mode, district, zoom > 6]);

  const labelLayers = useMemo(() => {
    const out = [];
    // One label per name: a city with reports shows its count; a district named after its main town is not repeated.
    const byName = new Map(towns.map((t) => [t.name.toLowerCase(), t]));
    const cityList = show.towns && cities ? cities.places.filter((p) => zoom >= 5.2 || p.capital || p.pop > 2e6) : [];
    const cityNames = new Set(cityList.map((p) => p.name.toLowerCase()));
    if (cityList.length) {
      out.push(new TextLayer({
        ...LABEL, id: 'cities', data: cityList, getPosition: (d) => [d.lon, d.lat],
        getText: (d) => { const r = zoom >= 6.2 && byName.get(d.name.toLowerCase()); return r ? `${d.name} · ${r.n}` : d.name; },
        getSize: (d) => (d.pop > 4e6 ? 14 : d.pop > 1e6 || d.capital ? 13 : 12), getColor: [236, 239, 243, 255],
        getCollisionPriority: (d) => 600 + Math.min(390, Math.round(Math.log10(Math.max(10, d.pop)) * 50)),
        updateTriggers: { getText: [towns, zoom >= 6.2] },
      }));
    }
    const townList = show.towns && zoom >= 6.2 ? towns.filter((t) => !cityNames.has(t.name.toLowerCase())) : [];
    if (townList.length) {
      out.push(new TextLayer({
        ...LABEL, id: 'towns', data: townList, getPosition: (d) => [d.lon, d.lat], getText: (d) => `${d.name} · ${d.n}`,
        getSize: 11.5, getColor: [235, 178, 84, 255],
        getCollisionPriority: (d) => 300 + Math.min(290, d.n),
      }));
    }
    if (show.dnames && dlabels && zoom >= 5.4) {
      const shown = new Set([...cityNames, ...townList.map((t) => t.name.toLowerCase())]);
      out.push(new TextLayer({
        ...LABEL, id: 'dnames', data: dlabels.filter((d) => !shown.has(d.name.toLowerCase())), getPosition: (d) => [d.lon, d.lat],
        getText: (d) => d.name.toUpperCase(), getSize: zoom >= 7 ? 10.5 : 9.5, getColor: [150, 162, 178, 230], fontWeight: 500,
        getCollisionPriority: (d) => Math.min(290, Math.round(d.area * 20)),
        updateTriggers: { getSize: zoom >= 7 },
      }));
    }
    return out;
  }, [cities, towns, dlabels, show.towns, show.dnames, zoom]);

  const dataLayers = useMemo(() => {
    const pick = ({ object }) => { if (!object) return; setTour(-1); if (object.points) { const p = object.points[0]?.source || object.points[0]; if (p) open(p, 11); } else open(object); };
    const onHover = ({ object, x, y }) => setHover(object ? { object, x, y } : null);
    if (mode === 'columns') {
      return [new HexagonLayer({
        id: 'hex', data: visible, getPosition: (d) => [d.lon, d.lat], radius: 12000, extruded: true, elevationScale: 60,
        coverage: 0.85, upperPercentile: 99, pickable: true, opacity: 0.85, onHover, onClick: pick,
        colorRange: [[255, 237, 160], [254, 217, 118], [254, 178, 76], [253, 141, 60], [240, 59, 32], [189, 0, 38]],
        material: { ambient: 0.6, diffuse: 0.6, shininess: 24 },
        transitions: { elevationScale: 600 },
      })];
    }
    if (mode === 'heat') {
      return [new HeatmapLayer({ id: 'heat', data: visible, getPosition: (d) => [d.lon, d.lat], radiusPixels: 45, intensity: 1.2, threshold: 0.04,
        colorRange: [[40, 20, 60], [120, 30, 90], [200, 40, 70], [255, 90, 54], [255, 176, 32], [255, 240, 180]] })];
    }
    const recent = now - 24 * HOUR;
    return [
      new ScatterplotLayer({
        id: 'rings', data: visible.filter((d) => Date.parse(d.ts) >= recent), getPosition: (d) => [d.plon, d.plat],
        radiusUnits: 'pixels', stroked: true, filled: false, lineWidthUnits: 'pixels', getLineWidth: 1.5,
        getRadius: (d) => 4 + ((clockT * 0.5 + (parseInt(d.id.slice(0, 4), 16) % 100) / 100) % 1) * 20,
        getLineColor: (d) => [...colorOf(d.category), 220 * (1 - ((clockT * 0.5 + (parseInt(d.id.slice(0, 4), 16) % 100) / 100) % 1))],
        updateTriggers: { getRadius: clockT, getLineColor: clockT },
      }),
      new ScatterplotLayer({
        id: 'pts', data: visible, getPosition: (d) => [d.plon, d.plat], pickable: true, onClick: pick, onHover, autoHighlight: true,
        highlightColor: [255, 255, 255, 90],
        radiusUnits: 'pixels', getRadius: (d) => (selected && d.id === selected.id ? 8 : 4.5),
        getFillColor: (d) => [...colorOf(d.category), 235], stroked: true, getLineColor: [7, 9, 13, 220], lineWidthUnits: 'pixels', getLineWidth: 1,
        updateTriggers: { getRadius: selected?.id },
      }),
    ];
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, visible, selected, now, clockT]);
  const layers = useMemo(() => [...geoLayers, ...dataLayers, ...labelLayers], [geoLayers, dataLayers, labelLayers]);

  const toggleCat = (c) => setCats((s) => {
    const next = new Set(s || counts.map(([k]) => k));
    if (s === null) { return new Set([c]); }
    next.has(c) ? next.delete(c) : next.add(c);
    return next.size ? next : null;
  });

  const nearby = selected ? all.filter((i) => i.place === selected.place && i.id !== selected.id).slice(0, 6) : [];
  const places = new Set(visible.map((i) => i.place)).size;

  return (
    <div className="map-page">
      <MapView layers={layers} view={window.innerWidth < 700 ? { ...INDIA_VIEW, zoom: 3.1 } : INDIA_VIEW} flyTo={flyTo} onMove={(m) => setZoom(m.getZoom())} />

      <button className="float panel-toggle" onClick={() => setPanelOpen((x) => !x)} aria-expanded={panelOpen} aria-controls="map-controls">
        {panelOpen ? '✕' : '☰'} <span>{t('layers')}</span></button>
      <aside id="map-controls" className={`float toolbar${panelOpen ? '' : ' closed'}`} aria-label="Map controls">
        <div className="search" role="search">
          <span aria-hidden="true">⌕</span>
          <input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search_ph')} aria-label={t('search_ph')} />
          {q && <button className="chip" onClick={() => { setQ(''); setFlyTo({ ...INDIA_VIEW }); }} aria-label="Clear search">✕</button>}
        </div>
        <div className="stat-row">
          <div><div className="n">{num(visible.length)}</div><div className="l">{t('shown')}</div></div>
          <div><div className="n">{num(places)}</div><div className="l">{t('places')}</div></div>
        </div>
        <div className="group"><h4>{t('layers')}</h4>
          <div className="seg">{['points', 'columns', 'heat'].map((m) => (
            <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>{t(m)}</button>))}</div>
        </div>
        <div className="group"><h4>{G.show}</h4>
          <div className="chips">{['borders', 'dnames', 'towns'].map((k) => (
            <button key={k} className="chip" aria-pressed={show[k]} onClick={() => setShow((s) => ({ ...s, [k]: !s[k] }))}>{G[k]}</button>))}</div>
        </div>
        <div className="group"><h4>{t('period')}</h4>
          <div className="seg">{Object.keys(PERIODS).map((p) => (
            <button key={p} aria-pressed={period === p} onClick={() => { setPeriod(p); setCursor(1); }}>{t(p)}</button>))}</div>
        </div>
        <div className="group"><h4>{t('types')}</h4>
          <div className="chips">
            <button className="chip" aria-pressed={cats === null} onClick={() => setCats(null)}>{t('all')}</button>
            {counts.map(([c, n]) => (
              <button key={c} className="chip" aria-pressed={cats === null || cats.has(c)} onClick={() => toggleCat(c)}>
                <i style={{ background: rgb(c) }} />{cat(c)} <span className="c">{n}</span>
              </button>))}
          </div>
        </div>
        <div className="group"><h4>{t('sources')}</h4>
          <div className="chips">{['news', 'police'].map((o) => (
            <button key={o} className="chip" aria-pressed={origins[o]} onClick={() => setOrigins((s) => ({ ...s, [o]: !s[o] }))}>{t(o)}</button>))}</div>
        </div>
        <div className="group actions">
          <button className={`btn small ${tour >= 0 ? 'primary' : 'ghost'}`} onClick={() => setTour((x) => (x < 0 ? 0 : -1))}>{tour >= 0 ? `■ ${t('tour_stop')}` : `▶ ${t('tour')}`}</button>
          <button className="btn small ghost" aria-pressed={feedOpen} onClick={() => setFeedOpen((x) => !x)}>{t('feed')}</button>
        </div>
        <p className="keys mono" aria-hidden="true">{t('keys')}: 1 2 3 · / · T · F · Esc</p>
        <p className="note">{G.geo_src}</p>
        <p className="note">{t('map_note')} {data && <>· {t('updated')} {timeAgo(data.generated_at, lang)}</>}</p>
      </aside>

      {hover && !selected && (
        <div className="tip" style={{ left: hover.x + 14, top: hover.y + 14 }} role="tooltip">
          {hover.object.points || hover.object.count != null
            ? <><b>{num(hover.object.count ?? hover.object.points.length)}</b> {t('shown')}</>
            : <><span className="tag" style={{ color: rgb(hover.object.category) }}>{cat(hover.object.category)}</span>
              <div>{hover.object.title || t('no_title')}</div><small>{hover.object.place} · {timeAgo(hover.object.ts, lang)}</small></>}
        </div>)}

      {!hover && hoverD && !selected && (
        <div className="tip" style={{ left: hoverD.x + 14, top: hoverD.y + 14 }} role="tooltip">
          <span className="tag">{G.district}</span>
          <div><b>{hoverD.p.name}</b> · {hoverD.p.state}</div>
          <small>{num(dCounts.get(dKey(hoverD.p.name, hoverD.p.state)) || 0)} {G.in_period}</small>
        </div>)}

      {!selected && dFeature && (
        <aside className="float sheet district-sheet" aria-label={G.district}>
          <button className="close" onClick={() => setDistrict(null)} aria-label="Close">✕</button>
          <div className="cat">{G.district} · {dFeature.properties.state}</div>
          <h3>{dFeature.properties.name}</h3>
          <div className="d-big"><b className="mono">{num(dReports.length)}</b><span>{G.in_period}</span></div>
          {dReports.length > 0 ? (<>
            <h4 className="group" style={{ margin: '10px 0 6px' }}>{G.top}</h4>
            <div className="chips">{Object.entries(dReports.reduce((a, i) => ({ ...a, [i.category]: (a[i.category] || 0) + 1 }), {}))
              .sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => (
                <span key={k} className="chip" aria-pressed="true"><i style={{ background: rgb(k) }} />{cat(k)} <span className="c">{n}</span></span>))}</div>
            <div className="list"><h4 className="group" style={{ margin: '10px 0 4px' }}>{G.latest}</h4>
              {dReports.slice(0, 8).map((i) => (
                <button key={i.id} className="item" onClick={() => open(i)}>
                  <span style={{ color: rgb(i.category) }}>●</span> {i.title || cat(i.category)}
                  <small>{i.place.split(',')[0]} · {cat(i.category)} · {timeAgo(i.ts, lang)}</small>
                </button>))}
            </div>
          </>) : <p className="note">{G.none}</p>}
        </aside>)}

      {!selected && !dFeature && feedOpen && feed.length > 0 && (
        <aside className="float feed" aria-label={t('feed')}>
          <div className="feed-h"><span className="pulse" />{t('feed')} <small>{num(visible.length)}</small>
            <button className="close" onClick={() => setFeedOpen(false)} aria-label="Close">✕</button></div>
          <div className="feed-list">{feed.map((i) => (
            <button key={i.id} className="feed-item" onClick={() => { setTour(-1); open(i); }}>
              <i style={{ background: rgb(i.category) }} />
              <span><b style={{ color: rgb(i.category) }}>{cat(i.category)}</b> · {i.place.split(',')[0]}<br />{i.title || t('no_title')}</span>
              <small>{timeAgo(i.ts, lang)}</small>
            </button>))}</div>
        </aside>)}

      {selected && (
        <aside className="float sheet" aria-label="Incident details">
          <button className="close" onClick={() => { setSelected(null); setTour(-1); }} aria-label="Close">✕</button>
          {tour >= 0 && <div className="tour-badge mono">TOUR · {(tour % Math.max(1, hot.length)) + 1}/{hot.length}</div>}
          <div className="cat" style={{ color: rgb(selected.category) }}><i className="pulse" style={{ background: rgb(selected.category) }} />{cat(selected.category)}</div>
          <h3>{selected.title || <span style={{ color: 'var(--muted)', fontWeight: 500 }}>{t('no_title')}</span>}</h3>
          <dl>
            <dt>{t('when')}</dt><dd>{fmtIST(selected.ts)} · {timeAgo(selected.ts, lang)}</dd>
            <dt>{t('where')}</dt><dd>{selected.place}</dd>
            <dt>{t('precision')}</dt><dd>{t(`p_${selected.precision}`)}</dd>
            <dt>{t('source')}</dt><dd>{t(`o_${selected.origin}`)} · {selected.source}</dd>
          </dl>
          <a className="btn primary" href={selected.url} target="_blank" rel="noopener noreferrer">{t('read')} ↗</a>
          {nearby.length > 0 && (
            <div className="list"><h4 className="group" style={{ margin: '4px 0' }}>{t('nearby')}</h4>
              {nearby.map((i) => (
                <button key={i.id} className="item" onClick={() => { setTour(-1); setSelected(i); }}>
                  <span style={{ color: rgb(i.category) }}>●</span> {i.title || cat(i.category)}
                  <small>{cat(i.category)} · {timeAgo(i.ts, lang)}</small>
                </button>))}
            </div>)}
        </aside>
      )}

      <div className="float timeline" aria-label="Timeline">
        <button className="play" onClick={() => { if (cursor >= 1) setCursor(0.05); setPlaying((p) => !p); }} aria-label={playing ? t('pause') : t('play')}>{playing ? '❚❚' : '▶'}</button>
        <div className="track">
          <div className="bars" aria-hidden="true">{bins.map((b, k) => {
            const binEnd = (k + 1) / bins.length;
            const on = (cursor >= 1 && !playing) || (binEnd <= cursor + 0.001 && binEnd >= cursor - Math.max(1 / 12, (6 * HOUR) / span));
            return <span key={k} className={on ? 'on' : ''} style={{ height: `${(b / maxBin) * 100}%` }} />;
          })}</div>
          <input type="range" min="0" max="1" step="0.005" value={cursor} onChange={(e) => { setPlaying(false); setCursor(+e.target.value); }} aria-label="Move through time" />
          <div className="when"><span>{fmtIST(new Date(now - span).toISOString())}</span><span>{cursor < 1 ? fmtIST(new Date(end).toISOString()) : t('updated') + ' ' + fmtIST(new Date(now).toISOString())}</span></div>
        </div>
      </div>
    </div>
  );
}
