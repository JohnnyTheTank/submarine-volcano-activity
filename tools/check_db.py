"""Check the built tables under db/ and the files that will be published.

    python tools/check_db.py

Exits with status 1 when a check fails. The checks:

- every table parses, has its columns, and uses only the documented vocabularies;
- ids join: episodes and zones point to volcanoes, alert passes to episodes;
- counts agree between meta.json, index.json and the tables;
- the site's own tables (db/aoi.geojson, areas.csv, crosswalk.csv, index.json) agree with the archive
  and with the live part (db/live/): every record zone is placed in an area that exists;
- nothing that is to be committed holds a local path, a user name, or anything shaped like a key.

Whether the image store answers is checked by tools/check_images.py.
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import re
import subprocess
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from vocab import BASES, CAUSES, CLASSES, PHENOMENA, REVIEW_STATUS  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "db"
DB = SITE / "legacy"
LIVE = SITE / "live"
STATUSES = {"monitored", "screened", "excluded", "not_monitored", "archive"}
AREA_COLS = ["area_id", "kind", "name", "name_ja", "tier", "status", "excluded_reason", "tier_note", "name_source",
             "top_elev_m", "top_elev_src", "origin", "lat", "lon", "area_km2", "legacy_volcanoes", "gvp_numbers",
             "countries", "live_zones", "summary_en", "summary_ja", "neighbour_volcanoes"]
LEAKS = [
    (re.compile(r"[A-Za-z]:\\Users\\", re.I), "Windows user folder"),
    (re.compile(r"/c/Users/|C:/Users/", re.I), "Windows user folder"),
    (re.compile(r"OneDrive", re.I), "local folder name"),
    (re.compile(r"\b[A-Z]:[\\/][A-Za-z_]"), "drive path of this PC"),
    (re.compile(r"\bcloudflare\d*:"), "name of an rclone remote"),
    (re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b"), "AWS access key"),
    (re.compile(r"\bgh[pousr]_[A-Za-z0-9]{30,}\b"), "GitHub token"),
    (re.compile(r"\bsk-[A-Za-z0-9_-]{24,}\b"), "API key"),
    (re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"), "private key"),
    (re.compile(r"[\w.+-]+@(?!users\.noreply\.github\.com)[\w-]+\.[\w.-]+"), "e-mail address"),
]


GENERIC_NAMES = {"user", "users", "admin", "administrator", "runner", "root", "owner", "guest", "public", "default"}


def account_names() -> list[str]:
    """The account that runs the check. Its name must not get into a commit, so it is not written here."""
    names = {os.environ.get("USERNAME", ""), os.environ.get("USER", ""), Path.home().name}
    return sorted(n for n in names if len(n) >= 4 and n.lower() not in GENERIC_NAMES)


LEAKS += [(re.compile(r"\b" + re.escape(n) + r"\b", re.I), "local account name") for n in account_names()]


def allowed_mail() -> set[str]:
    """The addresses that may appear: the author's public contact, as CITATION.cff gives it."""
    cff = ROOT / "CITATION.cff"
    found = set(re.findall(r"email:\s*(\S+)", cff.read_text(encoding="utf-8"))) if cff.exists() else set()
    return {a.strip("\"'") for a in found}


ALLOWED_MAIL = allowed_mail()
TEXT = {".py", ".js", ".css", ".html", ".md", ".csv", ".json", ".geojson", ".cff", ".txt", ".svg", ".toml", ".yml", ".yaml", ""}

errors: list[str] = []


def fail(msg: str) -> None:
    errors.append(msg)
    print("FAIL", msg)


