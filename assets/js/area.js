// Area page: one area of the author's AOI (or a volcano of the archive outside every area) with
// the records of both parts: the archive of the first system (db/legacy/) for the zones that fall
// in it, and the live monitor (db/live/). Facts, map, timeline, pass images, episodes, figures,
// records, zones.

import {
  CLASSES, RANK, DB, LANG, t, el, clear, add, renderChrome, loadJSON, loadCSV, onLang, onTheme, applyI18n, cssVar,
  countryName, classLabel, classBadge, phenomena, fmtNum, fmtInt, fmtLatLon, dateRange, noteText,
  quicklookURL, lowresURL, satName, showError,
} from "./common.js";
import { Timeline, ms, DAY } from "./timeline.js";
import { loadAreas, loadCrosswalk, episodeArea, areaName, areaAlt, lastDay, legacyEpisodeShown, legacyPassTest, LIVE, LEGACY, screenedText, methodText } from "./data.js";

renderChrome("");

const id = new URLSearchParams(location.search).get("id") || "";
const wantEpisode = new URLSearchParams(location.search).get("ep") || "";
const $ = (x) => document.getElementById(x);
const S = { zone: "", showDismissed: false, listDismissed: false, selected: null, target: wantEpisode };
let A, R, feature, meta, liveMeta, legacyVols, zones, episodes, passes, lowres, periods, figures, ring, bands, reports, chart, passByKey, last;
let nRepeated = 0;

const siteOf = (z) => (z.endsWith("-LS") ? z.slice(0, -3) : z);
const stamp = (p) => p.time.slice(0, 4) + p.time.slice(5, 7) + p.time.slice(8, 10) + "T" + p.time.slice(11, 13) + p.time.slice(14, 16);
const obsId = (p) => `${p.zone_id}_${stamp(p)}_${p.sat}`;

function partialDate(s, end) {
  if (!s) return null;
  const [y, m, d] = s.split("-").map(Number);
  if (!end) return Date.UTC(y, (m || 1) - 1, d || 1);
  if (d) return Date.UTC(y, m - 1, d) + DAY;
  if (m) return Date.UTC(y, m, 1);
  return Date.UTC(y + 1, 0, 1);
}

