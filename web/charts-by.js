// The Charts tab's Year by year view, without drawing (spec §4.0 and §4.1 of the navigation spec). Each chosen series the
// view suits (the catalog's `views.years`) is a panel of its own, and its lines are years: a fiscal year's running total
// from October (the Monthly Treasury Statement's months, added in whole cents), or a calendar year's change since the end
// of the year before (in percent, or in percentage points for a rate). The model has chartsModel's shape (series, panels,
// domain, tags, …) plus `x`, the months across, and each series' `lines`; web/charts-views.js draws it (chartGeometry,
// tipAt, tableOf, csvOf, zoomRange read `model.x`) and web/charts-page.js puts it on the page.
// Also Over time's 12-month totals (spec §4.2): `twelveMonth`, the sums chartsModel draws, and `twelveSheet`, their pop-up.
// Pure, like web/charts-views.js: test/site-charts.test.mjs runs it on made-up series and on the real data/export/charts/.
// (web/charts-views.js imports the two back: neither module uses the other's bindings until a function is called.)

import { h, exact, month } from './lib.js';
import { tagOf } from './views.js';
import { selectionOf, defsOf, valueText, periodWords, periodChip, requestText, sourceWords, inputSource, gapFacts, xWords, restatedWords, MAX_SERIES } from './charts-views.js';

/** What #ch-empty says where no chosen series suits Year by year (spec §4.0). */
export const YEARS_NEED = 'Year by year needs a monthly, weekly or daily series.';
/** The series #ch-empty offers to add, each only where the catalog has it with the view. */
export const SUGGEST = ['mts.balance', 'cpi_u'];
/** Up to how many lines can be pressed at once, and what the page says of a fifth. */
export const MARKS = 4;
export const MARKS_FULL = `Up to ${MARKS} at once. Press one to take it off.`;
/** How many of the newest calendar years are drawn and named; "All {n} years" adds the rest as faint lines. */
export const RECENT = 10;

/** Whether the catalog offers Year by year at all: an export written before `views` offers Over time only. */
export const viewsOffered = (catalog) => (catalog?.series ?? []).some((d) => d.views?.years);

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = (n) => String(n).padStart(2, '0');
/** Month m (1 to 12) of an axis as a calendar month: a fiscal axis starts in October. */
const calOf = (fiscal, m) => (fiscal ? ((m + 8) % 12) + 1 : m);
/** A calendar month as month m of an axis. */
const axisMonth = (fiscal, cm) => (fiscal ? ((cm + 2) % 12) + 1 : cm);

/**
 * Where a period sits across a year's axis: month m (October first on a fiscal axis) spans m − 0.5 to m + 0.5, and a value
 * sits at the end of its month, or of its day for a series of days. `b0` and `b1` are the month's (or the day's) bounds.
 */
function placeIn(fiscal, period, daily) {
  const [y, cm, dd] = period.split('-').map(Number), m = axisMonth(fiscal, cm);
  if (!daily) return { x: m + 0.5, x0: m + 0.5, x1: m + 0.5, b0: m - 0.5, b1: m + 0.5, step: false, date: false };
  const nd = new Date(Date.UTC(y, cm, 0)).getUTCDate(), x = m - 0.5 + dd / nd;
  return { x, x0: x, x1: x, b0: x - 1 / nd, b1: x, step: false, date: true };
}
/** A month or day as the period words of a line's point: "Nov 2025", "Dec 11, 2026" (a month-end date of a monthly series by its month). */
const pointPeriod = (period, daily) => periodWords(daily ? period : period.slice(0, 7));

/** How each line is drawn (spec §4.0): the year in progress (By president, the newest term) in its series' colour, the one before at 55%, a marked one in the page's colour, the rest faint. Shared with By president (web/charts-terms.js). */
export const STYLES = {
  current: (c) => ({ color: c, width: 2.5, opacity: 1, labelled: true }),
  previous: (c) => ({ color: c, width: 1.75, opacity: 0.55, labelled: true }),
  marked: () => ({ color: 'var(--fg)', width: 1.75, opacity: 1, labelled: true }),
  faint: () => ({ color: 'var(--faint)', width: 1, opacity: 1, labelled: false }),
};

/** The decimals a publisher printed a number with, or null. */
const decimalsOf = (text) => { const m = /^[−-]?[\d,]+(?:\.(\d+))?$/.exec(String(text ?? '').trim()); return m ? (m[1] ?? '').length : null; };

