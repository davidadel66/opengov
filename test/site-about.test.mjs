// The About tab (web/about-views.js): every source of index.json under its role, the checks bar against the counts it
// is drawn from, the ways of showing amounts, and the words about FRED, which follow the data. Pure; the page that draws
// it is checked in test/site-page.test.mjs. Nothing here expects a particular count, date or source from the saved
// data: what About says is compared with index.json, and the cases the data may not hold are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { aboutView, sourceGroups, checksBar, fredWords, aboutDetails, usedWithoutCharts, ROLES, STATUSES, REPO } from '../web/about-views.js';
import { methodWords } from '../web/perspective.js';
import { day } from '../web/lib.js';

const at = (path) => new URL(`../data/export/${path}`, import.meta.url);
const read = (path) => JSON.parse(readFileSync(at(path), 'utf8'));
const index = read('index.json');
const P = index.files?.perspective && existsSync(at(index.files.perspective)) ? read(index.files.perspective) : null;

/** An index with one source of every role, one role About does not know, and made-up counts. */
const madeUp = () => ({
  data_changed_at: '2031-03-04T05:06:07.000Z',
  validation_summary: { pass: 7, fail: 1, revised: 2, known: 3, skipped: 5, odd: 4 },
  sources: Object.fromEntries([...ROLES.map(([role]) => role), 'other'].map((role, i) => [`s${i}`, { role, publisher: `Publisher ${i}`, title: `Title ${i}`, dataset_page: `https://example.invalid/${i}`, cadence: 'monthly', used_for: `Use ${i}.` }])),
});

test('every source of index.json is listed once, under its own role, in the order of the roles, with its publisher, title, page, cadence and use', () => {
  for (const [where, ix] of [['as saved', index], ['made up', madeUp()]]) {
    const groups = sourceGroups(ix, { charts: true }), listed = groups.flatMap((g) => g.sources.map((x) => [x.key, g.role]));
    assert.deepEqual(listed.map(([key]) => key).sort(), Object.keys(ix.sources).sort(), `${where}: a source is missing or listed twice`);
    for (const [key, role] of listed) assert.equal(role, ix.sources[key].role, `${where}: ${key} is listed under ${role}`);
    // The roles in their order, each once, a role About does not know last under its own name.
    const order = ROLES.map(([role]) => role);
    const known = groups.map((g) => g.role).filter((r) => order.includes(r));
    assert.deepEqual(known, order.filter((r) => known.includes(r)), where);
    assert.ok(groups.every((g, i) => order.includes(g.role) || groups.slice(i).every((x) => !order.includes(x.role))), `${where}: a role About does not know is not last`);
    for (const g of groups) for (const x of g.sources) {
      const s = ix.sources[x.key];
      assert.deepEqual([x.publisher, x.title, x.url, x.cadence, x.used_for], [s.publisher, s.title, s.dataset_page ?? s.url ?? null, s.cadence ?? null, s.used_for ?? null], `${where}: ${x.key}`);
    }
  }
  // The roles in the spec's order, every one the export may give a source: `reference` (who held office and when, drawn
  // beside a chart) is listed under its own words, never its raw name, before any source has it.
  assert.deepEqual(ROLES.map(([role]) => role), ['primary', 'supplementary', 'context', 'projection', 'series', 'reference', 'validation']);
  assert.deepEqual(ROLES.find(([role]) => role === 'reference'), ['reference', 'Reference', 'who held office and when, drawn beside a chart; never added, converted or checked against a figure']);
  assert.deepEqual(sourceGroups(madeUp(), { charts: true }).map((g) => [g.role, g.label]), [...ROLES.map(([role, label]) => [role, label]), ['other', 'other']]);
});

