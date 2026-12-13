// The Charts tab, drawn: web/charts-views.js says what is drawn and where; this puts it on the page (spec §8). The side
// panel of every series (from 1100 pixels; below, the same list in a sheet that "+ Data" opens), the chips of the series
// chosen, the presets, the toolbar (how the series are drawn, "Show amounts as", the years, CBO's projection, the table,
// the CSV and the link), the panels on one time axis, the tooltip of a moment, the values pinned by a click or Enter,
// the legend, the tags, the table, and what the tab says while nothing is chosen.
// index.html hands in everything it shares (`ctx`): the state and go(), the pop-up, the tooltip, the toast, the sources
// line, the data it has loaded, and its tag and words helpers. It calls drawCharts() from render(), only while the tab is
// shown, and wireCharts() once, for the controls that are in the page's own markup.

import { h, loadCatalog, loadSeriesPart, forgetSeriesPart, loadYear, fileOf } from './lib.js';
import { chartsModel, chartGeometry, chartSize, selectionOf, presetsOf, presetPatch, presetOn, partsFor, joinParts, toggle, tipAt, pointPart, tableOf, csvOf, csvName, yearOfDay, listOf, rowLine, seriesNote, MAX_SERIES } from './charts-views.js';
import { infoPair, infoFor, noteIds } from './info.js';
import { MODES, modeLabel } from './perspective.js';

const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}, ...kids) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) el.setAttribute(k, v); el.append(...kids.flat().filter((k) => k !== null && k !== undefined)); return el; };
const $ = (id) => document.getElementById(id);
/** From this width the list of series is a side panel beside the chart; below it, a sheet over the page (spec §8.1). */
export const PANEL_FROM = 1100;
/** What the side panel takes of the main column's width: its 300 pixels and the 24 between it and the chart. */
export const SIDE = 324;
const wideNow = () => document.documentElement.clientWidth >= PANEL_FROM;

/**
 * What the tab keeps between drawings (index.html keeps one, `ctx.store`): the catalog, each series' file (or that it is
 * loading, or could not be loaded), the model and geometry drawn, the moment pinned; and the side panel's list (made
 * again only when the catalog or the search changes: `listKey`), its rows by series, what is typed in its search, which
 * categories the reader has opened or closed, and whether the sheet of a phone is open.
 */
export const chartsStore = () => ({ catalog: null, catalogPath: undefined, files: new Map(), model: null, geo: null, pinned: null, at: null, lead: null, shade: null, cross: null, drawn: null, query: '', listKey: null, rows: new Map(), opened: new Map(), sheet: false });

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

/** The key of what the tab draws: the Charts part of the address and the size of the window. The page draws the tab again when it changes. */
export const chartsKey = (state) => JSON.stringify([state.s, state.t, state.show, state.from, state.to, state.cbo, state.tbl, state.notes, document.documentElement.clientWidth, globalThis.innerHeight]);

