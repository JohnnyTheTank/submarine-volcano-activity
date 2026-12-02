"""Tie the records to the author's current areas of interest and write the site's index.

    python tools/build_site.py

Reads db/aoi.geojson (tools/import_aoi.py), the frozen archive of the first system under
db/legacy/, the live part written by the monitoring system under db/live/ (zones.json, index.json),
curation/crosswalk_overrides.csv and curation/area_names.csv. Writes

    db/crosswalk.csv   every record zone (archive and live) and the area it is shown under
    db/areas.csv       one row per area: the polygons of the AOI, and the archive's volcanoes that
                       fall in none of them
    db/index.json      what the map page needs: areas with their archive episodes
    db/legacy_hidden.json  the archive's episodes the current monitor's record repeats (below)
    db/meta.json       the stamp of the build and the counts

Records keep the zone ids they were made with; only this crosswalk says where they are shown, so
a new version of the AOI needs nothing but import_aoi.py and this tool. Rules for a zone of the
archive (its circle's centre), first that applies:

1. an override in curation/crosswalk_overrides.csv;
2. the centre lies in a polygon (the smallest, if several);
3. the zone's name names an area within 30 km (e.g. "Vulkanolog 海山" -> vulkanolog);
4. a polygon named like the volcano within 15 km;
5. the nearest polygon within 5 km;
6. another zone of the same volcano was placed: the area of its main zone (swarm centroids, outer
   vents), so that a volcano's record is not split between an area and the archive;
7. none: the volcano is shown as an area of its own (kind "legacy"), as the archive drew it.

The low-resolution zone of a volcano (W-<volcano>) goes with the volcano's main zone (-A, else
the first one placed). A volcano of the low-resolution survey only is placed by its position with
rules 1, 2, 4, 5 and 7. A live zone goes to the area of the same id, else to the area its
centroid lies in.

Where the current monitor's record repeats the archive's, the archive's is not shown (the author,
2026-12-01): a pass of an archive zone whose centre lies in the area (rule "inside") is repeated
when the live record of the area has a pass of the same satellite on the same day; an archive
episode is repeated when every one of its alert passes is an alert of the live record too (where
the live record measures the same water below its threshold, the archive's episode and the author's
verdict on it stay, with their passes); a low-resolution day when the area's live low-resolution
record has the same day. The pages hide the repeated passes and days
themselves (assets/js/data.js); the repeated episodes are listed in db/legacy_hidden.json and left
out of db/index.json. The archive's passes that the live record lacks stay (Sentinel-2 of 2015 to
2018, which Earth Engine holds only in part). Run this again after a hindcast is published.
"""

from __future__ import annotations

import csv
import datetime as dt
import json
import math
import re
import sys
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

import shapely
import shapely.ops
from shapely.geometry import Point, shape

ROOT = Path(__file__).resolve().parents[1]
DB = ROOT / "db"
LEGACY = DB / "legacy"
LIVE = DB / "live"
CLASSES = ["known", "likely", "possible", "recurrent", "airborne", "undetermined", "nonvolcanic", "unreviewed"]
NAME_KM, VOLCANO_NAME_KM, NEAR_KM = 30.0, 15.0, 5.0
AREA_COLS = ["area_id", "kind", "name", "name_ja", "tier", "status", "excluded_reason", "tier_note", "name_source",
             "top_elev_m", "top_elev_src", "origin", "lat", "lon", "area_km2", "legacy_volcanoes", "gvp_numbers",
             "countries", "live_zones", "summary_en", "summary_ja", "neighbour_volcanoes"]
CROSS_COLS = ["source", "zone_id", "volcano_id", "area_id", "rule", "distance_km"]


