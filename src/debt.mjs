// The debt, how each year's borrowing was financed, and the Social Security and Medicare trust funds, from
// saved Treasury rows: the Monthly Treasury Statement's Table 6 (means of financing), its Schedule D
// (investments of government accounts) and Table 8 (trust funds), and Debt to the Penny. And who holds the
// debt (the Treasury Bulletin's Table OFS-2), the average interest rate on it, and what Treasury's Interest
// Expense dataset says the interest on it was (checked against Table 5).
// Pure functions: rows in, figures out. No network, no files.
//
// Lines are found by Treasury's line code (`line_code_nbr`), which stays with a line when the lines of a table
// are renumbered. A line code that is not there stops the build: a figure built from the wrong line would be
// a wrong number that still adds up. Every line code below was read from the September 2025 statement; in
// every statement saved in December 2026 (September 2015 to October 2026) each is there, on the line number
// given in its comment.

import { API, SOURCES, apiRequest, verifyUrl, rawFile, toCents, toDollars, unitsToCents, withCents } from './sources.mjs';
import { figure } from './transform.mjs';

/** Table 6, by line code. */
export const T6 = {
  held_by_public: '9034', // line 4: Debt Held by the Public (face value)
  intragov: '9035', // 5: Intragovernmental Holdings
  total_securities: '9036', // 6: Total Treasury Securities Outstanding
  federal_securities: '9103', // 11: Total Federal Securities
  gov_account_holdings: '9202', // 13: Federal Securities Held as Investments of Government Accounts
  net_gov_account_holdings: '9240', // 15: Net Federal Securities Held as Investments of Government Accounts
  borrowing_from_public: '9310', // 16: Total Borrowing from the Public
  accrued_interest: '9320', // 17: Accrued Interest Payable to the Public
  sdr_allocations: '9347', // 18: Allocations of Special Drawing Rights
  deposit_funds: '9350', // 19: Deposit Funds
  misc_liabilities: '9360', // 20: Miscellaneous Liability Accounts
  total_liabilities: '9361', // 21: Total Liability Accounts
  operating_cash: '9503', // 26: U.S. Treasury Operating Cash, Balance
  sdr: '9507', // 30: Special Drawing Rights, Balance
  imf_position: '9516', // 38: Reserve Position on the U.S. Quota in the IMF, Balance
  imf_loans: '9517', // 39: Loans to International Monetary Fund
  other_cash: '9518', // 40: Other Cash and Monetary Assets
  cash_and_monetary: '9519', // 41: Total Cash and Monetary Assets
  railroad_securities: '9542', // 42: Non-Federal Securities of the National Railroad Retirement Investment Trust
  guaranteed_loans: '9550', // 43: Net Activity, Guaranteed Loan Financing
  direct_loans: '9555', // 44: Net Activity, Direct Loan Financing
  misc_assets: '9561', // 45: Miscellaneous Asset Accounts
  total_assets: '9562', // 46: Total Asset Accounts
  excess_of_liabilities: '9563', // 47: Excess of Liabilities (+) or Assets (-)
  not_applied: '9624', // 48: Transactions Not Applied to Current Year's Surplus or Deficit
  deficit: '9661', // 49: Total ... (Financing of Deficit (+) or Disposition of Surplus (-))
};

/**
 * Table 6's own sums, each "total = parts" with a sign on each part, by line code. They are checked to the
 * cent in every statement (validate.mjs). Together they make the bridge from the deficit to borrowing from
 * the public close: line 16 = 49 + 41 + 42 + 43 + 44 + 45 - 17 - 18 - 19 - 20 - 48.
 * Each is named by the line numbers of the September 2025 statement (the check's id); the check's name
 * gives the line numbers of the statement it is about.
 */
