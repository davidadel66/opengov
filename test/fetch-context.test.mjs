// The real downloader, against the canned network, for the sources saved one file per release, vintage or decade and
// the pinned files (see "Context" in src/fetch.mjs): BEA's GDP, the Census Bureau's population estimates, and a month of
// BLS's CPI-U that BLS changes. (BLS's decades are in fetch-series.test.mjs. A file of its own so that it runs beside the
// other downloader tests.)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { compute } from '../src/build.mjs';
import { SOURCES } from '../src/sources.mjs';
import { parseNipa, parsePopClock, parseIntercensal, parseStateTotals, releaseDay } from '../src/context-fetch.mjs';
import {
  saved, listed, MANIFEST, asListed, NOW, later, copyOfSaved, shaOf, rawOf, exportOf, run, entryOf, manifestOf, editManifest, summaryOf, SAVED_CHECKS,
  BEA_RELEASES, NEWEST_RELEASE, BEA_DATE, BEA_SINCE, NEWEST_SERIES, nipaText, BLS_DECADE, BLS_ALWAYS, BLS_IDS, BLS_BACKFILL, NEWEST_VINTAGE, censusText, KEPT, routine, NEWEST_MONTHLY } from './fetch-harness.mjs';

const RELEASE = NEWEST_RELEASE.path;
const releaseRows = () => saved(`bea_nipa/${NEWEST_RELEASE.record_date}.json`).rows;
// The decade BLS is asked for first: that of the newest month of CPI-U saved.
const DECADE = BLS_DECADE;
const CPI = 'CUUR0000SA0';
const blsSavedAs = (src, d) => listed(src).some((f) => f.record_date === d);
const VINTAGE = NEWEST_VINTAGE.path;
// A day after the newest saved release: BEA's file has changed since.
const NEXT_DAY = new Date(Date.parse(BEA_DATE) + 86_400_000).toUTCString();
const ownProblems = (r) => r.problems.filter((p) => !routine(p));

test('each context source’s answer is read back as it was saved: BEA’s rows and every Census file, line for line', () => {
  // (The canned network writes each answer in its publisher's format from the saved rows; reading it must give them back.)
  assert.deepEqual(parseNipa(nipaText(releaseRows())), releaseRows());
  for (const f of listed('census_population')) {
    const rows = saved(`census_population/${f.record_date}.json`).rows;
    const parse = f.record_date === '1900-1999' ? parsePopClock : f.record_date === '2000-2010' ? parseIntercensal : parseStateTotals;
    assert.deepEqual(parse(censusText(f.record_date, rows)), rows, f.record_date);
  }
  assert.equal(releaseDay('Wed, 25 Nov 2026 13:30:03 GMT'), '2026-11-25');
  assert.throws(() => parseNipa('SeriesCode;Period;Value\n'), /does not begin "%SeriesCode,Period,Value"/);
});

test('a run in which nothing has changed asks BEA only whether its file has changed, keeps every earlier file as it is, and changes nothing', async () => {
  const root = await copyOfSaved();
  const raw = rawOf(root);
  const net = { states: 'whole' };
  const r = await run(root, net);
  // BEA was asked once, with the date its newest saved releases (of GDP and of the chart series) were downloaded with,
  // and answered 304, which keeps both. (Asked without a date while no release of the chart series is saved: see fetch-series.)
  assert.deepEqual(net.asked.bea, [{ since: BEA_SINCE }]);
  // BEA's monthly file once too, with the date its newest saved release was downloaded with (none while none is saved), and nothing
  // else of BEA's.
  assert.deepEqual(net.asked.beaMonthly, [{ since: NEWEST_MONTHLY?.http_last_modified ?? null }]);
  assert.equal(net.asked.hosts['apps.bea.gov'], 2);
  assert.deepEqual([entryOf(r.manifest, RELEASE).checked_at, entryOf(r.manifest, RELEASE).sha256, entryOf(r.manifest, RELEASE).http_last_modified], [NOW, NEWEST_RELEASE.sha256, BEA_DATE]);
  if (NEWEST_SERIES) assert.deepEqual([entryOf(r.manifest, NEWEST_SERIES.path).checked_at, entryOf(r.manifest, NEWEST_SERIES.path).sha256], [NOW, NEWEST_SERIES.sha256]);
  // BLS: the current decade, with CPI-U and every chart series in one request (and the decades always asked with it, if any);
  // then the newest earlier decades not saved yet, if any, one request each. The Census Bureau: its listing, the newest
  // vintage's folder and its file; no pinned file.
  assert.deepEqual(net.asked.bls.map((b) => [b.startyear, b.endyear, b.seriesid]), [...BLS_ALWAYS, ...BLS_BACKFILL].map((d) => [d, String(Number(d) + 9), BLS_IDS]));
  assert.deepEqual(net.asked.census, ['/programs-surveys/popest/datasets/', `/programs-surveys/popest/datasets/2020-${NEWEST_VINTAGE.record_date.slice(1)}/state/totals/`, new URL(NEWEST_VINTAGE.url).pathname]);
  assert.deepEqual(r.kept.map((k) => k.path).sort(), KEPT.map((f) => f.path).sort());
  assert.ok(r.kept.some((k) => k.record_date === '1900-1999') && r.kept.some((k) => k.record_date === 'v2020'));
  assert.deepEqual(ownProblems(r), []);
  assert.deepEqual(r.changed, []);
  assert.deepEqual(rawOf(root), raw);
  // The summary says what was kept, in a line per source, and nothing about GDP or CPI-U.
  const text = summaryOf(SAVED_CHECKS, r).lines.join('\n');
  assert.match(text, new RegExp(`Kept as saved: ${KEPT.filter((f) => f.source === 'census_population').length} files of Population estimates \\(Census Bureau\\) \\(earlier releases or a pinned edition; they are not asked for again\\)\\.`));
  assert.ok(!/GDP revised|CPI-U months changed/.test(text), text);
});

