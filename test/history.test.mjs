// OMB's Historical Tables read (src/history.mjs), and the gap year by year since 1940 (history.json). Made-up tables
// (test/omb-fixture.mjs) for each rule of reading them; the saved tables and the export for the relations that must hold
// of the real data. No amount, date or count a refresh can change is written here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, cp, rm, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { readTable, readTables, functionRows, subfunctionRows, rowCell, columnCell, publishedText, historyOf, editionOf, TABLE_IDS, FUNCTIONS, RECEIPTS, HISTORY_FROM, FIRST_TREASURY_YEAR, PLACEHOLDERS } from '../src/history.mjs';
import { ombChecks } from '../src/validate.mjs';
import { compute, writeExport } from '../src/build.mjs';
import { OMB_EDITION } from '../src/sources.mjs';
import { ombEdition, EDITION } from './omb-fixture.mjs';
import { ROOT } from './database.mjs';

const made = (change) => ombEdition({ change }).tables;
const withRows = (name, edit) => made((n, rows) => (n === name ? edit(rows) : rows));
const throwsOn = (name, edit, pattern) => assert.throws(() => readTable(name, withRows(name, edit)[name]), pattern);

test('a table is read only when it is the table asked for, with its header cells and every year once and in order', () => {
  for (const t of TABLE_IDS) assert.doesNotThrow(() => readTable(t, made()[t]), t);
  // Another table at the address of this one (GovInfo numbers its files by their place in the volume).
  throwsOn('1.2', (rows) => rows.map((r) => (r.line === 1 ? { ...r, cells: { A: 'Table 1.1 - SUMMARY OF RECEIPTS' } } : r)), /cell A1 reads "Table 1\.1 - SUMMARY OF RECEIPTS", not "Table 1\.2 - \.\.\."/);
  // A header cell gone or renamed: a column has been added, removed or renamed.
  throwsOn('7.1', (rows) => rows.map((r) => (r.line === 4 ? { ...r, cells: { D: 'Total', F: 'Other' } } : r)), /the header cell E4 reads null, not "Federal Reserve System"/);
  throwsOn('2.1', (rows) => rows.map((r) => (r.line === 3 ? { ...r, cells: { ...r.cells, C: 'Excise Taxes' } } : r)), /the header cell C3 reads "Excise Taxes", not "Corporation Income Taxes"/);
  // A year missing, or an estimate for a year also given as actual.
  throwsOn('1.1', (rows) => rows.filter((r) => r.cells.A !== '2029' || r.line < 5).concat([{ line: 99, cells: { A: '2028', B: '1', C: '1', D: '0' } }]), /its years run 2030, 2028: a year is missing or out of order/);
  throwsOn('10.1', (rows) => rows.map((r) => (r.cells.A === '2031 estimate' ? { ...r, cells: { ...r.cells, A: '2030 estimate' } } : r)), /an estimate for 2030, a year it also gives as actual/);
  // In a table with a year per column, every header cell must be a year, "TQ" or an estimate.
  throwsOn('3.1', (rows) => rows.map((r) => (r.line === 2 ? { ...r, cells: { ...r.cells, E: 'Average' } } : r)), /the header row 2 has a column that is not a year: E "Average"/);
  // The transition quarter only between 1976 and 1977.
  throwsOn('7.1', (rows) => [...rows.slice(0, 5), { line: 50, cells: { A: 'TQ', B: '1' } }, ...rows.slice(5)], /its transition quarter is not between 1976 and 1977/);
});

test('Table 3.1: only the block in millions of dollars is read, every label must be a function OpenGov knows, and each once', () => {
  const t = readTables(made());
  const fn = functionRows(t['3.1']);
  assert.deepEqual([...fn.byCode.keys()].sort(), FUNCTIONS.map((f) => f.code).sort());
  assert.equal(fn.total.label, 'Total, Federal outlays');
  // The superfunctions and the on- and off-budget lines are passed over; the percentages below the block are never read.
  const unknown = readTable('3.1', withRows('3.1', (rows) => rows.map((r) => (r.cells.A === 'Energy' ? { ...r, cells: { ...r.cells, A: 'Energy and Water' } } : r)))['3.1']);
  assert.throws(() => functionRows(unknown), /row \d+, "Energy and Water", is not a budget function OpenGov knows/);
  const twice = readTable('3.1', withRows('3.1', (rows) => rows.map((r) => (r.cells.A === 'Agriculture' ? { ...r, cells: { ...r.cells, A: 'Energy' } } : r)))['3.1']);
  assert.throws(() => functionRows(twice), /the function "Energy" is given twice/);
});

