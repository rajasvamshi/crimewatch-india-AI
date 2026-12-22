"""CrimeWatch next-day predictions: which crime types will be reported in which places tomorrow.

What one prediction says: "at least one *new* case of <crime type> will be reported in <place>
between 00:00 and 24:00 IST on <day>", with a probability. It is about places, never people.

1. ``to_cases`` merges follow-up stories about the same case (similar headline, same state, 7 days),
   so a case that stays in the news for a week does not look like seven crimes.
2. ``Panel`` turns cases into counts per place and crime type, and builds features using only what was
   known at the moment of prediction (rolling 1/3/7/14/28-day rates, recency-weighted rate, place totals,
   nearby cases, the state's crime mix).
3. Three models are averaged: an empirical-Bayes rate (shrinks sparse places towards their state's crime
   mix), a Poisson regression and gradient-boosted trees with a Poisson loss.
4. ``backtest`` replays past days, hiding everything after each prediction time, next to two simple rules.
5. ``save_forecast`` writes the forecast to the repository before its day starts and refuses to touch it
   afterwards; ``score`` compares it with what was reported. Git history shows when each one was made.

The inputs are news and police reports, so this predicts what will be *reported*, by publication day.
"""

from __future__ import annotations

import csv
import json
import math
import re
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import numpy as np
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import PoissonRegressor
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

IST = timezone(timedelta(hours=5, minutes=30))
WINDOWS = (1, 3, 7, 14, 28)
SAME_CASE = 0.4       # headline similarity above which two stories are treated as one case
SAME_CASE_DAYS = 7
MIN_HISTORY = 8       # days of history needed before a day can be used for training
TRAIN_DAYS = 60
NEARBY_KM = 75.0
TOP_N = 25            # the predictions that are listed first and counted in the headline score
KEEP_P = 0.03         # smaller probabilities are not published or stored
FINAL_AFTER_H = 6     # hours after midnight before a day's result is final (late police releases)
EXCLUDED = {"Other crime", "Gambling"}  # too vague or too rare to say anything useful about

