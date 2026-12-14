// The page's address: which tab is shown and what it shows, as `#/<tab>?<key>=<value>&…`.
// Pure (no page, no network): index.html reads the address with parseRoute and writes it with formatRoute, and
// test/site-route.test.mjs runs both over every tab and key.
//
// The tabs sit in two rows: the sections of the top row (TOP: Federal, State, Bills, Charts), and under Federal its five
// views. The address names the view (the tab), never the section; a section's own address is an alias of its first view.
// The grammar: `#/<tab>` then the keys of that tab, in the order of KEYS, each value URI-encoded. A key at its
// default is left out, except `fy` on a tab that shows one year (`year`), so a shared link keeps its year after the
// default year moves on. An unknown tab, a tab the site does not show, an unknown key or value falls back to its
// default, and what was dropped is named in `dropped`. Checks that need the data (a diagram path the year lacks, a
// state code or series id not in the data) are left to the page.

/** The top row, in order: each section and its views (the first is where it opens). Not named SECTIONS: index.html already has one. */
export const TOP = [
  { key: 'federal', label: 'Federal', tabs: ['overview', 'debt', 'interest', 'trust-funds', 'outlook'] },
  { key: 'state', label: 'State', tabs: ['states'] },
  { key: 'bills', label: 'Bills', tabs: ['bills'] },
  { key: 'charts', label: 'Charts', tabs: ['charts'] },
];
/** The section a tab is in; About is in none (null). */
export const topOf = (tab) => TOP.find((t) => t.tabs.includes(tab)) ?? null;
/** A section's own address (`#/federal`, `#/state`) opens its first view, and the page then writes that view's address. */
export const ALIASES = { federal: 'overview', state: 'states' };

/**
 * The tabs (each a view of its own), in the order of the panels in index.html. `top` is the section of the top row it is
 * in (About: none); `heading` is the id of the element focused when the tab is chosen; `year`, whether the year control
 * is shown and `fy` written.
 */
export const TABS = [
  { key: 'overview', label: 'Overview', top: 'federal', heading: 'title', year: true },
  { key: 'debt', label: 'Debt', top: 'federal', heading: 'h-debt', year: true },
  { key: 'interest', label: 'Interest', top: 'federal', heading: 'h-interest', year: true },
  { key: 'trust-funds', label: 'Trust funds', top: 'federal', heading: 'h-trust-funds', year: true },
  { key: 'outlook', label: 'Outlook', top: 'federal', heading: 'h-outlook', year: true },
  { key: 'states', label: 'States', top: 'state', heading: 'h-states', year: true },
  { key: 'bills', label: 'Bills', top: 'bills', heading: 'h-bills', year: false },
  { key: 'charts', label: 'Charts', top: 'charts', heading: 'h-charts', year: false },
  { key: 'about', label: 'About', top: null, heading: 'h-about', year: false },
];
export const tabOf = (key) => TABS.find((t) => t.key === key) ?? null;
const YEAR_TABS = TABS.filter((t) => t.year).map((t) => t.key);

/** Up to how many series the Charts tab draws at once. */
export const MAX_SERIES = 4;

const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
/**
 * The first and last day of a period (`start`, `end`, both inclusive, 'YYYY-MM-DD'), or null for a key that is not a
 * period: "FY<y>" (October to September from fiscal year 1977, July to June from 1844 to 1976, January to June in 1843,
 * the calendar year before), "YYYY", "YYYY-Qn", "YYYY-MM" or "YYYY-MM-DD". July to September 1976, the transition
 * quarter, belongs to no fiscal year, so no key gives it. Here because the address checks the period Charts is zoomed to
 * (`from`, `to`) with it; web/charts-views.js, which places every point by it, hands it on.
 */
