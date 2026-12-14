// Checks the real, built database: data/opengov.sqlite. Run `npm run build` first.
// A missing database fails this file (see database.mjs).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { ROOT, skip, requireDatabase, one, all, exact, cents, abs, excused, tableOneDone, unsaved } from './database.mjs';
import { STATES, STATE_FIPS, OMB_EDITION, CBO_VINTAGES } from '../src/sources.mjs';
import { PURPOSE_FIGURES } from '../src/build.mjs';
import { readTable, subfunctionRows, columnCell, functionOf, FUNCTIONS } from '../src/history.mjs';
import { ACCOUNTS_FROM } from '../src/accounts.mjs';

requireDatabase();

test('no validation is failing', { skip }, () => {
  const failing = all("SELECT fiscal_year, check_id, name FROM validations WHERE status = 'fail'");
  assert.deepEqual(failing, []);
});

test('Table 1: in every saved statement, the months of each fiscal year drawn from it add up to its Year-to-Date row', { skip }, () => {
  const saved = all("SELECT record_date FROM raw_files WHERE source_id = 'mts_table_1' ORDER BY record_date").map((r) => r.record_date);
  const checks = all("SELECT fiscal_year, check_id, status, compared_with, detail FROM validations WHERE check_id LIKE 'internal.mts1.months.%'");
  assert.ok(saved.length >= 13);
  // Each saved statement is where at least one fiscal year's months come from, and each of those checks passes.
  for (const date of saved) assert.ok(checks.some((v) => v.status === 'pass' && v.compared_with.includes(`dated ${date},`)), date);
  assert.deepEqual(checks.filter((v) => v.status !== 'pass' && !(v.status === 'skipped' && excused(v))), []);
  // One per fiscal year with a statement, and one for the year before the first September statement (from its prior-year rows).
  const years = all('SELECT fiscal_year FROM fiscal_years WHERE has_statement = 1').map((r) => Number(r.fiscal_year));
  assert.deepEqual(checks.map((v) => Number(v.fiscal_year)).sort(), [Math.min(...years) - 1, ...years].sort());
  for (const v of checks) assert.equal(v.check_id, `internal.mts1.months.${v.fiscal_year}`);
});

test('no check went unrun because a source was not downloaded, unless the last download reported that it could not get it', { skip }, () => {
  // A check may be recorded as not run because the other source does not cover the year or has not
  // published it yet. It may not be because a file that should have been downloaded is not there, unless the
  // download said so: an optional source it could not get is listed in the manifest under `problems`.
  const missing = all("SELECT fiscal_year, check_id, detail FROM validations WHERE status = 'skipped' AND (detail LIKE '%not downloaded%' OR detail LIKE '%could not be downloaded%' OR detail LIKE '%not built%')");
  assert.deepEqual(missing.filter((v) => !excused(v)), []);
  assert.equal(one("SELECT COUNT(*) AS n FROM validations WHERE status = 'skipped' AND (detail IS NULL OR detail = '')").n, 0);
});

test('every check that should exist for a year is recorded, run or not', { skip }, () => {
  const count = (where) => one(`SELECT COUNT(*) AS n FROM validations WHERE ${where}`).n;
  const statements = one('SELECT COUNT(*) AS n FROM fiscal_years WHERE has_statement = 1').n;
  const finished = one('SELECT COUNT(*) AS n FROM fiscal_years WHERE has_statement = 1 AND complete = 1').n;
  assert.ok(statements >= 13 && finished >= 12);
  // Per statement: 13 internal checks and Table 1 on the three totals, all run. (Table 1's wait instead when the last
  // download reported it could not get that statement's Table 1, and has no copy of it: see `tableOneDone`.)
  assert.equal(count("check_id GLOB 'internal.[0-9]*' AND status = 'pass'"), statements * 13);
  assert.equal(tableOneDone(all("SELECT fiscal_year, check_id, status, detail FROM validations WHERE kind = 'cross_table'")).length, statements * 3);
  assert.equal(count("kind = 'completeness'"), statements * 3);
  // Per statement: Tables 6, 6-D and 8 and the split of the debt, 22 checks, each recorded. Every one runs, except the
  // three that compare Table 6 with the debt at the close of a year, which wait for the year in progress to end.
  // (Or a table the last download reported it could not get, and has no copy of: see `excused`.)
  const DEBT = "(check_id LIKE 'internal.mts6.%' OR check_id IN ('cross_table.mts6.deficit', 'cross_dataset.mts6.public', 'cross_dataset.mts6.intragov', 'cross_dataset.mts6.total_change', 'internal.debt_split', 'internal.mts6d.levels', 'cross_table.mts6d.total', 'internal.mts8.excess', 'cross_table.mts8.receipts', 'cross_table.mts8.outlays', 'cross_table.mts8.oasi', 'cross_table.mts8.di', 'cross_table.mts8.hi', 'cross_table.mts8.smi', 'cross_table.mts8.holdings'))";
  const debt = all(`SELECT v.fiscal_year, v.check_id, v.status, v.detail, y.complete FROM validations v JOIN fiscal_years y ON y.fiscal_year = v.fiscal_year WHERE ${DEBT}`);
  const yearEnd = (v) => !v.complete && v.check_id.startsWith('cross_dataset.mts6.');
  assert.equal(debt.length, statements * 22);
  assert.equal(debt.filter((v) => yearEnd(v) && v.status === 'skipped').length, (statements - finished) * 3);
  assert.deepEqual(debt.filter((v) => v.status === 'skipped' && !yearEnd(v) && !excused(v)), []);
  assert.deepEqual(debt.filter((v) => v.status !== 'skipped' && !['pass', 'known'].includes(v.status)), []);
  // Per statement: Interest Expense against Table 5, twice, and the average interest rates' missing second publisher.
  assert.equal(count("check_id IN ('cross_dataset.interest_expense.public', 'cross_dataset.interest_expense.gas', 'cross_dataset.avg_rate')"), statements * 3);
  assert.equal(count("check_id = 'cross_dataset.avg_rate' AND status = 'skipped' AND detail = 'No second publisher of this series.'"), statements);
  // Table OFS-2: three checks for every fiscal year with a statement or a quarter of OFS-2.
  const ofs2Years = one(`SELECT COUNT(*) AS n FROM (SELECT fiscal_year FROM fiscal_years WHERE has_statement = 1 UNION SELECT CAST(substr(period, 1, 4) AS INTEGER) + (CAST(substr(period, 6, 2) AS INTEGER) >= 10) FROM series_values WHERE source_id = 'ofs2_ownership')`).n;
  assert.equal(count("check_id IN ('internal.ofs2.private', 'internal.ofs2.total', 'cross_dataset.ofs2.total')"), ofs2Years * 3);
  // Per finished year: three revision checks and four on the revised totals, each recorded.
  assert.equal(count("check_id IN ('revision.receipts', 'revision.outlays', 'revision.balance')"), finished * 3);
  // And one for each type of receipt, purpose, and agency, against the next September statement.
  assert.equal(count("kind = 'revision' AND check_id LIKE 'revision.part.%'"), one("SELECT COUNT(*) AS n FROM figures f JOIN fiscal_years y ON y.fiscal_year = f.fiscal_year AND y.complete = 1 AND y.has_statement = 1 WHERE f.kind IN ('receipt', 'function', 'agency')").n);
  assert.equal(count("check_id LIKE 'latest.%'"), finished * 4);
  // No check against a copy another site republishes: OpenGov reads no data from FRED, and BLS's CPI-U, now read from BLS
  // itself, has no second copy to be checked against.
  assert.deepEqual(all("SELECT DISTINCT check_id FROM validations WHERE check_id LIKE 'external.fred%' OR check_id LIKE 'external.bls_cpi%' OR compared_with LIKE '%FRED%'"), []);
  // Every total published "as last revised" has been checked for consistency, and every one that comes
  // from a September statement has been confirmed by that statement's prior-year column.
  const latest = (where = '1') => one(`SELECT COUNT(*) AS n FROM figures WHERE kind = 'latest_total' AND ${where}`).n;
  assert.ok(latest() >= 36);
  assert.equal(count("check_id = 'latest.consistent' AND status = 'pass'") * 3, latest());
  assert.equal(count("check_id IN ('latest.receipts', 'latest.outlays', 'latest.balance') AND status = 'pass'"), latest("substr(record_date, 6, 2) = '09'"));
  assert.ok(latest("substr(record_date, 6, 2) = '09'") >= 33);
});

test('each part of a finished year is checked against the next September statement, run wherever that statement exists', { skip }, () => {
  // Worked out here from the stored figures: the same id's prior-year amount in the next fiscal year's September statement.
  const parts = exact(`
    SELECT f.fiscal_year, f.id, f.value_cents AS ours, n.prior_cents AS theirs, n.record_date AS later, v.status, v.ours_cents, v.theirs_cents, v.detail
    FROM figures f
    JOIN fiscal_years y ON y.fiscal_year = f.fiscal_year AND y.complete = 1 AND y.has_statement = 1
    LEFT JOIN fiscal_years ny ON ny.fiscal_year = f.fiscal_year + 1 AND ny.complete = 1 AND ny.has_statement = 1
    LEFT JOIN figures n ON n.fiscal_year = ny.fiscal_year AND n.id = f.id
    LEFT JOIN validations v ON v.fiscal_year = f.fiscal_year AND v.check_id = 'revision.part.' || f.id
    WHERE f.kind IN ('receipt', 'function', 'agency')`);
  assert.ok(parts.length > 0);
  const off = [];
  let revised = 0;
  for (const p of parts) {
    const at = `FY${p.fiscal_year} ${p.id}`;
    if (p.status === null) { off.push(`${at}: no check`); continue; }
    if (p.theirs === null) {
      // Nothing to compare with: recorded as not run, with the reason.
      if (p.status !== 'skipped' || !p.detail) off.push(`${at}: ${p.status} with nothing to compare`);
      continue;
    }
    if (p.ours_cents !== p.ours || p.theirs_cents !== p.theirs) off.push(`${at}: compared ${p.ours_cents} with ${p.theirs_cents}, not ${p.ours} with ${p.theirs}`);
    const expected = p.ours === p.theirs ? 'pass' : 'revised';
    if (p.status !== expected) off.push(`${at}: ${p.status}, expected ${expected}`);
    if (p.status === 'revised') revised++;
  }
  assert.deepEqual(off, []);
  assert.ok(revised > 0, 'no part of any year was restated');
});