# How the crime was done, as stated in headlines (English + Hindi). Only patterns, never instructions.
METHODS: dict[str, list[tuple[str, str]]] = {
    "violence": [
        ("Shooting", r"\bshot\b|shooting|firing|gunn?(ed|men|man)?\b|pistol|bullet|open(ed|s)? fire|गोली|फायरिंग"),
        ("Stabbing or sharp weapon", r"stab\w*|knife|knives|hack(ed|s)?\b|slit|machete|sword|axe\b|sharp weapon|चाकू|कुल्हाड़ी|तलवार|गला रेत"),  # noqa: E501
        ("Beating", r"beat(en|ing|s)?\b|thrash\w*|lynch\w*|bludgeon\w*|\brods?\b|sticks?\b|पीट|लाठी|मारपीट"),
        ("Strangling", r"strangl\w*|smother\w*|throttl\w*|गला (घोंट|दबा)"),
        ("Poison, acid or burning", r"poison\w*|\bacid\b|set (on fire|ablaze)|burnt? alive|जहर|तेजाब|जिंदा जला"),
    ],
    "theft": [
        ("Break-in at a home or shop", r"break[- ]?in|broke into|house ?break\w*|burgl\w*|locked house|सेंध|ताला तोड़|घर में चोरी"),  # noqa: E501
        ("Snatching on the street", r"snatch\w*|bike-borne|chain\b|स्नैच|झपट|छीन"),
        ("Vehicle theft", r"(vehicle|car|bike|two-wheeler|motorcycle|auto)[- ](theft|thie\w*|lift\w*)|stolen (vehicle|car|bike)\w*|(बाइक|वाहन|कार) चोर"),  # noqa: E501
        ("Armed hold-up", r"gunpoint|knifepoint|armed|dacoit\w*|hold[- ]?up|at gun|डकैती|बंदूक|हथियार"),
        ("Theft by staff or a known person", r"(domestic )?help\b|maid|servant|employee|driver|staff|नौकर"),
        ("Temple, ATM or jewellery target", r"temple|\batm\b|jewell?er\w*|\bbank\b|gold|मंदिर|ज्वेलर|एटीएम|सोना"),
    ],
    "fraud": [
        ("Digital arrest call", r"digital arrest|डिजिटल अरेस्ट"),
        ("Investment or trading offer", r"invest\w*|trading|crypto\w*|\bipo\b|ponzi|chit fund|निवेश|ट्रेडिंग"),
        ("Fake job or visa", r"\bjobs?\b|\bvisa\b|recruit\w*|work from home|नौकरी"),
        ("Fake documents or identity", r"fake|forged?|forgery|impersonat\w*|bogus|फर्जी|नकली"),
        ("Bank, loan or KYC", r"\bbank\b|\bloans?\b|\bkyc\b|\botp\b|\bupi\b|mule|बैंक|लोन|खात"),
        ("Property or land", r"\bland\b|property|\bflats?\b|builder|plot\b|homebuy\w*|जमीन|प्लॉट"),
    ],
    "drugs": [
        ("Cannabis (ganja)", r"ganja|cannabis|marijuana|charas|hashish|गांजा|चरस"),
        ("Heroin or opium", r"heroin|smack|opium|poppy|brown sugar|chitta|हेरोइन|अफीम|चिट्टा|स्मैक|डोडा"),
        ("Synthetic drugs", r"mdma|mephedrone|\bmd\b|meth\w*|lsd|ecstasy|synthetic|cocaine|एमडी|कोकीन"),
        ("Pills, syrup or injections", r"tablets?|capsules?|syrup|codeine|tramadol|injections?|कफ सिरप|नशीली (दवा|गोली)"),  # noqa: E501
    ],
    "kidnap": [
        ("Ransom demand", r"ransom|extort\w*|फिरौती"),
        ("Child or teenager taken", r"\bchild\w*|minor|\bgirls?\b|\bboys?\b|infant|toddler|student|बच्च|नाबालिग|छात्र"),
        ("Trafficking", r"traffick\w*|तस्करी"),
    ],
}
FAMILY = {"Murder": "violence", "Assault": "violence", "Arms Act": "violence", "Domestic Violence": "violence",
          "Theft": "theft", "Robbery": "theft", "Burglary": "theft", "Snatching": "theft",
          "Fraud": "fraud", "Cyber Crime": "fraud", "Drug Offense": "drugs", "Kidnapping": "kidnap"}
_METHODS = {f: [(n, re.compile(rx, re.I)) for n, rx in rows] for f, rows in METHODS.items()}
DAYPARTS = [
    ("night", re.compile(r"\b(late[- ]night|mid ?night|overnight|at night|last night|night)\b|रात", re.I)),
    ("morning", re.compile(r"\b(early morning|morning|dawn)\b|सुबह|तड़के", re.I)),
    ("day", re.compile(r"\b(broad daylight|daylight|afternoon|noon)\b|दिनदहाड़े|दोपहर", re.I)),
    ("evening", re.compile(r"\b(evening|dusk)\b|शाम", re.I)),
]


def _dt(ts: str) -> datetime:
    return datetime.fromisoformat(ts.replace("Z", "+00:00"))


def day_number(ts: str) -> float:
    """Days since the epoch on the Indian clock, so that whole numbers are midnights IST."""
    return (_dt(ts).timestamp() + 5.5 * 3600) / 86400


def day_of(n: float) -> date:
    return date(1970, 1, 1) + timedelta(days=math.floor(n))


def number_of(d: date) -> int:
    return (d - date(1970, 1, 1)).days


def iso(now: datetime) -> str:
    return now.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def midnight(d: date) -> datetime:
    return datetime(d.year, d.month, d.day, tzinfo=IST)


# ---------------------------------------------------------------- cases

