// Cross-checks the built figures against other tables, other datasets, and another publisher.
// Pure functions: built years and saved rows in, a list of results out. No network.
//
// Status of a result:
//   pass     the two numbers agree within the stated tolerance
//   fail     they do not, and they should: something is wrong and needs a person
//   revised  Treasury has since published a different number for a finished year (expected; recorded, not an error)
//   known    a mismatch a person has looked at and explained in validation/known-discrepancies.json;
//            it stays recorded, and turns back into a failure if either of the two numbers changes
//   skipped  the check was not run, and `detail` says why: the other source has not published this
//            period, does not cover it, or was not downloaded
//
// A check that cannot run is still recorded, as skipped. Nothing is left out silently, so the number
// of checks that ran can be read from the results.

// Amounts are compared in whole cents (BigInt), exactly. A result reports them in dollars, which is
// what the JSON export publishes, and keeps the cents for the database as `result.cents`
// ({ ours, theirs, diff }; see withCents in sources.mjs).

import { STATES, STATE_FIPS, SOURCES, toCents, toDollars, centsText, unitsToCents, withCents, rawFile } from './sources.mjs';
import { fedKeyOf } from './fed-ddp.mjs';
import { T6, T6_IDENTITIES, T6D, T8, FUNDS, lines, yearEndRow, scheduleDLevels, INTEREST_T5, interestExpenseTotals, ownershipQuarters, holding, PRIVATE_OWNERS } from './debt.mjs';
import { monthsOf, gdpOf, quartersOf, spanWords, vintageOrder } from './perspective.mjs';
import { TABLE_IDS, FUNCTIONS, RECEIPTS, HISTORY_FROM, FIRST_TREASURY_YEAR, rowCell, columnCell, functionRows, subfunctionRows, functionOf, publishedText, amountCents } from './history.mjs';
import { databaseColumns, DATABASE, DATABASE_FILES } from './omb.mjs';
import { readVintage, vintageLabel, billionsToCents } from './projections.mjs';
import { FROM, cdirPresidencies, ordinal } from './terms.mjs';
import { TYPES as BILL_KINDS, CONGRESS, keyOf as billKey } from './billstatus.mjs';

// Each tolerance is the smallest the saved data allows. The largest real difference seen under each one
// is given as it stood in December 2026 (13 statements; year-end debt for fiscal years 1789 to 2026).
// Never widen one to make a failure go away: record the discrepancy in known-discrepancies.json instead.
export const TOLERANCE = {
  // Dollars. Treasury's own numbers against each other (the parts of a statement against its totals,
  // two tables of one statement, two Treasury datasets) must agree to the cent. Every one of these
  // checks differs by 0 cents, except the $18.00 between two Treasury datasets for fiscal year 1999,
  // which is recorded in known-discrepancies.json.
  exact: 0,
  // A later statement may revise a finished year. The largest revision is $16,655,908,669.23, which is
  // 0.25% of fiscal year 2024's spending. A change larger than this share of the year's total spending
  // is not taken for a revision: it fails until a person has looked.
  revision_share: 0.01,
  // Dollars. Table 6 of the September statement gives debt held by the public at the close of the year, and
  // so does Debt to the Penny for the same day, each to the cent, and they are not the same amount: in all 12
  // year-ends compared (fiscal years 2015 to 2026) Table 6 is $658,125.31 (2015) to $904,377.67 (2021) lower.
  // Neither publisher explains it. Debt held by government accounts agrees to the cent in every one of them.
  mts6_public: 1_000_000,
  // Dollars. Table 6 gives the change in total Treasury securities over the year from opening balances it rounds
  // (to the million in some years), so the change is off Historical Debt Outstanding's by $0.00 (2015) to
  // $215,000.00 (2016) in the 12 years compared, and by $2.81 in 2025.
  mts6_total_change: 1_000_000,
  // Dollars. Table OFS-2 of the Treasury Bulletin publishes billions of dollars to one decimal, each amount rounded
  // on its own, so its sums are off by its rounding. In the 67 quarters saved in December 2026 (March 2010 to
  // September 2026) its nine kinds of private owner add up to within $0.2 billion of "Total Privately Held" (exactly
  // $0.2 billion in three quarters), and the Federal Reserve and government accounts plus privately held to within
  // $0.1 billion of the total.
  ofs2_private: 200_000_000,
  ofs2_parts: 100_000_000,
  // Dollars. OFS-2's total at the end of September, to $0.1 billion, against Debt to the Penny's to the cent on
  // the same day: half of OFS-2's last digit. 16 of the 17 year-ends compared (2010 to 2026) are within it; 2023
  // is not, and is recorded in known-discrepancies.json.
  ofs2_penny: 50_000_000,
  // Shares, not dollars. BEA revises GDP in the months after a quarter and in each September's annual update: fiscal year
  // 2025 rose 0.38% in September 2026, 2024 by 0.23%. A change of more than this share of the release before is not
  // taken for a revision: it fails until a person has looked (a misread file, a series that is not GDP).
  gdp_revision_share: 0.05,
  // Each vintage of the Census Bureau's estimates revises the years since the last census: Vintage 2025 moved 1 July 2024
  // by -107,191 (-0.03%). More than this share is not taken for a revision.
  population_revision_share: 0.01,
  // Dollars. OMB against Treasury (the compilation checks): OMB publishes millions of dollars, each amount rounded on its
  // own, so a part, or a total OMB adds up from rounded parts, can be a few units of its last digit away from Treasury's
  // cents. Medicare, which both publish from the same trust fund accounts, is within $2.52 million in every year compared.
  // A difference above this is recorded in known-discrepancies.json with both amounts, never absorbed here.
  omb_compilation: 3_000_000,
  // Dollars. OMB against itself, each sum of amounts rounded to the million on their own: the 7 types of receipt against
  // Table 2.1's total, the 20 function rows against Table 3.1's total, receipts minus outlays against the surplus or deficit,
  // and each function or subfunction against the same row of another table or the sum of its accounts (thousands).
  omb_receipts_parts: 5_000_000,
  omb_functions_parts: 10_000_000,
  omb_balance: 1_000_000,
  omb_rows: 1_000_000,
  // Percentage points. Table 1.2 gives each share of GDP to one decimal, so a share worked out from Tables 1.1 and 10.1 can
  // be up to half of that away. A year read against the wrong year's GDP is off by far more.
  omb_ratio_points: 0.05,
  // Dollars. OMB's Federal Reserve holdings (Table 7.1, millions) against Treasury's, worked out from Table OFS-2 of the
  // Treasury Bulletin, which publishes billions of dollars to one decimal.
  omb_fed_holdings: 100_000_000,
  // GDP of a fiscal year, BEA's newest release against OMB's Table 10.1: within $50 million (OMB publishes billions to three
  // decimals and takes the mean of the same four quarters) passes; a larger difference up to this share is BEA's revision
  // since OMB's edition (`revised`); beyond it, a misread.
  gdp_omb: 50_000_000,
  gdp_omb_revision_share: 0.05,
  // Dollars. CBO's baseline gives its first year, an actual year, in billions of dollars to three decimals: $1 million, each
  // amount rounded on its own, and the deficit is its receipts minus its outlays. The newest vintage (February 2026) is
  // $0.47 million, $0.34 million and $0.81 million from Treasury's totals as last revised for 2025. The two older vintages
  // were made before Treasury's later figures and are recorded in known-discrepancies.json.
  cbo_actual: 1_000_000,
  // Dollars. The Federal Reserve's Treasury securities in H.4.1 (millions, a Wednesday's level) against what OpenGov calculates from
  // Table OFS-2 (billions to one decimal) and Debt to the Penny on the same day. In December 2026, the three fiscal year-ends that fell
  // on a Wednesday since 2010 differed by $16.1 million (2020) to $26.4 million (2026).
  h41_fed_holdings: 100_000_000,
};

/** Debt to the Penny has a figure for every business day from this date on. */
const PENNY_START = '1993-04-01';

const dollars = (str) => toDollars(toCents(str));
const abs = (n) => (n < 0n ? -n : n);
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const weekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();
const daysBefore = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

/** A check that was not run. `ours` is whole cents, or null when the check is not about one amount. */
const skipped = ({ fiscal_year, check_id, kind, name, ours = null, tolerance = null, compared_with, detail }) =>
  withCents({ fiscal_year, check_id, kind, name, ours: toDollars(ours), theirs: null, diff: null, tolerance, status: 'skipped', compared_with, detail }, { ours, theirs: null, diff: null });

/** `ours` and `theirs` are whole cents; `tolerance` is dollars. A missing `theirs` is recorded as skipped, with `detail` as the reason. */
function result({ fiscal_year, check_id, kind, name, ours, theirs, tolerance, compared_with, detail = null, onMismatch = 'fail' }) {
  if (theirs === null || theirs === undefined) return skipped({ fiscal_year, check_id, kind, name, ours, tolerance, compared_with, detail: detail ?? 'Not published by the other source yet.' });
  const diff = ours - theirs;
  const pass = abs(diff) <= BigInt(Math.floor(tolerance * 100));
  return withCents({ fiscal_year, check_id, kind, name, ours: toDollars(ours), theirs: toDollars(theirs), diff: toDollars(diff), tolerance, status: pass ? 'pass' : onMismatch, compared_with, detail: pass ? null : detail }, { ours, theirs, diff });
}

/** MTS Table 1 lists two fiscal years, each ending in a "Year-to-Date" row. Returns Map(fy -> totals). */
export function parseTable1(rows) {
  const out = new Map();
  let fy = null;
  for (const r of [...rows].sort((a, b) => Number(a.src_line_nbr) - Number(b.src_line_nbr))) {
    const head = /^FY (\d{4})/.exec(r.classification_desc);
    if (head) fy = Number(head[1]);
    else if (fy && /^Year-to-Date/i.test(r.classification_desc)) {
      const deficit = toCents(r.current_month_dfct_sur_amt);
      out.set(fy, {
        row: r,
        receipts: dollars(r.current_month_gross_rcpt_amt),
        outlays: dollars(r.current_month_gross_outly_amt),
        // Table 1 reports a deficit as a positive number; everywhere else a deficit is negative.
        balance: -dollars(r.current_month_dfct_sur_amt),
        cents: { receipts: toCents(r.current_month_gross_rcpt_amt), outlays: toCents(r.current_month_gross_outly_amt), balance: deficit === null ? null : -deficit },
      });
    }
  }
  return out;
}

const TOTALS = [
  ['receipts', 'receipts.total', 'total money in'],
  ['outlays', 'outlays.total', 'total money out'],
  ['balance', 'balance', 'surplus or deficit'],
];

/** Table 1's three columns, each month and on the Year-to-Date row. A deficit is printed above zero. */
export const TABLE_1_FIELDS = [
  ['current_month_gross_rcpt_amt', 'money in'],
  ['current_month_gross_outly_amt', 'money out'],
  ['current_month_dfct_sur_amt', 'deficit (a surplus below zero)'],
];
const MONTH_NUMBER = new Map(MONTHS.map((m, i) => [m.toLowerCase(), i + 1]));
/** The fiscal year a statement dated `date` ('YYYY-MM-DD') belongs to: October to September. */
const fiscalYearOfDate = (date) => Number(date.slice(0, 4)) + (Number(date.slice(5, 7)) >= 10 ? 1 : 0);

/**
 * MTS Table 1, month by month: Map(fy -> { fiscal_year, months: [{ month: 'YYYY-MM', row }], ytd: row | null, other: rows })
 * for each fiscal year the table lists, in the order printed. A month's name is turned into its calendar month (October of
 * fiscal year 2015 is 2014-10). A row under a fiscal year that is neither a month nor its Year-to-Date row is kept in `other`.
 */
export function table1Blocks(rows) {
  const out = new Map();
  let block = null;
  for (const r of [...rows].sort((a, b) => Number(a.src_line_nbr) - Number(b.src_line_nbr))) {
    const desc = String(r.classification_desc ?? '').trim();
    const head = /^FY (\d{4})/.exec(desc);
    if (head) {
      block = { fiscal_year: Number(head[1]), months: [], ytd: null, other: [] };
      out.set(block.fiscal_year, block);
      continue;
    }
    if (!block) continue;
    if (/^Year-to-Date/i.test(desc)) block.ytd = r;
    else if (MONTH_NUMBER.has(desc.toLowerCase())) {
      const m = MONTH_NUMBER.get(desc.toLowerCase());
      block.months.push({ month: `${m >= 10 ? block.fiscal_year - 1 : block.fiscal_year}-${String(m).padStart(2, '0')}`, row: r });
    } else block.other.push(r);
  }
  return out;
}

/**
 * Where each fiscal year's months come from, for the monthly series of the Charts tab and internal.mts1.months: a finished
 * year's from its own September statement; the year before the first September statement saved, which no statement of
 * its own covers here, from that statement's prior-year rows (fiscal year 2014, from the September 2015 statement); and
 * the year in progress from the newest statement saved.
 * @param table1  Map(record_date -> rows of MTS Table 1)
 * Returns [{ fiscal_year, date, months (how many the statement covers), block }] oldest first; `block` is that fiscal
 * year's part of the statement (table1Blocks), or null when the statement does not list the year.
 */
export function monthSources(table1) {
  const dates = [...table1.keys()].sort();
  const out = new Map();
  const add = (fy, date) => {
    const current = fiscalYearOfDate(date) === fy;
    const month = Number(date.slice(5, 7));
    out.set(fy, { fiscal_year: fy, date, months: current ? ((month + 2) % 12) + 1 : 12, block: table1Blocks(table1.get(date)).get(fy) ?? null });
  };
  const septembers = dates.filter((d) => d.slice(5, 7) === '09');
  for (const d of septembers) add(Number(d.slice(0, 4)), d);
  const before = septembers.length ? Number(septembers[0].slice(0, 4)) - 1 : null;
  if (before !== null && !out.has(before)) add(before, septembers[0]);
  const newest = dates.at(-1);
  if (newest && !out.has(fiscalYearOfDate(newest))) add(fiscalYearOfDate(newest), newest);
  return [...out.values()].sort((a, b) => a.fiscal_year - b.fiscal_year);
}

/**
 * internal.mts1.months.<fy>: for each fiscal year of the monthly series (monthSources), Table 1 lists each month of the
 * year it covers once and in order (October to September, or to the statement's month in a year in progress), and in
 * each of its three columns the months add up to the year's Year-to-Date row, to the cent. A finished year with a
 * statement whose September Table 1 is not saved, and a year in progress whose Table 1 is not, are recorded as not run.
 * @param years  the built statement years, to name a year whose Table 1 is missing
 */
export function table1MonthChecks(table1, years = []) {
  const out = [];
  const sources = monthSources(table1);
  const money = (cents) => toDollars(cents).toLocaleString('en-US', { minimumFractionDigits: 2 });
  for (const s of sources) {
    const fy = s.fiscal_year, block = s.block;
    const base = { fiscal_year: fy, check_id: `internal.mts1.months.${fy}`, kind: 'internal', name: `Table 1: the months of fiscal year ${fy} add up to its Year-to-Date row, in each column`, tolerance: TOLERANCE.exact, compared_with: `Monthly Treasury Statement dated ${s.date}, Table 1, fiscal year ${fy}, the Year-to-Date row` };
    const expected = monthsOf(fy, s.months);
    const wrong = [];
    if (!block) wrong.push(`the statement lists no fiscal year ${fy}`);
    else {
      const listed = block.months.map((m) => m.month);
      if (listed.join() !== expected.join()) wrong.push(`it lists ${listed.length ? spanWords(listed) : 'no month'} (${listed.length}), not each month from ${spanWords(expected)} once`);
      if (!block.ytd) wrong.push('it has no Year-to-Date row');
    }
    const list = [];
    for (const [field, what] of TABLE_1_FIELDS) {
      const blank = (block?.months ?? []).filter((m) => toCents(m.row[field]) === null).map((m) => m.month);
      if (blank.length) wrong.push(`no ${what} for ${blank.join(', ')}`);
      const own = block?.ytd ? toCents(block.ytd[field]) : null;
      if (block?.ytd && own === null) wrong.push(`the Year-to-Date row gives no ${what}`);
      if (own !== null) list.push({ what, own, parts: block.months.reduce((t, m) => t + (toCents(m.row[field]) ?? 0n), 0n) });
    }
    const apart = list.filter((p) => p.own !== p.parts);
    const ours = list.reduce((t, p) => t + p.parts, 0n), theirs = list.reduce((t, p) => t + p.own, 0n);
    const detail = [...wrong, ...apart.map((p) => `the months' ${p.what} add up to ${money(p.parts)} and the Year-to-Date row gives ${money(p.own)}`)];
    out.push(withCents({ fiscal_year: fy, check_id: base.check_id, kind: base.kind, name: base.name, ours: toDollars(ours), theirs: toDollars(theirs), diff: toDollars(ours - theirs), tolerance: base.tolerance, status: detail.length ? 'fail' : 'pass', compared_with: base.compared_with, detail: detail.length ? `${detail.join('; ')}.` : null }, { ours, theirs, diff: ours - theirs }));
  }
  const covered = new Set(sources.map((s) => s.fiscal_year));
  for (const y of [...years].sort((a, b) => a.fiscal_year - b.fiscal_year).filter((y) => !covered.has(y.fiscal_year))) {
    out.push(skipped({ fiscal_year: y.fiscal_year, check_id: `internal.mts1.months.${y.fiscal_year}`, kind: 'internal', name: `Table 1: the months of fiscal year ${y.fiscal_year} add up to its Year-to-Date row, in each column`, tolerance: TOLERANCE.exact, compared_with: `Monthly Treasury Statement dated ${y.record_date}, Table 1`, detail: `Table 1 of the statement dated ${y.record_date} was not downloaded.` }));
  }
  return out;
}

