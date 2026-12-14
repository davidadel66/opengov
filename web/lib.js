// Helpers for the site: data loading and number formatting.
// The site reads the JSON export (data/export/), which is built from the same data as the database.

export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const cache = new Map();
const getJson = (p) => {
  if (!cache.has(p)) cache.set(p, fetch(p).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${p}: HTTP ${r.status}`)))));
  return cache.get(p);
};
const BASE = new URL('../data/export/', import.meta.url);
export const loadIndex = () => getJson(new URL('index.json', BASE).href);
export const loadYear = (fy) => getJson(new URL(`fiscal-years/${fy}.json`, BASE).href);
export const loadDetail = (fy) => getJson(new URL(`detail/${fy}.json`, BASE).href);
export const loadStateDetail = (fy) => getJson(new URL(`state-detail/${fy}.json`, BASE).href);
export const loadCounties = (fy) => getJson(new URL(`counties/${fy}.json`, BASE).href);
export const loadBudgets = (year) => getJson(new URL(`state-budgets/${year}.json`, BASE).href);
export const loadStates = (fy) => getJson(new URL(`states/${fy}.json`, BASE).href);
/**
 * The path of one of the export's own files, as index.json names it under `files` (trust_funds, debt_holders,
 * interest_rates, perspective, history, request, projections, charts, terms, bills), or null while that file is not there. An absent key counts as null.
 */
export const fileOf = (index, key) => index?.files?.[key] ?? null;
/** One of those files, or null while it is not there. */
export const loadFile = (index, key) => { const p = fileOf(index, key); return p ? getJson(new URL(p, BASE).href) : Promise.resolve(null); };
export const loadPerspective = (index) => loadFile(index, 'perspective');
export const loadHistory = (index) => loadFile(index, 'history');
/** CBO's projections (projections.json), or null while the file is not there. */
export const loadProjections = (index) => loadFile(index, 'projections');
/** The President's request (request.json), or null while the file is not there. */
export const loadRequest = (index) => loadFile(index, 'request');
/**
 * OMB's accounts beneath each purpose for one fiscal year (accounts/<fy>.json, as index.json's fiscal_years names it), or
 * null for a year that has none: OMB publishes a year's accounts with the next President's budget.
 */
export const loadAccounts = (index, fy) => { const p = index?.fiscal_years?.find((y) => y.fiscal_year === fy)?.accounts_file; return p ? getJson(new URL(p, BASE).href) : Promise.resolve(null); };
/** Total debt at the end of every fiscal year since 1789, each with its published row (data/export/debt.json). */
export const loadDebt = () => getJson(new URL('debt.json', BASE).href);
/** The Charts tab's catalog (charts/catalog.json, as index.json's `files.charts` names it), or null while there is none. Loaded only when the tab is first shown. */
export const loadCatalog = (index) => loadFile(index, 'charts');
/** Who held office (charts/terms.json, as index.json's `files.terms` names it), or null while there is none. Loaded only when the Charts tab draws the ribbons. */
export const loadTerms = (index) => loadFile(index, 'terms');
/** The federal bills of the current Congress (bills/federal-<congress>.json, as index.json's `files.bills` names it), or null while there is none. Loaded only when the Bills tab's federal side is first shown. */
export const loadBills = (index) => loadFile(index, 'bills');
/** One part of a series' file (charts/series/<id>.json, or charts/series/<id>/<decade>.json for a daily series), by the path the catalog gives. */
export const loadSeriesPart = (path) => getJson(new URL(path, BASE).href);
/** Forgets a part that could not be loaded, so that asking again ("Retry") asks the server again. */
export const forgetSeriesPart = (path) => cache.delete(new URL(path, BASE).href);

/**
 * Wraps a function that draws after waiting for data, so that only its newest call may draw.
 * The function is handed `stale()`, which turns true once a newer call has started. It checks it
 * after each wait and stops, so an answer that arrives late cannot draw over a newer one.
 */
export function newest(work) {
  let calls = 0;
  return (...args) => { const mine = ++calls; return work(() => mine !== calls, ...args); };
}

const MINUS = '−';
const UNITS = [['M', 1e6], ['B', 1e9], ['T', 1e12]];
/**
 * An amount of money, short. It is rounded first and given its unit second, so an amount just under
 * a boundary moves up ("$1.00B", never "$1000M") and never gains a digit ("$100B", never "$100.0B").
 * From a million up: three figures and M, B or T. Below that: whole dollars. Below a dollar: cents,
 * so an amount that is not zero is never printed as $0. The minus sign is dropped only for zero.
 */
export function money(v) {
  if (v === null || v === undefined) return '—';
  const a = Math.abs(v);
  const s = v < 0 ? MINUS : '';
  const cents = Math.round(a * 100);
  if (cents === 0) return '$0';
  if (cents < 100) return `${s}$0.${String(cents).padStart(2, '0')}`;
  const whole = Math.round(a);
  if (whole < 1e6) return `${s}$${whole.toLocaleString('en-US')}`;
  const rounded = Number(a.toPrecision(3));
  const [letter, size] = UNITS[rounded >= 1e12 ? 2 : rounded >= 1e9 ? 1 : 0];
  const n = rounded / size;
  // Past 999 trillion there is no larger unit: whole trillions.
  return `${s}$${n >= 1000 ? Math.round(a / 1e12).toLocaleString('en-US') : n.toFixed(n >= 100 ? 0 : n >= 10 ? 1 : 2)}${letter}`;
}
// One formatter, made once: toLocaleString with options builds a new one on every call, and a state's page prints hundreds of exact amounts.
const CENTS = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const exact = (v) => `${v < 0 ? MINUS : ''}$${CENTS.format(Math.abs(v))}`;
/** Whole dollars in full, for amounts per person. */
export const dollars = (v) => { const n = Math.round(Math.abs(v)); return `${v < 0 && n ? MINUS : ''}$${n.toLocaleString('en-US')}`; };
export const pct = (x, d = 1) => `${x < 0 ? MINUS : ''}${(Math.abs(x) * 100).toFixed(d)}%`;
export const signedPct = (x) => `${x >= 0 ? '+' : MINUS}${(Math.abs(x) * 100).toFixed(1)}%`;
/** "$22.50" of every $100 */
export const per100 = (share) => `$${(share * 100).toFixed(2)}`;

/**
 * A share of GDP (a fraction) as a percentage, for "5.8% of GDP": one decimal from 0.1% up (the headline numbers),
 * two significant figures below that, and never "0%" for an amount that is not zero.
 */
export function gdpShare(x) {
  const p = Math.abs(x) * 100, s = x < 0 ? MINUS : '';
  if (p === 0) return '0%';
  if (Number(p.toFixed(1)) >= 0.1) return `${s}${p.toFixed(1)}%`;
  if (p >= 0.001) return `${s}${Number(p.toPrecision(2))}%`;
  return `${s === MINUS ? 'above −' : 'under '}0.001%`;
}
/** A share of GDP to three decimals, for the line that says how it was worked out ("5.825%"); smaller ones to four significant figures. */
export const gdpShareExact = (x) => { const p = Math.abs(x) * 100; return `${x < 0 ? MINUS : ''}${p >= 0.1 || p === 0 ? p.toFixed(3) : Number(p.toPrecision(4))}%`; };
/**
 * An amount for each person: whole dollars from $100 up (the headline numbers), cents below that, and never "$0" for an
 * amount that is not zero.
 */
export function perHead(v) {
  const a = Math.abs(v), s = v < 0 ? MINUS : '';
  if (Math.round(a) >= 100) return `${s}$${Math.round(a).toLocaleString('en-US')}`;
  if (Math.round(a * 100) >= 1) return `${s}$${CENTS.format(a)}`;
  return a === 0 ? '$0' : `${s === MINUS ? 'above −' : 'under '}$0.01`;
}
/** A number of people, in full. */
export const people = (n) => n.toLocaleString('en-US');

/**
 * A part of something as a percentage. It never rounds up to 100% or down to 0%: "100%" means all
 * of it. One decimal below 10% and from 99.5% up, whole numbers between.
 */
export function part(x) {
  if (x >= 1) return pct(x, 0);
  if (x > 0.999) return 'over 99.9%';
  if (x < 0.001) return 'under 0.1%';
  const one = (x * 100).toFixed(1);
  return x >= 0.995 || Number(one) < 10 ? `${one}%` : pct(x, 0);
}

/**
 * How an amount compares with the one a year earlier, as the words on a chip, or null when there
 * is nothing to compare it with. A percentage is given only when both amounts are above zero (or
 * this one is zero) and the change is under 1,000%. Against an amount below zero or close to zero
 * a percentage means nothing, so the change is given in dollars.
 */
export function versus(value, prior, period = 'last year') {
  if (prior === null || prior === undefined) return null;
  const moved = (Math.round(value * 100) - Math.round(prior * 100)) / 100;
  if (moved === 0) return `No change vs ${period}`;
  const mark = moved > 0 ? '▲' : '▼';
  const ratio = prior > 0 && value >= 0 ? Math.abs(moved) / prior : null;
  if (ratio === null || Number((ratio * 100).toFixed(1)) >= 1000) return `${mark} ${money(Math.abs(moved))} vs ${period}`;
  // Nothing rounds to "0.0%", and "100%" down means it fell to nothing.
  const by = ratio < 0.0005 ? 'under 0.1%' : moved < 0 && value === 0 ? '100%' : moved < 0 && ratio > 0.999 ? 'over 99.9%' : pct(ratio);
  return `${mark} ${by} vs ${period}`;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthName = (m, short) => (short ? MONTHS[m - 1].slice(0, 3) : MONTHS[m - 1]);
/** "2026-11-25" as "November 25, 2026", or "Nov 25, 2026" where space is tight. */
export const day = (iso, short = false) => { const [y, m, d] = iso.split('-').map(Number); return `${monthName(m, short)} ${d}, ${y}`; };
/** "2026-10-31" as "October 2026", or "Oct 2026" where space is tight. */
export const month = (iso, short = false) => { const [y, m] = iso.split('-').map(Number); return `${monthName(m, short)} ${y}`; };