export const T6_IDENTITIES = [
  { id: '49', total: T6.deficit, parts: [[1, T6.excess_of_liabilities], [1, T6.not_applied]] },
  { id: '47', total: T6.excess_of_liabilities, parts: [[1, T6.total_liabilities], [-1, T6.total_assets]] },
  { id: '21', total: T6.total_liabilities, parts: [[1, T6.borrowing_from_public], [1, T6.accrued_interest], [1, T6.sdr_allocations], [1, T6.deposit_funds], [1, T6.misc_liabilities]] },
  { id: '46', total: T6.total_assets, parts: [[1, T6.cash_and_monetary], [1, T6.railroad_securities], [1, T6.guaranteed_loans], [1, T6.direct_loans], [1, T6.misc_assets]] },
  { id: '41', total: T6.cash_and_monetary, parts: [[1, T6.operating_cash], [1, T6.sdr], [1, T6.imf_position], [1, T6.imf_loans], [1, T6.other_cash]] },
  { id: '16', total: T6.borrowing_from_public, parts: [[1, T6.federal_securities], [-1, T6.net_gov_account_holdings]] },
  { id: '6', total: T6.total_securities, parts: [[1, T6.held_by_public], [1, T6.intragov]] },
];

/** Schedule D's totals, by line code. */
export const T6D = { federal_funds: '8073', federal_treasury: '8071', trust_funds: '8436', trust_treasury: '8434', trust_agency: '8435', total: '8437' };

/** Table 8, by line code: the four funds the site shows, the trust funds' total, and net budget receipts and outlays. */
export const T8 = { holdings: '190', total: '280' };

/**
 * The four trust funds the site shows, in the order of its tabs. `line_code` is the fund's line in Table 8.
 * `table5` lists the figures of Table 5 (the statement's spending by agency) that the fund's outlays are
 * checked against. Medicare's hospital fund pays for health care fraud and abuse control too, which Table 5
 * lists apart from it.
 */
export const FUNDS = [
  { key: 'oasi', label: 'Social Security retirement', short: 'Retirement', line_code: '90', table5: ['agency.social_security_administration.federal_old_age_and_survivors_insurance_trust_fund_off_budget'] },
  { key: 'di', label: 'Social Security disability', short: 'Disability', line_code: '50', table5: ['agency.social_security_administration.federal_disability_insurance_trust_fund_off_budget'] },
  { key: 'hi', label: 'Medicare hospital', short: 'Hospital', line_code: '80', table5: ['agency.department_of_health_and_human_services.centers_for_medicare_and_medicaid_services.federal_hospital_insurance_trust_fund', 'agency.department_of_health_and_human_services.centers_for_medicare_and_medicaid_services.health_care_fraud_and_abuse_control'] },
  { key: 'smi', label: 'Medicare doctors and drugs', short: 'Doctors and drugs', line_code: '100', table5: ['agency.department_of_health_and_human_services.centers_for_medicare_and_medicaid_services.federal_supplementary_medical_insurance_trust_fund'] },
];

const byLine = (a, b) => Number(a.src_line_nbr) - Number(b.src_line_nbr);
const has = (r, field) => toCents(r[field]) !== null;

/** A table's rows by line code. `line(code)` gives the row, and stops the build when the table has none. */
export function lines(rows, table, date) {
  const at = new Map(rows.map((r) => [String(r.line_code_nbr), r]));
  const line = (code) => {
    const r = at.get(code);
    if (!r) throw new Error(`${SOURCES[table].title}, ${date}: no line with line code ${code}. Has Treasury changed the layout?`);
    return r;
  };
  return { line, has: (code) => at.has(code) };
}

const FIELD = 'fytd_net_txn_amt';
const PRIOR = 'prior_fytd_net_txn_amt';

/**
 * Figures from Table 6 of one statement. Each is the year so far (`fytd_net_txn_amt`), with the same months
 * of the year before as its prior; debt.public_budget is the closing balance, with the balance at the start of
 * the fiscal year as its prior. A line with no amount counts as nothing in a sum; a figure whose every line is
 * blank is not made.
 */
