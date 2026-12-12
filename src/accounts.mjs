// OMB's accounts beneath each budget function, and the President's request. Pure: the pinned edition's saved tables (read
// by history.mjs) and Public Budget Database files in, data out. No network, no files.
//
// Paid out, account by account (accounts/<fy>.json). Treasury's statements give each purpose's net outlays but no
// breakdown of it by account. OMB's Public Budget Database does: net outlays by account and subfunction, in thousands of
// dollars, for every year. Each year from 2015 to OMB's last actual year is built from it, beneath the published amounts of
// each function and subfunction (Table 3.2) and each function's budget authority (Table 5.1), with Treasury's own amount
// for the purpose beside them. OMB is a second compilation of the same agency reports, so the two can differ (see the
// compilation checks in validate.mjs); OMB's figures are never put in Treasury's place.
//   - An account's amount is the sum of its database rows in that subfunction (one row per category: discretionary or
//     mandatory, grant or not, on- or off-budget). Each row is kept with its worksheet row and published text.
//   - An account with no outlays and no budget authority in the year is left out. One with outlays below zero (premiums,
//     the government's own contributions) is kept. An account that has budget authority in a subfunction but no row of
//     outlays there has no net outlays to give, and is left out; its budget authority is inside Table 5.1's function total.
//   - OMB's estimate columns never feed it: a year's accounts are actual only once the next President's budget is out.
//   - The build stops when an account has outlays in a subfunction that Table 3.2 does not have, or in Allowances (920),
//     which has no amount in an actual year: its money would otherwise vanish from the purpose.
//
// The President's request (request.json). Table 3.1 (outlays by function) and Table 2.1 (receipts) in the columns or rows
// headed "{year} estimate": OMB's estimate for the year in progress when the Budget was released, and the year the Budget
// is for, which is the President's request. A proposal to Congress: not law and not money spent. Treasury's figure for the
// estimate year is set beside it once Treasury's September statement for that year exists.

import { toDollars, withCents, rawFile } from './sources.mjs';
import { DATABASE, databaseColumns, letter } from './omb.mjs';
import { FUNCTIONS, FIRST_TREASURY_YEAR, functionRows, subfunctionRows, columnCell, estimateCell, functionOf, publishedText, amountCents, PLACEHOLDERS } from './history.mjs';

/** The first year whose accounts are built: the first year of Treasury's statements, whose purposes they sit beneath. */
export const ACCOUNTS_FROM = FIRST_TREASURY_YEAR;

/** The column letter of a database file's identifying column, by its header (see DATABASE in omb.mjs). */
const col = (kind, name) => letter(DATABASE[kind].head.indexOf(name));

/** What tells a file's rows of one account apart, as the export names a row: its categories, joined. */
const CATEGORIES = {
  outlays: ['BEA Category', 'Grant/non-grant split', 'On- or Off- Budget'],
  budauth: ['BEA Category', 'On- or Off- Budget'],
};

/**
 * A database file's rows grouped by subfunction and account: Map(subfunction code -> Map(account key -> { cells, rows })),
 * with the file's year columns (Map(fy -> letter)). The account key is OMB's agency, bureau and account codes joined
 * ("009-38-8004"), the same in the outlays and budget authority files.
 */
function groupRows(file, kind, edition) {
  const years = databaseColumns(kind, file.rows[0].cells, edition);
  const [A, C, E, I] = ['Agency Code', 'Bureau Code', 'Account Code', 'Subfunction Code'].map((n) => col(kind, n));
  const bySub = new Map();
  for (const r of file.rows.slice(1)) {
    const x = r.cells;
    const sub = String(x[I] ?? '').trim();
    const key = `${x[A]}-${x[C]}-${x[E]}`;
    const accounts = bySub.get(sub) ?? bySub.set(sub, new Map()).get(sub);
    (accounts.get(key) ?? accounts.set(key, { cells: x, rows: [] }).get(key)).rows.push(r);
  }
  return { years, bySub };
}

/** One row's published amount for an actual year: its text and whole cents. A blank or a mark of OMB's stops the build. */
function amountOf(r, kind, column, fy) {
  const where = `OMB Public Budget Database, ${kind === 'budauth' ? 'budget authority' : kind}, worksheet row ${r.line}, column ${column} (${fy})`;
  const text = publishedText(r.cells[column], where);
  if (text === null || Object.hasOwn(PLACEHOLDERS, text)) throw new Error(`${where} holds ${JSON.stringify(r.cells[column] ?? null)}, not an amount. Every account has an amount in every actual year. Nothing was built.`);
  return { text, cents: amountCents(text, 'thousands') };
}

/** An account's rows in one year: [[worksheet row, its categories joined, published text]] and their sum in whole cents. */
function rowsOf(account, kind, column, fy) {
  const names = CATEGORIES[kind].map((n) => col(kind, n));
  let cents = 0n;
  const rows = account.rows.map((r) => {
    const a = amountOf(r, kind, column, fy);
    cents += a.cents;
    return [r.line, names.map((c) => String(r.cells[c] ?? '').trim()).join(' · '), a.text];
  });
  return { rows, cents };
}

