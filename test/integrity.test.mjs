// The build must refuse what it cannot vouch for: a saved download that is not the file its checksum
// was taken from, a purpose that finds no Treasury figure, a Census cell that is not a number, and
// USAspending detail for part of a year dressed as a full one.
//
// Builds a small project in a temporary folder from the miniature statement in fixture.mjs.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { DB_PATH, build, buildDetail, compute, detailPeriod, awardsPeriod, readRawFiles, PURPOSE_FIGURES } from '../src/build.mjs';
import { rawFile, downloadedAt, checkedAt, STATES, SOURCES } from '../src/sources.mjs';
import { DATE, T5, T9, year, table6, table6d, table8, PENNY, OFS2, PENNY_OFS2, RATES, INTEREST_EXPENSE } from './fixture.mjs';

const here = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const roots = [];
after(() => Promise.all(roots.map((r) => rm(r, { recursive: true, force: true }))));

const sha = (text) => createHash('sha256').update(text).digest('hex');
const SAVED = {
  [rawFile('mts_table_9', DATE)]: { source: 'mts_table_9', record_date: DATE, rows: T9 },
  [rawFile('mts_table_5', DATE)]: { source: 'mts_table_5', record_date: DATE, rows: T5 },
  [rawFile('debt_outstanding')]: { source: 'debt_outstanding', record_date: null, rows: [{ record_date: '2029-09-30', debt_outstanding_amt: '4000.00', record_fiscal_year: '2029' }, { record_date: DATE, debt_outstanding_amt: '4200.00', record_fiscal_year: '2030' }] },
  [rawFile('debt_to_penny')]: { source: 'debt_to_penny', record_date: null, rows: [{ record_date: '2030-11-25', tot_pub_debt_out_amt: '4300.00' }] },
};

/** A project folder with the given saved files, a manifest that matches them, the schema, and the notes. */
async function project(saved = SAVED) {
  const root = await mkdtemp(join(tmpdir(), 'opengov-integrity-'));
  roots.push(root);
  const files = [];
  for (const [path, file] of Object.entries(saved)) {
    const text = JSON.stringify({ url: 'https://example.test/', labels: {}, ...file }, null, 1) + '\n';
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
    files.push({ path, source: file.source, record_date: file.record_date, url: 'https://example.test/', rows: file.rows.length, sha256: sha(text), changed_at: '2030-10-10T00:00:00.000Z' });
  }
  await writeFile(join(root, 'data/raw/manifest.json'), JSON.stringify({ fetched_at: '2030-10-10T00:00:00.000Z', latest_statement: DATE, files, problems: [] }, null, 1) + '\n');
  for (const p of ['db/schema.sql', 'notes/notes.json']) {
    await mkdir(dirname(join(root, p)), { recursive: true });
    await copyFile(here(p), join(root, p));
  }
  return root;
}
const manifestOf = async (root) => JSON.parse(await readFile(join(root, 'data/raw/manifest.json'), 'utf8'));
const quiet = () => {};

test('a project whose saved files match the manifest builds', async () => {
  const root = await project();
  const built = await build(root, quiet);
  assert.equal(built.years.length, 1);
  assert.equal(built.years[0].figures['outlays.total'].value, 1005);
  assert.deepEqual(built.unlisted, []);
  const db = new DatabaseSync(join(root, DB_PATH), { readOnly: true });
  assert.equal(db.prepare("SELECT value_cents AS v FROM figures WHERE fiscal_year = 2030 AND id = 'outlays.total'").get().v, 100500);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM raw_rows').get().n, T9.length + T5.length + 3);
  db.close();
});

test('one changed number in a saved file stops the build, and the message names the file', async () => {
  const root = await project();
  const path = rawFile('mts_table_9', DATE);
  const text = await readFile(join(root, path), 'utf8');
  // Social Security 600.00 -> 601.00 and National Defense 400.00 -> 399.00: every sum still adds up.
  const edited = text.replace('"600.00"', '"601.00"').replace('"400.00"', '"399.00"');
  assert.notEqual(edited, text);
  await writeFile(join(root, path), edited);
  await assert.rejects(build(root, quiet), (err) => {
    assert.match(err.message, /Nothing was built: 1 saved download\(s\) do not match data\/raw\/manifest\.json/);
    assert.match(err.message, /data\/raw\/mts_table_9\/2030-09-30\.json is not the file that was downloaded/);
    assert.match(err.message, /opengov update/);
    return true;
  });
  // No database and no export were written from the altered file.
  await assert.rejects(readFile(join(root, DB_PATH)));
  await assert.rejects(readFile(join(root, 'data/export/index.json')));
  // Put back, it builds again.
  await writeFile(join(root, path), text);
  await build(root, quiet);
});

test('a saved file that is listed but missing stops the build', async () => {
  const root = await project();
  await rm(join(root, rawFile('debt_to_penny')));
  await assert.rejects(compute(root), /data\/raw\/debt_to_penny\.json is listed in the manifest but is not there/);
});

test('every problem file is named at once', async () => {
  const root = await project();
  await rm(join(root, rawFile('debt_to_penny')));
  await writeFile(join(root, rawFile('debt_outstanding')), '{"rows": []}\n');
  await assert.rejects(readRawFiles(root, await manifestOf(root)), (err) => /2 saved download\(s\)/.test(err.message) && err.message.includes('debt_outstanding.json is not the file') && err.message.includes('debt_to_penny.json is listed'));
});

test('a file the manifest does not list is never read: last month’s statement left on disk does not become a second year', async () => {
  const root = await project();
  // An older month of the same fiscal year, still in the folder but no longer in the manifest. Read from
  // the folder, as the build once did, it would be a second fiscal year 2030.
  const stale = 'data/raw/mts_table_9/2030-08-31.json';
  await writeFile(join(root, stale), JSON.stringify({ rows: T9.map((r) => ({ ...r, record_date: '2030-08-31', record_calendar_month: '08' })) }));
  const data = await compute(root);
  assert.deepEqual(data.years.map((y) => y.record_date), [DATE]);
  assert.deepEqual(data.unlisted, [stale]);
  const lines = [];
  await build(root, (l) => lines.push(l));
  assert.ok(lines.some((l) => l.includes('not used: 1 file(s) under data/raw/ that the manifest does not list') && l.includes(stale)));
});