export function table6Figures(rows, date) {
  const src = 'mts_table_6';
  const { line } = lines(rows, src, date);
  const out = {};
  const make = (id, label, desc, codes, field = FIELD, priorField = PRIOR) => {
    const all = codes.map(line);
    const mine = all.filter((r) => has(r, field));
    if (!mine.length) return;
    const many = mine.length > 1;
    out[id] = figure({ id, label, desc, src, date, field, priorField, rows: mine, priorRows: all.filter((r) => has(r, priorField)), ...(many ? { formula: `lines ${mine.map((r) => r.src_line_nbr).join(' + ')}` } : {}) });
  };
  make('debt.public_budget', 'Debt held by the public, as the budget measures it', 'Total borrowing from the public, as Table 6 of the Monthly Treasury Statement gives it at the close of the period: Treasury securities net of their unamortized premium and discount, plus securities issued by other agencies, minus the part of both held by government accounts, net of its discount. The budget, CBO and OMB use this measure. Debt held by the public at face value, as Debt to the Penny gives it, is a slightly different amount.', [T6.borrowing_from_public], 'close_month_acct_bal_amt', 'begin_year_acct_bal_amt');
  make('financing.deficit', 'The deficit to be financed', 'The deficit to be financed, as Table 6 gives it: positive for a deficit, negative for a surplus. It is compared with the surplus or deficit in the headline, with the sign the other way round, by OpenGov\'s check cross_table.mts6.deficit, which records any difference.', [T6.deficit]);
  make('financing.direct_loans', 'Loans made through federal programs', 'Net activity of the direct loan financing accounts: what the government lent through its loan programs, minus repayments, which can come out either way. The budget counts only the expected cost of a loan, not the loan itself, so this is not in the deficit. More lending than repayment has to be borrowed as well; more repayment than lending reduces what has to be borrowed.', [T6.direct_loans]);
  make('financing.guaranteed_loans', 'Loan guarantees, net', 'Net activity of the guaranteed loan financing accounts: fees and other money held against loans the government guarantees, minus what it paid out on them.', [T6.guaranteed_loans]);
  make('financing.cash_and_other_assets', 'Added to Treasury\'s cash and other assets', 'The change in Treasury\'s cash and monetary assets, the National Railroad Retirement Investment Trust\'s non-federal securities, and miscellaneous asset accounts, which can rise or fall. A rise is money borrowed and held, not spent; a fall is money already held that covers part of the deficit, so less has to be borrowed.', [T6.cash_and_monetary, T6.railroad_securities, T6.misc_assets]);
  make('financing.other_liabilities', 'Interest owed but not yet paid, and other liabilities', 'The change in interest owed to the public but not yet paid, allocations of Special Drawing Rights, deposit funds, and miscellaneous liabilities such as checks outstanding. A rise in these covers spending without borrowing.', [T6.accrued_interest, T6.sdr_allocations, T6.deposit_funds, T6.misc_liabilities]);
  make('financing.not_applied', 'Transactions not counted in this year\'s deficit', 'Transactions Treasury records in this fiscal year that are not applied to this year\'s surplus or deficit (Table 6, Schedule A gives them).', [T6.not_applied]);
  make('financing.borrowing_from_public', 'Borrowed from the public, as the budget counts it', 'The change in total borrowing from the public: what the deficit and the items above added to debt held by the public, as the budget measures it.', [T6.borrowing_from_public]);
  make('financing.held_by_public', 'Change in debt held by the public, at face value', 'The change in Treasury securities held outside the government\'s own accounts, at face value.', [T6.held_by_public]);
  make('financing.intragov', 'Change in debt owed to the government\'s own accounts', 'The change in Treasury securities held by federal trust funds and other government accounts, at face value.', [T6.intragov]);
  make('financing.total_securities', 'Change in total Treasury securities outstanding', 'The change in all Treasury securities outstanding, at face value: held by the public plus held by government accounts.', [T6.total_securities]);
  return out;
}

const TRUST_FIELDS = [
  ['in', 'fytd_rcpt_amt', 'money in', 'Everything the fund received, such as taxes or premiums credited to it, interest on its Treasury securities, and payments from other government accounts.'],
  ['out', 'fytd_outly_amt', 'money out', 'Everything the fund paid out: benefits, administrative costs, and payments to other accounts.'],
  ['excess', 'fytd_excess_amt', 'money in minus money out', 'What the fund took in minus what it paid out. Below zero means it paid out more than it took in.'],
  ['held_start', 'begin_year_acct_bal_amt', 'Treasury securities held at the start of the fiscal year', 'The fund\'s investments in federal securities at the start of the fiscal year.'],
  ['held_end', 'close_month_acct_bal_amt', 'Treasury securities held at the close of the period', 'The fund\'s investments in federal securities at the close of the period the statement covers.'],
];

/**
 * Figures from Table 8 of one statement: trust.<fund>.<in|out|excess|held_start|held_end> for the four funds in
 * FUNDS, and trust.total.<in|out>, the net budget receipts and outlays the table ends with. The year so far;
 * the table has no column for the year before. A blank field makes no figure.
 */
