// The freshness check (src/status.mjs), against a canned Treasury.
//
// It is the one check that needs the network when it runs, so here Treasury's answer is supplied: each
// dataset's newest date. What is saved is the project's own data/raw, copied (the manifest and the two
// debt files, which is all the check reads). Nothing here touches the network or the project's files.
//
// The case it was written for: the saved Debt to the Penny stops on one business day and Treasury has
// since published a later one. That must be reported as a failure that names both dates, and must fail
// `opengov status` and `opengov update`.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { status } from '../src/status.mjs';
import { updateSummary } from '../src/summary.mjs';
import { DB_PATH } from '../src/build.mjs';

const here = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const saved = (p) => JSON.parse(readFileSync(here(`data/raw/${p}`), 'utf8'));
const MANIFEST = saved('manifest.json');
const newest = (dates) => dates.slice().sort().at(-1);
// What is saved, per dataset the check looks at.
const OURS = {
  mts_table_9: newest(MANIFEST.files.filter((f) => f.source === 'mts_table_9').map((f) => f.record_date)),
  mts_table_5: newest(MANIFEST.files.filter((f) => f.source === 'mts_table_5').map((f) => f.record_date)),
  debt_outstanding: newest(saved('debt_outstanding.json').rows.map((r) => r.record_date)),
  debt_to_penny: newest(saved('debt_to_penny.json').rows.map((r) => r.record_date)),
};
const daysAfter = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
// A day after the newest saved debt figure, so nothing is old enough to be remarked on.
const NOW = new Date(`${daysAfter(OURS.debt_to_penny, 1)}T12:00:00Z`);

const realFetch = globalThis.fetch;
const roots = [];
after(async () => {
  globalThis.fetch = realFetch;
  await Promise.all(roots.map((r) => rm(r, { recursive: true, force: true })));
});

/** Treasury, answering each dataset's "newest record date" request with `latest[dataset]`; null means it cannot be reached. */
function treasury(latest) {
  const asked = [];
  globalThis.fetch = async (url) => {
    const u = new URL(String(url));
    asked.push(decodeURIComponent(u.pathname + u.search));
    assert.equal(u.host, 'api.fiscaldata.treasury.gov');
    const dataset = /\/(mts_table_9|mts_table_5|debt_outstanding|debt_to_penny)$/.exec(u.pathname)[1];
    if (latest === null) throw new Error('fetch failed');
    return new Response(JSON.stringify({ data: [{ record_date: latest[dataset] }] }), { status: 200 });
  };
  return asked;
}

/** A project folder with the saved manifest and debt files, and an empty database with the project's schema. */
async function project() {
  const root = await mkdtemp(join(tmpdir(), 'opengov-status-'));
  roots.push(root);
  await mkdir(join(root, 'data/raw'), { recursive: true });
  for (const f of ['manifest.json', 'debt_outstanding.json', 'debt_to_penny.json']) await cp(here(`data/raw/${f}`), join(root, 'data/raw', f));
  const db = new DatabaseSync(join(root, DB_PATH));
  db.exec(await readFile(here('db/schema.sql'), 'utf8'));
  db.close();
  return root;
}
const stored = (root) => {
  const db = new DatabaseSync(join(root, DB_PATH), { readOnly: true });
  const rows = db.prepare("SELECT check_id, status, compared_with, detail FROM validations WHERE kind = 'freshness' ORDER BY rowid").all();
  db.close();
  return rows.map((r) => ({ ...r }));
};
const quiet = { now: NOW, log: () => {} };
// The other two steps of `opengov update`, with nothing wrong in them.
const summary = (fresh) => updateSummary({ manifest: MANIFEST, changed: [], problems: [], notDue: [], unpublished: [], downloaded: MANIFEST.files.length }, { validations: [], counts: { pass: 1, fail: 0, revised: 0, known: 0, skipped: 0 } }, fresh);

test('when Treasury’s newest dates are the saved ones, all four datasets pass', async () => {
  const root = await project();
  const asked = treasury(OURS);
  const results = await status(root, quiet);
  assert.deepEqual(results.map((r) => [r.source, r.ours, r.live, r.status, r.detail]), Object.entries(OURS).map(([source, date]) => [source, date, date, 'pass', null]));
  // One small request per dataset: its newest record date.
  assert.equal(asked.length, 4);
  assert.ok(asked.every((a) => a.endsWith('?fields=record_date&sort=-record_date&page[size]=1')), asked.join('\n'));
  assert.deepEqual(stored(root).map((r) => [r.check_id, r.status]), Object.keys(OURS).map((s) => [`freshness.${s}`, 'pass']));
  assert.equal(summary(results).failed, false);
});

