// The real downloader, run against a canned network, in a temporary copy of data/raw/ (see fetch-harness.mjs).
//
// What is tested here is how saved years of USAspending detail are kept up to date without downloading
// them all again: which years are downloaded, which are only compared with the source, what a year that
// comes back short or without something it had is, and what happens to a recipient list USAspending
// fails to return. What the downloader does when the other sources answer badly is in fetch.test.mjs.
// Nothing here touches the network or the project's own data/raw/.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fetchExplorer, checkExplorer, RETRY } from '../src/explorer.mjs';
import { fetchStateDetail, checkStateDetail } from '../src/state-detail.mjs';
import { compute } from '../src/build.mjs';
import { downloadedAt, STATES } from '../src/sources.mjs';
import {
  SAVED, read, saved, AS_SAVED, fiscalYearOf, NEWEST_FY, MANIFEST, asListed,
  NOW, DAY, later, listed, MONTHS, NEWEST, SEPTEMBERS, STATE_FILES,
  WEEKLY, EXPLORER_YEARS, listKey, UNAVAILABLE, CENSUS, YEAR_ENDS, onWeekend, has,
  realSetTimeout, realFetch, json, down, explorerAnswer, detailAnswer, network, roots,
  copyOfSaved, shaOf, rawOf, exportOf, run, fresh, manifestOf, fileOf,
  entryOf, editManifest, explorerAsked, detailAsked, FRESH, summaryOf, passing, SAVED_CHECKS,
  buildAccepts, OLDER, RECENT, inTurn, PURPOSES, ROUTINE,
} from './fetch-harness.mjs';

// --- Keeping saved years of USAspending detail up to date ---

test('a week on, when the newest year has changed, a recipient list that fails today is kept as it was saved, and says when it was downloaded', async () => {
  const root = await copyOfSaved();
  const now = later(8);
  const newest = EXPLORER_YEARS.at(-1), newestPath = `data/raw/usaspending_explorer/${newest}.json`, rows = saved(`usaspending_explorer/${newest}.json`).rows;
  // One recipient list of the newest saved year, saved in full earlier, gets HTTP 502 today.
  const lost = rows.filter((r) => r.level === 'recipient_summary').sort((a, b) => b.recipient_count - a.recipient_count)[0];
  assert.ok(lost.recipient_count > 1000);
  // And USAspending has revised the year since: the largest recipient of another list has a dollar more.
  const revised = rows.find((r) => r.level === 'recipient' && listKey(newest, r) !== listKey(newest, lost));
  const dollar = Math.round(revised.amount * 100 + 100) / 100;
  const net = { states: 'whole', failing: [listKey(newest, lost)], explorer: (y, list) => (y === newest ? list.map((r) => (r === revised ? { ...r, amount: dollar } : r)) : list) };
  const r = await run(root, net, now);

  // The year is saved with the new amount, reported as revised, and its figures are this run's.
  const was = entryOf(MANIFEST, newestPath), file = await fileOf(root, newestPath);
  assert.deepEqual(r.changed.filter((c) => c.source === 'usaspending_explorer'), [{ path: newestPath, source: 'usaspending_explorer', record_date: String(newest), kind: 'revised' }]);
  assert.deepEqual([entryOf(r.manifest, newestPath).downloaded_at, entryOf(r.manifest, newestPath).changed_at, entryOf(r.manifest, newestPath).checked_at], [now, now, now]);
  // The list that failed today is still there, as it was saved, and says when it was downloaded: with the copy saved before.
  const keptFrom = lost.downloaded_at ?? downloadedAt(MANIFEST, was);
  assert.notEqual(keptFrom, now);
  assert.deepEqual(file.rows, rows.map((row) => (row === lost ? { ...row, downloaded_at: keptFrom } : row === revised ? { ...row, amount: dollar } : fresh(row))));
  assert.match(file.labels.downloaded_at, /when that one list was downloaded/);
  // (A year downloaded in this run that has lists saved as unavailable is reported there too, with none kept.)
  assert.deepEqual(r.retried.failed.filter((f) => f.kept).map((f) => [f.record_date, f.kept]), [[String(newest), 1]]);
  // The build shows the list, with its own date beside the file's.
  const built = (await compute(root)).detail.find((d) => d.fiscal_year === newest);
  assert.equal(built.downloaded_at, now);
  const kept = Object.values(built.functions).flatMap((f) => f.programs).flatMap((p) => p.buys ?? []).filter((b) => b.recipients?.downloaded_at);
  assert.deepEqual(kept.map((b) => [b.recipients.count, b.recipients.total, b.recipients.downloaded_at, b.recipients_unavailable]), [[lost.recipient_count, lost.amount, keptFrom, false]]);

  // The awards within states for the same years came back as they were: asked for, and left alone.
  for (const f of RECENT('usaspending_state_detail')) {
    assert.deepEqual([entryOf(r.manifest, f.path).checked_at, entryOf(r.manifest, f.path).downloaded_at, shaOf(root, f.path)], [now, downloadedAt(MANIFEST, f), f.sha256], f.path);
  }
});

