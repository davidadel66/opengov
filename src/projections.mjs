// CBO's ten-year baseline, read from the saved files of the pinned vintages, for projections.json. Pure: saved rows in,
// data out. No network, no files.
//
// The Congressional Budget Office publishes its baseline as tidy CSV files in its open data repository (US-CBO/cbo-data on
// GitHub), one per vintage: the month the baseline was published (2026-02). Each row is a fiscal year ("FY2026"), one of
// CBO's variables and its value: billions of dollars to three decimals, or for a variable ending _gdp_share, a percentage of
// GDP. The first year of a vintage is an actual year, CBO's figure for the year just ended; every year after it is a
// projection, which assumes the laws in place when it was made do not change. A projection is never money spent: nothing
// here becomes a figure, a total, a flow or a year of history.json. It goes to projections.json and the database's
// `projections` table only, and its first, actual year only to the checks against Treasury (cboChecks in validate.mjs).
//
// A value is kept as CBO wrote it (`text`). CBO's CSV writes some amounts with the floating-point digits of a sum
// ("-1832.3809999999994" for -1,832.381): the dollars given beside the text are its digits rounded to the cent.

import { unitsToCents, toDollars } from './sources.mjs';

/** The five series OpenGov reads, by its own key, and CBO's variable for each (billions of dollars). */
export const SERIES = [
  ['receipts', 'proj_rev_total'],
  ['outlays', 'proj_outlays_total'],
  // A deficit is negative, as everywhere in OpenGov, and as CBO publishes it.
  ['balance', 'proj_deficit_total'],
  ['net_interest', 'proj_outlays_net_interest'],
  // Debt held by the public as the budget measures it: Treasury's Table 6, line 16 (debt.public_budget), not its face value.
  ['debt_public', 'proj_debt_held_by_public'],
];
/** CBO's variable for the same series as a percentage of GDP: the same name and this. CBO publishes some only for a year or two. */
export const SHARE = '_gdp_share';

/** Treasury's figure each series is set beside in a finished year, the figure as last revised first where there is one. */
export const ACTUAL = {
  receipts: ['receipts.total_latest', 'receipts.total'],
  outlays: ['outlays.total_latest', 'outlays.total'],
  balance: ['balance_latest', 'balance'],
  net_interest: ['function.net_interest'],
  debt_public: ['debt.public_budget'],
};
/** The series "how past projections compared" sets against what Treasury later reported. */
export const TRACKED = ['balance', 'debt_public', 'net_interest'];
/** The fewest projected years a vintage of a ten-year baseline has for each series OpenGov reads. */
export const PROJECTED_YEARS = 10;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** '2026-02' -> 'February 2026': the month CBO published the baseline. */
export function vintageLabel(vintage) {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(vintage);
  if (!m) throw new Error(`"${vintage}" is not a vintage of CBO's baseline, written YYYY-MM`);
  return `${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

/** A value in billions of dollars, as CBO wrote it, in whole cents (BigInt), rounded on its digits. */
export const billionsToCents = (text) => unitsToCents(text, 9);

/**
 * The rows of one vintage, read and held to what OpenGov needs of them. Returns { first_year, last_year, values:
 * Map(variable -> Map(fiscal year -> text)) }. Throws, naming what is wrong, unless every row is a fiscal year, a variable
 * and a number, no year of a variable is given twice, and each of the five series has the first year (the actual year) and
 * every year after it to the file's last, at least PROJECTED_YEARS of them.
 * @param rows  [{ date, variable, value }] as published
 */
export function readVintage(rows, vintage) {
  const where = `CBO's baseline of ${vintage}`;
  if (!rows?.length) throw new Error(`${where} has no rows`);
  const values = new Map();
  rows.forEach((r, i) => {
    const fy = /^FY(\d{4})$/.exec(r.date ?? '')?.[1];
    if (!fy) throw new Error(`${where}: row ${i + 1} is dated "${r.date}", not a fiscal year written FY and four digits`);
    if (!/^[a-z][a-z0-9_]*$/.test(r.variable ?? '')) throw new Error(`${where}: row ${i + 1} names the variable "${r.variable}", which is not one of CBO's variable names`);
    if (!/^-?\d+(\.\d+)?$/.test(r.value ?? '')) throw new Error(`${where}: row ${i + 1} (${r.date}, ${r.variable}) has the value "${r.value}", which is not a number`);
    const years = values.get(r.variable) ?? values.set(r.variable, new Map()).get(r.variable);
    if (years.has(Number(fy))) throw new Error(`${where}: ${r.variable} is given twice for ${r.date}`);
    years.set(Number(fy), r.value);
  });
  const all = [...values.values()].flatMap((m) => [...m.keys()]);
  const first = Math.min(...all), last = Math.max(...all);
  for (const [, variable] of SERIES) {
    const years = values.get(variable);
    if (!years) throw new Error(`${where} has no ${variable}, which OpenGov reads`);
    const lacking = [];
    for (let fy = first; fy <= last; fy++) if (!years.has(fy)) lacking.push(`FY${fy}`);
    if (lacking.length) throw new Error(`${where}: ${variable} has no value for ${lacking.join(', ')}. The first year of a vintage is its actual year, and OpenGov reads each of its series for that year and every year after it`);
  }
  if (last - first < PROJECTED_YEARS) throw new Error(`${where} runs from FY${first} to FY${last}: fewer than ${PROJECTED_YEARS} projected years, so it is taken for a cut-off file`);
  return { first_year: first, last_year: last, values };
}

