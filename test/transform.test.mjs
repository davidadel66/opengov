import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildYear, debtFigure, debtFiscalYear, fiscalYearSpan, cleanName, slug } from '../src/transform.mjs';
import { toCents, unitsToCents, numberToCents, toDollars, centsText, verifyUrl, rawFile } from '../src/sources.mjs';
import { DATE, T9, T5, year } from './fixture.mjs';

const F = year.figures;

// A copy of the fixture rows with some replaced (by classification_id) and some added after a given row.
const patch = (rows, changes = {}, added = []) => {
  const out = rows.map((r) => (changes[r.classification_id] ? { ...r, ...changes[r.classification_id] } : r));
  for (const [after, row] of added) out.splice(out.findIndex((r) => r.classification_id === after) + 1, 0, { ...out[0], ...row });
  return out.map((r, i) => ({ ...r, src_line_nbr: String(i + 1) }));
};
const t5row = (id, parent, desc, amount, prior = amount, type = 'D') => ({ classification_id: id, parent_id: parent, classification_desc: desc, current_fytd_net_outly_amt: amount, prior_fytd_net_outly_amt: prior, data_type_cd: type, sequence_level_nbr: '3' });
const now = (amount) => ({ current_fytd_net_outly_amt: amount });

test('money strings convert to exact cents', () => {
  assert.equal(toCents('1051753969311.11'), 105175396931111n);
  assert.equal(toCents('-0.5'), -50n);
  assert.equal(toCents('7'), 700n);
  assert.equal(toCents('null'), null);
  assert.throws(() => toCents('1,000'));
  assert.throws(() => toCents('1.005'));
  // Sizes where a floating-point number of dollars cannot hold the cents, and beyond what one can hold at all.
  assert.equal(toCents('40822875319521.59'), 4082287531952159n);
  assert.equal(toCents('90071992547409.93'), 9007199254740993n);
  assert.equal(toCents('-92233720368547758.07'), -9223372036854775807n);
});

test('cents turn back into the same text, and into the nearest number of dollars', () => {
  assert.equal(centsText(4082287531952159n), '40822875319521.59');
  assert.equal(centsText(-5n), '-0.05');
  assert.equal(centsText(0n), '0.00');
  assert.equal(toDollars(105175396931111n), 1051753969311.11);
  assert.equal(toDollars(-50n), -0.5);
  assert.equal(toDollars(null), null);
});

test('amounts published in thousands or millions convert on their digits, rounding half away from zero', () => {
  assert.equal(unitsToCents('331000183', 3), 33100018300000n);
  assert.equal(unitsToCents('-12', 3), -1200000n);
  assert.equal(unitsToCents('37637552.595557630', 6), 3763755259555763n);
  assert.equal(unitsToCents('4918735.6447382495', 6), 491873564473825n);
  assert.equal(unitsToCents('0.000000005', 6), 1n);
  assert.equal(unitsToCents('-0.000000005', 6), -1n);
  assert.equal(unitsToCents('0.0000000049', 6), 0n);
  assert.equal(unitsToCents('1.005'), 101n);
  assert.throws(() => unitsToCents('X', 3));
});

test('a JSON number converts through its shortest decimal form', () => {
  assert.equal(numberToCents(2143180616255.03), 214318061625503n);
  assert.equal(numberToCents(1.005), 101n); // 1.005 * 100 is 100.49999999999999 in floating point
  assert.equal(numberToCents(-0.1), -10n);
  assert.equal(numberToCents(1e-7), 0n);
  assert.equal(numberToCents(null), null);
  assert.throws(() => numberToCents(NaN));
});

test('names are cleaned and slugged predictably', () => {
  assert.equal(cleanName('Total--Department of Defense--Military Programs'), 'Department of Defense – Military Programs');
  assert.equal(cleanName('Receipts:'), 'Receipts');
  assert.equal(slug('Education, Training & Jobs'), 'education_training_and_jobs');
});

test('a full fiscal year is recognised from the September statement', () => {
  assert.equal(year.fiscal_year, 2030);
  assert.equal(year.months, 12);
  assert.equal(year.complete, true);
  assert.equal(year.period, 'October 2029 to September 2030');
});