export function periodBounds(key) {
  const k = String(key ?? '');
  let m;
  if ((m = /^FY(\d{4})$/.exec(k))) {
    const y = Number(m[1]);
    if (y >= 1977) return { start: iso(y - 1, 10, 1), end: iso(y, 9, 30) };
    if (y >= 1844) return { start: iso(y - 1, 7, 1), end: iso(y, 6, 30) };
    if (y === 1843) return { start: iso(1843, 1, 1), end: iso(1843, 6, 30) };
    return { start: iso(y, 1, 1), end: iso(y, 12, 31) };
  }
  if ((m = /^(\d{4})$/.exec(k))) return { start: iso(Number(m[1]), 1, 1), end: iso(Number(m[1]), 12, 31) };
  if ((m = /^(\d{4})-Q([1-4])$/.exec(k))) { const y = Number(m[1]), q = Number(m[2]); return { start: iso(y, 3 * q - 2, 1), end: iso(y, 3 * q, lastDay(y, 3 * q)) }; }
  if ((m = /^(\d{4})-(\d{2})$/.exec(k))) { const y = Number(m[1]), mo = Number(m[2]); return mo >= 1 && mo <= 12 ? { start: iso(y, mo, 1), end: iso(y, mo, lastDay(y, mo)) } : null; }
  if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(k))) { const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]); return mo >= 1 && mo <= 12 && d >= 1 && d <= lastDay(y, mo) ? { start: k, end: k } : null; }
  return null;
}
/**
 * Whether `v` is a period Charts can be zoomed to, as the address writes it (`from`, `to`): a real year, month or day,
 * YYYY, YYYY-MM or YYYY-MM-DD. A year reads as its first day for `from` and its last for `to`.
 */
export const zoomKey = (v) => typeof v === 'string' && /^\d{4}(-\d{2}(-\d{2})?)?$/.test(v) && periodBounds(v) !== null;
/** What the page says when an address's period ends before it starts: both ends are let go, and the chart shows all years. */
export const BACKWARDS = 'The period asked for ends before it starts, so the chart shows all years.';

/**
 * Each key of the address: the tabs it is written on, the values it takes (the first is the default; null for a value
 * that is checked by its form only), and whether a change of it is a new entry in the browser's history (`push`).
 * In this order the keys are written.
 */
const KEYS = [
  ['fy', { tabs: YEAR_TABS, push: true }],
  ['show', { tabs: ['overview', 'debt', 'interest', 'outlook', 'charts'], values: ['dollars', 'share', 'real', 'per_person'] }],
  ['group', { tabs: ['overview'], values: ['purpose', 'agency'] }],
  ['measure', { tabs: ['overview'], values: ['paid', 'committed'] }],
  ['range', { tabs: ['overview'], values: ['2015', '1940'] }],
  ['at', { tabs: ['overview'], push: true }],
  ['fund', { tabs: ['trust-funds'], values: [null, 'oasi', 'di', 'hi', 'smi'] }],
  ['map', { tabs: ['states'], values: ['total', 'per_person'] }],
  ['view', { tabs: ['states'], values: ['map', 'ranked'] }],
  ['st', { tabs: ['states'], push: true }],
  ['s', { tabs: ['charts'] }],
  ['by', { tabs: ['charts'], values: ['time', 'year', 'president'] }],
  ['from', { tabs: ['charts'] }],
  ['to', { tabs: ['charts'] }],
  ['cbo', { tabs: ['charts'], values: [null, '1', '0'] }],
  // Over time's options (spec §3.7, §4.2, §4.3, §4.4): kept in the address in every view, applied in Over time only.
  ['gov', { tabs: ['charts'], values: [null, '1'] }],
  ['log', { tabs: ['charts'], values: [null, '1'] }],
  ['sum', { tabs: ['charts'], values: [null, '12'] }],
  // Bills (spec §6.3): the side of the tab (federal, or the states'), and a federal bill's page in place of the list.
  ['level', { tabs: ['bills'], values: ['federal', 'state'] }],
  ['bill', { tabs: ['bills'], push: true }],
  ['notes', { tabs: TABS.map((t) => t.key), values: [null, 'open'] }],
];
const KEY = new Map(KEYS);
/** The keys an address of `tab` carries, in the order they are written. */
export const keysOf = (tab) => KEYS.filter(([, spec]) => spec.tabs.includes(tab)).map(([k]) => k);

