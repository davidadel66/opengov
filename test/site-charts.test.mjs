// The Charts tab's model (web/charts-views.js) and the time-axis drawing helpers (web/chart-draw.js), without a page:
// on a made-up catalog with every frequency, a series that crosses zero, a projection, a fiscal year in progress, a
// change of compiler, a restated month, a calculated series and a daily series in decade parts; and on the real
// data/export/charts/ where it exists. The page that draws them is checked in test/site-page.test.mjs.
// Nothing here expects a particular amount, date or count from the saved data, which is refreshed: each check compares
// two ways of getting the same thing, or is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import {
  periodBounds, placeOf, dayOf, isoOf, periodWords, slotsOf, toggle, selectionOf, offerOf, defaultChart, partsFor, joinParts,
  chartsModel, chartGeometry, chartSize, tipAt, pointAt, pointSheet, pointPart, envelope, csvOf, csvName, tableOf, valueText, pointText, axisText, listOf, matches, rowLine, lateOf, seriesNote, zoomRange, zoomStep, allWords, OUTSIDE, TOO_SHORT, MAX_SERIES, MAX_PANELS, SLOTS, FIFTH, TOGETHER, CH_TEXT,
} from '../web/charts-views.js';
import { dateTicks, stepPath, timeFrame, textWidth, logRange } from '../web/chart-draw.js';
import { convert } from '../web/perspective.js';
import { exact } from '../web/lib.js';
import { parseRoute, formatRoute, TABS, periodBounds as routeBounds } from '../web/route.js';
import { checkTag, bodyText } from '../web/info.js';
import { SIDE, RAIL } from '../web/charts-page.js';
import { yearsModel, viewsOffered, YEARS_NEED, SUGGEST, MARKS, RECENT, twelveMonth, monthsAfter } from '../web/charts-by.js';
import { requestText, loadFrom, SUM12_UNIT, momentOf } from '../web/charts-views.js';
import { segWords, officeSheet, officeTip, officeWords, officeRows, segLine, ribbonBlock, baseOf, presidentModel, presidentOffered, PRESIDENT_NEED, PRESIDENT_SUGGEST } from '../web/charts-terms.js';
import { day } from '../web/lib.js';

// Stand-ins for the few browser objects the view code touches (a link in a pop-up).
class El { constructor(tag) { this.tag = tag; this.attrs = {}; this.children = []; } setAttribute(k, v) { this.attrs[k] = String(v); } addEventListener() {} append(...kids) { this.children.push(...kids); } get textContent() { return this.children.map((c) => (typeof c === 'string' ? c : c?.textContent ?? '')).join(''); } }
globalThis.Node ??= El;
globalThis.document ??= { createElement: (tag) => new El(tag), createTextNode: (s) => String(s), documentElement: {} };
globalThis.getComputedStyle ??= () => ({ getPropertyValue: () => '#ff5d6c' });
const pathNumbers = (d) => [...String(d).matchAll(/([MLHV])(-?[\d.]+)(?:,(-?[\d.]+))?/g)].map((x) => [x[1], Number(x[2]), x[3] === undefined ? null : Number(x[3])]);
const words = (parts) => (Array.isArray(parts) ? parts : [parts]).map((x) => (x === null || x === undefined ? '' : typeof x === 'string' ? x : x.textContent ?? '')).join('');
const WIDTHS = [340, 390, 760, 1280, 1440];

// ---- A made-up catalog --------------------------------------------------------------------------------------------

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const months = (y0, m0, n) => Array.from({ length: n }, (_, i) => { const k = m0 - 1 + i; return `${y0 + Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`; });
const src = (over = {}) => ({ source: 'made_up', publisher: 'Made-up Publisher', title: 'Made-up Table', table: null, line: null, row: null, column: null, code: null, date: null, request: { method: 'GET', url: 'https://example.invalid/rows', body: null }, page: 'https://example.invalid/page', raw_path: 'data/raw/made_up/file.json', figure: null, cell: null, published_as: 'dollars', scale: 1, ...over });
const def = (id, over) => ({
  id, title: `Made-up ${id}`, short: id.slice(0, 20), category: 'budget', group: null, origin: 'publisher', publisher: 'Made-up Publisher', publisher_short: 'Treasury', program: 'Made-up', compilers: [{ name: 'Made-up', publisher_short: 'Treasury', from: null, to: null }],
  code: null, fred_id: null, measure: `What ${id} counts.`, frequency: 'month', kind: 'flow', unit: { key: 'usd', label: 'Dollars of each year', published_as: 'dollars', scale: 1, base: null, adjustment: null, decimals: 2 },
  axis: 'usd:flow:month', zero: true, crosses_zero: false, sign: 1, transforms: ['published', 'index', 'yoy'], converts: [], projection: null, calc: null,
  revision: { rule: 'not_revised', words: 'Not revised.' }, in_progress: null, updated: '2031-01-01', info: { what: `What ${id} is.`, why: 'Why.', facts: [], not_the_same_as: [] }, ...over,
});
/** A series file from its points: [period, value, text?], with optional marks, later figures, inputs and seams. */
const file = (id, format, points, { fys = null, marks = {}, restated = {}, inputs = {}, seams = [], sources = null, refs = null } = {}) => ({
  id, schema: 1, period_format: format, periods: points.map((p) => p[0]), values: points.map((p) => p[1]), texts: points.map((p) => (p[2] === undefined ? (p[1] === null ? null : String(p[1])) : p[2])),
  refs: refs ?? points.map(() => 0), ...(fys ? { fiscal_years: fys } : {}), marks, restated, inputs, sources: sources ?? [src()], seams,
});
const wave = (i, base, amp) => base + amp * Math.sin(i / 3) + base * 0.01 * i;

const AFTER = 2030; // the newest finished fiscal year of the made-up index
const CATALOG = (() => {
  const series = [], files = new Map();
  const add = (d, f) => { const parts = Array.isArray(f) ? f : [f]; d.parts = parts.map((p, i) => ({ from: p.periods[0], to: p.periods.at(-1), file: `charts/series/${d.id}${parts.length > 1 ? `/${i}` : ''}.json` })); d.first = parts[0].periods[0]; d.last = parts.at(-1).periods.at(-1); d.count = parts.reduce((t, p) => t + p.periods.length, 0); series.push(d); d.parts.forEach((p, i) => files.set(p.file, parts[i])); };
  // A fiscal-year flow, OMB's to 2014 and Treasury's after, converted every way, with CBO's projection and a year in progress.
  const fys = range(1940, AFTER);
  add(def('fy.flow', { title: 'Money in (made up)', short: 'Money in', origin: 'opengov', publisher_short: 'OpenGov', frequency: 'fiscal_year', kind: 'flow', axis: 'usd:flow:fiscal_year', converts: ['share', 'real', 'per_person'], compilers: [{ name: "OMB's Historical Tables", publisher_short: 'OMB', from: 'FY1940', to: 'FY2014' }, { name: "Treasury's statements", publisher_short: 'Treasury', from: 'FY2015', to: null }], projection: { key: 'receipts', share_key: 'receipts_share', vintage: '2031-01', label: 'CBO projection, January 2031', assumption: '' }, in_progress: { fiscal_year: AFTER + 1, through: `${AFTER}-11`, months: 2, value: 7.5e11, text: '750000000000.00', ref: 1 } }),
    file('fy.flow', 'fy', fys.map((y, i) => [`FY${y}`, Math.round(wave(i, 1e12, 2e11)) + (y < 2015 ? 0 : 0.25), y < 2015 ? String(Math.round((wave(i, 1e12, 2e11)) / 1e6)) : undefined]), {
      fys, seams: [{ after: 'FY2014', left: "OMB's Historical Tables", right: "Treasury's statements" }],
      sources: [src({ source: 'omb_historical_tables', publisher: 'Office of Management and Budget', title: 'OMB Historical Tables, Table 1.1', published_as: 'millions of dollars', scale: 1e6, cell: { fiscal_year: 1940, key: 'receipts' } }), src({ source: 'mts_table_9', title: 'Monthly Treasury Statement, Table 9', figure: { file: `fiscal-years/${AFTER}.json`, id: 'receipts.total' } })],
      refs: fys.map((y) => (y < 2015 ? 0 : 1)),
    }));
  // OMB publishes millions: the made-up values before 2015 are whole millions, so their texts are right.
  const fyFlow = files.get('charts/series/fy.flow.json');
  fyFlow.values = fyFlow.values.map((v, i) => (fys[i] < 2015 ? Number(fyFlow.texts[i]) * 1e6 : v));
  // A year-end balance, with CBO's projection of it.
  add(def('fy.stock', { title: 'Debt (made up)', short: 'Debt', origin: 'opengov', frequency: 'fiscal_year', kind: 'stock', axis: 'usd:stock', converts: ['share', 'real', 'per_person'], projection: { key: 'debt_public', share_key: 'debt_public_share', vintage: '2031-01', label: 'CBO projection, January 2031', assumption: '' } }),
    file('fy.stock', 'date', range(1990, AFTER).map((y, i) => [`${y}-09-30`, Math.round(wave(i, 5e12, 5e11))]), { fys: range(1990, AFTER) }));
  // A monthly flow that crosses zero, with a month restated later.
  const ms = months(2013, 10, 12 * (AFTER - 2013) + 2);
  add(def('month.cross', { title: 'Each month (made up)', short: 'Each month', crosses_zero: true, transforms: ['published'] }),
    file('month.cross', 'month', ms.map((m, i) => [m, Math.round(wave(i, 1e10, 3e10) - 2e10)]), { restated: { 5: { value: 1234567890, text: '1234567890.00', ref: 1 } }, sources: [src({ date: '2014-09-30' }), src({ date: '2015-09-30', request: { method: 'GET', url: 'https://example.invalid/later', body: null } })] }));
  // A quarterly flow at an annual rate.
  const qs = range(1990, AFTER).flatMap((y) => [1, 2, 3, 4].map((q) => `${y}-Q${q}`));
  add(def('quarter.flow', { title: 'Quarterly (made up)', short: 'Quarterly', publisher_short: 'BEA', frequency: 'quarter', axis: 'usd:flow:quarter:saar', unit: { key: 'usd', label: 'Dollars a year', published_as: 'millions of dollars', scale: 1e6, base: null, adjustment: 'seasonally adjusted annual rate', decimals: 0 } }),
    file('quarter.flow', 'quarter', qs.map((q, i) => [q, Math.round(wave(i, 2e13, 1e12))])));
  // A monthly rate, with a month never published.
  const rm = months(1990, 1, 12 * (AFTER - 1990 + 1));
  add(def('month.rate', { title: 'A rate (made up)', short: 'A rate', publisher_short: 'BLS', kind: 'rate', axis: 'percent:of_labor_force', zero: false, unit: { key: 'percent', label: 'Percent', published_as: 'percent', scale: 1, base: null, adjustment: 'seasonally adjusted', decimals: 1 }, transforms: ['published'] }),
    file('month.rate', 'month', rm.map((m, i) => [m, m === '2025-10' ? null : Number((20 + 2 * Math.sin(i / 3)).toFixed(1))]), { marks: { [rm.indexOf('2025-10')]: 'never_published' } }));
  // A monthly index, its last month preliminary.
  add(def('month.index', { title: 'An index (made up)', short: 'An index', publisher_short: 'BLS', kind: 'index', axis: 'index:1982-1984=100', zero: false, unit: { key: 'index', label: 'Index, 1982–84 = 100', published_as: 'index', scale: 1, base: '1982-1984=100', adjustment: null, decimals: 3 } }),
    file('month.index', 'month', rm.map((m, i) => [m, Number((100 + i * 0.4 + Math.sin(i)).toFixed(3))]), { marks: { [rm.length - 1]: 'preliminary' } }));
  // A daily yield in two decade parts, and a spread calculated from two inputs.
  const days = [];
  for (let d = dayOf('2015-01-02'); d <= dayOf(`${AFTER}-12-31`); d++) { const w = new Date(d * 864e5).getUTCDay(); if (w !== 0 && w !== 6) days.push(isoOf(d)); }
  const yields = days.map((d, i) => [d, Number((2 + Math.sin(i / 40) + (i % 7) * 0.01).toFixed(2))]);
  add(def('daily.yield', { title: 'A daily yield (made up)', short: 'A yield', frequency: 'day', kind: 'rate', axis: 'percent:interest', zero: false, unit: { key: 'percent', label: 'Percent a year', published_as: 'percent', scale: 1, base: null, adjustment: null, decimals: 2 }, transforms: ['published'] }),
    [file('daily.yield', 'date', yields.filter(([d]) => d < '2020-01-01'), { sources: [src({ code: '10 Yr' })] }), file('daily.yield', 'date', yields.filter(([d]) => d >= '2020-01-01'), { sources: [src({ code: '10 Yr', raw_path: 'data/raw/made_up/2020.json' })] })]);
  add(def('daily.spread', { title: 'A spread (made up)', short: 'A spread', origin: 'calculated', publisher_short: 'OpenGov', frequency: 'day', kind: 'rate', axis: 'percentage_points:spread', zero: false, crosses_zero: true, unit: { key: 'percentage_points', label: 'Percentage points', published_as: 'percent', scale: 1, base: null, adjustment: null, decimals: 2 }, transforms: ['published'], calc: { how: 'the yield minus 1', from: ['daily.yield'] } }),
    file('daily.spread', 'date', yields.slice(-300).map(([d, v]) => [d, Number((v - 1).toFixed(2)), null]), { inputs: Object.fromEntries(yields.slice(-300).map(([d, v], i) => [i, [['daily.yield', d, v.toFixed(2)], ['daily.yield', d, '1.00']]])), sources: [src({ code: '10 Yr' }), src({ code: '2 Yr' })] }));
  // A count a year, a stock a month keyed by its month, and a balance each week.
  add(def('year.count', { title: 'People (made up)', short: 'People', publisher_short: 'Census', frequency: 'year', kind: 'count', axis: 'persons', unit: { key: 'persons', label: 'Persons', published_as: 'persons', scale: 1, base: null, adjustment: null, decimals: 0 } }),
    file('year.count', 'year', range(1950, AFTER).map((y, i) => [String(y), 150e6 + i * 2e6])));
  add(def('month.stock', { title: 'Openings (made up)', short: 'Openings', publisher_short: 'BLS', kind: 'stock', axis: 'persons', unit: { key: 'persons', label: 'Job openings', published_as: 'thousands of persons', scale: 1e3, base: null, adjustment: 'seasonally adjusted', decimals: 0 } }),
    file('month.stock', 'month', months(2001, 1, 12 * (AFTER - 2001 + 1)).map((m, i) => [m, Math.round(wave(i, 7e6, 1e6) / 1e3) * 1e3, String(Math.round(wave(i, 7e6, 1e6) / 1e3))])));
  const weeks = []; for (let d = dayOf('2020-01-03'); d <= dayOf(`${AFTER}-12-31`); d += 7) weeks.push(isoOf(d));
  add(def('week.stock', { title: 'Cash (made up)', short: 'Cash', frequency: 'week', kind: 'stock', axis: 'usd:stock' }), file('week.stock', 'date', weeks.map((d, i) => [d, Math.round(wave(i, 7e11, 1e11))])));
  const catalog = { schema: 1, data_changed_at: '2031-01-01T00:00:00Z', categories: [{ key: 'budget', label: 'Federal budget', info: 'x', groups: [] }], series, presets: [
    { id: 'first', title: 'Money in, % of GDP', series: ['fy.flow'], transform: 'published', show: 'share', from: '1940', to: null, cbo: true, info: 'Made up.' },
    { id: 'missing', title: 'A series not listed', series: ['fy.flow', 'nowhere'], transform: 'published', show: 'dollars', from: null, to: null, cbo: false, info: 'Made up.' },
    { id: 'months', title: 'Each month', series: ['month.cross'], transform: 'published', show: 'dollars', from: '2013', to: null, cbo: false, info: 'Made up.' },
  ] };
  return { catalog, files };
})();
const { catalog, files: FILES } = CATALOG;
const DEFS = new Map(catalog.series.map((d) => [d.id, d]));
/** The made-up index: fiscal years 2015 to AFTER finished, AFTER + 1 in progress. */
const INDEX = { default_fiscal_year: AFTER, fiscal_years: range(2015, AFTER + 1).map((fy) => ({ fiscal_year: fy, complete: fy <= AFTER })), files: { charts: 'charts/catalog.json' } };
/** A made-up perspective.json: GDP from 1944 (OMB's to 1946, BEA's from 1947; none before, so those years cannot be a share), prices and people for every year. */
const P = {
  base: { fiscal_year: AFTER, cpi: 300, months_used: 12, never_published: [] },
  sources: { gdp: { url: 'https://example.invalid/gdp', raw_path: 'data/raw/made-up/gdp.json', alfred: 'https://example.invalid/alfred?d=' }, gdp_early: null, cpi: { url: 'https://example.invalid/cpi', raw_path: 'data/raw/made-up/cpi.json', bls_page: 'https://example.invalid/bls', publisher: 'U.S. Bureau of Labor Statistics', republished_by: null }, population: [{ file: 'v', title: 'Made-up estimates', url: 'https://example.invalid/pop', raw_path: 'data/raw/made-up/pop.json', years: [1940, AFTER + 1] }] },
  years: range(1940, AFTER + 1).map((fy) => ({
    fiscal_year: fy, period: `FY${fy}`, months: 12, gdp: fy >= 1944 ? 2e13 + fy * 1e9 : null, gdp_complete: fy >= 1944 && fy <= AFTER, gdp_source: fy >= 1947 ? 'bea_nipa' : fy >= 1944 ? 'omb_historical_tables' : null, gdp_quarters: fy >= 1947 ? [['Q1', '1'], ['Q2', '1'], ['Q3', '1'], ['Q4', '1']] : [], gdp_release: '2031-01-01', gdp_previous: null, gdp_cell: fy >= 1944 && fy < 1947 ? { text: '1', row: 1, unit: 'billions', url: 'https://example.invalid/omb', raw_path: 'data/raw/omb.json' } : null,
    cpi: 100 + (fy - 1940), cpi_months: months(fy - 1, 10, 12).map((m) => [m, (100 + (fy - 1940)).toFixed(3)]), cpi_never: [], cpi_complete: fy <= AFTER, cpi_debt_month: [`${fy}-09`, (100 + (fy - 1940)).toFixed(3)],
    population: 3e8, population_date: `${fy}-07-01`, population_file: 'v', population_basis: 'resident population', population_substitute: false,
  })),
};
// The cpi of each month: around its year's mean, so that a balance converted with its own month's index (September's,
// above the mean) and with its year's mean give different amounts.
for (const y of P.years) {
  y.cpi_months = months(y.fiscal_year - 1, 10, 12).map((m, k) => [m, (y.cpi + (k - 5.5) / 10).toFixed(3)]);
  y.cpi_debt_month = [...y.cpi_months.at(-1)];
}
/** Made-up projections.json: CBO's newest vintage, its first projected year the one after AFTER; shares of money in for two years only. */
const PR = (() => {
  const fys = range(AFTER + 1, AFTER + 10), vals = (base) => fys.map((fy, i) => ({ fiscal_year: fy, value: base * (1 + i / 20), text: String((base * (1 + i / 20)) / 1e9) }));
  return { publisher: 'CBO', dataset: '10-Year Budget Projections', commit: 'abcdef0123', newest: '2031-01', vintages: [{ vintage: '2031-01', label: 'January 2031', first_year: AFTER, url: 'https://example.invalid/cbo.csv', raw_path: 'data/raw/cbo/2031-01.json', series: {
    receipts: { variable: 'rev', unit: 'billions', values: vals(1.2e12) }, debt_public: { variable: 'debt', unit: 'billions', values: vals(6e12) },
    receipts_share: { variable: 'rev_gdp', unit: 'percent', values: fys.slice(0, 2).map((fy) => ({ fiscal_year: fy, value: 17.5, text: '17.5' })) },
    debt_public_share: { variable: 'debt_gdp', unit: 'percent', values: fys.map((fy) => ({ fiscal_year: fy, value: 100 + fy - AFTER, text: String(100 + fy - AFTER) })) },
  } }] };
})();
/** Every chosen series' file, joined from the parts the years asked for need: what the page hands the model once loaded. */
const filesFor = (state, cat = catalog, read = (p) => FILES.get(p)) => new Map(selectionOf(state, cat).chosen.map((c) => [c.id, { data: joinParts(partsFor(c.def, selectionOf(state, cat).from, selectionOf(state, cat).to).map((p) => read(p.file))) }]));
const modelOf = (state, extra = {}) => chartsModel({ catalog, state, files: filesFor(state), index: INDEX, P, Pr: PR, ...extra });
const ALL_IDS = catalog.series.map((d) => d.id);

// ---- Periods ------------------------------------------------------------------------------------------------------

test('periods: fiscal years before 1843 are calendar years, 1843 is January to June, then July to June to 1976 and October to September from 1977; the transition quarter is no fiscal year', () => {
  assert.deepEqual(periodBounds('FY1842'), { start: '1842-01-01', end: '1842-12-31' });
  assert.deepEqual(periodBounds('FY1843'), { start: '1843-01-01', end: '1843-06-30' });
  assert.deepEqual(periodBounds('FY1844'), { start: '1843-07-01', end: '1844-06-30' });
  assert.deepEqual(periodBounds('FY1976'), { start: '1975-07-01', end: '1976-06-30' });
  assert.deepEqual(periodBounds('FY1977'), { start: '1976-10-01', end: '1977-09-30' });
  // No fiscal year holds a day of July to September 1976, and every other day from 1789 to 2040 is in exactly one.
  const holders = (iso) => range(1789, 2040).filter((y) => { const b = periodBounds(`FY${y}`); return b.start <= iso && iso <= b.end; });
  for (const d of ['1976-07-01', '1976-08-15', '1976-09-30']) assert.deepEqual(holders(d), [], d);
  for (let d = dayOf('1789-01-01'); d <= dayOf('2040-09-30'); d += 13) { const iso = isoOf(d); if (iso < '1976-07-01' || iso > '1976-09-30') assert.equal(holders(iso).length, 1, iso); }
  // The other periods, and keys that are not periods.
  assert.deepEqual([periodBounds('2024'), periodBounds('2024-Q1'), periodBounds('2024-02'), periodBounds('2023-02'), periodBounds('2026-12-11')], [{ start: '2024-01-01', end: '2024-12-31' }, { start: '2024-01-01', end: '2024-03-31' }, { start: '2024-02-01', end: '2024-02-29' }, { start: '2023-02-01', end: '2023-02-28' }, { start: '2026-12-11', end: '2026-12-11' }]);
  for (const bad of ['TQ1976', 'FY76', '2024-13', '2024-02-30', '2024-Q5', '', null]) assert.equal(periodBounds(bad), null, String(bad));
  assert.deepEqual(['FY2026', '2026-Q3', '2026-11', '2026-12-11', '2025'].map(periodWords), ['FY2026', '2026 Q3', 'Nov 2026', 'Dec 11, 2026', '2025']);
});

test('where a point sits (spec §8.4): a flow is a step across its period; a dated value on its day; a stock keyed by a period on its last day; an average, rate, index or count at the middle', () => {
  const flow = placeOf({ kind: 'flow' }, 'FY2026'), b = periodBounds('FY2026');
  assert.deepEqual([flow.step, flow.x0, flow.x1], [true, dayOf(b.start), dayOf(b.end) + 1]);
  assert.deepEqual(placeOf({ kind: 'stock' }, '2026-09-30'), { x0: dayOf('2026-09-30'), x1: dayOf('2026-09-30'), x: dayOf('2026-09-30'), step: false, b0: dayOf('2026-09-30'), b1: dayOf('2026-09-30') + 1, date: true });
  assert.equal(placeOf({ kind: 'stock' }, '2026-10').x, dayOf('2026-10-31'));
  for (const kind of ['average', 'rate', 'index', 'count']) assert.equal(placeOf({ kind }, '2026-Q3').x, (dayOf('2026-07-01') + dayOf('2026-10-01')) / 2, kind);
  assert.equal(placeOf({ kind: 'rate' }, '2026-11-30').x, dayOf('2026-11-30'));
  // July to September 1976 belongs to no fiscal year: a fiscal-year line steps over it with a break, and a tag says so.
  const tq = modelOf({ s: ['fy.flow'], from: '1970', to: '1980' });
  assert.ok(tq.tags.some((t) => t.rule === 'absent' && t.words === 'Jul–Sep 1976 not drawn'));
  const g76 = chartGeometry(tq, 1000, 500), d76 = g76.panels[0].lines[0].d, x76 = g76.x(dayOf('1976-07-01'));
  assert.ok(pathNumbers(d76).some(([op, x]) => op === 'M' && Math.abs(x - g76.x(dayOf('1976-10-01'))) < 0.1), 'the line does not start again at October 1976');
  assert.ok(!pathNumbers(d76).some(([op, x]) => op === 'H' && x > x76 + 0.5 && x < g76.x(dayOf('1976-10-01')) - 0.5), 'the line is drawn across the transition quarter');
  assert.ok(!modelOf({ s: ['fy.flow'], from: '1980' }).tags.some((t) => /1976/.test(t.words)));
  // The year in progress of a fiscal-year flow is never one of its points.
  const m = modelOf({ s: ['fy.flow'], t: 'published', show: 'dollars' });
  assert.ok(!m.series[0].points.some((p) => p.period === `FY${AFTER + 1}`));
  assert.ok(m.series[0].points.every((p) => p.place.x1 <= dayOf(periodBounds(`FY${AFTER}`).end) + 1));
});

// ---- Choosing series ---------------------------------------------------------------------------------------------

test('choosing series: the first free slot and its colour, kept while the series stays chosen; at most four, a fifth refused; an empty slot kept in the address', () => {
  let slots = [];
  for (const id of ['a', 'b', 'c', 'd']) slots = toggle(slots, id).slots;
  assert.deepEqual(slots, ['a', 'b', 'c', 'd']);
  assert.deepEqual(toggle(slots, 'e'), { refused: FIFTH, slots });
  assert.equal(FIFTH, 'Up to 4 at once. Remove one first.');
  // Removing the first keeps the others' slots (and colours); a new one takes the empty slot.
  const less = toggle(slots, 'a').slots;
  assert.deepEqual(less, [null, 'b', 'c', 'd']);
  assert.deepEqual(toggle(less, 'e').slots, ['e', 'b', 'c', 'd']);
  assert.deepEqual(toggle(['a', 'b'], 'b').slots, ['a'], 'an empty slot at the end is not kept');
  assert.deepEqual(slotsOf(['a', 'a', 'b', null, null]), ['a', null, 'b'], 'the same series twice');
  assert.equal(MAX_SERIES, 4);
  assert.deepEqual(SLOTS.length, MAX_SERIES);
  // In the address: the slots in order, an empty one as nothing, no series at all as `s=`; each read back the same.
  const index = { default_fiscal_year: 2030, fiscal_years: [{ fiscal_year: 2030 }], files: {} }, all = TABS.map((t) => t.key);
  for (const s of [[null, 'b', 'c'], ['a'], [], ['x.y', null, null, 'z_1']]) {
    const hash = formatRoute({ tab: 'charts', s }, index);
    assert.deepEqual(parseRoute(hash, index, all).s, slotsOf(s), hash);
    assert.equal(formatRoute(parseRoute(hash, index, all), index), hash);
  }
  assert.equal(formatRoute({ tab: 'charts', s: [null, 'b'] }, index), '#/charts?s=,b');
  assert.equal(formatRoute({ tab: 'charts', s: [] }, index), '#/charts?s=');
  assert.equal(parseRoute('#/charts', index, all).s, null, 'no s: the default chart');
  // The series the catalog does not have are dropped and named; the rest keep their slots.
  const sel = selectionOf({ s: ['fy.flow', 'nowhere', 'month.rate'] }, catalog);
  assert.deepEqual([sel.slots, sel.dropped, sel.chosen.map((c) => [c.id, c.color])], [['fy.flow', null, 'month.rate'], ['nowhere'], [['fy.flow', SLOTS[0]], ['month.rate', SLOTS[2]]]]);
});

test('the default chart: the catalog\'s `default`, else (an older export) its first preset whose series are all listed, else none; its series and CBO\'s projection, the projection left out of the address where it is what the series give anyway, and nothing else', () => {
  const index = { default_fiscal_year: AFTER, fiscal_years: INDEX.fiscal_years, files: {} }, all = TABS.map((t) => t.key);
  const { presets, ...bare } = catalog;
  // `default` first, whatever the presets say; CBO's projection on for a series that has one is the default, so not written.
  for (const [d, want] of [
    [{ series: ['fy.flow'], cbo: true }, { s: ['fy.flow'], cbo: null }],
    [{ series: ['fy.flow'], cbo: false }, { s: ['fy.flow'], cbo: '0' }],
    [{ series: ['month.cross', 'fy.stock'], cbo: true }, { s: ['month.cross', 'fy.stock'], cbo: null }],
    [{ series: ['month.cross'], cbo: false }, { s: ['month.cross'], cbo: null }],
    [{ series: ['month.cross'], cbo: true }, { s: ['month.cross'], cbo: '1' }],
  ]) {
    const got = defaultChart({ ...catalog, default: d });
    assert.deepEqual(got, want, JSON.stringify(d));
    // As the address writes it and reads it back: the same series and the same projection; nothing about how amounts are shown or the years.
    const r = parseRoute(formatRoute({ tab: 'charts', ...got }, index), index, all);
    assert.deepEqual([r.s, r.cbo, r.show, r.from, r.to], [want.s, want.cbo, 'dollars', null, null], JSON.stringify(d));
    assert.deepEqual(Object.keys(got).sort(), ['cbo', 's']);
  }
  // An export without `default` (or with it null, as one of its series is not listed): the first preset whose series are
  // all listed ('missing' names one that is not), with its own projection; with neither, none.
  for (const cat of [catalog, { ...catalog, default: null }, { ...catalog, default: { series: ['nowhere'], cbo: true } }]) assert.deepEqual(defaultChart(cat), { s: ['fy.flow'], cbo: null });
  assert.deepEqual(defaultChart({ ...catalog, presets: [presets[1], presets[2]] }), { s: ['month.cross'], cbo: null });
  for (const cat of [bare, { ...bare, default: null }, { ...bare, presets: [presets[1]] }, { ...bare, default: { series: [], cbo: false } }, { ...bare, default: { series: ['fy.flow', 'fy.stock', 'month.cross', 'month.rate', 'month.index'], cbo: false } }, null]) assert.equal(defaultChart(cat), null, JSON.stringify(cat?.default));
});

// ---- Panels, transforms, conversion ---------------------------------------------------------------------------------

/** Every set of up to four made-up series. */
function* sets(ids = ALL_IDS, n = 4) { if (!n) { yield []; return; } for (let i = 0; i < ids.length; i++) for (const rest of sets(ids.slice(i + 1), n - 1)) yield [ids[i], ...rest]; }
const someSets = () => [...sets(ALL_IDS, 1), ...sets(ALL_IDS, 2), ...[...sets(ALL_IDS, 4)].filter((x, i) => i % 7 === 0)];

