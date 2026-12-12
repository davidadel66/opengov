// The trust funds section, checked as a reader would see it. This runs the section's own view code (web/trust-views.js)
// over every year and every fund of data/export/trust-funds.json, and over made-up years for the cases the saved data
// may not hold: Table 8's figure for money in minus money out differing from money in less money out, or missing; a
// fund with no money in, or no holdings; holdings that moved by exactly the excess, or not at all; a year the file does
// not have. What must hold:
//   - the lead's money in minus money out is Table 8's figure for it, and equals money in less money out;
//   - the change in holdings is held at the close less held at the start, labelled calculated, naming both, with each request;
//   - the two are two amounts, each named, never one; a sentence gives how far apart they are exactly when they differ;
//   - a year in progress says "so far" and through which month;
//   - the hospital fund's note gives Table 5's lines (table5 in the file) and, when they do not add up to Table 8's
//     outlays, the gap in dollars;
//   - the chart has a bar for every year with holdings, outlines the year on show, and every bar opens a pop-up with the
//     exact amount, its request and the saved file; pointing at a bar gives money in and money out;
//   - the notes say what money in counts, that amounts are in dollars of each year, and link the Trustees with no date.
// That index.html prints all this, and opens every pop-up, is checked in test/site-page.test.mjs.
// Nothing here expects a particular amount, date or count from the saved data, which is refreshed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { trustView, trustLead, table5Note, holdingsModel, holdingsChart, holdingsLayout, gridStep, axisMoney, sheetsIn, MONEY_IN, DOLLARS, TRUSTEES } from '../web/trust-views.js';
import { colorOf } from '../web/views.js';
import { money, exact, fileOf } from '../web/lib.js';

// Stand-ins for the few browser objects the view code touches: a link element, and the page's colours.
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

const root = new URL('../', import.meta.url);
const read = (path) => JSON.parse(readFileSync(new URL(`data/export/${path}`, root), 'utf8'));
const css = /<style>([\s\S]*?)<\/style>/.exec(readFileSync(new URL('index.html', root), 'utf8'))[1];
const cents = (v) => Math.round(v * 100);
const textOf = (parts) => [parts ?? []].flat().map((x) => (typeof x === 'string' ? x : x.text ?? x.textContent)).join('');
const hrefs = (parts) => (parts ?? []).filter((x) => typeof x !== 'string').map((x) => x.attrs.href);
const amountsOf = (parts) => (parts ?? []).filter((x) => typeof x !== 'string' && 'sheet' in x);
const none = (problems, what) => assert.equal(problems.length, 0, `${what}: ${problems.length} problems.\n  ${problems.slice(0, 8).join('\n  ')}`);
/** Two amounts as the section prints them side by side: short, or both in full when they round alike but differ. */
const pair = (a, b) => (money(a) === money(b) && cents(a) !== cents(b) ? exact : money);
/** "2025-09-30" as "September 2025", worked out here apart from the site's own formatting. */
const named = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

const index = read('index.json');
const T = fileOf(index, 'trust_funds') ? read(fileOf(index, 'trust_funds')) : null;
const files = new Map(index.fiscal_years.map((y) => [y.fiscal_year, read(`fiscal-years/${y.fiscal_year}.json`)]));
/** Every year of the file with every fund: the year's own file, its entry in trust-funds.json, the fund, and the view. */
const walk = T ? T.years.flatMap((E) => T.funds.map((fund) => { const year = files.get(E.fiscal_year); return { year, E, fund, D: E.funds[fund.key] ?? {}, model: year ? trustView(year, T, fund.key) : null }; })).filter((x) => x.year) : [];
const where = (x) => `${x.E.fiscal_year} ${x.fund.key}`;

test('the walk: the section is drawn for every year of the file and every fund, with the four funds to choose from, one pressed', (t) => {
  if (!T) return t.skip('there is no trust-funds.json');
  assert.ok(walk.length > 0);
  for (const x of walk) {
    assert.ok(x.model, where(x));
    assert.deepEqual(x.model.funds.map((f) => [f.key, f.label, f.short]), T.funds.map((f) => [f.key, f.label, f.short ?? f.label]), where(x));
    assert.deepEqual(x.model.funds.filter((f) => f.pressed).map((f) => f.key), [x.fund.key], where(x));
    assert.equal(x.model.fund, x.fund.key);
  }
  // A fund the file does not have, or none chosen yet, shows the first.
  const year = files.get(T.years[0].fiscal_year);
  assert.equal(trustView(year, T, 'nothing').fund, T.funds[0].key);
  assert.equal(trustView(year, T).fund, T.funds[0].key);
  assert.equal(trustView(year, null), null);
});

