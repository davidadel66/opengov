// The Charts tab, without drawing: which series are chosen and in which colour, where each point of each series sits in
// time, what is drawn in the way amounts are shown (as published, converted with perspective.json, as an index or as the
// change from a year earlier), which panels the series share (never two units on one axis), CBO's projection after the
// newest finished year, the tags, the tooltip of a moment, the pop-up of a point, the table and the CSV. The catalog and
// the series files are data/export/charts/ (src/charts.mjs builds them).
// Pure, like web/views.js: test/site-charts.test.mjs runs it on a made-up catalog and on the real one. web/charts-page.js
// draws what it returns.

import { h, money, exact, gdpShare, perHead, people, day, month } from './lib.js';
import { C, link, saved, sourceOf, tagOf } from './views.js';
import { convert } from './perspective.js';
import { ombSrc } from './history-views.js';
import { seriesTail, lastFinished, vintageOf, projectedWords, NOT_CONVERTED, projectionTag, noProjectionTag } from './outlook-views.js';
import { axisMoney } from './trust-views.js';
import { MAX_SERIES, periodBounds, zoomKey } from './route.js';
import { textWidth, niceStep, timeFrame, dateTicks, stepPath, path as linePath, segments, spread, logRange, logTicks } from './chart-draw.js';
// 12-month totals are worked out beside Year by year's running totals (web/charts-by.js imports this module back: neither
// uses the other's bindings until a function is called, so the two load in either order).
import { twelveMonth, twelveSheet, monthsAfter } from './charts-by.js';
// Who held office (spec §4.4): the ribbons over the first panel, their words and tags (pure). Its By president view
// (spec §4.5) imports this module back: neither uses the other's bindings until a function is called.
import { govOf, officeTags, segWords, ribbonBlock, RIBBON, ROWS } from './charts-terms.js';

export { MAX_SERIES };
/** Up to how many panels the chosen series are drawn in: one an axis, and at most one a series. */
export const MAX_PANELS = 4;
/** The colour of each slot, in the order the series were chosen. A series keeps its colour while it stays chosen. */
export const SLOTS = [C.blue, C.amber, C.teal, C.violet];
/** What the page says when a fifth series is asked for. */
export const FIFTH = `Up to ${MAX_SERIES} at once. Remove one first.`;
/** The note of the ⓘ a chart gets when its series come from more than one category (spec §8.7). */
export const TOGETHER = 'Lines that move together do not show that one causes the other.';

// ---- Periods ---------------------------------------------------------------------------------------------------------

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// `periodBounds(key)`, a period's first and last day, is web/route.js's: the address checks a zoom's period with it.
export { periodBounds };
/** A day as a number: days since 1 January 1970, so that one day is one unit across a chart. */
export const dayOf = (date) => { const [y, m, d] = date.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
/** A day number back as 'YYYY-MM-DD'. */
export const isoOf = (n) => new Date(Math.floor(n) * 864e5).toISOString().slice(0, 10);
/** The calendar year a day number falls in. */
export const yearOfDay = (n) => new Date(Math.floor(n) * 864e5).getUTCFullYear();

/** A period as a tooltip names it: "FY2026", "2025", "2026 Q3", "Nov 2026", "Dec 11, 2026". */
export function periodWords(key) {
  const k = String(key);
  let m;
  if ((m = /^FY(\d{4})$/.exec(k))) return `FY${m[1]}`;
  if ((m = /^(\d{4})-Q([1-4])$/.exec(k))) return `${m[1]} Q${m[2]}`;
  if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(k))) return `${MON[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}`;
  if ((m = /^(\d{4})-(\d{2})$/.exec(k))) return `${MON[Number(m[2]) - 1]} ${m[1]}`;
  return k;
}
/** A period in full, for the chip of a pop-up: "Fiscal year 2026 (Oct 2025 to Sep 2026)", "November 2026", "December 11, 2026". */
export function periodChip(key) {
  const b = periodBounds(key);
  if (!b) return String(key);
  if (/^FY/.test(key)) return `Fiscal year ${key.slice(2)} (${month(b.start, true)} to ${month(b.end, true)})`;
  if (/-Q/.test(key)) return `${periodWords(key)} (${month(b.start, true)} to ${month(b.end, true)})`;
  if (/^\d{4}-\d{2}$/.test(key)) return month(b.start);
  if (/^\d{4}-\d{2}-\d{2}$/.test(key)) return day(key);
  return String(key);
}

/**
 * Where a point of a series sits across the chart, in days, by the catalog's `kind` (spec §8.4): a flow is a step across
 * its period (`step`, from x0 to x1, the day after the period); a value dated a day sits on that day; a stock keyed by a
 * period (a month-end level BLS keys by its month) sits on the period's last day; an average, rate, index or count
 * keyed by a period sits at the middle of it. `b0` and `b1` are the period's own bounds (the day after its end), which
 * say which point a moment belongs to.
 */
export function placeOf(def, key) {
  const b = periodBounds(key);
  if (!b) return null;
  const b0 = dayOf(b.start), b1 = dayOf(b.end) + 1;
  if (/^\d{4}-\d{2}-\d{2}$/.test(key)) return { x0: b0, x1: b0, x: b0, step: false, b0, b1, date: true };
  if (def.kind === 'flow') return { x0: b0, x1: b1, x: (b0 + b1) / 2, step: true, b0, b1, date: false };
  if (def.kind === 'stock') return { x0: b1 - 1, x1: b1 - 1, x: b1 - 1, step: false, b0, b1, date: false };
  return { x0: (b0 + b1) / 2, x1: (b0 + b1) / 2, x: (b0 + b1) / 2, step: false, b0, b1, date: false };
}
/** Where CBO's projection of a fiscal year sits for a series of `def`'s kind: a step across the year for a flow, its last day for a balance. */
const placeOfYear = (def, fy) => (def.kind === 'flow' ? placeOf(def, `FY${fy}`) : placeOf({ kind: 'stock' }, `FY${fy}`));

// ---- The catalog and the series chosen ----------------------------------------------------------------------------

/** The catalog's series by id. */
export const defsOf = (catalog) => new Map((catalog?.series ?? []).map((s) => [s.id, s]));
/**
 * The chart the tab opens on when the address names no series (spec §3.5): the catalog's `default`, else (an export
 * written before it had one) its first preset whose series are all listed, else null. Returns { s, cbo }: its series in
 * slot order, and CBO's projection as the address writes it, null where it is what the series give by default (drawn
 * where one of them has a projection). Nothing else: the way amounts are shown and the years stay the reader's.
 */
export function defaultChart(catalog) {
  const defs = defsOf(catalog);
  const ok = (d) => Array.isArray(d?.series) && d.series.length > 0 && d.series.length <= MAX_SERIES && d.series.every((id) => defs.has(id));
  const d = [catalog?.default, ...(catalog?.presets ?? [])].find(ok);
  if (!d) return null;
  const projected = d.series.some((id) => defs.get(id).projection);
  return { s: [...d.series], cbo: Boolean(d.cbo) === projected ? null : (d.cbo ? '1' : '0') };
}

// ---- The list of every series (the side panel, or the sheet on a phone) -------------------------------------------

/** The words a search looks in: a series' title, short name, publisher (in full and short), code and FRED id. */
const searchWords = (d) => [d.title, d.short, d.publisher, d.publisher_short, d.code, d.fred_id].filter(Boolean).join(' ').toLowerCase();
/** Whether a series is one a search asks for: every word typed is somewhere in its words, in any case. An empty search lists every series. */
export function matches(def, query) {
  const want = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const words = searchWords(def);
  return want.every((w) => words.includes(w));
}
/**
 * The list of the side panel: the catalog's categories in its order, each with the series a search finds in it (those in
 * no group first, then each group, nested, in the catalog's order) and how many there are. A category or group with none
 * is left out; a series of a category the catalog does not name comes last, under its own key, so none is ever unlisted.
 */
export function listOf(catalog, query = '') {
  const found = (catalog?.series ?? []).filter((d) => matches(d, query));
  const cats = [...(catalog?.categories ?? [])];
  for (const key of unique(found.map((d) => d.category))) if (!cats.some((c) => c.key === key)) cats.push({ key, label: String(key), info: null, groups: [] });
  return cats.map((c) => {
    const of = found.filter((d) => d.category === c.key);
    const groups = (c.groups ?? []).map((g) => ({ key: g.key, label: g.label, series: of.filter((d) => d.group === g.key) })).filter((g) => g.series.length);
    const grouped = new Set(groups.map((g) => g.key));
    return { key: c.key, label: c.label, info: c.info ?? null, count: of.length, series: of.filter((d) => !grouped.has(d.group)), groups };
  }).filter((c) => c.count);
}
/**
 * How far behind the rest of the data a series may end before its row says where it stops ("to Sep 2026"), in days from
 * the end of its last period to the day the data last changed: about a publisher's usual delay, and some.
 */
const LATE_AFTER = { day: 14, week: 21, month: 100, quarter: 200, year: 550, fiscal_year: 400 };
/** The month a late series stops ("Sep 2026"), or null when it is as recent as its publisher's usual delay allows. */
export function lateOf(def, catalog) {
  const at = String(catalog?.data_changed_at ?? '').slice(0, 10), b = periodBounds(def.last);
  if (!b || !/^\d{4}-\d{2}-\d{2}$/.test(at)) return null;
  return dayOf(at) - dayOf(b.end) > (LATE_AFTER[def.frequency] ?? LATE_AFTER.fiscal_year) ? month(b.end, true) : null;
}
/** A series' newest value with its unit, the period of it, its publisher, and, for a series that stops early, where it stops: the first line of its ⓘ (`seriesNote`). */
export function rowLine(def, catalog) {
  const l = def.latest;
  return { value: l && l.value !== null && l.value !== undefined ? valueText(unitOf(def, 'published', 'dollars'), l.value, l.text) : null, period: l?.period ? periodWords(l.period) : null, publisher: def.publisher_short, late: lateOf(def, catalog) };
}

const FREQUENCY = { fiscal_year: 'each fiscal year', year: 'each year', quarter: 'quarterly', month: 'monthly', week: 'weekly', day: 'each business day' };
const CALENDAR = { year: 'calendar years', quarter: 'calendar quarters', month: 'calendar months', week: 'weeks', day: 'days' };
/**
 * The words behind a series' ⓘ (spec §8.8, and §3.3 of the navigation spec), a line each: its newest value, period and
 * publisher, and where it stops when it stops early (`rowLine`: the row itself gives only the title); what it is; who
 * publishes it (program and code), how often, its adjustment, calendar or fiscal periods, and how it is revised; its FRED
 * id, as a link only, and whose numbers OpenGov takes; its facts; what it is not the same as; and why a reader might want it.
 */
export function seriesNote(def, catalog = null) {
  const i = def.info ?? {}, l = rowLine(def, catalog), newest = [l.value, l.period].filter(Boolean);
  // A fiscal year's frequency and its periods are one: over the year for an amount, at its end for a balance.
  const often = def.frequency === 'fiscal_year' ? (def.kind === 'flow' ? 'each fiscal year (October to September from 1977)' : 'at the end of each fiscal year') : FREQUENCY[def.frequency] ?? def.frequency;
  return [
    newest.length ? [`Newest: ${[...newest, l.publisher].join(' · ')}${l.late ? ` · stops at ${l.late}` : ''}`] : null,
    i.what ? [i.what] : null,
    [[[def.publisher, def.program, def.code].filter(Boolean).join(', '), often, def.unit?.adjustment ?? null, CALENDAR[def.frequency] ?? null].filter(Boolean).join(' · ')],
    // How it is revised, a sentence of the catalog's, on a line of its own (S9: joined to the line above with " · ", it ran
    // on as one sentence of 30 words or more).
    def.revision?.words ? [def.revision.words] : null,
    def.fred_id ? [link(`https://fred.stlouisfed.org/series/${encodeURIComponent(def.fred_id)}`, `Also on FRED as ${def.fred_id} ↗`), `. OpenGov takes the numbers from ${unique((def.compilers?.length ? def.compilers : [def]).map((c) => c.publisher_short)).join(' and ')}.`] : null,
    ...(i.facts ?? []).map((x) => [x]),
    // (The other series named in a sentence of its own, so the catalog's words about it are not lengthened by it.)
    ...(i.not_the_same_as ?? []).map((n) => [`Not the same as ${n.title}. ${n.words}`]),
    i.why ? [`Why: ${i.why}`] : null,
  ].filter(Boolean);
}

/**
 * The slots of the address's `s`: an id or null (an empty slot) each, at most MAX_SERIES, the same id once, and no empty
 * slot at the end. An empty slot keeps the colour of the series after it when one before it is removed.
 */
export function slotsOf(s) {
  const out = [], seen = new Set();
  for (const id of (s ?? []).slice(0, MAX_SERIES)) { const kept = id && !seen.has(id) ? id : null; if (kept) seen.add(kept); out.push(kept); }
  while (out.length && out.at(-1) === null) out.pop();
  return out;
}
/**
 * A series chosen or put back: a chosen one leaves its slot empty; a new one takes the first empty slot, else the next.
 * A fifth is refused: { refused: FIFTH } with the slots as they were.
 */
export function toggle(slots, id) {
  const out = slotsOf(slots), at = out.indexOf(id);
  if (at >= 0) { out[at] = null; return { slots: slotsOf(out) }; }
  const free = out.indexOf(null);
  if (free >= 0) { out[free] = id; return { slots: out }; }
  if (out.length < MAX_SERIES) return { slots: [...out, id] };
  return { refused: FIFTH, slots: out };
}

const PERCENT = new Set(['percent', 'percentage_points']);
const TRANSFORM_NAME = { index: 'Index = 100', yoy: 'Change from a year earlier' };
/** Why a series cannot be shown as `t` ('index' or 'yoy'), in a few words, or null when it can (spec §8.3). */
export function cannot(def, t) {
  if (t === 'published') return null;
  if (PERCENT.has(def.unit?.key)) return 'a percentage';
  if (def.crosses_zero) return 'it has values at or below zero';
  if (t === 'yoy' && def.frequency === 'day') return 'a daily series';
  if (!(def.transforms ?? []).includes(t)) return 'not offered for this series';
  return null;
}
/** Whether a transform can be pressed for the series chosen (every one of them must allow it), and why not. */
export function offerOf(chosen, t) {
  if (t === 'published') return { on: true, why: null };
  if (!chosen.length) return { on: false, why: 'No series is chosen.' };
  const no = chosen.map((c) => [c.def, cannot(c.def, t)]).filter(([, why]) => why);
  return no.length ? { on: false, why: `${TRANSFORM_NAME[t]} is not offered for ${no.map(([d, why]) => `${d.title} (${why})`).join(', ')}.` } : { on: true, why: null };
}

/**
 * The Charts part of the page's state, read against the catalog: the slots (series the catalog does not have are
 * dropped, and named in `dropped`), each chosen series with its colour, the transform drawn (`t`: as published, the
 * page's only one, where the state names none or one that cannot be), the way of showing amounts, whether CBO's
 * projection is drawn (by default when a chosen series has one), the period the chart is zoomed to (`from`, `to`: a
 * year, month or day each, as the address writes them, or null; a period that ends before it starts is none), and Over
 * time's options asked for: 12-month totals (`sum12`, the address's sum=12), a log scale (`log`, log=1) and who held
 * office (`gov`, gov=1).
 */
