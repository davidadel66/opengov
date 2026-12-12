// OMB's accounts beneath each purpose and the President's request (src/accounts.mjs; accounts/<fy>.json, request.json).
// Made-up editions (test/omb-fixture.mjs) for each rule; the saved files and the export for the relations that must hold of
// the real data. No amount, date or count a refresh can change is written here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { accountsOf, requestOf, treasuryPart, ACCOUNTS_FROM } from '../src/accounts.mjs';
import { readTables, readTable, subfunctionRows, functionRows, columnCell, publishedText, functionOf, editionOf, FUNCTIONS, TABLE_IDS, PLACEHOLDERS } from '../src/history.mjs';
import { databaseColumns, letter, DATABASE } from '../src/omb.mjs';
import { OMB_EDITION } from '../src/sources.mjs';
import { ombEdition, EDITION, ACTUAL, units } from './omb-fixture.mjs';
import { ROOT } from './database.mjs';

const MADE = { budget_year: EDITION, title: 'A made-up Budget', released: '2030-02-01' };
const sumOf = (list) => list.reduce((t, x) => t + x, 0n);
/** Dollars as whole cents, exactly. */
const C = (dollars) => BigInt(Math.round(dollars * 100));

/** A row of a made-up database file: its identifying cells, then each year's amount in dollars (thousands as published). */
function dbRow(rows, kind, line, cells, amounts) {
  const years = databaseColumns(kind, rows[0].cells, EDITION);
  return { line, cells: { ...cells, ...Object.fromEntries([...years].map(([fy, col]) => [col, units(amounts[fy] ?? 0, 3)])) } };
}
const HHS = { A: '009', B: 'Department of Examples', C: '38', D: 'Bureau of Examples', G: '75', H: '075', I: '271', J: 'Energy supply' };
const OUT = (E, F, K = 'Mandatory', L = 'Nongrant', M = 'On-budget') => ({ ...HHS, E, F, K, L, M });
const AUTH = (E, F, K = 'Mandatory', L = 'On-budget') => ({ ...HHS, E, F, K, L });

/**
 * The made-up edition with more accounts in subfunction 271 (Energy, $10 in each actual year): `outlays` and `budauth` are
 * lists of [line, cells, amounts]. Each table and the function's own account are left as the fixture has them, so the
 * accounts added must add up to $0 for the edition to stay true to itself.
 */
function edition({ outlays = [], budauth = [], change = (name, rows) => rows } = {}) {
  const e = ombEdition({
    change: (name, rows) => {
      const more = name === 'outlays' ? outlays : name === 'budauth' ? budauth : [];
      return change(name, [...rows, ...more.map(([line, cells, amounts]) => dbRow(rows, name, line, cells, amounts))]);
    },
  });
  return { tables: readTables(e.tables), database: e.database };
}
const statement = (fy, figures) => ({ fiscal_year: fy, complete: true, record_date: `${fy}-09-30`, figures });
const fig = (value, prior = null) => ({ value, prior, cents: { value: C(value), prior: prior === null ? null : C(prior) } });
const build = (e, years = []) => accountsOf({ ...e, years, edition: MADE });
const energy = (file) => file.functions['function.energy'].subfunctions.find((s) => s.code === '271');

test('accounts: one file for each year from 2015 to OMB\'s last actual year, each function beneath its own published amounts', () => {
  const e = edition();
  const files = build(e);
  assert.deepEqual(files.map((f) => f.fiscal_year), ACTUAL.filter((fy) => fy >= ACCOUNTS_FROM));
  assert.equal(files.at(-1).fiscal_year, e.tables['1.1'].last);
  const s32 = subfunctionRows(e.tables['3.2']);
  for (const file of files) {
    assert.deepEqual([file.source, file.measure, file.edition, file.unit], ['omb_budget_database', 'net outlays', EDITION, 'thousands of dollars, as published']);
    assert.deepEqual(Object.keys(file.functions), FUNCTIONS.filter((f) => f.id).map((f) => f.id));
    for (const f of Object.values(file.functions)) {
      // The left node is OMB's function total in Table 3.2; its budget authority is Table 5.1's.
      assert.deepEqual(f.omb_total, columnCell(e.tables['3.2'], s32.functions.get(f.code), file.fiscal_year));
      assert.equal(f.budget_authority.table, '5.1');
      assert.deepEqual(f.subfunctions.map((s) => s.code), [...s32.subfunctions.keys()].filter((c) => functionOf(c) === f.code));
      for (const s of f.subfunctions) assert.equal(sumOf(s.accounts.map((a) => a.cents.value)), s.amount.cents ?? 0n, `${file.fiscal_year} ${s.code}`);
    }
  }
  // A subfunction given in detail is named without its code or "Subtotal".
  assert.equal(files[0].functions['function.national_defense'].subfunctions[0].title, 'Department of Defense-Military');
  // Without the database's files, or a table it sits beneath, there is nothing to build.
  assert.equal(accountsOf({ ...e, database: { ...e.database, budauth: null }, years: [], edition: MADE }), null);
  assert.equal(accountsOf({ tables: { ...e.tables, '3.2': undefined }, database: e.database, years: [], edition: MADE }), null);
});

