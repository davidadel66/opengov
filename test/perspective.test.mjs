// What amounts are converted with (src/perspective.mjs): GDP, CPI-U and the population of each fiscal year. First on
// made-up rows, then over the saved files and the export. Each check over saved data is a relation between published
// rows, worked out here from the saved rows themselves, so it holds whatever BEA, BLS or the Census Bureau publish next.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { quartersOf, monthsOf, julyOf, gdpOf, blsCpiMonths, cpiMonths, meanIndex, populationOf, populationBasis, perspectiveOf, statePopulation, perPerson } from '../src/perspective.mjs';
import { STATES, OMB_EDITION, SOURCES } from '../src/sources.mjs';
import { ROOT, skip, requireDatabase, exact, MANIFEST } from './database.mjs';

requireDatabase();

// --- On made-up rows ---

const quarter = (period, value) => ({ series: 'A191RC', period, value });
/** CPI-U months as BLS's API gives them, [month, value] with "-" for a month never published, saved one file per decade: [{ key, file }]. */
const decades = (months) => [...Map.groupBy(months, ([m]) => `${m.slice(0, 3)}0`)].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, list]) => ({
  key, file: { url: 'https://example.test/bls', rows: list.map(([m, value]) => ({ year: m.slice(0, 4), period: `M${m.slice(5, 7)}`, value, footnotes: value === '-' ? [{ code: 'X', text: 'Data unavailable' }] : [] })) },
}));
const person = (place, year, population, line = 1) => ({ line, place, fips: '00', name: place, year: String(year), population: String(population) });

test('a fiscal year is October to September from 1977 and July to June before; BEA’s quarters begin with fiscal year 1948', () => {
  assert.deepEqual(quartersOf(2025), ['2024Q4', '2025Q1', '2025Q2', '2025Q3']);
  assert.deepEqual(quartersOf(1977), ['1976Q4', '1977Q1', '1977Q2', '1977Q3']);
  assert.deepEqual(quartersOf(1976), ['1975Q3', '1975Q4', '1976Q1', '1976Q2']);
  assert.deepEqual(quartersOf(1948), ['1947Q3', '1947Q4', '1948Q1', '1948Q2']);
  assert.equal(quartersOf(1947), null);
  assert.deepEqual([monthsOf(2025)[0], monthsOf(2025).at(-1), monthsOf(2025).length], ['2024-10', '2025-09', 12]);
  assert.deepEqual([monthsOf(1976)[0], monthsOf(1976).at(-1)], ['1975-07', '1976-06']);
  // A year in progress: the months its statement covers.
  assert.deepEqual(monthsOf(2027, 2), ['2026-10', '2026-11']);
  assert.deepEqual([julyOf(2025), julyOf(1977), julyOf(1976), julyOf(1940)], [2025, 1977, 1975, 1939]);
});

test('a fiscal year’s GDP is the mean of exactly its four quarters, to the cent, or none while one is missing', () => {
  const rows = [quarter('2029Q4', '1,000,001'), quarter('2030Q1', '1,000,002'), quarter('2030Q2', '1,000,003'), quarter('2030Q3', '1,000,005'), quarter('2030Q4', '2,000,000'), quarter('2031Q1', '2,000,000'), quarter('2031Q2', '2,000,000'), { series: 'A001RC', period: '2030Q1', value: '9' }];
  const g = gdpOf(rows, 2030);
  // (1,000,001 + 1,000,002 + 1,000,003 + 1,000,005) / 4 = 1,000,002.75 million dollars.
  assert.deepEqual([g.cents, g.complete, g.quarters], [100000275000000n, true, [['2029Q4', '1,000,001'], ['2030Q1', '1,000,002'], ['2030Q2', '1,000,003'], ['2030Q3', '1,000,005']]]);
  // Three of four: no mean of three is ever given.
  const short = gdpOf(rows, 2031);
  assert.deepEqual([short.cents, short.complete, short.quarters.length], [null, false, 3]);
  assert.equal(gdpOf(rows, 1947), null);
});

test('CPI-U: a month BLS prints as "-" before a published one was never published; one printed "-" at the end, one BLS has not given, or one in a decade not saved, is not published yet', () => {
  // Two decades of BLS's answers, each as saved; the months as published, BLS's annual average (M13) not among them.
  const files = decades([['2029-10', '-'], ['2029-11', '300.000'], ['2029-12', '301.5'], ['2030-01', '-']]);
  files[0].file.rows.push({ year: '2029', period: 'M13', value: '299.0', footnotes: [] });
  const rows = blsCpiMonths(files);
  assert.deepEqual(rows, [{ month: '2029-10', value: '', file: '2020' }, { month: '2029-11', value: '300.000', file: '2020' }, { month: '2029-12', value: '301.5', file: '2020' }, { month: '2030-01', value: '', file: '2030' }]);
  const c = cpiMonths(rows, ['2029-10', '2029-11', '2029-12', '2030-01', '2030-02']);
  assert.deepEqual(c, { published: [['2029-11', '300.000'], ['2029-12', '301.5']], never: ['2029-10'], missing: ['2030-01', '2030-02'] });
  // A decade not saved: its months are not published here yet, not never published.
  assert.deepEqual(cpiMonths(blsCpiMonths(decades([['2009-12', '100.0'], ['2020-01', '110.0']])), ['2015-06']), { published: [], never: [], missing: ['2015-06'] });
  // The mean of the published months only, added up exactly.
  assert.equal(meanIndex(c.published), 300.75);
  assert.equal(meanIndex([['2030-01', '0.100'], ['2030-02', '0.200']]), 0.15);
});