test('a single-row figure copies the published amount and records its row', () => {
  const f = F['receipts.individual_income_taxes'];
  assert.equal(f.value, 500.1);
  assert.equal(f.prior, 400);
  assert.equal(f.calc, 'row');
  assert.deepEqual(f.rows, [['2', 'Individual Income Taxes', '500.10']]);
  assert.equal(f.label, 'Individual income taxes');
});

test('a heading with no amount is the sum of its lines, and lists them', () => {
  const f = F['receipts.social_insurance_and_retirement_receipts'];
  assert.equal(f.value, 299.9);
  assert.equal(f.calc, 'sum');
  assert.deepEqual(f.rows.map((r) => r[0]), ['4', '5']);
});

test('totals come from Treasury’s own Total rows', () => {
  assert.equal(F['receipts.total'].value, 805);
  assert.equal(F['outlays.total'].value, 1005);
  assert.equal(F['balance'].value, -200);
});

test('lists are ranked largest first', () => {
  assert.deepEqual(year.functions, ['function.social_security', 'function.national_defense', 'function.energy', 'function.undistributed_offsetting_receipts']);
  assert.deepEqual(year.agencies.map((a) => a.id), ['agency.department_of_examples', 'agency.agency_two']);
});

test('agency children use a Total row when there is one, else add up their parts', () => {
  const a = year.agencies[0];
  assert.equal(F[a.id].value, 605);
  assert.deepEqual(F[a.id].rows.map((r) => r[1]), ['Total--Department of Examples']);
  assert.equal(F['agency.department_of_examples.bureau_with_a_total'].value, 500);
  assert.equal(F['agency.department_of_examples.bureau_with_a_total'].rows.length, 1);
  const noTotal = F['agency.department_of_examples.bureau_without_a_total'];
  assert.equal(noTotal.value, 100);
  assert.deepEqual(noTotal.rows.map((r) => r[1]), ['Program Three', 'Program Four']);
});

test('children with the same name get distinct ids', () => {
  assert.equal(F['agency.department_of_examples.other'].value, 10);
  assert.equal(F['agency.department_of_examples.other_2'].value, -5);
});

test('the flow diagram balances and groups small items', () => {
  const total = (side) => side.reduce((t, x) => t + F[x.id].value, 0);
  assert.equal(total(year.flow.sources), 1005);
  assert.equal(total(year.flow.uses), 1005);
  assert.equal(year.flow.center, 'outlays.total');
  assert.equal(F['flow.deficit'].value, 200);
  assert.equal(F['flow.other_receipts'].value, 5);
  // Energy (10) and the negative line (-5) are each under 1.5% of 1005.
  assert.equal(F['flow.other_functions'].value, 5);
  assert.equal(F['flow.other_functions'].rows.length, 2);
});

test('last year’s deficit is measured the same way round as this year’s, so a surplus last year is not turned into a deficit', () => {
  // The fixture: a deficit of 200.00 this year, after one of 300.10.
  assert.deepEqual([F['flow.deficit'].value, F['flow.deficit'].prior], [200, 300.1]);
  assert.deepEqual([F['flow.deficit'].cents.value, F['flow.deficit'].cents.prior], [20000n, 30010n]);
  // A deficit after a surplus of 50.25: last year's deficit was −50.25, not 50.25.
  const after = buildYear({ t9: T9, t5: patch(T5, { TS: { prior_fytd_net_outly_amt: '50.25' } }), debt: null, debtPrior: null }).figures['flow.deficit'];
  assert.deepEqual([after.value, after.prior, after.cents.prior], [200, -50.25, -5025n]);
  // A surplus after a deficit: the surplus is the balance itself, and so is last year's.
  const t9 = patch(T9, { R1: { current_fytd_rcpt_outly_amt: '900.10' }, RT: { current_fytd_rcpt_outly_amt: '1205.00' } });
  const surplus = buildYear({ t9, t5: patch(T5, { TS: now('200.00') }), debt: null, debtPrior: null }).figures['flow.surplus'];
  assert.deepEqual([surplus.value, surplus.prior, surplus.cents.prior], [200, -300.1, -30010n]);
  // No amount last year stays no amount.
  assert.equal(buildYear({ t9: T9, t5: patch(T5, { TS: { prior_fytd_net_outly_amt: 'null' } }), debt: null, debtPrior: null }).figures['flow.deficit'].prior, null);
});

