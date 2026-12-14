// The page's address (web/route.js): what parseRoute reads from `#/<tab>?<key>=<value>&…`, what formatRoute writes,
// the old anchors, and which changes are a step in the browser's history. Pure: a made-up index, no page.
// That the page opens each address, keeps it up to date and follows Back and Forward is checked in test/site-page.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TABS, TOP, ALIASES, DEFAULTS, LEGACY, RETIRED, BACKWARDS, MAX_SERIES, tabOf, topOf, keysOf, parseRoute, formatRoute, navKind, periodBounds, zoomKey, byPatch } from '../web/route.js';

const index = { default_fiscal_year: 2030, fiscal_years: [2027, 2028, 2029, 2030, 2031].map((fy) => ({ fiscal_year: fy })), files: {} };
// The site's tabs with Charts shown, for the keys that only Charts has.
const ALL = TABS.map((t) => t.key);
const YEAR_TABS = TABS.filter((t) => t.year).map((t) => t.key);
/** Every value each key takes other than its default, as the address writes it. */
const OTHER = { fy: ['2027', '2031'], show: ['share', 'real', 'per_person'], group: ['agency'], measure: ['committed'], range: ['1940'], at: ['function.medicare', 'function.medicare/a%2Fb%20c'], fund: ['oasi', 'di', 'hi', 'smi'], map: ['per_person'], view: ['ranked'], st: ['CA', 'DC'], s: ['debt.public_budget', 'receipts,outlays,mts.balance,yield_10y', ',yield_10y', 'a,,b', ''], by: ['year', 'president'], from: ['1940', '2007-10', '2024-02-29'], to: ['2036', '2012-09', '2026-12-31'], cbo: ['1', '0'], gov: ['1'], log: ['1'], sum: ['12'], level: ['state'], bill: ['119-hr-1968', '120-sjres-7'], notes: ['open'] };