test('the population is the newest file’s 1 July for the year, or the newest 1 July there is, marked as standing in', () => {
  const files = [
    { key: '2000-2010', rows: [person('US', 2009, '307,000,000'), person('US', 2010, 309000000)] },
    { key: 'v2020', rows: [person('US', 2010, 309300000), person('US', 2020, 331000000), person('TX', 2020, 29000000)] },
    { key: 'v2025', rows: [person('US', 2020, 331500000), person('US', 2025, 341000000), person('TX', 2025, 31000000)] },
  ];
  assert.deepEqual(populationOf(files, 2010), { population: 309300000, text: '309300000', date: '2010-07-01', file: 'v2020', substitute: false });
  assert.deepEqual(populationOf(files, 2009), { population: 307000000, text: '307,000,000', date: '2009-07-01', file: '2000-2010', substitute: false });
  assert.equal(populationOf(files, 2020).file, 'v2025');
  assert.deepEqual(populationOf(files, 2027), { population: 341000000, text: '341000000', date: '2025-07-01', file: 'v2025', substitute: true });
  assert.equal(populationOf(files, 1990), null);
  assert.equal(populationBasis(1939), 'resident population; excludes Alaska and Hawaii');
  assert.equal(populationBasis(1945), 'resident population plus armed forces overseas; excludes Alaska and Hawaii');
  assert.equal(populationBasis(1979), 'resident population plus armed forces overseas');
  assert.equal(populationBasis(1980), 'resident population');
  // The states: from the newest file with states that has the year; Puerto Rico has one, the other territories none.
  const states = statePopulation(files.map(({ key, rows }) => ({ key, file: { url: `https://example.test/${key}.csv`, request: { title: key }, rows } })), 2027);
  assert.deepEqual([states.file, states.vintage, states.date, states.substitute, states.byPlace.get('TX'), states.byPlace.get('GU')], ['v2025', 2025, '2025-07-01', true, 31000000, undefined]);
  // Per person: the amount divided by the people, to the cent, half a cent away from zero.
  assert.deepEqual([perPerson(10, 3), perPerson(-10, 3), perPerson(0.05, 10), perPerson(0.04, 10), perPerson(1000, null)], [3.33, -3.33, 0.01, 0, null]);
});

/** The made-up inputs of perspectiveOf: two statement years, an earlier year of debt only, two BEA releases, CPI-U and two Census files. */
function inputs() {
  const statement = (fy, months, debtDate) => ({ fiscal_year: fy, months, complete: months === 12, period: `made up ${fy}`, figures: { 'debt.total': { date: debtDate } } });
  const quarters = (from, values) => values.map((v, i) => { const q = (Number(from.slice(5)) - 1 + i); return quarter(`${Number(from.slice(0, 4)) + Math.floor(q / 4)}Q${(q % 4) + 1}`, v); });
  const cpi = [...monthsOf(2029), ...monthsOf(2030), '2030-10'].map((m) => [m, m === '2028-10' ? '-' : '100.000']);
  return {
    years: [statement(2030, 12, '2030-09-30'), statement(2031, 1, '2030-11-15')],
    debtOnly: [{ fiscal_year: 2029, period: 'made up 2029', months: 12, figure: { date: '2029-09-30' } }],
    bea: [
      { key: '2030-12-20', file: { url: 'https://example.test/nipa', rows: quarters('2028Q4', ['100', '100', '100', '100', '200', '200', '200', '200']) } },
      { key: '2031-01-28', file: { url: 'https://example.test/nipa', rows: quarters('2028Q4', ['100', '100', '100', '100', '200', '200', '200', '204']) } },
    ],
    cpi: decades(cpi),
    census: [{ key: 'v2020', file: { url: 'https://example.test/v2020', request: { title: 'v2020' }, rows: [person('US', 2020, 1000)] } }, { key: 'v2029', file: { url: 'https://example.test/v2029', request: { title: 'v2029' }, rows: [person('US', 2029, 2000), person('US', 2030, 2100)] } }],
  };
}

