// Downloads every source and saves it under data/raw/.
// Nothing here changes a number. All calculation happens in transform.mjs and validate.mjs.
//
// Treasury's API rows are saved as returned. The other sources are saved as rows read from the
// response, with each amount as published: FRED's CSV lines, the USAspending results that are kept
// (see explorer.mjs and state-detail.mjs), and the Census workbook's table (see census.mjs; the
// workbook itself is not kept, only its SHA-256).
//
// Each run re-downloads everything, so a revision Treasury makes to an old month is picked up. The one
// exception is the USAspending detail by year, which takes hundreds of requests a year: see "The
// USAspending detail" below for how its saved years are kept up to date.
// data/raw/manifest.json records, per file, a checksum and three times: when the file last changed
// (changed_at), when the figures now in it were downloaded (downloaded_at), and when it was last set
// against its source (checked_at). See sources.mjs. A file is written only when its contents differ, so
// a run in which no source has changed leaves data/raw/ as it was, the manifest's times aside.
//
// Nothing is written until every source has been asked. A run that stops before that, for any reason (a
// request to Treasury that fails, an answer from Treasury that is refused, the process killed), leaves
// data/raw/ and its manifest exactly as they were, and the next run holds every answer to the saved
// copies as if the stopped run had not happened. See "Writing" at the end of fetchAllSources.
//
// An answer is saved only when it is whole. One that is empty, has fewer than half the rows of the copy
// already saved, has lost an entry the saved copy has (a state or territory, a county, a line of a
// statement, a year-end: see ENTRY in validate.mjs), lacks one of the 50 states or DC, or lacks a state's
// or a purpose's list is refused: the saved copy stays, and the run reports what could not be refreshed.
// For Treasury's statements and debt history, which everything else is built on, the run stops instead.
// Nothing saved is ever removed because an answer was short or a request failed; see "Which months" below
// for the one case in which a saved statement is replaced.
// The run returns what it downloaded, what it only compared with the source, what it left alone because
// it was not due, and what it could not get.

import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { API, SOURCES, STATES, rawFile, downloadedAt, checkedAt, OMB_EDITION, CBO_VINTAGES, CBO_COMMIT, cboUrl } from './sources.mjs';
import { fetchExplorer, checkExplorer, unavailableLists, retryRecipientLists, fillList, RETRY } from './explorer.mjs';
import { fetchStateDetail, checkStateDetail, post as search } from './state-detail.mjs';
import { listStateTotals, fetchStateTotals, ROW_NUMBERS } from './census.mjs';
import { missingStates, lostEntries, some, ENTRY, EXPLORER_FROM } from './validate.mjs';
import { BEA_URL, fetchBea, BLS_URL, fetchBls, blsDecade, CENSUS_PINNED, newestVintage, fetchCensus, vintageOrder } from './context-fetch.mjs';
import { fetchTable, fetchDatabase, probeEdition, TABLE_IDS, DATABASE_FILES } from './omb.mjs';
import { fetchVintage, probeVintages } from './cbo.mjs';

const UA = 'opengov-data-pipeline';

const FIELDS = {
  mts_table_9:
    'record_date,parent_id,classification_id,classification_desc,current_month_rcpt_outly_amt,current_fytd_rcpt_outly_amt,prior_fytd_rcpt_outly_amt,src_line_nbr,data_type_cd,record_type_cd,sequence_level_nbr,sequence_number_cd,record_fiscal_year,record_calendar_month',
  mts_table_5:
    'record_date,parent_id,classification_id,classification_desc,current_fytd_gross_outly_amt,current_fytd_app_rcpt_amt,current_fytd_net_outly_amt,prior_fytd_net_outly_amt,src_line_nbr,data_type_cd,record_type_cd,sequence_level_nbr,sequence_number_cd,record_fiscal_year,record_calendar_month',
  mts_table_1:
    'record_date,parent_id,classification_id,classification_desc,current_month_gross_rcpt_amt,current_month_gross_outly_amt,current_month_dfct_sur_amt,src_line_nbr,data_type_cd,record_type_cd,sequence_level_nbr,sequence_number_cd,record_fiscal_year,record_calendar_month',
  mts_table_6:
    'record_date,parent_id,classification_id,classification_desc,current_month_net_txn_amt,fytd_net_txn_amt,prior_fytd_net_txn_amt,begin_year_acct_bal_amt,close_month_acct_bal_amt,src_line_nbr,line_code_nbr,data_type_cd,record_type_cd,sequence_level_nbr,sequence_number_cd,record_fiscal_year,record_calendar_month',
  mts_table_6d:
    'record_date,parent_id,classification_id,classification_desc,current_month_net_txn_amt,fytd_net_txn_amt,prior_fytd_net_txn_amt,begin_year_acct_bal_amt,close_month_acct_bal_amt,src_line_nbr,line_code_nbr,data_type_cd,record_type_cd,sequence_level_nbr,sequence_number_cd,record_fiscal_year,record_calendar_month',
  mts_table_8:
    'record_date,parent_id,classification_id,classification_desc,current_month_rcpt_amt,current_month_outly_amt,current_month_excess_amt,fytd_rcpt_amt,fytd_outly_amt,fytd_excess_amt,begin_year_acct_bal_amt,close_month_acct_bal_amt,src_line_nbr,line_code_nbr,data_type_cd,record_type_cd,sequence_level_nbr,sequence_number_cd,record_fiscal_year,record_calendar_month',
  interest_expense: 'record_date,expense_catg_desc,expense_group_desc,expense_type_desc,month_expense_amt,fytd_expense_amt,src_line_nbr,record_fiscal_year,record_calendar_month',
  // Saved whole, one file each (see "Two tables saved whole" below).
  avg_interest_rates: 'record_date,security_type_desc,security_desc,avg_interest_rate_amt,src_line_nbr',
  ofs2_ownership: 'record_date,end_of_month,securities_owner,securities_bil_amt',
};

async function get(url, as = 'json') {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { accept: as === 'json' ? 'application/json' : 'text/csv', 'user-agent': UA } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return as === 'json' ? await res.json() : await res.text();
    } catch (err) {
      if (attempt >= 4) throw new Error(`${url}\n  failed after ${attempt} attempts: ${err.message}`);
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
}

/** Fetch every page of a Treasury API query. Returns { rows, labels }. */
async function fetchAll(url) {
  const rows = [];
  let labels = {};
  for (let page = 1; ; page++) {
    const body = await get(`${url}&page[number]=${page}&page[size]=5000`);
    rows.push(...body.data);
    labels = body.meta.labels;
    if (page >= body.meta['total-pages']) break;
  }
  return { rows, labels };
}

const byLine = (a, b) => Number(a.src_line_nbr) - Number(b.src_line_nbr);

