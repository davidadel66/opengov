// Shared by the design demos: data loading, formatting, the top ledger bar, and the source block.
// The demos read the JSON export (data/export/), which is built from the same data as the database.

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
export const loadIndex = () => getJson('../data/export/index.json');
export const loadYear = (fy) => getJson(`../data/export/fiscal-years/${fy}.json`);
export const loadDebt = () => getJson('../data/export/debt.json');

const MINUS = '−';
const sig3 = (n) => (n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2));
export function money(v) {
  if (v === null || v === undefined) return '—';
  const a = Math.abs(v);
  const s = v < 0 ? MINUS : '';
  if (a >= 1e12) return `${s}$${sig3(a / 1e12)}T`;
  if (a >= 1e9) return `${s}$${sig3(a / 1e9)}B`;
  if (a >= 1e6) return `${s}$${sig3(a / 1e6)}M`;
  return `${s}$${Math.round(a).toLocaleString('en-US')}`;
}
export const exact = (v) => `${v < 0 ? MINUS : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const pct = (x, d = 1) => `${x < 0 ? MINUS : ''}${(Math.abs(x) * 100).toFixed(d)}%`;
export const signedPct = (x) => `${x >= 0 ? '+' : MINUS}${(Math.abs(x) * 100).toFixed(1)}%`;
export const change = (f) => (f.prior ? (f.value - f.prior) / Math.abs(f.prior) : null);
/** "$22.50" of every $100 */
export const per100 = (share) => `$${(share * 100).toFixed(2)}`;

// Eight hues that stay distinguishable on a dark surface, plus a neutral for "everything else".
export const HUES = ['#4a94e8', '#e0763a', '#2fb39a', '#d6a23a', '#d9669a', '#58b368', '#9b8cf0', '#e0706a'];
export const NEUTRAL = '#6f7b8c';
export const BORROWED = '#3b4656';

let tipEl;
export function tip(evt, title, lines = []) {
  tipEl ??= document.body.appendChild(h('div', { class: 'tip', hidden: true }));
  tipEl.replaceChildren(h('b', {}, title), ...lines.map((l) => h('div', {}, l)));
  tipEl.hidden = false;
  const r = tipEl.getBoundingClientRect();
  const x = evt.clientX + 16 + r.width > innerWidth ? evt.clientX - r.width - 12 : evt.clientX + 16;
  const y = evt.clientY + 16 + r.height > innerHeight ? evt.clientY - r.height - 12 : evt.clientY + 16;
  tipEl.style.left = `${Math.max(6, x)}px`;
  tipEl.style.top = `${Math.max(6, y)}px`;
}
export const hideTip = () => tipEl && (tipEl.hidden = true);

/** The ledger bar across the top. onPick(figureId) fires when a chip is clicked. */
export function renderTopbar(el, { index, year, onYear, onPick, demo }) {
  const F = year.figures;
  const years = index.fiscal_years.map((y) => y.fiscal_year);
  const i = years.indexOf(year.fiscal_year);
  const bal = F['balance'].value;
  const chip = (k, id, text, cls = '') => h('button', { class: 'chip', onclick: () => onPick?.(id), title: 'See where this number comes from' }, h('span', { class: 'k' }, k), h('span', { class: `v ${cls}` }, text));
  el.replaceChildren(
    h('a', { class: 'brand', href: 'index.html' }, 'OpenGov'),
    h(
      'div',
      { class: 'ledger' },
      chip('Money in', 'receipts.total', `+${money(F['receipts.total'].value)}`, 'pos'),
      chip('Money out', 'outlays.total', `${MINUS}${money(F['outlays.total'].value)}`),
      chip(bal < 0 ? 'Deficit' : 'Surplus', 'balance', money(bal), bal < 0 ? 'neg' : 'pos'),
      chip('National debt', 'debt.total', money(F['debt.total'].value)),
    ),
    h('div', { class: 'spacer' }),
    demo ? h('span', { class: 'dim', style: 'font-size:12px' }, demo) : null,
    h(
      'div',
      { class: 'turn' },
      h('button', { 'aria-label': 'Previous fiscal year', disabled: i <= 0, onclick: () => onYear(years[i - 1]) }, '‹'),
      h('div', { class: 'year' }, `Fiscal year ${year.fiscal_year}`, h('small', {}, year.complete ? year.period : `In progress: ${year.period}`)),
      h('button', { 'aria-label': 'Next fiscal year', disabled: i >= years.length - 1, onclick: () => onYear(years[i + 1]) }, '›'),
    ),
  );
}

const DATASET = {
  mts_table_9: 'Monthly Treasury Statement, Table 9',
  mts_table_5: 'Monthly Treasury Statement, Table 5',
  mts_table_1: 'Monthly Treasury Statement, Table 1',
  debt_outstanding: 'Historical Debt Outstanding',
  debt_to_penny: 'Debt to the Penny',
};

/** "Where this number comes from": the exact amount, the Treasury rows, and a link to check them. */
export function sourceBlock(fig) {
  const shown = fig.rows.slice(0, 6);
  return h(
    'div',
    { class: 'source' },
    h('div', { class: 'exact num' }, exact(fig.value)),
    h('p', {}, `U.S. Treasury, ${DATASET[fig.src] ?? fig.src}, dated ${fig.date}. `, fig.rows.length > 1 ? `Sum of ${fig.rows.length} published rows.` : 'One published row, copied as is.'),
    h(
      'table',
      { class: 'rows' },
      shown.map(([line, name, amount]) => h('tr', {}, h('td', {}, line ? `Line ${line}: ` : '', name ?? 'Total public debt outstanding'), h('td', {}, Number(amount).toLocaleString('en-US', { maximumFractionDigits: 0 })))),
      fig.rows.length > shown.length ? h('tr', {}, h('td', { colspan: 2 }, `…and ${fig.rows.length - shown.length} more rows`)) : null,
    ),
    h('p', {}, h('a', { href: fig.verify_url, target: '_blank', rel: 'noopener' }, 'Ask Treasury for these exact rows ↗')),
  );
}

/** A panel body for a plain figure (used by the ledger chips). */
export function figurePanel(fig, year) {
  const ch = change(fig);
  return [
    h('p', { class: 'kicker' }, `Fiscal year ${year.fiscal_year}`),
    h('h2', {}, fig.label),
    h('div', { class: 'big' }, money(fig.id === 'balance' ? Math.abs(fig.value) : fig.value)),
    fig.desc ? h('p', {}, fig.desc) : null,
    ch === null ? null : h('p', { class: 'dim' }, `${signedPct(ch)} compared with ${year.complete ? 'the year before' : 'the same months a year earlier'}.`),
    h('h3', {}, 'Where this number comes from'),
    sourceBlock(fig),
  ];
}

export function openPanel(panel, body) {
  panel.replaceChildren(h('button', { class: 'close', 'aria-label': 'Close', onclick: () => (panel.hidden = true) }, '×'), ...body.flat().filter(Boolean));
  panel.hidden = false;
  panel.scrollTop = 0;
}
