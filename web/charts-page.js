// The Charts tab, drawn: web/charts-views.js says what is drawn and where; this puts it on the page (spec §8, and §3 of
// the navigation spec). The list of every series (from 1100 pixels beside the chart, and collapsible to a rail; below, the
// same list in a sheet that "+ Data" opens), the chips of the series chosen and the download of the chart's CSV over it,
// the options that apply ("Show amounts as" while a series chosen converts, CBO's projection while one has it, who held
// office while index.json names its file) and, while zoomed, the button that shows all years again, the ribbons of who
// held office over the first panel, the panels on one time axis, the tooltip of a moment, the values pinned by a click or
// Enter, a drag (or + and −) that zooms, the legend, the tags, the table for a screen reader, and what the tab says while
// nothing is chosen.
// index.html hands in everything it shares (`ctx`): the state and go(), the pop-up, the tooltip, the toast, the sources
// line, the data it has loaded, what the browser keeps (`keep`), and its tag and words helpers. It calls drawCharts()
// from render(), only while the tab is shown, and wireCharts() once, for the controls that are in the page's own markup.

import { h, day, loadCatalog, loadSeriesPart, forgetSeriesPart, loadYear, loadTerms, fileOf } from './lib.js';
import { chartsModel, chartGeometry, chartSize, selectionOf, partsFor, loadFrom, joinParts, toggle, tipAt, momentOf, isoOf, pointPart, tableOf, csvOf, csvName, listOf, seriesNote, zoomRange, zoomStep, allWords, OUTSIDE, TOO_SHORT, MAX_SERIES } from './charts-views.js';
import { yearsModel, viewsOffered, MARKS, MARKS_FULL } from './charts-by.js';
import { officeTip, officeWords, officeRows, officeSheet, segAt, presidentModel, presidentOffered } from './charts-terms.js';
import { byPatch } from './route.js';
import { infoPair, noteIds } from './info.js';
import { MODES, modeLabel } from './perspective.js';

const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}, ...kids) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) el.setAttribute(k, v); el.append(...kids.flat().filter((k) => k !== null && k !== undefined)); return el; };
const $ = (id) => document.getElementById(id);
/** From this width the list of series is a side panel beside the chart; below it, a sheet over the page (spec §8.1). */
export const PANEL_FROM = 1100;
/** What the side panel takes of the main column's width: its 300 pixels and the 24 between it and the chart. */
export const SIDE = 324;
/** What the list takes while it is collapsed to a rail: the rail's 40 pixels and the 16 between it and the chart. */
export const RAIL = 56;
/** How far a press on the chart must move sideways to be a drag that zooms, not a click that pins (spec §3.8). */
export const DRAG = 6;
const wideNow = () => document.documentElement.clientWidth >= PANEL_FROM;

/**
 * What the tab keeps between drawings (index.html keeps one, `ctx.store`): the catalog, each series' file (or that it is
 * loading, or could not be loaded), the model and geometry drawn, the moment pinned; and the side panel's list (made
 * again only when the catalog or the search changes: `listKey`), its rows by series, what is typed in its search, which
 * categories the reader has opened or closed, whether the list beside the chart is open or collapsed (`panel`, kept in
 * the browser as og.chPanel), and whether the sheet of a phone is open. Also a drag across the chart (`drag`, and its
 * boxes), whether the click after it is to be let go (`swallow`), and the zoom of a view that does not write it in the
 * address (`zoom`: [from, to] in the view's own units across; `zoomFor`, the view and series it was made for). And, in
 * Year by year, the lines pressed (`marks`, null for the year in progress and the one before) and whether every calendar
 * year is drawn (`allYears`), both let go with the zoom when the view or the series change; in By president, the terms
 * pressed (`marks`: a list of terms, 'party:D' or 'party:R' for all of a party's, null for the newest and the one before)
 * and whether a phone's "Terms" list is open (`termsOpen`); and the view the moment pinned and the keyboard's place are
 * in (`atFor`), both let go when the view changes. And who held office (`terms`: { data }, { loading }, or { error }, for
 * the file `termsPath` names), loaded the first time the ribbons or By president are asked for. `focusLine`: the button
 * of #ch-lines pressed, which keeps the focus when the row is made again; `refocus`: where the focus goes at the next
 * drawing after a press that took its own button away (`refocusAfter`).
 */
export const chartsStore = () => ({ catalog: null, catalogPath: undefined, terms: null, termsPath: undefined, files: new Map(), model: null, geo: null, pinned: null, at: null, atFor: null, lead: null, shade: null, cross: null, drawn: null, query: '', listKey: null, rows: new Map(), opened: new Map(), panel: 'open', sheet: false, drag: null, boxes: [], swallow: false, zoom: null, zoomFor: null, marks: null, allYears: false, termsOpen: false, focusLine: null, refocus: null });
/** The chart's views (spec §3.4): the value of `by`, its words, and its shorter words on a phone. */
const VIEWS = [['time', 'Over time', 'Time'], ['year', 'Year by year', 'Years'], ['president', 'By president', 'Presidents']];
/** Whether By president is offered (spec §3.4, §4.5): while index.json names terms.json and the catalog has a series with `views.president`. */
const byPresident = (ctx) => Boolean(fileOf(ctx.data().index, 'terms')) && presidentOffered(ctx.store.catalog);
/** The view the page draws: Year by year and By president only where they are offered. */
const viewOf = (ctx) => { const by = ctx.state.by ?? 'time'; return by === 'year' && viewsOffered(ctx.store.catalog) ? 'year' : by === 'president' && byPresident(ctx) ? 'president' : 'time'; };

/** The publishers of a series, as keys of the page's sources line. The Census Bureau's series are its own key: on Charts its pill names the Bureau, not only its population estimates. */
const USE = { Treasury: 'treasury', OMB: 'omb', CBO: 'cbo', BEA: 'bea', BLS: 'bls', Census: 'census_series', 'Fed Board': 'fed', FHFA: 'fhfa' };
const CONVERTS = { share: 'bea', real: 'bls', per_person: 'census_population' };

/** A point's pop-up opened from a button: the year's own file first, where the pop-up is one of Treasury's figures. */
function open(ctx, part) {
  ctx.hideTip();
  if (part.load) return loadYear(part.load).catch(() => null).then((file) => ctx.openSheet(part.sheet(file)));
  return ctx.openSheet(part.sheet());
}
const amount = (ctx, part, cls = 'amt') => h('button', { type: 'button', class: cls, onclick: () => open(ctx, part) }, part.text);

// ---- The focus, kept across a drawing (spec S9, the keyboard walk) ------------------------------------------------------
// Each drawing makes the view's buttons, the chips, the values pinned, the lines, the legend, the tags and what the empty
// chart says again; a button there that had the focus (pressed from the keyboard, or before a resize or a file arriving)
// gives it to the same button made again. A press that takes its own button away says where the focus goes instead.

/** The element inside `root` that has the focus, or null (in the page, and in the tests' stand-in, whose elements know their `parent`). */
function focusIn(root) {
  const at = document.activeElement;
  for (let e = at; e; e = e.parentNode ?? e.parent ?? null) if (e === root) return at;
  return null;
}
/** Whether an element is no longer in the page (the stand-in's elements keep their `parent`, so its children are asked). */
const detached = (el) => { if (el.isConnected !== undefined) return !el.isConnected; for (let e = el; e.parent; e = e.parent) if (!e.parent.children.includes(e)) return true; return false; };
/** The first element inside `root` whose attribute `attr` is `value`. */
const withAttr = (root, attr, value) => root.find?.((el) => el.attrs?.[attr] === value)?.[0] ?? root.querySelector?.(`[${attr}="${value}"]`) ?? null;
/** What each drawing makes again, and what in it the keyboard reaches; a button's kind (its tag and class) and what names it. */
const REMADE = ['ch-views', 'ch-chips', 'ch-readout', 'ch-lines', 'ch-legend', 'ch-tags', 'ch-empty'];
const pressables = (box) => box.find?.((el) => ['button', 'summary', 'a', 'input', 'select'].includes(el.tag)) ?? [...(box.querySelectorAll?.('button, summary, a[href], input, select') ?? [])];
const kindOf = (el) => `${String(el.tagName ?? el.tag).toLowerCase()}.${el.getAttribute?.('class') ?? ''}`;
const NAMES = ['data-by', 'data-line', 'data-suggest', 'aria-label'];
/** The button that has the focus in what a drawing makes again, as it can be found again: its box, kind, names and place. */
function focusKey() {
  for (const id of REMADE) {
    const box = $(id), at = box && focusIn(box);
    if (!at) continue;
    const kind = kindOf(at), names = NAMES.map((k) => [k, at.getAttribute?.(k) ?? null]).filter(([, v]) => v !== null);
    return { id, kind, names, n: pressables(box).filter((el) => kindOf(el) === kind).indexOf(at) };
  }
  return null;
}
/** The focus given back to the button `key` names, made again, where the drawing took it away (lost with its button). */
function restoreFocus(key) {
  const at = document.activeElement;
  if (!key || (at && at !== document.body && !detached(at))) return;
  const all = pressables($(key.id)).filter((el) => kindOf(el) === key.kind);
  const same = key.names.length ? all.find((el) => key.names.every(([k, v]) => el.getAttribute?.(k) === v)) : null;
  (same ?? all[key.n] ?? null)?.focus?.();
}
/**
 * Where the focus goes after a press that takes its own button away: a chip's × to the next chip's × (or the one before;
 * with none left, to where a series is chosen), "Show all", Unpin and "Add {short}" to the chart. Set at the press, only
 * while that button has the focus, and settled once at the next drawing, only while the focus is still on it or was lost
 * with it, so a reader who has moved on keeps their place. Says whether it moved the focus.
 */
