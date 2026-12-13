// The trust funds section, checked as a reader would see it. This runs the section's own view code (web/trust-views.js)
// over every year and every fund of data/export/trust-funds.json, and over made-up years for the cases the saved data
// may not hold: Table 8's figure for money in minus money out differing from money in less money out, or missing; a
// fund with no money in, or no holdings; holdings that moved by exactly the excess, or not at all; a year the file does
// not have. What must hold:
//   - the fund cards: each fund's holdings at the close of the year on show, and a bar a year of its year-end holdings;
//   - the tiles: money in, money out and Table 8's money in minus money out, which equals money in less money out (and a
//     tag says by how much where it does not); behind In's ⓘ, what money in counts;
//   - the holdings row: start → close, and the change, labelled calculated, naming both, with each request;
//   - the excess and the change are two amounts, each named, never one; a tag gives how far apart they are exactly when they differ;
//   - a year in progress says "so far" and through which month, in view;
//   - the hospital fund's tag on money out gives, in dollars, how far it is from Table 5's line, and the lines behind it;
//   - the chart has a bar for every year with holdings, outlines the year on show, and every bar opens a pop-up with the
//     exact amount, its request and the saved file; pointing at a bar gives money in and money out; years with no
//     holdings are a tag in view;
//   - amounts are in dollars of each year, and the Trustees' reports are linked, with no date.
// Every tag keeps its rule (web/info.js RULES) and names the dollar amounts its note gives.
// That index.html prints all this, and opens every pop-up, is checked in test/site-page.test.mjs.
// Nothing here expects a particular amount, date or count from the saved data, which is refreshed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { trustView, trustTiles, holdingsRow, table5Tag, holdingsModel, holdingsChart, holdingsLayout, gridStep, axisMoney, sheetsIn, tagsIn, MONEY_IN, DOLLARS, TRUSTEES } from '../web/trust-views.js';
import { checkTag, bodyText } from '../web/info.js';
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
/** The dollar amounts a tag's words give, and whether its note gives each: as printed, or in full ($1,580,685,783,033.83 is the $1.58T of a tag). */
const tagAmounts = (t) => [...t.words.matchAll(/−?\$\d[\d,]*(\.\d+)?[KMBT]?/g)].map((m) => m[0].replace(/^−/, ''));
const noteGives = (t, a) => { const body = bodyText(t.body).replace(/−/g, ''); return body.includes(a) || [...body.matchAll(/\$[\d,]+\.\d\d/g)].some((m) => money(Number(m[0].replace(/[$,]/g, ''))) === a); };
/** What is wrong with a tag: its rule, an empty note, an amount in its words its note does not give. */
const tagWrong = (t) => [checkTag(t), ...tagAmounts(t).filter((a) => !noteGives(t, a)).map((a) => `“${t.words}” gives ${a}, its note does not: ${bodyText(t.body)}`)].filter(Boolean);
const hrefs = (parts) => (parts ?? []).filter((x) => typeof x !== 'string').map((x) => x.attrs.href);
const amountsOf = (parts) => (parts ?? []).filter((x) => typeof x !== 'string' && 'sheet' in x);
const none = (problems, what) => assert.equal(problems.length, 0, `${what}: ${problems.length} problems.\n  ${problems.slice(0, 8).join('\n  ')}`);
/** Two amounts as the section prints them side by side: short, or both in full when they round alike but differ. */
const pair = (a, b) => (money(a) === money(b) && cents(a) !== cents(b) ? exact : money);
/** "2025-09-30" as "September 2025", worked out here apart from the site's own formatting. */
const named = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
/** Where the next year's statement gives what a fund held at the start of that year (what it held as year `E` closed), the sentence that says so, or null. */
const nextStart = (E, fund, T0 = T) => { const N = T0.years.find((y) => y.fiscal_year === E.fiscal_year + 1), s = N?.funds?.[fund.key]?.held_start; return s ? `The ${named(N.record_date)} statement gives ${money(s.value)} at the start of fiscal year ${N.fiscal_year}.` : null; };
/** What the holdings row says for a year whose statement prints no holdings for the fund. */
const noneWords = (E, fund, T0 = T) => [`Table 8 of the ${named(E.record_date)} statement prints no holdings for this fund.`, nextStart(E, fund, T0)].filter(Boolean).join(' ');

const index = read('index.json');
const T = fileOf(index, 'trust_funds') ? read(fileOf(index, 'trust_funds')) : null;
const files = new Map(index.fiscal_years.map((y) => [y.fiscal_year, read(`fiscal-years/${y.fiscal_year}.json`)]));
/** Every year of the file with every fund: the year's own file, its entry in trust-funds.json, the fund, and the view. */
const walk = T ? T.years.flatMap((E) => T.funds.map((fund) => { const year = files.get(E.fiscal_year); return { year, E, fund, D: E.funds[fund.key] ?? {}, model: year ? trustView(year, T, fund.key) : null }; })).filter((x) => x.year) : [];
const where = (x) => `${x.E.fiscal_year} ${x.fund.key}`;
const where0 = where;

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