/**
 * Draws the tab for the page's state: the catalog first (the first time the tab is shown), then at once what can be drawn
 * (the frame and axes, and every series whose file is here), then each series as its file arrives. Only the newest
 * call draws (`stale()`). A series the catalog does not have is dropped and named (`ctx.dropped`); a transform the
 * series chosen do not allow falls back to As published.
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
  const state = ctx.state, sel = selectionOf(state, charts.catalog);
  for (const id of sel.dropped) ctx.dropped(id);
  if (state.s !== null && JSON.stringify(state.s) !== JSON.stringify(sel.slots)) state.s = sel.slots;
  if (state.t !== sel.t && state.t !== 'published') state.t = sel.t === 'published' ? 'published' : state.t;
  // Each chosen series' file: the parts the years asked for need, loaded once; a part that could not be loaded is asked for again on Retry.
  const pending = [];
  for (const c of sel.chosen) {
    const parts = partsFor(c.def, sel.from, sel.to), key = parts.map((p) => p.file).join('|');
    const had = charts.files.get(c.id);
    if (had?.key === key && (had.data || had.error || had.loading)) { if (had.loading) pending.push(had.loading); continue; }
    if (!parts.length) { charts.files.set(c.id, { key, data: null, error: null }); continue; }
    const loading = Promise.all(parts.map((p) => loadSeriesPart(p.file))).then((files) => { charts.files.set(c.id, { key, data: joinParts(files) }); }, (error) => { charts.files.set(c.id, { key, error, parts }); });
    charts.files.set(c.id, { key, loading });
    pending.push(loading);
  }
  paint(ctx);
  if (!pending.length) return;
  await Promise.all(pending);
  if (stale()) return;
  paint(ctx);
}

/** Draws everything from the files at hand. */
function paint(ctx) {
  const charts = ctx.store;
  const { index, P, Pr, H } = ctx.data(), state = ctx.state;
  const files = new Map([...charts.files].map(([id, f]) => [id, f.data ? { data: f.data } : f.error ? { error: f.error } : f.loading ? { loading: true } : {}]));
  const model = chartsModel({ catalog: charts.catalog, state, files, index, P, Pr, H });
  charts.model = model;
  const narrow = Math.max(340, document.documentElement.clientWidth) < 760;
  // From 1100 pixels the side panel takes 300 of them and a gap of 24 (the stylesheet's .ch-grid.with-panel).
  const size = chartSize(document.documentElement.clientWidth, globalThis.innerHeight ?? 900, model, { side: wideNow() ? SIDE : 0 });
  const geo = chartGeometry(model, size.width, size.height);
  charts.geo = geo;
  // The sources line: the publishers of what is drawn, and what a converted amount is converted with.
  for (const sr of model.series) {
    for (const c of sr.def.compilers?.length ? sr.def.compilers : [{ publisher_short: sr.def.publisher_short }]) ctx.use('charts', USE[c.publisher_short]);
    for (const from of sr.def.calc?.from ?? []) { const d = charts.catalog.series.find((x) => x.id === from); if (d) ctx.use('charts', USE[d.publisher_short]); }
    if (sr.converted) ctx.use('charts', CONVERTS[model.mode]);
    if (sr.projection) ctx.use('charts', 'cbo');
  }
  drawPanel(ctx, model);
  drawChips(ctx, model, narrow);
  drawPresets(ctx, model);
  drawToolbar(ctx, model, narrow);
  drawPlot(ctx, model, geo);
  drawReadout(ctx);
  // The legend; and where the series come from more than one category, the ⓘ that says lines moving together are not cause and effect.
  // (The ⓘ goes with the last entry, so a narrow screen never leaves it on a line of its own.)
  const [ti, tnote] = model.together ? infoPair({ topic: 'lines that move together', body: model.together, id: 'ch-together', open: ctx.state.notes === 'open' }) : [null, null];
  $('ch-legend').replaceChildren(...model.legend.map((l, k) => h('span', { class: 'lk' }, h('i', { class: 'line-key', style: `border-top-color:${l.color}` }), h('span', {}, `${l.title} · ${l.who}`, l.projection ? h('span', { class: 'proj' }, h('i', { class: 'line-key dashed', style: `border-top-color:${l.color}` }), l.projection) : null), k === model.legend.length - 1 ? ti : null)), ...(tnote ? [tnote] : []));
  const ids = noteIds('charts'), pairs = model.tags.map((t) => ctx.tagPair(t, ids()));
  $('ch-tags').replaceChildren(...pairs.map(([b]) => b), ...pairs.map(([, n]) => n));
  drawTable(ctx, model);
  drawEmpty(ctx, model);
  // With no series chosen there is nothing to draw or to act on: only the presets (#ch-empty). An SVG element has no
  // `hidden` property in a browser, so the attribute is set too.
  for (const id of ['ch-plot', 'ch-legend', 'ch-tags', 'ch-toolbar']) { const el = $(id); el.hidden = model.empty; if (model.empty) el.setAttribute('hidden', ''); else el.removeAttribute('hidden'); }
}