export function table8Figures(rows, date) {
  const src = 'mts_table_8';
  const { line } = lines(rows, src, date);
  const out = {};
  for (const fund of FUNDS) {
    const r = line(fund.line_code);
    for (const [part, field, what, desc] of TRUST_FIELDS) {
      if (!has(r, field)) continue;
      const id = `trust.${fund.key}.${part}`;
      out[id] = figure({ id, label: `${fund.label} fund: ${what}`, desc, src, date, field, rows: [r] });
    }
  }
  const total = line(T8.total);
  for (const [part, field, label, desc] of [['in', 'fytd_rcpt_amt', 'Net budget receipts, as Table 8 gives them', 'Total money in, as Table 8 of the same statement gives it.'], ['out', 'fytd_outly_amt', 'Net budget outlays, as Table 8 gives them', 'Total money out, as Table 8 of the same statement gives it.']]) {
    if (has(total, field)) out[`trust.total.${part}`] = figure({ id: `trust.total.${part}`, label, desc, src, date, field, rows: [total] });
  }
  return out;
}

/**
 * The debt split between lenders outside the government and the government's own accounts, from one row of
 * Debt to the Penny: debt.public and debt.intragov. `prior` is the row of the fiscal year-end before, or null.
 * A blank field (Debt to the Penny has no split before 1997) makes no figure.
 */
export function pennySplit({ src, row, prior }) {
  const out = {};
  for (const [id, field, label, desc] of [
    ['debt.public', 'debt_held_public_amt', 'Owed to lenders outside the government', 'Debt held by the public: Treasury securities owned by investors outside the federal government, the Federal Reserve among them, at face value.'],
    ['debt.intragov', 'intragov_hold_amt', 'Owed to the government\'s own accounts', 'Intragovernmental holdings: Treasury securities held by federal trust funds and other government accounts, such as the Social Security trust funds, at face value.'],
  ]) {
    const value = toCents(row[field]);
    if (value === null) continue;
    const before = prior ? toCents(prior[field]) : null;
    out[id] = withCents({ id, label, desc, value: toDollars(value), prior: toDollars(before), src, date: row.record_date, field, rows: [[null, null, row[field]]], calc: 'row' }, { value, prior: before });
  }
  return out;
}

/**
 * The Debt to the Penny row for a fiscal year-end: that day, or for a year-end on a weekend the Friday before
 * (the day Treasury's year-end figure is the debt of; see validate.mjs). null when the saved rows have neither.
 */
export function yearEndRow(rows, date) {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  const back = day === 6 ? 1 : day === 0 ? 2 : 0;
  const friday = new Date(Date.parse(`${date}T00:00:00Z`) - back * 86_400_000).toISOString().slice(0, 10);
  return rows.find((r) => r.record_date === date) ?? (back ? rows.find((r) => r.record_date === friday) : null) ?? null;
}

const SIX_D_FIELDS = 'record_date,src_line_nbr,classification_desc,begin_year_acct_bal_amt,close_month_acct_bal_amt';

/**
 * Which government accounts hold the debt the government owes itself, from Schedule D of Table 6: every row
 * with a closing balance, in published order. A blank balance is not listed. `total`, `trust_funds` and
 * `federal_funds` are the schedule's own totals. `parent_name` is the published name of the row a row is filed
 * beneath ("Civil Service Retirement and Disability Fund" for its row "Treasury Securities"), which has no
 * balance of its own and so is not listed.
 */
