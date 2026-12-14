// Checks data/export/, the files the site actually loads, against the built database, value by value.
//
// The export is written by a different function from the database (writeExport and writeDatabase in
// src/build.mjs), so the database tests alone say nothing about what a visitor sees. This walks every
// export file and compares each number, label, and list with the database row it should equal.
// A missing database fails this file (see database.mjs). Run `npm run build` first.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, skip, requireDatabase, exact, cents } from './database.mjs';
// The Charts tab's allow-list of views and its default chart: data written by hand, which the catalog must follow.
import { VIEWS, DEFAULT } from '../src/charts-catalog.mjs';
import { FROM, WEEKLY, NARA, inaugurationOf, congressStart } from '../src/terms.mjs';

requireDatabase();

const DIR = join(ROOT, 'data/export');
const read = (p) => JSON.parse(readFileSync(join(DIR, p), 'utf8'));

// Whole cents (a BigInt from the database) as the number of dollars the export should carry: the
// nearest floating-point number to the exact amount. Written out here, not imported from the code under test.
const dollars = (cents) => {
  if (cents === null || cents === undefined) return null;
  const digits = (cents < 0n ? -cents : cents).toString().padStart(3, '0');
  return Number(`${cents < 0n ? '-' : ''}${digits.slice(0, -2)}.${digits.slice(-2)}`);
};
// A published JSON number (USAspending) as whole cents, to compare with the database's integer.
const asCents = (n) => (n === null || n === undefined ? null : BigInt(Math.round(n * 100)));
const int = (v) => (v === null || v === undefined ? null : Number(v));
const flag = (v) => Boolean(Number(v));

// Every comparison goes through here, so the last test can say how much was actually compared.
const text = (v) => JSON.stringify(v, (key, x) => (typeof x === 'bigint' ? `${x} cents` : x));
let compared = 0;
function differences() {
  const off = [];
  const eq = (where, exported, stored) => {
    compared++;
    const a = exported === undefined ? null : exported, b = stored === undefined ? null : stored;
    if (!(a === b || text(a) === text(b))) off.push({ where, export: text(a), database: text(b) });
  };
  return { off, eq };
}
const done = (off) => assert.deepEqual(off.slice(0, 10), [], `${off.length} value(s) in the export differ from the database`);
const group = (rows, key) => Object.groupBy(rows, key);

const index = skip ? null : read('index.json');

test('the export holds exactly the files the index names, and each year the database has', { skip }, () => {
  const onDisk = readdirSync(DIR, { recursive: true }).map((p) => p.split('\\').join('/')).filter((p) => p.endsWith('.json')).sort();
  const years = (table, column = 'fiscal_year') => exact(`SELECT DISTINCT ${column} AS y FROM ${table} ORDER BY 1`).map((r) => Number(r.y));
  const expected = [
    'index.json', 'debt.json', 'validations.json',
    ...exact('SELECT fiscal_year AS y FROM fiscal_years WHERE has_statement = 1').map((r) => `fiscal-years/${r.y}.json`),
    ...years('state_awards').map((y) => `states/${y}.json`),
    ...years('spending_detail').map((y) => `detail/${y}.json`),
    ...years('state_detail').flatMap((y) => [`state-detail/${y}.json`, `counties/${y}.json`]),
    ...years('state_budgets', 'year').map((y) => `state-budgets/${y}.json`),
    // The further files index.json names, and the one the database has the data for.
    ...Object.values(index.files).filter(Boolean),
    ...years('budget_accounts').map((y) => `accounts/${y}.json`),
    // Each part of each series the Charts catalog lists.
    ...(index.files.charts ? read(index.files.charts).series.flatMap((s) => s.parts.map((p) => p.file)) : []),
  ].sort();
  assert.equal(index.files.trust_funds, exact("SELECT COUNT(*) AS n FROM figures WHERE kind = 'trust_fund'")[0].n > 0n ? 'trust-funds.json' : null);
  const series = (source) => exact('SELECT COUNT(*) AS n FROM series_values WHERE source_id = ?', source)[0].n > 0n;
  assert.deepEqual([index.files.debt_holders, index.files.interest_rates], [series('ofs2_ownership') ? 'debt-holders.json' : null, series('avg_interest_rates') ? 'interest-rates.json' : null]);
  // A file left over from an earlier build, or one the database has no data for, would be a page of stale numbers.
  assert.deepEqual(onDisk, expected);
});

test('index.json: the headline numbers, the list of years, and the sources match the database', { skip }, () => {
  const { off, eq } = differences();
  const meta = Object.fromEntries(exact('SELECT key, value FROM meta').map((r) => [r.key, r.value]));
  eq('default_fiscal_year', index.default_fiscal_year, Number(meta.default_fiscal_year));
  eq('data_changed_at', index.data_changed_at, exact('SELECT MAX(changed_at) AS t FROM raw_files')[0].t);
  const years = exact('SELECT * FROM fiscal_years WHERE has_statement = 1 ORDER BY fiscal_year');
  eq('number of fiscal years', index.fiscal_years.length, years.length);
  const value = new Map(exact("SELECT fiscal_year, id, value_cents FROM figures WHERE id IN ('receipts.total', 'outlays.total', 'balance', 'debt.total')").map((r) => [`${r.fiscal_year}|${r.id}`, r.value_cents]));
  const debtDate = new Map(exact("SELECT fiscal_year, record_date FROM figures WHERE id = 'debt.total'").map((r) => [Number(r.fiscal_year), r.record_date]));
  const has = (table) => new Set(exact(`SELECT DISTINCT fiscal_year AS y FROM ${table}`).map((r) => Number(r.y)));
  const withStates = has('state_awards'), withDetail = has('spending_detail'), withAccounts = has('budget_accounts');
  index.fiscal_years.forEach((y, i) => {
    const d = years[i], fy = y.fiscal_year, at = `fiscal year ${fy}`;
    eq(`${at} year`, fy, Number(d.fiscal_year));
    eq(`${at} record_date`, y.record_date, d.record_date);
    eq(`${at} months`, y.months, Number(d.months));
    eq(`${at} complete`, y.complete, flag(d.complete));
    eq(`${at} period`, y.period, d.period);
    eq(`${at} receipts`, y.receipts, dollars(value.get(`${fy}|receipts.total`)));
    eq(`${at} outlays`, y.outlays, dollars(value.get(`${fy}|outlays.total`)));
    eq(`${at} balance`, y.balance, dollars(value.get(`${fy}|balance`)));
    eq(`${at} debt`, y.debt, dollars(value.get(`${fy}|debt.total`)));
    // The debt carries its own date: for the year in progress it is a later day than the statement's.
    eq(`${at} debt_date`, y.debt_date, debtDate.get(fy) ?? null);
    eq(`${at} file`, y.file, `fiscal-years/${fy}.json`);
    eq(`${at} states_file`, y.states_file, withStates.has(fy) ? `states/${fy}.json` : null);
    eq(`${at} detail_file`, y.detail_file, withDetail.has(fy) ? `detail/${fy}.json` : null);
    eq(`${at} accounts_file`, y.accounts_file, withAccounts.has(fy) ? `accounts/${fy}.json` : null);
  });
  eq('state_detail_years', index.state_detail_years, exact('SELECT DISTINCT fiscal_year AS y FROM state_detail ORDER BY 1').map((r) => Number(r.y)));
  eq('state_budget_years', index.state_budget_years, exact('SELECT DISTINCT year AS y FROM state_budgets ORDER BY 1').map((r) => Number(r.y)));
  // The summary counts the checks made when the data was built. A live freshness check, if one was run since, is not part of the export.
  const counts = Object.fromEntries(exact("SELECT status, COUNT(*) AS n FROM validations WHERE kind != 'freshness' GROUP BY status").map((r) => [r.status, Number(r.n)]));
  for (const status of ['pass', 'fail', 'revised', 'known', 'skipped']) eq(`validation_summary.${status}`, index.validation_summary[status], counts[status] ?? 0);
  const sources = exact('SELECT * FROM sources');
  eq('number of sources', Object.keys(index.sources).length, sources.length);
  for (const s of sources) {
    const e = index.sources[s.id];
    for (const k of ['role', 'title', 'subtitle', 'publisher', 'dataset_page', 'cadence', 'used_for']) eq(`source ${s.id} ${k}`, e?.[k], s[k]);
  }
  done(off);
});

// What the database says about each year of award data: the end of the fiscal year, when the file was
// downloaded, and whether that was late enough for the year's awards to count as settled.
const awardYears = (source) => new Map(exact('SELECT * FROM award_years WHERE source_id = ?', source).map((a) => [Number(a.fiscal_year), { fiscal_year_end: a.fiscal_year_end, downloaded_at: a.downloaded_at, awards_settled: flag(a.settled), raw_path: a.raw_path }]));
const awardsOf = (file) => ({ fiscal_year_end: file.fiscal_year_end, downloaded_at: file.downloaded_at, awards_settled: file.awards_settled, raw_path: file.raw_path });

const validationRow = (v) => ({ fiscal_year: int(v.fiscal_year), check_id: v.check_id, kind: v.kind, name: v.name, ours: dollars(v.ours_cents), theirs: dollars(v.theirs_cents), diff: dollars(v.diff_cents), tolerance: dollars(v.tolerance_cents), status: v.status, compared_with: v.compared_with, detail: v.detail });

test('fiscal year files: every figure, its published rows, every list, and every check match the database', { skip }, () => {
  const { off, eq } = differences();
  const figures = group(exact('SELECT * FROM figures ORDER BY fiscal_year, rank'), (f) => f.fiscal_year);
  const rows = group(exact('SELECT * FROM figure_rows ORDER BY fiscal_year, figure_id, position'), (r) => `${r.fiscal_year}|${r.figure_id}`);
  const flows = group(exact('SELECT * FROM flow ORDER BY fiscal_year, side, position'), (r) => r.fiscal_year);
  const checks = group(exact("SELECT * FROM validations WHERE kind != 'freshness' ORDER BY rowid"), (v) => v.fiscal_year);
  const spans = new Map(exact('SELECT * FROM fiscal_years').map((y) => [Number(y.fiscal_year), y]));
  for (const info of index.fiscal_years) {
    const fy = info.fiscal_year, y = read(info.file), at = `FY${fy}`;
    const stored = figures[fy];
    const span = spans.get(fy);
    eq(`${at} fiscal_year`, y.fiscal_year, fy);
    eq(`${at} record_date`, y.record_date, span.record_date);
    eq(`${at} months`, y.months, Number(span.months));
    eq(`${at} complete`, y.complete, flag(span.complete));
    eq(`${at} period`, y.period, span.period);
    eq(`${at} number of figures`, Object.keys(y.figures).length, stored.length);
    for (const f of stored) {
      const e = y.figures[f.id], where = `${at} ${f.id}`;
      if (!e) { eq(`${where} exists`, null, f.id); continue; }
      eq(`${where} id`, e.id, f.id);
      eq(`${where} label`, e.label, f.label);
      eq(`${where} desc`, e.desc, f.description);
      eq(`${where} value`, e.value, dollars(f.value_cents));
      eq(`${where} prior`, e.prior, dollars(f.prior_cents));
      eq(`${where} src`, e.src, f.source_id);
      eq(`${where} date`, e.date, f.record_date);
      eq(`${where} field`, e.field, f.field);
      eq(`${where} calc`, e.calc, f.calc);
      eq(`${where} verify_url`, e.verify_url, f.verify_url);
      eq(`${where} raw_path`, e.raw_path, f.raw_path);
      eq(`${where} rows`, e.rows.map(([line, desc, amount]) => [int(line), desc, amount]), (rows[`${fy}|${f.id}`] ?? []).map((r) => [int(r.line), r.description, r.amount]));
    }
    // The lists, in the order the site draws them: largest first, as ranked in the database.
    const ranked = (where) => stored.filter(where).map((f) => f.id);
    eq(`${at} receipts`, y.receipts, ranked((f) => f.kind === 'receipt'));
    eq(`${at} functions`, y.functions, ranked((f) => f.kind === 'function'));
    eq(`${at} agencies`, y.agencies.map((a) => a.id), ranked((f) => f.kind === 'agency'));
    // The lines beneath the agencies. (The two parts of the debt point at debt.total too, but are not a list of the statement's.)
    const parents = group(stored.filter((f) => f.parent_id && ['bureau', 'line'].includes(f.kind)), (f) => f.parent_id);
    eq(`${at} parents with children`, Object.keys(y.children).sort(), Object.keys(parents).sort());
    for (const [id, kids] of Object.entries(parents)) eq(`${at} children of ${id}`, y.children[id], kids.map((f) => f.id));
    for (const a of y.agencies) eq(`${at} agency list ${a.id}`, a.children, y.children[a.id] ?? []);
    const side = (name) => flows[fy].filter((r) => r.side === name).map((r) => ({ id: r.figure_id, kind: r.kind }));
    eq(`${at} flow sources`, y.flow.sources, side('source'));
    eq(`${at} flow uses`, y.flow.uses, side('use'));
    eq(`${at} flow center`, y.flow.center, side('center')[0].id);
    const mine = (checks[fy] ?? []).map(validationRow);
    eq(`${at} number of checks`, y.validations.length, mine.length);
    mine.forEach((v, i) => eq(`${at} check ${v.check_id}`, y.validations[i], v));
  }
  done(off);
});

