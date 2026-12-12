// The real downloader, against the canned network, for OMB's pinned edition (see "OMB" in src/fetch.mjs and src/omb.mjs):
// the Historical Tables from GovInfo and the Public Budget Database from whitehouse.gov, each downloaded only when it is
// not saved intact, and the two probes for a newer edition. (A file of its own so that it runs beside the other
// downloader tests.)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { OMB_EDITION, OMB_FILES } from '../src/sources.mjs';
import { readSheet } from '../src/xlsx.mjs';
import { databaseColumns, letter, nextEditionZip, HISTORICAL_TABLES_PAGE } from '../src/omb.mjs';
import { ENTRY } from '../src/validate.mjs';
import { saved, copyOfSaved, rawOf, exportOf, run, entryOf, manifestOf, summaryOf, SAVED_CHECKS, routine, OMB_SAVED, MANIFEST } from './fetch-harness.mjs';
import { workbookOf } from './workbook.mjs';

const E = OMB_EDITION;
// The pinned edition's twelve files. Once the pin has moved, the files of the edition before are saved and kept too.
const skip = OMB_SAVED.filter((f) => f.record_date.startsWith(`${E}-`)).length === 12 ? false : 'the pinned edition of OMB\'s files is not saved';
const keptOf = (source) => OMB_SAVED.filter((f) => f.source === source).length;
const TABLE = (t) => `data/raw/omb_historical_tables/${E}-${t}.json`;
const DB = (k) => `data/raw/omb_budget_database/${E}-${k}.json`;
const ownProblems = (r) => r.problems.filter((p) => !routine(p));
const PROBES = [nextEditionZip(E + 1), HISTORICAL_TABLES_PAGE];
/** A copy of the saved downloads with these files of the pinned edition gone from the disk (the manifest still lists them). */
async function without(...paths) {
  const root = await copyOfSaved();
  for (const p of paths) await rm(join(root, p));
  return root;
}

test('a made-up workbook is read back as the rows it was made from', { skip }, () => {
  // (The canned network answers each OMB file with a workbook made from its saved rows; reading it must give them back.)
  for (const f of OMB_SAVED.filter((f) => f.source === 'omb_historical_tables')) {
    const rows = saved(f.path.replace('data/raw/', '')).rows;
    assert.deepEqual(readSheet(workbookOf(rows)).map((r) => ({ line: r.row, cells: r.cells })), rows, f.path);
  }
});

test('a run keeps every file of the pinned edition as it is, asks only the two probes, and finds no newer edition', { skip }, async () => {
  const root = await copyOfSaved();
  const raw = rawOf(root);
  const net = { states: 'whole' };
  const r = await run(root, net);
  assert.deepEqual(net.asked.omb, PROBES);
  for (const f of OMB_SAVED) {
    assert.ok(r.kept.some((k) => k.path === f.path), f.path);
    assert.deepEqual([entryOf(r.manifest, f.path).sha256, entryOf(r.manifest, f.path).checked_at], [f.sha256, MANIFEST.files.find((x) => x.path === f.path).checked_at], f.path);
  }
  assert.deepEqual(r.newer, []);
  assert.deepEqual(ownProblems(r), []);
  assert.deepEqual(rawOf(root), raw);
  assert.match(summaryOf(SAVED_CHECKS, r).lines.join('\n'), new RegExp(`Kept as saved: ${keptOf('omb_historical_tables')} files of OMB Historical Tables \\(earlier releases or a pinned edition; they are not asked for again\\)\\.\\n {2}Kept as saved: ${keptOf('omb_budget_database')} files of OMB Public Budget Database`));
});

test('a newer edition seen by either probe is reported, and changes nothing saved or built', { skip }, async () => {
  const quiet = await copyOfSaved();
  await run(quiet, { states: 'whole' });
  const root = await copyOfSaved();
  const net = { states: 'whole', omb: { newer: true } };
  const r = await run(root, net);
  assert.deepEqual(net.asked.omb, PROBES);
  assert.equal(r.newer.length, 2);
  for (const n of r.newer) {
    assert.equal(n.source, 'omb_historical_tables');
    assert.match(n.message, new RegExp(`Budget for Fiscal Year ${E + 1} .*OpenGov shows the Budget for Fiscal Year ${E} until OMB_EDITION in src/sources\\.mjs is moved`));
  }
  assert.deepEqual(rawOf(root), rawOf(quiet));
  assert.deepEqual((await exportOf(root)).files, (await exportOf(quiet)).files);
  const summary = summaryOf(SAVED_CHECKS, r);
  assert.equal(summary.lines.filter((l) => l.startsWith('  Newer edition published: ')).length, 2);
  assert.equal(summary.failed, false);
});

