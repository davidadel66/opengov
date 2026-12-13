// The real downloader, run against a canned network, in a temporary copy of data/raw/ (see fetch-harness.mjs).
//
// What is tested here is what the downloader does when a source answers badly: short, empty, not at
// all, or with a file on disk that is no longer the one it saved. And that a run in which no source has
// changed changes nothing but the time each file was last checked.
// How saved years of USAspending detail are kept up to date is in fetch-detail.test.mjs.
// The canned answers are the project's own saved downloads, so a good answer is what was saved before.
// Nothing here touches the network or the project's own data/raw/.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fetchExplorer, checkExplorer, RETRY } from '../src/explorer.mjs';
import { fetchStateDetail, checkStateDetail } from '../src/state-detail.mjs';
import { compute } from '../src/build.mjs';
import { API, downloadedAt, STATES, SOURCES } from '../src/sources.mjs';
import {
  SAVED, read, saved, AS_SAVED, fiscalYearOf, NEWEST_FY, MANIFEST, asListed,
  NOW, DAY, later, listed, MONTHS, NEWEST, SEPTEMBERS, STATE_FILES,
  WEEKLY, EXPLORER_YEARS, listKey, UNAVAILABLE, CENSUS, YEAR_ENDS, onWeekend, has,
  realSetTimeout, realFetch, json, down, explorerAnswer, detailAnswer, network, roots,
  copyOfSaved, shaOf, rawOf, exportOf, run, fresh, manifestOf, fileOf,
  entryOf, editManifest, explorerAsked, detailAsked, FRESH, summaryOf, passing, SAVED_CHECKS,
  buildAccepts, OLDER, RECENT, inTurn, PURPOSES, WHOLE, newestOf, UNSAVED, HELD, ROUTINE, routine, problemsOf, KEPT, keptAt,
} from './fetch-harness.mjs';
import { TABLE_1_CHECKS, tableOneDone, excusedBy } from './database.mjs';
// (The two tables saved whole, the average interest rates and Table OFS-2, are tested in fetch-whole.test.mjs.)

test('every source is its publisher’s own: no source points at fred.stlouisfed.org, no file under data/raw comes from FRED, and the export names no FRED source', () => {
  // By host, so that a link to ALFRED (alfred.stlouisfed.org, BEA's earlier GDP releases, for readers) is not taken for one.
  const onFred = (url) => { try { return new URL(url).hostname === 'fred.stlouisfed.org'; } catch { return false; } };
  assert.equal(onFred('https://fred.stlouisfed.org/graph/fredgraph.csv?id=CPIAUCNS'), true);
  assert.equal(onFred('https://alfred.stlouisfed.org/graph/alfredgraph.csv?id=GDP'), false);
  // Every address a source gives: where it is downloaded from, its page, and Treasury's API endpoint.
  const urls = Object.entries(SOURCES).flatMap(([id, s]) => [s.url, s.dataset_page, s.endpoint && `${API}${s.endpoint}`].filter(Boolean).map((url) => [id, url]));
  assert.ok(urls.length >= Object.keys(SOURCES).length);
  assert.deepEqual(urls.filter(([, url]) => onFred(url)), []);
  assert.deepEqual(Object.entries(SOURCES).filter(([id, s]) => /^fred_/.test(id) || /FRED|St\. Louis/.test(s.publisher)).map(([id]) => id), []);
  // No saved file comes from FRED: none the manifest lists, by its source or its address, and none on disk.
  assert.deepEqual(AS_SAVED.files.filter((f) => /^fred_/.test(f.source) || onFred(f.url)).map((f) => f.path), []);
  assert.deepEqual(readdirSync(SAVED, { recursive: true }).filter((p) => /(^|\/)fred_/.test(p)), []);
  // The export lists no FRED source, and its price index is read from BLS, not from a copy of it.
  const exported = (p) => (existsSync(join(SAVED, '../export', p)) ? JSON.parse(readFileSync(join(SAVED, '../export', p), 'utf8')) : null);
  const index = exported('index.json');
  if (index) assert.deepEqual(Object.entries(index.sources).filter(([id, s]) => /^fred_/.test(id) || onFred(s.url) || onFred(s.dataset_page)).map(([id]) => id), []);
  const perspective = index?.files.perspective ? exported(index.files.perspective) : null;
  if (perspective) assert.deepEqual([perspective.sources.cpi.source, perspective.sources.cpi.republished_by, onFred(perspective.sources.cpi.url)], ['bls_cpi', null, false]);
});

test('a run in which every source answers as before changes nothing, and reports what it left alone', async () => {
  const root = await copyOfSaved();
  const net = { states: 'whole' };
  const r = await run(root, net);
  assert.equal(r.manifest.files.length, MANIFEST.files.length);
  // Nothing is rewritten.
  assert.deepEqual(r.changed, []);
  // The Census Bureau was down: its files are reported, and kept, each still with the time it was last downloaded.
  // (So is any table of the newest month the last real run could not download: Treasury answers 503 for it here too.)
  assert.deepEqual(problemsOf(r), ROUTINE);
  assert.deepEqual(r.manifest.files.filter((f) => f.source === 'census_state_finances'), CENSUS.map(asListed));
  assert.ok(CENSUS.length >= 2);
  // No saved year of USAspending detail is a week old yet: none was downloaded or compared, and none was asked about.
  assert.deepEqual(r.notDue.map((x) => x.path).sort(), WEEKLY.map((f) => f.path).sort());
  assert.ok(WEEKLY.length >= 23);
  assert.deepEqual(r.compared, []);
  assert.deepEqual(net.asked.detail, []);
  assert.ok(net.asked.explorer.every((b) => b.type === 'recipient' || !has(`usaspending_explorer/${b.filters.fy}.json`)), 'only missing recipient lists, and years not saved yet, were asked for');
  // A year with a statement but no Spending Explorer detail yet is a fact about the source, not a failure.
  const awaited = [...new Set(MONTHS.map(fiscalYearOf))].filter((fy) => fy >= 2017 && !has(`usaspending_explorer/${fy}.json`)).map((fy) => ({ source: 'usaspending_explorer', record_date: String(fy) }));
  // (And the earlier decades of BLS that the canned BLS has no month of, if any are not saved: see fetch-series.test.mjs.)
  assert.deepEqual(r.unpublished.filter((u) => u.source === 'usaspending_explorer'), awaited);
  // Nor was any file saved one per release, vintage or decade but the newest, or a pinned file: each is kept as it is.
  assert.deepEqual(r.kept.map((k) => k.path).sort(), KEPT.map((f) => f.path).sort());
  for (const f of KEPT) assert.deepEqual(entryOf(r.manifest, f.path), asListed(f), f.path);
  assert.equal(r.downloaded, MANIFEST.files.length - WEEKLY.length - CENSUS.length - HELD.length - KEPT.length);
  // Every file on disk is the file the new manifest records, so the build accepts it.
  for (const f of r.manifest.files) assert.equal(shaOf(root, f.path), f.sha256, f.path);
  assert.equal(await buildAccepts(root), MANIFEST.files.length);
});