function refocusAfter(ctx, button, to) {
  if (document.activeElement === button) ctx.store.refocus = { ...to, from: button };
}
function settleFocus(ctx) {
  const charts = ctx.store, to = charts.refocus;
  if (!to) return false;
  charts.refocus = null;
  const at = document.activeElement;
  if (at && at !== to.from && at !== document.body) return false;
  const chip = to.chip ? withAttr($('ch-chips'), 'data-series', to.chip) : null;
  const choose = wideNow() ? (charts.panel === 'closed' ? $('ch-empty').find?.((el) => el.tag === 'button')?.[0] ?? $('ch-empty').querySelector?.('button') ?? $('ch-panel-toggle') : $('ch-search')) : $('ch-add');
  const target = to.plot ? ($('ch-plot').hidden ? null : $('ch-plot')) : 'chip' in to ? (chip ? withAttr(chip, 'class', 'x') : choose) : null;
  target?.focus?.();
  return Boolean(target);
}

/** The key of what the tab draws: the Charts part of the address, whether the list beside it is open, and the size of the window. The page draws the tab again when it changes. */
export const chartsKey = (state, store) => JSON.stringify([state.s, state.by ?? 'time', state.show, state.from, state.to, state.cbo, state.gov ?? null, state.log ?? null, state.sum ?? null, state.notes, store?.panel ?? 'open', document.documentElement.clientWidth, globalThis.innerHeight]);

/**
 * Draws the tab for the page's state: the catalog first (the first time the tab is shown), then at once what can be drawn
 * (the frame and axes, and every series whose file is here), then each series as its file arrives. Only the newest
 * call draws (`stale()`). A series the catalog does not have is dropped and named (`ctx.dropped`).
 */
export async function drawCharts(ctx, stale) {
  const charts = ctx.store;
  const { index } = ctx.data();
  // The catalog, once for each file index.json names (a new one, after the data is refreshed, is read afresh).
  const path = fileOf(index, 'charts');
  if (charts.catalogPath !== path) {
    // Until the catalog arrives, the list says it is coming (nothing pulses with reduced motion: the stylesheet's).
    if (!charts.catalog) $('ch-list').replaceChildren(h('p', { class: 'say ch-skeleton' }, 'Loading the list of series…'));
    charts.catalog = await loadCatalog(index).catch(() => null); charts.catalogPath = path; charts.files.clear(); charts.listKey = null;
  }
  if (stale()) return;
  if (!charts.catalog) { $('ch-empty').hidden = false; $('ch-empty').replaceChildren('The chart data could not be loaded.'); $('ch-list').replaceChildren(); return; }
  const state = ctx.state;
  // Year by year from a catalog written before `views`, or By president from an export without terms.json (index.json's
  // files.terms) or a catalog without `views.president`: not in the data, so said, and the chart is drawn over time.
  if ((state.by === 'year' && !viewsOffered(charts.catalog)) || (state.by === 'president' && !byPresident(ctx))) { ctx.dropped(`by=${state.by}`); state.by = 'time'; }
  // Who held office from an export without its file: not in the data, so said, and let go.
  const termsPath = fileOf(index, 'terms');
  if (state.gov === '1' && !termsPath) { ctx.dropped('gov=1'); state.gov = null; }
  const view = viewOf(ctx), byTime = view === 'time';
  let sel = selectionOf(state, charts.catalog);
  for (const id of sel.dropped) ctx.dropped(id);
  if (state.s !== null && JSON.stringify(state.s) !== JSON.stringify(sel.slots)) state.s = sel.slots;
  // A period wholly outside the days of the series chosen (from the catalog, before any file is loaded for it) is no zoom:
  // the chart shows all years, the address says so, and the reader is told.
  if (byTime && (sel.from || sel.to) && chartsModel({ catalog: charts.catalog, state, index, Pr: ctx.data().Pr }).zoomOutside) {
    state.from = null; state.to = null;
    ctx.said?.(OUTSIDE);
    sel = selectionOf(state, charts.catalog);
  }
  // A zoom kept in the store (a view that does not write it in the address) is for one view of one set of series; so are
  // the lines pressed in Year by year, and whether it draws every year.
  const zoomFor = JSON.stringify([state.by ?? 'time', sel.slots]);
  if (charts.zoomFor !== zoomFor) { charts.zoom = null; charts.marks = null; charts.allYears = false; charts.zoomFor = zoomFor; }
  // The moment pinned, and the keyboard's, are places across one view's axis (a day Over time, a month of the year in
  // Year by year, a month of a term By president): another view lets them go, so a month is never read as a day of 1970.
  if (charts.atFor !== view) { charts.pinned = null; charts.at = null; charts.atFor = view; }
  // Each chosen series' file: the parts the years asked for need (every part in Year by year; for 12-month totals, from 11
  // months before the period, whose months its first totals add), loaded once; a part that could not be loaded is asked
  // for again on Retry.
  const pending = [];
  for (const c of sel.chosen) {
    const parts = byTime ? partsFor(c.def, loadFrom(c.def, sel), sel.to) : partsFor(c.def), key = parts.map((p) => p.file).join('|');
    const had = charts.files.get(c.id);
    if (had?.key === key && (had.data || had.error || had.loading)) { if (had.loading) pending.push(had.loading); continue; }
    if (!parts.length) { charts.files.set(c.id, { key, data: null, error: null }); continue; }
    const loading = Promise.all(parts.map((p) => loadSeriesPart(p.file))).then((files) => { charts.files.set(c.id, { key, data: joinParts(files) }); }, (error) => { charts.files.set(c.id, { key, error, parts }); });
    charts.files.set(c.id, { key, loading });
    pending.push(loading);
  }
  // Who held office: its file, the first time the ribbons (Over time only) or By president are asked for, once for each
  // file index.json names.
  if (((byTime && state.gov === '1') || view === 'president') && sel.chosen.length) {
    if (charts.termsPath !== termsPath) {
      charts.termsPath = termsPath;
      const loading = loadTerms(index).then((data) => { charts.terms = data ? { data } : { error: new Error('no file') }; }, (error) => { charts.terms = { error }; });
      charts.terms = { loading };
    }
    if (charts.terms?.loading) pending.push(charts.terms.loading);
  }
  paint(ctx);
  if (!pending.length) return;
  await Promise.all(pending);
  if (stale()) return;
  paint(ctx);
}