test('perspective.json: every year from 1940 with what it is converted with; the base is the newest year with a September statement and a whole CPI-U', () => {
  const p = perspectiveOf(inputs());
  assert.deepEqual(p.years.map((y) => y.fiscal_year), [2029, 2030, 2031]);
  const [y29, y30, y31] = p.years;
  // GDP: the newest release; the one before is named where it gave a different amount.
  assert.deepEqual([y29.gdp, y29.gdp_previous, y29.gdp_release, y29.gdp_source], [100_000_000, null, '2031-01-28', 'bea_nipa']);
  assert.deepEqual([y30.gdp, y30.gdp_previous], [201_000_000, { release: '2030-12-20', value: 200_000_000 }]);
  assert.deepEqual([y31.gdp, y31.gdp_complete, y31.gdp_quarters], [null, false, []]);
  // CPI-U: FY2029's October was never published, so its mean is of eleven months; FY2031 covers its statement's one month.
  assert.deepEqual([y29.cpi, y29.cpi_months.length, y29.cpi_never, y29.cpi_complete], [100, 11, ['2028-10'], true]);
  assert.deepEqual([y31.cpi_months, y31.cpi_complete, y31.cpi_debt_month], [[['2030-10', '100.000']], true, null]);
  assert.deepEqual(y30.cpi_debt_month, ['2030-09', '100.000']);
  // Population: its own 1 July, or the newest there is, marked.
  assert.deepEqual([y30.population, y30.population_date, y30.population_file, y30.population_substitute], [2100, '2030-07-01', 'v2029', false]);
  assert.deepEqual([y31.population, y31.population_date, y31.population_substitute], [2100, '2030-07-01', true]);
  // The base: 2030, not 2031 (no September statement) and not 2029 (an older year).
  assert.deepEqual(p.base, { fiscal_year: 2030, cpi: 100, months_used: 12, never_published: [] });
  assert.deepEqual(p.sources.population.map((s) => [s.file, s.years]), [['v2020', [2020, 2020]], ['v2029', [2029, 2030]]]);
  // CPI-U is BLS's series, read from BLS's own API: no one republishes the copy read. Its files are the decades the years'
  // months are read from (2028-10 to 2030-10 here), the newest of them first named.
  const { source, url, raw_path, raw_paths, publisher, republished_by, bls_series, bls_page } = p.sources.cpi;
  assert.deepEqual({ source, url, raw_path, raw_paths, publisher, republished_by, bls_series, bls_page }, { source: 'bls_cpi', url: SOURCES.bls_cpi.url, raw_path: 'data/raw/bls_cpi/2030.json', raw_paths: ['data/raw/bls_cpi/2020.json', 'data/raw/bls_cpi/2030.json'], publisher: 'U.S. Bureau of Labor Statistics', republished_by: null, bls_series: 'CUUR0000SA0', bls_page: SOURCES.bls_cpi.dataset_page });
  // A decade saved that no year reads a month of is not among the files read.
  const extra = inputs();
  extra.cpi.unshift(...decades([['1999-12', '50.0']]));
  assert.deepEqual(perspectiveOf(extra).sources.cpi.raw_paths, raw_paths);
  // Each year names the files its own months are in (FY2030's run from 2029-10 to 2030-09: two decades), and that of its debt
  // figure's month; every saved decade is listed with the first and last month it holds, so that any month's file can be named.
  assert.deepEqual(p.years.map((y) => [y.fiscal_year, y.cpi_raw_paths, y.cpi_debt_raw_path]), [
    [2029, ['data/raw/bls_cpi/2020.json'], 'data/raw/bls_cpi/2020.json'],
    [2030, ['data/raw/bls_cpi/2020.json', 'data/raw/bls_cpi/2030.json'], 'data/raw/bls_cpi/2030.json'],
    [2031, ['data/raw/bls_cpi/2030.json'], null],
  ]);
  assert.deepEqual(p.sources.cpi.files, [{ raw_path: 'data/raw/bls_cpi/2020.json', from: '2028-10', to: '2029-12' }, { raw_path: 'data/raw/bls_cpi/2030.json', from: '2030-01', to: '2030-10' }]);
  assert.deepEqual(perspectiveOf(extra).sources.cpi.files[0], { raw_path: 'data/raw/bls_cpi/1990.json', from: '1999-12', to: '1999-12' });
  // A newer year that qualifies moves the base by itself; one missing a month of CPI-U does not.
  const later = inputs();
  later.years[1] = { ...later.years[1], months: 12, complete: true };
  assert.equal(perspectiveOf(later).base.fiscal_year, 2030, 'FY2031 has no CPI-U for most of its months yet');
  later.cpi = decades([...later.cpi.flatMap(({ file }) => file.rows.map((r) => [`${r.year}-${r.period.slice(1)}`, r.value])), ...monthsOf(2031).slice(1).map((m) => [m, '110.000'])]);
  assert.deepEqual([perspectiveOf(later).base.fiscal_year, perspectiveOf(later).base.months_used], [2031, 12]);
  // Without one of the three, there is no file.
  for (const missing of ['bea', 'cpi', 'census']) assert.equal(perspectiveOf({ ...inputs(), [missing]: [] }), null, missing);
  assert.equal(perspectiveOf({ ...inputs(), cpi: null }), null);
});

