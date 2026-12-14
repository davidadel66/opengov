// What the downloader tests share: the saved downloads they read their expectations from, the manifest
// they start from, a canned network that answers from those saved downloads, and temporary copies of
// data/raw/ to run the real downloader in. Nothing here touches the network or the project's own data/raw/.
// (Three test files use it, so that they run side by side: fetch.test.mjs, fetch-detail.test.mjs and fetch-whole.test.mjs.)

import { after } from 'node:test';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchAllSources, STATEMENT_TABLES } from '../src/fetch.mjs';
import { compute, readRawFiles, writeExport } from '../src/build.mjs';
import { downloadedAt, checkedAt, SOURCES, OMB_EDITION, OMB_FILES, CBO_VINTAGES, CBO_CATALOG, cboUrl } from '../src/sources.mjs';
import { workbookOf, XLSX_TYPE } from './workbook.mjs';
import { updateSummary } from '../src/summary.mjs';
import { blsBackfill, blsDecades, hasPreliminary, BLS_PER_RUN } from '../src/context-fetch.mjs';
import { YIELD_SOURCES, yieldYears } from '../src/yields.mjs';
import { deflateRawSync, crc32 } from 'node:zlib';
import { FED_DDP, CENSUS_INDICATORS, censusSeries, INCOME_TABLE, FHFA_HPI } from '../src/sources.mjs';
import { NO_VALUE, releaseOfKey } from '../src/fed-ddp.mjs';
import { dtsYears } from '../src/dts.mjs';
import { summarize } from '../src/validate.mjs';
import { WEEKLY as REF_WEEKLY, NARA, CDIR, REFERENCE_SOURCES } from '../src/terms.mjs';
import { pageOf } from './terms-fixture.mjs';
import { TYPES as BILL_KINDS, keyOf as billKey, zipName, fileUrl, minuteOf } from '../src/billstatus.mjs';

export const SAVED = fileURLToPath(new URL('../data/raw', import.meta.url));
// Each saved file is read once. Nothing below changes what it returns; a test that alters an answer copies the rows.
export const read = new Map();
export const saved = (p) => read.get(p) ?? read.set(p, JSON.parse(readFileSync(join(SAVED, p), 'utf8'))).get(p);
export const AS_SAVED = saved('manifest.json');
export const fiscalYearOf = (date) => Number(date.slice(0, 4)) + (Number(date.slice(5, 7)) >= 10 ? 1 : 0);
export const NEWEST_FY = Math.max(...AS_SAVED.files.filter((f) => f.source === 'mts_table_9').map((f) => fiscalYearOf(f.record_date)));
// The manifest every test starts from: the saved one, as it stands right after a run in which all the
// USAspending detail was due, so that every year of it was set against the source in that run (the two
// newest downloaded again, each older year compared). In the real manifest the older years wait their
// turn, one per run, so whose turn it is changes from day to day; started from here, the tests do not
// depend on that.
const { recipient_lists_tried_through: turnReached, problems: lastRunProblems, ...asSaved } = AS_SAVED;
export const MANIFEST = {
  // (Without the place the real runs have reached in retrying recipient lists: the tests start at the first one.
  // And without the last real run's problems: a refusal recorded there would make each test's own refusal
  // look like the second in a row, so the tests would fail on any day the real run refused an answer.)
  ...asSaved,
  problems: [],
  // (So are the weekly pages of who held office: a run from here does not ask for them until a week on, when it downloads the newest
  // years of USAspending detail again and so leaves them for the next run.)
  files: AS_SAVED.files.map((f) => (['usaspending_explorer', 'usaspending_state_detail', ...REF_WEEKLY].includes(f.source) ? { ...f, checked_at: AS_SAVED.fetched_at } : f)),
};
// A manifest entry as a run hands it on when it has not touched the file: with both of its times written out.
export const asListed = (f) => ({ ...f, downloaded_at: downloadedAt(MANIFEST, f), checked_at: checkedAt(MANIFEST, f) });
// A minute after that run, so no saved year of USAspending detail is due for anything.
export const NOW = new Date(Date.parse(MANIFEST.fetched_at) + 60_000).toISOString();
export const DAY = 86_400_000;
export const later = (days, from = MANIFEST.fetched_at) => new Date(Date.parse(from) + days * DAY).toISOString();
/**
 * A time with hours of its calendar day (UTC) still to come: NOW, or, when NOW is late in its day, 06:00 the next morning. A test whose
 * runs follow one another by minutes, about something that turns with the calendar (a year asked for in January, the current year),
 * starts from it, so that none of its runs falls on another day, month or year than the first: the job may start late, as late as a
 * few minutes before midnight on 31 December.
 */
export const DAYTIME = Number(NOW.slice(11, 13)) < 18 ? NOW : `${new Date(Date.parse(NOW.slice(0, 10)) + DAY).toISOString().slice(0, 10)}T06:00:00.000Z`;
export const listed = (source) => MANIFEST.files.filter((f) => f.source === source);
// What is saved today. The tests read their expectations from it, so they hold whichever months and years those are.
// The months are those of every table saved per statement, not of Table 9 alone: when a run could not download a new
// month's Table 6, say, last month's Table 6 is still saved (see fetch.mjs), and Treasury lists both months.
export const MONTHS = [...new Set(MANIFEST.files.filter((f) => STATEMENT_TABLES.includes(f.source)).map((f) => f.record_date))].sort();
export const NEWEST = MONTHS.at(-1);
export const SEPTEMBERS = MONTHS.filter((d) => d.slice(5, 7) === '09');
/** The newest month saved of one table: NEWEST, unless the table's newest month could not be downloaded. */
export const newestOf = (table) => listed(table).map((f) => f.record_date).sort().at(-1);
export const STATE_FILES = listed('usaspending_states');
export const WEEKLY = [...listed('usaspending_explorer'), ...listed('usaspending_state_detail')];
export const EXPLORER_YEARS = listed('usaspending_explorer').map((f) => Number(f.record_date)).sort();
// The recipient lists the saved years lack, as "<year>/<purpose>/<program>/<kind of spending>", in the order they take their turn.
export const listKey = (fy, r) => `${fy}/${r.budget_function}/${r.federal_account}/${r.object_class}`;
export const UNAVAILABLE = EXPLORER_YEARS.flatMap((fy) => saved(`usaspending_explorer/${fy}.json`).rows.filter((r) => r.level === 'recipient_unavailable').map((r) => listKey(fy, r))).sort();
export const CENSUS = listed('census_state_finances');
export const YEAR_ENDS = saved('debt_outstanding.json').rows.map((r) => r.record_date).filter((d) => d >= '1993-04-01');
export const onWeekend = (date) => [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay());
export const has = (path) => existsSync(join(SAVED, path));
// The months a run asks Treasury for: every September and the newest month (see "Which months" in fetch.mjs).
const ASKED = [...new Set([...SEPTEMBERS, NEWEST])];
// Tables of those months that are not saved: a new month's table the last real run could not download (it ran
// without it, and said so). The canned Treasury answers HTTP 503 for each, as it did then, so every run here reports
// them, kept_previous false, as a real run would. On most days there are none.
export const UNSAVED = ASKED.flatMap((date) => STATEMENT_TABLES.filter((table) => !has(`${table}/${date}.json`)).map((table) => ({ source: table, record_date: date })));
// Last month's file of a table whose newer month is not saved: kept, listed, and not asked for (see fetch.mjs).
export const HELD = MANIFEST.files.filter((f) => STATEMENT_TABLES.includes(f.source) && !ASKED.includes(f.record_date));
// The pages of who held office (src/terms.mjs) saved here, and those not saved: the stand-in network answers a page not saved with HTTP 404,
// as if its publisher had moved it, so a run at NOW reports each weekly page and GPO's directory not saved (NARA's elections not saved are
// not published). On most days every one is saved.
export const REF_SAVED = MANIFEST.files.filter((f) => REFERENCE_SOURCES.includes(f.source));
export const REF_UNSAVED = [...REF_WEEKLY, CDIR].filter((src) => !REF_SAVED.some((f) => f.source === src));
// The kinds of GovInfo's Bill Status (src/billstatus.mjs) saved here, and those not saved: the stand-in network answers the listing of a kind
// not saved with HTTP 404, so a run at NOW reports each of them. On most days every one is saved.
export const BILLS_SAVED = MANIFEST.files.filter((f) => f.source === 'govinfo_billstatus');
export const BILLS_UNSAVED = BILL_KINDS.filter((t) => !BILLS_SAVED.some((f) => f.record_date === billKey(t)));
/** What every run on the canned network reports, when nothing else goes wrong: the Census Bureau's state finances (HTTP 503), UNSAVED, REF_UNSAVED and BILLS_UNSAVED. */
export const ROUTINE = [...UNSAVED.map((u) => [u.source, u.record_date, false]), ['census_state_finances', null, true], ...REF_UNSAVED.map((src) => [src, null, false]), ...BILLS_UNSAVED.map((t) => ['govinfo_billstatus', billKey(t), false])];
export const routine = (p) => ROUTINE.some(([source, date]) => p.source === source && p.record_date === date);
export const problemsOf = (r) => r.problems.map((p) => [p.source, p.record_date, p.kept_previous]);

// Do not sit through the downloader's waits between retries.
export const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...args) => realSetTimeout(fn, Math.min(ms ?? 0, 1), ...args);
export const realFetch = globalThis.fetch;
after(() => { globalThis.fetch = realFetch; globalThis.setTimeout = realSetTimeout; });

export const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
export const down = (status = 502) => new Response('upstream error', { status });

/** How the Spending Explorer would answer one request about a year, read back from that year's saved rows. */
export function explorerAnswer(file, body, net) {
  const f = body.filters, fy = Number(f.fy);
  const rows = net.explorer ? net.explorer(fy, file.rows) : file.rows;
  const of = (level, match = {}) => rows.filter((r) => r.level === level && Object.entries(match).every(([k, v]) => r[k] === v));
  if (body.type === 'budget_function') return json({ end_date: file.request.end_date, results: of('budget_function').map(({ id, code, name, amount }) => ({ id, code, name, amount })) });
  if (body.type === 'federal_account') return json({ results: of('federal_account', { budget_function: f.budget_function }).map(({ id, code, account_number, name, amount }) => ({ id, code, account_number, name, amount })) });
  if (body.type === 'object_class') return json({ results: of('object_class', { budget_function: f.budget_function, federal_account: f.federal_account }).map(({ id, code, name, amount }) => ({ id, code, name, amount })) });
  const at = { budget_function: f.budget_function, federal_account: f.federal_account, object_class: f.object_class };
  const key = listKey(fy, at);
  if (net.lists?.[key]) return json(net.lists[key]);
  const summary = of('recipient_summary', at)[0];
  // A list the saved year lacks, or one this test says fails today: HTTP 502, as USAspending answers.
  if (!summary || net.failing?.includes(key)) return down();
  // Only the largest recipients were kept. The rest are made up, each smaller than any that was kept, to the saved count.
  const kept = of('recipient', at).map(({ id, name, amount }) => ({ id, name, amount }));
  const least = Math.min(0, ...kept.map((r) => r.amount)) - 1;
  return json({ total: summary.amount, results: [...kept, ...Array.from({ length: summary.recipient_count - kept.length }, (_, i) => ({ id: `rest-${i}`, name: `rest ${i}`, amount: least }))] });
}

