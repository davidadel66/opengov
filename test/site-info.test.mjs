// The ⓘ and the tag (web/info.js), and the tags the views of Overview and of the Debt, Interest, Trust funds, Outlook and States tabs give beside their notes. A tag's visible words are
// what must be read with every note closed: each keeps its rule in RULES, has a note behind it, and names the same
// dollar amounts as that note. A caveat (a sentence that changes what a number means) is never only behind an ⓘ: it is a
// tag. This runs the site's views over every year, grouping, measure and level of the main diagram, every way of showing
// amounts, and both ranges of the chart of the gap. That index.html draws them is checked in test/site-page.test.mjs.
// Nothing here expects a particular amount, date or count from the saved data; the rules are checked on made-up words too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { RULES, checkTag, infoPair, infoFor, tagButton, noteIds, bodyText } from '../web/info.js';
import { topView, resolve, headline, gapDebt } from '../web/views.js';
import { programOf } from '../web/accounts-views.js';
import { modeTag, modeNote, kpisIn, modesOn, dollarsOnly, dollarsOnlyTag, showNote } from '../web/perspective.js';
import { historyModel, hasHistory } from '../web/history-views.js';
import { NOT_CONVERTED, lastFinished, outlookView, tagsIn as outlookTags } from '../web/outlook-views.js';
import { trustView, tagsIn as trustTags, MONEY_IN } from '../web/trust-views.js';
import { debtView, tagsIn, debtChartModel } from '../web/debt-views.js';
import { interestView, interestChartModel } from '../web/interest-views.js';
import { landTags, landStat, lateTag, awardsView, budgetView, budgetTag } from '../web/state-views.js';
import { money, exact, fileOf } from '../web/lib.js';

// A stand-in element: what h() and web/info.js use (attributes, children, listeners, `hidden`, focus).
class El {
  constructor(tag) { this.tag = tag; this.attrs = {}; this.children = []; this.listeners = {}; this.hidden = false; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  addEventListener(type, f) { (this.listeners[type] ??= []).push(f); }
  append(...kids) { this.children.push(...kids); }
  focus() { document.activeElement = this; }
  fire(type, event = {}) { for (const f of this.listeners[type] ?? []) f({ preventDefault() {}, stopPropagation() {}, ...event }); }
  get textContent() { return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); }
  find(want) { return this.children.flatMap((c) => (typeof c === 'string' ? [] : [...(want(c) ? [c] : []), ...c.find(want)])); }
}
globalThis.Node = El;
globalThis.document = { createElement: (tag) => new El(tag), createTextNode: (s) => String(s), documentElement: {}, activeElement: null };
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '#ff5d6c' });

const at = (path) => new URL(`../data/export/${path}`, import.meta.url);
const read = (path) => JSON.parse(readFileSync(at(path), 'utf8'));
const index = read('index.json');
const saved = (key) => (fileOf(index, key) && existsSync(at(fileOf(index, key))) ? read(fileOf(index, key)) : null);
const P = saved('perspective'), H = saved('history'), PR = saved('projections');
const debtBefore = (fy) => { const last = index.fiscal_years.find((y) => y.fiscal_year === fy - 1); return last ? { value: last.debt, date: last.debt_date } : null; };
const none = (problems, what) => assert.equal(problems.length, 0, `${what}: ${problems.length} problems.\n  ${problems.slice(0, 8).join('\n  ')}`);

/** The dollar amounts a tag's words give, as printed. */
const AMOUNTS = /−?\$\d[\d,]*(\.\d+)?[KMBT]?/g;
const amountsIn = (words) => [...String(words).matchAll(AMOUNTS)].map((m) => m[0].replace(/^−/, ''));
/** Whether a note names an amount: as printed, or in full ($1,580,685,783,033.83 is the $1.58T of a tag). */
const names = (body, amount) => body.replace(/−/g, '').includes(amount) || amountsIn(body).some((a) => /\.\d\d$/.test(a) && money(Number(a.replace(/[$,]/g, ''))) === amount);
/** Every problem with one tag: its rule, its note, and an amount in its words that its note does not give. */
function tagProblems(tag, where) {
  const out = [];
  const bad = checkTag(tag);
  if (bad) out.push(`${where}: ${bad}`);
  const body = bodyText(tag.body);
  if (!body.trim()) out.push(`${where}: “${tag.words}” has no note`);
  for (const a of amountsIn(tag.words)) if (!names(body, a)) out.push(`${where}: “${tag.words}” gives ${a}, its note does not: ${body}`);
  return out;
}
/**
 * The sentences that change what a number means: parts that miss a total, measures or compilers set side by side, what
 * is not drawn. None of them may be only in the background of a level (behind its ⓘ); each is a tag's note.
 */
const CAVEAT = /differ by|not the same as|below zero|not drawn|subtracted|do not agree|add up to \$[^ ]+ (more|less) than/;

// ---- RULES ----------------------------------------------------------------------------------------------------------