/**
 * @param years       built fiscal years (from transform.buildYear), any order
 * @param table1      Map(record_date -> rows of MTS Table 1)
 * @param debt        [{ fiscal_year, record_date, amount }] year-end debt figures in use; `amount` is the published text
 * @param pennyFyEnd  rows of Debt to the Penny on fiscal year-end days, or null when that file was not downloaded
 * @param known       the entries of validation/known-discrepancies.json
 * @param awards      { states, detail, stateDetail } as built from the saved USAspending files, to check that
 *                    each file has everything the site shows from it; left out, those checks are not made
 * @param statements  Map(record_date -> { mts_table_6, mts_table_6d, mts_table_8, interest_expense }), each the rows
 *                    of that table of the statement (Interest Expense: of the same month), or missing when it was
 *                    not downloaded; left out, those checks are not made
 * @param pennyNewest the rows of Debt to the Penny's newest day (the debt of the year in progress)
 * @param ofs2        the saved rows of Table OFS-2 of the Treasury Bulletin, or null when it was not downloaded;
 *                    left out, its checks are not made
 * @param context     what amounts are converted with (see contextChecks): { years: [{ fiscal_year, months }] from 1940,
 *                    census: [{ key, rows, title }], bea: [{ key, rows }],
 *                    each list oldest first and empty when nothing is saved }; left out, those checks are not made
 * @param omb         the pinned edition of OMB's tables and database, read (see ombChecks); left out, those checks are not made
 * @param cbo         the pinned vintages of CBO's baseline (see cboChecks); left out, those checks are not made
 * @param known       the entries of validation/known-discrepancies.json, each for one fiscal year, or grouped (see expandKnown)
 */
export function validate({ years, table1 = new Map(), debt = [], pennyFyEnd = null, known = [], awards = null, statements = null, pennyNewest = null, ofs2 = undefined, context = null, omb = null, cbo = null, fed = null, terms = null, bills = null }) {
  const out = [];
  const t1 = new Map([...table1].map(([date, rows]) => [date, parseTable1(rows)]));
  const statementDates = [...t1.keys()].sort();
  const byDate = new Map(years.map((y) => [y.record_date, y]));

  for (const y of [...years].sort((a, b) => a.fiscal_year - b.fiscal_year)) {
    const fy = y.fiscal_year;
    const F = y.figures;

    // 1. The parts add up to Treasury's own totals (computed when the year was built).
    y.checks.forEach((c, i) =>
      out.push(
        withCents(
          { fiscal_year: fy, check_id: `internal.${i + 1}`, kind: 'internal', name: c.name, ours: c.left, theirs: c.right, diff: c.diff, tolerance: TOLERANCE.exact, status: c.pass === null ? 'skipped' : c.pass ? 'pass' : 'fail', compared_with: 'Totals published in the same statement', detail: c.detail ?? null },
          { ours: c.cents.left, theirs: c.cents.right, diff: c.cents.right === null ? null : c.cents.left - c.cents.right },
        ),
      ),
    );

    // 1b. The debt, how it was financed, and the trust funds: Tables 6, 6-D and 8 against themselves, against
    // the statement's other tables, and against Debt to the Penny.
    if (statements) out.push(...debtChecks(y, statements.get(y.record_date) ?? {}, { pennyFyEnd, penny: pennyNewest }));
    // 1c. Interest on the debt: Treasury's Interest Expense dataset against Table 5, and the average interest rates.
    if (statements) out.push(...interestChecks(y, statements.get(y.record_date) ?? {}));

    // 2. A different table of the same statement reports the same totals.
    const same = t1.get(y.record_date)?.get(fy);
    for (const [key, id, what] of TOTALS) {
      out.push(
        result({
          fiscal_year: fy,
          check_id: `cross_table.${key}`,
          kind: 'cross_table',
          name: `Table 1 of the same statement reports the same ${what}`,
          ours: F[id].cents.value,
          theirs: same ? same.cents[key] : null,
          tolerance: TOLERANCE.exact,
          compared_with: `Monthly Treasury Statement, Table 1, dated ${y.record_date}`,
          detail: same ? null : 'Table 1 for this statement was not downloaded.',
        }),
      );
    }

    if (!y.complete) {
      // The debt of a year in progress is the newest day in Debt to the Penny. Nothing else publishes it daily.
      const d = F['debt.total'];
      if (d) out.push(skipped({ fiscal_year: fy, check_id: 'cross_dataset.debt_latest', kind: 'cross_dataset', name: 'A second source reports the same latest debt', ours: d.cents.value, compared_with: 'No second source', detail: `The fiscal year is in progress. Its debt is the figure for ${d.date}, the newest day in Debt to the Penny, and no second source publishes the debt daily.` }));
      continue;
    }

    // 3. Has Treasury revised this finished year since the September statement?
    const later = statementDates.filter((d) => d > y.record_date && t1.get(d).has(fy)).at(-1);
    const latest = later ? t1.get(later).get(fy) : null;
    // With no such Table 1, say which is true: no later statement is saved, or one is and its Table 1 is not.
    const without = years.map((x) => x.record_date).filter((d) => d > y.record_date && !t1.has(d)).sort().at(-1);
    const noLater = without ? `Table 1 of the later statement, dated ${without}, was not downloaded.` : 'No later statement covering this year has been published yet.';
    const whole = Boolean(latest) && Object.values(latest.cents).every((c) => c !== null);
    // A revision is allowed up to a share of the year's total spending; see TOLERANCE.revision_share.
    const limit = BigInt(Math.round(Math.abs(F['outlays.total'].value) * TOLERANCE.revision_share * 100));
    for (const [key, id, what] of TOTALS) {
      const theirs = latest ? latest.cents[key] : null;
      const r = result({
        fiscal_year: fy,
        check_id: `revision.${key}`,
        kind: 'revision',
        name: `Later statements still report the same ${what}`,
        ours: F[id].cents.value,
        theirs,
        tolerance: TOLERANCE.exact,
        compared_with: later ? `Monthly Treasury Statement, Table 1, dated ${later}` : 'A later Monthly Treasury Statement',
        onMismatch: 'revised',
        detail: later ? null : noLater,
      });
      if (r.status === 'revised') {
        const change = `Treasury's statement dated ${later} reports this year's ${what} as ${centsText(theirs)}, a change of ${centsText(-r.cents.diff)} (${((-r.diff / Math.abs(r.ours)) * 100).toFixed(4)}%) from the September statement used here.`;
        if (abs(r.cents.diff) > limit) {
          r.status = 'fail';
          r.detail = `${change} That is more than ${TOLERANCE.revision_share * 100}% of the year's total spending (${centsText(limit)}), larger than any revision Treasury has made in the saved data, so it is not accepted as a revision. Check the saved Table 1 against Treasury's.`;
        } else {
          r.detail = `${change} The category breakdown is only published in the September statement, so OpenGov keeps the September figures and records the revision.`;
        }
      }
      out.push(r);
    }

    // 3b. Has Treasury restated a part of this year since: a type of receipt, a purpose, or an agency? Only a
    // September statement has the parts of a whole year, and the next one repeats them in its prior-year column.
    out.push(...restatedParts(y, years.find((x) => x.fiscal_year === fy + 1 && x.months === 12) ?? null, limit));

    // 4. The revised totals are published as figures too (the *_latest ids), so they get checks of their own.
    // They come from Table 1 of the later statement. That row must be consistent in itself, and when the
    // later statement is a September one, its prior-year column (Table 9, and Table 5 for the balance)
    // covers this whole year and must give the same three numbers. All 33 that can be compared today do, to the cent.
    const laterYear = later ? byDate.get(later) : null;
    const at = later ? `Monthly Treasury Statement dated ${later}` : 'A later Monthly Treasury Statement';
    out.push(
      result({
        fiscal_year: fy,
        check_id: 'latest.consistent',
        kind: 'internal',
        name: 'As last revised, money in minus money out equals the surplus or deficit',
        ours: whole ? latest.cents.receipts - latest.cents.outlays : null,
        theirs: whole ? latest.cents.balance : null,
        tolerance: TOLERANCE.exact,
        compared_with: `${at}, Table 1`,
        detail: !latest ? noLater : !whole ? 'The later statement leaves one of this year\'s three totals blank.' : 'The later statement\'s own totals for this year do not agree with each other.',
      }),
    );
    for (const [key, id, what] of TOTALS) {
      const comparable = laterYear?.months === 12;
      const theirs = comparable ? laterYear.figures[id].cents.prior : null;
      out.push(
        result({
          fiscal_year: fy,
          check_id: `latest.${key}`,
          kind: 'cross_table',
          name: `The prior-year column of the later statement reports the same revised ${what}`,
          ours: latest ? latest.cents[key] : null,
          theirs,
          tolerance: TOLERANCE.exact,
          compared_with: `${at}, ${key === 'balance' ? 'Table 5' : 'Table 9'}, prior-year column`,
          detail: !later
            ? noLater
            : !laterYear
              // Table 1 of a month that a newer month has replaced, kept because the newer month's Table 1 was not downloaded (see build.mjs).
              ? `Only Table 1 of the statement dated ${later} is saved, so it has no prior-year column to compare with here.`
              : !comparable
                ? `The newest statement covering this year runs through ${MONTHS[Number(later.slice(5, 7)) - 1]} ${later.slice(0, 4)}. Its prior-year column covers the same months of this year, not the whole year, so it cannot confirm a full-year total. The September statement will.`
                : theirs === null
                  ? 'The later statement gives no prior-year amount on this row.'
                  : 'Two tables of the later statement disagree about this year\'s revised total.',
        }),
      );
    }
  }

  // 5b. Table 1 month by month: the months of each fiscal year the Charts tab draws add up to the statement's Year-to-Date row.
  out.push(...table1MonthChecks(table1, years));

  // 6. Year-end debt: a second Treasury dataset. Every year-end gets the row, run or skipped.
  const penny = new Map((pennyFyEnd ?? []).map((r) => [r.record_date, toCents(r.tot_pub_debt_out_amt)]));
  for (const d of [...debt].sort((a, b) => a.fiscal_year - b.fiscal_year)) {
    const ours = toCents(d.amount);
    const second = { fiscal_year: d.fiscal_year, check_id: 'cross_dataset.debt_to_penny', kind: 'cross_dataset', name: 'Debt to the Penny reports the same year-end debt', ours, tolerance: TOLERANCE.exact };
    // Debt to the Penny has no entry on a weekend. Treasury's year-end figure for a 30 September that
    // falls on one is the debt of the Friday before, so that is the day to compare with: all eight such
    // year-ends since 1993 (2000, 2001, 2006, 2007, 2012, 2017, 2018, 2023) equal that Friday to the cent.
    const day = weekday(d.record_date);
    const friday = day === 6 ? daysBefore(d.record_date, 1) : day === 0 ? daysBefore(d.record_date, 2) : null;
    const on = penny.has(d.record_date) ? d.record_date : friday && penny.has(friday) ? friday : null;
    if (pennyFyEnd === null) {
      out.push(skipped({ ...second, compared_with: 'Debt to the Penny', detail: 'Debt to the Penny for the year-end days was not downloaded.' }));
    } else if (d.record_date < PENNY_START) {
      out.push(skipped({ ...second, compared_with: 'Debt to the Penny', detail: 'Debt to the Penny begins on 1 April 1993, after this year ended. No second Treasury dataset has this year\'s closing debt.' }));
    } else if (on === null) {
      out.push(skipped({ ...second, compared_with: `Debt to the Penny, ${d.record_date}`, detail: friday ? `Debt to the Penny has no entry for a ${DAYS[day]}, and the saved file does not have the Friday before the year-end. The next download asks for it.` : 'Debt to the Penny has no entry for this day in the saved file.' }));
    } else {
      out.push(result({ ...second, theirs: penny.get(on), compared_with: on === d.record_date ? `Debt to the Penny, ${on}` : `Debt to the Penny, ${on}: the last business day before ${d.record_date}, a ${DAYS[day]}`, detail: 'Two Treasury datasets disagree about the debt on the same day.' }));
    }
  }

  // 6b. Who holds the debt: Table OFS-2 against itself and against Debt to the Penny, for every fiscal year it
  // covers and every year with a statement.
  if (ofs2 !== undefined) out.push(...ownershipChecks(ofs2, years, pennyFyEnd));

  // 7. Each saved USAspending file has everything the site shows from it.
  if (awards) out.push(...completeness(years, awards));

  // 8. What amounts are converted with: each Census file against itself, and the revisions of GDP and population.
  if (context) out.push(...contextChecks(context));

  // 9. OMB's Historical Tables and Public Budget Database: against themselves, and as a second compilation against Treasury.
  if (omb) out.push(...ombChecks({ years, omb, ofs2: ofs2 ?? null, pennyFyEnd }));

  // 10. CBO's baseline: the first year of each vintage, an actual year, against Treasury's totals.
  if (cbo) out.push(...cboChecks({ years, cbo }));

  // 11. The Federal Reserve Board's series: H.15 against Treasury's yield curve, and H.4.1 against the Federal Reserve's holdings.
  if (fed) out.push(...fedChecks(fed));

  // 12. Who held office: the terms, the Senate's periods and the Congresses (terms.mjs), and GPO's directory against the House Historian.
  if (terms) out.push(...termsChecks(terms));

  // 13. The federal money bills (billstatus.mjs): every file GovInfo's listings name was read.
  if (bills) out.push(billsCheck(bills));

  // A mismatch a person has explained stays `known` only while both numbers are the ones they looked at. A check of texts that
  // are not money (the H.15 yields) is matched by its texts, exactly as each side prints them.
  const entries = expandKnown(known);
  for (const r of out) {
    if (r.status !== 'fail') continue;
    const k = entries.find((k) => k.fiscal_year === r.fiscal_year && k.check_id === r.check_id);
    if (!k) continue;
    if (r.texts ? k.ours === r.texts.ours && k.theirs === r.texts.theirs : r.cents.ours !== null && toCents(k.ours) === r.cents.ours && toCents(k.theirs) === r.cents.theirs) {
      r.status = 'known';
      r.detail = k.explanation;
    } else {
      r.detail = `${r.detail ?? ''} A discrepancy was recorded for this check in known-discrepancies.json when the two amounts were ${k.ours} and ${k.theirs}. At least one has changed since, so it needs looking at again.`.trim();
    }
  }
  return out;
}

/** The table each kind of part comes from, and what the table calls the column that restates last year. */
const PART_TABLES = { mts_table_9: 'Table 9', mts_table_5: 'Table 5' };

/**
 * revision.part.<figure id>: every type of receipt, purpose, and top-level agency of a finished year, against
 * the same id's prior-year amount in the next September statement. Exact; a difference is `revised` up to
 * `limit` (whole cents: TOLERANCE.revision_share of the year's total spending) and `fail` above it. Recorded as
 * skipped, with the reason, when there is no later September statement, when it has no figure of that id, or
 * when it leaves that line's prior-year amount blank.
 * @param y      a finished year (built by transform.buildYear)
 * @param next   the September statement of the year after, built the same way, or null
 */
