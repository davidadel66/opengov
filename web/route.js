// The page's address: which tab is shown and what it shows, as `#/<tab>?<key>=<value>&…`.
// Pure (no page, no network): index.html reads the address with parseRoute and writes it with formatRoute, and
// test/site-route.test.mjs runs both over every tab and key.
//
// The grammar: `#/<tab>` then the keys of that tab, in the order of KEYS, each value URI-encoded. A key at its
// default is left out, except `fy` on a tab that shows one year (`year`), so a shared link keeps its year after the
// default year moves on. An unknown tab, a tab the site does not show, an unknown key or value falls back to its
// default, and what was dropped is named in `dropped`. Checks that need the data (a diagram path the year lacks, a
// state code or series id not in the data) are left to the page.

/** The tabs, in the order of the bar. `heading` is the id of the element focused when the tab is chosen; `year`, whether the year control is shown and `fy` written. */
export const TABS = [
  { key: 'overview', label: 'Overview', heading: 'title', year: true },
  { key: 'debt', label: 'Debt', heading: 'h-debt', year: true },
  { key: 'interest', label: 'Interest', heading: 'h-interest', year: true },
  { key: 'trust-funds', label: 'Trust funds', heading: 'h-trust-funds', year: true },
  { key: 'outlook', label: 'Outlook', heading: 'h-outlook', year: true },
  { key: 'states', label: 'States', heading: 'h-states', year: true },
  { key: 'charts', label: 'Charts', heading: 'h-charts', year: false },
  { key: 'about', label: 'About', heading: 'h-about', year: false },
];
export const tabOf = (key) => TABS.find((t) => t.key === key) ?? null;
const YEAR_TABS = TABS.filter((t) => t.year).map((t) => t.key);

/** Up to how many series the Charts tab draws at once. */
export const MAX_SERIES = 4;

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
  ['t', { tabs: ['charts'], values: ['published', 'index', 'yoy'] }],
  ['from', { tabs: ['charts'] }],
  ['to', { tabs: ['charts'] }],
  ['cbo', { tabs: ['charts'], values: [null, '1', '0'] }],
  ['tbl', { tabs: ['charts'], values: [null, '1'] }],
  ['notes', { tabs: TABS.map((t) => t.key), values: [null, 'open'] }],
];
const KEY = new Map(KEYS);
/** The keys an address of `tab` carries, in the order they are written. */
export const keysOf = (tab) => KEYS.filter(([, spec]) => spec.tabs.includes(tab)).map(([k]) => k);

/**
 * What every key is when the address does not say. `fy` is the index's default year; `fund` null is the file's first
 * fund; `s` null is the first preset's series (the page opens that preset), while `s=` (an empty list) is no series at all.
 * In `s` an empty slot is null, so that a series keeps its colour when one chosen before it is removed (`s=,yield_10y`).
 */
export const DEFAULTS = { tab: 'overview', show: 'dollars', group: 'purpose', measure: 'paid', range: '2015', at: [], fund: null, map: 'total', view: 'map', st: null, s: null, t: 'published', from: null, to: null, cbo: null, tbl: null, notes: null };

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

/** The tabs the site shows when the page has not said (`shown` null): every one, Charts only while index.json names its catalog (files.charts). */
const shownByDefault = (index) => new Set(TABS.map((t) => t.key).filter((k) => k !== 'charts' || Boolean(index?.files?.charts)));

const years = (index) => (index?.fiscal_years ?? []).map((y) => y.fiscal_year);
const decode = (v) => { try { return decodeURIComponent(v.replace(/\+/g, ' ')); } catch { return null; } };
const valid = {
  fy: (v, index) => years(index).includes(Number(v)) && /^\d{4}$/.test(v),
  at: (v) => v.length > 0,
  st: (v) => /^[A-Z]{2}$/.test(v),
  s: (v) => v.split(',').every((id) => id === '' || /^[a-z0-9][a-z0-9._-]*$/.test(id)),
  from: (v) => /^\d{4}$/.test(v),
  to: (v) => /^\d{4}$/.test(v),
};

/**
 * The view an address asks for. `shown` is the set of tabs the site shows (null: every tab but Charts). Returns
 * { tab, fy, show, group, measure, range, at[], fund, map, view, st, s[], t, from, to, cbo, tbl, notes, dropped[] },
 * every key filled (a year tab's `fy` with the default year; another tab's with null). An old address also has
 * `legacy` (the hash) and, where the page then scrolls, `anchor` (`#history`). `dropped` names each part of the address
 * that was not used; `over`, where `s` names more series than the chart draws, the ids left out after the first MAX_SERIES;
 * and `said`, the sentences that tell the reader what the page changed in the address for another reason than the data:
 * series left out, a last year before the first.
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
  const tab = decode(path) ?? '';
  if (tabOf(tab) && on.has(tab)) out.tab = tab;
  else if (tab) out.dropped.push(tab);
  const year = tabOf(out.tab).year;
  if (year) out.fy = index?.default_fiscal_year ?? null;
  for (const part of query.split('&').filter(Boolean)) {
    const at = part.indexOf('='), k = at < 0 ? part : part.slice(0, at), raw = at < 0 ? '' : part.slice(at + 1);
    const v = decode(raw), spec = KEY.get(k);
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
  // The last year of a chart is never before its first: a `to` earlier than `from` becomes the first year, and the reader is told.
  if (out.from !== null && out.to !== null && Number(out.to) < Number(out.from)) { out.said.push(`The last year asked for, ${out.to}, is before the first: the chart shows ${out.from}.`); out.to = out.from; }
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
    if (v === null || v === undefined || v === DEFAULTS[k]) continue;
    parts.push(`${k}=${encodeURIComponent(v)}`);
  }
  return `#/${tab}${parts.length ? `?${parts.join('&')}` : ''}`;
}

/**
 * Whether going from one view to the next is a new entry in the browser's history ('push') or replaces the one there
 * ('replace'): a new tab, year, diagram level or state is a step Back can undo; any other change is not. Another grouping
 * or measure replaces, even where it takes the diagram back to a level its path no longer has. index.html's go() asks
 * this of every change. (Choosing a Charts preset is a push too; the page says so when it goes, since a preset changes
 * only keys that replace.)
 */
export function navKind(prev, next) {
  if (prev.tab !== next.tab) return 'push';
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  if (['group', 'measure'].some((k) => KEY.get(k).tabs.includes(next.tab) && !same(prev[k], next[k]))) return 'replace';
  for (const [k, spec] of KEYS) if (spec.push && spec.tabs.includes(next.tab) && !same(prev[k], next[k])) return 'push';
  return 'replace';
}