test('RULES: the words the spec gives each kind of tag keep its rule, and words that leave out what the rule asks for do not', () => {
  const pass = [
    ['gap', '≠ $74.9M'], ['gap', 'Rows ≠ heading by $74.9M'], ['gap', 'Sides drawn to $7.62T · $218B of collections'], ['gap', 'All other agencies −$1.20B: below zero, drawn thinnest'],
    ['gap', 'Parts $1.78T − $784B below zero = $997B'], ['gap', '−$3.14M not drawn'], ['gap', '≠ $500 (rounding)'], ['gap', 'Records exceed the account by $2.10M'], ['gap', 'Table 6 off by $2,808,672.21'],
    ['projection', 'CBO projection · not money spent'], ['request', 'A proposal, not law and not money spent'],
    ['measure', 'Committed (USAspending.gov) $2.14T · paid out (Treasury) $1.07T', ['USAspending.gov', 'Treasury']], ['measure', 'Treasury $997B · OMB differs by $1.24M', ['Treasury', 'OMB']],
    ['measure', '2026: gap $1.99T, widest since 2021 · total debt rose $2.53T', ['gap', 'total debt']], ['date', 'Parts on Dec 10 · total on Dec 11', ['Dec 10', 'Dec 11']],
    ['kept', 'In dollars'], ['kept', 'Diagram in dollars'], ['asis', 'Unemployment: not converted'], ['late', 'Not final'], ['late', 'FY2027 so far (2 months) not drawn'],
    ['scope', 'Awards, not total spending', ['Awards, not total spending']], ['absent', '2027 not drawn'], ['absent', 'No CBO projection in this mode'], ['calc', 'Other interest, net (calculated)'],
    // Year by year's (S4) and the ribbons' (S7): when a period begins or a payment falls.
    ['timing', 'Not adjusted for calendar shifts'], ['timing', 'First fiscal year of each term began under the predecessor'],
    // The log scale's (S6).
    ['scale', 'Log scale: equal steps are equal % changes'], ['scale', 'On a log scale'],
    // Who held office (S7), and By president's (S8): the ASCII apostrophe of the rule.
    ['office', 'Who held office, not who caused the change'], ['office', "A term, not a president's doing"],
    // By president's (S8): its calculation, a term it cannot draw, a series it does not suit.
    ['calc', 'Change since the month before each term · calculated by OpenGov'], ['calc', 'Change since the month or quarter before each term · calculated by OpenGov'],
    ['absent', 'Payroll jobs: not drawn by president'], ['absent', 'By president not drawn'], ['absent', 'Jobs: Oct 2025, Eads 2009 · D not drawn'],
  ];
  for (const [rule, words, names = null] of pass) assert.equal(checkTag({ rule, words, ...(names ? { names } : {}), body: ['A note.'] }), '', `${rule}: “${words}”`);
  const fail = [
    ['gap', '≠ 74.9M'], ['gap', '$74.9M'], ['gap', 'Rows and heading differ'], ['projection', 'CBO projection'], ['request', 'A proposal, not law'],
    ['measure', 'Committed $2.14T · paid out $1.07T', ['USAspending.gov', 'Treasury']], ['measure', 'Treasury $997B', ['Treasury']], ['date', 'Parts on Dec 10', ['Dec 10', 'Dec 11']],
    ['kept', 'Dollars'], ['asis', 'Unemployment'], ['late', 'Final'], ['scope', 'Awards', ['Awards, not total spending']], ['absent', '2027 missing'], ['calc', 'Other interest, net'],
    ['timing', 'Not adjusted'], ['timing', 'Calendar shifts'], ['timing', 'Each term began in January'],
    ['scale', 'Equal steps are equal % changes'], ['scale', 'Logarithmic'], ['scale', 'Scale: log'],
    ['office', 'Who held office'], ['office', 'Presidents and Congress'], ['office', 'A term, not a president’s doing'], ['office', 'Who held office · D and R'],
    ['calc', 'Change since the month before each term'], ['absent', 'Payroll jobs: by month only'], ['office', 'Democratic terms'],
  ];
  for (const [rule, words, names = null] of fail) assert.notEqual(checkTag({ rule, words, ...(names ? { names } : {}), body: ['A note.'] }), '', `${rule}: “${words}” passes`);
  // An unknown rule, no words, or nothing behind them, is a problem; every rule says what it is for.
  assert.match(checkTag({ rule: 'nothing', words: 'x', body: ['y'] }), /not one of RULES/);
  assert.match(checkTag({ rule: 'kept', words: ' ', body: ['y'] }), /no words/);
  assert.match(checkTag({ rule: 'kept', words: 'In dollars', body: [' '] }), /nothing behind it/);
  for (const [rule, [what, holds]] of Object.entries(RULES)) assert.ok(what && typeof holds === 'function', rule);
});

// ---- The ⓘ and the tag, as made -------------------------------------------------------------------------------------