export function restatedParts(y, next, limit) {
  const fy = y.fiscal_year;
  const parts = [...y.receipts.map((id) => [id, 'type of receipt']), ...y.functions.map((id) => [id, 'purpose']), ...y.agencies.map((a) => [a.id, 'agency'])];
  return parts.map(([id, what]) => {
    const ours = y.figures[id];
    const later = next?.figures[id];
    const base = { fiscal_year: fy, check_id: `revision.part.${id}`, kind: 'revision', name: `The next September statement reports the same amount for this ${what}: ${ours.label}`, ours: ours.cents.value, tolerance: TOLERANCE.exact };
    const where = next ? `Monthly Treasury Statement dated ${next.record_date}, ${PART_TABLES[ours.src]}, prior-year column` : `The Monthly Treasury Statement of September ${fy + 1}`;
    if (!next) return skipped({ ...base, compared_with: where, detail: `The September ${fy + 1} statement, whose prior-year column restates this whole year, has not been published yet.` });
    if (!later) return skipped({ ...base, compared_with: where, detail: `The September ${fy + 1} statement has no ${what} of this name, so there is no restated amount to compare with. (Treasury renames, merges and splits lines from one year to the next.)` });
    if (later.cents.prior === null) return skipped({ ...base, compared_with: where, detail: `The September ${fy + 1} statement leaves this ${what}'s prior-year amount blank.` });
    const r = result({ ...base, theirs: later.cents.prior, compared_with: where, onMismatch: 'revised' });
    if (r.status === 'revised') {
      const change = `Treasury's statement dated ${next.record_date} gives this year's amount as ${centsText(r.cents.theirs)}, a change of ${centsText(-r.cents.diff)} from the September statement used here.`;
      if (abs(r.cents.diff) > limit) {
        r.status = 'fail';
        r.detail = `${change} That is more than ${TOLERANCE.revision_share * 100}% of the year's total spending (${centsText(limit)}), so it is not accepted as a restatement. Check the two saved statements against Treasury's.`;
      } else {
        r.detail = `${change} OpenGov keeps the September figure, whose parts add up to its totals, and records the restated amount beside it.`;
      }
    }
    return r;
  });
}

/**
 * The checks on Tables 6, 6-D and 8 of one statement, and on the split of the debt. Every statement year gets
 * every check, run or recorded as skipped with the reason. Amounts are compared in whole cents.
 * @param y       a built year, with the figures build.mjs adds from these tables (debt.mjs)
 * @param tables  { mts_table_6, mts_table_6d, mts_table_8 }: the rows of each, or missing when not downloaded
 */
function debtChecks(y, tables, { pennyFyEnd, penny }) {
  const fy = y.fiscal_year, F = y.figures, date = y.record_date, out = [];
  const statement = `Monthly Treasury Statement dated ${date}`;
  const c = (r, field) => toCents(r[field]);
  const notSaved = (table) => `${SOURCES[table].title.replace('Monthly Treasury Statement, ', '')} of the statement dated ${date} was not downloaded.`;
  /** A comparison, skipped with `blank` as the reason when either amount is missing, and with `differ` as the detail when it fails. */
  const compare = ({ ours, theirs, blank, differ, tolerance = TOLERANCE.exact, ...more }) =>
    ours === null || ours === undefined || theirs === null || theirs === undefined
      ? skipped({ fiscal_year: fy, ...more, ours: ours ?? null, tolerance, detail: blank })
      : result({ fiscal_year: fy, ...more, ours, theirs, tolerance, detail: differ });
  /** One result for several comparisons, like the agency, bureau and line check: it passes only when each does, and names those that do not. */
  const together = ({ list, describe, notCompared = [], check_id, kind, name, compared_with }) => {
    const apart = list.filter((p) => p.own !== p.parts);
    const ours = list.reduce((t, p) => t + p.parts, 0n), theirs = list.reduce((t, p) => t + p.own, 0n);
    const not = notCompared.length ? ` Not compared: ${notCompared.join('; ')}.` : '';
    return withCents({ fiscal_year: fy, check_id, kind, name, ours: toDollars(ours), theirs: toDollars(theirs), diff: toDollars(ours - theirs), tolerance: TOLERANCE.exact, status: apart.length ? 'fail' : 'pass', compared_with, detail: apart.length ? `${apart.length} of ${list.length} do not: ${apart.slice(0, 5).map(describe).join('; ')}${apart.length > 5 ? '; ...' : ''}.${not}` : not.trim() || null }, { ours, theirs, diff: ours - theirs });
  };
  const money = (cents) => toDollars(cents).toLocaleString('en-US', { minimumFractionDigits: 2 });

  // Table 6: its own sums, and the deficit it finances.
  const t6 = tables.mts_table_6 ? lines(tables.mts_table_6, 'mts_table_6', date) : null;
  const F6 = 'fytd_net_txn_amt';
  for (const { id, total, parts } of T6_IDENTITIES) {
    const base = { check_id: `internal.mts6.${id}`, kind: 'internal' };
    if (!t6) { out.push(skipped({ fiscal_year: fy, ...base, name: `Table 6: line ${id} equals the lines it adds up`, tolerance: TOLERANCE.exact, compared_with: statement, detail: notSaved('mts_table_6') })); continue; }
    const n = (code) => t6.line(code).src_line_nbr;
    const name = `Table 6: line ${n(total)} equals ${parts.map(([sign, code], i) => `${sign < 0 ? 'minus ' : i ? 'plus ' : ''}line ${n(code)}`).join(' ')}`;
    // A line with no amount counts as nothing, as it does in Treasury's own totals.
    const sum = parts.reduce((s, [sign, code]) => s + BigInt(sign) * (c(t6.line(code), F6) ?? 0n), 0n);
    out.push(compare({ ...base, name, ours: sum, theirs: c(t6.line(total), F6), compared_with: `${statement}, Table 6, line ${n(total)}, fiscal year to date`, blank: `The statement gives no amount on line ${n(total)}.`, differ: 'Table 6 does not add up to its own total line.' }));
  }
  const deficit = { check_id: 'cross_table.mts6.deficit', kind: 'cross_table', name: 'Table 6 finances the same deficit as Table 5 reports', compared_with: `${statement}, Table 5, total surplus or deficit, with its sign turned` };
  out.push(t6 ? compare({ ...deficit, ours: c(t6.line(T6.deficit), F6), theirs: -F.balance.cents.value, blank: 'Table 6 gives no amount for the deficit to be financed.', differ: 'Two tables of the same statement disagree about the deficit.' }) : skipped({ fiscal_year: fy, ...deficit, tolerance: TOLERANCE.exact, detail: notSaved('mts_table_6') }));

  // Table 6 against Debt to the Penny on the last day of the year, and against Historical Debt Outstanding.
  const yearEnd = y.complete && pennyFyEnd ? yearEndRow(pennyFyEnd, date) : null;
  const onDay = yearEnd ? (yearEnd.record_date === date ? `Debt to the Penny, ${date}` : `Debt to the Penny, ${yearEnd.record_date}: the last business day before ${date}`) : 'Debt to the Penny';
  const inProgress = `The fiscal year is in progress. This statement runs through ${date}, and Debt to the Penny is kept here for fiscal year-ends and its newest day only${penny?.[0] ? ` (${penny[0].record_date})` : ''}.`;
  const noPenny = !y.complete ? inProgress : !pennyFyEnd ? 'Debt to the Penny for the year-end days was not downloaded.' : `Debt to the Penny has no entry for ${date} or the Friday before it in the saved file.`;
  const CLOSE = 'close_month_acct_bal_amt';
  for (const [key, code, field, tolerance, what] of [['public', T6.held_by_public, 'debt_held_public_amt', TOLERANCE.mts6_public, 'debt held by the public'], ['intragov', T6.intragov, 'intragov_hold_amt', TOLERANCE.exact, 'debt held by government accounts']]) {
    const base = { check_id: `cross_dataset.mts6.${key}`, kind: 'cross_dataset', name: `Debt to the Penny reports the same ${what} at the close of the year as Table 6`, tolerance, compared_with: onDay };
    if (!t6) out.push(skipped({ fiscal_year: fy, ...base, detail: notSaved('mts_table_6') }));
    else if (!yearEnd) out.push(skipped({ fiscal_year: fy, ...base, ours: c(t6.line(code), CLOSE), detail: noPenny }));
    else out.push(compare({ ...base, ours: c(t6.line(code), CLOSE), theirs: c(yearEnd, field), blank: `One of the two gives no amount for ${what}.`, differ: `Two Treasury datasets disagree about ${what} on the same day by more than ${tolerance ? `$${tolerance.toLocaleString('en-US')}` : 'a cent'}.` }));
  }
  const debtTotal = F['debt.total'];
  const change = { check_id: 'cross_dataset.mts6.total_change', kind: 'cross_dataset', name: 'Table 6 reports the same change in total debt over the year as Historical Debt Outstanding', tolerance: TOLERANCE.mts6_total_change, compared_with: 'Historical Debt Outstanding: the year-end debt minus the year-end debt of the year before' };
  if (!t6) out.push(skipped({ fiscal_year: fy, ...change, detail: notSaved('mts_table_6') }));
  else if (!y.complete) out.push(skipped({ fiscal_year: fy, ...change, ours: c(t6.line(T6.total_securities), F6), detail: `The fiscal year is in progress. Its total debt is the figure for ${debtTotal?.date ?? 'the newest day'}, the newest day in Debt to the Penny, not the close of the month this statement runs through (${date}).` }));
  else out.push(compare({ ...change, ours: c(t6.line(T6.total_securities), F6), theirs: debtTotal && debtTotal.cents.prior !== null ? debtTotal.cents.value - debtTotal.cents.prior : null, blank: 'Historical Debt Outstanding has no year-end debt for this year or the year before.', differ: `Table 6 and Historical Debt Outstanding disagree about how much the debt rose by more than $${TOLERANCE.mts6_total_change.toLocaleString('en-US')}.` }));

  // The split of the debt adds up to the total of the same day.
  const pub = F['debt.public'], gov = F['debt.intragov'];
  const sameDay = pub ? [...(pennyFyEnd ?? []), ...(penny ?? [])].find((r) => r.record_date === pub.date) : null;
  out.push(compare({ check_id: 'internal.debt_split', kind: 'internal', name: 'Debt held by the public plus debt held by government accounts equals the total debt of the same day', ours: pub && gov ? pub.cents.value + gov.cents.value : null, theirs: sameDay ? c(sameDay, 'tot_pub_debt_out_amt') : null, compared_with: pub ? `Debt to the Penny, ${pub.date}, total public debt outstanding` : 'Debt to the Penny', blank: pub ? 'Debt to the Penny gives no total for that day.' : y.complete && !pennyFyEnd ? 'Debt to the Penny for the year-end days was not downloaded.' : 'Debt to the Penny gives no split of the debt for this day.', differ: 'Debt to the Penny\'s two parts do not add up to its total for the same day.' }));

  // Schedule D: its totals against the rows beneath them, and its grand total against Table 6.
  const t6d = tables.mts_table_6d;
  const levels = { check_id: 'internal.mts6d.levels', kind: 'internal', name: 'Table 6, Schedule D: every total equals the accounts beneath it', compared_with: `${statement}, Table 6, Schedule D, closing balances` };
  if (!t6d) out.push(skipped({ fiscal_year: fy, ...levels, tolerance: TOLERANCE.exact, detail: notSaved('mts_table_6d') }));
  else out.push(together({ ...levels, list: scheduleDLevels(t6d), describe: (p) => `line ${p.line} "${p.name}" is ${money(p.own)} and the accounts beneath it add up to ${money(p.parts)}` }));
  const sixD = t6d ? lines(t6d, 'mts_table_6d', date) : null;
  const total6d = { check_id: 'cross_table.mts6d.total', kind: 'cross_table', name: 'Schedule D\'s grand total equals the government accounts\' holdings in Table 6', compared_with: `${statement}, Table 6, line ${t6 ? t6.line(T6.gov_account_holdings).src_line_nbr : '13'}, closing balance` };
  out.push(!t6d || !t6 ? skipped({ fiscal_year: fy, ...total6d, tolerance: TOLERANCE.exact, detail: notSaved(!t6d ? 'mts_table_6d' : 'mts_table_6') }) : compare({ ...total6d, ours: c(sixD.line(T6D.total), CLOSE), theirs: c(t6.line(T6.gov_account_holdings), CLOSE), blank: 'One of the two tables gives no closing balance.', differ: 'Two tables of the same statement disagree about what government accounts hold.' }));

  // Table 8: each fund's money in minus money out; its totals against Table 9; each fund's outlays against Table 5; its holdings against Schedule D.
  const t8 = tables.mts_table_8 ? lines(tables.mts_table_8, 'mts_table_8', date) : null;
  const excess = { check_id: 'internal.mts8.excess', kind: 'internal', name: 'Table 8: for each trust fund shown, money in minus money out equals the excess the table gives', compared_with: `${statement}, Table 8, fiscal year to date` };
  if (!t8) out.push(skipped({ fiscal_year: fy, ...excess, tolerance: TOLERANCE.exact, detail: notSaved('mts_table_8') }));
  else {
    const list = [], notCompared = [];
    for (const fund of FUNDS) {
      const r = t8.line(fund.line_code), [rin, rout, rex] = ['fytd_rcpt_amt', 'fytd_outly_amt', 'fytd_excess_amt'].map((f) => c(r, f));
      if (rin === null || rout === null || rex === null) notCompared.push(`${fund.label} (line ${r.src_line_nbr}), which has a blank`);
      else list.push({ line: r.src_line_nbr, name: fund.label, own: rex, parts: rin - rout });
    }
    out.push(together({ ...excess, list, notCompared, describe: (p) => `${p.name} (line ${p.line}) took in minus paid out ${money(p.parts)}, and the table gives ${money(p.own)}` }));
  }
  for (const [key, field, id, what] of [['receipts', 'fytd_rcpt_amt', 'receipts.total', 'total money in'], ['outlays', 'fytd_outly_amt', 'outlays.total', 'total money out']]) {
    const base = { check_id: `cross_table.mts8.${key}`, kind: 'cross_table', name: `Table 8 reports the same ${what} as Table 9`, compared_with: `${statement}, Table 9, total` };
    out.push(t8 ? compare({ ...base, ours: c(t8.line(T8.total), field), theirs: F[id].cents.value, blank: 'Table 8 gives no amount on its net budget line.', differ: 'Two tables of the same statement disagree about the total.' }) : skipped({ fiscal_year: fy, ...base, tolerance: TOLERANCE.exact, detail: notSaved('mts_table_8') }));
  }
  for (const fund of FUNDS) {
    const base = { check_id: `cross_table.mts8.${fund.key}`, kind: 'cross_table', name: `Table 8 reports the same outlays for the ${fund.label} fund as Table 5`, compared_with: `${statement}, Table 5: ${fund.table5.map((id) => F[id]?.label ?? id).join(' plus ')}` };
    const missing = fund.table5.filter((id) => !F[id]);
    if (!t8) out.push(skipped({ fiscal_year: fy, ...base, tolerance: TOLERANCE.exact, detail: notSaved('mts_table_8') }));
    else if (missing.length) out.push(skipped({ fiscal_year: fy, ...base, ours: c(t8.line(fund.line_code), 'fytd_outly_amt'), tolerance: TOLERANCE.exact, detail: `Table 5 of this statement has no line OpenGov names ${missing.join(', ')}.` }));
    else out.push(compare({ ...base, ours: c(t8.line(fund.line_code), 'fytd_outly_amt'), theirs: fund.table5.reduce((t, id) => t + F[id].cents.value, 0n), blank: 'Table 8 gives no outlays for this fund.', differ: 'Tables 8 and 5 of the same statement disagree about what this fund paid out.' }));
  }
  const holdings = { check_id: 'cross_table.mts8.holdings', kind: 'cross_table', name: 'Table 8\'s trust fund holdings equal the trust funds\' total in Schedule D', compared_with: `${statement}, Table 6, Schedule D, total trust funds, closing balance` };
  out.push(!t8 || !t6d ? skipped({ fiscal_year: fy, ...holdings, tolerance: TOLERANCE.exact, detail: notSaved(!t8 ? 'mts_table_8' : 'mts_table_6d') }) : compare({ ...holdings, ours: c(t8.line(T8.holdings), CLOSE), theirs: c(sixD.line(T6D.trust_funds), CLOSE), blank: 'One of the two tables gives no closing balance.', differ: 'Two tables of the same statement disagree about what the trust funds hold.' }));
  return out;
}

const money = (cents) => toDollars(cents).toLocaleString('en-US', { minimumFractionDigits: 2 });

/**
 * Interest on the debt, for one statement year: Treasury's Interest Expense dataset of the same month against
 * Table 5, for the year so far, to the cent. Interest on public issues equals Table 5's public issues; interest on
 * the Government Account Series equals Table 5's special issues plus the rows Interest Expense calls "Restoration
 * of Interest". The average interest rates have no second publisher, which is recorded as a check not run.
 * @param tables  { interest_expense }: the rows of that month, or missing when they were not downloaded
 */
