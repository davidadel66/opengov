// Who held office (src/terms.mjs): the six pages read into rows, the rows made into presidents, terms, the Senate's majority periods and
// the House's majorities, the four checks, and the downloader's handling of the pages on the stand-in network (fetch-harness.mjs).
// The rows are those of test/terms-fixture.mjs, frozen as the pages printed them on 13 December 2026, so the history asserted here
// never moves with a refresh; nothing here reads the project's own saved pages or the network.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  readPage, termsOf, bare, serviceOf, dayOf, decode, naraYears, naraUrl, inaugurationOf, congressStart, ordinal, newRows, askPage, turnsBetween, weeklyDue, superscript, surnameOf,
  FROM, WEEKLY, NARA, CDIR, REFERENCE_SOURCES, TIMEOUT, TRIES, DUE_DAYS, FIRST_CONGRESS, NARA_FIRST, Refused,
} from '../src/terms.mjs';
import { termsChecks } from '../src/validate.mjs';
import { SOURCES, rawFile } from '../src/sources.mjs';
import { compute, writeExport } from '../src/build.mjs';
import { PAGES, ELECTIONS, READ_ON, pageOf } from './terms-fixture.mjs';
import { copyOfSaved, run, editManifest, manifestOf, fileOf, NOW, later, summaryOf, SAVED_CHECKS, shaOf, entryOf } from './fetch-harness.mjs';

// ---- The fixture, made into who held office as the build makes it ----
const saved = (rows, url) => ({ url, retrieved: `${READ_ON}T12:00:00.000Z`, sha256: 'a'.repeat(64), http_last_modified: null, rows });
const FILES = Object.fromEntries(Object.entries(PAGES).map(([k, rows]) => [k, saved(rows, SOURCES[k].url)]));
const NARA_FILES = Object.fromEntries(Object.entries(ELECTIONS).map(([y, rows]) => [y, saved(rows, naraUrl(y))]));
const READ = Object.fromEntries(WEEKLY.map((k) => [k, READ_ON]));
const made = (over = {}) => termsOf({ files: FILES, nara: NARA_FILES, read: READ, day: READ_ON, paths: rawFile, ...over });
const T = made().terms;
const checksOf = (built, cdir = PAGES.gpo_cdir_presidents) => Object.fromEntries(termsChecks({ built, cdir }).map((c) => [c.check_id, c]));
const termsOfPresident = (id) => T.terms.filter((t) => t.president === id).map((t) => [t.start, t.end, t.by, t.election]);
const senateRow = (congress, day) => PAGES.senate_party_division.find((r) => r.cells[0].startsWith(ordinal(congress)) && r.cells[4].startsWith(day));
const withRows = (key, rows) => ({ files: { ...FILES, [key]: saved(rows, SOURCES[key].url) } });

test('every page is read back to the rows it was written from, and a row from before 1933 is left out', () => {
  for (const [source, rows] of Object.entries(PAGES)) assert.deepEqual(readPage(source, pageOf(source, rows)), rows, source);
  for (const [year, rows] of Object.entries(ELECTIONS)) assert.deepEqual(readPage(NARA, pageOf(NARA, rows, year), year), rows, year);
  // (Each written page has a row from before 1933, which the reader leaves out: Hoover's presidency, the 72nd Congress, Dawes.)
  assert.ok(pageOf('house_presidents', PAGES.house_presidents).includes('Herbert Hoover'));
  assert.ok(pageOf('senate_party_division', PAGES.senate_party_division).includes('72nd Congress'));
  // Only the rows are kept, never the page: no tag is in a saved row.
  assert.ok(Object.values(PAGES).flat().every((r) => !/[<>]/.test(JSON.stringify(r))));
});

test('the House: a footnote mark stuck to a number is printed as one ("4363"), and only that cell loses it', () => {
  const html = '<table><thead><tr><th><center><b>Congress (Years)</b></center></th><th><center><b># of House Seats</b></center></th><th><center><b>Democrats</b></center></th><th><center><b>Republicans</b></center></th><th><center><b>Other</b></center></th><th><center><b>Del./Res.</b></center></th></tr></thead><tbody>'
    + '<tr><td><center><a href="/86th/">86th (1959–1961)</a></center></td><td><center>436<sup>3</sup></center></td><td><center>282</center></td><td><center>153</center></td><td><center>Independent Democrat (1)</center></td><td><center>1/1</center></td></tr>'
    + '<tr><td><center>116th (2019-2021)</center></td><td><center>435<sup>5</sup></center></td><td><center>235</center></td><td><center>199</center></td><td><center>0</center></td><td><center>5/1</center></td></tr></tbody></table>'
    + '<div class="footnotes"><h2>Footnotes</h2><p><sup>3</sup>Alaska entered Congress.</p><p><sup>5</sup>No certificate.</p></div>';
  const [, r86, r116] = readPage('house_party_divisions', html);
  assert.deepEqual([r86.cells[1], r86.footnotes, r86.text.split(' | ')[1]], ['4363', [{ mark: '3', cell: 1, text: 'Alaska entered Congress.' }], '436³']);
  assert.deepEqual([bare(r86, 1), bare(r86, 2)], ['436', '282']);
  // A mark that is the last digit of another cell's number: 235 Democrats keep their 5.
  assert.deepEqual([r116.cells[1], bare(r116, 1), bare(r116, 2)], ['4355', '435', '235']);
  // In the fixture, as the page printed them.
  const row = (n) => PAGES.house_party_divisions.find((r) => r.cells[0].startsWith(ordinal(n)));
  assert.deepEqual([row(86).cells[1], row(116).cells[1]], ['4363', '4355']);
  const house = (n) => T.house.find((h) => h.congress === n);
  assert.deepEqual(house(86).seats, { total: 436, D: 282, R: 153, other: 1 });
  assert.deepEqual([house(116).seats.total, house(116).seats.D, house(116).party], [435, 235, 'D']);
  assert.deepEqual(house(86).footnotes, ['3. Alaska entered Congress at the beginning of the 86th Congress, while Hawaii\'s Representative did not join Congress until August 21, 1959.']);
});