test('a figure carries `restated` exactly when its check against the next September statement is revised, with that statement’s amount, date, and rows', { skip }, () => {
  const { off, eq } = differences();
  const checks = new Map(exact("SELECT fiscal_year, check_id, status, theirs_cents FROM validations WHERE check_id LIKE 'revision.part.%'").map((v) => [`${v.fiscal_year}|${v.check_id.slice('revision.part.'.length)}`, v]));
  const later = new Map(exact("SELECT fiscal_year, record_date FROM fiscal_years WHERE has_statement = 1 AND complete = 1").map((y) => [Number(y.fiscal_year), y.record_date]));
  // The column of each table that restates the year before, written out here.
  const PRIOR = { mts_table_9: 'prior_fytd_rcpt_outly_amt', mts_table_5: 'prior_fytd_net_outly_amt' };
  let restated = 0;
  for (const info of index.fiscal_years) {
    const y = read(info.file);
    for (const [id, f] of Object.entries(y.figures)) {
      const v = checks.get(`${info.fiscal_year}|${id}`), where = `FY${info.fiscal_year} ${id}`;
      eq(`${where} restated is there exactly when its check is revised`, Boolean(f.restated), v?.status === 'revised');
      if (!f.restated) continue;
      restated++;
      const date = later.get(info.fiscal_year + 1), field = PRIOR[f.src];
      eq(`${where} restated`, { ...f.restated, verify_url: null }, { value: dollars(v.theirs_cents), date, field, verify_url: null, raw_path: `data/raw/${f.src}/${date}.json` });
      // The request asks for that statement's prior-year column on the rows the amount was added up from, and those
      // rows, read from the saved file, add up to it.
      const u = new URL(f.restated.verify_url), filter = u.searchParams.get('filter'), fields = u.searchParams.get('fields').split(',');
      eq(`${where} request`, [u.pathname.endsWith(`/${f.src}`), filter.startsWith(`record_date:eq:${date},src_line_nbr:`), fields.includes(field)], [true, true, true]);
      const lines = /src_line_nbr:(?:eq:(\d+)|in:\(([\d,]+)\))/.exec(filter).slice(1).find(Boolean).split(',');
      const rows = exact(`SELECT json_extract(data, '$.${field}') AS amount FROM raw_rows WHERE source_id = ? AND record_date = ? AND line IN (${lines.map(() => '?').join(',')})`, f.src, date, ...lines.map(BigInt));
      eq(`${where} the rows asked for`, rows.length, lines.length);
      eq(`${where} the rows asked for add up to it`, rows.reduce((t, r) => t + cents(r.amount), 0n), v.theirs_cents);
    }
  }
  assert.ok(restated > 0, 'no figure carries a restated amount');
  done(off);
});

test('index.json names each further file by its key, or null until it is written', { skip }, () => {
  assert.deepEqual(Object.keys(index.files), ['trust_funds', 'debt_holders', 'interest_rates', 'perspective', 'history', 'request', 'projections', 'charts', 'terms', 'bills']);
  for (const [key, path] of Object.entries(index.files)) if (path !== null) assert.ok(readdirSync(DIR, { recursive: true }).map((p) => p.split('\\').join('/')).includes(path), `${key}: ${path} is not in data/export`);
});

test('trust-funds.json: every fund’s figures are those of its year’s file and of the database', { skip }, () => {
  if (!index.files.trust_funds) return;
  const { off, eq } = differences();
  const file = read(index.files.trust_funds);
  eq('source', [file.source, file.title], ['mts_table_8', index.sources.mts_table_8.title]);
  eq('funds', file.funds.map((f) => [f.key, f.line_code]), [['oasi', '90'], ['di', '50'], ['hi', '80'], ['smi', '100']]);
  const stored = new Map(exact("SELECT fiscal_year, id, value_cents, record_date, verify_url, raw_path FROM figures WHERE kind = 'trust_fund'").map((f) => [`${f.fiscal_year}|${f.id}`, f]));
  const withTable8 = exact("SELECT DISTINCT fiscal_year FROM figures WHERE kind = 'trust_fund' ORDER BY 1").map((r) => Number(r.fiscal_year));
  eq('years', file.years.map((y) => y.fiscal_year), withTable8);
  for (const y of file.years) {
    const info = index.fiscal_years.find((x) => x.fiscal_year === y.fiscal_year), whole = read(info.file), at = `FY${y.fiscal_year}`;
    eq(`${at} year`, [y.complete, y.record_date, y.period, y.raw_path], [info.complete, info.record_date, info.period, `data/raw/mts_table_8/${info.record_date}.json`]);
    const figures = [...file.funds.flatMap((f) => ['in', 'out', 'excess', 'held_start', 'held_end'].map((part) => [`trust.${f.key}.${part}`, y.funds[f.key][part]])), ['trust.total.in', y.totals.in], ['trust.total.out', y.totals.out]];
    for (const [id, f] of figures) {
      // The same figure as in the year's own file, links and all, and the database's amount.
      eq(`${at} ${id}`, f, whole.figures[id] ?? null);
      const row = stored.get(`${y.fiscal_year}|${id}`);
      eq(`${at} ${id} value`, f?.value ?? null, row ? dollars(row.value_cents) : null);
      if (row) eq(`${at} ${id} links`, [f.verify_url, f.raw_path, f.date], [row.verify_url, row.raw_path, row.record_date]);
    }
  }
  done(off);
});

test('gov_accounts: every account listed is a row of the saved Schedule D with a closing balance, and every such row is listed', { skip }, () => {
  const { off, eq } = differences();
  let years = 0;
  for (const info of index.fiscal_years) {
    const g = read(info.file).gov_accounts, at = `FY${info.fiscal_year}`;
    const saved = exact("SELECT line, json_extract(data, '$.classification_desc') AS name, json_extract(data, '$.close_month_acct_bal_amt') AS close, json_extract(data, '$.begin_year_acct_bal_amt') AS begin, json_extract(data, '$.line_code_nbr') AS code FROM raw_rows WHERE source_id = 'mts_table_6d' AND record_date = ? ORDER BY line", info.record_date);
    if (!saved.length) { eq(`${at} gov_accounts`, g, null); continue; }
    years++;
    eq(`${at} source`, [g.record_date, g.src, g.raw_path], [info.record_date, 'mts_table_6d', `data/raw/mts_table_6d/${info.record_date}.json`]);
    const listed = saved.filter((r) => r.close !== 'null' && r.close !== null);
    eq(`${at} rows`, g.rows.map((r) => [r.line, r.name, r.close_text, r.begin_text]), listed.map((r) => [Number(r.line), r.name, r.close, r.begin === 'null' ? null : r.begin]));
    for (const r of g.rows) eq(`${at} line ${r.line} amounts`, [r.close, r.begin], [dollars(cents(r.close_text)), r.begin_text === null ? null : dollars(cents(r.begin_text))]);
    // The schedule's own totals, by Treasury's line code.
    const total = (code) => { const r = saved.find((x) => String(x.code) === code); return { value: dollars(cents(r.close)), text: r.close, line: Number(r.line) }; };
    eq(`${at} totals`, [g.total, g.trust_funds, g.federal_funds], [total('8437'), total('8436'), total('8073')]);
  }
  assert.ok(years > 0, 'no year has Schedule D');
  done(off);
});

// The values series_values holds for one source, by series and period: its text as published, or null.
const seriesOf = (source) => new Map(exact('SELECT series, period, value_text, unit, raw_path FROM series_values WHERE source_id = ?', source).map((r) => [`${r.series}|${r.period}`, r]));

test('interest-rates.json: every month’s rate for every type of security is the database’s, as published', { skip }, () => {
  if (!index.files.interest_rates) return;
  const { off, eq } = differences();
  const file = read(index.files.interest_rates), stored = seriesOf('avg_interest_rates');
  eq('source', [file.source, file.title, file.raw_path], ['avg_interest_rates', index.sources.avg_interest_rates.title, 'data/raw/avg_interest_rates.json']);
  eq('series', file.series.map((s) => s.key), ['total', 'marketable', 'bills', 'notes', 'bonds', 'tips', 'frn', 'gas']);
  eq('months', file.months.map((m) => m.record_date), [...new Set([...stored.values()].map((r) => r.period))].sort());
  for (const m of file.months) {
    for (const { key } of file.series) {
      const row = stored.get(`${key}|${m.record_date}`), at = `${m.record_date} ${key}`;
      eq(`${at} text`, m.text[key], row?.value_text ?? null);
      eq(`${at} rate`, m.rates[key], row?.value_text == null ? null : Number(row.value_text));
      if (row) eq(`${at} unit and file`, [row.unit, row.raw_path], ['percent', file.raw_path]);
    }
    eq(`${m.record_date} request`, new URL(m.verify_url).searchParams.get('filter'), `record_date:eq:${m.record_date}`);
  }
  // Every stored value is in the file.
  eq('number of values', file.months.reduce((n, m) => n + Object.keys(m.text).filter((key) => stored.has(`${key}|${m.record_date}`)).length, 0), stored.size);
  done(off);
});

