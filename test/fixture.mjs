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

// Tables 6, 6-D and 8 of the same statement, in miniature, with every line code OpenGov reads. They agree with
// themselves, with each other, with the statement above (a deficit of 200.00 on receipts of 805.00 and outlays of
// 1005.00), and with PENNY below: the debt rose 200.00 to 4000.00, of which 3000.00 is held by the public.
// Line numbers are those of the September 2025 statement. `changes` replaces fields on rows, by line code.
const row6 = (line, code, desc, type, fytd, close = 'null', begin = 'null') => ({ ...base, src_line_nbr: String(line), line_code_nbr: code, classification_id: `6.${code}`, parent_id: 'null', classification_desc: desc, data_type_cd: type, sequence_level_nbr: '2', fytd_net_txn_amt: fytd, prior_fytd_net_txn_amt: fytd, begin_year_acct_bal_amt: begin, close_month_acct_bal_amt: close });
const T6_ROWS = [
  row6(4, '9034', 'Debt Held by the Public', 'D', '150.00', '3000.00', '2850.00'),
  row6(5, '9035', 'Intragovernmental Holdings', 'D', '50.00', '1000.00', '950.00'),
  row6(6, '9036', 'Total Treasury Securities Outstanding', 'T', '200.00', '4000.00', '3800.00'),
  row6(11, '9103', 'Total Federal Securities', 'T', '205.00'),
  row6(13, '9202', 'Federal Securities Held as Investments of Government Accounts', 'D', '45.00', '1000.00', '955.00'),
  row6(15, '9240', 'Net Federal Securities Held as Investments of Government Accounts', 'T', '45.00'),
  row6(16, '9310', 'Total Borrowing from the Public', 'T', '160.00', '2900.00', '2740.00'),
  row6(17, '9320', 'Accrued Interest Payable to the Public', 'D', '5.00'),
  row6(18, '9347', 'Allocations of Special Drawing Rights', 'D', '1.00'),
  row6(19, '9350', 'Deposit Funds', 'D', '-2.00'),
  row6(20, '9360', 'Miscellaneous Liability Accounts', 'D', '6.00'),
  row6(21, '9361', 'Total Liability Accounts', 'T', '170.00'),
  row6(26, '9503', 'Balance', 'T', '10.00'),
  row6(30, '9507', 'Balance', 'T', 'null'),
  row6(38, '9516', 'Balance', 'T', '1.00'),
  row6(39, '9517', 'Loans to International Monetary Fund', 'D', '0.00'),
  row6(40, '9518', 'Other Cash and Monetary Assets', 'D', '2.00'),
  row6(41, '9519', 'Total Cash and Monetary Assets', 'T', '13.00'),
  row6(42, '9542', 'Non-Federal Securities of the National Railroad Retirement Investment Trust', 'D', '1.00'),
  row6(43, '9550', 'Net Activity, Guaranteed Loan Financing', 'D', '3.00'),
  row6(44, '9555', 'Net Activity, Direct Loan Financing', 'D', '20.00'),
  row6(45, '9561', 'Miscellaneous Asset Accounts', 'D', '-1.00'),
  row6(46, '9562', 'Total Asset Accounts', 'T', '36.00'),
  row6(47, '9563', 'Excess of Liabilities (+) or Assets (-)', 'T', '134.00'),
  row6(48, '9624', "Transactions Not Applied to Current Year's Surplus or Deficit", 'D', '66.00'),
  row6(49, '9661', 'Total Budget and Off-Budget Federal Entities (Financing of Deficit (+) or Disposition of Surplus (-))', 'T', '200.00'),
];
const row6d = (line, code, id, parent, desc, type, level, close, begin = close) => ({ ...base, src_line_nbr: String(line), line_code_nbr: code, classification_id: id, parent_id: parent, classification_desc: desc, data_type_cd: type, sequence_level_nbr: String(level), fytd_net_txn_amt: 'null', begin_year_acct_bal_amt: begin, close_month_acct_bal_amt: close });
const T6D_ROWS = [
  row6d(1, '8000', 'F', 'null', 'Federal Funds:', 'S', 1, 'null'),
  row6d(2, '8001', 'F1', 'F', 'Department of Examples', 'D', 2, '300.00', '290.00'),
  row6d(3, '8002', 'F2', 'F', 'Department of Nothing', 'D', 2, 'null'),
  row6d(4, '8071', 'Ft1', 'F', 'Total Treasury Securities  ', 'T', 2, '300.00', '290.00'),
  row6d(5, '8073', 'Ft2', 'F', 'Total Federal Funds', 'T', 2, '300.00', '290.00'),
  row6d(6, '8080', 'T', 'null', 'Trust Funds:', 'S', 1, 'null'),
  row6d(7, '8372', 'T1', 'T', 'Social Security Administration:', 'S', 2, 'null'),
  row6d(8, '8374', 'T1a', 'T1', 'Federal Old-Age and Survivors Insurance Trust Fund', 'D', 3, '550.00', '520.00'),
  row6d(9, '8425', 'T2', 'T', 'Railroad Retirement Board', 'S', 2, 'null'),
  row6d(10, '14282', 'T2a', 'T2', 'Treasury Securities', 'D', 3, '50.00', '45.00'),
  row6d(11, '14283', 'T2b', 'T2', 'Agency Securities', 'D', 3, '100.00', '100.00'),
  row6d(12, '8434', 'Tt1', 'T', 'Total Treasury Securities  ', 'T', 2, '600.00', '565.00'),
  row6d(13, '8435', 'Tt2', 'T', 'Total Agency Securities', 'T', 2, '100.00', '100.00'),
  row6d(14, '8436', 'Tt3', 'T', 'Total Trust Funds', 'T', 2, '700.00', '665.00'),
  row6d(15, '8437', 'G', 'null', 'Grand Total', 'T', 1, '1000.00', '955.00'),
];
const row8 = (line, code, desc, type, rcpt, outly, excess, begin = 'null', close = 'null') => ({ ...base, src_line_nbr: String(line), line_code_nbr: code, classification_id: `8.${code}`, parent_id: 'null', classification_desc: desc, data_type_cd: type, sequence_level_nbr: '2', fytd_rcpt_amt: rcpt, fytd_outly_amt: outly, fytd_excess_amt: excess, begin_year_acct_bal_amt: begin, close_month_acct_bal_amt: close });
const T8_ROWS = [
  row8(4, '50', 'Federal Disability Insurance', 'D', '40.00', '30.00', '10.00', '20.00', '30.00'),
  row8(5, '60', 'Federal Employees Life and Health', 'D', 'null', '-2.00', '2.00', '8.00', '9.00'),
  row8(7, '80', 'Federal Hospital Insurance', 'D', '45.00', '50.00', '-5.00', '25.00', '20.00'),
  row8(8, '90', 'Federal Old-Age and Survivors Insurance', 'D', '590.00', '600.00', '-10.00', '560.00', '550.00'),
  row8(9, '100', 'Federal Supplementary Medical Insurance', 'D', '70.00', '70.00', '0.00', '15.00', '15.00'),
  row8(18, '190', 'Total Trust Fund Receipts and Outlays and Investments Held from Table 6-D', 'T', '745.00', '748.00', '-3.00', '665.00', '700.00'),
  row8(24, '280', 'Net Budget Receipts & Outlays', 'T', '805.00', '1005.00', '-200.00'),
];
const change = (rows, changes) => rows.map((r) => ({ ...r, ...(changes[r.line_code_nbr] ?? {}) }));
export const table6 = (changes = {}) => change(T6_ROWS, changes);
export const table6d = (changes = {}) => change(T6D_ROWS, changes);
export const table8 = (changes = {}) => change(T8_ROWS, changes);
/** Debt to the Penny on the last day of fiscal year 2030 and of 2029. */
export const PENNY = [
  { record_date: '2029-09-30', debt_held_public_amt: '2850.00', intragov_hold_amt: '950.00', tot_pub_debt_out_amt: '3800.00', record_fiscal_year: '2029' },
  { record_date: DATE, debt_held_public_amt: '3000.00', intragov_hold_amt: '1000.00', tot_pub_debt_out_amt: '4000.00', record_fiscal_year: '2030' },
];