export function govAccounts(rows, date) {
  const src = 'mts_table_6d';
  const { line } = lines(rows, src, date);
  const sorted = [...rows].sort(byLine);
  const byId = new Map(sorted.map((r) => [r.classification_id, r]));
  const close = 'close_month_acct_bal_amt', begin = 'begin_year_acct_bal_amt';
  const listed = sorted.filter((r) => has(r, close));
  const parents = new Set(listed.map((r) => r.parent_id));
  const request = (filter, size) => `${API}${SOURCES[src].endpoint}?filter=record_date:eq:${date}${filter}&fields=${SIX_D_FIELDS}&page[size]=${size}`;
  const amount = (r) => ({ value: toDollars(toCents(r[close])), text: r[close], line: Number(r.src_line_nbr) });
  return {
    record_date: date,
    src,
    raw_path: rawFile(src, date),
    verify_url: request('', rows.length),
    total: amount(line(T6D.total)),
    trust_funds: amount(line(T6D.trust_funds)),
    federal_funds: amount(line(T6D.federal_funds)),
    rows: listed.map((r) => {
      const parent = byId.get(r.parent_id) ?? null;
      return {
        line: Number(r.src_line_nbr),
        name: r.classification_desc,
        parent_line: parent ? Number(parent.src_line_nbr) : null,
        parent_name: parent ? parent.classification_desc : null,
        level: Number(r.sequence_level_nbr),
        leaf: r.data_type_cd !== 'T' && !parents.has(r.classification_id),
        close: toDollars(toCents(r[close])),
        close_text: r[close],
        begin: has(r, begin) ? toDollars(toCents(r[begin])) : null,
        begin_text: has(r, begin) ? r[begin] : null,
        verify_url: request(`,src_line_nbr:eq:${r.src_line_nbr}`, 1),
      };
    }),
  };
}

/**
 * Schedule D's totals against the rows beneath them, at the close of the period. Each section (federal funds,
 * trust funds) is the sum of every row with an amount beneath it, a blank counting as nothing; its "Total
 * Treasury Securities" leaves out rows named "Agency Securities", which its "Total Agency Securities" is the
 * sum of; and the grand total is the two sections. Returns [{ line, name, own, parts }] in whole cents, one per
 * total that has an amount.
 */
export function scheduleDLevels(rows) {
  const close = 'close_month_acct_bal_amt';
  const byId = new Map(rows.map((r) => [r.classification_id, r]));
  const sectionOf = (r) => {
    let at = r;
    while (at && at.parent_id && byId.has(at.parent_id)) at = byId.get(at.parent_id);
    return at;
  };
  const cents = (r) => toCents(r[close]) ?? 0n;
  const sum = (list) => list.reduce((t, r) => t + cents(r), 0n);
  const agency = (r) => r.classification_desc.trim() === 'Agency Securities';
  const out = [];
  const sectionTotals = [];
  for (const section of rows.filter((r) => r.data_type_cd === 'S' && Number(r.sequence_level_nbr) === 1)) {
    const leaves = rows.filter((r) => r.data_type_cd === 'D' && r !== section && sectionOf(r) === section);
    for (const t of rows.filter((r) => r.data_type_cd === 'T' && r.parent_id === section.classification_id && has(r, close))) {
      const name = t.classification_desc.trim();
      const parts = /^Total Agency Securities/.test(name) ? leaves.filter(agency) : /^Total Treasury Securities/.test(name) ? leaves.filter((r) => !agency(r)) : leaves;
      out.push({ line: Number(t.src_line_nbr), name, own: cents(t), parts: sum(parts) });
      if (!/^Total (Agency|Treasury) Securities/.test(name)) sectionTotals.push(t);
    }
  }
  for (const t of rows.filter((r) => r.data_type_cd === 'T' && !byId.has(r.parent_id) && has(r, close))) {
    out.push({ line: Number(t.src_line_nbr), name: t.classification_desc.trim(), own: cents(t), parts: sum(sectionTotals) });
  }
  return out.sort((a, b) => a.line - b.line);
}

/** A published name without case, spaces or punctuation, so "TotalMarketable" (July 2005) is "Total Marketable". */
const bare = (name) => String(name).toLowerCase().replace(/[^a-z0-9]/g, '');
/** A published text that has a value, or null: Treasury's API writes a missing value as "null". */
const given = (text) => (text === null || text === undefined || text === 'null' || text === '' ? null : String(text));
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// --- Who holds the debt: Table OFS-2 of the Treasury Bulletin ---

/**
 * The owners Table OFS-2 lists, in the order the Bulletin prints them: OpenGov's key, a plain label, and the name
 * Treasury's API publishes. A name is matched without regard to case, spaces or punctuation. An owner that is not
 * here stops the build: its holdings would otherwise drop out of the list unseen.
 */