/** Draws everything from the files at hand. */
function paint(ctx) {
  const charts = ctx.store, focused = focusKey();
  const { index, P, Pr, H } = ctx.data(), state = ctx.state;
  const files = new Map([...charts.files].map(([id, f]) => [id, f.data ? { data: f.data } : f.error ? { error: f.error } : f.loading ? { loading: true } : {}]));
  // Over time; Year by year with the lines the reader pressed, every year or the last ten, and its zoom; or By president,
  // with the terms pressed (or a party's) and its zoom (spec §4).
  const view = viewOf(ctx), T = charts.terms?.data ?? null, termsFailed = Boolean(charts.terms?.error);
  const model = view === 'year' ? yearsModel({ catalog: charts.catalog, state, files, marks: charts.marks, all: charts.allYears, zoom: charts.zoom })
    : view === 'president' ? presidentModel({ catalog: charts.catalog, state, files, T, termsFailed, marks: charts.marks, zoom: charts.zoom })
      : chartsModel({ catalog: charts.catalog, state, files, index, P, Pr, H, T, termsFailed });
  charts.model = model;
  // Values pinned at a moment the chart no longer shows (zoomed to another period) are let go.
  if (charts.pinned !== null && !(charts.pinned >= model.domain[0] && charts.pinned <= model.domain[1])) charts.pinned = null;
  // So is where the keyboard was, outside the period: the keyboard starts again at the newest point.
  if (charts.at !== null && !(charts.at >= model.domain[0] && charts.at <= model.domain[1])) charts.at = null;
  const narrow = Math.max(340, document.documentElement.clientWidth) < 760;
  // From 1100 pixels the list takes 300 of them and a gap of 24, or, collapsed, a rail of 40 and a gap of 16 (the stylesheet's .ch-grid.with-panel).
  const size = chartSize(document.documentElement.clientWidth, globalThis.innerHeight ?? 900, model, { side: wideNow() ? (charts.panel === 'closed' ? RAIL : SIDE) : 0 });
  const geo = chartGeometry(model, size.width, size.height);
  charts.geo = geo;
  // The sources line: the publishers of what is drawn, and what a converted amount is converted with.
  for (const sr of model.x ? model.series.filter((x) => x.suits) : model.series) {
    for (const c of sr.def.compilers?.length ? sr.def.compilers : [{ publisher_short: sr.def.publisher_short }]) ctx.use('charts', USE[c.publisher_short]);
    for (const from of sr.def.calc?.from ?? []) { const d = charts.catalog.series.find((x) => x.id === from); if (d) ctx.use('charts', USE[d.publisher_short]); }
    if (sr.converted) ctx.use('charts', CONVERTS[model.mode]);
    // CBO's, only while a projected year of it is drawn (zoomed before CBO's years, none is).
    if (model.band?.ids.includes(sr.id)) ctx.use('charts', 'cbo');
  }
  // Who held office: the House Historian (presidents' dates, the House), the Senate (its majorities, and the Vice
  // Presidents page for a party by succession), and NARA where a term drawn has its party from an election's page.
  if (model.gov?.drawn) ctx.use('charts', 'house_historian', 'senate', model.gov.rows[0].segs.some((x) => x.item.party_from?.source === 'nara_electoral') ? 'nara' : null);
  // By president: each term's pop-up gives its House Historian and party rows (NARA's, or the Senate's page of the Vice
  // Presidents), and the Congress at its start.
  const terms = model.view === 'president' ? model.series.flatMap((x) => x.lines ?? []) : [];
  if (terms.length) ctx.use('charts', 'house_historian', 'senate', terms.some((l) => (l.term.party_from ?? l.president?.party_from)?.source === 'nara_electoral') ? 'nara' : null);
  drawPanel(ctx, model);
  drawChips(ctx, model);
  drawToolbar(ctx, model, narrow);
  drawPlot(ctx, model, geo);
  drawReadout(ctx);
  drawLines(ctx, model, narrow);
  // The legend; and where the series come from more than one category, the ⓘ that says lines moving together are not cause and effect.
  // (The ⓘ goes with the last entry, so a narrow screen never leaves it on a line of its own.)
  const [ti, tnote] = model.together ? infoPair({ topic: 'lines that move together', body: model.together, id: 'ch-together', open: ctx.state.notes === 'open' }) : [null, null];
  $('ch-legend').replaceChildren(...model.legend.map((l, k) => h('span', { class: 'lk' }, h('i', { class: 'line-key', style: `border-top-color:${l.color}` }), h('span', {}, `${l.title} · ${l.who}`, l.projection ? h('span', { class: 'proj' }, h('i', { class: 'line-key dashed', style: `border-top-color:${l.color}` }), l.projection) : null), k === model.legend.length - 1 ? ti : null)), ...(tnote ? [tnote] : []));
  const ids = noteIds('charts'), pairs = model.tags.map((t) => ctx.tagPair(t, ids()));
  $('ch-tags').replaceChildren(...pairs.map(([b]) => b), ...pairs.map(([, n]) => n));
  drawTable(ctx, model);
  drawEmpty(ctx, model);
  // With no series chosen there is nothing to draw or to act on: only what to do (#ch-empty); with none the view suits,
  // what it needs in the plot's place, and the tags that say why each is not drawn. An SVG element has no `hidden`
  // property in a browser, so the attribute is set too.
  for (const [id, off] of [['ch-plot', model.empty || model.none], ['ch-legend', model.empty || model.none], ['ch-tags', model.empty]]) { const el = $(id); el.hidden = Boolean(off); if (off) el.setAttribute('hidden', ''); else el.removeAttribute('hidden'); }
  if (!settleFocus(ctx)) restoreFocus(focused);
}

/** One chip a series: its colour, its short title, its publisher, and × to remove it; "Loading…" until its file arrives, and a way to ask again when it could not be loaded. */
function drawChips(ctx, model) {
  const charts = ctx.store, box = $('ch-chips');
  const ids = model.series.map((x) => x.id);
  box.replaceChildren(...model.series.map((sr, i) => {
    // A chip's × takes its chip away: the focus goes to the next chip's × (or the one before; with none left, to where a series is chosen).
    const remove = () => { refocusAfter(ctx, x, { chip: ids[i + 1] ?? ids[i - 1] ?? null }); ctx.closeSheet(); ctx.go({ s: toggle(model.sel.slots, sr.id).slots }); };
    const retry = () => { const f = charts.files.get(sr.id); for (const p of f?.parts ?? []) forgetSeriesPart(p.file); charts.files.delete(sr.id); ctx.render(); };
    const words = sr.status === 'loading' ? `${sr.def.short} · Loading…` : sr.status === 'error' ? `Could not load ${sr.def.short}` : sr.def.short;
    const x = h('button', { type: 'button', class: 'x', 'aria-label': `Remove ${sr.def.title}`, onclick: remove }, '×');
    return h('span', { class: `ch-chip${sr.status === 'loading' ? ' loading' : ''}`, 'data-series': sr.id },
      h('i', { class: 'sw', style: `background:${sr.color}` }), h('span', { class: 'nm', title: sr.def.title }, words),
      sr.status === 'error' ? h('button', { type: 'button', class: 'retry', onclick: retry }, 'Retry') : h('span', { class: 'pub' }, sr.def.publisher_short), x);
  }));
  box.hidden = !model.series.length;
}

/** Adds the series to the chart, or takes it off; a fifth is refused, and the page says so. */
function pick(ctx, id) {
  const r = toggle(ctx.store.model?.sel.slots ?? [], id);
  if (r.refused) return ctx.toast(r.refused);
  ctx.closeSheet();
  return ctx.go({ s: r.slots });
}

/**
 * The list of every series: the side panel from 1100 pixels, a sheet below that "+ Data" opens. The list is made again only
 * when the catalog or the search changes, so a row keeps the focus while it is chosen; each drawing marks the rows chosen
 * (pressed, the swatch filled with the series' colour) and counts them in "+ Data (n)", the sheet's "Data · n of 4" and
 * the head of the side panel.
 */
function drawPanel(ctx, model) {
  const charts = ctx.store;
  const key = `${charts.catalogPath}|${charts.query}`;
  if (charts.listKey !== key) buildList(ctx, model);
  for (const [id, row] of charts.rows) {
    const c = model.sel.chosen.find((x) => x.id === id);
    row.button.setAttribute('aria-pressed', String(Boolean(c)));
    row.sw.setAttribute('style', c ? `background:${c.color};border-color:${c.color}` : '');
    // A series chosen since the list was last marked (by an address, a chip, the default chart) has its category opened, so its row is in view.
    if (c && !charts.marked?.has(id)) for (const d of row.within) if (d.getAttribute('open') === null) d.setAttribute('open', '');
  }
  charts.marked = new Set(model.sel.chosen.map((c) => c.id));
  const n = model.series.length;
  $('ch-add').replaceChildren(`+ Data (${n})`);
  $('ch-add').setAttribute('aria-label', `Data: ${n} of ${MAX_SERIES} chosen`);
  $('ch-panel-h').replaceChildren(`Data · ${n} of ${MAX_SERIES}`);
  placePanel(ctx);
}

/**
 * Where the list is: beside the chart from 1100 pixels, open, or collapsed to a rail of 40 pixels that keeps the toggle
 * and how many series are chosen (the reader's choice, kept in the browser as og.chPanel); below that, hidden until
 * "+ Data" opens it as a sheet over the page, a dialog that keeps the focus until Done or Escape closes it.
 */
function placePanel(ctx) {
  const charts = ctx.store, wide = wideNow(), panel = $('ch-panel'), n = charts.model?.series.length ?? 0;
  if (wide) charts.sheet = false;
  const sheet = !wide && charts.sheet, closed = wide && charts.panel === 'closed';
  panel.hidden = !(wide || sheet);
  $('ch-grid').classList.toggle('with-panel', wide);
  $('ch-grid').classList.toggle('collapsed', closed);
  // The head of the side panel: the toggle (‹ hides the list, › shows it again) and the count; on a phone the sheet's own head says it.
  const tg = $('ch-panel-toggle');
  $('ch-side-head').hidden = !wide;
  tg.hidden = !wide;
  tg.replaceChildren(closed ? '›' : '‹');
  tg.setAttribute('aria-expanded', String(!closed));
  tg.setAttribute('aria-label', closed ? `Show the list of data (${n} chosen)` : 'Hide the list of data');
  $('ch-side-k').replaceChildren(closed ? String(n) : `Data · ${n} of ${MAX_SERIES}`);
  if (closed) $('ch-side-k').setAttribute('aria-hidden', 'true'); else $('ch-side-k').removeAttribute('aria-hidden');
  $('ch-panel-body').hidden = closed;
  $('ch-add').hidden = wide;
  $('ch-add').setAttribute('aria-expanded', String(sheet));
  $('ch-sheet-head').hidden = !sheet;
  $('ch-scrim').hidden = !sheet;
  document.body?.classList?.toggle('ch-sheet-open', sheet);
  for (const [k, v] of [['role', 'dialog'], ['aria-modal', 'true'], ['aria-labelledby', 'ch-panel-h']]) if (sheet) panel.setAttribute(k, v); else panel.removeAttribute(k);
}
/** The sheet closed without moving the focus, when another tab is shown (by Back, a link or an address): the page scrolls again. */
export function closeChartsSheet(ctx) { if (!ctx.store.sheet) return; ctx.store.sheet = false; placePanel(ctx); }
function openPanel(ctx) { ctx.store.sheet = true; placePanel(ctx); $('ch-search').focus?.(); }
function closePanel(ctx) { if (!ctx.store.sheet) return; ctx.store.sheet = false; placePanel(ctx); $('ch-add').focus?.(); }
/**
 * The list beside the chart opened or collapsed (from 1100 pixels): kept in the browser (og.chPanel, through the page's
 * `keep`, whose reads and writes cannot fail), and the chart drawn again to its new width. The address does not change,
 * and the focus stays where it is.
 */
