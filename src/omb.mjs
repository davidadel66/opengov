// Downloads the pinned edition of OMB's Historical Tables (from GovInfo) and Public Budget Database (from whitehouse.gov),
// and looks, on every run, for a newer edition. Each download returns { rows, request } as read from the workbook, every
// cell as the workbook holds it; fetch.mjs decides what is saved and writes nothing until every source has answered.
//
// A workbook is refused, and nothing of it saved, unless it is what was asked for:
//   - GovInfo answers a request for a file it does not have with a redirect (HTTP 302 to its error page), not a 404, so
//     any redirect is refused rather than followed;
//   - the answer must be an Excel workbook (its content type) that can be read;
//   - a table's cell A1 must begin "Table N.N -": GovInfo numbers its files by their place in the volume, so another
//     table at the pinned address is refused; and the table must have its header cells and every year (history.mjs);
//   - a database file must have the header row OpenGov reads by, with every year column.
// A request that fails (no answer, HTTP 5xx) is asked again, up to four times, and then reported as unanswered; an answer
// that is refused is not asked again in the same run.
//
// The probes look for the next edition: GovInfo's zip of its Historical Tables, and the link to its Table 1.1 on
// whitehouse.gov's page of historical tables. They download nothing, write nothing and never fail a run: a newer edition
// is reported, and OpenGov goes on reading the pinned one until a person moves OMB_EDITION.

import { createHash } from 'node:crypto';
import { readSheet } from './xlsx.mjs';
import { OMB_FILES } from './sources.mjs';
import { readTable, TABLE_IDS } from './history.mjs';

const UA = 'opengov-data-pipeline';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const HISTORICAL_TABLES_PAGE = 'https://www.whitehouse.gov/omb/information-resources/budget/historical-tables/';
export const nextEditionZip = (edition) => `https://www.govinfo.gov/content/pkg/BUDGET-${edition}-TAB.zip`;

/** An answer that came and is not the file asked for: refused at once, not asked for again in this run. */
class Refused extends Error {}

async function attempt(url, work, { tries = 4, timeout = 120_000 } = {}) {
  for (let n = 1; ; n++) {
    try {
      return await work(AbortSignal.timeout(timeout));
    } catch (err) {
      if (err instanceof Refused) throw new Error(`${url}: ${err.message}`);
      if (n >= tries) throw new Error(`${url}\n  failed after ${n} attempts: ${err.message}`);
      await new Promise((r) => setTimeout(r, 1000 * n));
    }
  }
}

/** A workbook's bytes, refused unless the answer is the workbook itself. */
async function workbook(url, publisher) {
  return attempt(url, async (signal) => {
    const res = await fetch(url, { headers: { 'user-agent': UA }, redirect: 'manual', signal });
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel();
      throw new Refused(`${publisher} answered with a redirect (HTTP ${res.status}${res.headers.get('location') ? ` to ${res.headers.get('location')}` : ''}), which is how it answers for a file it does not have, so the answer is not taken for the workbook`);
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const type = res.headers.get('content-type') ?? '';
    if (!type.toLowerCase().startsWith(XLSX)) {
      await res.body?.cancel();
      throw new Refused(`${publisher} answered with "${type || 'no content type'}", not an Excel workbook, so the answer is not taken for the workbook`);
    }
    return Buffer.from(await res.arrayBuffer());
  });
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** The first worksheet as rows { line (the worksheet row), cells }, or a refusal when the bytes are not a workbook OpenGov can read. */
function sheetRows(url, bytes) {
  try {
    return readSheet(bytes).map((r) => ({ line: r.row, cells: r.cells }));
  } catch (err) {
    throw new Error(`${url}: the answer is not a workbook that can be read (${err.message}), so it is not taken for the workbook`);
  }
}

/**
 * One table of an edition of the Historical Tables, from GovInfo. Returns { rows, request: { url, title, xlsx_sha256, edition } }.
 * Refused unless A1 names the table asked for and the table has the layout history.mjs reads (its header cells, every year).
 */
export async function fetchTable(edition, table) {
  const url = OMB_FILES[edition]?.tables[table];
  if (!url) throw new Error(`OMB_FILES in src/sources.mjs gives no address for Table ${table} of the Budget for Fiscal Year ${edition}`);
  const bytes = await workbook(url, 'GovInfo');
  const rows = sheetRows(url, bytes);
  const title = rows.find((r) => r.line === 1)?.cells.A ?? '';
  if (!title.startsWith(`Table ${table} -`)) throw new Error(`${url}: cell A1 reads "${title.slice(0, 80)}", not "Table ${table} - ...". GovInfo numbers its files by their place in the volume, so this is another table; the answer is not taken for Table ${table}. Check OMB_FILES in src/sources.mjs`);
  const request = { url, title, xlsx_sha256: sha256(bytes), edition };
  try {
    readTable(table, { rows, request });
  } catch (err) {
    throw new Error(`${url}: ${err.message.replace(' Nothing was read from it.', '')} The answer is not saved`);
  }
  return { rows, request };
}

/** The columns each file of the Public Budget Database is read by, before its year columns; the years start in the column after. */
export const DATABASE = {
  outlays: { from: 1962, head: ['Agency Code', 'Agency Name', 'Bureau Code', 'Bureau Name', 'Account Code', 'Account Name', 'Treasury Agency Code', 'CGAC Agency Code', 'Subfunction Code', 'Subfunction Title', 'BEA Category', 'Grant/non-grant split', 'On- or Off- Budget'] },
  budauth: { from: 1976, head: ['Agency Code', 'Agency Name', 'Bureau Code', 'Bureau Name', 'Account Code', 'Account Name', 'Treasury Agency Code', 'CGAC Agency Code', 'Subfunction Code', 'Subfunction Title', 'BEA Category', 'On- or Off- Budget'] },
  receipts: { from: 1962, head: ['Source Category Code', 'Source Category Name', 'Source Subcategory', 'Source Subcategory Name', 'Agency Code', 'Agency Name', 'Bureau Code', 'Bureau Name', 'Account Code', 'Account Name', 'Treasury Agency Code', 'CGAC Agency Code', 'On- or Off- Budget'] },
};
export const DATABASE_FILES = Object.keys(DATABASE);

/** Column letter of a 0-based index: 0 -> A, 26 -> AA. */
export const letter = (i) => (i < 26 ? String.fromCharCode(65 + i) : letter(Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26)));

