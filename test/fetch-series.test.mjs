// The real downloader, against the canned network, for the chart series' sources. BLS (see "BLS" in src/fetch.mjs): one
// request a decade carries CPI-U and the chart series, and its answer is split into bls_cpi/<decade>.json and
// bls_series/<decade>.json, each held to its own saved copy; the current decade is asked for on every run (with the next one
// at a decade's turn, and the one before while a month of it is marked preliminary), and the earlier decades from the 1930s at
// most two a run, newest first, until every one is saved. BEA (see "BEA" in src/fetch.mjs): one pass over its file gives GDP,
// saved as bea_nipa always was, and three chart series, saved as bea_series. Treasury's yield curves (see "Treasury's daily
// par yield curves" in src/fetch.mjs): one CSV per curve and calendar year, the current year every run, the year before too
// in January, each earlier year once. (A file of its own so that it runs beside the other downloader tests.)
//
// The canned BLS answers each decade with what is saved of it. Where a test needs a decade that is not saved, it answers with
// made-up months (`rowsFor`), up to the newest month of CPI-U saved. Nothing here assumes which decades are saved, or the
// month a series begins in.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { compute } from '../src/build.mjs';
import { monthsOf } from '../src/perspective.mjs';
import { parseYields, csvFields, yieldYears, yieldsUrl } from '../src/yields.mjs';
import { parseBls, parseBlsSeries, blsDecades, blsBackfill, newestMonth, hasPreliminary, BLS_SERIES, BLS_FIRST_DECADE, BLS_PER_RUN, BEA_URL, BEA_SERIES, BEA_REFERENCE_YEAR, parseNipa, beaSeriesOf, releaseDay } from '../src/context-fetch.mjs';
import { SOURCES } from '../src/sources.mjs';
import { SERIES } from '../src/charts-catalog.mjs';
import {
  saved, listed, NOW, DAYTIME, later, copyOfSaved, shaOf, rawOf, exportOf, run, manifestOf, fileOf, entryOf, editManifest, summaryOf, SAVED_CHECKS,
  blsBody, blsSaved, BLS_LIMIT, BLS_DECADE, BLS_ASKED, BLS_ALWAYS, BLS_IDS, BLS_BACKFILL, WEEKLY,
  NEWEST_RELEASE, BEA_DATE, BEA_SERIES_ROWS, nipaText, madeUpSeries,
  yieldColumns, madeUpYields, yieldsCsv,
} from './fetch-harness.mjs';

const DECADE = BLS_DECADE;
const CPI = 'CUUR0000SA0';
const FILES = ['bls_cpi', 'bls_series'];
const pathOf = (src, d) => `data/raw/${src}/${d}.json`;
const CPI_FILE = pathOf('bls_cpi', DECADE), SERIES_FILE = pathOf('bls_series', DECADE);
const blsProblems = (r) => r.problems.filter((p) => FILES.includes(p.source));
const blsChanged = (r) => r.changed.filter((c) => FILES.includes(c.source)).map((c) => [c.path, c.kind]).sort();
const isSaved = (src, d) => listed(src).some((f) => f.record_date === d);
const plus9 = (d) => String(Number(d) + 9);
/** The Charts catalog's default chart is listed, draws 1 to 4 series (written out here), and names only series of the catalog. */
const defaultListed = (catalog) => {
  const d = catalog.default, ids = new Set(catalog.series.map((s) => s.id));
  assert.ok(d && Array.isArray(d.series) && d.series.length >= 1 && d.series.length <= 4, JSON.stringify(d));
  assert.deepEqual(d.series.filter((id) => !ids.has(id)), []);
};
/** The earlier decades a temporary project lacks either file of, newest first, by its manifest. */
const missingIn = (manifest) => blsBackfill(DECADE, (d) => FILES.every((src) => manifest.files.some((f) => f.source === src && f.record_date === d)));
/** What a run of a temporary project asks for whole: the current decade, the one before while a month of it saved there is marked preliminary, the next while the newest month saved is the current decade's last December. */
async function alwaysIn(root) {
  const m = await manifestOf(root), before = String(Number(DECADE) - 10);
  let marked = false;
  for (const src of FILES) if (m.files.some((f) => f.source === src && f.record_date === before)) marked ||= hasPreliminary((await fileOf(root, pathOf(src, before))).rows);
  return [DECADE, ...(marked ? [before] : []), ...(BLS_ASKED.next ? [BLS_ASKED.next] : [])];
}
/** The problems a run reports when BLS does not answer for the current decade: both of its files, then each saved file of a decade always asked with it, which is not asked for after that. */
const unanswered = BLS_ALWAYS.flatMap((d, i) => FILES.filter((src) => i === 0 || isSaved(src, d)).map((src) => [src, pathOf(src, d), isSaved(src, d)]));
/** USAspending's weekly downloads not due at `at`, so that a run then asks only what this file is about. */
const notDue = (root, at) => editManifest(root, (m) => { for (const f of m.files) if (WEEKLY.some((w) => w.path === f.path) || ['usaspending_explorer', 'usaspending_state_detail'].includes(f.source)) f.checked_at = later(-1 / 1440, at); });

// --- Made-up months, for decades not saved ---
// The newest month of CPI-U saved: made-up months run to it, as BLS's would.
const NEWEST_MONTH = newestMonth(listed('bls_cpi').flatMap((f) => saved(`bls_cpi/${f.record_date}.json`).rows));
const UNIT = SOURCES.bls_series.series_units;
const MONTHS_OF = (d) => Array.from({ length: 120 }, (_, i) => [String(Number(d) + Math.floor(i / 12)), String((i % 12) + 1).padStart(2, '0')]).filter(([y, m]) => `${y}-${m}` <= NEWEST_MONTH);
// CPI-U made up, written as BLS writes it: to one decimal before 2007, to three from then.
const madeUpCpi = (year, m) => {
  const n = (Number(year) - 1900) * 12 + Number(m);
  return (10 + n / 10).toFixed(Number(year) < 2007 ? 1 : 3);
};
const cpiOf = (d) => MONTHS_OF(d).map(([year, m]) => ({ series: CPI, year, period: `M${m}`, value: madeUpCpi(year, m), footnotes: [] }));
// The two newest months of the employers' surveys are preliminary, as BLS marks them.
const PRELIMINARY = MONTHS_OF(DECADE).slice(-2).map(([y, m]) => `${y}-${m}`);
const madeUp = (id, year, m) => {
  const n = (Number(year) - 1900) * 12 + Number(m);
  return { index: (50 + n / 10).toFixed(3), percent: (3 + (n % 70) / 10).toFixed(1), thousands: String(30000 + n * 10), dollars: (2 + n / 100).toFixed(2) }[UNIT[id]];
};
const seriesOf = (d) => BLS_SERIES.flatMap((series) => MONTHS_OF(d).map(([year, m]) => ({ series, year, period: `M${m}`, value: madeUp(series, year, m), footnotes: /^(CES|JTS)/.test(series) && PRELIMINARY.includes(`${year}-${m}`) ? [{ code: 'P', text: 'preliminary' }] : [] })));
/** What the canned BLS has of a decade: what is saved of it, and made-up months for a file of it that is not saved. */
const rowsFor = (d) => [...(isSaved('bls_cpi', d) ? blsSaved(d).filter((r) => r.series === CPI) : cpiOf(d)), ...(isSaved('bls_series', d) ? blsSaved(d).filter((r) => r.series !== CPI) : seriesOf(d))];
const made = { rows: (rows, d) => rowsFor(d) };
/** Take an earlier decade out of a temporary project, both files, as if it had never been saved. */
async function forget(root, d) {
  await editManifest(root, (m) => { m.files = m.files.filter((f) => !(FILES.includes(f.source) && f.record_date === d)); });
  for (const src of FILES) await rm(join(root, pathOf(src, d)), { force: true });
}

test('BLS’s answer is read back as saved, each file’s series apart; a series BLS has no month of has none; its annual average is not kept', () => {
  const rows = rowsFor(DECADE), body = blsBody(rows, BLS_IDS);
  assert.deepEqual(parseBls(body, DECADE), rows.filter((r) => r.series === CPI).map(({ series, ...r }) => r));
  assert.deepEqual(parseBlsSeries(body, DECADE), rows.filter((r) => r.series !== CPI));
  // Series by series in BLS_SERIES's order: every one BLS gives a month of in the decade (in a decade's first weeks, JOLTS has none).
  assert.deepEqual([...new Set(parseBlsSeries(body, DECADE).map((r) => r.series))], BLS_SERIES.filter((id) => rows.some((r) => r.series === id)));
  if (isSaved('bls_cpi', DECADE)) assert.deepEqual(parseBls(blsBody(saved(`bls_cpi/${DECADE}.json`).rows), DECADE), saved(`bls_cpi/${DECADE}.json`).rows);
  // BLS lists a series it has no month of with no data, and says so in its messages: no rows, in either file.
  const empty = blsBody([], BLS_IDS);
  assert.deepEqual([parseBls(empty, DECADE), parseBlsSeries(empty, DECADE)], [[], []]);
  assert.equal(empty.message.length, BLS_IDS.length);
  // BLS's annual average (M13) is not kept.
  const m13 = (series) => blsBody([...rows, { series, year: DECADE, period: 'M13', value: '5.0', footnotes: [] }], BLS_IDS);
  assert.deepEqual([parseBls(m13(CPI), DECADE), parseBlsSeries(m13('LNS14000000'), DECADE)], [parseBls(body, DECADE), parseBlsSeries(body, DECADE)]);
  // The request carries CPI-U and every chart series (each run's request is BLS_IDS: fetch-context.test.mjs), each once: no more than
  // the 25 series a request may carry. (A series pinned in series_units is one more; nothing here counts them.)
  assert.ok(new Set(BLS_IDS).size === BLS_IDS.length && BLS_IDS.length <= 25, `${BLS_IDS.length} series in one request`);
  assert.deepEqual(new Set(SERIES.filter((d) => d.bls === 'bls_series').map((d) => d.code)), new Set(BLS_SERIES));
  assert.deepEqual(SERIES.filter((d) => d.bls === 'bls_cpi').map((d) => d.code), [CPI]);
});

