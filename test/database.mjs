// Opens the real, built database (data/opengov.sqlite) for the tests that check it.
//
// A missing database is a failure, not a reason to skip: a test run that checked nothing must not
// look like one that passed. Run `npm run build` first. To run only the tests that need no database,
// set OPENGOV_SKIP_DATABASE_TESTS=1; they are then reported as skipped.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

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
/** Published text with two decimals, such as "-1463078.42", as whole cents: its digits. */
export const cents = (text) => BigInt(text.replace('.', ''));
export const abs = (n) => (n < 0n ? -n : n);