/**
 * A fiscal year's running totals of a monthly flow (spec §4.1): one line a fiscal year whose October is not before the
 * series begins, newest first; point m is the sum of the year's months 1 to m, added in whole cents. A month never
 * published (a value of null, or a month missing from the file) stops the line: its point and the rest have no value,
 * `reason` 'never' for that month, so a year missing its October is a line with none, named under the absent tag. The year
 * in progress ends at its last published month.
 */
function fiscalLines(s) {
  const d = s.data, years = new Map(), begins = String(d.periods[0] ?? '').slice(0, 7);
  d.periods.forEach((period, k) => {
    const [y, cm] = period.split('-').map(Number), fy = cm >= 10 ? y + 1 : y;
    if (!years.has(fy)) years.set(fy, new Array(12).fill(null));
    years.get(fy)[axisMonth(true, cm) - 1] = k;
  });
  const lines = [];
  for (const fy of [...years.keys()].sort((a, b) => b - a)) {
    const ks = years.get(fy);
    // A year whose October is before the series begins has no running total from October. One whose October is in the
    // series' span but was never published is a line stopped at its first month, and the tag names that October.
    if (ks[0] === null && `${fy - 1}-10` < begins) continue;
    const last = ks.reduce((at, k, i) => (k === null ? at : i), -1) + 1;
    let cents = 0, stopped = false;
    const points = [], summed = [];
    for (let m = 1; m <= last; m++) {
      const k = ks[m - 1], cm = calOf(true, m), period = k === null ? `${cm >= 10 ? fy - 1 : fy}-${pad(cm)}` : d.periods[k];
      const raw = k === null ? null : d.values[k];
      const never = !stopped && (raw === null || raw === undefined);
      if (never) stopped = true;
      if (!stopped) { cents += Math.round(raw * 100); summed.push(k); }
      const n = summed.length, place = placeIn(true, period, false);
      points.push({
        k, period, place, raw: raw ?? null, text: k === null ? null : d.texts[k], src: k === null ? null : d.sources[d.refs[k]] ?? null,
        value: stopped ? null : cents / 100, reason: never ? 'never' : stopped ? 'stopped' : null, months: stopped ? null : [...summed],
        words: `FY${fy}, through ${periodWords(period)}`, when: `through ${periodWords(period)}`, slot: `m${m}`, slotWords: FULL[cm - 1],
        calcText: stopped ? '' : n === 1 ? `${periodWords(period)} as published` : `Sum of ${n} months as published, ${periodWords(d.periods[summed[0]])} to ${periodWords(period)}`,
      });
    }
    lines.push({ key: `FY${fy}`, year: fy, complete: last === 12, start: { x: 0.5, value: 0 }, points });
  }
  return { lines, noBase: [] };
}

/**
 * A calendar year's change since the end of the year before (spec §4.1), by `measure`: 'pct', (v / base − 1) × 100, or
 * 'points', v − base (to the publisher's decimals). The base is December's published value for a monthly series, or the
 * last published day of the year before for a weekly or daily one; a year with no base is not drawn (`noBase`). A month
 * or day never published breaks the line.
 */