def read(path: Path) -> list[dict]:
    if not path.exists():
        return []
    with open(path, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def write(path: Path, rows: list[dict], cols: list[str]) -> None:
    with open(path, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=cols, lineterminator="\n", extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)


def slug(s: str) -> str:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def shifted(lon: float, ref: float) -> float:
    """lon moved by 360 deg to the side of ref (polygons and points across the date line)."""
    while lon - ref > 180:
        lon -= 360
    while lon - ref < -180:
        lon += 360
    return lon


class Areas:
    def __init__(self, feats: list[dict]):
        self.feats = feats
        self.geoms = [shape(f["geometry"]) for f in feats]
        self.props = [f["properties"] for f in feats]
        self.by_id = {p["id"]: i for i, p in enumerate(self.props)}
        self.size = [g.area for g in self.geoms]

    def point(self, lat: float, lon: float, i: int) -> Point:
        return Point(shifted(lon, self.props[i]["lon"]), lat)

    def containing(self, lat: float, lon: float) -> int | None:
        hits = [i for i, g in enumerate(self.geoms) if g.contains(self.point(lat, lon, i))]
        return min(hits, key=lambda i: self.size[i]) if hits else None

    def dist(self, lat: float, lon: float, i: int) -> float:
        p = self.point(lat, lon, i)
        a, b = shapely.ops.nearest_points(p, self.geoms[i])
        dx = (b.x - a.x) * 111.32 * math.cos(math.radians(lat))
        return math.hypot(dx, (b.y - a.y) * 110.57)

    def nearest(self, lat: float, lon: float, within: float, ids: list[int] | None = None) -> tuple[int | None, float]:
        cand = ids if ids is not None else range(len(self.geoms))
        best, bd = None, within
        for i in cand:
            if abs(self.props[i]["lat"] - lat) > 2:
                continue
            d = self.dist(lat, lon, i)
            if d <= bd:
                best, bd = i, d
        return best, bd

    def named(self, text: str) -> list[int]:
        """Areas whose (slugged) name appears as a word sequence in text."""
        s = "-" + slug(text) + "-"
        return [i for i, p in enumerate(self.props) if p["name"] and len(p["id"]) >= 4 and f"-{p['id']}-" in s]


def place_legacy(areas: Areas, zones: list[dict], volcanoes: dict[str, dict], overrides: dict[str, str]) -> dict[str, tuple]:
    """zone_id -> (area id or None, rule, km) for the archive's high-resolution zones."""
    hi = [z for z in zones if z["tier"] == "highres"]
    out: dict[str, tuple] = {}
    for z in hi:
        if z["zone_id"] in overrides:
            out[z["zone_id"]] = (overrides[z["zone_id"]] or None, "override", "")
    for z in hi:
        if z["zone_id"] in out:
            continue
        lat, lon = float(z["lat"]), float(z["lon"])
        i = areas.containing(lat, lon)
        if i is not None:
            out[z["zone_id"]] = (areas.props[i]["id"], "inside", "0")
            continue
        named = areas.named(z["name"])
        i, d = areas.nearest(lat, lon, NAME_KM, named) if named else (None, 0)
        if i is not None:
            out[z["zone_id"]] = (areas.props[i]["id"], "zone_name", f"{d:.1f}")
    for z in hi:                                     # 4 and 5: by the volcano's name, or very near
        if z["zone_id"] in out:
            continue
        lat, lon = float(z["lat"]), float(z["lon"])
        v = volcanoes.get(z["volcano_id"], {})
        named = areas.named(v.get("name", "")) if v else []
        i, d = areas.nearest(lat, lon, VOLCANO_NAME_KM, named) if named else (None, 0)
        if i is not None:
            out[z["zone_id"]] = (areas.props[i]["id"], "volcano_name", f"{d:.1f}")
            continue
        if z["zone_id"].endswith("-S"):
            continue                                 # a swarm centroid stays with its volcano (rule 6)
        i, d = areas.nearest(lat, lon, NEAR_KM)
        if i is not None:
            out[z["zone_id"]] = (areas.props[i]["id"], "nearest", f"{d:.1f}")
    for z in hi:                                     # 6: with the other zones of the volcano
        if z["zone_id"] in out:
            continue
        placed = {o["zone_id"]: out[o["zone_id"]][0] for o in hi
                  if o["volcano_id"] == z["volcano_id"] and o["zone_id"] in out and out[o["zone_id"]][0]}
        if placed:
            main = placed.get(f"{z['volcano_id']}-A") or next(iter(placed.values()))
            out[z["zone_id"]] = (main, "same_volcano", "")
        else:
            out[z["zone_id"]] = (None, "none", "")
    return out


def place_point(areas: Areas, v: dict, override: str | None) -> tuple:
    """(area id or None, rule, km) for a volcano of the archive that has low-resolution days only."""
    if override is not None:
        return override or None, "override", ""
    lat, lon = float(v["lat"]), float(v["lon"])
    i = areas.containing(lat, lon)
    if i is not None:
        return areas.props[i]["id"], "inside", "0"
    named = areas.named(v.get("name", ""))
    i, d = areas.nearest(lat, lon, VOLCANO_NAME_KM, named) if named else (None, 0)
    if i is not None:
        return areas.props[i]["id"], "volcano_name", f"{d:.1f}"
    i, d = areas.nearest(lat, lon, NEAR_KM)
    if i is not None:
        return areas.props[i]["id"], "nearest", f"{d:.1f}"
    return None, "none", ""


def repeated(cross: list[dict], episodes: list[dict]) -> tuple[set[str], dict[str, list[str]]]:
    """The archive episodes the live record repeats, and per area the archive zones inside it whose
    passes the live record can repeat (see the module's text)."""
    live_of: dict[str, list[str]] = defaultdict(list)
    for c in cross:
        if c["source"] == "live":
            live_of[c["area_id"]].append(c["zone_id"])
    # The live record's alerts (an archive episode is repeated only where the live record alerts on
    # the same passes too: where it does not, the archive's episode and the author's verdict on it stay).
    seen: dict[str, set[tuple[str, str]]] = {}
    low: dict[str, set[str]] = {}
    for aid, zs in live_of.items():
        keys: set[tuple[str, str]] = set()
        days: set[str] = set()
        for z in zs:
            keys |= {(r["time"][:10], r["sat"]) for r in read(LIVE / "passes" / f"{z}.csv") if r["level"] in ("L2", "L3")}
            days |= {r["date"] for r in read(LIVE / "lowres" / f"{z}.csv") if r["level"] in ("L2", "L3")}
        if keys:
            seen[aid] = keys
        if days:
            low[aid] = days
    inside: dict[str, list[str]] = defaultdict(list)
    area_of: dict[str, str] = {}
    for c in cross:
        if c["source"] == "legacy" and c["rule"] == "inside" and c["area_id"] in seen:
            inside[c["area_id"]].append(c["zone_id"])
            area_of[c["zone_id"]] = c["area_id"]
        if c["source"] == "legacy" and c["zone_id"].startswith("W-") and c["area_id"] in low:
            area_of[c["zone_id"]] = c["area_id"]
    passes: dict[str, list[dict]] = {}
    lowres: dict[str, list[dict]] = {}
    hidden: set[str] = set()
    for e in episodes:
        aid = area_of.get(e["zone_id"]) or area_of.get(e["zone_id"].removesuffix("-LS"))
        if aid is None:
            continue
        vid = e["volcano_id"]
        if e["tier"] == "lowres":
            if vid not in lowres:
                lowres[vid] = read(LEGACY / "lowres" / f"{vid}.csv")
            alert = [d["date"] for d in lowres[vid] if e["start"] <= d["date"] <= e["end"] and d["level"] in ("L2", "L3")]
            if alert and all(d in low[aid] for d in alert):
                hidden.add(e["episode_id"])
            continue
        if vid not in passes:
            passes[vid] = read(LEGACY / "passes" / f"{vid}.csv")
        alert = [(p["time"][:10], p["sat"]) for p in passes[vid]
                 if p["episode_id"] == e["episode_id"] and p["level"] in ("L2", "L3")]
        if alert and all(k in seen[aid] for k in alert):
            hidden.add(e["episode_id"])
    return hidden, {a: sorted(z) for a, z in sorted(inside.items())}


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    aoi = json.loads((DB / "aoi.geojson").read_text(encoding="utf-8"))
    areas = Areas(aoi["features"])
    volcanoes = {v["volcano_id"]: v for v in read(LEGACY / "volcanoes.csv")}
    zones = read(LEGACY / "zones.csv")
    episodes = read(LEGACY / "episodes.csv")
    summaries = {r["volcano_id"]: r for r in read(ROOT / "curation" / "volcano_summaries.csv")}
    overrides = {r["zone_id"]: r["area_id"] for r in read(ROOT / "curation" / "crosswalk_overrides.csv")}
    # Japanese name and country of an area that the archive does not name (curation/area_names.csv).
    names = {r["area_id"]: r for r in read(ROOT / "curation" / "area_names.csv")}
    live_zones = json.loads((LIVE / "zones.json").read_text(encoding="utf-8")) if (LIVE / "zones.json").exists() else {}
    live_index = json.loads((LIVE / "index.json").read_text(encoding="utf-8")) if (LIVE / "index.json").exists() else {}

    placed = place_legacy(areas, zones, volcanoes, overrides)
    cross: list[dict] = []
    zone_area: dict[str, str] = {}
    legacy_areas: dict[str, dict] = {}
    for z in zones:
        if z["tier"] != "highres":
            continue
        aid, rule, d = placed[z["zone_id"]]
        if aid is None:
            aid = z["volcano_id"]                    # the volcano becomes an area of its own
            legacy_areas.setdefault(aid, volcanoes[z["volcano_id"]])
            rule = "legacy_area"
        zone_area[z["zone_id"]] = aid
        cross.append(dict(source="legacy", zone_id=z["zone_id"], volcano_id=z["volcano_id"], area_id=aid, rule=rule,
                          distance_km=d))
    for z in zones:
        if z["tier"] != "lowres":
            continue
        vid = z["volcano_id"]
        main = zone_area.get(f"{vid}-A") or next((zone_area[o["zone_id"]] for o in zones
                                                  if o["volcano_id"] == vid and o["zone_id"] in zone_area), None)
        rule, d = "main_zone", ""
        if main is None:                             # a volcano of the low-resolution survey only: by its position
            main, rule, d = place_point(areas, volcanoes[vid], overrides.get(z["zone_id"]))
            if main is None:
                main, rule = vid, "legacy_area"
                legacy_areas.setdefault(vid, volcanoes[vid])
        zone_area[z["zone_id"]] = main
        cross.append(dict(source="legacy", zone_id=z["zone_id"], volcano_id=vid, area_id=main, rule=rule, distance_km=d))
    for zid, info in sorted((live_zones.get("zones") or {}).items()):
        if zid in areas.by_id:
            aid, rule = zid, "same_id"
        else:
            i = areas.containing(info["lat"], info["lon"])
            aid, rule = (areas.props[i]["id"], "inside") if i is not None else (zid, "none")
        cross.append(dict(source="live", zone_id=zid, volcano_id="", area_id=aid, rule=rule, distance_km=""))
    for zid in sorted((live_index.get("zones") or {})):
        if not any(c["source"] == "live" and c["zone_id"] == zid for c in cross):
            cross.append(dict(source="live", zone_id=zid, volcano_id="", area_id=zid if zid in areas.by_id else zid,
                              rule="same_id" if zid in areas.by_id else "none", distance_km=""))
    write(DB / "crosswalk.csv", sorted(cross, key=lambda r: (r["source"], r["area_id"], r["zone_id"])), CROSS_COLS)

    # Areas: legacy volcanoes and live zones per area.
    by_area_vol: dict[str, list[str]] = defaultdict(list)
    for c in cross:
        if c["source"] == "legacy" and c["volcano_id"] not in by_area_vol[c["area_id"]]:
            by_area_vol[c["area_id"]].append(c["volcano_id"])
    by_area_live: dict[str, list[str]] = defaultdict(list)
    for c in cross:
        if c["source"] == "live":
            by_area_live[c["area_id"]].append(c["zone_id"])
    excluded = live_zones.get("excluded") or {}
    live_info = live_zones.get("zones") or {}
    monitored = set(live_info.keys())

    def status(aid: str, tier) -> str:
        zs = by_area_live.get(aid) or ([aid] if aid in monitored else [])
        if zs:
            # Zones looked at once over a past year (Tier 3-4, zones.json check "screening") are not
            # monitored: the area is "screened" unless one of its zones is checked every week.
            if all((live_info.get(z) or {}).get("check") == "screening" for z in zs):
                return "screened"
            return "monitored"
        if aid in excluded:
            return "excluded"
        return "archive" if tier is None else "not_monitored"

    hidden, inside = repeated(cross, episodes)
    (DB / "legacy_hidden.json").write_text(json.dumps(dict(episodes=sorted(hidden), zones=inside), ensure_ascii=False,
                                                       separators=(",", ":")) + "\n", encoding="utf-8")
    rows, index_areas = [], []
    eps_by_area: dict[str, list] = defaultdict(list)
    for e in episodes:
        if e["episode_id"] in hidden:
            continue
        aid = zone_area.get(e["zone_id"]) or zone_area.get(f"{e['volcano_id']}-A") or e["volcano_id"]
        eps_by_area[aid].append([e["start"], e["end"], CLASSES.index(e["class"])])
    # An archive volcano whose zone lies in an area that is another volcano's (curation/area_neighbours.csv):
    # its records stay in the area, its GVP number, summary and eruptions are not the area's.
    neighbours: dict[str, set[str]] = defaultdict(set)
    for r in read(ROOT / "curation" / "area_neighbours.csv"):
        neighbours[r["area_id"]].add(r["volcano_id"])
    for p in areas.props:
        vids = by_area_vol.get(p["id"], [])
        vs = [volcanoes[v] for v in vids if v not in neighbours[p["id"]]]
        main = [v for v in vids if zone_area.get(f"{v}-A") == p["id"]]
        name_ja = next((volcanoes[v]["name_ja"] for v in main if volcanoes[v]["name_ja"]
                        and slug(volcanoes[v]["name"]) == p["id"]), "")
        summ = [summaries[v] for v in main if v in summaries and len(main) == 1]
        cur = names.get(p["id"], {})
        name_ja = name_ja or cur.get("name_ja", "")
        countries = " / ".join(dict.fromkeys(v["country"] for v in vs if v["country"])) or cur.get("country", "")
        rows.append(dict(
            area_id=p["id"], kind="aoi", name=p["name"] or "", name_ja=name_ja, tier=p["tier"],
            status=status(p["id"], p["tier"]), excluded_reason=excluded.get(p["id"], ""), tier_note=p.get("tier_note") or "",
            name_source=p.get("name_source") or "", top_elev_m="" if p.get("top_elev_m") is None else p["top_elev_m"],
            top_elev_src=p.get("top_elev_src") or "", origin=p.get("origin") or "", lat=p["lat"], lon=p["lon"],
            area_km2=p.get("area_km2", ""), legacy_volcanoes=" ".join(vids),
            gvp_numbers=" ".join(dict.fromkeys(v["gvp_number"] for v in vs if v["gvp_number"])),
            countries=countries,
            live_zones=" ".join(by_area_live.get(p["id"], [])),
            summary_en=summ[0]["summary_en"] if summ else "", summary_ja=summ[0]["summary_ja"] if summ else "",
            neighbour_volcanoes=" ".join(v for v in vids if v in neighbours[p["id"]])))
    for vid, v in sorted(legacy_areas.items()):
        s = summaries.get(vid, {})
        rows.append(dict(area_id=vid, kind="legacy", name=v["name"], name_ja=v["name_ja"], tier="", status="archive",
                         excluded_reason="", tier_note="", name_source="", top_elev_m="", top_elev_src="", origin="",
                         lat=v["lat"], lon=v["lon"], area_km2="", legacy_volcanoes=vid, gvp_numbers=v["gvp_number"],
                         countries=v["country"], live_zones="", summary_en=s.get("summary_en", ""),
                         summary_ja=s.get("summary_ja", ""), neighbour_volcanoes=""))
    write(DB / "areas.csv", rows, AREA_COLS)
    for r in rows:
        index_areas.append(dict(
            id=r["area_id"], kind=r["kind"], name=r["name"], name_ja=r["name_ja"], tier=r["tier"] if r["tier"] != "" else None,
            status=r["status"], lat=float(r["lat"]), lon=float(r["lon"]), country=r["countries"],
            gvp=r["gvp_numbers"], legacy=r["legacy_volcanoes"].split() if r["legacy_volcanoes"] else [],
            live=r["live_zones"].split() if r["live_zones"] else [],
            episodes=sorted(eps_by_area.get(r["area_id"], []))))
    (DB / "index.json").write_text(json.dumps(dict(classes=CLASSES, areas=index_areas), ensure_ascii=False,
                                              separators=(",", ":")) + "\n", encoding="utf-8")

    lmeta = json.loads((LEGACY / "meta.json").read_text(encoding="utf-8"))
    tiers = Counter(str(p["tier"]) for p in areas.props)
    stat = Counter(r["status"] for r in rows)
    meta = dict(
        generated=dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        image_base=lmeta.get("image_base", "https://gis.ikgm.net/submvolc"),
        aoi=dict(version=aoi.get("version", ""), source_sha256=aoi.get("source_sha256", ""), areas=len(areas.props),
                 tiers=dict(sorted(tiers.items()))),
        areas=len(rows), areas_by_status=dict(sorted(stat.items())), legacy_only_areas=len(legacy_areas),
        legacy=dict(generated=lmeta.get("generated"), first_pass=lmeta.get("first_pass"), last_pass=lmeta.get("last_pass"),
                    volcanoes=lmeta.get("volcanoes"), passes=lmeta.get("passes"), episodes=lmeta.get("episodes")),
        crosswalk=dict(Counter(f"{c['source']}:{c['rule']}" for c in cross)), legacy_hidden_episodes=len(hidden))
    (DB / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"areas {len(rows)} ({dict(stat)}), legacy-only {len(legacy_areas)}; crosswalk {meta['crosswalk']}")


if __name__ == "__main__":
    main()