test('the lead: what the fund took in and paid out, and Table 8\'s money in minus money out, which equals in − out to the cent and is said as more or less than it took in', (t) => {
  if (!T) return t.skip('there is no trust-funds.json');
  const problems = [];
  let more = 0, less = 0;
  for (const x of walk) {
    const { D, E, model } = x, first = model.lead[0], words = textOf(first), amounts = amountsOf(first);
    if (!D.in || !D.out || !D.excess) { problems.push(`${where(x)}: the saved data lacks money in, out or the excess; the made-up tests cover that`); continue; }
    // Table 8's own figure, which is money in less money out.
    if (cents(D.excess.value) !== cents(D.in.value) - cents(D.out.value)) problems.push(`${where(x)}: Table 8's excess is not in − out`);
    if (amounts.length !== 3) { problems.push(`${where(x)}: “${words}”`); continue; }
    const [a, b, e] = amounts;
    if (cents(a.sheet.value) !== cents(D.in.value) || cents(b.sheet.value) !== cents(D.out.value) || cents(e.sheet.value) !== cents(D.in.value) - cents(D.out.value)) problems.push(`${where(x)}: the amounts are not money in, money out and in − out`);
    if (cents(e.sheet.value) !== cents(D.excess.value) || !/money in minus money out$/.test(e.sheet.label)) problems.push(`${where(x)}: the third amount is not Table 8's money in minus money out`);
    const c = D.held_start && D.held_end ? (cents(D.held_end.value) - cents(D.held_start.value)) / 100 : null;
    const show = c === null ? money : pair(Math.abs(D.excess.value), Math.abs(c));
    const when = E.complete ? `in fiscal year ${E.fiscal_year}` : `so far in fiscal year ${E.fiscal_year}, through ${named(E.record_date)},`;
    const way = D.excess.value < 0 ? 'more' : 'less';
    const want = `The ${x.fund.label} fund took in ${money(D.in.value)} ${when} and paid out ${money(D.out.value)}, ${show(Math.abs(D.excess.value))} ${way} than it took in.`;
    if (words !== want) problems.push(`${where(x)}: “${words}”, should be “${want}”`);
    way === 'more' ? more++ : less++;
  }
  none(problems, `the lead (${more} fund-years paid out more, ${less} less)`);
});

test('the holdings: the change is held at the close less held at the start, labelled calculated, naming both amounts with each request; a fund with no holdings says so', (t) => {
  if (!T) return t.skip('there is no trust-funds.json');
  const problems = [];
  let without = 0;
  for (const x of walk) {
    const { D, E, model } = x, second = model.lead[1], words = textOf(second);
    const at = `the close of ${named((D.held_end ?? D.in).date)}`;
    if (!D.held_start || !D.held_end) {
      without++;
      if (!D.held_start && !D.held_end && words !== `Table 8 gives no amount for the Treasury securities the fund held, at the start of the fiscal year or at ${at}.`) problems.push(`${where(x)}: “${words}”`);
      if (model.lead.length !== 2) problems.push(`${where(x)}: a sentence compares holdings it does not have`);
      continue;
    }
    const c = (cents(D.held_end.value) - cents(D.held_start.value)) / 100;
    const [change, start, end] = amountsOf(second);
    if (cents(change.sheet.value) !== cents(c) || cents(start.sheet.value) !== cents(D.held_start.value) || cents(end.sheet.value) !== cents(D.held_end.value)) problems.push(`${where(x)}: the amounts are not the change, the start and the close`);
    const show = pair(Math.abs(D.excess.value), Math.abs(c)), both = pair(D.held_start.value, D.held_end.value);
    const want = `Its holdings of Treasury securities ${c < 0 ? 'fell' : 'rose'} by ${show(Math.abs(c))}, from ${both(D.held_start.value)} at the start of the fiscal year to ${both(D.held_end.value)} at ${at}.`;
    if (c !== 0 && words !== want) problems.push(`${where(x)}: “${words}”, should be “${want}”`);
    // The change is OpenGov's: it says so, gives both published amounts, and links both and the saved file.
    const src = textOf(change.sheet.src);
    if (!src.startsWith(`Exactly ${exact(c)} · calculated by OpenGov: held at the close of ${named(D.held_end.date)}, ${exact(D.held_end.value)}, minus held at the start of the fiscal year, ${exact(D.held_start.value)} · `)) problems.push(`${where(x)}: “${src.slice(0, 200)}”`);
    for (const url of [D.held_end.verify_url, D.held_start.verify_url, D.held_end.raw_path]) if (!hrefs(change.sheet.src).includes(url)) problems.push(`${where(x)}: the change does not link ${url}`);
    if (!/change in its holdings/.test(change.sheet.label)) problems.push(`${where(x)}: the change's pop-up is “${change.sheet.label}”`);
    if (!E.complete && !at.includes(named(E.record_date))) problems.push(`${where(x)}: a year in progress does not name its month`);
  }
  none(problems, `the holdings (${without} fund-years without)`);
});