/** One chip a series: its colour, its short title, its publisher, and × to remove it; "Loading…" until its file arrives, and a way to ask again when it could not be loaded. */
function drawChips(ctx, model, narrow) {
  const charts = ctx.store;
  $('ch-chips').replaceChildren(...model.series.map((sr) => {
    const remove = () => { ctx.closeSheet(); ctx.go({ s: toggle(model.sel.slots, sr.id).slots }); };
    const retry = () => { const f = charts.files.get(sr.id); for (const p of f?.parts ?? []) forgetSeriesPart(p.file); charts.files.delete(sr.id); ctx.render(); };
    const words = sr.status === 'loading' ? `${sr.def.short} · Loading…` : sr.status === 'error' ? `Could not load ${sr.def.short}` : sr.def.short;
    return h('span', { class: `ch-chip${sr.status === 'loading' ? ' loading' : ''}`, 'data-series': sr.id },
      h('i', { class: 'sw', style: `background:${sr.color}` }), h('span', { class: 'nm', title: sr.def.title }, words),
      sr.status === 'error' ? h('button', { type: 'button', class: 'retry', onclick: retry }, 'Retry') : h('span', { class: 'pub' }, sr.def.publisher_short),
      h('button', { type: 'button', class: 'x', 'aria-label': `Remove ${sr.def.title}`, onclick: remove }, '×'));
  }));
  $('ch-chips').hidden = !model.series.length;
}

/**
 * The presets over the chart (spec §8.7): one chip each, of those whose series are all in the catalog, pressed while the
 * chart on show is that preset's. Choosing one is a step of its own in the browser's history, and sets everything the
 * preset names, the way amounts are shown included (the whole site's choice: a press is the reader's).
 */
