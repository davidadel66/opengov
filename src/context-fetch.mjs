// Downloads the three context sources (see sources.mjs, role "context"): BEA's quarterly GDP, with BEA's quarterly series for
// the Charts tab read from the same file, BLS's CPI-U, with BLS's monthly series for the Charts tab in the same request, and
// the Census Bureau's population estimates; and BEA's monthly series for the Charts tab, from BEA's file of monthly series.
// Each function returns { rows, request } as read from the answer, with every value as published; fetch.mjs decides
// what is saved, holds a new release to the newest saved one, and writes nothing until every source has answered.
// The parsers are exported so the tests can read made-up answers with them.

import { createHash } from 'node:crypto';
import { GDP_SERIES, CPI_SERIES, vintageOrder } from './perspective.mjs';
import { SOURCES } from './sources.mjs';

export { GDP_SERIES, CPI_SERIES, vintageOrder };

const UA = 'opengov-data-pipeline';

/**
 * Do `work`, asking again after a failure, up to `tries` times. An error marked `final` is an answer that asking again
 * would not change (BLS's daily limit), so it is not asked again, and the error thrown is marked `final` too. Either way the
 * error says how many times it was asked. An error marked `refused` (see `refusal`) is an answer that came and is not taken:
 * it is thrown as it is, at once, so that fetch.mjs counts it as a refused answer, not as no answer.
 */
export async function attempt(url, work, { tries = 4, timeout = 120_000 } = {}) {
  for (let n = 1; ; n++) {
    try {
      return await work(AbortSignal.timeout(timeout));
    } catch (err) {
      if (err.refused) throw err;
      if (err.final || n >= tries) throw Object.assign(new Error(`${url}\n  failed after ${n} attempt${n === 1 ? '' : 's'}: ${err.message}`), { final: Boolean(err.final) });
      await new Promise((r) => setTimeout(r, 1000 * n));
    }
  }
}

/**
 * An answer that came, whole, and is not taken because it is not laid out as OpenGov reads it (a changed header, a line of a series
 * kept that is not a period and a value): asking again would get the same, and a source that keeps answering so has changed, which
 * a person has to look at. So it is a refused answer, as a lost entry or a moved reference year is: the saved copy is kept, and the
 * same refusal in the next run fails the run (fetch.mjs, summary.mjs).
 */
export const refusal = (err) => Object.assign(typeof err === 'string' ? new Error(err) : err, { refused: true });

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
/**
 * The chart series read from BEA's file in the same pass as GDP (sources.mjs bea_series), by BEA's code: real GDP in chained
 * dollars, its percent change at an annual rate, and the implicit price deflator for GDP.
 */
export const BEA_SERIES = Object.keys(SOURCES.bea_series.series_units);

/**
 * One line of BEA's file, `A191RC,2025Q3,"31,180,493"`, as { series, period, value } with the value as published, for a line
 * of `series` (a code, or a list of codes); null for any other series.
 */
export function nipaLine(line, series = GDP_SERIES) {
  const code = [].concat(series).find((c) => line.startsWith(`${c},`));
  if (!code) return null;
  const m = /^([A-Z0-9]+),(\d{4}Q[1-4]),"?([-\d,.]+)"?$/.exec(line.trim());
  if (!m) throw new Error(`BEA's file has a line for ${code} that is not a quarter and a value: ${line.slice(0, 80)}`);
  return { series: m[1], period: m[2], value: m[3] };
}

/** The rows of `series` (a code, or a list of codes) in the whole text of BEA's file, after checking its header. */
export function parseNipa(textOf, series = GDP_SERIES) {
  const lines = textOf.split(/\r?\n/);
  if (lines[0].trim() !== NIPA_HEADER) throw new Error(`BEA's file does not begin "${NIPA_HEADER}" but "${lines[0].slice(0, 60)}". Has BEA changed the layout?`);
  return lines.slice(1).map((l) => nipaLine(l, series)).filter(Boolean);
}

