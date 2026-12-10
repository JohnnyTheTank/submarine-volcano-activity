# Methods and data

## This database

This database records what public satellite imagery has shown at shallow submarine volcanoes around the world since 2013: discoloured water, floating matter such as pumice, new land, thermal anomalies and bands in the air.
Every satellite pass is screened by rules; the passes that raise an alert are grouped into episodes, and the episodes are reviewed. Some are not reviewed yet and are marked so.

The record has two parts, shown together on every page.

- The archive (2013 to November 2026) of the first monitoring system: 204 volcanoes, each with circular zones. The record up to November 2025 comes from a hindcast through the image archives; the rest from that system's runs. This part no longer changes.
- The current monitor, which runs on Google Earth Engine from November 2026 (twice a week, daily from 3 December 2026) and updates its part after each run. It watches the areas of tiers 1 and 2 of the author's list of areas (below); the areas of tiers 3 and 4 it looked at once, over the year from 1 December 2025 to 30 November 2026.

The current monitor also searches the image archives back in time (from April 2013 for the areas of tiers 1 and 2).
Where its record repeats the archive's (the same satellite on the same day, at an archive zone whose centre lies in the area), the archive's pass is not shown on the pages, nor an archive episode whose alert passes are all alerts of the current record too; they remain in the data files.
Where the current record measures the same water below its threshold, the archive's episode, the author's verdict on it and its passes stay.
The archive's other passes stay, among them most Sentinel-2 passes of 2015 to 2018, which Earth Engine holds only in part.

This is not a volcano warning and not official volcano information.
The reviews were made with the help of AI (Claude, by Anthropic), and most records have not been checked by a person.
Please read the section "Limits" below before you use the data.
The site is a beta and changes often: its pages, data files and classes may change without notice.

## Targets and monitoring zones

The targets are submarine volcanoes whose summit or vent is shallow enough for activity to show at the sea surface, submarine vents around volcanic islands, and submarine calderas.
The author chose them from the volcano list of the Smithsonian's Global Volcanism Program (GVP) and from the literature.

Each volcano has monitoring zones.
A high-resolution zone is a circle of 2 to 20 km radius around a summit, a vent or a caldera; there are 193 of them at 169 volcanoes.
The low-resolution zone is one circle of 30 km radius per volcano.
In the live monitor a zone whose circle takes in reefs or shoals far from the volcano is judged on its own polygon instead (Titan Ridge, from 2026-12-10).
Sentinel-2 and Landsat do not image 35 of the volcanoes, which are watched in low-resolution imagery only.

## Areas of interest

The site is organised by the author's list of areas of interest: 754 polygons drawn round shallow summits, vents, islands and calderas, in four tiers.
The current monitor watches the 119 areas of tiers 1 and 2, except five in harbours and bays beside towns, where ships and turbid coastal water raise candidates on most clear passes (Wakamiko, Shinjima, Rabaul, Campi Flegrei, Santorini).
The areas of tiers 3 and 4 are not watched. In December 2026 they were looked at once, over the year from 1 December 2025 to 30 November 2026, with the same screening: Sentinel-2 was read through Element 84's Earth Search and Landsat through Google Earth Engine, and the candidates were reviewed by an AI model of Anthropic (Claude Sonnet 5.5). Outside that year the current system has no record of them.
The list will change; the records keep the zones they were made with, and the site places each zone in an area when it is built.

A zone of the archive is shown in the area its centre lies in, else in an area of the same name or one within 5 km, else with the other zones of its volcano.
41 volcanoes of the archive lie in no area; they are shown as places of the archive only.
The rules are given with the table `crosswalk.csv` in `docs/DATA.md`.

## Imagery

