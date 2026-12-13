// The federal diagrams on the site, checked as a reader would see them.
// This runs the site's own view-building code (web/views.js) over data/export/: every fiscal year,
// both groupings, every level that can be opened. Three display rules must hold in every view:
//   1. A heading shows the parent's own published amount, never the sum of what is drawn.
//   2. When the parts drawn do not add up to that amount, the note says how much is not drawn, in dollars.
//   3. Every "X% of Y" and "$X of every $100" is true for the Y that is named.
//   4. Every pop-up names the measure, the period and the source. A number OpenGov calculates says so,
//      and "The request that returns it" is printed only for a number the request returns.
// Inside a purpose the rules hold under both measures: money paid out, account by account (OMB's database), and money
// committed, by program (USAspending.gov). The walk opens every purpose in each, where the year has it.
// Rules 1 to 3 are also checked for the diagrams on a state's page (web/state-views.js): the federal
// money in every state and territory in every year, and every state government's own budget.
// These tests read the views. That index.html prints them is checked in test/site-page.test.mjs.
// Nothing here expects a particular amount, date or number of views: the saved data is refreshed, and
// what must hold is the rule. Cases the saved data may not hold are covered by the made-up ones at the end.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { topView, resolve, printed, headLines, headline, gapSheet, gapCaption, debtMoves, requestLine, bars } from '../web/views.js';
import { awardsView, budgetView } from '../web/state-views.js';
import { programOf } from '../web/accounts-views.js';
import { money, exact, pct, day, month } from '../web/lib.js';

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

const read = (path) => JSON.parse(readFileSync(new URL(`../data/export/${path}`, import.meta.url), 'utf8'));
const cents = (v) => Math.round(v * 100);
const sum = (xs) => xs.reduce((t, x) => t + cents(x), 0);
const textOf = (parts) => (parts ?? []).map((x) => (typeof x === 'string' ? x : x.textContent)).join('');
/** A pop-up's words: a string, or (where they carry a link) a list of words and links. */
const wordsOf = (desc) => (typeof desc === 'string' ? desc : textOf(desc));

/** Every view one flow can show: the top level, then each branch that opens, as { path, view, above, clicked }. */
function everyView(top) {
  const out = [];
  const visit = (path, above, clicked) => {
    const fx = { top, path: [...path] };
    const view = resolve(fx);
    assert.deepEqual(fx.path, path, 'a branch that offers to open must open');
    out.push({ path, view, above, clicked });
    for (const n of view.R) if (n.kids) visit([...path, n.id], view, n);
  };
  visit([], null, null);
  return out;
}

// Walk the real data once; the tests below all read this list.
const index = read('index.json');
/** Total debt at the end of the year before, as the page hands it to the views. */
const debtBefore = (fy) => { const last = index.fiscal_years.find((y) => y.fiscal_year === fy - 1); return last ? { value: last.debt, date: last.debt_date } : null; };
const all = [];
const years = [];
for (const info of index.fiscal_years) {
  const year = read(`fiscal-years/${info.fiscal_year}.json`);
  const detail = info.detail_file ? read(info.detail_file) : null, accounts = info.accounts_file ? read(info.accounts_file) : null;
  years.push({ year, before: debtBefore(info.fiscal_year) });
  // By purpose in each measure the year has (where it has one, a purpose opens on that one whatever is chosen); by agency once.
  const ways = [['purpose', 'paid'], ...(detail && accounts ? [['purpose', 'committed']] : []), ['agency', 'paid']];
  for (const [group, measure] of ways) {
    const program = programOf(index, info.fiscal_year, accounts, measure);
    for (const v of everyView(() => topView(year, detail, group, debtBefore(info.fiscal_year), program))) all.push({ ...v, year, detail, accounts, group, measure, where: `${info.fiscal_year} by ${group}${group === 'purpose' ? `, ${measure}` : ''} / ${v.view.crumbs.join(' / ') || 'top'}` });
  }
}
const drawn = (view) => sum(view.R.map((n) => n.value));
const isUsa = (view) => view.headL.startsWith('USAspending.gov');
const isOmb = (view) => view.headL.startsWith('OMB');

/** The saved USAspending records a view was built from, found from the ids on its path: purpose, program, kind of spending. */
function records({ path, detail }) {
  const last = (re) => path.findLast((id) => re.test(id));
  const fn = detail?.functions[last(/^function\./)];
  const p = fn?.programs.find((x) => `p${x.id}` === last(/^p\d+$/));
  const b = p?.buys?.find((x) => `c${x.id}` === last(/^c\d+$/));
  return { fn, p, b };
}
/** Which level a view is, by the last branch opened. Views inside a "N smaller ..." group are left to the general rules. */
const levelOf = (v) => (/^c\d+$/.test(v.path.at(-1)) ? 'recipients' : /^p\d+$/.test(v.path.at(-1)) ? 'buys' : /^function\./.test(v.path.at(-1)) && isUsa(v.view) ? 'programs' : /^function\./.test(v.path.at(-1)) && isOmb(v.view) ? 'paid' : null);
/** The part of a source line before any line of its own (a budget authority line under an account's net outlays). */
const firstLine = (parts) => textOf((parts ?? []).filter((x) => !(typeof x !== 'string' && x.tag === 'span' && x.attrs.class === 'line')));

/** Fail with a count and the first few cases, so one broken rule does not print thousands of lines. */
function none(problems, what) {
  assert.equal(problems.length, 0, `${what}: ${problems.length} problems in ${all.length} views.\n  ${problems.slice(0, 8).join('\n  ')}`);
}

test('the walk covers every year, both groupings, and every level that can be opened', () => {
  assert.equal(new Set(all.map((v) => `${v.year.fiscal_year} ${v.group}`)).size, index.fiscal_years.length * 2);
  for (const level of ['programs', 'buys', 'recipients']) assert.ok(all.some((v) => levelOf(v) === level), `no ${level} view was reached`);
  // OMB's accounts, in every year that has them, down to the accounts beneath a subfunction.
  for (const info of index.fiscal_years.filter((y) => y.accounts_file)) assert.ok(all.some((v) => v.year.fiscal_year === info.fiscal_year && levelOf(v) === 'paid'), `${info.fiscal_year}: no purpose was opened on OMB's accounts`);
  if (index.fiscal_years.some((y) => y.accounts_file)) assert.ok(all.some((v) => /^s\d+$/.test(v.path.at(-1)) && isOmb(v.view)), 'no subfunction was opened');
  assert.ok(all.some((v) => v.group === 'agency' && v.path.length >= 3), 'no agency line was reached');
});

test('rule 1: a heading shows the parent\'s own published amount, not the sum of what is drawn', () => {
  const problems = [];
  for (const v of all) {
    const { view, above, clicked, year } = v;
    const centre = cents(view.centerValue);
    if (!above) {
      // The top of the diagram is Treasury's published total, the same figure as the page title.
      if (centre !== cents(year.figures['outlays.total'].value)) problems.push(`${v.where}: centre ${view.centerValue}, Treasury's total is ${year.figures['outlays.total'].value}`);
      continue;
    }
    const { fn, p, b } = records(v);
    const level = levelOf(v);
    // Opening a purpose changes the source: the amount is then USAspending's total for the purpose (money committed) or
    // OMB's (money paid out, Table 3.2), not Treasury's.
    const own = level === 'programs' ? fn.amount : level === 'paid' ? v.accounts.functions[v.path.at(-1)].omb_total.value : level === 'buys' ? p.amount : level === 'recipients' ? b.amount : printed(above, clicked).amount;
    if (centre !== cents(own)) problems.push(`${v.where}: centre ${view.centerValue}, the amount it breaks down is ${own}`);
    if (level !== 'programs' && level !== 'paid' && cents(printed(above, clicked).amount) !== cents(own)) problems.push(`${v.where}: the branch said ${printed(above, clicked).amount} before it was opened`);
    // The node on the left is that same amount, and so is the pop-up behind its number.
    const left = printed(view, view.L[0]);
    if (view.L.length !== 1 || cents(left.amount) !== centre || cents(left.sheet) !== centre) problems.push(`${v.where}: left node prints ${left.amount}, its pop-up ${left.sheet}, the centre ${view.centerValue}`);
  }
  none(problems, 'heading is not the parent\'s own amount');
});

test('rule 2: when the parts drawn do not add up to the heading, the note says how much is not drawn', () => {
  const problems = [];
  for (const v of all) {
    const { view } = v;
    const gap = cents(view.centerValue) - drawn(view);
    const gaps = view.gaps ?? [];
    // Every dollar between the heading and the picture belongs to a gap the view states.
    if (gap !== sum(gaps.map((g) => g.value))) problems.push(`${v.where}: heading ${view.centerValue}, parts drawn ${drawn(view) / 100}, stated gaps ${JSON.stringify(gaps.map((g) => g.value))}`);
    for (const g of gaps) {
      if (!view.note?.includes(g.text)) problems.push(`${v.where}: a gap of ${g.value} is not in the note`);
      if (cents(g.value) !== 0 && !g.text.includes(money(Math.abs(g.value)))) problems.push(`${v.where}: the note does not give ${money(Math.abs(g.value))}: ${g.text}`);
    }
    // What is drawn balances: the left bar is as tall as the parts beside it.
    if (sum(view.L.map((n) => n.value)) !== cents(view.total)) problems.push(`${v.where}: left side drawn to ${sum(view.L.map((n) => n.value)) / 100}, diagram to ${view.total}`);
    if (v.above && drawn(view) !== cents(view.total)) problems.push(`${v.where}: right side drawn to ${drawn(view) / 100}, diagram to ${view.total}`);
  }
  none(problems, 'a difference between heading and picture is not explained');
});

test('rule 2, against the saved data: negative amounts, unnamed recipients, and unlinked money are all accounted for', () => {
  const problems = [];
  for (const v of all) {
    const { view } = v, note = view.note ?? '';
    const { fn, p, b } = records(v);
    const level = levelOf(v);
    const labels = [...view.L, ...view.R].map((n) => n.label);
    if (labels.includes('Blank Recipient')) problems.push(`${v.where}: USAspending's placeholder "Blank Recipient" is shown as if it were a recipient`);
    if (level === 'programs' && fn.negative_programs.amount < 0 && !(note.includes('below zero') && note.includes(money(fn.negative_programs.amount)))) problems.push(`${v.where}: programs below zero (${fn.negative_programs.amount}) are not mentioned`);
    if (level === 'buys') {
      const below = sum(p.buys.filter((x) => x.amount < 0).map((x) => x.amount)) / 100;
      if (below < 0 && !(note.includes('below zero') && note.includes(money(below)))) problems.push(`${v.where}: categories below zero (${below}) are not mentioned`);
    }
    if (level === 'recipients') {
      const r = b.recipients;
      const blank = sum(r.largest.filter((x) => x.name === 'Blank Recipient').map((x) => x.amount)) / 100;
      const unlinked = (cents(b.amount) - cents(r.total)) / 100;
      const more = r.count - r.largest.length, remainder = (cents(r.total) - sum(r.largest.map((x) => x.amount))) / 100;
      // Money the account reported that no award record covers is its own line, to the cent.
      const line = view.R.find((n) => n.id === 'unlinked');
      if (unlinked > 0 && cents(line?.value ?? 0) !== cents(unlinked)) problems.push(`${v.where}: ${unlinked} is not linked to a recipient, the diagram shows ${line?.value}`);
      if (unlinked > 0 && !note.includes(`ties ${money((cents(r.total) - cents(blank)) / 100)} of this ${money(b.amount)} to recipients`)) problems.push(`${v.where}: note does not say what is tied to recipients: ${note}`);
      if (unlinked <= 0 && line) problems.push(`${v.where}: an unlinked line is drawn although the award records cover the amount`);
      // Award records that add up to more than the account reported are said to be more, with the difference.
      if (unlinked < 0 && !(note.includes('more than') && note.includes(money(-unlinked)) && !note.includes('The rest is not linked'))) problems.push(`${v.where}: recipients add up to ${-unlinked} more than the amount, note: ${note}`);
      // Recipients beyond the ones listed are either drawn as a group or counted in the note.
      if (more > 0 && remainder > 0 && !view.R.some((n) => n.id === 'other')) problems.push(`${v.where}: ${more} more recipients (${remainder}) are neither drawn nor mentioned`);
      if (more > 0 && remainder <= 0 && !(note.includes(more === 1 ? 'One more recipient' : `Another ${more.toLocaleString('en-US')} recipients`) && note.includes(money(remainder)))) problems.push(`${v.where}: ${more} more recipients netting to ${remainder} are not mentioned`);
      if (r.largest.some((x) => x.amount < 0) && !note.includes('below zero')) problems.push(`${v.where}: recipients below zero are not mentioned`);
    }
  }
  none(problems, 'something in the saved data is neither drawn nor mentioned');
});

