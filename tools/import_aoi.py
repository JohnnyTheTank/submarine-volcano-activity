"""Import the author's areas of interest (AOI) from the GeoPackage into db/aoi.geojson.

    python tools/import_aoi.py --gpkg <path of SubMVolc_Sat_Monitor_Targets_v3_Polygons.gpkg>

(or `aoi = "<path>"` in local.toml). Every polygon of every tier is kept with its attributes. The
id of an area is a slug of its name, as the monitoring system makes it (scripts/sync_aoi.py of the
monitor), so that the live records of the monitor and the areas of the site share their ids;
an unnamed polygon gets "fid-<fid>". Renaming a polygon changes its id; tools/build_site.py then
finds the records of the old id by position.

Polygons east of 35 deg W and west of 180 deg are drawn as they are; the map shifts the rest by
360 deg, as it does for the points. Needs only the standard library and shapely.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import sqlite3
import sys
import tomllib
import unicodedata
from pathlib import Path

import shapely
from shapely.geometry import mapping

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "db" / "aoi.geojson"
ENVELOPE_BYTES = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}
COLUMNS = {"Name": "name", "Tier": "tier", "Name_Source": "name_source", "Tier_Note": "tier_note",
           "Top_Elev_m": "top_elev_m", "Top_Elev_Src": "top_elev_src", "Origin": "origin"}


def gpkg_wkb(blob: bytes) -> bytes:
    """Strip the GeoPackage binary header (magic, version, flags, srs id, envelope)."""
    if blob[:2] != b"GP":
        raise ValueError("not a GeoPackage geometry")
    return blob[8 + ENVELOPE_BYTES[(blob[3] >> 1) & 7]:]


def slug(name: str) -> str:
    """As the monitor's scripts/sync_aoi.py: the zone ids of the live records are made this way."""
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def rounded(geom, nd: int = 5):
    return shapely.set_precision(geom, 10 ** -nd) if nd else geom


def read_gpkg(path: Path) -> tuple[list[dict], str]:
    con = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    table, = con.execute("select table_name from gpkg_contents where data_type='features'").fetchone()
    srs, = con.execute("select srs_id from gpkg_geometry_columns where table_name=?", (table,)).fetchone()
    if srs != 4326:
        raise SystemExit(f"{path.name}: spatial reference {srs}, expected 4326")
    cols = [r[1] for r in con.execute(f'pragma table_info("{table}")')]
    feats, seen = [], {}
    for rec in con.execute(f'select * from "{table}" order by fid'):
        rec = dict(zip(cols, rec))
        geom = shapely.from_wkb(gpkg_wkb(rec["geom"]))
        if geom.is_empty:
            continue
        name = (rec.get("Name") or "").strip()
        aid = slug(name) if name else f"fid-{rec['fid']}"
        if aid in seen:
            raise SystemExit(f"two polygons with the id {aid}: fid {seen[aid]} and {rec['fid']}; rename one")
        seen[aid] = rec["fid"]
        props = {"id": aid, "fid": rec["fid"]}
        for src, dst in COLUMNS.items():
            v = rec.get(src)
            props[dst] = v.strip() if isinstance(v, str) else v
        props["name"] = name
        c = geom.representative_point()
        props["lat"], props["lon"] = round(c.y, 4), round(c.x, 4)
        kx = 111.32 * math.cos(math.radians(c.y))
        props["area_km2"] = round(shapely.area(shapely.transform(geom, lambda xy: xy * [kx, 110.57])), 1)
        feats.append({"type": "Feature", "properties": props, "geometry": mapping(rounded(geom))})
    digest = hashlib.sha256(path.read_bytes()).hexdigest()[:12]
    return feats, digest


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--gpkg", type=Path)
    ap.add_argument("--version", default="v3", help="name of the AOI version shown on the site")
    a = ap.parse_args()
    path = a.gpkg
    if path is None:
        local = ROOT / "local.toml"
        if local.exists():
            path = Path(tomllib.loads(local.read_text(encoding="utf-8")).get("aoi", ""))
    if not path or not path.exists():
        raise SystemExit("give --gpkg or aoi = ... in local.toml")
    feats, digest = read_gpkg(path)
    doc = {"type": "FeatureCollection", "name": "areas", "version": a.version, "source_sha256": digest,
           "features": feats}
    OUT.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    tiers = {}
    for f in feats:
        tiers[f["properties"]["tier"]] = tiers.get(f["properties"]["tier"], 0) + 1
    print(f"{OUT.relative_to(ROOT)}: {len(feats)} areas, tiers {dict(sorted(tiers.items()))}, "
          f"{OUT.stat().st_size // 1024} KB, source {digest}")


if __name__ == "__main__":
    main()