test('every year-end debt figure has its check against a second Treasury dataset recorded, and the ones that can run have run', { skip }, () => {
  const figures = all("SELECT fiscal_year, record_date FROM figures WHERE id = 'debt.total' AND source_id = 'debt_outstanding' ORDER BY fiscal_year");
  assert.ok(figures.length >= 238);
  const status = (check) => new Map(all('SELECT fiscal_year, status FROM validations WHERE check_id = ?', check).map((r) => [r.fiscal_year, r.status]));
  const penny = status('cross_dataset.debt_to_penny');
  assert.equal(penny.size, figures.length);
  for (const f of figures) {
    const weekend = [0, 6].includes(new Date(`${f.record_date}T00:00:00Z`).getUTCDay());
    // Debt to the Penny: every year-end since it began, except (until the Friday before is downloaded) one on a weekend.
    if (f.record_date >= '1993-04-01' && !(weekend && penny.get(f.fiscal_year) === 'skipped')) assert.ok(['pass', 'known'].includes(penny.get(f.fiscal_year)), `FY${f.fiscal_year} Debt to the Penny: ${penny.get(f.fiscal_year)}`);
    if (f.record_date < '1993-04-01') assert.equal(penny.get(f.fiscal_year), 'skipped', `FY${f.fiscal_year}`);
  }
  // The year in progress has a debt figure too, with its lack of a cross-check on record.
  assert.equal(one("SELECT COUNT(*) AS n FROM validations v JOIN fiscal_years y ON y.fiscal_year = v.fiscal_year WHERE v.check_id = 'cross_dataset.debt_latest' AND v.status = 'skipped' AND y.complete = 0").n, one('SELECT COUNT(*) AS n FROM fiscal_years WHERE complete = 0').n);
});

test('a known discrepancy names both amounts, and they are the amounts compared', { skip }, () => {
  // A grouped entry gives a pair of amounts for each fiscal year it covers, and one explanation for them all.
  const file = JSON.parse(readFileSync(join(ROOT, 'validation/known-discrepancies.json'), 'utf8'));
  const known = file.flatMap((k) => (k.years ? Object.entries(k.years).map(([fy, a]) => ({ ...k, fiscal_year: Number(fy), ours: a.ours, theirs: a.theirs, grouped: true })) : [k]));
  const rows = exact("SELECT fiscal_year, check_id, ours_cents, theirs_cents FROM validations WHERE status = 'known'");
  assert.equal(rows.length, known.length);
  for (const k of known) {
    const r = rows.find((r) => Number(r.fiscal_year) === k.fiscal_year && r.check_id === k.check_id);
    assert.ok(r, `FY${k.fiscal_year} ${k.check_id} is no longer a known discrepancy`);
    assert.deepEqual([r.ours_cents, r.theirs_cents], [cents(k.ours), cents(k.theirs)]);
    // Each grouped entry says whether its cause was found, and its explanation says the same: what the cause is, or that it was not found.
    if (k.grouped) {
      assert.equal(typeof k.cause_found, 'boolean', k.check_id);
      assert.match(k.explanation, k.cause_found ? /Cause: / : /Cause not found/, k.check_id);
      continue;
    }
    // The explanation quotes the same two figures it pins.
    const withCommas = (text) => Number(text).toLocaleString('en-US', { minimumFractionDigits: 2 });
    assert.ok(k.explanation.includes(`$${withCommas(k.ours)}`), `FY${k.fiscal_year}: the explanation does not quote ${k.ours}`);
    assert.ok(k.explanation.includes(`$${withCommas(k.theirs)}`), `FY${k.fiscal_year}: the explanation does not quote ${k.theirs}`);
  }
});

test('every fiscal year with a statement has the headline figures', { skip }, () => {
  const rows = all('SELECT * FROM v_summary WHERE fiscal_year IN (SELECT fiscal_year FROM fiscal_years WHERE has_statement = 1)');
  assert.ok(rows.length >= 12);
  for (const r of rows) assert.ok(r.receipts_usd > 0 && r.outlays_usd > 0 && r.debt_usd > 0, `FY${r.fiscal_year}`);
  // Money in minus money out is the published balance, to the cent.
  const value = (fy, id) => exact('SELECT value_cents FROM figures WHERE fiscal_year = ? AND id = ?', fy, id)[0].value_cents;
  for (const r of rows) assert.equal(value(r.fiscal_year, 'receipts.total') - value(r.fiscal_year, 'outlays.total'), value(r.fiscal_year, 'balance'), `FY${r.fiscal_year} balance`);
});

test('the summary gives the two parts of the debt, as the figures give them', { skip }, () => {
  const rows = exact('SELECT fiscal_year, held_by_public_usd, intragov_usd FROM v_summary');
  const value = new Map(exact("SELECT fiscal_year, id, value_cents FROM figures WHERE id IN ('debt.public', 'debt.intragov')").map((r) => [`${r.fiscal_year}|${r.id}`, r.value_cents]));
  let years = 0;
  for (const r of rows) {
    const pub = value.get(`${r.fiscal_year}|debt.public`), gov = value.get(`${r.fiscal_year}|debt.intragov`);
    assert.deepEqual([r.held_by_public_usd, r.intragov_usd], [pub === undefined ? null : Number(pub) / 100, gov === undefined ? null : Number(gov) / 100], `FY${r.fiscal_year}`);
    if (pub !== undefined) years++;
  }
  // Every year with a statement has them.
  assert.equal(BigInt(years), exact('SELECT COUNT(*) AS n FROM fiscal_years WHERE has_statement = 1')[0].n);
});

test('the summary gives the debt its own date: the statement’s in a finished year, a later day in the year in progress', { skip }, () => {
  const rows = all('SELECT fiscal_year, complete, record_date, debt_date FROM v_summary ORDER BY fiscal_year');
  for (const r of rows) assert.equal(r.debt_date, one("SELECT record_date FROM figures WHERE fiscal_year = ? AND id = 'debt.total'", r.fiscal_year).record_date, `FY${r.fiscal_year}`);
  const withStatement = rows.filter((r) => r.fiscal_year >= 2015);
  // A finished year's closing debt is dated the last day of the year, or the last business day before it.
  for (const r of withStatement.filter((r) => r.complete)) assert.ok(r.debt_date <= r.record_date && r.debt_date >= `${r.fiscal_year}-09-28`, `FY${r.fiscal_year}: debt dated ${r.debt_date}, statement ${r.record_date}`);
  // The year in progress: the newest daily figure, never earlier than the month the statement runs through.
  for (const r of withStatement.filter((r) => !r.complete)) assert.ok(r.debt_date >= r.record_date, `FY${r.fiscal_year}: debt dated ${r.debt_date}, statement ${r.record_date}`);
});

test('every figure has at least one published row behind it, and a known source', { skip }, () => {
  assert.equal(one('SELECT COUNT(*) AS n FROM figures f WHERE NOT EXISTS (SELECT 1 FROM figure_rows r WHERE r.fiscal_year = f.fiscal_year AND r.figure_id = f.id)').n, 0);
  assert.equal(one('SELECT COUNT(*) AS n FROM figures WHERE source_id NOT IN (SELECT id FROM sources)').n, 0);
});

test('a figure’s value equals the sum of its published rows, to the cent', { skip }, () => {
  // Rows keep Treasury's text. Add them up as whole cents, apply the figure's recorded calculation, and compare exactly.
  const sums = new Map();
  for (const r of exact('SELECT fiscal_year, figure_id, amount FROM figure_rows')) {
    assert.match(r.amount, /^-?\d+\.\d\d$/, `FY${r.fiscal_year} ${r.figure_id}`);
    const key = `${r.fiscal_year}|${r.figure_id}`;
    sums.set(key, (sums.get(key) ?? 0n) + cents(r.amount));
  }
  const figures = exact('SELECT fiscal_year, id, calc, value_cents FROM figures');
  assert.ok(figures.length > 10000);
  const off = [];
  for (const f of figures) {
    const sum = sums.get(`${f.fiscal_year}|${f.id}`);
    const expected = f.calc === 'abs' ? (sum < 0n ? -sum : sum) : f.calc === 'neg' || f.calc === 'negsum' ? -sum : sum;
    if (f.value_cents !== expected) off.push({ fiscal_year: f.fiscal_year, id: f.id, stored: f.value_cents, rows: expected });
  }
  assert.deepEqual(off, []);
});

test('the amounts a check compared are stored with their exact difference', { skip }, () => {
  assert.equal(one('SELECT COUNT(*) AS n FROM validations WHERE theirs_cents IS NOT NULL AND diff_cents != ours_cents - theirs_cents').n, 0);
});

test('the Federal Reserve Board\'s series: every fiscal year of Treasury\'s saved yields has its check against H.15, and every year of the Federal Reserve\'s holdings its check against H.4.1; none fails', { skip }, () => {
  const yieldYears = all("SELECT DISTINCT CAST(substr(period, 1, 4) AS INTEGER) + (CAST(substr(period, 6, 2) AS INTEGER) >= 10) AS fy FROM series_values WHERE source_id = 'ust_yields' AND series IN ('3 Mo', '2 Yr', '10 Yr') ORDER BY fy").map((r) => r.fy);
  const h15 = all("SELECT fiscal_year, status FROM validations WHERE check_id = 'cross_dataset.h15.yields' ORDER BY fiscal_year");
  assert.deepEqual(h15.map((r) => r.fiscal_year), yieldYears);
  // (A year can be recorded as not run: on the first day of a fiscal year Treasury's file has a day of it before H.15 does.)
  assert.deepEqual(h15.filter((r) => r.status === 'fail'), []);
  const fedYears = all("SELECT COUNT(*) AS n FROM series_values WHERE source_id = 'ofs2_ownership' AND series = 'fed_and_accounts' AND substr(period, 6) = '09-30' AND value_text IS NOT NULL")[0].n;
  const h41 = all("SELECT status FROM validations WHERE check_id = 'cross_dataset.h41.fed_holdings'");
  assert.ok(h41.length <= fedYears && h41.length >= fedYears - 1, `${h41.length} checks for ${fedYears} September quarters`);
  assert.deepEqual(h41.filter((r) => r.status === 'fail'), []);
});