test('the Senate: the 83rd Congress is one Republican period, its 1/6/1954 interval included, though Democrats then held 48 seats to 47', () => {
  const row = senateRow(83, '1/6/1954');
  assert.deepEqual([bare(row, 2), bare(row, 3), row.cells[5], row.cells[6]], ['Republicans', 'Democrats', '47', '48']);
  const s = T.senate.filter((x) => x.congress === 83);
  assert.deepEqual(s.map((x) => [x.party, x.start, x.end]), [['R', '1953-01-03', T.senate.find((x) => x.congress === 84).start]]);
  assert.ok(s[0].rows.some((h) => h.startsWith('2nd session (1/6/1954')));
  assert.ok(s[0].notes.some((n) => /^1\. The election of 1952 produced a closely divided Senate/.test(n)));
});

test('the Senate: the 107th is D from 3 January 2001, R from 20 January, D from 6 June; the 11/12/2002 row merges into D, and the recess carries over', () => {
  const s = T.senate.filter((x) => x.congress === 107);
  assert.deepEqual(s.map((x) => [x.party, x.start, x.end]), [['D', '2001-01-03', '2001-01-20'], ['R', '2001-01-20', '2001-06-06'], ['D', '2001-06-06', T.senate.find((x) => x.congress === 108).start]]);
  const row = senateRow(107, '11/12/2002');
  assert.deepEqual([bare(row, 2), row.cells[5], row.cells[6], row.cells[7]], ['Democrats', '49', '49', '2']);
  assert.ok(s[2].rows.some((h) => h.startsWith('2nd session (1/23/2002')));
  assert.ok(s[2].notes.some((n) => /^4\. Dean Barkley/.test(n)));
  // The recess from 20 December 2001 to 23 January 2002: the majority runs on through it, so no period begins on 23 January.
  assert.ok(s[2].rows.some((h) => h.startsWith('1st session (6/6/2001-12/20/2001)')));
  assert.equal(T.senate.some((x) => x.start === '2002-01-23'), false);
});

test('the Senate: the 117th is R from 3 to 20 January 2021, then D; the 118th\'s 5/31/2024 row (D 47, R 49) has a Democratic majority', () => {
  assert.deepEqual(T.senate.filter((x) => x.congress === 117).map((x) => [x.party, x.start]), [['R', '2021-01-03'], ['D', '2021-01-20']]);
  assert.equal(T.senate.find((x) => x.congress === 117).end, '2021-01-20');
  const row = senateRow(118, '5/31/2024');
  assert.deepEqual([bare(row, 2), bare(row, 3), row.cells[5], row.cells[6]], ['Democrats', 'Republicans', '47', '49']);
  assert.deepEqual(T.senate.filter((x) => x.congress === 118).map((x) => x.party), ['D']);
});

test('the Senate\'s summary row of a Congress is never read: written with the other party first, it changes no majority', () => {
  const page = pageOf('senate_party_division', PAGES.senate_party_division);
  // (The page's summary rows put first the party the interval tables list second.)
  const summary = [...page.matchAll(/<majority>\s*\d+ (\w+)\s*<\/majority>/g)].map((m) => m[1]).slice(1);
  const firstOfEach = [...new Map(PAGES.senate_party_division.map((r) => [r.cells[0], bare(r, 2)])).values()];
  assert.equal(summary.length, firstOfEach.length);
  assert.ok(summary.some((w, i) => w !== firstOfEach[i]));
  const again = termsOf({ files: { ...FILES, senate_party_division: saved(readPage('senate_party_division', page), SOURCES.senate_party_division.url) }, nara: NARA_FILES, read: READ, day: READ_ON, paths: rawFile }).terms;
  assert.deepEqual(again.senate, T.senate);
});

test('the terms: Roosevelt from 4 March 1933, split in 1937, 1941 and 1945, ending 12 April 1945; Truman by succession, then 1949', () => {
  assert.deepEqual(termsOfPresident('roosevelt'), [['1933-03-04', '1937-01-20', 'election', 1932], ['1937-01-20', '1941-01-20', 'election', 1936], ['1941-01-20', '1945-01-20', 'election', 1940], ['1945-01-20', '1945-04-12', 'election', 1944]]);
  assert.deepEqual(T.terms.filter((t) => t.president === 'roosevelt').map((t) => t.split), [null, 'Term split by OpenGov at the inauguration of Jan 20, 1937, after the 1936 election (NARA)', 'Term split by OpenGov at the inauguration of Jan 20, 1941, after the 1940 election (NARA)', 'Term split by OpenGov at the inauguration of Jan 20, 1945, after the 1944 election (NARA)']);
  const roosevelt = T.presidents.find((p) => p.id === 'roosevelt');
  assert.deepEqual([roosevelt.start, roosevelt.end, roosevelt.how_ended, roosevelt.dates.footnote, roosevelt.dates.rows.length], ['1933-03-04', '1945-04-12', 'died', 'Died in office', 3]);
  assert.deepEqual(termsOfPresident('truman'), [['1945-04-12', '1949-01-20', 'succession', null], ['1949-01-20', '1953-01-20', 'election', 1948]]);
  assert.equal(T.terms[0].start, FROM);
});

test('the terms: Kennedy ending 22 November 1963; Johnson by succession, then 1965; Nixon resigning 9 August 1974; Ford by succession to 20 January 1977', () => {
  const p = (id) => T.presidents.find((x) => x.id === id);
  assert.deepEqual([p('kennedy').end, p('kennedy').how_ended], ['1963-11-22', 'died']);
  assert.deepEqual(termsOfPresident('johnson'), [['1963-11-22', '1965-01-20', 'succession', null], ['1965-01-20', '1969-01-20', 'election', 1964]]);
  assert.deepEqual([p('nixon').end, p('nixon').how_ended, p('nixon').dates.footnote], ['1974-08-09', 'resigned', 'Resigned from office']);
  assert.deepEqual(termsOfPresident('ford'), [['1974-08-09', '1977-01-20', 'succession', null]]);
  assert.deepEqual([p('eisenhower').how_ended, T.presidents.at(-1).end, T.presidents.at(-1).how_ended, T.terms.at(-1).end], ['term', null, null, null]);
});