test('a Table 1 kept from a month that a newer month has replaced is still read: the year before keeps its totals "as last revised", and no check gives an untrue reason', async () => {
  // What the downloader leaves when a new month's Table 1 could not be downloaded: last month's Table 1,
  // still listed, without that month's Tables 9 and 5. It says fiscal year 2030 took in 806.00, not 805.00.
  const t1 = (line, desc, [rcpt, outly, dfct] = ['null', 'null', 'null']) => ({ record_date: '2030-10-31', src_line_nbr: String(line), classification_desc: desc, current_month_gross_rcpt_amt: rcpt, current_month_gross_outly_amt: outly, current_month_dfct_sur_amt: dfct });
  const kept = [t1(1, 'FY 2030'), t1(2, 'Year-to-Date', ['806.00', '1005.00', '199.00']), t1(3, 'FY 2031'), t1(4, 'October', ['50.00', '60.00', '10.00']), t1(5, 'Year-to-Date', ['50.00', '60.00', '10.00'])];
  const root = await project({ ...SAVED, [rawFile('mts_table_1', '2030-10-31')]: { source: 'mts_table_1', record_date: '2030-10-31', rows: kept } });
  const built = await compute(root);
  // One fiscal year is built, from the September statement, and it has the three later totals, from the kept table.
  assert.deepEqual(built.years.map((y) => y.record_date), [DATE]);
  const figures = built.years[0].figures;
  assert.deepEqual(['receipts.total_latest', 'outlays.total_latest', 'balance_latest'].map((id) => [figures[id]?.value, figures[id]?.date, figures[id]?.src]), [[806, '2030-10-31', 'mts_table_1'], [1005, '2030-10-31', 'mts_table_1'], [-199, '2030-10-31', 'mts_table_1']]);
  // The checks against it run. The three that need that month's other tables say that those are not saved,
  // not that no later statement has been published.
  const check = (id) => built.validations.find((v) => v.fiscal_year === 2030 && v.check_id === id);
  assert.deepEqual(['revision.receipts', 'revision.outlays', 'revision.balance', 'latest.consistent'].map((id) => [check(id).status, check(id).compared_with.includes('dated 2030-10-31')]), [['revised', true], ['pass', true], ['revised', true], ['pass', true]]);
  for (const key of ['receipts', 'outlays', 'balance']) assert.deepEqual([check(`latest.${key}`).status, check(`latest.${key}`).detail], ['skipped', 'Only Table 1 of the statement dated 2030-10-31 is saved, so it has no prior-year column to compare with here.']);
  assert.deepEqual(built.validations.filter((v) => /No later statement/.test(v.detail ?? '')), []);
});

test('a required file missing from the manifest, or two statements for one year, stops the build with the reason', async () => {
  const { [rawFile('debt_to_penny')]: dropped, ...rest } = SAVED;
  await assert.rejects(compute(await project(rest)), /does not list data\/raw\/debt_to_penny\.json/);
  const twice = { ...SAVED, 'data/raw/mts_table_9/2030-08-31.json': { source: 'mts_table_9', record_date: '2030-08-31', rows: T9.map((r) => ({ ...r, record_date: '2030-08-31' })) }, 'data/raw/mts_table_5/2030-08-31.json': { source: 'mts_table_5', record_date: '2030-08-31', rows: T5.map((r) => ({ ...r, record_date: '2030-08-31' })) } };
  await assert.rejects(compute(await project(twice)), /two statements for fiscal year 2030/);
});

test('two rows of Treasury’s debt history that close the same fiscal year stop the build: neither is dropped quietly', async () => {
  const debt = SAVED[rawFile('debt_outstanding')];
  const withRows = (rows) => project({ ...SAVED, [rawFile('debt_outstanding')]: { ...debt, rows } });
  // A second row tagged fiscal year 2029, dated two days before the first.
  const twice = [{ record_date: '2029-09-28', debt_outstanding_amt: '3990.00', record_fiscal_year: '2029' }, ...debt.rows];
  await assert.rejects(compute(await withRows(twice)), (err) => err.message === 'Historical Debt Outstanding: the rows dated 2029-09-28 and 2029-09-30 both fall in fiscal year 2029. Has Treasury changed the dataset?');
  // A row dated 1 January closes the year before, so it collides with a row tagged for that year.
  const january = [...debt.rows.slice(0, 1), { record_date: '2030-01-01', debt_outstanding_amt: '4100.00', record_fiscal_year: '2030' }, ...debt.rows.slice(1)];
  await assert.rejects(compute(await withRows(january)), /the rows dated 2029-09-30 and 2030-01-01 both fall in fiscal year 2029/);
  // Nothing was built from either.
  await assert.rejects(build(await withRows(twice), quiet), /both fall in fiscal year 2029/);
  // One row per fiscal year builds, and each row is that year's closing debt.
  const data = await compute(await withRows(debt.rows));
  assert.deepEqual([data.debtOnly.map((d) => [d.fiscal_year, d.figure.value]), data.years[0].figures['debt.total'].value], [[[2029, 4000]], 4200]);
});

// --- The debt, how it was financed, and the trust funds ---

const DEBT_TABLES = {
  [rawFile('mts_table_6', DATE)]: { source: 'mts_table_6', record_date: DATE, rows: table6() },
  [rawFile('mts_table_6d', DATE)]: { source: 'mts_table_6d', record_date: DATE, rows: table6d() },
  [rawFile('mts_table_8', DATE)]: { source: 'mts_table_8', record_date: DATE, rows: table8() },
  [rawFile('debt_to_penny_fy_end')]: { source: 'debt_to_penny_fy_end', record_date: null, rows: PENNY },
  // The debt history to match: 3800.00 at the end of 2029 and 4000.00 at the end of 2030, as Debt to the Penny has it.
  [rawFile('debt_outstanding')]: { source: 'debt_outstanding', record_date: null, rows: PENNY.map((r) => ({ record_date: r.record_date, debt_outstanding_amt: r.tot_pub_debt_out_amt, record_fiscal_year: r.record_fiscal_year })) },
};
const exportOf = async (root, path) => JSON.parse(await readFile(join(root, 'data/export', path), 'utf8'));