test('BLS’s answer is refused file by file: a year outside the decade, a period that is not a month, a month given twice, or a value that is neither a number nor "-"', () => {
  const rows = rowsFor(DECADE);
  const first = rows.find((r) => r.series === 'LNS14000000'), payroll = rows.find((r) => r.series === 'CES0000000001');
  for (const [answer, message] of [
    [[...rows, { series: 'LNS14000000', year: String(Number(DECADE) + 10), period: 'M01', value: '4.0', footnotes: [] }], new RegExp(`BLS was asked for ${DECADE} to ${plus9(DECADE)} and answered with 1 month\\(s\\) outside it \\(${Number(DECADE) + 10} M01\\)`)],
    [[...rows, { series: 'LNS14000000', year: DECADE, period: 'S01', value: '4.0', footnotes: [] }], new RegExp(`BLS answered series LNS14000000 with 1 period\\(s\\) that are not months \\(${DECADE} S01\\)`)],
    [[...rows, { ...first, value: '4.1' }], new RegExp(`BLS answered series LNS14000000 with 1 month\\(s\\) given twice \\(${first.year}-${first.period}\\)`)],
    [rows.map((r) => (r === payroll ? { ...r, value: 'n/a' } : r)), new RegExp(`BLS gives series CES0000000001 for ${payroll.year} ${payroll.period} as "n/a", which is neither a number nor "-"`)],
  ]) {
    // A row of a chart series refuses bls_series only: the CPI-U of the same answer is read as it is.
    const body = blsBody(answer, BLS_IDS);
    assert.throws(() => parseBlsSeries(body, DECADE), message);
    assert.deepEqual(parseBls(body, DECADE), parseBls(blsBody(rows, BLS_IDS), DECADE));
  }
  // And CPI-U's own, the same way.
  assert.throws(() => parseBls(blsBody([...rows, { series: CPI, year: String(Number(DECADE) - 1), period: 'M12', value: '1.000', footnotes: [] }], BLS_IDS), DECADE), /answered with 1 month\(s\) outside it/);
  // "-" is a month BLS did not publish, not a refusal.
  assert.equal(parseBlsSeries(blsBody([{ series: 'LNS14000000', year: DECADE, period: 'M01', value: '-', footnotes: [{ code: 'X', text: 'x' }] }], ['LNS14000000']), DECADE)[0].value, '-');
});

test('the earlier decades: from none saved, each run asks for the current decade and at most two earlier ones, newest first, one request each, until every decade from the 1930s is saved; then a run asks only for what it always asks and changes nothing; amounts are converted with CPI-U from every decade saved; and the catalog lists every BLS series from the month it begins', async () => {
  const root = await copyOfSaved();
  const all = Array.from({ length: (Number(DECADE) - Number(BLS_FIRST_DECADE)) / 10 }, (_, i) => String(Number(BLS_FIRST_DECADE) + i * 10));
  // Whatever is saved here, the earlier decades are not: the backfill runs from the start, however far the real one has got.
  for (const d of all) await forget(root, d);
  let n = 0, last, always;
  for (;;) {
    const before = await manifestOf(root);
    always = await alwaysIn(root);
    const missing = missingIn(before).filter((d) => !always.includes(d));
    const net = { states: 'whole', bls: made };
    // (Runs a quarter of an hour apart, so that nothing else is due in between.)
    const r = await run(root, net, later(++n / 96, NOW));
    const asked = [...always, ...missing.slice(0, BLS_PER_RUN)];
    assert.deepEqual(net.asked.bls.map((b) => [b.startyear, b.endyear, b.seriesid]), asked.map((d) => [d, plus9(d), BLS_IDS]), `run ${n}`);
    assert.ok(missing.length === 0 || net.asked.bls.length === always.length + Math.min(missing.length, BLS_PER_RUN));
    // Each file of an earlier decade asked for is saved, new; and the current decade's chart series, the first time, if they were not saved.
    const fresh = (d) => FILES.filter((src) => !before.files.some((f) => f.source === src && f.record_date === d)).map((src) => [pathOf(src, d), 'new']);
    assert.deepEqual(blsChanged(r), [...missing.slice(0, BLS_PER_RUN).flatMap(fresh), ...fresh(DECADE)].sort(), `run ${n}`);
    assert.deepEqual(blsProblems(r), []);
    assert.deepEqual(r.unpublished.filter((u) => FILES.includes(u.source) && u.record_date !== BLS_ASKED.next), []);
    last = r;
    if (!missing.length) break;
    assert.ok(n <= Math.ceil(all.length / BLS_PER_RUN) + 1, 'every decade is saved within as many runs as it takes, two a run');
  }
  assert.ok(n > 1, 'the backfill took more than one run');
  // Every decade from the 1930s is saved, both files; the last run asked only for what it always asks, and changed nothing at all.
  const m = await manifestOf(root);
  for (const d of [...all, DECADE]) for (const src of FILES) assert.ok(m.files.some((f) => f.source === src && f.record_date === d), `${src} ${d}`);
  assert.deepEqual(last.changed, []);
  const earlier = all.filter((d) => !always.includes(d));
  assert.deepEqual(last.kept.filter((k) => FILES.includes(k.source)).map((k) => k.path).sort(), earlier.flatMap((d) => FILES.map((src) => pathOf(src, d))).sort());
  // Each file records the request that returns its own rows: its decade, its own series only.
  for (const d of all) {
    for (const [src, ids] of [['bls_cpi', [CPI]], ['bls_series', BLS_SERIES]]) {
      const f = await fileOf(root, pathOf(src, d));
      assert.deepEqual([f.source, f.record_date, f.request], [src, d, { url: SOURCES[src].url, body: { seriesid: ids, startyear: d, endyear: plus9(d) } }]);
    }
  }
  assert.ok(summaryOf(SAVED_CHECKS, last).lines.includes(`  Kept as saved: ${earlier.length} files of ${SOURCES.bls_series.title} (earlier decades; they are not asked for again).`));
  // Saved twice running from the same answers, nothing moved.
  const raw = rawOf(root);
  const again = { states: 'whole', bls: made };
  await run(root, again, later(++n / 96, NOW));
  assert.deepEqual([again.asked.bls.map((b) => b.startyear), rawOf(root)], [always, raw]);

  // Amounts in the dollars of one year are converted with BLS's CPI-U from every decade saved: each fiscal year's months are
  // the saved months, as BLS writes them, every year whose months are all out is whole, and every decade read is named.
  const data = await compute(root);
  const P = data.perspective;
  const month = new Map();
  for (const d of [...all, DECADE]) for (const r of (await fileOf(root, pathOf('bls_cpi', d))).rows) month.set(`${r.year}-${r.period.slice(1)}`, r.value);
  for (const y of P.years) {
    for (const [mm, text] of y.cpi_months) assert.equal(text, month.get(mm), `FY${y.fiscal_year} ${mm}`);
    if (monthsOf(y.fiscal_year, y.months).at(-1) <= NEWEST_MONTH) assert.ok(y.cpi_complete, `FY${y.fiscal_year}`);
  }
  assert.equal(P.years[0].fiscal_year, 1940);
  // The files named are the decades of the months some year is converted with (its months, a month never published, the month
  // of its debt figure): in a new decade's first weeks, no year may have a month of it yet.
  const decadeOf = (m) => `${m.slice(0, 3)}0`;
  const usedMonths = P.years.flatMap((y) => [...y.cpi_months.map(([m]) => m), ...y.cpi_never, ...(y.cpi_debt_month ? [y.cpi_debt_month[0]] : [])]);
  assert.deepEqual(P.sources.cpi.raw_paths, [...new Set(usedMonths.map(decadeOf))].sort().map((d) => pathOf('bls_cpi', d)));
  assert.ok(P.sources.cpi.raw_paths.length >= all.length, 'every earlier decade from the 1930s is read');
  // Each year names the files its own months are in, and the file of its debt figure's month.
  for (const y of P.years) {
    assert.deepEqual(y.cpi_raw_paths, [...new Set([...y.cpi_months.map(([m]) => m), ...y.cpi_never].map(decadeOf))].sort().map((d) => pathOf('bls_cpi', d)), `FY${y.fiscal_year}`);
    assert.equal(y.cpi_debt_raw_path, y.cpi_debt_month ? pathOf('bls_cpi', decadeOf(y.cpi_debt_month[0])) : null, `FY${y.fiscal_year}`);
  }
  assert.deepEqual([P.sources.cpi.source, P.sources.cpi.raw_path, P.sources.cpi.republished_by], ['bls_cpi', CPI_FILE, null]);
  // No check against another copy of CPI-U is made: BLS publishes it, and it is read from BLS.
  assert.deepEqual(data.validations.filter((v) => /^external\.(bls_cpi|fred)/.test(v.check_id)), []);
  // The catalog lists every BLS series, each from its saved decades: from the first month a decade gives a value for to the
  // last, every month between a point (whichever month BLS's series begins in), first, last and count as its file has them;
  // each point is the saved month, a preliminary one marked; the default chart is listed beside them.
  for (const def of SERIES.filter((d) => d.bls)) {
    const s = data.charts.catalog.series.find((x) => x.id === def.id), f = data.charts.files.find((x) => x.data.id === def.id)?.data;
    assert.ok(s && f, def.id);
    assert.deepEqual([s.first, s.last, s.count, s.publisher_short, s.code, f.period_format], [f.periods[0], f.periods.at(-1), f.periods.length, 'BLS', def.code, 'month'], def.id);
    const byPeriod = new Map([...all, DECADE].flatMap((d) => rowsFor(d).filter((r) => r.series === def.code)).map((r) => [`${r.year}-${r.period.slice(1)}`, r]));
    const valued = [...byPeriod].filter(([, r]) => r.value !== '-').map(([p]) => p).sort();
    assert.deepEqual(f.periods, [...byPeriod.keys()].sort().filter((p) => p >= valued[0] && p <= valued.at(-1)), def.id);
    f.periods.forEach((p, i) => {
      const r = byPeriod.get(p);
      assert.equal(f.texts[i], r.value === '-' ? null : r.value, `${def.id} ${p}`);
      assert.equal(f.marks[i] ?? null, r.value === '-' ? 'never_published' : r.footnotes.some((x) => x.code === 'P') ? 'preliminary' : null, `${def.id} ${p}`);
      if (f.values[i] !== null) assert.equal(f.values[i], Number(r.value) * def.unit.scale, `${def.id} ${p}`);
      assert.deepEqual(f.sources[f.refs[i]].request, { method: 'POST', url: SOURCES.bls_series.url, body: { seriesid: [def.code], startyear: p.slice(0, 4), endyear: p.slice(0, 4) } });
    });
  }
  defaultListed(data.charts.catalog);
});

