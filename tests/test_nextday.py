import json
import random
import urllib.error
from datetime import date, datetime, timedelta, timezone

import pytest

from src.crimewatch import nextday as nd
from src.crimewatch import site_data

NOW = datetime(2026, 12, 22, 6, 0, tzinfo=timezone.utc)  # 11:30 IST on 22 December
PLACES = [("Pune, Maharashtra", "Maharashtra", 18.52, 73.86, 3.0),
          ("Nagpur, Maharashtra", "Maharashtra", 21.15, 79.09, 0.4),
          ("Patna, Bihar", "Bihar", 25.61, 85.14, 1.0), ("Gaya, Bihar", "Bihar", 24.79, 85.0, 0.2)]


def inc(ts, place=PLACES[0], cat="Murder", title=None, **kw):
    ts = ts.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    return {"id": f"{ts}{place[0]}{cat}{title}{kw}", "ts": ts, "category": cat, "place": place[0], "state": place[1],
            "lat": place[2], "lon": place[3], "precision": "city", "title": title, "url": "https://ex.in/x",
            "origin": "news", **kw}


@pytest.fixture(scope="module")
def month():
    rnd = random.Random(4)
    out = []
    for d in range(27):
        for p in PLACES:
            for cat, k in (("Murder", 1.0), ("Fraud", 0.5)):
                for _ in range(sum(rnd.random() < p[4] * k / 6 for _ in range(6))):
                    out.append(inc(NOW - timedelta(days=d, minutes=rnd.randrange(1, 1400)), p, cat))
    return out


def test_follow_ups_are_one_case_and_vague_reports_are_left_out():
    t = NOW - timedelta(days=3)
    a = "Pune builder shot dead outside his office in Kothrud, two suspects flee"
    b = "Pune builder shot dead outside his office in Kothrud: police arrest two suspects"
    rows = [inc(t, title=a), inc(t + timedelta(days=1), title=b), inc(t, title="Woman stabbed at Hadapsar market"),
            inc(t, PLACES[2], title=a),  # another state: not the same case
            inc(t, precision="state"), inc(t, cat="Other crime")]
    cases = nd.to_cases(rows)
    assert len(cases) == 3 and b not in [c["title"] for c in cases]


def test_delhi_is_one_city():
    a = inc(NOW, ("New Delhi, Delhi", "Delhi", 28.6, 77.2, 1))
    b = inc(NOW, ("Rohini district, Delhi", "Delhi", 28.7, 77.1, 1), precision="district")
    assert {c["place"] for c in nd.to_cases([a, b])} == {"Delhi"}


def test_days_follow_the_indian_clock():
    assert nd.day_of(nd.day_number("2026-12-22T18:29:00Z")) == date(2026, 12, 22)
    assert nd.day_of(nd.day_number("2026-12-22T18:30:00Z")) == date(2026, 12, 23)


def test_features_ignore_the_future(month):
    cases = nd.to_cases(month)
    origin = nd.day_number("2026-12-15T06:00:00Z")
    full = nd.Panel(cases)
    # same places and crime types, but later cases all moved to one cell: features at `origin` must not change
    cell = {"place": "Pune, Maharashtra", "category": "Murder"}
    moved = nd.Panel([c if c["t"] < origin else {**c, **cell} for c in cases])
    assert full.places == moved.places
    assert (full.at(origin)["x"] == moved.at(origin)["x"]).all()


def test_forecast_ranks_the_busy_city_first(month, tmp_path):
    out = nd.build(month, tmp_path, NOW)
    assert out["status"] == "ok" and out["tomorrow"]["day"] == "2026-12-23"
    top = out["tomorrow"]["rows"][0]
    assert (top["place"], top["category"]) == ("Pune, Maharashtra", "Murder")
    assert all(0 < r["p"] <= 0.99 for r in out["tomorrow"]["rows"])
    assert out["today"] is None  # nothing was saved before today began
    assert out["backtest"]["mean"]["model"]["log_loss"] < out["backtest"]["mean"]["yesterday"]["log_loss"]
    json.dumps(out)