test('panels: two series share one only when their axes are the same after the transform or the conversion; never more than four series or four panels; in the order of the slots', () => {
  let seen = 0;
  for (const ids of someSets()) for (const t of ['published', 'index', 'yoy']) for (const show of ['dollars', 'share', 'real', 'per_person']) {
    const m = chartsModel({ catalog, state: { s: ids, t, show }, files: new Map(), index: INDEX, P, Pr: PR });
    seen++;
    assert.ok(m.series.length <= MAX_SERIES && m.panels.length <= MAX_PANELS, `${ids} ${t} ${show}`);
    for (const pn of m.panels) {
      const axes = new Set(m.series.filter((s) => pn.ids.includes(s.id)).map((s) => s.unit.axis));
      assert.deepEqual([...axes], [pn.axis], `${ids} ${t} ${show}: a panel mixes ${[...axes]}`);
    }
    // Every series is in exactly one panel, and the panels come in the order of their first series' slot.
    assert.deepEqual(m.panels.flatMap((p) => p.ids).sort(), m.series.map((s) => s.id).sort());
    const firsts = m.panels.map((p) => m.series.findIndex((s) => p.ids.includes(s.id)));
    assert.deepEqual(firsts, [...firsts].sort((a, b) => a - b));
  }
  assert.ok(seen > 400);
  // Money and counts start from zero; a rate or an index fits its values; an index has room for 100.
  const z = modelOf({ s: ['fy.flow', 'month.rate', 'year.count'] }), zg = chartGeometry(z, 1000, 900);
  for (const [i, pn] of z.panels.entries()) {
    const values = z.series.filter((x) => pn.ids.includes(x.id)).flatMap((x) => x.points.filter((p) => p.value !== null).map((p) => p.value));
    const [lo, hi] = zg.panels[i].frame.domain ? [zg.panels[i].ticks[0].value, zg.panels[i].ticks.at(-1).value] : [];
    if (pn.zero) assert.ok(lo <= 0 && hi >= Math.max(...values), `${pn.axis} does not start from zero`);
    else { const step = zg.panels[i].ticks[1].value - lo; assert.ok(lo <= Math.min(...values) && lo > Math.min(...values) - step - 1e-9, `${pn.axis} does not fit its values: from ${lo}, step ${step}`); }
  }
  const ix = modelOf({ s: ['month.index'], t: 'index', from: '2020' });
  assert.ok(chartGeometry(ix, 1000, 600).panels[0].hundred !== null, 'no line at 100 on an index');
  // As a share of GDP the two converted series share one panel; as published they do not.
  assert.equal(modelOf({ s: ['fy.flow', 'fy.stock'], show: 'share' }).panels.length, 1);
  assert.equal(modelOf({ s: ['fy.flow', 'fy.stock'], show: 'dollars' }).panels.length, 2);
  assert.equal(modelOf({ s: ['fy.flow', 'fy.stock'], show: 'real' }).panels.length, 2, 'a flow and a stock in real terms');
});

test('Index = 100 and the change from a year earlier: offered only when every series chosen allows it (never a percentage, a series crossing zero, or a daily change), calculated, labelled, and drawn as published otherwise', () => {
  assert.deepEqual(offerOf([], 'index').on, false);
  const reasons = { 'month.rate': 'a percentage', 'month.cross': 'it has values at or below zero', 'daily.spread': 'a percentage' };
  for (const [id, why] of Object.entries(reasons)) {
    const sel = selectionOf({ s: ['fy.flow', id], t: 'index' }, catalog);
    assert.equal(sel.offers.index.on, false, id);
    assert.ok(sel.offers.index.why.includes(`${DEFS.get(id).title} (${why})`), `${id}: ${sel.offers.index.why}`);
    assert.equal(sel.t, 'published', `${id}: asked for an index, drawn as published`);
  }
  assert.equal(selectionOf({ s: ['week.stock'], t: 'yoy' }, catalog).offers.yoy.on, true);
  const daily = { ...DEFS.get('daily.yield'), unit: { ...DEFS.get('daily.yield').unit, key: 'usd' }, transforms: ['published', 'index', 'yoy'] };
  assert.match(offerOf([{ def: daily }], 'yoy').why, /a daily series/);
  // Index: each series divided by its first point in the first year every one has a value, times 100.
  const m = modelOf({ s: ['fy.flow', 'month.index', 'year.count'], t: 'index', from: '1980' });
  assert.equal(m.t, 'index');
  const baseYear = Math.max(1980, 1990, 1950);
  assert.equal(m.panels.length, 1);
  assert.equal(m.panels[0].label, `Index, ${baseYear} = 100 · calculated by OpenGov`);
  for (const s of m.series) {
    const d = s.data, bk = s.points.find((p) => p.calc?.kind === 'index').calc.base;
    assert.equal(d.periods[bk], s.id === 'fy.flow' ? `FY${baseYear}` : s.id === 'year.count' ? String(baseYear) : `${baseYear}-01`, s.id);
    for (const p of s.points) if (p.value !== null) assert.equal(p.value, (p.raw / d.values[bk]) * 100);
    const sheet = pointSheet(m, s.id, s.points.findLast((p) => p.value !== null).k);
    assert.match(words(sheet.conv.made), new RegExp(`Calculated by OpenGov: .* ÷ .*\\(${periodWords(d.periods[bk])}, the first point of the base year\\) × 100`), s.id);
  }
  // Change from a year earlier: the same month, quarter or fiscal year a year before; for a weekly series, 52 weeks.
  const y = modelOf({ s: ['fy.flow', 'quarter.flow', 'month.index', 'week.stock'], t: 'yoy' });
  assert.equal(y.panels[0].label, 'Change from a year earlier, % · calculated by OpenGov');
  for (const s of y.series) for (const p of s.points.filter((x) => x.value !== null)) {
    const prior = s.data.periods[p.calc.prior], want = s.id === 'week.stock' ? isoOf(dayOf(p.period) - 364) : p.period.replace(/^(FY)?(\d{4})/, (m0, fy, yr) => `${fy ?? ''}${Number(yr) - 1}`);
    assert.equal(prior, want, `${s.id} ${p.period}`);
    assert.equal(p.value, (p.raw / s.data.values[p.calc.prior] - 1) * 100);
  }
  // As published, nothing is calculated.
  assert.ok(modelOf({ s: ['fy.flow'] }).series[0].points.every((p) => p.calc === null && p.value === p.raw));
});

test('"Show amounts as" converts only the series the catalog marks for it, with web/perspective.js convert(); a point it cannot convert is a gap named in a tag; every other series is drawn as published, and says so; an index or change is not converted', () => {
  for (const show of ['share', 'real', 'per_person']) {
    const m = modelOf({ s: ['fy.flow', 'fy.stock', 'month.rate'], show });
    for (const s of m.series) {
      const marked = Boolean(DEFS.get(s.id).converts.includes(show));
      assert.equal(s.converted, marked, `${show} ${s.id}`);
      for (const p of s.points) {
        if (!marked) { assert.equal(p.value, p.raw, `${show} ${s.id} ${p.period}`); continue; }
        const c = convert(p.raw, p.fy, show, P, s.def.kind === 'stock' ? { stock: true, month: p.period.slice(0, 7) } : {});
        assert.equal(p.value, c.reason ? null : c.value, `${show} ${s.id} ${p.period}`);
      }
    }
    assert.ok(m.tags.some((t) => t.rule === 'asis' && t.words === `${DEFS.get('month.rate').short}: not converted`), show);
    assert.ok(!m.tags.some((t) => t.rule === 'asis' && /^Money in|^Debt/.test(t.words)), show);
    for (const t of m.tags) assert.equal(checkTag(t), '', `${show}: ${t.words}`);
  }
  // Made-up GDP begins in 1944: as a share of GDP, the years before are not drawn, and a tag says so; where GDP changes from OMB's figures to BEA's, a hairline says so.
  const share = modelOf({ s: ['fy.flow'], show: 'share' });
  assert.ok(share.series[0].points.filter((p) => p.fy < 1944).every((p) => p.value === null));
  assert.ok(share.series[0].points.filter((p) => p.fy >= 1944).every((p) => p.value !== null));
  const gap = share.tags.find((t) => t.rule === 'absent' && /^\d{4}/.test(t.words));
  assert.equal(gap?.words, '1940–1943 not drawn');
  assert.deepEqual(share.seams.filter((x) => /GDP/.test(x.right)).map((x) => [x.x, x.right]), [[dayOf(periodBounds('FY1947').start), "GDP: OMB's figures before 1947"]]);
  assert.ok(!modelOf({ s: ['fy.flow'], show: 'dollars' }).seams.some((x) => /GDP/.test(x.right)), 'a GDP seam in dollars');
  assert.match(bodyText(gap.body), /1940: .*GDP/);
  // An index uses the published amounts: no series is converted, and no asis tag is drawn.
  const idx = modelOf({ s: ['fy.flow', 'month.index'], t: 'index', show: 'share' });
  assert.ok(idx.series.every((s) => !s.converted) && !idx.tags.some((t) => t.rule === 'asis'));
});

test('a fiscal year not over is never a point: its amount so far is in the note of a tag, "FY{fy} so far ({n} months) not drawn"', () => {
  const m = modelOf({ s: ['fy.flow', 'fy.stock'] });
  const late = m.tags.filter((t) => t.rule === 'late');
  assert.deepEqual(late.map((t) => t.words), [`FY${AFTER + 1} so far (2 months) not drawn`]);
  assert.equal(checkTag(late[0]), '');
  const amount = late[0].body.find((p) => p && typeof p === 'object' && 'sheet' in p);
  assert.equal(amount.text, '$750B');
  assert.equal(amount.load, AFTER, 'its pop-up is the figure of the year\'s own file');
  assert.ok(late[0].body.some((p) => p?.tag === 'a' && p.attrs.href === `#/overview?fy=${AFTER + 1}`), 'no way to the year in Overview');
});

test('CBO\'s projection: dashed only after the newest finished year, on a band, in dollars or as a share of GDP (CBO\'s own shares, stopping where they do); in any other way, or switched off, none, and a tag says why', () => {
  for (const show of ['dollars', 'share']) {
    const m = modelOf({ s: ['fy.flow', 'fy.stock'], show });
    for (const s of m.series) {
      assert.ok(s.projection, `${show} ${s.id}`);
      assert.ok(s.projection.points.every((p) => p.fy > AFTER), `${show} ${s.id}: a projected year not after ${AFTER}`);
      if (show === 'share') { const fys = PR.vintages[0].series[`${s.def.projection.key}_share`].values.map((v) => v.fiscal_year); assert.deepEqual(s.projection.points.filter((p) => p.value !== null).map((p) => p.fy), fys, s.id); }
    }
    assert.equal(m.band.x, dayOf(periodBounds(`FY${AFTER + 1}`).start));
    assert.ok(m.tags.some((t) => t.rule === 'projection' && /not money spent/.test(t.words)));
    if (show === 'share') { assert.ok(m.tags.some((t) => t.rule === 'measure' && t.words === "CBO's GDP · BEA's GDP")); assert.ok(m.tags.some((t) => t.rule === 'absent' && t.words === `Money in: CBO ${AFTER + 3}–${AFTER + 10} not drawn`)); }
    // Drawn: every dashed line lies after the newest finished year (but for the step into it), and no other line does.
    for (const width of WIDTHS) {
      const size = chartSize(width, 900, m), g = chartGeometry(m, size.width, size.height), cut = g.x(dayOf(periodBounds(`FY${AFTER}`).end) + 1);
      for (const pn of g.panels) for (const l of pn.lines) {
        const xs = [...(l.d ?? '').matchAll(/[MLH](-?[\d.]+)/g)].map((x) => Number(x[1]));
        if (l.dashed) assert.ok(xs.slice(1).every((x) => x >= cut - 1), `${show} ${width}: a dashed line before the projection`);
        else assert.ok(xs.every((x) => x <= cut + 1), `${show} ${width}: a solid line after ${AFTER}`);
      }
    }
  }
  for (const [state, why] of [[{ show: 'real' }, /dollars and as a share of GDP only/], [{ show: 'per_person' }, /dollars and as a share of GDP only/], [{ t: 'index' }, /Index = 100/], [{ t: 'yoy' }, /Index = 100/]]) {
    const m = modelOf({ s: ['fy.flow'], ...state });
    assert.ok(m.series.every((s) => !s.projection), JSON.stringify(state));
    const tag = m.tags.find((t) => t.words === 'No CBO projection in this mode');
    assert.ok(tag, JSON.stringify(state));
    assert.match(bodyText(tag.body), why);
  }
  const off = modelOf({ s: ['fy.flow'], cbo: '0' });
  assert.ok(off.series.every((s) => !s.projection) && !off.band && !off.tags.some((t) => /CBO/.test(t.words)));
  // No series with a projection: no box, no projection.
  assert.equal(selectionOf({ s: ['month.rate'] }, catalog).projected, false);
});

test('the tooltip: each series\' own point at a moment, the one whose period holds it, or for a series of days the nearest within half its spacing, each with its own period; "—" where there is none; the lead flow\'s period shaded', () => {
  const m = modelOf({ s: ['fy.flow', 'quarter.flow', 'month.rate', 'daily.yield'], from: '2015' });
  for (let at = m.domain[0]; at < m.domain[1]; at += 17.3) {
    const tp = tipAt(m, at);
    tp.rows.forEach((r, i) => {
      const s = m.series[i];
      if (r.projection) return;
      if (r.k < 0) { assert.equal(r.text, '—'); return; }
      const p = s.points[r.k];
      assert.equal(r.period, periodWords(p.period));
      assert.equal(r.text, pointText(s, p));
      if (!p.place.date) assert.ok(p.place.b0 <= at && at < p.place.b1, `${s.id} at ${isoOf(at)}: ${p.period}`);
      else { const near = s.points.reduce((b, q, k) => (Math.abs(q.place.x - at) < Math.abs(s.points[b].place.x - at) ? k : b), 0); assert.equal(Math.abs(p.place.x - at), Math.abs(s.points[near].place.x - at), `${s.id} at ${isoOf(at)}`); }
    });
    const lead = m.series[0].points.find((p) => p.place.b0 <= at && at < p.place.b1);
    if (lead) assert.deepEqual(tp.shade, { x0: Math.max(lead.place.b0, m.domain[0]), x1: Math.min(lead.place.b1, m.domain[1]) });
  }
  // A month never published: "—", and the line breaks there with a tag.
  const r = modelOf({ s: ['month.rate'] }), gap = r.series[0].points.find((p) => p.period === '2025-10');
  assert.deepEqual(tipAt(r, gap.place.x).rows[0].text, '—');
  assert.ok(r.tags.some((t) => t.rule === 'absent' && t.words === 'Oct 2025 not drawn'));
  // A day past either end of a daily series is not one of its points.
  const d = modelOf({ s: ['daily.yield'] }).series[0].points;
  assert.equal(pointAt(d, d[0].place.x - 30), -1);
  assert.equal(pointAt(d, d.at(-1).place.x + 30), -1);
});

// ---- Drawing -----------------------------------------------------------------------------------------------------

test('the min-max envelope: at most two points a pixel column, each column\'s lowest and highest kept, and the first and last points', () => {
  const pts = Array.from({ length: 5000 }, (_, i) => ({ i, x: 10 + (i / 4999) * 290, y: i === 123 ? null : 50 + 40 * Math.sin(i / 7) + (i % 13) }));
  const env = envelope(pts, 10, 300);
  assert.ok(env.length <= 2 * 290 + 3, `${env.length} points`);
  assert.equal(env.find((p) => p.y !== null), pts.find((p) => p.y !== null));
  assert.equal(env.at(-1), pts.at(-1));
  const cols = new Map();
  for (const p of pts.filter((q) => q.y !== null)) { const c = Math.min(289, Math.floor(p.x - 10)); const b = cols.get(c) ?? { lo: Infinity, hi: -Infinity }; b.lo = Math.min(b.lo, p.y); b.hi = Math.max(b.hi, p.y); cols.set(c, b); }
  for (const [c, b] of cols) { const kept = env.filter((p) => p.y !== null && Math.min(289, Math.floor(p.x - 10)) === c).map((p) => p.y); assert.ok(kept.includes(b.lo) && kept.includes(b.hi), `column ${c}`); }
  assert.deepEqual(env.map((p) => p.i), [...env.map((p) => p.i)].sort((a, b) => a - b), 'not in order');
  // The first and last points are kept even where neither is its column's lowest or highest.
  const ends = [{ i: 0, x: 0.1, y: 50 }, { i: 1, x: 0.2, y: 10 }, { i: 2, x: 0.3, y: 90 }, ...Array.from({ length: 30 }, (_, k) => ({ i: k + 3, x: 1 + k * 0.03, y: 40 + (k % 5) })), { i: 33, x: 2.1, y: 10 }, { i: 34, x: 2.2, y: 90 }, { i: 35, x: 2.5, y: 50 }];
  const kept = envelope(ends, 0, 3);
  assert.deepEqual([kept[0].i, kept.at(-1).i], [0, 35]);
  const few = pts.slice(0, 50);
  assert.equal(envelope(few, 10, 300), few, 'fewer points than columns are kept as they are');
});

test('the chart\'s size (§3.2): from 1100 pixels as wide as the main column less the open list (SIDE) or, collapsed, its rail (RAIL), and clamp(360, window − 200, 760) high; below 1100 the list takes no width and the height is 60% of the window, at least 300', () => {
  assert.deepEqual([SIDE, RAIL], [300 + 24, 40 + 16]);
  const m = modelOf({ s: ['fy.flow'] });
  for (const page of [1100, 1280, 1440, 1920]) {
    const open = chartSize(page, 900, m, { side: SIDE }), rail = chartSize(page, 900, m, { side: RAIL }), none = chartSize(page, 900, m);
    assert.deepEqual([rail.width - open.width, none.width - rail.width], [SIDE - RAIL, RAIL], `at ${page}`);
  }
  for (const [high, want] of [[400, 360], [560, 360], [561, 361], [900, 700], [960, 760], [1600, 760]]) assert.equal(chartSize(1440, high, m, { side: SIDE }).height, want, `a window ${high} high`);
  for (const page of [340, 390, 760, 1099]) {
    assert.equal(chartSize(page, 900, m, { side: SIDE }).width, chartSize(page, 900, m).width, `at ${page}`);
    assert.deepEqual([chartSize(page, 900, m).height, chartSize(page, 400, m).height], [540, 300], `at ${page}`);
  }
});

test('drawing helpers: a year mark about every 90 pixels (months where fewer than two years fit, days where fewer than two months do), steps that meet where their periods meet, and panels stacked on one axis', () => {
  for (const [a, b] of [['1790-01-01', '2036-10-01'], ['1940-01-01', '2026-12-31'], ['2013-10-01', '2026-12-01'], ['2026-01-01', '2026-12-11'], ['2026-03-02', '2026-04-28'], ['2026-03-02', '2026-03-09'], ['2025-12-20', '2026-01-12'], ['2021-02-03', '2021-03-18']]) for (const width of [280, 700, 1200]) {
    const d0 = dayOf(a), d1 = dayOf(b), ts = dateTicks(d0, d1, width);
    assert.ok(ts.length >= 1, `${a}–${b} at ${width}`);
    ts.slice(1).forEach((t, i) => assert.ok(((t.day - ts[i].day) / (d1 - d0)) * width >= Math.max(textWidth(t.text, 12) + 4, 60), `${a}–${b} at ${width}: ${ts[i].text} and ${t.text} too close`));
    assert.ok(ts.every((t) => t.day >= d0 && t.day <= d1));
  }
  assert.deepEqual(dateTicks(dayOf('2026-01-01'), dayOf('2026-12-11'), 1200).map((t) => t.text).slice(0, 3), ['Jan 2026', 'Feb 2026', 'Mar 2026']);
  assert.equal(stepPath([{ x0: 0, x1: 10, y: 5 }, { x0: 10, x1: 20, y: 7 }, { x0: 20, x1: 30, y: null }, { x0: 30, x1: 40, y: 1 }]), 'M0.0,5.0H10.0V7.0H20.0M30.0,1.0H40.0');
  const fs = timeFrame({ width: 500, margin: { l: 40, r: 60 }, tops: [40, 24], height: 120, gap: 18, x: [0, 100], ys: [[0, 10], [-5, 5]] });
  assert.deepEqual(fs.map((f) => [f.top, f.bottom, f.left, f.right]), [[40, 160, 40, 440], [202, 322, 40, 440]]);
  assert.equal(fs[1].y(0), (202 + 322) / 2);
});

/** What is wrong with a chart's geometry: a point outside its panel, words outside the chart, or two words that overlap. */
function problemsOf(g, where) {
  const out = [];
  for (const pn of g.panels) {
    const f = pn.frame;
    for (const p of pn.points) {
      const xs = p.x0 !== undefined ? [p.x0, p.x1] : [p.x];
      if (!xs.every((x) => x >= f.left - 0.01 && x <= f.right + 0.01) || !(p.y >= f.top - 0.01 && p.y <= f.bottom + 0.01)) out.push(`${where}: ${p.id} ${p.k ?? p.j} at ${xs.map((x) => x.toFixed(1))},${p.y.toFixed(1)} is outside ${f.left.toFixed(1)}–${f.right.toFixed(1)} by ${f.top.toFixed(1)}–${f.bottom.toFixed(1)}`);
    }
    if (f.bottom - f.top < 120 - 0.01) out.push(`${where}: a panel ${(f.bottom - f.top).toFixed(0)} pixels high`);
  }
  // (Words drawn in a size of their own, as the ribbons of who held office are, are measured in it.)
  const boxes = g.texts.map((t) => { const z = t.size ?? CH_TEXT, w = textWidth(t.text, z), left = t.anchor === 'end' ? t.x - w : t.anchor === 'middle' ? t.x - w / 2 : t.x; return { t, left, right: left + w, top: t.y - z * 0.8, bottom: t.y + z * 0.25 }; });
  for (const b of boxes) if (b.left < -0.5 || b.right > g.width + 0.5 || b.top < -0.5 || b.bottom > g.height + 0.5) out.push(`${where}: “${b.t.text}” runs off the chart`);
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => { if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) out.push(`${where}: “${a.t.text}” and “${b.t.text}” overlap`); }));
  return out;
}
const draws = (m, width, where) => { const size = chartSize(width, 900, m); return problemsOf(chartGeometry(m, size.width, size.height), `${where} at ${width}`); };

test('made-up charts at 340, 390, 760, 1280 and 1440 pixels: every point inside its panel, no words off the chart, and none overlapping, in every way of drawing them', () => {
  const problems = [];
  for (const ids of [...sets(ALL_IDS, 1), ['fy.flow', 'fy.stock', 'month.rate', 'daily.yield'], ['month.cross', 'quarter.flow', 'month.stock', 'year.count'], ['fy.flow', 'month.index', 'week.stock', 'daily.spread']]) {
    for (const state of [{ t: 'published', show: 'dollars' }, { t: 'published', show: 'share' }, { t: 'index' }, { t: 'yoy' }, { from: '2024', to: '2025' }]) {
      const m = modelOf({ s: ids, ...state });
      for (const width of WIDTHS) problems.push(...draws(m, width, `${ids} ${JSON.stringify(state)}`));
      if (problems.length > 12) break;
    }
  }
  assert.deepEqual(problems.slice(0, 12), []);
});

// ---- Pop-ups, the table and the CSV ----------------------------------------------------------------------------------

test('a point\'s pop-up names its source, measure, period and the request that returns it; a figure of a year\'s own file and an OMB cell give the site\'s own pop-ups; a calculated point says how and from what; a restated month gives the later figure', () => {
  const m = modelOf({ s: ['month.cross', 'month.index', 'daily.spread', 'daily.yield'] });
  for (const s of m.series) for (const p of s.points.filter((x, k) => x.value !== null && (k % 97 === 0 || x.restated || x.mark || k === s.points.length - 1))) {
    const sh = pointSheet(m, s.id, p.k), text = `${sh.label} ${words(sh.src)} ${sh.req ?? ''}`;
    assert.ok(sh.label.includes(periodWords(p.period)), `${s.id} ${p.period}: the period`);
    assert.ok(text.includes(s.def.measure), `${s.id} ${p.period}: the measure`);
    assert.ok(text.includes('Made-up Publisher'), `${s.id} ${p.period}: the source`);
    assert.match(text, /(GET|POST) https:\/\//, `${s.id} ${p.period}: the request`);
    assert.equal(sh.amountText, pointText(s, p));
    if (p.restated) { assert.ok(sh.chips.includes('Restated later')); assert.match(words(sh.src), /prints .* as .*1,234,567,890|\$1\.23B/); }
    if (p.mark === 'preliminary') assert.ok(sh.chips.includes('Preliminary'));
    if (s.def.origin === 'calculated') assert.match(words(sh.src), /Calculated by OpenGov: the yield minus 1\..*A daily yield \(made up\), .*as published/);
  }
  // A Treasury figure, once its year's file is loaded, and an OMB cell, from history.json.
  const f = modelOf({ s: ['fy.flow'] }), pts = f.series[0].points;
  const last = pts.at(-1), file = { fiscal_year: AFTER, figures: { 'receipts.total': { id: 'receipts.total', label: 'Receipts', value: last.raw, prior: null, src: 'mts_table_9', date: `${AFTER}-09-30`, field: 'x', rows: [['1', 'Total', String(last.raw)]], calc: 'row', verify_url: 'https://example.invalid/verify', raw_path: 'data/raw/x.json', desc: 'Money collected.' } }, period: `FY${AFTER}` };
  const part = pointPart(f, 'fy.flow', last.k);
  assert.equal(part.load, AFTER);
  assert.match(words(part.sheet(file).src), /U\.S\. Treasury, money collected/);
  const H = { edition: { budget_year: 2031 }, years: [{ fiscal_year: 1940, omb: { receipts: { value: pts[0].raw, text: pts[0].text, unit: 'millions', table: '1.1', row: 6, column: 'Receipts', url: 'https://example.invalid/omb.xlsx', raw_path: 'data/raw/omb.json' } } }] };
  assert.match(words(pointSheet(f, 'fy.flow', 0, { H }).src), /OMB, Historical Tables, Budget for Fiscal Year 2031, Table 1\.1, row 6/);
  // Converted: the amount as drawn, and how it was converted.
  const sh = modelOf({ s: ['fy.flow'], show: 'share' });
  const pk = sh.series[0].points.findLast((p) => p.value !== null);
  assert.equal(pointSheet(sh, 'fy.flow', pk.k).amountText, valueText(sh.series[0].unit, pk.value));
  assert.match(words(pointSheet(sh, 'fy.flow', pk.k).conv.made), /As a share of GDP: .* calculated by OpenGov/);
  // CBO's projected point: its own pop-up, which says it is not money spent.
  assert.match(pointSheet(f, 'fy.flow', 0, { projection: true }).banner, /not money spent/);
});

/** A CSV file read back: rows of cells, quotes undone. */
function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; continue; }
    if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\r') continue; else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else cell += c;
  }
  return rows;
}

test('the CSV (spec §8.6): its header, one row per series and point drawn in range, CBO\'s marked as a projection, each value read back as drawn; and the table newest first, at most 500 rows', () => {
  for (const state of [{ s: ['fy.flow', 'month.cross', 'daily.spread'] }, { s: ['fy.flow', 'fy.stock'], show: 'share' }, { s: ['month.index', 'quarter.flow'], t: 'yoy', from: '2020', to: '2026' }]) {
    const m = modelOf(state), [head, ...rows] = parseCsv(csvOf(m));
    // Its last column, `line`, is the year of a line in Year by year (spec §4.0), and empty over time.
    assert.deepEqual(head, ['series_id', 'series_title', 'publisher', 'publisher_code', 'measure', 'period', 'period_start', 'period_end', 'kind', 'value_published', 'text_published', 'unit_published', 'transform', 'show', 'value_shown', 'unit_shown', 'calculation', 'source_url', 'request', 'saved_file', 'line']);
    assert.ok(rows.every((r) => r.length === head.length && r.at(-1) === ''), 'a row over time has a line');
    const want = m.series.flatMap((s) => [...s.points.filter((p) => p.inRange && p.value !== null).map((p) => [s.id, p.period, 'x', p.value, s]), ...(s.projection?.points ?? []).filter((p) => p.inRange && p.value !== null).map((p) => [s.id, p.period, 'projection', p.value, s])]);
    assert.equal(rows.length, want.length, JSON.stringify(state));
    rows.forEach((r, i) => {
      const [id, period, kind, value, s] = want[i];
      assert.deepEqual([r[0], r[5]], [id, period]);
      if (kind === 'projection') assert.equal(r[8], 'projection');
      else assert.ok(['actual', 'calculated'].includes(r[8]));
      const shown = Number(r[14]);
      assert.ok(Math.abs(shown - (s.unit.key === 'share' ? value * 100 : value)) <= 1e-9 * Math.max(1, Math.abs(shown)), `${id} ${period}: ${r[14]} read back, ${value} drawn`);
      assert.deepEqual([r[6], r[7]], [periodBounds(period).start, periodBounds(period).end]);
    });
    assert.match(csvName(m), /^opengov-chart-[\w.+-]+-\d{4}-\d{4}\.csv$/);
  }
  const m = modelOf({ s: ['daily.yield', 'month.rate'] }), t = tableOf(m);
  assert.equal(t.rows.length, 500);
  assert.ok(t.more > 0);
  assert.deepEqual(t.head, ['Period', ...m.series.map((s) => s.def.short)]);
  t.rows.slice(1).forEach((r, i) => assert.ok(r.at <= t.rows[i].at, 'not newest first'));
});

test('a series in decade parts: only the parts the years need are loaded, and they are joined with each point\'s source, mark and inputs kept', () => {
  const d = DEFS.get('daily.yield');
  assert.deepEqual(partsFor(d, 2021, null).map((p) => p.file), [d.parts[1].file]);
  assert.deepEqual(partsFor(d, null, 2016).map((p) => p.file), [d.parts[0].file]);
  assert.equal(partsFor(d).length, 2);
  const [a, b] = d.parts.map((p) => FILES.get(p.file)), j = joinParts([a, b]);
  assert.equal(j.periods.length, a.periods.length + b.periods.length);
  assert.equal(j.sources[j.refs[a.periods.length]].raw_path, b.sources[b.refs[0]].raw_path);
  assert.deepEqual(joinParts([{ ...a, marks: { 3: 'preliminary' } }, { ...b, marks: { 2: 'never_published' }, inputs: { 1: [['x', 'p', 't']] } }]).marks, { 3: 'preliminary', [a.periods.length + 2]: 'never_published' });
});

// ---- The real export ---------------------------------------------------------------------------------------------

const EXPORT = new URL('../data/export/', import.meta.url);
const real = (p) => JSON.parse(readFileSync(new URL(p, EXPORT), 'utf8'));
const realIndex = existsSync(new URL('index.json', EXPORT)) ? real('index.json') : null;
const REAL = realIndex?.files?.charts && existsSync(new URL(realIndex.files.charts, EXPORT)) ? real(realIndex.files.charts) : null;
const realFile = (key) => (realIndex?.files?.[key] && existsSync(new URL(realIndex.files[key], EXPORT)) ? real(realIndex.files[key]) : null);