// Every table saved per statement: asked for on the same dates, and each given up table by table for a later month (see "Which months").
// Interest Expense is not part of the statement, but Treasury publishes it for the same months, and it is checked against Table 5.
export const STATEMENT_TABLES = ['mts_table_9', 'mts_table_5', 'mts_table_1', 'mts_table_6', 'mts_table_6d', 'mts_table_8', 'interest_expense'];
// The tables of a statement a run can do without: a failure keeps what is saved and is reported.
const OPTIONAL_TABLES = STATEMENT_TABLES.filter((t) => !['mts_table_9', 'mts_table_5'].includes(t));
const isSeptember = (date) => date.slice(5, 7) === '09';
/** The fiscal year a statement date falls in: October starts the next one. */
const fiscalYearOf = (date) => Number(date.slice(0, 4)) + (Number(date.slice(5, 7)) >= 10 ? 1 : 0);
/** A row of the Spending Explorer without the note of when its recipient list was downloaded. */
const bare = ({ downloaded_at, ...row }) => row;

/** Put a file in place whole: written beside it, then renamed over it, so a write that is cut off leaves the file that was there. */
async function put(path, text) {
  const beside = `${path}.tmp`;
  try {
    await writeFile(beside, text);
    await rename(beside, path);
  } catch (err) {
    await rm(beside, { force: true });
    throw err;
  }
}

/**
 * @param now  the time of this run as an ISO string; only tests pass it
 * @returns {{ manifest, changed, problems, notDue, compared, retried, unpublished, downloaded, kept, newer, cpi_changed }}
 *   changed: files written because they are new or their contents differ, each with a kind: new, revised
 *   (the answer differs from the saved copy: the publisher changed it, or what is asked for or kept has
 *   changed since it was saved), or filled (a recipient list that had been unavailable was obtained);
 *   problems: what could not be refreshed, each { source, record_date, path, message, kept_previous }, and
 *   `refused_since` when an answer came and was refused: the run in which that began (see `refusedSince`);
 *   notDue: saved years of USAspending detail not asked about in this run; compared: the older years
 *   that were compared with the source, each { source, record_date, path, same, detail, downloaded };
 *   retried: { waiting, tried, failed } how many recipient lists are saved as unavailable, the ones asked
 *   for again ({ path, record_date, budget_function, federal_account, object_class, obtained }), and, per
 *   year downloaded in this run, how many lists USAspending failed on ({ record_date, kept, unavailable });
 *   unpublished: years a source has not published yet;
 *   kept: files of a source saved one per release, vintage or decade (see sources.mjs), and pinned files, carried into
 *   the manifest as they were without being asked for: { path, source, record_date };
 *   newer: a newer edition (OMB) or vintage (CBO) of a pinned source that a probe saw, reported and not downloaded: { source, message };
 *   cpi_changed: months of CPI-U whose saved value FRED now gives differently: { month, was, now }.
 */
