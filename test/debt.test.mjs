// The debt, how each year's borrowing was financed, and the trust funds (src/debt.mjs): first on the miniature
// tables in fixture.mjs, then over the saved statements and the built database. Run `npm run build` first; a
// missing database fails this file (see database.mjs).
//
// What is checked over the saved data is a relation between published rows, worked out here from the rows
// themselves, so it holds whatever Treasury publishes next.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { table6Figures, table8Figures, pennySplit, yearEndRow, govAccounts, scheduleDLevels, debtHolders, ownershipValues, interestRates, rateValues, interestExpenseTotals } from '../src/debt.mjs';
import { DATE, table6, table6d, table8, PENNY, OFS2, PENNY_OFS2, ofs2Quarter, RATES, INTEREST_EXPENSE } from './fixture.mjs';
import { ROOT, skip, requireDatabase, exact, cents, unsaved, excused, MANIFEST } from './database.mjs';

requireDatabase();

// --- On the miniature tables ---

test('Table 6: the figures are the year so far, with the same months of last year, and a line code that is not there stops the build', () => {
  const f = table6Figures(table6(), DATE);
  assert.deepEqual(Object.keys(f), ['debt.public_budget', 'financing.deficit', 'financing.direct_loans', 'financing.guaranteed_loans', 'financing.cash_and_other_assets', 'financing.other_liabilities', 'financing.not_applied', 'financing.borrowing_from_public', 'financing.held_by_public', 'financing.intragov', 'financing.total_securities']);
  // Line 16 at the close, and at the start of the year as last year's amount.
  assert.deepEqual([f['debt.public_budget'].value, f['debt.public_budget'].prior, f['debt.public_budget'].field], [2900, 2740, 'close_month_acct_bal_amt']);
  // Several lines added up, each named, and the sum says so.
  assert.deepEqual([f['financing.cash_and_other_assets'].value, f['financing.cash_and_other_assets'].calc, f['financing.cash_and_other_assets'].formula, f['financing.cash_and_other_assets'].rows.map((r) => r[0])], [13, 'sum', 'lines 41 + 42 + 45', ['41', '42', '45']]);
  assert.deepEqual([f['financing.other_liabilities'].value, f['financing.other_liabilities'].formula], [10, 'lines 17 + 18 + 19 + 20']);
  // The bridge closes on line 16: the deficit, plus what was lent and held, minus what was owed, minus what is not this year's.
  const v = (id) => f[id].cents.value;
  assert.equal(v('financing.deficit') + v('financing.direct_loans') + v('financing.guaranteed_loans') + v('financing.cash_and_other_assets') - v('financing.other_liabilities') - v('financing.not_applied'), v('financing.borrowing_from_public'));
  // A blank line counts as nothing in a sum, and a figure whose every line is blank is not made.
  const blank = table6Figures(table6({ 9542: { fytd_net_txn_amt: 'null' }, 9624: { fytd_net_txn_amt: 'null' } }), DATE);
  assert.deepEqual([blank['financing.cash_and_other_assets'].value, blank['financing.cash_and_other_assets'].formula], [12, 'lines 41 + 45']);
  assert.equal(blank['financing.not_applied'], undefined);
  // A line code that is not there.
  assert.throws(() => table6Figures(table6().filter((r) => r.line_code_nbr !== '9555'), DATE), (err) => err.message === 'Monthly Treasury Statement, Table 6, 2030-09-30: no line with line code 9555. Has Treasury changed the layout?');
});

test('Table 8: the four funds and the net budget totals, and a blank field makes no figure', () => {
  const f = table8Figures(table8(), DATE);
  assert.deepEqual(Object.keys(f).filter((id) => id.startsWith('trust.oasi.')), ['trust.oasi.in', 'trust.oasi.out', 'trust.oasi.excess', 'trust.oasi.held_start', 'trust.oasi.held_end']);
  assert.deepEqual(['oasi', 'di', 'hi', 'smi'].map((k) => f[`trust.${k}.out`].value), [600, 30, 50, 70]);
  assert.deepEqual([f['trust.total.in'].value, f['trust.total.out'].value, f['trust.oasi.in'].prior], [805, 1005, null]);
  // A fund that is not one of the four (line 60, with a blank) makes no figure at all.
  assert.ok(!Object.keys(f).some((id) => /\.(fehb|other)\./.test(id)));
  const blank = table8Figures(table8({ 80: { fytd_rcpt_amt: 'null', close_month_acct_bal_amt: 'null' } }), DATE);
  assert.deepEqual([blank['trust.hi.in'], blank['trust.hi.held_end'], blank['trust.hi.out'].value], [undefined, undefined, 50]);
  assert.throws(() => table8Figures(table8().filter((r) => r.line_code_nbr !== '100'), DATE), /Table 8, 2030-09-30: no line with line code 100\. Has Treasury changed the layout\?/);
});