async function load() {
  const all = await loadAreas();
  A = all.byId.get(id);
  if (!A) {
    // An id of the archive (a volcano or a zone) leads to the area it lies in.
    const { zoneArea } = await loadCrosswalk();
    const to = zoneArea.get(`${id}-A`) || zoneArea.get(id) || zoneArea.get(`W-${id}`);
    if (to && all.byId.has(to)) { location.replace(`area.html?id=${encodeURIComponent(to)}${wantEpisode ? `&ep=${encodeURIComponent(wantEpisode)}` : ""}`); return false; }
    throw Object.assign(new Error(t("v.notfound")), { plain: true });
  }
  const LZ = all.liveZones.zones || {};
  meta = all.meta; liveMeta = all.liveMeta;
  last = lastDay(meta, liveMeta);
  const [areaRows, cross, aoi, legZones, legEps, legKnown, legVols, liveEps, liveKnown] = await Promise.all([
    loadCSV(DB + "areas.csv"), loadCrosswalk(), loadJSON(DB + "aoi.geojson").catch(() => null),
    loadCSV(LEGACY + "zones.csv"), loadCSV(LEGACY + "episodes.csv"), loadCSV(LEGACY + "known_periods.csv"),
    loadCSV(LEGACY + "volcanoes.csv"),
    loadCSV(LIVE + "episodes.csv", { optional: true }), loadCSV(LIVE + "known_periods.csv", { optional: true }),
  ]);
  R = areaRows.find((r) => r.area_id === id) || {};
  feature = aoi ? aoi.features.find((f) => f.properties.id === id) : null;
  const { rows: cw, zoneArea } = cross;
  const mine = new Set(cw.filter((r) => r.source === "legacy" && r.area_id === id).map((r) => r.zone_id));
  // An archive volcano of a zone in this area that is another volcano (curation/area_neighbours.csv):
  // its records stay here, its summary and eruptions are not this area's.
  const neighbours = new Set((R.neighbour_volcanoes || "").split(" ").filter(Boolean));
  legacyVols = legVols.filter((v) => A.legacy.includes(v.volcano_id) && !neighbours.has(v.volcano_id));
  zones = legZones.filter((z) => mine.has(z.zone_id)).map((z) => ({ ...z, part: "legacy" }));
  for (const z of A.live) {
    const lz = LZ[z] || {};
    zones.push({ zone_id: z, volcano_id: "", tier: "highres", name: areaName(A), kind: t("a.zone.polygon"), lat: A.lat, lon: A.lon,
      radius_km: "", sensors: lz.sensors || "", part: "live" });
    if (lz.lowres) zones.push({ zone_id: `W-${z}`, volcano_id: "", tier: "lowres", name: areaName(A), kind: "", lat: A.lat, lon: A.lon,
      radius_km: "30", sensors: "lowres", part: "live" });
  }
  episodes = [
    ...legEps.filter((e) => episodeArea(e, zoneArea) === id && legacyEpisodeShown(all, e)).map((e) => ({ ...e, part: "legacy" })),
    ...liveEps.filter((e) => A.live.includes(e.volcano_id)).map((e) => ({ ...e, part: "live" })),
  ].map((e) => ({ ...e, t0: ms(e.start), t1: ms(e.end) }));
  const lastT = ms(last) + DAY;
  periods = [...legKnown.filter((k) => A.legacy.includes(k.volcano_id) && !neighbours.has(k.volcano_id)),
    ...liveKnown.filter((k) => A.live.includes(k.volcano_id))]
    .map((k) => ({
      ...k, t0: partialDate(k.start, false),
      // Continuing when the catalogue was read: the band runs to the end of the record, whatever end date
      // the catalogue gives. No end date otherwise: the end is not on record.
      t1: k.continuing === "yes" ? lastT : (partialDate(k.end, true) ?? partialDate(k.start, true)),
    })).filter((k) => k.t0 !== null);
  // Passes and days of both parts; the archive's low-resolution days go with the volcano's main area.
  const lowVols = A.legacy.filter((v) => zoneArea.get(`W-${v}`) === id);
  const [legP, livP, legL, livL, fg, rw, ab, jc] = await Promise.all([
    Promise.all(A.legacy.map((v) => loadCSV(`${LEGACY}passes/${v}.csv`, { optional: true }))),
    Promise.all(A.live.map((z) => loadCSV(`${LIVE}passes/${z}.csv`, { optional: true }))),
    Promise.all(lowVols.map((v) => loadCSV(`${LEGACY}lowres/${v}.csv`, { optional: true }))),
    Promise.all(A.live.filter((z) => (LZ[z] || {}).lowres).map((z) => loadCSV(`${LIVE}lowres/${z}.csv`, { optional: true })
      .then((rows) => rows.map((r) => ({ ...r, lzone: z, larea: (LZ[z] || {}).lowres_area || "circle" }))))),
    loadCSV(LEGACY + "figures.csv", { optional: true }), loadCSV(LEGACY + "records/ring_waves.csv", { optional: true }),
    loadCSV(LEGACY + "records/airborne_bands.csv", { optional: true }), loadCSV(LEGACY + "jcg_observations.csv", { optional: true }),
  ]);
  const shown = legacyPassTest(all, A, livP.flat());
  const legRows = legP.flat().filter((p) => mine.has(siteOf(p.zone_id)) && shown(p));
  nRepeated = legP.flat().filter((p) => mine.has(siteOf(p.zone_id)) && !shown(p)).length;
  passes = [...legRows.map((p) => ({ ...p, part: "legacy" })), ...livP.flat().map((p) => ({ ...p, part: "live" }))]
    .map((p) => ({ ...p, t: ms(p.time), dw: Number(p.dw_km2 || 0), alert: p.level === "L2" || p.level === "L3", img: p.img === "1",
      site: siteOf(p.zone_id) }))
    .sort((a, b) => a.t - b.t);
  passByKey = new Map(passes.map((p) => [obsId(p), p]));
  const seenDay = new Set();
  // A day of both parts is the live part's day (the live days come first).
  lowres = [...livL.flat().map((d) => ({ ...d, part: "live" })), ...legL.flat().map((d) => ({ ...d, part: "legacy" }))]
    .filter((d) => (seenDay.has(d.date) ? false : (seenDay.add(d.date), true)))
    .map((d) => ({ ...d, t: ms(d.date), dw: Number(d.dw_km2 || 0), alert: d.level === "L2" || d.level === "L3" }))
    .sort((a, b) => a.t - b.t);
  // An alert day of the live part whose card is in the image store is shown like a pass: in the strip and
  // the viewer, with the low-resolution episode it belongs to.
  const lowEps = episodes.filter((e) => e.tier === "lowres" && e.part === "live");
  for (const d of lowres) {
    d.kind = "lowres";
    d.img = d.part === "live" && d.alert && d.img === "1";
    const e = d.alert && lowEps.find((x) => x.zone_id === `W-${d.lzone}` && x.start <= d.date && d.date <= x.end);
    d.episode_id = e ? e.episode_id : "";
  }
  figures = fg.filter((f) => A.legacy.includes(f.volcano_id) && (zoneArea.get(`${f.volcano_id}-A`) || id) === id);
  ring = rw.filter((r) => mine.has(siteOf(r.zone_id)));
  bands = ab.filter((r) => mine.has(siteOf(r.zone_id)));
  // A reported day can be a month or a range; the mark sits in the middle of it. An observation counts
  // for the zones its feature lies in; one outside every zone goes with the volcano's main area.
  reports = jc.filter((r) => A.legacy.includes(r.volcano_id)
    && (r.zones ? r.zones.split(" ").some((z) => mine.has(z)) : (zoneArea.get(`${r.volcano_id}-A`) || id) === id))
    .map((r) => {
      const [a, b] = r.date.split("/");
      return { ...r, t0: partialDate(a, false), t1: partialDate(b || a, true) };
    }).filter((r) => r.t0 !== null && r.t1 !== null);
}

// ------------------------------------------------------------------ head

function topClass() {
  const present = episodes.map((e) => RANK[e.class]).filter((r) => r !== undefined);
  return present.length ? CLASSES[Math.min(...present)] : "";
}

function statusText() {
  if (A.status === "monitored") return t("a.status.monitored", { tier: A.tier });
  if (A.status === "screened") return screenedText(A);
  if (A.status === "excluded") return t("a.status.excluded");
  if (A.status === "archive") return t("a.status.archive");
  return t("a.status.not_monitored", { tier: A.tier });
}

