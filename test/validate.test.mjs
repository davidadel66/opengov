import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validate, parseTable1, latestRestatement, summarize, skippedReasons, missingStates, stateDetailGaps, purposesWithoutPrograms, lostEntries, ENTRY, TOLERANCE, contextChecks, ombChecks, cboChecks, expandKnown, fedChecks } from '../src/validate.mjs';
import { SERIES } from '../src/projections.mjs';
import { readTables } from '../src/history.mjs';
import { ombEdition, EDITION, ENTITY, units } from './omb-fixture.mjs';
import { STATES, STATE_FIPS, SOURCES, withCents } from '../src/sources.mjs';
import { year, nextYear, DATE, table6, table6d, table8, PENNY, OFS2, PENNY_OFS2, RATES, INTEREST_EXPENSE } from './fixture.mjs';
import { table6Figures, table8Figures, pennySplit, INTEREST_T5 } from '../src/debt.mjs';
import { PAGES, ELECTIONS } from './terms-fixture.mjs';

// The miniature year from fixture.mjs: fiscal year 2030, receipts 805, outlays 1005, balance -200.
let line = 0;
const t1row = (desc, rcpt = 'null', outly = 'null', dfct = 'null') => ({
  classification_desc: desc, src_line_nbr: String(++line),
  current_month_gross_rcpt_amt: rcpt, current_month_gross_outly_amt: outly, current_month_dfct_sur_amt: dfct,
});
const MONTH_NAMES = ['October', 'November', 'December', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September'];
// Each fiscal year lists its months, which add up to its Year-to-Date row: October has the whole amount, the others 0.00.
// The second year is the statement's own, with `monthsB` months (12 in a September statement, 1 in an October one).
const months = (n, amounts) => MONTH_NAMES.slice(0, n).map((m, i) => t1row(m, ...(i ? ['0.00', '0.00', '0.00'] : amounts)));
const table1 = (fyA, a, fyB, b, monthsB = 12) => [t1row(`FY ${fyA}`), ...months(12, a), t1row('Year-to-Date', ...a), t1row(`FY ${fyB}`), ...months(monthsB, b), t1row('Year-to-Date', ...b)];

const SAME = table1(2029, ['700.00', '900.00', '200.00'], 2030, ['805.00', '1005.00', '200.00']);
const LATER_UNCHANGED = table1(2030, ['805.00', '1005.00', '200.00'], 2031, ['50.00', '60.00', '10.00'], 1);
const LATER_REVISED = table1(2030, ['805.00', '1015.00', '210.00'], 2031, ['50.00', '60.00', '10.00'], 1);
// The September statement of the next year: fiscal year 2030 again, then 2031 (the fixture's amounts).
const NEXT_SEPTEMBER = table1(2030, ['805.00', '1005.00', '200.00'], 2031, ['805.00', '1005.00', '200.00']);

const by = (results, id, fy) => results.find((r) => r.check_id === id && (fy === undefined || r.fiscal_year === fy));

test('Table 1 is read per fiscal year, with a deficit turned negative', () => {
  const t = parseTable1(SAME);
  assert.deepEqual([...t.keys()], [2029, 2030]);
  assert.equal(t.get(2030).receipts, 805);
  assert.equal(t.get(2030).outlays, 1005);
  assert.equal(t.get(2030).balance, -200);
});

test('consistent data passes every kind of check', () => {
  // Fiscal year 2030 and the September statement of 2031, which repeats 2030's totals in its prior-year column.
  const r = validate({ years: [year, nextYear()], table1: new Map([['2030-09-30', SAME], ['2031-09-30', NEXT_SEPTEMBER]]) });
  const mine = r.filter((x) => x.fiscal_year === 2030);
  assert.deepEqual(summarize(mine), { pass: mine.length, fail: 0, revised: 0, known: 0, skipped: 0 });
  for (const kind of ['internal', 'cross_table', 'revision']) assert.ok(mine.some((x) => x.kind === kind), kind);
  for (const id of ['internal.8', 'internal.13', 'latest.consistent', 'latest.receipts', 'latest.outlays', 'latest.balance']) assert.equal(by(mine, id).status, 'pass', id);
  assert.equal(summarize(r).fail, 0);
});

test('a total that disagrees with Table 1 of the same statement fails', () => {
  const wrong = table1(2029, ['1', '1', '0'], 2030, ['805.00', '1105.00', '300.00']);
  const r = validate({ years: [year], table1: new Map([['2030-09-30', wrong]]) });
  assert.equal(by(r, 'cross_table.receipts').status, 'pass');
  assert.equal(by(r, 'cross_table.outlays').status, 'fail');
  assert.equal(by(r, 'cross_table.outlays').diff, -100);
});

test('a later change by Treasury is recorded as revised, not as a failure', () => {
  const r = validate({ years: [year], table1: new Map([['2030-09-30', SAME], ['2030-10-31', LATER_REVISED]]) });
  assert.equal(by(r, 'revision.receipts').status, 'pass');
  const out = by(r, 'revision.outlays');
  assert.equal(out.status, 'revised');
  assert.equal(out.theirs, 1015);
  assert.match(out.detail, /2030-10-31/);
  assert.equal(summarize(r).fail, 0);
});

test('a change too large to be a revision fails', () => {
  // The limit is 1% of the year's total spending: 10.05 here. A change of 10.00 is a revision; 10.06 is not.
  assert.equal(TOLERANCE.revision_share, 0.01);
  const later = (outlays, deficit) => new Map([['2030-09-30', SAME], ['2030-10-31', table1(2030, ['805.00', outlays, deficit], 2031, ['50.00', '60.00', '10.00'], 1)]]);
  assert.equal(by(validate({ years: [year], table1: later('1015.05', '210.05') }), 'revision.outlays').status, 'revised');
  const r = validate({ years: [year], table1: later('1015.06', '210.06') });
  assert.equal(by(r, 'revision.outlays').status, 'fail');
  assert.match(by(r, 'revision.outlays').detail, /more than 1% of the year's total spending \(10\.05\)/);
  assert.equal(by(r, 'revision.balance').status, 'fail');
  assert.equal(by(r, 'revision.receipts').status, 'pass');
  // Receipts cut in half in a later statement, as a damaged file might have them.
  const halved = validate({ years: [year], table1: new Map([['2030-09-30', SAME], ['2030-10-31', table1(2030, ['402.50', '1005.00', '200.00'], 2031, ['50.00', '60.00', '10.00'], 1)]]) });
  assert.equal(by(halved, 'revision.receipts').status, 'fail');
  // ... which also no longer agrees with itself: 402.50 - 1005.00 is not -200.00.
  assert.equal(by(halved, 'latest.consistent').status, 'fail');
  assert.equal(by(halved, 'latest.consistent').diff, -402.5);
});

test('the revised totals are checked against the prior-year column of the same later statement', () => {
  const tables = new Map([['2030-09-30', SAME], ['2031-09-30', NEXT_SEPTEMBER]]);
  // Table 9 of the 2031 statement says 2030's spending was 1004.00; its Table 1 says 1005.00.
  const r = validate({ years: [year, nextYear({ OT: { prior_fytd_rcpt_outly_amt: '1004.00' } })], table1: tables });
  const out = by(r, 'latest.outlays', 2030);
  assert.equal(out.status, 'fail');
  assert.deepEqual(out.cents, { ours: 100500n, theirs: 100400n, diff: 100n });
  assert.match(out.compared_with, /dated 2031-09-30, Table 9, prior-year column/);
  assert.equal(by(r, 'latest.receipts', 2030).status, 'pass');
  assert.match(by(r, 'latest.balance', 2030).compared_with, /Table 5/);
  // The same damage shows inside the 2031 statement too: last year's purposes no longer add up to last year's total.
  assert.equal(by(r, 'internal.10', 2031).status, 'fail');
});

test('with no later statement, or only a part-year one, the checks that need it are recorded as not run', () => {
  const none = validate({ years: [year], table1: new Map([['2030-09-30', SAME]]) });
  assert.equal(by(none, 'revision.outlays').status, 'skipped');
  assert.equal(by(none, 'latest.consistent').status, 'skipped');
  assert.match(by(none, 'latest.outlays').detail, /No later statement/);
  // A later statement is saved, but its Table 1 could not be downloaded. That is the reason given, for all
  // seven checks that need it: not that no later statement has been published.
  const unread = validate({ years: [year, nextYear()], table1: new Map([['2030-09-30', SAME]]) }).filter((x) => x.fiscal_year === 2030 && /^(revision|latest)\.(receipts|outlays|balance|consistent)$/.test(x.check_id));
  assert.deepEqual(unread.map((x) => [x.status, x.detail]), Array.from({ length: 7 }, () => ['skipped', 'Table 1 of the later statement, dated 2031-09-30, was not downloaded.']));
  assert.deepEqual(none.filter((x) => /^(revision|latest)\.(receipts|outlays|balance|consistent)$/.test(x.check_id)).map((x) => x.detail), Array.from({ length: 7 }, () => 'No later statement covering this year has been published yet.'));
  // An October statement: its prior-year column is one month of this year, so it cannot confirm the full year.
  const october = validate({ years: [year], table1: new Map([['2030-09-30', SAME], ['2030-10-31', LATER_UNCHANGED]]) });
  assert.equal(by(october, 'revision.outlays').status, 'pass');
  assert.equal(by(october, 'latest.consistent').status, 'pass');
  assert.equal(by(october, 'latest.outlays').status, 'skipped');
  assert.equal(by(october, 'latest.outlays').ours, 1005);
  // Here only Table 1 of that October statement is at hand (as when a newer month has taken the place of
  // its other tables, and the newer month's Table 1 could not be downloaded): the reason says so.
  assert.equal(by(october, 'latest.outlays').detail, 'Only Table 1 of the statement dated 2030-10-31 is saved, so it has no prior-year column to compare with here.');
});

// --- Each part of a finished year against the next September statement's prior-year column ---

const parts = (next) => validate({ years: next ? [year, next] : [year] }).filter((r) => r.fiscal_year === 2030 && r.check_id.startsWith('revision.part.'));

test('every type of receipt, purpose, and agency of a finished year is held to the next September statement, and passes when it is unchanged', () => {
  const r = parts(nextYear());
  // One check per part, in the order the year lists them: receipts, purposes, agencies. Totals are checked elsewhere.
  assert.deepEqual(r.map((x) => x.check_id), [...year.receipts, ...year.functions, ...year.agencies.map((a) => a.id)].map((id) => `revision.part.${id}`));
  assert.ok(r.length >= 9);
  assert.ok(r.every((x) => x.kind === 'revision' && x.status === 'pass' && x.tolerance === 0 && x.diff === 0), JSON.stringify(r.find((x) => x.status !== 'pass')));
  assert.match(by(r, 'revision.part.function.national_defense').compared_with, /^Monthly Treasury Statement dated 2031-09-30, Table 9, prior-year column$/);
  assert.match(by(r, 'revision.part.agency.agency_two').compared_with, /, Table 5, prior-year column$/);
  // A receipt added up from its lines is compared with the lines added up the same way.
  assert.equal(by(r, 'revision.part.receipts.social_insurance_and_retirement_receipts').theirs, 299.9);
});

test('a part Treasury has restated is revised up to 1% of the year’s spending, and fails above it', () => {
  // The year's spending is 1005.00, so the limit is 10.05. National Defense was 400.00 in its own September statement.
  assert.equal(TOLERANCE.revision_share, 0.01);
  const defense = (prior) => by(parts(nextYear({ O2: { prior_fytd_rcpt_outly_amt: prior } })), 'revision.part.function.national_defense');
  for (const prior of ['410.05', '389.95']) {
    const r = defense(prior);
    assert.equal(r.status, 'revised', prior);
    assert.equal(r.theirs, Number(prior));
    assert.match(r.detail, new RegExp(`^Treasury's statement dated 2031-09-30 gives this year's amount as ${prior.replace('.', '\\.')}, a change of -?10\\.05 from the September statement used here\\.`));
  }
  for (const prior of ['410.06', '389.94']) {
    const r = defense(prior);
    assert.equal(r.status, 'fail', prior);
    assert.match(r.detail, /more than 1% of the year's total spending \(10\.05\), so it is not accepted as a restatement/);
  }
  // One line beneath a receipt that is added up from its lines, and an agency's "Total--" row.
  const restated = parts(nextYear({ R2b: { prior_fytd_rcpt_outly_amt: '100.70' }, At: { prior_fytd_net_outly_amt: '606.00' } }));
  assert.deepEqual(['revision.part.receipts.social_insurance_and_retirement_receipts', 'revision.part.agency.department_of_examples'].map((id) => [by(restated, id).status, by(restated, id).cents.diff]), [['revised', -100n], ['revised', -100n]]);
  assert.deepEqual(restated.filter((x) => x.status !== 'pass').length, 2);
});

test('a part with nothing later to compare with is recorded as not run, with the reason', () => {
  // No later statement at all, or only part of the next year: nothing restates this whole year yet.
  const inProgress = { ...nextYear(), months: 1, complete: false };
  for (const r of [parts(null), parts(inProgress)]) {
    assert.ok(r.length >= 9);
    assert.deepEqual([...new Set(r.map((x) => [x.status, x.detail].join(' | ')))], ['skipped | The September 2031 statement, whose prior-year column restates this whole year, has not been published yet.']);
    assert.ok(r.every((x) => x.ours !== null && x.theirs === null));
  }
  // The next statement has no purpose of that name, or leaves its prior-year amount blank.
  const renamed = by(parts(nextYear({ O3: { classification_desc: 'Energy Programs' } })), 'revision.part.function.energy');
  assert.deepEqual([renamed.status, renamed.detail], ['skipped', 'The September 2031 statement has no purpose of this name, so there is no restated amount to compare with. (Treasury renames, merges and splits lines from one year to the next.)']);
  const blank = by(parts(nextYear({ B1: { prior_fytd_net_outly_amt: 'null' }, Bt: { prior_fytd_net_outly_amt: 'null' } })), 'revision.part.agency.agency_two');
  assert.deepEqual([blank.status, blank.detail], ['skipped', "The September 2031 statement leaves this agency's prior-year amount blank."]);
  // A year in progress has no such checks.
  assert.equal(validate({ years: [inProgress] }).filter((x) => x.check_id.startsWith('revision.part.')).length, 0);
});

test('the newest statement that still covers the year is the one used', () => {
  const t = new Map([['2030-09-30', SAME], ['2030-10-31', LATER_UNCHANGED], ['2031-09-30', LATER_REVISED], ['2032-09-30', table1(2031, ['1', '1', '0'], 2032, ['1', '1', '0'])]]);
  const re = latestRestatement(t, 2030, '2030-09-30');
  assert.equal(re.date, '2031-09-30');
  assert.equal(re.totals.outlays, 1015);
  assert.equal(latestRestatement(t, 2030, '2031-09-30'), null);
});

// --- Table 1 month by month (internal.mts1.months.<fy>) ---

test('Table 1: each fiscal year\'s months add up to its Year-to-Date row; the year before the first September statement from its prior-year rows, the year in progress from the newest statement', () => {
  const r = validate({ years: [year], table1: new Map([['2030-09-30', SAME], ['2030-10-31', LATER_UNCHANGED]]) }).filter((x) => x.check_id.startsWith('internal.mts1.months.'));
  assert.deepEqual(r.map((x) => [x.fiscal_year, x.check_id, x.status]), [[2029, 'internal.mts1.months.2029', 'pass'], [2030, 'internal.mts1.months.2030', 'pass'], [2031, 'internal.mts1.months.2031', 'pass']]);
  assert.deepEqual(r.map((x) => x.compared_with.slice(0, 40)), ['Monthly Treasury Statement dated 2030-09', 'Monthly Treasury Statement dated 2030-09', 'Monthly Treasury Statement dated 2030-10']);
  // ours and theirs are the three columns together, in cents: here 805.00 + 1005.00 + 200.00.
  assert.deepEqual(r[1].cents, { ours: 201000n, theirs: 201000n, diff: 0n });
  assert.equal(r[1].kind, 'internal');
});

test('Table 1: a month that does not add up, a month missing, or one too many fails, naming it; a statement not saved is recorded as not run', () => {
  const check = (rows, date = '2030-09-30', years = [year]) => validate({ years, table1: new Map([[date, rows]]) }).find((x) => x.check_id === `internal.mts1.months.2030`);
  // November's outlays a cent higher than the Year-to-Date row allows.
  const off = SAME.map((r) => (r === SAME[16] ? { ...r, current_month_gross_outly_amt: '0.01' } : r));
  assert.equal(SAME[16].classification_desc, 'November');
  const a = check(off);
  assert.equal(a.status, 'fail');
  assert.match(a.detail, /the months' money out add up to 1,005\.01 and the Year-to-Date row gives 1,005\.00/);
  // August left out (its amounts are 0.00, so the sums still agree): the month is named as missing.
  const b = check(SAME.filter((r) => r !== SAME[25]));
  assert.equal(SAME[25].classification_desc, 'August');
  assert.equal(b.status, 'fail');
  assert.match(b.detail, /it lists October 2029 to September 2030 \(11\), not each month from October 2029 to September 2030 once/);
  // A blank month.
  const c = check(SAME.map((r) => (r === SAME[16] ? { ...r, current_month_gross_rcpt_amt: 'null' } : r)));
  assert.match(c.detail, /no money in for 2029-11/);
  // An October statement whose year in progress lists two months, not one.
  const d = validate({ years: [], table1: new Map([['2030-10-31', table1(2030, ['805.00', '1005.00', '200.00'], 2031, ['50.00', '60.00', '10.00'], 2)]]) }).find((x) => x.check_id === 'internal.mts1.months.2031');
  assert.equal(d.status, 'fail');
  // A year with a September statement whose Table 1 was not saved.
  const e = check(SAME, '2029-09-30', [year]);
  assert.deepEqual([e.status, e.detail], ['skipped', 'Table 1 of the statement dated 2030-09-30 was not downloaded.']);
});

const debtRow = (fiscal_year, record_date, amount = '5000000000000.00') => ({ fiscal_year, record_date, amount });

test('year-end debt is checked against Debt to the Penny, and against no copy another site republishes', () => {
  const debt = [debtRow(2030, '2030-09-30')];
  const ok = validate({ years: [], debt, pennyFyEnd: [{ record_date: '2030-09-30', tot_pub_debt_out_amt: '5000000000000.00' }] });
  assert.deepEqual(ok.map((r) => [r.check_id, r.status]), [['cross_dataset.debt_to_penny', 'pass']]);
  const bad = validate({ years: [], debt, pennyFyEnd: [{ record_date: '2030-09-30', tot_pub_debt_out_amt: '5000000000018.00' }] });
  assert.equal(bad[0].status, 'fail');
  assert.equal(bad[0].diff, -18);
});

test('every year-end debt figure gets its check, run or recorded as not run with the reason', () => {
  const debt = [debtRow(1950, '1950-06-30'), debtRow(1989, '1989-09-29'), debtRow(2023, '2023-09-30'), debtRow(2024, '2024-09-30'), debtRow(2026, '2026-09-30')];
  const pennyFyEnd = [{ record_date: '2024-09-30', tot_pub_debt_out_amt: '5000000000000.00' }];
  const r = validate({ years: [], debt, pennyFyEnd });
  assert.equal(r.length, debt.length);
  const of = (fy, id) => { const x = by(r, id, fy); return [x.status, x.detail]; };
  // Before the source begins.
  assert.equal(of(1950, 'cross_dataset.debt_to_penny')[0], 'skipped');
  assert.match(of(1950, 'cross_dataset.debt_to_penny')[1], /begins on 1 April 1993/);
  // 30 September 2023 was a Saturday. The saved file has neither it nor the Friday before.
  assert.equal(of(2023, 'cross_dataset.debt_to_penny')[0], 'skipped');
  assert.match(of(2023, 'cross_dataset.debt_to_penny')[1], /no entry for a Saturday/);
  assert.equal(by(r, 'cross_dataset.debt_to_penny', 2023).ours, 5000000000000);
  assert.equal(of(2024, 'cross_dataset.debt_to_penny')[0], 'pass');
  assert.match(of(2026, 'cross_dataset.debt_to_penny')[1], /no entry for this day/);
  // With the year-end file missing altogether, the reason says so.
  const none = validate({ years: [], debt });
  assert.match(by(none, 'cross_dataset.debt_to_penny', 2024).detail, /was not downloaded/);
  assert.equal(summarize(none).skipped, 5);
  assert.deepEqual(skippedReasons(none).map((s) => s.count).reduce((a, b) => a + b), 5);
  // No check against FRED is made of any year, whatever is passed in.
  const withFred = validate({ years: [year], debt, pennyFyEnd, fred: { FYFR: [{ observation_date: '2030-09-30', value: '0.000805' }], GFDEBTN: [{ observation_date: '2024-07-01', value: '5000000' }] } });
  assert.deepEqual(withFred.filter((x) => /fred|bls_cpi/i.test(`${x.check_id} ${x.compared_with}`)), []);
  assert.deepEqual(Object.keys(TOLERANCE).filter((k) => /fred/i.test(k)), []);
});

test('a year-end on a weekend is compared with the Friday before, when the file has it', () => {
  // 30 September 2023 was a Saturday and 30 September 2018 a Sunday.
  const debt = [debtRow(2018, '2018-09-30', '21516058183180.23'), debtRow(2023, '2023-09-30', '33167334044723.16')];
  const pennyFyEnd = [{ record_date: '2018-09-28', tot_pub_debt_out_amt: '21516058183180.23' }, { record_date: '2023-09-29', tot_pub_debt_out_amt: '33167334044723.17' }];
  const r = validate({ years: [], debt, pennyFyEnd });
  assert.equal(by(r, 'cross_dataset.debt_to_penny', 2018).status, 'pass');
  assert.equal(by(r, 'cross_dataset.debt_to_penny', 2018).compared_with, 'Debt to the Penny, 2018-09-28: the last business day before 2018-09-30, a Sunday');
  assert.equal(by(r, 'cross_dataset.debt_to_penny', 2023).status, 'fail');
  assert.equal(by(r, 'cross_dataset.debt_to_penny', 2023).cents.diff, -1n);
  // A weekday year-end is never compared with another day.
  const weekday = validate({ years: [], debt: [debtRow(2024, '2024-09-30')], pennyFyEnd: [{ record_date: '2024-09-27', tot_pub_debt_out_amt: '5000000000000.00' }] });
  assert.equal(weekday[0].status, 'skipped');
});

test('the debt of a year in progress is recorded as not cross-checked', () => {
  const figures = { ...year.figures, 'debt.total': Object.defineProperty({ id: 'debt.total', date: '2030-11-25', value: 5 }, 'cents', { value: { value: 500n, prior: null } }) };
  const r = validate({ years: [{ ...year, complete: false, figures }] });
  const d = by(r, 'cross_dataset.debt_latest');
  assert.equal(d.status, 'skipped');
  assert.equal(d.ours, 5);
  assert.match(d.detail, /2030-11-25/);
});

test('a known discrepancy stays known only while both amounts are the ones that were looked at', () => {
  const known = [{ fiscal_year: 2030, check_id: 'cross_dataset.debt_to_penny', ours: '5000000000000.00', theirs: '5000000000018.00', explanation: 'Looked at; upstream.' }];
  const check = (ours, theirs) => validate({ years: [], debt: [debtRow(2030, '2030-09-30', ours)], known, pennyFyEnd: [{ record_date: '2030-09-30', tot_pub_debt_out_amt: theirs }] })[0];
  const same = check('5000000000000.00', '5000000000018.00');
  assert.equal(same.status, 'known');
  assert.equal(same.detail, 'Looked at; upstream.');
  assert.equal(check('5000000000000.00', '5000000000019.00').status, 'fail');
  // Both sources a billion dollars higher: the gap is still 18.00, but neither number is the one explained.
  const moved = check('5001000000000.00', '5001000000018.00');
  assert.equal(moved.diff, -18);
  assert.equal(moved.status, 'fail');
  assert.match(moved.detail, /recorded for this check .* when the two amounts were 5000000000000\.00 and 5000000000018\.00/);
  // An entry that pins only the size of the gap is refused.
  assert.throws(() => validate({ years: [], known: [{ fiscal_year: 2030, check_id: 'cross_dataset.debt_to_penny', diff: -18, explanation: 'x' }] }), /must give both amounts/);
});

test('amounts are compared in exact cents, and the cents ride along for the database', () => {
  // Two debts one cent apart, at a size where floating-point dollars cannot tell cents apart reliably.
  const debt = [debtRow(2030, '2030-09-30', '90071992547409.93')];
  const [r] = validate({ years: [], debt, pennyFyEnd: [{ record_date: '2030-09-30', tot_pub_debt_out_amt: '90071992547409.92' }] });
  assert.deepEqual(r.cents, { ours: 9007199254740993n, theirs: 9007199254740992n, diff: 1n });
  assert.equal(r.diff, 0.01);
  assert.equal(JSON.stringify(r).includes('cents'), false);
  // "Exact" means to the cent: one cent apart fails, equal passes.
  assert.equal(TOLERANCE.exact, 0);
  assert.equal(r.status, 'fail');
  const at = (theirs) => validate({ years: [], debt: [debtRow(2030, '2030-09-30', '40822875319521.59')], pennyFyEnd: [{ record_date: '2030-09-30', tot_pub_debt_out_amt: theirs }] })[0];
  assert.equal(at('40822875319521.59').status, 'pass');
  assert.equal(at('40822875319521.58').status, 'fail');
  assert.equal(at('40822875319520.59').cents.diff, 100n);
  assert.equal(at('40822875319520.59').status, 'fail');
});

test('internal checks carry their cents too', () => {
  const r = validate({ years: [year] }).filter((x) => /^internal\.\d+$/.test(x.check_id));
  assert.equal(r.length, year.checks.length);
  assert.equal(r.length, 13);
  assert.deepEqual(r[0].cents, { ours: 80500n, theirs: 80500n, diff: 0n });
  assert.ok(r.every((x) => x.status === 'pass' && x.tolerance === 0));
});

// --- The debt, how it was financed, and the trust funds: Tables 6, 6-D and 8 ---

// A made-up figure: what Table 5 or Historical Debt Outstanding would give.
const made = (id, value, prior = null) => Object.defineProperty({ id, label: id, value, prior, date: DATE }, 'cents', { value: { value: BigInt(Math.round(value * 100)), prior: prior === null ? null : BigInt(Math.round(prior * 100)) } });
const HI = 'agency.department_of_health_and_human_services.centers_for_medicare_and_medicaid_services.federal_hospital_insurance_trust_fund';
const FRAUD = 'agency.department_of_health_and_human_services.centers_for_medicare_and_medicaid_services.health_care_fraud_and_abuse_control';
// Each fund's outlays in Table 5: the same as in the fixture's Table 8 (Medicare hospital is two lines there).
const TABLE5 = { 'agency.social_security_administration.federal_old_age_and_survivors_insurance_trust_fund_off_budget': 600, 'agency.social_security_administration.federal_disability_insurance_trust_fund_off_budget': 30, 'agency.department_of_health_and_human_services.centers_for_medicare_and_medicaid_services.federal_supplementary_medical_insurance_trust_fund': 70, [HI]: 48, [FRAUD]: 2 };
/** The fixture's year with the figures build.mjs adds from Tables 6 and 8 and Debt to the Penny. */
function debtYear({ t6 = table6(), t8 = table8(), more = {}, table5 = TABLE5 } = {}) {
  const figures = { ...year.figures, ...table6Figures(t6, DATE), ...table8Figures(t8, DATE), ...pennySplit({ src: 'debt_to_penny_fy_end', row: PENNY[1], prior: PENNY[0] }), 'debt.total': made('debt.total', 4000, 3800), ...Object.fromEntries(Object.entries(table5).map(([id, v]) => [id, made(id, v)])), ...more };
  return { ...year, figures };
}
const DEBT = /^(internal\.(mts6|mts6d|mts8|debt_split)|cross_table\.(mts6|mts6d|mts8)|cross_dataset\.mts6)[.]?/;
const tablesOf = (t6 = table6(), t6d = table6d(), t8 = table8()) => ({ mts_table_6: t6, mts_table_6d: t6d, mts_table_8: t8 });
function debtChecks({ y = debtYear(), tables = tablesOf(), pennyFyEnd = PENNY, pennyNewest = null, known = [] } = {}) {
  return validate({ years: [y], statements: new Map([[y.record_date, tables]]), pennyFyEnd, pennyNewest, known }).filter((r) => DEBT.test(r.check_id));
}
const failing = (r) => r.filter((x) => x.status !== 'pass').map((x) => x.check_id);
const DEBT_CHECKS = ['internal.mts6.49', 'internal.mts6.47', 'internal.mts6.21', 'internal.mts6.46', 'internal.mts6.41', 'internal.mts6.16', 'internal.mts6.6', 'cross_table.mts6.deficit', 'cross_dataset.mts6.public', 'cross_dataset.mts6.intragov', 'cross_dataset.mts6.total_change', 'internal.debt_split', 'internal.mts6d.levels', 'cross_table.mts6d.total', 'internal.mts8.excess', 'cross_table.mts8.receipts', 'cross_table.mts8.outlays', 'cross_table.mts8.oasi', 'cross_table.mts8.di', 'cross_table.mts8.hi', 'cross_table.mts8.smi', 'cross_table.mts8.holdings'];

test('Tables 6, 6-D and 8 that agree with themselves, with the statement, and with Debt to the Penny pass every check', () => {
  const r = debtChecks();
  assert.deepEqual(r.map((x) => x.check_id), DEBT_CHECKS);
  assert.deepEqual(failing(r), [], JSON.stringify(r.find((x) => x.status !== 'pass')));
  // Each identity is named by the lines of the statement it is about.
  assert.equal(by(r, 'internal.mts6.47').name, 'Table 6: line 47 equals line 21 minus line 46');
  assert.equal(by(r, 'internal.mts6.21').name, 'Table 6: line 21 equals line 16 plus line 17 plus line 18 plus line 19 plus line 20');
  assert.deepEqual([by(r, 'cross_table.mts6.deficit').ours, by(r, 'cross_table.mts6.deficit').theirs], [200, 200]);
  assert.equal(by(r, 'cross_table.mts8.hi').theirs, 50);
  // Left out of the call altogether, these checks are not made (the unit tests above rely on that).
  assert.equal(validate({ years: [debtYear()] }).filter((x) => DEBT.test(x.check_id)).length, 0);
});

test('Table 6: a line that does not add up fails the sum that names it, and a deficit Table 5 does not share fails', () => {
  const lent = debtChecks({ tables: tablesOf(table6({ 9555: { fytd_net_txn_amt: '21.00' } })) });
  assert.deepEqual(failing(lent), ['internal.mts6.46']);
  assert.deepEqual([by(lent, 'internal.mts6.46').ours, by(lent, 'internal.mts6.46').theirs, by(lent, 'internal.mts6.46').detail], [37, 36, 'Table 6 does not add up to its own total line.']);
  // A blank line counts as nothing, as it does in Treasury's totals (line 30 is blank in the fixture).
  assert.equal(by(debtChecks(), 'internal.mts6.41').status, 'pass');
  // Table 6 adds up, but finances a deficit of 201.00 where Table 5 has 200.00.
  const other = debtChecks({ tables: tablesOf(table6({ 9661: { fytd_net_txn_amt: '201.00' }, 9624: { fytd_net_txn_amt: '67.00' } })) });
  assert.deepEqual(failing(other), ['cross_table.mts6.deficit']);
  assert.equal(by(other, 'cross_table.mts6.deficit').diff, 1);
});

test('Table 6 against Debt to the Penny on the year-end: held by the public within $1,000,000, held by government accounts to the cent', () => {
  assert.equal(TOLERANCE.mts6_public, 1_000_000);
  const penny = (public_, intragov = '1000.00') => [PENNY[0], { ...PENNY[1], debt_held_public_amt: public_, intragov_hold_amt: intragov }];
  assert.equal(by(debtChecks({ pennyFyEnd: penny('1003000.00') }), 'cross_dataset.mts6.public').status, 'pass');
  assert.equal(by(debtChecks({ pennyFyEnd: penny('-997000.00') }), 'cross_dataset.mts6.public').status, 'pass');
  const off = by(debtChecks({ pennyFyEnd: penny('1003000.01') }), 'cross_dataset.mts6.public');
  assert.deepEqual([off.status, off.cents.diff, off.compared_with], ['fail', -100000001n, 'Debt to the Penny, 2030-09-30']);
  assert.match(off.detail, /disagree about debt held by the public on the same day by more than \$1,000,000\./);
  const gov = by(debtChecks({ pennyFyEnd: penny('3000.00', '1000.01') }), 'cross_dataset.mts6.intragov');
  assert.deepEqual([gov.status, gov.tolerance, gov.cents.diff], ['fail', 0, -1n]);
  // With no saved day to compare with, the reason says which.
  assert.equal(by(debtChecks({ pennyFyEnd: [PENNY[0]] }), 'cross_dataset.mts6.public').detail, 'Debt to the Penny has no entry for 2030-09-30 or the Friday before it in the saved file.');
  assert.equal(by(debtChecks({ pennyFyEnd: null }), 'cross_dataset.mts6.intragov').detail, 'Debt to the Penny for the year-end days was not downloaded.');
});

test('Table 6’s change in total debt is held to Historical Debt Outstanding’s within $1,000,000, the unit Table 6 rounds its opening balance to', () => {
  assert.equal(TOLERANCE.mts6_total_change, 1_000_000);
  const change = (value) => by(debtChecks({ y: debtYear({ more: { 'debt.total': made('debt.total', value, 3800) } }) }), 'cross_dataset.mts6.total_change');
  assert.deepEqual([change(4000).status, change(4000).diff], ['pass', 0]);
  assert.equal(change(1004000).status, 'pass');
  assert.equal(change(1004000.01).status, 'fail');
  assert.equal(change(1004000.01).cents.diff, -100000001n);
});

test('the split of the debt must add up to Debt to the Penny’s total of the same day', () => {
  const split = (total) => by(debtChecks({ pennyFyEnd: [PENNY[0], { ...PENNY[1], tot_pub_debt_out_amt: total }] }), 'internal.debt_split');
  assert.deepEqual([split('4000.00').status, split('4000.00').compared_with], ['pass', 'Debt to the Penny, 2030-09-30, total public debt outstanding']);
  assert.deepEqual([split('4000.01').status, split('4000.01').cents.diff], ['fail', -1n]);
});

test('in a year in progress the year-end comparisons are recorded as not run, with the reason, and the rest run', () => {
  const y = { ...debtYear(), complete: false, months: 1 };
  const r = debtChecks({ y, pennyFyEnd: [PENNY[0]], pennyNewest: [PENNY[1]] });
  assert.deepEqual(r.map((x) => x.check_id), DEBT_CHECKS);
  const notRun = r.filter((x) => x.status === 'skipped');
  assert.deepEqual(notRun.map((x) => x.check_id), ['cross_dataset.mts6.public', 'cross_dataset.mts6.intragov', 'cross_dataset.mts6.total_change']);
  assert.equal(notRun[0].detail, 'The fiscal year is in progress. This statement runs through 2030-09-30, and Debt to the Penny is kept here for fiscal year-ends and its newest day only (2030-09-30).');
  assert.match(notRun[2].detail, /^The fiscal year is in progress\. Its total debt is the figure for 2030-09-30, the newest day in Debt to the Penny, not the close of the month this statement runs through/);
  assert.deepEqual(failing(r).filter((id) => !notRun.some((x) => x.check_id === id)), []);
});

test('a table that was not downloaded leaves every check that needs it recorded as not run, saying which', () => {
  const r = debtChecks({ tables: {} });
  assert.deepEqual(r.map((x) => x.check_id), DEBT_CHECKS);
  assert.deepEqual(r.filter((x) => x.status !== 'skipped').map((x) => x.check_id), ['internal.debt_split']);
  assert.equal(by(r, 'internal.mts6.49').detail, 'Table 6 of the statement dated 2030-09-30 was not downloaded.');
  assert.equal(by(r, 'internal.mts6d.levels').detail, 'Table 6, Schedule D of the statement dated 2030-09-30 was not downloaded.');
  assert.equal(by(r, 'cross_table.mts8.hi').detail, 'Table 8 of the statement dated 2030-09-30 was not downloaded.');
  // Only Schedule D missing: the two checks that need it say so, and Table 8's own checks run.
  const no6d = debtChecks({ tables: { mts_table_6: table6(), mts_table_8: table8() } });
  assert.deepEqual(no6d.filter((x) => x.status === 'skipped').map((x) => x.check_id), ['internal.mts6d.levels', 'cross_table.mts6d.total', 'cross_table.mts8.holdings']);
});

test('Schedule D: a total that is not the accounts beneath it fails, naming it, and its grand total is held to Table 6', () => {
  const r = debtChecks({ tables: tablesOf(table6(), table6d({ 8374: { close_month_acct_bal_amt: '551.00' } })) });
  assert.deepEqual(failing(r), ['internal.mts6d.levels']);
  assert.equal(by(r, 'internal.mts6d.levels').detail, '2 of 6 do not: line 12 "Total Treasury Securities" is 600.00 and the accounts beneath it add up to 601.00; line 14 "Total Trust Funds" is 700.00 and the accounts beneath it add up to 701.00.');
  // An account named "Agency Securities" counts towards that total, not towards Treasury securities.
  const agency = debtChecks({ tables: tablesOf(table6(), table6d({ 14283: { classification_desc: 'Other Securities' } })) });
  assert.match(by(agency, 'internal.mts6d.levels').detail, /^2 of 6 do not: line 12 "Total Treasury Securities" is 600\.00 and the accounts beneath it add up to 700\.00; line 13 "Total Agency Securities" is 100\.00 and the accounts beneath it add up to 0\.00\.$/);
  const grand = debtChecks({ tables: tablesOf(table6({ 9202: { close_month_acct_bal_amt: '999.00' } })) });
  assert.deepEqual(failing(grand), ['cross_table.mts6d.total']);
  assert.match(by(grand, 'cross_table.mts6d.total').compared_with, /Table 6, line 13, closing balance$/);
});

test('Table 8: each fund’s money in minus money out, its totals, each fund’s outlays against Table 5, and its holdings against Schedule D', () => {
  const excess = debtChecks({ tables: tablesOf(table6(), table6d(), table8({ 80: { fytd_excess_amt: '-4.00' } })) });
  assert.deepEqual(failing(excess), ['internal.mts8.excess']);
  assert.equal(by(excess, 'internal.mts8.excess').detail, '1 of 4 do not: Medicare hospital (line 7) took in minus paid out -5.00, and the table gives -4.00.');
  // A fund with a blank is left out of that check, and named. It has no figure for the blank either.
  const blank = table8({ 50: { fytd_rcpt_amt: 'null' } });
  const r = debtChecks({ y: debtYear({ t8: blank }), tables: tablesOf(table6(), table6d(), blank) });
  assert.deepEqual([by(r, 'internal.mts8.excess').status, by(r, 'internal.mts8.excess').detail], ['pass', 'Not compared: Social Security disability (line 4), which has a blank.']);
  assert.equal(debtYear({ t8: blank }).figures['trust.di.in'], undefined);
  assert.equal(debtYear({ t8: blank }).figures['trust.di.out'].value, 30);
  // Its net budget totals against Table 9's.
  assert.deepEqual(failing(debtChecks({ tables: tablesOf(table6(), table6d(), table8({ 280: { fytd_rcpt_amt: '806.00' } })) })), ['cross_table.mts8.receipts']);
  // A fund's outlays against Table 5: Medicare hospital is two lines there. A difference fails, or is known once a person has recorded both amounts.
  const fraud = debtYear({ table5: { ...TABLE5, [FRAUD]: 3 } });
  assert.deepEqual(failing(debtChecks({ y: fraud })), ['cross_table.mts8.hi']);
  const known = [{ fiscal_year: 2030, check_id: 'cross_table.mts8.hi', ours: '50.00', theirs: '51.00', explanation: 'Looked at.' }];
  assert.deepEqual([by(debtChecks({ y: fraud, known }), 'cross_table.mts8.hi').status, by(debtChecks({ y: fraud, known }), 'cross_table.mts8.hi').detail], ['known', 'Looked at.']);
  // A Table 5 line that is not there is named, and the check is not run.
  const { [FRAUD]: gone, ...without } = TABLE5;
  assert.deepEqual([by(debtChecks({ y: debtYear({ table5: without }) }), 'cross_table.mts8.hi').status, by(debtChecks({ y: debtYear({ table5: without }) }), 'cross_table.mts8.hi').detail], ['skipped', `Table 5 of this statement has no line OpenGov names ${FRAUD}.`]);
  // The trust funds' holdings against Schedule D.
  assert.deepEqual(failing(debtChecks({ tables: tablesOf(table6(), table6d(), table8({ 190: { close_month_acct_bal_amt: '701.00' } })) })), ['cross_table.mts8.holdings']);
});

// --- Interest on the debt: Interest Expense against Table 5, and the average interest rates ---

const INTEREST = /^cross_dataset\.(interest_expense\.|avg_rate$)/;
/** The fixture's year with Table 5's two interest lines: 440.00 on public issues, 183.00 on special issues, as Interest Expense has them. */
const interestYear = (pub = 440, special = 183) => ({ ...year, figures: { ...year.figures, [INTEREST_T5.public]: made(INTEREST_T5.public, pub), [INTEREST_T5.gas]: made(INTEREST_T5.gas, special) } });
const interestChecks = ({ y = interestYear(), ie = INTEREST_EXPENSE, known = [] } = {}) => validate({ years: [y], statements: new Map([[y.record_date, ie ? { interest_expense: ie } : {}]]), known }).filter((r) => INTEREST.test(r.check_id));

test('Interest Expense against Table 5: public issues to the cent, and the Government Account Series once its restoration of interest is counted', () => {
  const r = interestChecks();
  assert.deepEqual(r.map((x) => [x.check_id, x.status]), [['cross_dataset.interest_expense.public', 'pass'], ['cross_dataset.interest_expense.gas', 'pass'], ['cross_dataset.avg_rate', 'skipped']]);
  assert.deepEqual([by(r, 'cross_dataset.interest_expense.public').ours, by(r, 'cross_dataset.interest_expense.public').theirs], [440, 440]);
  // Table 5's special issues are 183.00; Interest Expense's 188.00 has 5.00 of restored interest in it, named in what was compared.
  const gas = by(r, 'cross_dataset.interest_expense.gas');
  assert.deepEqual([gas.ours, gas.theirs, gas.tolerance], [188, 188, 0]);
  assert.equal(gas.compared_with, 'Monthly Treasury Statement dated 2030-09-30, Table 5, Special Issues (Cash Basis), plus $5.00, the rows Interest Expense calls "Restoration of Interest"');
  // A cent apart fails, each check on its own.
  assert.deepEqual(failing(interestChecks({ y: interestYear(440.01) })), ['cross_dataset.interest_expense.public', 'cross_dataset.avg_rate']);
  const short = by(interestChecks({ y: interestYear(440, 183.01) }), 'cross_dataset.interest_expense.gas');
  assert.deepEqual([short.status, short.cents.diff], ['fail', -1n]);
  // Without the restoration rows the two would differ by them; that is a failure, not a match.
  const without = INTEREST_EXPENSE.map((x) => (x.expense_type_desc === 'Restoration of Interest' ? { ...x, expense_type_desc: 'Interest Payments' } : x));
  assert.deepEqual([by(interestChecks({ ie: without }), 'cross_dataset.interest_expense.gas').status, by(interestChecks({ ie: without }), 'cross_dataset.interest_expense.gas').diff], ['fail', 5]);
  // A difference a person has recorded with both amounts is known, and reopens when either moves.
  const known = [{ fiscal_year: 2030, check_id: 'cross_dataset.interest_expense.gas', ours: '188.00', theirs: '188.01', explanation: 'Looked at.' }];
  assert.equal(by(interestChecks({ y: interestYear(440, 183.01), known }), 'cross_dataset.interest_expense.gas').status, 'known');
  assert.equal(by(interestChecks({ y: interestYear(440, 183.02), known }), 'cross_dataset.interest_expense.gas').status, 'fail');
});

test('Interest Expense not downloaded, or a Table 5 line not there, is recorded as not run with the reason; the average rates have no second publisher', () => {
  const none = interestChecks({ ie: null });
  assert.deepEqual(none.map((x) => [x.status, x.detail]), [['skipped', 'Interest Expense on the Public Debt Outstanding for 2030-09-30 was not downloaded.'], ['skipped', 'Interest Expense on the Public Debt Outstanding for 2030-09-30 was not downloaded.'], ['skipped', 'No second publisher of this series.']]);
  const { [INTEREST_T5.public]: gone, ...figures } = interestYear().figures;
  const noLine = by(interestChecks({ y: { ...year, figures } }), 'cross_dataset.interest_expense.public');
  assert.deepEqual([noLine.status, noLine.ours, noLine.detail], ['skipped', 440, `Table 5 of this statement has no line OpenGov names ${INTEREST_T5.public}.`]);
  // The rate check is recorded for every statement year, never as a pass.
  assert.equal(by(interestChecks(), 'cross_dataset.avg_rate').compared_with, 'Average Interest Rates on U.S. Treasury Securities');
  // Left out of the call altogether, none of these checks is made.
  assert.equal(validate({ years: [interestYear()] }).filter((x) => INTEREST.test(x.check_id)).length, 0);
  assert.ok(RATES.length > 0);
});

// --- Who holds the debt: Table OFS-2 against itself and against Debt to the Penny ---

const OFS2_CHECKS = /^(internal|cross_dataset)\.ofs2\./;
const ownership = ({ rows = OFS2, years = [year], pennyFyEnd = PENNY_OFS2, known = [] } = {}) => validate({ years, ofs2: rows, pennyFyEnd, known }).filter((r) => OFS2_CHECKS.test(r.check_id));
/** OFS2 with one owner's amount in one quarter replaced. */
const changed = (end, owner, amount) => OFS2.map((r) => (r.end_of_month === end && r.securities_owner === owner ? { ...r, securities_bil_amt: amount } : r));

test('Table OFS-2: one result per fiscal year for each check, within the Bulletin’s rounding, for every year it covers and every year with a statement', () => {
  const r = ownership();
  // Fiscal year 2029 has one quarter (its last), 2030 four; both get every check.
  assert.deepEqual(r.map((x) => [x.fiscal_year, x.check_id, x.status]), [2029, 2030].flatMap((fy) => [[fy, 'internal.ofs2.private', 'pass'], [fy, 'internal.ofs2.total', 'pass'], [fy, 'cross_dataset.ofs2.total', 'pass']]));
  // The amounts are those of the quarter that differs most, named; here March 2030 is $0.2 billion over, the tolerance.
  const priv = by(r, 'internal.ofs2.private', 2030);
  assert.deepEqual([priv.ours, priv.theirs, priv.diff, priv.tolerance], [2650100000000, 2649900000000, 200000000, 200000000]);
  assert.match(priv.compared_with, /quarters ending 2029-12-31, 2030-03-31 and 2030-06-30\. The amounts are those of the quarter ending 2030-03-31, which differs most$/);
  // The newest quarter, whose private owners are not published yet, is not compared, and is named.
  assert.equal(priv.detail, 'Not compared: the quarter ending 2030-09-30, for which Table OFS-2 does not publish every amount yet.');
  assert.deepEqual([by(r, 'internal.ofs2.total', 2030).diff, by(r, 'internal.ofs2.total', 2030).tolerance], [100000000, 100000000]);
  // A year whose quarters all add up exactly says so.
  assert.match(by(r, 'internal.ofs2.private', 2029).compared_with, /quarter ending 2029-09-30\. The amounts are those of the quarter ending 2029-09-30$/);
  // Against Debt to the Penny at the end of the year: the Friday before a year-end on a weekend.
  const penny = by(r, 'cross_dataset.ofs2.total', 2029);
  assert.deepEqual([penny.ours, penny.theirs, penny.diff, penny.tolerance, penny.compared_with], [3800000000000, 3800040000000, -40000000, 50000000, 'Debt to the Penny, 2029-09-28: the last business day before 2029-09-30']);
});

test('Table OFS-2: a quarter whose parts are further from their total than the rounding fails, naming it; so does a year-end total further from Debt to the Penny’s', () => {
  // Mutual funds $0.3 billion more in June 2030, whose private owners added up exactly: now $0.3 billion over "Total Privately Held".
  const over = ownership({ rows: changed('2030-06-30', 'Mutual Funds', '530.3') });
  assert.deepEqual(failing(over), ['internal.ofs2.private']);
  const p = by(over, 'internal.ofs2.private', 2030);
  assert.deepEqual([p.fiscal_year, p.diff], [2030, 300000000]);
  assert.match(p.detail, /^In the quarter ending 2030-06-30 the parts add up to more than \$0\.2 billion away from "Total Privately Held", more than the Bulletin's rounding\./);
  assert.match(p.compared_with, /The amounts are those of the quarter ending 2030-06-30, which differs most$/);
  // The Federal Reserve and government accounts $0.2 billion high in December 2029.
  assert.deepEqual(failing(ownership({ rows: changed('2029-12-31', 'Federal Reserve And Government Accounts', '1210.2') })), ['internal.ofs2.total']);
  // Debt to the Penny $0.06 billion away from the Bulletin's total; and a recorded difference is known while both amounts stand.
  const far = [PENNY_OFS2[0], { ...PENNY_OFS2[1], tot_pub_debt_out_amt: '4000060000000.00' }];
  assert.deepEqual(failing(ownership({ pennyFyEnd: far })), ['cross_dataset.ofs2.total']);
  const known = [{ fiscal_year: 2030, check_id: 'cross_dataset.ofs2.total', ours: '4000000000000.00', theirs: '4000060000000.00', explanation: 'Looked at.' }];
  assert.equal(by(ownership({ pennyFyEnd: far, known }), 'cross_dataset.ofs2.total', 2030).status, 'known');
});

test('Table OFS-2: what cannot be compared is recorded as not run, with the reason', () => {
  // Not downloaded at all.
  assert.deepEqual([...new Set(ownership({ rows: null }).map((x) => [x.status, x.detail].join(' | ')))], ['skipped | Treasury Bulletin, Table OFS-2 was not downloaded.']);
  // A year in progress with no quarter published yet, beside the statement years.
  const inProgress = { ...year, fiscal_year: 2031, record_date: '2030-10-31', complete: false, months: 1 };
  const r = ownership({ years: [year, inProgress] });
  assert.deepEqual(r.filter((x) => x.fiscal_year === 2031).map((x) => [x.check_id, x.status, x.detail]), [
    ['internal.ofs2.private', 'skipped', 'The fiscal year is in progress, and the Treasury Bulletin has not published a quarter of it yet.'],
    ['internal.ofs2.total', 'skipped', 'The fiscal year is in progress, and the Treasury Bulletin has not published a quarter of it yet.'],
    ['cross_dataset.ofs2.total', 'skipped', 'The fiscal year is in progress. Table OFS-2 is compared with Debt to the Penny at the end of a fiscal year.'],
  ]);
  // A finished year whose September quarter is not published yet, and a year-end with no Debt to the Penny day saved.
  const noSeptember = ownership({ rows: OFS2.filter((x) => x.end_of_month !== DATE) });
  assert.equal(by(noSeptember, 'cross_dataset.ofs2.total', 2030).detail, 'The Treasury Bulletin has not published the quarter ending 2030-09-30 yet.');
  assert.equal(by(ownership({ pennyFyEnd: [PENNY_OFS2[1]] }), 'cross_dataset.ofs2.total', 2029).detail, 'Debt to the Penny has no entry for 2029-09-30 or the Friday before it in the saved file.');
  assert.equal(by(ownership({ pennyFyEnd: null }), 'cross_dataset.ofs2.total', 2030).detail, 'Debt to the Penny for the year-end days was not downloaded.');
  // A year whose only quarter has no private breakdown.
  const onlyNewest = ownership({ rows: OFS2.filter((x) => x.end_of_month === DATE), years: [] });
  assert.deepEqual([by(onlyNewest, 'internal.ofs2.private', 2030).status, by(onlyNewest, 'internal.ofs2.private', 2030).detail], ['skipped', 'Table OFS-2 does not publish every amount this check adds up for the quarter ending 2030-09-30 yet.']);
  assert.equal(by(onlyNewest, 'internal.ofs2.total', 2030).status, 'pass');
  // Left out of the call altogether, these checks are not made.
  assert.equal(validate({ years: [year] }).filter((x) => OFS2_CHECKS.test(x.check_id)).length, 0);
});

// --- Is each saved USAspending file whole? ---

const fullStates = { fiscal_year: 2030, raw_path: 'data/raw/usaspending_states/2030.json', states: [...STATES, 'PR'].map((code) => ({ code })) };
const stateRows = (states = STATES) => [
  ...Array.from({ length: 3200 }, (_, i) => ({ level: 'county', fips: `${STATE_FIPS[STATES[i % STATES.length]]}${String(i).padStart(3, '0')}` })),
  ...states.flatMap((state) => ['contracts_total', 'program', 'contract_agency', 'contract_recipient'].map((level) => ({ level, state }))),
];
const explorerRows = [
  { level: 'budget_function', id: '570', name: 'Medicare', amount: 10 },
  { level: 'budget_function', id: '650', name: 'Social Security', amount: 20 },
  { level: 'budget_function', id: '000', name: 'Governmental Receipts', amount: 0 },
  { level: 'budget_function', id: null, name: 'Unreported Data', amount: 3 },
  { level: 'federal_account', budget_function: '570', id: 1, amount: 10 },
  { level: 'federal_account', budget_function: '650', id: 2, amount: 20 },
];
const whole = { states: [fullStates], stateDetail: [{ fiscal_year: 2030, raw_path: 'sd', rows: stateRows() }], detail: [{ fiscal_year: 2030, raw_path: 'ex', rows: explorerRows }] };
const completeness = (awards) => validate({ years: [year], awards }).filter((r) => r.kind === 'completeness');

test('a whole set of USAspending files passes the completeness checks', () => {
  const r = completeness(whole);
  assert.deepEqual(r.map((x) => [x.check_id, x.status]), [['completeness.states', 'pass'], ['completeness.state_detail', 'pass'], ['completeness.detail', 'pass']]);
  assert.ok(r.every((x) => x.ours === null && x.cents.diff === null && x.detail === null));
  // Left out of the call altogether, the checks are not made (the unit tests above rely on that).
  assert.equal(validate({ years: [year] }).filter((x) => x.kind === 'completeness').length, 0);
});

test('a short answer saved as a file fails: missing states, a state with no lists, a purpose with no programs', () => {
  // Three of 56 states, as USAspending once might answer.
  const three = completeness({ ...whole, states: [{ ...fullStates, states: [{ code: 'AK' }, { code: 'AL' }, { code: 'AR' }] }] });
  assert.equal(by(three, 'completeness.states').status, 'fail');
  assert.match(by(three, 'completeness.states').detail, /^Incomplete: 48 of 51 missing \(AZ, CA, /);
  assert.equal(by(three, 'completeness.states').compared_with, 'data/raw/usaspending_states/2030.json');
  assert.deepEqual(missingStates(['AK', 'AL', 'AR']).length, 48);

  // Every list for Texas came back empty.
  const noTexas = completeness({ ...whole, stateDetail: [{ fiscal_year: 2030, raw_path: 'sd', rows: stateRows().filter((r) => !(r.state === 'TX' && r.level !== 'contracts_total')) }] });
  assert.equal(by(noTexas, 'completeness.state_detail').status, 'fail');
  assert.equal(by(noTexas, 'completeness.state_detail').detail, 'Incomplete: no programs for TX; no contract agencies for TX; no contract recipients for TX.');
  // Too few counties, and none at all for one state.
  assert.deepEqual(stateDetailGaps(stateRows().filter((r) => r.level !== 'county' || r.fips.startsWith('06'))), ['only 63 counties (at least 3000 expected)', `no counties for ${STATES.filter((s) => s !== 'CA').join(', ')}`]);
  assert.deepEqual(stateDetailGaps(stateRows(['CA', 'TX']), ['CA', 'TX']), []);

  // Medicare has an amount and no programs.
  const bare = completeness({ ...whole, detail: [{ fiscal_year: 2030, raw_path: 'ex', rows: explorerRows.filter((r) => r.budget_function !== '570') }] });
  assert.equal(by(bare, 'completeness.detail').status, 'fail');
  assert.equal(by(bare, 'completeness.detail').detail, 'Incomplete: no programs for Medicare.');
  // A purpose with no code, or with no amount, needs none.
  assert.deepEqual(purposesWithoutPrograms(explorerRows), []);
});

test('a year with no file is recorded as not checked, with the reason', () => {
  const r = completeness({ states: [], stateDetail: [], detail: [] });
  assert.deepEqual(r.map((x) => x.status), ['skipped', 'skipped', 'skipped']);
  assert.equal(by(r, 'completeness.states').detail, 'No state totals are saved for this fiscal year.');
  assert.equal(by(r, 'completeness.detail').detail, 'No Spending Explorer detail is saved for this fiscal year.');
  const early = validate({ years: [{ ...year, fiscal_year: 2016 }], awards: { states: [], stateDetail: [], detail: [] } });
  assert.match(by(early, 'completeness.detail').detail, /starts with fiscal year 2017/);
});

test('checks that were not run are grouped by reason', () => {
  const r = validate({ years: [year], debt: [debtRow(1950, '1950-06-30'), debtRow(1951, '1951-06-30')], pennyFyEnd: [] });
  const groups = skippedReasons(r);
  assert.equal(groups[0].count >= 2, true);
  assert.equal(groups.reduce((t, g) => t + g.count, 0), summarize(r).skipped);
  assert.ok(groups.every((g) => g.detail && g.kind));
});

test('the entries a fresh answer has lost are named: a state, a line, a year-end, a row of a table, the end of a ranked list', () => {
  // A list keyed by what each row is: one that is gone is named, one that is new is not a loss, and order does not count.
  const places = (codes) => codes.map((shape_code) => ({ shape_code, aggregated_amount: 1 }));
  assert.deepEqual(lostEntries(places(['AK', 'PR', 'TX']), places(['TX', 'AK', 'GU']), ENTRY.usaspending_states), ['PR']);
  assert.deepEqual(lostEntries(places(['AK', 'TX']), places(['AK', 'TX']), ENTRY.usaspending_states), []);
  assert.deepEqual(lostEntries([{ src_line_nbr: '1' }, { src_line_nbr: '2' }, { src_line_nbr: '3' }], [{ src_line_nbr: '1' }], ENTRY.mts_table_5), ['line 2', 'line 3']);
  assert.deepEqual(lostEntries([{ record_date: '1999-09-30' }, { record_date: '2000-09-30' }], [{ record_date: '2000-09-30' }, { record_date: '2000-09-29' }], ENTRY.debt_to_penny_fy_end), ['1999-09-30']);
  assert.deepEqual(lostEntries([{ year: '1966', period: 'M01', value: '32.4' }, { year: '1966', period: 'M02', value: '32.5' }], [{ year: '1966', period: 'M02', value: '32.5' }], ENTRY.bls_cpi), ['1966-M01']);
  // Rows that share a name are told apart by their order: the Census table has "Total expenditure" twice,
  // and a table that comes back with it once has lost the second. A row number that has moved is not a loss.
  const table = (names) => names.map((name, i) => ({ line: i + 5, name }));
  assert.deepEqual(lostEntries(table(['Total revenue', 'Total expenditure', 'Total expenditure']), table(['Total revenue', 'Total expenditure']), ENTRY.census_state_finances), ['row "Total expenditure", number 2']);
  assert.deepEqual(lostEntries(table(['Total revenue', 'Total expenditure']), table(['A new first row', 'Total revenue', 'Total expenditure']), ENTRY.census_state_finances), []);
  // Awards within states: a county and a state's contracts total are entries. A state's ranked lists turn
  // over, so there a loss is a list that comes back shorter, not a program that gave its place to another.
  const detail = (programs) => [{ level: 'county', fips: '48001' }, { level: 'contracts_total', state: 'TX' }, ...programs.map((code) => ({ level: 'program', state: 'TX', code })), { level: 'contract_agency', state: 'TX', code: '097' }];
  assert.deepEqual(lostEntries(detail(['a', 'b', 'c']), detail(['a', 'd', 'b']), ENTRY.usaspending_state_detail), []);
  assert.deepEqual(lostEntries(detail(['a', 'b', 'c']), detail(['a']).filter((r) => r.level !== 'county'), ENTRY.usaspending_state_detail), ['county 48001', 'programs for TX, number 2', 'programs for TX, number 3']);
  // The Spending Explorer: a purpose is an entry. Programs and what they buy are held to their totals instead,
  // and a recipient list is the largest few of a list that changes, so those rows have no key.
  const explorer = [{ level: 'budget_function', id: '570', name: 'Medicare' }, { level: 'budget_function', id: null, name: 'Unreported Data' }, { level: 'federal_account', budget_function: '570', id: 1 }, { level: 'recipient', name: 'A' }];
  assert.deepEqual(lostEntries(explorer, [explorer[0]], ENTRY.usaspending_explorer), ['purpose Unreported Data']);
  // Table OFS-2: an owner's holdings at the end of a quarter, whichever issue of the Bulletin it is filed under. A quarter
  // that a later issue has taken over is not lost; a quarter that is gone is twelve entries lost.
  const moved = OFS2.map((r) => (r.end_of_month === '2029-09-30' ? { ...r, record_date: '2030-12-31' } : r));
  assert.deepEqual(lostEntries(OFS2, moved, ENTRY.ofs2_ownership), []);
  assert.deepEqual(lostEntries(OFS2, OFS2.filter((r) => r.end_of_month !== '2029-12-31'), ENTRY.ofs2_ownership), OFS2.filter((r) => r.end_of_month === '2029-12-31').map((r) => `2029-12-31 ${r.securities_owner}`));
  // The average rates: a month's rate for a type of security. A month that is gone is lost; a renumbered line is not.
  assert.deepEqual(lostEntries(RATES, RATES.filter((r) => !(r.record_date === DATE && r.security_desc === 'Treasury Bills')), ENTRY.avg_interest_rates), ['2030-09-30 Marketable Treasury Bills']);
  assert.deepEqual(lostEntries(RATES, RATES.map((r) => ({ ...r, src_line_nbr: String(Number(r.src_line_nbr) + 1) })), ENTRY.avg_interest_rates), []);
  // Interest Expense: a line of the month, like a statement's.
  assert.deepEqual(lostEntries(INTEREST_EXPENSE, INTEREST_EXPENSE.slice(1), ENTRY.interest_expense), ['line 1']);
  // Every list the downloader saves has a key here, except the one-row file of the newest debt figure.
  assert.deepEqual(Object.keys(SOURCES).filter((id) => !ENTRY[id]), ['debt_to_penny']);
});

test('the pages of who held office: a row is lost when it is gone, not when the page fills in an end or adds a footnote mark', () => {
  // (The row as the page prints it changes with the cell.)
  const edit = (rows, i, cell, to) => rows.map((r, k) => (k === i ? { ...r, cells: r.cells.map((c, j) => (j === cell ? to(c) : c)), text: r.text.split(' | ').map((c, j) => (j === cell ? to(c) : c)).join(' | ') } : r));
  const lastOf = (rows) => rows.length - 1;
  for (const [source, cell, to] of [
    // The presidency in progress gets its end day, and a mark when it ends in death or resignation.
    ['house_presidents', 3, (c) => c.replace('present', 'Jan. 20, 2099')],
    ['house_presidents', 1, (c) => `${c}4`],
    // A session in progress gets its end day, and its header and first day a footnote mark.
    ['senate_party_division', 1, (c) => c.replace(/\(([\d/]+)-[^)]*\)/, '($1-12/18/2099) 3')],
    ['senate_party_division', 4, (c) => `${c || '1/3/2099'} 2`.trim()],
    ['senate_vice_presidents', 3, (c) => c.replace('present', '2099')],
    ['senate_vice_presidents', 0, (c) => `${c}31`],
    // A Congress's row gets a footnote mark stuck to its seats.
    ['house_party_divisions', 1, (c) => `${c}7`],
  ]) {
    const rows = PAGES[source], at = source === 'senate_party_division' && cell === 4 ? rows.findIndex((r) => r.cells[4] !== '') : lastOf(rows);
    const changed = edit(rows, at, cell, to);
    assert.notDeepEqual(changed, rows, source);
    assert.deepEqual(lostEntries(rows, changed, ENTRY[source]), [], `${source}, cell ${cell}`);
  }
  // A row gone is lost, by what it is: a presidency's row, a Congress, a Senate row, a vice president, a row of NARA's summary.
  for (const [source, rows] of [...Object.entries(PAGES), ['nara_electoral', ELECTIONS[2012]]]) {
    const at = rows.findIndex((r) => ENTRY[source](r) !== null);
    assert.deepEqual(lostEntries(rows, rows.filter((r, i) => i !== at), ENTRY[source]).length, 1, source);
  }
  // The House's header rows are not entries: a page that repeats its header less often has lost nothing.
  assert.deepEqual(lostEntries(PAGES.house_party_divisions, PAGES.house_party_divisions.filter((r) => r.cells[0] !== 'Congress (Years)'), ENTRY.house_party_divisions), []);
});

// --- What amounts are converted with: the Census files, and the revisions of GDP and population ---

const contextOf = (more = {}) => contextChecks({ years: [{ fiscal_year: 2030, months: 12 }, { fiscal_year: 2031, months: 2 }, { fiscal_year: 2015, months: 12 }], census: [], bea: [], ...more });
const ofContext = (results, prefix) => results.filter((r) => r.check_id.startsWith(prefix));

test('CPI-U, read from BLS itself, is checked against no copy of it: no check of it is recorded, for any year', () => {
  const blsCpi = (values) => Object.entries(values).map(([m, value]) => ({ year: m.slice(0, 4), period: `M${m.slice(5)}`, value, footnotes: [] }));
  const bls = [{ key: '2030', rows: blsCpi({ '2030-01': '300.0' }) }];
  assert.deepEqual(contextOf({ bls, cpi: [{ observation_date: '2030-01-01', value: '300.000' }] }).filter((r) => /cpi|fred/i.test(r.check_id)), []);
});

const place = (p, year, population) => ({ line: 1, place: p, fips: '00', name: p, year: String(year), population: String(population) });
const statesFile = (key, year, us, each = 10) => ({ key, title: `made up ${key}`, rows: [place('US', year, us), ...STATES.map((s) => place(s, year, each)), place('PR', year, 7)] });

test('each Census file with states: the 50 states and DC add up to the nation in every year, or the year fails, saying by how much', () => {
  const good = statesFile('v2030', 2030, 510);
  assert.deepEqual(ofContext(contextOf({ census: [good] }), 'internal.census_states_sum.').map((x) => [x.check_id, x.fiscal_year, x.status, x.detail]), [['internal.census_states_sum.v2030.2030', 2030, 'pass', null]]);
  const off = ofContext(contextOf({ census: [statesFile('v2030', 2030, 512)] }), 'internal.census_states_sum.');
  assert.deepEqual([off[0].status, off[0].detail], ['fail', "The 50 states and DC add up to 510, 2 less than the nation's 512."]);
  const lacking = ofContext(contextOf({ census: [{ ...good, rows: good.rows.filter((r) => r.place !== 'DC') }] }), 'internal.census_states_sum.');
  assert.deepEqual([lacking[0].status, lacking[0].detail], ['fail', 'The file has no estimate for 1 July 2030 for DC.']);
  // A file of the nation alone has nothing to add up.
  assert.deepEqual(ofContext(contextOf({ census: [{ key: '1900-1999', rows: [place('US', 1950, 1)] }] }), 'internal.census_states_sum.'), []);
});

test('the newest Census vintage against the one before: the same is a pass, up to 1% a revision, more a failure; with one vintage since 2020, not run', () => {
  const vintage = (key, values) => ({ key, title: key, rows: Object.entries(values).map(([year, n]) => place('US', year, n)) });
  const v2020 = vintage('v2020', { 2020: 1000 });
  const one = ofContext(contextOf({ census: [v2020, vintage('v2031', { 2030: 1000, 2031: 1010 })] }), 'revision.population.');
  assert.deepEqual(one.map((x) => [x.check_id, x.status]), [['revision.population.2030', 'skipped'], ['revision.population.2031', 'skipped']]);
  assert.match(one[0].detail, /^Only one vintage since 2020 is saved \(Vintage 2031\)\./);
  const two = ofContext(contextOf({ census: [v2020, vintage('v2031', { 2029: 990, 2030: 1000 }), vintage('v2032', { 2029: 990, 2030: 1005, 2031: 1010, 2032: 1020 })] }), 'revision.population.');
  assert.deepEqual(two.map((x) => [x.fiscal_year, x.status]), [[2029, 'pass'], [2030, 'revised'], [2031, 'skipped'], [2032, 'skipped']]);
  assert.equal(two[1].detail, 'Vintage 2032 gives 1,005, Vintage 2031 gave 1,000: a change of +5 (0.500%).');
  const far = ofContext(contextOf({ census: [vintage('v2031', { 2030: 1000 }), vintage('v2032', { 2030: 1011 })] }), 'revision.population.');
  assert.deepEqual([far[0].status, far[0].detail.endsWith('so it is not accepted as a revision. Check the saved file.')], ['fail', true]);
});

test('a fiscal year’s GDP in the newest BEA release against the release before: the same is a pass, up to 5% a revision, more a failure', () => {
  const release = (key, values) => ({ key, rows: Object.entries(values).map(([period, value]) => ({ series: 'A191RC', period, value })) });
  const fy2030 = (q3) => ({ '2029Q4': '1,000', '2030Q1': '1,000', '2030Q2': '1,000', '2030Q3': q3 });
  const gdp = (bea) => ofContext(contextOf({ bea }), 'revision.gdp.');
  // One release: not run. (FY2015 and FY2031 have no quarters in these made-up releases.)
  const one = gdp([release('2031-01-30', fy2030('1,000'))]);
  assert.deepEqual(one.map((x) => [x.fiscal_year, x.status]), [[2030, 'skipped'], [2031, 'skipped'], [2015, 'skipped']]);
  assert.match(one[0].detail, /^Only one BEA release is saved \(2031-01-30\)\./);
  assert.equal(one[1].detail, 'BEA has published 0 of the 4 quarters of this fiscal year (release of 2031-01-30).');
  const two = (q3) => gdp([release('2030-12-20', fy2030('1,000')), release('2031-01-30', fy2030(q3))])[0];
  assert.deepEqual([two('1,000').status, two('1,000').ours, two('1,000').theirs], ['pass', 1_000_000_000, 1_000_000_000]);
  // +4 million in one quarter: the year's mean rises by $1 billion, 0.1%.
  const revised = two('1,004');
  assert.deepEqual([revised.status, revised.ours, revised.diff], ['revised', 1_001_000_000, 1_000_000]);
  assert.equal(revised.detail, "BEA's release of 2031-01-30 gives this fiscal year's GDP as 1001000000.00; its release of 2030-12-20 gave 1000000000.00, a change of +0.10%.");
  // +240 million in one quarter: the mean rises 6%, more than BEA revises a year.
  assert.equal(two('1,240').status, 'fail');
  // The release before without the year's four quarters: not run, saying so.
  assert.match(gdp([release('2030-12-20', { '2029Q4': '1,000' }), release('2031-01-30', fy2030('1,000'))])[0].detail, /^BEA's release of 2030-12-20, the one before, had 1 of the 4 quarters of this fiscal year\.$/);
  assert.equal(gdp([])[0].detail, `${SOURCES.bea_nipa.title} was not downloaded.`);
  assert.equal(TOLERANCE.gdp_revision_share, 0.05);
});

// ---- OMB's Historical Tables and Public Budget Database (made-up edition: test/omb-fixture.mjs) ----

const ombOf = (options = {}, { entities = [], gdp = new Map() } = {}) => {
  const e = ombEdition(options);
  return { edition: EDITION, tables: readTables(e.tables), database: { outlays: e.database.outlays, budauth: e.database.budauth, receipts: e.database.receipts }, entities, gdp };
};
// The fixture's year (fiscal year 2030) with the debt held by the public as Table 6 gives it.
const withDebt = { ...year, figures: { ...year.figures, ...table6Figures(table6(), DATE) } };
const runOmb = (options, more, years = [withDebt]) => ombChecks({ years, omb: ombOf(options, more) });
const OMB_RULES = ['internal.omb.receipts_parts', 'internal.omb.functions_parts', 'internal.omb.balance', 'cross_table.omb.totals', 'cross_table.omb.functions_3_2', 'cross_table.omb.ratio_1_2', 'internal.omb.pbd_functions', 'internal.omb.pbd_subfunctions', 'internal.omb.pbd_budget_authority'];
const of = (r, id) => r.filter((x) => x.check_id === id);
/** Change one cell of a made-up table: the row whose column A is `label`, column `col`, to `text`. */
const cell = (name, label, col, text) => ({ change: (n, rows) => (n === name ? rows.map((r) => (r.cells.A === label ? { ...r, cells: { ...r.cells, [col]: text } } : r)) : rows) });

test('OMB: an edition that agrees with itself passes every check of it against itself, in every year it covers', () => {
  const r = runOmb();
  for (const id of OMB_RULES) {
    const list = of(r, id);
    assert.ok(list.length > 0, `${id} was not recorded`);
    assert.deepEqual(list.filter((x) => x.status !== 'pass').map((x) => [x.fiscal_year, x.status, x.detail]), [], id);
  }
  // One result per year: from 1940 or the table's first year, whichever is later, to OMB's last actual year (2030).
  assert.deepEqual(of(r, 'cross_table.omb.ratio_1_2').map((x) => x.fiscal_year), [2029, 2030]);
  assert.deepEqual(of(r, 'internal.omb.pbd_subfunctions').map((x) => x.fiscal_year), Array.from({ length: 16 }, (_, i) => 2015 + i));
  // The estimate year (2031) is never checked as actual.
  assert.equal(r.some((x) => x.fiscal_year === 2031), false);
});

test('OMB: each rule fails when the table it reads disagrees, naming what differs', () => {
  const failing = (options, id, fy = 2030) => of(runOmb(options), id).find((x) => x.fiscal_year === fy);
  // A type of receipt off its total by more than $5 million.
  assert.equal(failing(cell('2.1', '2030', 'B', '6.0005001'), 'internal.omb.receipts_parts').status, 'fail');
  // A function off by $11 million: the functions no longer add up to the total, and Table 3.2 no longer agrees.
  const fn = cell('3.1', 'Energy', 'C', '11.00001');
  assert.equal(failing(fn, 'internal.omb.functions_parts').status, 'fail');
  assert.match(failing(fn, 'cross_table.omb.functions_3_2').detail, /^1 of 20 differ by more than \$1,000,000: 270 Energy: Table 3\.1 /);
  assert.match(failing(fn, 'internal.omb.pbd_functions').detail, /270 Energy/);
  // Receipts minus outlays off the surplus or deficit; Table 3.1's total off Table 1.1's.
  assert.equal(failing(cell('1.1', '2030', 'D', '5'), 'internal.omb.balance').status, 'fail');
  assert.equal(failing(cell('3.1', 'Total, Federal outlays', 'C', '0.001006'), 'cross_table.omb.totals').status, 'fail');
  // An account of the database off its subfunction in Table 3.2, and budget authority off Table 5.1.
  const account = (name) => ({ change: (n, rows) => (n === name ? rows.map((r) => (r.cells.I === '271' ? { ...r, cells: { ...r.cells, [Object.keys(r.cells).find((k) => r.cells[k] && rows[0].cells[k] === '2030')]: '2000' } } : r)) : rows) });
  assert.match(failing(account('outlays'), 'internal.omb.pbd_subfunctions').detail, /271 Energy, the only subfunction: Table 3\.2 \$10\.00, accounts \$2,000,000\.00/);
  assert.equal(failing(account('budauth'), 'internal.omb.pbd_budget_authority').status, 'fail');
});

test('OMB: a year read against the wrong year of GDP fails the check of Table 1.2, though every amount is right', () => {
  // Table 10.1's two actual years given each other's GDP: every amount still adds up, but each share is now wrong.
  const swapped = { change: (n, rows) => (n === '10.1' ? rows.map((r) => (r.cells.A === '2029' ? { ...r, cells: { ...r.cells, B: units(8050, 9) } } : r.cells.A === '2030' ? { ...r, cells: { ...r.cells, B: units(7049, 9) } } : r)) : rows) };
  const r = runOmb(swapped);
  assert.deepEqual(of(r, 'cross_table.omb.ratio_1_2').map((x) => x.status), ['fail', 'fail']);
  assert.match(of(r, 'cross_table.omb.ratio_1_2')[1].detail, /^receipts: Table 1\.2 gives 10, Table 1\.1 \/ Table 10\.1 gives 11\.420; /);
  for (const id of OMB_RULES.filter((id) => id !== 'cross_table.omb.ratio_1_2')) assert.deepEqual(of(r, id).filter((x) => x.status !== 'pass'), [], id);
  // A share Table 1.2 prints as "*" (0.05 percent or less) is held to zero within the same 0.05 points.
  assert.equal(TOLERANCE.omb_ratio_points, 0.05);
});

test('OMB: an amount under "Allowances" in an actual year stops the build; in an estimate year it is allowed', () => {
  assert.throws(() => runOmb(cell('3.1', 'Allowances', 'C', '-1')), /"Allowances" has an amount, -1, in 2030, an actual year/);
  assert.doesNotThrow(() => runOmb(cell('3.1', 'Allowances', 'D', '-1')));
});

test('OMB against Treasury: each total, type of receipt, purpose and the debt agree within $3 million, or fail', () => {
  const r = runOmb();
  const y2030 = r.filter((x) => x.kind === 'compilation' && x.fiscal_year === 2030);
  // The fixture's statement has three types of receipt and four purposes; every other one is recorded as not run, saying why.
  assert.deepEqual(y2030.filter((x) => x.status === 'pass').map((x) => x.check_id).sort(), ['compilation.omb.balance', 'compilation.omb.debt_public', 'compilation.omb.function.energy', 'compilation.omb.function.national_defense', 'compilation.omb.function.social_security', 'compilation.omb.function.undistributed_offsetting_receipts', 'compilation.omb.outlays', 'compilation.omb.receipts', 'compilation.omb.receipts.estate_and_gift_taxes', 'compilation.omb.receipts.individual_income_taxes', 'compilation.omb.receipts.social_insurance_and_retirement_receipts']);
  assert.ok(y2030.filter((x) => x.status === 'skipped' && x.check_id !== 'compilation.omb.fed_holdings').every((x) => /has no line OpenGov names/.test(x.detail)));
  assert.equal(y2030.find((x) => x.check_id === 'compilation.omb.fed_holdings').detail, 'Table OFS-2 of the Treasury Bulletin was not downloaded.');
  // Years without a September statement saved are recorded as not run.
  assert.equal(of(r, 'compilation.omb.receipts').find((x) => x.fiscal_year === 2029).detail, 'No September statement of fiscal year 2029 is saved, so there is no Treasury figure for the whole year.');
  // From 2015, or OMB's first year when that is later (2029 in this made-up edition).
  assert.deepEqual(of(r, 'compilation.omb.receipts').map((x) => x.fiscal_year), [2029, 2030]);
  // $2 million is within OMB's rounding; $4 million is not.
  const at = (text) => of(runOmb(cell('1.1', '2030', 'B', text)), 'compilation.omb.receipts').find((x) => x.fiscal_year === 2030);
  assert.equal(at('2.000805').status, 'pass');
  assert.deepEqual([at('4.000805').status, at('4.000805').diff], ['fail', -4_000_000]);
  assert.equal(TOLERANCE.omb_compilation, 3_000_000);
});

test('OMB against Treasury: a part is Treasury\'s as the next September statement restates it, else the year\'s own', () => {
  // The September 2031 statement restates 2030's energy from 10.00 to 12.00; OMB has 12.00.
  const next = nextYear({ O3: { prior_fytd_rcpt_outly_amt: '12.00' } });
  const r = runOmb(cell('3.1', 'Energy', 'C', units(12, 6)), {}, [withDebt, { ...next, complete: true }]);
  const energy = of(r, 'compilation.omb.function.energy').find((x) => x.fiscal_year === 2030);
  assert.deepEqual([energy.status, energy.ours], ['pass', 12]);
  assert.match(energy.compared_with, /Ours: Treasury's statement of 2031-09-30, prior-year column, \$12\.00\.$/);
  // Without it, the year's own September figure (10.00) is used, and fails against OMB's 12.00 only beyond $3 million: here it passes.
  assert.match(of(runOmb(), 'compilation.omb.function.energy').find((x) => x.fiscal_year === 2030).compared_with, /Ours: Treasury's statement of 2030-09-30, \$10\.00\.$/);
});

test('OMB against Treasury: the receipts and outlays of the entities that do not bank with Treasury are added, as listed', () => {
  // OMB counts an entity's $5 million of receipts and $4 million of outlays that Treasury's statement does not.
  const entity = { receipts: { 2030: 5_000_000 }, outlays: { 2030: 4_000_000 } };
  const omb = (text) => ({ entity, ...cell('1.1', '2030', 'B', text) });
  const withEntity = (list) => of(runOmb(omb(units(805 + 5_000_000, 6)), { entities: list }), 'compilation.omb.receipts').find((x) => x.fiscal_year === 2030);
  assert.equal(withEntity([]).status, 'fail');
  const listed = withEntity([ENTITY]);
  assert.deepEqual([listed.status, listed.ours], ['pass', 5_000_805]);
  assert.match(listed.compared_with, /plus \$5,000,000\.00 received by the budget entity that does not bank with Treasury/);
});

test('OMB: the Federal Reserve\'s holdings, worked out from OFS-2 and Debt to the Penny, are held to Table 7.1 within $0.1 billion', () => {
  // The quarter ending 30 September 2029 in fixture.mjs: OFS-2 gives 1,200.0 billion for the Federal Reserve and government accounts.
  const penny = [{ record_date: '2029-09-28', intragov_hold_amt: '700000000000.00', debt_held_public_amt: '1', tot_pub_debt_out_amt: '1' }];
  const fed = (dollars) => ombChecks({ years: [withDebt], omb: ombOf({ change: (n, rows) => (n === '7.1' ? rows.map((r) => (r.cells.A === '2029' ? { ...r, cells: { ...r.cells, E: units(dollars, 6) } } : r)) : rows) }), ofs2: OFS2, pennyFyEnd: penny }).find((x) => x.check_id === 'compilation.omb.fed_holdings' && x.fiscal_year === 2029);
  assert.deepEqual([fed(500_000_000_000).status, fed(500_000_000_000).ours], ['pass', 500_000_000_000]);
  assert.equal(fed(500_050_000_000).status, 'pass');
  assert.equal(fed(500_200_000_000).status, 'fail');
  assert.match(fed(500_000_000_000).compared_with, /minus Debt to the Penny's intragovernmental holdings on 2029-09-28/);
});

test('BEA\'s GDP against OMB\'s Table 10.1: within $50 million passes, up to 5% is BEA\'s revision, beyond is a failure', () => {
  const gdp = (dollars) => of(runOmb({}, { gdp: new Map([[2030, BigInt(Math.round(dollars * 100))]]) }), 'external.gdp_omb');
  // One result per year Table 10.1 has from 1948: OpenGov has no GDP of its own for 2029 here, so that year is not run.
  assert.deepEqual(gdp(8050).map((x) => [x.fiscal_year, x.status]), [[2029, 'skipped'], [2030, 'pass']]);
  assert.equal(gdp(8050)[0].detail, 'OpenGov has no GDP from BEA for every quarter of this fiscal year.');
  // Table 10.1's 8,050 dollars (written in billions) against BEA's: these made-up amounts are tiny, so pick shares of them.
  const big = (bea, omb) => of(ombChecks({ years: [], omb: ombOf(cell('10.1', '2030', 'B', units(omb, 9)), { gdp: new Map([[2030, BigInt(bea * 100)]]) }) }), 'external.gdp_omb').find((x) => x.fiscal_year === 2030);
  assert.equal(big(30_000_040_000_000, 30_000_000_000_000).status, 'pass');
  assert.deepEqual([big(30_300_000_000_000, 30_000_000_000_000).status, big(30_300_000_000_000, 30_000_000_000_000).detail.endsWith('a difference of +1.00%.')], ['revised', true]);
  assert.equal(big(32_000_000_000_000, 30_000_000_000_000).status, 'fail');
});

test('OMB: a check whose files are not all saved is recorded once as not run, naming them', () => {
  const omb = ombOf();
  delete omb.tables['7.1'];
  omb.database.receipts = null;
  const r = ombChecks({ years: [withDebt], omb });
  const notRun = r.filter((x) => x.fiscal_year === null);
  assert.deepEqual(notRun.map((x) => x.check_id).sort(), ['compilation.omb.balance', 'compilation.omb.debt_public', 'compilation.omb.fed_holdings', 'compilation.omb.receipts', 'compilation.omb.receipts.miscellaneous_receipts']);
  assert.equal(notRun.find((x) => x.check_id === 'compilation.omb.balance').detail, 'Not run: the receipts file of the Public Budget Database of the Budget for Fiscal Year 2031 is not saved.');
  assert.ok(notRun.every((x) => x.status === 'skipped'));
  // Without Table 1.1 (which gives OMB's last actual year) nothing about OMB is run.
  delete omb.tables['1.1'];
  assert.ok(ombChecks({ years: [withDebt], omb }).every((x) => x.fiscal_year === null && x.status === 'skipped'));
});

test('a grouped known discrepancy turns each matching year known, and reopens when either amount of that year changes', () => {
  const r = runOmb(cell('1.1', '2030', 'B', '4.000805'));
  const failed = of(r, 'compilation.omb.receipts').find((x) => x.fiscal_year === 2030);
  const entry = (ours, theirs) => ({ check_id: 'compilation.omb.receipts', edition: EDITION, years: { 2029: { ours: '1.00', theirs: '2.00' }, 2030: { ours, theirs } }, explanation: 'Cause not found.', cause_found: false, added: '2026-12-04' });
  const run = (known) => validate({ years: [withDebt], omb: ombOf(cell('1.1', '2030', 'B', '4.000805')), known }).find((x) => x.check_id === 'compilation.omb.receipts' && x.fiscal_year === 2030);
  assert.equal(failed.status, 'fail');
  const known = run([entry('805.00', '4000805.00')]);
  assert.deepEqual([known.status, known.detail], ['known', 'Cause not found.']);
  assert.equal(run([entry('805.01', '4000805.00')]).status, 'fail');
  assert.equal(run([entry('805.00', '4000805.01')]).status, 'fail');
  // The grouped form gives one entry per year; a year given twice for a check, or an amount not as text, is refused.
  assert.deepEqual(expandKnown([entry('1', '2')]).map((k) => [k.fiscal_year, k.check_id, k.ours]), [[2029, 'compilation.omb.receipts', '1.00'], [2030, 'compilation.omb.receipts', '1']]);
  assert.throws(() => expandKnown([entry('1', '2'), { fiscal_year: 2030, check_id: 'compilation.omb.receipts', ours: '1', theirs: '2', explanation: 'x' }]), /fiscal year 2030 of compilation\.omb\.receipts is recorded twice/);
  assert.throws(() => expandKnown([{ ...entry('1', '2'), years: { 2030: { ours: 1, theirs: '2' } } }]), /must give both amounts as text/);
});

// ---- CBO's baseline: the first, actual year of each vintage against Treasury's totals ----

/** A made-up vintage whose first year is the fixture's 2030: receipts, outlays and the deficit in billions, as CBO writes them. */
function cboVintage({ receipts = '0.000000805', outlays = '0.000001005', balance = '-0.0000002' } = {}) {
  const first = { proj_rev_total: receipts, proj_outlays_total: outlays, proj_deficit_total: balance };
  return SERIES.flatMap(([, variable]) => Array.from({ length: 11 }, (_, i) => ({ date: `FY${2030 + i}`, variable, value: i === 0 && first[variable] ? first[variable] : '1.5' })));
}
const cboOf = (rows, { commit = 'c'.repeat(40), other } = {}) => ({ commit, vintages: [{ vintage: '2029-01', raw_path: 'data/raw/cbo_baseline/2029-01.json', file: rows ? { url: 'u', request: { commit }, rows } : null, ...(other ? { other_commit: other } : {}) }] });
const cboRun = (rows, years = [year], more) => cboChecks({ years, cbo: cboOf(rows, more) });

test('CBO: the first year of a vintage, an actual year, agrees with Treasury\'s three totals within $1 million, CBO\'s rounding, or fails', () => {
  const r = cboRun(cboVintage());
  assert.deepEqual(r.map((x) => [x.fiscal_year, x.check_id, x.kind, x.status, x.ours, x.theirs]), [
    [2030, 'compilation.cbo.2029-01.receipts', 'compilation', 'pass', 805, 805],
    [2030, 'compilation.cbo.2029-01.outlays', 'compilation', 'pass', 1005, 1005],
    [2030, 'compilation.cbo.2029-01.balance', 'compilation', 'pass', -200, -200],
  ]);
  assert.match(r[0].compared_with, /^CBO, 10-Year Budget Projections, baseline of January 2029 \(US-CBO\/cbo-data at commit ccccccc, saved as data\/raw\/cbo_baseline\/2029-01\.json\): proj_rev_total, FY2030, 0\.000000805 billion dollars, published to \$0\.001 billion\. Ours: Treasury's receipts \(statement of 2030-09-30\), \$805\.00\.$/);
  // $1 million (one unit of CBO's last digit) is within it; a cent more is not. CBO's floating-point digits round to the cent.
  const receipts = (text) => cboRun(cboVintage({ receipts: text }))[0];
  assert.deepEqual([receipts('0.001000805').status, receipts('0.001000805').diff], ['pass', -1_000_000]);
  assert.deepEqual([receipts('0.00100080600001').status, receipts('0.00100080600001').diff], ['fail', -1_000_001]);
  assert.equal(receipts('0.0000008049999999').status, 'pass');
  assert.equal(TOLERANCE.cbo_actual, 1_000_000);
});

test('CBO: Treasury\'s total as last revised is the one compared, where a later statement has revised it', () => {
  // A later statement revised 2030's outlays up by $2 million, more than CBO's rounding: CBO's figure is the September one.
  const revised = { ...year, figures: { ...year.figures, 'outlays.total_latest': withCents({ id: 'outlays.total_latest', value: 2_001_005, date: '2031-09-30' }, { value: 200_100_500n, prior: null }) } };
  const [, outlays, balance] = cboRun(cboVintage(), [revised]);
  assert.deepEqual([outlays.status, outlays.ours, outlays.diff], ['fail', 2_001_005, 2_000_000]);
  assert.match(outlays.compared_with, /Ours: Treasury's outlays \(statement of 2031-09-30, as last revised\), \$2,001,005\.00\.$/);
  // The balance has no revised figure here: the September statement's is compared.
  assert.match(balance.compared_with, /Ours: Treasury's surplus or deficit \(statement of 2030-09-30\), -\$200\.00\.$/);
});

test('CBO: a vintage not saved at the pinned commit, or whose first year has no September statement, is recorded as not run, saying why', () => {
  const notSaved = cboRun(null);
  assert.deepEqual(notSaved.map((x) => [x.fiscal_year, x.check_id, x.status, x.detail]), ['receipts', 'outlays', 'balance'].map((k) => [null, `compilation.cbo.2029-01.${k}`, 'skipped', 'Not run: data/raw/cbo_baseline/2029-01.json is not saved.']));
  const elsewhere = cboChecks({ years: [year], cbo: { ...cboOf(null, { other: 'd'.repeat(40) }) } });
  assert.match(elsewhere[0].detail, /^Not run: the saved file, data\/raw\/cbo_baseline\/2029-01\.json, was downloaded at commit ddddddd, not the commit OpenGov reads \(CBO_COMMIT, ccccccc\); the next update downloads it at that commit\.$/);
  const inProgress = cboRun(cboVintage(), [{ ...year, complete: false }]);
  assert.deepEqual(inProgress.map((x) => [x.fiscal_year, x.status, x.ours, x.detail]), Array(3).fill([2030, 'skipped', null, 'No September statement of fiscal year 2030 is saved, so there is no Treasury figure for the whole year.']));
  // A saved file that is not a whole vintage stops the build (the download refuses one): it is never read in part.
  assert.throws(() => cboRun(cboVintage().filter((r) => r.date !== 'FY2035')), /has no value for FY2035/);
});

test('CBO: a known discrepancy keeps a vintage\'s check known only while both amounts are the ones looked at', () => {
  const rows = cboVintage({ outlays: '0.0201' });
  const entry = (ours, theirs) => ({ check_id: 'compilation.cbo.2029-01.outlays', vintage: '2029-01', years: { 2030: { ours, theirs } }, explanation: 'Cause not found.', cause_found: false, added: '2026-12-04' });
  const run = (known) => validate({ years: [year], cbo: cboOf(rows), known }).find((x) => x.check_id === 'compilation.cbo.2029-01.outlays');
  assert.equal(run([]).status, 'fail');
  assert.equal(run([entry('1005.00', '20100000.00')]).status, 'known');
  assert.equal(run([entry('1005.00', '20100000.01')]).status, 'fail');
  assert.equal(run([entry('1005.01', '20100000.00')]).status, 'fail');
});

test('cross_dataset.h15.yields: for each fiscal year, every Treasury yield both publish equals H.15\'s to the hundredth, the values only one publishes counted and not compared; cross_dataset.h41.fed_holdings: H.4.1 on a 30 September that is a Wednesday, within $0.1 billion, and each other year recorded as not run', () => {
  const yields = [{ key: '2015', file: { rows: [
    { date: '2015-09-29', tenor: '3 Mo', text: '0.01' }, { date: '2015-09-29', tenor: '2 Yr', text: '0.64' }, { date: '2015-09-29', tenor: '10 Yr', text: '2.10' },
    { date: '2015-09-30', tenor: '3 Mo', text: '' }, { date: '2015-09-30', tenor: '10 Yr', text: '2.06' },
    { date: '2015-10-01', tenor: '10 Yr', text: '2.05' },
  ] } }];
  const h15 = { rows: [
    { series: 'RIFLGFCM03_N.B', date: '2015-09-29', text: '0.01' }, { series: 'RIFLGFCY02_N.B', date: '2015-09-29', text: '0.64' }, { series: 'RIFLGFCY10_N.B', date: '2015-09-29', text: '2.10' },
    { series: 'RIFLGFCM03_N.B', date: '2015-09-30', text: '0.00' }, { series: 'RIFLGFCY10_N.B', date: '2015-09-30', text: 'ND' },
    { series: 'RIFLGFCY10_N.B', date: '2015-10-01', text: '2.05' },
  ] };
  const holdings = (cents) => [2014, 2015].map((y) => Object.defineProperty({ end_of_month: `${y}-09-30`, value: Number(cents) / 100 }, 'cents', { value: { value: cents } }));
  const h41 = { rows: [{ series: 'RESPPALGUM_N.WW', date: '2015-09-30', text: '2461948' }, { series: 'RESPPA_N.WW', date: '2015-09-30', text: '4486000' }] };
  const check = (id, fy, list) => list.find((v) => v.check_id === id && v.fiscal_year === fy);
  const out = fedChecks({ files: { H15: h15, H41: h41 }, yields, holdings: holdings(246192953186348n) });
  // FY2015: 4 values both publish agree; Treasury's 10-year of 30 September has no H.15 value, and H.15's 3-month that day has no
  // Treasury value. FY2016 begins 1 October.
  assert.deepEqual([check('cross_dataset.h15.yields', 2015, out).status, check('cross_dataset.h15.yields', 2015, out).detail], ['pass', 'All 3 values both publish agree. Not compared: 1 value(s) Treasury publishes and H.15 does not (yet); 1 value(s) H.15 publishes and Treasury does not.']);
  assert.equal(check('cross_dataset.h15.yields', 2016, out).status, 'pass');
  // 2015's year-end is a Wednesday: H.4.1's Treasury securities, in millions, against OpenGov's, within $0.1 billion; 2014's is not.
  const w = check('cross_dataset.h41.fed_holdings', 2015, out);
  assert.deepEqual([w.status, w.ours, w.theirs, w.diff, w.tolerance], ['pass', 2461929531863.48, 2461948000000, -18468136.52, 100_000_000]);
  assert.deepEqual([check('cross_dataset.h41.fed_holdings', 2014, out).status, check('cross_dataset.h41.fed_holdings', 2014, out).compared_with], ['skipped', 'H.4.1 Factors Affecting Reserve Balances (30 September 2014 was a Tuesday)']);
  // A hundredth apart fails, naming the day; more than $0.1 billion apart fails.
  const off = fedChecks({ files: { H15: { rows: h15.rows.map((r) => (r.date === '2015-09-29' && r.series === 'RIFLGFCY02_N.B' ? { ...r, text: '0.65' } : r)) }, H41: h41 }, yields, holdings: holdings(246180000000000n) });
  assert.deepEqual([check('cross_dataset.h15.yields', 2015, off).status, check('cross_dataset.h15.yields', 2015, off).detail.split('.')[0]], ['fail', '1 of the 3 values both publish differ: 2 Yr on 2015-09-29, Treasury 0']);
  assert.match(check('cross_dataset.h15.yields', 2015, off).detail, /2 Yr on 2015-09-29, Treasury 0\.64, H\.15 0\.65/);
  assert.equal(check('cross_dataset.h41.fed_holdings', 2015, off).status, 'fail');
  // A difference a person has looked at is recorded in known-discrepancies.json with each side's values as printed ("<day>
  // <maturity> <value>"): it is then known, with the explanation, while both sides still print exactly those; a change in either
  // reopens it as a failure, saying what was recorded.
  const offFed = { files: { H15: { rows: h15.rows.map((r) => (r.date === '2015-09-29' && r.series === 'RIFLGFCY02_N.B' ? { ...r, text: '0.65' } : r)) } }, yields, holdings: null };
  const entry = (ours, theirs) => ({ fiscal_year: 2015, check_id: 'cross_dataset.h15.yields', ours, theirs, explanation: 'The Board corrected its 2-year yield of 29 September 2015 after Treasury published.', added: '2030-01-01' });
  const withKnown = (known) => check('cross_dataset.h15.yields', 2015, validate({ years: [], fed: offFed, known }));
  assert.deepEqual([withKnown([entry('2015-09-29 2 Yr 0.64', '2015-09-29 2 Yr 0.65')]).status, withKnown([entry('2015-09-29 2 Yr 0.64', '2015-09-29 2 Yr 0.65')]).detail], ['known', 'The Board corrected its 2-year yield of 29 September 2015 after Treasury published.']);
  for (const [ours, theirs] of [['2015-09-29 2 Yr 0.64', '2015-09-29 2 Yr 0.66'], ['2015-09-29 2 Yr 0.63', '2015-09-29 2 Yr 0.65'], ['2015-09-29 3 Mo 0.64', '2015-09-29 3 Mo 0.65']]) {
    const r = withKnown([entry(ours, theirs)]);
    assert.equal(r.status, 'fail', `${ours} / ${theirs}`);
    assert.match(r.detail, new RegExp(`recorded for this check in known-discrepancies\\.json when the two amounts were ${ours} and ${theirs}\\. At least one has changed since`));
  }
  // An entry for another year, or a year that agrees, is not used; a year's texts are off the export.
  assert.equal(withKnown([{ ...entry('2015-09-29 2 Yr 0.64', '2015-09-29 2 Yr 0.65'), fiscal_year: 2016 }]).status, 'fail');
  assert.equal(check('cross_dataset.h15.yields', 2016, validate({ years: [], fed: offFed, known: [{ ...entry('x', 'y'), fiscal_year: 2016 }] })).status, 'pass');
  assert.equal(JSON.stringify(check('cross_dataset.h15.yields', 2015, off)).includes('2015-09-29 2 Yr 0.65'), false);
  // Not saved: every year recorded, not run, saying so.
  const none = fedChecks({ files: {}, yields, holdings: holdings(1n) });
  assert.deepEqual(none.map((v) => [v.check_id, v.fiscal_year, v.status]), [['cross_dataset.h15.yields', 2015, 'skipped'], ['cross_dataset.h15.yields', 2016, 'skipped'], ['cross_dataset.h41.fed_holdings', 2014, 'skipped'], ['cross_dataset.h41.fed_holdings', 2015, 'skipped']]);
  assert.ok(none.every((v) => / was not downloaded\.$/.test(v.detail)));
  // An H.4.1 Wednesday the Board gives no value for is not run.
  const na = fedChecks({ files: { H41: { rows: [{ series: 'RESPPALGUM_N.WW', date: '2015-09-30', text: 'NA' }] } }, yields: [], holdings: holdings(1n) });
  assert.deepEqual([check('cross_dataset.h41.fed_holdings', 2015, na).status, check('cross_dataset.h41.fed_holdings', 2015, na).detail], ['skipped', 'H.4.1 gives no level for 30 September 2015 (it prints NA).']);
});
