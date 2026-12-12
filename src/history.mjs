// OMB's Historical Tables, read: the pinned edition's workbooks (saved by omb.mjs as rows { line, cells }) turned into
// years, cells and the project's ids, and the gap year by year since 1940 (history.json). Pure: saved rows in, data out.
// No network, no files.
//
// OMB is a second compilation of the budget, made from the same agency reports as Treasury's statements: it is not
// independent of Treasury's books. Before 2015 it is the only one OpenGov has; from 2015 the history is Treasury's
// own September statements, and OMB is checked against them (see ombChecks in validate.mjs).
//
// Reading a table:
//   - Some tables have a year per row (1.1, 1.2, 2.1, 2.5, 7.1, 10.1), others a year per column (3.1, 3.2, 5.1).
//   - A year is "YYYY". OMB's estimates ("2026 estimate"), the transition quarter ("TQ", July to September 1976, which
//     belongs to no fiscal year) and the rows that cover many years ("1789-1849", "1850-1900") are never a year of
//     history. The transition quarter is kept apart (transition_quarter).
//   - ".........." (and "..........." in some tables) means not applicable, "N/A" not available, "-*" less than $500
//     thousand (or, in a table of percentages, less than 0.05 percent below zero) and "*" 0.05 percent or less: each is
//     read as no amount, never as zero, and kept as published.
//   - The workbook stores each number in binary, and Excel writes it with up to 17 digits (4.0999999999999996 for 4.1).
//     A cell's `text` is the shortest decimal that is the same number, which is what the workbook shows.
//   - Each table is held to the layout it was read with: the title in A1, the header cells below it, every year from the
//     first to OMB's last actual year once and in order. A table that differs stops the download (omb.mjs) and the build.

import { unitsToCents, toDollars, withCents, rawFile, OMB_EDITION, OMB_FILES } from './sources.mjs';

export const HISTORY_FROM = 1940;
/** The first fiscal year OpenGov has Treasury's own statements for. Before it the history is OMB's. */
export const FIRST_TREASURY_YEAR = 2015;

/** Placeholders OMB prints in place of an amount, and what each means. None is ever read as zero. */
export const PLACEHOLDERS = {
  '..........': 'not applicable',
  '...........': 'not applicable',
  'N/A': 'not available',
  '-*': 'less than half a unit below zero ($500 thousand in a table of dollars, 0.05 percent in a table of percentages)',
  '*': 'half a unit or less ($500 thousand in a table of dollars, 0.05 percent in a table of percentages)',
};

const ZEROS = { thousands: 3, millions: 6, billions: 9 };