test('while the Charts tab is not offered, About names no Charts tab: a source only it would show (role series) is left out, unless what is left of its use is a cross-check, which is listed under Validation; no source\'s use mentions the tab; every other source is still listed', () => {
  const charty = { ...madeUp(), sources: { ...madeUp().sources,
    t1: { role: 'primary', publisher: 'P', title: 'T1', used_for: 'Money month by month, on the Charts tab: each month as printed. Also the latest revised totals, and a cross-check.' },
    v1: { role: 'validation', publisher: 'P', title: 'V1', used_for: 'Cross-checks every month against BLS, which publishes it; and the CPI-U line on the Charts tab. One saved file per decade.' },
    v2: { role: 'validation', publisher: 'P', title: 'V2', used_for: 'A line on the Charts tab.' },
    c1: { role: 'series', publisher: 'P', title: 'C1 releases, series for the Charts tab', used_for: 'Lines of their own on the Charts tab, as published. Its yields are kept only to cross-check Treasury\'s. One saved file per release.' },
    c2: { role: 'series', publisher: 'P', title: 'C2', used_for: 'Lines of their own on the Charts tab; never used to cross-check. One saved file per release.' } } };
  // A series source that also cross-checks: what is left of its use once the Charts tab is not named.
  const checks = (ix, k) => ix.sources[k].role === 'series' && /cross-check/i.test(usedWithoutCharts(ix.sources[k].used_for) ?? '');
  for (const [where, ix] of [['as saved', index], ['made up', charty]]) {
    const groups = sourceGroups(ix), keys = groups.flatMap((g) => g.sources.map((x) => x.key));
    assert.deepEqual(keys.sort(), Object.keys(ix.sources).filter((k) => ix.sources[k].role !== 'series' || checks(ix, k)).sort(), `${where}: a source is missing, or one only Charts shows is listed`);
    assert.ok(!groups.some((g) => g.role === 'series'), `${where}: the series group is listed`);
    for (const k of Object.keys(ix.sources).filter((x) => checks(ix, x))) assert.equal(groups.find((g) => g.sources.some((x) => x.key === k))?.role, 'validation', `${where}: ${k} is not listed under Validation`);
    for (const x of groups.flatMap((g) => g.sources)) assert.doesNotMatch(`${x.title} ${x.used_for ?? ''}`, /Charts/, `${where}: ${x.key}`);
    // The whole tab, its words drawn as About draws them: no Charts tab anywhere.
    const m = aboutView(ix, P, { charts: false });
    assert.doesNotMatch(JSON.stringify([m.read, m.modes, m.modesNote, m.groups, m.details]), /Charts tab|on the Charts\b/, where);
    // With the Charts tab offered, everything is listed as published, each under its own role.
    assert.deepEqual(sourceGroups(ix, { charts: true }).flatMap((g) => g.sources.map((x) => [x.key, x.used_for, g.role])).sort(), Object.entries(ix.sources).map(([k, x]) => [k, x.used_for ?? null, x.role]).sort(), where);
  }
  // The words: a sentence about the tab goes; a last clause about it is cut from its sentence; a sentence left first that began "Also" loses the word.
  const by = Object.fromEntries(sourceGroups(charty).flatMap((g) => g.sources.map((x) => [x.key, x.used_for])));
  assert.equal(sourceGroups(charty).flatMap((g) => g.sources).find((x) => x.key === 'c1').title, 'C1 releases');
  assert.deepEqual([by.t1, by.v1, by.v2, by.c1, 'c2' in by], ['The latest revised totals, and a cross-check.', 'Cross-checks every month against BLS, which publishes it. One saved file per decade.', null, 'Its yields are kept only to cross-check Treasury\'s. One saved file per release.', false]);
  assert.equal(usedWithoutCharts('Nothing about it.'), 'Nothing about it.');
  assert.equal(usedWithoutCharts(null), null);
});