test('debt-holders.json: every quarter’s holdings are the database’s, as published, and each Federal Reserve figure is its two published parts’ difference', { skip }, () => {
  if (!index.files.debt_holders) return;
  const { off, eq } = differences();
  const file = read(index.files.debt_holders), stored = seriesOf('ofs2_ownership');
  eq('source', [file.source, file.title, file.raw_path, file.unit], ['ofs2_ownership', index.sources.ofs2_ownership.title, 'data/raw/ofs2_ownership.json', 'billions of dollars, one decimal, as published']);
  eq('quarters', file.quarters.map((q) => q.end_of_month), [...new Set([...stored.values()].map((r) => r.period))].sort());
  const PRIVATE = ['depository_institutions', 'savings_bonds', 'private_pensions', 'state_local_pensions', 'insurance_companies', 'mutual_funds', 'state_local_governments', 'foreign_and_international', 'other_investors'];
  for (const q of file.quarters) {
    for (const { key } of file.owners) {
      const row = stored.get(`${key}|${q.end_of_month}`), at = `${q.end_of_month} ${key}`;
      eq(`${at} text`, q.text[key], row?.value_text ?? null);
      eq(`${at} value`, q.values[key], row?.value_text == null ? null : Number(row.value_text));
      if (row) eq(`${at} unit`, row.unit, 'billions');
    }
    eq(`${q.end_of_month} detail`, q.detail, PRIVATE.every((key) => stored.get(`${key}|${q.end_of_month}`)?.value_text != null));
  }
  // The Federal Reserve: OFS-2's stored text, in billions, minus the saved Debt to the Penny row of the day named, to the cent.
  for (const f of file.fed) {
    const both = stored.get(`fed_and_accounts|${f.end_of_month}`).value_text, [whole, tenth] = both.split('.');
    const [penny] = exact("SELECT json_extract(data, '$.intragov_hold_amt') AS amount FROM raw_rows WHERE source_id = 'debt_to_penny_fy_end' AND record_date = ?", f.made_of[1].date);
    eq(`fed ${f.end_of_month} parts`, f.made_of.map((m) => [m.source, m.text]), [['ofs2_ownership', both], ['debt_to_penny_fy_end', penny.amount]]);
    eq(`fed ${f.end_of_month} value`, f.value, dollars(BigInt(whole) * 100_000_000_000n + BigInt(tenth) * 10_000_000_000n - cents(penny.amount)));
  }
  eq('number of values', file.quarters.reduce((n, q) => n + Object.keys(q.text).filter((key) => stored.has(`${key}|${q.end_of_month}`)).length, 0), stored.size);
  done(off);
});

test('debt.json: every year’s debt matches the database', { skip }, () => {
  const { off, eq } = differences();
  const debt = read('debt.json');
  const stored = exact("SELECT f.*, r.amount FROM figures f JOIN figure_rows r ON r.fiscal_year = f.fiscal_year AND r.figure_id = f.id WHERE f.id = 'debt.total' ORDER BY f.fiscal_year");
  eq('number of years', debt.length, stored.length);
  assert.ok(stored.length >= 239);
  stored.forEach((f, i) => {
    const e = debt[i], where = `FY${f.fiscal_year}`;
    eq(`${where} fiscal_year`, e.fiscal_year, int(f.fiscal_year));
    eq(`${where} value`, e.value, dollars(f.value_cents));
    eq(`${where} prior`, e.prior, dollars(f.prior_cents));
    eq(`${where} date`, e.date, f.record_date);
    eq(`${where} src`, e.src, f.source_id);
    eq(`${where} published text`, e.rows, [[null, null, f.amount]]);
    eq(`${where} verify_url`, e.verify_url, f.verify_url);
    eq(`${where} raw_path`, e.raw_path, f.raw_path);
  });
  done(off);
});

test('states files: every state’s amount, population, and per-person figure match the database', { skip }, () => {
  const { off, eq } = differences();
  const stored = group(exact('SELECT * FROM state_awards ORDER BY fiscal_year, state_code'), (r) => r.fiscal_year);
  const complete = new Map(exact('SELECT fiscal_year, complete FROM fiscal_years').map((y) => [Number(y.fiscal_year), flag(y.complete)]));
  const awards = awardYears('usaspending_states');
  for (const info of index.fiscal_years.filter((y) => y.states_file)) {
    const file = read(info.states_file), rows = stored[info.fiscal_year], at = `states ${info.fiscal_year}`;
    eq(`${at} fiscal_year`, file.fiscal_year, info.fiscal_year);
    eq(`${at} complete`, file.complete, complete.get(info.fiscal_year));
    eq(`${at} when downloaded, and whether the awards are settled`, awardsOf(file), awards.get(info.fiscal_year));
    eq(`${at} number of states`, file.states.length, rows.length);
    const byCode = new Map(file.states.map((s) => [s.code, s]));
    for (const r of rows) {
      const e = byCode.get(r.state_code), where = `${at} ${r.state_code}`;
      eq(`${where} name`, e?.name, r.state_name);
      eq(`${where} amount`, asCents(e?.amount), r.amount_cents);
      eq(`${where} population`, e?.population, int(r.population));
      eq(`${where} per_person`, asCents(e?.per_person), r.per_person_cents);
      eq(`${where} raw_path`, file.raw_path, r.raw_path);
    }
  }
  done(off);
});

test('detail files: every purpose, program, kind of spending, and recipient match the database, and each file says what period it covers', { skip }, () => {
  const { off, eq } = differences();
  const periods = new Map(exact('SELECT * FROM spending_detail_years').map((p) => [Number(p.fiscal_year), p]));
  const downloaded = new Map(exact('SELECT path, downloaded_at FROM raw_files').map((f) => [f.path, f.downloaded_at]));
  const spans = new Map(exact('SELECT * FROM fiscal_years').map((y) => [Number(y.fiscal_year), y]));
  const outlays = new Map(exact("SELECT fiscal_year, id, value_cents FROM figures WHERE kind = 'function'").map((f) => [`${f.fiscal_year}|${f.id}`, f.value_cents]));
  for (const info of index.fiscal_years.filter((y) => y.detail_file)) {
    const fy = info.fiscal_year, file = read(info.detail_file), at = `detail ${fy}`;
    const rows = exact('SELECT * FROM spending_detail WHERE fiscal_year = ? ORDER BY position', fy);
    const p = periods.get(fy), t = spans.get(fy);
    eq(`${at} fiscal_year`, file.fiscal_year, fy);
    eq(`${at} period`, [file.quarter, file.through, file.months, file.complete, file.period], [int(p.quarter), p.through, int(p.months), flag(p.complete), p.period]);
    eq(`${at} treasury period`, file.treasury, { through: t.record_date, months: int(t.months), complete: flag(t.complete), period: t.period });
    eq(`${at} same_period`, file.same_period, int(p.months) === int(t.months));
    eq(`${at} raw_path`, file.raw_path, p.raw_path);
    eq(`${at} downloaded_at`, file.downloaded_at, downloaded.get(p.raw_path));
    const at_ = (level) => rows.filter((r) => r.level === level);
    const key = (r) => `${r.function_code}|${r.account_id}|${r.object_class}`;
    const accounts = group(at_('federal_account'), (r) => r.function_code);
    const classes = group(at_('object_class'), (r) => `${r.function_code}|${r.account_id}`);
    const recipients = group(at_('recipient'), key), summaries = group(at_('recipient_summary'), key), unavailable = group(at_('recipient_unavailable'), key);
    const purposes = at_('budget_function').filter((r) => r.figure_id);
    eq(`${at} purposes`, Object.keys(file.functions).sort(), purposes.map((r) => r.figure_id).sort());
    for (const purpose of purposes) {
      const e = file.functions[purpose.figure_id], where = `${at} ${purpose.name}`;
      if (!e) continue;
      eq(`${where} code`, e.code, purpose.item_id);
      eq(`${where} name`, e.name, purpose.name);
      eq(`${where} amount`, asCents(e.amount), purpose.amount_cents);
      eq(`${where} treasury_net_outlays`, e.treasury_net_outlays, dollars(outlays.get(`${fy}|${purpose.figure_id}`)));
      const all = accounts[purpose.item_id] ?? [], positive = all.filter((a) => a.amount_cents > 0n), negative = all.filter((a) => a.amount_cents < 0n);
      const listed = positive.slice(0, 40), rest = positive.slice(40);
      const sum = (list) => list.reduce((s, a) => s + a.amount_cents, 0n);
      eq(`${where} number of programs`, e.programs.length, listed.length);
      eq(`${where} other programs`, [e.other_programs.count, asCents(e.other_programs.amount)], [rest.length, sum(rest)]);
      eq(`${where} negative programs`, [e.negative_programs.count, asCents(e.negative_programs.amount)], [negative.length, sum(negative)]);
      listed.forEach((a, i) => {
        const prog = e.programs[i], w = `${where} / ${a.name}`;
        eq(`${w} id`, String(prog?.id), a.item_id);
        eq(`${w} account_number`, prog?.account_number, a.account_number);
        eq(`${w} name`, prog?.name, a.name);
        eq(`${w} amount`, asCents(prog?.amount), a.amount_cents);
        const buys = classes[`${a.function_code}|${a.item_id}`] ?? [];
        eq(`${w} number of kinds`, prog?.buys?.length ?? 0, buys.length);
        if (!buys.length) eq(`${w} no breakdown`, prog?.buys, null);
        buys.forEach((c, j) => {
          const b = prog.buys[j], k = `${c.function_code}|${c.account_id}|${c.item_id}`, wc = `${w} / ${c.name}`;
          eq(`${wc} id`, String(b?.id), c.item_id);
          eq(`${wc} name`, b?.name, c.name);
          eq(`${wc} amount`, asCents(b?.amount), c.amount_cents);
          eq(`${wc} recipients_unavailable`, b?.recipients_unavailable, Boolean(unavailable[k]));
          const s = summaries[k]?.[0];
          if (!s) { eq(`${wc} no recipient list`, b?.recipients, null); return; }
          eq(`${wc} recipient count`, b?.recipients?.count, int(s.recipient_count));
          eq(`${wc} recipient total`, asCents(b?.recipients?.total), s.amount_cents);
          // Only a list that was not downloaded with the rest of its file carries a time of its own.
          eq(`${wc} recipient list downloaded_at`, b?.recipients?.downloaded_at, s.downloaded_at);
          eq(`${wc} recipients`, (b?.recipients?.largest ?? []).map((r) => [r.name, asCents(r.amount).toString()]), (recipients[k] ?? []).map((r) => [r.name, r.amount_cents.toString()]));
        });
      });
    }
  }
  done(off);
});

test('state-detail and counties files: every county, program, agency, and recipient match the database', { skip }, () => {
  const { off, eq } = differences();
  const awards = awardYears('usaspending_state_detail');
  for (const fy of index.state_detail_years) {
    const rows = exact('SELECT * FROM state_detail WHERE fiscal_year = ? ORDER BY position', fy);
    const detail = read(`state-detail/${fy}.json`), counties = read(`counties/${fy}.json`);
    for (const [name, file] of [['state-detail', detail], ['counties', counties]]) eq(`${name} ${fy} when downloaded, and whether the awards are settled`, awardsOf(file), awards.get(fy));
    const level = group(rows, (r) => r.level);
    eq(`counties ${fy} number`, Object.keys(counties.counties).length, level.county.length);
    for (const c of level.county) {
      const e = counties.counties[c.place], where = `counties ${fy} ${c.place}`;
      eq(`${where} name`, e?.name, c.name);
      eq(`${where} amount`, asCents(e?.amount), c.amount_cents);
      eq(`${where} population`, e?.population, int(c.population));
      eq(`${where} per_person`, asCents(e?.per_person), c.per_person_cents);
    }
    const states = [...new Set(rows.filter((r) => r.level !== 'county').map((r) => r.place))];
    eq(`state-detail ${fy} states`, Object.keys(detail.states).sort(), states.sort());
    for (const state of states) {
      const e = detail.states[state], where = `state-detail ${fy} ${state}`;
      const list = (name, withCode) => (level[name] ?? []).filter((r) => r.place === state).map((r) => (withCode ? [r.code, r.name, r.amount_cents.toString()] : [r.name, r.amount_cents.toString()]));
      eq(`${where} contracts`, asCents(e?.contracts)?.toString() ?? null, level.contracts_total.find((r) => r.place === state)?.amount_cents.toString() ?? null);
      eq(`${where} programs`, e?.programs.map((p) => [p.code, p.name, asCents(p.amount).toString()]), list('program', true));
      eq(`${where} contract_agencies`, e?.contract_agencies.map((p) => [p.name, asCents(p.amount).toString()]), list('contract_agency'));
      eq(`${where} contract_recipients`, e?.contract_recipients.map((p) => [p.name, asCents(p.amount).toString()]), list('contract_recipient'));
    }
    for (const file of [detail, counties]) eq(`${fy} raw_path`, file.raw_path, rows[0].raw_path);
  }
  done(off);
});

