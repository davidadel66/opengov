// What each federal diagram shows: the top level, and every level beneath it.
// This is the site's view-building code, kept apart from the drawing in index.html so that
// test/site.test.mjs can run it over every year and check what would be displayed.
// The state diagrams are built in web/state-views.js; they share trim(), resolve() and printed().

import { h, money, exact, part, versus, day, month } from './lib.js';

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
/** Where a Treasury figure comes from: the measure, the period, the statement, and the published rows behind it. */
function treasurySrc(year, f) {
  const n = f.rows.length;
  const rows = link(f.verify_url, `see the ${n > 1 ? `${n} published rows` : 'published row'} ↗`);
  if (f.id.startsWith('debt.')) return [`Exactly ${exact(f.value)} · U.S. Treasury, total debt outstanding on ${f.date} · `, rows];
  const added = n > 1 ? `${n} published rows added together` : 'one published row';
  const how = f.calc === 'sum' ? added : f.calc === 'negsum' ? `${added}, with the sign changed` : null;
  // The deficit is published as a negative number and shown here as a positive one.
  const flipped = f.calc === 'abs' && Number(f.rows[0][2]) < 0 ? ' (printed there as a negative number)' : null;
  return [`Exactly ${exact(f.value)} · ${how ? `calculated by OpenGov: ${how} · ` : ''}U.S. Treasury, ${measureOf(f.id)}, ${periodOf(year)} · statement dated ${f.date} · `, rows, flipped].filter(Boolean);
}

// ---- What is inside each branch -------------------------------------------------------------
// An item may have `kids`: a function returning the level beneath it,
// { head, noun, one, source, items, note, amount, self, more, gaps, group }.
//   items   every part of the level, including parts below zero, which are not drawn but are counted.
//           `rest` marks a group of unnamed items, `below` a group that are each below zero, and
//           `pin` an item that always keeps its own line.
//   amount  the published amount the level breaks down, when it is not the parent item's own
//           (USAspending's total for a purpose, under Treasury's figure for that purpose).
//   self    what the left node says about that amount, in place of the parent item's own source.
//   note    names the source and the measure. `more` and `gaps` explain how the parts relate to
//           the amount; a gap is { value, text } for money that is in the amount but not in `items`.
//   basis   the source, measure and period of the items, for the pop-up of a group made from them.
//           A `rest` item says what it is `made` of. `listReq` is the request that returns the whole list.
//   group   (lumped, rest) => the name of a group of smaller items, where "N smaller <noun>" would not be true of it.
// Treasury levels are parts of Treasury's own figure (money paid out). USAspending levels are a
// different measure (money committed), and say so in `note`.

function treasuryItem(year, id, color) {
  const F = year.figures, f = F[id], ids = year.children?.[id] ?? [];
  // The list has every line with an amount, below zero too, so it adds up to the figure above it.
  const item = { id, label: f.label, short: short(f.label), value: f.value, ch: versus(f.value, f.prior, vsPeriod(year)), desc: f.desc, fig: f, src: treasurySrc(year, f), color: COLOR[id] ?? color, list: ids.map((k) => F[k]).filter((k) => k.value !== 0).sort((a, b) => b.value - a.value) };
  if (hasPositive(ids.map((k) => F[k]))) item.kids = () => ({ head: 'What is inside', noun: 'lines', one: 'line', source: 'treasury', basis: treasuryBasis(year, f), items: ids.map((k) => treasuryItem(year, k, inherit(item))) });
  return item;
}