test('when the small purposes net below zero, negatives move to the money-in side', () => {
  const t9 = T9.map((r) => (r.classification_id === 'O4' ? { ...r, current_fytd_rcpt_outly_amt: '-12.00' } : r.classification_id === 'OT' ? { ...r, current_fytd_rcpt_outly_amt: '998.00' } : r));
  const t5 = T5.map((r) => (r.classification_id === 'TS' ? { ...r, current_fytd_net_outly_amt: '-193.00' } : r));
  const y = buildYear({ t9, t5, debt: null, debtPrior: null });
  const G = y.figures;
  assert.equal(y.flow.center, 'flow.gross');
  assert.equal(G['flow.gross'].value, 1010);
  assert.equal(G['flow.offsetting'].value, 12);
  assert.equal(G['flow.other_functions'].value, 10);
  const total = (side) => side.reduce((t, x) => t + G[x.id].value, 0);
  assert.equal(total(y.flow.sources), 1010);
  assert.equal(total(y.flow.uses), 1010);
});

test('every integrity check passes on consistent data, and fails on inconsistent data', () => {
  assert.ok(year.checks.every((c) => c.pass), JSON.stringify(year.checks.filter((c) => !c.pass)));
  const broken = T9.map((r) => (r.classification_id === 'OT' ? { ...r, current_fytd_rcpt_outly_amt: '1100.00' } : r));
  const bad = buildYear({ t9: broken, t5: T5, debt: null, debtPrior: null });
  assert.ok(bad.checks.some((c) => !c.pass));
});

test('a check passes only when the two amounts are equal to the cent', () => {
  // One cent on Treasury's total: every sum that leads to it is now one cent away, and that is a failure.
  const t9 = T9.map((r) => (r.classification_id === 'OT' ? { ...r, current_fytd_rcpt_outly_amt: '1005.01' } : r));
  const y = buildYear({ t9, t5: T5, debt: null, debtPrior: null });
  const purposes = y.checks.find((c) => c.name === 'Purposes add up to total money out');
  assert.equal(purposes.pass, false);
  assert.deepEqual(purposes.cents, { left: 100500n, right: 100501n });
});

test('every agency, bureau, and line is checked against the lines beneath it, one by one', () => {
  const name = 'Every agency, bureau, and line equals the sum of the lines beneath it';
  const levels = (y) => y.checks.find((c) => c.name === name);
  assert.equal(levels(year).pass, true);
  assert.equal(levels(year).detail, null);
  // The fixture's parents: one agency with four lines, two bureaus with two lines each, one agency with one line.
  assert.deepEqual(levels(year).cents, { left: 60500n + 50000n + 10000n + 40000n, right: 60500n + 50000n + 10000n + 40000n });

  // A bureau's own Total row says 510.00 where its two programs add up to 500.00. Nothing else changes, so
  // agencies still add up to total spending and so does every lowest line: only this check can see it.
  const y = buildYear({ t9: T9, t5: patch(T5, { A1t: now('510.00') }), debt: null, debtPrior: null });
  const others = y.checks.filter((c) => c.name !== name && !c.name.startsWith('Last year'));
  assert.ok(others.every((c) => c.pass), JSON.stringify(others.filter((c) => !c.pass)));
  assert.equal(levels(y).pass, false);
  assert.match(levels(y).detail, /^2 of 4 do not: /);
  assert.match(levels(y).detail, /agency\.department_of_examples is 605\.00 and the lines beneath it add up to 615\.00/);
  assert.match(levels(y).detail, /bureau_with_a_total is 510\.00 and the lines beneath it add up to 500\.00/);

  // Two errors that cancel inside the agency: that bureau 10.00 high and another line 10.00 low. The agency's
  // lines add up to the agency again, and the bureau is still caught, because each parent is checked on its own.
  const cancel = buildYear({ t9: T9, t5: patch(T5, { A1t: now('510.00'), A3: now('0.00') }), debt: null, debtPrior: null });
  assert.equal(cancel.checks.find((c) => c.name === 'Agencies add up to total money out').pass, true);
  assert.equal(levels(cancel).pass, false);
  assert.match(levels(cancel).detail, /^1 of 4 do not: agency\.department_of_examples\.bureau_with_a_total is 510\.00/);
});