function calendarLines(s, measure, daily) {
  const d = s.data, years = new Map();
  d.periods.forEach((period, k) => {
    const y = Number(period.slice(0, 4));
    if (!years.has(y)) years.set(y, []);
    years.get(y).push(k);
  });
  const has = (k) => d.values[k] !== null && d.values[k] !== undefined;
  const baseOf = (y) => {
    const prev = years.get(y - 1) ?? [];
    const k = daily ? prev.filter(has).at(-1) : prev.find((j) => Number(d.periods[j].slice(5, 7)) === 12 && has(j));
    if (k === undefined || (measure === 'pct' && !(d.values[k] > 0))) return null;
    return { k, period: d.periods[k], raw: d.values[k], text: d.texts[k], src: d.sources[d.refs[k]] ?? null };
  };
  const first = Number(d.periods[0]?.slice(0, 4));
  const lines = [], noBase = [];
  for (const y of [...years.keys()].sort((a, b) => b - a)) {
    const base = baseOf(y);
    if (!base) { if (y > first) noBase.push(y); continue; }
    const ks = years.get(y), lastK = ks.at(-1), lastP = d.periods[lastK];
    const complete = years.has(y + 1) || (daily ? lastP.slice(5) >= '12-25' : Number(lastP.slice(5, 7)) === 12);
    const points = ks.map((k) => {
      const period = d.periods[k], raw = d.values[k], text = d.texts[k], place = placeIn(false, period, daily), cm = Number(period.slice(5, 7));
      let value = null;
      if (has(k)) {
        if (measure === 'pct') value = (raw / base.raw - 1) * 100;
        else { const dec = Math.max(decimalsOf(text) ?? 0, decimalsOf(base.text) ?? 0, s.def.unit?.decimals ?? 0); value = Number((raw - base.raw).toFixed(Math.min(dec, 12))); }
      }
      // A value OpenGov calculated from published ones (a spread) has no text of its own: its value, as its file gives it.
      const bw = pointPeriod(base.period, daily), tx = text ?? String(raw), bx = base.text ?? String(base.raw);
      return {
        k, period, place, raw: raw ?? null, text, src: d.sources[d.refs[k]] ?? null, value, reason: value === null ? 'never' : null, base,
        words: pointPeriod(period, daily), slot: daily ? period.slice(5) : `m${cm}`, slotWords: daily ? `${MON[cm - 1]} ${Number(period.slice(8))}` : FULL[cm - 1],
        calcText: value === null ? '' : measure === 'pct' ? `(${tx} ÷ ${bx} (${bw}) − 1) × 100` : `${tx} − ${bx} (${bw})`,
      };
    });
    lines.push({ key: String(y), year: y, complete, start: { x: 0.5, value: 0 }, points });
  }
  return { lines, noBase };
}

/** Periods in words, in order: "Oct 2025", "Feb 2020, Mar 2020". */
const periodList = (periods) => periods.map((p) => periodWords(p)).join(', ');

/**
 * What the Year by year view draws (spec §4.0, §4.1). Takes what chartsModel takes, and the page's store of the view:
 * `marks` (the lines pressed, or null for the year in progress and the one before), `all` (every calendar year, not only
 * the last ten) and `zoom` ([x0, x1], months across, or null). Returns chartsModel's shape: `series` (every chosen series,
 * each with its status and, where the view suits it, its `lines`: { key, label, style, color, width, opacity, labelled,
 * listed (a chip), drawn, start, points }), `panels` (one a series drawn), `domain` and `span` (months across), `zoom`,
 * `tags`, plus `x` ({ kind 'fy_month' | 'cal_month', daily, d0, d1, ticks }), `lines` (the chips, newest first), `pressed`,
 * `all` ({ n, on } on a calendar axis), `years` (the first and last drawn), `suggest` (where no chosen series suits the
 * view: the sentence and the series to add) and `partOf(id, line, k)`, a point as an amount that opens its pop-up.
 */