export function selectionOf(state, catalog) {
  const defs = defsOf(catalog), asked = slotsOf(state.s);
  const dropped = asked.filter((id) => id && !defs.has(id));
  const slots = slotsOf(asked.map((id) => (id && defs.has(id) ? id : null)));
  const chosen = slots.map((id, slot) => (id ? { id, slot, color: SLOTS[slot], def: defs.get(id) } : null)).filter(Boolean);
  const offers = { published: offerOf(chosen, 'published'), index: offerOf(chosen, 'index'), yoy: offerOf(chosen, 'yoy') };
  const t = state.t && state.t !== 'published' && offers[state.t]?.on ? state.t : 'published';
  const projected = chosen.some((c) => c.def.projection);
  let from = zoomKey(state.from) ? state.from : null, to = zoomKey(state.to) ? state.to : null;
  if (from && to && periodBounds(to).end < periodBounds(from).start) from = to = null;
  return { slots, chosen, dropped, t, offers, show: state.show ?? 'dollars', projected, cbo: projected && state.cbo !== '0', from, to, sum12: state.sum === '12', log: state.log === '1', gov: state.gov === '1' };
}
/** Whether a chosen series is drawn as 12-month totals (spec §4.2): asked for, the catalog's `views.sum12`, as published (not converted). */
const isSum12 = (def, sel, t = sel.t, mode = t === 'published' ? sel.show : 'dollars') => sel.sum12 && t === 'published' && Boolean(def.views?.sum12) && !(mode !== 'dollars' && def.converts?.includes(mode));
/**
 * Where to load a chosen series' file from for the period asked for (`partsFor`'s `from`): the period's own start, or for
 * 12-month totals the month 11 months before it, whose months the first totals in view add up.
 */
export const loadFrom = (def, sel) => (sel.from && isSum12(def, sel) ? monthsAfter(periodBounds(sel.from).start, -11) : sel.from);

/**
 * The parts of a series' file to load for the period asked for: every part that reaches into its years (all of them when
 * none is asked). `from` and `to` are each a year, or a period key whose bounds give it (`from` its first year, `to` its last).
 */
export function partsFor(def, from = null, to = null) {
  const yearOf = (key) => yearOfDay(dayOf(periodBounds(key)?.start ?? '1000-01-01'));
  const endOf = (key) => yearOfDay(dayOf(periodBounds(key)?.end ?? '9999-12-31'));
  const y0 = typeof from === 'string' ? yearOf(from) : from, y1 = typeof to === 'string' ? endOf(to) : to;
  return (def.parts ?? []).filter((p) => (y0 === null || endOf(p.to) >= y0) && (y1 === null || yearOf(p.from) <= y1));
}
/** The parts of one series as one file: their points in order, each point's source, marks, later figures and inputs indexed afresh. */
export function joinParts(files) {
  if (!files.length) return null;
  if (files.length === 1) return files[0];
  const first = files[0];
  const out = { ...first, periods: [], values: [], texts: [], refs: [], marks: {}, restated: {}, inputs: {}, sources: [], seams: [], ...(first.fiscal_years ? { fiscal_years: [] } : {}) };
  for (const f of files) {
    const at = out.periods.length, base = out.sources.length;
    out.periods.push(...f.periods); out.values.push(...f.values); out.texts.push(...f.texts);
    out.refs.push(...f.refs.map((r) => r + base));
    if (out.fiscal_years) out.fiscal_years.push(...(f.fiscal_years ?? f.periods.map(() => null)));
    for (const [k, v] of Object.entries(f.marks ?? {})) out.marks[Number(k) + at] = v;
    for (const [k, v] of Object.entries(f.restated ?? {})) out.restated[Number(k) + at] = { ...v, ref: v.ref + base };
    for (const [k, v] of Object.entries(f.inputs ?? {})) out.inputs[Number(k) + at] = v;
    out.sources.push(...f.sources);
    out.seams.push(...(f.seams ?? []));
  }
  return out;
}

// ---- Units: what a value is in, as drawn ------------------------------------------------------------------------------

/**
 * What a chosen series is drawn in, after the transform or the conversion: `key` (how its values are printed), `axis`
 * (two series share a panel only when these are equal), `label` (the panel's words at its top left), `zero` (the axis
 * includes zero), `hundred` (a line at 100).
 */
function unitOf(def, t, mode, { base = null, baseYear = null } = {}) {
  if (t === 'index') return { key: 'index_calc', axis: 'index:common', label: `Index, ${base ?? '…'} = 100 · calculated by OpenGov`, zero: false, hundred: true, decimals: 1 };
  if (t === 'yoy') return { key: 'yoy', axis: 'percent:change_yoy', label: 'Change from a year earlier, % · calculated by OpenGov', zero: false, decimals: 1 };
  if (mode !== 'dollars' && def.converts?.includes(mode)) {
    if (mode === 'share') return { key: 'share', axis: 'percent:of_gdp', label: '% of GDP, fiscal year', zero: true };
    if (mode === 'real') return { key: 'usd_real', axis: `usd_real:${def.kind}`, label: `${baseYear} dollars (CPI-U) · calculated by OpenGov`, zero: true, baseYear };
    if (mode === 'per_person') return { key: 'usd_per_person', axis: `usd_per_person:${def.kind}`, label: 'Dollars per person · calculated by OpenGov', zero: true };
  }
  return { key: def.unit?.key ?? 'usd', axis: def.axis, label: def.unit?.label ?? '', zero: Boolean(def.zero), decimals: def.unit?.decimals ?? 2 };
}
/** The unit of 12-month totals (spec §4.2): dollars, on an axis of its own (`usd:flow:12m`), so a total never shares a panel with a month's amounts or a fiscal year's. */
export const SUM12_UNIT = { key: 'usd', axis: 'usd:flow:12m', label: 'Dollars over the 12 months to each month', zero: true, decimals: 2 };
const MINUS = '−';
const fixed = (v, d) =>`${v < 0 ? MINUS : ''}${Math.abs(v).toFixed(d)}`;
/** A count in words: "341.8 million", "7,739". */
const count = (v) => { const a = Math.abs(v), s = v < 0 ? MINUS : ''; return a >= 1e9 ? `${s}${(a / 1e9).toFixed(2)} billion` : a >= 1e6 ? `${s}${(a / 1e6).toFixed(1)} million` : `${s}${people(Math.round(a))}`; };
/** The decimals a publisher printed a number with ("194.9" has 1, "4.15" has 2, "1,309" none), or null for text that is not a plain number. */
const decimalsOf = (text) => { const m = /^[−-]?[\d,]+(?:\.(\d+))?$/.exec(String(text ?? '').trim()); return m ? (m[1] ?? '').length : null; };
/**
 * A value as a tooltip or pop-up prints it, with its unit: "$5.40T", "17.8% of GDP", "4.3%", "0.14 points", "337.196",
 * "+3.2%", "1,309,000 homes a year". A rate, an index or a spread as published (`text`, the publisher's own) keeps the
 * publisher's decimals ("194.9", not "194.900"); without its text, the catalog's.
 */
export function valueText(unit, v, text = null) {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  const d = decimalsOf(text) ?? unit.decimals ?? null;
  switch (unit.key) {
    case 'usd': return money(v);
    case 'usd_real': return `${money(v)} in ${unit.baseYear} dollars`;
    case 'usd_per_person': return `${perHead(v)} per person`;
    case 'usd_chained_2017': return `${money(v)} in chained 2017 dollars`;
    case 'usd_per_hour': return `$${v.toFixed(2)} an hour`;
    case 'share': return `${gdpShare(v)} of GDP`;
    case 'percent': return `${fixed(v, d ?? 2)}%`;
    case 'percentage_points': return `${fixed(v, d ?? 2)} points`;
    case 'yoy': case 'pct_change': return `${v > 0 ? '+' : ''}${fixed(v, 1)}%`;
    case 'pp_change': return `${v > 0 ? '+' : ''}${fixed(v, d ?? 2)} points`;
    case 'index_calc': return fixed(v, 1);
    case 'index': return fixed(v, d ?? 3);
    case 'persons': return count(v);
    // Homes started at a seasonally adjusted annual rate: whole homes, as the thousands the Census Bureau publishes give them.
    case 'housing_units': return `${v < 0 ? MINUS : ''}${people(Math.round(Math.abs(v)))} homes a year`;
    default: return String(v);
  }
}
/** A point's value as drawn, in words: as published it keeps the publisher's decimals; calculated or converted, the unit's. */
export const pointText = (s, p) => valueText(s.unit, p.value, p.calc || s.converted ? null : p.text);
const trim = (v) => Number(v.toPrecision(10));
/** A value up the side of a panel: "$4T", "20%", "$40K", "4%", "0.5", "150M". */
export function axisText(unit, v) {
  switch (unit.key) {
    // Money in thousands (a household's income, income per person) as "$40K"; from a million, as the rest of the site's axes.
    case 'usd': case 'usd_real': case 'usd_chained_2017': { const a = Math.abs(trim(v)); return a >= 1e3 && a < 1e6 ? `${v < 0 ? MINUS : ''}$${trim(a / 1e3)}K` : axisMoney(trim(v)); }
    case 'usd_per_person': return v === 0 ? '$0' : Math.abs(v) >= 1000 ? `${v < 0 ? MINUS : ''}$${trim(Math.abs(v) / 1000)}K` : `${v < 0 ? MINUS : ''}$${trim(Math.abs(v))}`;
    case 'usd_per_hour': return `$${trim(v)}`;
    case 'share': return `${v < 0 ? MINUS : ''}${trim(Math.abs(v) * 100)}%`;
    case 'percent': case 'yoy': case 'pct_change': return `${v < 0 ? MINUS : ''}${trim(Math.abs(v))}%`;
    case 'persons': case 'housing_units': { const a = Math.abs(v), s = v < 0 ? MINUS : ''; return a >= 1e9 ? `${s}${trim(a / 1e9)}B` : a >= 1e6 ? `${s}${trim(a / 1e6)}M` : a >= 1e3 ? `${s}${trim(a / 1e3)}K` : `${s}${trim(a)}`; }
    default: return `${v < 0 ? MINUS : ''}${trim(Math.abs(v))}`;
  }
}
/** The same value as a number in a CSV cell, in the unit the column names: a share as a percentage, everything else as drawn. */
const csvNumber = (unit, v) => (v === null || v === undefined ? '' : String(unit.key === 'share' ? trim(v * 100) : v));
const CSV_UNIT = { share: 'percent of GDP', usd_per_person: 'dollars per person', index_calc: 'index', yoy: 'percent change from a year earlier', housing_units: 'housing units a year (seasonally adjusted annual rate)', pct_change: 'percent change since the end of the year before', pp_change: 'percentage points since the end of the year before' };

// ---- The values drawn ----------------------------------------------------------------------------------------------

/** For each point, the point a year before it (spec §8.3: the same month, quarter or fiscal year; 52 weeks for a weekly series), or -1. */
function yearBefore(def, data) {
  const at = new Map(data.periods.map((p, k) => [p, k]));
  const f = data.period_format;
  if (f !== 'date') {
    return data.periods.map((p) => {
      let m;
      const key = (m = /^FY(\d{4})$/.exec(p)) ? `FY${Number(m[1]) - 1}` : (m = /^(\d{4})(-.*)?$/.exec(p)) ? `${Number(m[1]) - 1}${m[2] ?? ''}` : null;
      return at.get(key) ?? -1;
    });
  }
  const days = data.periods.map(dayOf);
  return days.map((d) => {
    if (def.frequency === 'week') { const k = days.indexOf(d - 364); return k; }
    const want = dayOf(`${yearOfDay(d) - 1}${isoOf(d).slice(4)}`.replace('-02-29', '-02-28'));
    let best = -1;
    days.forEach((x, k) => { if (Math.abs(x - want) <= 7 && (best < 0 || Math.abs(x - want) < Math.abs(days[best] - want))) best = k; });
    return best;
  });
}

/** The first point of a series with a value above zero that starts in the year `y` (for a fiscal-year series, fiscal year y), or -1. */
function baseIn(data, y) {
  if (data.period_format === 'fy') { const k = data.periods.indexOf(`FY${y}`); return k >= 0 && data.values[k] > 0 ? k : -1; }
  const from = dayOf(`${y}-01-01`), to = dayOf(`${y + 1}-01-01`);
  for (let k = 0; k < data.periods.length; k++) {
    const s = dayOf(periodBounds(data.periods[k]).start);
    if (s >= to) break;
    if (s >= from && data.values[k] > 0) return k;
  }
  return -1;
}
/** The base of Index = 100: the first year from `y0` in which every series has a value, and each one's point there; or null. */
function indexBase(ready, y0, y1) {
  for (let y = y0; y <= y1; y++) {
    const ks = ready.map((c) => baseIn(c.data, y));
    if (ks.every((k) => k >= 0)) return { year: y, ks };
  }
  return null;
}

/**
 * Whether a point converted with its fiscal year stands for that year: a fiscal year's own point, or a day at its end (a
 * year-end that fell on a weekend is the Friday before; Treasury dates the early year-ends on the first day of the next
 * year). The newest day of a daily series, in a year not over, does not.
 */
const atYearEnd = (p) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.period) || !p.fy) return true;
  const end = periodBounds(`FY${p.fy}`)?.end, after = end ? dayOf(p.period) - dayOf(end) : null;
  return after !== null && after >= -7 && after <= 1;
};
/** Runs of neighbouring whole numbers, as [first, last] each. */
const spans = (ns) => ns.reduce((out, n) => { const last = out.at(-1); if (last && n === last[1] + 1) last[1] = n; else out.push([n, n]); return out; }, []);
/** "1940–1946, 1976": years in runs. */
const runs = (ys) => ys.reduce((out, y) => { const last = out.at(-1); if (last && y === last[1] + 1) last[1] = y; else out.push([y, y]); return out; }, []).map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(', ');
const unique = (xs) => [...new Set(xs.filter(Boolean))];
const lowerFirst = (s) => s.charAt(0).toLowerCase() + s.slice(1);

/**
 * What the Charts tab draws for the series chosen (spec §8). `files` holds each chosen series' file, joined from its
 * parts (`{ data }`), or `{ loading: true }` or `{ error }`; `P` is perspective.json, `Pr` projections.json, `index`
 * index.json; `T` terms.json (who held office), or null while it is not loaded (`termsFailed`: it could not be).
 * Returns { sel, series, panels, domain, span, zoom, zoomOutside, tags, legend, seams, band, gov, empty }:
 *   - each series: its slot and colour, its status, its points (each with where it sits, the value as published and as
 *     drawn, or why not drawn), CBO's projection where it is drawn, its unit as drawn; with sum=12, a series the catalog
 *     gives 12-month totals (`sum12`) has each month as the sum of the 12 to it (web/charts-by.js twelveMonth), on its own
 *     axis (`usd:flow:12m`), from its 12th month;
 *   - panels: the series of each axis, at most MAX_PANELS, in slot order;
 *   - span: the days the series reach together, with CBO's years; domain: the days drawn, the span clipped to the
 *     period zoomed to (`from`, `to`: from the first day of the one to the last of the other);
 *   - zoom: while zoomed, the period's two ends (`from`, `to`) and its first and last days in words (`a`, `b`), or null;
 *     zoomOutside: the period asked for lies wholly outside the span, so the chart shows all of it (the page says so);
 *   - gov: with gov=1 and the file, the ribbons of who held office (web/charts-terms.js govOf): from the file's first day
 *     to the day the data last changed at most, never over CBO's band; else null;
 *   - tags: what changes a number's meaning, in view (web/info.js RULES).
 */
