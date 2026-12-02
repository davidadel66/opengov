// An amount's published text must reach the database as the same whole number of cents, at every size.
//
// Why the size matters: a JavaScript number holds every cent of a dollar amount only below 2^45 dollars
// ($35.18 trillion), and holds a whole number of cents only up to 2^53 ($90.07 trillion). The national
// debt passed the first of those in 2024. So nothing between the text and the stored integer may be a
// floating-point number: the digits are read as a BigInt and stored as SQLite's 64-bit INTEGER.
//
// This builds a real database in a temporary folder from amounts in every range, and reads them back.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { DB_PATH, writeDatabase, writeExport } from '../src/build.mjs';
import { buildYear, debtFigure } from '../src/transform.mjs';
import { validate } from '../src/validate.mjs';
import { T5, T9 } from './fixture.mjs';

// What a publisher prints for a whole number of cents. Written out here so the test does not lean on the code it checks.
const text = (cents) => {
  const digits = (cents < 0n ? -cents : cents).toString().padStart(3, '0');
  return `${cents < 0n ? '-' : ''}${digits.slice(0, -2)}.${digits.slice(-2)}`;
};

// A fixed pseudo-random sequence, so every run checks the same amounts.
let seed = 0x9e3779b97f4a7c15n;
const next = () => {
  seed ^= (seed << 13n) & 0xffffffffffffffffn;
  seed ^= seed >> 7n;
  seed ^= (seed << 17n) & 0xffffffffffffffffn;
  return seed;
};
const between = (low, high) => low + (next() % (high - low));

const TRILLION = 100_000_000_000_000n; // one trillion dollars, in cents
const SQLITE_MAX = 2n ** 63n - 1n; // $92 quadrillion: the largest INTEGER SQLite stores
const BANDS = [
  ['under $1 trillion', 0n, TRILLION],
  ['$1 trillion to $35.18 trillion', TRILLION, 2n ** 45n * 100n],
  ['$35.18 trillion (2^45 dollars) to $45.04 trillion (2^52 cents)', 2n ** 45n * 100n, 2n ** 52n],
  ['$45.04 trillion to $70.37 trillion (2^46 dollars)', 2n ** 52n, 2n ** 46n * 100n],
  ['$70.37 trillion to $90.07 trillion (2^53 cents)', 2n ** 46n * 100n, 2n ** 53n],
  ['$90.07 trillion to the largest amount the database can hold', 2n ** 53n, SQLITE_MAX + 1n],
];
const PER_BAND = 1500;
const run = (from, count) => Array.from({ length: count }, (_, i) => from + BigInt(i));
const AMOUNTS = [
  ...BANDS.flatMap(([, low, high]) => Array.from({ length: PER_BAND }, () => between(low, high))),
  // Every cent either side of each edge, where rounding changes behaviour.
  ...[2n ** 45n * 100n, 2n ** 51n, 2n ** 52n, 2n ** 46n * 100n, 2n ** 53n].flatMap((edge) => run(edge - 300n, 600)),
  ...run(0n, 300),
  ...run(SQLITE_MAX - 299n, 300),
  // The debt figures in the saved data when this was written, the thousand cents after the latest, and two
  // real daily values that the old dollars-and-back conversion stored one cent high.
  3546467392917169n, 3763755349493561n, 4017182510134031n,
  ...run(4077071100586760n, 1000),
  4082287531952159n, 4079330570479670n,
];

const here = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const root = await mkdtemp(join(tmpdir(), 'opengov-exact-cents-'));
after(() => rm(root, { recursive: true, force: true }));
for (const dir of ['db', 'notes', 'data']) await mkdir(join(root, dir));
await copyFile(here('db/schema.sql'), join(root, 'db/schema.sql'));
await copyFile(here('notes/notes.json'), join(root, 'notes/notes.json'));

// One statement year whose lines are too large for floating-point dollars, and are added up from parts.
const big = { A1a: '40822875319521.59', A1b: '35184372088832.02', A1t: '76007247408353.61', A2a: '90071992547409.93', A2b: '-45035996273704.97', B1: '70368744177664.01' };
const t5 = T5.map((r) => (big[r.classification_id] ? { ...r, current_fytd_net_outly_amt: big[r.classification_id], prior_fytd_net_outly_amt: big[r.classification_id] } : r));
const year = buildYear({ t9: T9, t5, debt: null, debtPrior: null });

// Each amount as one debt figure in its own fiscal year; the amount before it, negated, as its prior.
const row = (cents) => ({ record_date: '2000-09-30', debt_outstanding_amt: text(cents) });
const debtOnly = AMOUNTS.map((cents, i) => ({ fiscal_year: 10_000 + i, months: 12, period: null, figure: debtFigure(row(cents), i ? row(-AMOUNTS[i - 1]) : null) }));

const compared = [
  ['40822875319521.59', '40822875319521.58'],
  ['90071992547409.93', '90071992547409.91'],
  ['92233720368547758.07', '92233720368547758.06'],
];
const validations = compared.flatMap(([ours, theirs], i) =>
  validate({ years: [], debt: [{ fiscal_year: 2031 + i, record_date: '2030-09-30', amount: ours }], pennyFyEnd: [{ record_date: '2030-09-30', tot_pub_debt_out_amt: theirs }] }),
);