function purposeItem(year, detail, id, color = colorOf(id)) {
  const F = year.figures, f = F[id];
  const item = { id, label: f.label, short: short(f.label), value: f.value, ch: versus(f.value, f.prior, vsPeriod(year)), desc: f.desc, fig: f, src: treasurySrc(year, f), color };
  if (f.rows.length > 1) item.list = f.rows.map(([, name, amt]) => ({ label: name, value: Number(amt) })).sort((a, b) => b.value - a.value);
  const fn = detail?.functions[id];
  if (id === 'flow.other_functions') {
    const ids = year.functions.filter((x) => f.rows.some((r) => r[0] === F[x].rows[0][0]));
    if (hasPositive(ids.map((x) => F[x]))) item.kids = () => ({ head: 'Smaller purposes', noun: 'purposes', one: 'purpose', source: 'treasury', basis: treasuryBasis(year, f), items: ids.map((x) => purposeItem(year, detail, x, COLOR[x])) });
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
  return {
    head: 'Programs', noun: 'programs', one: 'program', source: 'usa', basis: usaBasis(d), listReq, items, amount: fn.amount,
    // The parent item is Treasury's figure for the purpose. This level is USAspending's, so the left node carries USAspending's amount and source.
    self: { ch: null, fig: null, list: null, desc: `What the government committed under ${parent.label} ${during(d)}, as USAspending.gov counts it: money promised, including money moved between government accounts. Treasury counts ${money(fn.treasury_net_outlays)} as paid out for the same purpose.${otherMonths(d)}`, src: usaSrc(d, fn.amount, COMMITTED), req: usaReq(d, 'budget_function', {}) },
    note: `These are USAspending.gov's figures: ${money(fn.amount)} committed under ${parent.label}${d.complete === false ? ` ${during(d)}` : ''}. That counts money promised ${d.complete === false ? 'in those months' : 'during the year'}, including money moved between government accounts, so it is not the same as the ${money(fn.treasury_net_outlays)} Treasury counts as paid out.${otherMonths(d)}`,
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
  return { head: 'What it buys', noun: 'categories', one: 'category', source: 'usa', basis: usaBasis(d), listReq: usaReq(d, 'object_class', { budget_function: p.fn, federal_account: p.id }), items, amount: p.amount, note: `What the ${money(p.amount)} committed to this program was for, as reported to USAspending.gov.` };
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
  const level = { head: 'Who received it', noun: 'recipients', one: 'recipient', source: 'usa', basis: usaBasis(d, `${COMMITTED} linked to a recipient`, at), listReq: req, items, amount: b.amount, note: `Who the money was committed to, as reported to USAspending.gov.${r.downloaded_at ? ` This list is as recorded by ${day(at.slice(0, 10))}${d.downloaded_at ? `, the amount it sits under as recorded by ${day(d.downloaded_at.slice(0, 10))}` : ', which is not the day of the amount it sits under'}.` : ''}` };
  if (unlinked < 0) {
    // USAspending's award records can add up to more than the account reported. Both are shown as published; the heading stays the account's amount.
    level.gaps = [{ value: unlinked, text: `USAspending.gov's award records add up to ${money(r.total)} here${blank ? `, ${money(blank)} of it with no recipient named` : ''}. That is ${money(-unlinked)} more than the ${money(b.amount)} the account reported for this kind of spending. The two are reported separately and do not agree.` }];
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
    if (lumped.length) other.kids = () => ({ ...level, amount: undefined, self: undefined, more: undefined, gaps: undefined, items: [...lumped, ...rest] });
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
const moved = (from, to, show = money) => `${to >= from ? 'rose' : 'fell'} by ${show(between(from, to))}`;
const WHY_DEBT_DIFFERS = 'Total debt also counts what the government owes its own trust funds, and it moves with the Treasury’s cash balance and federal lending.';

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
  if (debt && start !== null && year.complete) debtWords = ` Total debt ${moved(start, debt.value, show).replace(' by ', ' by a different amount, ')}, in the same year. ${WHY_DEBT_DIFFERS}`;
  else if (debt && start !== null) debtWords = ` Total debt is counted to a different date: on ${day(debt.date)} it was ${show(between(start, debt.value))} ${debt.value >= start ? 'higher' : 'lower'} than at the end of fiscal year ${year.fiscal_year - 1}. ${WHY_DEBT_DIFFERS}`;
  else if (debt) debtWords = ` Total debt moves by a different amount. ${WHY_DEBT_DIFFERS}`;
  const desc = deficit
    ? `What the government spent ${when}, minus what it collected. This is the deficit, and borrowing covers it.${debtWords}`
    : `What the government collected ${when}, minus what it spent. This is a surplus.${debtWords}`;
  // The amount is shown above zero, so the change is measured the same way, and only against a year that also had a deficit (or also a surplus).
  const same = bal.prior !== null && bal.prior !== undefined && Math.sign(bal.prior) === Math.sign(bal.value);
  const label = deficit ? 'Borrowed' : 'Surplus';
  return { label, short: label, value: Math.abs(bal.value), ch: versus(Math.abs(bal.value), same ? Math.abs(bal.prior) : null, vsPeriod(year)), desc, fig: f, src: treasurySrc(year, f) };
}

/**
 * The three headline numbers, each with the pop-up behind it. In a year in progress each one also
 * says how far it runs (`when`): the month of the statement, and the day of the debt figure, which is later.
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
    { label: 'Collected', when, color: C.blue, text: money(F['receipts.total'].value), sheet: sheet(F['receipts.total']) },
    { label: gap.label, when, color: colorOf('flow.deficit'), text: money(gap.value), sheet: gap },
    { label: 'Total debt', when: year.complete ? null : `on ${day(debt.date, true)}`, color: C.gray, text: money(debt.value), sheet: sheet(debt, latest) },
  ];
}

/** How total debt moved in each finished year, for the chart of the gap: { fiscal year: "rose by $2.53T" }. The first year has nothing before it. */
export const debtMoves = (rows) => Object.fromEntries(rows.slice(1).map((r, i) => [r.fiscal_year, moved(rows[i].debt, r.debt)]));

/** The caption of "The gap, year by year": what the shaded area is, and that total debt moved by a different amount. */
export function gapCaption(rows, year) {
  const worst = rows.reduce((a, b) => (b.balance < a.balance ? b : a));
  const text = `The shaded area is the gap between what was spent and what was collected each year: the deficit. The widest gap was ${money(Math.abs(worst.balance))} in ${worst.fiscal_year}.`;
  // Give the debt beside the gap for the year on show, or for the last finished year while a year is in progress.
  const i = year.complete ? rows.findIndex((r) => r.fiscal_year === year.fiscal_year) : rows.length - 1;
  const row = rows[i], start = year.complete ? year.figures['debt.total']?.prior : rows[i - 1]?.debt;
  if (!row || start === null || start === undefined) return text;
  // As in the pop-up: if the two round to the same short figure, both are given in full.
  const show = money(between(start, row.debt)) === money(Math.abs(row.balance)) ? exact : money;
  return `${text} Total debt does not move by the same amount: in ${row.fiscal_year} the gap was ${show(Math.abs(row.balance))} and total debt ${moved(start, row.debt, show)}.`;
}

/** The top level of the main diagram: where federal money comes from and where it goes. */
export function topView(year, detail, group, before) {
  const F = year.figures;
  // The centre is always Treasury's published total, the same figure as the page title.
  const net = F['outlays.total'].value;
  const mk = (id, extra = {}) => ({ id, label: F[id].label, short: short(F[id].label), value: F[id].value, ch: versus(F[id].value, F[id].prior, vsPeriod(year)), desc: F[id].desc, fig: F[id], src: treasurySrc(year, F[id]), color: colorOf(id), ...extra });
  let L = year.flow.sources.map((x) => mk(x.id, x.id === 'flow.deficit' ? gapSheet(year, before) : {}));
  let R, total = net;
  const gaps = [];
  if (group === 'purpose') {
    R = year.flow.uses.map((x) => purposeItem(year, detail, x.id));
    // Early in a year the purposes below zero are drawn on the left as money coming in, so each side is larger than the total.
    total = F[year.flow.center].value;
    if (cents(total) !== cents(net)) gaps.push({ value: (cents(net) - cents(total)) / 100, text: `Each side adds up to ${money(total)}, not the ${money(net)} total. The other ${money(total - net)} is collections: purposes that took in more in fees and payments than they spent. Treasury counts those as spending below zero. Here they are drawn on the left, as money coming in. “Of every $100” is measured against the ${money(net)}.` });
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
      gaps.push({ value: restValue, text: `All other agencies together come to ${money(restValue)}${year.complete ? '' : ' so far'}: they collected more than they spent. That line is drawn at its smallest size, so the agencies drawn add up to ${money(sumOf(R))}, ${money(-restValue)} more than the ${money(net)} total.` });
    }
    if (rest.length) R.push(other);
  }
  return { L, R, total, base: net, centerValue: net, headL: 'Where it comes from', headR: 'Where it goes', crumbs: [], note: gaps.map((g) => g.text).join(' ') || null, gaps, share: of100 };
}

// Where each kind of level comes from, shown above the diagram: the source, then the measure.
// In `exact` levels the parts below zero are collections and transfers that net out to the parent's figure.
const SOURCE = {
  treasury: { head: 'U.S. Treasury · paid out', exact: true },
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
  if (from.exact && t.negative < 0) gaps.push({ value: t.negative, text: `The parts shown add up to ${money(t.total)}. ${money(-t.negative)} of collections and transfers between accounts is subtracted to reach ${money(all)}.` });
  if (!from.exact && n) gaps.push({ value: sumOf(below), text: `${n === 1 ? `One ${level.one} with an amount` : `${n.toLocaleString('en-US')} ${level.parts ?? level.noun} with amounts`} below zero (${money(sumOf(below))}) ${n === 1 ? 'is' : 'are'} not drawn.` });
  // A group of unnamed items that nets to zero or less. Where nobody knows how many there are, it goes by its own name.
  if (!from.exact) for (const x of t.hidden.filter((x) => x.rest)) gaps.push({ value: x.value, text: !x.count ? `${x.label} are not drawn: together they come to ${money(x.value)}${x.why ? `, because ${x.why}` : ''}.` : x.count === 1 ? `One more ${level.one} is not drawn: it comes to ${money(x.value)}.` : `Another ${x.count.toLocaleString('en-US')} ${level.noun} are not drawn: together they come to ${money(x.value)}.` });
  const residual = (cents(own) - cents(all) - cents(sumOf(level.gaps ?? []))) / 100;
  if (residual) gaps.push({ value: residual, text: `The ${level.noun} listed here add up to ${money(Math.abs(residual))} ${residual < 0 ? 'more' : 'less'} than the ${money(own)} total.` });
  const note = [level.note, level.more, ...gaps.map((g) => g.text), !from.exact && t.hidden.length ? `The parts shown add up to ${money(t.total)}.` : null].filter(Boolean).join(' ') || null;
  return { gaps, note, even: cents(t.total) === cents(own) };
}

/** The diagram to draw for one flow: its top level, or the level reached by following fx.path. */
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
    const { gaps, note, even } = account(level, t, own);
    const name = parent.short.length > 28 ? `${parent.short.slice(0, 27).trimEnd()}…` : parent.short;
    view = {
      // The bar is as tall as the parts drawn; the number on it is the amount itself, and so is its pop-up.
      L: [{ ...parent, ...level.self, value: t.total, shown: own, real: own, isParent: true }],
      R: t.items, total: t.total, centerValue: own, gaps,
      headL: from.head, headR: level.head,
      crumbs: [...view.crumbs, parent.label], note,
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