test('the split of the debt: one row of Debt to the Penny, last year’s from the year-end before, and nothing from a blank', () => {
  const f = pennySplit({ src: 'debt_to_penny_fy_end', row: PENNY[1], prior: PENNY[0] });
  assert.deepEqual(['debt.public', 'debt.intragov'].map((id) => [f[id].value, f[id].prior, f[id].date, f[id].src, f[id].rows]), [[3000, 2850, DATE, 'debt_to_penny_fy_end', [[null, null, '3000.00']]], [1000, 950, DATE, 'debt_to_penny_fy_end', [[null, null, '1000.00']]]]);
  // Debt to the Penny has no split before 1997.
  assert.deepEqual(pennySplit({ src: 'debt_to_penny_fy_end', row: { record_date: '1995-09-29', debt_held_public_amt: 'null', intragov_hold_amt: 'null' }, prior: null }), {});
  assert.equal(pennySplit({ src: 'debt_to_penny', row: PENNY[1], prior: null })['debt.public'].prior, null);
});

test('a year-end on a weekend is the Friday before, and a weekday is never another day', () => {
  const rows = [{ record_date: '2023-09-29' }, { record_date: '2024-09-27' }, { record_date: '2018-09-28' }];
  assert.equal(yearEndRow(rows, '2023-09-30').record_date, '2023-09-29'); // a Saturday
  assert.equal(yearEndRow(rows, '2018-09-30').record_date, '2018-09-28'); // a Sunday
  assert.equal(yearEndRow(rows, '2024-09-30'), null); // a Monday: the Friday before is not it
  assert.equal(yearEndRow([{ record_date: '2024-09-30' }], '2024-09-30').record_date, '2024-09-30');
});

test('Schedule D: every row with a closing balance, in published order, each with the name of the row it is filed beneath', () => {
  const g = govAccounts(table6d(), DATE);
  assert.deepEqual([g.total, g.trust_funds, g.federal_funds], [{ value: 1000, text: '1000.00', line: 15 }, { value: 700, text: '700.00', line: 14 }, { value: 300, text: '300.00', line: 5 }]);
  assert.deepEqual(g.rows.map((r) => r.line), [2, 4, 5, 8, 10, 11, 12, 13, 14, 15]);
  const ten = g.rows.find((r) => r.line === 10);
  assert.deepEqual({ ...ten, verify_url: null }, { line: 10, name: 'Treasury Securities', parent_line: 9, parent_name: 'Railroad Retirement Board', level: 3, leaf: true, close: 50, close_text: '50.00', begin: 45, begin_text: '45.00', verify_url: null });
  assert.equal(g.rows.find((r) => r.line === 15).leaf, false);
  assert.equal(g.rows.find((r) => r.line === 15).parent_line, null);
  assert.match(ten.verify_url, /\/mts_table_6d\?filter=record_date:eq:2030-09-30,src_line_nbr:eq:10&fields=record_date,src_line_nbr,classification_desc,begin_year_acct_bal_amt,close_month_acct_bal_amt&page\[size\]=1$/);
  assert.match(g.verify_url, /\/mts_table_6d\?filter=record_date:eq:2030-09-30&fields=.*&page\[size\]=15$/);
  assert.throws(() => govAccounts(table6d().filter((r) => r.line_code_nbr !== '8437'), DATE), /no line with line code 8437/);
  // Its totals against the rows beneath them, a blank counting as nothing.
  assert.deepEqual(scheduleDLevels(table6d()).map((p) => [p.line, p.own === p.parts]), [[4, true], [5, true], [12, true], [13, true], [14, true], [15, true]]);
});

// What an older issue of the Bulletin said about the quarter ending December 2029, before the newer one restated it.
const OWNER_AMOUNTS_OLD = ['3849.0', '1210.0', '2639.0', '305.0', '100.0', '200.0', '150.0', '100.0', '509.0', '255.0', '810.0', '210.0'];