test('every check that must be exact has a tolerance of zero and a difference of zero', { skip }, () => {
  // Treasury's numbers against Treasury's: equal to the cent or not a pass.
  // (OMB's checks are held to OMB's rounding: see below.)
  const loose = all("SELECT fiscal_year, check_id, tolerance_cents, diff_cents FROM validations WHERE status = 'pass' AND check_id NOT IN ('cross_dataset.mts6.public', 'cross_dataset.mts6.total_change', 'internal.ofs2.private', 'internal.ofs2.total', 'cross_dataset.ofs2.total', 'cross_dataset.h41.fed_holdings', 'external.gdp_omb') AND check_id NOT LIKE '%.omb.%' AND check_id NOT LIKE 'compilation.cbo.%' AND kind != 'completeness' AND (tolerance_cents != 0 OR diff_cents != 0)");
  assert.deepEqual(loose, []);
  // H.4.1 publishes millions of dollars, and OpenGov's Federal Reserve holdings are worked out from OFS-2's billions to one decimal:
  // within $0.1 billion, or not a pass.
  for (const r of all("SELECT fiscal_year, check_id, tolerance_cents, diff_cents, status FROM validations WHERE check_id = 'cross_dataset.h41.fed_holdings' AND status != 'skipped'")) {
    assert.equal(r.tolerance_cents, 10_000_000_000, `FY${r.fiscal_year} ${r.check_id}`);
    assert.equal(r.status, Math.abs(r.diff_cents) <= r.tolerance_cents ? 'pass' : 'fail', `FY${r.fiscal_year} ${r.check_id}`);
  }
  // CBO publishes billions of dollars to three decimals: its first, actual year against Treasury's totals within $1 million,
  // one unit of its last digit. A difference beyond is a known discrepancy, never a wider tolerance.
  for (const r of all("SELECT fiscal_year, check_id, tolerance_cents, diff_cents, status FROM validations WHERE check_id LIKE 'compilation.cbo.%' AND status != 'skipped'")) {
    assert.equal(r.tolerance_cents, 100_000_000, `FY${r.fiscal_year} ${r.check_id}`);
    assert.equal(r.status, Math.abs(r.diff_cents) <= r.tolerance_cents ? 'pass' : 'known', `FY${r.fiscal_year} ${r.check_id}`);
  }
  // OMB publishes millions of dollars: its sums within its rounding, its tables against each other exactly or within $1 million,
  // and against Treasury within $3 million. A difference beyond is a known discrepancy, never a wider tolerance.
  const OMB = { 'internal.omb.receipts_parts': 500_000_000, 'internal.omb.functions_parts': 1_000_000_000, 'internal.omb.balance': 100_000_000, 'cross_table.omb.totals': 0, 'cross_table.omb.functions_3_2': 100_000_000, 'internal.omb.pbd_functions': 100_000_000, 'internal.omb.pbd_subfunctions': 100_000_000, 'internal.omb.pbd_budget_authority': 100_000_000, 'compilation.omb.fed_holdings': 10_000_000_000 };
  const omb = all("SELECT fiscal_year, check_id, tolerance_cents, diff_cents, status FROM validations WHERE (check_id LIKE 'internal.omb.%' OR check_id LIKE 'cross_table.omb.%' OR check_id LIKE 'compilation.omb.%') AND check_id != 'cross_table.omb.ratio_1_2' AND status != 'skipped'");
  for (const r of omb) {
    assert.equal(r.tolerance_cents, OMB[r.check_id] ?? 300_000_000, `FY${r.fiscal_year} ${r.check_id}`);
    // A check of many rows passes when each row is within the tolerance; its amounts are the sums of them all.
    if (!/functions_3_2|pbd_/.test(r.check_id)) assert.equal(r.status, Math.abs(r.diff_cents) <= r.tolerance_cents ? 'pass' : 'known', `FY${r.fiscal_year} ${r.check_id}`);
  }
  // Table OFS-2 publishes billions to one decimal: its own sums within its rounding ($0.2 billion over nine owners,
  // $0.1 billion over two), and its total within half its last digit of Debt to the Penny's. Never wider.
  const ROUNDING = { 'internal.ofs2.private': 20_000_000_000, 'internal.ofs2.total': 10_000_000_000, 'cross_dataset.ofs2.total': 5_000_000_000 };
  const bulletin = all("SELECT fiscal_year, check_id, tolerance_cents, diff_cents, status FROM validations WHERE check_id IN ('internal.ofs2.private', 'internal.ofs2.total', 'cross_dataset.ofs2.total') AND status != 'skipped'");
  for (const r of bulletin) {
    assert.equal(r.tolerance_cents, ROUNDING[r.check_id], `FY${r.fiscal_year} ${r.check_id}`);
    assert.equal(r.status, Math.abs(r.diff_cents) <= r.tolerance_cents ? 'pass' : 'known', `FY${r.fiscal_year} ${r.check_id}`);
  }
  // Table 6 against Debt to the Penny (held by the public) and Historical Debt Outstanding (the change in total debt): within a million dollars.
  const million = all("SELECT fiscal_year, check_id, tolerance_cents, diff_cents, status FROM validations WHERE check_id IN ('cross_dataset.mts6.public', 'cross_dataset.mts6.total_change') AND status != 'skipped'");
  assert.ok(million.length > 0);
  for (const r of million) {
    assert.equal(r.tolerance_cents, 100_000_000, `FY${r.fiscal_year} ${r.check_id}`);
    assert.equal(r.status, Math.abs(r.diff_cents) <= 100_000_000 ? 'pass' : 'known', `FY${r.fiscal_year} ${r.check_id}`);
  }
  // A revision by Treasury is recorded as one only below 1% of the year's spending.
  for (const r of all("SELECT v.fiscal_year, v.check_id, v.diff_cents, f.value_cents AS outlays FROM validations v JOIN figures f ON f.fiscal_year = v.fiscal_year AND f.id = 'outlays.total' WHERE v.status = 'revised' AND v.check_id NOT LIKE 'revision.gdp.%' AND v.check_id NOT LIKE 'revision.population.%' AND v.check_id != 'external.gdp_omb'")) {
    assert.ok(Math.abs(r.diff_cents) <= r.outlays * 0.01, `FY${r.fiscal_year} ${r.check_id}`);
  }
  // BEA's GDP against OMB's Table 10.1: within $50 million a pass; beyond, BEA's revision since OMB's edition up to 5%; never wider.
  const gdpOmb = all("SELECT fiscal_year, status, theirs_cents, diff_cents, tolerance_cents FROM validations WHERE check_id = 'external.gdp_omb' AND status != 'skipped'");
  assert.ok(gdpOmb.length > 0);
  for (const r of gdpOmb) {
    assert.equal(r.tolerance_cents, 5_000_000_000, `FY${r.fiscal_year}`);
    assert.equal(r.status, Math.abs(r.diff_cents) <= r.tolerance_cents ? 'pass' : Math.abs(r.diff_cents) <= r.theirs_cents * 0.05 ? 'revised' : 'fail', `FY${r.fiscal_year}`);
  }
  // One by BEA, only up to 5% of the fiscal year's GDP in the release before; and it is exact otherwise.
  for (const r of all("SELECT fiscal_year, check_id, status, ours_cents, theirs_cents, diff_cents, tolerance_cents FROM validations WHERE check_id LIKE 'revision.gdp.%' AND status != 'skipped'")) {
    assert.equal(r.tolerance_cents, 0, `FY${r.fiscal_year}`);
    assert.equal(r.status, r.diff_cents === 0 ? 'pass' : Math.abs(r.diff_cents) <= r.theirs_cents * 0.05 ? 'revised' : 'fail', `FY${r.fiscal_year}`);
  }
});

test('every value of a series is a published row of its saved file, with the same text', { skip }, () => {
  // The names each series is published under, written out here from Treasury's tables, apart from src/debt.mjs; matched
  // without regard to case, spaces or punctuation (Treasury once published "Total Marketable" as "TotalMarketable").
  const NAMES = {
    avg_interest_rates: { field: 'avg_interest_rate_amt', date: 'record_date', name: 'security_desc', series: { total: 'Total Interest-bearing Debt', marketable: 'Total Marketable', bills: 'Treasury Bills', notes: 'Treasury Notes', bonds: 'Treasury Bonds', tips: 'Treasury Inflation-Protected Securities (TIPS)', frn: 'Treasury Floating Rate Notes (FRN)', gas: 'Government Account Series' } },
    ofs2_ownership: { field: 'securities_bil_amt', date: 'end_of_month', name: 'securities_owner', series: { total: 'Total Public Debt', fed_and_accounts: 'Federal Reserve And Government Accounts', privately_held: 'Total Privately Held', depository_institutions: 'Depository Institutions', savings_bonds: 'U.S. Savings Bonds', private_pensions: 'Pension Funds - Private', state_local_pensions: 'Pension Funds - State And Local Governments', insurance_companies: 'Insurance Companies', mutual_funds: 'Mutual Funds', state_local_governments: 'State And Local Governments', foreign_and_international: 'Foreign And International', other_investors: 'Other Investors' } },
  };
  const bare = (text) => String(text).toLowerCase().replace(/[^a-z0-9]/g, '');
  const off = [];
  for (const [source, { field, date, name, series }] of Object.entries(NAMES)) {
    const raw = Map.groupBy(all('SELECT data FROM raw_rows WHERE source_id = ?', source).map((r) => JSON.parse(r.data)), (r) => r[date]);
    const values = all('SELECT series, period, value_text, raw_path FROM series_values WHERE source_id = ?', source);
    for (const v of values) {
      const rows = (raw.get(v.period) ?? []).filter((r) => bare(r[name]) === bare(series[v.series]));
      const text = rows[0]?.[field] === 'null' ? null : rows[0]?.[field];
      if (rows.length !== 1 || text !== v.value_text || v.raw_path !== `data/raw/${source}.json`) off.push(`${source} ${v.series} ${v.period}: stored ${v.value_text}, saved ${rows.map((r) => r[field]).join(' and ') || 'nothing'}`);
    }
    // And every saved row of a series followed is stored.
    const followed = [...raw.values()].flat().filter((r) => Object.values(series).some((n) => bare(n) === bare(r[name])));
    if (followed.length !== values.length) off.push(`${source}: ${followed.length} saved rows of the series followed, ${values.length} stored`);
  }
  assert.deepEqual(off, []);
});

test('every row a figure cites exists in the saved raw data with the same amount', { skip }, () => {
  const missing = all(`
    SELECT f.fiscal_year, f.id, r.line
    FROM figures f JOIN figure_rows r ON r.fiscal_year = f.fiscal_year AND r.figure_id = f.id
    WHERE r.line IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM raw_rows w
      WHERE w.source_id = f.source_id AND w.record_date = f.record_date AND w.line = r.line
        AND json_extract(w.data, '$.' || f.field) = r.amount)`);
  assert.deepEqual(missing, []);
});

