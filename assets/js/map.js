// Map page: the author's areas of interest as polygons, each with a point coloured by the most
// significant class of its episodes (archive and live) in the chosen period; a list beside it.

import {
  CLASSES, LANG, t, el, clear, renderChrome, loadJSON, onLang, onTheme, cssVar, countryName, classLabel, showError,
} from "./common.js";
import { loadAreas, areaName, areaAlt, lastDay, screenedText } from "./data.js";

renderChrome("map");

const L = window.L;
// The map runs from 35°W eastwards to 325°E so that the Pacific is whole and the cut lies in the Atlantic.
const WEST = -35;
const RADIUS = [7.5, 7, 6.5, 5.5, 5.5, 4.5, 4, 4.5];
const MAP_CLASSES = CLASSES.filter((c) => c !== "nonvolcanic");
const STATUSES = ["monitored", "screened", "not_monitored", "archive"];

// Orders of the list. "recent" (the default) puts first the areas whose latest episode of the shown
// classes ended last, so that what the monitor found in its latest runs comes to the top.
const rankOf = (r) => (r.s.top < 0 ? 99 : r.s.top);
const byLast = (x, y) => (y.s.last > x.s.last ? 1 : y.s.last < x.s.last ? -1 : 0);
const byName = (x, y) => areaName(x.a).localeCompare(areaName(y.a), LANG);
const SORTS = {
  class: (x, y) => rankOf(x) - rankOf(y) || byLast(x, y) || byName(x, y),
  recent: (x, y) => byLast(x, y) || rankOf(x) - rankOf(y) || byName(x, y),
  name: (x, y) => byName(x, y) || x.a.id.localeCompare(y.a.id),
};
const DEFAULT_SORT = "recent";
const askedSort = new URLSearchParams(location.search).get("sort");

const state = {
  period: "all", search: "", shown: new Set(MAP_CLASSES.filter((c) => c !== "unreviewed")),
  status: new Set(["monitored", "screened", "not_monitored", "archive"]),
  sort: Object.hasOwn(SORTS, askedSort) ? askedSort : DEFAULT_SORT,
};
let data, map, markers = [], landLayers = [], polyLayer = null, aoi = null, last = "";

const shiftLon = (lon) => (lon < WEST ? lon + 360 : lon);
const statusOf = (a) => (a.status === "excluded" ? "not_monitored" : a.status);

function periodStart() {
  if (state.period === "all") return "0000";
  const d = new Date(last + "T00:00:00Z");
  d.setUTCFullYear(d.getUTCFullYear() - (state.period === "5y" ? 5 : 1));
  return d.toISOString().slice(0, 10);
}

/** Episodes of an area that fall in the period and belong to a shown class. */
function summarise(a) {
  const from = periodStart();
  const counts = new Array(CLASSES.length).fill(0);
  let top = -1, end = "";
  for (const [start, e, rank] of a.episodes) {
    if (e < from || !state.shown.has(CLASSES[rank])) continue;
    counts[rank]++;
    if (top < 0 || rank < top) top = rank;
    if (e > end) end = e;
  }
  return { counts, top, last: end, n: counts.reduce((x, y) => x + y, 0) };
}

function matches(a) {
  const q = state.search.trim().toLowerCase();
  if (!q) return true;
  return [a.name, a.name_ja, a.country, countryName(a.country), a.id, a.gvp, ...(a.legacy || [])]
    .some((s) => (s || "").toLowerCase().includes(q));
}

function statusText(a) {
  if (a.status === "monitored") return t("a.status.monitored", { tier: a.tier });
  if (a.status === "screened") return screenedText(a);
  if (a.status === "excluded") return t("a.status.excluded");
  if (a.status === "archive") return t("a.status.archive");
  return t("a.status.not_monitored", { tier: a.tier });
}

function popupContent(a, s) {
  const alt = areaAlt(a);
  const box = el("div", { class: "popup" },
    el("h3", { text: areaName(a) }),
    el("div", { class: "meta", text: [alt, statusText(a), a.country ? countryName(a.country) : ""].filter(Boolean).join(" · ") }));
  if (s.n) {
    box.append(el("ul", {}, ...CLASSES.map((c, i) => s.counts[i]
      ? el("li", {}, el("i", { class: `dot ${c}` }), `${classLabel(c)}: ${s.counts[i]}`) : null)));
  } else {
    box.append(el("p", { class: "meta", text: t("map.noepisode") }));
  }
  box.append(el("a", { href: `area.html?id=${encodeURIComponent(a.id)}`, text: t("map.open") }));
  return box;
}

