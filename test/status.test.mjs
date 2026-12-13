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
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { status } from '../src/status.mjs';
import { updateSummary } from '../src/summary.mjs';
import { DB_PATH } from '../src/build.mjs';
import { SOURCES, isShown } from '../src/sources.mjs';

const here = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const saved = (p) => JSON.parse(readFileSync(here(`data/raw/${p}`), 'utf8'));
const MANIFEST = saved('manifest.json');
const newest = (dates) => dates.slice().sort().at(-1);
const statement = (table) => newest(MANIFEST.files.filter((f) => f.source === table).map((f) => f.record_date));
// The tables of the Monthly Treasury Statement that figures are built from, each saved per month.
const STATEMENT = ['mts_table_9', 'mts_table_5', 'mts_table_6', 'mts_table_6d', 'mts_table_8'];
// What is saved, per dataset the check looks at: each primary source with an endpoint and a usual age, in the order of SOURCES.
const OURS = {
  ...Object.fromEntries(STATEMENT.map((table) => [table, statement(table)])),
  debt_outstanding: newest(saved('debt_outstanding.json').rows.map((r) => r.record_date)),
  debt_to_penny: newest(saved('debt_to_penny.json').rows.map((r) => r.record_date)),
  avg_interest_rates: newest(saved('avg_interest_rates.json').rows.map((r) => r.record_date)),
  // Table OFS-2 is dated by the quarter it is about, not by the issue of the Bulletin it was published in.
  ofs2_ownership: newest(saved('ofs2_ownership.json').rows.map((r) => r.end_of_month)),
};
// The field each dataset is dated by in Treasury's API.
const FIELD = { ofs2_ownership: 'end_of_month' };
// The datasets saved whole, one file each, that the check reads.
const ONE_FILE = ['debt_outstanding.json', 'debt_to_penny.json', 'avg_interest_rates.json', 'ofs2_ownership.json'];
const N = Object.keys(OURS).length;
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
    const dataset = Object.entries(SOURCES).find(([id, s]) => s.endpoint && u.pathname.endsWith(s.endpoint) && id !== 'debt_to_penny_fy_end')[0];
    if (latest === null) throw new Error('fetch failed');
    // Answered with the field asked for, as Treasury's API does.
    const field = u.searchParams.get('fields');
    return new Response(JSON.stringify({ data: [{ [field]: latest[dataset] }] }), { status: 200 });
  };
  return asked;
}