function interestChecks(y, tables) {
  const fy = y.fiscal_year, F = y.figures, date = y.record_date, out = [];
  const statement = `Monthly Treasury Statement dated ${date}`;
  const ie = tables.interest_expense ? interestExpenseTotals(tables.interest_expense) : null;
  const notSaved = `${SOURCES.interest_expense.title} for ${date} was not downloaded.`;
  const against = ({ base, ours, line, extra = 0n, differ }) => {
    if (!ie) return skipped({ ...base, detail: notSaved });
    if (!F[line]) return skipped({ ...base, ours, detail: `Table 5 of this statement has no line OpenGov names ${line}.` });
    return result({ ...base, ours, theirs: F[line].cents.value + extra, detail: differ });
  };
  out.push(against({
    base: { fiscal_year: fy, check_id: 'cross_dataset.interest_expense.public', kind: 'cross_dataset', name: 'Interest Expense reports the same interest on public issues for the year so far as Table 5', tolerance: TOLERANCE.exact, compared_with: `${statement}, Table 5, Public Issues (Accrual Basis)` },
    ours: ie?.public ?? null,
    line: INTEREST_T5.public,
    differ: 'Two Treasury datasets disagree about the interest on public issues.',
  }));
  out.push(against({
    base: { fiscal_year: fy, check_id: 'cross_dataset.interest_expense.gas', kind: 'cross_dataset', name: 'Interest Expense reports the same interest on the securities government accounts hold, for the year so far, as Table 5 with the interest Interest Expense says was restored to them', tolerance: TOLERANCE.exact, compared_with: `${statement}, Table 5, Special Issues (Cash Basis)${ie ? `, plus $${money(ie.restoration)}, the rows Interest Expense calls "Restoration of Interest"` : ''}` },
    ours: ie?.gas ?? null,
    line: INTEREST_T5.gas,
    extra: ie?.restoration ?? 0n,
    differ: 'Two Treasury datasets disagree about the interest on the securities government accounts hold.',
  }));
  out.push(skipped({ fiscal_year: fy, check_id: 'cross_dataset.avg_rate', kind: 'cross_dataset', name: 'A second publisher reports the same average interest rates on the debt', compared_with: SOURCES.avg_interest_rates.title, detail: 'No second publisher of this series.' }));
  return out;
}

/** The fiscal year a date falls in: October starts the next one. */
const fiscalYearOf = (date) => Number(date.slice(0, 4)) + (Number(date.slice(5, 7)) >= 10 ? 1 : 0);

/**
 * Who holds the debt: Table OFS-2 of the Treasury Bulletin, one result per fiscal year for each check, for every
 * fiscal year that has a statement or an OFS-2 quarter.
 *   internal.ofs2.private  each quarter's nine kinds of private owner add up to "Total Privately Held", where they are published
 *   internal.ofs2.total    each quarter's "Federal Reserve and Government Accounts" plus privately held add up to the total
 *   cross_dataset.ofs2.total  the September quarter's total against Debt to the Penny on the last day of the year
 * The Bulletin rounds each amount to $0.1 billion, so each quarter is held within a tolerance for that rounding.
 * A result gives the amounts of the quarter of the year that differs most, and names it.
 * @param rows  the saved rows of Table OFS-2, or null when it was not downloaded
 */
function ownershipChecks(rows, years, pennyFyEnd) {
  const out = [];
  const quarters = rows ? ownershipQuarters(rows) : [];
  const statementYears = new Map(years.map((y) => [y.fiscal_year, y]));
  const all = [...new Set([...statementYears.keys(), ...quarters.map((q) => fiscalYearOf(q.end_of_month))])].sort((a, b) => a - b);
  const TITLE = 'Treasury Bulletin, Table OFS-2';
  const notSaved = `${TITLE} was not downloaded.`;
  const billions = (dollars) => `$${(dollars / 1e9).toLocaleString('en-US')} billion`;
  const list = (dates) => (dates.length > 1 ? `${dates.slice(0, -1).join(', ')} and ${dates.at(-1)}` : dates[0]);
  for (const fy of all) {
    const mine = quarters.filter((q) => fiscalYearOf(q.end_of_month) === fy);
    const inProgress = statementYears.has(fy) && !statementYears.get(fy).complete;
    const none = inProgress ? `The fiscal year is in progress, and the Treasury Bulletin has not published a quarter of it yet.` : `Table OFS-2 has no quarter of fiscal year ${fy}.`;
    for (const [check_id, name, tolerance, parts, total, what] of [
      ['internal.ofs2.private', 'Table OFS-2: in each quarter of the year, the nine kinds of private owner add up to "Total Privately Held"', TOLERANCE.ofs2_private, PRIVATE_OWNERS, 'privately_held', 'Total Privately Held'],
      ['internal.ofs2.total', 'Table OFS-2: in each quarter of the year, the Federal Reserve and government accounts plus private owners add up to the total public debt', TOLERANCE.ofs2_parts, ['fed_and_accounts', 'privately_held'], 'total', 'Total Public Debt'],
    ]) {
      const base = { fiscal_year: fy, check_id, kind: 'internal', name, tolerance };
      if (!rows) { out.push(skipped({ ...base, compared_with: TITLE, detail: notSaved })); continue; }
      if (!mine.length) { out.push(skipped({ ...base, compared_with: TITLE, detail: none })); continue; }
      const whole = mine.filter((q) => holding(q, total) !== null && parts.every((key) => holding(q, key) !== null));
      const partial = mine.filter((q) => !whole.includes(q)).map((q) => q.end_of_month);
      if (!whole.length) { out.push(skipped({ ...base, compared_with: `${TITLE}, quarter${mine.length > 1 ? 's' : ''} ending ${list(mine.map((q) => q.end_of_month))}`, detail: `Table OFS-2 does not publish every amount this check adds up for the quarter${partial.length > 1 ? 's' : ''} ending ${list(partial)} yet.` })); continue; }
      const sums = whole.map((q) => ({ q, ours: parts.reduce((t, key) => t + holding(q, key), 0n), theirs: holding(q, total) }));
      // The quarter that differs most, the newest of those that differ as much.
      const worst = sums.reduce((w, s) => (abs(s.ours - s.theirs) >= abs(w.ours - w.theirs) ? s : w));
      const how = whole.length === 1 ? '' : worst.ours === worst.theirs ? '; each quarter adds up exactly' : ', which differs most';
      const r = result({ ...base, ours: worst.ours, theirs: worst.theirs, compared_with: `${TITLE}, "${what}", quarter${whole.length > 1 ? 's' : ''} ending ${list(whole.map((q) => q.end_of_month))}. The amounts are those of the quarter ending ${worst.q.end_of_month}${how}` });
      const off = sums.filter((s) => abs(s.ours - s.theirs) > BigInt(tolerance * 100));
      r.detail = [off.length ? `In ${off.length === 1 ? 'the quarter' : 'the quarters'} ending ${list(off.map((s) => s.q.end_of_month))} the parts add up to more than ${billions(tolerance)} away from "${what}", more than the Bulletin's rounding.` : null, partial.length ? `Not compared: the quarter${partial.length > 1 ? 's' : ''} ending ${list(partial)}, for which Table OFS-2 does not publish every amount yet.` : null].filter(Boolean).join(' ') || null;
      out.push(r);
    }
    const yearEnd = `${fy}-09-30`;
    const september = mine.find((q) => q.end_of_month === yearEnd);
    const day = september && pennyFyEnd ? yearEndRow(pennyFyEnd, yearEnd) : null;
    const base = { fiscal_year: fy, check_id: 'cross_dataset.ofs2.total', kind: 'cross_dataset', name: 'Table OFS-2 gives the same total public debt at the end of the fiscal year as Debt to the Penny', tolerance: TOLERANCE.ofs2_penny, compared_with: day ? (day.record_date === yearEnd ? `Debt to the Penny, ${yearEnd}` : `Debt to the Penny, ${day.record_date}: the last business day before ${yearEnd}`) : 'Debt to the Penny' };
    const ours = september ? holding(september, 'total') : null;
    if (!rows) out.push(skipped({ ...base, detail: notSaved }));
    else if (inProgress) out.push(skipped({ ...base, detail: 'The fiscal year is in progress. Table OFS-2 is compared with Debt to the Penny at the end of a fiscal year.' }));
    else if (!september) out.push(skipped({ ...base, detail: `The Treasury Bulletin has not published the quarter ending ${yearEnd} yet.` }));
    else if (!pennyFyEnd) out.push(skipped({ ...base, ours, detail: 'Debt to the Penny for the year-end days was not downloaded.' }));
    else if (!day) out.push(skipped({ ...base, ours, detail: `Debt to the Penny has no entry for ${yearEnd} or the Friday before it in the saved file.` }));
    else if (ours === null) out.push(skipped({ ...base, detail: `Table OFS-2 gives no total for the quarter ending ${yearEnd}.` }));
    else out.push(result({ ...base, ours, theirs: toCents(day.tot_pub_debt_out_amt), detail: `Table OFS-2's total, published to $0.1 billion, is more than half of that away from Debt to the Penny's for the same day.` }));
  }
  return out;
}

/**
 * A check of published texts that are not amounts of money keeps, on a failure, the texts that differ on each side (`texts`: {
 * ours, theirs }), off the export, as `cents` are kept: a known discrepancy is matched to them (see validate).
 */
const withTexts = (r, texts) => Object.defineProperty(r, 'texts', { value: texts });

/** A check that compares published text or counts of people, not amounts of money: no amounts are stored with it (see `detail`). */
const plain = ({ fiscal_year, check_id, kind, name, status, compared_with, detail = null, tolerance = TOLERANCE.exact }) =>
  withCents({ fiscal_year, check_id, kind, name, ours: null, theirs: null, diff: null, tolerance, status, compared_with, detail }, { ours: null, theirs: null, diff: null });
const people = (n) => n.toLocaleString('en-US');

/**
 * The checks on what amounts are converted with. Every one is recorded, run or skipped with the reason.
 *   internal.census_states_sum.<file>.<year>  in each Census file with states, the 50 states and DC add up to the nation, exactly
 *   revision.population.<year>       the newest vintage since 2020 against the vintage before: revised up to 1%, fail above
 *   revision.gdp.<fy>                a fiscal year's GDP in the newest BEA release against the release before: revised up to 5%, fail above
 * The years are those of perspective.json: 1940 to the year in progress, each with the months it covers. CPI-U is BLS's own
 * series, read from BLS, and no second publisher of it is read, so it is not checked against one.
 */
export function contextChecks({ years, census = [], bea = [] }) {
  const out = [];

  // Each Census file with states: the 50 states and DC add up to the nation, year by year.
  for (const f of census) {
    const withStates = f.rows.filter((r) => r.place !== 'US');
    if (!withStates.length) continue;
    const path = `data/raw/census_population/${f.key}.json`;
    for (const year of [...new Set(f.rows.filter((r) => r.place === 'US').map((r) => r.year))].sort()) {
      const us = f.rows.find((r) => r.place === 'US' && r.year === year);
      const parts = withStates.filter((r) => r.year === year && STATES.includes(r.place));
      const lacking = STATES.filter((s) => !parts.some((r) => r.place === s));
      const sum = parts.reduce((t, r) => t + Number(r.population), 0), nation = Number(us.population);
      out.push(plain({
        fiscal_year: Number(year),
        check_id: `internal.census_states_sum.${f.key}.${year}`,
        kind: 'internal',
        name: `${f.title ?? f.key}: the 50 states and the District of Columbia add up to the nation on 1 July ${year}`,
        status: !lacking.length && sum === nation ? 'pass' : 'fail',
        compared_with: `${path}, United States, 1 July ${year}: ${people(nation)}`,
        detail: lacking.length ? `The file has no estimate for 1 July ${year} for ${lacking.join(', ')}.` : sum === nation ? null : `The 50 states and DC add up to ${people(sum)}, ${people(Math.abs(sum - nation))} ${sum > nation ? 'more' : 'less'} than the nation's ${people(nation)}.`,
      }));
    }
  }

  // The newest vintage since 2020 against the vintage before it, for the nation.
  const vintages = census.filter((f) => /^v\d{4}$/.test(f.key) && Number(f.key.slice(1)) > 2020).sort((a, b) => vintageOrder(a.key) - vintageOrder(b.key));
  const latest = vintages.at(-1), prior = vintages.at(-2);
  for (const r of latest ? latest.rows.filter((r) => r.place === 'US').sort((a, b) => Number(a.year) - Number(b.year)) : []) {
    const base = { fiscal_year: Number(r.year), check_id: `revision.population.${r.year}`, kind: 'revision', name: `The Census Bureau's newest vintage gives the same population on 1 July ${r.year} as the vintage before`, tolerance: TOLERANCE.exact };
    const was = prior?.rows.find((x) => x.place === 'US' && x.year === r.year);
    if (!prior) { out.push(plain({ ...base, status: 'skipped', compared_with: `Vintage ${latest.key.slice(1)} against the vintage before it`, detail: `Only one vintage since 2020 is saved (Vintage ${latest.key.slice(1)}). Each year's estimate is compared with the vintage before once the next vintage is downloaded.` })); continue; }
    if (!was) { out.push(plain({ ...base, status: 'skipped', compared_with: `Vintage ${prior.key.slice(1)}`, detail: `Vintage ${prior.key.slice(1)} has no estimate for 1 July ${r.year}: Vintage ${latest.key.slice(1)} is the first to have one.` })); continue; }
    const now = Number(r.population), then = Number(was.population), change = (now - then) / then;
    const status = now === then ? 'pass' : Math.abs(change) <= TOLERANCE.population_revision_share ? 'revised' : 'fail';
    out.push(plain({ ...base, status, compared_with: `Vintage ${prior.key.slice(1)}, United States, 1 July ${r.year}: ${people(then)}`, detail: status === 'pass' ? null : `Vintage ${latest.key.slice(1)} gives ${people(now)}, Vintage ${prior.key.slice(1)} gave ${people(then)}: a change of ${now > then ? '+' : ''}${people(now - then)} (${(change * 100).toFixed(3)}%).${status === 'fail' ? ` That is more than ${TOLERANCE.population_revision_share * 100}%, more than a vintage revises a year, so it is not accepted as a revision. Check the saved file.` : ''}` }));
  }

  // A fiscal year's GDP in the newest BEA release against the release before.
  const newest = bea.at(-1), before = bea.at(-2);
  for (const y of years.filter((y) => quartersOf(y.fiscal_year))) {
    const fy = y.fiscal_year;
    const base = { fiscal_year: fy, check_id: `revision.gdp.${fy}`, kind: 'revision', name: `BEA's newest release gives fiscal year ${fy} the same GDP as the release before`, tolerance: TOLERANCE.exact };
    if (!newest) { out.push(skipped({ ...base, compared_with: SOURCES.bea_nipa.title, detail: `${SOURCES.bea_nipa.title} was not downloaded.` })); continue; }
    const now = gdpOf(newest.rows, fy);
    if (!now.complete) { out.push(skipped({ ...base, compared_with: `BEA's release of ${newest.key}`, detail: `BEA has published ${now.quarters.length} of the 4 quarters of this fiscal year (release of ${newest.key}).` })); continue; }
    if (!before) { out.push(skipped({ ...base, ours: now.cents, compared_with: `BEA's release before ${newest.key}`, detail: `Only one BEA release is saved (${newest.key}). Each year's GDP is compared with the release before once BEA publishes one that changes GDP.` })); continue; }
    const then = gdpOf(before.rows, fy);
    if (!then.complete) { out.push(skipped({ ...base, ours: now.cents, compared_with: `BEA's release of ${before.key}`, detail: `BEA's release of ${before.key}, the one before, had ${then.quarters.length} of the 4 quarters of this fiscal year.` })); continue; }
    const r = result({ ...base, ours: now.cents, theirs: then.cents, compared_with: `BEA's release of ${before.key}: the mean of the same four quarters`, onMismatch: 'revised' });
    if (r.status === 'revised') {
      const pct = (Number(r.cents.diff) / Number(then.cents)) * 100;
      const limit = BigInt(Math.round(Number(then.cents) * TOLERANCE.gdp_revision_share));
      r.detail = `BEA's release of ${newest.key} gives this fiscal year's GDP as ${centsText(now.cents)}; its release of ${before.key} gave ${centsText(then.cents)}, a change of ${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%.`;
      if (abs(r.cents.diff) > limit) {
        r.status = 'fail';
        r.detail += ` That is more than ${TOLERANCE.gdp_revision_share * 100}%, more than BEA revises a year, so it is not accepted as a revision. Check the saved releases.`;
      }
    }
    out.push(r);
  }
  return out;
}