function drawLand(polys) {
  for (const layer of landLayers) layer.remove();
  landLayers = [];
  const style = { stroke: false, fillColor: cssVar("--land"), fillOpacity: 1, interactive: false };
  for (const shift of [0, 360]) {
    const rings = polys.map((poly) => poly.map((ring) => ring.map(([x, y]) => [y, x + shift])));
    landLayers.push(L.polygon(rings, style).addTo(map));
  }
  const lines = [];
  for (let lon = WEST + 5; lon <= WEST + 360; lon += 30) lines.push([[-80, lon], [80, lon]]);
  for (let lat = -60; lat <= 60; lat += 30) lines.push([[lat, WEST], [lat, WEST + 360]]);
  landLayers.push(L.polyline(lines, { color: cssVar("--graticule"), weight: 1, interactive: false }).addTo(map));
  landLayers.forEach((l) => l.bringToBack());
}

/** The polygons, drawn from zoom 5 on; monitored areas with a darker outline. */
function drawPolygons() {
  if (polyLayer) { polyLayer.remove(); polyLayer = null; }
  if (!aoi || map.getZoom() < 5) return;
  const ink = cssVar("--ink"), muted = cssVar("--muted");
  polyLayer = L.layerGroup().addTo(map);
  for (const f of aoi.features) {
    const a = data.byId.get(f.properties.id);
    if (!a || !state.status.has(statusOf(a))) continue;
    const mon = a.status === "monitored";
    const rings = f.geometry.coordinates.map((ring) => ring.map(([x, y]) => [y, shiftLon(x)]));
    const p = L.polygon(rings, { color: mon ? ink : muted, weight: mon ? 1.4 : 0.8, opacity: mon ? 0.85 : 0.6,
      fill: true, fillOpacity: 0.04, dashArray: mon ? null : "3 3" }).addTo(polyLayer);
    p.bindTooltip(() => el("span", { text: `${areaName(a)} · ${statusText(a)}` }), { sticky: true });
    p.on("click", () => { location.href = `area.html?id=${encodeURIComponent(a.id)}`; });
  }
  polyLayer.eachLayer((l) => l.bringToBack());
  landLayers.forEach((l) => l.bringToBack());
}

function drawMarkers() {
  for (const m of markers) m.remove();
  markers = [];
  const surface = cssVar("--surface");
  const rows = data.areas.filter((a) => state.status.has(statusOf(a))).map((a) => ({ a, s: summarise(a) }))
    // An area that was never looked at and has no record would only clutter the map: its polygon is enough.
    // A screened area (Tier 3-4, looked at once over a year) keeps its point: nothing found is a result.
    .filter(({ a, s }) => s.n || a.status === "monitored" || a.status === "screened" || a.status === "archive" || a.episodes.length);
  rows.sort((x, y) => (y.s.top < 0 ? 99 : y.s.top) - (x.s.top < 0 ? 99 : x.s.top));
  for (const { a, s } of rows) {
    const hit = matches(a);
    const cls = s.top >= 0 ? CLASSES[s.top] : null;
    const opt = cls
      ? { radius: RADIUS[s.top], fillColor: cssVar(`--c-${cls}`), fillOpacity: 1, color: cls === "unreviewed" ? cssVar("--muted") : surface, weight: 2 }
      : { radius: a.status === "monitored" ? 3.5 : 2.5, fillColor: surface, fillOpacity: 0.9,
        color: a.status === "monitored" ? cssVar("--ink") : cssVar("--muted"), weight: 1 };
    if (!hit) Object.assign(opt, { fillOpacity: 0.12, opacity: 0.2 });
    const m = L.circleMarker([a.lat, shiftLon(a.lon)], opt).addTo(map);
    // A node, not a string: Leaflet would insert a string as HTML.
    m.bindTooltip(() => el("span", { text: `${areaName(a)} · ${cls ? classLabel(cls, true) : t("class.none")}` }), { direction: "top", offset: [0, -4] });
    m.bindPopup(() => popupContent(a, summarise(a)), { maxWidth: 280 });
    markers.push(m);
  }
}