test('state-budgets files: every row of every state’s tree is the database’s row, and the parts shown add up to the total shown', { skip }, () => {
  const { off, eq } = differences();
  for (const year of index.state_budget_years) {
    const file = read(`state-budgets/${year}.json`);
    const stored = new Map(exact('SELECT state, line, name, amount_cents FROM state_budgets WHERE year = ?', year).map((r) => [`${r.state}|${r.line}`, r]));
    const states = exact('SELECT DISTINCT state FROM state_budgets WHERE year = ? ORDER BY 1', year).map((r) => r.state);
    eq(`budgets ${year} states`, Object.keys(file.states).sort(), states);
    // The row numbers here are worksheet rows, and so is `line` in the saved file the site links to: the
    // first row of the table has the same number in the database and in that file, with nothing to add.
    const [firstRow] = exact('SELECT MIN(line) AS line FROM state_budgets WHERE year = ?', year);
    const [savedRow] = exact("SELECT MIN(CAST(json_extract(data, '$.line') AS INTEGER)) AS line FROM raw_rows WHERE source_id = 'census_state_finances' AND record_date = ?", String(year));
    eq(`budgets ${year} first row, against the saved file's`, Number(firstRow.line), Number(savedRow.line));
    eq(`budgets ${year} raw_line_offset`, file.raw_line_offset, undefined);
    for (const state of states) {
      const tree = file.states[state], where = `budgets ${year} ${state}`;
      const walk = (node) => {
        if (!node || node.line === null) return;
        const row = stored.get(`${state}|${node.line}`);
        eq(`${where} row ${node.line} label`, node.label, row?.name);
        eq(`${where} row ${node.line} value`, node.value, dollars(row?.amount_cents));
        node.children.forEach(walk);
      };
      for (const top of [tree.revenue, tree.spending, tree.debt, tree.holdings, tree.insurance_trust.revenue, tree.insurance_trust.benefits]) walk(top);
      // What the site draws as the parts of a state's revenue and of its spending must add up to the total it
      // prints above them. Amounts are whole thousands of dollars, so the sum is exact. "X" counts as nothing.
      const parts = (node) => node.children.reduce((s, k) => s + (k.value ?? 0), 0);
      eq(`${where} revenue is the sum of the parts shown`, tree.revenue.value, parts(tree.revenue));
      eq(`${where} spending is the sum of the parts shown`, tree.spending.value, parts(tree.spending));
      // The insurance trust rows are kept apart from both.
      for (const side of [tree.revenue, tree.spending]) eq(`${where} no insurance trust row among the parts`, side.children.filter((k) => k.label.startsWith('Insurance')).length, 0);
    }
  }
  done(off);
});

test('history.json: every year drawn, and where it is drawn from, is the database\'s row, cents to dollars', { skip }, () => {
  const { off, eq } = differences();
  const stored = exact('SELECT * FROM history_years ORDER BY fiscal_year');
  if (!index.files.history) {
    eq('no history.json, and no history in the database', stored.length, 0);
    return done(off);
  }
  const history = read(index.files.history);
  eq('number of years', history.years.length, stored.length);
  history.years.forEach((y, i) => {
    const r = stored[i] ?? {};
    const where = `history ${y.fiscal_year}`;
    eq(`${where} fiscal year`, y.fiscal_year, int(r.fiscal_year));
    eq(`${where} drawn from`, y.drawn_from, r.drawn_from);
    eq(`${where} receipts`, y.receipts, dollars(r.receipts_cents));
    eq(`${where} outlays`, y.outlays, dollars(r.outlays_cents));
    eq(`${where} balance`, y.balance, dollars(r.balance_cents));
    eq(`${where} debt held by the public, as the budget measures it`, y.debt_public_budget, dollars(r.debt_public_budget_cents));
    eq(`${where} net interest`, y.net_interest, dollars(r.net_interest_cents));
    eq(`${where} edition`, history.edition.budget_year, int(r.omb_edition));
  });
  // The edition the index names is the one history.json was read from.
  eq('omb_edition', JSON.stringify(index.omb_edition), JSON.stringify({ budget_year: history.edition.budget_year, title: history.edition.title, released: history.edition.released }));
  done(off);
});

test('accounts files: every account beneath every purpose and subfunction is the database\'s row, cents to dollars, and its rows add up to it', { skip }, () => {
  const { off, eq } = differences();
  const stored = group(exact('SELECT * FROM budget_accounts ORDER BY fiscal_year, subfunction_code, outlays_cents DESC, account_key'), (r) => `${r.fiscal_year}|${r.subfunction_code}`);
  const years = index.fiscal_years.filter((y) => y.accounts_file);
  eq('years with accounts', years.map((y) => y.fiscal_year), [...new Set(Object.keys(stored).map((k) => Number(k.split('|')[0])))]);
  let accounts = 0;
  for (const info of years) {
    const file = read(info.accounts_file), fy = info.fiscal_year;
    eq(`accounts ${fy} year`, [file.fiscal_year, file.source, file.measure], [fy, 'omb_budget_database', 'net outlays']);
    const listed = new Set();
    for (const [id, f] of Object.entries(file.functions)) {
      for (const s of f.subfunctions) {
        const key = `${fy}|${s.code}`;
        listed.add(key);
        const rows = stored[key] ?? [];
        eq(`accounts ${fy} ${s.code} count`, s.accounts.length, rows.length);
        s.accounts.forEach((a, i) => {
          const r = rows[i] ?? {}, where = `accounts ${fy} ${id} ${s.code} ${a.key}`;
          accounts++;
          eq(`${where} account`, [a.key, a.treasury_account, a.name, f.code, s.code, file.edition], [r.account_key, r.treasury_account, r.name, r.function_code, r.subfunction_code, int(r.edition)]);
          eq(`${where} outlays`, a.value, dollars(r.outlays_cents));
          eq(`${where} budget authority`, a.budget_authority, dollars(r.budget_authority_cents));
          eq(`${where} rows`, [a.rows.length, a.calc], [int(r.row_count), int(r.row_count) > 1 ? 'sum' : 'row']);
          // The published rows, in thousands of dollars, add up to the amount exactly.
          const sum = (list) => list.reduce((t, [, , text]) => t + BigInt(text) * 100_000n, 0n);
          eq(`${where} rows add up`, a.value, dollars(sum(a.rows)));
          eq(`${where} budget authority rows add up`, a.budget_authority, a.budget_authority === null ? null : dollars(sum(a.budget_authority_rows)));
        });
      }
    }
    eq(`accounts ${fy} every subfunction the database has is in the file`, [...listed].filter((k) => stored[k]).length, Object.keys(stored).filter((k) => k.startsWith(`${fy}|`)).length);
  }
  assert.ok(!years.length || accounts > 1000, `only ${accounts} accounts were compared`);
  done(off);
});

