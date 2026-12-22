"""Assigns each incident to an Indian district, using the LGD district boundaries shipped with the site.

Boundaries: Local Government Directory (Ministry of Panchayati Raj), simplified, in
``web/public/data/india_districts.geojson``. Pure Python (bounding-box filter + ray casting), so no GIS
libraries are needed in the hourly job. Points placed only at state level, or at a city that is a whole state
("Delhi"), are not assigned, because their centre says nothing about the district.
"""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

DEFAULT = Path(__file__).resolve().parents[2] / "web" / "public" / "data" / "india_districts.geojson"


def _in_ring(x: float, y: float, ring: list) -> bool:
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def _in_polygon(x: float, y: float, poly: list) -> bool:
    return _in_ring(x, y, poly[0]) and not any(_in_ring(x, y, hole) for hole in poly[1:])


@lru_cache(maxsize=2)
def _index(path: str) -> list[tuple]:
    data = json.loads(Path(path).read_text())
    out = []
    for f in data["features"]:
        g = f["geometry"]
        polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        xs = [p[0] for poly in polys for p in poly[0]]
        ys = [p[1] for poly in polys for p in poly[0]]
        out.append(((min(xs), min(ys), max(xs), max(ys)), polys, f["properties"]["name"], f["properties"]["state"]))
    return out


def locate(lon: float, lat: float, path: Path = DEFAULT) -> tuple[str, str] | None:
    """(district, state) containing the point, or None."""
    for (x0, y0, x1, y1), polys, name, state in _index(str(path)):
        if x0 <= lon <= x1 and y0 <= lat <= y1 and any(_in_polygon(lon, lat, p) for p in polys):
            return name, state
    return None


def tag(incidents: list[dict], path: Path = DEFAULT) -> list[dict]:
    """Adds ``district`` and ``district_state`` to incidents placed at city or district level, in place."""
    if not Path(path).exists():
        return incidents
    for i in incidents:
        # A state-level point, or a city that is a whole state ("Delhi"), sits at a centre that says nothing
        # about which district the report came from.
        whole_state = (i.get("place") or "").split(",")[0].strip() == i.get("state")
        if i.get("precision") == "state" or whole_state or i.get("lat") is None:
            i.pop("district", None)
            i.pop("district_state", None)
            continue
        hit = locate(i["lon"], i["lat"], path)
        if hit:
            # district_state comes from the boundary file; news feeds sometimes still say "Andhra Pradesh" for Telangana
            i["district"], i["district_state"] = hit
        else:
            i.pop("district", None)
            i.pop("district_state", None)
    return incidents