test('a run in which no source has changed leaves data/raw and data/export exactly as they were, and moves only the time each file was last checked', async () => {
  const root = await copyOfSaved();
  // A first run, in which nothing has changed either, so that there are two such runs in a row to compare.
  const first = await run(root, { states: 'whole' });
  assert.deepEqual(first.changed, []);
  const raw = rawOf(root), before = await exportOf(root);
  assert.ok(Object.keys(before.files).length >= 60 && Object.keys(raw).length === MANIFEST.files.length);

  // The next day every source answers with what it answered before.
  const day2 = later(1, NOW);
  const r = await run(root, { states: 'whole' }, day2);
  assert.deepEqual(r.changed, []);
  assert.deepEqual(rawOf(root), raw);
  // (What the run on day 2 does not ask for: a year of the yield curves or the Daily Treasury Statement asked for in January is not
  // asked for on the first of February.)
  const notAsked = new Set([...WEEKLY, ...CENSUS, ...HELD, ...keptAt(day2)].map((f) => f.path));
  for (const f of r.manifest.files) {
    const was = entryOf(first.manifest, f.path);
    // When the figures were downloaded does not move: the download returned the figures that were there.
    assert.equal(f.downloaded_at, was.downloaded_at, f.path);
    assert.equal(f.changed_at, was.changed_at, f.path);
    // When the file was last set against its source does, for every file that was asked for.
    assert.equal(f.checked_at, notAsked.has(f.path) ? was.checked_at : day2, f.path);
    // And the figures are as old as the saved manifest says they are. That is its `downloaded_at`, not when
    // the file last changed: a file that has since had a missing recipient list put into it changed later
    // than its figures were downloaded, and stays that way. The figures are never newer than the file.
    assert.equal(f.downloaded_at, downloadedAt(AS_SAVED, entryOf(AS_SAVED, f.path)), f.path);
    assert.equal(f.changed_at, entryOf(AS_SAVED, f.path).changed_at, f.path);
    assert.ok(f.downloaded_at <= f.changed_at, f.path);
  }
  assert.ok(r.manifest.files.filter((f) => f.checked_at === day2).length >= 50);

  // A week on, the two newest years of USAspending detail are downloaded again, several hundred requests, and
  // come back as they were. One recipient list, saved in full earlier, gets HTTP 502 today: it is kept.
  const week = later(8), newest = EXPLORER_YEARS.at(-1);
  const lost = saved(`usaspending_explorer/${newest}.json`).rows.filter((x) => x.level === 'recipient_summary').sort((a, b) => b.recipient_count - a.recipient_count)[0];
  assert.ok(lost.recipient_count > 1000);
  const net = { states: 'whole', failing: [listKey(newest, lost)] };
  const w = await run(root, net, week);
  for (const f of RECENT('usaspending_explorer')) assert.ok(explorerAsked(net, f.record_date).length > 300, `${f.path} was downloaded again`);
  for (const f of RECENT('usaspending_state_detail')) assert.equal(detailAsked(net, Number(f.record_date)).length, 2 + 51 * 3, `${f.path} was downloaded again`);
  const recent = [...RECENT('usaspending_explorer'), ...RECENT('usaspending_state_detail')];
  assert.ok(recent.length >= 3);
  for (const f of recent) assert.deepEqual([entryOf(w.manifest, f.path).checked_at, entryOf(w.manifest, f.path).downloaded_at], [week, downloadedAt(MANIFEST, f)], f.path);
  assert.deepEqual(w.changed, []);
  assert.deepEqual(rawOf(root), raw);
  // The list that failed is still in its file as it was saved, and the run says it was kept. (Every year downloaded in
  // this run that has a list saved as unavailable is reported here too. None of those kept anything: no list of theirs failed today.)
  assert.deepEqual(w.retried.failed.filter((f) => f.kept).map((f) => [f.record_date, f.kept]), [[String(newest), 1]]);
  assert.deepEqual(w.retried.failed.map((f) => f.record_date).sort(), RECENT('usaspending_explorer').map((f) => f.record_date).filter((fy) => fy === String(newest) || UNAVAILABLE.some((k) => k.startsWith(`${fy}/`))).sort());
  assert.match(summaryOf(SAVED_CHECKS, w).lines.join('\n'), new RegExp(`  Recipient lists: while fiscal year ${newest} was downloaded, USAspending did not return \\d+ lists?\\. 1 kept from the copy saved earlier, \\d+ recorded as unavailable\\.`));
  // That is enough for one run: no older year was compared in it, or asked about at all (a missing recipient list aside).
  assert.deepEqual(w.compared, []);
  assert.deepEqual(w.notDue.map((x) => x.path).sort(), [...OLDER('usaspending_explorer'), ...OLDER('usaspending_state_detail')].map((f) => f.path).sort());
  for (const f of OLDER('usaspending_explorer')) assert.deepEqual(explorerAsked(net, f.record_date).filter((b) => b.type !== 'recipient'), []);
  for (const f of OLDER('usaspending_state_detail')) assert.deepEqual(detailAsked(net, Number(f.record_date)), []);

  // What the site is given is, byte for byte, what it was given before those two runs: a scheduled job has nothing to commit.
  const after = await exportOf(root);
  assert.deepEqual(after.files, before.files);
  // The export says when each year's award figures were downloaded, and that has not moved either.
  const figuresOf = (path) => downloadedAt(AS_SAVED, entryOf(AS_SAVED, path));
  for (const s of after.data.states) assert.equal(s.downloaded_at, figuresOf(s.raw_path), `state totals ${s.fiscal_year}`);
  for (const d of after.data.stateDetail) assert.equal(d.downloaded_at, figuresOf(d.raw_path), `awards within states ${d.fiscal_year}`);
  for (const d of after.data.detail) assert.equal(d.downloaded_at, figuresOf(d.raw_path), `detail ${d.fiscal_year}`);

  // A source that is down keeps both of its times.
  const down = await run(root, { states: 'down' }, later(9));
  for (const f of STATE_FILES) assert.deepEqual([entryOf(down.manifest, f.path).downloaded_at, entryOf(down.manifest, f.path).checked_at], [downloadedAt(MANIFEST, f), week], f.path);
});