test('an account is the sum of its rows in the subfunction, with each row\'s categories and text; its budget authority is joined by account and subfunction', () => {
  const e = edition({
    outlays: [
      [30, OUT('8004', 'Trust Fund', 'Discretionary'), { 2029: 4, 2030: 6 }],
      [31, OUT('8004', 'Trust Fund'), { 2029: 1, 2030: 3 }],
      [32, OUT('800410', 'Federal Contributions'), { 2029: -5, 2030: -9 }],
      // Nothing paid out and no budget authority: left out. Nothing paid out but budget authority: kept, at $0.
      [33, OUT('0100', 'Dormant Fund'), {}],
      [34, OUT('0200', 'New Fund'), {}],
    ],
    budauth: [
      [40, AUTH('8004', 'Trust Fund'), { 2029: 7, 2030: 8 }],
      [41, AUTH('0200', 'New Fund'), { 2030: 2.5 }],
      // Budget authority in a subfunction where the account has no row of outlays: no net outlays to give, left out.
      [42, AUTH('0300', 'Reserve Fund'), { 2030: 99 }],
      // The same account's budget authority in another function's subfunction is not this subfunction's.
      [43, { ...AUTH('8004', 'Trust Fund'), I: '051' }, { 2030: 50 }],
    ],
  });
  const files = build(e);
  const [y2029, y2030] = files.map(energy);
  assert.equal(files[1].functions['function.national_defense'].subfunctions[0].accounts.some((x) => x.key === '009-38-8004'), false);
  const by = (s) => Object.fromEntries(s.accounts.map((a) => [a.key, a]));
  const a = by(y2030);
  assert.deepEqual(Object.keys(a), ['100-00-2700', '009-38-8004', '009-38-0200', '009-38-800410']);
  assert.deepEqual(a['009-38-8004'], {
    key: '009-38-8004', treasury_account: '075-8004', name: 'Trust Fund', agency: 'Department of Examples', bureau: 'Bureau of Examples',
    value: 9, calc: 'sum', rows: [[30, 'Discretionary · Nongrant · On-budget', '0.006'], [31, 'Mandatory · Nongrant · On-budget', '0.003']],
    budget_authority: 8, budget_authority_rows: [[40, 'Mandatory · On-budget', '0.008']],
  });
  assert.deepEqual([a['009-38-8004'].cents.value, a['009-38-8004'].cents.budget_authority], [900n, 800n]);
  // An account below zero is kept and counted; one row is copied, not added. OMB's own six-digit receipt accounts are not a Treasury symbol.
  assert.deepEqual([a['009-38-800410'].value, a['009-38-800410'].calc, a['009-38-800410'].treasury_account, a['009-38-800410'].budget_authority, a['009-38-800410'].budget_authority_rows], [-9, 'row', null, null, []]);
  assert.deepEqual([a['009-38-0200'].value, a['009-38-0200'].budget_authority, a['009-38-0200'].rows], [0, 2.5, [[34, 'Mandatory · Nongrant · On-budget', '0']]]);
  // 2029: the new fund had no budget authority yet, so it is left out.
  assert.deepEqual(Object.keys(by(y2029)), ['100-00-2700', '009-38-8004', '009-38-800410']);
  // Largest first, and the accounts still add up to the subfunction's published amount.
  assert.deepEqual(y2030.accounts.map((x) => x.value), [...y2030.accounts.map((x) => x.value)].sort((p, q) => q - p));
});