test('Tables 6, 6-D and 8 add the debt’s split, its financing, the government accounts and the trust funds to their year, in the export and the database', async () => {
  const root = await project({ ...SAVED, ...DEBT_TABLES });
  const built = await build(root, quiet);
  assert.equal(built.counts.fail, 0, JSON.stringify(built.validations.filter((v) => v.status === 'fail')));
  const y = await exportOf(root, 'fiscal-years/2030.json');
  assert.deepEqual(['debt.public', 'debt.intragov', 'debt.public_budget', 'financing.borrowing_from_public', 'trust.oasi.excess', 'trust.total.out'].map((id) => y.figures[id]?.value), [3000, 1000, 2900, 160, -10, 1005]);
  // The split is Debt to the Penny's on the year-end, with the year-end before as last year's amount, and links to that row.
  assert.deepEqual([y.figures['debt.public'].prior, y.figures['debt.public'].src, y.figures['debt.public'].raw_path], [2850, 'debt_to_penny_fy_end', 'data/raw/debt_to_penny_fy_end.json']);
  assert.match(y.figures['debt.public'].verify_url, /\/v2\/accounting\/od\/debt_to_penny\?filter=record_date:eq:2030-09-30&fields=record_date,debt_held_public_amt&page\[size\]=1$/);
  assert.deepEqual([y.gov_accounts.total.value, y.gov_accounts.rows.length], [1000, 10]);
  // trust-funds.json is written, named in index.json, and holds the same figures as the year's own file.
  const index = await exportOf(root, 'index.json');
  assert.equal(index.files.trust_funds, 'trust-funds.json');
  const trust = await exportOf(root, 'trust-funds.json');
  assert.deepEqual(trust.funds.map((f) => [f.key, f.published_as]), [['oasi', 'Federal Old-Age and Survivors Insurance'], ['di', 'Federal Disability Insurance'], ['hi', 'Federal Hospital Insurance'], ['smi', 'Federal Supplementary Medical Insurance']]);
  assert.deepEqual(trust.years.map((x) => x.fiscal_year), [2030]);
  assert.deepEqual(trust.years[0].funds.oasi.out, y.figures['trust.oasi.out']);
  assert.deepEqual(trust.years[0].totals, { in: y.figures['trust.total.in'], out: y.figures['trust.total.out'] });
  // The database: the kinds, the parent of each part of the debt, and the summary's two new columns.
  const db = new DatabaseSync(join(root, DB_PATH), { readOnly: true });
  const kinds = Object.fromEntries(db.prepare("SELECT id, kind || '|' || COALESCE(parent_id, '') AS k FROM figures WHERE id IN ('debt.public', 'debt.intragov', 'debt.public_budget', 'financing.deficit', 'trust.hi.in', 'trust.total.in')").all().map((r) => [r.id, r.k]));
  assert.deepEqual(kinds, { 'debt.public': 'debt|debt.total', 'debt.intragov': 'debt|debt.total', 'debt.public_budget': 'debt|', 'financing.deficit': 'financing|', 'trust.hi.in': 'trust_fund|', 'trust.total.in': 'trust_fund|' });
  assert.deepEqual({ ...db.prepare('SELECT held_by_public_usd, intragov_usd, debt_usd FROM v_summary WHERE fiscal_year = 2030').get() }, { held_by_public_usd: 3000, intragov_usd: 1000, debt_usd: 4000 });
  db.close();
});

test('without Tables 6, 6-D and 8 a year builds with none of their figures, no trust-funds.json, and its checks say what was not downloaded', async () => {
  const root = await project();
  const built = await build(root, quiet);
  const y = await exportOf(root, 'fiscal-years/2030.json');
  assert.equal(y.gov_accounts, null);
  assert.deepEqual(Object.keys(y.figures).filter((id) => /^(financing|trust)\.|^debt\.(public|intragov|public_budget)$/.test(id)), []);
  assert.equal((await exportOf(root, 'index.json')).files.trust_funds, null);
  await assert.rejects(readFile(join(root, 'data/export/trust-funds.json')));
  assert.equal(built.validations.find((v) => v.check_id === 'internal.mts6.49').detail, 'Table 6 of the statement dated 2030-09-30 was not downloaded.');
});

test('a line code Table 6, 6-D or 8 no longer has stops the build, naming the table, the date, and the line code', async () => {
  for (const [table, code] of [['mts_table_6', '9310'], ['mts_table_6d', '8436'], ['mts_table_8', '280']]) {
    const path = rawFile(table, DATE);
    const root = await project({ ...SAVED, ...DEBT_TABLES, [path]: { ...DEBT_TABLES[path], rows: DEBT_TABLES[path].rows.filter((r) => r.line_code_nbr !== code) } });
    await assert.rejects(build(root, quiet), (err) => err.message.endsWith(`, 2030-09-30: no line with line code ${code}. Has Treasury changed the layout?`), table);
    await assert.rejects(readFile(join(root, 'data/export/index.json')));
  }
});

// --- Who holds the debt, the average interest rate, and Interest Expense ---

const HOLDERS_AND_RATES = {
  [rawFile('ofs2_ownership')]: { source: 'ofs2_ownership', record_date: null, rows: OFS2 },
  [rawFile('avg_interest_rates')]: { source: 'avg_interest_rates', record_date: null, rows: RATES },
  [rawFile('debt_to_penny_fy_end')]: { source: 'debt_to_penny_fy_end', record_date: null, rows: PENNY_OFS2 },
  // The debt history to match Debt to the Penny on both year-ends.
  [rawFile('debt_outstanding')]: { source: 'debt_outstanding', record_date: null, rows: [{ record_date: '2029-09-30', debt_outstanding_amt: PENNY_OFS2[0].tot_pub_debt_out_amt, record_fiscal_year: '2029' }, { record_date: DATE, debt_outstanding_amt: PENNY_OFS2[1].tot_pub_debt_out_amt, record_fiscal_year: '2030' }] },
  [rawFile('interest_expense', DATE)]: { source: 'interest_expense', record_date: DATE, rows: INTEREST_EXPENSE },
};

