import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validate, parseTable1, latestRestatement, summarize, skippedReasons, missingStates, stateDetailGaps, purposesWithoutPrograms, lostEntries, ENTRY, TOLERANCE } from '../src/validate.mjs';
import { STATES, STATE_FIPS, SOURCES } from '../src/sources.mjs';
import { year, nextYear } from './fixture.mjs';

// The miniature year from fixture.mjs: fiscal year 2030, receipts 805, outlays 1005, balance -200.
let line = 0;
const t1row = (desc, rcpt = 'null', outly = 'null', dfct = 'null') => ({
  classification_desc: desc, src_line_nbr: String(++line),
  current_month_gross_rcpt_amt: rcpt, current_month_gross_outly_amt: outly, current_month_dfct_sur_amt: dfct,
});
const table1 = (fyA, a, fyB, b) => [t1row(`FY ${fyA}`), t1row('October', '1', '1', '0'), t1row('Year-to-Date', ...a), t1row(`FY ${fyB}`), t1row('Year-to-Date', ...b)];

const SAME = table1(2029, ['700.00', '900.00', '200.00'], 2030, ['805.00', '1005.00', '200.00']);
const LATER_UNCHANGED = table1(2030, ['805.00', '1005.00', '200.00'], 2031, ['50.00', '60.00', '10.00']);
const LATER_REVISED = table1(2030, ['805.00', '1015.00', '210.00'], 2031, ['50.00', '60.00', '10.00']);
// The September statement of the next year: fiscal year 2030 again, then 2031 (the fixture's amounts).
const NEXT_SEPTEMBER = table1(2030, ['805.00', '1005.00', '200.00'], 2031, ['805.00', '1005.00', '200.00']);
const fredRows = (v) => [{ observation_date: '2030-09-30', value: v }];
const FRED_OK = { FYFR: fredRows('0.000805'), FYONET: fredRows('0.001005'), FYFSD: fredRows('-0.0002') };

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
  const r = validate({ years: [year, nextYear()], table1: new Map([['2030-09-30', SAME], ['2031-09-30', NEXT_SEPTEMBER]]), fred: FRED_OK });
  const mine = r.filter((x) => x.fiscal_year === 2030);
  assert.deepEqual(summarize(mine), { pass: mine.length, fail: 0, revised: 0, known: 0, skipped: 0 });
  for (const kind of ['internal', 'cross_table', 'revision', 'external']) assert.ok(mine.some((x) => x.kind === kind), kind);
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
  const later = (outlays, deficit) => new Map([['2030-09-30', SAME], ['2030-10-31', table1(2030, ['805.00', outlays, deficit], 2031, ['50.00', '60.00', '10.00'])]]);
  assert.equal(by(validate({ years: [year], table1: later('1015.05', '210.05') }), 'revision.outlays').status, 'revised');
  const r = validate({ years: [year], table1: later('1015.06', '210.06') });
  assert.equal(by(r, 'revision.outlays').status, 'fail');
  assert.match(by(r, 'revision.outlays').detail, /more than 1% of the year's total spending \(10\.05\)/);
  assert.equal(by(r, 'revision.balance').status, 'fail');
  assert.equal(by(r, 'revision.receipts').status, 'pass');
  // Receipts cut in half in a later statement, as a damaged file might have them.
  const halved = validate({ years: [year], table1: new Map([['2030-09-30', SAME], ['2030-10-31', table1(2030, ['402.50', '1005.00', '200.00'], 2031, ['50.00', '60.00', '10.00'])]]) });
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
  const unread = validate({ years: [year, nextYear()], table1: new Map([['2030-09-30', SAME]]) }).filter((x) => x.fiscal_year === 2030 && /^(revision|latest)\./.test(x.check_id));
  assert.deepEqual(unread.map((x) => [x.status, x.detail]), Array.from({ length: 7 }, () => ['skipped', 'Table 1 of the later statement, dated 2031-09-30, was not downloaded.']));
  assert.deepEqual(none.filter((x) => /^(revision|latest)\./.test(x.check_id)).map((x) => x.detail), Array.from({ length: 7 }, () => 'No later statement covering this year has been published yet.'));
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

test('the newest statement that still covers the year is the one used', () => {
  const t = new Map([['2030-09-30', SAME], ['2030-10-31', LATER_UNCHANGED], ['2031-09-30', LATER_REVISED], ['2032-09-30', table1(2031, ['1', '1', '0'], 2032, ['1', '1', '0'])]]);
  const re = latestRestatement(t, 2030, '2030-09-30');
  assert.equal(re.date, '2031-09-30');
  assert.equal(re.totals.outlays, 1015);
  assert.equal(latestRestatement(t, 2030, '2031-09-30'), null);
});

test('FRED: agreement passes, disagreement fails, a missing year or series is recorded as not run', () => {
  const off = validate({ years: [year], fred: { ...FRED_OK, FYONET: fredRows('2.5') } });
  assert.equal(by(off, 'external.fred_FYFR').status, 'pass');
  assert.equal(by(off, 'external.fred_FYONET').status, 'fail');
  const notYet = validate({ years: [year], fred: { FYFR: [{ observation_date: '2029-09-30', value: '1' }] } });
  assert.equal(by(notYet, 'external.fred_FYFR').status, 'skipped');
  assert.match(by(notYet, 'external.fred_FYFR').detail, /not published/);
  assert.match(by(notYet, 'external.fred_FYONET').detail, /could not be downloaded/);
});

test('FRED’s annual totals must match to the cent', () => {
  // FRED gives millions to ten decimal places. 805.00 is 0.000805 million; 805.01 is not.
  const r = validate({ years: [year], fred: { ...FRED_OK, FYFR: fredRows('0.0008050100') } });
  assert.equal(by(r, 'external.fred_FYFR').status, 'fail');
  assert.equal(by(r, 'external.fred_FYFR').cents.diff, -1n);
  // Digits below a cent round away, as they do in the real series (for example 3248723.2009157301).
  assert.equal(by(validate({ years: [year], fred: { ...FRED_OK, FYFR: fredRows('0.0008050001') } }), 'external.fred_FYFR').status, 'pass');
});

const debtRow = (fiscal_year, record_date, amount = '5000000000000.00') => ({ fiscal_year, record_date, amount });

test('year-end debt is checked against Debt to the Penny and FRED', () => {
  const debt = [debtRow(2030, '2030-09-30')];
  const ok = validate({ years: [], debt, pennyFyEnd: [{ record_date: '2030-09-30', tot_pub_debt_out_amt: '5000000000000.00' }], fred: { GFDEBTN: [{ observation_date: '2030-07-01', value: '5000000.4' }] } });
  assert.deepEqual(ok.map((r) => [r.check_id, r.status]), [['cross_dataset.debt_to_penny', 'pass'], ['external.fred_GFDEBTN', 'pass']]);
  const bad = validate({ years: [], debt, pennyFyEnd: [{ record_date: '2030-09-30', tot_pub_debt_out_amt: '5000000000018.00' }] });
  assert.equal(bad[0].status, 'fail');
  assert.equal(bad[0].diff, -18);
});

test('FRED’s debt figure may differ by one of its own units, a million dollars, and no more', () => {
  assert.equal(TOLERANCE.fred_debt, 1_000_000);
  const fredDebt = (amount) => by(validate({ years: [], debt: [debtRow(2030, '2030-09-30', amount)], fred: { GFDEBTN: [{ observation_date: '2030-07-01', value: '5000000' }] } }), 'external.fred_GFDEBTN');
  assert.equal(fredDebt('5000001000000.00').status, 'pass');
  assert.equal(fredDebt('5000001000000.01').status, 'fail');
  assert.equal(fredDebt('4999999000000.00').status, 'pass');
  // The old tolerance, 0.05% of the debt, let a billion dollars through here.
  assert.equal(fredDebt('5001000000000.00').status, 'fail');
  assert.equal(fredDebt('5001000000000.00').tolerance, 1_000_000);
});

test('every year-end debt figure gets both checks, run or recorded as not run with the reason', () => {
  const debt = [debtRow(1950, '1950-06-30'), debtRow(1989, '1989-09-29'), debtRow(2023, '2023-09-30'), debtRow(2024, '2024-09-30'), debtRow(2026, '2026-09-30')];
  const pennyFyEnd = [{ record_date: '2024-09-30', tot_pub_debt_out_amt: '5000000000000.00' }];
  const fred = { GFDEBTN: [{ observation_date: '1989-07-01', value: '5000000' }, { observation_date: '2023-07-01', value: '5000000' }, { observation_date: '2024-07-01', value: '5000000' }] };
  const r = validate({ years: [], debt, pennyFyEnd, fred });
  assert.equal(r.length, debt.length * 2);
  const of = (fy, id) => { const x = by(r, id, fy); return [x.status, x.detail]; };
  // Before either source begins.
  assert.equal(of(1950, 'cross_dataset.debt_to_penny')[0], 'skipped');
  assert.match(of(1950, 'cross_dataset.debt_to_penny')[1], /begins on 1 April 1993/);
  assert.equal(of(1950, 'external.fred_GFDEBTN')[0], 'skipped');
  assert.match(of(1950, 'external.fred_GFDEBTN')[1], /1977 on/);
  // Treasury dates the 1989 year-end 29 September, a Friday. FRED's quarter ending in September is still the one.
  assert.equal(of(1989, 'external.fred_GFDEBTN')[0], 'pass');
  assert.match(by(r, 'external.fred_GFDEBTN', 1989).compared_with, /observation 1989-07-01/);
  // 30 September 2023 was a Saturday. The saved file has neither it nor the Friday before.
  assert.equal(of(2023, 'cross_dataset.debt_to_penny')[0], 'skipped');
  assert.match(of(2023, 'cross_dataset.debt_to_penny')[1], /no entry for a Saturday/);
  assert.equal(by(r, 'cross_dataset.debt_to_penny', 2023).ours, 5000000000000);
  assert.equal(of(2024, 'cross_dataset.debt_to_penny')[0], 'pass');
  // FRED has not published the quarter yet.
  assert.deepEqual(of(2026, 'external.fred_GFDEBTN'), ['skipped', 'FRED has not published this quarter yet.']);
  assert.match(of(2026, 'cross_dataset.debt_to_penny')[1], /no entry for this day/);
  // With the year-end file missing altogether, the reason says so.
  const none = validate({ years: [], debt });
  assert.match(by(none, 'cross_dataset.debt_to_penny', 2024).detail, /was not downloaded/);
  assert.match(by(none, 'external.fred_GFDEBTN', 2024).detail, /could not be downloaded/);
  assert.equal(summarize(none).skipped, 10);
  assert.deepEqual(skippedReasons(none).map((s) => s.count).reduce((a, b) => a + b), 10);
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

test('FRED’s millions are turned into cents on their digits', () => {
  const debt = [debtRow(2025, '2025-09-30', '37637553494935.61')];
  const r = by(validate({ years: [], debt, fred: { GFDEBTN: [{ observation_date: '2025-07-01', value: '37637552.595557630' }] } }), 'external.fred_GFDEBTN');
  assert.deepEqual(r.cents, { ours: 3763755349493561n, theirs: 3763755259555763n, diff: 89937798n });
  assert.equal(r.diff, 899377.98);
  // What is reported is the amount that was compared, to the cent.
  assert.equal(r.theirs, 37637552595557.63);
  assert.equal(r.status, 'pass');
});

test('internal checks carry their cents too', () => {
  const r = validate({ years: [year] }).filter((x) => x.check_id.startsWith('internal.'));
  assert.equal(r.length, year.checks.length);
  assert.equal(r.length, 13);
  assert.deepEqual(r[0].cents, { ours: 80500n, theirs: 80500n, diff: 0n });
  assert.ok(r.every((x) => x.status === 'pass' && x.tolerance === 0));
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
  assert.deepEqual(lostEntries([{ observation_date: '1966-01-01' }, { observation_date: '1966-04-01' }], [{ observation_date: '1966-04-01' }], ENTRY.fred_GFDEBTN), ['1966-01-01']);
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
  // Every list the downloader saves has a key here, except the one-row file of the newest debt figure.
  assert.deepEqual(Object.keys(SOURCES).filter((id) => !ENTRY[id]), ['debt_to_penny']);
});