test('every tab and every key: what formatRoute writes, parseRoute reads back, and formatRoute writes again the same', () => {
  let n = 0;
  for (const tab of ALL) {
    const keys = keysOf(tab);
    // Each key alone at each value, then every key at once.
    const cases = keys.flatMap((k) => (OTHER[k] ?? []).map((v) => ({ [k]: v })));
    // Every key at once: Over time with its zoom; and, on Charts, Year by year, which keeps its zoom in the tab (no from, no to).
    // On Bills a bill is federal, so every key at once is a bill's page on the federal side (the state side is tried alone).
    cases.push(Object.fromEntries(keys.filter((k) => k !== 'by' && !(k === 'level' && keys.includes('bill'))).map((k) => [k, OTHER[k][0]])));
    if (keys.includes('by')) cases.push(Object.fromEntries(keys.filter((k) => !['from', 'to'].includes(k)).map((k) => [k, OTHER[k][0]])));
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
  // No `s`: the catalog's default chart (null); `s=`: none chosen; an empty slot keeps the series after it in its slot (and colour); empty slots at the end are not kept.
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
  for (const patch of [{ s: ['a'] }, { show: 'share' }, { from: '1990' }, { to: '2000' }, { cbo: '0' }, { notes: 'open' }]) assert.equal(kind(patch, charts), 'replace', JSON.stringify(patch));
  // A key that is not on the tab shown changes nothing the address says: no step.
  assert.equal(kind({ at: ['x'] }, trust), 'replace');
});

test('two rows of tabs: every tab but About is in exactly one section of the top row, in the order of the panels; a section opens its first view', () => {
  assert.deepEqual(TOP.map((t) => [t.key, t.label]), [['federal', 'Federal'], ['state', 'State'], ['bills', 'Bills'], ['charts', 'Charts']]);
  // Bills shows bills now (B2): no section says "coming soon".
  for (const t of TOP) assert.deepEqual(Object.keys(t), ['key', 'label', 'tabs'], t.key);
  for (const t of TABS) {
    const holding = TOP.filter((x) => x.tabs.includes(t.key));
    if (t.key === 'about') { assert.deepEqual([holding, topOf(t.key), t.top], [[], null, null]); continue; }
    assert.equal(holding.length, 1, `${t.key} is in ${holding.length} sections`);
    assert.deepEqual([topOf(t.key), t.top], [holding[0], holding[0].key], t.key);
  }
  // Each section lists the tabs that name it, in the order of TABS (the order of the panels); none lists a tab that does not exist.
  for (const x of TOP) assert.deepEqual(x.tabs, TABS.filter((t) => t.top === x.key).map((t) => t.key), x.key);
  assert.deepEqual(TOP.find((t) => t.key === 'federal').tabs, ['overview', 'debt', 'interest', 'trust-funds', 'outlook']);
  assert.equal(topOf('no-such-tab'), null);
  // Bills: a tab of its own, with no year; the year control is on the five views of Federal and on States.
  assert.deepEqual(tabOf('bills'), { key: 'bills', label: 'Bills', top: 'bills', heading: 'h-bills', year: false });
  assert.deepEqual(TABS.filter((t) => t.year).map((t) => t.key), ['overview', 'debt', 'interest', 'trust-funds', 'outlook', 'states']);
  assert.deepEqual(keysOf('bills'), ['level', 'bill', 'notes']);
  // An alias is the first view of a section, and never a tab's own key.
  assert.deepEqual(ALIASES, { federal: 'overview', state: 'states' });
  for (const [alias, tab] of Object.entries(ALIASES)) assert.deepEqual([tabOf(alias), TOP.find((x) => x.key === alias).tabs[0]], [null, tab], alias);
});

test('#/federal and #/state open their first view with nothing dropped, and the address written is the view\'s own; #/bills opens Bills, which is always shown and writes no year', () => {
  for (const [hash, tab, fy] of [['#/federal', 'overview', 2030], ['#/state', 'states', 2030], ['#/federal?fy=2028&show=share', 'overview', 2028], ['#/state?fy=2029&map=per_person&st=CA', 'states', 2029]]) {
    const r = parseRoute(hash, index);
    assert.deepEqual([r.tab, r.fy, r.dropped, r.said], [tab, fy, [], []], hash);
    assert.equal(formatRoute(r, index), `#/${tab}${hash.includes('?') ? hash.slice(hash.indexOf('?')) : `?fy=${fy}`}`, hash);
  }
  // A section whose view the site does not show falls back to Overview, and names what was asked for.
  assert.deepEqual([parseRoute('#/state', index, ['overview', 'about']).tab, parseRoute('#/state', index, ['overview', 'about']).dropped], ['overview', ['state']]);
  // Bills: shown by default, with no catalog and whatever the index holds; it writes no fy.
  for (const ix of [index, { ...index, files: { charts: 'charts/catalog.json' } }]) {
    const r = parseRoute('#/bills', ix);
    assert.deepEqual([r.tab, r.fy, r.dropped], ['bills', null, []]);
    assert.equal(formatRoute(r, ix), '#/bills');
  }
  assert.equal(formatRoute({ ...DEFAULTS, tab: 'bills', fy: 2030, show: 'share', notes: 'open' }, index), '#/bills?notes=open');
  assert.deepEqual(parseRoute('#/bills?fy=2030&notes=open', index).dropped, ['fy=2030']);
  // A new tab is a step in the history; Bills' notes replace it.
  const bills = parseRoute('#/bills', index);
  assert.deepEqual([navKind(parseRoute('#/overview?fy=2030', index), bills), navKind(bills, { ...bills, notes: 'open' })], ['push', 'replace']);
});

test('every old address still opens what it opened: a view with its year and keys, a state, a chart, About, and each anchor of the page of one column', () => {
  const charts = { ...index, files: { charts: 'charts/catalog.json' } };
  for (const [hash, tab, values] of [
    ['#/debt?fy=2028', 'debt', { fy: 2028 }],
    ['#/overview?fy=2029&group=agency&at=function.medicare', 'overview', { fy: 2029, group: 'agency', at: ['function.medicare'] }],
    ['#/interest?fy=2027&show=real', 'interest', { fy: 2027, show: 'real' }],
    ['#/trust-funds?fy=2031&fund=hi', 'trust-funds', { fy: 2031, fund: 'hi' }],
    ['#/outlook?fy=2030', 'outlook', { fy: 2030 }],
    ['#/states?fy=2029&map=per_person&view=ranked&st=CA', 'states', { fy: 2029, map: 'per_person', view: 'ranked', st: 'CA' }],
    ['#/charts?s=debt.public_budget,yield_10y&cbo=0', 'charts', { s: ['debt.public_budget', 'yield_10y'], cbo: '0' }],
    // Years as the old range selector wrote them: a zoom now, from 1 January.
    ['#/charts?s=receipts,outlays&from=1940', 'charts', { s: ['receipts', 'outlays'], from: '1940', to: null }],
    ['#/charts?s=receipts&from=1990&to=2008', 'charts', { s: ['receipts'], from: '1990', to: '2008' }],
    ['#/about', 'about', { fy: null }],
  ]) {
    const r = parseRoute(hash, charts);
    assert.deepEqual([r.tab, r.dropped], [tab, []], hash);
    for (const [k, v] of Object.entries(values)) assert.deepEqual(r[k], v, `${hash}: ${k}`);
    assert.equal(formatRoute(r, charts), hash, `${hash} is written back otherwise`);
  }
  const want = { '#history': 'overview', '#debt': 'debt', '#interest': 'interest', '#trust-funds': 'trust-funds', '#outlook': 'outlook', '#states': 'states', '#statepanel': 'states', '#footer': 'about' };
  assert.deepEqual(Object.keys(LEGACY).sort(), Object.keys(want).sort());
  for (const [hash, tab] of Object.entries(want)) assert.deepEqual([parseRoute(hash, charts).tab, parseRoute(hash, charts).dropped], [tab, []], hash);
});

test('the keys Charts no longer has (t, tbl) are read and let go: never applied, dropped or written; Index = 100, the change from a year earlier and the table each say so once, and t=published says nothing', () => {
  const INDEX_GONE = 'Index = 100 and the change from a year earlier are no longer offered: the chart shows each series as published.';
  const TABLE_GONE = 'The table is no longer shown: the download button over the chart gives every value.';
  assert.deepEqual(Object.keys(RETIRED).sort(), ['t', 'tbl']);
  for (const k of ['t', 'tbl']) assert.ok(!('t' in DEFAULTS) && !('tbl' in DEFAULTS) && !keysOf('charts').includes(k), `${k} is still a key of Charts`);
  for (const [q, said] of [['t=index', [INDEX_GONE]], ['t=yoy', [INDEX_GONE]], ['tbl=1', [TABLE_GONE]], ['t=published', []], ['t=index&t=yoy&tbl=1', [INDEX_GONE, TABLE_GONE]], ['t=constructor', []]]) {
    const r = parseRoute(`#/charts?s=receipts&${q}&from=1990`, index, ALL);
    assert.deepEqual([r.tab, r.s, r.from, r.dropped, r.said, 't' in r, 'tbl' in r], ['charts', ['receipts'], '1990', [], said, false, false], q);
    // Written back without them: the chart as drawn now.
    assert.equal(formatRoute(r, index), '#/charts?s=receipts&from=1990', q);
  }
  // Even when the page's state still has them, they are never written.
  assert.equal(formatRoute({ tab: 'charts', s: ['a'], t: 'index', tbl: '1' }, index), '#/charts?s=a');
  // On another tab they were never keys: dropped and named, as any key of another tab is.
  assert.deepEqual(parseRoute('#/overview?t=index&tbl=1', index, ALL).dropped, ['t=index', 'tbl=1']);
});

test('Charts\' from and to: a real year, month or day each (YYYY, YYYY-MM, YYYY-MM-DD), written back as read; anything else is dropped and named; a period that ends before it starts lets both go, says so once and is not "not in the data"; a change of either replaces the step', () => {
  // Each form, alone and together, read and written back as it was; a year, a month and a day can be mixed.
  for (const q of ['from=1940', 'to=2036', 'from=2007-10&to=2012-09', 'from=2026-03-05&to=2026-04-02', 'from=1990&to=2008-06', 'from=2024-02-29', 'to=2023-02-28', 'from=2010-05&to=2010', 'from=2010-05-15&to=2010-05', 'from=2010-05&to=2010-05']) {
    const r = parseRoute(`#/charts?s=a&${q}`, index, ALL), want = Object.fromEntries(q.split('&').map((x) => x.split('=')));
    assert.deepEqual([r.from, r.to, r.dropped, r.said], [want.from ?? null, want.to ?? null, [], []], q);
    assert.equal(formatRoute(r, index), `#/charts?s=a&${q}`, q);
  }
  // Not a period of the address's own forms, or not a real one: dropped and named, the other end kept.
  for (const bad of ['2010-13', '2010-00', '2023-02-29', '2024-02-30', '2024-04-31', 'FY2010', '2010-Q1', '2010-1', '2010-05-5', '201', '20100', '2010-05-05T00', ' 2010']) {
    for (const k of ['from', 'to']) {
      const other = k === 'from' ? 'to=2030' : 'from=1990', r = parseRoute(`#/charts?s=a&${k}=${encodeURIComponent(bad)}&${other}`, index, ALL);
      assert.deepEqual([r[k], r.dropped, r.said], [null, [`${k}=${bad}`], []], `${k}=${bad}`);
      assert.equal(r[k === 'from' ? 'to' : 'from'], other.split('=')[1], `${k}=${bad}: the other end`);
    }
  }
  // The forms the address takes are exactly the real periods periodBounds gives of the three forms.
  for (const v of ['2024', '2024-02', '2024-02-29', '2023-02-29', '2024-13', '2024-12-31', '2024-12-32', 'FY2024', '2024-Q3']) assert.equal(zoomKey(v), /^\d{4}(-\d{2}(-\d{2})?)?$/.test(v) && periodBounds(v) !== null, v);
  // A period that ends before it starts: both ends let go, the chart shows all years, and the reader is told once; nothing is "not in the data".
  assert.equal(BACKWARDS, 'The period asked for ends before it starts, so the chart shows all years.');
  for (const q of ['from=2010-05&to=2009-01', 'from=2020&to=2010', 'from=2010-05-15&to=2010-05-14', 'from=2011&to=2010-12-31', 'from=2010-06&to=2010-05-31']) {
    const r = parseRoute(`#/charts?s=a&${q}`, index, ALL);
    assert.deepEqual([r.from, r.to, r.dropped, r.said], [null, null, [], [BACKWARDS]], q);
    assert.equal(formatRoute(r, index), '#/charts?s=a', q);
  }
  // A zoom is not a step in the history: each end, and both, replace the step.
  const charts = parseRoute('#/charts?s=a', index, ALL);
  for (const patch of [{ from: '2007-10', to: '2012-09' }, { from: '2026-03-05' }, { to: null }]) assert.equal(navKind(charts, { ...charts, ...patch }), 'replace', JSON.stringify(patch));
  // On another tab they are not keys.
  assert.deepEqual(parseRoute('#/overview?from=2010-05', index, ALL).dropped, ['from=2010-05']);
});

test('Charts\' view, `by` (spec §3.7): Over time by default and never written; Year by year and By president written and read back; any other value dropped and named; a change of it replaces the step; byPatch lets the zoom go; Year by year keeps its zoom in the tab, so an address\'s from and to are let go (not dropped) and never written', () => {
  assert.equal(DEFAULTS.by, 'time');
  assert.equal(formatRoute({ ...DEFAULTS, tab: 'charts', s: ['cpi_u'] }, index), '#/charts?s=cpi_u');
  assert.equal(formatRoute({ ...DEFAULTS, tab: 'charts', s: ['cpi_u'], by: 'year' }, index), '#/charts?s=cpi_u&by=year');
  assert.equal(parseRoute('#/charts?s=cpi_u', index, ALL).by, 'time');
  assert.deepEqual(['by', 'dropped'].map((k) => parseRoute('#/charts?s=cpi_u&by=year', index, ALL)[k]), ['year', []]);
  // By president (spec §4.5): the same, and its zoom kept in the tab too.
  assert.equal(formatRoute({ ...DEFAULTS, tab: 'charts', s: ['payrolls'], by: 'president', from: '2010', to: '2012' }, index), '#/charts?s=payrolls&by=president');
  assert.deepEqual(['by', 'from', 'to', 'dropped', 'said'].map((k) => parseRoute('#/charts?s=payrolls&by=president&from=2010&to=2012', index, ALL)[k]), ['president', null, null, [], []]);
  assert.deepEqual(byPatch('president'), { by: 'president', from: null, to: null });
  for (const bad of ['presidents', 'years', 'TIME', 'party']) {
    const r = parseRoute(`#/charts?by=${bad}`, index, ALL);
    assert.deepEqual([r.by, r.dropped], ['time', [`by=${bad}`]], bad);
  }
  // Only Charts has it.
  assert.deepEqual(parseRoute(`#/overview?fy=2030&by=year`, index, ALL).dropped, ['by=year']);
  // A change of view replaces the step, and lets the zoom go.
  const at = { ...DEFAULTS, tab: 'charts', s: ['cpi_u'], from: '2010', to: '2012' };
  assert.deepEqual(byPatch('year'), { by: 'year', from: null, to: null });
  assert.equal(navKind(at, { ...at, ...byPatch('year') }), 'replace');
  // Year by year: the period of an address is let go, never dropped and never said; formatRoute never writes one.
  const r = parseRoute('#/charts?s=cpi_u&by=year&from=2010&to=2012', index, ALL);
  assert.deepEqual([r.by, r.from, r.to, r.dropped, r.said], ['year', null, null, [], []]);
  assert.equal(formatRoute({ ...at, by: 'year' }, index), '#/charts?s=cpi_u&by=year');
  // Even a period that ends before it starts says nothing there: it is not applied in the first place.
  assert.deepEqual(parseRoute('#/charts?by=year&from=2012&to=2010', index, ALL).said, []);
  // Over time keeps it.
  assert.deepEqual(['from', 'to'].map((k) => parseRoute('#/charts?s=cpi_u&from=2010&to=2012', index, ALL)[k]), ['2010', '2012']);
});

test('Charts\' options of Over time (spec §3.7): `sum` (12-month totals), `log` (a log scale) and `gov` (who held office) are off by default and never written then; on, written and read back in every view, Year by year and By president included; any other value dropped and named; only Charts has them; a change of any replaces the step', () => {
  assert.deepEqual([DEFAULTS.sum, DEFAULTS.log, DEFAULTS.gov], [null, null, null]);
  for (const [k, on] of [['sum', '12'], ['log', '1'], ['gov', '1']]) {
    for (const by of ['time', 'year', 'president']) {
      const view = { ...DEFAULTS, tab: 'charts', s: ['mts.receipts'], by, [k]: on };
      const hash = formatRoute(view, index);
      assert.equal(hash, `#/charts?s=mts.receipts${by === 'time' ? '' : `&by=${by}`}&${k}=${on}`, `${k} ${by}`);
      const r = parseRoute(hash, index, ALL);
      assert.deepEqual([r[k], r.by, r.dropped], [on, by, []], hash);
      assert.equal(formatRoute(r, index), hash);
    }
    assert.equal(parseRoute('#/charts?s=mts.receipts', index, ALL)[k], null);
    for (const bad of k === 'sum' ? ['1', '24', 'yes'] : ['0', 'true', '10']) {
      const r = parseRoute(`#/charts?${k}=${bad}`, index, ALL);
      assert.deepEqual([r[k], r.dropped], [null, [`${k}=${bad}`]], bad);
    }
    assert.deepEqual(parseRoute(`#/overview?fy=2030&${k}=${on}`, index, ALL).dropped, [`${k}=${on}`]);
    const at = { ...DEFAULTS, tab: 'charts', s: ['mts.receipts'] };
    assert.equal(navKind(at, { ...at, [k]: on }), 'replace', k);
  }
  // All at once, in the order the address writes its keys (spec §3.7): after cbo, gov, log then sum.
  assert.equal(formatRoute(parseRoute('#/charts?sum=12&s=a&log=1&cbo=0', index, ALL), index), '#/charts?s=a&cbo=0&log=1&sum=12');
  assert.equal(formatRoute(parseRoute('#/charts?sum=12&gov=1&s=a&log=1&cbo=0', index, ALL), index), '#/charts?s=a&cbo=0&gov=1&log=1&sum=12');
  assert.deepEqual(keysOf('charts').slice(keysOf('charts').indexOf('cbo')), ['cbo', 'gov', 'log', 'sum', 'notes']);
});

test('Bills\' keys (spec §6.3): `level` (federal by default, never written then; state written and read back; a change replaces the step) and `bill` (a bill as the export names it; a change is a step, so Back closes a bill); a bill is federal, so with level=state an address\'s bill is dropped and named; only Bills has them', () => {
  assert.deepEqual([DEFAULTS.level, DEFAULTS.bill], ['federal', null]);
  const at = { ...DEFAULTS, tab: 'bills' };
  assert.equal(formatRoute(at, index), '#/bills');
  assert.equal(formatRoute({ ...at, level: 'state' }, index), '#/bills?level=state');
  for (const [hash, level, bill] of [['#/bills', 'federal', null], ['#/bills?level=state', 'state', null], ['#/bills?bill=119-hr-1968', 'federal', '119-hr-1968'], ['#/bills?bill=120-sjres-7', 'federal', '120-sjres-7'], ['#/bills?bill=118-hconres-14&notes=open', 'federal', '118-hconres-14']]) {
    const r = parseRoute(hash, index, ALL);
    assert.deepEqual([r.tab, r.level, r.bill, r.dropped, r.said], ['bills', level, bill, [], []], hash);
    assert.equal(formatRoute(r, index), hash, hash);
  }
  // The federal side is the default: an address that names it is read, and written without it.
  assert.deepEqual(['level', 'dropped'].map((k) => parseRoute('#/bills?level=federal', index, ALL)[k]), ['federal', []]);
  assert.equal(formatRoute(parseRoute('#/bills?level=federal&bill=119-s-5', index, ALL), index), '#/bills?bill=119-s-5');
  // Anything else is dropped and named; whether the data holds a bill of the right form is the page's to say.
  for (const [q, what] of [['level=states', 'level=states'], ['level=FEDERAL', 'level=FEDERAL'], ['bill=hr-1968', 'bill=hr-1968'], ['bill=119-HR-1968', 'bill=119-HR-1968'], ['bill=119-hr-', 'bill=119-hr-'], ['bill=119-hb-1', 'bill=119-hb-1'], ['bill=119-hr-1968x', 'bill=119-hr-1968x']]) {
    const r = parseRoute(`#/bills?${q}`, index, ALL);
    assert.deepEqual([r.level, r.bill, r.dropped], ['federal', null, [what]], q);
  }
  // A bill is federal: with the state side it is dropped and named, and the side kept.
  const st = parseRoute('#/bills?level=state&bill=119-hr-1968', index, ALL);
  assert.deepEqual([st.level, st.bill, st.dropped], ['state', null, ['bill=119-hr-1968']]);
  assert.equal(formatRoute({ ...at, level: 'state', bill: '119-hr-1968' }, index), '#/bills?level=state');
  // The side replaces the step; a bill opened or closed is a step.
  assert.equal(navKind(at, { ...at, level: 'state' }), 'replace');
  assert.equal(navKind(at, { ...at, bill: '119-hr-1968' }), 'push');
  assert.equal(navKind({ ...at, bill: '119-hr-1968' }, at), 'push');
  assert.equal(navKind({ ...at, bill: '119-hr-1968' }, { ...at, bill: '119-hr-1968', notes: 'open' }), 'replace');
  // Only Bills has them.
  assert.deepEqual(parseRoute('#/overview?fy=2030&level=state&bill=119-hr-1', index, ALL).dropped, ['level=state', 'bill=119-hr-1']);
  assert.deepEqual(parseRoute('#/charts?bill=119-hr-1', index, ALL).dropped, ['bill=119-hr-1']);
});
