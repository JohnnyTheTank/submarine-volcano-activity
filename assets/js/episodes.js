// Episode table: every episode of the database, filtered and sorted in the browser.

import {
  CLASSES, RANK, LANG, t, el, clear, renderChrome, loadCSV, onLang, applyI18n, countryName,
  classLabel, classBadge, phenomena, fmtNum, noteText, toCSV, download, showError,
} from "./common.js";
import { loadAreas, loadCrosswalk, episodeArea, areaName, legacyShown, LIVE, LEGACY } from "./data.js";

renderChrome("episodes");

const $ = (x) => document.getElementById(x);
const PAGE = 100;
const S = {
  q: "", y0: "", y1: "", tier: "", status: "", part: "", page: 0, sort: "start", dir: -1,
  shown: new Set(CLASSES.filter((c) => c !== "nonvolcanic")),
};
let rows = [], area = new Map(), view = [];
const areaOf = (e) => area.get(e.area_id) || { name: e.area_id, id: e.area_id };

const COLS = [
  ["volcano", "e.col.volcano", false], ["start", "e.col.start", false], ["end", "e.col.end", false],
  ["class", "e.col.class", false], ["phenomena", "e.col.phenomena", false], ["max_dw_km2", "e.col.maxdw", true],
  ["n_detect", "e.col.n", true], ["sensors", "e.col.sensors", false], ["note", "e.col.note", false],
];

function sortKey(e, key) {
  if (key === "volcano") return areaName(areaOf(e)).toLowerCase();
  if (key === "class") return RANK[e.class];
  if (key === "max_dw_km2" || key === "n_detect") return Number(e[key] || 0);
  if (key === "note") return noteText(e, "note").text;
  return e[key] || "";
}

