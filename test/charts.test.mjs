// The Charts tab's catalog and series files (src/charts.mjs), built from made-up data: a finished fiscal year 2030 from the
// miniature statement in fixture.mjs, October 2030 of the year in progress, two years of OMB before Treasury's first, Table 1
// month by month across three statements, and the debt, its holders, the rates, a trust fund, GDP and the population.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chartsOf, viewsOf, hold, defaultOf, AXIS_FORM, PERIOD_FORMS, fiscalYearEnd, difference } from '../src/charts.mjs';
import { yieldsUrl } from '../src/yields.mjs';
import { FED_DDP, CENSUS_INDICATORS, SOURCES } from '../src/sources.mjs';
import { BLOCKED, SERIES, DEFAULT, VIEWS, MAX_SERIES, CATEGORIES } from '../src/charts-catalog.mjs';
import { buildYear, debtFigure } from '../src/transform.mjs';
import { table8Figures, pennySplit, table6Figures, debtHolders, interestRates } from '../src/debt.mjs';
import { T9, T5, DATE, table6, table8, OFS2, PENNY_OFS2, RATES } from './fixture.mjs';

// --- The made-up data ---

// Fiscal year 2030, finished, with its debt, Table 6 and Table 8; and October 2030, the year in progress.
const DEBT_ROW = { record_date: DATE, debt_outstanding_amt: '4000.00' };
const finished = buildYear({ t9: T9, t5: T5, debt: { src: 'debt_outstanding', field: 'debt_outstanding_amt', row: DEBT_ROW }, debtPrior: null });
Object.assign(finished.figures, table6Figures(table6(), DATE), table8Figures(table8(), DATE), pennySplit({ src: 'debt_to_penny_fy_end', row: { record_date: DATE, debt_held_public_amt: '3000.00', intragov_hold_amt: '1000.00' }, prior: null }));
const october = (rows, field) => rows.map((r) => ({ ...r, record_date: '2030-10-31', record_fiscal_year: '2031', record_calendar_month: '10', ...(r[field] !== 'null' ? { [field]: (Number(r[field]) / 10).toFixed(2) } : {}) }));
const progress = buildYear({ t9: october(T9, 'current_fytd_rcpt_outly_amt'), t5: october(T5, 'current_fytd_net_outly_amt'), debt: { src: 'debt_to_penny', field: 'tot_pub_debt_out_amt', row: { record_date: '2030-11-05', tot_pub_debt_out_amt: '4020.00' } }, debtPrior: null });
Object.assign(progress.figures, pennySplit({ src: 'debt_to_penny', row: { record_date: '2030-11-05', debt_held_public_amt: '3015.00', intragov_hold_amt: '1005.00' }, prior: null }));

// Two years of OMB's Historical Tables, in millions, before Treasury's first year (2030). Energy has OMB's mark for "not
// applicable" in its first year.
const cell = (table, row, column, text, fy) => ({ value: /^-?\d/.test(text) ? Number(text) * 1e6 : null, text, unit: 'millions', table, row, column, label: String(fy), url: `https://example.test/omb-${table}.xlsx`, raw_path: `data/raw/omb_historical_tables/2031-${table}.json` });
const ombYear = (fy, row, scale) => ({
  fiscal_year: fy,
  omb: {
    receipts: cell('1.1', row, 'Total: Receipts', String(700 * scale), fy),
    outlays: cell('1.1', row, 'Total: Outlays', String(900 * scale), fy),
    balance: cell('1.1', row, 'Total: Surplus or Deficit (-)', String(-200 * scale), fy),
    receipts_by_source: { 'receipts.individual_income_taxes': cell('2.1', row, 'Individual Income Taxes', String(400 * scale), fy) },
    functions: { 'function.net_interest': cell('3.1', 50, String(fy), String(30 * scale), fy), 'function.energy': cell('3.1', 51, String(fy), fy === 2028 ? '..........' : '7', fy) },
    debt: { public: cell('7.1', row, 'Equals: Held by the Public: Total', String(2500 + scale), fy) },
  },
});
const history = (first = 2030) => ({ edition: { budget_year: 2031, released: '2030-04-01' }, seam: { first_treasury_year: first }, years: [ombYear(2028, 10, 1), ombYear(2029, 11, 2), { fiscal_year: 2030, omb: null }] });