/** H.15's Treasury constant maturity yields (FED_DDP in sources.mjs), by the column of Treasury's par yield curve each is checked against. */
export const H15_TENORS = { '3 Mo': 'RIFLGFCM03_N.B', '2 Yr': 'RIFLGFCY02_N.B', '10 Yr': 'RIFLGFCY10_N.B' };
/** H.4.1's Treasury securities held outright, a Wednesday's level in millions of dollars. */
export const H41_TREASURIES = 'RESPPALGUM_N.WW';
const hundredths = (text) => Math.round(Number(text) * 100);
const dayWords = (d) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;

/**
 * The two checks against the Federal Reserve Board's series (fed_ddp), each recorded, run or skipped:
 *   cross_dataset.h15.yields        for each fiscal year of Treasury's daily par yield curve: every 3-month, 2-year and 10-year
 *                                   yield Treasury publishes against H.15's constant maturity yield for the same day, to the
 *                                   hundredth, as both print them. A value only one of the two publishes is not compared, and is
 *                                   counted in the result. (H.15 takes these yields from Treasury, so this checks reading, not
 *                                   Treasury's numbers.)
 *   cross_dataset.h41.fed_holdings  for each fiscal year of the Federal Reserve's holdings OpenGov calculates (debt-holders.json
 *                                   `fed`): H.4.1's Treasury securities held outright on 30 September, within $0.1 billion. H.4.1
 *                                   gives a level for each Wednesday, so a year whose 30 September is another day is recorded as
 *                                   not run.
 * @param files     the saved files of fed_ddp by release ({ H15, H41 }), each { rows }, or null where not saved
 * @param yields    the saved years of Treasury's nominal yield curve (ust_yields), [{ key, file }]
 * @param holdings  debt-holders.json's `fed`, each with its cents (`cents.value`), or null when Table OFS-2 is not saved
 */
export function fedChecks({ files = {}, yields = [], holdings = null }) {
  const out = [];
  const h15 = files.H15 ?? null, h41 = files.H41 ?? null;
  // The saved files of H.15 a fiscal year's yields are in (its two calendar years', the daily series being saved by year).
  const H15 = (list) => `H.15 Selected Interest Rates (Federal Reserve Board), the 3-month, 2-year and 10-year Treasury constant maturity yields, ${[...new Set(list.map((r) => rawFile('fed_ddp', fedKeyOf('H15', { series: H15_TENORS[r.tenor], date: r.date }))))].sort().join(' and ')}`;
  const theirs = new Map((h15?.rows ?? []).map((r) => [`${r.date} ${r.series}`, r.text]));
  const published = (t) => t !== undefined && t !== null && /^-?\d/.test(t);
  const days = new Map();
  for (const { file } of yields) for (const r of file.rows.filter((x) => H15_TENORS[x.tenor])) days.set(`${r.date} ${r.tenor}`, r);
  for (const [fy, list] of Map.groupBy([...days.values()], (r) => fiscalYearOf(r.date))) {
    const base = { fiscal_year: fy, check_id: 'cross_dataset.h15.yields', kind: 'cross_dataset', name: 'H.15 gives the same 3-month, 2-year and 10-year Treasury yields as Treasury\'s daily par yield curve, to the hundredth', compared_with: H15(list) };
    if (!h15) { out.push(plain({ ...base, status: 'skipped', detail: `${SOURCES.fed_ddp.title}: H.15 was not downloaded.` })); continue; }
    const pairs = list.map((r) => ({ r, h: theirs.get(`${r.date} ${H15_TENORS[r.tenor]}`) }));
    const both = pairs.filter(({ r, h }) => r.text !== '' && published(h));
    const differ = both.filter(({ r, h }) => hundredths(r.text) !== hundredths(h));
    const onlyTreasury = pairs.filter(({ r, h }) => r.text !== '' && !published(h)).length, onlyH15 = pairs.filter(({ r, h }) => r.text === '' && published(h)).length;
    const apart = [onlyTreasury && `${onlyTreasury} value(s) Treasury publishes and H.15 does not (yet)`, onlyH15 && `${onlyH15} value(s) H.15 publishes and Treasury does not`].filter(Boolean).join('; ');
    if (!both.length) { out.push(plain({ ...base, status: 'skipped', detail: `H.15 gives no value of fiscal year ${fy} that Treasury's file also has${apart ? ` (${apart})` : ''}.` })); continue; }
    const res = plain({
      ...base,
      status: differ.length ? 'fail' : 'pass',
      detail: [
        differ.length ? `${differ.length} of the ${both.length} values both publish differ: ${differ.slice(0, 4).map(({ r, h }) => `${r.tenor} on ${r.date}, Treasury ${r.text}, H.15 ${h}`).join('; ')}.` : `All ${both.length} values both publish agree.`,
        apart ? `Not compared: ${apart}.` : null,
      ].filter(Boolean).join(' '),
    });
    // The values that differ, each side's as published, so that a person can record them in known-discrepancies.json as the
    // year's two texts ("<day> <maturity> <value>", "; " between): the entry holds while both sides still print exactly these.
    if (differ.length) withTexts(res, { ours: differ.map(({ r }) => `${r.date} ${r.tenor} ${r.text}`).join('; '), theirs: differ.map(({ r, h }) => `${r.date} ${r.tenor} ${h}`).join('; ') });
    out.push(res);
  }
  const level = new Map((h41?.rows ?? []).filter((r) => r.series === H41_TREASURIES).map((r) => [r.date, r.text]));
  for (const f of holdings ?? []) {
    const day = f.end_of_month, fy = fiscalYearOf(day), wd = weekday(day);
    const base = { fiscal_year: fy, check_id: 'cross_dataset.h41.fed_holdings', kind: 'cross_dataset', name: 'H.4.1 gives the same Treasury securities held by the Federal Reserve at the close of the fiscal year as OpenGov calculates from Table OFS-2 and Debt to the Penny', ours: f.cents.value, tolerance: TOLERANCE.h41_fed_holdings };
    const where = `H.4.1 Factors Affecting Reserve Balances (Federal Reserve Board), "Assets: Securities Held Outright: U.S. Treasury securities: All: Wednesday level", ${day}, in millions of dollars, data/raw/fed_ddp/H41.json`;
    if (!h41) out.push(skipped({ ...base, compared_with: 'H.4.1 Factors Affecting Reserve Balances', detail: `${SOURCES.fed_ddp.title}: H.4.1 was not downloaded.` }));
    else if (wd !== 3) out.push(skipped({ ...base, compared_with: `H.4.1 Factors Affecting Reserve Balances (${dayWords(day)} was a ${DAYS[wd]})`, detail: 'The fiscal year closed on a day other than a Wednesday. H.4.1 gives the Federal Reserve\'s holdings as of each Wednesday, so it has no figure for the close of the year.' }));
    else if (!published(level.get(day))) out.push(skipped({ ...base, compared_with: where, detail: `H.4.1 gives no level for ${dayWords(day)}${level.has(day) ? ` (it prints ${level.get(day)})` : ''}.` }));
    else out.push(result({ ...base, theirs: unitsToCents(level.get(day), 6), compared_with: where, detail: 'H.4.1 and OpenGov\'s calculation (Table OFS-2, in billions to one decimal, minus Debt to the Penny on the same day) are more than $0.1 billion apart.' }));
  }
  return out;
}

/**
 * The four checks of who held office (terms.mjs), each one result, run or skipped with the reason:
 *   internal.terms.cover      the terms, the Senate's majority periods and the Congresses each run from FROM with no gap and no
 *                             overlap, the newest term and Senate period still running; a list that ends before the newest day
 *                             of the data (the build's day: notes.day) is `known`, naming where it ends and why (the saved page
 *                             lists nothing after it yet, or a running presidency's term ended at an inauguration: notes.held)
 *   internal.terms.party      every term has a party row: NARA's for one begun at an inauguration, the Senate's list of vice
 *                             presidents for one begun when a president died or resigned. Not run while a NARA page is not saved
 *   internal.house.majority   each Congress has a party with more than half the seats as first elected; otherwise `known`, naming it
 *   cross_dataset.cdir.terms  the House Historian's days for each presidency against GPO's directory of 2000, from Franklin
 *                             Roosevelt's to the start of Bill Clinton's: dates only (the two differ on Kennedy's Congresses)
 * @param built  what termsOf returned ({ terms, missing, notes }), or null with `error` when the saved rows could not be read
 * @param cdir   GPO's saved rows, or null
 */
