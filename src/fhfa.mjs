// FHFA's house price index for the Charts tab (sources.mjs fhfa_hpi; the index kept is pinned in FHFA_HPI): the master file of every
// index the Federal Housing Finance Agency publishes, a CSV of about 17 MB, a row per index, place and period, its columns named in
// its first line (hpi_type, hpi_flavor, frequency, level, place_name, place_id, yr, period, index_nsa, index_sa, ...). FHFA's server
// gives it no date to ask whether it has changed, so it is read on every run, as it arrives, and only the rows of the index pinned
// are kept.
//
// What is kept: rows { yr, period, index_nsa, index_sa }, oldest first, each value as published (blank where FHFA printed none).
// fetch.mjs holds an answer to the saved copy and writes nothing until every source has answered.

import { createHash } from 'node:crypto';
import { FHFA_HPI, SOURCES } from './sources.mjs';
import { attempt } from './context-fetch.mjs';
import { csvFields } from './yields.mjs';

const UA = 'opengov-data-pipeline';
const NUMBER = /^\d+(\.\d+)?$/;
const some = (list) => `${list.slice(0, 3).join(', ')}${list.length > 3 ? `, and ${list.length - 3} more` : ''}`;
const WHERE = 'FHFA\'s master file';
/** An answer the reader does not take: marked, so that fetchFhfa can tell it from a request that failed. */
const refuse = (message) => Object.assign(new Error(message), { refused: true });

/**
 * A reader of the master file, fed its text piece by piece (push). end() returns { rows, missing (true when the file has no row of the
 * index pinned), columns (its header as published), lines }. Refused, each with the reason: a header without a column OpenGov needs;
 * a line with more or fewer fields than the header (the file is cut off, or its values cannot be told apart); and, among the rows
 * kept, a year that is not four digits, a month that is not 1 to 12, a month given twice, or a value that is neither a number nor
 * blank.
 */
export function fhfaReader() {
  let rest = '', head = null, lines = 0;
  const kept = [], wide = [];
  const take = (line) => {
    if (line === '') return;
    lines++;
    let cells;
    try {
      cells = csvFields(line);
    } catch (err) {
      throw refuse(`${WHERE}, line ${lines}: ${err.message}`);
    }
    if (!head) {
      head = cells.map((c, i) => (i === 0 ? c.replace(/^﻿/, '') : c));
      const lacking = FHFA_HPI.columns.filter((c) => !head.includes(c));
      if (lacking.length) throw refuse(`${WHERE} has no column ${lacking.join(', ')}; its header is "${line.slice(0, 160)}". Has FHFA changed its layout?`);
      return;
    }
    if (cells.length !== head.length) { wide.push(`line ${lines} has ${cells.length}`); return; }
    const row = Object.fromEntries(head.map((h, i) => [h, cells[i]]));
    if (Object.entries(FHFA_HPI.pick).every(([k, v]) => row[k] === v)) kept.push(row);
  };
  return {
    push(text) {
      const parts = (rest + text).split(/\r?\n/);
      rest = parts.pop();
      parts.forEach(take);
    },
    end() {
      take(rest);
      if (!head) throw refuse(`${WHERE} is empty`);
      if (wide.length) throw refuse(`${WHERE} has ${wide.length} line(s) with more or fewer fields than its header's ${head.length} (${some(wide)}): it is cut off, or its values cannot be told apart`);
      const bad = kept.filter((r) => !/^\d{4}$/.test(r.yr) || !/^(?:[1-9]|1[0-2])$/.test(r.period));
      if (bad.length) throw refuse(`${WHERE} gives the index OpenGov keeps ${bad.length} row(s) whose year or month is not one (${some(bad.map((r) => `"${r.yr}" "${r.period}"`))})`);
      const keys = kept.map((r) => `${r.yr}-${r.period}`);
      const twice = [...new Set(keys.filter((k, i) => keys.indexOf(k) !== i))];
      if (twice.length) throw refuse(`${WHERE} gives the index OpenGov keeps ${twice.length} month(s) twice (${some(twice)})`);
      const odd = kept.filter((r) => [r.index_nsa, r.index_sa].some((v) => v !== '' && !NUMBER.test(v)));
      if (odd.length) throw refuse(`${WHERE} gives the index OpenGov keeps ${some(odd.map((r) => `${r.yr}-${r.period} as "${r.index_nsa}" and "${r.index_sa}"`))}, which is neither a number nor blank`);
      const rows = kept.map((r) => ({ yr: r.yr, period: r.period, index_nsa: r.index_nsa, index_sa: r.index_sa })).sort((a, b) => Number(a.yr) - Number(b.yr) || Number(a.period) - Number(b.period));
      return { rows, missing: !rows.length, columns: head, lines };
    },
  };
}

/**
 * The master file, read as it arrives. Returns { rows, missing, request: { url, csv_sha256, csv_bytes, columns } }. FHFA not answering,
 * or answering with something other than a CSV (a page in its place), is asked again, as any request that fails; HTTP 404 is not asked
 * again in the run. Neither is a refusal: a refused answer is one fhfaReader refuses.
 */
export async function fetchFhfa() {
  const url = SOURCES.fhfa_hpi.url;
  // What the reader refuses is an answer, not a request that failed: it is handed out of `attempt` and thrown after it, so that it is
  // neither asked for again nor taken for no answer.
  const got = await attempt(url, async (signal) => {
    const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/csv' }, signal });
    if (res.status === 404) throw Object.assign(new Error('HTTP 404'), { final: true });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const type = res.headers.get('content-type') ?? '';
    if (!/csv/i.test(type)) throw new Error(`FHFA answered with ${type || 'no content type'}, not a CSV`);
    const hash = createHash('sha256'), decoder = new TextDecoder('utf-8', { fatal: true }), reader = fhfaReader();
    let bytes = 0;
    try {
      for await (const chunk of res.body) {
        hash.update(chunk);
        bytes += chunk.length;
        reader.push(decoder.decode(chunk, { stream: true }));
      }
      reader.push(decoder.decode());
      return { read: reader.end(), sha256: hash.digest('hex'), bytes };
    } catch (err) {
      if (!err.refused) throw err;
      return { refused: err };
    }
  }, { timeout: 300_000 });
  if (got.refused) throw got.refused;
  const { rows, missing, columns } = got.read;
  return { rows, missing, request: { url, csv_sha256: got.sha256, csv_bytes: got.bytes, columns } };
}