def to_cases(incidents: list[dict]) -> list[dict]:
    """City-level reports, oldest first, without follow-ups of a case already seen in the last 7 days."""
    rows = sorted((i for i in incidents if i.get("precision") != "state" and i["category"] not in EXCLUDED),
                  key=lambda i: (i["ts"], i["id"]))
    if not rows:
        return []
    t = np.array([day_number(i["ts"]) for i in rows])
    follow_up = np.zeros(len(rows), bool)
    by_state: dict[str | None, list[int]] = defaultdict(list)
    for k, i in enumerate(rows):
        if i.get("title"):
            by_state[i.get("state")].append(k)
    if by_state:
        vec = TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), sublinear_tf=True)
        try:
            vec.fit([i["title"] for i in rows if i.get("title")])
        except ValueError:  # headlines too short to compare
            by_state = {}
    for idx in by_state.values():
        x = vec.transform([rows[k]["title"] for k in idx])
        sim = (x @ x.T).tocoo()
        ti = t[idx]
        hit = (sim.data >= SAME_CASE) & (sim.col < sim.row) & (ti[sim.row] - ti[sim.col] <= SAME_CASE_DAYS)
        follow_up[np.array(idx)[np.unique(sim.row[hit])]] = True
    out = []
    for k, i in enumerate(rows):
        if follow_up[k]:
            continue
        delhi = i.get("state") == "Delhi"  # news says "Delhi" or "New Delhi", police name a district: one city
        out.append({"id": i["id"], "t": float(t[k]), "place": "Delhi" if delhi else i["place"],
                    "state": i.get("state") or "", "category": i["category"],
                    "lat": 28.6139 if delhi else i["lat"], "lon": 77.209 if delhi else i["lon"],
                    "title": i.get("title"), "url": i.get("url")})
    return out


def read_archive(path: Path) -> list[dict]:
    if not path.exists():
        return []
    with path.open(newline="", encoding="utf-8") as f:
        return [{**r, "t": float(r["t"]), "lat": float(r["lat"]), "lon": float(r["lon"]), "title": None, "url": None}
                for r in csv.DictReader(f)]


def merge_archive(archive: list[dict], cases: list[dict]) -> list[dict]:
    """Archived days win: they were settled with full history, and the live list only reaches back 30 days."""
    if not archive:
        return cases
    last = max(math.floor(c["t"]) for c in archive)
    return archive + [c for c in cases if math.floor(c["t"]) > last]