test('bureaus point at an agency in the same year', { skip }, () => {
  assert.equal(one("SELECT COUNT(*) AS n FROM figures b WHERE b.kind = 'bureau' AND NOT EXISTS (SELECT 1 FROM figures a WHERE a.fiscal_year = b.fiscal_year AND a.id = b.parent_id AND a.kind = 'agency')").n, 0);
});

test('both sides of each flow add up to its centre, to the cent', { skip }, () => {
  const rows = exact(`
    SELECT fl.fiscal_year,
      SUM(CASE WHEN side = 'source' THEN value_cents END) AS sources,
      SUM(CASE WHEN side = 'use' THEN value_cents END) AS uses,
      SUM(CASE WHEN side = 'center' THEN value_cents END) AS center
    FROM flow fl JOIN figures f ON f.fiscal_year = fl.fiscal_year AND f.id = fl.figure_id
    GROUP BY fl.fiscal_year`);
  assert.ok(rows.length >= 13);
  for (const r of rows) assert.deepEqual([r.sources, r.uses], [r.center, r.center], `FY${r.fiscal_year}`);
});

test('every saved download is the file its checksum was taken from, in the manifest and in the database', { skip }, () => {
  const manifest = JSON.parse(readFileSync(join(ROOT, 'data/raw/manifest.json'), 'utf8'));
  const stored = new Map(all('SELECT path, sha256, row_count FROM raw_files').map((r) => [r.path, r]));
  assert.ok(manifest.files.length >= 40);
  assert.equal(stored.size, manifest.files.length);
  for (const f of manifest.files) {
    const bytes = readFileSync(join(ROOT, f.path));
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    assert.equal(sha256, f.sha256, `${f.path} is not the file the manifest recorded`);
    assert.equal(stored.get(f.path)?.sha256, sha256, `${f.path}: the database was built from a different file`);
    // (A kind of GovInfo's Bill Status holds `files`, a row for each file its listing names.)
    assert.equal((JSON.parse(bytes).rows ?? JSON.parse(bytes).files).length, f.rows, `${f.path} row count`);
    assert.equal(stored.get(f.path).row_count, f.rows, `${f.path} row count in the database`);
  }
  // Every row of every file is in raw_rows.
  const counts = new Map(all('SELECT source_id, COUNT(*) AS n FROM raw_rows GROUP BY source_id').map((r) => [r.source_id, r.n]));
  const expected = Object.groupBy(manifest.files, (f) => f.source);
  for (const [source, files] of Object.entries(expected)) assert.equal(counts.get(source), files.reduce((t, f) => t + f.rows, 0), source);
});

test('every saved download says when its figures were downloaded and when it was last checked, as the manifest gives them', { skip }, () => {
  const manifest = JSON.parse(readFileSync(join(ROOT, 'data/raw/manifest.json'), 'utf8'));
  const stored = new Map(all('SELECT path, changed_at, downloaded_at, checked_at FROM raw_files').map((r) => [r.path, r]));
  const listsAt = new Map(all('SELECT raw_path, MAX(downloaded_at) AS t FROM spending_detail WHERE downloaded_at IS NOT NULL GROUP BY raw_path').map((r) => [r.raw_path, r.t]));
  for (const f of manifest.files) {
    const row = stored.get(f.path);
    for (const time of [row.downloaded_at, row.checked_at]) assert.match(time, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/, f.path);
    // An entry written before both times were recorded: its figures are as old as the file's last change, and
    // it was checked on every run (a year of USAspending detail: when it was downloaded, kept as checked_at).
    assert.equal(row.downloaded_at, f.downloaded_at ?? f.changed_at, f.path);
    assert.equal(row.checked_at, f.checked_at ?? (manifest.problems.some((p) => p.source === f.source) ? f.changed_at : manifest.fetched_at), f.path);
    // The figures are never newer than the file's last change. They are older in one case: a recipient list
    // USAspending had not returned was obtained later and put in, and that list then carries the later time itself.
    assert.ok(row.downloaded_at <= row.changed_at, `${f.path}: figures downloaded ${row.downloaded_at}, file changed ${row.changed_at}`);
    if (row.downloaded_at < row.changed_at) assert.equal(listsAt.get(f.path), row.changed_at, `${f.path}: changed after its figures were downloaded, and no list in it says so`);
    // And a file cannot have been checked against its source before its figures were downloaded.
    assert.ok(row.checked_at >= row.downloaded_at, `${f.path}: checked ${row.checked_at}, downloaded ${row.downloaded_at}`);
  }
});

test('awards: each year’s files say when their figures were downloaded, and a year counts as settled only six months after it ended', { skip }, () => {
  const rows = all(`SELECT a.*, r.downloaded_at AS file_downloaded_at, y.complete FROM award_years a JOIN raw_files r ON r.path = a.raw_path JOIN fiscal_years y ON y.fiscal_year = a.fiscal_year`);
  // One row for every year of state totals, and one for every year of awards within states.
  const have = (table) => all(`SELECT DISTINCT fiscal_year AS y, raw_path FROM ${table}`).map((r) => `${r.y}|${r.raw_path}`).sort();
  assert.deepEqual(rows.filter((r) => r.source_id === 'usaspending_states').map((r) => `${r.fiscal_year}|${r.raw_path}`).sort(), have('state_awards'));
  assert.deepEqual(rows.filter((r) => r.source_id === 'usaspending_state_detail').map((r) => `${r.fiscal_year}|${r.raw_path}`).sort(), have('state_detail'));
  assert.ok(rows.length >= 26);
  for (const r of rows) {
    const at = `FY${r.fiscal_year} ${r.source_id}`;
    assert.equal(r.fiscal_year_end, `${r.fiscal_year}-09-30`, at);
    assert.equal(r.downloaded_at, r.file_downloaded_at, at);
    // Settled from 1 April of the year after: six months after the fiscal year ended.
    assert.equal(r.settled, r.downloaded_at.slice(0, 10) >= `${r.fiscal_year + 1}-04-01` ? 1 : 0, at);
    // A year in progress is never settled. A year that is over can be either: over is not the same as settled.
    if (!r.complete) assert.equal(r.settled, 0, at);
    if (r.settled) assert.equal(r.complete, 1, at);
  }
  // The newest finished year whose awards were downloaded within six months of its end is the case this exists for:
  // it is complete in fiscal_years, and must not be read as final here.
  for (const r of rows.filter((r) => r.complete && r.downloaded_at.slice(0, 10) < `${r.fiscal_year + 1}-04-01`)) assert.equal(r.settled, 0, `FY${r.fiscal_year} is over but was downloaded ${r.downloaded_at}`);
});

test('lines inside a bureau point at a figure in the same year, and every agency, bureau, and line is exactly the sum of the lines beneath it', { skip }, () => {
  assert.equal(one(`SELECT count(*) n FROM figures f WHERE kind = 'line' AND NOT EXISTS (SELECT 1 FROM figures p WHERE p.fiscal_year = f.fiscal_year AND p.id = f.parent_id)`).n, 0);
  const parents = all(`SELECT p.fiscal_year, p.id, p.kind, p.value_cents, sum(c.value_cents) parts FROM figures p JOIN figures c ON c.fiscal_year = p.fiscal_year AND c.parent_id = p.id WHERE p.kind IN ('agency', 'bureau', 'line') GROUP BY p.fiscal_year, p.id`);
  for (const kind of ['agency', 'bureau', 'line']) assert.ok(parents.filter((p) => p.kind === kind).length > 300, kind);
  assert.deepEqual(parents.filter((p) => p.value_cents !== p.parts), []);
  // The build records the same comparison for each statement, over the same number of parents.
  const recorded = all("SELECT fiscal_year, status, ours_cents, theirs_cents FROM validations WHERE name = 'Every agency, bureau, and line equals the sum of the lines beneath it'");
  assert.equal(recorded.length, new Set(parents.map((p) => p.fiscal_year)).size);
  for (const r of recorded) {
    assert.equal(r.status, 'pass');
    assert.equal(r.ours_cents, parents.filter((p) => p.fiscal_year === r.fiscal_year).reduce((t, p) => t + p.value_cents, 0), `FY${r.fiscal_year}`);
  }
});

test('every amount Treasury publishes in Table 5 is behind a figure', { skip }, () => {
  // Every row that is not a Total row and has an amount other than zero.
  const dropped = all(`
    SELECT w.record_date, w.line, w.description, json_extract(w.data, '$.current_fytd_net_outly_amt') AS amount
    FROM raw_rows w
    WHERE w.source_id = 'mts_table_5' AND json_extract(w.data, '$.data_type_cd') != 'T'
      AND json_extract(w.data, '$.current_fytd_net_outly_amt') NOT IN ('null', '0.00')
      AND NOT EXISTS (
        SELECT 1 FROM figures f JOIN figure_rows r ON r.fiscal_year = f.fiscal_year AND r.figure_id = f.id
        WHERE f.source_id = 'mts_table_5' AND f.record_date = w.record_date AND r.line = w.line)`);
  assert.deepEqual(dropped, []);
  // The rows that used to be dropped are those filed beneath a row that has an amount of its own (from 2022,
  // "Proprietary Receipts" beneath "Peace Corps"). They are found here in the saved statements themselves. Each
  // must be a figure of its own with the published amount, listed next to the row it is filed beneath (the
  // same parent), and that row must keep its own published amount: Treasury's totals count the two side by side.
  let nested = 0;
  for (const { fiscal_year: fy, record_date: date } of STATEMENTS()) {
    const t5 = savedTable5(date);
    const alone = new Map(table5Figures(fy).filter((f) => !f.lines.includes(',')).map((f) => [`${f.lines}|${f.id.split('.').length}`, f]));
    const figureOn = (row, depth) => alone.get(`${row.line}|${depth}`);
    for (const row of t5.rows.filter((r) => r.type !== 'T' && has(r.now) && cents(r.now) !== 0n)) {
      const above = t5.byId.get(row.parent);
      if (!above || above.type === 'T' || !has(above.now)) continue;
      nested++;
      // Both are figures at the depth of the row above: agency, then one name each.
      const depth = t5.depth(above) + 1, mine = figureOn(row, depth), over = figureOn(above, depth);
      assert.ok(mine && over, `${date} line ${row.line}: no figure of its own beside line ${above.line}`);
      assert.deepEqual([mine.value_cents, over.value_cents], [cents(row.now), cents(above.now)], `${date} line ${row.line}`);
      assert.equal(mine.parent_id, over.parent_id, `${date} line ${row.line} is listed next to line ${above.line}`);
    }
  }
  assert.ok(nested >= 1, 'no saved statement has a row filed beneath a row with its own amount');
});