export async function fetchAllSources(root, log = console.log, { now = new Date().toISOString() } = {}) {
  let previous = { files: [] };
  try {
    previous = JSON.parse(await readFile(join(root, 'data/raw/manifest.json'), 'utf8'));
  } catch {}
  // Every entry says when its figures were downloaded and when it was last set against its source. A
  // manifest written before both were recorded per file has them worked out here, once, so a file kept
  // from an earlier run keeps its true times.
  for (const f of previous.files) Object.assign(f, { downloaded_at: downloadedAt(previous, f), checked_at: checkedAt(previous, f) });
  const before = new Map(previous.files.map((f) => [f.path, f]));
  const files = [];
  const changed = [];
  const pending = new Map(); // path -> { text, line }: what this run will write, once every source has been asked
  const problems = [];
  const notDue = []; // saved years of USAspending detail that were not asked about in this run
  const compared = []; // older years of USAspending detail compared with the source in this run
  const unpublished = []; // years a source says it has not published yet
  const kept = []; // earlier releases and pinned files carried into the manifest as they are, not asked for (see "Context" below)
  const newer = []; // a newer pinned edition or vintage a probe has seen: reported only, never downloaded (see "OMB" and "CBO" below)
  const cpiChanged = []; // months of CPI-U whose saved value FRED now gives differently
  let downloaded = 0;

  // A saved copy counts only while it is still the file the manifest recorded. One that is missing or
  // has been altered is not kept and not compared against: it is downloaded again and written afresh.
  const intact = new Set();
  for (const f of previous.files) {
    let sha256 = null;
    try {
      sha256 = createHash('sha256').update(await readFile(join(root, f.path))).digest('hex');
    } catch {}
    if (sha256 === f.sha256) intact.add(f.path);
    else log(`  ${f.path}: the saved copy ${sha256 === null ? 'is missing' : 'does not match its checksum'}, so it will be downloaded again`);
  }
  const usable = (path) => (intact.has(path) ? before.get(path) : undefined);

  const readSaved = async (path) => JSON.parse(await readFile(join(root, path), 'utf8'));

  /**
   * Take an answer: list the file in the manifest and, when it is new or its contents differ, set it down
   * to be written at the end of the run (see "Writing" below). Nothing is written here.
   * `filled` is not a download: it is the saved file with a recipient list added that USAspending had not
   * returned before, so the file keeps the times it had.
   * `closed` is false for the awards of a year still in progress, whose entries can come and go; for
   * everything else an answer that has lost an entry of the saved copy is refused.
   */
  async function save(src, date, url, { rows, labels, request }, { filled = false, closed = true, more = {}, layout = null } = {}) {
    if (!rows.length) throw new Error(`No rows returned for ${src} ${date ?? ''}: ${url}`);
    const path = rawFile(src, date);
    const good = usable(path);
    if (good && rows.length * 2 < good.rows) throw new Error(`The answer has ${rows.length} rows and the saved copy, ${path}, has ${good.rows}. Fewer than half is taken for a cut-off answer, so the saved copy is kept. Delete it to accept the shorter one.`);
    if (good && closed && ENTRY[src]) {
      const lost = lostEntries((await readSaved(path)).rows, rows, ENTRY[src]);
      if (lost.length) throw new Error(`The answer has ${rows.length} rows and lacks ${lost.length} ${lost.length === 1 ? 'entry' : 'entries'} that the saved copy, ${path}, has (${some(lost)}). An answer that has lost an entry is taken for a cut-off answer, so the saved copy is kept. Delete it to accept the answer.`);
    }
    const head = { source: src, url, ...(request ? { request } : {}), record_date: date ?? null, labels };
    // A wide sheet (OMB's workbooks, up to 90 columns and 5,760 rows) and CBO's long files of three short fields (3,334
    // rows) are saved one row to a line, which keeps them smaller and lets a change be seen row by row; everything else one
    // field to a line.
    const text = layout === 'rows' ? `${JSON.stringify(head, null, 1).replace(/\n}$/, () => `,\n "rows": [\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n ]\n}`)}\n` : JSON.stringify({ ...head, rows }, null, 1) + '\n';
    const sha256 = createHash('sha256').update(text).digest('hex');
    const old = before.get(path);
    const isNew = !old;
    const isChanged = old && old.sha256 !== sha256;
    // The publisher's answer is what the manifest recorded, but the copy on disk is not: put it back.
    const restored = old && !isChanged && !intact.has(path);
    if (isNew || isChanged || restored) {
      pending.set(path, { text, line: `  ${isNew ? 'new    ' : filled ? 'filled ' : isChanged ? 'REVISED' : 'restored'} ${path} (${rows.length} rows)` });
      if (!restored) changed.push({ path, source: src, record_date: date ?? null, kind: isNew ? 'new' : filled ? 'filled' : 'revised' });
    }
    if (!filled) downloaded++;
    const at = files.findIndex((f) => f.path === path);
    // A filled file is already listed in this run: its figures are as old, and it was last checked, as listed.
    // Otherwise the figures are this download's when it returned something new, and as old as before when it did not.
    const times = filled ? { downloaded_at: files[at].downloaded_at, checked_at: files[at].checked_at } : { downloaded_at: isNew || isChanged ? now : old.downloaded_at, checked_at: now };
    const entry = { path, source: src, record_date: date ?? null, url, rows: rows.length, sha256, changed_at: isNew || isChanged ? now : (old.changed_at ?? previous.fetched_at), ...times, ...more };
    if (at < 0) files.push(entry);
    else files[at] = entry;
  }

  // An error's lines as one: a failed request reads "<url> failed after 4 attempts: HTTP 503".
  const reason = (err) => err.message.replace(/\s*\n\s*/g, ' ');
  // A source that did not answer is one thing: the next run asks again. An answer that came and was refused
  // (short, or without an entry the saved copy has) is another when it repeats: the source keeps answering
  // short or has really withdrawn something, the file is not refreshed until a person has looked, and for a
  // year of USAspending detail no older year of its source is compared meanwhile. So a refused answer is
  // marked with the run in which its file was first refused, carried on from the manifest for as long as
  // every run since has refused it too, and summary.mjs fails a run in which a refusal is not the first.
  // A request that failed after its retries, and a year not asked for because of one, are not refusals.
  const unanswered = (message) => / failed after \d+ attempts: /.test(message) || message.startsWith('not asked for');
  const refusedSince = (src, path, message) => (unanswered(message) ? {} : { refused_since: (previous.problems ?? []).find((p) => p.source === src && p.path === path)?.refused_since ?? now });
  // A source saved one file per key has no path to name when nothing of it is saved and the run could not learn the key.
  const pathOf = (src, date) => (SOURCES[src].per_statement && (date === null || date === undefined) ? null : rawFile(src, date));
  const problem = (src, date, message, kept) => {
    problems.push({ source: src, record_date: date ?? null, path: pathOf(src, date), message, kept_previous: kept, ...refusedSince(src, pathOf(src, date), message) });
    log(`  could not refresh ${pathOf(src, date) ?? SOURCES[src].title}: ${message}${kept ? '' : ' (and there is no saved copy to fall back on)'}`);
  };

  // A source other than Treasury's statements and debt must not block them when it cannot be reached
  // or answers short. Keep the last saved copy and report it; the run's summary says what was not refreshed.
  async function optional(src, date, work) {
    try {
      await work();
    } catch (err) {
      const old = usable(rawFile(src, date));
      if (old) files.push(old);
      problem(src, date, reason(err), Boolean(old));
    }
  }

  // Which months has Treasury published? Keep every September (a full fiscal year)
  // plus the latest month (the fiscal year in progress).
  const t9 = `${API}${SOURCES.mts_table_9.endpoint}`;
  const published = (await fetchAll(`${t9}?filter=src_line_nbr:eq:1&fields=record_date&sort=record_date`)).rows.map((r) => r.record_date);
  const latest = published.at(-1);
  const dates = [...new Set([...published.filter(isSeptember), latest])];
  // A saved statement is given up in one case only: it is a month of a year in progress, and this run
  // downloads a later month of the same fiscal year in its place. A September statement is never given
  // up. Treasury lists every month it has published (140 in a row in December 2026), so a list that
  // lacks a month saved here, or that would leave a saved month with nothing to take its place, is a
  // cut-off answer. Nothing is downloaded from it and nothing is removed: the run stops here.
  const statements = previous.files.filter((f) => STATEMENT_TABLES.includes(f.source));
  const savedMonths = [...new Set(statements.filter((f) => intact.has(f.path)).map((f) => f.record_date))].sort();
  const replacedBy = (month) => (isSeptember(month) ? undefined : dates.find((d) => d > month && fiscalYearOf(d) === fiscalYearOf(month)));
  const unlisted = savedMonths.filter((m) => !published.includes(m));
  const unreplaced = savedMonths.filter((m) => published.includes(m) && !dates.includes(m) && !replacedBy(m));
  if (unlisted.length || unreplaced.length) {
    throw new Error(
      `Treasury's list of published months has ${published.length} month(s)${latest ? `, the latest ${latest}` : ''}. ` +
        (unlisted.length ? `It lacks ${unlisted.length} saved here (${some(unlisted)}). ` : '') +
        (unreplaced.length ? `It has no later month of the same fiscal year to take the place of ${some(unreplaced)}, saved here. ` : '') +
        'Treasury lists every month it has published, so this is taken for a cut-off answer: nothing was downloaded and no saved statement was removed. If Treasury really has withdrawn a month, delete the saved statements for it to accept the list.',
    );
  }
  log(`Monthly Treasury Statement: ${published.length} months published, latest ${latest}`);

  for (const date of dates) {
    for (const src of ['mts_table_9', 'mts_table_5']) {
      const url = `${API}${SOURCES[src].endpoint}?filter=record_date:eq:${date}&fields=${FIELDS[src]}`;
      const got = await fetchAll(url);
      got.rows.sort(byLine);
      await save(src, date, url, got);
    }
    for (const src of OPTIONAL_TABLES) {
      await optional(src, date, async () => {
        const url = `${API}${SOURCES[src].endpoint}?filter=record_date:eq:${date}&fields=${FIELDS[src]}`;
        const got = await fetchAll(url);
        got.rows.sort(byLine);
        await save(src, date, url, got);
      });
    }
  }

  // Federal award money by state, one request per fiscal year (October 1 through September 30).
  // When a year gets no answer at all, the rest are not asked for: with three tries of two minutes each,
  // a USAspending-wide hang would otherwise cost 78 minutes here alone, near the scheduled job's limit.
  let totalsCutOff = false;
  for (const date of dates) {
    const fy = fiscalYearOf(date);
    if (totalsCutOff) {
      const old = usable(rawFile('usaspending_states', String(fy)));
      if (old) files.push(old);
      problem('usaspending_states', String(fy), 'not asked for, because USAspending had not answered earlier in this run', Boolean(old));
      continue;
    }
    const failures = problems.length;
    await optional('usaspending_states', String(fy), async () => {
      const url = SOURCES.usaspending_states.url;
      const request = { scope: 'place_of_performance', geo_layer: 'state', filters: { time_period: [{ start_date: `${fy - 1}-10-01`, end_date: `${fy}-09-30` }] } };
      // Sent like every other request to USAspending's search: given up on after two minutes, and tried three times (state-detail.mjs).
      const body = await search('spending_by_geography', request);
      const rows = body.results.filter((r) => r.shape_code).sort((a, b) => a.shape_code.localeCompare(b.shape_code));
      // Every answer saved so far has all 56 states and territories. One without each of the 50 states and DC is
      // cut off, and so is one without a territory the saved copy of the year has (`save` refuses that).
      const lacking = missingStates(rows.map((r) => r.shape_code));
      if (lacking.length) throw new Error(`USAspending answered with ${rows.length} states and territories. Missing among the 50 states and DC: ${lacking.length} (${lacking.slice(0, 6).join(', ')}${lacking.length > 6 ? ', ...' : ''})`);
      await save('usaspending_states', String(fy), url, { rows, request, labels: { shape_code: 'State or territory', display_name: 'Name', aggregated_amount: 'Award amount (obligations)', population: 'Population used by USAspending', per_capita: 'Award amount per person' } });
    });
    // Only a request that got no answer stops the rest; a refused answer (one missing a place) does not.
    if (problems.slice(failures).some((p) => unanswered(p.message))) {
      totalsCutOff = true;
      log('  USAspending did not answer; the remaining years of state totals are left for the next run');
    }
  }

  // The USAspending detail. A year of the detail beneath each purpose takes several hundred requests, and
  // a year of the awards within each state about 150, so a saved year is not downloaded again on every run:
  //   - a year with no saved copy is downloaded;
  //   - the two most recent years are downloaded again once a week, since their figures are still moving;
  //   - every older year is kept up to date by comparing it with the source, one year per source per run:
  //     the year compared longest ago, and none more than once a week. A comparison asks only for the top
  //     of the year (checkExplorer: about 20 requests; checkStateDetail: 2) and sets every amount in the
  //     answer against the saved rows. Only a year that differs is downloaded again. No older year is
  //     compared in a run that is already downloading the newest years of that source again.
  // So a run that finds nothing changed spends about 22 requests on the older years, no run downloads
  // more than the weekly refresh or one older year of a source, and a correction USAspending makes to a
  // closed year is found within about as many runs as there are older years.
  const WEEK = 7 * 24 * 3600 * 1000;
  const fiscalYears = dates.map(fiscalYearOf);
  const newest = Math.max(...fiscalYears);
  const aWeekAgo = (time) => Date.parse(now) - Date.parse(time) > WEEK;
  // A fiscal year that is over (it has a September statement) does not lose a county or a state's list.
  const over = (fy) => dates.includes(`${fy}-09-30`);
  /** What to do with each year of a source in this run: download, compare, or leave. `first` picks years to compare ahead of the others. */
  function plan(src, years, first = () => false) {
    const list = years.map((fy) => {
      const old = usable(rawFile(src, String(fy)));
      const recent = fy >= newest - 1;
      return { fy, old, recent, action: !old || (recent && aWeekAgo(old.checked_at)) ? 'download' : 'leave' };
    });
    const refreshing = list.some((p) => p.action === 'download' && p.old);
    const due = refreshing ? [] : list.filter((p) => p.action === 'leave' && !p.recent && (first(p.fy) || aWeekAgo(p.old.checked_at)));
    due.sort((a, b) => first(b.fy) - first(a.fy) || Date.parse(a.old.checked_at) - Date.parse(b.old.checked_at) || b.fy - a.fy);
    if (due.length) due[0].action = 'compare';
    return list;
  }
  const leave = (old) => {
    files.push(old);
    notDue.push({ path: old.path, source: old.source, record_date: old.record_date, checked_at: old.checked_at });
  };
  /** Compare a saved older year with the source. Returns what `check` found; a year that is the same is kept, and marked as compared now. */
  async function compare(src, date, old, check) {
    const found = await check();
    const entry = { source: src, record_date: date, path: old.path, same: found.same, detail: found.detail, downloaded: false };
    compared.push(entry);
    log(`  compared ${old.path} with USAspending: ${found.detail}${found.same ? '' : ', so the year is downloaded again'}`);
    if (found.same) files.push({ ...old, checked_at: now });
    return { ...found, entry };
  }

  // The detail beneath each purpose (programs, what they buy, recipients).
  const failedLists = []; // per year downloaded in this run: recipient lists USAspending did not return
  const justAsked = new Set(); // the years downloaded in full in this run
  const LIST_LABEL = 'On a recipient_summary row: when that one list was downloaded, where that was not with the rest of the file';
  for (const { fy, old, action } of plan('usaspending_explorer', fiscalYears.filter((y) => y >= EXPLORER_FROM))) {
    const date = String(fy);
    if (action === 'leave') { leave(old); continue; }
    await optional('usaspending_explorer', date, async () => {
      const saved = old ? await readSaved(old.path) : null;
      const found = action === 'compare' ? await compare('usaspending_explorer', date, old, () => checkExplorer(saved, log)) : null;
      if (found?.same) return;
      // The saved copy goes along, so that a recipient list USAspending fails on today does not replace one saved earlier.
      const got = await fetchExplorer(fy, log, { previous: saved && { ...saved, downloaded_at: old.downloaded_at }, upper: found?.upper });
      if (!got) {
        // Only the saved quarter and later ones were asked for (see fetchExplorer): a saved period is never replaced by an earlier one.
        const through = saved?.request.filters.quarter;
        if (old) throw new Error(`USAspending says quarter ${through} of this fiscal year${through === '4' ? ' is' : ' and the quarters after it are'} not published, although the saved copy runs through quarter ${through}. An earlier quarter is not put in its place, so the saved copy is kept`);
        unpublished.push({ source: 'usaspending_explorer', record_date: date });
        return log(`  USAspending has not published fiscal year ${fy} yet`);
      }
      const request = { ...got.request, end_date: got.end_date };
      // Every amount is the one saved, for the same period: the answer is the saved file. It stays as it is,
      // each recipient list with the time it had, and nothing is rewritten. (Only a list that fails today
      // can be missing from the answer, and that one was kept from the saved copy.)
      const unchanged = saved && saved.request.end_date === request.end_date && JSON.stringify(saved.request.filters) === JSON.stringify(request.filters) && JSON.stringify(saved.rows.map(bare)) === JSON.stringify(got.rows.map(bare));
      const labels = { level: 'budget_function (purpose), federal_account (program), object_class (what it buys), recipient, recipient_summary (count and total of all recipients; only the largest are kept), recipient_unavailable', amount: `Obligations, fiscal year ${fy} through ${got.end_date.slice(0, 10)}`, budget_function: 'Parent budget function code', federal_account: 'Parent federal account id', object_class: 'Parent object class code', ...(got.rows.some((r) => r.downloaded_at) ? { downloaded_at: LIST_LABEL } : {}) };
      // A full year (quarter 4) does not lose a purpose. A year in progress is saved as it comes.
      if (unchanged) await save('usaspending_explorer', date, saved.url, saved);
      else await save('usaspending_explorer', date, SOURCES.usaspending_explorer.url, { rows: got.rows, labels, request }, { closed: saved?.request.filters.quarter === '4' });
      justAsked.add(rawFile('usaspending_explorer', date));
      if (found) found.entry.downloaded = true;
      if (got.kept || got.unavailable) failedLists.push({ record_date: date, kept: got.kept, unavailable: got.unavailable });
    });
  }

  // Recipient lists USAspending did not return when their year was downloaded are asked for again, a few
  // per run and taking turns (see RETRY in explorer.mjs), in every saved year. One that comes back takes
  // the place of the gap recorded for it. A year downloaded in this run has just been asked, so it waits,
  // and so does all of this when a year of the Spending Explorer could not be refreshed earlier in the run,
  // whether USAspending did not answer or its answer was refused.
  const answering = !problems.some((p) => p.source === 'usaspending_explorer');
  const waiting = [];
  for (const f of files.filter((f) => f.source === 'usaspending_explorer' && !justAsked.has(f.path))) {
    const file = await readSaved(f.path);
    for (const at of unavailableLists(file.rows)) waiting.push({ entry: f, file, at, request: file.request, key: `${f.record_date}/${at.budget_function}/${at.federal_account}/${at.object_class}` });
  }
  waiting.sort((a, b) => (a.key < b.key ? -1 : 1));
  // The turn starts after the last list tried in the run before, and goes round.
  const after = previous.recipient_lists_tried_through ?? '';
  const start = Math.max(0, waiting.findIndex((w) => w.key > after));
  const turn = answering ? [...waiting.slice(start), ...waiting.slice(0, start)].slice(0, RETRY.lists_per_run) : [];
  if (turn.length) log(`  ${waiting.length} recipient list(s) are saved as unavailable; asking USAspending again for ${turn.length}`);
  const lists = await retryRecipientLists(turn, now, log);
  const retried = { waiting: waiting.length, tried: turn.map((w, i) => ({ path: w.entry.path, record_date: w.entry.record_date, ...w.at, obtained: lists[i] !== null })), failed: failedLists };
  for (const f of new Set(turn.filter((w, i) => lists[i]).map((w) => w.entry))) {
    const mine = turn.map((w, i) => ({ ...w, list: lists[i] })).filter((w) => w.entry === f && w.list);
    const { file } = mine[0];
    await save('usaspending_explorer', f.record_date, file.url, { rows: mine.reduce((rows, w) => fillList(rows, w.at, w.list), file.rows), labels: { ...file.labels, downloaded_at: LIST_LABEL }, request: file.request }, { filled: true });
  }

  // What the award money in each state was for, and county totals. The same rule as above.
  // Newest year first. USAspending cuts off a client that has asked for a lot; when a year fails,
  // stop asking and leave the remaining years for the next run instead of hammering the service.
  // A finished year whose state totals were found revised earlier in this run is the first to be compared.
  const totalsRevised = (fy) => changed.some((c) => c.source === 'usaspending_states' && c.kind === 'revised' && c.record_date === String(fy));
  let cutOff = false;
  for (const { fy, old, action } of plan('usaspending_state_detail', [...fiscalYears].reverse(), totalsRevised)) {
    const date = String(fy);
    if (action === 'leave') { leave(old); continue; }
    if (cutOff) {
      // Due, but not asked for. That is a year not refreshed, and it is reported as one.
      if (old) files.push(old);
      problem('usaspending_state_detail', date, 'not asked for, because USAspending had not answered in full earlier in this run', Boolean(old));
      continue;
    }
    const failures = problems.length;
    await optional('usaspending_state_detail', date, async () => {
      const found = action === 'compare' ? await compare('usaspending_state_detail', date, old, async () => checkStateDetail(fy, await readSaved(old.path))) : null;
      if (found?.same) return;
      const got = await fetchStateDetail(fy, STATES, log, { top: found?.top });
      const labels = { level: 'county (total for one county), contracts_total (contracts in one state), program (an assistance program in one state), contract_agency, contract_recipient', amount: `Award amount (obligations), fiscal year ${fy}`, state: 'State the money was used in', fips: 'County FIPS code' };
      await save('usaspending_state_detail', date, SOURCES.usaspending_state_detail.url, { rows: got.rows, labels, request: got.request }, { closed: over(fy) });
      if (found) found.entry.downloaded = true;
    });
    if (problems.length > failures) {
      cutOff = true;
      log('  USAspending did not answer in full; the remaining years are left for the next run');
    }
  }

  // Each state government's own finances, from the Census Bureau. One small workbook per year.
  let censusYears = [];
  const censusSaved = previous.files.filter((f) => f.source === 'census_state_finances' && intact.has(f.path));
  try {
    censusYears = await listStateTotals();
    if (!censusYears.length) throw new Error('The Census Bureau\'s listing shows no state finance tables');
  } catch (err) {
    problems.push({ source: 'census_state_finances', record_date: null, path: null, message: reason(err), kept_previous: censusSaved.length > 0, ...refusedSince('census_state_finances', null, reason(err)) });
    log(`  could not list Census state finance tables: ${reason(err)}`);
    for (const f of censusSaved) files.push(f);
  }
  // A year saved earlier that the listing no longer shows is kept, and reported.
  for (const f of censusYears.length ? censusSaved.filter((f) => !censusYears.some((y) => String(y.year) === f.record_date)) : []) {
    files.push(f);
    problem('census_state_finances', f.record_date, 'no longer in the Census Bureau\'s listing', true);
  }
  for (const { year, url } of censusYears) {
    await optional('census_state_finances', String(year), async () => {
      const got = await fetchStateTotals(url);
      await save('census_state_finances', String(year), url, { rows: got.rows, labels: { line: 'Row number in the published worksheet', indent: 'Depth in the table outline', name: 'Row label as published', values: 'Thousands of dollars by state; X is as published (the workbook\'s footnote: "X - Not available.")' }, request: { title: got.title, last_revised: got.revised, xlsx_sha256: got.xlsx_sha256, row_numbers: ROW_NUMBERS } });
    });
  }

  const debtUrl = `${API}${SOURCES.debt_outstanding.endpoint}?fields=record_date,debt_outstanding_amt,record_fiscal_year&sort=record_date`;
  const debt = await fetchAll(debtUrl);
  await save('debt_outstanding', null, debtUrl, debt);

  const pennyFields = 'record_date,debt_held_public_amt,intragov_hold_amt,tot_pub_debt_out_amt,record_fiscal_year';
  const pennyUrl = `${API}${SOURCES.debt_to_penny.endpoint}?fields=${pennyFields}&sort=-record_date&page[size]=1`;
  const penny = await get(pennyUrl);
  await save('debt_to_penny', null, pennyUrl, { rows: penny.data, labels: penny.meta.labels });

  await optional('debt_to_penny_fy_end', null, async () => {
    // Debt to the Penny starts in 1993. Ask for the same days the yearly dataset reports. It has no entry
    // on a weekend, so for a year-end that falls on one, ask for the Friday before as well: that is the
    // day Treasury's year-end figure is the debt of (see validate.mjs).
    const days = debt.rows.map((r) => r.record_date).filter((d) => d >= '1993-04-01').flatMap((d) => {
      const weekday = new Date(`${d}T00:00:00Z`).getUTCDay();
      const back = weekday === 6 ? 1 : weekday === 0 ? 2 : 0;
      return back ? [new Date(Date.parse(`${d}T00:00:00Z`) - back * 86_400_000).toISOString().slice(0, 10), d] : [d];
    });
    const url = `${API}${SOURCES.debt_to_penny_fy_end.endpoint}?filter=record_date:in:(${days.join(',')})&fields=${pennyFields}&sort=record_date`;
    await save('debt_to_penny_fy_end', null, url, await fetchAll(url));
  });

  // Two tables saved whole, one file each, and downloaded in full on every run: the average interest rate on
  // the debt at the end of every month since January 2001, and the Treasury Bulletin's estimate of who holds
  // it (Table OFS-2) at the end of every quarter since March 2010. OFS-2 files each quarter under the issue of
  // the Bulletin it was published in, and a later issue can take over quarters an earlier one had, so it is
  // read by quarter, across every issue, never as the newest issue alone: a quarter that has moved to another
  // issue is the same entry (see ENTRY in validate.mjs), and one that has gone is a lost entry. The rows are put
  // in one order here, so an answer that comes back in another order is not taken for a revision.
  const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  for (const [src, sort, order] of [
    ['avg_interest_rates', 'record_date,src_line_nbr', (a, b) => byText(a.record_date, b.record_date) || Number(a.src_line_nbr) - Number(b.src_line_nbr)],
    ['ofs2_ownership', 'end_of_month,securities_owner', (a, b) => byText(a.end_of_month, b.end_of_month) || byText(a.securities_owner, b.securities_owner) || byText(a.record_date, b.record_date)],
  ]) {
    await optional(src, null, async () => {
      const url = `${API}${SOURCES[src].endpoint}?fields=${FIELDS[src]}&sort=${sort}`;
      const got = await fetchAll(url);
      got.rows.sort(order);
      await save(src, null, url, got);
    });
  }

  let fredCpi = null; // FRED's CPI-U as this run took it, for the decade BLS is asked for (see "BLS" below)
  for (const [src, s] of Object.entries(SOURCES).filter(([, s]) => s.series)) {
    await optional(src, null, async () => {
      const text = (await get(s.url, 'text')).replace(/\r/g, '').trim();
      const [header, ...lines] = text.split('\n');
      if (header !== `observation_date,${s.series}`) throw new Error(`Unexpected FRED header: ${header.slice(0, 80)}`);
      const rows = lines.map((l) => {
        const [observation_date, value] = l.split(',');
        return { observation_date, value };
      });
      const before = src === 'fred_CPIAUCNS' && usable(rawFile(src)) ? (await readSaved(rawFile(src))).rows : null;
      await save(src, null, s.url, { rows, labels: { observation_date: 'Observation date', value: `${s.subtitle}` } });
      if (src === 'fred_CPIAUCNS') fredCpi = rows;
      // CPI-U is not revised, so a month whose saved value FRED now gives differently is said in the run's summary.
      if (before) {
        const now_ = new Map(rows.map((r) => [r.observation_date, r.value]));
        for (const r of before) if (now_.has(r.observation_date) && now_.get(r.observation_date) !== r.value) cpiChanged.push({ month: r.observation_date.slice(0, 7), was: r.value, now: now_.get(r.observation_date) });
      }
    });
  }

  // ---- Context: GDP (BEA), CPI-U checked against BLS, and population (Census Bureau) ----
  // Each is saved one file per key (see sources.mjs): BEA one per release, named by the day BEA last changed its file;
  // BLS one per decade; the Census Bureau three pinned files and one per vintage since 2020. Only the newest is asked
  // for. A new release, vintage or decade file is a new file, held first to the newest one saved (it may not have lost
  // a quarter, a month or a place's year: ENTRY in validate.mjs); the earlier ones are carried into the manifest as
  // they are, and listed in `kept`. A pinned file is downloaded only when it is not saved intact.
  const keep = (f) => {
    files.push(f);
    kept.push({ path: f.path, source: f.source, record_date: f.record_date });
  };
  /**
   * A new release, vintage or decade file, held to the newest saved before it: no fewer than half its rows, and none of
   * its entries lost. A refused one is not saved, and the saved one is not to be deleted to make way for it: that is an
   * earlier release the publisher may no longer serve (BEA serves only its newest file), so it may be gone for good.
   */
  const KEEP_SAVED = 'Keep the saved copy: it is an earlier release, which the publisher may no longer serve. Each run asks again, and saves the new file once the answer is whole. If the publisher\'s own file has really dropped what is missing, OpenGov has to be changed to accept that (heldTo in src/fetch.mjs).';
  const heldTo = (src, f, savedRows, rows) => {
    if (rows.length * 2 < savedRows.length) throw new Error(`The answer has ${rows.length} rows and the newest saved copy, ${f.path}, has ${savedRows.length}. Fewer than half is taken for a cut-off answer, so it is not saved as a new file. ${KEEP_SAVED}`);
    const lost = lostEntries(savedRows, rows, ENTRY[src]);
    if (lost.length) throw new Error(`The answer has ${rows.length} rows and lacks ${lost.length} ${lost.length === 1 ? 'entry' : 'entries'} that the newest saved copy, ${f.path}, has (${some(lost)}). An answer that has lost an entry is taken for a cut-off answer, so it is not saved as a new file. ${KEEP_SAVED}`);
  };
  const byKey = (a, b) => (a.record_date < b.record_date ? -1 : a.record_date > b.record_date ? 1 : 0);

  // BEA: its file of every quarterly series (about 36 MB) is asked for only if it changed since the newest saved
  // release's (If-Modified-Since, with the Last-Modified date noted on that release's manifest entry). A changed file
  // is read as it arrives and only GDP (A191RC) is kept. A new release is saved only when those rows differ from the
  // newest saved release; BEA serves only its newest, so an earlier release is kept and never asked for again.
  {
    const releases = previous.files.filter((f) => f.source === 'bea_nipa').sort(byKey);
    const newestRelease = releases.at(-1);
    for (const f of releases.slice(0, -1)) {
      if (intact.has(f.path)) keep(f);
      else problem('bea_nipa', f.record_date, 'an earlier release that BEA no longer serves: the saved copy is missing or damaged and cannot be downloaded again, so it is left out', false);
    }
    const good = newestRelease ? usable(newestRelease.path) : undefined;
    try {
      const got = await fetchBea(good?.http_last_modified ?? null);
      // (An answer that the saved release is current counts as a download of it, as save() counts one that is the same.)
      if (got.notModified) {
        if (!good) throw new Error('BEA answered that its file has not changed, but no release is saved here');
        files.push({ ...good, checked_at: now });
        downloaded++;
      } else {
        const savedRows = good ? (await readSaved(good.path)).rows : null;
        if (good && got.release < good.record_date) throw new Error(`BEA's file is dated ${got.release}, before the newest release saved here (${good.record_date}), so it is not taken for a new release`);
        if (good && JSON.stringify(savedRows) === JSON.stringify(got.rows)) {
          // A newer file whose GDP is as saved: no new file. Its date is noted, so the next run asks only if it changes again.
          files.push({ ...good, checked_at: now, http_last_modified: got.last_modified });
          downloaded++;
        } else {
          if (good && got.release !== good.record_date) heldTo('bea_nipa', good, savedRows, got.rows);
          await save('bea_nipa', got.release, BEA_URL, { rows: got.rows, labels: { series: 'BEA series code (A191RC: gross domestic product, current dollars)', period: 'Quarter', value: 'Millions of dollars, seasonally adjusted at annual rates, as published' }, request: got.request }, { more: { http_last_modified: got.last_modified } });
          if (good && got.release !== good.record_date) keep(good);
        }
      }
    } catch (err) {
      if (good) files.push(good);
      problem('bea_nipa', newestRelease?.record_date ?? null, reason(err), Boolean(good));
    }
  }

  // BLS: the current decade, on every run, through version 1 of its API (no key; ten years at most). The current decade
  // is that of the newest month FRED's CPI-U has, as this run took it or else as saved (see blsDecade), not of today's
  // date. A saved earlier decade is kept, and asked for again only if its file is not intact.
  {
    const cpi = fredCpi ?? (usable(rawFile('fred_CPIAUCNS')) ? (await readSaved(rawFile('fred_CPIAUCNS'))).rows : null);
    const decade = blsDecade(cpi, now);
    const decades = previous.files.filter((f) => f.source === 'bls_cpi').sort(byKey);
    for (const f of decades.filter((f) => f.record_date !== decade && intact.has(f.path))) keep(f);
    for (const d of [...new Set([...decades.filter((f) => !intact.has(f.path)).map((f) => f.record_date), decade])]) {
      await optional('bls_cpi', d, async () => {
        const got = await fetchBls(d);
        await save('bls_cpi', d, BLS_URL, { rows: got.rows, labels: { year: 'Year', period: 'M01 to M12: the month; M13: the annual average', value: 'Index, 1982-84=100, not seasonally adjusted, as published ("-" where BLS published none)', footnotes: 'Footnotes as published' }, request: got.request });
      });
    }
  }

  // The Census Bureau: three pinned files, downloaded only when not saved intact, and the newest vintage since 2020,
  // found in its listing on every run (two requests) and downloaded (one). Every earlier vintage is kept.
  {
    const labels = { line: 'Line of the published file', place: 'US, or the two-letter code of a state, DC or Puerto Rico', fips: 'FIPS code as published (00: the nation)', name: 'Name as published', year: 'The year of the 1 July the estimate is for', population: 'Population on 1 July, as published' };
    const saved = previous.files.filter((f) => f.source === 'census_population');
    for (const [key, pin] of Object.entries(CENSUS_PINNED)) {
      const f = saved.find((x) => x.record_date === key);
      if (f && intact.has(f.path)) { keep(f); continue; }
      await optional('census_population', key, async () => {
        const got = await fetchCensus(key, pin.url, pin.title);
        await save('census_population', key, pin.url, { rows: got.rows, labels, request: got.request });
      });
    }
    const vintages = saved.filter((f) => !CENSUS_PINNED[f.record_date]).sort((a, b) => vintageOrder(a.record_date) - vintageOrder(b.record_date));
    let found = null;
    try {
      found = await newestVintage();
      const newestSaved = vintages.at(-1);
      if (newestSaved && vintageOrder(found.key) < vintageOrder(newestSaved.record_date)) throw new Error(`The Census Bureau's listing has vintage ${found.key.slice(1)} as its newest, older than vintage ${newestSaved.record_date.slice(1)} saved here, so it is taken for a cut-off listing`);
    } catch (err) {
      found = null;
      for (const f of vintages.filter((f) => intact.has(f.path))) files.push(f);
      problem('census_population', vintages.at(-1)?.record_date ?? null, reason(err), vintages.some((f) => intact.has(f.path)));
    }
    if (found) {
      for (const f of vintages.filter((f) => f.record_date !== found.key)) {
        if (intact.has(f.path)) { keep(f); continue; }
        await optional('census_population', f.record_date, async () => {
          const got = await fetchCensus(f.record_date, f.url, `Vintage ${f.record_date.slice(1)}`);
          await save('census_population', f.record_date, f.url, { rows: got.rows, labels, request: got.request });
        });
      }
      await optional('census_population', found.key, async () => {
        const got = await fetchCensus(found.key, found.url, found.title);
        const before = vintages.filter((f) => f.record_date !== found.key && intact.has(f.path)).at(-1);
        if (before && !usable(rawFile('census_population', found.key))) heldTo('census_population', before, (await readSaved(before.path)).rows, got.rows);
        await save('census_population', found.key, found.url, { rows: got.rows, labels, request: got.request });
      });
    }
  }

  // ---- OMB: the pinned edition (OMB_EDITION) of the Historical Tables and the Public Budget Database ----
  // Each file is downloaded only when it is not saved intact; otherwise it is carried into the manifest as it is and listed
  // in `kept`. A pinned file is never downloaded again to be compared: an edition is not revised once published, and a
  // newer one restates history and is moved to by a person. Files of an edition the pin has moved from are kept, and not
  // read by the build. Then two probes look for the next edition, and only report it (see omb.mjs).
  {
    const E = OMB_EDITION;
    const labels = { line: 'Row of the published worksheet', cells: 'Each cell by its column letter, as the workbook holds it: the text, or the number as written (Excel writes up to 17 digits: 4.0999999999999996 is 4.1)' };
    const wanted = [...TABLE_IDS.map((t) => ['omb_historical_tables', `${E}-${t}`, () => fetchTable(E, t)]), ...DATABASE_FILES.map((k) => ['omb_budget_database', `${E}-${k}`, () => fetchDatabase(E, k)])];
    for (const f of previous.files.filter((f) => ['omb_historical_tables', 'omb_budget_database'].includes(f.source) && !wanted.some(([src, key]) => src === f.source && key === f.record_date))) {
      if (intact.has(f.path)) keep(f);
      else log(`  ${f.path}: a file of an edition OpenGov no longer reads is missing or damaged, so it is left out of the manifest`);
    }
    for (const [src, key, get] of wanted) {
      const f = usable(rawFile(src, key));
      if (f) { keep(f); continue; }
      await optional(src, key, async () => {
        const got = await get();
        await save(src, key, got.request.url, { rows: got.rows, labels, request: got.request }, { layout: 'rows' });
      });
    }
    const probe = await probeEdition(E);
    newer.push(...probe.newer);
    for (const n of probe.newer) log(`  newer edition: ${n.message}`);
    for (const u of probe.unreachable) log(`  could not look for a newer OMB edition (this is not counted as a problem): ${u}`);
  }

  // ---- CBO: the pinned vintages of its ten-year baseline (CBO_VINTAGES), each at the pinned commit (CBO_COMMIT) ----
  // A file at a commit does not change, so each vintage saved intact from the pinned commit is carried into the manifest as it
  // is and listed in `kept`; it is never downloaded again to be compared. One that is missing or damaged is downloaded. So is
  // one saved from another commit, after a person has moved CBO_COMMIT: that answer is held to the saved copy like any other
  // (no fewer than half its rows, and no entry of it lost: ENTRY in validate.mjs), so a correction CBO has made comes in only
  // whole. A saved vintage that is no longer listed is kept, and not read by the build. Then the probe looks for a newer
  // vintage in CBO's catalog, and only reports it (see cbo.mjs).
  {
    const labels = { date: 'The fiscal year, as CBO writes it (FY2026)', variable: 'CBO\'s name for the series (the dataset\'s schema.json describes each)', value: 'As published: billions of dollars, or for a variable ending _gdp_share a percentage of GDP. The first year of a vintage is actual; the years after it are projections' };
    for (const f of previous.files.filter((f) => f.source === 'cbo_baseline' && !CBO_VINTAGES.includes(f.record_date))) {
      if (intact.has(f.path)) keep(f);
      else log(`  ${f.path}: a vintage OpenGov no longer reads is missing or damaged, so it is left out of the manifest`);
    }
    for (const vintage of CBO_VINTAGES) {
      const f = usable(rawFile('cbo_baseline', vintage));
      if (f && f.url === cboUrl(vintage, CBO_COMMIT)) { keep(f); continue; }
      await optional('cbo_baseline', vintage, async () => {
        const got = await fetchVintage(vintage, CBO_COMMIT);
        await save('cbo_baseline', vintage, got.request.url, { rows: got.rows, labels, request: got.request }, { layout: 'rows' });
      });
    }
    const probe = await probeVintages(CBO_VINTAGES);
    newer.push(...probe.newer);
    for (const n of probe.newer) log(`  newer vintage: ${n.message}`);
    for (const u of probe.unreachable) log(`  could not look for a newer CBO baseline (this is not counted as a problem): ${u}`);
  }

  // Only each September statement and the newest month are kept. Last month's statement is given up for a
  // later month of the same fiscal year (see `replacedBy`), table by table: a table whose later month is not
  // saved, because that one request failed, stays listed until it is. Nothing else is ever dropped or removed.
  const superseded = statements.filter((f) => !dates.includes(f.record_date) && replacedBy(f.record_date));
  const inPlace = (f) => files.some((x) => x.source === f.source && x.record_date === replacedBy(f.record_date));
  for (const f of superseded.filter((f) => !inPlace(f) && intact.has(f.path))) files.push(f);

  const manifest = { fetched_at: now, latest_statement: latest, files, problems, ...(turn.length || after ? { recipient_lists_tried_through: turn.at(-1)?.key ?? after } : {}) };

  // Writing. Every source has been asked, and only now is anything written: a run that stopped before this
  // point left data/raw/ and its manifest untouched. Each file is put in place whole and recorded at once in
  // the manifest as it was before this run, so that if the run is stopped between two files the manifest
  // still has the checksum of every file on disk, and the next run finds each saved copy whole and holds
  // its answer to it. The manifest of this run, with its times and its problems, goes in last.
  const manifestPath = join(root, 'data/raw/manifest.json');
  const recorded = { ...previous, files: [...previous.files] };
  for (const [path, { text, line }] of pending) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await put(join(root, path), text);
    const at = recorded.files.findIndex((f) => f.path === path);
    recorded.files.splice(at < 0 ? recorded.files.length : at, at < 0 ? 0 : 1, files.find((f) => f.path === path));
    await put(manifestPath, JSON.stringify(recorded, null, 1) + '\n');
    log(line);
  }
  await put(manifestPath, JSON.stringify(manifest, null, 1) + '\n');

  // The replaced files are taken off the disk, so the folder holds exactly what the manifest lists.
  for (const f of superseded.filter(inPlace)) {
    await rm(join(root, f.path), { force: true });
    log(`  removed  ${f.path} (no longer the newest month: ${replacedBy(f.record_date)} takes its place)`);
  }

  log(`${files.length} files in the manifest: ${downloaded} downloaded (${changed.filter((c) => c.kind === 'new').length} new, ${changed.filter((c) => c.kind === 'revised').length} revised), ${compared.filter((c) => c.same).length} compared with the source and unchanged, ${notDue.length} not due${problems.length ? `, ${problems.length} could not be refreshed` : ''}`);
  return { manifest, changed, problems, notDue, compared, retried, unpublished, downloaded, kept, newer, cpi_changed: cpiChanged };
}