function drawPresets(ctx, model) {
  const catalog = ctx.store.catalog, list = presetsOf(catalog), el = $('ch-presets');
  el.hidden = model.empty || !list.length;
  if (el.hidden) return el.replaceChildren();
  el.replaceChildren(h('span', { class: 'k', id: 'ch-presets-k' }, 'Presets'), h('div', { class: 'row', role: 'group', 'aria-labelledby': 'ch-presets-k' }, list.map((p) =>
    h('button', { type: 'button', class: 'pill', 'data-preset': p.id, 'aria-pressed': String(presetOn(p, ctx.state, catalog)), title: p.info, onclick: () => { ctx.closeSheet(); ctx.go(presetPatch(p, catalog), { push: true }); } }, p.title))));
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
 * (pressed, the swatch filled with the series' colour) and counts them in "+ Data (n)" and the sheet's "Data · n of 4".
 */
function drawPanel(ctx, model) {
  const charts = ctx.store;
  const key = `${charts.catalogPath}|${charts.query}`;
  if (charts.listKey !== key) buildList(ctx, model);
  for (const [id, row] of charts.rows) {
    const c = model.sel.chosen.find((x) => x.id === id);
    row.button.setAttribute('aria-pressed', String(Boolean(c)));
    row.sw.setAttribute('style', c ? `background:${c.color};border-color:${c.color}` : '');
    // A series chosen since the list was last marked (by a preset, an address, a chip) has its category opened, so its row is in view.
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
 * Where the list is: beside the chart from 1100 pixels; below that, hidden until "+ Data" opens it as a sheet over the page,
 * a dialog that keeps the focus until Done or Escape closes it.
 */
function placePanel(ctx) {
  const charts = ctx.store, wide = wideNow(), panel = $('ch-panel');
  if (wide) charts.sheet = false;
  const sheet = !wide && charts.sheet;
  panel.hidden = !(wide || sheet);
  $('ch-grid').classList.toggle('with-panel', wide);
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
 * inside it, and in each a row a series: a button with its swatch, its short title, its newest value and period and its
 * publisher (and where it stops, when it stops early), then its ⓘ, whose note opens under the row (spec §8.8). A category
 * is open while it holds a series chosen, or while a search finds something in it, or as the reader last left it.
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
    const line = rowLine(d, catalog);
    const sw = h('i', { class: 'sw' });
    const button = h('button', { type: 'button', class: 'ch-row', 'data-series': d.id, 'aria-pressed': 'false', title: d.title, onclick: () => pick(ctx, d.id) },
      sw, h('span', { class: 'nm' }, d.short),
      h('span', { class: 'ln' }, line.value, line.value && line.period ? ' · ' : null, line.period ? h('span', { class: 'p' }, line.period) : null, ' ', h('span', { class: 'pub' }, line.publisher), line.late ? h('span', { class: 'late' }, ` to ${line.late}`) : null));
    const [i, note] = infoPair({ topic: d.title, body: seriesNote(d).map((parts) => h('span', { class: 'line' }, ...parts)), id: ids(), open: notes });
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

/** The words of the toolbar's own buttons, wide and on a phone. */
const WORDS = {
  ct: { published: ['As published', 'As published'], index: ['Index = 100', 'Index'], yoy: ['Change from a year earlier', 'Change'] },
  span: { 10: ['10 yrs', '10y'], 25: ['25 yrs', '25y'], 1940: ['Since 1940', '1940'], all: ['All', 'All'] },
};
/** The years each span button asks for: the last 10 or 25 years up to the newest data, since 1940, or all of it. */
function spanOf(model, key) {
  const last = Math.max(...model.series.map((sr) => sr.points.filter((p) => p.value !== null).at(-1)?.place.x ?? -Infinity), -Infinity);
  const end = Number.isFinite(last) ? yearOfDay(last) : yearOfDay(model.domain[1] - 1);
  if (key === 'all') return { from: null, to: null };
  if (key === '1940') return { from: '1940', to: null };
  return { from: String(end - Number(key) + 1), to: null };
}

/** The toolbar: each control as the state has it, with what cannot be pressed and why behind its ⓘ. */
function drawToolbar(ctx, model, narrow) {
  const state = ctx.state, open = state.notes === 'open';
  document.querySelectorAll('[data-ct]').forEach((b) => {
    const t = b.dataset.ct;
    b.replaceChildren(WORDS.ct[t][narrow ? 1 : 0]);
    b.setAttribute('aria-label', WORDS.ct[t][0]);
    b.setAttribute('aria-pressed', String(model.t === t));
    b.disabled = !model.sel.offers[t].on;
  });
  const why = ['index', 'yoy'].map((t) => model.sel.offers[t].why).filter(Boolean);
  infoFor($('ch-ct-note'), { topic: 'how the series are drawn', button: $('ch-ct-i'), open });
  fillNote($('ch-ct-note'), `As published draws each value as its publisher gives it. Index = 100 divides each series by its first value in the first year every series has one, times 100. Change from a year earlier compares each value with the same month, quarter or year a year before. Both are calculated by OpenGov.${why.length ? ` ${why.join(' ')}` : ''}`);
  // "Show amounts as": the site's one choice, pressable only while the series are drawn as published.
  const on = ctx.persp().on;
  $('ch-show').replaceChildren(...MODES.map((m) => {
    const [wide, short, full] = modeLabel(m, ctx.data().P), can = model.t === 'published' && Boolean(on[m]);
    return h('button', { type: 'button', 'data-chshow': m, 'aria-pressed': String(state.show === m), 'aria-label': full, disabled: !can, onclick: () => { if (!can || state.show === m) return; ctx.closeSheet(); ctx.go({ show: m }); } }, narrow ? short : wide);
  }));
  infoFor($('ch-show-note'), { topic: 'how amounts are shown here', button: $('ch-show-i'), open });
  const converts = model.series.filter((sr) => sr.def.converts?.length).map((sr) => sr.def.short);
  fillNote($('ch-show-note'), model.t !== 'published'
    ? 'Index = 100 and the change from a year earlier are worked out from the published amounts, so this switch does not change them.'
    : `This switch is the one choice of the whole site for how amounts are shown. Here it converts only OpenGov's fiscal-year budget amounts and the debt's year-end balances${converts.length ? ` (${converts.join(', ')})` : ''}; any other series is drawn as published, and its tag says so.`);
  // The years: a span, or a first and last year of the series' own.
  document.querySelectorAll('[data-span]').forEach((b) => {
    const key = b.dataset.span, want = spanOf(model, key);
    b.replaceChildren(WORDS.span[key][narrow ? 1 : 0]);
    b.setAttribute('aria-label', WORDS.span[key][0]);
    b.setAttribute('aria-pressed', String((state.from ?? null) === want.from && (state.to ?? null) === want.to));
    b.disabled = model.empty;
  });
  // Every year the series chosen reach, CBO's included; the years drawn are those selected.
  const first = yearOfDay(model.span[0]), last = yearOfDay(model.span[1] - 1);
  const years = last >= first ? Array.from({ length: last - first + 1 }, (_, i) => first + i) : [];
  for (const [id, pick] of [['ch-from', yearOfDay(model.domain[0])], ['ch-to', yearOfDay(model.domain[1] - 1)]]) {
    const el = $(id);
    el.replaceChildren(...years.map((y) => h('option', { value: String(y) }, String(y))));
    el.value = String(pick);
    el.disabled = model.empty;
  }
  $('ch-cbo-box').hidden = !model.sel.projected;
  $('ch-cbo').checked = model.sel.cbo;
  $('ch-cbo-words').replaceChildren(narrow ? 'CBO' : 'CBO projection');
  $('ch-table-toggle').setAttribute('aria-pressed', String(model.sel.tbl));
  for (const [id, wide, short] of [['ch-table-toggle', 'Table', 'Table'], ['ch-csv', 'Download CSV', 'CSV'], ['ch-link', 'Copy link', 'Link']]) { $(id).replaceChildren(narrow ? short : wide); $(id).setAttribute('aria-label', wide); }
  $('ch-csv').disabled = model.empty;
}
/** A note already on the page, given new words: its × stays at its end. */
const fillNote = (el, ...kids) => el.replaceChildren(...kids, ...(el.closer ? [el.closer] : []));

/** The panels: gridlines and amounts up each side, its unit at its top left, the band of CBO's projection, the changes of source, the lines, the labels at their ends, and the years along the bottom. */
function drawPlot(ctx, model, geo) {
  const charts = ctx.store;
  const svg = $('ch-plot');
  svg.setAttribute('viewBox', `0 0 ${geo.width} ${geo.height}`);
  svg.setAttribute('height', geo.height);
  svg.setAttribute('aria-label', model.series.length ? `${model.series.map((sr) => sr.def.title).join(', ')}: the left and right arrow keys move from point to point, Page Up and Page Down a year, and Enter pins the values` : 'No series is chosen');
  const kids = [];
  for (const [i, pn] of geo.panels.entries()) {
    const f = pn.frame;
    if (pn.band) kids.push(s('rect', { class: 'band', x: pn.band.x, y: f.top, width: Math.max(0, pn.band.right - pn.band.x), height: f.bottom - f.top, fill: 'var(--line)' }));
    // Zero (and 100 on an index) heavier than the other lines across.
    for (const t of pn.ticks) { const mark = (t.value === 0 && (pn.zero !== null || f.bottom - t.y > 1)) || (pn.hundred !== null && t.value === 100); kids.push(s('line', { class: mark ? 'grid zero' : 'grid', x1: f.left, x2: f.right, y1: t.y, y2: t.y, stroke: mark ? 'var(--faint)' : 'var(--line)', 'stroke-width': mark ? 1.5 : 1 }), s('text', { class: 'tick', x: f.left - 6, y: t.y + 4, 'text-anchor': 'end' }, t.text)); }
    if (pn.zero !== null && !pn.ticks.some((t) => t.value === 0)) kids.push(s('line', { class: 'zero', x1: f.left, x2: f.right, y1: pn.zero, y2: pn.zero, stroke: 'var(--faint)', 'stroke-width': 1.5 }));
    if (pn.hundred !== null && !pn.ticks.some((t) => t.value === 100)) kids.push(s('line', { class: 'hundred', x1: f.left, x2: f.right, y1: pn.hundred, y2: pn.hundred, stroke: 'var(--faint)', 'stroke-width': 1.5 }));
  }
  for (const sm of geo.panels.flatMap((pn) => pn.seams)) kids.push(s('line', { class: 'seam', x1: sm.x, x2: sm.x, y1: sm.top, y2: sm.bottom, stroke: 'var(--faint)', 'stroke-width': 1 }), sm.left ? s('text', { class: 'seam', x: sm.x - 5, y: sm.y, 'text-anchor': 'end' }, sm.left) : null, sm.right ? s('text', { class: 'seam', x: sm.x + 5, y: sm.y, 'text-anchor': 'start' }, sm.right) : null);
  for (const pn of geo.panels) {
    for (const l of pn.lines) {
      if (l.dot) kids.push(s('circle', { class: 'dot', cx: l.dot.x, cy: l.dot.y, r: 2.5, fill: l.color, 'data-series': l.id }));
      else if (l.d) kids.push(s('path', { class: `line${l.dashed ? ' projected' : ''}`, d: l.d, fill: 'none', stroke: l.color, 'stroke-width': 2.25, 'stroke-linejoin': 'round', 'stroke-dasharray': l.dashed ? '6 5' : null, 'stroke-opacity': l.dashed ? 0.75 : null, 'data-series': l.id }));
    }
    for (const ln of pn.label.lines) kids.push(s('text', { class: 'unit', x: pn.label.x, y: ln.y }, ln.text));
    for (const lb of pn.labels) kids.push(lb.swatch ? s('line', { class: 'key', x1: lb.swatch.x1, x2: lb.swatch.x2, y1: lb.y - 4, y2: lb.y - 4, stroke: lb.color, 'stroke-width': 2.5 }) : null, s('text', { class: 'end', x: lb.x, y: lb.y, fill: lb.color }, lb.words));
  }
  const last = geo.panels.at(-1)?.frame;
  if (last) for (const t of geo.xticks) kids.push(s('line', { class: 'xtick', x1: t.x, x2: t.x, y1: last.bottom, y2: last.bottom + 4, stroke: 'var(--faint)', 'stroke-width': 1 }), s('text', { class: 'year', x: t.x, y: last.bottom + 18, 'text-anchor': 'middle' }, t.text));
  // What follows the pointer: the period of the lead flow shaded, and a hairline, in each panel's own frame, so neither
  // crosses the rows of words between the panels or the labels at the ends of the lines.
  const frames = geo.panels.map((pn) => pn.frame);
  charts.shade = frames.map((f) => s('rect', { class: 'shade', x: 0, y: f.top, width: 0, height: Math.max(0, f.bottom - f.top), fill: 'var(--fg)', 'fill-opacity': 0.06, visibility: 'hidden' }));
  charts.cross = frames.map((f) => s('line', { class: 'cross', x1: 0, x2: 0, y1: f.top, y2: f.bottom, stroke: 'var(--muted)', 'stroke-width': 1, visibility: 'hidden' }));
  const pinned = charts.pinned !== null && charts.pinned >= model.domain[0] && charts.pinned <= model.domain[1];
  charts.pin = pinned ? frames.map((f) => s('line', { class: 'pinned', x1: geo.x(charts.pinned), x2: geo.x(charts.pinned), y1: f.top, y2: f.bottom, stroke: 'var(--fg)', 'stroke-width': 1.5, 'stroke-dasharray': '3 4' })) : [];
  svg.replaceChildren(...[...charts.shade, ...kids, ...charts.pin, ...charts.cross].filter(Boolean));
  // The lead series' points, for the keyboard: the first chosen series with points drawn.
  const lead = model.series.find((sr) => sr.points.some((p) => p.inRange && p.value !== null));
  charts.lead = lead ? lead.points.filter((p) => p.inRange && p.value !== null).map((p) => p.place.x) : [];
  // A slider over the days the chart spans: its value, the day the keyboard is on (its words say what is there).
  svg.setAttribute('aria-valuemin', String(Math.round(model.domain[0])));
  svg.setAttribute('aria-valuemax', String(Math.round(model.domain[1])));
  describe(model, inside(model, charts.at ?? charts.lead.at(-1) ?? model.domain[1]));
}
/** The slider's value, a day, and its words: each series' own point at that day, as the tooltip gives it. */
function describe(model, at) {
  const svg = $('ch-plot'), tp = tipAt(model, at);
  svg.setAttribute('aria-valuenow', String(Math.round(at)));
  svg.setAttribute('aria-valuetext', [tp.title, ...tp.rows.map((r) => `${r.short} ${r.text}${r.period ? `, ${r.period}` : ''}`)].join('. '));
}
/** A day kept within the days the chart spans. */
const inside = (model, at) => Math.min(model.domain[1], Math.max(model.domain[0], at));

/** The tooltip and hairline at a moment (`at`, a day): every series' own point there, each with its own period. Outside the plot (in its margins, where the labels are), nothing. */
function point(ctx, at, e) {
  const charts = ctx.store;
  const model = charts.model, geo = charts.geo;
  if (!model || !geo || model.empty) return;
  if (!(at >= model.domain[0] && at <= model.domain[1])) return leave(ctx);
  charts.at = at;
  const tp = tipAt(model, at), x = geo.x(at);
  for (const c of charts.cross) { c.setAttribute('x1', x); c.setAttribute('x2', x); c.setAttribute('visibility', 'visible'); }
  for (const r of charts.shade) {
    if (tp.shade) { r.setAttribute('x', geo.x(tp.shade.x0)); r.setAttribute('width', Math.max(0, geo.x(tp.shade.x1) - geo.x(tp.shade.x0))); r.setAttribute('visibility', 'visible'); } else r.setAttribute('visibility', 'hidden');
  }
  ctx.tipShow(e, [h('div', { class: 'tt' }, tp.title), ...tp.rows.map((r) => h('div', { class: 'tr' }, h('i', { class: 'sw', style: `background:${r.color}` }), `${r.short} · ${r.text}${r.period ? ` · ${r.period}` : ''} · `, h('span', { class: 'pub' }, r.publisher)))]);
  describe(model, at);
}
function leave(ctx) {
  const charts = ctx.store;
  charts.at = null;
  for (const el of [...(charts.cross ?? []), ...(charts.shade ?? [])]) el.setAttribute('visibility', 'hidden');
  ctx.hideTip();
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
  if (at === null || !model || model.empty || at < model.domain[0] || at > model.domain[1]) { el.hidden = true; el.replaceChildren(); return; }
  const { H } = ctx.data(), tp = tipAt(model, at);
  el.hidden = false;
  el.replaceChildren(
    h('div', { class: 'rh' }, h('b', {}, tp.title), h('button', { type: 'button', class: 'x', 'aria-label': 'Unpin these values', onclick: () => { charts.pinned = null; paint(ctx); } }, '×')),
    ...tp.rows.map((r) => {
      const part = r.k >= 0 ? pointPart(model, r.id, r.k, { H, projection: r.projection }) : null;
      return h('div', { class: 'rr' }, h('i', { class: 'sw', style: `background:${r.color}` }), h('span', { class: 'nm' }, r.short), part ? amount(ctx, part) : h('span', {}, '—'), r.period ? h('span', { class: 'per' }, r.period) : null, h('span', { class: 'pub' }, r.publisher));
    }));
}

/** The table under the chart, when asked for: a row a period, newest first, at most 500, then the CSV for all of them. */
function drawTable(ctx, model) {
  const el = $('ch-table');
  el.hidden = !model.sel.tbl || model.empty;
  if (el.hidden) return el.replaceChildren();
  const t = tableOf(model);
  el.replaceChildren(...[
    h('table', {}, h('caption', { class: 'sr-only' }, `${model.series.map((sr) => sr.def.title).join(', ')}, by period, newest first`),
      h('thead', {}, h('tr', {}, t.head.map((x, i) => h('th', { scope: 'col', class: i ? 'n' : null }, x)))),
      h('tbody', {}, t.rows.map((r) => h('tr', {}, h('th', { scope: 'row' }, r.period), r.cells.map((c) => h('td', { class: 'n' }, c)))))),
    t.more ? h('p', { class: 'say' }, `${t.more.toLocaleString('en-US')} older rows are in the CSV.`) : null,
    h('button', { type: 'button', class: 'pill', onclick: () => download(ctx) }, 'Download CSV for all')].filter(Boolean));
}

/** The tab with no series chosen: what to do, and the presets (each opens its chart, a step in the history). */
function drawEmpty(ctx, model) {
  const charts = ctx.store;
  const el = $('ch-empty');
  el.hidden = !model.empty;
  if (!model.empty) return el.replaceChildren();
  const ids = noteIds('charts-empty'), open = ctx.state.notes === 'open';
  // The list is the side panel, or on a narrower screen the sheet "+ Data" opens, just above.
  el.replaceChildren(h('p', { class: 'say' }, `Pick up to ${MAX_SERIES} series from the list, or start from one of these:`),
    h('div', { class: 'ch-cards' }, presetsOf(charts.catalog).map((p) => {
      const [i, note] = infoPair({ topic: p.title, body: p.info, id: ids(), open });
      return h('div', { class: 'ch-card' }, h('button', { type: 'button', class: 'pill', onclick: () => { ctx.closeSheet(); ctx.go(presetPatch(p, charts.catalog), { push: true }); } }, p.title), i, note);
    })));
}

/** The CSV of what is drawn, made in the browser and saved as opengov-chart-{ids}-{from}-{to}.csv. */
function download(ctx) {
  const charts = ctx.store;
  const model = charts.model;
  if (!model || model.empty) return;
  const blob = new Blob([csvOf(model)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: csvName(model), hidden: true });
  document.body.append(a);
  a.click?.();
  a.remove?.();
  setTimeout(() => URL.revokeObjectURL?.(url), 1000);
}
/** The address of this chart copied; where the clipboard cannot be used, the address in a box, selected, to copy by hand. */
function copyLink(ctx) {
  const href = globalThis.location?.href ?? '';
  const fallback = () => {
    const box = h('input', { type: 'text', class: 'ch-linkbox', readonly: true, value: href, 'aria-label': 'The address of this chart' });
    $('ch-linkbox').replaceChildren(box);
    $('ch-linkbox').hidden = false;
    box.focus?.(); box.select?.();
    ctx.toast('The link is selected in the box under the buttons.');
  };
  const clip = globalThis.navigator?.clipboard;
  if (!clip?.writeText) return fallback();
  return clip.writeText(href).then(() => { $('ch-linkbox').hidden = true; ctx.toast('Link copied'); }, fallback);
}

/**
 * Wires the controls in the page's own markup, once: how the series are drawn, the spans and years, CBO's projection,
 * the table, the CSV and the link; and the chart itself, to the pointer and the keyboard (← and → from point to point
 * of the first series, Page Up and Page Down a year, Home and End, Enter pins).
 */
export function wireCharts(ctx) {
  const charts = ctx.store;
  document.querySelectorAll('[data-ct]').forEach((b) => b.addEventListener('click', () => { if (b.disabled) return; ctx.closeSheet(); ctx.go({ t: b.dataset.ct === 'published' ? 'published' : b.dataset.ct }); }));
  document.querySelectorAll('[data-span]').forEach((b) => b.addEventListener('click', () => { if (!charts.model || b.disabled) return; ctx.closeSheet(); ctx.go(spanOf(charts.model, b.dataset.span)); }));
  $('ch-from').addEventListener('change', (e) => { const y = String(e.target.value); const to = ctx.state.to; ctx.go({ from: y, ...(to && Number(to) < Number(y) ? { to: y } : {}) }); });
  $('ch-to').addEventListener('change', (e) => { const y = String(e.target.value); const from = ctx.state.from; ctx.go({ to: y, ...(from && Number(from) > Number(y) ? { from: y } : {}) }); });
  $('ch-cbo').addEventListener('change', (e) => ctx.go({ cbo: e.target.checked ? '1' : '0' }));
  $('ch-table-toggle').addEventListener('click', () => ctx.go({ tbl: ctx.state.tbl === '1' ? null : '1' }));
  $('ch-csv').addEventListener('click', () => download(ctx));
  $('ch-link').addEventListener('click', () => copyLink(ctx));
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
  svg.addEventListener('pointermove', (e) => { if (charts.geo) point(ctx, dayAt(e), e); });
  svg.addEventListener('pointerleave', () => leave(ctx));
  svg.addEventListener('click', (e) => { if (!charts.geo || charts.model?.empty) return; const at = dayAt(e); if (at >= charts.model.domain[0] && at <= charts.model.domain[1]) pinAt(ctx, at); });
  // From the keyboard: the first series' points; the place on screen of a moment, for the tooltip.
  const place = (at) => { const b = svg.getBoundingClientRect(), geo = charts.geo; return { clientX: b.left + (geo.x(at) / geo.width) * (b.width || geo.width), clientY: b.top + (b.height || geo.height) / 2 }; };
  const go = (at) => { charts.at = at; point(ctx, at, place(at)); };
  svg.addEventListener('focus', () => { if (charts.lead?.length && (svg.matches?.(':focus-visible') ?? true)) go(charts.at ?? charts.lead.at(-1)); });
  svg.addEventListener('blur', () => leave(ctx));
  svg.addEventListener('keydown', (e) => {
    const xs = charts.lead ?? [];
    if (!xs.length) return;
    const now = charts.at ?? xs.at(-1);
    const k = xs.reduce((best, x, i) => (Math.abs(x - now) < Math.abs(xs[best] - now) ? i : best), 0);
    const year = (dir) => { const want = now + dir * 365.25; return xs.reduce((best, x, i) => (Math.abs(x - want) < Math.abs(xs[best] - want) ? i : best), k); };
    const to = { ArrowLeft: Math.max(0, k - 1), ArrowRight: Math.min(xs.length - 1, k + 1), Home: 0, End: xs.length - 1, PageUp: year(-1), PageDown: year(1) }[e.key];
    if (to !== undefined) { e.preventDefault?.(); go(xs[to]); return; }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault?.(); pinAt(ctx, now); }
    if (e.key === 'Escape') leave(ctx);
  });
}