export function termsChecks({ built = null, cdir = null, error = null }) {
  const SRC = { cover: 'The House Historian\'s presidents and party divisions, and the Senate\'s party division', party: 'National Archives, Electoral College Results; Senate, Vice Presidents of the United States', majority: 'House Historian, Party Divisions of the House of Representatives (seats as first elected)', cdir: SOURCES.gpo_cdir_presidents.title };
  const base = {
    cover: { fiscal_year: null, check_id: 'internal.terms.cover', kind: 'internal', name: `The terms, the Senate's majority periods and the Congresses each run from ${FROM} to the newest day, with no gap and no overlap`, compared_with: SRC.cover },
    party: { fiscal_year: null, check_id: 'internal.terms.party', kind: 'internal', name: 'Every term has a party row', compared_with: SRC.party },
    majority: { fiscal_year: null, check_id: 'internal.house.majority', kind: 'internal', name: 'Each Congress has a party with more than half the House seats as first elected', compared_with: SRC.majority },
    cdir: { fiscal_year: null, check_id: 'cross_dataset.cdir.terms', kind: 'cross_dataset', name: 'GPO\'s Congressional Directory of 2000 gives each presidency the same first and last day as the House Historian, from Franklin Roosevelt to the start of Bill Clinton\'s', compared_with: SRC.cdir },
  };
  const all = (status, detail) => Object.values(base).map((b) => plain({ ...b, status, detail }));
  if (error) return all('skipped', `Not run: the saved pages of who held office could not be read (${error}).`);
  if (!built?.terms) return all('skipped', `Not run: ${(built?.missing ?? []).map((k) => SOURCES[k].title).join('; ') || 'the pages of who held office'} ${built?.missing?.length === 1 ? 'is' : 'are'} not saved.`);
  const { terms, notes } = built;
  const out = [];

  // Cover: each list from FROM, each entry ending where the next begins.
  const named = { terms: (t) => t.id, senate: (s) => `the ${ordinal(s.congress)} Congress's ${s.party_name ?? 'other'} period from ${s.start}`, house: (h) => `the ${ordinal(h.congress)} Congress` };
  const wrong = [], short = [];
  for (const [key, what, page] of [['terms', 'The terms', 'house_presidents'], ['senate', 'The Senate\'s periods', 'senate_party_division'], ['house', 'The Congresses', 'house_party_divisions']]) {
    const list = terms[key];
    if (!list.length) { wrong.push(`${what}: there are none`); continue; }
    if (list[0].start !== FROM) wrong.push(`${what} begin on ${list[0].start}, not ${FROM}`);
    list.slice(1).forEach((b, i) => {
      const a = list[i];
      if (a.end === null) wrong.push(`${what}: ${named[key](a)} has no end, but ${named[key](b)} follows it`);
      else if (a.end < b.start) wrong.push(`${what}: a gap from ${a.end} (end of ${named[key](a)}) to ${b.start}`);
      else if (a.end > b.start) wrong.push(`${what}: ${named[key](a)} runs to ${a.end}, after ${named[key](b)} begins on ${b.start}`);
    });
    // Each list is held to the build's day, not to the day a page's rows last changed: a page that has not changed since a Congress
    // ended still ends before the newest day.
    const last = list.at(-1), day = notes.day ?? null;
    if (last.end === null || !day || last.end >= day) continue;
    const cut = key === 'terms' ? notes.held?.find((h) => h.term === last.id) : null;
    short.push(`${what} end with ${named[key](last)}, on ${last.end}, before the newest day of the data, ${day}: ${cut ? `its term ended at the inauguration after the ${cut.election} election, as ${cut.detail}` : `the saved copy of ${SOURCES[page].title} lists nothing after it yet`}`);
  }
  for (const g of notes.gaps) wrong.push(`The House Historian's rows of a presidency leave a gap: ${g}`);
  out.push(plain({ ...base.cover, status: wrong.length ? 'fail' : short.length ? 'known' : 'pass', detail: wrong.length ? `${wrong.slice(0, 6).join('. ')}.` : short.length ? `${short.join('. ')}.` : null }));

  // Party: a row for every term.
  const { party } = notes;
  out.push(plain({ ...base.party, status: party.wrong.length ? 'fail' : party.missing.length ? 'skipped' : 'pass', detail: party.wrong.length ? `${party.wrong.map((p) => `${p.term}: ${p.detail}`).join('. ')}.` : party.missing.length ? `Not run for ${party.missing.map((p) => p.term).join(', ')}: ${party.missing.map((p) => p.detail).join('; ')}.` : null }));

  // The House's majority: worked out by OpenGov from the seats as first elected.
  const none = terms.house.filter((h) => h.party === null);
  out.push(plain({ ...base.majority, status: none.length ? 'known' : 'pass', detail: none.length ? `No party had more than half the seats as first elected in ${none.map((h) => `the ${ordinal(h.congress)} Congress (${h.seats.total} seats: Democrats ${h.seats.D}, Republicans ${h.seats.R})`).join('; ')}, so its House ribbon has no majority.` : null }));

  // GPO's directory of 2000: the same days, Franklin Roosevelt to Bill Clinton's start.
  if (!cdir) out.push(plain({ ...base.cdir, status: 'skipped', detail: `Not run: ${SOURCES.gpo_cdir_presidents.title} is not saved.` }));
  else {
    let theirs;
    try { theirs = cdirPresidencies(cdir); } catch (err) { theirs = null; out.push(plain({ ...base.cdir, status: 'fail', detail: `GPO's saved rows could not be read: ${err.message}.` })); }
    if (theirs) {
      const ours = terms.presidents;
      const differ = [];
      if (!theirs.length) differ.push('GPO\'s list has no presidency from 1933 on');
      theirs.forEach((t, i) => {
        const o = ours[i];
        if (!o || o.short.toLowerCase() !== t.short.toLowerCase()) return differ.push(`GPO's presidency ${i + 1} from 1933 is ${t.name}'s, the House Historian's ${o ? `${o.name}'s` : 'is not there'}`);
        if (o.start !== t.start) differ.push(`${o.name} began on ${o.start} (House Historian), ${t.start} (GPO)`);
        if (t.end !== null && o.end !== t.end) differ.push(`${o.name} ended on ${o.end ?? 'no day yet'} (House Historian), ${t.end} (GPO)`);
      });
      out.push(plain({ ...base.cdir, status: differ.length ? 'fail' : 'pass', detail: differ.length ? `${differ.join('. ')}.` : `${theirs.length} presidencies, from ${theirs[0].name} to ${theirs.at(-1).name}: the same first days, and the same last days where GPO gives one.` }));
    }
  }
  return out;
}

/**
 * internal.billstatus.read: in each saved kind of GovInfo's Bill Status (billstatus.mjs), the listing's count of files equals the files
 * read: every file the listing named has the SHA-256 of the XML read, and every one selected the record read from it. A kind is saved
 * only once its listing has been read whole (fetch.mjs), so this fails only on a saved file altered by hand. Not run while a kind is
 * not saved.
 * @param files  { type: saved file | null }
 */
export function billsCheck({ files }) {
  const base = { fiscal_year: null, check_id: 'internal.billstatus.read', kind: 'internal', name: `Each Bill Status listing of the ${ordinal(CONGRESS)} Congress: its count of files equals the files read`, compared_with: `${SOURCES.govinfo_billstatus.title}, the listings of the ${ordinal(CONGRESS)} Congress (GovInfo)` };
  const missing = BILL_KINDS.filter((t) => !files[t]);
  if (missing.length) return plain({ ...base, status: 'skipped', detail: `Not run: ${missing.map((t) => rawFile('govinfo_billstatus', billKey(t))).join(', ')} ${missing.length === 1 ? 'is' : 'are'} not saved.` });
  const short = [];
  let listed = 0, read = 0;
  for (const t of BILL_KINDS) {
    const list = files[t].files;
    const done = list.filter((f) => /^[0-9a-f]{64}$/.test(f.sha256 ?? '') && (!f.selected || f.record));
    listed += list.length;
    read += done.length;
    if (done.length !== list.length) short.push(`${t}: ${list.length} listed, ${done.length} read (not read: ${list.filter((f) => !done.includes(f)).slice(0, 6).map((f) => f.name).join(', ')})`);
  }
  return plain({ ...base, status: short.length ? 'fail' : 'pass', detail: short.length ? `${short.join('; ')}.` : `${listed} files listed in ${BILL_KINDS.length} listings, and ${read} read.` });
}

/**
 * validation/known-discrepancies.json as one entry per fiscal year. An entry is either for one year
 * ({ fiscal_year, check_id, ours, theirs, explanation, added }) or grouped, with an amount pair per year:
 *   { check_id, edition, years: { '2015': { ours, theirs }, ... }, explanation, cause_found, added }
 * `edition` and `cause_found` are for readers and the report; the matcher ignores them. Every amount must be text, so a
 * change in either one reopens the entry, and a year may be recorded only once for a check.
 */
export function expandKnown(known) {
  const out = [];
  for (const k of known) {
    const list = k.years ? Object.entries(k.years).map(([fy, a]) => ({ ...k, fiscal_year: Number(fy), ours: a?.ours, theirs: a?.theirs })) : [k];
    for (const e of list) {
      if (typeof e.ours !== 'string' || typeof e.theirs !== 'string') throw new Error(`validation/known-discrepancies.json: the entry for fiscal year ${e.fiscal_year}, ${e.check_id} must give both amounts as text, "ours" and "theirs", so that a change in either one reopens it.`);
      if (out.some((x) => x.fiscal_year === e.fiscal_year && x.check_id === e.check_id)) throw new Error(`validation/known-discrepancies.json: fiscal year ${e.fiscal_year} of ${e.check_id} is recorded twice.`);
      out.push(e);
    }
  }
  return out;
}

/**
 * The sums of a Public Budget Database file, in whole cents (it publishes thousands of dollars): by fiscal year and by the
 * key `by` gives a row (a function or subfunction code, or null to leave a row out). `file` is the saved file; `kind` one
 * of outlays, budauth, receipts. Returns Map(key -> Map(fy -> cents)).
 */
export function databaseSums(file, kind, edition, by) {
  const head = file.rows[0];
  const columns = databaseColumns(kind, head.cells, edition);
  const out = new Map();
  for (const r of file.rows.slice(1)) {
    const key = by(r.cells);
    if (key === null || key === undefined) continue;
    const years = out.get(key) ?? out.set(key, new Map()).get(key);
    for (const [fy, col] of columns) {
      if (fy === 'TQ') continue;
      const text = publishedText(r.cells[col], `OMB Public Budget Database, ${kind}, worksheet row ${r.line}, column ${col}`);
      years.set(fy, (years.get(fy) ?? 0n) + (amountCents(text, 'thousands') ?? 0n));
    }
  }
  return out;
}

/** The columns of a database row that name its agency, bureau and account, by file. */
const ACCOUNT = { outlays: (c) => `${c.A}-${c.C}-${c.E}`, budauth: (c) => `${c.A}-${c.C}-${c.E}`, receipts: (c) => `${c.E}-${c.G}-${c.I}` };

/** Every check ombChecks records, by id prefix, and what it needs. */
const OMB_CHECKS = [
  ['internal.omb.receipts_parts', ['2.1', '2.5'], []],
  ['internal.omb.functions_parts', ['3.1'], []],
  ['internal.omb.balance', ['1.1'], []],
  ['cross_table.omb.totals', ['1.1', '3.1'], []],
  ['cross_table.omb.functions_3_2', ['3.1', '3.2'], []],
  ['cross_table.omb.ratio_1_2', ['1.1', '1.2', '10.1'], []],
  ['internal.omb.pbd_functions', ['3.1'], ['outlays']],
  ['internal.omb.pbd_subfunctions', ['3.2'], ['outlays']],
  ['internal.omb.pbd_budget_authority', ['5.1'], ['budauth']],
  ['compilation.omb.receipts', ['1.1'], ['receipts']],
  ...RECEIPTS.map((r) => [`compilation.omb.${r.id}`, [r.table], r.id === 'receipts.miscellaneous_receipts' ? ['receipts'] : []]),
  ['compilation.omb.outlays', ['1.1'], ['outlays']],
  ['compilation.omb.balance', ['1.1'], ['receipts', 'outlays']],
  ...FUNCTIONS.filter((f) => f.id).map((f) => [`compilation.omb.${f.id}`, ['3.1'], []]),
  ['compilation.omb.debt_public', ['7.1'], []],
  ['compilation.omb.fed_holdings', ['7.1'], []],
  ['external.gdp_omb', ['10.1'], []],
];
const kindOfCheck = (id) => (id.startsWith('compilation.') ? 'compilation' : id.split('.')[0]);

/**
 * OMB's Historical Tables and Public Budget Database (the pinned edition), against themselves and against Treasury. Every
 * check is recorded for every year it covers, run or skipped with the reason. OMB is a second compilation, made from the
 * same agency reports as Treasury's statements: agreement shows the two read the books alike, not that the books are right.
 *
 * OMB against itself (one result per year; a check of many rows lists those that differ):
 *   internal.omb.receipts_parts     the 7 types of receipt (Tables 2.1 and 2.5) = Table 2.1's total, within $5 million
 *   internal.omb.functions_parts    the 20 function rows of Table 3.1 = its total, within $10 million
 *   internal.omb.balance            Table 1.1: receipts minus outlays = the surplus or deficit, within $1 million
 *   cross_table.omb.totals          Table 3.1's total = Table 1.1's outlays, exactly
 *   cross_table.omb.functions_3_2   each function of Table 3.1 = its total in Table 3.2, within $1 million (1962 on)
 *   cross_table.omb.ratio_1_2       Table 1.2's three shares of GDP = Table 1.1 / Table 10.1's GDP x 100, within 0.05 points
 *   internal.omb.pbd_functions      the database's accounts by function = Table 3.1, within $1 million (1962 on)
 *   internal.omb.pbd_subfunctions   the database's accounts by subfunction = Table 3.2, within $1 million (2015 on)
 *   internal.omb.pbd_budget_authority  budget authority by function = Table 5.1, within $1 million (1976 on)
 * OMB against Treasury (kind `compilation`, 2015 to OMB's last actual year), each within $3 million:
 *   compilation.omb.receipts, .outlays, .balance   Treasury's totals as last revised, plus the receipts and outlays of the
 *       budget entities that do not bank with Treasury (validation/omb-explanations.json), against Table 1.1
 *   compilation.omb.receipts.<slug>   each type of receipt as Treasury restated it (the next September statement's
 *       prior-year column, else the year's own), plus those entities' receipts for miscellaneous receipts
 *   compilation.omb.function.<slug>   each purpose as Treasury restated it, against Table 3.1
 *   compilation.omb.debt_public       debt held by the public as the budget measures it (Table 6, line 16) against Table 7.1
 *   compilation.omb.fed_holdings      the Federal Reserve's holdings, worked out from OFS-2 and Debt to the Penny (2010 on),
 *       against Table 7.1, within $0.1 billion
 *   external.gdp_omb                  the fiscal year's GDP from BEA's newest release against Table 10.1 (1948 on): pass within
 *       $50 million, `revised` up to 5% (BEA has revised GDP since OMB's edition), fail above
 * @param omb  { edition, tables: { '1.1': read table, ... } (history.mjs readTables; a table not saved is missing),
 *             database: { outlays, budauth, receipts }: the saved files or null, entities: [...] (omb-explanations.json),
 *             gdp: Map(fy -> whole cents) from perspective.json }
 */
export function ombChecks({ years, omb, ofs2 = null, pennyFyEnd = null }) {
  const out = [];
  const T = omb.tables, E = omb.edition, D = omb.database ?? {};
  const SRC = `OMB Historical Tables (Budget for Fiscal Year ${E})`;
  const PBD = `OMB Public Budget Database (Budget for Fiscal Year ${E})`;
  const at = (c) => `Table ${c.table}, row ${c.row} ("${c.label}"), column "${c.column}"`;
  const c0 = (c) => c?.cents ?? 0n;
  const usd = (cents) => `${cents < 0n ? '-' : ''}$${money(abs(cents))}`;
  const missingTables = TABLE_IDS.filter((t) => !T[t]);
  const missingDb = DATABASE_FILES.filter((k) => !D[k]);
  // A check whose files are not all saved is recorded once, as not run, with the files it lacks.
  const runs = new Set();
  for (const [id, tables, files] of OMB_CHECKS) {
    // Table 1.1 gives OMB's last actual year, which every check runs to.
    const lacking = [...new Set(['1.1', ...tables])].filter((t) => missingTables.includes(t)).map((t) => `Table ${t}`).concat(files.filter((k) => missingDb.includes(k)).map((k) => `the ${k} file of the Public Budget Database`));
    if (lacking.length) out.push(plain({ fiscal_year: null, check_id: id, kind: kindOfCheck(id), name: `OMB's figures (${id})`, status: 'skipped', compared_with: SRC, detail: `Not run: ${lacking.join(', ')} of the Budget for Fiscal Year ${E} ${lacking.length === 1 ? 'is' : 'are'} not saved.` }));
    else runs.add(id);
  }
  if (!runs.size) return out;
  const last = T['1.1'].last;
  const range = (from, to = last) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
  /** One result for many rows: it passes when each is within `tolerance`, and names those that are not. */
  const together = ({ fiscal_year, check_id, kind, name, list, tolerance, compared_with, describe }) => {
    const apart = list.filter((p) => abs(p.own - p.parts) > BigInt(Math.round(tolerance * 100)));
    const ours = list.reduce((t, p) => t + p.parts, 0n), theirs = list.reduce((t, p) => t + p.own, 0n);
    return withCents({ fiscal_year, check_id, kind, name, ours: toDollars(ours), theirs: toDollars(theirs), diff: toDollars(ours - theirs), tolerance, status: apart.length ? 'fail' : 'pass', compared_with, detail: apart.length ? `${apart.length} of ${list.length} differ by more than $${tolerance.toLocaleString('en-US')}: ${apart.slice(0, 5).map(describe).join('; ')}${apart.length > 5 ? '; ...' : ''}.` : null }, { ours, theirs, diff: ours - theirs });
  };

  if (runs.has('internal.omb.receipts_parts')) {
    for (const fy of range(Math.max(HISTORY_FROM, T['2.1'].first, T['2.5'].first))) {
      const total = rowCell(T['2.1'], fy, 'total');
      const parts = RECEIPTS.map((r) => rowCell(T[r.table], fy, r.column));
      out.push(result({ fiscal_year: fy, check_id: 'internal.omb.receipts_parts', kind: 'internal', name: 'OMB: the seven types of receipt add up to total receipts', ours: parts.reduce((t, c) => t + c0(c), 0n), theirs: total?.cents ?? null, tolerance: TOLERANCE.omb_receipts_parts, compared_with: `${SRC}, ${total ? at(total) : 'Table 2.1'}; the parts from Table 2.1 (individual and corporation income taxes, social insurance, excise taxes) and Table 2.5 (estate and gift taxes, customs duties, miscellaneous receipts)`, detail: total ? 'OMB\'s types of receipt do not add up to its total receipts within its rounding.' : 'Table 2.1 gives no total for this year.' }));
    }
  }
  const fn = runs.has('internal.omb.functions_parts') || runs.has('cross_table.omb.totals') || runs.has('cross_table.omb.functions_3_2') || runs.has('internal.omb.pbd_functions') || [...runs].some((id) => id.startsWith('compilation.omb.function.')) ? functionRows(T['3.1']) : null;
  if (runs.has('internal.omb.functions_parts')) {
    for (const fy of range(Math.max(HISTORY_FROM, T['3.1'].first))) {
      const total = columnCell(T['3.1'], fn.total, fy);
      out.push(result({ fiscal_year: fy, check_id: 'internal.omb.functions_parts', kind: 'internal', name: 'OMB: the 20 budget functions add up to total outlays (Table 3.1)', ours: FUNCTIONS.reduce((t, f) => t + c0(columnCell(T['3.1'], fn.byCode.get(f.code), fy)), 0n), theirs: total?.cents ?? null, tolerance: TOLERANCE.omb_functions_parts, compared_with: `${SRC}, ${total ? at(total) : 'Table 3.1'}, against its 20 function rows (Allowances included)`, detail: 'OMB\'s functions do not add up to its total outlays within its rounding.' }));
    }
  }
  if (runs.has('internal.omb.balance')) {
    for (const fy of range(Math.max(HISTORY_FROM, T['1.1'].first))) {
      const [r, o, b] = ['receipts', 'outlays', 'balance'].map((k) => rowCell(T['1.1'], fy, k));
      out.push(result({ fiscal_year: fy, check_id: 'internal.omb.balance', kind: 'internal', name: 'OMB: receipts minus outlays equals the surplus or deficit (Table 1.1)', ours: r?.cents != null && o?.cents != null ? r.cents - o.cents : null, theirs: b?.cents ?? null, tolerance: TOLERANCE.omb_balance, compared_with: `${SRC}, ${b ? at(b) : 'Table 1.1'}`, detail: 'Table 1.1 does not add up within its rounding.' }));
    }
  }
  if (runs.has('cross_table.omb.totals')) {
    for (const fy of range(Math.max(HISTORY_FROM, T['3.1'].first))) {
      const o = rowCell(T['1.1'], fy, 'outlays'), t = columnCell(T['3.1'], fn.total, fy);
      out.push(result({ fiscal_year: fy, check_id: 'cross_table.omb.totals', kind: 'cross_table', name: 'OMB: Table 3.1 gives the same total outlays as Table 1.1', ours: t?.cents ?? null, theirs: o?.cents ?? null, tolerance: TOLERANCE.exact, compared_with: `${SRC}, ${o ? at(o) : 'Table 1.1'}`, detail: 'Two of OMB\'s tables disagree about total outlays.' }));
    }
  }
  if (runs.has('cross_table.omb.functions_3_2')) {
    const s32 = subfunctionRows(T['3.2']);
    for (const fy of range(Math.max(HISTORY_FROM, T['3.2'].first))) {
      const list = FUNCTIONS.map((f) => ({ name: `${f.code} ${f.label}`, parts: c0(columnCell(T['3.1'], fn.byCode.get(f.code), fy)), own: c0(columnCell(T['3.2'], s32.functions.get(f.code), fy)) }));
      out.push(together({ fiscal_year: fy, check_id: 'cross_table.omb.functions_3_2', kind: 'cross_table', name: 'OMB: each budget function in Table 3.1 equals its total in Table 3.2', list, tolerance: TOLERANCE.omb_rows, compared_with: `${SRC}, Table 3.2, the total of each function, column "${fy}"`, describe: (p) => `${p.name}: Table 3.1 ${usd(p.parts)}, Table 3.2 ${usd(p.own)}` }));
    }
  }
  if (runs.has('cross_table.omb.ratio_1_2')) {
    for (const fy of range(Math.max(HISTORY_FROM, T['1.2'].first, T['10.1'].first))) {
      const gdp = rowCell(T['10.1'], fy, 'gdp');
      const base = { fiscal_year: fy, check_id: 'cross_table.omb.ratio_1_2', kind: 'cross_table', name: 'OMB: the shares of GDP in Table 1.2 are Table 1.1\'s amounts divided by Table 10.1\'s GDP', tolerance: TOLERANCE.omb_ratio_points };
      if (!gdp?.cents) { out.push(plain({ ...base, status: 'skipped', compared_with: `${SRC}, Table 10.1`, detail: 'Table 10.1 gives no GDP for this year.' })); continue; }
      const off = [];
      for (const key of ['receipts', 'outlays', 'balance']) {
        const amount = rowCell(T['1.1'], fy, key), share = rowCell(T['1.2'], fy, key);
        const worked = (Number(amount?.cents ?? 0n) / Number(gdp.cents)) * 100;
        // "*" and "-*" are shares of 0.05 percent or less either side of zero.
        const published = share?.value ?? 0;
        if (!share || Math.abs(worked - published) > TOLERANCE.omb_ratio_points + 1e-9) off.push(`${key}: Table 1.2 gives ${share?.text ?? 'nothing'}, Table 1.1 / Table 10.1 gives ${worked.toFixed(3)}`);
      }
      out.push(plain({ ...base, status: off.length ? 'fail' : 'pass', compared_with: `${SRC}, Table 1.2, the year's row, against Table 1.1 and ${at(gdp)}`, detail: off.length ? `${off.join('; ')}. A share more than ${TOLERANCE.omb_ratio_points} points off its rounding is read against the wrong year or column.` : null }));
    }
  }
  const outlaysBy = (by) => databaseSums(D.outlays, 'outlays', E, by);
  if (runs.has('internal.omb.pbd_functions')) {
    const sums = outlaysBy((c) => functionOf(c.I));
    for (const fy of range(Math.max(HISTORY_FROM, T['3.1'].first, DATABASE.outlays.from))) {
      const codes = [...new Set([...FUNCTIONS.map((f) => f.code), ...sums.keys()])];
      const list = codes.map((code) => ({ name: FUNCTIONS.find((f) => f.code === code) ? `${code} ${FUNCTIONS.find((f) => f.code === code).label}` : `${code} (not a function of Table 3.1)`, own: fn.byCode.has(code) ? c0(columnCell(T['3.1'], fn.byCode.get(code), fy)) : 0n, parts: sums.get(code)?.get(fy) ?? 0n }));
      out.push(together({ fiscal_year: fy, check_id: 'internal.omb.pbd_functions', kind: 'internal', name: 'OMB: the accounts of its Public Budget Database add up to each budget function in Table 3.1', list, tolerance: TOLERANCE.omb_rows, compared_with: `${PBD}, outlays, column "${fy}", by subfunction code, against ${SRC}, Table 3.1`, describe: (p) => `${p.name}: Table 3.1 ${usd(p.own)}, accounts ${usd(p.parts)}` }));
    }
  }
  if (runs.has('internal.omb.pbd_subfunctions')) {
    const s32 = subfunctionRows(T['3.2']);
    const sums = outlaysBy((c) => c.I);
    for (const fy of range(FIRST_TREASURY_YEAR)) {
      const codes = [...new Set([...s32.subfunctions.keys(), ...sums.keys()])].sort();
      const list = codes.map((code) => ({ name: s32.subfunctions.has(code) ? s32.subfunctions.get(code).label : `${code} (no row in Table 3.2)`, own: s32.subfunctions.has(code) ? c0(columnCell(T['3.2'], s32.subfunctions.get(code), fy)) : 0n, parts: sums.get(code)?.get(fy) ?? 0n }));
      out.push(together({ fiscal_year: fy, check_id: 'internal.omb.pbd_subfunctions', kind: 'internal', name: 'OMB: the accounts of its Public Budget Database add up to each subfunction in Table 3.2', list, tolerance: TOLERANCE.omb_rows, compared_with: `${PBD}, outlays, column "${fy}", against ${SRC}, Table 3.2`, describe: (p) => `${p.name}: Table 3.2 ${usd(p.own)}, accounts ${usd(p.parts)}` }));
    }
  }
  if (runs.has('internal.omb.pbd_budget_authority')) {
    const s51 = subfunctionRows(T['5.1']);
    const sums = databaseSums(D.budauth, 'budauth', E, (c) => functionOf(c.I));
    for (const fy of range(Math.max(T['5.1'].first, DATABASE.budauth.from))) {
      const codes = [...new Set([...FUNCTIONS.map((f) => f.code), ...sums.keys()])];
      const list = codes.map((code) => ({ name: s51.functions.has(code) ? `${code} ${FUNCTIONS.find((f) => f.code === code)?.label ?? ''}`.trim() : `${code} (no function in Table 5.1)`, own: s51.functions.has(code) ? c0(columnCell(T['5.1'], s51.functions.get(code), fy)) : 0n, parts: sums.get(code)?.get(fy) ?? 0n }));
      out.push(together({ fiscal_year: fy, check_id: 'internal.omb.pbd_budget_authority', kind: 'internal', name: 'OMB: budget authority in its Public Budget Database adds up to each budget function in Table 5.1', list, tolerance: TOLERANCE.omb_rows, compared_with: `${PBD}, budget authority, column "${fy}", against ${SRC}, Table 5.1`, describe: (p) => `${p.name}: Table 5.1 ${usd(p.own)}, accounts ${usd(p.parts)}` }));
    }
  }

  // ---- OMB against Treasury ----
  const statement = new Map(years.filter((y) => y.complete).map((y) => [y.fiscal_year, y]));
  // The budget entities that do not bank with Treasury, by account (validation/omb-explanations.json): their receipts and
  // outlays, which OMB counts and Treasury's statements do not.
  const entities = omb.entities ?? [];
  const listed = (kind) => new Set(entities.flatMap((e) => (e[kind] ?? []).map((a) => `${e.agency_code}-${a.bureau}-${a.account}`)));
  const entityReceipts = D.receipts ? databaseSums(D.receipts, 'receipts', E, (c) => (listed('receipts').has(ACCOUNT.receipts(c)) ? 'all' : null)).get('all') ?? new Map() : null;
  const entityOutlays = D.outlays ? databaseSums(D.outlays, 'outlays', E, (c) => (listed('outlays').has(ACCOUNT.outlays(c)) ? 'all' : null)).get('all') ?? new Map() : null;
  const ENTITIES = `${entities.length === 1 ? 'the budget entity that does' : `the ${entities.length} budget entities that do`} not bank with Treasury (their accounts in ${PBD}, listed in validation/omb-explanations.json)`;
  const compiled = (fy, check_id, name, ours, cell, compared_with) =>
    result({ fiscal_year: fy, check_id, kind: kindOfCheck(check_id), name, ours, theirs: cell?.cents ?? null, tolerance: TOLERANCE.omb_compilation, compared_with: `${SRC}, ${cell ? at(cell) : 'no such cell'}. ${compared_with}`, detail: cell ? 'OMB and Treasury differ by more than OMB\'s rounding.' : `${SRC} has no amount for this year.` });
  const noStatement = (fy, check_id, name) => skipped({ fiscal_year: fy, check_id, kind: kindOfCheck(check_id), name, tolerance: TOLERANCE.omb_compilation, compared_with: SRC, detail: `No September statement of fiscal year ${fy} is saved, so there is no Treasury figure for the whole year.` });
  for (const fy of range(Math.max(FIRST_TREASURY_YEAR, T['1.1'].first))) {
    const y = statement.get(fy), F = y?.figures;
    const next = statement.get(fy + 1);
    const latest = (id) => F[`${id}_latest`] ?? F[id];
    const asOf = (fig) => `statement of ${fig.date}${fig.id.endsWith('_latest') ? ', as last revised' : ''}`;
    /** A part as Treasury restated it: the next September statement's prior-year column, else the year's own September. */
    const restated = (id) => {
      const later = next?.figures[id];
      return later && later.cents.prior !== null ? { cents: later.cents.prior, from: `Treasury's statement of ${next.record_date}, prior-year column` } : { cents: F[id].cents.value, from: `Treasury's statement of ${y.record_date}` };
    };
    const eR = entityReceipts?.get(fy) ?? 0n, eO = entityOutlays?.get(fy) ?? 0n;
    const plus = (cents, what) => (cents ? ` plus ${usd(cents)} ${what} by ${ENTITIES}` : ` (${ENTITIES} ${what} nothing this year)`);
    const [r11, o11, b11] = ['receipts', 'outlays', 'balance'].map((k) => rowCell(T['1.1'], fy, k));
    if (runs.has('compilation.omb.receipts')) {
      const name = 'OMB and Treasury give the same total receipts';
      if (!y) out.push(noStatement(fy, 'compilation.omb.receipts', name));
      else { const f = latest('receipts.total'); out.push(compiled(fy, 'compilation.omb.receipts', name, f.cents.value + eR, r11, `Ours: Treasury's receipts (${asOf(f)}), ${usd(f.cents.value)},${plus(eR, 'received')}.`)); }
    }
    if (runs.has('compilation.omb.outlays')) {
      const name = 'OMB and Treasury give the same total outlays';
      if (!y) out.push(noStatement(fy, 'compilation.omb.outlays', name));
      else { const f = latest('outlays.total'); out.push(compiled(fy, 'compilation.omb.outlays', name, f.cents.value + eO, o11, `Ours: Treasury's outlays (${asOf(f)}), ${usd(f.cents.value)},${plus(eO, 'paid out')}.`)); }
    }
    if (runs.has('compilation.omb.balance')) {
      const name = 'OMB and Treasury give the same surplus or deficit';
      if (!y) out.push(noStatement(fy, 'compilation.omb.balance', name));
      else { const f = latest('balance'); out.push(compiled(fy, 'compilation.omb.balance', name, f.cents.value + eR - eO, b11, `Ours: Treasury's surplus or deficit (${asOf(f)}), ${usd(f.cents.value)}, plus the receipts (${usd(eR)}) and minus the outlays (${usd(eO)}) of ${ENTITIES}.`)); }
    }
    for (const r of RECEIPTS) {
      const id = `compilation.omb.${r.id}`;
      if (!runs.has(id)) continue;
      const name = `OMB and Treasury give the same amount for ${r.id.slice('receipts.'.length).replace(/_/g, ' ')}`;
      if (!y || !F[r.id]) { out.push(y ? skipped({ fiscal_year: fy, check_id: id, kind: 'compilation', name, tolerance: TOLERANCE.omb_compilation, compared_with: SRC, detail: `Treasury's statement of ${y.record_date} has no line OpenGov names ${r.id}.` }) : noStatement(fy, id, name)); continue; }
      const t = restated(r.id), misc = r.id === 'receipts.miscellaneous_receipts';
      out.push(compiled(fy, id, name, t.cents + (misc ? eR : 0n), rowCell(T[r.table], fy, r.column), `Ours: ${t.from}, ${usd(t.cents)}${misc ? `,${plus(eR, 'received')}` : ''}.`));
    }
    for (const f of FUNCTIONS.filter((f) => f.id)) {
      const id = `compilation.omb.${f.id}`;
      if (!runs.has(id)) continue;
      const name = `OMB and Treasury give the same outlays for ${f.label}`;
      if (!y || !F[f.id]) { out.push(y ? skipped({ fiscal_year: fy, check_id: id, kind: 'compilation', name, tolerance: TOLERANCE.omb_compilation, compared_with: SRC, detail: `Treasury's statement of ${y.record_date} has no line OpenGov names ${f.id}.` }) : noStatement(fy, id, name)); continue; }
      const t = restated(f.id);
      out.push(compiled(fy, id, name, t.cents, columnCell(T['3.1'], fn.byCode.get(f.code), fy), `Ours: ${t.from}, ${usd(t.cents)}.`));
    }
    if (runs.has('compilation.omb.debt_public')) {
      const id = 'compilation.omb.debt_public', name = 'OMB and Treasury give the same debt held by the public, as the budget measures it, at the end of the year';
      const fig = F?.['debt.public_budget'];
      if (!y) out.push(noStatement(fy, id, name));
      else if (!fig) out.push(skipped({ fiscal_year: fy, check_id: id, kind: 'compilation', name, tolerance: TOLERANCE.omb_compilation, compared_with: SRC, detail: `Table 6 of the statement of ${y.record_date} was not downloaded.` }));
      else out.push(compiled(fy, id, name, fig.cents.value, rowCell(T['7.1'], fy, 'public'), `Ours: Treasury's Monthly Treasury Statement of ${fig.date}, Table 6, line 16 (borrowing from the public), closing balance.`));
    }
  }
  if (runs.has('compilation.omb.fed_holdings')) {
    const quarters = ofs2 ? ownershipQuarters(ofs2) : [];
    const id = 'compilation.omb.fed_holdings', name = 'OMB and Treasury give the same Treasury debt held by the Federal Reserve at the end of the year';
    for (const fy of range(Math.max(2010, T['7.1'].first))) {
      const cell = rowCell(T['7.1'], fy, 'fed');
      const base = { fiscal_year: fy, check_id: id, kind: 'compilation', name, tolerance: TOLERANCE.omb_fed_holdings };
      const end = `${fy}-09-30`, q = quarters.find((x) => x.end_of_month === end), day = pennyFyEnd ? yearEndRow(pennyFyEnd, end) : null;
      const both = q ? holding(q, 'fed_and_accounts') : null, intra = day ? toCents(day.intragov_hold_amt) : null;
      if (!ofs2 || !q || both === null) out.push(skipped({ ...base, compared_with: `${SRC}, ${cell ? at(cell) : 'Table 7.1'}`, detail: !ofs2 ? 'Table OFS-2 of the Treasury Bulletin was not downloaded.' : `Table OFS-2 has no "Federal Reserve and Government Accounts" for the quarter ending ${end}.` }));
      else if (intra === null) out.push(skipped({ ...base, compared_with: `${SRC}, ${cell ? at(cell) : 'Table 7.1'}`, detail: pennyFyEnd ? `Debt to the Penny has no entry for ${end} or the Friday before it in the saved file.` : 'Debt to the Penny for the year-end days was not downloaded.' }));
      else out.push(result({ ...base, ours: both - intra, theirs: cell?.cents ?? null, compared_with: `${SRC}, ${cell ? at(cell) : 'Table 7.1'}. Ours, calculated by OpenGov: Table OFS-2's "Federal Reserve and Government Accounts" for the quarter ending ${end} (${usd(both)}, published to $0.1 billion) minus Debt to the Penny's intragovernmental holdings on ${day.record_date} (${usd(intra)})`, detail: cell ? 'OMB and Treasury differ by more than OFS-2\'s rounding.' : `${SRC} has no amount for this year.` }));
    }
  }
  if (runs.has('external.gdp_omb')) {
    for (const fy of range(Math.max(1948, T['10.1'].first))) {
      const cell = rowCell(T['10.1'], fy, 'gdp'), ours = omb.gdp?.get(fy) ?? null;
      const base = { fiscal_year: fy, check_id: 'external.gdp_omb', kind: 'external', name: 'BEA\'s GDP for the fiscal year is the same as OMB\'s (Table 10.1)', tolerance: TOLERANCE.gdp_omb };
      if (ours === null) { out.push(skipped({ ...base, compared_with: `${SRC}, ${cell ? at(cell) : 'Table 10.1'}`, detail: 'OpenGov has no GDP from BEA for every quarter of this fiscal year.' })); continue; }
      const r = result({ ...base, ours, theirs: cell?.cents ?? null, compared_with: `${SRC}, ${cell ? at(cell) : 'Table 10.1'}. Ours: the mean of the fiscal year's four quarters in BEA's newest release (perspective.json)`, onMismatch: 'revised', detail: `${SRC} has no GDP for this year.` });
      if (r.status === 'revised') {
        const pct = (Number(r.cents.diff) / Number(r.cents.theirs)) * 100;
        r.detail = `BEA's newest release gives this fiscal year's GDP as ${usd(ours)}; OMB's Table 10.1 gives ${usd(r.cents.theirs)} (made before BEA's later revisions): a difference of ${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%.`;
        if (Math.abs(pct) > TOLERANCE.gdp_omb_revision_share * 100) {
          r.status = 'fail';
          r.detail += ` That is more than ${TOLERANCE.gdp_omb_revision_share * 100}%, more than BEA revises a year, so one of the two is misread.`;
        }
      }
      out.push(r);
    }
  }
  return out;
}

/** The three totals of CBO's first year checked against Treasury's: OpenGov's key, CBO's variable, Treasury's figure, in words. */
const CBO_TOTALS = [
  ['receipts', 'proj_rev_total', 'receipts.total', 'total receipts', 'receipts'],
  ['outlays', 'proj_outlays_total', 'outlays.total', 'total outlays', 'outlays'],
  ['balance', 'proj_deficit_total', 'balance', 'surplus or deficit', 'surplus or deficit'],
];

/**
 * CBO's baseline (kind `compilation`): the first year of each pinned vintage is an actual year, CBO's figure for the year
 * just ended, and is held to Treasury's total as last revised (else the September statement's) within $1 million, CBO's
 * rounding. compilation.cbo.<vintage>.receipts, .outlays and .balance, one result each, for the vintage's first year. CBO
 * builds its actual year from the same agency reports, through OMB or Treasury: agreement shows it read the year as Treasury
 * did, not that the books are right. A vintage made before Treasury revised a year differs by that revision, and is recorded
 * in known-discrepancies.json. What a projection said about a later year is not checked: forecast against outcome is
 * published (projections.json, track_record), never passed or failed.
 * A vintage not saved at the pinned commit has its three checks recorded once, as not run, with no fiscal year.
 * @param cbo  { commit, vintages: [{ vintage, raw_path, file, other_commit }] } for each of CBO_VINTAGES: `file` the saved
 *             file at the pinned commit or null; `other_commit` the commit a saved file was read at, when it is not the pinned one
 */
export function cboChecks({ years, cbo }) {
  const out = [];
  const statement = new Map(years.filter((y) => y.complete).map((y) => [y.fiscal_year, y]));
  const usd = (cents) => `${cents < 0n ? '-' : ''}$${money(abs(cents))}`;
  for (const { vintage, raw_path, file, other_commit } of cbo.vintages) {
    const label = vintageLabel(vintage);
    const SRC = `CBO, 10-Year Budget Projections, baseline of ${label} (US-CBO/cbo-data at commit ${cbo.commit.slice(0, 7)}, saved as ${raw_path})`;
    const name = (what) => `CBO's baseline of ${label} gives the same ${what} for its first year, an actual year, as Treasury`;
    if (!file) {
      const why = other_commit ? `the saved file, ${raw_path}, was downloaded at commit ${String(other_commit).slice(0, 7)}, not the commit OpenGov reads (CBO_COMMIT, ${cbo.commit.slice(0, 7)}); the next update downloads it at that commit` : `${raw_path} is not saved`;
      for (const [key, , , what] of CBO_TOTALS) out.push(plain({ fiscal_year: null, check_id: `compilation.cbo.${vintage}.${key}`, kind: 'compilation', name: name(what), status: 'skipped', compared_with: SRC, tolerance: TOLERANCE.cbo_actual, detail: `Not run: ${why}.` }));
      continue;
    }
    const read = readVintage(file.rows, vintage), fy = read.first_year, y = statement.get(fy);
    for (const [key, variable, id, what, words] of CBO_TOTALS) {
      const check_id = `compilation.cbo.${vintage}.${key}`;
      const text = read.values.get(variable).get(fy), theirs = billionsToCents(text);
      const compared_with = `${SRC}: ${variable}, FY${fy}, ${text} billion dollars, published to $0.001 billion`;
      if (!y) { out.push(skipped({ fiscal_year: fy, check_id, kind: 'compilation', name: name(what), tolerance: TOLERANCE.cbo_actual, compared_with, detail: `No September statement of fiscal year ${fy} is saved, so there is no Treasury figure for the whole year.` })); continue; }
      const f = y.figures[`${id}_latest`] ?? y.figures[id];
      out.push(result({ fiscal_year: fy, check_id, kind: 'compilation', name: name(what), ours: f.cents.value, theirs, tolerance: TOLERANCE.cbo_actual, compared_with: `${compared_with}. Ours: Treasury's ${words} (statement of ${f.date}${f.id.endsWith('_latest') ? ', as last revised' : ''}), ${usd(f.cents.value)}.`, detail: 'CBO and Treasury differ by more than CBO\'s rounding.' }));
    }
  }
  return out;
}

/** The fewest counties a year's file can hold and still be whole: the saved files hold 3,231 to 3,233. */
export const COUNTIES_AT_LEAST = 3000;

/** What a year's state totals lack: the codes of the 50 states and DC that are not in it. */
export const missingStates = (codes) => STATES.filter((s) => !codes.includes(s));

/** What a year's state-detail rows lack for the given states, as a list of plain statements. Empty when the file is whole. */
export function stateDetailGaps(rows, states = STATES) {
  const have = (level, key) => new Set(rows.filter((r) => r.level === level).map(key));
  const gaps = [];
  const counties = rows.filter((r) => r.level === 'county');
  if (counties.length < COUNTIES_AT_LEAST) gaps.push(`only ${counties.length} counties (at least ${COUNTIES_AT_LEAST} expected)`);
  const prefixes = new Set(counties.map((r) => String(r.fips).slice(0, 2)));
  for (const [level, what, key] of [['contracts_total', 'contracts total', (r) => r.state], ['program', 'programs', (r) => r.state], ['contract_agency', 'contract agencies', (r) => r.state], ['contract_recipient', 'contract recipients', (r) => r.state]]) {
    const present = have(level, key);
    const lacking = states.filter((s) => !present.has(s));
    if (lacking.length) gaps.push(`no ${what} for ${lacking.join(', ')}`);
  }
  const noCounties = states.filter((s) => !prefixes.has(STATE_FIPS[s]));
  if (noCounties.length) gaps.push(`no counties for ${noCounties.join(', ')}`);
  return gaps;
}

/** The purposes in a year's Spending Explorer rows that have an amount but no program beneath them. */
export function purposesWithoutPrograms(rows) {
  const withPrograms = new Set(rows.filter((r) => r.level === 'federal_account').map((r) => r.budget_function));
  return rows.filter((r) => r.level === 'budget_function' && r.id && r.amount !== 0 && !withPrograms.has(r.id)).map((r) => r.name);
}

/**
 * How a fresh answer differs from the rows saved earlier, matched by `key`: rows that are only in one of
 * the two, and rows whose contents are not the same. Empty when the source still says what was saved.
 * The order of the rows does not count. Returns [{ key, saved, now }], with null for a row that is not there.
 */
export function rowDifferences(saved, fresh, key) {
  const before = new Map(saved.map((r) => [key(r), r])), after = new Map(fresh.map((r) => [key(r), r]));
  const out = [];
  for (const [k, r] of before) {
    const now = after.get(k) ?? null;
    if (!now || JSON.stringify(r) !== JSON.stringify(now)) out.push({ key: k, saved: r, now });
  }
  for (const [k, now] of after) if (!before.has(k)) out.push({ key: k, saved: null, now });
  return out;
}

/**
 * What makes a row of each saved list the same entry from one download to the next. A published list
 * does not lose such an entry: a statement keeps its lines, the debt its year-ends, a year of awards
 * its states, territories, and counties. So an answer without one that the saved copy has is taken for
 * a cut-off answer, and is refused (see `save` in fetch.mjs, and the comparisons in explorer.mjs and
 * state-detail.mjs). Nothing the sources send tells a cut-off list apart from one an entry has really
 * left, so both are refused and reported, and a person decides.
 * A row with no lasting identity gives null. The programs and kinds of spending in the Spending
 * Explorer are held to the totals USAspending publishes above them instead (see explorer.mjs), and a
 * recipient list is only the largest few of a list whose members change.
 * Rows that share a key are told apart by their order (see lostEntries), so a ranked list, such as a
 * state's largest programs, has lost entries when it comes back shorter.
 */
const line = (r) => `line ${r.src_line_nbr}`;
/** A name or a heading without a footnote mark stuck to its end ("Franklin D. Roosevelt4", "2nd session (1/3/2026---) 3"). */
const unmarked = (s) => String(s ?? '').replace(/\s*\d{1,3}$/, '').replace(/(\))\s*\d{1,3}$/, '$1').trim();
const STATE_LISTS = { program: 'programs', contract_agency: 'contract agencies', contract_recipient: 'contract recipients' };
export const ENTRY = {
  mts_table_9: line,
  mts_table_5: line,
  mts_table_1: line,
  mts_table_6: line,
  mts_table_6d: line,
  mts_table_8: line,
  interest_expense: line,
  // A month's rate for a type of security. A table saved whole keeps every month and type it had.
  avg_interest_rates: (r) => `${r.record_date} ${r.security_type_desc} ${r.security_desc}`,
  // An owner's holdings at the end of a quarter, whichever issue of the Bulletin it is filed under (see fetch.mjs).
  ofs2_ownership: (r) => `${r.end_of_month} ${r.securities_owner}`,
  debt_outstanding: (r) => r.record_date,
  debt_to_penny_fy_end: (r) => r.record_date,
  // A quarter of a series in BEA's file, a month of BLS's, a place's 1 July in a Census file. A new release, decade
  // file or vintage is held to the newest one saved before it (see fetch.mjs), so a quarter or a year it lacks is lost.
  bea_nipa: (r) => `${r.series} ${r.period}`,
  bea_series: (r) => `${r.series} ${r.period}`,
  bls_cpi: (r) => `${r.year}-${r.period}`,
  bls_series: (r) => `${r.series} ${r.year}-${r.period}`,
  census_population: (r) => `${r.place} ${r.year}`,
  // A day's yield at one maturity, in a calendar year's file of one of Treasury's yield curves. A day printed with no value
  // is an entry too, so a day that is gone is lost whether or not it had one.
  ust_yields: (r) => `${r.date} ${r.tenor}`,
  ust_real_yields: (r) => `${r.date} ${r.tenor}`,
  // A month of one of BEA's monthly chart series; a day of a series in a Federal Reserve Board release (a day it marks ND is an entry
  // too); a line of one business day of Table I of the Daily Treasury Statement.
  bea_series_monthly: (r) => `${r.series} ${r.period}`,
  fed_ddp: (r) => `${r.series} ${r.date}`,
  dts_cash: (r) => `${r.record_date} ${r.account_type}`,
  // A month or quarter of a series in one of the Census Bureau's data sets (a period it marks NA is an entry too); a year of Table
  // H-5's All Races block (a year it gives twice, estimated two ways, is two entries: lostEntries numbers the second); a month of
  // FHFA's index.
  census_indicators: (r) => `${r.series} ${r.period}`,
  census_income: (r) => r.year,
  fhfa_hpi: (r) => `${r.yr}-${r.period}`,
  // A row of one of OMB's tables, by its label in column A (a year, or a function); a row of its database, by the account,
  // subfunction and categories it is for, read by the layout of each of its three files (see DATABASE in omb.mjs).
  omb_historical_tables: (r) => `row "${r.cells?.A ?? ''}"`,
  omb_budget_database: (r) => {
    const c = r.cells ?? {};
    if (r.line === 1) return 'header row';
    if (/^(On|Off)-budget$/i.test(c.L ?? '')) return `budget authority ${c.A}-${c.C}-${c.E} ${c.I} ${c.K} ${c.L}`;
    if (/grant$/i.test(c.L ?? '')) return `outlays ${c.A}-${c.C}-${c.E} ${c.I} ${c.K} ${c.L} ${c.M}`;
    return `receipts ${c.A}-${c.C} ${c.E}-${c.G}-${c.I} ${c.M}`;
  },
  // A year of one of CBO's variables. A vintage saved at one commit and downloaded at another (a person moved CBO_COMMIT)
  // is held to the saved copy, so a year or a variable it has lost is refused.
  cbo_baseline: (r) => `${r.date} ${r.variable}`,
  // Who held office (terms.mjs): a page's row, by what stays when the page fills in an end ("present" becoming a day, a session's
  // end): a presidency's number and the vice president of the row; a Congress (the House's header rows are not entries); a Senate
  // interval's Congress, session and first day, and the row's day; a vice president and the presidency served; a row of NARA's
  // summary of an election, by its heading; a president and the first day of a row of GPO's list.
  // (A name or day can gain a footnote mark, stuck to it, when a page adds a footnote; the mark is not part of the entry.)
  house_presidents: (r) => `${unmarked(r.cells[1])} with ${unmarked(r.cells[2])}`,
  house_party_divisions: (r) => /^\d+(?:st|nd|rd|th)\b/.exec(r.cells[0])?.[0] ?? null,
  senate_party_division: (r) => `${/^\d+(?:st|nd|rd|th)/.exec(r.cells[0])?.[0]} ${unmarked(r.cells[1]).replace(/\s*\(\s*([\d/]+)[^)]*\)$/, ' from $1')} ${/^[\d/]*/.exec(r.cells[4])[0] || 'first row'}`,
  senate_vice_presidents: (r) => `${unmarked(r.cells[0])} with ${unmarked(r.cells[2])}`,
  nara_electoral: (r) => r.cells[0],
  gpo_cdir_presidents: (r) => `${r.cells[0]} ${r.cells[2].slice(0, 13)}`,
  usaspending_states: (r) => r.shape_code,
  usaspending_state_detail: (r) => (r.level === 'county' ? `county ${r.fips}` : r.level === 'contracts_total' ? `contracts in ${r.state}` : `${STATE_LISTS[r.level] ?? r.level} for ${r.state}`),
  usaspending_explorer: (r) => (r.level === 'budget_function' ? `purpose ${r.id ?? r.name}` : null),
  census_state_finances: (r) => `row "${r.name}"`,
  // A bill or resolution of GovInfo's Bill Status, by its file's name, in the saved file of its kind (billstatus.mjs). A listing that
  // no longer names a bill saved here is refused: GovInfo lists every bill of a Congress, so a bill gone is taken for a cut-off listing.
  govinfo_billstatus: (r) => r.name,
};