def fc(day="2026-12-23", made=NOW):
    row = {"place": "Pune, Maharashtra", "category": "Murder", "p": 0.8, "expected": 1.6}
    return {"day": day, "made_at": nd.iso(made), "top_n": 25, "rows": [row, {**row, "category": "Fraud", "p": 0.4}],
            "simple_rule": [["Pune, Maharashtra", "Murder"]]}


def test_a_forecast_is_locked_once_its_day_starts(tmp_path):
    assert nd.save_forecast(tmp_path, fc(), NOW)
    assert not nd.save_forecast(tmp_path, fc(), NOW + timedelta(hours=2))  # refreshed only in the evening
    evening = NOW + timedelta(hours=11)
    assert nd.save_forecast(tmp_path, fc(made=evening), evening)
    with pytest.raises(ValueError, match="locked"):
        nd.save_forecast(tmp_path, fc(), nd.midnight(date(2026, 12, 23)))
    assert nd.load_forecast(tmp_path, date(2026, 12, 23))["made_at"] == nd.iso(evening)


def test_a_forecast_made_too_late_is_not_counted(tmp_path):
    (tmp_path / "2026-12-22.json").write_text(json.dumps(fc("2026-12-22", NOW)))
    assert nd.load_forecast(tmp_path, date(2026, 12, 22)) is None


def test_score_counts_hits_misses_and_surprises():
    day = datetime(2026, 12, 23, 10, tzinfo=nd.IST)
    cases = nd.to_cases([inc(day), inc(day + timedelta(hours=1)), inc(day, PLACES[2], "Theft"),
                         inc(day + timedelta(days=1), cat="Fraud")])  # the day after: does not count
    early = nd.score(fc(), cases, day + timedelta(hours=3))
    assert not early["final"] and early["hits"] == 1 and early["simple_hits"] == 1 and early["cases"] == 3
    assert [(m["place"], m["p"]) for m in early["missed"]] == [("Patna, Bihar", 0)]
    assert nd.score(fc(), cases, nd.midnight(date(2026, 12, 24)) + timedelta(hours=6))["final"]


def test_two_runs_a_day_apart_produce_one_permanent_result(month, tmp_path):
    nd.build(month, tmp_path, NOW)
    later = NOW + timedelta(days=2)  # 24 December, 11:30 IST: the 23rd is over
    more = month + [inc(datetime(2026, 12, 23, 9, tzinfo=nd.IST))]
    out = nd.build(more, tmp_path, later)
    assert [r["day"] for r in out["results"]] == ["2026-12-23"] and out["results"][0]["hits"] >= 1
    saved = (tmp_path / "results.json").read_text()
    size = len(nd.read_archive(tmp_path / "cases.csv"))
    nd.build(more[:-1], tmp_path, later + timedelta(hours=1))
    assert (tmp_path / "results.json").read_text() == saved
    assert len(nd.read_archive(tmp_path / "cases.csv")) == size  # no day is archived twice


def test_methods_and_time_of_day_come_from_headlines():
    assert nd.methods_in("Trader shot dead at gunpoint late night in Patna", "Murder") == ["Shooting"]
    assert nd.methods_in("Techie loses Rs 20 lakh in digital arrest", "Cyber Crime") == ["Digital arrest call"]
    assert nd.daypart("Trader shot dead late night") == "night" and nd.daypart("Trader shot dead") is None


def test_a_model_fault_does_not_stop_the_site(monkeypatch, tmp_path):
    monkeypatch.setattr(nd, "build", lambda *a: 1 / 0)
    assert site_data.next_day([], tmp_path, NOW)["status"] == "error"


def test_a_failed_download_never_becomes_an_empty_history(monkeypatch):
    monkeypatch.setattr(site_data.time, "sleep", lambda s: None)

    def fail(code):
        def go(*a, **k):
            raise urllib.error.HTTPError("https://x", code, "no", None, None)
        return go
    monkeypatch.setattr(site_data.urllib.request, "urlopen", fail(404))
    assert site_data._load_json("https://x/a.json", []) == []
    monkeypatch.setattr(site_data.urllib.request, "urlopen", fail(503))
    with pytest.raises(RuntimeError):
        site_data._load_json("https://x/a.json", [])