function setPanel(ctx, to) {
  ctx.store.panel = to;
  ctx.keep?.set('og.chPanel', to);
  placePanel(ctx);
  return ctx.render();
}

/** The elements of the sheet the keyboard can reach, in order: what is shown, and of a closed category only its heading. */
function focusables(root) {
  const out = [];
  const walk = (el) => {
    for (const c of el.children ?? []) {
      const tag = String(c.tagName ?? c.tag ?? '').toLowerCase();
      if (!tag || tag === '#text' || c.hidden) continue;
      if (['button', 'input', 'select', 'summary'].includes(tag) && !c.disabled) out.push(c);
      if (tag === 'details' && c.getAttribute('open') === null) { const head = [...c.children].find((x) => String(x.tagName ?? x.tag).toLowerCase() === 'summary'); if (head) { out.push(head); walk(head); } continue; }
      walk(c);
    }
  };
  walk(root);
  return out;
}

/**
 * The list itself: each category (in the catalog's order, with how many series it lists) a disclosure, its groups nested
 * inside it, and in each a row a series: a button with its swatch and its short title (the full title its `title`), then
 * its ⓘ, whose note opens under the row and begins with its newest value, period and publisher (spec §8.8, §3.3). A
 * category is open while it holds a series chosen, or while a search finds something in it, or as the reader last left it.
 */
function buildList(ctx, model) {
  const charts = ctx.store, catalog = charts.catalog, q = charts.query.trim();
  charts.listKey = `${charts.catalogPath}|${charts.query}`;
  charts.rows = new Map();
  charts.marked = new Set(model.sel.slots.filter(Boolean));
  const ids = noteIds('charts-list'), notes = ctx.state.notes === 'open';
  const chosen = new Set(model.sel.slots.filter(Boolean));
  const opened = (key, ids2) => (q ? true : charts.opened.get(key) ?? ids2.some((id) => chosen.has(id)));
  const keep = (el, key) => { el.addEventListener('toggle', () => charts.opened.set(key, el.getAttribute('open') !== null)); return el; };
  const item = (d, within) => {
    const sw = h('i', { class: 'sw' });
    const button = h('button', { type: 'button', class: 'ch-row', 'data-series': d.id, 'aria-pressed': 'false', title: d.title, onclick: () => pick(ctx, d.id) }, sw, h('span', { class: 'nm' }, d.short));
    const [i, note] = infoPair({ topic: d.title, body: seriesNote(d, catalog).map((parts) => h('span', { class: 'line' }, ...parts)), id: ids(), open: notes });
    charts.rows.set(d.id, { button, sw, within });
    return h('div', { class: 'ch-item' }, button, i, note);
  };
  const category = (c) => {
    const all = [...c.series, ...c.groups.flatMap((g) => g.series)].map((d) => d.id);
    // The category's ⓘ sits in its heading; pressing it opens the category too, so its note is seen.
    const [ci, cnote] = c.info ? infoPair({ topic: c.label, body: c.info, id: ids(), open: notes }) : [null, null];
    const details = keep(h('details', { class: 'ch-cat', open: opened(c.key, all) }), c.key);
    ci?.addEventListener('click', (e) => { e.preventDefault?.(); if (!cnote.hidden && details.getAttribute('open') === null) details.setAttribute('open', ''); });
    details.append(h('summary', {}, h('span', { class: 'nm' }, c.label), h('span', { class: 'n' }, ` · ${c.count}`), ci), ...(cnote ? [cnote] : []), ...c.series.map((d) => item(d, [details])),
      ...c.groups.map((g) => { const sub = keep(h('details', { class: 'ch-sub', open: opened(`${c.key}/${g.key}`, g.series.map((d) => d.id)) }, h('summary', {}, h('span', { class: 'nm' }, g.label), h('span', { class: 'n' }, ` · ${g.series.length}`))), `${c.key}/${g.key}`); sub.append(...g.series.map((d) => item(d, [details, sub]))); return sub; }));
    return details;
  };
  const tree = listOf(catalog, q);
  $('ch-list').replaceChildren(...(tree.length ? tree.map(category) : [h('p', { class: 'say' }, `Nothing matches “${q}”.`)]));
}

/**
 * The options over the chart, each shown only while it applies (spec §3.4), and no ⓘ among them: "Show amounts as" (the
 * site's one choice, a compact select) while a series chosen converts, a way that converts none of them disabled; CBO's
 * projection while a series chosen has one; 12-month totals while a series chosen has them (`views.sum12`, spec §4.2);
 * a log scale while a panel could be drawn on one (spec §4.3); who held office while index.json names its file
 * (`files.terms`, spec §4.4); and at the row's end, while the chart is zoomed, `#ch-all` (spec §3.8), the period on show
 * and "Show all" ("{a}–{b} ×" on a phone). Each option applies in Over time only. The row is hidden while none applies,
 * and while nothing is chosen.
 */
function drawToolbar(ctx, model, narrow) {
  const state = ctx.state, on = ctx.persp().on, byTime = !model.x;
  // The view (spec §3.4): Over time, Year by year and, while terms.json is named, By president, the one drawn pressed; on
  // a phone shorter words, the long ones kept in each name.
  const views = $('ch-views'), view = model.view === 'president' ? 'president' : byTime ? 'time' : 'year', president = byPresident(ctx);
  views.hidden = model.empty || !(viewsOffered(ctx.store.catalog) || president);
  // (The row is made again at each drawing: a view's button that has the focus keeps it, `restoreFocus`.)
  views.replaceChildren(...VIEWS.filter(([by]) => (by === 'year' ? viewsOffered(ctx.store.catalog) : by === 'president' ? president : true)).map(([by, words, short]) => h('button', { type: 'button', 'data-by': by, 'aria-pressed': String(by === view), 'aria-label': words, onclick: () => setView(ctx, by) }, narrow ? short : words)));
  // The options apply in Over time only.
  const converts = byTime ? model.series.filter((sr) => sr.def.converts?.length) : [];
  const sel = $('ch-show');
  sel.hidden = !converts.length;
  sel.replaceChildren(...MODES.map((m) => h('option', { value: m, disabled: m !== 'dollars' && !(on[m] && converts.some((sr) => sr.def.converts.includes(m))) }, modeLabel(m, ctx.data().P)[0])));
  sel.value = state.show;
  $('ch-cbo-box').hidden = !byTime || !model.sel.projected;
  $('ch-cbo').checked = model.sel.cbo;
  $('ch-cbo-words').replaceChildren(narrow ? 'CBO' : 'CBO projection');
  // 12-month totals (spec §4.2): while a series chosen has them; the address keeps sum=12 in every view.
  $('ch-sum-box').hidden = !byTime || !model.series.some((sr) => sr.def.views?.sum12);
  $('ch-sum').checked = model.sel.sum12;
  // A log scale (spec §4.3): while a panel could be drawn on one ("Log" on a phone); the address keeps log=1 in every view.
  $('ch-log-box').hidden = !byTime || !model.log?.offered;
  $('ch-log').checked = model.sel.log;
  $('ch-log-words').replaceChildren(narrow ? 'Log' : 'Log scale');
  // Who held office (spec §4.4): while index.json names its file; the address keeps gov=1 in every view.
  $('ch-gov-box').hidden = !byTime || !fileOf(ctx.data().index, 'terms');
  $('ch-gov').checked = Boolean(model.sel.gov);
  // While zoomed, at the end of the row: the period on show, and a press shows all years again.
  const all = model.empty ? null : allWords(model, narrow), back = $('ch-all');
  back.hidden = !all;
  if (all) { back.replaceChildren(all.text); back.setAttribute('aria-label', all.label); } else { back.replaceChildren(); back.removeAttribute('aria-label'); }
  const none = model.empty || (views.hidden && sel.hidden && $('ch-cbo-box').hidden && $('ch-sum-box').hidden && $('ch-log-box').hidden && $('ch-gov-box').hidden && back.hidden), bar = $('ch-toolbar');
  bar.hidden = none;
  if (none) bar.setAttribute('hidden', ''); else bar.removeAttribute('hidden');
  // The download over the chart: the CSV of what is drawn, once something is.
  $('ch-csv').disabled = !drawnAny(model);
}
/** Whether any point is drawn: a series chosen whose file has arrived, with a value in range. */
const drawnAny = (model) => !model.empty && model.series.some((sr) => sr.points.some((p) => p.inRange && p.value !== null) || (sr.projection?.points ?? []).some((p) => p.inRange && p.value !== null));
/** Another view (spec §3.7): `by` in place of the step the address is in, the period zoomed to let go. */
function setView(ctx, by) {
  if ((ctx.state.by ?? 'time') === by) return;
  ctx.closeSheet();
  ctx.hideTip();
  return ctx.go(byPatch(by));
}