test('an ⓘ and a tag: closed as made, named, pointing at their note by its id; a press opens and closes it, Escape on either closes it and gives the focus back, the × closes it; open where asked; the note\'s words are its own', () => {
  const ids = noteIds('flow');
  assert.deepEqual([ids(), ids()], ['flow-i1', 'flow-i2'], 'notes are numbered in the order drawn');
  const [i, note] = infoPair({ topic: 'the diagram', body: ['A branch’s width is its amount.'], id: 'flow-i3' });
  assert.deepEqual([i.tag, i.attrs.class, i.attrs.type, i.attrs['aria-expanded'], i.attrs['aria-controls'], i.attrs['aria-label'], i.textContent], ['button', 'i', 'button', 'false', 'flow-i3', 'About: the diagram', 'i']);
  assert.deepEqual([note.attrs.class, note.attrs.id, note.attrs.role, note.hidden, note.textContent], ['info note', 'flow-i3', 'note', true, 'A branch’s width is its amount.']);
  i.fire('click');
  assert.deepEqual([note.hidden, i.attrs['aria-expanded'], document.activeElement], [false, 'true', null], 'a press opens it and leaves the focus where it was');
  i.fire('click');
  assert.deepEqual([note.hidden, i.attrs['aria-expanded']], [true, 'false']);
  for (const target of [i, note]) {
    i.fire('click'); document.activeElement = null;
    target.fire('keydown', { key: 'Escape' });
    assert.deepEqual([note.hidden, i.attrs['aria-expanded'], document.activeElement], [true, 'false', i], `Escape on the ${target === i ? 'ⓘ' : 'note'}`);
    target.fire('keydown', { key: 'Escape' }); // closed already: nothing changes
    assert.equal(note.hidden, true);
  }
  i.fire('click');
  note.find((x) => x.attrs.class === 'info-x')[0].fire('click');
  assert.deepEqual([note.hidden, document.activeElement], [true, i], 'the × closes it');
  // Its class where the page gives one (the measure toggle's sentence keeps `why`), its button's id, and drawn open with notes=open.
  const [m, why] = infoPair({ topic: 'why only one measure', body: 'OMB publishes…', cls: 'why', id: 'measure-why', buttonId: 'measure-i', open: true });
  assert.deepEqual([m.attrs.id, why.attrs.class, why.hidden, m.attrs['aria-expanded']], ['measure-i', 'info why', false, 'true']);
  // A tag: its words in view, a small "i", one button, described by its note, named by its words.
  const body = new El('div'); body.setAttribute('id', 'flow-i4'); body.hidden = false; body.append('Each side adds up to $1.38T.');
  const t = tagButton({ rule: 'gap', words: 'Sides drawn to $1.38T · $64.4B of collections', body: ['Each side adds up to $1.38T.'] }, body);
  assert.deepEqual([t.attrs.class, t.attrs['data-rule'], t.attrs['aria-expanded'], t.attrs['aria-controls'], t.attrs['aria-describedby'], t.attrs['aria-label'], t.textContent, body.hidden], ['tag', 'gap', 'false', 'flow-i4', 'flow-i4', 'Sides drawn to $1.38T · $64.4B of collections, explanation', 'Sides drawn to $1.38T · $64.4B of collections' + 'i', true]);
  assert.equal(body.textContent, 'Each side adds up to $1.38T.', 'the × adds no words to the note');
  t.fire('click'); assert.equal(body.hidden, false); t.fire('keydown', { key: 'Escape' }); assert.deepEqual([body.hidden, document.activeElement], [true, t]);
  const measured = tagButton({ rule: 'measure', words: 'Treasury $997B · OMB differs by $1.24M', names: ['Treasury', 'OMB'] }, Object.assign(new El('div'), { attrs: { id: 'x' } }));
  assert.equal(measured.attrs['aria-controls'], 'x');
  assert.equal(measured.attrs['data-names'], 'Treasury|OMB');
  // A note already on the page: wired once; drawn again, it is closed again (or open with notes=open), with the same ⓘ.
  const cap = new El('p'); cap.setAttribute('id', 'timecap'); cap.append('The shaded area is the gap.');
  const own = new El('button');
  assert.equal(infoFor(cap, { topic: 'this chart', button: own }), own);
  assert.deepEqual([own.attrs['aria-controls'], own.attrs['aria-label'], cap.hidden, cap.textContent], ['timecap', 'About: this chart', true, 'The shaded area is the gap.']);
  own.fire('click'); assert.equal(cap.hidden, false);
  assert.equal(infoFor(cap, { topic: 'this chart', button: own }), own);
  assert.deepEqual([cap.hidden, own.attrs['aria-expanded'], (own.listeners.click ?? []).length], [true, 'false', 1], 'a redraw closes it, and wires nothing twice');
  infoFor(cap, { topic: 'this chart', button: own, open: true });
  assert.deepEqual([cap.hidden, own.attrs['aria-expanded']], [false, 'true']);
});

// ---- The main diagram ------------------------------------------------------------------------------------------------

/** Every view one flow can show: the top level, then each branch that opens. */
function everyView(top) {
  const out = [];
  const visit = (path) => { const fx = { top, path: [...path] }; const view = resolve(fx); out.push({ path, view }); for (const n of view.R) if (n.kids) visit([...path, n.id]); };
  visit([]);
  return out;
}
const all = [];
for (const info of index.fiscal_years) {
  const year = read(`fiscal-years/${info.fiscal_year}.json`);
  const detail = info.detail_file ? read(info.detail_file) : null, accounts = info.accounts_file ? read(info.accounts_file) : null;
  for (const [group, measure] of [['purpose', 'paid'], ...(detail && accounts ? [['purpose', 'committed']] : []), ['agency', 'paid']]) {
    const program = programOf(index, info.fiscal_year, accounts, measure);
    for (const v of everyView(() => topView(year, detail, group, debtBefore(info.fiscal_year), program))) all.push({ ...v, year, where: `${info.fiscal_year} by ${group}${group === 'purpose' ? `, ${measure}` : ''} / ${v.path.join(' / ') || 'top'}` });
  }
}

