// Downloads every source and saves it under data/raw/.
// Nothing here changes a number. All calculation happens in transform.mjs and validate.mjs.
//
// Treasury's API rows are saved as returned. The other sources are saved as rows read from the
// response, with each amount as published: the USAspending results that are kept (see explorer.mjs and
// state-detail.mjs), BEA's, BLS's and the Census Bureau's rows (see context-fetch.mjs), Treasury's yield
// curves (see yields.mjs), the Federal Reserve Board's series pinned from its releases' data files (see
// fed-ddp.mjs; the zip itself is not kept, only its SHA-256), and the Census workbook's table (see census.mjs;
// the workbook itself is not kept, only its SHA-256), the Census Bureau's economic indicators pinned from its releases' data sets
// (see census-indicators.mjs) and its Table H-5 of household income (see census-income.mjs), and FHFA's house price index read from
// its master file (see fhfa.mjs), each with the SHA-256 of what was downloaded. The Daily Treasury Statement's rows (see dts.mjs) are
// Treasury's API rows, saved as returned.
// Every source is its publisher's own: nothing is downloaded from a copy another site republishes.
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
// for the one case in which a saved statement is replaced, and "The Federal Reserve Board's series" for a
// release's file whose rows are now saved one file per year.
// The run returns what it downloaded, what it only compared with the source, what it left alone because
// it was not due, and what it could not get.