/**
 * What every key is when the address does not say. `fy` is the index's default year; `fund` null is the file's first
 * fund; `s` null is the catalog's default chart (the page opens it), while `s=` (an empty list) is no series at all;
 * `by` is the chart's view (`time`, Over time; `year`, Year by year; `president`, By president); `from` and `to` null are all the years (Charts
 * zoomed to a period writes them, in Over time only); `gov` ('1', who held office), `log` ('1', a log scale) and `sum`
 * ('12', 12-month totals) are Over time's options, off by default, written in every view and applied in Over time only.
 * `level` is the side of the Bills tab (federal, or the states'); `bill` the federal bill whose page is open (null: the
 * list), as the export names it (`119-hr-1968`).
 * In `s` an empty slot is null, so that a series keeps its colour when one chosen before it is removed (`s=,yield_10y`).
 */
export const DEFAULTS = { tab: 'overview', show: 'dollars', group: 'purpose', measure: 'paid', range: '2015', at: [], fund: null, map: 'total', view: 'map', st: null, s: null, by: 'time', from: null, to: null, cbo: null, gov: null, log: null, sum: null, level: 'federal', bill: null, notes: null };
/**
 * The change of the chart's view (spec §3.7): `by`, with the period zoomed to let go. Over time writes its zoom in the
 * address; another view keeps its own in the tab, so a change of view starts on all years.
 */
export const byPatch = (by) => ({ by, from: null, to: null });

/**
 * Keys of older Charts addresses that the chart no longer has (spec §3.7): read, but never applied, never named in
 * `dropped` and never written. Each value the page says something about gives that sentence in `said`; any other value
 * (`t=published`, the chart as it is drawn now) is silent.
 */
export const RETIRED = {
  t: { index: 'Index = 100 and the change from a year earlier are no longer offered: the chart shows each series as published.', yoy: 'Index = 100 and the change from a year earlier are no longer offered: the chart shows each series as published.' },
  tbl: { 1: 'The table is no longer shown: the download button over the chart gives every value.' },
};

/**
 * Old addresses, from the page of one long column: each anchor and the address it now opens. `#history` opens the chart
 * of the gap since 1940 (and the page then scrolls to it) without changing how amounts are shown. Any other hash opens Overview.
 */
export const LEGACY = {
  '#history': { tab: 'overview', range: '1940', anchor: 'history' },
  '#debt': { tab: 'debt' },
  '#interest': { tab: 'interest' },
  '#trust-funds': { tab: 'trust-funds' },
  '#outlook': { tab: 'outlook' },
  '#states': { tab: 'states' },
  '#statepanel': { tab: 'states' },
  '#footer': { tab: 'about' },
};

/** The tabs the site shows when the page has not said (`shown` null): every one, Bills always, Charts only while index.json names its catalog (files.charts). */
const shownByDefault = (index) => new Set(TABS.map((t) => t.key).filter((k) => k !== 'charts' || Boolean(index?.files?.charts)));

const years = (index) => (index?.fiscal_years ?? []).map((y) => y.fiscal_year);
const decode = (v) => { try { return decodeURIComponent(v.replace(/\+/g, ' ')); } catch { return null; } };
const valid = {
  fy: (v, index) => years(index).includes(Number(v)) && /^\d{4}$/.test(v),
  at: (v) => v.length > 0,
  st: (v) => /^[A-Z]{2}$/.test(v),
  s: (v) => v.split(',').every((id) => id === '' || /^[a-z0-9][a-z0-9._-]*$/.test(id)),
  from: zoomKey,
  to: zoomKey,
  // A bill as the export names it: its Congress, its kind of measure and its number (119-hr-1968). Whether the data has it is the page's to say.
  bill: (v) => /^\d{1,3}-(hr|s|hjres|sjres|hconres|sconres|hres|sres)-\d{1,5}$/.test(v),
};