export function yearsModel({ catalog, state, files = new Map(), marks = null, all = false, zoom = null }) {
  const sel = selectionOf(state, catalog), defs = defsOf(catalog);
  const series = sel.chosen.map((c) => {
    const got = files.get(c.id) ?? null;
    return { ...c, status: got?.data ? 'ready' : got?.error ? 'error' : got?.loading ? 'loading' : 'none', data: got?.data ?? null, error: got?.error ?? null, lines: [], points: [], suits: false };
  });
  // The axis is that of the first chosen series the view suits; a series on the other axis is not drawn (spec §4.1).
  const axis = series.find((s) => s.def.views?.years)?.def.views.years.axis ?? null, fiscal = axis === 'fiscal';
  const suited = series.filter((s) => s.def.views?.years?.axis === axis && axis);
  const daily = suited.some((s) => ['day', 'week'].includes(s.def.frequency));
  for (const s of suited) {
    s.suits = true;
    const v = s.def.views.years, adj = s.def.unit?.adjustment && !/adjusted/i.test(s.def.short) ? ` · ${s.def.unit.adjustment}` : '';
    s.unit = fiscal
      ? { key: 'usd', axis: `year:${s.id}`, label: `${s.def.short} so far in each fiscal year · dollars of each year${s.def.crosses_zero ? ' (deficit below zero)' : ''}`, zero: true, decimals: 2, csv: 'dollars of each year, added up from October' }
      : v.measure === 'pct'
        ? { key: 'pct_change', axis: `year:${s.id}`, label: `${s.def.short} · % change since the end of the year before${adj}`, zero: true, decimals: 1 }
        : { key: 'pp_change', axis: `year:${s.id}`, label: `${s.def.short} · percentage points since the end of the year before${adj}`, zero: true, decimals: s.def.unit?.decimals ?? 2 };
    if (!s.data) continue;
    const sDaily = ['day', 'week'].includes(s.def.frequency) && s.data.period_format === 'date';
    const made = fiscal ? fiscalLines(s) : calendarLines(s, v.measure, sDaily);
    s.lines = made.lines;
    s.noBase = made.noBase;
  }
  // The chips: every fiscal year, or the last ten calendar years (with "All {n} years" for the rest), newest first; the
  // year in progress and the one before pressed until the reader presses others.
  const keys = [...new Set(suited.flatMap((s) => s.lines.map((l) => l.key)))].sort((a, b) => yearOfKey(b) - yearOfKey(a));
  const chips = fiscal ? keys : keys.slice(0, RECENT);
  const [current = null, previous = null] = keys;
  const pressed = (marks ?? [current, previous]).filter((k) => k && chips.includes(k)).slice(0, MARKS);
  const allOn = !fiscal && Boolean(all);
  for (const s of suited) {
    for (const l of s.lines) {
      const on = pressed.includes(l.key);
      l.style = !on ? 'faint' : l.key === current ? 'current' : l.key === previous ? 'previous' : 'marked';
      Object.assign(l, STYLES[l.style](s.color));
      l.listed = chips.includes(l.key);
      l.drawn = l.listed || allOn;
      l.label = `${l.key}${l.key === current && !l.complete ? ' so far' : ''}`;
    }
  }
  // The months across, zoomed where the reader dragged or pressed + (kept in the tab, never in the address).
  const span = [0.5, 12.5];
  let d0 = span[0], d1 = span[1];
  if (zoom && zoom[1] > zoom[0]) { d0 = Math.max(span[0], zoom[0]); d1 = Math.min(span[1], zoom[1]); }
  if (!(d1 > d0)) { d0 = span[0]; d1 = span[1]; }
  const zoomed = d0 > span[0] + 1e-9 || d1 < span[1] - 1e-9;
  const x = { kind: fiscal ? 'fy_month' : 'cal_month', daily, d0, d1, ticks: Array.from({ length: 12 }, (_, i) => ({ m: i + 1, x: i + 1, text: MON[calOf(fiscal, i + 1) - 1] })) };
  for (const s of suited) for (const l of s.lines) for (const p of l.points) p.inRange = p.place.x >= d0 - 1e-9 && p.place.x <= d1 + 1e-9;
  for (const s of suited) s.points = s.lines.filter((l) => l.drawn).flatMap((l) => l.points);
  const drawn = suited.filter((s) => s.lines.length);
  const panels = suited.map((s) => ({ axis: s.unit.axis, ids: [s.id], label: s.unit.label, unit: s.unit, zero: true, hundred: false }));
  const yearsDrawn = drawn.flatMap((s) => s.lines.filter((l) => l.drawn).map((l) => l.year));
  const model = {
    view: 'year', t: 'year', defs, sel, mode: sel.show, series, panels, domain: [d0, d1], span, seams: [], band: null, after: null, legend: [], together: null,
    zoom: zoomed && series.length ? { from: null, to: null, a: xWords(x, d0, 'start'), b: xWords(x, d1, 'end') } : null, zoomOutside: false,
    empty: !series.length, none: series.length > 0 && !suited.length, x, axis,
    lines: chips.map((key) => { const l = suited.flatMap((s) => s.lines).find((y) => y.key === key); return { key, label: l?.label ?? key, pressed: pressed.includes(key), style: l?.style ?? 'faint', color: l?.color ?? 'var(--faint)', opacity: l?.opacity ?? 1 }; }),
    pressed, all: fiscal || !axis ? null : { n: keys.length, on: allOn },
    years: yearsDrawn.length ? [Math.min(...yearsDrawn), Math.max(...yearsDrawn)] : null,
    suggest: null,
  };
  if (model.none) {
    const ids = SUGGEST.filter((id) => defs.get(id)?.views?.years);
    model.suggest = { words: YEARS_NEED, ids, full: sel.slots.length >= MAX_SERIES && !sel.slots.includes(null) };
  }
  model.tags = tagsOf(model, series, suited, fiscal, current);
  model.partOf = (id, key, k) => {
    const s = suited.find((y) => y.id === id), l = s?.lines.find((y) => y.key === key), p = l?.points[k];
    if (!p || p.value === null) return null;
    return { text: valueText(s.unit, p.value), sheet: () => (fiscal ? fiscalSheet(s, l, p) : calendarSheet(s, l, p, defs)) };
  };
  return model;
}
/** A line's year: FY2026 and 2026 are both 2026. */
const yearOfKey = (key) => Number(String(key).replace(/^FY/, ''));

