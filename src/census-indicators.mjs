// The Census Bureau's economic indicators for the Charts tab (sources.mjs census_indicators; the series kept are pinned in
// CENSUS_INDICATORS).
//
// Each release's data set is one zip, the "Download Data Sets" of the Bureau's Time Series / Trend Charts tool, holding one CSV in
// sections, each opened by its name on a line of its own after blank lines: CATEGORIES (cat_idx, cat_code, cat_desc), DATA TYPES
// (dt_idx, dt_code, dt_desc, dt_unit), ERROR TYPES (where the release publishes sampling errors), GEO LEVELS (geo_idx, geo_code,
// geo_desc), TIME PERIODS (per_idx, per_name: Jan-1992, Q1-1956), NOTES, DATA UPDATED ON, and DATA (per_idx, cat_idx, dt_idx,
// et_idx where there are error types, geo_idx, is_adj, val). Every column is found by its name, never by its place: the trade
// release's DATA has no et_idx.
//
// What is kept, per release: rows { series, period, text } for the pinned series, oldest first, each as published (text is the
// value, or NA, the Bureau's "not available"); and, in the saved file's request, the zip's SHA-256 and size, the day the data set
// says it was updated, and each series' header as found. fetch.mjs asks for each release on every run, holds an answer to the saved
// copy, and writes nothing until every source has answered.

import { createHash } from 'node:crypto';
import { inflateRawSync, crc32 } from 'node:zlib';
import { CENSUS_INDICATORS, censusSeries, censusIdentifier } from './sources.mjs';
import { attempt } from './context-fetch.mjs';
import { zipEntry } from './fed-ddp.mjs';
import { csvFields } from './yields.mjs';

const UA = 'opengov-data-pipeline';

/** The releases kept, in CENSUS_INDICATORS' order. */
export const CENSUS_PROGRAMS = Object.keys(CENSUS_INDICATORS);

const SECTIONS = ['CATEGORIES', 'DATA TYPES', 'ERROR TYPES', 'GEO LEVELS', 'TIME PERIODS', 'NOTES', 'DATA UPDATED ON', 'DATA'];
/** The columns each section must have, by name. */
const COLUMNS = {
  CATEGORIES: ['cat_idx', 'cat_code', 'cat_desc'],
  'DATA TYPES': ['dt_idx', 'dt_code', 'dt_desc', 'dt_unit'],
  'GEO LEVELS': ['geo_idx', 'geo_code', 'geo_desc'],
  'TIME PERIODS': ['per_idx', 'per_name'],
  DATA: ['per_idx', 'cat_idx', 'dt_idx', 'geo_idx', 'is_adj', 'val'],
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const NUMBER = /^-?\d+(\.\d+)?$/;
/** The Bureau's mark for a value it has not published ("NA = Not available", in its data sets' notes). */
export const NOT_AVAILABLE = 'NA';
const some = (list) => `${list.slice(0, 3).join(', ')}${list.length > 3 ? `, and ${list.length - 3} more` : ''}`;

/** A period as the data set names it, "Oct-2026" or "Q3-2026", as a period key, "2026-10" or "2026-Q3"; null for anything else. */
export function censusPeriod(name, kind) {
  if (kind === 'month') {
    const m = /^([A-Z][a-z]{2})-(\d{4})$/.exec(name ?? '');
    return m && MONTHS.includes(m[1]) ? `${m[2]}-${String(MONTHS.indexOf(m[1]) + 1).padStart(2, '0')}` : null;
  }
  const q = /^Q([1-4])-(\d{4})$/.exec(name ?? '');
  return q ? `${q[2]}-Q${q[1]}` : null;
}

/** "Tuesday, 17-Nov-26 07:30:44 EST" (the data set's DATA UPDATED ON) as "2026-11-17", or null when it is not written so. */
export function updatedDay(text) {
  const m = /(\d{2})-([A-Z][a-z]{2})-(\d{2}) /.exec(text ?? '');
  return m && MONTHS.includes(m[2]) ? `20${m[3]}-${String(MONTHS.indexOf(m[2]) + 1).padStart(2, '0')}-${m[1]}` : null;
}

/**
 * A data set's CSV read into its sections: { [name]: { head, rows: [{ column: text }] } } for the sections of rows, NOTES as its
 * lines, and DATA UPDATED ON as its one line. Refused, each with the reason: a section OpenGov needs that is missing, a column it
 * needs that a section does not have, or a line with more or fewer fields than its section's header.
 */
export function readDataSet(text, where) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  const found = {};
  let current = null;
  lines.forEach((line, i) => {
    if (SECTIONS.includes(line) && (i === 0 || lines[i - 1] === '')) {
      if (found[line]) throw new Error(`${where} has two sections named ${line}`);
      current = found[line] = { lines: [] };
      return;
    }
    if (line !== '' && current) current.lines.push(line);
  });
  const missing = Object.keys(COLUMNS).filter((s) => !found[s]);
  if (missing.length) throw new Error(`${where} has no section named ${missing.join(', ')}. Has the Census Bureau changed the layout of its data sets?`);
  const out = { notes: found.NOTES?.lines ?? [], updated: found['DATA UPDATED ON']?.lines[0] ?? null };
  for (const name of [...Object.keys(COLUMNS), ...(found['ERROR TYPES'] ? ['ERROR TYPES'] : [])]) {
    const [head, ...body] = found[name].lines.map(csvFields);
    const lacking = (COLUMNS[name] ?? []).filter((c) => !head.includes(c));
    if (lacking.length) throw new Error(`${where}: its ${name} section has no column ${lacking.join(', ')} (its header is "${found[name].lines[0]?.slice(0, 120)}")`);
    const wide = body.map((cells, k) => [cells.length, k]).filter(([n]) => n !== head.length);
    if (wide.length) throw new Error(`${where}: ${wide.length} line(s) of its ${name} section have more or fewer fields than its header's ${head.length} (${some(wide.map(([n, k]) => `line ${k + 2} has ${n}`))}), so their values cannot be told apart`);
    out[name] = { head, rows: body.map((cells) => Object.fromEntries(head.map((h, k) => [h, cells[k]]))) };
  }
  return out;
}