/** A subfunction's name as Table 3.2 gives it, without its code: "051 Subtotal, Department of Defense-Military" -> "Department of Defense-Military". */
const titleOf = (label) => String(label).trim().replace(/^\d{3} /, '').replace(/^Subtotal, /, '');

/**
 * A part of a finished year (a purpose) as Treasury restated it: the next September statement's prior-year column, else the
 * year's own September statement. The same amount the compilation checks hold OMB's to (validate.mjs). Null without a
 * September statement of the year.
 */
export function treasuryPart(statements, fy, id) {
  const y = statements.get(fy), next = statements.get(fy + 1);
  const later = next?.figures[id];
  if (later && later.cents.prior !== null) return withCents({ value: toDollars(later.cents.prior), figure_id: id, from: `statement of ${next.record_date}, prior-year column` }, later.cents.prior);
  const own = y?.figures[id];
  return own ? withCents({ value: own.value, figure_id: id, from: `statement of ${y.record_date}` }, own.cents.value) : null;
}

/**
 * accounts/<fy>.json for each year from 2015 to OMB's last actual year: [{ fiscal_year, ... }] as the export schema gives it,
 * each account's exact cents and its number of rows attached (withCents: { value, budget_authority, row_count }). Null unless Tables 1.1, 3.2 and 5.1 and the
 * outlays and budget authority files of the database are saved.
 * @param tables    the pinned edition's tables, read (history.mjs readTables)
 * @param database  { outlays, budauth }: the saved database files
 * @param years     the statement years (transform.buildYear, with build.mjs's figures)
 * @param edition   { budget_year, title, released }
 */
export function accountsOf({ tables, database, years, edition }) {
  if (['1.1', '3.2', '5.1'].some((t) => !tables[t]) || !database?.outlays || !database?.budauth) return null;
  const budgetYear = edition.budget_year;
  const last = tables['1.1'].last;
  const t32 = tables['3.2'], t51 = tables['5.1'];
  for (const t of [t32, t51]) if (t.last < last) throw new Error(`OMB Historical Tables, Table ${t.table}: its last actual year is ${t.last}, before ${last}, Table 1.1's. Nothing was built.`);
  const s32 = subfunctionRows(t32), s51 = subfunctionRows(t51);
  const outlays = groupRows(database.outlays, 'outlays', budgetYear), budauth = groupRows(database.budauth, 'budauth', budgetYear);
  const statements = new Map(years.filter((y) => y.complete).map((y) => [y.fiscal_year, y]));
  const withId = new Map(FUNCTIONS.map((f) => [f.code, f]));
  const fileOf = (kind) => ({ url: database[kind].request?.url ?? database[kind].url, raw_path: rawFile('omb_budget_database', `${budgetYear}-${kind}`), xlsx_sha256: database[kind].request?.xlsx_sha256 ?? null });
  const [A, B, C, D, E, F, H] = ['Agency Code', 'Agency Name', 'Bureau Code', 'Bureau Name', 'Account Code', 'Account Name', 'CGAC Agency Code'].map((n) => col('outlays', n));
  const out = [];
  for (let fy = Math.max(ACCOUNTS_FROM, t32.first, DATABASE.outlays.from); fy <= last; fy++) {
    const oCol = outlays.years.get(fy), bCol = budauth.years.get(fy);
    // Every account with outlays this year must sit in a subfunction of Table 3.2 under a function OpenGov shows.
    for (const [sub, accounts] of outlays.bySub) {
      const paid = [...accounts.values()].find((a) => rowsOf(a, 'outlays', oCol, fy).cents !== 0n);
      if (!paid) continue;
      const name = `"${paid.cells[F]}" (account ${paid.cells[A]}-${paid.cells[C]}-${paid.cells[E]})`;
      if (!s32.subfunctions.has(sub)) throw new Error(`OMB Public Budget Database: ${name} has outlays in ${fy} in subfunction ${sub}, which Table 3.2 does not have. Its money would vanish from its purpose, so nothing was built.`);
      if (!withId.get(functionOf(sub))?.id) throw new Error(`OMB Public Budget Database: ${name} has outlays in ${fy}, an actual year, in subfunction ${sub}, under ${withId.get(functionOf(sub))?.label ?? `function ${functionOf(sub)}`}, which has no amount in an actual year. Nothing was built.`);
    }
    const functions = {};
    for (const f of FUNCTIONS.filter((f) => f.id)) {
      const subfunctions = [...s32.subfunctions].filter(([code]) => functionOf(code) === f.code).map(([code, row]) => {
        const accounts = [];
        for (const [key, account] of outlays.bySub.get(code) ?? []) {
          const paid = rowsOf(account, 'outlays', oCol, fy);
          const ba = budauth.bySub.get(code)?.get(key);
          const authority = ba && bCol ? rowsOf(ba, 'budauth', bCol, fy) : null;
          if (paid.cents === 0n && !authority?.cents) continue;
          const x = account.cells;
          accounts.push(withCents({
            key,
            // The account as Treasury's account symbols and USAspending.gov's federal accounts write it: the agency's CGAC
            // code and the main account. OMB's codes of six digits are its own receipt accounts, not a Treasury symbol.
            treasury_account: x[H] && /^\d{4}$/.test(x[E]) ? `${x[H]}-${x[E]}` : null,
            name: x[F],
            agency: x[B],
            bureau: x[D],
            value: toDollars(paid.cents),
            calc: paid.rows.length > 1 ? 'sum' : 'row',
            rows: paid.rows,
            budget_authority: authority ? toDollars(authority.cents) : null,
            budget_authority_rows: authority?.rows ?? [],
          }, { value: paid.cents, budget_authority: authority?.cents ?? null, row_count: paid.rows.length }));
        }
        accounts.sort((a, b) => (a.cents.value === b.cents.value ? (a.key < b.key ? -1 : a.key > b.key ? 1 : 0) : a.cents.value > b.cents.value ? -1 : 1));
        return { code, title: titleOf(row.label), amount: columnCell(t32, row, fy), accounts };
      });
      functions[f.id] = {
        code: f.code,
        label: f.label,
        omb_total: columnCell(t32, s32.functions.get(f.code), fy),
        budget_authority: t51.yearColumn.has(fy) ? columnCell(t51, s51.functions.get(f.code), fy) : null,
        treasury: treasuryPart(statements, fy, f.id),
        subfunctions,
      };
    }
    out.push({
      fiscal_year: fy,
      edition: budgetYear,
      source: 'omb_budget_database',
      measure: 'net outlays',
      unit: 'thousands of dollars, as published',
      outlays: fileOf('outlays'),
      budget_authority: fileOf('budauth'),
      functions,
    });
  }
  return out;
}