test('Table OFS-2: every quarter as published, read by its quarter across issues, with the private breakdown flagged where it is not published', () => {
  const h = debtHolders(OFS2, PENNY_OFS2);
  assert.deepEqual([h.source, h.unit, h.raw_path], ['ofs2_ownership', 'billions of dollars, one decimal, as published', 'data/raw/ofs2_ownership.json']);
  assert.deepEqual(h.owners.map((o) => o.key), ['total', 'fed_and_accounts', 'privately_held', 'depository_institutions', 'savings_bonds', 'private_pensions', 'state_local_pensions', 'insurance_companies', 'mutual_funds', 'state_local_governments', 'foreign_and_international', 'other_investors']);
  assert.equal(h.owners.find((o) => o.key === 'state_local_pensions').published_as, 'Pension Funds - State And Local Governments');
  // Every quarter, oldest first, whichever issue of the Bulletin it is filed under.
  assert.deepEqual(h.quarters.map((q) => [q.end_of_month, q.issue, q.detail]), [['2029-09-30', '2030-03-31', true], ['2029-12-31', '2030-12-31', true], ['2030-03-31', '2030-12-31', true], ['2030-06-30', '2030-12-31', true], ['2030-09-30', '2030-12-31', false]]);
  const newest = h.quarters.at(-1);
  assert.deepEqual([newest.values.total, newest.text.total, newest.values.savings_bonds, newest.values.mutual_funds, newest.text.mutual_funds], [4000, '4000.0', 95, null, null]);
  assert.equal(h.quarters[2].values.fed_and_accounts, 1250.1);
  assert.match(newest.verify_url, /\/ofs2_estimated_ownership_treasury_securities\?filter=end_of_month:eq:2030-09-30,record_date:eq:2030-12-31&fields=end_of_month,record_date,securities_owner,securities_bil_amt&page\[size\]=12$/);
  // A quarter filed under two issues is read from the newer one, whichever comes first.
  for (const rows of [[...ofs2Quarter('2029-12-31', '2029-12-31', OWNER_AMOUNTS_OLD), ...OFS2], [...OFS2, ...ofs2Quarter('2029-12-31', '2029-12-31', OWNER_AMOUNTS_OLD)]]) {
    const twice = debtHolders(rows, PENNY_OFS2);
    assert.deepEqual([twice.quarters[1].issue, twice.quarters[1].values.total, twice.quarters[1].values.mutual_funds, twice.quarters.length], ['2030-12-31', 3850, 510, 5]);
  }
  // An owner the table did not have before stops the build.
  assert.throws(() => debtHolders([...OFS2, { record_date: '2030-12-31', end_of_month: DATE, securities_owner: 'Central Banks', securities_bil_amt: '1.0' }], PENNY_OFS2), /Table OFS-2, quarter ending 2030-09-30: an owner OpenGov does not know, "Central Banks"\. Add it to OWNERS in src\/debt\.mjs\./);
  // The values stored in the database: every published row, text as published, a blank as null.
  const values = ownershipValues(OFS2);
  assert.equal(values.length, OFS2.length);
  assert.deepEqual(values.filter((v) => v.period === DATE && v.series === 'mutual_funds'), [{ series: 'mutual_funds', period: DATE, text: null }]);
});

test('the Federal Reserve at each fiscal year-end: OFS-2’s Federal Reserve and government accounts minus Debt to the Penny’s intragovernmental holdings of the same day, to the cent, and only where both exist', () => {
  const { fed } = debtHolders(OFS2, PENNY_OFS2);
  // 30 September 2029 was a Sunday: Debt to the Penny's Friday is the day.
  assert.deepEqual(fed.map((f) => [f.end_of_month, f.value, f.unit, f.calc, f.made_of[1].date]), [['2029-09-30', 250000000000, 'dollars', 'difference', '2029-09-28'], ['2030-09-30', 300000000000, 'dollars', 'difference', DATE]]);
  assert.deepEqual(fed[1].made_of.map((m) => [m.name, m.source, m.text, m.unit]), [['Federal Reserve and Government Accounts', 'ofs2_ownership', '1300.0', 'billions'], ['Intragovernmental holdings', 'debt_to_penny_fy_end', '1000000000000.00', 'dollars']]);
  assert.match(fed[1].made_of[0].verify_url, /filter=end_of_month:eq:2030-09-30,record_date:eq:2030-12-31,securities_owner:eq:Federal%20Reserve%20And%20Government%20Accounts&fields=end_of_month,record_date,securities_owner,securities_bil_amt&page\[size\]=1$/);
  assert.match(fed[1].made_of[1].verify_url, /\/debt_to_penny\?filter=record_date:eq:2030-09-30&fields=record_date,intragov_hold_amt&page\[size\]=1$/);
  // Exact: the cents of the difference, not of a rounded product.
  const odd = debtHolders(OFS2, [PENNY_OFS2[0], { ...PENNY_OFS2[1], intragov_hold_amt: '999999999999.99' }]).fed[1];
  assert.equal(odd.cents.value, 30000000000001n);
  // No Debt to the Penny day for a year-end, or none saved at all: no figure for that year.
  assert.deepEqual(debtHolders(OFS2, [PENNY_OFS2[1]]).fed.map((f) => f.end_of_month), [DATE]);
  assert.deepEqual(debtHolders(OFS2, null).fed, []);
});