// Table 1 of three statements. Each block: its months, then Year-to-Date, the sum. A deficit is printed above zero.
let line = 0;
const t1row = (desc, [r, o, d]) => ({ classification_desc: desc, src_line_nbr: String(++line), current_month_gross_rcpt_amt: r, current_month_gross_outly_amt: o, current_month_dfct_sur_amt: d });
const MONTHS = ['October', 'November', 'December', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September'];
const block = (fy, n, base, bump = {}) => {
  const months = MONTHS.slice(0, n).map((name, i) => {
    const r = base + i, o = base + 20 + i + (bump[name] ?? 0);
    return [name, [`${r}.00`, `${o}.00`, `${o - r}.00`]];
  });
  const sum = (k) => `${months.reduce((t, [, v]) => t + Number(v[k]), 0)}.00`;
  return [t1row(`FY ${fy}`, ['null', 'null', 'null']), ...months.map(([name, v]) => t1row(name, v)), t1row('Year-to-Date', [sum(0), sum(1), sum(2)])];
};
const TABLE1 = new Map([
  ['2029-09-30', [...block(2028, 12, 100), ...block(2029, 12, 200)]],
  // The September 2030 statement prints October 2028 (fiscal year 2029) with $5 more spent.
  ['2030-09-30', [...block(2029, 12, 200, { October: 5 }), ...block(2030, 12, 300)]],
  // October 2030 prints fiscal year 2030 as September 2030 did, and the first month of 2031.
  ['2030-10-31', [...block(2030, 12, 300), ...block(2031, 1, 400)]],
]);

// GDP: BEA's quarters (millions, with commas, as BEA prints them) and the fiscal years made from them; OMB's figure before.
const QUARTERS = [['2028Q4', '1,000'], ['2029Q1', '1,010'], ['2029Q2', '1,020'], ['2029Q3', '1,030'], ['2029Q4', '1,040']];
const BEA = [{ key: '2030-10-30', file: { url: 'https://apps.bea.gov/national/Release/TXT/NipaDataQ.txt', rows: QUARTERS.map(([period, value]) => ({ series: 'A191RC', period, value })) } }];
const PERSPECTIVE = {
  years: [
    { fiscal_year: 1947, gdp: 238.9e9, gdp_complete: true, gdp_source: 'omb_historical_tables', gdp_quarters: null, gdp_cell: { value: 238.9e9, text: '238.9', unit: 'billions', table: '10.1', row: 13, column: 'GDP (in billions of dollars)', label: '1947', url: 'https://example.test/omb-10.1.xlsx', raw_path: 'data/raw/omb_historical_tables/2031-10.1.json' } },
    { fiscal_year: 2029, gdp: 1015e6, gdp_complete: true, gdp_source: 'bea_nipa', gdp_quarters: QUARTERS.slice(0, 4), gdp_cell: null },
    { fiscal_year: 2030, gdp: null, gdp_complete: false, gdp_source: null, gdp_quarters: QUARTERS.slice(4), gdp_cell: null },
  ],
};
const CENSUS = [
  { key: 'v2020', file: { url: 'https://example.test/v2020.csv', request: { title: 'Vintage 2020' }, rows: [{ line: 2, place: 'US', year: '2019', population: '330,000,000' }, { line: 3, place: 'US', year: '2020', population: '331,000,000' }] } },
  { key: 'v2030', file: { url: 'https://example.test/v2030.csv', request: { title: 'Vintage 2030' }, rows: [{ line: 2, place: 'US', year: '2020', population: '331,500,000' }, { line: 3, place: 'US', year: '2021', population: '332,000,000' }] } },
];
const PROJECTIONS = { newest: '2030-02', vintages: [{ vintage: '2030-02', label: 'February 2030', series: { receipts_share: { values: [] }, debt_public_share: { values: [{ fiscal_year: 2031, value: 99, text: '99' }] } } }] };
// Fiscal years 1842 and 1843, before the statements, as debt.json has them: dated the first day of the next fiscal year.
const DEBT_ONLY = [1842, 1843].map((fy) => ({ fiscal_year: fy, figure: debtFigure({ record_date: fy === 1842 ? '1843-01-01' : '1843-07-01', debt_outstanding_amt: fy === 1842 ? '20201226.27' : '32742922.00' }, null) }));

const input = (more = {}) => ({
  years: [finished, progress], debtOnly: DEBT_ONLY, history: history(), perspective: PERSPECTIVE, projections: PROJECTIONS,
  holders: debtHolders(OFS2, PENNY_OFS2), ofs2: OFS2, interest: interestRates(RATES),
  trustFunds: { funds: [], years: [finished, progress] }, table1: TABLE1, bea: BEA, census: CENSUS,
  downloaded: (path) => (path.includes('mts_table_1/2030-10-31') ? '2030-11-12T10:00:00.000Z' : '2030-10-01T10:00:00.000Z'), dataChangedAt: '2030-11-12T10:00:00.000Z',
  ...more,
});
const built = chartsOf(input());
const entry = (id, c = built) => c.catalog.series.find((s) => s.id === id);
const file = (id, c = built) => c.files.find((f) => f.data.id === id)?.data;
const at = (id, period, c = built) => file(id, c).periods.indexOf(period);
/** The catalog's default chart is listed, draws 1 to 4 series (written out here), and names only series of the catalog. */
const defaultListed = (c, why) => {
  const d = c.catalog.default;
  assert.ok(d && Array.isArray(d.series) && d.series.length >= 1 && d.series.length <= 4, `${why}: ${JSON.stringify(d)}`);
  assert.deepEqual(d.series.filter((id) => !entry(id, c)), [], why);
};

// --- The tests ---

test('series that share an axis share their seasonal adjustment, so that a panel never holds adjusted and unadjusted series together; and a label shared by two adjustments names each', () => {
  // (Unadjusted is written two ways in the catalog: no adjustment, as Treasury's and OpenGov's figures are published, or "not
  // seasonally adjusted", as a publisher that also adjusts others says it.)
  const adjustment = (d) => d.unit?.adjustment ?? 'not seasonally adjusted';
  const axes = Map.groupBy(SERIES, (d) => d.axis);
  assert.ok(axes.size >= 20);
  for (const [axis, list] of axes) assert.equal(new Set(list.map(adjustment)).size, 1, `${axis}: ${list.map((d) => `${d.id} (${adjustment(d)})`).join(', ')}`);
  // Two series of different adjustments never have the same label either (CPI-U unadjusted and adjusted, each in a panel of its
  // own, are told apart by the words at its top).
  const labels = Map.groupBy(SERIES.filter((d) => d.unit?.label), (d) => d.unit.label);
  for (const [label, list] of labels) assert.equal(new Set(list.map(adjustment)).size, 1, `"${label}": ${list.map((d) => `${d.id} (${adjustment(d)})`).join(', ')}`);
});

test('every series has the fields of the schema, an id, title and short name of the allowed form, and an axis key of the allowed form', () => {
  const FIELDS = ['id', 'title', 'short', 'category', 'group', 'origin', 'publisher', 'publisher_short', 'program', 'compilers', 'code', 'fred_id', 'measure', 'frequency', 'kind', 'unit', 'axis', 'zero', 'crosses_zero', 'sign', 'transforms', 'converts', 'views', 'projection', 'calc', 'revision', 'first', 'last', 'count', 'latest', 'in_progress', 'updated', 'parts', 'info'];
  assert.ok(built.catalog.series.length >= 40);
  for (const s of built.catalog.series) {
    assert.deepEqual(Object.keys(s), FIELDS, s.id);
    assert.match(s.id, /^[a-z0-9][a-z0-9._-]*$/);
    assert.ok(s.title.length <= 60 && s.short.length <= 24, s.id);
    assert.match(s.axis, AXIS_FORM, s.id);
    // Written out here: the form of an axis key, as the export schema gives it.
    assert.match(s.axis, /^((usd|usd_chained_2017|housing_units):(flow:(fiscal_year|year|quarter|month|week|day)(:saar|:sa)?|stock(:sa)?)|usd:average|percent:[a-z0-9_]+|percentage_points:[a-z0-9_]+|index:\d{4}(-\d{4}|-\d{2})?=100(:sa)?|persons(:sa)?|usd_per_hour)$/, s.id);
    if (s.kind === 'flow' && s.unit.key === 'usd') assert.ok(s.axis.startsWith(`usd:flow:${s.frequency}`), s.id);
    // An axis that ends ":sa" holds seasonally adjusted series only, and ":saar" annual rates.
    if (s.axis.endsWith(':sa')) assert.equal(s.unit.adjustment, 'seasonally adjusted', s.id);
    if (s.axis.endsWith(':saar')) assert.equal(s.unit.adjustment, 'seasonally adjusted annual rate', s.id);
    assert.ok(['opengov', 'publisher', 'calculated'].includes(s.origin) && s.publisher && s.measure && s.info.what, s.id);
    assert.ok(Object.keys(s.unit).join() === 'key,label,published_as,scale,base,adjustment,decimals', s.id);
    // Only OpenGov's own fiscal-year amounts in dollars convert.
    if (s.converts.length) assert.ok(s.origin === 'opengov' && s.unit.key === 'usd' && s.frequency === 'fiscal_year', s.id);
    assert.equal(s.transforms[0], 'published');
    if (s.crosses_zero || s.unit.key === 'percent') assert.deepEqual(s.transforms, ['published'], s.id);
    assert.deepEqual(s.parts, [{ from: s.first, to: s.last, file: `charts/series/${s.id}.json` }]);
  }
  const ids = built.catalog.series.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  // Every category and group a series names is in the catalog, in the catalog's order, and none is left empty.
  for (const s of built.catalog.series) {
    const c = built.catalog.categories.find((x) => x.key === s.category);
    assert.ok(c && (s.group === null || c.groups.some((g) => g.key === s.group)), s.id);
  }
  for (const c of built.catalog.categories) assert.ok(built.catalog.series.some((s) => s.category === c.key), c.key);
  assert.deepEqual(built.catalog.categories.map((c) => c.key), CATEGORIES.map((c) => c.key).filter((k) => built.catalog.categories.some((c) => c.key === k)));
  // The catalog's schema is its own: 2 (the navigation spec, §5.3); written out here.
  assert.deepEqual([built.catalog.schema, built.catalog.data_changed_at], [2, '2030-11-12T10:00:00.000Z']);
});

test('each series file: schema 1, periods of its format and strictly increasing, a value, a text and a valid source for each point; latest is the last point', () => {
  for (const s of built.catalog.series) {
    const f = file(s.id);
    // A series file keeps schema 1 when the catalog's moves on; written out here.
    assert.equal(f.schema, 1, s.id);
    assert.equal(f.periods.length, s.count, s.id);
    for (const k of ['values', 'texts', 'refs']) assert.equal(f[k].length, f.periods.length, `${s.id} ${k}`);
    f.periods.forEach((p, i) => {
      assert.match(p, PERIOD_FORMS[f.period_format], `${s.id} ${p}`);
      if (i) assert.ok(p > f.periods[i - 1], `${s.id} ${p}`);
    });
    assert.ok(f.refs.every((r) => Number.isInteger(r) && r >= 0 && r < f.sources.length), s.id);
    assert.ok(f.sources.every((x) => x.request?.url && x.raw_path), s.id);
    const last = f.periods.length - 1;
    assert.deepEqual([s.first, s.last, s.latest], [f.periods[0], f.periods[last], { period: f.periods[last], text: f.texts[last], value: f.values[last], mark: f.marks[last] ?? null }], s.id);
    // Nothing before the first value or after the last; the first and last points have one.
    assert.ok(f.values[0] !== null && f.values[last] !== null, s.id);
    if (s.converts.length) assert.equal(f.fiscal_years.length, f.periods.length, s.id);
    else assert.equal(f.fiscal_years, undefined, s.id);
  }
});

test('a fiscal-year flow has no point for the year in progress: it sits in in_progress, with its own source', () => {
  for (const id of ['receipts', 'outlays', 'balance', 'receipts.individual_income_taxes', 'function.energy']) {
    const s = entry(id), f = file(id);
    assert.ok(!f.periods.includes('FY2031'), id);
    assert.equal(s.in_progress.fiscal_year, 2031);
    assert.deepEqual([s.in_progress.through, s.in_progress.months], ['2030-10', 1]);
    const src = f.sources[s.in_progress.ref];
    assert.deepEqual([src.date, src.figure.file], ['2030-10-31', 'fiscal-years/2031.json'], id);
  }
  assert.equal(entry('receipts').in_progress.value, progress.figures['receipts.total'].value);
  assert.equal(entry('receipts').in_progress.text, '80.50');
  // A figure added up from several rows has no text as published.
  assert.equal(entry('receipts.social_insurance_and_retirement_receipts').in_progress.text, null);
  // Without a year in progress there is none.
  const done = chartsOf(input({ years: [finished] }));
  assert.equal(entry('receipts', done).in_progress, null);
});

test('OMB before Treasury\'s first year, Treasury from it: the seam falls where history.seam says, with both names', () => {
  const s = entry('receipts'), f = file('receipts');
  assert.deepEqual(f.periods, ['FY2028', 'FY2029', 'FY2030']);
  assert.deepEqual(s.compilers.map((c) => [c.publisher_short, c.from, c.to]), [['OMB', 'FY2028', 'FY2029'], ['Treasury', 'FY2030', null]]);
  assert.deepEqual(f.seams, [{ after: 'FY2029', left: "OMB's Historical Tables", right: "Treasury's statements" }]);
  assert.deepEqual([s.publisher_short, s.origin], ['OpenGov', 'opengov']);
  // OMB's cells are in millions, as published; Treasury's in dollars. Each source says which.
  assert.deepEqual([f.texts[0], f.values[0], f.sources[f.refs[0]].scale, f.sources[f.refs[0]].published_as], ['700', 700e6, 1e6, 'millions of dollars']);
  assert.deepEqual(f.sources[f.refs[0]].cell, { fiscal_year: 2028, key: 'receipts' });
  assert.deepEqual([f.texts[2], f.values[2], f.sources[f.refs[2]].scale, f.sources[f.refs[2]].figure], ['805.00', 805, 1, { file: 'fiscal-years/2030.json', id: 'receipts.total' }]);
  assert.deepEqual(f.fiscal_years, [2028, 2029, 2030]);
  // Moving Treasury's first year moves the seam: a year from 2029 on is Treasury's (here, no statement for 2029).
  const moved = chartsOf(input({ history: history(2029) }));
  assert.deepEqual(file('receipts', moved).seams, [{ after: 'FY2028', left: "OMB's Historical Tables", right: "Treasury's statements" }]);
  // So the series names no one unit for its texts, which would be untrue of one compiler's: each point's source gives its own.
  assert.deepEqual([s.unit.published_as, s.unit.scale, s.unit.key, s.unit.label], [null, null, 'usd', 'Dollars of each year']);
  // Without OMB's tables there is one compiler, and no seam: the series is Treasury's, published in dollars.
  const alone = chartsOf(input({ history: null }));
  assert.deepEqual([file('receipts', alone).periods, file('receipts', alone).seams, entry('receipts', alone).publisher_short], [['FY2030'], [], 'Treasury']);
  assert.deepEqual([entry('receipts', alone).unit.published_as, entry('receipts', alone).unit.scale], ['dollars', 1]);
  // The cell keys name where history.json holds each OMB cell.
  assert.deepEqual(file('net_interest').sources[file('net_interest').refs[0]].cell.key, 'functions/function.net_interest');
  assert.deepEqual(file('receipts.individual_income_taxes').sources[0].cell.key, 'receipts_by_source/receipts.individual_income_taxes');
});

test('nothing before the first value is a point: OMB\'s mark for "not applicable" starts no line', () => {
  assert.deepEqual(file('function.energy').periods, ['FY2029', 'FY2030']);
  assert.deepEqual(entry('function.energy').compilers[0].from, 'FY2029');
});

test('a stock sits at its own published date: the year-end debt where Treasury dates it, OMB\'s at the end of its fiscal year', () => {
  const d = file('debt.total');
  assert.deepEqual(d.periods, ['1843-01-01', '1843-07-01', DATE, '2030-11-05']);
  assert.deepEqual(d.fiscal_years, [1842, 1843, 2030, 2031]);
  assert.deepEqual(d.texts, ['20201226.27', '32742922.00', '4000.00', '4020.00']);
  assert.deepEqual(d.seams, [{ after: DATE, left: 'Historical Debt Outstanding', right: 'Debt to the Penny' }]);
  assert.equal(d.sources[d.refs[0]].figure, null);
  // OMB publishes a year-end without a day: it sits on the last day of its fiscal year. Treasury's Table 6 at its statement's date.
  assert.deepEqual(file('debt.public_budget').periods, ['2028-09-30', '2029-09-30', DATE]);
  assert.deepEqual(file('debt.public_budget').refs.map((r) => file('debt.public_budget').sources[r].source), ['omb_historical_tables', 'omb_historical_tables', 'mts_table_6']);
  assert.deepEqual([fiscalYearEnd(1842), fiscalYearEnd(1843), fiscalYearEnd(1976), fiscalYearEnd(1977)], ['1842-12-31', '1843-06-30', '1976-06-30', '1977-09-30']);
  // The debt's two parts: each year-end and the newest day, from Debt to the Penny.
  assert.deepEqual([file('debt.intragov').periods, file('debt.intragov').values], [[DATE, '2030-11-05'], [1000, 1005]]);
  // Holdings at the end of a quarter, in billions as published.
  const h = file('holders.total');
  assert.deepEqual([h.periods[0], h.texts[0], h.values[0], h.sources[h.refs[0]].scale], ['2029-09-30', '3800.0', 3.8e12, 1e9]);
});

test('the months: each from its own fiscal year\'s September statement, the year before from the prior-year rows, the year in progress from the newest', () => {
  const f = file('mts.balance'), s = entry('mts.balance');
  // October 2027 (fiscal year 2028) to October 2030 (fiscal year 2031), every month once.
  assert.equal(f.periods.length, 37);
  assert.deepEqual([f.periods[0], f.periods.at(-1)], ['2027-10', '2030-10']);
  const dateOf = (period) => f.sources[f.refs[at('mts.balance', period)]].date;
  assert.deepEqual(['2027-10', '2028-09', '2028-10', '2029-09', '2029-10', '2030-09', '2030-10'].map(dateOf), ['2029-09-30', '2029-09-30', '2029-09-30', '2029-09-30', '2030-09-30', '2030-09-30', '2030-10-31']);
  // A deficit printed above zero is below zero here, and the text stays as printed.
  const i = at('mts.balance', '2028-10');
  assert.deepEqual([f.texts[i], f.values[i], s.sign], ['20.00', -20, -1]);
  assert.equal(file('mts.receipts').values[i], 200);
  // October 2028 as the September 2030 statement prints it: restated, with that statement's source.
  assert.deepEqual(Object.keys(f.restated).map(Number), [i]);
  assert.deepEqual([f.restated[i].text, f.restated[i].value, f.sources[f.restated[i].ref].date], ['25.00', -25, '2030-09-30']);
  assert.equal(Object.keys(file('mts.receipts').restated).length, 0);
  // Each request asks for one row of the statement: the month's line.
  const src = f.sources[f.refs[i]];
  assert.match(src.request.url, new RegExp(`mts_table_1\\?filter=record_date:eq:2029-09-30,src_line_nbr:eq:${src.line}&fields=record_date,src_line_nbr,classification_desc,current_month_dfct_sur_amt`));
  assert.equal(s.in_progress, null);
  assert.match(s.revision.words, /\(fiscal year 2028: as the September 2029 statement prints it\)/);
  assert.equal(s.updated, '2030-11-12');
});

test('calculated points carry their published inputs, and add up from them', () => {
  const g = file('gdp');
  assert.deepEqual(g.periods, ['FY1947', 'FY2029']);
  // Before 1948, OMB's figure in billions as published; then the mean of BEA's four quarters, with no text of its own.
  assert.deepEqual([g.texts[0], g.values[0], g.sources[g.refs[0]].scale], ['238.9', 238.9e9, 1e9]);
  assert.equal(g.texts[1], null);
  assert.deepEqual(g.inputs[1], [['gdp.quarterly', '2028-Q4', '1,000'], ['gdp.quarterly', '2029-Q1', '1,010'], ['gdp.quarterly', '2029-Q2', '1,020'], ['gdp.quarterly', '2029-Q3', '1,030']]);
  assert.equal(g.inputs[1].reduce((t, [, , text]) => t + Number(text.replace(/,/g, '')), 0) / 4 * 1e6, g.values[1]);
  assert.deepEqual(file('gdp').seams, [{ after: 'FY1947', left: "OMB's Historical Tables", right: 'BEA' }]);
  // Every input names a point of the series it is from, with the same text.
  for (const [id, period, text] of g.inputs[1]) assert.equal(file(id).texts[at(id, period)], text);
  // The Federal Reserve: OFS-2's Fed and government accounts, in billions, minus Debt to the Penny's government accounts.
  const fed = file('fed_holdings');
  for (const [i, [[a, pa, ta], [b, pb, tb]]] of Object.entries(fed.inputs)) {
    assert.deepEqual([a, b], ['holders.fed_and_accounts', 'debt.intragov']);
    assert.equal(pa, fed.periods[i]);
    assert.equal(Math.round((Number(ta) * 1e9 - Number(tb)) * 100) / 100, fed.values[i]);
    assert.equal(fed.texts[i], null);
    // Both published amounts have their request among the series' sources.
    assert.ok(fed.sources.some((x) => x.source === 'debt_to_penny_fy_end' && x.date === pb), pb);
  }
  assert.ok(Object.keys(fed.inputs).length > 0);
  assert.equal(entry('fed_holdings').origin, 'calculated');
});

test('a gap inside a series is a point with no value, marked; a series with no point is not listed, and the default chart, which needs none of them, is', () => {
  // Treasury Inflation-Protected Securities as one series begin in August 2030 (two series in July); Floating Rate Notes too.
  assert.deepEqual(file('rates.tips').periods, ['2030-08-31', DATE]);
  const gappy = interestRates(RATES.map((r) => (r.record_date === '2030-08-31' && r.security_desc === 'Treasury Bills' ? { ...r, avg_interest_rate_amt: 'null' } : r)));
  const c = chartsOf(input({ interest: gappy }));
  const bills = file('rates.bills', c);
  assert.deepEqual([bills.values, bills.marks], [[4.1, null, 4.1], { 1: 'never_published' }]);
  // Its words say what Treasury's dataset gives, by the line it publishes; never that no one publishes a value.
  assert.equal(entry('rates.bills', c).info.facts.at(-1), `${SOURCES.avg_interest_rates.title} gives no value for “${gappy.series.find((r) => r.key === 'bills').published_as}” on 31 August 2030.`);
  // Without the average interest rates there is no rates series; the default chart is still listed.
  const none = chartsOf(input({ interest: null }));
  assert.equal(none.catalog.series.some((s) => s.group === 'rates'), false);
  assert.equal(none.catalog.categories.find((x) => x.key === 'debt').groups.some((g) => g.key === 'rates'), false);
  defaultListed(none, 'no rates');
  // Nor does it need BLS's series or the yields, which the made-up data does not have.
  assert.deepEqual([entry('cpi_u'), entry('yield_10y')], [undefined, undefined]);
  defaultListed(built, 'no BLS, no yields');
  // Nothing at all: no catalog.
  assert.equal(chartsOf({ years: [] }), null);
});

test('a trust fund\'s holdings: a September statement whose Table 8 prints none is a gap, said of Table 8 statement by statement, with the holdings at the start of the next fiscal year where the next statement gives them; never that no value is published', () => {
  // Made up: the Medicare hospital fund (line code 80) has no holdings at the close of September 2028 and 2029. The September 2029
  // statement gives none at the start of its year either; the September 2030 statement gives them at the start of fiscal year 2030.
  const year = (fy, date, hi = {}) => ({ fiscal_year: fy, record_date: date, complete: date.endsWith('-09-30'), figures: table8Figures(table8({ 80: hi }).map((r) => ({ ...r, record_date: date })), date) });
  const none = { close_month_acct_bal_amt: 'null', begin_year_acct_bal_amt: 'null' };
  const years = [year(2027, '2027-09-30'), year(2028, '2028-09-30', { close_month_acct_bal_amt: 'null' }), year(2029, '2029-09-30', none), year(2030, '2030-09-30', { begin_year_acct_bal_amt: '1234567.89' }), year(2031, '2030-10-31')];
  const c = chartsOf(input({ trustFunds: { funds: [], years } }));
  const hi = file('trust.hi.held', c);
  assert.deepEqual([hi.periods, hi.marks], [years.map((y) => y.record_date), { 1: 'never_published', 2: 'never_published' }]);
  assert.equal(entry('trust.hi.held', c).info.facts.at(-1), 'Table 8 of the September 2028 and September 2029 statements prints no holdings for this fund. The September 2030 statement gives $1,234,567.89 at the start of fiscal year 2030.');
  // One such statement; and a next statement that gives no holdings at the start of its year either, which is then not named.
  const one = chartsOf(input({ trustFunds: { funds: [], years: [years[0], year(2028, '2028-09-30', none), year(2029, '2029-09-30', { begin_year_acct_bal_amt: 'null' })] } }));
  assert.equal(entry('trust.hi.held', one).info.facts.at(-1), 'Table 8 of the September 2028 statement prints no holdings for this fund.');
  // The other funds have no gap and say nothing of one; no series anywhere says that no value is published.
  for (const k of ['oasi', 'di', 'smi']) assert.ok(!entry(`trust.${k}.held`, c).info.facts.some((f) => /prints no|no value/.test(f)), k);
  assert.doesNotMatch(JSON.stringify(c.catalog), /No value is published/i);
});

test('the projection link names CBO\'s newest vintage, and its share only where CBO gives one', () => {
  assert.deepEqual(entry('debt.public_budget').projection, { key: 'debt_public', share_key: 'debt_public_share', vintage: '2030-02', label: 'CBO projection, February 2030', assumption: 'if the laws in place then do not change' });
  assert.equal(entry('receipts').projection.share_key, null);
  assert.equal(entry('mts.receipts').projection, null);
  assert.equal(entry('receipts', chartsOf(input({ projections: null }))).projection, null);
});

test('the population: each 1 July from the newest file that has it', () => {
  const p = file('population');
  assert.deepEqual([p.periods, p.values, p.texts], [['2019', '2020', '2021'], [330e6, 331.5e6, 332e6], ['330,000,000', '331,500,000', '332,000,000']]);
  assert.deepEqual(p.refs.map((r) => p.sources[r].code), ['v2020', 'v2030', 'v2030']);
});

test('no BLOCKED code or address: none in the catalog\'s words, and a source pointing at FRED stops the build', () => {
  const text = JSON.stringify({ SERIES, DEFAULT, CATEGORIES });
  for (const b of BLOCKED) assert.ok(!(b.includes('.') ? text.includes(b) : new RegExp(`\\b${b}\\b`).test(text)), b);
  assert.ok(!JSON.stringify(built).includes('fred.stlouisfed.org'));
  const fred = [{ key: '2030-10-30', file: { ...BEA[0].file, url: 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=GDP' } }];
  assert.throws(() => chartsOf(input({ bea: fred })), /names fred\.stlouisfed\.org/);
});

// BLS's monthly series: CPI-U from its saved decades (bls_cpi), the chart series from theirs (bls_series), each month as
// published. Made up: decades 2000, 2020 and 2030 of the chart series are saved and 2010 is not; CPI-U has 2020 and 2030.
const blsFile = (src, key, rows) => ({ key, file: { source: src, url: 'https://api.bls.gov/publicAPI/v1/timeseries/data/', record_date: key, rows } });
const month = (series, year, period, value, footnotes = []) => ({ ...(series ? { series } : {}), year, period, value, footnotes });
const BLS_CPI = [
  blsFile('bls_cpi', '2020', [month(null, '2029', 'M11', '300.1'), month(null, '2029', 'M12', '301.200')]),
  blsFile('bls_cpi', '2030', [month(null, '2030', 'M01', '-', [{ code: 'X', text: 'Data unavailable' }]), month(null, '2030', 'M02', '303.000'), month(null, '2030', 'M03', '304.5', [{ code: 'P', text: 'preliminary' }])]),
];
const BLS_SERIES_FILES = [
  blsFile('bls_series', '2000', [month('LNS14000000', '2009', 'M12', '9.9')]),
  blsFile('bls_series', '2020', [month('CES0000000001', '2029', 'M12', '150000'), month('LNS14000000', '2029', 'M12', '4.0'), month('CUSR0000SA0', '2029', 'M12', '301.000'), month('CUSR0000SA0L1E', '2029', 'M12', '310.000')]),
  blsFile('bls_series', '2030', [month('CES0000000001', '2030', 'M01', '150100.5'), month('CES0000000001', '2030', 'M02', '150200', [{ code: 'P', text: 'preliminary' }]), month('LNS14000000', '2030', 'M01', '4.1'), month('CUSR0000SA0', '2030', 'M01', '302.000'), month('CUSR0000SA0L1E', '2030', 'M01', '311.000')]),
];

test('BLS: each month as published in its saved decade, a preliminary month marked and an unpublished one a gap; only the decades that run back from the newest without a break', () => {
  const c = chartsOf(input({ bls: BLS_CPI, blsSeries: BLS_SERIES_FILES }));
  const cpi = file('cpi_u_nsa', c), payrolls = file('payrolls', c), unemployment = file('unemployment', c);
  // CPI-U: both decades; January 2030 printed "-" is a gap inside the line; March 2030 is preliminary.
  assert.deepEqual([cpi.period_format, cpi.periods, cpi.values, cpi.texts], ['month', ['2029-11', '2029-12', '2030-01', '2030-02', '2030-03'], [300.1, 301.2, null, 303, 304.5], ['300.1', '301.200', null, '303.000', '304.5']]);
  assert.deepEqual(cpi.marks, { 2: 'never_published', 4: 'preliminary' });
  assert.deepEqual(entry('cpi_u_nsa', c).latest, { period: '2030-03', text: '304.5', value: 304.5, mark: 'preliminary' });
  assert.equal(entry('cpi_u_nsa', c).info.facts.at(-1), 'BLS publishes no value for January 2030: it prints “-” in its place, with the footnote “Data unavailable”.');
  // A footnote that ends a sentence of its own ends the words, with no second full stop.
  const stopped = chartsOf(input({ bls: BLS_CPI.map((f) => ({ ...f, file: { ...f.file, rows: f.file.rows.map((r) => (r.value === '-' ? { ...r, footnotes: [{ code: 'X', text: 'Data unavailable.' }] } : r)) } })), blsSeries: BLS_SERIES_FILES }));
  assert.equal(entry('cpi_u_nsa', stopped).info.facts.at(-1), 'BLS publishes no value for January 2030: it prints “-” in its place, with the footnote “Data unavailable.”');
  // Payrolls are published in thousands: the value is in jobs, worked on the digits.
  assert.deepEqual([payrolls.texts, payrolls.values, payrolls.marks], [['150000', '150100.5', '150200'], [150000000, 150100500, 150200000], { 2: 'preliminary' }]);
  // The chart series' 2000s are not read: 2010 is not saved between them and 2020.
  assert.deepEqual(unemployment.periods, ['2029-12', '2030-01']);
  // Each point's source: the saved decade it is in, and a request that names only its series and returns its year.
  const src = payrolls.sources[payrolls.refs[1]];
  assert.deepEqual([src.source, src.raw_path, src.code, src.page, src.request, src.scale, src.published_as], ['bls_series', 'data/raw/bls_series/2030.json', 'CES0000000001', 'https://data.bls.gov/timeseries/CES0000000001', { method: 'POST', url: 'https://api.bls.gov/publicAPI/v1/timeseries/data/', body: { seriesid: ['CES0000000001'], startyear: '2030', endyear: '2030' } }, 1e3, 'thousands of persons']);
  assert.deepEqual(cpi.sources.map((x) => [x.source, x.raw_path, x.request.body.seriesid[0]]), [['bls_cpi', 'data/raw/bls_cpi/2020.json', 'CUUR0000SA0'], ['bls_cpi', 'data/raw/bls_cpi/2030.json', 'CUUR0000SA0']]);
  // BLS's series are its own: one compiler, BLS; months, not dates, even for a rate; an index and a count offer an index and a
  // change from a year earlier, a percentage neither.
  const u = entry('unemployment', c), p = entry('payrolls', c), i = entry('cpi_u_nsa', c);
  assert.deepEqual([u.publisher_short, u.origin, u.compilers.map((x) => x.publisher_short), u.kind, unemployment.period_format, u.axis, u.transforms], ['BLS', 'publisher', ['BLS'], 'rate', 'month', 'percent:of_labor_force', ['published']]);
  assert.deepEqual([p.axis, p.transforms, p.unit.scale, i.axis, i.transforms, i.unit.base], ['persons:sa', ['published', 'index', 'yoy'], 1e3, 'index:1982-1984=100', ['published', 'index', 'yoy'], '1982-1984=100']);
  assert.equal(file('cpi_u_nsa', c).fiscal_years, undefined);
  // A series with no month in the saved decades is not listed; the default chart is, beside BLS's series.
  assert.equal(entry('job_openings', c), undefined);
  // Job openings are a count on the month's last business day: a level (a stock), keyed by its month as BLS gives it, so its
  // point belongs at the month's end, not its middle; its words say so.
  const openings = chartsOf(input({ blsSeries: [blsFile('bls_series', '2030', [month('JTS000000000000000JOL', '2030', 'M01', '7000')])] }));
  const o = entry('job_openings', openings);
  assert.deepEqual([o.kind, o.frequency, file('job_openings', openings).period_format, file('job_openings', openings).periods], ['stock', 'month', 'month', ['2030-01']]);
  assert.match(o.measure, /on the last business day of the month/);
  assert.ok(o.info.facts.some((f) => /last business day of the month, not over the whole month.*sits at the month's end/.test(f)), o.info.facts.join(' | '));
  defaultListed(c, 'with BLS');
  assert.deepEqual(c.catalog.categories.map((x) => x.key).filter((k) => ['prices', 'jobs'].includes(k)), ['prices', 'jobs']);
  // The newest download of a decade a series uses is when it was updated.
  assert.equal(entry('payrolls', chartsOf(input({ bls: BLS_CPI, blsSeries: BLS_SERIES_FILES, downloaded: (path) => (path.endsWith('bls_series/2030.json') ? '2030-04-04T10:00:00.000Z' : '2030-01-01T10:00:00.000Z') }))).updated, '2030-04-04');
});

// BEA's quarterly chart series (bea_series): real GDP, its growth and the GDP price index, read from the same file as GDP and
// saved one file per release. Made up: two releases, of which only the newest is read.
const beaSeriesFile = (key, rows) => ({ key, file: { source: 'bea_series', url: 'https://apps.bea.gov/national/Release/TXT/NipaDataQ.txt', record_date: key, rows } });
const quarter = (series, period, value) => ({ series, period, value });
const BEA_SERIES_FILES = [
  beaSeriesFile('2030-09-25', [quarter('A191RX', '2029Q3', '900'), quarter('A191RL', '2029Q3', '9.9'), quarter('A191RD', '2029Q3', '99.000')]),
  beaSeriesFile('2030-10-30', [quarter('A191RX', '2029Q3', '1,000'), quarter('A191RX', '2029Q4', '1,004.5'), quarter('A191RL', '2029Q3', '-0.6'), quarter('A191RL', '2029Q4', '1.8'), quarter('A191RD', '2029Q3', '101.000'), quarter('A191RD', '2029Q4', '101.512')]),
];

test('BEA: each quarter as published in the newest release of the chart series, with its scale, its table and a request; growth below zero offers no index; the price index is a price; the words name only what is listed', () => {
  const c = chartsOf(input({ beaSeries: BEA_SERIES_FILES }));
  const real = file('gdp_real', c), growth = file('gdp_growth', c), deflator = file('gdp_deflator', c);
  // Quarters, each from the newest release, as published: millions of chained dollars, a percentage, an index.
  assert.deepEqual([real.period_format, real.periods, real.texts, real.values], ['quarter', ['2029-Q3', '2029-Q4'], ['1,000', '1,004.5'], [1e9, 1004.5e6]]);
  assert.deepEqual([growth.period_format, growth.periods, growth.values, deflator.values], ['quarter', ['2029-Q3', '2029-Q4'], [-0.6, 1.8], [101, 101.512]]);
  const src = real.sources[real.refs[0]];
  assert.deepEqual([src.source, src.raw_path, src.table, src.line, src.code, src.date, src.request, src.published_as, src.scale], ['bea_series', 'data/raw/bea_series/2030-10-30.json', '1.1.6', '1', 'A191RX', '2030-10-30', { method: 'GET', url: 'https://apps.bea.gov/national/Release/TXT/NipaDataQ.txt', body: null }, 'millions of chained 2017 dollars', 1e6]);
  assert.deepEqual([growth.sources[0].table, deflator.sources[0].table, deflator.sources[0].code], ['1.1.1', '1.1.9', 'A191RD']);
  // Each is BEA's own: one compiler; the axes and units of the schema; a change that goes below zero offers no transform.
  const r = entry('gdp_real', c), g = entry('gdp_growth', c), d = entry('gdp_deflator', c);
  for (const s of [r, g, d]) assert.deepEqual([s.origin, s.publisher_short, s.compilers.map((x) => x.publisher_short), s.frequency, s.converts, s.revision.rule, s.updated], ['publisher', 'BEA', ['BEA'], 'quarter', [], 'revised_by_publisher', '2030-10-01'], s.id);
  assert.deepEqual([r.axis, r.unit.key, r.kind, r.transforms, r.crosses_zero, r.fred_id], ['usd_chained_2017:flow:quarter:saar', 'usd_chained_2017', 'flow', ['published', 'index', 'yoy'], false, 'GDPC1']);
  assert.deepEqual([g.axis, g.kind, g.transforms, g.crosses_zero, g.fred_id], ['percent:change_saar', 'rate', ['published'], true, 'A191RL1Q225SBEA']);
  assert.deepEqual([d.axis, d.category, d.unit.base, d.transforms, d.fred_id], ['index:2017=100', 'prices', '2017=100', ['published', 'index', 'yoy'], 'GDPDEF']);
  // GDP itself, and every amount converted with it, are as without them.
  for (const id of ['gdp', 'gdp.quarterly']) assert.deepEqual(file(id, c), file(id), id);
  // The words of a category, and of a series' "not the same as", name only series that are listed.
  const info = (key, x = built) => x.catalog.categories.find((k) => k.key === key)?.info;
  assert.equal(info('economy'), 'The size of the economy: the Bureau of Economic Analysis\'s GDP, and OMB\'s before fiscal year 1948.');
  assert.equal(info('economy', c), 'The size of the economy: the Bureau of Economic Analysis\'s GDP, and OMB\'s before fiscal year 1948. How fast the economy grows: BEA\'s real GDP, with the effect of price changes taken out, and its change from the quarter before.');
  assert.equal(info('prices', c), 'The prices of everything produced in the United States (the GDP implicit price deflator), as the Bureau of Economic Analysis publishes them.');
  const both = chartsOf(input({ beaSeries: BEA_SERIES_FILES, bls: BLS_CPI, blsSeries: BLS_SERIES_FILES }));
  assert.equal(info('prices', both), 'Consumer prices, as the Bureau of Labor Statistics publishes them. The prices of everything produced in the United States (the GDP implicit price deflator), as the Bureau of Economic Analysis publishes them.');
  // A191RD is BEA's implicit price deflator (Table 1.1.9), not what BEA calls its GDP price index (A191RG, Table 1.1.4): no
  // word of the series or its category gives it that name.
  assert.deepEqual([d.code, d.title, d.short], ['A191RD', 'GDP implicit price deflator', 'GDP deflator']);
  assert.doesNotMatch(JSON.stringify([d, info('prices', both)]), /GDP price index/);
  assert.equal(info('prices', chartsOf(input({ bls: BLS_CPI, blsSeries: BLS_SERIES_FILES }))), 'Consumer prices, as the Bureau of Labor Statistics publishes them.');
  assert.deepEqual(entry('gdp.quarterly', c).info.not_the_same_as.map((n) => n.id), ['gdp', 'gdp_real']);
  assert.deepEqual(entry('gdp.quarterly').info.not_the_same_as.map((n) => n.id), ['gdp']);
  // A series the newest release has no line of is not listed, nor its category when it is the only one.
  const lacking = chartsOf(input({ beaSeries: [beaSeriesFile('2030-10-30', BEA_SERIES_FILES[1].file.rows.filter((x) => x.series !== 'A191RD'))] }));
  assert.deepEqual(['gdp_real', 'gdp_growth', 'gdp_deflator'].map((id) => Boolean(entry(id, lacking))), [true, true, false]);
  assert.equal(info('prices', lacking), undefined);
  // Without them, none is listed.
  assert.ok(!built.catalog.series.some((s) => ['gdp_real', 'gdp_growth', 'gdp_deflator'].includes(s.id)));
});

// Treasury's daily yields (ust_yields, ust_real_yields), each day as published in its curve's file for its calendar year, and the
// two spreads calculated from them. Made up: the last two business days of 1999 and the first two of 2000 of the nominal curve,
// with no 2-year yield printed on 31 December 1999 and a 10-year written to one decimal; the first two of 2000 of the real
// curve, one below zero.
const yieldFile = (src, key, rows) => ({ key, file: { source: src, url: yieldsUrl(src, key), record_date: key, rows } });
const day = (date, tenor, text) => ({ date, tenor, text });
const YIELDS = {
  ust_yields: [
    yieldFile('ust_yields', '1999', [day('1999-12-30', '3 Mo', '5.30'), day('1999-12-30', '2 Yr', '6.20'), day('1999-12-30', '10 Yr', '6.40'), day('1999-12-31', '3 Mo', '5.33'), day('1999-12-31', '2 Yr', ''), day('1999-12-31', '10 Yr', '6.45')]),
    yieldFile('ust_yields', '2000', [day('2000-01-03', '3 Mo', '5.48'), day('2000-01-03', '2 Yr', '6.30'), day('2000-01-03', '10 Yr', '6.58'), day('2000-01-04', '3 Mo', '5.43'), day('2000-01-04', '2 Yr', '6.10'), day('2000-01-04', '10 Yr', '6.0')]),
  ],
  ust_real_yields: [yieldFile('ust_real_yields', '2000', [day('2000-01-03', '10 YR', '4.30'), day('2000-01-04', '10 YR', '-0.25')])],
};
const partsOf = (id, c) => entry(id, c).parts.map((p) => c.files.find((f) => f.path === p.file)?.data);

test('Treasury\'s yields: each day as published, in one file per decade with its own sources; a day printed blank is a gap; the spreads on the days both yields are published, worked on the digits, with both texts as inputs', () => {
  const c = chartsOf(input({ yields: YIELDS }));
  // One file per decade, each with the days of its decade and its own sources: each point's request is its year's file.
  assert.deepEqual(entry('yield_10y', c).parts, [{ from: '1999-12-30', to: '1999-12-31', file: 'charts/series/yield_10y/1990.json' }, { from: '2000-01-03', to: '2000-01-04', file: 'charts/series/yield_10y/2000.json' }]);
  const [nineties, noughties] = partsOf('yield_10y', c);
  assert.deepEqual([nineties.period_format, nineties.periods, nineties.texts, nineties.values, noughties.texts, noughties.values], ['date', ['1999-12-30', '1999-12-31'], ['6.40', '6.45'], [6.4, 6.45], ['6.58', '6.0'], [6.58, 6]]);
  for (const [part, year] of [[nineties, '1999'], [noughties, '2000']]) {
    assert.deepEqual(part.refs, [0, 0]);
    assert.deepEqual(part.sources.map((s) => [s.source, s.column, s.code, s.raw_path, s.request]), [['ust_yields', '10 Yr', '10 Yr', `data/raw/ust_yields/${year}.json`, { method: 'GET', url: yieldsUrl('ust_yields', year), body: null }]]);
  }
  assert.ok(!c.files.some((f) => f.path === 'charts/series/yield_10y.json'));
  // A day Treasury printed with no 2-year yield is a gap inside the line, and its words say so.
  const twoYear = partsOf('yield_2y', c)[0];
  assert.deepEqual([twoYear.values, twoYear.texts, twoYear.marks], [[6.2, null], ['6.20', null], { 1: 'never_published' }]);
  const blank = 'Treasury\'s yield curve files print no “2 Yr” value for 31 December 1999.';
  assert.equal(entry('yield_2y', c).info.facts.at(-1), blank);
  // Where the Board's H.15 gives the same maturity's yield on that day, the words give it too, as H.15 publishes it; a day H.15 marks
  // ND (no data) is not named.
  const h15 = (text) => ({ H15: { parts: [], rows: [{ series: 'RIFLGFCY02_N.B', date: '1999-12-30', text: '6.20' }, { series: 'RIFLGFCY02_N.B', date: '1999-12-31', text }] } });
  assert.equal(entry('yield_2y', chartsOf(input({ yields: YIELDS, fed: h15('6.24') }))).info.facts.at(-1), `${blank} The Federal Reserve Board's H.15 gives 6.24 percent at that maturity on 31 December 1999.`);
  assert.equal(entry('yield_2y', chartsOf(input({ yields: YIELDS, fed: h15('ND') }))).info.facts.at(-1), blank);
  // The spreads: only the days both yields are published; each value the first text minus the second, on the digits (6.40
  // minus 6.20 is 0.2, which subtracting the numbers does not give), with both texts as inputs and both sources listed.
  const spread = partsOf('spread_10y_2y', c), all = spread.flatMap((p) => p.periods);
  assert.deepEqual([all, spread.flatMap((p) => p.values), spread.flatMap((p) => p.texts)], [['1999-12-30', '2000-01-03', '2000-01-04'], [0.2, 0.28, -0.1], [null, null, null]]);
  assert.notEqual(6.4 - 6.2, 0.2);
  assert.deepEqual(spread[1].inputs, { 0: [['yield_10y', '2000-01-03', '6.58'], ['yield_2y', '2000-01-03', '6.30']], 1: [['yield_10y', '2000-01-04', '6.0'], ['yield_2y', '2000-01-04', '6.10']] });
  assert.deepEqual(spread[1].sources.map((s) => s.column), ['10 Yr', '2 Yr']);
  const breakeven = partsOf('breakeven_10y', c);
  assert.deepEqual([entry('breakeven_10y', c).parts.map((p) => p.file), breakeven[0].periods, breakeven[0].values], [['charts/series/breakeven_10y/2000.json'], ['2000-01-03', '2000-01-04'], [2.28, 6.25]]);
  assert.deepEqual(breakeven[0].sources.map((s) => [s.source, s.column]), [['ust_yields', '10 Yr'], ['ust_real_yields', '10 YR']]);
  assert.deepEqual([difference('6.0', '6.10'), difference('-0.25', '0.5'), difference('4.30', '-0.25'), difference('1', '1.00')], [-0.1, -0.75, 4.55, 0]);
  // What each is: Treasury's own daily yields on the axis of the average rates, or a calculated spread on an axis of its own.
  for (const id of ['yield_3m', 'yield_2y', 'yield_10y', 'real_yield_10y']) {
    const s = entry(id, c);
    assert.deepEqual([s.origin, s.publisher_short, s.category, s.frequency, s.kind, s.axis, s.transforms, s.converts, s.calc], ['publisher', 'Treasury', 'market', 'day', 'rate', 'percent:interest', ['published'], [], null], id);
  }
  assert.equal(entry('rates.marketable', c).axis, entry('yield_10y', c).axis);
  // Treasury's averages of total marketable and total interest-bearing debt leave out TIPS and Floating Rate Notes, as Fiscal
  // Data says of both: each says so in its title, its measure and its facts. The averages of a single kind of security say
  // nothing of it.
  for (const [id, of] of [['rates.total', 'all interest-bearing debt'], ['rates.marketable', 'all marketable securities']]) {
    const r = entry(id, c);
    assert.match(r.title, /\(excl\. TIPS and FRNs\)$/, id);
    assert.match(r.measure, /other than TIPS and Floating Rate Notes/, id);
    assert.match(r.info.what, /leaves out Treasury Inflation-Protected Securities \(TIPS\) and Floating Rate Notes \(FRNs\)/, id);
    assert.ok(r.info.facts.some((f) => f.startsWith(`Treasury's average for ${of} leaves out Treasury Inflation-Protected Securities (TIPS) and Floating Rate Notes (FRN)`)), id);
  }
  for (const id of ['rates.bills', 'rates.notes', 'rates.tips']) assert.doesNotMatch(JSON.stringify([entry(id, c).title, entry(id, c).measure, entry(id, c).info]), /leaves out|excl\./, id);
  for (const id of ['spread_10y_2y', 'breakeven_10y']) {
    const s = entry(id, c);
    assert.deepEqual([s.origin, s.publisher_short, s.frequency, s.axis, s.unit.key, s.fred_id, s.transforms], ['calculated', 'OpenGov', 'day', 'percentage_points:spread', 'percentage_points', null, ['published']], id);
    assert.match(s.calc.how, /on days both are published$/);
  }
  assert.deepEqual(entry('spread_10y_2y', c).calc.from, ['yield_10y', 'yield_2y']);
  assert.deepEqual([entry('real_yield_10y', c).crosses_zero, entry('spread_10y_2y', c).crosses_zero, entry('yield_10y', c).crosses_zero], [true, true, false]);
  // The 3-month yield says what it is, and what it is not.
  const bill = entry('yield_3m', c);
  assert.match(bill.info.what, /bond-equivalent/);
  assert.deepEqual(bill.info.not_the_same_as.map((n) => [n.id, n.title]), [[null, 'FRED\'s TB3MS'], ['rates.bills', 'Average interest rate on Treasury bills']]);
  assert.deepEqual([bill.code, bill.fred_id, entry('real_yield_10y', c).code, entry('real_yield_10y', c).fred_id], ['3 Mo', 'DGS3MO', '10 YR', 'DFII10']);
  // The default chart is listed beside the yields.
  defaultListed(c, 'with the yields');
  // The category's words name only what is listed: without the real curve, no inflation-protected yield.
  const words = (x) => x.catalog.categories.find((k) => k.key === 'market')?.info;
  assert.match(words(c), /^What new Treasury securities yield .*\. The yield above inflation on Treasury Inflation-Protected Securities.*\. Differences between them, calculated by OpenGov\.$/);
  const nominal = chartsOf(input({ yields: { ust_yields: YIELDS.ust_yields } }));
  assert.deepEqual(['real_yield_10y', 'breakeven_10y', 'spread_10y_2y'].map((id) => Boolean(entry(id, nominal))), [false, false, true]);
  assert.doesNotMatch(words(nominal), /Inflation-Protected/);
  // Without them, none is listed, nor the category.
  assert.equal(built.catalog.categories.some((k) => k.key === 'market'), false);
});

test('phase 2: BEA’s monthly series each month as published in the newest release; the Board’s each value as its release’s saved file gives it, a series over a month keyed by the month and a level at its date, a day with no value a gap or, in a daily series, no point; Treasury’s cash one closing balance a day across the account’s names; the new categories, and words that name only what is listed', () => {
  const monthly = (key, rows) => ({ key, file: { url: 'https://apps.bea.gov/national/Release/TXT/NipaDataM.txt', rows } });
  const BEA_MONTHLY = [
    monthly('2030-09-25', [{ series: 'DPCERG', period: '2030M07', value: '99.000' }]),
    monthly('2030-10-30', [
      { series: 'DPCERG', period: '2030M08', value: '130.101' }, { series: 'DPCERG', period: '2030M09', value: '130.202' },
      { series: 'A229RX', period: '2030M08', value: '51,234' }, { series: 'A229RX', period: '2030M09', value: '51,301' },
      { series: 'A072RC', period: '2030M08', value: '-0.4' }, { series: 'A072RC', period: '2030M09', value: '3.9' },
    ]),
  ];
  const header = (release, name) => {
    const p = FED_DDP[release].series.find((x) => x.name === name);
    return { identifier: `${release}/${p.dataset}/${name}`, dataset: p.dataset, series: name, short: name, description: p.description, unit: p.unit, multiplier: p.multiplier, frequency: p.frequency };
  };
  // A saved file of a release: its key (the release, or for a daily series the release and the year), and the rows and request
  // of the data file prepared on `prepared`. The build hands each release over as { parts, rows }.
  const part = (key, rows, prepared = '2030-10-29T16:40:03') => {
    const name = key.split('/')[0];
    return { key, file: { url: FED_DDP[name].file, request: { url: FED_DDP[name].file, prepared, series: [...new Set(rows.map((r) => r.series))].map((s) => header(name, s)) }, rows } };
  };
  const release = (...parts) => ({ parts, rows: parts.flatMap((p) => p.file.rows) });
  const FED = {
    H15: release(part('H15', [{ series: 'RIFSPFF_N.M', date: '2030-08-31', text: '4.33' }, { series: 'RIFSPFF_N.M', date: '2030-09-30', text: '4.08' }]), part('H15/2030', [{ series: 'RIFLGFCY10_N.B', date: '2030-09-30', text: '4.10' }])),
    H41: release(part('H41', [{ series: 'RESPPLLOP_N.WW', date: '2030-09-17', text: '-1200' }, { series: 'RESPPLLOP_N.WW', date: '2030-09-24', text: 'NA' }, { series: 'RESPPLLOP_N.WW', date: '2030-10-01', text: '-1100' }])),
    H6: release(part('H6', [{ series: 'M2.M', date: '2030-08-31', text: '24001.5' }, { series: 'M2.M', date: '2030-09-30', text: '24010.0' }])),
    // A daily series in a file per year: the year before last prepared on another day, which its points' source keeps.
    H10: release(part('H10/2029', [{ series: 'JRXWTFB_N.B', date: '2029-12-31', text: '119.9' }], '2030-01-08T16:40:03'), part('H10/2030', [{ series: 'JRXWTFB_N.B', date: '2030-09-29', text: '120.1234' }, { series: 'JRXWTFB_N.B', date: '2030-09-30', text: 'ND' }, { series: 'JRXWTFB_N.B', date: '2030-10-01', text: '120.5' }])),
    // A quarterly ratio, dated by the last day of each quarter.
    DSR: release(part('DSR', [{ series: 'DSR_RATIO', date: '2030-03-31', text: '11.250000' }, { series: 'DSR_RATIO', date: '2030-06-30', text: '11.111439' }])),
  };
  const day = (d, account_type, line, open, close) => ({ record_date: d, account_type, open_today_bal: open, close_today_bal: close, src_line_nbr: String(line) });
  const DTS = [
    { key: '2021', file: { rows: [day('2021-09-30', 'Federal Reserve Account', 1, '1', '215000'), day('2021-09-30', 'Short-Term Cash Investments (Table V)', 3, '0', '0')] } },
    { key: '2022', file: { rows: [day('2022-04-15', 'Treasury General Account (TGA)', 1, '1', '950000'), day('2022-04-18', 'Treasury General Account (TGA) Opening Balance', 1, '950000', 'null'), day('2022-04-18', 'Treasury General Account (TGA) Closing Balance', 4, '960000', 'null')] } },
  ];
  const c = chartsOf(input({ beaMonthly: BEA_MONTHLY, fed: FED, dts: DTS }));
  const pointsOf = (id) => { const f = file(id, c); return f.periods.map((p, i) => [p, f.values[i], f.texts[i], f.marks[i] ?? null]); };

  // BEA's monthly series: the newest release only, each month keyed YYYY-MM, its text as published, chained dollars with BEA's commas.
  assert.deepEqual(pointsOf('pce_price'), [['2030-08', 130.101, '130.101', null], ['2030-09', 130.202, '130.202', null]]);
  assert.deepEqual(pointsOf('real_dpi_per_person'), [['2030-08', 51234, '51,234', null], ['2030-09', 51301, '51,301', null]]);
  assert.equal(entry('pce_core', c), undefined, 'a series the release has no line of is not listed');
  assert.deepEqual([entry('saving_rate', c).crosses_zero, entry('saving_rate', c).transforms, entry('saving_rate', c).axis], [true, ['published'], 'percent:of_disposable_income']);
  assert.deepEqual(file('pce_price', c).sources.map((s) => [s.source, s.table, s.line, s.code, s.date, s.raw_path]), [['bea_series_monthly', '2.8.4', '1', 'DPCERG', '2030-10-30', 'data/raw/bea_series_monthly/2030-10-30.json']]);
  // The Board's: the fed funds rate keyed by month; a weekly level at its Wednesday, NA a gap; M2 in billions; a daily index without
  // the day marked ND; H.15's Treasury yields not drawn at all.
  assert.deepEqual(pointsOf('fed_funds'), [['2030-08', 4.33, '4.33', null], ['2030-09', 4.08, '4.08', null]]);
  assert.deepEqual(pointsOf('fed_remittances'), [['2030-09-17', -1200e6, '-1200', null], ['2030-09-24', null, null, 'never_published'], ['2030-10-01', -1100e6, '-1100', null]]);
  assert.deepEqual(pointsOf('m2'), [['2030-08', 24001.5e9, '24001.5', null], ['2030-09', 24010e9, '24010.0', null]]);
  const dollar = c.files.filter((f) => f.data.id === 'dollar_index').map((f) => f.data);
  assert.deepEqual(dollar.flatMap((f) => f.periods.map((p, i) => [p, f.values[i], f.texts[i]])), [['2029-12-31', 119.9, '119.9'], ['2030-09-29', 120.1234, '120.1234'], ['2030-10-01', 120.5, '120.5']]);
  // Each point's source is the saved file of its year, dated the day the Board prepared the data file that file's rows were taken from.
  const dollarSources = entry('dollar_index', c).parts.map((p) => c.files.find((f) => f.path === p.file).data).flatMap((f) => f.refs.map((r) => f.sources[r])).map((s) => [s.raw_path, s.date]);
  assert.deepEqual(dollarSources, [['data/raw/fed_ddp/H10/2029.json', '2030-01-08'], ['data/raw/fed_ddp/H10/2030.json', '2030-10-29'], ['data/raw/fed_ddp/H10/2030.json', '2030-10-29']]);
  // The debt service ratio: a quarter keyed YYYY-Qn, its text as published to six decimals; a percent of income, on an axis of its own.
  assert.deepEqual(pointsOf('debt_service'), [['2030-Q1', 11.25, '11.250000', null], ['2030-Q2', 11.111439, '11.111439', null]]);
  assert.deepEqual([entry('debt_service', c).axis, entry('debt_service', c).kind, entry('debt_service', c).frequency, entry('debt_service', c).unit.adjustment, entry('debt_service', c).transforms, entry('debt_service', c).fred_id, file('debt_service', c).period_format], ['percent:debt_service_of_income', 'rate', 'quarter', 'seasonally adjusted', ['published'], 'TDSP', 'quarter']);
  assert.deepEqual(file('debt_service', c).sources.map((s) => [s.source, s.code, s.request.url, s.page, s.raw_path]), [['fed_ddp', 'DSR/DSR/DSR_RATIO', FED_DDP.DSR.file, FED_DDP.DSR.page, 'data/raw/fed_ddp/DSR.json']]);
  assert.equal(c.catalog.series.some((s) => s.code === 'RIFLGFCY10_N.B'), false);
  assert.deepEqual(file('fed_funds', c).sources.map((s) => [s.source, s.code, s.request.url, s.raw_path, s.date, s.published_as]), [['fed_ddp', 'H15/H15/RIFSPFF_N.M', FED_DDP.H15.file, 'data/raw/fed_ddp/H15.json', '2030-10-29', 'percent']]);
  assert.deepEqual([entry('dollar_index', c).axis, entry('dollar_index', c).parts.map((p) => p.file), entry('m2', c).unit.scale, entry('fed_remittances', c).publisher_short], ['index:2006-01=100', ['charts/series/dollar_index/2020.json', 'charts/series/dollar_index/2030.json'], 1e9, 'Fed Board']);
  assert.equal(AXIS_FORM.test('index:2006-01=100') && !AXIS_FORM.test('index:2006-1=100'), true);
  // Treasury's cash: one point a day, whichever name and column Table I gave the account; a request for that name's year.
  assert.deepEqual(pointsOf('treasury_cash'), [['2021-09-30', 215000e6, '215000', null], ['2022-04-15', 950000e6, '950000', null], ['2022-04-18', 960000e6, '960000', null]]);
  const cash = c.files.filter((f) => f.data.id === 'treasury_cash').map((f) => f.data);
  assert.deepEqual(cash.flatMap((f) => f.refs.map((r) => [f.sources[r].code, f.sources[r].column])), [['Federal Reserve Account', 'close_today_bal'], ['Treasury General Account (TGA)', 'close_today_bal'], ['Treasury General Account (TGA) Closing Balance', 'open_today_bal']]);
  assert.ok(cash.every((f) => f.sources.every((s) => s.request.url.includes(`account_type:eq:${s.code.replace(/ /g, '%20')}`) && s.request.url.includes(`&fields=record_date,account_type,${s.column}`))));
  // The categories: households, the Federal Reserve, trade, each with words naming only the series listed.
  const cat = (key) => c.catalog.categories.find((x) => x.key === key);
  assert.deepEqual(c.catalog.categories.map((x) => x.key), CATEGORIES.map((x) => x.key).filter((k) => c.catalog.series.some((s) => s.category === k)));
  assert.match(cat('fed').info, /^The interest rate the Federal Reserve steers\. What it holds, and what it owes the Treasury from its earnings, each Wednesday\. The money people hold \(the money stock M2\)\. Each as the Federal Reserve Board publishes it\.$/);
  assert.match(cat('households').info, /^What people have to spend after taxes/);
  assert.doesNotMatch(cat('households').info, /credit cards/);
  assert.match(cat('households').info, /[Hh]ow much of their income after taxes goes to the payments due on their debts each quarter, as the Federal Reserve Board measures it/);
  assert.match(cat('prices').info, /personal consumption expenditures/);
  assert.match(cat('debt').info, /[Tt]he cash Treasury holds at the Federal Reserve/);
  assert.doesNotMatch(cat('economy').info, /factories/);
  assert.doesNotMatch(built.catalog.categories.find((x) => x.key === 'debt').info, /cash Treasury holds/);
  assert.deepEqual(['households', 'fed', 'trade'].map((k) => built.catalog.categories.some((x) => x.key === k)), [false, false, false]);
});

test('P8: the Census Bureau’s indicators each period as their release’s saved data set gives it, a month keyed YYYY-MM and a quarter YYYY-Qn, NA a gap; Table H-5’s median income each year in current dollars, the first of a year it gives twice and the other named; FHFA’s index each month, a month with no value a gap; units and axes of their own; and categories whose words name only what is listed', () => {
  const release = (program, rows) => ({ url: CENSUS_INDICATORS[program].file, request: { url: CENSUS_INDICATORS[program].file, updated: 'Tuesday, 17-Nov-30 07:30:44 EST', series: [] }, rows });
  const INDICATORS = {
    MARTS: release('MARTS', [{ series: '44X72/SM/US/SA', period: 'Sep-2030', text: '748220' }, { series: '44X72/SM/US/SA', period: 'Oct-2030', text: 'NA' }, { series: '44X72/SM/US/SA', period: 'Nov-2030', text: '750001' }]),
    RESCONST: release('RESCONST', [{ series: 'ASTARTS/TOTAL/US/SA', period: 'Oct-2030', text: '1309' }]),
    HV: release('HV', [{ series: 'RATE/HOR/US/NSA', period: 'Q2-2030', text: '65.0' }, { series: 'RATE/HOR/US/NSA', period: 'Q3-2030', text: '65.5' }]),
    FTD: release('FTD', [{ series: 'BOPGS/BAL/US/SA', period: 'Sep-2030', text: '-104535' }, { series: 'BOPGS/BAL/US/SA', period: 'Oct-2030', text: '-120267' }]),
  };
  const INCOME = { url: SOURCES.census_income.url, request: { base_year: '2030', last_modified: 'Sun, 15 Sep 2030 14:07:32 GMT' }, rows: [
    { row: 10, label: '2030', year: '2030', estimate: 1, median: '90000', median_real: '90000' },
    { row: 11, label: '2029 (40)', year: '2029', estimate: 1, median: '88000', median_real: '89000' },
    { row: 12, label: '2029', year: '2029', estimate: 2, median: '87500', median_real: '88500' },
  ] };
  const FHFA = { url: SOURCES.fhfa_hpi.url, rows: [{ yr: '2030', period: '8', index_nsa: '450.14', index_sa: '444.26' }, { yr: '2030', period: '9', index_nsa: '448.99', index_sa: '' }, { yr: '2030', period: '10', index_nsa: '449.00', index_sa: '444.50' }] };
  const c = chartsOf(input({ indicators: INDICATORS, income: INCOME, fhfa: FHFA }));
  const pointsOf = (id) => { const f = file(id, c); return f.periods.map((p, i) => [p, f.values[i], f.texts[i], f.marks[i] ?? null]); };

  // The Census Bureau's: a month keyed YYYY-MM, a quarter YYYY-Qn, each value scaled from its unit as published; NA a gap.
  assert.deepEqual(pointsOf('retail_sales'), [['2030-09', 748220e6, '748220', null], ['2030-10', null, null, 'never_published'], ['2030-11', 750001e6, '750001', null]]);
  assert.deepEqual(pointsOf('housing_starts'), [['2030-10', 1309000, '1309', null]]);
  assert.deepEqual(pointsOf('homeownership_rate'), [['2030-Q2', 65, '65.0', null], ['2030-Q3', 65.5, '65.5', null]]);
  assert.deepEqual(pointsOf('trade_balance'), [['2030-09', -104535e6, '-104535', null], ['2030-10', -120267e6, '-120267', null]]);
  assert.deepEqual(file('retail_sales', c).sources.map((s) => [s.source, s.table, s.code, s.date, s.request.url, s.raw_path, s.published_as, s.scale]), [['census_indicators', 'MARTS', 'MARTS/44X72/SM/US/SA', '2030-11-17', CENSUS_INDICATORS.MARTS.file, 'data/raw/census_indicators/MARTS.json', 'millions of dollars', 1e6]]);
  assert.deepEqual(['retail_sales', 'housing_starts', 'homeownership_rate', 'trade_balance'].map((id) => [entry(id, c).axis, entry(id, c).unit.key, entry(id, c).kind, entry(id, c).publisher_short, entry(id, c).transforms]), [
    ['usd:flow:month:sa', 'usd', 'flow', 'Census', ['published', 'index', 'yoy']],
    ['housing_units:flow:month:saar', 'housing_units', 'flow', 'Census', ['published', 'index', 'yoy']],
    ['percent:of_occupied_homes', 'percent', 'rate', 'Census', ['published']],
    ['usd:flow:month:sa', 'usd', 'flow', 'Census', ['published']],
  ]);
  assert.equal(entry('trade_balance', c).crosses_zero, true);
  // Table H-5: each year in current dollars, oldest first; of a year given twice the first, and the other named in the facts.
  assert.deepEqual(pointsOf('median_income'), [['2029', 88000, '88000', null], ['2030', 90000, '90000', null]]);
  assert.ok(entry('median_income', c).info.facts.includes('The Census Bureau\'s table gives 2029 twice, estimated two ways that its footnotes explain: "2029 (40)", $88,000, and "2029", $87,500. The line takes the first, as the table lists it.'));
  assert.deepEqual(file('median_income', c).refs.map((r) => file('median_income', c).sources[r]).map((s) => [s.source, s.table, s.row, s.column, s.date, s.raw_path]), [['census_income', 'H-5', 11, 'Median income, Current dollars', '2030-09-15', 'data/raw/census_income.json'], ['census_income', 'H-5', 10, 'Median income, Current dollars', '2030-09-15', 'data/raw/census_income.json']]);
  assert.deepEqual([entry('median_income', c).axis, entry('median_income', c).kind, entry('median_income', c).frequency], ['usd:average', 'average', 'year']);
  // FHFA's: the seasonally adjusted index each month; a month with none a gap.
  assert.deepEqual(pointsOf('house_prices'), [['2030-08', 444.26, '444.26', null], ['2030-09', null, null, 'never_published'], ['2030-10', 444.5, '444.50', null]]);
  assert.deepEqual([entry('house_prices', c).axis, entry('house_prices', c).publisher_short, file('house_prices', c).sources[0].column, file('house_prices', c).sources[0].request.url], ['index:1991-01=100', 'FHFA', 'index_sa', SOURCES.fhfa_hpi.url]);
  assert.deepEqual(['usd:average', 'housing_units:flow:month:saar', 'housing_units:average', 'usd_chained_2017:average'].map((a) => AXIS_FORM.test(a)), [true, true, false, false]);

  // The categories' words name only what is listed: the trade category with the balance alone, here; prices, the economy and
  // households with their new series; and none of it without them.
  const cat = (x, key) => x.catalog.categories.find((k) => k.key === key)?.info ?? '';
  assert.equal(cat(c, 'trade'), 'What the United States sells abroad minus what it buys, goods and services, as the Census Bureau and BEA publish it.');
  assert.match(cat(c, 'prices'), /[Tt]he prices of single-family houses, as the Federal Housing Finance Agency's index measures them each month\.$/);
  assert.match(cat(c, 'economy'), /What stores and restaurants sell each month, as the Census Bureau estimates it\. How many new homes builders start each month/);
  assert.match(cat(c, 'households'), /[Tt]he income of the household in the middle, before taxes, .*\. How many households own the home they live in/);
  const houses = chartsOf(input({ fhfa: FHFA }));
  assert.deepEqual([/stores/.test(cat(houses, 'economy')), houses.catalog.categories.some((k) => k.key === 'trade'), /houses/.test(cat(houses, 'prices'))], [false, false, true]);
  assert.deepEqual(['retail_sales', 'housing_starts', 'homeownership_rate', 'trade_balance', 'median_income', 'house_prices'].map((id) => Boolean(entry(id))), [false, false, false, false, false, false]);
  assert.doesNotMatch(cat(built, 'prices'), /houses/);
});

// --- The views each series may be drawn in, and the default chart (the navigation spec, §5.1) ---

// The made-up budget, debt, rates and holders, with BLS's months, BEA's quarters and Treasury's yields: a catalog with every kind
// of view, and series that lack each.
const many = chartsOf(input({ bls: BLS_CPI, blsSeries: BLS_SERIES_FILES, beaSeries: BEA_SERIES_FILES, yields: YIELDS }));
const PERCENTAGES = ['percent', 'percentage_points'];
// The key of the list in `byKey` that names an id (an axis, or a measure), or null.
const listedIn = (byKey, id) => Object.entries(byKey).find(([, ids]) => ids.includes(id))?.[0] ?? null;

test('views: each series has the views the allow-list gives it, a log scale only where its own data never reach zero and it is no percentage, and words for each view it lacks', () => {
  const kinds = new Set();
  for (const s of many.catalog.series) {
    const v = s.views;
    assert.deepEqual(Object.keys(v), ['years', 'president', 'sum12', 'log', 'why'], s.id);
    // As the allow-list gives it: the axis and measure of Year by year, the measure of By president, 12-month totals.
    const axis = Object.keys(VIEWS.years).find((a) => listedIn(VIEWS.years[a], s.id)) ?? null;
    assert.deepEqual(v.years, axis ? { axis, measure: listedIn(VIEWS.years[axis], s.id) } : null, s.id);
    assert.deepEqual(v.president, listedIn(VIEWS.president, s.id) ? { measure: listedIn(VIEWS.president, s.id) } : null, s.id);
    assert.equal(v.sum12, VIEWS.sum12.includes(s.id), s.id);
    // Worked out from the series' own data and unit.
    assert.equal(v.log, !s.crosses_zero && !PERCENTAGES.includes(s.unit.key), s.id);
    if (s.crosses_zero || PERCENTAGES.includes(s.unit.key)) assert.equal(v.log, false, s.id);
    // Only Treasury's months run by fiscal year, and only they have 12-month totals.
    assert.equal(v.years?.axis === 'fiscal', s.id.startsWith('mts.'), s.id);
    assert.equal(v.sum12, s.id.startsWith('mts.'), s.id);
    // Words for exactly the views it lacks, never empty.
    assert.deepEqual(Object.keys(v.why).sort(), ['president', 'years'].filter((k) => v[k] === null), s.id);
    for (const words of Object.values(v.why)) assert.ok(typeof words === 'string' && words.length > 0, s.id);
    kinds.add(`years ${v.years ? `${v.years.axis} ${v.years.measure}` : 'none'}`).add(`president ${v.president?.measure ?? 'none'}`).add(`log ${v.log}`).add(`sum12 ${v.sum12}`);
  }
  // Every kind of view, and the lack of each, is in the made-up catalog, so none of the rules above goes untried.
  assert.deepEqual([...kinds].sort(), ['log false', 'log true', 'president none', 'president pct', 'president points', 'sum12 false', 'sum12 true', 'years calendar pct', 'years calendar points', 'years fiscal running_total', 'years none']);
  // A percentage that never reaches zero still has no log scale; a count has one until a value of it reaches zero.
  assert.deepEqual([entry('rates.total', many).crosses_zero, entry('rates.total', many).views.log], [false, false]);
  const rows = CENSUS[1].file.rows;
  const zero = chartsOf(input({ census: [CENSUS[0], { ...CENSUS[1], file: { ...CENSUS[1].file, rows: [rows[0], { ...rows[1], population: '0' }] } }] }));
  assert.deepEqual([entry('population').views.log, entry('population', zero).crosses_zero, entry('population', zero).views.log], [true, true, false]);
});

test('views: the words for a view a series lacks are the first rule\'s that applies, in order', () => {
  // Made-up definitions, none in the allow-list: as much of a catalog entry as the rules read.
  const why = (s) => viewsOf({ id: 'made_up', frequency: 'month', kind: 'stock', unit: { key: 'usd' }, crosses_zero: false, first: '2000-01', ...s }).why;
  const YEAR = 'one value a year has no months to follow', QUARTERS = 'four values a year are too few to follow', ZERO = 'it crosses zero, so a change in percent means nothing';
  const FLOW = 'a month\'s flow is not a level to measure a change from', CASH = 'the cash balance swings with tax dates and the debt limit, so a change in percent misleads', UNCHECKED = 'not yet checked for this view';
  const FISCAL = 'a fiscal year\'s value is no level to change from, and a term\'s first fiscal year was budgeted under the one before', DAILY = 'drawn by month or quarter only';
  // Year by year: a year, then a quarter, then a series crossing zero, a flow, Treasury's cash, and anything else.
  assert.equal(why({ frequency: 'fiscal_year', first: 'FY1940', kind: 'flow', crosses_zero: true }).years, YEAR);
  assert.equal(why({ frequency: 'year', first: '1900' }).years, YEAR);
  assert.equal(why({ frequency: 'quarter', first: '1947-Q1', kind: 'flow', crosses_zero: true }).years, QUARTERS);
  assert.equal(why({ kind: 'flow', crosses_zero: true, id: 'treasury_cash' }).years, ZERO);
  assert.equal(why({ kind: 'flow', id: 'treasury_cash' }).years, FLOW);
  assert.equal(why({ id: 'treasury_cash', frequency: 'day', first: '2005-10-03' }).years, CASH);
  assert.equal(why({ frequency: 'day', first: '2005-10-03' }).years, UNCHECKED);
  // By president: a fiscal year, then a day or a week, a series crossing zero, one that starts after December 2008, and anything else.
  assert.equal(why({ frequency: 'fiscal_year', first: 'FY2015', crosses_zero: true }).president, FISCAL);
  assert.equal(why({ frequency: 'week', first: '2020-01-01', crosses_zero: true }).president, DAILY);
  assert.equal(why({ frequency: 'day' }).president, DAILY);
  assert.equal(why({ crosses_zero: true, first: '2013-10' }).president, ZERO);
  // The year a series starts in, whatever the form of its first period; from December 2008 back, no such words.
  for (const [frequency, first, year] of [['month', '2009-01', '2009'], ['month', '2014-01-31', '2014'], ['quarter', '2009-Q1', '2009'], ['quarter', '2010-03-31', '2010'], ['year', '2009', '2009']]) {
    assert.equal(why({ frequency, first }).president, `it starts in ${year}: too few terms to compare`, first);
  }
  for (const [frequency, first] of [['month', '2008-12'], ['month', '2008-12-31'], ['quarter', '2008-Q4'], ['year', '2008'], ['month', '1948-01']]) assert.equal(why({ frequency, first }).president, UNCHECKED, first);
  // None for a view a series has.
  assert.deepEqual([entry('payrolls', many).views.why, Object.keys(entry('rates.total', many).views.why)], [{}, ['president']]);
});

test('views: the build refuses a view that does not suit its series, each rule shown by a made-up definition that breaks only it', () => {
  // A listed series with one thing changed, its views given again by the allow-list (or by a made-up allow-list).
  const files = (id) => many.files.filter((f) => f.data.id === id);
  const made = (id, change = {}, list = VIEWS) => {
    const s = { ...entry(id, many), ...change };
    return { ...s, views: viewsOf(s, list) };
  };
  const refused = (id, change, list, pattern) => assert.throws(() => hold(made(id, change, list), files(id)), pattern, `${id} ${JSON.stringify(change)}`);
  for (const id of ['mts.receipts', 'cpi_u', 'unemployment', 'payrolls']) assert.doesNotThrow(() => hold(made(id), files(id)), id);
  // A fiscal year's running total: a monthly flow in dollars, each month as its year's September statement prints it.
  const TOTAL = /a fiscal year's running total needs a monthly flow in dollars/;
  refused('mts.receipts', { frequency: 'quarter', axis: 'usd:flow:quarter' }, VIEWS, TOTAL);
  refused('mts.receipts', { kind: 'stock' }, VIEWS, TOTAL);
  refused('mts.receipts', { unit: { ...entry('mts.receipts', many).unit, key: 'percent' } }, VIEWS, TOTAL);
  refused('mts.receipts', { revision: { rule: 'as_last_revised', words: 'Made up.' } }, VIEWS, TOTAL);
  // By calendar year: a monthly, weekly or daily series.
  refused('cpi_u', { frequency: 'quarter' }, VIEWS, /Year by year by calendar year needs a monthly, weekly or daily series, not one by quarter/);
  // In percent: a series that can be indexed.
  refused('cpi_u', { transforms: ['published'] }, VIEWS, /a change in percent needs a series that can be indexed/);
  // In percentage points: a percentage.
  refused('unemployment', { unit: { ...entry('unemployment', many).unit, key: 'index' } }, VIEWS, /a change in percentage points needs a unit in percent or percentage points, not index/);
  // By president: a monthly or quarterly series.
  refused('payrolls', { frequency: 'week' }, VIEWS, /By president needs a monthly or quarterly series, not one by week/);
  // 12-month totals: only beside the fiscal year's running total.
  refused('cpi_u', {}, { ...VIEWS, sum12: ['cpi_u'] }, /12-month totals are offered only with the fiscal year's running total/);
  // A view the schema does not have.
  refused('mts.receipts', {}, { ...VIEWS, years: { ...VIEWS.years, fiscal: { pct: ['mts.receipts'] } }, sum12: [] }, /Year by year has no fiscal view by pct/);
  refused('payrolls', {}, { ...VIEWS, president: { share: ['payrolls'] } }, /By president has no view by share/);
});

test('the default chart: debt held by the public with CBO\'s projection while it is listed, and nothing else beside the series; one of no series or more than 4 stops the build; and every id the allow-list and the default name is a series', () => {
  // The catalog's fields, and no others (schema 2).
  assert.deepEqual(Object.keys(built.catalog), ['schema', 'data_changed_at', 'categories', 'series', 'default']);
  assert.deepEqual(built.catalog.default, { series: ['debt.public_budget'], cbo: true });
  defaultListed(built, 'the made-up catalog');
  // Without debt held by the public (no Table 6, no OMB Table 7.1) there is no default; the rest of the catalog is built.
  const without = { ...finished, figures: Object.fromEntries(Object.entries(finished.figures).filter(([id]) => id !== 'debt.public_budget')) };
  const h = history();
  h.years = h.years.map((y) => (y.omb ? { ...y, omb: { ...y.omb, debt: {} } } : y));
  const none = chartsOf(input({ years: [without, progress], history: h }));
  assert.deepEqual([entry('debt.public_budget', none), none.catalog.default, Object.keys(none.catalog)], [undefined, null, Object.keys(built.catalog)]);
  assert.ok(none.catalog.series.length > 0);
  // Made-up default charts: a copy of the one given, its CBO choice kept, while each series is listed; else none. One of no
  // series, or of more than a chart draws (4, written out here), stops the build whether or not its series are listed.
  const all = () => true;
  assert.deepEqual(defaultOf(all, { series: ['a', 'b', 'c', 'd'], cbo: false }), { series: ['a', 'b', 'c', 'd'], cbo: false });
  assert.deepEqual(defaultOf((id) => id !== 'b', { series: ['a', 'b'], cbo: true }), null);
  const chart = { series: ['a'], cbo: true };
  assert.notEqual(defaultOf(all, chart).series, chart.series);
  for (const listed of [all, () => false]) {
    for (const series of [[], ['a', 'b', 'c', 'd', 'e']]) assert.throws(() => defaultOf(listed, { series, cbo: false }), new RegExp(`the default chart: ${series.length} series; a chart draws 1 to 4`), String(series.length));
  }
  // Written by hand, so held here: every id names a series that can be built, once in each view; the default draws 1 to 4.
  const ids = new Set(SERIES.map((d) => d.id));
  const lists = { years: Object.values(VIEWS.years).flatMap((byMeasure) => Object.values(byMeasure).flat()), president: Object.values(VIEWS.president).flat(), sum12: VIEWS.sum12, default: DEFAULT.series };
  for (const [view, list] of Object.entries(lists)) assert.deepEqual([list.filter((id) => !ids.has(id)), new Set(list).size], [[], list.length], view);
  assert.ok(DEFAULT.series.length >= 1 && DEFAULT.series.length <= MAX_SERIES);
});

test('the catalog\'s own words make no sentence past 25 words: every series\' what, why, facts, what it is not the same as and how it is revised, and every category\'s words with all its series listed', () => {
  // The site's rule (test/site-page.test.mjs `overlong`): a sentence ends at . ! or ? before a space; a word has a letter or a digit.
  // These are the words written in src/charts-catalog.mjs; words the build makes from the data (a list of the days a publisher
  // left blank, a footnote quoted as printed) are not among them.
  const overlong = (run) => String(run ?? '').split(/(?<=[.!?][”"’)]?)\s+/).filter((s) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length > 25);
  const problems = [];
  for (const c of CATEGORIES) {
    const words = typeof c.info === 'function' ? c.info(() => true) : c.info;
    for (const sentence of overlong(words)) problems.push(`category ${c.key}: “${sentence}”`);
  }
  for (const d of SERIES) {
    const i = d.info ?? {};
    for (const [field, words] of [['what', i.what], ['why', i.why], ...(i.facts ?? []).map((f, k) => [`facts[${k}]`, f]), ...(i.not_the_same_as ?? []).map((n, k) => [`not_the_same_as[${k}]`, n.words]), ['revision', d.revision?.words]]) {
      for (const sentence of overlong(typeof words === 'string' ? words : '')) problems.push(`${d.id} ${field}: “${sentence}”`);
    }
  }
  assert.deepEqual(problems, []);
  // A category's parts are a sentence each, so its words stay short whichever of its series are listed.
  const prices = CATEGORIES.find((c) => c.key === 'prices').info;
  assert.equal(prices((id) => id === 'gdp_deflator'), 'The prices of everything produced in the United States (the GDP implicit price deflator), as the Bureau of Economic Analysis publishes them.');
  assert.equal(overlong(prices(() => true)).length, 0);
  assert.equal(prices(() => true).split(/(?<=\.)\s+/).length, 4);
});
