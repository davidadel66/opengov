#!/usr/bin/env node
// OpenGov command line.
//
//   opengov update     download, rebuild, validate, and check freshness (what the scheduled job runs)
//   opengov fetch      download every source into data/raw/
//   opengov build      rebuild the database and JSON export from data/raw/ (offline)
//   opengov status     ask Treasury whether anything newer has been published
//   opengov report     print validation results that are not a plain pass
//   opengov sql "..."  run a read-only query against the database

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { fetchAllSources } from '../src/fetch.mjs';
import { build, DB_PATH } from '../src/build.mjs';
import { status } from '../src/status.mjs';
import { updateSummary } from '../src/summary.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const [cmd, ...args] = process.argv.slice(2);
const openDb = () => new DatabaseSync(join(ROOT, DB_PATH), { readOnly: true });

function report() {
  const db = openDb();
  const counts = db.prepare('SELECT status, COUNT(*) AS n FROM validations GROUP BY status ORDER BY status').all();
  console.log(`Validation results: ${counts.map((c) => `${c.n} ${c.status}`).join(', ')}`);
  const rows = db.prepare("SELECT fiscal_year, kind, name, status, diff_usd, compared_with, detail FROM v_validations WHERE status IN ('fail', 'known', 'revised') ORDER BY status, fiscal_year, check_id").all();
  for (const r of rows) {
    console.log(`\n${r.status.toUpperCase()}  ${r.fiscal_year ? `FY${r.fiscal_year}  ` : ''}${r.name}`);
    if (r.diff_usd !== null) console.log(`  difference: $${r.diff_usd.toLocaleString('en-US', { minimumFractionDigits: 2 })}`);
    console.log(`  compared with: ${r.compared_with}`);
    if (r.detail) console.log(`  ${r.detail}`);
  }
  const skipped = db.prepare("SELECT kind, COUNT(*) AS n, MIN(detail) AS why FROM validations WHERE status = 'skipped' GROUP BY kind, detail").all();
  for (const s of skipped) console.log(`\nSKIPPED  ${s.n} ${s.kind} check(s): ${s.why}`);
  db.close();
  return rows.some((r) => r.status === 'fail');
}

try {
  let failed = false;
  if (cmd === 'fetch') {
    await fetchAllSources(ROOT);
  } else if (cmd === 'build') {
    failed = (await build(ROOT)).counts.fail > 0;
  } else if (cmd === 'status') {
    failed = (await status(ROOT)).some((r) => r.status === 'fail');
  } else if (cmd === 'update') {
    console.log('1/3 Downloading');
    const fetched = await fetchAllSources(ROOT);
    console.log('2/3 Building and validating');
    const built = await build(ROOT);
    console.log('3/3 Checking freshness');
    // A source this run could not download, and does without, is not failed again for being behind (see status.mjs).
    const fresh = await status(ROOT, { problems: fetched.problems });
    // Says exactly what was and was not refreshed and checked. Fails on a failed check, on data Treasury
    // has that is not saved here, on data the site shows that could not be downloaded and has no saved copy,
    // and on an answer for the same file refused in two runs running.
    const summary = updateSummary(fetched, built, fresh);
    console.log(summary.lines.join('\n'));
    failed = summary.failed;
  } else if (cmd === 'report') {
    failed = report();
  } else if (cmd === 'sql') {
    const db = openDb();
    console.table(db.prepare(args.join(' ')).all());
    db.close();
  } else {
    console.log('Usage: opengov <update | fetch | build | status | report | sql "query">');
    process.exitCode = cmd ? 2 : 0;
  }
  if (failed) process.exitCode = 1;
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
}