test('average interest rates: every month, each type of security by its published name, a month without the total stops the build', () => {
  const r = interestRates(RATES);
  assert.deepEqual([r.source, r.raw_path], ['avg_interest_rates', 'data/raw/avg_interest_rates.json']);
  assert.equal(r.note, "Treasury's averages leave out Treasury Inflation-Protected Securities and Floating Rate Notes.");
  assert.deepEqual(r.series.map((s) => [s.key, s.security_type, s.published_as]), [['total', 'Interest-bearing Debt', 'Total Interest-bearing Debt'], ['marketable', 'Marketable', 'Total Marketable'], ['bills', 'Marketable', 'Treasury Bills'], ['notes', 'Marketable', 'Treasury Notes'], ['bonds', 'Marketable', 'Treasury Bonds'], ['tips', 'Marketable', 'Treasury Inflation-Protected Securities (TIPS)'], ['frn', 'Marketable', 'Treasury Floating Rate Notes (FRN)'], ['gas', 'Non-marketable', 'Government Account Series']]);
  assert.deepEqual(r.months.map((m) => m.record_date), ['2030-07-31', '2030-08-31', DATE]);
  const [july, august, september] = r.months;
  // Before one series of inflation-protected securities was published there is none, and no rate is made up from the two.
  assert.deepEqual([july.rates.tips, july.text.tips, july.rates.frn], [null, null, null]);
  // "TotalMarketable" is "Total Marketable".
  assert.deepEqual([august.rates.marketable, august.text.marketable], [3.4, '3.400']);
  assert.deepEqual([september.rates.total, september.text.total, september.rates.frn], [3.363, '3.363', 4.034]);
  // The request asks for the whole month, as many rows as it had.
  assert.match(september.verify_url, /\/avg_interest_rates\?filter=record_date:eq:2030-09-30&fields=record_date,security_type_desc,security_desc,avg_interest_rate_amt&page\[size\]=9$/);
  assert.equal(RATES.filter((x) => x.record_date === DATE).length, 9);
  // A month without the rate on all interest-bearing debt, or with it blank, stops the build.
  assert.throws(() => interestRates(RATES.filter((x) => !(x.record_date === '2030-08-31' && x.security_desc === 'Total Interest-bearing Debt'))), /Average Interest Rates on U\.S\. Treasury Securities, 2030-08-31: no average rate for all interest-bearing debt/);
  assert.throws(() => interestRates(RATES.map((x) => (x.record_date === DATE && x.security_type_desc === 'Interest-bearing Debt' ? { ...x, avg_interest_rate_amt: 'null' } : x))), /2030-09-30: no average rate/);
  // Two rows that are the same type of security in one month are not chosen between.
  assert.throws(() => interestRates([...RATES, { ...RATES[0], security_desc: 'TREASURY BILLS', src_line_nbr: '99' }]), /2030-07-31: two rows for Treasury bills/);
  // The values stored in the database: every row of a type followed, and no other.
  assert.equal(rateValues(RATES).length, RATES.length - 3 - 2);
});

test('Interest Expense: the year so far added up by category, with the restoration of interest apart', () => {
  assert.deepEqual(interestExpenseTotals(INTEREST_EXPENSE), { public: 44000n, gas: 18800n, restoration: 500n });
  // A category is matched without regard to case; a blank amount counts as nothing.
  assert.deepEqual(interestExpenseTotals(INTEREST_EXPENSE.map((r, i) => ({ ...r, expense_catg_desc: r.expense_catg_desc.toLowerCase(), fytd_expense_amt: i === 0 ? 'null' : r.fytd_expense_amt }))), { public: 14000n, gas: 18800n, restoration: 500n });
});

// --- Over the saved statements and the built database ---

const savedRows = (path) => JSON.parse(readFileSync(join(ROOT, path), 'utf8')).rows;
const STATEMENTS = () => (skip ? [] : exact('SELECT fiscal_year, record_date, complete FROM fiscal_years WHERE has_statement = 1 ORDER BY 1').map((y) => ({ fy: Number(y.fiscal_year), date: y.record_date, complete: Boolean(Number(y.complete)) })));
// The statements whose table is saved. A statement without it is one whose table the last download reported it could
// not get, with no copy to stand in (see `unsaved` in database.mjs); any other gap fails here.
const WITH = (table) => STATEMENTS().filter(({ date }) => {
  const path = `data/raw/${table}/${date}.json`;
  if (unsaved(path)) return false;
  assert.ok(MANIFEST.files.some((f) => f.path === path), `${path} is neither saved nor reported as not downloaded`);
  return true;
});
const amount = (row, field) => (row[field] === null || row[field] === 'null' ? null : cents(row[field]));
const byCode = (rows) => new Map(rows.map((r) => [String(r.line_code_nbr), r]));
// Table 6's sums, by line code, written out here from the published statement: each total and its parts with their signs.
const SUMS = [
  ['9661', [['9563', 1], ['9624', 1]]],
  ['9563', [['9361', 1], ['9562', -1]]],
  ['9361', [['9310', 1], ['9320', 1], ['9347', 1], ['9350', 1], ['9360', 1]]],
  ['9562', [['9519', 1], ['9542', 1], ['9550', 1], ['9555', 1], ['9561', 1]]],
  ['9519', [['9503', 1], ['9507', 1], ['9516', 1], ['9517', 1], ['9518', 1]]],
  ['9310', [['9103', 1], ['9240', -1]]],
  ['9036', [['9034', 1], ['9035', 1]]],
];