test('for a year-end on a weekend, the Friday before is asked for as well', async () => {
  const root = await copyOfSaved();
  const net = { states: 'whole' };
  await run(root, net);
  const days = net.asked.pennyDays;
  // 30 September 2023 was a Saturday, 30 September 2018 a Sunday; 30 September 2024 a Monday.
  for (const [friday, weekend] of [['2023-09-29', '2023-09-30'], ['2018-09-28', '2018-09-30'], ['2000-09-29', '2000-09-30'], ['2012-09-28', '2012-09-30']]) assert.ok(days.includes(friday) && days.includes(weekend), friday);
  assert.ok(days.includes('2024-09-30') && !days.includes('2024-09-27') && !days.includes('2024-09-29'));
  // Every year-end since Debt to the Penny began, plus one Friday for each that fell on a weekend.
  assert.equal(days.length, YEAR_ENDS.length + YEAR_ENDS.filter(onWeekend).length);
  assert.ok(YEAR_ENDS.filter(onWeekend).length >= 8);
});

test('three states where there should be 56: nothing is overwritten, and the run says so', async () => {
  const root = await copyOfSaved();
  const before = STATE_FILES;
  const r = await run(root, { states: 'three' });
  const mine = r.problems.filter((p) => p.source === 'usaspending_states');
  assert.equal(mine.length, before.length);
  assert.ok(before.length >= 13);
  assert.ok(mine.every((p) => p.kept_previous));
  assert.equal(mine[0].message, 'USAspending answered with 3 states and territories. Missing among the 50 states and DC: 48 (AZ, CA, CO, CT, DE, DC, ...)');
  // The saved files are untouched and still listed with their old checksums.
  for (const f of before) {
    assert.equal(shaOf(root, f.path), f.sha256, f.path);
    assert.deepEqual(r.manifest.files.find((x) => x.path === f.path), asListed(f));
  }
  assert.equal(JSON.parse(await readFile(join(root, 'data/raw/usaspending_states/2026.json'), 'utf8')).rows.length, 56);
  assert.ok(!r.log.some((l) => /REVISED .*usaspending_states/.test(l)));

  // The summary names the source, says it is shown on the site, and does not claim the data is current.
  const s = summaryOf(SAVED_CHECKS, r);
  const text = s.lines.join('\n');
  assert.ok(text.includes(`Could not be refreshed: USAspending.gov, spending by state, ${before[0].record_date} to ${before.at(-1).record_date} (shown on the site; ${before.length} files). USAspending answered with 3 states`), text);
  assert.match(text, /The copy saved earlier is still used, so the site shows what it showed before\./);
  assert.match(text, /Could not be refreshed: Annual Survey of State Government Finances, Table 1 \(shown on the site; every file\)\. .*HTTP 503/);
  assert.equal(s.failed, false);
  assert.match(s.lines.at(-1), /^Finished\. No check that ran failed, but not every source could be refreshed \(listed above\), so the saved data may not be current\.$/);
  assert.ok(!/all checks hold|Data is current/.test(text));
});

test('an answer with fewer than half the rows of the saved copy is refused', async () => {
  // A cross-check source: Treasury's Interest Expense answers the newest September with fewer than half its rows. The saved
  // copy is kept and reported.
  const root = await copyOfSaved();
  const september = SEPTEMBERS.at(-1), path = `data/raw/interest_expense/${september}.json`, all = saved(`interest_expense/${september}.json`).rows.length;
  const short = Math.floor(all / 2) - 1;
  const r = await run(root, { states: 'whole', lines: (table, d, rows) => (table === 'interest_expense' && d === september ? rows.slice(0, short) : rows) });
  const checked = r.problems.filter((p) => p.source === 'interest_expense');
  assert.deepEqual(checked.map((p) => [p.path, p.kept_previous]), [[path, true]]);
  assert.equal(checked[0].message, `The answer has ${short} rows and the saved copy, ${path}, has ${all}. Fewer than half is taken for a cut-off answer, so the saved copy is kept. Delete it to accept the shorter one.`);
  assert.equal(shaOf(root, path), entryOf(MANIFEST, path).sha256);
  assert.ok(summaryOf(SAVED_CHECKS, r).lines.join('\n').includes(`Could not be refreshed: ${SOURCES.interest_expense.title}, ${september} (used only to cross-check; 1 file). The answer has ${short} rows`));

  // A primary source: Treasury's debt history answers with 100 rows. The run stops, and nothing it saved is recorded.
  const other = await copyOfSaved();
  await assert.rejects(run(other, { states: 'whole', debt: 100 }), /The answer has 100 rows and the saved copy, data\/raw\/debt_outstanding\.json, has \d+\. Fewer than half is taken for a cut-off answer/);
  assert.equal(JSON.parse(await readFile(join(other, 'data/raw/manifest.json'), 'utf8')).fetched_at, MANIFEST.fetched_at);
  assert.equal(shaOf(other, 'data/raw/debt_outstanding.json'), listed('debt_outstanding')[0].sha256);
});