function drawList() {
  const box = clear(document.getElementById("list"));
  const q = state.search.trim();
  let rows = data.areas.filter((a) => state.status.has(statusOf(a))).map((a) => ({ a, s: summarise(a) })).filter(({ a }) => matches(a));
  const withEpisodes = rows.filter((r) => r.s.n);
  if (!q) rows = withEpisodes;
  rows.sort(SORTS[state.sort]);
  document.getElementById("list-count").textContent = t("map.list.head", { n: withEpisodes.length, total: data.areas.length });
  if (!rows.length) box.append(el("p", { class: "notice", style: "padding:.6rem .8rem", text: t("map.list.empty") }));
  // Sorted by date, the day of the latest episode decides the order, so it is shown in full.
  const when = (day) => (state.sort === "recent" ? day : day.slice(0, 7));
  for (const { a, s } of rows.slice(0, 400)) {
    const cls = s.top >= 0 ? CLASSES[s.top] : null;
    const alt = areaAlt(a);
    box.append(el("a", { class: "row", href: `area.html?id=${encodeURIComponent(a.id)}` },
      el("i", { class: `dot ${cls || "none"}` }),
      el("span", {},
        el("span", { class: "name", text: areaName(a) }), alt ? el("span", { class: "meta", text: " " + alt }) : null,
        el("div", { class: "meta", text: [statusText(a), a.country ? countryName(a.country) : "",
          s.n ? `${classLabel(cls, true)} · ${s.n === 1 ? t("map.count.episode1") : t("map.count.episodes", { n: s.n })}` : ""].filter(Boolean).join(" · ") })),
      el("span", { class: "when", text: s.last ? when(s.last) : "" })));
  }
}

function drawChips() {
  const box = clear(document.getElementById("classes"));
  for (const c of MAP_CLASSES) {
    box.append(el("button", {
      type: "button", class: "chip", "aria-pressed": String(state.shown.has(c)),
      onclick: () => { state.shown.has(c) ? state.shown.delete(c) : state.shown.add(c); redraw(); },
    }, el("i", { class: `dot ${c}` }), classLabel(c)));
  }
  const counts = Object.fromEntries(STATUSES.map((s) => [s, data.areas.filter((a) => statusOf(a) === s).length]));
  clear(document.getElementById("statuses")).append(...STATUSES.map((s) => el("button", {
    type: "button", class: "chip", "aria-pressed": String(state.status.has(s)),
    onclick: () => { state.status.has(s) ? state.status.delete(s) : state.status.add(s); redraw(); },
  }, t(`map.status.${s}`, { n: counts[s] }))));
}

function redraw() { drawChips(); drawPolygons(); drawMarkers(); drawList(); }

async function main() {
  data = await loadAreas();
  last = lastDay(data.meta, data.liveMeta) || new Date().toISOString().slice(0, 10);
  const land = await loadJSON("assets/land.json");
  map = L.map("map", {
    renderer: L.canvas({ tolerance: 8, padding: 0.5 }), zoomSnap: 0.25, zoomDelta: 0.5, maxZoom: 11,
    maxBounds: [[-82, WEST], [82, WEST + 360]], maxBoundsViscosity: 1, attributionControl: true, worldCopyJump: false,
  });
  map.attributionControl.setPrefix(false).addAttribution(t("map.attrib"));
  const fit = () => map.setMinZoom(Math.max(0.5, Math.log2(map.getSize().x / 256) - 0.02));
  map.setView([8, 150], 2);
  fit();
  if (map.getZoom() < map.getMinZoom()) map.setZoom(map.getMinZoom());
  map.on("resize", fit);
  drawLand(land);
  redraw();
  let wasNear = false;
  map.on("zoomend", () => { const near = map.getZoom() >= 5; if (near !== wasNear) { wasNear = near; drawPolygons(); } });
  loadJSON("db/aoi.geojson").then((g) => { aoi = g; drawPolygons(); }).catch(() => {});

  document.getElementById("period").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-period]");
    if (!b) return;
    state.period = b.dataset.period;
    for (const x of b.parentNode.children) x.setAttribute("aria-pressed", String(x === b));
    redraw();
  });
  document.getElementById("search").addEventListener("input", (e) => { state.search = e.target.value; drawMarkers(); drawList(); });
  const sort = document.getElementById("sort");
  sort.value = state.sort;
  sort.addEventListener("change", () => {
    state.sort = sort.value;
    // Kept in the address, so that a bookmark opens the list in the same order.
    const params = new URLSearchParams(location.search);
    if (state.sort === DEFAULT_SORT) params.delete("sort"); else params.set("sort", state.sort);
    const qs = params.toString();
    history.replaceState(null, "", location.pathname + (qs ? "?" + qs : "") + location.hash);
    drawList();
  });
  onLang(redraw);
  onTheme(() => { drawLand(land); drawPolygons(); drawMarkers(); });
}

main().catch((err) => showError(document.getElementById("list"), err));
