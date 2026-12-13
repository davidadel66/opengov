// The page's address (web/route.js): what parseRoute reads from `#/<tab>?<key>=<value>&…`, what formatRoute writes,
// the old anchors, and which changes are a step in the browser's history. Pure: a made-up index, no page.
// That the page opens each address, keeps it up to date and follows Back and Forward is checked in test/site-page.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TABS, DEFAULTS, LEGACY, MAX_SERIES, keysOf, parseRoute, formatRoute, navKind } from '../web/route.js';

const index = { default_fiscal_year: 2030, fiscal_years: [2027, 2028, 2029, 2030, 2031].map((fy) => ({ fiscal_year: fy })), files: {} };
// The site's tabs with Charts shown, for the keys that only Charts has.
const ALL = TABS.map((t) => t.key);
const YEAR_TABS = TABS.filter((t) => t.year).map((t) => t.key);
/** Every value each key takes other than its default, as the address writes it. */
const OTHER = { fy: ['2027', '2031'], show: ['share', 'real', 'per_person'], group: ['agency'], measure: ['committed'], range: ['1940'], at: ['function.medicare', 'function.medicare/a%2Fb%20c'], fund: ['oasi', 'di', 'hi', 'smi'], map: ['per_person'], view: ['ranked'], st: ['CA', 'DC'], s: ['debt.public_budget', 'receipts,outlays,mts.balance,yield_10y', ',yield_10y', 'a,,b', ''], t: ['index', 'yoy'], from: ['1940'], to: ['2036'], cbo: ['1', '0'], tbl: ['1'], notes: ['open'] };

test('every tab and every key: what formatRoute writes, parseRoute reads back, and formatRoute writes again the same', () => {
  let n = 0;
  for (const tab of ALL) {
    const keys = keysOf(tab);
    // Each key alone at each value, then every key at once.
    const cases = keys.flatMap((k) => (OTHER[k] ?? []).map((v) => ({ [k]: v })));
    cases.push(Object.fromEntries(keys.map((k) => [k, OTHER[k][0]])));
    for (const asked of cases) {
      const query = keys.filter((k) => k in asked || (k === 'fy' && YEAR_TABS.includes(tab))).map((k) => `${k}=${asked[k] ?? index.default_fiscal_year}`);
      const hash = `#/${tab}${query.length ? `?${query.join('&')}` : ''}`;
      const r = parseRoute(hash, index, ALL);
      assert.deepEqual([r.tab, r.dropped], [tab, []], hash);
      assert.equal(formatRoute(r, index), hash, `${hash} does not come back the same`);
      n++;
    }
  }
  assert.ok(n > 40, `only ${n} addresses were tried`);
  // The values read: a path of ids, each decoded; the series of Charts as a list.
  assert.deepEqual(parseRoute('#/overview?fy=2030&at=function.medicare/a%2Fb%20c', index).at, ['function.medicare', 'a/b c']);
  assert.deepEqual(parseRoute('#/charts?s=receipts,outlays', index, ALL).s, ['receipts', 'outlays']);
  assert.equal(parseRoute('#/debt?fy=2028', index).fy, 2028);
});

test('a key at its default is left out of the address, except the year on a tab that shows one; a tab that shows no year has none', () => {
  for (const tab of ALL) {
    const hash = formatRoute({ ...DEFAULTS, tab, fy: 2030 }, index);
    assert.equal(hash, YEAR_TABS.includes(tab) ? `#/${tab}?fy=2030` : `#/${tab}`, tab);
  }
  // The year is written even when it is the default: a shared link keeps its year after the default moves on.
  assert.equal(formatRoute({ ...DEFAULTS, tab: 'states', fy: 2030, map: 'per_person', st: 'CA' }, index), '#/states?fy=2030&map=per_person&st=CA');
  // With no year given, a year tab is the index's default year; a key of another tab is not written.
  assert.equal(formatRoute({ ...DEFAULTS, tab: 'debt', fy: null, group: 'agency', show: 'share' }, index), '#/debt?fy=2030&show=share');
  // Every key filled when the address says nothing.
  assert.deepEqual(parseRoute('#/overview', index), { ...DEFAULTS, at: [], s: null, fy: 2030, dropped: [], said: [] });
  assert.deepEqual(parseRoute('#/about', index), { ...DEFAULTS, at: [], s: null, tab: 'about', fy: null, dropped: [], said: [] });
  // Keys are written in one order, whatever order they were read in.
  assert.equal(formatRoute(parseRoute('#/overview?range=1940&group=agency&show=real&fy=2029', index), index), '#/overview?fy=2029&show=real&group=agency&range=1940');
});