test('BLS’s daily limit is no answer: asked once, and for no other decade; reported, the saved decades untouched, and no run fails for it, however many in a row', async () => {
  const limitWords = { ...blsBody(rowsFor(DECADE), BLS_IDS), message: ['Request could not be serviced, as the daily threshold for total number of requests allocated to the user has been reached.'] };
  for (const body of [BLS_LIMIT, limitWords]) {
    const root = await copyOfSaved();
    const raw = rawOf(root);
    const net = { states: 'whole', bls: { body } };
    const r = await run(root, net);
    assert.equal(net.asked.bls.length, 1);
    // Both files of the current decade are reported, each with or without a saved copy, and neither as a refusal (and a
    // saved file of a decade always asked with it, which is not asked for).
    assert.deepEqual(blsProblems(r).map((p) => [p.source, p.path, p.kept_previous]), unanswered);
    assert.ok(blsProblems(r).every((p) => !('refused_since' in p)));
    assert.match(blsProblems(r)[0].message, / failed after 1 attempt: BLS answered .*the daily threshold for total number of requests allocated to the user has been reached\./);
    assert.deepEqual(rawOf(root), raw);
    assert.ok(r.log.includes('  BLS did not answer, so it is not asked for another decade in this run'));
    const again = await run(root, { states: 'whole', bls: { body } }, later(1, NOW));
    assert.ok(blsProblems(again).length && blsProblems(again).every((p) => !('refused_since' in p)));
    const s = summaryOf(SAVED_CHECKS, again);
    assert.equal(s.failed, false);
    const cpiDecades = unanswered.filter(([src]) => src === 'bls_cpi').map(([, path]) => path.slice(-9, -5)).sort();
    const span = cpiDecades.length === 1 ? cpiDecades[0] : `${cpiDecades[0]} to ${cpiDecades.at(-1)}`;
    assert.match(s.lines.join('\n'), new RegExp(`Could not be refreshed: ${SOURCES.bls_cpi.title.replace(/[()]/g, '\\$&')}, ${span} \\(shown on the site; ${cpiDecades.length} files?\\)\\.`));
  }
  // An answer with no month of any series, for the current decade, is no answer too: asked again, and not a refusal.
  const root = await copyOfSaved();
  const net = { states: 'whole', bls: { rows: () => [] } };
  const r = await run(root, net);
  assert.deepEqual(net.asked.bls.map((b) => b.startyear), [DECADE, DECADE, DECADE, DECADE]);
  assert.deepEqual(blsProblems(r).map((p) => [p.source, p.path, p.kept_previous, 'refused_since' in p]), unanswered.map((u) => [...u, false]));
  assert.match(blsProblems(r)[0].message, / failed after 4 attempts: BLS's answer has no month of any series asked for$/);
});

test('a chart series that has lost a month, a short answer, or a value that is not a number, is refused and its saved decade kept, while CPI-U from the same answer is saved; refused twice running, the run fails', async () => {
  for (const [spoil, message] of [
    [(rows) => rows.filter((r, i) => i !== rows.findIndex((x) => x.series === 'LNS14000000')), (lost) => new RegExp(`lacks 1 entry that the saved copy, ${SERIES_FILE}, has \\(LNS14000000 ${lost.year}-${lost.period}\\)`)],
    [(rows) => rows.filter((r) => r.series === CPI || r.series === 'LNS14000000'), () => new RegExp(`^The answer has \\d+ rows and the saved copy, ${SERIES_FILE}, has \\d+\\. Fewer than half is taken for a cut-off answer`)],
    [(rows) => rows.map((r) => (r === rows.find((x) => x.series === 'CES0000000001') ? { ...r, value: '1,234' } : r)), () => /BLS gives series CES0000000001 for .* as "1,234", which is neither a number nor "-"/],
  ]) {
    const root = await copyOfSaved();
    // A first run saves the current decade's chart series, if they are not saved yet.
    await run(root, { states: 'whole', bls: made });
    const lost = (await fileOf(root, SERIES_FILE)).rows.find((x) => x.series === 'LNS14000000');
    const kept = shaOf(root, SERIES_FILE);
    // BLS answers with the newest month of CPI-U changed, and the chart series spoilt.
    const newest = rowsFor(DECADE).filter((r) => r.series === CPI && r.value !== '-').at(-1);
    const answer = (rows, d) => (d === DECADE ? spoil(rowsFor(d).map((r) => (r.series === CPI && r.year === newest.year && r.period === newest.period ? { ...r, value: '999.999' } : r))) : rowsFor(d));
    const r = await run(root, { states: 'whole', bls: { rows: answer } }, later(1, NOW));
    assert.deepEqual(blsProblems(r).map((p) => [p.source, p.path, p.kept_previous]), [['bls_series', SERIES_FILE, true]]);
    assert.match(blsProblems(r)[0].message, message(lost));
    assert.equal(shaOf(root, SERIES_FILE), kept);
    assert.deepEqual(blsChanged(r).filter(([p]) => p.includes(`/${DECADE}.json`)), [[CPI_FILE, 'revised']]);
    assert.equal((await fileOf(root, CPI_FILE)).rows.find((x) => x.year === newest.year && x.period === newest.period).value, '999.999');
    assert.deepEqual(r.cpi_changed, [{ month: `${newest.year}-${newest.period.slice(1)}`, was: newest.value, now: '999.999' }]);
    assert.equal(summaryOf(SAVED_CHECKS, r).failed, false);
    // The same answer in the next run: refused again, which fails the run, naming the source.
    const twice = summaryOf(SAVED_CHECKS, await run(root, { states: 'whole', bls: { rows: answer } }, later(2, NOW)));
    assert.equal(twice.failed, true);
    assert.match(twice.lines.at(-1), new RegExp(`an answer was refused in two runs running, so a person has to look at the source: ${SOURCES.bls_series.title} \\(${DECADE}\\)`));
  }
});

test('an earlier decade BLS has no month of is not published, said so, and asked for again in a later run; one BLS does not answer for is reported, and no further decade is asked for in that run', async () => {
  const root = await copyOfSaved();
  // Whatever is saved, the two decades before the current one are not.
  const [d1, d2] = [String(Number(DECADE) - 10), String(Number(DECADE) - 20)];
  await forget(root, d1);
  await forget(root, d2);
  const head = await alwaysIn(root);
  const raw = rawOf(root);
  const none = { rows: (rows, d) => ([d1, d2].includes(d) ? [] : rowsFor(d)) };
  const net = { states: 'whole', bls: none };
  const r = await run(root, net);
  assert.deepEqual(net.asked.bls.map((b) => b.startyear), [...head, d1, d2]);
  assert.deepEqual(r.unpublished.filter((u) => FILES.includes(u.source) && [d1, d2].includes(u.record_date)), [d1, d2].flatMap((d) => FILES.map((source) => ({ source, record_date: d }))));
  assert.deepEqual(blsProblems(r), []);
  assert.deepEqual(Object.keys(rawOf(root)).filter((p) => !(p in raw)), isSaved('bls_series', DECADE) ? [] : [`bls_series/${DECADE}.json`]);
  const text = summaryOf(SAVED_CHECKS, r).lines;
  assert.ok(text.includes(`  Not published: ${SOURCES.bls_series.title}, ${d1} to ${plus9(d1)}. BLS answered with no month of it for those years, so nothing is saved for that decade; it is asked for again in a later run.`), text.join('\n'));
  assert.equal(summaryOf(SAVED_CHECKS, r).failed, false);
  // The next run asks for them again. BLS does not answer for the first (HTTP 503, asked four times): its files are reported,
  // with no saved copy and not as a refusal, and the second is not asked for.
  const next = { states: 'whole', bls: { ...made, down: (d) => d === d1 } };
  const r2 = await run(root, next, later(1, NOW));
  assert.deepEqual(next.asked.bls.map((b) => b.startyear), [...head, d1, d1, d1, d1]);
  assert.deepEqual(blsProblems(r2).map((p) => [p.source, p.path, p.kept_previous, 'refused_since' in p]), FILES.map((src) => [src, pathOf(src, d1), false, false]));
  assert.equal(summaryOf(SAVED_CHECKS, r2).failed, false);
  // And a run that gets them saves both, newest first.
  const third = { states: 'whole', bls: made };
  const r3 = await run(root, third, later(2, NOW));
  assert.deepEqual(third.asked.bls.map((b) => b.startyear), [...head, d1, d2]);
  assert.deepEqual(blsChanged(r3).filter(([p]) => !p.endsWith(`/${DECADE}.json`)), [d1, d2].flatMap((d) => FILES.map((src) => [pathOf(src, d), 'new'])).sort());
});

test('BLS is asked for the decade of the newest month of CPI-U saved, not of today’s date: at a decade’s turn the next decade too, until BLS publishes a month of it; then the new decade, and the one before while BLS marks a month of it preliminary, until its marks are gone', async () => {
  const after = String(Number(DECADE) + 10);
  // The current decade made up whole, through its last December; BLS marks the employers' surveys' last two months preliminary.
  const months = Array.from({ length: 120 }, (_, i) => [String(Number(DECADE) + Math.floor(i / 12)), String((i % 12) + 1).padStart(2, '0')]);
  const lastTwo = months.slice(-2).map(([y, m]) => `${y}-${m}`);
  const whole = [
    ...months.map(([year, m]) => ({ series: CPI, year, period: `M${m}`, value: madeUpCpi(year, m), footnotes: [] })),
    ...BLS_SERIES.flatMap((series) => months.map(([year, m]) => ({ series, year, period: `M${m}`, value: madeUp(series, year, m), footnotes: /^(CES|JTS)/.test(series) && lastTwo.includes(`${year}-${m}`) ? [{ code: 'P', text: 'preliminary' }] : [] }))),
  ];
  const final = whole.map((r) => ({ ...r, footnotes: [] }));
  const january = [{ series: CPI, year: after, period: 'M01', value: '500.000', footnotes: [] }, { series: 'LNS14000000', year: after, period: 'M01', value: '4.0', footnotes: [] }];
  const answering = (current, next) => ({ rows: (rows, d) => (d === DECADE ? current : d === after ? next : rows) });
  const asked = (net) => net.asked.bls.map((b) => b.startyear);
  const root = await copyOfSaved();
  const at = (days) => later(days, `${after}-01-01T22:17:00.000Z`);
  const step = async (days, bls) => {
    await notDue(root, at(days));
    const net = { states: 'whole', bls };
    return { net, r: await run(root, net, at(days)) };
  };
  // (Each run also asks for the earlier decades not saved yet, if any: BLS_BACKFILL. They answer with nothing here.)
  const backfill = BLS_BACKFILL;
  // 1 January: the newest month saved is in the current decade, so that decade is asked for, not the new one of the date. BLS
  // gives the decade through its last December.
  const s0 = await step(0, answering(whole, []));
  assert.equal(asked(s0.net)[0], DECADE);
  // (The new decade is asked for in this first run too only when the newest month saved here is already the decade's last
  // December, as it is in a new decade's first weeks.)
  assert.equal(asked(s0.net).includes(after), BLS_ASKED.next === after);
  assert.deepEqual(blsProblems(s0.r), []);
  assert.equal(newestMonth((await fileOf(root, CPI_FILE)).rows), `${plus9(DECADE)}-12`);
  // A week on: the newest month saved is the decade's last December, so the new decade is asked for too. BLS has no month of it
  // yet: not published, said so, and no run fails for it.
  const s1 = await step(7, answering(whole, []));
  assert.deepEqual(asked(s1.net), [DECADE, ...(BLS_ASKED.previous ? [BLS_ASKED.previous] : []), after, ...backfill]);
  assert.deepEqual(s1.r.unpublished.filter((u) => FILES.includes(u.source) && u.record_date === after), FILES.map((source) => ({ source, record_date: after })));
  assert.deepEqual(blsProblems(s1.r), []);
  assert.equal(summaryOf(SAVED_CHECKS, s1.r).failed, false);
  // BLS publishes the new decade's January: both of its files are saved.
  const s2 = await step(45, answering(whole, january));
  assert.deepEqual(asked(s2.net), [DECADE, ...(BLS_ASKED.previous ? [BLS_ASKED.previous] : []), after, ...backfill]);
  assert.deepEqual(blsChanged(s2.r), FILES.map((src) => [pathOf(src, after), 'new']).sort());
  // Now the new decade is the current one, and the decade before is to be asked for again, because BLS marked its last months
  // preliminary. A day BLS does not answer: it is asked for the new decade only (four times), and the decade before is not
  // asked for; each saved file of both is kept, listed and reported, none as a refusal, and nothing is written.
  const raw = rawOf(root);
  const down = await step(45.5, { down: true });
  assert.deepEqual(asked(down.net), [after, after, after, after]);
  assert.deepEqual(blsProblems(down.r).map((p) => [p.source, p.record_date, p.kept_previous, 'refused_since' in p]), [after, DECADE].flatMap((d) => FILES.map((src) => [src, d, true, false])));
  assert.ok(blsProblems(down.r).filter((p) => p.record_date === DECADE).every((p) => p.message === 'not asked for, because BLS had not answered earlier in this run'));
  for (const d of [after, DECADE]) for (const src of FILES) assert.ok(entryOf(down.r.manifest, pathOf(src, d)), pathOf(src, d));
  assert.deepEqual(rawOf(root), raw);
  assert.equal(summaryOf(SAVED_CHECKS, down.r).failed, false);
  // BLS answers again: it gives the months final, without the mark, and they are saved so.
  const s3 = await step(46, answering(final, january));
  assert.deepEqual(asked(s3.net), [after, DECADE, ...backfill]);
  assert.deepEqual(blsChanged(s3.r), [[SERIES_FILE, 'revised']]);
  assert.equal(hasPreliminary((await fileOf(root, SERIES_FILE)).rows), false);
  const payrolls = (await compute(root)).charts.files.find((f) => f.data.id === 'payrolls').data;
  assert.deepEqual(Object.entries(payrolls.marks).filter(([i]) => payrolls.periods[i].startsWith(DECADE.slice(0, 3))), []);
  // No month of it is marked any more: it is kept as saved, and only the new decade is asked for.
  const s4 = await step(47, answering(final, january));
  assert.deepEqual(asked(s4.net), [after, ...backfill]);
  assert.ok(s4.r.kept.some((k) => k.path === SERIES_FILE) && s4.r.kept.some((k) => k.path === CPI_FILE));
  assert.deepEqual(blsChanged(s4.r), []);

  // The rule itself. With nothing saved, the decade of the date; a month printed "-" is not the newest month published.
  assert.deepEqual(blsDecades([], `${after}-01-06T22:17:00.000Z`), { current: after, next: null, previous: null });
  const row = (year, period, value) => ({ year, period, value, footnotes: [] });
  assert.deepEqual(blsDecades([row('2029', 'M11', '300.0'), row('2029', 'M12', '300.5')], '2030-01-06'), { current: '2020', next: '2030', previous: null });
  assert.deepEqual(blsDecades([row('2029', 'M11', '300.0'), row('2029', 'M12', '-')], '2030-01-06'), { current: '2020', next: null, previous: null });
  assert.deepEqual(blsDecades([row('2030', 'M01', '301.0')], '2030-02-20', (d) => d === '2020'), { current: '2030', next: null, previous: '2020' });
  assert.equal(blsDecades([row('1935', 'M01', '13.7')], '1936-02-20', () => true).previous, null);
  // The decades asked for besides: from the 1930s, newest first, those not saved whole.
  assert.deepEqual(blsBackfill('1960', (d) => d === '1940'), ['1950', '1930']);
  assert.deepEqual(BLS_BACKFILL, blsBackfill(DECADE, (d) => FILES.every((src) => isSaved(src, d))).filter((d) => !BLS_ALWAYS.includes(d)).slice(0, BLS_PER_RUN));
});

// --- BEA: three chart series from the file GDP is already read from ---

const GDP_FILE = NEWEST_RELEASE.path;
const gdpRows = () => saved(`bea_nipa/${NEWEST_RELEASE.record_date}.json`).rows;
// The canned file's release, and the next day's (a new file).
const RELEASE_DAY = releaseDay(BEA_DATE);
const SERIES_FILE_OF = (day) => `data/raw/bea_series/${day}.json`;
const BEA_FILE = SERIES_FILE_OF(RELEASE_DAY);
const NEXT = new Date(Date.parse(BEA_DATE) + 86_400_000).toUTCString();
const NEXT_FILE = SERIES_FILE_OF(releaseDay(NEXT));
const beaProblems = (r) => r.problems.filter((p) => ['bea_nipa', 'bea_series'].includes(p.source));
const beaChanged = (r) => r.changed.filter((c) => ['bea_nipa', 'bea_series'].includes(c.source)).map((c) => [c.path, c.kind]);
// The series as saved: series by series in BEA_SERIES's order, each oldest quarter first.
const inOrder = (rows) => [...rows].sort((a, b) => BEA_SERIES.indexOf(a.series) - BEA_SERIES.indexOf(b.series) || (a.period < b.period ? -1 : 1));
const ALL = { series: () => BEA_SERIES_ROWS };
// GDP revised: the newest third quarter up by a hundredth, as a new release would.
const revisedGdp = (rows) => {
  const last = rows.filter((r) => /Q3$/.test(r.period)).at(-1);
  return rows.map((r) => (r === last ? { ...r, value: Math.round(Number(r.value.replace(/,/g, '')) * 1.01).toLocaleString('en-US') } : r));
};
/** Take every saved release of the chart series out of a temporary project, as if none had ever been saved. */
async function forgetSeries(root) {
  const m = await manifestOf(root);
  for (const f of m.files.filter((x) => x.source === 'bea_series')) await rm(join(root, f.path), { force: true });
  await editManifest(root, (x) => { x.files = x.files.filter((f) => f.source !== 'bea_series'); });
}
/** A temporary project with the chart series saved: as saved here, or saved by a first run from the canned file. Returns its newest entry. */
async function withSeries(root) {
  if (!(await manifestOf(root)).files.some((f) => f.source === 'bea_series')) await run(root, { states: 'whole', bea: ALL });
  return (await manifestOf(root)).files.filter((f) => f.source === 'bea_series').sort((a, b) => (a.record_date < b.record_date ? -1 : 1)).at(-1);
}

test('BEA’s file is read once for GDP and the chart series: GDP’s rows as before, the series sorted by code and quarter, a missing series named; a line that is not a quarter and a value, a quarter given twice, or another reference year is refused', () => {
  const text = nipaText([...gdpRows(), ...[...BEA_SERIES_ROWS].reverse()]);
  // GDP alone, as bea_nipa has always kept it; the three series apart, whatever order the file lists them in.
  assert.deepEqual(parseNipa(text), gdpRows());
  const series = parseNipa(text, BEA_SERIES);
  const { rows, missing } = beaSeriesOf({ series, bad: [], rows: gdpRows() });
  assert.deepEqual([rows, missing], [inOrder(BEA_SERIES_ROWS), []]);
  assert.deepEqual([...new Set(rows.map((r) => r.series))], ['A191RX', 'A191RL', 'A191RD']);
  // BEA quotes every value; one without quotes is read the same. A change below zero is read as printed.
  assert.deepEqual(parseNipa('%SeriesCode,Period,Value\nA191RL,2020Q2,"-28.0"\nA191RL,2020Q3,35.2\n', BEA_SERIES), [{ series: 'A191RL', period: '2020Q2', value: '-28.0' }, { series: 'A191RL', period: '2020Q3', value: '35.2' }]);
  assert.deepEqual(beaSeriesOf({ series: series.filter((r) => r.series !== 'A191RD'), rows: gdpRows() }).missing, ['A191RD']);
  // Refused, with the reason.
  assert.throws(() => parseNipa('%SeriesCode,Period,Value\nA191RX,2026M01,"1"\n', BEA_SERIES), /BEA's file has a line for A191RX that is not a quarter and a value: A191RX,2026M01/);
  assert.throws(() => beaSeriesOf({ series, bad: ['BEA\'s file has a line for A191RL that is not a quarter and a value: A191RL,2026Q3,(NA)', 'x'] }), /^Error: BEA's file has a line for A191RL that is not a quarter and a value: A191RL,2026Q3,\(NA\) \(and 1 more line\(s\) like it\)$/);
  assert.throws(() => beaSeriesOf({ series: [...series, { ...series[5] }], rows: gdpRows() }), new RegExp(`BEA's file gives 1 quarter\\(s\\) of its chart series twice \\(${series[5].series} ${series[5].period}\\)`));
  // A file whose reference year is not the one OpenGov names: the price index does not average 100 over its quarters, or
  // real GDP does not average GDP. (BEA moving the year moves them by the inflation in between: 5 points is much less.)
  const index = (by) => series.map((r) => (r.series === 'A191RD' ? { ...r, value: (Number(r.value) * by).toFixed(3) } : r));
  assert.throws(() => beaSeriesOf({ series: index(0.95), rows: gdpRows() }), new RegExp(`BEA's GDP implicit price deflator \\(A191RD\\) averages \\d+\\.\\d{3} over the quarters of ${BEA_REFERENCE_YEAR}, not 100: BEA has moved the year`));
  const real = series.map((r) => (r.series === 'A191RX' ? { ...r, value: Math.round(Number(r.value.replace(/,/g, '')) * 0.95).toLocaleString('en-US') } : r));
  assert.throws(() => beaSeriesOf({ series: real, rows: gdpRows() }), new RegExp(`BEA's real GDP \\(A191RX\\) averages 95\\.\\d\\d% of current-dollar GDP over the quarters of ${BEA_REFERENCE_YEAR}, not 100%`));
  // Within rounding is no move. (The canned series hold both, whether saved or made up.)
  assert.doesNotThrow(() => beaSeriesOf({ series: index(1.004), rows: gdpRows() }));
  assert.doesNotThrow(() => beaSeriesOf({ series: madeUpSeries(), rows: gdpRows() }));
});

test('BEA: with no chart series saved, the run asks BEA once, without a date: one pass saves GDP’s release byte for byte as it was and the three series in a file of their own; the next run asks once, and BEA’s 304 keeps both; GDP and every converted amount are as before, and the export gains the three series', async () => {
  const root = await copyOfSaved();
  await forgetSeries(root);
  const before = await exportOf(root);
  const raw = rawOf(root);
  const net = { states: 'whole', bea: ALL };
  const r = await run(root, net);
  // One request, in full.
  assert.deepEqual([net.asked.bea, net.asked.hosts['apps.bea.gov'] - net.asked.beaMonthly.length], [[{ since: null }], 1]);
  // GDP: the same release, byte for byte, checked now; the chart series: a new file, of the release BEA's file is.
  assert.deepEqual(beaChanged(r), [[BEA_FILE, 'new']]);
  assert.deepEqual(beaProblems(r), []);
  assert.equal(shaOf(root, GDP_FILE), NEWEST_RELEASE.sha256);
  assert.deepEqual([entryOf(r.manifest, GDP_FILE).sha256, entryOf(r.manifest, GDP_FILE).checked_at, entryOf(r.manifest, GDP_FILE).http_last_modified], [NEWEST_RELEASE.sha256, NOW, BEA_DATE]);
  const file = await fileOf(root, BEA_FILE);
  assert.deepEqual(file.rows, inOrder(BEA_SERIES_ROWS));
  assert.deepEqual([...new Set(file.rows.map((x) => x.series))], BEA_SERIES);
  assert.deepEqual([file.source, file.record_date, file.url, file.request.url, file.request.last_modified], ['bea_series', RELEASE_DAY, BEA_URL, BEA_URL, BEA_DATE]);
  assert.deepEqual([entryOf(r.manifest, BEA_FILE).rows, entryOf(r.manifest, BEA_FILE).http_last_modified], [BEA_SERIES_ROWS.length, BEA_DATE]);
  // Nothing else was written.
  assert.deepEqual(Object.fromEntries(Object.entries(rawOf(root)).filter(([p]) => !p.startsWith('bea_series/'))), raw);

  // The next run: once, with the date of the file both are from; BEA answers 304, and both are kept as they are.
  const saved1 = rawOf(root);
  const next = { states: 'whole', bea: ALL };
  const r2 = await run(root, next, later(1, NOW));
  assert.deepEqual([next.asked.bea, next.asked.hosts['apps.bea.gov'] - next.asked.beaMonthly.length], [[{ since: BEA_DATE }], 1]);
  assert.deepEqual([beaChanged(r2), beaProblems(r2)], [[], []]);
  assert.deepEqual(rawOf(root), saved1);
  for (const path of [GDP_FILE, BEA_FILE]) assert.equal(entryOf(r2.manifest, path).checked_at, later(1, NOW), path);

  // GDP and every amount converted with it are as before: no export file changes but the index and the Charts tab's. The
  // export has the three series, each quarter as BEA's file has it.
  const after = await exportOf(root);
  const moved = Object.keys(before.files).filter((p) => after.files[p] !== before.files[p]);
  assert.ok(moved.every((p) => p === 'index.json' || p.startsWith('charts/')), moved.join(', '));
  assert.equal(after.files['perspective.json'], before.files['perspective.json']);
  assert.equal(after.files['charts/series/gdp.quarterly.json'], before.files['charts/series/gdp.quarterly.json']);
  for (const def of SERIES.filter((d) => d.bea)) {
    assert.ok(!before.data.charts.catalog.series.some((x) => x.id === def.id), def.id);
    const f = after.data.charts.files.find((x) => x.data.id === def.id).data;
    const mine = file.rows.filter((x) => x.series === def.code);
    assert.deepEqual([f.periods, f.texts], [mine.map((x) => x.period.replace('Q', '-Q')), mine.map((x) => x.value)], def.id);
    assert.deepEqual([...new Set(f.refs.map((i) => f.sources[i].raw_path))], [BEA_FILE], def.id);
  }
});

test('BEA: a release that lacks a series kept here is refused and the saved series stay, while GDP from the same file is saved; the next run asks from the series’ own date, gets the file in full, refuses it again, and fails', async () => {
  const root = await copyOfSaved();
  const kept = await withSeries(root);
  const sha = shaOf(root, kept.path);
  const bea = { lastModified: NEXT, rows: revisedGdp, series: () => BEA_SERIES_ROWS.filter((x) => x.series !== 'A191RD') };
  const r = await run(root, { states: 'whole', bea }, later(1, NOW));
  assert.deepEqual(beaProblems(r).map((p) => [p.source, p.path, p.kept_previous]), [['bea_series', kept.path, true]]);
  assert.match(beaProblems(r)[0].message, new RegExp(`^BEA's file of ${releaseDay(NEXT)} has no line of A191RD, which the newest saved release, ${kept.path}, has\\. A release that lacks a series kept here is taken for a cut-off or changed file, so it is not saved as a new file\\. Keep the saved copy`));
  assert.doesNotMatch(beaProblems(r)[0].message, /delete/i);
  assert.equal(shaOf(root, kept.path), sha);
  assert.deepEqual(beaChanged(r), [[`data/raw/bea_nipa/${releaseDay(NEXT)}.json`, 'new']]);
  assert.equal(entryOf(r.manifest, kept.path).http_last_modified, kept.http_last_modified);
  assert.equal(summaryOf(SAVED_CHECKS, r).failed, false);
  // GDP's release is up to date and the series' is not, so the next run asks from the series' date, in full.
  const again = { states: 'whole', bea };
  const r2 = await run(root, again, later(2, NOW));
  assert.deepEqual(again.asked.bea, [{ since: kept.http_last_modified }]);
  const s = summaryOf(SAVED_CHECKS, r2);
  assert.equal(s.failed, true);
  assert.match(s.lines.at(-1), new RegExp(`an answer was refused in two runs running, so a person has to look at the source: ${SOURCES.bea_series.title} \\(${kept.record_date}\\)`));
});

test('BEA: a new release whose chart series have lost a quarter, or have a line that is not a quarter and a value, is refused for them only: GDP from the same file is taken, and the saved series stay', async () => {
  for (const [bea, message] of [
    [{ lastModified: NEXT, series: () => BEA_SERIES_ROWS.filter((x, i) => i !== BEA_SERIES_ROWS.findIndex((y) => y.series === 'A191RX')) }, (first) => new RegExp(`^The answer has \\d+ rows and lacks 1 entry that the newest saved copy, data/raw/bea_series/[\\d-]+\\.json, has \\(A191RX ${first}\\)\\. An answer that has lost an entry is taken for a cut-off answer, so it is not saved as a new file\\.`)],
    [{ lastModified: NEXT, rows: revisedGdp, ...ALL, text: (t) => t.replace(/\r\nA191RL,([\d]{4}Q[1-4]),[^\r]*/, '\r\nA191RL,$1,(NA)') }, () => /^BEA's file has a line for A191RL that is not a quarter and a value: A191RL,\d{4}Q[1-4],\(NA\)$/],
  ]) {
    const root = await copyOfSaved();
    const kept = await withSeries(root);
    const first = (await fileOf(root, kept.path)).rows.find((x) => x.series === 'A191RX').period;
    const raw = rawOf(root);
    const r = await run(root, { states: 'whole', bea }, later(1, NOW));
    assert.deepEqual(beaProblems(r).map((p) => [p.source, p.path, p.kept_previous]), [['bea_series', kept.path, true]]);
    assert.match(beaProblems(r)[0].message, message(first));
    // GDP: as saved, or a new release when the file revises it.
    assert.deepEqual(beaChanged(r), bea.rows ? [[`data/raw/bea_nipa/${releaseDay(NEXT)}.json`, 'new']] : []);
    assert.deepEqual(Object.fromEntries(Object.entries(rawOf(root)).filter(([p]) => !p.startsWith('bea_nipa/'))), Object.fromEntries(Object.entries(raw).filter(([p]) => !p.startsWith('bea_nipa/'))));
  }
});

test('BEA: a series its file has never had is left out, nothing of it saved, and the run says so; the Charts tab does not list it, until a later release has it; a saved release that is damaged is asked for again in full', async () => {
  const root = await copyOfSaved();
  await forgetSeries(root);
  const r = await run(root, { states: 'whole', bea: { series: () => BEA_SERIES_ROWS.filter((x) => x.series !== 'A191RD') } });
  assert.deepEqual(beaChanged(r), [[BEA_FILE, 'new']]);
  assert.deepEqual(beaProblems(r), []);
  assert.deepEqual([...new Set((await fileOf(root, BEA_FILE)).rows.map((x) => x.series))], ['A191RX', 'A191RL']);
  assert.deepEqual(r.unpublished.filter((u) => u.source === 'bea_series'), [{ source: 'bea_series', record_date: RELEASE_DAY, series: ['A191RD'] }]);
  const s = summaryOf(SAVED_CHECKS, r);
  assert.ok(s.lines.includes(`  Not in BEA's file: A191RD, of ${SOURCES.bea_series.title}. BEA's file of ${RELEASE_DAY} has no line of it, so nothing of it is saved and the Charts tab leaves its line out; it is looked for again whenever BEA's file is read in full.`), s.lines.join('\n'));
  assert.equal(s.failed, false);
  const data = await compute(root);
  const listedIds = data.charts.catalog.series.map((x) => x.id);
  assert.deepEqual(['gdp_real', 'gdp_growth', 'gdp_deflator'].map((id) => listedIds.includes(id)), [true, true, false]);
  assert.doesNotMatch(data.charts.catalog.categories.find((c) => c.key === 'prices').info, /GDP implicit price deflator/);

  // BEA's next file has it: a new release of the series, the one before kept; the Charts tab lists it from the new one.
  const r2 = await run(root, { states: 'whole', bea: { lastModified: NEXT, ...ALL } }, later(1, NOW));
  assert.deepEqual([beaChanged(r2), beaProblems(r2)], [[[NEXT_FILE, 'new']], []]);
  assert.ok(r2.kept.some((k) => k.path === BEA_FILE));
  const data2 = await compute(root);
  const deflator = data2.charts.files.find((x) => x.data.id === 'gdp_deflator').data;
  assert.deepEqual([...new Set(deflator.sources.map((x) => x.raw_path))], [NEXT_FILE]);
  assert.match(data2.charts.catalog.categories.find((c) => c.key === 'prices').info, /GDP implicit price deflator/);

  // The newest saved release damaged: asked for again without a date, and put back as it was.
  const sha = shaOf(root, NEXT_FILE);
  await writeFile(join(root, NEXT_FILE), '{}\n');
  const net = { states: 'whole', bea: { lastModified: NEXT, ...ALL } };
  const r3 = await run(root, net, later(2, NOW));
  assert.deepEqual(net.asked.bea, [{ since: null }]);
  assert.equal(shaOf(root, NEXT_FILE), sha);
  assert.ok(r3.log.some((l) => l.startsWith('  restored') && l.includes(NEXT_FILE)), r3.log.join('\n'));
});

// --- Treasury's yield curves: one CSV per curve and calendar year, read by the names of their columns ---

const CURVES = ['ust_yields', 'ust_real_yields'];
// (On a run in January, the year before is asked for too. The runs here start from DAYTIME, so that all of them but the one made in
// a January on purpose fall in one year and one month.)
const YEAR = DAYTIME.slice(0, 4);
const JANUARY = DAYTIME.slice(5, 7) === '01';
const yieldPath = (src, year) => `data/raw/${src}/${year}.json`;
const yieldProblems = (r) => r.problems.filter((p) => CURVES.includes(p.source));
const yieldChanged = (r) => r.changed.filter((c) => CURVES.includes(c.source)).map((c) => [c.path, c.kind]);
/** Every year of a curve from the current one back to its first, newest first: the order a first run asks for them in. */
const yearsOf = (src) => Array.from({ length: Number(YEAR) - SOURCES[src].first_year + 1 }, (_, i) => String(Number(YEAR) - i));
/** The years of a curve an ordinary run asks for once every year is saved: the current one, and in January the one before. */
const dueOf = (src) => [YEAR, ...(JANUARY ? [String(Number(YEAR) - 1)] : [])];
/** The rows a year of made-up days is saved as: its kept maturities, oldest day first, each as published. */
const keptRows = (src, year, through) => madeUpYields(src, year, through).filter((r) => SOURCES[src].tenors.includes(r.tenor));
// Made-up days, whatever is saved here; the current year's through the end of June, whatever the day of the run.
const THROUGH = `${YEAR}-06-30`;
const MADE = { made: true, through: THROUGH };
/** Take every year of both curves out of a temporary project, as if none had ever been saved. */
async function forgetYields(root) {
  for (const f of (await manifestOf(root)).files.filter((x) => CURVES.includes(x.source))) await rm(join(root, f.path), { force: true });
  await editManifest(root, (m) => { m.files = m.files.filter((f) => !CURVES.includes(f.source)); });
}
/** A temporary project with every year of both curves saved by a first run from made-up files, and no other change. */
async function withYields() {
  const root = await copyOfSaved();
  await forgetYields(root);
  await run(root, { states: 'whole', yields: MADE }, DAYTIME);
  return root;
}

test('Treasury’s yield files are read by the names of their columns, whatever columns a year has: each day as published, oldest first, a value printed blank kept blank; refused: no Date column, no column of a maturity kept, a line of another width, a date not of its year, a day twice, a value neither a number nor blank', () => {
  // Every layout of columns Treasury's own files have had, from the curve's first year to now: the kept maturities move.
  const layouts = new Map();
  for (const src of CURVES) {
    for (const year of yearsOf(src)) {
      const columns = yieldColumns(src, Number(year));
      if (layouts.has(columns.join())) continue;
      layouts.set(columns.join(), SOURCES[src].tenors.map((t) => columns.indexOf(t)));
      const csv = yieldsCsv(columns, madeUpYields(src, year, `${year}-12-31`));
      assert.deepEqual(parseYields(csv, year, SOURCES[src].tenors), { rows: keptRows(src, year, `${year}-12-31`), columns }, `${src} ${year}`);
      // As Treasury writes it, newest first with no line break at the end; oldest first, with other line breaks and a byte-order mark, the same.
      const [head, ...days] = csv.split('\n');
      assert.deepEqual(parseYields(`﻿${[head, ...days.reverse()].join('\r\n')}\r\n`, year, SOURCES[src].tenors).rows, keptRows(src, year, `${year}-12-31`));
    }
  }
  assert.ok(new Set([...layouts.values()].map(String)).size >= 4, 'the kept columns stand in different places in different years');
  // A day printed with no value for a maturity is kept, blank: Treasury printed none for any on 11 October 2010.
  const columbus = parseYields(yieldsCsv(yieldColumns('ust_yields', 2010), madeUpYields('ust_yields', '2010', '2010-10-12')), '2010', SOURCES.ust_yields.tenors).rows.filter((r) => r.date === '2010-10-11');
  assert.deepEqual(columbus, SOURCES.ust_yields.tenors.map((tenor) => ({ date: '2010-10-11', tenor, text: '' })));
  // A real yield below zero is a number; a value in a column not kept is not read.
  const real = madeUpYields('ust_real_yields', '2012', '2012-01-04').map((r) => (r.tenor === '10 YR' ? { ...r, text: '-0.52' } : r.tenor === '30 YR' ? { ...r, text: 'N/A' } : r));
  assert.deepEqual(parseYields(yieldsCsv(yieldColumns('ust_real_yields', 2012), real), '2012', ['10 YR']).rows.map((r) => r.text), real.filter((r) => r.tenor === '10 YR').map(() => '-0.52'));
  // A field in quotes may hold a comma or a quote; an empty file, or a header alone, has no rows.
  assert.deepEqual(csvFields('Date,"3 Mo","a ""b"", c",,4.31'), ['Date', '3 Mo', 'a "b", c', '', '4.31']);
  const rows = madeUpYields('ust_yields', '2026', '2026-01-09'), csv = yieldsCsv(yieldColumns('ust_yields', 2026), rows), [head, ...days] = csv.split('\n');
  assert.deepEqual([parseYields('', '2026', SOURCES.ust_yields.tenors).rows, parseYields(head, '2026', SOURCES.ust_yields.tenors).rows], [[], []]);
  const spoil = (date, tenor, text) => yieldsCsv(yieldColumns('ust_yields', 2026), rows.map((r) => (r.date === date && r.tenor === tenor ? { ...r, text } : r)));
  for (const [bad, message] of [
    [csv.replace(/^Date,/, 'Day,'), /Treasury's file for 2026 has no column headed Date\. Its first line is "Day,/],
    [csv.replace('"10 Yr"', '"10 Year"'), /Treasury's file for 2026 has no column headed "10 Yr", which OpenGov keeps\. Its header is "Date,/],
    [[head, days[0].replace(/,[^,]*$/, ''), ...days.slice(1)].join('\n'), /Treasury's file for 2026 has 1 line\(s\) with more or fewer fields than its header's 15 \(line 2 \(14 fields\)\), so their values cannot be told apart$/],
    [[head, days[0].replace(/^\d\d\/\d\d\/2026/, '12/31/2025'), ...days.slice(1)].join('\n'), /Treasury's file for 2026 has 1 date\(s\) that are not a day of 2026 \("12\/31\/2025"\)$/],
    [[head, days[0].replace(/^\d\d\/\d\d/, '02/30'), ...days.slice(1)].join('\n'), /Treasury's file for 2026 has 1 date\(s\) that are not a day of 2026 \("02\/30\/2026"\)$/],
    [[head, days[0], ...days].join('\n'), /Treasury's file for 2026 gives 1 day\(s\) twice \(2026-01-09\)$/],
    [spoil('2026-01-05', '10 Yr', 'N/A'), /Treasury's file for 2026 gives 10 Yr on 2026-01-05 as "N\/A", which is neither a number nor blank$/],
    [spoil('2026-01-06', '3 Mo', ' 4.31'), /Treasury's file for 2026 gives 3 Mo on 2026-01-06 as " 4\.31", which is neither a number nor blank$/],
  ]) assert.throws(() => parseYields(bad, '2026', SOURCES.ust_yields.tenors), message);
  // A value not kept may be anything.
  assert.doesNotThrow(() => parseYields(spoil('2026-01-05', '30 Yr', 'N/A'), '2026', SOURCES.ust_yields.tenors));
  // Which years a run asks for: the current year, the year before too in January, and each earlier year not saved, newest first.
  assert.deepEqual(yieldYears('ust_real_yields', '2031-03-02T22:00:00Z', (y) => y !== '2004'), ['2031', '2004']);
  assert.deepEqual(yieldYears('ust_real_yields', '2031-01-02T22:00:00Z', () => true), ['2031', '2030']);
  assert.deepEqual(yieldYears('ust_real_yields', '2031-02-01T00:00:00Z', () => true), ['2031']);
  assert.deepEqual(yieldYears('ust_real_yields', '2006-01-03T22:00:00Z', () => false), ['2006', '2005', '2004', '2003']);
  assert.equal(yieldsUrl('ust_real_yields', '2003'), 'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/2003/all?type=daily_treasury_real_yield_curve&field_tdr_date_value=2003&page&_format=csv');
});

test('Treasury’s yield curves: a first run asks for every year once, from 1990 and from 2003, one at a time, the current year first; the next asks for the current year of each and keeps the rest; a damaged year is asked for again; in January the year before is asked for too, and a year with no day yet is not published; the export has the four yields in decade parts and the two spreads, each input the day’s text as published', async () => {
  const root = await copyOfSaved();
  await forgetYields(root);
  const raw = rawOf(root);
  const net = { states: 'whole', yields: MADE };
  const r = await run(root, net, DAYTIME);
  assert.deepEqual(net.asked.yields, CURVES.flatMap((src) => yearsOf(src).map((year) => ({ src, year }))));
  assert.deepEqual([yieldChanged(r), yieldProblems(r), r.unpublished.filter((u) => CURVES.includes(u.source))], [CURVES.flatMap((src) => yearsOf(src).map((year) => [yieldPath(src, year), 'new'])), [], []]);
  // Each year's file: its kept maturities, as published; the request, with the checksum, size and header of the answer.
  for (const src of CURVES) {
    for (const year of [yearsOf(src).at(-1), '2008', '2010', YEAR]) {
      const f = await fileOf(root, yieldPath(src, year)), through = year === YEAR ? THROUGH : `${year}-12-31`;
      const csv = yieldsCsv(yieldColumns(src, Number(year)), madeUpYields(src, year, through));
      assert.deepEqual([f.source, f.record_date, f.url, f.rows], [src, year, yieldsUrl(src, year), keptRows(src, year, through)], `${src} ${year}`);
      assert.deepEqual(f.request, { url: yieldsUrl(src, year), csv_sha256: createHash('sha256').update(csv).digest('hex'), csv_bytes: Buffer.byteLength(csv), columns: yieldColumns(src, Number(year)) });
    }
  }
  assert.ok((await fileOf(root, yieldPath('ust_yields', '2008'))).rows.some((x) => x.date === '2008-12-24' && x.tenor === '3 Mo' && x.text === ''));
  assert.deepEqual(Object.fromEntries(Object.entries(rawOf(root)).filter(([p]) => !p.startsWith('ust_'))), raw);

  // The next run: the current year of each curve (and in January the year before), answered as saved; nothing changes.
  const saved1 = rawOf(root);
  // (Treasury's file of the current year has changed since, but only in a column not kept: the saved file stays as it is, with
  // the checksum of the answer its rows were taken from.)
  const notKept = { rows: (src, year, rows) => (year === YEAR ? rows.map((x) => (SOURCES[src].tenors.includes(x.tenor) ? x : { ...x, text: '9.99' })) : rows) };
  const next = { states: 'whole', yields: { ...MADE, ...notKept } };
  const r2 = await run(root, next, later(1 / 96, DAYTIME));
  assert.deepEqual(next.asked.yields, CURVES.flatMap((src) => dueOf(src).map((year) => ({ src, year }))));
  assert.deepEqual([yieldChanged(r2), yieldProblems(r2), rawOf(root)], [[], [], saved1]);
  for (const src of CURVES) assert.deepEqual([entryOf(r2.manifest, yieldPath(src, YEAR)).checked_at, entryOf(r2.manifest, yieldPath(src, YEAR)).downloaded_at], [later(1 / 96, DAYTIME), DAYTIME]);
  assert.deepEqual(r2.kept.filter((k) => CURVES.includes(k.source)).map((k) => k.path).sort(), CURVES.flatMap((src) => yearsOf(src).filter((y) => !dueOf(src).includes(y)).map((y) => yieldPath(src, y))).sort());
  const lines = summaryOf(SAVED_CHECKS, r2).lines;
  for (const src of CURVES) assert.ok(lines.includes(`  Kept as saved: ${yearsOf(src).length - dueOf(src).length} files of ${SOURCES[src].title} (earlier years; they are not asked for again).`), lines.join('\n'));
  // An earlier year damaged on disk: asked for again, and put back as it was.
  await writeFile(join(root, yieldPath('ust_yields', '1995')), '{}\n');
  const mended = { states: 'whole', yields: MADE };
  const r3 = await run(root, mended, later(2 / 96, DAYTIME));
  assert.deepEqual(mended.asked.yields.filter((a) => a.src === 'ust_yields').map((a) => a.year), [...dueOf('ust_yields'), '1995']);
  assert.ok(r3.log.some((l) => l.startsWith('  restored') && l.includes(yieldPath('ust_yields', '1995'))), r3.log.join('\n'));
  assert.deepEqual(rawOf(root), saved1);

  // A January: the new year has no day yet (HTTP 404): not published, and said, and no problem. The year before is asked for
  // too, and gets its last days. (The USAspending detail is not due that day, so the run asks only what it would.)
  const january = `${Number(YEAR) + 1}-01-05T22:00:00.000Z`;
  await editManifest(root, (m) => { for (const f of m.files) if (WEEKLY.some((w) => w.path === f.path)) f.checked_at = later(-1 / 1440, january); });
  // (The real curve's new year answered with its header alone, the nominal curve's HTTP 404: either way, no day yet.)
  const jan = { states: 'whole', yields: { made: true, through: `${YEAR}-12-31`, header: (src, year) => src === 'ust_real_yields' && year === String(Number(YEAR) + 1) } };
  const r4 = await run(root, jan, january);
  assert.deepEqual(jan.asked.yields, CURVES.flatMap((src) => [String(Number(YEAR) + 1), YEAR].map((year) => ({ src, year }))));
  assert.deepEqual(r4.unpublished.filter((u) => CURVES.includes(u.source)), CURVES.map((source) => ({ source, record_date: String(Number(YEAR) + 1) })));
  assert.deepEqual([yieldChanged(r4), yieldProblems(r4)], [CURVES.map((src) => [yieldPath(src, YEAR), 'revised']), []]);
  assert.deepEqual((await fileOf(root, yieldPath('ust_yields', YEAR))).rows, keptRows('ust_yields', YEAR, `${YEAR}-12-31`));
  const s4 = summaryOf(SAVED_CHECKS, r4);
  assert.ok(s4.lines.includes(`  Not published yet: ${SOURCES.ust_yields.title}, ${Number(YEAR) + 1}. Treasury has no day of it for that year, so nothing is saved for the year; it is asked for again in the next run.`), s4.lines.join('\n'));
  assert.equal(s4.failed, false);

  // The export: each yield in one file per decade, every saved day of it in order, as published, a day printed blank a gap;
  // each spread on every day both its yields are published, and no other, each input that day's text, its value their difference.
  const data = await compute(root);
  const files = new Map(data.charts.files.map((f) => [f.path, f.data]));
  const saved = {};
  for (const src of CURVES) for (const year of yearsOf(src)) saved[`${src}/${year}`] = (await fileOf(root, yieldPath(src, year))).rows;
  const textOf = (def, date) => saved[`${def.ust}/${date.slice(0, 4)}`]?.find((x) => x.date === date && x.tenor === def.code)?.text;
  const pointsOf = (s) => s.parts.flatMap((p) => { const f = files.get(p.file); return f.periods.map((period, i) => ({ period, value: f.values[i], text: f.texts[i], mark: f.marks[i] ?? null, src: f.sources[f.refs[i]], inputs: f.inputs[i] ?? null, part: p.file })); });
  const defOf = (id) => SERIES.find((d) => d.id === id);
  for (const def of SERIES.filter((d) => d.ust)) {
    const s = data.charts.catalog.series.find((x) => x.id === def.id), points = pointsOf(s);
    assert.deepEqual(s.parts.map((p) => p.file), [...new Set(yearsOf(def.ust).reverse().map((y) => `${y.slice(0, 3)}0`))].map((d) => `charts/series/${def.id}/${d}.json`));
    const days = [...yearsOf(def.ust)].reverse().flatMap((y) => saved[`${def.ust}/${y}`].filter((x) => x.tenor === def.code));
    assert.deepEqual(points.map((p) => [p.period, p.text, p.value, p.mark, p.src.raw_path, p.part.slice(-9, -6)]), days.map((x) => [x.date, x.text || null, x.text ? Number(x.text) : null, x.text ? null : 'never_published', yieldPath(def.ust, x.date.slice(0, 4)), x.date.slice(0, 3)]), def.id);
  }
  for (const def of SERIES.filter((d) => d.spread)) {
    const s = data.charts.catalog.series.find((x) => x.id === def.id), points = pointsOf(s), [a, b] = def.calc.from.map(defOf);
    const both = [...yearsOf(a.ust)].reverse().flatMap((y) => saved[`${a.ust}/${y}`].filter((x) => x.tenor === a.code && x.text !== '' && textOf(b, x.date))).map((x) => x.date);
    assert.deepEqual(points.map((p) => p.period), both, def.id);
    for (const p of points) {
      assert.deepEqual(p.inputs, [[a.id, p.period, textOf(a, p.period)], [b.id, p.period, textOf(b, p.period)]], `${def.id} ${p.period}`);
      assert.equal(p.value, Number((Number(textOf(a, p.period)) - Number(textOf(b, p.period))).toFixed(2)), `${def.id} ${p.period}`);
    }
  }
  defaultListed(data.charts.catalog);
});

test('Treasury’s yield curves: an answer that has lost a day, lacks the column of a maturity kept, or gives a value that is not a number is refused and the saved year kept, the other curve taken; refused again in the next run, the run fails', async () => {
  const root = await withYields();
  const path = yieldPath('ust_yields', YEAR), sha = shaOf(root, path);
  const first = (await fileOf(root, path)).rows[0].date;
  const mine = (src, year) => src === 'ust_yields' && year === YEAR;
  for (const [k, [yields, message]] of [
    [{ rows: (src, year, rows) => (mine(src, year) ? rows.filter((x) => x.date !== first) : rows) }, new RegExp(`lacks 3 entries that the saved copy, ${path}, has \\(${first} 3 Mo, ${first} 2 Yr, ${first} 10 Yr\\)\\. An answer that has lost an entry`)],
    [{ text: (src, year, csv) => (mine(src, year) ? csv.replace('"2 Yr"', '"2 Year"') : csv) }, new RegExp(`^Treasury's file for ${YEAR} has no column headed "2 Yr", which OpenGov keeps`)],
    [{ rows: (src, year, rows) => (mine(src, year) ? rows.map((x) => (x.date === first && x.tenor === '10 Yr' ? { ...x, text: 'N/A' } : x)) : rows) }, new RegExp(`gives 10 Yr on ${first} as "N/A", which is neither a number nor blank$`)],
  ].entries()) {
    const net = { states: 'whole', yields: { ...MADE, ...yields } };
    const r = await run(root, net, later((k + 1) / 96, DAYTIME));
    assert.deepEqual(yieldProblems(r).map((p) => [p.source, p.path, p.kept_previous, 'refused_since' in p]), [['ust_yields', path, true, true]]);
    assert.match(yieldProblems(r)[0].message, message);
    assert.equal(shaOf(root, path), sha);
    assert.ok(net.asked.yields.some((a) => a.src === 'ust_real_yields' && a.year === YEAR));
    // The first refusal does not fail the run; one in the run after it does, naming the source and the year.
    const s = summaryOf(SAVED_CHECKS, r);
    assert.equal(s.failed, k > 0);
    if (k) assert.match(s.lines.at(-1), new RegExp(`an answer was refused in two runs running, so a person has to look at the source: ${SOURCES.ust_yields.title} \\(${YEAR}\\)`));
  }
});

test('Treasury’s yield curves: Treasury not answering, or answering with a page in place of the file, is no answer: asked four times, then no further year in that run; each year due reported, kept, not as a refusal, however many runs running; a 404 for a year saved here is no answer either, and the other curve is still asked for', async () => {
  const root = await withYields();
  const raw = rawOf(root);
  const due = CURVES.flatMap((src) => dueOf(src).map((year) => [src, year]));
  for (const [k, yields] of [{ down: true }, { html: true }, { down: true }].entries()) {
    const net = { states: 'whole', yields: { ...MADE, ...yields } };
    const r = await run(root, net, later((k + 1) / 96, DAYTIME));
    assert.deepEqual(net.asked.yields, Array(4).fill({ src: 'ust_yields', year: YEAR }));
    assert.deepEqual(yieldProblems(r).map((p) => [p.source, p.record_date, p.kept_previous, 'refused_since' in p]), due.map(([src, year]) => [src, year, true, false]));
    assert.match(yieldProblems(r)[0].message, k === 1 ? /failed after 4 attempts: Treasury answered with text\/html; charset=utf-8, not a CSV$/ : /failed after 4 attempts: HTTP 503$/);
    for (const p of yieldProblems(r).slice(1)) assert.equal(p.message, 'not asked for, because Treasury had not answered earlier in this run');
    assert.ok(r.log.includes('  Treasury did not answer, so no further year of its yield curves is asked for in this run'));
    assert.deepEqual(rawOf(root), raw);
    assert.equal(summaryOf(SAVED_CHECKS, r).failed, false);
  }
  // HTTP 404 for the current year, which is saved: asked once, reported and kept, not as a refusal; the real curve is asked for.
  const gone = { states: 'whole', yields: { ...MADE, gone: (src, year) => src === 'ust_yields' && year === YEAR } };
  const r = await run(root, gone, later(4 / 96, DAYTIME));
  assert.deepEqual(gone.asked.yields, due.map(([src, year]) => ({ src, year })));
  assert.deepEqual(yieldProblems(r).map((p) => [p.source, p.record_date, p.kept_previous, 'refused_since' in p]), [['ust_yields', YEAR, true, false]]);
  assert.match(yieldProblems(r)[0].message, /failed after 1 attempt: HTTP 404, although a file of this year is saved here$/);
  assert.deepEqual(rawOf(root), raw);
  assert.equal(summaryOf(SAVED_CHECKS, r).failed, false);
});
