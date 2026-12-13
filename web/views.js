// What each federal diagram shows: the top level, and every level beneath it.
// This is the site's view-building code, kept apart from the drawing in index.html so that
// test/site.test.mjs can run it over every year and check what would be displayed.
// The state diagrams are built in web/state-views.js; they share trim(), resolve() and printed().

import { h, money, exact, part, versus, day, month } from './lib.js';
import { accountsLevel, offerOf } from './accounts-views.js';

// A colour belongs to the thing, so it stays the same from year to year.
export const C = { blue: '#3b8cff', teal: '#12c2a4', violet: '#9a7bff', orange: '#ff8a3d', amber: '#f5b83d', green: '#3ecf6e', pink: '#ff6fae', red: '#ff5d5d', gray: '#8a93a1' };
const COLOR = {
  'receipts.individual_income_taxes': C.blue, 'receipts.social_insurance_and_retirement_receipts': C.teal, 'receipts.corporation_income_taxes': C.violet, 'receipts.customs_duties': C.amber, 'receipts.excise_taxes': C.green, 'flow.offsetting': C.pink,
  'function.social_security': C.blue, 'function.medicare': C.teal, 'function.health': C.green, 'function.net_interest': C.amber, 'function.national_defense': C.red, 'function.income_security': C.violet, 'function.veterans_benefits_and_services': C.pink, 'function.transportation': C.orange,
  'agency.department_of_health_and_human_services': C.green, 'agency.social_security_administration': C.blue, 'agency.department_of_the_treasury': C.amber, 'agency.department_of_defense_military_programs': C.red, 'agency.department_of_veterans_affairs': C.pink, 'agency.department_of_agriculture': C.orange, 'agency.office_of_personnel_management': C.violet, 'agency.department_of_transportation': C.teal,
};
export const colorOf = (id) => (id === 'flow.deficit' ? getComputedStyle(document.documentElement).getPropertyValue('--borrow').trim() : COLOR[id] ?? C.gray);
/** A share as dollars of every $100. Like part(), it never rounds up to all of it or down to nothing. */
export function of100(share) {
  const v = share * 100;
  const text = share >= 1 ? `$${Math.round(v)}` : v > 99.9 ? 'over $99.9' : v >= 99.5 ? `$${v.toFixed(1)}` : v >= 9.95 ? `$${Math.round(v)}` : v >= 0.995 ? `$${v.toFixed(1).replace(/\.0$/, '')}` : v >= 0.005 ? `$${v.toFixed(2)}` : v > 0 ? 'under $0.01' : '$0';
  return `${text} of every $100`;
}
const short = (t) => t.replace(/^Department of (the )?/, '').replace(/ – .*$/, '').replace(/ \(.*\)$/, '').replace(/ Administration$/, '');
/** The note behind the diagram's ⓘ (#flow-i): how to read it. */
export const DIAGRAM_NOTE = 'A branch’s width is its amount. A branch marked › opens the level inside it, and Back returns. A number opens where it comes from and the request that returns it. “Of every $100” is measured against the total in the centre.';
/**
 * Shorter names for a phone (under 760 pixels), for the purposes and the sources of money whose names do not fit beside
 * their branch there. The tooltip, the words read to a screen reader and the pop-up keep the full name.
 */
export const PHONE = {
  'receipts.individual_income_taxes': 'Income taxes', 'receipts.social_insurance_and_retirement_receipts': 'Payroll taxes', 'receipts.corporation_income_taxes': 'Corporate taxes',
  'receipts.miscellaneous_receipts': 'Misc. receipts', 'flow.other_receipts': 'Other receipts', 'flow.offsetting': 'Collections',
  'function.net_interest': 'Interest', 'function.veterans_benefits_and_services': 'Veterans', 'function.national_defense': 'Defense', 'function.transportation': 'Transportation',
  'function.education_training_employment_and_social_services': 'Education', 'function.commerce_and_housing_credit': 'Commerce, housing',
};
/**
 * A tag (web/info.js): the words that stay in view whatever is closed, the rule they keep, the names they must give
 * (two measures, compilers or dates), and the note behind them (`body`: strings and amounts). A view keeps its whole
 * `note` as before; each sentence in it that changes what a number means is also a tag.
 */
export const tagOf = (rule, words, body, names = null) => ({ rule, words, body: [body].flat().filter((x) => x !== null && x !== undefined && x !== ''), ...(names ? { names } : {}) });

const PALETTE = [C.blue, C.teal, C.violet, C.orange, C.amber, C.green, C.pink, C.red];
// Amounts are added in whole cents, so a sum of published figures is exact.
const cents = (v) => Math.round(v * 100);
export const sumOf = (xs) => xs.reduce((t, x) => t + cents(x.value), 0) / 100;
export const hasPositive = (xs) => xs.some((x) => (x.value ?? x.amount) > 0);
export const inherit = (parent) => (parent.color === C.gray ? undefined : parent.color);
export const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
export const saved = (path, text = 'see the saved data ↗') => link(path, text);

// ---- What a pop-up says about its number ----------------------------------------------------
// Every pop-up names the source, the measure and the period. A number OpenGov works out itself
// (a sum, a remainder, a group) says so, and says what it is made of. `basis` is the source of the parts.
export const calcSrc = (value, how, basis) => [`Exactly ${exact(value)} · calculated by OpenGov: ${how} · `, ...basis];

/** The bars in a pop-up: the largest few, and one last line for the ones left out, so the list still adds up. */
export function bars(list, max = 7) {
  if (!list?.length) return null;
  const shown = list.length > max + 1 ? list.slice(0, max) : list;
  const left = list.slice(shown.length);
  return { shown, more: left.length ? { label: `and ${left.length} more, which add up to`, value: sumOf(left) } : null };
}

/** The request printed under a pop-up: what it returns, the request itself, and a caution where the source keeps changing. */
export function requestLine({ req, reqNote }) {
  if (!req) return null;
  return { label: reqNote ?? 'The request that returns it', text: req, after: /usaspending\.gov/.test(req) ? 'USAspending.gov keeps updating its records, so the answer can differ from the figure saved here.' : null };
}

// What Treasury's figures measure. Receipts are money collected; the rest of the statement is money paid out.
const measureOf = (id) => (/^(receipts\.|flow\.other_receipts$)/.test(id) ? 'money collected' : /^(balance$|flow\.(deficit|surplus)$)/.test(id) ? 'money paid out minus money collected' : 'money paid out');
const periodOf = (year) => year.period ?? `fiscal year ${year.fiscal_year}`;
/** What "a year earlier" means on a chip. A year in progress is compared with the same months of the year before. */
const vsPeriod = (year) => (year.complete ? 'last year' : 'the same period last year');
const treasuryBasis = (year, f) => [`U.S. Treasury, money paid out, ${periodOf(year)} · statement dated ${f.date} · `, saved(f.raw_path)];
/** How OpenGov made a Treasury figure from its published rows, in words, or null when it is one row as published. */
const madeOf = (f, n = f.rows.length) => {
  const added = n > 1 ? `${n} published rows added together` : 'one published row';
  return f.calc === 'sum' ? added : f.calc === 'negsum' ? `${added}, with the sign changed` : null;
};