test('party: from NARA\'s page of the election for each elected term, from the Senate\'s Vice Presidents page for Truman, Johnson and Ford', () => {
  assert.deepEqual(T.terms.filter((t) => t.by === 'succession').map((t) => t.president), ['truman', 'johnson', 'ford']);
  for (const t of T.terms) {
    if (t.by === 'election') {
      const cell = ELECTIONS[t.election].find((r) => r.cells[0] === 'President').cells[1];
      assert.deepEqual([t.party_from.source, t.party_from.row, t.party_from.url, t.party_from.raw_path], [NARA, cell, naraUrl(t.election), rawFile(NARA, String(t.election))], t.id);
      assert.ok(cell.endsWith(`[${t.party}]`), t.id);
    } else {
      assert.deepEqual([t.party_from.source, t.party_from.row.split(' | ')[1]], ['senate_vice_presidents', t.party_name], t.id);
    }
    assert.equal(t.party_name, { D: 'Democratic', R: 'Republican' }[t.party], t.id);
  }
  for (const p of T.presidents) assert.equal(p.party, T.terms.find((t) => t.president === p.id).party, p.id);
  // Two presidencies of one name get the number of each, so every id is one presidency's; every term's id is its own.
  assert.equal(new Set(T.presidents.map((p) => p.id)).size, T.presidents.length);
  assert.equal(new Set(T.terms.map((t) => t.id)).size, T.terms.length);
  assert.ok(T.presidents.filter((p) => p.id.includes('-')).every((p) => p.id === `${p.short.toLowerCase()}-${p.n}`));
});

test('the House: each Congress from 4 March 1933, on the days of the Twentieth Amendment; the majority is more than half the seats, as OpenGov works it out', () => {
  assert.deepEqual([congressStart(FIRST_CONGRESS), congressStart(FIRST_CONGRESS + 1), FIRST_CONGRESS], [FROM, '1935-01-03', 73]);
  assert.deepEqual([inaugurationOf(1932), inaugurationOf(1936)], [FROM, '1937-01-20']);
  for (const h of T.house) {
    assert.deepEqual([h.start, h.end], [congressStart(h.congress), congressStart(h.congress + 1)], `${h.congress}`);
    assert.equal(h.party, h.seats.D * 2 > h.seats.total ? 'D' : h.seats.R * 2 > h.seats.total ? 'R' : null, `${h.congress}`);
    assert.equal(h.calc, 'Majority worked out by OpenGov from the seats as first elected');
  }
  assert.equal(T.house[0].start, FROM);
});