test('the fund cards: in the order of the file, each with what it held at the close of the year on show, and a bar a year of what it held at each year-end, the year in progress marked', (t) => {
  if (!T) return t.skip('there is no trust-funds.json');
  const problems = [];
  const order = [...T.years].sort((a, b) => a.fiscal_year - b.fiscal_year);
  for (const x of walk) {
    for (const [k, card] of x.model.funds.entries()) {
      const f = T.funds[k], held = x.E.funds[f.key]?.held_end ?? null, where = `${where0(x)} / ${f.key}`;
      if (card.key !== f.key || card.held !== (held ? held.value : null)) problems.push(`${where}: the card holds ${card.held}`);
      const want = held ? `${money(held.value)} held${x.E.complete ? '' : `, ${named(held.date).slice(0, 3)} ${Number(held.date.slice(8))}`}` : '—';
      if (card.words !== want) problems.push(`${where}: “${card.words}”, should be “${want}”`);
      if (!card.name.startsWith(`${f.label}: `) || (held && !card.name.includes(`${money(held.value)} in Treasury securities at the close of ${named(held.date)}`))) problems.push(`${where}: the card is named “${card.name}”`);
      // Its bars: every year of the file, oldest first, each the year's holdings at its close; the year on show marked; the year in progress not finished.
      const bars = card.spark.map((p) => [p.fy, p.value, p.complete, p.on]);
      const wantBars = order.map((E) => [E.fiscal_year, E.funds[f.key]?.held_end?.value ?? null, E.complete, E.fiscal_year === x.E.fiscal_year]);
      if (JSON.stringify(bars) !== JSON.stringify(wantBars)) problems.push(`${where}: the card's bars are ${JSON.stringify(bars)}`);
    }
  }
  none(problems, 'the fund cards');
});

test('the tiles: what the fund took in and paid out, and Table 8\'s money in minus money out, which equals in − out to the cent; what money in counts is behind In\'s ⓘ', (t) => {
  if (!T) return t.skip('there is no trust-funds.json');
  const problems = [];
  for (const x of walk) {
    const { D, model } = x, [i, o, e] = model.tiles ?? [];
    if (!D.in || !D.out || !D.excess) { problems.push(`${where(x)}: the saved data lacks money in, out or the excess; the made-up tests cover that`); continue; }
    if (cents(D.excess.value) !== cents(D.in.value) - cents(D.out.value)) problems.push(`${where(x)}: Table 8's excess is not in − out`);
    if (JSON.stringify([i?.key, i?.label, o?.key, o?.label, e?.key, e?.label]) !== JSON.stringify(['in', 'In', 'out', 'Out', 'excess', 'In − out (Table 8)'])) { problems.push(`${where(x)}: the tiles are ${JSON.stringify(model.tiles?.map((z) => z.label))}`); continue; }
    if (cents(i.amount.sheet.value) !== cents(D.in.value) || i.amount.text !== money(D.in.value)) problems.push(`${where(x)}: In is ${i.amount.text}`);
    if (cents(o.amount.sheet.value) !== cents(D.out.value) || o.amount.text !== money(D.out.value)) problems.push(`${where(x)}: Out is ${o.amount.text}`);
    if (cents(e.amount.sheet.value) !== cents(D.excess.value) || e.amount.text !== money(D.excess.value) || !/money in minus money out$/.test(e.amount.sheet.label)) problems.push(`${where(x)}: In − out is ${e.amount.text}, “${e.amount.sheet.label}”`);
    if (i.info !== MONEY_IN || o.info || e.info) problems.push(`${where(x)}: the tiles' ⓘ are ${JSON.stringify(model.tiles.map((z) => z.info))}`);
    if (e.tags.length) problems.push(`${where(x)}: Table 8's excess is in − out, and a tag says “${e.tags[0].words}”`);
    // A year in progress: a tag in view says so far, through which month.
    const late = model.late;
    if (x.E.complete ? late : !late || late.rule !== 'late' || late.words !== `FY${x.E.fiscal_year} so far, through ${named(x.E.record_date).slice(0, 3)} ${x.E.record_date.slice(0, 4)}` || !bodyText(late.body).includes(`so far in fiscal year ${x.E.fiscal_year}, through ${named(x.E.record_date)}`)) problems.push(`${where(x)}: the year in progress tag is ${JSON.stringify(late)}`);
  }
  none(problems, 'the tiles');
});

