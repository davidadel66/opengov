// Treasury's daily par yield curves (sources.mjs ust_yields and ust_real_yields): the nominal curve's 3-month, 2-year and
// 10-year yields from 1990, and the real curve's 10-year yield from 2003, each a line of its own on the Charts tab.
//
// Treasury publishes each curve as one CSV per calendar year on home.treasury.gov, newest day first, a column per maturity
// headed as Treasury names it ("3 Mo", "10 Yr"; "10 YR" on the real curve). The columns change from year to year as
// Treasury adds and drops maturities (no 1-month bill before 2001, no 30-year bond from 2003 to 2005, a 4-month bill from
// 2022, a 1.5-month bill from 2025; on the real curve a 20-year yield from 2004 and a 30-year from 2010), so a column is
// found by its name, never by its place. A year with no day published yet is answered HTTP 404, not with an empty file.
//
// What is kept, per curve and year: rows { date, tenor, text } for the maturities kept (`tenors` in sources.mjs), each
// value as published ("" where Treasury printed none: the 3-month yield on three days of December 2008, every maturity on
// 11 October 2010), oldest day first; and the answer's SHA-256, size and header. fetch.mjs decides which years are asked
// for (yieldYears), holds an answer to the saved copy, and writes nothing until every source has answered.

import { createHash } from 'node:crypto';
import { SOURCES } from './sources.mjs';
import { attempt } from './context-fetch.mjs';

const UA = 'opengov-data-pipeline';

/** The two curves, by their SOURCES key: the sources that have a `curve`. */
export const YIELD_SOURCES = Object.keys(SOURCES).filter((id) => SOURCES[id].curve);

/** Treasury's CSV of one curve for one calendar year: the address its own page's "Download CSV" link gives. */
export const yieldsUrl = (src, year) => `${SOURCES[src].url}/${year}/all?type=${SOURCES[src].curve}&field_tdr_date_value=${year}&page&_format=csv`;

/**
 * The years of a curve a run asks for, in the order asked: the calendar year of `now` on every run; the year before too in
 * January, so that its last days and any correction Treasury makes to them early in the new year are taken; and each
 * earlier year from the curve's first that is not saved (`saved(year)` is false), newest first. Every other saved year is
 * kept as it is.
 */
export function yieldYears(src, now, saved) {
  const current = Number(String(now).slice(0, 4));
  const out = [String(current)];
  if (String(now).slice(5, 7) === '01' && current - 1 >= SOURCES[src].first_year) out.push(String(current - 1));
  for (let y = current - 1; y >= SOURCES[src].first_year; y--) if (!out.includes(String(y)) && !saved(String(y))) out.push(String(y));
  return out;
}

/** One line of a CSV, its fields as written. A field may be in double quotes (Treasury quotes its column names), "" being a quote. */
export function csvFields(line) {
  const out = [];
  for (let i = 0; ; i++) {
    if (line[i] === '"') {
      let value = '';
      for (i++; ; i++) {
        const q = line.indexOf('"', i);
        if (q < 0) throw new Error(`a quoted field is not closed: ${line.slice(0, 80)}`);
        value += line.slice(i, q);
        i = q + 1;
        if (line[i] !== '"') break;
        value += '"';
      }
      out.push(value);
      if (i < line.length && line[i] !== ',') throw new Error(`a quoted field is followed by more than a comma: ${line.slice(0, 80)}`);
    } else {
      const c = line.indexOf(',', i);
      out.push(line.slice(i, c < 0 ? line.length : c));
      i = c < 0 ? line.length : c;
    }
    if (i >= line.length) return out;
  }
}

const NUMBER = /^-?\d+(\.\d+)?$/;
const DAY = /^(\d\d)\/(\d\d)\/(\d{4})$/;
const isDay = (iso) => !Number.isNaN(Date.parse(`${iso}T00:00:00Z`)) && new Date(`${iso}T00:00:00Z`).toISOString().slice(0, 10) === iso;
const some = (list) => `${list.slice(0, 3).join(', ')}${list.length > 3 ? `, and ${list.length - 3} more` : ''}`;

