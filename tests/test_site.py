"""Tests of the site's own build: the AOI import, the crosswalk rules and the tables they write.

    python -m pytest tests
"""

from __future__ import annotations

import csv
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))

import build_site  # noqa: E402
import import_aoi  # noqa: E402


def square(fid: int, name: str, lat: float, lon: float, half: float = 0.05, tier: int = 1) -> dict:
    ring = [[lon - half, lat - half], [lon + half, lat - half], [lon + half, lat + half], [lon - half, lat + half],
            [lon - half, lat - half]]
    pid = build_site.slug(name) if name else f"fid-{fid}"
    return {"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [ring]},
            "properties": {"id": pid, "fid": fid, "name": name, "tier": tier, "lat": lat, "lon": lon}}


def zone(zid: str, vid: str, name: str, lat: float, lon: float, tier: str = "highres") -> dict:
    return {"zone_id": zid, "volcano_id": vid, "name": name, "lat": str(lat), "lon": str(lon), "tier": tier}


def test_slug_is_the_monitor_s():
    assert build_site.slug("Hunga Tonga-Hunga Ha'apai") == "hunga-tonga-hunga-ha-apai"
    assert build_site.slug("Tofua Arc at 21.3°S") == "tofua-arc-at-21-3s"
    assert build_site.slug("Niuafo'ou") == "niuafo-ou"
    assert import_aoi.slug("Showa Ioto (Kikai)") == build_site.slug("Showa Ioto (Kikai)") == "showa-ioto-kikai"


def test_crosswalk_rules():
    areas = build_site.Areas([square(1, "Kavachi", -9.0, 157.97), square(2, "", -9.3, 157.97, half=0.02),
                              square(3, "Big", 10.0, 170.0, half=1.0), square(4, "Small", 10.0, 170.0, half=0.1)])
    vols = {"V1": {"name": "Kavachi", "lat": "-9.0", "lon": "157.97"},
            "V2": {"name": "Faraway", "lat": "40", "lon": "10"},
            "V3": {"name": "Nested", "lat": "10", "lon": "170"}}
    zones = [zone("V1-A", "V1", "Kavachi 山頂", -9.0, 157.97),
             zone("V1-S", "V1", "北 2026 swarm", -8.75, 157.97),         # outside, unnamed: a swarm stays with its volcano
             zone("V1-B", "V1", "Kavachi 南", -9.345, 157.97),           # 2.8 km from the unnamed polygon
             zone("V2-A", "V2", "Faraway 山頂", 40.0, 10.0),
             zone("V3-A", "V3", "Nested 山頂", 10.0, 170.0)]
    out = build_site.place_legacy(areas, zones, vols, {})
    assert out["V1-A"][:2] == ("kavachi", "inside")
    assert out["V1-S"][:2] == ("kavachi", "same_volcano")
    assert out["V1-B"][:2] == ("fid-2", "nearest")
    assert out["V2-A"][:2] == (None, "none")
    assert out["V3-A"][:2] == ("small", "inside")              # the smallest polygon that holds it
    over = build_site.place_legacy(areas, zones, vols, {"V1-B": "kavachi"})
    assert over["V1-B"][:2] == ("kavachi", "override")


def test_point_placement_of_lowres_only_volcanoes():
    areas = build_site.Areas([square(1, "Monowai", -25.9, -177.2)])
    assert build_site.place_point(areas, {"name": "Monowai", "lat": "-25.9", "lon": "-177.2"}, None)[:2] == ("monowai", "inside")
    assert build_site.place_point(areas, {"name": "X", "lat": "-20", "lon": "-170"}, None)[:2] == (None, "none")
    assert build_site.place_point(areas, {"name": "X", "lat": "-20", "lon": "-170"}, "monowai")[:2] == ("monowai", "override")


def test_date_line():
    # A polygon east of 180 and a point given west of it.
    areas = build_site.Areas([square(1, "Across", -20.0, 179.98, half=0.05)])
    assert areas.containing(-20.0, -179.99) == 0


def read(path: Path) -> list[dict]:
    with open(path, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def test_built_site_tables_agree():
    aoi = json.loads((ROOT / "db" / "aoi.geojson").read_text(encoding="utf-8"))
    areas = {r["area_id"]: r for r in read(ROOT / "db" / "areas.csv")}
    assert {f["properties"]["id"] for f in aoi["features"]} <= set(areas)
    cross = read(ROOT / "db" / "crosswalk.csv")
    assert all(r["area_id"] in areas for r in cross)
    legacy_zones = {z["zone_id"] for z in read(ROOT / "db" / "legacy" / "zones.csv")}
    assert legacy_zones == {r["zone_id"] for r in cross if r["source"] == "legacy"}
    index = json.loads((ROOT / "db" / "index.json").read_text(encoding="utf-8"))
    hidden = json.loads((ROOT / "db" / "legacy_hidden.json").read_text(encoding="utf-8"))["episodes"]
    assert sum(len(a["episodes"]) for a in index["areas"]) + len(hidden) == len(read(ROOT / "db" / "legacy" / "episodes.csv"))
    names = read(ROOT / "curation" / "area_names.csv")
    assert all(r["area_id"] in areas for r in names)
