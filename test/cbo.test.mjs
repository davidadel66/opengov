// The real downloader, against the canned network, for CBO's ten-year baseline (see "CBO" in src/fetch.mjs and src/cbo.mjs):
// each pinned vintage at the pinned commit, downloaded only when it is not saved intact there, and the probe of CBO's catalog
// for a newer vintage. (A file of its own so that it runs beside the other downloader tests.)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { CBO_VINTAGES, CBO_COMMIT, CBO_CATALOG, cboUrl } from '../src/sources.mjs';
import { csvRows } from '../src/cbo.mjs';
import { ENTRY } from '../src/validate.mjs';
import { SERIES } from '../src/projections.mjs';
import { saved, copyOfSaved, rawOf, exportOf, run, entryOf, summaryOf, SAVED_CHECKS, passing, routine, CBO_SAVED, MANIFEST, NEXT_VINTAGE, csvOf, editManifest, fileOf, shaOf } from './fetch-harness.mjs';

const skip = CBO_VINTAGES.every((v) => CBO_SAVED.some((f) => f.record_date === v && f.url === cboUrl(v))) ? false : 'the pinned vintages of CBO\'s baseline are not saved at the pinned commit';
const FILE = (v) => `data/raw/cbo_baseline/${v}.json`;
const ownProblems = (r) => r.problems.filter((p) => !routine(p));
const OLDEST = CBO_VINTAGES[0], MIDDLE = CBO_VINTAGES.at(-2), NEWEST = CBO_VINTAGES.at(-1);
/** A copy of the saved downloads with these vintages gone from the disk (the manifest still lists them). */
async function without(...vintages) {
  const root = await copyOfSaved();
  for (const v of vintages) await rm(join(root, FILE(v)));
  return root;
}
const rowsOf = (v) => saved(FILE(v).replace('data/raw/', '')).rows;

test('CBO\'s CSV is read row for row as written; an answer that is not that CSV is refused', () => {
  const rows = [{ date: 'FY2026', variable: 'proj_rev_total', value: '5595.916' }, { date: 'FY2027', variable: 'proj_deficit_total', value: '-1887.203' }];
  assert.deepEqual(csvRows(csvOf(rows)), rows);
  // Windows line breaks and a byte-order mark are not part of the data.
  assert.deepEqual(csvRows(`﻿${csvOf(rows).replace(/\n/g, '\r\n')}`), rows);
  assert.throws(() => csvRows(csvOf(rows).slice(0, -1)), /does not end with a line break, so it is taken for a cut-off answer/);
  assert.throws(() => csvRows('<!DOCTYPE html>\n<html><body>Not Found</body></html>\n'), /begins "<!DOCTYPE html>", not the header "date,variable,value"/);
  assert.throws(() => csvRows('date,variable,value\nFY2026,proj_rev_total,5,595.916\n'), /line 2 of the answer, "FY2026,proj_rev_total,5,595\.916", is not a date, a variable and a value/);
});

test('every row of a saved vintage is an entry of its own: its fiscal year and its variable', { skip }, () => {
  for (const v of CBO_VINTAGES) {
    const keys = rowsOf(v).map(ENTRY.cbo_baseline);
    assert.equal(new Set(keys).size, keys.length, v);
    assert.ok(keys.every((k) => /^FY\d{4} [a-z][a-z0-9_]*$/.test(k)), v);
  }
  assert.equal(ENTRY.cbo_baseline({ date: 'FY2026', variable: 'proj_rev_total', value: '1' }), 'FY2026 proj_rev_total');
});

test('a run keeps every pinned vintage as it is, asks only for CBO\'s catalog, and finds no newer baseline', { skip }, async () => {
  const root = await copyOfSaved();
  const raw = rawOf(root);
  const net = { states: 'whole' };
  const r = await run(root, net);
  assert.deepEqual(net.asked.cbo, [CBO_CATALOG]);
  for (const v of CBO_VINTAGES) {
    const f = MANIFEST.files.find((x) => x.path === FILE(v));
    assert.ok(r.kept.some((k) => k.path === f.path), f.path);
    assert.deepEqual([entryOf(r.manifest, f.path).sha256, entryOf(r.manifest, f.path).checked_at], [f.sha256, f.checked_at], f.path);
  }
  // The catalog lists a newer vintage of another of CBO's datasets: that is not a newer baseline.
  assert.deepEqual([r.newer, ownProblems(r)], [[], []]);
  assert.deepEqual(rawOf(root), raw);
  assert.match(summaryOf(SAVED_CHECKS, r).lines.join('\n'), new RegExp(`Kept as saved: ${CBO_SAVED.length} files of CBO 10-Year Budget Projections \\(earlier releases or a pinned edition; they are not asked for again\\)\\.`));
});