const codeOrder = (c) => BEA_SERIES.indexOf(c);
/** BEA's reference year, as OpenGov names it (sources.mjs bea_series): the year of its chained dollars and of 100 on its implicit price deflator. */
export const BEA_REFERENCE_YEAR = String(SOURCES.bea_series.reference_year);
const mean = (xs) => xs.reduce((t, x) => t + x, 0) / xs.length;

/**
 * The chart series as read from BEA's file (`series`, the lines of BEA_SERIES as read; `bad`, why any other line of theirs
 * could not be read; `rows`, GDP's), checked. Refused, with the reason:
 *   - a line of one that is not a quarter and a value, or a quarter of one given twice;
 *   - a file whose reference year is not BEA_REFERENCE_YEAR, the year the Charts tab's units name: the implicit price deflator
 *     does not average 100 over its quarters (within 0.5), or real GDP does not average current-dollar GDP over them
 *     (within 0.5%). Each holds by BEA's definitions in the reference year; moving it moves them by the inflation between
 *     the two years. A value is never rescaled.
 * Returns { rows, missing }: the rows series by series in BEA_SERIES's order, each oldest quarter first (so a file BEA writes
 * in another order is the same saved file), and the codes the file has no line of.
 */
export function beaSeriesOf({ series = [], bad = [], rows: gdp = [] }) {
  if (bad.length) throw new Error(`${bad[0]}${bad.length > 1 ? ` (and ${bad.length - 1} more line(s) like it)` : ''}`);
  const keys = series.map((r) => `${r.series} ${r.period}`);
  const twice = [...new Set(keys.filter((k, i) => keys.indexOf(k) !== i))];
  if (twice.length) throw new Error(`BEA's file gives ${twice.length} quarter(s) of its chart series twice (${twice.slice(0, 3).join(', ')}), so it is not taken for them`);
  const year = (code, list) => list.filter((r) => r.series === code && r.period.startsWith(`${BEA_REFERENCE_YEAR}Q`)).map((r) => Number(r.value.replace(/,/g, '')));
  const moved = `BEA has moved the year its chained dollars and implicit price deflator are given in, and OpenGov names ${BEA_REFERENCE_YEAR} (bea_series.reference_year in src/sources.mjs, and the Charts tab's units). The file is not taken for the chart series until OpenGov is changed to the new year`;
  const deflator = year('A191RD', series), real = year('A191RX', series), nominal = year(GDP_SERIES, gdp);
  if (deflator.length === 4 && Math.abs(mean(deflator) - 100) > 0.5) throw new Error(`BEA's GDP implicit price deflator (A191RD) averages ${mean(deflator).toFixed(3)} over the quarters of ${BEA_REFERENCE_YEAR}, not 100: ${moved}`);
  if (real.length === 4 && nominal.length === 4 && Math.abs(mean(real) / mean(nominal) - 1) > 0.005) throw new Error(`BEA's real GDP (A191RX) averages ${(mean(real) / mean(nominal) * 100).toFixed(2)}% of current-dollar GDP over the quarters of ${BEA_REFERENCE_YEAR}, not 100%: ${moved}`);
  const sorted = [...series].sort((a, b) => codeOrder(a.series) - codeOrder(b.series) || (a.period < b.period ? -1 : a.period > b.period ? 1 : 0));
  return { rows: sorted, missing: BEA_SERIES.filter((c) => !series.some((r) => r.series === c)) };
}

/** "Wed, 25 Nov 2026 13:30:03 GMT" -> "2026-11-25" (the day BEA's file was last changed, in UTC): the key of the saved release. */
export const releaseDay = (lastModified) => {
  const t = Date.parse(lastModified ?? '');
  if (Number.isNaN(t)) throw new Error(`BEA's answer has no Last-Modified date (${lastModified}), which is what names its release`);
  return new Date(t).toISOString().slice(0, 10);
};