test('last year’s column is checked the same way as this year’s', () => {
  const column = (y) => y.checks.filter((c) => c.name.startsWith("Last year's column"));
  assert.equal(column(year).length, 5);
  assert.ok(column(year).every((c) => c.pass === true));
  assert.deepEqual(column(year)[0].cents, { left: 70490n, right: 70490n });
  // Treasury's total for last year, changed: the purposes no longer add up to it, the two tables no longer
  // agree, and money in minus money out is no longer the balance.
  const t9 = T9.map((r) => (r.classification_id === 'OT' ? { ...r, prior_fytd_rcpt_outly_amt: '905.00' } : r));
  const total = column(buildYear({ t9, t5: T5, debt: null, debtPrior: null }));
  assert.deepEqual(total.map((c) => c.pass), [true, false, false, false, false]);
  // One purpose's amount for last year, changed: only the purposes fail.
  const one = T9.map((r) => (r.classification_id === 'O3' ? { ...r, prior_fytd_rcpt_outly_amt: '11.00' } : r));
  assert.deepEqual(column(buildYear({ t9: one, t5: T5, debt: null, debtPrior: null })).map((c) => c.pass), [true, false, true, true, true]);
  // A statement with no total for last year cannot be checked, and says so instead of passing.
  const blank = T9.map((r) => (r.classification_id === 'RT' ? { ...r, prior_fytd_rcpt_outly_amt: 'null' } : r));
  const first = column(buildYear({ t9: blank, t5: T5, debt: null, debtPrior: null }))[0];
  assert.equal(first.pass, null);
  assert.equal(first.diff, null);
  assert.match(first.detail, /no amount for last year/);
});

test('a changed table layout fails loudly instead of producing wrong numbers', () => {
  assert.throws(() => buildYear({ t9: T9.filter((r) => r.classification_id !== 'O'), t5: T5, debt: null, debtPrior: null }), /Net Outlays/);
});

test('verification links ask Treasury for exactly the rows used', () => {
  const url = verifyUrl(F['receipts.social_insurance_and_retirement_receipts']);
  assert.ok(url.startsWith('https://api.fiscaldata.treasury.gov/'));
  assert.ok(url.includes('filter=record_date:eq:2030-09-30,src_line_nbr:in:(4,5)'));
  assert.ok(url.includes('current_fytd_rcpt_outly_amt'));
  assert.equal(rawFile('mts_table_9', DATE), 'data/raw/mts_table_9/2030-09-30.json');
});

test('a debt-only year carries its row and the prior year', () => {
  const f = debtFigure({ record_date: '1980-09-30', debt_outstanding_amt: '907701000000.00' }, { record_date: '1979-09-30', debt_outstanding_amt: '826519000000.00' });
  assert.equal(f.id, 'debt.total');
  assert.equal(f.value, 907701000000);
  assert.equal(f.prior, 826519000000);
  assert.deepEqual(f.rows, [[null, null, '907701000000.00']]);
  assert.deepEqual(f.cents, { value: 90770100000000n, prior: 82651900000000n });
  assert.equal(debtFigure({ record_date: '1790-01-01', debt_outstanding_amt: '71060508.50' }, undefined).prior, null);
});

test('a debt row is filed under the fiscal year it closes', () => {
  const row = (record_date, record_fiscal_year) => ({ record_date, record_fiscal_year });
  // Until 1842 the fiscal year was the calendar year, and its closing debt is dated the next 1 January.
  assert.equal(debtFiscalYear(row('1790-01-01', '1790')), 1789);
  assert.equal(debtFiscalYear(row('1843-01-01', '1843')), 1842);
  // Treasury tags both 1843 rows as 1843. The second closes the six months January to June 1843.
  assert.equal(debtFiscalYear(row('1843-07-01', '1843')), 1843);
  assert.equal(debtFiscalYear(row('1920-07-01', '1920')), 1920);
  assert.equal(debtFiscalYear(row('1976-06-30', '1976')), 1976);
  assert.equal(debtFiscalYear(row('1977-09-30', '1977')), 1977);
  assert.equal(debtFiscalYear(row('2026-09-30', '2026')), 2026);
});

test('a fiscal year is given the months it really covered', () => {
  assert.deepEqual(fiscalYearSpan(1789), { months: 12, period: 'January 1789 to December 1789' });
  assert.deepEqual(fiscalYearSpan(1842), { months: 12, period: 'January 1842 to December 1842' });
  assert.deepEqual(fiscalYearSpan(1843), { months: 6, period: 'January 1843 to June 1843' });
  assert.deepEqual(fiscalYearSpan(1844), { months: 12, period: 'July 1843 to June 1844' });
  assert.deepEqual(fiscalYearSpan(1976), { months: 12, period: 'July 1975 to June 1976' });
  assert.deepEqual(fiscalYearSpan(1977), { months: 12, period: 'October 1976 to September 1977' });
  assert.deepEqual(fiscalYearSpan(2014), { months: 12, period: 'October 2013 to September 2014' });
});

