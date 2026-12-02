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

import { STATES, STATE_FIPS, toCents, toDollars, unitsToCents, centsText, withCents } from './sources.mjs';

// Each tolerance is the smallest the saved data allows. The largest real difference seen under each one
// is given as it stood in December 2026 (13 statements; year-end debt for fiscal years 1789 to 2026).
// Never widen one to make a failure go away: record the discrepancy in known-discrepancies.json instead.
export const TOLERANCE = {
  // Dollars. Treasury's own numbers against each other (the parts of a statement against its totals,
  // two tables of one statement, two Treasury datasets) must agree to the cent. Every one of these
  // checks differs by 0 cents, except the $18.00 between two Treasury datasets for fiscal year 1999,
  // which is recorded in known-discrepancies.json.
  exact: 0,
  // FRED republishes the three annual totals in millions of dollars to ten decimal places, which round
  // back to Treasury's cents. All 36 comparisons (fiscal years 2015 to 2026) differ by 0 cents.
  fred_totals: 0,
  // FRED publishes the debt in whole millions of dollars, so its figure can be one unit of its last
  // digit away from Treasury's. Of the 49 year-ends compared (fiscal years 1977 to 2025), 42 are within
  // that: three differ by exactly $1,000,000.00 (1982, 1983, 1984), and the next largest gap is
  // $899,377.98 (2025). The other seven, $1,003,511.75 (2009) to $154,712,041.16 (1988), are more than
  // FRED's rounding explains and are recorded one by one in known-discrepancies.json.
  // (Before this it was 0.05% of the debt: $1.3 billion in 1988, about $20 billion in 2026.)
  fred_debt: 1_000_000,
  // A later statement may revise a finished year. The largest revision is $16,655,908,669.23, which is
  // 0.25% of fiscal year 2024's spending. A change larger than this share of the year's total spending
  // is not taken for a revision: it fails until a person has looked.
  revision_share: 0.01,
};

/** Debt to the Penny has a figure for every business day from this date on. */
const PENNY_START = '1993-04-01';
/**
 * FRED's debt series (GFDEBTN) is quarterly, and the quarter ending in September is the fiscal year-end
 * from 1977 on. Its second-quarter figures were also set against the June year-ends before that: 1975
 * and 1976 are $1,000,000 apart, but 1966 to 1974 are $0.8 to $3.8 billion apart, the same $825 million
 * in each of 1969 to 1974, so the series is not the same measure there and is not used as a check.
 */
const FRED_DEBT_FROM = 1977;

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

/**
 * @param years       built fiscal years (from transform.buildYear), any order
 * @param table1      Map(record_date -> rows of MTS Table 1)
 * @param debt        [{ fiscal_year, record_date, amount }] year-end debt figures in use; `amount` is the published text
 * @param pennyFyEnd  rows of Debt to the Penny on fiscal year-end days, or null when that file was not downloaded
 * @param fred        { FYFR: rows, FYONET: rows, FYFSD: rows, GFDEBTN: rows }, each row { observation_date, value }; a missing series is skipped
 * @param known       the entries of validation/known-discrepancies.json
 * @param awards      { states, detail, stateDetail } as built from the saved USAspending files, to check that
 *                    each file has everything the site shows from it; left out, those checks are not made
 */