test('a short list of published months from Treasury costs no saved statement: the run stops, and nothing is downloaded or removed', async (t) => {
  const root = await copyOfSaved();
  const manifest = await readFile(join(root, 'data/raw/manifest.json'), 'utf8'), raw = rawOf(root);
  const refused = async (months, message) => {
    const net = { states: 'whole', months };
    await assert.rejects(run(root, net), (err) => {
      assert.match(err.message, message);
      assert.match(err.message, /this is taken for a cut-off answer: nothing was downloaded and no saved statement was removed\. If Treasury really has withdrawn a month, delete the saved statements for it to accept the list\.$/);
      return true;
    });
    // Only the list was asked for. Every saved file, the manifest included, is byte for byte what it was.
    assert.deepEqual(net.asked.hosts, { 'api.fiscaldata.treasury.gov': 1 });
    assert.deepEqual(rawOf(root), raw);
    assert.equal(await readFile(join(root, 'data/raw/manifest.json'), 'utf8'), manifest);
  };
  const SOME = (list) => `${list.slice(0, 6).join(', ')}${list.length > 6 ? ', ...' : ''}`.replaceAll('.', '\\.');
  assert.ok(SEPTEMBERS.length >= 12);
  // HTTP 200 with the three newest of the months saved: every earlier September would have gone, and the site with them.
  await refused((m) => m.slice(-3), new RegExp(`^Treasury's list of published months has 3 month\\(s\\), the latest ${NEWEST}\\. It lacks ${MONTHS.length - 3} saved here \\(${SOME(MONTHS.slice(0, -3))}\\)\\. Treasury lists every month`));
  // Cut off at the other end: the newest months are missing, and the list's "latest" is an old month.
  await refused((m) => m.slice(0, 5), new RegExp(`^Treasury's list of published months has 5 month\\(s\\), the latest ${MONTHS[4]}\\. It lacks ${MONTHS.length - 5} saved here \\(${SOME(MONTHS.slice(5))}\\)\\.`));
  // One September missing from the middle.
  await refused((m) => m.filter((d) => d !== SEPTEMBERS[3]), new RegExp(`has ${MONTHS.length - 1} month\\(s\\), the latest ${NEWEST}\\. It lacks 1 saved here \\(${SEPTEMBERS[3]}\\)\\.`));
  // Nothing at all.
  await refused(() => [], new RegExp(`^Treasury's list of published months has 0 month\\(s\\)\\. It lacks ${MONTHS.length} saved here`));
  // The saved downloads still build, with every fiscal year they had.
  assert.equal(await buildAccepts(root), MANIFEST.files.length);
  assert.deepEqual((await manifestOf(root)).files.filter((f) => f.source === 'mts_table_9').map((f) => f.record_date).sort(), listed('mts_table_9').map((f) => f.record_date).sort());

  // The month of a year in progress is given up only for a later month of the same fiscal year.
  if (NEWEST.slice(5, 7) === '09') return t.diagnostic('the newest saved statement is a September one, so no month of a year in progress is saved');
  const [y, m] = NEWEST.split('-').map(Number);
  const nextMonth = new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10), nextYear = `${fiscalYearOf(NEWEST)}-10-31`;
  // A list without it, although a later month of its year is listed, is still a list that lacks a saved month.
  await refused((months) => [...months.slice(0, -1), nextMonth], new RegExp(`the latest ${nextMonth}\\. It lacks 1 saved here \\(${NEWEST}\\)\\.`));
  // A list that jumps to the next fiscal year without this one's September would leave it with nothing in its place:
  // the newest month, and any earlier month of its year still saved because a table of the newest was not downloaded.
  const inProgress = MONTHS.filter((d) => fiscalYearOf(d) === fiscalYearOf(NEWEST) && d.slice(5, 7) !== '09');
  await refused((months) => [...months, nextYear], new RegExp(`has ${MONTHS.length + 1} month\\(s\\), the latest ${nextYear}\\. It has no later month of the same fiscal year to take the place of ${SOME(inProgress)}, saved here\\.`));
});

test('an answer without a territory the saved copy has is refused: the saved file stays, and the run does not end clean', async () => {
  const root = await copyOfSaved();
  // USAspending also reports five territories. One of them is missing from every answer today.
  const whole = saved(`usaspending_states/${NEWEST_FY}.json`).rows;
  const territory = whole.map((x) => x.shape_code).find((code) => !STATES.includes(code));
  assert.ok(territory, 'the saved state totals include a territory');
  const r = await run(root, { states: 'whole', totals: (fy, rows) => rows.filter((x) => x.shape_code !== territory) });
  const mine = r.problems.filter((p) => p.source === 'usaspending_states');
  assert.equal(mine.length, STATE_FILES.length);
  for (const p of mine) {
    assert.equal(p.kept_previous, true);
    assert.equal(p.message, `The answer has ${whole.length - 1} rows and lacks 1 entry that the saved copy, ${p.path}, has (${territory}). An answer that has lost an entry is taken for a cut-off answer, so the saved copy is kept. Delete it to accept the answer.`);
  }
  // Every saved file still has the territory, and is listed as it was.
  for (const f of STATE_FILES) {
    assert.equal(shaOf(root, f.path), f.sha256, f.path);
    assert.deepEqual(entryOf(r.manifest, f.path), asListed(f));
  }
  assert.deepEqual(r.changed.filter((c) => c.source === 'usaspending_states'), []);
  // The run says which source it could not refresh, and its last line does not say everything was downloaded.
  const s = summaryOf(SAVED_CHECKS, { ...r, problems: mine });
  assert.ok(s.lines.join('\n').includes(`Could not be refreshed: USAspending.gov, spending by state, ${STATE_FILES[0].record_date} to ${STATE_FILES.at(-1).record_date} (shown on the site; ${STATE_FILES.length} files). The answer has ${whole.length - 1} rows and lacks 1 entry`), s.lines.join('\n'));
  assert.match(s.lines.at(-1), /^Finished\. No check that ran failed, but not every source could be refreshed \(listed above\), so the saved data may not be current\.$/);
  // Deleting a saved file accepts the answer for that year: there is then no saved copy to have lost anything.
  await rm(join(root, STATE_FILES[0].path));
  const again = await run(root, { states: 'whole', totals: (fy, rows) => rows.filter((x) => x.shape_code !== territory) }, later(1, NOW));
  assert.equal((await fileOf(root, STATE_FILES[0].path)).rows.length, whole.length - 1);
  assert.equal(again.problems.filter((p) => p.source === 'usaspending_states').length, STATE_FILES.length - 1);
});

test('the same for every list that is saved: an answer that has lost an entry the saved copy has is refused', async () => {
  // (A source that is not one of Treasury's statements or its debt history keeps its saved copy and goes on: the optional
  // tables of a statement below, and in their own tests BEA, BLS, the Census Bureau, Treasury's yield curves and USAspending.)
  // A primary source: Treasury's debt history answers without one year in the middle. The run stops.
  const debt = saved('debt_outstanding.json').rows, gone = debt[100];
  const other = await copyOfSaved();
  await assert.rejects(run(other, { states: 'whole', debt: (rows) => rows.filter((x) => x !== gone) }), (err) => err.message === `The answer has ${debt.length - 1} rows and lacks 1 entry that the saved copy, data/raw/debt_outstanding.json, has (${gone.record_date}). An answer that has lost an entry is taken for a cut-off answer, so the saved copy is kept. Delete it to accept the answer.`);
  assert.equal(shaOf(other, 'data/raw/debt_outstanding.json'), listed('debt_outstanding')[0].sha256);

  // A statement: one September's Table 5 comes back without its last three lines. The run stops, and the statement stays.
  const statement = `mts_table_5/${SEPTEMBERS.at(-1)}.json`, lines = saved(statement).rows;
  const third = await copyOfSaved();
  await assert.rejects(
    run(third, { states: 'whole', lines: (table, date, rows) => (table === 'mts_table_5' && date === SEPTEMBERS.at(-1) ? rows.slice(0, -3) : rows) }),
    (err) => err.message.startsWith(`The answer has ${lines.length - 3} rows and lacks 3 entries that the saved copy, data/raw/${statement}, has (${lines.slice(-3).map((x) => `line ${x.src_line_nbr}`).join(', ')}).`),
  );
  assert.equal(shaOf(third, `data/raw/${statement}`), entryOf(MANIFEST, `data/raw/${statement}`).sha256);
  assert.equal((await manifestOf(third)).fetched_at, MANIFEST.fetched_at);
});