test('the two figures are never one: each is its own amount, named; a sentence gives how far apart they are exactly when they differ, in dollars', (t) => {
  if (!T) return t.skip('there is no trust-funds.json');
  const problems = [];
  let differ = 0, crossed = 0;
  for (const x of walk) {
    const { D, model } = x;
    if (!D.held_start || !D.held_end) continue;
    const e = D.excess.value, c = (cents(D.held_end.value) - cents(D.held_start.value)) / 100, d = (cents(e) - cents(c)) / 100;
    const [, , excess] = amountsOf(model.lead[0]), [change] = amountsOf(model.lead[1]);
    // Two amounts, two pop-ups, each named for what it is.
    if (excess.sheet === change.sheet || /holdings/.test(excess.sheet.label) || /money in minus money out/.test(change.sheet.label)) problems.push(`${where(x)}: the excess and the change share a pop-up or a name`);
    if (!/than it took in\.$/.test(textOf(model.lead[0])) || !/^Its holdings of Treasury securities /.test(textOf(model.lead[1]))) problems.push(`${where(x)}: the lead does not name both figures`);
    const third = model.lead[2];
    if (d === 0) { if (third) problems.push(`${where(x)}: “${textOf(third)}”, but the two are equal`); continue; }
    differ++;
    if (!third) { problems.push(`${where(x)}: the two differ by ${d} and nothing says so`); continue; }
    const [gap] = amountsOf(third), words = textOf(third);
    if (cents(gap.sheet.value) !== Math.abs(cents(d)) || gap.text !== money(Math.abs(d))) problems.push(`${where(x)}: the difference is ${gap.text}, should be ${money(Math.abs(d))}`);
    const across = (e > 0 && c < 0) || (e < 0 && c > 0);
    if (across) crossed++;
    const want = across
      ? `The fund ${e > 0 ? 'took in more than it paid out, yet its holdings fell' : 'paid out more than it took in, yet its holdings rose'}: the two figures differ by ${money(Math.abs(d))}, and Treasury's table does not explain the difference.`
      : `The two figures differ by ${money(Math.abs(d))}; Treasury's table does not explain the difference.`;
    if (words !== want) problems.push(`${where(x)}: “${words}”, should be “${want}”`);
    // Its pop-up: calculated, from both figures, with every request.
    const src = textOf(gap.sheet.src);
    if (!src.startsWith(`Exactly ${exact(Math.abs(d))} · calculated by OpenGov: `) || !src.includes(exact(e)) || !src.includes(exact(c))) problems.push(`${where(x)}: “${src.slice(0, 220)}”`);
    for (const url of [D.excess.verify_url, D.held_end.verify_url, D.held_start.verify_url]) if (!hrefs(gap.sheet.src).includes(url)) problems.push(`${where(x)}: the difference does not link ${url}`);
  }
  none(problems, `the two figures (${differ} fund-years differ, ${crossed} with opposite signs)`);
});