/**
 * The view an address asks for. `shown` is the set of tabs the site shows (null: every tab, Charts only while index.json
 * names its catalog). A section's address (`#/federal`, `#/state`) reads as its first view's (ALIASES). Returns
 * { tab, fy, show, group, measure, range, at[], fund, map, view, st, s[], by, from, to, cbo, gov, log, sum, level, bill, notes, dropped[] },
 * every key filled (a year tab's `fy` with the default year; another tab's with null). An old address also has
 * `legacy` (the hash) and, where the page then scrolls, `anchor` (`#history`). `dropped` names each part of the address
 * that was not used; `over`, where `s` names more series than the chart draws, the ids left out after the first MAX_SERIES;
 * and `said`, the sentences that tell the reader what the page changed in the address for another reason than the data:
 * series left out, a period that ends before it starts (BACKWARDS: both ends let go), a key the chart no longer has
 * (RETIRED). Charts' `from` and `to` are each a real year, month or day (`zoomKey`), and are read only with `by` at
 * `time` (Over time): another view keeps its zoom in the tab. A bill is federal: with `level=state` an address's `bill` is
 * dropped and named.
 */
export function parseRoute(hash, index, shown = null) {
  const on = shown ? new Set(shown) : shownByDefault(index);
  const out = { ...DEFAULTS, at: [], s: null, fy: null, dropped: [], said: [] };
  const h = hash ?? '';
  // An old anchor, or any other hash that is not an address of this form: Overview, or the tab it maps to.
  // `legacy` is that hash: the page then changes only what the old anchor names, and leaves the rest of the view as it is.
  if (!h.startsWith('#/')) {
    const legacy = LEGACY[h] ?? { tab: 'overview' };
    Object.assign(out, legacy, { legacy: h });
    if (!on.has(out.tab)) { out.tab = 'overview'; delete out.anchor; }
    if (out.tab !== 'overview') delete out.range;
    out.range ??= DEFAULTS.range;
    if (tabOf(out.tab).year) out.fy = index?.default_fiscal_year ?? null;
    return out;
  }
  const [path, query = ''] = h.slice(2).split('?');
  // A section's own address is its first view's (ALIASES): nothing is dropped, and the page writes the view's address.
  const named = decode(path) ?? '', tab = Object.hasOwn(ALIASES, named) ? ALIASES[named] : named;
  if (tabOf(tab) && on.has(tab)) out.tab = tab;
  else if (named) out.dropped.push(named);
  const year = tabOf(out.tab).year;
  if (year) out.fy = index?.default_fiscal_year ?? null;
  for (const part of query.split('&').filter(Boolean)) {
    const at = part.indexOf('='), k = at < 0 ? part : part.slice(0, at), raw = at < 0 ? '' : part.slice(at + 1);
    const v = decode(raw), spec = KEY.get(k);
    // On Charts, a key it no longer has is read and let go: said where the page has something to say of it, never dropped.
    if (out.tab === 'charts' && Object.hasOwn(RETIRED, k)) { const w = v !== null && Object.hasOwn(RETIRED[k], v) ? RETIRED[k][v] : null; if (w && !out.said.includes(w)) out.said.push(w); continue; }
    // On Charts, `s=` says no series is chosen.
    if (k === 's' && v === '' && spec.tabs.includes(out.tab)) { out.s = []; continue; }
    // A key this tab does not have, a value that cannot be read, or one that is not one of the key's own.
    if (!spec || !spec.tabs.includes(out.tab) || v === null || v === '') { out.dropped.push(v ? `${k}=${v}` : k); continue; }
    if (k === 'at') { const ids = raw.split('/').map(decode); if (ids.every((id) => id)) out.at = ids; else out.dropped.push(`${k}=${v}`); continue; }
    if (spec.values ? !spec.values.includes(v) : valid[k] && !valid[k](v, index)) { out.dropped.push(`${k}=${v}`); continue; }
    if (k === 'fy') out.fy = Number(v);
    else if (k === 's') {
      // More series than the chart draws: the first MAX_SERIES are kept, and the rest named in `over`.
      const ids = v.split(',').map((id) => id || null), trim = (xs) => { while (xs.length && xs.at(-1) === null) xs.pop(); return xs; };
      trim(ids);
      out.s = trim(ids.slice(0, MAX_SERIES));
      const over = ids.slice(MAX_SERIES).filter(Boolean);
      if (over.length) { out.over = over; out.said.push(`Up to ${MAX_SERIES} at once: ${over.join(', ')} ${over.length === 1 ? 'was' : 'were'} left out.`); }
    } else out[k] = v;
  }
  // A bill's page is on the federal side: an address that asks for the state side and a bill keeps the side, and names the bill.
  if (out.level === 'state' && out.bill !== null) { out.dropped.push(`bill=${out.bill}`); out.bill = null; }
  // A view other than Over time keeps its zoom in the tab, never in the address: a period an address gives it is let go.
  if (out.by !== 'time') { out.from = null; out.to = null; }
  // A period that ends before it starts: both ends are let go (not dropped: the data may well hold them), the chart shows all years, and the reader is told.
  if (out.from !== null && out.to !== null && periodBounds(out.to).end < periodBounds(out.from).start) { out.said.push(BACKWARDS); out.from = null; out.to = null; }
  return out;
}