test('an unknown tab, a tab not shown, an unknown key or value, or a key of another tab falls back to its default and is named in `dropped`', () => {
  const cases = [
    ['#/nowhere', 'overview', { tab: 'overview' }, ['nowhere']],
    ['#/charts', 'overview', {}, ['charts']], // Charts is not shown while index.json names no catalog
    ['#/overview?fy=1999', 'overview', { fy: 2030 }, ['fy=1999']],
    ['#/overview?fy=twenty', 'overview', { fy: 2030 }, ['fy=twenty']],
    ['#/overview?show=sideways&group=agency', 'overview', { show: 'dollars', group: 'agency' }, ['show=sideways']],
    ['#/debt?fy=2028&group=agency', 'debt', { fy: 2028, group: 'purpose' }, ['group=agency']],
    ['#/trust-funds?fund=xyz', 'trust-funds', { fund: null }, ['fund=xyz']],
    ['#/states?st=california&view=list', 'states', { st: null, view: 'map' }, ['st=california', 'view=list']],
    ['#/overview?colour=red&notes=all', 'overview', { notes: null }, ['colour=red', 'notes=all']],
    ['#/overview?show=&at=', 'overview', { show: 'dollars', at: [] }, ['show', 'at']],
    ['#/overview?at=%E0%A4%A', 'overview', { at: [] }, ['at']],
  ];
  for (const [hash, tab, values, dropped] of cases) {
    const r = parseRoute(hash, index);
    assert.equal(r.tab, tab, hash);
    for (const [k, v] of Object.entries(values)) assert.deepEqual(r[k], v, `${hash}: ${k}`);
    assert.deepEqual(r.dropped, dropped, hash);
  }
  // With its catalog named, Charts is shown by default.
  assert.deepEqual([parseRoute('#/charts', { ...index, files: { charts: 'charts/catalog.json' } }).tab, parseRoute('#/charts', { ...index, files: { charts: 'charts/catalog.json' } }).dropped], ['charts', []]);
  // A key of Charts is read on Charts once the site shows it, and at most MAX_SERIES series are.
  assert.deepEqual(parseRoute('#/charts?s=a,b,c,d', index, ALL).s, ['a', 'b', 'c', 'd']);
  assert.equal(parseRoute('#/charts?s=a,b,c,d', index, ALL).over, undefined);
  // More: the first MAX_SERIES are kept, and the rest are named apart (they may well be in the data), not dropped.
  const more = parseRoute(`#/charts?s=${Array.from({ length: MAX_SERIES + 2 }, (_, i) => `s${i}`).join(',')}`, index, ALL);
  assert.deepEqual([more.s, more.over, more.dropped, more.said], [Array.from({ length: MAX_SERIES }, (_, i) => `s${i}`), [`s${MAX_SERIES}`, `s${MAX_SERIES + 1}`], [], [`Up to ${MAX_SERIES} at once: s${MAX_SERIES}, s${MAX_SERIES + 1} were left out.`]]);
  const empty = parseRoute(`#/charts?s=${','.repeat(MAX_SERIES)}x`, index, ALL);
  assert.deepEqual([empty.s, empty.over], [[], ['x']], 'empty slots count as slots');
  // The last year is never before the first: it becomes the first, and the reader is told so (not that it is not in the data).
  const back = parseRoute('#/charts?s=a&from=2020&to=2010', index, ALL);
  assert.deepEqual([back.from, back.to, back.dropped, back.said], ['2020', '2020', [], ['The last year asked for, 2010, is before the first: the chart shows 2020.']]);
  assert.deepEqual(['from=2010&to=2020', 'from=2020&to=2020', 'to=2010'].map((q) => { const r = parseRoute(`#/charts?${q}`, index, ALL); return [r.from, r.to, r.dropped, r.said]; }), [['2010', '2020', [], []], ['2020', '2020', [], []], [null, '2010', [], []]]);
  // No `s`: the first preset's series (null); `s=`: none chosen; an empty slot keeps the series after it in its slot (and colour); empty slots at the end are not kept.
  assert.deepEqual(['#/charts', '#/charts?s=', '#/charts?s=,b', '#/charts?s=a,,', '#/charts?s=,,'].map((h) => parseRoute(h, index, ALL).s), [null, [], [null, 'b'], ['a'], []]);
  assert.deepEqual(['#/charts?s=,b', '#/charts?s=', '#/charts'].map((h) => formatRoute(parseRoute(h, index, ALL), index)), ['#/charts?s=,b', '#/charts?s=', '#/charts']);
  // On another tab an empty `s` is not a key of that tab.
  assert.deepEqual(parseRoute('#/debt?s=', index, ALL).dropped, ['s']);
  // The tabs the page says it shows are the only ones opened.
  assert.deepEqual([parseRoute('#/debt', index, ['overview', 'about']).tab, parseRoute('#/debt', index, ['overview', 'about']).dropped], ['overview', ['debt']]);
});