/** How USAspending would answer one request about the awards within states, read back from that year's saved rows. */
export function detailAnswer(file, u, body, net) {
  const fy = Number(body.filters.time_period[0].end_date.slice(0, 4));
  const rows = net.detail ? net.detail(fy, file.rows) : file.rows, of = (level) => rows.filter((r) => r.level === level);
  if (u.pathname.endsWith('/spending_by_geography/')) {
    return json({ results: body.geo_layer === 'county' ? of('county').map((r) => ({ shape_code: r.fips, display_name: r.name, aggregated_amount: r.amount, population: r.population, per_capita: r.per_capita })) : of('contracts_total').map((r) => ({ shape_code: r.state, display_name: r.name, aggregated_amount: r.amount })) });
  }
  const state = body.filters.place_of_performance_locations[0].state;
  const level = u.pathname.includes('cfda') ? 'program' : u.pathname.includes('awarding_agency') ? 'contract_agency' : 'contract_recipient';
  return json({ results: of(level).filter((r) => r.state === state).map(({ code, name, amount }) => (level === 'contract_recipient' ? { uei: code, name, amount } : { code, name, amount })) });
}

/**
 * The canned network. `net` says how each source behaves in one test:
 *   states: 'whole' | 'three' (HTTP 200 with 3 of 56 states) | 'down'
 *   totals: (fy, rows) => rows: the state totals USAspending has now, in place of the saved ones
 *   totalsFail: a number: the first that many requests for each year's state totals get HTTP 502
 *   month:  a statement date Treasury has newly published, served as a copy of the newest saved month
 *   months: (saved months) => the list of published months Treasury answers with, in place of all of them
 *   lines:  (table, date, rows) => rows: the lines of a statement Treasury answers with, in place of the saved ones
 *   failed: (table, date) => true for a statement Treasury answers HTTP 503 for (date is null for a table asked for whole)
 *   whole:  (source, rows) => rows: what Treasury has now of a table saved whole (avg_interest_rates, ofs2_ownership),
 *           in place of the saved rows. It is served in pages of the size asked for, as Treasury serves it.
 *   debt:   a number: Historical Debt Outstanding answers with only that many rows; or (rows) => rows
 *   explorer, detail: (fy, rows) => rows: what USAspending has now for a year of detail, in place of the saved rows
 *   lists:   { '<year>/<purpose>/<program>/<kind>': { total, results } }: recipient lists USAspending returns today
 *            although the saved year lacks them. Every other list a saved year lacks gets HTTP 502.
 *   failing: keys of recipient lists that are saved but that USAspending answers HTTP 502 for today
 *   unpublished: (fy, quarter) => true for a quarter of a saved Spending Explorer year that USAspending
 *            answers HTTP 400 for today, as it does for a period it has not published
 *   bea:    { down, hang, lastModified, rows: (rows) => rows, series: (rows) => rows, text: (text) => text }: BEA's file, by default
 *           the newest saved release of GDP (bea_nipa) and of the chart series (bea_series; none while none is saved), with
 *           the Last-Modified date of the newest bea_nipa release, answered 304 to a request whose If-Modified-Since is that
 *           date or later. `lastModified` is a newer date (a new file), `rows` what it has of GDP in place of the saved
 *           release's, `series` what it has of the chart series (rows { series, period, value }, such as BEA_SERIES_ROWS),
 *           and `text` changes the file as written. `down`: HTTP 503; `hang`: no answer until the request's time limit ends it.
 *   bls:    { down, rows: (rows, decade) => rows, body }: BLS's answer for a decade, for the series asked for, by default the
 *           saved files of that decade (bls_cpi and bls_series; no month of a series no file of the decade has). `down`: HTTP
 *           503 for every decade, or for those of which `down(decade)` is true. `rows` changes
 *           them: rows { series, year, period, value, footnotes }, a row without `series` being CPI-U's. `body` is an answer
 *           BLS gives in place of any, such as BLS_LIMIT
 *   census: { down, vintage: 'v2031', rows: (rows) => rows, file: (key, rows) => rows }: the Census Bureau's population
 *           files. `vintage` is a newer folder in its listing, whose file is the newest saved vintage's rows passed
 *           through `rows`; `file` changes what any file answers with. (Its state finance tables always get HTTP 503.)
 *   omb:    { newer, redirect: [table], html: [table], swap: { table: other table }, rows: (name, rows) => rows, down }: GovInfo
 *           and whitehouse.gov. A table or database file of the pinned edition is answered as a workbook made from its saved
 *           rows (`rows` changes them; name is '1.1' ... '10.1', 'outlays', 'budauth' or 'receipts'), and one not saved with a
 *           redirect to GovInfo's error page, as GovInfo answers for a file it does not have (whitehouse.gov: HTTP 404).
 *           `redirect` and `html` list tables answered so although saved, `swap` a table answered with another's workbook.
 *           The probes find no newer edition unless `newer` is true. `down` answers both hosts HTTP 503.
 *   yields: { made, through, down, html, rows: (src, year, rows) => rows, text: (src, year, csv) => csv }: Treasury's yield curve
 *           files, one CSV per curve and calendar year, written as Treasury writes them (yieldsCsv): the columns Treasury had
 *           that year, newest day first. A year saved here is answered with its saved columns, days and values of the
 *           maturities kept, and a made-up value in every other column. A year not saved is answered HTTP 404, as Treasury
 *           answers a year it has no file of. With `made`, every year is answered with made-up days instead, whatever is
 *           saved here (madeUpYields), through the day `through` (by default the day of NOW), and HTTP 404 for a year with no
 *           day by then. `rows` changes the rows of
 *           any year ({ date, tenor, text } of every column but Date), `text` the CSV itself. `down`: HTTP 503 for every
 *           year, or those of which `down(src, year)` is true; `html`: a page with HTTP 200 in place of the CSV, the same way;
 *           `gone(src, year)`: HTTP 404, although the year is saved; `header(src, year)`: the header alone, with HTTP 200.
 *   cbo:    { newer, down, rows: (vintage, rows) => rows, text: (vintage, csv) => text, catalog: () => Response }: CBO's repository
 *           on GitHub. A vintage at any commit is answered as CBO's CSV made from its saved rows (`rows` changes them, `text`
 *           the CSV itself), and one not saved with HTTP 404, as GitHub answers. The catalog lists CBO_VINTAGES, and also
 *           NEXT_VINTAGE when `newer` is true (or the vintage `newer` names); `catalog` answers in its place. `down`: HTTP 503.
 *   beaMonthly: { down, lastModified, rows: (rows) => rows, text: (text) => text }: BEA's monthly file (NipaDataM.txt), by default
 *           the newest saved release of bea_series_monthly (no line of its series while none is saved), with that release's
 *           Last-Modified date, answered 304 to a request whose If-Modified-Since is that date or later. `rows` changes the rows
 *           ({ series, period, value }, such as madeUpMonthly()), `text` the file as written.
 *   fed:    { down, gone, html, lastModified: (release) => date, series: (release, list) => list, text: (release, xml) => xml }:
 *           the Federal Reserve Board's zip of each release, its data file written as the Board writes it (sdmxOf). By default a
 *           release saved here is answered with its saved series (headers and rows), with the Last-Modified date noted on its
 *           manifest entry, and 304 to a request whose If-Modified-Since is that date or later; a release not saved, with a data
 *           file that has none of the series pinned. `series` changes the series ([{ dataset, name, unit, multiplier, frequency,
 *           short, description, obs: [{ status, value, period }] }], such as fedSeriesOf(release)), `text` the XML, `bytes` the zip
 *           as sent ((release, buffer) => buffer). `down`: HTTP 503
 *           for every release, or those `down(release)` is true of; `gone(release)`: HTTP 404; `html(release)`: a page with HTTP 200.
 *   dts:    { down, rows: (year, rows) => rows }: Treasury's Daily Treasury Statement, Table I, by calendar year: a year saved here
 *           is answered with its saved rows, any other with none (as Treasury answers a year with no day). `down`: HTTP 503.
 *   indicators: { down, gone, html, series: (program, list) => list, text: (program, csv) => csv, bytes: (program, zip) => zip }: the
 *           Census Bureau's data set of each release, a zip of its CSV written as the Bureau writes it (indicatorsCsv). A release saved
 *           here is answered with its saved series (headers and values); one not saved, with a data set that has none of the series
 *           pinned. `series` changes the series ([{ category, category_desc, data_type, data_type_desc, unit, geo, geo_desc, adjusted,
 *           period, obs: [{ period, text }] }], such as indicatorsOf(program) or madeUpIndicators(program)), `text` the CSV, `bytes` the
 *           zip as sent. `down`: HTTP 503 for every release, or those `down(program)` is true of; `gone(program)`: HTTP 404;
 *           `html(program)`: a page with HTTP 200.
 *   income: { down, gone, html, rows: (rows) => rows, sheet: (rows) => rows }: the Census Bureau's Table H-5, a workbook written as the
 *           Bureau lays it out (incomeSheet): the saved All Races block, or none while it is not saved, then another block. `rows` changes
 *           the block's rows ({ row, label, year, median, median_real }, such as madeUpIncome()), `sheet` the worksheet's rows.
 *   fhfa:   { down, gone, html, rows: (rows) => rows, text: (csv) => csv }: FHFA's master file (fhfaCsv): the saved rows of the index
 *           kept, or none while it is not saved, among rows of other indexes. `rows` changes them ({ yr, period, index_nsa, index_sa },
 *           such as madeUpHpi()), `text` the CSV.
 *   reference: { down: (host) => bool, hang: (host) => bool, rows: (source, key, saved) => rows | null, text: (source, key, html) => html }:
 *           the pages of who held office (src/terms.mjs), each written as its publisher lays it out (pageOf in terms-fixture.mjs) from
 *           its saved rows, and HTTP 404 for a page not saved. `rows` gives the rows a page has now in place of the saved ones (null:
 *           HTTP 404), `text` changes the page as written. `down`: HTTP 503 from a host; `hang`: no answer until the request's time
 *           limit ends it.
 *   bills:  { kinds: { <type>: [{ name, last_modified, xml }] }, down: (what) => bool, hang: (what) => bool, zipModified: (type) => text,
 *           listing: (type, json) => json, xml: (type, name, xml) => xml, zip: (type, buffer) => buffer }: GovInfo's Bill Status
 *           (src/billstatus.mjs). A kind in `kinds` is GovInfo's as given: its listing names each file with the size of its XML, and its
 *           zip holds them all, dated by `zipModified` (by default a minute after the newest file). Any other kind is answered from its
 *           saved file: its listing names the saved files as saved, and a file or the zip of it is HTTP 404 (no XML is kept); a kind not
 *           saved, HTTP 404. `down(what)`: HTTP 503 for a request ({ kind: 'listing' | 'file' | 'zip', type, name }) it is true of;
 *           `gone(what)`: HTTP 404, as GovInfo answers for what it does not have;
 *           `hang(what)`: no answer until the request's time limit ends it. `listing`, `xml` and `zip` change what is served.
 *   asked:  filled in with what was requested, for the tests to read
 */