test('request.json: OMB\'s estimate and the President\'s request are the database\'s rows, as published, and never an actual year', { skip }, () => {
  const { off, eq } = differences();
  const stored = exact('SELECT * FROM projections WHERE publisher = ? ORDER BY rowid', 'Office of Management and Budget');
  if (!index.files.request) {
    eq('no request.json, and no request in the database', stored.length, 0);
    return done(off);
  }
  const request = read(index.files.request);
  const variable = (f) => f.figure_id ?? `function.${f.label.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
  const cells = [...request.functions.map((f) => [variable(f), f]), ['outlays.total', request.totals.outlays], ['receipts.total', request.totals.receipts]];
  const expected = [['estimate', request.estimate_year], ['request', request.request_year]].flatMap(([kind, fy]) => cells.map(([name, c]) => ({ publisher: 'Office of Management and Budget', vintage: String(request.edition), kind, fiscal_year: fy, variable: name, value_text: c[kind].text, unit: c[kind].unit, raw_path: c[kind].raw_path })));
  eq('number of rows', stored.length, expected.length);
  stored.forEach((r, i) => eq(`projections row ${i + 1}`, { ...r, fiscal_year: int(r.fiscal_year) }, expected[i]));
  // Every year is after OMB's last actual year: an estimate or a request, never money spent.
  eq('years', [...new Set(stored.map((r) => int(r.fiscal_year)))].every((fy) => fy > request.last_actual_year), true);
  eq('no figure for a year after the last actual year comes from OMB', exact("SELECT COUNT(*) AS n FROM figures WHERE source_id LIKE 'omb%'")[0].n, 0n);
  done(off);
});

test('projections.json: every projected year of every pinned vintage is the database\'s row, as CBO published it, and each value is its text', { skip }, () => {
  const { off, eq } = differences();
  const stored = exact('SELECT * FROM projections WHERE publisher = ? ORDER BY rowid', 'Congressional Budget Office');
  if (!index.files.projections) {
    eq('no projections.json, and no CBO projection in the database', stored.length, 0);
    return done(off);
  }
  const p = read(index.files.projections);
  // A value CBO publishes in billions of dollars, as whole cents: its digits, rounded half away from zero at the cent.
  const billions = (text) => {
    const [, sign, whole, frac = ''] = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
    const digits = frac.padEnd(12, '0');
    const c = BigInt(whole + digits.slice(0, 11)) + (digits[11] >= '5' ? 1n : 0n);
    return sign ? -c : c;
  };
  const SERIES = ['receipts', 'outlays', 'balance', 'net_interest', 'debt_public'];
  const expected = p.vintages.flatMap((v) => SERIES.flatMap((key) => [[key, 'billions'], [`${key}_share`, 'percent of GDP']].flatMap(([k, unit]) => v.series[k].values.map((x) => ({ publisher: 'Congressional Budget Office', vintage: v.vintage, kind: 'projection', fiscal_year: x.fiscal_year, variable: v.series[k].variable, value_text: x.text, unit, raw_path: v.raw_path })))));
  eq('number of rows', stored.length, expected.length);
  stored.forEach((r, i) => eq(`projections row ${i + 1}`, { ...r, fiscal_year: int(r.fiscal_year) }, expected[i]));
  const files = new Map(exact("SELECT path, url FROM raw_files WHERE source_id = 'cbo_baseline'").map((f) => [f.path, f.url]));
  for (const v of p.vintages) {
    eq(`${v.vintage} file`, [v.url, v.url.includes(`/${p.commit}/`)], [files.get(v.raw_path), true]);
    const raw = new Map(exact("SELECT data FROM raw_rows WHERE source_id = 'cbo_baseline' AND record_date = ?", v.vintage).map((r) => JSON.parse(r.data)).map((r) => [`${r.date} ${r.variable}`, r.value]));
    eq(`${v.vintage} first year`, v.first_year, Math.min(...[...raw.keys()].map((k) => Number(k.slice(2, 6)))));
    for (const [key, s] of Object.entries(v.series)) {
      for (const x of s.values) {
        const where = `${v.vintage} ${key} ${x.fiscal_year}`;
        eq(`${where} text as saved`, x.text, raw.get(`FY${x.fiscal_year} ${s.variable}`));
        eq(`${where} value`, x.value, s.unit === 'dollars' ? dollars(billions(x.text)) : Number(x.text));
      }
    }
  }
  // How past projections compared: the projected amount is the vintage's row, the actual the database's figure.
  for (const t of p.track_record) {
    const where = `track record ${t.vintage} ${t.series} ${t.fiscal_year}`;
    const variable = p.vintages.find((v) => v.vintage === t.vintage).series[t.series].variable;
    eq(`${where} projected`, t.projected_text, stored.find((r) => r.vintage === t.vintage && int(r.fiscal_year) === t.fiscal_year && r.variable === variable)?.value_text);
    eq(`${where} actual`, t.actual, dollars(exact('SELECT value_cents FROM figures WHERE fiscal_year = ? AND id = ?', t.fiscal_year, t.actual_from.figure_id)[0]?.value_cents));
  }
  done(off);
});

// --- The Charts tab: charts/catalog.json and charts/series/ ---

// Every build with a statement has series to chart (money in and out, from Treasury's statements), so the catalog is there.
const catalog = !skip && index.files.charts ? read(index.files.charts) : null;
// A series' file: its one part, or a daily series' parts read as one, each point's source index moved past the sources of
// the parts before it (each part has its own), and its marks, restated figures and inputs to the point's place in the whole.
const joined = new Map();
const seriesFile = (s) => {
  if (s.parts.length === 1) return read(s.parts[0].file);
  if (joined.has(s.id)) return joined.get(s.id);
  const out = { ...read(s.parts[0].file), periods: [], values: [], texts: [], refs: [], marks: {}, restated: {}, inputs: {}, sources: [], seams: [] };
  for (const p of s.parts) {
    const f = read(p.file), at = out.periods.length, base = out.sources.length;
    out.periods.push(...f.periods);
    out.values.push(...f.values);
    out.texts.push(...f.texts);
    out.refs.push(...f.refs.map((r) => r + base));
    for (const [i, m] of Object.entries(f.marks)) out.marks[at + Number(i)] = m;
    for (const [i, r] of Object.entries(f.restated)) out.restated[at + Number(i)] = { ...r, ref: r.ref + base };
    for (const [i, x] of Object.entries(f.inputs)) out.inputs[at + Number(i)] = x;
    out.sources.push(...f.sources);
    out.seams.push(...f.seams);
  }
  return joined.set(s.id, out).get(s.id);
};
const fyOf = (date) => Number(date.slice(0, 4)) + (Number(date.slice(5, 7)) >= 10 ? 1 : 0);
// A text as published, in its unit (`scale` dollars, or of persons; 1 for percent and an index), times `sign`, as the number
// the export should carry: worked on the digits, to the cent for money.
const asPublished = (text, scale, sign, money) => {
  const plain = text.replace(/,/g, '');
  const [, neg, whole, frac = ''] = /^(-?)(\d+)(?:\.(\d+))?$/.exec(plain);
  const zeros = Math.round(Math.log10(scale));
  if (!money) return sign * Number(`${neg}${whole}${frac.padEnd(zeros, '0').slice(0, zeros)}.${frac.slice(zeros) || '0'}`);
  const digits = frac.padEnd(zeros + 2, '0');
  const c = BigInt(whole + digits.slice(0, zeros + 2)) * (neg ? -1n : 1n) * BigInt(sign);
  return dollars(c);
};

test('charts: the catalog names the files there are, each series keeps the schema\'s rules, and no address or code it may not', { skip }, () => {
  assert.equal(index.files.charts, 'charts/catalog.json');
  const { off, eq } = differences();
  eq('data_changed_at', catalog.data_changed_at, index.data_changed_at);
  // The catalog's schema is its own: 2 (the navigation spec, §5.3); each series file keeps 1 (below). Written out here.
  eq('schema', catalog.schema, 2);
  const ids = catalog.series.map((s) => s.id);
  eq('ids unique', new Set(ids).size, ids.length);
  const AXIS = /^((usd|usd_chained_2017|housing_units):(flow:(fiscal_year|year|quarter|month|week|day)(:saar|:sa)?|stock(:sa)?)|usd:average|percent:[a-z0-9_]+|percentage_points:[a-z0-9_]+|index:\d{4}(-\d{4}|-\d{2})?=100(:sa)?|persons(:sa)?|usd_per_hour)$/;
  const FORM = { fy: /^FY\d{4}$/, year: /^\d{4}$/, quarter: /^\d{4}-Q[1-4]$/, month: /^\d{4}-(0[1-9]|1[0-2])$/, date: /^\d{4}-\d\d-\d\d$/ };
  for (const s of catalog.series) {
    const f = seriesFile(s), at = `charts ${s.id}`;
    eq(`${at} file id`, f.id, s.id);
    const c = catalog.categories.find((x) => x.key === s.category);
    eq(`${at} category and group resolve`, Boolean(c && (s.group === null || c.groups.some((g) => g.key === s.group))), true);
    eq(`${at} axis form`, AXIS.test(s.axis), true);
    eq(`${at} converts only OpenGov's fiscal-year dollars`, s.converts.length === 0 || (s.origin === 'opengov' && s.unit.key === 'usd' && s.frequency === 'fiscal_year'), true);
    eq(`${at} publisher, measure and what`, Boolean(s.publisher && s.measure && s.info.what), true);
    eq(`${at} a source with a request`, f.sources.some((x) => x.request?.url), true);
    // first, last, count and latest are the file's.
    const last = f.periods.length - 1;
    eq(`${at} first, last, count`, [s.first, s.last, s.count], [f.periods[0], f.periods[last], f.periods.length]);
    eq(`${at} latest`, s.latest, { period: f.periods[last], text: f.texts[last], value: f.values[last], mark: f.marks[last] ?? null });
    eq(`${at} periods of the format, strictly increasing`, f.periods.every((p, i) => FORM[f.period_format].test(p) && (i === 0 || p > f.periods[i - 1])), true);
    eq(`${at} crosses_zero`, s.crosses_zero, f.values.some((v) => v !== null && v <= 0));
    // The unit the texts are published in: the one every source of the series gives, or none where they differ (OMB's
    // millions beside Treasury's dollars), so that "text × scale" is never claimed of a text it is not true of.
    const units = [...new Set(s.parts.flatMap((p) => read(p.file).sources).map((x) => JSON.stringify([x.published_as, x.scale])))];
    eq(`${at} unit as published`, [s.unit.published_as, s.unit.scale], units.length === 1 ? JSON.parse(units[0]) : [null, null]);
    // Every source index is valid: each point's, each restated figure's, and the year in progress's.
    const valid = (r) => Number.isInteger(r) && r >= 0 && r < f.sources.length;
    eq(`${at} refs`, [f.refs.length, f.refs.every(valid), Object.values(f.restated).every((r) => valid(r.ref)), s.in_progress === null || valid(s.in_progress.ref)], [f.periods.length, true, true, true]);
    eq(`${at} fiscal_years`, s.converts.length ? f.fiscal_years?.length : f.fiscal_years, s.converts.length ? f.periods.length : undefined);
    // A point with no value is a gap the publisher left, inside the series, and says so.
    f.values.forEach((v, i) => { if (v === null) eq(`${at} ${f.periods[i]} gap`, [f.marks[i], i > 0 && i < last], ['never_published', true]); });
    // One file, charts/series/<id>.json; a daily series one per decade, charts/series/<id>/<decade>.json, each of schema 1,
    // holding the days of its decade only, from and to as its file has them, and every index into its own sources.
    const decades = s.parts.map((p) => /^charts\/series\/[^/]+\/(\d{3}0)\.json$/.exec(p.file)?.[1] ?? null);
    eq(`${at} parts`, s.frequency === 'day' ? decades.every(Boolean) && decades.every((d, k) => k === 0 || d > decades[k - 1]) : s.parts.map((p) => p.file), s.frequency === 'day' ? true : [`charts/series/${s.id}.json`]);
    s.parts.forEach((p, k) => {
      const part = read(p.file);
      eq(`${at} part ${p.file}`, [part.id, part.schema, p.from, p.to, part.refs.every((r) => Number.isInteger(r) && r >= 0 && r < part.sources.length), decades[k] === null || part.periods.every((x) => x.slice(0, 3) === decades[k].slice(0, 3))], [s.id, 1, part.periods[0], part.periods.at(-1), true, true]);
    });
  }
  // The default chart is listed, of 1 to 4 series, each of them in the catalog.
  eq('default listed, 1 to 4 series, each listed', [Array.isArray(catalog.default?.series) && catalog.default.series.length >= 1 && catalog.default.series.length <= 4, (catalog.default?.series ?? []).filter((id) => !ids.includes(id))], [true, []]);
  // Every BLS series with a month saved is listed, as BLS's, under its own code.
  const blsCodes = exact("SELECT DISTINCT series FROM series_values WHERE source_id IN ('bls_cpi', 'bls_series') AND value_text IS NOT NULL").map((r) => r.series).sort();
  eq('BLS series listed', catalog.series.filter((s) => s.publisher_short === 'BLS').map((s) => s.code).sort(), blsCodes);
  // Every BEA chart series the newest saved release of bea_series has is listed, as BEA's, under its own code, read from it.
  const beaFile = exact("SELECT MAX(file) AS f FROM series_values WHERE source_id = 'bea_series'")[0]?.f ?? null;
  const beaCodes = exact("SELECT DISTINCT series FROM series_values WHERE source_id = 'bea_series' AND file = ?", beaFile).map((r) => r.series).sort();
  const fromBea = catalog.series.filter((s) => seriesFile(s).sources.some((x) => x.source === 'bea_series'));
  eq('BEA chart series listed', fromBea.map((s) => s.code).sort(), beaCodes);
  eq('BEA chart series read from the newest release', [...new Set(fromBea.flatMap((s) => seriesFile(s).sources.map((x) => x.raw_path)))], beaFile ? [`data/raw/bea_series/${beaFile}.json`] : []);
  eq('BEA chart series are BEA\'s', fromBea.every((s) => s.publisher_short === 'BEA' && s.origin === 'publisher'), true);
  // Every maturity of Treasury's yield curves with a day saved is listed, as Treasury's, under its column; and with the
  // 10-year yield, each spread whose two yields are listed. Every saved row is in series_values.
  const tenors = exact("SELECT DISTINCT source_id, series FROM series_values WHERE source_id IN ('ust_yields', 'ust_real_yields') AND value_text IS NOT NULL").map((r) => `${r.source_id} ${r.series}`).sort();
  const yields = catalog.series.filter((s) => s.category === 'market' && s.origin === 'publisher');
  eq('yields listed', yields.map((s) => `${seriesFile(s).sources[0].source} ${s.code}`).sort(), tenors);
  eq('yields are Treasury\'s, daily, in decade parts', yields.every((s) => s.publisher_short === 'Treasury' && s.frequency === 'day' && s.parts.every((p) => p.file.startsWith(`charts/series/${s.id}/`))), true);
  for (const [spread, need] of [['spread_10y_2y', ['ust_yields 10 Yr', 'ust_yields 2 Yr']], ['breakeven_10y', ['ust_yields 10 Yr', 'ust_real_yields 10 YR']]]) eq(`${spread} listed`, ids.includes(spread), need.every((t) => tenors.includes(t)));
  for (const source of ['ust_yields', 'ust_real_yields']) eq(`${source} rows stored`, exact('SELECT COUNT(*) AS n FROM series_values WHERE source_id = ?', source)[0].n, exact('SELECT COUNT(*) AS n FROM raw_rows WHERE source_id = ?', source)[0].n);
  // Every monthly series of BEA's newest saved release is listed, as BEA's, read from it.
  const monthlyFile = exact("SELECT MAX(file) AS f FROM series_values WHERE source_id = 'bea_series_monthly'")[0]?.f ?? null;
  const monthlyCodes = exact("SELECT DISTINCT series FROM series_values WHERE source_id = 'bea_series_monthly' AND file = ?", monthlyFile).map((r) => r.series).sort();
  const fromMonthly = catalog.series.filter((s) => seriesFile(s).sources.some((x) => x.source === 'bea_series_monthly'));
  eq('BEA monthly series listed', [fromMonthly.map((s) => s.code).sort(), fromMonthly.every((s) => s.publisher_short === 'BEA' && s.frequency === 'month')], [monthlyCodes, true]);
  // Every series of the Board with a value saved is listed, as the Board's, under its name and release, except H.15's Treasury
  // yields, which are kept only to cross-check Treasury's yield curve.
  const H15_CHECK_ONLY = ['RIFLGFCM03_N.B', 'RIFLGFCY02_N.B', 'RIFLGFCY10_N.B'];
  // (A saved file of the Board is its release's, "H15", or for a daily series the release's of one year, "H15/2026".)
  const fedCodes = [...new Set(exact("SELECT DISTINCT file, series FROM series_values WHERE source_id = 'fed_ddp' AND value_text IS NOT NULL").map((r) => `${r.file.split('/')[0]} ${r.series}`))].filter((c) => !H15_CHECK_ONLY.some((x) => c === `H15 ${x}`)).sort();
  const fromFed = catalog.series.filter((s) => s.publisher_short === 'Fed Board');
  eq('Board series listed', fromFed.map((s) => `${seriesFile(s).sources[0].table} ${s.code}`).sort(), fedCodes);
  eq('Board series are the Board\'s, from its release pages', fromFed.every((s) => s.origin === 'publisher' && seriesFile(s).sources.every((x) => x.source === 'fed_ddp' && new URL(x.request.url).host === 'www.federalreserve.gov')), true);
  // Treasury's cash is listed when a day of it is saved, daily, in decade parts.
  const cash = catalog.series.find((s) => s.id === 'treasury_cash');
  eq('Treasury cash listed', [Boolean(cash), cash ? cash.frequency === 'day' && cash.parts.every((p) => p.file.startsWith('charts/series/treasury_cash/')) : true], [exact("SELECT COUNT(*) AS n FROM series_values WHERE source_id = 'dts_cash'")[0].n > 0, true]);
  // Every series of the Census Bureau's data sets with a value saved is listed, as the Census Bureau's, under its release and series,
  // each read from its release's data set; median household income when Table H-5 is saved; FHFA's index when its master file is.
  const censusCodes = exact("SELECT DISTINCT file, series FROM series_values WHERE source_id = 'census_indicators' AND value_text IS NOT NULL").map((r) => `${r.file}/${r.series}`).sort();
  const fromCensus = catalog.series.filter((s) => seriesFile(s).sources.some((x) => x.source === 'census_indicators'));
  eq('Census series listed', fromCensus.map((s) => s.code).sort(), censusCodes);
  eq('Census series are the Census Bureau\'s, from its data sets', fromCensus.every((s) => s.origin === 'publisher' && s.publisher_short === 'Census' && seriesFile(s).sources.every((x) => x.source === 'census_indicators' && new URL(x.request.url).host === 'www.census.gov' && x.raw_path === `data/raw/census_indicators/${x.table}.json` && s.code.startsWith(`${x.table}/`))), true);
  eq('median income listed', [ids.includes('median_income'), catalog.series.find((s) => s.id === 'median_income')?.publisher_short ?? 'Census'], [exact("SELECT COUNT(*) AS n FROM series_values WHERE source_id = 'census_income'")[0].n > 0, 'Census']);
  eq('house prices listed', [ids.includes('house_prices'), catalog.series.find((s) => s.id === 'house_prices')?.publisher_short ?? 'FHFA'], [exact("SELECT COUNT(*) AS n FROM series_values WHERE source_id = 'fhfa_hpi' AND value_text IS NOT NULL")[0].n > 0, 'FHFA']);
  // No FRED address, and none of the codes never used, anywhere under charts/.
  const all = JSON.stringify([catalog, ...catalog.series.map(seriesFile)]);
  const BLOCKED = ['A091RC', 'W006RC', 'FYFSGDA188S', 'GFDEGDQ188S', 'FDHBFRBN', 'GDPPOT', 'USREC', 'T10Y2Y'];
  eq('no BLOCKED code or FRED address', [all.includes('fred.stlouisfed.org'), BLOCKED.filter((b) => new RegExp(`\\b${b}\\b`).test(all))], [false, []]);
  done(off);
});