test('every saved Table 6 adds up to its own totals exactly, for the year so far, or is a known discrepancy with those two amounts', { skip }, () => {
  // (The closing balances need not: in September 2025 line 49 closes at 27,530,019,087,620.60 and lines 47 and 48 at
  // a cent less between them. The checks, like this test, are on the year so far, which the bridge is made of.)
  // A sum that does not hold must be a known discrepancy that names exactly these two amounts (see validation/known-discrepancies.json).
  const known = new Map(exact("SELECT fiscal_year, ours_cents, theirs_cents FROM validations WHERE check_id LIKE 'internal.mts6.%' AND status = 'known'").map((v) => [`${v.fiscal_year}|${v.ours_cents}|${v.theirs_cents}`, v]));
  const off = [];
  let compared = 0, recorded = 0;
  for (const { fy, date } of WITH('mts_table_6')) {
    const rows = byCode(savedRows(`data/raw/mts_table_6/${date}.json`));
    for (const [total, parts] of SUMS) {
      const own = amount(rows.get(total), 'fytd_net_txn_amt');
      assert.notEqual(own, null, `${date} line code ${total} has no amount`);
      const sum = parts.reduce((t, [code, sign]) => t + BigInt(sign) * (amount(rows.get(code), 'fytd_net_txn_amt') ?? 0n), 0n);
      compared++;
      if (sum === own) continue;
      if (known.has(`${fy}|${sum}|${own}`)) recorded++;
      else off.push(`${date} line code ${total}: ${own}, the lines add up to ${sum}`);
    }
  }
  assert.deepEqual(off, []);
  assert.equal(compared, WITH('mts_table_6').length * SUMS.length);
  // And the validation run on the same statements agrees: every other sum passed, in every year whose Table 6 is saved.
  assert.equal(recorded, known.size);
  assert.deepEqual(exact("SELECT fiscal_year, check_id, detail FROM validations WHERE check_id LIKE 'internal.mts6.%' AND status NOT IN ('pass', 'known')").filter((v) => !excused(v)), []);
  assert.equal(exact("SELECT COUNT(*) AS n FROM validations WHERE check_id LIKE 'internal.mts6.%'")[0].n, BigInt(STATEMENTS().length * SUMS.length));
});

test('in every year the bridge closes on line 16 to the cent, or misses it by exactly what Table 6’s line 49 misses its own lines by, a known discrepancy', { skip }, () => {
  // Line 16 = 49 + 41 + 42 + 43 + 44 + 45 - 17 - 18 - 19 - 20 - 48 follows from Table 6's own sums when line 49 is lines 47 + 48.
  // When it is not (the September 2021 statement), the bridge is off by that difference, which the check internal.mts6.49
  // records with both amounts, so the site can give it in dollars. In the column for the year before it must close exactly.
  const f = new Map(exact("SELECT fiscal_year, id, value_cents, prior_cents FROM figures WHERE id LIKE 'financing.%'").map((r) => [`${r.fiscal_year}|${r.id}`, r]));
  const missed = new Map(exact("SELECT fiscal_year, status, diff_cents FROM validations WHERE check_id = 'internal.mts6.49'").map((v) => [Number(v.fiscal_year), v]));
  const off = [];
  let open = 0;
  for (const { fy } of WITH('mts_table_6')) {
    for (const col of ['value_cents', 'prior_cents']) {
      const v = (id) => f.get(`${fy}|financing.${id}`)?.[col];
      const parts = ['deficit', 'direct_loans', 'guaranteed_loans', 'cash_and_other_assets', 'other_liabilities', 'not_applied', 'borrowing_from_public'].map(v);
      if (col === 'value_cents') assert.ok(parts.every((p) => p !== undefined && p !== null), `FY${fy}: a step of the bridge is missing`);
      else if (parts.some((p) => p === undefined || p === null)) continue;
      const [deficit, direct, guaranteed, cash, liabilities, notApplied, borrowing] = parts;
      const short = borrowing - (deficit + direct + guaranteed + cash - liabilities - notApplied);
      const m = missed.get(fy);
      const expected = col === 'value_cents' && m.status === 'known' ? m.diff_cents : 0n;
      if (col === 'value_cents') assert.ok(['pass', 'known'].includes(m.status), `FY${fy} internal.mts6.49 is ${m.status}`);
      if (short !== expected) off.push(`FY${fy} ${col}: the bridge misses line 16 by ${short}, expected ${expected}`);
      if (short !== 0n) open++;
    }
  }
  assert.deepEqual(off, []);
  // Each year that does not close is one a person has recorded in known-discrepancies.json.
  assert.equal(open, [...missed.values()].filter((m) => m.status === 'known').length);
});

