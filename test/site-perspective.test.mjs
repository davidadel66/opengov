// "Show amounts as": every amount the site converts, checked against a calculation made here from the published inputs
// in data/export/perspective.json, not from the numbers the site worked out. A share of GDP is the amount over the mean of
// the four quarters BEA published (as text, in millions); real terms are the amount times the base year's price index over
// the amount's own (each the mean of the months published, as text); per person is the amount over the population.
// This runs web/perspective.js over every year and every way of showing amounts: the headline numbers, the pop-ups of the
// main diagram, and the chart of the gap. That index.html prints them is checked in test/site-page.test.mjs.
// Nothing here expects a particular amount, date or count from the saved data; the cases it may not hold are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { MODES, convert, modeLabel, modesOn, kpisIn, modeNote, nodeConv, trendIn, trendHint, howConverted, lower, dollarsOnly, monthsOf, yearOf, cpiSource, cpiWords, methodWords } from '../web/perspective.js';
import { topView, resolve, printed, headline } from '../web/views.js';
import { money, exact, day, month, gdpShare, perHead } from '../web/lib.js';

// Stand-ins for the few browser objects the view code touches: a link element and the page's colours.
class El {
  constructor(tag) { this.tag = tag; this.attrs = {}; this.children = []; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  addEventListener() {}
  append(...kids) { this.children.push(...kids); }
  get textContent() { return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); }
}
globalThis.Node = El;
globalThis.document = { createElement: (tag) => new El(tag), createTextNode: (s) => String(s), documentElement: {} };
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '#ff5d6c' });

const at = (path) => new URL(`../data/export/${path}`, import.meta.url);
const read = (path) => JSON.parse(readFileSync(at(path), 'utf8'));
const index = read('index.json');
const SAVED = index.files?.perspective && existsSync(at(index.files.perspective)) ? read(index.files.perspective) : null;
const textOf = (parts) => (parts ?? []).map((x) => (typeof x === 'string' ? x : x.textContent)).join('');
const hrefs = (parts) => (parts ?? []).filter((x) => typeof x !== 'string').map((x) => x.attrs.href);
const debtBefore = (fy) => { const last = index.fiscal_years.find((y) => y.fiscal_year === fy - 1); return last ? { value: last.debt, date: last.debt_date } : null; };
const close = (a, b) => Math.abs(a - b) <= Math.abs(b) * 1e-12 + 1e-12;

// ---- What each conversion should give, worked out from the published inputs alone ----------------------------------

/** A number published in billions, as text, in dollars, read digit by digit. */
const billionsOf = (text) => { const [whole, frac = ''] = String(text).split('.'); return Number(`${whole}${frac.padEnd(9, '0').slice(0, 9)}`); };
/**
 * A year's GDP in dollars: the mean of its four quarters as BEA publishes them (millions, with commas), or null without
 * four. Before BEA's quarters begin, OMB's figure for the year (Historical Tables, Table 10.1, in billions).
 */
const gdpOwn = (y) => {
  if (y.gdp_source === 'omb_historical_tables') return y.gdp_cell?.table === '10.1' && y.gdp_cell.unit === 'billions' ? billionsOf(y.gdp_cell.text) : null;
  return y.gdp_source === 'bea_nipa' && y.gdp_quarters?.length === 4 ? (y.gdp_quarters.reduce((t, [, v]) => t + Number(v.replace(/,/g, '')), 0) * 1e6) / 4 : null;
};
/** The mean of a list of published index values (three decimals each), worked out in thousandths. */
const mean = (texts) => texts.reduce((t, v) => t + Math.round(Number(v) * 1000), 0) / texts.length / 1000;
/** The index value as published for one month, from any year's list, or null. */
const indexAt = (P, m) => { for (const y of P.years) { const hit = [...y.cpi_months, ...(y.cpi_debt_month ? [y.cpi_debt_month] : [])].find(([k]) => k === m); if (hit) return Number(hit[1]); } return null; };
/** The months a fiscal year's statement covers: from October (from July before fiscal year 1977), as many as the year has. */
const monthsOwn = (y) => { const out = []; let [yy, mm] = y.fiscal_year >= 1977 ? [y.fiscal_year - 1, 10] : [y.fiscal_year - 1, 7]; for (let i = 0; i < y.months; i++) { out.push(`${yy}-${String(mm).padStart(2, '0')}`); if (++mm > 12) { mm = 1; yy++; } } return out; };
/** A year's price index for a flow: the mean of every month the statement covers that BLS published, or null while one is still to come. */
const cpiOwn = (y) => { const got = new Set(y.cpi_months.map(([m]) => m)); return monthsOwn(y).every((m) => got.has(m) || y.cpi_never.includes(m)) && y.cpi_months.length ? mean(y.cpi_months.map(([, v]) => v)) : null; };

/** What `mode` should give for `amount` of year `fy`: { value } or { wait: words the reason must hold }. */
function own(P, amount, fy, mode, onMonth = null) {
  const y = P.years.find((x) => x.fiscal_year === fy), base = P.years.find((x) => x.fiscal_year === P.base?.fiscal_year);
  if (mode === 'dollars') return { value: amount };
  if (mode === 'share') { const g = y && y.gdp_complete && gdpOwn(y); return g ? { value: amount / g } : { wait: y?.gdp_quarters ? `For ${fy} it has published ${y.gdp_quarters.length} of 4. Shown in dollars.` : 'Shown in dollars.' }; }
  if (mode === 'per_person') return y?.population > 0 ? { value: amount / y.population } : { wait: 'Shown in dollars.' };
  const b = base && cpiOwn(base);
  if (onMonth) { const c = indexAt(P, onMonth); return c && b ? { value: (amount * b) / c } : { wait: `${month(`${onMonth}-01`)}` }; }
  const c = y && cpiOwn(y);
  return c && b ? { value: (amount * b) / c } : { wait: 'is not published yet. Shown in dollars.' };
}
/** The words a converted headline number should print: one decimal for a share, whole dollars per person, short money in real terms. */
const short = (mode, v) => (mode === 'share' ? `${(Math.abs(v) * 100).toFixed(1)}%` : mode === 'per_person' ? `$${Math.round(v).toLocaleString('en-US')}` : money(v));