test('BEA: a newer file whose GDP is as saved makes no new file, and the next run asks only whether it has changed since that file', async () => {
  const root = await copyOfSaved();
  const raw = rawOf(root);
  const net = { states: 'whole', bea: { lastModified: NEXT_DAY } };
  const r = await run(root, net);
  assert.deepEqual(net.asked.bea, [{ since: BEA_SINCE }]);
  assert.deepEqual(r.changed, []);
  assert.deepEqual(rawOf(root), raw);
  assert.ok(!existsSync(join(root, `data/raw/bea_nipa/${releaseDay(NEXT_DAY)}.json`)));
  // The release keeps its figures and its times; only the date to ask from has moved.
  const e = entryOf(r.manifest, RELEASE);
  assert.deepEqual([e.sha256, e.downloaded_at, e.changed_at, e.checked_at, e.http_last_modified], [NEWEST_RELEASE.sha256, asListed(NEWEST_RELEASE).downloaded_at, NEWEST_RELEASE.changed_at, NOW, NEXT_DAY]);
  // So has the chart series' release's, whose rows are as saved too.
  if (NEWEST_SERIES) assert.deepEqual([entryOf(r.manifest, NEWEST_SERIES.path).sha256, entryOf(r.manifest, NEWEST_SERIES.path).http_last_modified], [NEWEST_SERIES.sha256, NEXT_DAY]);
  const again = { states: 'whole', bea: { lastModified: NEXT_DAY } };
  await run(root, again, later(1, NOW));
  assert.deepEqual(again.asked.bea, [{ since: NEWEST_SERIES ? NEXT_DAY : null }]);
});

test('BEA: a new release that revises GDP is saved under its own date beside the one before, which is kept; the build names the earlier amount and records the revision', async () => {
  const root = await copyOfSaved();
  // BEA revises the newest complete fiscal year's last quarter up by a hundredth.
  const rows = releaseRows();
  const last = rows.filter((r) => /Q3$/.test(r.period)).at(-1);
  const revised = rows.map((r) => (r === last ? { ...r, value: Math.round(Number(r.value.replace(/,/g, '')) * 1.01).toLocaleString('en-US') } : r));
  const r = await run(root, { states: 'whole', bea: { lastModified: NEXT_DAY, rows: () => revised } });
  const path = `data/raw/bea_nipa/${releaseDay(NEXT_DAY)}.json`;
  assert.deepEqual(r.changed.filter((c) => c.source === 'bea_nipa').map((c) => [c.path, c.kind]), [[path, 'new']]);
  assert.deepEqual(JSON.parse(await readFile(join(root, path), 'utf8')).rows, revised);
  assert.deepEqual(entryOf(r.manifest, path).http_last_modified, NEXT_DAY);
  // The release before is kept, as it was.
  assert.equal(shaOf(root, RELEASE), NEWEST_RELEASE.sha256);
  assert.deepEqual(entryOf(r.manifest, RELEASE), asListed(NEWEST_RELEASE));
  assert.ok(r.kept.some((k) => k.path === RELEASE));
  // The build uses the new release, names the amount the one before gave, and records the change as a revision.
  const data = await compute(root);
  const fy = Number(last.period.slice(0, 4));
  const year = data.perspective.years.find((y) => y.fiscal_year === fy);
  assert.equal(data.perspective.sources.gdp.release, releaseDay(NEXT_DAY));
  assert.deepEqual([year.gdp_release, year.gdp_previous?.release], [releaseDay(NEXT_DAY), NEWEST_RELEASE.record_date]);
  assert.ok(year.gdp > year.gdp_previous.value);
  const check = data.validations.find((v) => v.check_id === `revision.gdp.${fy}`);
  assert.equal(check.status, 'revised');
  assert.deepEqual(data.validations.filter((v) => v.check_id.startsWith('revision.gdp.') && v.status === 'revised').map((v) => v.fiscal_year), [fy]);
  const text = summaryOf(data.validations.filter((v) => v.status !== 'fail'), r).lines.join('\n');
  assert.match(text, new RegExp(`GDP revised: BEA's release of ${releaseDay(NEXT_DAY)} changed fiscal year ${fy} \\(largest change \\+0\\.\\d\\d%, ${fy}\\)\\.`));
});