test('every level beneath an agency is listed, largest first, down to single lines', () => {
  const agency = year.agencies[0].id;
  assert.deepEqual(year.children[agency], year.agencies[0].children);
  assert.deepEqual(year.children[`${agency}.bureau_with_a_total`], [`${agency}.bureau_with_a_total.program_one`, `${agency}.bureau_with_a_total.program_two`]);
  assert.equal(F[`${agency}.bureau_with_a_total.program_one`].value, 300);
  assert.deepEqual(F[`${agency}.bureau_without_a_total.program_four`].rows.map((r) => r[1]), ['Program Four']);
  // A line with an amount of its own and no rows beneath it has no children.
  assert.equal(year.children[`${agency}.other`], undefined);
});

test('a row filed beneath a row that has its own amount is listed next to it, not dropped', () => {
  // The shape of Peace Corps and its "Proprietary Receipts" row: Treasury's totals count both rows.
  const t5 = patch(T5, { At: now('603.00'), TO: now('1003.00'), TS: now('-198.00') }, [['A3', t5row('A3x', 'A3', 'Proprietary Receipts', '-2.00')]]);
  const t9 = T9.map((r) => (r.classification_id === 'O1' ? { ...r, current_fytd_rcpt_outly_amt: '598.00' } : r.classification_id === 'OT' ? { ...r, current_fytd_rcpt_outly_amt: '1003.00' } : r));
  const y = buildYear({ t9, t5, debt: null, debtPrior: null });
  const G = y.figures;
  const agency = 'agency.department_of_examples';
  const nested = G[`${agency}.other_proprietary_receipts`];
  assert.equal(nested.value, -2);
  assert.equal(nested.label, 'Other – Proprietary Receipts');
  assert.deepEqual(nested.rows.map((r) => r[1]), ['Proprietary Receipts']);
  // The row above it is still Treasury's own row, and the agency's parts now add up to the agency.
  assert.equal(G[`${agency}.other`].value, 10);
  assert.ok(y.children[agency].includes(`${agency}.other_proprietary_receipts`));
  assert.equal(y.children[agency].reduce((t, id) => t + G[id].cents.value, 0n), G[agency].cents.value);
  assert.ok(y.checks.every((c) => c.pass), JSON.stringify(y.checks.filter((c) => !c.pass)));
});

test('a heading with no Total row counts the rows filed beneath its parts', () => {
  const t5 = patch(T5, { At: now('604.00'), TO: now('1004.00'), TS: now('-199.00') }, [['A2a', t5row('A2ax', 'A2a', 'Fees', '-1.00')]]);
  const y = buildYear({ t9: T9, t5, debt: null, debtPrior: null });
  const bureau = 'agency.department_of_examples.bureau_without_a_total';
  assert.equal(y.figures[bureau].value, 99);
  assert.deepEqual(y.figures[bureau].rows.map((r) => r[1]), ['Program Three', 'Fees', 'Program Four']);
  assert.deepEqual(y.children[bureau], [`${bureau}.program_three`, `${bureau}.program_four`, `${bureau}.program_three_fees`]);
});

test('the check on the lowest lines fails when a published line is behind no figure', () => {
  const check = (y) => y.checks.find((c) => c.name === 'Every line beneath the agencies adds up to total money out');
  assert.equal(check(year).pass, true);
  assert.equal(check(year).left, 1005);
  // A program Treasury's Total row counts, but which the table does not list: the lines no longer reach the total.
  const y = buildYear({ t9: T9, t5: T5.filter((r) => r.classification_id !== 'A1b'), debt: null, debtPrior: null });
  assert.equal(check(y).pass, false);
  assert.equal(check(y).diff, -200);
});