test('the four checks pass on the pages as printed, and each fails, or is known, without what it checks', () => {
  const ok = checksOf(made());
  assert.deepEqual(Object.values(ok).map((c) => [c.check_id, c.status]), [['internal.terms.cover', 'pass'], ['internal.terms.party', 'pass'], ['internal.house.majority', 'pass'], ['cross_dataset.cdir.terms', 'pass']]);

  // Cover: a Congress missing leaves a gap; so do a presidency's rows that leave one.
  const no90 = checksOf(made(withRows('house_party_divisions', PAGES.house_party_divisions.filter((r) => !r.cells[0].startsWith('90th')))))['internal.terms.cover'];
  assert.deepEqual([no90.status, /a gap from 1967-01-03 \(end of the 89th Congress\) to 1969-01-03/.test(no90.detail)], ['fail', true]);
  const gapRows = PAGES.house_presidents.filter((r, i) => i !== 1);
  const gap = checksOf(made(withRows('house_presidents', gapRows)))['internal.terms.cover'];
  assert.deepEqual([gap.status, /Franklin D\. Roosevelt: 1941-01-20 to 1945-01-20/.test(gap.detail)], ['fail', true]);
  // A Congress list that ends before the build's newest day: known, naming the Congress, never failed. The page's rows are the ones
  // read before the Congress ended (an unchanged page keeps the day its rows were first read), so only the build's day shows it.
  const last = T.house.at(-1);
  const after = later(1, `${last.end}T00:00:00.000Z`).slice(0, 10);
  const lag = checksOf(made({ day: after }))['internal.terms.cover'];
  assert.deepEqual([lag.status, lag.detail.includes(`The Congresses end with the ${ordinal(last.congress)} Congress, on ${last.end}, before the newest day of the data, ${after}: the saved copy of ${SOURCES.house_party_divisions.title} lists nothing after it yet`)], ['known', true]);
  assert.ok(Object.values(READ).every((d) => d < last.end), 'the pages were read before the Congress ended');
  // On the day it ends, it still covers the newest day.
  assert.equal(checksOf(made({ day: last.end }))['internal.terms.cover'].status, 'pass');

  // Party: a winner NARA does not name, or a vice president the Senate does not list, fails; an election not saved is not run.
  const dewey = structuredClone(NARA_FILES);
  dewey[1948].rows.find((r) => r.cells[0] === 'President').cells[1] = 'Thomas E. Dewey [R]';
  const wrong = checksOf(made({ nara: dewey }))['internal.terms.party'];
  assert.deepEqual([wrong.status, /truman-1949: NARA's page of the 1948 election names Thomas E\. Dewey \[R\] as President/.test(wrong.detail)], ['fail', true]);
  const noVp = checksOf(made(withRows('senate_vice_presidents', PAGES.senate_vice_presidents.filter((r) => !/Truman/.test(r.cells[0])))))['internal.terms.party'];
  assert.deepEqual([noVp.status, /truman-1945/.test(noVp.detail)], ['fail', true]);
  const { 1948: _, ...without1948 } = NARA_FILES;
  const unsaved = checksOf(made({ nara: without1948 }))['internal.terms.party'];
  assert.deepEqual([unsaved.status, /truman-1949/.test(unsaved.detail)], ['skipped', true]);
  assert.equal(made({ nara: without1948 }).terms.terms.find((t) => t.id === 'truman-1949').party, null);

  // The House's majority: a Congress with no party over half is known, by name.
  const tied = PAGES.house_party_divisions.map((r) => (r.cells[0].startsWith('80th') ? { ...r, cells: [r.cells[0], '435', '217', '217', 'Independent (1)', r.cells[5]] } : r));
  const majority = checksOf(made(withRows('house_party_divisions', tied)))['internal.house.majority'];
  assert.deepEqual([majority.status, /the 80th Congress \(435 seats: Democrats 217, Republicans 217\)/.test(majority.detail)], ['known', true]);

  // GPO's directory: a day it gives otherwise fails, naming it; without it, the check is not run.
  const gpo = PAGES.gpo_cdir_presidents.map((r) => (/Kennedy/.test(r.cells[0]) ? { ...r, cells: [r.cells[0], r.cells[1], 'Jan. 20, 1961-Nov. 23, 1963', r.cells[3]] } : r));
  const cdir = checksOf(made(), gpo)['cross_dataset.cdir.terms'];
  assert.deepEqual([cdir.status, /ended on 1963-11-22 \(House Historian\), 1963-11-23 \(GPO\)/.test(cdir.detail)], ['fail', true]);
  assert.equal(checksOf(made(), null)['cross_dataset.cdir.terms'].status, 'skipped');

  // While a page it needs is not saved, nothing is made, and every check says so.
  const missing = termsOf({ files: { ...FILES, senate_party_division: null }, nara: NARA_FILES, read: READ, day: READ_ON, paths: rawFile });
  assert.deepEqual([missing.terms, missing.missing], [null, ['senate_party_division']]);
  assert.ok(Object.values(checksOf(missing)).every((c) => c.status === 'skipped' && c.detail.includes(SOURCES.senate_party_division.title)));
});

test('a running presidency is split at an inauguration only when NARA\'s saved page names its president; otherwise its term ends there, and no term is made up', () => {
  // The presidency the House Historian's page shows in office, and the first inauguration after its start.
  const p = T.presidents.at(-1);
  assert.equal(p.end, null);
  let next = NARA_FIRST;
  while (inaugurationOf(next) <= p.start) next += 4;
  const inaugural = inaugurationOf(next), day = later(5, `${inaugural}T00:00:00.000Z`).slice(0, 10);
  const { [next]: _, ...withoutNext } = NARA_FILES;
  const nara = (cell) => ({ ...withoutNext, [next]: saved([{ cells: ['President', cell], text: `President | ${cell}`, footnotes: [] }], naraUrl(next)) });
  const own = `${p.name} [${p.party}]`;
  const ending = (built) => built.terms.terms.filter((t) => t.president === p.id);
  for (const [why, files, said] of [['not saved', withoutNext, `NARA's page of the ${next} election is not saved`], ['naming another', nara('Pat Q. Example [D]'), `NARA's page of the ${next} election names Pat Q. Example [D] as President`]]) {
    const built = made({ day, nara: files });
    const mine = ending(built);
    // No term begins at the inauguration: the last ends on it, and the president is still as the House Historian prints him.
    assert.deepEqual([mine.at(-1).end, mine.some((t) => t.start === inaugural), built.terms.terms.at(-1).end], [inaugural, false, inaugural], why);
    assert.deepEqual([built.terms.presidents.at(-1).end, built.terms.presidents.at(-1).how_ended], [null, null], why);
    const c = checksOf(built);
    assert.deepEqual([c['internal.terms.cover'].status, c['internal.terms.party'].status], ['known', 'pass'], why);
    assert.ok(c['internal.terms.cover'].detail.includes(`The terms end with ${mine.at(-1).id}, on ${inaugural}, before the newest day of the data, ${day}: its term ended at the inauguration after the ${next} election, as ${said}, and the House Historian's page lists ${p.name} as in office`), c['internal.terms.cover'].detail);
  }
  // NARA's page naming the president again: a term by election begins at the inauguration, with NARA's party.
  const again = made({ day, nara: nara(own) });
  const mine = ending(again);
  assert.deepEqual([mine.at(-1).start, mine.at(-1).end, mine.at(-1).by, mine.at(-1).election, mine.at(-1).party_from.row], [inaugural, null, 'election', next, own]);
  assert.match(mine.at(-1).split, new RegExp(`^Term split by OpenGov at the inauguration of .*, after the ${next} election \\(NARA\\)$`));
  const c = checksOf(again);
  // (The fixture's House page lists no Congress that far on, so the cover is known for the House only.)
  assert.deepEqual([c['internal.terms.party'].status, c['internal.terms.cover'].status, /The terms end/.test(c['internal.terms.cover'].detail)], ['pass', 'known', false]);
  // Before the inauguration nothing changes.
  assert.deepEqual(ending(made({ day: later(-1, `${inaugural}T00:00:00.000Z`).slice(0, 10), nara: withoutNext })).at(-1).end, null);
});

test('a weekly page is due a week after it was checked, and on the first run after a 3 January or an inauguration day', () => {
  const y = Number(NOW.slice(0, 4)) + 1, at = (d, t = '22:17') => `${d}T${t}:00.000Z`;
  // Every 3 January (a Congress or a session begins) and every inauguration day after an election year; a day counts once it has come.
  assert.deepEqual(turnsBetween(at(`${y - 1}-12-30`), at(`${y}-01-05`)), [`${y}-01-03`]);
  assert.deepEqual(turnsBetween(at(`${y}-01-03`, '00:30'), at(`${y}-01-04`)), []);
  let e = y;
  while (e % 4) e++;
  assert.deepEqual(turnsBetween(at(`${e + 1}-01-10`), at(`${e + 1}-01-25`)), [inaugurationOf(e)]);
  assert.deepEqual(turnsBetween(at(`${e + 2}-01-10`), at(`${e + 2}-01-25`)), []);
  // Checked a day before a 3 January: due on the day; checked on it, not due again until a week on.
  assert.equal(weeklyDue(at(`${y}-01-02`), at(`${y}-01-03`)), true);
  assert.equal(weeklyDue(at(`${y}-01-03`), at(`${y}-01-09`)), false);
  assert.equal(weeklyDue(at(`${y}-01-03`), at(`${y}-01-11`)), true);
  assert.equal(weeklyDue(at(`${e + 1}-01-19`), at(`${e + 1}-01-20`)), true);
  assert.equal(weeklyDue(null, NOW), true);
});

test('a page laid out another way is refused, never read wrong: no table, a wrong year, no interval tables', () => {
  assert.throws(() => readPage('house_presidents', '<html><body><p>Page moved</p></body></html>'), Refused);
  assert.throws(() => readPage(NARA, pageOf(NARA, ELECTIONS[1948], '1948'), '1952'), /not "1952 Electoral College Results"/);
  assert.throws(() => readPage('senate_party_division', pageOf('senate_party_division', PAGES.senate_party_division).replace(/<table>[\s\S]*?<\/table>/g, '')), /has no interval table/);
  assert.throws(() => readPage(CDIR, '<html><body><pre>Nothing</pre></body></html>'), Refused);
  // Days and dashes as the pages write them.
  assert.deepEqual([dayOf('Sept. 19, 1881'), dayOf('July   9, 1850'), serviceOf('Jan. 20, 2025–present'), decode('1925&#150;1929')], ['1881-09-19', '1850-07-09', { start: '2025-01-20', end: null }, '1925–1929']);
});

test('the elections asked for: every fourth year from 1932 whose inauguration day has come', () => {
  const years = naraYears(NOW);
  assert.equal(years[0], '1932');
  assert.ok(years.every((y, i) => !i || Number(y) - Number(years[i - 1]) === 4));
  assert.ok(inaugurationOf(Number(years.at(-1))) <= NOW.slice(0, 10) && inaugurationOf(Number(years.at(-1)) + 4) > NOW.slice(0, 10));
  assert.deepEqual([naraYears('2029-01-19T23:00:00Z').at(-1), naraYears('2029-01-20T00:30:00Z').at(-1)], ['2024', '2028']);
});

// ---- On the stand-in network (fetch-harness.mjs) ----

/** What each page has: the fixture's rows (NARA's by year). */
const FIXTURE = (src, key) => (src === NARA ? ELECTIONS[key] : PAGES[src]) ?? null;
const HOUSE = 'history.house.gov', SENATE = 'www.senate.gov';
const refPaths = () => [...WEEKLY, CDIR].map((s) => rawFile(s)).concat(Object.keys(ELECTIONS).map((y) => rawFile(NARA, y)));
/** A copy of the project whose pages of who held office are those of the fixture, saved by a first run at NOW. */
async function seeded() {
  const root = await copyOfSaved();
  await editManifest(root, (m) => { m.files = m.files.filter((f) => !REFERENCE_SOURCES.includes(f.source)); });
  for (const src of REFERENCE_SOURCES) {
    await rm(join(root, 'data/raw', src), { recursive: true, force: true });
    await rm(join(root, 'data/raw', `${src}.json`), { force: true });
  }
  const first = await run(root, { states: 'whole', reference: { rows: FIXTURE } });
  return { root, first };
}
/** Make the weekly pages due: last checked a day more than DUE_DAYS before NOW. */
const makeDue = (root) => editManifest(root, (m) => { for (const f of m.files.filter((x) => WEEKLY.includes(x.source))) f.checked_at = later(-(DUE_DAYS + 1), NOW); });
const shas = (root) => Object.fromEntries(refPaths().map((p) => [p, shaOf(root, p)]));
const lines = (r) => summaryOf(SAVED_CHECKS, r);
/** NARA's elections a run at `at` asks for that the fixture has no page of (none until the inauguration after its newest). */
const unpublishedAt = (at) => naraYears(at).filter((y) => !ELECTIONS[y]).length;
/** A made-up next Congress, on the House's page and the Senate's: [house row, senate row]. */
function nextCongress() {
  const last = PAGES.house_party_divisions.at(-1), n = Number(/^\d+/.exec(last.cells[0])[0]) + 1, year = Number(congressStart(n).slice(0, 4));
  const house = { cells: [`${ordinal(n)} (${year}–${year + 2})`, '435', '218', '216', 'Independent (1)', last.cells[5]], footnotes: [] };
  const senate = { cells: [`${ordinal(n)} Congress (1/3/${year} to 1/3/${year + 2})`, `1st session (1/3/${year}---)`, 'Democrats', 'Republicans', '', '50', '48', '2 Independents', '0', '100'], footnotes: [] };
  return { n, house: { ...house, text: house.cells.join(' | ') }, senate: { ...senate, text: senate.cells.join(' | ') } };
}

test('a first run saves the rows each page prints, never its HTML, records each file, and the build makes charts/terms.json from them', async () => {
  const { root, first } = await seeded();
  assert.deepEqual(first.changed.filter((c) => REFERENCE_SOURCES.includes(c.source)).map((c) => c.path).sort(), refPaths().filter((p) => !p.includes(`/${NARA}/`) || naraYears(NOW).includes(/(\d{4})\.json$/.exec(p)[1])).sort());
  for (const path of refPaths().filter((p) => first.manifest.files.some((f) => f.path === p))) {
    const file = await fileOf(root, path);
    assert.deepEqual(Object.keys(file), ['url', 'retrieved', 'sha256', 'http_last_modified', 'rows'], path);
    assert.match(file.sha256, /^[0-9a-f]{64}$/);
    assert.equal(file.retrieved, NOW);
    assert.ok(!/<table|<html|<tr/i.test(readFileSync(join(root, path), 'utf8')), path);
    assert.equal(entryOf(first.manifest, path).sha256, shaOf(root, path));
  }
  assert.deepEqual((await fileOf(root, rawFile('senate_party_division'))).rows, PAGES.senate_party_division);
  // Every page was asked for once, each with a time limit.
  assert.equal(first.reference.asked, WEEKLY.length + 1 + naraYears(NOW).length);
  const data = await compute(root);
  assert.ok(data.terms && data.terms.schema === 1 && data.terms.from === FROM);
  assert.equal(data.terms.through, NOW.slice(0, 10));
  // (The same as made from the fixture, but for the SHA-256 of the page as served.)
  const bare_ = (list) => list.map(({ sha256, ...x }) => x);
  assert.deepEqual([bare_(data.terms.senate), bare_(data.terms.house)], [bare_(T.senate), bare_(T.house)]);
  assert.ok(data.validations.filter((v) => /terms|house\.majority|cdir/.test(v.check_id)).every((v) => v.status !== 'fail'));
  await writeExport(root, data);
  const index = JSON.parse(readFileSync(join(root, 'data/export/index.json'), 'utf8'));
  assert.equal(index.files.terms, 'charts/terms.json');
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'data/export/charts/terms.json'), 'utf8')), data.terms);
  for (const p of [...data.terms.presidents.map((x) => x.dates.raw_path), ...data.terms.terms.map((t) => t.party_from?.raw_path).filter(Boolean)]) assert.ok(first.manifest.files.some((f) => f.path === p), p);

  // The next run asks for nothing of it: the weekly pages are not due, and NARA's and GPO's are saved.
  const next = await run(root, { states: 'whole', reference: { rows: FIXTURE } }, later(1, NOW));
  assert.equal(next.reference.asked, unpublishedAt(later(1, NOW)));
  assert.ok(refPaths().filter((p) => first.manifest.files.some((f) => f.path === p)).every((p) => next.kept.some((k) => k.path === p)));
  assert.match(lines(next).lines.join('\n'), /Not due: Party Division \(asked for weekly; last checked /);
});