test('the holdings row: start → close, and the change, held at the close less held at the start, labelled calculated, naming both amounts with each request; a fund with no holdings says so', (t) => {
  if (!T) return t.skip('there is no trust-funds.json');
  const problems = [];
  let without = 0;
  for (const x of walk) {
    const { D, E, model } = x, row = model.holdings, words = textOf(row.parts);
    if (!D.held_start || !D.held_end) {
      without++;
      if (!D.held_start && !D.held_end && words !== noneWords(E, x.fund)) problems.push(`${where(x)}: “${words}”, should be “${noneWords(E, x.fund)}”`);
      if (row.tags.length) problems.push(`${where(x)}: a tag compares holdings it does not have`);
      continue;
    }
    const c = (cents(D.held_end.value) - cents(D.held_start.value)) / 100;
    const [start, end, change] = amountsOf(row.parts);
    if (cents(change.sheet.value) !== cents(c) || cents(start.sheet.value) !== cents(D.held_start.value) || cents(end.sheet.value) !== cents(D.held_end.value)) problems.push(`${where(x)}: the amounts are not the start, the close and the change`);
    const show = pair(Math.abs(D.excess.value), Math.abs(c)), both = pair(D.held_start.value, D.held_end.value);
    const want = `Holdings ${both(D.held_start.value)} → ${both(D.held_end.value)} · ${c > 0 ? '+' : ''}${show(c)} (calculated)`;
    if (words !== want) problems.push(`${where(x)}: “${words}”, should be “${want}”`);
    // The change is OpenGov's: it says so, gives both published amounts, and links both and the saved file.
    const src = textOf(change.sheet.src);
    if (!src.startsWith(`Exactly ${exact(c)} · calculated by OpenGov: held at the close of ${named(D.held_end.date)}, ${exact(D.held_end.value)}, minus held at the start of the fiscal year, ${exact(D.held_start.value)} · `)) problems.push(`${where(x)}: “${src.slice(0, 200)}”`);
    for (const url of [D.held_end.verify_url, D.held_start.verify_url, D.held_end.raw_path]) if (!hrefs(change.sheet.src).includes(url)) problems.push(`${where(x)}: the change does not link ${url}`);
    if (!/change in its holdings/.test(change.sheet.label)) problems.push(`${where(x)}: the change's pop-up is “${change.sheet.label}”`);
    if (!E.complete && !end.sheet.label.includes(named(E.record_date))) problems.push(`${where(x)}: a year in progress does not name its month`);
  }
  none(problems, `the holdings row (${without} fund-years without)`);
});

