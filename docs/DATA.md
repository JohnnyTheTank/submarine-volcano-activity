# Data dictionary

All tables are under `db/`, in three parts:

- `db/aoi.geojson`, `db/areas.csv`, `db/crosswalk.csv`, `db/index.json`, `db/meta.json`: the
  author's areas of interest and the index of the site, which ties both records to them
  (see [The areas](#the-areas)). Built by `tools/import_aoi.py` and `tools/build_site.py`.
- `db/legacy/`: the archive of the first monitoring system, 2013-04 to 2026-11, frozen. Its tables
  are described in the sections from `volcanoes.csv` to `legacy/index.json`; paths there are
  relative to `db/legacy/`.
- `db/live/`: the record of the current monitoring system, which runs on Google Earth Engine and
  rewrites this folder after each scheduled run (daily from 2026-12-03; twice a week before). See [The live part](#the-live-part).

The records keep the zone ids they were made with. Where a zone is shown is said by
`crosswalk.csv` only, so a new version of the areas changes that table and nothing else.

CSV files are UTF-8 without a byte-order mark, comma separated, with a header row and RFC 4180
quoting. Dates are `YYYY-MM-DD`, times are UTC as `YYYY-MM-DDTHH:MM`. An empty cell means "not
measured" or "does not apply"; a measured zero is written `0`.

Identifiers

- `volcano_id`: the target of the monitoring system. `GVP<number>` for a volcano of the
  Smithsonian's Global Volcanism Program, `CAL<n>` for a submarine caldera of the author's
  caldera list (a few of them also carry the GVP number of the volcano they belong to),
  `IR-<name>` for a site taken from the InterRidge Vents Database.
- `zone_id`: `<volcano_id>-<letter>` for a high-resolution monitoring zone (`-A` the main zone,
  `-B`, `-C` further vents or cones, `-W` a wide zone round the whole edifice or caldera),
  `W-<volcano_id>` for the low-resolution zone. A trailing `-LS` in the pass tables marks a pass
  that was read on the Landsat grid of the same zone. Such passes exist up to 2025-11-11 only:
  the hindcast read Landsat for every zone, the monitoring system reads it only where Sentinel-2
  does not image.
- `episode_id`: `<zone_id>_<YYYYMMDD of the first alert>`. An episode id can change when the
  screening rules change and the alerts of a zone are grouped anew.
- `area_id`: an area of the site. For a polygon of the areas of interest, its name in lower case
  with every run of other characters replaced by `-` (`hunga-tonga-hunga-ha-apai`), or `fid-<n>`
  for a polygon without a name; the live monitor names its zones the same way. For a volcano of
  the archive that lies in no polygon, its `volcano_id`.

## volcanoes.csv

One row per volcano (204).

| Column | Meaning |
|---|---|
| `volcano_id` | See above |
| `gvp_number` | Volcano number of the GVP, empty where there is none |
| `name`, `name_ja` | Name in English (GVP spelling where it has one) and, where established, in Japanese |
| `country` | Country as the GVP gives it |
| `lat`, `lon` | Position of the main zone centre, decimal degrees (WGS 84) |
| `depth_class` | Depth of the vent or summit: `lt200`, `200-500`, `500-1000` (metres), `near_surface` (vent near the sea surface), `near_surface_island` (land inside the caldera), `unknown` |
| `coverage` | High-resolution sensors that image the volcano: `s2+landsat`, `s2`, `landsat`, or `lowres_only` |
| `tiers` | `highres+lowres` or `lowres` |
| `baseline_class` | How alerts are decided: `quiet` (fixed thresholds), `frequent` or `persistent` (against the zone's own history) |
| `n_zones` | Number of high-resolution zones |
| `first_pass`, `last_pass` | First and last high-resolution pass in the database |
| `n_passes`, `n_usable` | High-resolution passes, and those with the sea visible (class A or B) |
| `lowres_days` | Days of the low-resolution record with the sea visible |
| `n_<class>` | Number of episodes of each class |
| `n_human_reviewed` | Number of episodes the author has reviewed |
| `top_class` | The most significant class among the volcano's episodes |
| `last_activity` | End of the latest episode of class `known`, `likely` or `possible` |
| `summary_en`, `summary_ja` | Short summary of the record, written from the review reports |

## zones.csv

| Column | Meaning |
|---|---|
| `zone_id`, `volcano_id` | See above |
| `tier` | `highres` or `lowres` |
| `name` | Name of the zone (partly in Japanese) |
| `kind` | What the zone covers |
| `lat`, `lon`, `radius_km` | Centre and radius of the circle |
| `sensors` | `s2+landsat`, `s2`, `landsat` or `lowres` |

## episodes.csv

One row per episode. A high-resolution episode is a run of alert passes (level L2 or L3) of one
zone with no more than 21 days between neighbours; the passes of both sensors count together. A
low-resolution episode is a run of alert days of the survey in Sentinel-3 OLCI. Its numbers come
from that survey alone; the review of an episode also used the VIIRS and MODIS passes of the days
around it, and a review note or a volcano summary may give a larger area seen by those sensors.

| Column | Meaning |
|---|---|
| `episode_id`, `volcano_id`, `zone_id` | See above |
| `tier` | `highres` or `lowres` |
| `source` | `hindcast2` (hindcast of the archives, 2013-04 to 2025-11-11), `monitor` (the monitoring system's own store, from 2025-11-12), `olci_survey` (low-resolution survey, 2017-11 on) |
| `start`, `end` | First and last alert day |
| `n_detect` | High resolution: alert passes. Low resolution: days on which the largest patch of discoloured water lay within 5 km of the zone centre |
| `n_seen` | High resolution: usable passes between start and end. Low resolution: days with the sea visible |
| `n_l3` | Passes (days) of level L3 |
| `phenomena` | Reasons of the alerts, joined by `+`: `dw` discoloured water, `fl` floating matter, `nl` new land, `th` hot pixels, `sc` water colour of the whole zone, `ap` airborne band. Low resolution: `dw` only (the survey's indicator of bright patches answers to cloud and is not carried over) |
| `max_dw_km2` | Largest area of discoloured water on one pass (low resolution: on a day with the patch at the vent) |
| `max_fl_km2`, `max_nl_km2` | Largest area of floating matter and of new land |
| `colour` | Most frequent colour class of the discoloured water: `green`, `cyan`, `brown`, `white`, `none` |
| `median_dist_km` | Median distance of the centroid of the discoloured water from the zone centre (low resolution: smallest distance) |
| `sensors` | `Sentinel-2`, `Landsat`, `Landsat+Sentinel-2` or `OLCI` |
| `peak` | The strongest pass (as `<zone>_<YYYYMMDDTHHMM>_<satellite>`) or, at low resolution, the peak day |
| `class` | Public class, see below |
| `review_status` | Who looked at the episode: `human-reviewed` (the author judged it from the images), `ai-reviewed` (AI-assisted review only), `automatic` (nobody looked at the episode: screening and a date match only, or a decision taken for a whole zone). With the basis `ai_review_partial` the AI-assisted review saw only some of the alert passes |
| `reviewed_at` | Day of the author's review, for `human-reviewed`. Passes added to the episode after that day were not part of the review |
| `basis` | Where the class comes from: `catalogue` (date match with an eruption period), `ai_review` (AI-assisted review of the episode's passes), `ai_review_partial` (the review saw only some of this episode's alert passes: in the archive it was the review of an overlapping episode of the first hindcast, or of an earlier state of the monitor's list, and its note may describe other days; in the live part the AI review has not yet looked at the later passes), `rule` (place with a usual feature, or the usual volcanic discoloured water of the volcano), `lead_review` (conclusion of the review report), `owner` (the author's verdict; in the live part also a verdict the author gave in the review of an archive episode on the same image, which the episode's `curation_en` names). Empty for `unreviewed` |
| `cause` | For `nonvolcanic`: `cloud`, `cloud_shadow`, `sun_glint`, `reef_or_shoal`, `land_or_surf`, `land_or_ice`, `bloom`, `sediment_plume`, `ship_wake`, `sensor_artifact`, `neighbour_eruption`, `persistent` (the usual appearance of the place), `other` |
| `interest` | Interest given by the first-pass review, 0 (dismissed) to 3; how much the episode deserved a second look, not a verdict |
| `known_ref` | The eruption period the episode was matched to: `GVP <kind> <start>..<end>` with the dates of the catalogue, or `Own event list <start>..<end>`. It stays when the author's review gave the episode another class: the dates overlap, and the author judged what the passes show |
| `prior_reports` | What was checked against earlier reports, with the date of the check. For a volcano that has a page in the Japan Coast Guard's database: a digest, made for this database, of what that database has from 14 days before the episode to 14 days after it (see `jcg_observations.csv`), with the pages and the day they were used. "No record" comes with the span of the records used, since a table of the source can begin late and end before the episode. Empty: nothing was checked |
| `image` | Path of a review sheet under the image base (low-resolution episodes that were reviewed) |
| `note_en`, `note_ja` | Review note. Written in Japanese; the English is a translation and is missing for most dismissed episodes |
| `owner_en`, `owner_ja` | The author's verdict, where there is one |
| `curation_en`, `curation_ja` | Why the class was set by hand, where it was |

Classes

| `class` | Meaning |
|---|---|
| `known` | Overlaps a documented eruption period (GVP eruption table or the database's own event list), from 30 days before its start to 90 days after its end. Matched by date, and not reviewed one by one unless `review_status` says `human-reviewed` |
| `likely` | Discoloured water, pumice or new land at the vent, judged likely volcanic |
| `possible` | Volcanic origin cannot be excluded, nothing decisive |
| `recurrent` | Pale water or turbidity that returns at the same place (eroding young island, shoal over the vent, hydrothermal bay). On record, not an alert |
| `airborne` | Faint band in the air beside an island; kind not decided |
| `undetermined` | Not decided. Most are of the lowest interest in the AI-assisted review and were not looked at again; a few were looked at by the author and left undecided (`review_status`) |
| `nonvolcanic` | Dismissed, with a cause |
| `unreviewed` | Not reviewed. This includes episodes whose only review was of an overlapping episode with no alert pass in common |

## passes/&lt;volcano_id&gt;.csv

Every high-resolution pass over the zones of one volcano, alert or not, in order of time.

| Column | Meaning |
|---|---|
| `zone_id` | Zone; `-LS` marks the Landsat grid of the zone |
| `time` | Sensing time, UTC |
| `sat` | `S2A`, `S2B`, `S2C`, `L8`, `L9` |
| `cls` | Visibility of the sea surface in the zone: `A` (70 % or more clear), `B` (30 % or more), `C` (less; nothing was measured) |
| `clear` | Clear fraction of the zone |
| `level` | `L0` not visible, `L1` visible and no candidate above the thresholds, `L2` candidate, `L3` strong candidate |
| `reasons` | Reasons of an alert, as in `phenomena` |
| `dw_km2` | Area of candidate discoloured water, before the thresholds. It can be large on a pass of level L1: at a volcano judged against its own past, and where glint or cloud raised the threshold |
| `colour`, `dist_km`, `bearing` | Colour class of the discoloured water; distance (km) and bearing (degrees from north) of its centroid from the zone centre |
| `fl_km2`, `nl_km2` | Area of floating matter and of new land |
| `th_px` | Number of hot pixels |
| `ap_km2` | Area of an airborne band |
| `episode_id` | Episode the pass belongs to, for alert passes |
| `img` | `1` when the quicklook of the pass is published |

The quicklook of a pass is at
`<image base>/ql/<zone_id>/<zone_id>_<YYYYMMDDTHHMM>_<sat>.jpg`, with the image base given in
`meta.json` (`https://gis.ikgm.net/submvolc`). It is a JPEG of 640 by 320 pixels: true colour on
the left, the short-wave infrared composite on the right, the zone drawn as a circle, about 47 m
per pixel for most zones.

## lowres/&lt;volcano_id&gt;.csv

One row per day with the sea visible in the low-resolution zone (30 km radius).

| Column | Meaning |
|---|---|
| `date` | Day (UTC) |
| `src` | `olci` (Sentinel-3 OLCI, survey of the archive) or `viirs` (the monitor's daily VIIRS images; used for days without an OLCI row) |
| `n_passes` | Passes of that day |
| `cls` | Best visibility class of the day, `A` or `B` |
| `level` | Level of the day, `L0` to `L3` |
| `dw_km2` | Area of water of a different colour, outside the zone's persistent mask |
| `bright_km2` | Area of bright patches. In OLCI this answers to cloud that kept its reflectance; do not read it as floating matter |
| `dw_two_pass_km2` | Area flagged at the same place by two passes of the day |

These are screening values. Most low-resolution alerts are blooms, glacial turbidity, reefs or
cloud; only the episodes listed in `episodes.csv` were reviewed. The record has gaps: no rows for
2018-02 and 2026-03, few for early 2018 and for 2026-05, 07 and 08, and from 2023-07 on only a
part of the OLCI passes.

## known_periods.csv

Eruption periods since 2013 for the volcanoes of the database, as used for the class `known`.

| Column | Meaning |
|---|---|
| `volcano_id` | See above |
| `source` | `GVP` (Volcanoes of the World, Global Volcanism Program, Smithsonian Institution, retrieved 2026-11-11) or `monitor` (the database's own list of event periods, taken wide on purpose) |
| `kind` | `Confirmed Eruption`, `Uncertain Eruption` or `Event period` |
| `start`, `end` | Dates as given; a part that is not known is left out (`2014`, `2014-01`) |
| `continuing` | `yes` when the catalogue marks the eruption as continuing (its flag, or `>` before the end year: still going on at the last date the catalogue gives for it, which is then `end`) |
| `area`, `note` | Vent or area named by the catalogue; note of the own list |

## jcg_observations.csv

Observations by aircraft and ship at the volcanoes of Japan since 2013, made by editing the Japan
Coast Guard's database of submarine volcanoes (海域火山データベース,
<https://www1.kaiho.mlit.go.jp/kaiikiDB/list-2.htm>). One row for an observation of one feature.
The source has one table for Kaikata Seamount, which is two volcanoes here: its rows are listed
under both. A row the source has twice is kept once. Tables of features farther than about 10 km
from every zone centre of a volcano are not used (the islands Hachijojima, Aogashima, Mikurajima
and Io-Torishima). The table of the rock Sofu-gan (孀婦岩) is not used either: Sofu-gan and the
Sofu Seamount caldera (孀婦海山カルデラ, 20 km to its west) are different volcanoes, and Sofu-gan is
not among the volcanoes of this database, so its records are not shown under the caldera.

| Column | Meaning |
|---|---|
| `volcano_id` | The volcano of this database that the feature belongs to or lies beside |
| `site_ja`, `site_en` | The feature the table of the source is about: an island, a reef, a seamount |
| `match` | `summit`: the feature is the volcano itself; `nearby`: a neighbouring feature |
| `zones` | The high-resolution zones the feature lies in, separated by spaces; empty when it lies outside all of them. An observation is compared with the episodes of these zones and with the low-resolution episodes of the volcano |
| `date`, `time` | As the source gives them (Japan time, UTC+9). Two days in one row are written `a/b`. Four rows of the source sum up the visits of a year; each became one row for every day it names, with the text and the observers of the yearly row and without a time |
| `observer` | As given: 海上保安庁 (Japan Coast Guard), 第三管区/第十管区海上保安本部 (its regional headquarters), 海上自衛隊 (Maritime Self-Defense Force), 気象庁 (Japan Meteorological Agency) |
| `category` | `anomaly` (something was seen: discoloured water, floating matter, steam and the like; the source does not always take it for volcanic), `none` (nothing unusual), `not_visible` (the sea surface could not be judged), `other`. Set for this database from the text |
| `phenomena` | For `anomaly`, joined by `+`: `dw` discoloured water, `fl` floating matter, `steam`, `plume`, `eruption`, `island` (new island), `bubbles`, `thermal` (thermal anomaly), `other` |
| `text_ja` | The text of the source |
| `summary_en` | English summary of the text, for `anomaly`. Written for this database, not by the Coast Guard |
| `url` | The page of the source |
| `retrieved` | Day the page was read |

`curation/jcg_sites.csv` says which feature of which page belongs to which volcano and zones.
`tools/parse_jcg.py` sets the category and the phenomena by keyword rules;
`curation/jcg_categories.csv` holds the texts whose category was set by hand, with the reason.

## records/

- `ring_waves.csv`: passes on which the sea surface round a summit shows concentric wave crests.
  They are read as an effect of the seafloor relief on the swell and do not change a verdict.
- `airborne_bands.csv`: passes with a faint grey band in the air beside an island (Zubair Group).
  It lists every pass on which the rule fired. Not every line was confirmed by eye, and the
  review of the episode a pass belongs to can say otherwise.

## figures.csv

Figures shown on a volcano's page: `volcano_id`, `file` (path under the image base),
`caption_en`, `caption_ja`.

## curation/human_review.csv

The author's reviews, entered in the local review form (`tools/build_review.py`): `episode_id`,
`verdict` (a class), `cause` (for `nonvolcanic`), `comment`, `reviewed_at` (local time with its
offset). The build gives these episodes the verdict as their class, the basis `owner` and the
status `human-reviewed`. A row whose episode is no longer in the tables is kept and reported by
`tools/check_db.py`.

`curation/review_withdrawn.csv` lists reviews the author withdrew without the form: `episode_id`,
`withdrawn_at`, `note`. A review that is not newer than its withdrawal does not count, wherever a
copy of it survives (the review file, the storage of a browser); the episode goes back to the class
it had without the review. A review entered after the withdrawal counts again.

## legacy/index.json, legacy/meta.json

`index.json` is what the map page of the first site read: the volcanoes with their episodes that are not dismissed,
as `[start, end, class index, tier index, phenomena, human-reviewed (1 or 0)]`. `meta.json` holds the build time, the commit
of the monitoring system the tables were built from, the image base and the counts.

## The areas

### aoi.geojson

The author's areas of interest (version and source checksum in the collection's properties), one
polygon each, WGS 84. Properties: `id` (the `area_id`), `fid` (feature number in the author's
file), `name`, `tier` (1 to 4; the live monitor watches tiers 1 and 2), `name_source`, `tier_note`
(the author's note of the area, in English), `top_elev_m` and `top_elev_src` (height of the top of
the edifice in metres, negative below sea level, and the grid it was read from), `origin` (version
of the areas the polygon was first drawn in), `lat`, `lon` (a point inside the polygon), `area_km2`.

### areas.csv

One row per area: every polygon, and every volcano of the archive that lies in no polygon.

| Column | Meaning |
|---|---|
| `area_id` | See above |
| `kind` | `aoi` (a polygon) or `legacy` (a volcano of the archive outside every polygon) |
| `name`, `name_ja` | Name of the polygon (empty for an unnamed one) and the Japanese name, from the archive's volcano of the same name or from `curation/area_names.csv` |
| `tier` | As in `aoi.geojson`; empty for `legacy` |
| `status` | `monitored` (a zone of the live monitor, checked on every scheduled run), `screened` (looked at once over a past year by the current system, Tier 3–4; see `zones.json`), `excluded` (left out of the live monitor, see `excluded_reason`), `not_monitored`, `archive` (a volcano of the archive outside every polygon) |
| `excluded_reason` | Why the live monitor leaves the area out (busy harbour, turbid coastal water) |
| `tier_note`, `name_source`, `top_elev_m`, `top_elev_src`, `origin`, `lat`, `lon`, `area_km2` | As in `aoi.geojson` |
| `legacy_volcanoes` | Volcanoes of the archive with a zone in the area, separated by spaces |
| `gvp_numbers`, `countries` | Of those volcanoes; for an area the archive does not cover, the country from `curation/area_names.csv` |
| `live_zones` | Zones of the live monitor shown in the area |
| `summary_en`, `summary_ja` | The archive's summary of the volcano, where the area holds the main zone of exactly one |
| `neighbour_volcanoes` | Volcanoes of the archive with a zone in the area that are another volcano (`curation/area_neighbours.csv`, with the reason): their records are shown in the area, their GVP number, summary and eruptions are not the area's |

### crosswalk.csv

Where each zone of the two records is shown: `source` (`legacy` or `live`), `zone_id`,
`volcano_id` (of the archive), `area_id`, `rule`, `distance_km`. For a zone of the archive the
rule is the first of: `override` (`curation/crosswalk_overrides.csv`), `inside` (the centre of the
circle lies in the polygon; the smallest one if several), `zone_name` (the zone's name names an
area within 30 km), `volcano_name` (a polygon named like the volcano within 15 km), `nearest` (the
nearest polygon within 5 km; not for the zones on earthquake swarms), `same_volcano` (the area of
the volcano's main zone), `legacy_area` (none of these: the volcano is an area of its own). The
low-resolution zone `W-<volcano_id>` goes with the main zone (`main_zone`), or by the volcano's
position when it has no high-resolution zone. A live zone goes to the area of the same id
(`same_id`), else to the polygon its centre lies in.

### index.json, meta.json

`index.json` is what the map page reads: the areas with their id, kind, names, tier, status,
position, country, GVP numbers, the volcanoes of the archive and the live zones in them, and the
archive's episodes as `[start, end, class index]`. The live part adds its own episodes when the page
loads, so it can change without a rebuild of the index. `meta.json` holds the build time, the image
base, the version of the areas, the counts by status and by crosswalk rule, and the span of the
archive.

### legacy_hidden.json

The archive's records that the live record repeats (the author, 2026-12-01): `episodes` lists the
archive episodes whose alert passes are all alerts of the live record too (the same satellite on the
same day in the same area; low-resolution episodes: a live low-resolution alert on each alert day);
`zones` lists per area the archive zones whose centre lies in it (crosswalk rule `inside`), whose
passes the pages leave out where the live record has the same satellite on the same day, except the
passes of an archive episode that is still shown. `index.json` leaves the
listed episodes out; the tables of `db/legacy/` keep everything. Made by `tools/build_site.py`.

## The live part

`db/live/` is written by the current monitoring system after each scheduled run: the tables below,
for the zones it watches (the areas of tiers 1 and 2 that are not left out). Its high-resolution
passes are Sentinel-2 and Landsat 8 and 9 scenes read on Google Earth Engine; its low-resolution
days are VIIRS images of NASA's GIBS and Sentinel-3 OLCI water-leaving reflectance, read for every
watched zone.

| File | Content |
|---|---|
| `zones.json` | The watched zones (`name`, `tier`, `baseline_class`, `sensors`, `lowres`, `lat`, `lon`, `check`, and the author's note on the zone in `note_en` and `note_ja` where there is one, shown on the area page) and the areas left out with the reason (`excluded`). `check` is `scheduled` for a zone of the scheduled monitor (Tier 1–2) and `screening` for a zone looked at once over a past year (Tier 3–4), which also has `period_start` and `period_end` (the first and last day), `images` (where the images were read: `earth-search` for Sentinel-2 through Element 84 Earth Search, `earth-engine` for Landsat through Google Earth Engine) and `review` (the model that reviewed the candidates) |
| `passes/<zone_id>.csv` | Every pass, with the columns of `legacy/passes/`. `img` is `1` once the quicklook is in the image store |
| `lowres/<zone_id>.csv` | Days of the low-resolution lane: `date`, `src` (`viirs`, `olci` or `viirs+olci`), `n_passes`, `cls`, `level`, `dw_km2`, `bright_km2` (bright patches, which answer to cloud), `dw_two_pass_km2` (discoloured water seen on two passes of the day), `img` (`1` once the card of an L2 or L3 day is in the image store, at `lowres/<zone_id>/<zone_id>_<YYYYMMDD>.jpg`: one row per pass of the day with true colour, the same stretched about the open sea with the anomaly outlined, and false colour) |
| `episodes.csv` | Episodes, with the columns of `legacy/episodes.csv`. `volcano_id` and `zone_id` are the live zone; the low-resolution episodes are `W-<zone>_<YYYYMMDD>` |
| `known_periods.csv` | The eruption periods of the monitor's own list (`source` `own`); `continuing` is `yes` for a period without an end |
| `runs.csv` | One row per run: `run`, `time`, `n_obs`, `n_alerts`, `n_gated`, `n_lowres_alerts` |
| `index.json`, `meta.json` | Per zone: passes, usable passes, first and last pass, low-resolution days and episodes as `[start, end, class index]`; and the counts of the whole part |

Episodes of the live part are grouped as in the archive (alert passes no more than 21 days apart).
The class comes from the author's verdict on the episode's passes where there is one (basis
`owner`); an episode that falls in a period of the monitor's own list and is not dismissed is
`known`; the rest is `unreviewed`. When the author dismissed some passes of an episode and later
alerts joined it, the episode goes back to `unreviewed` until those are looked at. The live
quicklooks are drawn like those of the archive, with the
area's polygon as the outline and a scale bar under each panel.

The live record begins on 2026-11-06, as far back as the first run searched (24 days for Landsat). It overlaps the end of
the archive (to 2026-11-28); the same scene can appear in both, under different zone ids, each
with its own review.