/**
 * The header row of a database file checked: the identifying columns in order, then a column for every fiscal year from
 * the file's first to `edition` (the transition quarter between 1976 and 1977), so no column has been lost or moved.
 * Returns the year columns, Map(fy | 'TQ' -> letter). Throws otherwise.
 */
export function databaseColumns(kind, head, edition) {
  const spec = DATABASE[kind];
  spec.head.forEach((name, i) => {
    if (head[letter(i)] !== name) throw new Error(`the header cell ${letter(i)}1 reads ${JSON.stringify(head[letter(i)] ?? null)}, not "${name}": a column has been added, removed or renamed`);
  });
  const years = new Map();
  let i = spec.head.length;
  for (let fy = spec.from; fy <= edition; fy++) {
    if (fy === 1977 && spec.from < 1977) {
      if (head[letter(i)] !== 'TQ') throw new Error(`the header cell ${letter(i)}1 reads ${JSON.stringify(head[letter(i)] ?? null)}, not "TQ"`);
      years.set('TQ', letter(i++));
    }
    if (head[letter(i)] !== String(fy)) throw new Error(`the header cell ${letter(i)}1 reads ${JSON.stringify(head[letter(i)] ?? null)}, not "${fy}": a year column is missing or out of order`);
    years.set(fy, letter(i++));
  }
  return years;
}

/** One file of an edition's Public Budget Database, from whitehouse.gov. Returns { rows (header row 1 included), request }. */
export async function fetchDatabase(edition, kind) {
  const url = OMB_FILES[edition]?.database[kind];
  if (!url) throw new Error(`OMB_FILES in src/sources.mjs gives no address for the ${kind} file of the Budget for Fiscal Year ${edition}'s Public Budget Database`);
  const bytes = await workbook(url, 'whitehouse.gov');
  const rows = sheetRows(url, bytes);
  try {
    if (rows[0]?.line !== 1) throw new Error('it has no header row 1');
    databaseColumns(kind, rows[0].cells, edition);
  } catch (err) {
    throw new Error(`${url}: ${err.message}. The answer is not saved`);
  }
  if (rows.length < 100) throw new Error(`${url}: the file has ${rows.length} rows, far fewer than any edition has had, so it is taken for a cut-off answer and not saved`);
  return { rows, request: { url, title: `Public Budget Database, ${OMB_FILES[edition].title}, ${kind === 'budauth' ? 'budget authority' : kind}`, xlsx_sha256: sha256(bytes), edition } };
}

/**
 * Has OMB published the edition after `edition`? Two requests: GovInfo's zip of its Historical Tables (a new edition only
 * on HTTP 200 with a zip; nothing is downloaded beyond the headers), and whitehouse.gov's page of historical tables (a link
 * to Table 1.1 of the next edition). Returns { newer: [{ source, message }], unreachable: [message] }; never throws.
 */
export async function probeEdition(edition) {
  const next = edition + 1;
  const newer = [], unreachable = [];
  const zip = nextEditionZip(next);
  try {
    const res = await fetch(zip, { headers: { 'user-agent': UA }, redirect: 'manual', signal: AbortSignal.timeout(60_000) });
    await res.body?.cancel();
    // A redirect (GovInfo's answer for a file it does not have) or a 404 is "not published"; a server error is no answer.
    if (res.status >= 500) throw new Error(`HTTP ${res.status}`);
    if (res.status === 200 && /zip/i.test(res.headers.get('content-type') ?? '')) newer.push({ source: 'omb_historical_tables', message: `OMB's Historical Tables for the Budget for Fiscal Year ${next} are on GovInfo (${zip}). OpenGov shows the Budget for Fiscal Year ${edition} until OMB_EDITION in src/sources.mjs is moved (see CONTRIBUTING).` });
  } catch (err) {
    unreachable.push(`${zip}: ${err.message}`);
  }
  try {
    const res = await fetch(HISTORICAL_TABLES_PAGE, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const link = new RegExp(`href="([^"]*hist01z1_fy${next}\\.xlsx)"`, 'i').exec(await res.text());
    if (link) newer.push({ source: 'omb_historical_tables', message: `whitehouse.gov's page of historical tables links Table 1.1 of the Budget for Fiscal Year ${next} (${link[1]}). OpenGov shows the Budget for Fiscal Year ${edition} until OMB_EDITION in src/sources.mjs is moved (see CONTRIBUTING).` });
  } catch (err) {
    unreachable.push(`${HISTORICAL_TABLES_PAGE}: ${err.message}`);
  }
  return { newer, unreachable };
}

export { TABLE_IDS };