test('charts: the default chart and nothing else beside the series, and each series\' views as the allow-list gives them, each allowed by the series\' own data and unit', { skip }, () => {
  const { off, eq } = differences();
  const ids = catalog.series.map((s) => s.id);
  // The catalog's fields, and no others (schema 2): the default chart, which is DEFAULT while every series of it is listed, opens the tab.
  eq('catalog fields', Object.keys(catalog), ['schema', 'data_changed_at', 'categories', 'series', 'default']);
  eq('default', catalog.default, DEFAULT.series.every((id) => ids.includes(id)) ? { series: DEFAULT.series, cbo: DEFAULT.cbo } : null);
  // Every id the allow-list and the default name is a series of the export.
  const named = [...Object.values(VIEWS.years).flatMap((byMeasure) => Object.values(byMeasure).flat()), ...Object.values(VIEWS.president).flat(), ...VIEWS.sum12, ...DEFAULT.series];
  eq('ids of VIEWS and DEFAULT listed', named.filter((id) => !ids.includes(id)), []);
  // Which list of the allow-list names an id. Written out here, not imported from the code under test.
  const listedIn = (byKey, id) => Object.entries(byKey).find(([, list]) => list.includes(id))?.[0] ?? null;
  const percentage = (s) => ['percent', 'percentage_points'].includes(s.unit.key);
  for (const s of catalog.series) {
    const v = s.views, at = `charts ${s.id} views`;
    eq(`${at} fields`, Object.keys(v ?? {}), ['years', 'president', 'sum12', 'log', 'why']);
    if (!v) continue;
    const axis = Object.keys(VIEWS.years).find((a) => listedIn(VIEWS.years[a], s.id)) ?? null;
    eq(`${at} years`, v.years, axis ? { axis, measure: listedIn(VIEWS.years[axis], s.id) } : null);
    eq(`${at} president`, v.president, listedIn(VIEWS.president, s.id) ? { measure: listedIn(VIEWS.president, s.id) } : null);
    eq(`${at} sum12`, [v.sum12, v.sum12 === s.id.startsWith('mts.')], [VIEWS.sum12.includes(s.id), true]);
    eq(`${at} fiscal exactly for Treasury's months`, v.years?.axis === 'fiscal', s.id.startsWith('mts.'));
    // A log scale only where the series never reaches zero and is no percentage.
    eq(`${at} log`, v.log, !s.crosses_zero && !percentage(s));
    // Words for exactly the views it lacks.
    eq(`${at} why`, Object.entries(v.why).filter(([, w]) => typeof w === 'string' && w.length > 0).map(([k]) => k).sort(), ['president', 'years'].filter((k) => v[k] === null));
    // What each view needs of the series itself.
    const measures = [v.years?.measure, v.president?.measure];
    if (v.years?.axis === 'fiscal') eq(`${at} running total`, [v.years.measure, s.frequency, s.kind, s.unit.key, s.revision.rule], ['running_total', 'month', 'flow', 'usd', 'as_of_year_end_statement']);
    if (v.years?.axis === 'calendar') eq(`${at} calendar`, ['month', 'week', 'day'].includes(s.frequency), true);
    if (measures.includes('pct')) eq(`${at} pct`, s.transforms.includes('index'), true);
    if (measures.includes('points')) eq(`${at} points`, percentage(s), true);
    if (v.president) eq(`${at} president frequency`, ['month', 'quarter'].includes(s.frequency), true);
  }
  done(off);
});