export const OWNERS = [
  { key: 'total', label: 'Total public debt', published: 'Total Public Debt' },
  { key: 'fed_and_accounts', label: 'Federal Reserve and government accounts', published: 'Federal Reserve And Government Accounts' },
  { key: 'privately_held', label: 'Privately held', published: 'Total Privately Held' },
  { key: 'depository_institutions', label: 'Depository institutions', published: 'Depository Institutions' },
  { key: 'savings_bonds', label: 'U.S. savings bonds', published: 'U.S. Savings Bonds' },
  { key: 'private_pensions', label: 'Private pension funds', published: 'Pension Funds - Private' },
  { key: 'state_local_pensions', label: 'State and local government pension funds', published: 'Pension Funds - State And Local Governments' },
  { key: 'insurance_companies', label: 'Insurance companies', published: 'Insurance Companies' },
  { key: 'mutual_funds', label: 'Mutual funds', published: 'Mutual Funds' },
  { key: 'state_local_governments', label: 'State and local governments', published: 'State And Local Governments' },
  { key: 'foreign_and_international', label: 'Foreign and international', published: 'Foreign And International' },
  { key: 'other_investors', label: 'Other investors', published: 'Other Investors' },
];
/** The nine kinds of private owner, which the Bulletin adds up to "Total Privately Held". */
export const PRIVATE_OWNERS = OWNERS.slice(3).map((o) => o.key);

/**
 * Table OFS-2 by quarter: [{ end_of_month, issue, rows: { <owner key>: row } }], oldest first. Each quarter is
 * filed under the issue of the Bulletin it was published in (record_date); were one filed under two issues, the
 * newer issue's rows are the ones used.
 */
export function ownershipQuarters(rows) {
  const owners = new Map(OWNERS.map((o) => [bare(o.published), o]));
  const quarters = new Map();
  for (const r of rows) {
    const o = owners.get(bare(r.securities_owner));
    if (!o) throw new Error(`${SOURCES.ofs2_ownership.title}, quarter ending ${r.end_of_month}: an owner OpenGov does not know, "${r.securities_owner}". Add it to OWNERS in src/debt.mjs.`);
    const q = quarters.get(r.end_of_month);
    if (q && q.issue > r.record_date) continue;
    if (!q || q.issue < r.record_date) quarters.set(r.end_of_month, { end_of_month: r.end_of_month, issue: r.record_date, rows: {} });
    const mine = quarters.get(r.end_of_month);
    if (mine.rows[o.key]) throw new Error(`${SOURCES.ofs2_ownership.title}, quarter ending ${r.end_of_month}, issue of ${r.record_date}: two rows for "${r.securities_owner}".`);
    mine.rows[o.key] = r;
  }
  return [...quarters.values()].sort((a, b) => byText(a.end_of_month, b.end_of_month));
}

/** An owner's holdings in a quarter, in whole cents (OFS-2 publishes billions of dollars to one decimal), or null when not published. */
export const holding = (quarter, key) => {
  const text = given(quarter.rows[key]?.securities_bil_amt);
  return text === null ? null : unitsToCents(text, 9);
};

/** A request for a quarter of Table OFS-2 as filed under its issue: every owner, or only `owner` (the name as published that quarter). */
export const ownershipRequest = (q, owner = null) =>
  apiRequest('ofs2_ownership', q.end_of_month, { filters: [`record_date:eq:${q.issue}`, ...(owner ? [`securities_owner:eq:${owner}`] : [])], fields: ['record_date', 'securities_owner', 'securities_bil_amt'], size: owner ? 1 : Object.keys(q.rows).length });

/**
 * debt-holders.json: every quarter of Table OFS-2, in billions of dollars as published, and the Federal Reserve's
 * holdings at each fiscal year-end, calculated: OFS-2's "Federal Reserve and Government Accounts" minus Debt to the
 * Penny's intragovernmental holdings on the same day (the year-end, or the Friday before one on a weekend). A
 * year-end with no Debt to the Penny day saved, or no published amount, has no Federal Reserve figure.
 * `detail` is false for a quarter whose private owners are not all published (the newest quarter, until the next
 * issue). Each `fed` entry carries its amount in whole cents as `cents` (not exported).
 * @param pennyFyEnd  the saved rows of Debt to the Penny on fiscal year-end days, or null
 */
