// A miniature edition of OMB's Historical Tables and Public Budget Database, laid out as OMB lays them out (the header
// cells, year rows and columns, placeholders and function rows that src/history.mjs reads), for the Budget for fiscal
// year 2031: fiscal years 2029 and 2030 actual, 2031 an estimate. Its amounts are those of the miniature statement in
// fixture.mjs (fiscal year 2030, and 2029 from the statement's prior-year column), written in OMB's units: millions of
// dollars in the tables (500.10 dollars is "0.0005001"), thousands in the database. Every table agrees with itself, with
// the others, and with that statement. Each file is { rows: [{ line, cells }], request }, as fetch.mjs saves it.

import { letter, DATABASE } from '../src/omb.mjs';
import { FUNCTIONS } from '../src/history.mjs';

export const EDITION = 2031;
export const ACTUAL = [2029, 2030];
const ESTIMATE = 2031;

/** Dollars written in units of 10^zeros dollars, exactly: 500.1 in millions is "0.0005001". */
export function units(dollars, zeros) {
  const cents = BigInt(Math.round(dollars * 100));
  const neg = cents < 0n, digits = (neg ? -cents : cents).toString().padStart(zeros + 3, '0');
  const int = digits.slice(0, -(zeros + 2)), frac = digits.slice(-(zeros + 2)).replace(/0+$/, '');
  return `${neg ? '-' : ''}${int}${frac ? `.${frac}` : ''}`;
}
const M = (d) => units(d, 6), B = (d) => units(d, 9), K = (d) => units(d, 3);

/** The amounts of each year, in dollars. 2029 is the statement's prior-year column; 2031 is made up. */
export const DATA = {
  2029: { receipts: { individual: 400, corporation: 0, social: 299.9, excise: 0, estate: 5, customs: 0, misc: 0 }, functions: { '050': 400, '270': 10, '650': 600, '950': -5 }, gdp: 7049, debt: { gross: 3800, accounts: 1000, public: 2800, fed: 450 } },
  2030: { receipts: { individual: 500.1, corporation: 0, social: 299.9, excise: 0, estate: 5, customs: 0, misc: 0 }, functions: { '050': 400, '270': 10, '650': 600, '950': -5 }, gdp: 8050, debt: { gross: 4000, accounts: 1000, public: 2900, fed: 500 } },
  2031: { receipts: { individual: 600, corporation: 10, social: 300, excise: 1, estate: 5, customs: 2, misc: 3 }, functions: { '050': 500, '270': 10, '650': 650, '950': -6 }, gdp: 9000, debt: { gross: 4300, accounts: 1100, public: 3200, fed: 550 } },
};
const total = (o) => Object.values(o).reduce((t, v) => t + v, 0);
const share = (amount, gdp) => String(Math.round((amount / gdp) * 1000) / 10);
const fnAmount = (fy, code) => DATA[fy].functions[code] ?? 0;
const yearLabel = (fy) => (fy === ESTIMATE ? `${fy} estimate` : String(fy));
const YEARS = [...ACTUAL, ESTIMATE];

const table = (title, header, body) => [{ line: 1, cells: { A: title } }, ...header, ...body].map((r, i) => ({ line: r.line ?? i + 1, cells: r.cells ?? r }));