/** Checks one conversion against the calculation made here. */
function checkConv(problems, where, got, want, mode, P, { stock = null } = {}) {
  if (want.wait !== undefined) {
    if (!got.reason || !got.reason.includes(want.wait) || !/Shown in dollars\.$/.test(got.reason)) problems.push(`${where}: should not convert (“…${want.wait}”), gives ${JSON.stringify(got.reason ?? got.text)}`);
    return;
  }
  if (got.reason) { problems.push(`${where}: does not convert: ${got.reason}`); return; }
  if (!close(got.value, want.value)) problems.push(`${where}: ${got.value}, should be ${want.value}`);
  if (mode === 'dollars') { if (got.text !== money(want.value) || got.made) problems.push(`${where}: in dollars prints “${got.text}”`); return; }
  const words = { share: `${gdpShare(want.value)} of GDP`, per_person: `${perHead(want.value)} per person`, real: `${money(want.value)} in ${P.base.fiscal_year} dollars` }[mode];
  if (got.text !== words) problems.push(`${where}: prints “${got.text}”, should be “${words}”`);
  // The line under it names what it was converted with.
  const made = textOf(got.made), links = hrefs(got.made), y = yearOf(P, Number(where.match(/\b(\d{4})\b/)[1]));
  // A share names the GDP it divides by: BEA's four quarters and release, or OMB's table, row and figure as published.
  const omb = mode === 'share' && y.gdp_source === 'omb_historical_tables';
  const need = omb ? [exact(gdpOwn(y)), 'as OMB gives it', `Table 10.1, row ${y.gdp_cell.row}`, `published in billions: ${y.gdp_cell.text}`, ...(P.sources.gdp_early?.edition ? [`Budget for Fiscal Year ${P.sources.gdp_early.edition}`] : [])]
    : mode === 'share' ? [exact(gdpOwn(y)), 'A191RC', day(y.gdp_release), ...y.gdp_quarters.map(([q, v]) => `${q} $${v} million`)]
    : mode === 'per_person' ? [y.population.toLocaleString('en-US'), day(y.population_date), y.population_basis, P.sources.population.find((f) => f.file === y.population_file).title, ...(y.population_substitute ? ['the newest it had published'] : [])]
      : ['CPI-U', 'CUUR0000SA0', ...(stock ? [`CPI-U for ${month(`${stock}-01`)}`] : [])];
  for (const w of need) if (!made.includes(w)) problems.push(`${where}: the line on how it was converted does not name “${w}”: ${made}`);
  // In real terms, the two indexes it multiplies and divides by, each to three decimals (a mean that ends in a half may round either way).
  if (mode === 'real') {
    const m = /× ([\d,.]+) ÷ ([\d,.]+),/.exec(made), [b, c] = m ? m.slice(1).map((x) => Number(x.replace(/,/g, ''))) : [NaN, NaN];
    const want = [cpiOwn(P.years.find((x) => x.fiscal_year === P.base.fiscal_year)), stock ? indexAt(P, stock) : cpiOwn(y)];
    if (!(Math.abs(b - want[0]) <= 0.0005 + 1e-9 && Math.abs(c - want[1]) <= 0.0005 + 1e-9)) problems.push(`${where}: the line multiplies by ${b} and divides by ${c}, should be ${want.map((x) => x.toFixed(4)).join(' and ')}: ${made}`);
    if (!stock && !new RegExp(`÷ ${m?.[2].replace('.', '\\.')}, .*; ${m?.[2].replace('.', '\\.')} is the mean over`).test(made)) problems.push(`${where}: the line does not say what ${m?.[2]} is the mean of`);
  }
  const files = omb ? [y.gdp_cell.url, y.gdp_cell.raw_path] : mode === 'share' ? [P.sources.gdp.url, P.sources.gdp.raw_path] : mode === 'per_person' ? (({ url, raw_path }) => [url, raw_path])(P.sources.population.find((f) => f.file === y.population_file)) : [P.sources.cpi.bls_page, ...cpiFilesOf(P, y, stock)];
  for (const f of files) if (!links.includes(f)) problems.push(`${where}: the line on how it was converted does not link ${f}`);
  // In real terms, the saved files of the price index it links are exactly those its months are in: no other.
  if (mode === 'real') { const want = cpiFilesOf(P, y, stock), got = links.filter((l) => isCpiFile(P, l)); if (JSON.stringify([...got].sort()) !== JSON.stringify([...want].sort())) problems.push(`${where}: the line links the price index's saved files ${got.join(', ')}, should be ${want.join(', ')}`); }
}
/** Whether a link is to a saved file of the price index. */
const isCpiFile = (P, href) => href === P.sources.cpi.raw_path || (P.sources.cpi.files ?? []).some((f) => f.raw_path === href);
/**
 * The saved files of the price index a conversion of year `y` in real terms reads, found here from the months themselves
 * and the range of months each saved file holds (sources.cpi.files): the year's months (for a balance, its own month)
 * and the base year's. Without those ranges, the one file perspective.json names.
 */
function cpiFilesOf(P, y, stock = null) {
  const c = P.sources.cpi, base = P.years.find((x) => x.fiscal_year === P.base.fiscal_year);
  if (!c.files) return [c.raw_path];
  const fileOf = (m) => c.files.find((f) => f.from <= m && m <= f.to)?.raw_path;
  return [...new Set([...(stock ? [stock] : y.cpi_months.map(([m]) => m)), ...base.cpi_months.map(([m]) => m)].map(fileOf))];
}
const none = (problems, what) => assert.equal(problems.length, 0, `${what}: ${problems.length} problems.\n  ${problems.slice(0, 8).join('\n  ')}`);

// ---- A made-up perspective.json, for what the saved one may not hold -------------------------------------------------

