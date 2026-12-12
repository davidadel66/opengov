// The real downloader, against the canned network, for the sources saved one file per release, vintage or decade and
// the pinned files (see "Context" in src/fetch.mjs): BEA's GDP, BLS's CPI-U, the Census Bureau's population estimates,
// and FRED's CPI-U. (A file of its own so that it runs beside the other downloader tests.)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { compute } from '../src/build.mjs';
import { SOURCES } from '../src/sources.mjs';
import { parseNipa, parsePopClock, parseIntercensal, parseStateTotals, parseBls, releaseDay, blsDecade } from '../src/context-fetch.mjs';
import {
  saved, listed, MANIFEST, asListed, NOW, later, copyOfSaved, shaOf, rawOf, exportOf, run, entryOf, manifestOf, editManifest, summaryOf, SAVED_CHECKS,
  BEA_RELEASES, NEWEST_RELEASE, BEA_DATE, nipaText, blsBody, BLS_LIMIT, BLS_DECADE, NEWEST_VINTAGE, censusText, KEPT, routine,
} from './fetch-harness.mjs';

const RELEASE = NEWEST_RELEASE.path;
const releaseRows = () => saved(`bea_nipa/${NEWEST_RELEASE.record_date}.json`).rows;
// The decade BLS is asked for: that of the newest month FRED's saved CPI-U has.
const DECADE = BLS_DECADE;
const BLS_FILE = `data/raw/bls_cpi/${DECADE}.json`;
const VINTAGE = NEWEST_VINTAGE.path;
// A day after the newest saved release: BEA's file has changed since.
const NEXT_DAY = new Date(Date.parse(BEA_DATE) + 86_400_000).toUTCString();
const ownProblems = (r) => r.problems.filter((p) => !routine(p));

