// Turns saved Treasury rows into the figures the site shows.
// Pure functions: rows in, figures out. No network, no files.
//
// Every figure carries the rows it came from:
//   { id, label, value, prior, src, date, field, rows: [[line, official name, amount]], calc }
// `value` is dollars. `rows[..][2]` is the amount exactly as Treasury published it.
// Each figure also has `cents`: { value, prior } in whole cents (BigInt), added up from the published
// text. That is what the database stores. It is kept out of JSON (see withCents in sources.mjs).

import { toCents, toDollars, withCents } from './sources.mjs';
import { PLAIN } from './plain-language.mjs';

/** Functions and receipt types smaller than this share of the total are grouped as "Other" in the flow diagram only. */
export const FLOW_OTHER_SHARE = 0.015;

export const slug = (s) =>
  s
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');

export const cleanName = (s) => s.replace(/:\s*$/, '').replace(/^Total--/, '').replace(/--/g, ' – ').trim();

const abs = (n) => (n < 0n ? -n : n);

/** The rows each figure's prior-year amount was added up from, for figures that group other figures. */
const PRIOR_ROWS = new WeakMap();

/** The published rows a figure's prior-year amount was added up from: those with an amount in that column. */
export const priorRowsOf = (fig, priorField) => (PRIOR_ROWS.get(fig) ?? []).filter((r) => hasAmount(r, priorField));

/** The column of each statement table that gives the same months of the year before. */
export const PRIOR_FIELD = { mts_table_9: 'prior_fytd_rcpt_outly_amt', mts_table_5: 'prior_fytd_net_outly_amt' };

/**
 * One figure from published rows. `rows` are added up for this year's amount. Last year's amount is
 * added up from `priorRows` (the same rows unless given): a row that is blank last year counts as
 * nothing, and the figure has no prior amount only when every one of them is blank.
 */
export function figure({ id, label, desc, src, date, field, priorField, rows, priorRows = rows, calc = rows.length > 1 ? 'sum' : 'row', sign = 1, formula }) {
  let cents = 0n;
  for (const r of rows) {
    const c = toCents(r[field]);
    if (c === null) throw new Error(`${id}: row ${r.src_line_nbr} "${r.classification_desc}" has no ${field}`);
    cents += c;
  }
  let prior = null;
  for (const r of priorField ? priorRows : []) {
    const p = toCents(r[priorField]);
    if (p !== null) prior = (prior ?? 0n) + p;
  }
  if (sign < 0) [cents, prior] = [-cents, prior === null ? null : -prior];
  const fig = {
    id,
    label,
    value: toDollars(cents),
    prior: toDollars(prior),
    src,
    date,
    field,
    rows: rows.map((r) => [r.src_line_nbr ?? null, r.classification_desc ?? null, r[field]]),
    calc,
  };
  if (desc) fig.desc = desc;
  if (formula) fig.formula = formula;
  PRIOR_ROWS.set(fig, priorRows);
  return withCents(fig, { value: cents, prior });
}

function childrenIndex(rows) {
  const kids = new Map();
  for (const r of rows) {
    if (!kids.has(r.parent_id)) kids.set(r.parent_id, []);
    kids.get(r.parent_id).push(r);
  }
  return kids;
}

const isTotal = (r) => r.data_type_cd === 'T';
const hasAmount = (r, field) => toCents(r[field]) !== null;