/**
 * The entries of a saved list that a fresh answer no longer has, as their keys. Empty when none is lost.
 * `key` names a row's entry (see ENTRY). Rows with the same key are numbered in the order they come,
 * so the second "Total expenditure" of a table, or a state's 37th program, is an entry of its own.
 */
export function lostEntries(saved, fresh, key) {
  const keys = (rows) => {
    const seen = new Map();
    return rows.map(key).filter((k) => k !== null && k !== undefined).map((k) => {
      const n = (seen.get(k) ?? 0) + 1;
      seen.set(k, n);
      return n > 1 ? `${k}, number ${n}` : k;
    });
  };
  const have = new Set(keys(fresh));
  return keys(saved).filter((k) => !have.has(k));
}

/** A few of a list of names, for a message. */
export const some = (list, n = 6) => `${list.slice(0, n).join(', ')}${list.length > n ? ', ...' : ''}`;

/** One sentence about a list from rowDifferences: how many rows differ, and the one whose amount moved most. */
export function describeDifferences(differences, total, what) {
  const moved = (d) => Math.abs((d.now?.amount ?? 0) - (d.saved?.amount ?? 0));
  const d = [...differences].sort((a, b) => moved(b) - moved(a))[0];
  const amount = (r) => (r ? String(r.amount) : 'not there');
  return `${differences.length} of ${total} ${what} differ from the saved copy; the largest change is ${(d.saved ?? d.now).name} (${d.key}): ${amount(d.saved)} when saved, ${amount(d.now)} now`;
}