/** Years 2028 to 2030, base 2029. 2030 has three quarters of GDP and its August price index still to come; 2028 lost a month BLS never published. */
function madeUp() {
  const months = (fy) => Array.from({ length: 12 }, (_, i) => `${fy - (i < 3 ? 1 : 0)}-${String(((i + 9) % 12) + 1).padStart(2, '0')}`);
  const year = (fy, more = {}) => ({ fiscal_year: fy, period: `October ${fy - 1} to September ${fy}`, months: 12, gdp: 40e12, gdp_complete: true, gdp_source: 'bea_nipa', gdp_quarters: [`${fy - 1}Q4`, `${fy}Q1`, `${fy}Q2`, `${fy}Q3`].map((q, i) => [q, ['39,000,000', '39,500,000', '40,500,000', '41,000,000'][i]]), gdp_release: '2030-11-25', gdp_previous: null, gdp_cell: null, cpi: 400, cpi_months: months(fy).map((m) => [m, '400.000']), cpi_never: [], cpi_complete: true, cpi_debt_month: [`${fy}-09`, '400.000'], population: 350e6, population_date: `${fy}-07-01`, population_file: 'v2030', population_basis: 'resident population', population_substitute: false, ...more });
  const y2028 = year(2028, { cpi: 360, cpi_months: months(2028).filter((m) => m !== '2027-11').map((m) => [m, m === '2028-09' ? '370.000' : '359.000']), cpi_never: ['2027-11'], cpi_debt_month: ['2028-09', '370.000'], gdp_previous: { release: '2029-09-25', value: 36e12 }, gdp: 37e12, gdp_quarters: [['2027Q4', '36,000,000'], ['2028Q1', '36,500,000'], ['2028Q2', '37,500,000'], ['2028Q3', '38,000,000']] });
  y2028.cpi = mean(y2028.cpi_months.map(([, v]) => v));
  const y2030 = year(2030, { gdp: null, gdp_complete: false, gdp_quarters: [['2029Q4', '41,000,000'], ['2030Q1', '41,500,000'], ['2030Q2', '42,000,000']], cpi: null, cpi_months: months(2030).filter((m) => m < '2030-08').map((m) => [m, '410.000']), cpi_complete: false, cpi_debt_month: null, population_date: '2029-07-01', population_substitute: true });
  return {
    base: { fiscal_year: 2029, cpi: 400, months_used: 12, never_published: [] },
    sources: { gdp: { url: 'https://example.invalid/NipaDataQ.txt', raw_path: 'data/raw/bea_nipa/2030-11-25.json', alfred: 'https://example.invalid/alfred?vintage_date=' }, gdp_early: null, cpi: { url: 'https://example.invalid/cpi.csv', raw_path: 'data/raw/fred_CPIAUCNS.json', bls_page: 'https://example.invalid/bls' }, population: [{ file: 'v2030', title: 'Vintage 2030 (made up)', url: 'https://example.invalid/pop.csv', raw_path: 'data/raw/census_population/v2030.json', years: [2020, 2030] }] },
    years: [y2028, year(2029), y2030],
  };
}

// ---- The saved data --------------------------------------------------------------------------------------------------

test('every year of perspective.json and every way of showing amounts: a conversion is the calculation made here from the published quarters, months and population, or says why there is none', { skip: !SAVED && 'no perspective.json is saved' }, () => {
  const P = SAVED, problems = [];
  // The figures perspective.json gives are the ones its published inputs make.
  for (const y of P.years) {
    if (y.gdp_complete && y.gdp_source === 'bea_nipa' && !close(y.gdp, gdpOwn(y))) problems.push(`${y.fiscal_year}: GDP ${y.gdp} is not the mean of its four quarters, ${gdpOwn(y)}`);
    // Before BEA's quarters, OMB's own figure for the year, from its Table 10.1, as published.
    if (y.gdp_complete && y.gdp_source === 'omb_historical_tables' && !(gdpOwn(y) && close(y.gdp, gdpOwn(y)))) problems.push(`${y.fiscal_year}: GDP ${y.gdp} is not OMB's Table 10.1 figure, ${y.gdp_cell?.text} billion`);
    if (y.gdp_complete && !['bea_nipa', 'omb_historical_tables'].includes(y.gdp_source)) problems.push(`${y.fiscal_year}: GDP from ${y.gdp_source}`);
    if (y.cpi_complete && !close(y.cpi, cpiOwn(y))) problems.push(`${y.fiscal_year}: CPI ${y.cpi} is not the mean of its months, ${cpiOwn(y)}`);
    if (!y.gdp_complete && y.gdp !== null) problems.push(`${y.fiscal_year}: a GDP without four quarters`);
    // Every month of the year is published, never published or (for a year in progress) still to come.
    const listed = [...y.cpi_months.map(([m]) => m), ...y.cpi_never];
    if (listed.some((m) => !monthsOf(y).includes(m))) problems.push(`${y.fiscal_year}: a month outside the year is listed`);
  }
  const base = P.years.find((y) => y.fiscal_year === P.base.fiscal_year);
  if (!close(P.base.cpi, cpiOwn(base))) problems.push(`the base ${P.base.cpi} is not fiscal year ${base.fiscal_year}'s mean`);
  // The base is the newest year with a September statement and every month published.
  const qualifies = index.fiscal_years.filter((y) => y.complete && P.years.find((x) => x.fiscal_year === y.fiscal_year)?.cpi_complete).map((y) => y.fiscal_year);
  assert.equal(P.base.fiscal_year, Math.max(...qualifies), 'the base is not the newest year that qualifies');
  assert.deepEqual(modeLabel('real', P), [`${P.base.fiscal_year} dollars`, `${P.base.fiscal_year} $`, `${P.base.fiscal_year} dollars`]);
  // An amount of a trillion dollars in every year, as a flow and (for real terms) as a stock at the end of the year.
  for (const y of P.years) for (const mode of MODES) {
    checkConv(problems, `${y.fiscal_year} ${mode}`, convert(1e12, y.fiscal_year, mode, P), own(P, 1e12, y.fiscal_year, mode), mode, P);
    if (mode === 'real' && y.cpi_debt_month) checkConv(problems, `${y.fiscal_year} real, a stock`, convert(1e12, y.fiscal_year, mode, P, { stock: true, month: y.cpi_debt_month[0] }), own(P, 1e12, y.fiscal_year, mode, y.cpi_debt_month[0]), mode, P, { stock: y.cpi_debt_month[0] });
  }
  none(problems, 'a conversion is not the calculation from the published inputs');
});