/** Money in by type, and money out by purpose (MTS Table 9). */
function table9(rows, date, figures) {
  const src = 'mts_table_9';
  const field = 'current_fytd_rcpt_outly_amt';
  const priorField = PRIOR_FIELD.mts_table_9;
  const kids = childrenIndex(rows);
  const top = (name) => {
    const r = rows.find((x) => x.sequence_level_nbr === '1' && cleanName(x.classification_desc) === name);
    if (!r) throw new Error(`Table 9 ${date}: no "${name}" section. Has Treasury changed the layout?`);
    return r;
  };
  const add = (f) => ((figures[f.id] = f), f.id);
  const plain = (official, fallback) => PLAIN[official] ?? { label: fallback ?? cleanName(official) };

  const receipts = [];
  const rcptRoot = top('Receipts');
  for (const r of kids.get(rcptRoot.classification_id) ?? []) {
    const official = cleanName(r.classification_desc);
    if (isTotal(r)) {
      add(figure({ id: 'receipts.total', ...plain('Total Receipts', 'Money in'), src, date, field, priorField, rows: [r] }));
    } else if (hasAmount(r, field)) {
      receipts.push(add(figure({ id: `receipts.${slug(official)}`, ...plain(official), src, date, field, priorField, rows: [r] })));
    } else {
      // A subtotal heading with no amount of its own (payroll taxes): add up its lines. Last year's
      // amount is added up from last year's column, so a line that is blank this year still counts.
      const lines = kids.get(r.classification_id) ?? [];
      const parts = lines.filter((k) => hasAmount(k, field));
      if (parts.length) receipts.push(add(figure({ id: `receipts.${slug(official)}`, ...plain(official), src, date, field, priorField, rows: parts, priorRows: lines.filter((k) => hasAmount(k, priorField)) })));
    }
  }

  const functions = [];
  const outRoot = top('Net Outlays');
  for (const r of kids.get(outRoot.classification_id) ?? []) {
    const official = cleanName(r.classification_desc);
    if (isTotal(r)) {
      add(figure({ id: 'outlays.total', ...plain('Total Outlays', 'Money out'), src, date, field, priorField, rows: [r] }));
    } else if (hasAmount(r, field)) {
      functions.push(add(figure({ id: `function.${slug(official)}`, ...plain(official), src, date, field, priorField, rows: [r] })));
    }
  }
  if (!figures['receipts.total'] || !figures['outlays.total']) throw new Error(`Table 9 ${date}: missing a Total row`);

  const byValue = (a, b) => figures[b].value - figures[a].value;
  return { receipts: receipts.sort(byValue), functions: functions.sort(byValue), rows };
}

/** Spending by agency and bureau, and the surplus or deficit (MTS Table 5). */
function table5(rows, date, figures) {
  const src = 'mts_table_5';
  const field = 'current_fytd_net_outly_amt';
  const priorField = PRIOR_FIELD.mts_table_5;
  const kids = childrenIndex(rows);
  const totalRow = (r, col) => (kids.get(r.classification_id) ?? []).find((k) => isTotal(k) && hasAmount(k, col));
  const partsOf = (r) => (kids.get(r.classification_id) ?? []).filter((k) => !isTotal(k));

  // Every amount filed beneath a row, in one column. A part with its own amount counts, and so does
  // anything filed beneath that part: Treasury's totals count both. A part with no amount counts as its
  // "Total--" row, or failing that as whatever is beneath it.
  const beneath = (r, col) =>
    partsOf(r).flatMap((k) => {
      if (hasAmount(k, col)) return [k, ...beneath(k, col)];
      const total = totalRow(k, col);
      return total ? [total] : beneath(k, col);
    });

  // The rows that make up one line of the statement: its own amount, its "Total--" row, or its parts.
  // Last year's amount comes from the same row. When the line is added up from its parts, last year's
  // is added up the same way from last year's column, so a part that had money last year and is blank
  // this year still counts towards last year.
  const lineRows = (r) => {
    const one = hasAmount(r, field) ? r : totalRow(r, field);
    return one ? { rows: [one] } : { rows: beneath(r, field), priorRows: beneath(r, priorField) };
  };

  // Every line beneath an agency, at any depth: bureau, program, and the lines inside a program.
  // `children` maps a figure id to the ids one level below it, largest first.
  const children = {};
  const addChildren = (row, id) => {
    const list = [];
    const seen = new Map();
    const add = (k, kname) => {
      const mine = lineRows(k);
      if (mine.rows.length) {
        let cid = `${id}.${slug(kname)}`;
        const n = (seen.get(cid) ?? 0) + 1;
        seen.set(cid, n);
        if (n > 1) cid += `_${n}`;
        const f = figure({ id: cid, label: kname, src, date, field, priorField, ...mine });
        if (f.cents.value !== 0n) {
          figures[cid] = f;
          list.push(cid);
          if (!hasAmount(k, field)) addChildren(k, cid);
        }
      }
      // A row with an amount of its own can still have rows filed beneath it (Peace Corps and its
      // "Proprietary Receipts", from 2022). Treasury's totals count those rows next to it, not inside
      // it, so they are listed next to it, under its name.
      if (hasAmount(k, field)) for (const g of partsOf(k)) add(g, `${kname} – ${cleanName(g.classification_desc)}`);
    };
    for (const k of partsOf(row)) add(k, cleanName(k.classification_desc));
    list.sort((a, b) => figures[b].value - figures[a].value);
    if (list.length) children[id] = list;
    return list;
  };

  const agencies = [];
  for (const r of rows.filter((x) => x.sequence_level_nbr === '1')) {
    const name = cleanName(r.classification_desc);
    if (name === 'Total Outlays') {
      figures['outlays.total_table5'] = figure({ id: 'outlays.total_table5', label: 'Money out (as reported in Table 5)', src, date, field, priorField, rows: [r] });
      continue;
    }
    if (name.startsWith('Total Surplus')) {
      figures['balance'] = figure({
        id: 'balance',
        label: 'Surplus or deficit',
        desc: 'Money in minus money out. Negative means a deficit: the government spent more than it collected.',
        src, date, field, priorField, rows: [r],
      });
      continue;
    }
    const mine = lineRows(r);
    if (!mine.rows.length) continue;
    const id = `agency.${slug(name)}`;
    figures[id] = figure({ id, label: name, src, date, field, priorField, ...mine });
    agencies.push({ id, children: addChildren(r, id) });
  }
  if (!figures['balance'] || !figures['outlays.total_table5']) throw new Error(`Table 5 ${date}: missing total rows`);
  agencies.sort((a, b) => figures[b.id].value - figures[a.id].value);
  // The lowest lines: every agency, bureau, and line that has nothing listed beneath it.
  const lowest = [...agencies.map((a) => a.id), ...Object.values(children).flat()].filter((id) => !children[id]);
  return { agencies, children, lowest };
}

