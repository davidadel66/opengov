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
  assert.deepEqual(Object.keys(index.files), ['trust_funds', 'debt_holders', 'interest_rates', 'perspective', 'history', 'request', 'projections']);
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