/**
 * Year by year's row of lines (spec §4.0): a button a year (every fiscal year, or the last ten calendar years), newest
 * first, pressed while it is drawn in a style of its own (the year in progress and the one before, until the reader
 * presses others), with a swatch of that style; up to MARKS at once, a fifth refused and said; and on a calendar axis
 * "All {n} years", which adds the older ones as faint lines. By president's (spec §4.5, W10, W12): "Democratic terms" and
 * "Republican terms", each marking all of its party's terms, then a button a term, newest first; on a phone the terms
 * inside "Terms ({n})", the two party buttons outside it. The presses are kept in the tab (`marks`, `allYears`), not the
 * address, and the button pressed keeps the focus. Hidden in Over time and while no line is drawn.
 */
function drawLines(ctx, model, narrow = false) {
  const el = $('ch-lines'), charts = ctx.store;
  const on = Boolean(model.x) && !model.empty && !model.none && model.lines.length > 0;
  el.hidden = !on;
  el.setAttribute('aria-label', model.view === 'president' ? 'Terms' : 'Years');
  if (!on) { charts.focusLine = null; return el.replaceChildren(); }
  // A press draws the chart again, and the row with it: the button pressed keeps the focus.
  const press = (key) => {
    charts.focusLine = key;
    // By president (spec §4.5): a party's button marks all of its terms, and clears the terms pressed one by one; pressed
    // again, the newest term and the one before. A term pressed while a party is marked clears the party.
    if (key.startsWith('party:')) { charts.marks = model.party === key.slice(6) ? null : key; return paint(ctx); }
    const now = model.party ? [] : model.pressed;
    if (now.includes(key)) charts.marks = now.filter((k) => k !== key);
    else if (now.length >= MARKS) { charts.focusLine = null; return ctx.toast(MARKS_FULL); }
    else charts.marks = [...now, key];
    return paint(ctx);
  };
  const line = (l) => h('button', { type: 'button', class: 'pill ch-line', 'data-line': l.key, 'aria-pressed': String(l.pressed), onclick: () => press(l.key) },
    h('i', { class: 'sw', style: l.pressed ? `background:${l.color};opacity:${l.opacity}` : null, 'aria-hidden': 'true' }), l.label);
  if (model.view === 'president') {
    // The two party buttons, then a button a term, newest first; on a phone the terms inside "Terms ({n})", kept open or
    // closed as the reader left it.
    const parties = model.parties.map((p) => h('button', { type: 'button', class: 'pill ch-line party', 'data-line': p.key, 'aria-pressed': String(p.pressed), onclick: () => press(p.key) }, p.label));
    const chips = model.lines.map(line);
    if (!narrow) el.replaceChildren(...parties, ...chips);
    else {
      const more = h('details', { class: 'ch-terms', open: charts.termsOpen || null }, h('summary', {}, `Terms (${chips.length})`), h('div', { class: 'ch-terms-list' }, ...chips));
      more.addEventListener('toggle', () => { charts.termsOpen = more.getAttribute('open') !== null; });
      el.replaceChildren(...parties, more);
    }
  } else {
    el.replaceChildren(...model.lines.map(line),
      ...(model.all ? [h('button', { type: 'button', class: 'pill ch-line all', 'data-line': 'all', 'aria-pressed': String(model.all.on), onclick: () => { charts.allYears = !charts.allYears; paint(ctx); } }, `All ${model.all.n} years`)] : []));
  }
  if (charts.focusLine) { const again = el.find?.((b) => b.attrs?.['data-line'] === charts.focusLine)?.[0] ?? el.querySelector?.(`[data-line="${charts.focusLine}"]`); charts.focusLine = null; again?.focus?.(); }
}

/** The panels: gridlines and amounts up each side, its unit at its top left, the band of CBO's projection, the changes of source, the lines, the labels at their ends, and the years along the bottom. */
function drawPlot(ctx, model, geo) {
  const charts = ctx.store;
  const svg = $('ch-plot');
  svg.setAttribute('viewBox', `0 0 ${geo.width} ${geo.height}`);
  svg.setAttribute('height', geo.height);
  svg.setAttribute('aria-label', !model.series.length ? 'No series is chosen' : model.view === 'president'
    ? `${model.series.filter((sr) => sr.suits).map((sr) => sr.def.title).join(', ')}, by president: the left and right arrow keys move from month to month, Page Up and Page Down a year, and Enter pins the values, plus and minus zoom, 0 shows all`
    : model.x
    ? `${model.series.filter((sr) => sr.suits).map((sr) => sr.def.title).join(', ')}, year by year: the left and right arrow keys move from month to month, and Enter pins the values, plus and minus zoom, 0 shows all`
    : `${model.series.map((sr) => sr.def.title).join(', ')}: the left and right arrow keys move from point to point, Page Up and Page Down a year, and Enter pins the values, plus and minus zoom, 0 shows all`);
  const kids = [];
  for (const [i, pn] of geo.panels.entries()) {
    const f = pn.frame;
    if (pn.band) kids.push(s('rect', { class: 'band', x: pn.band.x, y: f.top, width: Math.max(0, pn.band.right - pn.band.x), height: f.bottom - f.top, fill: 'var(--line)' }));
    // Zero (and 100 on an index) heavier than the other lines across.
    for (const t of pn.ticks) { const mark = (t.value === 0 && (pn.zero !== null || f.bottom - t.y > 1)) || (pn.hundred !== null && t.value === 100); kids.push(s('line', { class: mark ? 'grid zero' : 'grid', x1: f.left, x2: f.right, y1: t.y, y2: t.y, stroke: mark ? 'var(--faint)' : 'var(--line)', 'stroke-width': mark ? 1.5 : 1 }), s('text', { class: 'tick', x: f.left - 6, y: t.y + 4, 'text-anchor': 'end' }, t.text)); }
    if (pn.zero !== null && !pn.ticks.some((t) => t.value === 0)) kids.push(s('line', { class: 'zero', x1: f.left, x2: f.right, y1: pn.zero, y2: pn.zero, stroke: 'var(--faint)', 'stroke-width': 1.5 }));
    if (pn.hundred !== null && !pn.ticks.some((t) => t.value === 100)) kids.push(s('line', { class: 'hundred', x1: f.left, x2: f.right, y1: pn.hundred, y2: pn.hundred, stroke: 'var(--faint)', 'stroke-width': 1.5 }));
  }
  for (const sm of geo.panels.flatMap((pn) => pn.seams)) kids.push(sm.line === false ? null : s('line', { class: 'seam', x1: sm.x, x2: sm.x, y1: sm.top, y2: sm.bottom, stroke: 'var(--faint)', 'stroke-width': 1 }), sm.left ? s('text', { class: 'seam', x: sm.x - 5, y: sm.y, 'text-anchor': 'end' }, sm.left) : null, sm.right ? s('text', { class: 'seam', x: sm.x + 5, y: sm.y, 'text-anchor': 'start' }, sm.right) : null);
  for (const pn of geo.panels) {
    for (const l of pn.lines) {
      if (l.dot) kids.push(s('circle', { class: 'dot', cx: l.dot.x, cy: l.dot.y, r: l.width ? Math.max(1.5, l.width) : 2.5, fill: l.color, 'fill-opacity': l.opacity !== undefined && l.opacity !== 1 ? l.opacity : null, 'data-series': l.id, 'data-line': l.line ?? null }));
      else if (l.d) kids.push(s('path', { class: `line${l.dashed ? ' projected' : ''}`, d: l.d, fill: 'none', stroke: l.color, 'stroke-width': l.width ?? 2.25, 'stroke-linejoin': 'round', 'stroke-dasharray': l.dashed ? '6 5' : null, 'stroke-opacity': l.dashed ? 0.75 : l.opacity !== undefined && l.opacity !== 1 ? l.opacity : null, 'data-series': l.id, 'data-line': l.line ?? null }));
    }
    for (const ln of pn.label.lines) kids.push(s('text', { class: 'unit', x: pn.label.x, y: ln.y }, ln.text));
    for (const lb of pn.labels) kids.push(lb.swatch ? s('line', { class: 'key', x1: lb.swatch.x1, x2: lb.swatch.x2, y1: lb.y - 4, y2: lb.y - 4, stroke: lb.color, 'stroke-width': 2.5, 'stroke-opacity': lb.opacity !== undefined && lb.opacity !== 1 ? lb.opacity : null }) : null, s('text', { class: 'end', x: lb.x, y: lb.y, fill: lb.color }, lb.words));
  }
  kids.push(...ribbons(geo));
  const last = geo.panels.at(-1)?.frame;
  if (last) for (const t of geo.xticks) kids.push(s('line', { class: 'xtick', x1: t.x, x2: t.x, y1: last.bottom, y2: last.bottom + 4, stroke: 'var(--faint)', 'stroke-width': 1 }), s('text', { class: 'year', x: t.x, y: last.bottom + 18, 'text-anchor': 'middle' }, t.text));
  // What the axis counts (By president: months since taking office), under its marks at the plot's right.
  if (geo.xtitle) kids.push(s('text', { class: 'year xtitle', x: geo.xtitle.x, y: geo.xtitle.y, 'text-anchor': 'end' }, geo.xtitle.text));
  // What follows the pointer: the period of the lead flow shaded, and a hairline, in each panel's own frame, so neither
  // crosses the rows of words between the panels or the labels at the ends of the lines.
  const frames = geo.panels.map((pn) => pn.frame);
  charts.shade = frames.map((f) => s('rect', { class: 'shade', x: 0, y: f.top, width: 0, height: Math.max(0, f.bottom - f.top), fill: 'var(--fg)', 'fill-opacity': 0.06, visibility: 'hidden' }));
  charts.cross = frames.map((f) => s('line', { class: 'cross', x1: 0, x2: 0, y1: f.top, y2: f.bottom, stroke: 'var(--muted)', 'stroke-width': 1, visibility: 'hidden' }));
  const pinned = charts.pinned !== null && charts.pinned >= model.domain[0] && charts.pinned <= model.domain[1];
  charts.pin = pinned ? frames.map((f) => s('line', { class: 'pinned', x1: geo.x(charts.pinned), x2: geo.x(charts.pinned), y1: f.top, y2: f.bottom, stroke: 'var(--fg)', 'stroke-width': 1.5, 'stroke-dasharray': '3 4' })) : [];
  // (A drag under way when the chart is drawn again, a file having arrived, keeps its boxes over it.)
  svg.replaceChildren(...[...charts.shade, ...kids, ...charts.pin, ...charts.cross, ...(charts.drag?.on ? charts.boxes : [])].filter(Boolean));
  // The lead series' points, for the keyboard: the first chosen series with points drawn (in Year by year, each month, or day, of its lines once).
  const lead = model.series.find((sr) => sr.points.some((p) => p.inRange && p.value !== null));
  const xs = lead ? lead.points.filter((p) => p.inRange && p.value !== null).map((p) => p.place.x) : [];
  charts.lead = model.x ? [...new Set(xs.map((x) => Number(x.toFixed(6))))].sort((a, b) => a - b) : xs;
  // A slider over the days the chart spans: its value, the day the keyboard is on (its words say what is there).
  svg.setAttribute('aria-valuemin', String(Math.round(model.domain[0])));
  svg.setAttribute('aria-valuemax', String(Math.round(model.domain[1])));
  describe(model, inside(model, charts.at ?? charts.lead.at(-1) ?? model.domain[1]));
}
/**
 * The rows of who held office over the first panel (spec §4.4, W9): each row's name in the left margin, and a segment a
 * term, Senate majority or Congress, D solid (`var(--line)`), R hatched (the page's `#ch-hatch`, in `var(--faint)`), any
 * other party or none unfilled with a dashed edge; its party letter or "Obama · D" where they fit. No colour says a party,
 * and no line runs through the panels.
 */