/** The first fiscal year USAspending's Spending Explorer has. */
export const EXPLORER_FROM = 2017;

/**
 * Per statement year: does each saved USAspending file hold everything the site shows from it?
 * A short answer from USAspending (three states where there should be 51, a purpose with no programs)
 * is a failure here, not a smaller page on the site. A year with no file is recorded as skipped.
 */
function completeness(years, { states = [], detail = [], stateDetail = [] }) {
  const out = [];
  const row = (fiscal_year, id, name, file, gaps, none) =>
    out.push(
      withCents(
        { fiscal_year, check_id: `completeness.${id}`, kind: 'completeness', name, ours: null, theirs: null, diff: null, tolerance: null, status: !file ? 'skipped' : gaps.length ? 'fail' : 'pass', compared_with: file?.raw_path ?? 'No saved file', detail: !file ? none : gaps.length ? `Incomplete: ${gaps.join('; ')}.` : null },
        { ours: null, theirs: null, diff: null },
      ),
    );
  for (const y of [...years].sort((a, b) => a.fiscal_year - b.fiscal_year)) {
    const fy = y.fiscal_year;
    const s = states.find((x) => x.fiscal_year === fy);
    const lacking = s ? missingStates(s.states.map((r) => r.code)) : [];
    row(fy, 'states', 'Federal awards by state: all 50 states and the District of Columbia are there', s, lacking.length ? [`${lacking.length} of ${STATES.length} missing (${lacking.join(', ')})`] : [], 'No state totals are saved for this fiscal year.');
    const sd = stateDetail.find((x) => x.fiscal_year === fy);
    row(fy, 'state_detail', 'Awards within each state: every state has its counties, contracts total, programs, contract agencies, and contract recipients', sd, sd ? stateDetailGaps(sd.rows) : [], 'No awards within each state are saved for this fiscal year.');
    const d = detail.find((x) => x.fiscal_year === fy);
    const bare = d ? purposesWithoutPrograms(d.rows) : [];
    row(fy, 'detail', 'Programs beneath each purpose: every purpose with an amount has its programs', d, bare.length ? [`no programs for ${bare.join(', ')}`] : [], fy < EXPLORER_FROM ? `USAspending's Spending Explorer starts with fiscal year ${EXPLORER_FROM}.` : 'No Spending Explorer detail is saved for this fiscal year.');
  }
  return out;
}

/** The newest statement, after `date`, that still reports fiscal year `fy`. Returns { date, totals } or null. */
export function latestRestatement(table1, fy, date) {
  const later = [...table1.keys()].filter((d) => d > date).sort().reverse();
  for (const d of later) {
    const totals = parseTable1(table1.get(d)).get(fy);
    if (totals) return { date: d, totals };
  }
  return null;
}

export function summarize(results) {
  const counts = { pass: 0, fail: 0, revised: 0, known: 0, skipped: 0 };
  for (const r of results) counts[r.status]++;
  return counts;
}

/** The checks that were not run, grouped by reason: [{ count, kind, detail }], most numerous first. */
export function skippedReasons(results) {
  const groups = new Map();
  for (const r of results.filter((r) => r.status === 'skipped')) {
    const key = `${r.kind}|${r.detail}`;
    groups.set(key, { count: (groups.get(key)?.count ?? 0) + 1, kind: r.kind, detail: r.detail });
  }
  return [...groups.values()].sort((a, b) => b.count - a.count);
}
