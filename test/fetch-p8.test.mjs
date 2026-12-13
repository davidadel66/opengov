// The real downloader, against the canned network, for the chart series of the spec's package P8: the Census Bureau's economic
// indicators (census_indicators, see "The Census Bureau's economic indicators" in src/fetch.mjs), its Table H-5 of household income
// (census_income) and FHFA's house price index (fhfa_hpi). A file of its own, so that it runs beside the other downloader tests.
//
// The canned network answers each source with made-up values here (madeUpIndicators, madeUpIncome, madeUpHpi), whatever is saved, so
// that a month the Census Bureau marks NA and a month FHFA gives no value for are always among them; the files saved are read back
// through the same writers once, to show the made-up files are written as the saved ones were. Nothing here assumes which months,
// quarters or years are saved.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rm, mkdir, cp } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { CENSUS_INDICATORS, INCOME_TABLE, FHFA_HPI, SOURCES, censusSeries, censusIdentifier } from '../src/sources.mjs';
import { CENSUS_PROGRAMS, readDataSet, indicatorRows, censusPeriod, updatedDay } from '../src/census-indicators.mjs';
import { incomeRows } from '../src/census-income.mjs';
import { fhfaReader } from '../src/fhfa.mjs';
import { readSheet } from '../src/xlsx.mjs';
import { saved as savedFile, has } from './fetch-harness.mjs';
import { SERIES } from '../src/charts-catalog.mjs';
import { writeDatabase } from '../src/build.mjs';
import { workbookOf } from './workbook.mjs';
import {
  NOW, later, copyOfSaved, rawOf, exportOf, run, manifestOf, fileOf, entryOf, editManifest, summaryOf, SAVED_CHECKS,
  indicatorsOf, madeUpIndicators, indicatorsCsv, incomeOf, madeUpIncome, incomeSheet, INCOME_SAVED, hpiOf, madeUpHpi, fhfaCsv,
} from './fetch-harness.mjs';

const P8 = ['census_indicators', 'census_income', 'fhfa_hpi'];
const pathOf = (src, key) => (key ? `data/raw/${src}/${key}.json` : `data/raw/${src}.json`);
const changedOf = (r, src) => r.changed.filter((c) => c.source === src).map((c) => [c.path, c.kind]);
const problemsOf = (r, src) => r.problems.filter((p) => p.source === src);
const unpublishedOf = (r, src) => r.unpublished.filter((u) => u.source === src);
/** Take every saved file of these sources out of a temporary project, as if none had ever been saved. */
async function forget(root, sources) {
  for (const f of (await manifestOf(root)).files.filter((x) => sources.includes(x.source))) await rm(join(root, f.path), { force: true });
  await editManifest(root, (m) => { m.files = m.files.filter((f) => !sources.includes(f.source)); });
}
/** The saved rows of every file but these sources' (with the manifest's times aside): what a run must leave as it was. */
const others = (root) => Object.fromEntries(Object.entries(rawOf(root)).filter(([p]) => !P8.some((s) => p.startsWith(`${s}/`) || p === `${s}.json`)));

// What the publishers have, made up.
const served = (program) => madeUpIndicators(program);
const servedIncome = () => madeUpIncome();
const servedHpi = () => madeUpHpi();
const SERVED = { states: 'whole', indicators: { series: (program) => served(program) }, income: { rows: () => servedIncome() }, fhfa: { rows: () => servedHpi() } };
const net = (more = {}) => ({ ...SERVED, ...more });

/** The rows of a release saved here, as saved. */
const INDICATORS_SAVED_ROWS = (program) => (has(`census_indicators/${program}.json`) ? savedFile(`census_indicators/${program}.json`).rows : []);
/** The rows a release is saved as: each pinned series' periods oldest first, each value as published. */
const rowsOf = (program, list) => CENSUS_INDICATORS[program].series.flatMap((pin) => {
  const s = list.find((x) => x.category === pin.category && x.data_type === pin.data_type && x.geo === pin.geo && x.adjusted === pin.adjusted);
  return [...s.obs].sort((a, b) => (censusPeriod(a.period, pin.period) < censusPeriod(b.period, pin.period) ? -1 : 1)).map((o) => ({ series: censusSeries(pin), period: o.period, text: o.text }));
});
/** Table H-5's block as saved: each year's first row estimate 1, its second (where the table gives a year twice) estimate 2. */
const incomeSaved = (rows) => rows.map((r, i) => ({ row: r.row, label: r.label, year: r.year, estimate: rows.slice(0, i).some((x) => x.year === r.year) ? 2 : 1, median: r.median, median_real: r.median_real }));
/** FHFA's index as saved: oldest month first. */
const hpiSaved = (rows) => [...rows].sort((a, b) => Number(a.yr) - Number(b.yr) || Number(a.period) - Number(b.period)).map(({ yr, period, index_nsa, index_sa }) => ({ yr, period, index_nsa, index_sa }));

