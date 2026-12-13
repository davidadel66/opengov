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
  periodBounds, placeOf, dayOf, isoOf, periodWords, slotsOf, toggle, selectionOf, offerOf, presetsOf, presetPatch, partsFor, joinParts,
  chartsModel, chartGeometry, chartSize, tipAt, pointAt, pointSheet, pointPart, envelope, csvOf, csvName, tableOf, valueText, pointText, axisText, presetOn, listOf, matches, rowLine, lateOf, seriesNote, MAX_SERIES, MAX_PANELS, SLOTS, FIFTH, TOGETHER, CH_TEXT,
} from '../web/charts-views.js';
import { dateTicks, stepPath, timeFrame, textWidth } from '../web/chart-draw.js';
import { convert } from '../web/perspective.js';
import { exact } from '../web/lib.js';
import { parseRoute, formatRoute, TABS } from '../web/route.js';
import { checkTag, bodyText } from '../web/info.js';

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
  assert.equal(parseRoute('#/charts', index, all).s, null, 'no s: the first preset');
  // The series the catalog does not have are dropped and named; the rest keep their slots.
  const sel = selectionOf({ s: ['fy.flow', 'nowhere', 'month.rate'] }, catalog);
  assert.deepEqual([sel.slots, sel.dropped, sel.chosen.map((c) => [c.id, c.color])], [['fy.flow', null, 'month.rate'], ['nowhere'], [['fy.flow', SLOTS[0]], ['month.rate', SLOTS[2]]]]);
});

