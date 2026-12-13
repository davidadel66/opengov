// The Census Bureau's median household income for the Charts tab (sources.mjs census_income): Table H-5 of its historical income
// tables, "Median and Mean Household Income by Race and Hispanic Origin of Householder", one workbook, newest year first, in blocks
// (All Races, then each race and Hispanic origin), each headed by two rows: "Race, Hispanic origin, and year", "Number (thousands)",
// "Median income", "Mean income", and under each income "Current dollars" and "<newest year> dollars".
//
// What is kept: the All Races block (INCOME_TABLE in sources.mjs), a row a line of the table, { row (the worksheet row), label (the
// year as the table writes it, with its footnote marks: "2013 (39)"), year, estimate, median, median_real }, the incomes as
// published. The Bureau gives two years twice, each estimated two ways (2013: the old and the redesigned income questions; 2017: the
// old and the updated processing system); `estimate` is 1 for the first of a year in the table and 2 for the second. The columns are
// found by the words that head them, never by their letters. fetch.mjs asks for the workbook on every run, holds an answer to the
// saved copy, and writes nothing until every source has answered.

import { createHash } from 'node:crypto';
import { INCOME_TABLE, SOURCES } from './sources.mjs';
import { attempt } from './context-fetch.mjs';
import { readSheet } from './xlsx.mjs';

const UA = 'opengov-data-pipeline';
const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
/** A year as the table writes it: four digits, and any footnote marks after it, "1974 (16)(15)". */
const YEAR = /^(\d{4})((?:\s*\(\d+\))*)$/;
const WHOLE = /^\d+$/;
const some = (list) => `${list.slice(0, 3).join(', ')}${list.length > 3 ? `, and ${list.length - 3} more` : ''}`;
const WHERE = 'The Census Bureau\'s Table H-5';

/**
 * The All Races block of Table H-5, from the worksheet's rows ([{ row, cells }], as src/xlsx.mjs reads them). Returns { rows, title,
 * base_year (the year whose dollars the second column of incomes is in), missing (true when the table has no All Races block) }.
 * Refused, each with the reason: a workbook that does not open with Table H-5's title; a block whose two heading rows do not head the
 * median income in current dollars, and in one year's dollars beside it; a year with no median income, or one that is not a whole
 * number of dollars; a year given more than twice, or twice on rows not next to each other; years that do not run from the newest
 * back; and a block with no year.
 */
export function incomeRows(sheet) {
  const titleRow = sheet.find((r) => flat(r.cells.A).startsWith(INCOME_TABLE.title));
  if (!titleRow) throw new Error(`The workbook does not open with the title of Table H-5 ("${INCOME_TABLE.title}…"); its first rows say ${some(sheet.slice(0, 3).map((r) => `"${flat(r.cells.A).slice(0, 60)}"`))}. Has the Census Bureau changed the table?`);
  const title = flat(titleRow.cells.A);
  const at = sheet.findIndex((r) => flat(r.cells.A) === INCOME_TABLE.block && Object.keys(r.cells).length === 1);
  if (at < 0) return { rows: [], title, base_year: null, missing: true };
  const [head, sub] = [sheet[at + 1], sheet[at + 2]];
  const letter = Object.entries(head?.cells ?? {}).find(([, t]) => flat(t) === INCOME_TABLE.median)?.[0];
  const next = letter && String.fromCharCode(letter.charCodeAt(0) + 1);
  const real = /^(\d{4}) dollars$/.exec(flat(sub?.cells?.[next]));
  if (flat(head?.cells?.A) !== INCOME_TABLE.first || !letter || letter.length !== 1 || flat(sub?.cells?.[letter]) !== INCOME_TABLE.current || !real) {
    throw new Error(`${WHERE}: the two rows under "${INCOME_TABLE.block}" (worksheet rows ${head?.row ?? '?'} and ${sub?.row ?? '?'}) do not head a column "${INCOME_TABLE.median}", "${INCOME_TABLE.current}" with a column of one year's dollars beside it, under "${INCOME_TABLE.first}". Has the Census Bureau changed the table?`);
  }
  const rows = [];
  for (const r of sheet.slice(at + 3)) {
    const label = flat(r.cells.A), m = YEAR.exec(label);
    if (!m) break;
    const median = flat(r.cells[letter]), medianReal = flat(r.cells[next]);
    if (!WHOLE.test(median) || !WHOLE.test(medianReal)) throw new Error(`${WHERE} gives the median income of ${label} (worksheet row ${r.row}) as "${median}" and "${medianReal}", which are not whole numbers of dollars`);
    rows.push({ row: r.row, label, year: m[1], median, median_real: medianReal });
  }
  if (!rows.length) throw new Error(`${WHERE}: the ${INCOME_TABLE.block} block has no year under its heading`);
  rows.forEach((r, i) => {
    const before = rows.slice(0, i).filter((x) => x.year === r.year);
    if (before.length > 1) throw new Error(`${WHERE} gives ${r.year} more than twice`);
    if (before.length && rows[i - 1].year !== r.year) throw new Error(`${WHERE} gives ${r.year} twice, on worksheet rows ${before[0].row} and ${r.row}, which are not next to each other`);
    if (!before.length && i && !(Number(r.year) < Number(rows[i - 1].year))) throw new Error(`${WHERE}'s years do not run from the newest back: ${rows[i - 1].label} comes before ${r.label}`);
    r.estimate = before.length + 1;
  });
  return { rows: rows.map(({ row, label, year, estimate, median, median_real }) => ({ row, label, year, estimate, median, median_real })), title, base_year: real[1], missing: false };
}

/**
 * The workbook, asked for whole on every run (it is small), and its All Races block read by incomeRows. Returns { rows, missing,
 * request: { url, title, base_year, last_modified, xlsx_sha256, xlsx_bytes } }. The Census Bureau not answering, or answering with
 * something that is not a workbook (a page in its place), is asked again, as any request that fails; HTTP 404 is not asked again in
 * the run. Neither is a refusal: a refused answer is one incomeRows refuses.
 */
export async function fetchIncome() {
  const url = SOURCES.census_income.url;
  const got = await attempt(url, async (signal) => {
    const res = await fetch(url, { headers: { 'user-agent': UA }, signal });
    if (res.status === 404) throw Object.assign(new Error('HTTP 404'), { final: true });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = Buffer.from(await res.arrayBuffer());
    if (body.length < 4 || body.readUInt32LE(0) !== 0x04034b50) throw new Error(`the Census Bureau answered with ${res.headers.get('content-type') ?? 'no content type'}, not a workbook`);
    return { body, lastModified: res.headers.get('last-modified') };
  });
  const { rows, title, base_year, missing } = incomeRows(readSheet(got.body));
  return { rows, missing, request: { url, title, base_year, last_modified: got.lastModified, xlsx_sha256: createHash('sha256').update(got.body).digest('hex'), xlsx_bytes: got.body.length } };
}