export function chartsModel({ catalog, state, files = new Map(), index = null, P = null, Pr = null, H = null, T = null, termsFailed = false }) {
  const sel = selectionOf(state, catalog), t = sel.t, mode = t === 'published' ? sel.show : 'dollars';
  const after = lastFinished(index), v = vintageOf(Pr);
  const series = sel.chosen.map((c) => {
    const got = files.get(c.id) ?? null;
    return { ...c, status: got?.data ? 'ready' : got?.error ? 'error' : got?.loading ? 'loading' : 'none', data: got?.data ?? null, error: got?.error ?? null, sum12: isSum12(c.def, sel, t, mode) };
  });
  const ready = series.filter((s) => s.status === 'ready');
  // The days the chart spans: each series' first and last points, the catalog's and its file's (zoomed, a series in
  // decade parts has only the parts of the period loaded), and CBO's years. With them, the first day of the first
  // period and the last day of the last, for the words of a zoom. A series of 12-month totals starts at its 12th month.
  const spanOf = (s) => {
    const firsts = s.sum12 ? [monthsAfter(s.def.first, 11)] : [s.def.first, ...(s.data ? [s.data.periods[0]] : [])];
    const pl = [...firsts, s.def.last, ...(s.data ? [s.data.periods.at(-1)] : [])].map((k) => placeOf(s.def, k)).filter(Boolean);
    return pl.length ? [Math.min(...pl.map((p) => p.x0)), Math.max(...pl.map((p) => p.x1)), Math.min(...pl.map((p) => p.b0)), Math.max(...pl.map((p) => p.b1)) - 1] : null;
  };
  const spans = series.map(spanOf).filter(Boolean);
  let d0 = spans.length ? Math.min(...spans.map((x) => x[0])) : dayOf('2000-01-01');
  // (d0 and d1 are clipped below to the period zoomed to; `span` keeps every day the series reach.)
  let d1 = spans.length ? Math.max(...spans.map((x) => x[1])) : dayOf('2001-01-01');
  let first = spans.length ? Math.min(...spans.map((x) => x[2])) : d0, last = spans.length ? Math.max(...spans.map((x) => x[3])) : d1 - 1;
  // CBO's projection: drawn after the newest finished year, dashed on a band, in dollars or as a share of GDP only.
  const cboOn = sel.cbo && Boolean(v) && after !== null;
  const cboMode = t === 'published' && ['dollars', 'share'].includes(mode);
  const tails = new Map();
  if (cboOn && cboMode) for (const s of series) {
    const key = s.def.projection?.key;
    if (!key || (mode === 'share' && !s.def.converts?.includes('share'))) continue;
    const tail = seriesTail(Pr, key, mode, after, { label: s.def.short, color: s.color });
    if (tail) tails.set(s.id, tail);
  }
  for (const [id, tail] of tails) if (tail.rows) { const s = series.find((x) => x.id === id), pl = placeOfYear(s.def, tail.rows.at(-1).fiscal_year); d1 = Math.max(d1, pl.x1); last = Math.max(last, pl.b1 - 1); }
  const span = [d0, d1];
  // Clipped to the period the chart is zoomed to: from the first day of `from` to the last of `to`. A period wholly
  // outside the series' days is not a zoom: the chart shows them all, and the page says so (`zoomOutside`).
  const z0 = sel.from ? dayOf(periodBounds(sel.from).start) : null, z1 = sel.to ? dayOf(periodBounds(sel.to).end) + 1 : null;
  const zoomOutside = spans.length > 0 && ((z1 !== null && z1 <= span[0]) || (z0 !== null && z0 >= span[1]));
  if (!zoomOutside) { if (z0 !== null) d0 = Math.max(d0, z0); if (z1 !== null) d1 = Math.min(d1, z1); }
  if (!(d1 > d0)) d1 = d0 + 366;
  // A point is in range where it sits within the days drawn; a flow drawn as a step, where its period overlaps them (one
  // that only meets an edge, as the year before a zoom that starts with a year does, is not on show).
  const within = (pl) => pl && (pl.step ? pl.x1 > d0 && pl.x0 < d1 : pl.x1 >= d0 && pl.x0 <= d1);
  // Index = 100: the base year is the first year in range in which every series has a value.
  const base = t === 'index' && ready.length === series.length && ready.length ? indexBase(ready, yearOfDay(d0), yearOfDay(d1)) : null;
  const baseYear = P?.base?.fiscal_year ?? null;
  for (const s of series) {
    // 12-month totals have an axis of their own, never shared with a month's amounts or a fiscal year's (spec §4.2).
    s.unit = s.sum12 ? { ...SUM12_UNIT } : unitOf(s.def, t, mode, { base: base?.year ?? null, baseYear });
    s.converted = t === 'published' && mode !== 'dollars' && Boolean(s.def.converts?.includes(mode));
    s.points = [];
    // CBO's projection, after the newest finished year. It is projections.json's, so it is drawn too where the period
    // zoomed to needs no part of the series' own file (zoomed into CBO's band); not while that file is on its way or failed.
    const tail = tails.get(s.id);
    s.projection = tail?.rows && (s.data || s.status === 'none') ? { tail, label: tail.v.label, points: tail.rows.map((r, j) => ({ j, fy: r.fiscal_year, period: `FY${r.fiscal_year}`, place: placeOfYear(s.def, r.fiscal_year), dollars: r.value, value: tail.points[j], inRange: within(placeOfYear(s.def, r.fiscal_year)) })) } : null;
    if (!s.data) continue;
    const d = s.data, before = t === 'yoy' ? yearBefore(s.def, d) : null, bk = base ? base.ks[series.indexOf(s)] : -1;
    d.periods.forEach((period, k) => {
      const place = placeOf(s.def, period), raw = d.values[k], fy = d.fiscal_years?.[k] ?? null;
      const p = { k, period, place, raw, text: d.texts[k], fy, mark: d.marks?.[k] ?? null, restated: d.restated?.[k] ?? null, value: raw, reason: null, calc: null, inRange: within(place) };
      if (raw === null || raw === undefined) { p.value = null; p.reason = 'never'; }
      else if (t === 'index') {
        if (bk < 0) { p.value = null; p.reason = 'no base'; } else { p.value = (raw / d.values[bk]) * 100; p.calc = { kind: 'index', base: bk }; }
      } else if (t === 'yoy') {
        const j = before[k], prior = j >= 0 ? d.values[j] : null;
        if (!(prior > 0)) { p.value = null; p.reason = 'no year before'; } else { p.value = (raw / prior - 1) * 100; p.calc = { kind: 'yoy', prior: j }; }
      } else if (s.converted) {
        const c = convert(raw, fy, mode, P, s.def.kind === 'stock' ? { stock: true, month: period.slice(0, 7) } : {});
        if (c.reason) { p.value = null; p.reason = c.reason; } else { p.value = c.value; p.calc = { kind: 'convert', conv: c }; }
      }
      s.points.push(p);
    });
    // 12-month totals (spec §4.2): each month the sum of the 12 to it, from the 12th month on; the month's own value stays
    // its `raw`. A total with a month never published among its 12 is a break in the line; the first 11 months are none.
    if (s.sum12) twelveMonth(s.points).forEach((r, i) => {
      const p = s.points[i];
      if (p.raw === null || p.raw === undefined) return;
      if (r.value === null) { p.value = null; p.reason = r.reason === 'first' ? 'first 11 months' : 'gap in 12 months'; return; }
      p.value = r.value;
      p.calc = { kind: 'sum12', months: r.months };
      p.calcText = `Sum of 12 months as published, ${periodWords(d.periods[r.months[0]])} to ${periodWords(p.period)}`;
    });
  }
  // Panels: one an axis, in the order of the slots.
  const axes = unique(series.map((s) => s.unit.axis)).slice(0, MAX_PANELS);
  const panels = axes.map((axis) => {
    const of = series.filter((s) => s.unit.axis === axis);
    return { axis, ids: of.map((s) => s.id), label: unique(of.map((s) => s.unit.label)).join(' · '), unit: of[0].unit, zero: of.some((s) => s.unit.zero), hundred: of.some((s) => s.unit.hundred) };
  });
  // A log scale (spec §4.3): a panel could be drawn on one (`logOK`) where every series in it has the catalog's
  // `views.log`, it is not a share of GDP, and every value it draws in range is above zero; else `why` says which of the
  // three it is not. With log=1 each such panel is (`log`), its unit ending " · log scale"; the others stay linear.
  for (const pn of panels) {
    const of = series.filter((s) => pn.ids.includes(s.id));
    const values = of.flatMap((s) => [...s.points, ...(s.projection?.points ?? [])].filter((p) => p.inRange && p.value !== null).map((p) => p.value));
    const rate = of.some((s) => !s.def.views?.log && PERCENT.has(s.def.unit?.key)) || t === 'yoy';
    pn.why = pn.unit.key === 'share' ? 'a share' : rate ? 'a rate' : of.some((s) => !s.def.views?.log) || values.some((v) => !(v > 0)) ? 'values at or below zero' : null;
    pn.logOK = !pn.why;
    pn.log = sel.log && pn.logOK;
    if (pn.log) pn.label = `${pn.label} · log scale`;
  }
  // Changes of source inside a series, where both sides are drawn; and the band of CBO's projection.
  const seams = [];
  for (const s of ready) for (const sm of s.data.seams ?? []) {
    const k = s.data.periods.indexOf(sm.after);
    if (k < 0 || k + 1 >= s.data.periods.length) continue;
    const a = placeOf(s.def, sm.after), b = placeOf(s.def, s.data.periods[k + 1]);
    const x = a.step && b.step ? a.x1 : (a.x + b.x) / 2;
    if (x <= d0 || x >= d1) continue;
    // The shorter words are the two publishers, where they are two (Treasury's two datasets of the debt are both Treasury's: on a narrow chart, the hairline alone).
    const short = [s.def.compilers?.[0]?.publisher_short ?? null, s.def.compilers?.[1]?.publisher_short ?? null];
    if (short[0] === short[1]) short.fill(null);
    if (!seams.some((o) => Math.abs(o.x - x) < 1 && o.left === sm.left && o.right === sm.right)) seams.push({ x, left: sm.left, right: sm.right, short, ids: [s.id] });
    else seams.find((o) => Math.abs(o.x - x) < 1).ids.push(s.id);
  }
  // As a share of GDP, where the GDP divided by changes from OMB's figures (before 1948) to BEA's: a hairline, as on the chart of the gap.
  if (mode === 'share' && P) {
    const fys = unique(series.filter((s) => s.converted).flatMap((s) => s.points.filter((p) => p.value !== null && p.inRange).map((p) => p.fy)));
    const gdp = (fy) => P.years?.find((y) => y.fiscal_year === fy)?.gdp_source ?? null;
    const first = fys.filter((fy) => gdp(fy) === 'bea_nipa').sort((a, b) => a - b)[0];
    if (first && fys.some((fy) => fy < first && gdp(fy) && gdp(fy) !== 'bea_nipa')) {
      const x = dayOf(periodBounds(`FY${first}`).start);
      if (x > d0 && x < d1) seams.push({ x, left: null, right: `GDP: OMB's figures before ${first}`, short: [null, `GDP before ${first}: OMB`], ids: series.filter((s) => s.converted).map((s) => s.id) });
    }
  }
  const drawnTails = series.filter((s) => s.projection?.points.some((p) => p.value !== null && p.inRange));
  const band = drawnTails.length ? { x: dayOf(periodBounds(`FY${after + 1}`).start), right: `CBO projection, ${v.label}`, short: [null, 'CBO'], ids: drawnTails.map((s) => s.id) } : null;
  // Series of more than one category on one time axis invite reading one as the cause of the other: the chart says it is not so (spec §8.7).
  const together = unique(series.map((s) => s.def.category)).length > 1 ? TOGETHER : null;
  // Zoomed: the period the chart is drawn for, in the words of the button that shows all years again.
  const zoom = series.length && (sel.from || sel.to) && !zoomOutside ? { from: sel.from, to: sel.to, ...zoomWords(sel.from ?? sel.to, z0 === null ? first : Math.max(z0, first), z1 === null ? last : Math.min(z1 - 1, last)) } : null;
  // Who held office (spec §4.4): ribbons from the file's first day to the day the data last changed at most, and never
  // over CBO's band, so a projected year is never put under a president.
  const changed = Date.parse(catalog?.data_changed_at ?? '') / 864e5;
  const gov = sel.gov && series.length ? govOf(T, { d0, d1, end: Math.min(Number.isFinite(changed) ? changed : Infinity, band ? band.x : Infinity) }) : null;
  const model = { defs: defsOf(catalog), sel, t, mode, series, panels, domain: [d0, d1], span, zoom, zoomOutside, seams: seams.sort((a, b) => a.x - b.x), band, after, legend: legendOf(series, new Set(drawnTails.map((x) => x.id))), together, gov, empty: !series.length, log: { on: sel.log, offered: panels.some((pn) => pn.logOK), drawn: panels.some((pn) => pn.log) } };
  model.tags = tagsOf({ model, sel, t, mode, series, tails, cboOn, cboMode, drawnTails, P, H, termsFailed: sel.gov && series.length > 0 && !T && termsFailed, changed });
  return model;
}

/**
 * The legend under the chart: each series' colour and title, whose figures it is (both compilers where two meet), and a
 * dashed key while CBO's projection of it is drawn (`drawn`: a projected year in range; zoomed before CBO's years, none).
 */
function legendOf(series, drawn) {
  const end = (key) => (key ? yearOfDay(dayOf(periodBounds(key).end)) : null);
  return series.map((s) => {
    const cs = s.def.compilers ?? [];
    // Two compilers by their publishers, or by their names where one publisher compiles both (Treasury's two debt datasets).
    const name = (c) => (new Set(cs.map((x) => x.publisher_short)).size < cs.length ? c.name : c.publisher_short);
    const who = cs.length > 1 ? cs.map((c, i) => (i === 0 ? `${name(c)} to ${end(c.to)}` : `${name(c)} from ${yearOfDay(dayOf(periodBounds(c.from).end))}`)).join(', ') : s.def.publisher_short;
    return { id: s.id, color: s.color, title: s.def.title, who, projection: s.projection && drawn.has(s.id) ? `CBO projection, ${s.projection.label}` : null };
  });
}

/**
 * The tags of the chart, each with its note (web/info.js RULES): CBO's projection and, as a share of GDP, the two
 * measures of GDP; the years CBO gives no share for; no projection in a way of showing amounts that has none; a fiscal
 * year not over (never a point); the points a way of showing amounts cannot convert; a series it does not convert; and a
 * break in a line where the publisher gave no value.
 */
