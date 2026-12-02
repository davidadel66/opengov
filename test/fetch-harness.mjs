// What the downloader tests share: the saved downloads they read their expectations from, the manifest
// they start from, a canned network that answers from those saved downloads, and temporary copies of
// data/raw/ to run the real downloader in. Nothing here touches the network or the project's own data/raw/.
// (Two test files use it, so that they run side by side: fetch.test.mjs and fetch-detail.test.mjs.)

import { after } from 'node:test';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchAllSources } from '../src/fetch.mjs';
import { compute, readRawFiles, writeExport } from '../src/build.mjs';
import { downloadedAt, checkedAt } from '../src/sources.mjs';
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
export const MONTHS = listed('mts_table_9').map((f) => f.record_date).sort();
export const NEWEST = MONTHS.at(-1);
export const SEPTEMBERS = MONTHS.filter((d) => d.slice(5, 7) === '09');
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
 *   failed: (table, date) => true for a statement Treasury answers HTTP 503 for
 *   fred:   a number: FRED answers with only that many observations per series; or (rows) => rows
 *   debt:   a number: Historical Debt Outstanding answers with only that many rows; or (rows) => rows
 *   explorer, detail: (fy, rows) => rows: what USAspending has now for a year of detail, in place of the saved rows
 *   lists:   { '<year>/<purpose>/<program>/<kind>': { total, results } }: recipient lists USAspending returns today
 *            although the saved year lacks them. Every other list a saved year lacks gets HTTP 502.
 *   failing: keys of recipient lists that are saved but that USAspending answers HTTP 502 for today
 *   unpublished: (fy, quarter) => true for a quarter of a saved Spending Explorer year that USAspending
 *            answers HTTP 400 for today, as it does for a period it has not published
 *   asked:  filled in with what was requested, for the tests to read
 */
export function network(net) {
  net.asked = { pennyDays: null, hosts: {}, explorer: [], detail: [], totals: [] };
  const page = (rows, labels = {}) => json({ data: rows, meta: { labels, 'total-pages': 1 } });
  const months = net.months ? net.months(MONTHS) : net.month ? [...MONTHS, net.month] : MONTHS;
  const some = (how, rows) => (typeof how === 'function' ? how(rows) : how ? rows.slice(0, how) : rows);
  const statement = (table, date) => {
    if (date !== net.month) return saved(`${table}/${date}.json`);
    const from = saved(`${table}/${MONTHS.at(-1)}.json`);
    return { ...from, rows: from.rows.map((r) => ({ ...r, record_date: date, record_calendar_month: date.slice(5, 7) })) };
  };
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    net.asked.hosts[u.host] = (net.asked.hosts[u.host] ?? 0) + 1;
    if (u.host === 'api.fiscaldata.treasury.gov') {
      const q = decodeURIComponent(u.search);
      const table = /\/(mts_table_\d|debt_outstanding|debt_to_penny)$/.exec(u.pathname)[1];
      if (q.includes('filter=src_line_nbr:eq:1&fields=record_date')) return page(months.map((d) => ({ record_date: d })));
      const date = /filter=record_date:eq:(\d{4}-\d\d-\d\d)/.exec(q)?.[1];
      if (date && net.failed?.(table, date)) return down(503);
      if (date) { const f = statement(table, date); return page(net.lines ? net.lines(table, date, f.rows) : f.rows, f.labels); }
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
    if (u.host === 'www2.census.gov') return down(503);
    throw new Error(`the test network has no answer for ${u.host}`);
  };
  return net;
}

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