/** A temporary project with every P8 file saved by a first run, from what the publishers have (saved here, or made up). */
async function withP8() {
  const root = await copyOfSaved();
  await forget(root, P8);
  await run(root, net());
  return root;
}

// --- The parsers, on made-up files ---

test('the Census Bureau’s data set is read section by section, every column by its name, keeping only the pinned series, each value as published (NA kept as NA), oldest first; a series it lacks is missing; refused: a changed category label, data type label or unit, a code or period index given twice, a period that is not a month or quarter, one given twice, a value neither a number nor NA, a missing section or column, and a line with more or fewer fields than its header', () => {
  for (const program of CENSUS_PROGRAMS) {
    const list = madeUpIndicators(program);
    const set = readDataSet(indicatorsCsv(program, list), program);
    const { rows, missing, columns } = indicatorRows(program, set);
    assert.deepEqual([rows, missing], [rowsOf(program, list), []], program);
    assert.deepEqual(columns.map((c) => [c.identifier, c.category_desc, c.data_type_desc, c.unit]), CENSUS_INDICATORS[program].series.map((p) => [censusIdentifier(program, p), p.category_desc, p.data_type_desc, p.unit]));
    assert.ok(rows.some((r) => r.text === 'NA'), program);
    // The trade release's data set has no sampling errors, and its DATA no et_idx; the others' sampling errors are not taken for values.
    assert.equal(set.DATA.head.includes('et_idx'), program !== 'FTD');
    // A release saved here, written back as the Bureau writes it, reads as it was saved.
    if (indicatorsOf(program).length) assert.deepEqual(indicatorRows(program, readDataSet(indicatorsCsv(program, indicatorsOf(program)), program)).rows, (INDICATORS_SAVED_ROWS(program)), program);
  }
  // Written newest first, the periods are still kept oldest first; a sampling error (a row with an error type) is not a value, even
  // where its data type is the series' own.
  const M = madeUpIndicators('MARTS');
  assert.deepEqual(indicatorRows('MARTS', readDataSet(indicatorsCsv('MARTS', M.map((x) => ({ ...x, obs: [...x.obs].reverse() }))), 'x')).rows, rowsOf('MARTS', M));
  assert.deepEqual(indicatorRows('MARTS', readDataSet(`${indicatorsCsv('MARTS', M)}25,2,2,1,1,1,0.4\r\n`, 'x')).rows, rowsOf('MARTS', M));
  assert.deepEqual([censusPeriod('Oct-2026', 'month'), censusPeriod('Q3-2026', 'quarter'), censusPeriod('Oct-2026', 'quarter'), censusPeriod('Okt-2026', 'month'), censusPeriod('2026', 'month')], ['2026-10', '2026-Q3', null, null, null]);
  assert.deepEqual([updatedDay('Tuesday, 17-Nov-26 07:30:44 EST'), updatedDay('soon')], ['2026-11-17', null]);
  // A series the data set does not have (its category gone, or no value of it) is missing, not refused.
  const R = madeUpIndicators('RESCONST');
  assert.deepEqual(indicatorRows('RESCONST', readDataSet(indicatorsCsv('RESCONST', []), 'x')).missing, ['ASTARTS/TOTAL/US/SA']);
  // (Its category and data type there, and the United States, but no value of the series: only another place's.)
  assert.deepEqual(indicatorRows('RESCONST', readDataSet(indicatorsCsv('RESCONST', R.map((s) => ({ ...s, geo: 'NO', geo_desc: 'Northeast' }))), 'x')).missing, ['ASTARTS/TOTAL/US/SA']);
  assert.deepEqual(indicatorRows('RESCONST', readDataSet(indicatorsCsv('RESCONST', R.map((s) => ({ ...s, data_type: 'SINGLE' }))), 'x')).missing, ['ASTARTS/TOTAL/US/SA']);

  const read = (list, text = (t) => t) => indicatorRows('RESCONST', readDataSet(text(indicatorsCsv('RESCONST', list)), 'x'));
  for (const [list, text, message] of [
    [R.map((s) => ({ ...s, unit: 'UNITS' })), undefined, /heads the series RESCONST\/ASTARTS\/TOTAL\/US\/SA differently from the header OpenGov pinned \(CENSUS_INDICATORS in src\/sources\.mjs\): unit \(dt_unit\) "UNITS", pinned "K"\. A changed unit or series is never rescaled/],
    [R.map((s) => ({ ...s, data_type_desc: 'Total Units, thousands' })), undefined, /: data type label \(dt_desc\) "Total Units, thousands", pinned "Total Units"\./],
    [R.map((s) => ({ ...s, category_desc: 'Annual Rate for Housing Units Started (Revised)' })), undefined, /: category label \(cat_desc\) "Annual Rate for Housing Units Started \(Revised\)", pinned "Annual Rate for Housing Units Started"\./],
    [R.map((s) => ({ ...s, obs: [...s.obs, { period: 'Q1-2030', text: '1' }] })), undefined, /gives RESCONST\/ASTARTS\/TOTAL\/US\/SA 1 period\(s\) that are not a month \("Q1-2030"\)$/],
    [R.map((s) => ({ ...s, obs: [...s.obs, { ...s.obs[0], period: s.obs[0].period.replace('-', '-') }] })), (t) => t, /gives RESCONST\/ASTARTS\/TOTAL\/US\/SA 1 period\(s\) twice \(2024-01\)$/],
    [R.map((s) => ({ ...s, obs: [...s.obs, { period: 'Jan-2099', text: '(S)' }] })), undefined, /gives RESCONST\/ASTARTS\/TOTAL\/US\/SA Jan-2099 as "\(S\)", which is neither a number nor NA$/],
    [R, (t) => t.replace('TIME PERIODS\r\nper_idx,per_name\r\n1,', 'TIME PERIODS\r\nper_idx,per_name\r\n2,Feb-2024\r\n1,'), /gives 1 per_idx twice in its TIME PERIODS section \(2\)$/],
    [R, (t) => t.replace('\n\nGEO LEVELS', '\n\nPLACES'), /has no section named GEO LEVELS\. Has the Census Bureau changed the layout/],
    [R, (t) => t.replace('per_idx,cat_idx,dt_idx,et_idx,geo_idx,is_adj,val', 'per_idx,cat_idx,dt_idx,et_idx,geo_idx,adjusted,val'), /its DATA section has no column is_adj/],
    [R, (t) => t.replace(/\r\n(\d+,\d+,\d+,0,1,1,)(\d+)\r\n/, '\r\n$1$2,7\r\n'), /1 line\(s\) of its DATA section have more or fewer fields than its header's 7 \(line \d+ has 8\), so their values cannot be told apart$/],
  ]) assert.throws(() => read(list, text), message);
});

test('Table H-5 is read for its All Races block only, its median income in current dollars and in the newest year’s dollars, found by the words that head them; a year it gives twice is two rows, the first estimate 1; no All Races block is missing; refused: another table, a heading that does not head those columns, an income that is not whole dollars, a year three times or twice apart, years out of order, and a block with no year', () => {
  const made = madeUpIncome();
  const sheet = (rows = made, change = (x) => x) => readSheet(workbookOf(change(incomeSheet(rows, '2025'))));
  const got = incomeRows(sheet());
  assert.deepEqual([got.rows, got.base_year, got.missing, got.title], [incomeSaved(made), '2025', false, `${INCOME_TABLE.title}2025`]);
  assert.deepEqual(got.rows.filter((r) => r.estimate === 2).map((r) => r.label), [made[5].label]);
  // The White Alone block that follows is not read; with no All Races block, the table has nothing to keep.
  assert.ok(got.rows.every((r) => r.row < incomeSheet(made, '2025').find((x) => x.cells.A === 'White Alone (31)').line));
  assert.deepEqual([incomeRows(sheet([])).missing, incomeRows(sheet([])).rows], [true, []]);
  if (INCOME_SAVED) assert.deepEqual(incomeRows(sheet(incomeOf(), (x) => x)).rows, INCOME_SAVED.rows);
  // The columns are found by the words heading them: the means put before the medians, the medians are still the ones read.
  const swap = (s) => s.map((r) => (r.line >= 8 && r.line < 30 ? { ...r, cells: Object.fromEntries(Object.entries(r.cells).map(([k, v]) => [{ C: 'E', D: 'F', E: 'C', F: 'D' }[k] ?? k, v])) } : r));
  assert.deepEqual(incomeRows(sheet(made, swap)).rows, got.rows);
  for (const [rows, change, message] of [
    [made, (s) => s.map((r) => (r.line === 2 ? { ...r, cells: { A: 'Table H-6. Regions--All Races by Median and Mean Income: 1975 to 2025' } } : r)), /does not open with the title of Table H-5/],
    [made, (s) => s.map((r) => (r.line === 9 ? { ...r, cells: { ...r.cells, C: 'Constant\ndollars' } } : r)), /the two rows under "All Races" \(worksheet rows 8 and 9\) do not head a column "Median income", "Current dollars"/],
    [made, (s) => s.map((r) => (r.line === 8 ? { ...r, cells: { ...r.cells, C: undefined } } : r)), /do not head a column "Median income", "Current dollars"/],
    [made, (s) => s.map((r) => (r.line === 9 ? { ...r, cells: { ...r.cells, D: 'Constant\ndollars' } } : r)), /with a column of one year's dollars beside it/],
    [made.map((r, i) => (i === 2 ? { ...r, median: '71,000' } : r)), (s) => s, /gives the median income of 2023 \(worksheet row 12\) as "71,000" and "\d+", which are not whole numbers of dollars/],
    [[...made.slice(0, 5), made[4], ...made.slice(5)].map((r, i) => ({ ...r, row: 10 + i })), (s) => s, /gives 2021 more than twice/],
    [[made[4], ...made.slice(0, 4), ...made.slice(5)].map((r, i) => ({ ...r, row: 10 + i })), (s) => s, /years do not run from the newest back: 2021 \(39\) comes before 2025/],
    [[...made.slice(0, 5), made[6], made[5], made[7]].map((r, i) => ({ ...r, row: 10 + i })), (s) => s, /gives 2021 twice, on worksheet rows 14 and 16, which are not next to each other/],
    [made, (s) => s.filter((r) => !/^\d{4}/.test(r.cells.A ?? '') || r.line > 30), /the All Races block has no year under its heading/],
  ]) assert.throws(() => incomeRows(sheet(rows, change)), message);
});

test('FHFA’s master file is read as it arrives, piece by piece, every column by its name, keeping only the index pinned, oldest first, each value as published; an index it lacks is missing; refused: a column OpenGov needs that is missing, a line with more or fewer fields than the header, a year or month that is not one, a month twice, and a value neither a number nor blank', () => {
  const read = (text, piece = 7) => {
    const r = fhfaReader();
    for (let i = 0; i < text.length; i += piece) r.push(text.slice(i, i + piece));
    return r.end();
  };
  const made = madeUpHpi();
  const got = read(fhfaCsv([...made].reverse()));
  assert.deepEqual([got.rows, got.missing, got.columns.slice(0, FHFA_HPI.columns.length)], [hpiSaved(made), false, FHFA_HPI.columns]);
  assert.ok(got.rows.some((r) => r.index_sa === ''));
  assert.deepEqual([read(fhfaCsv([])).rows, read(fhfaCsv([])).missing], [[], true]);
  if (hpiOf().length) assert.deepEqual(read(fhfaCsv(hpiOf()), 65536).rows, hpiOf());
  for (const [text, message] of [
    [fhfaCsv(made).replace('index_sa', 'idx_sa'), /FHFA's master file has no column index_sa; its header is "hpi_type,/],
    [fhfaCsv(made).replace(/\r\n$/, '').slice(0, -3), /1 line\(s\) with more or fewer fields than its header's 12 \(line \d+ has \d+\): it is cut off/],
    [fhfaCsv([...made, { ...made[0], period: '13' }]), /gives the index OpenGov keeps 1 row\(s\) whose year or month is not one \("2024" "13"\)/],
    [fhfaCsv([...made, made[3]]), /gives the index OpenGov keeps 1 month\(s\) twice \(2024-4\)/],
    [fhfaCsv(made.map((r, i) => (i === 2 ? { ...r, index_sa: 'n/a' } : r))), /2024-3 as "\d+\.\d\d" and "n\/a", which is neither a number nor blank/],
    ['', /FHFA's master file is empty/],
    [`${fhfaCsv(made)}traditional,"purchase-only,monthly\r\n`, /FHFA's master file, line \d+: a quoted field is not closed/],
  ]) assert.throws(() => read(text), message);
});

// --- The downloader ---

test('P8: with nothing saved, a run asks each source once, one request at a time, and saves what it keeps: one file per Census release, Table H-5’s block and FHFA’s index; the next run asks again and keeps every file as it is when its rows are the same; nothing else changes; the export lists each series, each point the text as saved', async () => {
  const root = await copyOfSaved();
  await forget(root, P8);
  const before = others(root);
  const first = net();
  const r = await run(root, first);
  assert.deepEqual([first.asked.indicators, first.asked.income, first.asked.fhfa], [CENSUS_PROGRAMS, 1, 1]);
  assert.deepEqual(P8.map((s) => [changedOf(r, s), problemsOf(r, s), unpublishedOf(r, s)]), [
    [CENSUS_PROGRAMS.map((p) => [pathOf('census_indicators', p), 'new']), [], []],
    [[[pathOf('census_income'), 'new']], [], []],
    [[[pathOf('fhfa_hpi'), 'new']], [], []],
  ]);
  for (const program of CENSUS_PROGRAMS) {
    const f = await fileOf(root, pathOf('census_indicators', program));
    assert.deepEqual([f.source, f.record_date, f.url, f.rows], ['census_indicators', program, CENSUS_INDICATORS[program].file, rowsOf(program, served(program))], program);
    assert.deepEqual(f.request.series.map((c) => [c.identifier, c.unit]), CENSUS_INDICATORS[program].series.map((p) => [censusIdentifier(program, p), p.unit]));
    assert.deepEqual([f.request.entry, f.request.updated, /^[0-9a-f]{64}$/.test(f.request.zip_sha256)], [CENSUS_INDICATORS[program].entry, 'Tuesday, 17-Nov-26 07:30:44 EST', true]);
  }
  const income = await fileOf(root, pathOf('census_income')), hpi = await fileOf(root, pathOf('fhfa_hpi'));
  assert.deepEqual([income.url, income.rows, income.request.base_year, /^[0-9a-f]{64}$/.test(income.request.xlsx_sha256)], [SOURCES.census_income.url, incomeSaved(servedIncome()), INCOME_SAVED?.request.base_year ?? '2025', true]);
  assert.deepEqual([hpi.url, hpi.rows, /^[0-9a-f]{64}$/.test(hpi.request.csv_sha256)], [SOURCES.fhfa_hpi.url, hpiSaved(servedHpi()), true]);
  assert.deepEqual(others(root), before);

  // The next run: each source asked again; the same rows keep every file as it is, and only the time each was checked moves.
  const saved = rawOf(root);
  const r2 = await run(root, net(), later(1 / 96, NOW));
  assert.deepEqual([P8.flatMap((s) => [...changedOf(r2, s), ...problemsOf(r2, s)]), rawOf(root)], [[], saved]);
  for (const path of [...CENSUS_PROGRAMS.map((p) => pathOf('census_indicators', p)), pathOf('census_income'), pathOf('fhfa_hpi')]) {
    assert.deepEqual([entryOf(r2.manifest, path).checked_at, entryOf(r2.manifest, path).downloaded_at], [later(1 / 96, NOW), NOW], path);
  }

  // Files that are not the same bytes but hold the same rows (the Census Bureau's notes and date changed, another row of Table H-5's
  // worksheet and of FHFA's file): every saved file stays as it is.
  const again = net({ indicators: { ...SERVED.indicators, text: (program, csv) => csv.replace('Tuesday, 17-Nov-26', 'Friday, 11-Dec-26').replace('made up for a test', 'made up again') }, income: { ...SERVED.income, sheet: (rows) => [...rows, { line: 400, cells: { A: 'Note: a new note' } }] }, fhfa: { ...SERVED.fhfa, text: (csv) => csv.replace('\r\n', '\r\ntraditional,purchase-only,monthly,USA or Census Division,Pacific Division,DV_PAC,1991,1,100.00,100.00,,\r\n') } });
  const r3 = await run(root, again, later(2 / 96, NOW));
  assert.deepEqual([P8.flatMap((s) => [...changedOf(r3, s), ...problemsOf(r3, s)]), rawOf(root)], [[], saved]);

  // The export: each series listed, each point its saved text, keyed by its period; Table H-5's second estimates left out of the line
  // and named in the series' facts.
  const { data } = await exportOf(root);
  const entries = new Map(data.charts.catalog.series.map((s) => [s.id, s]));
  const pointsOf = (id) => data.charts.files.filter((f) => f.data.id === id).flatMap((f) => f.data.periods.map((p, i) => [p, f.data.texts[i]]));
  for (const def of SERIES.filter((d) => d.census)) {
    const pin = CENSUS_INDICATORS[def.census].series[0];
    assert.equal(entries.get(def.id)?.publisher_short, 'Census', def.id);
    const kept = rowsOf(def.census, served(def.census));
    // (Nothing before the first value or after the last is a point.)
    const first = kept.findIndex((x) => x.text !== 'NA'), last = kept.length - 1 - [...kept].reverse().findIndex((x) => x.text !== 'NA');
    assert.deepEqual(pointsOf(def.id), kept.slice(first, last + 1).map((x) => [censusPeriod(x.period, pin.period), x.text === 'NA' ? null : x.text]), def.id);
  }
  const once = incomeSaved(servedIncome()).filter((r) => r.estimate === 1).reverse();
  assert.deepEqual(pointsOf('median_income'), once.map((r) => [r.year, r.median]));
  const twice = incomeSaved(servedIncome()).filter((r) => r.estimate === 2);
  assert.deepEqual(entries.get('median_income').info.facts.filter((f) => f.startsWith('The Census Bureau\'s table gives')).map((f) => f.slice(32, 36)), twice.map((r) => r.year));
  // The database: every saved row in raw_rows (Table H-5's and FHFA's, whose rows have no date, under the period each is about); and in
  // series_values, a month the Census Bureau marks NA and a month FHFA gives no value for have no value.
  await mkdir(join(root, 'db'), { recursive: true });
  await cp(new URL('../db/schema.sql', import.meta.url), join(root, 'db/schema.sql'));
  await cp(new URL('../notes/', import.meta.url), join(root, 'notes'), { recursive: true });
  await writeDatabase(root, data);
  const db = new DatabaseSync(join(root, 'data/opengov.sqlite'), { readOnly: true });
  const all = (sql, ...v) => db.prepare(sql).all(...v);
  assert.deepEqual(P8.map((src) => all('SELECT COUNT(*) AS n FROM raw_rows WHERE source_id = ?', src)[0].n), [
    CENSUS_PROGRAMS.reduce((n, p) => n + rowsOf(p, served(p)).length, 0), servedIncome().length, servedHpi().length,
  ]);
  assert.deepEqual(all("SELECT record_date FROM raw_rows WHERE source_id = 'census_income' ORDER BY line").map((r) => r.record_date), servedIncome().map((r) => r.year));
  const order = (list) => list.map((x) => x.join(' ')).sort();
  assert.deepEqual(order(all('SELECT source_id, series FROM series_values WHERE value_text IS NULL AND source_id IN (?, ?, ?)', ...P8).map((r) => [r.source_id, r.series])), order([
    ...CENSUS_PROGRAMS.flatMap((p) => served(p).flatMap((x) => x.obs.filter((o) => o.text === 'NA').map(() => ['census_indicators', censusSeries(x)]))),
    ...servedHpi().filter((r) => r.index_sa === '').map(() => ['fhfa_hpi', 'index_sa']),
  ]));
  db.close();
  const months = hpiSaved(servedHpi());
  assert.deepEqual(pointsOf('house_prices').map(([p]) => p), months.map((r) => `${r.yr}-${r.period.padStart(2, '0')}`).slice(months.findIndex((r) => r.index_sa !== '')));
  assert.equal(entries.get('house_prices').publisher_short, 'FHFA');
});

test('the Census Bureau: a release whose series has a changed unit, or that has lost a period or the series, or whose zip is damaged, is refused and its saved file kept, while the others are taken; refused again in the next run, the run fails; with nothing saved, a series the data set has never had is left out and said', async () => {
  const root = await withP8();
  const first = rawOf(root);
  const lost = (list) => list.map((s) => ({ ...s, obs: s.obs.slice(1) }));
  // A zip whose data set inflates whole but not to the checksum its directory records (a byte of the recorded CRC-32 changed).
  const flip = (program, zip) => {
    if (program !== 'HV') return zip;
    const copy = Buffer.from(zip), dir = copy.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    copy[dir + 16] ^= 0x01;
    return copy;
  };
  const spoiled = { series: (program) => (program === 'RESCONST' ? served(program).map((s) => ({ ...s, unit: 'UNITS' })) : program === 'MARTS' ? lost(served(program)) : program === 'FTD' ? [] : served(program)), bytes: flip };
  const r = await run(root, net({ indicators: spoiled }), later(1 / 96, NOW));
  assert.deepEqual(problemsOf(r, 'census_indicators').map((p) => [p.record_date, p.kept_previous, Boolean(p.refused_since)]), [['MARTS', true, true], ['RESCONST', true, true], ['HV', true, true], ['FTD', true, true]]);
  const [marts, resconst, hv, ftd] = problemsOf(r, 'census_indicators').map((p) => p.message);
  const m0 = rowsOf('MARTS', served('MARTS'))[0];
  assert.ok(marts.includes(`lacks 1 entry that the saved copy, ${pathOf('census_indicators', 'MARTS')}, has (${m0.series} ${m0.period})`), marts);
  assert.match(resconst, /New Residential Construction data set heads the series RESCONST\/ASTARTS\/TOTAL\/US\/SA differently .*: unit \(dt_unit\) "UNITS", pinned "K"/);
  assert.match(hv, /HV-mf\.csv in the Census Bureau's zip does not inflate to the size and checksum its zip records, so it is damaged$/);
  assert.match(ftd, /U\.S\. International Trade in Goods and Services data set has no series BOPGS\/BAL\/US\/SA, which the saved copy, data\/raw\/census_indicators\/FTD\.json, has/);
  assert.deepEqual([changedOf(r, 'census_indicators'), rawOf(root)], [[], first]);
  const s1 = summaryOf(SAVED_CHECKS, r);
  assert.equal(s1.failed, false, s1.lines.join('\n'));
  const r2 = await run(root, net({ indicators: spoiled }), later(2 / 96, NOW));
  const s2 = summaryOf(SAVED_CHECKS, r2);
  assert.equal(s2.failed, true);
  assert.match(s2.lines.at(-1), /an answer was refused in two runs running, so a person has to look at the source: Census Bureau economic indicators, series for the Charts tab \(FTD to RESCONST\)/);

  // With nothing saved, a pinned series the data set has never had is left out, and said; nothing is saved for its release.
  const fresh = await copyOfSaved();
  await forget(fresh, P8);
  const r3 = await run(fresh, net({ indicators: { series: (program) => (program === 'HV' ? [] : served(program)) } }));
  assert.deepEqual([unpublishedOf(r3, 'census_indicators'), problemsOf(r3, 'census_indicators')], [[{ source: 'census_indicators', record_date: 'HV', series: ['RATE/HOR/US/NSA'] }], []]);
  assert.equal(changedOf(r3, 'census_indicators').some(([p]) => p.endsWith('/HV.json')), false);
  assert.ok(summaryOf(SAVED_CHECKS, r3).lines.includes(`  Not in the Census Bureau's data set: RATE/HOR/US/NSA, of ${SOURCES.census_indicators.title}. The Census Bureau's Housing Vacancies and Homeownership data set has no line of it, so nothing of it is saved and the Charts tab leaves its line out; it is looked for again whenever it is downloaded, on every run.`));
});

test('Table H-5 and FHFA’s index: an answer that has lost a year or a month, that is cut off, that has fewer than half the rows, or that lacks what is kept although it is saved, is refused and the saved file kept; with nothing saved, a table or file without what is kept is left out and said', async () => {
  const root = await withP8();
  const first = rawOf(root);
  const year = servedIncome().at(-1), month = hpiSaved(servedHpi())[0];
  const r = await run(root, net({ income: { rows: () => servedIncome().slice(0, -1) }, fhfa: { rows: () => servedHpi().filter((x) => !(x.yr === month.yr && x.period === month.period)) } }), later(1 / 96, NOW));
  assert.deepEqual(P8.slice(1).map((s) => problemsOf(r, s).map((p) => [p.kept_previous, Boolean(p.refused_since)])), [[[true, true]], [[true, true]]]);
  assert.ok(problemsOf(r, 'census_income')[0].message.includes(`lacks 1 entry that the saved copy, ${pathOf('census_income')}, has (${year.year}`), problemsOf(r, 'census_income')[0].message);
  assert.ok(problemsOf(r, 'fhfa_hpi')[0].message.includes(`lacks 1 entry that the saved copy, ${pathOf('fhfa_hpi')}, has (${month.yr}-${month.period})`), problemsOf(r, 'fhfa_hpi')[0].message);
  assert.deepEqual(rawOf(root), first);
  // A file cut off in the middle of a line; one with a few rows of the many saved; a table without its All Races block.
  const cut = net({ income: { rows: () => [] }, fhfa: { text: (csv) => csv.slice(0, csv.length - 9) } });
  const r2 = await run(root, cut, later(2 / 96, NOW));
  assert.match(problemsOf(r2, 'census_income')[0].message, /Historical Income Tables: Households, Table H-5 has no rows of the "All Races" block, which the saved copy, data\/raw\/census_income\.json, has/);
  assert.match(problemsOf(r2, 'fhfa_hpi')[0].message, /^FHFA's master file has 1 line\(s\) with more or fewer fields than its header's 12 .*: it is cut off/);
  // (Refused, not taken for no answer: asked once, and marked so that a second refusal in a row fails the run.)
  assert.deepEqual([P8.slice(1).map((s) => Boolean(problemsOf(r2, s)[0].refused_since)), cut.asked.income, cut.asked.fhfa], [[true, true], 1, 1]);
  const r3 = await run(root, net({ fhfa: { rows: () => servedHpi().slice(0, 3) } }), later(3 / 96, NOW));
  assert.match(problemsOf(r3, 'fhfa_hpi')[0].message, /The answer has 3 rows and the saved copy, data\/raw\/fhfa_hpi\.json, has \d+\. Fewer than half is taken for a cut-off answer/);
  assert.deepEqual(rawOf(root), first);

  // With nothing saved: no All Races block, and no row of the index, are left out and said.
  const fresh = await copyOfSaved();
  await forget(fresh, P8);
  const r4 = await run(fresh, net({ income: { rows: () => [] }, fhfa: { rows: () => [] } }));
  assert.deepEqual([...unpublishedOf(r4, 'census_income'), ...unpublishedOf(r4, 'fhfa_hpi'), ...problemsOf(r4, 'census_income'), ...problemsOf(r4, 'fhfa_hpi')].map((u) => [u.source, u.series]), [['census_income', [`the "${INCOME_TABLE.block}" block`]], ['fhfa_hpi', ['the traditional purchase-only monthly index of the United States']]]);
  assert.ok(summaryOf(SAVED_CHECKS, r4).lines.includes(`  Not in ${SOURCES.census_income.title}: the "${INCOME_TABLE.block}" block. Nothing of it is saved, and the Charts tab leaves its line out; it is looked for again on every run.`));
  assert.deepEqual([changedOf(r4, 'census_income'), changedOf(r4, 'fhfa_hpi')], [[], []]);
});

test('P8: when a publisher does not answer, it is asked four times, the Census Bureau’s other releases are not asked for, every file is reported with its saved copy kept, and no run fails for it however many in a row; HTTP 404 is asked once and does not stop the Census Bureau’s other releases; a page in place of a file is asked again, as no answer', async () => {
  const root = await withP8();
  const first = rawOf(root);
  const down = net({ indicators: { ...SERVED.indicators, down: true }, income: { down: true }, fhfa: { down: true } });
  const r = await run(root, down, later(1 / 96, NOW));
  assert.deepEqual([down.asked.indicators, down.asked.income, down.asked.fhfa], [Array(4).fill(CENSUS_PROGRAMS[0]), 4, 4]);
  assert.deepEqual(P8.flatMap((s) => problemsOf(r, s).map((p) => [p.source, p.record_date, p.kept_previous, 'refused_since' in p])), [...CENSUS_PROGRAMS.map((p) => ['census_indicators', p, true, false]), ['census_income', null, true, false], ['fhfa_hpi', null, true, false]]);
  assert.ok(problemsOf(r, 'census_indicators').slice(1).every((p) => p.message === 'not asked for, because the Census Bureau had not answered earlier in this run'));
  const r2 = await run(root, down, later(2 / 96, NOW));
  assert.equal(summaryOf(SAVED_CHECKS, r2).failed, false);
  assert.deepEqual(rawOf(root), first);
  // HTTP 404: asked once, and the next release is asked for; a page in place of the file: asked four times, as no answer, after which
  // no further release is.
  const some = net({ indicators: { ...SERVED.indicators, gone: (p) => p === 'MARTS', html: (p) => p === 'RESCONST' }, income: { gone: true }, fhfa: { html: true } });
  const r3 = await run(root, some, later(3 / 96, NOW));
  assert.deepEqual([some.asked.indicators, some.asked.income, some.asked.fhfa], [['MARTS', ...Array(4).fill('RESCONST')], 1, 4]);
  assert.match(problemsOf(r3, 'census_indicators')[0].message, /programCode=MARTS failed after 1 attempt: HTTP 404$/);
  assert.match(problemsOf(r3, 'census_indicators')[1].message, /failed after 4 attempts: the Census Bureau answered with text\/html, not a zip file$/);
  assert.match(problemsOf(r3, 'census_income')[0].message, /h05\.xlsx failed after 1 attempt: HTTP 404$/);
  assert.match(problemsOf(r3, 'fhfa_hpi')[0].message, /failed after 4 attempts: FHFA answered with text\/html; charset=utf-8, not a CSV$/);
  assert.deepEqual(problemsOf(r3, 'census_indicators').slice(2).map((p) => [p.record_date, p.message]), CENSUS_PROGRAMS.slice(2).map((p) => [p, 'not asked for, because the Census Bureau had not answered earlier in this run']));
  // Table H-5: a page in place of the workbook is asked again, as no answer; FHFA's HTTP 404 is asked once.
  const pages = net({ income: { html: true }, fhfa: { gone: true } });
  const r4 = await run(root, pages, later(4 / 96, NOW));
  assert.deepEqual([pages.asked.income, pages.asked.fhfa], [4, 1]);
  assert.match(problemsOf(r4, 'census_income')[0].message, /failed after 4 attempts: the Census Bureau answered with text\/html, not a workbook$/);
  assert.match(problemsOf(r4, 'fhfa_hpi')[0].message, /hpi_master\.csv failed after 1 attempt: HTTP 404$/);
  assert.deepEqual(rawOf(root), first);
});