const HEADER = [['category_desc', 'category label (cat_desc)'], ['data_type_desc', 'data type label (dt_desc)'], ['unit', 'unit (dt_unit)']];

/**
 * The rows of a release's pinned series in its data set, read by readDataSet: [{ series, period, text }], series by series in
 * CENSUS_INDICATORS' order, each oldest first. A series whose category, data type or place the data set does not have, or of which
 * it has no value, is `missing`. Refused, each with the reason:
 *   - a pinned series whose category label, data type label or unit is not the pinned one (a value is never rescaled);
 *   - a code given twice in its section, or a period's index given twice in TIME PERIODS;
 *   - a period of the series that is not a month (or a quarter, for a quarterly series), or one given twice;
 *   - a value that is neither a number nor NA.
 * Returns { rows, missing (the series, as censusSeries names them), columns (each series' header as found) }.
 */
export function indicatorRows(program, set) {
  const where = `The Census Bureau's ${CENSUS_INDICATORS[program].title} data set`;
  const index = (section, key) => {
    const list = set[section].rows.map((r) => r[key]);
    const twice = [...new Set(list.filter((x, i) => list.indexOf(x) !== i))];
    if (twice.length) throw new Error(`${where} gives ${twice.length} ${key} twice in its ${section} section (${some(twice)})`);
    return new Map(set[section].rows.map((r) => [r[key], r]));
  };
  const categories = index('CATEGORIES', 'cat_code'), types = index('DATA TYPES', 'dt_code'), geos = index('GEO LEVELS', 'geo_code');
  const periods = new Map([...index('TIME PERIODS', 'per_idx').values()].map((r) => [r.per_idx, r.per_name]));
  const errorData = set.DATA.head.includes('et_idx');
  const rows = [], missing = [], columns = [];
  for (const pin of CENSUS_INDICATORS[program].series) {
    const name = censusSeries(pin), id = censusIdentifier(program, pin);
    const c = categories.get(pin.category), d = types.get(pin.data_type), g = geos.get(pin.geo);
    if (!c || !d || !g) { missing.push(name); continue; }
    const header = { category_desc: c.cat_desc, data_type_desc: d.dt_desc, unit: d.dt_unit };
    const changed = HEADER.filter(([key]) => header[key] !== pin[key]);
    if (changed.length) throw new Error(`${where} heads the series ${id} differently from the header OpenGov pinned (CENSUS_INDICATORS in src/sources.mjs): ${changed.map(([key, label]) => `${label} "${header[key]}", pinned "${pin[key]}"`).join('; ')}. A changed unit or series is never rescaled or taken for the same one, so the answer is not taken; a person compares the Bureau's new data set and moves the pin`);
    const mine = set.DATA.rows.filter((r) => r.cat_idx === c.cat_idx && r.dt_idx === d.dt_idx && r.geo_idx === g.geo_idx && r.is_adj === (pin.adjusted ? '1' : '0') && (!errorData || r.et_idx === '0'));
    if (!mine.length) { missing.push(name); continue; }
    const named = mine.map((r) => ({ r, name: periods.get(r.per_idx), key: censusPeriod(periods.get(r.per_idx), pin.period) }));
    const bad = named.filter((x) => !x.key);
    if (bad.length) throw new Error(`${where} gives ${id} ${bad.length} period(s) that are not a ${pin.period} (${some(bad.map((x) => `"${x.name ?? `index ${x.r.per_idx}`}"`))})`);
    const keys = named.map((x) => x.key);
    const twice = [...new Set(keys.filter((k, i) => keys.indexOf(k) !== i))];
    if (twice.length) throw new Error(`${where} gives ${id} ${twice.length} period(s) twice (${some(twice)})`);
    const odd = named.filter((x) => x.r.val !== NOT_AVAILABLE && !NUMBER.test(x.r.val ?? ''));
    if (odd.length) throw new Error(`${where} gives ${id} ${some(odd.map((x) => `${x.name} as "${x.r.val}"`))}, which is neither a number nor ${NOT_AVAILABLE}`);
    columns.push({ identifier: id, series: name, category: pin.category, category_desc: c.cat_desc, data_type: pin.data_type, data_type_desc: d.dt_desc, unit: d.dt_unit, geo: pin.geo, geo_desc: g.geo_desc, adjusted: pin.adjusted });
    rows.push(...named.sort((a, b) => (a.key < b.key ? -1 : 1)).map((x) => ({ series: name, period: x.name, text: x.r.val })));
  }
  return { rows, missing, columns };
}