// Table OFS-2 of the Treasury Bulletin in miniature, in billions of dollars as published: the end of fiscal year 2029,
// filed under an older issue, and the four quarters of fiscal year 2030. In each, the nine private owners add up to
// "Total Privately Held" (March 2030 is $0.2 billion over, the most the Bulletin's rounding allows), and that plus the
// Federal Reserve and government accounts to the total (June 2030 is $0.1 billion over). The newest quarter has only its
// totals and savings bonds, as the newest issue of the Bulletin does.
export const OWNER_NAMES = ['Total Public Debt', 'Federal Reserve And Government Accounts', 'Total Privately Held', 'Depository Institutions', 'U.S. Savings Bonds', 'Pension Funds - Private', 'Pension Funds - State And Local Governments', 'Insurance Companies', 'Mutual Funds', 'State And Local Governments', 'Foreign And International', 'Other Investors'];
export const ofs2Quarter = (issue, end, amounts) => OWNER_NAMES.map((securities_owner, i) => ({ record_date: issue, end_of_month: end, securities_owner, securities_bil_amt: amounts[i] }));
export const OFS2 = [
  ...ofs2Quarter('2030-03-31', '2029-09-30', ['3800.0', '1200.0', '2600.0', '300.0', '100.0', '200.0', '150.0', '100.0', '500.0', '250.0', '800.0', '200.0']),
  ...ofs2Quarter('2030-12-31', '2029-12-31', ['3850.0', '1210.0', '2640.0', '305.0', '100.0', '200.0', '150.0', '100.0', '510.0', '255.0', '810.0', '210.0']),
  ...ofs2Quarter('2030-12-31', '2030-03-31', ['3900.0', '1250.1', '2649.9', '310.1', '100.0', '200.0', '150.0', '100.0', '520.0', '260.0', '800.0', '210.0']),
  ...ofs2Quarter('2030-12-31', '2030-06-30', ['3950.0', '1280.0', '2670.1', '300.0', '100.0', '200.0', '150.0', '100.0', '530.0', '270.0', '810.1', '210.0']),
  ...ofs2Quarter('2030-12-31', '2030-09-30', ['4000.0', '1300.0', '2700.0', 'null', '95.0', 'null', 'null', 'null', 'null', 'null', 'null', 'null']),
];
/** Debt to the Penny on the two year-ends of OFS2, in dollars. 30 September 2029 is a Sunday: its row is the Friday before. */
export const PENNY_OFS2 = [
  { record_date: '2029-09-28', debt_held_public_amt: '2850040000000.00', intragov_hold_amt: '950000000000.00', tot_pub_debt_out_amt: '3800040000000.00', record_fiscal_year: '2029' },
  { record_date: DATE, debt_held_public_amt: '3000030000000.00', intragov_hold_amt: '1000000000000.00', tot_pub_debt_out_amt: '4000030000000.00', record_fiscal_year: '2030' },
];