function renderHead() {
  document.title = `${areaName(A)} · ${t("site.title")}`;
  const alt = areaAlt(A);
  const gvps = (R.gvp_numbers || "").split(" ").filter(Boolean);
  const gvp = gvps.length ? gvps.flatMap((g, i) => [i ? ", " : "", el("a", { href: `https://volcano.si.edu/volcano.cfm?vn=${g}`, target: "_blank", rel: "noopener", text: g })]) : ["–"];
  const active = episodes.filter((e) => e.class !== "nonvolcanic").length;
  const human = episodes.filter((e) => e.review_status === "human-reviewed").length;
  const hi = passes.length, usable = passes.filter((p) => p.cls === "A" || p.cls === "B").length;
  const lastAct = episodes.filter((e) => RANK[e.class] <= 2).reduce((d, e) => (e.end > d ? e.end : d), "");
  const lz = A.liveZone || {};
  const baseline = lz.baseline_class || (legacyVols[0] && legacyVols[0].baseline_class) || "";
  const elev = R.top_elev_m !== undefined && R.top_elev_m !== "" ? `${fmtInt(R.top_elev_m)} m (${R.top_elev_src})` : "";
  const tile = (label, value, sub) => el("div", { class: "tile" }, el("div", { class: "label", text: label }),
    el("div", { class: "value" }, value), sub ? el("div", { class: "sub", text: sub }) : null);
  const top = topClass();
  const fact = (k, v) => (v === "" || v === null || v === undefined ? null : el("span", {}, `${t(k)}: `, el("b", {}, v)));
  add(clear($("head")),
    el("div", { class: "vhead" }, el("h1", { text: areaName(A) }), alt ? el("span", { class: "alt", text: alt }) : null,
      top ? classBadge(top) : null),
    el("div", { class: "facts" },
      fact("a.facts.status", statusText()),
      A.excluded ? fact("a.facts.excluded", A.excluded) : null,
      fact("a.facts.method", methodText(A.liveZone)),
      fact("v.facts.position", fmtLatLon(A.lat, A.lon)),
      fact("a.facts.elev", elev),
      R.area_km2 ? fact("a.facts.size", `${fmtNum(R.area_km2, 1)} km²`) : null,
      fact("v.facts.country", R.countries ? R.countries.split(" / ").map(countryName).join(" / ") : ""),
      fact("v.facts.gvp", gvps.length ? el("span", {}, ...gvp) : ""),
      fact("v.facts.coverage", lz.sensors ? t("coverage." + (lz.sensors === "s2" ? "s2" : lz.sensors.includes("s2") ? "s2+landsat" : lz.sensors === "landsat" ? "landsat" : "lowres_only")) : ""),
      fact("v.facts.baseline", baseline ? t("baseline." + baseline) : "")),
    R.tier_note ? el("p", { class: "summary" }, el("b", { text: t("a.note") + ": " }), R.tier_note) : null,
    lz.note_en || lz.note_ja ? el("p", { class: "summary" }, el("b", { text: t("a.ownerNote") + ": " }),
      LANG === "ja" ? lz.note_ja || lz.note_en : lz.note_en || lz.note_ja) : null,
    A.liveFrom && nRepeated ? el("p", { class: "notice", text: t("a.repeated", { d: A.liveFrom, n: nRepeated.toLocaleString() }) }) : null,
    ...legacyVols.map((v) => {
      const sum = noteText(v, "summary");
      if (!sum.text) return null;
      const label = legacyVols.length > 1 || v.name !== A.name ? `${LANG === "ja" && v.name_ja ? v.name_ja : v.name}: ` : "";
      return el("p", { class: "summary", lang: sum.fallback ? (LANG === "ja" ? "en" : "ja") : null }, label ? el("b", { text: label }) : null, sum.text);
    }),
    el("div", { class: "tiles" },
      hi ? tile(t("v.tile.passes"), fmtInt(hi), t("v.tile.passes.sub", { usable: fmtInt(usable) })) : null,
      hi ? tile(t("v.tile.period"), dateRange(passes[0].time.slice(0, 7), passes[hi - 1].time.slice(0, 7))) : null,
      lowres.length ? tile(t("v.tile.lowres"), fmtInt(lowres.length), t("v.tile.lowres.sub")) : null,
      tile(t("v.tile.episodes"), fmtInt(episodes.length), t("v.tile.episodes.sub", { n: fmtInt(active), h: fmtInt(human) })),
      tile(t("v.tile.last"), lastAct || t("v.tile.none"), t("v.tile.last.sub"))));
}

// ------------------------------------------------------------------ map of the area

let areaMap = null;
let mapPending = false, mapObserver = null;

// The map is made when its box has a size: a page loaded in a hidden tab or pane lays the box out at
// zero size, and Leaflet keeps the size it first read until the map has a view.
function renderMap() {
  const box = $("areamap");
  if (!box || !window.L) return;
  if (areaMap) { areaMap.remove(); areaMap = null; }
  $("map-section").hidden = false;
  const circles = zones.some((z) => z.part === "legacy" && z.tier === "highres");
  $("map-help").textContent = t(feature ? (circles ? "a.map.help" : "a.map.help.polygon") : "a.map.help.legacy");
  if (!mapObserver) {
    mapObserver = new ResizeObserver(() => {
      if (!box.clientWidth || !box.clientHeight) return;
      if (mapPending) { mapPending = false; drawMap(box); } else if (areaMap) areaMap.invalidateSize();
    });
    mapObserver.observe(box);
  }
  if (box.clientWidth && box.clientHeight) drawMap(box);
  else mapPending = true;
}

