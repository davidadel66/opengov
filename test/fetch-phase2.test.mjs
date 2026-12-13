// The real downloader, against the canned network, for the chart series' phase-2 sources (the spec's package P6): the Federal
// Reserve Board's series (fed_ddp, see "The Federal Reserve Board's series" in src/fetch.mjs), BEA's monthly series
// (bea_series_monthly) and Treasury's cash (dts_cash, the Daily Treasury Statement). A file of its own, so that it runs beside the
// other downloader tests.
//
// The canned network answers each source with what is saved of it, or, where a test needs a release or a year that is not saved,
// with made-up values (fedSeriesOf, madeUpMonthly, madeUpDts). Nothing here assumes which releases, months or days are saved.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { FED_DDP, SOURCES, fedIdentifier } from '../src/sources.mjs';
import { FED_RELEASES, NO_VALUE, sdmxReader, fedRows, zipEntry, fedFiles, isDaily, releaseOfKey } from '../src/fed-ddp.mjs';
import { BEA_MONTHLY, nipaMonthLine, beaMonthlyOf, releaseDay } from '../src/context-fetch.mjs';
import { DTS_CLOSING, DTS_OTHER, dtsClosing, dtsYears, dtsUrl } from '../src/dts.mjs';
import { SERIES } from '../src/charts-catalog.mjs';
import { monthKey } from '../src/charts.mjs';
import {
  NOW, DAYTIME, DAY, later, copyOfSaved, rawOf, exportOf, run, manifestOf, fileOf, entryOf, editManifest, summaryOf, SAVED_CHECKS, WEEKLY,
  sdmxOf, zipOf, fedSeriesOf, fedDate, obsOf, nipaMonthText, madeUpMonthly, BEA_MONTHLY_DATE,
} from './fetch-harness.mjs';

const pathOf = (src, key) => `data/raw/${src}/${key}.json`;
const changedOf = (r, src) => r.changed.filter((c) => c.source === src).map((c) => [c.path, c.kind]);
const problemsOf = (r, src) => r.problems.filter((p) => p.source === src);
/** Take every saved file of these sources out of a temporary project, as if none had ever been saved. */
async function forget(root, sources) {
  for (const f of (await manifestOf(root)).files.filter((x) => sources.includes(x.source))) await rm(join(root, f.path), { force: true });
  await editManifest(root, (m) => { m.files = m.files.filter((f) => !sources.includes(f.source)); });
}
/** USAspending's weekly downloads not due at `at`, so that a run then asks only what this file is about. */
const notDue = (root, at) => editManifest(root, (m) => { for (const f of m.files) if (WEEKLY.some((w) => w.path === f.path) || ['usaspending_explorer', 'usaspending_state_detail'].includes(f.source)) f.checked_at = later(-1 / 1440, at); });

// --- The Federal Reserve Board ---

/** The rows a release's series are saved as: each pinned series' observations from the pin's `from`, oldest first, ND kept as ND. */
const rowsOf = (release, list) => FED_DDP[release].series.flatMap((pin) => {
  const s = list.find((x) => x.dataset === pin.dataset && x.name === pin.name);
  return s.obs.filter((o) => !pin.from || o.period >= pin.from).sort((a, b) => (a.period < b.period ? -1 : 1)).map((o) => ({ series: s.name, date: o.period, text: o.status === 'A' ? o.value : o.status }));
});
const readText = (release, text, piece = 7) => {
  const pins = new Set(FED_DDP[release].series.map((p) => `${p.dataset} ${p.name}`));
  const reader = sdmxReader((d, n) => pins.has(`${d} ${n}`));
  for (let i = 0; i < text.length; i += piece) reader.push(text.slice(i, i + piece));
  return reader.end();
};
const SERVED = { series: (release) => fedSeriesOf(release) };
/** `days` after the date a release was served with: a newer file. */
const newer = (release, days = 1) => new Date(Date.parse(fedDate(release)) + days * DAY).toUTCString();
/** A temporary project with every release saved by a first run, from what the Board has of each (saved here, or made up). */
async function withFed() {
  const root = await copyOfSaved();
  await forget(root, ['fed_ddp']);
  await run(root, { states: 'whole', fed: SERVED });
  return root;
}