test('the accounts take nothing from OMB\'s estimate columns', () => {
  const plain = build(edition());
  // Every amount of the estimate year changed, in the database and in the tables.
  const estimate = String(EDITION);
  const changed = build(edition({
    change: (name, rows) => {
      if (DATABASE[name]) {
        const col = databaseColumns(name, rows[0].cells, EDITION).get(EDITION);
        return rows.map((r, i) => (i === 0 ? r : { ...r, cells: { ...r.cells, [col]: '123456' } }));
      }
      if (!['3.2', '5.1'].includes(name)) return rows;
      const head = rows.find((r) => Object.values(r.cells).some((v) => v === `${estimate} estimate`));
      const col = Object.entries(head.cells).find(([, v]) => v === `${estimate} estimate`)[0];
      return rows.map((r) => (r === head || r.cells[col] === undefined ? r : { ...r, cells: { ...r.cells, [col]: '999' } }));
    },
  }));
  assert.deepEqual(JSON.parse(JSON.stringify(changed)), JSON.parse(JSON.stringify(plain)));
  for (const file of plain) {
    for (const f of Object.values(file.functions)) for (const c of [f.omb_total, f.budget_authority, ...f.subfunctions.map((s) => s.amount)]) assert.equal(c.column, String(file.fiscal_year));
  }
});

test('the build stops when an account\'s outlays would vanish: a subfunction Table 3.2 does not have, Allowances in an actual year, a blank amount', () => {
  assert.throws(() => build(edition({ outlays: [[30, { ...OUT('0400', 'Lost Fund'), I: '279' }, { 2030: 5 }], [31, OUT('0401', 'Offset'), { 2030: -5 }]] })), /"Lost Fund" \(account 009-38-0400\) has outlays in 2030 in subfunction 279, which Table 3\.2 does not have/);
  assert.throws(() => build(edition({ outlays: [[30, { ...OUT('0400', 'Reserve'), I: '921' }, { 2029: 5 }], [31, OUT('0401', 'Offset'), { 2029: -5 }]] })), /has outlays in 2029, an actual year, in subfunction 921, under Allowances/);
  // An account with no amount in a year that has none anywhere is fine; a blank cell in an actual year is not an amount.
  assert.doesNotThrow(() => build(edition({ outlays: [[30, { ...OUT('0400', 'Reserve'), I: '921' }, {}]] })));
  const blank = edition({ change: (name, rows) => (name === 'outlays' ? rows.map((r, i) => (i === 3 ? { ...r, cells: { ...r.cells, [databaseColumns('outlays', rows[0].cells, EDITION).get(2030)]: '' } } : r)) : rows) });
  assert.throws(() => build(blank), /OMB Public Budget Database, outlays, worksheet row 4, column [A-Z]+ \(2030\) holds "", not an amount/);
});

test('beside OMB\'s total, Treasury\'s amount for the purpose: as the next September statement restated it, else the year\'s own', () => {
  const years = [statement(2029, { 'function.energy': fig(10) }), statement(2030, { 'function.energy': fig(12, 11) })];
  const [y2029, y2030] = build(edition(), years);
  assert.deepEqual(y2029.functions['function.energy'].treasury, { value: 11, figure_id: 'function.energy', from: 'statement of 2030-09-30, prior-year column' });
  assert.deepEqual(y2030.functions['function.energy'].treasury, { value: 12, figure_id: 'function.energy', from: 'statement of 2030-09-30' });
  assert.equal(y2030.functions['function.medicare'].treasury, null);
  // A year in progress has no September statement: the year before keeps its own, and the year itself has none.
  const [own, none] = build(edition(), [years[0], { ...years[1], complete: false }]);
  assert.deepEqual(own.functions['function.energy'].treasury, { value: 10, figure_id: 'function.energy', from: 'statement of 2029-09-30' });
  assert.equal(none.functions['function.energy'].treasury, null);
  assert.equal(treasuryPart(new Map(), 2030, 'function.energy'), null);
});

// ---- The President's request (a made-up edition with a year in progress and a year requested) ----