// Treasury's API endpoints the canned network answers, by the last part of their path, and the source each is.
const ENDPOINTS = Object.fromEntries(Object.entries(SOURCES).filter(([, s]) => s.endpoint).map(([id, s]) => [s.endpoint.split('/').at(-1), id]).filter(([, id]) => id !== 'debt_to_penny_fy_end'));
// The tables saved whole, one file each, and asked for in pages.
export const WHOLE = ['avg_interest_rates', 'ofs2_ownership'];

export function network(net) {
  net.asked = { pennyDays: null, hosts: {}, explorer: [], detail: [], totals: [], whole: [], bea: [], bls: [], census: [], omb: [], cbo: [], yields: [], beaMonthly: [], fed: [], dts: [], indicators: [], income: 0, fhfa: 0, reference: [], bills: [] };
  const page = (rows, labels = {}) => json({ data: rows, meta: { labels, 'total-pages': 1 } });
  const months = net.months ? net.months(MONTHS) : net.month ? [...MONTHS, net.month] : MONTHS;
  const some = (how, rows) => (typeof how === 'function' ? how(rows) : how ? rows.slice(0, how) : rows);
  // A table of a month that is not saved here is one Treasury did not answer for when it was last asked: HTTP 503
  // again (null). A newly published month is a copy of the newest month saved of the same table, dated in its own
  // fiscal year (an October after a saved September begins the next one).
  const statement = (table, date) => {
    if (date !== net.month) return has(`${table}/${date}.json`) ? saved(`${table}/${date}.json`) : null;
    const from = saved(`${table}/${newestOf(table)}.json`);
    return { ...from, rows: from.rows.map((r) => ({ ...r, record_date: date, record_calendar_month: date.slice(5, 7), ...('record_fiscal_year' in r ? { record_fiscal_year: String(fiscalYearOf(date)) } : {}) })) };
  };
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    net.asked.hosts[u.host] = (net.asked.hosts[u.host] ?? 0) + 1;
    if (u.host === 'api.fiscaldata.treasury.gov') {
      const q = decodeURIComponent(u.search);
      const table = ENDPOINTS[/\/(\w+)$/.exec(u.pathname)[1]];
      if (table === 'dts_cash') return dtsAnswer(net, q);
      if (q.includes('filter=src_line_nbr:eq:1&fields=record_date')) return page(months.map((d) => ({ record_date: d })));
      const date = /filter=record_date:eq:(\d{4}-\d\d-\d\d)/.exec(q)?.[1];
      if (date && net.failed?.(table, date)) return down(503);
      if (WHOLE.includes(table)) {
        if (net.failed?.(table, null)) return down(503);
        const f = saved(`${table}.json`), rows = net.whole ? net.whole(table, f.rows) : f.rows;
        const size = Number(/page\[size\]=(\d+)/.exec(q)[1]), number = Number(/page\[number\]=(\d+)/.exec(q)[1]);
        net.asked.whole.push({ table, number });
        return json({ data: rows.slice((number - 1) * size, number * size), meta: { labels: f.labels, 'total-pages': Math.max(1, Math.ceil(rows.length / size)) } });
      }
      if (date) { const f = statement(table, date); return f ? page(net.lines ? net.lines(table, date, f.rows) : f.rows, f.labels) : down(503); }
      if (table === 'debt_outstanding') { const f = saved('debt_outstanding.json'); return page(some(net.debt, f.rows), f.labels); }
      const days = /record_date:in:\(([^)]*)\)/.exec(q)?.[1].split(',');
      if (days) { net.asked.pennyDays = days; const f = saved('debt_to_penny_fy_end.json'); return page(f.rows.filter((r) => days.includes(r.record_date)), f.labels); }
      const f = saved('debt_to_penny.json');
      return page(f.rows, f.labels);
    }
    if (u.host === 'api.usaspending.gov') {
      const body = JSON.parse(init.body);
      if (u.pathname.endsWith('/spending_by_geography/') && body.geo_layer === 'state' && !body.filters.award_type_codes) {
        const fy = Number(body.filters.time_period[0].end_date.slice(0, 4));
        const rows = saved(`usaspending_states/${fy}.json`).rows;
        // `limited`: the request would have been given up on after a time, not left to hang.
        net.asked.totals.push({ fy, limited: init.signal instanceof AbortSignal });
        if (net.asked.totals.filter((t) => t.fy === fy).length <= (net.totalsFail ?? 0)) return down();
        return net.states === 'down' ? down() : json({ results: net.states === 'three' ? rows.slice(0, 3) : net.totals ? net.totals(fy, rows) : rows });
      }
      if (u.pathname === '/api/v2/spending/') {
        net.asked.explorer.push(body);
        // A year the Spending Explorer has not published (no file is saved for it): HTTP 400 for every quarter.
        if (!has(`usaspending_explorer/${body.filters.fy}.json`) || net.unpublished?.(Number(body.filters.fy), body.filters.quarter)) return json({ detail: 'Fiscal parameters provided do not belong to a current submission period' }, 400);
        return explorerAnswer(saved(`usaspending_explorer/${body.filters.fy}.json`), body, net);
      }
      const fy = body.filters.time_period[0].end_date.slice(0, 4);
      net.asked.detail.push({ fy: Number(fy), path: u.pathname });
      return has(`usaspending_state_detail/${fy}.json`) ? detailAnswer(saved(`usaspending_state_detail/${fy}.json`), u, body, net) : down();
    }
    if (u.host === 'apps.bea.gov') return u.pathname.endsWith('/NipaDataM.txt') ? beaMonthlyAnswer(net, init) : beaAnswer(net, init);
    if (u.host === 'www.federalreserve.gov') return fedAnswer(net, u, init);
    if (u.host === 'api.bls.gov') return blsAnswer(net, init);
    if (u.host === 'www2.census.gov' && u.pathname.startsWith('/programs-surveys/popest/')) return censusAnswer(net, u);
    if (u.host === 'www2.census.gov' && u.pathname.startsWith('/programs-surveys/cps/')) return incomeAnswer(net, u);
    if (u.host === 'www.census.gov' && u.pathname === '/econ_getzippedfile/') return indicatorsAnswer(net, u);
    if (u.host === 'www.fhfa.gov') return fhfaAnswer(net, u);
    if (u.host === 'www2.census.gov') return down(503);
    if (u.host === 'www.govinfo.gov' && u.pathname.startsWith('/bulkdata/')) return billsAnswer(net, u, init);
    if (REF_HOSTS.includes(u.host) && referenceOf(u)) return referenceAnswer(net, u, init);
    if (u.host === 'www.govinfo.gov' || u.host === 'www.whitehouse.gov') return ombAnswer(net, String(url));
    if (u.host === 'raw.githubusercontent.com') return cboAnswer(net, String(url));
    if (u.host === 'home.treasury.gov') return yieldsAnswer(net, u);
    throw new Error(`the test network has no answer for ${u.host}`);
  };
  return net;
}