test('the probes going unanswered is not a problem: nothing is reported as not refreshed', { skip }, async () => {
  const root = await copyOfSaved();
  const r = await run(root, { states: 'whole', omb: { down: true } });
  assert.deepEqual([r.newer, ownProblems(r)], [[], []]);
  assert.equal(r.log.filter((l) => l.includes('could not look for a newer OMB edition (this is not counted as a problem)')).length, 2);
});

test('a file of the pinned edition that is missing is downloaded again, row for row as published', { skip }, async () => {
  const root = await without(TABLE('3.1'), DB('receipts'));
  const net = { states: 'whole' };
  const r = await run(root, net);
  assert.deepEqual(net.asked.omb, [OMB_FILES[E].tables['3.1'], OMB_FILES[E].database.receipts, ...PROBES]);
  for (const [path, url] of [[TABLE('3.1'), OMB_FILES[E].tables['3.1']], [DB('receipts'), OMB_FILES[E].database.receipts]]) {
    const file = JSON.parse(readFileSync(join(root, path), 'utf8'));
    assert.deepEqual(file.rows, saved(path.replace('data/raw/', '')).rows, path);
    assert.deepEqual([file.url, file.request.url, file.request.edition, file.record_date], [url, url, E, path.split('/').at(-1).replace('.json', '')]);
    assert.ok(!r.kept.some((k) => k.path === path));
  }
  assert.deepEqual(ownProblems(r), []);
});

test('GovInfo\'s redirect for a file it does not have, a web page, or another table at the address is refused, and nothing of it saved', { skip }, async () => {
  const root = await without(TABLE('3.1'), TABLE('1.1'), TABLE('1.2'));
  const raw = rawOf(root);
  const r = await run(root, { states: 'whole', omb: { redirect: ['3.1'], html: ['1.1'], swap: { '1.2': '1.1' } } });
  const p = Object.fromEntries(ownProblems(r).map((x) => [x.record_date, x]));
  assert.deepEqual(Object.keys(p).sort(), [`${E}-1.1`, `${E}-1.2`, `${E}-3.1`]);
  assert.match(p[`${E}-3.1`].message, /GovInfo answered with a redirect \(HTTP 302 to https:\/\/www\.govinfo\.gov\/error\), which is how it answers for a file it does not have/);
  assert.match(p[`${E}-1.1`].message, /GovInfo answered with "text\/html; charset=utf-8", not an Excel workbook/);
  assert.match(p[`${E}-1.2`].message, /cell A1 reads "Table 1\.1 - .*", not "Table 1\.2 - \.\.\."\. GovInfo numbers its files by their place in the volume/);
  // Each is an answer that came and was refused (so a second run refusing it again fails), and none is saved.
  for (const x of Object.values(p)) assert.deepEqual([x.kept_previous, x.refused_since, x.source], [false, r.manifest.fetched_at, 'omb_historical_tables']);
  assert.deepEqual(rawOf(root), raw);
  for (const t of ['1.1', '1.2', '3.1']) assert.ok(!existsSync(join(root, TABLE(t))) && !entryOf(r.manifest, TABLE(t)), t);
  // Without every table, history.json is not written, and every check of OMB is recorded once as not run, saying which.
  const { data } = await exportOf(root);
  assert.equal(data.history, null);
  const notRun = data.validations.filter((v) => /omb/.test(v.check_id));
  assert.ok(notRun.length > 0 && notRun.every((v) => v.fiscal_year === null && v.status === 'skipped' && /^Not run: Table 1\.1/.test(v.detail)));
  // The run is not failed for a first refusal; the summary says what is missing and that the site leaves it out.
  const summary = summaryOf(data.validations, r);
  assert.equal(summary.failed, false);
  assert.match(summary.lines.join('\n'), /Could not be refreshed: OMB Historical Tables, .*\n {4}For .* there is no saved copy: the site leaves out what is built from it/);
  // The same answers refused in the next run fail it: a person has to look.
  const again = await run(root, { states: 'whole', omb: { redirect: ['3.1'], html: ['1.1'], swap: { '1.2': '1.1' } } }, new Date(Date.parse(r.manifest.fetched_at) + 86_400_000).toISOString());
  assert.equal(summaryOf(data.validations, again).failed, true);
});