function drawMap(box) {
  const L = window.L;
  const ref = A.lon;
  const near = (lon) => { while (lon - ref > 180) lon -= 360; while (lon - ref < -180) lon += 360; return lon; };
  areaMap = L.map(box, { renderer: L.canvas(), zoomSnap: 0.25, attributionControl: true, scrollWheelZoom: false });
  areaMap.attributionControl.setPrefix(false).addAttribution(t("map.attrib"));
  let bounds = null;
  const extend = (b) => { bounds = bounds ? bounds.extend(b) : L.latLngBounds(b.getSouthWest(), b.getNorthEast()); };
  if (feature) {
    const rings = feature.geometry.coordinates.map((ring) => ring.map(([x, y]) => [y, near(x)]));
    extend(L.polygon(rings).getBounds());
  }
  const legacy = zones.filter((z) => z.part === "legacy" && z.tier === "highres")
    .map((z) => ({ z, c: L.latLng(Number(z.lat), near(Number(z.lon))), r: Number(z.radius_km) * 1000 }));
  for (const { c, r } of legacy) extend(c.toBounds(2 * r));
  const here = L.latLng(A.lat, near(A.lon));
  if (!bounds) extend(here.toBounds(10000));
  areaMap.fitBounds(bounds.pad(0.25), { maxZoom: 12 });
  const map = areaMap;
  loadJSON("assets/land.json").then((land) => {
    if (map !== areaMap) return;
    const rings = land.map((poly) => poly.map((ring) => ring.map(([x, y]) => [y, near(x)])));
    L.polygon(rings, { stroke: false, fillColor: cssVar("--land"), fillOpacity: 1, interactive: false }).addTo(map).bringToBack();
  }).catch(() => {});
  if (feature) {
    const rings = feature.geometry.coordinates.map((ring) => ring.map(([x, y]) => [y, near(x)]));
    L.polygon(rings, { color: cssVar("--ink"), weight: 2, fillOpacity: 0.06 }).addTo(map)
      .bindTooltip(() => el("span", { text: `${areaName(A)} (${t("a.map.polygon")})` }));
  }
  for (const { z, c, r } of legacy) {
    L.circle(c, { radius: r, color: cssVar("--muted"), weight: 1.2, dashArray: "4 3", fill: false }).addTo(map)
      .bindTooltip(() => el("span", { text: `${z.zone_id} · ${z.name} (${t("a.map.legacy")})` }));
  }
  if (!feature && !legacy.length) L.circle(here, { radius: 5000, color: cssVar("--muted"), fill: false }).addTo(map);
}

// ------------------------------------------------------------------ timeline and viewer

function zonePasses() { return S.zone ? passes.filter((p) => p.site === S.zone) : passes; }
function viewable() {
  return [...zonePasses().filter((p) => p.img), ...lowres.filter((d) => d.img)].sort((a, b) => a.t - b.t);
}
function isShownAlert(p) {
  if (!p.alert) return false;
  const e = chart.byEpisode.get(p.episode_id);
  return S.showDismissed || !e || e.class !== "nonvolcanic";
}

function feedChart() {
  const zp = zonePasses();
  const eps = S.zone ? episodes.filter((e) => e.tier === "lowres" || e.zone_id === S.zone) : episodes;
  const all = [...passes.map((p) => p.t), ...lowres.map((d) => d.t), ...episodes.flatMap((e) => [e.t0, e.t1]),
    ...reports.flatMap((r) => [r.t0, r.t1])];
  // With a zone chosen, the reports of the features in it; a feature outside every zone shows with all zones only.
  const reps = S.zone ? reports.filter((r) => r.zones.split(" ").includes(siteOf(S.zone))) : reports;
  const d0 = Math.min(...all), d1 = Math.max(...all, ms(last));
  const pad = (d1 - d0) * 0.012 + 5 * DAY;
  chart.showDismissed = S.showDismissed;
  chart.setData({ passes: zp, lowres, episodes: eps, periods, reports: reps, domain: [d0 - pad, d1 + pad] });
}

function renderLegend() {
  const present = CLASSES.filter((c) => episodes.some((e) => e.class === c) && (c !== "nonvolcanic" || S.showDismissed));
  const item = (key, text) => el("span", {}, key, text);
  add(clear($("legend")),
    ...present.map((c) => item(el("i", { class: `dot ${c}` }), classLabel(c))),
    passes.some((p) => !p.alert && p.cls !== "C" && p.dw >= 0.05) ? item(el("i", { class: "key-dot", style: "width:5px;height:5px;background:var(--muted)" }), t("v.legend.measured")) : null,
    passes.length ? item(el("i", { class: "key-tick" }), t("v.legend.seen")) : null,
    passes.length ? item(el("i", { class: "key-tick", style: "opacity:.45;height:6px" }), t("v.legend.cloud")) : null,
    periods.length ? item(el("i", { class: "key-band" }), t("v.legend.eruption")) : null,
    reports.length ? item(el("i", { class: "key-dot", style: "width:7px;height:7px;border-radius:0;background:var(--ink)" }), t("v.legend.jcg")) : null,
    lowres.length ? item(el("i", { class: "key-bar" }), t("v.legend.lowres")) : null);
}