/** The address of a view (the page's state, or what parseRoute gave): its tab, then each key of that tab that is not at its default, `fy` always on a year tab. */
export function formatRoute(view, index) {
  const tab = tabOf(view.tab) ? view.tab : 'overview';
  const parts = [];
  for (const [k, spec] of KEYS) {
    if (!spec.tabs.includes(tab)) continue;
    const v = view[k];
    if (k === 'fy') { const fy = v ?? index?.default_fiscal_year; if (fy !== null && fy !== undefined) parts.push(`fy=${fy}`); continue; }
    if (k === 'at') { if (v?.length) parts.push(`at=${v.map(encodeURIComponent).join('/')}`); continue; }
    if (k === 's') { if (Array.isArray(v)) parts.push(`s=${v.map((id) => (id ? encodeURIComponent(id) : '')).join(',')}`); continue; }
    // The zoom is written by Over time only.
    if ((k === 'from' || k === 'to') && (view.by ?? 'time') !== 'time') continue;
    // A bill's page is on the federal side only.
    if (k === 'bill' && (view.level ?? 'federal') !== 'federal') continue;
    if (v === null || v === undefined || v === DEFAULTS[k]) continue;
    parts.push(`${k}=${encodeURIComponent(v)}`);
  }
  return `#/${tab}${parts.length ? `?${parts.join('&')}` : ''}`;
}

/**
 * Whether going from one view to the next is a new entry in the browser's history ('push') or replaces the one there
 * ('replace'): a new tab, year, diagram level, state or bill is a step Back can undo; any other change is not (every key of
 * Charts replaces, and so does Bills' side). Another grouping or measure replaces, even where it takes the diagram back to a level its path no
 * longer has. index.html's go() asks this of every change.
 */
export function navKind(prev, next) {
  if (prev.tab !== next.tab) return 'push';
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  if (['group', 'measure'].some((k) => KEY.get(k).tabs.includes(next.tab) && !same(prev[k], next[k]))) return 'replace';
  for (const [k, spec] of KEYS) if (spec.push && spec.tabs.includes(next.tab) && !same(prev[k], next[k])) return 'push';
  return 'replace';
}