test('Tables 3.2 and 5.1: each function\'s total is its "Total, ..." row, or its only subfunction; a subfunction given in detail is read from its subtotal', () => {
  const t = readTables(made());
  for (const name of ['3.2', '5.1']) {
    const s = subfunctionRows(t[name]);
    assert.equal(s.functions.size, FUNCTIONS.length);
    assert.equal(s.functions.get('050').label, 'Total, National Defense');
    assert.equal(s.functions.get('270').label, '271 Energy, the only subfunction');
    assert.equal(s.subfunctions.get('051').label, '051 Subtotal, Department of Defense-Military');
    assert.equal(s.total.label, name === '5.1' ? 'Total budget authority' : 'Total outlays');
  }
  const noTotal = readTable('3.2', withRows('3.2', (rows) => rows.filter((r) => r.cells.A !== 'Total, Income Security'))['3.2']);
  assert.throws(() => subfunctionRows(noTotal), /the function 600 Income Security has 2 subfunctions and no row "Total, Income Security"/);
});

test('a cell: OMB\'s marks are no amount, never zero, and kept as published; a number is its shortest form, exactly', () => {
  const t = readTables(made());
  const misc = rowCell(t['2.5'], 2030, 'miscellaneous_receipts');
  assert.deepEqual([misc.value, misc.text, misc.cents], [null, '-*', null]);
  assert.equal(Object.keys(PLACEHOLDERS).length, 5);
  const allowances = columnCell(t['3.1'], functionRows(t['3.1']).byCode.get('920'), 2030);
  assert.deepEqual([allowances.value, allowances.text], [null, '..........']);
  // Excel writes a number to 17 digits; the text is the shortest form of the same number.
  assert.equal(publishedText('4.0999999999999996', 'x'), '4.1');
  assert.equal(publishedText('420.0', 'x'), '420');
  assert.throws(() => publishedText('12 3', 'Table 9.9, row 1'), /Table 9\.9, row 1 holds "12 3", which is neither a number nor one of OMB's marks/);
  const r = rowCell(t['1.1'], 2030, 'receipts');
  assert.deepEqual([r.value, r.text, r.unit, r.table, r.label, r.column], [805, '0.000805', 'millions', '1.1', '2030', 'Total: Receipts']);
  assert.equal(r.cents, 80500n);
  assert.equal(JSON.stringify(r).includes('cents'), false);
});

// ---- Over the saved tables and the export (they exist once `opengov update` has downloaded the pinned edition) ----

const SAVED = (t) => join(ROOT, `data/raw/omb_historical_tables/${OMB_EDITION}-${t}.json`);
const haveTables = TABLE_IDS.every((t) => existsSync(SAVED(t)));
const HISTORY = join(ROOT, 'data/export/history.json');
const noHistory = haveTables && existsSync(HISTORY) ? false : 'the pinned edition of OMB\'s tables, or history.json, is not saved';
const history = noHistory ? null : JSON.parse(readFileSync(HISTORY, 'utf8'));
const fiscalYear = (fy) => JSON.parse(readFileSync(join(ROOT, `data/export/fiscal-years/${fy}.json`), 'utf8'));
const savedFile = (t) => JSON.parse(readFileSync(SAVED(t), 'utf8'));
const ZEROS = { millions: 6, billions: 9 };
/** A decimal text times 10^zeros, as whole cents: exact, from its digits. */
const toCents = (text, zeros) => {
  const [int, frac = ''] = text.replace('-', '').split('.');
  const c = BigInt(int + frac.padEnd(zeros + 2, '0').slice(0, zeros + 2));
  return text.startsWith('-') ? -c : c;
};

test('history.json: every fiscal year from 1940 to the newest finished one, once and in order, with no estimate and no transition quarter', { skip: noHistory }, () => {
  const index = JSON.parse(readFileSync(join(ROOT, 'data/export/index.json'), 'utf8'));
  const newest = Math.max(...index.fiscal_years.filter((y) => y.complete).map((y) => y.fiscal_year));
  assert.deepEqual(history.years.map((y) => y.fiscal_year), Array.from({ length: newest - HISTORY_FROM + 1 }, (_, i) => HISTORY_FROM + i));
  assert.equal(history.years.some((y) => typeof y.fiscal_year !== 'number'), false);
  // OMB's before 2015, Treasury's statements from 2015; OMB's cells for each year it gives as actual, the overlap included.
  for (const y of history.years) {
    assert.equal(y.drawn_from, y.fiscal_year < FIRST_TREASURY_YEAR ? 'omb' : 'treasury', String(y.fiscal_year));
    assert.equal(y.omb !== null, y.fiscal_year <= history.seam.omb_last_actual, String(y.fiscal_year));
    assert.equal(y.treasury !== null, y.fiscal_year >= FIRST_TREASURY_YEAR, String(y.fiscal_year));
  }
  assert.equal(history.seam.first_treasury_year, FIRST_TREASURY_YEAR);
  assert.equal(history.transition_quarter.period, 'July to September 1976');
  assert.equal(history.transition_quarter.receipts.label, 'TQ');
  assert.deepEqual(index.omb_edition, { budget_year: history.edition.budget_year, title: history.edition.title, released: history.edition.released });
  assert.equal(index.files.history, 'history.json');
});

test('history.json: before 2015 the drawn amounts are OMB\'s cells; from 2015 they are the September statement\'s own figures', { skip: noHistory }, () => {
  for (const y of history.years) {
    if (y.drawn_from === 'omb') {
      assert.deepEqual([y.receipts, y.outlays, y.balance], [y.omb.receipts.value, y.omb.outlays.value, y.omb.balance.value], String(y.fiscal_year));
      assert.equal(y.net_interest, y.omb.functions['function.net_interest'].value);
      assert.deepEqual([y.net_interest_src, y.debt_public_budget_src], ['omb_historical_tables', y.debt_public_budget === null ? null : 'omb_historical_tables']);
      assert.equal(y.debt_public_budget, y.omb.debt.public.value);
    } else {
      const F = fiscalYear(y.fiscal_year).figures;
      assert.deepEqual([y.receipts, y.outlays, y.balance, y.net_interest], [F['receipts.total'].value, F['outlays.total'].value, F.balance.value, F['function.net_interest'].value], String(y.fiscal_year));
      assert.equal(y.debt_public_budget, F['debt.public_budget']?.value ?? null);
      assert.equal(y.treasury.file, `fiscal-years/${y.fiscal_year}.json`);
    }
  }
  // The seam: Treasury's own figures for 2014, from the prior-year column of its September 2015 statement.
  const F = fiscalYear(FIRST_TREASURY_YEAR).figures;
  assert.deepEqual([history.seam.treasury_2014.receipts, history.seam.treasury_2014.outlays, history.seam.treasury_2014.balance], [F['receipts.total'].prior, F['outlays.total'].prior, F.balance.prior]);
  // The year-end debt is Historical Debt Outstanding's in every year.
  const debt = new Map(JSON.parse(readFileSync(join(ROOT, 'data/export/debt.json'), 'utf8')).map((d) => [d.fiscal_year, d]));
  for (const y of history.years) assert.deepEqual([y.debt_total, y.debt_total_date], [debt.get(y.fiscal_year).value, debt.get(y.fiscal_year).date], String(y.fiscal_year));
});

test('history.json: every OMB cell is its published text times its unit, and that text is in the saved table at that row', { skip: noHistory }, () => {
  const files = Object.fromEntries(TABLE_IDS.map((t) => [t, savedFile(t)]));
  let n = 0;
  const check = (c, where) => {
    if (!c) return;
    n++;
    const row = files[c.table].rows.find((r) => r.line === c.row);
    assert.ok(row, `${where}: no row ${c.row} in Table ${c.table}`);
    assert.ok(Object.entries(row.cells).some(([col, v]) => col !== 'A' && publishedText(v, where) === c.text), `${where}: "${c.text}" is not in row ${c.row} of Table ${c.table}`);
    assert.equal(c.raw_path, `data/raw/omb_historical_tables/${OMB_EDITION}-${c.table}.json`);
    assert.equal(c.url, files[c.table].request.url);
    if (c.text in PLACEHOLDERS) return assert.equal(c.value, null, where);
    if (c.unit === 'percent') return assert.equal(c.value, Number(c.text), where);
    // Dollars: the nearest number to the exact cents of the text times 10^6 (millions) or 10^9 (billions).
    const cents = toCents(c.text, ZEROS[c.unit]);
    assert.equal(c.value, Number(`${cents < 0n ? '-' : ''}${(cents < 0n ? -cents : cents) / 100n}.${String((cents < 0n ? -cents : cents) % 100n).padStart(2, '0')}`), where);
  };
  for (const y of history.years.filter((y) => y.omb)) {
    const o = y.omb, at = String(y.fiscal_year);
    [o.receipts, o.outlays, o.balance, ...Object.values(o.pct_gdp), ...Object.values(o.receipts_by_source), ...Object.values(o.functions), ...Object.values(o.debt), o.budget_authority_total].forEach((c) => check(c, at));
    assert.deepEqual(Object.keys(o.functions).sort(), FUNCTIONS.filter((f) => f.id).map((f) => f.id).sort());
    assert.deepEqual(Object.keys(o.receipts_by_source).sort(), RECEIPTS.map((r) => r.id).sort());
    // A table with a year per row labels each cell with its year; one with a year per column names the year as its column.
    assert.equal(o.receipts.label, at);
    assert.equal(o.functions['function.net_interest'].column, at);
  }
  Object.values(history.transition_quarter).filter((c) => typeof c === 'object').forEach((c) => check(c, 'TQ'));
  assert.ok(n > 1000);
});

test('removing the transition quarter or an estimate from a table changes no year of history, no GDP and no check', { skip: noHistory }, () => {
  const files = Object.fromEntries(TABLE_IDS.map((t) => [t, savedFile(t)]));
  const drop = (name, file) => {
    const head = name === '3.1' ? 2 : 3;
    const notYear = (label) => label === 'TQ' || / estimate$/.test(label);
    const keep = Object.fromEntries(Object.entries(file.rows.find((r) => r.line === head)?.cells ?? {}).map(([col, label]) => [col, !(['3.1', '3.2', '5.1'].includes(name) && notYear(label))]));
    const rows = file.rows.filter((r) => !notYear(String(r.cells.A ?? '')) || ['3.1', '3.2', '5.1'].includes(name)).map((r) => ({ ...r, cells: Object.fromEntries(Object.entries(r.cells).filter(([col]) => keep[col] !== false)) }));
    return { ...file, rows };
  };
  const base = readTables(files);
  const without = readTables(Object.fromEntries(TABLE_IDS.map((t) => [t, drop(t, files[t])])));
  // Something was removed from every table that had it.
  assert.ok(TABLE_IDS.some((t) => (files[t].rows.length !== drop(t, files[t]).rows.length)));
  const ctx = (tables) => {
    // The statement years as the build hands them over: each figure with its amounts in whole cents.
    const span = Array.from({ length: history.years.at(-1).fiscal_year - FIRST_TREASURY_YEAR + 1 }, (_, i) => FIRST_TREASURY_YEAR + i);
    const years = span.map((fy) => ({ ...fiscalYear(fy), figures: Object.fromEntries(Object.entries(fiscalYear(fy).figures).map(([id, f]) => [id, { ...f, cents: { value: toCents(f.value.toFixed(2), 0), prior: f.prior === null ? null : toCents(f.prior.toFixed(2), 0) } }])) }));
    const debt = new Map(JSON.parse(readFileSync(join(ROOT, 'data/export/debt.json'), 'utf8')).map((d) => [d.fiscal_year, d]));
    const h = historyOf({ tables, years, debt, edition: editionOf(OMB_EDITION), span: (fy) => ({ months: 12, period: String(fy) }) });
    const checks = ombChecks({ years, omb: { edition: OMB_EDITION, tables, database: {}, entities: [], gdp: new Map() } }).map((r) => [r.check_id, r.fiscal_year, r.status, r.ours, r.theirs]);
    const gdp = Array.from({ length: 8 }, (_, i) => rowCell(tables['10.1'], 1940 + i, 'gdp')?.value);
    return { years: h.years, checks, gdp, tq: h.transition_quarter };
  };
  const a = ctx(base), b = ctx(without);
  assert.deepEqual(b.years, a.years);
  assert.deepEqual(b.checks, a.checks);
  assert.deepEqual(b.gdp, a.gdp);
  // Only the transition quarter itself goes, with Table 1.1's TQ row.
  assert.ok(a.tq.receipts && !b.tq.receipts);
});

test('only the pinned edition\'s files are read: a saved table of another edition changes nothing built', { skip: noHistory }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'opengov-history-'));
  try {
    await cp(join(ROOT, 'data/raw'), join(root, 'data/raw'), { recursive: true });
    await mkdir(join(root, 'validation'));
    await cp(join(ROOT, 'validation'), join(root, 'validation'), { recursive: true });
    // Table 1.1 of another edition, with every amount doubled, listed in the manifest with its own checksum. The edition is
    // one no run saves (a century before the pinned one), so it is never a file the download keeps: once the pin has moved,
    // the edition before is saved too, and this must not write over it.
    const key = `${OMB_EDITION - 100}-1.1`;
    const other = savedFile('1.1');
    const doubled = { ...other, record_date: key, rows: other.rows.map((r) => ({ ...r, cells: Object.fromEntries(Object.entries(r.cells).map(([k, v]) => [k, /^-?\d+$/.test(v) ? String(Number(v) * 2) : v])) })) };
    const path = `data/raw/omb_historical_tables/${key}.json`;
    const text = JSON.stringify(doubled) + '\n';
    writeFileSync(join(root, path), text);
    const manifest = JSON.parse(readFileSync(join(root, 'data/raw/manifest.json'), 'utf8'));
    const entry = manifest.files.find((f) => f.path === `data/raw/omb_historical_tables/${OMB_EDITION}-1.1.json`);
    manifest.files.push({ ...entry, path, record_date: key, sha256: createHash('sha256').update(text).digest('hex') });
    writeFileSync(join(root, 'data/raw/manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
    const built = await compute(root);
    assert.deepEqual(JSON.parse(JSON.stringify(built.history)), history);
    assert.ok(Object.values(built.history.edition.tables).every((t) => t.raw_path.includes(`/${OMB_EDITION}-`)));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('an export file whose data is no longer built is removed, not left behind: without Table 3.1 and the database\'s outlays, history.json, request.json and the accounts files go; without Table OFS-2, debt-holders.json and the Charts series of who holds the debt', { skip: noHistory }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'opengov-history-'));
  try {
    for (const dir of ['data/raw', 'data/export', 'validation']) await cp(join(ROOT, dir), join(root, dir), { recursive: true });
    // As a run leaves it when a pinned file is missing and its publisher does not answer: not on the disk, not in the manifest.
    const gone = [`omb_historical_tables/${OMB_EDITION}-3.1.json`, `omb_budget_database/${OMB_EDITION}-outlays.json`, 'ofs2_ownership.json'];
    for (const p of gone) await rm(join(root, 'data/raw', p));
    const manifest = JSON.parse(readFileSync(join(root, 'data/raw/manifest.json'), 'utf8'));
    manifest.files = manifest.files.filter((f) => !gone.some((p) => f.path === `data/raw/${p}`));
    writeFileSync(join(root, 'data/raw/manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
    const onDisk = () => readdirSync(join(root, 'data/export'), { recursive: true }).map((p) => p.split(sep).join('/')).filter((p) => p.endsWith('.json')).sort();
    const before = onDisk();
    const holdersSeries = (f) => /^charts\/series\/(holders\.[a-z_]+|fed_holdings)\.json$/.test(f);
    assert.ok(['history.json', 'request.json', 'debt-holders.json'].every((f) => before.includes(f)) && before.some((f) => f.startsWith('accounts/')) && before.some(holdersSeries));
    const data = await compute(root);
    assert.deepEqual([data.history, data.request, data.accounts, data.holders], [null, null, null, null]);
    await writeExport(root, data);
    const index = JSON.parse(readFileSync(join(root, 'data/export/index.json'), 'utf8'));
    assert.deepEqual([index.files.history, index.files.request, index.omb_edition, index.files.debt_holders], [null, null, null, null]);
    assert.ok(index.fiscal_years.every((y) => y.accounts_file === null));
    // Everything else is written again; only the files nothing names any more are gone.
    assert.deepEqual(onDisk(), before.filter((f) => f !== 'history.json' && f !== 'request.json' && f !== 'debt-holders.json' && !f.startsWith('accounts/') && !holdersSeries(f)));
    // The Charts catalog no longer lists them either, and the budget's series are Treasury's alone, without OMB's years.
    const catalog = JSON.parse(readFileSync(join(root, 'data/export/charts/catalog.json'), 'utf8'));
    assert.equal(catalog.series.some((s) => s.group === 'holders' || s.id === 'fed_holdings'), false);
    assert.deepEqual(catalog.series.find((s) => s.id === 'receipts').compilers.map((c) => c.publisher_short), ['Treasury']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('the made-up edition is the Budget for a year after its last actual year', () => {
  assert.equal(readTables(made())['1.1'].last, EDITION - 1);
});