/**
 * BEA's file of every quarterly series of the national accounts (about 36 MB), asked for only if it has changed since
 * `since` (an HTTP date, from the manifest), or in full when `since` is null. Returns { notModified: true } on HTTP 304.
 * Otherwise the body is read as it arrives, once, and two sets of rows are kept, with the file's SHA-256 and size: GDP's
 * (A191RC), as before, and the chart series' (BEA_SERIES), as read, with any line of theirs that could not be read in
 * `bad` (beaSeriesOf checks them, so that a fault in them does not cost GDP). A line of GDP that cannot be read stops the
 * whole answer, as it always has.
 * Returns { rows, series, bad, request: { url, last_modified, file_sha256, file_bytes }, release (YYYY-MM-DD), last_modified }.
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
    const rows = [], series = [], bad = [];
    const take = (line) => {
      if (first === null) {
        first = line;
        if (line.trim() !== NIPA_HEADER) throw refusal(`BEA's file does not begin "${NIPA_HEADER}" but "${line.slice(0, 60)}". Has BEA changed the layout? The answer is not taken until OpenGov is changed to read it`);
        return;
      }
      let row;
      try {
        row = nipaLine(line);
      } catch (err) {
        throw refusal(err);
      }
      if (row) return rows.push(row);
      try {
        const other = nipaLine(line, BEA_SERIES);
        if (other) series.push(other);
      } catch (err) {
        bad.push(err.message);
      }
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
    // A file read to its end without a line of GDP: BEA has renamed or dropped the series (a file cut off in transfer fails the read).
    if (!rows.length) throw refusal(`BEA's file has no rows of series ${GDP_SERIES}`);
    return { rows, series, bad, release, last_modified: lastModified, request: { url: BEA_URL, last_modified: lastModified, file_sha256: hash.digest('hex'), file_bytes: bytes } };
  }, { timeout: 600_000 });
}

// ---- BEA: the monthly chart series, from NipaDataM.txt ----

/** BEA's file of every monthly series of the national accounts (about 37 MB), written as NipaDataQ.txt is, a month a line. */
export const BEA_MONTHLY_URL = SOURCES.bea_series_monthly.url;
/** The monthly chart series kept (sources.mjs bea_series_monthly), by BEA's code. */
export const BEA_MONTHLY = Object.keys(SOURCES.bea_series_monthly.series_units);
/** The two price indexes of BEA_MONTHLY, which are 100 over the months of BEA's reference year. */
const PCE_INDEXES = ['DPCERG', 'DPCCRG'];

/** One line of BEA's monthly file, `DPCERG,2026M10,"132.703"`, as { series, period, value } with the value as published, for a line of `codes`; null for any other series. */
export function nipaMonthLine(line, codes = BEA_MONTHLY) {
  const code = codes.find((c) => line.startsWith(`${c},`));
  if (!code) return null;
  const m = /^([A-Z0-9]+),(\d{4}M(?:0[1-9]|1[0-2])),"?([-\d,.]+)"?$/.exec(line.trim());
  if (!m) throw new Error(`BEA's monthly file has a line for ${code} that is not a month and a value: ${line.slice(0, 80)}`);
  return { series: m[1], period: m[2], value: m[3] };
}

/**
 * The monthly chart series as read from BEA's file (`series`, the lines of BEA_MONTHLY as read; `bad`, why any other line of theirs
 * could not be read), checked. Refused, with the reason: a line of one that is not a month and a value, a month of one given twice,
 * or a file whose reference year is not BEA_REFERENCE_YEAR (either price index of personal consumption expenditures does not
 * average 100 over its months, within 0.5: BEA rebases every chained series at once, the real income series with them).
 * Returns { rows, missing }: the rows series by series in BEA_MONTHLY's order, each oldest month first, and the codes the file has
 * no line of.
 */
