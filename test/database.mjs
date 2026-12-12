// Opens the real, built database (data/opengov.sqlite) for the tests that check it.
//
// A missing database is a failure, not a reason to skip: a test run that checked nothing must not
// look like one that passed. Run `npm run build` first. To run only the tests that need no database,
// set OPENGOV_SKIP_DATABASE_TESTS=1; they are then reported as skipped.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { SOURCES } from '../src/sources.mjs';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
const path = fileURLToPath(new URL('../data/opengov.sqlite', import.meta.url));
const present = existsSync(path);
const waived = process.env.OPENGOV_SKIP_DATABASE_TESTS === '1';

/** False when the database is there; otherwise the reason the database tests are skipped. */
export const skip = present ? false : waived ? 'OPENGOV_SKIP_DATABASE_TESTS=1 and data/opengov.sqlite is missing' : 'data/opengov.sqlite is missing (reported as a failure by "the database has been built")';

/** Each test file that reads the database calls this once, so a missing database fails that file. */
export const requireDatabase = () =>
  test('the database has been built', { skip: !present && waived ? skip : false }, () => {
    assert.ok(present, 'data/opengov.sqlite is missing, so nothing about the built data was checked. Run `npm run build`, or set OPENGOV_SKIP_DATABASE_TESTS=1 to run only the tests that need no database.');
  });

export const db = present ? new DatabaseSync(path, { readOnly: true }) : null;
export const one = (sql, ...p) => db.prepare(sql).get(...p);
export const all = (sql, ...p) => db.prepare(sql).all(...p);
/** The same, with every INTEGER read as a BigInt, for comparing cents exactly. */
export const exact = (sql, ...p) => {
  const st = db.prepare(sql);
  st.setReadBigInts(true);
  return st.all(...p);
};
// What the last download could not refresh. An optional source that could not be downloaded, with no saved copy
// to stand in (a new month's Table 6, say), is listed in the manifest under `problems` and not under `files`; the
// build leaves out what is built from it, and records each check that needed it as not run, saying it was not
// downloaded. That is the one reason a check may give for not running because of a missing file.
export const MANIFEST = JSON.parse(readFileSync(fileURLToPath(new URL('../data/raw/manifest.json', import.meta.url)), 'utf8'));
const PROBLEMS = MANIFEST.problems ?? [];
/** True when a saved file is absent because the last download reported it could not get it, and had no copy of it. */
export const unsaved = (path) => !MANIFEST.files.some((f) => f.path === path) && PROBLEMS.some((p) => p.path === path && !p.kept_previous);
const fiscalYearOf = (date) => Number(date.slice(0, 4)) + (Number(date.slice(5, 7)) >= 10 ? 1 : 0);
// The words a check uses for a source in its reason (see validate.mjs): its title, without "Monthly Treasury Statement, ".
const NAMES = { debt_to_penny_fy_end: ['Debt to the Penny for the year-end days'] };
const namesOf = (source) => NAMES[source] ?? (source.startsWith('fred_') ? ['FRED'] : [SOURCES[source].title, SOURCES[source].title.replace('Monthly Treasury Statement, ', '')]);
/** `excused`, for the problems a given download reported (as a manifest lists them under `problems`). */
export const excusedBy = (problems) => (v) =>
  problems.some((p) => v.check_id === `freshness.${p.source}`) ||
  problems.filter((p) => !p.kept_previous).some((p) => namesOf(p.source).some((n) => v.detail?.includes(n)) && (p.record_date === null || !SOURCES[p.source].endpoint || v.detail.includes(p.record_date) || (SOURCES[p.source].endpoint && /^\d{4}-\d\d-\d\d$/.test(p.record_date) && fiscalYearOf(p.record_date) === Number(v.fiscal_year))));
/**
 * True when a check `{ fiscal_year, check_id, detail }` recorded as not run names a file the last download reported it
 * could not get: its freshness row (status.mjs), or a check whose reason names that source and its date or year.
 */
export const excused = excusedBy(PROBLEMS);
/** Table 1's checks of a statement's three totals. */
export const TABLE_1_CHECKS = ['cross_table.receipts', 'cross_table.outlays', 'cross_table.balance'];
/**
 * Of the checks `{ fiscal_year, check_id, status, detail }`, Table 1's that count as done: run and passed, or not run
 * because the download reported it could not get that statement's Table 1 and has no copy of it (see `excused`).
 * Every statement has its three done.
 */
export const tableOneDone = (checks, excuse = excused) => checks.filter((v) => TABLE_1_CHECKS.includes(v.check_id) && (v.status === 'pass' || (v.status === 'skipped' && excuse(v))));

/** Published text with two decimals, such as "-1463078.42", as whole cents: its digits. */
export const cents = (text) => BigInt(text.replace('.', ''));
export const abs = (n) => (n < 0n ? -n : n);