test('the real catalog: every series loads, joined from its parts, with the first and last period and the count the catalog gives, and draws alone with every point inside its panel and no words overlapping', (t) => {
  if (!REAL) return t.skip('there is no charts export');
  const [P1, Pr1, H1] = [realFile('perspective'), realFile('projections'), realFile('history')];
  const problems = [];
  for (const d of REAL.series) {
    const data = joinParts(d.parts.map((p) => real(p.file)));
    if ([data.periods[0], data.periods.at(-1), data.periods.length].join() !== [d.first, d.last, d.count].join()) problems.push(`${d.id}: ${data.periods[0]}–${data.periods.at(-1)} (${data.periods.length}), catalog ${d.first}–${d.last} (${d.count})`);
    const m = chartsModel({ catalog: REAL, state: { s: [d.id] }, files: new Map([[d.id, { data }]]), index: realIndex, P: P1, Pr: Pr1, H: H1 });
    if (!m.series[0].points.some((p) => p.value !== null)) problems.push(`${d.id}: nothing drawn`);
    for (const tag of m.tags) if (checkTag(tag)) problems.push(`${d.id}: ${checkTag(tag)}`);
    for (const width of [390, 1440]) problems.push(...draws(m, width, d.id));
    // Every point's pop-up names its period, and its measure, publisher and request: a GET or POST that returns its row; an
    // OMB cell, the site's own pop-up of OMB's workbook and row. (One of Treasury's own figures is the pop-up of its year's file, checked in site-page.)
    for (const p of m.series[0].points.filter((x) => x.value !== null)) {
      const src = data.sources[data.refs[p.k]], sh = pointSheet(m, d.id, p.k, { H: H1 }), text = `${sh.label} ${words(sh.src)} ${sh.req ?? ''} ${words(sh.conv?.made ?? [])}`;
      const say = (what) => problems.push(`${d.id} ${p.period}: the pop-up ${what}`);
      if (!sh.label.includes(periodWords(p.period))) say('names no period');
      if (src?.figure) continue;
      if (src?.cell ? !/\bOMB\b.*Table [\d.]+, row/.test(text) : !(text.includes(d.measure) && text.includes(src?.publisher ?? '\u0000') && /(GET|POST) https:\/\//.test(text))) say('does not name its measure, publisher and request');
      if (/\bnull\b|\bundefined\b|\bNaN\b/.test(text)) say('prints a missing value');
      if (problems.length > 12) break;
    }
    if (problems.length > 12) break;
  }
  assert.deepEqual(problems.slice(0, 12), []);
});

test('the real default chart is listed and draws at 340, 390, 760, 1280 and 1440 pixels, in every way of showing amounts, with every point inside its panel and no words overlapping; its tags keep their rules', (t) => {
  if (!REAL) return t.skip('there is no charts export');
  const [P1, Pr1, H1] = [realFile('perspective'), realFile('projections'), realFile('history')];
  const first = defaultChart(REAL);
  assert.ok(first && first.s.length, 'the real catalog gives no default chart');
  assert.ok(first.s.every((id) => REAL.series.some((d) => d.id === id)));
  const problems = [];
  for (const show of ['dollars', 'share', 'real', 'per_person']) {
    const state = { ...first, show }, sel = selectionOf(state, REAL);
    const files = new Map(sel.chosen.map((c) => [c.id, { data: joinParts(partsFor(c.def, sel.from, sel.to).map((x) => real(x.file))) }]));
    const m = chartsModel({ catalog: REAL, state, files, index: realIndex, P: P1, Pr: Pr1, H: H1 });
    for (const tag of m.tags) if (checkTag(tag)) problems.push(`${show}: ${checkTag(tag)}`);
    for (const width of WIDTHS) problems.push(...draws(m, width, show));
    // The CSV reads back as many rows as are drawn.
    const drawn = m.series.reduce((n, s) => n + s.points.filter((x) => x.inRange && x.value !== null).length + (s.projection?.points ?? []).filter((x) => x.inRange && x.value !== null).length, 0);
    if (parseCsv(csvOf(m)).length - 1 !== drawn) problems.push(`${show}: the CSV has ${parseCsv(csvOf(m)).length - 1} rows, ${drawn} drawn`);
  }
  assert.deepEqual(problems.slice(0, 12), []);
});

// ---- Package S7: values as published, calculated points, the side panel's list -------------------------------------

test('a value as published keeps its publisher\'s decimals (194.9, not 194.900); calculated or converted, the unit\'s; homes started are whole homes a year, and the axis reads 1.5M', () => {
  const ix = { key: 'index', decimals: 3 }, pc = { key: 'percent', decimals: 2 }, pp = { key: 'percentage_points', decimals: 2 };
  assert.deepEqual([valueText(ix, 194.9, '194.9'), valueText(ix, 337.196, '337.196'), valueText(ix, 194.9), valueText(pc, 4, '4.0'), valueText(pc, 3.627, '3.627'), valueText(pp, 0.5, '0.50'), valueText(ix, 5, 'n/a')], ['194.9', '337.196', '194.900', '4.0%', '3.627%', '0.50 points', '5.000']);
  const hu = { key: 'housing_units', decimals: 0 };
  assert.deepEqual([valueText(hu, 1309000, '1309'), valueText(hu, 87000, '87')], ['1,309,000 homes a year', '87,000 homes a year']);
  assert.deepEqual([0, 500000, 1500000, 2000000].map((v) => axisText(hu, v)), ['0', '500K', '1.5M', '2M']);
  // Money in thousands on an axis: "$40K", as the site's other axes give millions and up.
  assert.deepEqual([0, 500, 40000, -60000, 2.5e6, 4e12].map((v) => axisText({ key: 'usd' }, v)), ['$0', '$500', '$40K', '−$60K', '$2.5M', '$4T']);
  assert.equal(axisText({ key: 'usd_chained_2017' }, 50000), '$50K');
  // In the model: an index whose publisher printed one decimal is given with one, in the tooltip, the table, the readout's amount and the pop-up; an index calculated from it with the unit's.
  const one = { ...FILES.get('charts/series/month.index.json'), sources: [src({ published_as: 'index' })] };
  one.values = one.values.map((v) => Number(v.toFixed(1))); one.texts = one.values.map((v) => v.toFixed(1));
  const m = chartsModel({ catalog, state: { s: ['month.index'] }, files: new Map([['month.index', { data: one }]]), index: INDEX, P, Pr: PR });
  const s = m.series[0], p = s.points.findLast((x) => x.value !== null);
  assert.equal(pointText(s, p), p.text);
  assert.equal(tipAt(m, p.place.x).rows[0].text, p.text);
  assert.equal(tableOf(m).rows[0].cells[0], p.text);
  assert.equal(pointPart(m, 'month.index', p.k).text, p.text);
  assert.ok(words(pointSheet(m, 'month.index', p.k).src).includes(`${p.text} (published in index: ${p.text})`));
  // A figure made of several published rows has no one text: its pop-up never prints a missing one.
  const rows = { ...FILES.get('charts/series/month.cross.json') }; rows.texts = rows.texts.map(() => null);
  const mr = chartsModel({ catalog, state: { s: ['month.cross'] }, files: new Map([['month.cross', { data: rows }]]), index: INDEX, P, Pr: PR }), rk = mr.series[0].points.findLast((x) => x.value !== null && !x.restated).k;
  const rsaid = words(pointSheet(mr, 'month.cross', rk).src);
  assert.ok(rsaid.includes(`Exactly ${exact(mr.series[0].points[rk].raw)}, made of the published rows the request returns`) && !/\bnull\b|undefined/.test(rsaid), rsaid);
  const ixm = chartsModel({ catalog, state: { s: ['month.index'], t: 'yoy' }, files: new Map([['month.index', { data: one }]]), index: INDEX, P, Pr: PR }), q = ixm.series[0].points.findLast((x) => x.value !== null);
  assert.equal(pointText(ixm.series[0], q), valueText(ixm.series[0].unit, q.value));
});

test('a calculated point\'s pop-up gives the value exactly as worked out (money to the cent) and each input as published, with its unit, source and request; an index or a change gives both its published inputs exactly', () => {
  // A made-up holding calculated in dollars from a figure in billions and one in dollars, as the Federal Reserve's holdings are.
  const def = { ...DEFS.get('fy.stock'), id: 'calc.usd', title: 'Holdings (made up)', origin: 'calculated', calc: { how: 'the first minus the second', from: ['fy.stock'] }, converts: [], projection: null, parts: [{ from: '2030-09-30', to: '2030-09-30', file: 'x' }] };
  const data = file('calc.usd', 'date', [['2030-09-30', 4564187445050.26, null]], { inputs: { 0: [['fy.stock', '2030-09-30', '12311.0'], ['fy.stock', '2030-09-30', '7746812554949.74']] }, sources: [src({ published_as: 'billions of dollars', code: 'A' }), src({ published_as: 'dollars', code: 'B', request: { method: 'GET', url: 'https://example.invalid/b', body: null } })] });
  const cat = { ...catalog, series: [...catalog.series, def] };
  const m = chartsModel({ catalog: cat, state: { s: ['calc.usd'] }, files: new Map([['calc.usd', { data }]]), index: INDEX, P, Pr: PR });
  const said = words(pointSheet(m, 'calc.usd', 0).src);
  assert.match(said, /Exactly \$4,564,187,445,050\.26 · Calculated by OpenGov: the first minus the second\./);
  assert.match(said, /12311\.0 \(billions of dollars\) as published · .*7746812554949\.74 \(dollars\) as published · .*GET https:\/\/example\.invalid\/b/);
  // A calculated spread: its value as worked out, in its unit.
  const sp = modelOf({ s: ['daily.spread'] }), k = sp.series[0].points.findLastIndex((x) => x.value !== null);
  assert.match(words(pointSheet(sp, 'daily.spread', k).src), new RegExp(`· ${String(Number(sp.series[0].points[k].raw.toPrecision(10))).replace('.', '\\.')} points · Calculated by OpenGov`));
  // An index of money: both inputs to the cent, and the result before it is rounded for the chart.
  const ix = modelOf({ s: ['fy.flow'], t: 'index', from: '1990' }), s = ix.series[0], p = s.points.findLast((x) => x.value !== null), b = p.calc.base;
  const made = words(pointSheet(ix, 'fy.flow', p.k).conv.made);
  assert.ok(made.includes(`${exact(p.raw)} (${periodWords(p.period)}) ÷ ${exact(s.data.values[b])} (${periodWords(s.data.periods[b])}`), made);
  assert.ok(made.includes(`× 100 = ${Number(p.value.toPrecision(10))}.`), made);
  const yo = modelOf({ s: ['month.index'], t: 'yoy' }), ys = yo.series[0], yp = ys.points.findLast((x) => x.value !== null);
  assert.ok(words(pointSheet(yo, 'month.index', yp.k).conv.made).includes(`(${valueText(DEFS.get('month.index').unit, yp.raw, yp.text)} (${periodWords(yp.period)}) ÷ ${valueText(DEFS.get('month.index').unit, ys.data.values[yp.calc.prior], ys.data.texts[yp.calc.prior])}`));
});

test('a point a way of showing amounts cannot convert is named in its tag by its fiscal year, or by its day where it is a day that is not a year\'s end (the newest day of the debt), never by a year it does not close', () => {
  const base = FILES.get('charts/series/fy.stock.json');
  // A year-end dated the day after (as Treasury dated the early ones), the made-up year-ends, and a day in December of the year in progress.
  const data = { ...base, periods: ['1919-07-01', ...base.periods, `${AFTER}-12-10`], values: [2.5e10, ...base.values, base.values.at(-1)], texts: [null, ...base.texts, null], refs: [0, ...base.refs, 0], fiscal_years: [1919, ...base.fiscal_years, AFTER + 1] };
  const m = chartsModel({ catalog, state: { s: ['fy.stock'], show: 'share', cbo: '0' }, files: new Map([['fy.stock', { data }]]), index: INDEX, P, Pr: PR });
  const tag = m.tags.find((x) => x.rule === 'absent');
  assert.equal(tag?.words, `1919, Dec 10, ${AFTER} not drawn`);
  assert.ok(!tag.words.includes(String(AFTER + 1)), tag.words);
  assert.match(bodyText(tag.body), new RegExp(`Dec 10, ${AFTER}: `));
  assert.equal(checkTag(tag), '');
});

test('the side panel\'s list: the catalog\'s categories in order, those in no group first and each group nested, with counts; a search finds by title, short name, publisher, code or FRED id, every word, in any case; a series of a category not named still listed', () => {
  const cat = { ...catalog, categories: [{ key: 'budget', label: 'Budget', info: 'About it.', groups: [{ key: 'g', label: 'A group' }] }, { key: 'empty', label: 'Nothing here', groups: [] }], series: catalog.series.map((d, i) => ({ ...d, group: i % 3 === 0 ? 'g' : null, category: i === catalog.series.length - 1 ? 'unnamed' : 'budget', code: i === 1 ? 'LNS14000000' : d.code, fred_id: i === 2 ? 'UNRATE' : null })) };
  const all = listOf(cat, '');
  assert.deepEqual(all.map((c) => [c.key, c.count]), [['budget', cat.series.length - 1], ['unnamed', 1]]);
  assert.deepEqual(all[0].series.map((d) => d.id), cat.series.filter((d, i) => d.category === 'budget' && d.group !== 'g').map((d) => d.id));
  assert.deepEqual(all[0].groups.map((g) => [g.key, g.series.map((d) => d.id)]), [['g', cat.series.filter((d) => d.category === 'budget' && d.group === 'g').map((d) => d.id)]]);
  assert.deepEqual(all.flatMap((c) => [...c.series, ...c.groups.flatMap((g) => g.series)]).map((d) => d.id).sort(), cat.series.map((d) => d.id).sort());
  for (const [q, want] of [['unrate', [cat.series[2].id]], ['lns14000000', [cat.series[1].id]], [cat.series[0].short.toUpperCase(), cat.series.filter((d) => matches(d, cat.series[0].short)).map((d) => d.id)], ['made-up publisher MONEY', cat.series.filter((d) => /money/i.test(`${d.title} ${d.short}`)).map((d) => d.id)], ['no such words', []]]) {
    assert.deepEqual(listOf(cat, q).flatMap((c) => [...c.series, ...c.groups.flatMap((g) => g.series)]).map((d) => d.id).sort(), [...want].sort(), q);
  }
  assert.ok(!matches({ title: 'Money in', short: 'In' }, 'money out'), 'every word must be found');
});

test('a row\'s line: the newest value in its unit, its period, its publisher, and where a series stops when it ends further behind the newest data than its publisher\'s usual delay', () => {
  const at = (d) => ({ ...catalog, data_changed_at: `${d}T00:00:00.000Z` });
  const m = { ...DEFS.get('month.rate'), latest: { period: '2030-11', text: '4.0', value: 4, mark: null }, last: '2030-11' };
  assert.deepEqual(rowLine(m, at('2030-12-12')), { value: '4.0%', period: 'Nov 2030', publisher: 'BLS', late: null });
  assert.equal(lateOf(m, at('2031-03-01')), null);
  assert.equal(lateOf(m, at('2031-06-01')), 'Nov 2030');
  for (const [frequency, last, ok, late] of [['day', '2030-12-11', '2030-12-20', '2031-01-15'], ['week', '2030-12-09', '2030-12-25', '2031-01-30'], ['quarter', '2030-Q3', '2031-03-01', '2031-06-01'], ['year', '2029', '2030-12-12', '2031-08-01'], ['fiscal_year', 'FY2030', '2031-09-01', '2031-11-15']]) {
    const d = { ...m, frequency, last };
    assert.equal(lateOf(d, at(ok)), null, `${frequency} on ${ok}`);
    assert.match(lateOf(d, at(late)) ?? '', /^[A-Z][a-z]{2} \d{4}$/, `${frequency} on ${late}`);
  }
  assert.equal(lateOf(m, { ...catalog, data_changed_at: null }), null);
  assert.equal(rowLine({ ...m, latest: null }, at('2030-12-12')).value, null);
});

test('a series\' ⓘ (spec §8.8, §3.3): its newest value, period and publisher, and where it stops when it stops early; what it is; its publisher, program and code, how often, its adjustment, calendar or fiscal periods and how it is revised; its FRED id as a link only, and whose numbers OpenGov takes; its facts; what it is not the same as; why', () => {
  const d = { ...DEFS.get('month.rate'), compilers: [{ name: 'Current Population Survey', publisher_short: 'BLS', from: null, to: null }], publisher: 'U.S. Bureau of Labor Statistics', program: 'Current Population Survey', code: 'LNS14000000', fred_id: 'UNRATE', unit: { ...DEFS.get('month.rate').unit, adjustment: 'seasonally adjusted' }, revision: { rule: 'revised_by_publisher', words: 'Revised each January.' }, info: { what: 'The share without work.', why: 'Hard times.', facts: ['October 2025 was never published.'], not_the_same_as: [{ id: 'payrolls', title: 'Jobs on payrolls', words: 'A count of jobs.' }] }, latest: { period: '2030-11', text: '4.0', value: 4, mark: null }, last: '2030-11' };
  const at = (day) => ({ ...catalog, data_changed_at: `${day}T00:00:00.000Z` });
  const lines = seriesNote(d, at('2030-12-12')).map((parts) => words(parts));
  // (How it is revised on a line of its own, and the series it is not the same as named in a sentence of its own: S9, so
  // the site's words never run the catalog's on past 25 words.)
  assert.deepEqual(lines, ['Newest: 4.0% · Nov 2030 · BLS', 'The share without work.', 'U.S. Bureau of Labor Statistics, Current Population Survey, LNS14000000 · monthly · seasonally adjusted · calendar months', 'Revised each January.', 'Also on FRED as UNRATE ↗. OpenGov takes the numbers from BLS.', 'October 2025 was never published.', 'Not the same as Jobs on payrolls. A count of jobs.', 'Why: Hard times.']);
  // Its first line is rowLine's words, with where it stops when it ends further behind the newest data than its publisher's usual delay.
  const l = rowLine(d, at('2031-06-01'));
  assert.equal(words(seriesNote(d, at('2031-06-01'))[0]), `Newest: ${l.value} · ${l.period} · ${l.publisher} · stops at ${l.late}`);
  assert.equal(l.late, 'Nov 2030');
  // No newest value at all: no such line, and nothing missing printed.
  assert.equal(words(seriesNote({ ...d, latest: null }, at('2030-12-12'))[0]), 'The share without work.');
  const fred = seriesNote(d, at('2030-12-12'))[4][0];
  assert.deepEqual([fred.tag, fred.attrs.href], ['a', 'https://fred.stlouisfed.org/series/UNRATE']);
  // OpenGov's own series take their numbers from their compilers; a fiscal-year flow says so; no FRED id, no FRED line.
  const own = seriesNote({ ...DEFS.get('fy.flow'), fred_id: 'FYFR' }).map((parts) => words(parts));
  assert.ok(own.includes('Also on FRED as FYFR ↗. OpenGov takes the numbers from OMB and Treasury.'), own.join(' | '));
  assert.match(own[1], / · each fiscal year \(October to September from 1977\)( · |$)/);
  assert.match(words(seriesNote(DEFS.get('fy.stock'))[1]), / · at the end of each fiscal year( · |$)/);
  assert.doesNotMatch(words(seriesNote(DEFS.get('fy.stock'))[1]), /each fiscal year · .*each fiscal year/);
  assert.ok(!seriesNote(DEFS.get('month.cross')).some((parts) => /FRED/.test(words(parts))));
});

test('a series\' ⓘ on the real catalog (S9): the site\'s own words never make a sentence past 25 words; a sentence that runs past is the catalog\'s own, as written', (t) => {
  if (!REAL) return t.skip('there is no charts export');
  const count = (x) => x.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  for (const d of REAL.series) {
    // The catalog's own words: what it is, its facts, how it is revised, why, what it is not the same as, and its citation
    // (publisher, program and code, the first field of a line of fields, which is split at " · ").
    const own = [d.info?.what, ...(d.info?.facts ?? []), d.revision?.words, d.info?.why, ...(d.info?.not_the_same_as ?? []).map((n) => n.words), [d.publisher, d.program, d.code].filter(Boolean).join(', ')].filter(Boolean).map(String);
    const theirs = (x) => own.some((o) => o.includes(x)) || (x.startsWith('Why: ') && own.some((o) => o.includes(x.slice(5))) && count(x.slice(5)) > 25);
    for (const line of seriesNote(d, REAL).map((parts) => words(parts))) for (const x of line.split(' · ').flatMap(overlong)) assert.ok(theirs(x), `${d.id}: “${x}”`);
  }
});

test('the chart says lines moving together are not cause and effect only where its series come from more than one category', () => {
  const mixed = { ...catalog, series: catalog.series.map((d) => (d.id === 'month.rate' ? { ...d, category: 'jobs' } : d)) };
  assert.equal(chartsModel({ catalog: mixed, state: { s: ['fy.flow', 'month.index'] }, index: INDEX, P, Pr: PR }).together, null);
  assert.equal(chartsModel({ catalog: mixed, state: { s: ['fy.flow', 'month.rate'] }, index: INDEX, P, Pr: PR }).together, TOGETHER);
  assert.equal(TOGETHER, 'Lines that move together do not show that one causes the other.');
});

test('the real catalog in the side panel: every series listed once and found by its own code and FRED id; every value it prints (its row, its first and last points, its axis) formatted in its unit, never a bare run of digits', (t) => {
  if (!REAL) return t.skip('there is no charts export');
  const [P1, Pr1] = [realFile('perspective'), realFile('projections')];
  const listed = listOf(REAL, '').flatMap((c) => [...c.series, ...c.groups.flatMap((g) => g.series)]).map((d) => d.id);
  assert.deepEqual([...listed].sort(), REAL.series.map((d) => d.id).sort());
  assert.equal(new Set(listed).size, listed.length);
  const bare = /(?<![\d.,])\d{5,}/, problems = [];
  for (const d of REAL.series) {
    for (const q of [d.code, d.fred_id].filter(Boolean)) if (!listOf(REAL, q).some((c) => [...c.series, ...c.groups.flatMap((g) => g.series)].some((x) => x.id === d.id))) problems.push(`${d.id}: “${q}” does not find it`);
    const line = rowLine(d, REAL);
    if (!line.value || bare.test(line.value)) problems.push(`${d.id}: its row prints “${line.value}”`);
    const data = joinParts(d.parts.map((p) => real(p.file)));
    const m = chartsModel({ catalog: REAL, state: { s: [d.id], show: 'dollars' }, files: new Map([[d.id, { data }]]), index: realIndex, P: P1, Pr: Pr1 });
    const s = m.series[0], drawn = s.points.filter((p) => p.value !== null);
    for (const p of [drawn[0], drawn.at(-1)]) { const w = pointText(s, p); if (bare.test(w)) problems.push(`${d.id} ${p.period}: “${w}”`); }
    const size = chartSize(1440, 900, m), g = chartGeometry(m, size.width, size.height);
    for (const tk of g.panels.flatMap((pn) => pn.ticks)) if (bare.test(tk.text)) problems.push(`${d.id}: the axis prints “${tk.text}”`);
    if (problems.length > 12) break;
  }
  assert.deepEqual(problems.slice(0, 12), []);
});

// ---- The final review: projections said, balances at their month's prices, tags said once, inputs exactly ----------

test('CBO\'s projected point says it is a projection wherever it is shown or read out: its row of the tooltip (read out by the slider and pinned under the chart) ends its period with ", CBO projection" and carries CBO\'s pill, its row of the table says so too; the tooltip\'s title stays the period', () => {
  for (const show of ['dollars', 'share']) {
    const m = modelOf({ s: ['fy.flow', 'month.rate'], show }), s = m.series[0];
    const p = s.projection.points.find((x) => x.value !== null && x.inRange), tp = tipAt(m, p.place.x), r = tp.rows[0];
    assert.deepEqual([r.projection, r.period, r.publisher, r.text], [true, `${periodWords(p.period)}, CBO projection`, 'CBO', valueText(s.unit, p.value)], show);
    assert.equal(tp.title, periodWords(p.period), show);
    // A finished year's point is the series' own, and says nothing of CBO.
    const q = s.points.findLast((x) => x.value !== null), rq = tipAt(m, q.place.x).rows[0];
    assert.deepEqual([rq.projection, rq.period, rq.publisher], [false, periodWords(q.period), s.def.publisher_short], show);
    const projected = tableOf(m).rows.filter((x) => x.cells[0] !== '—' && x.key.endsWith(' (CBO)'));
    assert.ok(projected.length > 0, show);
    for (const row of projected) assert.match(row.period, /^FY\d{4}, CBO projection$/, show);
  }
});

test('a balance in real terms is converted with the price index of its own month, never its fiscal year\'s mean (which differs)', () => {
  const m = modelOf({ s: ['fy.stock'], show: 'real' }), s = m.series[0];
  let n = 0;
  for (const p of s.points.filter((x) => x.value !== null)) {
    const y = P.years.find((x) => x.fiscal_year === p.fy), own = Number(y.cpi_months.find(([k]) => k === p.period.slice(0, 7))[1]);
    assert.notEqual(own, y.cpi, `${p.period}: the made-up month's index is its year's mean, so this test cannot tell`);
    assert.ok(Math.abs(p.value - (p.raw * P.base.cpi) / own) <= 1e-6 * Math.abs(p.value), `${p.period}: ${p.value}, should be ${(p.raw * P.base.cpi) / own}`);
    n++;
  }
  assert.ok(n > 10);
});

test('the tags say each thing once: series whose lines break at the same periods for the same reason share one tag naming each; the series not converted share one; a fact that only names the periods not drawn is not repeated, and one that says more is the reason given', () => {
  const rate = DEFS.get('month.rate'), data = FILES.get('charts/series/month.rate.json');
  const named = (id, short, facts) => ({ ...rate, id, title: `${short} (made up)`, short, parts: rate.parts, info: { ...rate.info, facts } });
  const cat = { ...catalog, series: [...catalog.series, named('rate.a', 'Rate A', ['No value is published for October 2025.']), named('rate.b', 'Rate B', ['No value is published for October 2025.']), named('rate.c', 'Rate C', ['Table 8 of the October 2025 statement prints no holdings for this fund. The November 2025 statement gives $1.00 at the start of fiscal year 2026.'])] };
  const files = (ids) => new Map(ids.map((id) => [id, { data }]).concat([['fy.flow', { data: FILES.get('charts/series/fy.flow.json') }]]));
  const at = (ids, show = 'share') => chartsModel({ catalog: cat, state: { s: ['fy.flow', ...ids], show, from: '2020' }, files: files(ids), index: INDEX, P, Pr: PR });
  const m = at(['rate.a', 'rate.b']), absent = m.tags.filter((t) => t.rule === 'absent' && /Oct 2025/.test(t.words)), asis = m.tags.filter((t) => t.rule === 'asis');
  assert.deepEqual(absent.map((t) => [t.words, bodyText(t.body)]), [['Rate A · Rate B: Oct 2025 not drawn', 'Rate A (made up); Rate B (made up): Oct 2025 is not drawn: its source prints no value for it. The lines break there.']]);
  assert.deepEqual(asis.map((t) => [t.words, bodyText(t.body)]), [['Rate A · Rate B: not converted', "Drawn as published: Rate A (made up); Rate B (made up). Show amounts as converts only the series the catalog marks for it: OpenGov's fiscal-year budget amounts and the debt's year-end balances."]]);
  // A fact that says more than that no value is published is the reason, as given.
  const c = at(['rate.a', 'rate.c']).tags.filter((t) => t.rule === 'absent' && /Oct 2025/.test(t.words));
  assert.deepEqual(c.map((t) => [t.words, bodyText(t.body)]), [
    ['Rate A: Oct 2025 not drawn', 'Rate A (made up): Oct 2025 is not drawn: its source prints no value for it. The line breaks there.'],
    ['Rate C: Oct 2025 not drawn', 'Rate C (made up): Oct 2025 is not drawn. Table 8 of the October 2025 statement prints no holdings for this fund. The November 2025 statement gives $1.00 at the start of fiscal year 2026. The line breaks there.'],
  ]);
  // Alone, a series' tags do not name it; nothing anywhere says the same sentence twice.
  const one = chartsModel({ catalog: cat, state: { s: ['rate.a'], from: '2020' }, files: files(['rate.a']), index: INDEX, P, Pr: PR });
  assert.deepEqual(one.tags.map((t) => [t.words, bodyText(t.body)]), [['Oct 2025 not drawn', 'Rate A (made up): Oct 2025 is not drawn: its source prints no value for it. The line breaks there.']]);
  for (const t of [...m.tags, ...one.tags]) {
    assert.equal(checkTag(t), '', t.words);
    const said = bodyText(t.body).split(/(?<=\.)\s+/);
    assert.equal(new Set(said).size, said.length, `“${t.words}” says a sentence twice: ${bodyText(t.body)}`);
    assert.doesNotMatch(bodyText(t.body), /\(No value is published/, t.words);
  }
  assert.equal(new Set(m.tags.map((t) => t.words)).size, m.tags.length, 'two tags say the same');
});

test('the amount so far of a fiscal year not over is in dollars of each year, and says so wherever the chart shows amounts another way', () => {
  for (const show of ['share', 'real', 'per_person']) {
    const late = modelOf({ s: ['fy.flow'], show }).tags.find((t) => t.rule === 'late');
    assert.match(bodyText(late.body), /: money in \(made up\) \$750B, in dollars of each year\. Open in Overview\.$/, show);
  }
  assert.match(bodyText(modelOf({ s: ['fy.flow'] }).tags.find((t) => t.rule === 'late').body), /: money in \(made up\) \$750B\. Open in Overview\.$/);
});

test('Index = 100 and the change from a year earlier give both published inputs exactly, so that the sum shown works out: a count in whole units, chained dollars to the cent, an index as its publisher printed it', () => {
  const qs = range(1990, AFTER).flatMap((y) => [1, 2, 3, 4].map((q) => `${y}-Q${q}`));
  const chained = { ...DEFS.get('quarter.flow'), id: 'quarter.real', title: 'Real output (made up)', short: 'Real output', kind: 'flow', axis: 'usd_chained_2017:flow:quarter:saar', unit: { key: 'usd_chained_2017', label: 'Chained 2017 dollars a year', published_as: 'millions of chained 2017 dollars', scale: 1e6, base: null, adjustment: 'seasonally adjusted annual rate', decimals: 0 } };
  const real = file('quarter.real', 'quarter', qs.map((q, i) => { const mil = Math.round(wave(i, 2e7, 7e5)); return [q, mil * 1e6, mil.toLocaleString('en-US')]; }), { sources: [src({ published_as: 'millions of chained 2017 dollars', scale: 1e6 })] });
  const cat = { ...catalog, series: [...catalog.series, chained] };
  const number = (w) => Number(w.replace(/−/g, '-').replace(/[^\d.-]/g, ''));
  let n = 0;
  for (const [t, form] of [['index', /^Calculated by OpenGov: (.+?) \([^)]*\) ÷ (.+?) \([^)]*, the first point of the base year\) × 100 = (-?[\d.e+-]+)\./], ['yoy', /^Calculated by OpenGov: \((.+?) \([^)]*\) ÷ (.+?) \([^)]*, a year before\) − 1\) × 100 = (-?[\d.e+-]+)%\./]]) {
    const files = new Map([['month.stock', { data: FILES.get('charts/series/month.stock.json') }], ['quarter.real', { data: real }], ['month.index', { data: FILES.get('charts/series/month.index.json') }]]);
    const m = chartsModel({ catalog: cat, state: { s: ['month.stock', 'quarter.real', 'month.index'], t, from: '2010' }, files, index: INDEX, P, Pr: PR });
    for (const s of m.series) for (const p of s.points.filter((x, k) => x.value !== null && x.inRange && k % 7 === 0)) {
      const made = words(pointSheet(m, s.id, p.k).conv.made), hit = form.exec(made);
      assert.ok(hit, `${t} ${s.id} ${p.period}: ${made}`);
      const [a, b, result] = [number(hit[1]), number(hit[2]), Number(hit[3])];
      const back = t === 'index' ? (a / b) * 100 : (a / b - 1) * 100;
      // The inputs are the published values, and the result is what they give (to the ten figures it is printed with).
      assert.deepEqual([a, b], [p.raw, s.data.values[t === 'index' ? p.calc.base : p.calc.prior]], `${t} ${s.id} ${p.period}: ${made}`);
      assert.ok(Math.abs(back - result) <= 1e-9 * Math.max(1, Math.abs(result)), `${t} ${s.id} ${p.period}: ${hit[1]} and ${hit[2]} give ${back}, the pop-up says ${result}`);
      n++;
    }
  }
  assert.ok(n > 30, `${n} pop-ups`);
});

// ---- Zooming (spec §3.8) ---------------------------------------------------------------------------------------------

const edge = (key, end = false) => dayOf(periodBounds(key)[end ? 'end' : 'start']) + (end ? 1 : 0);