test('the headline numbers in every year and every way: each is the calculation made here, total debt in real terms with the price index of its own month, and a share is never printed without four quarters', { skip: !SAVED && 'no perspective.json is saved' }, () => {
  const P = SAVED, problems = [];
  for (const info of index.fiscal_years) {
    const year = read(`fiscal-years/${info.fiscal_year}.json`), base = headline(year, debtBefore(info.fiscal_year));
    for (const mode of MODES) {
      const kpis = kpisIn(base, year, mode, P), where = `${info.fiscal_year} ${mode}`;
      kpis.forEach((k, i) => {
        const debt = i === 2, want = own(P, base[i].sheet.value, info.fiscal_year, mode, debt && mode === 'real' ? base[i].on.slice(0, 7) : null);
        if (mode === 'dollars' || want.wait !== undefined) {
          // Shown in dollars, as views.js gives it; in a converted mode with "not converted" under it.
          if (k.text !== base[i].text || k.unit !== (mode === 'dollars' ? null : 'not converted')) problems.push(`${where} ${k.label}: “${k.text} ${k.unit}” should be the dollars “${base[i].text}”`);
          if (mode !== 'dollars') checkConv(problems, `${where} ${k.label}`, k.conv, want, mode, P);
          return;
        }
        if (k.text !== short(mode, want.value)) problems.push(`${where} ${k.label}: prints ${k.text}, should be ${short(mode, want.value)}`);
        const unit = { share: 'of GDP', real: `${P.base.fiscal_year} dollars`, per_person: 'per person' }[mode];
        if (k.unit !== unit) problems.push(`${where} ${k.label}: the words under it are “${k.unit}”, should be “${unit}”`);
        checkConv(problems, `${where} ${k.label}`, k.conv, want, mode, P, { stock: debt && mode === 'real' ? base[i].on.slice(0, 7) : null });
      });
      // The note over the diagram: in dollars nothing; where nothing of the year converts, why; otherwise that the diagram stays in dollars.
      const note = modeNote(mode, year, P, kpis), failed = kpis.filter((k) => k.conv?.reason);
      if (mode === 'dollars') { if (note !== null) problems.push(`${where}: a note in dollars`); continue; }
      if (failed.length === 3) { if (note !== failed[0].conv.reason) problems.push(`${where}: the note is “${note}”, should be the reason, “${failed[0].conv.reason}”`); continue; }
      if (!note.startsWith(`The diagram stays in dollars of ${info.fiscal_year}. Each pop-up gives the amount `)) problems.push(`${where}: the note is “${note}”`);
      for (const k of failed) if (!note.includes(`${k.label}: `)) problems.push(`${where}: the note does not say ${k.label} is shown in dollars`);
      // The real-terms note names the base year and the months its prices are the mean of.
      if (mode === 'real') { const b = P.years.find((y) => y.fiscal_year === P.base.fiscal_year), got = b.cpi_months.map(([m]) => m); if (!note.includes(`in ${P.base.fiscal_year} dollars, at the average consumer prices of fiscal year ${P.base.fiscal_year} (CPI-U over ${got.length} months, ${month(`${got[0]}-01`)} to ${month(`${got.at(-1)}-01`)}`)) problems.push(`${where}: the note does not name the base year's months: ${note}`); }
    }
    // A share is printed only for a year with four quarters.
    const y = yearOf(P, info.fiscal_year);
    const shares = kpisIn(base, year, 'share', P).filter((k) => /%/.test(k.text));
    if (shares.length && !(y?.gdp_quarters?.length === 4)) problems.push(`${info.fiscal_year}: a share of GDP with ${y?.gdp_quarters?.length ?? 0} quarters`);
    for (const k of shares) if (k.unit !== 'of GDP') problems.push(`${info.fiscal_year}: a share without “of GDP”`);
  }
  none(problems, 'a headline number is not the calculation from the published inputs');
});

test('the pop-ups of the main diagram, at every level of the default year and the top level of every year, in both groupings: the converted amount is the calculation made here from the amount the pop-up gives', { skip: !SAVED && 'no perspective.json is saved' }, () => {
  const P = SAVED, problems = [];
  let n = 0;
  for (const info of index.fiscal_years) {
    const year = read(`fiscal-years/${info.fiscal_year}.json`), detail = info.detail_file ? read(info.detail_file) : null;
    for (const group of ['purpose', 'agency']) {
      const top = () => topView(year, detail, group, debtBefore(info.fiscal_year));
      const visit = (path) => {
        const view = resolve({ top, path: [...path] });
        for (const node of [...view.L, ...view.R]) for (const mode of MODES.filter((m) => m !== 'dollars')) {
          const amount = printed(view, node).sheet, got = nodeConv(view, amount, year, detail, mode, P);
          // USAspending.gov's levels are converted when they cover the statement's months, as every saved year does.
          checkConv(problems, `${info.fiscal_year} ${group} ${mode} / ${view.crumbs.join(' / ')} / ${node.label}`, got, own(P, amount, info.fiscal_year, mode), mode, P);
          n++;
        }
        if (info.fiscal_year === index.default_fiscal_year) for (const x of view.R) if (x.kids) visit([...path, x.id]);
      };
      visit([]);
      if (nodeConv(resolve({ top, path: [] }), 1, year, detail, 'dollars', P) !== null) problems.push('a conversion in dollars');
    }
  }
  assert.ok(n > 100, `only ${n} pop-ups were checked`);
  none(problems, 'a pop-up of the diagram is not the calculation from the published inputs');
});

test('the chart of the gap in every way: each point is the calculation made here, the widest gap named is the widest of the series as shown, and each tooltip and label says what it is in', { skip: !SAVED && 'no perspective.json is saved' }, () => {
  const P = SAVED, problems = [], rows = index.fiscal_years.filter((y) => y.complete);
  for (const info of index.fiscal_years) {
    const year = read(`fiscal-years/${info.fiscal_year}.json`);
    for (const mode of MODES) {
      const T = trendIn(rows, year, mode, P), where = `${info.fiscal_year} ${mode}`;
      const conv = rows.map((r) => ['receipts', 'outlays'].map((k) => own(P, r[k], r.fiscal_year, mode)));
      rows.forEach((r, i) => {
        for (const [j, k] of [[0, 'receipts'], [1, 'outlays']]) {
          const want = conv[i][j];
          if (want.wait !== undefined ? T.points[i][k] !== null : !close(T.points[i][k], want.value)) problems.push(`${where} ${r.fiscal_year} ${k}: ${T.points[i][k]}, should be ${want.value ?? null}`);
        }
        // The tooltip: in, out and the gap in what the mode shows, and (converted) what they were converted with.
        const tip = T.tip(i), gap = own(P, Math.abs(r.balance), r.fiscal_year, mode);
        if (mode !== 'dollars' && gap.value !== undefined) {
          const words = { share: (v) => `${gdpShare(v)} of GDP`, per_person: (v) => `${perHead(v)} per person`, real: (v) => `${money(v)} in ${P.base.fiscal_year} dollars` }[mode];
          if (tip[1] !== `${r.balance < 0 ? 'Gap' : 'Surplus'} ${words(gap.value)}`) problems.push(`${where} ${r.fiscal_year}: the tooltip says “${tip[1]}”`);
          if (!/^(Calculated by OpenGov with |Fiscal year \d{4} is the year whose dollars these are)/.test(tip[2] ?? '')) problems.push(`${where} ${r.fiscal_year}: the tooltip does not say what it was converted with`);
          if (mode === 'share' && !(tip[0].match(/%/g).length === 2 && tip[0].match(/% of GDP/g).length === 2)) problems.push(`${where} ${r.fiscal_year}: a share in the tooltip without “of GDP”: ${tip[0]}`);
        }
      });
      // The widest gap the caption names is the widest in the amounts as shown.
      const drawn = rows.map((r, i) => ({ r, gap: own(P, -r.balance, r.fiscal_year, mode).value })).filter((x) => x.gap !== undefined);
      const widest = drawn.reduce((a, b) => (b.gap > a.gap ? b : a));
      const named = mode === 'dollars' ? money(Math.abs(widest.r.balance)) : { share: `${gdpShare(widest.gap)} of GDP`, per_person: `${perHead(widest.gap)} per person`, real: `${money(widest.gap)} in ${P.base.fiscal_year} dollars` }[mode];
      if (!T.caption.includes(mode === 'dollars' ? `The widest gap was ${named} in ${widest.r.fiscal_year}.` : `The widest gap was in ${widest.r.fiscal_year}: ${named}.`)) problems.push(`${where}: the caption does not name the widest gap, ${named} in ${widest.r.fiscal_year}: ${T.caption}`);
      // The debt sentence stays in dollars, and says so where the rest is converted.
      if (mode !== 'dollars' && /total debt/.test(T.caption) && !T.caption.includes('In dollars of each year, total debt does not move by the same amount')) problems.push(`${where}: the debt sentence does not say it is in dollars`);
      // The labels at the end of the lines: the newest drawn year, with what the amount is in.
      const last = T.points.findLastIndex((p) => p.outlays !== null);
      const unit = { dollars: undefined, share: 'of GDP', per_person: 'per person', real: `${P.base.fiscal_year} dollars` }[mode];
      if (T.ends.at !== last || T.ends.out[1] !== unit || T.ends.in[1] !== unit) problems.push(`${where}: the end labels are ${JSON.stringify(T.ends)}`);
      if (mode === 'per_person') for (const r of rows.filter((x) => yearOf(P, x.fiscal_year)?.population_substitute)) if (!T.caption.includes(`${r.fiscal_year} divides by the population on ${day(yearOf(P, r.fiscal_year).population_date)}, the newest the Census Bureau had published`)) problems.push(`${where}: the caption does not say ${r.fiscal_year} uses a substitute population`);
    }
  }
  none(problems, 'the chart of the gap is not the calculation from the published inputs');
});