test('the note on Table 5: each line the fund\'s outlays are checked against opens its own pop-up, and a gap to Table 8 is given in dollars exactly when there is one', (t) => {
  if (!T) return t.skip('there is no trust-funds.json');
  const problems = [];
  let gaps = 0, split = 0;
  for (const x of walk) {
    const { year, D, fund, model } = x, F = year.figures, lines = fund.table5.map((id) => F[id]);
    if (lines.some((f) => !f)) { if (model.notes.length) problems.push(`${where(x)}: a note on Table 5 without its lines`); continue; }
    const sum = lines.reduce((s, f) => s + cents(f.value), 0), gap = sum - cents(D.out.value);
    const extra = lines.slice(1).filter((f) => cents(f.value) !== 0);
    const note = model.notes.at(-1);
    if (!extra.length && !gap) { if (model.notes.length) problems.push(`${where(x)}: “${textOf(note)}”, with nothing to say`); continue; }
    if (!note) { problems.push(`${where(x)}: no note on Table 5`); continue; }
    const words = textOf(note), amounts = amountsOf(note);
    if (extra.length) {
      split++;
      // The lines Table 8 counts in the fund's outlays and the fund's own line, each as published, each opening its pop-up.
      if (amounts.map((a) => cents(a.sheet.value)).join() !== [...extra, lines[0]].map((f) => cents(f.value)).join()) problems.push(`${where(x)}: the note's amounts are not Table 5's lines`);
      for (const [i, f] of [...extra, lines[0]].entries()) if (!textOf(amounts[i].sheet.src).startsWith(`Exactly ${exact(f.value)}`) || !hrefs(amounts[i].sheet.src).includes(f.verify_url)) problems.push(`${where(x)}: the pop-up of ${f.id} is not its own`);
      if (!words.startsWith('Table 8 counts the ') || !words.includes('By agency, the diagram lists')) problems.push(`${where(x)}: “${words}”`);
    }
    if (gap) {
      gaps++;
      const show = pair(sum / 100, D.out.value);
      const want = `${show(sum / 100)}, ${show(Math.abs(gap) / 100)} ${gap > 0 ? 'more' : 'less'} than the ${show(D.out.value)} Table 8 gives as paid out.`;
      if (!words.includes(want)) problems.push(`${where(x)}: “${words}” does not say “${want}”`);
    } else if (/add up to|gives the fund's line/.test(words)) problems.push(`${where(x)}: a gap is given where there is none`);
  }
  none(problems, `the note on Table 5 (${split} fund-years with lines apart, ${gaps} with a gap)`);
});

test('the chart: a bar for every year of the file with holdings, the year on show outlined, and every bar opens a pop-up with the exact amount, its request and the saved file', (t) => {
  if (!T) return t.skip('there is no trust-funds.json');
  const problems = [];
  const order = [...T.years].sort((a, b) => a.fiscal_year - b.fiscal_year);
  for (const x of walk) {
    const m = x.model.chart;
    if (m.bars.map((b) => b.fy).join() !== order.map((E) => E.fiscal_year).join()) problems.push(`${where(x)}: the bars are for ${m.bars.map((b) => b.fy)}`);
    if (m.bars[m.selected]?.fy !== x.E.fiscal_year) problems.push(`${where(x)}: the bar outlined is ${m.bars[m.selected]?.fy}`);
    const now = order.filter((E) => !E.complete).at(-1);
    if (Boolean(m.legend) !== Boolean(now)) problems.push(`${where(x)}: the legend for the year in progress`);
    order.forEach((E, i) => {
      const bar = m.bars[i], D = E.funds[x.fund.key] ?? {}, f = D.held_end;
      if (!f) { if (bar.value !== null || bar.sheet) problems.push(`${where(x)}: ${E.fiscal_year} has a bar and no holdings`); return; }
      if (cents(bar.value) !== cents(f.value) || bar.complete !== E.complete) problems.push(`${where(x)}: the bar of ${E.fiscal_year}`);
      const src = textOf(bar.sheet.src);
      if (!src.startsWith(`Exactly ${exact(f.value)} · U.S. Treasury, Monthly Treasury Statement, Table 8, line ${f.rows[0][0]} (${f.rows[0][1]}), investments held at the close of ${named(f.date)} · statement dated ${f.date} · `)) problems.push(`${where(x)}: the bar of ${E.fiscal_year} says “${src.slice(0, 200)}”`);
      if (hrefs(bar.sheet.src).join() !== [f.verify_url, f.raw_path].join()) problems.push(`${where(x)}: the bar of ${E.fiscal_year} links ${hrefs(bar.sheet.src)}`);
      if (cents(bar.sheet.value) !== cents(f.value)) problems.push(`${where(x)}: the pop-up of ${E.fiscal_year} is not its bar`);
      // Pointing at it gives what the fund took in and paid out that year.
      const tip = bar.tip.join(' | ');
      if (!tip.includes(`took in ${money(D.in.value)}, paid out ${money(D.out.value)}`) || !tip.startsWith(`${E.fiscal_year}${E.complete ? '' : ' so far'}: held at the close of ${named(f.date)}`) || bar.tip[1] !== money(f.value)) problems.push(`${where(x)}: the tooltip of ${E.fiscal_year} is “${tip}”`);
    });
    const missing = order.filter((E) => !E.funds[x.fund.key]?.held_end);
    if (missing.length ? !missing.every((E) => m.missing?.includes(named(E.record_date))) : m.missing !== null) problems.push(`${where(x)}: the note on years without holdings is “${m.missing}”`);
    if (!m.when.includes(String(order.find((E) => E.complete).fiscal_year))) problems.push(`${where(x)}: the chart is for “${m.when}”`);
  }
  none(problems, 'the chart');
});

/** What is wrong with the chart's geometry at one width: bars outside the plot or out of order, labels that overlap or leave the chart. */
function geometry(m, width) {
  const problems = [], c = holdingsChart(m, width), at = `${width}`;
  const LABEL = Number(/\.trustchart text \{[^}]*font-size: (\d+)px/.exec(css)[1]), widthOf = (s) => s.length * 0.63 * LABEL;
  if (c.width > Math.max(340, width) - 32 + 0.5) problems.push(`${at}: the chart is ${c.width} wide`);
  if (c.height !== (Math.max(340, width) < 760 ? 220 : 260)) problems.push(`${at}: the chart is ${c.height} high`);
  const zero = c.grid.find((g) => g.zero);
  if (!zero) problems.push(`${at}: no line at $0`);
  m.bars.forEach((b, i) => {
    const r = c.bars[i];
    if ((b.value === null) !== (r === null)) problems.push(`${at}: ${b.fy} is ${r ? 'drawn without' : 'not drawn with'} holdings`);
    if (!r) return;
    if (!(r.x >= c.left - 1e-6 && r.x + r.width <= c.right + 1e-6 && r.y >= c.top - 1e-6 && r.y + r.height <= c.bottom + 1e-6)) problems.push(`${at}: the bar of ${b.fy} leaves the plot`);
    if (Math.abs((b.value >= 0 ? r.y + r.height : r.y) - zero.y) > 1e-6) problems.push(`${at}: the bar of ${b.fy} does not stand on $0`);
    if (!(r.band.x <= r.x && r.band.x + r.band.width >= r.x + r.width)) problems.push(`${at}: the band of ${b.fy} does not hold its bar`);
    if (i && c.bars[i - 1] && r.x <= c.bars[i - 1].x + c.bars[i - 1].width) problems.push(`${at}: ${b.fy} overlaps the bar before it`);
    if (r.selected !== (i === m.selected) || r.faint !== !b.complete) problems.push(`${at}: the bar of ${b.fy} is drawn as ${r.selected ? 'selected' : 'not selected'}, ${r.faint ? 'faint' : 'solid'}`);
  });
  // A larger amount is never a shorter bar.
  const drawn = m.bars.map((b, i) => [b.value, c.bars[i]?.height]).filter(([v]) => v !== null).sort((a, b) => a[0] - b[0]);
  drawn.forEach(([, h], i) => { if (i && h < drawn[i - 1][1] - 1e-9) problems.push(`${at}: a larger amount is drawn shorter`); });
  // The years under the bars, inside the chart and never overlapping; the newest always has one.
  c.labels.forEach((l, i) => {
    if (Math.abs(l.x - c.x(m.bars.findIndex((b) => String(b.fy) === l.text))) > 1e-6) problems.push(`${at}: the label ${l.text} is not under its bar`);
    if (l.x - widthOf(l.text) / 2 < 0 || l.x + widthOf(l.text) / 2 > c.width) problems.push(`${at}: the label ${l.text} leaves the chart`);
    if (i && l.x - c.labels[i - 1].x < widthOf(l.text) / 2 + widthOf(c.labels[i - 1].text) / 2 + 4) problems.push(`${at}: the labels ${c.labels[i - 1].text} and ${l.text} overlap`);
  });
  if (c.labels.at(-1)?.text !== String(m.bars.at(-1).fy)) problems.push(`${at}: the newest year has no label`);
  // The amounts up the side fit the left margin, reach above every bar, and are round.
  for (const g of c.grid) if (c.left - 6 - widthOf(g.text) < 0) problems.push(`${at}: the label ${g.text} leaves the chart`);
  if (Math.min(...c.grid.map((g) => g.y)) > Math.min(...c.bars.filter(Boolean).map((r) => r.y)) + 1e-6) problems.push(`${at}: a bar is above the highest gridline`);
  // The pointer picks the nearest bar.
  for (let px = 0; px <= c.width; px += 1) { const i = c.at(px); if (m.bars.some((_, k) => Math.abs(c.x(k) - px) < Math.abs(c.x(i) - px) - 1e-6)) { problems.push(`${at}: at ${px} the pointer picks ${i}`); break; } }
  return problems;
}

test('the chart at 340, 390, 760, 1280 and 1440 pixels: every bar inside the plot and on $0, years that never overlap, 220 high on a phone', (t) => {
  if (!T) return t.skip('there is no trust-funds.json');
  const problems = [];
  for (const fund of T.funds) {
    const m = walk.find((x) => x.fund.key === fund.key).model.chart;
    for (const width of [340, 390, 760, 1280, 1440]) problems.push(...geometry(m, width).map((p) => `${fund.key} ${p}`));
  }
  none(problems, 'the chart');
  // As wide as the section's column: at most 1280 less side margins of 3% of the page, between 16 and 44 pixels.
  assert.deepEqual([390, 760, 1440].map((w) => holdingsLayout(w).width), [358, 714, 1194]);
});

test('each fund is drawn in its program\'s colour in the diagram: Social Security\'s funds as Social Security, Medicare\'s as Medicare', (t) => {
  if (!T) return t.skip('there is no trust-funds.json');
  for (const x of walk) {
    const program = /^Social Security/.test(x.fund.label) ? 'function.social_security' : /^Medicare/.test(x.fund.label) ? 'function.medicare' : null;
    assert.ok(program, `${x.fund.label} is neither Social Security nor Medicare`);
    assert.equal(x.model.chart.color, colorOf(program), where(x));
    // The fund's own figures; the difference between two of them is OpenGov's and is grey, as other amounts it works out are.
    for (const s of sheetsIn(x.model).filter((s) => /^(Social Security|Medicare) /.test(s.label))) assert.equal(s.color, /against the change/.test(s.label) ? '#8a93a1' : colorOf(program), `${where(x)} / ${s.label}`);
  }
});

test('the notes: what money in counts, that amounts are dollars of each year, and the Trustees\' reports, linked, with no date', (t) => {
  if (!T) return t.skip('there is no trust-funds.json');
  for (const x of walk) {
    assert.equal(x.model.caption, `${MONEY_IN} ${DOLLARS}`);
    assert.deepEqual(hrefs(x.model.trustees), TRUSTEES.map(([href]) => href));
    assert.doesNotMatch(textOf(x.model.trustees), /\b(19|20)\d\d\b|January|February|March|April|May|June|July|August|September|October|November|December/, 'the Trustees sentence prints a date');
  }
  assert.deepEqual(TRUSTEES.map(([href]) => href), ['https://www.ssa.gov/oact/TR/', 'https://www.cms.gov/oact/tr']);
  assert.match(MONEY_IN, /^Money in counts everything Table 8 credits to the fund, including interest on its Treasury securities and money moved to it from other government accounts\.$/);
  assert.equal(DOLLARS, 'Amounts are in dollars of each year.');
});

test('every pop-up of the section gives its amount exactly, links its request and the saved file; "calculated" always says by whom; no Table 8 figure is called money paid out or collected', (t) => {
  if (!T) return t.skip('there is no trust-funds.json');
  const problems = [];
  let n = 0;
  for (const x of walk) {
    for (const s of [...sheetsIn(x.model), ...x.model.chart.bars.map((b) => b.sheet).filter(Boolean)]) {
      n++;
      const src = textOf(s.src), at = `${where(x)} / ${s.label}`;
      if (!src.startsWith(`Exactly ${exact(s.value)}`)) problems.push(`${at}: “${src.slice(0, 120)}”`);
      if (!hrefs(s.src).some((h) => /^https:\/\/api\.fiscaldata\.treasury\.gov\//.test(h))) problems.push(`${at}: no request`);
      if (!hrefs(s.src).some((h) => /^data\/raw\/mts_table_[85]\//.test(h)) && /Table 8/.test(src)) problems.push(`${at}: no saved file`);
      if (/calculated/.test(src) !== /calculated by OpenGov: /.test(src)) problems.push(`${at}: “calculated” without saying by whom`);
      if (/Table 8/.test(src) && /money paid out|money collected/.test(src)) problems.push(`${at}: a Table 8 figure is called money paid out or collected`);
    }
  }
  assert.ok(n > 0);
  none(problems, 'the pop-ups of the trust funds section');
});

// ---- Made-up years -------------------------------------------------------------------------------

const B = 1e9;
const row = (field, value, more = {}) => ({ id: `trust.oasi.${field}`, label: `Label of ${field}`, value, prior: null, src: 'mts_table_8', date: '2030-09-30', field, calc: 'row', rows: [['8', 'Federal Old-Age and Survivors Insurance', String(value)]], verify_url: `https://api.fiscaldata.treasury.gov/made-up/${field}`, raw_path: 'data/raw/mts_table_8/2030-09-30.json', ...more });
/** A file with one fund (OASI) and the year 2030: $1,000B in, $1,200B out, $200B more out than in; holdings from $2,500B to $2,299B, $1B further than that. */
function madeUp() {
  const funds = { in: row('fytd_rcpt_amt', 1000 * B), out: row('fytd_outly_amt', 1200 * B), excess: row('fytd_excess_amt', -200 * B), held_start: row('begin_year_acct_bal_amt', 2500 * B), held_end: row('close_month_acct_bal_amt', 2299 * B) };
  const year = { fiscal_year: 2030, complete: true, record_date: '2030-09-30', period: 'October 2029 to September 2030', raw_path: 'data/raw/mts_table_8/2030-09-30.json', funds: { oasi: funds }, totals: {} };
  const T = { source: 'mts_table_8', funds: [{ key: 'oasi', label: 'Social Security retirement', short: 'Retirement', table5: ['agency.ssa.oasi'] }], years: [year] };
  const file = { fiscal_year: 2030, complete: true, record_date: '2030-09-30', period: year.period, figures: { 'agency.ssa.oasi': { id: 'agency.ssa.oasi', label: 'OASI Trust Fund', value: 1200 * B, prior: null, src: 'mts_table_5', date: '2030-09-30', field: 'current_fytd_net_outly_amt', calc: 'row', rows: [['669', 'Total--OASI Trust Fund', '1200000000000']], verify_url: 'https://api.fiscaldata.treasury.gov/made-up/t5', raw_path: 'data/raw/mts_table_5/2030-09-30.json' } }, validations: [] };
  return { T, E: year, D: funds, file, fund: T.funds[0] };
}
const lead = (m) => m.lead.map(textOf);

test('made-up year: the lead gives in, out and Table 8\'s excess, then the change in holdings apart, then how far apart they are', () => {
  const { T, file } = madeUp();
  const m = trustView(file, T, 'oasi');
  assert.deepEqual(lead(m), [
    'The Social Security retirement fund took in $1.00T in fiscal year 2030 and paid out $1.20T, $200B more than it took in.',
    'Its holdings of Treasury securities fell by $201B, from $2.50T at the start of the fiscal year to $2.30T at the close of September 2030.',
    "The two figures differ by $1.00B; Treasury's table does not explain the difference.",
  ]);
  assert.deepEqual(m.notes, [], 'a note on Table 5 where its one line is the outlays');
  const [, , e] = amountsOf(m.lead[0]), [c] = amountsOf(m.lead[1]), [d] = amountsOf(m.lead[2]);
  assert.equal(e.sheet.label, 'Social Security retirement fund: money in minus money out');
  assert.equal(textOf(e.sheet.src), 'Exactly −$200,000,000,000.00 · U.S. Treasury, Monthly Treasury Statement, Table 8, line 8 (Federal Old-Age and Survivors Insurance), receipts minus outlays (the excess) over October 2029 to September 2030 · statement dated 2030-09-30 · see the published row ↗ · see the saved data ↗');
  assert.equal(textOf(c.sheet.src), 'Exactly −$201,000,000,000.00 · calculated by OpenGov: held at the close of September 2030, $2,299,000,000,000.00, minus held at the start of the fiscal year, $2,500,000,000,000.00 · U.S. Treasury, Monthly Treasury Statement, Table 8, line 8 (Federal Old-Age and Survivors Insurance), October 2029 to September 2030 · statement dated 2030-09-30 · see the holdings at the close ↗ · see the holdings at the start ↗ · see the saved data ↗');
  assert.equal(textOf(d.sheet.src).split(' · U.S. Treasury')[0], 'Exactly $1,000,000,000.00 · calculated by OpenGov: the difference between money in minus money out, −$200,000,000,000.00, and the change in holdings, −$201,000,000,000.00 ($2,299,000,000,000.00 at the close of September 2030 less $2,500,000,000,000.00 at the start of the fiscal year)');
  assert.deepEqual(hrefs(d.sheet.src), ['https://api.fiscaldata.treasury.gov/made-up/fytd_excess_amt', 'https://api.fiscaldata.treasury.gov/made-up/close_month_acct_bal_amt', 'https://api.fiscaldata.treasury.gov/made-up/begin_year_acct_bal_amt', 'data/raw/mts_table_8/2030-09-30.json']);
  // The bar's pop-up: the exact amount, its request, the saved file, and the move since the start of the year.
  const bar = m.chart.bars[0];
  assert.deepEqual([bar.sheet.label, bar.sheet.ch], ['Social Security retirement fund: Treasury securities held at the close of September 2030', '▼ 8.0% vs the start of the fiscal year']);
  assert.deepEqual(hrefs(bar.sheet.src), ['https://api.fiscaldata.treasury.gov/made-up/close_month_acct_bal_amt', 'data/raw/mts_table_8/2030-09-30.json']);
  assert.deepEqual(bar.tip, ['2030: held at the close of September 2030', '$2.30T', 'took in $1.00T, paid out $1.20T · click for the source']);
  assert.equal(m.chart.when, 'close of September, 2030');
  assert.equal(m.chart.legend, null);
  assert.equal(m.chart.missing, null);
});

test('made-up year: holdings that moved by the excess give no difference sentence; amounts that round alike are given in full; opposite moves say so', () => {
  const same = madeUp();
  same.D.held_end.value = 2300 * B;
  assert.equal(trustView(same.file, same.T, 'oasi').lead.length, 2, 'a difference sentence where the two are equal');
  // $200.4B against $200.3B: both print "$200B", so both are given in full.
  const close = madeUp();
  close.D.excess.value = -200.4 * B; close.D.out.value = 1200.4 * B; close.D.held_end.value = 2299.7 * B;
  const words = lead(trustView(close.file, close.T, 'oasi'));
  assert.match(words[0], /, \$200,400,000,000\.00 more than it took in\.$/);
  assert.match(words[1], /fell by \$200,300,000,000\.00, from/);
  assert.equal(words[2], "The two figures differ by $100M; Treasury's table does not explain the difference.");
  // More in than out, while the holdings fell.
  const crossed = madeUp();
  Object.assign(crossed.D.excess, { value: 50 * B }); crossed.D.out.value = 950 * B;
  const across = lead(trustView(crossed.file, crossed.T, 'oasi'));
  assert.equal(across[0], 'The Social Security retirement fund took in $1.00T in fiscal year 2030 and paid out $950B, $50.0B less than it took in.');
  assert.equal(across[2], "The fund took in more than it paid out, yet its holdings fell: the two figures differ by $251B, and Treasury's table does not explain the difference.");
  // Holdings at the start and the close that both print "$2.50T" are given in full.
  const near = madeUp();
  near.D.held_end.value = 2499 * B;
  assert.match(lead(trustView(near.file, near.T, 'oasi'))[1], /^Its holdings of Treasury securities fell by \$1\.00B, from \$2,500,000,000,000\.00 at the start of the fiscal year to \$2,499,000,000,000\.00 at the close of September 2030\.$/);
  // Holdings that did not move.
  const still = madeUp();
  still.D.held_end.value = 2500 * B;
  assert.equal(lead(trustView(still.file, still.T, 'oasi'))[1], 'Its holdings of Treasury securities did not change: $2.50T at the start of the fiscal year and $2.50T at the close of September 2030.');
});

test('made-up year in progress: so far, through its month, and the close of that month', () => {
  const now = madeUp();
  Object.assign(now.E, { complete: false, record_date: '2030-10-31', period: 'October 2030 only', fiscal_year: 2031 });
  for (const f of Object.values(now.D)) f.date = '2030-10-31';
  Object.assign(now.file, { fiscal_year: 2031, complete: false, record_date: '2030-10-31' });
  const m = trustView(now.file, now.T, 'oasi');
  assert.equal(lead(m)[0], 'The Social Security retirement fund took in $1.00T so far in fiscal year 2031, through October 2030, and paid out $1.20T, $200B more than it took in.');
  assert.match(lead(m)[1], /to \$2\.30T at the close of October 2030\.$/);
  assert.equal(m.chart.when, '2031 so far: close of October 2030');
  assert.deepEqual(m.chart.legend.map((l) => [l.label, l.faint]), [['At the end of the fiscal year', false], ['2031 so far, at the close of October 2030', true]]);
  assert.equal(m.chart.bars[0].tip[0], '2031 so far: held at the close of October 2030');
  assert.match(amountsOf(m.lead[1])[2].sheet.desc, /the newest month of fiscal year 2031 in the statement/);
});

test('made-up year: Table 8\'s excess not equal to in − out is said in a note; a missing excess is worked out and says so; missing amounts are named, not printed', () => {
  const off = madeUp();
  off.D.excess.value = -199.99 * B;
  const m = trustView(off.file, off.T, 'oasi');
  assert.equal(cents(amountsOf(m.lead[0])[2].sheet.value), cents(-199.99 * B), 'the lead does not give Table 8\'s own figure');
  assert.deepEqual(m.notes.map(textOf), ['Table 8 gives money in minus money out as −$199,990,000,000.00, $10,000,000.00 more than money in less money out, −$200,000,000,000.00. The lead gives Table 8\'s figure.']);
  const gone = madeUp();
  delete gone.D.excess;
  const e = amountsOf(trustView(gone.file, gone.T, 'oasi').lead[0])[2].sheet;
  assert.equal(e.value, -200 * B);
  assert.equal(textOf(e.src).split(' · U.S. Treasury')[0], 'Exactly −$200,000,000,000.00 · calculated by OpenGov: money in, $1,000,000,000,000.00, minus money out, $1,200,000,000,000.00');
  assert.deepEqual(hrefs(e.src), ['https://api.fiscaldata.treasury.gov/made-up/fytd_rcpt_amt', 'https://api.fiscaldata.treasury.gov/made-up/fytd_outly_amt', 'data/raw/mts_table_8/2030-09-30.json']);
  const noIn = madeUp();
  delete noIn.D.in;
  assert.equal(lead(trustView(noIn.file, noIn.T, 'oasi'))[0], 'The Social Security retirement fund paid out $1.20T in fiscal year 2030. Table 8 gives no amount for what it took in, but gives money in minus money out as −$200B.');
  const noHeld = madeUp();
  delete noHeld.D.held_start; delete noHeld.D.held_end;
  const h = trustView(noHeld.file, noHeld.T, 'oasi');
  assert.deepEqual(lead(h).slice(1), ['Table 8 gives no amount for the Treasury securities the fund held, at the start of the fiscal year or at the close of September 2030.']);
  assert.equal(h.chart.bars[0].value, null);
  assert.equal(h.chart.missing, "Table 8 gives no amount for this fund's holdings at the close of September 2030.");
  assert.equal(holdingsChart(h.chart, 390).bars[0], null);
  const halfHeld = madeUp();
  delete halfHeld.D.held_start;
  assert.deepEqual(lead(trustView(halfHeld.file, halfHeld.T, 'oasi')).slice(1), ['Its holdings of Treasury securities were $2.30T at the close of September 2030. Table 8 gives no amount for them at the start of the fiscal year.']);
  // A year the file does not have: the section says so, and the chart outlines nothing.
  const other = madeUp();
  const missing = trustView({ ...other.file, fiscal_year: 2031 }, other.T, 'oasi');
  assert.deepEqual(lead(missing), ['OpenGov has no Table 8 for fiscal year 2031, so it cannot say what the Social Security retirement fund took in, paid out or held that year.']);
  assert.equal(missing.chart.selected, null);
  assert.deepEqual(sheetsIn(missing), []);
});

test('made-up hospital fund: Table 5\'s two lines are named, the gap to Table 8 is given in dollars only when there is one, and a missing line says nothing', () => {
  const { T, file, D } = madeUp();
  T.funds[0] = { key: 'hi', label: 'Medicare hospital', short: 'Hospital', table5: ['agency.cms.hi', 'agency.cms.hcfac'] };
  T.years[0].funds = { hi: D };
  const t5 = (id, label, value, line) => ({ id, label, value, prior: value - B, src: 'mts_table_5', date: '2030-09-30', field: 'current_fytd_net_outly_amt', calc: 'row', rows: [[line, label, String(value)]], verify_url: `https://api.fiscaldata.treasury.gov/made-up/${id}`, raw_path: 'data/raw/mts_table_5/2030-09-30.json' });
  file.figures = { 'agency.cms.hi': t5('agency.cms.hi', 'Federal Hospital Insurance Trust Fund', 1197 * B, '221'), 'agency.cms.hcfac': t5('agency.cms.hcfac', 'Health Care Fraud and Abuse Control', 3 * B, '222') };
  const m = trustView(file, T, 'hi');
  assert.deepEqual(m.notes.map(textOf), ['Table 8 counts the $3.00B Table 5 gives for “Health Care Fraud and Abuse Control” in what this fund paid out. By agency, the diagram lists that separately, as Table 5 does, from the $1.20T line “Federal Hospital Insurance Trust Fund”.']);
  assert.deepEqual(amountsOf(m.notes[0]).map((a) => [a.sheet.label, a.sheet.value, a.sheet.ch]), [['Health Care Fraud and Abuse Control', 3 * B, '▲ 50.0% vs last year'], ['Federal Hospital Insurance Trust Fund', 1197 * B, '▲ 0.1% vs last year']]);
  // A gap of $112,296.21, with the check that records it.
  file.figures['agency.cms.hi'].value = 1197 * B - 112296.21;
  file.validations = [{ check_id: 'cross_table.mts8.hi', name: 'Table 8 reports the same outlays for the Medicare hospital fund as Table 5', status: 'known' }];
  assert.match(textOf(trustView(file, T, 'hi').notes[0]), /\. The two lines of Table 5 add up to \$1,199,999,887,703\.79, \$112,296\.21 less than the \$1,200,000,000,000\.00 Table 8 gives as paid out\. OpenGov's check “Table 8 reports the same outlays for the Medicare hospital fund as Table 5” records the difference\.$/);
  // A line the year does not have: nothing is claimed.
  delete file.figures['agency.cms.hcfac'];
  assert.deepEqual(trustView(file, T, 'hi').notes, []);
  // One line that is not Table 8's outlays.
  const one = madeUp();
  one.file.figures['agency.ssa.oasi'].value = 1199 * B;
  // $1,199B and $1,200B both print "$1.20T", so both are given in full.
  assert.deepEqual(trustView(one.file, one.T, 'oasi').notes.map(textOf), ["Table 5 gives the fund's line, “OASI Trust Fund”, as $1,199,000,000,000.00, $1,000,000,000.00 less than the $1,200,000,000,000.00 Table 8 gives as paid out."]);
});

test('made-up chart: round gridlines, short amounts up the side, and a fund too small for trillions', () => {
  assert.equal(gridStep(2.82e12), 1e12);
  assert.equal(gridStep(252.9e9), 1e11);
  assert.equal(gridStep(170e9), 5e10);
  assert.equal(gridStep(7e9), 2e9);
  assert.equal(gridStep(0), 1);
  assert.deepEqual([0, 5e10, 1e11, 1.5e12, 3e12, 2e7, -1e9].map(axisMoney), ['$0', '$50B', '$100B', '$1.5T', '$3T', '$20M', '−$1B']);
  const { T, file, D } = madeUp();
  for (const f of Object.values(D)) f.value /= 1000;
  const c = holdingsChart(trustView(file, T, 'oasi').chart, 1440);
  assert.deepEqual(c.grid.map((g) => g.text), ['$0', '$1B', '$2B', '$3B']);
  assert.deepEqual(holdingsModel(T, T.funds[0], 2029).selected, null);
});