/** A project folder with the saved manifest and debt files, and an empty database with the project's schema. */
async function project() {
  const root = await mkdtemp(join(tmpdir(), 'opengov-status-'));
  roots.push(root);
  await mkdir(join(root, 'data/raw'), { recursive: true });
  for (const f of ['manifest.json', ...ONE_FILE]) await cp(here(`data/raw/${f}`), join(root, 'data/raw', f));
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

test('when Treasury’s newest dates are the saved ones, every dataset passes', async () => {
  const root = await project();
  const asked = treasury(OURS);
  const results = await status(root, quiet);
  assert.deepEqual(results.map((r) => [r.source, r.ours, r.live, r.status, r.detail]), Object.entries(OURS).map(([source, date]) => [source, date, date, 'pass', null]));
  for (const date of Object.values(OURS)) assert.match(date, /^\d{4}-\d\d-\d\d$/);
  // One small request per dataset: its newest date, by the field it is dated by.
  assert.equal(asked.length, N);
  assert.deepEqual(asked.map((a) => a.split('?')[1]), Object.keys(OURS).map((id) => `fields=${FIELD[id] ?? 'record_date'}&sort=-${FIELD[id] ?? 'record_date'}&page[size]=1`));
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
  assert.ok(s.lines.includes(`  Freshness: ${N - 1} of ${N} Treasury datasets confirmed as the newest Treasury has published; 1 are behind (Debt to the Penny).`), s.lines.join('\n'));
  assert.match(s.lines.at(-1), /^Finished with failures: Treasury has published data that is not saved here\./);

  // Checked again once the newer day is the one saved, the failure is replaced, not left beside the pass.
  treasury(OURS);
  await status(root, quiet);
  assert.deepEqual(stored(root).map((r) => r.status), Object.keys(OURS).map(() => 'pass'));
});

test('a newly published statement month fails every statement table, and nothing else', async () => {
  const root = await project();
  const [y, m] = OURS.mts_table_9.split('-').map(Number);
  const next = new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
  treasury({ ...OURS, ...Object.fromEntries(STATEMENT.map((table) => [table, next])) });
  const results = await status(root, quiet);
  assert.deepEqual(results.map((r) => [r.source, r.status]), Object.keys(OURS).map((source) => [source, STATEMENT.includes(source) ? 'fail' : 'pass']));
  assert.equal(results[0].detail, `Treasury has published ${next}; the saved data stops at ${OURS.mts_table_9}. Run "opengov update".`);
  // One table behind the others is caught on its own.
  treasury({ ...OURS, mts_table_8: next });
  assert.deepEqual((await status(root, quiet)).filter((r) => r.status === 'fail').map((r) => r.source), ['mts_table_8']);
});

test('only primary sources with an endpoint and a usual age are checked: not Debt to the Penny’s year-end days, nor a source with no endpoint', async () => {
  const root = await project();
  // Debt to the Penny's year-end days are shown, and come from Treasury's API, but have no usual age: the newest
  // year-end is not the newest day Treasury publishes, so holding it to one would fail every day of the year.
  assert.deepEqual([SOURCES.debt_to_penny_fy_end.role, Boolean(SOURCES.debt_to_penny_fy_end.endpoint), SOURCES.debt_to_penny_fy_end.max_age_days], ['primary', true, undefined]);
  // A primary source that is not in Treasury's API (a workbook, say) has nothing to ask the API about.
  SOURCES.made_up_workbook = { role: 'primary', title: 'A workbook', url: 'https://example.test/book.xlsx', max_age_days: 30, per_statement: true };
  try {
    const asked = treasury(OURS);
    const results = await status(root, quiet);
    assert.deepEqual(results.map((r) => r.source), Object.keys(OURS));
    assert.ok(!asked.some((a) => a.includes('example') || a.endsWith('/v2/accounting/od/debt_to_penny_fy_end')));
    assert.equal(asked.length, N);
    // Nor GDP, CPI-U or the population (context), which come from BEA, BLS and the Census Bureau, not Treasury's API.
    const context = Object.keys(SOURCES).filter((id) => SOURCES[id].role === 'context');
    assert.deepEqual(context.sort(), ['bea_nipa', 'bls_cpi', 'census_population']);
    assert.ok(!results.some((r) => context.includes(r.source)));
  } finally {
    delete SOURCES.made_up_workbook;
  }
});

test('a source of role "series" (a line on the Charts tab) is shown on the site: one not refreshed is reported as such, and an optional one does not fail the run', () => {
  SOURCES.made_up_series = { role: 'series', title: 'A chart series', url: 'https://example.test/series.csv', per_statement: true, optional: true };
  try {
    assert.equal(isShown('made_up_series'), true);
    const problems = [{ source: 'made_up_series', record_date: '2030', path: 'data/raw/made_up_series/2030.json', message: 'HTTP 503', kept_previous: false }];
    const s = updateSummary({ manifest: MANIFEST, changed: [], problems, notDue: [], unpublished: [], downloaded: MANIFEST.files.length }, { validations: [], counts: { pass: 1, fail: 0, revised: 0, known: 0, skipped: 0 } }, []);
    assert.ok(s.lines.includes('  Could not be refreshed: A chart series, 2030 (shown on the site; 1 file). HTTP 503.'), s.lines.join('\n'));
    assert.equal(s.failed, false);
  } finally {
    delete SOURCES.made_up_series;
  }
  // Table 1 is shown on the site too (each month, on the Charts tab), and the summary says so like any other shown table.
  assert.deepEqual([SOURCES.mts_table_1.role, isShown('mts_table_1'), SOURCES.mts_table_1.optional], ['primary', true, true]);
});

test('a dataset Treasury publishes that has nothing saved here fails, and is not passed as current', async () => {
  const root = await project();
  const manifest = JSON.parse(await readFile(join(root, 'data/raw/manifest.json'), 'utf8'));
  // A table saved per statement, and a dataset saved whole in one file, neither of them listed (the file not on disk either).
  manifest.files = manifest.files.filter((f) => !['mts_table_8', 'ofs2_ownership'].includes(f.source));
  await writeFile(join(root, 'data/raw/manifest.json'), JSON.stringify(manifest));
  await rm(join(root, 'data/raw/ofs2_ownership.json'));
  treasury(OURS);
  const results = await status(root, quiet);
  for (const source of ['mts_table_8', 'ofs2_ownership']) {
    const r = results.find((x) => x.source === source);
    assert.deepEqual([r.status, r.ours, r.detail], ['fail', null, `Treasury has published ${OURS[source]}; nothing from this dataset is saved here. Run "opengov update".`], source);
  }
});

test('Table OFS-2 is as new as the newest quarter it covers, whatever the date of the issue of the Bulletin it was published in', async () => {
  const root = await project();
  // The saved quarters are filed under issues dated after them (an issue is dated the end of the quarter it is published in).
  const rows = saved('ofs2_ownership.json').rows;
  assert.ok(rows.every((r) => r.record_date > r.end_of_month));
  treasury(OURS);
  const same = (await status(root, quiet)).find((r) => r.source === 'ofs2_ownership');
  assert.deepEqual([same.status, same.ours, same.live], ['pass', OURS.ofs2_ownership, OURS.ofs2_ownership]);
  // Treasury has a later quarter: that fails, naming both quarters.
  const [y, m] = OURS.ofs2_ownership.split('-').map(Number);
  const next = new Date(Date.UTC(y, m + 3, 0)).toISOString().slice(0, 10);
  treasury({ ...OURS, ofs2_ownership: next });
  const behind = (await status(root, quiet)).find((r) => r.source === 'ofs2_ownership');
  assert.deepEqual([behind.status, behind.detail], ['fail', `Treasury has published ${next}; the saved data stops at ${OURS.ofs2_ownership}. Run "opengov update".`]);
  // Its usual age is that of a quarterly bulletin: the newest quarter can be more than five months old.
  assert.equal(SOURCES.ofs2_ownership.max_age_days, 200);
});

test('when Treasury cannot be reached the check is recorded as not run, never as a pass', async () => {
  const root = await project();
  treasury(null);
  const results = await status(root, quiet);
  assert.deepEqual(results.map((r) => [r.status, r.live, r.detail]), Object.keys(OURS).map(() => ['skipped', null, 'Could not reach the Treasury API: fetch failed']));
  assert.deepEqual(stored(root).map((r) => r.status), Object.keys(OURS).map(() => 'skipped'));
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

test('a source this run could not download, and does without, is not failed again for being behind, and the run says what stands in for it', async () => {
  const root = await project();
  // The end of the month after a saved date. Each dataset's own: Treasury publishes a month's average interest rates some
  // days before that month's statement, so the rates saved can already be a month ahead of the statement.
  const after = (date) => { const [y, m] = date.split('-').map(Number); return new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10); };
  const next = after(OURS.mts_table_9), rates = after(OURS.avg_interest_rates);
  const published = { mts_table_6: next, avg_interest_rates: rates };
  // Treasury has published a new month. The run got Tables 9 and 5 of it; Table 6's request failed, and so did the
  // average interest rates' (both optional), and so did Table 5's (not optional: such a run would have stopped, but if it
  // were reported here it must still fail).
  treasury({ ...OURS, ...Object.fromEntries(STATEMENT.map((table) => [table, next])), avg_interest_rates: rates });
  const problems = [
    { source: 'mts_table_6', record_date: next, path: `data/raw/mts_table_6/${next}.json`, message: 'HTTP 503', kept_previous: false },
    { source: 'avg_interest_rates', record_date: null, path: 'data/raw/avg_interest_rates.json', message: 'HTTP 503', kept_previous: true },
    { source: 'mts_table_5', record_date: next, path: `data/raw/mts_table_5/${next}.json`, message: 'HTTP 503', kept_previous: false },
  ];
  assert.deepEqual(['mts_table_6', 'avg_interest_rates', 'mts_table_5'].map((s) => Boolean(SOURCES[s].optional)), [true, true, false]);
  const results = await status(root, { ...quiet, problems });
  const of = (source) => results.find((r) => r.source === source);
  // What stands in is said as it is: for the rates, saved whole, the copy saved before; for a new month's table, nothing.
  for (const [source, standsIn] of [['mts_table_6', 'the site leaves out what is built from it until it is'], ['avg_interest_rates', 'the saved copy stands in']]) {
    assert.deepEqual([of(source).status, of(source).not_downloaded, of(source).detail], ['skipped', true, `Treasury has published ${published[source]}; the saved data stops at ${OURS[source]}. It could not be downloaded in this run; ${standsIn}.`], source);
  }
  // The tables this run's problems do not name are behind as before, and fail; so does one that is not optional.
  assert.deepEqual(results.filter((r) => r.status === 'fail').map((r) => r.source), ['mts_table_9', 'mts_table_5', 'mts_table_6d', 'mts_table_8']);
  assert.deepEqual(stored(root).filter((r) => r.status === 'skipped').map((r) => r.check_id), ['freshness.mts_table_6', 'freshness.avg_interest_rates']);
  // When the download did get everything but those two, the run does not fail, and its last line says not every source could be refreshed.
  treasury({ ...OURS, mts_table_6: next, avg_interest_rates: rates });
  const fresh = await status(root, { ...quiet, problems: problems.slice(0, 2) });
  assert.deepEqual(fresh.filter((r) => r.status !== 'pass').map((r) => [r.source, r.status]), [['mts_table_6', 'skipped'], ['avg_interest_rates', 'skipped']]);
  const s = updateSummary({ manifest: MANIFEST, changed: [], problems: problems.slice(0, 2), notDue: [], unpublished: [], downloaded: MANIFEST.files.length }, { validations: [], counts: { pass: 1, fail: 0, revised: 0, known: 0, skipped: 0 } }, fresh);
  assert.equal(s.failed, false);
  assert.ok(s.lines.includes(`  Freshness: ${N - 2} of ${N} Treasury datasets confirmed as the newest Treasury has published; 2 are behind because they could not be downloaded in this run, as listed above (${SOURCES.mts_table_6.title}, ${SOURCES.avg_interest_rates.title}).`), s.lines.join('\n'));
  assert.equal(s.lines.at(-1), 'Finished. No check that ran failed, but not every source could be refreshed (listed above), so the saved data may not be current.');
  // Without this run's problems (as `opengov status` runs, on its own), the same answer is a failure.
  assert.deepEqual((await status(root, quiet)).filter((r) => r.status === 'fail').map((r) => r.source), ['mts_table_6', 'avg_interest_rates']);
});