/** The made-up edition as the Budget for the year after its estimate: its estimate year copied as the next, every amount doubled. */
function withRequestYear() {
  const next = String(EDITION + 1), est = `${EDITION} estimate`;
  const double = (v) => (/^-?\d+(\.\d+)?$/.test(v) ? units(Number(v) * 2e6, 6) : v);
  const e = ombEdition({
    change: (name, rows) => {
      if (name === '2.1') {
        const at = rows.findIndex((r) => r.cells.A === est);
        return [...rows.slice(0, at + 1), { line: 900, cells: Object.fromEntries(Object.entries(rows[at].cells).map(([k, v]) => [k, k === 'A' ? `${next} estimate` : double(v)])) }, ...rows.slice(at + 1)];
      }
      if (name !== '3.1') return rows;
      const head = rows.find((r) => r.cells.A === 'Superfunction and Function');
      const col = Object.entries(head.cells).find(([, v]) => v === est)[0];
      const added = letter(Object.keys(head.cells).length);
      return rows.map((r) => (r === head ? { ...r, cells: { ...r.cells, [added]: `${next} estimate` } } : r.cells[col] === undefined ? r : { ...r, cells: { ...r.cells, [added]: double(r.cells[col]) } }));
    },
  });
  return readTables(e.tables);
}

test('request.json: OMB\'s estimate for the year in progress and the request for the Budget\'s year, each from its estimate column, with Treasury\'s figure once the year is over', () => {
  const tables = withRequestYear();
  const last = tables['1.1'].last;
  const ed = { budget_year: EDITION + 1, title: 'A made-up Budget', released: '2031-02-01' };
  const r = requestOf({ tables, years: [], edition: ed });
  assert.deepEqual([r.edition, r.last_actual_year, r.estimate_year, r.request_year, r.released], [EDITION + 1, last, last + 1, EDITION + 1, '2031-02-01']);
  assert.equal(r.title, `The President's Budget for Fiscal Year ${EDITION + 1}`);
  // Every function of Table 3.1, Allowances included (it has no figure of Treasury's), each from the estimate columns only.
  assert.deepEqual(r.functions.map((f) => f.code), FUNCTIONS.map((f) => f.code));
  assert.equal(r.functions.find((f) => f.code === '920').figure_id, null);
  const fn = functionRows(tables['3.1']);
  for (const f of r.functions) {
    assert.deepEqual([f.estimate.column, f.request.column, f.estimate.table, f.estimate.row], [`${last + 1} estimate`, `${EDITION + 1} estimate`, '3.1', fn.byCode.get(f.code).line]);
    assert.equal(f.treasury_actual, null);
  }
  assert.deepEqual([r.totals.receipts.estimate.label, r.totals.receipts.request.label, r.totals.receipts.estimate.column], [`${last + 1} estimate`, `${EDITION + 1} estimate`, 'Total Receipts: Total']);
  assert.equal(r.totals.outlays.estimate.label, 'Total, Federal outlays');
  // The balance is calculated: receipts minus outlays, exactly.
  for (const key of ['estimate', 'request']) assert.equal(r.totals.balance.cents[key], r.totals.receipts[key].cents - r.totals.outlays[key].cents);
  assert.equal(r.totals.balance.calc, 'difference');
  assert.notEqual(r.totals.outlays.request.value, r.totals.outlays.estimate.value);
  // Once Treasury's September statement for the estimate year exists, its figure stands beside OMB's estimate.
  const done = statement(last + 1, { 'function.energy': fig(10), 'outlays.total': fig(1005), 'receipts.total': fig(805), balance: fig(-200) });
  const withActual = requestOf({ tables, years: [done, { ...statement(last + 2, {}), complete: false }], edition: ed });
  assert.deepEqual(withActual.functions.find((f) => f.code === '270').treasury_actual, { value: 10, figure_id: 'function.energy', file: `fiscal-years/${last + 1}.json` });
  assert.deepEqual([withActual.totals.outlays.treasury_actual.value, withActual.totals.receipts.treasury_actual.value, withActual.totals.balance.treasury_actual.value], [1005, 805, -200]);
  assert.equal(requestOf({ tables, years: [{ ...done, complete: false }], edition: ed }).totals.outlays.treasury_actual, null);
});

test('request.json is built only from an edition with a year between its last actual year and the year it is for', () => {
  const tables = readTables(ombEdition().tables);
  assert.throws(() => requestOf({ tables, years: [], edition: MADE }), /gives 2030 as its last actual year, so it has no year in progress apart from the year it is for/);
  assert.throws(() => requestOf({ tables, years: [], edition: { ...MADE, budget_year: EDITION + 1 } }), /Table 3\.1: it has no estimate for 2032 \(total outlays\)/);
  assert.equal(requestOf({ tables: { ...tables, '2.1': undefined }, years: [], edition: MADE }), null);
});