test('every sentence About shows of a source (its title, how often it is asked for, what it is used for) is 25 words or fewer, with the Charts tab offered and without it', () => {
  // The same rule as the page's (test/site-page.test.mjs `overlong`): a sentence ends at . ! or ? before a space; a word has a
  // letter or a digit.
  const overlong = (run) => String(run ?? '').split(/(?<=[.!?][”"’)]?)\s+/).filter((s) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length > 25);
  const problems = [];
  for (const charts of [true, false]) {
    for (const x of sourceGroups(index, { charts }).flatMap((g) => g.sources)) {
      for (const field of ['title', 'cadence', 'used_for']) for (const sentence of overlong(x[field])) problems.push(`${x.key} ${field}${charts ? '' : ' (no Charts tab)'}: “${sentence}”`);
    }
  }
  assert.deepEqual(problems, []);
  // The rule itself: 26 words is one too many, and a full stop inside "H.15" or "1,000" ends no sentence.
  assert.equal(overlong(`${'word '.repeat(25).trim()}.`).length, 0);
  assert.equal(overlong(`${'word '.repeat(26).trim()}.`).length, 1);
  assert.equal(overlong(`H.15 ${'word '.repeat(24).trim()}.`).length, 0);
});

test('the checks bar: one part per status with its count, adding up to every check, in the order of the statuses', () => {
  for (const [where, summary] of [['as saved', index.validation_summary], ['made up', madeUp().validation_summary]]) {
    const bar = checksBar(summary), counts = Object.values(summary);
    assert.equal(bar.total, counts.reduce((a, b) => a + b, 0), where);
    assert.deepEqual(Object.fromEntries(bar.parts.map((x) => [x.status, x.count])), summary, where);
    assert.ok(Math.abs(bar.parts.reduce((t, x) => t + x.share, 0) - 1) < 1e-9, `${where}: the parts do not fill the bar`);
    const order = STATUSES.map(([s]) => s).filter((s) => s in summary);
    assert.deepEqual(bar.parts.map((x) => x.status).slice(0, order.length), order, where);
    for (const x of bar.parts) assert.equal(Boolean(x.means), STATUSES.some(([s]) => s === x.status), `${where}: ${x.status}`);
  }
  assert.deepEqual(checksBar(null), { total: 0, parts: [] });
});

test('the whole tab: the ways of showing amounts are web/perspective.js\'s, the day the data changed is index.json\'s, and the code is linked', () => {
  const m = aboutView(index, P);
  assert.deepEqual(m.modes, methodWords(P));
  assert.equal(m.changed, day(index.data_changed_at.slice(0, 10)));
  assert.equal(m.repo, REPO);
  assert.match(m.repo, /^https:\/\/github\.com\//);
  // How to read: an underlined amount, a branch, an ⓘ, a tag (a pill), a calculated number.
  assert.deepEqual(m.read.map((x) => /^(An underlined amount|A branch marked ›|An ⓘ|A pill is a tag|A number OpenGov works out)/.exec(x)?.[1]), ['An underlined amount', 'A branch marked ›', 'An ⓘ', 'A pill is a tag', 'A number OpenGov works out']);
  assert.equal(m.independent, 'OpenGov is independent and not affiliated with the U.S. government.');
  assert.deepEqual(m.groups, sourceGroups(index));
  assert.deepEqual(aboutView(index, P, { charts: true }).groups, sourceGroups(index, { charts: true }));
  assert.deepEqual(m.checks, checksBar(index.validation_summary));
  // The sections behind a disclosure, in the spec's order, each with words; none gives a figure a refresh could change.
  assert.deepEqual(m.details.map((d) => d.title), ['Three measures of the debt', 'Two measures of spending', 'Fiscal years and the transition quarter', 'Revisions', 'Projections and requests', 'What the checks prove', 'FRED']);
  for (const d of aboutDetails(index, P)) {
    assert.ok(d.paras.length && d.paras.every((x) => x.length > 20), d.title);
    for (const x of d.paras) assert.doesNotMatch(x, /\$\s?\d|\d+(\.\d+)?%|\b(19|20)\d\d-\d\d/, `${d.title}: “${x}”`);
  }
  // Without perspective.json, Dollars alone.
  assert.deepEqual(aboutView(index, null).modes.map((x) => x.mode), ['dollars']);
  // How each way of showing amounts works is in view on the tab (S9): no sentence of it runs past 25 words.
  for (const x of m.modes) for (const sentence of x.words.split(/(?<=[.!?][”"’)]?)\s+/)) assert.ok(sentence.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length <= 25, `${x.mode}: “${sentence}”`);
});

test('the FRED section follows the data: the price index only while FRED republishes the copy read, the cross-checks only while index.json lists FRED series, the Charts links only with the Charts tab', () => {
  const cpi = (c) => ({ sources: { cpi: { bls_series: 'CUUR0000SA0', ...c } } });
  const fred = { sources: { fred_FYFR: { role: 'validation', publisher: 'Federal Reserve Bank of St. Louis (FRED)', series: 'FYFR' }, fred_GFDEBTN: { role: 'validation', publisher: 'Federal Reserve Bank of St. Louis (FRED)' }, bls_cpi: { role: 'context', publisher: 'U.S. Bureau of Labor Statistics' } } };
  const words = (ix, p, opts) => fredWords(ix, p, opts).join(' ');
  assert.match(words({ sources: {} }, cpi({ source: 'fred_CPIAUCNS' })), /read from FRED's copy of it \(series CPIAUCNS\)/);
  assert.match(words({ sources: {} }, cpi({ publisher: 'U.S. Bureau of Labor Statistics', republished_by: { name: 'FRED', series: 'CPIAUCNS' } })), /is the U\.S\. Bureau of Labor Statistics' series CUUR0000SA0, read from FRED's copy/);
  assert.doesNotMatch(words(fred, cpi({ source: 'bls_cpi', republished_by: null })), /price index/);
  assert.match(words(fred, cpi({ republished_by: null })), /^FRED's series FYFR, GFDEBTN are used only to cross-check Treasury's figures, never shown\.$/);
  assert.equal(words({ sources: {} }, cpi({ republished_by: null })), 'OpenGov reads no data from FRED.');
  assert.match(words({ sources: {} }, cpi({ republished_by: null }), { charts: true }), /^Charts take each series from the agency that publishes it; each links FRED's copy for reference\.$/);
  // As the data stands, the section names what the saved files say.
  const said = words(index, P);
  const republished = P?.sources?.cpi?.republished_by !== undefined ? Boolean(P?.sources?.cpi?.republished_by) : /^fred_/.test(P?.sources?.cpi?.source ?? '');
  assert.equal(/price index/.test(said), republished, said);
  assert.equal(/cross-check/.test(said), Object.entries(index.sources).some(([key, s]) => /^fred_/.test(key) && s.role === 'validation'), said);
});