test('BEA: a new release that has lost a quarter, or is dated before the saved one, is refused, and the saved release stays', async () => {
  const earlier = new Date(Date.parse(BEA_DATE) - 30 * 86_400_000).toUTCString();
  for (const [bea, message, prepare] of [
    [{ lastModified: NEXT_DAY, rows: (rows) => rows.slice(1) }, new RegExp(`^The answer has ${releaseRows().length - 1} rows and lacks 1 entry that the newest saved copy, ${RELEASE}, has \\(A191RC ${releaseRows()[0].period}\\)\\.`)],
    [{ lastModified: NEXT_DAY, rows: (rows) => rows.slice(0, 10) }, /Fewer than half is taken for a cut-off answer/],
    // (Asked without a date, as when the manifest has lost it, BEA answers with whatever file it has.)
    [{ lastModified: earlier, rows: (rows) => rows.map((r, i) => (i ? r : { ...r, value: '1' })) }, /^BEA's file is dated \d{4}-\d\d-\d\d, before the newest release saved here/, (m) => { delete entryOf(m, RELEASE).http_last_modified; }],
  ]) {
    const root = await copyOfSaved();
    if (prepare) await editManifest(root, prepare);
    const raw = rawOf(root);
    const r = await run(root, { states: 'whole', bea });
    const p = ownProblems(r).filter((x) => x.source === 'bea_nipa');
    assert.deepEqual(p.map((x) => [x.source, x.path, x.kept_previous]), [['bea_nipa', RELEASE, true]]);
    // The chart series from the same file are as saved, except that a file dated before their saved release is refused for them too.
    const s = ownProblems(r).filter((x) => x.source === 'bea_series');
    assert.deepEqual(s.map((x) => [x.path, x.kept_previous]), prepare && NEWEST_SERIES ? [[NEWEST_SERIES.path, true]] : []);
    if (s.length) assert.match(s[0].message, /^BEA's file is dated \d{4}-\d\d-\d\d, before the newest release saved here/);
    assert.match(p[0].message, message);
    assert.deepEqual(rawOf(root), raw);
    const { http_last_modified, ...was } = asListed(NEWEST_RELEASE);
    assert.deepEqual(entryOf(r.manifest, RELEASE), prepare ? was : asListed(NEWEST_RELEASE));
    // Once is reported and does not fail the run; it is the source saying so twice that does.
    assert.equal(summaryOf(SAVED_CHECKS, r).failed, false);
    // The saved release is one BEA no longer serves: nothing tells a person to delete it, and the reason says to keep it.
    assert.doesNotMatch(p[0].message, /delete/i);
    if (!prepare) assert.match(p[0].message, /so it is not saved as a new file\. Keep the saved copy: it is an earlier release, which the publisher may no longer serve\. .*OpenGov has to be changed to accept that/);
  }
  // Refused again in the next run, it fails the run, and still nothing says to delete the saved release.
  const root = await copyOfSaved();
  const bea = { lastModified: NEXT_DAY, rows: (rows) => rows.slice(1) };
  await run(root, { states: 'whole', bea });
  const again = summaryOf(SAVED_CHECKS, await run(root, { states: 'whole', bea }, later(1, NOW)));
  assert.equal(again.failed, true);
  const text = again.lines.join('\n');
  assert.match(text, /refused in the run before as well \(first refused [^)]*\)\. Look at the source\. A saved file of it may be an earlier release that the publisher no longer serves, so delete one only where the reason above says to\./);
  assert.doesNotMatch(text, /delete the saved (file|copy) to accept/i);
});

test('BEA: a file laid out another way (a changed header, a line of GDP that is not a quarter and a value, no line of GDP) is asked for once and refused, for GDP and the chart series read from it, and the saved releases stay; refused again in the next run, the run fails', async () => {
  for (const [text, message] of [
    [(t) => t.replace('%SeriesCode,Period,Value', '%SeriesCode,Period,Value,Status'), /^BEA's file does not begin "%SeriesCode,Period,Value" but "%SeriesCode,Period,Value,Status"\. Has BEA changed the layout\? The answer is not taken/],
    [(t) => t.replace(/\r\nA191RC,(\d{4}Q[1-4]),[^\r]*/, '\r\nA191RC,$1,(NA)'), /^BEA's file has a line for A191RC that is not a quarter and a value: A191RC,\d{4}Q[1-4],\(NA\)$/],
    [(t) => t.replace(/\r\nA191RC,[^\r]*/g, ''), /^BEA's file has no rows of series A191RC$/],
  ]) {
    const root = await copyOfSaved();
    const raw = rawOf(root);
    const net = { states: 'whole', bea: { lastModified: NEXT_DAY, text } };
    const r = await run(root, net);
    // Asked once: an answer laid out another way is not asked for again in the run. It is an answer, so BEA's monthly file is still
    // asked for.
    assert.deepEqual([net.asked.bea, net.asked.beaMonthly.length], [[{ since: BEA_SINCE }], 1]);
    const p = ownProblems(r).filter((x) => ['bea_nipa', 'bea_series'].includes(x.source));
    assert.deepEqual(p.map((x) => [x.source, x.path, x.kept_previous, Boolean(x.refused_since)]), [['bea_nipa', RELEASE, true, true], ...(NEWEST_SERIES ? [['bea_series', NEWEST_SERIES.path, true, true]] : [])]);
    for (const x of p) assert.match(x.message, message);
    assert.deepEqual(rawOf(root), raw);
    assert.equal(summaryOf(SAVED_CHECKS, r).failed, false);
    // The same answer the next day: refused again, which fails the run, naming the source.
    const again = summaryOf(SAVED_CHECKS, await run(root, { states: 'whole', bea: { lastModified: NEXT_DAY, text } }, later(1, NOW)));
    assert.equal(again.failed, true);
    assert.match(again.lines.at(-1), new RegExp(`an answer was refused in two runs running, so a person has to look at the source: ${SOURCES.bea_nipa.title.replace(/[()]/g, '\\$&')}`));
  }
});

test('BEA: when it does not answer for its quarterly file (HTTP 503, or a request that hangs until its time limit), it is asked four times and its monthly file is not asked for in that run; every file of BEA is reported with its saved copy kept, not as a refusal, and no run fails for it however many in a row', async () => {
  for (const [bea, cause] of [[{ down: true }, 'HTTP 503'], [{ hang: true }, 'The operation was aborted due to timeout']]) {
    const root = await copyOfSaved();
    const raw = rawOf(root);
    for (const [k, at] of [NOW, later(1, NOW)].entries()) {
      const net = { states: 'whole', bea };
      const r = await run(root, net, at);
      assert.deepEqual([net.asked.bea.length, net.asked.beaMonthly, net.asked.hosts['apps.bea.gov']], [4, [], 4]);
      const p = ownProblems(r).filter((x) => x.source.startsWith('bea_'));
      assert.deepEqual(p.map((x) => [x.source, x.path, x.kept_previous, 'refused_since' in x]), [
        ['bea_nipa', RELEASE, true, false],
        ['bea_series', NEWEST_SERIES?.path ?? null, Boolean(NEWEST_SERIES), false],
        ['bea_series_monthly', NEWEST_MONTHLY?.path ?? null, Boolean(NEWEST_MONTHLY), false],
      ]);
      for (const x of p.slice(0, 2)) assert.match(x.message, new RegExp(`NipaDataQ\\.txt failed after 4 attempts: ${cause}$`));
      assert.equal(p[2].message, 'not asked for, because BEA had not answered earlier in this run');
      assert.ok(r.log.includes('  BEA did not answer, so its monthly file is not asked for in this run'));
      for (const f of [NEWEST_RELEASE, NEWEST_SERIES, NEWEST_MONTHLY].filter(Boolean)) assert.ok(entryOf(r.manifest, f.path), f.path);
      assert.deepEqual(rawOf(root), raw);
      assert.equal(summaryOf(SAVED_CHECKS, r).failed, false, `run ${k + 1}`);
    }
  }
});

test('the Census Bureau: a new vintage in its listing adds a file and keeps the one before; one that has lost a place’s year is refused', async () => {
  const next = `v${Number(NEWEST_VINTAGE.record_date.slice(1)) + 1}`;
  const year = String(Number(next.slice(1)));
  const grown = (rows) => [...rows, ...rows.filter((r) => r.year === String(Number(year) - 1)).map((r) => ({ ...r, year }))].sort((a, b) => a.line - b.line || Number(a.year) - Number(b.year));
  const root = await copyOfSaved();
  const r = await run(root, { states: 'whole', census: { vintage: next, rows: grown } });
  const path = `data/raw/census_population/${next}.json`;
  assert.deepEqual(r.changed.filter((c) => c.source === 'census_population').map((c) => [c.path, c.kind]), [[path, 'new']]);
  assert.ok(existsSync(join(root, path)));
  assert.equal(shaOf(root, VINTAGE), NEWEST_VINTAGE.sha256);
  assert.ok(r.kept.some((k) => k.path === VINTAGE));
  assert.deepEqual(ownProblems(r), []);
  // The build takes each year from the newest vintage, and compares it with the one before.
  const data = await compute(root);
  assert.equal(data.perspective.years.find((y) => y.fiscal_year === Number(year)).population_file, next);
  assert.deepEqual(data.validations.filter((v) => v.check_id.startsWith('revision.population.')).map((v) => v.status), [...new Set(grown(saved(`census_population/${NEWEST_VINTAGE.record_date}.json`).rows).filter((r) => r.place === 'US').map((r) => r.year))].map((y) => (y === year ? 'skipped' : 'pass')));

  // A new vintage without a state's year that the one before has is refused, and nothing is written.
  const other = await copyOfSaved();
  const raw = rawOf(other);
  const lost = await run(other, { states: 'whole', census: { vintage: next, rows: (rows) => grown(rows).filter((r) => !(r.place === 'TX' && r.year === '2021')) } });
  assert.deepEqual(ownProblems(lost).map((p) => [p.source, p.record_date, p.kept_previous]), [['census_population', next, false]]);
  assert.match(ownProblems(lost)[0].message, new RegExp(`lacks 1 entry that the newest saved copy, ${VINTAGE}, has \\(TX 2021\\)`));
  assert.doesNotMatch(ownProblems(lost)[0].message, /delete/i);
  assert.deepEqual(rawOf(other), raw);
  assert.ok(!existsSync(join(other, path)));
  // The vintage before stands in for it, and the summary says so: the site still has every population it had.
  const text = summaryOf(SAVED_CHECKS, { ...lost, problems: ownProblems(lost) }).lines.join('\n');
  assert.ok(text.includes(`    For ${next} there is no saved copy: until it is downloaded, the newest saved file, ${NEWEST_VINTAGE.record_date}, stands in for it, and the checks of ${next} are not run.`), text);
  assert.doesNotMatch(text, /the site leaves out what is built from it/);
  assert.deepEqual((await compute(other)).perspective, (await compute(await copyOfSaved())).perspective);
});

test('the Census Bureau: a pinned file that is missing is downloaded again, the others are kept; when the Census Bureau does not answer, every saved file is kept and the run goes on', async () => {
  const root = await copyOfSaved();
  const pinned = listed('census_population').find((f) => f.record_date === '2000-2010');
  await rm(join(root, pinned.path));
  const net = { states: 'whole' };
  const r = await run(root, net);
  assert.ok(net.asked.census.includes(new URL(pinned.url).pathname));
  assert.equal(net.asked.census.filter((p) => p.includes('popclockest') || p.includes('nst-est2020')).length, 0);
  assert.equal(shaOf(root, pinned.path), pinned.sha256);
  assert.ok(r.log.some((l) => l.startsWith('  restored') && l.includes(pinned.path)));
  assert.deepEqual(ownProblems(r), []);

  const down = await copyOfSaved();
  const raw = rawOf(down);
  const d = await run(down, { states: 'whole', census: { down: true }, bea: { down: true }, bls: { down: true } });
  // BEA not answering is reported for both sources read from its file, each with its saved copy if there is one, and for its
  // monthly file, which is not asked for after that; BLS not answering, for both files of the current decade, and for any saved
  // file of a decade always asked with it, which is not asked for after that.
  const bls = BLS_ALWAYS.flatMap((x, i) => ['bls_cpi', 'bls_series'].filter((src) => i === 0 || blsSavedAs(src, x)).map((src) => [src, blsSavedAs(src, x)]));
  assert.deepEqual(ownProblems(d).map((p) => [p.source, p.kept_previous]).sort(), [['bea_nipa', true], ['bea_series', Boolean(NEWEST_SERIES)], ['bea_series_monthly', Boolean(NEWEST_MONTHLY)], ...bls, ['census_population', true]].sort());
  assert.deepEqual(rawOf(down), raw);
  for (const f of [...listed('census_population'), ...listed('bea_nipa'), ...listed('bea_series'), ...listed('bea_series_monthly'), ...listed('bls_cpi'), ...listed('bls_series')]) assert.ok(entryOf(d.manifest, f.path), f.path);
  const s = summaryOf(SAVED_CHECKS, d);
  assert.equal(s.failed, false);
  assert.match(s.lines.join('\n'), /Could not be refreshed: Population estimates \(Census Bureau\), .*\(shown on the site; .*HTTP 503/);
});

test('BLS’s CPI-U: an answer without a saved month is refused and the saved decade kept; a month whose value BLS changes is saved and said in the summary', async () => {
  const path = `data/raw/bls_cpi/${DECADE}.json`;
  const cpi = saved(`bls_cpi/${DECADE}.json`).rows;
  const root = await copyOfSaved();
  const first = cpi[0];
  // BLS answers without the first month saved. Where that is the only month saved (a decade's first weeks), the answer has the
  // month after it instead, so that it is an answer that has lost a month, not one with no month at all.
  const next = (r) => (r.period === 'M12' ? { year: String(Number(r.year) + 1), period: 'M01' } : { year: r.year, period: `M${String(Number(r.period.slice(1)) + 1).padStart(2, '0')}` });
  const instead = cpi.length === 1 ? [{ series: CPI, ...first, ...next(first) }] : [];
  const r = await run(root, { states: 'whole', bls: { rows: (rows, d) => (d === DECADE ? [...rows.filter((x) => !(x.series === CPI && x.year === first.year && x.period === first.period)), ...instead] : rows) } });
  assert.deepEqual(ownProblems(r).map((p) => [p.source, p.path, p.kept_previous]), [['bls_cpi', path, true]]);
  assert.match(ownProblems(r)[0].message, new RegExp(`lacks 1 entry that the saved copy, ${path}, has \\(${first.year}-${first.period}\\)`));
  assert.equal(shaOf(root, path), entryOf(MANIFEST, path).sha256);
  assert.deepEqual(r.cpi_changed, []);

  const other = await copyOfSaved();
  const changed = cpi.findLast((x) => /^\d/.test(x.value));
  const c = await run(other, { states: 'whole', bls: { rows: (rows, d) => (d === DECADE ? rows.map((x) => (x.series === CPI && x.year === changed.year && x.period === changed.period ? { ...x, value: '1.000' } : x)) : rows) } });
  const month = `${changed.year}-${changed.period.slice(1)}`;
  assert.deepEqual(c.cpi_changed, [{ month, was: changed.value, now: '1.000' }]);
  assert.deepEqual(c.changed.map((x) => [x.path, x.kind]), [[path, 'revised']]);
  assert.match(summaryOf(SAVED_CHECKS, c).lines.join('\n'), new RegExp(`CPI-U months changed at BLS: ${month} \\(${changed.value.replace('.', '\\.')} when saved, 1\\.000 now\\)\\. BLS does not revise CPI-U as a rule, and amounts in the dollars of one year are converted with it`));
});

test('a run in which no context source has changed leaves the export as it was: perspective.json and the states files', async () => {
  const root = await copyOfSaved();
  const before = await exportOf(root);
  assert.ok(before.files['perspective.json']);
  await run(root, { states: 'whole' });
  await run(root, { states: 'whole', bea: { lastModified: NEXT_DAY } }, later(1, NOW));
  const after = await exportOf(root);
  assert.deepEqual(after.files, before.files);
  assert.equal(SOURCES.bea_nipa.role, 'context');
});