// ---- Over the saved files and the export (they exist once `opengov update` has downloaded the pinned edition) ----

const EXPORT = join(ROOT, 'data/export');
const read = (p) => JSON.parse(readFileSync(join(EXPORT, p), 'utf8'));
const index = existsSync(join(EXPORT, 'index.json')) ? read('index.json') : null;
const SAVED = (name) => join(ROOT, `data/raw/${TABLE_IDS.includes(name) ? 'omb_historical_tables' : 'omb_budget_database'}/${OMB_EDITION}-${name}.json`);
const saved = ['1.1', '2.1', '3.1', '3.2', '5.1', 'outlays', 'budauth'].every((n) => existsSync(SAVED(n)));
const noAccounts = saved && index?.fiscal_years.some((y) => y.accounts_file) ? false : 'the pinned edition\'s tables and database, or the accounts files, are not saved';
const file = (name) => JSON.parse(readFileSync(SAVED(name), 'utf8'));
const tables = noAccounts ? null : readTables(Object.fromEntries(['1.1', '2.1', '3.1', '3.2', '5.1'].map((t) => [t, file(t)])));
const LAST = tables?.['1.1'].last;
/** Whole cents of a decimal text times 10^zeros, from its digits. */
const centsOf = (text, zeros) => {
  const [int, frac = ''] = text.replace('-', '').split('.');
  const c = BigInt(int + frac.padEnd(zeros + 2, '0').slice(0, zeros + 2));
  return text.startsWith('-') ? -c : c;
};
const dollars = (cents) => Number(`${cents < 0n ? '-' : ''}${(cents < 0n ? -cents : cents) / 100n}.${String((cents < 0n ? -cents : cents) % 100n).padStart(2, '0')}`);
const abs = (n) => (n < 0n ? -n : n);
const fiscalYear = (fy) => read(`fiscal-years/${fy}.json`);

test('accounts files: exactly one for each year from 2015 to OMB\'s last actual year, and none for a year OMB gives only as an estimate', { skip: noAccounts }, () => {
  const withFile = index.fiscal_years.filter((y) => y.accounts_file).map((y) => y.fiscal_year);
  assert.deepEqual(withFile, Array.from({ length: LAST - ACCOUNTS_FROM + 1 }, (_, i) => ACCOUNTS_FROM + i));
  for (const y of index.fiscal_years) assert.equal(y.accounts_file, y.fiscal_year <= LAST ? `accounts/${y.fiscal_year}.json` : null, String(y.fiscal_year));
  for (const fy of withFile) assert.equal(read(`accounts/${fy}.json`).edition, OMB_EDITION);
  assert.equal(existsSync(join(EXPORT, `accounts/${LAST + 1}.json`)), false);
});

test('accounts files: in every year and subfunction the accounts add up to Table 3.2 within $1 million, beneath OMB\'s published function and subfunction amounts', { skip: noAccounts }, () => {
  const s32 = subfunctionRows(tables['3.2']), s51 = subfunctionRows(tables['5.1']);
  const cellText = (t, c) => file(t).rows.find((r) => r.line === c.row) && publishedText(file(t).rows.find((r) => r.line === c.row).cells[tables[t].yearColumn.get(Number(c.column))], t);
  let subs = 0;
  for (let fy = ACCOUNTS_FROM; fy <= LAST; fy++) {
    const a = read(`accounts/${fy}.json`);
    for (const f of FUNCTIONS.filter((x) => x.id)) {
      const x = a.functions[f.id], at = `${fy} ${f.id}`;
      assert.deepEqual([x.omb_total.table, x.omb_total.row, x.omb_total.column, x.omb_total.text], ['3.2', s32.functions.get(f.code).line, String(fy), cellText('3.2', x.omb_total)], at);
      assert.deepEqual([x.budget_authority.table, x.budget_authority.row, x.budget_authority.text], ['5.1', s51.functions.get(f.code).line, cellText('5.1', x.budget_authority)], at);
      for (const s of x.subfunctions) {
        subs++;
        assert.deepEqual([s.amount.row, s.amount.text], [s32.subfunctions.get(s.code).line, cellText('3.2', s.amount)], `${at} ${s.code}`);
        const own = s.amount.text in PLACEHOLDERS ? 0n : centsOf(s.amount.text, 6);
        const parts = s.accounts.reduce((t, acc) => t + acc.rows.reduce((u, [, , text]) => u + centsOf(text, 3), 0n), 0n);
        assert.ok(abs(own - parts) <= 100_000_000n, `${at} ${s.code}: Table 3.2 gives ${s.amount.text} million, the accounts add up to ${dollars(parts)}`);
      }
      // Every subfunction of the function in Table 3.2, and only those.
      assert.deepEqual(x.subfunctions.map((s) => s.code), [...s32.subfunctions.keys()].filter((c) => functionOf(c) === f.code), at);
    }
  }
  assert.ok(subs > 0);
});