function tagsOf({ model, sel, t, mode, series, tails, cboOn, cboMode, drawnTails, P, H, termsFailed = false, changed = Infinity }) {
  const tags = [], many = series.length > 1, who = (s) => (many ? `${s.def.short}: ` : '');
  // Who held office (spec §4.4, W9: first under the chart): not who caused the change; while a fiscal-year series is drawn,
  // that each term's first fiscal year began under the one before; nothing before the file's first day.
  const gov = model.gov, fiscal = series.some((s) => s.def.frequency === 'fiscal_year' && s.points.some((p) => p.inRange && p.value !== null));
  tags.push(...officeTags(gov, { d0: model.domain[0], fiscal, cut: Boolean(gov?.drawn && model.band && gov.r1 === model.band.x && model.band.x < changed), failed: termsFailed }));
  // 12-month totals (spec §4.2): calculated by OpenGov; while a total in view adds a month of the fiscal year in progress,
  // which statements its months are as; and that the months are not adjusted for calendar shifts.
  const summed = series.filter((s) => s.sum12);
  if (summed.length) {
    const firsts = unique(summed.map((s) => s.points.find((p) => p.calc?.kind === 'sum12')?.period).filter(Boolean).map(periodWords));
    tags.push(tagOf('calc', '12-month totals · calculated by OpenGov', `Each point adds up the 12 months to it, as Table 1 of the Monthly Treasury Statement prints them.${firsts.length === 1 ? ` The first is the 12 months to ${firsts[0]}.` : ''} A point's pop-up lists the months and where each is from.`));
    const going = new Map();
    for (const s of summed.filter((x) => x.data?.periods.length)) {
      const [y, m] = s.data.periods.at(-1).split('-').map(Number), fy = m >= 10 ? y + 1 : y;
      if (m !== 9 && !going.has(fy) && s.points.some((p) => p.inRange && p.calc?.kind === 'sum12' && p.period >= `${fy - 1}-10`)) going.set(fy, s);
    }
    for (const [fy, s] of going) tags.push(tagOf('date', `Past years: September statements · FY${fy}: newest statement`, `${s.def.revision?.words ?? ''} Fiscal year ${fy}'s months are as the newest statement prints them.`.trim(), ['September statements', 'newest statement']));
    tags.push(tagOf('timing', 'Not adjusted for calendar shifts', "When the first of a month falls on a weekend or holiday, some benefit payments are made the month before. A 12-month total can then move by billions with no change in policy. CBO's Monthly Budget Review adjusts for these shifts."));
  }
  // A log scale (spec §4.3), while a panel is drawn on one: what it does to a line, and each panel that stays linear, and why.
  if (model.panels.some((pn) => pn.log)) {
    tags.push(tagOf('scale', 'Log scale: equal steps are equal % changes', ['On a log scale a series that doubles climbs the same height each time, so recent growth can look flat.', ...model.panels.filter((pn) => !pn.log).map((pn) => `${pn.label} stays linear: ${pn.why}.`)].join(' ')));
  }
  if (drawnTails.length) {
    // Each sentence of the series' captions once: two series' captions differ only where their shares stop.
    tags.push(projectionTag(unique(drawnTails.flatMap((s) => s.projection.tail.caption.split(/(?<=\.)\s+/))).join(' ')));
    if (mode === 'share') tags.push(tagOf('measure', "CBO's GDP · BEA's GDP", "As a share of GDP, each finished year here is divided by the GDP of its fiscal year: BEA's (OMB's figures before 1948). CBO's projection is CBO's own share, of its own projection of GDP: another measure of GDP.", ["CBO's GDP", "BEA's GDP"]));
    for (const s of drawnTails) {
      const gone = s.projection.points.filter((p) => p.value === null && p.inRange).map((p) => p.fy);
      if (gone.length) tags.push(tagOf('absent', `${s.def.short}: CBO ${runs(gone)} not drawn`, `CBO gives no share of GDP for ${lowerFirst(s.def.title)} in ${runs(gone)}, so the dashed line stops where its shares do.`));
    }
  }
  if (cboOn && sel.projected) {
    const off = series.filter((s) => s.def.projection && !s.projection && tails.get(s.id)?.off);
    if (!cboMode) tags.push(noProjectionTag(t === 'published' ? NOT_CONVERTED : `${NOT_CONVERTED} Index = 100 and the change from a year earlier are worked out from published amounts only.`));
    else if (off.length && !drawnTails.length) tags.push(noProjectionTag(unique(off.map((s) => tails.get(s.id).off)).join(' ')));
    else if (mode === 'share' && series.some((s) => s.def.projection && !s.def.converts?.includes('share'))) tags.push(noProjectionTag(`${series.filter((s) => s.def.projection && !s.def.converts?.includes('share')).map((s) => s.def.title).join(', ')} is not converted to a share of GDP, so its projection is not drawn.`));
  }
  // A fiscal year not over is never a point: its amount so far is behind the tag.
  const late = new Map();
  for (const s of series) {
    const ip = s.def.in_progress;
    if (!ip) continue;
    const key = `${ip.fiscal_year}|${ip.months}`;
    if (!late.has(key)) late.set(key, { ip, of: [] });
    late.get(key).of.push(s);
  }
  for (const { ip, of } of late.values()) {
    const through = month(`${ip.through}-01`);
    tags.push(tagOf('late', `FY${ip.fiscal_year} so far (${ip.months} month${ip.months === 1 ? '' : 's'}) not drawn`, [
      `Fiscal year ${ip.fiscal_year} is not over, so it is not drawn. Through ${through}: `,
      ...of.flatMap((s, i) => [i ? '; ' : '', `${lowerFirst(s.def.title)} `, inProgressPart(model, s.id, { H }) ?? money(s.def.in_progress.value)]),
      // The amounts so far are as published, whatever the chart is converted to.
      mode === 'dollars' ? '. ' : ', in dollars of each year. ', h('a', { href: `#/overview?fy=${ip.fiscal_year}` }, 'Open in Overview'), '.',
    ]));
  }
  // What the way of showing amounts cannot convert: points left out, and series drawn as published.
  const broken = [];
  for (const s of series) {
    if (!s.data) continue;
    const breaks = [];
    const left = s.points.filter((p) => p.inRange && p.raw !== null && p.raw !== undefined && p.value === null);
    if (s.converted && left.length) {
      // A fiscal year's point is named by its year; a day that is not its year's end (the newest day of Debt to the Penny) by its day.
      const byYear = left.filter(atYearEnd), byDay = left.filter((p) => !atYearEnd(p));
      const named = [runs(unique(byYear.map((p) => p.fy)).sort((a, b) => a - b)), ...byDay.map((p) => periodWords(p.period))].filter(Boolean).join(', ');
      tags.push(tagOf('absent', `${who(s)}${named} not drawn`, unique(left.map((p) => `${atYearEnd(p) ? p.fy : periodWords(p.period)}: ${lowerFirst(p.reason.replace(/ Shown in dollars\.$/, ''))}`)).join(' ')));
    } else if (t !== 'published') {
      // A break in the line: a point inside it that cannot be worked out (the first year of a change from a year earlier has nothing before it, and is not a break).
      const firstDrawn = s.points.findIndex((p) => p.inRange && p.value !== null);
      const gaps = left.filter((p) => firstDrawn >= 0 && p.k > s.points[firstDrawn].k);
      if (gaps.length) breaks.push({ ks: gaps.map((p) => p.k), why: (r) => `${r} is not drawn: ${t === 'yoy' ? 'there is no published value a year before to compare with' : 'the base year has no value'}.` });
    }
    // A 12-month total with a month never published among its 12 (the first 11 months have no total, and are no break).
    const short12 = s.sum12 ? left.filter((p) => p.reason === 'gap in 12 months') : [];
    if (short12.length) breaks.push({ ks: short12.map((p) => p.k), why: (r) => `${r} is not drawn: a month of the 12 to it was never published.` });
    // A break in the line where the series' source printed no value: the series' own facts say what each source prints,
    // where they say more than that.
    const never = s.points.filter((p) => p.inRange && p.reason === 'never');
    if (never.length && never.length < s.points.filter((p) => p.inRange).length) {
      const facts = gapFacts(s.def);
      breaks.push({ ks: never.map((p) => p.k), why: (r) => (facts.length ? `${r} is not drawn. ${facts.join(' ')}` : `${r} is not drawn: its source prints no value for it.`) });
    }
    // The periods of a series' breaks in runs, and why each is not drawn.
    if (breaks.length) {
      const run = (ks) => spans(ks).map(([a, b]) => (a === b ? periodWords(s.points[a].period) : `${periodWords(s.points[a].period)}–${periodWords(s.points[b].period)}`)).join(', ');
      const all = [...new Set(breaks.flatMap((b) => b.ks))].sort((a, b) => a - b);
      broken.push({ s, words: run(all), says: breaks.map((b) => b.why(run(b.ks))).join(' ') });
    }
  }
  // One tag for the series whose lines break at the same periods for the same reason, naming each of them.
  for (const same of groupsOf(broken, (b) => `${b.words}\n${b.says}`)) {
    tags.push(tagOf('absent', `${many ? `${same.map((b) => b.s.def.short).join(' · ')}: ` : ''}${same[0].words} not drawn`, `${same.map((b) => b.s.def.title).join('; ')}: ${same[0].says} The line${same.length > 1 ? 's break' : ' breaks'} there.`));
  }
  // July to September 1976 belongs to no fiscal year: a line of fiscal years drawn as steps breaks there.
  const stepped = series.filter((s) => s.data?.period_format === 'fy' && s.def.kind === 'flow' && s.points.some((p) => p.period === 'FY1976' && p.value !== null && p.inRange) && s.points.some((p) => p.period === 'FY1977' && p.value !== null && p.inRange));
  if (stepped.length) tags.push(tagOf('absent', 'Jul–Sep 1976 not drawn', `July to September 1976, the transition quarter, belongs to no fiscal year. Fiscal year 1976 ran July 1975 to June 1976, and 1977 October 1976 to September 1977. The ${stepped.length > 1 ? 'lines break' : 'line breaks'} there. OMB counts the quarter apart, and so does the chart of the gap on Overview.`));
  // The series the way of showing amounts does not convert: one tag naming each of them.
  const kept = t === 'published' && mode !== 'dollars' ? series.filter((x) => !x.converted) : [];
  if (kept.length) {
    tags.push(tagOf('asis', `${kept.map((s) => s.def.short).join(' · ')}: not converted`, `${kept.length > 1 ? `Drawn as published: ${kept.map((s) => s.def.title).join('; ')}.` : `${kept[0].def.title} is drawn as published.`} Show amounts as converts only the series the catalog marks for it: OpenGov's fiscal-year budget amounts and the debt's year-end balances.`));
  }
  return tags;
}
/** Items grouped by a key, each group in the order its first item came, the items in theirs. */
const groupsOf = (items, key) => [...items.reduce((m, x) => { const k = key(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); return m; }, new Map()).values()];
/**
 * What a series' facts say about the values its source did not give (catalog `info.facts`): each such fact, as given, but
 * an older catalog's "No value is published for {periods}.", which only names the periods the tag already names.
 */
export const gapFacts = (def) => (def.info?.facts ?? []).filter((x) => /\bno (value|holdings)\b|never published|not published/i.test(x) && !/^No value is published for /.test(x));

// ---- What is under the pointer -------------------------------------------------------------------------------------

/**
 * The point of a series a moment (`at`, a day) belongs to: the one whose period holds it, or for a series of days the
 * nearest within half the spacing of its points. Its index in `points`, or -1.
 */
export function pointAt(points, at) {
  if (!points.length) return -1;
  // A point drawn at its period's end (Year by year's running totals sit at the month's end, x === b1) owns (b0, b1]:
  // the moment on it is its own month, not the next one. Every other point owns [b0, b1).
  if (!points[0].place.date) return points.findIndex((p) => (p.place.x === p.place.b1 ? p.place.b0 < at && at <= p.place.b1 : p.place.b0 <= at && at < p.place.b1));
  const x = (k) => points[k].place.x, n = points.length;
  // Between two points the nearer is always within half their spacing; beyond either end, within half the spacing there.
  if (at < x(0)) return n > 1 && x(0) - at <= (x(1) - x(0)) / 2 ? 0 : n === 1 && x(0) - at <= 0.5 ? 0 : -1;
  if (at > x(n - 1)) return n > 1 && at - x(n - 1) <= (x(n - 1) - x(n - 2)) / 2 ? n - 1 : n === 1 && at - x(0) <= 0.5 ? 0 : -1;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (x(mid) <= at) lo = mid; else hi = mid; }
  return at - x(lo) <= x(hi) - at ? lo : hi;
}
/**
 * The days the values at a moment (`at`, a day) are of, as the tooltip's title names them: the period of the first
 * series' point there ([b0, b1): its first day and the day after its last), or the day of a value dated a day ([x, x]);
 * where no series has a point there, the moment. Who held office is read over these days (web/charts-terms.js
 * officeOver), so a value is never set beside the holders of another day.
 */
export function momentOf(model, at) {
  for (const s of model.series) {
    const k = pointAt(s.points ?? [], at);
    if (k < 0) continue;
    const pl = s.points[k].place;
    return pl.date ? [pl.x, pl.x] : [pl.b0, pl.b1];
  }
  return [at, at];
}
/** CBO's projected point for a moment, by its fiscal year, or -1. */
const projectedAt = (s, at) => (s.projection ? s.projection.points.findIndex((p) => p.place.b0 <= at && at < p.place.b1 && p.value !== null) : -1);

/**
 * What the tooltip lists for a moment: the lead point's period as its title, and for each series chosen, its own point
 * there (the value with its unit, and its own period) or "—", and who published it. Also the period of the lead flow
 * there, which is shaded (`shade`: the days it spans).
 */
export function tipAt(model, at, opts = {}) {
  if (model.x) return viewTip(model, at, opts);
  const rows = model.series.map((s) => {
    const k = pointAt(s.points, at), j = k < 0 || s.points[k].value === null ? projectedAt(s, at) : -1;
    // CBO's projected point says so wherever its row is shown or read out: the tooltip, the values pinned, the slider's words.
    if (j >= 0) { const p = s.projection.points[j]; return { id: s.id, color: s.color, short: s.def.short, text: valueText(s.unit, p.value), period: `${periodWords(p.period)}, CBO projection`, when: periodWords(p.period), publisher: 'CBO', projection: true, k: j }; }
    const p = k >= 0 ? s.points[k] : null;
    // A 12-month total says whose months it adds: "12 months to Nov 2025" (the tooltip's title stays the month).
    return { id: s.id, color: s.color, short: s.def.short, text: p && p.value !== null ? pointText(s, p) : '—', period: p ? `${s.sum12 ? '12 months to ' : ''}${periodWords(p.period)}` : null, when: p ? periodWords(p.period) : null, publisher: s.def.publisher_short, projection: false, k: p && p.value !== null ? k : -1 };
  });
  const lead = model.series.find((s) => s.status === 'ready' && s.def.kind === 'flow' && s.points[0]?.place.step);
  let shade = null;
  if (lead) {
    const k = pointAt(lead.points, at), j = k < 0 ? projectedAt(lead, at) : -1;
    const pl = k >= 0 ? lead.points[k].place : j >= 0 ? lead.projection.points[j].place : null;
    if (pl) shade = { x0: Math.max(pl.b0, model.domain[0]), x1: Math.min(pl.b1, model.domain[1]) };
  }
  const first = rows.find((r) => r.period);
  return { title: first?.when ?? first?.period ?? month(isoOf(at)), rows, shade };
}

// ---- A view whose lines are years or terms (spec §4.0; web/charts-by.js and web/charts-terms.js make its model) ------

const MONTHS_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** The calendar month (1 to 12) of month `m` of an axis: a fiscal axis starts in October. */
const calMonth = (axis, m) => (axis.kind === 'fy_month' ? ((m + 8) % 12) + 1 : m);
/** Days in calendar month `cm` of a year with 365 days: the words of a place across need no year. */
const daysIn = (cm) => new Date(Date.UTC(2001, cm, 0)).getUTCDate();
/**
 * A place across a view's axis in words (`axis`, model.x): its month ("Dec"), or for a series of days its day ("Dec 5").
 * Month m of the axis spans m − 0.5 to m + 0.5, a point sitting at the end of its month (or day). `edge` says which end of
 * a period the place is: 'start' (the period that begins there) or 'end' (the one that ends there).
 */
export function xWords(axis, x, edge = 'start') {
  // By president (spec §4.5): months since the month before each term, a quarter three of them for a quarterly series.
  if (axis.kind === 'term_month') { const step = axis.step ?? 1, k = Math.max(0, Math.round((edge === 'end' ? x - step / 2 : x + step / 2) / step)); return step === 3 ? `Quarter ${k}` : `Month ${k}`; }
  const m = Math.min(12, Math.max(1, edge === 'end' ? Math.ceil(x - 0.5 - 1e-9) : Math.floor(x - 0.5 + 1e-9) + 1)), cm = calMonth(axis, m);
  if (!axis.daily) return MON[cm - 1];
  const nd = daysIn(cm), frac = x - (m - 0.5);
  const d = Math.min(nd, Math.max(1, edge === 'end' ? Math.ceil(frac * nd - 1e-6) : Math.floor(frac * nd + 1e-6) + 1));
  return `${MON[cm - 1]} ${d}`;
}
/** The heading of a view's tooltip at `at`: "Through November" for running totals from October, else the month ("November") or the day ("Dec 5"). */
const viewTitle = (axis, at) => {
  if (axis.kind === 'term_month') { const step = axis.step ?? 1, k = Math.max(0, Math.round(at / step)), what = step === 3 ? 'quarter' : 'month'; return k === 0 ? `The ${what} before each term` : `${what === 'quarter' ? 'Quarter' : 'Month'} ${k} in office`; }
  if (axis.daily) return xWords(axis, at, 'start');
  const m = Math.min(12, Math.max(1, Math.floor(at - 0.5 + 1e-9) + 1)), name = MONTHS_FULL[calMonth(axis, m) - 1];
  return axis.kind === 'fy_month' ? `Through ${name}` : name;
};
/** The series a view draws: those with lines. */
const viewSeries = (model) => model.series.filter((s) => s.lines?.length);
/**
 * The tooltip of a view (spec §4.0, §4.1, §4.5): headed by the month, each line listed (`tip`, else the chips' lines: every
 * fiscal year, the last ten calendar years; By president, the terms drawn in a style of their own; and the line nearest
 * the pointer, `near`, which names a faint one), newest first, with its value there and its own period; only the panel
 * under the pointer's (`only`, a series id) where it is over one. Its rows carry the line (`line`), so the values pinned
 * open their own pop-ups.
 */