/** Does a printed share agree with the true one, to the precision it is printed with? "100%" must be all of it. */
function shareHolds(text, x) {
  if (text === 'under 0.1%') return x < 0.001;
  if (text === 'over 99.9%') return x > 0.999 && x < 1;
  const m = /^(\d+)(?:\.(\d))?%$/.exec(text);
  if (!m) return false;
  if (Number(m[1]) >= 100) return x === 1 && m[2] === undefined;
  return Math.abs(x * 100 - Number(text.slice(0, -1))) <= (m[2] === undefined ? 0.5 : 0.05) + 1e-9;
}

test('rule 3: every share is true for the thing it names', () => {
  const problems = [];
  const withShares = new Set();
  for (const v of all) {
    const { view, above } = v;
    const centre = cents(view.centerValue), parts = drawn(view);
    for (const n of [...view.L, ...view.R]) {
      const p = printed(view, n);
      if (p.shareText === null) continue;
      withShares.add(v.where);
      const say = (why) => problems.push(`${v.where}: “${n.label}: ${p.text}, ${p.shareText}” ${why}`);
      if (!(n.value > 0) || n.isParent) { say('has a share although it is not a part drawn to scale'); continue; }
      let m;
      if (!above) {
        // "$X of every $100": of the total in the centre, which is Treasury's net spending.
        m = /^\$([\d.]+) of every \$100$/.exec(p.shareText);
        const per100 = (cents(n.value) / centre) * 100;
        const step = !m ? 0 : m[1].includes('.') ? 10 ** -m[1].split('.')[1].length : 1;
        // A share too small or too close to all of it to round says so instead.
        const edge = p.shareText === 'under $0.01 of every $100' ? per100 < 0.01 : p.shareText === 'over $99.9 of every $100' ? per100 > 99.9 && per100 < 100 : null;
        if (edge === false || (edge === null && (!m || Math.abs(per100 - Number(m[1])) > step / 2 + 1e-9))) say(`is ${per100.toFixed(3)} of every $100 of the ${money(view.centerValue)} in the centre`);
        if (m && Number(m[1]) >= 100 && cents(n.value) < centre) say('rounds up to all of it');
      } else if ((m = /^(.+) of the (\S+) shown$/.exec(p.shareText))) {
        // A share of what is drawn: the amount named must be the sum of the parts, and must differ from the heading.
        if (m[2] !== money(parts / 100)) say(`names ${m[2]}, the parts shown add up to ${money(parts / 100)}`);
        if (parts === centre) say('is worded as a share of the parts shown although they add up to the heading');
        if (!shareHolds(m[1], cents(n.value) / parts)) say(`is ${((cents(n.value) / parts) * 100).toFixed(3)}% of the parts shown`);
      } else if ((m = /^(.+?) of (.+)$/.exec(p.shareText))) {
        // A share of the parent: only when the parts add up to the parent's amount, which is the number on the left node.
        const parent = view.L[0];
        const name = parent.short.length > 28 ? `${parent.short.slice(0, 27).trimEnd()}…` : parent.short;
        if (m[2] !== name) say(`names “${m[2]}”, the parent is “${name}”`);
        if (parts !== centre) say(`names the parent, but the parts shown add up to ${money(parts / 100)} and the parent is ${money(view.centerValue)}`);
        if (!shareHolds(m[1], cents(n.value) / centre)) say(`is ${((cents(n.value) / centre) * 100).toFixed(3)}% of ${money(view.centerValue)}`);
      } else say('is not a share this test can read');
    }
  }
  // Every diagram prints shares at its top level, in every year and both groupings, so none of this passed unread.
  for (const v of all.filter((x) => !x.above)) assert.ok(withShares.has(v.where), `${v.where}: no share is printed`);
  none(problems, 'a share is not true for what it names');
});

