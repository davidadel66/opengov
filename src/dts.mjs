// Treasury's cash (sources.mjs dts_cash): Table I of the Daily Treasury Statement, the Operating Cash Balance, as Treasury's API
// gives it, one saved file per calendar year, each row as returned (in millions of dollars). Pure: fetch.mjs asks Treasury's API
// and decides what is saved; the build reads each day's closing balance with dtsClosing.
//
// Table I has named the same account three ways, and printed its closing balance in two places:
//   October 2005 to September 2021   "Federal Reserve Account", its "Closing Balance Today" (close_today_bal), beside Treasury's
//                                    other accounts: Tax and Loan Note accounts at banks (to 2012), the Supplementary Financing
//                                    Program's account (2008 to 2022), and short-term cash investments
//   October 2021 to 15 April 2022    "Treasury General Account (TGA)", its close_today_bal
//   from 18 April 2022               four lines about the Treasury General Account alone: its opening balance, deposits,
//                                    withdrawals, and "Treasury General Account (TGA) Closing Balance", whose amount Treasury's API
//                                    gives in the "Opening Balance Today" column (open_today_bal; close_today_bal is null)
// The first, second and fourth are the same account, Treasury's cash at the Federal Reserve, so they make one closing balance a day
// across all three. Every other line is kept as saved and not drawn. A name Treasury has not used before is refused: it may be the
// closing balance under a new name, or a new account, and a person has to look (DTS_CLOSING, DTS_OTHER).

import { API, SOURCES } from './sources.mjs';

/** The fields asked for: what tells a row apart, and both balances a closing balance can be in. */
export const DTS_FIELDS = ['record_date', 'account_type', 'open_today_bal', 'close_today_bal', 'src_line_nbr'];

/** The request for one calendar year's rows of Table I. */
export const dtsUrl = (year) => `${API}${SOURCES.dts_cash.endpoint}?fields=${DTS_FIELDS.join(',')}&filter=record_date:gte:${year}-01-01,record_date:lte:${year}-12-31&sort=record_date,src_line_nbr`;

/** The request that returns one day's closing balance row: the row of its account, that day, and the column it is in. */
export const dtsRowUrl = (date, account, field) => `${API}${SOURCES.dts_cash.endpoint}?filter=record_date:eq:${date},account_type:eq:${account.replace(/ /g, '%20')}&fields=record_date,account_type,${field}`;

/**
 * The years a run asks for, in the order asked: the calendar year of `now` on every run; the year before too in January, so that its
 * last days are taken; and each earlier year from the first that is not saved (`saved(year)` is false), newest first.
 */
export function dtsYears(now, saved) {
  const current = Number(String(now).slice(0, 4)), first = SOURCES.dts_cash.first_year;
  const out = [String(current)];
  if (String(now).slice(5, 7) === '01' && current - 1 >= first) out.push(String(current - 1));
  for (let y = current - 1; y >= first; y--) if (!out.includes(String(y)) && !saved(String(y))) out.push(String(y));
  return out;
}

/** The names under which Table I gives the Treasury General Account's closing balance, and the column it is in under each. */
export const DTS_CLOSING = {
  'Federal Reserve Account': 'close_today_bal',
  'Treasury General Account (TGA)': 'close_today_bal',
  'Treasury General Account (TGA) Closing Balance': 'open_today_bal',
};

/** The other names Table I has used, as Treasury's API writes them (some cut short), each kept as saved and not drawn. */
export const DTS_OTHER = [
  'Tax and Loan Note Accounts (Table V)', 'Account Tax and Loan Note Accounts (Table V)',
  'Supplementary Financing Prog', 'Supplementary Financing Program', 'Supplementary Financing Programs', 'Supplementary Financing Program Account',
  'Financial Institution Account', 'Financial Institution Accoun',
  'Short-Term Cash Investments (Table V)', 'Account Short-Term Cash Investments (Table V)',
  'Treasury General Account (TGA) Opening Balance', 'Total TGA Deposits (Table II)', 'Total TGA Withdrawals (Table II) (-)',
];

const AMOUNT = /^-?\d+$/;
const some = (list) => `${list.slice(0, 3).join(', ')}${list.length > 3 ? `, and ${list.length - 3} more` : ''}`;

/**
 * Each business day's closing balance of the Treasury General Account in one year's rows of Table I: [{ date, text (millions of
 * dollars, as published), account_type, field, line }], oldest first. Refused, each with the reason: a name Table I is not known to
 * use; a day with no closing balance, or with two; a closing balance that is not a whole number of millions (Treasury prints whole
 * millions); a date not of `year`.
 */
export function dtsClosing(rows, year) {
  const where = `Treasury's Daily Treasury Statement, Table I, for ${year}`;
  const unknown = [...new Set(rows.map((r) => r.account_type).filter((a) => !(a in DTS_CLOSING) && !DTS_OTHER.includes(a)))];
  if (unknown.length) throw new Error(`${where} has a line OpenGov does not know: ${unknown.map((a) => `"${a}"`).join(', ')}. It may be the Treasury General Account's closing balance under a new name, or a new account, so the answer is not taken until a person has looked (DTS_CLOSING and DTS_OTHER in src/dts.mjs)`);
  const outside = [...new Set(rows.map((r) => r.record_date).filter((d) => !String(d).startsWith(`${year}-`)))];
  if (outside.length) throw new Error(`${where} has ${outside.length} day(s) not of ${year} (${some(outside)})`);
  const out = [];
  for (const [date, list] of Map.groupBy(rows, (r) => r.record_date)) {
    const closing = list.filter((r) => r.account_type in DTS_CLOSING);
    if (closing.length !== 1) throw new Error(`${where} gives ${date} ${closing.length ? `${closing.length} closing balances of the Treasury General Account` : 'no closing balance of the Treasury General Account'}`);
    const [r] = closing, field = DTS_CLOSING[r.account_type], text = r[field];
    if (!AMOUNT.test(String(text))) throw new Error(`${where} gives the Treasury General Account's closing balance on ${date} as "${text}" (${field}), which is not a whole number of millions of dollars`);
    out.push({ date, text, account_type: r.account_type, field, line: r.src_line_nbr ?? null });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}
