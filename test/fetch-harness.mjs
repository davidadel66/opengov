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
import { summarize } from '../src/validate.mjs';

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
  files: AS_SAVED.files.map((f) => (['usaspending_explorer', 'usaspending_state_detail'].includes(f.source) ? { ...f, checked_at: AS_SAVED.fetched_at } : f)),
};
// A manifest entry as a run hands it on when it has not touched the file: with both of its times written out.
export const asListed = (f) => ({ ...f, downloaded_at: downloadedAt(MANIFEST, f), checked_at: checkedAt(MANIFEST, f) });
// A minute after that run, so no saved year of USAspending detail is due for anything.
export const NOW = new Date(Date.parse(MANIFEST.fetched_at) + 60_000).toISOString();
export const DAY = 86_400_000;
export const later = (days, from = MANIFEST.fetched_at) => new Date(Date.parse(from) + days * DAY).toISOString();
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
/** What every run on the canned network reports, when nothing else goes wrong: the Census Bureau's state finances (HTTP 503) and UNSAVED. */
export const ROUTINE = [...UNSAVED.map((u) => [u.source, u.record_date, false]), ['census_state_finances', null, true]];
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
 *   fred:   a number: FRED answers with only that many observations per series; or (rows) => rows
 *   debt:   a number: Historical Debt Outstanding answers with only that many rows; or (rows) => rows
 *   explorer, detail: (fy, rows) => rows: what USAspending has now for a year of detail, in place of the saved rows
 *   lists:   { '<year>/<purpose>/<program>/<kind>': { total, results } }: recipient lists USAspending returns today
 *            although the saved year lacks them. Every other list a saved year lacks gets HTTP 502.
 *   failing: keys of recipient lists that are saved but that USAspending answers HTTP 502 for today
 *   unpublished: (fy, quarter) => true for a quarter of a saved Spending Explorer year that USAspending
 *            answers HTTP 400 for today, as it does for a period it has not published
 *   bea:    { down, lastModified, rows: (rows) => rows }: BEA's file, by default the newest saved release with its
 *           Last-Modified date, answered 304 to a request whose If-Modified-Since is that date or later. `lastModified`
 *           is a newer date (a new file), and `rows` what it has of GDP in place of the saved release's.
 *   bls:    { down, rows: (rows, decade) => rows, body }: BLS's answer for a decade, by default the saved file of that
 *           decade (no month for a decade with no saved file); `body` is an answer BLS gives in place of any, such as BLS_LIMIT
 *   census: { down, vintage: 'v2031', rows: (rows) => rows, file: (key, rows) => rows }: the Census Bureau's population
 *           files. `vintage` is a newer folder in its listing, whose file is the newest saved vintage's rows passed
 *           through `rows`; `file` changes what any file answers with. (Its state finance tables always get HTTP 503.)
 *   omb:    { newer, redirect: [table], html: [table], swap: { table: other table }, rows: (name, rows) => rows, down }: GovInfo
 *           and whitehouse.gov. A table or database file of the pinned edition is answered as a workbook made from its saved
 *           rows (`rows` changes them; name is '1.1' ... '10.1', 'outlays', 'budauth' or 'receipts'), and one not saved with a
 *           redirect to GovInfo's error page, as GovInfo answers for a file it does not have (whitehouse.gov: HTTP 404).
 *           `redirect` and `html` list tables answered so although saved, `swap` a table answered with another's workbook.
 *           The probes find no newer edition unless `newer` is true. `down` answers both hosts HTTP 503.
 *   cbo:    { newer, down, rows: (vintage, rows) => rows, text: (vintage, csv) => text, catalog: () => Response }: CBO's repository
 *           on GitHub. A vintage at any commit is answered as CBO's CSV made from its saved rows (`rows` changes them, `text`
 *           the CSV itself), and one not saved with HTTP 404, as GitHub answers. The catalog lists CBO_VINTAGES, and also
 *           NEXT_VINTAGE when `newer` is true (or the vintage `newer` names); `catalog` answers in its place. `down`: HTTP 503.
 *   asked:  filled in with what was requested, for the tests to read
 */
// Treasury's API endpoints the canned network answers, by the last part of their path, and the source each is.
const ENDPOINTS = Object.fromEntries(Object.entries(SOURCES).filter(([, s]) => s.endpoint).map(([id, s]) => [s.endpoint.split('/').at(-1), id]).filter(([, id]) => id !== 'debt_to_penny_fy_end'));
// The tables saved whole, one file each, and asked for in pages.
export const WHOLE = ['avg_interest_rates', 'ofs2_ownership'];