test('the Board’s data file is read as it is inflated, piece by piece, keeping only the series pinned, each value as published and a day the Board gives no value as its status (ND, NA, NC); refused: a changed description, unit, multiplier or frequency, a series given twice, a period that is not a day, a day twice, a value with status A that is not a number, or a status OpenGov does not know', () => {
  for (const release of FED_RELEASES) {
    const list = fedSeriesOf(release);
    // Read seven characters at a time, so that every tag is cut somewhere; the series not kept are passed over.
    const found = readText(release, sdmxOf(release, list));
    assert.deepEqual(found.series.map((s) => s.name), FED_DDP[release].series.map((p) => p.name), release);
    assert.equal(found.prepared, '2026-12-11T16:40:03');
    const { rows, missing, columns } = fedRows(release, found);
    assert.deepEqual([rows, missing], [rowsOf(release, list), []], release);
    assert.deepEqual(columns.map((c) => [c.identifier, c.description, c.unit, c.multiplier, c.frequency]), FED_DDP[release].series.map((p) => [fedIdentifier(release, p), p.description, p.unit, p.multiplier, p.frequency]));
  }
  // A day with no value keeps the Board's status as its text; a value below zero is a number.
  const pin = FED_DDP.H41.series[2];
  const odd = [{ ...fedSeriesOf('H41')[2], obs: [{ status: 'A', value: '-229594', period: '2026-12-09' }, { status: 'ND', value: '-9999', period: '2026-12-16' }, { status: 'NA', value: '-999999', period: '2026-12-23' }, { status: 'NC', value: '-9999', period: '2026-12-30' }] }];
  const list = fedSeriesOf('H41').map((s) => (s.name === pin.name ? odd[0] : s));
  assert.deepEqual(fedRows('H41', readText('H41', sdmxOf('H41', list))).rows.filter((r) => r.series === pin.name).map((r) => r.text), ['-229594', 'ND', 'NA', 'NC']);
  // The pin's `from`: H.15's Treasury yields are kept from 1990 only.
  const early = fedSeriesOf('H15').map((s) => (s.name === 'RIFLGFCY10_N.B' ? { ...s, obs: [{ status: 'A', value: '4.06', period: '1962-01-02' }, ...s.obs] } : s));
  assert.equal(fedRows('H15', readText('H15', sdmxOf('H15', early))).rows.some((r) => r.date === '1962-01-02'), false);
  // A series of the same name in another dataset is not the one pinned (G.17's total index is in three).
  // The reader keeps only the pinned dataset's, and a series of another dataset handed to fedRows is not taken for it either.
  const other = fedSeriesOf('G17').map((s) => ({ ...s, dataset: 'IP_MARKET_GROUPS' }));
  assert.deepEqual(readText('G17', sdmxOf('G17', [...other, ...fedSeriesOf('G17')])).series.map((s) => s.dataset), ['IP_MAJOR_INDUSTRY_GROUPS']);
  assert.deepEqual(fedRows('G17', { prepared: null, series: other }).missing, ['IP.B50001.S']);

  const G19 = fedSeriesOf('G19');
  const spoiled = (change) => readText('G19', sdmxOf('G19', change(structuredClone(G19))), 4096);
  for (const [change, message] of [
    [(l) => l.map((s) => ({ ...s, multiplier: '1000' })), /heads the series G19\/CCOUT\/DTCTL\.M differently from the header OpenGov pinned \(FED_DDP in src\/sources\.mjs\): Multiplier "1000", pinned "1000000"\. A changed unit, multiplier or series is never rescaled/],
    [(l) => l.map((s) => ({ ...s, unit: 'Percent' })), /: Unit "Percent", pinned "Currency"\./],
    [(l) => l.map((s) => ({ ...s, description: `${s.description}, discontinued` })), /: Series Description ".*, discontinued", pinned "Total consumer credit owned and securitized, seasonally adjusted level"\./],
    [(l) => l.map((s) => ({ ...s, frequency: '162' })), /: frequency code \(FREQ\) "162", pinned "129"\./],
    [(l) => [...l, ...l], /gives the series G19\/CCOUT\/DTCTL\.M 2 times$/],
    [(l) => l.map((s) => ({ ...s, obs: [...s.obs, { status: 'A', value: '1.00', period: '2026-13' }] })), /gives G19\/CCOUT\/DTCTL\.M 1 period\(s\) that are not a day \("2026-13"\)$/],
    [(l) => l.map((s) => ({ ...s, obs: [...s.obs, s.obs[0]] })), /gives G19\/CCOUT\/DTCTL\.M 1 day\(s\) twice/],
    [(l) => l.map((s) => ({ ...s, obs: [...s.obs, { status: 'A', value: 'n.a.', period: '2099-01-31' }] })), /gives G19\/CCOUT\/DTCTL\.M 2099-01-31 as "n\.a\." with status "A": a value with status A must be a number/],
    [(l) => l.map((s) => ({ ...s, obs: [...s.obs, { status: 'P', value: '1.00', period: '2099-01-31' }] })), /2099-01-31 as "1\.00" with status "P": a value with status A must be a number, and the other statuses OpenGov knows are ND, NA, NC$/],
  ]) assert.throws(() => fedRows('G19', spoiled(change)), message);
  // A file that ends inside a series is cut off.
  const cut = sdmxOf('G19', G19);
  assert.throws(() => readText('G19', cut.slice(0, cut.lastIndexOf('</kf:Series>') - 10)), /the data file ends inside a series: it is cut off/);
  // The zip: its data file is found by name, deflated, with its size and checksum; one without it, or not a zip, is refused.
  const zip = zipOf({ 'a.xsd': 'x', 'G19_data.xml': cut });
  assert.deepEqual([zipEntry(zip, 'G19_data.xml').method, zipEntry(zip, 'G19_data.xml').size], [8, Buffer.byteLength(cut)]);
  assert.throws(() => zipEntry(zip, 'H15_data.xml'), /the zip file has no H15_data\.xml \(it has a\.xsd, G19_data\.xml\)/);
  assert.throws(() => zipEntry(Buffer.from('<html></html>'), 'G19_data.xml'), /the answer is not a zip file/);
  assert.throws(() => zipEntry(zip.subarray(0, zip.length - 30), 'G19_data.xml'), /the zip file has no directory: it is cut off/);
});

/** The saved files of each release a run writes from the rows a release's series are saved as (fedFiles): [key, rows] each. */
const filesOf = (release, list = fedSeriesOf(release)) => [...fedFiles(release, rowsOf(release, list))];
/** Every saved file of the Board in a temporary project, by key, from its manifest. */
const fedListed = async (root) => (await manifestOf(root)).files.filter((f) => f.source === 'fed_ddp').map((f) => f.record_date).sort();