export function validate({ years, table1 = new Map(), debt = [], pennyFyEnd = null, fred = {}, known = [], awards = null }) {
  const out = [];
  const t1 = new Map([...table1].map(([date, rows]) => [date, parseTable1(rows)]));
  const statementDates = [...t1.keys()].sort();
  const byDate = new Map(years.map((y) => [y.record_date, y]));
  const fredAt = (series, date) => {
    const rows = fred[series];
    if (!rows) return undefined;
    const row = rows.find((r) => r.observation_date === date);
    // FRED publishes millions of dollars, with more digits than a cent. They are rounded to the cent on their digits.
    return row && row.value !== '' && row.value !== '.' ? unitsToCents(row.value, 6) : null;
  };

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

    // 5. Another publisher (the St. Louis Fed) reports the same annual totals.
    for (const [series, id, what] of [['FYFR', 'receipts.total', 'total money in'], ['FYONET', 'outlays.total', 'total money out'], ['FYFSD', 'balance', 'surplus or deficit']]) {
      const theirs = fredAt(series, `${fy}-09-30`);
      out.push(
        result({
          fiscal_year: fy,
          check_id: `external.fred_${series}`,
          kind: 'external',
          name: `FRED reports the same ${what}`,
          ours: F[id].cents.value,
          theirs: theirs ?? null,
          tolerance: TOLERANCE.fred_totals,
          compared_with: `FRED series ${series}, observation ${fy}-09-30`,
          detail: theirs === undefined ? 'FRED could not be downloaded.' : theirs === null ? 'FRED has not published this year yet.' : 'Differs from FRED\'s figure, rounded to the cent.',
        }),
      );
    }
  }

  // 6. Year-end debt: a second Treasury dataset, and FRED. Every year-end gets both rows, run or skipped.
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

    // FRED labels the quarter ending September 30 as July 1.
    const other = { fiscal_year: d.fiscal_year, check_id: 'external.fred_GFDEBTN', kind: 'external', name: 'FRED reports the same year-end debt', ours, tolerance: TOLERANCE.fred_debt };
    const quarter = `FRED series GFDEBTN, observation ${d.fiscal_year}-07-01 (quarter ending September 30)`;
    const theirs = d.fiscal_year >= FRED_DEBT_FROM ? fredAt('GFDEBTN', `${d.fiscal_year}-07-01`) : undefined;
    if (d.fiscal_year < FRED_DEBT_FROM) {
      out.push(skipped({ ...other, compared_with: 'FRED series GFDEBTN', detail: `FRED's debt series is compared for fiscal years that end in September, ${FRED_DEBT_FROM} on. It has no figures before 1966, and for 1966 to 1974 it is not the same measure as Treasury's June year-end debt.` }));
    } else if (theirs === undefined || theirs === null) {
      out.push(skipped({ ...other, compared_with: quarter, detail: theirs === undefined ? 'FRED could not be downloaded.' : 'FRED has not published this quarter yet.' }));
    } else {
      out.push(result({ ...other, theirs, compared_with: quarter, detail: `Differs from FRED by more than $${TOLERANCE.fred_debt.toLocaleString('en-US')}, the unit FRED publishes the debt in.` }));
    }
  }

  // 7. Each saved USAspending file has everything the site shows from it.
  if (awards) out.push(...completeness(years, awards));

  // A mismatch a person has explained stays `known` only while both numbers are the ones they looked at.
  for (const k of known) {
    if (typeof k.ours !== 'string' || typeof k.theirs !== 'string') throw new Error(`validation/known-discrepancies.json: the entry for fiscal year ${k.fiscal_year}, ${k.check_id} must give both amounts as text, "ours" and "theirs", so that a change in either one reopens it.`);
  }
  for (const r of out) {
    if (r.status !== 'fail') continue;
    const k = known.find((k) => k.fiscal_year === r.fiscal_year && k.check_id === r.check_id);
    if (!k) continue;
    if (toCents(k.ours) === r.cents.ours && toCents(k.theirs) === r.cents.theirs) {
      r.status = 'known';
      r.detail = k.explanation;
    } else {
      r.detail = `${r.detail ?? ''} A discrepancy was recorded for this check in known-discrepancies.json when the two amounts were ${k.ours} and ${k.theirs}. At least one has changed since, so it needs looking at again.`.trim();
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
const STATE_LISTS = { program: 'programs', contract_agency: 'contract agencies', contract_recipient: 'contract recipients' };
export const ENTRY = {
  mts_table_9: line,
  mts_table_5: line,
  mts_table_1: line,
  debt_outstanding: (r) => r.record_date,
  debt_to_penny_fy_end: (r) => r.record_date,
  fred_FYFR: (r) => r.observation_date,
  fred_FYONET: (r) => r.observation_date,
  fred_FYFSD: (r) => r.observation_date,
  fred_GFDEBTN: (r) => r.observation_date,
  usaspending_states: (r) => r.shape_code,
  usaspending_state_detail: (r) => (r.level === 'county' ? `county ${r.fips}` : r.level === 'contracts_total' ? `contracts in ${r.state}` : `${STATE_LISTS[r.level] ?? r.level} for ${r.state}`),
  usaspending_explorer: (r) => (r.level === 'budget_function' ? `purpose ${r.id ?? r.name}` : null),
  census_state_finances: (r) => `row "${r.name}"`,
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