export function beaMonthlyOf({ series = [], bad = [] }) {
  if (bad.length) throw new Error(`${bad[0]}${bad.length > 1 ? ` (and ${bad.length - 1} more line(s) like it)` : ''}`);
  const keys = series.map((r) => `${r.series} ${r.period}`);
  const twice = [...new Set(keys.filter((k, i) => keys.indexOf(k) !== i))];
  if (twice.length) throw new Error(`BEA's monthly file gives ${twice.length} month(s) of its chart series twice (${twice.slice(0, 3).join(', ')}), so it is not taken for them`);
  for (const code of PCE_INDEXES) {
    const year = series.filter((r) => r.series === code && r.period.startsWith(`${BEA_REFERENCE_YEAR}M`)).map((r) => Number(r.value.replace(/,/g, '')));
    if (year.length === 12 && Math.abs(mean(year) - 100) > 0.5) throw new Error(`BEA's price index ${code} averages ${mean(year).toFixed(3)} over the months of ${BEA_REFERENCE_YEAR}, not 100: BEA has moved the year its chained dollars and price indexes are given in, and OpenGov names ${BEA_REFERENCE_YEAR} (bea_series_monthly.reference_year in src/sources.mjs, and the Charts tab's units). The file is not taken for the chart series until OpenGov is changed to the new year`);
  }
  const order = (c) => BEA_MONTHLY.indexOf(c);
  const rows = [...series].sort((a, b) => order(a.series) - order(b.series) || (a.period < b.period ? -1 : a.period > b.period ? 1 : 0));
  return { rows, missing: BEA_MONTHLY.filter((c) => !series.some((r) => r.series === c)) };
}

/**
 * BEA's monthly file, asked for only if it has changed since `since` (an HTTP date, from the manifest), or in full when `since` is
 * null. Returns { notModified: true } on HTTP 304. Otherwise the body is read as it arrives, once, and only the lines of BEA_MONTHLY
 * are kept, as read, with any of theirs that could not be read in `bad` (beaMonthlyOf checks them), and the file's SHA-256 and size.
 * Returns { series, bad, request: { url, last_modified, file_sha256, file_bytes }, release (YYYY-MM-DD), last_modified }.
 */