test('the marks along the bottom where fewer than two months fit: a day every 1, 2, 7 or 14 days ("Mar 5"), the smallest step 60 pixels allow, the weekly ones on Mondays; months again once two fit', () => {
  const MON = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) ([1-9]|[12]\d|3[01])$/;
  const steps = new Set();
  for (const [a, b] of [['2026-03-02', '2026-03-09'], ['2026-03-02', '2026-03-30'], ['2026-03-10', '2026-04-28'], ['2025-12-20', '2026-01-12'], ['2021-02-03', '2021-03-18']]) for (const width of [280, 390, 700, 1200]) {
    const d0 = dayOf(a), d1 = dayOf(b), ts = dateTicks(d0, d1, width), where = `${a}–${b} at ${width}`;
    assert.ok(ts.length >= 1 && ts.every((t) => MON.test(t.text)), `${where}: ${ts.map((t) => t.text)}`);
    // Each mark names its own day.
    for (const t of ts) assert.equal(t.text, `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(isoOf(t.day).slice(5, 7)) - 1]} ${Number(isoOf(t.day).slice(8))}`, where);
    const gaps = new Set(ts.slice(1).map((t, i) => t.day - ts[i].day));
    assert.ok(gaps.size <= 1, `${where}: uneven marks`);
    const n = [...gaps][0] ?? null;
    if (n !== null) {
      steps.add(n);
      assert.ok([1, 2, 7, 14].includes(n), `${where}: a mark every ${n} days`);
      assert.ok(n * (width / (d1 - d0)) >= 60 - 1e-9, `${where}: marks ${((n * width) / (d1 - d0)).toFixed(0)} pixels apart`);
      // The smallest step that leaves 60 pixels.
      const smaller = [1, 2, 7, 14].filter((k) => k < n);
      assert.ok(smaller.every((k) => k * (width / (d1 - d0)) < 60), `${where}: ${n} days where a smaller step fits`);
      if (n >= 7) assert.ok(ts.every((t) => new Date(t.day * 864e5).getUTCDay() === 1), `${where}: not on Mondays`);
    }
  }
  assert.ok(steps.size >= 3, `only steps of ${[...steps]} days were met`);
  // Two months and more: months, as before.
  assert.ok(dateTicks(dayOf('2026-02-10'), dayOf('2026-05-20'), 1200).every((t) => /^[A-Z][a-z]{2} \d{4}$/.test(t.text)));
  // A chart zoomed to three weeks of a daily series has days along its bottom, inside the chart.
  const m = modelOf({ s: ['daily.yield'], from: '2021-03-01', to: '2021-03-19' });
  for (const width of WIDTHS) {
    const size = chartSize(width, 900, m), g = chartGeometry(m, size.width, size.height);
    assert.ok(g.xticks.length >= 2 && g.xticks.every((t) => MON.test(t.text)), `at ${width}: ${g.xticks.map((t) => t.text)}`);
    assert.deepEqual(problemsOf(g, `at ${width}`), []);
  }
});

test('a zoom (spec §3.8): the chart drawn from the first day of `from` to the last of `to` (a year, month or day each, either alone), every point inside its panel; each series in decade parts loads only the parts the period reaches, its span still all of it; the period on show in words, to the precision asked for', () => {
  const daily = DEFS.get('daily.yield');
  for (const [s, from, to, a, b] of [
    [['month.rate'], '2024-03', '2026-06', 'Mar 2024', 'Jun 2026'],
    [['daily.yield', 'month.rate'], '2021-02-03', '2021-03-17', 'Feb 3, 2021', 'Mar 17, 2021'],
    [['fy.flow', 'month.rate'], '1990', '2008', '1990', '2008'],
    [['month.rate'], '2024-03', null, 'Mar 2024', 'Dec 2030'],
    [['daily.yield'], null, '2016-06-30', 'Jan 2, 2015', 'Jun 30, 2016'],
    [['week.stock', 'month.cross'], '2022-01', '2022-02', 'Jan 2022', 'Feb 2022'],
  ]) {
    const where = `${s} ${from}–${to}`, m = modelOf({ s, from, to }), all = modelOf({ s });
    assert.deepEqual(m.domain, [from ? edge(from) : all.domain[0], to ? edge(to, true) : all.domain[1]], where);
    assert.deepEqual([m.span, m.zoom.from, m.zoom.to, m.zoom.a, m.zoom.b, m.zoomOutside], [all.span, from, to, a, b, false], where);
    // Only points whose periods reach into the days drawn are in range, and every one drawn sits inside its panel.
    // (A flow drawn as a step is in range where its period overlaps the days drawn: the one before a zoom that starts where it ends is not.)
    for (const sr of m.series) for (const p of sr.points) assert.equal(p.inRange, p.place.step ? p.place.x1 > m.domain[0] && p.place.x0 < m.domain[1] : p.place.x1 >= m.domain[0] && p.place.x0 <= m.domain[1], `${where}: ${sr.id} ${p.period}`);
    for (const width of WIDTHS) assert.deepEqual(draws(m, width, where), []);
  }
  // The CSV and the table of a zoom are the periods on show: a monthly flow zoomed to March–June, those four months and no other.
  const flow = modelOf({ s: ['month.cross'], from: '2024-03', to: '2024-06' });
  assert.deepEqual(parseCsv(csvOf(flow)).slice(1).map((r) => r[5]), ['2024-03', '2024-04', '2024-05', '2024-06']);
  assert.deepEqual(tableOf(flow).rows.map((r) => r.period), ['Jun 2024', 'May 2024', 'Apr 2024', 'Mar 2024']);
  assert.deepEqual(parseCsv(csvOf(modelOf({ s: ['fy.flow'], from: '1978-10', to: '1980-09' }))).slice(1).map((r) => r[5]), ['FY1979', 'FY1980']);
  // The parts of a series in decades: those whose years the period's bounds reach, the same as for those years.
  assert.deepEqual(partsFor(daily, '2021-02-03', '2021-03-17'), partsFor(daily, 2021, 2021));
  assert.deepEqual(partsFor(daily, '2021-02-03', '2021-03-17').map((p) => p.file), [daily.parts[1].file]);
  assert.deepEqual(partsFor(daily, '2019-12', '2020-01').map((p) => p.file), daily.parts.map((p) => p.file));
  assert.deepEqual(partsFor(daily, null, '2019-12-31').map((p) => p.file), [daily.parts[0].file]);
  assert.deepEqual(partsFor(daily, '2020', null).map((p) => p.file), [daily.parts[1].file]);
  // The selection reads from and to as the address writes them; anything else, or a period ending before it starts, is none.
  assert.deepEqual(['2007-10', '2024-02-29', '1990', '2023-02-29', '2010-13', 'FY2010', 2010, null].map((v) => selectionOf({ s: ['month.rate'], from: v }, catalog).from), ['2007-10', '2024-02-29', '1990', null, null, null, null, null]);
  assert.deepEqual(['from', 'to'].map((k) => selectionOf({ s: ['month.rate'], from: '2010-05', to: '2009-12' }, catalog)[k]), [null, null]);
  // periodBounds is the address's own: one rule for the period asked for and the periods drawn.
  assert.equal(periodBounds, routeBounds);
});

test('after a zoom: the y axes are fitted to the points in range, money keeping zero; CBO\'s band and its tags are drawn where a projected year is in range (and not where none is), its words at the plot\'s left when the chart is zoomed into it; the fiscal year in progress keeps its tag; a period wholly outside the data is all years, and says so', () => {
  const ticks = (m, width = 1440) => { const size = chartSize(width, 900, m); return chartGeometry(m, size.width, size.height); };
  // A rate fitted to the months on show: its axis no wider than the whole series', and around every value drawn.
  const all = ticks(modelOf({ s: ['month.rate'] })), m = modelOf({ s: ['month.rate'], from: '2024-03', to: '2024-09' }), g = ticks(m);
  const vals = m.series[0].points.filter((p) => p.inRange && p.value !== null).map((p) => p.value), t = g.panels[0].ticks;
  assert.ok(t[0].value <= Math.min(...vals) && t.at(-1).value >= Math.max(...vals), 'the axis does not reach every value in range');
  assert.ok(t.at(-1).value - t[0].value < all.panels[0].ticks.at(-1).value - all.panels[0].ticks[0].value, 'the axis is not fitted to the months in range');
  // Money keeps zero, wherever the zoom is.
  for (const [from, to] of [['1990', '2008'], ['2025-01', '2027-06'], ['2033-01', '2036-06']]) assert.equal(ticks(modelOf({ s: ['fy.flow'], from, to })).panels[0].ticks[0].value, 0, `${from}–${to}`);
  // Zoomed into CBO's band: the band, its words and its tag; the dashed line inside the plot; the year in progress tagged.
  const inBand = modelOf({ s: ['fy.flow'], from: '2033-01', to: '2036-06' });
  assert.ok(inBand.band && inBand.band.x < inBand.domain[0], 'no band, or the band starts inside the zoom');
  assert.ok(inBand.tags.some((x) => x.rule === 'projection' && x.words === 'CBO projection · not money spent'));
  assert.ok(inBand.tags.some((x) => x.rule === 'late' && x.words === `FY${AFTER + 1} so far (2 months) not drawn`), 'the year in progress lost its tag');
  for (const width of WIDTHS) {
    const gb = ticks(inBand, width), pn = gb.panels[0];
    assert.equal(pn.band.x, pn.frame.left, `at ${width}: the band does not start at the plot's left`);
    const words = pn.seams.find((x) => x.band);
    assert.ok(words && words.line === false && words.x === pn.frame.left && (words.right ?? '').startsWith('CBO'), `at ${width}: the band's words ${JSON.stringify(words)}`);
    assert.ok(gb.texts.some((x) => x.text === words.right));
    assert.deepEqual(problemsOf(gb, `in the band at ${width}`), []);
  }
  // Zoomed wholly into the band the page loads no part of the series' own file (partsFor gives none), and CBO's years
  // are drawn alone: still a flow's steps, cut at the plot's edges, never a line to the middle of a year the zoom cuts.
  const alone = modelOf({ s: ['fy.flow'], from: '2033-06', to: '2036' }, { files: new Map() });
  assert.deepEqual([alone.series[0].status, alone.series[0].points.length, alone.band !== null], ['none', 0, true]);
  for (const width of WIDTHS) {
    const gb = ticks(alone, width), dashed = gb.panels[0].lines.find((l) => l.dashed);
    assert.ok(dashed && /H/.test(dashed.d) && !/L/.test(dashed.d), `at ${width}: CBO's years alone are not drawn as steps: ${dashed?.d}`);
    assert.deepEqual(problemsOf(gb, `in the band, the file not loaded, at ${width}`), []);
  }
  // Zoomed before the band: no band and no projection tag (no projected year in range); the year in progress still tagged.
  const before = modelOf({ s: ['fy.flow'], from: '1990', to: '2008' });
  assert.deepEqual([before.band, before.tags.some((x) => x.rule === 'projection'), before.tags.some((x) => x.rule === 'late')], [null, false, true]);
  // The legend's dashed key of CBO's projection with it: there in the band, not before it.
  assert.deepEqual([inBand.legend[0].projection, before.legend[0].projection, modelOf({ s: ['fy.flow'] }).legend[0].projection], ['CBO projection, January 2031', null, 'CBO projection, January 2031']);
  // A zoom across the band's edge draws its hairline where it begins.
  const across = ticks(modelOf({ s: ['fy.flow'], from: '2028', to: '2034' })).panels[0].seams.find((x) => x.band);
  assert.ok(across.line !== false && across.x > ticks(modelOf({ s: ['fy.flow'], from: '2028', to: '2034' })).panels[0].frame.left);
  // Wholly outside the data, either way: all years, no zoom, and the page's words for it.
  assert.equal(OUTSIDE, "The period asked for is outside this chart's data, so it shows all years.");
  const whole = modelOf({ s: ['month.rate'] });
  for (const [from, to] of [['2050', null], [null, '1980-06'], ['2040-01', '2045-12'], ['1900', '1989-12-31']]) {
    const out = modelOf({ s: ['month.rate'], from, to });
    assert.deepEqual([out.zoomOutside, out.zoom, out.domain], [true, null, whole.domain], `${from}–${to}`);
  }
  // Partly outside: the part with data, in words from its first day.
  const part = modelOf({ s: ['month.rate'], from: '1900', to: '1995' });
  assert.deepEqual([part.zoomOutside, part.domain, part.zoom.a, part.zoom.b], [false, [whole.domain[0], edge('1995', true)], '1990', '1995']);
  // Nothing chosen: no zoom to show, whatever the address says.
  assert.deepEqual([modelOf({ s: [], from: '2050' }).zoom, modelOf({ s: [], from: '2050' }).zoomOutside], [null, false]);
});

test('a drag zooms to the lead series\' periods it touches, snapped outward (spec §3.8): months for a monthly, quarterly or fiscal-year series (a fiscal year before 1977 July to June), days for a daily or weekly one; at least two of its points or nothing; the whole span is all years; the lead is the first series chosen with a point in range, CBO\'s years included', () => {
  const day = (iso) => dayOf(iso);
  // A monthly series: from inside March to inside June is March to June, either way round, and the chart drawn is exactly those months.
  let m = modelOf({ s: ['month.rate'] }), z = zoomRange(m, day('2024-03-20'), day('2024-06-02'));
  assert.deepEqual(z, { from: '2024-03', to: '2024-06', a: 'Mar 2024', b: 'Jun 2024', x0: day('2024-03-01'), x1: day('2024-07-01') });
  assert.deepEqual(zoomRange(m, day('2024-06-02'), day('2024-03-20')), z);
  assert.deepEqual(modelOf({ s: ['month.rate'], from: z.from, to: z.to }).domain, [z.x0, z.x1]);
  // Fiscal years: before 1977 July to June, from 1977 October to September.
  m = modelOf({ s: ['fy.flow'] });
  assert.deepEqual(['from', 'to'].map((k) => zoomRange(m, day('1969-12-01'), day('1971-01-15'))[k]), ['1969-07', '1971-06']);
  assert.deepEqual(['from', 'to'].map((k) => zoomRange(m, day('1990-02-01'), day('1991-11-15'))[k]), ['1989-10', '1992-09']);
  // CBO's projected years are the lead's periods too: a drag in the band snaps to them; zoomed into the band, where the
  // series has no point of its own in range, they lead alone, for a drag and for the keys.
  assert.deepEqual(['from', 'to'].map((k) => zoomRange(m, day('2033-01-01'), day('2035-03-01'))[k]), ['2032-10', '2035-09']);
  const inBand = modelOf({ s: ['fy.flow'], from: '2033-01', to: '2038-12' });
  assert.deepEqual(['from', 'to'].map((k) => zoomRange(inBand, day('2034-02-01'), day('2036-03-01'))?.[k]), ['2033-10', '2036-09']);
  assert.ok(zoomStep(inBand, day('2035-06-01'), 0.5)?.from, 'no zoom from the keys inside the band');
  // Quarters: their months.
  assert.deepEqual(['from', 'to'].map((k) => zoomRange(modelOf({ s: ['quarter.flow'] }), day('2020-05-01'), day('2021-01-10'))[k]), ['2020-04', '2021-03']);
  // A value dated a day that ends a longer period stands for that period, so the drag snaps outward to it (W6): debt at
  // each fiscal year's end to its fiscal years (before 1977 July to June), a quarter's or a month's level to its quarters
  // or months. A drag inside one of those periods holds one point, and changes nothing.
  z = zoomRange(modelOf({ s: ['fy.stock'] }), day('2008-02-01'), day('2012-03-01'));
  assert.deepEqual([z.from, z.to, z.a, z.b, z.x0, z.x1], ['2007-10', '2012-09', 'Oct 2007', 'Sep 2012', day('2007-10-01'), day('2012-10-01')]);
  const zm6 = modelOf({ s: ['fy.stock'], from: z.from, to: z.to });
  assert.deepEqual(zm6.series[0].points.filter((p) => p.inRange).map((p) => p.period), range(2008, 2012).map((y) => `${y}-09-30`));
  assert.equal(zoomRange(modelOf({ s: ['fy.stock'] }), day('2008-02-01'), day('2008-08-01')), null);
  const dated = (id, frequency, periods, fys = null) => {
    const d = { ...def(id, { frequency, kind: 'stock', axis: 'usd:stock' }), first: periods[0], last: periods.at(-1), count: periods.length, parts: [{ from: periods[0], to: periods.at(-1), file: `charts/series/${id}.json` }] };
    const f = file(id, 'date', periods.map((p, i) => [p, 1e9 * (i + 1)]), fys ? { fys } : {});
    return (from, to) => zoomRange(chartsModel({ catalog: { ...catalog, series: [...catalog.series, d] }, state: { s: [id] }, files: new Map([[id, { data: f }]]), index: INDEX, P, Pr: PR }), day(from), day(to));
  };
  const early = dated('fy.early', 'fiscal_year', [...range(1965, 1976).map((y) => `${y}-06-30`), ...range(1977, 1985).map((y) => `${y}-09-30`)], [...range(1965, 1976), ...range(1977, 1985)]);
  assert.deepEqual(['from', 'to'].map((k) => early('1969-12-01', '1971-01-15')[k]), ['1969-07', '1971-06']);
  assert.deepEqual(['from', 'to'].map((k) => early('1975-03-01', '1979-02-01')[k]), ['1974-07', '1979-09']);
  const qs = range(2018, 2024).flatMap((y) => ['03-31', '06-30', '09-30', '12-31'].map((md) => `${y}-${md}`));
  assert.deepEqual(['from', 'to'].map((k) => dated('quarter.dated', 'quarter', qs)('2020-05-01', '2021-01-10')[k]), ['2020-04', '2021-03']);
  const ends = range(2018, 2024).flatMap((y) => range(1, 12).map((mo) => isoOf(dayOf(`${mo === 12 ? y + 1 : y}-${String(mo === 12 ? 1 : mo + 1).padStart(2, '0')}-01`) - 1)));
  z = dated('month.dated', 'month', ends)('2021-03-10', '2021-06-12');
  assert.deepEqual([z.from, z.to, z.x0, z.x1], ['2021-03', '2021-06', day('2021-03-01'), day('2021-07-01')]);
  // A daily series: days, from the first day it touches to the last; a weekly series too.
  m = modelOf({ s: ['daily.yield'] });
  z = zoomRange(m, day('2021-03-03') + 0.5, day('2021-03-10') + 0.2);
  assert.deepEqual([z.from, z.to, z.a, z.b], ['2021-03-03', '2021-03-10', 'Mar 3, 2021', 'Mar 10, 2021']);
  const wk = modelOf({ s: ['week.stock'] }), wd = wk.series[0].points.map((p) => p.period).filter((p) => p >= '2022-01-01').slice(0, 3);
  z = zoomRange(wk, day(wd[0]) - 2, day(wd[2]) + 0.5);
  assert.deepEqual([z.from, z.to], [wd[0], wd[2]]);
  // Fewer than two of the lead's points: nothing; the tooltip's words for it.
  assert.equal(zoomRange(modelOf({ s: ['month.rate'] }), day('2024-03-05'), day('2024-03-25')), null);
  assert.equal(zoomRange(modelOf({ s: ['daily.yield'] }), day('2021-03-06'), day('2021-03-07') + 0.9), null, 'a weekend');
  assert.equal(TOO_SHORT, 'Drag across a longer period to zoom');
  // The whole span: all years (no keys), its two ends in words.
  m = modelOf({ s: ['month.rate'] });
  assert.deepEqual(zoomRange(m, m.domain[0], m.domain[1]), { from: null, to: null, a: 'Jan 1990', b: 'Dec 2030', x0: day('1990-01-01'), x1: day('2031-01-01') });
  // The lead: the first chosen with a point in range: months under a daily series chosen second, days under one chosen first.
  assert.equal(zoomRange(modelOf({ s: ['month.rate', 'daily.yield'] }), day('2021-03-03'), day('2021-05-10')).from, '2021-03');
  assert.equal(zoomRange(modelOf({ s: ['daily.yield', 'month.rate'] }), day('2021-03-03'), day('2021-05-10')).from, '2021-03-03');
  // Outward only: an end beyond the lead's first or last period (another series reaches further) stays where the drag
  // put it, at the lead's precision; the end inside the lead's periods snaps to its period.
  z = zoomRange(modelOf({ s: ['month.cross', 'month.rate'] }), day('1995-06-15'), day('2016-03-10'));
  assert.deepEqual([z.from, z.to, z.x0, z.x1], ['1995-06', '2016-03', day('1995-06-15'), day('2016-04-01')]);
  z = zoomRange(modelOf({ s: ['daily.yield', 'month.rate'] }), day('2013-05-20') + 0.4, day('2015-01-07') + 0.5);
  assert.deepEqual([z.from, z.to], ['2013-05-20', '2015-01-07']);
  // So + from all years halves the period, though the lead starts later than the other series.
  const late = modelOf({ s: ['month.cross', 'month.rate'] }), zl = zoomStep(late, late.series[0].points.at(-1).place.x, 0.5), dl = modelOf({ s: ['month.cross', 'month.rate'], from: zl.from, to: zl.to }).domain;
  assert.ok(Math.abs((dl[1] - dl[0]) - (late.domain[1] - late.domain[0]) / 2) <= 62, `${zl.from}–${zl.to} is not half of all years`);
  // A series chosen first with nothing in range (a daily series before it starts) is not the lead.
  assert.equal(zoomRange(modelOf({ s: ['daily.yield', 'month.rate'], from: '1995', to: '2000' }), day('1996-03-03'), day('1996-05-10')).from, '1996-03');
  // Nothing chosen, nothing drawn: no zoom.
  assert.equal(zoomRange(modelOf({ s: [] }), 0, 1e5), null);
});

test('the keys of a zoom (spec §3.8): + halves the period on show around the keyboard\'s point and stays inside it, − doubles it inside the series\' days up to all of them, each snapped as a drag is; the button that shows all years says the period on show', () => {
  const m = modelOf({ s: ['month.rate'], from: '2010-01', to: '2019-12' }), w = m.domain[1] - m.domain[0];
  for (const at of [dayOf('2015-06-15'), m.domain[0], m.domain[1], dayOf('2011-02-01')]) {
    const zin = zoomStep(m, at, 0.5), din = modelOf({ s: ['month.rate'], from: zin.from, to: zin.to }).domain;
    assert.ok(din[0] >= m.domain[0] && din[1] <= m.domain[1], `+ at ${isoOf(at)}: ${zin.from}–${zin.to} leaves the period on show`);
    assert.ok(din[0] <= Math.max(at, m.domain[0]) && din[1] >= Math.min(at, m.domain[1]), `+ at ${isoOf(at)}: the keyboard's point is not in ${zin.from}–${zin.to}`);
    assert.ok(din[1] - din[0] >= w / 2 - 1 && din[1] - din[0] <= w / 2 + 62, `+ at ${isoOf(at)}: ${(din[1] - din[0]).toFixed(0)} days, not half of ${w.toFixed(0)}`);
    const zout = zoomStep(m, at, 2), dout = modelOf({ s: ['month.rate'], from: zout.from, to: zout.to }).domain;
    assert.ok(dout[0] <= m.domain[0] && dout[1] >= m.domain[1] && dout[1] - dout[0] >= 2 * w - 1 && dout[1] - dout[0] <= 2 * w + 62, `− at ${isoOf(at)}: ${zout.from}–${zout.to}`);
  }
  // − again and again reaches all years, and from all years stays there.
  let z = { from: '2010-01', to: '2010-12' }, n = 0;
  while (z.from && n < 20) { const mm = modelOf({ s: ['month.rate'], ...z }); z = zoomStep(mm, (mm.domain[0] + mm.domain[1]) / 2, 2); n++; }
  assert.deepEqual([z.from, z.to, n < 20], [null, null, true]);
  const whole = modelOf({ s: ['month.rate'] });
  assert.deepEqual(['from', 'to'].map((k) => zoomStep(whole, dayOf('2000-01-01'), 2)[k]), [null, null]);
  // + where half the period holds fewer than two of the lead's points: nothing.
  assert.equal(zoomStep(modelOf({ s: ['month.rate'], from: '2024-03', to: '2024-04' }), dayOf('2024-03-31'), 0.5)?.from ?? null, '2024-03');
  assert.equal(zoomStep(modelOf({ s: ['fy.flow'], from: '2019-10', to: '2020-09' }), dayOf('2020-03-01'), 0.5), null);
  // Show all: the period on show, its name for a screen reader, the phone's shorter words; none while not zoomed.
  const zm = modelOf({ s: ['month.rate'], from: '2007-10', to: '2012-09' });
  assert.deepEqual(allWords(zm), { text: 'Oct 2007 – Sep 2012 · Show all', label: 'Show all years. The chart shows Oct 2007 to Sep 2012.' });
  assert.equal(allWords(zm, true).text, 'Oct 2007–Sep 2012 ×');
  assert.equal(allWords(modelOf({ s: ['month.rate'], from: '2021-03-01', to: '2021-03-19' })).text, 'Mar 1, 2021 – Mar 19, 2021 · Show all');
  assert.equal(allWords(whole), null);
});

// ---- Package S4: Year by year (spec §4.0, §4.1) -----------------------------------------------------------------------
// The made-up catalog with the catalog's `views`: a monthly flow crossing zero by fiscal year (running totals from
// October, its last fiscal year in progress), and by calendar year a monthly index (percent), a monthly rate with a month
// never published (points), the daily yield (points), the weekly cash (percent) and an index whose December of one year
// was never published, so the next year has no base. The fiscal-year series suit no view of years.