test('a newer day of Debt to the Penny than the saved one is a failure that names both dates', async () => {
  const root = await project();
  // Treasury has published a later business day (the saved figure was the newest when it was downloaded).
  const live = daysAfter(OURS.debt_to_penny, 2);
  treasury({ ...OURS, debt_to_penny: live });
  const log = [];
  const results = await status(root, { now: NOW, log: (line) => log.push(line) });
  const penny = results.find((r) => r.source === 'debt_to_penny');
  assert.deepEqual([penny.ours, penny.live, penny.status], [OURS.debt_to_penny, live, 'fail']);
  assert.equal(penny.detail, `Treasury has published ${live}; the saved data stops at ${OURS.debt_to_penny}. Run "opengov update".`);
  // Only that dataset fails. `opengov status` exits 1 when any does.
  assert.deepEqual(results.filter((r) => r.status === 'fail').map((r) => r.source), ['debt_to_penny']);
  assert.ok(log.some((l) => l.includes(`FAIL    Debt to the Penny: saved ${OURS.debt_to_penny}, Treasury's latest ${live}`)), log.join('\n'));
  // The result is stored beside the other checks, with what was compared.
  const row = stored(root).find((r) => r.check_id === 'freshness.debt_to_penny');
  assert.deepEqual([row.status, row.compared_with, row.detail], ['fail', `Treasury API, checked ${NOW.toISOString()}: latest ${live}, saved ${OURS.debt_to_penny}`, penny.detail]);
  // `opengov update` fails too, and says why. (After a real update the newer day has just been downloaded, so this is what a stale run looks like.)
  const s = summary(results);
  assert.equal(s.failed, true);
  assert.ok(s.lines.includes('  Freshness: 3 of 4 Treasury datasets confirmed as the newest Treasury has published; 1 are behind (Debt to the Penny).'), s.lines.join('\n'));
  assert.match(s.lines.at(-1), /^Finished with failures: Treasury has published data that is not saved here\./);

  // Checked again once the newer day is the one saved, the failure is replaced, not left beside the pass.
  treasury(OURS);
  await status(root, quiet);
  assert.deepEqual(stored(root).map((r) => r.status), ['pass', 'pass', 'pass', 'pass']);
});

test('a newly published statement month fails both statement tables, and nothing else', async () => {
  const root = await project();
  const [y, m] = OURS.mts_table_9.split('-').map(Number);
  const next = new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
  treasury({ ...OURS, mts_table_9: next, mts_table_5: next });
  const results = await status(root, quiet);
  assert.deepEqual(results.map((r) => r.status), ['fail', 'fail', 'pass', 'pass']);
  assert.equal(results[0].detail, `Treasury has published ${next}; the saved data stops at ${OURS.mts_table_9}. Run "opengov update".`);
});

test('when Treasury cannot be reached the check is recorded as not run, never as a pass', async () => {
  const root = await project();
  treasury(null);
  const results = await status(root, quiet);
  assert.deepEqual(results.map((r) => [r.status, r.live, r.detail]), Object.keys(OURS).map(() => ['skipped', null, 'Could not reach the Treasury API: fetch failed']));
  assert.deepEqual(stored(root).map((r) => r.status), ['skipped', 'skipped', 'skipped', 'skipped']);
  const s = summary(results);
  assert.equal(s.failed, false);
  assert.match(s.lines.at(-1), /freshness could not be confirmed/);
});

test('saved data that is Treasury’s newest but older than usual passes, with a remark', async () => {
  const root = await project();
  treasury(OURS);
  // Twenty days on, Treasury still has nothing newer than the saved debt figure.
  const results = await status(root, { now: new Date(`${daysAfter(OURS.debt_to_penny, 20)}T12:00:00Z`), log: () => {} });
  const penny = results.find((r) => r.source === 'debt_to_penny');
  assert.deepEqual([penny.status, penny.age_days], ['pass', 20]);
  assert.equal(penny.detail, "Up to date with Treasury, but Treasury's newest data is 20 days old (normally under 7). Publication may be delayed.");
});