test('the Board: with no release saved, a run asks for each release’s zip once, without a date, one at a time, and saves its pinned series: a daily series one file per calendar year, the release’s other series in a file of its own; the next run asks with the date each was downloaded with, and the Board’s 304 keeps every file; an answer whose rows are as saved keeps the files as they are; a new business day rewrites only its year’s file; the export lists each series, a day of a daily series the Board gives no value for left out, each point naming the file it is in', async () => {
  const root = await copyOfSaved();
  await forget(root, ['fed_ddp']);
  const raw = rawOf(root);
  const net = { states: 'whole', fed: SERVED };
  const r = await run(root, net);
  assert.deepEqual(net.asked.fed, FED_RELEASES.map((release) => ({ release, since: null })));
  const written = FED_RELEASES.flatMap((release) => filesOf(release).map(([key]) => [pathOf('fed_ddp', key), 'new']));
  assert.deepEqual([changedOf(r, 'fed_ddp'), problemsOf(r, 'fed_ddp'), r.unpublished.filter((u) => u.source === 'fed_ddp')], [written, [], []]);
  for (const release of FED_RELEASES) {
    const files = filesOf(release);
    // Every row is in one file: a daily series' in the file of its year, every other series' in the release's own.
    assert.deepEqual(files.flatMap(([, rows]) => rows).length, rowsOf(release, fedSeriesOf(release)).length, release);
    for (const [key, rows] of files) {
      const daily = FED_DDP[release].series.filter(isDaily).map((p) => p.name);
      assert.ok(key === release ? rows.every((x) => !daily.includes(x.series)) : rows.every((x) => daily.includes(x.series) && key === `${release}/${x.date.slice(0, 4)}`), key);
      const path = pathOf('fed_ddp', key), f = await fileOf(root, path), e = entryOf(r.manifest, path);
      assert.deepEqual([f.source, f.record_date, f.url, f.rows], ['fed_ddp', key, FED_DDP[release].file, rows], key);
      assert.deepEqual(f.request.series.map((c) => c.identifier), FED_DDP[release].series.filter((p) => rows.some((x) => x.series === p.name)).map((p) => fedIdentifier(release, p)), key);
      assert.deepEqual([f.request.entry, f.request.prepared, e.http_last_modified, /^[0-9a-f]{64}$/.test(f.request.zip_sha256)], [FED_DDP[release].entry, '2026-12-11T16:40:03', fedDate(release), true], key);
    }
  }
  // H.15 keeps the monthly federal funds rate in its own file and its three daily yields by year; H.10, whose one series is daily,
  // has no file of its own.
  assert.deepEqual(filesOf('H15').map(([key]) => key).filter((k) => !k.includes('/')), ['H15']);
  assert.ok(filesOf('H15').length > 1 && filesOf('H10').every(([key]) => /^H10\/\d{4}$/.test(key)));
  assert.deepEqual(Object.fromEntries(Object.entries(rawOf(root)).filter(([p]) => !p.startsWith('fed_ddp/'))), raw);

  // The next run: each release asked with its date; the Board answers 304; nothing changes but the time each was checked.
  const first = rawOf(root);
  const next = { states: 'whole', fed: SERVED };
  const r2 = await run(root, next, later(1 / 96, NOW));
  assert.deepEqual(next.asked.fed, FED_RELEASES.map((release) => ({ release, since: fedDate(release) })));
  assert.deepEqual([changedOf(r2, 'fed_ddp'), problemsOf(r2, 'fed_ddp'), rawOf(root)], [[], [], first]);
  for (const key of await fedListed(root)) assert.deepEqual([entryOf(r2.manifest, pathOf('fed_ddp', key)).checked_at, entryOf(r2.manifest, pathOf('fed_ddp', key)).downloaded_at], [later(1 / 96, NOW), NOW], key);
  // A newer file with the same rows (the Board prepared it again): the saved files stay as they are, and the new date is noted on each.
  const again = { states: 'whole', fed: { ...SERVED, lastModified: newer } };
  const r3 = await run(root, again, later(2 / 96, NOW));
  assert.deepEqual([changedOf(r3, 'fed_ddp'), rawOf(root)], [[], first]);
  for (const key of await fedListed(root)) assert.equal(entryOf(r3.manifest, pathOf('fed_ddp', key)).http_last_modified, newer(releaseOfKey(key)), key);
  const before = await exportOf(root);

  // A new business day of each daily series (the day after the newest saved, in H.15 and H.10): only the file of that day's year is
  // written; every other file of the Board stays byte for byte as it was, and so does every part of the export before the day's decade.
  const dayAfter = (d) => new Date(Date.parse(`${d}T00:00:00Z`) + DAY).toISOString().slice(0, 10);
  const grown = (release) => fedSeriesOf(release).map((x) => (x.frequency === '9' ? { ...x, obs: [...x.obs, { status: 'A', value: '1.23', period: dayAfter(x.obs.at(-1).period) }] } : x));
  const daily = FED_RELEASES.filter((release) => FED_DDP[release].series.some(isDaily));
  const newDay = { states: 'whole', fed: { series: (release) => (daily.includes(release) ? grown(release) : fedSeriesOf(release)), lastModified: (release) => newer(release, 2) } };
  const r4 = await run(root, newDay, later(3 / 96, NOW));
  const touched = daily.flatMap((release) => [...new Set(grown(release).filter((x) => x.frequency === '9').map((x) => `${release}/${x.obs.at(-1).period.slice(0, 4)}`))]);
  assert.deepEqual(changedOf(r4, 'fed_ddp').map(([path]) => path).sort(), touched.map((k) => pathOf('fed_ddp', k)).sort());
  assert.deepEqual(Object.entries(rawOf(root)).filter(([p]) => !touched.some((k) => p === `fed_ddp/${k}.json`)), Object.entries(first).filter(([p]) => !touched.some((k) => p === `fed_ddp/${k}.json`)));
  const after = await exportOf(root);
  for (const def of SERIES.filter((d) => d.fed && d.frequency === 'day')) {
    const s = after.data.charts.catalog.series.find((x) => x.id === def.id);
    const newest = s.parts.at(-1).file;
    for (const part of s.parts.slice(0, -1)) assert.equal(after.files[part.file], before.files[part.file], part.file);
    assert.notEqual(after.files[newest], before.files[newest], newest);
  }

  // The export: every series of the Board listed, each point the text as saved, in its unit, its source the saved file it is in,
  // dated the day the Board prepared the file its rows were taken from.
  const { data } = after;
  const entries = new Map(data.charts.catalog.series.map((s) => [s.id, s]));
  const quarter = (d) => `${d.slice(0, 4)}-Q${Math.ceil(Number(d.slice(5, 7)) / 3)}`;
  for (const def of SERIES.filter((d) => d.fed)) {
    const s = entries.get(def.id), files = data.charts.files.filter((f) => f.data.id === def.id).map((f) => f.data);
    assert.ok(s, def.id);
    const keys = (await fedListed(root)).filter((k) => releaseOfKey(k) === def.fed);
    const saved = (await Promise.all(keys.map(async (k) => (await fileOf(root, pathOf('fed_ddp', k))).rows.map((x) => ({ ...x, key: k }))))).flat().filter((x) => x.series === def.code && (def.frequency !== 'day' || !NO_VALUE.includes(x.text))).sort((a, b) => (a.date < b.date ? -1 : 1));
    const points = files.flatMap((f) => f.periods.map((period, i) => ({ period, text: f.texts[i], src: f.sources[f.refs[i]] })));
    assert.deepEqual(points.map((p) => p.period), saved.map((x) => (def.period_format === 'month' ? x.date.slice(0, 7) : def.period_format === 'quarter' ? quarter(x.date) : x.date)), def.id);
    assert.deepEqual(points.map((p) => p.text), saved.map((x) => (NO_VALUE.includes(x.text) ? null : x.text)), def.id);
    assert.deepEqual(points.map((p) => p.src.raw_path), saved.map((x) => pathOf('fed_ddp', x.key)), def.id);
    for (const p of points) assert.equal(p.src.date, (await fileOf(root, p.src.raw_path)).request.prepared.slice(0, 10), def.id);
    assert.equal(s.publisher_short, 'Fed Board');
    assert.ok(files.every((f) => f.sources.every((src) => src.source === 'fed_ddp' && src.request.url === FED_DDP[def.fed].file && src.code === fedIdentifier(def.fed, FED_DDP[def.fed].series.find((p) => p.name === def.code)))), def.id);
  }
});