| Tier | Sensors | Pixel | Period in the database |
|---|---|---|---|
| High resolution | Sentinel-2 (L2A), Landsat 8 and 9 (Collection 2 Level-2) | screened at 20 to 80 m: most passes at 40 m, most Landsat passes at 60 m | from April 2013 |
| Low resolution | Sentinel-3 OLCI; daily VIIRS images of NASA GIBS; MODIS is also used to check candidates | 300 m (OLCI); the VIIRS images are served on a 250 m grid | from November 2017 |

The current monitor reads the same Sentinel-2 and Landsat products on Google Earth Engine, at 20 m (Sentinel-2; 40 m for large areas) and 30 m (Landsat), every Landsat pass included. Its low-resolution lane reads every area it watches each day: the
VIIRS images of NASA GIBS (NOAA-20 and NOAA-21) and the Sentinel-3 OLCI water reflectance, from
EUMETSAT's near-real-time service about two hours after the pass (from the Planetary Computer, a few
days later, when that service cannot be reached). Until 9 December 2026 it read the VIIRS images
only, and only for the areas that Sentinel-2 does not image.
The candidates are found in the water reflectance; the pictures of a day show each OLCI pass in natural colour, drawn from the Level-1 product (top-of-atmosphere reflectance, as Copernicus Browser shows OLCI), from 10 December 2026 on.

## Screening

For every pass the first decision is whether the sea surface was visible.
If 70 % or more of the pixels of the zone's circle are neither cloud nor cloud shadow the pass is class A, with 30 % or more class B, with less class C.
A pass of class C counts as "not seen", never as "nothing there".

On a pass with the sea visible the following are measured.

- Discoloured water. Sun glint is estimated from the short-wave infrared and taken off; then the pixels are sought whose visible light is brighter than the ordinary water of the same image. A pixel is a candidate when it meets one of three rules: brightness, a green or brown colour, or the difference between green and red. Patches smaller than 0.02 km², patches that touch cloud, edges of cloud shadow, and pixels that are candidates at that zone all the time (reefs and shoals) are left out. The area, the distance and bearing from the zone centre, and the colour (brown, green, cyan, white) are recorded.
- Floating matter. Pixels where red is stronger than blue, near infrared weaker than red and short-wave infrared weaker still are counted as pumice.
- New land. Counted when pixels with the spectrum of land appear three times in a row at the same place away from the known coast.
- Hot pixels. Counted from two short-wave infrared bands. They never raise an alert alone; they raise the level of an alert that has another reason.
- Airborne band. A long, narrow grey band that is slightly and equally bright in every band from blue to 2.2 µm. Bands beside land or beside the zone centre are counted.
- Water colour of the zone. Recorded when the water of the whole zone is greener than the zone's own past.

A pass has one of four levels.

| Level | Meaning |
|---|---|
| L0 | The sea surface was not visible |
| L1 | The sea surface was visible and no candidate passed its threshold |
| L2 | Discoloured water, floating matter, new land, an airborne band or the water colour of the zone passed its threshold |
| L3 | Discoloured water of 1 km² or more and three times the threshold or more, or several reasons at once |

The threshold for discoloured water is 0.05 km². It is raised on passes with the sea only partly visible, on passes with sun glint, for white candidates and for Landsat, and it is never lower than twice the 75th percentile of the areas the zone showed in the past.
A pass with the sun lower than 15° raises no alert.
At volcanoes where something always shows, such as reefs, shoals or a young island that is being eroded, a pass raises an alert only when it exceeds the zone's own past.

In the low-resolution tier the areas of water of a different colour and of bright floating matter are measured in the daily image of each volcano, against the open ocean of the same image.
The bars in the lower panel of a timeline are these daily values; they have not been reviewed one by one, except the days the AI review of the current monitor has judged (below).

## Episodes

An episode is a run of alert passes (L2 or L3) of one zone with no more than 21 days between neighbours.
In the low-resolution survey it is a run of alert days.
Of the low-resolution episodes, the list holds only those where discoloured water lay within 5 km of the zone centre on two days or more.
Most of these were reviewed from the images; those at two reef zones were dismissed together, and a few are not reviewed.