test('accounts files: every account row is the saved database\'s row for that account, subfunction and year, and every account with outlays or budget authority is listed, those below zero included', { skip: noAccounts }, () => {
  const db = { outlays: file('outlays'), budauth: file('budauth') };
  const cols = Object.fromEntries(Object.entries(db).map(([k, f]) => [k, databaseColumns(k, f.rows[0].cells, OMB_EDITION)]));
  const byLine = Object.fromEntries(Object.entries(db).map(([k, f]) => [k, new Map(f.rows.map((r) => [r.line, r]))]));
  const id = (c) => `${c.A}-${c.C}-${c.E}|${c.I}`;
  let negative = 0;
  for (let fy = ACCOUNTS_FROM; fy <= LAST; fy++) {
    const a = read(`accounts/${fy}.json`);
    const listed = new Map();
    for (const f of Object.values(a.functions)) for (const s of f.subfunctions) for (const acc of s.accounts) {
      const at = `${fy} ${s.code} ${acc.key}`;
      listed.set(`${acc.key}|${s.code}`, acc);
      for (const [kind, rows] of [['outlays', acc.rows], ['budauth', acc.budget_authority_rows]]) {
        for (const [line, categories, text] of rows) {
          const r = byLine[kind].get(line);
          assert.equal(id(r.cells), `${acc.key}|${s.code}`, at);
          assert.equal(categories, (kind === 'outlays' ? [r.cells.K, r.cells.L, r.cells.M] : [r.cells.K, r.cells.L]).join(' · '), at);
          assert.equal(text, publishedText(r.cells[cols[kind].get(fy)], at), at);
        }
      }
      assert.equal(acc.value, dollars(acc.rows.reduce((t, [, , text]) => t + centsOf(text, 3), 0n)), at);
      if (acc.value < 0) negative++;
    }
    // Every account the database has, by account and subfunction, with a row of outlays and an amount of either kind.
    const expected = new Map();
    for (const kind of ['outlays', 'budauth']) {
      for (const r of db[kind].rows.slice(1)) {
        const k = id(r.cells), e = expected.get(k) ?? expected.set(k, { outlays: [], budauth: [] }).get(k);
        e[kind].push(r);
      }
    }
    for (const [k, e] of expected) {
      if (!e.outlays.length) continue;
      const amount = (kind) => e[kind].reduce((t, r) => t + centsOf(publishedText(r.cells[cols[kind].get(fy)], k), 3), 0n);
      const has = amount('outlays') !== 0n || (e.budauth.length > 0 && amount('budauth') !== 0n);
      assert.equal(listed.has(k), has, `${fy} ${k}`);
      if (has) assert.deepEqual([listed.get(k).rows.length, listed.get(k).budget_authority_rows.length], [e.outlays.length, e.budauth.length], `${fy} ${k}`);
    }
  }
  assert.ok(negative > 0, 'no account below zero is listed');
});

test('accounts files: beside OMB\'s total, Treasury\'s amount for the purpose as the next September statement restated it, else the year\'s own', { skip: noAccounts }, () => {
  for (let fy = ACCOUNTS_FROM; fy <= LAST; fy++) {
    const a = read(`accounts/${fy}.json`);
    const next = index.fiscal_years.find((y) => y.fiscal_year === fy + 1 && y.complete);
    for (const [id, f] of Object.entries(a.functions)) {
      const later = next ? fiscalYear(fy + 1).figures[id] : null;
      const expected = later && later.prior !== null ? { value: later.prior, figure_id: id, from: `statement of ${next.record_date}, prior-year column` } : { value: fiscalYear(fy).figures[id].value, figure_id: id, from: `statement of ${fiscalYear(fy).record_date}` };
      assert.deepEqual(f.treasury, expected, `${fy} ${id}`);
    }
  }
});