/** The flow diagram: where the money came from on one side, where it went on the other. Both sides add up to total spending. */
function flow(t9, figures, date) {
  const src = 'mts_table_9';
  const field = 'current_fytd_rcpt_outly_amt';
  const priorField = 'prior_fytd_rcpt_outly_amt';
  const row = (id) => t9.rows.filter((r) => figures[id].rows.some((x) => x[0] === r.src_line_nbr));
  // A group's amount for last year is added up from the rows its members' were.
  const priorRow = (id) => PRIOR_ROWS.get(figures[id]);
  const pct = `${FLOW_OTHER_SHARE * 100}%`;

  const split = (ids, total) => {
    const big = ids.filter((id) => figures[id].value / total >= FLOW_OTHER_SHARE);
    return [big, ids.filter((id) => !big.includes(id))];
  };

  const outTotal = figures['outlays.total'].value;
  const sources = [];
  const [bigIn, smallIn] = split(t9.receipts, outTotal);
  bigIn.forEach((id) => sources.push({ id, kind: 'receipt' }));
  if (smallIn.length) {
    figures['flow.other_receipts'] = figure({
      id: 'flow.other_receipts',
      label: 'Other taxes and receipts',
      desc: `Every type of receipt smaller than ${pct} of total spending, grouped so the diagram stays readable.`,
      src, date, field, priorField, rows: smallIn.flatMap(row), priorRows: smallIn.flatMap(priorRow),
    });
    sources.push({ id: 'flow.other_receipts', kind: 'receipt' });
  }

  const uses = [];
  const [bigOut, smallOut] = split(t9.functions, outTotal);
  bigOut.forEach((id) => uses.push({ id, kind: 'function' }));
  let grouped = smallOut;
  let center = 'outlays.total';
  const groupedTotal = smallOut.reduce((s, id) => s + figures[id].value, 0);
  if (smallOut.length && groupedTotal <= 0) {
    // Early in a fiscal year the small purposes can net out below zero, which cannot be drawn
    // as a flow. Show the negative ones as what they are, money collected, on the left instead.
    const negative = smallOut.filter((id) => figures[id].value < 0);
    grouped = smallOut.filter((id) => figures[id].value >= 0);
    figures['flow.offsetting'] = figure({
      id: 'flow.offsetting',
      label: 'Offsetting collections',
      desc: 'Purposes whose net spending is below zero because the fees and payments they collect are larger than what they spend. Shown as money coming in.',
      src, date, field, priorField, rows: negative.flatMap(row), priorRows: negative.flatMap(priorRow), sign: -1, calc: 'negsum',
    });
    sources.push({ id: 'flow.offsetting', kind: 'receipt' });
    const positive = t9.functions.filter((id) => figures[id].value >= 0);
    figures['flow.gross'] = figure({
      id: 'flow.gross',
      label: 'Spending before those collections',
      desc: 'Every purpose with spending above zero, added together. Total net spending is lower, because some purposes are negative.',
      src, date, field, priorField, rows: positive.flatMap(row), priorRows: positive.flatMap(priorRow),
    });
    center = 'flow.gross';
  }
  if (grouped.length) {
    figures['flow.other_functions'] = figure({
      id: 'flow.other_functions',
      label: 'Everything else',
      desc: `Every purpose smaller than ${pct} of total spending, grouped so the diagram stays readable.${center === 'outlays.total' ? ' This includes purposes with negative amounts, where collections are recorded as negative spending.' : ''}`,
      src, date, field, priorField, rows: grouped.flatMap(row), priorRows: grouped.flatMap(priorRow),
    });
    uses.push({ id: 'flow.other_functions', kind: 'function' });
  }

  // The gap between money in and money out, as a positive amount on whichever side balances the diagram.
  // Last year's amount is measured the same way round as this year's: for a deficit it is last year's
  // deficit, which is below zero if last year had a surplus. (Taking the absolute value of both would
  // turn a surplus of 50 into a deficit of 50.)
  const b = figures['balance'];
  const way = b.cents.value < 0n ? -1n : 1n;
  const priorCents = b.cents.prior === null ? null : way * b.cents.prior;
  const gap = (more) => withCents({ ...b, value: toDollars(abs(b.cents.value)), prior: toDollars(priorCents), calc: 'abs', ...more }, { value: abs(b.cents.value), prior: priorCents });
  if (b.value < 0) {
    figures['flow.deficit'] = gap({ id: 'flow.deficit', label: 'Deficit (covered by borrowing)', desc: 'Spending not covered by money collected this year. The Treasury covers it mainly by borrowing.' });
    sources.push({ id: 'flow.deficit', kind: 'deficit' });
  } else if (b.value > 0) {
    figures['flow.surplus'] = gap({ id: 'flow.surplus', label: 'Surplus', desc: 'Money collected this year that was not spent.' });
    uses.push({ id: 'flow.surplus', kind: 'surplus' });
  }
  return { sources, uses, center };
}