test('a page whose rows are as saved keeps its file byte for byte, though the page itself differs every day', async () => {
  const { root } = await seeded();
  await makeDue(root);
  const before = shas(root);
  const r = await run(root, { states: 'whole', reference: { rows: FIXTURE, text: (src, key, html) => `${html}<!-- ${Math.random()} -->` } });
  assert.equal(r.reference.asked, WEEKLY.length + unpublishedAt(NOW));
  assert.deepEqual(shas(root), before);
  assert.deepEqual(r.changed.filter((c) => REFERENCE_SOURCES.includes(c.source)), []);
  for (const src of WEEKLY) assert.equal(entryOf(r.manifest, rawFile(src)).checked_at, NOW, src);
});

test('a made-up new Congress is saved, named in the run\'s summary as new, and does not fail the run', async () => {
  const { root } = await seeded();
  await makeDue(root);
  const { n, house, senate } = nextCongress();
  const rows = (src, key) => (src === 'house_party_divisions' ? [...PAGES[src], house] : src === 'senate_party_division' ? [...PAGES[src], senate] : FIXTURE(src, key));
  const r = await run(root, { states: 'whole', reference: { rows } });
  assert.deepEqual(r.changed.filter((c) => REFERENCE_SOURCES.includes(c.source)).map((c) => [c.source, c.kind]).sort(), [['house_party_divisions', 'revised'], ['senate_party_division', 'revised']]);
  assert.deepEqual(r.reference.new_rows.map((x) => [x.source, x.text]), [['house_party_divisions', house.text], ['senate_party_division', senate.text]]);
  const s = lines(r);
  assert.equal(s.failed, false);
  assert.ok(s.lines.includes(`  New on ${SOURCES.house_party_divisions.title}: ${house.text}. It is drawn from this run; check it.`));
  assert.ok(s.lines.includes(`  New on ${SOURCES.senate_party_division.title}: ${senate.text}. It is drawn from this run; check it.`));
  const data = await compute(root);
  assert.deepEqual([data.terms.house.at(-1).congress, data.terms.house.at(-1).party, data.terms.senate.at(-1).congress, data.terms.senate.at(-1).party], [n, 'D', n, 'D']);
});