function filter() {
  const q = S.q.trim().toLowerCase();
  view = rows.filter((e) => {
    if (!S.shown.has(e.class)) return false;
    if (S.tier && e.tier !== S.tier) return false;
    if (S.status && e.review_status !== S.status) return false;
    if (S.part && e.part !== S.part) return false;
    if (S.y0 && e.end.slice(0, 4) < S.y0) return false;
    if (S.y1 && e.start.slice(0, 4) > S.y1) return false;
    if (q) {
      const v = areaOf(e);
      const hay = [v.name, v.name_ja, v.country, countryName(v.country), e.area_id, e.volcano_id, e.episode_id, e.note_en, e.note_ja,
        e.owner_en, e.owner_ja, e.known_ref].join("\n").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  view.sort((a, b) => {
    const x = sortKey(a, S.sort), y = sortKey(b, S.sort);
    return (x < y ? -1 : x > y ? 1 : 0) * S.dir || (a.start < b.start ? 1 : -1);
  });
}

function drawChips() {
  const count = Object.fromEntries(CLASSES.map((c) => [c, 0]));
  for (const e of rows) count[e.class]++;
  clear($("classes")).append(...CLASSES.map((c) => el("button", {
    type: "button", class: "chip", "aria-pressed": String(S.shown.has(c)),
    onclick: () => { S.shown.has(c) ? S.shown.delete(c) : S.shown.add(c); S.page = 0; draw(); },
  }, el("i", { class: `dot ${c}` }), `${classLabel(c)} (${count[c].toLocaleString()})`)));
}

function drawTable() {
  const pages = Math.max(1, Math.ceil(view.length / PAGE));
  S.page = Math.min(S.page, pages - 1);
  $("count").textContent = t("e.count", { n: view.length.toLocaleString() });
  $("page").textContent = t("e.page", { p: S.page + 1, n: pages });
  $("prev").disabled = S.page === 0;
  $("next").disabled = S.page >= pages - 1;
  const head = el("thead", {}, el("tr", {}, ...COLS.map(([key, label, numeric]) => el("th", { class: numeric ? "num" : null, "aria-sort": S.sort === key ? (S.dir > 0 ? "ascending" : "descending") : null },
    el("button", { type: "button", onclick: () => { if (S.sort === key) S.dir = -S.dir; else { S.sort = key; S.dir = key === "volcano" ? 1 : -1; } draw(); } },
      t(label), S.sort === key ? (S.dir > 0 ? " ▲" : " ▼") : "")))));
  const body = el("tbody");
  for (const e of view.slice(S.page * PAGE, (S.page + 1) * PAGE)) {
    const v = areaOf(e);
    const note = noteText(e, "note"), owner = noteText(e, "owner");
    const cause = e.class === "nonvolcanic" && e.cause ? t("cause." + e.cause) : "";
    const text = [cause, note.fallback && LANG === "en" && cause ? "" : note.text, owner.text].filter(Boolean).join(LANG === "ja" ? "。" : ". ");
    body.append(el("tr", {},
      el("td", {}, el("a", { href: `area.html?id=${encodeURIComponent(e.area_id)}&ep=${encodeURIComponent(e.episode_id)}`, text: areaName(v) }),
        el("div", { class: "notice", style: "font-size:.78rem", text: [v.country ? countryName(v.country) : "", t("part." + e.part)].filter(Boolean).join(" · ") })),
      el("td", { class: "nowrap", text: e.start }), el("td", { class: "nowrap", text: e.end }),
      el("td", {}, classBadge(e.class, true), e.tier === "lowres" ? el("div", {}, el("span", { class: "tag", text: t("tier.lowres") })) : null,
        e.review_status === "human-reviewed" ? el("div", {}, el("span", { class: "tag human", text: t("status.human-reviewed") })) : null),
      el("td", { text: phenomena(e.phenomena) }),
      el("td", { class: "num", text: fmtNum(e.max_dw_km2, 2) }),
      el("td", { class: "num", text: `${e.n_detect} / ${e.n_seen}` }),
      el("td", { text: e.sensors }),
      el("td", { class: "note", text: text.length > 260 ? text.slice(0, 260) + "…" : text })));
  }
  if (!view.length) body.append(el("tr", {}, el("td", { colspan: COLS.length, text: t("e.none") })));
  clear($("table")).append(head, body);
}

function draw() { filter(); drawChips(); drawTable(); }

async function main() {
  const [legacy, live, all, cross] = await Promise.all([loadCSV(LEGACY + "episodes.csv"), loadCSV(LIVE + "episodes.csv", { optional: true }),
    loadAreas(), loadCrosswalk()]);
  rows = [...legacy.map((e) => ({ ...e, part: "legacy" })), ...live.map((e) => ({ ...e, part: "live" }))]
    .map((e) => ({ ...e, area_id: episodeArea(e, cross.zoneArea) }))
    .filter((e) => e.part === "live" || legacyShown(all.byId.get(e.area_id), e.start));
  area = all.byId;
  const years = [...new Set(rows.flatMap((e) => [e.start.slice(0, 4), e.end.slice(0, 4)]))].sort();
  for (const [idSel, first] of [["y0", years[0]], ["y1", years[years.length - 1]]]) {
    $(idSel).append(...years.map((y) => el("option", { value: y, text: y, selected: y === first })));
    $(idSel).addEventListener("change", (e) => { S[idSel] = e.target.value; S.page = 0; draw(); });
  }
  const q = new URLSearchParams(location.search).get("q");
  if (q) { S.q = q; $("q").value = q; }
  $("q").addEventListener("input", (e) => { S.q = e.target.value; S.page = 0; draw(); });
  $("tier").addEventListener("change", (e) => { S.tier = e.target.value; S.page = 0; draw(); });
  $("status").addEventListener("change", (e) => { S.status = e.target.value; S.page = 0; draw(); });
  $("part").addEventListener("change", (e) => { S.part = e.target.value; S.page = 0; draw(); });
  $("prev").addEventListener("click", () => { S.page--; drawTable(); window.scrollTo({ top: 0 }); });
  $("next").addEventListener("click", () => { S.page++; drawTable(); window.scrollTo({ top: 0 }); });
  $("download").addEventListener("click", () => {
    const cols = Object.keys(rows[0]);
    const out = view.map((e) => ({ ...e }));
    download("episodes_filtered.csv", toCSV(["area", ...cols], out.map((e) => ({ area: areaOf(e).name || e.area_id, ...e }))));
  });
  onLang(() => { applyI18n(document); draw(); });
  draw();
}

main().catch((err) => showError($("table").parentNode, err));