// ---- What Treasury says about a finished year later -------------------------------------------
// Treasury keeps adjusting a fiscal year after it ends. The diagram keeps the September statement's figures, because
// they add up with everything beneath them. Where a later statement gives a different amount, the pop-up says so:
//   - a part (receipts.*, function.*, a top-level agency) carries `restated`: the same rows in the prior-year column of
//     the next September statement;
//   - a total has a figure of its own "as last revised" (`*_latest`), from the newest statement that gives one.
const LATEST = { 'receipts.total': 'receipts.total_latest', 'outlays.total': 'outlays.total_latest', balance: 'balance_latest' };

/**
 * The later amount for figure `f` of `year`, or null when no later statement gives a different one:
 * { value, date, verify_url, rows (how many published rows it is read from), calc (as the figure's own) }.
 * `id` names the figure whose later amount is wanted, where the pop-up shows it under another id (the deficit is `balance`).
 */
export function laterAmount(year, f, id = f.id) {
  if (f.restated) return cents(f.restated.value) === cents(f.value) ? null : { value: f.restated.value, date: f.restated.date, verify_url: f.restated.verify_url, rows: f.rows.length, calc: f.calc };
  const own = year.figures?.[id], l = year.figures?.[LATEST[id]];
  if (!own || !l || l.date <= own.date || cents(l.value) === cents(own.value)) return null;
  return { value: l.value, date: l.date, verify_url: l.verify_url, rows: l.rows.length, calc: l.calc };
}

/**
 * The sentence that gives the later amount beside the one shown, as one part of a source line: both amounts, the later
 * statement's month, and a link to the rows it was read from. `shown` and `later.value` are measured the same way (the
 * deficit is handed in above zero). When the two round to the same short figure, both are given in full, as is the difference.
 */
export function restatedLine(year, f, shown, later) {
  if (!later) return null;
  const diff = (cents(later.value) - cents(shown)) / 100;
  const show = money(later.value) === money(shown) ? exact : money;
  const sept = month(f.date);
  // An amount added up from several rows is OpenGov's sum in the later statement too.
  const made = ['sum', 'negsum'].includes(later.calc) ? ` (calculated by OpenGov: the same ${later.rows > 1 ? `${later.rows} rows of that statement added together` : 'row of that statement'}${later.calc === 'negsum' ? ', with the sign changed' : ''})` : '';
  const words = `Treasury's statement of ${month(later.date)} restates this as ${show(later.value)}${made} for fiscal year ${year.fiscal_year}, ${show(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than the ${sept} statement shown here. The diagram keeps the ${sept} figures because they add up with everything beneath them. `;
  return h('span', { class: 'later' }, words, link(later.verify_url, `See ${later.rows > 1 ? `the ${later.rows} rows` : 'the row'} in that statement ↗`));
}

// The debt figures other than the total, and Table 6's figures, are neither money collected nor money paid out: each is a
// balance on a day or a change over the months the statement covers, from the dataset it names.
const DATASET = { debt_to_penny: 'Debt to the Penny', debt_to_penny_fy_end: 'Debt to the Penny', mts_table_6: 'Monthly Treasury Statement, Table 6' };
function debtSrc(year, f, rows) {
  const how = madeOf(f);
  // One published row is named by its line; a sum names its lines in the "calculated" part.
  const line = !how && f.rows[0]?.[0] ? `line ${f.rows[0][0]} (${f.rows[0][1]}), ` : '';
  const what = f.field === 'debt_held_public_amt' ? `debt held by the public on ${f.date}`
    : f.field === 'intragov_hold_amt' ? `intragovernmental holdings (owed to the government's own accounts) on ${f.date}`
      : f.field === 'close_month_acct_bal_amt' ? `${line}balance at the close of ${month(f.date)} · statement dated ${f.date}`
        : `${line}change over ${periodOf(year)} · statement dated ${f.date}`;
  return [`Exactly ${exact(f.value)} · ${how ? `calculated by OpenGov: ${how}${f.formula ? ` (${f.formula})` : ''} · ` : ''}U.S. Treasury, ${DATASET[f.src] ?? f.src}, ${what} · `, rows];
}

// Table 8's figures (trust.*) are a trust fund's receipts and outlays over the months the statement covers, and the
// difference between them, or what it held in Treasury securities ("investments held") on a day. None is money the
// government collected or paid out as the diagram counts it, so each says which column of Table 8 it is.
const TABLE8 = {
  fytd_rcpt_amt: (year) => `receipts over ${periodOf(year)}`,
  fytd_outly_amt: (year) => `outlays over ${periodOf(year)}`,
  fytd_excess_amt: (year) => `receipts minus outlays (the excess) over ${periodOf(year)}`,
  begin_year_acct_bal_amt: () => 'investments held at the start of the fiscal year',
  close_month_acct_bal_amt: (year, f) => `investments held at the close of ${month(f.date)}`,
};
function trustSrc(year, f, rows) {
  const how = madeOf(f);
  const line = !how && f.rows[0]?.[0] ? `line ${f.rows[0][0]} (${f.rows[0][1]}), ` : '';
  return [`Exactly ${exact(f.value)} · ${how ? `calculated by OpenGov: ${how} · ` : ''}U.S. Treasury, Monthly Treasury Statement, Table 8, ${line}${TABLE8[f.field]?.(year, f) ?? f.field} · statement dated ${f.date} · `, rows, ' · ', saved(f.raw_path)];
}

/** Where a Treasury figure comes from: the measure, the period, the statement, and the published rows behind it, then what a later statement says. */
function treasurySrc(year, f, later = laterAmount(year, f), shown = f.value) {
  const n = f.rows.length;
  const rows = link(f.verify_url, `see the ${n > 1 ? `${n} published rows` : 'published row'} ↗`);
  // Only total debt is "total debt outstanding". Its two parts, and the budget's measure of the debt, say what they are.
  if (f.id === 'debt.total') return [`Exactly ${exact(f.value)} · U.S. Treasury, total debt outstanding on ${f.date} · `, rows];
  if (/^(debt|financing)\./.test(f.id)) return debtSrc(year, f, rows);
  if (/^trust\./.test(f.id)) return trustSrc(year, f, rows);
  const how = madeOf(f);
  // The deficit is published as a negative number and shown here as a positive one.
  const flipped = f.calc === 'abs' && Number(f.rows[0][2]) < 0 ? ' (printed there as a negative number)' : null;
  return [`Exactly ${exact(f.value)} · ${how ? `calculated by OpenGov: ${how} · ` : ''}U.S. Treasury, ${measureOf(f.id)}, ${periodOf(year)} · statement dated ${f.date} · `, rows, flipped, restatedLine(year, f, shown, later)].filter(Boolean);
}
/** The source line of any figure of a year's file, as its pop-up gives it. */
export const sourceOf = (year, f) => treasurySrc(year, f);