test('accounts: OMB\'s estimate columns of the saved database feed no account', { skip: noAccounts }, () => {
  const db = { outlays: file('outlays'), budauth: file('budauth') };
  const later = (kind) => [...databaseColumns(kind, db[kind].rows[0].cells, OMB_EDITION)].filter(([fy]) => fy !== 'TQ' && fy > LAST).map(([, col]) => col);
  const scrambled = Object.fromEntries(Object.entries(db).map(([kind, f]) => [kind, { ...f, rows: f.rows.map((r, i) => (i === 0 ? r : { ...r, cells: { ...r.cells, ...Object.fromEntries(later(kind).map((c) => [c, '-1'])) } })) }]));
  const plain = accountsOf({ tables, database: db, years: [], edition: editionOf(OMB_EDITION) });
  const changed = accountsOf({ tables, database: scrambled, years: [], edition: editionOf(OMB_EDITION) });
  assert.ok(later('outlays').length > 0);
  assert.deepEqual(JSON.parse(JSON.stringify(changed)), JSON.parse(JSON.stringify(plain)));
});

test('request.json: the year after OMB\'s last actual year is its estimate, the Budget\'s own year the request, each an estimate column of the saved tables, with Treasury\'s September figure beside the estimate', { skip: noAccounts || (index.files.request ? false : 'request.json is not written') }, () => {
  const r = read(index.files.request);
  assert.deepEqual([r.edition, r.last_actual_year, r.estimate_year, r.request_year], [OMB_EDITION, LAST, LAST + 1, OMB_EDITION]);
  assert.deepEqual([r.title, r.released], [`The President's Budget for Fiscal Year ${OMB_EDITION}`, editionOf(OMB_EDITION).released]);
  // Every amount is an estimate, for a year after the last actual one: a column or row headed "{year} estimate".
  const named = (c, fy) => (c.table === '2.1' ? c.label : c.column) === `${fy} estimate`;
  const cells = [...r.functions.flatMap((f) => [[f.estimate, r.estimate_year], [f.request, r.request_year]]), ...['outlays', 'receipts'].flatMap((k) => [[r.totals[k].estimate, r.estimate_year], [r.totals[k].request, r.request_year]])];
  for (const [c, fy] of cells) {
    assert.ok(fy > LAST && named(c, fy), `${c.table} row ${c.row}: ${c.column} / ${c.label}`);
    const row = file(c.table).rows.find((x) => x.line === c.row);
    assert.ok(Object.entries(row.cells).some(([k, v]) => k !== 'A' && publishedText(v, c.table) === c.text), `${c.table} row ${c.row}: "${c.text}"`);
    assert.equal(c.value, c.text in PLACEHOLDERS ? null : dollars(centsOf(c.text, 6)));
  }
  assert.deepEqual(r.functions.map((f) => [f.code, f.figure_id]), FUNCTIONS.map((f) => [f.code, f.id]));
  // The functions add up to total outlays within OMB's rounding ($10 million, as Table 3.1's actual years are held to).
  for (const key of ['estimate', 'request']) {
    const parts = r.functions.reduce((t, f) => t + (f[key].text in PLACEHOLDERS ? 0n : centsOf(f[key].text, 6)), 0n);
    assert.ok(abs(parts - centsOf(r.totals.outlays[key].text, 6)) <= 1_000_000_000n, key);
    assert.equal(r.totals.balance[key], dollars(centsOf(r.totals.receipts[key].text, 6) - centsOf(r.totals.outlays[key].text, 6)));
  }
  // Treasury's figure for the estimate year: its September statement's, once that exists.
  const done = index.fiscal_years.find((y) => y.fiscal_year === r.estimate_year && y.complete);
  const F = done ? fiscalYear(r.estimate_year).figures : null;
  const actual = (id) => (F ? { value: F[id].value, figure_id: id, file: `fiscal-years/${r.estimate_year}.json` } : null);
  for (const f of r.functions) assert.deepEqual(f.treasury_actual, f.figure_id ? actual(f.figure_id) : null, f.code);
  assert.deepEqual([r.totals.outlays.treasury_actual, r.totals.receipts.treasury_actual, r.totals.balance.treasury_actual], [actual('outlays.total'), actual('receipts.total'), actual('balance')]);
});