function ribbons(geo) {
  if (!geo.gov) return [];
  const out = [], size = `font-size:${geo.gov.size}px`;
  for (const row of geo.gov.rows) {
    out.push(s('text', { class: 'rib-name', x: geo.left - 6, y: row.ty, 'text-anchor': 'end', style: size }, row.name));
    for (const sg of row.segs) {
      out.push(s('rect', { class: `rib ${sg.fill}`, x: sg.x, y: row.y, width: sg.width, height: row.height, fill: sg.fill === 'solid' ? 'var(--line)' : sg.fill === 'hatch' ? 'url(#ch-hatch)' : 'none', stroke: sg.fill === 'none' ? 'var(--faint)' : null, 'stroke-dasharray': sg.fill === 'none' ? '3 2' : null, 'data-row': row.key, 'data-party': sg.party ?? null, 'data-key': sg.key }));
      if (sg.words) out.push(s('text', { class: 'rib', x: sg.tx, y: row.ty, 'text-anchor': 'middle', style: size }, sg.words));
    }
  }
  return out;
}
/** The slider's value, a day, and its words: each series' own point at that day, as the tooltip gives it, and who held office over the days the values are of. */
function describe(model, at) {
  const svg = $('ch-plot'), tp = tipAt(model, at), office = model.gov ? officeWords(model.gov, momentOf(model, at)) : null;
  svg.setAttribute('aria-valuenow', String(Math.round(at)));
  svg.setAttribute('aria-valuetext', [tp.title, ...tp.rows.map((r) => `${r.short} ${r.text}${r.period ? `, ${r.period}` : ''}`), ...(office ? [office] : [])].join('. '));
}
/** The row of who held office under a place on the chart (`y`, in its own units), or null. */
const ribbonAt = (geo, y) => geo?.gov?.rows.find((r) => y >= r.y - 1 && y <= r.y + r.height + 1) ?? null;
/** The tooltip over the ribbons at a moment: the day, then each row's holder (the row under the pointer marked); no hairline. */
function ribbonTip(ctx, at, row, e) {
  const charts = ctx.store, model = charts.model;
  for (const el of [...(charts.cross ?? []), ...(charts.shade ?? [])]) el.setAttribute('visibility', 'hidden');
  const lines = officeTip(model.gov, at, row.key);
  if (!lines.length) return ctx.hideTip();
  ctx.tipShow(e, [h('div', { class: 'tt' }, day(isoOf(at), true)), ...lines.map((l) => h('div', { class: `tr${l.near ? ' near' : ''}` }, l.text))]);
}
/** A segment's pop-up (web/charts-terms.js officeSheet). */
const openOffice = (ctx, seg) => { ctx.hideTip(); ctx.openSheet(officeSheet(ctx.store.model.gov, seg)); };
/** A day kept within the days the chart spans. */
const inside = (model, at) => Math.min(model.domain[1], Math.max(model.domain[0], at));

/** The tooltip and hairline at a moment (`at`, a day): every series' own point there, each with its own period. Outside the plot (in its margins, where the labels are), nothing. */
function point(ctx, at, e) {
  const charts = ctx.store;
  const model = charts.model, geo = charts.geo;
  if (!model || !geo || model.empty) return;
  if (!(at >= model.domain[0] && at <= model.domain[1])) return leave(ctx);
  charts.at = at;
  const tp = tipAt(model, at, model.x ? nearLine(geo, geo.x(at), e) : {}), x = geo.x(at);
  for (const c of charts.cross) { c.setAttribute('x1', x); c.setAttribute('x2', x); c.setAttribute('visibility', 'visible'); }
  for (const r of charts.shade) {
    if (tp.shade) { r.setAttribute('x', geo.x(tp.shade.x0)); r.setAttribute('width', Math.max(0, geo.x(tp.shade.x1) - geo.x(tp.shade.x0))); r.setAttribute('visibility', 'visible'); } else r.setAttribute('visibility', 'hidden');
  }
  ctx.tipShow(e, [h('div', { class: 'tt' }, tp.title), ...tp.rows.map((r) => h('div', { class: `tr${r.near ? ' near' : ''}` }, h('i', { class: 'sw', style: `background:${r.color}` }), `${r.short} · ${r.text}${r.period ? ` · ${r.period}` : ''}`, ...(r.publisher ? [' · ', h('span', { class: 'pub' }, r.publisher)] : [])))]);
  describe(model, at);
}
/**
 * In Year by year, the panel under the pointer (`px` across, the event's height on the chart), whose lines alone the
 * tooltip lists (`only`), and its line nearest the pointer (`near`), which the tooltip names, so a faint line is named on
 * hover. Nothing where the pointer is over no panel (the keyboard's tooltip lists every panel's lines).
 */
function nearLine(geo, px, e) {
  const svg = $('ch-plot'), b = svg.getBoundingClientRect?.() ?? { top: 0, height: 0 };
  const py = ((e?.clientY ?? 0) - b.top) / (b.height || geo.height) * geo.height;
  const pn = geo.panels.find((p) => py >= p.frame.top && py <= p.frame.bottom);
  if (!pn) return {};
  const only = pn.lines[0]?.id ?? null;
  const at = new Map();
  for (const p of pn.points) { const k = `${p.id}|${p.line}`, o = at.get(k); if (!o || Math.abs(p.x - px) < Math.abs(o.x - px)) at.set(k, p); }
  let best = null;
  for (const p of at.values()) if (Math.abs(p.x - px) <= 40 && (!best || Math.abs(p.y - py) < Math.abs(best.y - py))) best = p;
  return { only, near: best && Math.abs(best.y - py) <= 24 ? { id: best.id, line: best.line } : null };
}
function leave(ctx) {
  const charts = ctx.store;
  charts.at = null;
  for (const el of [...(charts.cross ?? []), ...(charts.shade ?? [])]) el.setAttribute('visibility', 'hidden');
  ctx.hideTip();
}
/**
 * The chart zoomed to a period (`z`, from zoomRange or zoomStep; `from` and `to` null for all years), spec §3.8. Over
 * time writes it in the address, in place of the step it is in (every key of Charts replaces it), and the page draws it
 * again: the parts of each series the period needs, the axes fitted to it. A view that does not write it in the address
 * (`state.by` other than 'time') keeps it in the store (`zoom`, in its own units across), until the view or the series
 * change.
 */
