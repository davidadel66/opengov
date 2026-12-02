// A miniature Monthly Treasury Statement, shared by the tests.
// Both columns are consistent in themselves: this year's parts add up to this year's totals, and last
// year's (the `prior` amounts) add up to last year's, as they do in every real statement.
import { buildYear } from '../src/transform.mjs';

export const DATE = '2030-09-30';
const base = { record_date: DATE, record_fiscal_year: '2030', record_calendar_month: '09' };
let line = 0;
const r9 = (id, parent, desc, amount, type, level, prior = amount) => ({
  ...base, classification_id: id, parent_id: parent, classification_desc: desc,
  current_fytd_rcpt_outly_amt: amount, prior_fytd_rcpt_outly_amt: prior,
  data_type_cd: type, sequence_level_nbr: String(level), src_line_nbr: String(++line),
});
export const T9 = [
  r9('R', 'null', 'Receipts', 'null', 'S', 1),
  r9('R1', 'R', 'Individual Income Taxes', '500.10', 'D', 2, '400.00'),
  r9('R2', 'R', 'Social Insurance and Retirement Receipts:', 'null', 'S', 2),
  r9('R2a', 'R2', 'Employment and General Retirement', '200.20', 'D', 3),
  r9('R2b', 'R2', 'Unemployment Insurance', '99.70', 'D', 3),
  r9('R3', 'R', 'Estate and Gift Taxes', '5.00', 'D', 2),
  r9('RT', 'R', 'Total', '805.00', 'T', 2, '704.90'),
  r9('O', 'null', 'Net Outlays', 'null', 'S', 1),
  r9('O1', 'O', 'Social Security', '600.00', 'D', 2),
  r9('O2', 'O', 'National Defense', '400.00', 'D', 2),
  r9('O3', 'O', 'Energy', '10.00', 'D', 2),
  r9('O4', 'O', 'Undistributed Offsetting Receipts', '-5.00', 'D', 2),
  r9('OT', 'O', 'Total', '1005.00', 'T', 2),
];
line = 0;
const r5 = (id, parent, desc, amount, type, level, prior = amount) => ({
  ...base, classification_id: id, parent_id: parent, classification_desc: desc,
  current_fytd_net_outly_amt: amount, prior_fytd_net_outly_amt: prior,
  data_type_cd: type, sequence_level_nbr: String(level), src_line_nbr: String(++line),
});
export const T5 = [
  r5('A', 'null', 'Department of Examples:', 'null', 'S', 1),
  r5('A1', 'A', 'Bureau with a total:', 'null', 'S', 2),
  r5('A1a', 'A1', 'Program One', '300.00', 'D', 3),
  r5('A1b', 'A1', 'Program Two', '200.00', 'D', 3),
  r5('A1t', 'A1', 'Total--Bureau with a total', '500.00', 'T', 3),
  r5('A2', 'A', 'Bureau without a total:', 'null', 'S', 2),
  r5('A2a', 'A2', 'Program Three', '60.00', 'D', 3),
  r5('A2b', 'A2', 'Program Four', '40.00', 'D', 3),
  r5('A3', 'A', 'Other', '10.00', 'D', 2),
  r5('A4', 'A', 'Other', '-5.00', 'D', 2),
  r5('At', 'A', 'Total--Department of Examples', '605.00', 'T', 2),
  r5('B', 'null', 'Agency--Two:', 'null', 'S', 1),
  r5('B1', 'B', 'Everything', '400.00', 'D', 2),
  r5('Bt', 'B', 'Total--Agency--Two', '400.00', 'T', 2),
  r5('TO', 'null', 'Total Outlays', '1005.00', 'T', 1),
  r5('TS', 'null', 'Total Surplus (+) or Deficit (-)', '-200.00', 'T', 1, '-300.10'),
];

export const year = buildYear({ t9: T9, t5: T5, debt: null, debtPrior: null });

/**
 * The September statement of the year after, with nothing revised: its column for last year repeats
 * this year's amounts. `changes` replaces fields on rows, by classification_id.
 */
export function nextYear(changes = {}) {
  const on = (rows, now, prior) => rows.map((r) => ({ ...r, record_date: '2031-09-30', record_fiscal_year: '2031', [prior]: r[now], ...(changes[r.classification_id] ?? {}) }));
  return buildYear({ t9: on(T9, 'current_fytd_rcpt_outly_amt', 'prior_fytd_rcpt_outly_amt'), t5: on(T5, 'current_fytd_net_outly_amt', 'prior_fytd_net_outly_amt'), debt: null, debtPrior: null });
}