/** A day as the House Historian prints it: "Apr. 12, 1945", "June 3, 2026". */
const houseDay = (d) => { const [y, m, dd] = d.split('-').map(Number); return `${['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'][m - 1]} ${dd}, ${y}`; };

test('a made-up new president, the vice president succeeding one who died in office, is saved, named in the summary, drawn by succession with the Senate\'s party, and does not fail the run', async () => {
  const { root } = await seeded();
  await makeDue(root);
  // The presidency in office on the fixture's page ends the day before this run, or before the next inauguration if that comes first.
  const rows = PAGES.house_presidents, last = rows.at(-1), span = serviceOf(bare(last, 3));
  assert.equal(span.end, null);
  let y = NARA_FIRST;
  while (inaugurationOf(y) <= span.start) y += 4;
  const ended = [later(-1, NOW).slice(0, 10), later(-1, `${inaugurationOf(y)}T00:00:00.000Z`).slice(0, 10)].sort()[0];
  assert.ok(ended > span.start);
  const died = rows.flatMap((r) => r.footnotes).find((f) => /^Died in office/.test(f.text ?? ''));
  const shown = last.text.split(' | ');
  const closed = { cells: [last.cells[0], `${last.cells[1]}${died.mark}`, last.cells[2], last.cells[3].replace(/present$/, houseDay(ended)), last.cells[4]], text: [shown[0], `${shown[1]}${superscript(died.mark)}`, shown[2], shown[3].replace(/present$/, houseDay(ended)), shown[4]].join(' | '), footnotes: [{ mark: died.mark, cell: 1, text: died.text }] };
  // The vice president of that presidency, numbered next, in office from that day.
  const n = Number(/^\d+/.exec(last.cells[0])[0]) + 1, vp = bare(last, 2);
  const cells = [`${n}.`, vp, '', `${houseDay(ended)}–present`, last.cells[4]];
  const sworn = { cells, text: cells.join(' | '), footnotes: [] };
  const house = [...rows.slice(0, -1), closed, sworn];
  const r = await run(root, { states: 'whole', reference: { rows: (src, key) => (src === 'house_presidents' ? house : FIXTURE(src, key)) } });
  assert.deepEqual(r.problems.filter((p) => REFERENCE_SOURCES.includes(p.source)), []);
  assert.deepEqual(r.changed.filter((c) => REFERENCE_SOURCES.includes(c.source)).map((c) => [c.source, c.kind]), [['house_presidents', 'revised']]);
  const s = lines(r);
  assert.equal(s.failed, false);
  for (const row of [closed, sworn]) assert.ok(s.lines.includes(`  New on ${SOURCES.house_presidents.title}: ${row.text}. It is drawn from this run; check it.`), row.text);
  const data = await compute(root);
  const [was, now] = data.terms.presidents.slice(-2);
  assert.deepEqual([was.end, was.how_ended, was.dates.footnote], [ended, 'died', died.text]);
  assert.deepEqual([now.n, now.start, now.end, now.how_ended], [n, ended, null, null]);
  // Its term is by succession, its party the Senate's for that vice president, with the row it is read from.
  const vpRow = PAGES.senate_vice_presidents.find((v) => surnameOf(bare(v, 0)) === surnameOf(vp) && surnameOf(bare(v, 2)) === was.short);
  const term = data.terms.terms.at(-1);
  assert.deepEqual([term.president, term.start, term.end, term.by, term.election, term.party_from.source, term.party_from.row, term.party_name], [now.id, ended, null, 'succession', null, 'senate_vice_presidents', vpRow.text, vpRow.cells[1]]);
  assert.equal(data.terms.terms.filter((t) => t.president === was.id).at(-1).end, ended);
  assert.deepEqual(data.validations.filter((v) => /terms|house\.majority|cdir/.test(v.check_id)).map((v) => [v.check_id, v.status]).filter(([, st]) => st === 'fail'), []);
  assert.equal(data.validations.find((v) => v.check_id === 'internal.terms.party').status, 'pass');
});