// ---- What is inside each branch -------------------------------------------------------------
// An item may have `kids`: a function returning the level beneath it,
// { head, noun, one, source, items, note, amount, self, more, gaps, group }.
//   items   every part of the level, including parts below zero, which are not drawn but are counted.
//           `rest` marks a group of unnamed items, `below` a group that are each below zero, and
//           `pin` an item that always keeps its own line.
//   amount  the published amount the level breaks down, when it is not the parent item's own
//           (USAspending's total for a purpose, under Treasury's figure for that purpose).
//   self    what the left node says about that amount, in place of the parent item's own source.
//   note    names the source and the measure: background, behind the level's ⓘ on the page. `more` and `gaps`
//           explain how the parts relate to the amount; a gap is { value, text, tag } for money that is in the amount
//           but not in `items`. `tags` are the level's own (two measures side by side), each with its note.
//           A view's `note` is its background, then the note of each of its `tags`, in order.
//   basis   the source, measure and period of the items, for the pop-up of a group made from them.
//           A `rest` item says what it is `made` of. `listReq` is the request that returns the whole list.
//   group   (lumped, rest) => the name of a group of smaller items, where "N smaller <noun>" would not be true of it.
//   groupNote  the note inside a group of the level's smaller items, where `note` gives the level's own amount, which is
//           not the group's: null for none (OMB's levels; the column heading names the source and the measure).
// Treasury levels are parts of Treasury's own figure (money paid out). USAspending levels are a
// different measure (money committed), and say so in `note`.

function treasuryItem(year, id, color) {
  const F = year.figures, f = F[id], ids = year.children?.[id] ?? [];
  // The list has every line with an amount, below zero too, so it adds up to the figure above it.
  const item = { id, label: f.label, short: short(f.label), value: f.value, ch: versus(f.value, f.prior, vsPeriod(year)), desc: f.desc, fig: f, src: treasurySrc(year, f), color: COLOR[id] ?? color, list: ids.map((k) => F[k]).filter((k) => k.value !== 0).sort((a, b) => b.value - a.value) };
  if (hasPositive(ids.map((k) => F[k]))) item.kids = () => ({ head: 'What is inside', noun: 'lines', one: 'line', source: 'treasury', basis: treasuryBasis(year, f), items: ids.map((k) => treasuryItem(year, k, inherit(item))) });
  return item;
}

// Inside a purpose there are two measures (`program`, from web/accounts-views.js programOf): money paid out, account by
// account, from OMB's database, and money committed, by program, from USAspending.gov. The purpose opens on the one the
// reader chose where the year has it, else on the other; its level says which (`program`), and what the other would say
// where it cannot be chosen. Without OMB's accounts (`program` null) a purpose opens on USAspending.gov's programs.
function purposeItem(year, detail, id, color = colorOf(id), program = null) {
  const F = year.figures, f = F[id];
  const item = { id, label: f.label, short: short(f.label), phone: PHONE[id], value: f.value, ch: versus(f.value, f.prior, vsPeriod(year)), desc: f.desc, fig: f, src: treasurySrc(year, f), color };
  if (f.rows.length > 1) item.list = f.rows.map(([, name, amt]) => ({ label: name, value: Number(amt) })).sort((a, b) => b.value - a.value);
  const fn = detail?.functions[id];
  if (id === 'flow.other_functions') {
    const ids = year.functions.filter((x) => f.rows.some((r) => r[0] === F[x].rows[0][0]));
    if (hasPositive(ids.map((x) => F[x]))) item.kids = () => ({ head: 'Smaller purposes', noun: 'purposes', one: 'purpose', source: 'treasury', basis: treasuryBasis(year, f), items: ids.map((x) => purposeItem(year, detail, x, COLOR[x], program)) });
  } else if (program) {
    const offer = offerOf(program, year, detail, id);
    const level = offer.measure === 'paid' ? () => accountsLevel(program.accounts, id, item, { year, edition: program.edition, inherit }) : offer.measure === 'committed' ? () => programLevel(detail, fn, item) : null;
    if (level) item.kids = () => ({ ...level(), program: { id, ...offer } });
  } else if (fn && hasPositive(fn.programs)) item.kids = () => programLevel(detail, fn, item);
  return item;
}

const COMMITTED = 'money committed (obligations)';
// USAspending.gov keeps revising its records, so a source line gives the day the saved figures are from
// (`downloaded_at` in data/export/detail/<year>.json). The words are "as recorded by", not "downloaded on":
// they are true whether that day is the last download or the last download that found the figures changed.
// A recipient list from another download than the rest of its file carries its own day, and that is the one given for the list.
const recordedBy = (at) => (at ? `, as recorded by ${day(at.slice(0, 10))}` : '');
const usaBasis = (d, what = COMMITTED, at = d.downloaded_at) => [`USAspending.gov, ${what}, fiscal year ${d.fiscal_year} through ${d.through}${recordedBy(at)} · `, saved(d.raw_path)];
const usaSrc = (d, value, what, extra, at) => [`Exactly ${exact(value)} · `, ...usaBasis(d, what, at), ...(extra ? [' · ', ...extra] : [])];
// What a year of this detail covers, in words. The amounts run from 1 October through the end of the
// quarter USAspending.gov was asked for: a full year only when `complete` is true. A year in progress
// names its months, and when Treasury's figure beside it covers different months (`same_period` is
// false) the two periods are both given.
const during = (d) => (d.complete === false ? `from ${d.period}` : 'during the year');
const otherMonths = (d) => (d.same_period === false ? ` The two figures also cover different months: USAspending.gov's is for ${d.period}, Treasury's for ${d.treasury.period}.` : '');
const usaReq = (d, type, filters) => `POST ${d.url} ${JSON.stringify({ type, filters: { ...d.request.filters, ...filters } })}`;
// The account's own page has no year in its address: it shows the whole account, for its latest year only.
// A kind of spending, a recipient, or an earlier year's amount is not on it. The link says what the page
// shows and points to the request, which does return the amount on the card.
const accountLink = (p) => [link(`https://www.usaspending.gov/federal_account/${p.account_number}`, `account ${p.account_number} on USAspending.gov ↗`), ' shows the account as a whole, for its latest year only. The request below returns this amount.'];
const LIST_REQUEST = 'The request that returns the list it is added up from';