/**
 * request.json: the President's request for the year the Budget is for, OMB's estimate for the year before it (the year in
 * progress at release), and Treasury's figure for that year once its September statement exists. Null unless Tables 1.1,
 * 2.1 and 3.1 are saved. Every amount is a cell of an estimate column or row, never of an actual year; the balance is
 * calculated (receipts minus outlays), since OMB's Table 1.1 gives no estimate.
 */
export function requestOf({ tables, years, edition }) {
  if (['1.1', '2.1', '3.1'].some((t) => !tables[t])) return null;
  const last = tables['1.1'].last, estimateYear = last + 1, requestYear = edition.budget_year;
  if (requestYear <= estimateYear) throw new Error(`OMB's Budget for Fiscal Year ${requestYear} gives ${last} as its last actual year, so it has no year in progress apart from the year it is for. Nothing was built.`);
  const t31 = tables['3.1'], t21 = tables['2.1'];
  const fn = functionRows(t31);
  const cell = (t, fy, of, what) => {
    const c = estimateCell(t, fy, of);
    if (!c) throw new Error(`OMB Historical Tables, Table ${t.table}: it has no estimate for ${fy} (${what}). Has OMB changed the table? Nothing was built.`);
    return c;
  };
  const y = years.find((x) => x.fiscal_year === estimateYear && x.complete) ?? null;
  const actual = (id) => (y?.figures[id] ? withCents({ value: y.figures[id].value, figure_id: id, file: `fiscal-years/${estimateYear}.json` }, y.figures[id].cents.value) : null);
  const total = (t, of, what) => {
    const both = { estimate: cell(t, estimateYear, of, what), request: cell(t, requestYear, of, what) };
    for (const c of Object.values(both)) if (c.cents === null) throw new Error(`OMB Historical Tables, Table ${t.table}: ${what} has no amount in row ${c.row} ("${c.label}"), column "${c.column}": it reads "${c.text}". Nothing was built.`);
    return both;
  };
  const outlays = total(t31, fn.total, 'total outlays'), receipts = total(t21, 'total', 'total receipts');
  const difference = (key) => receipts[key].cents - outlays[key].cents;
  return {
    edition: requestYear,
    title: `The President's Budget for Fiscal Year ${requestYear}`,
    released: edition.released,
    last_actual_year: last,
    estimate_year: estimateYear,
    request_year: requestYear,
    tables: Object.fromEntries([t31, t21].map((t) => [t.table, { url: t.url, raw_path: rawFile('omb_historical_tables', `${t.edition ?? requestYear}-${t.table}`) }])),
    functions: FUNCTIONS.map((f) => {
      const row = fn.byCode.get(f.code);
      return { figure_id: f.id, code: f.code, label: f.label, estimate: cell(t31, estimateYear, row, f.label), request: cell(t31, requestYear, row, f.label), treasury_actual: f.id ? actual(f.id) : null };
    }),
    totals: {
      outlays: { ...outlays, treasury_actual: actual('outlays.total') },
      receipts: { ...receipts, treasury_actual: actual('receipts.total') },
      balance: withCents({ estimate: toDollars(difference('estimate')), request: toDollars(difference('request')), calc: 'difference', treasury_actual: actual('balance') }, { estimate: difference('estimate'), request: difference('request') }),
    },
  };
}