test('a table that has lost a header cell or a year, or a database file that has lost a year column, is refused', { skip }, async () => {
  const root = await without(TABLE('7.1'), TABLE('2.1'), DB('outlays'));
  const raw = rawOf(root);
  const rows = (name, list) => {
    if (name === '7.1') return list.map((r) => (r.line === 4 ? { ...r, cells: Object.fromEntries(Object.entries(r.cells).filter(([col]) => col !== 'E')) } : r));
    if (name === '2.1') return list.filter((r) => r.cells.A !== '1990');
    if (name === 'outlays') {
      const at = Object.entries(list[0].cells).find(([, v]) => v === '2000')[0];
      return list.map((r) => ({ ...r, cells: Object.fromEntries(Object.entries(r.cells).filter(([col]) => col !== at)) }));
    }
    return list;
  };
  const r = await run(root, { states: 'whole', omb: { rows } });
  const p = Object.fromEntries(ownProblems(r).map((x) => [x.record_date, x.message]));
  assert.match(p[`${E}-7.1`], /the header cell E4 reads null, not "Federal Reserve System": a column has been added, removed or renamed\. Has OMB changed the table\? The answer is not saved/);
  assert.match(p[`${E}-2.1`], /its years run 1989, 1991: a year is missing or out of order\. Has OMB changed the table\? The answer is not saved/);
  assert.match(p[`${E}-outlays`], /the header cell \w+1 reads .*, not "2000": a year column is missing or out of order\. The answer is not saved/);
  assert.deepEqual(rawOf(root), raw);
});

test('every row of a saved OMB file is an entry of its own: a table row by its label, a database row by its account and categories', { skip }, () => {
  // (A pinned file is downloaded only when it is not saved intact, so there is no saved copy to hold it to; these are the keys
  // a later answer for the same file would be held to.)
  for (const f of OMB_SAVED) {
    const file = saved(f.path.replace('data/raw/', ''));
    const keys = file.rows.map(ENTRY[f.source]);
    assert.ok(keys.every((k) => typeof k === 'string' && k.length > 0), f.path);
  }
  const outlays = saved(DB('outlays').replace('data/raw/', '')).rows;
  assert.equal(ENTRY.omb_budget_database(outlays[0]), 'header row');
  assert.match(ENTRY.omb_budget_database(outlays[1]), /^outlays \d{3}-\d{2}-\d* \d{3} \w/);
  assert.match(ENTRY.omb_budget_database(saved(DB('budauth').replace('data/raw/', '')).rows[1]), /^budget authority /);
  assert.match(ENTRY.omb_budget_database(saved(DB('receipts').replace('data/raw/', '')).rows[1]), /^receipts /);
  assert.equal(ENTRY.omb_historical_tables({ line: 7, cells: { A: '1901', B: '588' } }), 'row "1901"');
});

test('a database file\'s header is read by its columns, the transition quarter between 1976 and 1977', () => {
  const head = (from, to) => {
    const names = ['Agency Code', 'Agency Name', 'Bureau Code', 'Bureau Name', 'Account Code', 'Account Name', 'Treasury Agency Code', 'CGAC Agency Code', 'Subfunction Code', 'Subfunction Title', 'BEA Category', 'On- or Off- Budget'];
    const years = [];
    for (let fy = from; fy <= to; fy++) { if (fy === 1977) years.push('TQ'); years.push(String(fy)); }
    return Object.fromEntries([...names, ...years].map((v, i) => [letter(i), v]));
  };
  const cols = databaseColumns('budauth', head(1976, 2027), 2027);
  assert.deepEqual([cols.get(1976), cols.get('TQ'), cols.get(1977), cols.get(2027)], ['M', 'N', 'O', 'BM']);
  assert.throws(() => databaseColumns('budauth', { ...head(1976, 2027), K: 'Category' }, 2027), /the header cell K1 reads "Category", not "BEA Category"/);
  assert.throws(() => databaseColumns('budauth', head(1976, 2025), 2027), /not "2026": a year column is missing/);
  assert.deepEqual([letter(0), letter(25), letter(26), letter(51), letter(52)], ['A', 'Z', 'AA', 'AZ', 'BA']);
});