// --- Over the saved files and the export ---

const exported = (path) => JSON.parse(readFileSync(join(ROOT, 'data/export', path), 'utf8'));
const savedRows = (path) => JSON.parse(readFileSync(join(ROOT, path), 'utf8')).rows;
const listed = (source) => MANIFEST.files.filter((f) => f.source === source).sort((a, b) => (a.record_date < b.record_date ? -1 : 1));
/** The names under which Table I of the Daily Treasury Statement gives the Treasury General Account's closing balance, and its column. */
const DTS_NAMES = { 'Federal Reserve Account': 'close_today_bal', 'Treasury General Account (TGA)': 'close_today_bal', 'Treasury General Account (TGA) Closing Balance': 'open_today_bal' };
const index = skip ? null : exported('index.json');
const P = index?.files.perspective ? exported(index.files.perspective) : null;
// The months of a fiscal year, and its four quarters, written out here apart from src/perspective.mjs.
const span = (fy, n = 12) => Array.from({ length: n }, (_, i) => { const start = fy >= 1977 ? 9 : 6; const m = start + i; return `${fy - 1 + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}`; });
const fourQuarters = (fy) => (fy >= 1977 ? [`${fy - 1}Q4`, `${fy}Q1`, `${fy}Q2`, `${fy}Q3`] : [`${fy - 1}Q3`, `${fy - 1}Q4`, `${fy}Q1`, `${fy}Q2`]);
const millionsCents = (text) => BigInt(text.replace(/,/g, '')) * 100_000_000n;

test('perspective.json is written exactly when GDP, CPI-U and the population are all saved, and runs from 1940 to the year in progress', { skip }, () => {
  const all = ['bea_nipa', 'bls_cpi', 'census_population'].every((s) => listed(s).length > 0);
  assert.equal(index.files.perspective, all ? 'perspective.json' : null);
  if (!P) return;
  const last = index.fiscal_years.at(-1).fiscal_year;
  assert.deepEqual(P.years.map((y) => y.fiscal_year), Array.from({ length: last - 1940 + 1 }, (_, i) => 1940 + i));
  // The year in progress is the statement's months; every other year, its whole span.
  for (const y of P.years) {
    const info = index.fiscal_years.find((x) => x.fiscal_year === y.fiscal_year);
    assert.equal(y.months, info ? info.months : 12, `FY${y.fiscal_year}`);
    if (info) assert.equal(y.period, info.period, `FY${y.fiscal_year}`);
  }
});

test('every fiscal year’s GDP from 1948 is the mean of its four quarters in the newest saved release, to the cent, and none while one is missing', { skip }, () => {
  if (!P) return;
  const releases = listed('bea_nipa'), newest = releases.at(-1), before = releases.at(-2);
  assert.equal(P.sources.gdp.release, newest.record_date);
  const quarterly = (f) => new Map(savedRows(f.path).filter((r) => r.series === 'A191RC').map((r) => [r.period, r.value]));
  const now = quarterly(newest), then = before ? quarterly(before) : null;
  const db = new Map(exact('SELECT fiscal_year, gdp_cents, gdp_complete FROM fiscal_year_context').map((r) => [Number(r.fiscal_year), r]));
  let complete = 0;
  for (const y of P.years) {
    const at = `FY${y.fiscal_year}`;
    if (y.fiscal_year < 1948) {
      // BEA's quarters do not reach these years: GDP is OMB's (Table 10.1 of the pinned edition), when it is saved.
      const t101 = MANIFEST.files.find((f) => f.source === 'omb_historical_tables' && f.record_date === `${OMB_EDITION}-10.1`);
      if (!t101) { assert.deepEqual([y.gdp, y.gdp_complete, y.gdp_quarters, y.gdp_source, y.gdp_cell], [null, false, null, null, null], at); continue; }
      const row = savedRows(t101.path).find((r) => r.cells.A === String(y.fiscal_year));
      const text = String(Number(row.cells.B));
      const [int, frac = ''] = text.split('.');
      const cents = BigInt(int + frac.padEnd(11, '0').slice(0, 11));
      assert.deepEqual([y.gdp_complete, y.gdp_quarters, y.gdp_release, y.gdp_source], [true, null, null, 'omb_historical_tables'], at);
      assert.deepEqual([y.gdp_cell.table, y.gdp_cell.row, y.gdp_cell.label, y.gdp_cell.text, y.gdp_cell.unit, y.gdp_cell.raw_path], ['10.1', row.line, String(y.fiscal_year), text, 'billions', t101.path], at);
      assert.equal(db.get(y.fiscal_year).gdp_cents, cents, at);
      assert.equal(y.gdp, Number(cents) / 100, at);
      assert.equal(y.gdp_cell.value, y.gdp, at);
      assert.deepEqual(P.sources.gdp_early, { source: 'omb_historical_tables', table: '10.1', edition: OMB_EDITION, url: JSON.parse(readFileSync(join(ROOT, t101.path), 'utf8')).request.url, raw_path: t101.path });
      continue;
    }
    const wanted = fourQuarters(y.fiscal_year), have = wanted.filter((q) => now.has(q));
    assert.deepEqual(y.gdp_quarters, have.map((q) => [q, now.get(q)]), at);
    assert.equal(y.gdp_complete, have.length === 4, at);
    if (have.length < 4) { assert.deepEqual([y.gdp, db.get(y.fiscal_year).gdp_cents], [null, null], at); continue; }
    const sum = wanted.reduce((t, q) => t + millionsCents(now.get(q)), 0n);
    assert.equal(sum % 4n, 0n, at);
    assert.equal(db.get(y.fiscal_year).gdp_cents, sum / 4n, at);
    assert.equal(y.gdp, Number(sum / 4n) / 100, at);
    assert.deepEqual([y.gdp_release, y.gdp_source], [newest.record_date, 'bea_nipa'], at);
    // The release before is named exactly where it gave the year a different amount.
    const was = then && wanted.every((q) => then.has(q)) ? wanted.reduce((t, q) => t + millionsCents(then.get(q)), 0n) / 4n : null;
    assert.deepEqual(y.gdp_previous, was !== null && was !== sum / 4n ? { release: before.record_date, value: Number(was) / 100 } : null, at);
    complete++;
  }
  assert.ok(complete >= 75);
});