test('the source and the measure are named at every level, on wide and narrow screens', () => {
  const problems = [];
  // Both columns of every diagram have a heading.
  for (const v of all) if (!v.view.headL || !v.view.headR) problems.push(`${v.where}: headings “${v.view.headL}” and “${v.view.headR}”`);
  for (const v of all.filter((x) => x.above)) {
    const { view } = v;
    const measure = isUsa(view) ? 'committed' : 'paid out';
    // A level is one measure from one source: under a purpose, the one its toggle has pressed.
    if (view.program && (view.program.measure === 'paid') !== isOmb(view)) problems.push(`${v.where}: the toggle says ${view.program.measure}, the heading “${view.headL}”`);
    if (view.program && v.group !== 'purpose') problems.push(`${v.where}: a measure toggle outside a purpose`);
    // OMB's levels say in the note whose figures they are and the measure; a group of the smaller ones has no note (its heading says both).
    if (isOmb(view) && v.path.at(-1) !== 'other' && !(/OMB's figures/.test(view.note ?? '') && /paid out/.test(view.note ?? ''))) problems.push(`${v.where}: the note does not name OMB and the measure: ${view.note}`);
    if (!view.headL.endsWith(` · ${measure}`)) problems.push(`${v.where}: heading “${view.headL}”`);
    const narrow = headLines(view.headL, true);
    if (narrow.length !== 2 || narrow[1] !== measure) problems.push(`${v.where}: narrow heading ${JSON.stringify(narrow)} drops the measure`);
    if (headLines(view.headL, false).join() !== view.headL) problems.push(`${v.where}: wide heading is not the heading`);
    // A purpose's programs say in the note that the money is committed, not paid out, beside Treasury's paid out, and the
    // tag names both measures; the levels beneath it are named by their heading alone (above), which is always in view.
    if (isUsa(view) && levelOf(v) === 'programs') {
      if (!/committed/.test(view.note ?? '')) problems.push(`${v.where}: the note does not name the measure: ${view.note}`);
      if (!view.tags.some((t) => t.rule === 'measure' && t.names.join() === 'USAspending.gov,Treasury')) problems.push(`${v.where}: no tag names both measures`);
    }
  }
  none(problems, 'a level does not name its measure');
});

test('inside a purpose the left node is USAspending\'s figure with USAspending\'s source, and the note names both measures', () => {
  const programs = all.filter((v) => levelOf(v) === 'programs');
  // Every year that has programs and recipients saved is looked inside.
  for (const info of index.fiscal_years.filter((y) => y.detail_file)) assert.ok(programs.some((v) => v.year.fiscal_year === info.fiscal_year), `${info.fiscal_year}: no purpose was opened`);
  const problems = [];
  for (const v of programs) {
    const { view, clicked } = v, left = view.L[0], { fn } = records(v);
    if (left.fig || left.ch) problems.push(`${v.where}: the node carries Treasury's statement or its change from last year`);
    const src = textOf(left.src);
    if (!(src.includes('USAspending.gov') && src.includes('money committed') && src.includes(`fiscal year ${v.year.fiscal_year}`))) problems.push(`${v.where}: source line “${src}”`);
    if (!left.req?.includes('"type":"budget_function"')) problems.push(`${v.where}: the request shown does not return the purpose's total`);
    // Treasury's net outlays and USAspending's obligations: both figures, both named.
    for (const need of ['USAspending.gov', 'committed', 'Treasury', 'paid out', money(fn.amount), money(fn.treasury_net_outlays)]) if (!view.note.includes(need)) problems.push(`${v.where}: the note lacks “${need}”`);
    if (cents(fn.treasury_net_outlays) !== cents(clicked.value)) problems.push(`${v.where}: the purpose was drawn as ${clicked.value} one level up, Treasury's figure is ${fn.treasury_net_outlays}`);
  }
  none(problems, 'the two measures are mixed on one node');
});

test('by agency, in every year: "All other agencies" is what those agencies add up to, and both sides are Treasury\'s net total', () => {
  for (const v of all.filter((x) => x.group === 'agency' && !x.above)) {
    const { view, year } = v, F = year.figures, net = cents(F['outlays.total'].value);
    const listed = new Set(view.R.map((n) => n.id));
    const others = year.agencies.filter((a) => !listed.has(a.id));
    const other = view.R.find((n) => n.id === 'other_agencies');
    assert.equal(cents(printed(view, other).amount), sum(others.map((a) => F[a.id].value)), `${v.where}: All other agencies`);
    assert.equal(sum(view.R.map((n) => printed(view, n).amount)), net, `${v.where}: the amounts printed on the right add up to total spending`);
    assert.equal(sum(view.L.map((n) => n.value)), net, `${v.where}: the left side adds up to total spending`);
    assert.ok(!view.L.some((n) => n.id === 'flow.offsetting'), `${v.where}: collections by purpose do not belong in the agency view`);
    if (printed(view, other).amount < 0) {
      assert.equal(other.value, 0, `${v.where}: an amount below zero is not drawn to scale`);
      assert.ok(view.note.includes(money(printed(view, other).amount)), `${v.where}: note says it is below zero`);
    }
  }
});

test('by purpose, when the diagram is drawn before collections: the centre is still total spending and the note gives both amounts', () => {
  for (const v of all.filter((x) => x.group === 'purpose' && !x.above)) {
    const { view, year } = v, F = year.figures, net = F['outlays.total'].value, side = F[year.flow.center].value;
    assert.equal(cents(view.total), cents(side), v.where);
    if (cents(side) === cents(net)) { assert.equal(view.note, null, v.where); continue; }
    for (const need of [money(side), money(net), money(side - net)]) assert.ok(view.note.includes(need), `${v.where}: the note lacks ${need}: ${view.note}`);
  }
});

// ---- Rule 4: what the pop-ups say --------------------------------------------------------------

const nodesOf = function* () { for (const v of all) for (const node of [...v.view.L, ...v.view.R]) yield { v, node, p: printed(v.view, node), src: textOf(node.src), usa: Boolean(v.above) && isUsa(v.view), omb: Boolean(v.above) && isOmb(v.view) }; };
const links = (parts) => (parts ?? []).filter((x) => typeof x !== 'string');
/** A node OpenGov works out itself: a group, a remainder, or a figure added up from several published rows (Treasury's, or an account in OMB's database). */
const isCalculated = (node) => ['other', 'other_agencies', 'unlinked'].includes(node.id) || ['sum', 'negsum'].includes(node.fig?.calc) || node.calc === 'sum';

test('rule 4: every pop-up gives its amount exactly and names the source, the measure and the period', () => {
  const problems = [];
  let n = 0;
  let omb = 0;
  for (const { v, node, p, src, usa, omb: fromOmb } of nodesOf()) {
    n++;
    const say = (why) => problems.push(`${v.where} / ${node.label}: ${why}: “${src.slice(0, 200)}”`);
    // The amount in the source line is the amount at the top of the pop-up. OMB's own amounts also give the text as published.
    if (!src.startsWith(`Exactly ${exact(p.sheet)} · `) && !(fromOmb && src.startsWith(`Exactly ${exact(p.sheet)} (published in `))) { say(`the pop-up shows ${exact(p.sheet)}, the source line does not`); continue; }
    if (!links(node.src).some((a) => a.attrs.href)) say('no link to the saved data or the published rows');
    if (fromOmb) {
      omb++;
      // OMB's figures: the publication and its edition, the measure, the year, and both the workbook and the saved rows.
      const line = firstLine(node.src), acc = v.accounts;
      if (!/· OMB, (Historical Tables|Public Budget Database), Budget for Fiscal Year \d{4}/.test(line) || !line.includes(`Budget for Fiscal Year ${acc.edition}`)) say('does not name OMB\'s publication and its edition');
      if (!line.includes('net outlays (money paid out')) say('does not name the measure (money paid out)');
      if (!line.includes(`fiscal year ${v.year.fiscal_year}`)) say('does not give the year');
      const hrefs = links(node.src).map((a) => a.attrs.href);
      if (!hrefs.some((x) => /^https:\/\//.test(x)) || !hrefs.some((x) => /^data\/raw\/omb_/.test(x))) say('does not link the published workbook and the saved data');
      if (/USAspending|U\.S\. Treasury/.test(src)) say('names another source on an OMB figure');
    } else if (usa) {
      if (!src.includes('USAspending.gov')) say('does not name USAspending.gov');
      if (!src.includes('committed')) say('does not name the measure (money committed)');
      // The period, and the day the figures are from: the file's, or for a recipient list from another download, the list's own.
      const recorded = [v.detail.downloaded_at, records(v).b?.recipients?.downloaded_at].filter(Boolean).map((t) => `, as recorded by ${day(t.slice(0, 10))}`);
      if (!recorded.some((d) => src.includes(`fiscal year ${v.year.fiscal_year} through ${v.detail.through}${d}`))) say('does not give the period and the day its figures are from');
      // The day in the file may be the last download or the last download that found a change. "Downloaded on" is true of the first only.
      if (/downloaded/i.test(`${src} ${v.view.note ?? ''}`)) say('says when it was downloaded, which the file does not promise');
      if (src.includes('Treasury')) say('names Treasury on a USAspending.gov figure');
    } else {
      if (!src.includes('U.S. Treasury')) say('does not name the Treasury');
      if (!/money paid out|money collected/.test(src)) say('does not name the measure (money paid out or collected)');
      if (!src.includes(`, ${v.year.period} · statement dated ${v.year.record_date}`)) say('does not give the period and the statement');
      if (src.includes('USAspending')) say('names USAspending.gov on a Treasury figure');
    }
  }
  assert.ok(n > 0, 'no pop-up was checked');
  assert.ok(omb > 0 || !index.fiscal_years.some((y) => y.accounts_file), 'no pop-up of OMB\'s accounts was checked');
  none(problems, 'a pop-up does not say where its number comes from');
});

test('rule 4: a number OpenGov calculates is labelled as calculated, with what it is made of, and a published one is not', () => {
  const problems = [];
  const seen = { other: 0, other_agencies: 0, unlinked: 0, sum: 0 };
  for (const { v, node, src: whole, omb } of nodesOf()) {
    // An account's budget authority has a line of its own, which says for itself whether it is calculated.
    const src = omb ? firstLine(node.src) : whole;
    const say = (why) => problems.push(`${v.where} / ${node.label}: ${why}: “${src.slice(0, 220)}”`);
    if (!isCalculated(node)) { if (src.includes('calculated')) say('a published figure is labelled as calculated'); continue; }
    seen[node.id in seen ? node.id : 'sum']++;
    const made = /calculated by OpenGov: (.+?) · /.exec(src)?.[1];
    if (!made) { say('not labelled as calculated by OpenGov'); continue; }
    // What it is made of matches what is behind the node.
    if (node.id === 'other') {
      // A group: the items inside it, plus any that are not listed one by one. Its bars are those same pieces.
      if (sum(node.list.map((x) => x.value)) !== cents(node.value)) say('the pieces listed do not add up to the group');
      if (node.kids && !/^the sum of the (one|[\d,]+) \S+ inside it/.test(made)) say('does not say how many items are inside it');
      if (node.list.some((x) => /^(Smaller programs|Other recipients) \([\d,]+\)$/.test(x.label)) && !/smaller than the \d+ listed|minus the \d+ largest/.test(made)) say('does not say what the unnamed part is');
    } else if (node.id === 'other_agencies') {
      // Counted where it is one branch among the agencies drawn, at the top of the diagram.
      const listed = new Set(v.view.R.map((x) => x.id));
      const rest = v.year.agencies.filter((a) => !listed.has(a.id) && v.year.figures[a.id].value !== 0);
      if (!v.above && made !== `the ${rest.length} agencies not drawn here, added together`) say(`${rest.length} agencies are not drawn`);
    } else if (node.id === 'unlinked') {
      if (!/^\$[\d,.]+ committed, minus \$[\d,.]+ in USAspending\.gov's award records/.test(made)) say('does not give the two amounts it is the difference of');
    } else if (!node.fig) {
      // An account in OMB's database: its rows, each listed in the pop-up and named in the source line.
      if (made !== `${node.list.length} published rows added together`) say(`it is added up from ${node.list.length} published rows`);
      if (sum(node.list.map((x) => x.value)) !== cents(node.value)) say('its rows do not add up to it');
    } else if (!made.startsWith(node.fig.rows.length > 1 ? `${node.fig.rows.length} published rows added together` : 'one published row')) say(`it is added up from ${node.fig.rows.length} published rows`);
  }
  for (const [kind, count] of Object.entries(seen)) assert.ok(count > 0, `no calculated node of kind “${kind}” was reached`);
  none(problems, 'a calculated number is not labelled, or a published one is');
});

test('rule 4: "The request that returns it" is printed only where the request returns the number', () => {
  const problems = [];
  const TYPE = { programs: 'federal_account', buys: 'object_class', recipients: 'recipient' }; // the list each level's items are rows of
  const ABOVE = { programs: 'budget_function', buys: 'federal_account', recipients: 'object_class' }; // the list the level's own amount is a row of
  let requests = 0, lists = 0;
  for (const { v, node, src, usa } of nodesOf()) {
    const r = requestLine(node);
    const say = (why) => problems.push(`${v.where} / ${node.label}: ${why}: ${r ? `${r.label}: ${r.text}` : 'no request'}`);
    // Treasury figures link to their published rows instead, and a remainder has no request at all.
    if (!usa || node.id === 'unlinked') { if (r) say('a request is printed'); continue; }
    if (!r) { say('no request is printed'); continue; }
    if (!r.text.includes(`"fy":"${v.year.fiscal_year}"`)) say('the request is for another year');
    if (!/keeps updating its records/.test(r.after ?? '')) say('does not say that the live answer can differ from the saved figure');
    if (node.id === 'other') {
      // A group is a sum: no request returns it. The request returns the list it is added up from, and says so.
      lists++;
      if (r.label !== 'The request that returns the list it is added up from') say('claims to return a number that has to be added up');
      continue;
    }
    requests++;
    if (r.label !== 'The request that returns it') say('unexpected wording');
    const level = levelOf(v);
    const type = node.isParent ? ABOVE[level] : TYPE[level];
    if (level && !r.text.includes(`"type":"${type}"`)) say(`the number is a row of the ${type} list`);
    if (src.includes('calculated')) say('a calculated number claims a request returns it');
  }
  assert.ok(requests > 0 && lists > 0, `${requests} requests and ${lists} list requests were checked`);
  none(problems, 'a request line does not match its number');
});

test('rule 4: the link to an account\'s page says what that page shows, and the request for the exact figure is on the same card', () => {
  const problems = [];
  let n = 0;
  for (const { v, node, src } of nodesOf()) {
    const account = links(node.src).find((a) => /usaspending\.gov\/federal_account\//.test(a.attrs.href ?? ''));
    if (/this account on USAspending\.gov/.test(src)) problems.push(`${v.where} / ${node.label}: the link is still called “this account”`);
    if (!account) continue;
    n++;
    const number = account.attrs.href.split('/').at(-1);
    if (account.textContent !== `account ${number} on USAspending.gov ↗`) problems.push(`${v.where} / ${node.label}: link text “${account.textContent}”`);
    if (!src.includes(`${account.textContent} shows the account as a whole, for its latest year only. The request below returns this amount.`)) problems.push(`${v.where} / ${node.label}: does not say what the page shows: ${src}`);
    if (requestLine(node)?.label !== 'The request that returns it') problems.push(`${v.where} / ${node.label}: points to a request that is not there`);
    if (isCalculated(node)) problems.push(`${v.where} / ${node.label}: a calculated number links to the account page`);
  }
  assert.ok(n > 0, 'no account link was checked');
  none(problems, 'an account link does not say what its page shows');
});

test('pop-up lists: a list cut short says how many more there are and what they add up to, and lists that are sums add up', () => {
  const problems = [];
  let cut = 0;
  for (const { v, node, p } of nodesOf()) {
    if (!node.list?.length) continue;
    const b = bars(node.list), total = sum(node.list.map((x) => x.value));
    if (node.list.length > 8) {
      cut++;
      if (b.shown.length !== 7 || b.more?.label !== `and ${node.list.length - 7} more, which add up to`) problems.push(`${v.where} / ${node.label}: ${node.list.length} lines, ${b.shown.length} shown, “${b.more?.label}”`);
    } else if (b.more) problems.push(`${v.where} / ${node.label}: a short list is cut`);
    if (sum(b.shown.map((x) => x.value)) + cents(b.more?.value ?? 0) !== total) problems.push(`${v.where} / ${node.label}: the bars and the last line do not add up to the list`);
    // The lines of a Treasury figure, of a group and of "All other agencies" are everything in it, below zero too.
    if ((node.fig || isCalculated(node)) && total !== cents(p.sheet)) problems.push(`${v.where} / ${node.label}: the list adds up to ${total / 100}, the pop-up shows ${p.sheet}`);
    if (node.list.some((x, i) => i && x.value > node.list[i - 1].value)) problems.push(`${v.where} / ${node.label}: the list is not largest first`);
  }
  assert.ok(cut > 0, 'no list long enough to be cut was checked');
  none(problems, 'a pop-up list hides something');
});

// ---- What a later statement says about a finished year ------------------------------------------
// The diagram keeps each year's September figures. Where Treasury has since given a different amount (a part restated in the
// next September statement's prior-year column, or a total "as last revised"), its pop-up gives both amounts and the later
// statement's month, and links the rows the later amount is read from. No other pop-up says "restates".

/** The later amount a pop-up should give, worked out from the saved year file: { value (measured as the pop-up shows it), date, verify_url }, or null. */
function laterFor(year, node) {
  const F = year.figures, f = node.fig;
  if (f?.restated && cents(f.restated.value) !== cents(f.value)) return { shown: f.value, ...f.restated };
  // The pop-up behind "Borrowed" (or "Surplus") is the balance, shown above zero; its total as last revised is balance_latest.
  const total = node.id === 'flow.deficit' || node.id === 'flow.surplus' || node.label === 'Borrowed' || node.label === 'Surplus' ? 'balance' : f?.id === 'receipts.total' || f?.id === 'outlays.total' ? f.id : null;
  const own = F[total], l = F[total === 'balance' ? 'balance_latest' : `${total}_latest`];
  if (!own || !l || l.date <= own.date || cents(l.value) === cents(own.value)) return null;
  const flip = total === 'balance' && own.value < 0 ? -1 : 1;
  return { shown: own.value * flip, value: l.value * flip, date: l.date, verify_url: l.verify_url };
}

/** What is wrong with the later-statement sentence in one pop-up's source line, or null. */
function laterProblem(year, node, src, later) {
  const text = textOf(src);
  if (!later) return /restat/i.test(`${text} ${node.desc ?? ''}`) ? 'says “restates” although no later statement gives a different amount' : null;
  const span = src.find((x) => typeof x !== 'string' && /restates this as/.test(x.textContent));
  if (!span) return `gives no later amount (${month(later.date)}: ${later.value})`;
  const words = span.textContent;
  // Both amounts, told apart: the later one is given in full when it rounds to the same short figure as the one shown.
  const show = money(later.value) === money(later.shown) ? exact : money;
  const diff = (cents(later.value) - cents(later.shown)) / 100;
  const want = [`Treasury's statement of ${month(later.date)} restates this as ${show(later.value)}`, ` for fiscal year ${year.fiscal_year}, ${show(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than the ${month(node.fig.date)} statement shown here.`, `The diagram keeps the ${month(node.fig.date)} figures because they add up with everything beneath them.`];
  const missing = want.filter((w) => !words.includes(w));
  if (missing.length) return `the sentence “${words}” lacks “${missing.join('”, “')}”`;
  // A part OpenGov adds up from several rows is OpenGov's sum in the later statement too, and says so; one published row does not.
  const n = node.fig.rows.length, summed = node.fig.restated && ['sum', 'negsum'].includes(node.fig.calc);
  if (summed && !words.includes(`(calculated by OpenGov: the same ${n > 1 ? `${n} rows of that statement added together` : 'row of that statement'}`)) return `the later amount is a sum of ${n} rows and does not say so: “${words}”`;
  if (!summed && /calculated/.test(words)) return `a later amount read from one row is called calculated: “${words}”`;
  if (!text.startsWith(`Exactly ${exact(later.shown)} · `)) return 'does not give the September amount in full';
  const a = span.children.find((x) => typeof x !== 'string');
  if (a?.attrs.href !== later.verify_url) return `links ${a?.attrs.href}, not the later statement's rows`;
  return null;
}

test('a finished year\'s pop-ups: where a later statement gives a different amount, both amounts and its month are given, and nowhere else says “restates”', () => {
  const problems = [];
  let shown = 0;
  for (const { v, node, src, usa, omb } of nodesOf()) {
    if ((usa || omb) && !node.fig) { if (/restat/i.test(`${src} ${wordsOf(node.desc ?? '')}`)) problems.push(`${v.where} / ${node.label}: a figure that is not Treasury's says “restates”`); continue; }
    const later = laterFor(v.year, node);
    if (later) shown++;
    const why = laterProblem(v.year, node, node.src ?? [], later);
    if (why) problems.push(`${v.where} / ${node.label}: ${why}`);
  }
  // The headline numbers: money collected and the gap have totals as last revised; total debt has none.
  for (const { year, before } of years) for (const k of headline(year, before)) {
    const node = { label: k.sheet.label, fig: k.label === 'Collected' ? year.figures['receipts.total'] : k.label === 'Total debt' ? year.figures['debt.total'] : k.sheet.fig, desc: k.sheet.desc };
    const later = k.label === 'Total debt' ? null : laterFor(year, node);
    if (later) shown++;
    const why = laterProblem(year, node, k.sheet.src, later);
    if (why) problems.push(`${year.fiscal_year} headline ${k.label}: ${why}`);
  }
  // Whether the saved data holds any restatement changes with each download; the made-up cases below hold them either way.
  const any = years.some(({ year }) => Object.values(year.figures).some((f) => f.restated));
  assert.ok(shown > 0 || !any, 'the saved data has restated figures, and no pop-up gave one');
  none(problems, 'a pop-up does not give what a later statement says');
});

test('"vs last year": a percentage only against a year above zero, and a year in progress says what it is compared with', () => {
  const problems = [];
  const seen = new Set();
  let belowZero = 0, huge = 0;
  for (const { v, node } of nodesOf()) {
    const f = node.fig;
    if (!f || node.id === 'flow.deficit' || seen.has(`${v.year.fiscal_year} ${f.id}`)) continue;
    seen.add(`${v.year.fiscal_year} ${f.id}`);
    const say = (why) => problems.push(`${v.where} / ${node.label}: ${f.value} against ${f.prior} prints “${node.ch}”: ${why}`);
    if (f.prior === null) { if (node.ch !== null) say('there is nothing to compare with'); continue; }
    if (typeof node.ch !== 'string') { say('no comparison is printed'); continue; }
    if (!node.ch.endsWith(v.year.complete ? ' vs last year' : ' vs the same period last year')) say('does not say what it is compared with');
    if (cents(f.value) === cents(f.prior)) { if (!node.ch.startsWith('No change')) say('the two are equal'); continue; }
    if (!node.ch.startsWith(f.value > f.prior ? '▲ ' : '▼ ')) say('the arrow points the wrong way');
    const percent = /^. (?:under |over )?([\d.]+)%/.exec(node.ch);
    if (f.prior <= 0 || f.value < 0) { belowZero++; if (percent) say('a percentage against an amount at or below zero'); }
    if (percent && Number(percent[1]) >= 1000) say('a percentage of 1,000% or more');
    if (percent && Number(percent[1]) === 0) say('a change that is not zero rounds to 0%');
    if (!percent) { huge++; if (!/^. \$[\d.,]+[MBT]? vs /.test(node.ch)) say('neither a percentage nor an amount in dollars'); }
  }
  // How many of each the saved data holds changes with every download; test/site-format.test.mjs covers each case with made-up amounts.
  assert.ok(seen.size > 0, `${seen.size} figures, ${belowZero} against a year below zero, ${huge} given in dollars`);
  none(problems, 'a comparison with last year cannot be read');
});

/** How total debt moved between two amounts, as the pop-up and the caption say it: the size, and in full when it rounds to the same short figure as the gap. */
const debtMove = (from, to, gap) => { const by = Math.abs(cents(to) - cents(from)) / 100; return { up: to >= from, by: (money(by) === money(Math.abs(gap)) ? exact : money)(by) }; };

test('the gap, in every year: the headline pop-up and the diagram pop-up are the same, the arrow follows the amount shown, and the debt is given beside it', () => {
  for (const { year, before } of years) {
    const F = year.figures, bal = F.balance, debt = F['debt.total'], fy = year.fiscal_year;
    // Every saved year has a deficit today. A year with a surplus is worded as one; nothing here expects either.
    const deficit = bal.value < 0;
    const [, kpi] = headline(year, before);
    assert.equal(kpi.sheet.label, deficit ? 'Borrowed' : 'Surplus', `${fy}`);
    assert.equal(kpi.text, money(Math.abs(bal.value)));
    assert.equal(cents(kpi.sheet.value), Math.abs(cents(bal.value)), `${fy}: the amount is shown above zero`);
    // One pop-up, whichever "Borrowed" is clicked: the headline number or the branch of the diagram.
    const node = topView(year, null, 'purpose', before).L.find((n) => n.id === 'flow.deficit');
    assert.equal(Boolean(node), deficit, `${fy}: the diagram has a branch for the deficit exactly when there is one`);
    if (node) assert.deepEqual([node.label, node.value, node.ch, node.desc, textOf(node.src)], [kpi.sheet.label, kpi.sheet.value, kpi.sheet.ch, kpi.sheet.desc, textOf(kpi.sheet.src)], `${fy}`);
    // The amount is shown above zero, so the arrow is up when the gap grew. It is compared only with a year on the same side of zero.
    const period = year.complete ? 'last year' : 'the same period last year';
    if (bal.prior === null || bal.prior === undefined || Math.sign(bal.prior) !== Math.sign(bal.value)) assert.equal(kpi.sheet.ch, null, `${fy}`);
    else {
      const now = Math.abs(cents(bal.value)), then = Math.abs(cents(bal.prior)), change = Math.abs(now - then) / then;
      assert.ok(kpi.sheet.ch.endsWith(` vs ${period}`), `${fy}: ${kpi.sheet.ch}`);
      assert.ok(kpi.sheet.ch.startsWith(now === then ? 'No change' : now > then ? '▲ ' : '▼ '), `${fy}: ${kpi.sheet.ch}`);
      // An ordinary change is a percentage of last year's amount.
      if (change >= 0.001 && change < 0.99) assert.equal(kpi.sheet.ch, `${now > then ? '▲' : '▼'} ${pct(change)} vs ${period}`, `${fy}`);
    }
    // It says what the number is, and that total debt moved by a different amount, with the amount.
    assert.match(wordsOf(kpi.sheet.desc), deficit ? /^What the government spent .*minus what it collected\. This is the deficit, and borrowing covers it\./ : /^What the government collected .*minus what it spent\. This is a surplus\./, `${fy}`);
    const start = year.complete ? debt.prior : before?.value;
    assert.ok(start !== null && start !== undefined, `${fy}: no debt figure for the end of the year before`);
    const { up, by } = debtMove(start, debt.value, bal.value);
    const words = year.complete ? `Total debt ${up ? 'rose' : 'fell'} by a different amount, ${by}, in the same year.` : `Total debt is counted to a different date: on ${day(debt.date)} it was ${by} ${up ? 'higher' : 'lower'} than at the end of fiscal year ${fy - 1}.`;
    assert.ok(wordsOf(kpi.sheet.desc).includes(words), `${fy}: “${wordsOf(kpi.sheet.desc)}” lacks “${words}”`);
    assert.match(textOf(kpi.sheet.src), /U\.S\. Treasury, money paid out minus money collected, /, `${fy}`);
    // Treasury prints a deficit as a negative number; the page shows it above zero and says so.
    assert.equal(/printed there as a negative number/.test(textOf(kpi.sheet.src)), deficit, `${fy}`);
  }
});

// Table 6 of the statement shows why total debt moved by a different amount from the deficit. Where the year has it, the
// pop-up behind "Borrowed" names the two largest of its amounts besides the deficit, with the sign of what each did to the
// debt, and links the debt section; otherwise it gives the reasons in general words.
const BRIDGE_STEPS = [['financing.direct_loans', 1], ['financing.guaranteed_loans', 1], ['financing.cash_and_other_assets', 1], ['financing.other_liabilities', -1], ['financing.not_applied', -1], ['financing.intragov', 1]];
const GENERAL = 'Total debt also counts what the government owes its own trust funds, and it moves with the Treasury’s cash balance and federal lending.';
test('the gap, in every year: the pop-up behind "Borrowed" says why total debt moved by a different amount, from Table 6 where the year has it', () => {
  let named = 0;
  for (const { year, before } of years) {
    const F = year.figures, [, kpi] = headline(year, before), desc = kpi.sheet.desc, fy = year.fiscal_year;
    // In a year in progress total debt is for a later day than the statement runs to, so Table 6 cannot say why it moved: the general words.
    const six = year.complete && ['financing.deficit', 'financing.borrowing_from_public', ...BRIDGE_STEPS.map(([id]) => id)].every((id) => F[id]) && F['debt.public'];
    if (!six) { assert.ok(typeof desc === 'string' && desc.endsWith(GENERAL), `${fy}: ${wordsOf(desc)}`); continue; }
    named++;
    // The two largest, by what each did to the debt; each printed with its sign.
    const [a, b] = BRIDGE_STEPS.map(([id, sign]) => ({ id, effect: sign * F[id].value })).sort((x, y) => Math.abs(y.effect) - Math.abs(x.effect));
    const signed = (p) => `(${p.effect < 0 ? '−' : '+'}${money(Math.abs(p.effect))})`;
    const words = wordsOf(desc);
    assert.ok(words.includes(`Table 6 of the same statement shows why: besides the ${F.balance.value < 0 ? 'deficit' : 'surplus'}, the largest amounts were `), `${fy}: ${words}`);
    assert.ok(words.includes(signed(a)) && words.includes(signed(b)) && words.indexOf(signed(a)) < words.indexOf(signed(b)), `${fy}: ${words} lacks ${signed(a)} then ${signed(b)}`);
    assert.ok(words.endsWith('Open the Debt tab.') && !words.includes(GENERAL), `${fy}: ${words}`);
    assert.deepEqual(desc.filter((x) => typeof x !== 'string').map((x) => [x.tag, x.attrs.href]), [['a', `#/debt?fy=${fy}`]], `${fy}`);
  }
  // Whether the saved years have Table 6 changes with the data; test/site-debt.test.mjs makes up a year without it.
  assert.ok(named > 0 || !years.some(({ year }) => year.figures['financing.deficit']), 'the saved data has Table 6 and no pop-up names it');
});

test('the headline numbers: a year in progress says how far each one runs, under the label and in the pop-up', () => {
  for (const { year, before } of years) {
    const debt = year.figures['debt.total'], kpis = headline(year, before);
    assert.deepEqual(kpis.map((k) => k.label), ['Collected', year.figures.balance.value < 0 ? 'Borrowed' : 'Surplus', 'Total debt'], `${year.fiscal_year}`);
    assert.equal(kpis[2].sheet.label, 'Total debt', `${year.fiscal_year}: the pop-up of total debt`);
    if (year.complete) { assert.deepEqual(kpis.map((k) => k.when), [null, null, null], `${year.fiscal_year}`); continue; }
    const through = `through ${month(year.record_date)}`;
    // Under the label the month is shortened ("through Oct 2026"); the pop-ups write it out.
    assert.deepEqual(kpis.map((k) => k.when), [`through ${month(year.record_date, true)}`, `through ${month(year.record_date, true)}`, `on ${day(debt.date, true)}`], `${year.fiscal_year}`);
    assert.ok(wordsOf(kpis[1].sheet.desc).includes(`so far in fiscal year ${year.fiscal_year}, ${through}`), wordsOf(kpis[1].sheet.desc));
    // The debt figure: the day it is for, and that it was the newest when it was downloaded. The page cannot know
    // whether Treasury has published a newer one since, so it must not call this one the newest there is.
    assert.ok(kpis[2].sheet.desc.includes(`This is the figure for ${day(debt.date)}, the newest Treasury had published when OpenGov last downloaded the debt figures.`) && kpis[2].sheet.desc.includes(`counted ${through}`), kpis[2].sheet.desc);
    assert.doesNotMatch(kpis[2].sheet.desc, /newest Treasury has published|the latest figure|\bis the newest\b/);
    for (const k of kpis.slice(0, 2)) if (k.sheet.ch !== null) assert.match(k.sheet.ch, / vs the same period last year$/, `${year.fiscal_year} ${k.label}`);
    assert.match(textOf(kpis[2].sheet.src), new RegExp(`total debt outstanding on ${debt.date}`));
  }
});

test('the gap chart: the caption says what the gap is and gives the move in total debt beside it', () => {
  const rows = index.fiscal_years.filter((y) => y.complete);
  const moves = debtMoves(rows);
  assert.deepEqual(Object.keys(moves).map(Number), rows.slice(1).map((r) => r.fiscal_year));
  // Each finished year after the first says which way total debt moved from the year before, and by how much.
  rows.slice(1).forEach((r, i) => assert.equal(moves[r.fiscal_year], `${r.debt >= rows[i].debt ? 'rose' : 'fell'} by ${money(Math.abs(cents(r.debt) - cents(rows[i].debt)) / 100)}`));
  const widest = rows.reduce((a, b) => (b.balance < a.balance ? b : a));
  for (const { year } of years) {
    const text = gapCaption(rows, year);
    assert.ok(text.startsWith(`The shaded area is the gap between what was spent and what was collected each year: the deficit. The widest gap was ${money(Math.abs(widest.balance))} in ${widest.fiscal_year}.`), text);
    assert.doesNotMatch(text, /borrowed/i);
    // The year on show, or the last finished year while a year is in progress.
    const i = year.complete ? rows.findIndex((r) => r.fiscal_year === year.fiscal_year) : rows.length - 1;
    const start = year.complete ? year.figures['debt.total'].prior : rows[i - 1].debt;
    const { up, by } = debtMove(start, rows[i].debt, rows[i].balance);
    const gap = (money(Math.abs(cents(rows[i].debt) - cents(start)) / 100) === money(Math.abs(rows[i].balance)) ? exact : money)(Math.abs(rows[i].balance));
    assert.ok(text.endsWith(`Total debt does not move by the same amount: in ${rows[i].fiscal_year} the gap was ${gap} and total debt ${up ? 'rose' : 'fell'} by ${by}.`), `${year.fiscal_year}: ${text}`);
  }
});

// ---- The diagrams on a state's page: rules 1 to 3 -----------------------------------------------

// Every view of every state diagram: the awards diagram of each state and territory in each year, and each state budget.
const stateViews = [];
for (const fy of index.state_detail_years) {
  const detail = read(`state-detail/${fy}.json`), states = read(`states/${fy}.json`);
  for (const st of states.states) {
    const d = detail.states[st.code];
    if (!d) continue;
    const top = awardsView(st, d, detail, fy, states); // built once: opening a level does not change the level above it
    for (const v of everyView(() => top)) stateViews.push({ ...v, kind: 'awards', fy, st, d, where: `${fy} ${st.code} awards / ${v.view.crumbs.join(' / ') || 'top'}` });
  }
}
for (const y of index.state_budget_years) {
  const b = read(`state-budgets/${y}.json`);
  for (const [name, tree] of Object.entries(b.states)) {
    // Every row of the Bureau's table for this state, by its line number, to check a heading against the published row.
    const rows = new Map();
    const visit = (n) => { rows.set(`l${n.line}`, n); n.children.forEach(visit); };
    [tree.revenue, tree.spending].forEach(visit);
    const top = budgetView(tree, b);
    for (const v of everyView(() => top)) stateViews.push({ ...v, kind: 'budget', name, tree, rows, where: `${y} ${name} budget / ${v.view.crumbs.join(' / ') || 'top'}` });
  }
}
const noneOf = (problems, what) => assert.equal(problems.length, 0, `${what}: ${problems.length} problems in ${stateViews.length} state views.\n  ${problems.slice(0, 8).join('\n  ')}`);
/** Does "$X" of every $100 agree with the true share, to the precision it is printed with? */
function per100Holds(text, x) {
  const v = x * 100;
  if (text === 'under $0.01') return v > 0 && v < 0.01;
  if (text === 'over $99.9') return v > 99.9 && v < 100;
  const m = /^\$(\d+)(?:\.(\d+))?$/.exec(text);
  if (!m) return false;
  if (Number(m[1]) >= 100) return x === 1;
  return Math.abs(v - Number(text.slice(1))) <= (m[2] ? 10 ** -m[2].length / 2 : 0.5) + 1e-9;
}

test('state pages: the walk covers every place in every year\'s file of state totals, every budget, and every level that opens', () => {
  const awards = stateViews.filter((v) => v.kind === 'awards'), budgets = stateViews.filter((v) => v.kind === 'budget');
  // Every place the year's file of state totals lists has a diagram, whichever places those are.
  for (const fy of index.state_detail_years) assert.deepEqual([...new Set(awards.filter((v) => v.fy === fy).map((v) => v.st.code))].sort(), read(`states/${fy}.json`).states.map((st) => st.code).sort(), `${fy}`);
  assert.ok(awards.some((v) => v.st.code === 'DC'), 'the District of Columbia is walked');
  assert.ok(awards.some((v) => v.path.at(-1) === 'contracts') && awards.some((v) => v.path.at(-1) === 'other'), 'the contractor level and a group were reached');
  // And every state in each of the Census Bureau's tables.
  for (const y of index.state_budget_years) assert.deepEqual(budgets.filter((v) => !v.above && v.where.startsWith(`${y} `)).map((v) => v.name).sort(), Object.keys(read(`state-budgets/${y}.json`).states).sort(), `${y}`);
  assert.ok(budgets.some((v) => v.above), 'a level inside a budget was reached');
  // Both columns of every diagram have a heading, inside a group too.
  for (const v of stateViews) assert.ok(v.view.headL && v.view.headR, `${v.where}: headings “${v.view.headL}” and “${v.view.headR}”`);
});

test('state pages, rule 1: a heading shows the published amount it breaks down, not the sum of what is drawn', () => {
  const problems = [];
  for (const v of stateViews) {
    const { view, above, clicked } = v;
    const centre = cents(view.centerValue);
    // The amount each level breaks down, from the saved data: the state's total, its contracts total, the state's
    // total spending, or a row of the Bureau's table. A group is headed by the amount printed on it one level up.
    const own = !above ? (v.kind === 'awards' ? v.st.amount : v.tree.spending.value)
      : clicked.id === 'contracts' ? v.d.contracts
      : v.kind === 'budget' && v.rows.has(clicked.id) ? v.rows.get(clicked.id).value
      : printed(above, clicked).amount;
    if (centre !== cents(own)) problems.push(`${v.where}: centre ${view.centerValue}, the amount it breaks down is ${own}`);
    if (above && cents(printed(above, clicked).amount) !== cents(own)) problems.push(`${v.where}: the branch said ${printed(above, clicked).amount} before it was opened`);
    // The awards diagram and every opened level have one node on the left: that same amount, on the node and in its pop-up.
    if (v.kind === 'awards' || above) {
      const left = printed(view, view.L[0]);
      if (view.L.length !== 1 || cents(left.amount) !== centre || cents(left.sheet) !== centre) problems.push(`${v.where}: left node prints ${left.amount}, its pop-up ${left.sheet}, the centre ${view.centerValue}`);
    }
  }
  noneOf(problems, 'a heading on a state page is not the published amount');
});

test('state pages, rule 2: when the parts drawn do not add up to the heading, the note says how much is not drawn', () => {
  const problems = [];
  for (const v of stateViews) {
    const { view } = v;
    const gap = cents(view.centerValue) - drawn(view);
    const gaps = view.gaps ?? [];
    if (gap !== sum(gaps.map((g) => g.value))) problems.push(`${v.where}: heading ${view.centerValue}, parts drawn ${drawn(view) / 100}, stated gaps ${JSON.stringify(gaps.map((g) => g.value))}`);
    for (const g of gaps) {
      if (!view.note?.includes(g.text)) problems.push(`${v.where}: a gap of ${g.value} is not in the note`);
      if (cents(g.value) !== 0 && !g.text.includes(money(Math.abs(g.value)))) problems.push(`${v.where}: the note does not give ${money(Math.abs(g.value))}: ${g.text}`);
    }
    // What is drawn balances: both sides are as tall as the diagram.
    if (sum(view.L.map((n) => n.value)) !== cents(view.total)) problems.push(`${v.where}: left side drawn to ${sum(view.L.map((n) => n.value)) / 100}, diagram to ${view.total}`);
    if (drawn(view) !== cents(view.total)) problems.push(`${v.where}: right side drawn to ${drawn(view) / 100}, diagram to ${view.total}`);
  }
  noneOf(problems, 'a difference between heading and picture on a state page is not explained');
});

test('state pages, rule 2, against the saved data: what is left over is drawn when above zero and said in the note when below', () => {
  const problems = [];
  for (const v of stateViews) {
    const { view } = v, note = view.note ?? '';
    const inGroup = (label, value) => view.R.find((n) => n.id === 'other')?.list.some((x) => x.label === label && cents(x.value) === cents(value));
    const check = (label, left) => {
      if (left > 0 && !inGroup(label, left)) problems.push(`${v.where}: ${label} (${left}) is not drawn`);
      if (left < 0) { if (!(note.includes(`${label} are not drawn: together they come to ${money(left)}`) && note.includes(`The parts shown add up to ${money(view.total)}.`))) problems.push(`${v.where}: ${label} come to ${left}, the note says: ${note}`); }
      if (left <= 0 && view.R.some((n) => n.list?.some((x) => x.label === label))) problems.push(`${v.where}: ${label} is drawn although nothing is left over`);
    };
    // The state's total, minus every program saved and its contracts.
    if (v.kind === 'awards' && !v.above) check('Other awards', (cents(v.st.amount) - sum(v.d.programs.map((p) => p.amount)) - cents(v.d.contracts)) / 100);
    // The contracts total, minus every contractor saved.
    if (v.clicked?.id === 'contracts') check('Other contractors', (cents(v.d.contracts) - sum(v.d.contract_recipients.map((r) => r.amount))) / 100);
    if (v.kind === 'budget' && !v.above) {
      // A state that took in more than it spent: the note gives both amounts and the difference, which is the last line on the right.
      const taken = v.tree.revenue.value, spent = v.tree.spending.value, left = (cents(taken) - cents(spent)) / 100;
      const line = view.R.find((n) => n.id === 'unspent');
      if (left > 0) { if (cents(line?.value ?? 0) !== cents(left)) problems.push(`${v.where}: ${left} was not spent, the diagram shows ${line?.value}`); for (const need of [money(taken), money(spent), money(left)]) if (!note.includes(need)) problems.push(`${v.where}: the note lacks ${need}: ${note}`); }
      if (left <= 0 && (line || view.gaps.length)) problems.push(`${v.where}: a state that spent all it took in has a line or a note for money not spent`);
    }
  }
  // How many remainders are below zero, and how many states took in more than they spent, changes with the data. Both cases
  // are also covered with made-up figures in test/site-states.test.mjs, so nothing here depends on the saved data holding them.
  noneOf(problems, 'something in the saved data is neither drawn nor mentioned on a state page');
});

test('state pages, rule 3: every share is true for the thing it names', () => {
  const problems = [];
  const withShares = new Set();
  for (const v of stateViews) {
    const { view, above } = v;
    const centre = cents(view.centerValue), parts = drawn(view);
    for (const n of [...view.L, ...view.R]) {
      const p = printed(view, n);
      if (p.shareText === null) continue;
      withShares.add(v.where);
      const say = (why) => problems.push(`${v.where}: “${n.label}: ${p.text}, ${p.shareText}” ${why}`);
      if (!(n.value > 0) || n.isParent) { say('has a share although it is not a part drawn to scale'); continue; }
      let m;
      if ((m = /^(.+) of every \$100 (spent|taken in)$/.exec(p.shareText))) {
        // A state budget: a share of what the state spent (the amount in the centre) or of what it took in (the Bureau's total revenue).
        if (v.kind !== 'budget' || above) { say('is worded for the top of a state budget'); continue; }
        const of = m[2] === 'spent' ? v.tree.spending.value : v.tree.revenue.value;
        if (!per100Holds(m[1], cents(n.value) / cents(of))) say(`is ${((cents(n.value) / cents(of)) * 100).toFixed(3)} of every $100 ${m[2]} (${money(of)})`);
        // Revenue is a share of what was taken in, spending of what was spent; what covers a gap is a share of the larger side.
        const want = n.id === 'unspent' ? 'taken in' : n.id === 'drawn' ? 'spent' : view.L.includes(n) ? 'taken in' : 'spent';
        if (m[2] !== want) say(`should be a share of what was ${want}`);
      } else if ((m = /^(.+) of the total$/.exec(p.shareText))) {
        // The top of the awards diagram: a share of the state's total, only when the parts drawn add up to it.
        if (v.kind !== 'awards' || above) { say('is worded for the top of the awards diagram'); continue; }
        if (parts !== centre) say(`names the total, but the parts shown add up to ${money(parts / 100)} and the total is ${money(view.centerValue)}`);
        if (!shareHolds(m[1], cents(n.value) / centre)) say(`is ${((cents(n.value) / centre) * 100).toFixed(3)}% of ${money(view.centerValue)}`);
      } else if ((m = /^(.+) of the (\S+) shown$/.exec(p.shareText))) {
        if (m[2] !== money(parts / 100)) say(`names ${m[2]}, the parts shown add up to ${money(parts / 100)}`);
        if (parts === centre) say('is worded as a share of the parts shown although they add up to the heading');
        if (!shareHolds(m[1], cents(n.value) / parts)) say(`is ${((cents(n.value) / parts) * 100).toFixed(3)}% of the parts shown`);
      } else if (above && (m = /^(.+?) of (.+)$/.exec(p.shareText))) {
        const parent = view.L[0];
        const name = parent.short.length > 28 ? `${parent.short.slice(0, 27).trimEnd()}…` : parent.short;
        if (m[2] !== name) say(`names “${m[2]}”, the parent is “${name}”`);
        if (parts !== centre) say(`names the parent, but the parts shown add up to ${money(parts / 100)} and the parent is ${money(view.centerValue)}`);
        if (!shareHolds(m[1], cents(n.value) / centre)) say(`is ${((cents(n.value) / centre) * 100).toFixed(3)}% of ${money(view.centerValue)}`);
      } else say('is not a share this test can read');
    }
  }
  // Every diagram with a part above zero prints a share for it, so none of this passed unread.
  for (const v of stateViews.filter((x) => !x.above && x.view.R.some((n) => n.value > 0))) assert.ok(withShares.has(v.where), `${v.where}: no share is printed`);
  noneOf(problems, 'a share on a state page is not true for what it names');
});

// ---- Small made-up cases, so each fix is covered whatever the downloaded data holds ----

test('an amount under a dollar is printed with its cents, never as $0', () => {
  assert.deepEqual([0.05, 0.69, -0.4, 0.994, 0.996, 0.004, 0, 12.4].map(money), ['$0.05', '$0.69', '−$0.40', '$0.99', '$1', '$0', '$0', '$12']);
});

const fig = (id, label, value) => ({ id, label, value, prior: null, desc: '', rows: [['1', label, String(value)]], date: '2030-10-31', verify_url: 'https://example.test/' });
/** A year in progress whose small purposes and small agencies both net below zero. */
function madeUpYear() {
  const figures = Object.fromEntries([
    fig('receipts.total', 'Money in', 700), fig('receipts.individual_income_taxes', 'Individual income taxes', 700),
    fig('balance', 'Surplus or deficit', -300), fig('flow.deficit', 'Deficit', 300),
    fig('outlays.total', 'Money out', 1000), fig('flow.gross', 'Spending before those collections', 1100), fig('flow.offsetting', 'Offsetting collections', 100),
    fig('function.social_security', 'Social Security', 1100),
    ...[600, 300, 60, 50, 40, 30, 20, 10, 5, -115].map((value, i) => fig(`agency.a${i}`, `Agency ${i}`, value)),
    fig('agency.a0.x', 'Bureau X', 500), fig('agency.a0.y', 'Bureau Y', 90), // 10 short of Agency 0's 600
  ].map((f) => [f.id, f]));
  return {
    fiscal_year: 2030, complete: false, record_date: '2030-10-31', period: 'October 2030 only', figures, children: { 'agency.a0': ['agency.a0.x', 'agency.a0.y'] }, functions: ['function.social_security'],
    agencies: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => ({ id: `agency.a${i}`, children: [] })),
    flow: { center: 'flow.gross', sources: [{ id: 'receipts.individual_income_taxes' }, { id: 'flow.offsetting' }, { id: 'flow.deficit' }], uses: [{ id: 'function.social_security' }] },
  };
}

test('made-up year, by agency: agencies that net below zero are not turned into a positive remainder', () => {
  const view = topView(madeUpYear(), null, 'agency');
  assert.equal(view.centerValue, 1000);
  assert.deepEqual(view.L.map((n) => n.id), ['receipts.individual_income_taxes', 'flow.deficit']);
  const other = view.R.at(-1);
  assert.equal(printed(view, other).text, '−$110'); // 5 − 115, not 1100 − 1110
  assert.equal(printed(view, other).shareText, null);
  assert.equal(printed(view, view.R[0]).shareText, '$60 of every $100'); // 600 of 1000, not of 1100
  assert.match(view.note, /−\$110 so far.*\$1,110, \$110 more than the \$1,000 total/);
  const inside = resolve({ top: () => view, path: ['other_agencies'] });
  assert.equal(inside.centerValue, -110);
  assert.equal(inside.note, 'The parts shown add up to $5. $115 of collections and transfers between accounts is subtracted to reach −$110.');
  assert.equal(printed(inside, inside.R[0]).shareText, '100% of the $5 shown');
});

test('made-up year: parts that do not add up to their published total are said to fall short, with the amount', () => {
  const view = resolve({ top: () => topView(madeUpYear(), null, 'agency'), path: ['agency.a0'] });
  assert.equal(view.centerValue, 600);
  assert.equal(view.note, 'The lines listed here add up to $10 less than the $600 total.');
  assert.deepEqual(view.gaps.map((g) => g.value), [10]);
  assert.deepEqual(view.R.map((n) => printed(view, n).shareText), ['85% of the $590 shown', '15% of the $590 shown']);
});

test('made-up year, by purpose: the centre is total spending, and the note says the sides are drawn to a larger amount', () => {
  const view = topView(madeUpYear(), null, 'purpose');
  assert.equal(view.centerValue, 1000);
  assert.equal(view.total, 1100);
  assert.match(view.note, /^Each side adds up to \$1,100, not the \$1,000 total\. The other \$100 is collections/);
  assert.equal(printed(view, view.L.find((n) => n.id === 'flow.deficit')).shareText, '$30 of every $100');
});

/** One program of 1,000 with the given kinds of spending, under a purpose Treasury puts at 900. */
function madeUpDetail(buys) {
  return {
    fiscal_year: 2030, through: '2030-09-30', url: 'https://example.test/spending/', raw_path: 'data/raw/x.json', request: { filters: { fy: '2030', quarter: '4' } },
    functions: { 'function.social_security': { code: '650', name: 'Social Security', amount: 1000, treasury_net_outlays: 900, other_programs: { count: 0, amount: 0 }, negative_programs: { count: 0, amount: 0 },
      programs: [{ id: '1', account_number: '028-0001', name: 'Benefits', amount: 1000, buys }] } },
  };
}
const openAt = (buys, ...path) => {
  const year = madeUpYear();
  year.figures['function.social_security'].value = 900;
  return resolve({ top: () => topView(year, madeUpDetail(buys), 'purpose'), path: ['function.social_security', ...path] });
};

test('made-up program: the purpose opens on USAspending\'s amount, with a pop-up that gives the same amount', () => {
  const view = openAt([{ id: '40', name: 'Grants and fixed charges', amount: 1000, recipients: null }]);
  assert.equal(view.centerValue, 1000);
  assert.deepEqual([printed(view, view.L[0]).text, printed(view, view.L[0]).sheet, view.L[0].fig], ['$1,000', 1000, null]);
  assert.match(view.R[0].desc, /committed to it under Social Security during the year/);
});

test('made-up program: a year in progress is not shown as a full year, and the note says which months each figure covers', () => {
  const buys = [{ id: '40', name: 'Grants and fixed charges', amount: 1000, recipients: null }];
  const open = (more) => {
    const year = madeUpYear();
    year.figures['function.social_security'].value = 900;
    return resolve({ top: () => topView(year, { ...madeUpDetail(buys), ...more }, 'purpose'), path: ['function.social_security'] });
  };
  // A full year, as every saved year is today: "during the year", and nothing about months.
  const full = open({ quarter: 4, months: 12, complete: true, period: 'October 2029 to September 2030', treasury: { through: '2030-09-30', months: 12, complete: true, period: 'October 2029 to September 2030' }, same_period: true });
  assert.equal(full.note, 'These are USAspending.gov\'s figures: $1,000 committed under Social Security. That counts money promised during the year, including money moved between government accounts, so it is not the same as the $900 Treasury counts as paid out.');
  assert.equal(full.note, openAt(buys).note);
  // The first quarter of a year, set beside a Treasury statement that runs through January.
  const partial = open({ through: '2030-12-31', quarter: 1, months: 3, complete: false, period: 'October 2030 to December 2030', treasury: { through: '2031-01-31', months: 4, complete: false, period: 'October 2030 to January 2031' }, same_period: false });
  assert.equal(partial.note, 'These are USAspending.gov\'s figures: $1,000 committed under Social Security from October 2030 to December 2030. That counts money promised in those months, including money moved between government accounts, so it is not the same as the $900 Treasury counts as paid out. The two figures also cover different months: USAspending.gov\'s is for October 2030 to December 2030, Treasury\'s for October 2030 to January 2031.');
  assert.match(partial.L[0].desc, /^What the government committed under Social Security from October 2030 to December 2030, as USAspending\.gov counts it.* The two figures also cover different months: USAspending\.gov's is for October 2030 to December 2030, Treasury's for October 2030 to January 2031\.$/);
  assert.match(partial.R[0].desc, /committed to it under Social Security from October 2030 to December 2030\. /);
  assert.doesNotMatch(partial.note + partial.L[0].desc + partial.R[0].desc, /during the year/);
  // The same months on both sides: the months are named, and nothing is said about a difference.
  const same = open({ through: '2030-12-31', quarter: 1, months: 3, complete: false, period: 'October 2030 to December 2030', treasury: { through: '2030-12-31', months: 3, complete: false, period: 'October 2030 to December 2030' }, same_period: true });
  assert.match(same.note, /committed under Social Security from October 2030 to December 2030\. That counts money promised in those months/);
  assert.doesNotMatch(same.note, /different months/);
});

test('made-up recipients: the source line gives the day the figures are from, and a list from another download gives its own day', () => {
  const list = (more = {}) => [{ id: '40', name: 'Grants and fixed charges', amount: 1000, recipients: { count: 2, total: 900, largest: [{ name: 'A', amount: 500 }, { name: 'B', amount: 400 }], ...more } }];
  const open = (buys, ...path) => {
    const year = madeUpYear();
    year.figures['function.social_security'].value = 900;
    return resolve({ top: () => topView(year, { ...madeUpDetail(buys), downloaded_at: '2030-11-28T21:23:40.662Z' }, 'purpose'), path: ['function.social_security', ...path] });
  };
  // Programs and kinds of spending: the day in the year's file. The words are "as recorded by": the file's day may be
  // the last download or the last download that found the figures changed, and the sentence is true of both.
  assert.equal(textOf(open(list()).R[0].src), 'Exactly $1,000.00 · USAspending.gov, money committed (obligations), fiscal year 2030 through 2030-09-30, as recorded by November 28, 2030 · see the saved data ↗ · account 028-0001 on USAspending.gov ↗ shows the account as a whole, for its latest year only. The request below returns this amount.');
  // A list from the same download as the rest of its file carries no day of its own.
  const together = open(list(), 'p1', 'c40');
  assert.match(textOf(together.R[0].src), /linked to a recipient, fiscal year 2030 through 2030-09-30, as recorded by November 28, 2030 · /);
  assert.match(together.note, /^USAspending\.gov ties /);
  // A list obtained on a later run: its own day on every recipient, and the note gives both days.
  const later = open(list({ downloaded_at: '2030-12-09T22:17:03.000Z' }), 'p1', 'c40');
  assert.match(textOf(later.R[0].src), /linked to a recipient, fiscal year 2030 through 2030-09-30, as recorded by December 9, 2030 · /);
  assert.match(later.note, /^This list is as recorded by December 9, 2030, the amount it sits under as recorded by November 28, 2030\. USAspending\.gov ties /);
  // What is not linked is the amount (from the file) minus the list's total, so it gives both.
  assert.match(textOf(later.R.at(-1).src), /^Exactly \$100\.00 · calculated by OpenGov: \$1,000\.00 committed, minus \$900\.00 in USAspending\.gov's award records, fiscal year 2030 through 2030-09-30, as recorded by November 28, 2030 \(the award records as recorded by December 9, 2030\) · /);
  // Nothing says "downloaded on": that would be untrue of a day that is the last change, not the last download.
  for (const view of [open(list()), together, later]) assert.doesNotMatch([view.note, ...[...view.L, ...view.R].flatMap((n) => [textOf(n.src), n.desc])].join(' '), /downloaded/i);
  // The file gives a time. A plain day reads the same.
  const plain = resolve({ top: () => topView(madeUpYear(), { ...madeUpDetail(list()), downloaded_at: '2030-11-28' }, 'purpose'), path: ['function.social_security'] });
  assert.match(textOf(plain.R[0].src), /through 2030-09-30, as recorded by November 28, 2030 · /);
  // A list USAspending.gov did not return: the card says so, and that it is asked for again.
  const missing = open([{ id: '40', name: 'Grants and fixed charges', amount: 1000, recipients: null, recipients_unavailable: true }], 'p1');
  assert.equal(missing.R[0].kids, undefined);
  assert.match(missing.R[0].desc, /USAspending\.gov did not return the list of recipients for this one\. OpenGov asks for it again on later updates\.$/);
});

test('made-up program: a kind of spending below zero is counted, named in the note, and not in the percentages', () => {
  const view = openAt([{ id: '30', name: 'Acquisition of assets', amount: 1600, recipients: null }, { id: '20', name: 'Contractual services and supplies', amount: -600, recipients: null }], 'p1');
  assert.equal(view.centerValue, 1000);
  assert.equal(printed(view, view.L[0]).text, '$1,000');
  assert.equal(view.note, 'One category with an amount below zero (−$600) is not drawn. The parts shown add up to $1,600.');
  // In view, whatever is closed: the amount not drawn.
  assert.deepEqual(view.tags.map((t) => [t.rule, t.words]), [['gap', '−$600 not drawn']]);
  assert.equal(printed(view, view.R[0]).shareText, '100% of the $1,600 shown');
});

test('made-up recipients: money not linked to a recipient is its own line, and nothing is "100%" unless it is all of it', () => {
  const view = openAt([{ id: '40', name: 'Grants and fixed charges', amount: 1000, recipients: { count: 1, total: 996.8, largest: [{ name: 'MULTIPLE RECIPIENTS', amount: 996.8 }] } }], 'p1', 'c40');
  assert.equal(view.centerValue, 1000);
  assert.deepEqual(view.R.map((n) => [n.label, n.value, printed(view, n).shareText]), [['Many recipients, not named', 996.8, '99.7% of Grants, benefits, and inter…'], ['Not linked to a recipient', 3.2, '0.3% of Grants, benefits, and inter…']]);
  assert.equal(view.note, 'USAspending.gov ties $997 of this $1,000 to recipients. The other $3 is not linked to a recipient in its data.');
  assert.equal(view.headL, 'USAspending.gov · committed');
  assert.match(textOf(view.R[1].src), /calculated by OpenGov: \$1,000\.00 committed, minus \$996\.80/);
});

test('made-up recipients: more than the amount they sit under is said to be more, and the heading stays the amount', () => {
  const view = openAt([{ id: '40', name: 'Grants and fixed charges', amount: 1000, recipients: { count: 2, total: 4200, largest: [{ name: 'ONE TRANSIT AGENCY', amount: 4000 }, { name: 'ANOTHER', amount: 200 }] } }], 'p1', 'c40');
  assert.equal(view.centerValue, 1000);
  assert.equal(printed(view, view.L[0]).text, '$1,000');
  assert.match(view.note, /award records add up to \$4,200 here\. That is \$3,200 more than the \$1,000 the account reported/);
  assert.doesNotMatch(view.note, /The rest is not linked/);
  assert.equal(printed(view, view.R[0]).shareText, '95% of the $4,200 shown');
  assert.match(view.R[0].desc, /more than the whole \$1,000/);
});

test('made-up recipients: unnamed recipients that net below zero, negative recipients, and "Blank Recipient"', () => {
  const recipients = { count: 20, total: 500, largest: [{ name: 'A', amount: 400 }, { name: 'Blank Recipient', amount: 200 }, { name: 'B', amount: -40 }] };
  const view = openAt([{ id: '40', name: 'Grants and fixed charges', amount: 1000, recipients }], 'p1', 'c40');
  assert.equal(view.centerValue, 1000);
  assert.deepEqual(view.R.map((n) => [n.label, n.value]), [['A', 400], ['No recipient named', 200], ['Not linked to a recipient', 500]]);
  assert.match(view.note, /ties \$300 of this \$1,000 to recipients\. Another \$200 is in its award records with no recipient named\. The other \$500 is not linked/);
  assert.match(view.note, /One recipient with an amount below zero \(−\$40\) is not drawn\. Another 17 recipients are not drawn: together they come to −\$60\. The parts shown add up to \$1,100\.$/);
  assert.deepEqual(view.gaps.map((g) => g.value), [-40, -60]);
});

test('made-up recipients: the list is not offered when little is tied to named recipients, and a negative total is not called $0', () => {
  const blank = openAt([{ id: '40', name: 'Grants and fixed charges', amount: 1000, recipients: { count: 2, total: 950, largest: [{ name: 'Blank Recipient', amount: 900 }, { name: 'A', amount: 50 }] } }], 'p1');
  assert.equal(blank.R[0].kids, undefined);
  assert.match(blank.R[0].desc, /ties only \$50 of this to recipients, and has another \$900 with no recipient named, so they are not shown\.$/);
  const negative = openAt([{ id: '40', name: 'Grants and fixed charges', amount: 1000, recipients: { count: 3, total: -250, largest: [{ name: 'A', amount: 10 }, { name: 'B', amount: -260 }] } }], 'p1');
  assert.equal(negative.R[0].kids, undefined);
  assert.match(negative.R[0].desc, /come to less than zero \(−\$250\)/);
  assert.doesNotMatch(negative.R[0].desc, /only \$0/);
});

// ---- Made-up cases for the pop-ups ----

test('made-up year: "Borrowed" is compared only with a year that also had a deficit, and total debt is given beside it', () => {
  const year = madeUpYear(); // in progress: 1,000 spent, 700 collected, no debt figure yet
  year.figures.balance.prior = -200;
  assert.equal(gapSheet(year).ch, '▲ 50.0% vs the same period last year'); // a deficit of 300 after one of 200: up, not down
  year.figures.balance.prior = 50; // a surplus the year before: no percentage compares the two
  assert.equal(gapSheet(year).ch, null);
  assert.equal(gapSheet(year).desc, 'What the government spent so far in fiscal year 2030, through October 2030, minus what it collected. This is the deficit, and borrowing covers it.');

  // A year in progress: the debt is the newest daily figure, so it is compared with the end of the year before.
  year.figures['debt.total'] = { ...fig('debt.total', 'National debt', 5000), desc: 'Everything owed.', date: '2030-11-20' };
  const before = { value: 4400, date: '2030-09-30' };
  assert.match(gapSheet(year, before).desc, /borrowing covers it\. Total debt is counted to a different date: on November 20, 2030 it was \$600 higher than at the end of fiscal year 2029\. Total debt also counts what the government owes its own trust funds/);
  const kpis = headline(year, before);
  assert.deepEqual(kpis.map((k) => [k.label, k.when, k.text]), [['Collected', 'through Oct 2030', '$700'], ['Borrowed', 'through Oct 2030', '$300'], ['Total debt', 'on Nov 20, 2030', '$5,000']]);
  assert.equal(kpis[2].sheet.ch, '▲ 13.6% vs the end of fiscal year 2029');
  // The day the figure is for, and that it was the newest when it was downloaded: true however long ago that was.
  assert.equal(kpis[2].sheet.desc, 'Everything owed. This is the figure for November 20, 2030, the newest Treasury had published when OpenGov last downloaded the debt figures. Money collected and spent is counted through October 2030.');
  assert.equal(textOf(kpis[2].sheet.src), 'Exactly $5,000.00 · U.S. Treasury, total debt outstanding on 2030-11-20 · see the published row ↗');
  // The pop-up is headed as the number is, "Total debt", whatever Treasury's file calls the figure.
  assert.equal(kpis[2].sheet.label, 'Total debt');

  // A finished year carries last year's debt itself.
  Object.assign(year, { complete: true, period: 'October 2029 to September 2030', record_date: '2030-09-30' });
  year.figures['debt.total'].prior = 4400;
  assert.match(gapSheet(year).desc, /^What the government spent in fiscal year 2030, minus what it collected\. This is the deficit, and borrowing covers it\. Total debt rose by a different amount, \$600, in the same year\./);
  assert.deepEqual(headline(year).map((k) => [k.label, k.when]), [['Collected', null], ['Borrowed', null], ['Total debt', null]]);
  year.figures['debt.total'].prior = 4699.6; // a rise of $300.40 beside a deficit of $300: given in full, so the two can be told apart
  assert.match(gapSheet(year).desc, /Total debt rose by a different amount, \$300\.40, in the same year\./);
  year.figures['debt.total'].prior = 5200;
  assert.match(gapSheet(year).desc, /Total debt fell by a different amount, \$200, in the same year\./);
  assert.equal(gapCaption([{ fiscal_year: 2029, balance: -250, debt: 4400 }, { fiscal_year: 2030, balance: -300, debt: 5000 }], { ...year, complete: false }),
    'The shaded area is the gap between what was spent and what was collected each year: the deficit. The widest gap was $300 in 2030. Total debt does not move by the same amount: in 2030 the gap was $300 and total debt rose by $600.');
});

test('made-up year: Treasury pop-ups name the measure, the period and the statement, and say which numbers are calculated', () => {
  const year = madeUpYear();
  Object.assign(year.figures['flow.deficit'], { calc: 'abs', rows: [['778', 'Total Surplus (+) or Deficit (-)', '-300']] });
  Object.assign(year.figures['receipts.individual_income_taxes'], { calc: 'sum', rows: [['1', 'Withheld', '500'], ['2', 'Other', '250'], ['3', 'Refunds', '-50']] });
  Object.assign(year.figures['flow.offsetting'], { calc: 'negsum' });
  year.figures['agency.a0.z'] = fig('agency.a0.z', 'Bureau Z', -40);
  year.children['agency.a0'].push('agency.a0.z');
  const tail = 'October 2030 only · statement dated 2030-10-31 · ';
  const byPurpose = topView(year, null, 'purpose');
  assert.deepEqual(byPurpose.L.map((n) => textOf(n.src)), [
    `Exactly $700.00 · calculated by OpenGov: 3 published rows added together · U.S. Treasury, money collected, ${tail}see the 3 published rows ↗`,
    `Exactly $100.00 · calculated by OpenGov: one published row, with the sign changed · U.S. Treasury, money paid out, ${tail}see the published row ↗`,
    `Exactly $300.00 · U.S. Treasury, money paid out minus money collected, ${tail}see the published row ↗ (printed there as a negative number)`,
  ]);
  assert.equal(textOf(byPurpose.R[0].src), `Exactly $1,100.00 · U.S. Treasury, money paid out, ${tail}see the published row ↗`);
  const byAgency = topView(year, null, 'agency');
  const other = byAgency.R.at(-1);
  assert.equal(textOf(other.src), `Exactly −$110.00 · calculated by OpenGov: the 2 agencies not drawn here, added together · U.S. Treasury, money paid out, ${tail}see the saved data ↗`);
  // Lists hold every line with an amount, below zero too, largest first.
  assert.deepEqual(other.list.map((x) => [x.label, x.value]), [['Agency 8', 5], ['Agency 9', -115]]);
  assert.deepEqual(byAgency.R[0].list.map((x) => [x.label, x.value]), [['Bureau X', 500], ['Bureau Y', 90], ['Bureau Z', -40]]);
  assert.equal(requestLine(byAgency.R[0]), null);
});

test('made-up recipients: a group is labelled as calculated, lists its pieces, and its request is for the list, not the number', () => {
  const largest = [500, 90, 80, 70, 60, 50, 40, 30, 20, 10, 5, 4].map((amount, i) => ({ name: `R${i}`, amount })); // 959 of the 1,000
  const view = openAt([{ id: '40', name: 'Grants and fixed charges', amount: 1000, recipients: { count: 40, total: 1000, largest } }], 'p1', 'c40');
  const group = view.R.at(-1);
  assert.deepEqual([group.label, group.value], ['31 smaller recipients', 60]);
  assert.equal(textOf(group.src), 'Exactly $60.00 · calculated by OpenGov: the sum of the 3 recipients inside it, plus the other 28 recipients (USAspending.gov’s total for all 40, minus the 12 largest) · USAspending.gov, money committed (obligations) linked to a recipient, fiscal year 2030 through 2030-09-30 · see the saved data ↗');
  assert.deepEqual(group.list.map((x) => [x.label, x.value]), [['Other recipients (28)', 41], ['R9', 10], ['R10', 5], ['R11', 4]]);
  assert.equal(requestLine(group).label, 'The request that returns the list it is added up from');
  assert.match(requestLine(group).text, /"type":"recipient"/);
  // A named recipient is a row of that list, so the same request returns it. The account link says what its page shows.
  const first = view.R[0];
  assert.equal(requestLine(first).label, 'The request that returns it');
  assert.equal(requestLine(first).text, requestLine(group).text);
  assert.equal(textOf(first.src), 'Exactly $500.00 · USAspending.gov, money committed (obligations) linked to a recipient, fiscal year 2030 through 2030-09-30 · see the saved data ↗ · account 028-0001 on USAspending.gov ↗ shows the account as a whole, for its latest year only. The request below returns this amount.');
  // Inside the group, the unnamed 28 are a group of their own: a remainder, with no items to open.
  const inside = resolve({ top: () => topView(madeUpYear(), madeUpDetail([{ id: '40', name: 'Grants and fixed charges', amount: 1000, recipients: { count: 40, total: 1000, largest } }]), 'purpose'), path: ['function.social_security', 'p1', 'c40', 'other'] });
  assert.equal(textOf(inside.R.at(-1).src), 'Exactly $41.00 · calculated by OpenGov: the other 28 recipients (USAspending.gov’s total for all 40, minus the 12 largest) · USAspending.gov, money committed (obligations) linked to a recipient, fiscal year 2030 through 2030-09-30 · see the saved data ↗');
});

test('made-up finished year: a restated part gives both amounts, the later month and its rows; a total as last revised does too; nothing else says “restates”', () => {
  const year = madeUpYear();
  Object.assign(year, { complete: true, period: 'October 2029 to September 2030', record_date: '2030-09-30' });
  for (const f of Object.values(year.figures)) f.date = '2030-09-30';
  const later = (value, rows = 1) => ({ value, date: '2031-09-30', field: 'prior_fytd_net_outly_amt', verify_url: `https://example.test/later/${value}`, raw_path: 'data/raw/x/2031-09-30.json', rows });
  const F = year.figures;
  F['debt.total'] = { ...fig('debt.total', 'National debt', 5000), prior: 4400, date: '2030-09-30' };
  // A part restated by a clearly different amount: both short amounts. One restated by cents: both in full, and the difference too.
  F['function.social_security'].restated = later(1250);
  F['agency.a0'].restated = later(600.37);
  // A part added up from three rows: the later amount is OpenGov's sum of the same rows in the later statement.
  Object.assign(F['receipts.individual_income_taxes'], { calc: 'sum', rows: [['1', 'Withheld', '500'], ['2', 'Other', '250'], ['3', 'Refunds', '-50']], restated: later(690) });
  // A restatement that equals the September figure says nothing.
  F['agency.a1'].restated = later(300);
  const byPurpose = topView(year, null, 'purpose'), byAgency = topView(year, null, 'agency');
  const srcOf = (view, id) => textOf(view.L.concat(view.R).find((n) => n.id === id).src);
  const sentence = 'The diagram keeps the September 2030 figures because they add up with everything beneath them. ';
  assert.ok(srcOf(byPurpose, 'function.social_security').endsWith(`see the published row ↗Treasury's statement of September 2031 restates this as $1,250 for fiscal year 2030, $150 more than the September 2030 statement shown here. ${sentence}See the row in that statement ↗`), srcOf(byPurpose, 'function.social_security'));
  assert.match(srcOf(byAgency, 'agency.a0'), /restates this as \$600\.37 for fiscal year 2030, \$0\.37 more than the September 2030 statement/);
  assert.match(srcOf(byPurpose, 'receipts.individual_income_taxes'), /restates this as \$690 \(calculated by OpenGov: the same 3 rows of that statement added together\) for fiscal year 2030, \$10 less than the September 2030 statement shown here\. .*See the 3 rows in that statement ↗$/);
  assert.doesNotMatch(srcOf(byAgency, 'agency.a1'), /restat/);
  // The link is the later statement's rows.
  const span = byPurpose.R.find((n) => n.id === 'function.social_security').src.at(-1);
  assert.equal(span.children.at(-1).attrs.href, 'https://example.test/later/1250');
  // Inside the agency, its bureaus have no restatement of their own; the agency on the left keeps its own pop-up.
  const inside = resolve({ top: () => byAgency, path: ['agency.a0'] });
  assert.match(textOf(inside.L[0].src), /restates this as \$600\.37/);
  for (const n of inside.R) assert.doesNotMatch(textOf(n.src), /restat/, n.label);

  // Totals as last revised: money collected, and the gap, which the pop-up shows above zero.
  const total = (id, value, date = '2031-09-30', calc = 'row') => ({ ...fig(id, `${id} as last revised`, value), date, calc, verify_url: `https://example.test/latest/${id}` });
  F['receipts.total_latest'] = total('receipts.total_latest', 700);
  F['balance_latest'] = total('balance_latest', -310, '2031-09-30', 'neg');
  let [collected, borrowed, debt] = headline(year, null);
  assert.doesNotMatch(textOf(collected.sheet.src), /restat/, 'a total as last revised that equals the September figure says nothing');
  assert.match(textOf(borrowed.sheet.src), /Treasury's statement of September 2031 restates this as \$310 for fiscal year 2030, \$10 more than the September 2030 statement shown here\./);
  assert.equal(textOf(borrowed.sheet.src), textOf(topView(year, null, 'purpose').L.find((n) => n.id === 'flow.deficit').src), 'the headline and the diagram give the gap the same pop-up');
  assert.doesNotMatch(textOf(debt.sheet.src), /restat/);
  F['receipts.total_latest'] = total('receipts.total_latest', 699, '2030-10-31');
  [collected] = headline(year, null);
  assert.match(textOf(collected.sheet.src), /Treasury's statement of October 2030 restates this as \$699 for fiscal year 2030, \$1 less than the September 2030 statement shown here\./);
  // A figure dated no later than the September statement is not a later statement.
  F['receipts.total_latest'] = total('receipts.total_latest', 699, '2030-09-30');
  assert.doesNotMatch(textOf(headline(year, null)[0].sheet.src), /restat/);
});

test('made-up year in progress: no pop-up says “restates”', () => {
  const year = madeUpYear();
  year.figures['debt.total'] = fig('debt.total', 'National debt', 5000);
  for (const view of [topView(year, null, 'purpose'), topView(year, null, 'agency')]) for (const n of [...view.L, ...view.R]) assert.doesNotMatch(textOf(n.src), /restat/, n.label);
  for (const k of headline(year, null)) assert.doesNotMatch(textOf(k.sheet.src), /restat/, k.label);
});

test('a request to USAspending.gov carries a caution that the live answer can differ from the saved figure', () => {
  assert.equal(requestLine({}), null);
  assert.deepEqual(requestLine({ req: 'POST https://api.usaspending.gov/api/v2/spending/ {"type":"recipient"}' }), { label: 'The request that returns it', text: 'POST https://api.usaspending.gov/api/v2/spending/ {"type":"recipient"}', after: 'USAspending.gov keeps updating its records, so the answer can differ from the figure saved here.' });
  assert.equal(requestLine({ req: 'POST https://example.test/ {}', reqNote: 'The request that returns the list it is added up from' }).after, null);
});