test('Table OFS-2 and the average interest rates write debt-holders.json and interest-rates.json, named in index.json, with every value in the database as published', async () => {
  const root = await project({ ...SAVED, ...HOLDERS_AND_RATES });
  const built = await build(root, quiet);
  const index = await exportOf(root, 'index.json');
  assert.deepEqual([index.files.debt_holders, index.files.interest_rates], ['debt-holders.json', 'interest-rates.json']);
  assert.deepEqual(['avg_interest_rates', 'ofs2_ownership', 'interest_expense'].map((id) => index.sources[id].role), ['primary', 'primary', 'validation']);
  const holders = await exportOf(root, 'debt-holders.json'), rates = await exportOf(root, 'interest-rates.json');
  assert.deepEqual(holders.quarters.map((q) => q.end_of_month), ['2029-09-30', '2029-12-31', '2030-03-31', '2030-06-30', DATE]);
  assert.deepEqual(holders.fed.map((f) => [f.end_of_month, f.value]), [['2029-09-30', 250000000000], [DATE, 300000000000]]);
  assert.deepEqual(rates.months.map((m) => [m.record_date, m.rates.total]), [['2030-07-31', 3.35], ['2030-08-31', 3.35], [DATE, 3.363]]);
  // The fiscal year's checks of both, and of Interest Expense, are in its file.
  const y = await exportOf(root, 'fiscal-years/2030.json');
  assert.deepEqual(y.validations.filter((v) => /ofs2|interest_expense|avg_rate/.test(v.check_id)).map((v) => [v.check_id, v.status]), [['cross_dataset.interest_expense.public', 'skipped'], ['cross_dataset.interest_expense.gas', 'skipped'], ['cross_dataset.avg_rate', 'skipped'], ['internal.ofs2.private', 'pass'], ['internal.ofs2.total', 'pass'], ['cross_dataset.ofs2.total', 'pass']]);
  // (The miniature Table 5 has no interest lines, so the Interest Expense checks say which line it lacks.)
  assert.match(y.validations.find((v) => v.check_id === 'cross_dataset.interest_expense.public').detail, /^Table 5 of this statement has no line OpenGov names agency\.department_of_the_treasury\./);
  assert.equal(built.counts.fail, 0, JSON.stringify(built.validations.filter((v) => v.status === 'fail')));
  // The database has each published value once, as published, with its unit and saved file; a blank as NULL.
  const db = new DatabaseSync(join(root, DB_PATH), { readOnly: true });
  const stored = db.prepare('SELECT source_id, file, series, period, value_text, unit, raw_path FROM series_values ORDER BY rowid').all().map((r) => ({ ...r }));
  // Every saved row is in raw_rows, described by the name it is published under.
  const described = db.prepare("SELECT source_id, COUNT(*) AS n, COUNT(description) AS named FROM raw_rows WHERE source_id IN ('ofs2_ownership', 'avg_interest_rates', 'interest_expense') GROUP BY source_id ORDER BY source_id").all().map((r) => ({ ...r }));
  const second = db.prepare("SELECT description FROM raw_rows WHERE source_id = 'ofs2_ownership' AND line = 2").get().description;
  db.close();
  assert.deepEqual(described, [{ source_id: 'avg_interest_rates', n: RATES.length, named: RATES.length }, { source_id: 'interest_expense', n: INTEREST_EXPENSE.length, named: INTEREST_EXPENSE.length }, { source_id: 'ofs2_ownership', n: OFS2.length, named: OFS2.length }]);
  assert.equal(second, OFS2[1].securities_owner);
  assert.equal(stored.filter((r) => r.source_id === 'ofs2_ownership').length, OFS2.length);
  assert.equal(stored.filter((r) => r.source_id === 'avg_interest_rates').length, RATES.length - 5);
  assert.deepEqual(stored.find((r) => r.source_id === 'ofs2_ownership' && r.series === 'mutual_funds' && r.period === DATE), { source_id: 'ofs2_ownership', file: null, series: 'mutual_funds', period: DATE, value_text: null, unit: 'billions', raw_path: 'data/raw/ofs2_ownership.json' });
  assert.deepEqual(stored.find((r) => r.source_id === 'avg_interest_rates' && r.series === 'marketable' && r.period === '2030-08-31'), { source_id: 'avg_interest_rates', file: null, series: 'marketable', period: '2030-08-31', value_text: '3.400', unit: 'percent', raw_path: 'data/raw/avg_interest_rates.json' });
  // Neither saved: neither file, both named null, and their checks say they were not downloaded.
  const without = await project();
  const bare = await build(without, quiet);
  assert.deepEqual(Object.entries((await exportOf(without, 'index.json')).files).filter(([key]) => ['debt_holders', 'interest_rates'].includes(key)), [['debt_holders', null], ['interest_rates', null]]);
  await assert.rejects(readFile(join(without, 'data/export/debt-holders.json')));
  await assert.rejects(readFile(join(without, 'data/export/interest-rates.json')));
  assert.equal(bare.validations.find((v) => v.check_id === 'internal.ofs2.total').detail, 'Treasury Bulletin, Table OFS-2 was not downloaded.');
});

test('an owner Table OFS-2 did not have before, or a month of rates without the rate on all interest-bearing debt, stops the build', async () => {
  const owner = await project({ ...SAVED, ...HOLDERS_AND_RATES, [rawFile('ofs2_ownership')]: { source: 'ofs2_ownership', record_date: null, rows: [...OFS2, { record_date: '2030-12-31', end_of_month: DATE, securities_owner: 'Central Banks', securities_bil_amt: '1.0' }] } });
  await assert.rejects(build(owner, quiet), /an owner OpenGov does not know, "Central Banks"/);
  await assert.rejects(readFile(join(owner, 'data/export/index.json')));
  const rate = await project({ ...SAVED, ...HOLDERS_AND_RATES, [rawFile('avg_interest_rates')]: { source: 'avg_interest_rates', record_date: null, rows: RATES.filter((r) => !(r.record_date === DATE && r.security_type_desc === 'Interest-bearing Debt')) } });
  await assert.rejects(build(rate, quiet), /2030-09-30: no average rate for all interest-bearing debt/);
});

// --- USAspending's purposes are paired with Treasury's by function code ---

const explorer = (rows, quarter = '4', end = '2030-09-30T00:00:00Z') => ({ url: 'https://example.test/spending/', request: { filters: { fy: '2030', quarter }, end_date: end }, rows });
const purpose = (id, name, amount) => ({ level: 'budget_function', id, code: id, name, amount });
const program = (fn, id, amount) => ({ level: 'federal_account', budget_function: fn, id, account_number: `0-${id}`, name: `Program ${id}`, amount });
const ROWS = [purpose('650', 'Social Security', 700), purpose('050', 'National Defense', 450.5), purpose(null, 'Unreported Data', 3), purpose('000', 'Governmental Receipts', 0), program('650', 1, 600), program('650', 2, 100), program('050', 3, 500.25), program('050', 4, -49.75)];

