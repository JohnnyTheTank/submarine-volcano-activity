# Submarine Volcano Activity Database

[![On GitHub's Eye View](https://img.shields.io/badge/on-GitHub's_Eye_View-39d0ff)](https://johnnythetank.github.io/githubs-eye-view/#layers=submarine-volcano-discolouration)

A satellite record of shallow submarine volcanoes worldwide since 2013: discoloured water,
floating pumice, new land, thermal anomalies and bands in the air seen in Sentinel-2, Landsat and
low-resolution imagery, with the reviews of the detections. The record is shown by the author's
areas of interest: the archive of the first monitoring system (2013 to November 2026) and the
record of the current monitor, which runs on Google Earth Engine and updates this repository after
each scheduled run.

- Site: <https://geoign.github.io/submarine-volcano-activity/>
- Methods, classes and limits: [docs/METHODS.en.md](docs/METHODS.en.md) ([日本語](docs/METHODS.ja.md))
- Data dictionary: [docs/DATA.md](docs/DATA.md)

This is not a volcano warning and not official volcano information. The reviews were made with
the help of AI (Claude, by Anthropic), and most records have not been checked by a person.

## What is here

| Path | Content |
|---|---|
| `db/aoi.geojson`, `db/areas.csv`, `db/crosswalk.csv`, `db/index.json`, `db/meta.json` | The areas of interest and the index of the site |
| `db/legacy/` | The archive of the first monitoring system (frozen) |
| `db/live/` | The record of the current monitor, written by it after each run |
| `index.html`, `area.html`, `episodes.html`, `about.html`, `assets/` | The site that shows it (static, no build step). `volcano.html?id=<volcano_id>` leads to the area of an archive's volcano |
| `curation/` | Hand-made inputs of the build: class overrides, volcano summaries, translations of the review notes, Japanese names, figure captions, names of the areas, crosswalk overrides |
| `docs/` | Methods (English and Japanese) and the data dictionary |
| `tools/` | The tools that build `db/` |
| `tests/` | Checks of the tools and of the built tables |

The satellite images are not in this repository. The quicklook of every pass with the sea visible
is at `https://gis.ikgm.net/submvolc/ql/<zone>/<zone>_<time>_<satellite>.jpg` (see
[docs/DATA.md](docs/DATA.md)).

## Using the data

```python
import pandas as pd

base = "https://raw.githubusercontent.com/geoign/submarine-volcano-activity/main/db/"
areas = pd.read_csv(base + "areas.csv")
cross = pd.read_csv(base + "crosswalk.csv")
episodes = pd.concat([pd.read_csv(base + "legacy/episodes.csv").assign(part="archive"),
                      pd.read_csv(base + "live/episodes.csv").assign(part="live")])
area_of = dict(zip(cross.zone_id, cross.area_id))
episodes["area_id"] = episodes.zone_id.str.removesuffix("-LS").map(area_of)
print(episodes[episodes["class"].isin(["known", "likely", "possible"])].groupby("area_id").size())
lateiki = pd.read_csv(base + "legacy/passes/GVP243070.csv")
print(lateiki[lateiki.level.isin(["L2", "L3"])][["time", "sat", "dw_km2", "colour"]])
```

## Looking at the site locally

```
python -m http.server 8765
```

and open <http://localhost:8765/>. The pages read `db/` with `fetch`, so they need a web server;
opening `index.html` from the file system does not work.

## Rebuilding the tables

Three parts are built in three ways.

- `db/live/` is written by the current monitor after each scheduled run (a commit through the
  GitHub API) and its quicklooks are put in the image store. Nothing is run here for it.
- The areas: when the author's list of areas changes, `tools/import_aoi.py --gpkg <file>` writes
  `db/aoi.geojson`; then `tools/build_site.py` places every zone of both records in an area and
  writes `db/areas.csv`, `db/crosswalk.csv`, `db/index.json` and `db/meta.json`. Run
  `tools/build_site.py` again after the archive was rebuilt or a new live zone appeared.
- `db/legacy/` is built from the stores of the first monitoring system, which is not part of this
  repository. It no longer changes except through the author's reviews of its episodes.

The tools of the archive take the location of the first system, a working folder and the rclone
destination of the image store from a file `local.toml` beside this README (not committed):

```toml
monitor = "<checkout of the monitoring system>"
work = "<folder for lists and intermediate tables>"
remote = "<rclone remote:bucket/path of the image store>"
```

```
python tools/import_aoi.py --gpkg <areas.gpkg>           # db/aoi.geojson
python tools/build_site.py                               # areas, crosswalk, index of the site
python tools/build_db.py                                 # db/legacy/ (then build_site.py again)
python tools/check_db.py                                 # counts, vocabularies, joins, leaks
python tools/check_images.py 20                          # the image store answers
python tools/sync_images.py                              # new quicklooks to the image store
python tools/build_about.py                              # about.html from docs/METHODS.*.md
python tools/notes.py pending --out notes.csv            # review notes that lack an English text
python tools/build_review.py                             # the author's local review form, review/index.html
python tools/parse_jcg.py --fetch                        # the Japan Coast Guard's pages -> records (volcanoes of Japan)
python tools/import_jcg.py --retrieved <day>             # those records -> curation/jcg_observations.csv
```

`tools/build_db.py` only reads the first system's stores. The class of an episode comes from the
monitor's reviews, from `curation/overrides.csv` and, last, from the author's own reviews in
`curation/human_review.csv`; see the module docstrings. An episode the author has reviewed carries
the status `human-reviewed`.

## Sources

- Contains modified Copernicus Sentinel data (2015 to 2026): Sentinel-2 and Sentinel-3, obtained
  from Element 84's Earth Search, Microsoft's Planetary Computer and Google Cloud's public copy
  of the Sentinel-2 products; for the current monitor, Sentinel-2 on Google Earth Engine.
- Landsat 8 and 9: U.S. Geological Survey, obtained from the Planetary Computer and, for the
  current monitor, from Google Earth Engine.
- Cloud and coast in the current monitor: Google's Cloud Score+, ESA WorldCover, Copernicus DEM
  (GLO-30).
- Heights of the tops of the areas: GEBCO 2025 Grid (GEBCO Compilation Group 2025) and the
  author's compilation of ship-track bathymetry (CSTB).
- VIIRS and MODIS images: NASA's Global Imagery Browse Services (GIBS).
- Eruption periods and volcano numbers: Volcanoes of the World, Global Volcanism Program,
  Smithsonian Institution (retrieved on 11 November 2026).
- Positions of ten hydrothermal sites and names of eleven targets: InterRidge Vents Database.
- Observations by aircraft and ship at the volcanoes of Japan (`db/legacy/jcg_observations.csv`): made by
  editing the Japan Coast Guard's database of submarine volcanoes (海域火山データベース,
  <https://www1.kaiho.mlit.go.jp/kaiikiDB/list-2.htm>, used on 14 November 2026).
- Land outline of the map: Natural Earth. Map library: Leaflet (BSD 2-Clause, in
  `assets/vendor/leaflet/`).

## Licence and citation

The data (`db/`, `curation/`, the texts in `docs/` and the images) are under
[CC BY 4.0](LICENSE-DATA). The code (`tools/`, `tests/`, `assets/js/`, the style sheet and the HTML
pages) is under the [MIT licence](LICENSE). Leaflet, in `assets/vendor/leaflet/`, keeps its own
licence. The images are made from Copernicus Sentinel and Landsat data; give the sources above as
well when you reuse them. What was taken from the Smithsonian's catalogue, from the InterRidge
database and from the Japan Coast Guard's database stays under the terms of those sources.

> Ikegami, F. (2026). Submarine Volcano Activity Database.
> https://github.com/geoign/submarine-volcano-activity

Author: Fumihiko Ikegami (Ikegami GeoResearch), f.ikegami@gmail.com