## Review

The review had three stages.

1. First pass. AI assistants looked at a review figure for each episode (the alert pass, the usual appearance, a close-up, the short-wave infrared composite, the passes before and after) and either dismissed it with a cause such as cloud or sun glint, or flagged it for a second look with an interest from 1 to 3.
2. Second look. A lead AI reviewer went through the flagged episodes volcano by volcano in order of time and wrote reports.
3. The author's verdict. The author, a volcanologist, read the reports and judged some of the cases himself.

The field "Basis" of an episode says which stage its class comes from.
Each episode also carries a review status, as earthquake catalogues do: "human-reviewed" when the author has judged it from the images, "AI-reviewed" when only the AI-assisted review has looked at it, and "automatic" when nobody has looked at it: it rests on the screening and a date match, or on a decision taken for its whole zone.
The status carries the day of the author's review; passes added to an episode after that day were not part of it.

The current monitor's alerts are looked at by an AI model (Google Gemini) from the alert pass, a close-up of the candidate and the passes before and after.
From 10 December 2026 the same model also judges the days of the low-resolution lane that the screening ranks L2 or L3, from all passes of the day, geostationary images of the same day and earlier clear passes.
The days of that lane from 11 August to 9 December 2026 were judged afterwards by Claude Sonnet 5.5 (Anthropic) with the same instructions and the same pictures; on the 89 of those days that both models judged, they agreed on 87 about whether a volcanic phenomenon was present.
A low-resolution verdict concerns the volcano at the centre of the zone: a plume, ash, pumice or discoloured water that comes from another volcano is recorded as not volcanic, with the cause "activity of a neighbouring volcano" (the author's decision of 9 December 2026). The past days judged volcanic were judged again under this rule, and the 16 that it changed were replaced.
Its verdict gives an episode its class and the status "AI-reviewed" until the author judges the episode; it never takes an alert away.
The candidates of the one-year look at the areas of tiers 3 and 4 were judged in the same way, from the same pictures, by Claude Sonnet 5.5 (Anthropic); the cases it could not rule out (a probability of a volcanic phenomenon of 0.2 or more) are listed for the author.

The archives were searched twice in November 2026; the notes call the two runs the first and the second hindcast and refer to their reports.
The second run kept the review of the first for every episode that overlaps an episode reviewed there.
Where the two share no alert pass, the episode is listed as not reviewed; where they share only some, "Basis" says so.
"The owner" in the review notes means the author of this database.

## Classes

| Class | Meaning |
|---|---|
| Documented eruption period | The episode overlaps a period in the GVP eruption table or in this database's own list of events. Matched by date only, not looked at one by one |
| Likely volcanic | Discoloured water, pumice or new land at the position of the vent that the reviewers judged likely to be volcanic |
| Possibly volcanic | A volcanic origin cannot be excluded, but nothing is decisive |
| Recurrent discolouration | Pale water or turbidity that returns at the same place, as at a young island being eroded, a shoal over the vent or a bay with hydrothermal activity. Kept on record; not an alert |
| Airborne band | A faint band in the air beside an island. Whether it is thin cloud, dust or a fumarolic plume is not decided |
| Undetermined | A candidate of the lowest interest that was not looked at again |
| Not volcanic | Dismissed as cloud, sun glint, reef, bloom, a fault of the product and so on |
| Not reviewed | Not yet reviewed |

Discoloured water outlasts an eruption, so the match to a documented eruption period takes the period from 30 days before the start of the eruption to 90 days after its end.

For activity outside the documented eruption periods, the field "Earlier reports checked" says what was checked.
Where that field is empty, earlier reports were not checked.
A record in this database does not mean that the activity had not been reported.

## Observations by aircraft and ship in Japan

For the volcanoes of Japan there is a second record to compare with.
The Japan Coast Guard's database of submarine volcanoes (海域火山データベース) lists, volcano by volcano, the visits by aircraft and ship and what was seen. The observers are the Coast Guard and the Maritime Self-Defense Force, and one row is from the Japan Meteorological Agency.
The records since 2013 were taken from the pages of 14 volcanoes of this database on 14 November 2026.
Each record was sorted into "something seen" (discoloured water, floating matter, steam and the like), "nothing unusual" or "not visible", and the records of something seen were summarised in English; the Japanese text is the source's.
The source records what was seen and does not always take it for volcanic.
The page of a volcano shows these records in a table and as squares on the timeline. Their dates are Japan time, while the satellite passes are in UTC.

Every episode at these volcanoes is compared with the observations from 14 days before its start to 14 days after its end.
The field "Earlier reports checked" gives a digest of what the Coast Guard's database has for that time: what was reported, the visits that found nothing unusual, or no record. Where there is no record, it says from when to when the records used here run, because a table of the source can begin late and its newest visits may not be in it yet.
An observation counts for an episode when the feature it describes lies in the monitoring zone of the episode. One page of the source can cover several features, so what was seen at a neighbouring feature is named apart.
The comparison does not change a class.
Where the review dismissed an episode or left it undetermined, and the Coast Guard's database records something seen in its zone at the time, the author's review takes that episode first.
An aircraft sees a volcano for minutes, and the nearest satellite pass can be days away, so the two records can differ without either being wrong.

## Limits

- This is not real-time monitoring. Sentinel-2 has revisited a zone every 2 to 5 days in recent years and less often before 2018, and the screening and the review come after that.
- About half of all passes show the sea surface. A zone under persistent cloud has gaps of weeks in its record.
- Small activity, pale discoloured water and deep eruptions that leave nothing at the sea surface are not in the record. Nor is discoloured water under thick cloud or under an eruption plume. White steam cannot be told from cloud, nor volcanic ash from dust.
- The thresholds are provisional. In six known events labelled by eye, 46 of the 64 days on which a phenomenon was visible raised an alert; in the four events judged with fixed thresholds, 39 of 43 days.
- A volcano with frequent activity is judged against its own past, so its next activity can be passed over as "the usual range": the passes of Home Reef during the eruption that began in December 2025 raised no alert. The grey dots of a timeline show what was measured on every pass, alert or not.
- A low-resolution pixel is about 300 m, and small activity does not show. Most candidates come from blooms at high latitudes, glacial turbidity, reefs and the eruptions of neighbouring volcanoes, and only a part has been reviewed.
- The low-resolution record has gaps. The archive that was used holds only a part of the Sentinel-3 OLCI passes from July 2023 on, few for early 2018 and for May, July and August 2026, and none for February 2018 and March 2026. Days of the monitoring system's VIIRS record fill some of the gaps of 2026.
- Landsat takes more sun glint than Sentinel-2, and a larger share of its alerts was dismissed. A part of the Landsat passes of 2022 could not be read.
- The hindcast, which ends on 11 November 2025, read Landsat for every zone. The monitoring system reads Landsat only for the zones Sentinel-2 does not image, so from 12 November 2025 the zones of both sensors have Sentinel-2 passes only.
- An AI review both overlooks and misreads. An area is the sum of the pixels the rules took as candidates, not a calibrated measurement.
- The two parts are not one series. The current monitor reads a polygon instead of a circle, on another grid, and sets aside scenes that fail its image-quality checks (sea ice, a failed atmospheric correction, too little open water). The class of its episodes comes from the author's verdicts where there are any, else from the AI review (Google Gemini; Claude Sonnet 5.5 for the areas of tiers 3 and 4), and an episode no one has looked at yet is marked "not reviewed". Its search of the image archives sets each zone's thresholds from the zone's whole record, so where discoloured water lasted for years the thresholds are high and the water of quieter years stays below them. Where the two parts repeat the same scene, the pages show the current part (see "This database").

## Data

The tables are in `db/` of the GitHub repository, as CSV (UTF-8) and JSON. All times are UTC.
`db/aoi.geojson` holds the areas of interest, `db/areas.csv` one row per area and `db/crosswalk.csv` the area each zone is shown in.
The archive is under `db/legacy/`, the current monitor's part under `db/live/`, with the same columns where the tables are alike.

| File (in `db/legacy/`) | Content |
|---|---|
| `volcanoes.csv`, `zones.csv` | The volcanoes and their monitoring zones |
| `episodes.csv` | Every episode with its class, basis and review note (Japanese and English) |
| `passes/<volcano>.csv` | Every high-resolution pass, including the passes without an alert and those with the sea not visible |
| `lowres/<volcano>.csv` | The daily low-resolution record (days with the sea visible) |
| `known_periods.csv` | The eruption periods used for the matching |
| `jcg_observations.csv` | The observations by aircraft and ship at the volcanoes of Japan, from the Japan Coast Guard's database |
| `records/` | Records of concentric ring waves and of airborne bands |

The fields are described in `docs/DATA.md` of the repository.

For every pass with the sea visible there is a JPEG image of 640 by 320 pixels.
The left half is true colour, the right half the short-wave infrared composite, and the circle (in the current monitor's images, the polygon) is the monitoring zone.
The address is `https://gis.ikgm.net/submvolc/ql/<zone>/<zone>_<time>_<satellite>.jpg`.

## Sources

- Sentinel-2 and Sentinel-3: contains modified Copernicus Sentinel data (2015 to 2026), obtained from Element 84's Earth Search, Microsoft's Planetary Computer, Google Cloud's public copy of the Sentinel-2 products and EUMETSAT's Data Store (Sentinel-3 OLCI from December 2026).
- Landsat 8 and 9: data of the U.S. Geological Survey (USGS), obtained from the Planetary Computer.
- VIIRS and MODIS images: NASA's Global Imagery Browse Services (GIBS).
- Eruption periods and volcano numbers: Volcanoes of the World, Global Volcanism Program, Smithsonian Institution (retrieved on 11 November 2026).
- The positions of ten hydrothermal sites and the names of eleven targets without a GVP number: InterRidge Vents Database.
- Observations by aircraft and ship at the volcanoes of Japan: made by editing the Japan Coast Guard's database of submarine volcanoes (海域火山データベース, https://www1.kaiho.mlit.go.jp/kaiikiDB/list-2.htm, used on 14 November 2026). The author of this database extracted the records since 2013, sorted them and summarised them in English.
- The current monitor: Sentinel-2 (contains modified Copernicus Sentinel data 2026) and Landsat 8 and 9 (USGS) read on Google Earth Engine, with Google's Cloud Score+ for cloud; ESA WorldCover and the Copernicus DEM (GLO-30) for the coast.
- The one-year look at the areas of tiers 3 and 4: Sentinel-2 (contains modified Copernicus Sentinel data 2025–2026) read from Element 84's Earth Search with the products' own cloud masks, and Landsat 8 and 9 (USGS) read on Google Earth Engine.
- The areas of interest are the author's. The height of their top is read from the GEBCO 2025 Grid (GEBCO Compilation Group 2025) or from the author's compilation of ship-track bathymetry (CSTB).
- The land on the map is from Natural Earth; the map is drawn with Leaflet.

## Terms of use and citation

The data (the tables in `db/`, the files in `curation/`, these texts and the images) are under CC BY 4.0; the code is under the MIT licence.
The images are made from Copernicus Sentinel and Landsat data, so please also give the sources above when you reuse them.
What was taken from the Smithsonian's catalogue, from the InterRidge database and from the Japan Coast Guard's database stays under the terms of those sources.

An example of a citation:

Ikegami, F. (2026). Submarine Volcano Activity Database. https://github.com/geoign/submarine-volcano-activity

The author is Fumihiko Ikegami (Ikegami GeoResearch). Contact: f.ikegami@gmail.com