test('a purpose is paired by its code, so a reworded name on USAspending’s side changes nothing', () => {
  assert.equal(PURPOSE_FIGURES['650'], 'function.social_security');
  const plain = buildDetail(year, explorer(ROWS));
  const reworded = buildDetail(year, explorer(ROWS.map((r) => (r.id === '650' ? { ...r, name: 'Social Security Benefits' } : r))));
  for (const d of [plain, reworded]) {
    assert.deepEqual(Object.keys(d.functions), ['function.social_security', 'function.national_defense']);
    assert.equal(d.functions['function.social_security'].treasury_net_outlays, 600);
    assert.deepEqual(d.functions['function.social_security'].programs.map((p) => p.amount), [600, 100]);
    assert.deepEqual(d.functions['function.national_defense'].negative_programs, { count: 1, amount: -49.75 });
  }
  assert.equal(reworded.functions['function.social_security'].name, 'Social Security Benefits');
  // A program at exactly $0 is not below zero: it is neither listed nor counted among the programs below zero.
  const withZero = buildDetail(year, explorer([...ROWS, program('050', 5, 0)])).functions['function.national_defense'];
  assert.deepEqual([withZero.programs.map((p) => p.amount), withZero.other_programs, withZero.negative_programs], [[500.25], { count: 0, amount: 0 }, { count: 1, amount: -49.75 }]);
  // Rows with no code, or the zero "Governmental Receipts", sit beneath no Treasury purpose and say so.
  assert.deepEqual(plain.rows.filter((r) => r.level === 'budget_function').map((r) => r.figure_id), ['function.social_security', 'function.national_defense', null, null]);
});

test('a purpose that finds no Treasury figure stops the build instead of dropping out of the site', () => {
  // The fixture's Table 9 has no "Medicare": the same as Treasury rewording that purpose's name.
  assert.throws(() => buildDetail(year, explorer([...ROWS, purpose('570', 'Medicare', 99), program('570', 9, 99)])), /Treasury's Table 9 has no purpose with the id function\.medicare, which USAspending's "Medicare" \(code 570\) belongs beneath\. Has Treasury renamed it\?/);
  // A code the pairing table has never seen.
  assert.throws(() => buildDetail(year, explorer([...ROWS, purpose('999', 'A New Purpose', 5)])), /code 999, which PURPOSE_FIGURES in src\/build\.mjs does not pair/);
  // "Governmental Receipts" suddenly holding money.
  assert.throws(() => buildDetail(year, explorer(ROWS.map((r) => (r.id === '000' ? { ...r, amount: 12 } : r)))), /has an amount, 12, but no Treasury purpose/);
});

// --- A year in progress is marked as one ---

test('a full year of USAspending detail is quarter 4 through 30 September, and anything else is marked partial', () => {
  assert.deepEqual(detailPeriod(2030, { filters: { quarter: '4' }, end_date: '2030-09-30T00:00:00Z' }), { quarter: 4, through: '2030-09-30', months: 12, complete: true, period: 'October 2029 to September 2030' });
  assert.deepEqual(detailPeriod(2030, { filters: { quarter: '1' }, end_date: '2029-12-31T00:00:00Z' }), { quarter: 1, through: '2029-12-31', months: 3, complete: false, period: 'October 2029 to December 2029' });
  assert.deepEqual(detailPeriod(2030, { filters: { quarter: '3' }, end_date: '2030-06-30T00:00:00Z' }), { quarter: 3, through: '2030-06-30', months: 9, complete: false, period: 'October 2029 to June 2030' });
  // A quarter and an end date that contradict each other are refused, whichever way round.
  assert.throws(() => detailPeriod(2030, { filters: { quarter: '4' }, end_date: '2030-06-30T00:00:00Z' }), /quarter 4 but ends on 2030-06-30/);
  assert.throws(() => detailPeriod(2030, { filters: { quarter: '1' }, end_date: '2030-09-30T00:00:00Z' }), /quarter 1 but ends on 2030-09-30/);
  assert.throws(() => detailPeriod(2030, { filters: {}, end_date: '2030-09-30T00:00:00Z' }), /does not say which quarter/);
});

test('detail for a year in progress carries its period into the export and the database, beside Treasury’s own', async () => {
  // Treasury's statement runs through November (two months); USAspending's first quarter through December.
  const inProgress = { ...year, complete: false, months: 2, record_date: '2029-11-30', period: 'October 2029 to November 2029' };
  const d = buildDetail(inProgress, explorer(ROWS, '1', '2029-12-31T00:00:00Z'));
  assert.deepEqual([d.quarter, d.through, d.months, d.complete, d.period], [1, '2029-12-31', 3, false, 'October 2029 to December 2029']);
  assert.deepEqual(d.treasury, { through: '2029-11-30', months: 2, complete: false, period: 'October 2029 to November 2029' });
  assert.equal(d.same_period, false);
  // A full year beside a full year is the same period.
  const full = buildDetail(year, explorer(ROWS));
  assert.deepEqual([full.complete, full.same_period, full.treasury.complete], [true, true, true]);

  // In a built database: one row per year saying what it covers.
  const saved = { ...SAVED, [rawFile('usaspending_explorer', '2030')]: { source: 'usaspending_explorer', record_date: '2030', ...explorer(ROWS, '2', '2030-03-31T00:00:00Z') } };
  const root = await project(saved);
  await build(root, quiet);
  const db = new DatabaseSync(join(root, DB_PATH), { readOnly: true });
  assert.deepEqual({ ...db.prepare('SELECT * FROM spending_detail_years').get() }, { fiscal_year: 2030, quarter: 2, through: '2030-03-31', months: 6, complete: 0, period: 'October 2029 to March 2030', raw_path: 'data/raw/usaspending_explorer/2030.json' });
  db.close();
  const exported = JSON.parse(await readFile(join(root, 'data/export/detail/2030.json'), 'utf8'));
  assert.deepEqual([exported.complete, exported.period, exported.through, exported.same_period, exported.treasury.period], [false, 'October 2029 to March 2030', '2030-03-31', false, 'October 2029 to September 2030']);
});