test('every level of the main diagram, in every year, grouping and measure: each tag keeps its rule and names the amounts its note gives; the note is the background and then each tag\'s note, once; no caveat is only in the background; every amount the note says is not in the picture is in a tag', () => {
  const problems = [];
  let tags = 0;
  for (const { view, where } of all) {
    for (const t of view.tags) { tags++; problems.push(...tagProblems(t, where)); }
    const want = [view.background, ...view.tags.map((t) => bodyText(t.body))].filter(Boolean).join(' ') || null;
    if (view.note !== want) problems.push(`${where}: the note is not its background and its tags' notes:\n    ${view.note}\n    ${want}`);
    if (CAVEAT.test(view.background ?? '')) problems.push(`${where}: a caveat only behind the level's ⓘ: ${view.background}`);
    // Each part of the amount that is not in the picture, by its amount: in view in a tag's words.
    const words = view.tags.map((t) => t.words.replace(/−/g, '')).join(' | ');
    for (const g of view.gaps ?? []) if (!words.includes(money(Math.abs(g.value)))) problems.push(`${where}: ${money(g.value)} (“${g.text}”) is in no tag: ${words}`);
    // Two measures of one purpose side by side are named by a tag: USAspending.gov's committed beside Treasury's paid out; OMB's total beside Treasury's where they differ.
    if (/^USAspending/.test(view.headL) && view.headR === 'Programs' && /Treasury counts/.test(view.note ?? '') && !view.tags.some((t) => t.rule === 'measure' && t.names.join() === 'USAspending.gov,Treasury')) problems.push(`${where}: committed beside paid out with no tag naming both`);
    if (/^OMB/.test(view.headL) && /the two differ by/.test(view.note ?? '') && !view.tags.some((t) => t.rule === 'measure' && t.names.join() === 'Treasury,OMB')) problems.push(`${where}: OMB's total beside Treasury's with no tag naming both`);
  }
  assert.ok(tags > all.length / 4, `only ${tags} tags in ${all.length} views`);
  none(problems, 'the tags of the main diagram');
});

test('the top of the main diagram in every way of showing amounts and every year: "Diagram in dollars" in every converted mode, with the note over the diagram behind it; none in dollars', { skip: !P && 'no perspective.json is saved' }, () => {
  const problems = [];
  const on = modesOn(P, index.fiscal_years.map((y) => y.fiscal_year));
  for (const info of index.fiscal_years) {
    const year = read(`fiscal-years/${info.fiscal_year}.json`);
    for (const mode of ['dollars', 'share', 'real', 'per_person'].filter((m) => on[m])) {
      const kpis = kpisIn(headline(year, debtBefore(info.fiscal_year)), year, mode, P), tag = modeTag(mode, year, P, kpis), where = `${info.fiscal_year} ${mode}`;
      if (mode === 'dollars') { if (tag) problems.push(`${where}: a tag in dollars`); continue; }
      if (!tag) { problems.push(`${where}: no tag`); continue; }
      if (tag.rule !== 'kept' || tag.words !== 'Diagram in dollars' || bodyText(tag.body) !== modeNote(mode, year, P, kpis)) problems.push(`${where}: ${JSON.stringify(tag)}`);
      problems.push(...tagProblems(tag, where));
    }
  }
  // The sections that stay in dollars: "In dollars", with their sentences behind it, in a converted mode only.
  for (const id of ['debt', 'interest', 'trust-funds']) for (const mode of ['dollars', 'share', 'real', 'per_person']) for (const chart of [false, true]) {
    const tag = dollarsOnlyTag(id, mode, { chart }), words = dollarsOnly(id, mode, { chart });
    if ((tag === null) !== (words === null) || (tag && (tag.words !== 'In dollars' || bodyText(tag.body) !== words || checkTag(tag)))) problems.push(`${id} ${mode}: ${JSON.stringify(tag)}`);
  }
  none(problems, 'the tag that says the diagram stays in dollars');
});