function renderStrip() {
  const box = clear($("strip"));
  if (!chart.range) return;
  const [a, b] = chart.range;
  let list = viewable().filter((p) => p.t >= a && p.t <= b);
  const LIMIT = 80;
  if (list.length > LIMIT) {
    const alerts = list.filter(isShownAlert);
    if (alerts.length) list = alerts.slice(-LIMIT);
    else { const step = list.length / LIMIT; list = Array.from({ length: LIMIT }, (_, i) => list[Math.floor(i * step)]); }
  }
  if (S.selected && !list.includes(S.selected) && S.selected.t >= a && S.selected.t <= b) {
    list.push(S.selected);
    list.sort((x, y) => x.t - y.t);
  }
  for (const p of list) {
    const e = chart.byEpisode.get(p.episode_id);
    const cls = isShownAlert(p) ? (e ? e.class : "unreviewed") : null;
    const low = p.kind === "lowres";
    const b2 = el("button", { type: "button", class: low ? "lowres" : null, "aria-current": String(p === S.selected), onclick: () => select(p),
      title: low ? `${p.date} · ${t("tier.lowres")} · ${p.src.toUpperCase()}` : `${p.time.replace("T", " ")} UTC · ${satName(p.sat)}` },
      low ? el("span", { class: "crop" }, el("img", { loading: "lazy", alt: "", src: lowresURL(meta.image_base, p) }))
        : el("img", { loading: "lazy", alt: "", src: quicklookURL(meta.image_base, p), width: 116, height: 116 }),
      el("span", { class: "cap" }, low ? p.date : p.time.slice(0, 10), cls ? el("i", { class: `dot ${cls}` }) : null));
    b2._pass = p;
    box.append(b2);
  }
  const cur = [...box.children].find((x) => x._pass === S.selected);
  if (cur) box.scrollLeft = cur.offsetLeft - box.clientWidth / 2 + 60;
}

function renderPass() {
  const p = S.selected, info = clear($("pass-info")), img = $("ql"), open = $("ql-open");
  if (!p) {
    img.hidden = true; open.hidden = true;
    info.append(el("p", { class: "notice", text: t("v.image.none") }));
    return;
  }
  // The labels of the two halves belong to a quicklook; a low-resolution card labels its own panels.
  document.querySelector("#viewer-section .halves").hidden = p.kind === "lowres";
  img.classList.toggle("card", p.kind === "lowres");
  if (p.kind === "lowres") { renderLowresDay(p); return; }
  const url = quicklookURL(meta.image_base, p);
  img.hidden = false;
  img.alt = `${areaName(A)} ${p.time} UTC ${satName(p.sat)}`;
  img.onerror = () => { img.hidden = true; info.prepend(el("p", { class: "error", text: t("v.image.missing") })); };
  img.src = url;
  open.hidden = false; open.href = url;
  const e = chart.byEpisode.get(p.episode_id);
  const row = (k, v) => (v === "" || v === null || v === undefined ? [] : [el("dt", { text: k }), el("dd", {}, v)]);
  const has = (x) => Number(x) > 0;
  info.append(el("dl", {},
    ...row(t("v.pass.time"), p.time.replace("T", " ")),
    ...row(t("v.pass.sat"), satName(p.sat)),
    ...row(t("v.pass.zone"), p.zone_id),
    ...row(t("v.pass.cls"), `${p.cls} · ${t("v.pass.cls." + p.cls)}`),
    ...row(t("v.pass.level"), p.level + (p.reasons ? ` · ${phenomena(p.reasons)}` : "")),
    ...row(t("v.pass.dw"), `${fmtNum(p.dw, 2)} km²` + (p.colour && p.colour !== "none" && has(p.dw) ? ` (${t("colour." + p.colour)})` : "")),
    ...(has(p.dw) && p.dist_km !== "" ? row(t("v.pass.pos"), t(p.bearing !== "" && p.bearing !== undefined ? "v.pass.pos.fmt" : "v.pass.pos.dist", { d: p.dist_km, b: p.bearing })) : []),
    ...(has(p.fl_km2) ? row(t("v.pass.fl"), `${fmtNum(p.fl_km2, 2)} km²`) : []),
    ...(has(p.nl_km2) ? row(t("v.pass.nl"), `${fmtNum(p.nl_km2, 2)} km²`) : []),
    ...(has(p.th_px) ? row(t("v.pass.th"), p.th_px) : []),
    ...(has(p.ap_km2) ? row(t("v.pass.ap"), `${fmtNum(p.ap_km2, 2)} km²`) : []),
    ...(e ? row(t("v.pass.episode"), el("a", { href: `#ep-${e.episode_id}`, onclick: (ev) => { ev.preventDefault(); revealEpisode(e); } },
      classBadge(e.class, true))) : [])));
}

/** The card of a low-resolution day in the viewer, with what the screening measured on it. */
function renderLowresDay(d) {
  const info = clear($("pass-info")), img = $("ql"), open = $("ql-open");
  const url = lowresURL(meta.image_base, d);
  img.hidden = false;
  img.alt = `${areaName(A)} ${d.date} ${t("tier.lowres")} ${d.src.toUpperCase()}`;
  img.onerror = () => { img.hidden = true; info.prepend(el("p", { class: "error", text: t("v.image.missing") })); };
  img.src = url;
  open.hidden = false; open.href = url;
  const e = chart.byEpisode.get(d.episode_id);
  const row = (k, v) => (v === "" || v === null || v === undefined ? [] : [el("dt", { text: k }), el("dd", {}, v)]);
  info.append(el("dl", {},
    ...row(t("v.low.day"), d.date),
    ...row(t("v.low.images"), `${t("tier.lowres")} · ${d.src.toUpperCase()}`),
    ...row(t("v.low.passes"), d.n_passes),
    ...row(t("v.pass.level"), d.level),
    ...row(t("v.pass.dw"), `${fmtNum(d.dw, 2)} km²`),
    ...(Number(d.dw_two_pass_km2) > 0 ? row(t("v.low.two"), `${fmtNum(d.dw_two_pass_km2, 2)} km²`) : []),
    ...(e ? row(t("v.pass.episode"), el("a", { href: `#ep-${e.episode_id}`, onclick: (ev) => { ev.preventDefault(); revealEpisode(e); } },
      classBadge(e.class, true))) : [])),
  el("p", { class: "notice", text: `${t("v.low.card")} ${t(d.larea === "polygon" ? "v.low.areaPolygon" : "v.low.areaCircle")}` }));
}