test('each context source’s answer is read back as it was saved: BEA’s rows, BLS’s months, and every Census file, line for line', () => {
  // (The canned network writes each answer in its publisher's format from the saved rows; reading it must give them back.)
  assert.deepEqual(parseNipa(nipaText(releaseRows())), releaseRows());
  assert.deepEqual(parseBls(blsBody(saved(`bls_cpi/${DECADE}.json`).rows), DECADE), saved(`bls_cpi/${DECADE}.json`).rows);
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
  // BEA was asked once, with the date its newest saved release was downloaded with, and answered 304.
  assert.deepEqual(net.asked.bea, [{ since: BEA_DATE }]);
  assert.deepEqual([entryOf(r.manifest, RELEASE).checked_at, entryOf(r.manifest, RELEASE).sha256, entryOf(r.manifest, RELEASE).http_last_modified], [NOW, NEWEST_RELEASE.sha256, BEA_DATE]);
  // BLS: the current decade only. The Census Bureau: its listing, the newest vintage's folder and its file; no pinned file.
  assert.deepEqual(net.asked.bls.map((b) => [b.startyear, b.endyear, b.seriesid]), [[DECADE, String(Number(DECADE) + 9), ['CUUR0000SA0']]]);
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
  assert.deepEqual(net.asked.bea, [{ since: BEA_DATE }]);
  assert.deepEqual(r.changed, []);
  assert.deepEqual(rawOf(root), raw);
  assert.ok(!existsSync(join(root, `data/raw/bea_nipa/${releaseDay(NEXT_DAY)}.json`)));
  // The release keeps its figures and its times; only the date to ask from has moved.
  const e = entryOf(r.manifest, RELEASE);
  assert.deepEqual([e.sha256, e.downloaded_at, e.changed_at, e.checked_at, e.http_last_modified], [NEWEST_RELEASE.sha256, asListed(NEWEST_RELEASE).downloaded_at, NEWEST_RELEASE.changed_at, NOW, NEXT_DAY]);
  const again = { states: 'whole', bea: { lastModified: NEXT_DAY } };
  await run(root, again, later(1, NOW));
  assert.deepEqual(again.asked.bea, [{ since: NEXT_DAY }]);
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
    const p = ownProblems(r);
    assert.deepEqual(p.map((x) => [x.source, x.path, x.kept_previous]), [['bea_nipa', RELEASE, true]]);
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
  assert.deepEqual(ownProblems(d).map((p) => [p.source, p.kept_previous]).sort(), [['bea_nipa', true], ['bls_cpi', true], ['census_population', true]]);
  assert.deepEqual(rawOf(down), raw);
  for (const f of [...listed('census_population'), ...listed('bea_nipa'), ...listed('bls_cpi')]) assert.ok(entryOf(d.manifest, f.path), f.path);
  const s = summaryOf(SAVED_CHECKS, d);
  assert.equal(s.failed, false);
  assert.match(s.lines.join('\n'), /Could not be refreshed: Population estimates \(Census Bureau\), .*\(shown on the site; .*HTTP 503/);
});

test('BLS: an answer with a year outside the decade asked for, or without a month the saved decade has, is refused and the saved decade kept', async () => {
  for (const [rows, message] of [
    [(rows) => [{ year: String(Number(DECADE) - 1), period: 'M12', value: '1.000', footnotes: [] }, ...rows], new RegExp(`^BLS was asked for ${DECADE} to ${Number(DECADE) + 9} and answered with 1 month\\(s\\) outside it \\(${Number(DECADE) - 1} M12\\)`)],
    [(rows) => rows.slice(1), new RegExp(`lacks 1 entry that the saved copy, ${BLS_FILE}, has \\(${saved(`bls_cpi/${DECADE}.json`).rows[0].year}-${saved(`bls_cpi/${DECADE}.json`).rows[0].period}\\)`)],
  ]) {
    const root = await copyOfSaved();
    const raw = rawOf(root);
    const r = await run(root, { states: 'whole', bls: { rows } });
    assert.deepEqual(ownProblems(r).map((p) => [p.source, p.path, p.kept_previous]), [['bls_cpi', BLS_FILE, true]]);
    assert.match(ownProblems(r)[0].message, message);
    assert.deepEqual(rawOf(root), raw);
  }
});

test('BLS: an answer with no months, or the one BLS gives when its limit of requests a day is reached, is no answer: asked again, the saved decade kept, and no run fails for it, however many in a row', async () => {
  for (const bls of [{ rows: () => [] }, { body: BLS_LIMIT }]) {
    const root = await copyOfSaved();
    const raw = rawOf(root);
    const net = { states: 'whole', bls };
    const r = await run(root, net);
    // Asked again, as a request that fails is, and then given up on as one: not marked as a refusal.
    assert.ok(net.asked.bls.length > 1, JSON.stringify(bls));
    assert.deepEqual(ownProblems(r).map((p) => [p.source, p.path, p.kept_previous, 'refused_since' in p]), [['bls_cpi', BLS_FILE, true, false]]);
    assert.match(ownProblems(r)[0].message, / failed after \d+ attempts: BLS/);
    assert.deepEqual(rawOf(root), raw);
    // The same answer in the next run, from the manifest the first one wrote: still no answer, and the run does not fail.
    const again = await run(root, { states: 'whole', bls }, later(1, NOW));
    assert.deepEqual(ownProblems(again).map((p) => [p.source, 'refused_since' in p]), [['bls_cpi', false]]);
    assert.equal(summaryOf(SAVED_CHECKS, again).failed, false);
  }
});

test('BLS is asked for the decade of the newest month FRED has published, not of today’s date: in the January a decade begins, the decade before', async () => {
  // A stand-in for the first days of the next decade: FRED's newest month is still in the decade before, and BLS has
  // published no month of the new one (the canned BLS answers a decade with no saved file with no months).
  const after = String(Number(DECADE) + 10);
  const january = `${after}-01-06T22:17:00.000Z`;
  const root = await copyOfSaved();
  const net = { states: 'whole' };
  const r = await run(root, net, january);
  assert.deepEqual(net.asked.bls.map((b) => [b.startyear, b.endyear]), [[DECADE, String(Number(DECADE) + 9)]]);
  assert.deepEqual(ownProblems(r).filter((p) => p.source === 'bls_cpi'), []);
  assert.equal(entryOf(r.manifest, BLS_FILE).checked_at, january);
  // Once FRED has the new decade's January, the new decade is asked for, and the decade before is kept as saved.
  const cpi = saved('fred_CPIAUCNS.json').rows;
  const first = { observation_date: `${after}-01-01`, value: '400.000' };
  const net2 = { states: 'whole', fred: (rows) => (rows === cpi ? [...rows, first] : rows), bls: { rows: (rows, decade) => (decade === after ? [{ year: after, period: 'M01', value: first.value, footnotes: [] }] : rows) } };
  const r2 = await run(root, net2, january);
  assert.deepEqual(net2.asked.bls.map((b) => b.startyear), [after]);
  assert.deepEqual(r2.changed.filter((c) => c.source === 'bls_cpi').map((c) => [c.path, c.kind]), [[`data/raw/bls_cpi/${after}.json`, 'new']]);
  assert.ok(r2.kept.some((k) => k.path === BLS_FILE));
  // A month FRED lists without a value is not one it has published; without FRED's months, the decade of the date given.
  assert.equal(blsDecade([{ observation_date: `${Number(after) - 1}-12-01`, value: '300.000' }, { observation_date: `${after}-01-01`, value: '' }], january), DECADE);
  assert.equal(blsDecade(null, january), after);
});

test('FRED’s CPI-U: an answer without a saved month is refused; a month whose value FRED changes is saved and said in the summary', async () => {
  const root = await copyOfSaved();
  const cpi = saved('fred_CPIAUCNS.json').rows;
  const r = await run(root, { states: 'whole', fred: (rows) => (rows === cpi ? rows.slice(1) : rows) });
  assert.deepEqual(ownProblems(r).map((p) => [p.source, p.kept_previous]), [['fred_CPIAUCNS', true]]);
  assert.match(ownProblems(r)[0].message, new RegExp(`lacks 1 entry that the saved copy, data/raw/fred_CPIAUCNS\\.json, has \\(${cpi[0].observation_date}\\)`));

  const other = await copyOfSaved();
  const changed = cpi.findLast((x) => x.value !== '');
  const c = await run(other, { states: 'whole', fred: (rows) => (rows === cpi ? rows.map((x) => (x === changed ? { ...x, value: '1.000' } : x)) : rows) });
  assert.deepEqual(c.cpi_changed, [{ month: changed.observation_date.slice(0, 7), was: changed.value, now: '1.000' }]);
  assert.deepEqual(c.changed.map((x) => [x.path, x.kind]), [['data/raw/fred_CPIAUCNS.json', 'revised']]);
  assert.match(summaryOf(SAVED_CHECKS, c).lines.join('\n'), new RegExp(`CPI-U months changed in FRED: ${changed.observation_date.slice(0, 7)} \\(${changed.value.replace('.', '\\.')} when saved, 1\\.000 now\\)\\. CPI-U is not revised as a rule`));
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