test('the two figures are never one: Table 8\'s in − out (a tile) and the change in holdings (the holdings row) are each their own amount, named; a tag gives how far apart they are, in dollars, exactly when they differ', (t) => {
  if (!T) return t.skip('there is no trust-funds.json');
  const problems = [];
  let differ = 0, crossed = 0;
  for (const x of walk) {
    const { D, model } = x;
    if (!D.held_start || !D.held_end) continue;
    const e = D.excess.value, c = (cents(D.held_end.value) - cents(D.held_start.value)) / 100, d = (cents(e) - cents(c)) / 100;
    const excess = model.tiles[2].amount, [, , change] = amountsOf(model.holdings.parts);
    if (excess.sheet === change.sheet || /holdings/.test(excess.sheet.label) || /money in minus money out/.test(change.sheet.label)) problems.push(`${where(x)}: the excess and the change share a pop-up or a name`);
    const tag = model.holdings.tags[0];
    if (d === 0) { if (tag) problems.push(`${where(x)}: “${tag.words}”, but the two are equal`); continue; }
    differ++;
    if (!tag) { problems.push(`${where(x)}: the two differ by ${d} and nothing says so`); continue; }
    problems.push(...tagWrong(tag).map((w) => `${where(x)}: ${w}`));
    if (tag.rule !== 'gap' || tag.words !== `≠ in − out by ${money(Math.abs(d))}`) problems.push(`${where(x)}: the tag is “${tag.words}”`);
    const [gap] = amountsOf(tag.body), body = textOf(tag.body);
    if (cents(gap.sheet.value) !== Math.abs(cents(d)) || gap.text !== money(Math.abs(d))) problems.push(`${where(x)}: the difference is ${gap.text}, should be ${money(Math.abs(d))}`);
    const across = (e > 0 && c < 0) || (e < 0 && c > 0);
    if (across) crossed++;
    if (!body.includes("Treasury's table does not explain the difference") || !/money in minus money out \(/i.test(body) || !body.includes('the change in holdings (')) problems.push(`${where(x)}: “${body}”`);
    if (across !== /yet its holdings (fell|rose)/.test(body)) problems.push(`${where(x)}: “${body}” and the two figures ${across ? '' : 'do not '}move in opposite directions`);
    // Its pop-up: calculated, from both figures, with every request.
    const src = textOf(gap.sheet.src);
    if (!src.startsWith(`Exactly ${exact(Math.abs(d))} · calculated by OpenGov: `) || !src.includes(exact(e)) || !src.includes(exact(c))) problems.push(`${where(x)}: “${src.slice(0, 220)}”`);
    for (const url of [D.excess.verify_url, D.held_end.verify_url, D.held_start.verify_url]) if (!hrefs(gap.sheet.src).includes(url)) problems.push(`${where(x)}: the difference does not link ${url}`);
  }
  none(problems, `the two figures (${differ} fund-years differ, ${crossed} with opposite signs)`);
});

test('the tag on money out: where Table 8\'s figure is not the fund\'s own line of Table 5, it gives in dollars how far apart they are, with each line of Table 5 opening its own pop-up and any gap to the lines together given in dollars', (t) => {
  if (!T) return t.skip('there is no trust-funds.json');
  const problems = [];
  let tagged = 0, gaps = 0;
  for (const x of walk) {
    const { year, D, fund, model } = x, F = year.figures, lines = fund.table5.map((id) => F[id]);
    const tag = model.tiles[1].tags[0] ?? null;
    if (lines.some((f) => !f)) { if (tag) problems.push(`${where(x)}: a tag on Table 5 without its lines`); continue; }
    const own = cents(D.out.value) - cents(lines[0].value), sum = lines.reduce((s, f) => s + cents(f.value), 0), gap = sum - cents(D.out.value);
    if (!own && !gap) { if (tag) problems.push(`${where(x)}: “${tag.words}”, with nothing to say`); continue; }
    if (!tag) { problems.push(`${where(x)}: Table 8's money out is ${own / 100} from Table 5's line and nothing says so`); continue; }
    tagged++;
    problems.push(...tagWrong(tag).map((w) => `${where(x)}: ${w}`));
    if (tag.rule !== 'gap' || tag.words !== `Out ≠ Table 5 by ${money(Math.abs(own || gap) / 100)}`) problems.push(`${where(x)}: the tag is “${tag.words}”`);
    const body = textOf(tag.body), amounts = amountsOf(tag.body);
    const extra = lines.slice(1).filter((f) => cents(f.value) !== 0);
    // The fund's own line, and those Table 8 counts with it, each as published, each opening its own pop-up.
    if (amounts.map((a) => cents(a.sheet.value)).join() !== [...(own ? [lines[0]] : []), ...extra].map((f) => cents(f.value)).join()) problems.push(`${where(x)}: the note's amounts are not Table 5's lines`);
    for (const a of amounts) { const f = lines.find((l) => cents(l.value) === cents(a.sheet.value)); if (!textOf(a.sheet.src).startsWith(`Exactly ${exact(f.value)}`) || !hrefs(a.sheet.src).includes(f.verify_url)) problems.push(`${where(x)}: the pop-up of ${f.id} is not its own`); }
    if (extra.length && !body.includes('in what this fund paid out; by agency, the diagram lists')) problems.push(`${where(x)}: “${body}”`);
    if (gap) {
      gaps++;
      const show = pair(sum / 100, D.out.value);
      const want = `${show(sum / 100)}, ${show(Math.abs(gap) / 100)} ${gap > 0 ? 'more' : 'less'} than the ${show(D.out.value)} Table 8 gives as paid out.`;
      if (lines.length > 1 && !body.includes(want)) problems.push(`${where(x)}: “${body}” does not say “${want}”`);
    } else if (/add up to/.test(body)) problems.push(`${where(x)}: a gap is given where there is none`);
  }
  // Only the hospital fund's lines are split in the saved data; every other fund's tile carries no tag.
  for (const x of walk) if (x.fund.table5.length === 1 && x.model.tiles[1].tags.length && cents(x.D.out.value) === cents(x.year.figures[x.fund.table5[0]]?.value ?? NaN)) problems.push(`${where(x)}: a tag on money out that equals its line`);
  none(problems, `the tag on money out (${tagged} fund-years tagged, ${gaps} with a gap to the lines together)`);
});

test('every tag of the section keeps its rule, has a note, and names only amounts its note gives', (t) => {
  if (!T) return t.skip('there is no trust-funds.json');
  const problems = [];
  let n = 0;
  for (const x of walk) for (const [id, tag] of tagsIn(x.model)) { n++; problems.push(...tagWrong(tag).map((w) => `${where(x)} ${id}: ${w}`)); }
  assert.ok(n > 0);
  none(problems, `the tags of the trust funds (${n})`);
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
    // The heading, the legend (the year in progress fainter, "so far", with its month) and the unit; behind the ⓘ which close each bar is.
    if (m.title !== 'Holdings at year-end' || m.unit !== 'Dollars of each year') problems.push(`${where(x)}: the chart is “${m.title}”, in “${m.unit}”`);
    const legend = m.legend.map((l) => [l.label, l.faint]), wantLegend = [['End of fiscal year', false], ...(now ? [[`${now.fiscal_year} so far (${named(now.record_date).slice(0, 3)})`, true]] : [])];
    if (JSON.stringify(legend) !== JSON.stringify(wantLegend)) problems.push(`${where(x)}: the legend is ${JSON.stringify(legend)}`);
    if (!m.background.includes('Table 8') || !m.background.includes(DOLLARS) || (now && !m.background.includes(`${now.fiscal_year} so far, at the close of ${named(now.record_date)}`))) problems.push(`${where(x)}: the chart's ⓘ says “${m.background}”`);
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
    // It says what each statement prints: none in its own, and the start of the next year where the next statement gives it.
    if (missing.length && !m.missing.startsWith(`Table 8 of the ${missing.map((E) => named(E.record_date)).join(', ').replace(/, ([^,]*)$/, ' and $1')} statement${missing.length > 1 ? 's' : ''} prints no holdings for this fund.`)) problems.push(`${where(x)}: the note on years without holdings is “${m.missing}”`);
    for (const E of missing) { const later = nextStart(E, x.fund); if (later && !m.missing.includes(later)) problems.push(`${where(x)}: the note does not say “${later}”: ${m.missing}`); }
    if (/no value is published|no amount/i.test(m.missing ?? '')) problems.push(`${where(x)}: the note says no value is published: ${m.missing}`);
    // Years with no holdings are not drawn, and a tag in view names them, with the sentence behind it.
    const absent = m.tags.find((g) => g.rule === 'absent');
    if (missing.length ? !absent || !missing.every((E) => absent.words.replace(/ not drawn$/, '').split(', ').some((w) => { const [a, b = a] = w.split('–').map(Number); return E.fiscal_year >= a && E.fiscal_year <= b; })) || bodyText(absent.body) !== m.missing : absent) problems.push(`${where(x)}: the years not drawn are ${missing.map((E) => E.fiscal_year)}, the tag ${JSON.stringify(absent)}`);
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

test('the words behind the notes: what money in counts (In\'s ⓘ), that amounts are dollars of each year (the chart), and the Trustees\' reports, named behind the chart\'s ⓘ and linked under it, with no date', (t) => {
  if (!T) return t.skip('there is no trust-funds.json');
  for (const x of walk) {
    assert.equal(x.model.tiles[0].info, MONEY_IN, where(x));
    assert.ok(x.model.chart.background.includes(DOLLARS) && x.model.chart.background.includes('Trustees publish their projections for each fund'), where(x));
    assert.deepEqual(hrefs(x.model.trustees), TRUSTEES.map(([href]) => href));
    assert.equal(textOf(x.model.trustees), "When a fund runs out: Trustees' reports, Social Security ↗ · Medicare ↗");
    assert.doesNotMatch(textOf(x.model.trustees), /\b(19|20)\d\d\b|January|February|March|April|May|June|July|August|September|October|November|December/, 'the Trustees line prints a date');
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
/** What the section prints for a made-up fund: its tiles ([label, amount]), its tags' words, and its holdings row. */
const shown = (m) => ({ tiles: m.tiles?.map((t) => [t.label, t.amount?.text ?? null]) ?? null, tags: tagsIn(m).map(([, g]) => g.words), holdings: m.holdings ? textOf(m.holdings.parts) : null });

test('made-up year: the tiles give in, out and Table 8\'s excess; the holdings row the change apart; a tag how far apart the two are', () => {
  const { T, file } = madeUp();
  const m = trustView(file, T, 'oasi');
  assert.deepEqual(shown(m), {
    tiles: [['In', '$1.00T'], ['Out', '$1.20T'], ['In − out (Table 8)', '−$200B']],
    tags: ['≠ in − out by $1.00B'],
    holdings: 'Holdings $2.50T → $2.30T · −$201B (calculated)',
  });
  assert.equal(m.late, null);
  assert.deepEqual(m.funds.map((f) => [f.key, f.words, f.pressed, f.spark.map((p) => [p.fy, p.value, p.on])]), [['oasi', '$2.30T held', true, [[2030, 2299 * B, true]]]]);
  const e = m.tiles[2].amount, [, , c] = amountsOf(m.holdings.parts), [d] = amountsOf(m.holdings.tags[0].body);
  assert.equal(e.sheet.label, 'Social Security retirement fund: money in minus money out');
  assert.equal(textOf(e.sheet.src), 'Exactly −$200,000,000,000.00 · U.S. Treasury, Monthly Treasury Statement, Table 8, line 8 (Federal Old-Age and Survivors Insurance), receipts minus outlays (the excess) over October 2029 to September 2030 · statement dated 2030-09-30 · see the published row ↗ · see the saved data ↗');
  assert.equal(textOf(c.sheet.src), 'Exactly −$201,000,000,000.00 · calculated by OpenGov: held at the close of September 2030, $2,299,000,000,000.00, minus held at the start of the fiscal year, $2,500,000,000,000.00 · U.S. Treasury, Monthly Treasury Statement, Table 8, line 8 (Federal Old-Age and Survivors Insurance), October 2029 to September 2030 · statement dated 2030-09-30 · see the holdings at the close ↗ · see the holdings at the start ↗ · see the saved data ↗');
  assert.equal(textOf(m.holdings.tags[0].body), "Money in minus money out (−$200B) and the change in holdings (−$201B) differ by $1.00B; Treasury's table does not explain the difference.");
  assert.equal(textOf(d.sheet.src).split(' · U.S. Treasury')[0], 'Exactly $1,000,000,000.00 · calculated by OpenGov: the difference between money in minus money out, −$200,000,000,000.00, and the change in holdings, −$201,000,000,000.00 ($2,299,000,000,000.00 at the close of September 2030 less $2,500,000,000,000.00 at the start of the fiscal year)');
  assert.deepEqual(hrefs(d.sheet.src), ['https://api.fiscaldata.treasury.gov/made-up/fytd_excess_amt', 'https://api.fiscaldata.treasury.gov/made-up/close_month_acct_bal_amt', 'https://api.fiscaldata.treasury.gov/made-up/begin_year_acct_bal_amt', 'data/raw/mts_table_8/2030-09-30.json']);
  // The pop-ups in the order drawn: the three tiles, then the holdings row's three, then the one in its tag's note.
  assert.deepEqual(sheetsIn(m).map((x) => x.value), [1000 * B, 1200 * B, -200 * B, 2500 * B, 2299 * B, -201 * B, 1 * B]);
  // The bar's pop-up: the exact amount, its request, the saved file, and the move since the start of the year.
  const bar = m.chart.bars[0];
  assert.deepEqual([bar.sheet.label, bar.sheet.ch], ['Social Security retirement fund: Treasury securities held at the close of September 2030', '▼ 8.0% vs the start of the fiscal year']);
  assert.deepEqual(hrefs(bar.sheet.src), ['https://api.fiscaldata.treasury.gov/made-up/close_month_acct_bal_amt', 'data/raw/mts_table_8/2030-09-30.json']);
  assert.deepEqual(bar.tip, ['2030: held at the close of September 2030', '$2.30T', 'took in $1.00T, paid out $1.20T · click for the source']);
  assert.equal(m.chart.when, 'close of September, 2030');
  assert.deepEqual(m.chart.legend, [{ label: 'End of fiscal year', faint: false }]);
  assert.deepEqual([m.chart.missing, m.chart.tags], [null, []]);
});

test('made-up year: holdings that moved by the excess give no tag; amounts that round alike are given in full; opposite moves say so', () => {
  const same = madeUp();
  same.D.held_end.value = 2300 * B;
  assert.deepEqual(trustView(same.file, same.T, 'oasi').holdings.tags, [], 'a tag where the two are equal');
  // $200.4B against $200.3B: both print "$200B", so both are given in full.
  const close = madeUp();
  close.D.excess.value = -200.4 * B; close.D.out.value = 1200.4 * B; close.D.held_end.value = 2299.7 * B;
  const c = trustView(close.file, close.T, 'oasi');
  assert.equal(textOf(c.holdings.parts), 'Holdings $2.50T → $2.30T · −$200,300,000,000.00 (calculated)');
  assert.deepEqual(c.holdings.tags.map((g) => [g.words, textOf(g.body)]), [['≠ in − out by $100M', "Money in minus money out (−$200,400,000,000.00) and the change in holdings (−$200,300,000,000.00) differ by $100M; Treasury's table does not explain the difference."]]);
  // More in than out, while the holdings fell.
  const crossed = madeUp();
  Object.assign(crossed.D.excess, { value: 50 * B }); crossed.D.out.value = 950 * B;
  const x = trustView(crossed.file, crossed.T, 'oasi');
  assert.deepEqual(shown(x).tiles, [['In', '$1.00T'], ['Out', '$950B'], ['In − out (Table 8)', '$50.0B']]);
  assert.equal(textOf(x.holdings.tags[0].body), "The fund took in more than it paid out, yet its holdings fell: money in minus money out ($50.0B) and the change in holdings (−$201B) differ by $251B, and Treasury's table does not explain the difference.");
  // Holdings at the start and the close that both print "$2.50T" are given in full; a rise has its sign.
  const near = madeUp();
  near.D.held_end.value = 2499 * B;
  assert.equal(textOf(trustView(near.file, near.T, 'oasi').holdings.parts), 'Holdings $2,500,000,000,000.00 → $2,499,000,000,000.00 · −$1.00B (calculated)');
  const up = madeUp();
  up.D.held_end.value = 2600 * B;
  assert.match(textOf(trustView(up.file, up.T, 'oasi').holdings.parts), / · \+\$100B \(calculated\)$/);
  // Holdings that did not move.
  const still = madeUp();
  still.D.held_end.value = 2500 * B;
  assert.equal(textOf(trustView(still.file, still.T, 'oasi').holdings.parts), 'Holdings $2.50T → $2.50T · $0 (calculated)');
});

test('made-up year in progress: a tag in view says so far, through its month; the card gives the day of its holdings; the chart\'s legend marks the year', () => {
  const now = madeUp();
  Object.assign(now.E, { complete: false, record_date: '2030-10-31', period: 'October 2030 only', fiscal_year: 2031 });
  for (const f of Object.values(now.D)) f.date = '2030-10-31';
  Object.assign(now.file, { fiscal_year: 2031, complete: false, record_date: '2030-10-31' });
  const m = trustView(now.file, now.T, 'oasi');
  assert.deepEqual([m.late.rule, m.late.words, textOf(m.late.body)], ['late', 'FY2031 so far, through Oct 2030', 'Money in and money out so far in fiscal year 2031, through October 2030; holdings at the close of October 2030. The fiscal year is not over.']);
  assert.equal(checkTag(m.late), '');
  assert.equal(m.funds[0].words, '$2.30T held, Oct 31');
  assert.equal(amountsOf(m.holdings.parts)[1].sheet.label, 'Social Security retirement fund: Treasury securities held at the close of October 2030');
  assert.equal(m.chart.when, '2031 so far: close of October 2030');
  assert.deepEqual(m.chart.legend.map((l) => [l.label, l.faint]), [['End of fiscal year', false], ['2031 so far (Oct)', true]]);
  assert.equal(m.chart.bars[0].tip[0], '2031 so far: held at the close of October 2030');
  assert.match(amountsOf(m.holdings.parts)[1].sheet.desc, /the newest month of fiscal year 2031 in the statement/);
});

test('made-up year: Table 8\'s excess not equal to in − out is a tag on its tile; a missing excess is worked out and says so; missing amounts are named, not printed', () => {
  const off = madeUp();
  off.D.excess.value = -199.99 * B;
  const m = trustView(off.file, off.T, 'oasi');
  assert.equal(cents(m.tiles[2].amount.sheet.value), cents(-199.99 * B), 'the tile does not give Table 8\'s own figure');
  assert.deepEqual(m.tiles[2].tags.map((g) => [g.rule, g.words, textOf(g.body)]), [['gap', 'In − Out differs by $10.0M', 'Table 8 gives money in minus money out as −$199,990,000,000.00, $10,000,000.00 more than money in less money out, −$200,000,000,000.00. The tile gives Table 8\'s figure.']]);
  assert.deepEqual(tagWrong(m.tiles[2].tags[0]), []);
  const gone = madeUp();
  delete gone.D.excess;
  const g = trustView(gone.file, gone.T, 'oasi'), e = g.tiles[2].amount.sheet;
  assert.equal(g.tiles[2].label, 'In − out (calculated)');
  assert.equal(e.value, -200 * B);
  assert.equal(textOf(e.src).split(' · U.S. Treasury')[0], 'Exactly −$200,000,000,000.00 · calculated by OpenGov: money in, $1,000,000,000,000.00, minus money out, $1,200,000,000,000.00');
  assert.deepEqual(hrefs(e.src), ['https://api.fiscaldata.treasury.gov/made-up/fytd_rcpt_amt', 'https://api.fiscaldata.treasury.gov/made-up/fytd_outly_amt', 'data/raw/mts_table_8/2030-09-30.json']);
  const noIn = madeUp();
  delete noIn.D.in;
  assert.deepEqual(shown(trustView(noIn.file, noIn.T, 'oasi')).tiles, [['In', null], ['Out', '$1.20T'], ['In − out (Table 8)', '−$200B']]);
  const noHeld = madeUp();
  delete noHeld.D.held_start; delete noHeld.D.held_end;
  const h = trustView(noHeld.file, noHeld.T, 'oasi');
  assert.deepEqual([shown(h).holdings, h.holdings.tags, h.funds[0].words, h.funds[0].name], ['Table 8 of the September 2030 statement prints no holdings for this fund.', [], '—', 'Social Security retirement: Table 8 of the September 2030 statement prints no holdings for this fund']);
  assert.equal(h.chart.bars[0].value, null);
  assert.equal(h.chart.missing, 'Table 8 of the September 2030 statement prints no holdings for this fund.');
  assert.deepEqual(h.chart.tags.map((x) => [x.rule, x.words, textOf(x.body)]), [['absent', '2030 not drawn', h.chart.missing]]);
  assert.equal(holdingsChart(h.chart, 390).bars[0], null);
  // The next year's statement gives what the fund held at the start of that year: the row, the chart's note and its tag
  // say so, with that amount, which opens its pop-up; the year after it is drawn as usual.
  const later = madeUp(), N = { ...later.E, fiscal_year: 2031, record_date: '2031-09-30', period: 'October 2030 to September 2031', funds: { oasi: { ...later.D, held_start: row('begin_year_acct_bal_amt', 2299 * B, { date: '2031-09-30', raw_path: 'data/raw/mts_table_8/2031-09-30.json' }) } } };
  delete later.D.held_start; delete later.D.held_end;
  later.T.years.push(N);
  const gv = trustView(later.file, later.T, 'oasi'), said = 'Table 8 of the September 2030 statement prints no holdings for this fund. The September 2031 statement gives $2.30T at the start of fiscal year 2031.';
  assert.deepEqual([shown(gv).holdings, gv.chart.missing, textOf(gv.chart.tags[0].body), gv.chart.tags[0].words], [said, said, said, '2030 not drawn']);
  for (const parts of [gv.holdings.parts, gv.chart.tags[0].body]) {
    const [start] = amountsOf(parts);
    assert.deepEqual([start.sheet.label, start.sheet.value], ['Social Security retirement fund: Treasury securities held at the start of the fiscal year', 2299 * B]);
  }
  assert.deepEqual(sheetsIn(gv).filter((x) => x.value === 2299 * B).length, 2, 'the amount of the row and of the chart\'s tag each open their pop-up');
  assert.deepEqual(trustView({ ...later.file, fiscal_year: 2031 }, later.T, 'oasi').chart.missing, said);
  // Several statements with none: each is named.
  const two = madeUp(), Y = { ...two.E, fiscal_year: 2029, record_date: '2029-09-30', funds: { oasi: { in: two.D.in, out: two.D.out } } };
  delete two.D.held_start; delete two.D.held_end;
  two.T.years.unshift(Y);
  assert.equal(trustView(two.file, two.T, 'oasi').chart.missing, 'Table 8 of the September 2029 and September 2030 statements prints no holdings for this fund.');
  const halfHeld = madeUp();
  delete halfHeld.D.held_start;
  assert.equal(shown(trustView(halfHeld.file, halfHeld.T, 'oasi')).holdings, 'Holdings $2.30T at the close of Sep 2030; none at the start of the year.');
  // A year the file does not have: the section says so, and the chart outlines nothing.
  const other = madeUp();
  const missing = trustView({ ...other.file, fiscal_year: 2031 }, other.T, 'oasi');
  assert.equal(missing.none, 'OpenGov has no Table 8 for fiscal year 2031, so it cannot say what the Social Security retirement fund took in, paid out or held that year.');
  assert.deepEqual([missing.tiles, missing.holdings, missing.late, missing.chart.selected, missing.funds[0].words], [null, null, null, null, '—']);
  assert.deepEqual(sheetsIn(missing), []);
});

test('made-up hospital fund: the tag on money out gives how far it is from the fund\'s own line of Table 5, and behind it the line Table 8 counts with it and any gap to both lines in dollars; a missing line says nothing', () => {
  const { T, file, D } = madeUp();
  T.funds[0] = { key: 'hi', label: 'Medicare hospital', short: 'Hospital', table5: ['agency.cms.hi', 'agency.cms.hcfac'] };
  T.years[0].funds = { hi: D };
  const t5 = (id, label, value, line) => ({ id, label, value, prior: value - B, src: 'mts_table_5', date: '2030-09-30', field: 'current_fytd_net_outly_amt', calc: 'row', rows: [[line, label, String(value)]], verify_url: `https://api.fiscaldata.treasury.gov/made-up/${id}`, raw_path: 'data/raw/mts_table_5/2030-09-30.json' });
  file.figures = { 'agency.cms.hi': t5('agency.cms.hi', 'Federal Hospital Insurance Trust Fund', 1197 * B, '221'), 'agency.cms.hcfac': t5('agency.cms.hcfac', 'Health Care Fraud and Abuse Control', 3 * B, '222') };
  const m = trustView(file, T, 'hi'), tag = m.tiles[1].tags[0];
  assert.deepEqual([tag.rule, tag.words, textOf(tag.body)], ['gap', 'Out ≠ Table 5 by $3.00B', 'Table 8\'s $1,200,000,000,000.00 is $3,000,000,000.00 more than Table 5\'s line “Federal Hospital Insurance Trust Fund”, $1,197,000,000,000.00. Table 8 counts the $3.00B Table 5 gives for “Health Care Fraud and Abuse Control” in what this fund paid out; by agency, the diagram lists that separately, as Table 5 does.']);
  assert.deepEqual(tagWrong(tag), []);
  assert.deepEqual(amountsOf(tag.body).map((a) => [a.sheet.label, a.sheet.value, a.sheet.ch]), [['Federal Hospital Insurance Trust Fund', 1197 * B, '▲ 0.1% vs last year'], ['Health Care Fraud and Abuse Control', 3 * B, '▲ 50.0% vs last year']]);
  // The pop-ups in the order drawn: the tiles, then the two lines in the tag's note, then the holdings row.
  assert.deepEqual(sheetsIn(m).slice(0, 5).map((x) => x.value), [1000 * B, 1200 * B, -200 * B, 1197 * B, 3 * B]);
  // A gap of $112,296.21 to the two lines together, with the check that records it.
  file.figures['agency.cms.hi'].value = 1197 * B - 112296.21;
  file.validations = [{ check_id: 'cross_table.mts8.hi', name: 'Table 8 reports the same outlays for the Medicare hospital fund as Table 5', status: 'known' }];
  const gap = trustView(file, T, 'hi').tiles[1].tags[0];
  assert.equal(gap.words, 'Out ≠ Table 5 by $3.00B');
  assert.match(textOf(gap.body), /\. The two lines of Table 5 add up to \$1,199,999,887,703\.79, \$112,296\.21 less than the \$1,200,000,000,000\.00 Table 8 gives as paid out\. OpenGov's check “Table 8 reports the same outlays for the Medicare hospital fund as Table 5” records the difference\.$/);
  // A line the year does not have: nothing is claimed.
  delete file.figures['agency.cms.hcfac'];
  assert.deepEqual(trustView(file, T, 'hi').tiles[1].tags, []);
  // One line that is not Table 8's outlays: $1,199B and $1,200B both print "$1.20T", so both are given in full, and the tag gives the difference short.
  const one = madeUp();
  one.file.figures['agency.ssa.oasi'].value = 1199 * B;
  const o = trustView(one.file, one.T, 'oasi').tiles[1].tags;
  assert.deepEqual(o.map((g) => [g.words, textOf(g.body)]), [['Out ≠ Table 5 by $1.00B', "Table 8's $1,200,000,000,000.00 is $1,000,000,000.00 more than Table 5's line “OASI Trust Fund”, $1,199,000,000,000.00."]]);
  assert.deepEqual(tagWrong(o[0]), []);
  // Table 8 the same as the fund's own line: no tag.
  assert.deepEqual(trustView(madeUp().file, madeUp().T, 'oasi').tiles[1].tags, []);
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