function setZoom(ctx, z) {
  const charts = ctx.store, all = z.all ?? (!z.from && !z.to);
  ctx.hideTip();
  if ((ctx.state.by ?? 'time') !== 'time') { charts.zoom = all ? null : [z.x0, z.x1]; return paint(ctx); }
  if ((ctx.state.from ?? null) === z.from && (ctx.state.to ?? null) === z.to) return paint(ctx);
  ctx.closeSheet();
  return ctx.go({ from: z.from, to: z.to });
}
/** A drag let go before it zooms (Escape, pointercancel, a touch that turns out to scroll the page): its boxes and words go, and the click it would end in pins nothing. */
function dropDrag(ctx) {
  const charts = ctx.store, d = charts.drag;
  if (!d) return;
  charts.drag = null;
  const svg = $('ch-plot'), boxes = new Set(charts.boxes);
  if (boxes.size) svg.replaceChildren(...[...svg.children].filter((c) => !boxes.has(c)));
  charts.boxes = [];
  if (d.on) { charts.swallow = true; ctx.hideTip(); }
  try { svg.releasePointerCapture?.(d.id); } catch { /* the pointer is gone already */ }
}
/**
 * A drag under way, to the day `at` (kept within the days drawn): a box over every panel's frame from where it started,
 * and the tooltip says the period it would zoom to, snapped to the lead series' periods, or that it is too short.
 */
function dragTo(ctx, at, e) {
  const charts = ctx.store, d = charts.drag, geo = charts.geo;
  if (!charts.boxes.length) {
    charts.boxes = geo.panels.map((pn) => s('rect', { class: 'zoombox', x: 0, y: pn.frame.top, width: 0, height: Math.max(0, pn.frame.bottom - pn.frame.top) }));
    $('ch-plot').append(...charts.boxes);
  }
  const x0 = geo.x(Math.min(d.at, at)), x1 = geo.x(Math.max(d.at, at));
  for (const r of charts.boxes) { r.setAttribute('x', x0); r.setAttribute('width', Math.max(0, x1 - x0)); }
  const z = zoomRange(charts.model, d.at, at);
  ctx.tipShow(e, [h('div', { class: 'tt' }, z ? `Zoom to ${z.a} – ${z.b}` : TOO_SHORT)]);
}

/** The values at a moment, pinned under the chart: each an amount that opens its pop-up, until unpinned or another moment is pinned. */
function pinAt(ctx, at) {
  const charts = ctx.store;
  charts.pinned = at;
  ctx.hideTip();
  paint(ctx);
}
function drawReadout(ctx) {
  const charts = ctx.store;
  const model = charts.model, el = $('ch-readout');
  const at = charts.pinned;
  if (at === null || !model || model.empty || model.none || at < model.domain[0] || at > model.domain[1]) { el.hidden = true; el.replaceChildren(); return; }
  const { H } = ctx.data(), tp = tipAt(model, at);
  el.hidden = false;
  // Unpin takes the values, and itself, away: the focus goes back to the chart they were pinned from.
  const unpin = h('button', { type: 'button', class: 'x', 'aria-label': 'Unpin these values', onclick: () => { refocusAfter(ctx, unpin, { plot: true }); charts.pinned = null; paint(ctx); } }, '×');
  el.replaceChildren(
    h('div', { class: 'rh' }, h('b', {}, tp.title), unpin),
    ...tp.rows.map((r) => {
      const part = r.k >= 0 ? pointPart(model, r.id, r.k, { H, projection: r.projection, line: r.line }) : null;
      return h('div', { class: 'rr' }, h('i', { class: 'sw', style: `background:${r.color}` }), h('span', { class: 'nm' }, r.short), part ? amount(ctx, part) : h('span', {}, '—'), r.period ? h('span', { class: 'per' }, r.period) : null, r.publisher ? h('span', { class: 'pub' }, r.publisher) : null);
    }),
    // Who held office over the days the values are of (spec §4.4): a row each for the President, the Senate and the House,
    // each holder a button that opens the segment's pop-up, as a click on its ribbon does.
    ...(model.gov ? officeRows(model.gov, momentOf(model, at)) : []).map((r) => h('div', { class: 'rr office', 'data-row': r.row }, h('span', { class: 'nm' }, r.name), ...r.parts.flatMap((x) => [h('button', { type: 'button', class: 'amt', onclick: () => openOffice(ctx, x.seg) }, x.text), h('span', { class: 'per' }, x.period)]))));
}

/**
 * The chart as a table, for a screen reader (spec §3.6): built whenever something is drawn, visually hidden but never
 * `hidden`, and reached by "Data table for this chart" right after the chart. A row a period of the years on show,
 * newest first, at most 500, a column a series; nothing in it takes the focus. The CSV has every row. Its caption names
 * the series as its columns do, by their short titles, so that it stays one short sentence with four of them.
 */
function drawTable(ctx, model) {
  const el = $('ch-table'), t = drawnAny(model) ? tableOf(model) : null;
  el.hidden = !t;
  $('ch-table-link').hidden = !t;
  if (!t) return el.replaceChildren();
  el.replaceChildren(...[
    h('table', {}, h('caption', {}, t.caption ?? `${t.head.slice(1).join(', ')}, by period, newest first. The CSV has every row.`),
      h('thead', {}, h('tr', {}, t.head.map((x) => h('th', { scope: 'col' }, x)))),
      h('tbody', {}, t.rows.map((r) => h('tr', {}, h('th', { scope: 'row' }, r.period), r.cells.map((c) => h('td', {}, c)))))),
    t.more ? h('p', {}, `${t.more.toLocaleString('en-US')} older rows are in the CSV.`) : null].filter(Boolean));
}

/**
 * The tab with no series chosen: what to do (spec §3.5). Beside the list, "from the list", and while the list is
 * collapsed a button that opens it again; below 1100 pixels, where the list is a sheet, "press + Data".
 */
function drawEmpty(ctx, model) {
  const el = $('ch-empty');
  // A view no chosen series suits (spec §4.0): what it needs, in the plot's place, and up to two series to add, each to
  // the first free slot (in place of the step the address is in); with four chosen they cannot be pressed, and it says why.
  if (model.suggest) {
    el.hidden = false;
    const g = model.suggest, defs = model.defs;
    return el.replaceChildren(...[h('p', { class: 'say' }, g.words),
      // "Add {short}" takes this row, and itself, away: the focus goes to the chart it draws.
      g.ids.length ? h('div', { class: 'ch-suggest' }, ...g.ids.map((id) => { const add = h('button', { type: 'button', class: 'pill', 'data-suggest': id, disabled: g.full ? '' : null, onclick: () => { if (g.full) return; refocusAfter(ctx, add, { plot: true }); pick(ctx, id); } }, `Add ${defs.get(id).short}`); return add; })) : null,
      g.full && g.ids.length ? h('p', { class: 'say' }, toggle(model.sel.slots, g.ids[0]).refused) : null].filter(Boolean));
  }
  el.hidden = !model.empty;
  if (!model.empty) return el.replaceChildren();
  if (!wideNow()) return el.replaceChildren(h('p', { class: 'say' }, `Pick up to ${MAX_SERIES} series: press + Data.`));
  el.replaceChildren(...[h('p', { class: 'say' }, `Pick up to ${MAX_SERIES} series from the list.`),
    ctx.store.panel === 'closed' ? h('button', { type: 'button', class: 'pill', onclick: () => { setPanel(ctx, 'open'); $('ch-search').focus?.(); } }, 'Show the list') : null].filter(Boolean));
}

/** The CSV of what is drawn, for the years on show, made in the browser and saved as opengov-chart-{ids}-{from}-{to}.csv. */
function download(ctx) {
  const charts = ctx.store;
  const model = charts.model;
  if (!model || !drawnAny(model)) return;
  const blob = new Blob([csvOf(model)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: csvName(model), hidden: true });
  document.body.append(a);
  a.click?.();
  a.remove?.();
  setTimeout(() => URL.revokeObjectURL?.(url), 1000);
}
/**
 * Wires the controls in the page's own markup, once: the list's toggle (and reads whether the reader left it collapsed),
 * "Show amounts as", CBO's projection, 12-month totals, a log scale, who held office, "Show all", the download and the way
 * to the table; and the chart itself, to the pointer (a click pins, or on a ribbon opens its pop-up; a drag zooms; a
 * double-click shows all years and unpins) and the keyboard (← and → from point to point of the first series, Page Up and
 * Page Down a year, Home and End, Enter pins, + and = zoom in, − out, 0 shows all).
 */