/** Scroll to the card of an episode; a dismissed one is listed first if the list hides them. */
function revealEpisode(e) {
  S.target = e.episode_id;
  if (e.class === "nonvolcanic") S.listDismissed = true;
  renderEpisodes();
  const node = document.getElementById(`ep-${e.episode_id}`);
  if (node) node.scrollIntoView({ behavior: "smooth", block: "center" });
}

function select(p, opts) {
  S.selected = p;
  chart.select(p, opts);
  renderPass();
  renderStrip();
}

function step(dir, alertsOnly) {
  const list = viewable().filter((p) => !alertsOnly || isShownAlert(p));
  if (!list.length) return;
  const cur = S.selected ? S.selected.t : (dir > 0 ? -Infinity : Infinity);
  const next = dir > 0 ? list.find((p) => p.t > cur) : [...list].reverse().find((p) => p.t < cur);
  if (next) select(next, { reveal: true });
}

function setupTimeline() {
  if (!passes.length && !lowres.length && !episodes.length) return;
  $("timeline-section").hidden = false;
  chart = new Timeline($("chart"), $("tip"), { onSelect: (p) => select(p), onRange: () => queueStrip() });
  const hi = zones.filter((z) => z.tier === "highres");
  const sel = $("zone");
  if (hi.length > 1) {
    sel.append(el("option", { value: "", text: t("v.zone.all") }), ...hi.map((z) => el("option", { value: z.zone_id, text: `${z.zone_id} · ${z.name} (${t("part." + z.part)})` })));
    sel.addEventListener("change", () => { S.zone = sel.value; feedChart(); renderStrip(); });
  } else $("zone-label").hidden = true;
  $("dismissed").addEventListener("change", (e) => { S.showDismissed = e.target.checked; feedChart(); renderLegend(); renderStrip(); });
  $("range").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-range]");
    if (!b) return;
    const [d0, d1] = chart.domain;
    if (b.dataset.range === "all") chart.setRange(d0, d1);
    else { const end = S.selected ? Math.min(d1, S.selected.t + Number(b.dataset.range) * 182 * DAY) : d1; chart.setRange(end - Number(b.dataset.range) * 365 * DAY, end); }
  });
  $("zoom-in").addEventListener("click", () => chart.zoom(0.6, S.selected && S.selected.t > chart.range[0] && S.selected.t < chart.range[1] ? S.selected.t : undefined));
  $("zoom-out").addEventListener("click", () => chart.zoom(1 / 0.6));
  $("prev").addEventListener("click", () => step(-1, false));
  $("next").addEventListener("click", () => step(1, false));
  $("prev-alert").addEventListener("click", () => step(-1, true));
  $("next-alert").addEventListener("click", () => step(1, true));
  $("chart").addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") { step(-1, e.shiftKey); e.preventDefault(); }
    else if (e.key === "ArrowRight") { step(1, e.shiftKey); e.preventDefault(); }
    else if (e.key === "+" || e.key === "=") chart.zoom(0.6);
    else if (e.key === "-") chart.zoom(1 / 0.6);
  });
  feedChart();
  renderLegend();
  const own = [(A.liveZone || {}).baseline_class, ...legacyVols.map((v) => v.baseline_class)].some((b) => b && b !== "quiet");
  $("own-history").hidden = !own || !passes.length;
  if (passes.some((p) => p.img) || lowres.some((d) => d.img)) $("viewer-section").hidden = false;

  // What to show first: the episode asked for, else the latest significant one.
  const order = (e) => [RANK[e.class] <= 2 ? 0 : e.class === "nonvolcanic" ? 2 : 1, -e.t1];
  const pick = episodes.find((e) => e.episode_id === wantEpisode)
    || [...episodes].sort((a, b) => order(a)[0] - order(b)[0] || order(a)[1] - order(b)[1])[0];
  if (wantEpisode && pick) showEpisode(pick, false);
  else {
    const p = pick && frameOf(pick);
    if (p) select(p); else { const v = viewable(); if (v.length) select(v[v.length - 1]); else renderStrip(); }
  }
}

let stripTimer = 0;
function queueStrip() { clearTimeout(stripTimer); stripTimer = setTimeout(renderStrip, 150); }

function showEpisode(e, scroll = true) {
  let refeed = false;
  if (e.class === "nonvolcanic" && !S.showDismissed) { S.showDismissed = true; $("dismissed").checked = true; refeed = true; }
  // An episode of another zone than the one chosen: back to all zones, or its passes would not be drawn.
  if (S.zone && e.tier === "highres" && e.zone_id !== S.zone) { S.zone = ""; $("zone").value = ""; refeed = true; }
  if (refeed) { feedChart(); renderLegend(); }
  const pad = Math.max(60 * DAY, (e.t1 - e.t0) * 0.6);
  chart.setRange(e.t0 - pad, e.t1 + pad + DAY);
  const p = frameOf(e);
  if (p) select(p);
  if (scroll) $("timeline-section").scrollIntoView({ behavior: "smooth", block: "start" });
}