test('the old anchors of the page of one column open their tabs; #history opens the chart since 1940 and says nothing about how amounts are shown; any other hash opens Overview', () => {
  const old = ['#history', '#debt', '#interest', '#trust-funds', '#outlook', '#states', '#statepanel', '#footer'];
  assert.deepEqual(Object.keys(LEGACY).sort(), [...old].sort());
  const want = { '#history': 'overview', '#debt': 'debt', '#interest': 'interest', '#trust-funds': 'trust-funds', '#outlook': 'outlook', '#states': 'states', '#statepanel': 'states', '#footer': 'about' };
  for (const hash of old) {
    const r = parseRoute(hash, index);
    assert.deepEqual([r.tab, r.legacy, r.dropped], [want[hash], hash, []], hash);
    assert.equal(r.fy, TABS.find((t) => t.key === r.tab).year ? 2030 : null, hash);
  }
  const h = parseRoute('#history', index);
  assert.deepEqual([h.range, h.anchor], ['1940', 'history']);
  // The page applies only what the anchor names (`legacy`): show is not among them.
  assert.ok(!('show' in LEGACY['#history']));
  for (const hash of ['', '#', '#top', '#kpis']) assert.deepEqual([parseRoute(hash, index).tab, parseRoute(hash, index).range], ['overview', '2015'], hash);
  // An anchor to a tab the site does not show opens Overview.
  assert.equal(parseRoute('#outlook', index, ['overview', 'about']).tab, 'overview');
});

test('a step in the history (push) for a new tab, year, diagram level or state; the same entry replaced for anything else', () => {
  const base = parseRoute('#/overview?fy=2030', index, ALL);
  const kind = (patch, from = base) => navKind(from, { ...from, ...patch });
  for (const [patch, want] of [
    [{ tab: 'debt' }, 'push'], [{ fy: 2029 }, 'push'], [{ at: ['function.medicare'] }, 'push'],
    [{ show: 'share' }, 'replace'], [{ group: 'agency' }, 'replace'], [{ measure: 'committed' }, 'replace'], [{ range: '1940' }, 'replace'], [{ notes: 'open' }, 'replace'], [{}, 'replace'],
  ]) assert.equal(kind(patch), want, JSON.stringify(patch));
  // Another grouping or measure replaces, even where it takes the diagram back to a level its path no longer has.
  const deep = parseRoute('#/overview?fy=2030&at=function.medicare/x', index, ALL);
  for (const patch of [{ group: 'agency', at: [] }, { measure: 'committed', at: ['function.medicare'] }]) assert.equal(kind(patch, deep), 'replace', JSON.stringify(patch));
  assert.equal(kind({ at: ['function.medicare'] }, deep), 'push', 'going up a level is a step');
  const states = parseRoute('#/states?fy=2030', index, ALL);
  for (const [patch, want] of [[{ st: 'CA' }, 'push'], [{ map: 'per_person' }, 'replace'], [{ view: 'ranked' }, 'replace'], [{ fy: 2031 }, 'push']]) assert.equal(kind(patch, states), want, JSON.stringify(patch));
  const trust = parseRoute('#/trust-funds?fy=2030', index, ALL);
  assert.equal(kind({ fund: 'di' }, trust), 'replace');
  const charts = parseRoute('#/charts', index, ALL);
  for (const patch of [{ s: ['a'] }, { t: 'index' }, { from: '1990' }, { to: '2000' }, { cbo: '0' }, { tbl: '1' }]) assert.equal(kind(patch, charts), 'replace', JSON.stringify(patch));
  // A key that is not on the tab shown changes nothing the address says: no step.
  assert.equal(kind({ at: ['x'] }, trust), 'replace');
});