function programLevel(d, fn, parent) {
  const listReq = usaReq(d, 'federal_account', { budget_function: fn.code });
  const items = fn.programs.map((p) => {
    p.fn = fn.code;
    const label = p.name.replace(/\s*-\s*Treasury Managed/i, '');
    const item = { id: `p${p.id}`, label, short: label, value: p.amount, color: inherit(parent), desc: `Federal account ${p.account_number}. The amount is what the government committed to it under ${parent.label} ${during(d)}. An account filed under two purposes shows only this purpose's part here.`, src: usaSrc(d, p.amount, COMMITTED, accountLink(p)), req: listReq };
    if (p.buys && hasPositive(p.buys)) item.kids = () => buysLevel(d, p, item);
    return item;
  });
  const rest = fn.other_programs;
  if (rest.count && rest.amount > 0) items.push({ id: 'rest', rest: true, count: rest.count, label: 'Smaller programs', value: rest.amount, made: rest.count === 1 ? `one program smaller than the ${fn.programs.length} listed` : `the sum of the ${rest.count.toLocaleString('en-US')} programs smaller than the ${fn.programs.length} listed` });
  // Programs below zero are part of USAspending's total for the purpose. They cannot be drawn, so they are counted here and named in the note.
  const neg = fn.negative_programs;
  if (neg.count && neg.amount < 0) items.push({ id: 'below', below: true, count: neg.count, label: 'Programs below zero', value: neg.amount });
  const note = `These are USAspending.gov's figures: ${money(fn.amount)} committed under ${parent.label}${d.complete === false ? ` ${during(d)}` : ''}. That counts money promised ${d.complete === false ? 'in those months' : 'during the year'}, including money moved between government accounts, so it is not the same as the ${money(fn.treasury_net_outlays)} Treasury counts as paid out.${otherMonths(d)}`;
  return {
    head: 'Programs', noun: 'programs', one: 'program', source: 'usa', basis: usaBasis(d), listReq, items, amount: fn.amount,
    // Two measures of the same purpose side by side: each named, with its amount; the note is the tag's.
    tags: typeof fn.treasury_net_outlays === 'number' ? [tagOf('measure', `Committed (USAspending.gov) ${money(fn.amount)} · paid out (Treasury) ${money(fn.treasury_net_outlays)}`, note, ['USAspending.gov', 'Treasury'])] : [],
    // The parent item is Treasury's figure for the purpose. This level is USAspending's, so the left node carries USAspending's amount and source.
    self: { ch: null, fig: null, list: null, desc: `What the government committed under ${parent.label} ${during(d)}, as USAspending.gov counts it: money promised, including money moved between government accounts. Treasury counts ${money(fn.treasury_net_outlays)} as paid out for the same purpose.${otherMonths(d)}`, src: usaSrc(d, fn.amount, COMMITTED), req: usaReq(d, 'budget_function', {}) },
    note: typeof fn.treasury_net_outlays === 'number' ? null : note,
  };
}

// The five kinds of spending every federal account reports ("object classes"), in plain words.
const BUYS = {
  10: ['Pay and benefits for staff', 'Salaries, wages, and benefits of federal employees and military personnel.', C.blue],
  20: ['Contracts, services, and supplies', 'Work done under contract, purchased services, rent, travel, and supplies.', C.teal],
  30: ['Equipment, buildings, and loans', 'Equipment, land, structures, investments, and loans.', C.violet],
  40: ['Grants, benefits, and interest', 'Grants, subsidies, benefit payments to people, insurance claims, interest, and refunds.', C.amber],
  90: ['Other', 'Amounts not classified elsewhere, including transfers between accounts.', C.gray],
};

// USAspending prints "Blank Recipient" where an award record has no recipient name. It is not a recipient.
const BLANK = 'Blank Recipient';
/** How one kind of spending relates to its recipient list: what is tied to recipients, what has no name, and what is not linked at all. */
function linkage(b) {
  const r = b.recipients;
  const blank = sumOf(r.largest.filter((x) => x.name === BLANK).map((x) => ({ value: x.amount })));
  return { blank, linked: (cents(r.total) - cents(blank)) / 100, unlinked: (cents(b.amount) - cents(r.total)) / 100 };
}

function buysLevel(d, p, parent) {
  const items = p.buys.map((b) => {
    const [label, desc, color] = BUYS[b.id] ?? [b.name, '', undefined];
    const item = { id: `c${b.id}`, label, short: label, value: b.amount, color, desc: `${desc} Published as “${b.name}”.`, src: usaSrc(d, b.amount, COMMITTED, accountLink(p)), req: usaReq(d, 'object_class', { budget_function: p.fn, federal_account: p.id }) };
    // Only offer the recipient level when USAspending ties a meaningful part of the money to recipients.
    const { blank, linked } = b.recipients ? linkage(b) : { blank: 0, linked: 0 };
    if (b.recipients && hasPositive(b.recipients.largest) && linked / b.amount >= 0.1) item.kids = () => recipientLevel(d, p, b, item);
    else if (b.recipients && b.amount > 0 && linked < 0) item.desc += ` The amounts USAspending.gov ties to recipients here come to less than zero (${money(linked)}): more was cancelled than newly committed. So recipients are not shown.`;
    else if (b.recipients && b.amount > 0) item.desc += ` USAspending.gov ties only ${money(linked)} of this to recipients${blank ? `, and has another ${money(blank)} with no recipient named` : ''}, so they are not shown.`;
    else if (b.recipients_unavailable) item.desc += ' USAspending.gov did not return the list of recipients for this one. OpenGov asks for it again on later updates.';
    return item;
  });
  return { head: 'What it buys', noun: 'categories', one: 'category', source: 'usa', basis: usaBasis(d), listReq: usaReq(d, 'object_class', { budget_function: p.fn, federal_account: p.id }), items, amount: p.amount };
}

function recipientLevel(d, p, b, parent) {
  const r = b.recipients;
  // A list kept from an earlier download, or obtained on a later one, has its own day.
  const at = r.downloaded_at ?? d.downloaded_at;
  const src = (v, what = 'linked to a recipient') => usaSrc(d, v, `${COMMITTED} ${what}`, accountLink(p), at);
  const req = usaReq(d, 'recipient', { budget_function: p.fn, federal_account: p.id, object_class: b.id });
  const items = r.largest.map((x, i) => {
    const item = { id: `r${i}`, label: x.name, short: x.name, value: x.amount, color: inherit(parent), desc: 'The name is as it appears in USAspending.gov.', src: src(x.amount), req };
    if (x.name === 'MULTIPLE RECIPIENTS') Object.assign(item, { label: 'Many recipients, not named', short: 'Many recipients, not named', desc: 'USAspending.gov reports these payments as one total. This is how payments to individuals, such as benefits, are published.' });
    if (x.name === BLANK) Object.assign(item, { label: 'No recipient named', short: 'No recipient named', pin: true, color: C.gray, desc: 'Award records that carry no recipient name. USAspending.gov publishes them as “Blank Recipient”.', src: src(x.amount, 'with no recipient named') });
    if (x.amount > b.amount) item.desc += ` This is more than the whole ${money(b.amount)} the account reported for this kind of spending.`;
    return item;
  });
  // Recipients beyond the largest kept are one group. It is counted even when it nets to zero or less and cannot be drawn.
  const more = r.count - r.largest.length;
  const remainder = (cents(r.total) - cents(sumOf(items))) / 100;
  // What they come to is worked out, not published: USAspending's total for the whole list, minus the ones kept.
  if (more > 0) items.push({ id: 'rest', rest: true, count: more, label: 'Other recipients', value: remainder, made: `${more === 1 ? 'one more recipient' : `the other ${more.toLocaleString('en-US')} recipients`} (USAspending.gov’s total for all ${r.count.toLocaleString('en-US')}, minus the ${r.largest.length} largest)` });
  const { blank, linked, unlinked } = linkage(b);
  const level = { head: 'Who received it', noun: 'recipients', one: 'recipient', source: 'usa', basis: usaBasis(d, `${COMMITTED} linked to a recipient`, at), listReq: req, items, amount: b.amount, note: r.downloaded_at ? `This list is as recorded by ${day(at.slice(0, 10))}${d.downloaded_at ? `, the amount it sits under as recorded by ${day(d.downloaded_at.slice(0, 10))}` : ', which is not the day of the amount it sits under'}.` : null };
  if (unlinked < 0) {
    // USAspending's award records can add up to more than the account reported. Both are shown as published; the heading stays the account's amount.
    const text = `USAspending.gov's award records add up to ${money(r.total)} here${blank ? `, ${money(blank)} of it with no recipient named` : ''}. That is ${money(-unlinked)} more than the ${money(b.amount)} the account reported for this kind of spending. The two are reported separately and do not agree.`;
    level.gaps = [{ value: unlinked, text, tag: tagOf('gap', `Records exceed the account by ${money(-unlinked)}`, text) }];
    return level;
  }
  if (unlinked > 0) items.push({ id: 'unlinked', pin: true, label: 'Not linked to a recipient', short: 'Not linked to a recipient', value: unlinked, color: C.gray, desc: 'USAspending.gov does not say who received this part. OpenGov calculates it: the amount committed for this kind of spending, minus the total of the award records.', src: [`Exactly ${exact(unlinked)} · calculated by OpenGov: ${exact(b.amount)} committed, minus ${exact(r.total)} in USAspending.gov's award records, fiscal year ${d.fiscal_year} through ${d.through}${recordedBy(d.downloaded_at)}${r.downloaded_at ? ` (the award records as recorded by ${day(at.slice(0, 10))})` : ''} · `, saved(d.raw_path)] });
  level.more = `USAspending.gov ties ${money(linked)} of this ${money(b.amount)} to recipients.${blank ? ` Another ${money(blank)} is in its award records with no recipient named.` : ''}${unlinked > 0 ? ` The other ${money(unlinked)} is not linked to a recipient in its data.` : ''}`;
  return level;
}