test('the Board: a release saved in one file before its daily series were saved by year is asked for in full once, its rows put in the files of their years without a refusal (none is lost), and the old file taken off the disk and out of the manifest; the next run asks with the date again, and the Board’s 304 keeps every file', async () => {
  const root = await copyOfSaved();
  await forget(root, ['fed_ddp']);
  await run(root, { states: 'whole', fed: SERVED });
  const laidOut = rawOf(root);
  // Each release with a daily series put back in one file of its own, as it was saved before: every row, in the order the Board's
  // series are pinned, each oldest first, with every series' header, recorded in the manifest with the date it was downloaded with.
  const m = await manifestOf(root);
  for (const release of FED_RELEASES.filter((x) => FED_DDP[x].series.some(isDaily))) {
    const parts = m.files.filter((f) => f.source === 'fed_ddp' && releaseOfKey(f.record_date) === release);
    const files = await Promise.all(parts.map((f) => fileOf(root, f.path)));
    const rows = FED_DDP[release].series.flatMap((p) => files.flatMap((f) => f.rows).filter((x) => x.series === p.name).sort((a, b) => (a.date < b.date ? -1 : 1)));
    const head = { source: 'fed_ddp', url: files[0].url, request: { ...files[0].request, series: FED_DDP[release].series.map((p) => files.flatMap((f) => f.request.series).find((c) => c.series === p.name)).filter(Boolean) }, record_date: release, labels: files[0].labels };
    const text = `${JSON.stringify(head, null, 1).replace(/\n}$/, () => `,\n "rows": [\n${rows.map((x) => JSON.stringify(x)).join(',\n')}\n ]\n}`)}\n`;
    for (const f of parts) await rm(join(root, f.path));
    await writeFile(join(root, pathOf('fed_ddp', release)), text);
    m.files = m.files.filter((f) => !parts.includes(f));
    m.files.push({ ...parts[0], path: pathOf('fed_ddp', release), record_date: release, rows: rows.length, sha256: createHash('sha256').update(text).digest('hex') });
  }
  await editManifest(root, (x) => { x.files = m.files; });
  const oneFile = rawOf(root);
  assert.ok(Object.keys(oneFile).includes('fed_ddp/H10.json') && !Object.keys(oneFile).some((p) => p.startsWith('fed_ddp/H10/')));
  const net = { states: 'whole', fed: SERVED };
  const r = await run(root, net, later(1 / 96, NOW));
  const daily = FED_RELEASES.filter((x) => FED_DDP[x].series.some(isDaily));
  assert.deepEqual(net.asked.fed, FED_RELEASES.map((release) => ({ release, since: daily.includes(release) ? null : fedDate(release) })));
  assert.deepEqual(problemsOf(r, 'fed_ddp'), []);
  // Laid out as a first run lays it out, byte for byte; the release file of a release with no other series (H.10) is gone.
  assert.deepEqual(rawOf(root), laidOut);
  assert.equal(entryOf(r.manifest, pathOf('fed_ddp', 'H10')), undefined);
  assert.ok(r.log.some((l) => l.startsWith(`  removed  ${pathOf('fed_ddp', 'H10')} (its rows are now saved by calendar year: ${pathOf('fed_ddp', filesOf('H10')[0][0])} to `)), r.log.join('\n'));
  assert.ok(changedOf(r, 'fed_ddp').some(([p, kind]) => p === pathOf('fed_ddp', 'H15') && kind === 'revised'));
  assert.equal(summaryOf(SAVED_CHECKS, r).failed, false);
  // The next run: every release asked with its date, and kept.
  const next = { states: 'whole', fed: SERVED };
  const r2 = await run(root, next, later(2 / 96, NOW));
  assert.deepEqual([next.asked.fed, changedOf(r2, 'fed_ddp'), rawOf(root)], [FED_RELEASES.map((release) => ({ release, since: fedDate(release) })), [], laidOut]);
});