export function network(net) {
  net.asked = { pennyDays: null, hosts: {}, explorer: [], detail: [], totals: [], whole: [], bea: [], bls: [], census: [], omb: [], cbo: [] };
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
    if (u.host === 'fred.stlouisfed.org') {
      const id = u.searchParams.get('id');
      const rows = saved(`fred_${id}.json`).rows;
      return new Response(`observation_date,${id}\n${(typeof net.fred === 'function' ? net.fred(rows) : net.fred ? rows.slice(-net.fred) : rows).map((r) => `${r.observation_date},${r.value}`).join('\n')}\n`, { status: 200 });
    }
    if (u.host === 'apps.bea.gov') return beaAnswer(net, init);
    if (u.host === 'api.bls.gov') return blsAnswer(net, init);
    if (u.host === 'www2.census.gov' && u.pathname.startsWith('/programs-surveys/popest/')) return censusAnswer(net, u);
    if (u.host === 'www2.census.gov') return down(503);
    if (u.host === 'www.govinfo.gov' || u.host === 'www.whitehouse.gov') return ombAnswer(net, String(url));
    if (u.host === 'raw.githubusercontent.com') return cboAnswer(net, String(url));
    throw new Error(`the test network has no answer for ${u.host}`);
  };
  return net;
}

// ---- The context sources (see src/context-fetch.mjs), each answered from its saved files, in the publisher's own format ----

const byKey = (a, b) => (a.record_date < b.record_date ? -1 : a.record_date > b.record_date ? 1 : 0);
export const BEA_RELEASES = listed('bea_nipa').sort(byKey);
export const NEWEST_RELEASE = BEA_RELEASES.at(-1);
/** The Last-Modified date the newest saved release was downloaded with. */
export const BEA_DATE = NEWEST_RELEASE?.http_last_modified ?? (NEWEST_RELEASE ? new Date(`${NEWEST_RELEASE.record_date}T12:00:00Z`).toUTCString() : null);
/** BEA's file: a header, a line of another series before and after, and the rows of GDP, as BEA prints them. */
export const nipaText = (rows) => ['%SeriesCode,Period,Value', 'A001RC,1947Q1,"244,142"', ...rows.map((r) => `${r.series},${r.period},"${r.value}"`), 'B230RC,1947Q1,"144,126"', ''].join('\r\n');
function beaAnswer(net, init) {
  const since = init.headers?.['if-modified-since'] ?? null;
  net.asked.bea.push({ since });
  if (net.bea?.down) return down(503);
  const lastModified = net.bea?.lastModified ?? BEA_DATE;
  if (since && Date.parse(since) >= Date.parse(lastModified)) return new Response(null, { status: 304 });
  const rows = saved(`bea_nipa/${NEWEST_RELEASE.record_date}.json`).rows;
  return new Response(nipaText(net.bea?.rows ? net.bea.rows(rows) : rows), { status: 200, headers: { 'last-modified': lastModified, 'content-type': 'text/plain' } });
}

/** BLS's answer for one decade, newest month first as BLS answers, with an empty footnote where there is none. */
export const blsBody = (rows) => ({ status: 'REQUEST_SUCCEEDED', responseTime: 1, message: [], Results: { series: [{ seriesID: 'CUUR0000SA0', data: [...rows].reverse().map((r) => ({ year: r.year, period: r.period, periodName: '', value: r.value, footnotes: r.footnotes.length ? r.footnotes : [{}] })) }] } });
/** What BLS answers, with HTTP 200, once its limit of requests a day is reached. */
export const BLS_LIMIT = { status: 'REQUEST_NOT_PROCESSED', responseTime: 1, message: ['Request could not be serviced, as the daily threshold for total number of requests allocated to the user has been reached.'], Results: {} };
/** The decade a run asks BLS for: that of the newest month the saved FRED CPI-U has a value for (see blsDecade in src/context-fetch.mjs). */
export const BLS_DECADE = String(Math.floor(Number(saved('fred_CPIAUCNS.json').rows.filter((r) => /^\d/.test(r.value)).map((r) => r.observation_date).sort().at(-1).slice(0, 4)) / 10) * 10);
function blsAnswer(net, init) {
  const body = JSON.parse(init.body);
  net.asked.bls.push(body);
  if (net.bls?.down) return down(503);
  if (net.bls?.body) return json(net.bls.body);
  const rows = has(`bls_cpi/${body.startyear}.json`) ? saved(`bls_cpi/${body.startyear}.json`).rows : [];
  return json(blsBody(net.bls?.rows ? net.bls.rows(rows, body.startyear) : rows));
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

// Saved files a run carries into its manifest without asking for them: every BEA release but the newest, every BLS
// decade but the current one, the three pinned Census files, every Census vintage but the newest, every file of the
// pinned OMB edition, and every vintage of CBO's baseline saved at the pinned commit (see fetch.mjs).
export const KEPT = [
  ...BEA_RELEASES.slice(0, -1),
  ...listed('bls_cpi').filter((f) => f.record_date !== BLS_DECADE),
  ...CENSUS_FILES.filter((f) => f.record_date !== NEWEST_VINTAGE?.record_date),
  ...OMB_SAVED,
  ...CBO_SAVED.filter((f) => !CBO_VINTAGES.includes(f.record_date) || f.url === cboUrl(f.record_date)),
];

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