function byRows(t) {
  const R = (fy) => DATA[fy].receipts;
  const other = (fy) => R(fy).estate + R(fy).customs + R(fy).misc;
  switch (t) {
    case '1.1': return table('Table 1.1 - SUMMARY OF RECEIPTS, OUTLAYS, AND SURPLUSES OR DEFICITS ( - ):  1789 - 2030', [{ A: '(in millions of dollars)' }, { A: 'Year', B: 'Total', E: 'On-Budget', H: 'Off-Budget' }, { B: 'Receipts', C: 'Outlays', D: 'Surplus or Deficit (-)' }],
      [{ A: '1789-1849', B: '1160', C: '1090', D: '70' }, ...ACTUAL.map((fy) => ({ A: String(fy), B: M(total(R(fy))), C: M(total(DATA[fy].functions)), D: M(total(R(fy)) - total(DATA[fy].functions)), H: '..........' })), { A: '* $500 thousand or less.' }]);
    case '1.2': return table('Table 1.2 - SUMMARY OF RECEIPTS, OUTLAYS, AND SURPLUSES OR DEFICITS ( - ) AS PERCENTAGES OF GDP:  1930 - 2030', [{ A: 'Year', B: 'GDP (in billions of dollars)', C: 'Total' }, { C: 'Receipts', D: 'Outlays', E: 'Surplus or Deficit (-)' }],
      ACTUAL.map((fy) => ({ A: String(fy), B: B(DATA[fy].gdp), C: share(total(R(fy)), DATA[fy].gdp), D: share(total(DATA[fy].functions), DATA[fy].gdp), E: share(total(R(fy)) - total(DATA[fy].functions), DATA[fy].gdp) })));
    case '2.1': return table('Table 2.1 - RECEIPTS BY SOURCE:  1934 - 2036', [{ A: '(in millions of dollars)' }, { A: 'Fiscal Year', B: 'Individual Income Taxes', C: 'Corporation Income Taxes (1)', D: 'Social Insurance and Retirement Receipts (2)', G: 'Excise Taxes (2)', H: 'Other (3)', I: 'Total Receipts' }, { D: 'Total', E: '(On - Budget)', F: '(Off - Budget)', I: 'Total' }],
      YEARS.map((fy) => ({ A: yearLabel(fy), B: M(R(fy).individual), C: M(R(fy).corporation), D: M(R(fy).social), G: M(R(fy).excise), H: M(other(fy)), I: M(total(R(fy))) })));
    case '2.5': return table('Table 2.5 - COMPOSITION OF "OTHER RECEIPTS":  1940-2036', [{ A: '(in millions of dollars)' }, { A: 'Fiscal Year', B: 'Total "Other Receipts"', C: 'Estate and Gift Taxes', D: 'Customs Duties and Fees', E: 'Miscellaneous Receipts' }, { E: 'Total' }],
      YEARS.map((fy) => ({ A: yearLabel(fy), B: M(other(fy)), C: M(R(fy).estate), D: M(R(fy).customs), E: R(fy).misc ? M(R(fy).misc) : '-*' })));
    case '7.1': return table('Table 7.1 - FEDERAL DEBT AT THE END OF YEAR:  1940 - 2030', [{ A: 'End of Fiscal Year', B: 'In Millions of Dollars', G: 'As Percentages of GDP' }, { B: 'Gross \r\nFederal Debt', C: 'Less: Held by Federal Government Accounts', D: 'Equals: Held by the Public' }, { D: 'Total', E: 'Federal Reserve System', F: 'Other' }],
      ACTUAL.map((fy) => { const d = DATA[fy].debt; return { A: String(fy), B: M(d.gross), C: M(d.accounts), D: M(d.public), E: M(d.fed), F: M(d.public - d.fed) }; }));
    case '10.1': return table('Table 10.1 - GROSS DOMESTIC PRODUCT AND DEFLATORS USED IN THE HISTORICAL TABLES:  1940 - 2036', [{ A: '(Fiscal Year 2017 = 1.000)' }, { A: 'Fiscal Year', B: 'GDP (in\nbillions of\ndollars)', C: 'GDP\n(Chained)\nPrice Index' }],
      YEARS.map((fy) => ({ A: yearLabel(fy), B: B(DATA[fy].gdp), C: '1.1' })));
  }
}

const columns = (amount) => Object.fromEntries(YEARS.map((fy, i) => [letter(i + 1), amount(fy)]));
const yearHeader = (label) => ({ A: label, ...Object.fromEntries(YEARS.map((fy, i) => [letter(i + 1), yearLabel(fy)])) });

