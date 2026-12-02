// Downloads each state government's own finances from the U.S. Census Bureau's
// Annual Survey of State Government Finances ("ASFIN State Totals", Table 1).
//
// The Bureau publishes this table as an Excel workbook, one per year. An .xlsx file is a zip of
// XML, so it is read here with Node's built-in zlib and no spreadsheet library.
// Amounts are in thousands of dollars, exactly as published. Some cells hold "X" in place of a number;
// the workbook's own footnote reads "X - Not available." An "X" is kept as published and never read as zero.
//
// What is saved under data/raw/ for this source is the table as read here (one entry per row), not the
// workbook itself. The workbook's SHA-256 is saved with it, so a later download can be compared.

import { inflateRawSync } from 'node:zlib';
import { createHash } from 'node:crypto';

export const CENSUS_DIR = 'https://www2.census.gov/programs-surveys/state/tables/';
const UA = 'opengov-data-pipeline';

async function get(url, as) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return as === 'bytes' ? Buffer.from(await res.arrayBuffer()) : await res.text();
    } catch (err) {
      if (attempt >= 4) throw new Error(`${url}\n  failed after ${attempt} attempts: ${err.message}`);
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
}

/** Read named files out of a zip archive. */
export function unzip(buf) {
  const files = new Map();
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Not a zip file');
  let at = buf.readUInt32LE(end + 16);
  for (let n = buf.readUInt16LE(end + 10); n > 0; n--) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw new Error('Corrupt zip directory');
    const method = buf.readUInt16LE(at + 10), size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28), extraLen = buf.readUInt16LE(at + 30), commentLen = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.toString('utf8', at + 46, at + 46 + nameLen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    files.set(name, method === 0 ? data : inflateRawSync(data));
    at += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/**
 * The first worksheet of a workbook as [{ row, cells: { column letter: text } }].
 * `row` is the row's own number in the worksheet (its r attribute). A worksheet leaves out rows that
 * are empty, so a row's position in the file is not its number.
 */
export function readSheet(xlsx) {
  const files = unzip(xlsx);
  const strings = [...files.get('xl/sharedStrings.xml').toString('utf8').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => unescape(m[1].replace(/<[^>]+>/g, '')));
  const sheet = files.get('xl/worksheets/sheet1.xml').toString('utf8');
  let last = 0;
  return [...sheet.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)].map(([, rowAttrs, body]) => {
    // A row without a number of its own is the one after the row before it.
    const row = (last = Number(/\br="(\d+)"/.exec(rowAttrs)?.[1] ?? last + 1));
    const cells = {};
    for (const [, col, attrs, cell] of (body ?? '').matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const v = /<v>([\s\S]*?)<\/v>/.exec(cell ?? '');
      if (v) cells[col] = /t="s"/.test(attrs) ? strings[Number(v[1])] : unescape(v[1]);
    }
    return { row, cells };
  });
}

/**
 * Table 1 as rows: { line, indent, name, values: { 'Texas': '331000183' | 'X', ... } }.
 * `line` is the row's number in the published worksheet, so a reader can find it there.
 * `indent` is how deep the row sits in the table's outline (0 = a grand total).
 */
export function parseStateTotals(xlsx) {
  const sheet = readSheet(xlsx).map((r) => ({ line: r.row, ...r.cells }));
  const head = sheet.findIndex((r) => r.B && r.B.replace(/ /g, ' ').trim() === 'United States');
  if (head < 0) throw new Error('Census state finance table: no "United States" header row. Has the layout changed?');
  const columns = Object.entries(sheet[head]).filter(([col]) => col !== 'A' && col !== 'line').map(([col, name]) => [col, name.replace(/ /g, ' ').trim()]);
  const title = sheet[0].A?.replace(/ /g, ' ').trim() ?? '';
  const revised = sheet.map((r) => /Last Revised:\s*(.+)$/.exec(r.A?.replace(/ /g, ' ') ?? '')?.[1]?.trim()).find(Boolean) ?? null;
  const rows = [];
  sheet.forEach((r, i) => {
    if (i <= head || !r.A || r.B === undefined || r.B === '') return;
    const spaces = r.A.length - r.A.replace(/^ +/, '').length;
    rows.push({ line: r.line, indent: Math.round(spaces / 5), name: r.A.replace(/ /g, ' ').trim(), values: Object.fromEntries(columns.map(([col, name]) => [name, r[col] ?? null])) });
  });
  if (rows.length < 60 || columns.length < 51) throw new Error(`Census state finance table: expected about 80 rows and 51 columns, found ${rows.length} and ${columns.length}`);
  // Every cell of the table is a whole number of thousands of dollars or the table's "X". A workbook with
  // anything else (a blank, a note, a number with separators) is not saved: the copy saved earlier is kept.
  for (const r of rows) {
    for (const [column, v] of Object.entries(r.values)) {
      if (v !== 'X' && !(typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v))) throw new Error(`Census state finance table: worksheet row ${r.line} "${r.name}", column "${column}" holds ${JSON.stringify(v)}, which is neither a number nor the table's "X". Has the layout changed?`);
    }
  }
  return { title, revised, rows };
}

/** Saved with a file whose `line` values are worksheet row numbers. */
export const ROW_NUMBERS = 'worksheet';

/**
 * The rows of a saved state finance file, with `line` as the row number in the published worksheet.
 * A file saved before `line` was read from the worksheet numbered each row by its position among the rows
 * present in the file, which is not the worksheet's number. Such a file does not say which it holds
 * (`row_numbers`), and is refused. Both saved files were saved again with worksheet rows on 2 December 2026.
 */
export function worksheetRows(file) {
  if (file.request?.row_numbers !== ROW_NUMBERS) throw new Error(`${file.url}: saved before row numbers were read from the worksheet. Delete the saved file and download it again.`);
  return file.rows;
}

/** Which years the Bureau has published a state totals workbook for, with its URL. */
export async function listStateTotals() {
  const years = [...(await get(CENSUS_DIR)).matchAll(/href="(20\d\d)\/"/g)].map((m) => Number(m[1])).filter((y) => y >= 2012);
  const out = [];
  for (const year of years) {
    const file = /href="([^"]*ASFIN[^"]*State[^"]*Totals[^"]*\.xlsx)"/i.exec(await get(`${CENSUS_DIR}${year}/`))?.[1];
    if (file) out.push({ year, url: `${CENSUS_DIR}${year}/${file}` });
  }
  return out;
}

export async function fetchStateTotals(url) {
  const xlsx = await get(url, 'bytes');
  return { ...parseStateTotals(xlsx), xlsx_sha256: createHash('sha256').update(xlsx).digest('hex') };
}