test('in every year the debt’s two parts add up to Debt to the Penny’s total of the same day, and are that day’s published amounts', { skip }, () => {
  const figs = exact("SELECT f.fiscal_year, f.id, f.value_cents, f.source_id, f.record_date, f.field, r.amount FROM figures f JOIN figure_rows r ON r.fiscal_year = f.fiscal_year AND r.figure_id = f.id WHERE f.id IN ('debt.public', 'debt.intragov')");
  const penny = new Map([...savedRows('data/raw/debt_to_penny_fy_end.json'), ...savedRows('data/raw/debt_to_penny.json')].map((r) => [r.record_date, r]));
  for (const { fy, complete } of STATEMENTS()) {
    const [pub, gov] = ['debt.public', 'debt.intragov'].map((id) => figs.find((f) => Number(f.fiscal_year) === fy && f.id === id));
    assert.ok(pub && gov, `FY${fy}: no split of the debt`);
    assert.equal(pub.record_date, gov.record_date);
    assert.equal(pub.source_id, complete ? 'debt_to_penny_fy_end' : 'debt_to_penny', `FY${fy}`);
    const row = penny.get(pub.record_date);
    assert.equal(pub.value_cents + gov.value_cents, cents(row.tot_pub_debt_out_amt), `FY${fy}`);
    for (const f of [pub, gov]) assert.deepEqual([f.amount, f.value_cents], [row[f.field], cents(row[f.field])], `FY${fy} ${f.id}`);
  }
});

test('in every year each fund shown took in minus paid out what Table 8 says, and a blank field made no figure', { skip }, () => {
  const figs = new Map(exact("SELECT fiscal_year, id, value_cents FROM figures WHERE id LIKE 'trust.%'").map((r) => [`${r.fiscal_year}|${r.id}`, r.value_cents]));
  const FUNDS = { oasi: '90', di: '50', hi: '80', smi: '100' };
  const FIELDS = { in: 'fytd_rcpt_amt', out: 'fytd_outly_amt', excess: 'fytd_excess_amt', held_start: 'begin_year_acct_bal_amt', held_end: 'close_month_acct_bal_amt' };
  let funds = 0;
  for (const { fy, date } of WITH('mts_table_8')) {
    const rows = byCode(savedRows(`data/raw/mts_table_8/${date}.json`));
    for (const [key, code] of Object.entries(FUNDS)) {
      for (const [part, field] of Object.entries(FIELDS)) {
        // A figure exactly where the published field has an amount, and that amount.
        assert.equal(figs.get(`${fy}|trust.${key}.${part}`) ?? null, amount(rows.get(code), field), `FY${fy} trust.${key}.${part}`);
      }
      const [i, o, e] = ['in', 'out', 'excess'].map((p) => figs.get(`${fy}|trust.${key}.${p}`));
      if (i === undefined || o === undefined || e === undefined) continue;
      assert.equal(i - o, e, `FY${fy} ${key}`);
      funds++;
    }
  }
  assert.ok(funds > 0);
});

test('the words given with Table 6’s deficit and with a fund’s money in are true in every year', { skip }, () => {
  // In some years Table 6's deficit differs from the headline's (a known discrepancy), so its words do not say the two
  // are the same: they name the check that compares them, which is recorded for every year that has the figure.
  const deficit = exact("SELECT f.fiscal_year, f.description, v.status FROM figures f LEFT JOIN validations v ON v.fiscal_year = f.fiscal_year AND v.check_id = 'cross_table.mts6.deficit' WHERE f.id = 'financing.deficit'");
  assert.ok(deficit.length > 0);
  for (const d of deficit) {
    assert.ok(d.status !== null, `FY${d.fiscal_year}: no check cross_table.mts6.deficit`);
    assert.match(d.description, /check cross_table\.mts6\.deficit, which records any difference/, `FY${d.fiscal_year}`);
    if (d.status !== 'pass') assert.doesNotMatch(d.description, /same amount/i, `FY${d.fiscal_year}`);
  }
  // What a fund receives differs from fund to fund (Medicare's doctors and drugs fund takes premiums, and payments from
  // the states), so the words for its money in give examples, not a list that would leave some out.
  const words = exact("SELECT DISTINCT description FROM figures WHERE id GLOB 'trust.*.in' AND id != 'trust.total.in'");
  assert.ok(words.length > 0);
  for (const w of words) assert.match(w.description, /^Everything the fund received, such as /);
});