/** The image that stands for an episode: its peak pass, or for a low-resolution episode its peak day
 *  (else its largest day) with a card. */
function frameOf(e) {
  if (e.tier !== "lowres") { const p = passByKey.get(e.peak); return p && p.img ? p : null; }
  const days = lowres.filter((d) => d.img && d.episode_id === e.episode_id);
  return days.find((d) => d.date === e.peak) || days.sort((a, b) => b.dw - a.dw)[0] || null;
}

// ------------------------------------------------------------------ episodes

function renderEpisodes() {
  if (!episodes.length) return;
  $("episodes-section").hidden = false;
  const dismissed = episodes.filter((e) => e.class === "nonvolcanic").length;
  const btn = $("toggle-dismissed");
  btn.hidden = !dismissed;
  btn.textContent = S.listDismissed ? t("v.episodes.hideDismissed") : t("v.episodes.showDismissed", { n: dismissed });
  btn.onclick = () => { S.listDismissed = !S.listDismissed; renderEpisodes(); };
  const box = clear($("episodes"));
  const list = episodes.filter((e) => S.listDismissed || e.class !== "nonvolcanic" || e.episode_id === S.target)
    .sort((a, b) => b.t0 - a.t0);
  if (!list.length) box.append(el("p", { class: "notice", text: t(dismissed ? "v.episodes.onlyDismissed" : "v.episodes.none") }));
  for (const e of list) {
    const note = noteText(e, "note"), owner = noteText(e, "owner"), cur = noteText(e, "curation");
    const low = e.tier === "lowres";
    const extra = (label, value) => (value ? el("p", { class: "extra" }, el("b", { text: label + ": " }), value) : null);
    box.append(el("article", { class: `episode ${e.class}${e.episode_id === S.target ? " target" : ""}`, id: `ep-${e.episode_id}` },
      el("div", { class: "top" },
        el("span", { class: "dates", text: dateRange(e.start, e.end) }), classBadge(e.class),
        el("span", { class: "tag", text: t("tier." + e.tier) }),
        el("span", { class: "tag", text: t("part." + e.part) }),
        el("span", { class: `tag${e.review_status === "human-reviewed" ? " human" : ""}`,
          text: t("status." + e.review_status) + (e.reviewed_at ? ` ${e.reviewed_at}` : "") }),
        el("span", { class: "nums", text: [
          phenomena(e.phenomena), e.max_dw_km2 && Number(e.max_dw_km2) > 0 ? t("v.ep.maxdw", { v: fmtNum(e.max_dw_km2, 2) }) : "",
          t(low ? "v.ep.days" : "v.ep.passes", { a: e.n_detect, u: e.n_seen }), e.sensors, low ? "" : e.zone_id,
        ].filter(Boolean).join(" · ") })),
      note.text ? foldable(el("p", { class: "note", lang: note.fallback ? (LANG === "ja" ? "en" : "ja") : null, text: note.text })) : null,
      extra(t("v.ep.cause"), e.class === "nonvolcanic" && e.cause ? t("cause." + e.cause) : ""),
      extra(t("v.ep.known"), e.known_ref),
      extra(t("v.ep.owner"), owner.text),
      extra(t("v.ep.prior"), e.prior_reports),
      extra(t("v.ep.curation"), cur.text),
      extra(t("v.ep.basis"), e.basis ? t("basis." + e.basis) : ""),
      el("div", { class: "actions" },
        el("button", { type: "button", class: "btn", text: t("v.ep.show"), onclick: () => showEpisode(e) }),
        e.image ? el("a", { class: "btn", href: `${meta.image_base}/${e.image}`, target: "_blank", rel: "noopener", text: t("v.ep.sheet") }) : null)));
  }
}

/** A long note shows its first lines; a button opens and folds it (only when the text is longer). */
function foldable(p) {
  p.classList.add("folded");
  const box = el("div", { class: "fold" }, p);
  requestAnimationFrame(() => {
    if (p.scrollHeight <= p.clientHeight + 2) { p.classList.remove("folded"); return; }
    const b = el("button", { type: "button", class: "linkish", text: t("v.note.more"), "aria-expanded": "false" });
    b.onclick = () => {
      const open = p.classList.toggle("folded") === false;
      b.textContent = t(open ? "v.note.less" : "v.note.more");
      b.setAttribute("aria-expanded", String(open));
    };
    box.append(b);
  });
  return box;
}

// ------------------------------------------------------------------ figures, records, zones

function renderFigures() {
  if (!figures.length) return;
  $("figures-section").hidden = false;
  clear($("figures")).append(...figures.map((f) => {
    const url = `${meta.image_base}/${f.file}`;
    return el("figure", {}, el("a", { href: url, target: "_blank", rel: "noopener" }, el("img", { loading: "lazy", src: url, alt: "" })),
      el("figcaption", { text: noteText(f, "caption").text }));
  }));
}

function simpleTable(table, head, rows) {
  clear(table).append(el("thead", {}, el("tr", {}, ...head.map((h) => el("th", { text: h })))),
    el("tbody", {}, ...rows.map((r) => el("tr", {}, ...r.map((c) => el("td", {}, c))))));
}