/** Keep the largest items and group the rest, so a level always fits the diagram. Also reports what cannot be drawn. */
export function trim(level, max = 9) {
  const positive = level.items.filter((x) => x.value > 0).sort((a, b) => b.value - a.value);
  const rest = positive.filter((x) => x.rest), named = positive.filter((x) => !x.rest && !x.pin);
  const pinned = level.items.filter((x) => x.pin && x.value > 0); // in the order the level lists them, after everything else
  const total = sumOf(positive);
  const keep = named.slice(0, max - pinned.length).filter((x, i) => i < 3 || x.value / total >= 0.004);
  const lumped = named.slice(keep.length);
  let out = keep;
  if (lumped.length === 1 && !rest.length) out = [...keep, lumped[0]];
  else if (lumped.length || rest.length) {
    const count = lumped.length + rest.reduce((t, x) => t + (x.count ?? 1), 0);
    // Say how many only when every grouped piece has a known count. A level whose pieces are not all one
    // kind of thing names the group itself (`group`), from what is in it.
    const label = level.group?.(lumped, rest) ?? (rest.every((x) => x.count) ? `${count.toLocaleString('en-US')} smaller ${level.noun}` : `Smaller ${level.noun}`);
    const inside = [...lumped, ...rest.map((x) => ({ label: x.count ? `${x.label} (${x.count.toLocaleString('en-US')})` : x.label, value: x.value }))].sort((a, b) => b.value - a.value);
    const other = { id: 'other', label, short: label, value: sumOf([...lumped, ...rest]), color: C.gray, list: inside, desc: 'Grouped so the diagram stays readable.' };
    // A group is OpenGov's own sum. Its pop-up says what it is made of, and its request returns the list, not the number.
    const made = [lumped.length ? `the sum of the ${lumped.length === 1 ? `one ${level.one ?? level.parts ?? level.noun}` : `${lumped.length} ${level.parts ?? level.noun}`} inside it` : null, ...rest.map((x) => x.made)].filter(Boolean).join(', plus ');
    if (level.basis) other.src = calcSrc(other.value, made, level.basis);
    if (level.listReq) Object.assign(other, { req: level.listReq, reqNote: LIST_REQUEST });
    // Inside the group, the heading is the group's own sum, so what belongs to the whole level is left behind.
    // A level with a note of its own for its groups (`groupNote`, null for none) gives that; the group then has none of the level's tags either, which are about the level's own amount.
    const own = 'groupNote' in level;
    if (lumped.length) other.kids = () => ({ ...level, note: own ? level.groupNote : level.note, tags: own ? undefined : level.tags, amount: undefined, self: undefined, more: undefined, gaps: undefined, items: [...lumped, ...rest] });
    out = [...keep, other];
  }
  out = [...out, ...pinned];
  out.forEach((x, i) => { x.color ??= PALETTE[i % PALETTE.length]; });
  // Not drawn: amounts below zero, and a group of unnamed items that nets to zero.
  const hidden = level.items.filter((x) => x.value < 0 || (x.rest && x.count && x.value === 0));
  return { items: out, total, negative: sumOf(hidden), hidden };
}

// ---- The gap between money in and money out, and the debt ------------------------------------
// "Borrowed" on the diagram is the year's deficit: what was spent minus what was collected. Total
// debt is a different measure and moves by a different amount, so every place that explains the
// gap gives both. `before` is total debt at the end of the year before, { value, date }: a finished
// year carries it in its own file, the year in progress needs it handed in.
const between = (from, to) => Math.abs(cents(to) - cents(from)) / 100;
/** How an amount moved from one figure to the next, in words: "rose by $2.53T". */
export const moved = (from, to, show = money) => `${to >= from ? 'rose' : 'fell'} by ${show(between(from, to))}`;
const WHY_DEBT_DIFFERS = 'Total debt also counts what the government owes its own trust funds, and it moves with the Treasury’s cash balance and federal lending.';

// Table 6 of the statement leads from the deficit to borrowing from the public (line 16): the deficit, plus three
// amounts, minus two. Each is [figure id, +1 or -1]. web/debt-views.js draws it; the pop-up behind "Borrowed" quotes it.
export const BRIDGE = [['financing.deficit', 1], ['financing.direct_loans', 1], ['financing.guaranteed_loans', 1], ['financing.cash_and_other_assets', 1], ['financing.other_liabilities', -1], ['financing.not_applied', -1]];
export const BRIDGE_END = 'financing.borrowing_from_public';
export const hasBridge = (year) => [...BRIDGE.map(([id]) => id), BRIDGE_END].every((id) => year.figures?.[id]);
const WHY = { 'financing.direct_loans': 'loans made through federal programs', 'financing.guaranteed_loans': 'loan guarantees', 'financing.cash_and_other_assets': "the change in Treasury's cash and other assets", 'financing.other_liabilities': 'interest owed but not yet paid, and other liabilities', 'financing.not_applied': "transactions not counted in this year's deficit", 'financing.intragov': "debt owed to the government's own accounts" };
// Below zero, net lending was repaid: named for what happened, as the debt section's step is.
const WHY_BELOW = { 'financing.direct_loans': 'repayments on federal loans, more than was lent' };
/**
 * Why total debt moved by a different amount from the deficit, from Table 6 of the same statement: the two largest of
 * its amounts besides the deficit (the steps to line 16, and the change in what the government owes its own accounts),
 * each with the sign of what it did to the debt, and a link to the Debt tab for the same year (a pop-up of another year's
 * gap, opened from the chart, links that year's). Null for a year without Table 6, and
 * for a year in progress, whose total debt is for a later day than the statement runs to.
 */