test('each fiscal year’s CPI-U is the mean of the months it lists, BLS’s own as saved, which with the months never published make up the year', { skip }, () => {
  if (!P) return;
  // BLS's months, from every saved decade of its API (no other copy is read), each with the file it is in.
  const bls = new Map(listed('bls_cpi').flatMap((f) => savedRows(f.path).filter((r) => /^M(0[1-9]|1[0-2])$/.test(r.period)).map((r) => [`${r.year}-${r.period.slice(1)}`, { value: r.value, path: f.path }])));
  const lastValue = [...bls].filter(([, r]) => r.value !== '-').map(([m]) => m).sort().at(-1);
  const read = new Set();
  for (const y of P.years) {
    const at = `FY${y.fiscal_year}`;
    const months = span(y.fiscal_year, y.months);
    // Each listed month is BLS's, its text as published; each never-published month is "-" in BLS's answer with a later month published.
    for (const [m, text] of y.cpi_months) assert.equal(bls.get(m)?.value, text, `${at} ${m}`);
    for (const m of y.cpi_never) assert.ok(bls.get(m)?.value === '-' && m < lastValue, `${at} ${m}`);
    for (const m of [...y.cpi_months.map(([x]) => x), ...y.cpi_never, ...(y.cpi_debt_month ? [y.cpi_debt_month[0]] : [])]) read.add(bls.get(m).path);
    // The year names the saved files its own months are in, and the file of its debt figure's month: those a pop-up links.
    assert.deepEqual(y.cpi_raw_paths, [...new Set([...y.cpi_months.map(([x]) => x), ...y.cpi_never].map((m) => bls.get(m).path))].sort(), at);
    assert.equal(y.cpi_debt_raw_path, y.cpi_debt_month ? bls.get(y.cpi_debt_month[0]).path : null, at);
    const accounted = [...y.cpi_months.map(([m]) => m), ...y.cpi_never].sort();
    assert.equal(y.cpi_complete, accounted.length === months.length && accounted.every((m, i) => m === months[i]), at);
    if (!y.cpi_complete) { assert.equal(y.cpi, null, at); continue; }
    // The mean, added up in thousandths and divided once.
    const thousandths = y.cpi_months.reduce((t, [, v]) => t + Number(v.replace('.', '')) * 10 ** (3 - (v.split('.')[1] ?? '').length), 0);
    assert.ok(Math.abs(y.cpi - thousandths / (y.cpi_months.length * 1000)) < 1e-9, at);
  }
  // The base: the newest year with a September statement whose CPI-U is whole, with its never-published months.
  const finished = new Set(index.fiscal_years.filter((x) => x.complete).map((x) => x.fiscal_year));
  const base = P.years.filter((y) => finished.has(y.fiscal_year) && y.cpi_complete).at(-1);
  assert.deepEqual(P.base, { fiscal_year: base.fiscal_year, cpi: base.cpi, months_used: base.cpi_months.length, never_published: base.cpi_never });
  // The files named are the decades read, and the newest saved; BLS is the publisher, and no one republishes the copy read.
  assert.deepEqual(P.sources.cpi.raw_paths, [...read].sort());
  // Every saved decade, with the first and last month it holds.
  assert.deepEqual(P.sources.cpi.files.map((f) => f.raw_path), listed('bls_cpi').map((f) => f.path).sort());
  for (const f of P.sources.cpi.files) {
    const months = [...bls].filter(([, r]) => r.path === f.raw_path).map(([m]) => m).sort();
    assert.deepEqual([f.from, f.to], [months[0], months.at(-1)], f.raw_path);
  }
  assert.deepEqual([P.sources.cpi.source, P.sources.cpi.url, P.sources.cpi.raw_path, P.sources.cpi.republished_by], ['bls_cpi', SOURCES.bls_cpi.url, listed('bls_cpi').at(-1).path, null]);
});