export function debtHolders(rows, pennyFyEnd) {
  const src = 'ofs2_ownership';
  const quarters = ownershipQuarters(rows);
  const text = (q, key) => given(q.rows[key]?.securities_bil_amt);
  const publishedAs = (key) => [...quarters].reverse().find((q) => q.rows[key])?.rows[key].securities_owner ?? null;
  return {
    source: src,
    title: SOURCES[src].title,
    dataset_page: SOURCES[src].dataset_page,
    raw_path: rawFile(src),
    unit: 'billions of dollars, one decimal, as published',
    owners: OWNERS.map((o) => ({ key: o.key, label: o.label, published_as: publishedAs(o.key) })),
    quarters: quarters.map((q) => ({
      end_of_month: q.end_of_month,
      issue: q.issue,
      detail: PRIVATE_OWNERS.every((key) => text(q, key) !== null),
      values: Object.fromEntries(OWNERS.map((o) => [o.key, text(q, o.key) === null ? null : Number(text(q, o.key))])),
      text: Object.fromEntries(OWNERS.map((o) => [o.key, text(q, o.key)])),
      verify_url: ownershipRequest(q),
    })),
    fed: quarters.filter((q) => q.end_of_month.slice(5) === '09-30').flatMap((q) => {
      const day = pennyFyEnd ? yearEndRow(pennyFyEnd, q.end_of_month) : null;
      const both = holding(q, 'fed_and_accounts'), accounts = day ? toCents(day.intragov_hold_amt) : null;
      if (both === null || accounts === null) return [];
      const cents = both - accounts;
      return [withCents({
        end_of_month: q.end_of_month,
        value: toDollars(cents),
        unit: 'dollars',
        calc: 'difference',
        made_of: [
          { name: 'Federal Reserve and Government Accounts', source: src, text: text(q, 'fed_and_accounts'), unit: 'billions', verify_url: ownershipRequest(q, q.rows.fed_and_accounts.securities_owner) },
          { name: 'Intragovernmental holdings', source: 'debt_to_penny_fy_end', date: day.record_date, text: day.intragov_hold_amt, unit: 'dollars', verify_url: verifyUrl({ src: 'debt_to_penny_fy_end', date: day.record_date, field: 'intragov_hold_amt', rows: [[null, null, day.intragov_hold_amt]] }) },
        ],
      }, { value: cents })];
    }),
  };
}

/** Every published value of Table OFS-2 behind debt-holders.json: [{ series (owner key), period (end of the quarter), text }], `text` null where it is published with none. */
export const ownershipValues = (rows) => ownershipQuarters(rows).flatMap((q) => OWNERS.filter((o) => q.rows[o.key]).map((o) => ({ series: o.key, period: q.end_of_month, text: given(q.rows[o.key].securities_bil_amt) })));

// --- The average interest rate on the debt ---

/**
 * The types of security interest-rates.json follows, by the type and the name Treasury's API publishes them under
 * (matched without regard to case, spaces or punctuation). Treasury published Treasury Inflation-Protected
 * Securities as two series, notes and bonds, until October 2004, and as one from then; `tips` is that one.
 */
export const RATE_SERIES = [
  { key: 'total', label: 'All interest-bearing debt', security_type: 'Interest-bearing Debt', published: 'Total Interest-bearing Debt' },
  { key: 'marketable', label: 'Marketable securities', security_type: 'Marketable', published: 'Total Marketable' },
  { key: 'bills', label: 'Treasury bills', security_type: 'Marketable', published: 'Treasury Bills' },
  { key: 'notes', label: 'Treasury notes', security_type: 'Marketable', published: 'Treasury Notes' },
  { key: 'bonds', label: 'Treasury bonds', security_type: 'Marketable', published: 'Treasury Bonds' },
  { key: 'tips', label: 'Treasury Inflation-Protected Securities', security_type: 'Marketable', published: 'Treasury Inflation-Protected Securities (TIPS)' },
  { key: 'frn', label: 'Floating Rate Notes', security_type: 'Marketable', published: 'Treasury Floating Rate Notes (FRN)' },
  { key: 'gas', label: 'Securities held by government accounts', security_type: 'Non-marketable', published: 'Government Account Series' },
];