test('one older year of each kind is compared with USAspending per run, the one whose turn it is, and left as it is when nothing has changed', async () => {
  const root = await copyOfSaved();
  // The newest years were downloaded again a day ago, so they are not due; the older years were last compared eight days ago.
  const now = later(8);
  await editManifest(root, (m) => { for (const f of m.files.filter((f) => RECENT(f.source).some((x) => x.path === f.path))) f.checked_at = later(7); });
  const net = { states: 'whole' };
  const r = await run(root, net, now);

  // Exactly one of each kind was compared, the one whose turn it was, and found unchanged.
  const [explorer] = inTurn('usaspending_explorer'), [detail] = inTurn('usaspending_state_detail');
  assert.deepEqual(r.compared.map((c) => [c.path, c.same, c.downloaded]), [[explorer.path, true, false], [detail.path, true, false]]);
  assert.match(r.compared[0].detail, /^its \d+ purposes and \d+ programs are the ones saved$/);
  assert.match(r.compared[1].detail, /^its \d+ county totals and \d+ state contracts totals are the ones saved$/);
  // What that cost: the purposes and the programs of each purpose, and the two nationwide requests. Not the year.
  const fy = Number(explorer.record_date);
  assert.deepEqual([explorerAsked(net, fy, 'budget_function').length, explorerAsked(net, fy, 'federal_account').length, explorerAsked(net, fy, 'object_class').length], [1, PURPOSES(fy), 0]);
  assert.equal(detailAsked(net, Number(detail.record_date)).length, 2);
  for (const [was, after] of [explorer, detail].map((f) => [f, entryOf(r.manifest, f.path)])) {
    assert.deepEqual(after, { ...asListed(was), checked_at: now });
    assert.equal(shaOf(root, was.path), was.sha256);
  }
  // No other year, older or newest, was asked about at all (a missing recipient list aside). They are listed as left alone.
  const others = [...listed('usaspending_explorer'), ...listed('usaspending_state_detail')].filter((f) => f !== explorer && f !== detail);
  assert.deepEqual(r.notDue.map((x) => x.path).sort(), others.map((f) => f.path).sort());
  assert.deepEqual(net.asked.explorer.filter((b) => b.type !== 'recipient' && has(`usaspending_explorer/${b.filters.fy}.json`) && b.filters.fy !== explorer.record_date), []);
  assert.deepEqual(net.asked.detail.filter((d) => d.fy !== Number(detail.record_date)), []);
  assert.deepEqual(r.changed.filter((c) => /usaspending_(explorer|state_detail)/.test(c.source)), []);

  const text = summaryOf(SAVED_CHECKS, r).lines.join('\n');
  assert.ok(text.includes(`  Compared with the source: USAspending.gov, Spending Explorer, fiscal year ${explorer.record_date}. Unchanged: ${r.compared[0].detail}.`), text);
  assert.ok(text.includes(`  Compared with the source: USAspending.gov, awards within each state, fiscal year ${detail.record_date}. Unchanged: ${r.compared[1].detail}.`), text);

  // The next day it is the next older year's turn, not the same one again.
  const net2 = { states: 'whole' };
  const next = await run(root, net2, later(9));
  assert.deepEqual(next.compared.map((c) => [c.path, c.same]), [[inTurn('usaspending_explorer')[1].path, true], [inTurn('usaspending_state_detail')[1].path, true]]);
  assert.equal(net2.asked.explorer.filter((b) => b.type !== 'recipient' && has(`usaspending_explorer/${b.filters.fy}.json`)).length, 1 + PURPOSES(Number(inTurn('usaspending_explorer')[1].record_date)));
  assert.equal(net2.asked.detail.length, 2);
  assert.equal(entryOf(next.manifest, explorer.path).checked_at, now);
});

test('an older year that USAspending has corrected is found by the comparison and downloaded again', async () => {
  const root = await copyOfSaved();
  // An older year. If it has a recipient list USAspending does not return, the gap must still be recorded afterwards.
  const fy = EXPLORER_YEARS.find((y) => y < NEWEST_FY - 1 && UNAVAILABLE.some((k) => k.startsWith(`${y}/`))) ?? EXPLORER_YEARS[0];
  const paths = [`data/raw/usaspending_explorer/${fy}.json`, `data/raw/usaspending_state_detail/${fy}.json`];
  // It is this year's turn: it was last compared a month ago.
  await editManifest(root, (m) => { for (const f of m.files.filter((f) => paths.includes(f.path))) f.checked_at = later(-30); });
  // Since then USAspending has changed one program's amount by a cent, and one county's by a dollar. The cent is
  // also off the program's purpose and off one of its kinds of spending, as it would be: the levels add up.
  const program = saved(`usaspending_explorer/${fy}.json`).rows.findLast((r) => r.level === 'federal_account' && r.budget_function === '570');
  const purpose = saved(`usaspending_explorer/${fy}.json`).rows.find((r) => r.level === 'budget_function' && r.id === '570');
  const kind = saved(`usaspending_explorer/${fy}.json`).rows.find((r) => r.level === 'object_class' && r.budget_function === '570' && r.federal_account === program.id);
  const county = saved(`usaspending_state_detail/${fy}.json`).rows.find((r) => r.level === 'county' && r.fips === '15003');
  const less = (amount) => Math.round(amount * 100 - 1) / 100;
  const cent = less(program.amount), dollar = Math.round(county.amount * 100 + 100) / 100;
  const revised = (x) => (x === program ? { ...x, amount: cent } : x === purpose || x === kind ? { ...x, amount: less(x.amount) } : x);
  const net = {
    states: 'whole',
    explorer: (y, rows) => (y === fy ? rows.map(revised) : rows),
    detail: (y, rows) => (y === fy ? rows.map((r) => (r === county ? { ...r, amount: dollar } : r)) : rows),
  };
  const r = await run(root, net);
  assert.deepEqual(r.problems.filter((p) => paths.includes(p.path)).map((p) => p.message), []);
  assert.deepEqual(r.compared.map((c) => [c.path, c.same, c.downloaded]), paths.map((p) => [p, false, true]));
  assert.equal(r.compared[0].detail, `2 of ${saved(`usaspending_explorer/${fy}.json`).rows.filter((x) => x.level === 'budget_function' || x.level === 'federal_account').length} purposes and programs differ from the saved copy; the largest change is ${purpose.name} (purpose 570): ${purpose.amount} when saved, ${less(purpose.amount)} now`);
  assert.equal(r.compared[1].detail, `1 of ${saved(`usaspending_state_detail/${fy}.json`).rows.filter((x) => x.level === 'county' || x.level === 'contracts_total').length} county totals and state contracts totals differ from the saved copy; the largest change is ${county.name} (county 15003): ${county.amount} when saved, ${dollar} now`);
  // Both files now hold what USAspending says, are reported as revised, and carry this run's time.
  const [explorer, detail] = await Promise.all(paths.map((p) => fileOf(root, p)));
  assert.deepEqual(explorer.rows, saved(`usaspending_explorer/${fy}.json`).rows.map((x) => fresh(revised(x))));
  assert.deepEqual(detail.rows, saved(`usaspending_state_detail/${fy}.json`).rows.map((x) => (x === county ? { ...x, amount: dollar } : x)));
  assert.deepEqual(r.changed.filter((c) => paths.includes(c.path)).map((c) => c.kind), ['revised', 'revised']);
  for (const p of paths) assert.deepEqual([entryOf(r.manifest, p).downloaded_at, entryOf(r.manifest, p).changed_at, entryOf(r.manifest, p).checked_at], [NOW, NOW, NOW], p);
  // The answers the comparison had already got were not asked for a second time.
  assert.deepEqual([explorerAsked(net, fy, 'budget_function').length, explorerAsked(net, fy, 'federal_account').length], [1, PURPOSES(fy)]);
  assert.equal(detailAsked(net, fy).length, 2 + 51 * 3);
  // No other year was downloaded.
  assert.deepEqual(r.changed.filter((c) => /usaspending_(explorer|state_detail)/.test(c.path)).map((c) => c.path), paths);
  const text = summaryOf(SAVED_CHECKS, r).lines.join('\n');
  assert.ok(text.includes(`  Compared with the source: USAspending.gov, Spending Explorer, fiscal year ${fy}. Changed: ${r.compared[0].detail}. The year was downloaded again.`), text);
});

