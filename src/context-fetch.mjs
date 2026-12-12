// Downloads the three context sources (see sources.mjs, role "context"): BEA's quarterly GDP, BLS's CPI-U (a check of
// FRED's copy, which fetch.mjs downloads with the other FRED series), and the Census Bureau's population estimates.
// Each function returns { rows, request } as read from the answer, with every value as published; fetch.mjs decides
// what is saved, holds a new release to the newest saved one, and writes nothing until every source has answered.
// The parsers are exported so the tests can read made-up answers with them.

import { createHash } from 'node:crypto';
import { GDP_SERIES, CPI_SERIES, vintageOrder } from './perspective.mjs';

export { GDP_SERIES, CPI_SERIES, vintageOrder };

const UA = 'opengov-data-pipeline';

async function attempt(url, work, { tries = 4, timeout = 120_000 } = {}) {
  for (let n = 1; ; n++) {
    try {
      return await work(AbortSignal.timeout(timeout));
    } catch (err) {
      if (n >= tries) throw new Error(`${url}\n  failed after ${n} attempts: ${err.message}`);
      await new Promise((r) => setTimeout(r, 1000 * n));
    }
  }
}

async function text(url) {
  return attempt(url, async (signal) => {
    const res = await fetch(url, { headers: { 'user-agent': UA }, signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
  });
}

// ---- BEA: gross domestic product, quarterly ----

export const BEA_URL = 'https://apps.bea.gov/national/Release/TXT/NipaDataQ.txt';
const NIPA_HEADER = '%SeriesCode,Period,Value';

/** One line of BEA's file, `A191RC,2025Q3,"31,180,493"`, as { series, period, value } with the value as published; null for any other series. */
export function nipaLine(line, series = GDP_SERIES) {
  if (!line.startsWith(`${series},`)) return null;
  const m = /^([A-Z0-9]+),(\d{4}Q[1-4]),"?([-\d,.]+)"?$/.exec(line.trim());
  if (!m) throw new Error(`BEA's file has a line for ${series} that is not a quarter and a value: ${line.slice(0, 80)}`);
  return { series: m[1], period: m[2], value: m[3] };
}

/** The rows of `series` in the whole text of BEA's file, after checking its header. */
export function parseNipa(textOf, series = GDP_SERIES) {
  const lines = textOf.split(/\r?\n/);
  if (lines[0].trim() !== NIPA_HEADER) throw new Error(`BEA's file does not begin "${NIPA_HEADER}" but "${lines[0].slice(0, 60)}". Has BEA changed the layout?`);
  return lines.slice(1).map((l) => nipaLine(l, series)).filter(Boolean);
}

/** "Wed, 25 Nov 2026 13:30:03 GMT" -> "2026-11-25" (the day BEA's file was last changed, in UTC): the key of the saved release. */
export const releaseDay = (lastModified) => {
  const t = Date.parse(lastModified ?? '');
  if (Number.isNaN(t)) throw new Error(`BEA's answer has no Last-Modified date (${lastModified}), which is what names its release`);
  return new Date(t).toISOString().slice(0, 10);
};

/**
 * BEA's file of every quarterly series of the national accounts (about 36 MB), asked for only if it has changed since
 * `since` (an HTTP date, from the newest saved release's manifest entry). Returns { notModified: true } on HTTP 304.
 * Otherwise the body is read as it arrives and only the A191RC rows are kept, with the file's SHA-256 and size.
 * Returns { rows, request: { url, last_modified, file_sha256, file_bytes }, release (YYYY-MM-DD), last_modified }.
 */
export async function fetchBea(since = null) {
  return attempt(BEA_URL, async (signal) => {
    const res = await fetch(BEA_URL, { headers: { 'user-agent': UA, ...(since ? { 'if-modified-since': since } : {}) }, signal });
    if (res.status === 304) return { notModified: true };
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const lastModified = res.headers.get('last-modified');
    const release = releaseDay(lastModified);
    const hash = createHash('sha256');
    const decoder = new TextDecoder();
    let bytes = 0, rest = '', first = null;
    const rows = [];
    const take = (line) => {
      if (first === null) {
        first = line;
        if (line.trim() !== NIPA_HEADER) throw new Error(`BEA's file does not begin "${NIPA_HEADER}" but "${line.slice(0, 60)}". Has BEA changed the layout?`);
        return;
      }
      const row = nipaLine(line);
      if (row) rows.push(row);
    };
    for await (const chunk of res.body) {
      hash.update(chunk);
      bytes += chunk.length;
      const lines = (rest + decoder.decode(chunk, { stream: true })).split(/\r?\n/);
      rest = lines.pop();
      lines.forEach(take);
    }
    rest += decoder.decode();
    if (rest) take(rest);
    if (!rows.length) throw new Error(`BEA's file has no rows of series ${GDP_SERIES}`);
    return { rows, release, last_modified: lastModified, request: { url: BEA_URL, last_modified: lastModified, file_sha256: hash.digest('hex'), file_bytes: bytes } };
  }, { timeout: 600_000 });
}

// ---- BLS: CPI-U, a decade at a time ----

export const BLS_URL = 'https://api.bls.gov/publicAPI/v1/timeseries/data/';
/** The first year of the decade a date falls in: the key of BLS's saved file. Version 1 of BLS's API answers up to 10 years. */
export const decadeOf = (date) => String(Math.floor(Number(String(date).slice(0, 4)) / 10) * 10);

/**
 * The decade to ask BLS for: that of the newest month FRED's CPI-U has a value for (`rows` as saved, each
 * { observation_date, value }), or of `now` when there is none. FRED republishes BLS's months, so BLS has published a
 * month of that decade. Today's date would not do: from 1 January of a decade's first year until BLS publishes its
 * January, in mid-February, BLS has no month of the new decade, and December of the decade before is still to come.
 */
export function blsDecade(rows, now) {
  const newest = (rows ?? []).filter((r) => /^\d/.test(r.value ?? '')).map((r) => r.observation_date).sort().at(-1);
  return decadeOf(newest ?? now);
}

/**
 * The months in BLS's answer, as published. An answer that is not a success, or has no month of the series, is no
 * answer: BLS answers so when its limit of requests a day is reached ("REQUEST_NOT_PROCESSED"), and for years it has
 * no month of. fetchBls asks again, and then gives up on it as on a request that failed: it is not a refusal.
 */
function blsMonths(body) {
  if (body?.status !== 'REQUEST_SUCCEEDED') throw new Error(`BLS answered "${body?.status}"${body?.message?.length ? `: ${body.message.join(' ')}` : ''}`);
  const series = body.Results?.series?.find((s) => s.seriesID === CPI_SERIES);
  if (!series?.data?.length) throw new Error(`BLS's answer has no data for series ${CPI_SERIES}`);
  return series.data;
}

/** BLS's answer for one decade as rows { year, period, value, footnotes } as published. An answer with a year outside the decade is refused. */
export function parseBls(body, decade) {
  const from = Number(decade), to = from + 9;
  const data = blsMonths(body);
  const outside = data.filter((d) => !(Number(d.year) >= from && Number(d.year) <= to));
  if (outside.length) throw new Error(`BLS was asked for ${from} to ${to} and answered with ${outside.length} month(s) outside it (${outside.slice(0, 3).map((d) => `${d.year} ${d.period}`).join(', ')}), so the answer is not taken for that decade`);
  return data
    .map((d) => ({ year: d.year, period: d.period, value: d.value, footnotes: (d.footnotes ?? []).filter((f) => f && Object.keys(f).length) }))
    .sort((a, b) => (a.year === b.year ? (a.period < b.period ? -1 : 1) : Number(a.year) - Number(b.year)));
}

export async function fetchBls(decade) {
  const request = { seriesid: [CPI_SERIES], startyear: decade, endyear: String(Number(decade) + 9) };
  const body = await attempt(BLS_URL, async (signal) => {
    const res = await fetch(BLS_URL, { method: 'POST', headers: { 'user-agent': UA, 'content-type': 'application/json' }, body: JSON.stringify(request), signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const answer = await res.json();
    // No months, or no success, is asked for again like a failed request (see blsMonths).
    blsMonths(answer);
    return answer;
  });
  return { rows: parseBls(body, decade), request: { url: BLS_URL, body: request } };
}

// ---- Census Bureau: population on 1 July ----

const POPEST = 'https://www2.census.gov/programs-surveys/popest';
/**
 * The three files that are not revised any more, each downloaded only when it is not saved intact (fetch.mjs):
 *   1900-1999  the nation on 1 July, 1900 to 1999 (resident population; plus armed forces overseas 1940 to 1979;
 *              without Alaska and Hawaii before 1950), as the file's own note says
 *   2000-2010  the intercensal estimates of the nation by month, of which 1 July is kept
 *   v2020      the 2020 vintage of the nation and each state on 1 July, 2010 to 2020
 */
export const CENSUS_PINNED = {
  '1900-1999': { url: `${POPEST}/tables/1900-1980/national/totals/popclockest.txt`, title: 'Historical National Population Estimates: July 1, 1900 to July 1, 1999' },
  '2000-2010': { url: `${POPEST}/datasets/2000-2010/intercensal/national/us-est00int-tot.csv`, title: 'Intercensal Estimates of the Resident Population of the United States, monthly, April 2000 to July 2010' },
  v2020: { url: `${POPEST}/datasets/2010-2020/state/totals/nst-est2020-alldata.csv`, title: 'Annual Estimates of the Resident Population for the United States, Regions, States, and Puerto Rico, Vintage 2020 (2010 to 2020)' },
};
export const CENSUS_LISTING = `${POPEST}/datasets/`;


const STATE_CODES = {
  '01': 'AL', '02': 'AK', '04': 'AZ', '05': 'AR', '06': 'CA', '08': 'CO', '09': 'CT', '10': 'DE', '11': 'DC', '12': 'FL', '13': 'GA', '15': 'HI', '16': 'ID',
  '17': 'IL', '18': 'IN', '19': 'IA', '20': 'KS', '21': 'KY', '22': 'LA', '23': 'ME', '24': 'MD', '25': 'MA', '26': 'MI', '27': 'MN', '28': 'MS', '29': 'MO',
  '30': 'MT', '31': 'NE', '32': 'NV', '33': 'NH', '34': 'NJ', '35': 'NM', '36': 'NY', '37': 'NC', '38': 'ND', '39': 'OH', '40': 'OK', '41': 'OR', '42': 'PA',
  '44': 'RI', '45': 'SC', '46': 'SD', '47': 'TN', '48': 'TX', '49': 'UT', '50': 'VT', '51': 'VA', '53': 'WA', '54': 'WV', '55': 'WI', '56': 'WY', '72': 'PR',
};

/** popclockest.txt: one row per " July 1, 1999      272,690,813 ..." line, the population as published (with its commas). */
export function parsePopClock(textOf) {
  const rows = [];
  textOf.split(/\r?\n/).forEach((l, i) => {
    const m = /^\s*July 1, (\d{4})\s+([\d,]+)\s/.exec(l);
    if (m) rows.push({ line: i + 1, place: 'US', fips: '00', name: 'United States', year: m[1], population: m[2] });
  });
  if (!/National population data for the years 1940 to 1979 cover the resident population plus Armed Forces overseas/.test(textOf.replace(/\s+/g, ' '))) throw new Error('popclockest.txt no longer says which years cover the armed forces overseas. Has the Census Bureau changed the file?');
  return rows;
}

const csvRows = (textOf) => textOf.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split(','));

/** us-est00int-tot.csv (YEAR,MONTH,TOT_POP): the rows for 1 July (MONTH 7). */
export function parseIntercensal(textOf) {
  const [head, ...lines] = csvRows(textOf);
  const at = (name) => head.indexOf(name);
  if (at('YEAR') < 0 || at('MONTH') < 0 || at('TOT_POP') < 0) throw new Error(`us-est00int-tot.csv has no YEAR, MONTH and TOT_POP columns: ${head.join(',').slice(0, 80)}`);
  return lines.map((c, i) => ({ c, line: i + 2 })).filter(({ c }) => c[at('MONTH')] === '7').map(({ c, line }) => ({ line, place: 'US', fips: '00', name: 'United States', year: c[at('YEAR')], population: c[at('TOT_POP')] }));
}

/**
 * NST-ESTyyyy-ALLDATA.csv: the nation (SUMLEV 010), each state and DC, and Puerto Rico (SUMLEV 040), one row per
 * place and year of its POPESTIMATEyyyy columns. Regions and divisions are left out.
 */
export function parseStateTotals(textOf) {
  const [head, ...lines] = csvRows(textOf);
  const at = (name) => head.indexOf(name);
  const years = head.map((h, i) => [/^POPESTIMATE(\d{4})$/.exec(h)?.[1], i]).filter(([y]) => y);
  if (at('SUMLEV') < 0 || at('STATE') < 0 || at('NAME') < 0 || !years.length) throw new Error(`The Census file has no SUMLEV, STATE, NAME and POPESTIMATE columns: ${head.join(',').slice(0, 80)}`);
  const rows = [];
  lines.forEach((c, i) => {
    const level = c[at('SUMLEV')], fips = c[at('STATE')];
    const place = level === '010' ? 'US' : level === '040' ? STATE_CODES[fips] : null;
    if (level === '040' && !place) throw new Error(`The Census file has a state with the code ${fips}, ${c[at('NAME')]}, that OpenGov does not know`);
    if (!place) return;
    // An empty cell is no estimate (so a place's year that a newer vintage lacks is a lost entry); anything else must be a count.
    for (const [year, col] of years) {
      if (c[col] === undefined || c[col] === '') continue;
      if (!/^\d+$/.test(c[col])) throw new Error(`The Census file gives ${c[at('NAME')]} on 1 July ${year} as "${c[col]}", which is not a count of people`);
      rows.push({ line: i + 2, place, fips: level === '010' ? '00' : fips, name: c[at('NAME')], year, population: c[col] });
    }
  });
  return rows;
}

/** The parser for a Census file, by its key. */
export const censusParser = (key) => (key === '1900-1999' ? parsePopClock : key === '2000-2010' ? parseIntercensal : parseStateTotals);

/**
 * The newest vintage the Census Bureau publishes: the folder "2020-YYYY/" with the largest YYYY in its listing of
 * datasets, and in its state/totals/ folder the file named like NST-EST2025-ALLDATA.csv. Two requests.
 * Returns { key: 'v2025', url, title }.
 */
export async function newestVintage() {
  const listing = await text(CENSUS_LISTING);
  const folders = [...listing.matchAll(/href="(2020-(20\d\d))\/"/g)].map((m) => m[1]).sort();
  if (!folders.length) throw new Error(`The Census Bureau's listing ${CENSUS_LISTING} has no folder "2020-YYYY/"`);
  const folder = `${CENSUS_LISTING}${folders.at(-1)}/state/totals/`;
  const file = /href="((?:[^"/]*\/)?(nst-est(\d{4})-alldata\.csv))"/i.exec(await text(folder));
  if (!file) throw new Error(`${folder} has no file named like NST-EST2025-ALLDATA.csv`);
  return { key: `v${file[3]}`, url: `${folder}${file[2]}`, title: `Annual Estimates of the Resident Population for the United States, States, and Puerto Rico, Vintage ${file[3]} (2020 to ${file[3]})` };
}

/**
 * One Census file, read with its parser. Returns { rows, request: { url, title } }. The rows are the file's figures as
 * published, each with its line, so a file republished with the same figures is the same saved copy.
 */
export async function fetchCensus(key, url, title) {
  const body = await text(url);
  const rows = censusParser(key)(body);
  if (!rows.length) throw new Error(`${url} has no population rows`);
  return { rows, request: { url, title } };
}