function renderRecords() {
  const box = clear($("records"));
  if (!ring.length && !bands.length) return;
  $("records-section").hidden = false;
  if (ring.length) {
    const tb = el("table", { class: "data" });
    simpleTable(tb, ["r.pass", "r.zone", "r.centre", "r.reach", "r.spacing", "r.sea", "r.with", "r.noted"].map((k) => t(k)),
      ring.map((r) => [r.pass_utc, r.zone_id, r.centre, r.reach, r.spacing, r.sea, r.with_it, r.noted]));
    box.append(el("h3", { text: t("v.records.ring") }), el("div", { class: "table-wrap" }, tb));
  }
  if (bands.length) {
    const tb = el("table", { class: "data" });
    simpleTable(tb, ["b.day", "b.utc", "r.zone", "b.sensor", "b.area", "b.length", "b.from", "b.level"].map((k) => t(k)),
      bands.map((r) => [r.day, r.utc, r.zone_id, r.sensor, r.area_km2, r.length_km, r.from_jadid, r.level]));
    box.append(el("h3", { text: t("v.records.bands") }), el("div", { class: "table-wrap" }, tb));
  }
}

function renderReports() {
  $("jcg-section").hidden = !reports.length;
  if (!reports.length) return;
  const src = clear($("jcg-source"));
  src.append(t("v.jcg.lead", { date: reports.reduce((d, r) => (r.retrieved > d ? r.retrieved : d), "") }) + " ");
  for (const url of [...new Set(reports.map((r) => r.url))]) src.append(el("a", { href: url, target: "_blank", rel: "noopener", text: url.split("/").pop() }), " ");
  const rows = [...reports].sort((a, b) => (a.date < b.date ? 1 : -1));
  // What was seen is named as it is; the source does not always take it for volcanic.
  const result = (r) => (r.phenomena ? r.phenomena.split("+").map((p) => t("jph." + p)).join(LANG === "ja" ? "、" : ", ") : t("jcg." + r.category));
  const text = (r) => (LANG === "ja" ? r.text_ja : (r.summary_en || (r.category === "anomaly" ? r.text_ja : "")));
  const who = (r) => (LANG === "ja" ? r.observer : r.observer.split(" ").map((o) => t("jobs." + o)).join(", "));
  simpleTable($("jcg"), ["j.date", "j.site", "j.observer", "j.result", "j.text"].map((k) => t(k)),
    rows.map((r) => [r.date + (r.time ? ` ${r.time}` : ""), (LANG === "ja" ? r.site_ja : (r.site_en || r.site_ja)), who(r), result(r), text(r)]));
}

function renderZones() {
  $("zones-section").hidden = false;
  $("zones-wrap").hidden = !zones.length;
  $("zones-none").hidden = !!zones.length;
  simpleTable($("zones"), ["v.zones.id", "v.zones.name", "a.zones.part", "v.zones.kind", "v.zones.centre", "v.zones.radius", "v.zones.sensors"].map((k) => t(k)),
    zones.map((z) => [z.zone_id, z.name, t("part." + z.part), z.tier === "lowres" ? t("tier.lowres") : z.kind, fmtLatLon(z.lat, z.lon),
      z.radius_km ? `${z.radius_km} km` : "–",
      z.tier === "lowres" ? "OLCI, VIIRS" : (z.sensors ? t("coverage." + (z.sensors === "s2" ? "s2" : z.sensors.includes("s2") ? "s2+landsat" : z.sensors === "landsat" ? "landsat" : "lowres_only")) : "")]));
  const gvp = periods.filter((k) => k.source);
  $("known-title").hidden = $("known-wrap").hidden = !gvp.length;
  if (gvp.length) {
    simpleTable($("known"), ["t.source", "t.kind", "t.start", "t.end", "t.area"].map((k) => t(k)),
      gvp.map((k) => [t(k.source === "GVP" ? "t.gvp" : "t.own"), k.kind, k.start,
        (k.end || "–") + (k.continuing === "yes" ? ` (${t("t.continuing")})` : ""), k.area]));
  }
  const links = clear($("data-links"));
  const link = (href, text) => { if (links.childNodes.length) links.append(" · "); links.append(el("a", { href, text })); };
  for (const v of A.legacy) {
    if (passes.some((p) => p.part === "legacy")) link(`${LEGACY}passes/${v}.csv`, t("a.data.legacyPasses", { v }));
  }
  if (lowres.some((d) => d.part === "legacy")) for (const v of A.legacy) link(`${LEGACY}lowres/${v}.csv`, t("a.data.legacyLowres", { v }));
  for (const z of A.live) {
    if (passes.some((p) => p.part === "live")) link(`${LIVE}passes/${z}.csv`, t("a.data.livePasses"));
    if (lowres.some((d) => d.part === "live")) link(`${LIVE}lowres/${z}.csv`, t("a.data.liveLowres"));
  }
  link(`${LEGACY}episodes.csv`, t("a.data.legacyEpisodes"));
  link(`${LIVE}episodes.csv`, t("a.data.liveEpisodes"));
  for (const g of (R.gvp_numbers || "").split(" ").filter(Boolean)) link(`https://volcano.si.edu/volcano.cfm?vn=${g}`, `${t("v.data.gvp")} ${g}`);
}

function renderAll() {
  applyI18n(document);
  renderHead();
  renderMap();
  renderEpisodes();
  renderFigures();
  renderRecords();
  renderReports();
  renderZones();
  if (chart) { renderLegend(); renderPass(); chart.draw(); const z = $("zone").options[0]; if (z) z.textContent = t("v.zone.all"); }
}

load().then((ok) => {
  if (ok === false) return;
  renderAll();
  setupTimeline();
  onLang(renderAll);
  onTheme(() => chart && chart.draw());
}).catch((err) => showError($("head"), err));