// The saved Table 5 of one statement, read once: its rows as published, and what is filed beneath each.
// This is worked out from the saved rows here, not taken from the code under test.
const has = (text) => text !== null && text !== 'null' && text !== '';
const STATEMENTS = () => all('SELECT fiscal_year, record_date FROM fiscal_years WHERE has_statement = 1 ORDER BY 1');
const tables = new Map();
function savedTable5(date) {
  if (tables.has(date)) return tables.get(date);
  const rows = all("SELECT line, json_extract(data, '$.classification_id') AS id, json_extract(data, '$.parent_id') AS parent, json_extract(data, '$.data_type_cd') AS type, json_extract(data, '$.current_fytd_net_outly_amt') AS now, json_extract(data, '$.prior_fytd_net_outly_amt') AS prior FROM raw_rows WHERE source_id = 'mts_table_5' AND record_date = ? ORDER BY line", date);
  const byId = new Map(rows.map((r) => [r.id, r])), kids = Map.groupBy(rows, (r) => r.parent);
  const parts = (r) => (kids.get(r.id) ?? []).filter((k) => k.type !== 'T');
  const total = (r, column) => (kids.get(r.id) ?? []).find((k) => k.type === 'T' && has(k[column]));
  // Every amount filed beneath a row, in one column: a part with an amount, and whatever is beneath that part;
  // for a part without one, its "Total--" row, or failing that whatever is beneath it.
  const beneath = (r, column) => parts(r).flatMap((k) => (has(k[column]) ? [k, ...beneath(k, column)] : total(k, column) ? [total(k, column)] : beneath(k, column)));
  const above = (r) => (byId.has(r.parent) ? [...above(byId.get(r.parent)), byId.get(r.parent)] : []);
  const table = { rows, byId, parts, total, beneath, above, depth: (r) => above(r).length + 1 };
  tables.set(date, table);
  return table;
}
/** Every agency, bureau, and line of one fiscal year, with the lines of the statement it cites, in order. */
const table5Figures = (fy) => exact("SELECT f.id, f.parent_id, f.value_cents, f.prior_cents, group_concat(r.line, ',' ORDER BY r.line) AS lines FROM figures f JOIN figure_rows r ON r.fiscal_year = f.fiscal_year AND r.figure_id = f.id WHERE f.fiscal_year = ? AND f.source_id = 'mts_table_5' AND f.kind IN ('agency', 'bureau', 'line') GROUP BY f.id", BigInt(fy));

test('last year’s amount for every agency, bureau, and line is last year’s column of the saved statement: its own row’s, or added up over every row beneath it, blank this year or not', { skip }, () => {
  // Each statement is held to its own saved rows, so this stays true when Treasury restates a year. (It cannot
  // say that last year's column equals last year's statement: Treasury restates several hundred lines.)
  let own = 0, added = 0, blankThisYear = 0;
  for (const { fiscal_year: fy, record_date: date } of STATEMENTS()) {
    const t5 = savedTable5(date);
    const byLine = new Map(t5.rows.map((r) => [String(r.line), r]));
    const key = (list) => list.map((r) => r.line).sort((a, b) => a - b).join(',');
    const sum = (list) => (list.length ? list.reduce((t, r) => t + cents(r.prior), 0n) : null);
    const figures = table5Figures(fy);
    // Figures that cite the same rows are one inside the other (a heading whose only part this year is
    // another heading, down to the row itself), so the shorter id is the outer one.
    for (const [lines, citing] of Map.groupBy(figures, (f) => f.lines)) {
      const first = byLine.get(lines.split(',')[0]);
      // What this year's amount of each of them is made of, from the outside in: the headings above the first
      // row that have no amount and no "Total--" row of their own and exactly these rows beneath them, then,
      // for one row, the row itself (or the heading whose "Total--" row it is).
      const headings = t5.above(first).filter((a) => !has(a.now) && !t5.total(a, 'now') && key(t5.beneath(a, 'now')) === lines);
      const made = [...headings.map((a) => ({ from: `the rows beneath line ${a.line}`, prior: sum(t5.beneath(a, 'prior')), blank: t5.beneath(a, 'prior').some((k) => !lines.split(',').includes(String(k.line))) })), ...(lines.includes(',') ? [] : [{ from: `line ${first.line} itself`, prior: has(first.prior) ? cents(first.prior) : null }])];
      // A line worth exactly $0 this year is not listed, so there can be fewer figures than rows, never more.
      citing.sort((a, b) => a.id.length - b.id.length);
      assert.ok(citing.length <= made.length && (citing.length === made.length || citing[0].value_cents === 0n), `FY${fy} lines ${lines}: ${citing.length} figures, ${made.length} rows they could be`);
      citing.forEach((f, i) => {
        // Last year's amount is added up from last year's column over the rows beneath the heading then, not
        // only over the rows that have an amount this year; for a row of its own, it is that row's.
        assert.equal(f.prior_cents, made[i].prior, `FY${fy} ${f.id}: ${made[i].from}`);
        if (made[i].blank !== undefined) added++; else own++;
        if (made[i].blank) blankThisYear++;
      });
    }
  }
  const all5 = one("SELECT COUNT(*) AS n FROM figures WHERE source_id = 'mts_table_5' AND kind IN ('agency', 'bureau', 'line')").n;
  assert.equal(own + added, all5, 'every agency, bureau, and line was compared');
  assert.ok(own >= 8000 && added >= 100, `${own} rows of their own and ${added} headings were compared`);
  // The case this guards: a part with money last year and none this year. Several saved statements have one.
  assert.ok(blankThisYear >= 1, 'no saved statement has a heading with a part that is blank this year');
});

test('last year’s column adds up at the top: receipts, purposes and agencies to its totals, in every statement', { skip }, () => {
  const prior = (where) => new Map(exact(`SELECT fiscal_year, SUM(COALESCE(prior_cents, 0)) AS total FROM figures WHERE ${where} GROUP BY fiscal_year`).map((r) => [r.fiscal_year, r.total]));
  const receipts = prior("kind = 'receipt'"), purposes = prior("kind = 'function'"), agencies = prior("kind = 'agency'");
  const total = (id) => prior(`id = '${id}'`);
  const moneyIn = total('receipts.total'), moneyOut = total('outlays.total'), balance = total('balance');
  assert.ok(moneyOut.size >= 13);
  for (const fy of moneyOut.keys()) {
    assert.equal(receipts.get(fy), moneyIn.get(fy), `FY${fy} receipts`);
    assert.equal(purposes.get(fy), moneyOut.get(fy), `FY${fy} purposes`);
    assert.equal(agencies.get(fy), moneyOut.get(fy), `FY${fy} agencies`);
    assert.equal(moneyIn.get(fy) - moneyOut.get(fy), balance.get(fy), `FY${fy} balance`);
  }
});

test('the totals as last revised equal the prior-year column of the next September statement', { skip }, () => {
  // Table 1 of the later statement against Table 9 (Table 5 for the balance) of the same statement.
  const pairs = exact(`
    SELECT l.fiscal_year, l.id, l.value_cents AS latest, n.prior_cents AS prior
    FROM figures l
    JOIN fiscal_years y ON y.fiscal_year = l.fiscal_year + 1 AND y.complete = 1 AND y.has_statement = 1
    JOIN figures n ON n.fiscal_year = y.fiscal_year AND n.id = replace(l.id, '_latest', '')
    WHERE l.kind = 'latest_total' AND l.record_date = y.record_date`);
  assert.ok(pairs.length >= 33);
  assert.deepEqual(pairs.filter((p) => p.latest !== p.prior), []);
});

test('every published debt row is one figure, under the fiscal year it closes', { skip }, () => {
  const published = one("SELECT COUNT(*) AS n FROM raw_rows WHERE source_id = 'debt_outstanding'").n;
  assert.ok(published >= 238);
  assert.equal(one("SELECT COUNT(*) AS n FROM figures WHERE id = 'debt.total' AND source_id = 'debt_outstanding'").n, published);
  assert.equal(one("SELECT COUNT(DISTINCT record_date) AS n FROM figures WHERE id = 'debt.total' AND source_id = 'debt_outstanding'").n, published);
  // Treasury dates the close of the calendar-year fiscal years the next 1 January, and tags both 1843 rows as 1843.
  // Each row's amount is the figure of the fiscal year it closes, and last year's amount is the row before it.
  const savedRows = all("SELECT record_date, json_extract(data, '$.debt_outstanding_amt') AS amount FROM raw_rows WHERE source_id = 'debt_outstanding' ORDER BY record_date");
  const year = (date) => exact("SELECT fiscal_year, value_cents, prior_cents FROM figures WHERE id = 'debt.total' AND record_date = ?", date)[0];
  const row = (date) => savedRows.findIndex((r) => r.record_date === date);
  for (const [date, fy] of [['1790-01-01', 1789n], ['1843-01-01', 1842n], ['1843-07-01', 1843n], ['1977-09-30', 1977n]]) {
    const at = row(date);
    assert.ok(at >= 0, `Treasury's debt history has a row dated ${date}`);
    assert.deepEqual({ ...year(date) }, { fiscal_year: fy, value_cents: cents(savedRows[at].amount), prior_cents: at ? cents(savedRows[at - 1].amount) : null }, date);
  }
  assert.equal(row('1790-01-01'), 0, 'the first row is the close of 1789');
  assert.deepEqual([row('1843-07-01') - row('1843-01-01'), row('1977-09-30') - row('1976-06-30')], [1, 1]);
  // The debt-only years say which months they covered.
  const span = (fy) => ({ ...one('SELECT has_statement, months, complete, period FROM fiscal_years WHERE fiscal_year = ?', fy) });
  assert.deepEqual(span(1842), { has_statement: 0, months: 12, complete: 1, period: 'January 1842 to December 1842' });
  assert.deepEqual(span(1843), { has_statement: 0, months: 6, complete: 1, period: 'January 1843 to June 1843' });
  assert.deepEqual(span(1976), { has_statement: 0, months: 12, complete: 1, period: 'July 1975 to June 1976' });
  assert.deepEqual(span(1977), { has_statement: 0, months: 12, complete: 1, period: 'October 1976 to September 1977' });
  assert.equal(one('SELECT COUNT(*) AS n FROM fiscal_years WHERE period IS NULL').n, 0);
});