// ---- Made-up cases ---------------------------------------------------------------------------------------------------

test('made-up: a share needs all four quarters, a price index every month (a month BLS never published is left out of the mean), and a stock its own month', () => {
  const P = madeUp(), problems = [];
  // 2028: four quarters and eleven months (November 2027 never published). Its GDP was revised, and the pop-up says from what.
  for (const mode of MODES) checkConv(problems, `2028 ${mode}`, convert(5e11, 2028, mode, P), own(P, 5e11, 2028, mode), mode, P);
  const s = convert(5e11, 2028, 'share', P);
  assert.ok(textOf(s.made).includes("BEA revised this year's GDP in its release of November 25, 2030: it was $36,000,000,000,000.00 before, in its release of September 25, 2029. "), textOf(s.made));
  assert.ok(hrefs(s.made).includes('https://example.invalid/alfred?vintage_date=2030-11-25'), 'no link to GDP as of the release');
  assert.ok(textOf(convert(5e11, 2028, 'real', P).made).includes('BLS never published November 2027'));
  // A stock in real terms uses its month's index, not the year's mean: 400 ÷ 370.
  const debt = convert(370, 2028, 'real', P, { stock: true, month: '2028-09' });
  assert.ok(close(debt.value, 400), String(debt.value));
  assert.match(textOf(debt.made), /× 400\.000 ÷ 370\.000, .*370\.000 is CPI-U for September 2028 as published/);
  // 2030: three quarters, so no share, and the sentence says so; its August index is not out, so no real terms for its flows; per person uses a substitute and says so.
  assert.deepEqual(convert(1, 2030, 'share', P), { reason: 'A share of GDP is given once BEA has published all four quarters of the fiscal year. For 2030 it has published 3 of 4. Shown in dollars.' });
  assert.deepEqual(convert(1, 2030, 'real', P), { reason: 'The price index for August 2030 is not published yet. Shown in dollars.' });
  assert.deepEqual(convert(1, 2030, 'real', P, { stock: true, month: '2030-11' }), { reason: 'The price index for November 2030 is not published yet. Shown in dollars.' });
  assert.deepEqual(convert(1, 2028, 'real', P, { stock: true, month: '2027-11' }), { reason: 'BLS never published the price index for November 2027, the month of this figure. Shown in dollars.' });
  // The page cannot know whether the Census Bureau has published the year's own July 1 since, so it does not say.
  assert.ok(textOf(convert(7e8, 2030, 'per_person', P).made).includes('on July 1, 2029 (resident population), the newest it had published when OpenGov last downloaded its estimates, standing in for July 1, 2030 · '));
  assert.doesNotMatch(textOf(convert(7e8, 2030, 'per_person', P).made), /not published/);
  assert.equal(convert(7e8, 2030, 'per_person', P).text, '$2.00 per person');
  // A year the file does not have.
  for (const mode of ['share', 'real', 'per_person']) assert.match(convert(1, 2040, mode, P).reason, /^OpenGov has no .* for fiscal year 2040\. Shown in dollars\.$/);
  none(problems, 'a made-up conversion');
});