// --- Who holds the debt, the average interest rate, and Interest Expense, over the saved files and the export ---

const manifest = () => JSON.parse(readFileSync(join(ROOT, 'data/raw/manifest.json'), 'utf8'));
const exported = (path) => JSON.parse(readFileSync(join(ROOT, 'data/export', path), 'utf8'));
const listedFile = (path) => manifest().files.some((f) => f.path === path);
const bare = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, '');
const blank = (text) => text === null || text === 'null';
/** The last day of the month after the one `date` ends; `step` months on. */
const monthEnd = (date, step = 1) => { const [y, m] = date.split('-').map(Number); return new Date(Date.UTC(y, m + step - 1 + 1, 0)).toISOString().slice(0, 10); };
// The names each series is published under, written out here from Treasury's tables, apart from src/debt.mjs.
const RATE_NAMES = { total: 'Total Interest-bearing Debt', marketable: 'Total Marketable', bills: 'Treasury Bills', notes: 'Treasury Notes', bonds: 'Treasury Bonds', tips: 'Treasury Inflation-Protected Securities (TIPS)', frn: 'Treasury Floating Rate Notes (FRN)', gas: 'Government Account Series' };
const OWNER_NAMES = { total: 'Total Public Debt', fed_and_accounts: 'Federal Reserve And Government Accounts', privately_held: 'Total Privately Held', depository_institutions: 'Depository Institutions', savings_bonds: 'U.S. Savings Bonds', private_pensions: 'Pension Funds - Private', state_local_pensions: 'Pension Funds - State And Local Governments', insurance_companies: 'Insurance Companies', mutual_funds: 'Mutual Funds', state_local_governments: 'State And Local Governments', foreign_and_international: 'Foreign And International', other_investors: 'Other Investors' };
const PRIVATE = Object.keys(OWNER_NAMES).slice(3);

test('interest-rates.json has every month from the first saved to the newest, each with the rate on all interest-bearing debt, every rate as published', { skip }, () => {
  const path = 'data/raw/avg_interest_rates.json';
  const index = exported('index.json');
  if (!listedFile(path)) return assert.equal(index.files.interest_rates, null, 'no rates are saved, so no file is named');
  const raw = savedRows(path), file = exported(index.files.interest_rates);
  const dates = [...new Set(raw.map((r) => r.record_date))].sort();
  assert.deepEqual(file.months.map((m) => m.record_date), dates);
  // One after another, with no month missing.
  file.months.slice(1).forEach((m, i) => assert.equal(m.record_date, monthEnd(file.months[i].record_date), `after ${file.months[i].record_date}`));
  const byMonth = Map.groupBy(raw, (r) => r.record_date);
  let compared = 0;
  for (const m of file.months) {
    assert.equal(typeof m.rates.total, 'number', `${m.record_date}: no total`);
    for (const [key, name] of Object.entries(RATE_NAMES)) {
      const rows = byMonth.get(m.record_date).filter((r) => bare(r.security_desc) === bare(name));
      assert.ok(rows.length <= 1, `${m.record_date} ${key}`);
      const text = rows[0] && !blank(rows[0].avg_interest_rate_amt) ? rows[0].avg_interest_rate_amt : null;
      assert.deepEqual([m.text[key], m.rates[key]], [text, text === null ? null : Number(text)], `${m.record_date} ${key}`);
      if (text !== null) compared++;
    }
    assert.equal(new URL(m.verify_url).searchParams.get('page[size]'), String(byMonth.get(m.record_date).length), m.record_date);
  }
  assert.ok(compared > file.months.length * 5);
});