test('presets: listed only when every series is in the catalog; choosing one gives its series, transform, way of showing amounts, years and projection, which the address keeps', () => {
  assert.deepEqual(presetsOf(catalog).map((p) => p.id), ['first', 'months']);
  const index = { default_fiscal_year: AFTER, fiscal_years: INDEX.fiscal_years, files: {} }, all = TABS.map((t) => t.key);
  for (const p of presetsOf(catalog)) {
    const patch = presetPatch(p, catalog), r = parseRoute(formatRoute({ tab: 'charts', ...patch }, index), index, all);
    const a = selectionOf({ ...patch }, catalog), b = selectionOf(r, catalog);
    assert.deepEqual([b.slots, b.t, b.show, b.from, b.to, b.cbo], [a.slots, a.t, a.show, a.from, a.to, a.cbo], p.id);
    assert.deepEqual([a.slots, a.show, a.cbo], [p.series, p.show, p.cbo], p.id);
  }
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

test('drawing helpers: a year mark about every 90 pixels (months where fewer than two years fit), steps that meet where their periods meet, and panels stacked on one axis', () => {
  for (const [a, b] of [['1790-01-01', '2036-10-01'], ['1940-01-01', '2026-12-31'], ['2013-10-01', '2026-12-01'], ['2026-01-01', '2026-12-11']]) for (const width of [280, 700, 1200]) {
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
  const boxes = g.texts.map((t) => { const w = textWidth(t.text, CH_TEXT), left = t.anchor === 'end' ? t.x - w : t.anchor === 'middle' ? t.x - w / 2 : t.x; return { t, left, right: left + w, top: t.y - CH_TEXT * 0.8, bottom: t.y + CH_TEXT * 0.25 }; });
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
    assert.deepEqual(head, ['series_id', 'series_title', 'publisher', 'publisher_code', 'measure', 'period', 'period_start', 'period_end', 'kind', 'value_published', 'text_published', 'unit_published', 'transform', 'show', 'value_shown', 'unit_shown', 'calculation', 'source_url', 'request', 'saved_file']);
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

test('every real preset draws at 340, 390, 760, 1280 and 1440 pixels with every point inside its panel and no words overlapping; its tags keep their rules', (t) => {
  if (!REAL) return t.skip('there is no charts export');
  const [P1, Pr1, H1] = [realFile('perspective'), realFile('projections'), realFile('history')];
  const problems = [];
  for (const p of presetsOf(REAL)) {
    const state = presetPatch(p, REAL), sel = selectionOf(state, REAL);
    const files = new Map(sel.chosen.map((c) => [c.id, { data: joinParts(partsFor(c.def, sel.from, sel.to).map((x) => real(x.file))) }]));
    const m = chartsModel({ catalog: REAL, state, files, index: realIndex, P: P1, Pr: Pr1, H: H1 });
    for (const tag of m.tags) if (checkTag(tag)) problems.push(`${p.id}: ${checkTag(tag)}`);
    for (const width of WIDTHS) problems.push(...draws(m, width, p.id));
    // The CSV reads back as many rows as are drawn.
    const drawn = m.series.reduce((n, s) => n + s.points.filter((x) => x.inRange && x.value !== null).length + (s.projection?.points ?? []).filter((x) => x.inRange && x.value !== null).length, 0);
    if (parseCsv(csvOf(m)).length - 1 !== drawn) problems.push(`${p.id}: the CSV has ${parseCsv(csvOf(m)).length - 1} rows, ${drawn} drawn`);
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

test('a series\' ⓘ (spec §8.8): what it is; its publisher, program and code, how often, its adjustment, calendar or fiscal periods and how it is revised; its FRED id as a link only, and whose numbers OpenGov takes; its facts; what it is not the same as; why', () => {
  const d = { ...DEFS.get('month.rate'), compilers: [{ name: 'Current Population Survey', publisher_short: 'BLS', from: null, to: null }], publisher: 'U.S. Bureau of Labor Statistics', program: 'Current Population Survey', code: 'LNS14000000', fred_id: 'UNRATE', unit: { ...DEFS.get('month.rate').unit, adjustment: 'seasonally adjusted' }, revision: { rule: 'revised_by_publisher', words: 'Revised each January.' }, info: { what: 'The share without work.', why: 'Hard times.', facts: ['October 2025 was never published.'], not_the_same_as: [{ id: 'payrolls', title: 'Jobs on payrolls', words: 'A count of jobs.' }] } };
  const lines = seriesNote(d).map((parts) => words(parts));
  assert.deepEqual(lines, ['The share without work.', 'U.S. Bureau of Labor Statistics, Current Population Survey, LNS14000000 · monthly · seasonally adjusted · calendar months · Revised each January.', 'Also on FRED as UNRATE ↗. OpenGov takes the numbers from BLS.', 'October 2025 was never published.', 'Not the same as Jobs on payrolls: A count of jobs.', 'Why: Hard times.']);
  const fred = seriesNote(d)[2][0];
  assert.deepEqual([fred.tag, fred.attrs.href], ['a', 'https://fred.stlouisfed.org/series/UNRATE']);
  // OpenGov's own series take their numbers from their compilers; a fiscal-year flow says so; no FRED id, no FRED line.
  const own = seriesNote({ ...DEFS.get('fy.flow'), fred_id: 'FYFR' }).map((parts) => words(parts));
  assert.ok(own.includes('Also on FRED as FYFR ↗. OpenGov takes the numbers from OMB and Treasury.'), own.join(' | '));
  assert.match(own[1], / · each fiscal year \(October to September from 1977\) · /);
  assert.match(words(seriesNote(DEFS.get('fy.stock'))[1]), / · at the end of each fiscal year · /);
  assert.doesNotMatch(words(seriesNote(DEFS.get('fy.stock'))[1]), /each fiscal year · .*each fiscal year/);
  assert.ok(!seriesNote(DEFS.get('month.cross')).some((parts) => /FRED/.test(words(parts))));
});

test('a preset is pressed only while the chart is exactly its own; the chart says lines moving together are not cause and effect only where its series come from more than one category', () => {
  const p = presetsOf(catalog)[0], patch = presetPatch(p, catalog);
  assert.equal(presetOn(p, patch, catalog), true);
  for (const change of [{ show: 'dollars' }, { from: '1990' }, { t: 'index' }, { s: [...patch.s, 'month.rate'] }, { cbo: '0' }]) assert.equal(presetOn(p, { ...patch, ...change }, catalog), false, JSON.stringify(change));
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