test('every fiscal year has the newest saved file’s 1 July, or the newest 1 July there is, marked as standing in', { skip }, () => {
  if (!P) return;
  const order = (key) => (key === '1900-1999' ? 1900 : key === '2000-2010' ? 2010.5 : Number(key.slice(1)));
  const files = listed('census_population').map((f) => ({ key: f.record_date, rows: savedRows(f.path).filter((r) => r.place === 'US') })).sort((a, b) => order(b.key) - order(a.key));
  const newestYear = Math.max(...files.flatMap((f) => f.rows.map((r) => Number(r.year))));
  for (const y of P.years) {
    const at = `FY${y.fiscal_year}`;
    const july = y.fiscal_year >= 1977 ? y.fiscal_year : y.fiscal_year - 1;
    const year = Math.min(july, newestYear);
    const file = files.find((f) => f.rows.some((r) => Number(r.year) === year));
    const row = file.rows.find((r) => Number(r.year) === year);
    assert.deepEqual([y.population, y.population_date, y.population_file, y.population_substitute], [Number(row.population.replace(/,/g, '')), `${year}-07-01`, file.key, july > newestYear], at);
    assert.ok(y.population_basis.startsWith(year >= 1940 && year <= 1979 ? 'resident population plus armed forces overseas' : 'resident population'), at);
    assert.equal(y.population_basis.endsWith('excludes Alaska and Hawaii'), year < 1950, at);
  }
});

test('in every saved Census file with states, the 50 states and DC add up to the nation in every year, and the check says so', { skip }, () => {
  let files = 0;
  for (const f of listed('census_population')) {
    const rows = savedRows(f.path);
    if (!rows.some((r) => r.place !== 'US')) continue;
    files++;
    const people = (r) => Number(String(r.population).replace(/,/g, ''));
    for (const year of new Set(rows.map((r) => r.year))) {
      const nation = people(rows.find((r) => r.place === 'US' && r.year === year));
      const parts = rows.filter((r) => r.year === year && STATES.includes(r.place));
      assert.equal(parts.length, 51, `${f.record_date} ${year}`);
      assert.equal(parts.reduce((t, r) => t + people(r), 0), nation, `${f.record_date} ${year}`);
      assert.equal(exact('SELECT status FROM validations WHERE check_id = ?', `internal.census_states_sum.${f.record_date}.${year}`)[0]?.status, 'pass', `${f.record_date} ${year}`);
    }
  }
  assert.equal(files, listed('census_population').filter((f) => !['1900-1999', '2000-2010'].includes(f.record_date)).length);
});

test('every state’s per-person estimate is its amount divided by the Census Bureau’s estimate, to the cent, from the file and 1 July it names', { skip }, () => {
  let compared = 0;
  for (const info of index.fiscal_years.filter((y) => y.states_file)) {
    const file = exported(info.states_file), e = file.population_estimates;
    if (!e) { assert.ok(file.states.every((s) => s.population_estimate === null && s.per_person_estimate === null)); continue; }
    assert.equal(e.raw_path, `data/raw/census_population/${e.file}.json`);
    assert.equal(e.date, `${Math.min(info.fiscal_year, Math.max(...savedRows(e.raw_path).filter((r) => r.place === 'US').map((r) => Number(r.year))))}-07-01`);
    assert.equal(e.substitute, e.date !== `${info.fiscal_year}-07-01`);
    const rows = new Map(savedRows(e.raw_path).filter((r) => r.year === e.date.slice(0, 4)).map((r) => [r.place, Number(r.population)]));
    for (const s of file.states) {
      const at = `${info.fiscal_year} ${s.code}`;
      assert.equal(s.population_estimate, rows.get(s.code) ?? null, at);
      if (s.population_estimate === null) { assert.ok(!['PR', ...STATES].includes(s.code) && s.per_person_estimate === null, at); continue; }
      // Within half a cent per person of the amount: the quotient rounded to the cent. Worked in whole cents, exactly.
      const cents = (n) => BigInt(Math.round(n * 100)), people = BigInt(s.population_estimate);
      const off = cents(s.per_person_estimate) * people - cents(s.amount);
      assert.ok((off < 0n ? -off : off) * 2n <= people, at);
      compared++;
    }
    // USAspending's own population and per-person figure (the 2020 count) are still there, unchanged.
    assert.ok(file.states.every((s) => 'population' in s && 'per_person' in s));
  }
  if (index.files.perspective) assert.ok(compared >= 51 * 10);
});