const norm = (s) => String(s ?? '').replace(/\(\d+\)/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Each table OpenGov reads: where GovInfo keeps it (see OMB_FILES in sources.mjs), how it is laid out, the header cells it
 * must have (worksheet row -> column -> text, compared without case, line breaks or footnote marks), and for a table with
 * a year per row, the columns read from it.
 */
export const TABLES = {
  '1.1': {
    title: 'Summary of receipts, outlays, and surpluses or deficits',
    years: 'rows',
    unit: 'millions',
    header: { 3: { A: 'Year', B: 'Total' }, 4: { B: 'Receipts', C: 'Outlays', D: 'Surplus or Deficit (-)' } },
    columns: { receipts: ['B', 'Total: Receipts'], outlays: ['C', 'Total: Outlays'], balance: ['D', 'Total: Surplus or Deficit (-)'] },
  },
  '1.2': {
    title: 'Summary of receipts, outlays, and surpluses or deficits as percentages of GDP',
    years: 'rows',
    unit: 'percent',
    header: { 2: { A: 'Year', B: 'GDP (in billions of dollars)', C: 'Total' }, 3: { C: 'Receipts', D: 'Outlays', E: 'Surplus or Deficit (-)' } },
    columns: { gdp: ['B', 'GDP (in billions of dollars)', 'billions'], receipts: ['C', 'Total: Receipts'], outlays: ['D', 'Total: Outlays'], balance: ['E', 'Total: Surplus or Deficit (-)'] },
  },
  '2.1': {
    title: 'Receipts by source',
    years: 'rows',
    unit: 'millions',
    header: { 3: { A: 'Fiscal Year', B: 'Individual Income Taxes', C: 'Corporation Income Taxes', D: 'Social Insurance and Retirement Receipts', G: 'Excise Taxes', H: 'Other', I: 'Total Receipts' }, 4: { D: 'Total', I: 'Total' } },
    columns: {
      individual_income_taxes: ['B', 'Individual Income Taxes'],
      corporation_income_taxes: ['C', 'Corporation Income Taxes'],
      social_insurance_and_retirement_receipts: ['D', 'Social Insurance and Retirement Receipts: Total'],
      excise_taxes: ['G', 'Excise Taxes'],
      other: ['H', 'Other'],
      total: ['I', 'Total Receipts: Total'],
    },
  },
  '2.5': {
    title: 'Composition of "other receipts"',
    years: 'rows',
    unit: 'millions',
    header: { 3: { A: 'Fiscal Year', B: 'Total "Other Receipts"', C: 'Estate and Gift Taxes', D: 'Customs Duties and Fees', E: 'Miscellaneous Receipts' }, 4: { E: 'Total' } },
    columns: { total: ['B', 'Total "Other Receipts"'], estate_and_gift_taxes: ['C', 'Estate and Gift Taxes'], customs_duties: ['D', 'Customs Duties and Fees'], miscellaneous_receipts: ['E', 'Miscellaneous Receipts: Total'] },
  },
  '3.1': { title: 'Outlays by superfunction and function', years: 'columns', unit: 'millions', header: { 2: { A: 'Superfunction and Function' } } },
  '3.2': { title: 'Outlays by function and subfunction', years: 'columns', unit: 'millions', header: { 3: { A: 'Function and Subfunction' } } },
  '5.1': { title: 'Budget authority by function and subfunction', years: 'columns', unit: 'millions', header: { 3: { A: 'Function and Subfunction' } } },
  '7.1': {
    title: 'Federal debt at the end of year',
    years: 'rows',
    unit: 'millions',
    header: { 2: { A: 'End of Fiscal Year', B: 'In Millions of Dollars' }, 3: { B: 'Gross Federal Debt', C: 'Less: Held by Federal Government Accounts', D: 'Equals: Held by the Public' }, 4: { D: 'Total', E: 'Federal Reserve System', F: 'Other' } },
    columns: { gross: ['B', 'Gross Federal Debt'], accounts: ['C', 'Less: Held by Federal Government Accounts'], public: ['D', 'Equals: Held by the Public: Total'], fed: ['E', 'Equals: Held by the Public: Federal Reserve System'] },
  },
  '10.1': {
    title: 'Gross domestic product and deflators used in the historical tables',
    years: 'rows',
    unit: 'billions',
    header: { 3: { A: 'Fiscal Year', B: 'GDP (in billions of dollars)' } },
    columns: { gdp: ['B', 'GDP (in billions of dollars)'] },
  },
};
export const TABLE_IDS = Object.keys(TABLES);

/**
 * The budget functions, by OMB's code: the label Table 3.1 gives each and the id of Treasury's figure for the same
 * purpose (as build.mjs pairs USAspending's codes, PURPOSE_FIGURES). Allowances (920) has no Treasury counterpart and must
 * be blank in every actual year.
 */
export const FUNCTIONS = [
  ['050', 'National Defense', 'function.national_defense'],
  ['150', 'International Affairs', 'function.international_affairs'],
  ['250', 'General Science, Space, and Technology', 'function.general_science_space_and_technology'],
  ['270', 'Energy', 'function.energy'],
  ['300', 'Natural Resources and Environment', 'function.natural_resources_and_environment'],
  ['350', 'Agriculture', 'function.agriculture'],
  ['370', 'Commerce and Housing Credit', 'function.commerce_and_housing_credit'],
  ['400', 'Transportation', 'function.transportation'],
  ['450', 'Community and Regional Development', 'function.community_and_regional_development'],
  ['500', 'Education, Training, Employment, and Social Services', 'function.education_training_employment_and_social_services'],
  ['550', 'Health', 'function.health'],
  ['570', 'Medicare', 'function.medicare'],
  ['600', 'Income Security', 'function.income_security'],
  ['650', 'Social Security', 'function.social_security'],
  ['700', 'Veterans Benefits and Services', 'function.veterans_benefits_and_services'],
  ['750', 'Administration of Justice', 'function.administration_of_justice'],
  ['800', 'General Government', 'function.general_government'],
  ['900', 'Net Interest', 'function.net_interest'],
  ['920', 'Allowances', null],
  ['950', 'Undistributed Offsetting Receipts', 'function.undistributed_offsetting_receipts'],
].map(([code, label, id]) => ({ code, label, id }));
const FUNCTION_BY_LABEL = new Map(FUNCTIONS.map((f) => [norm(f.label), f]));
/** Table 3.1's rows that are neither a function nor the total: the superfunctions, and the on- and off-budget lines. */
const NOT_FUNCTIONS = new Set(['human resources', 'physical resources', 'other functions', '(on-budget)', '(off-budget)'].map(norm));
const TOTAL_3_1 = norm('Total, Federal outlays');

/** The seven types of receipt, by Treasury's id: the table and column OMB gives each in. */
export const RECEIPTS = [
  ['receipts.individual_income_taxes', '2.1', 'individual_income_taxes'],
  ['receipts.corporation_income_taxes', '2.1', 'corporation_income_taxes'],
  ['receipts.social_insurance_and_retirement_receipts', '2.1', 'social_insurance_and_retirement_receipts'],
  ['receipts.excise_taxes', '2.1', 'excise_taxes'],
  ['receipts.estate_and_gift_taxes', '2.5', 'estate_and_gift_taxes'],
  ['receipts.customs_duties', '2.5', 'customs_duties'],
  ['receipts.miscellaneous_receipts', '2.5', 'miscellaneous_receipts'],
].map(([id, table, column]) => ({ id, table, column }));

/** A label of column A as a year: { fy } for "YYYY", { tq } for the transition quarter, { estimate } for an estimate, { span } for many years. */
function yearOf(label) {
  const s = String(label ?? '').trim();
  if (/^\d{4}$/.test(s)) return { fy: Number(s) };
  if (s === 'TQ') return { tq: true };
  if (/^\d{4} estimate$/i.test(s)) return { estimate: Number(s.slice(0, 4)) };
  if (/^\d{4}-\d{4}$/.test(s)) return { span: s };
  return null;
}

const fail = (table, message) => {
  throw new Error(`OMB Historical Tables, Table ${table}: ${message} Has OMB changed the table? Nothing was read from it.`);
};

/** Every year from the first to the last, once and in order, with the transition quarter only between 1976 and 1977. */
function inOrder(table, list) {
  const years = list.filter((y) => y.fy !== undefined).map((y) => y.fy);
  if (!years.length) fail(table, 'it has no year.');
  for (let i = 1; i < years.length; i++) if (years[i] !== years[i - 1] + 1) fail(table, `its years run ${years[i - 1]}, ${years[i]}: a year is missing or out of order.`);
  const tq = list.findIndex((y) => y.tq);
  if (tq >= 0 && !(list[tq - 1]?.fy === 1976 && list[tq + 1]?.fy === 1977)) fail(table, 'its transition quarter is not between 1976 and 1977.');
  const estimates = list.filter((y) => y.estimate !== undefined).map((y) => y.estimate);
  if (estimates.some((e) => e <= years.at(-1))) fail(table, `it has an estimate for ${estimates.find((e) => e <= years.at(-1))}, a year it also gives as actual.`);
  return { first: years[0], last: years.at(-1), estimates };
}

/**
 * One saved table, read and held to its layout. `file` is the saved file ({ rows: [{ line, cells }], request }).
 * Returns, for a table with a year per row: { table, title, unit, kind: 'rows', first, last, years: Map(fy -> row), tq: row|null };
 * with a year per column: { ..., kind: 'columns', yearColumn: Map(fy -> column letter), tqColumn, rows: [{ line, label, cells }] }.
 * `last` is OMB's last actual year. OMB's estimates are kept apart, never as a year: `estimates`, Map(fy -> row) in a table
 * with a year per row, Map(fy -> [column letter, header text]) in one with a year per column (see estimateCell).
 * Throws on anything that is not the layout above.
 */
export function readTable(table, file) {
  const spec = TABLES[table];
  if (!spec) throw new Error(`OMB Historical Tables: OpenGov does not read a Table ${table}.`);
  const rows = file.rows;
  const byLine = new Map(rows.map((r) => [r.line, r]));
  const a1 = byLine.get(1)?.cells.A ?? '';
  if (!a1.startsWith(`Table ${table} -`)) fail(table, `cell A1 reads "${a1.slice(0, 80)}", not "Table ${table} - ...".`);
  for (const [line, cells] of Object.entries(spec.header)) {
    for (const [col, text] of Object.entries(cells)) {
      const got = byLine.get(Number(line))?.cells[col];
      if (norm(got) !== norm(text)) fail(table, `the header cell ${col}${line} reads ${JSON.stringify(got ?? null)}, not "${text}": a column has been added, removed or renamed.`);
    }
  }
  const base = { table, title: a1, unit: spec.unit, url: file.request?.url ?? null, xlsx_sha256: file.request?.xlsx_sha256 ?? null, edition: file.request?.edition ?? null };
  if (spec.years === 'rows') {
    const list = rows.map((r) => ({ r, ...yearOf(r.cells.A) })).filter((y) => y.fy !== undefined || y.tq || y.estimate !== undefined || y.span);
    const { first, last } = inOrder(table, list);
    const years = new Map(list.filter((y) => y.fy !== undefined).map((y) => [y.fy, y.r]));
    const estimates = new Map(list.filter((y) => y.estimate !== undefined).map((y) => [y.estimate, y.r]));
    return { ...base, kind: 'rows', first, last, years, tq: list.find((y) => y.tq)?.r ?? null, columns: spec.columns, estimates };
  }
  const headLine = Number(Object.keys(spec.header)[0]);
  const head = byLine.get(headLine).cells;
  const list = Object.entries(head).filter(([col]) => col !== 'A').map(([col, text]) => ({ col, ...yearOf(text) }));
  const odd = list.filter((y) => y.fy === undefined && !y.tq && y.estimate === undefined);
  if (odd.length) fail(table, `the header row ${headLine} has a column that is not a year: ${odd.map((y) => `${y.col} "${head[y.col]}"`).join(', ')}.`);
  const { first, last } = inOrder(table, list);
  return {
    ...base,
    kind: 'columns',
    first,
    last,
    yearColumn: new Map(list.filter((y) => y.fy !== undefined).map((y) => [y.fy, y.col])),
    tqColumn: list.find((y) => y.tq)?.col ?? null,
    estimates: new Map(list.filter((y) => y.estimate !== undefined).map((y) => [y.estimate, [y.col, String(head[y.col]).trim()]])),
    rows: rows.filter((r) => r.line > headLine && r.cells.A !== undefined).map((r) => ({ line: r.line, label: r.cells.A, cells: r.cells })),
  };
}

/** A published number's shortest decimal form, or the placeholder as published. Throws on anything else. */
export function publishedText(raw, where) {
  if (raw === undefined || raw === null || raw === '') return null;
  const s = String(raw).trim();
  if (Object.hasOwn(PLACEHOLDERS, s)) return s;
  if (!/^-?\d+(\.\d+)?(E-?\d+)?$/i.test(s)) throw new Error(`${where} holds "${s}", which is neither a number nor one of OMB's marks (${Object.keys(PLACEHOLDERS).join(' ')}).`);
  return String(Number(s));
}

/** Whole cents of a published amount in `unit`, or null for a placeholder or an empty cell. */
export function amountCents(text, unit) {
  if (text === null || Object.hasOwn(PLACEHOLDERS, text)) return null;
  return unitsToCents(text, ZEROS[unit]);
}

/**
 * A published value as the export gives it (a "cell"): { value, text, unit, table, row, column, label, url, raw_path }.
 * `value` is dollars for money and the plain number otherwise; null for a placeholder. The exact cents ride along, kept
 * out of JSON (withCents). Returns null when the worksheet has no such cell.
 */
function cellOf(t, row, col, { column, label, unit = t.unit }) {
  const raw = row?.cells[col];
  if (raw === undefined) return null;
  const where = `OMB Historical Tables, Table ${t.table}, worksheet row ${row.line}, column ${col}`;
  const text = publishedText(raw, where);
  const cents = unit === 'percent' || unit === 'index' ? null : amountCents(text, unit);
  const value = text === null || Object.hasOwn(PLACEHOLDERS, text) ? null : unit === 'percent' || unit === 'index' ? Number(text) : toDollars(cents);
  return withCents({ value, text, unit, table: t.table, row: row.line, column, label, url: t.url, raw_path: rawFile('omb_historical_tables', `${t.edition ?? OMB_EDITION}-${t.table}`) }, cents);
}

/** The cell of a table with a year per row: fiscal year `fy` (or 'TQ'), column `key` of the table's columns. */
export function rowCell(t, fy, key) {
  const [col, column, unit] = t.columns[key];
  const row = fy === 'TQ' ? t.tq : t.years.get(fy);
  return row ? cellOf(t, row, col, { column, label: fy === 'TQ' ? 'TQ' : String(fy), unit }) : null;
}

/** The cell of a table with a year per column: the row `r` and fiscal year `fy` (or 'TQ'). */
export function columnCell(t, r, fy) {
  const col = fy === 'TQ' ? t.tqColumn : t.yearColumn.get(fy);
  return col ? cellOf(t, r, col, { column: fy === 'TQ' ? 'TQ' : String(fy), label: r.label }) : null;
}

/**
 * The cell of OMB's estimate for fiscal year `fy`, never an actual amount: in a table with a year per row, column `of`
 * (a key of the table's columns) of the row "{fy} estimate", labelled with that row's text; in a table with a year per
 * column, the row `of` in the column headed "{fy} estimate", which is the cell's `column`. Null when the table has no
 * estimate for that year.
 */
export function estimateCell(t, fy, of) {
  if (t.kind === 'rows') {
    const row = t.estimates.get(fy);
    if (!row) return null;
    const [col, column, unit] = t.columns[of];
    return cellOf(t, row, col, { column, label: String(row.cells.A).trim(), unit });
  }
  const at = t.estimates.get(fy);
  return at ? cellOf(t, of, at[0], { column: at[1], label: of.label }) : null;
}

/**
 * Table 3.1's rows in millions of dollars: each of the 20 function rows (Allowances included) by code, and the total.
 * Only the block under "In millions of dollars:" is read, up to "As percentages of outlays:". A label that is not a
 * function, a superfunction, an on- or off-budget line or the total stops the build, and so does a function given twice.
 */
export function functionRows(t31) {
  const start = t31.rows.findIndex((r) => norm(r.label) === norm('In millions of dollars:'));
  const end = t31.rows.findIndex((r) => norm(r.label) === norm('As percentages of outlays:'));
  if (start < 0 || end < start) fail('3.1', 'it has no block "In millions of dollars:" ending at "As percentages of outlays:".');
  const byCode = new Map();
  let total = null;
  for (const r of t31.rows.slice(start + 1, end)) {
    const label = norm(r.label);
    if (NOT_FUNCTIONS.has(label)) continue;
    if (label === TOTAL_3_1) { total = r; continue; }
    const f = FUNCTION_BY_LABEL.get(label);
    if (!f) fail('3.1', `row ${r.line}, "${r.label}", is not a budget function OpenGov knows. Add it to FUNCTIONS in src/history.mjs.`);
    if (byCode.has(f.code)) fail('3.1', `the function "${r.label}" is given twice (rows ${byCode.get(f.code).line} and ${r.line}).`);
    byCode.set(f.code, r);
  }
  const lacking = FUNCTIONS.filter((f) => !byCode.has(f.code));
  if (lacking.length) fail('3.1', `it has no row for ${lacking.map((f) => f.label).join(', ')}.`);
  if (!total) fail('3.1', 'it has no row "Total, Federal outlays".');
  // Allowances are a placeholder for future policy and are never an actual amount.
  const allowances = byCode.get('920');
  for (let fy = t31.first; fy <= t31.last; fy++) {
    const c = columnCell(t31, allowances, fy);
    if (c?.value) fail('3.1', `"Allowances" has an amount, ${c.text}, in ${fy}, an actual year. OpenGov counts allowances in no budget function.`);
  }
  return { byCode, total };
}

/**
 * Tables 3.2 and 5.1 (by function and subfunction): each function's total row by code ("Total, X", or the function's only
 * subfunction where it has no total, as Medicare and Social Security have), each subfunction row by code, and the grand total.
 */
export function subfunctionRows(t) {
  const functions = new Map(), subfunctions = new Map();
  let current = null, grand = null;
  const totalLabel = t.table === '5.1' ? 'total budget authority' : 'total outlays';
  for (const r of t.rows) {
    const label = String(r.label).trim();
    // A function's code ends in 0 (050, 920); a subfunction's never does (051, 921).
    const head = /^(\d\d0) (.+):$/.exec(label);
    if (head) {
      if (current && !functions.has(current.code)) close(current);
      current = { code: head[1], name: head[2], subs: [] };
      continue;
    }
    if (norm(label) === totalLabel) { if (current && !functions.has(current.code)) close(current); grand = r; current = null; continue; }
    if (!current) continue;
    if (norm(label) === norm(`Total, ${current.name}`)) { functions.set(current.code, r); continue; }
    // "051 Department of Defense-Military:" heads detail rows; its amount is the row "051 Subtotal, ..." after them.
    if (label.endsWith(':')) continue;
    const sub = /^(\d{3}) Subtotal, /.exec(label) ?? /^(\d{3}) /.exec(label);
    if (sub) {
      if (subfunctions.has(sub[1])) fail(t.table, `subfunction ${sub[1]} is given twice (rows ${subfunctions.get(sub[1]).line} and ${r.line}).`);
      subfunctions.set(sub[1], r);
      current.subs.push(r);
    }
  }
  function close(f) {
    // A function without a total row has exactly one subfunction, and that row is its total.
    if (f.subs.length === 1) functions.set(f.code, f.subs[0]);
    else fail(t.table, `the function ${f.code} ${f.name} has ${f.subs.length} subfunctions and no row "Total, ${f.name}".`);
  }
  if (!grand) fail(t.table, `it has no row "${totalLabel}".`);
  const lacking = FUNCTIONS.filter((f) => !functions.has(f.code));
  if (lacking.length) fail(t.table, `it has no total for ${lacking.map((f) => `${f.code} ${f.label}`).join(', ')}.`);
  return { functions, subfunctions, total: grand };
}

/** Subfunction code -> function code: 051 -> 050, 908 -> 900. */
export const functionOf = (sub) => `${String(sub).slice(0, 2)}0`;

/** Every table of an edition read: { '1.1': table, ... }. `files` maps table id -> saved file; a table not saved is left out. */
export function readTables(files) {
  return Object.fromEntries(Object.entries(files).filter(([, f]) => f).map(([table, f]) => [table, readTable(table, f)]));
}

/** OMB's last actual year: the last year Table 1.1 gives as actual. Every other table read must reach it. */
export function lastActual(tables) {
  const last = tables['1.1'].last;
  for (const t of Object.values(tables)) if (t.last < last) fail(t.table, `its last actual year is ${t.last}, before ${last}, Table 1.1's.`);
  return last;
}

/**
 * history.json: the gap year by year from 1940 to the newest finished fiscal year. OMB's Table 1.1 before 2015, and
 * Treasury's September statements (the diagram's own figures) from 2015; OMB's cells for every year it has as actual,
 * the overlap included. `years` are the statement years (transform.buildYear, with build.mjs's figures), `debt` the year-end
 * debt of every fiscal year ({ fiscal_year -> figure }), `edition` the pinned edition's { budget_year, title, released }.
 * Returns null unless all nine tables are saved.
 */
export function historyOf({ tables, years, debt, edition, span }) {
  if (TABLE_IDS.some((t) => !tables[t])) return null;
  const last = lastActual(tables);
  const t11 = tables['1.1'], t12 = tables['1.2'], t21 = tables['2.1'], t25 = tables['2.5'], t31 = tables['3.1'], t51 = tables['5.1'], t71 = tables['7.1'];
  const fn = functionRows(t31);
  const ba = subfunctionRows(t51);
  const finished = years.filter((y) => y.complete).map((y) => y.fiscal_year);
  const newest = Math.max(...finished);
  const treasury = new Map(years.filter((y) => y.complete).map((y) => [y.fiscal_year, y]));
  const need = (c, what, fy) => {
    if (!c || c.value === null) throw new Error(`OMB Historical Tables, ${what}: no amount for ${fy}. Has OMB changed the table? Nothing was built.`);
    return c;
  };
  const out = [];
  for (let fy = HISTORY_FROM; fy <= newest; fy++) {
    const y = treasury.get(fy);
    const fromTreasury = fy >= FIRST_TREASURY_YEAR;
    if (fromTreasury && !y) throw new Error(`history.json: fiscal year ${fy} has no September statement saved, so it cannot be drawn from Treasury's figures.`);
    const omb = fy <= last
      ? {
          receipts: need(rowCell(t11, fy, 'receipts'), 'Table 1.1, receipts', fy),
          outlays: need(rowCell(t11, fy, 'outlays'), 'Table 1.1, outlays', fy),
          balance: need(rowCell(t11, fy, 'balance'), 'Table 1.1, surplus or deficit', fy),
          pct_gdp: { receipts: rowCell(t12, fy, 'receipts'), outlays: rowCell(t12, fy, 'outlays'), balance: rowCell(t12, fy, 'balance'), gdp: rowCell(t12, fy, 'gdp') },
          receipts_by_source: Object.fromEntries(RECEIPTS.map((r) => [r.id, rowCell(tables[r.table], fy, r.column)])),
          functions: Object.fromEntries(FUNCTIONS.filter((f) => f.id).map((f) => [f.id, columnCell(t31, fn.byCode.get(f.code), fy)])),
          debt: { gross: rowCell(t71, fy, 'gross'), accounts: rowCell(t71, fy, 'accounts'), public: rowCell(t71, fy, 'public'), fed: rowCell(t71, fy, 'fed') },
          budget_authority_total: t51.yearColumn.has(fy) ? columnCell(t51, ba.total, fy) : null,
        }
      : null;
    if (!fromTreasury && !omb) throw new Error(`history.json: fiscal year ${fy} is before ${FIRST_TREASURY_YEAR} and after OMB's last actual year, ${last}.`);
    const F = y?.figures;
    const d = debt.get(fy) ?? null;
    const pick = (fig, cell) => (fromTreasury ? { value: fig.value, cents: fig.cents.value } : { value: cell.value, cents: cell.cents });
    const receipts = pick(F?.['receipts.total'], omb?.receipts), outlays = pick(F?.['outlays.total'], omb?.outlays), balance = pick(F?.balance, omb?.balance);
    const publicBudget = fromTreasury ? (F['debt.public_budget'] ? { value: F['debt.public_budget'].value, cents: F['debt.public_budget'].cents.value, src: 'mts_table_6' } : null) : omb.debt.public?.value != null ? { value: omb.debt.public.value, cents: omb.debt.public.cents, src: 'omb_historical_tables' } : null;
    const interest = fromTreasury ? { value: F['function.net_interest'].value, cents: F['function.net_interest'].cents.value, src: 'mts_table_9' } : { value: omb.functions['function.net_interest'].value, cents: omb.functions['function.net_interest'].cents, src: 'omb_historical_tables' };
    const row = {
      fiscal_year: fy,
      period: span(fy).period,
      months: span(fy).months,
      drawn_from: fromTreasury ? 'treasury' : 'omb',
      receipts: receipts.value,
      outlays: outlays.value,
      balance: balance.value,
      debt_total: d?.value ?? null,
      debt_total_date: d?.date ?? null,
      debt_public_budget: publicBudget?.value ?? null,
      debt_public_budget_src: publicBudget?.src ?? null,
      net_interest: interest.value,
      net_interest_src: interest.src,
      omb,
      treasury: fromTreasury ? { file: `fiscal-years/${fy}.json`, record_date: y.record_date } : null,
    };
    out.push(withCents(row, { receipts: receipts.cents, outlays: outlays.cents, balance: balance.cents, debt_public_budget: publicBudget?.cents ?? null, net_interest: interest.cents }));
  }
  const y2015 = treasury.get(FIRST_TREASURY_YEAR);
  const prior = (id) => y2015?.figures[id]?.prior ?? null;
  return {
    edition: {
      ...edition,
      tables: Object.fromEntries(TABLE_IDS.map((t) => [t, { title: tables[t].title, url: tables[t].url, raw_path: rawFile('omb_historical_tables', `${edition.budget_year}-${t}`), xlsx_sha256: tables[t].xlsx_sha256 }])),
    },
    seam: {
      first_treasury_year: FIRST_TREASURY_YEAR,
      omb_last_actual: last,
      treasury_2014: y2015 ? { receipts: prior('receipts.total'), outlays: prior('outlays.total'), balance: prior('balance'), file: `fiscal-years/${FIRST_TREASURY_YEAR}.json`, note: `prior-year column of Treasury's September ${FIRST_TREASURY_YEAR} statement` } : null,
    },
    years: out,
    transition_quarter: { period: 'July to September 1976', receipts: rowCell(t11, 'TQ', 'receipts'), outlays: rowCell(t11, 'TQ', 'outlays'), balance: rowCell(t11, 'TQ', 'balance') },
  };
}

/** The pinned edition as index.json and history.json name it. */
export const editionOf = (budgetYear = OMB_EDITION) => ({ budget_year: budgetYear, title: OMB_FILES[budgetYear].title, released: OMB_FILES[budgetYear].released });