const Y_VIEWS = {
  'month.cross': { axis: 'fiscal', measure: 'running_total' }, 'month.index': { axis: 'calendar', measure: 'pct' }, 'month.rate': { axis: 'calendar', measure: 'points' },
  'daily.yield': { axis: 'calendar', measure: 'points' }, 'week.stock': { axis: 'calendar', measure: 'pct' }, 'month.holed': { axis: 'calendar', measure: 'pct' },
};
const HOLED = AFTER - 3; // the made-up index has no value for December of this year
const YC = (() => {
  const files = new Map(FILES);
  const holed = structuredClone(FILES.get('charts/series/month.index.json'));
  holed.id = 'month.holed';
  holed.values[holed.periods.indexOf(`${HOLED}-12`)] = null;
  holed.texts[holed.periods.indexOf(`${HOLED}-12`)] = null;
  files.set('charts/series/month.holed.json', holed);
  const series = [...catalog.series, { ...DEFS.get('month.index'), id: 'month.holed', short: 'Holed index', title: 'An index with a hole (made up)', parts: [{ ...DEFS.get('month.index').parts[0], file: 'charts/series/month.holed.json' }] }]
    .map((d) => ({ ...d, views: { years: Y_VIEWS[d.id] ?? null, president: null, sum12: false, log: false, why: Y_VIEWS[d.id] ? {} : { years: 'one value a year has no months to follow' } } }));
  return { catalog: { ...catalog, series }, files };
})();
const yearsOf = (state, extra = {}) => { const st = { by: 'year', ...state }; return yearsModel({ catalog: YC.catalog, state: st, files: filesFor(st, YC.catalog, (p) => YC.files.get(p)), ...extra }); };
const yFile = (id) => joinParts(YC.catalog.series.find((d) => d.id === id).parts.map((p) => YC.files.get(p.file)));
/** The sentences of some words that run past 25 words (the site's rule for every sentence in view, a note opened included). */
const overlong = (run) => String(run).split(/(?<=[.!?][”"’)]?)\s+/).filter((sentence) => sentence.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length > 25);
/** Each fiscal year's months of a monthly series, in order from October, as [period, value] pairs, worked out here from the file. */
const byFiscalYear = (d) => d.periods.reduce((out, p, k) => { const [y, m] = p.split('-').map(Number), fy = m >= 10 ? y + 1 : y; (out[fy] ??= []).push([p, d.values[k], k]); return out; }, {});
const pathStart = (d) => pathNumbers(d)[0];

test('Year by year, fiscal (spec §4.1): a line a fiscal year from the series\' first October, newest first; each starts at zero on 1 October, and each month is the sum in whole cents of its year\'s published months to it; September is the sum of the year\'s 12 months; the year in progress ends at its last published month, labelled "so far"; points sit at the ends of their months, October first', () => {
  const m = yearsOf({ s: ['month.cross'] }), s = m.series[0], d = yFile('month.cross'), fys = byFiscalYear(d);
  assert.deepEqual([m.view, m.t, m.axis, m.x.kind, m.domain, m.span], ['year', 'year', 'fiscal', 'fy_month', [0.5, 12.5], [0.5, 12.5]]);
  assert.deepEqual(m.x.ticks.map((t) => t.text), ['Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep']);
  const years = Object.keys(fys).map(Number).filter((fy) => fys[fy][0][0].endsWith('-10')).sort((a, b) => b - a);
  assert.deepEqual(s.lines.map((l) => l.key), years.map((fy) => `FY${fy}`));
  for (const l of s.lines) {
    assert.deepEqual(l.start, { x: 0.5, value: 0 }, l.key);
    const months = fys[l.year];
    assert.equal(l.points.length, months.length, `${l.key}: one point a published month`);
    let cents = 0;
    months.forEach(([period, v], j) => {
      cents += Math.round(v * 100);
      const p = l.points[j];
      assert.deepEqual([p.period, p.value, p.place.x, p.months.length], [period, cents / 100, j + 1.5, j + 1], `${l.key} ${period}`);
    });
    if (months.length === 12) assert.equal(l.points[11].value, months.reduce((t, [, v]) => t + Math.round(v * 100), 0) / 100, `${l.key}: September is not the sum of its 12 months`);
  }
  // The year in progress: the newest, with fewer than 12 months, ending at the newest published month and never extended.
  const now = s.lines[0];
  assert.ok(now.points.length < 12 && now.points.at(-1).period === d.periods.at(-1));
  assert.deepEqual([now.label, s.lines[1].label], [`${now.key} so far`, s.lines[1].key]);
  // Each line drawn starts at zero on 1 October: at the plot's left edge, at the panel's zero.
  for (const width of [390, 1440]) {
    const size = chartSize(width, 900, m), g = chartGeometry(m, size.width, size.height), pn = g.panels[0];
    for (const l of pn.lines.filter((x) => x.d)) { const [, x, y] = pathStart(l.d); assert.ok(Math.abs(x - g.left) < 0.11 && Math.abs(y - pn.frame.y(0)) < 0.11, `${width}: ${l.line} starts at ${x},${y}`); }
  }
});

test('Year by year, fiscal: a month never published stops its year\'s running total there, under a tag that names it; the pop-up of a total lists exactly the months summed, each with its published text and its request, and September says it is the year\'s 12 months', () => {
  const hole = `${AFTER - 4}-02`, d = structuredClone(yFile('month.cross')), at = d.periods.indexOf(hole);
  d.values[at] = null; d.texts[at] = null;
  const m = yearsModel({ catalog: YC.catalog, state: { by: 'year', s: ['month.cross'] }, files: new Map([['month.cross', { data: d }]]) });
  const l = m.series[0].lines.find((x) => x.key === `FY${AFTER - 4}`);
  const k = l.points.findIndex((p) => p.period === hole);
  assert.ok(k > 0 && l.points.slice(0, k).every((p) => p.value !== null) && l.points.slice(k).every((p) => p.value === null), 'the running total goes on past a month never published');
  const tag = m.tags.find((t) => t.rule === 'absent');
  assert.equal(tag?.words, `${periodWords(hole)} not drawn`);
  assert.match(bodyText(tag.body), /stops at the month before/);
  for (const t of m.tags) assert.equal(checkTag(t), '', t.words);
  // The pop-up of each total: the months summed, no more and no fewer, each with its request.
  const full = m.series[0].lines.find((x) => x.points.length === 12 && x.points.every((p) => p.value !== null));
  for (const [line, j] of [[full, 0], [full, 6], [full, 11], [l, k - 1]]) {
    const part = m.partOf('month.cross', line.key, j), sh = part.sheet(), p = line.points[j];
    assert.equal(sh.src.length, j + 1, `${line.key} ${p.period}`);
    sh.src.forEach((x, i) => { const q = line.points[i]; assert.ok(x.textContent.startsWith(`${periodWords(q.period)}: ${exact(d.values[q.k])} (published as ${d.texts[q.k]})`) && x.textContent.includes(requestText(d.sources[d.refs[q.k]])), x.textContent); });
    assert.match(sh.desc, new RegExp(`fiscal year ${line.year}, October ${line.year - 1} through .*: ${exact(p.value).replace(/[$.]/g, '\\$&')}.*Calculated by OpenGov: the sum of ${j + 1} months?`));
    assert.equal(/= the fiscal year's 12 months/.test(sh.desc), j === 11, `${line.key} ${p.period}`);
    assert.equal(part.text, valueText(m.series[0].unit, p.value));
  }
  assert.equal(m.partOf('month.cross', l.key, k), null, 'a month not drawn opens a pop-up');
});

test('Year by year, fiscal: a fiscal year whose October was never published (missing from the file, or printed as no value) is a line with no total, under a tag that names that October; only a year whose October is before the series begins is left out', () => {
  const d = yFile('month.cross'), fy = AFTER - 4, oct = `${fy - 1}-10`;
  const without = (drop) => { const x = structuredClone(d), keep = x.periods.map((p, k) => k).filter((k) => !drop(x.periods[k])); for (const key of ['periods', 'values', 'texts', 'refs']) x[key] = keep.map((k) => x[key][k]); x.restated = {}; return x; };
  const nulled = structuredClone(d), at = nulled.periods.indexOf(oct);
  nulled.values[at] = null; nulled.texts[at] = null;
  for (const [how, data] of [['missing from the file', without((p) => p === oct)], ['printed as no value', nulled]]) {
    const m = yearsModel({ catalog: YC.catalog, state: { by: 'year', s: ['month.cross'] }, files: new Map([['month.cross', { data }]]), marks: [`FY${fy}`] });
    const l = m.series[0].lines.find((x) => x.key === `FY${fy}`);
    assert.ok(l, `${how}: the year with no October is left out`);
    assert.deepEqual([l.points[0].period, l.points[0].reason, l.points.every((p) => p.value === null), m.lines.some((c) => c.key === l.key)], [oct, 'never', true, true], how);
    const tag = m.tags.find((t) => t.rule === 'absent');
    assert.equal(tag?.words, `${periodWords(oct)} not drawn`, how);
    assert.match(bodyText(tag.body), /A fiscal year missing its October has no running total\./, how);
    assert.doesNotMatch(bodyText(tag.body), /stops at the month before/, how);
    for (const t of m.tags) { assert.equal(checkTag(t), '', `${how}: ${t.words}`); assert.deepEqual(overlong(bodyText(t.body)), [], `${how}: ${t.words}`); }
    for (const width of [390, 1440]) assert.deepEqual(draws(m, width, how), []);
    assert.ok(l.points.every((p, j) => m.partOf('month.cross', l.key, j) === null), `${how}: a month of no total opens a pop-up`);
  }
  // A series that begins after an October: that fiscal year has no running total from October, and is not a line or named.
  const late = without((p) => p === d.periods[0]), first = Number(d.periods[0].slice(0, 4)) + 1;
  const m = yearsModel({ catalog: YC.catalog, state: { by: 'year', s: ['month.cross'] }, files: new Map([['month.cross', { data: late }]]), all: true });
  assert.ok(!m.series[0].lines.some((x) => x.year === first) && !m.tags.some((t) => t.rule === 'absent'), `FY${first} drawn though its October is before the series begins`);
});

test('Year by year, fiscal: a running total adds the month as the year\'s own statement prints it, and its pop-up gives a month\'s later restatement as Over time\'s does, with that later statement\'s row and a chip, as the note of the months\' statements says', () => {
  const m = yearsModel({ catalog: YC.catalog, state: { by: 'year', s: ['month.cross'] }, files: new Map([['month.cross', { data: yFile('month.cross') }]]), marks: [] });
  const d = yFile('month.cross'), [k, r] = Object.entries(d.restated).map(([x, v]) => [Number(x), v])[0], period = d.periods[k];
  const [y, cm] = period.split('-').map(Number), l = m.series[0].lines.find((x) => x.year === (cm >= 10 ? y + 1 : y)), j = l.points.findIndex((p) => p.k === k);
  const later = d.sources[r.ref], over = pointSheet(modelOf({ s: ['month.cross'] }), 'month.cross', k);
  assert.ok(j >= 0 && over.chips.includes('Restated later'), 'the made-up month is not restated Over time');
  l.points.forEach((p, i) => {
    if (p.value === null) return;
    const sh = m.partOf('month.cross', l.key, i).sheet(), line = sh.src.find((x) => x.textContent.startsWith(`${periodWords(period)}: `));
    assert.equal(sh.chips.includes('A month restated later'), i >= j, `${p.period}: the chip`);
    if (i < j) { assert.equal(line, undefined); assert.doesNotMatch(words(sh.src), /prints .* as /, p.period); return; }
    // The total keeps the year's own figure; the month's line gives the later one, as published, and the request for its row.
    assert.equal(p.value, l.points[i].months.reduce((t, q) => t + Math.round(d.values[q] * 100), 0) / 100);
    assert.ok(line.textContent.includes(`prints ${periodWords(period)} as `) && line.textContent.includes(`(published as ${r.text})`) && line.textContent.includes('the running total adds the figure of the year\'s own statement'), line.textContent);
    const hrefs = (el) => (el && typeof el === 'object' ? [...(el.attrs?.href ? [el.attrs.href] : []), ...(el.children ?? []).flatMap(hrefs)] : []);
    assert.ok(hrefs(line).includes(later.request.url), `${p.period}: no link to the later row`);
    assert.equal(sh.src.filter((x) => /prints .* as /.test(x.textContent)).length, 1, p.period);
  });
});

test('Year by year, calendar (spec §4.1): the change since the end of the year before, by the catalog\'s measure: percent for an index, percentage points for a rate (to its decimals); the base December\'s value, or for a daily or weekly series the last published day of the year before; a year with no base is not drawn, and is said where it would be; a month never published breaks the line', () => {
  for (const id of ['month.index', 'month.rate', 'daily.yield', 'week.stock', 'month.holed']) {
    const m = yearsOf({ s: [id] }), s = m.series[0], d = yFile(id), daily = ['day', 'week'].includes(s.def.frequency), pct = Y_VIEWS[id].measure === 'pct';
    assert.deepEqual([m.axis, m.x.kind, m.x.daily, s.unit.key], ['calendar', 'cal_month', daily, pct ? 'pct_change' : 'pp_change'], id);
    const years = [...new Set(d.periods.map((p) => Number(p.slice(0, 4))))];
    const baseOf = (y) => { const ks = d.periods.map((p, k) => k).filter((k) => d.periods[k].startsWith(`${y - 1}-`) && d.values[k] !== null); const k = daily ? ks.at(-1) : ks.find((j) => d.periods[j].slice(5, 7) === '12'); return k === undefined ? null : k; };
    const want = years.filter((y) => baseOf(y) !== null).sort((a, b) => b - a);
    assert.deepEqual(s.lines.map((l) => l.year), want, `${id}: the years drawn`);
    for (const l of s.lines) {
      const b = baseOf(l.year), ks = d.periods.map((p, k) => k).filter((k) => d.periods[k].startsWith(`${l.year}-`));
      assert.equal(l.points.length, ks.length, `${id} ${l.key}`);
      for (const [j, k] of ks.entries()) {
        const p = l.points[j], v = d.values[k];
        assert.equal(p.base.period, d.periods[b], `${id} ${p.period}: base`);
        const expect = v === null ? null : pct ? (v / d.values[b] - 1) * 100 : Number((v - d.values[b]).toFixed(2));
        assert.ok(expect === null ? p.value === null : Math.abs(p.value - expect) < 1e-9, `${id} ${p.period}: ${p.value}, not ${expect}`);
      }
    }
    // The newest ten years are named; "All {n} years" draws the rest too, n counted from the data.
    assert.deepEqual([m.lines.map((l) => l.key), m.all], [want.slice(0, RECENT).map(String), { n: want.length, on: false }], id);
    assert.deepEqual(s.lines.filter((l) => l.drawn).map((l) => l.year), want.slice(0, RECENT), id);
    assert.equal(yearsOf({ s: [id] }, { all: true }).series[0].lines.filter((l) => l.drawn).length, want.length, id);
    for (const t of m.tags) assert.equal(checkTag(t), '', `${id}: ${t.words}`);
    assert.deepEqual(m.tags[0], { rule: 'calc', words: 'Change since the end of the year before · calculated by OpenGov', body: ['Each line is the change from the last value of the year before. It is in percent for an amount or index, and in percentage points for a rate. A year without that value is not drawn.'] });
    for (const tg of m.tags) assert.deepEqual(overlong(bodyText(tg.body)), [], `${id}: ${tg.words}`);
  }
  // A month never published breaks the line, and the tag names it; a year whose December was never published is not drawn, and is named.
  const rate = yearsOf({ s: ['month.rate'] }), l25 = rate.series[0].lines.find((l) => l.key === '2025');
  const size = chartSize(1440, 900, rate), g = chartGeometry(rate, size.width, size.height);
  assert.equal(g.panels[0].lines.filter((l) => l.line === '2025' && l.d).length, 2, 'the line of 2025 does not break at its month never published');
  assert.equal(l25.points.find((p) => p.period === '2025-10').value, null);
  assert.ok(rate.tags.some((t) => t.rule === 'absent' && t.words === 'Oct 2025 not drawn'));
  const holed = yearsOf({ s: ['month.holed'] });
  assert.ok(!holed.series[0].lines.some((l) => l.year === HOLED + 1));
  assert.deepEqual(holed.tags.filter((t) => t.rule === 'absent').map((t) => t.words), [`Dec ${HOLED}, ${HOLED + 1} not drawn`]);
  // The first year of a series has no year before it: not drawn, and nothing to say.
  assert.ok(!yearsOf({ s: ['month.index'] }, { all: true }).tags.some((t) => t.rule === 'absent'));
});

test('Year by year: the year in progress and the one before pressed and labelled until the reader presses others (up to four), in their styles; a series on the other axis and one the view does not suit each get "not drawn by year"; with none it suits, a sentence and the series to add in the plot\'s place; a dollar series says it is not converted while amounts are shown another way', () => {
  const m = yearsOf({ s: ['month.index'] }), s = m.series[0], [now, before, older] = s.lines;
  assert.deepEqual(m.pressed, [now.key, before.key]);
  assert.deepEqual([now, before, older].map((l) => [l.style, l.color, l.width, l.opacity, l.labelled]), [['current', s.color, 2.5, 1, true], ['previous', s.color, 1.75, 0.55, true], ['faint', 'var(--faint)', 1, 1, false]]);
  const marked = yearsOf({ s: ['month.index'] }, { marks: [older.key, now.key] }).series[0].lines;
  assert.deepEqual(marked.slice(0, 3).map((l) => [l.style, l.color]), [['current', s.color], ['faint', 'var(--faint)'], ['marked', 'var(--fg)']]);
  assert.equal(yearsOf({ s: ['month.index'] }, { marks: s.lines.slice(0, 6).map((l) => l.key) }).pressed.length, MARKS);
  // The lines labelled in the margin (or after their last point) at 1440, over the panel on a phone; none of the faint ones.
  for (const width of [390, 1440]) {
    const size = chartSize(width, 900, m), g = chartGeometry(m, size.width, size.height);
    assert.deepEqual(g.panels[0].labels.map((l) => l.words).sort(), [now.label, before.label].sort(), `${width}`);
  }
  // Mixed axes: the first suited series' axis; the other's series is not drawn, and says why.
  const mixed = yearsOf({ s: ['month.index', 'month.cross', 'fy.flow'] });
  assert.deepEqual([mixed.axis, mixed.panels.map((p) => p.ids[0]), mixed.none], ['calendar', ['month.index'], false]);
  assert.deepEqual(mixed.tags.filter((t) => / by year$/.test(t.words)).map((t) => [t.rule, t.words, bodyText(t.body)]), [
    ['absent', `${DEFS.get('month.cross').short}: not drawn by year`, 'It follows fiscal years; chosen alone, it is drawn by fiscal year.'],
    ['absent', `${DEFS.get('fy.flow').short}: not drawn by year`, `${DEFS.get('fy.flow').title}: one value a year has no months to follow.`]]);
  // None suits: the sentence, and the series to add that the catalog has with the view (none in this made-up one).
  const none = yearsOf({ s: ['fy.flow'] });
  assert.deepEqual([none.none, none.panels, none.suggest], [true, [], { words: YEARS_NEED, ids: SUGGEST.filter((id) => YC.catalog.series.some((d) => d.id === id && d.views?.years)), full: false }]);
  assert.equal(yearsOf({ s: ['fy.flow', 'fy.stock', 'quarter.flow', 'year.count'] }).suggest.full, true);
  assert.equal(yearsOf({ s: [] }).empty, true);
  // Shown another way, a dollar series is drawn as published, and says so; a percent change is never in dollars.
  assert.deepEqual(yearsOf({ s: ['month.cross'], show: 'share' }).tags.filter((t) => t.rule === 'asis').map((t) => t.words), [`${DEFS.get('month.cross').short}: not converted`]);
  assert.deepEqual(yearsOf({ s: ['month.cross'] }).tags.filter((t) => t.rule === 'asis'), []);
  // The catalog offers the view only where it has `views`.
  assert.deepEqual([viewsOffered(YC.catalog), viewsOffered(catalog)], [true, false]);
});

test('Year by year, fiscal tags (spec §4.1): running totals calculated by OpenGov; while a year in progress is drawn, past years\' September statements and its newest one; not adjusted for calendar shifts; each keeps its rule', () => {
  const m = yearsOf({ s: ['month.cross'] }), now = m.series[0].lines[0];
  assert.deepEqual(m.tags.map((t) => [t.rule, t.words, t.names ?? null]), [
    ['calc', 'Running totals from October · calculated by OpenGov', null],
    ['date', `Past years: September statements · ${now.key}: newest statement`, ['September statements', 'newest statement']],
    ['timing', 'Not adjusted for calendar shifts', null]]);
  assert.equal(bodyText(m.tags[1].body), `${DEFS.get('month.cross').revision.words} Fiscal year ${now.year}'s months are as the newest statement prints them.`);
  for (const t of m.tags) assert.equal(checkTag(t), '', t.words);
  // With no year in progress (the newest year whole), no tag of the newest statement.
  const d = structuredClone(yFile('month.cross')), cut = d.periods.findIndex((p) => p === `${AFTER}-09`) + 1;
  for (const k of ['periods', 'values', 'texts', 'refs']) d[k] = d[k].slice(0, cut);
  const whole = yearsModel({ catalog: YC.catalog, state: { by: 'year', s: ['month.cross'] }, files: new Map([['month.cross', { data: d }]]) });
  assert.deepEqual(whole.tags.map((t) => t.rule), ['calc', 'timing']);
  assert.equal(whole.series[0].lines[0].label, `FY${AFTER}`);
});

test('Year by year: the tooltip, the table, the CSV and a zoom read the months across: "Through {Month}" and every year listed newest first (a faint one named where the pointer is near it); a row a month, a column a year; a CSV row a point of each line with its year; a drag snaps to whole months, at least two, kept in the tab\'s units', () => {
  const m = yearsOf({ s: ['month.cross'] }), s = m.series[0];
  const tp = tipAt(m, 2.2);
  assert.equal(tp.title, 'Through November');
  assert.deepEqual(tp.rows.map((r) => r.line), s.lines.map((l) => l.key));
  for (const r of tp.rows) { const l = s.lines.find((x) => x.key === r.line), p = l.points[1]; assert.deepEqual([r.text, r.period, r.k], [valueText(s.unit, p.value), `through ${periodWords(p.period)}`, 1]); }
  // A calendar view lists its ten newest years; a faint older one only where the pointer is near it.
  const cal = yearsOf({ s: ['month.index'] }, { all: true }), old = cal.series[0].lines.at(-1);
  assert.equal(tipAt(cal, 3).title, 'March');
  assert.ok(!tipAt(cal, 3).rows.some((r) => r.line === old.key));
  assert.deepEqual(tipAt(cal, 3, { near: { id: 'month.index', line: old.key } }).rows.filter((r) => r.near).map((r) => r.line), [old.key]);
  assert.equal(tipAt(yearsOf({ s: ['daily.yield'] }), 3.2).title.split(' ')[0], 'Mar');
  // Two panels: the pointer over one lists its lines only; the keyboard (over none) lists both, each named by its series.
  const two = yearsOf({ s: ['month.index', 'month.rate'] });
  assert.deepEqual([...new Set(tipAt(two, 3, { only: 'month.rate' }).rows.map((r) => r.id))], ['month.rate']);
  assert.deepEqual([...new Set(tipAt(two, 3).rows.map((r) => r.id))], ['month.index', 'month.rate']);
  assert.ok(tipAt(two, 3).rows.every((r) => r.short.startsWith(`${DEFS.get(r.id).short}, `)) && tipAt(two, 3, { only: 'month.rate' }).rows.every((r) => /^\d{4}( so far)?$/.test(r.short)));
  // The table: a row a month in the axis's order, a column a line drawn, newest first.
  const t = tableOf(m);
  assert.deepEqual(t.head, ['Month', ...s.lines.map((l) => l.label)]);
  assert.deepEqual(t.rows.map((r) => r.period), ['October', 'November', 'December', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September']);
  assert.equal(t.rows[11].cells[1], valueText(s.unit, s.lines[1].points[11].value));
  assert.match(t.caption, /^.+: running totals from October, a column a fiscal year, newest first\. The CSV has every row\.$/);
  // The CSV: a row a point of each line drawn, its year last; calculated; the value shown the total, the value published the month's.
  const [head, ...rows] = parseCsv(csvOf(m));
  assert.equal(head.at(-1), 'line');
  assert.equal(rows.length, s.lines.reduce((n, l) => n + l.points.filter((p) => p.value !== null).length, 0));
  for (const r of rows.slice(0, 30)) {
    const l = s.lines.find((x) => x.key === r.at(-1)), p = l.points.find((x) => x.period === r[5]);
    assert.deepEqual([r[8], r[12], Number(r[14]), Number(r[9])], ['calculated', 'year', p.value, p.raw]);
    assert.match(r[16], /^(Sum of \d+ months as published|.+ as published)/);
  }
  assert.equal(csvName(m), `opengov-year-month.cross-${s.lines.at(-1).year}-${s.lines[0].year}.csv`);
  // A zoom: snapped outward to whole months, at least two; the whole year is no zoom; written in the view's units, never as from and to.
  const z = zoomRange(m, 2.7, 6.2);
  assert.deepEqual(z, { from: null, to: null, all: false, a: 'Dec', b: 'Mar', x0: 2.5, x1: 6.5 });
  assert.equal(zoomRange(m, 2.6, 2.9), null);
  assert.equal(zoomRange(m, 0.5, 12.5).all, true);
  const zm = yearsOf({ s: ['month.cross'] }, { zoom: [z.x0, z.x1] });
  assert.deepEqual([zm.domain, zm.zoom.a, zm.zoom.b, allWords(zm).label], [[2.5, 6.5], 'Dec', 'Mar', 'Show all months. The chart shows Dec to Mar.']);
  assert.ok(zm.series[0].points.every((p) => p.inRange === (p.place.x >= 2.5 && p.place.x <= 6.5)));
  for (const width of [390, 1440]) assert.deepEqual(draws(zm, width, 'zoomed'), []);
  // A day's zoom on a daily series is in days.
  assert.match(zoomRange(yearsOf({ s: ['daily.yield'] }), 2.7, 6.2).a, /^Mar \d+$/);
});

test('Year by year made up, and on the real catalog: every view drawn alone at 390 and 1440 pixels with every point inside its panel and no words off the chart or overlapping; its tags keep their rules; each point\'s pop-up names its months or its base, each with its request; the default chart suits it not, and says so', (t) => {
  const problems = [];
  for (const ids of [['month.cross'], ['month.index'], ['month.rate'], ['daily.yield'], ['week.stock'], ['month.holed'], ['month.index', 'month.rate', 'daily.yield', 'week.stock']]) {
    for (const extra of [{}, { all: true }]) { const m = yearsOf({ s: ids }, extra); for (const width of [390, 1440]) problems.push(...draws(m, width, `${ids} ${JSON.stringify(extra)}`)); }
  }
  assert.deepEqual(problems.slice(0, 12), []);
  if (!REAL) return t.skip('there is no charts export');
  const offered = REAL.series.filter((d) => d.views?.years);
  assert.ok(offered.length > 0, 'the real catalog offers no series by year');
  for (const d of offered) {
    const data = joinParts(d.parts.map((p) => real(p.file)));
    const m = yearsModel({ catalog: REAL, state: { by: 'year', s: [d.id] }, files: new Map([[d.id, { data }]]) });
    if (!m.series[0].lines.length) { problems.push(`${d.id}: no line`); continue; }
    for (const tag of m.tags) if (checkTag(tag)) problems.push(`${d.id}: ${checkTag(tag)}`);
    for (const width of [390, 1440]) problems.push(...draws(m, width, d.id));
    const l = m.series[0].lines[1] ?? m.series[0].lines[0], k = l.points.findLastIndex((p) => p.value !== null), sh = m.partOf(d.id, l.key, k).sheet();
    // The months summed, each with its request; or the value and its base, each with its request (a calculated one's inputs, each with theirs).
    const asked = sh.src.filter((x) => /(GET|POST) https:\/\//.test(x.textContent)).length, made = data.inputs?.[l.points[k].k]?.length ?? 0;
    const want = d.views.years.axis === 'fiscal' ? k + 1 : made ? 2 * made : 2;
    if (asked !== want || (!made && sh.src.length !== want)) problems.push(`${d.id}: the pop-up gives ${asked} requests in ${sh.src.length} lines, not ${want}`);
    if (/\bnull\b|\bundefined\b|\bNaN\b/.test(`${sh.label} ${sh.desc} ${words(sh.src)}`)) problems.push(`${d.id}: the pop-up prints a missing value`);
    for (const tag of m.tags) for (const long of overlong(bodyText(tag.body))) problems.push(`${d.id}: “${tag.words}” has a sentence past 25 words: “${long}”`);
    // A running total that adds a month a later statement restates gives that later figure, once a month restated.
    if (d.views.years.axis === 'fiscal') {
      const restated = new Set(Object.keys(data.restated ?? {}).map(Number));
      for (const rl of m.series[0].lines) {
        const rk = rl.points.findLastIndex((p) => p.value !== null), months = rk >= 0 ? rl.points[rk].months.filter((q) => restated.has(q)) : [];
        if (!months.length) continue;
        const rs = m.partOf(d.id, rl.key, rk).sheet(), said = rs.src.filter((x) => /prints .* as .*\(published as /.test(x.textContent)).length;
        if (said !== months.length || !rs.chips.some((c) => /restated later$/.test(c))) problems.push(`${d.id} ${rl.key}: the pop-up gives ${said} later figures of ${months.length} months restated`);
      }
    }
    if (problems.length > 12) break;
  }
  assert.deepEqual(problems.slice(0, 12), []);
  // The default chart: none of its series suits the view, so the sentence, the two series to add, and why each is not drawn.
  const first = defaultChart(REAL), m = yearsModel({ catalog: REAL, state: { by: 'year', s: first.s }, files: new Map() });
  assert.deepEqual([m.none, m.suggest.words, m.suggest.ids], [true, YEARS_NEED, SUGGEST.filter((id) => REAL.series.some((d) => d.id === id && d.views?.years))]);
  assert.deepEqual(m.tags.map((x) => x.words), first.s.map((id) => `${REAL.series.find((d) => d.id === id).short}: not drawn by year`));
});

// ---- Package S5: 12-month totals, an option of Over time (spec §4.2) -----------------------------------------------------
// Year by year's made-up catalog, each series' `log` as the catalog computes it, and 12-month totals for the monthly flow
// that crosses zero (month.cross) and for a monthly flow above zero in two decade parts (month.pos), whose statements
// print a month of its first part again later.

const SPLIT = '2020-01'; // where month.pos's second part starts
const SC = (() => {
  const files = new Map(YC.files);
  const ms = months(2013, 10, 12 * (AFTER - 2013) + 2);
  const pts = ms.map((m, i) => { const v = Math.round(wave(i, 3e11, 6e10)) + (i % 97) / 100; return [m, v, v.toFixed(2)]; });
  const statement = (date, url = 'https://example.invalid/mts') => src({ title: 'Made-up Statement, Table 1', table: '1', line: '2', date, request: { method: 'GET', url: `${url}?record_date=${date}`, body: null } });
  const cut = ms.indexOf(SPLIT), later = pts[5][1] + 1234.5;
  const parts = [
    file('month.pos', 'month', pts.slice(0, cut), { restated: { 5: { value: later, text: later.toFixed(2), ref: 1 } }, sources: [statement('2014-09-30'), statement('2015-09-30', 'https://example.invalid/later')] }),
    file('month.pos', 'month', pts.slice(cut), { sources: [statement(`${AFTER}-11-30`)] }),
  ];
  const d = def('month.pos', { title: 'Money in each month (made up)', short: 'Money in, monthly', revision: { rule: 'as_of_year_end_statement', words: 'Each month as the September statement for its fiscal year prints it.' } });
  d.parts = parts.map((p, i) => ({ from: p.periods[0], to: p.periods.at(-1), file: `charts/series/month.pos/${i}.json` }));
  Object.assign(d, { first: ms[0], last: ms.at(-1), count: ms.length });
  parts.forEach((p, i) => files.set(d.parts[i].file, p));
  // `log` as src/charts-catalog.mjs computes it; 12-month totals for the two monthly flows by fiscal year.
  const views = (x) => ({ ...x.views, sum12: ['month.cross', 'month.pos'].includes(x.id), log: !x.crosses_zero && !['percent', 'percentage_points'].includes(x.unit.key) });
  const series = [...YC.catalog.series, { ...d, views: { years: { axis: 'fiscal', measure: 'running_total' }, president: null, why: {} } }].map((x) => ({ ...x, views: views(x) }));
  return { catalog: { ...YC.catalog, series }, files };
})();
const SDEFS = new Map(SC.catalog.series.map((d) => [d.id, d]));
/** Every chosen series' file, its parts from where the period asked for needs them (loadFrom: for 12-month totals, 11 months earlier), as the page loads them. */
const sumFiles = (state, cat = SC.catalog, read = (p) => SC.files.get(p)) => { const sel = selectionOf(state, cat); return new Map(sel.chosen.map((c) => [c.id, { data: joinParts(partsFor(c.def, loadFrom(c.def, sel), sel.to).map((p) => read(p.file))) }])); };
const sumOf = (state, extra = {}) => chartsModel({ catalog: SC.catalog, state, files: sumFiles(state), index: INDEX, P, Pr: PR, ...extra });
const sFile = (id) => joinParts(SDEFS.get(id).parts.map((p) => SC.files.get(p.file)));
/** The 12 months to a month, oldest first, worked out here. */
const twelveTo = (period) => { const [y, m] = period.split('-').map(Number); return Array.from({ length: 12 }, (_, j) => { const t = y * 12 + m - 12 + j; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; }); };
/** A fiscal year in progress: the newest month's, unless that month is a September. */
const yearGoing = (period) => { const [y, m] = period.split('-').map(Number); return m === 9 ? null : m >= 10 ? y + 1 : y; };

test('12-month totals (spec §4.2): with sum=12, each month of a series that has them is the sum in whole cents of the 12 published months to it, from its 12th month on, where the chart starts; the first 11 have none and are no break; on the axis usd:flow:12m, so a fiscal-year series and a month\'s amounts are drawn in other panels; any other series, another view, or a transform other than as published, drawn as before', () => {
  for (const id of ['month.pos', 'month.cross']) {
    const m = sumOf({ s: [id], sum: '12' }), s = m.series[0], d = sFile(id), at = new Map(d.periods.map((p, k) => [p, k]));
    assert.deepEqual([s.sum12, s.unit.key, s.unit.axis, s.unit.label, m.panels.map((p) => p.axis)], [true, 'usd', 'usd:flow:12m', 'Dollars over the 12 months to each month', ['usd:flow:12m']], id);
    s.points.forEach((p, k) => {
      if (k < 11) { assert.deepEqual([p.value, p.reason, p.raw], [null, 'first 11 months', d.values[k]], `${id} ${p.period}`); return; }
      const ks = twelveTo(p.period).map((x) => at.get(x)), cents = ks.reduce((t, j) => t + Math.round(d.values[j] * 100), 0);
      assert.deepEqual([p.value, p.raw, p.calc.months], [cents / 100, d.values[k], ks], `${id} ${p.period}`);
    });
    assert.equal(s.points.find((p) => p.value !== null).period, d.periods[11], `${id}: the first total is not the 12th month`);
    assert.equal(isoOf(m.span[0]), periodBounds(d.periods[11]).start, `${id}: the chart does not start at the first total`);
    assert.deepEqual(m.tags.filter((t) => t.rule === 'absent'), [], `${id}: the first 11 months are named as a break`);
    for (const width of [390, 1440]) assert.deepEqual(draws(m, width, id), []);
  }
  // Never in one panel with a fiscal year's amounts, nor with a month's: each its own axis.
  assert.deepEqual(sumOf({ s: ['month.pos', 'fy.flow'], sum: '12' }).panels.map((p) => p.axis), ['usd:flow:12m', 'usd:flow:fiscal_year']);
  assert.deepEqual(sumOf({ s: ['month.pos', 'fy.flow'] }).panels.map((p) => p.axis), ['usd:flow:month', 'usd:flow:fiscal_year']);
  // Beside a series without them: that one as before. Off: as published.
  const on = sumOf({ s: ['month.pos', 'month.index'], sum: '12' }), off = sumOf({ s: ['month.pos', 'month.index'] });
  assert.deepEqual([on.series.map((s) => s.sum12), off.series.map((s) => s.sum12)], [[true, false], [false, false]]);
  assert.deepEqual(on.series[1].points.map((p) => p.value), off.series[1].points.map((p) => p.value));
  assert.ok(off.series[0].points.every((p) => p.value === p.raw && !p.calc));
  // Shown another way, a series that converts nothing is still added up, and says it is not converted; a transform other than as published is not.
  const share = sumOf({ s: ['month.pos'], sum: '12', show: 'share' });
  assert.deepEqual([share.series[0].sum12, share.tags.some((t) => t.rule === 'asis')], [true, true]);
  assert.equal(sumOf({ s: ['month.pos'], sum: '12', t: 'index' }).series[0].sum12, false);
  // Year by year draws running totals whatever sum says.
  const by = (sum) => { const st = { by: 'year', s: ['month.pos'], sum }; return yearsModel({ catalog: SC.catalog, state: st, files: sumFiles(st) }); };
  assert.deepEqual(by('12').series[0].lines.map((l) => l.points.map((p) => p.value)), by(null).series[0].lines.map((l) => l.points.map((p) => p.value)));
  // twelveMonth alone: the 12th month first; a month never published, or missing from the file, leaves each total that would add it with none.
  const pts = months(2020, 1, 30).map((period, k) => ({ k, period, raw: k === 14 ? null : 100 + k }));
  const r = twelveMonth(pts), sum = (ks) => ks.reduce((t, k) => t + 100 + k, 0);
  assert.deepEqual([r[10].reason, r[11].value, r[11].months, r.slice(14, 26).every((x) => x.reason === 'gap' && x.value === null), r[26].value], ['first', sum(range(0, 11)), range(0, 11), true, sum(range(15, 26))]);
  const kept = pts.filter((p) => p.period !== '2021-06').map((p) => ({ ...p, raw: p.raw ?? 1 })), missing = twelveMonth(kept);
  assert.deepEqual(missing.map((x) => x.reason === 'gap'), kept.map((p) => p.period > '2021-06' && p.period <= '2022-05'));
});

test('12-month totals: a total\'s pop-up lists the 12 published months it adds, each with its text, statement and request, and a month a later statement restates with that later figure; September adds "= the fiscal year\'s 12 months of Table 1", and no total says it equals anything else; the tooltip says "12 months to"; the CSV gives transform sum12, the month\'s own value beside the total, and the 12 months', () => {
  const m = sumOf({ s: ['month.pos'], sum: '12' }), s = m.series[0], d = sFile('month.pos');
  const [rk, r] = Object.entries(d.restated).map(([k, v]) => [Number(k), v])[0];
  const checked = s.points.filter((p, k) => p.value !== null && (k % 13 === 0 || p.period.endsWith('-09') || p.calc.months.includes(rk) || k === s.points.length - 1));
  assert.ok(checked.some((p) => p.period.endsWith('-09')) && checked.some((p) => p.calc.months.includes(rk)));
  for (const p of checked) {
    const part = pointPart(m, 'month.pos', p.k), sh = part.sheet(), ks = p.calc.months, sept = p.period.endsWith('-09');
    assert.deepEqual([part.load, part.text, sh.amountText], [undefined, valueText(SUM12_UNIT, p.value), valueText(SUM12_UNIT, p.value)], p.period);
    assert.equal(sh.src.length, 12, `${p.period}: the pop-up does not list 12 months`);
    sh.src.forEach((line, i) => { const k = ks[i]; assert.ok(line.textContent.startsWith(`${periodWords(d.periods[k])}: ${exact(d.values[k])} (published as ${d.texts[k]})`) && line.textContent.includes(requestText(d.sources[d.refs[k]])), line.textContent); });
    assert.equal(sh.label, `${s.def.title}, 12 months to ${periodWords(p.period)}`);
    assert.ok(sh.desc.startsWith(`${s.def.title}, the 12 months `) && sh.desc.includes(`: ${exact(p.value)}`) && sh.desc.endsWith('Calculated by OpenGov: the sum of 12 months as Table 1 prints them.'), sh.desc);
    // The only "=" a total says is to the fiscal year's own 12 months of Table 1, and only in September.
    assert.deepEqual([...sh.desc.matchAll(/=\s*([^.]*)/g)].map((x) => x[1]), sept ? ["the fiscal year's 12 months of Table 1"] : [], p.period);
    assert.doesNotMatch(`${sh.desc} ${sh.chips.join(' ')}`, /\bequals?\b|same as/i);
    // A month restated later: the later figure, its row, and that the total adds the year's own; a chip says so.
    const later = sh.src.filter((x) => x.textContent.includes(`(published as ${r.text})`));
    assert.equal(later.length, ks.includes(rk) ? 1 : 0, p.period);
    if (later.length) assert.match(later[0].textContent, /the 12-month total adds the figure of the year's own statement/);
    assert.equal(sh.chips.includes('A month restated later'), ks.includes(rk), p.period);
    assert.ok(sh.chips.includes('Calculated by OpenGov'));
  }
  // The tooltip: the total, "12 months to" its month; its title the month.
  const last = s.points.at(-1), tp = tipAt(m, last.place.x);
  assert.deepEqual([tp.title, tp.rows[0].period, tp.rows[0].text], [periodWords(last.period), `12 months to ${periodWords(last.period)}`, valueText(SUM12_UNIT, last.value)]);
  assert.equal(tipAt(sumOf({ s: ['month.pos'] }), last.place.x).rows[0].period, periodWords(last.period));
  // The CSV: a row a total drawn, calculated, transform sum12, the month's own value and text beside the total, and the 12 months.
  const [head, ...rows] = parseCsv(csvOf(m));
  assert.deepEqual([head[9], head[12], head[14], head[16]], ['value_published', 'transform', 'value_shown', 'calculation']);
  assert.equal(rows.length, s.points.filter((p) => p.value !== null).length);
  for (const row of rows) {
    const p = s.points.find((x) => x.period === row[5]);
    assert.deepEqual([row[8], Number(row[9]), row[10], row[12], Number(row[14]), row[15], row[16], row.at(-1)], ['calculated', p.raw, d.texts[p.k], 'sum12', p.value, 'dollars over the 12 months to each month', `Sum of 12 months as published, ${periodWords(twelveTo(p.period)[0])} to ${periodWords(p.period)}`, ''], row[5]);
  }
  // Beside a series drawn as published, that one's rows say so.
  const both = parseCsv(csvOf(sumOf({ s: ['month.pos', 'month.index'], sum: '12' }))).slice(1);
  assert.deepEqual([...new Set(both.map((x) => `${x[0]} ${x[12]}`))], ['month.pos sum12', 'month.index published']);
  // The table for a screen reader (S9): a column of totals says so in its head (and so in the caption that names the
  // columns), its cells the totals; a series beside it drawn as published keeps its short title.
  const tb = tableOf(sumOf({ s: ['month.pos', 'month.index'], sum: '12' })), defs = ['month.pos', 'month.index'].map((id) => SDEFS.get(id));
  assert.deepEqual(tb.head, ['Period', `${defs[0].short} (12-month totals)`, defs[1].short]);
  assert.equal(tb.rows.find((r) => r.period === periodWords(last.period)).cells[0], valueText(SUM12_UNIT, last.value));
  assert.deepEqual(tableOf(sumOf({ s: ['month.pos'] })).head, ['Period', defs[0].short]);
});

test('12-month totals, tags (spec §4.2): calculated by OpenGov, naming the first total; while a total in view adds a month of the fiscal year in progress, its months\' statements; not adjusted for calendar shifts; each keeps its rule, none claims a total equals another table; a month never published is a break in the line of the 12 totals that add it, named once', () => {
  const m = sumOf({ s: ['month.pos'], sum: '12' }), d = sFile('month.pos'), fy = yearGoing(d.periods.at(-1));
  assert.ok(fy, 'the made-up series has no fiscal year in progress');
  assert.deepEqual(m.tags.map((t) => [t.rule, t.words, t.names ?? null]), [['calc', '12-month totals · calculated by OpenGov', null], ['date', `Past years: September statements · FY${fy}: newest statement`, ['September statements', 'newest statement']], ['timing', 'Not adjusted for calendar shifts', null]]);
  assert.match(bodyText(m.tags[0].body), new RegExp(`The first is the 12 months to ${periodWords(d.periods[11])}\\.`));
  assert.equal(bodyText(m.tags[1].body), `${SDEFS.get('month.pos').revision.words} Fiscal year ${fy}'s months are as the newest statement prints them.`);
  assert.match(bodyText(m.tags[2].body), /A 12-month total can then move by billions/);
  // Zoomed to before the year in progress, no total in view adds one of its months: no tag of its statements. From its October, one.
  assert.deepEqual(sumOf({ s: ['month.pos'], sum: '12', from: '2016-01', to: `${fy - 1}-09` }).tags.map((t) => t.rule), ['calc', 'timing']);
  assert.deepEqual(sumOf({ s: ['month.pos'], sum: '12', from: `${fy - 1}-10` }).tags.map((t) => t.rule), ['calc', 'date', 'timing']);
  // Ending in a September, no year is in progress.
  const whole = structuredClone(d), cut = whole.periods.lastIndexOf(`${fy - 1}-09`) + 1;
  for (const k of ['periods', 'values', 'texts', 'refs']) whole[k] = whole[k].slice(0, cut);
  assert.deepEqual(chartsModel({ catalog: SC.catalog, state: { s: ['month.pos'], sum: '12' }, files: new Map([['month.pos', { data: whole }]]), index: INDEX, P, Pr: PR }).tags.map((t) => t.rule), ['calc', 'timing']);
  // Two series of totals: each tag once.
  assert.deepEqual(sumOf({ s: ['month.pos', 'month.cross'], sum: '12' }).tags.map((t) => t.rule), ['calc', 'date', 'timing']);
  // A month never published: the 12 totals that would add it are not drawn (its own month 'never'), one tag naming them.
  const hole = `${AFTER - 4}-02`, holed = structuredClone(d), at = holed.periods.indexOf(hole);
  holed.values[at] = null; holed.texts[at] = null;
  const g = chartsModel({ catalog: SC.catalog, state: { s: ['month.pos'], sum: '12' }, files: new Map([['month.pos', { data: holed }]]), index: INDEX, P, Pr: PR });
  assert.deepEqual(g.series[0].points.filter((p) => p.value === null && p.k >= 11).map((p) => p.period), Array.from({ length: 12 }, (_, j) => holed.periods[at + j]));
  const breaks = g.tags.filter((t) => t.rule === 'absent');
  assert.deepEqual(breaks.map((t) => t.words), [`${periodWords(hole)}–${periodWords(holed.periods[at + 11])} not drawn`]);
  assert.match(bodyText(breaks[0].body), /a month of the 12 to it was never published/);
  for (const t of [...m.tags, ...g.tags]) {
    assert.equal(checkTag(t), '', t.words);
    assert.deepEqual(overlong(bodyText(t.body)), [], t.words);
    assert.doesNotMatch(`${t.words} ${bodyText(t.body)}`, /\s=\s|\bequals?\b|same as|fiscal[- ]year('s)? (total|amount)/i, t.words);
  }
  assert.doesNotMatch([...m.panels.map((p) => p.label), ...m.legend.map((l) => `${l.title} ${l.who}`)].join(' '), /fiscal|=|equal/i);
});

test('12-month totals of a series in decade parts: zoomed to the start of a part, the parts are loaded from 11 months before the period, so each total in view adds its 12 months; without them, as asked', () => {
  const d = SDEFS.get('month.pos'), state = { s: ['month.pos'], sum: '12', from: SPLIT, to: `${AFTER - 5}-12` };
  assert.equal(loadFrom(d, selectionOf(state, SC.catalog)), '2019-02');
  assert.equal(loadFrom(d, selectionOf({ ...state, sum: null }, SC.catalog)), SPLIT);
  assert.equal(loadFrom(d, selectionOf({ ...state, from: null }, SC.catalog)), null);
  assert.deepEqual([partsFor(d, '2019-02', state.to).length, partsFor(d, SPLIT, state.to).length], [2, 1]);
  const m = sumOf(state), full = sumOf({ s: ['month.pos'], sum: '12' }), inView = m.series[0].points.filter((p) => p.inRange);
  assert.ok(inView.length > 12 && inView[0].period === SPLIT);
  for (const p of inView) assert.equal(p.value, full.series[0].points.find((x) => x.period === p.period).value, p.period);
  assert.deepEqual(m.tags.filter((t) => t.rule === 'absent'), []);
});

test('12-month totals on the real catalog: each series that has them, with sum=12, starts at its 12th month, each total the sum of its 12 months in cents, its pop-up giving each with its request; drawn at 390 and 1440 pixels with every point inside its panel and no words overlapping; its tags keep their rules, and none claims to equal a fiscal-year table', (t) => {
  if (!REAL) return t.skip('there is no charts export');
  const offered = REAL.series.filter((d) => d.views?.sum12);
  if (!offered.length) return t.skip('the real catalog offers no 12-month totals');
  const problems = [];
  for (const d of offered) {
    const data = joinParts(d.parts.map((p) => real(p.file)));
    const m = chartsModel({ catalog: REAL, state: { s: [d.id], sum: '12' }, files: new Map([[d.id, { data }]]), index: realIndex });
    const s = m.series[0], at = new Map(data.periods.map((p, k) => [p, k]));
    if (s.unit.axis !== 'usd:flow:12m') problems.push(`${d.id}: on ${s.unit.axis}`);
    if (s.points.find((p) => p.value !== null)?.period !== data.periods[11]) problems.push(`${d.id}: the first total is not its 12th month`);
    for (const p of s.points.filter((x, k) => k >= 11 && (k % 17 === 0 || k === s.points.length - 1))) {
      const ks = twelveTo(p.period).map((x) => at.get(x));
      if (ks.some((k) => k === undefined || data.values[k] === null)) continue;
      const want = ks.reduce((c, k) => c + Math.round(data.values[k] * 100), 0) / 100;
      if (p.value !== want) problems.push(`${d.id} ${p.period}: ${p.value}, not ${want}`);
      const sh = pointSheet(m, d.id, p.k), asked = sh.src.filter((x) => /(GET|POST) https:\/\//.test(x.textContent)).length;
      if (sh.src.length !== 12 || asked !== 12) problems.push(`${d.id} ${p.period}: the pop-up lists ${sh.src.length} months, ${asked} with a request`);
      if ([...sh.desc.matchAll(/=\s*([^.]*)/g)].some((x) => !/^the fiscal year's 12 months of Table \d+$/.test(x[1]))) problems.push(`${d.id} ${p.period}: “${sh.desc}”`);
      if (/\bnull\b|\bundefined\b|\bNaN\b/.test(`${sh.label} ${sh.desc} ${words(sh.src)}`)) problems.push(`${d.id} ${p.period}: the pop-up prints a missing value`);
    }
    for (const tag of m.tags) {
      if (checkTag(tag)) problems.push(`${d.id}: ${checkTag(tag)}`);
      for (const long of overlong(bodyText(tag.body))) problems.push(`${d.id}: “${tag.words}” has a sentence past 25 words: “${long}”`);
      if (/\s=\s|\bequals?\b|fiscal[- ]year('s)? (total|amount)/i.test(`${tag.words} ${bodyText(tag.body)}`)) problems.push(`${d.id}: “${tag.words}” claims an equality`);
    }
    if (!m.tags.some((x) => x.words === '12-month totals · calculated by OpenGov') || !m.tags.some((x) => x.rule === 'timing')) problems.push(`${d.id}: a tag of §4.2 is missing`);
    for (const width of [390, 1440]) problems.push(...draws(m, width, `${d.id} sum=12`));
    if (problems.length > 12) break;
  }
  assert.deepEqual(problems.slice(0, 12), []);
});

// ---- Package S6: a log scale, an option of Over time (spec §4.3) -----------------------------------------------------------
// The made-up catalog of S5, whose `log` is computed as the catalog computes it: false for a rate (month.rate, the daily
// yield, the spread) and for a series that crosses zero (month.cross).

const logOf = (state, extra = {}) => sumOf({ log: '1', ...state }, extra);
/** Whether a value is 1, 2 or 5 times a power of ten. */
const is125 = (v) => { const k = Math.floor(Math.log10(v) + 1e-9), m = v / 10 ** k; return [1, 2, 5].some((x) => Math.abs(m - x) < 1e-9); };
/** What is wrong with the amounts up the side of a log panel drawn: one not 1, 2 or 5 times a power of ten, two closer than 18 pixels, a 1 left out with no 1 kept within 18 pixels of it, a zero line. */
function logProblems(g, where) {
  const out = [];
  for (const pn of g.panels.filter((p) => p.log)) {
    const f = pn.frame, vs = pn.ticks.map((t) => t.value);
    if (!vs.length) continue;
    for (const v of vs) if (!(v > 0) || !is125(v)) out.push(`${where}: ${v} up the side of a log panel`);
    pn.ticks.slice(1).forEach((t, i) => { if (Math.abs(t.y - pn.ticks[i].y) < 18 - 1e-9) out.push(`${where}: ${pn.ticks[i].value} and ${t.value} ${Math.abs(t.y - pn.ticks[i].y).toFixed(1)} pixels apart`); });
    // Every 1 times a power of ten inside the frame (those beyond its marks fall outside it).
    for (let k = Math.floor(Math.log10(Math.min(...vs))) - 1; k <= Math.ceil(Math.log10(Math.max(...vs))) + 1; k++) {
      const one = 10 ** k, y = f.y(one);
      if (y < f.top - 0.01 || y > f.bottom + 0.01 || vs.some((v) => Math.abs(v - one) < one * 1e-9)) continue;
      if (!pn.ticks.some((t) => is125(t.value) && Math.abs(Math.log10(t.value) - Math.round(Math.log10(t.value))) < 1e-9 && Math.abs(t.y - y) < 18)) out.push(`${where}: ${one} left out with no 1 kept near it`);
    }
    if (pn.zero !== null) out.push(`${where}: a zero line on a log panel`);
  }
  return out;
}

test('a log scale (spec §4.3): with log=1, a panel whose series all have `log`, not a share, every value in range above zero, is drawn on one: its unit ends " · log scale", its amounts up the side 1, 2 and 5 times a power of ten, thinned to 18 pixels with the 1s kept first, no zero line, every point inside it; any other panel stays linear and the tag\'s note names it and why (a share, a rate, values at or below zero); log off, nothing changes', () => {
  // Alone, each series that has `log`, at every width: on a log scale.
  const problems = [];
  for (const id of SC.catalog.series.filter((d) => d.views.log).map((d) => d.id)) {
    const m = logOf({ s: [id] });
    if (!m.panels[0].log || !m.panels[0].label.endsWith(' · log scale')) problems.push(`${id}: not on a log scale`);
    for (const width of WIDTHS) { const size = chartSize(width, 900, m), g = chartGeometry(m, size.width, size.height); problems.push(...problemsOf(g, `${id} at ${width}`), ...logProblems(g, `${id} at ${width}`)); }
  }
  assert.deepEqual(problems.slice(0, 12), []);
  // A panel on a log scale draws each point at the log of its value: equal ratios, equal heights.
  const one = logOf({ s: ['month.pos'] }), size = chartSize(1440, 900, one), g = chartGeometry(one, size.width, size.height), f = g.panels[0].frame;
  assert.ok(Math.abs((f.y(4e11) - f.y(2e11)) - (f.y(2e11) - f.y(1e11))) < 1e-9 && f.y(2e11) < f.y(1e11));
  assert.deepEqual(logRange([3.1e12, 4.8e12]), [2e12, 5e12]);
  // Mixed: the panels that cannot stay linear, and the tag's note names each, with why; only the log panel's unit says so.
  const cases = [
    [{ s: ['month.pos', 'month.rate'] }, [true, false], ['a rate']],
    [{ s: ['month.index', 'month.cross'] }, [true, false], ['values at or below zero']],
    [{ s: ['fy.stock', 'quarter.flow'], show: 'share' }, [false, true], ['a share']],
    [{ s: ['month.pos', 'daily.spread', 'fy.flow'], show: 'share' }, [true, false, false], ['a rate', 'a share']],
  ];
  for (const [state, logs, whys] of cases) {
    const m = logOf(state), where = JSON.stringify(state);
    assert.deepEqual(m.panels.map((p) => p.log), logs, where);
    assert.deepEqual(m.panels.map((p) => p.label.endsWith(' · log scale')), logs, where);
    const tag = m.tags.find((t) => t.rule === 'scale');
    assert.equal(tag?.words, 'Log scale: equal steps are equal % changes', where);
    assert.equal(checkTag(tag), '', where);
    const linear = m.panels.filter((p) => !p.log);
    assert.equal(bodyText(tag.body), ['On a log scale a series that doubles climbs the same height each time, so recent growth can look flat.', ...linear.map((p, i) => `${p.label} stays linear: ${whys[i]}.`)].join(' '), where);
    assert.deepEqual(overlong(bodyText(tag.body)), [], where);
    for (const width of [390, 1440]) {
      const sz = chartSize(width, 900, m), gg = chartGeometry(m, sz.width, sz.height);
      assert.deepEqual([...problemsOf(gg, `${where} at ${width}`), ...logProblems(gg, `${where} at ${width}`)], []);
      // The unit drawn over each panel: " · log scale" over the log panel only (a row of its own where it does not fit).
      gg.panels.forEach((pn, i) => assert.equal(pn.label.lines.map((l) => l.text).join(' · ').includes('log scale'), logs[i], `${where} at ${width}: panel ${i}`));
      // A linear panel keeps zero where its unit does; no log panel has a zero line.
      gg.panels.forEach((pn) => { if (pn.log) assert.equal(pn.zero, null); });
    }
  }
  // A value at or below zero in range keeps a panel linear; zoomed away from it, the panel is on a log scale again.
  const d = structuredClone(sFile('month.pos')), z = d.periods.indexOf(`${AFTER - 6}-03`);
  d.values[z] = 0; d.texts[z] = '0.00';
  const withZero = (state) => chartsModel({ catalog: SC.catalog, state: { s: ['month.pos'], log: '1', ...state }, files: new Map([['month.pos', { data: d }]]), index: INDEX, P, Pr: PR });
  const zm = withZero({});
  assert.deepEqual([zm.panels[0].log, zm.panels[0].why, zm.log], [false, 'values at or below zero', { on: true, offered: false, drawn: false }]);
  assert.equal(zm.tags.some((t) => t.rule === 'scale'), false, 'a scale tag with no panel on a log scale');
  assert.equal(withZero({ from: `${AFTER - 3}-01` }).panels[0].log, true);
  // Every made-up mix, at every width, with log on: every point inside its panel, no words off the chart or overlapping.
  for (const ids of [['month.pos', 'month.rate', 'fy.flow', 'daily.yield'], ['month.index', 'week.stock', 'year.count', 'month.stock'], ['fy.flow', 'fy.stock', 'quarter.flow', 'daily.spread']]) {
    for (const state of [{}, { show: 'share' }, { show: 'real' }, { from: '2024', to: '2025' }, { sum: '12' }]) {
      const m = logOf({ s: ids, ...state });
      for (const width of WIDTHS) { const sz = chartSize(width, 900, m), gg = chartGeometry(m, sz.width, sz.height); problems.push(...problemsOf(gg, `${ids} ${JSON.stringify(state)} at ${width}`), ...logProblems(gg, `${ids} ${JSON.stringify(state)} at ${width}`)); }
    }
  }
  assert.deepEqual(problems.slice(0, 12), []);
  // Log off (or no `views`): every panel linear, as before, and no tag.
  for (const ids of [['month.pos', 'month.rate'], ['fy.flow', 'fy.stock']]) {
    const off = sumOf({ s: ids }), before = modelOf({ s: ids });
    assert.deepEqual([off.panels.map((p) => [p.log, p.label]), off.tags.some((t) => t.rule === 'scale')], [off.panels.map((p) => [false, p.label.replace(/ · log scale$/, '')]), false]);
    if (ids.every((id) => DEFS.has(id))) for (const width of [390, 1440]) { const a = chartSize(width, 900, off), b = chartSize(width, 900, before); assert.deepEqual(chartGeometry(off, a.width, a.height).panels.map((p) => p.ticks), chartGeometry(before, b.width, b.height).panels.map((p) => p.ticks)); }
  }
  assert.deepEqual(modelOf({ s: ['fy.flow'], log: '1' }).panels.map((p) => [p.log, p.logOK]), [[false, false]], 'a catalog without views drew a log scale');
});

test('a log scale: offered exactly while a panel could be drawn on one (Over time only); the ticks are worked out afresh for a zoom, from the values in range', () => {
  for (const [ids, show, offered] of [[['month.pos'], 'dollars', true], [['month.rate'], 'dollars', false], [['month.rate', 'month.cross'], 'dollars', false], [['month.rate', 'month.index'], 'dollars', true], [['fy.stock'], 'share', false], [['fy.stock', 'month.stock'], 'share', true], [['daily.spread'], 'dollars', false]]) {
    for (const log of [null, '1']) assert.equal(sumOf({ s: ids, show, log }).log.offered, offered, `${ids} ${show} log=${log}`);
  }
  assert.equal(yearsModel({ catalog: SC.catalog, state: { by: 'year', s: ['month.pos'], log: '1' }, files: sumFiles({ s: ['month.pos'] }) }).log, undefined, 'Year by year draws on a log scale');
  // A zoom: the range and its ticks fitted afresh to the values in range.
  const all = logOf({ s: ['month.index'] }), zoomed = logOf({ s: ['month.index'], from: '2026', to: '2027' });
  const ticks = (m) => { const sz = chartSize(1440, 900, m), g = chartGeometry(m, sz.width, sz.height); return { g, vs: g.panels[0].ticks.map((t) => t.value) }; };
  const a = ticks(all), b = ticks(zoomed), inRange = zoomed.series[0].points.filter((p) => p.inRange && p.value !== null).map((p) => p.value);
  assert.notDeepEqual(a.vs, b.vs);
  const [lo, hi] = logRange(inRange);
  assert.ok(lo <= Math.min(...inRange) && hi >= Math.max(...inRange) && b.vs.every((v) => v >= lo && v <= hi) && b.vs.length >= 2, `${b.vs} for ${Math.min(...inRange)}–${Math.max(...inRange)}`);
  assert.deepEqual(logProblems(b.g, 'zoomed'), []);
  assert.ok(Math.abs(b.g.panels[0].frame.y(lo) - b.g.panels[0].frame.bottom) < 1e-6 && Math.abs(b.g.panels[0].frame.y(hi) - b.g.panels[0].frame.top) < 1e-6);
});

test('a log scale on the real catalog: each series with `log` alone, and the default chart, with log=1: a log panel wherever every value in range is above zero, its amounts 1, 2 and 5 times a power of ten, at 390 and 1440 pixels with every point inside its panel and no words overlapping; a rate beside it stays linear, and the tag says so', (t) => {
  if (!REAL) return t.skip('there is no charts export');
  const [P1, Pr1] = [realFile('perspective'), realFile('projections')];
  const problems = [];
  const drawn = (ids, state = {}) => chartsModel({ catalog: REAL, state: { s: ids, log: '1', ...state }, files: new Map(ids.map((id) => [id, { data: joinParts(REAL.series.find((d) => d.id === id).parts.map((p) => real(p.file))) }])), index: realIndex, P: P1, Pr: Pr1 });
  for (const d of REAL.series.filter((x) => x.views?.log)) {
    const m = drawn([d.id]), pn = m.panels[0], positive = m.series[0].points.filter((p) => p.inRange && p.value !== null).every((p) => p.value > 0);
    if (pn.log !== positive) problems.push(`${d.id}: log ${pn.log}, every value above zero ${positive}`);
    for (const tag of m.tags) if (checkTag(tag)) problems.push(`${d.id}: ${checkTag(tag)}`);
    for (const width of [390, 1440]) { const sz = chartSize(width, 900, m), g = chartGeometry(m, sz.width, sz.height); problems.push(...problemsOf(g, `${d.id} at ${width}`), ...logProblems(g, `${d.id} at ${width}`)); }
    if (problems.length > 12) break;
  }
  assert.deepEqual(problems.slice(0, 12), []);
  // The default chart beside a rate: the default's panel on a log scale, the rate's linear, and the tag says so.
  const rate = REAL.series.find((x) => x.unit.key === 'percent' && !x.views?.log), first = defaultChart(REAL);
  if (rate && first) {
    const m = drawn([...first.s, rate.id]), tag = m.tags.find((x) => x.rule === 'scale');
    assert.deepEqual(m.panels.map((p) => p.log), [...first.s.map(() => true), false]);
    assert.match(bodyText(tag.body), new RegExp(`${m.panels.at(-1).label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} stays linear: a rate\\.`));
    for (const width of [390, 1440]) { const sz = chartSize(width, 900, m), g = chartGeometry(m, sz.width, sz.height); assert.deepEqual([...problemsOf(g, `default at ${width}`), ...logProblems(g, `default at ${width}`)], []); }
  }
});

// ---- Package S7: who held office, an option of Over time (spec §4.4) ------------------------------------------------
// A made-up terms.json in the export's shape: real presidents to 1977 (the splits, deaths, resignation and successions the
// spec names), then made-up ones to beyond the made-up data; the Senate with the intervals of the 107th and 117th
// Congresses; the House with one Congress where no party has more than half the seats.

const MT = (() => {
  const people = [
    ['roosevelt', 'Roosevelt', 'Franklin D. Roosevelt', 'D', '1933-03-04', '1945-04-12', 'died', [1932, 1936, 1940, 1944]],
    ['truman', 'Truman', 'Harry S. Truman', 'D', '1945-04-12', '1953-01-20', 'term', [null, 1948]],
    ['eisenhower', 'Eisenhower', 'Dwight D. Eisenhower', 'R', '1953-01-20', '1961-01-20', 'term', [1952, 1956]],
    ['kennedy', 'Kennedy', 'John F. Kennedy', 'D', '1961-01-20', '1963-11-22', 'died', [1960]],
    ['johnson', 'Johnson', 'Lyndon B. Johnson', 'D', '1963-11-22', '1969-01-20', 'term', [null, 1964]],
    ['nixon', 'Nixon', 'Richard M. Nixon', 'R', '1969-01-20', '1974-08-09', 'resigned', [1968, 1972]],
    ['ford', 'Ford', 'Gerald R. Ford', 'R', '1974-08-09', '1977-01-20', 'term', [null]],
    ['ames', 'Ames', 'Made-up Ames', 'D', '1977-01-20', '1985-01-20', 'term', [1976, 1980]],
    ['burr', 'Burr', 'Made-up Burr', 'R', '1985-01-20', '1993-01-20', 'term', [1984, 1988]],
    ['cole', 'Cole', 'Made-up Cole', 'D', '1993-01-20', '2001-01-20', 'term', [1992, 1996]],
    ['dane', 'Dane', 'Made-up Dane', 'R', '2001-01-20', '2009-01-20', 'term', [2000, 2004]],
    ['eads', 'Eads', 'Made-up Eads', 'D', '2009-01-20', '2017-01-20', 'term', [2008, 2012]],
    ['finn', 'Finn', 'Made-up Finn', 'R', '2017-01-20', '2025-01-20', 'term', [2016, 2020]],
    ['gale', 'Gale', 'Made-up Gale', 'D', '2025-01-20', null, null, [2024, 2028]],
  ];
  const url = { house_presidents: 'https://example.invalid/presidents', house_party_divisions: 'https://example.invalid/divisions', senate_party_division: 'https://example.invalid/senate', senate_vice_presidents: 'https://example.invalid/vps' };
  const raw = (key) => `data/raw/${key}.json`;
  const NAME = { D: 'Democratic', R: 'Republican' };
  const presidents = [], terms = [];
  people.forEach(([id, short, name, party, start, end, how, elections], n) => {
    const rows = elections.map((e, i) => `${n + 32}. | ${name} | made-up row ${i + 1}`);
    presidents.push({ id, n: n + 32, name, short, party, party_name: NAME[party], start, end, how_ended: how, dates: { source: 'house_presidents', row: rows[0], rows, footnote: how === 'died' ? 'Died in office' : how === 'resigned' ? 'Resigned from office' : null, url: url.house_presidents, raw_path: raw('house_presidents'), sha256: 'a' }, party_from: null });
    const starts = elections.map((e, i) => (i === 0 ? start : `${e + 1}-01-20`));
    elections.forEach((e, i) => {
      const s = starts[i], next = i + 1 < starts.length ? starts[i + 1] : end;
      const from = e === null ? { source: 'senate_vice_presidents', row: `${name} | ${NAME[party]} | made up`, url: url.senate_vice_presidents, raw_path: raw('senate_vice_presidents'), sha256: 'b' } : { source: 'nara_electoral', row: `${name} [${party}]`, url: `https://example.invalid/electoral-college/${e}`, raw_path: `data/raw/nara_electoral/${e}.json`, sha256: 'c' };
      terms.push({ id: `${id}-${s.slice(0, 4)}`, president: id, start: s, end: next ?? null, by: e === null ? 'succession' : 'election', election: e, split: i > 0 && e !== null ? `Term split by OpenGov at the inauguration of Jan 20, ${e + 1}, after the ${e} election (NARA)` : null, party, party_name: NAME[party], party_from: from });
    });
    presidents.at(-1).party_from = terms.at(-1).party_from;
  });
  const startOf = (c) => (c === 73 ? '1933-03-04' : `${1935 + 2 * (c - 74)}-01-03`);
  const LAST = 122; // its two years reach past the made-up data
  const sideOf = (c) => (c >= 97 && c <= 99) || (c >= 104 && c <= 109) || (c >= 114 && c <= 116) ? 'R' : 'D';
  const senate = [];
  for (let c = 73; c <= LAST; c++) {
    const special = { 107: [['2001-01-03', 'D', '1st session (1/3/2001-1/20/2001) ¹'], ['2001-01-20', 'R', '1st session (1/20/2001-6/6/2001) ²'], ['2001-06-06', 'D', '1st session (6/6/2001-12/20/2001) ³']], 117: [['2021-01-03', 'R', '1st session (1/3/2021-1/20/2021) ¹'], ['2021-01-20', 'D', '1st session (1/20/2021-1/3/2022) ²']] }[c] ?? [[startOf(c), sideOf(c), `1st session (made up, ${c})`]];
    for (const [start, party, row] of special) senate.push({ congress: c, start, end: null, party, party_name: NAME[party], rows: [row, `2nd session (made up, ${c})`], notes: [`1. A made-up footnote of the ${c}th.`], url: url.senate_party_division, raw_path: raw('senate_party_division'), sha256: 'd' });
  }
  senate.forEach((x, i) => { x.end = senate[i + 1]?.start ?? null; });
  const house = [];
  for (let c = 73; c <= LAST; c++) {
    const party = c === 90 ? null : sideOf(c), seats = party === 'D' ? { total: 435, D: 250, R: 180, other: 5 } : party === 'R' ? { total: 435, D: 200, R: 230, other: 5 } : { total: 435, D: 210, R: 210, other: 15 };
    house.push({ congress: c, start: startOf(c), end: startOf(c + 1), party, party_name: party ? NAME[party] : null, seats, row: `${c}th (made up) | 435 | ${seats.D} | ${seats.R} | ${seats.other}`, footnotes: [], url: url.house_party_divisions, raw_path: raw('house_party_divisions'), sha256: 'e', calc: 'Majority worked out by OpenGov from the seats as first elected' });
  }
  const sources = Object.fromEntries(Object.entries(url).map(([k, u]) => [k, { title: `Made-up ${k}`, publisher: `Made-up publisher of ${k}`, url: u, raw_path: raw(k), sha256: 'f', retrieved: '2031-01-01T00:00:00Z' }]));
  sources.nara_electoral = { title: 'Made-up Electoral College Results', publisher: 'Made-up archives', url: 'https://example.invalid/electoral-college', years: {} };
  return { schema: 1, data_changed_at: '2031-01-01T00:00:00Z', from: '1933-03-04', through: '2031-01-01', presidents, terms, senate, house, sources };
})();
const govModel = (state, extra = {}) => modelOf({ gov: '1', ...state }, { T: MT, ...extra });
const govDay = (iso) => dayOf(iso);
/** The entry of a row of terms.json in force on a day (each runs to the next one's start), or null. */
const entryOn = (list, iso) => list.find((x) => x.start <= iso && (!x.end || iso < x.end)) ?? null;

/** What is wrong with the ribbons of a model drawn: a gap or an overlap in a row, a segment outside the frame, past the day the data last changed or over CBO's band, a segment of 10 pixels or more without its letter, a fill that does not follow the party, or words that overlap. */
function ribbonProblems(m, g, where, changed) {
  const out = [], gov = m.gov, f = g.panels[0].frame;
  if (!gov?.drawn) return [`${where}: no ribbons`];
  if (!g.gov) return [`${where}: the ribbons have no place`];
  const end = Math.min(changed, m.band ? m.band.x : Infinity);
  for (const row of gov.rows) {
    row.segs.forEach((sg, i) => {
      if (!(sg.x1 > sg.x0)) out.push(`${where}: ${sg.key} is empty`);
      if (i && row.segs[i - 1].x1 !== sg.x0) out.push(`${where}: ${row.key} has a gap or an overlap before ${sg.key}`);
      if (sg.x0 < m.domain[0] - 1e-9 || sg.x1 > m.domain[1] + 1e-9) out.push(`${where}: ${sg.key} runs outside the chart's days`);
      if (sg.x1 > end + 1e-9) out.push(`${where}: ${sg.key} runs past ${m.band ? "CBO's band or " : ''}the day the data last changed`);
      if (sg.x0 < gov.from) out.push(`${where}: ${sg.key} starts before the file's first day`);
      if (sg.fill !== (sg.party === 'D' ? 'solid' : sg.party === 'R' ? 'hatch' : 'none')) out.push(`${where}: ${sg.key} filled ${sg.fill}`);
      if (sg.letter !== (sg.party ?? '–')) out.push(`${where}: ${sg.key} lettered ${sg.letter}`);
    });
  }
  for (const row of g.gov.rows) {
    if (row.y < 0 || row.y + row.height > f.top - 0.01) out.push(`${where}: the ${row.key} row is not over the first panel`);
    for (const sg of row.segs) {
      if (sg.x < f.left - 0.01 || sg.x + sg.width > f.right + 0.01) out.push(`${where}: ${sg.key} is outside the frame (${sg.x.toFixed(1)}–${(sg.x + sg.width).toFixed(1)})`);
      if (sg.width >= 10 && !(sg.words === sg.letter || sg.words.endsWith(` · ${sg.letter}`))) out.push(`${where}: ${sg.key}, ${sg.width.toFixed(1)} pixels wide, says “${sg.words}”`);
      if (sg.width < 10 && sg.words) out.push(`${where}: ${sg.key}, ${sg.width.toFixed(1)} pixels wide, has words`);
      if (sg.words && textWidth(sg.words, g.gov.size) > sg.width + 0.01) out.push(`${where}: “${sg.words}” is wider than ${sg.key}`);
    }
  }
  return [...out, ...problemsOf(g, where)];
}

test('who held office (spec §4.4): with gov=1, three rows over the first panel, a segment a term, Senate majority period and Congress, each row contiguous with no overlap, inside the frame, from the file\'s first day to the day the data last changed at most and never over CBO\'s band; the 107th and 117th Senates as the file gives them; every segment of 10 pixels or more carries its party letter ("Obama · D" where it fits), D solid, R hatched, none unfilled; no line through the panels; words never overlap', () => {
  const changed = Date.parse(catalog.data_changed_at) / 864e5, problems = [];
  for (const state of [{ s: ['fy.flow'] }, { s: ['fy.flow'], cbo: '0' }, { s: ['fy.stock', 'month.rate'] }, { s: ['month.cross', 'quarter.flow', 'daily.yield'] }, { s: ['fy.flow'], from: '2000', to: '2003' }, { s: ['fy.flow'], from: '1974', to: '1976' }, { s: ['week.stock'], from: '2021-01-01', to: '2021-02-15' }, { s: ['fy.flow'], show: 'share', log: '1' }]) {
    const m = govModel(state);
    for (const width of WIDTHS) { const sz = chartSize(width, 900, m), g = chartGeometry(m, sz.width, sz.height); problems.push(...ribbonProblems(m, g, `${JSON.stringify(state)} at ${width}`, changed)); }
  }
  assert.deepEqual(problems.slice(0, 12), []);
  // CBO's band, when drawn, is where the ribbons stop; without it, the day the data last changed or the chart's end.
  const withBand = govModel({ s: ['fy.flow'] }), without = govModel({ s: ['fy.flow'], cbo: '0' });
  assert.ok(withBand.band && withBand.gov.r1 === withBand.band.x, 'the ribbons do not stop at CBO\'s band');
  assert.equal(without.band, null);
  assert.equal(without.gov.r1, Math.min(without.domain[1], changed));
  // Data that runs past the day the catalog says it last changed: the ribbons stop at that moment.
  const early = `${AFTER - 1}-06-01T12:00:00Z`, cut = chartsModel({ catalog: { ...catalog, data_changed_at: early }, state: { s: ['fy.flow', 'daily.yield'], cbo: '0', gov: '1' }, files: filesFor({ s: ['fy.flow', 'daily.yield'] }), index: INDEX, P, Pr: PR, T: MT });
  assert.ok(cut.domain[1] > Date.parse(early) / 864e5);
  assert.equal(cut.gov.r1, Date.parse(early) / 864e5);
  for (const width of [390, 1440]) { const sz = chartSize(width, 900, cut); assert.deepEqual(ribbonProblems(cut, chartGeometry(cut, sz.width, sz.height), `cut at ${width}`, Date.parse(early) / 864e5), []); }
  // The rows: the President's terms, the Senate's majority periods and the House's Congresses, each as the file gives them.
  const all = govModel({ s: ['fy.flow'], cbo: '0' }), [pr, se, ho] = all.gov.rows;
  assert.deepEqual(all.gov.rows.map((r) => [r.key, r.name, r.short]), [['president', 'President', 'Pres.'], ['senate', 'Senate', 'Sen.'], ['house', 'House', 'House']]);
  const inSpan = (list) => list.filter((x) => govDay(x.start) < all.gov.r1 && (!x.end || govDay(x.end) > all.gov.r0));
  assert.deepEqual(pr.segs.map((x) => [x.key, x.party, x.start, x.end]), inSpan(MT.terms).map((t) => [t.id, t.party, govDay(t.start), t.end ? govDay(t.end) : Infinity]));
  assert.deepEqual(ho.segs.map((x) => [x.item.congress, x.party]), inSpan(MT.house).map((x) => [x.congress, x.party]));
  for (const c of [107, 117]) assert.deepEqual(se.segs.filter((x) => x.item.congress === c).map((x) => [x.party, x.start, x.end]), MT.senate.filter((x) => x.congress === c).map((x) => [x.party, govDay(x.start), govDay(x.end)]), `the ${c}th Senate`);
  // Zoomed into the 107th Senate: its three periods, D, R and D, each lettered.
  const s107 = govModel({ s: ['fy.stock'], from: '2000-10', to: '2002-12' }), sz = chartSize(1440, 900, s107), g107 = chartGeometry(s107, sz.width, sz.height);
  assert.deepEqual(g107.gov.rows[1].segs.filter((x) => x.item.congress === 107).map((x) => [x.party, x.words]), [['D', 'D'], ['R', 'R'], ['D', 'D']]);
  // Words by width: "Obama · D" where it fits, the letter from 10 pixels, nothing below; the Senate and the House a letter.
  const seg = pr.segs.find((x) => x.president.id === 'nixon');
  assert.deepEqual([segWords(seg, 200), segWords(seg, 20), segWords(seg, 10), segWords(seg, 9.9)], ['Nixon · R', 'R', 'R', '']);
  assert.deepEqual([segWords(se.segs[0], 200), segWords(ho.segs.find((x) => x.party === null), 200)], [se.segs[0].party, '–']);
  // The fill follows the party, never a colour: D solid, R hatched, a House with no majority unfilled.
  assert.deepEqual([...new Set(all.gov.rows.flatMap((r) => r.segs.map((x) => `${x.party}:${x.fill}`)))].sort(), ['D:solid', 'R:hatch', 'null:none']);
  for (const r of all.gov.rows) for (const x of r.segs) assert.ok(!('color' in x), `${x.key} has a colour`);
  // No line through the panels: the lines, seams and band drawn are those of the chart without the ribbons; only the rows over the first panel are added.
  for (const state of [{ s: ['fy.flow', 'month.rate'] }, { s: ['fy.stock'], from: '1990', to: '2010' }]) {
    for (const width of [390, 1440]) {
      const on = govModel(state), off = modelOf(state), a = chartSize(width, 900, on), b = chartSize(width, 900, off);
      const ga = chartGeometry(on, a.width, a.height), gb = chartGeometry(off, b.width, b.height);
      const shape = (g) => g.panels.map((pn) => [pn.lines.map((l) => [l.id, Boolean(l.dashed), Boolean(l.dot)]), pn.seams.length, Boolean(pn.band), pn.label.lines.map((l) => l.text)]);
      assert.deepEqual(shape(ga), shape(gb), `${JSON.stringify(state)} at ${width}`);
      assert.equal(ga.panels[0].frame.top - gb.panels[0].frame.top, ribbonBlock(width < 760), `${JSON.stringify(state)} at ${width}: the rows take other than their own room`);
      assert.equal(gb.gov, null);
    }
  }
  // The rows' names in the left margin, shorter on a phone; the margin fits them.
  for (const width of [390, 1440]) {
    const m = govModel({ s: ['fy.flow'] }), size = chartSize(width, 900, m), g = chartGeometry(m, size.width, size.height);
    const names = g.texts.filter((t) => t.anchor === 'end' && t.size === g.gov.size).map((t) => t.text);
    assert.deepEqual(names, width < 760 ? ['Pres.', 'Sen.', 'House'] : ['President', 'Senate', 'House'], `at ${width}`);
    assert.ok(g.left >= Math.max(...names.map((n) => textWidth(n, g.gov.size))) + 10 - 1e-9);
  }
  // Off, or with no file: nothing, and the chart as before.
  assert.equal(modelOf({ s: ['fy.flow'] }, { T: MT }).gov, null);
  assert.equal(govModel({ s: ['fy.flow'] }, { T: null }).gov, null);
  const said = (m) => m.tags.map((t) => [t.rule, t.words, bodyText(t.body)]);
  assert.deepEqual(said(govModel({ s: ['fy.flow'] }, { T: null })), said(modelOf({ s: ['fy.flow'] })));
});

test('who held office, pop-ups and the keyboard (spec §4.4): a term\'s pop-up gives the House Historian\'s rows and the party row (NARA\'s election, or the Senate\'s page of the Vice Presidents by succession) as printed, each with its saved file and request, and where OpenGov split the presidency; a Senate period each interval row and footnote; a House the row as printed and the majority OpenGov worked out; the tooltip, the slider and the values pinned give the three rows', () => {
  const m = govModel({ s: ['fy.flow'], cbo: '0' }), gov = m.gov, str = (parts) => words(parts);
  const hrefs = (parts) => parts.flatMap((x) => (typeof x === 'string' ? [] : [x, ...x.children]).filter((c) => c?.tag === 'a').map((a) => a.attrs.href));
  for (const seg of gov.rows[0].segs) {
    const sh = officeSheet(gov, seg), t = seg.item, p = MT.presidents.find((x) => x.id === t.president), text = `${sh.label} ${sh.amountText} ${sh.chips.join(' ')} ${sh.desc} ${str(sh.src)}`;
    assert.equal(sh.amountText, `${p.name} (${t.party})`, t.id);
    for (const row of p.dates.rows) assert.ok(text.includes(`“${row}”`), `${t.id}: ${row}`);
    assert.ok(text.includes(`“${t.party_from.row}”`), `${t.id}: its party row`);
    assert.ok(text.includes(`GET ${p.dates.url}`) && text.includes(`GET ${t.party_from.url}`), `${t.id}: a request`);
    assert.ok(sh.src.flatMap((x) => x.children).filter((c) => c?.tag === 'a').map((a) => a.attrs.href).includes(t.party_from.raw_path), `${t.id}: the party's saved file`);
    assert.ok(hrefs(sh.src).includes(p.dates.raw_path), `${t.id}: the saved file`);
    assert.ok(text.includes(t.party_from.source === 'nara_electoral' ? MT.sources.nara_electoral.title : MT.sources.senate_vice_presidents.title), `${t.id}: which page its party is from`);
    assert.equal(t.by === 'succession', t.party_from.source === 'senate_vice_presidents');
    assert.equal(text.includes('Term split by OpenGov'), Boolean(t.split), `${t.id}: the split`);
    if (t.split) assert.ok(text.includes(t.split), t.id);
    if (p.dates.footnote) assert.ok(text.includes(`“${p.dates.footnote}”`), `${t.id}: the footnote`);
  }
  for (const seg of gov.rows[1].segs) {
    const sh = officeSheet(gov, seg), text = `${sh.amountText} ${sh.chips.join(' ')} ${sh.desc} ${str(sh.src)}`;
    for (const r of [...seg.item.rows, ...seg.item.notes]) assert.ok(text.includes(`“${r}”`), `${seg.key}: ${r}`);
    assert.ok(text.includes(`GET ${seg.item.url}`) && hrefs(sh.src).includes(seg.item.raw_path), seg.key);
    assert.equal(sh.amountText, `${seg.item.party_name} majority`);
  }
  for (const seg of gov.rows[2].segs) {
    const sh = officeSheet(gov, seg), text = `${sh.amountText} ${sh.chips.join(' ')} ${sh.desc} ${str(sh.src)}`;
    assert.ok(text.includes(`“${seg.item.row}”`) && text.includes(`GET ${seg.item.url}`) && hrefs(sh.src).includes(seg.item.raw_path), seg.key);
    assert.ok(text.includes('Majority worked out by OpenGov from the seats as first elected (House Historian)'), seg.key);
    assert.ok(sh.chips.includes('Calculated by OpenGov'), seg.key);
    assert.equal(sh.amountText, seg.item.party ? `${seg.item.party_name} majority` : 'No party with more than half the seats', seg.key);
  }
  // The tooltip, the slider and the values pinned at a moment: the three rows, each worked out here from the file.
  for (const iso of ['1974-08-08', '1974-08-09', '2001-02-01', '2001-07-01', '2021-01-10', '2021-02-01', '1968-03-01']) {
    const at = govDay(iso), t = entryOn(MT.terms, iso), p = MT.presidents.find((x) => x.id === t.president), s = entryOn(MT.senate, iso), hs = entryOn(MT.house, iso);
    assert.equal(officeWords(gov, at), `President ${p.short} (${t.party}), Senate ${s.party}, House ${hs.party ?? 'none'}`, iso);
    const tip = officeTip(gov, at, 'senate');
    assert.deepEqual(tip.map((l) => [l.row, l.near]), [['president', false], ['senate', true], ['house', false]], iso);
    assert.equal(tip[0].text, `President: ${p.name} (${t.party}) · ${day(t.start, true)} – ${day(t.end, true)}`, iso);
    assert.equal(tip[1].text, `Senate: ${s.party_name} majority · ${day(s.start, true)} – ${day(s.end, true)}`, iso);
    const nth = (c) => `${c}${[11, 12, 13].includes(c % 100) ? 'th' : ['th', 'st', 'nd', 'rd'][c % 10] ?? 'th'}`;
    assert.equal(tip[2].text, `House: ${hs.party ? `${hs.party_name} majority` : 'No party with more than half the seats'} · ${nth(hs.congress)} Congress`, iso);
    const rows = officeRows(gov, at);
    assert.deepEqual(rows.map((r) => [r.name, r.parts.map((x) => x.text)]), [['President', [`${p.name} (${t.party})`]], ['Senate', [`${s.party_name} majority`]], ['House', [hs.party ? `${hs.party_name} majority` : 'No party with more than half the seats']]], iso);
    assert.deepEqual(rows.map((r) => r.parts.map((x) => x.seg.item)), [[t], [s], [hs]], iso);
  }
  // The values pinned are of a period, or of a day: who held office is read over those days (momentOf), every holder
  // during a period, in order, so a fiscal year's value is never set beside one Congress where it ran under two.
  const flow = govModel({ s: ['fy.flow'], cbo: '0' }), stock = govModel({ s: ['fy.stock'], cbo: '0' });
  for (const fy of [1975, 2001, 2019, 2025]) {
    const pt = flow.series[0].points.find((x) => x.period === `FY${fy}`), b = periodBounds(`FY${fy}`), span = momentOf(flow, pt.place.x);
    assert.deepEqual(span, [dayOf(b.start), dayOf(b.end) + 1], `FY${fy}`);
    const over = (list) => list.filter((x) => x.start <= b.end && (!x.end || x.end > b.start));
    const rows = officeRows(flow.gov, span);
    assert.deepEqual(rows.map((r) => r.parts.map((x) => x.seg.item)), [over(MT.terms), over(MT.senate), over(MT.house)], `FY${fy}`);
    const once = (ws) => ws.filter((w, i) => i === 0 || w !== ws[i - 1]).join(' then ');
    assert.equal(officeWords(flow.gov, span), `President ${once(over(MT.terms).map((t) => `${MT.presidents.find((x) => x.id === t.president).short} (${t.party})`))}, Senate ${once(over(MT.senate).map((x) => x.party))}, House ${once(over(MT.house).map((x) => x.party ?? 'none'))}`, `FY${fy}`);
  }
  assert.ok(officeRows(flow.gov, momentOf(flow, flow.series[0].points.find((x) => x.period === 'FY2025').place.x))[0].parts.length === 2, 'FY2025 ran under two presidents');
  // A balance dated a day: the holders of that day.
  const yearEnd = stock.series[0].points.find((x) => x.period === '2018-09-30');
  assert.deepEqual(momentOf(stock, yearEnd.place.x), [yearEnd.place.x, yearEnd.place.x]);
  assert.deepEqual(officeRows(stock.gov, momentOf(stock, yearEnd.place.x + 100)).map((r) => r.parts.map((x) => x.seg.item)), [[entryOn(MT.terms, '2018-09-30')], [entryOn(MT.senate, '2018-09-30')], [entryOn(MT.house, '2018-09-30')]]);
  // No point there: the moment itself.
  assert.deepEqual(momentOf(flow, dayOf('1900-01-01')), [dayOf('1900-01-01'), dayOf('1900-01-01')]);
  // A term still running: "since"; outside the ribbons, nothing.
  const run = govModel({ s: ['fy.flow'] }), last = run.gov.rows[0].segs.at(-1);
  assert.match(segLine(last), /· since [A-Z][a-z]{2} \d+, \d{4}$/);
  assert.equal(officeWords(run.gov, govDay('1930-01-01')), null);
  assert.deepEqual(officeRows(run.gov, run.gov.r1 + 400), []);
});

test('who held office, tags (spec §4.4): not who caused the change (rule office), with the number of terms where three or fewer are in view; while a fiscal-year series is drawn, the first fiscal year of each term began under the predecessor (rule timing), worked out per term with periodBounds, so FY1975 began on 1 July 1974 under Nixon; nothing before 1933 (rule absent) where the chart starts earlier; each keeps its rule and no sentence runs past 25 words', () => {
  const m = govModel({ s: ['fy.flow'] }), office = m.tags.find((t) => t.rule === 'office'), timing = m.tags.find((t) => t.rule === 'timing');
  assert.deepEqual([office?.words, timing?.words], ['Who held office, not who caused the change', 'First fiscal year of each term began under the predecessor']);
  assert.ok(bodyText(office.body).startsWith('Congress writes tax and spending laws, and most spending follows laws already in place, such as Social Security, Medicare and interest. The economy, the Federal Reserve and wars move these lines too.'));
  assert.match(bodyText(office.body), /The ribbons stop where CBO's projection starts/);
  assert.doesNotMatch(bodyText(govModel({ s: ['fy.flow'], cbo: '0' }).tags.find((t) => t.rule === 'office').body), /CBO/);
  // The order under the chart (W9): who held office, the timing, then the rest.
  assert.deepEqual(m.tags.slice(0, 2).map((t) => t.rule), ['office', 'timing']);
  // FY1975 began in July 1974, under Nixon: a fiscal year before 1977 runs July to June.
  const note = bodyText(timing.body);
  assert.ok(note.includes('FY1975 began on 1 July 1974, under Nixon; Ford took office on 9 August 1974.'), note);
  assert.doesNotMatch(note, /October 1974/);
  // Each term drawn whose first fiscal year is in view has its sentence, worked out here from periodBounds.
  for (const seg of m.gov.rows[0].segs) {
    const t = seg.item, y = Number(t.start.slice(0, 4)), fy = [y, y + 1].find((x) => periodBounds(`FY${x}`).start <= t.start && t.start <= periodBounds(`FY${x}`).end);
    const start = periodBounds(`FY${fy}`).start, before = entryOn(MT.terms, start);
    if (dayOf(periodBounds(`FY${fy}`).end) < m.domain[0]) { assert.doesNotMatch(note, new RegExp(`FY${fy} began`), t.id); continue; }
    const who = MT.presidents.find((x) => x.id === t.president).short;
    const want = !before ? `before ${who} took office` : before.president === t.president ? `in ${who}'s term before the one that began on` : `under ${MT.presidents.find((x) => x.id === before.president).short}; ${who} took office on`;
    assert.ok(note.includes(`FY${fy} began on ${Number(start.slice(8))} ${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][Number(start.slice(5, 7)) - 1]} ${start.slice(0, 4)}, ${want}`), `${t.id}: ${want}`);
  }
  // From 1977, October: the first made-up term of the fiscal years from October.
  assert.ok(note.includes('FY1977 began on 1 October 1976, under Ford; Ames took office on 20 January 1977.'));
  // Only while a fiscal-year series is drawn.
  assert.equal(govModel({ s: ['month.rate'] }).tags.some((t) => t.rule === 'timing'), false);
  assert.equal(govModel({ s: ['month.rate', 'fy.stock'] }).tags.some((t) => t.rule === 'timing'), true);
  // Three terms or fewer in view: how many.
  const few = govModel({ s: ['fy.flow'], from: '2001', to: '2004' }), n = few.gov.rows[0].segs.length;
  assert.ok(n <= 3);
  assert.ok(bodyText(few.tags.find((t) => t.rule === 'office').body).endsWith(`${n} term${n === 1 ? '' : 's'} in view.`));
  assert.doesNotMatch(bodyText(office.body), /terms? in view/);
  // A chart that starts before 1933: nothing of who held office before is drawn, and a tag says so.
  const old = { ...DEFS.get('year.count'), first: '1900', parts: [{ from: '1900', to: String(AFTER), file: 'old.json' }] };
  const oldFile = file('year.count', 'year', range(1900, AFTER).map((y, i) => [String(y), 76e6 + i * 2e6]));
  const early = chartsModel({ catalog: { ...catalog, series: [old] }, state: { s: ['year.count'], gov: '1' }, files: new Map([['year.count', { data: oldFile }]]), index: INDEX, P, Pr: PR, T: MT });
  const absent = early.tags.find((t) => t.rule === 'absent' && /before/.test(t.words));
  assert.equal(absent?.words, 'Presidents and Congress before 1933 not drawn');
  assert.equal(bodyText(absent.body), 'Who held office is drawn from 4 March 1933, when Franklin D. Roosevelt took office. The chart starts earlier.');
  assert.ok(early.gov.rows.every((r) => r.segs[0].x0 === dayOf('1933-03-04')));
  assert.equal(m.tags.some((t) => /before 1933/.test(t.words)), false);
  // A file that could not be loaded: not drawn, and said.
  const failed = govModel({ s: ['fy.flow'] }, { T: null, termsFailed: true });
  assert.deepEqual(failed.tags.filter((t) => /office/i.test(t.words)).map((t) => [t.rule, t.words]), [['absent', 'Who held office not drawn']]);
  // Every tag keeps its rule, and no sentence of the notes of who held office runs past 25 words.
  for (const t of [...m.tags, ...few.tags, ...early.tags, ...failed.tags]) { assert.equal(checkTag(t), '', t.words); if (['office', 'timing'].includes(t.rule) || /office|before 1933/.test(t.words)) assert.deepEqual(overlong(bodyText(t.body)), [], t.words); }
  // Year by year draws no ribbons, whatever gov says.
  assert.equal(yearsModel({ catalog: SC.catalog, state: { by: 'year', s: ['month.pos'], gov: '1' }, files: sumFiles({ s: ['month.pos'] }) }).gov, undefined);
});

test('who held office on the real terms.json: the default chart, a monthly series and one that starts before 1933, at 390 and 1440 pixels: each row contiguous, inside the frame, never past the day the data last changed or over CBO\'s band, every segment of 10 pixels or more lettered, no words overlapping; the 107th and 117th Senates as the file gives them; the timing note for FY1975 names the president in office on 1 July 1974; the tags keep their rules', (t) => {
  if (!REAL || !realIndex?.files?.terms) return t.skip('there is no terms export');
  const RT = realFile('terms'), [P1, Pr1] = [realFile('perspective'), realFile('projections')], changed = Date.parse(REAL.data_changed_at) / 864e5;
  const drawn = (ids, state = {}) => chartsModel({ catalog: REAL, state: { s: ids, gov: '1', ...state }, files: new Map(ids.map((id) => [id, { data: joinParts(REAL.series.find((d) => d.id === id).parts.map((p) => real(p.file))) }])), index: realIndex, P: P1, Pr: Pr1, T: RT });
  const first = defaultChart(REAL), monthly = REAL.series.find((d) => d.frequency === 'month' && !d.crosses_zero), early = REAL.series.find((d) => d.first < RT.from);
  const problems = [];
  for (const ids of [first?.s, monthly ? [monthly.id] : null, early ? [early.id] : null].filter(Boolean)) {
    const m = drawn(ids);
    for (const width of [390, 1440]) { const sz = chartSize(width, 900, m), g = chartGeometry(m, sz.width, sz.height); problems.push(...ribbonProblems(m, g, `${ids} at ${width}`, changed)); }
    // Every tag keeps its rule; those of who held office have no sentence past 25 words.
    for (const tag of m.tags) { if (checkTag(tag)) problems.push(`${ids}: ${checkTag(tag)}`); if (['office', 'timing'].includes(tag.rule) || /before \d{4} not drawn/.test(tag.words)) for (const long of overlong(bodyText(tag.body))) problems.push(`${ids}: “${tag.words}” has a sentence past 25 words: “${long}”`); }
    if (!m.tags.some((x) => x.rule === 'office')) problems.push(`${ids}: no office tag`);
    if (ids === early?.id || (early && ids[0] === early.id)) { if (!m.tags.some((x) => x.words === `Presidents and Congress before ${RT.from.slice(0, 4)} not drawn`)) problems.push(`${ids}: no tag for the years before ${RT.from}`); }
  }
  assert.deepEqual(problems.slice(0, 12), []);
  // The Senates of 2001 and 2021 as the file gives them, period by period.
  const fiscal = REAL.series.find((d) => d.frequency === 'fiscal_year' && d.first <= 'FY1975' && d.kind === 'flow');
  const m = drawn([fiscal.id], { cbo: '0' });
  for (const c of [107, 117]) {
    const want = RT.senate.filter((x) => x.congress === c);
    if (!want.length) continue;
    assert.deepEqual(m.gov.rows[1].segs.filter((x) => x.item.congress === c).map((x) => [x.party, x.start, x.end]), want.map((x) => [x.party, dayOf(x.start), x.end ? dayOf(x.end) : Infinity]), `the ${c}th Senate`);
  }
  // FY1975 began on 1 July 1974: the term that began in it, and who was in office that day, from the file.
  const began = RT.terms.find((x) => x.start > '1974-07-01' && x.start <= '1975-06-30'), before = entryOn(RT.terms, '1974-07-01');
  if (began && before && began.president !== before.president) {
    const note = bodyText(m.tags.find((x) => x.rule === 'timing').body), short = (id) => RT.presidents.find((x) => x.id === id).short;
    assert.ok(note.includes(`FY1975 began on 1 July 1974, under ${short(before.president)}; ${short(began.president)} took office on`), note);
    assert.doesNotMatch(note, /FY1975 began on 1 October/);
  }
});

// ---- Package S8: By president (spec §4.5) ---------------------------------------------------------------------------------
// 12-month totals' made-up catalog, with `views.president` on a monthly count of jobs from 1939 (month.jobs: a month never
// published inside a term, and one that is a term's base), the monthly index and stock (pct), the monthly rate (points) and
// the quarterly flow (pct, by quarter); and the made-up terms file of who held office (MT).

const P_VIEWS = { 'month.jobs': 'pct', 'month.index': 'pct', 'month.stock': 'pct', 'month.rate': 'points', 'quarter.flow': 'pct' };
const GAP_MONTH = '2025-10', GAP_BASE = '2008-12'; // month.jobs prints no value for these: the second is the month before a term
const PC = (() => {
  const files = new Map(SC.files);
  const ms = months(1939, 1, 12 * (AFTER - 1939) + 11);
  const jobs = file('month.jobs', 'month', ms.map((m, i) => (m === GAP_MONTH || m === GAP_BASE ? [m, null, null] : [m, Math.round(wave(i, 3e7, 4e5) + i * 1.5e5) * 1000, String(Math.round(wave(i, 3e7, 4e5) + i * 1.5e5))])), { sources: [src({ publisher: 'Made-up Bureau', title: 'Made-up jobs table', published_as: 'thousands of persons', scale: 1000, request: { method: 'POST', url: 'https://example.invalid/jobs', body: { series: ['JOBS'] } } })] });
  files.set('charts/series/month.jobs.json', jobs);
  const d = def('month.jobs', { title: 'Jobs (made up)', short: 'Jobs', publisher_short: 'BLS', kind: 'count', axis: 'persons:sa', unit: { key: 'persons', label: 'Jobs', published_as: 'thousands of persons', scale: 1000, base: null, adjustment: 'seasonally adjusted', decimals: 0 } });
  Object.assign(d, { parts: [{ from: ms[0], to: ms.at(-1), file: 'charts/series/month.jobs.json' }], first: ms[0], last: ms.at(-1), count: ms.length });
  const why = 'a fiscal year\'s value is no level to change from, and a term\'s first fiscal year was budgeted under the one before';
  const series = [...SC.catalog.series, { ...d, views: { years: null, sum12: false, log: true, why: {} } }].map((x) => ({ ...x, views: { ...x.views, president: P_VIEWS[x.id] ? { measure: P_VIEWS[x.id] } : null, why: { ...x.views.why, ...(P_VIEWS[x.id] ? {} : { president: why }) } } }));
  return { catalog: { ...SC.catalog, series }, files };
})();
const PDEFS = new Map(PC.catalog.series.map((d) => [d.id, d]));
const presOf = (state, extra = {}) => { const st = { by: 'president', ...state }, sel = selectionOf(st, PC.catalog); return presidentModel({ catalog: PC.catalog, state: st, files: new Map(sel.chosen.map((c) => [c.id, { data: joinParts(partsFor(c.def).map((p) => PC.files.get(p.file))) }])), T: MT, ...extra }); };
const pFile = (id) => joinParts(PDEFS.get(id).parts.map((p) => PC.files.get(p.file)));
/** The month before the one a term began in, or the quarter before its quarter, worked out here. */
const baseHere = (start, quarterly) => { const [y, m] = start.split('-').map(Number); if (quarterly) { const t = y * 4 + Math.ceil(m / 3) - 2; return `${Math.floor(t / 4)}-Q${(t % 4) + 1}`; } const t = y * 12 + m - 2; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };
/** The period n months (or quarters) after a base, worked out here. */
const afterHere = (base, n, quarterly) => { if (quarterly) { const t = Number(base.slice(0, 4)) * 4 + Number(base.slice(6)) - 1 + n; return `${Math.floor(t / 4)}-Q${(t % 4) + 1}`; } const t = Number(base.slice(0, 4)) * 12 + Number(base.slice(5)) - 1 + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };
/** The terms of a terms file whose base a series' file publishes, newest first. */
const termsWithBase = (T, d, quarterly) => T.terms.filter((t) => { const k = d.periods.indexOf(baseHere(t.start, quarterly)); return k >= 0 && d.values[k] !== null; }).sort((a, b) => (a.start < b.start ? 1 : -1));
const chipOf = (T, t) => `${T.presidents.find((p) => p.id === t.president).short} ${t.start.slice(0, 4)} · ${t.party ?? T.presidents.find((p) => p.id === t.president).party}`;

test('By president, the base (spec §4.5): the last full month before a term began, or the last full quarter for a quarterly series', () => {
  for (const [start, month, quarter] of [['2025-01-20', '2024-12', '2024-Q4'], ['1945-04-12', '1945-03', '1945-Q1'], ['1963-11-22', '1963-10', '1963-Q3'], ['1974-08-09', '1974-07', '1974-Q2'], ['1933-03-04', '1933-02', '1932-Q4'], ['2001-01-01', '2000-12', '2000-Q4'], ['1969-10-01', '1969-09', '1969-Q3']]) {
    assert.deepEqual([baseOf(start), baseOf({ start }, 'month'), baseOf(start, 'quarter')], [month, month, quarter], start);
  }
  // Every term of the made-up file: a 20 January start is December's.
  for (const t of MT.terms.filter((x) => x.start.endsWith('-01-20'))) assert.equal(baseOf(t), `${Number(t.start.slice(0, 4)) - 1}-12`, t.id);
});

test('By president (spec §4.5): a line a term whose base the series published, each 0 at x = 0 (the base); point n the base plus n months (n quarters), kept while its period ends by the term\'s end; the term in office to the newest period; a term with no base in the data left out; jobs and an index as % change, a rate in percentage points, to its decimals', () => {
  for (const [id, quarterly, measure] of [['month.jobs', false, 'pct'], ['month.index', false, 'pct'], ['month.rate', false, 'points'], ['quarter.flow', true, 'pct']]) {
    const m = presOf({ s: [id] }), s = m.series[0], d = pFile(id), at = new Map(d.periods.map((p, k) => [p, k])), step = quarterly ? 3 : 1;
    assert.deepEqual([m.view, m.t, m.x.kind, m.x.step, m.domain[0], s.unit.key], ['president', 'president', 'term_month', step, 0, measure === 'pct' ? 'pct_change' : 'pp_change'], id);
    const what = quarterly ? 'quarter' : 'month';
    assert.equal(s.unit.label, `${PDEFS.get(id).short} · ${measure === 'pct' ? '%' : 'percentage points'}${measure === 'pct' ? ' change' : ''} since the ${what} before each term${PDEFS.get(id).unit.adjustment ? ` · ${PDEFS.get(id).unit.adjustment}` : ''}`, id);
    const want = termsWithBase(MT, d, quarterly);
    assert.deepEqual(s.lines.map((l) => l.key).sort(), want.map((t) => t.id).sort(), `${id}: the terms drawn`);
    assert.ok(want.length < MT.terms.length, `${id}: every made-up term has a base, so none is left out`);
    for (const l of s.lines) {
      const t = l.term, base = baseHere(t.start, quarterly), bv = d.values[at.get(base)];
      assert.deepEqual([l.start, l.base.period], [{ x: 0, value: 0 }, base], l.key);
      // Every point: n periods after the base, at x = n months (3n for quarters), its change worked out here.
      l.points.forEach((p, i) => {
        const period = afterHere(base, i + 1, quarterly), k = at.get(period), raw = k === undefined ? null : d.values[k];
        assert.deepEqual([p.period, p.n, p.place.x], [period, i + 1, (i + 1) * step], `${l.key} ${i}`);
        const want = raw === null ? null : measure === 'pct' ? (raw / bv - 1) * 100 : Number((raw - bv).toFixed(1));
        if (want === null) assert.deepEqual([p.value, p.reason], [null, 'never'], `${l.key} ${period}`);
        else assert.ok(Math.abs(p.value - want) < 1e-9, `${l.key} ${period}: ${p.value} for ${want}`);
      });
      // Kept while its period ends by the term's end; the term in office runs to the newest period.
      const last = l.points.at(-1)?.period, next = afterHere(base, l.points.length + 1, quarterly);
      if (t.end) {
        if (last) assert.ok(routeBounds(last).end <= t.end, `${l.key}: ${last} ends after ${t.end}`);
        assert.ok(routeBounds(next).end > t.end || next > d.periods.at(-1), `${l.key}: ${next} is left out`);
      } else assert.equal(last, d.periods.at(-1), `${l.key} runs to the newest period`);
    }
  }
  // Terms that ended early stop at their last full month: Roosevelt's fourth in March 1945, Kennedy's in October 1963,
  // Nixon's second in July 1974; their successors' bases are those months.
  const jobs = presOf({ s: ['month.jobs'] }).series[0], line = (id) => jobs.lines.find((l) => l.key === id);
  assert.deepEqual(['roosevelt-1945', 'kennedy-1961', 'nixon-1973'].map((id) => line(id).points.at(-1).period), ['1945-03', '1963-10', '1974-07']);
  assert.deepEqual(['truman-1945', 'johnson-1963', 'ford-1974'].map((id) => line(id).base.period), ['1945-03', '1963-10', '1974-07']);
  // Before the series begins, no base: Roosevelt's first two terms; a base never published: not drawn either, and said.
  assert.ok(!line('roosevelt-1933') && !line('roosevelt-1937') && !line('eads-2009'));
  const tag = presOf({ s: ['month.jobs'] }).tags.find((x) => x.rule === 'absent');
  assert.match(tag.words, /Eads 2009 · D not drawn$/);
  assert.ok(bodyText(tag.body).includes(`Eads 2009 · D is not drawn: ${periodWords(GAP_BASE)}, the month before the term, has no published value to measure from.`), bodyText(tag.body));
  // A month never published breaks the line it is in, and the tag names it.
  assert.ok(tag.words.includes(periodWords(GAP_MONTH)), tag.words);
  assert.equal(line('gale-2025').points.find((p) => p.period === GAP_MONTH).reason, 'never');
  // No terms file: no lines.
  assert.deepEqual(presOf({ s: ['month.jobs'] }, { T: null }).series[0].lines, []);
});

test('By president, highlights (spec §4.5): the newest term and the one before pressed and labelled, the newest "{short} {year} · {P}, so far, {n} months" while in office, n from the data; the chips "{short} {year} · {P}", newest first; "Democratic terms" and "Republican terms" mark exactly that party\'s terms, labelled; up to four single terms', () => {
  const m = presOf({ s: ['month.jobs'] }), s = m.series[0], d = pFile('month.jobs'), want = termsWithBase(MT, d, false);
  assert.deepEqual(m.lines.map((l) => [l.key, l.label]), want.map((t) => [t.id, chipOf(MT, t)]));
  const [now, before] = want;
  assert.deepEqual(m.pressed, [now.id, before.id]);
  const l = (id) => s.lines.find((x) => x.key === id);
  assert.deepEqual([now, before].map((t) => [l(t.id).style, l(t.id).color, l(t.id).width, l(t.id).opacity, l(t.id).labelled]), [['current', s.color, 2.5, 1, true], ['previous', s.color, 1.75, 0.55, true]]);
  assert.ok(s.lines.filter((x) => ![now.id, before.id].includes(x.key)).every((x) => x.style === 'faint' && !x.labelled));
  // The term in office: how many months it has run in the data, from its base to the newest month published.
  const newest = d.periods.findLast((p, k) => d.values[k] !== null && p > baseHere(now.start)), n = afterHereCount(baseHere(now.start), newest);
  assert.equal(now.end, null);
  assert.equal(l(now.id).label, `${chipOf(MT, now)}, so far, ${n} months`);
  assert.equal(l(before.id).label, chipOf(MT, before));
  // A quarterly series counts quarters.
  const q = presOf({ s: ['quarter.flow'] }).series[0], qd = pFile('quarter.flow'), qn = q.lines.find((x) => x.term.end === null);
  assert.match(qn.label, new RegExp(`, so far, ${qd.periods.length - 1 - qd.periods.indexOf(baseHere(qn.term.start, true))} quarters?$`));
  // A party's button: every term of that party, and only those, labelled; the others faint.
  for (const party of ['D', 'R']) {
    const pm = presOf({ s: ['month.jobs'] }, { marks: `party:${party}` }), ps = pm.series[0];
    const ofParty = want.filter((t) => t.party === party).map((t) => t.id);
    assert.deepEqual([pm.party, pm.pressed], [party, ofParty], party);
    assert.deepEqual(ps.lines.filter((x) => x.style !== 'faint').map((x) => x.key).sort(), [...ofParty].sort(), party);
    assert.ok(ps.lines.every((x) => x.labelled === ofParty.includes(x.key)), party);
    assert.deepEqual(pm.parties.map((p) => [p.key, p.label, p.pressed]), [['party:D', 'Democratic terms', party === 'D'], ['party:R', 'Republican terms', party === 'R']]);
    assert.ok(pm.lines.every((c) => c.pressed === ofParty.includes(c.key)), party);
  }
  // Single marks: up to four; a fifth is not taken.
  const five = want.slice(2, 7).map((t) => t.id);
  assert.deepEqual(presOf({ s: ['month.jobs'] }, { marks: five }).pressed, five.slice(0, MARKS));
  assert.deepEqual(presOf({ s: ['month.jobs'] }, { marks: [] }).pressed, []);
  // Never an average, a rank or a party's total: the model has no such line, number or word.
  const said = JSON.stringify([m.lines, m.parties, m.tags.map((t) => [t.words, bodyText(t.body)]), m.panels.map((p) => p.label)]);
  assert.doesNotMatch(said, /average|median|\bmean\b|rank|party total|total of/i);
  assert.ok(s.lines.every((x) => x.term && x.points.every((p) => p.base === x.base)), 'a line that is not a term');
});
/** How many months from one 'YYYY-MM' to another. */
const afterHereCount = (a, b) => (Number(b.slice(0, 4)) * 12 + Number(b.slice(5))) - (Number(a.slice(0, 4)) * 12 + Number(a.slice(5)));

test('By president: the months across (0 · 1 yr · 2 yrs · 3 yrs · 4 yrs, "months since taking office"), the tooltip, the table, the CSV and a zoom; a point\'s pop-up gives the change and how, both published values with their requests, the term\'s House Historian and party rows and the Congress at its start', () => {
  const m = presOf({ s: ['month.jobs'] }), s = m.series[0], d = pFile('month.jobs');
  const longest = Math.max(...s.lines.map((l) => l.points.at(-1).place.x));
  assert.deepEqual([m.domain, m.span, m.x.title], [[0, longest], [0, longest], 'months since taking office']);
  assert.deepEqual(m.x.ticks.map((t) => [t.x, t.text]), [[0, '0'], [12, '1 yr'], [24, '2 yrs'], [36, '3 yrs'], [48, '4 yrs']]);
  for (const width of [390, 1440]) {
    const sz = chartSize(width, 900, m), g = chartGeometry(m, sz.width, sz.height);
    assert.deepEqual(g.xticks.map((t) => t.text), ['0', '1 yr', '2 yrs', '3 yrs', '4 yrs'], `${width}`);
    assert.equal(g.xtitle.text, 'months since taking office');
    assert.ok(g.texts.some((t) => t.text === g.xtitle.text && t.anchor === 'end'));
  }
  // The tooltip: "Month {n} in office", the lines labelled and the one near the pointer, each with its own period.
  const tp = tipAt(m, 24.2), [now, before] = m.pressed;
  assert.equal(tp.title, 'Month 24 in office');
  assert.equal(tipAt(m, 0.2).title, 'The month before each term');
  assert.deepEqual(tp.rows.map((r) => r.line), [before, now].filter((k) => s.lines.find((l) => l.key === k)).sort((a, b) => s.lines.findIndex((l) => l.key === a) - s.lines.findIndex((l) => l.key === b)));
  const faint = s.lines.find((l) => l.style === 'faint' && l.points.length > 30);
  assert.deepEqual(tipAt(m, 24.2, { near: { id: 'month.jobs', line: faint.key } }).rows.filter((r) => r.near).map((r) => [r.line, r.period]), [[faint.key, periodWords(faint.points[23].period)]]);
  // The table: a row a month in office, a column a term, newest first.
  const t = tableOf(m);
  assert.deepEqual(t.head, ['In office', ...s.lines.map((l) => l.label)]);
  assert.deepEqual(s.lines.map((l) => l.key), m.lines.map((l) => l.key), 'the columns are not newest first');
  assert.equal(t.rows[0].period, 'Month 1');
  assert.match(t.caption, /^Jobs: change since the month before each term, a column a term, newest first\. The CSV has every row\.$/);
  // The CSV: a row a point of each term, its id last; calculated; the change shown, the month's own value published.
  const [head, ...rows] = parseCsv(csvOf(m));
  assert.equal(head.at(-1), 'line');
  assert.equal(rows.length, s.lines.reduce((n, l) => n + l.points.filter((p) => p.value !== null).length, 0));
  for (const r of rows.filter((_, i) => i % 97 === 0)) {
    const l = s.lines.find((x) => x.key === r.at(-1)), p = l.points.find((x) => x.period === r[5]);
    assert.deepEqual([r[8], r[12], Number(r[14]), Number(r[9]), r[15]], ['calculated', 'president', p.value, p.raw, 'percent change since the month before each term']);
    assert.equal(r[16], `${periodWords(p.period)} ${people(p.raw)} ÷ ${periodWords(l.base.period)} ${people(l.base.raw)} − 1`);
  }
  assert.equal(csvName(m), `opengov-president-month.jobs-${Math.min(...s.lines.map((l) => l.year))}-${Math.max(...s.lines.map((l) => l.year))}.csv`);
  // A zoom: snapped outward to whole months, at least two, kept in the view's units; all of it is no zoom.
  const z = zoomRange(m, 2.7, 6.2);
  assert.deepEqual(z, { from: null, to: null, all: false, a: 'Month 3', b: 'Month 6', x0: 2.5, x1: 6.5 });
  assert.equal(zoomRange(m, 2.6, 2.9), null);
  assert.equal(zoomRange(m, 0, longest).all, true);
  const zm = presOf({ s: ['month.jobs'] }, { zoom: [z.x0, z.x1] });
  assert.deepEqual([zm.domain, zm.zoom.a, zm.zoom.b, allWords(zm).text], [[2.5, 6.5], 'Month 3', 'Month 6', 'Month 3 – Month 6 · Show all']);
  assert.deepEqual(zm.x.ticks.map((x) => x.text), ['3 months', '4 months', '5 months', '6 months']);
  for (const width of [390, 1440]) assert.deepEqual(draws(zm, width, 'zoomed'), []);
  // Zoomed so that the term in office ends near the plot's right edge, too near for its label to follow it: the label is
  // in the margin, whole, on a chart 1000 pixels wide or more (with the list beside it open, closed, or none).
  const cur = s.lines.find((x) => x.running), zc = presOf({ s: ['month.jobs'] }, { zoom: [2.5, cur.points.at(-1).place.x + 1.5] });
  for (const [width, side] of [[1280, 0], [1440, SIDE], [1440, RAIL]]) {
    const sz = chartSize(width, 900, zc, { side }), g = chartGeometry(zc, sz.width, sz.height);
    assert.ok(sz.width >= 1000 && g.panels[0].labels.some((x) => x.words === cur.label), `${width}: ${g.panels[0].labels.map((x) => x.words)}`);
    assert.deepEqual(problemsOf(g, `zoomed to the term in office at ${width}`), []);
  }
  // A point's pop-up: the change, how, both values with their requests, the term's rows and the Congress at its start.
  const l = s.lines.find((x) => x.key === 'kennedy-1961'), k = 23, p = l.points[k], sh = m.partOf('month.jobs', l.key, k).sheet(), text = `${sh.label} ${sh.desc} ${words(sh.src)}`;
  const pres = MT.presidents.find((x) => x.id === 'kennedy'), term = MT.terms.find((x) => x.id === 'kennedy-1961');
  assert.equal(sh.desc, `${PDEFS.get('month.jobs').title}, ${pres.name} term (${day(term.start, true)} – ${day(term.end, true)}), ${periodWords(p.period)} (24 months in): ${valueText(s.unit, p.value)}. Calculated by OpenGov: ${periodWords(p.period)} ${people(p.raw)} ÷ ${periodWords(l.base.period)} ${people(l.base.raw)} − 1.`);
  assert.equal(sh.src.filter((x) => /POST https:\/\/example\.invalid\/jobs/.test(x.textContent)).length, 2);
  for (const want of [`“${pres.dates.rows[0]}”`, `GET ${pres.dates.url}`, `“${term.party_from.row}”`, `GET ${term.party_from.url}`]) assert.ok(text.includes(want), want);
  const ho = entryOn(MT.house, term.start), se = entryOn(MT.senate, term.start);
  assert.ok(text.includes(`House ${ho.party ?? '–'} · Senate ${se.party ?? '–'}`), text);
  assert.ok(sh.chips.includes('Calculated by OpenGov') && sh.chips.includes(chipOf(MT, term)));
  // A term split by OpenGov says so; a rate's pop-up reads "−" in place of the division.
  const split = s.lines.find((x) => x.term.split), ss = m.partOf('month.jobs', split.key, 0).sheet();
  assert.ok(words(ss.src).includes(split.term.split));
  const r = presOf({ s: ['month.rate'] }), rl = r.series[0].lines.find((x) => x.points.length > 5 && x.points[4].value !== null), rp = rl.points[4];
  assert.match(r.partOf('month.rate', rl.key, 4).sheet().desc, new RegExp(`Calculated by OpenGov: ${periodWords(rp.period)} [\\d.]+% − ${periodWords(rl.base.period)} [\\d.]+%\\.$`));
  assert.equal(r.partOf('month.rate', rl.key, 4).sheet().amountText, valueText(r.series[0].unit, rp.value));
  assert.match(valueText(r.series[0].unit, 0.4), /points$/);
});
const people = (v) => Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 20 });

test('By president, tags (spec §4.5): the change since the month (or quarter) before each term, calculated by OpenGov, and a term, not a president\'s doing (rule office), each keeping its rule, no sentence past 25 words; a series the view does not suit "not drawn by president" with its reason; none suits: the sentence and the series to add; a dollar series not converted; a file that could not be loaded, said', () => {
  const m = presOf({ s: ['month.jobs'] });
  assert.deepEqual(m.tags.slice(0, 2).map((t) => [t.rule, t.words]), [['calc', 'Change since the month before each term · calculated by OpenGov'], ['office', "A term, not a president's doing"]]);
  assert.equal(bodyText(m.tags[1].body), 'Congress makes the laws, the Federal Reserve sets interest rates, policies act with a lag, and each term inherited an economy. Terms that ended early stop early, and benchmark revisions change past lines.');
  assert.match(bodyText(m.tags[0].body), /^Each line is the change from the last full month before the term began, or quarter for a quarterly series\./);
  assert.equal(presOf({ s: ['quarter.flow'] }).tags[0].words, 'Change since the quarter before each term · calculated by OpenGov');
  assert.equal(presOf({ s: ['quarter.flow', 'month.rate'] }).tags[0].words, 'Change since the month or quarter before each term · calculated by OpenGov');
  // A series the view does not suit, beside one it does.
  const mixed = presOf({ s: ['month.rate', 'fy.flow'] });
  assert.deepEqual([mixed.none, mixed.panels.map((p) => p.ids[0])], [false, ['month.rate']]);
  assert.deepEqual(mixed.tags.filter((t) => / by president$/.test(t.words)).map((t) => [t.rule, t.words, bodyText(t.body)]), [['absent', `${PDEFS.get('fy.flow').short}: not drawn by president`, `${PDEFS.get('fy.flow').title}: not drawn by president. ${PDEFS.get('fy.flow').views.why.president.replace(/^a/, 'A')}.`]]);
  // None suits: what the view needs, in the plot's place, and the series to add the catalog has with the view (none here).
  const none = presOf({ s: ['fy.flow'] });
  assert.deepEqual([none.none, none.panels, none.suggest], [true, [], { words: PRESIDENT_NEED, ids: PRESIDENT_SUGGEST.filter((id) => PDEFS.get(id)?.views?.president), full: false }]);
  assert.equal(presOf({ s: ['fy.flow', 'fy.stock', 'daily.yield', 'year.count'] }).suggest.full, true);
  // A dollar series, while amounts are shown another way, is drawn as published, and says so.
  assert.deepEqual(presOf({ s: ['quarter.flow'], show: 'share' }).tags.filter((t) => t.rule === 'asis').map((t) => t.words), [`${PDEFS.get('quarter.flow').short}: not converted`]);
  // The file of who held office could not be loaded.
  const failed = presOf({ s: ['month.jobs'] }, { T: null, termsFailed: true });
  assert.deepEqual(failed.tags.map((t) => [t.rule, t.words]), [['absent', 'By president not drawn']]);
  for (const t of [...m.tags, ...mixed.tags, ...none.tags, ...failed.tags, ...presOf({ s: ['quarter.flow', 'month.rate'], show: 'share' }).tags]) { assert.equal(checkTag(t), '', t.words); assert.deepEqual(overlong(bodyText(t.body)), [], t.words); }
  // The catalog offers the view only where it has `views.president`.
  assert.deepEqual([presidentOffered(PC.catalog), presidentOffered(catalog), presidentOffered(YC.catalog)], [true, false, false]);
});

test('By president made up: each series alone and together, the newest terms, a party\'s and four marked, at 340, 390, 760, 1280 and 1440 pixels: every point inside its panel, no words off the chart or overlapping, the lines labelled where the model says', () => {
  const problems = [];
  for (const ids of [['month.jobs'], ['month.index'], ['month.rate'], ['quarter.flow'], ['month.stock'], ['month.jobs', 'month.rate', 'quarter.flow', 'month.index']]) {
    for (const marks of [null, 'party:D', 'party:R', termsWithBase(MT, pFile(ids[0]), ids[0] === 'quarter.flow').slice(1, 5).map((t) => t.id)]) {
      const m = presOf({ s: ids }, { marks });
      for (const width of WIDTHS) {
        const sz = chartSize(width, 900, m), g = chartGeometry(m, sz.width, sz.height);
        problems.push(...problemsOf(g, `${ids} ${marks} at ${width}`));
        for (const [i, pn] of g.panels.entries()) { const want = m.series.filter((s) => m.panels[i].ids.includes(s.id)).flatMap((s) => s.lines.filter((l) => l.labelled && l.points.some((p) => p.value !== null)).map((l) => l.key)).sort(); const got = [...new Set(pn.labels.map((x) => x.line))].sort(); if (JSON.stringify(got) !== JSON.stringify(want)) problems.push(`${ids} ${marks} at ${width}: labels ${got} for ${want}`); }
      }
    }
  }
  assert.deepEqual(problems.slice(0, 12), []);
});

test('By president on the real export: every series with `views.president` draws a line for each term of terms.json whose base its file published (counted here), the newest term\'s months so far from its file; at 390 and 1440 pixels with every point inside its panel and no words overlapping; its tags keep their rules; a point\'s pop-up gives both published values with their requests and the term\'s rows; the default chart suits it not, and says so', (t) => {
  if (!REAL || !realIndex?.files?.terms) return t.skip('there is no terms export');
  const RT = realFile('terms'), offered = REAL.series.filter((d) => d.views?.president), problems = [];
  assert.ok(offered.length > 0, 'the real catalog offers no series by president');
  for (const d of offered) {
    const data = joinParts(d.parts.map((p) => real(p.file))), quarterly = d.frequency === 'quarter';
    const m = presidentModel({ catalog: REAL, state: { by: 'president', s: [d.id] }, files: new Map([[d.id, { data }]]), T: RT }), s = m.series[0];
    const want = termsWithBase(RT, data, quarterly).filter((x) => d.views.president.measure !== 'pct' || data.values[data.periods.indexOf(baseHere(x.start, quarterly))] > 0);
    if (s.lines.length !== want.length || JSON.stringify(m.lines.map((l) => l.key)) !== JSON.stringify(want.map((x) => x.id))) problems.push(`${d.id}: ${s.lines.length} lines for ${want.length} terms with a base`);
    // The newest term while in office: its months (or quarters) so far, from the file.
    const now = want[0], nl = s.lines.find((l) => l.key === now?.id);
    if (now && !now.end && nl) {
      const base = baseHere(now.start, quarterly), last = data.periods.findLast((p, k) => data.values[k] !== null && p > base);
      const n = last ? (quarterly ? (Number(last.slice(0, 4)) * 4 + Number(last.slice(6))) - (Number(base.slice(0, 4)) * 4 + Number(base.slice(6))) : afterHereCount(base, last)) : 0;
      if (!nl.label.endsWith(`, so far, ${n} ${quarterly ? 'quarter' : 'month'}${n === 1 ? '' : 's'}`)) problems.push(`${d.id}: “${nl.label}” for ${n} so far`);
    }
    for (const tag of m.tags) { if (checkTag(tag)) problems.push(`${d.id}: ${checkTag(tag)}`); for (const long of overlong(bodyText(tag.body))) problems.push(`${d.id}: “${tag.words}” has a sentence past 25 words: “${long}”`); }
    if (!m.tags.some((x) => x.words === "A term, not a president's doing")) problems.push(`${d.id}: no office tag`);
    for (const width of [390, 1440]) problems.push(...draws(m, width, d.id));
    const l = s.lines[1] ?? s.lines[0], k = l.points.findLastIndex((p) => p.value !== null), sh = m.partOf(d.id, l.key, k).sheet();
    const asked = sh.src.filter((x) => /(GET|POST) https:\/\//.test(x.textContent));
    if (asked.length < 4) problems.push(`${d.id}: the pop-up gives ${asked.length} requests`);
    if (!/Calculated by OpenGov: .+ (÷ .+ − 1|− .+)\.$/.test(sh.desc)) problems.push(`${d.id}: “${sh.desc}”`);
    if (/\bnull\b|\bundefined\b|\bNaN\b/.test(`${sh.label} ${sh.desc} ${words(sh.src)}`)) problems.push(`${d.id}: the pop-up prints a missing value`);
    if (problems.length > 12) break;
  }
  assert.deepEqual(problems.slice(0, 12), []);
  // Party marks on the real file: exactly that party's terms.
  const jobs = offered.find((d) => d.id === 'payrolls') ?? offered[0], jd = joinParts(jobs.parts.map((p) => real(p.file)));
  const dm = presidentModel({ catalog: REAL, state: { by: 'president', s: [jobs.id] }, files: new Map([[jobs.id, { data: jd }]]), T: RT, marks: 'party:D' });
  assert.deepEqual(dm.pressed, termsWithBase(RT, jd, jobs.frequency === 'quarter').filter((x) => (x.party ?? RT.presidents.find((p) => p.id === x.president).party) === 'D').map((x) => x.id));
  // The default chart: none of its series suits the view.
  const first = defaultChart(REAL), dmodel = presidentModel({ catalog: REAL, state: { by: 'president', s: first.s }, files: new Map(), T: RT });
  assert.deepEqual([dmodel.none, dmodel.suggest.words, dmodel.suggest.ids], [true, PRESIDENT_NEED, PRESIDENT_SUGGEST.filter((id) => REAL.series.some((d) => d.id === id && d.views?.president))]);
  assert.deepEqual(dmodel.tags.map((x) => x.words), first.s.map((id) => `${REAL.series.find((d) => d.id === id).short}: not drawn by president`));
});

test('Year by year, read from the keyboard: the slider on a month reads that month, so the first position is October (January for a calendar series) and the last is September (December), never the month after', () => {
  for (const [id, first, last] of [['month.cross', 'Oct', 'Sep'], ['month.index', 'Jan', 'Dec']]) {
    const m = yearsOf({ s: [id] }), s = m.series[0];
    for (const l of s.lines) {
      // Every point is found at its own place: a running total drawn at its month's end owns that month, not the next.
      l.points.forEach((p, k) => assert.equal(pointAt(l.points, p.place.x), k, `${id} ${l.key}: point ${k} at its own place`));
    }
    const ticks = m.x.ticks.map((t) => t.text);
    assert.deepEqual([ticks[0], ticks.at(-1)], [first, last], id);
    // A year with every month published is read at the last position, with its own last month's value.
    const full = s.lines.find((l) => l.points.length === 12);
    if (full) assert.equal(pointAt(full.points, full.points[11].place.x), 11, `${id} ${full.key}: the last month`);
  }
});
