// The areas of the site and their episodes: the archive of the first system (db/legacy/, tied to
// the areas by db/crosswalk.csv when the site is built) and the live part that the monitoring
// system writes after each scheduled run (db/live/). The live part is joined here, so that it can
// change twice a week without a rebuild of the index.

import { DB, LANG, loadJSON, loadCSV } from "./common.js";

export const LIVE = DB + "live/";
export const LEGACY = DB + "legacy/";

/** {areas, byId, meta, liveMeta, liveZones}: every area with its episodes of both parts. */
export async function loadAreas() {
  const [index, meta, liveIndex, liveMeta, liveZones] = await Promise.all([
    loadJSON(DB + "index.json"), loadJSON(DB + "meta.json"),
    loadJSON(LIVE + "index.json").catch(() => ({ zones: {} })),
    loadJSON(LIVE + "meta.json").catch(() => null),
    loadJSON(LIVE + "zones.json").catch(() => ({ zones: {}, excluded: {} })),
  ]);
  const byId = new Map(index.areas.map((a) => [a.id, { ...a, episodes: [...a.episodes], liveStats: null, liveFrom: "" }]));
  // A live zone shows under the area the build placed it in, else under the area of the same id.
  const placed = new Map();
  for (const a of byId.values()) for (const z of a.live) placed.set(z, a.id);
  for (const [z, s] of Object.entries(liveIndex.zones || {})) {
    const a = byId.get(placed.get(z) || z);
    if (!a) continue;
    if (!a.live.includes(z)) a.live.push(z);
    // Where the current monitor's record begins, it replaces the archive's (the author, 2026-12-01).
    if (s.first_pass && (!a.liveFrom || s.first_pass < a.liveFrom)) a.liveFrom = s.first_pass;
  }
  for (const [z, s] of Object.entries(liveIndex.zones || {})) {
    const a = byId.get(placed.get(z) || z);
    if (!a) continue;
    if (!a.liveStats) a.episodes = a.episodes.filter((e) => !a.liveFrom || e[0] < a.liveFrom);
    a.episodes.push(...(s.episodes || []));
    a.liveStats = s;
  }
  for (const [z, info] of Object.entries(liveZones.zones || {})) {
    const a = byId.get(placed.get(z) || z);
    if (!a) continue;
    a.status = "monitored";
    a.liveZone = info;
  }
  for (const [z, reason] of Object.entries(liveZones.excluded || {})) {
    const a = byId.get(z);
    if (a && a.status !== "monitored") { a.status = "excluded"; a.excluded = reason; }
  }
  const areas = [...byId.values()];
  return { areas, byId, meta, liveMeta, liveZones };
}

/** Whether a record of the archive is shown: not from the day the area's current record begins. */
export function legacyShown(a, day) {
  return !a || !a.liveFrom || !day || day.slice(0, 10) < a.liveFrom;
}

/** The last day with data, of either part. */
export function lastDay(meta, liveMeta) {
  const a = (meta && meta.legacy && meta.legacy.last_pass) || "";
  const b = (liveMeta && liveMeta.last_pass) || "";
  return a > b ? a : b;
}

export function areaName(a) {
  if (!a) return "";
  const name = a.name || (LANG === "ja" ? `無名の区域 (${a.id})` : `Unnamed area (${a.id})`);
  return LANG === "ja" && a.name_ja ? a.name_ja : name;
}

export function areaAlt(a) {
  if (!a || !a.name_ja) return "";
  return LANG === "ja" ? a.name : ((a.country || "").startsWith("Japan") ? a.name_ja : "");
}

/** Crosswalk rows: zone id -> area id, for both parts. */
export async function loadCrosswalk() {
  const rows = await loadCSV(DB + "crosswalk.csv");
  const zoneArea = new Map();
  for (const r of rows) zoneArea.set(r.zone_id, r.area_id);
  return { rows, zoneArea };
}

/** The area an episode is shown under. */
export function episodeArea(e, zoneArea) {
  const z = e.zone_id || "";
  const site = z.endsWith("-LS") ? z.slice(0, -3) : z;
  if (zoneArea.has(site)) return zoneArea.get(site);
  if (e.source === "cloud") return zoneArea.get(e.volcano_id) || e.volcano_id;
  return zoneArea.get(`${e.volcano_id}-A`) || zoneArea.get(`W-${e.volcano_id}`) || e.volcano_id;
}