test('made-up: in real terms the pop-up links the saved files its months are in, each named by the months it holds: both of a fiscal year across two decades, a balance\'s own month\'s, and the base year\'s; never only the newest', () => {
  const P = madeUp(), decade = (y) => ({ raw_path: `data/raw/bls_cpi/${y}.json`, from: `${y}-01`, to: `${y + 9}-12` });
  // Saved by decade: 2020–2029 and 2030–2039 (the newest, holding only what is published). Fiscal year 2030 runs October 2029 to September 2030.
  P.sources.cpi = { ...P.sources.cpi, raw_path: 'data/raw/bls_cpi/2030.json', files: [decade(2020), { ...decade(2030), to: '2030-07' }] };
  const y2030 = P.years.find((y) => y.fiscal_year === 2030);
  Object.assign(y2030, { cpi_complete: true, cpi: 410, cpi_months: y2030.cpi_months.filter(([m]) => m < '2030-08').concat([['2030-08', '410.000'], ['2030-09', '410.000']]) });
  P.sources.cpi.files[1].to = '2030-09';
  // As perspective.json gives them: each year's files, and the file of its balance's month.
  const fileOf = (m) => P.sources.cpi.files.find((f) => f.from <= m && m <= f.to).raw_path;
  for (const y of P.years) Object.assign(y, { cpi_raw_paths: [...new Set(y.cpi_months.map(([m]) => fileOf(m)))].sort(), cpi_debt_raw_path: y.cpi_debt_month ? fileOf(y.cpi_debt_month[0]) : null });
  P.base = { ...P.base, fiscal_year: 2030, cpi: 410 };
  const hrefsOf = (c) => hrefs(c.made).filter((x) => /bls_cpi/.test(x));
  const wordsOf = (c) => c.made.filter((x) => typeof x !== 'string' && /bls_cpi/.test(x.attrs.href)).map((x) => x.textContent);
  // A flow of 2029 (every month in the 2020s) against the base year 2030 (in both decades).
  assert.deepEqual(hrefsOf(convert(1e9, 2029, 'real', P)), ['data/raw/bls_cpi/2020.json', 'data/raw/bls_cpi/2030.json']);
  assert.deepEqual(wordsOf(convert(1e9, 2029, 'real', P)), ['see the saved data, Jan 2020 to Dec 2029 ↗', 'see the saved data, Jan 2030 to Sep 2030 ↗']);
  // A balance at the end of September 2028: its month's file, and the base year's.
  assert.deepEqual(hrefsOf(convert(1e9, 2028, 'real', P, { stock: true, month: '2028-09' })), ['data/raw/bls_cpi/2020.json', 'data/raw/bls_cpi/2030.json']);
  // With the base year in one decade, a year of another links both, and only those.
  P.base = { ...P.base, fiscal_year: 2029, cpi: 400 };
  assert.deepEqual(hrefsOf(convert(1e9, 2028, 'real', P)), ['data/raw/bls_cpi/2020.json']);
  assert.deepEqual(hrefsOf(convert(1e9, 2030, 'real', P)), ['data/raw/bls_cpi/2020.json', 'data/raw/bls_cpi/2030.json']);
  assert.deepEqual(hrefsOf(convert(1e9, 2029, 'real', P, { stock: true, month: '2030-09' })), ['data/raw/bls_cpi/2020.json', 'data/raw/bls_cpi/2030.json']);
  const problems = [];
  for (const fy of [2028, 2029, 2030]) checkConv(problems, `${fy} real`, convert(1e12, fy, 'real', P), own(P, 1e12, fy, 'real'), 'real', P);
  none(problems, 'a made-up conversion in real terms');
});

test('made-up: in a year without four quarters the headline stays in dollars and the note gives the reason; where only total debt cannot be converted, the note names it', () => {
  const P = madeUp();
  const year = { fiscal_year: 2030, complete: true, record_date: '2030-09-30', period: 'October 2029 to September 2030', figures: { 'receipts.total': { id: 'receipts.total', label: 'Receipts', value: 6e12, prior: null, rows: [], date: '2030-09-30' }, 'outlays.total': { id: 'outlays.total', label: 'Outlays', value: 8e12, prior: null, rows: [], date: '2030-09-30' }, balance: { id: 'balance', label: 'Balance', value: -2e12, prior: null, rows: [], date: '2030-09-30' }, 'debt.total': { id: 'debt.total', label: 'Total debt', value: 45e12, prior: 43e12, rows: [], date: '2030-09-30' } } };
  const base = [{ label: 'Collected', text: '$6.00T', sheet: { value: 6e12 } }, { label: 'Borrowed', text: '$2.00T', sheet: { value: 2e12 } }, { label: 'Total debt', text: '$45.0T', sheet: { value: 45e12 }, on: '2030-09-30' }];
  const share = kpisIn(base, year, 'share', P);
  assert.deepEqual(share.map((k) => [k.text, k.unit]), [['$6.00T', 'not converted'], ['$2.00T', 'not converted'], ['$45.0T', 'not converted']]);
  assert.equal(modeNote('share', year, P, share), 'A share of GDP is given once BEA has published all four quarters of the fiscal year. For 2030 it has published 3 of 4. Shown in dollars.');
  // Per person converts all three; the note says the diagram stays in dollars and what each pop-up divides by.
  const each = kpisIn(base, year, 'per_person', P);
  assert.deepEqual(each.map((k) => [k.text, k.unit]), [['$17,143', 'per person'], ['$5,714', 'per person'], ['$128,571', 'per person']]);
  assert.equal(modeNote('per_person', year, P, each), "The diagram stays in dollars of 2030. Each pop-up gives the amount for each person: the amount divided by the Census Bureau's estimate of the population on July 1, 2029, the newest it had published when OpenGov last downloaded its estimates.");
  // Real terms in 2029, the base: flows at the year's mean, total debt at September 2029's index. All three convert.
  const y2029 = { ...year, fiscal_year: 2029 }, debt2029 = { ...base[2], on: '2029-09-30' };
  const real = kpisIn([...base.slice(0, 2), debt2029], y2029, 'real', P);
  assert.deepEqual(real.map((k) => [k.text, k.unit]), [['$6.00T', '2029 dollars'], ['$2.00T', '2029 dollars'], ['$45.0T', '2029 dollars']]);
  assert.equal(modeNote('real', y2029, P, real), 'The diagram stays in dollars of 2029. Each pop-up gives the amount in 2029 dollars, at the average consumer prices of fiscal year 2029 (CPI-U over 12 months, October 2028 to September 2029).');
  // Total debt counted to a day whose month has no index yet (a year in progress): the flows convert, total debt stays in dollars and the note says so.
  const later = kpisIn([...base.slice(0, 2), { ...base[2], on: '2030-11-02' }], y2029, 'real', P);
  assert.deepEqual(later.map((k) => [k.text, k.unit]), [['$6.00T', '2029 dollars'], ['$2.00T', '2029 dollars'], ['$45.0T', 'not converted']]);
  assert.equal(modeNote('real', y2029, P, later), 'The diagram stays in dollars of 2029. Each pop-up gives the amount in 2029 dollars, at the average consumer prices of fiscal year 2029 (CPI-U over 12 months, October 2028 to September 2029). Total debt: the price index for November 2030 is not published yet. Shown in dollars.');
  // A year in progress whose statement month has no index yet: nothing converts, and the two months differ (the flows'
  // August, total debt's November). The note gives the one reason that holds for all three, the earlier month.
  const now = { ...year, complete: false, record_date: '2030-08-31', period: 'October 2029 to August 2030' };
  const waiting = kpisIn([...base.slice(0, 2), { ...base[2], on: '2030-11-02' }], now, 'real', P);
  assert.deepEqual(waiting.map((k) => k.conv.reason), ['August', 'August', 'November'].map((m) => `The price index for ${m} 2030 is not published yet. Shown in dollars.`));
  assert.equal(modeNote('real', now, P, waiting), 'The price index for August 2030 is not published yet. Shown in dollars.');
  assert.equal(modeNote('real', now, P, [waiting[2], ...waiting.slice(0, 2)]), 'The price index for August 2030 is not published yet. Shown in dollars.', 'the reason is a flow\'s whatever the order');
});