test('a newer vintage in CBO\'s catalog is reported, and changes nothing saved or built', { skip }, async () => {
  const quiet = await copyOfSaved();
  await run(quiet, { states: 'whole' });
  const root = await copyOfSaved();
  const net = { states: 'whole', cbo: { newer: true } };
  const r = await run(root, net);
  assert.deepEqual(net.asked.cbo, [CBO_CATALOG]);
  assert.deepEqual(r.newer, [{ source: 'cbo_baseline', message: `CBO has published a newer baseline (${NEXT_VINTAGE}). OpenGov shows ${NEWEST} until CBO_VINTAGES is moved.` }]);
  assert.deepEqual(rawOf(root), rawOf(quiet));
  assert.deepEqual((await exportOf(root)).files, (await exportOf(quiet)).files);
  const summary = summaryOf(SAVED_CHECKS, r);
  assert.ok(summary.lines.includes(`  Newer edition published: CBO has published a newer baseline (${NEXT_VINTAGE}). OpenGov shows ${NEWEST} until CBO_VINTAGES is moved.`));
  assert.equal(summary.failed, false);
  // A vintage CBO lists that is older than the newest pinned one, and not pinned, is not a newer baseline.
  const older = await run(await copyOfSaved(), { states: 'whole', cbo: { newer: '2000-01' } });
  assert.deepEqual(older.newer, []);
});

test('CBO\'s catalog going unanswered, or answering with something that is not its catalog, is not a problem', { skip }, async () => {
  const answers = [
    { down: true },
    { catalog: () => new Response('<html><body>Rate limited</body></html>', { status: 200, headers: { 'content-type': 'text/html' } }) },
    { catalog: () => new Response(JSON.stringify({ datasets: [{ identifier: 'historical_budget', vintages: [NEXT_VINTAGE] }] }), { status: 200 }) },
  ];
  const lines = [];
  for (const cbo of answers) {
    const r = await run(await copyOfSaved(), { states: 'whole', cbo });
    assert.deepEqual([r.newer, ownProblems(r)], [[], []]);
    lines.push(...r.log.filter((l) => l.includes('could not look for a newer CBO baseline (this is not counted as a problem)')));
  }
  assert.equal(lines.length, 3);
  assert.match(lines[0], /HTTP 503/);
  assert.match(lines[1], /the answer is not JSON/);
  assert.match(lines[2], /the catalog lists no vintages of the dataset ten_year_budget/);
});

test('a pinned vintage that is missing is downloaded again at the pinned commit, row for row as published', { skip }, async () => {
  const original = await copyOfSaved();
  const root = await without(MIDDLE);
  const net = { states: 'whole' };
  const r = await run(root, net);
  assert.deepEqual(net.asked.cbo, [cboUrl(MIDDLE, CBO_COMMIT), CBO_CATALOG]);
  const file = await fileOf(root, FILE(MIDDLE));
  assert.deepEqual(file.rows, rowsOf(MIDDLE));
  assert.deepEqual([file.url, file.request, file.record_date], [cboUrl(MIDDLE), { url: cboUrl(MIDDLE), commit: CBO_COMMIT, vintage: MIDDLE }, MIDDLE]);
  assert.ok(!r.kept.some((k) => k.path === FILE(MIDDLE)));
  assert.deepEqual(ownProblems(r), []);
  // It is the file it was before, byte for byte.
  assert.equal(shaOf(root, FILE(MIDDLE)), shaOf(original, FILE(MIDDLE)));
});