test('the weekly pages are asked for on the first run after a 3 January or an inauguration day, though checked less than a week before', async () => {
  const { root } = await seeded();
  // The next day of change after NOW, and a run on it and one the day before, each two days after the pages were last checked.
  const turn = turnsBetween(NOW, later(800, NOW))[0];
  const asked = async (at) => {
    await editManifest(root, (m) => {
      for (const f of m.files) {
        if (WEEKLY.includes(f.source)) f.checked_at = later(-2, at);
        // (Nothing of USAspending detail is due, so no year of it is downloaded and the pages do not wait.)
        if (['usaspending_explorer', 'usaspending_state_detail'].includes(f.source)) f.checked_at = later(-1, at);
      }
    });
    const net = { states: 'whole', reference: { rows: FIXTURE } };
    const r = await run(root, net, at);
    assert.deepEqual(r.reference.waiting, [], at);
    return [...new Set(net.asked.reference.filter((a) => a.source !== NARA && a.source !== CDIR).map((a) => a.source))];
  };
  assert.deepEqual(await asked(`${later(-1, `${turn}T00:00:00.000Z`).slice(0, 10)}T22:17:00.000Z`), []);
  assert.deepEqual(await asked(`${turn}T22:17:00.000Z`), WEEKLY);
});

test('with both hosts unreachable the run completes: each host is tried twice, with a time limit, then not asked again; the saved rows stand, and it is reported', async () => {
  assert.deepEqual([TIMEOUT, TRIES], [20_000, 2]);
  const { root } = await seeded();
  await makeDue(root);
  const before = shas(root), entries = await manifestOf(root);
  for (const how of ['down', 'hang']) {
    const net = { states: 'whole', reference: { rows: FIXTURE, [how]: (host) => [HOUSE, SENATE].includes(host) } };
    const r = await run(root, net);
    assert.deepEqual(r.problems.filter((p) => REFERENCE_SOURCES.includes(p.source)).map((p) => [p.source, p.kept_previous, p.refused_since ?? null]), WEEKLY.map((s) => [s, true, null]), how);
    for (const host of [HOUSE, SENATE]) {
      const asked = net.asked.reference.filter((a) => a.host === host);
      assert.equal(asked.length, TRIES, `${how}: ${host}`);
      assert.ok(asked.every((a) => a.limited), `${how}: ${host}`);
    }
    assert.ok(r.problems.some((p) => p.message === `not asked for, because ${HOUSE} had not answered earlier in this run`));
    assert.ok(r.problems.some((p) => p.source === 'house_presidents' && / failed after 2 attempts: /.test(p.message)));
    assert.deepEqual(shas(root), before);
    for (const src of WEEKLY) assert.deepEqual(entryOf(r.manifest, rawFile(src)), entryOf(entries, rawFile(src)), `${how}: ${src}`);
    const s = lines(r);
    assert.equal(s.failed, false);
    assert.match(s.lines.join('\n'), new RegExp(`Could not be refreshed: ${SOURCES.house_presidents.title}`));
    assert.match(s.lines.join('\n'), /The copy saved earlier is still used, so the site shows what it showed before\./);
  }
});

test('a refused page does not fail the run, not even when it is refused again in the next', async () => {
  const { root } = await seeded();
  await makeDue(root);
  const before = shas(root);
  const net = { states: 'whole', reference: { rows: FIXTURE, text: (src, key, html) => (src === 'senate_party_division' ? html.replace(/<table>[\s\S]*?<\/table>/g, '') : html) } };
  const one = await run(root, net);
  const two = await run(root, net, later(1, NOW));
  for (const r of [one, two]) {
    const p = r.problems.filter((x) => REFERENCE_SOURCES.includes(x.source));
    assert.deepEqual(p.map((x) => [x.source, x.kept_previous, x.refused_since]), [['senate_party_division', true, NOW]]);
    assert.match(p[0].message, /has no interval table\. The page is not read as it was, so its rows are not saved/);
  }
  const s = lines(two);
  assert.equal(s.failed, false);
  assert.match(s.lines.join('\n'), /refused in the run before as well \(first refused [\d-]+\)\. Look at the page: until its rows can be read again, the saved rows stand\. This does not fail the run\./);
  assert.deepEqual(shas(root), before);
});

test('a page that has lost a row of its saved copy, or more than half its rows, is refused, and the saved copy stands', async () => {
  const { root } = await seeded();
  await makeDue(root);
  const before = shas(root);
  // (A vice president from before Roosevelt's time: no term needs the row, so only the saved copy shows it is gone.)
  const lost = PAGES.senate_vice_presidents[0];
  const rows = (src, key) => (src === 'senate_vice_presidents' ? PAGES[src].slice(1) : src === 'house_party_divisions' ? PAGES[src].slice(0, Math.floor(PAGES[src].length / 3)) : FIXTURE(src, key));
  const r = await run(root, { states: 'whole', reference: { rows } });
  const p = Object.fromEntries(r.problems.filter((x) => REFERENCE_SOURCES.includes(x.source)).map((x) => [x.source, x]));
  assert.deepEqual(Object.keys(p).sort(), ['house_party_divisions', 'senate_vice_presidents']);
  assert.match(p.senate_vice_presidents.message, new RegExp(`the page lacks 1 row that the saved copy, data/raw/senate_vice_presidents\\.json, has \\(${lost.cells[0]} with ${lost.cells[2]}\\)`));
  assert.match(p.house_party_divisions.message, /Fewer than half is taken for a cut-off or changed page, so the saved copy is kept/);
  assert.ok(Object.values(p).every((x) => x.kept_previous && x.refused_since === NOW));
  assert.deepEqual(shas(root), before);
  assert.equal(lines(r).failed, false);
});