/** Average Interest Rates by month: [{ record_date, count (rows that month), rows: { <series key>: row } }], oldest first. */
function rateMonths(rows) {
  const series = new Map(RATE_SERIES.map((s) => [`${bare(s.security_type)}|${bare(s.published)}`, s]));
  const months = new Map();
  for (const r of rows) {
    if (!months.has(r.record_date)) months.set(r.record_date, { record_date: r.record_date, count: 0, rows: {} });
    const m = months.get(r.record_date);
    m.count++;
    const s = series.get(`${bare(r.security_type_desc)}|${bare(r.security_desc)}`);
    if (!s) continue;
    if (m.rows[s.key]) throw new Error(`${SOURCES.avg_interest_rates.title}, ${r.record_date}: two rows for ${s.label}, "${m.rows[s.key].security_desc}" and "${r.security_desc}".`);
    m.rows[s.key] = r;
  }
  return [...months.values()].sort((a, b) => byText(a.record_date, b.record_date));
}

/**
 * interest-rates.json: the average interest rate, in percent as published (3.363 is 3.363%), on each type of
 * security in RATE_SERIES at the end of every month. A month without a rate for all interest-bearing debt stops
 * the build. `verify_url` asks for every row of the month.
 */
export function interestRates(rows) {
  const src = 'avg_interest_rates';
  const months = rateMonths(rows);
  for (const m of months) if (given(m.rows.total?.avg_interest_rate_amt) === null) throw new Error(`${SOURCES[src].title}, ${m.record_date}: no average rate for all interest-bearing debt ("Total Interest-bearing Debt"). Has Treasury changed the table?`);
  const newest = (key) => [...months].reverse().find((m) => m.rows[key])?.rows[key] ?? null;
  const text = (m, key) => given(m.rows[key]?.avg_interest_rate_amt);
  return {
    source: src,
    title: SOURCES[src].title,
    dataset_page: SOURCES[src].dataset_page,
    raw_path: rawFile(src),
    note: "Treasury's averages leave out Treasury Inflation-Protected Securities and Floating Rate Notes.",
    series: RATE_SERIES.map((s) => ({ key: s.key, label: s.label, security_type: newest(s.key)?.security_type_desc ?? s.security_type, published_as: newest(s.key)?.security_desc ?? null })),
    months: months.map((m) => ({
      record_date: m.record_date,
      rates: Object.fromEntries(RATE_SERIES.map((s) => [s.key, text(m, s.key) === null ? null : Number(text(m, s.key))])),
      text: Object.fromEntries(RATE_SERIES.map((s) => [s.key, text(m, s.key)])),
      verify_url: apiRequest(src, m.record_date, { fields: ['security_type_desc', 'security_desc', 'avg_interest_rate_amt'], size: m.count }),
    })),
  };
}

/** Every published rate behind interest-rates.json: [{ series, period (the month's last day), text }], `text` null where it is published with none. */
export const rateValues = (rows) => rateMonths(rows).flatMap((m) => RATE_SERIES.filter((s) => m.rows[s.key]).map((s) => ({ series: s.key, period: m.record_date, text: given(m.rows[s.key].avg_interest_rate_amt) })));

// --- Interest Expense, against Table 5 ---

/**
 * The two lines of Table 5 that Interest Expense is checked against: interest on public issues (counted as it
 * accrues) and on special issues, the securities government accounts hold (counted when paid). Their ids are made
 * from Treasury's names, the same in every statement saved in December 2026.
 */
export const INTEREST_T5 = {
  public: 'agency.department_of_the_treasury.interest_on_the_public_debt.interest_on_treasury_debt_securities_gross.public_issues_accrual_basis',
  gas: 'agency.department_of_the_treasury.interest_on_the_public_debt.interest_on_treasury_debt_securities_gross.special_issues_cash_basis',
};

/**
 * Interest Expense for one month, the fiscal year so far, in whole cents: its two categories, interest on public
 * issues and on the Government Account Series, and within the second the rows it calls "Restoration of Interest"
 * (in fiscal year 2025, $4,411,452,875.92, booked in July 2025), which Table 5's special issues leave out.
 * A blank amount counts as nothing.
 */
export function interestExpenseTotals(rows) {
  const sum = (match) => rows.filter(match).reduce((t, r) => t + (toCents(r.fytd_expense_amt) ?? 0n), 0n);
  const category = (name) => (r) => bare(r.expense_catg_desc) === bare(name);
  return {
    public: sum(category('Interest Expense on Public Issues')),
    gas: sum(category('Interest Expense on Govt Account Series')),
    restoration: sum((r) => category('Interest Expense on Govt Account Series')(r) && bare(r.expense_type_desc) === bare('Restoration of Interest')),
  };
}