test('an answer that is not the vintage asked for is refused, nothing of it saved; refused again in the next run, the run fails', { skip }, async () => {
  const root = await without(...CBO_VINTAGES);
  const raw = rawOf(root);
  const last = Math.max(...rowsOf(NEWEST).map((r) => Number(r.date.slice(2))));
  // The newest vintage loses a row, the one before it is cut off, and every older one (however many are pinned) is a web page.
  const cbo = {
    text: (v, text) => (v === NEWEST ? text : v === MIDDLE ? text.slice(0, text.lastIndexOf('\n', text.length - 2)) : '<!DOCTYPE html>\n<html><body>404</body></html>\n'),
    rows: (v, rows) => (v === NEWEST ? rows.filter((r) => !(r.variable === 'proj_rev_total' && r.date === `FY${last}`)) : rows),
  };
  const r = await run(root, { states: 'whole', cbo });
  const p = Object.fromEntries(ownProblems(r).map((x) => [x.record_date, x]));
  assert.deepEqual(Object.keys(p).sort(), [...CBO_VINTAGES].sort());
  assert.match(p[OLDEST].message, /not the header "date,variable,value" of CBO's files, so it is not taken for the vintage\. The answer is not saved/);
  assert.match(p[MIDDLE].message, /does not end with a line break, so it is taken for a cut-off answer\. The answer is not saved/);
  assert.match(p[NEWEST].message, new RegExp(`proj_rev_total has no value for FY${last}\\. The first year of a vintage is its actual year`));
  // Each is an answer that came and was refused (so a second run refusing it again fails), and none is saved.
  for (const x of Object.values(p)) assert.deepEqual([x.kept_previous, x.refused_since, x.source], [false, r.manifest.fetched_at, 'cbo_baseline']);
  assert.deepEqual(rawOf(root), raw);
  for (const v of CBO_VINTAGES) assert.ok(!existsSync(join(root, FILE(v))) && !entryOf(r.manifest, FILE(v)), v);
  // Without them there is no projections.json, and each vintage's checks are recorded once as not run, saying why.
  const { data } = await exportOf(root);
  assert.equal(data.projections, null);
  const notRun = data.validations.filter((v) => v.check_id.startsWith('compilation.cbo.'));
  assert.equal(notRun.length, CBO_VINTAGES.length * 3);
  assert.ok(notRun.every((v) => v.fiscal_year === null && v.status === 'skipped' && /^Not run: data\/raw\/cbo_baseline\/\d{4}-\d\d\.json is not saved\.$/.test(v.detail)));
  // The run is not failed for a first refusal; the summary says what is missing and that the site leaves it out. (The checks
  // that fail in this temporary copy for want of the project's other files are database.test.mjs's to report: see `passing`.)
  const summary = summaryOf(passing(data.validations), r);
  assert.equal(summary.failed, false);
  assert.match(summary.lines.join('\n'), /Could not be refreshed: CBO 10-Year Budget Projections, .*\n {4}For .* there is no saved copy: the site leaves out what is built from it/);
  const again = await run(root, { states: 'whole', cbo }, new Date(Date.parse(r.manifest.fetched_at) + 86_400_000).toISOString());
  assert.equal(summaryOf(passing(data.validations), again).failed, true);
});

test('a vintage saved at another commit is downloaded at the pinned one and held to the saved copy: an answer that has lost an entry is refused, and the saved copy kept but not read', { skip }, async () => {
  // As after a person moves CBO_COMMIT: the saved file and its manifest entry name the commit before.
  const root = await copyOfSaved();
  const before = 'b'.repeat(40), path = FILE(MIDDLE);
  const old = await fileOf(root, path);
  await writeFile(join(root, path), JSON.stringify({ ...old, url: cboUrl(MIDDLE, before), request: { ...old.request, url: cboUrl(MIDDLE, before), commit: before } }, null, 1) + '\n');
  await editManifest(root, (m) => Object.assign(m.files.find((f) => f.path === path), { url: cboUrl(MIDDLE, before), sha256: shaOf(root, path) }));
  const was = shaOf(root, path);
  // A row OpenGov does not read, so only the saved copy can tell that it is gone.
  const dropped = rowsOf(MIDDLE).find((r) => !SERIES.some(([, variable]) => r.variable === variable));
  const net = { states: 'whole', cbo: { rows: (v, rows) => (v === MIDDLE ? rows.filter((r) => r !== rows.find((x) => x.date === dropped.date && x.variable === dropped.variable)) : rows) } };
  const r = await run(root, net);
  assert.deepEqual(net.asked.cbo, [cboUrl(MIDDLE, CBO_COMMIT), CBO_CATALOG]);
  const [p] = ownProblems(r);
  assert.deepEqual([ownProblems(r).length, p.path, p.kept_previous, p.refused_since], [1, path, true, r.manifest.fetched_at]);
  assert.match(p.message, new RegExp(`lacks 1 entry that the saved copy, ${path.replace(/\./g, '\\.')}, has \\(${dropped.date} ${dropped.variable}\\)`));
  assert.deepEqual([shaOf(root, path), entryOf(r.manifest, path).url], [was, cboUrl(MIDDLE, before)]);
  // The build does not read a vintage saved at another commit: it is left out, and its checks say why.
  const { data } = await exportOf(root);
  assert.deepEqual(data.projections.vintages.map((v) => v.vintage), CBO_VINTAGES.filter((v) => v !== MIDDLE).reverse());
  const checks = data.validations.filter((v) => v.check_id.startsWith(`compilation.cbo.${MIDDLE}.`));
  assert.ok(checks.length === 3 && checks.every((v) => v.status === 'skipped' && v.fiscal_year === null && v.detail.includes(`was downloaded at commit bbbbbbb, not the commit OpenGov reads (CBO_COMMIT, ${CBO_COMMIT.slice(0, 7)})`)));
  // Whole, the answer is taken: the file is the vintage at the pinned commit, and the build reads it again.
  const whole = await run(root, { states: 'whole' }, new Date(Date.parse(r.manifest.fetched_at) + 86_400_000).toISOString());
  assert.deepEqual([ownProblems(whole), whole.changed.filter((c) => c.source === 'cbo_baseline').map((c) => [c.path, c.kind])], [[], [[path, 'revised']]]);
  const file = await fileOf(root, path);
  assert.deepEqual([file.url, file.request.commit, file.rows], [cboUrl(MIDDLE), CBO_COMMIT, rowsOf(MIDDLE)]);
  assert.equal(shaOf(root, path), MANIFEST.files.find((f) => f.path === path).sha256);
  assert.deepEqual((await exportOf(root)).data.projections.vintages.map((v) => v.vintage), [...CBO_VINTAGES].reverse());
});