function tableSix(year) {
  const F = year.figures;
  if (!year.complete || !hasBridge(year) || !F['financing.intragov'] || !F['debt.public']) return null;
  const [a, b] = [...BRIDGE.slice(1), ['financing.intragov', 1]].map(([id, sign]) => ({ id, value: F[id].value, effect: sign * F[id].value })).sort((x, y) => Math.abs(y.effect) - Math.abs(x.effect));
  const words = (p) => `${(p.value < 0 && WHY_BELOW[p.id]) || WHY[p.id]} (${p.effect < 0 ? '−' : '+'}${money(Math.abs(p.effect))})`;
  return [`Table 6 of the same statement shows why: besides the ${F.balance.value < 0 ? 'deficit' : 'surplus'}, the largest amounts were ${words(a)} and ${words(b)}. `, h('a', { href: `#/debt?fy=${year.fiscal_year}` }, 'Open the Debt tab'), '.'];
}

/** The pop-up behind "Borrowed" (or "Surplus"), the same from the headline number and from the diagram. */
export function gapSheet(year, before) {
  const F = year.figures, bal = F.balance, debt = F['debt.total'];
  const deficit = bal.value < 0;
  const f = F[deficit ? 'flow.deficit' : 'flow.surplus'] ?? bal;
  const when = year.complete ? `in fiscal year ${year.fiscal_year}` : `so far in fiscal year ${year.fiscal_year}, through ${month(year.record_date)}`;
  const start = debt?.prior ?? before?.value ?? null;
  // If the two round to the same short figure, give the debt in full so the difference can be seen.
  const show = debt && start !== null && money(between(start, debt.value)) === money(Math.abs(bal.value)) ? exact : money;
  let debtWords = '';
  if (debt && start !== null && year.complete) debtWords = ` Total debt ${moved(start, debt.value, show).replace(' by ', ' by a different amount, ')}, in the same year.`;
  else if (debt && start !== null) debtWords = ` Total debt is counted to a different date: on ${day(debt.date)} it was ${show(between(start, debt.value))} ${debt.value >= start ? 'higher' : 'lower'} than at the end of fiscal year ${year.fiscal_year - 1}.`;
  else if (debt) debtWords = ' Total debt moves by a different amount.';
  const said = deficit
    ? `What the government spent ${when}, minus what it collected. This is the deficit, and borrowing covers it.${debtWords}`
    : `What the government collected ${when}, minus what it spent. This is a surplus.${debtWords}`;
  // Why the two differ: Table 6 of the same statement where the year has it (with a link to the debt section), else in general words.
  const why = debt ? (tableSix(year) ?? WHY_DEBT_DIFFERS) : null;
  const desc = why === null ? said : typeof why === 'string' ? `${said} ${why}` : [`${said} `, ...why];
  // The amount is shown above zero, so the change is measured the same way, and only against a year that also had a deficit (or also a surplus).
  const same = bal.prior !== null && bal.prior !== undefined && Math.sign(bal.prior) === Math.sign(bal.value);
  const label = deficit ? 'Borrowed' : 'Surplus';
  // The balance as last revised, measured as the pop-up measures it: a deficit above zero.
  const later = laterAmount(year, bal, 'balance');
  if (later && deficit) later.value = -later.value;
  return { label, short: label, value: Math.abs(bal.value), ch: versus(Math.abs(bal.value), same ? Math.abs(bal.prior) : null, vsPeriod(year)), desc, fig: f, src: treasurySrc(year, f, later, Math.abs(bal.value)) };
}

/**
 * The three headline numbers, each with the pop-up behind it. In a year in progress each one also
 * says how far it runs (`when`): the month of the statement, and the day of the debt figure, which is later.
 * `key` names the series of the line under it (web/perspective.js sparkOf).
 */
export function headline(year, before) {
  const F = year.figures, debt = F['debt.total'], gap = gapSheet(year, before);
  const through = year.complete ? '' : ` through ${month(year.record_date)}`;
  const sheet = (f, extra = {}) => ({ label: f.label, value: f.value, ch: versus(f.value, f.prior, vsPeriod(year)), desc: f.desc, src: treasurySrc(year, f), ...extra });
  // The debt of a year in progress is a daily figure, later than the month the statement runs through. It was the
  // newest there was when it was downloaded. Treasury publishes another most working days, and the page cannot
  // know of those, so the words give the day the figure is for and do not call it the newest there is.
  const latest = year.complete ? {} : {
    ch: before ? versus(debt.value, before.value, `the end of fiscal year ${year.fiscal_year - 1}`) : null,
    desc: `${debt.desc} This is the figure for ${day(debt.date)}, the newest Treasury had published when OpenGov last downloaded the debt figures. Money collected and spent is counted${through}.`,
  };
  // Under the label the dates are short ("through Oct 2026"), so the line is no wider than the number below it.
  const when = year.complete ? null : `through ${month(year.record_date, true)}`;
  return [
    { key: 'receipts', label: 'Collected', when, color: C.blue, text: money(F['receipts.total'].value), sheet: sheet(F['receipts.total']) },
    { key: 'borrowed', label: gap.label, when, color: colorOf('flow.deficit'), text: money(gap.value), sheet: gap },
    // Total debt is a balance on a day (`on`), not money over the year: a conversion uses that day's month.
    // The pop-up is headed as the number is: Treasury's file calls it "National debt" (src/transform.mjs).
    { key: 'debt', label: 'Total debt', when: year.complete ? null : `on ${day(debt.date, true)}`, color: C.gray, text: money(debt.value), sheet: sheet(debt, { ...latest, label: 'Total debt' }), on: debt.date },
  ];
}

/** How total debt moved in each finished year, for the chart of the gap: { fiscal year: "rose by $2.53T" }. The first year has nothing before it. */
export const debtMoves = (rows) => Object.fromEntries(rows.slice(1).map((r, i) => [r.fiscal_year, moved(rows[i].debt, r.debt)]));

/**
 * The sentence that total debt moved by a different amount from the gap, in dollars: for the year on show, or for the
 * last finished year while a year is in progress. Null where there is no debt figure to compare.
 */
export function gapDebt(rows, year) {
  const at = gapDebtAt(rows, year);
  if (!at) return null;
  const { row, start, show } = at;
  return `Total debt does not move by the same amount: in ${row.fiscal_year} the gap was ${show(Math.abs(row.balance))} and total debt ${moved(start, row.debt, show)}.`;
}
/** The year gapDebt() speaks of (`row`), total debt at its start, and how to print the two amounts it sets side by side. */
function gapDebtAt(rows, year) {
  const i = year.complete ? rows.findIndex((r) => r.fiscal_year === year.fiscal_year) : rows.length - 1;
  const row = rows[i], start = year.complete ? year.figures['debt.total']?.prior : rows[i - 1]?.debt;
  if (!row || start === null || start === undefined) return null;
  // As in the pop-up: if the two round to the same short figure, both are given in full.
  return { row, start, show: money(between(start, row.debt)) === money(Math.abs(row.balance)) ? exact : money };
}
/**
 * The tag under the chart of the gap: the gap of the year gapDebt() speaks of and how total debt moved, each named, in
 * dollars, and "widest since" the year `since` where the caller gives it; its note is gapDebt()'s sentence (`body`, as the
 * caption gives it). Null where gapDebt() says nothing.
 */