test('debt-holders.json has every quarter saved, from the first, flags exactly the quarters whose private owners are not all published, and gives the Federal Reserve at every year-end with a Debt to the Penny day', { skip }, () => {
  const path = 'data/raw/ofs2_ownership.json';
  const index = exported('index.json');
  if (!listedFile(path)) return assert.equal(index.files.debt_holders, null, 'Table OFS-2 is not saved, so no file is named');
  const raw = savedRows(path), file = exported(index.files.debt_holders);
  const quarters = Map.groupBy(raw, (r) => r.end_of_month);
  const ends = [...quarters.keys()].sort();
  assert.deepEqual(file.quarters.map((q) => q.end_of_month), ends);
  file.quarters.slice(1).forEach((q, i) => assert.equal(q.end_of_month, monthEnd(file.quarters[i].end_of_month, 3), `after ${file.quarters[i].end_of_month}`));
  const amountOf = (rows, name) => { const r = rows.find((x) => bare(x.securities_owner) === bare(name)); return r && !blank(r.securities_bil_amt) ? r.securities_bil_amt : null; };
  let partial = 0;
  for (const q of file.quarters) {
    const rows = quarters.get(q.end_of_month);
    // Each quarter is filed under one issue of the Bulletin, the one named.
    assert.deepEqual([...new Set(rows.map((r) => r.record_date))], [q.issue], q.end_of_month);
    for (const [key, name] of Object.entries(OWNER_NAMES)) assert.deepEqual([q.text[key], q.values[key]], [amountOf(rows, name), amountOf(rows, name) === null ? null : Number(amountOf(rows, name))], `${q.end_of_month} ${key}`);
    assert.equal(q.detail, PRIVATE.every((key) => amountOf(rows, OWNER_NAMES[key]) !== null), q.end_of_month);
    if (!q.detail) partial++;
  }
  // The Federal Reserve: every September quarter with a Debt to the Penny day (that day, or the Friday before a weekend), and no other.
  const penny = new Map(savedRows('data/raw/debt_to_penny_fy_end.json').map((r) => [r.record_date, r]));
  const dayOf = (date) => { const d = new Date(`${date}T00:00:00Z`), back = [2, 0, 0, 0, 0, 0, 1][d.getUTCDay()]; return penny.get(date) ?? (back ? penny.get(new Date(d - back * 86_400_000).toISOString().slice(0, 10)) : undefined); };
  const expected = ends.filter((e) => e.endsWith('-09-30') && dayOf(e) && amountOf(quarters.get(e), OWNER_NAMES.fed_and_accounts) !== null);
  assert.deepEqual(file.fed.map((f) => f.end_of_month), expected);
  assert.ok(expected.length >= 10);
  for (const f of file.fed) {
    const day = dayOf(f.end_of_month), both = amountOf(quarters.get(f.end_of_month), OWNER_NAMES.fed_and_accounts);
    // Billions to one decimal as cents: the digits, moved; Debt to the Penny's text as cents. The difference, exactly.
    const [whole, tenth] = both.split('.');
    const difference = BigInt(whole) * 100_000_000_000n + BigInt(tenth) * 10_000_000_000n - cents(day.intragov_hold_amt);
    assert.equal(f.value, Number(difference) / 100, f.end_of_month);
    assert.deepEqual(f.made_of.map((m) => m.text), [both, day.intragov_hold_amt], f.end_of_month);
    assert.equal(f.made_of[1].date, day.record_date);
  }
  assert.ok(partial <= 1, 'more than the newest quarter lacks its private owners');
});

test('Interest Expense equals Table 5 in every statement year, for public issues and, with its restoration of interest, for the securities government accounts hold, or is a known discrepancy with those two amounts', { skip }, () => {
  const known = new Map(exact("SELECT fiscal_year, check_id, ours_cents, theirs_cents FROM validations WHERE check_id LIKE 'cross_dataset.interest_expense.%' AND status = 'known'").map((v) => [`${v.fiscal_year}|${v.check_id}`, v]));
  let compared = 0, recorded = 0;
  const off = [];
  for (const { fy, date } of WITH('interest_expense')) {
    const path = `data/raw/interest_expense/${date}.json`;
    const ie = savedRows(path), t5 = savedRows(`data/raw/mts_table_5/${date}.json`);
    const sum = (match) => ie.filter(match).reduce((t, r) => t + cents(r.fytd_expense_amt), 0n);
    const line = (name) => cents(t5.find((r) => r.classification_desc === name).current_fytd_net_outly_amt);
    const gas = (r) => /govt account series/i.test(r.expense_catg_desc);
    for (const [check, ours, theirs] of [
      ['cross_dataset.interest_expense.public', sum((r) => /public issues/i.test(r.expense_catg_desc)), line('Public Issues (Accrual Basis)')],
      ['cross_dataset.interest_expense.gas', sum(gas), line('Special Issues (Cash Basis)') + sum((r) => gas(r) && r.expense_type_desc === 'Restoration of Interest')],
    ]) {
      compared++;
      const k = known.get(`${fy}|${check}`);
      if (ours === theirs) assert.ok(!k, `FY${fy} ${check} agrees, and is recorded as known`);
      else if (k && k.ours_cents === ours && k.theirs_cents === theirs) recorded++;
      else off.push(`FY${fy} ${check}: ${ours} against ${theirs}`);
    }
  }
  assert.deepEqual(off, []);
  assert.equal(recorded, known.size);
  // The validation run on the same files agrees, and every statement year was compared.
  assert.equal(exact("SELECT COUNT(*) AS n FROM validations WHERE check_id LIKE 'cross_dataset.interest_expense.%' AND status IN ('pass', 'known')")[0].n, BigInt(compared));
  assert.equal(compared, WITH('interest_expense').length * 2);
});