/** A series of one vintage for projections.json: the projected years only (after the first, actual year), as published. */
function seriesOf(read, variable, share) {
  const years = read.values.get(variable) ?? new Map();
  const values = [...years].filter(([fy]) => fy > read.first_year).sort((a, b) => a[0] - b[0]).map(([fiscal_year, text]) => ({ fiscal_year, value: share ? Number(text) : toDollars(billionsToCents(text)), text }));
  return { variable, unit: share ? 'percent of GDP' : 'dollars', values };
}

/**
 * projections.json, or null when no vintage is saved.
 * @param vintages  [{ vintage, raw_path, file }] for each vintage in CBO_VINTAGES, oldest first: `file` is the saved file
 *                  at the pinned commit ({ url, request, rows }), or null when it is not saved at that commit
 * @param commit    CBO_COMMIT
 * @param years     Treasury's built fiscal years: the actuals of "how past projections compared"
 */
export function projectionsOf({ vintages, commit, years }) {
  const saved = vintages.filter((v) => v.file).reverse();
  if (!saved.length) return null;
  const finished = new Map(years.filter((y) => y.complete).map((y) => [y.fiscal_year, y]));
  const list = saved.map(({ vintage, raw_path, file }) => ({ vintage, raw_path, file, read: readVintage(file.rows, vintage) }));
  const trackRecord = [];
  for (const v of list) {
    // The first year a vintage projected, once it is a finished year with Treasury's September statement.
    const fy = v.read.first_year + 1, y = finished.get(fy);
    if (!y) continue;
    for (const key of TRACKED) {
      const id = ACTUAL[key].find((x) => y.figures[x]);
      if (!id) continue;
      const fig = y.figures[id], text = v.read.values.get(SERIES.find(([k]) => k === key)[1]).get(fy);
      trackRecord.push({ vintage: v.vintage, label: vintageLabel(v.vintage), fiscal_year: fy, series: key, projected: toDollars(billionsToCents(text)), projected_text: text, actual: fig.value, actual_from: { figure_id: id, file: `fiscal-years/${fy}.json`, label: `${fig.label}, Treasury's statement of ${fig.date}` } });
    }
  }
  return {
    publisher: 'Congressional Budget Office',
    dataset: '10-Year Budget Projections',
    repository: 'US-CBO/cbo-data',
    commit,
    // The newest vintage saved, which is the last of CBO_VINTAGES unless that one could not be downloaded.
    newest: list[0].vintage,
    assumption: 'Assumes the laws in place when the projection was made do not change.',
    vintages: list.map((v) => ({
      vintage: v.vintage,
      label: vintageLabel(v.vintage),
      first_year: v.read.first_year,
      url: v.file.url,
      raw_path: v.raw_path,
      series: Object.fromEntries([...SERIES.map(([key, variable]) => [key, seriesOf(v.read, variable, false)]), ...SERIES.map(([key, variable]) => [`${key}_share`, seriesOf(v.read, `${variable}${SHARE}`, true)])]),
    })),
    track_record: trackRecord,
  };
}