test('rows that would leave a gap in the terms are refused with every page that changed in the run, and the saved copies stand', async () => {
  const { root } = await seeded();
  await makeDue(root);
  const before = shas(root);
  const moved = (rows) => rows.map((r) => (/^Apr\. 12, 1945/.test(r.cells[3]) ? { ...r, cells: r.cells.map((c, i) => (i === 3 ? c.replace('Apr. 12, 1945', 'Apr. 20, 1945') : c)), text: r.text.replace('Apr. 12, 1945', 'Apr. 20, 1945') } : r));
  // (A next Congress on the House's page, which alone would be saved, is refused with it.)
  const { house } = nextCongress();
  const rows = (src, key) => (src === 'house_presidents' ? moved(PAGES[src]) : src === 'house_party_divisions' ? [...PAGES[src], house] : FIXTURE(src, key));
  const r = await run(root, { states: 'whole', reference: { rows } });
  const p = r.problems.filter((x) => REFERENCE_SOURCES.includes(x.source));
  assert.deepEqual(p.map((x) => x.source), ['house_presidents', 'house_party_divisions']);
  assert.ok(p.every((x) => /the terms, the Senate's majority periods and the Congresses each run from 1933-03-04 to the newest day, with no gap and no overlap no longer holds: The terms: a gap from 1945-04-12 \(end of roosevelt-1945\) to 1945-04-20/.test(x.message) && x.kept_previous), JSON.stringify(p));
  assert.deepEqual(shas(root), before);
  assert.equal(lines(r).failed, false);
});

test('the weekly pages are not asked for in a run that downloads a year of USAspending detail again; they are in the next run that does not', async () => {
  const { root } = await seeded();
  await makeDue(root);
  // A week on, the newest years of USAspending detail are downloaded again: the weekly pages wait.
  const week = { states: 'whole', reference: { rows: FIXTURE } };
  const r = await run(root, week, later(8));
  assert.ok(week.asked.explorer.length > 100, 'USAspending detail was downloaded');
  assert.deepEqual(week.asked.reference.filter((a) => a.source !== NARA || ELECTIONS[a.key]), []);
  assert.deepEqual(r.reference.waiting, WEEKLY);
  assert.ok(WEEKLY.every((src) => r.kept.some((k) => k.source === src)));
  assert.ok(lines(r).lines.some((l) => l.startsWith('  Not asked for in this run: ') && l.includes('this run downloads a year of USAspending detail, so they wait for the next run.')));
  // The day after, nothing of USAspending is due: they are asked for.
  // (An older year of it may be compared with the source, about 22 requests; that is not a download, and finds it unchanged.)
  const day = { states: 'whole', reference: { rows: FIXTURE } };
  const next = await run(root, day, later(9));
  assert.ok(next.compared.every((c) => c.same && !c.downloaded));
  assert.deepEqual([...new Set(day.asked.reference.filter((a) => a.source !== NARA).map((a) => a.source))], WEEKLY);
  assert.deepEqual(next.reference.waiting, []);
});

test('an election NARA has no page of yet is not published, not a problem, and is asked for again in the next run', async () => {
  const { root } = await seeded();
  const year = naraYears(NOW).filter((y) => ELECTIONS[y]).at(-1);
  await editManifest(root, (m) => { m.files = m.files.filter((f) => f.path !== rawFile(NARA, year)); });
  await rm(join(root, rawFile(NARA, year)), { force: true });
  const gone = { states: 'whole', reference: { rows: (src, key) => (src === NARA && key === year ? null : FIXTURE(src, key)) } };
  const r = await run(root, gone);
  assert.deepEqual(gone.asked.reference.filter((a) => ELECTIONS[a.key] || !a.key).map((a) => [a.source, a.key]), [[NARA, year]]);
  assert.ok(r.unpublished.some((u) => u.source === NARA && u.record_date === year));
  assert.deepEqual(r.problems.filter((p) => REFERENCE_SOURCES.includes(p.source)), []);
  assert.ok(lines(r).lines.includes(`  Not published yet: ${SOURCES[NARA].title} of the ${year} election (${naraUrl(year)}). Nothing is saved for it; it is asked for again in the next run.`));
  const back = { states: 'whole', reference: { rows: FIXTURE } };
  const again = await run(root, back, later(1, NOW));
  assert.deepEqual(back.asked.reference.filter((a) => ELECTIONS[a.key] || !a.key).map((a) => [a.source, a.key]), [[NARA, year]]);
  assert.ok(again.changed.some((c) => c.path === rawFile(NARA, year) && c.kind === 'new'));
});

test('newRows names the rows a page has that its saved copy did not', () => {
  const rows = PAGES.house_party_divisions;
  assert.deepEqual(newRows(rows.slice(0, -1), rows), [rows.at(-1)]);
  assert.deepEqual(newRows(rows, rows), []);
});

test('askPage gives up on a page after its time limit, tries it twice, and does not ask again for one that is not there (HTTP 404)', async () => {
  const real = globalThis.fetch;
  const seen = [];
  try {
    globalThis.fetch = async (url, init) => { seen.push(init.signal instanceof AbortSignal); throw new DOMException('The operation was aborted due to timeout', 'TimeoutError'); };
    await assert.rejects(askPage('https://history.house.gov/x/'), / failed after 2 attempts: The operation was aborted due to timeout/);
    assert.deepEqual(seen, [true, true]);
    seen.length = 0;
    globalThis.fetch = async (url, init) => { seen.push(init.signal instanceof AbortSignal); return new Response('gone', { status: 404 }); };
    await assert.rejects(askPage('https://www.archives.gov/electoral-college/2028'), (err) => err.final === true && /HTTP 404/.test(err.message));
    assert.deepEqual(seen, [true]);
  } finally {
    globalThis.fetch = real;
  }
});