// --- A year that is over is not yet a year whose awards are all there ---

const PERIOD_2030 = [{ start_date: '2029-10-01', end_date: '2030-09-30' }];

test('a year’s awards count as settled only when the file was downloaded six months or more after the year ended', () => {
  // Downloaded two months after the fiscal year ended: the year is over, its awards are still arriving.
  assert.deepEqual(awardsPeriod(2030, PERIOD_2030, '2030-11-29T13:57:47.984Z'), { fiscal_year_end: '2030-09-30', downloaded_at: '2030-11-29T13:57:47.984Z', awards_settled: false });
  // The last day that is too early, and the first that is not.
  assert.equal(awardsPeriod(2030, PERIOD_2030, '2031-03-31T23:59:59.999Z').awards_settled, false);
  assert.equal(awardsPeriod(2030, PERIOD_2030, '2031-04-01T00:00:00.000Z').awards_settled, true);
  assert.equal(awardsPeriod(2030, PERIOD_2030, '2032-01-15T08:00:00.000Z').awards_settled, true);
  // A year in progress: downloaded before it ended.
  assert.deepEqual(awardsPeriod(2030, PERIOD_2030, '2029-11-29T13:57:47.984Z'), { fiscal_year_end: '2030-09-30', downloaded_at: '2029-11-29T13:57:47.984Z', awards_settled: false });
  // A file asked for another period than the fiscal year, or with no download time, is refused.
  assert.throws(() => awardsPeriod(2030, [{ start_date: '2030-01-01', end_date: '2030-12-31' }], '2031-06-01T00:00:00.000Z'), /fiscal year 2030: the saved file was asked for .*, not 1 October 2029 to 30 September 2030/);
  assert.throws(() => awardsPeriod(2030, undefined, '2031-06-01T00:00:00.000Z'), /the saved file was asked for undefined/);
  assert.throws(() => awardsPeriod(2030, PERIOD_2030, undefined), /does not say when the saved file was downloaded/);
});

test('when a file’s figures were downloaded, and when it was last checked, are read from its manifest entry, and worked out for entries written before they were recorded', () => {
  const manifest = { fetched_at: '2030-11-29T13:00:00.000Z', problems: [] };
  // Recorded: those are the answers, whatever else the entry says.
  const entry = { source: 'usaspending_states', downloaded_at: '2030-11-20T00:00:00.000Z', changed_at: '2030-11-22T00:00:00.000Z', checked_at: '2030-11-25T00:00:00.000Z' };
  assert.deepEqual([downloadedAt(manifest, entry), checkedAt(manifest, entry)], ['2030-11-20T00:00:00.000Z', '2030-11-25T00:00:00.000Z']);
  // Not recorded. The figures are as old as the file's last change: a download that returns what is saved does not move that.
  assert.equal(downloadedAt(manifest, { source: 'usaspending_states', changed_at: '2030-11-01T00:00:00.000Z' }), '2030-11-01T00:00:00.000Z');
  assert.equal(downloadedAt(manifest, { source: 'usaspending_explorer', checked_at: '2030-11-28T21:00:00.000Z', changed_at: '2030-11-20T21:00:00.000Z' }), '2030-11-20T21:00:00.000Z');
  // When it was last checked: a year of USAspending detail kept the time of its download as checked_at.
  assert.equal(checkedAt(manifest, { source: 'usaspending_explorer', checked_at: '2030-11-28T21:00:00.000Z', changed_at: '2030-11-20T21:00:00.000Z' }), '2030-11-28T21:00:00.000Z');
  // Every other file was asked for on every run: the run's own time, not when its contents last changed.
  assert.equal(checkedAt(manifest, { source: 'usaspending_states', changed_at: '2030-11-01T00:00:00.000Z' }), '2030-11-29T13:00:00.000Z');
  // Unless that run reported it could not refresh the source: then only the last change is known.
  assert.equal(checkedAt({ ...manifest, problems: [{ source: 'usaspending_states' }] }, { source: 'usaspending_states', changed_at: '2030-11-01T00:00:00.000Z' }), '2030-11-01T00:00:00.000Z');
});