export function wireCharts(ctx) {
  const charts = ctx.store;
  charts.panel = ctx.keep?.get('og.chPanel') === 'closed' ? 'closed' : 'open';
  $('ch-panel-toggle').addEventListener('click', () => setPanel(ctx, charts.panel === 'closed' ? 'open' : 'closed'));
  $('ch-show').addEventListener('change', (e) => { const show = String(e?.target?.value ?? $('ch-show').value); if (show === ctx.state.show) return; ctx.closeSheet(); ctx.go({ show }); });
  $('ch-cbo').addEventListener('change', (e) => ctx.go({ cbo: e.target.checked ? '1' : '0' }));
  $('ch-sum').addEventListener('change', (e) => ctx.go({ sum: e.target.checked ? '12' : null }));
  $('ch-log').addEventListener('change', (e) => ctx.go({ log: e.target.checked ? '1' : null }));
  $('ch-gov').addEventListener('change', (e) => ctx.go({ gov: e.target.checked ? '1' : null }));
  // "Show all" hides itself once all years are shown: the focus goes to the chart.
  $('ch-all').addEventListener('click', () => { refocusAfter(ctx, $('ch-all'), { plot: true }); setZoom(ctx, { from: null, to: null, all: true }); });
  $('ch-csv').addEventListener('click', () => download(ctx));
  // "Data table for this chart": the table is visually hidden, so the focus is moved to it (a link to #ch-table would be read as an address).
  $('ch-table-link').addEventListener('click', () => $('ch-table').focus?.());
  // The list: a search narrows it as it is typed (the address does not keep it).
  $('ch-search').addEventListener('input', (e) => { charts.query = String(e?.target?.value ?? $('ch-search').value ?? ''); if (charts.catalog && charts.model) { buildList(ctx, charts.model); drawPanel(ctx, charts.model); } });
  // Below 1100 pixels, "+ Data" opens the list as a sheet: a dialog that keeps the focus (Tab goes round inside it) until
  // Done, Escape or a press beside it closes it, and the focus goes back to "+ Data".
  $('ch-add').addEventListener('click', () => openPanel(ctx));
  $('ch-done').addEventListener('click', () => closePanel(ctx));
  $('ch-scrim').addEventListener('click', () => closePanel(ctx));
  $('ch-panel').addEventListener('keydown', (e) => {
    if (!charts.sheet || wideNow()) return;
    if (e.key === 'Escape') { e.preventDefault?.(); closePanel(ctx); return; }
    if (e.key !== 'Tab') return;
    // The sheet's parts in order: Done in its head, the search, then the list.
    const all = [$('ch-done'), $('ch-search'), ...focusables($('ch-list'))].filter((el) => el && !el.hidden), first = all[0], last = all.at(-1), now = document.activeElement;
    if (!all.length) return;
    if (e.shiftKey && (now === first || !all.includes(now))) { e.preventDefault?.(); last.focus?.(); }
    else if (!e.shiftKey && (now === last || !all.includes(now))) { e.preventDefault?.(); first.focus?.(); }
  });
  const svg = $('ch-plot');
  const dayAt = (e) => { const b = svg.getBoundingClientRect(), geo = charts.geo; return geo.at(((e.clientX - b.left) / (b.width || geo.width)) * geo.width); };
  const yAt = (e) => { const b = svg.getBoundingClientRect(), geo = charts.geo; return ((e.clientY - b.top) / (b.height || geo.height)) * geo.height; };
  const within = (at) => Math.min(charts.model.domain[1], Math.max(charts.model.domain[0], at));
  // A drag across the plot zooms (spec §3.8). A press with the primary button (a touch, a pen) inside a panel's frame is
  // followed, the pointer captured; once it has moved DRAG pixels sideways it is a drag: the tooltip and hairline give way
  // to a box over every panel and the period it would zoom to, and letting go zooms, the click that follows pinning
  // nothing. A press that moves less is a click, and pins. Escape or pointercancel lets a drag go. The chart lets the page
  // scroll up and down and pinch-zoom on a touch screen (touch-action: pan-y pinch-zoom): a touch that moves up or down
  // first is the page scrolling, never a drag.
  svg.addEventListener('pointerdown', (e) => {
    charts.swallow = false;
    const geo = charts.geo, model = charts.model;
    if (!geo || !model || model.empty || (e.button ?? 0) !== 0 || e.isPrimary === false) return;
    const at = dayAt(e), y = yAt(e);
    if (!(at >= model.domain[0] && at <= model.domain[1]) || !geo.panels.some((pn) => y >= pn.frame.top && y <= pn.frame.bottom)) return;
    charts.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, at, touch: e.pointerType === 'touch', on: false };
    try { svg.setPointerCapture?.(e.pointerId); } catch { /* a pointer no longer active: the drag still follows it while it is over the chart */ }
  });
  svg.addEventListener('pointermove', (e) => {
    const d = charts.drag;
    if (d && d.id === e.pointerId && charts.geo) {
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (!d.on && d.touch && Math.abs(dy) >= DRAG && Math.abs(dy) > Math.abs(dx)) { dropDrag(ctx); return; }
      if (!d.on && Math.abs(dx) >= DRAG) { d.on = true; leave(ctx); }
      if (d.on) { dragTo(ctx, within(dayAt(e)), e); return; }
    }
    // Over the ribbons of who held office: who held each office at that moment.
    const row = ribbonAt(charts.geo, charts.geo ? yAt(e) : null), at = charts.geo ? dayAt(e) : null;
    if (row && at >= charts.model.domain[0] && at <= charts.model.domain[1]) { ribbonTip(ctx, at, row, e); return; }
    if (charts.geo) point(ctx, dayAt(e), e);
  });
  svg.addEventListener('pointerup', (e) => {
    const d = charts.drag;
    if (!d || d.id !== e.pointerId) return;
    const at = within(dayAt(e));
    dropDrag(ctx);
    if (!d.on) return; // a click: it pins, as the click that follows says
    const z = zoomRange(charts.model, d.at, at);
    if (z) setZoom(ctx, z);
  });
  svg.addEventListener('pointercancel', () => dropDrag(ctx));
  svg.addEventListener('pointerleave', () => { if (!charts.drag) leave(ctx); });
  svg.addEventListener('click', (e) => {
    if (charts.swallow) { charts.swallow = false; return; }
    if (!charts.geo || charts.model?.empty) return;
    const at = dayAt(e);
    // A click on a ribbon opens its segment's pop-up, and pins nothing.
    const row = ribbonAt(charts.geo, yAt(e));
    if (row) { const seg = segAt(charts.model.gov?.rows.find((r) => r.key === row.key), at); if (seg) openOffice(ctx, seg); return; }
    if (at >= charts.model.domain[0] && at <= charts.model.domain[1]) pinAt(ctx, at);
  });
  // A double-click shows all years, and lets the values pinned go.
  svg.addEventListener('dblclick', () => { if (!charts.model || charts.model.empty) return; charts.pinned = null; setZoom(ctx, { from: null, to: null, all: true }); });
  // From the keyboard: the first series' points; the place on screen of a moment, for the tooltip.
  const place = (at) => { const b = svg.getBoundingClientRect(), geo = charts.geo; return { clientX: b.left + (geo.x(at) / geo.width) * (b.width || geo.width), clientY: b.top + (b.height || geo.height) / 2 }; };
  const go = (at) => { charts.at = at; point(ctx, at, place(at)); };
  svg.addEventListener('focus', () => { if (charts.lead?.length && (svg.matches?.(':focus-visible') ?? true)) go(charts.at ?? charts.lead.at(-1)); });
  svg.addEventListener('blur', () => leave(ctx));
  svg.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && charts.drag) { dropDrag(ctx); return; }
    const xs = charts.lead ?? [], model = charts.model;
    if (!model || model.empty) return;
    const now = charts.at ?? xs.at(-1) ?? (model.domain[0] + model.domain[1]) / 2;
    // + (or =, the same key unshifted) halves the period on show around the keyboard's point, − doubles it, 0 shows all
    // years: each also where no point of a series is in view (a chart zoomed into CBO's band). With Ctrl, Cmd or Alt they
    // are the browser's own (its page zoom), and left to it.
    const plain = !(e.ctrlKey || e.metaKey || e.altKey), by = plain ? { '+': 0.5, '=': 0.5, '-': 2 }[e.key] : undefined;
    if (by) { e.preventDefault?.(); const z = zoomStep(model, now, by); if (z) setZoom(ctx, z); return; }
    if (plain && e.key === '0') { e.preventDefault?.(); setZoom(ctx, { from: null, to: null, all: true }); return; }
    if (!xs.length) return;
    const k = xs.reduce((best, x, i) => (Math.abs(x - now) < Math.abs(xs[best] - now) ? i : best), 0);
    // Page Up and Page Down: a year across time; in Year by year, whose axis is a year of months, a quarter; By president, a year of a term.
    const year = (dir) => { const want = now + dir * (model.x ? model.x.page ?? 3 : 365.25); return xs.reduce((best, x, i) => (Math.abs(x - want) < Math.abs(xs[best] - want) ? i : best), k); };
    const to = { ArrowLeft: Math.max(0, k - 1), ArrowRight: Math.min(xs.length - 1, k + 1), Home: 0, End: xs.length - 1, PageUp: year(-1), PageDown: year(1) }[e.key];
    if (to !== undefined) { e.preventDefault?.(); go(xs[to]); return; }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault?.(); pinAt(ctx, now); }
    if (e.key === 'Escape') leave(ctx);
  });
}