const data = {
  manifest: { fetched_at: '2030-10-01T00:00:00.000Z', files: [], problems: [] },
  years: [year],
  debtOnly,
  validations,
  states: [{ fiscal_year: 2030, source: 'usaspending_states', fiscal_year_end: '2030-09-30', downloaded_at: '2030-10-01T00:00:00.000Z', awards_settled: false, raw_path: 'x', states: [{ code: 'AA', name: 'A', amount: 2143180616255.03, population: 1, per_person: 1.005 }] }],
  detail: [],
  stateDetail: [],
  budgets: [{ year: 2030, raw_path: 'x', names: ['A', 'B'], rows: [{ line: 6, indent: 0, name: 'Total revenue', values: { A: '92233720368547', B: 'X' } }] }],
};
await writeDatabase(root, data);
await writeExport(root, data);
const db = new DatabaseSync(join(root, DB_PATH), { readOnly: true });
after(() => db.close());
const all = (sql) => {
  const st = db.prepare(sql);
  st.setReadBigInts(true);
  return st.all();
};

test('every amount is stored as exactly the cents its text says, in every range of sizes', () => {
  const stored = all("SELECT f.fiscal_year, f.value_cents, f.prior_cents, r.amount FROM figures f JOIN figure_rows r ON r.fiscal_year = f.fiscal_year AND r.figure_id = f.id WHERE f.id = 'debt.total' ORDER BY f.fiscal_year");
  assert.equal(stored.length, AMOUNTS.length);
  const wrong = [];
  stored.forEach((s, i) => {
    const cents = AMOUNTS[i];
    const prior = i ? -AMOUNTS[i - 1] : null;
    if (s.value_cents !== cents || s.prior_cents !== prior || s.amount !== text(cents) || s.amount.replace('.', '') !== String(s.value_cents).padStart(3, '0')) wrong.push({ text: text(cents), stored: s.value_cents, prior: s.prior_cents });
  });
  assert.deepEqual(wrong.slice(0, 5), []);
  assert.equal(wrong.length, 0);
  // Every range was really covered.
  for (const [name, low, high] of BANDS) assert.ok(AMOUNTS.filter((c) => c >= low && c < high).length >= PER_BAND, name);
  assert.ok(AMOUNTS.includes(SQLITE_MAX));
});

test('a figure added up from several published rows is stored as their exact sum', () => {
  const figures = all('SELECT id, calc, value_cents, prior_cents FROM figures WHERE fiscal_year = 2030');
  const rows = all('SELECT figure_id, amount FROM figure_rows WHERE fiscal_year = 2030');
  assert.ok(figures.length > 20);
  for (const f of figures) {
    const sum = rows.filter((r) => r.figure_id === f.id).reduce((t, r) => t + BigInt(r.amount.replace('.', '')), 0n);
    const expected = f.calc === 'abs' ? (sum < 0n ? -sum : sum) : f.calc === 'neg' || f.calc === 'negsum' ? -sum : sum;
    assert.equal(f.value_cents, expected, f.id);
  }
  const value = (id) => figures.find((f) => f.id === id).value_cents;
  assert.equal(value('agency.department_of_examples.bureau_with_a_total'), 7600724740835361n);
  assert.equal(value('agency.department_of_examples.bureau_without_a_total'), 9007199254740993n - 4503599627370497n);
  assert.equal(value('agency.agency_two'), 40000n); // Treasury's own Total row, left as the fixture has it
  assert.equal(value('agency.agency_two.everything'), 7036874417766401n);
});

test('the amounts a check compared are stored exactly, with their difference', () => {
  const stored = all("SELECT ours_cents, theirs_cents, diff_cents, status FROM validations WHERE check_id = 'cross_dataset.debt_to_penny' ORDER BY fiscal_year");
  // One or two cents apart at sizes a floating-point number cannot resolve: each is stored exactly, and
  // each is a failure, because two Treasury datasets must agree to the cent.
  assert.deepEqual(
    stored.map((v) => ({ ...v })),
    [
      { ours_cents: 4082287531952159n, theirs_cents: 4082287531952158n, diff_cents: 1n, status: 'fail' },
      { ours_cents: 9007199254740993n, theirs_cents: 9007199254740991n, diff_cents: 2n, status: 'fail' },
      { ours_cents: 9223372036854775807n, theirs_cents: 9223372036854775806n, diff_cents: 1n, status: 'fail' },
    ],
  );
});

test('amounts published in thousands, and as JSON numbers, are stored exactly too', () => {
  assert.deepEqual(
    all('SELECT state, amount_cents FROM state_budgets ORDER BY state').map((r) => ({ ...r })),
    [{ state: 'A', amount_cents: 9223372036854700000n }, { state: 'B', amount_cents: null }],
  );
  assert.deepEqual({ ...all('SELECT amount_cents, per_person_cents FROM state_awards')[0] }, { amount_cents: 214318061625503n, per_person_cents: 101n });
});

test('the export keeps the published text, and gives the nearest number of dollars', async () => {
  const debt = JSON.parse(await readFile(join(root, 'data/export/debt.json'), 'utf8'));
  assert.equal(debt.length, AMOUNTS.length);
  debt.forEach((d, i) => {
    assert.equal(d.rows[0][2], text(AMOUNTS[i]));
    assert.equal(d.value, Number(text(AMOUNTS[i])));
  });
  // Below 2^45 dollars the number of dollars still shows every cent.
  const small = debt.filter((d, i) => AMOUNTS[i] < 2n ** 45n * 100n);
  assert.ok(small.length > 3000);
  for (const d of small) assert.equal(d.value.toFixed(2), d.rows[0][2]);
});

test('an amount too large for the database stops the build instead of being stored wrong', async () => {
  const tooBig = { ...data, debtOnly: [{ fiscal_year: 9, months: 12, period: null, figure: debtFigure(row(SQLITE_MAX + 1n), null) }] };
  await assert.rejects(writeDatabase(root, tooBig));
});