test('the award files the site reads say when their figures were downloaded and whether the year’s awards are settled, and the database says the same', async () => {
  const totals = { source: 'usaspending_states', record_date: '2030', request: { scope: 'place_of_performance', geo_layer: 'state', filters: { time_period: PERIOD_2030 } }, rows: STATES.map((code, i) => ({ shape_code: code, display_name: `State ${code}`, aggregated_amount: 1000.5 + i, population: 10, per_capita: 100.05 })) };
  const saved = { ...SAVED, [rawFile('usaspending_states', '2030')]: totals };
  const path = rawFile('usaspending_states', '2030');
  const built = async (downloaded) => {
    const root = await project(saved);
    // The fixture's fiscal year 2030 is over (a September statement). Say when its state totals were downloaded,
    // and that a later run downloaded them again and found them the same.
    const manifest = await manifestOf(root);
    Object.assign(manifest.files.find((f) => f.path === path), { changed_at: downloaded, downloaded_at: downloaded, checked_at: '2031-05-05T22:17:00.000Z' });
    await writeFile(join(root, 'data/raw/manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
    await build(root, quiet);
    const db = new DatabaseSync(join(root, DB_PATH), { readOnly: true });
    const row = { ...db.prepare('SELECT * FROM award_years').get() }, file = { ...db.prepare('SELECT downloaded_at, checked_at FROM raw_files WHERE path = ?').get(path) };
    db.close();
    // (Without the Census Bureau's estimates, which this project does not have saved: see perspective.test.mjs.)
    const { states, request, url, population_estimates, ...head } = JSON.parse(await readFile(join(root, 'data/export/states/2030.json'), 'utf8'));
    return { head, row, file };
  };
  // Downloaded two months after the year ended: over, but not to be shown as final.
  const early = await built('2030-11-29T13:57:47.984Z');
  assert.deepEqual(early.head, { fiscal_year: 2030, complete: true, fiscal_year_end: '2030-09-30', downloaded_at: '2030-11-29T13:57:47.984Z', awards_settled: false, source: 'usaspending_states', raw_path: path });
  assert.deepEqual(early.row, { fiscal_year: 2030, source_id: 'usaspending_states', fiscal_year_end: '2030-09-30', downloaded_at: '2030-11-29T13:57:47.984Z', settled: 0, raw_path: path });
  // The later run that found the figures unchanged moves nothing the site is given: not the date, and not "settled".
  assert.deepEqual(early.file, { downloaded_at: '2030-11-29T13:57:47.984Z', checked_at: '2031-05-05T22:17:00.000Z' });
  // The same file with figures downloaded the following April.
  const late = await built('2031-04-02T09:00:00.000Z');
  assert.deepEqual([late.head.complete, late.head.downloaded_at, late.head.awards_settled, late.row.settled], [true, '2031-04-02T09:00:00.000Z', true, 1]);
});

test('a recipient list downloaded at another time than its file says so in the export and the database', async () => {
  const where = { budget_function: '650', federal_account: 1, object_class: '40' };
  const rows = [...ROWS, { level: 'object_class', budget_function: '650', federal_account: 1, id: '40', code: '40', name: 'Grants', amount: 600 }, { level: 'recipient', ...where, id: 'a', name: 'A', amount: 500 }, { level: 'recipient_summary', ...where, name: 'All recipients', amount: 550, recipient_count: 3, recipients_kept: 1, downloaded_at: '2030-10-02T00:00:00.000Z' }];
  const d = buildDetail(year, explorer(rows), '2030-10-09T00:00:00.000Z');
  assert.equal(d.downloaded_at, '2030-10-09T00:00:00.000Z');
  assert.deepEqual(d.functions['function.social_security'].programs[0].buys[0].recipients, { count: 3, total: 550, largest: [{ name: 'A', amount: 500 }], downloaded_at: '2030-10-02T00:00:00.000Z' });
  // A list that came with the rest of the file carries no date of its own.
  const plain = buildDetail(year, explorer(rows.map(({ downloaded_at, ...r }) => r)), '2030-10-09T00:00:00.000Z');
  assert.deepEqual(plain.functions['function.social_security'].programs[0].buys[0].recipients, { count: 3, total: 550, largest: [{ name: 'A', amount: 500 }] });

  const root = await project({ ...SAVED, [rawFile('usaspending_explorer', '2030')]: { source: 'usaspending_explorer', record_date: '2030', ...explorer(rows) } });
  await build(root, quiet);
  const db = new DatabaseSync(join(root, DB_PATH), { readOnly: true });
  assert.deepEqual(db.prepare('SELECT level, downloaded_at FROM spending_detail WHERE downloaded_at IS NOT NULL').all().map((r) => ({ ...r })), [{ level: 'recipient_summary', downloaded_at: '2030-10-02T00:00:00.000Z' }]);
  db.close();
  const exported = JSON.parse(await readFile(join(root, 'data/export/detail/2030.json'), 'utf8'));
  // The file's own download time comes from the manifest (here: the run's time, as the fixture's manifest records none per file).
  assert.equal(exported.downloaded_at, '2030-10-10T00:00:00.000Z');
  assert.equal(exported.functions['function.social_security'].programs[0].buys[0].recipients.downloaded_at, '2030-10-02T00:00:00.000Z');
});

// --- A Census cell that is not a number is an error, not an "X" ---

test('a Census cell that is neither a number nor "X" stops the build, naming the row and the state', async () => {
  const states = ['United States', ...Array.from({ length: 50 }, (_, i) => `State ${i + 1}`)];
  const row = (line, indent, name, value) => ({ line, indent, name, values: Object.fromEntries(states.map((s) => [s, value])) });
  const table = (cell) => {
    const rows = [row(6, 0, 'Total revenue', '10'), row(8, 1, 'General revenue', '10'), row(50, 0, 'Total expenditure', '7'), row(60, 0, 'Total expenditure', '7'), row(61, 1, 'General expenditure', '7'), ...[66, 67, 68, 69, 70].map((line, i) => row(line, 2, `Function ${i}`, i === 0 ? '3' : '1'))];
    rows[0].values['State 7'] = cell;
    return { source: 'census_state_finances', record_date: '2030', request: { title: 't', last_revised: null, xlsx_sha256: 'x', row_numbers: 'worksheet' }, rows };
  };
  const withTable = (cell) => project({ ...SAVED, [rawFile('census_state_finances', '2030')]: table(cell) });
  await build(await withTable('10'), quiet);
  await build(await withTable('X'), quiet);
  for (const bad of ['213,481,319', '', null, '(X)', '12 a']) {
    await assert.rejects(build(await withTable(bad), quiet), (err) => err.message.includes('worksheet row 6 "Total revenue", column "State 7"') && err.message.includes('neither a number nor the table\'s "X"'), `cell ${JSON.stringify(bad)}`);
  }
});

// GDP, CPI-U and the population: made-up saved files of each, as the downloader saves them (see src/context-fetch.mjs).
const CONTEXT = {
  [rawFile('bea_nipa', '2030-11-25')]: { source: 'bea_nipa', record_date: '2030-11-25', rows: [['2029Q4', '40,000,000'], ['2030Q1', '40,000,001'], ['2030Q2', '40,000,002'], ['2030Q3', '40,000,005']].map(([period, value]) => ({ series: 'A191RC', period, value })) },
  // CPI-U as BLS's API gives it, one file per decade: October 2029 printed "-" (never published), then 401 to 412.
  ...Object.fromEntries(['2020', '2030'].map((decade) => [rawFile('bls_cpi', decade), {
    source: 'bls_cpi', record_date: decade,
    rows: ['2029-10', '2029-11', '2029-12', '2030-01', '2030-02', '2030-03', '2030-04', '2030-05', '2030-06', '2030-07', '2030-08', '2030-09', '2030-10']
      .map((m, i) => ({ year: m.slice(0, 4), period: `M${m.slice(5, 7)}`, value: i === 0 ? '-' : `${400 + i}`, footnotes: i === 0 ? [{ code: 'X', text: 'Data unavailable' }] : [] }))
      .filter((r) => r.year.slice(0, 3) === decade.slice(0, 3)),
  }])),
  [rawFile('census_population', 'v2030')]: { source: 'census_population', record_date: 'v2030', request: { url: 'https://example.test/', title: 'Vintage 2030' }, rows: [{ line: 2, place: 'US', fips: '00', name: 'United States', year: '2030', population: String(STATES.length * 1000) }, ...STATES.map((s, i) => ({ line: i + 3, place: s, fips: '99', name: s, year: '2030', population: '1000' })), { line: 60, place: 'PR', fips: '72', name: 'Puerto Rico', year: '2030', population: '300' }] },
  [rawFile('usaspending_states', '2030')]: { source: 'usaspending_states', record_date: '2030', request: { scope: 'place_of_performance', geo_layer: 'state', filters: { time_period: PERIOD_2030 } }, rows: [...STATES, 'PR', 'GU'].map((code, i) => ({ shape_code: code, display_name: code, aggregated_amount: 1000.5 + i, population: 10, per_capita: 100.05 })) },
};

test('GDP, CPI-U and the population write perspective.json, named in index.json, and each state’s estimate, with every value in the database as published', async () => {
  const root = await project({ ...SAVED, ...CONTEXT });
  const built = await build(root, quiet);
  const index = await exportOf(root, 'index.json');
  assert.equal(index.files.perspective, 'perspective.json');
  assert.deepEqual(['bea_nipa', 'census_population', 'bls_cpi'].map((id) => index.sources[id].role), ['context', 'context', 'context']);
  assert.deepEqual(Object.keys(index.sources).filter((id) => /^fred_/.test(id)), []);
  const p = await exportOf(root, 'perspective.json');
  // The two years the project has: 2029 (its debt only) and 2030 (a statement).
  assert.deepEqual(p.years.map((y) => [y.fiscal_year, y.gdp, y.cpi, y.population]), [[2029, null, null, null], [2030, 40_000_002_000_000, 406, STATES.length * 1000]]);
  assert.deepEqual(p.years[1].cpi_never, ['2029-10']);
  assert.deepEqual(p.base, { fiscal_year: 2030, cpi: 406, months_used: 11, never_published: ['2029-10'] });
  assert.deepEqual([p.sources.gdp.release, p.sources.gdp.raw_path, p.sources.population.map((s) => s.file)], ['2030-11-25', 'data/raw/bea_nipa/2030-11-25.json', ['v2030']]);
  // CPI-U from BLS itself, read across the two decades the year's months are in; republished by no one.
  const { source, url, raw_path, raw_paths, publisher, republished_by } = p.sources.cpi;
  assert.deepEqual({ source, url, raw_path, raw_paths, publisher, republished_by }, { source: 'bls_cpi', url: SOURCES.bls_cpi.url, raw_path: 'data/raw/bls_cpi/2030.json', raw_paths: ['data/raw/bls_cpi/2020.json', 'data/raw/bls_cpi/2030.json'], publisher: 'U.S. Bureau of Labor Statistics', republished_by: null });
  // Each state: the Census Bureau's estimate beside USAspending's 2020 count; Puerto Rico has one, Guam none.
  const states = await exportOf(root, 'states/2030.json');
  assert.deepEqual(states.population_estimates, { file: 'v2030', vintage: 2030, title: 'Vintage 2030', url: 'https://example.test/', raw_path: 'data/raw/census_population/v2030.json', date: '2030-07-01', substitute: false });
  assert.deepEqual(states.states.filter((s) => ['AK', 'PR', 'GU'].includes(s.code)).map((s) => [s.code, s.population, s.population_estimate, s.per_person_estimate]), [['AK', 10, 1000, 1], ['PR', 10, 300, 3.51], ['GU', 10, null, null]]);
  // The checks: one release of GDP, one vintage; the states add up. CPI-U, BLS's own, is checked against no copy of it.
  assert.deepEqual(built.validations.filter((v) => /^(revision\.gdp|external\.bls_cpi|internal\.census_states_sum|revision\.population)\./.test(v.check_id)).map((v) => [v.check_id, v.status]), [['internal.census_states_sum.v2030.2030', 'pass'], ['revision.population.2030', 'skipped'], ['revision.gdp.2029', 'skipped'], ['revision.gdp.2030', 'skipped']]);
  const db = new DatabaseSync(join(root, DB_PATH), { readOnly: true });
  const context = db.prepare('SELECT * FROM fiscal_year_context ORDER BY fiscal_year').all().map((r) => ({ ...r }));
  const series = db.prepare("SELECT source_id, file, series, period, value_text, unit, raw_path FROM series_values WHERE source_id IN ('bea_nipa', 'bls_cpi', 'census_population') ORDER BY rowid").all().map((r) => ({ ...r }));
  const award = { ...db.prepare("SELECT population, population_estimate, population_date, population_file FROM state_awards WHERE state_code = 'AK'").get() };
  db.close();
  assert.deepEqual(context[1], { fiscal_year: 2030, gdp_cents: 4_000_000_200_000_000, gdp_complete: 1, gdp_source: 'bea_nipa', gdp_release: '2030-11-25', cpi_text: '406', cpi_months: 11, cpi_complete: 1, population: STATES.length * 1000, population_date: '2030-07-01', population_file: 'v2030', population_substitute: 0 });
  assert.deepEqual([series.length, series[0], series[4], series.at(-1)], [4 + 13 + STATES.length + 2, { source_id: 'bea_nipa', file: '2030-11-25', series: 'A191RC', period: '2029Q4', value_text: '40,000,000', unit: 'millions', raw_path: 'data/raw/bea_nipa/2030-11-25.json' }, { source_id: 'bls_cpi', file: '2020', series: 'CUUR0000SA0', period: '2029-10', value_text: null, unit: 'index', raw_path: 'data/raw/bls_cpi/2020.json' }, { source_id: 'census_population', file: 'v2030', series: 'PR', period: '2030', value_text: '300', unit: 'persons', raw_path: 'data/raw/census_population/v2030.json' }]);
  assert.deepEqual(award, { population: 10, population_estimate: 1000, population_date: '2030-07-01', population_file: 'v2030' });

  // Without CPI-U there is no perspective.json, and none is named; the states keep their estimates.
  const rest = Object.fromEntries(Object.entries(CONTEXT).filter(([path]) => !path.startsWith('data/raw/bls_cpi/')));
  const without = await project({ ...SAVED, ...rest });
  await build(without, quiet);
  assert.equal((await exportOf(without, 'index.json')).files.perspective, null);
  await assert.rejects(readFile(join(without, 'data/export/perspective.json')));
  assert.equal((await exportOf(without, 'states/2030.json')).states[0].population_estimate, 1000);
});