test('charts: every point is the value the rest of the export or the saved Table 1 gives, and each text as published gives its value', { skip }, () => {
  assert.ok(catalog, 'index.json names no Charts catalog');
  const { off, eq } = differences();
  const files = new Map();
  const load = (p) => files.get(p) ?? files.set(p, read(p)).get(p);
  const history = index.files.history ? read(index.files.history) : null;
  const holders = index.files.debt_holders ? read(index.files.debt_holders) : null;
  const rates = index.files.interest_rates ? read(index.files.interest_rates) : null;
  const trust = index.files.trust_funds ? read(index.files.trust_funds) : null;
  const perspective = index.files.perspective ? read(index.files.perspective) : null;
  const debt = read('debt.json');
  const table1 = new Map(exact("SELECT record_date, line, data FROM raw_rows WHERE source_id = 'mts_table_1'").map((r) => [`${r.record_date}|${r.line}`, JSON.parse(r.data)]));
  const values = (source) => new Map(exact('SELECT file, series, period, value_text FROM series_values WHERE source_id = ?', source).map((r) => [`${r.file}|${r.series}|${r.period}`, r.value_text]));
  const bea = values('bea_nipa'), beaSeries = values('bea_series'), census = values('census_population'), blsCpi = values('bls_cpi'), blsSeries = values('bls_series');
  const beaMonthly = values('bea_series_monthly'), fed = values('fed_ddp'), dts = values('dts_cash');
  const indicators = values('census_indicators'), income = values('census_income'), hpi = values('fhfa_hpi');
  // Table H-5's rows as saved, by worksheet row. A period key as the Census Bureau's data sets name the period. Written out here.
  const incomeRows = new Map(exact("SELECT data FROM raw_rows WHERE source_id = 'census_income'").map((r) => JSON.parse(r.data)).map((row) => [row.row, row]));
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const censusName = (p) => (/-Q\d$/.test(p) ? `Q${p.slice(-1)}-${p.slice(0, 4)}` : `${MON[Number(p.slice(5, 7)) - 1]}-${p.slice(0, 4)}`);
  // Treasury's yields as saved, by curve: the year's file, the column and the day. Each yield series by id: its curve and column.
  const ust = { ust_yields: values('ust_yields'), ust_real_yields: values('ust_real_yields') };
  const yieldOf = new Map(catalog.series.filter((s) => s.category === 'market' && s.origin === 'publisher').map((s) => [s.id, { source: seriesFile(s).sources[0].source, code: s.code }]));
  const published = (id, day) => ust[yieldOf.get(id)?.source]?.get(`${day.slice(0, 4)}|${yieldOf.get(id).code}|${day}`);
  // One published number minus another, worked on the digits. Written out here, not imported from the code under test.
  const minus = (a, b) => {
    const places = Math.max(...[a, b].map((t) => (t.split('.')[1] ?? '').length));
    const n = (t) => { const [w, f = ''] = t.split('.'); return BigInt(w + f.padEnd(places, '0')); };
    return Number(n(a) - n(b)) / 10 ** places;
  };
  // BLS's saved months, by saved file, series and month: CPI-U's rows carry no series of their own.
  const blsRows = new Map(exact("SELECT source_id, record_date, data FROM raw_rows WHERE source_id IN ('bls_cpi', 'bls_series')").map((r) => {
    const row = JSON.parse(r.data);
    return [`data/raw/${r.source_id}/${r.record_date}.json|${row.series ?? 'CUUR0000SA0'}|${row.year}-${row.period.slice(1)}`, row];
  }));
  // The order of the Census files, newest last: the three pinned files, then each vintage. Written out here.
  const vintage = (key) => (key === '1900-1999' ? 1900 : key === '2000-2010' ? 2010.5 : Number(key.slice(1)));
  const cellAt = (fy, key) => key.split('/').reduce((o, k) => o?.[k], history?.years.find((y) => y.fiscal_year === fy)?.omb);
  const inProgress = index.fiscal_years.find((y) => !y.complete) ?? null;
  let points = 0, restated = 0;
  for (const s of catalog.series) {
    const f = seriesFile(s), at = (i) => `charts ${s.id} ${f.periods[i]}`;
    const owner = s.id.split('.').slice(1).join('.');
    f.periods.forEach((period, i) => {
      const v = f.values[i], text = f.texts[i], src = f.sources[f.refs[i]];
      if (v === null) return;
      points++;
      // The text as published gives the value, in the source's unit and with the series' sign.
      if (text !== null) eq(`${at(i)} text gives value`, asPublished(text, src.scale, s.sign, s.unit.key === 'usd'), v);
      // A fiscal-year flow has no point for a year that is not over.
      if (s.kind === 'flow' && s.frequency === 'fiscal_year') eq(`${at(i)} finished`, index.fiscal_years.find((y) => y.fiscal_year === Number(period.slice(2)))?.complete ?? true, true);
      if (s.converts.length && f.period_format === 'fy') eq(`${at(i)} fiscal year`, f.fiscal_years[i], Number(period.slice(2)));
      if (src.figure) {
        const fig = load(src.figure.file).figures[src.figure.id];
        eq(`${at(i)} figure`, [v, text, src.date], [fig.value, fig.rows.length === 1 ? fig.rows[0][2] : null, fig.date]);
        if (f.period_format === 'date') eq(`${at(i)} dated`, period, fig.date);
      } else if (src.cell) {
        const c = cellAt(src.cell.fiscal_year, src.cell.key);
        eq(`${at(i)} OMB cell`, [v, text, src.row], [c?.value, c?.text, c?.row]);
      } else if (src.source === 'debt_outstanding') {
        const d = debt.find((x) => x.date === period);
        eq(`${at(i)} debt.json`, [v, text, f.fiscal_years?.[i]], [d?.value, d?.rows[0][2], d?.fiscal_year]);
      } else if (src.source === 'mts_table_1') {
        eq(`${at(i)} saved Table 1 text`, text, table1.get(`${src.date}|${src.line}`)?.[src.column]);
      } else if (src.source === 'ofs2_ownership' && s.id === 'fed_holdings') {
        const fed = holders.fed.find((x) => x.end_of_month === period);
        eq(`${at(i)} debt-holders.json fed`, [v, f.inputs[i].map((x) => x[2])], [fed?.value, fed?.made_of.map((m) => m.text)]);
      } else if (src.source === 'ofs2_ownership') {
        eq(`${at(i)} debt-holders.json`, text, holders.quarters.find((q) => q.end_of_month === period)?.text[owner]);
      } else if (src.source === 'avg_interest_rates') {
        eq(`${at(i)} interest-rates.json`, text, rates.months.find((m) => m.record_date === period)?.text[owner]);
      } else if (src.source === 'bea_nipa' && s.id === 'gdp') {
        const y = perspective.years.find((x) => x.fiscal_year === Number(period.slice(2)));
        eq(`${at(i)} perspective.json gdp`, [v, f.inputs[i].map(([id, q, t]) => [id, q.replace('-', ''), t])], [y?.gdp, (y?.gdp_quarters ?? []).map(([q, t]) => ['gdp.quarterly', q, t])]);
      } else if (src.source === 'bea_nipa') {
        eq(`${at(i)} saved BEA release`, text, bea.get(`${src.date}|A191RC|${period.replace('-', '')}`));
      } else if (src.source === 'bea_series') {
        // The quarter as the release of the chart series it names has it, under the series' own code.
        eq(`${at(i)} saved BEA chart series`, [text, src.code], [beaSeries.get(`${src.date}|${s.code}|${period.replace('-', '')}`), s.code]);
      } else if (src.source === 'omb_historical_tables') {
        const y = perspective.years.find((x) => x.fiscal_year === Number(period.slice(2)));
        eq(`${at(i)} perspective.json gdp_cell`, [v, text], [y?.gdp_cell?.value, y?.gdp_cell?.text]);
      } else if (src.source === 'bls_cpi' || src.source === 'bls_series') {
        // The month as the saved decade has it: its text, a preliminary one marked, and a request for only its series and year.
        const row = blsRows.get(`${src.raw_path}|${src.code}|${period}`);
        eq(`${at(i)} saved BLS month`, [text, f.marks[i] ?? null, src.request.body], [row?.value, row?.footnotes.some((x) => x.code === 'P') ? 'preliminary' : null, { seriesid: [s.code], startyear: period.slice(0, 4), endyear: period.slice(0, 4) }]);
        eq(`${at(i)} series_values`, text, (src.source === 'bls_cpi' ? blsCpi : blsSeries).get(`${src.raw_path.split('/').at(-1).slice(0, -5)}|${src.code}|${period}`));
      } else if (src.source === 'census_population') {
        // The newest file that has the year, as the database stores it.
        const newest = [...census.keys()].filter((k) => k.endsWith(`|US|${period}`)).map((k) => k.split('|')[0]).sort((a, b) => vintage(b) - vintage(a))[0];
        eq(`${at(i)} saved Census file`, [src.code, text], [newest, census.get(`${newest}|US|${period}`)]);
      } else if ((src.source === 'ust_yields' || src.source === 'ust_real_yields') && s.origin === 'calculated') {
        // A spread: on a day both its yields are published, the first's text minus the second's, each input that day's text
        // as saved, and each yield's own source among the series' sources.
        const [[a, pa, ta], [b, pb, tb]] = f.inputs[i];
        eq(`${at(i)} spread inputs`, [[a, b], pa, pb, ta, tb, v], [s.calc.from, period, period, published(a, period), published(b, period), minus(ta, tb)]);
        eq(`${at(i)} spread sources`, [a, b].map((id) => f.sources.some((x) => x.source === yieldOf.get(id).source && x.column === yieldOf.get(id).code && x.raw_path === `data/raw/${x.source}/${period.slice(0, 4)}.json`)), [true, true]);
      } else if (src.source === 'ust_yields' || src.source === 'ust_real_yields') {
        // A yield: the day as its curve's file for the year has it, under its column, with a request for that file.
        eq(`${at(i)} saved yield`, [text, src.column, src.raw_path, new URL(src.request.url).searchParams.get('field_tdr_date_value')], [ust[src.source].get(`${period.slice(0, 4)}|${s.code}|${period}`), s.code, `data/raw/${src.source}/${period.slice(0, 4)}.json`, period.slice(0, 4)]);
      } else if (src.source === 'bea_series_monthly') {
        // The month as the release of the monthly series it names has it, under the series' own code.
        eq(`${at(i)} saved BEA monthly series`, [text, src.code, src.raw_path], [beaMonthly.get(`${src.date}|${s.code}|${period.replace('-', 'M')}`), s.code, `data/raw/bea_series_monthly/${src.date}.json`]);
      } else if (src.source === 'fed_ddp') {
        // The value as the saved file of its release has it, under the series' name, on the day the Board dates it (the last day
        // of the month or quarter, for a series keyed by one), with a request for the release's own zip. The file is the release's
        // own, or for a daily series the release's file of the day's year.
        const day = f.period_format === 'month' ? new Date(Date.UTC(Number(period.slice(0, 4)), Number(period.slice(5, 7)), 0)).toISOString().slice(0, 10)
          : f.period_format === 'quarter' ? new Date(Date.UTC(Number(period.slice(0, 4)), Number(period.slice(-1)) * 3, 0)).toISOString().slice(0, 10) : period;
        const key = s.frequency === 'day' ? `${src.table}/${day.slice(0, 4)}` : src.table;
        eq(`${at(i)} saved Board release`, [text, src.raw_path, src.code.split('/').at(-1), new URL(src.request.url).host], [fed.get(`${key}|${s.code}|${day}`), `data/raw/fed_ddp/${key}.json`, s.code, 'www.federalreserve.gov']);
      } else if (src.source === 'dts_cash') {
        // The day's closing balance as the saved year has it, under the name Table I gave the account that day; a request for that
        // name's closing balances in the year.
        eq(`${at(i)} saved Daily Treasury Statement`, [text, src.raw_path, src.request.url.includes(`record_date:gte:${period.slice(0, 4)}-01-01`)], [dts.get(`${period.slice(0, 4)}|${src.code}|${period}`), `data/raw/dts_cash/${period.slice(0, 4)}.json`, true]);
      } else if (src.source === 'census_indicators') {
        // The period as the saved data set of its release has it, under the series' category, data type, place and adjustment.
        eq(`${at(i)} saved Census data set`, [text, src.raw_path, src.code], [indicators.get(`${src.table}|${s.code.slice(src.table.length + 1)}|${censusName(period)}`), `data/raw/census_indicators/${src.table}.json`, s.code]);
      } else if (src.source === 'census_income') {
        // The year's first row in Table H-5, the worksheet row the point names, its median income in current dollars.
        const row = incomeRows.get(src.row);
        eq(`${at(i)} saved Table H-5`, [text, period, row?.estimate, income.get(`null|median_current_dollars|${row?.label}`)], [row?.median, row?.year, 1, text]);
      } else if (src.source === 'fhfa_hpi') {
        eq(`${at(i)} saved FHFA index`, [text, src.column], [hpi.get(`null|index_sa|${period}`), 'index_sa']);
      } else eq(`${at(i)} has an origin the test knows`, src.source, null);
    });
    // A restated month: the later statement's own row, different from the month's text, with the series' sign.
    for (const [i, r] of Object.entries(f.restated)) {
      restated++;
      const later = f.sources[r.ref];
      eq(`${at(i)} restated`, [r.text, r.text !== f.texts[i], later.date > f.sources[f.refs[i]].date, r.value], [table1.get(`${later.date}|${later.line}`)?.[later.column], true, true, asPublished(r.text, 1, s.sign, true)]);
    }
    // The year in progress is never a point; its amount is the figure the year's file gives.
    if (s.in_progress) {
      const src = f.sources[s.in_progress.ref], fig = load(src.figure.file).figures[src.figure.id];
      eq(`charts ${s.id} in_progress`, [s.in_progress.fiscal_year, s.in_progress.value, s.in_progress.months, f.periods.includes(`FY${s.in_progress.fiscal_year}`)], [inProgress?.fiscal_year, fig.value, inProgress?.months, false]);
    } else if (s.kind === 'flow' && s.frequency === 'fiscal_year' && s.origin === 'opengov' && inProgress) {
      eq(`charts ${s.id} in_progress`, load(inProgress.file).figures[s.id === 'receipts' ? 'receipts.total' : s.id === 'outlays' ? 'outlays.total' : s.id === 'net_interest' ? 'function.net_interest' : s.id], undefined);
    }
  }
  // Each spread has a point on every day both its yields are published, and on no other.
  for (const s of catalog.series.filter((x) => x.category === 'market' && x.origin === 'calculated')) {
    const [a, b] = s.calc.from, { source, code } = yieldOf.get(a);
    const days = [...ust[source]].filter(([k, t]) => k.split('|')[1] === code && t !== null).map(([k]) => k.split('|')[2]).filter((d) => published(b, d) != null).sort();
    eq(`charts ${s.id} days`, seriesFile(s).periods, days);
  }
  assert.ok(points > 5000, `only ${points} points were compared`);
  // Treasury restates a few months every year; the saved statements print some months differently.
  assert.ok(catalog.series.every((s) => s.group !== 'monthly') || restated > 0, 'no month is restated');
  done(off);
});