test('the Board: a release whose pinned series has a changed multiplier or unit is refused and its saved file kept, while the other releases are taken; refused again in the next run, the run fails; an answer that has lost a day is refused; a pinned series the Board’s file has never had is left out and said, and one the saved file has is refused', async () => {
  const root = await withFed();
  const first = rawOf(root);
  const scaled = { series: (release) => fedSeriesOf(release).map((s) => (release === 'H41' && s.name === 'RESPPA_N.WW' ? { ...s, multiplier: '1000' } : release === 'G19' ? { ...s, unit: 'Percent' } : s)), lastModified: newer };
  const r = await run(root, { states: 'whole', fed: scaled }, later(1 / 96, NOW));
  assert.deepEqual(problemsOf(r, 'fed_ddp').map((p) => [p.record_date, p.kept_previous, Boolean(p.refused_since)]), [['H41', true, true], ['G19', true, true]]);
  assert.match(problemsOf(r, 'fed_ddp')[0].message, /H\.4\.1 Factors Affecting Reserve Balances data file heads the series H41\/H41\/RESPPA_N\.WW differently .*: Multiplier "1000", pinned "1000000"/);
  assert.match(problemsOf(r, 'fed_ddp')[1].message, /G\.19 Consumer Credit data file heads the series G19\/CCOUT\/DTCTL\.M differently .*: Unit "Percent", pinned "Currency"/);
  assert.deepEqual([changedOf(r, 'fed_ddp'), rawOf(root)], [[], first]);
  // The saved files of the two still stand: the build reads them as before.
  assert.deepEqual(entryOf(r.manifest, pathOf('fed_ddp', 'H41')).sha256, entryOf(await manifestOf(root), pathOf('fed_ddp', 'H41')).sha256);
  const s1 = summaryOf(SAVED_CHECKS, r);
  assert.equal(s1.failed, false, s1.lines.join('\n'));
  const r2 = await run(root, { states: 'whole', fed: scaled }, later(2 / 96, NOW));
  const s2 = summaryOf(SAVED_CHECKS, r2);
  assert.equal(s2.failed, true);
  assert.match(s2.lines.at(-1), /an answer was refused in two runs running, so a person has to look at the source: Federal Reserve Board statistical releases, series for the Charts tab \(G19 to H41\)/);

  // A lost day: H.6 without its first month. Refused by save(), naming it; the saved file stays.
  const h6 = fedSeriesOf('H6'), lost = `${h6[0].name} ${h6[0].obs[0].period}`;
  const r3 = await run(root, { states: 'whole', fed: { series: (release) => (release === 'H6' ? h6.map((s) => ({ ...s, obs: s.obs.slice(1) })) : fedSeriesOf(release)), lastModified: (release) => newer(release, 2) } }, later(3 / 96, NOW));
  assert.deepEqual(problemsOf(r3, 'fed_ddp').filter((p) => p.record_date === 'H6').map((p) => p.kept_previous), [true]);
  assert.ok(problemsOf(r3, 'fed_ddp').find((p) => p.record_date === 'H6').message.includes(`lacks 1 entry that the saved copy, ${pathOf('fed_ddp', 'H6')}, has (${lost})`));
  // A saved series the file no longer has: refused, naming it.
  const r4 = await run(root, { states: 'whole', fed: { series: (release) => (release === 'H10' ? [] : fedSeriesOf(release)), lastModified: (release) => newer(release, 3) } }, later(4 / 96, NOW));
  assert.match(problemsOf(r4, 'fed_ddp').find((p) => p.record_date === 'H10').message, /H\.10 Foreign Exchange Rates data file has no series JRXWTFB_N\.B, which the saved copy, (\d+ files, )?data\/raw\/fed_ddp\/H10\/\d{4}\.json( to data\/raw\/fed_ddp\/H10\/\d{4}\.json)?, has/);
  // A zip whose data file does not inflate to the size and checksum its zip records (a byte of it changed): refused, the saved
  // file kept.
  const flip = (release, zip) => {
    if (release !== 'G17') return zip;
    const copy = Buffer.from(zip), at = copy.indexOf(Buffer.from(FED_DDP.G17.entry)) + FED_DDP.G17.entry.length + 200;
    copy[at] ^= 0x01;
    return copy;
  };
  const r6 = await run(root, { states: 'whole', fed: { ...SERVED, bytes: flip, lastModified: (release) => newer(release, 4) } }, later(5 / 96, NOW));
  assert.deepEqual(problemsOf(r6, 'fed_ddp').map((p) => [p.record_date, p.kept_previous, Boolean(p.refused_since)]), [['G17', true, true]]);
  assert.match(problemsOf(r6, 'fed_ddp')[0].message, /G17_data\.xml in the Board's zip does not inflate to the size and checksum its zip records, so it is damaged|invalid/);
  assert.deepEqual(rawOf(root), first);

  // With nothing saved, a pinned series the Board's file has never had is left out, and said; nothing is saved for its release.
  const fresh = await copyOfSaved();
  await forget(fresh, ['fed_ddp']);
  const r5 = await run(fresh, { states: 'whole', fed: { series: (release) => (release === 'H10' ? [] : fedSeriesOf(release)) } });
  assert.deepEqual([r5.unpublished.filter((u) => u.source === 'fed_ddp'), problemsOf(r5, 'fed_ddp')], [[{ source: 'fed_ddp', record_date: 'H10', series: ['JRXWTFB_N.B'] }], []]);
  assert.equal(changedOf(r5, 'fed_ddp').some(([p]) => p.includes('/fed_ddp/H10')), false);
  assert.ok(summaryOf(SAVED_CHECKS, r5).lines.includes(`  Not in the Board's file: JRXWTFB_N.B, of ${SOURCES.fed_ddp.title}. The Board's H.10 Foreign Exchange Rates data file has no line of it, so nothing of it is saved and the Charts tab leaves its line out; it is looked for again whenever the file changes.`));
});

test('the Board: when it does not answer, it is asked four times, no further release is asked for, every release is reported with its saved file kept, and no run fails for it however many in a row; HTTP 404 for a release, or a page in place of its zip, does not stop the others', async () => {
  const root = await withFed();
  const first = rawOf(root);
  const down = { states: 'whole', fed: { ...SERVED, down: true } };
  const r = await run(root, down, later(1 / 96, NOW));
  assert.deepEqual(down.asked.fed.map((a) => a.release), Array(4).fill(FED_RELEASES[0]));
  assert.deepEqual(problemsOf(r, 'fed_ddp').map((p) => [p.record_date, p.kept_previous, 'refused_since' in p]), FED_RELEASES.map((rel) => [rel, true, false]));
  assert.ok(problemsOf(r, 'fed_ddp').slice(1).every((p) => p.message === 'not asked for, because the Federal Reserve Board had not answered earlier in this run'));
  const r2 = await run(root, down, later(2 / 96, NOW));
  assert.equal(summaryOf(SAVED_CHECKS, r2).failed, false);
  assert.deepEqual(rawOf(root), first);
  // A release that is not there (HTTP 404) is asked once; a page in place of a zip is asked again; the others are asked.
  const some = { states: 'whole', fed: { ...SERVED, gone: (release) => release === 'H15', html: (release) => release === 'H41' } };
  const r3 = await run(root, some, later(3 / 96, NOW));
  assert.deepEqual(some.asked.fed.map((a) => a.release), ['H15', ...Array(4).fill('H41')]);
  assert.match(problemsOf(r3, 'fed_ddp')[0].message, /FRB_h15_xml\.zip failed after 1 attempt: HTTP 404$/);
  assert.match(problemsOf(r3, 'fed_ddp')[1].message, /failed after 4 attempts: the Board answered with text\/html, not a zip file$/);
  assert.deepEqual(problemsOf(r3, 'fed_ddp').slice(2).map((p) => p.record_date), FED_RELEASES.slice(2));
});

// --- BEA's monthly file ---

const MONTHLY = 'bea_series_monthly';
const RELEASE = releaseDay(BEA_MONTHLY_DATE);
const NEXT = new Date(Date.parse(BEA_MONTHLY_DATE) + DAY).toUTCString();
const inOrder = (rows) => [...rows].sort((a, b) => BEA_MONTHLY.indexOf(a.series) - BEA_MONTHLY.indexOf(b.series) || (a.period < b.period ? -1 : 1));
const MADE_MONTHLY = { rows: () => madeUpMonthly() };

test('BEA’s monthly file is read for its four series only, each month as published, sorted by series and month; a series it lacks is named; refused: a line that is not a month and a value, a month given twice, or price indexes that do not average 100 over the reference year', () => {
  const made = madeUpMonthly();
  // BEA lists its series by code; the rows are saved in BEA_MONTHLY's order.
  const text = nipaMonthText([...made].sort((a, b) => (a.series < b.series ? -1 : 1)));
  const read = text.split(/\r?\n/).slice(1).map((l) => nipaMonthLine(l)).filter(Boolean);
  assert.deepEqual(beaMonthlyOf({ series: read }), { rows: inOrder(made), missing: [] });
  assert.equal(nipaMonthLine('A229RX,2019M12,"45,884"').value, '45,884');
  assert.equal(nipaMonthLine('A229RC,2019M12,"1"'), null);
  assert.deepEqual(beaMonthlyOf({ series: read.filter((r) => r.series !== 'A229RX') }).missing, ['A229RX']);
  assert.throws(() => nipaMonthLine('DPCERG,2019Q4,"101.000"'), /BEA's monthly file has a line for DPCERG that is not a month and a value: DPCERG,2019Q4/);
  assert.throws(() => beaMonthlyOf({ series: read, bad: ['one', 'two'] }), /^Error: one \(and 1 more line\(s\) like it\)$/);
  assert.throws(() => beaMonthlyOf({ series: [...read, read[3]] }), /gives 1 month\(s\) of its chart series twice \(A072RC 2015M04\)/);
  const rebased = read.map((r) => (r.series === 'DPCCRG' ? { ...r, value: (Number(r.value) * 0.9).toFixed(3) } : r));
  assert.throws(() => beaMonthlyOf({ series: rebased }), /BEA's price index DPCCRG averages 90\.000 over the months of 2017, not 100: BEA has moved the year/);
  assert.equal(monthKey('2026M10'), '2026-10');
});

test('BEA’s monthly file: with none saved, a run asks once without a date and saves the four series as a release of their own; the next run asks with its date and BEA’s 304 keeps it; a newer file whose months are revised is saved beside it, which is kept; one that lacks a series kept here is refused, and the saved release stays', async () => {
  const root = await copyOfSaved();
  await forget(root, [MONTHLY]);
  const net = { states: 'whole', beaMonthly: MADE_MONTHLY };
  const r = await run(root, net);
  assert.deepEqual(net.asked.beaMonthly, [{ since: null }]);
  assert.deepEqual([changedOf(r, MONTHLY), problemsOf(r, MONTHLY)], [[[pathOf(MONTHLY, RELEASE), 'new']], []]);
  const f = await fileOf(root, pathOf(MONTHLY, RELEASE));
  assert.deepEqual([f.rows, f.request.url, entryOf(r.manifest, pathOf(MONTHLY, RELEASE)).http_last_modified], [inOrder(madeUpMonthly()), SOURCES.bea_series_monthly.url, BEA_MONTHLY_DATE]);

  // The next run: asked with the date of the release saved; 304; nothing changes.
  const first = rawOf(root);
  const next = { states: 'whole', beaMonthly: MADE_MONTHLY };
  const r2 = await run(root, next, later(1 / 96, NOW));
  assert.deepEqual([next.asked.beaMonthly, changedOf(r2, MONTHLY), problemsOf(r2, MONTHLY), rawOf(root)], [[{ since: BEA_MONTHLY_DATE }], [], [], first]);
  assert.equal(entryOf(r2.manifest, pathOf(MONTHLY, RELEASE)).checked_at, later(1 / 96, NOW));

  // A newer file that revises a month: a new release beside the saved one, which is kept as it is.
  const revised = { states: 'whole', beaMonthly: { lastModified: NEXT, rows: () => madeUpMonthly().map((x) => (x.series === 'A072RC' && x.period === '2019M12' ? { ...x, value: '9.9' } : x)) } };
  const r3 = await run(root, revised, later(2 / 96, NOW));
  assert.deepEqual([changedOf(r3, MONTHLY), problemsOf(r3, MONTHLY)], [[[pathOf(MONTHLY, releaseDay(NEXT)), 'new']], []]);
  assert.deepEqual(r3.kept.filter((k) => k.source === MONTHLY).map((k) => k.path), [pathOf(MONTHLY, RELEASE)]);
  // A newer file that has lost a month a saved release has: refused, not saved as a new file; the saved releases stay.
  const shorter = { states: 'whole', beaMonthly: { lastModified: new Date(Date.parse(NEXT) + DAY).toUTCString(), rows: () => madeUpMonthly().filter((x) => x.period !== '2015M01') } };
  const kept = rawOf(root);
  const r3b = await run(root, shorter, later(2.5 / 96, NOW));
  assert.deepEqual(problemsOf(r3b, MONTHLY).map((p) => [p.kept_previous, Boolean(p.refused_since)]), [[true, true]]);
  assert.match(problemsOf(r3b, MONTHLY)[0].message, /lacks 4 entries that the newest saved copy, data\/raw\/bea_series_monthly\/.*\.json, has \(DPCERG 2015M01, DPCCRG 2015M01, A072RC 2015M01, A229RX 2015M01\)/);
  assert.deepEqual(rawOf(root), kept);
  // A newer file still that lacks real income a person: refused; the saved releases stay; the run says so.
  const lacking = { states: 'whole', beaMonthly: { lastModified: new Date(Date.parse(NEXT) + 2 * DAY).toUTCString(), rows: () => madeUpMonthly().filter((x) => x.series !== 'A229RX') } };
  const before = rawOf(root);
  const r4 = await run(root, lacking, later(3 / 96, NOW));
  assert.deepEqual(problemsOf(r4, MONTHLY).map((p) => [p.record_date, p.kept_previous, Boolean(p.refused_since)]), [[releaseDay(NEXT), true, true]]);
  assert.match(problemsOf(r4, MONTHLY)[0].message, /BEA's monthly file of .* has no line of A229RX, which the newest saved release, data\/raw\/bea_series_monthly\/.*\.json, has/);
  assert.deepEqual(rawOf(root), before);
  // With none saved, a series BEA's file has never had is left out, and said.
  const fresh = await copyOfSaved();
  await forget(fresh, [MONTHLY]);
  const r5 = await run(fresh, { states: 'whole', beaMonthly: { rows: () => madeUpMonthly().filter((x) => x.series !== 'A072RC') } });
  assert.deepEqual(r5.unpublished.filter((u) => u.source === MONTHLY), [{ source: MONTHLY, record_date: RELEASE, series: ['A072RC'] }]);
  assert.ok(summaryOf(SAVED_CHECKS, r5).lines.includes(`  Not in BEA's monthly file: A072RC, of ${SOURCES.bea_series_monthly.title}. BEA's monthly file of ${RELEASE} has no line of it, so nothing of it is saved and the Charts tab leaves its line out; it is looked for again whenever BEA's monthly file is read in full.`));
});

test('BEA’s monthly file laid out another way (a changed header) is asked for once and refused, the saved release kept; refused again in the next run, the run fails', async () => {
  const root = await copyOfSaved();
  await forget(root, [MONTHLY]);
  await run(root, { states: 'whole', beaMonthly: MADE_MONTHLY });
  const raw = rawOf(root);
  const header = { lastModified: NEXT, rows: () => madeUpMonthly(), text: (t) => t.replace('%SeriesCode,Period,Value', '%SeriesCode,Period,Value,Status') };
  const net = { states: 'whole', beaMonthly: header };
  const r = await run(root, net, later(1 / 96, NOW));
  assert.deepEqual(net.asked.beaMonthly, [{ since: BEA_MONTHLY_DATE }]);
  assert.deepEqual(problemsOf(r, MONTHLY).map((p) => [p.path, p.kept_previous, Boolean(p.refused_since)]), [[pathOf(MONTHLY, RELEASE), true, true]]);
  assert.match(problemsOf(r, MONTHLY)[0].message, /^BEA's monthly file does not begin "%SeriesCode,Period,Value" but "%SeriesCode,Period,Value,Status"\. Has BEA changed the layout\? The answer is not taken/);
  assert.deepEqual(rawOf(root), raw);
  assert.equal(summaryOf(SAVED_CHECKS, r).failed, false);
  const again = summaryOf(SAVED_CHECKS, await run(root, { states: 'whole', beaMonthly: header }, later(2 / 96, NOW)));
  assert.equal(again.failed, true);
  assert.match(again.lines.at(-1), new RegExp(`an answer was refused in two runs running, so a person has to look at the source: ${SOURCES.bea_series_monthly.title} \\(${RELEASE}\\)`));
});

// --- Treasury's Daily Treasury Statement ---

const DTS = 'dts_cash';
// (The runs here start from DAYTIME, so that all of them fall in one year and one month.)
const YEAR = DAYTIME.slice(0, 4);
const JANUARY = DAYTIME.slice(5, 7) === '01';
/** Every year from the current one back to 2005, newest first: the order a first run asks for them in. */
const DTS_YEARS = Array.from({ length: Number(YEAR) - SOURCES.dts_cash.first_year + 1 }, (_, i) => String(Number(YEAR) - i));
const dueDts = [YEAR, ...(JANUARY ? [String(Number(YEAR) - 1)] : [])];
/**
 * A year of Table I made up as Treasury's API gives it: a few business days, each with the lines Table I had then: until September
 * 2021 the Federal Reserve Account and the Tax and Loan Note accounts, until 15 April 2022 the Treasury General Account, and from 18
 * April 2022 its four lines, the closing balance in the opening balance's column.
 */
export function madeUpDts(year) {
  const days = [`${year}-01-03`, `${year}-01-04`, `${year}-01-05`, ...(year === '2022' ? ['2022-04-14', '2022-04-15', '2022-04-18', '2022-04-19'] : [])];
  return days.flatMap((d, i) => {
    const close = String(400000 + Number(year) * 10 + i);
    const row = (account_type, line, open, closing) => ({ record_date: d, account_type, open_today_bal: open, close_today_bal: closing, src_line_nbr: String(line) });
    if (d >= '2022-04-18') return [row('Treasury General Account (TGA) Opening Balance', 1, '390000', 'null'), row('Total TGA Deposits (Table II)', 2, '20000', 'null'), row('Total TGA Withdrawals (Table II) (-)', 3, '10000', 'null'), row('Treasury General Account (TGA) Closing Balance', 4, close, 'null')];
    if (d >= '2021-10-01') return [row('Treasury General Account (TGA)', 1, '390000', close)];
    return [row('Federal Reserve Account', 1, '390000', close), row('Tax and Loan Note Accounts (Table V)', 2, '1999', '2000')];
  });
}
const MADE_DTS = { rows: (year) => madeUpDts(year) };

test('Table I of the Daily Treasury Statement gives one closing balance of the Treasury General Account a day across its three names, from the column it is in under each; refused: a line name Treasury has not used before, a day with no closing balance or two, a balance that is not a whole number of millions, a day not of the year', () => {
  const rows = madeUpDts('2022');
  assert.deepEqual(dtsClosing(rows, '2022').map((c) => [c.date, c.account_type, c.field, c.text]), [
    ['2022-01-03', 'Treasury General Account (TGA)', 'close_today_bal', '420220'],
    ['2022-01-04', 'Treasury General Account (TGA)', 'close_today_bal', '420221'],
    ['2022-01-05', 'Treasury General Account (TGA)', 'close_today_bal', '420222'],
    ['2022-04-14', 'Treasury General Account (TGA)', 'close_today_bal', '420223'],
    ['2022-04-15', 'Treasury General Account (TGA)', 'close_today_bal', '420224'],
    ['2022-04-18', 'Treasury General Account (TGA) Closing Balance', 'open_today_bal', '420225'],
    ['2022-04-19', 'Treasury General Account (TGA) Closing Balance', 'open_today_bal', '420226'],
  ]);
  assert.deepEqual(dtsClosing(madeUpDts('2019'), '2019').map((c) => [c.account_type, c.field]), Array(3).fill(['Federal Reserve Account', 'close_today_bal']));
  // Every name is either the closing balance or another line; none is both.
  assert.deepEqual(DTS_OTHER.filter((n) => n in DTS_CLOSING), []);
  for (const [bad, message] of [
    [[...rows, { ...rows[0], account_type: 'Treasury General Account (TGA) Final Balance' }], /has a line OpenGov does not know: "Treasury General Account \(TGA\) Final Balance"\. It may be the Treasury General Account's closing balance under a new name/],
    [rows.filter((x) => !(x.record_date === '2022-04-19' && x.src_line_nbr === '4')), /gives 2022-04-19 no closing balance of the Treasury General Account$/],
    [[...rows, rows.at(-1)], /gives 2022-04-19 2 closing balances of the Treasury General Account$/],
    [rows.map((x) => (x.record_date === '2022-01-03' ? { ...x, close_today_bal: '420220.5' } : x)), /gives the Treasury General Account's closing balance on 2022-01-03 as "420220\.5" \(close_today_bal\), which is not a whole number of millions/],
    [rows.map((x) => (x.record_date === '2022-04-18' && x.src_line_nbr === '4' ? { ...x, open_today_bal: 'null' } : x)), /on 2022-04-18 as "null" \(open_today_bal\)/],
    [rows.map((x) => (x.record_date === '2022-01-03' ? { ...x, record_date: '2021-12-31' } : x)), /has 1 day\(s\) not of 2022 \(2021-12-31\)/],
  ]) assert.throws(() => dtsClosing(bad, '2022'), message);
  assert.deepEqual(dtsYears('2031-03-02T22:00:00Z', (y) => y !== '2007'), ['2031', '2007']);
  assert.deepEqual(dtsYears('2031-01-02T22:00:00Z', () => true), ['2031', '2030']);
  assert.deepEqual(dtsYears('2007-01-02T22:00:00Z', () => false), ['2007', '2006', '2005']);
  assert.equal(dtsUrl('2022'), 'https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/dts/operating_cash_balance?fields=record_date,account_type,open_today_bal,close_today_bal,src_line_nbr&filter=record_date:gte:2022-01-01,record_date:lte:2022-12-31&sort=record_date,src_line_nbr');
});

test('the Daily Treasury Statement: a first run asks for every year from the current one back to 2005, one at a time, and saves each; the next asks for the current year (and the year before in January) and keeps the rest; an answer that has lost a day, or has a line name Treasury has not used before, is refused and the saved year kept; when Treasury does not answer, no further year is asked for; the export has one closing balance a day', async () => {
  const root = await copyOfSaved();
  await forget(root, [DTS]);
  const net = { states: 'whole', dts: MADE_DTS };
  const r = await run(root, net, DAYTIME);
  assert.deepEqual(net.asked.dts, DTS_YEARS);
  assert.deepEqual([changedOf(r, DTS), problemsOf(r, DTS)], [DTS_YEARS.map((y) => [pathOf(DTS, y), 'new']), []]);
  for (const year of [DTS_YEARS.at(-1), '2022', YEAR]) {
    const f = await fileOf(root, pathOf(DTS, year));
    assert.deepEqual([f.url, f.rows], [dtsUrl(year), madeUpDts(year)], year);
  }
  // The next run: the current year (and in January the year before), each answered as saved; the rest kept, and said.
  const first = rawOf(root);
  const next = { states: 'whole', dts: MADE_DTS };
  const r2 = await run(root, next, later(1 / 96, DAYTIME));
  assert.deepEqual([next.asked.dts, changedOf(r2, DTS), problemsOf(r2, DTS), rawOf(root)], [dueDts, [], [], first]);
  assert.deepEqual(r2.kept.filter((k) => k.source === DTS).map((k) => k.path).sort(), DTS_YEARS.filter((y) => !dueDts.includes(y)).map((y) => pathOf(DTS, y)).sort());
  assert.ok(summaryOf(SAVED_CHECKS, r2).lines.includes(`  Kept as saved: ${DTS_YEARS.length - dueDts.length} files of ${SOURCES.dts_cash.title} (earlier years; they are not asked for again).`));

  // The current year without its first day, or with a line Treasury has not used before: refused, the saved year kept.
  const lostDay = { states: 'whole', dts: { rows: (year) => madeUpDts(year).filter((x) => year !== YEAR || x.record_date !== `${YEAR}-01-03`) } };
  const r3 = await run(root, lostDay, later(2 / 96, DAYTIME));
  assert.deepEqual(problemsOf(r3, DTS).map((p) => [p.record_date, p.kept_previous, Boolean(p.refused_since)]), [[YEAR, true, true]]);
  assert.match(problemsOf(r3, DTS)[0].message, new RegExp(`lacks \\d+ entr(y|ies) that the saved copy, data/raw/dts_cash/${YEAR}\\.json, has \\(${YEAR}-01-03 `));
  const renamed = { states: 'whole', dts: { rows: (year) => madeUpDts(year).map((x) => (year === YEAR && /Closing Balance|Federal Reserve Account|\(TGA\)$/.test(x.account_type) ? { ...x, account_type: 'Treasury General Account (TGA) End of Day' } : x)) } };
  const r4 = await run(root, renamed, later(3 / 96, DAYTIME));
  assert.match(problemsOf(r4, DTS)[0].message, /has a line OpenGov does not know: "Treasury General Account \(TGA\) End of Day"/);
  assert.deepEqual(rawOf(root), first);
  // Treasury not answering: asked four times, then no further year in this run; the saved years kept; no failure.
  await notDue(root, later(4 / 96, DAYTIME));
  await writeFile(join(root, pathOf(DTS, '2010')), '{}\n');
  const down = { states: 'whole', dts: { ...MADE_DTS, down: (year) => year === YEAR } };
  const r5 = await run(root, down, later(4 / 96, DAYTIME));
  assert.deepEqual(down.asked.dts, Array(4).fill(YEAR));
  assert.deepEqual(problemsOf(r5, DTS).map((p) => [p.record_date, p.kept_previous]), [...dueDts.map((y) => [y, true]), ['2010', false]]);
  assert.equal(summaryOf(SAVED_CHECKS, r5).failed, false);

  // The export: Treasury's cash, one point a day, each the day's closing balance in millions as published.
  const { data } = await exportOf(await (async () => { const fresh = await copyOfSaved(); await forget(fresh, [DTS]); await run(fresh, { states: 'whole', dts: MADE_DTS }, DAYTIME); return fresh; })());
  const parts = data.charts.files.filter((f) => f.data.id === 'treasury_cash').map((f) => f.data);
  const closing = DTS_YEARS.slice().reverse().flatMap((y) => dtsClosing(madeUpDts(y), y));
  assert.deepEqual([parts.flatMap((p) => p.periods), parts.flatMap((p) => p.texts), parts.flatMap((p) => p.values)], [closing.map((c) => c.date), closing.map((c) => c.text), closing.map((c) => Number(c.text) * 1e6)]);
  assert.ok(parts.every((p) => p.sources.every((s) => s.request.url.includes(`account_type:eq:${s.code.replace(/ /g, '%20')}`) && s.column === DTS_CLOSING[s.code])));
});