import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { API, SOURCES, STATES, rawFile, downloadedAt, checkedAt, OMB_EDITION, CBO_VINTAGES, CBO_COMMIT, cboUrl } from './sources.mjs';
import { fetchExplorer, checkExplorer, unavailableLists, retryRecipientLists, fillList, RETRY } from './explorer.mjs';
import { fetchStateDetail, checkStateDetail, post as search } from './state-detail.mjs';
import { listStateTotals, fetchStateTotals, ROW_NUMBERS } from './census.mjs';
import { missingStates, lostEntries, some, ENTRY, EXPLORER_FROM, termsChecks } from './validate.mjs';
import { BEA_MONTHLY_URL, BEA_MONTHLY, fetchBeaMonthly, beaMonthlyOf, BEA_URL, BEA_SERIES, BEA_REFERENCE_YEAR, fetchBea, beaSeriesOf, BLS_URL, fetchBls, parseBls, parseBlsSeries, blsDecades, blsBackfill, hasPreliminary, BLS_PER_RUN, BLS_SERIES, CPI_SERIES, CENSUS_PINNED, newestVintage, fetchCensus, vintageOrder } from './context-fetch.mjs';
import { fetchTable, fetchDatabase, probeEdition, TABLE_IDS, DATABASE_FILES } from './omb.mjs';
import { fetchVintage, probeVintages } from './cbo.mjs';
import { YIELD_SOURCES, yieldYears, fetchYields } from './yields.mjs';
import { FED_RELEASES, fetchFed, fedRows, fedFiles, isDaily, releaseOfKey } from './fed-ddp.mjs';
import { dtsYears, dtsUrl, dtsClosing } from './dts.mjs';
import { FED_DDP, CENSUS_INDICATORS, INCOME_TABLE, FHFA_HPI } from './sources.mjs';
import { CENSUS_PROGRAMS, fetchIndicators } from './census-indicators.mjs';
import { fetchIncome } from './census-income.mjs';
import { fetchFhfa } from './fhfa.mjs';
import { WEEKLY, NARA, CDIR, naraYears, naraUrl, askPage, readPage, termsOf, newRows, weeklyDue as pageDue } from './terms.mjs';
import { TYPES as BILL_KINDS, keyOf as billKey, listingUrl, zipName, askGovInfo, readType, Refused as BillsRefused } from './billstatus.mjs';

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
 *   cpi_changed: months of CPI-U whose saved value BLS now gives differently: { month, was, now };
 *   reference: the pages of who held office (terms.mjs): { asked (requests sent), seconds, waiting (the weekly pages due but left
 *   for the next run, because this run downloads a year of USAspending detail), new_rows ([{ source, record_date, text }]: rows a
 *   page has that its saved copy did not) };
 *   bills: GovInfo's Bill Status (billstatus.mjs): { asked (requests sent), bytes, seconds, read (files read), zips (the kinds read from
 *   their zips), kinds: [{ type, listed, read, selected, zip, seconds }] (each kind answered) }.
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
  const cpiChanged = []; // months of CPI-U whose saved value BLS now gives differently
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
  // `held`: the answer has already been held to the saved copy by the caller, as a whole of which this file is a part (the Federal
  // Reserve Board's release saved in a file per year), so it is not held again file by file.
  // `head`: what the file begins with, in place of the usual source, url, request, record_date and labels (the pages of who held office:
  // their url, when they were read, the SHA-256 of the page and its Last-Modified date; see "Who held office" below).
  // `as`: the name of the list of rows in the file, `rows` but for GovInfo's Bill Status, whose rows are the `files` a listing names.
  async function save(src, date, url, { rows, labels, request }, { filled = false, closed = true, more = {}, layout = null, held = false, head: top = null, as = 'rows' } = {}) {
    if (!rows.length) throw new Error(`No rows returned for ${src} ${date ?? ''}: ${url}`);
    const path = rawFile(src, date);
    const good = usable(path);
    if (good && !held && rows.length * 2 < good.rows) throw new Error(`The answer has ${rows.length} rows and the saved copy, ${path}, has ${good.rows}. Fewer than half is taken for a cut-off answer, so the saved copy is kept. Delete it to accept the shorter one.`);
    if (good && closed && !held && ENTRY[src]) {
      const lost = lostEntries((await readSaved(path)).rows, rows, ENTRY[src]);
      if (lost.length) throw new Error(`The answer has ${rows.length} rows and lacks ${lost.length} ${lost.length === 1 ? 'entry' : 'entries'} that the saved copy, ${path}, has (${some(lost)}). An answer that has lost an entry is taken for a cut-off answer, so the saved copy is kept. Delete it to accept the answer.`);
    }
    const head = top ?? { source: src, url, ...(request ? { request } : {}), record_date: date ?? null, labels };
    // A wide sheet (OMB's workbooks, up to 90 columns and 5,760 rows) and the long files of a few short fields (CBO's 3,334
    // rows; the Federal Reserve Board's, the Daily Treasury Statement's, the Census Bureau's indicators and Table H-5, and
    // FHFA's index) are saved one row to a line (`layout: 'rows'`), which keeps them smaller and lets a change be seen row by
    // row; everything else one field to a line.
    const text = layout === 'rows' ? `${JSON.stringify(head, null, 1).replace(/\n}$/, () => `,\n "${as}": [\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n ]\n}`)}\n` : JSON.stringify({ ...head, [as]: rows }, null, 1) + '\n';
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
  // A request that failed after its retries (or at once, for an answer that asking again would not change, such as BLS's
  // daily limit), and a year not asked for because of one, are not refusals.
  const unanswered = (message) => / failed after \d+ attempts?: /.test(message) || message.startsWith('not asked for');
  // `as`: the kind of refusal, where a source tells two apart (GovInfo's Bill Status: 'layout', a listing or file laid out another
  // way, which summary.mjs reports and never fails a run for). A refusal of another kind than the run before's begins anew.
  const refusedSince = (src, path, message, as = null) => (unanswered(message) ? {} : { refused_since: (previous.problems ?? []).find((p) => p.source === src && p.path === path && (p.refused_as ?? null) === as)?.refused_since ?? now });
  // A source saved one file per key has no path to name when nothing of it is saved and the run could not learn the key.
  const pathOf = (src, date) => (SOURCES[src].per_statement && (date === null || date === undefined) ? null : rawFile(src, date));
  const problem = (src, date, message, kept, { refused_as = null } = {}) => {
    problems.push({ source: src, record_date: date ?? null, path: pathOf(src, date), message, kept_previous: kept, ...refusedSince(src, pathOf(src, date), message, refused_as), ...(refused_as && !unanswered(message) ? { refused_as } : {}) });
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

  // How many years of USAspending detail this run downloads in full (a long day: the pages of who held office wait; see below).
  let detailDownloads = 0;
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
      detailDownloads++;
      const got = await fetchExplorer(fy, log, { previous: saved && { ...saved, downloaded_at: old.downloaded_at }, upper: found?.upper });
      // (A year USAspending has not published is one request answered HTTP 400, not a download.)
      if (!got) detailDownloads--;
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
      detailDownloads++;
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

  // ---- Context: GDP (BEA), CPI-U (BLS), and population (Census Bureau) ----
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

  // BEA: its file of every quarterly series (about 36 MB) is asked for only if it changed since the file the saved releases
  // were last brought up to date with (If-Modified-Since, with the Last-Modified date noted on the newest release's manifest
  // entry of each source). A changed file is read as it arrives, once, and two sources are kept from it, each in files of
  // its own: GDP (A191RC) as bea_nipa, whose saved files are as they always were, and the Charts tab's series (BEA_SERIES)
  // as bea_series. Each is saved as a new release only when its rows differ from its newest saved release, and held to it;
  // BEA serves only its newest file, so an earlier release is kept and never asked for again.
  //   - The date asked from is the earlier of the two sources' dates, so a source refused in one run (its date stays) is
  //     read again in full in the next, where it is refused again or taken; on an ordinary day both have the same date
  //     and one request answered 304 covers both.
  //   - While no bea_series file is saved, BEA is asked without a date: one full download, the first time (BEA's file of
  //     the release GDP is saved from is not served any more once BEA has a newer one, so there is no other way to read it).
  //   - A release that lacks a series the newest saved bea_series has is refused. A series BEA's file has never had is
  //     left out (nothing of it is saved, so the Charts tab does not list it) and said in the summary.
  //   - When BEA does not answer, its monthly file (below) is not asked for in this run.
  let beaSilent = false;
  {
    const KEEP_EARLIER = 'an earlier release that BEA no longer serves: the saved copy is missing or damaged and cannot be downloaded again, so it is left out';
    const releasesOf = (src) => previous.files.filter((f) => f.source === src).sort(byKey);
    const releases = releasesOf('bea_nipa'), seriesReleases = releasesOf('bea_series');
    const newestRelease = releases.at(-1), newestSeries = seriesReleases.at(-1);
    for (const [src, list] of [['bea_nipa', releases], ['bea_series', seriesReleases]]) {
      for (const f of list.slice(0, -1)) {
        if (intact.has(f.path)) keep(f);
        else problem(src, f.record_date, KEEP_EARLIER, false);
      }
    }
    const good = newestRelease ? usable(newestRelease.path) : undefined;
    const goodSeries = newestSeries ? usable(newestSeries.path) : undefined;
    const noted = [good?.http_last_modified, goodSeries?.http_last_modified];
    const since = noted.every(Boolean) ? noted.sort((a, b) => Date.parse(a) - Date.parse(b))[0] : null;
    let got = null;
    try {
      got = await fetchBea(since);
      if (got.notModified && !(good && goodSeries)) throw new Error('BEA answered that its file has not changed, but no release is saved here');
    } catch (err) {
      got = null;
      for (const [src, f, newest] of [['bea_nipa', good, newestRelease], ['bea_series', goodSeries, newestSeries]]) {
        if (f) files.push(f);
        problem(src, newest?.record_date ?? null, reason(err), Boolean(f));
      }
      if (unanswered(reason(err)) && !err.final) {
        beaSilent = true;
        log('  BEA did not answer, so its monthly file is not asked for in this run');
      }
    }
    if (got?.notModified) {
      // (An answer that the saved releases are current counts as a download of each, as save() counts one that is the same.)
      files.push({ ...good, checked_at: now }, { ...goodSeries, checked_at: now });
      downloaded += 2;
    } else if (got) {
      // GDP.
      try {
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
      } catch (err) {
        if (good) files.push(good);
        problem('bea_nipa', newestRelease?.record_date ?? null, reason(err), Boolean(good));
      }
      // The Charts tab's series, from the same file.
      try {
        const { rows, missing } = beaSeriesOf(got);
        const savedRows = goodSeries ? (await readSaved(goodSeries.path)).rows : null;
        const kept = [...new Set((savedRows ?? []).map((r) => r.series))];
        const lacking = kept.filter((c) => missing.includes(c));
        if (lacking.length) throw new Error(`BEA's file of ${got.release} has no line of ${lacking.join(', ')}, which the newest saved release, ${goodSeries.path}, has. A release that lacks a series kept here is taken for a cut-off or changed file, so it is not saved as a new file. ${KEEP_SAVED}`);
        const never = missing.filter((c) => !kept.includes(c));
        if (never.length) {
          unpublished.push({ source: 'bea_series', record_date: got.release, series: never });
          log(`  BEA's file has no line of ${never.join(', ')}; nothing of ${never.length === 1 ? 'it' : 'them'} is saved, and the Charts tab leaves ${never.length === 1 ? 'its line' : 'their lines'} out`);
        }
        if (!rows.length) {
          // Nothing to save. (Only while none is saved: a saved series lacking is refused above.)
        } else if (goodSeries && got.release < goodSeries.record_date) {
          throw new Error(`BEA's file is dated ${got.release}, before the newest release saved here (${goodSeries.record_date}), so it is not taken for a new release`);
        } else if (goodSeries && JSON.stringify(savedRows) === JSON.stringify(rows)) {
          files.push({ ...goodSeries, checked_at: now, http_last_modified: got.last_modified });
          downloaded++;
        } else {
          if (goodSeries && got.release !== goodSeries.record_date) heldTo('bea_series', goodSeries, savedRows, rows);
          await save('bea_series', got.release, BEA_URL, { rows, labels: { series: `BEA series code (series_units in src/sources.mjs gives the unit of each): ${BEA_SERIES.join(', ')}`, period: 'Quarter', value: `As published, in the unit of its series, seasonally adjusted (A191RX: millions of chained ${BEA_REFERENCE_YEAR} dollars at annual rates; A191RL: percent change from the quarter before at an annual rate; A191RD: index, ${BEA_REFERENCE_YEAR}=100)` }, request: got.request }, { more: { http_last_modified: got.last_modified } });
          if (goodSeries && got.release !== goodSeries.record_date) keep(goodSeries);
        }
      } catch (err) {
        if (goodSeries) files.push(goodSeries);
        problem('bea_series', newestSeries?.record_date ?? got.release, reason(err), Boolean(goodSeries));
      }
    }
  }

  // BLS: through version 1 of its API (no key; ten years and 25 series a request at most, and few requests a day). One
  // request a decade carries CPI-U and the chart series, and its answer is split into two files: bls_cpi/<decade>.json
  // (CPI-U, what amounts are converted to the dollars of one year with) and bls_series/<decade>.json (the chart series), each
  // held to its saved copy on its own. Which decades a run asks for (see blsDecades), from what is saved:
  //   - the current decade, that of the newest month of CPI-U saved (not of today's date), on every run;
  //   - the next decade too, while the newest month saved is the current decade's last December, so a new decade is found;
  //   - the decade before too, while BLS marks a month of it saved here preliminary, so its revisions and marks come in;
  //   - an earlier decade from the 1930s that lacks either file, newest first, at most BLS_PER_RUN a run (so the saved
  //     decades run back from the current one), until every one is saved.
  // Any other saved decade is kept as it is. A decade of which BLS has no month of a source's series has nothing to save:
  // that is said, and it is asked for again in a later run. When BLS does not answer (it is down, or its limit of requests a
  // day is reached), it is not asked again in this run, and a saved decade it would have been asked for is kept as it is.
  {
    const BLS = { bls_cpi: parseBls, bls_series: parseBlsSeries };
    const rowsOf = async (src, d) => (usable(rawFile(src, d)) ? (await readSaved(rawFile(src, d))).rows : null);
    const savedCpi = [];
    for (const f of previous.files.filter((f) => f.source === 'bls_cpi' && intact.has(f.path))) savedCpi.push(...(await rowsOf('bls_cpi', f.record_date)));
    const marked = new Set();
    for (const f of previous.files.filter((f) => Object.keys(BLS).includes(f.source) && intact.has(f.path))) if (hasPreliminary(await rowsOf(f.source, f.record_date))) marked.add(f.record_date);
    const { current, next, previous: before } = blsDecades(savedCpi, now, (d) => marked.has(d));
    // Each file records the request that returns its own rows: the same decade, for its own series only.
    const IDS = { bls_cpi: [CPI_SERIES], bls_series: BLS_SERIES };
    const LABELS = {
      bls_cpi: { year: 'Year', period: 'M01 to M12: the month; M13: the annual average', value: 'Index, 1982-84=100, not seasonally adjusted, as published ("-" where BLS published none)', footnotes: 'Footnotes as published' },
      bls_series: { series: 'BLS series id (series_units in src/sources.mjs gives the unit of each)', year: 'Year', period: 'M01 to M12: the month', value: 'As published, in the unit of its series ("-" where BLS published none)', footnotes: 'Footnotes as published (code P: preliminary)' },
    };
    // The decades asked for whole, both files, on this run; an earlier decade not saved whole is asked for only its missing file.
    const always = [current, before, next].filter(Boolean);
    const whole = (d) => Object.keys(BLS).every((src) => intact.has(rawFile(src, d)));
    for (const src of Object.keys(BLS)) for (const f of previous.files.filter((f) => f.source === src && !always.includes(f.record_date) && intact.has(f.path)).sort(byKey)) keep(f);
    const missing = blsBackfill(current, whole).filter((d) => !always.includes(d));
    if (missing.length > BLS_PER_RUN) log(`  BLS: ${missing.length} earlier decades are not saved yet; ${BLS_PER_RUN} are asked for in this run, newest first`);
    const asked = [...always, ...missing.slice(0, BLS_PER_RUN)];
    let silent = false;
    for (const d of asked) {
      const wanted = Object.keys(BLS).filter((src) => always.includes(d) || !intact.has(rawFile(src, d)));
      if (silent) {
        // Not asked for: a saved file of the decade stays as it is, and is reported as not refreshed.
        for (const src of wanted) {
          const old = usable(rawFile(src, d));
          if (old) {
            files.push(old);
            problem(src, d, 'not asked for, because BLS had not answered earlier in this run', true);
          }
        }
        continue;
      }
      let got;
      try {
        got = await fetchBls(d, { required: d === current || d === before });
      } catch (err) {
        for (const src of wanted) {
          const old = usable(rawFile(src, d));
          if (old) files.push(old);
          problem(src, d, reason(err), Boolean(old));
        }
        log('  BLS did not answer, so it is not asked for another decade in this run');
        silent = true;
        continue;
      }
      for (const src of wanted) {
        await optional(src, d, async () => {
          const rows = BLS[src](got.body, d);
          // No month of the source's series in the decade, and none saved: BLS has nothing of it for those years. (A saved
          // copy is held to the answer by save(), so an answer that lacks what it has is refused.)
          if (!rows.length && !usable(rawFile(src, d))) {
            unpublished.push({ source: src, record_date: d });
            return log(`  BLS has no month of ${src === 'bls_cpi' ? 'CPI-U' : 'the chart series'} for ${d} to ${Number(d) + 9}; nothing is saved for it`);
          }
          const was = src === 'bls_cpi' ? await rowsOf(src, d) : null;
          await save(src, d, BLS_URL, { rows, labels: LABELS[src], request: { url: got.request.url, body: { ...got.request.body, seriesid: IDS[src] } } });
          // BLS does not revise CPI-U once it is published, and amounts are converted with it, so a month whose saved value
          // BLS now gives differently is said in the run's summary.
          if (was) {
            const value = new Map(rows.map((r) => [`${r.year}-${r.period}`, r.value]));
            for (const r of was) {
              const k = `${r.year}-${r.period}`;
              if (value.has(k) && value.get(k) !== r.value) cpiChanged.push({ month: `${r.year}-${r.period.slice(1)}`, was: r.value, now: value.get(k) });
            }
          }
        });
      }
    }
  }

  // Treasury's daily par yield curves (see yields.mjs): one file per curve and calendar year. The current year is asked for on
  // every run, the year before too in January, and each earlier year from the curve's first once, newest first, until every
  // one is saved; a saved earlier year is kept as it is. An answer whose rows are the saved copy's keeps the saved file as it
  // is, with the SHA-256 of the answer its rows were taken from; other rows are held to the saved copy by save() (no fewer
  // than half, and no day of a maturity lost). A year Treasury has no file for (HTTP 404), with none saved, is not published
  // yet: that is said, and it is asked for again in the next run. When Treasury does not answer, no further year is asked for
  // in this run. One request at a time.
  {
    const LABELS = { date: 'The business day, as Treasury dates its row (MM/DD/YYYY), written YYYY-MM-DD', tenor: 'The maturity, as Treasury heads its column', text: 'The yield in percent, as published ("" where Treasury printed none)' };
    let silent = false;
    for (const src of YIELD_SOURCES) {
      const ask = yieldYears(src, now, (y) => intact.has(rawFile(src, y)));
      for (const f of previous.files.filter((f) => f.source === src && intact.has(f.path) && !ask.includes(f.record_date)).sort(byKey)) keep(f);
      for (const year of ask) {
        const path = rawFile(src, year), good = usable(path);
        if (silent) {
          if (good) files.push(good);
          problem(src, year, 'not asked for, because Treasury had not answered earlier in this run', Boolean(good));
          continue;
        }
        try {
          const got = await fetchYields(src, year, { saved: Boolean(good) });
          if (got.notPublished || (!got.rows.length && !good)) {
            unpublished.push({ source: src, record_date: year });
            log(`  Treasury publishes no day of ${SOURCES[src].title} for ${year} yet; nothing is saved for it`);
          } else if (good && JSON.stringify((await readSaved(path)).rows) === JSON.stringify(got.rows)) {
            files.push({ ...good, checked_at: now });
            downloaded++;
          } else {
            await save(src, year, got.request.url, { rows: got.rows, labels: LABELS, request: got.request });
          }
        } catch (err) {
          if (good) files.push(good);
          problem(src, year, reason(err), Boolean(good));
          // A 404 for a saved year is an answer, of a kind: Treasury is there, so the other years are still asked for.
          if (unanswered(reason(err)) && !err.final) {
            silent = true;
            log('  Treasury did not answer, so no further year of its yield curves is asked for in this run');
          }
        }
      }
    }
  }

  // BEA's monthly chart series (bea_series_monthly): NipaDataM.txt, asked for only if it has changed since the newest saved release
  // (If-Modified-Since, with the Last-Modified date noted on that release's manifest entry), and in full while none is saved intact.
  // A changed file is read as it arrives and only the series kept are kept; a new release is saved as a new file only when its rows
  // differ from the newest saved one, and is held to it (no fewer than half its rows, no month or series lost). Earlier releases are
  // kept and never asked for again: BEA serves only its newest file. A series BEA's file has never had is left out and said. Not asked
  // for at all in a run in which BEA did not answer for its quarterly file (above): the newest saved release is kept and reported.
  {
    const src = 'bea_series_monthly';
    const list = previous.files.filter((f) => f.source === src).sort(byKey);
    const newestSaved = list.at(-1);
    for (const f of list.slice(0, -1)) {
      if (intact.has(f.path)) keep(f);
      else problem(src, f.record_date, 'an earlier release that BEA no longer serves: the saved copy is missing or damaged and cannot be downloaded again, so it is left out', false);
    }
    const good = newestSaved ? usable(newestSaved.path) : undefined;
    const labels = { series: `BEA series code (series_units in src/sources.mjs gives the unit of each): ${BEA_MONTHLY.join(', ')}`, period: 'Month, as BEA writes it (2026M10)', value: `As published, in the unit of its series, seasonally adjusted (DPCERG, DPCCRG: index, ${BEA_REFERENCE_YEAR}=100; A072RC: percent of disposable personal income; A229RX: chained ${BEA_REFERENCE_YEAR} dollars a person at an annual rate)` };
    if (beaSilent) {
      if (good) files.push(good);
      problem(src, newestSaved?.record_date ?? null, 'not asked for, because BEA had not answered earlier in this run', Boolean(good));
    } else try {
      const got = await fetchBeaMonthly(good?.http_last_modified ?? null);
      if (got.notModified) {
        if (!good) throw new Error('BEA answered that its monthly file has not changed, but no release of it is saved here');
        files.push({ ...good, checked_at: now });
        downloaded++;
      } else {
        const { rows, missing } = beaMonthlyOf(got);
        const savedRows = good ? (await readSaved(good.path)).rows : null;
        const had = [...new Set((savedRows ?? []).map((r) => r.series))];
        const lacking = had.filter((c) => missing.includes(c));
        if (lacking.length) throw new Error(`BEA's monthly file of ${got.release} has no line of ${lacking.join(', ')}, which the newest saved release, ${good.path}, has. A release that lacks a series kept here is taken for a cut-off or changed file, so it is not saved as a new file. ${KEEP_SAVED}`);
        const never = missing.filter((c) => !had.includes(c));
        if (never.length) {
          unpublished.push({ source: src, record_date: got.release, series: never });
          log(`  BEA's monthly file has no line of ${never.join(', ')}; nothing of ${never.length === 1 ? 'it' : 'them'} is saved, and the Charts tab leaves ${never.length === 1 ? 'its line' : 'their lines'} out`);
        }
        if (!rows.length) {
          // Nothing to save. (Only while none is saved: a saved series lacking is refused above.)
        } else if (good && got.release < good.record_date) {
          throw new Error(`BEA's monthly file is dated ${got.release}, before the newest release saved here (${good.record_date}), so it is not taken for a new release`);
        } else if (good && JSON.stringify(savedRows) === JSON.stringify(rows)) {
          files.push({ ...good, checked_at: now, http_last_modified: got.last_modified });
          downloaded++;
        } else {
          if (good && got.release !== good.record_date) heldTo(src, good, savedRows, rows);
          await save(src, got.release, BEA_MONTHLY_URL, { rows, labels, request: got.request }, { more: { http_last_modified: got.last_modified } });
          if (good && got.release !== good.record_date) keep(good);
        }
      }
    } catch (err) {
      if (good) files.push(good);
      problem(src, newestSaved?.record_date ?? null, reason(err), Boolean(good));
    }
  }

  // The Federal Reserve Board's series (fed-ddp.mjs; FED_DDP in sources.mjs): each release's zip, from its statistical release page,
  // asked for only if it has changed since the saved files' (If-Modified-Since, with the Last-Modified date noted on their manifest
  // entries), and in full when the release is not saved intact and laid out as fedFiles lays it out (a daily series in a file per
  // calendar year). An answer is held to everything saved of the release as one: no fewer than half its rows, no series and no day
  // of a series lost. Then each file of it whose rows are the saved copy's is kept as it is, byte for byte, and the others are
  // written. A pinned series the Board's file has never had is left out and said, as BEA's; one the saved files have is refused.
  // HTTP 404 for a release is no answer, asked once; when the Board does not answer otherwise, no further release is asked for in
  // this run. One request at a time.
  const regrouped = [];
  {
    const src = 'fed_ddp';
    const LABELS = { series: 'The Board\'s series name (its dataset, unit, multiplier and description are pinned in FED_DDP in src/sources.mjs, and in this file\'s request)', date: 'TIME_PERIOD, as the Board writes it: the day, the Wednesday, or the last day of the month or quarter', text: 'OBS_VALUE as published, in the unit and multiplier of its series; or the Board\'s status where it published no value: ND (no data), NA (not available), NC (not calculated)' };
    let silent = false;
    for (const release of FED_RELEASES) {
      const mine = previous.files.filter((f) => f.source === src && releaseOfKey(f.record_date) === release).sort(byKey);
      const goods = mine.map((f) => usable(f.path)).filter(Boolean);
      // How the saved files are named in a reason: the one file, or the first and last of them.
      const savedAs = goods.length === 1 ? goods[0].path : goods.length ? `${goods.length} files, ${goods[0].path} to ${goods.at(-1).path}` : rawFile(src, release);
      if (silent) {
        files.push(...goods);
        problem(src, release, 'not asked for, because the Federal Reserve Board had not answered earlier in this run', goods.length > 0);
        continue;
      }
      // Laid out as now: a release with a daily series has its years' files, not only its own file (as it was saved before).
      const laidOut = !FED_DDP[release].series.some(isDaily) || mine.some((f) => f.record_date !== release);
      const dates = mine.map((f) => f.http_last_modified);
      const since = mine.length && goods.length === mine.length && laidOut && dates.every(Boolean) ? [...dates].sort((a, b) => Date.parse(a) - Date.parse(b))[0] : null;
      try {
        const got = await fetchFed(release, since);
        if (got.notModified) {
          for (const g of goods) files.push({ ...g, checked_at: now });
          downloaded += goods.length;
          continue;
        }
        const { rows, missing, columns } = fedRows(release, got.found);
        const savedRows = (await Promise.all(goods.map((g) => readSaved(g.path)))).flatMap((f) => f.rows);
        const had = [...new Set(savedRows.map((r) => r.series))];
        const lost = had.filter((s) => missing.includes(s));
        if (lost.length) throw new Error(`The Board's ${FED_DDP[release].title} data file has no series ${lost.join(', ')}, which the saved copy, ${savedAs}, has. An answer that has lost a series is taken for a cut-off or changed file, so the saved copy is kept. If the Board has really withdrawn it, OpenGov has to be changed to accept that (FED_DDP in src/sources.mjs)`);
        const never = missing.filter((s) => !had.includes(s));
        if (never.length) {
          unpublished.push({ source: src, record_date: release, series: never });
          log(`  The Board's ${FED_DDP[release].title} data file has no series ${never.join(', ')}; nothing of ${never.length === 1 ? 'it' : 'them'} is saved, and the Charts tab leaves ${never.length === 1 ? 'its line' : 'their lines'} out`);
        }
        if (!rows.length) {
          // Nothing to save. (Only while none is saved: a saved series lacking is refused above.)
          continue;
        }
        if (savedRows.length && rows.length * 2 < savedRows.length) throw new Error(`The answer has ${rows.length} rows and the saved copy, ${savedAs}, has ${savedRows.length}. Fewer than half is taken for a cut-off answer, so the saved copy is kept. Delete it to accept the shorter one.`);
        const lostDays = savedRows.length ? lostEntries(savedRows, rows, ENTRY[src]) : [];
        if (lostDays.length) throw new Error(`The answer has ${rows.length} rows and lacks ${lostDays.length} ${lostDays.length === 1 ? 'entry' : 'entries'} that the saved copy, ${savedAs}, has (${some(lostDays)}). An answer that has lost an entry is taken for a cut-off answer, so the saved copy is kept. Delete it to accept the answer.`);
        const parts = fedFiles(release, rows);
        for (const [key, list] of parts) {
          const path = rawFile(src, key), good = usable(path);
          if (good && JSON.stringify((await readSaved(path)).rows) === JSON.stringify(list)) {
            files.push({ ...good, checked_at: now, http_last_modified: got.last_modified });
            downloaded++;
          } else {
            const request = { ...got.request, prepared: got.found.prepared, series: columns.filter((c) => list.some((r) => r.series === c.series)) };
            await save(src, key, got.request.url, { rows: list, labels: LABELS, request }, { layout: 'rows', held: true, more: { http_last_modified: got.last_modified } });
          }
        }
        // A saved file of the release that no file above takes the place of: the release's own file as it was saved before its daily
        // series were saved by year. Every row of it is in those files (no entry was lost), so it is taken off once they are written.
        for (const f of mine.filter((x) => !parts.has(x.record_date))) regrouped.push({ path: f.path, into: [...parts.keys()].map((k) => rawFile(src, k)) });
      } catch (err) {
        files.push(...goods);
        problem(src, release, reason(err), goods.length > 0);
        if (unanswered(reason(err)) && !err.final) {
          silent = true;
          log('  The Federal Reserve Board did not answer, so no further release is asked for in this run');
        }
      }
    }
  }

  // Treasury's cash (dts.mjs): Table I of the Daily Treasury Statement, one file per calendar year, as Treasury's API returns it. The
  // current year is asked for on every run, the year before too in January, and each earlier year from 2005 once, newest first,
  // until every one is saved; a saved earlier year is kept as it is. An answer is read for each day's closing balance before it is
  // taken (dtsClosing: a line name Treasury has not used before is refused), then held to the saved copy by save(). A year with no
  // day yet, and none saved, is not published: that is said, and it is asked for again in the next run. When Treasury does not
  // answer, no further year is asked for in this run.
  {
    const src = 'dts_cash';
    const ask = dtsYears(now, (y) => intact.has(rawFile(src, y)));
    for (const f of previous.files.filter((f) => f.source === src && intact.has(f.path) && !ask.includes(f.record_date)).sort(byKey)) keep(f);
    const order = (a, b) => byText(a.record_date, b.record_date) || Number(a.src_line_nbr) - Number(b.src_line_nbr) || byText(a.account_type, b.account_type);
    let silent = false;
    for (const year of ask) {
      const good = usable(rawFile(src, year));
      if (silent) {
        if (good) files.push(good);
        problem(src, year, 'not asked for, because Treasury had not answered earlier in this run', Boolean(good));
        continue;
      }
      try {
        const url = dtsUrl(year);
        const got = await fetchAll(url);
        got.rows.sort(order);
        if (!got.rows.length && !good) {
          unpublished.push({ source: src, record_date: year });
          log(`  Treasury publishes no day of ${SOURCES[src].title} for ${year} yet; nothing is saved for it`);
          continue;
        }
        dtsClosing(got.rows, year);
        await save(src, year, url, got, { layout: 'rows' });
      } catch (err) {
        if (good) files.push(good);
        problem(src, year, reason(err), Boolean(good));
        if (unanswered(reason(err))) {
          silent = true;
          log('  Treasury did not answer, so no further year of the Daily Treasury Statement is asked for in this run');
        }
      }
    }
  }

  // The Census Bureau's economic indicators (census-indicators.mjs; CENSUS_INDICATORS in sources.mjs): each release's data set, asked for
  // whole on every run, one at a time (the Bureau's server dates a file by when its cache last fetched it, so a date to ask with would
  // mean nothing, and the data sets are small). An answer whose rows are the saved copy's keeps the saved file as it is; other rows are
  // held to it by save() (no fewer than half, and no month or quarter of a series lost). A pinned series the data set has never had is
  // left out and said; one the saved file has is refused. HTTP 404 for a release is no answer, asked once; when the Bureau does not
  // answer otherwise, no further release is asked for in this run.
  {
    const src = 'census_indicators';
    const LABELS = { series: 'The series: its category, data type, place and seasonal adjustment (SA or NSA), as the data set codes them (each pinned in CENSUS_INDICATORS in src/sources.mjs, and given in this file\'s request with the data set\'s own labels and unit)', period: 'The period as the data set names it (Oct-2026, Q3-2026)', text: 'The value as published, in the unit of its data type; NA where the Census Bureau published none' };
    let silent = false;
    for (const program of CENSUS_PROGRAMS) {
      const path = rawFile(src, program), good = usable(path);
      if (silent) {
        if (good) files.push(good);
        problem(src, program, 'not asked for, because the Census Bureau had not answered earlier in this run', Boolean(good));
        continue;
      }
      try {
        const got = await fetchIndicators(program);
        const savedRows = good ? (await readSaved(path)).rows : null;
        const had = [...new Set((savedRows ?? []).map((r) => r.series))];
        const lost = had.filter((s) => got.missing.includes(s));
        if (lost.length) throw new Error(`The Census Bureau's ${CENSUS_INDICATORS[program].title} data set has no series ${lost.join(', ')}, which the saved copy, ${path}, has. An answer that has lost a series is taken for a cut-off or changed file, so the saved copy is kept. If the Bureau has really withdrawn it, OpenGov has to be changed to accept that (CENSUS_INDICATORS in src/sources.mjs)`);
        const never = got.missing.filter((s) => !had.includes(s));
        if (never.length) {
          unpublished.push({ source: src, record_date: program, series: never });
          log(`  The Census Bureau's ${CENSUS_INDICATORS[program].title} data set has no series ${never.join(', ')}; nothing of ${never.length === 1 ? 'it' : 'them'} is saved, and the Charts tab leaves ${never.length === 1 ? 'its line' : 'their lines'} out`);
        }
        if (!got.rows.length) {
          // Nothing to save. (Only while none is saved: a saved series lacking is refused above.)
        } else if (good && JSON.stringify(savedRows) === JSON.stringify(got.rows)) {
          files.push({ ...good, checked_at: now });
          downloaded++;
        } else {
          await save(src, program, got.request.url, { rows: got.rows, labels: LABELS, request: got.request }, { layout: 'rows' });
        }
      } catch (err) {
        if (good) files.push(good);
        problem(src, program, reason(err), Boolean(good));
        if (unanswered(reason(err)) && !err.final) {
          silent = true;
          log('  The Census Bureau did not answer, so no further release of its economic indicators is asked for in this run');
        }
      }
    }
  }

  // Two files saved whole, each read on every run: the Census Bureau's Table H-5 of household income (census-income.mjs), a small
  // workbook, and FHFA's master file of house price indexes (fhfa.mjs), about 17 MB, read as it arrives, of which only the national
  // purchase-only index is kept. Neither has a date to ask whether it has changed by. An answer whose rows are the saved copy's keeps
  // the saved file as it is; other rows are held to it by save() (no fewer than half, and no year or month lost). A table or file
  // without what is kept, with none saved, is left out and said; with one saved, it is refused.
  for (const [src, get, labels, what] of [
    ['census_income', fetchIncome, { row: 'Row of the published worksheet', label: 'The year as the table writes it, with its footnote marks', year: 'The calendar year the income is for', estimate: '1 for the first row of a year in the table; 2 for the second, where the Census Bureau gives a year twice, estimated two ways (its footnotes say how)', median: 'Median household income in current dollars, as published', median_real: 'Median household income in dollars of the year the request names (base_year), as published' }, `the "${INCOME_TABLE.block}" block`],
    ['fhfa_hpi', fetchFhfa, { yr: 'Year', period: 'Month, 1 to 12', index_nsa: 'Index, not seasonally adjusted, January 1991 = 100, as published (blank where FHFA printed none)', index_sa: 'Index, seasonally adjusted, January 1991 = 100, as published (blank where FHFA printed none)' }, `the ${Object.values(FHFA_HPI.pick).slice(0, 3).join(' ')} index of the ${FHFA_HPI.pick.place_name}`],
  ]) {
    const path = rawFile(src), good = usable(path);
    try {
      const got = await get();
      const savedRows = good ? (await readSaved(path)).rows : null;
      if (got.missing && good) throw new Error(`${SOURCES[src].title} has no rows of ${what}, which the saved copy, ${path}, has. An answer that has lost what is kept is taken for a cut-off or changed file, so the saved copy is kept`);
      if (got.missing) {
        unpublished.push({ source: src, record_date: null, series: [what] });
        log(`  ${SOURCES[src].title} has no rows of ${what}; nothing of it is saved, and the Charts tab leaves its line out`);
      } else if (good && JSON.stringify(savedRows) === JSON.stringify(got.rows)) {
        files.push({ ...good, checked_at: now });
        downloaded++;
      } else {
        await save(src, null, got.request.url, { rows: got.rows, labels, request: got.request }, { layout: 'rows' });
      }
    } catch (err) {
      if (good) files.push(good);
      problem(src, null, reason(err), Boolean(good));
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

  // ---- Who held office (terms.mjs): the reference pages ----
  // The House Historian's two pages and the Senate's two are asked for weekly: when the saved copy was last set against its page
  // more than DUE_DAYS before, or before a 3 January or an inauguration day that has come since (weeklyDue: a new Congress, session
  // or president shows on the pages within days of it). Not in a run that downloads a year of USAspending detail (the longest days): they wait for the next
  // run. NARA's page of each election and GPO's directory of 2000 are asked for only while they are not saved. Each request is given
  // up on after 20 seconds and tried twice (askPage), and a host that does not answer is not asked again in the run, so a run spends
  // at most about 80 seconds on them (two hosts, two tries, 20 seconds). A page is read into its rows (readPage), and the rows are
  // what is saved, never the HTML, with the SHA-256 and Last-Modified date of the page they were read from. Rows the same as the
  // saved copy's keep the saved file as it is. Other rows are held to the saved copy (no fewer than half, and no entry lost) and
  // then, with every other page, as saved or as answered, made into who held office and checked (termsOf, termsChecks): a check that
  // fails refuses every page that changed in this run, and the saved copies stand. None of this ever fails a run: a page refused or
  // not answered is reported, and the saved rows stand (summary.mjs).
  const reference = { asked: 0, seconds: 0, waiting: [], new_rows: [] };
  {
    const started = Date.now();
    const day = now.slice(0, 10);
    const silentHosts = new Set();
    const candidate = { files: {}, nara: {}, read: {} };
    const take = (src, key, file, read) => {
      if (src === NARA) candidate.nara[key] = file;
      else candidate.files[src] = file;
      if (WEEKLY.includes(src)) candidate.read[src] = read;
    };
    const keepSaved = async (good) => {
      keep(good);
      take(good.source, good.record_date, await readSaved(good.path), good.downloaded_at.slice(0, 10));
    };
    const answers = []; // pages whose rows differ from the saved copy: saved, or refused, once every page has been asked
    const ask = async (src, key, url) => {
      const path = rawFile(src, key), good = usable(path), host = new URL(url).host;
      const saved = good ? await readSaved(path) : null;
      if (saved) take(src, key, saved, good.downloaded_at.slice(0, 10));
      if (silentHosts.has(host)) {
        if (good) files.push(good);
        problem(src, key, `not asked for, because ${host} had not answered earlier in this run`, Boolean(good));
        return;
      }
      reference.asked++;
      try {
        const got = await askPage(url);
        let rows;
        try {
          rows = readPage(src, got.body, key);
        } catch (err) {
          throw new Error(`${url}: ${err.message}. The page is not read as it was, so its rows are not saved`);
        }
        if (saved && rows.length * 2 < saved.rows.length) throw new Error(`${url}: the page has ${rows.length} rows and the saved copy, ${path}, has ${saved.rows.length}. Fewer than half is taken for a cut-off or changed page, so the saved copy is kept`);
        const lost = saved ? lostEntries(saved.rows, rows, ENTRY[src]) : [];
        if (lost.length) throw new Error(`${url}: the page lacks ${lost.length} ${lost.length === 1 ? 'row' : 'rows'} that the saved copy, ${path}, has (${some(lost)}). A page that has lost a row is taken for a cut-off or changed page, so the saved copy is kept`);
        if (saved && JSON.stringify(saved.rows) === JSON.stringify(rows)) {
          files.push({ ...good, checked_at: now });
          downloaded++;
          return;
        }
        const file = { url, retrieved: now, sha256: got.sha256, http_last_modified: got.last_modified, rows };
        answers.push({ src, key, url, file, good, saved });
        take(src, key, file, day);
      } catch (err) {
        if (good) files.push(good);
        // An election NARA has no page of yet (HTTP 404), with none saved: not published, and asked for again in the next run.
        if (err.final && src === NARA && !good) {
          unpublished.push({ source: src, record_date: key });
          log(`  NARA has no page of the ${key} election yet; nothing is saved for it`);
          return;
        }
        problem(src, key, reason(err), Boolean(good));
        if (unanswered(reason(err)) && !err.final) {
          silentHosts.add(host);
          log(`  ${host} did not answer, so it is not asked again in this run`);
        }
      }
    };
    // Due weekly, and on the first run after a 3 January or an inauguration day since the saved copy was checked (weeklyDue, terms.mjs).
    const dueAt = (good) => !good || pageDue(good.checked_at, now);
    const weeklyDue = WEEKLY.filter((src) => dueAt(usable(rawFile(src))));
    const waits = weeklyDue.length > 0 && detailDownloads > 0;
    if (waits) {
      reference.waiting = weeklyDue;
      log(`  ${weeklyDue.length} weekly page(s) of who held office are due, but this run downloads a year of USAspending detail, so they wait for the next run`);
    }
    for (const src of WEEKLY) {
      const good = usable(rawFile(src));
      if (weeklyDue.includes(src) && !waits) await ask(src, null, SOURCES[src].url);
      else if (good) await keepSaved(good);
    }
    const elections = naraYears(now);
    for (const f of previous.files.filter((f) => f.source === NARA && !elections.includes(f.record_date) && intact.has(f.path))) await keepSaved(f);
    for (const year of elections) {
      const good = usable(rawFile(NARA, year));
      if (good) await keepSaved(good);
      else await ask(NARA, year, naraUrl(year));
    }
    const cdir = usable(rawFile(CDIR));
    if (cdir) await keepSaved(cdir);
    else await ask(CDIR, null, SOURCES[CDIR].url);

    // The pages that changed are saved only if who held office, made with them, passes its checks.
    if (answers.length) {
      let failed = null;
      try {
        const built = termsOf({ files: candidate.files, nara: candidate.nara, read: candidate.read, day, paths: rawFile });
        const fail = termsChecks({ built, cdir: candidate.files[CDIR]?.rows ?? null }).find((c) => c.status === 'fail');
        if (fail) failed = `${fail.name.charAt(0).toLowerCase()}${fail.name.slice(1)} no longer holds: ${fail.detail}`;
      } catch (err) {
        failed = `who held office could not be made from them: ${err.message}`;
      }
      for (const a of answers) {
        if (failed) {
          if (a.good) files.push(a.good);
          problem(a.src, a.key, `${a.url}: the page was read, but with the rows of this run ${failed.replace(/\.$/, '')}. It is taken for a misread or changed page, so its rows are not saved`, Boolean(a.good));
          continue;
        }
        const { url, retrieved, sha256, http_last_modified, rows } = a.file;
        await save(a.src, a.key, a.url, { rows }, { head: { url, retrieved, sha256, http_last_modified }, layout: 'rows' });
        if (a.saved) for (const r of newRows(a.saved.rows, rows)) reference.new_rows.push({ source: a.src, record_date: a.key, text: r.text });
      }
    }
    reference.seconds = Math.round((Date.now() - started) / 100) / 10;
    log(`  Who held office: ${reference.asked} page(s) asked for, in ${reference.seconds} s`);
  }

  // ---- Federal money bills (billstatus.mjs): GovInfo's Bill Status of the Congress ----
  // Every run reads the eight listings, one per kind of measure, and asks only for the files that changed (readType): a kind with no
  // saved copy, or with more than ZIP_FROM changed files, from its zip. Each listing or file is given up on after 20 seconds and tried
  // twice, and once GovInfo does not answer, no further kind is asked for in the run. A zip is given 2 minutes and asked for once; one
  // not answered keeps its kind's saved copy, and no further zip is asked for in the run, but the other kinds' listings and changed
  // files are. A kind is saved only when every file its listing names has been read; a listing that names exactly the saved files,
  // unchanged, keeps the saved file byte for byte. A listing that has lost a bill the saved copy has is refused, and the saved copy
  // stands (refused again in the next run, it fails the run, as for any source: the lost-entry rule). A listing or file laid out
  // another way is refused too, and its kind's saved copy stands; it is reported on every run and never fails one (refused_as
  // 'layout'). A kind GovInfo did not answer for keeps its saved copy and is asked again the next run.
  const bills = { asked: 0, bytes: 0, seconds: 0, read: 0, zips: [], kinds: [] };
  {
    const started = Date.now();
    const ask = async (url, how) => {
      bills.asked++;
      const body = await askGovInfo(url, how);
      bills.bytes += body.length;
      return body;
    };
    const heldTo = (savedFiles, listed) => lostEntries(savedFiles, listed, ENTRY.govinfo_billstatus);
    let silent = null, zips = null;
    for (const type of BILL_KINDS) {
      const key = billKey(type), path = rawFile('govinfo_billstatus', key), good = usable(path);
      if (silent) {
        if (good) files.push(good);
        problem('govinfo_billstatus', key, `not asked for, because ${silent} had not answered earlier in this run`, Boolean(good));
        continue;
      }
      const began = Date.now(), seconds = () => Math.round((Date.now() - began) / 100) / 10;
      try {
        const saved = good ? await readSaved(path) : null;
        const got = await readType(type, saved, { ask, heldTo, log, zips });
        if (got.same) {
          files.push({ ...good, checked_at: now });
          downloaded++;
          bills.kinds.push({ type, listed: saved.files.length, read: 0, selected: saved.files.filter((f) => f.selected).length, zip: false, seconds: seconds() });
          continue;
        }
        bills.read += got.read;
        if (got.zip) bills.zips.push(type);
        bills.kinds.push({ type, listed: got.files.length, read: got.read, selected: got.files.filter((f) => f.selected).length, zip: got.zip, seconds: seconds() });
        log(`  Bills, ${type}: ${got.files.length} listed, ${got.read} read${got.zip ? ' (from the zip)' : ''}, in ${seconds()} s`);
        await save('govinfo_billstatus', key, listingUrl(type), { rows: got.files }, { head: { listing_url: listingUrl(type), retrieved: now }, layout: 'rows', held: true, as: 'files' });
      } catch (err) {
        if (good) files.push(good);
        problem('govinfo_billstatus', key, reason(err), Boolean(good), err instanceof BillsRefused && !err.lost ? { refused_as: 'layout' } : {});
        if (err.zip && !err.final) {
          zips = `${zipName(type)} was not answered earlier in this run`;
          log(`  GovInfo did not answer for ${zipName(type)}, so no further zip is asked for in this run`);
        } else if (unanswered(reason(err)) && !err.final && !reason(err).startsWith('not asked for')) {
          silent = new URL(listingUrl(type)).host;
          log(`  ${silent} did not answer, so no further kind of bill is asked for in this run`);
        }
      }
    }
    bills.seconds = Math.round((Date.now() - started) / 100) / 10;
    log(`  Bills: ${bills.asked} request(s) to GovInfo, ${(bills.bytes / 1e6).toFixed(1)} MB, ${bills.read} file(s) read${bills.zips.length ? ` (from the zips of ${bills.zips.join(', ')})` : ''}, in ${bills.seconds} s`);
  }

  // Only each September statement and the newest month are kept. Last month's statement is given up for a
  // later month of the same fiscal year (see `replacedBy`), table by table: a table whose later month is not
  // saved, because that one request failed, stays listed until it is. Nothing else is ever dropped or removed, but a Federal Reserve
  // Board release's own file whose rows are now in its files by year (`regrouped`, above).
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
  for (const f of regrouped) {
    await rm(join(root, f.path), { force: true });
    log(`  removed  ${f.path} (its rows are now saved by calendar year: ${f.into[0]} to ${f.into.at(-1)})`);
  }

  log(`${files.length} files in the manifest: ${downloaded} downloaded (${changed.filter((c) => c.kind === 'new').length} new, ${changed.filter((c) => c.kind === 'revised').length} revised), ${compared.filter((c) => c.same).length} compared with the source and unchanged, ${notDue.length} not due${problems.length ? `, ${problems.length} could not be refreshed` : ''}`);
  return { manifest, changed, problems, notDue, compared, retried, unpublished, downloaded, kept, newer, cpi_changed: cpiChanged, reference, bills };
}