function byColumns(t) {
  if (t === '3.1') {
    const groups = [['Human resources', ['500', '550', '570', '600', '650', '700']], ['Physical resources', ['270', '300', '370', '400', '450']], ['Other functions', ['150', '250', '350', '750', '800', '920']]];
    const label = (f) => ({ '900': 'Net interest', '950': 'Undistributed offsetting receipts' })[f.code] ?? f.label;
    const row = (f) => ({ A: label(f), ...columns((fy) => (f.code === '920' ? '..........' : M(fnAmount(fy, f.code)))) });
    const fn = (code) => FUNCTIONS.find((f) => f.code === code);
    return table('Table 3.1 - OUTLAYS BY SUPERFUNCTION AND FUNCTION:  1940 - 2036', [yearHeader('Superfunction and Function'), { A: 'In millions of dollars:' }], [
      row(fn('050')),
      ...groups.flatMap(([name, codes]) => [{ A: name, ...columns((fy) => M(codes.reduce((t, c) => t + fnAmount(fy, c), 0))) }, ...codes.map((c) => row(fn(c))), ...(name === 'Human resources' ? [{ A: '(On-budget)', ...columns(() => '..........') }] : [])]),
      row(fn('900')),
      row(fn('950')),
      { A: 'Total, Federal outlays', ...columns((fy) => M(total(DATA[fy].functions))) },
      { A: '(On-budget)', ...columns(() => '0') },
      { A: 'As percentages of outlays:' },
      { A: 'National defense', ...columns(() => '40') },
    ]);
  }
  // Tables 3.2 and 5.1: each function under its heading. National defense has 051, given in detail and as a subtotal,
  // and 053; Income security has two subfunctions and a total; every other function has one subfunction and no total.
  const body = [];
  for (const f of FUNCTIONS) {
    body.push({ A: `${f.code} ${f.label}:` });
    const amount = (fy) => (f.code === '920' ? '..........' : M(fnAmount(fy, f.code)));
    if (f.code === '050') {
      body.push({ A: '051 Department of Defense-Military:' }, { A: 'Military Personnel', ...columns(amount) }, { A: 'Procurement', ...columns(() => '0') });
      body.push({ A: '051 Subtotal, Department of Defense-Military', ...columns(amount) }, { A: '053 Atomic energy defense activities', ...columns(() => '0') }, { A: 'Total, National Defense', ...columns(amount) });
    } else if (f.code === '600') {
      body.push({ A: '601 General retirement and disability insurance', ...columns(amount) }, { A: '609 Other income security', ...columns(() => '...........') }, { A: 'Total, Income Security', ...columns(amount) }, { A: '(On-budget)', ...columns(amount) });
    } else {
      body.push({ A: `${f.code.slice(0, 2)}1 ${f.label}, the only subfunction`, ...columns(amount) });
    }
  }
  const grand = t === '5.1' ? 'Total budget authority' : 'Total outlays';
  body.push({ A: grand, ...columns((fy) => M(total(DATA[fy].functions))) }, { A: 'N/A = Not available' });
  return table(t === '5.1' ? 'Table 5.1 - BUDGET AUTHORITY BY FUNCTION AND SUBFUNCTION:  1976 - 2036' : 'Table 3.2 - OUTLAYS BY FUNCTION AND SUBFUNCTION:  1962 - 2036', [{ A: '(in millions of dollars)' }, yearHeader('Function and Subfunction')], body);
}

/** The subfunction each function's amount sits in, in Tables 3.2 and 5.1 and in the database. */
export const SUBFUNCTION = (code) => (code === '050' ? '051' : code === '600' ? '601' : `${code.slice(0, 2)}1`);

/** A database file: its header row, then `rows` ({ id cells, amounts: fy -> dollars }), every year column from DATABASE[kind].from to 2031. */
function database(kind, rows) {
  const spec = DATABASE[kind];
  const head = Object.fromEntries(spec.head.map((name, i) => [letter(i), name]));
  const years = [];
  for (let fy = spec.from; fy <= EDITION; fy++) {
    if (fy === 1977 && spec.from < 1977) years.push('TQ');
    years.push(fy);
  }
  years.forEach((fy, i) => { head[letter(spec.head.length + i)] = String(fy); });
  return [{ line: 1, cells: head }, ...rows.map((r, i) => ({ line: i + 2, cells: { ...r.cells, ...Object.fromEntries(years.map((fy, j) => [letter(spec.head.length + j), K(r.amounts?.[fy] ?? 0)])) } }))];
}
const byFunction = (fy) => Object.fromEntries(YEARS.map((y) => [y, fy(y)]));