export function gapDebtTag(rows, year, { since = null, body = null } = {}) {
  const at = gapDebtAt(rows, year);
  if (!at) return null;
  const { row, start, show } = at, gap = row.balance < 0 ? 'gap' : 'surplus';
  return tagOf('measure', `${row.fiscal_year}: ${gap} ${show(Math.abs(row.balance))}${since ? `, widest since ${since}` : ''} · total debt ${moved(start, row.debt, show).replace(' by ', ' ')}`, body ?? gapDebt(rows, year), [gap, 'total debt']);
}

/**
 * The sentence that the year on show had the widest gap since an earlier year of the series shown, or null. `gaps` is the
 * series in order, as [{ fy, gap, text }]: `gap` is the gap as shown (above zero for a deficit, below for a surplus; null
 * where the year is not drawn), `text` the words for it. Nothing is said for a surplus, for a year the gap of the year
 * before was as wide as, or for the widest year of all (the sentence before says so).
 */
export function widestSince(gaps, fy) {
  const w = widestOf(gaps, fy);
  if (!w) return null;
  return w.since ? `In ${fy} the gap, ${w.text}, was the widest since ${w.since}.` : `In ${fy} the gap, ${w.text}, was wider than in any earlier year shown.`;
}
/** What widestSince() says, as data: { since (the year), text } or { ever: true, text }, or null. */
export function widestOf(gaps, fy) {
  const i = gaps.findIndex((g) => g.fy === fy), own = gaps[i];
  if (!own || own.gap === null || !(own.gap > 0)) return null;
  const before = gaps.slice(0, i).filter((g) => g.gap !== null);
  if (!before.length) return null;
  const wider = before.filter((g) => g.gap >= own.gap).at(-1);
  if (wider) return fy - wider.fy >= 2 ? { since: wider.fy, text: own.text } : null;
  return gaps.some((g) => g.gap !== null && g.gap > own.gap) ? { ever: true, text: own.text } : null;
}

/**
 * The caption of "The gap, year by year": what the shaded area is, where the amounts come from (`intro`, when the years
 * shown come from more than one compiler), the widest gap and the gap of the year on show against the years before it,
 * and that total debt moved by a different amount.
 */
export function gapCaption(rows, year, { intro = null } = {}) {
  const worst = rows.reduce((a, b) => (b.balance < a.balance ? b : a));
  const gaps = rows.map((r) => ({ fy: r.fiscal_year, gap: -cents(r.balance), text: money(Math.abs(r.balance)) }));
  return [
    'The shaded area is the gap between what was spent and what was collected each year: the deficit.', intro,
    `The widest gap was ${money(Math.abs(worst.balance))} in ${worst.fiscal_year}.`,
    year.complete ? widestSince(gaps, year.fiscal_year) : null,
    gapDebt(rows, year),
  ].filter(Boolean).join(' ');
}

/**
 * The top level of the main diagram: where federal money comes from and where it goes. `program` (web/accounts-views.js
 * programOf) says what a purpose opens on: OMB's accounts or USAspending.gov's programs.
 */
export function topView(year, detail, group, before, program = null) {
  const F = year.figures;
  // The centre is always Treasury's published total, the same figure as the page title.
  const net = F['outlays.total'].value;
  const mk = (id, extra = {}) => ({ id, label: F[id].label, short: short(F[id].label), phone: PHONE[id], value: F[id].value, ch: versus(F[id].value, F[id].prior, vsPeriod(year)), desc: F[id].desc, fig: F[id], src: treasurySrc(year, F[id]), color: colorOf(id), ...extra });
  let L = year.flow.sources.map((x) => mk(x.id, x.id === 'flow.deficit' ? gapSheet(year, before) : {}));
  let R, total = net;
  const gaps = [];
  if (group === 'purpose') {
    R = year.flow.uses.map((x) => purposeItem(year, detail, x.id, colorOf(x.id), program));
    // Early in a year the purposes below zero are drawn on the left as money coming in, so each side is larger than the total.
    total = F[year.flow.center].value;
    if (cents(total) !== cents(net)) {
      const text = `Each side adds up to ${money(total)}, not the ${money(net)} total. The other ${money(total - net)} is collections: purposes that took in more in fees and payments than they spent. Treasury counts those as spending below zero. Here they are drawn on the left, as money coming in. “Of every $100” is measured against the ${money(net)}.`;
      gaps.push({ value: (cents(net) - cents(total)) / 100, text, tag: tagOf('gap', `Sides drawn to ${money(total)} · ${money(total - net)} of collections`, text) });
    }
  } else {
    // Agencies add up to Treasury's net total, so the collections drawn for the by-purpose view do not belong here.
    L = L.filter((x) => x.id !== 'flow.offsetting');
    const all = year.agencies.filter((a) => F[a.id].value > 0);
    const topA = all.slice(0, 8);
    R = topA.map((a) => treasuryItem(year, a.id, colorOf(a.id)));
    const rest = year.agencies.filter((x) => !topA.includes(x) && F[x.id].value !== 0);
    // "All other agencies" is what those agencies add up to. It is not worked out from the total.
    const restValue = sumOf(rest.map((a) => F[a.id]));
    const basis = rest.length ? treasuryBasis(year, F[rest[0].id]) : null;
    const other = { id: 'other_agencies', label: 'All other agencies', short: 'All other agencies', value: restValue, ch: null, color: C.gray, fig: null, list: rest.map((a) => F[a.id]).sort((a, b) => b.value - a.value), desc: 'Every other agency, added together. Agencies whose collections are larger than their spending are subtracted.', src: rest.length ? calcSrc(restValue, `the ${rest.length} agencies not drawn here, added together`, basis) : null };
    if (hasPositive(rest.map((a) => F[a.id]))) other.kids = () => ({ head: 'Other agencies', noun: 'agencies', one: 'agency', source: 'treasury', basis, items: rest.map((a) => treasuryItem(year, a.id)) });
    if (restValue < 0) {
      // Below zero it cannot be drawn to scale. It keeps its true amount and is drawn as the thinnest line.
      Object.assign(other, { value: 0, shown: restValue, real: restValue, desc: `${other.desc} ${year.complete ? 'This year' : 'So far this year'} they collected more than they spent, so together they are below zero.` });
      const text = `All other agencies together come to ${money(restValue)}${year.complete ? '' : ' so far'}: they collected more than they spent. That line is drawn at its smallest size, so the agencies drawn add up to ${money(sumOf(R))}, ${money(-restValue)} more than the ${money(net)} total.`;
      gaps.push({ value: restValue, text, tag: tagOf('gap', `All other agencies ${money(restValue)}: below zero, drawn thinnest`, text) });
    }
    if (rest.length) R.push(other);
  }
  return { L, R, total, base: net, centerValue: net, headL: 'Where it comes from', headR: 'Where it goes', crumbs: [], note: gaps.map((g) => g.text).join(' ') || null, background: null, gaps, tags: gaps.map((g) => g.tag), share: of100 };
}