test('made-up: the switch offers a way only when it converts some year; the sections that stay in dollars say so only in a converted mode; a USAspending.gov level covering other months than the statement is not converted', () => {
  const P = madeUp();
  assert.deepEqual(modesOn(P, [2028, 2029, 2030]), { dollars: true, share: true, real: true, per_person: true });
  assert.deepEqual(modesOn(P, [2030]), { dollars: true, share: false, real: false, per_person: true });
  assert.deepEqual(modesOn(P, [2015]), { dollars: true, share: false, real: false, per_person: false });
  assert.deepEqual(modesOn(null, [2028]), { dollars: true, share: false, real: false, per_person: false });
  assert.deepEqual(modesOn({ ...P, base: { ...P.base, fiscal_year: 2031 } }, [2028, 2029]).real, false, 'real terms without a base year in the file');
  for (const id of ['debt', 'interest', 'trust-funds']) {
    assert.equal(dollarsOnly(id, 'dollars'), null);
    for (const mode of ['share', 'real', 'per_person']) assert.match(dollarsOnly(id, mode), /^This section stays in dollars of each year whatever Show amounts as says: /);
  }
  const usa = { headL: 'USAspending.gov · committed' }, treasury = { headL: 'Where it comes from' }, year = { fiscal_year: 2029 };
  assert.equal(nodeConv(usa, 4e11, year, { same_period: false, period: 'October 2028 to June 2029' }, 'share', P).reason, "USAspending.gov's figures here cover October 2028 to June 2029, not the months of Treasury's statement, so they are not converted. Shown in dollars.");
  assert.ok(close(nodeConv(usa, 4e11, year, { same_period: true }, 'share', P).value, 0.01));
  assert.ok(close(nodeConv(treasury, 4e11, year, { same_period: false }, 'share', P).value, 0.01));
  assert.equal(nodeConv(treasury, 4e11, year, null, 'dollars', P), null);
});

test('made-up chart of the gap: the widest gap is found in the amounts as shown, a year that cannot be converted is not drawn and the caption says why, and a year standing in for its own July 1 is named', () => {
  const P = madeUp();
  // In dollars 2029 has the wider gap ($2.10T against $2.00T); as a share of GDP 2028 does (2.00/37 against 2.10/40).
  const rows = [{ fiscal_year: 2028, receipts: 5e12, outlays: 7e12, balance: -2e12, debt: 30e12 }, { fiscal_year: 2029, receipts: 5.4e12, outlays: 7.5e12, balance: -2.1e12, debt: 32e12 }, { fiscal_year: 2030, receipts: 6e12, outlays: 8e12, balance: -2e12, debt: 34e12 }];
  const year = { fiscal_year: 2029, complete: true, figures: { 'debt.total': { prior: 30e12 } } };
  const share = trendIn(rows, year, 'share', P);
  assert.ok(share.caption.includes(`The widest gap was in 2028: ${gdpShare(2e12 / 37e12)} of GDP.`), share.caption);
  assert.ok(trendIn(rows, year, 'dollars', P).caption.includes('The widest gap was $2.10T in 2029.'));
  // 2030 has three quarters: no point, and the caption says why.
  assert.deepEqual(share.points.map((p) => p.outlays === null), [false, false, true]);
  assert.ok(share.caption.includes(' 2030 is not drawn: a share of GDP is given once BEA has published all four quarters of the fiscal year. For 2030 it has published 3 of 4.'), share.caption);
  assert.deepEqual([share.ends.at, share.ends.out, share.ends.in], [1, [`Out ${gdpShare(7.5e12 / 40e12)}`, 'of GDP'], [`In ${gdpShare(5.4e12 / 40e12)}`, 'of GDP']]);
  assert.deepEqual(share.tip(2), ['2030: in $6.00T, out $8.00T', 'Gap $2.00T', 'A share of GDP is given once BEA has published all four quarters of the fiscal year. For 2030 it has published 3 of 4. Shown in dollars.']);
  // Per person: 2030 divides by July 1, 2029, and the caption says so; the debt sentence stays in dollars and says so.
  const each = trendIn(rows, year, 'per_person', P);
  assert.ok(each.caption.includes(' 2030 divides by the population on July 1, 2029, the newest the Census Bureau had published when OpenGov last downloaded its estimates.'), each.caption);
  assert.ok(each.caption.endsWith('In dollars of each year, total debt does not move by the same amount: in 2029 the gap was $2.10T and total debt rose by $2.00T.'), each.caption);
  assert.deepEqual(each.tip(0), [`2028: in ${perHead(5e12 / 350e6)} per person, out ${perHead(7e12 / 350e6)} per person`, `Gap ${perHead(2e12 / 350e6)} per person`, "Calculated by OpenGov with the Census Bureau's population on July 1, 2028"]);
  // Real terms: 2028's flows at its own mean of eleven months; the base year says it is the base.
  const real = trendIn(rows, year, 'real', P);
  assert.ok(close(real.points[0].outlays, (7e12 * 400) / mean(P.years[0].cpi_months.map(([, v]) => v))));
  assert.equal(real.tip(1)[2], 'Fiscal year 2029 is the year whose dollars these are');
});