function fiscalMonths(calendarMonth) {
  return ((Number(calendarMonth) + 2) % 12) + 1; // October = 1 ... September = 12
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * Build everything shown for one fiscal year.
 * @param t9 rows of MTS Table 9 for one record date
 * @param t5 rows of MTS Table 5 for the same record date
 * @param debt { src, field, row } the debt row to use for this year, or null
 * @param debtPrior the debt row one fiscal year earlier, or null
 */
export function buildYear({ t9, t5, debt, debtPrior }) {
  const date = t9[0].record_date;
  if (t5[0].record_date !== date) throw new Error(`Table 9 is ${date} but Table 5 is ${t5[0].record_date}`);
  const fy = Number(t9[0].record_fiscal_year);
  const months = fiscalMonths(t9[0].record_calendar_month);
  const figures = {};

  const a = table9(t9, date, figures);
  const b = table5(t5, date, figures);
  const f = flow(a, figures, date);

  if (debt) figures['debt.total'] = debtTotal(debt, debtPrior);

  // Each check compares two amounts in whole cents and passes only when they are equal: these are
  // Treasury's own numbers in one statement, and in all 13 statements saved the largest difference in
  // any of them is 0 cents. It reports the amounts in dollars and keeps the cents for the database.
  // `pass` is null, with the reason in `detail`, when the statement lacks an amount the check needs.
  const cents = (id) => figures[id].cents.value;
  const sum = (ids) => ids.reduce((t, id) => t + cents(id), 0n);
  const check = (name, left, right, more = {}) => withCents({ name, left: toDollars(left), right: toDollars(right), diff: right === null ? null : toDollars(left - right), pass: right === null ? null : left === right, detail: right === null ? 'The statement gives no amount for last year on this row.' : null, ...more }, { left, right });

  // Every figure with lines beneath it, one by one: an agency against its bureaus, a bureau against its
  // lines, a line against the lines inside it. Two errors that cancel in a grand total do not cancel here.
  const parents = Object.entries(b.children).map(([id, kids]) => ({ id, own: cents(id), parts: sum(kids) }));
  const apart = parents.filter((p) => p.own !== p.parts);
  const text = (c) => toDollars(c).toLocaleString('en-US', { minimumFractionDigits: 2 });
  const levels = check('Every agency, bureau, and line equals the sum of the lines beneath it', parents.reduce((t, p) => t + p.own, 0n), parents.reduce((t, p) => t + p.parts, 0n), {
    pass: apart.length === 0,
    detail: apart.length ? `${apart.length} of ${parents.length} do not: ${apart.slice(0, 5).map((p) => `${p.id} is ${text(p.own)} and the lines beneath it add up to ${text(p.parts)}`).join('; ')}${apart.length > 5 ? '; ...' : ''}` : null,
  });

  // The statement's column for the same months of last year feeds every "compared with last year".
  // Its totals must add up the same way. (Below the agencies it does not: Treasury leaves some of last
  // year's lines blank, so those levels are not checked in this column.)
  const prior = (id) => figures[id].cents.prior;
  const sumPrior = (ids) => ids.reduce((t, id) => t + (prior(id) ?? 0n), 0n);
  const minus = (x, y) => (x === null || y === null ? null : x - y);

  const checks = [
    check('Types of receipts add up to total money in', sum(a.receipts), cents('receipts.total')),
    check('Purposes add up to total money out', sum(a.functions), cents('outlays.total')),
    check('Agencies add up to total money out', sum(b.agencies.map((x) => x.id)), cents('outlays.total')),
    check('Table 5 and Table 9 report the same total money out', cents('outlays.total_table5'), cents('outlays.total')),
    check('Money in minus money out equals the published surplus or deficit', cents('receipts.total') - cents('outlays.total'), cents('balance')),
    check('Both sides of the flow diagram are equal', sum(f.sources.map((x) => x.id)), sum(f.uses.map((x) => x.id))),
    // Catches a published line that is behind no figure, and a level that does not add up to the one above it.
    check('Every line beneath the agencies adds up to total money out', sum(b.lowest), cents('outlays.total')),
    levels,
    check("Last year's column: types of receipts add up to total money in", sumPrior(a.receipts), prior('receipts.total')),
    check("Last year's column: purposes add up to total money out", sumPrior(a.functions), prior('outlays.total')),
    check("Last year's column: agencies add up to total money out", sumPrior(b.agencies.map((x) => x.id)), prior('outlays.total')),
    check("Last year's column: Table 5 and Table 9 report the same total money out", prior('outlays.total_table5') ?? 0n, prior('outlays.total')),
    check("Last year's column: money in minus money out equals the surplus or deficit", minus(prior('receipts.total'), prior('outlays.total')) ?? 0n, prior('balance')),
  ];

  const [y, m] = date.split('-').map(Number);
  return {
    fiscal_year: fy,
    record_date: date,
    months,
    complete: months === 12,
    period: months === 12 ? `October ${fy - 1} to September ${fy}` : months === 1 ? `October ${fy - 1} only` : `October ${fy - 1} to ${MONTHS[m - 1]} ${y}`,
    receipts: a.receipts,
    functions: a.functions,
    agencies: b.agencies,
    children: b.children,
    flow: f,
    checks,
    figures,
  };
}

const DEBT_DESC = 'Total public debt outstanding: everything the federal government owes, including what it owes to its own trust funds such as Social Security.';

/** The debt figure from one published row, { src, field, row }, and the row one fiscal year earlier (or null). */
function debtTotal(debt, debtPrior) {
  const value = toCents(debt.row[debt.field]);
  const prior = debtPrior ? toCents(debtPrior.row[debtPrior.field]) : null;
  const fig = {
    id: 'debt.total',
    label: 'National debt',
    desc: DEBT_DESC,
    value: toDollars(value),
    prior: toDollars(prior),
    src: debt.src,
    date: debt.row.record_date,
    field: debt.field,
    rows: [[null, null, debt.row[debt.field]]],
    calc: 'row',
  };
  return withCents(fig, { value, prior });
}

const asDebt = (row) => (row ? { src: 'debt_outstanding', field: 'debt_outstanding_amt', row } : null);

/** The year-end debt figure for a fiscal year that has no Monthly Treasury Statement in the data (before 2015). */
export const debtFigure = (row, priorRow) => debtTotal(asDebt(row), asDebt(priorRow));

/**
 * The fiscal year whose closing debt a Historical Debt Outstanding row gives.
 * Treasury tags every row with `record_fiscal_year` by today's October to September rule. That is
 * the right year for every row except those dated 1 January (1790 to 1843): the fiscal year was the
 * calendar year through 1842, and Treasury gives those years' closing debt as of the first day of
 * the next one, so the row dated 1 January 1843 closes fiscal year 1842, not 1843.
 */
export const debtFiscalYear = (row) => (row.record_date.endsWith('-01-01') ? Number(row.record_date.slice(0, 4)) - 1 : Number(row.record_fiscal_year));

/**
 * The months a fiscal year covered. Treasury's description of Historical Debt Outstanding gives the
 * changes: the fiscal year began in January through 1842, then in July, and in October from fiscal
 * year 1977. Its two rows for 1843 (1 January and 1 July) mark the move to July, which left fiscal
 * year 1843 six months long. The move to October left July to September 1976, the "transition
 * quarter", outside any fiscal year.
 */
export function fiscalYearSpan(fy) {
  if (fy <= 1842) return { months: 12, period: `January ${fy} to December ${fy}` };
  if (fy === 1843) return { months: 6, period: 'January 1843 to June 1843' };
  if (fy <= 1976) return { months: 12, period: `July ${fy - 1} to June ${fy}` };
  return { months: 12, period: `October ${fy - 1} to September ${fy}` };
}