function viewTip(model, at, { near = null, only = null } = {}) {
  const drawn = viewSeries(model).filter((s) => !only || s.id === only), many = drawn.length > 1, rows = [];
  for (const s of drawn) for (const l of s.lines) {
    const close = Boolean(near && near.id === s.id && near.line === l.key);
    if (!(l.drawn && ((l.tip ?? l.listed) || close))) continue;
    const k = pointAt(l.points, at), p = k >= 0 ? l.points[k] : null;
    rows.push({ id: s.id, line: l.key, color: l.color, short: many ? `${s.def.short}, ${l.label}` : l.label, text: p && p.value !== null ? valueText(s.unit, p.value) : '—', period: p ? p.when ?? p.words : null, publisher: null, projection: false, k: p && p.value !== null ? k : -1, near: close });
  }
  return { title: viewTitle(model.x, at), rows, shade: null };
}
/** A view's table (spec §4.0): a row a month (or a day) in the axis's order, a column a line drawn, newest first. */
function viewTable(model, max) {
  const drawn = viewSeries(model), many = drawn.length > 1;
  const cols = drawn.flatMap((s) => s.lines.filter((l) => l.drawn).map((l) => ({ s, l })));
  const rows = new Map();
  cols.forEach(({ s, l }, c) => {
    for (const p of l.points) {
      if (!p.inRange || p.value === null) continue;
      if (!rows.has(p.slot)) rows.set(p.slot, { key: p.slot, period: p.slotWords, at: p.place.x, cells: cols.map(() => '—') });
      rows.get(p.slot).cells[c] = valueText(s.unit, p.value);
    }
  });
  const all = [...rows.values()].sort((a, b) => a.at - b.at);
  const what = model.x.kind === 'fy_month' ? 'running totals from October, a column a fiscal year' : model.x.kind === 'term_month' ? `change since the ${model.x.step === 3 ? 'quarter' : 'month'} before each term, a column a term` : 'change since the end of the year before, a column a year';
  return { head: [model.x.daily ? 'Day' : model.x.kind === 'term_month' ? 'In office' : 'Month', ...cols.map(({ s, l }) => (many ? `${s.def.short} ${l.label}` : l.label))], rows: all.slice(0, max), more: Math.max(0, all.length - max), caption: `${drawn.map((s) => s.def.short).join(', ')}: ${what}, newest first. The CSV has every row.` };
}
/** The period a drag across a view zooms to (zoomRange): snapped outward to the months (or days) of the lead series it touches, at least two of them; in the view's own units across (`x0`, `x1`), kept in the tab, never in the address. */
function viewRange(model, lo, hi) {
  const lead = viewSeries(model).find((s) => s.lines.some((l) => l.drawn && l.points.some((p) => p.inRange && p.value !== null)));
  if (!lead) return null;
  const seen = new Map();
  for (const l of lead.lines) if (l.drawn) for (const p of l.points) if (p.value !== null) seen.set(p.place.b0.toFixed(6), p.place);
  const touched = [...seen.values()].filter((pl) => pl.b0 < hi && pl.b1 > lo);
  if (touched.length < 2) return null;
  const x0 = Math.min(...touched.map((pl) => pl.b0)), x1 = Math.max(...touched.map((pl) => pl.b1));
  // The whole span, or every period of the lead (By president's first point is a month after x = 0, the month before each term).
  const ends = [...seen.values()], lo0 = Math.max(model.span[0], Math.min(...ends.map((pl) => pl.b0))), hi0 = Math.min(model.span[1], Math.max(...ends.map((pl) => pl.b1)));
  const all = x0 <= lo0 + 1e-9 && x1 >= hi0 - 1e-9;
  return { from: null, to: null, all, a: xWords(model.x, x0, 'start'), b: xWords(model.x, x1, 'end'), x0, x1 };
}

// ---- Zooming (spec §3.8) -----------------------------------------------------------------------------------------

/** What the page says when the period an address asks for lies wholly outside the chart's data. */
export const OUTSIDE = "The period asked for is outside this chart's data, so it shows all years.";
/** What the tooltip says while a drag covers too few of the lead series' points to zoom to. */
export const TOO_SHORT = 'Drag across a longer period to zoom';
/** How precisely a period is given: a year, a month or a day. */
const precisionOf = (key) => (/^\d{4}$/.test(key) ? 'year' : /^\d{4}-\d{2}$/.test(key) ? 'month' : 'day');
/** A day (a day number) in words, to the precision of a period: "2008", "Mar 2008", "Mar 5, 2008". */
const dayWords = (n, precision) => { const k = isoOf(n); return periodWords(precision === 'year' ? k.slice(0, 4) : precision === 'month' ? k.slice(0, 7) : k); };
/** The first and last day a zoomed chart shows, in words (`a`, `b`), to the precision of the period asked for (`key`). */
const zoomWords = (key, firstDay, lastDay) => ({ a: dayWords(firstDay, precisionOf(key)), b: dayWords(lastDay, precisionOf(key)) });
/** The series whose periods a zoom snaps to: the first chosen series with a point drawn in range, CBO's projected years included (a chart zoomed into CBO's band has no other). */
const drawnIn = (pts) => (pts ?? []).some((p) => p.inRange && p.value !== null);
const leadOf = (model) => model.series.find((s) => drawnIn(s.points) || drawnIn(s.projection?.points)) ?? null;

/** Which period of a frequency a value dated a day ends: the fiscal year (its own, where the file names it), quarter, month or year that holds the day. */
const HELD = {
  fiscal_year: (iso, p) => `FY${p.fy ?? (Number(iso.slice(5, 7)) >= 10 ? Number(iso.slice(0, 4)) + 1 : Number(iso.slice(0, 4)))}`,
  quarter: (iso) => `${iso.slice(0, 4)}-Q${Math.ceil(Number(iso.slice(5, 7)) / 3)}`,
  month: (iso) => iso.slice(0, 7),
  year: (iso) => iso.slice(0, 4),
};
/**
 * The first day and the day after the last of the period a point of the lead series stands for, which a drag snaps
 * outward to (spec §3.8): its own (`place.b0`, `place.b1`), except that a value dated a day of a series that is not daily
 * or weekly stands for the period of its frequency that holds the day (debt at the end of a fiscal year, a quarter's or a
 * month's level), so a drag across part of that period takes all of it (W6: "Zoom to Oct 2007 – Sep 2012").
 */
function heldBy(lead, p) {
  const pl = p.place, key = pl.date ? HELD[lead.def.frequency]?.(p.period, p) : null, b = key ? periodBounds(key) : null;
  if (!b) return pl;
  const b0 = dayOf(b.start), b1 = dayOf(b.end) + 1;
  return b0 <= pl.b0 && pl.b0 < b1 ? { b0, b1 } : pl;
}

/**
 * The period a drag across the chart from day `a` to day `b` zooms to (spec §3.8), or null where it holds fewer than two
 * of the lead series' points (a shorter drag changes nothing). The period snaps outward to the first and last day of
 * the lead series' periods the drag touches (heldBy: `place.b0` and `place.b1`, or for a value dated a day that ends a
 * longer period, that period; CBO's projected years included: a fiscal year before 1977 snaps to July–June; an end
 * beyond the lead's first or last period stays where it is), and is written as days (YYYY-MM-DD) for a daily or weekly
 * series, else as months (YYYY-MM: `from` the start's month, `to` the end's). Returns { from, to, a, b, x0, x1 }: `a`
 * and `b` its two ends in words, `x0` and `x1` the same ends across the chart (in days here; a view with another axis
 * keeps its zoom so); `from` and `to` are null where it covers the whole span, which is all years.
 */
export function zoomRange(model, a, b) {
  if (model.x) return viewRange(model, Math.min(a, b), Math.max(a, b));
  const lo = Math.min(a, b), hi = Math.max(a, b), lead = leadOf(model);
  if (!lead) return null;
  const pts = [...lead.points, ...(lead.projection?.points ?? [])].filter((p) => p.value !== null).map((p) => heldBy(lead, p));
  const touched = pts.filter((p) => p.b0 < hi && p.b1 > lo);
  if (touched.length < 2) return null;
  // Each end snaps outward to the period it falls in. An end before the lead's first period or after its last (another
  // series chosen reaches further, or a part of its file is not loaded) has none to snap to, and stays where it is.
  let b0 = Math.min(...touched.map((p) => p.b0)), b1 = Math.max(...touched.map((p) => p.b1));
  if (lo < Math.min(...pts.map((p) => p.b0))) b0 = lo;
  if (hi > Math.max(...pts.map((p) => p.b1))) b1 = hi;
  const key = (n) => (['day', 'week'].includes(lead.def.frequency) ? isoOf(n) : isoOf(n).slice(0, 7));
  const from = key(b0), to = key(Math.ceil(b1) - 1);
  const all = dayOf(periodBounds(from).start) <= model.span[0] && dayOf(periodBounds(to).end) + 1 >= model.span[1];
  return { from: all ? null : from, to: all ? null : to, a: periodWords(from), b: periodWords(to), x0: b0, x1: b1 };
}

/**
 * The period a key on the chart zooms to from the keyboard's point `at` (spec §3.8): `factor` 0.5 (`+`) halves the
 * period on show around it, kept inside it; 2 (`-`) doubles it, kept inside the series' days, up to all of them. Each is
 * snapped as a drag is (zoomRange), and null where it would hold fewer than two of the lead series' points.
 */
export function zoomStep(model, at, factor) {
  const [d0, d1] = model.domain, [lo, hi] = factor < 1 ? model.domain : model.span;
  const w = Math.min(hi - lo, (d1 - d0) * factor);
  let a = Math.min(hi, Math.max(lo, at)) - w / 2, b = a + w;
  if (a < lo) { b += lo - a; a = lo; }
  if (b > hi) { a -= b - hi; b = hi; }
  return zoomRange(model, a, b);
}

/**
 * The button that shows all years again, while the chart is zoomed (spec §3.8): its words, "Mar 2008 – Jun 2012 · Show
 * all" (on a phone "Mar 2008–Jun 2012 ×"), and its name, "Show all years. The chart shows Mar 2008 to Jun 2012."; null
 * while the chart shows all years.
 */
export function allWords(model, narrow = false) {
  const z = model.zoom;
  return z ? { text: narrow ? `${z.a}–${z.b} ×` : `${z.a} – ${z.b} · Show all`, label: `Show all ${model.x ? 'months' : 'years'}. The chart shows ${z.a} to ${z.b}.` } : null;
}

// ---- The pop-up of a point ----------------------------------------------------------------------------------------

/** The request that returns a source's row, as a line: method, address and, for BLS, the body naming only that series. */
export const requestText = (src) => (src?.request ? `${src.request.method} ${src.request.url}${src.request.body ? ` with the body ${JSON.stringify(src.request.body)}` : ''}` : null);
const isMoney = (src) => /dollars/.test(src?.published_as ?? '');
/** A published value in words, exactly, and its text as published: "Exactly $6,548,000,000.00 (published in millions of dollars: 6548)". */
export function publishedWords(src, raw, text, unit) {
  // A figure made of several published rows (a sum of Table 9's lines) has no one text: the request returns its rows.
  if (text === null || text === undefined) return isMoney(src) ? `Exactly ${exact(raw)}, made of the published rows the request returns` : valueText(unit, raw);
  if (isMoney(src)) return `Exactly ${exact(raw)} (published ${src.published_as === 'dollars' ? 'as' : `in ${src.published_as}:`} ${text})`;
  return `${valueText(unit, raw, text)} (published ${src?.published_as ? `in ${src.published_as}: ` : 'as '}${text})`;
}
/**
 * A published input of a calculation, exactly, so that the sum shown works out: money to the cent (chained dollars too),
 * a count in whole units, anything else as its publisher printed it.
 */
export function inputWords(def, raw, text) {
  if (isMoneyUnit(def)) return exact(raw);
  if (def.unit?.key === 'usd_chained_2017') return `${exact(raw)} in chained 2017 dollars`;
  if (def.unit?.key === 'persons') return `${raw < 0 ? MINUS : ''}${Math.abs(raw).toLocaleString('en-US', { maximumFractionDigits: 20 })}`;
  return valueText(unitOf(def, 'published', 'dollars'), raw, text);
}
/** Whether a series is in dollars (of each year), whose values can be given exactly to the cent. */
const isMoneyUnit = (def) => def.unit?.key === 'usd';
/** A calculated value as worked out, before it is rounded for the chart: money to the cent, anything else to ten significant figures. */
function workedOut(unit, v) {
  switch (unit.key) {
    case 'usd': return exact(v);
    case 'share': return `${trim(v * 100)}% of GDP`;
    case 'percent': case 'yoy': case 'pct_change': return `${trim(v)}%`;
    case 'percentage_points': case 'pp_change': return `${trim(v)} points`;
    default: return String(trim(v));
  }
}
/** Where a published value comes from: who, which table, line, row, column or code, the publisher's page and the saved file. */
export function sourceWords(src) {
  const where = [src.table && !String(src.title ?? '').includes(`Table ${src.table}`) ? `Table ${src.table}` : null, src.line ? `line ${src.line}` : null, src.row !== null && src.row !== undefined ? `row ${src.row}` : null, src.column && src.column !== src.code ? `column “${src.column}”` : null, src.code ? `code ${src.code}` : null].filter(Boolean).join(', ');
  return [`${src.publisher}, ${src.title}${where ? `, ${where}` : ''}${src.date ? `, of ${day(src.date)}` : ''} · `, ...(src.page ? [link(src.page, "the publisher's page ↗"), ' · '] : []), saved(src.raw_path, 'the saved file ↗')];
}
/** The source of each input of a calculated point: the point's own for the first; for the others the next source in the file where it is another row (another series or publisher), else the same. */
export function inputSource(d, k, j) {
  const first = d.sources[d.refs[k]];
  if (j === 0) return first;
  const next = d.sources[d.refs[k] + j];
  return next && (next.source !== first.source || next.code !== first.code || next.column !== first.column) ? next : first;
}

/**
 * The pop-up of point `k` of a series (spec §8.5), or of CBO's projected point `k` (`projection`). A point Treasury
 * published that a year's own file holds (`source.figure`) is that figure's pop-up, as everywhere on the site, once
 * `file` (that year's file) is handed in; a point from OMB's Historical Tables (`source.cell`) is OMB's, from `H`
 * (history.json). Any other: the title, the value as drawn, chips for the period, the adjustment and the marks, what
 * the series is, the value as published and its source, the request that returns it, and the series' FRED id as a link
 * only. A calculated point (index, change, a spread, a converted amount) says how, and from what.
 */