test('the note behind the switch: what each way does, the price index named by where its numbers come from (FRED only while FRED republishes the copy read), and what the switch converts here', () => {
  const made = { base: { fiscal_year: 2031 }, sources: { cpi: { publisher: 'U.S. Bureau of Labor Statistics', republished_by: { name: 'FRED', series: 'CPIAUCNS' } } } };
  assert.match(showNote(made), /^Dollars are dollars of each year, not adjusted for inflation\. % of GDP divides by the fiscal year's GDP: the mean of BEA's four quarters \(OMB's Table 10\.1 before 1948\)\. 2031 dollars converts with CPI-U from the U\.S\. Bureau of Labor Statistics, as FRED republishes it\. Per person divides /);
  assert.match(showNote(made), /Here it converts the headline numbers and the chart of the gap; the diagram stays in dollars\.$/);
  const own = { ...made, sources: { cpi: { publisher: 'U.S. Bureau of Labor Statistics', republished_by: null } } };
  assert.doesNotMatch(showNote(own), /FRED/);
  assert.match(showNote(own), /CPI-U from the U\.S\. Bureau of Labor Statistics\. /);
  if (P) assert.ok(showNote(P).includes(`${P.base.fiscal_year} dollars converts`));
});

// ---- The chart of the gap ------------------------------------------------------------------------------------------

test('the chart of the gap in every year, range and way of showing amounts: under it, the gap beside how total debt moved (in dollars, both named, gapDebt\'s sentence behind it), the years not drawn and why, and no projection where none is drawn; in its legend, the projection\'s tag while it is drawn; its widest gap the widest deficit of the years drawn, as shown, never a projected year', () => {
  const problems = [];
  const on = P ? modesOn(P, [...new Set([...(H?.years ?? []).map((y) => y.fiscal_year), ...index.fiscal_years.map((y) => y.fiscal_year)])]) : { dollars: true };
  const modes = ['dollars', 'share', 'real', 'per_person'].filter((m) => on[m]);
  for (const info of index.fiscal_years) for (const range of hasHistory(H) ? ['2015', '1940'] : ['2015']) for (const mode of modes) {
    const year = read(`fiscal-years/${info.fiscal_year}.json`), where = `${info.fiscal_year} since ${range} ${mode}`;
    const T = historyModel(index, H, year, mode, mode === 'dollars' ? null : P, range, PR);
    for (const t of [...T.tags, T.legendTag].filter(Boolean)) problems.push(...tagProblems(t, where));
    // The gap and total debt: in dollars, as gapDebt() says, and "widest since" only in dollars.
    const own = T.rows.filter((r, i) => !T.projected(i));
    const debt = gapDebt(own, year), measure = T.tags.find((t) => t.rule === 'measure');
    if (Boolean(debt) !== Boolean(measure)) problems.push(`${where}: ${debt ? 'no tag beside' : 'a tag without'} the sentence on total debt`);
    if (measure) {
      if (!bodyText(measure.body).endsWith(mode === 'dollars' ? debt : debt.charAt(0).toLowerCase() + debt.slice(1))) problems.push(`${where}: the tag's note is “${bodyText(measure.body)}”`);
      if (mode !== 'dollars' && /widest since/.test(measure.words)) problems.push(`${where}: “widest since” in dollars over a chart in ${mode}`);
      if (mode === 'dollars' && year.complete && /was the widest since (\d{4})/.exec(T.caption)?.[1] !== /widest since (\d{4})/.exec(measure.words)?.[1]) problems.push(`${where}: the tag says “${measure.words}”, the caption “${T.caption}”`);
    }
    // Every year the mode cannot convert is named in view, with its reason behind it.
    const left = T.points.map((p, i) => (p.outlays === null && !T.projected(i) ? T.rows[i].fiscal_year : null)).filter(Boolean);
    const absent = T.tags.find((t) => t.rule === 'absent' && /not drawn/.test(t.words));
    if (left.length ? !absent || left.some((fy) => !absent.words.includes(String(fy)) || !bodyText(absent.body).includes(`${fy} is not drawn: `)) : absent) problems.push(`${where}: the years not drawn are ${left.join(', ') || 'none'}, the tag “${absent?.words}”`);
    // CBO's projection: its tag in the legend while it is drawn; "No CBO projection in this mode" where the mode draws none.
    const drawn = T.rows.some((r, i) => T.projected(i));
    if (drawn !== Boolean(T.legendTag) || (drawn && (T.legendTag.rule !== 'projection' || !bodyText(T.legendTag.body).includes('A projection, not money spent')))) problems.push(`${where}: the projection is ${drawn ? '' : 'not '}drawn, the legend's tag ${JSON.stringify(T.legendTag)}`);
    const off = T.tags.find((t) => t.words === 'No CBO projection in this mode');
    if (PR && lastFinished(index) !== null && ['real', 'per_person'].includes(mode) && (!off || bodyText(off.body) !== NOT_CONVERTED)) problems.push(`${where}: no tag says there is no projection`);
    if (drawn && off) problems.push(`${where}: a projection drawn and a tag that says there is none`);
    // The widest gap: the widest deficit of the years drawn, as shown; never a projected year; none where every year drawn is a surplus.
    const gaps = own.map((r, i) => ({ fy: r.fiscal_year, i, gap: T.points[i].outlays === null ? null : r.balance < 0 ? (mode === 'dollars' ? -r.balance : T.points[i].outlays - T.points[i].receipts) : null })).filter((g) => g.gap !== null);
    const widest = gaps.reduce((a, g) => (!a || g.gap > a.gap + Math.abs(a.gap) * 1e-9 ? g : a), null);
    if (!widest !== !T.widest || (widest && (T.widest.fiscal_year !== widest.fy || T.projected(T.widest.at) || T.widest.at !== widest.i))) problems.push(`${where}: the widest gap is ${T.widest?.fiscal_year}, should be ${widest?.fy}`);
    if (T.widest && T.widest.text !== `Widest: ${T.widest.short}, ${T.widest.fiscal_year}`) problems.push(`${where}: the label is “${T.widest.text}”`);
  }
  none(problems, 'the tags of the chart of the gap');
});

test('the widest gap\'s pop-up: Treasury\'s year is that year\'s "Borrowed" from its own file, converted as the chart shows it; OMB\'s is its Table 1.1 row', { skip: !hasHistory(H) && 'no history.json with years before Treasury\'s' }, () => {
  for (const [range, mode] of [['2015', 'dollars'], ['1940', 'dollars'], ...(P ? [['1940', 'share']] : [])]) {
    const year = read(`fiscal-years/${index.default_fiscal_year}.json`), T = historyModel(index, H, year, mode, mode === 'dollars' ? null : P, range, PR);
    if (!T.widest) continue;
    const w = T.widest, sheet = w.sheet(w.needsYear ? read(`fiscal-years/${w.fiscal_year}.json`) : null);
    assert.equal(sheet.label, `Borrowed, ${w.fiscal_year}`, `${range} ${mode}`);
    assert.equal(Math.round(sheet.value * 100), Math.round(Math.abs(T.rows[w.at].balance) * 100));
    const source = sheet.src.map((x) => (typeof x === 'string' ? x : x.textContent ?? '')).join('');
    assert.match(source, w.needsYear ? new RegExp(`^Exactly \\$[\\d,.]+ · U\\.S\\. Treasury, money paid out minus money collected, .* · statement dated ${w.fiscal_year}-`) : /OMB, Historical Tables, .*Table 1\.1, row \d+/);
    if (mode !== 'dollars') assert.ok(sheet.conv?.made || sheet.conv?.reason, 'the pop-up does not say how it was converted');
  }
});

// ---- The Debt and Interest tabs ---------------------------------------------------------------------------------------

const holdersFile = saved('debt_holders'), ratesFile = saved('interest_rates');
const tabYears = index.fiscal_years.map((info) => {
  const year = read(`fiscal-years/${info.fiscal_year}.json`);
  const prev = !year.complete && index.fiscal_years.some((y) => y.fiscal_year === info.fiscal_year - 1) ? read(`fiscal-years/${info.fiscal_year - 1}.json`) : null;
  return { year, debt: debtView(year, holdersFile, prev), interest: interestView(year, ratesFile) };
});
/** A sentence that sets two amounts side by side and gives how far apart they are ("X, D more than the Y"): a caveat, never only behind an ⓘ. */
const APART = /\$[\d,.]+[KMBT]?, \$[\d,.]+[KMBT]? (more|less) than/;

test('the Debt tab, every year: each tag keeps its rule and names the amounts its note gives; a block\'s note is its background and then its tags\' notes; no difference and no second day is only behind an ⓘ; the pinned words are in the right notes', () => {
  const problems = [];
  const seen = { nearest: 0, scheduleD: 0, separately: 0 };
  for (const { year, debt } of tabYears) {
    if (!debt) continue;
    const fy = year.fiscal_year;
    for (const [id, t] of tagsIn(debt)) problems.push(...tagProblems(t, `${fy} ${id}`));
    for (const b of debt.blocks.flatMap((x) => [x, x.then].filter(Boolean))) {
      const where = `${fy} ${b.id}`;
      const want = [b.background, ...b.tags.map((t) => bodyText(t.body))].filter(Boolean).join(' ') || null;
      if (b.note !== want) problems.push(`${where}: the note is not its background and its tags' notes`);
      if (APART.test(b.background ?? '') || CAVEAT.test(b.background ?? '')) problems.push(`${where}: a difference only behind the ⓘ: ${b.background}`);
      if (/ on [A-Z][a-z]+ \d+, \d{4}.* on [A-Z][a-z]+ \d+, \d{4}/.test(b.background ?? '') && !/^holders/.test(b.id)) problems.push(`${where}: two days only behind the ⓘ: ${b.background}`);
      // 'nearest $0.1 billion': OFS-2's rounding, behind the ⓘ of who holds the debt, or in the note of the rounding tag of a breakdown.
      if (b.id === 'holders' && b.title === 'Who holds it') { seen.nearest++; if (!b.background.includes('nearest $0.1 billion')) problems.push(`${where}: the ⓘ does not say OFS-2 is to the nearest $0.1 billion`); }
      for (const t of b.tags) {
        const body = bodyText(t.body);
        if (/^≠ .*\(rounding\)$/.test(t.words) && !body.includes('nearest $0.1 billion')) problems.push(`${where}: “${t.words}” does not say why`);
        // 'Schedule D does not say': behind the tag that sets Schedule D's total beside the amount owed.
        if (/^Schedule D /.test(t.words)) { seen.scheduleD++; if (!body.includes('Schedule D does not say what the difference is.')) problems.push(`${where}: “${t.words}”: ${body}`); }
        // 'published separately': behind the tags that set two separately published tables or datasets side by side.
        if (/^Table 6 starts ≠ Table 5/.test(t.words)) { seen.separately++; if (!body.includes('published separately')) problems.push(`${where}: “${t.words}”: ${body}`); }
      }
    }
    const bridge = debt.blocks.find((b) => b.kind === 'bridge');
    for (const a of bridge?.after ?? []) for (const t of a.tags) if (t.rule === 'gap') { seen.separately++; if (!bodyText(t.body).includes('published separately')) problems.push(`${fy} ${a.id}: “${t.words}”`); }
  }
  assert.ok(seen.nearest > 0 || !holdersFile, 'no year lists who holds the debt');
  none(problems, `the tags of the Debt tab (${JSON.stringify(seen)})`);
});

test('the Interest tab, every year: the steps\' ⓘ says which lines are published and which worked out (\'first two lines\'); the tag on the rate line keeps its rule, with what Treasury\'s average leaves out behind it', () => {
  const problems = [];
  let steps = 0, lines = 0;
  for (const { year, interest } of tabYears) {
    if (!interest) continue;
    const fy = year.fiscal_year;
    if (interest.bridge) { steps++; if (!interest.bridge.background.includes('first two lines') || interest.bridge.tags.length) problems.push(`${fy}: the steps' ⓘ says “${interest.bridge.background}”`); }
    if (interest.rates) {
      lines++;
      problems.push(...tagProblems(interest.rates.scope, `${fy} rates`));
      if (!bodyText(interest.rates.scope.body).includes('leaves out Treasury Inflation')) problems.push(`${fy}: the tag on the rate line does not say what the average leaves out`);
    }
  }
  assert.ok(steps > 0 && (lines > 0 || !ratesFile));
  none(problems, 'the tags of the Interest tab');
});

test('the charts since 1940 on the Debt and Interest tabs, in every way of showing amounts: the legend names whose amounts the line is; the projection\'s tag while it is drawn; the years not drawn, and no projection where none is drawn, as tags with their reasons behind them', { skip: !hasHistory(H) && 'no history.json' }, () => {
  const problems = [];
  const on = P ? modesOn(P, [...new Set([...H.years.map((y) => y.fiscal_year), ...index.fiscal_years.map((y) => y.fiscal_year)])]) : { dollars: true };
  const cbo = PR ? { Pr: PR, after: lastFinished(index) } : null;
  for (const make of [debtChartModel, interestChartModel]) for (const mode of ['dollars', 'share', 'real', 'per_person'].filter((m) => on[m])) for (const { year } of [tabYears.find((x) => x.year.fiscal_year === index.default_fiscal_year), tabYears.at(-1)]) {
    const m = make(H, year, mode, mode === 'dollars' ? null : P, cbo), where = `${m.id} ${mode} ${year.fiscal_year}`;
    for (const t of [m.legendTag, ...m.tags].filter(Boolean)) problems.push(...tagProblems(t, where));
    if (m.when !== `${m.rows[0].fiscal_year}–${m.rows.at(-1).fiscal_year}`) problems.push(`${where}: “${m.when}”`);
    if (m.legend.map((l) => l.label).join() !== 'OMB / Treasury') problems.push(`${where}: the legend is ${JSON.stringify(m.legend)}`);
    const drawn = m.rows.some((r, i) => m.projected(i));
    if (drawn !== Boolean(m.legendTag) || (drawn && (m.legendTag.rule !== 'projection' || !bodyText(m.legendTag.body).includes('not money spent')))) problems.push(`${where}: the projection is ${drawn ? '' : 'not '}drawn, its tag ${JSON.stringify(m.legendTag)}`);
    const off = m.tags.find((t) => t.words === 'No CBO projection in this mode');
    if (cbo && ['real', 'per_person'].includes(mode) && (!off || bodyText(off.body) !== NOT_CONVERTED)) problems.push(`${where}: nothing in view says there is no projection`);
    if (drawn && off) problems.push(`${where}: a projection drawn and a tag that says there is none`);
    // Every year the mode cannot convert is in view, named, with its reason behind the tag.
    const left = m.rows.filter((r, i) => !m.projected(i) && m.points[i] === null).map((r) => r.fiscal_year);
    const absent = m.tags.find((t) => t.rule === 'absent' && t !== off);
    const named = (fy) => absent.words.replace(/ not drawn$/, '').split(', ').some((w) => { const [a, b = a] = w.split('–').map(Number); return fy >= a && fy <= b; });
    if (left.length ? !absent || left.some((fy) => !named(fy) || !bodyText(absent.body).includes(`${fy} is not drawn: `)) : absent) problems.push(`${where}: the years not drawn are ${left.join(', ') || 'none'}, the tag “${absent?.words}”`);
  }
  none(problems, 'the tags of the charts since 1940');
});

// ---- The Trust funds and Outlook tabs ---------------------------------------------------------------------------------

const trustFile = saved('trust_funds'), requestFile = saved('request');

test('the Trust funds tab, every year and fund: each tag keeps its rule and names the amounts its note gives; what money in counts (\'Money in counts\') is behind In\'s ⓘ; a year in progress says so far, in view', { skip: !trustFile && 'no trust-funds.json' }, () => {
  const problems = [];
  let tags = 0;
  for (const E of trustFile.years) for (const f of trustFile.funds) {
    const year = read(`fiscal-years/${E.fiscal_year}.json`), m = trustView(year, trustFile, f.key), where = `${E.fiscal_year} ${f.key}`;
    for (const [id, t] of trustTags(m)) { tags++; problems.push(...tagProblems(t, `${where} ${id}`)); }
    if (m.tiles[0].info !== MONEY_IN || !m.tiles[0].info.startsWith('Money in counts')) problems.push(`${where}: In's ⓘ says “${m.tiles[0].info}”`);
    if (!E.complete && m.late?.rule !== 'late') problems.push(`${where}: a year in progress and nothing in view says so far`);
    if (CAVEAT.test(m.chart.background)) problems.push(`${where}: a caveat only behind the chart's ⓘ: ${m.chart.background}`);
  }
  assert.ok(tags > 0);
  none(problems, `the tags of the Trust funds tab (${tags})`);
});

test('the Outlook tab, in every way of showing amounts: each tag keeps its rule and has a note; what a ring is (\'A ring\') is behind the legend\'s ⓘ; the request\'s tag has its words, a proposal to Congress (\'proposal to Congress\'), behind it', { skip: !PR?.vintages?.length && 'no projections.json' }, () => {
  const problems = [];
  const on = P ? modesOn(P, index.fiscal_years.map((y) => y.fiscal_year)) : { dollars: true };
  const year = read(`fiscal-years/${index.default_fiscal_year}.json`);
  for (const mode of ['dollars', 'share', 'real', 'per_person'].filter((m) => on[m])) {
    const m = outlookView(index, PR, requestFile, H, year, mode, mode === 'dollars' ? null : P);
    for (const [id, t] of outlookTags(m)) problems.push(...tagProblems(t, `${mode} ${id}`));
    if (m.charts.some((c) => c.rings.length) && !m.legend.words.includes('A ring')) problems.push(`${mode}: the legend's ⓘ does not say what a ring is`);
    if (m.request && !bodyText(m.request.tags[0].body).includes('proposal to Congress')) problems.push(`${mode}: the request's tag does not say it is a proposal to Congress`);
    for (const c of m.charts) if (CAVEAT.test(c.background)) problems.push(`${mode} ${c.id}: a caveat only behind the ⓘ: ${c.background}`);
  }
  none(problems, 'the tags of the Outlook tab');
});

// ---- The States tab ---------------------------------------------------------------------------------------------------

// The places the national map has an outline for (us-atlas@3: the 50 states and the District of Columbia). The rest are territories.
const ON_MAP = new Set('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' '));

test('the States tab, every year: the tags over and under the map and on each state\'s page keep their rules and name the amounts their notes give; "Not final" exactly when the awards are not settled; what award money measures (\'Award money is a different measure\') is behind "Awards, not total spending"', () => {
  const problems = [];
  let tags = 0;
  const check = (t, where) => { tags++; problems.push(...tagProblems(t, where)); };
  for (const fy of index.state_detail_years) {
    const states = read(`states/${fy}.json`), detail = read(`state-detail/${fy}.json`);
    const has = (name) => ON_MAP.has(states.states.find((x) => x.name === name)?.code);
    const T = landTags(states, has), S = landStat(states, has, fy);
    for (const t of [T.late, T.scope, S.tag]) if (t) check(t, `${fy} ${t.words}`);
    if (Boolean(T.late) === Boolean(states.awards_settled) || Boolean(lateTag(states)) !== Boolean(T.late)) problems.push(`${fy}: “Not final” is ${T.late ? '' : 'not '}in view, and the awards are ${states.awards_settled ? '' : 'not '}settled`);
    if (!bodyText(T.scope.body).includes('Award money is a different measure')) problems.push(`${fy}: what award money measures is not behind the scope tag`);
    // The territories' amounts add up to the tag's.
    if (S.tag && money(S.territories.reduce((a, t) => a + Math.round(t.value * 100), 0) / 100).replace(/^−/, '') !== S.tag.words.match(/\$[\d,.]+[KMBT]?/)[0]) problems.push(`${fy}: the territories do not add up to “${S.tag.words}”`);
    // A state's diagrams: every level's tags; no caveat only behind a level's ⓘ.
    for (const st of states.states.filter((x) => detail.states[x.code])) {
      const top = awardsView(st, detail.states[st.code], detail, fy, states);
      const walk = (path) => { const fx = { top: () => top, path: [...path] }, v = resolve(fx); for (const t of v.tags ?? []) check(t, `${fy} ${st.code} ${v.crumbs.join(' / ') || 'top'}`); if (CAVEAT.test(v.background ?? '')) problems.push(`${fy} ${st.code}: a caveat only behind the ⓘ: ${v.background}`); for (const n of v.R) if (n.kids) walk([...path, n.id]); };
      walk([]);
    }
  }
  for (const y of index.state_budget_years) {
    const b = read(`state-budgets/${y}.json`);
    for (const [name, tree] of Object.entries(b.states)) {
      check(budgetTag(tree, y), `${y} ${name} budget`);
      for (const t of budgetView(tree, b).tags) check(t, `${y} ${name} budget top`);
    }
  }
  assert.ok(tags > 100, `only ${tags} tags`);
  none(problems, `the tags of the States tab (${tags})`);
});