export async function fetchBeaMonthly(since = null) {
  return attempt(BEA_MONTHLY_URL, async (signal) => {
    const res = await fetch(BEA_MONTHLY_URL, { headers: { 'user-agent': UA, ...(since ? { 'if-modified-since': since } : {}) }, signal });
    if (res.status === 304) return { notModified: true };
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const lastModified = res.headers.get('last-modified');
    const release = releaseDay(lastModified);
    const hash = createHash('sha256');
    const decoder = new TextDecoder();
    let bytes = 0, rest = '', first = null;
    const series = [], bad = [];
    const take = (line) => {
      if (first === null) {
        first = line;
        if (line.trim() !== NIPA_HEADER) throw refusal(`BEA's monthly file does not begin "${NIPA_HEADER}" but "${line.slice(0, 60)}". Has BEA changed the layout? The answer is not taken until OpenGov is changed to read it`);
        return;
      }
      try {
        const row = nipaMonthLine(line);
        if (row) series.push(row);
      } catch (err) {
        bad.push(err.message);
      }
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
    if (first === null) throw new Error('BEA\'s monthly file is empty');
    return { series, bad, release, last_modified: lastModified, request: { url: BEA_MONTHLY_URL, last_modified: lastModified, file_sha256: hash.digest('hex'), file_bytes: bytes } };
  }, { timeout: 600_000 });
}

// ---- BLS: CPI-U and the chart series, a decade at a time ----

export const BLS_URL = 'https://api.bls.gov/publicAPI/v1/timeseries/data/';
/** The first year of the decade a date falls in: the key of BLS's saved file. Version 1 of BLS's API answers up to 10 years. */
export const decadeOf = (date) => String(Math.floor(Number(String(date).slice(0, 4)) / 10) * 10);
/** The chart series asked for with CPI-U in every request (sources.mjs bls_series): 11 series of the 25 a request may carry. */
export const BLS_SERIES = Object.keys(SOURCES.bls_series.series_units);
/** The earliest decade saved: CPI-U's months from July 1939, fiscal year 1940's first, are in it. */
export const BLS_FIRST_DECADE = '1930';
/** How many earlier decades one run asks for, one request each, besides the current decade. */
export const BLS_PER_RUN = 2;

/**
 * The earlier decades not saved whole (`saved(decade)` is false while either of the two files of the decade is missing),
 * from the 1930s to the decade before `current`, newest first: the order they are asked for in, so the saved decades run
 * back from the current one without a break.
 */
export function blsBackfill(current, saved) {
  const out = [];
  for (let d = Number(current) - 10; d >= Number(BLS_FIRST_DECADE); d -= 10) if (!saved(String(d))) out.push(String(d));
  return out;
}

/** The newest month, 'YYYY-MM', that saved BLS rows ({ year, period, value }) give a value for; undefined when none does. */
export const newestMonth = (rows) => (rows ?? []).filter((r) => MONTH.test(r.period) && VALUE.test(String(r.value))).map((r) => `${r.year}-${r.period.slice(1)}`).sort().at(-1);

/**
 * The decades a run asks BLS for besides the earlier ones not saved yet (blsBackfill), from what is saved of it:
 *   current   the decade of the newest month of CPI-U saved with a value (`cpi`, the rows of the saved bls_cpi files), or of
 *             `now` when none is: BLS has published a month of it. Asked for on every run, and BLS must answer with a month
 *             of it. Today's date would not do: from 1 January of a decade's first year until BLS publishes its January, in
 *             mid-February, BLS has no month of the new decade, and December of the decade before is still to come.
 *   next      the decade after, while the newest month saved is December of the current decade's last year: BLS publishes
 *             the new decade's first months some weeks into it, so until then it may answer with none (not required).
 *   previous  the decade before, while a month of it saved here is marked preliminary (`preliminary(decade)`): BLS revises
 *             those months in its next releases and then drops the mark, which a decade no longer asked for would keep.
 * Returns { current, next, previous }, each a decade's first year, or null.
 */
export function blsDecades(cpi, now, preliminary = () => false) {
  const newest = newestMonth(cpi);
  const current = decadeOf(newest ?? now);
  const before = String(Number(current) - 10);
  return {
    current,
    next: newest && newest === `${Number(current) + 9}-12` ? String(Number(current) + 10) : null,
    previous: Number(before) >= Number(BLS_FIRST_DECADE) && preliminary(before) ? before : null,
  };
}

/** Whether saved BLS rows mark a month preliminary: BLS's footnote code P. */
export const hasPreliminary = (rows) => (rows ?? []).some((r) => (r.footnotes ?? []).some((f) => f?.code === 'P'));

/**
 * Whether BLS answered at all. An answer that is not a success, or one that says the limit of requests a day is reached
 * (BLS answers "REQUEST_NOT_PROCESSED" then), is no answer, and asking again the same day would not change it: the error
 * is `final`. An answer with no month of any series asked for is no answer either when `required` (the current decade,
 * of which a month is saved, so BLS has published one): that is asked for again like a request that failed. Neither is a
 * refusal.
 */
function blsAnswered(body, required) {
  const said = body?.message?.length ? `: ${body.message.join(' ')}` : '';
  const no = (message, final) => Object.assign(new Error(message), { final });
  if (body?.status !== 'REQUEST_SUCCEEDED') throw no(`BLS answered "${body?.status}"${said}`, true);
  if ((body.message ?? []).some((m) => /daily (threshold|limit)/i.test(m))) throw no(`BLS answered that its limit of requests a day is reached${said}`, true);
  if (required && !(body.Results?.series ?? []).some((s) => s?.data?.length)) throw no('BLS\'s answer has no month of any series asked for', false);
}

const MONTH = /^M(0[1-9]|1[0-2])$/;
const VALUE = /^-?\d+(\.\d+)?$/;
const byMonth = (a, b) => (a.year === b.year ? (a.period < b.period ? -1 : 1) : Number(a.year) - Number(b.year));

/**
 * The months of one series in BLS's answer for one decade, as published: [{ year, period, value, footnotes }], oldest
 * first; none when BLS has none (it then lists the series with no data, and says so in its messages). BLS's annual
 * average (M13) is not kept. Refused, each with the reason: a year outside the decade asked for, a period that is not a
 * month, a month given twice, or a value that is neither a number nor BLS's "-" (a month it did not publish).
 */
function blsMonths(body, decade, id) {
  const from = Number(decade), to = from + 9;
  const data = (body.Results?.series ?? []).filter((s) => s?.seriesID === id).flatMap((s) => s.data ?? []);
  const outside = data.filter((d) => !(Number(d.year) >= from && Number(d.year) <= to));
  if (outside.length) throw new Error(`BLS was asked for ${from} to ${to} and answered with ${outside.length} month(s) outside it (${outside.slice(0, 3).map((d) => `${d.year} ${d.period}`).join(', ')}), so the answer is not taken for that decade`);
  const months = data.filter((d) => d.period !== 'M13');
  const odd = months.filter((d) => !MONTH.test(d.period));
  if (odd.length) throw new Error(`BLS answered series ${id} with ${odd.length} period(s) that are not months (${odd.slice(0, 3).map((d) => `${d.year} ${d.period}`).join(', ')})`);
  const keys = months.map((d) => `${d.year}-${d.period}`);
  const twice = keys.filter((k, i) => keys.indexOf(k) !== i);
  if (twice.length) throw new Error(`BLS answered series ${id} with ${twice.length} month(s) given twice (${twice.slice(0, 3).join(', ')})`);
  const bad = months.filter((d) => d.value !== '-' && !VALUE.test(String(d.value)));
  if (bad.length) throw new Error(`BLS gives series ${id} for ${bad.slice(0, 3).map((d) => `${d.year} ${d.period} as "${d.value}"`).join(', ')}, which is neither a number nor "-"`);
  return months.map((d) => ({ year: d.year, period: d.period, value: d.value, footnotes: (d.footnotes ?? []).filter((f) => f && Object.keys(f).length) })).sort(byMonth);
}

/** CPI-U's months in BLS's answer for one decade: the rows of bls_cpi/<decade>.json, { year, period, value, footnotes }. */
export const parseBls = (body, decade) => blsMonths(body, decade, CPI_SERIES);

/** The chart series' months in BLS's answer for one decade: the rows of bls_series/<decade>.json, { series, year, period, value, footnotes }, series by series in the order asked. */
export const parseBlsSeries = (body, decade, ids = BLS_SERIES) => ids.flatMap((series) => blsMonths(body, decade, series).map((r) => ({ series, ...r })));

/**
 * One request for one decade, carrying CPI-U and every chart series. Returns { body, request: { url, body } }: the answer
 * is read into each file's rows by parseBls and parseBlsSeries, so that one file's rows can be refused and the other's kept.
 * `required`: the decade must have a month (see blsAnswered).
 */
export async function fetchBls(decade, { required = true } = {}) {
  const request = { seriesid: [CPI_SERIES, ...BLS_SERIES], startyear: decade, endyear: String(Number(decade) + 9) };
  const body = await attempt(BLS_URL, async (signal) => {
    const res = await fetch(BLS_URL, { method: 'POST', headers: { 'user-agent': UA, 'content-type': 'application/json' }, body: JSON.stringify(request), signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const answer = await res.json();
    blsAnswered(answer, required);
    return answer;
  });
  return { body, request: { url: BLS_URL, body: request } };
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
