// What amounts are converted with (src/perspective.mjs): GDP, CPI-U and the population of each fiscal year. First on
// made-up rows, then over the saved files and the export. Each check over saved data is a relation between published
// rows, worked out here from the saved rows themselves, so it holds whatever BEA, BLS or the Census Bureau publish next.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { quartersOf, monthsOf, julyOf, gdpOf, cpiMonths, meanIndex, populationOf, populationBasis, perspectiveOf, statePopulation, perPerson } from '../src/perspective.mjs';
import { STATES, OMB_EDITION } from '../src/sources.mjs';
import { ROOT, skip, requireDatabase, exact, MANIFEST } from './database.mjs';

requireDatabase();

// --- On made-up rows ---

const quarter = (period, value) => ({ series: 'A191RC', period, value });
const month = (date, value) => ({ observation_date: `${date}-01`, value });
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

test('CPI-U: a month FRED leaves empty before a published one was never published; one empty at the end is not published yet', () => {
  const rows = [month('2029-10', ''), month('2029-11', '300.000'), month('2029-12', '301.500'), month('2030-01', '')];
  const c = cpiMonths(rows, ['2029-10', '2029-11', '2029-12', '2030-01', '2030-02']);
  assert.deepEqual(c, { published: [['2029-11', '300.000'], ['2029-12', '301.500']], never: ['2029-10'], missing: ['2030-01', '2030-02'] });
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
  const cpi = [...monthsOf(2029), ...monthsOf(2030), '2030-10'].map((m) => month(m, m === '2028-10' ? '' : '100.000'));
  return {
    years: [statement(2030, 12, '2030-09-30'), statement(2031, 1, '2030-11-15')],
    debtOnly: [{ fiscal_year: 2029, period: 'made up 2029', months: 12, figure: { date: '2029-09-30' } }],
    bea: [
      { key: '2030-12-20', file: { url: 'https://example.test/nipa', rows: quarters('2028Q4', ['100', '100', '100', '100', '200', '200', '200', '200']) } },
      { key: '2031-01-28', file: { url: 'https://example.test/nipa', rows: quarters('2028Q4', ['100', '100', '100', '100', '200', '200', '200', '204']) } },
    ],
    cpi: { rows: cpi },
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
  // A newer year that qualifies moves the base by itself; one missing a month of CPI-U does not.
  const later = inputs();
  later.years[1] = { ...later.years[1], months: 12, complete: true };
  assert.equal(perspectiveOf(later).base.fiscal_year, 2030, 'FY2031 has no CPI-U for most of its months yet');
  later.cpi.rows.push(...monthsOf(2031).slice(1).map((m) => month(m, '110.000')));
  assert.deepEqual([perspectiveOf(later).base.fiscal_year, perspectiveOf(later).base.months_used], [2031, 12]);
  // Without one of the three, there is no file.
  for (const missing of ['bea', 'cpi', 'census']) assert.equal(perspectiveOf({ ...inputs(), [missing]: missing === 'cpi' ? null : [] }), null, missing);
});

// --- Over the saved files and the export ---

const exported = (path) => JSON.parse(readFileSync(join(ROOT, 'data/export', path), 'utf8'));
const savedRows = (path) => JSON.parse(readFileSync(join(ROOT, path), 'utf8')).rows;
const listed = (source) => MANIFEST.files.filter((f) => f.source === source).sort((a, b) => (a.record_date < b.record_date ? -1 : 1));
const index = skip ? null : exported('index.json');
const P = index?.files.perspective ? exported(index.files.perspective) : null;
// The months of a fiscal year, and its four quarters, written out here apart from src/perspective.mjs.
const span = (fy, n = 12) => Array.from({ length: n }, (_, i) => { const start = fy >= 1977 ? 9 : 6; const m = start + i; return `${fy - 1 + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}`; });
const fourQuarters = (fy) => (fy >= 1977 ? [`${fy - 1}Q4`, `${fy}Q1`, `${fy}Q2`, `${fy}Q3`] : [`${fy - 1}Q3`, `${fy - 1}Q4`, `${fy}Q1`, `${fy}Q2`]);
const millionsCents = (text) => BigInt(text.replace(/,/g, '')) * 100_000_000n;

test('perspective.json is written exactly when GDP, CPI-U and the population are all saved, and runs from 1940 to the year in progress', { skip }, () => {
  const all = ['bea_nipa', 'fred_CPIAUCNS', 'census_population'].every((s) => listed(s).length > 0);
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

test('each fiscal year’s CPI-U is the mean of the months it lists, which with the months never published make up the year', { skip }, () => {
  if (!P) return;
  const fred = new Map(savedRows('data/raw/fred_CPIAUCNS.json').map((r) => [r.observation_date.slice(0, 7), r.value]));
  const lastValue = [...fred].filter(([, v]) => v !== '').map(([m]) => m).sort().at(-1);
  for (const y of P.years) {
    const at = `FY${y.fiscal_year}`;
    const months = span(y.fiscal_year, y.months);
    // Each listed month is FRED's, as published; each never-published month is empty in FRED with a later month published.
    for (const [m, text] of y.cpi_months) assert.equal(fred.get(m), text, `${at} ${m}`);
    for (const m of y.cpi_never) assert.ok(fred.get(m) === '' && m < lastValue, `${at} ${m}`);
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
    fred_CPIAUCNS: listed('fred_CPIAUCNS').flatMap((f) => savedRows(f.path).map((r) => [null, 'CPIAUCNS', r.observation_date.slice(0, 7), r.value === '' ? null : r.value, f.path])),
    bls_cpi: listed('bls_cpi').flatMap((f) => savedRows(f.path).map((r) => [f.record_date, 'CUUR0000SA0', `${r.year}-${r.period === 'M13' ? 'M13' : r.period.slice(1)}`, r.value === '-' ? null : r.value, f.path])),
    census_population: listed('census_population').sort((a, b) => (a.record_date === '1900-1999' ? -1 : b.record_date === '1900-1999' ? 1 : a.record_date === '2000-2010' ? -1 : b.record_date === '2000-2010' ? 1 : a.record_date < b.record_date ? -1 : 1)).flatMap((f) => savedRows(f.path).map((r) => [f.record_date, r.place, r.year, r.population, f.path])),
  };
  for (const [source, rows] of Object.entries(expect)) assert.deepEqual(stored(source).map((r) => [r.file, r.series, r.period, r.value_text, r.raw_path]), rows, source);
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
  assert.equal(count('external.bls_cpi.%'), P.years.length);
  assert.equal(count('revision.gdp.%'), P.years.filter((y) => y.fiscal_year >= 1948).length);
  const vintages = listed('census_population').filter((f) => /^v\d{4}$/.test(f.record_date) && Number(f.record_date.slice(1)) > 2020);
  assert.equal(count('revision.population.%'), vintages.length ? new Set(savedRows(vintages.at(-1).path).filter((r) => r.place === 'US').map((r) => r.year)).size : 0);
  assert.deepEqual(exact("SELECT fiscal_year, check_id, detail FROM validations WHERE (check_id LIKE 'external.bls_cpi.%' OR check_id LIKE 'revision.gdp.%' OR check_id LIKE 'revision.population.%' OR check_id LIKE 'internal.census_states_sum.%') AND status = 'fail'"), []);
  // BLS's saved months: every one in a year shown is compared with FRED, and agrees.
  const bls = listed('bls_cpi');
  if (bls.length) assert.ok(count('external.bls_cpi.%') > Number(exact("SELECT COUNT(*) AS n FROM validations WHERE check_id LIKE 'external.bls_cpi.%' AND status = 'skipped'")[0].n));
  assert.ok(existsSync(join(ROOT, P.sources.gdp.raw_path)) && existsSync(join(ROOT, P.sources.cpi.raw_path)));
});