/**
 * One release's data set: the zip, asked for whole (the Bureau's server gives a Last-Modified date that is when its cache last fetched
 * the file, not when the file changed, so a date to ask with would mean nothing), its CSV inflated and checked against the size and
 * CRC-32 the zip records, then read for the pinned series. Returns { rows, missing, columns, request: { url, zip_sha256, zip_bytes,
 * entry, entry_bytes, updated, series } }. The Bureau not answering, or answering with something that is not a zip (a page in its
 * place), is asked again, as any request that fails; HTTP 404 is not asked again in the run. Neither is a refusal: a refused answer
 * is one indicatorRows refuses, or a zip that is damaged, or one without the release's CSV.
 */
export async function fetchIndicators(program) {
  const { file: url, entry } = CENSUS_INDICATORS[program];
  const body = await attempt(url, async (signal) => {
    const res = await fetch(url, { headers: { 'user-agent': UA }, signal });
    if (res.status === 404) throw Object.assign(new Error('HTTP 404'), { final: true });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 4 || buf.readUInt32LE(0) !== 0x04034b50) throw new Error(`the Census Bureau answered with ${res.headers.get('content-type') ?? 'no content type'}, not a zip file`);
    return buf;
  }, { timeout: 180_000 });
  const e = zipEntry(body, entry);
  const data = e.method === 8 ? inflateRawSync(e.data) : e.data;
  if (data.length !== e.size || crc32(data) !== e.crc) throw new Error(`${entry} in the Census Bureau's zip does not inflate to the size and checksum its zip records, so it is damaged`);
  const where = `The Census Bureau's ${CENSUS_INDICATORS[program].title} data set`;
  const set = readDataSet(new TextDecoder('utf-8', { fatal: true }).decode(data), where);
  const { rows, missing, columns } = indicatorRows(program, set);
  return { rows, missing, columns, request: { url, zip_sha256: createHash('sha256').update(body).digest('hex'), zip_bytes: body.length, entry, entry_bytes: data.length, updated: set.updated, series: columns } };
}