test('a run that stops part-way saves nothing, and the next run holds every answer to the saved copies as if it had not happened', async () => {
  const root = await copyOfSaved();
  const manifest = await readFile(join(root, 'data/raw/manifest.json'), 'utf8'), raw = rawOf(root);
  // USAspending has revised one state's total for a year. Later in the same run Treasury's debt history
  // comes back without one year-end, which stops the run.
  const { path, record_date, sha256 } = STATE_FILES[0], fy = Number(record_date);
  const whole = saved(`usaspending_states/${fy}.json`).rows;
  const revised = (y, rows) => (y === fy ? rows.map((x, i) => (i === 0 ? { ...x, aggregated_amount: Math.round(x.aggregated_amount * 100 + 100000) / 100 } : x)) : rows);
  const gone = saved('debt_outstanding.json').rows[100];
  await assert.rejects(run(root, { states: 'whole', totals: revised, debt: (rows) => rows.filter((x) => x !== gone) }), /lacks 1 entry that the saved copy, data\/raw\/debt_outstanding\.json, has/);
  // Nothing was written, the revised totals included: every saved file and the manifest are byte for byte
  // what they were, no file was left beside them, and the build reads them as before.
  assert.deepEqual(rawOf(root), raw);
  assert.equal(await readFile(join(root, 'data/raw/manifest.json'), 'utf8'), manifest);
  assert.deepEqual(readdirSync(join(root, 'data/raw'), { recursive: true }).filter((p) => p.endsWith('.tmp')), []);
  assert.equal(await buildAccepts(root), MANIFEST.files.length);

  // The next day that year's totals come back without a territory. Every saved copy is still the one the
  // manifest recorded, so the answer is held to it and refused, exactly as if the stopped run had not happened.
  const territory = whole.map((x) => x.shape_code).find((code) => !STATES.includes(code));
  const r = await run(root, { states: 'whole', totals: (y, rows) => (y === fy ? rows.filter((x) => x.shape_code !== territory) : rows) }, later(1, NOW));
  assert.deepEqual(r.log.filter((l) => l.includes('so it will be downloaded again')), []);
  assert.deepEqual(r.problems.filter((p) => p.source === 'usaspending_states').map((p) => [p.path, p.kept_previous]), [[path, true]]);
  assert.match(r.problems.find((p) => p.path === path).message, new RegExp(`^The answer has ${whole.length - 1} rows and lacks 1 entry that the saved copy, ${path}, has \\(${territory}\\)\\.`));
  assert.equal(shaOf(root, path), sha256);
  assert.equal((await fileOf(root, path)).rows.length, whole.length);
});

test('a run stopped between two files while it is writing leaves each file written recorded in the manifest, so the next run still holds every answer to its saved copy', async () => {
  const root = await copyOfSaved();
  // Two files are to be written in this run: one year's state totals, which USAspending has revised, and
  // then Table OFS-2, whose saved copy is gone. A folder stands where that second file belongs, so the
  // run fails while writing it, after the first file is in place.
  const { path, record_date, sha256 } = STATE_FILES[0], fy = Number(record_date);
  const whole = saved(`usaspending_states/${fy}.json`).rows;
  const revised = (y, rows) => (y === fy ? rows.map((x, i) => (i === 0 ? { ...x, aggregated_amount: Math.round(x.aggregated_amount * 100 + 100000) / 100 } : x)) : rows);
  const blocked = 'data/raw/ofs2_ownership.json';
  await rm(join(root, blocked));
  await mkdir(join(root, blocked));
  const fileId = (p) => statSync(join(root, p)).ino, was = { totals: fileId(path), manifest: fileId('data/raw/manifest.json') };
  await assert.rejects(run(root, { states: 'whole', totals: revised }));
  // The manifest is not the finished run's, but it is not the old one either: it records the file that was
  // written, with the time of this run. Every file on disk is the file the manifest lists.
  const stopped = await manifestOf(root);
  assert.equal(stopped.fetched_at, MANIFEST.fetched_at);
  const written = entryOf(stopped, path);
  assert.notEqual(written.sha256, sha256);
  assert.deepEqual([written.changed_at, written.downloaded_at, written.checked_at], [NOW, NOW, NOW]);
  assert.equal(stopped.files.length, MANIFEST.files.length);
  for (const f of stopped.files.filter((f) => f.path !== blocked)) assert.equal(shaOf(root, f.path), f.sha256, f.path);
  assert.deepEqual(stopped.files.filter((f) => f.path !== path), MANIFEST.files.filter((f) => f.path !== path).map(asListed));
  assert.deepEqual(readdirSync(join(root, 'data/raw'), { recursive: true }).filter((p) => p.endsWith('.tmp')), []);
  // Both were put in place whole: a new file renamed over the old one, not the old one written over. A
  // write that is cut off therefore leaves the file that was there, never half a file or half a manifest.
  assert.notEqual(fileId(path), was.totals);
  assert.notEqual(fileId('data/raw/manifest.json'), was.manifest);

  // The next run, with the folder out of the way: the totals written by the stopped run are a saved copy
  // like any other, and an answer without a territory they have is refused.
  await rm(join(root, blocked), { recursive: true });
  const territory = whole.map((x) => x.shape_code).find((code) => !STATES.includes(code));
  const r = await run(root, { states: 'whole', totals: (y, rows) => (y === fy ? rows.filter((x) => x.shape_code !== territory) : rows) }, later(1, NOW));
  assert.deepEqual(r.log.filter((l) => l.includes('so it will be downloaded again')), [`  ${blocked}: the saved copy is missing, so it will be downloaded again`]);
  assert.match(r.problems.find((p) => p.path === path).message, new RegExp(`^The answer has ${whole.length - 1} rows and lacks 1 entry that the saved copy, ${path}, has \\(${territory}\\)\\.`));
  assert.equal(shaOf(root, path), written.sha256);
  assert.deepEqual(entryOf(r.manifest, path), written);
  assert.equal(await buildAccepts(root), MANIFEST.files.length);
});