test('charts/terms.json: who held office runs from 4 March 1933 without a gap, and every row it quotes is in a saved page the manifest lists', { skip }, () => {
  if (!index.files.terms) return;
  const { off, eq } = differences();
  const t = read(index.files.terms);
  const manifest = JSON.parse(readFileSync(join(ROOT, 'data/raw/manifest.json'), 'utf8'));
  const entry = new Map(manifest.files.map((f) => [f.path, f]));
  const pages = new Map();
  const page = (path) => pages.get(path) ?? pages.set(path, JSON.parse(readFileSync(join(ROOT, path), 'utf8'))).get(path);
  eq('schema and start', [t.schema, t.from], [1, FROM]);
  // Each list from the first day, each entry ending where the next begins; the term and Senate period in progress have no end.
  for (const key of ['terms', 'senate', 'house']) {
    const list = t[key];
    eq(`${key} first day`, list[0]?.start, FROM);
    list.slice(1).forEach((b, i) => eq(`${key} ${i + 1} ends where ${i + 2} begins`, list[i].end, b.start));
  }
  eq('the newest term and Senate period are running', [t.terms.at(-1).end, t.senate.at(-1).end], [null, null]);
  const presidents = new Map(t.presidents.map((p) => [p.id, p]));
  eq('presidents and terms ids are each one', [presidents.size, new Set(t.terms.map((x) => x.id)).size], [t.presidents.length, t.terms.length]);
  for (const x of t.terms) {
    const p = presidents.get(x.president);
    eq(`${x.id} is within its presidency`, [Boolean(p), x.start >= p?.start, p?.end === null || (x.end !== null && x.end <= p.end)], [true, true, true]);
    // Begun at an inauguration after a NARA election, with that page's party; or by succession, with the Senate's vice president's.
    if (x.by === 'election') eq(`${x.id} election`, [x.start, x.party_from?.source, x.party_from?.row.endsWith(`[${x.party}]`)], [inaugurationOf(x.election), NARA, true]);
    else eq(`${x.id} succession`, [x.election, x.split, x.party_from?.source, x.party_from?.row.split(' | ')[1]], [null, null, 'senate_vice_presidents', x.party_name]);
  }
  for (const h of t.house) eq(`House ${h.congress}`, [h.start, h.end, h.party], [congressStart(h.congress), congressStart(h.congress + 1), h.seats.D * 2 > h.seats.total ? 'D' : h.seats.R * 2 > h.seats.total ? 'R' : null]);
  // Every row quoted is a row of the saved page named, whose SHA-256 is the one given; every page is one the manifest lists.
  const quoted = [
    ...t.presidents.flatMap((p) => [[p.dates, [p.dates.row, ...p.dates.rows]], [p.party_from, [p.party_from?.row]]]),
    ...t.terms.map((x) => [x.party_from, [x.party_from?.row]]),
    ...t.senate.map((s) => [s, s.rows]),
    ...t.house.map((h) => [h, [h.row]]),
  ].filter(([at]) => at);
  for (const [at, rows] of quoted) {
    eq(`${at.raw_path} is listed`, entry.has(at.raw_path), true);
    if (!entry.has(at.raw_path)) continue;
    const file = page(at.raw_path), texts = new Set(file.rows.flatMap((r) => [r.text, ...r.cells, ...r.text.split(' | ')]));
    eq(`${at.raw_path} sha256`, at.sha256, file.sha256);
    for (const row of rows) eq(`${at.raw_path}: ${row}`, texts.has(row), true);
  }
  // When its rows last changed, and the day the pages' saved rows were read: both from the manifest, so neither moves by itself.
  const used = manifest.files.filter((f) => [...WEEKLY, NARA].includes(f.source));
  eq('data_changed_at', t.data_changed_at, used.map((f) => f.changed_at).sort().at(-1));
  eq('through', t.through, used.filter((f) => WEEKLY.includes(f.source)).map((f) => (f.downloaded_at ?? f.changed_at).slice(0, 10)).sort().at(-1));
  // Its four checks ran, and none failed.
  const checks = read('validations.json').filter((v) => ['internal.terms.cover', 'internal.terms.party', 'internal.house.majority', 'cross_dataset.cdir.terms'].includes(v.check_id));
  eq('its checks', [checks.length, checks.filter((v) => v.status === 'fail').length], [4, 0]);
  done(off);
});

test('bills/federal-<congress>.json: every selected bill of the saved Bill Status listings, as saved, with its GovInfo XML as the request, its stage read by the written rule, and no CBO amount', { skip }, () => {
  const kinds = ['hr', 's', 'hjres', 'sjres', 'hconres', 'sconres', 'hres', 'sres'];
  const files = exact("SELECT path, record_date, changed_at FROM raw_files WHERE source_id = 'govinfo_billstatus' ORDER BY path");
  if (!index.files.bills) return assert.ok(files.length < kinds.length, 'every kind is saved, but no bills file is named');
  const { off, eq } = differences();
  const b = read(index.files.bills);
  const congress = Number(/^bills\/federal-(\d+)\.json$/.exec(index.files.bills)[1]);
  eq('schema and Congress', [b.schema, b.congress], [1, congress]);
  eq('source', [b.source.key, b.source.terms, b.source.listing_urls], ['govinfo_billstatus', 'public domain (17 U.S.C. 105)', kinds.map((t) => `https://www.govinfo.gov/bulkdata/json/BILLSTATUS/${congress}/${t}`)]);
  eq('the saved kinds', files.map((f) => f.record_date).sort(), kinds.map((t) => `${congress}-${t}`).sort());
  eq('data_changed_at', b.data_changed_at, files.map((f) => f.changed_at).sort().at(-1));
  // Every row of the saved listings, from the database: one a file listed, by its name.
  const rows = exact("SELECT record_date, description, data FROM raw_rows WHERE source_id = 'govinfo_billstatus'").map((r) => ({ key: r.record_date, name: r.description, ...JSON.parse(r.data) }));
  const picked = rows.filter((r) => r.selected);
  eq('counts, calculated from the saved listings', b.counts, { listed: rows.length, read: rows.filter((r) => /^[0-9a-f]{64}$/.test(r.sha256)).length, selected: picked.length });
  eq('every file listed was read', b.counts.read, b.counts.listed);
  assert.ok(picked.length > 0, 'no bill is selected');
  // A bill or joint resolution only; each one once.
  eq('kinds selected', [...new Set(picked.map((r) => r.key.split('-')[1]))].filter((t) => !['hr', 's', 'hjres', 'sjres'].includes(t)), []);
  const byId = new Map(b.bills.map((x) => [x.id, x]));
  eq('bills, each once', [byId.size, b.bills.length], [picked.length, picked.length]);
  // The stage rule, written out: the Library of Congress's coded actions, the first that applies (a listed law alone never moves it).
  const stage = (r) => {
    const day = (pred) => r.actions.filter(pred).map((a) => a.date).sort()[0];
    const law = day((a) => a.type === 'BecameLaw' && (a.code === '36000' || a.code === '41000'));
    const veto = day((a) => a.type === 'Veto' || (a.type === 'President' && a.code === '31000'));
    const h = day((a) => a.type === 'Floor' && a.code === '8000'), s = day((a) => a.type === 'Floor' && a.code === '17000'), p = day((a) => a.type === 'President' && a.code === '28000');
    const rep = day((a) => a.type === 'Committee' && ['5000', '1010', '14000'].includes(a.code));
    return law ? ['law', law] : veto ? ['vetoed', veto] : h && s ? ['passed_both', h > s ? h : s] : p ? ['passed_both', p] : h || s ? ['passed_one', h ?? s] : rep ? ['reported', rep] : ['introduced', r.introduced];
  };
  for (const r of picked) {
    const [, type] = r.key.split('-'), number = Number(/^BILLSTATUS-\d+[a-z]+(\d+)\.xml$/.exec(r.name)[1]), x = byId.get(`${congress}-${type}-${number}`);
    const at = `${type} ${number}`;
    if (!x) { eq(`${at} is exported`, false, true); continue; }
    eq(`${at} the request and saved file`, [x.verify_url, x.raw_path, x.sha256, x.last_modified], [`https://www.govinfo.gov/bulkdata/BILLSTATUS/${congress}/${type}/${r.name}`, `data/raw/govinfo_billstatus/${r.key}.json`, r.sha256, r.last_modified]);
    const rec = r.record;
    eq(`${at} as read`, [x.type, x.number, x.title, x.introduced, x.origin_chamber, x.sponsor, x.cosponsors, x.policy_area, x.latest_action, x.actions, x.text_url], [type, number, rec.title, rec.introduced, rec.origin_chamber, rec.sponsor, rec.cosponsors, rec.policy_area, rec.latest_action, rec.actions, rec.text_url]);
    eq(`${at} committees`, x.committees, rec.committees.map((c) => c.code));
    for (const c of rec.committees) eq(`${at} committee ${c.code}`, Boolean(b.committees[c.code]), true);
    eq(`${at} laws`, x.laws, rec.laws.map((l) => ({ type: { 'Public Law': 'public', 'Private Law': 'private' }[l.type], number: l.number })));
    eq(`${at} stage`, [x.stage, x.stage_date], stage(rec));
    // CBO's estimates as links: the day, title, version and page, never an amount.
    eq(`${at} CBO estimates`, x.cbo, rec.cbo);
    for (const c of x.cbo) eq(`${at} a CBO link`, [Object.keys(c), /^https:\/\/www\.cbo\.gov\//.test(c.url), /\$\s?\d/.test(`${c.title} ${c.version}`)], [['date', 'title', 'version', 'url'], true, false]);
  }
  // No amount of any kind is in the file: no field is named for one.
  eq('no amount', /"(amount|cost|outlays|budget_authority|value)"\s*:/.test(readFileSync(join(DIR, index.files.bills), 'utf8')), false);
  // Its check ran and passed.
  eq('internal.billstatus.read', read('validations.json').find((v) => v.check_id === 'internal.billstatus.read')?.status, 'pass');
  done(off);
});

test('validations.json: every check and its result match the database', { skip }, () => {
  const { off, eq } = differences();
  const file = read('validations.json');
  const stored = exact("SELECT * FROM validations WHERE kind != 'freshness' ORDER BY rowid").map(validationRow);
  eq('number of checks', file.length, stored.length);
  assert.ok(stored.length >= 800);
  stored.forEach((v, i) => eq(`${v.fiscal_year} ${v.check_id}`, file[i], v));
  done(off);
});

test('the export was compared with the database value by value, not in passing', { skip }, () => {
  // The comparisons above count themselves. Fewer than this means a loop stopped looking at something.
  assert.ok(compared >= 350_000, `only ${compared} values were compared`);
});