test('USAspending detail: every program, object class, and recipient row has its parent', { skip }, () => {
  assert.ok(one(`SELECT count(*) n FROM spending_detail`).n >= 50000);
  const orphan = (level, parentLevel, on) => one(`SELECT count(*) n FROM spending_detail d WHERE level = ? AND NOT EXISTS (SELECT 1 FROM spending_detail p WHERE p.fiscal_year = d.fiscal_year AND p.level = ? AND ${on})`, level, parentLevel).n;
  assert.equal(orphan('federal_account', 'budget_function', 'p.item_id = d.function_code'), 0);
  assert.equal(orphan('object_class', 'federal_account', 'p.function_code = d.function_code AND p.item_id = d.account_id'), 0);
  assert.equal(orphan('recipient', 'object_class', 'p.function_code = d.function_code AND p.account_id = d.account_id AND p.item_id = d.object_class'), 0);
});

test('USAspending detail: every purpose with an amount has programs, and they add up to it to the cent', { skip }, () => {
  // A LEFT JOIN, so a purpose whose programs are missing is a row with no parts here, not a row that drops out.
  const purposes = exact(`
    SELECT p.fiscal_year, p.name, p.item_id, p.amount_cents AS whole, COUNT(c.position) AS programs, SUM(c.amount_cents) AS parts
    FROM spending_detail p LEFT JOIN spending_detail c ON c.fiscal_year = p.fiscal_year AND c.level = 'federal_account' AND c.function_code = p.item_id
    WHERE p.level = 'budget_function' GROUP BY p.fiscal_year, p.position`);
  const withMoney = purposes.filter((p) => p.item_id !== null && p.whole !== 0n);
  assert.ok(withMoney.length >= 180);
  assert.deepEqual(withMoney.filter((p) => p.programs === 0n || p.parts !== p.whole), []);
  // The only purposes without programs: "Unreported Data", which has no code, and a purpose with no amount.
  assert.deepEqual([...new Set(purposes.filter((p) => p.programs === 0n).map((p) => p.name))].sort(), ['Governmental Receipts', 'Unreported Data']);
});

test('OMB: every check of its tables against themselves and each other passes in every year; every comparison with Treasury is a pass or a known discrepancy', { skip }, () => {
  const omb = all("SELECT fiscal_year, check_id, status, detail FROM validations WHERE check_id LIKE 'internal.omb.%' OR check_id LIKE 'cross_table.omb.%' OR check_id LIKE 'compilation.omb.%' OR check_id = 'external.gdp_omb'");
  // Run only once the pinned edition is saved; until then each is recorded once, not run, naming what is missing.
  if (omb.every((r) => r.fiscal_year === null)) return assert.ok(omb.every((r) => r.status === 'skipped' && /^Not run: .* not saved\.$/.test(r.detail)));
  const own = omb.filter((r) => /^(internal|cross_table)\.omb\./.test(r.check_id));
  assert.ok(own.length > 500);
  assert.deepEqual(own.filter((r) => r.status !== 'pass').map((r) => [r.fiscal_year, r.check_id, r.status]), []);
  // Each of the nine rules has a result for every year it covers, from 1940 or the table's first year.
  for (const [id, from] of [['internal.omb.receipts_parts', 1940], ['internal.omb.functions_parts', 1940], ['internal.omb.balance', 1940], ['cross_table.omb.totals', 1940], ['cross_table.omb.ratio_1_2', 1940], ['cross_table.omb.functions_3_2', 1962], ['internal.omb.pbd_functions', 1962], ['internal.omb.pbd_budget_authority', 1976], ['internal.omb.pbd_subfunctions', 2015]]) {
    const years = own.filter((r) => r.check_id === id).map((r) => r.fiscal_year);
    assert.deepEqual(years, Array.from({ length: years.length }, (_, i) => from + i), id);
  }
  const compared = omb.filter((r) => r.check_id.startsWith('compilation.omb.'));
  assert.deepEqual(compared.filter((r) => !['pass', 'known'].includes(r.status) && !(r.status === 'skipped' && /^No September statement/.test(r.detail ?? ''))).map((r) => [r.fiscal_year, r.check_id, r.status, r.detail]), []);
  assert.deepEqual(omb.filter((r) => r.check_id === 'external.gdp_omb' && !['pass', 'revised', 'skipped'].includes(r.status)), []);
});

test('OMB accounts: stored for each year from 2015 to OMB\'s last actual year, each subfunction\'s within $1 million of Table 3.2; the request only as an estimate or a request, after the last actual year', { skip }, () => {
  const table = (t) => all("SELECT data FROM raw_rows WHERE source_id = 'omb_historical_tables' AND record_date = ? ORDER BY line", `${OMB_EDITION}-${t}`).map((r) => JSON.parse(r.data));
  const rows = table('3.2'), t11 = table('1.1');
  if (!rows.length || !t11.length) return assert.deepEqual([one('SELECT COUNT(*) AS n FROM budget_accounts').n, one('SELECT COUNT(*) AS n FROM projections WHERE publisher = ?', 'Office of Management and Budget').n], [0, 0]);
  const t32 = readTable('3.2', { rows }), last = readTable('1.1', { rows: t11 }).last;
  const s32 = subfunctionRows(t32);
  const sums = new Map(exact('SELECT fiscal_year, subfunction_code, SUM(outlays_cents) AS c FROM budget_accounts GROUP BY 1, 2').map((r) => [`${r.fiscal_year}|${r.subfunction_code}`, r.c]));
  assert.deepEqual(all('SELECT DISTINCT fiscal_year AS y, edition FROM budget_accounts ORDER BY 1').map((r) => [r.y, r.edition]), Array.from({ length: last - ACCOUNTS_FROM + 1 }, (_, i) => [ACCOUNTS_FROM + i, OMB_EDITION]));
  for (let fy = ACCOUNTS_FROM; fy <= last; fy++) {
    for (const [code, row] of s32.subfunctions) {
      if (!FUNCTIONS.find((f) => f.code === functionOf(code))?.id) continue;
      const own = columnCell(t32, row, fy).cents ?? 0n, parts = sums.get(`${fy}|${code}`) ?? 0n;
      assert.ok(abs(own - parts) <= 100_000_000n, `${fy} ${code}: Table 3.2 ${own} cents, accounts ${parts} cents`);
    }
  }
  // An account's function is its subfunction's; none is stored without outlays or budget authority.
  assert.deepEqual(all("SELECT * FROM budget_accounts WHERE function_code != substr(subfunction_code, 1, 2) || '0' OR (outlays_cents = 0 AND COALESCE(budget_authority_cents, 0) = 0) OR row_count < 1"), []);
  const request = all('SELECT DISTINCT kind, fiscal_year FROM projections WHERE publisher = ? ORDER BY 2', 'Office of Management and Budget');
  assert.deepEqual(request.map((r) => [r.kind, r.fiscal_year]), [['estimate', last + 1], ['request', OMB_EDITION]]);
});

test('CBO: each pinned vintage has the three checks of its first year, each a pass or a known discrepancy; its rows are its projected years only, each a row of its saved file; no projection is a figure or a year of history', { skip }, () => {
  const checks = all("SELECT fiscal_year, check_id, status, detail FROM validations WHERE check_id LIKE 'compilation.cbo.%'");
  assert.deepEqual(checks.map((c) => c.check_id).sort(), CBO_VINTAGES.flatMap((v) => ['receipts', 'outlays', 'balance'].map((k) => `compilation.cbo.${v}.${k}`)).sort());
  for (const v of CBO_VINTAGES) {
    const raw = all("SELECT data FROM raw_rows WHERE source_id = 'cbo_baseline' AND record_date = ?", v).map((r) => JSON.parse(r.data));
    const mine = checks.filter((c) => c.check_id.startsWith(`compilation.cbo.${v}.`));
    // Not saved: only because the last download said it could not get the vintage, and then its checks are recorded as not run.
    if (!raw.length) {
      assert.ok(unsaved(`data/raw/cbo_baseline/${v}.json`) && mine.every((c) => c.status === 'skipped' && c.fiscal_year === null), v);
      continue;
    }
    const first = Math.min(...raw.map((r) => Number(r.date.slice(2))));
    for (const c of mine) assert.ok(c.fiscal_year === first && ['pass', 'known'].includes(c.status), `${c.check_id}: ${c.fiscal_year} ${c.status} ${c.detail}`);
    const text = new Map(raw.map((r) => [`${r.date} ${r.variable}`, r.value]));
    const rows = all("SELECT * FROM projections WHERE publisher = 'Congressional Budget Office' AND vintage = ?", v);
    assert.ok(rows.length >= 50, `${v}: ${rows.length} rows`);
    for (const r of rows) {
      const at = `${v} ${r.variable} ${r.fiscal_year}`;
      assert.ok(r.kind === 'projection' && r.fiscal_year > first, at);
      assert.deepEqual([r.value_text, r.unit, r.raw_path], [text.get(`FY${r.fiscal_year} ${r.variable}`), r.variable.endsWith('_gdp_share') ? 'percent of GDP' : 'billions', `data/raw/cbo_baseline/${v}.json`], at);
    }
  }
  assert.equal(one("SELECT COUNT(*) AS n FROM figures WHERE source_id = 'cbo_baseline'").n, 0);
  assert.ok(one('SELECT MAX(fiscal_year) AS y FROM history_years').y <= one('SELECT MAX(fiscal_year) AS y FROM fiscal_years WHERE has_statement = 1 AND complete = 1').y);
});

test('USAspending detail: object classes add up to their program, and a recipient list kept whole adds up to its total, to the cent', { skip }, () => {
  const programs = exact(`
    SELECT p.fiscal_year, p.name, p.amount_cents AS whole, SUM(c.amount_cents) AS parts
    FROM spending_detail p JOIN spending_detail c ON c.fiscal_year = p.fiscal_year AND c.level = 'object_class' AND c.account_id = p.item_id AND c.function_code = p.function_code
    WHERE p.level = 'federal_account' GROUP BY p.fiscal_year, p.position`);
  assert.ok(programs.length >= 1700);
  assert.deepEqual(programs.filter((p) => p.parts !== p.whole), []);
  // Only the 15 largest recipients are kept. Where a list has no more than that, the kept rows are all of it.
  const lists = exact(`
    SELECT s.fiscal_year, s.position, s.amount_cents AS total, s.recipient_count AS n, COUNT(r.position) AS kept, COALESCE(SUM(r.amount_cents), 0) AS parts
    FROM spending_detail s LEFT JOIN spending_detail r ON r.fiscal_year = s.fiscal_year AND r.level = 'recipient' AND r.function_code = s.function_code AND r.account_id = s.account_id AND r.object_class = s.object_class
    WHERE s.level = 'recipient_summary' GROUP BY s.fiscal_year, s.position`);
  assert.ok(lists.length >= 3500);
  assert.deepEqual(lists.filter((l) => l.kept !== (l.n < 15n ? l.n : 15n)), []);
  const whole = lists.filter((l) => l.n <= 15n);
  assert.ok(whole.length >= 1600);
  assert.deepEqual(whole.filter((l) => l.parts !== l.total), []);
});