test('a request for state totals that fails is tried again, and none is left to hang, like every other request to USAspending', async () => {
  const root = await copyOfSaved();
  // USAspending answers HTTP 502 to the first request for each year's totals, and answers the second.
  const net = { states: 'whole', totalsFail: 1 };
  const r = await run(root, net);
  assert.deepEqual(r.problems.filter((p) => p.source === 'usaspending_states'), []);
  assert.deepEqual(r.manifest.files.filter((f) => f.source === 'usaspending_states').map((f) => [f.path, f.sha256, f.checked_at]), STATE_FILES.map((f) => [f.path, f.sha256, NOW]));
  assert.deepEqual(STATE_FILES.map((f) => net.asked.totals.filter((t) => t.fy === Number(f.record_date)).length), STATE_FILES.map(() => 2));
  // Each request carries a time limit of its own.
  assert.ok(net.asked.totals.length > 0 && net.asked.totals.every((t) => t.limited));
  // (One that goes on failing is given up on after three tries: see the next test.)
});

test('a source the site shows that cannot be downloaded and has no saved copy fails the run', async () => {
  const root = await copyOfSaved();
  // The newest year's state totals were never saved (or were lost), and USAspending is down.
  const { path, record_date: fy } = STATE_FILES.at(-1);
  await rm(join(root, path));
  const net = { states: 'down' };
  const r = await run(root, net);
  const p = r.problems.find((x) => x.path === path);
  assert.equal(p.kept_previous, false);
  // The first year's totals were asked for three times before being given up on; the other years were not
  // asked for at all (an outage would otherwise cost every year three timed-out tries), and every saved copy is kept.
  assert.equal(net.asked.totals.length, 3);
  assert.equal(new Set(net.asked.totals.map((t) => t.fy)).size, 1);
  const totals = r.problems.filter((x) => x.source === 'usaspending_states');
  assert.deepEqual(totals.map((x) => [x.path, x.kept_previous]), STATE_FILES.map((f) => [f.path, f.path !== path]));
  assert.ok(totals[0].message.endsWith('failed after 3 attempts: HTTP 502'), totals[0].message);
  assert.ok(totals.slice(1).every((x) => x.message === 'not asked for, because USAspending had not answered earlier in this run'), p.message);
  assert.equal(r.manifest.files.some((f) => f.path === path), false);
  assert.ok(r.log.some((l) => l.includes(`${path}: the saved copy is missing, so it will be downloaded again`)));
  // The build still runs on what is there, and records the gap instead of hiding it.
  const { validations } = await compute(root);
  const gap = validations.find((v) => v.fiscal_year === Number(fy) && v.check_id === 'completeness.states');
  assert.deepEqual([gap.status, gap.detail], ['skipped', 'No state totals are saved for this fiscal year.']);
  const s = summaryOf(passing(validations), r);
  assert.equal(s.failed, true);
  assert.ok(s.lines.join('\n').includes(`For ${fy} there is no saved copy: the site has nothing to show for it.`));
  assert.equal(s.lines.at(-1), `Finished with failures: data the site shows could not be downloaded and no saved copy exists: USAspending.gov, spending by state (${fy}). Run "opengov report" for details.`);
});

