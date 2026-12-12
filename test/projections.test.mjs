// CBO's ten-year baseline (src/projections.mjs): how a vintage is read, what projections.json holds, and that no projection
// is ever an actual amount. Made-up vintages first; then the export the project has built, when it has one.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readVintage, projectionsOf, vintageLabel, SERIES, PROJECTED_YEARS } from '../src/projections.mjs';
import { CBO_VINTAGES, CBO_COMMIT, cboUrl } from '../src/sources.mjs';

// ---- Made up ----

/** A vintage's rows: each series OpenGov reads from `first` to `first + 10`, two shares (one for two years only), and another variable. */
function vintage({ first = 2030, years = 10, amounts = {} } = {}) {
  const rows = [];
  SERIES.forEach(([key, variable], i) => {
    for (let fy = first; fy <= first + years; fy++) rows.push({ date: `FY${fy}`, variable, value: amounts[key]?.[fy] ?? String((i + 1) * 100 + (fy - first) + 0.5) });
  });
  for (let fy = first; fy <= first + years; fy++) rows.push({ date: `FY${fy}`, variable: `proj_debt_held_by_public_gdp_share`, value: String(90 + fy - first) });
  rows.push({ date: `FY${first + 1}`, variable: `proj_deficit_total_gdp_share`, value: '-5.807' }, { date: `FY${first + 2}`, variable: `proj_deficit_total_gdp_share`, value: '-5.665' });
  for (let fy = first; fy <= first + years; fy++) rows.push({ date: `FY${fy}`, variable: 'proj_outlays_mandatory', value: '1' });
  return rows;
}
const file = (v, rows) => ({ url: cboUrl(v, 'a'.repeat(40)), request: { url: cboUrl(v, 'a'.repeat(40)), commit: 'a'.repeat(40), vintage: v }, rows });
const saved = (list) => list.map(([v, rows]) => ({ vintage: v, raw_path: `data/raw/cbo_baseline/${v}.json`, file: rows ? file(v, rows) : null }));
/** A finished Treasury year with the figures "how past projections compared" reads. */
const treasury = (fy, figures, complete = true) => ({ fiscal_year: fy, complete, figures: Object.fromEntries(Object.entries(figures).map(([id, value]) => [id, { id, value, label: `label of ${id}`, date: `${fy}-09-30` }])) });

test('a vintage is read as CBO wrote it: its first year is the earliest, and each series OpenGov reads runs from it to the last', () => {
  const r = readVintage(vintage(), '2029-01');
  assert.deepEqual([r.first_year, r.last_year], [2030, 2040]);
  assert.equal(r.values.get('proj_rev_total').get(2030), '100.5');
  assert.equal(r.values.get(`proj_deficit_total_gdp_share`).size, 2);
  assert.equal(PROJECTED_YEARS, 10);
});