export function pointSheet(model, id, k, { file = null, H = null, projection = false } = {}) {
  const s = model.series.find((x) => x.id === id);
  if (projection) return { ...s.projection.tail.sheet(k), color: s.color };
  const d = s.data, p = s.points[k], src = d.sources[d.refs[k]] ?? {}, def = s.def;
  // A 12-month total: its 12 months, each with its request (web/charts-by.js).
  if (p.calc?.kind === 'sum12') return twelveSheet(s, p);
  const label = `${def.title}, ${periodWords(p.period)}`;
  const calc = calcWords(model, s, p);
  // OpenGov's own points: the pop-up the rest of the site gives them.
  const f = src.figure && file?.figures?.[src.figure.id];
  if (f && Math.round(f.value * 100) === Math.round(p.raw * 100)) return { label, color: s.color, value: p.raw, amountText: pointText(s, p), desc: f.desc ?? def.info?.what ?? null, src: sourceOf(file, f), conv: calc, chips: chipsOf(def, p) };
  const cell = src.cell && H ? cellOf(H, src.cell) : null;
  if (cell) return { label, color: s.color, value: p.raw, amountText: pointText(s, p), desc: def.info?.what ?? null, src: [`${def.measure} · `, ...ombSrc(H, cell)], conv: calc, chips: chipsOf(def, p) };
  const inputs = d.inputs?.[k];
  // A value OpenGov calculated from published ones (a spread, the Federal Reserve's holdings, a fiscal year's GDP): the
  // value exactly, then how, then each input as published, with its source and the request that returns it.
  const made = inputs ? [`Calculated by OpenGov: ${def.calc?.how ?? 'from the values below'}. `, ...inputs.flatMap(([iid, ip, itext], j) => { const isrc = inputSource(d, k, j); return [h2line(`${model.defs?.get(iid)?.title ?? iid}, ${periodWords(ip)}: ${itext}${isrc?.published_as ? ` (${isrc.published_as})` : ''} as published · `, sourceWords(isrc), requestText(isrc))]; })] : null;
  const restated = p.restated ? restatedWords(s, p) : null;
  return {
    label, color: s.color, value: p.value, amountText: pointText(s, p), chips: chipsOf(def, p),
    desc: def.info?.what ?? null,
    src: [`${def.measure} · `, made ? `${isMoneyUnit(def) ? `Exactly ${exact(p.raw)}` : workedOut(unitOf(def, 'published', 'dollars'), p.raw)} · ` : `${publishedWords(src, p.raw, p.text, unitOf(def, 'published', 'dollars'))}${def.sign === -1 ? ', which the publisher prints with the opposite sign' : ''} · `, ...(made ?? sourceWords(src)), ...(restated ?? []), ...(def.fred_id ? [' · ', link(`https://fred.stlouisfed.org/series/${encodeURIComponent(def.fred_id)}`, `Also on FRED as ${def.fred_id} ↗`)] : [])],
    req: requestText(src), reqNote: 'The request that returns it',
    conv: calc,
  };
}
/** A line of a source made of several: words, then parts, then the request for the row. */
const h2line = (words, parts, req) => h('span', { class: 'line' }, words, ...parts, ...(req ? [` · ${req}`] : []));
/** The chips of a point: its period, its adjustment, and whether it is preliminary, an estimate or later restated. */
function chipsOf(def, p) {
  return [periodChip(p.period), def.unit?.adjustment ? def.unit.adjustment.charAt(0).toUpperCase() + def.unit.adjustment.slice(1) : null, p.mark === 'preliminary' ? 'Preliminary' : p.mark === 'estimate' ? 'Estimate' : null, p.restated ? 'Restated later' : null].filter(Boolean);
}
/**
 * What a later statement prints for a point (`p`: its `restated`, `raw` and `period`), beside the one drawn, with the
 * request for its row; `keeps` says which figure the chart uses (Year by year's running totals add the year's own).
 */
export function restatedWords(s, p, keeps = "the chart keeps the figure of the year's own statement") {
  const r = p.restated, rs = s.data.sources[r.ref] ?? {}, diff = (Math.round(r.value * 100) - Math.round(p.raw * 100)) / 100;
  const show = money(r.value) === money(p.raw) ? exact : money;
  return [` · ${rs.title ?? 'A later statement'} of ${rs.date ? month(rs.date) : 'a later month'} prints ${periodWords(p.period)} as ${show(r.value)} (published as ${r.text}), ${show(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'}; ${keeps} · `, ...(rs.request ? [link(rs.request.url, 'see that row ↗')] : [])];
}
/** How a calculated point was worked out, for the pop-up's last line: { made } (the amount at its top is already as drawn). */
function calcWords(model, s, p) {
  if (!p.calc) return null;
  const d = s.data, input = (k) => inputWords(s.def, d.values[k], d.texts[k]);
  if (p.calc.kind === 'convert') return { made: p.calc.conv.made };
  // Each input exactly as published (money to the cent), and the result as worked out, before the chart rounds it.
  if (p.calc.kind === 'index') { const b = p.calc.base; return { made: [`Calculated by OpenGov: ${input(p.k)} (${periodWords(p.period)}) ÷ ${input(b)} (${periodWords(d.periods[b])}, the first point of the base year) × 100 = ${workedOut(s.unit, p.value)}. Both are published values · `, saved(d.sources[d.refs[b]]?.raw_path ?? '', 'the base point\'s saved file ↗')] }; }
  if (p.calc.kind === 'yoy') { const j = p.calc.prior; return { made: [`Calculated by OpenGov: (${input(p.k)} (${periodWords(p.period)}) ÷ ${input(j)} (${periodWords(d.periods[j])}, a year before) − 1) × 100 = ${workedOut(s.unit, p.value)}. Both are published values · `, saved(d.sources[d.refs[j]]?.raw_path ?? '', 'the earlier point\'s saved file ↗')] }; }
  return null;
}
/** The OMB cell a source names in history.json: a '/' path under the year's `omb` ('receipts', 'functions/function.energy', 'debt/public'). */
function cellOf(H, cell) {
  let at = H?.years?.find((y) => y.fiscal_year === cell.fiscal_year)?.omb ?? null;
  for (const part of String(cell.key).split('/')) at = at?.[part] ?? null;
  return at && typeof at === 'object' && 'text' in at ? at : null;
}
/**
 * A point as an amount the page can draw as a button: { text, sheet(file) }, with `load` (the fiscal year whose own file
 * the pop-up needs) where the point is one of Treasury's figures; null for a point not drawn.
 */
export function pointPart(model, id, k, { H = null, projection = false, line = null } = {}) {
  // A view whose lines are years or terms: the line's point, whose pop-up its model makes (web/charts-by.js, web/charts-terms.js).
  if (model.x) return model.partOf?.(id, line, k) ?? null;
  const s = model.series.find((x) => x.id === id);
  if (!s) return null;
  if (projection) { const p = s.projection?.points[k]; return p && p.value !== null ? { text: valueText(s.unit, p.value), sheet: () => pointSheet(model, id, k, { projection: true }) } : null; }
  const p = s.points[k];
  if (!p || p.value === null) return null;
  if (p.calc?.kind === 'sum12') return { text: pointText(s, p), sheet: () => pointSheet(model, id, k) };
  const src = s.data.sources[s.data.refs[k]], fy = src?.figure ? Number(/(\d{4})\.json$/.exec(src.figure.file)?.[1]) : null;
  return { text: pointText(s, p), ...(fy ? { load: fy } : {}), sheet: (file = null) => pointSheet(model, id, k, { file, H }) };
}
/** The amount of a fiscal year not over, from the series' file (`in_progress`), as a button: its pop-up is the source it names. */
export function inProgressPart(model, id, { H = null } = {}) {
  const s = model.series.find((x) => x.id === id), ip = s?.def.in_progress;
  if (!ip) return null;
  const src = s.data?.sources?.[ip.ref] ?? null, fy = src?.figure ? Number(/(\d{4})\.json$/.exec(src.figure.file)?.[1]) : null;
  const sheet = (file = null) => {
    const f = src?.figure && file?.figures?.[src.figure.id];
    if (f) return { label: `${s.def.title}, FY${ip.fiscal_year} so far`, color: s.color, value: f.value, desc: f.desc, src: sourceOf(file, f) };
    return { label: `${s.def.title}, FY${ip.fiscal_year} so far`, color: s.color, value: ip.value, desc: `Fiscal year ${ip.fiscal_year} through ${month(`${ip.through}-01`)}: not a whole year, so it is not drawn.`, src: src ? [`${publishedWords(src, ip.value, ip.text, unitOf(s.def, 'published', 'dollars'))} · `, ...sourceWords(src)] : null, req: requestText(src), reqNote: 'The request that returns it' };
  };
  return { text: money(ip.value), ...(fy ? { load: fy } : {}), sheet };
}

// ---- The table and the CSV ---------------------------------------------------------------------------------------

/** The rows drawn, in range: each series' points with a value, then CBO's, as { s, p, projection }. */
function drawnRows(model) {
  const out = [];
  for (const s of model.series) {
    for (const p of s.points) if (p.inRange && p.value !== null) out.push({ s, p, projection: false });
    for (const p of s.projection?.points ?? []) if (p.inRange && p.value !== null) out.push({ s, p, projection: true });
  }
  return out;
}
/**
 * The table under the chart, the reader's way through it without the picture: a row per period, newest first, a column
 * per series (its value as drawn, or "—"), at most `max` rows; `more` says how many are left out (they are in the CSV).
 * A column of 12-month totals is headed "{short} (12-month totals)".
 */
export function tableOf(model, max = 500) {
  if (model.x) return viewTable(model, max);
  const rows = new Map();
  for (const { s, p, projection } of drawnRows(model)) {
    const key = `${p.period}${projection ? ' (CBO)' : ''}`;
    if (!rows.has(key)) rows.set(key, { key, period: `${periodWords(p.period)}${projection ? ', CBO projection' : ''}`, at: p.place.b1 + (projection ? 0.5 : 0), cells: model.series.map(() => '—') });
    rows.get(key).cells[model.series.indexOf(s)] = projection ? valueText(s.unit, p.value) : pointText(s, p);
  }
  const all = [...rows.values()].sort((a, b) => b.at - a.at);
  // A series drawn as 12-month totals says so in its column (and so in the caption, which names the columns): its cells
  // are the totals to each month, not the month's own value.
  return { head: ['Period', ...model.series.map((s) => (s.sum12 ? `${s.def.short} (12-month totals)` : s.def.short))], rows: all.slice(0, max), more: Math.max(0, all.length - max) };
}