test('detail for a year USAspending may not have published yet is reported when it cannot be asked for, without failing the run', () => {
  // The Spending Explorer has never had fiscal year 2031, and today USAspending answers nothing at all.
  const fetched = { manifest: MANIFEST, changed: [], notDue: [], unpublished: [], downloaded: 0, problems: [{ source: 'usaspending_explorer', record_date: '2031', path: 'data/raw/usaspending_explorer/2031.json', message: 'HTTP 502', kept_previous: false }] };
  const s = summaryOf(SAVED_CHECKS, fetched);
  assert.equal(s.failed, false);
  assert.match(s.lines.join('\n'), /Could not be refreshed: USAspending\.gov, Spending Explorer, 2031 \(shown on the site; 1 file\)\. HTTP 502\.\n    For 2031 there is no saved copy\. USAspending publishes a year's detail some months into the year, so there may be nothing to download yet; that could not be asked\./);
  assert.match(s.lines.at(-1), /^Finished\. No check that ran failed, but not every source could be refreshed/);
  // The same for state totals is a failure: every year with a statement has them from its first month.
  const states = summaryOf(SAVED_CHECKS, { ...fetched, problems: [{ ...fetched.problems[0], source: 'usaspending_states' }] });
  assert.equal(states.failed, true);
  // A source the site draws only when it is there (optional, in sources.mjs) is reported, and does not fail the run.
  for (const source of ['mts_table_1', 'mts_table_6', 'mts_table_6d', 'mts_table_8', 'debt_to_penny_fy_end']) {
    assert.equal(SOURCES[source].optional, true, source);
    const optional = summaryOf(SAVED_CHECKS, { ...fetched, problems: [{ source, record_date: '2031-10-31', path: `data/raw/${source}/2031-10-31.json`, message: 'HTTP 503', kept_previous: false }] });
    assert.equal(optional.failed, false, source);
    assert.match(optional.lines.join('\n'), /\n    For 2031-10-31 there is no saved copy: the site leaves out what is built from it, and its checks were not run, until it is downloaded\./, source);
  }
  // The same for the two tables saved whole, each one file.
  for (const source of WHOLE) {
    assert.equal(SOURCES[source].optional, true, source);
    const optional = summaryOf(SAVED_CHECKS, { ...fetched, problems: [{ source, record_date: null, path: `data/raw/${source}.json`, message: 'HTTP 503', kept_previous: false }] });
    assert.equal(optional.failed, false, source);
    assert.match(optional.lines.join('\n'), /\n    For 1 file there is no saved copy: the site leaves out what is built from it, and its checks were not run, until it is downloaded\./, source);
  }
  // Interest Expense is a cross-check: without it the run fails no more than without any other.
  assert.equal(SOURCES.interest_expense.optional, true);
  const check = summaryOf(SAVED_CHECKS, { ...fetched, problems: [{ source: 'interest_expense', record_date: '2031-10-31', path: 'data/raw/interest_expense/2031-10-31.json', message: 'HTTP 503', kept_previous: false }] });
  assert.equal(check.failed, false);
  assert.match(check.lines.join('\n'), /Could not be refreshed: Interest Expense on the Public Debt Outstanding, 2031-10-31 \(used only to cross-check; 1 file\)\. HTTP 503\.\n    For 2031-10-31 there is no saved copy: its checks were not run\./);
});

test('a saved file that was altered on disk is put back from the source, and is not called a revision', async () => {
  const root = await copyOfSaved();
  const path = 'data/raw/debt_outstanding.json';
  const entry = MANIFEST.files.find((f) => f.path === path);
  const text = await readFile(join(root, path), 'utf8');
  // One digit of one year's debt, changed by hand.
  await writeFile(join(root, path), text.replace(/("debt_outstanding_amt": ")(\d)/, (all, key, digit) => key + (digit === '9' ? '8' : '9')));
  assert.notEqual(shaOf(root, path), entry.sha256);
  // The build refuses the altered file ...
  await assert.rejects(buildAccepts(root), /debt_outstanding\.json is not the file that was downloaded/);
  // ... and the next download repairs it.
  const r = await run(root, { states: 'whole' });
  assert.ok(r.log.some((l) => l.includes(`${path}: the saved copy does not match its checksum, so it will be downloaded again`)));
  assert.ok(r.log.some((l) => l.startsWith('  restored') && l.includes(path)));
  assert.equal(shaOf(root, path), entry.sha256);
  assert.equal(r.changed.some((c) => c.path === path), false);
  assert.equal(r.manifest.files.find((f) => f.path === path).changed_at, entry.changed_at);
  assert.equal(await buildAccepts(root), MANIFEST.files.length);
});

// Every table saved with each statement (and Interest Expense, saved for the same months), and the ones a run can do
// without (a failure keeps what is saved and is reported).
const TABLES = ['mts_table_9', 'mts_table_5', 'mts_table_1', 'mts_table_6', 'mts_table_6d', 'mts_table_8', 'interest_expense'];
const OPTIONAL = TABLES.filter((table) => !['mts_table_9', 'mts_table_5'].includes(table));
// Each table's own newest saved month: the newest month, unless that month's table could not be downloaded (see UNSAVED).
const last = (table) => newestOf(table);
const removedLine = (table, month) => `  removed  data/raw/${table}/${last(table)}.json (no longer the newest month: ${month} takes its place)`;
// A September statement is kept for good, so only a table whose newest saved month is not a September loses it.
const replaced = (tables) => tables.filter((table) => last(table).slice(5, 7) !== '09');

test('when Treasury publishes a new month, last month’s statement is replaced, not kept beside it', async (t) => {
  // Each September statement is kept for good; only a month in between is ever replaced.
  if (NEWEST.slice(5, 7) === '09') return t.skip('the newest saved statement is a September one, which is kept');
  const root = await copyOfSaved();
  const [y, m] = NEWEST.split('-').map(Number);
  const month = new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10); // the last day of the month after
  assert.equal(fiscalYearOf(month), fiscalYearOf(NEWEST));
  const r = await run(root, { states: 'whole', month });
  for (const table of TABLES) {
    assert.ok(existsSync(join(root, `data/raw/${table}/${month}.json`)), `${table} ${month} saved`);
    if (replaced([table]).length) {
      assert.equal(existsSync(join(root, `data/raw/${table}/${last(table)}.json`)), false, `${table} ${last(table)} removed`);
      assert.equal(r.manifest.files.some((f) => f.path === `data/raw/${table}/${last(table)}.json`), false);
    }
    // Every September statement is where it was, on disk and in the manifest.
    for (const date of SEPTEMBERS) {
      const f = entryOf(MANIFEST, `data/raw/${table}/${date}.json`);
      assert.ok(f, `${table} ${date} is saved`);
      assert.equal(shaOf(root, f.path), f.sha256, f.path);
      assert.equal(entryOf(r.manifest, f.path).sha256, f.sha256, f.path);
    }
  }
  // Nothing but last month's tables was removed, and each removal names the month that took its place.
  assert.deepEqual(r.log.filter((l) => l.includes('removed')).sort(), replaced(TABLES).sort().map((table) => removedLine(table, month)));
  assert.equal(r.manifest.latest_statement, month);
  // The build has that fiscal year once, from the new month. Read from the folder, as it once was, two months
  // of one fiscal year would have collided and stopped every build until the old file was deleted by hand.
  const data = await compute(root);
  assert.deepEqual(data.years.filter((x) => x.fiscal_year === fiscalYearOf(month)).map((x) => x.record_date), [month]);
  assert.deepEqual(data.unlisted, []);

  // A request that fails removes nothing. Here the new month's Tables 1, 6, 6-D and 8 get HTTP 503: the two tables
  // that were saved replace last month's, and last month's other tables stay, listed, until the new month's are saved.
  const other = await copyOfSaved();
  const partly = await run(other, { states: 'whole', month, failed: (table, date) => OPTIONAL.includes(table) && date === month });
  assert.deepEqual(partly.problems.filter((p) => TABLES.includes(p.source) && p.record_date === month).map((p) => [p.source, p.record_date, p.kept_previous]), OPTIONAL.map((table) => [table, month, false]));
  assert.deepEqual(partly.log.filter((l) => l.includes('removed')).sort(), replaced(['mts_table_5', 'mts_table_9']).map((table) => removedLine(table, month)));
  for (const table of OPTIONAL) {
    const old = `data/raw/${table}/${last(table)}.json`;
    assert.equal(shaOf(other, old), entryOf(MANIFEST, old).sha256, old);
    assert.deepEqual(entryOf(partly.manifest, old), asListed(entryOf(MANIFEST, old)), old);
  }
  assert.equal(await buildAccepts(other), MANIFEST.files.length);
  const s = summaryOf(SAVED_CHECKS, partly), text = s.lines.join('\n');
  // Tables 1, 6, 6-D and 8 are shown on the site (Table 1 month by month on the Charts tab), which leaves out what is built
  // from them until they are downloaded. That is said, and does not fail the run.
  // (The build goes on reading last month's Table 1, for the year before: see "a Table 1 kept from a month that a newer month has replaced" in integrity.test.mjs.)
  for (const table of ['mts_table_1', 'mts_table_6', 'mts_table_6d', 'mts_table_8']) {
    assert.ok(text.includes(`  Could not be refreshed: ${SOURCES[table].title}, ${month} (shown on the site; 1 file). `), `${table}\n${text}`);
  }
  assert.equal((text.match(new RegExp(`For ${month} there is no saved copy: the site leaves out what is built from it, and its checks were not run, until it is downloaded\\.`, 'g')) ?? []).length, 4, text);
  assert.equal(s.failed, false);
  assert.match(s.lines.at(-1), /^Finished\. No check that ran failed, but not every source could be refreshed/);
  // The next run gets them, and only then is last month's taken away.
  const next = await run(other, { states: 'whole', month }, later(1, NOW));
  assert.deepEqual(next.log.filter((l) => l.includes('removed')).sort(), replaced([...OPTIONAL]).sort().map((table) => removedLine(table, month)));
  for (const table of replaced(OPTIONAL)) {
    const old = `data/raw/${table}/${last(table)}.json`;
    assert.deepEqual([existsSync(join(other, old)), existsSync(join(other, `data/raw/${table}/${month}.json`)), next.manifest.files.some((f) => f.path === old)], [false, true, false], table);
  }
});

test('a new month whose Table 1 could not be downloaded: its three checks against Table 1 are recorded as not run, and the database tests excuse them', async () => {
  // The month after the newest saved, in whichever fiscal year it falls.
  const [y, m] = NEWEST.split('-').map(Number);
  const month = new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
  const root = await copyOfSaved();
  const r = await run(root, { states: 'whole', month, failed: (table, date) => table === 'mts_table_1' && date === month });
  assert.deepEqual(r.problems.filter((p) => p.source === 'mts_table_1' && p.record_date === month).map((p) => p.kept_previous), [false]);
  const data = await compute(root);
  const checks = data.validations.filter((v) => TABLE_1_CHECKS.includes(v.check_id));
  assert.deepEqual(checks.filter((v) => v.fiscal_year === fiscalYearOf(month)).map((v) => [v.status, v.detail]), TABLE_1_CHECKS.map(() => ['skipped', 'Table 1 for this statement was not downloaded.']));
  // database.test.mjs holds the built database to this, with the problems the last download reported.
  assert.equal(tableOneDone(checks, excusedBy(r.problems)).length, data.years.length * 3);
});

test('Tables 6, 6-D and 8 and Interest Expense: an answer that has lost a line of the saved copy is refused, the saved copy is kept, and the run goes on', async () => {
  const root = await copyOfSaved();
  const date = SEPTEMBERS.at(-1), NEW = ['mts_table_6', 'mts_table_6d', 'mts_table_8', 'interest_expense'];
  const r = await run(root, { states: 'whole', lines: (table, d, rows) => (NEW.includes(table) && d === date ? rows.slice(0, -1) : rows) });
  for (const table of NEW) {
    const path = `data/raw/${table}/${date}.json`, rows = saved(`${table}/${date}.json`).rows;
    assert.ok(rows.length > 10, path);
    const p = r.problems.find((x) => x.path === path);
    assert.equal(p?.message, `The answer has ${rows.length - 1} rows and lacks 1 entry that the saved copy, ${path}, has (line ${rows.at(-1).src_line_nbr}). An answer that has lost an entry is taken for a cut-off answer, so the saved copy is kept. Delete it to accept the answer.`, path);
    assert.equal(p.kept_previous, true);
    // The saved copy is untouched, and listed as it was.
    assert.equal(shaOf(root, path), entryOf(MANIFEST, path).sha256, path);
    assert.deepEqual(entryOf(r.manifest, path), asListed(entryOf(MANIFEST, path)), path);
  }
  // Nothing else was refused, every other statement table was saved as before, and the run went on to the sources after them.
  assert.deepEqual(r.problems.filter((p) => !routine(p)).map((p) => p.source).sort(), NEW.sort());
  assert.deepEqual(r.changed, []);
  assert.ok(r.manifest.files.some((f) => f.source === 'debt_to_penny_fy_end' && f.checked_at === NOW));
  // (Without the problems every run here has, such as a table of the newest month the last real run could not get.)
  const s = summaryOf(SAVED_CHECKS, { ...r, problems: r.problems.filter((p) => !routine(p)) });
  assert.equal(s.failed, false);
  assert.ok(s.lines.join('\n').includes(`Could not be refreshed: ${SOURCES.mts_table_6.title}, ${date} (shown on the site; 1 file). The answer has`), s.lines.join('\n'));
  // Refused again in the next run, it is a failure: a person has to look.
  const again = await run(root, { states: 'whole', lines: (table, d, rows) => (NEW.includes(table) && d === date ? rows.slice(0, -1) : rows) }, later(1, NOW));
  const twice = summaryOf(SAVED_CHECKS, again);
  assert.equal(twice.failed, true);
  assert.match(twice.lines.at(-1), /an answer was refused in two runs running, so a person has to look at the source: .*Monthly Treasury Statement, Table 6/);
});

test('the summary of a run with nothing wrong says so, and one with freshness unknown does not', async () => {
  const root = await copyOfSaved();
  const r = await run(root, { states: 'whole' });
  const clean = { ...r, problems: [] };
  const good = summaryOf(SAVED_CHECKS, clean);
  assert.equal(good.failed, false);
  // The recipient lists USAspending does not return are named as the exception; with none, the sentence has no exception.
  const lastLine = (missing) => `Finished. Every source that was due was downloaded in full${missing ? `, except ${missing} recipient list${missing === 1 ? '' : 's'} USAspending still does not return (above)` : ''}, the saved data is the newest Treasury has published, and no check that ran failed.`;
  assert.equal(good.lines.at(-1), lastLine(UNAVAILABLE.length));
  assert.equal(summaryOf(SAVED_CHECKS, { ...clean, retried: { waiting: 31, tried: [{ record_date: '2020', federal_account: '3460', object_class: '40', obtained: true }], failed: [] } }).lines.at(-1), lastLine(30));
  assert.equal(summaryOf(SAVED_CHECKS, { ...clean, retried: { waiting: 0, tried: [], failed: [] } }).lines.at(-1), lastLine(0));
  assert.match(good.lines[1], /^  Downloaded: \d+ of the \d+ saved files were asked for again and answered in full \(0 new, 0 changed since the copy saved before, \d+ unchanged\)\.$/);
  assert.match(good.lines.join('\n'), /Not asked for again: \d+ files of USAspending\.gov, Spending Explorer\. .* last checked \d{4}-\d\d-\d\d/);
  assert.match(good.lines.join('\n'), /Checks: \d+ pass, 0 fail, \d+ revised by Treasury, \d+ known discrepancies, \d+ not run \(\d+ reasons, each listed above under "Validation"\)\./);
  for (const u of clean.unpublished.filter((x) => x.source === 'usaspending_explorer')) assert.ok(good.lines.includes(`  Not published yet: USAspending.gov, Spending Explorer, fiscal year ${u.record_date}.`));
  // Treasury could not be reached for the freshness check: four datasets unconfirmed.
  const unknown = FRESH.map((f) => ({ ...f, status: 'skipped', detail: 'Could not reach the Treasury API: fetch failed' }));
  const s = summaryOf(SAVED_CHECKS, clean, unknown);
  assert.equal(s.failed, false);
  assert.match(s.lines.join('\n'), /Freshness: 0 of 4 Treasury datasets confirmed as the newest Treasury has published; 4 could not be checked \(Could not reach the Treasury API: fetch failed\)\./);
  assert.match(s.lines.at(-1), /freshness could not be confirmed \(listed above\), so the saved data may not be current\.$/);
  // Treasury has something newer than is saved: that is a failure.
  const stale = summaryOf(SAVED_CHECKS, clean, [{ ...FRESH[0], status: 'fail', detail: 'x' }, ...FRESH.slice(1)]);
  assert.equal(stale.failed, true);
  assert.match(stale.lines.at(-1), /Treasury has published data that is not saved here/);
});