test('made-up: a reason after a colon keeps a name\'s capitals; a section with a chart since 1940 says the chart follows the switch; the chart\'s tooltips end with where the year comes from; OMB\'s GDP and each count of the population are named', () => {
  assert.equal(lower('OpenGov has no GDP for fiscal year 2031.'), 'OpenGov has no GDP for fiscal year 2031.');
  assert.equal(lower('BLS never published the price index.'), 'BLS never published the price index.');
  assert.equal(lower('USAspending.gov\'s figures here cover June.'), 'USAspending.gov\'s figures here cover June.');
  assert.equal(lower('A share of GDP is given once …'), 'a share of GDP is given once …');
  // A year the file does not have: the caption says why it is not drawn, with OpenGov's name as it is.
  const P = madeUp(), rows = [{ fiscal_year: 2029, receipts: 5e12, outlays: 7e12, balance: -2e12, debt: 30e12, source: 'Treasury, statement of September 2029' }, { fiscal_year: 2031, receipts: 5e12, outlays: 7e12, balance: -2e12, debt: 32e12, source: 'Treasury, statement of September 2031' }];
  const year = { fiscal_year: 2029, complete: true, figures: { 'debt.total': { prior: 28e12 } } };
  assert.ok(trendIn(rows, year, 'share', P).caption.includes(' 2031 is not drawn: OpenGov has no GDP for fiscal year 2031.'));
  // Each tooltip ends with where its amounts come from; in dollars after the move in total debt, converted after how.
  assert.deepEqual(trendIn(rows, year, 'dollars', P).tip(1), ['2031: in $5.00T, out $7.00T', 'Gap $2.00T', 'Treasury, statement of September 2031 · Total debt rose by $2.00T']);
  assert.equal(trendIn(rows, year, 'share', P).tip(0)[2], "Calculated by OpenGov with BEA's GDP for fiscal year 2029 · Treasury, statement of September 2029");
  // A sentence on where the amounts come from goes after the first, and more words for one year's tooltip at its end.
  const T = trendIn(rows, year, 'dollars', P, { intro: 'Made up.', extra: (i) => (i === 0 ? 'Both compilers.' : null) });
  assert.ok(T.caption.startsWith('The shaded area is the gap between what was spent and what was collected each year: the deficit. Made up. The widest gap'), T.caption);
  assert.equal(T.tip(0)[2], 'Treasury, statement of September 2029 · Both compilers.');
  // OMB's GDP before BEA's quarters, in the tooltip and the caption; each count of the population where they differ.
  const early = { ...P, years: [{ ...P.years[0], fiscal_year: 1946, gdp_source: 'omb_historical_tables', gdp_quarters: null, population_basis: 'resident population plus armed forces overseas; excludes Alaska and Hawaii' }, { ...P.years[0], fiscal_year: 1947, gdp_source: 'omb_historical_tables', gdp_quarters: null, population_basis: 'resident population plus armed forces overseas; excludes Alaska and Hawaii' }, { ...P.years[1], fiscal_year: 1948 }] };
  assert.equal(trendHint('share', 1946, early), "Calculated by OpenGov with OMB's GDP for fiscal year 1946 (Historical Tables, Table 10.1)");
  assert.equal(trendHint('share', 1948, early), "Calculated by OpenGov with BEA's GDP for fiscal year 1948");
  assert.equal(howConverted('share', [1946, 1947, 1948], early), "Each year is divided by its own gross domestic product (BEA, the mean of its four quarters; for 1946 to 1947, OMB's figure in its Historical Tables, Table 10.1, since BEA's quarters begin later).");
  assert.equal(howConverted('per_person', [1946, 1947, 1948], early), "Each year is divided by the Census Bureau's estimate of the population on the July 1 inside it. The count is the resident population plus armed forces overseas, without Alaska and Hawaii for 1946 to 1947; and the resident population for 1948.");
  assert.equal(howConverted('per_person', [1948], early), "Each year is divided by the Census Bureau's estimate of the population on the July 1 inside it.");
  // The sections that end with a chart since 1940 say the chart follows the switch; without it, that the section stays in dollars.
  for (const id of ['debt', 'interest']) {
    assert.match(dollarsOnly(id, 'share', { chart: true }), /stay in dollars of each year whatever Show amounts as says: .* The chart of (the debt|interest) since 1940, at the end, follows Show amounts as\.$/);
    assert.match(dollarsOnly(id, 'share'), /^This section stays in dollars/);
    assert.equal(dollarsOnly(id, 'dollars', { chart: true }), null);
  }
  assert.match(dollarsOnly('trust-funds', 'real', { chart: true }), /^This section stays in dollars/);
});

// ---- Where the price index comes from ----------------------------------------------------------------------------------

test('the words about the price index name where its numbers come from, from perspective.json: its publisher, and FRED only while FRED republishes the copy read', () => {
  const wordsOf = (made) => made.map((x) => (typeof x === 'string' ? x : x.textContent)).join('');
  const real = (cpi) => { const P = madeUp(); P.sources.cpi = { ...P.sources.cpi, ...cpi }; return { P, made: wordsOf(convert(1e9, 2029, 'real', P).made), method: methodWords(P).find((m) => m.mode === 'real').words }; };
  // A file from before `publisher` and `republished_by`: FRED is known only by the source key.
  const old = real({ source: 'fred_CPIAUCNS', url: 'https://example.invalid/fred.csv' });
  assert.deepEqual(cpiSource(old.P), { publisher: 'U.S. Bureau of Labor Statistics', series: 'CUUR0000SA0', republished: { name: 'FRED', series: 'CPIAUCNS', url: 'https://example.invalid/fred.csv' }, page: 'https://example.invalid/bls' });
  for (const words of [old.made, old.method, cpiWords(old.P)]) assert.match(words, /the U\.S\. Bureau of Labor Statistics' series CUUR0000SA0, not seasonally adjusted, as FRED republishes it \(series CPIAUCNS\)/);
  // The fields P1 adds, while FRED's copy is read: the same words, from the fields.
  const named = real({ source: 'fred_CPIAUCNS', publisher: 'U.S. Bureau of Labor Statistics', republished_by: { name: 'FRED', series: 'CPIAUCNS', url: 'https://example.invalid/fred' } });
  assert.match(named.made, /as FRED republishes it \(series CPIAUCNS\)/);
  // The publisher's own copy (republished_by null), whatever the source key says: FRED is named nowhere.
  for (const cpi of [{ source: 'bls_cpi', publisher: 'U.S. Bureau of Labor Statistics', republished_by: null }, { source: 'fred_CPIAUCNS', publisher: 'U.S. Bureau of Labor Statistics', republished_by: null }, {}]) {
    const own = real(cpi);
    assert.equal(cpiSource(own.P).republished, null, JSON.stringify(cpi));
    for (const words of [own.made, own.method, cpiWords(own.P), ...methodWords(own.P).map((m) => m.words)]) assert.doesNotMatch(words, /\bFRED\b/, JSON.stringify(cpi));
    assert.match(own.made, /CPI-U is the U\.S\. Bureau of Labor Statistics' series CUUR0000SA0, not seasonally adjusted · /);
  }
  // Another publisher's name is used as given.
  assert.match(cpiWords({ sources: { cpi: { publisher: 'Bureau of Labor Statistics', bls_series: 'CUUR0000SA0', republished_by: null } } }), /^Bureau of Labor Statistics' series CUUR0000SA0/);
  // Without perspective.json there is only Dollars.
  assert.deepEqual(methodWords(null).map((m) => m.mode), ['dollars']);
  assert.deepEqual(methodWords(madeUp()).map((m) => [m.mode, m.label]), [['dollars', 'Dollars'], ['share', '% of GDP'], ['real', '2029 dollars'], ['per_person', 'Per person']]);
});