// Average Interest Rates on U.S. Treasury Securities in miniature: the last three months of fiscal year 2030, in percent
// as published. In July Treasury Inflation-Protected Securities are published as two series and there are no Floating
// Rate Notes; in August "Total Marketable" is spelled "TotalMarketable", as Treasury once spelled it (July 2005).
const rate = (date, line, type, desc, amount) => ({ record_date: date, security_type_desc: type, security_desc: desc, avg_interest_rate_amt: amount, src_line_nbr: String(line) });
const rateMonth = (date, tips, frn, marketable = 'Total Marketable') => [
  ['Marketable', 'Treasury Bills', '4.100'], ['Marketable', 'Treasury Notes', '3.100'], ['Marketable', 'Treasury Bonds', '3.300'],
  ...tips, ...frn, ['Marketable', marketable, '3.400'], ['Non-marketable', 'Hope Bonds', '1.000'], ['Non-marketable', 'Government Account Series', '3.200'],
  ['Interest-bearing Debt', 'Total Interest-bearing Debt', date === DATE ? '3.363' : '3.350'],
].map(([type, desc, amount], i) => rate(date, i + 1, type, desc, amount));
export const RATES = [
  ...rateMonth('2030-07-31', [['Marketable', 'Treasury Inflation-Indexed Notes', '0.950'], ['Marketable', 'Treasury Inflation-Indexed Bonds', '1.050']], []),
  ...rateMonth('2030-08-31', [['Marketable', 'Treasury Inflation-Protected Securities (TIPS)', '0.900']], [['Marketable', 'Treasury Floating Rate Notes (FRN)', '4.000']], 'TotalMarketable'),
  ...rateMonth(DATE, [['Marketable', 'Treasury Inflation-Protected Securities (TIPS)', '0.909']], [['Marketable', 'Treasury Floating Rate Notes (FRN)', '4.034']]),
];