test('last year’s amount counts a line that is blank this year, and a new line counts as nothing', () => {
  const bureau = 'agency.department_of_examples.bureau_without_a_total';
  // Program Ended had 25.00 last year and is blank this year. Program New has no amount for last year.
  const t5 = patch(T5, { At: now('612.00'), TO: now('1012.00'), TS: now('-207.00') }, [
    ['A2b', t5row('A2c', 'A2', 'Program Ended', 'null', '25.00')],
    ['A2b', t5row('A2d', 'A2', 'Program New', '7.00', 'null')],
  ]);
  const f = buildYear({ t9: T9, t5, debt: null, debtPrior: null }).figures[bureau];
  assert.equal(f.value, 107);
  assert.deepEqual(f.rows.map((r) => r[1]), ['Program Three', 'Program Four', 'Program New']);
  assert.equal(f.prior, 125); // 60 + 40 + 25; the old sum over this year's rows gave no prior at all, and 100 without Program New
  assert.deepEqual(f.cents, { value: 10700n, prior: 12500n });
  // The ended program has no figure of its own; the new one has no prior.
  const y = buildYear({ t9: T9, t5, debt: null, debtPrior: null });
  assert.equal(y.figures[`${bureau}.program_ended`], undefined);
  assert.equal(y.figures[`${bureau}.program_new`].prior, null);
});

test('a receipts heading, and a group it falls in, count a line that is blank this year towards last year', () => {
  // Payroll taxes made small enough to be grouped, with a third line that had 9.00 last year and nothing this year.
  const blank = { ...T9.find((r) => r.classification_id === 'R2b'), classification_id: 'R2c', classification_desc: 'Other Retirement', current_fytd_rcpt_outly_amt: 'null', prior_fytd_rcpt_outly_amt: '9.00' };
  const t9 = T9.flatMap((r) => (r.classification_id === 'R2a' ? [{ ...r, current_fytd_rcpt_outly_amt: '2.00', prior_fytd_rcpt_outly_amt: '2.00' }] : r.classification_id === 'R2b' ? [{ ...r, current_fytd_rcpt_outly_amt: '1.00', prior_fytd_rcpt_outly_amt: '1.00' }, blank] : [r])).map((r, i) => ({ ...r, src_line_nbr: String(i + 1) }));
  const G = buildYear({ t9, t5: T5, debt: null, debtPrior: null }).figures;
  const heading = G['receipts.social_insurance_and_retirement_receipts'];
  assert.deepEqual([heading.value, heading.prior], [3, 12]);
  assert.deepEqual(heading.rows.map((r) => r[1]), ['Employment and General Retirement', 'Unemployment Insurance']);
  // Grouped with estate and gift taxes (5.00 both years): 3 + 5 this year, 12 + 5 last year.
  assert.deepEqual([G['flow.other_receipts'].value, G['flow.other_receipts'].prior], [8, 17]);
});

test('with only the blank line added, last year’s amount is higher than the sum over this year’s rows', () => {
  const t5 = patch(T5, {}, [['A2b', t5row('A2c', 'A2', 'Program Ended', 'null', '25.00')]]);
  const f = buildYear({ t9: T9, t5, debt: null, debtPrior: null }).figures['agency.department_of_examples.bureau_without_a_total'];
  assert.equal(f.value, 100);
  assert.equal(f.prior, 125);
});

test('figures carry exact cents, kept out of JSON', () => {
  assert.deepEqual(F['receipts.individual_income_taxes'].cents, { value: 50010n, prior: 40000n });
  assert.deepEqual(F['flow.deficit'].cents, { value: 20000n, prior: 30010n });
  assert.equal(F['balance'].cents.value, -20000n);
  assert.equal(JSON.stringify(F['balance']).includes('cents'), false);
  assert.doesNotThrow(() => JSON.stringify(year));
});

test('amounts too large for floating-point dollars are added up exactly', () => {
  // 2^45 dollars is where a number of dollars stops holding every cent; 2^53 cents is the largest whole number it holds.
  const t5 = patch(T5, { A1a: now('40822875319521.59'), A1b: now('35184372088832.02'), A1t: now('76007247408353.61'), B1: now('90071992547409.93') });
  const G = buildYear({ t9: T9, t5, debt: null, debtPrior: null }).figures;
  assert.equal(G['agency.department_of_examples.bureau_with_a_total.program_one'].cents.value, 4082287531952159n);
  assert.equal(G['agency.department_of_examples.bureau_with_a_total'].cents.value, 7600724740835361n);
  assert.equal(G['agency.agency_two.everything'].cents.value, 9007199254740993n);
});
