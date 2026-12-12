// The real downloader against a canned network (see fetch-harness.mjs): the two tables Treasury publishes that are
// saved whole, one file each, the average interest rates (every month since January 2001) and Table OFS-2 of the
// Treasury Bulletin (every quarter since March 2010, filed under the issue it was published in). In a file of its
// own so that it runs beside fetch.test.mjs and fetch-detail.test.mjs.
// Nothing here touches the network or the project's own data/raw/.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { compute } from '../src/build.mjs';
import { debtHolders } from '../src/debt.mjs';
import { SOURCES } from '../src/sources.mjs';
import { saved, MANIFEST, asListed, NOW, copyOfSaved, shaOf, exportOf, run, entryOf, summaryOf, SAVED_CHECKS, WHOLE, ROUTINE, problemsOf } from './fetch-harness.mjs';

test('the average interest rates and Table OFS-2 are each downloaded whole, page by page, into one file, and an answer in another order is the same answer', async () => {
  const root = await copyOfSaved();
  const net = { states: 'whole', whole: (source, rows) => [...rows].reverse() };
  const r = await run(root, net);
  assert.deepEqual(r.changed, []);
  assert.deepEqual(problemsOf(r), ROUTINE);
  // Every page was asked for, once, in order: the size the downloader asks for, 5,000 rows, is more than OFS-2 has and less than the rates.
  for (const source of WHOLE) {
    const rows = saved(`${source}.json`).rows.length;
    assert.deepEqual(net.asked.whole.filter((a) => a.table === source).map((a) => a.number), Array.from({ length: Math.ceil(rows / 5000) }, (_, i) => i + 1), source);
    assert.deepEqual(entryOf(r.manifest, `data/raw/${source}.json`), { ...asListed(entryOf(MANIFEST, `data/raw/${source}.json`)), checked_at: NOW }, source);
  }
  assert.ok(net.asked.whole.filter((a) => a.table === 'avg_interest_rates').length >= 2);
});

test('the average interest rates and Table OFS-2: an answer that has lost a month or a quarter is refused and the saved copy kept, the run going on; one whose quarters have moved to another issue is taken', async () => {
  const rates = saved('avg_interest_rates.json').rows, ofs2 = saved('ofs2_ownership.json').rows;
  const firstMonth = rates[0].record_date, newestQuarter = ofs2.at(-1).end_of_month;
  const root = await copyOfSaved();
  const r = await run(root, { states: 'whole', whole: (source, rows) => rows.filter((x) => (source === 'avg_interest_rates' ? x.record_date !== firstMonth : x.end_of_month !== newestQuarter)) });
  const keys = { avg_interest_rates: rates.filter((x) => x.record_date === firstMonth).map((x) => `${x.record_date} ${x.security_type_desc} ${x.security_desc}`), ofs2_ownership: ofs2.filter((x) => x.end_of_month === newestQuarter).map((x) => `${x.end_of_month} ${x.securities_owner}`) };
  for (const source of WHOLE) {
    const path = `data/raw/${source}.json`, lost = keys[source], all = saved(`${source}.json`).rows.length;
    const p = r.problems.find((x) => x.source === source);
    assert.equal(p?.message, `The answer has ${all - lost.length} rows and lacks ${lost.length} entries that the saved copy, ${path}, has (${lost.slice(0, 6).join(', ')}${lost.length > 6 ? ', ...' : ''}). An answer that has lost an entry is taken for a cut-off answer, so the saved copy is kept. Delete it to accept the answer.`, source);
    assert.equal(p.kept_previous, true);
    assert.equal(shaOf(root, path), entryOf(MANIFEST, path).sha256, path);
    assert.deepEqual(entryOf(r.manifest, path), asListed(entryOf(MANIFEST, path)), path);
  }
  // The run went on to the sources after them, and the summary says what could not be refreshed without failing.
  assert.ok(r.manifest.files.some((f) => f.source === 'fred_GFDEBTN' && f.checked_at === NOW));
  const s = summaryOf(SAVED_CHECKS, r);
  assert.equal(s.failed, false);
  assert.ok(s.lines.join('\n').includes(`Could not be refreshed: ${SOURCES.ofs2_ownership.title} (shown on the site; 1 file). The answer has`), s.lines.join('\n'));

  // The Bulletin files a quarter under the issue it was published in, and a later issue can take it over: the same
  // entries under another issue date are not a loss. The file is written again, and the build reads every quarter as before.
  const oldest = ofs2[0].end_of_month, issue = (() => { const [y, m, d] = ofs2.map((x) => x.record_date).sort().at(-1).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10); })();
  const other = await copyOfSaved();
  const moved = await run(other, { states: 'whole', whole: (source, rows) => (source === 'ofs2_ownership' ? rows.map((x) => (x.end_of_month === oldest ? { ...x, record_date: issue } : x)) : rows) });
  assert.deepEqual(problemsOf(moved), ROUTINE);
  assert.deepEqual(moved.changed.map((c) => [c.source, c.kind]), [['ofs2_ownership', 'revised']]);
  const penny = saved('debt_to_penny_fy_end.json').rows;
  const before = debtHolders(ofs2, penny), after = (await compute(other)).holders;
  assert.deepEqual(after.quarters.map((q) => [q.end_of_month, q.text]), before.quarters.map((q) => [q.end_of_month, q.text]));
  assert.deepEqual(after.quarters.filter((q, i) => q.issue !== before.quarters[i].issue).map((q) => [q.end_of_month, q.issue]), [[oldest, issue]]);
  assert.deepEqual(after.fed, before.fed.map((f) => (f.end_of_month === oldest ? { ...f, made_of: after.fed.find((x) => x.end_of_month === oldest).made_of } : f)));
});

test('the average interest rates and Table OFS-2: when Treasury does not answer, the saved copies stay; with none saved, the run reports it and does not fail, and the site is built without them', async () => {
  const root = await copyOfSaved();
  const r = await run(root, { states: 'whole', failed: (table, date) => WHOLE.includes(table) });
  for (const source of WHOLE) {
    const p = r.problems.find((x) => x.source === source);
    assert.deepEqual([p.kept_previous, / failed after 4 attempts: HTTP 503$/.test(p.message), p.refused_since], [true, true, undefined], source);
    assert.deepEqual(entryOf(r.manifest, `data/raw/${source}.json`), asListed(entryOf(MANIFEST, `data/raw/${source}.json`)), source);
  }
  assert.equal(summaryOf(SAVED_CHECKS, r).failed, false);
  // Neither has ever been saved.
  const none = await copyOfSaved();
  for (const source of WHOLE) await rm(join(none, `data/raw/${source}.json`));
  const n = await run(none, { states: 'whole', failed: (table, date) => WHOLE.includes(table) });
  assert.deepEqual(WHOLE.map((source) => n.problems.find((x) => x.source === source)?.kept_previous), [false, false]);
  const s = summaryOf(SAVED_CHECKS, n);
  assert.equal(s.failed, false);
  assert.equal((s.lines.join('\n').match(/For 1 file there is no saved copy: the site leaves out what is built from it, and its checks were not run, until it is downloaded\./g) ?? []).length, 2);
  const built = await exportOf(none);
  assert.deepEqual([built.data.holders, built.data.interest, built.files['debt-holders.json'], built.files['interest-rates.json']], [null, null, undefined, undefined]);
  assert.ok(built.files['index.json']);
});