/**
 * The view's tags (spec §4.0, §4.1): on a fiscal axis, the running totals calculated by OpenGov, whose statements the
 * months are (while a year in progress is drawn) and that they are not adjusted for calendar shifts; on a calendar axis,
 * the change calculated by OpenGov; then a break in a line, a series the view does not draw and why, and a dollar series
 * not converted while amounts are shown another way.
 */
function tagsOf(model, series, suited, fiscal, current) {
  const tags = [], many = suited.length > 1, who = (s) => (many ? `${s.def.short}: ` : '');
  if (suited.length && fiscal) {
    tags.push(tagOf('calc', 'Running totals from October · calculated by OpenGov', "Each line adds up a fiscal year's months from October, as Table 1 of the Monthly Treasury Statement prints them. A point's pop-up lists the months and where each is from."));
    const going = suited.flatMap((s) => s.lines.filter((l) => l.drawn && !l.complete && l.key === current));
    if (going.length) {
      const y = going[0].year, words = suited.find((s) => s.def.revision?.words)?.def.revision.words ?? '';
      tags.push(tagOf('date', `Past years: September statements · FY${y}: newest statement`, `${words} Fiscal year ${y}'s months are as the newest statement prints them.`.trim(), ['September statements', 'newest statement']));
    }
    tags.push(tagOf('timing', 'Not adjusted for calendar shifts', "When the first of a month falls on a weekend or holiday, some benefit payments are made the month before. A running total can then move by billions with no change in policy. CBO's Monthly Budget Review adjusts for these shifts."));
  } else if (suited.length) {
    // (Spec §4.1's note in two sentences: as one, it ran to 26 words, past the site's 25.)
    tags.push(tagOf('calc', 'Change since the end of the year before · calculated by OpenGov', 'Each line is the change from the last value of the year before. It is in percent for an amount or index, and in percentage points for a rate. A year without that value is not drawn.'));
  }
  // A month (or day) never published: a running total stops there, a change breaks there. And a calendar year with no base.
  for (const s of suited) {
    const gaps = s.lines.filter((l) => l.drawn).flatMap((l) => l.points.filter((p) => p.inRange && p.reason === 'never').map((p) => p.period)).sort();
    const facts = gapFacts(s.def), says = [];
    // A running total stops at the month before; an October never published leaves its fiscal year with none at all.
    const october = (p) => p.slice(5, 7) === '10';
    const after = fiscal ? [gaps.some((p) => !october(p)) ? 'A running total stops at the month before.' : null, gaps.some(october) ? 'A fiscal year missing its October has no running total.' : null].filter(Boolean) : ['The line breaks there.'];
    if (gaps.length) says.push(facts.length ? `${periodList(gaps)} ${gaps.length > 1 ? 'are' : 'is'} not drawn. ${facts.join(' ')}` : `${periodList(gaps)} ${gaps.length > 1 ? 'are' : 'is'} not drawn: its source prints no value for ${gaps.length > 1 ? 'them' : 'it'}.`, ...after);
    // A year with no base, among the years drawn (the last ten, or all of them).
    const oldest = Math.min(...s.lines.filter((l) => l.listed).map((l) => l.year));
    const lost = (s.noBase ?? []).filter((y) => model.all?.on || y >= oldest).sort((a, b) => a - b);
    if (lost.length) says.push(`${lost.join(', ')} ${lost.length > 1 ? 'are' : 'is'} not drawn: the year before has no published value to measure the change from.`);
    if (says.length) tags.push(tagOf('absent', `${who(s)}${[gaps.length ? periodList(gaps) : null, lost.length ? lost.join(', ') : null].filter(Boolean).join(', ')} not drawn`, `${s.def.title}: ${says.join(' ')}`));
  }
  // The chosen series the view does not draw: one it does not suit, and one that follows the other axis.
  for (const s of series.filter((x) => !x.suits)) {
    const other = s.def.views?.years?.axis;
    tags.push(tagOf('absent', `${s.def.short}: not drawn by year`, other ? `It follows ${other} years; chosen alone, it is drawn by ${other} year.` : `${s.def.title}: ${s.def.views?.why?.years ?? 'not yet checked for this view'}.`));
  }
  // Amounts are drawn as published here: while the site shows them another way, a dollar series says so.
  const kept = model.sel.show !== 'dollars' ? suited.filter((s) => s.def.unit?.key === 'usd') : [];
  if (kept.length) tags.push(tagOf('asis', `${kept.map((s) => s.def.short).join(' · ')}: not converted`, 'Year by year draws each series as published. Show amounts as converts amounts in Over time only.'));
  return tags;
}