// The federal budget's functional classification: the code of each spending purpose and its name, as set
// out by the Office of Management and Budget (Circular A-11) and used by both Treasury and USAspending. It is
// written out here, apart from the pairing table in src/build.mjs, so that the test below has an expectation
// of its own: with the pairing read back from that table, two purposes swapped in it would still pass.
const BUDGET_FUNCTIONS = {
  '050': 'National Defense',
  '150': 'International Affairs',
  '250': 'General Science, Space, and Technology',
  '270': 'Energy',
  '300': 'Natural Resources and Environment',
  '350': 'Agriculture',
  '370': 'Commerce and Housing Credit',
  '400': 'Transportation',
  '450': 'Community and Regional Development',
  '500': 'Education, Training, Employment, and Social Services',
  '550': 'Health',
  '570': 'Medicare',
  '600': 'Income Security',
  '650': 'Social Security',
  '700': 'Veterans Benefits and Services',
  '750': 'Administration of Justice',
  '800': 'General Government',
  '900': 'Net Interest',
};

test('USAspending detail: every purpose with a code sits beneath the Treasury figure for the budget function of that code', { skip }, () => {
  // Treasury's own name for each purpose, from the row of Table 9 its figure was built from.
  const treasuryName = new Map(all("SELECT f.fiscal_year, f.id, r.description FROM figures f JOIN figure_rows r ON r.fiscal_year = f.fiscal_year AND r.figure_id = f.id WHERE f.kind = 'function'").map((r) => [`${r.fiscal_year}|${r.id}`, r.description]));
  const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const purposes = all("SELECT fiscal_year, item_id AS code, name, amount_cents, figure_id FROM spending_detail WHERE level = 'budget_function'");
  let paired = 0;
  for (const p of purposes) {
    const at = `FY${p.fiscal_year} ${p.name} (${p.code})`;
    if (p.figure_id === null) {
      // Only a row with no code ("Unreported Data") or with no money ("Governmental Receipts") is left unpaired.
      assert.ok(p.code === null || p.amount_cents === 0, `${at} has an amount and no Treasury figure`);
      assert.ok(p.code === null || !(p.code in BUDGET_FUNCTIONS), `${at} is a budget function and has no Treasury figure`);
      continue;
    }
    // The programs of code 570 belong beneath Treasury's "Medicare", whatever either side calls the row today.
    assert.ok(p.code in BUDGET_FUNCTIONS, `${at} is not a budget function this test knows`);
    const row = treasuryName.get(`${p.fiscal_year}|${p.figure_id}`);
    assert.ok(row, `${at}: ${p.figure_id} is not a purpose in Treasury's table that year`);
    assert.ok(same(row, BUDGET_FUNCTIONS[p.code]), `${at} is paired with Treasury's "${row}", not "${BUDGET_FUNCTIONS[p.code]}"`);
    assert.equal(p.figure_id, PURPOSE_FIGURES[p.code], at);
    paired++;
  }
  // All eighteen functions with spending, in every year of detail.
  assert.equal(paired, Object.keys(BUDGET_FUNCTIONS).length * one('SELECT COUNT(DISTINCT fiscal_year) AS n FROM spending_detail').n);
});

test('USAspending detail: each year says which months it covers, and a full year is the only kind marked complete', { skip }, () => {
  const years = all('SELECT * FROM spending_detail_years ORDER BY fiscal_year');
  assert.deepEqual(years.map((y) => y.fiscal_year), all('SELECT DISTINCT fiscal_year FROM spending_detail ORDER BY 1').map((r) => r.fiscal_year));
  assert.ok(years.length >= 10);
  for (const y of years) {
    assert.equal(y.complete, y.quarter === 4 ? 1 : 0, `FY${y.fiscal_year}`);
    assert.equal(y.months, y.quarter * 3, `FY${y.fiscal_year}`);
    if (y.complete) assert.deepEqual([y.through, y.period], [`${y.fiscal_year}-09-30`, `October ${y.fiscal_year - 1} to September ${y.fiscal_year}`]);
    else assert.notEqual(y.through, `${y.fiscal_year}-09-30`);
    // The saved request is where the quarter and the end date come from.
    const raw = JSON.parse(readFileSync(join(ROOT, y.raw_path), 'utf8')).request;
    assert.deepEqual([String(y.quarter), y.through], [raw.filters.quarter, raw.end_date.slice(0, 10)]);
  }
});

// The Census table's outline, as the tests below read it: a row's parts are the rows that follow it one
// level deeper, up to the next row at its own level or above.
const partsOf = (rows, i) => {
  const parts = [];
  for (const k of rows.slice(i + 1)) {
    if (k.indent <= rows[i].indent) break;
    if (k.indent === rows[i].indent + 1n) parts.push(k);
  }
  return parts;
};
const INSURANCE_TRUST = ['Insurance trust revenue', 'Insurance benefits and repayments', 'Insurance trust expenditure'];
// "General expenditure" is split two ways, one after the other: by who is paid, then by function.
const TWO_WAYS = ['Intergovernmental expenditure', 'Direct expenditure'];

test('state budgets: every total in the Census table, the headline totals included, equals the rows beneath it exactly, leaving out the insurance trust rows', { skip }, () => {
  const off = [];
  const checked = new Map();
  for (const { year, state } of exact(`SELECT DISTINCT year, state FROM state_budgets`)) {
    const rows = exact(`SELECT line, indent, name, amount_cents FROM state_budgets WHERE year = ? AND state = ? ORDER BY line`, year, state);
    rows.forEach((r, i) => {
      const parts = partsOf(rows, i);
      if (!parts.length) return;
      // A total the table marks "X" (not available) has nothing to compare; its parts must then have no amounts either.
      if (r.amount_cents === null) {
        if (parts.some((k) => k.amount_cents)) off.push({ year, state, name: r.name, problem: 'the total is X but a part has an amount' });
        return;
      }
      const sum = (list) => list.reduce((t, k) => t + (k.amount_cents ?? 0n), 0n);
      const sums = r.name === 'General expenditure'
        ? [sum(parts.filter((k) => TWO_WAYS.includes(k.name))), sum(parts.filter((k) => !TWO_WAYS.includes(k.name)))]
        : [sum(parts.filter((k) => !INSURANCE_TRUST.includes(k.name)))];
      for (const s of sums) if (s !== r.amount_cents) off.push({ year, state, line: r.line, name: r.name, total: r.amount_cents, parts: s });
      checked.set(`${year} ${r.line} ${r.name}`, (checked.get(`${year} ${r.line} ${r.name}`) ?? 0) + 1);
    });
  }
  assert.deepEqual(off, []);
  // All twelve totals of the table were compared, in every year: the three headline totals among them.
  const TOTALS = ['Direct expenditure', 'General expenditure', 'General revenue', 'Income Taxes', 'License Taxes', 'Other Taxes', 'Sales and Gross Receipts Taxes', 'Selective Sales and Gross Receipts Taxes', 'Total Taxes', 'Total expenditure', 'Total expenditure', 'Total revenue'];
  const years = exact('SELECT DISTINCT year FROM state_budgets').map((r) => r.year);
  assert.ok(years.length >= 2);
  for (const year of years) {
    const mine = [...checked].filter(([key]) => key.startsWith(`${year} `));
    assert.deepEqual(mine.map(([key]) => key.replace(/^\d+ \d+ /, '')).sort(), TOTALS, `${year}`);
    // ... for every state whose total is a number: 50 each, except "Income Taxes", which is X in the states without one.
    for (const [key, n] of mine) {
      const [, line, name] = /^\d+ (\d+) (.*)$/.exec(key);
      assert.equal(BigInt(n), exact('SELECT COUNT(*) AS n FROM state_budgets WHERE year = ? AND line = ? AND amount_cents IS NOT NULL', year, BigInt(line))[0].n, key);
      if (name !== 'Income Taxes') assert.equal(n, 50, key);
    }
  }
});

test('state budgets: the table’s totals leave out the insurance trust funds, and say the same thing both times', { skip }, () => {
  const cell = new Map(exact('SELECT year, state, line, name, amount_cents FROM state_budgets').map((r) => [`${r.year}|${r.state}|${r.name}|${r.line}`, r.amount_cents]));
  const lines = (name) => exact('SELECT DISTINCT line FROM state_budgets WHERE name = ? ORDER BY line', name).map((r) => r.line);
  const [byPayment, byFunction] = lines('Total expenditure');
  const [revenue] = lines('Total revenue'), [trustIn] = lines('Insurance trust revenue'), [trustOut] = lines('Insurance trust expenditure'), [benefits] = lines('Insurance benefits and repayments');
  let withTrust = 0;
  for (const { year, state } of exact('SELECT DISTINCT year, state FROM state_budgets')) {
    const at = (name, line) => cell.get(`${year}|${state}|${name}|${line}`);
    // Total spending is given twice, by type of payment and by function, and is the same amount.
    assert.equal(at('Total expenditure', byPayment), at('Total expenditure', byFunction), `${year} ${state}`);
    // The benefits paid from the trust funds are the same amount in both listings, and in neither total.
    assert.equal(at('Insurance benefits and repayments', benefits), at('Insurance trust expenditure', trustOut), `${year} ${state}`);
    const parts = (names) => exact(`SELECT COALESCE(SUM(amount_cents), 0) AS t FROM state_budgets WHERE year = ? AND state = ? AND name IN (${names.map(() => '?').join(',')})`, year, state, ...names)[0].t;
    assert.equal(at('Total revenue', revenue), parts(['General revenue', 'Utility revenue', 'Liquor stores revenue']), `${year} ${state} revenue`);
    assert.equal(at('Total expenditure', byFunction), parts(['General expenditure', 'Utility expenditure', 'Liquor stores expenditure']), `${year} ${state} spending`);
    if (at('Insurance trust revenue', trustIn) > 0n) withTrust++;
  }
  // Nearly every state has trust fund income, so adding it would break the identity above almost everywhere.
  assert.ok(withTrust >= 90);
});