test('the database has what perspective.json gives for every fiscal year, and every saved value of GDP, CPI-U and the population as published', { skip }, () => {
  if (!P) return;
  const rows = new Map(exact('SELECT * FROM fiscal_year_context').map((r) => [Number(r.fiscal_year), r]));
  assert.equal(rows.size, P.years.length);
  for (const y of P.years) {
    const r = rows.get(y.fiscal_year), at = `FY${y.fiscal_year}`;
    assert.deepEqual([Boolean(Number(r.gdp_complete)), r.gdp_source, r.gdp_release, r.cpi_text, Number(r.cpi_months), Boolean(Number(r.cpi_complete)), r.population === null ? null : Number(r.population), r.population_date, r.population_file, Boolean(Number(r.population_substitute))], [y.gdp_complete, y.gdp_source, y.gdp_release, y.cpi === null ? null : String(y.cpi), y.cpi_months.length, y.cpi_complete, y.population, y.population_date, y.population_file, y.population_substitute], at);
  }
  // series_values: every saved row of each file, its text as published, under the file it came from.
  const stored = (source) => exact('SELECT file, series, period, value_text, raw_path FROM series_values WHERE source_id = ? ORDER BY rowid', source);
  const expect = {
    bea_nipa: listed('bea_nipa').flatMap((f) => savedRows(f.path).map((r) => [f.record_date, r.series, r.period, r.value, f.path])),
    bea_series: listed('bea_series').flatMap((f) => savedRows(f.path).map((r) => [f.record_date, r.series, r.period, r.value, f.path])),
    bls_cpi: listed('bls_cpi').flatMap((f) => savedRows(f.path).map((r) => [f.record_date, 'CUUR0000SA0', `${r.year}-${r.period === 'M13' ? 'M13' : r.period.slice(1)}`, r.value === '-' ? null : r.value, f.path])),
    bls_series: listed('bls_series').flatMap((f) => savedRows(f.path).map((r) => [f.record_date, r.series, `${r.year}-${r.period.slice(1)}`, r.value === '-' ? null : r.value, f.path])),
    bea_series_monthly: listed('bea_series_monthly').flatMap((f) => savedRows(f.path).map((r) => [f.record_date, r.series, r.period, r.value, f.path])),
    // The Board's: each release's saved rows, a day marked ND, NA or NC stored with no value.
    fed_ddp: listed('fed_ddp').flatMap((f) => savedRows(f.path).map((r) => [f.record_date, r.series, r.date, ['ND', 'NA', 'NC'].includes(r.text) ? null : r.text, f.path])),
    // The Daily Treasury Statement's: only each day's closing balance of the Treasury General Account, under the name and from the
    // column Table I gave it that day (written out here, not taken from src/dts.mjs).
    dts_cash: listed('dts_cash').flatMap((f) => savedRows(f.path).filter((r) => DTS_NAMES[r.account_type]).map((r) => [f.record_date, r.account_type, r.record_date, r[DTS_NAMES[r.account_type]], f.path])),
    // The Census Bureau's data sets: each release's saved rows, a period marked NA stored with no value. Its Table H-5: each row's
    // median income twice, in current dollars and in dollars of the table's newest year, under the year as the table writes it. FHFA's
    // index: each month's seasonally adjusted value and the other, a blank stored with no value.
    census_indicators: listed('census_indicators').flatMap((f) => savedRows(f.path).map((r) => [f.record_date, r.series, r.period, r.text === 'NA' ? null : r.text, f.path])),
    census_income: listed('census_income').flatMap((f) => {
      const file = JSON.parse(readFileSync(join(ROOT, f.path), 'utf8'));
      return file.rows.flatMap((r) => [[null, 'median_current_dollars', r.label, r.median, f.path], [null, `median_${file.request.base_year}_dollars`, r.label, r.median_real, f.path]]);
    }),
    fhfa_hpi: listed('fhfa_hpi').flatMap((f) => savedRows(f.path).flatMap((r) => ['index_sa', 'index_nsa'].map((k) => [null, k, `${r.yr}-${r.period.padStart(2, '0')}`, r[k] === '' ? null : r[k], f.path]))),
    census_population: listed('census_population').sort((a, b) => (a.record_date === '1900-1999' ? -1 : b.record_date === '1900-1999' ? 1 : a.record_date === '2000-2010' ? -1 : b.record_date === '2000-2010' ? 1 : a.record_date < b.record_date ? -1 : 1)).flatMap((f) => savedRows(f.path).map((r) => [f.record_date, r.place, r.year, r.population, f.path])),
  };
  for (const [source, rows] of Object.entries(expect)) assert.deepEqual(stored(source).map((r) => [r.file, r.series, r.period, r.value_text, r.raw_path]), rows, source);
  // And nothing else: no value from a copy another site republishes.
  assert.deepEqual(exact('SELECT DISTINCT source_id FROM series_values').map((r) => r.source_id).filter((s) => !['avg_interest_rates', 'ofs2_ownership', 'ust_yields', 'ust_real_yields', ...Object.keys(expect)].includes(s)), []);
  // BLS's and BEA's chart series, each under the unit it is published in.
  for (const source of ['bls_series', 'bea_series', 'bea_series_monthly']) assert.deepEqual(exact('SELECT DISTINCT series, unit FROM series_values WHERE source_id = ? ORDER BY series', source).map((r) => [r.series, r.unit]), [...new Set(expect[source].map((r) => r[1]))].sort().map((id) => [id, SOURCES[source].series_units[id]]), source);
  // The Board's, each under the unit its series' header gives (its unit and multiplier); the Daily Treasury Statement's in millions.
  const fedUnit = (c) => (c.unit === 'Currency' ? { 1000000: 'millions', '1e+09': 'billions' }[c.multiplier] : c.unit.startsWith('Percent') ? 'percent' : 'index');
  const fedUnits = listed('fed_ddp').flatMap((f) => JSON.parse(readFileSync(join(ROOT, f.path), 'utf8')).request.series.map((c) => [f.record_date, c.series, fedUnit(c)]));
  assert.deepEqual(exact("SELECT DISTINCT file, series, unit FROM series_values WHERE source_id = 'fed_ddp' ORDER BY file, series").map((r) => [r.file, r.series, r.unit]), fedUnits.sort((a, b) => (`${a[0]} ${a[1]}` < `${b[0]} ${b[1]}` ? -1 : 1)));
  assert.deepEqual(exact("SELECT DISTINCT unit FROM series_values WHERE source_id = 'dts_cash'").map((r) => r.unit), expect.dts_cash.length ? ['millions'] : []);
  // The Census Bureau's, each under the unit its data type's code gives (MLN$ millions, K thousands, PCT percent; written out here); its
  // Table H-5's in dollars; FHFA's an index.
  const censusUnits = listed('census_indicators').flatMap((f) => JSON.parse(readFileSync(join(ROOT, f.path), 'utf8')).request.series.map((c) => [f.record_date, c.series, { MLN$: 'millions', K: 'thousands', PCT: 'percent' }[c.unit]]));
  assert.deepEqual(exact("SELECT DISTINCT file, series, unit FROM series_values WHERE source_id = 'census_indicators' ORDER BY file, series").map((r) => [r.file, r.series, r.unit]), censusUnits.sort((a, b) => (`${a[0]} ${a[1]}` < `${b[0]} ${b[1]}` ? -1 : 1)));
  assert.deepEqual(['census_income', 'fhfa_hpi'].map((s) => exact('SELECT DISTINCT unit FROM series_values WHERE source_id = ?', s).map((r) => r.unit)), [expect.census_income.length ? ['dollars'] : [], expect.fhfa_hpi.length ? ['index'] : []]);
  // And every state's estimate, with the date and file it came from.
  for (const info of index.fiscal_years.filter((y) => y.states_file)) {
    const file = exported(info.states_file);
    const db = new Map(exact('SELECT state_code, population_estimate, population_date, population_file FROM state_awards WHERE fiscal_year = ?', info.fiscal_year).map((r) => [r.state_code, r]));
    for (const s of file.states) {
      const r = db.get(s.code);
      assert.deepEqual([r.population_estimate === null ? null : Number(r.population_estimate), r.population_date, r.population_file], [s.population_estimate, s.population_estimate === null ? null : file.population_estimates.date, s.population_estimate === null ? null : file.population_estimates.file], `${info.fiscal_year} ${s.code}`);
    }
  }
});