/** A line of a pop-up: a published value with its source and the request that returns it, then any more words (`more`). */
const sourceLine = (words, src, more = []) => h('span', { class: 'line' }, words, ...(src ? sourceWords(src) : []), ...(requestText(src) ? [` · ${requestText(src)}`] : []), ...more);

/**
 * The pop-up of a running total (spec §4.1): "{title}, fiscal year {y}, October {y−1} through {Month YYYY}: {amount}.
 * Calculated by OpenGov: the sum of {n} months as Table 1 prints them.", a September point adding "= the fiscal year's 12
 * months of Table 1"; then each month summed with its published text, its statement and its request, and a month a later
 * statement restates with that later figure and its row, as Over time's pop-up of the month gives it (the catalog's note
 * of the months' statements says a restatement is there), and a chip that says how many of its months were restated.
 */
function fiscalSheet(s, l, p) {
  const d = s.data, def = s.def, fy = l.year, ks = p.months, first = d.sources[d.refs[ks[0]]] ?? {};
  const table = first.table ? `Table ${first.table}` : first.title ?? def.program;
  const through = month(`${p.period.slice(0, 7)}-01`), n = ks.length, later = ks.filter((k) => d.restated?.[k]).length;
  const restated = (k) => (d.restated?.[k] ? restatedWords(s, { restated: d.restated[k], raw: d.values[k], period: d.periods[k] }, "the running total adds the figure of the year's own statement") : []);
  return {
    label: `${def.title}, FY${fy} through ${periodWords(p.period)}`, color: s.color, value: p.value, amountText: valueText(s.unit, p.value),
    chips: [`Fiscal year ${fy}`, `${n} of 12 months`, ...(later ? [later === 1 ? 'A month restated later' : `${later} months restated later`] : []), 'Calculated by OpenGov'],
    desc: `${def.title}, fiscal year ${fy}, October ${fy - 1} through ${through}: ${exact(p.value)}${n === 12 ? ` = the fiscal year's 12 months of ${table}` : ''}. Calculated by OpenGov: the sum of ${n} month${n === 1 ? '' : 's'} as ${table} prints them.`,
    src: ks.map((k) => sourceLine(`${periodWords(d.periods[k])}: ${exact(d.values[k])} (published as ${d.texts[k]}${def.sign === -1 ? ', which the publisher prints with the opposite sign' : ''}) · `, d.sources[d.refs[k]] ?? null, restated(k))),
  };
}

// ---- 12-month totals, an option of Over time (spec §4.2) --------------------------------------------------------------