/**
 * The made-up edition: { tables: { '1.1': file, ... }, database: { outlays, budauth, receipts } }. `change(name, rows)`
 * returns the rows a test wants in place of a file's (name: '1.1' ... '10.1', 'outlays', 'budauth', 'receipts').
 * `entities`: extra database rows of budget entities that do not bank with Treasury, { receipts: { fy: dollars }, outlays: { fy: dollars } },
 * written under agency 999 (see ENTITY).
 */
export function ombEdition({ change = (name, rows) => rows, entity = null } = {}) {
  const file = (name, rows, url) => ({ source: 'omb', url, request: { url, title: rows[0].cells.A ?? name, xlsx_sha256: 'made-up', edition: EDITION }, record_date: `${EDITION}-${name}`, rows: change(name, structuredClone(rows)) });
  const tables = {};
  for (const t of ['1.1', '1.2', '2.1', '2.5', '7.1', '10.1']) tables[t] = file(t, byRows(t), `https://example.test/${t}.xlsx`);
  for (const t of ['3.1', '3.2', '5.1']) tables[t] = file(t, byColumns(t), `https://example.test/${t}.xlsx`);
  const account = (code, name) => ({ A: '100', B: 'Department of Examples', C: '00', D: 'Department of Examples', E: `${code}0`, F: name, G: '10', H: '010', I: SUBFUNCTION(code), J: name, K: 'Mandatory' });
  const outlays = FUNCTIONS.filter((f) => f.code !== '920').map((f) => ({ cells: { ...account(f.code, f.label), L: 'Nongrant', M: 'On-budget' }, amounts: byFunction((fy) => fnAmount(fy, f.code)) }));
  const budauth = FUNCTIONS.filter((f) => f.code !== '920').map((f) => ({ cells: { ...account(f.code, f.label), L: 'On-budget' }, amounts: byFunction((fy) => fnAmount(fy, f.code)) }));
  const receipts = [{ cells: { A: '931', B: 'Individual Income Taxes', C: '00', D: 'Individual Income Taxes', E: '100', F: 'Department of Examples', G: '00', H: 'Department of Examples', I: '010100', J: 'Withheld', K: '20', L: '020', M: 'On-budget' }, amounts: byFunction((fy) => DATA[fy].receipts.individual) }];
  if (entity) {
    outlays.push({ cells: { A: ENTITY.agency_code, B: 'Example Board', C: '00', D: 'Example Board', E: '5000', F: 'Example Board', G: '', H: '', I: '376', J: 'Other advancement of commerce', K: 'Mandatory', L: 'Nongrant', M: 'On-budget' }, amounts: entity.outlays });
    receipts.push({ cells: { A: '937', B: 'Misc. Governmental Receipts', C: '00', D: 'Misc. Governmental Receipts', E: ENTITY.agency_code, F: 'Example Board', G: '00', H: 'Example Board', I: '500010', J: 'Fees, Example Board', K: '95', L: '999', M: 'On-budget' }, amounts: entity.receipts });
  }
  return {
    tables,
    database: { outlays: file('outlays', database('outlays', outlays), 'https://example.test/outlays.xlsx'), budauth: file('budauth', database('budauth', budauth), 'https://example.test/budauth.xlsx'), receipts: file('receipts', database('receipts', receipts), 'https://example.test/receipts.xlsx') },
  };
}

/** The made-up budget entity that does not bank with Treasury, as validation/omb-explanations.json lists one. */
export const ENTITY = { name: 'Example Board', agency_code: '999', receipts: [{ bureau: '00', account: '500010', name: 'Fees, Example Board' }], outlays: [{ bureau: '00', account: '5000', name: 'Example Board' }] };