// Where each kind of level comes from, shown above the diagram: the source, then the measure.
// In `exact` levels the parts below zero are collections and transfers that net out to the parent's figure.
const SOURCE = {
  treasury: { head: 'U.S. Treasury · paid out', exact: true },
  omb: { head: 'OMB · paid out', exact: true },
  census: { head: 'U.S. Census Bureau', exact: true },
  usa: { head: 'USAspending.gov · committed' },
  awards: { head: 'USAspending.gov · awards' },
};
/** A column heading as the lines to draw: on a narrow screen the measure goes on a second line instead of being dropped. */
export const headLines = (head, narrow) => (narrow ? head.split(' · ') : [head]);

/**
 * How the parts of a level relate to the published amount it breaks down (`own`): everything that is in
 * that amount but not in the picture is a gap, and each gap is said in the note with its dollars.
 * `t` is trim(level). `even` is true when the parts drawn add up to the amount.
 */
export function account(level, t, own) {
  const from = SOURCE[level.source];
  const gaps = [...(level.gaps ?? [])];
  const all = sumOf(level.items), below = t.hidden.filter((x) => !x.rest), n = below.reduce((c, x) => c + (x.count ?? 1), 0);
  // The level's own tags (two measures side by side), then a tag for each sentence that changes what a number means.
  const tags = [...(level.tags ?? []), ...(level.gaps ?? []).map((g) => g.tag).filter(Boolean)];
  // `more` is background, unless it names the parts below zero that the tag of what is subtracted is about.
  let more = level.more ?? null;
  if (from.exact && t.negative < 0) {
    const text = `The parts shown add up to ${money(t.total)}. ${money(-t.negative)} of collections and transfers between accounts is subtracted to reach ${money(all)}.`;
    gaps.push({ value: t.negative, text });
    tags.push(tagOf('gap', `Parts ${money(t.total)} − ${money(-t.negative)} below zero = ${money(all)}`, [more, text].filter(Boolean).join(' ')));
    more = null;
  }
  // What is not drawn in a level that does not net out (USAspending.gov's): its amounts, and the sentences that say what they are.
  const unseen = [];
  if (!from.exact && n) {
    const text = `${n === 1 ? `One ${level.one} with an amount` : `${n.toLocaleString('en-US')} ${level.parts ?? level.noun} with amounts`} below zero (${money(sumOf(below))}) ${n === 1 ? 'is' : 'are'} not drawn.`;
    gaps.push({ value: sumOf(below), text });
    unseen.push([sumOf(below), text]);
  }
  // A group of unnamed items that nets to zero or less. Where nobody knows how many there are, it goes by its own name.
  if (!from.exact) for (const x of t.hidden.filter((x) => x.rest)) {
    const text = !x.count ? `${x.label} are not drawn: together they come to ${money(x.value)}${x.why ? `, because ${x.why}` : ''}.` : x.count === 1 ? `One more ${level.one} is not drawn: it comes to ${money(x.value)}.` : `Another ${x.count.toLocaleString('en-US')} ${level.noun} are not drawn: together they come to ${money(x.value)}.`;
    gaps.push({ value: x.value, text });
    unseen.push([x.value, text]);
  }
  const residual = (cents(own) - cents(all) - cents(sumOf(level.gaps ?? []))) / 100;
  if (residual) {
    const text = `The ${level.noun} listed here add up to ${money(Math.abs(residual))} ${residual < 0 ? 'more' : 'less'} than the ${money(own)} total.`;
    gaps.push({ value: residual, text });
    tags.push(tagOf('gap', `Parts ≠ total by ${money(Math.abs(residual))}`, text));
  }
  if (unseen.length) tags.push(tagOf('gap', `${unseen.map(([v]) => money(v)).join(' and ')} not drawn`, [...unseen.map(([, text]) => text), `The parts shown add up to ${money(t.total)}.`].join(' ')));
  // The note: the background (behind the level's ⓘ on the page), then each tag's note, in that order, each once.
  const background = [level.note, more].filter(Boolean).join(' ') || null;
  const note = [background, ...tags.map((x) => partsText(x.body))].filter(Boolean).join(' ') || null;
  return { gaps, note, background, even: cents(t.total) === cents(own), tags };
}
/** The words of a note's parts: strings, and amounts ({ text }). */
const partsText = (parts) => parts.map((p) => (typeof p === 'string' ? p : p.text ?? p.textContent ?? '')).join('');

/**
 * The diagram to draw for one flow: its top level, or the level reached by following fx.path. Inside a purpose the view
 * carries `program`: the purpose, how deep it is on the path (`depth`), the measure drawn and what each measure offers.
 */
export function resolve(fx) {
  let view = fx.top();
  const path = [];
  for (const id of fx.path) {
    const parent = view.R.find((x) => x.id === id);
    const level = parent?.kids?.();
    if (!level) break;
    const t = trim(level);
    if (!t.items.length) break;
    path.push(id);
    const from = SOURCE[level.source];
    // The heading and the left node show the published amount this level breaks down, never the sum of what is drawn.
    const own = level.amount ?? parent.real ?? parent.shown ?? parent.value;
    const { gaps, note, background, even, tags } = account(level, t, own);
    const name = parent.short.length > 28 ? `${parent.short.slice(0, 27).trimEnd()}…` : parent.short;
    view = {
      // The bar is as tall as the parts drawn; the number on it is the amount itself, and so is its pop-up.
      L: [{ ...parent, ...level.self, value: t.total, shown: own, real: own, isParent: true }],
      R: t.items, total: t.total, centerValue: own, gaps, tags, background,
      headL: from.head, headR: level.head,
      crumbs: [...view.crumbs, parent.label], note,
      // The purpose a measure was chosen for; the levels beneath it keep it (a group of smaller items repeats its level's).
      program: view.program ?? (level.program ? { ...level.program, depth: path.length - 1 } : null),
      // A share is of the parent when the parts drawn add up to it. Otherwise it is of what is drawn, and says so.
      base: even ? own : t.total,
      share: (x) => `${part(x)} of ${even ? name : `the ${money(t.total)} shown`}`,
    };
  }
  fx.path = path;
  return view;
}

/** What the page prints for one node of a view: its amount, its share line, and the amount its pop-up gives. */
export function printed(view, n) {
  const amount = n.shown ?? n.value;
  // A share is printed for a part, not for the whole, and not for an amount at or below zero.
  // A node may name its own base (`n.base`), where the two sides of a diagram are shares of different amounts.
  const share = n.isParent || n.noShare || !(n.value > 0) ? null : n.value / (n.base ?? view.base ?? view.total);
  return { amount, text: money(amount), share, shareText: share === null ? null : view.share(share, n), sheet: n.real ?? amount };
}