// ---- Who held office (src/terms.mjs): each page written from its saved rows, as its publisher lays it out (see `reference` above) ----
const REF_URLS = new Map([...REF_WEEKLY, CDIR].map((src) => [SOURCES[src].url, [src, null]]));
const REF_HOSTS = [...new Set([...REF_WEEKLY, CDIR, NARA].map((src) => new URL(SOURCES[src].url).host))];
/** The page a request asks for: [source, key], or null when it is none of them. */
const referenceOf = (u) => {
  const url = `${u.origin}${u.pathname}`;
  if (REF_URLS.has(url)) return REF_URLS.get(url);
  const year = /^\/electoral-college\/(\d{4})$/.exec(u.pathname)?.[1];
  return u.host === 'www.archives.gov' && year ? [NARA, year] : null;
};
/** The saved rows of a page of who held office, or null while it is not saved. */
export const refSaved = (src, key = null) => (has(key ? `${src}/${key}.json` : `${src}.json`) ? saved(key ? `${src}/${key}.json` : `${src}.json`).rows : null);
function referenceAnswer(net, u, init) {
  const o = net.reference ?? {}, [src, key] = referenceOf(u);
  net.asked.reference.push({ source: src, key, host: u.host, limited: init.signal instanceof AbortSignal });
  if (o.down?.(u.host)) return down(503);
  if (o.hang?.(u.host)) return Promise.reject(init.signal ? new DOMException('The operation was aborted due to timeout', 'TimeoutError') : new Error('a request with no time limit, which would wait for ever'));
  const rows = o.rows ? o.rows(src, key, refSaved(src, key)) : refSaved(src, key);
  if (!rows) return new Response('<html><body>Page Not Found</body></html>', { status: 404, headers: { 'content-type': 'text/html' } });
  const html = pageOf(src, structuredClone(rows), key);
  return new Response(o.text ? o.text(src, key, html) : html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
}

// ---- GovInfo's Bill Status (src/billstatus.mjs): each kind's listing, files and zip (see `bills` above) ----
/** A kind's saved file, or null while it is not saved. */
export const billsSaved = (type) => (has(`govinfo_billstatus/${billKey(type)}.json`) ? saved(`govinfo_billstatus/${billKey(type)}.json`) : null);
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A minute (minuteOf) written as GovInfo's listing writes it: "12-Dec-2026 20:21". */
export const minuteText = (minute) => {
  const d = new Date(minute * 60_000), p = (n) => String(n).padStart(2, '0');
  return `${p(d.getUTCDate())}-${MONTH_NAMES[d.getUTCMonth()]}-${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
};
// (Its zips are written by zipOf, below, as the Board's and the Census Bureau's are.)
/** GovInfo's listing of a kind: an entry for each file { name, last_modified, size }, and one for the kind's zip. */
export function listingOf(type, files, zipModified) {
  const entry = (name, time, size, ext) => ({ displayLabel: name, fileExtension: ext, folder: false, formattedLastModifiedTime: time, formattedSize: `${(size / 1024).toFixed(1)} KB`, justFileName: name, link: fileUrl(type, name), mimeType: ext === 'zip' ? 'application/zip' : 'application/xml', name, size });
  return { files: [...files.map((f) => entry(f.name, f.last_modified, f.size, 'xml')), entry(zipName(type), zipModified, 1000 + files.length, 'zip')] };
}
const savedListing = new Map();
function billsAnswer(net, u, init) {
  const o = net.bills ?? {};
  const listing = /^\/bulkdata\/json\/BILLSTATUS\/\d+\/(\w+)$/.exec(u.pathname), file = /^\/bulkdata\/BILLSTATUS\/\d+\/(\w+)\/([^/]+)$/.exec(u.pathname);
  const type = (listing ?? file)?.[1], name = file?.[2] ?? null;
  const what = { kind: listing ? 'listing' : name === zipName(type) ? 'zip' : 'file', type, name };
  net.asked.bills.push({ ...what, limited: init.signal instanceof AbortSignal });
  const gone = () => new Response('<html><body>Not Found</body></html>', { status: 404, headers: { 'content-type': 'text/html' } });
  if (!type || !BILL_KINDS.includes(type)) return gone();
  if (o.gone?.(what)) return gone();
  if (o.down?.(what)) return down(503);
  if (o.hang?.(what)) return Promise.reject(init.signal ? new DOMException('The operation was aborted due to timeout', 'TimeoutError') : new Error('a request with no time limit, which would wait for ever'));
  // A listing not asked for as JSON is answered, as GovInfo answers it, with its web page.
  if (what.kind === 'listing' && new Headers(init.headers).get('accept') !== 'application/json') return new Response('<!DOCTYPE html>\n<html lang="en">\n<head>\n\t<title>\n\t\tBulk Data - JSON | GovInfo\n\t</title>', { status: 200, headers: { 'content-type': 'text/html;charset=UTF-8' } });
  const given = o.kinds?.[type];
  if (!given) {
    // A kind answered from its saved file: the listing only.
    const kept = billsSaved(type);
    if (!kept || what.kind !== 'listing') return gone();
    if (!savedListing.has(type)) savedListing.set(type, JSON.stringify(listingOf(type, kept.files, minuteText(Math.max(...kept.files.map((f) => minuteOf(f.last_modified))) + 1))));
    const body = o.listing ? JSON.stringify(o.listing(type, JSON.parse(savedListing.get(type)))) : savedListing.get(type);
    return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });
  }
  const files = given.map((f) => ({ ...f, bytes: Buffer.from(o.xml ? o.xml(type, f.name, f.xml) : f.xml) }));
  const zipped = o.zipModified?.(type) ?? minuteText(Math.max(...files.map((f) => minuteOf(f.last_modified))) + 1);
  if (what.kind === 'listing') {
    const json = listingOf(type, files.map((f) => ({ name: f.name, last_modified: f.last_modified, size: Buffer.from(f.xml).length })), zipped);
    return new Response(JSON.stringify(o.listing ? o.listing(type, json) : json), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  if (what.kind === 'zip') {
    const zip = zipOf(Object.fromEntries(files.map((f) => [f.name, f.bytes])));
    return new Response(o.zip ? o.zip(type, zip) : zip, { status: 200, headers: { 'content-type': 'application/zip' } });
  }
  const one = files.find((f) => f.name === name);
  return one ? new Response(one.bytes, { status: 200, headers: { 'content-type': 'text/xml' } }) : gone();
}

// ---- The context sources (see src/context-fetch.mjs), each answered from its saved files, in the publisher's own format ----

const byKey = (a, b) => (a.record_date < b.record_date ? -1 : a.record_date > b.record_date ? 1 : 0);
export const BEA_RELEASES = listed('bea_nipa').sort(byKey);
export const NEWEST_RELEASE = BEA_RELEASES.at(-1);
/** The Last-Modified date the newest saved release was downloaded with. */
export const BEA_DATE = NEWEST_RELEASE?.http_last_modified ?? (NEWEST_RELEASE ? new Date(`${NEWEST_RELEASE.record_date}T12:00:00Z`).toUTCString() : null);
/** The saved releases of BEA's chart series (bea_series), read from the same file; none until the first is saved. */
export const BEA_SERIES_RELEASES = listed('bea_series').sort(byKey);
export const NEWEST_SERIES = BEA_SERIES_RELEASES.at(-1);
/**
 * The If-Modified-Since date a run from the saved manifest asks BEA with: the earlier of the two sources' dates, or none
 * while no bea_series release is saved (see fetch.mjs).
 */
export const BEA_SINCE = NEWEST_RELEASE?.http_last_modified && NEWEST_SERIES?.http_last_modified ? [NEWEST_RELEASE.http_last_modified, NEWEST_SERIES.http_last_modified].sort((a, b) => Date.parse(a) - Date.parse(b))[0] : null;
/** BEA's file: a header, a line of another series before and after, and the rows given, as BEA prints them (every value in quotes). */
export const nipaText = (rows) => ['%SeriesCode,Period,Value', 'A001RC,1947Q1,"244,142"', ...rows.map((r) => `${r.series},${r.period},"${r.value}"`), 'B230RC,1947Q1,"144,126"', ''].join('\r\n');
const GDP_ROWS = NEWEST_RELEASE ? saved(`bea_nipa/${NEWEST_RELEASE.record_date}.json`).rows : [];
/**
 * The chart series for every quarter of the saved GDP, made up as BEA would write them: a price index that averages 100
 * over the quarters of BEA's reference year (2017) and rises 2 points a year, real GDP as GDP over it (with commas), and
 * real GDP's change from the quarter before at an annual rate, to one decimal, from the second quarter.
 */
export const madeUpSeries = (gdp = GDP_ROWS) => {
  const index = gdp.map((r) => 100 + (Number(r.period.slice(0, 4)) - 2017) * 2 + (Number(r.period.slice(5)) - 2.5) * 0.5);
  const real = gdp.map((r, i) => Math.round((Number(r.value.replace(/,/g, '')) / index[i]) * 100));
  return [
    ...gdp.map((r, i) => ({ series: 'A191RX', period: r.period, value: real[i].toLocaleString('en-US') })),
    ...gdp.slice(1).map((r, i) => ({ series: 'A191RL', period: r.period, value: (((real[i + 1] / real[i]) ** 4 - 1) * 100).toFixed(1) })),
    ...gdp.map((r, i) => ({ series: 'A191RD', period: r.period, value: index[i].toFixed(3) })),
  ];
};
/** The chart series BEA's file has: those of the newest saved bea_series release, or made up while none is saved. */
export const BEA_SERIES_ROWS = NEWEST_SERIES ? saved(`bea_series/${NEWEST_SERIES.record_date}.json`).rows : madeUpSeries();
function beaAnswer(net, init) {
  const since = init.headers?.['if-modified-since'] ?? null;
  net.asked.bea.push({ since });
  if (net.bea?.down) return down(503);
  // A request BEA takes and never answers ends when its own time limit aborts it: here at once, with the error that abort gives. One
  // without a time limit would wait for ever, so it is failed with an error that says so.
  if (net.bea?.hang) return Promise.reject(init.signal ? new DOMException('The operation was aborted due to timeout', 'TimeoutError') : new Error('a request with no time limit, which would wait for ever'));
  const lastModified = net.bea?.lastModified ?? BEA_DATE;
  if (since && Date.parse(since) >= Date.parse(lastModified)) return new Response(null, { status: 304 });
  const series = NEWEST_SERIES ? saved(`bea_series/${NEWEST_SERIES.record_date}.json`).rows : [];
  // (BEA's file lists its series by code, A191RC, A191RD, A191RL, A191RX, not in the order they are saved in.)
  const theirs = [...(net.bea?.series ? net.bea.series(series) : series)].sort((a, b) => (a.series < b.series ? -1 : a.series > b.series ? 1 : 0));
  const text = nipaText([...(net.bea?.rows ? net.bea.rows(GDP_ROWS) : GDP_ROWS), ...theirs]);
  return new Response(net.bea?.text ? net.bea.text(text) : text, { status: 200, headers: { 'last-modified': lastModified, 'content-type': 'text/plain' } });
}

const CPI = 'CUUR0000SA0';
/** Every series a request to BLS carries: CPI-U and the chart series. */
export const BLS_IDS = [CPI, ...Object.keys(SOURCES.bls_series.series_units)];
/**
 * BLS's answer for one decade, as BLS answers: each series asked for (by default those the rows have), newest month first,
 * with an empty footnote where there is none; a series with no month is listed with no data, and its messages say so.
 * Rows are { series, year, period, value, footnotes }, a row without `series` being CPI-U's.
 */
export const blsBody = (rows, ids = [...new Set(rows.map((r) => r.series ?? CPI))]) => {
  const of = (id) => rows.filter((r) => (r.series ?? CPI) === id);
  return {
    status: 'REQUEST_SUCCEEDED', responseTime: 1,
    message: ids.filter((id) => !of(id).length).map((id) => `No Data Available for Series ${id} Year: ${rows[0]?.year ?? 'any'}`),
    Results: { series: ids.map((id) => ({ seriesID: id, data: [...of(id)].reverse().map((r) => ({ year: r.year, period: r.period, periodName: '', value: r.value, footnotes: r.footnotes.length ? r.footnotes : [{}] })) })) },
  };
};
/** What BLS answers, with HTTP 200, once its limit of requests a day is reached. */
export const BLS_LIMIT = { status: 'REQUEST_NOT_PROCESSED', responseTime: 1, message: ['Request could not be serviced, as the daily threshold for total number of requests allocated to the user has been reached.'], Results: {} };
/**
 * The decades a run from MANIFEST at NOW asks BLS for whole (see blsDecades in src/context-fetch.mjs), from what is saved: the
 * current decade, that of the newest month of CPI-U saved; the next while the newest month saved is the current decade's last
 * December; and the one before while a month of it is marked preliminary. BLS_DECADE is the current one, BLS_ALWAYS all of them
 * in the order asked.
 */
const BLS_MARKED = new Set(['bls_cpi', 'bls_series'].flatMap((src) => listed(src).filter((f) => hasPreliminary(saved(`${src}/${f.record_date}.json`).rows)).map((f) => f.record_date)));
export const BLS_ASKED = blsDecades(listed('bls_cpi').flatMap((f) => saved(`bls_cpi/${f.record_date}.json`).rows), NOW, (d) => BLS_MARKED.has(d));
export const BLS_DECADE = BLS_ASKED.current;
export const BLS_ALWAYS = [BLS_ASKED.current, BLS_ASKED.previous, BLS_ASKED.next].filter(Boolean);
/** The earlier decades a run asks BLS for, besides those: the newest that lack either saved file, at most BLS_PER_RUN (see fetch.mjs). */
export const BLS_MISSING = blsBackfill(BLS_DECADE, (d) => ['bls_cpi', 'bls_series'].every((src) => listed(src).some((f) => f.record_date === d))).filter((d) => !BLS_ALWAYS.includes(d));
/** The saved months of a decade, of every series, as rows { series, year, period, value, footnotes }: none for a decade not saved. */
export const BLS_BACKFILL = BLS_MISSING.slice(0, BLS_PER_RUN);
export const blsSaved = (decade) => [
  ...(has(`bls_cpi/${decade}.json`) ? saved(`bls_cpi/${decade}.json`).rows.map((r) => ({ series: CPI, ...r })) : []),
  ...(has(`bls_series/${decade}.json`) ? saved(`bls_series/${decade}.json`).rows : []),
];
function blsAnswer(net, init) {
  const body = JSON.parse(init.body);
  net.asked.bls.push(body);
  if (typeof net.bls?.down === 'function' ? net.bls.down(body.startyear) : net.bls?.down) return down(503);
  if (net.bls?.body) return json(net.bls.body);
  const rows = blsSaved(body.startyear);
  return json(blsBody(net.bls?.rows ? net.bls.rows(rows, body.startyear) : rows, body.seriesid));
}

const CENSUS_FILES = listed('census_population');
export const NEWEST_VINTAGE = CENSUS_FILES.filter((f) => /^v\d{4}$/.test(f.record_date) && f.record_date !== 'v2020').sort(byKey).at(-1);
/** A Census file as the Census Bureau prints it, with each saved row on the line it was read from (other lines are filler the parser skips). */
export function censusText(key, rows) {
  const lines = [];
  const at = (n, text) => { while (lines.length < n) lines.push(''); lines[n - 1] = text; };
  if (key === '1900-1999') {
    rows.forEach((r) => at(r.line, ` July 1, ${r.year}      ${r.population}          1,000              0.01`));
    lines.push('', 'NOTE:', 'National population data for the years 1900 to 1949 exclude the population residing in Alaska and Hawaii. National population', 'data for the years 1940 to 1979 cover the resident population plus Armed Forces overseas.');
    return lines.join('\n');
  }
  if (key === '2000-2010') {
    at(1, 'YEAR,MONTH,TOT_POP');
    rows.forEach((r) => at(r.line, `${r.year},7,${r.population}`));
    return lines.map((l) => l || '2000,4,281424600').join('\n') + '\n';
  }
  const years = [...new Set(rows.map((r) => r.year))].sort();
  at(1, `SUMLEV,REGION,DIVISION,STATE,NAME,${years.map((y) => `POPESTIMATE${y}`).join(',')},NPOPCHG_${years[0]}`);
  for (const [line, list] of Map.groupBy(rows, (r) => r.line)) {
    const r = list[0];
    at(line, `${r.place === 'US' ? '010' : '040'},X,X,${r.fips},${r.name},${years.map((y) => list.find((x) => x.year === y)?.population ?? '').join(',')},0`);
  }
  return lines.map((l) => l || '020,1,0,00,Northeast Region,1,1').join('\r\n') + '\r\n';
}
function censusAnswer(net, u) {
  net.asked.census.push(u.pathname);
  if (net.census?.down) return down(503);
  const listing = (names) => new Response(`<html><body><table>${names.map((n) => `<tr><td><a href="${n}">${n}</a></td></tr>`).join('')}</table></body></html>`, { status: 200, headers: { 'content-type': 'text/html' } });
  const vintages = [...new Set([...CENSUS_FILES.map((f) => f.record_date).filter((k) => /^v\d{4}$/.test(k) && k !== 'v2020'), ...(net.census?.vintage ? [net.census.vintage] : [])])].sort();
  const folder = (k) => `2020-${k.slice(1)}`;
  if (u.pathname === '/programs-surveys/popest/datasets/') return listing(['2000-2010/', '2010-2019/', '2010-2020/', ...vintages.map((k) => `${folder(k)}/`)]);
  const totals = /^\/programs-surveys\/popest\/datasets\/2020-(\d{4})\/state\/totals\/$/.exec(u.pathname);
  if (totals) return vintages.includes(`v${totals[1]}`) ? listing([`NST-EST${totals[1]}-ALLDATA.csv`, `NST-EST${totals[1]}-POPCHG2020-${totals[1]}.csv`]) : down(404);
  const url = `https://www2.census.gov${u.pathname}`;
  const entry = CENSUS_FILES.find((f) => f.url === url);
  let key, rows;
  if (entry) [key, rows] = [entry.record_date, saved(`census_population/${entry.record_date}.json`).rows];
  else if (net.census?.vintage && u.pathname.toLowerCase().endsWith(`nst-est${net.census.vintage.slice(1)}-alldata.csv`)) {
    key = net.census.vintage;
    const base = saved(`census_population/${NEWEST_VINTAGE.record_date}.json`).rows;
    rows = net.census.rows ? net.census.rows(base) : base;
  } else return down(404);
  return new Response(censusText(key, net.census?.file ? net.census.file(key, rows) : rows), { status: 200, headers: { 'content-type': 'text/csv' } });
}
// ---- OMB: GovInfo's tables and whitehouse.gov's database files and page, answered from the saved files (see `omb` above) ----
export const OMB_SAVED = [...listed('omb_historical_tables'), ...listed('omb_budget_database')];
const OMB_URLS = new Map([...Object.entries(OMB_FILES[OMB_EDITION].tables).map(([t, url]) => [url, ['omb_historical_tables', t]]), ...Object.entries(OMB_FILES[OMB_EDITION].database).map(([k, url]) => [url, ['omb_budget_database', k]])]);
const redirect = () => new Response(null, { status: 302, headers: { location: 'https://www.govinfo.gov/error' } });
function ombAnswer(net, url) {
  const o = net.omb ?? {};
  net.asked.omb.push(url);
  if (o.down) return down(503);
  if (url.endsWith('-TAB.zip')) return o.newer ? new Response('PK', { status: 200, headers: { 'content-type': 'application/zip' } }) : redirect();
  if (url.includes('/historical-tables/')) return new Response(`<html><body><a href="https://www.whitehouse.gov/wp-content/uploads/2026/04/hist01z1_fy${OMB_EDITION}.xlsx">Table 1.1</a>${o.newer ? `<a href="https://www.whitehouse.gov/wp-content/uploads/2027/04/hist01z1_fy${OMB_EDITION + 1}.xlsx">Table 1.1</a>` : ''}</body></html>`, { status: 200, headers: { 'content-type': 'text/html; charset=UTF-8' } });
  const hit = OMB_URLS.get(url);
  if (!hit) return url.includes('govinfo.gov') ? redirect() : down(404);
  const [source, name] = hit;
  if (o.redirect?.includes(name)) return redirect();
  if (o.html?.includes(name)) return new Response('<html><body>Page Not Found</body></html>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
  const from = o.swap?.[name] ?? name;
  const path = `${source}/${OMB_EDITION}-${from}.json`;
  if (!has(path)) return source === 'omb_historical_tables' ? redirect() : down(404);
  const rows = structuredClone(saved(path).rows);
  return new Response(workbookOf(o.rows ? o.rows(name, rows) : rows), { status: 200, headers: { 'content-type': XLSX_TYPE } });
}

// ---- CBO: its repository on GitHub, answered from the saved vintages (see `cbo` above) ----
export const CBO_SAVED = listed('cbo_baseline');
/** A vintage as CBO's CSV writes it: the header, one line per row, and a line break at the end. */
export const csvOf = (rows) => `date,variable,value\n${rows.map((r) => `${r.date},${r.variable},${r.value}`).join('\n')}\n`;
/** A vintage after the newest pinned one, for a catalog that lists a newer baseline. */
export const NEXT_VINTAGE = `${Number(CBO_VINTAGES.at(-1).slice(0, 4)) + 1}-01`;
/** CBO's catalog as its repository publishes it, in part: another dataset (whose vintages are not the baseline's), and the baseline's, newest first. */
export const catalogOf = (vintages) => ({ title: 'CBO Open Data Repository', datasets: [{ identifier: 'historical_economic', vintages: [NEXT_VINTAGE, ...[...vintages].reverse()] }, { identifier: 'ten_year_budget', title: '10-Year Budget Projections', vintages: [...vintages].reverse() }] });
function cboAnswer(net, url) {
  const o = net.cbo ?? {};
  net.asked.cbo.push(url);
  if (o.down) return down(503);
  if (url === CBO_CATALOG) return o.catalog ? o.catalog() : json(catalogOf([...CBO_VINTAGES, ...(o.newer ? [o.newer === true ? NEXT_VINTAGE : o.newer] : [])]));
  const m = /^https:\/\/raw\.githubusercontent\.com\/US-CBO\/cbo-data\/[0-9a-f]{40}\/data\/budget\/ten_year_budget\/annual_fy_(\d{4}-\d\d)\.csv$/.exec(url);
  if (!m || !has(`cbo_baseline/${m[1]}.json`)) return new Response('404: Not Found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  const rows = structuredClone(saved(`cbo_baseline/${m[1]}.json`).rows);
  const text = csvOf(o.rows ? o.rows(m[1], rows) : rows);
  return new Response(o.text ? o.text(m[1], text) : text, { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

// ---- Treasury's yield curves: one CSV per curve and calendar year on home.treasury.gov (see `yields` above) ----
/**
 * The columns Treasury's file of a curve has in a year, in its order, as Treasury's own files of 1990 to 2026 have them:
 * the nominal curve without a 20-year yield before 1993, with a 1-month bill from 2001, without a 30-year bond from 2003 to
 * 2005, with a 2-month bill from 2018, a 4-month from 2022 and a 1.5-month from 2025; the real curve with a 20-year yield
 * from 2004 and a 30-year from 2010.
 */
export const yieldColumns = (src, year) => (src === 'ust_real_yields'
  ? ['Date', '5 YR', '7 YR', '10 YR', ...(year >= 2004 ? ['20 YR'] : []), ...(year >= 2010 ? ['30 YR'] : [])]
  : ['Date', ...(year >= 2001 ? ['1 Mo'] : []), ...(year >= 2025 ? ['1.5 Month'] : []), ...(year >= 2018 ? ['2 Mo'] : []), '3 Mo', ...(year >= 2022 ? ['4 Mo'] : []), '6 Mo', '1 Yr', '2 Yr', '3 Yr', '5 Yr', '7 Yr', '10 Yr', ...(year >= 1993 ? ['20 Yr'] : []), ...(year < 2003 || year > 2005 ? ['30 Yr'] : [])]);
/** A yield made up for a day and a maturity: rising with the maturity, moving with the day, the real 10-year below zero in some years. */
const madeUpYield = (src, tenor, date) => {
  const y = Number(date.slice(0, 4)), d = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${date.slice(0, 4)}-01-01T00:00:00Z`)) / DAY);
  const years = /Mo|Month/.test(tenor) ? Number(tenor.split(' ')[0]) / 12 : Number(tenor.split(' ')[0]);
  const level = src === 'ust_real_yields' ? ((y % 6) - 2) * 0.5 : 1 + (y % 9) * 0.5;
  return (level + Math.log10(1 + years) + (d % 50) / 100).toFixed(2);
};
/**
 * A year of a curve made up as Treasury would publish it: every weekday of the year through `through`, a value for each
 * column, and none (as Treasury's own files have it) for the 3-month bill on 10, 18 and 24 December 2008 or for any
 * maturity on 11 October 2010. Rows { date, tenor, text } for every column but Date, oldest first.
 */
export function madeUpYields(src, year, through) {
  const rows = [];
  for (let t = Date.parse(`${year}-01-01T00:00:00Z`); t <= Date.parse(`${year}-12-31T00:00:00Z`); t += DAY) {
    const date = new Date(t).toISOString().slice(0, 10);
    if (date > through || [0, 6].includes(new Date(t).getUTCDay())) continue;
    const none = (tenor) => date === '2010-10-11' || (tenor === '3 Mo' && ['2008-12-10', '2008-12-18', '2008-12-24'].includes(date));
    for (const tenor of yieldColumns(src, Number(year)).slice(1)) rows.push({ date, tenor, text: none(tenor) ? '' : madeUpYield(src, tenor, date) });
  }
  return rows;
}
/** Treasury's CSV of rows { date, tenor, text }: the header, its column names in quotes, then each day, newest first, and no line break at the end. */
export function yieldsCsv(columns, rows) {
  const days = Map.groupBy(rows, (r) => r.date);
  return [
    ['Date', ...columns.slice(1).map((c) => `"${c}"`)].join(','),
    ...[...days.keys()].sort().reverse().map((date) => [`${date.slice(5, 7)}/${date.slice(8, 10)}/${date.slice(0, 4)}`, ...columns.slice(1).map((c) => days.get(date).find((r) => r.tenor === c)?.text ?? '')].join(',')),
  ].join('\n');
}
/** The rows Treasury has of a year saved here: the saved values of the maturities kept, and a made-up value in each other column. */
const savedYields = (src, year) => {
  const file = saved(`${src}/${year}.json`);
  return Object.values(Object.groupBy(file.rows, (r) => r.date)).flatMap((day) => file.request.columns.slice(1).map((tenor) => day.find((r) => r.tenor === tenor) ?? { date: day[0].date, tenor, text: madeUpYield(src, tenor, day[0].date) }));
};
const YIELD_TYPES = Object.fromEntries(YIELD_SOURCES.map((src) => [SOURCES[src].curve, src]));
function yieldsAnswer(net, u) {
  const o = net.yields ?? {}, src = YIELD_TYPES[u.searchParams.get('type')], year = u.searchParams.get('field_tdr_date_value');
  net.asked.yields.push({ src, year });
  if (!src || !/^\d{4}$/.test(year ?? '') || u.pathname !== `/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${year}/all`) return down(404);
  if (typeof o.down === 'function' ? o.down(src, year) : o.down) return down(503);
  if (typeof o.html === 'function' ? o.html(src, year) : o.html) return new Response('<html><body>Down for maintenance</body></html>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
  const kept = !o.made && has(`${src}/${year}.json`);
  const rows = o.made ? madeUpYields(src, year, o.through ?? NOW.slice(0, 10)) : kept ? savedYields(src, year) : [];
  if (o.header?.(src, year)) return new Response(yieldsCsv(yieldColumns(src, Number(year)), []), { status: 200, headers: { 'content-type': 'text/csv' } });
  if (!rows.length || o.gone?.(src, year)) return new Response('<html><body>Page not found</body></html>', { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } });
  const csv = yieldsCsv(kept ? saved(`${src}/${year}.json`).request.columns : yieldColumns(src, Number(year)), o.rows ? o.rows(src, year, rows) : rows);
  return new Response(o.text ? o.text(src, year, csv) : csv, { status: 200, headers: { 'content-type': 'text/csv' } });
}
/** The saved years of a curve that a run from MANIFEST at `at` does not ask for: all but the current year (and the year before, in January). */
const yieldsKeptAt = (at) => YIELD_SOURCES.flatMap((src) => {
  const ask = yieldYears(src, at, (y) => listed(src).some((f) => f.record_date === y));
  return listed(src).filter((f) => !ask.includes(f.record_date));
});
export const YIELDS_KEPT = yieldsKeptAt(NOW);

// ---- BEA's monthly file, answered from the saved releases of bea_series_monthly (see `beaMonthly` above) ----
export const BEA_MONTHLY_RELEASES = listed('bea_series_monthly').sort(byKey);
export const NEWEST_MONTHLY = BEA_MONTHLY_RELEASES.at(-1);
/** The Last-Modified date the newest saved release was downloaded with (or the quarterly file's, while none is saved). */
export const BEA_MONTHLY_DATE = NEWEST_MONTHLY?.http_last_modified ?? BEA_DATE;
/** BEA's monthly file: a header, a line of another series before and after, and the rows given, as BEA prints them. */
export const nipaMonthText = (rows) => ['%SeriesCode,Period,Value', 'A000RC,1959M01,"1"', ...rows.map((r) => `${r.series},${r.period},"${r.value}"`), 'Z999RC,1959M01,"2"', ''].join('\r\n');
/**
 * The four monthly series made up as BEA would write them, January 2015 to December 2019: the two price indexes averaging 100 over
 * the months of 2017 and rising each month, a saving rate, and real income a person with the commas BEA prints.
 */
export const madeUpMonthly = () => {
  const months = Array.from({ length: 60 }, (_, i) => [2015 + Math.floor(i / 12), (i % 12) + 1]);
  const index = (y, m, k) => (100 + ((y - 2017) * 12 + m - 6.5) * k).toFixed(3);
  return [
    ...months.map(([y, m]) => ({ series: 'DPCERG', period: `${y}M${String(m).padStart(2, '0')}`, value: index(y, m, 0.15) })),
    ...months.map(([y, m]) => ({ series: 'DPCCRG', period: `${y}M${String(m).padStart(2, '0')}`, value: index(y, m, 0.12) })),
    ...months.map(([y, m]) => ({ series: 'A072RC', period: `${y}M${String(m).padStart(2, '0')}`, value: (5 + (m % 5) / 10).toFixed(1) })),
    ...months.map(([y, m]) => ({ series: 'A229RX', period: `${y}M${String(m).padStart(2, '0')}`, value: (44000 + (y - 2015) * 900 + m * 7).toLocaleString('en-US') })),
  ];
};
function beaMonthlyAnswer(net, init) {
  const o = net.beaMonthly ?? {}, since = init.headers?.['if-modified-since'] ?? null;
  net.asked.beaMonthly.push({ since });
  if (o.down) return down(503);
  const lastModified = o.lastModified ?? BEA_MONTHLY_DATE;
  if (since && Date.parse(since) >= Date.parse(lastModified)) return new Response(null, { status: 304 });
  const rows = NEWEST_MONTHLY ? saved(`bea_series_monthly/${NEWEST_MONTHLY.record_date}.json`).rows : [];
  // (BEA's file lists its series by code, not in the order they are saved in.)
  const theirs = [...(o.rows ? o.rows(rows) : rows)].sort((a, b) => (a.series < b.series ? -1 : a.series > b.series ? 1 : 0));
  const text = nipaMonthText(theirs);
  return new Response(o.text ? o.text(text) : text, { status: 200, headers: { 'last-modified': lastModified, 'content-type': 'text/plain' } });
}

// ---- The Federal Reserve Board: each release's zip on its statistical release page (see `fed` above) ----
export const FED_SAVED = listed('fed_ddp');
/** The saved files of a release: its own, and its daily series' by year (fed-ddp.mjs fedFiles), oldest first. */
export const fedSavedOf = (release) => FED_SAVED.filter((f) => releaseOfKey(f.record_date) === release).sort((a, b) => (a.record_date < b.record_date ? -1 : 1));
/** A zip of files, each deflated, with its size and CRC-32, as the Board's are. */
export function zipOf(files) {
  const local = [], central = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name), raw = Buffer.from(text), data = deflateRawSync(raw), crc = crc32(raw);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(8, 8);
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt32LE(raw.length, 22);
    head.writeUInt16LE(n.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(n.length, 28);
    entry.writeUInt32LE(offset, 42);
    local.push(head, n, data);
    central.push(entry, n);
    offset += 30 + n.length + data.length;
  }
  const dir = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, dir, end]);
}
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** A series the Board publishes that OpenGov does not keep: written around the pinned ones, as in the Board's files. */
const OTHER = (dataset) => ({ dataset, name: 'OTHER_N.B', unit: 'Percent:_Per_Year', multiplier: '1', frequency: '9', short: 'Not kept', description: 'A series OpenGov does not keep', obs: [{ status: 'A', value: '1.00', period: '2001-01-02' }, { status: 'ND', value: '-9999', period: '2001-01-03' }] });
/**
 * A release's SDMX data file as the Board writes it: a header with the day it was prepared, then each dataset, each series in it
 * with its attributes, its short and long descriptions and an observation a line, between series OpenGov does not keep.
 */
export function sdmxOf(release, series, prepared = '2026-12-11T16:40:03') {
  const datasets = [...new Set([...series.map((s) => s.dataset), FED_DDP[release].series[0].dataset])];
  const lines = ['<?xml version="1.0" encoding="UTF-8" standalone="no"?>', '<message:MessageGroup xmlns:message="http://www.SDMX.org/resources/SDMXML/schemas/v1_0/message" xmlns:common="http://www.SDMX.org/resources/SDMXML/schemas/v1_0/common" xmlns:frb="http://www.federalreserve.gov/structure/compact/common">', '  <message:Header>', `    <message:ID>${release}</message:ID>`, `    <message:Prepared>${prepared}</message:Prepared>`, '  </message:Header>'];
  for (const ds of datasets) {
    lines.push(`  <frb:DataSet id="${ds}" xmlns:kf="http://www.federalreserve.gov/structure/compact/${release}_${ds}">`);
    for (const s of [OTHER(ds), ...series.filter((x) => x.dataset === ds), OTHER(ds)]) {
      lines.push(`    <kf:Series CURRENCY="NA" FREQ="${s.frequency}" SERIES_NAME="${s.name}" UNIT="${s.unit}" UNIT_MULT="${s.multiplier}">`, '      <frb:Annotations>');
      for (const [type, text] of [['Short Description', s.short], ['Long Description', s.description]]) lines.push('        <common:Annotation>', `          <common:AnnotationType>${type}</common:AnnotationType>`, `          <common:AnnotationText>${xml(text)}</common:AnnotationText>`, '        </common:Annotation>');
      lines.push('      </frb:Annotations>', ...s.obs.map((o) => `      <frb:Obs OBS_STATUS="${o.status}" OBS_VALUE="${o.value}" TIME_PERIOD="${o.period}" />`), '    </kf:Series>');
    }
    lines.push('  </frb:DataSet>');
  }
  lines.push('</message:MessageGroup>', '');
  return lines.join('\n');
}
/** An observation as the Board writes the saved row's text: a value with status A, or a status with the Board's placeholder value. */
export const obsOf = (r) => (NO_VALUE.includes(r.text) ? { status: r.text, value: r.text === 'NA' ? '-999999' : '-9999', period: r.date } : { status: 'A', value: r.text, period: r.date });
/** A pinned series made up: its header as pinned, and a few observations (a value a period, one marked ND). */
const madeUpFedSeries = (pin) => {
  const daily = ['9', '19'].includes(pin.frequency);
  // (A quarterly series, frequency 162, is dated by the last day of each quarter.)
  const periods = daily ? ['2024-01-03', '2024-01-10', '2024-01-17', '2024-01-24'] : pin.frequency === '162' ? ['2023-03-31', '2023-06-30', '2023-09-30', '2023-12-31'] : ['2023-10-31', '2023-11-30', '2023-12-31', '2024-01-31'];
  return { dataset: pin.dataset, name: pin.name, unit: pin.unit, multiplier: pin.multiplier, frequency: pin.frequency, short: pin.name, description: pin.description, obs: periods.map((period, i) => (i === 2 && daily ? { status: 'ND', value: '-9999', period } : { status: 'A', value: (100 + i * 1.25).toFixed(2), period })) };
};
/** A release's series as the Board has them: as saved here (in its files, whichever way they are laid out), or made up from the pins while the release is not saved. */
export const fedSeriesOf = (release) => {
  const parts = fedSavedOf(release);
  if (!parts.length) return FED_DDP[release].series.map(madeUpFedSeries);
  const files = parts.map((f) => saved(`fed_ddp/${f.record_date}.json`));
  const heads = new Map(files.flatMap((f) => f.request.series.map((c) => [c.series, c])));
  const rows = files.flatMap((f) => f.rows);
  return FED_DDP[release].series.filter((p) => heads.has(p.name)).map((p) => heads.get(p.name)).map((c) => ({ dataset: c.dataset, name: c.series, unit: c.unit, multiplier: c.multiplier, frequency: c.frequency, short: c.short, description: c.description, obs: rows.filter((r) => r.series === c.series).sort((a, b) => (a.date < b.date ? -1 : 1)).map(obsOf) }));
};
/** The Last-Modified date a release is served with: the one noted when it was saved, or a fixed day while it is not saved. */
export const fedDate = (release) => fedSavedOf(release)[0]?.http_last_modified ?? 'Thu, 10 Dec 2026 21:30:11 GMT';
const FED_URLS = new Map(Object.entries(FED_DDP).map(([release, r]) => [new URL(r.file).pathname, release]));
function fedAnswer(net, u, init) {
  const o = net.fed ?? {}, release = FED_URLS.get(u.pathname), since = init.headers?.['if-modified-since'] ?? null;
  net.asked.fed.push({ release, since });
  if (!release || o.gone?.(release)) return new Response('<html><body>Page Not Found</body></html>', { status: 404, headers: { 'content-type': 'text/html' } });
  if (typeof o.down === 'function' ? o.down(release) : o.down) return down(503);
  if (o.html?.(release)) return new Response('<html><body>Down for maintenance</body></html>', { status: 200, headers: { 'content-type': 'text/html' } });
  const lastModified = o.lastModified?.(release) ?? fedDate(release);
  if (since && Date.parse(since) >= Date.parse(lastModified)) return new Response(null, { status: 304 });
  const list = fedSavedOf(release).length ? fedSeriesOf(release) : [];
  const text = sdmxOf(release, o.series ? o.series(release, list) : list);
  const zip = zipOf({ [`${release}_${release}.xsd`]: '<xs:schema/>', [FED_DDP[release].entry]: o.text ? o.text(release, text) : text, 'frb_common.xsd': '<xs:schema/>' });
  const body = o.bytes ? o.bytes(release, zip) : zip;
  return new Response(body, { status: 200, headers: { 'last-modified': lastModified, 'content-type': 'application/x-zip-compressed' } });
}

// ---- Treasury's Daily Treasury Statement, Table I, by calendar year (see `dts` above) ----
export const DTS_SAVED = listed('dts_cash');
function dtsAnswer(net, q) {
  const o = net.dts ?? {}, year = /record_date:gte:(\d{4})-01-01/.exec(q)?.[1];
  net.asked.dts.push(year);
  if (typeof o.down === 'function' ? o.down(year) : o.down) return down(503);
  const file = has(`dts_cash/${year}.json`) ? saved(`dts_cash/${year}.json`) : null;
  const rows = o.rows ? o.rows(year, file?.rows ?? []) : file?.rows ?? [];
  const size = Number(/page\[size\]=(\d+)/.exec(q)[1]), number = Number(/page\[number\]=(\d+)/.exec(q)[1]);
  return json({ data: rows.slice((number - 1) * size, number * size), meta: { labels: file?.labels ?? { record_date: 'Record Date', account_type: 'Type of Account', open_today_bal: 'Opening Balance Today', close_today_bal: 'Closing Balance Today', src_line_nbr: 'Source Line Number' }, 'total-pages': Math.max(1, Math.ceil(rows.length / size)) } });
}
/** The saved years of the Daily Treasury Statement that a run from MANIFEST at NOW does not ask for. */
const dtsKeptAt = (at) => DTS_SAVED.filter((f) => !dtsYears(at, (y) => DTS_SAVED.some((x) => x.record_date === y)).includes(f.record_date));
export const DTS_KEPT = dtsKeptAt(NOW);

// ---- The Census Bureau's economic indicators: the data set of each release (see `indicators` above) ----
export const INDICATORS_SAVED = listed('census_indicators');
/** A release's series as the Bureau has them: as saved here (headers and values), or none while the release is not saved. */
export const indicatorsOf = (program) => {
  if (!has(`census_indicators/${program}.json`)) return [];
  const f = saved(`census_indicators/${program}.json`);
  return f.request.series.map((c) => ({ ...c, period: CENSUS_INDICATORS[program].series.find((p) => censusSeries(p) === c.series).period, obs: f.rows.filter((r) => r.series === c.series).map((r) => ({ period: r.period, text: r.text })) }));
};
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A release's pinned series made up: its header as pinned, and two years of values (one marked NA), months or quarters as pinned. */
export const madeUpIndicators = (program) => CENSUS_INDICATORS[program].series.map((pin) => ({
  ...pin, geo_desc: 'United States',
  obs: (pin.period === 'month' ? [2024, 2025].flatMap((y) => MON.map((m) => `${m}-${y}`)) : [2024, 2025].flatMap((y) => [1, 2, 3, 4].map((q) => `Q${q}-${y}`))).map((period, i) => ({ period, text: i === 5 ? 'NA' : pin.unit === 'PCT' ? (64 + (i % 10) / 10).toFixed(1) : String((pin.category === 'BOPGS' ? -1 : 1) * (1200 + i * 7)) })),
}));
/**
 * A release's data set as the Bureau writes it: its sections, each opened by its name after blank lines, a series OpenGov does not keep
 * written before the pinned ones (another category, the not seasonally adjusted figures, and a sampling error where the release has
 * them), and a period after the newest with no value, as the Bureau's own files have.
 */
export function indicatorsCsv(program, series) {
  const q = (t) => `"${String(t).replace(/"/g, '""')}"`;
  const errors = program !== 'FTD';
  const cats = [['OTHER', '"OTHER: Not kept"'], ...[...new Map(series.map((s) => [s.category, s.category_desc])).entries()].map(([c, d]) => [c, q(d)])];
  const types = [['XX', '"Not kept"', 'PCT'], ...[...new Map(series.map((s) => [s.data_type, [s.data_type_desc, s.unit]])).entries()].map(([c, [d, u]]) => [c, q(d), u])];
  const geos = [...new Map([['US', 'United States'], ...series.map((s) => [s.geo, s.geo_desc])]).entries()];
  const names = [...new Set(series.flatMap((s) => s.obs.map((o) => o.period)))];
  const periods = [...names, 'Dec-2099'];
  const idx = (list, code) => String(list.findIndex((x) => x[0] === code) + 1);
  const row = (per, cat, dt, geo, adj, val, et = '0') => (errors ? [per, cat, dt, et, geo, adj, val] : [per, cat, dt, geo, adj, val]).join(',');
  const data = [row('1', '1', '1', '1', '0', '5.5')];
  for (const s of series) {
    for (const o of s.obs) data.push(row(String(periods.indexOf(o.period) + 1), idx(cats, s.category), idx(types, s.data_type), idx(geos, s.geo), s.adjusted ? '1' : '0', o.text));
    data.push(row(String(periods.indexOf(s.obs[0]?.period) + 1), idx(cats, s.category), idx(types, s.data_type), idx(geos, s.geo), s.adjusted ? '0' : '1', '999'));
    if (errors) data.push(row(String(periods.indexOf(s.obs[0]?.period) + 1), idx(cats, s.category), '0', idx(geos, s.geo), s.adjusted ? '1' : '0', '0.5', '1'));
  }
  const sections = [
    ['CATEGORIES', 'cat_idx,cat_code,cat_desc,cat_indent', ...cats.map(([c, d], i) => `${i + 1},${c},${d},0`)],
    ['DATA TYPES', 'dt_idx,dt_code,dt_desc,dt_unit', ...types.map(([c, d, u], i) => `${i + 1},${c},${d},${u}`)],
    ...(errors ? [['ERROR TYPES', 'et_idx,err_code,err_desc,err_unit', '1,E_XX,"CV of Not kept",PCT']] : []),
    ['GEO LEVELS', 'geo_idx,geo_code,geo_desc', ...geos.map(([c, d], i) => `${i + 1},${c},${q(d)}`)],
    ['TIME PERIODS', 'per_idx,per_name', ...periods.map((p, i) => `${i + 1},${p}`)],
    ['NOTES', '"Estimates are made up for a test, NA = Not available."'],
    ['DATA UPDATED ON', 'Tuesday, 17-Nov-26 07:30:44 EST'],
    ['DATA', `per_idx,cat_idx,dt_idx,${errors ? 'et_idx,' : ''}geo_idx,is_adj,val`, ...data],
  ];
  return sections.map((lines) => `${lines.join('\r\n')}\r\n`).join('\n\n');
}
const INDICATOR_PROGRAMS = new Map(Object.keys(CENSUS_INDICATORS).map((p) => [p, p]));
function indicatorsAnswer(net, u) {
  const o = net.indicators ?? {}, program = INDICATOR_PROGRAMS.get(u.searchParams.get('programCode'));
  net.asked.indicators.push(program);
  if (!program || o.gone?.(program)) return new Response('<html><body>Page Not Found</body></html>', { status: 404, headers: { 'content-type': 'text/html' } });
  if (typeof o.down === 'function' ? o.down(program) : o.down) return down(503);
  if (o.html?.(program)) return new Response('<html><body>Down for maintenance</body></html>', { status: 200, headers: { 'content-type': 'text/html' } });
  const list = o.series ? o.series(program, indicatorsOf(program)) : indicatorsOf(program);
  const csv = indicatorsCsv(program, list);
  const zip = zipOf({ [CENSUS_INDICATORS[program].entry]: o.text ? o.text(program, csv) : csv, '/README': 'Economic Measures Time Series Dataset' });
  return new Response(o.bytes ? o.bytes(program, zip) : zip, { status: 200, headers: { 'last-modified': new Date(Date.parse(NOW) - 3600_000).toUTCString(), 'content-type': 'application/octet-stream' } });
}

// ---- The Census Bureau's Table H-5 (see `income` above) ----
/** The All Races block as saved, or none while it is not saved; and the year of the dollars its second column is in. */
export const INCOME_SAVED = has('census_income.json') ? saved('census_income.json') : null;
export const incomeOf = () => (INCOME_SAVED ? INCOME_SAVED.rows.map(({ row, label, year, median, median_real }) => ({ row, label, year, median, median_real })) : []);
/** A block made up: 2019 to 2025, newest first, with 2021 given twice (the second marked by another footnote). */
export const madeUpIncome = () => [2025, 2024, 2023, 2022, 2021, 2021, 2020, 2019].map((y, i) => ({ row: 10 + i, label: i === 4 ? `${y} (39)` : i === 5 ? `${y} (38)` : String(y), year: String(y), median: String(60000 + y * 7 + i), median_real: String(70000 + i * 13) }));
/**
 * Table H-5's worksheet as the Bureau lays it out: its title, notes, the All Races block (its name, two heading rows, a year a row,
 * its incomes and the means beside them), then the White Alone block. Rows as test/workbook.mjs takes them: [{ line, cells }].
 */
export function incomeSheet(rows, baseYear = INCOME_SAVED?.request.base_year ?? '2025') {
  const head = (at) => [
    { line: at, cells: { A: INCOME_TABLE.first, B: 'Number (thousands)', C: INCOME_TABLE.median, E: 'Mean income' } },
    { line: at + 1, cells: { C: 'Current\ndollars', D: `${baseYear}\ndollars`, E: 'Current\ndollars', F: `${baseYear}\ndollars` } },
  ];
  const out = [
    { line: 1, cells: { A: 'Table with row headers in column A and column headers in rows 8 through 9' } },
    { line: 2, cells: { A: `${INCOME_TABLE.title}${baseYear}` } },
    { line: 5, cells: { A: 'Source: U.S. Census Bureau, Current Population Survey, Annual Social and Economic Supplements (CPS ASEC).' } },
  ];
  let line = 7;
  if (rows.length) {
    out.push({ line: 7, cells: { A: INCOME_TABLE.block } }, ...head(8));
    line = 10;
    for (const r of rows) {
      line = Math.max(line, r.row ?? line);
      out.push({ line, cells: { A: r.label, B: '100000', C: r.median, D: r.median_real, E: '1', F: '2' } });
      line++;
    }
  }
  out.push({ line, cells: { A: 'White Alone (31)' } }, ...head(line + 1), { line: line + 3, cells: { A: '2025', B: '1', C: '91930', D: '91930', E: '1', F: '1' } });
  return out;
}
const INCOME_PATH = new URL(SOURCES.census_income.url).pathname;
function incomeAnswer(net, u) {
  const o = net.income ?? {};
  net.asked.income++;
  if (u.pathname !== INCOME_PATH || o.gone) return new Response('<html><body>Page Not Found</body></html>', { status: 404, headers: { 'content-type': 'text/html' } });
  if (o.down) return down(503);
  if (o.html) return new Response('<html><body>Down for maintenance</body></html>', { status: 200, headers: { 'content-type': 'text/html' } });
  const sheet = incomeSheet(o.rows ? o.rows(incomeOf()) : incomeOf());
  return new Response(workbookOf(o.sheet ? o.sheet(sheet) : sheet), { status: 200, headers: { 'content-type': XLSX_TYPE, 'last-modified': 'Tue, 15 Sep 2026 14:07:32 GMT' } });
}

// ---- FHFA's master file of house price indexes (see `fhfa` above) ----
export const FHFA_SAVED = has('fhfa_hpi.json') ? saved('fhfa_hpi.json') : null;
export const hpiOf = () => (FHFA_SAVED ? FHFA_SAVED.rows.map((r) => ({ ...r })) : []);
/** The index kept, made up: January 2024 to June 2025, rising, one month with no seasonally adjusted value. */
export const madeUpHpi = () => Array.from({ length: 18 }, (_, i) => ({ yr: String(2024 + Math.floor(i / 12)), period: String((i % 12) + 1), index_nsa: (400 + i * 1.25).toFixed(2), index_sa: i === 7 ? '' : (401 + i).toFixed(2) }));
/** The master file as FHFA writes it: its header, rows of other indexes (an MSA whose name has a comma), the rows given, CRLF. */
export function fhfaCsv(rows) {
  const head = [...FHFA_HPI.columns, 'rstderr', 'note'];
  const line = (r) => head.map((h) => (/,/.test(r[h] ?? '') ? `"${r[h]}"` : r[h] ?? '')).join(',');
  const other = [
    { hpi_type: 'traditional', hpi_flavor: 'purchase-only', frequency: 'monthly', level: 'USA or Census Division', place_name: 'East North Central Division', place_id: 'DV_ENC', yr: '1991', period: '1', index_nsa: '100.00', index_sa: '100.00' },
    { hpi_type: 'traditional', hpi_flavor: 'all-transactions', frequency: 'quarterly', level: 'MSA', place_name: 'Abilene, TX', place_id: '10180', yr: '1986', period: '1', index_nsa: '100.00', index_sa: '' },
  ];
  return [head.join(','), ...other.map(line), ...rows.map((r) => line({ ...FHFA_HPI.pick, ...r })), ''].join('\r\n');
}
function fhfaAnswer(net, u) {
  const o = net.fhfa ?? {};
  net.asked.fhfa++;
  if (u.pathname !== new URL(SOURCES.fhfa_hpi.url).pathname || o.gone) return new Response('<html><body>Page Not Found</body></html>', { status: 404, headers: { 'content-type': 'text/html' } });
  if (o.down) return down(503);
  if (o.html) return new Response('<html><body>Down for maintenance</body></html>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
  const csv = fhfaCsv(o.rows ? o.rows(hpiOf()) : hpiOf());
  return new Response(o.text ? o.text(csv) : csv, { status: 200, headers: { 'content-type': 'text/csv; charset=utf-8' } });
}

// Saved files a run at `at` carries into its manifest without asking for them: every BEA release but the newest (of both sources), every BLS
// decade but those asked for whole (BLS_ALWAYS, both files), the three pinned Census files, every Census vintage but the newest, every
// file of the pinned OMB edition, every vintage of CBO's baseline saved at the pinned commit, every year of Treasury's
// yield curves a run does not ask for, every release of BEA's monthly series but the newest, and every year of the Daily Treasury
// Statement a run does not ask for (see fetch.mjs).
export const keptAt = (at) => [
  ...BEA_RELEASES.slice(0, -1),
  ...BEA_SERIES_RELEASES.slice(0, -1),
  ...listed('bls_cpi').filter((f) => !BLS_ALWAYS.includes(f.record_date)),
  ...listed('bls_series').filter((f) => !BLS_ALWAYS.includes(f.record_date)),
  ...CENSUS_FILES.filter((f) => f.record_date !== NEWEST_VINTAGE?.record_date),
  ...OMB_SAVED,
  ...CBO_SAVED.filter((f) => !CBO_VINTAGES.includes(f.record_date) || f.url === cboUrl(f.record_date)),
  ...yieldsKeptAt(at),
  ...BEA_MONTHLY_RELEASES.slice(0, -1),
  ...dtsKeptAt(at),
  // (The weekly pages of who held office are not due before a week on, when the run downloads USAspending detail and they wait.)
  ...REF_SAVED,
];
/** (What a run at another time does not ask for: a run the day after NOW may be in another month, when the year before is no longer asked for.) */
export const KEPT = keptAt(NOW);

export const roots = [];
after(() => Promise.all(roots.map((r) => rm(r, { recursive: true, force: true }))));
/** A temporary project folder holding a copy of the saved downloads, and the manifest the tests start from (see MANIFEST). */
export async function copyOfSaved() {
  const root = await mkdtemp(join(tmpdir(), 'opengov-fetch-'));
  roots.push(root);
  await cp(SAVED, join(root, 'data/raw'), { recursive: true });
  await writeFile(join(root, 'data/raw/manifest.json'), JSON.stringify(MANIFEST, null, 1) + '\n');
  await mkdir(join(root, 'validation'));
  await cp(join(SAVED, '../../validation/known-discrepancies.json'), join(root, 'validation/known-discrepancies.json'));
  return root;
}
export const shaOf = (root, path) => createHash('sha256').update(readFileSync(join(root, path))).digest('hex');
/** The SHA-256 of every saved download in a temporary project, the manifest aside (its times move on every run). */
export const rawOf = (root) => Object.fromEntries(readdirSync(join(root, 'data/raw'), { recursive: true }).filter((p) => p.endsWith('.json') && p !== 'manifest.json').sort().map((p) => [p, shaOf(root, `data/raw/${p}`)]));
/** What `opengov build` would write to data/export/ from a temporary project's saved downloads: { data, files: path -> SHA-256 }. */
export async function exportOf(root) {
  const data = await compute(root);
  await rm(join(root, 'data/export'), { recursive: true, force: true });
  await writeExport(root, data);
  const files = readdirSync(join(root, 'data/export'), { recursive: true }).filter((p) => p.endsWith('.json')).sort();
  return { data, files: Object.fromEntries(files.map((p) => [p, shaOf(root, `data/export/${p}`)])) };
}
export const run = async (root, net, now = NOW) => {
  const log = [];
  network(net);
  const result = await fetchAllSources(root, (line) => log.push(line), { now });
  return { ...result, log };
};
// A row as a fresh download gives it: a recipient list that comes with the rest of its file carries no time of its own.
export const fresh = ({ downloaded_at, ...row }) => row;
export const manifestOf = async (root) => JSON.parse(await readFile(join(root, 'data/raw/manifest.json'), 'utf8'));
export const fileOf = async (root, path) => JSON.parse(await readFile(join(root, path), 'utf8'));
export const entryOf = (manifest, path) => manifest.files.find((f) => f.path === path);
/** Change the saved manifest of a temporary project before a run, for example to make one year the longest unchecked. */
export async function editManifest(root, edit) {
  const manifest = await manifestOf(root);
  edit(manifest);
  await writeFile(join(root, 'data/raw/manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
}
// What was asked about one fiscal year of each kind of USAspending detail.
export const explorerAsked = (net, fy, type) => net.asked.explorer.filter((b) => b.filters.fy === String(fy) && (!type || b.type === type));
export const detailAsked = (net, fy) => net.asked.detail.filter((d) => d.fy === fy);
// The freshness step and the build's counts, as `opengov update` would hand them to the summary.
export const FRESH = ['Table 9', 'Table 5', 'Historical Debt Outstanding', 'Debt to the Penny'].map((title) => ({ title, status: 'pass', detail: null }));
export const summaryOf = (validations, fetched, fresh = FRESH) => updateSummary(fetched, { validations, counts: summarize(validations) }, fresh);
// The checks as built from the saved downloads themselves, for the runs that leave every file as it was.
// A check that fails on the saved data is database.test.mjs's to report; it is left out here so that these
// tests say only what they are about, which is how a run that could not refresh something is described.
export const passing = (validations) => validations.filter((v) => v.status !== 'fail');
export const SAVED_CHECKS = passing((await compute(join(SAVED, '../..'))).validations);
/** True when every file the manifest lists is on disk with the checksum recorded for it: what the build demands. */
export const buildAccepts = async (root) => (await readRawFiles(root, JSON.parse(await readFile(join(root, 'data/raw/manifest.json'), 'utf8')))).files.size;


export const OLDER = (source) => listed(source).filter((f) => Number(f.record_date) < NEWEST_FY - 1);
export const RECENT = (source) => listed(source).filter((f) => Number(f.record_date) >= NEWEST_FY - 1);
// Whose turn it is to be compared: the older year last set against the source longest ago, the newer year first among equals.
export const inTurn = (source) => OLDER(source).slice().sort((a, b) => Date.parse(a.checked_at) - Date.parse(b.checked_at) || Number(b.record_date) - Number(a.record_date));
export const PURPOSES = (fy) => saved(`usaspending_explorer/${fy}.json`).rows.filter((r) => r.level === 'budget_function' && r.id).length;