const CSV_HEAD = ['series_id', 'series_title', 'publisher', 'publisher_code', 'measure', 'period', 'period_start', 'period_end', 'kind', 'value_published', 'text_published', 'unit_published', 'transform', 'show', 'value_shown', 'unit_shown', 'calculation', 'source_url', 'request', 'saved_file', 'line'];
const cell = (v) => { const x = v === null || v === undefined ? '' : String(v); return /[",\n\r]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
const plain = (parts) => (parts ?? []).map((x) => (typeof x === 'string' ? x : x?.textContent ?? '')).join('').trim();
/**
 * The CSV of what is drawn (spec §8.6, and §4.0 of the navigation spec): one row per series and point drawn, in range,
 * CBO's projected points marked `projection`; its last column, `line`, empty in Over time. A 12-month total is `calculated`,
 * its `transform` sum12, `value_published` its month's own value and `calculation` the 12 months it adds (§4.2). In a view
 * whose lines are years or terms, a row per point of each line drawn: `kind` calculated, `transform` year or president,
 * `value_published` the period's own published value, `value_shown` the running total or the change, `calculation` its
 * inputs, and `line` the year (FY2026, 2025) or the term (obama-2009).
 */
export function csvOf(model) {
  const out = [CSV_HEAD.join(',')];
  if (model.x) {
    for (const s of viewSeries(model)) for (const l of s.lines) {
      if (!l.drawn) continue;
      for (const p of l.points) {
        if (!p.inRange || p.value === null) continue;
        const b = periodBounds(p.period), src = p.src ?? {};
        out.push([s.id, s.def.title, src.publisher ?? s.def.publisher, s.def.code ?? src.code ?? '', s.def.measure, p.period, b.start, b.end, 'calculated', p.raw, p.text ?? '', src.published_as ?? '', model.t, 'dollars', csvNumber(s.unit, p.value), s.unit.csv ?? CSV_UNIT[s.unit.key] ?? s.unit.label, p.calcText ?? '', src.page ?? src.request?.url ?? '', requestText(src) ?? '', src.raw_path ?? '', l.key].map(cell).join(','));
      }
    }
    return `${out.join('\r\n')}\r\n`;
  }
  for (const { s, p, projection } of drawnRows(model)) {
    const b = periodBounds(p.period);
    if (projection) {
      // CBO publishes billions of dollars, and its own shares of its projected GDP in percent.
      const v = s.projection.tail.v, key = s.def.projection.key, share = model.mode === 'share';
      const pub = v.series?.[share ? `${key}_share` : key], text = pub?.values?.find((x) => x.fiscal_year === p.fy)?.text ?? '';
      out.push([s.id, s.def.title, 'Congressional Budget Office', pub?.variable ?? key, `CBO projection (${s.projection.label}), if the laws in place then do not change: not money spent`, p.period, b.start, b.end, 'projection', share ? trim(p.value * 100) : p.dollars, text, share ? 'percent of GDP' : 'billions of dollars', model.t, model.mode, csvNumber(s.unit, p.value), CSV_UNIT[s.unit.key] ?? s.unit.label, share ? "CBO's own share of its projection of GDP" : '', v.url ?? '', v.url ? `GET ${v.url}` : '', v.raw_path ?? '', ''].map(cell).join(','));
      continue;
    }
    // A 12-month total (spec §4.2): `transform` sum12, the month's own published value beside the total, and the 12 months it adds.
    const sum12 = p.calc?.kind === 'sum12';
    const src = s.data.sources[s.data.refs[p.k]] ?? {}, calc = sum12 ? p.calcText : p.calc ? plain(calcWords(model, s, p)?.made ?? []) : s.data.inputs?.[p.k] ? `Calculated by OpenGov: ${s.def.calc?.how ?? ''}` : '';
    const kind = p.calc || s.def.origin === 'calculated' ? 'calculated' : 'actual';
    out.push([s.id, s.def.title, src.publisher ?? s.def.publisher, s.def.code ?? src.code ?? '', s.def.measure, p.period, b.start, b.end, kind, p.raw, p.text ?? '', src.published_as ?? '', sum12 ? 'sum12' : model.t, s.converted ? model.mode : 'dollars', csvNumber(s.unit, p.value), sum12 ? 'dollars over the 12 months to each month' : CSV_UNIT[s.unit.key] ?? s.unit.label, calc, src.page ?? src.request?.url ?? '', requestText(src) ?? '', src.raw_path ?? '', ''].map(cell).join(','));
  }
  return `${out.join('\r\n')}\r\n`;
}
/** The name of the CSV file: opengov-{chart|year|president}-{ids}-{from}-{to}.csv, a view's years (its first and last line's: a year, or the year a term began) where its lines are years or terms. */
export const csvName = (model) => (model.x
  ? `opengov-${model.view}-${viewSeries(model).map((s) => s.id).join('+') || 'none'}-${model.years?.[0] ?? 'none'}-${model.years?.[1] ?? 'none'}.csv`
  : `opengov-chart-${model.series.map((s) => s.id).join('+') || 'none'}-${yearOfDay(model.domain[0])}-${yearOfDay(model.domain[1] - 1)}.csv`);

// ---- Where everything goes ---------------------------------------------------------------------------------------

/** The size of the words of the chart (the stylesheet's `#ch-plot text`). */
export const CH_TEXT = 12;
const ROW = 16; // a row of words over a panel
const GAP = 18; // between two panels
const BOTTOM = 26; // the years under the last panel

/** The changes of source of a panel's series, and CBO's band where its series are projected. */
const marksOf = (model, pn) => [...model.seams.filter((m) => m.ids.some((id) => pn.ids.includes(id))).map((m) => ({ ...m, band: false })), ...(model.band?.ids.some((id) => pn.ids.includes(id)) ? [{ ...model.band, left: null, band: true }] : [])];
/** On a phone (a chart under 760 pixels wide), the names of a panel's series, in their colours, in rows over it: each { id, color, words, row, x } (x where its swatch starts). */
const SWATCH = 16;
function keysOf(model, pn, width) {
  if (width >= 760) return [];
  let row = 0, x = 2;
  // In a view whose lines are years or terms, the lines labelled (the newest, the one before and those marked), in their styles.
  const named = model.x
    ? model.series.filter((s) => pn.ids.includes(s.id)).flatMap((s) => s.lines.filter((l) => l.drawn && l.labelled).map((l) => ({ id: s.id, line: l.key, color: l.color, opacity: l.opacity, words: l.label })))
    : model.series.filter((s) => pn.ids.includes(s.id)).map((s) => ({ id: s.id, color: s.color, words: s.def.short }));
  return named.map((n) => {
    const words = fit(n.words, width - SWATCH - 6), w = SWATCH + textWidth(words, CH_TEXT);
    if (x > 2 && x + w > width - 2) { row++; x = 2; }
    const k = { ...n, words, row, x };
    x += w + 14;
    return k;
  });
}
/** A panel's unit in one row, or in two where it does not fit (split at its last " · "), each cut to fit. */
const unitLines = (label, width) => { const room = width - 8; if (textWidth(label, CH_TEXT) <= room || !label.includes(' · ')) return [fit(label, room)]; const at = label.lastIndexOf(' · '); return [fit(label.slice(0, at), room), fit(label.slice(at + 3), room)]; };
/**
 * A view's unit (its series named in it) in as many rows as it needs: whole where it fits, else a row each part between
 * " · ", a part too long for a row split in two after as many words as fit (one fewer where a word would be left alone),
 * each row cut to fit.
 */
const viewLines = (label, width) => {
  const room = width - 8;
  if (textWidth(label, CH_TEXT) <= room) return [label];
  return label.split(' · ').flatMap((part) => {
    const words = part.split(' ');
    if (textWidth(part, CH_TEXT) <= room || words.length < 2) return [fit(part, room)];
    let n = 1;
    while (n < words.length - 1 && textWidth(words.slice(0, n + 1).join(' '), CH_TEXT) <= room) n++;
    if (n === words.length - 1 && n > 1) n--;
    return [fit(words.slice(0, n).join(' '), room), fit(words.slice(n).join(' '), room)];
  });
};
/** The rows of a panel's unit: Over time's (unitLines), or a view's (viewLines). */
const labelLines = (model, label, width) => (model.x ? viewLines(label, width) : unitLines(label, width));
/** The rows of words over each panel: its unit; on a phone, the names of its series; one for each change of source and for CBO's band. */
/** The rows of who held office over the first panel (spec §4.4), in pixels: none while they are not drawn. */
const ribbonsOver = (model, width) => (model.gov?.drawn ? ribbonBlock(width < 760) : 0);
const topsOf = (model, width) => (model.panels.length ? model.panels : [{ ids: [], label: '' }]).map((pn, i) => { const keys = keysOf(model, pn, width); return ROW * (labelLines(model, pn.label, width).length + (keys.length ? keys.at(-1).row + 1 : 0) + marksOf(model, pn).length) + 8 + (i === 0 ? ribbonsOver(model, width) : 0); });

/**
 * How big the chart of `model` is for a page `pageWidth` wide in a window `windowHeight` high (spec §8.1 and §3.2 of the
 * navigation spec): as wide as the main column, less from 1100 pixels what the list beside it takes (`side`: the open
 * list's, or the rail's while it is collapsed); clamp(360, window − 200, 760) high from 1100 pixels, else 60% of the
 * window and at least 300; and never less than 120 pixels a panel, with the rows of words over each (in a view, tall
 * enough for the labels of its lines 14 pixels apart, and a row for By president's words under its months).
 */
export function chartSize(pageWidth, windowHeight, model, { side = 0 } = {}) {
  const page = Math.max(340, pageWidth), gutter = Math.min(44, Math.max(16, page * 0.03));
  const wide = page >= 1100;
  const width = Math.round(Math.min(1440, page) - 2 * gutter - (wide ? side : 0));
  const height = Math.round(wide ? Math.min(760, Math.max(360, windowHeight - 200)) : Math.max(300, windowHeight * 0.6));
  const tops = topsOf(model, width), n = tops.length;
  // A view's labels sit beside its lines, 14 pixels apart: a panel is tall enough for all of them (By president marks a
  // party's many terms). On a phone they are named over the panel instead.
  const named = (pn) => model.series.filter((sr) => pn.ids.includes(sr.id)).flatMap((sr) => (sr.lines ?? []).filter((l) => l.drawn && l.labelled && l.points.some((p) => p.inRange && p.value !== null))).length;
  const per = model.x && width >= 760 ? Math.max(120, ...model.panels.map((pn) => 14 * named(pn) + 4)) : 120;
  return { width, height: Math.max(height, Math.ceil(tops.reduce((a, b) => a + b, 0) + n * per + GAP * (n - 1) + BOTTOM + (model.x?.title ? ROW : 0))) };
}

/**
 * The value range of a panel and its step: round steps around what it draws (1, 2 or 5 times a power of ten, about
 * `count` of them), from zero where its axis includes zero, with room for 100 on an index. [low, high, step].
 */
function rangeOf(values, { zero, hundred }, count = 4) {
  let lo = values.length ? Math.min(...values) : 0, hi = values.length ? Math.max(...values) : 1;
  if (zero) { lo = Math.min(0, lo); hi = Math.max(0, hi); }
  if (hundred && values.length) { lo = Math.min(lo, 100); hi = Math.max(hi, 100); }
  if (!(hi > lo)) { const pad = Math.abs(hi) * 0.1 || 1; lo -= zero && lo === 0 ? 0 : pad; hi += pad; }
  // The step that gives the number of steps nearest `count`, the larger where two are as near.
  const steps = [niceStep(hi - lo, count + 2), niceStep(hi - lo, count + 1), niceStep(hi - lo, count), niceStep(hi - lo, Math.max(2, count - 1))];
  const n = (st) => Math.ceil(hi / st - 1e-9) - Math.floor(lo / st + 1e-9);
  const step = [...new Set(steps)].sort((a, b) => Math.abs(n(a) - count) - Math.abs(n(b) - count) || b - a)[0];
  return [Math.floor(lo / step + 1e-9) * step, Math.ceil(hi / step - 1e-9) * step, step];
}
/** The amounts up the side of a panel: every `step` from `lo` to `hi`, each step doubled (or more) until no two are closer than `gap` pixels. */
function ticksOf(f, lo, hi, step, gap = 18) {
  let k = 1;
  while (Math.abs(f.y(lo) - f.y(lo + step * k)) < gap && k < 1000) k = k < 2 ? 2 : k < 5 ? 5 : k * 2;
  const out = [];
  for (let i = 0; lo + i * step * k <= hi + step * 1e-9; i++) { const value = Number((lo + i * step * k).toPrecision(12)); out.push({ value, y: f.y(value) }); }
  return out;
}
/** At most one value per pixel column, keeping the lowest and highest of each column and the first and last points (spec §8.4). Points are { x (pixels), y, … }, in order. */
export function envelope(points, left, right) {
  const cols = Math.max(1, Math.ceil(right - left));
  const drawn = points.filter((p) => p.y !== null);
  if (drawn.length <= cols) return points;
  const out = [], byCol = new Map();
  for (const p of points) {
    if (p.y === null) { out.push(p); continue; }
    const c = Math.min(cols - 1, Math.max(0, Math.floor(p.x - left)));
    if (!byCol.has(c)) { byCol.set(c, { lo: p, hi: p, at: out.length }); out.push(null); continue; }
    const b = byCol.get(c);
    if (p.y > b.lo.y) b.lo = p; // lower on the page is the smaller value
    if (p.y < b.hi.y) b.hi = p;
  }
  const kept = [], at = new Map([...byCol.values()].map((b) => [b.at, b]));
  for (const [k, p] of out.entries()) {
    if (p) { kept.push(p); continue; }
    const b = at.get(k);
    const pair = b.lo === b.hi ? [b.lo] : [b.lo, b.hi].sort((a, z) => a.i - z.i);
    kept.push(...pair);
  }
  const first = drawn[0], last = drawn.at(-1);
  if (!kept.includes(first)) kept.unshift(first);
  if (!kept.includes(last)) kept.push(last);
  return kept.sort((a, z) => a.i - z.i);
}

/** Words cut to fit `px` pixels at the chart's size, with an ellipsis. */
const fit = (words, px) => { if (textWidth(words, CH_TEXT) <= px) return words; let n = Math.max(1, Math.floor(px / (0.63 * CH_TEXT)) - 1); return `${words.slice(0, n).trimEnd()}…`; };

/**
 * Where everything in the chart goes, for a chart `width` by `height` (chartSize): the panels stacked on one time axis
 * (each its own frame, amounts up its side, its unit at its top left), the years along the bottom, each line in runs
 * (a flow as steps; CBO's dashed), every point drawn in pixels, a label at the right end of each line (in the right
 * margin, spread so that none touch; on a phone inside the plot, clear of the lines), the hairline and words of each
 * change of source over the panels of the series it belongs to, and CBO's band. `at(px)` is the day at a place across.
 * `texts` are the words drawn, each { text, x, y, anchor }, for the tests to measure.
 */
export function chartGeometry(model, width, height) {
  if (model.x) return viewGeometry(model, width, height);
  const [d0, d1] = model.domain, n = Math.max(1, model.panels.length), narrow = width < 760;
  // Each panel's changes of source, and CBO's band, have a row of words of their own over it.
  const marks = model.panels.map((pn) => marksOf(model, pn)), tops = topsOf(model, width), keys = model.panels.map((pn) => keysOf(model, pn, width));
  const keyRows = keys.map((k) => (k.length ? k.at(-1).row + 1 : 0)), units = model.panels.map((pn) => unitLines(pn.label, width));
  const plotTotal = height - tops.reduce((a, b) => a + b, 0) - BOTTOM - GAP * (n - 1);
  const ph = Math.max(60, plotTotal / n);
  // About one amount up the side every 60 pixels, never closer than a row of words.
  const tickCount = Math.max(4, Math.min(8, Math.floor(ph / 60)));
  // The values each panel draws, in range: its points, and CBO's.
  const panelValues = model.panels.map((pn) => model.series.filter((s) => pn.ids.includes(s.id)).flatMap((s) => [...s.points.filter((p) => p.inRange && p.value !== null).map((p) => p.value), ...(s.projection?.points ?? []).filter((p) => p.inRange && p.value !== null).map((p) => p.value)]));
  // A log panel (spec §4.3) runs out to the 1, 2 or 5 times a power of ten around what it draws, with its amounts at those
  // marks; a linear one to its round steps. Both are fitted to the points in range, so a zoom gives them afresh.
  const ranges = model.panels.map((pn, i) => (pn.log ? (panelValues[i].length ? logRange(panelValues[i]) : [1, 10]) : rangeOf(panelValues[i], pn, tickCount)));
  const ticksIn = (pn, f, [lo, hi, step]) => (pn.log ? logTicks(f, lo, hi) : ticksOf(f, lo, hi, step));
  // The left margin holds the widest amount up the side; the right, on a wide screen, the labels at the ends of the lines.
  const tickTexts = model.panels.map((pn, i) => {
    if (!panelValues[i].length) return [];
    const [lo, hi] = ranges[i], fake = pn.log ? { y: (v) => ph * (1 - (Math.log10(v) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo))) } : { y: (v) => ph * (1 - (v - lo) / (hi - lo || 1)) };
    return ticksIn(pn, fake, ranges[i]).map((t) => axisText(pn.unit, t.value));
  });
  // Who held office (spec §4.4): the rows' names sit in the left margin too, in the ribbons' own size.
  const rb = ribbonsOver(model, width), ribSize = narrow ? RIBBON.phoneSize : RIBBON.size;
  const left = Math.max(30, ...tickTexts.flat().map((w) => textWidth(w, CH_TEXT) + 10), ...(rb ? ROWS.map((r) => textWidth(narrow ? r.short : r.name, ribSize) + 10) : []));
  const labelled = model.series.filter((s) => s.points.some((p) => p.inRange && p.value !== null) || s.projection?.points.some((p) => p.inRange && p.value !== null));
  const right = narrow || !labelled.length ? 10 : Math.min(textWidth('x'.repeat(24), CH_TEXT) + 12, Math.max(...labelled.map((s) => textWidth(s.def.short, CH_TEXT))) + 12);
  const frames = timeFrame({ width, margin: { l: left, r: right }, tops, height: ph, gap: GAP, x: [d0, d1], ys: ranges.length ? ranges.map(([lo, hi]) => [lo, hi]) : [[0, 1]], logs: model.panels.map((pn) => Boolean(pn.log)) });
  const texts = [];
  // Over the first panel the rows of who held office come first, then its unit (`above`: where a panel's rows of words start).
  const above = (i) => frames[i].top - tops[i] + (i === 0 ? rb : 0);
  const gov = rb ? ribbonGeometry(model.gov, frames[0], frames[0].top - tops[0], narrow, texts) : null;
  const panels = model.panels.map((pn, i) => {
    const f = frames[i];
    // A panel with nothing drawn yet (its files still on their way) has no amounts up its side: they would be made up.
    const ticks = panelValues[i].length ? ticksIn(pn, f, ranges[i]).map((t) => ({ value: t.value, y: t.y, text: axisText(pn.unit, t.value) })) : [];
    for (const t of ticks) texts.push({ text: t.text, x: f.left - 6, y: t.y + 4, anchor: 'end', panel: i });
    const label = { x: 2, lines: units[i].map((text, r) => ({ text, y: above(i) + 12 + ROW * r })) };
    for (const ln of label.lines) texts.push({ text: ln.text, x: label.x, y: ln.y, anchor: 'start', panel: i });
    const under = ROW * (units[i].length - 1); // the rows below the first row of the unit
    const lines = [], ends = [], pts = [];
    for (const s of model.series.filter((x) => pn.ids.includes(x.id))) {
      const px = s.points.map((p, k) => ({ i: k, x: f.x(Math.min(d1, Math.max(d0, p.place.x))), x0: f.x(Math.max(d0, p.place.x0)), x1: f.x(Math.min(d1, p.place.x1)), y: p.inRange && p.value !== null ? f.y(p.value) : null, step: p.place.step }));
      // A flow is steps, read from its own points or, zoomed into CBO's band with none of its file loaded, from CBO's years.
      const isStep = (s.points[0] ?? s.projection?.points[0])?.place.step && px.filter((p) => p.y !== null).length <= f.right - f.left;
      let last = null;
      if (isStep) {
        lines.push({ id: s.id, color: s.color, dashed: false, d: stepPath(px.map((p) => ({ x0: p.x0, x1: p.x1, y: p.y }))) });
        const drawn = px.filter((p) => p.y !== null);
        pts.push(...drawn.map((p) => ({ id: s.id, k: p.i, x: p.x, x0: p.x0, x1: p.x1, y: p.y })));
        last = drawn.at(-1) ? { x: drawn.at(-1).x1, y: drawn.at(-1).y } : null;
      } else {
        const env = envelope(px, f.left, f.right);
        for (const run of segments(env)) lines.push({ id: s.id, color: s.color, dashed: false, d: linePath(run.points) });
        // A point alone (its neighbours not drawn) is a dot.
        for (const p of segments(env).filter((r) => r.points.length === 1).map((r) => r.points[0])) lines.push({ id: s.id, color: s.color, dashed: false, dot: { x: p.x, y: p.y } });
        pts.push(...env.filter((p) => p.y !== null).map((p) => ({ id: s.id, k: p.i, x: p.x, y: p.y })));
        const lastP = env.filter((p) => p.y !== null).at(-1);
        last = lastP ? { x: lastP.x, y: lastP.y } : null;
      }
      // CBO's projection: dashed, from the last point drawn.
      if (s.projection) {
        const cp = s.projection.points.map((p) => ({ x: f.x(p.place.x), x0: f.x(Math.max(d0, p.place.x0)), x1: f.x(Math.min(d1, p.place.x1)), y: p.inRange && p.value !== null ? f.y(p.value) : null, j: p.j }));
        if (cp.some((p) => p.y !== null)) {
          const from = last && cp[0].y !== null ? [{ x0: last.x, x1: last.x, y: last.y, x: last.x }] : [];
          lines.push({ id: s.id, color: s.color, dashed: true, d: isStep ? stepPath([...from, ...cp]) : segments([...from, ...cp]).map((r) => linePath(r.points)).join('') });
          pts.push(...cp.filter((p) => p.y !== null).map((p) => ({ id: s.id, j: p.j, projection: true, x: isStep ? (p.x0 + p.x1) / 2 : p.x, y: p.y })));
          const endP = cp.filter((p) => p.y !== null).at(-1);
          last = { x: isStep ? endP.x1 : endP.x, y: endP.y };
        }
      }
      if (last) ends.push({ id: s.id, color: s.color, words: fit(s.def.short, right - 10), y: last.y, x: last.x });
    }
    let labels;
    if (narrow) {
      // On a phone the plot keeps its width: the names of the panel's series are in their colours in the rows over it, each after a swatch of its line.
      labels = keys[i].map((k) => ({ id: k.id, color: k.color, words: k.words, x: k.x + SWATCH, y: above(i) + 12 + under + ROW * (k.row + 1), swatch: { x1: k.x, x2: k.x + SWATCH - 4 } }));
    } else {
      // In the right margin, spread so that none touch, inside the panel.
      const order = ends.map((e, k) => ({ ...e, k })).sort((a, b) => a.y - b.y);
      const ys = spreadAll(order.map((e) => e.y + 4), 14, f.top + 9, f.bottom + 3);
      labels = order.map((e, k) => ({ id: e.id, color: e.color, words: e.words, x: f.right + 6, y: ys[k] }));
    }
    for (const l of labels) texts.push({ text: l.words, x: l.x, y: l.y, anchor: 'start', panel: i });
    // The changes of source of this panel's series: a hairline through it, and the words on a row of their own over it.
    // (CBO's band where the chart is zoomed into it starts before the plot does: its words at the plot's left, with no hairline.)
    const seams = (marks[i] ?? []).map((m, r) => {
      const cut = m.band && m.x < d0, x = f.x(cut ? d0 : m.x), y = above(i) + 12 + under + ROW * (keyRows[i] + r + 1);
      const room = (w, side) => !w || (side < 0 ? x - 5 - textWidth(w, CH_TEXT) >= 0 : x + 5 + textWidth(w, CH_TEXT) <= width);
      const [l, rr] = room(m.left, -1) && room(m.right, 1) ? [m.left, m.right] : (m.short ?? [null, null]).map((w, k) => (w && room(w, k ? 1 : -1) ? w : null));
      if (l) texts.push({ text: l, x: x - 5, y, anchor: 'end', panel: i });
      if (rr) texts.push({ text: rr, x: x + 5, y, anchor: 'start', panel: i });
      return { x, y, left: l ?? null, right: rr ?? null, band: m.band, line: !cut, top: y - 10, bottom: f.bottom };
    });
    const band = model.band && marks[i]?.some((m) => m.band) ? { x: f.x(Math.max(d0, model.band.x)), right: f.right } : null;
    // No zero line on a log panel: zero is not on it.
    const zero = !pn.log && panelValues[i].length && ranges[i][0] < 0 && ranges[i][1] > 0 ? f.y(0) : null;
    const hundred = panelValues[i].length && pn.hundred && ranges[i][0] <= 100 && ranges[i][1] >= 100 ? f.y(100) : null;
    return { axis: pn.axis, log: Boolean(pn.log), frame: f, top: f.top - tops[i], ticks, label, lines, labels, points: pts, seams, band, zero, hundred };
  });
  // The years along the bottom of the last panel.
  const lastFrame = frames[n - 1], f0 = frames[0];
  const xticks = dateTicks(d0, d1, lastFrame.right - lastFrame.left, CH_TEXT).map((t) => ({ ...t, x: lastFrame.x(t.day) }));
  const inside = xticks.filter((t) => t.x - textWidth(t.text, CH_TEXT) / 2 >= 0 && t.x + textWidth(t.text, CH_TEXT) / 2 <= width);
  for (const t of inside) texts.push({ text: t.text, x: t.x, y: lastFrame.bottom + 18, anchor: 'middle', panel: n - 1 });
  const at = (px) => d0 + ((px - f0.left) / (f0.right - f0.left)) * (d1 - d0);
  return { width, height, left: f0.left, right: f0.right, top: f0.top, bottom: lastFrame.bottom, panels, xticks: inside, texts, at, x: (d) => f0.x(d), gov };
}

/**
 * Where the rows of who held office go (spec §4.4, W9): over the first panel (`f`, its frame; `top`, where its rows of
 * words start), each row 12 pixels high (10 on a phone) and 2 apart, its name in the left margin; each segment across
 * the plot from its first day to its last, 1 pixel apart from the next, its words by its width (segWords). The words are
 * added to `texts`, in their own size. Returns { size, rows: [{ key, name, y, height, ty, segs: [{ …segment, px0, px1,
 * x, width, words, tx }] }] }; nothing runs through the panels.
 */
function ribbonGeometry(gov, f, top, narrow, texts) {
  const height = narrow ? RIBBON.phone : RIBBON.height, size = narrow ? RIBBON.phoneSize : RIBBON.size;
  const rows = gov.rows.map((r, k) => {
    const y = top + 2 + k * (height + RIBBON.gap), ty = y + height / 2 + size * 0.36, name = narrow ? r.short : r.name;
    texts.push({ text: name, x: f.left - 6, y: ty, anchor: 'end', size, panel: 0 });
    const segs = r.segs.map((sg) => {
      const px0 = f.x(sg.x0), px1 = f.x(sg.x1), width = Math.max(0, px1 - px0 - 1), words = segWords(sg, width, size), tx = (px0 + px1) / 2;
      if (words) texts.push({ text: words, x: tx, y: ty, anchor: 'middle', size, panel: 0 });
      return { ...sg, px0, px1, x: px0 + 0.5, width, words, tx };
    });
    return { key: r.key, name, y, height, ty, segs };
  });
  return { size, rows };
}

/** The order a view's lines are drawn in: the faint first, the year in progress on top. */
const RANK = { faint: 0, marked: 1, previous: 2, current: 3 };
/**
 * Where everything goes in a view whose lines are years or terms (spec §4.0, §4.1, §4.5): a panel a series (its unit at its
 * top left, amounts up its side on one round step, fitted to the points in range, zero in view), the months along the
 * bottom (every other one on a phone, or as each mark says) and By president's words for them on a row under them, each
 * line drawn in its style with the faint ones first, from zero at its start (a running total's 1 October, a term's month
 * before), and a label at the end of each line labelled: in the right margin where the line reaches the plot's right edge
 * (the margin wider, up to 36 characters, where a label cannot follow its line on a chart 1000 pixels wide or more), else
 * just after its last point; on a phone, the lines labelled are named in their colours on the rows over the panel.
 */
function viewGeometry(model, width, height) {
  const [d0, d1] = model.domain, n = Math.max(1, model.panels.length), narrow = width < 760;
  const tops = topsOf(model, width), keys = model.panels.map((pn) => keysOf(model, pn, width)), units = model.panels.map((pn) => viewLines(pn.label, width));
  // By president's axis has its words ("months since taking office") on a row of their own under the marks.
  const title = model.x.title ?? null, bottom = BOTTOM + (title ? ROW : 0);
  const plotTotal = height - tops.reduce((a, b) => a + b, 0) - bottom - GAP * (n - 1);
  const ph = Math.max(60, plotTotal / n), tickCount = Math.max(4, Math.min(8, Math.floor(ph / 60)));
  const of = (pn) => model.series.filter((s) => pn.ids.includes(s.id));
  const startIn = (l) => Boolean(l.start) && l.start.x >= d0 - 1e-9 && l.start.x <= d1 + 1e-9;
  const drawnPts = (l) => l.points.filter((p) => p.inRange && p.value !== null);
  const panelValues = model.panels.map((pn) => of(pn).flatMap((s) => s.lines.filter((l) => l.drawn).flatMap((l) => [...(startIn(l) && drawnPts(l).length ? [l.start.value] : []), ...drawnPts(l).map((p) => p.value)])));
  const ranges = model.panels.map((pn, i) => rangeOf(panelValues[i], pn, tickCount));
  const tickTexts = model.panels.map((pn, i) => { if (!panelValues[i].length) return []; const [lo, hi, step] = ranges[i]; const fake = { y: (v) => ph * (1 - (v - lo) / (hi - lo || 1)) }; return ticksOf(fake, lo, hi, step).map((t) => axisText(pn.unit, t.value)); });
  const left = Math.max(30, ...tickTexts.flat().map((w) => textWidth(w, CH_TEXT) + 10));
  const labelled = model.series.flatMap((s) => (s.lines ?? []).filter((l) => l.drawn && l.labelled && drawnPts(l).length));
  // (By president's last mark sits on the plot's right edge: the margin holds at least half of it.)
  const edge = model.x.ticks.filter((t) => Math.abs(t.x - d1) < 1e-9).map((t) => textWidth(t.text, CH_TEXT) / 2 + 2);
  let right = Math.max(...edge, narrow || !labelled.length ? 10 : Math.min(textWidth('x'.repeat(24), CH_TEXT) + 12, Math.max(...labelled.map((l) => textWidth(l.label, CH_TEXT))) + 12));
  // A label whose line ends too near the plot's right edge to follow it goes in the margin: on a chart 1000 pixels wide or
  // more, the margin holds all of its words, up to 36 characters ("Trump 2025 · R, so far, 23 months", zoomed).
  if (!narrow && width >= 1000 && labelled.length) {
    const at = (x) => left + ((Math.min(d1, Math.max(d0, x)) - d0) / (d1 - d0)) * (width - left - right);
    const need = labelled.map((l) => { const x = at(drawnPts(l).at(-1).place.x), w = textWidth(l.label, CH_TEXT); return x < width - right - 2 && x + 6 + w <= width - 2 ? 0 : w + 12; });
    const more = need.filter((w) => w > right);
    if (more.length) right = Math.min(textWidth('x'.repeat(36), CH_TEXT) + 12, Math.max(...more));
  }
  const frames = timeFrame({ width, margin: { l: left, r: right }, tops, height: ph, gap: GAP, x: [d0, d1], ys: ranges.length ? ranges.map(([lo, hi]) => [lo, hi]) : [[0, 1]] });
  const texts = [];
  const panels = model.panels.map((pn, i) => {
    const f = frames[i];
    const ticks = panelValues[i].length ? ticksOf(f, ...ranges[i]).map((t) => ({ value: t.value, y: t.y, text: axisText(pn.unit, t.value) })) : [];
    for (const t of ticks) texts.push({ text: t.text, x: f.left - 6, y: t.y + 4, anchor: 'end', panel: i });
    const label = { x: 2, lines: units[i].map((text, r) => ({ text, y: f.top - tops[i] + 12 + ROW * r })) };
    for (const ln of label.lines) texts.push({ text: ln.text, x: label.x, y: ln.y, anchor: 'start', panel: i });
    const under = ROW * (units[i].length - 1);
    const lines = [], pts = [], ends = [];
    for (const s of of(pn)) for (const l of s.lines.filter((x) => x.drawn).sort((a, b) => RANK[a.style] - RANK[b.style])) {
      const shown = drawnPts(l).length > 0;
      const px = [...(startIn(l) && shown ? [{ i: -1, x: f.x(l.start.x), y: f.y(l.start.value) }] : []), ...l.points.map((p, k) => ({ i: k, x: f.x(Math.min(d1, Math.max(d0, p.place.x))), y: p.inRange && p.value !== null ? f.y(p.value) : null }))];
      const env = envelope(px, f.left, f.right), runs = segments(env);
      const base = { id: s.id, line: l.key, style: l.style, color: l.color, width: l.width, opacity: l.opacity, dashed: false };
      for (const run of runs) lines.push({ ...base, d: linePath(run.points) });
      for (const p of runs.filter((r) => r.points.length === 1).map((r) => r.points[0])) lines.push({ ...base, dot: { x: p.x, y: p.y } });
      const kept = env.filter((p) => p.y !== null && p.i >= 0);
      pts.push(...kept.map((p) => ({ id: s.id, line: l.key, k: p.i, x: p.x, y: p.y })));
      if (l.labelled && kept.length) ends.push({ id: s.id, line: l.key, color: l.color, opacity: l.opacity, words: l.label, x: kept.at(-1).x, y: kept.at(-1).y });
    }
    let labels;
    if (narrow) {
      labels = keys[i].map((k) => ({ id: k.id, line: k.line, color: k.color, opacity: k.opacity, words: k.words, x: k.x + SWATCH, y: f.top - tops[i] + 12 + under + ROW * (k.row + 1), swatch: { x1: k.x, x2: k.x + SWATCH - 4 } }));
    } else {
      // A line that reaches the plot's right edge is named in the margin; one that ends before it (the year in progress),
      // just after its last point, running into the margin where it must. All are spread apart up and down, so none touch.
      const order = ends.map((e) => {
        const w = textWidth(e.words, CH_TEXT), after = e.x < f.right - 2 && e.x + 6 + w <= width - 2;
        return { ...e, x: after ? e.x + 6 : f.right + 6, words: after ? e.words : fit(e.words, right - 10) };
      }).sort((a, b) => a.y - b.y);
      const ys = spreadAll(order.map((e) => e.y + 4), 14, f.top + 9, f.bottom + 3);
      labels = order.map((e, k) => ({ id: e.id, line: e.line, color: e.color, opacity: e.opacity, words: e.words, x: e.x, y: ys[k] }));
    }
    for (const l of labels) texts.push({ text: l.words, x: l.x, y: l.y, anchor: 'start', panel: i });
    const zero = panelValues[i].length && ranges[i][0] < 0 && ranges[i][1] > 0 ? f.y(0) : null;
    return { axis: pn.axis, frame: f, top: f.top - tops[i], ticks, label, lines, labels, points: pts, seams: [], band: null, zero, hundred: null };
  });
  // The months along the bottom of the last panel, each under the middle of its month; on a phone every other one (a mark
  // that says whether it is kept on a phone, `narrow`, is kept as it says).
  const lastFrame = frames[n - 1], f0 = frames[0];
  const xticks = model.x.ticks.filter((t) => t.x >= d0 - 1e-9 && t.x <= d1 + 1e-9 && (!narrow || (t.narrow ?? t.m % 2 === 1))).map((t) => ({ day: t.x, text: t.text, x: lastFrame.x(t.x) }));
  const inside = xticks.filter((t) => t.x - textWidth(t.text, CH_TEXT) / 2 >= 0 && t.x + textWidth(t.text, CH_TEXT) / 2 <= width);
  for (const t of inside) texts.push({ text: t.text, x: t.x, y: lastFrame.bottom + 18, anchor: 'middle', panel: n - 1 });
  // What the axis counts, under its marks at the plot's right (the margin beside them holds the lines' labels).
  const xtitle = title ? { text: fit(title, lastFrame.right - 2), x: lastFrame.right, y: lastFrame.bottom + 18 + ROW } : null;
  if (xtitle) texts.push({ text: xtitle.text, x: xtitle.x, y: xtitle.y, anchor: 'end', panel: n - 1 });
  const at = (px) => d0 + ((px - f0.left) / (f0.right - f0.left)) * (d1 - d0);
  return { width, height, left: f0.left, right: f0.right, top: f0.top, bottom: lastFrame.bottom, panels, xticks: inside, xtitle, texts, at, x: (d) => f0.x(d) };
}

/**
 * Labels at `ys` (each wanting to be there) moved apart until every two are `gap` apart, kept between `lo` and `hi`; each
 * stays as near its own place as that allows. In the order given (sorted, top first). Labels that would touch are put in
 * one run, `gap` apart, centred where they want to be on average (two labels too close each move half the way), and
 * runs that then touch are joined, so any number of labels close together come apart (By president marks a party's many
 * terms); a run pushed against an end moves the rest away from it.
 */
export function spreadAll(ys, gap, lo, hi) {
  const runs = [];
  for (const y of ys) {
    runs.push({ ys: [y], top: y });
    while (runs.length > 1) {
      const b = runs.at(-1), a = runs.at(-2);
      if (b.top - (a.top + (a.ys.length - 1) * gap) >= gap - 1e-9) break;
      const all = [...a.ys, ...b.ys];
      runs.splice(-2, 2, { ys: all, top: all.reduce((t, v, i) => t + v - i * gap, 0) / all.length });
    }
  }
  const out = runs.flatMap((r) => r.ys.map((_, i) => r.top + i * gap));
  // Within the bounds: down from the top, then up from the bottom, each keeping the gap.
  for (let k = 0; k < out.length; k++) out[k] = Math.max(out[k], k ? out[k - 1] + gap : lo);
  for (let k = out.length - 1; k >= 0; k--) out[k] = Math.min(out[k], k < out.length - 1 ? out[k + 1] - gap : hi);
  return out;
}