/** A month key 'YYYY-MM' `n` months after `key` (before, for n below zero). */
export const monthsAfter = (key, n) => { const [y, m] = String(key).split('-').map(Number), t = y * 12 + (m - 1) + n; return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`; };

/**
 * The 12-month totals of a monthly flow (spec §4.2): for each point ({ k, period, raw }, in order), the sum in whole cents
 * of the 12 months to it as published, from the 12th month on, with the 12 months it adds (`months`, their `k`: its
 * pop-up's inputs). A point with no total says why: 'first', fewer than 12 months of the series before it; 'gap', a
 * month of the 12 never published (a null, or missing from the file).
 */
export function twelveMonth(points) {
  const at = new Map(points.map((p, i) => [String(p.period).slice(0, 7), i])), first = String(points[0]?.period ?? '').slice(0, 7);
  return points.map((p) => {
    const keys = Array.from({ length: 12 }, (_, j) => monthsAfter(p.period, j - 11));
    if (keys[0] < first) return { value: null, months: null, reason: 'first' };
    const is = keys.map((key) => at.get(key));
    if (is.some((i) => i === undefined || points[i].raw === null || points[i].raw === undefined)) return { value: null, months: null, reason: 'gap' };
    return { value: is.reduce((cents, i) => cents + Math.round(points[i].raw * 100), 0) / 100, months: is.map((i) => points[i].k ?? i), reason: null };
  });
}

/**
 * The pop-up of a 12-month total (spec §4.2): "{title}, the 12 months {Month YYYY} through {Month YYYY}: {amount}.
 * Calculated by OpenGov: the sum of 12 months as Table 1 prints them.", a September total adding "= the fiscal year's 12
 * months of Table 1" (never a claim to equal any other table); then each of the 12 months with its published text, its
 * statement and its request, and a month a later statement restates with that later figure and its row, as in
 * Year by year's pop-up of a running total.
 */
export function twelveSheet(s, p) {
  const d = s.data, def = s.def, ks = p.calc.months, first = d.sources[d.refs[ks[0]]] ?? {};
  const table = first.table ? `Table ${first.table}` : first.title ?? def.program;
  const from = d.periods[ks[0]], to = String(p.period).slice(0, 7), september = to.slice(5) === '09', later = ks.filter((k) => d.restated?.[k]).length;
  const restated = (k) => (d.restated?.[k] ? restatedWords(s, { restated: d.restated[k], raw: d.values[k], period: d.periods[k] }, "the 12-month total adds the figure of the year's own statement") : []);
  return {
    label: `${def.title}, 12 months to ${periodWords(to)}`, color: s.color, value: p.value, amountText: valueText(s.unit, p.value),
    chips: [`${periodWords(from)} to ${periodWords(to)}`, ...(september ? [`Fiscal year ${to.slice(0, 4)}`] : []), ...(later ? [later === 1 ? 'A month restated later' : `${later} months restated later`] : []), 'Calculated by OpenGov'],
    desc: `${def.title}, the 12 months ${month(`${from}-01`)} through ${month(`${to}-01`)}: ${exact(p.value)}${september ? ` = the fiscal year's 12 months of ${table}` : ''}. Calculated by OpenGov: the sum of 12 months as ${table} prints them.`,
    src: ks.map((k) => sourceLine(`${periodWords(d.periods[k])}: ${exact(d.values[k])} (published as ${d.texts[k]}${def.sign === -1 ? ', which the publisher prints with the opposite sign' : ''}) · `, d.sources[d.refs[k]] ?? null, restated(k))),
  };
}

/**
 * The pop-up of a change since the end of the year before: the change, how it was worked out, and both values it is worked
 * out from, each as published with its source and request; a value OpenGov calculated (a spread) says how, and gives
 * each of its inputs so.
 */
function calendarSheet(s, l, p, defs) {
  const def = s.def, d = s.data, b = p.base, unit = { key: def.unit?.key, decimals: def.unit?.decimals, baseYear: null };
  const daily = p.place.date, bw = pointPeriod(b.period, daily);
  const valueLines = (k) => {
    const raw = d.values[k], text = d.texts[k], when = pointPeriod(d.periods[k], daily), ins = d.inputs?.[k];
    if (!ins) return [sourceLine(`${when}: ${valueText(unit, raw, text)} (published as ${text}) · `, d.sources[d.refs[k]] ?? null)];
    return [h('span', { class: 'line' }, `${when}: ${valueText(unit, raw)}, calculated by OpenGov: ${def.calc?.how ?? 'from the values below'}.`),
      ...ins.map(([iid, ip, itext], j) => sourceLine(`${defs.get(iid)?.title ?? iid}, ${periodWords(ip)}: ${itext} as published · `, inputSource(d, k, j)))];
  };
  return {
    label: `${def.title}, ${p.words}`, color: s.color, value: p.value, amountText: valueText(s.unit, p.value),
    chips: [periodChip(daily ? p.period : p.period.slice(0, 7)), ...(def.unit?.adjustment ? [def.unit.adjustment.charAt(0).toUpperCase() + def.unit.adjustment.slice(1)] : []), 'Calculated by OpenGov'],
    desc: `${def.title}, ${p.words}: ${valueText(s.unit, p.value)} since ${bw}. Calculated by OpenGov: ${p.calcText}.`,
    src: [...valueLines(p.k), ...valueLines(b.k)],
  };
}