/**
 * The rows of one year of a curve in Treasury's CSV: [{ date, tenor, text }] for each day and each kept maturity, oldest
 * day first and the maturities in `tenors`' order, each value as published ("" where Treasury printed none). Each column is
 * found by its name in the header, so a column added or dropped elsewhere moves nothing. Refused, each with the reason: no
 * Date column; a kept maturity with no column; a line with more or fewer fields than the header (its values could not be
 * told apart); a date that is not a day of `year`; a day given twice; or a kept value that is neither a number nor blank.
 * Returns { rows, columns }: `columns` is the header as published. A file of no line, or a header alone, has no rows.
 */
export function parseYields(text, year, tenors) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l !== '');
  if (!lines.length) return { rows: [], columns: [] };
  const where = `Treasury's file for ${year}`;
  const columns = csvFields(lines[0]);
  const at = (name) => columns.indexOf(name);
  if (at('Date') < 0) throw new Error(`${where} has no column headed Date. Its first line is "${lines[0].slice(0, 120)}"`);
  const lacking = tenors.filter((t) => at(t) < 0);
  if (lacking.length) throw new Error(`${where} has no column headed ${lacking.map((t) => `"${t}"`).join(' or ')}, which OpenGov keeps. Its header is "${lines[0].slice(0, 200)}"`);
  const days = new Map(), wide = [], outside = [], twice = [], odd = [];
  lines.slice(1).forEach((line, i) => {
    const cells = csvFields(line);
    if (cells.length !== columns.length) return wide.push(`line ${i + 2} (${cells.length} fields)`);
    const written = cells[at('Date')], m = DAY.exec(written), date = m && `${m[3]}-${m[1]}-${m[2]}`;
    if (!m || m[3] !== String(year) || !isDay(date)) return outside.push(`"${written}"`);
    if (days.has(date)) return twice.push(date);
    const values = tenors.map((t) => cells[at(t)]);
    values.forEach((v, k) => { if (v !== '' && !NUMBER.test(v)) odd.push(`${tenors[k]} on ${date} as "${v}"`); });
    days.set(date, values);
  });
  if (wide.length) throw new Error(`${where} has ${wide.length} line(s) with more or fewer fields than its header's ${columns.length} (${some(wide)}), so their values cannot be told apart`);
  if (outside.length) throw new Error(`${where} has ${outside.length} date(s) that are not a day of ${year} (${some(outside)})`);
  if (twice.length) throw new Error(`${where} gives ${twice.length} day(s) twice (${some(twice)})`);
  if (odd.length) throw new Error(`${where} gives ${some(odd)}, which is neither a number nor blank`);
  const rows = [...days.keys()].sort().flatMap((date) => tenors.map((tenor, k) => ({ date, tenor, text: days.get(date)[k] })));
  return { rows, columns };
}

/**
 * One year of a curve: { rows, request: { url, csv_sha256, csv_bytes, columns } }, the rows read by parseYields; or
 * { notPublished: true } when Treasury has no file for the year (HTTP 404, as it answers for a year with no day yet) and
 * none is saved here (`saved` false). Treasury not answering, or answering with something other than a CSV (a page in its
 * place), is asked again, as any request that fails; a 404 for a year saved here is no answer too, and is not asked again
 * in the run (its error is `final`). Neither is a refusal: an answer refused is one parseYields, or the saved copy, refuses.
 */
export async function fetchYields(src, year, { saved = false } = {}) {
  const url = yieldsUrl(src, year);
  const body = await attempt(url, async (signal) => {
    const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/csv' }, signal });
    if (res.status === 404 && !saved) return null;
    if (res.status === 404) throw Object.assign(new Error('HTTP 404, although a file of this year is saved here'), { final: true });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const type = res.headers.get('content-type') ?? '';
    if (!/csv/i.test(type)) throw new Error(`Treasury answered with ${type || 'no content type'}, not a CSV`);
    return Buffer.from(await res.arrayBuffer());
  });
  if (body === null) return { notPublished: true };
  const { rows, columns } = parseYields(new TextDecoder('utf-8', { fatal: true }).decode(body), year, SOURCES[src].tenors);
  return { rows, request: { url, csv_sha256: createHash('sha256').update(body).digest('hex'), csv_bytes: body.length, columns } };
}