test('state budgets: each row cites its row in the published workbook', { skip }, () => {
  if (!one(`SELECT count(*) n FROM state_budgets`).n) return;
  const row = (year, name, nth = 0) => all('SELECT DISTINCT line FROM state_budgets WHERE year = ? AND name = ? ORDER BY line', year, name).map((r) => r.line)[nth];
  // The two workbooks these row numbers were read from, by SHA-256. In them the table runs from worksheet
  // row 6 ("Total revenue") to row 87. A workbook the Bureau has since reissued may be laid out differently,
  // so the numbers are asserted only while the saved file still comes from the same workbook.
  const READ = { 2022: '7f04d99fc34828edae86c8eb61f99120e4b0cecae78aab5a1b873d53e848e0b4', 2023: '4ff4f0f7217797dee84588954e512df71a9623ed375ee8f1f1980e70d79b6494' };
  for (const { year, raw_path: path } of all('SELECT DISTINCT year, raw_path FROM state_budgets')) {
    const file = JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
    if (file.request.xlsx_sha256 === READ[year]) {
      assert.equal(row(year, 'Total revenue'), 6);
      assert.equal(row(year, 'Insurance trust revenue'), 48);
      assert.deepEqual([row(year, 'Total expenditure', 0), row(year, 'Total expenditure', 1)], [50, 60]);
      assert.deepEqual([row(year, 'Education'), row(year, 'Public welfare')], [66, 67]);
      assert.equal(row(year, 'Debt at end of fiscal year'), 85);
      assert.equal(row(year, 'Cash and security holdings'), 87);
    }
    // For any workbook: the rows are in the order of the saved file, and each is numbered as the saved file
    // numbers it, which is by worksheet row (a file that does not say so is not read: see worksheetRows in src/census.mjs).
    assert.equal(file.request.row_numbers, 'worksheet', `${year}`);
    assert.deepEqual(all('SELECT DISTINCT line, name FROM state_budgets WHERE year = ? ORDER BY line', year).map((r) => [r.line, r.name]), file.rows.map((r) => [r.line, r.name]), `${year}`);
  }
});

test('state budgets: one row per state, so a sum over states is the states’ total', { skip }, () => {
  if (!one(`SELECT count(*) n FROM state_budgets`).n) return;
  assert.equal(one(`SELECT count(*) n FROM state_budgets WHERE state = 'United States'`).n, 0);
  for (const { year, n } of all('SELECT year, count(DISTINCT state) n FROM state_budgets GROUP BY year')) assert.equal(n, 50, `${year}`);
  // The workbook's own national column, kept in raw_rows, is the states added up, give or take its rounding
  // (a few thousand dollars in a handful of rows). Stored as a 51st "state" it doubled every such sum.
  for (const { year } of all('SELECT DISTINCT year FROM state_budgets')) {
    const national = all(`SELECT json_extract(data, '$.name') AS name, json_extract(data, '$.values."United States"') AS thousands FROM raw_rows WHERE source_id = 'census_state_finances' AND record_date = ? ORDER BY line`, String(year));
    const states = all('SELECT line, name, sum(amount_cents) AS total FROM state_budgets WHERE year = ? GROUP BY line ORDER BY line', year);
    assert.ok(national.length >= 69);
    assert.deepEqual(states.map((r) => r.name), national.map((r) => r.name));
    states.forEach((r, i) => assert.ok(Math.abs(r.total - Number(national[i].thousands) * 100000) <= 10 * 100000, `${year} ${r.name}: states ${r.total}, national ${national[i].thousands} thousand`));
  }
});

test('state totals: all 50 states and DC are there every year, and each per-person figure is the amount divided by the population', { skip }, () => {
  const years = all('SELECT fiscal_year, COUNT(*) AS n FROM state_awards GROUP BY 1');
  assert.deepEqual(years.map((y) => y.fiscal_year), all('SELECT fiscal_year FROM fiscal_years WHERE has_statement = 1 ORDER BY 1').map((y) => y.fiscal_year));
  for (const y of years) {
    const codes = all('SELECT state_code FROM state_awards WHERE fiscal_year = ?', y.fiscal_year).map((r) => r.state_code);
    assert.deepEqual(STATES.filter((s) => !codes.includes(s)), [], `FY${y.fiscal_year}`);
  }
  // USAspending publishes three numbers per state: the amount, the population, and the amount per person
  // rounded to the cent. They must agree, so one changed on its own is noticed.
  const rows = exact('SELECT fiscal_year, state_code, amount_cents AS a, population AS n, per_person_cents AS p FROM state_awards');
  assert.ok(rows.length >= 728);
  assert.deepEqual(rows.filter((r) => !(r.n > 0n) || 2n * abs(r.a - r.p * r.n) > r.n), []);
});

test('state detail: each county’s per-person figure is its amount divided by its population', { skip }, () => {
  const counties = exact("SELECT fiscal_year, place, amount_cents AS a, population AS n, per_person_cents AS p FROM state_detail WHERE level = 'county'");
  assert.ok(counties.length >= 42000);
  // A handful of county rows have no population; they have no per-person figure to check.
  const without = counties.filter((r) => !(r.n > 0n));
  assert.ok(without.length <= 5);
  assert.deepEqual(counties.filter((r) => r.n > 0n && 2n * abs(r.a - r.p * r.n) > r.n), []);
});

// Fiscal years that are over, in state_detail.
const FINISHED = 'fiscal_year IN (SELECT fiscal_year FROM fiscal_years WHERE complete = 1)';

test('state detail: in a finished year no county, and no state’s counties together, exceed the state’s total', { skip }, () => {
  // Counties do NOT add up to their state: USAspending ties only part of a state's awards to a county.
  // In the saved data a state's counties come to between 1% and 98.4% of its total (Connecticut since 2025
  // and North Dakota in 2015 and 2016 are the lowest). What does hold, for all 50 states and DC in every
  // finished year, is that they never come to more, so a county figure that is too large is noticed.
  // (A year in progress is left out: early in a year a total can be pulled below its parts by awards taken back.)
  const stateOf = Object.fromEntries(Object.entries(STATE_FIPS).map(([state, fips]) => [fips, state]));
  const total = new Map(exact('SELECT fiscal_year, state_code, amount_cents FROM state_awards').map((r) => [`${r.fiscal_year}|${r.state_code}`, r.amount_cents]));
  const sums = new Map();
  const over = [];
  for (const c of exact(`SELECT fiscal_year, place, name, amount_cents FROM state_detail WHERE level = 'county' AND ${FINISHED}`)) {
    const state = stateOf[c.place.slice(0, 2)];
    if (!state) continue; // a territory
    const key = `${c.fiscal_year}|${state}`;
    sums.set(key, (sums.get(key) ?? 0n) + c.amount_cents);
    if (c.amount_cents > total.get(key)) over.push({ fiscal_year: c.fiscal_year, county: c.place, name: c.name });
  }
  assert.deepEqual(over, []);
  assert.equal(sums.size, STATES.length * one(`SELECT COUNT(DISTINCT fiscal_year) AS n FROM state_detail WHERE ${FINISHED}`).n);
  assert.ok(sums.size >= 51 * 12);
  assert.deepEqual([...sums].filter(([key, sum]) => sum > total.get(key)).map(([key]) => key), []);
});

test('state detail: in a finished year a state’s counties hold at least half the share of its total that they held the year before', { skip }, () => {
  // USAspending's county data can stop returning a state's money. Connecticut's is the case in the saved
  // data: the state replaced its counties with nine planning regions, the county data does not return
  // the regions, and its counties fell from 66% of the state's total in fiscal year 2024 to 1% in 2025.
  // Nothing else comes close: the next largest fall in a finished year is to 71% of the share of the
  // year before (Alaska, 2017). So a fall to less than half fails here until a person has looked at it,
  // and the one known case is written out. A row under county code 000 is the state with no county named.
  const KNOWN = ['2025|CT'];
  const stateOf = Object.fromEntries(Object.entries(STATE_FIPS).map(([state, fips]) => [fips, state]));
  const total = new Map(exact('SELECT fiscal_year, state_code, amount_cents FROM state_awards').map((r) => [`${r.fiscal_year}|${r.state_code}`, r.amount_cents]));
  const sums = new Map();
  for (const c of exact(`SELECT fiscal_year, place, amount_cents FROM state_detail WHERE level = 'county' AND place NOT LIKE '%000' AND ${FINISHED}`)) {
    const state = stateOf[c.place.slice(0, 2)];
    if (state) sums.set(`${c.fiscal_year}|${state}`, (sums.get(`${c.fiscal_year}|${state}`) ?? 0n) + c.amount_cents);
  }
  const share = (key) => (sums.has(key) && total.get(key) > 0n ? Number(sums.get(key)) / Number(total.get(key)) : null);
  const fell = [];
  let compared = 0;
  for (const key of sums.keys()) {
    const [fy, state] = key.split('|');
    const now = share(key), before = share(`${Number(fy) - 1}|${state}`);
    if (now === null || before === null) continue;
    compared++;
    if (now < before / 2) fell.push(key);
  }
  assert.ok(compared >= 51 * 11, `only ${compared} pairs of years were compared`);
  assert.deepEqual(fell.filter((key) => !KNOWN.includes(key)).sort(), []);
});

test('state detail: every state has its lists, and in a finished year no state’s contracts or single program exceed its total awards', { skip }, () => {
  const years = all('SELECT DISTINCT fiscal_year FROM state_detail ORDER BY 1').map((r) => r.fiscal_year);
  assert.ok(years.length >= 13);
  for (const fy of years) {
    for (const level of ['contracts_total', 'program', 'contract_agency', 'contract_recipient']) {
      const have = all('SELECT DISTINCT place FROM state_detail WHERE fiscal_year = ? AND level = ?', fy, level).map((r) => r.place);
      assert.deepEqual(STATES.filter((s) => !have.includes(s)), [], `FY${fy} ${level}`);
    }
    assert.ok(one("SELECT COUNT(*) AS n FROM state_detail WHERE fiscal_year = ? AND level = 'county'", fy).n >= 3000, `FY${fy} counties`);
  }
  // Contracts are part of a state's awards, and so is each assistance program. The largest share contracts
  // take of any state's total in the saved data is 69%, so there is no tolerance here.
  const over = all(`SELECT d.fiscal_year, d.place, d.level, d.name FROM state_detail d JOIN state_awards s ON s.fiscal_year = d.fiscal_year AND s.state_code = d.place WHERE d.level IN ('contracts_total', 'program') AND d.${FINISHED} AND s.amount_cents > 0 AND d.amount_cents > s.amount_cents`);
  assert.deepEqual(over, []);
  assert.ok(one(`SELECT COUNT(*) AS n FROM state_detail d WHERE d.level IN ('contracts_total', 'program') AND d.${FINISHED}`).n >= 12 * 51 * 41);
});