def extend_archive(path: Path, archive: list[dict], cases: list[dict], now: datetime) -> int:
    """Append each finished day once (no headlines, no links), so training history can outgrow 30 days."""
    today = number_of(now.astimezone(IST).date())
    last = max((math.floor(c["t"]) for c in archive), default=-1)
    settled = today if now - midnight(day_of(today)) >= timedelta(hours=FINAL_AFTER_H) else today - 1
    new = [c for c in cases if last < math.floor(c["t"]) < settled]
    if not new:
        return 0
    path.parent.mkdir(parents=True, exist_ok=True)
    fresh = not path.exists()
    with path.open("a", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        if fresh:
            w.writerow(["t", "place", "state", "category", "lat", "lon"])
        w.writerows([f"{c['t']:.4f}", c["place"], c["state"], c["category"], c["lat"], c["lon"]] for c in new)
    return len(new)


# ---------------------------------------------------------------- features and models

class Panel:
    """Counts of cases per (place, crime type), and features as known at a given moment."""

    def __init__(self, cases: list[dict]):
        self.t = np.array([c["t"] for c in cases])
        self.places = sorted({c["place"] for c in cases})
        self.cats = sorted({c["category"] for c in cases})
        pi, ci = {p: k for k, p in enumerate(self.places)}, {c: k for k, c in enumerate(self.cats)}
        self.p = np.array([pi[c["place"]] for c in cases])
        self.c = np.array([ci[c["category"]] for c in cases])
        self.info: dict[str, dict] = {}
        for c in cases:
            self.info.setdefault(c["place"], c)
        states = [self.info[p]["state"] for p in self.places]
        uniq = sorted(set(states))
        self.state = np.array([uniq.index(s) for s in states])
        self.n_states = len(uniq)
        lat = np.radians([self.info[p]["lat"] for p in self.places])
        lon = np.radians([self.info[p]["lon"] for p in self.places])
        x = (lon[:, None] - lon) * np.cos((lat[:, None] + lat) / 2)
        self.near = (6371 * np.hypot(x, lat[:, None] - lat) < NEARBY_KM).astype(float)
        np.fill_diagonal(self.near, 0)
        self.start = float(self.t.min())

    def count(self, a: float, b: float, weight: np.ndarray | None = None) -> np.ndarray:
        k = (self.t >= a) & (self.t < b)
        m = np.zeros((len(self.places), len(self.cats)))
        np.add.at(m, (self.p[k], self.c[k]), 1.0 if weight is None else weight[k])
        return m

    def at(self, origin: float) -> dict:
        """Everything the models may use at time `origin` (cases before it, nothing after)."""
        span = max(1.0, min(28.0, origin - self.start))
        rate = {w: self.count(origin - min(w, span), origin) / min(w, span) for w in WINDOWS}
        decay = np.exp(-(origin - self.t) * math.log(2) / 7)
        recent = self.count(-math.inf, origin, decay) / ((1 - 2 ** (-span / 7)) * 7 / math.log(2))
        month = rate[28]
        nation = month.sum(0) / max(month.sum(), 1e-9)
        in_state = np.zeros((self.n_states, len(self.cats)))
        np.add.at(in_state, self.state, month * span)
        share = (in_state + 20 * nation) / (in_state.sum(1, keepdims=True) + 20)
        total = month.sum(1, keepdims=True)
        bayes = total * (month * span + 5 * share[self.state]) / (total * span + 5)
        wide = [np.repeat(rate[w].sum(1, keepdims=True), len(self.cats), 1) for w in (1, 3, 7, 28)]
        layers = [rate[w] for w in WINDOWS] + [recent, *wide, bayes, self.near @ rate[3]]
        x = np.stack([np.log(v + 0.02) for v in layers] + [np.tile(nation, (len(self.places), 1))], -1)
        return {"x": x, "seen": month.sum(1) > 0, "average": month, "yesterday": rate[1], "bayes": bayes, "rate": rate}


def _models():
    glm = make_pipeline(StandardScaler(), PoissonRegressor(alpha=0.01, max_iter=500))
    gb = HistGradientBoostingRegressor(loss="poisson", max_iter=80, learning_rate=0.05, max_leaf_nodes=8,
                                       min_samples_leaf=100, l2_regularization=5, early_stopping=False, random_state=0)
    return glm, gb


def predict_day(panel: Panel, day: int, origin: float, cache: dict | None = None) -> dict:
    """Expected new cases per (place, crime type) on `day`, using only what was known at `origin`.

    Training repeats the same situation on earlier days: same time of day, same distance ahead.
    """
    gap = day - origin
    cache = {} if cache is None else cache
    # a training day must be over by `origin`, and have some history before it
    days = [d for d in range(math.floor(origin) - TRAIN_DAYS, math.floor(origin))
            if d - gap - panel.start >= MIN_HISTORY - 1]
    for d in [*days, day]:
        if (d, gap) not in cache:
            cache[d, gap] = panel.at(d - gap)
    now = cache[day, gap]
    seen = now["seen"]
    out = {k: np.maximum(now[k], 1e-3) for k in ("average", "yesterday", "bayes")}
    if len(days) < 3 or not seen.any():
        return {**now, "expected": out["bayes"], "members": out, "trained_on": 0, "alpha": 0.2}
    x = np.concatenate([(f := cache[d, gap])["x"][f["seen"]].reshape(-1, f["x"].shape[-1]) for d in days])
    y = np.concatenate([panel.count(d, d + 1)[cache[d, gap]["seen"]].ravel() for d in days])
    target = now["x"][seen].reshape(-1, now["x"].shape[-1])
    fitted = [np.concatenate([np.maximum(cache[d, gap]["bayes"], 1e-3)[cache[d, gap]["seen"]].ravel() for d in days])]
    for name, model in zip(("regression", "trees"), _models(), strict=True):
        m = np.full(out["bayes"].shape, 1e-3)
        m[seen] = model.fit(x, y).predict(target).reshape(-1, len(panel.cats))
        fitted.append(model.predict(x))
        out[name] = m
    return {**now, "expected": (out["bayes"] + out["regression"] + out["trees"]) / 3, "members": out,
            "trained_on": len(days), "alpha": dispersion(sum(fitted) / 3, y)}


def dispersion(mean: np.ndarray, y: np.ndarray) -> float:
    """How much more daily counts vary than pure chance (negative binomial alpha, method of moments)."""
    return float(np.clip(((y - mean) ** 2 - mean).sum() / max((mean ** 2).sum(), 1e-9), 1e-3, 2.0))


def chance(expected, alpha: float = 1e-3):
    """Chance of at least one case when `expected` are expected (never shown as a certainty).

    Crime news comes in bursts, so quiet days are more common than a Poisson model says: a negative
    binomial with the measured `alpha` keeps the percentages honest.
    """
    return np.clip(1 - (1 + alpha * np.asarray(expected, float)) ** (-1 / alpha), 0.0, 0.99)


# ---------------------------------------------------------------- measuring

def _measure(expected: np.ndarray, happened: np.ndarray, alpha: float) -> dict:
    p = np.clip(chance(expected, alpha), 1e-4, 0.99).ravel()
    y = happened.ravel() > 0
    top = np.argsort(-expected.ravel(), kind="stable")[:TOP_N]
    return {"hits": int(y[top].sum()), "brier": float(np.mean((p - y) ** 2)),
            "log_loss": float(-np.mean(np.where(y, np.log(p), np.log(1 - p))))}


def backtest(panel: Panel, now_n: float, gap: float, days: int = 10) -> dict | None:
    """Replay the last `days` full days: predict each one with the later data hidden, then check it."""
    cache: dict = {}
    rows, cal = [], defaultdict(lambda: [0, 0.0, 0])
    for d in range(math.floor(now_n) - days, math.floor(now_n)):
        if d - gap - panel.start < MIN_HISTORY + 3:
            continue
        r = predict_day(panel, d, d - gap, cache)
        seen, y = r["seen"], panel.count(d, d + 1)
        row = {"day": day_of(d).isoformat(), "cases": int(y.sum())}
        for name, m in (("model", r["expected"]), *((k, r["members"][k]) for k in ("average", "yesterday"))):
            row[name] = _measure(m[seen], y[seen], r["alpha"])
        p = chance(r["expected"][seen], r["alpha"]).ravel()
        for q, h in zip(p[p >= KEEP_P], (y[seen].ravel() > 0)[p >= KEEP_P], strict=True):
            c = cal[min(9, int(q * 10))]
            c[0] += 1
            c[1] += q
            c[2] += int(h)
        rows.append(row)
    if not rows:
        return None
    mean = {n: {"hit_rate": round(sum(r[n]["hits"] for r in rows) / (TOP_N * len(rows)), 3),
                "brier": round(float(np.mean([r[n]["brier"] for r in rows])), 5),
                "log_loss": round(float(np.mean([r[n]["log_loss"] for r in rows])), 5)}
            for n in ("model", "average", "yesterday")}
    return {"days": [{"day": r["day"], "cases": r["cases"], "hits": r["model"]["hits"],
                      "average_hits": r["average"]["hits"]} for r in rows],
            "mean": mean, "top_n": TOP_N,
            "calibration": [{"said": round(c[1] / c[0], 3), "happened": round(c[2] / c[0], 3), "n": c[0]}
                            for _, c in sorted(cal.items())]}


# ---------------------------------------------------------------- how and when

def methods_in(title: str | None, category: str) -> list[str]:
    rows = _METHODS.get(FAMILY.get(category, ""), [])
    return [n for n, rx in rows if title and rx.search(title)]


def daypart(title: str | None) -> str | None:
    return next((n for n, rx in DAYPARTS if title and rx.search(title)), None)


def patterns(cases: list[dict]) -> dict:
    """Per crime type, and per place+type: methods and times of day that headlines state."""
    how: dict[str, Counter] = defaultdict(Counter)
    when: dict[str, Counter] = defaultdict(Counter)
    for c in cases:
        for key in (c["category"], f"{c['place']}|{c['category']}"):
            how[key].update(methods_in(c.get("title"), c["category"]))
            if part := daypart(c.get("title")):
                when[key][part] += 1
    return {"how": how, "when": when}


def _how(pat: dict, place: str, category: str) -> dict | None:
    for scope, key in (("place", f"{place}|{category}"), ("india", category)):
        c = pat["how"].get(key)
        if c and sum(c.values()) >= (4 if scope == "place" else 10):
            return {"scope": scope, "n": sum(c.values()), "top": c.most_common(3)}
    return None


# ---------------------------------------------------------------- the published forecast

def make_forecast(panel: Panel, day: date, now: datetime) -> dict:
    origin = day_number(iso(now))
    r = predict_day(panel, number_of(day), origin)
    e, p = r["expected"], chance(r["expected"], r["alpha"])
    avg = r["members"]["average"]
    rows = []
    for a, b in zip(*np.where(r["seen"][:, None] & (p >= KEEP_P)), strict=True):
        rows.append({"place": panel.places[a], "category": panel.cats[b], "p": round(float(p[a, b]), 3),
                     "expected": round(float(e[a, b]), 2), "usual": round(float(chance(avg[a, b], r["alpha"])), 3),
                     "d1": int(round(r["rate"][1][a, b])),
                     "d7": int(round(r["rate"][7][a, b] * min(7.0, max(1.0, origin - panel.start))))})
    rows.sort(key=lambda x: (-x["expected"], x["place"], x["category"]))
    ranks = sorted(((float(avg[a, b]), panel.places[a], panel.cats[b])
                    for a, b in zip(*np.where(avg > 0.002), strict=True)), key=lambda x: (-x[0], x[1], x[2]))
    return {"day": day.isoformat(), "made_at": iso(now), "top_n": TOP_N, "trained_on_days": r["trained_on"],
            "expected_total": round(float(e[r["seen"]].sum())), "rows": rows,
            "simple_rule": [[pl, c] for _, pl, c in ranks[:TOP_N]]}


def save_forecast(folder: Path, fc: dict, now: datetime) -> bool:
    """Write the forecast for a future day. Once that day has started the file can never change."""
    if now >= midnight(date.fromisoformat(fc["day"])):
        raise ValueError(f"{fc['day']} has already started: its forecast is locked")
    path = folder / f"{fc['day']}.json"
    # Save at once if there is none (a later run may never happen), then refresh in the evening.
    if path.exists():
        age = now - _dt(json.loads(path.read_text(encoding="utf-8"))["made_at"])
        if now.astimezone(IST).hour < 18 or age < timedelta(minutes=90):
            return False
    folder.mkdir(parents=True, exist_ok=True)
    slim = {**fc, "rows": [[r["place"], r["category"], r["p"], r["expected"]] for r in fc["rows"]]}
    path.write_text(json.dumps(slim, ensure_ascii=False, indent=None, separators=(",", ":")).replace("],[", "],\n[")
                    + "\n", encoding="utf-8")
    return True


def load_forecast(folder: Path, day: date) -> dict | None:
    path = folder / f"{day.isoformat()}.json"
    if not path.exists():
        return None
    fc = json.loads(path.read_text(encoding="utf-8"))
    if _dt(fc["made_at"]) >= midnight(day):
        return None  # made after its day began, so it is not a prediction
    fc["rows"] = [dict(zip(("place", "category", "p", "expected"), r, strict=True)) for r in fc["rows"]]
    return fc


def score(fc: dict, cases: list[dict], now: datetime) -> dict:
    """What happened to each of the top predictions, and what was reported that they missed."""
    n = number_of(date.fromisoformat(fc["day"]))
    found: dict[tuple, list[dict]] = defaultdict(list)
    for c in cases:
        if n <= c["t"] < n + 1:
            found[c["place"], c["category"]].append(c)
    link = lambda c: {"title": c.get("title"), "url": c.get("url")}  # noqa: E731
    top = [{"place": r["place"], "category": r["category"], "p": r["p"], "reported": len(hit),
            "examples": [link(c) for c in hit[:2]]}
           for r in fc["rows"][:fc["top_n"]] for hit in [found.get((r["place"], r["category"]), [])]]
    said = {(r["place"], r["category"]): r["p"] for r in fc["rows"]}
    top_keys = {(r["place"], r["category"]) for r in top}
    missed = sorted((k for k in found if k not in top_keys), key=lambda k: (-len(found[k]), said.get(k, 0), k))
    out = {"day": fc["day"], "made_at": fc["made_at"], "checked_at": iso(now),
           "final": now >= midnight(day_of(n + 1)) + timedelta(hours=FINAL_AFTER_H),
           "cases": sum(map(len, found.values())), "top_n": fc["top_n"],
           "hits": sum(r["reported"] > 0 for r in top), "expected_hits": round(sum(r["p"] for r in top), 1),
           "simple_hits": sum(tuple(k) in found for k in fc["simple_rule"]),
           "listed_cases": sum(len(v) for k, v in found.items() if k in said), "top": top,
           "missed": [{"place": k[0], "category": k[1], "p": said.get(k, 0), "reported": len(found[k]),
                       "examples": [link(c) for c in found[k][:1]]} for k in missed[:8]]}
    rows = list(said.items())
    out["brier"] = round(sum((p - (k in found)) ** 2 for k, p in rows) / max(1, len(rows)), 5)
    return out


def build(incidents: list[dict], folder: Path, now: datetime) -> dict:
    """One hourly run: forecast tomorrow, save it, check today and yesterday, update the record."""
    live = to_cases(incidents)
    archive = read_archive(folder / "cases.csv")
    cases = merge_archive(archive, live)
    if len(cases) < 50:
        return {"status": "not enough data", "generated_at": iso(now)}
    today = now.astimezone(IST).date()
    tomorrow = today + timedelta(days=1)
    now_n = day_number(iso(now))
    panel = Panel([c for c in cases if c["t"] <= now_n and c["t"] >= now_n - TRAIN_DAYS - 30])

    fc = make_forecast(panel, tomorrow, now)
    save_forecast(folder, fc, now)

    # Results: a finished day is scored once and kept, because reports older than 30 days are dropped.
    path = folder / "results.json"
    results = json.loads(path.read_text(encoding="utf-8")) if path.exists() else []
    done = {r["day"] for r in results}
    # Score against the live list: it still has the headlines and links that show what was reported.
    for k in range(7, 0, -1):
        d = today - timedelta(days=k)
        old = load_forecast(folder, d) if d.isoformat() not in done else None
        if old and (s := score(old, live, now))["final"]:
            results.append(s)
    results.sort(key=lambda r: r["day"])
    if results:
        path.write_text(json.dumps(results, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    extend_archive(folder / "cases.csv", archive, live, now)

    pat = patterns([c for c in live if c["t"] >= now_n - 28])
    for r in fc["rows"]:
        i = panel.info[r["place"]]
        r.update(state=i["state"], lat=i["lat"], lon=i["lon"])
        r["how"] = _how(pat, r["place"], r["category"])
    current = load_forecast(folder, today)
    yesterday = today - timedelta(days=1)
    waiting = load_forecast(folder, yesterday) if yesterday.isoformat() not in {r["day"] for r in results} else None
    return {
        "status": "ok", "generated_at": iso(now), "locks_at": iso(midnight(tomorrow)),
        "tomorrow": fc,
        "today": score(current, live, now) if current else None,
        "checking": score(waiting, live, now) if waiting else None,
        "results": results[-30:],
        "backtest": backtest(panel, now_n, number_of(tomorrow) - now_n),
        "when": {c: dict(pat["when"][c]) for c in panel.cats if sum(pat["when"][c].values()) >= 10},
        "history_days": round(now_n - panel.start, 1), "cases_used": int(len(panel.t)),
    }