def read(path: Path) -> list[dict]:
    with open(path, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def check_tables() -> None:
    meta = json.loads((DB / "meta.json").read_text(encoding="utf-8"))
    index = json.loads((DB / "index.json").read_text(encoding="utf-8"))
    volcanoes = read(DB / "volcanoes.csv")
    zones = read(DB / "zones.csv")
    episodes = read(DB / "episodes.csv")
    vids = {v["volcano_id"] for v in volcanoes}
    zids = {z["zone_id"] for z in zones}
    if len(vids) != len(volcanoes):
        fail("volcanoes.csv: duplicate volcano_id")
    if meta["volcanoes"] != len(volcanoes) or len(index["volcanoes"]) != len(volcanoes):
        fail("volcano counts differ between meta.json, index.json and volcanoes.csv")
    if meta["episodes"] != len(episodes):
        fail(f"meta.json says {meta['episodes']} episodes, episodes.csv has {len(episodes)}")
    if index["classes"] != CLASSES:
        fail("index.json: class list differs from tools/vocab.py")
    for z in zones:
        if z["volcano_id"] not in vids:
            fail(f"zones.csv: {z['zone_id']} points to an unknown volcano")
    ids = Counter(e["episode_id"] for e in episodes)
    for eid, n in ids.items():
        if n > 1:
            fail(f"episodes.csv: {eid} appears {n} times")
    by_class = Counter()
    for e in episodes:
        by_class[e["class"]] += 1
        if e["volcano_id"] not in vids:
            fail(f"{e['episode_id']}: unknown volcano {e['volcano_id']}")
        if e["zone_id"] not in zids:
            fail(f"{e['episode_id']}: unknown zone {e['zone_id']}")
        if e["class"] not in CLASSES:
            fail(f"{e['episode_id']}: unknown class {e['class']!r}")
        if e["cause"] and e["cause"] not in CAUSES:
            fail(f"{e['episode_id']}: unknown cause {e['cause']!r}")
        if e["review_status"] not in REVIEW_STATUS:
            fail(f"{e['episode_id']}: unknown review status {e['review_status']!r}")
        if (e["review_status"] == "human-reviewed") != (e["basis"] == "owner"):
            fail(f"{e['episode_id']}: review status {e['review_status']} with basis {e['basis']!r}")
        if e["review_status"] == "human-reviewed" and not re.fullmatch(r"\d{4}-\d\d-\d\d", e["reviewed_at"]):
            fail(f"{e['episode_id']}: human-reviewed without a date")
        if e["basis"] not in BASES:
            fail(f"{e['episode_id']}: unknown basis {e['basis']!r}")
        if (e["class"] == "unreviewed") != (e["basis"] == ""):
            fail(f"{e['episode_id']}: class {e['class']} with basis {e['basis']!r}")
        if e["class"] == "nonvolcanic" and not e["cause"]:
            fail(f"{e['episode_id']}: dismissed without a cause")
        if any(p not in PHENOMENA for p in e["phenomena"].split("+") if p):
            fail(f"{e['episode_id']}: unknown phenomenon in {e['phenomena']!r}")
        if not re.fullmatch(r"\d{4}-\d\d-\d\d", e["start"]) or not re.fullmatch(r"\d{4}-\d\d-\d\d", e["end"]) or e["end"] < e["start"]:
            fail(f"{e['episode_id']}: bad dates {e['start']}..{e['end']}")
        if e["class"] == "known" and not e["known_ref"]:
            fail(f"{e['episode_id']}: class known without a reference")
    overrides = ROOT / "curation" / "overrides.csv"
    if overrides.exists():
        gone = [r["episode_id"] for r in read(overrides) if r["episode_id"] not in ids]
        if gone:
            fail(f"curation/overrides.csv names {len(gone)} episode(s) that are not in the tables, e.g. {gone[:3]}")
    human = ROOT / "curation" / "human_review.csv"
    withdrawn = ROOT / "curation" / "review_withdrawn.csv"
    since = {}          # episode -> time of the author's withdrawal of its review
    if withdrawn.exists():
        for w in read(withdrawn):
            if not re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d", w.get("withdrawn_at") or ""):
                fail(f"curation/review_withdrawn.csv: withdrawn_at {w.get('withdrawn_at')!r} of {w.get('episode_id')}")
            since[w["episode_id"]] = w.get("withdrawn_at") or ""
    if human.exists():
        rows = read(human)
        gone = [r["episode_id"] for r in rows if r["episode_id"] not in ids]
        if gone:
            # Not an error: the row records what the author looked at, and nobody edits that file by hand.
            print(f"note: curation/human_review.csv holds {len(gone)} review(s) of episodes that are no longer "
                  f"in the tables, e.g. {gone[:3]}")
        by_id = {e["episode_id"]: e for e in episodes}
        for r in rows:
            e = by_id.get(r["episode_id"])
            if not e:
                continue
            if r["episode_id"] in since and r["reviewed_at"] <= since[r["episode_id"]]:
                # Withdrawn after it was entered: the tables must not carry it as the author's verdict.
                day, comment = r["reviewed_at"][:10], r["comment"].strip()
                if e["owner_ja"].startswith(f"{day}: {comment}" if comment else f"{day}: 画像を確認"):
                    fail(f"{r['episode_id']}: the tables still show the review that was withdrawn on {since[r['episode_id']][:10]}")
                continue
            if e["class"] != r["verdict"] or e["review_status"] != "human-reviewed":
                fail(f"{r['episode_id']}: the author's verdict {r['verdict']} is not what the table shows ({e['class']})")
    for e in episodes:
        if e["tier"] == "lowres" and "fl" in e["phenomena"].split("+"):
            fail(f"{e['episode_id']}: low-resolution episode with floating matter")
    if dict(by_class) != {c: n for c, n in meta["episodes_by_class"].items() if n}:
        fail("meta.json: episodes_by_class differs from episodes.csv")
    for v in volcanoes:
        mine = Counter(e["class"] for e in episodes if e["volcano_id"] == v["volcano_id"])
        if any(int(v[f"n_{c}"]) != mine.get(c, 0) for c in CLASSES):
            fail(f"volcanoes.csv: class counts of {v['volcano_id']} differ from episodes.csv")

    n_pass = n_img = 0
    alert_ids = set()
    high = {e["episode_id"] for e in episodes if e["tier"] == "highres"}
    for path in sorted((DB / "passes").glob("*.csv")):
        if path.stem not in vids:
            fail(f"passes/{path.name}: no such volcano")
        last = ""
        for p in read(path):
            n_pass += 1
            n_img += p["img"] == "1"
            if p["time"] < last:
                fail(f"passes/{path.name}: not in order of time at {p['time']}")
                break
            last = p["time"]
            if p["bearing"] and not 0 <= float(p["bearing"]) <= 360:
                fail(f"passes/{path.name}: bearing {p['bearing']} at {p['time']}")
                break
            if p["cls"] not in ("A", "B", "C") or p["level"] not in ("L0", "L1", "L2", "L3"):
                fail(f"passes/{path.name}: bad class or level at {p['time']}")
                break
            if p["episode_id"]:
                alert_ids.add(p["episode_id"])
                if p["episode_id"] not in high:
                    fail(f"passes/{path.name}: {p['time']} points to an unknown episode {p['episode_id']}")
                    break
    if n_pass != meta["passes"] or n_img != meta["quicklooks"]:
        fail(f"pass tables hold {n_pass} passes and {n_img} quicklooks, meta.json says {meta['passes']} and {meta['quicklooks']}")
    orphan = high - alert_ids
    if orphan:
        fail(f"{len(orphan)} high-resolution episodes have no pass in the pass tables, e.g. {sorted(orphan)[:3]}")
    n_days = sum(len(read(p)) for p in (DB / "lowres").glob("*.csv"))
    if n_days != meta["lowres_days"]:
        fail(f"lowres tables hold {n_days} days, meta.json says {meta['lowres_days']}")
    reports = read(DB / "jcg_observations.csv") if (DB / "jcg_observations.csv").exists() else []
    if len(reports) != meta.get("jcg_observations", 0):
        fail(f"jcg_observations.csv holds {len(reports)} rows, meta.json says {meta.get('jcg_observations', 0)}")
    for r in reports:
        where = f"jcg_observations.csv: {r['volcano_id']} {r['date']}"
        if r["volcano_id"] not in vids:
            fail(f"{where}: unknown volcano")
        if any(z not in zids for z in r["zones"].split()):
            fail(f"{where}: unknown zone in {r['zones']!r}")
        if r["category"] not in ("anomaly", "none", "not_visible", "other") or r["match"] not in ("summit", "nearby"):
            fail(f"{where}: bad category {r['category']!r} or match {r['match']!r}")
        if not re.fullmatch(r"\d{4}(-\d\d(-\d\d)?)?(/\d{4}-\d\d-\d\d)?", r["date"]):
            fail(f"{where}: bad date")
        if r["category"] == "anomaly" and not (r["summary_en"] and r["phenomena"]):
            fail(f"{where}: a report of activity without an English summary or without its phenomena")
        if not r["url"].startswith("https://www1.kaiho.mlit.go.jp/kaiikiDB/") or not r["retrieved"]:
            fail(f"{where}: no source page or no day of retrieval")
    print(f"tables: {len(volcanoes)} volcanoes, {len(zones)} zones, {len(episodes)} episodes, {n_pass} passes, {n_days} low-resolution days")
    print("episodes by class:", dict(by_class))


def check_site() -> None:
    """The areas, the crosswalk and the live part."""
    aoi = json.loads((SITE / "aoi.geojson").read_text(encoding="utf-8"))
    feats = aoi["features"]
    ids = [f["properties"]["id"] for f in feats]
    if len(ids) != len(set(ids)):
        fail(f"aoi.geojson: {len(ids) - len(set(ids))} repeated area id(s)")
    for f in feats:
        pr = f["properties"]
        if pr.get("tier") not in (1, 2, 3, 4):
            fail(f"aoi.geojson: {pr['id']}: tier {pr.get('tier')!r}")
        if f["geometry"]["type"] not in ("Polygon", "MultiPolygon"):
            fail(f"aoi.geojson: {pr['id']}: geometry {f['geometry']['type']}")
    areas = read(SITE / "areas.csv")
    if areas and list(areas[0].keys()) != AREA_COLS:
        fail("areas.csv: columns differ from the documented ones")
    by_id = {r["area_id"]: r for r in areas}
    if len(by_id) != len(areas):
        fail("areas.csv: repeated area id")
    if missing := set(ids) - set(by_id):
        fail(f"areas.csv: {len(missing)} polygon(s) of the AOI without a row, e.g. {sorted(missing)[:3]}")
    for r in areas:
        if r["status"] not in STATUSES or r["kind"] not in ("aoi", "legacy"):
            fail(f"areas.csv: {r['area_id']}: kind {r['kind']!r}, status {r['status']!r}")
        if (r["kind"] == "legacy") != (r["status"] == "archive"):
            fail(f"areas.csv: {r['area_id']}: an archive area must be a volcano of the archive and the reverse")
        if not set(r["neighbour_volcanoes"].split()) <= set(r["legacy_volcanoes"].split()):
            fail(f"areas.csv: {r['area_id']}: a neighbouring volcano without a zone in the area")
    for r in read(ROOT / "curation" / "area_neighbours.csv"):
        if r["area_id"] not in by_id or r["volcano_id"] not in by_id[r["area_id"]]["neighbour_volcanoes"].split():
            fail(f"curation/area_neighbours.csv: {r['area_id']} {r['volcano_id']}: no zone of the volcano in the area")
        if not r["reason"].strip():
            fail(f"curation/area_neighbours.csv: {r['area_id']} {r['volcano_id']}: no reason")
    cross = read(SITE / "crosswalk.csv")
    placed = {(r["source"], r["zone_id"]): r["area_id"] for r in cross}
    for r in cross:
        if r["area_id"] not in by_id:
            fail(f"crosswalk.csv: {r['zone_id']} placed in unknown area {r['area_id']}")
    for z in read(DB / "zones.csv"):
        if ("legacy", z["zone_id"]) not in placed:
            fail(f"crosswalk.csv: zone {z['zone_id']} of the archive is not placed")
    live_zones = {}
    if (LIVE / "zones.json").exists():
        live_zones = json.loads((LIVE / "zones.json").read_text(encoding="utf-8"))["zones"]
        for z in live_zones:
            if ("live", z) not in placed:
                fail(f"crosswalk.csv: live zone {z} is not placed (build the site again)")
    index = json.loads((SITE / "index.json").read_text(encoding="utf-8"))
    if len(index["areas"]) != len(areas):
        fail(f"index.json: {len(index['areas'])} areas, areas.csv {len(areas)}")
    legacy_ids = {e["episode_id"] for e in read(DB / "episodes.csv")}
    hidden_path = SITE / "legacy_hidden.json"
    hidden = set(json.loads(hidden_path.read_text(encoding="utf-8"))["episodes"]) if hidden_path.exists() else set()
    if hidden - legacy_ids:
        fail(f"legacy_hidden.json: {len(hidden - legacy_ids)} episodes the archive does not have")
    # Every archive episode is placed in an area, or left out because the live record repeats it.
    if (n := sum(len(a["episodes"]) for a in index["areas"])) + len(hidden) != len(legacy_ids):
        fail(f"index.json: {n} archive episodes placed and {len(hidden)} repeated by the live record, "
             f"the archive has {len(legacy_ids)}")
    meta = json.loads((SITE / "meta.json").read_text(encoding="utf-8"))
    if meta["areas"] != len(areas) or meta["aoi"]["areas"] != len(feats):
        fail("meta.json: counts of areas differ from the tables")
    n_live = 0
    if (LIVE / "episodes.csv").exists():
        live_eps = read(LIVE / "episodes.csv")
        n_live = len(live_eps)
        legacy_cols = list(read(DB / "episodes.csv")[0].keys())
        if live_eps and list(live_eps[0].keys()) != legacy_cols:
            fail("live/episodes.csv: columns differ from those of the archive")
        for e in live_eps:
            if e["class"] not in CLASSES:
                fail(f"live/episodes.csv: {e['episode_id']}: class {e['class']!r}")
            if e["review_status"] not in REVIEW_STATUS:
                fail(f"live/episodes.csv: {e['episode_id']}: review status {e['review_status']!r}")
            if e["volcano_id"] not in live_zones:
                fail(f"live/episodes.csv: {e['episode_id']}: zone {e['volcano_id']} not in live/zones.json")
        live_index = json.loads((LIVE / "index.json").read_text(encoding="utf-8"))
        if (n := sum(len(z["episodes"]) for z in live_index["zones"].values())) != n_live:
            fail(f"live/index.json: {n} episodes, live/episodes.csv {n_live}")
        for path in sorted((LIVE / "passes").glob("*.csv")):
            if path.stem not in live_zones:
                fail(f"live/passes/{path.name}: zone not in live/zones.json")
    print(f"site: {len(feats)} polygons, {len(areas)} areas {dict(Counter(r['status'] for r in areas))}, "
          f"{len(cross)} placed zones, {n_live} live episodes")


def tracked_files() -> list[Path]:
    """Files git would commit: tracked ones and untracked ones that are not ignored."""
    out = subprocess.run(["git", "-C", str(ROOT), "ls-files", "--cached", "--others", "--exclude-standard"],
                         capture_output=True, text=True, encoding="utf-8")
    return [ROOT / line for line in out.stdout.splitlines() if line]


def check_leaks() -> None:
    n = 0
    for path in tracked_files():
        if path.suffix.lower() not in TEXT or not path.is_file() or "vendor" in path.parts:
            continue
        n += 1
        text = path.read_text(encoding="utf-8", errors="replace")
        for pattern, what in LEAKS:
            for m in pattern.finditer(text):
                if what == "e-mail address" and (m.group(0) in ALLOWED_MAIL or m.group(0).startswith("noreply@")
                                                 or m.group(0).endswith((".jpg", ".png", ".csv"))):
                    continue
                if what == "local account name" and path.name == "check_db.py":
                    continue
                if what in ("Windows user folder", "local folder name", "drive path of this PC", "name of an rclone remote") and path.name == "check_db.py":
                    continue
                fail(f"{path.relative_to(ROOT)}: {what}: {m.group(0)[:40]}")
                break
    print(f"leak scan: {n} text files")


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.parse_args()
    check_tables()
    check_site()
    check_leaks()
    print("OK" if not errors else f"{len(errors)} check(s) failed")
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()