// Interest Expense on the Public Debt Outstanding for the month of DATE, the fiscal year so far: 440.00 on public issues,
// and 188.00 on the Government Account Series, of which 5.00 is "Restoration of Interest". Table 5's lines to match
// are 440.00 (public issues) and 183.00 (special issues).
const ie = (line, catg, group, type, fytd) => ({ record_date: DATE, expense_catg_desc: catg, expense_group_desc: group, expense_type_desc: type, month_expense_amt: '0.00', fytd_expense_amt: fytd, src_line_nbr: String(line), record_fiscal_year: '2030', record_calendar_month: '09' });
export const INTEREST_EXPENSE = [
  ie(1, 'INTEREST EXPENSE ON PUBLIC ISSUES', 'ACCRUED INTEREST EXPENSE', 'Treasury Notes', '300.00'),
  ie(2, 'INTEREST EXPENSE ON PUBLIC ISSUES', 'AMORTIZED DISCOUNT', 'Treasury Bills', '150.00'),
  ie(3, 'INTEREST EXPENSE ON PUBLIC ISSUES', 'AMORTIZED PREMIUM', 'Treasury Notes', '-10.00'),
  ie(4, 'INTEREST EXPENSE ON GOVT ACCOUNT SERIES', 'CASH BASIS GAS PAYMENTS', 'Interest Payments', '180.00'),
  ie(5, 'INTEREST EXPENSE ON GOVT ACCOUNT SERIES', 'CASH BASIS GAS PAYMENTS', 'Restoration of Interest', '5.00'),
  ie(6, 'INTEREST EXPENSE ON GOVT ACCOUNT SERIES', 'ACCRUAL BASIS GAS EXPENSE', 'Zero Coupon Bonds Amortized Discount', '3.00'),
];

/**
 * The September statement of the year after, with nothing revised: its column for last year repeats
 * this year's amounts. `changes` replaces fields on rows, by classification_id.
 */
export function nextYear(changes = {}) {
  const on = (rows, now, prior) => rows.map((r) => ({ ...r, record_date: '2031-09-30', record_fiscal_year: '2031', [prior]: r[now], ...(changes[r.classification_id] ?? {}) }));
  return buildYear({ t9: on(T9, 'current_fytd_rcpt_outly_amt', 'prior_fytd_rcpt_outly_amt'), t5: on(T5, 'current_fytd_net_outly_amt', 'prior_fytd_net_outly_amt'), debt: null, debtPrior: null });
}