test('a vintage is refused, naming why, when a series OpenGov reads lacks a year, a row is not a year, a variable and a number, or a year is given twice', () => {
  const rows = vintage();
  const without = (pred) => rows.filter((r) => !pred(r));
  assert.throws(() => readVintage(without((r) => r.variable === 'proj_outlays_net_interest'), 'v'), /CBO's baseline of v has no proj_outlays_net_interest, which OpenGov reads/);
  assert.throws(() => readVintage(without((r) => r.variable === 'proj_rev_total' && r.date === 'FY2035'), 'v'), /proj_rev_total has no value for FY2035\. The first year of a vintage is its actual year/);
  // The first, actual year is the earliest of any variable: a series that starts a year later lacks it.
  assert.throws(() => readVintage(without((r) => r.variable === 'proj_debt_held_by_public' && r.date === 'FY2030'), 'v'), /proj_debt_held_by_public has no value for FY2030/);
  assert.throws(() => readVintage([...rows, { date: 'FY2031', variable: 'proj_rev_total', value: '1' }], 'v'), /proj_rev_total is given twice for FY2031/);
  assert.throws(() => readVintage([...rows, { date: '2031', variable: 'x', value: '1' }], 'v'), /is dated "2031", not a fiscal year/);
  assert.throws(() => readVintage([...rows, { date: 'FY2031', variable: 'Total Revenue', value: '1' }], 'v'), /names the variable "Total Revenue"/);
  assert.throws(() => readVintage([...rows, { date: 'FY2031', variable: 'x', value: 'n/a' }], 'v'), /has the value "n\/a", which is not a number/);
  assert.throws(() => readVintage([...rows, { date: 'FY2031', variable: 'x', value: '1e5' }], 'v'), /which is not a number/);
  assert.throws(() => readVintage(vintage({ years: 9 }), 'v'), /runs from FY2030 to FY2039: fewer than 10 projected years, so it is taken for a cut-off file/);
  assert.throws(() => readVintage([], 'v'), /has no rows/);
});

test('a vintage is named by the month CBO published it', () => {
  assert.deepEqual(['2024-06', '2025-01', '2026-02'].map(vintageLabel), ['June 2024', 'January 2025', 'February 2026']);
  assert.throws(() => vintageLabel('2026-13'), /not a vintage of CBO's baseline/);
});

test('projections.json: vintages newest first, each series its projected years only, as published, dollars rounded on their digits', () => {
  const p = projectionsOf({ vintages: saved([['2028-06', vintage({ first: 2027 })], ['2029-01', vintage({ amounts: { balance: { 2031: '-1832.3809999999994' } } })]]), commit: 'a'.repeat(40), years: [] });
  assert.deepEqual([p.publisher, p.dataset, p.repository, p.newest], ['Congressional Budget Office', '10-Year Budget Projections', 'US-CBO/cbo-data', '2029-01']);
  assert.deepEqual(p.vintages.map((v) => [v.vintage, v.label, v.first_year, v.raw_path]), [['2029-01', 'January 2029', 2030, 'data/raw/cbo_baseline/2029-01.json'], ['2028-06', 'June 2028', 2027, 'data/raw/cbo_baseline/2028-06.json']]);
  const v = p.vintages[0];
  assert.deepEqual(Object.keys(v.series), ['receipts', 'outlays', 'balance', 'net_interest', 'debt_public', 'receipts_share', 'outlays_share', 'balance_share', 'net_interest_share', 'debt_public_share']);
  // Never the first year, which is actual: from the year after it.
  assert.deepEqual(v.series.receipts.values.map((x) => x.fiscal_year), Array.from({ length: 10 }, (_, i) => 2031 + i));
  assert.deepEqual([v.series.receipts.variable, v.series.receipts.unit, v.series.receipts.values[0]], ['proj_rev_total', 'dollars', { fiscal_year: 2031, value: 101_500_000_000, text: '101.5' }]);
  // A deficit stays negative, and CBO's floating-point digits are kept as text and rounded to the cent in dollars.
  assert.deepEqual(v.series.balance.values[0], { fiscal_year: 2031, value: -1_832_381_000_000, text: '-1832.3809999999994' });
  // A share holds only the years CBO publishes it for, and none of a series it does not publish as a share.
  assert.deepEqual(v.series.balance_share, { variable: `proj_deficit_total_gdp_share`, unit: 'percent of GDP', values: [{ fiscal_year: 2031, value: -5.807, text: '-5.807' }, { fiscal_year: 2032, value: -5.665, text: '-5.665' }] });
  assert.deepEqual(v.series.receipts_share.values, []);
  assert.deepEqual(v.series.debt_public_share.values.map((x) => x.fiscal_year), Array.from({ length: 10 }, (_, i) => 2031 + i));
});

test('how past projections compared: the first year each vintage projected, once Treasury\'s September statement has it, against Treasury\'s figure as last revised, else September\'s', () => {
  const years = [
    treasury(2028, { balance: -10, balance_latest: -11, 'debt.public_budget': 500, 'function.net_interest': 40 }),
    treasury(2031, { balance: -20, 'function.net_interest': 60 }),
  ];
  const vintages = saved([['2027-06', vintage({ first: 2027 })], ['2028-02', vintage({ first: 2028 })], ['2029-01', vintage({ first: 2030 })]]);
  const p = projectionsOf({ vintages, commit: 'a'.repeat(40), years: [...years, treasury(2029, { balance: -30 }, false)] });
  // 2027-06 projected 2028 first; 2029-01 projected 2031 first (no Table 6 that year: its debt is left out); 2028-02 projected
  // 2029, which is not finished.
  assert.deepEqual(p.track_record.map((t) => [t.vintage, t.fiscal_year, t.series, t.actual, t.actual_from.figure_id]), [['2029-01', 2031, 'balance', -20, 'balance'], ['2029-01', 2031, 'net_interest', 60, 'function.net_interest'], ['2027-06', 2028, 'balance', -11, 'balance_latest'], ['2027-06', 2028, 'debt_public', 500, 'debt.public_budget'], ['2027-06', 2028, 'net_interest', 40, 'function.net_interest']]);
  const t = p.track_record[0];
  assert.deepEqual([t.label, t.projected, t.projected_text, t.actual_from], ['January 2029', 301_500_000_000, '301.5', { figure_id: 'balance', file: 'fiscal-years/2031.json', label: 'label of balance, Treasury\'s statement of 2031-09-30' }]);
});

test('a vintage not saved at the pinned commit is left out, the newest saved is `newest`, and with none saved there is no projections.json', () => {
  const p = projectionsOf({ vintages: saved([['2028-06', vintage({ first: 2027 })], ['2029-01', null]]), commit: 'a'.repeat(40), years: [] });
  assert.deepEqual([p.newest, p.vintages.map((v) => v.vintage)], ['2028-06', ['2028-06']]);
  assert.equal(projectionsOf({ vintages: saved([['2029-01', null]]), commit: 'a'.repeat(40), years: [] }), null);
});

// ---- The export the project has built ----

const DIR = fileURLToPath(new URL('../data/export', import.meta.url));
const index = existsSync(join(DIR, 'index.json')) ? JSON.parse(readFileSync(join(DIR, 'index.json'), 'utf8')) : null;
const built = index?.files?.projections ? JSON.parse(readFileSync(join(DIR, index.files.projections), 'utf8')) : null;
const RAW = fileURLToPath(new URL('../data/raw', import.meta.url));
const manifest = JSON.parse(readFileSync(join(RAW, 'manifest.json'), 'utf8'));
const atCommit = (v) => manifest.files.some((f) => f.source === 'cbo_baseline' && f.record_date === v && f.url === cboUrl(v, CBO_COMMIT));
const skipBuilt = built ? false : 'data/export has no projections.json';

test('projections.json lists every pinned vintage saved at the pinned commit, newest first; `newest` is the last of CBO_VINTAGES', { skip: skipBuilt }, () => {
  const listed = CBO_VINTAGES.filter(atCommit);
  assert.deepEqual(built.vintages.map((v) => v.vintage), [...listed].reverse());
  assert.equal(built.newest, listed.at(-1));
  if (listed.length === CBO_VINTAGES.length) assert.equal(built.newest, CBO_VINTAGES.at(-1));
  assert.equal(built.commit, CBO_COMMIT);
  for (const v of built.vintages) {
    assert.deepEqual([v.url, v.raw_path, v.label], [cboUrl(v.vintage, CBO_COMMIT), `data/raw/cbo_baseline/${v.vintage}.json`, vintageLabel(v.vintage)]);
    // Projected years only: every value is after the vintage's first, actual year.
    for (const [key, s] of Object.entries(v.series)) assert.ok(s.values.every((x) => x.fiscal_year > v.first_year), `${v.vintage} ${key}`);
    for (const [key] of SERIES) assert.ok(v.series[key].values.length >= PROJECTED_YEARS, `${v.vintage} ${key}`);
    // Each share is CBO's variable for the same series with _gdp_share, as CBO names it.
    for (const [key, variable] of SERIES) assert.deepEqual([v.series[key].variable, v.series[`${key}_share`].variable, v.series[`${key}_share`].unit], [variable, `${variable}_gdp_share`, 'percent of GDP'], `${v.vintage} ${key}`);
  }
  // How past projections compared: only finished years, each the first a vintage projected.
  const finished = new Set(index.fiscal_years.filter((y) => y.complete).map((y) => y.fiscal_year));
  for (const t of built.track_record) {
    const v = built.vintages.find((x) => x.vintage === t.vintage);
    assert.ok(finished.has(t.fiscal_year) && t.fiscal_year === v.first_year + 1, `${t.vintage} ${t.series} ${t.fiscal_year}`);
    const fig = JSON.parse(readFileSync(join(DIR, t.actual_from.file), 'utf8')).figures[t.actual_from.figure_id];
    assert.deepEqual([t.actual, t.actual_from.file], [fig.value, `fiscal-years/${t.fiscal_year}.json`]);
  }
});

test('no projection is an actual amount: none is a figure, a part of the flow or a year of history.json', { skip: skipBuilt }, () => {
  const projected = new Map(); // fiscal year -> projected dollar amounts of any vintage
  for (const v of built.vintages) for (const [key] of SERIES) for (const x of v.series[key].values) (projected.get(x.fiscal_year) ?? projected.set(x.fiscal_year, new Set()).get(x.fiscal_year)).add(x.value);
  assert.ok(projected.size > 0);
  for (const name of readdirSync(join(DIR, 'fiscal-years'))) {
    const y = JSON.parse(readFileSync(join(DIR, 'fiscal-years', name), 'utf8'));
    const amounts = projected.get(y.fiscal_year) ?? new Set();
    for (const f of Object.values(y.figures)) {
      assert.ok(f.src !== 'cbo_baseline' && !/(^|\.)proj_/.test(f.id), `${name} ${f.id}`);
      assert.ok(!amounts.has(f.value), `${name} ${f.id} is a projected amount`);
    }
    // The flow is made of the year's own figures.
    for (const id of [...y.flow.sources, ...y.flow.uses].map((x) => x.id)) assert.ok(id in y.figures, `${name} flow ${id}`);
  }
  if (!index.files.history) return;
  const history = JSON.parse(readFileSync(join(DIR, index.files.history), 'utf8'));
  const finished = Math.max(...index.fiscal_years.filter((y) => y.complete).map((y) => y.fiscal_year));
  assert.ok(history.years.every((h) => h.fiscal_year <= finished), 'history.json has a year after the newest finished one');
  assert.ok(!/cbo_baseline|proj_/.test(JSON.stringify(history)));
  for (const h of history.years) for (const key of ['receipts', 'outlays', 'balance', 'debt_public_budget', 'net_interest']) assert.ok(!(projected.get(h.fiscal_year) ?? new Set()).has(h[key]), `history ${h.fiscal_year} ${key}`);
});