test('every context check is recorded for every year it covers, run or not, and none fails', { skip }, () => {
  if (!P) return;
  const count = (like) => Number(exact('SELECT COUNT(*) AS n FROM validations WHERE check_id LIKE ?', like)[0].n);
  // CPI-U is BLS's own, read from BLS: there is no copy of it to check it against, so no such check is recorded.
  assert.equal(count('external.bls_cpi.%'), 0);
  assert.equal(count('revision.gdp.%'), P.years.filter((y) => y.fiscal_year >= 1948).length);
  const vintages = listed('census_population').filter((f) => /^v\d{4}$/.test(f.record_date) && Number(f.record_date.slice(1)) > 2020);
  assert.equal(count('revision.population.%'), vintages.length ? new Set(savedRows(vintages.at(-1).path).filter((r) => r.place === 'US').map((r) => r.year)).size : 0);
  assert.deepEqual(exact("SELECT fiscal_year, check_id, detail FROM validations WHERE (check_id LIKE 'revision.gdp.%' OR check_id LIKE 'revision.population.%' OR check_id LIKE 'internal.census_states_sum.%') AND status = 'fail'"), []);
  assert.ok(existsSync(join(ROOT, P.sources.gdp.raw_path)) && existsSync(join(ROOT, P.sources.cpi.raw_path)));
  for (const path of P.sources.cpi.raw_paths) assert.ok(existsSync(join(ROOT, path)), path);
});