test('when an older year’s state totals come back revised, that year’s awards within states are compared in the same run', async () => {
  const root = await copyOfSaved();
  const fy = NEWEST_FY - 3;
  const totals = (y, rows) => (y === fy ? rows.map((x) => (x.shape_code === 'HI' ? { ...x, aggregated_amount: Math.round(x.aggregated_amount * 100 + 2839000) / 100 } : x)) : rows);
  // Nothing is a week old, so without the revision no year would be compared (see the first test).
  const net = { states: 'whole', totals };
  const r = await run(root, net);
  assert.deepEqual(r.changed.filter((c) => c.source === 'usaspending_states').map((c) => [c.record_date, c.kind]), [[String(fy), 'revised']]);
  assert.deepEqual(r.compared.map((c) => [c.path, c.same]), [[`data/raw/usaspending_state_detail/${fy}.json`, true]]);
  assert.equal(net.asked.detail.length, 2);
  // In this canned run the counties had not moved. When they have, the year is downloaded again (the test above).
  assert.equal(entryOf(r.manifest, `data/raw/usaspending_state_detail/${fy}.json`).checked_at, NOW);
});

test('the comparison itself: any amount, name, or row that differs is a difference; a short answer is refused', async () => {
  const fy = EXPLORER_YEARS.at(-2);
  const file = saved(`usaspending_explorer/${fy}.json`), awards = saved(`usaspending_state_detail/${fy}.json`);
  network({});
  assert.equal((await checkExplorer(file)).same, true);
  assert.equal((await checkStateDetail(fy, awards)).same, true);
  // A program's amount moves, and its purpose's total with it.
  const purpose = file.rows.find((r) => r.level === 'budget_function' && r.id === '050');
  const program = file.rows.find((r) => r.level === 'federal_account' && r.budget_function === '050');
  network({ explorer: (y, rows) => rows.map((r) => (r === purpose || r === program ? { ...r, amount: r.amount + 5 } : r)) });
  assert.match((await checkExplorer(file)).detail, /^2 of \d+ purposes and programs differ from the saved copy; the largest change is National Defense \(purpose 050\)/);
  // A purpose's total that its programs no longer add up to is not a change to save: one of the two answers is not whole.
  network({ explorer: (y, rows) => rows.map((r) => (r === purpose ? { ...r, amount: r.amount + 5 } : r)) });
  await assert.rejects(checkExplorer(file), (err) => err.message.startsWith(`USAspending's programs for the purpose, fiscal year ${fy}, add up to `) && err.message.endsWith('for "National Defense" itself. A list that does not add up is taken for cut off and is not saved'));
  // The same when a purpose's list of programs comes back with only its first three.
  const three = file.rows.filter((r) => r.level === 'federal_account' && r.budget_function === '050').slice(0, 3);
  network({ explorer: (y, rows) => rows.filter((r) => !(r.level === 'federal_account' && r.budget_function === '050') || three.includes(r)) });
  await assert.rejects(checkExplorer(file), (err) => /^USAspending's programs for the purpose, fiscal year \d+, add up to -?\d+\.\d\d, but it gives -?\d+\.\d\d for "National Defense" itself\./.test(err.message));
  // A program appears that the saved copy does not have, and one it has is gone.
  const first = file.rows.find((r) => r.level === 'federal_account');
  network({ explorer: (y, rows) => rows.flatMap((r) => (r === first ? [{ ...r, id: 'new', name: 'A new account' }] : [r])) });
  const swapped = await checkExplorer(file);
  assert.equal(swapped.same, false);
  assert.match(swapped.detail, /^2 of \d+ purposes and programs differ/);
  // A finished year does not lose a purpose: an answer without one, even one with no money in it, is a short answer.
  const empty = file.rows.find((r) => r.level === 'budget_function' && r.id && r.amount === 0);
  assert.ok(empty, 'the saved year has a purpose with no amount');
  network({ explorer: (y, rows) => rows.filter((r) => r !== empty) });
  await assert.rejects(checkExplorer(file), (err) => err.message === `USAspending answered without 1 purpose(s) that the saved copy of fiscal year ${fy} has (purpose ${empty.id}), so the saved copy could not be compared with it`);
  // A state's contracts total moves.
  const texas = awards.rows.find((r) => r.level === 'contracts_total' && r.state === 'TX');
  network({ detail: (y, rows) => rows.map((r) => (r === texas ? { ...r, amount: r.amount - 17381.41 } : r)) });
  assert.match((await checkStateDetail(fy, awards)).detail, /the largest change is Texas \(contracts in TX\)/);
  // Five counties is a cut-off answer, not three thousand counties that vanished.
  network({ detail: (y, rows) => rows.filter((r) => r.level !== 'county').concat(rows.filter((r) => r.level === 'county').slice(0, 5)) });
  await assert.rejects(checkStateDetail(fy, awards), /USAspending answered with 5 counties for fiscal year \d+ \(at least 3000 expected\), so the saved copy could not be compared with it/);
  // Nor does a finished year lose one county, or one territory's contracts: that too is refused, not taken for a change.
  const county = awards.rows.findLast((r) => r.level === 'county'), territory = awards.rows.find((r) => r.level === 'contracts_total' && !STATES.includes(r.state));
  const compared = awards.rows.filter((r) => r.level === 'county' || r.level === 'contracts_total').length;
  network({ detail: (y, rows) => rows.filter((r) => r !== county && r !== territory) });
  await assert.rejects(checkStateDetail(fy, awards), (err) => err.message === `USAspending answered without 2 of the ${compared} county totals and state contracts totals that the saved copy of fiscal year ${fy} has (county ${county.fips}, contracts in ${territory.state}), so the saved copy could not be compared with it`);
});

test('a finished year of USAspending detail that comes back without an entry it had is refused when it is downloaded again; a year in progress is saved as it comes', async () => {
  const root = await copyOfSaved();
  // A week on, the two newest years are downloaded again. Which of them are over depends on the month. From
  // the October statement to the August one the newest year is in progress and the one before it is over.
  // While the newest saved statement is a September one (about a month every autumn), both are over.
  const over = (fy) => SEPTEMBERS.includes(`${fy}-09-30`);
  const recent = [NEWEST_FY, NEWEST_FY - 1], finished = recent.filter(over), running = recent.filter((fy) => !over(fy));
  assert.ok(over(NEWEST_FY - 1), 'the year before the newest has its September statement');
  const path = (source, fy) => `data/raw/${source}/${fy}.json`;
  // In both years USAspending answers with five programs for Texas where there were forty. And each of those
  // years that the Spending Explorer has in full (quarter 4) answers without a purpose that has no money, so
  // that every sum still adds up.
  const texas = (rows) => rows.filter((x) => x.level === 'program' && x.state === 'TX');
  const short = (rows) => rows.filter((r) => !(r.level === 'program' && r.state === 'TX') || texas(rows).indexOf(r) < 5);
  const full = RECENT('usaspending_explorer').map((f) => Number(f.record_date)).filter((fy) => saved(`usaspending_explorer/${fy}.json`).request.filters.quarter === '4');
  const empty = new Map(full.map((fy) => [fy, saved(`usaspending_explorer/${fy}.json`).rows.find((r) => r.level === 'budget_function' && r.id && r.amount === 0)]));
  assert.ok(full.length >= 1 && [...empty.values()].every(Boolean), 'a recent year of the Spending Explorer is saved in full, with a purpose that has no money');
  const net = { states: 'whole', detail: (y, rows) => short(rows), explorer: (y, rows) => rows.filter((r) => r !== empty.get(y)) };
  const r = await run(root, net, later(8));

  // Awards within states, asked newest first. A year that is over is refused. After a refusal the downloader
  // stops asking USAspending for awards in that run, so a second finished year is reported as not asked for.
  const refused = finished.map((fy, i) => {
    const p = r.problems.find((x) => x.path === path('usaspending_state_detail', fy));
    const programs = texas(saved(`usaspending_state_detail/${fy}.json`).rows).length;
    if (i === 0) assert.match(p.message, new RegExp(`^The answer has \\d+ rows and lacks ${programs - 5} entries that the saved copy, ${p.path}, has \\(programs for TX, number 6, programs for TX, number 7, .*\\)\\. An answer that has lost an entry is taken for a cut-off answer, so the saved copy is kept\\. Delete it to accept the answer\\.$`));
    else assert.equal(p.message, 'not asked for, because USAspending had not answered in full earlier in this run');
    return p;
  });
  // The Spending Explorer: each year saved in full is refused for the purpose it has lost.
  for (const fy of full) {
    const p = r.problems.find((x) => x.path === path('usaspending_explorer', fy));
    assert.match(p.message, new RegExp(`^The answer has \\d+ rows and lacks 1 entry that the saved copy, ${p.path}, has \\(purpose ${empty.get(fy).id}\\)\\.`));
    refused.push(p);
  }
  // Every one of those files is kept as it was, and reported.
  assert.equal(refused.length, finished.length + full.length);
  for (const p of refused) {
    assert.equal(p.kept_previous, true);
    assert.equal(shaOf(root, p.path), entryOf(MANIFEST, p.path).sha256, p.path);
    assert.deepEqual(entryOf(r.manifest, p.path), asListed(entryOf(MANIFEST, p.path)));
  }
  // A year in progress, asked first, is saved as USAspending gave it: its lists can still grow and shrink.
  for (const fy of running) assert.equal(texas((await fileOf(root, path('usaspending_state_detail', fy))).rows).length, 5, `${fy}`);
  assert.deepEqual(r.changed.filter((c) => c.source === 'usaspending_state_detail').map((c) => [c.record_date, c.kind]), running.map((fy) => [String(fy), 'revised']));
  assert.match(summaryOf(SAVED_CHECKS, r).lines.at(-1), /^Finished\. No check that ran failed, but not every source could be refreshed/);
});

test('a saved year of the Spending Explorer is never replaced by an earlier quarter of the same year', async () => {
  const root = await copyOfSaved();
  // A week on, the newest years are downloaded again. Take the one saved through the latest quarter.
  const quarterOf = (f) => saved(`usaspending_explorer/${f.record_date}.json`).request.filters.quarter;
  const [year] = RECENT('usaspending_explorer').slice().sort((a, b) => quarterOf(b).localeCompare(quarterOf(a)));
  const fy = Number(year.record_date), quarter = quarterOf(year);
  assert.ok(quarter > '1', 'the year is saved through a quarter that has an earlier one');
  // Today USAspending answers HTTP 400 for that quarter and any later one, as it does for a period it has
  // not published, and would answer for the quarters before.
  const net = { states: 'whole', unpublished: (y, q) => y === fy && q >= quarter };
  const r = await run(root, net, later(8));
  // Only the saved quarter and the later ones were asked for. No earlier quarter was, and nothing beneath one.
  assert.deepEqual(explorerAsked(net, fy).map((b) => [b.type, b.filters.quarter]), ['4', '3', '2', '1'].filter((q) => q >= quarter).map((q) => ['budget_function', q]));
  const p = r.problems.find((x) => x.path === year.path);
  assert.equal(p.message, `USAspending says quarter ${quarter} of this fiscal year${quarter === '4' ? ' is' : ' and the quarters after it are'} not published, although the saved copy runs through quarter ${quarter}. An earlier quarter is not put in its place, so the saved copy is kept`);
  assert.equal(p.kept_previous, true);
  // The saved year is what it was, on disk and in the manifest.
  assert.equal(shaOf(root, year.path), year.sha256);
  assert.deepEqual(entryOf(r.manifest, year.path), asListed(year));
  assert.deepEqual(r.changed.filter((c) => c.path === year.path), []);
});

test('an answer refused once is reported; refused again in the next run it fails the run; a source that does not answer never does', async () => {
  const root = await copyOfSaved();
  // Two older years of the Spending Explorer are due to be compared. USAspending answers for the first
  // without one of its purposes (one with no money, so every sum still adds up), which is refused.
  const [first, second] = inTurn('usaspending_explorer'), fy = Number(first.record_date);
  await openGaps(root, EXPLORER_YEARS[0], 1); // so that at least one recipient list is waiting to be asked for again
  await editManifest(root, (m) => { entryOf(m, first.path).checked_at = later(-30); entryOf(m, second.path).checked_at = later(-20); });
  const empty = saved(`usaspending_explorer/${fy}.json`).rows.find((x) => x.level === 'budget_function' && x.id && x.amount === 0);
  const short = () => ({ states: 'whole', explorer: (y, rows) => rows.filter((x) => x !== empty) });
  const one = await run(root, short());
  const refusal = one.problems.find((p) => p.path === first.path);
  assert.equal(refusal.message, `USAspending answered without 1 purpose(s) that the saved copy of fiscal year ${fy} has (purpose ${empty.id}), so the saved copy could not be compared with it`);
  // It is marked as a refusal, with the run it began in. A source that did not answer (the canned Census Bureau) is not.
  assert.deepEqual([refusal.kept_previous, refusal.refused_since], [true, NOW]);
  assert.deepEqual(one.problems.filter((p) => p !== refusal).map((p) => [p.source, p.record_date, 'refused_since' in p]), ROUTINE.map(([source, date]) => [source, date, false]));
  // Once is not a failure. The last line says not everything was refreshed.
  const s1 = summaryOf(SAVED_CHECKS, one);
  assert.equal(s1.failed, false);
  assert.match(s1.lines.at(-1), /^Finished\. No check that ran failed, but not every source could be refreshed/);
  // No missing recipient list was asked for in that run, and the reason given is the true one: not that USAspending failed.
  assert.ok(one.retried.waiting >= 1);
  assert.deepEqual(one.retried.tried, []);
  assert.ok(s1.lines.some((l) => new RegExp(`^  Recipient lists: \\d+ lists? USAspending did not return earlier (was|were) saved as unavailable\\. None was asked for again, because the Spending Explorer could not be refreshed earlier in this run \\(fiscal year ${fy}; see below\\)\\.$`).test(l)), s1.lines.join('\n'));

  // The next day the same answer comes. The refused year has kept its turn, so the other year that is due
  // is still not compared, and this would go on. Now the run fails, and its last line says what needs a person.
  const two = await run(root, short(), later(1, NOW));
  assert.equal(two.problems.find((p) => p.path === first.path).refused_since, NOW);
  assert.deepEqual([...one.compared, ...two.compared], []);
  const s2 = summaryOf(SAVED_CHECKS, two);
  assert.equal(s2.failed, true);
  assert.equal(s2.lines.at(-1), `Finished with failures: an answer was refused in two runs running, so a person has to look at the source: USAspending.gov, Spending Explorer (${fy}). Run "opengov report" for details.`);
  assert.ok(s2.lines.includes(`    The answer was refused in the run before as well (first refused ${NOW.slice(0, 10)}). Look at the source. If it has really withdrawn what is missing, delete the saved file to accept its answer. While a year is refused, no older year of this source is compared with USAspending.`), s2.lines.join('\n'));

  // When the whole answer comes back, the year is compared, the mark is gone, and the run passes again.
  const three = await run(root, { states: 'whole' }, later(2, NOW));
  assert.deepEqual(three.compared.map((c) => [c.path, c.same]), [[first.path, true]]);
  assert.deepEqual(three.problems.filter((p) => 'refused_since' in p), []);
  assert.equal(summaryOf(SAVED_CHECKS, three).failed, false);

  // A source that does not answer, two runs running, is not a refusal and does not fail the run: the saved
  // copy stands in, and the next run asks again.
  const other = await copyOfSaved();
  await run(other, { states: 'down' });
  const down = await run(other, { states: 'down' }, later(1, NOW));
  assert.equal(down.problems.filter((p) => p.source === 'usaspending_states').length, STATE_FILES.length);
  assert.deepEqual(down.problems.filter((p) => 'refused_since' in p), []);
  assert.equal(summaryOf(SAVED_CHECKS, down).failed, false);

  // Nor is a year that was not asked for because the answer before it in the same run was refused. Here the
  // two newest years of awards within states are due, and USAspending answers the first with no counties.
  const third = await copyOfSaved();
  await editManifest(third, (m) => { for (const f of RECENT('usaspending_state_detail')) entryOf(m, f.path).checked_at = later(-8); });
  const cut = await run(third, { states: 'whole', detail: (y, rows) => rows.filter((x) => x.level !== 'county') });
  assert.deepEqual(cut.problems.filter((p) => p.source === 'usaspending_state_detail').map((p) => [p.record_date, p.message.startsWith('not asked for'), 'refused_since' in p]), [[String(NEWEST_FY), false, true], [String(NEWEST_FY - 1), true, false]]);
});

// --- Recipient lists USAspending fails to return ---

/**
 * Take `count` recipient lists out of one saved year of a temporary project, leaving the gap the downloader
 * records when USAspending does not return a list. The lists are the year's first ones with recipients.
 * Returns their keys, in the order they take their turn. The project's own saved file still has them, so
 * the canned network can return any of them "today".
 */
async function openGaps(root, fy, count) {
  const path = `data/raw/usaspending_explorer/${fy}.json`, file = await fileOf(root, path);
  const taken = file.rows.filter((r) => r.level === 'recipient_summary' && r.recipient_count > LIMITS_KEPT).slice(0, count);
  assert.equal(taken.length, count);
  const keys = taken.map((r) => listKey(fy, r));
  const rows = file.rows.flatMap((r) => {
    if (!keys.includes(listKey(fy, r)) || !['recipient', 'recipient_summary'].includes(r.level)) return [r];
    return r.level === 'recipient_summary' ? [{ level: 'recipient_unavailable', budget_function: r.budget_function, federal_account: r.federal_account, object_class: r.object_class, name: 'USAspending.gov did not return this list' }] : [];
  });
  const text = JSON.stringify({ ...file, rows }, null, 1) + '\n';
  await writeFile(join(root, path), text);
  await editManifest(root, (m) => Object.assign(entryOf(m, path), { rows: rows.length, sha256: createHash('sha256').update(text).digest('hex') }));
  return keys.sort();
}
const LIMITS_KEPT = 15;
/** Every recipient list a temporary project's saved years lack, in the order they take their turn. */
const gapsIn = async (root) => (await Promise.all(EXPLORER_YEARS.map(async (fy) => (await fileOf(root, `data/raw/usaspending_explorer/${fy}.json`)).rows.filter((r) => r.level === 'recipient_unavailable').map((r) => listKey(fy, r))))).flat().sort();

test('a recipient list saved as unavailable is asked for again on later runs, a few per run in turn, and takes its place when it comes back', async () => {
  const root = await copyOfSaved();
  // The earliest saved year lacks nine lists more than it really does, so there are at least two turns' worth, and they come first.
  const fy = EXPLORER_YEARS[0], path = `data/raw/usaspending_explorer/${fy}.json`, whole = saved(`usaspending_explorer/${fy}.json`);
  const opened = await openGaps(root, fy, 2 * RETRY.lists_per_run + 1);
  const gaps = await gapsIn(root);
  assert.deepEqual(gaps.slice(0, opened.length), opened);
  assert.equal(gaps.length, UNAVAILABLE.length + opened.length);
  const before = await fileOf(root, path), wasEntry = entryOf(await manifestOf(root), path);
  // USAspending returns one of them today, the third in line, as it is saved in the project. The others get HTTP 502.
  const key = gaps[2], [, budget_function, federal_account, object_class] = key.split('/');
  const where = (r) => listKey(fy, r) === key;
  const list = whole.rows.filter((r) => ['recipient', 'recipient_summary'].includes(r.level) && where(r)), total = list.at(-1);
  assert.ok(total.recipient_count > list.length - 1, 'more recipients than are kept');
  const kind = async () => Object.values((await compute(root)).detail.find((d) => d.fiscal_year === fy).functions).flatMap((f) => f.programs).filter((p) => String(p.id) === federal_account).flatMap((p) => p.buys).find((b) => b.id === object_class);
  const old = await kind();
  assert.deepEqual([old.recipients, old.recipients_unavailable], [null, true]);

  const net = { states: 'whole', failing: opened.filter((k) => k !== key) };
  const r = await run(root, net);
  // Four lists were asked for, each at most twice, and nothing else about any saved year.
  const turn = gaps.slice(0, RETRY.lists_per_run);
  assert.deepEqual(r.retried.tried.map((t) => [listKey(t.record_date, t), t.obtained]), turn.map((k) => [k, k === key]));
  assert.equal(r.retried.waiting, gaps.length);
  const asked = net.asked.explorer.filter((b) => has(`usaspending_explorer/${b.filters.fy}.json`));
  assert.ok(asked.every((b) => b.type === 'recipient'));
  assert.equal(asked.length, (turn.length - 1) * RETRY.attempts + 1);
  assert.deepEqual(asked.find((b) => listKey(b.filters.fy, b.filters) === key), { type: 'recipient', filters: { fy: String(fy), quarter: whole.request.filters.quarter, budget_function, federal_account, object_class } });

  // The gap is replaced, in the same place, by the largest recipients and a summary of all of them, dated. Every other row is as it was.
  const file = await fileOf(root, path);
  const at = before.rows.findIndex((x) => x.level === 'recipient_unavailable' && where(x));
  assert.deepEqual(file.rows, [...before.rows.slice(0, at), ...list.slice(0, -1), { ...total, downloaded_at: NOW }, ...before.rows.slice(at + 1)]);
  assert.deepEqual(file.request, before.request);
  assert.match(file.labels.downloaded_at, /when that one list was downloaded/);
  // It is reported as a list filled in, not as a revision by the publisher, and the file keeps its own download time.
  assert.deepEqual(r.changed.filter((c) => c.source === 'usaspending_explorer'), [{ path, source: 'usaspending_explorer', record_date: String(fy), kind: 'filled' }]);
  const entry = entryOf(r.manifest, path);
  assert.deepEqual([entry.downloaded_at, entry.changed_at, entry.rows], [downloadedAt(MANIFEST, wasEntry), NOW, wasEntry.rows + list.length - 1]);
  assert.equal(await buildAccepts(root), MANIFEST.files.length);
  // The site's file for that year now has the list, dated, where it said the list was unavailable.
  const now = await kind();
  assert.deepEqual([now.recipients.count, now.recipients.total, now.recipients.largest.length, now.recipients.downloaded_at, now.recipients_unavailable], [total.recipient_count, total.amount, list.length - 1, NOW, false]);

  const s = summaryOf(SAVED_CHECKS, r);
  assert.ok(s.lines.includes(`  Recipient lists: ${gaps.length} lists USAspending did not return earlier were saved as unavailable. ${turn.length} asked for again, 1 obtained (fiscal year ${fy}, account ${federal_account}, class ${object_class}); the others take their turn on later runs.`), s.lines.join('\n'));
  // (The canned Census Bureau is down, which is its own sentence; without that, the last line counts the lists still missing.)
  assert.match(summaryOf(SAVED_CHECKS, { ...r, problems: [] }).lines.at(-1), new RegExp(`^Finished\\. Every source that was due was downloaded in full, except ${gaps.length - 1} recipient lists USAspending still does not return`));

  // The next run takes the next four in line. The list that was obtained is no longer one of them.
  assert.equal(r.manifest.recipient_lists_tried_through, turn.at(-1));
  const next = await run(root, { states: 'whole', failing: opened }, later(1, NOW));
  assert.deepEqual(next.retried.tried.map((t) => listKey(t.record_date, t)), gaps.slice(RETRY.lists_per_run, 2 * RETRY.lists_per_run));
  assert.equal(next.retried.waiting, gaps.length - 1);
  assert.ok(next.retried.tried.every((t) => !t.obtained));
  assert.deepEqual(next.changed.filter((c) => c.source === 'usaspending_explorer'), []);
  assert.deepEqual((await fileOf(root, path)).rows, file.rows);
  // Nor does either of the file's times move. Its figures stay as old as they were, older than the file
  // itself, which last changed when the list was put in.
  const settled = entryOf(next.manifest, path);
  assert.deepEqual([settled.downloaded_at, settled.changed_at], [entry.downloaded_at, NOW]);
  assert.ok(settled.downloaded_at < settled.changed_at);
});

test('the turn goes round: after the last missing list comes the first again', async () => {
  const root = await copyOfSaved();
  const opened = await openGaps(root, EXPLORER_YEARS[0], RETRY.lists_per_run + 2);
  const gaps = await gapsIn(root);
  await editManifest(root, (m) => { m.recipient_lists_tried_through = gaps.at(-2); });
  const r = await run(root, { states: 'whole', failing: opened });
  assert.deepEqual(r.retried.tried.map((t) => listKey(t.record_date, t)), [gaps.at(-1), ...gaps.slice(0, RETRY.lists_per_run - 1)]);
  assert.equal(r.manifest.recipient_lists_tried_through, gaps[RETRY.lists_per_run - 2]);
  // A list that was tried last time and has since been obtained leaves no hole in the order: the turn starts after where it was.
  await editManifest(root, (m) => { m.recipient_lists_tried_through = `${gaps[1]}0`; });
  const after = await run(root, { states: 'whole', failing: opened }, later(1, NOW));
  assert.deepEqual(after.retried.tried.map((t) => listKey(t.record_date, t)), gaps.slice(2, 2 + RETRY.lists_per_run));
});

test('downloading a year again never puts a failure in the place of a recipient list that was saved', async () => {
  const fy = EXPLORER_YEARS.at(-1), file = saved(`usaspending_explorer/${fy}.json`);
  const summaries = file.rows.filter((r) => r.level === 'recipient_summary' && r.recipient_count > 0);
  const failing = [summaries[0], summaries.at(-1)].map((r) => listKey(fy, r));
  const gaps = file.rows.filter((r) => r.level === 'recipient_unavailable').length;
  const previous = { ...file, downloaded_at: '2026-11-28T21:23:40.662Z' };

  // With the saved copy at hand, the two lists USAspending fails on today are kept, each marked with the earlier download.
  network({ failing });
  const log = [];
  const got = await fetchExplorer(fy, (line) => log.push(line), { previous });
  assert.deepEqual([got.kept, got.unavailable], [2, gaps]);
  assert.deepEqual(got.rows, file.rows.map((r) => (r.level === 'recipient_summary' && failing.includes(listKey(fy, r)) ? { ...r, downloaded_at: r.downloaded_at ?? previous.downloaded_at } : fresh(r))));
  assert.ok(log.some((l) => l.includes(`USAspending did not return ${2 + gaps} recipient list(s): 2 kept from the copy saved earlier, ${gaps} recorded as unavailable`)), log.join('\n'));
  // Kept a second time, a list still says when it was really downloaded, not when it was last kept.
  const again = await fetchExplorer(fy, () => {}, { previous: { ...file, rows: got.rows, downloaded_at: '2026-12-06T00:00:00.000Z' } });
  assert.deepEqual(again.rows, got.rows);
  // When USAspending returns it again, the list is this download's and the mark is gone.
  network({});
  assert.deepEqual((await fetchExplorer(fy, () => {}, { previous: { ...file, rows: got.rows, downloaded_at: '2026-12-06T00:00:00.000Z' } })).rows, file.rows.map(fresh));

  // Without a saved copy there is nothing to keep, and the gap is recorded: what used to happen on every refresh.
  network({ failing });
  const bare = await fetchExplorer(fy);
  assert.deepEqual([bare.kept, bare.unavailable], [0, 2 + gaps]);
  assert.deepEqual(bare.rows.filter((r) => r.level === 'recipient_unavailable').map((r) => listKey(fy, r)).sort(), [...failing, ...file.rows.filter((r) => r.level === 'recipient_unavailable').map((r) => listKey(fy, r))].sort());
  // A saved copy of a different quarter holds different amounts, so its lists cannot stand in.
  const quarter = await fetchExplorer(fy, () => {}, { previous: { ...previous, request: { ...file.request, filters: { ...file.request.filters, quarter: '3' } } } });
  assert.deepEqual([quarter.kept, quarter.unavailable], [0, 2 + gaps]);
});

// --- The two USAspending downloaders, on their own ---

const explorerRows = saved('usaspending_explorer/2026.json').rows;
const detailRows = saved('usaspending_state_detail/2026.json').rows;

test('a list of programs that is empty or does not add up to its purpose is refused, not saved; so is a program’s kinds of spending', async () => {
  const of = (level, match = {}) => explorerRows.filter((r) => r.level === level && Object.entries(match).every(([k, v]) => r[k] === v));
  // Code 570 is Medicare, the largest purpose by obligations; its largest program is the one whose kinds of spending are cut below.
  const medicare = of('budget_function', { id: '570' })[0], largest = of('federal_account', { budget_function: '570' })[0];
  assert.ok(of('object_class', { budget_function: '570', federal_account: largest.id }).length >= 2);
  const answer = ({ emptyFor = null, shortFor = null, oneKindFor = null }) => async (url, init) => {
    const b = JSON.parse(init.body), f = b.filters;
    if (b.type === 'budget_function') return json({ end_date: '2026-09-30T00:00:00Z', results: of('budget_function').map(({ id, code, name, amount }) => ({ id, code, name, amount })) });
    if (b.type === 'federal_account') {
      const programs = of('federal_account', { budget_function: f.budget_function }).map(({ id, code, account_number, name, amount }) => ({ id, code, account_number, name, amount }));
      return json({ results: f.budget_function === emptyFor ? [] : f.budget_function === shortFor ? programs.slice(0, 3) : programs });
    }
    if (b.type === 'object_class') {
      const kinds = of('object_class', { budget_function: f.budget_function, federal_account: f.federal_account }).map(({ id, code, name, amount }) => ({ id, code, name, amount }));
      return json({ results: f.federal_account === oneKindFor ? kinds.slice(0, 1) : kinds });
    }
    return json({ total: 0, results: [] });
  };
  globalThis.fetch = answer({ emptyFor: '570' });
  await assert.rejects(fetchExplorer(2026), (err) => err.message.startsWith(`USAspending returned no programs for "${medicare.name}", fiscal year 2026, although the purpose has an amount (${medicare.amount})`));
  // Three programs where there were many: they do not add up to what USAspending gives for the purpose.
  globalThis.fetch = answer({ shortFor: '570' });
  await assert.rejects(fetchExplorer(2026), (err) => /^USAspending's programs for the purpose, fiscal year 2026, add up to \d+\.\d\d, but it gives \d+\.\d\d for "Medicare" itself\. A list that does not add up is taken for cut off and is not saved$/.test(err.message));
  // One kind of spending where the program has several.
  globalThis.fetch = answer({ oneKindFor: largest.id });
  await assert.rejects(fetchExplorer(2026), (err) => err.message.startsWith("USAspending's kinds of spending for the program, fiscal year 2026, add up to ") && err.message.endsWith(`for "${largest.name}" itself. A list that does not add up is taken for cut off and is not saved`));
  // Whole answers are saved: every purpose, program, and kind of spending, as they came.
  globalThis.fetch = answer({});
  const whole = await fetchExplorer(2026);
  for (const level of ['budget_function', 'federal_account', 'object_class']) assert.deepEqual(whole.rows.filter((r) => r.level === level), of(level));
});

test('empty lists for one state, or a short county list, are refused, not saved', async () => {
  const answer = ({ emptyFor = null, counties = Infinity }) => async (url, init) => {
    const u = new URL(String(url)), b = JSON.parse(init.body), of = (level) => detailRows.filter((r) => r.level === level);
    if (u.pathname.endsWith('/spending_by_geography/')) {
      return json({ results: b.geo_layer === 'county' ? of('county').slice(0, counties).map((r) => ({ shape_code: r.fips, display_name: r.name, aggregated_amount: r.amount, population: r.population, per_capita: r.per_capita })) : of('contracts_total').map((r) => ({ shape_code: r.state, display_name: r.name, aggregated_amount: r.amount })) });
    }
    const state = b.filters.place_of_performance_locations[0].state;
    const level = u.pathname.includes('cfda') ? 'program' : u.pathname.includes('awarding_agency') ? 'contract_agency' : 'contract_recipient';
    return json({ results: state === emptyFor ? [] : of(level).filter((r) => r.state === state).map(({ code, name, amount }) => ({ code, name, amount })) });
  };
  globalThis.fetch = answer({ emptyFor: 'TX' });
  await assert.rejects(fetchStateDetail(2026, ['CA', 'TX']), /USAspending's answer for fiscal year 2026 is incomplete: no programs for TX; no contract agencies for TX; no contract recipients for TX/);
  globalThis.fetch = answer({ counties: 5 });
  await assert.rejects(fetchStateDetail(2026, ['CA', 'TX']), /incomplete: only 5 counties \(at least 3000 expected\); no counties for CA, TX/);
  globalThis.fetch = answer({});
  const whole = await fetchStateDetail(2026, ['CA', 'TX']);
  assert.equal(whole.rows.filter((r) => r.level === 'program' && r.state === 'TX').length, 40);
});
