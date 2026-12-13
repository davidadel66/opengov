// History since 1940, checked as a reader would see it: web/history-views.js run over every year of data/export/history.json
// and every way of showing amounts, and over made-up years for the cases the saved data may not hold. What must hold:
//   - "Since 1940" draws every year from 1940 to the newest finished one once, in order, OMB's amounts before Treasury's
//     statements begin and Treasury's after; "Since 2015" draws the finished years of the index;
//   - every tooltip names where its amounts come from, and at the last year before Treasury's the tooltip gives both
//     compilers' amounts and the difference; where two year-ends are more than a year apart, both dates are named;
//   - the change of compiler is marked between the two years, and in a share of GDP the change of GDP too;
//   - the widest gap and the "widest since" sentence are true of the series as shown, in every mode, range and year;
//   - a click on a year from 2015 shows the year, on an earlier one opens its card;
//   - a card's purposes add up to its outlays and its sources to its receipts, or the note gives the difference in dollars;
//     what is below zero is counted in the note in dollars; a row OMB gives no amount for is named; every bar opens a
//     pop-up that gives its amount exactly, where it is published, and leads back to the card;
//   - the charts since 1940 of the debt and of interest draw each year's amount as the mode shows it, name each year's
//     compiler, and give a Treasury year the figure of its own statement.
// That index.html draws all this, and opens what it opens, is checked in test/site-page.test.mjs.
// Nothing here expects a particular amount, date or count from the saved data, which is refreshed; the first year, 1940,
// is the one the page names on its link and button, so it is checked against the data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { historyModel, historyRows, hasHistory, cardYears, firstTreasury, ombName, yearCard, cardSheets, seamsOf, sinceModel, sinceChart, sinceLayout, axisWords, SINCE_TEXT } from '../web/history-views.js';
import { debtChartModel } from '../web/debt-views.js';
import { interestChartModel, NET } from '../web/interest-views.js';
import { MODES, convert, yearOf } from '../web/perspective.js';
import { widestSince, sourceOf } from '../web/views.js';
import { textWidth, ticks } from '../web/chart-draw.js';
import { money, exact, gdpShare, perHead, day, month, fileOf } from '../web/lib.js';
import { lastFinished } from '../web/outlook-views.js';

// Stand-ins for the few browser objects the view code touches: a link or a span, and the page's colours.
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
const saved = (key) => (fileOf(index, key) && existsSync(at(fileOf(index, key))) ? read(fileOf(index, key)) : null);
const H = saved('history'), P = saved('perspective'), DEBT = existsSync(at('debt.json')) ? read('debt.json') : null, PR = saved('projections');
const SKIP = !hasHistory(H) && 'no history.json with years before Treasury\'s is saved';
const years = new Map(index.fiscal_years.map((y) => [y.fiscal_year, read(`fiscal-years/${y.fiscal_year}.json`)]));
const cents = (v) => Math.round(v * 100);
const textOf = (parts) => [parts ?? []].flat().map((x) => (typeof x === 'string' ? x : x?.textContent ?? '')).join('');
const hrefsOf = (parts) => [parts ?? []].flat().filter((x) => x && typeof x !== 'string').flatMap(function links(x) { return [...(x.tag === 'a' ? [x.attrs.href] : []), ...x.children.filter((c) => typeof c !== 'string').flatMap(links)]; });
const none = (problems, what) => assert.equal(problems.length, 0, `${what}: ${problems.length} problems.\n  ${problems.slice(0, 8).join('\n  ')}`);
/** An amount OMB publishes in millions, as text, in dollars, read digit by digit. */
const millionsOf = (text) => { const [whole, frac = ''] = String(text).split('.'); return Number(`${whole}${frac.padEnd(6, '0').slice(0, 6)}`); };
const shown = (mode) => (mode === 'dollars' ? null : P);

// ---- The chart of the gap -----------------------------------------------------------------------------------------

test('Since 1940 draws every year from 1940 to the newest finished one once, in order: OMB\'s amounts before Treasury\'s statements, Treasury\'s after; Since 2015 draws the finished years of the index', { skip: SKIP }, () => {
  const first = firstTreasury(H), finished = index.fiscal_years.filter((y) => y.complete), year = years.get(index.default_fiscal_year);
  // The link and the button say "Since 1940": that is the first year.
  assert.equal(H.years[0].fiscal_year, 1940);
  const fys = H.years.map((y) => y.fiscal_year);
  assert.deepEqual(fys, Array.from({ length: fys.length }, (_, i) => 1940 + i), 'a year is missing or repeated');
  assert.equal(fys.at(-1), finished.at(-1).fiscal_year, 'the newest year is not the newest finished year');
  for (const mode of MODES) {
    const T = historyModel(index, H, year, mode, shown(mode), '1940'), problems = [];
    assert.deepEqual(T.rows.map((r) => r.fiscal_year), fys, `${mode}: the years drawn`);
    assert.equal(T.points.length, fys.length);
    T.rows.forEach((r, i) => {
      const y = H.years[i], info = index.fiscal_years.find((x) => x.fiscal_year === r.fiscal_year);
      if (r.from !== (r.fiscal_year < first ? 'omb' : 'treasury')) problems.push(`${r.fiscal_year}: drawn from ${r.from}`);
      // Before Treasury's, OMB's Table 1.1 as published; from it, Treasury's September figures, the same as the index's.
      if (r.from === 'omb') for (const k of ['receipts', 'outlays', 'balance']) { if (cents(r[k]) !== cents(millionsOf(y.omb[k].text)) || y.omb[k].table !== '1.1') problems.push(`${r.fiscal_year} ${k}: ${r[k]} is not Table 1.1's ${y.omb[k].text} million`); }
      else for (const k of ['receipts', 'outlays', 'balance']) if (!info?.complete || cents(r[k]) !== cents(info[k])) problems.push(`${r.fiscal_year} ${k}: ${r[k]} is not the index's ${info?.[k]}`);
      if (mode === 'dollars') for (const k of ['receipts', 'outlays', 'balance']) if (T.points[i][k] !== r[k]) problems.push(`${r.fiscal_year}: the point of ${k} is not its amount`);
      if (T.pick(i).card !== (r.fiscal_year < first) || T.pick(i).fiscal_year !== r.fiscal_year) problems.push(`${r.fiscal_year}: a click ${T.pick(i).card ? 'opens a card' : 'shows the year'}`);
    });
    none(problems, `${mode}: a year of Since 1940`);
    const S = historyModel(index, H, year, mode, shown(mode), '2015');
    assert.deepEqual(S.rows.map((r) => r.fiscal_year), finished.map((y) => y.fiscal_year), `${mode}: Since 2015`);
    assert.ok(S.rows.every((r, i) => !S.pick(i).card), 'a click on a year of Treasury\'s statements opens a card');
    assert.deepEqual(S.seams, [], 'Since 2015 marks a change of source');
  }
  // Without history.json, or with nothing before Treasury's, there is only Since 2015.
  for (const h of [null, { ...H, years: H.years.filter((y) => y.fiscal_year >= first) }]) {
    assert.equal(hasHistory(h), false);
    assert.equal(historyModel(index, h, year, 'dollars', null, '1940').range, '2015');
  }
});

test('every tooltip names where its amounts come from; at the last year before Treasury\'s it gives both compilers and the difference, and where two year-ends are more than a year apart it names both dates', { skip: SKIP }, () => {
  const first = firstTreasury(H), year = years.get(index.default_fiscal_year), problems = [];
  const t = H.seam.treasury_2014, fy2014 = first - 1, y2014 = H.years.find((y) => y.fiscal_year === fy2014);
  // Treasury's amount for that year is the prior-year column of its first September statement.
  const next = years.get(first);
  assert.equal(cents(t.outlays), cents(next.figures['outlays.total'].prior), 'Treasury\'s amount for the year before its first is not the prior-year column of that statement');
  for (const range of ['1940', '2015']) for (const mode of MODES) {
    const T = historyModel(index, H, year, mode, shown(mode), range);
    T.rows.forEach((r, i) => {
      const [title, amount, hint] = T.tip(i), where = `${range} ${mode} ${r.fiscal_year}`;
      if (!title.startsWith(`${r.fiscal_year}: `) || !/^(Gap|Surplus) /.test(amount)) problems.push(`${where}: the tooltip is ${JSON.stringify(T.tip(i))}`);
      const source = r.from === 'omb' ? ombName(H) : `Treasury, statement of ${month(H.years.find((y) => y.fiscal_year === r.fiscal_year)?.treasury?.record_date ?? index.fiscal_years.find((y) => y.fiscal_year === r.fiscal_year).record_date)}`;
      if (!hint?.includes(source)) problems.push(`${where}: the tooltip does not name ${source}: ${hint}`);
      if (r.from === 'omb' && /Treasury, statement/.test(hint)) problems.push(`${where}: an OMB year is said to be from Treasury's statement`);
      // Total debt is Treasury's: beside OMB's amounts the tooltip says so.
      if (mode === 'dollars' && r.from === 'omb' && i > 0 && !hint.includes("Treasury's total debt ")) problems.push(`${where}: total debt is not named as Treasury's: ${hint}`);
      if (mode !== 'dollars' && !/(Calculated by OpenGov with|is the year whose dollars these are)/.test(hint)) problems.push(`${where}: the tooltip does not say what it is converted with`);
      if (mode === 'share' && r.from === 'omb' && !hint.includes(yearOf(P, r.fiscal_year)?.gdp_source === 'bea_nipa' ? "BEA's GDP" : "OMB's GDP")) problems.push(`${where}: the tooltip names the wrong GDP`);
    });
    if (range !== '1940') continue;
    // The seam: OMB's amount out, Treasury's for the same year, the difference, both named.
    const hint = T.tip(T.rows.findIndex((r) => r.fiscal_year === fy2014))[2], d = Math.abs(cents(y2014.outlays) - cents(t.outlays)) / 100;
    const show = money(y2014.outlays) === money(t.outlays) ? exact : money;
    const want = `OMB counts ${show(y2014.outlays)} out for ${fy2014}; Treasury's statement of ${month(next.record_date)} gives ${show(t.outlays)} for that year; ${d ? `the two differ by ${(d < 1e6 ? exact : money)(d)}` : 'the two agree'}`;
    if (!hint.includes(want) || (mode !== 'dollars') !== hint.includes('In dollars, OMB counts')) problems.push(`${mode}: the tooltip at ${fy2014} does not give both compilers: ${hint}`);
    // Only there.
    T.rows.forEach((r, i) => { if (r.fiscal_year !== fy2014 && /OMB counts/.test(T.tip(i)[2])) problems.push(`${mode}: ${r.fiscal_year} compares the two compilers`); });
    // Two year-ends more than a year apart (the fiscal year moved from July to October in 1976): both dates, and the transition quarter.
    if (mode === 'dollars') T.rows.forEach((r, i) => {
      if (!i) return;
      const p = T.rows[i - 1], apart = (Number(r.debt_date.slice(0, 4)) - Number(p.debt_date.slice(0, 4))) * 12 + Number(r.debt_date.slice(5, 7)) - Number(p.debt_date.slice(5, 7));
      const named = T.tip(i)[2].includes(`from ${day(p.debt_date)} to ${day(r.debt_date)}`);
      if (named !== apart > 12) problems.push(`${r.fiscal_year}: the debt dates ${named ? 'are' : 'are not'} named, ${apart} months apart`);
      if (apart > 12 && H.transition_quarter && !T.tip(i)[2].includes('a period that includes the transition quarter')) problems.push(`${r.fiscal_year}: the transition quarter is not named`);
      const moved = Math.abs(cents(r.debt) - cents(p.debt)) / 100;
      if (!T.tip(i)[2].includes(`${r.debt >= p.debt ? 'rose' : 'fell'} by ${money(moved)}`)) problems.push(`${r.fiscal_year}: the move in total debt is not ${money(moved)}`);
    });
  }
  none(problems, 'a tooltip of the chart of the gap');
});

test('the change of compiler is marked between the last year from OMB and the first from Treasury, and in a share of GDP the change from OMB\'s GDP to BEA\'s; the caption names both compilers and the transition quarter', { skip: SKIP }, () => {
  const first = firstTreasury(H), year = years.get(index.default_fiscal_year);
  for (const mode of MODES) {
    const T = historyModel(index, H, year, mode, shown(mode), '1940');
    const want = [{ at: [first - 1, first], left: "OMB's Historical Tables", right: "Treasury's statements", short: ['OMB', 'Treasury'], row: 0 }];
    if (mode === 'share') {
      const early = H.years.filter((y) => yearOf(P, y.fiscal_year)?.gdp_source === 'omb_historical_tables').map((y) => y.fiscal_year);
      if (early.length) want.push({ at: [early.at(-1), early.at(-1) + 1], left: null, right: `GDP: OMB's figures before ${early.at(-1) + 1}`, short: [null, `GDP before ${early.at(-1) + 1}: OMB`], row: 1 });
      if (early.length) assert.match(T.caption, new RegExp(`for ${early[0]} to ${early.at(-1)}, OMB's figure in its Historical Tables, Table 10\\.1`));
    }
    assert.deepEqual(T.seams, want, mode);
    assert.ok(T.caption.includes(`Before ${first} the amounts are OMB's Historical Tables (Budget for Fiscal Year ${H.edition.budget_year}); from ${first}, Treasury's September statements`), T.caption);
    if (H.transition_quarter) assert.ok(T.caption.includes(`${H.transition_quarter.period} (the transition quarter) belongs to no fiscal year and is not drawn.`));
    // Per person, the count the Census Bureau made changes over the years; the caption says what each covers.
    if (mode === 'per_person') {
      const bases = [...new Set(H.years.map((y) => yearOf(P, y.fiscal_year)?.population_basis))];
      if (bases.length > 1) for (const b of bases) assert.ok(T.caption.includes(b.replace(/^resident population/, 'the resident population').replace(/; excludes Alaska and Hawaii$/, ', without Alaska and Hawaii')), `the caption does not name “${b}”`);
      assert.ok(T.caption.includes('on the July 1 inside it'), T.caption);
    }
  }
});

/** The gap each year as `mode` shows it (above zero for a deficit), or null where the year cannot be converted. */
function gapsAsShown(T, mode, P2) {
  return T.rows.map((r) => { const c = convert(Math.abs(r.balance), r.fiscal_year, mode, P2); return c.reason ? { fy: r.fiscal_year, gap: null } : { fy: r.fiscal_year, gap: -Math.sign(r.balance) * (mode === 'dollars' ? cents(c.value) : c.value), text: c.text }; });
}

test('the widest gap and the "widest since" sentence are true of the series as shown, in every way of showing amounts, both ranges and every year on show', { skip: SKIP }, () => {
  const problems = [];
  let since = 0;
  for (const [fy, year] of years) for (const range of ['2015', '1940']) for (const mode of MODES) {
    const T = historyModel(index, H, year, mode, shown(mode), range), where = `${fy} ${range} ${mode}`;
    const gaps = gapsAsShown(T, mode, P), drawn = gaps.filter((g) => g.gap !== null);
    const widest = drawn.reduce((a, b) => (b.gap > a.gap ? b : a));
    const words = mode === 'dollars' ? `The widest gap was ${money(Math.abs(T.rows.find((r) => r.fiscal_year === widest.fy).balance))} in ${widest.fy}.` : `The widest gap was in ${widest.fy}: ${widest.text}.`;
    if (!T.caption.includes(words)) problems.push(`${where}: the caption does not say “${words}”: ${T.caption}`);
    // The year on show against the years before it on the chart.
    const k = gaps.findIndex((g) => g.fy === fy), own = gaps[k];
    const said = /In (\d{4}) the gap, (.*?), was (the widest since (\d{4})|wider than in any earlier year shown)\./.exec(T.caption);
    if (!year.complete || !own || own.gap === null || !(own.gap > 0)) { if (said) problems.push(`${where}: says “${said[0]}”`); continue; }
    const before = gaps.slice(0, k).filter((g) => g.gap !== null), wider = before.filter((g) => g.gap >= own.gap).at(-1);
    if (wider && fy - wider.fy >= 2) {
      since++;
      // True of the series: that year's gap was at least as wide, every year between was narrower.
      if (said?.[4] !== String(wider.fy)) problems.push(`${where}: should say the widest since ${wider.fy}, says ${said?.[0] ?? 'nothing'}`);
      if (gaps.some((g) => g.fy > wider.fy && g.fy < fy && g.gap !== null && g.gap >= own.gap)) problems.push(`${where}: a year between ${wider.fy} and ${fy} was as wide`);
    } else if (!wider && before.length && drawn.some((g) => g.gap > own.gap)) {
      if (!said?.[3]?.startsWith('wider than')) problems.push(`${where}: should say wider than any earlier year, says ${said?.[0] ?? 'nothing'}`);
    } else if (said) problems.push(`${where}: says “${said[0]}”`);
    if (said && said[2] !== (mode === 'dollars' ? money(own.gap / 100) : own.text)) problems.push(`${where}: the gap is given as ${said[2]}`);
  }
  assert.ok(since > 0, 'no year on show was the widest since an earlier one, so the sentence was never checked');
  none(problems, 'a sentence of the caption');
});

test('made-up: "the widest since" names the latest earlier year at least as wide, says nothing for a surplus or when the year before was wider, and "wider than any earlier year" when a later one is wider still', () => {
  const g = (list) => list.map(([fy, gap]) => ({ fy, gap, text: `$${gap}` }));
  const series = g([[2000, 5], [2001, 9], [2002, 3], [2003, 4], [2004, 9], [2005, 6], [2006, -2], [2007, null], [2008, 7]]);
  assert.equal(widestSince(series, 2004), 'In 2004 the gap, $9, was the widest since 2001.', 'a tie counts as at least as wide');
  assert.equal(widestSince(series, 2003), 'In 2003 the gap, $4, was the widest since 2001.', 'the year before was narrower, 2001 was wider');
  assert.equal(widestSince(series, 2005), null, 'the year before was wider');
  assert.equal(widestSince(series, 2006), null, 'a surplus');
  assert.equal(widestSince(series, 2008), 'In 2008 the gap, $7, was the widest since 2004.', 'a year not drawn is skipped');
  assert.equal(widestSince(series, 2000), null, 'the first year');
  assert.equal(widestSince(g([[2000, 1], [2001, 2], [2002, 5], [2003, 9]]), 2002), 'In 2002 the gap, $5, was wider than in any earlier year shown.');
  assert.equal(widestSince(g([[2000, 1], [2001, 2], [2002, 9]]), 2002), null, 'the widest of all is said by the sentence before');
  assert.equal(widestSince(series, 1999), null);
});

// ---- The card of a year before 2015 ------------------------------------------------------------------------------

/** Checks one card against its year in history.json. */
function checkCard(card, y, mode, problems) {
  const fy = y.fiscal_year, o = y.omb, where = `${fy} ${mode}`;
  if (card.label !== `Spent in fiscal year ${fy}` || cents(card.value) !== cents(millionsOf(o.outlays.text))) problems.push(`${where}: the card is “${card.label}” ${card.value}`);
  const gapWord = y.balance < 0 ? 'Gap' : 'Surplus';
  assert.deepEqual(card.chips, [`Collected ${money(y.receipts)}`, `${gapWord} ${money(Math.abs(y.balance))}`, `Total debt ${money(y.debt_total)}`], where);
  // Each chip and the amount have a line of their own, exactly as published, with where they are published.
  const lines = card.src.map((s) => textOf([s]));
  for (const [what, c] of [['Spent', o.outlays], ['Collected', o.receipts], [gapWord, o.balance]]) {
    const l = lines.find((x) => x.startsWith(`${what}: `));
    if (!l?.includes(`Exactly ${exact(c.value)} (published in millions: ${c.text}) · OMB, Historical Tables, Budget for Fiscal Year ${H.edition.budget_year}, Table 1.1, row ${c.row}, column “${c.column}”`)) problems.push(`${where}: the line for ${what} is ${l}`);
  }
  const debtLine = lines.find((x) => x.startsWith('Total debt: ')), d = DEBT?.find((x) => x.fiscal_year === fy && x.date === y.debt_total_date);
  if (!debtLine?.includes(`Exactly ${exact(y.debt_total)} · U.S. Treasury, Historical Debt Outstanding, total debt outstanding on ${day(y.debt_total_date)}`)) problems.push(`${where}: total debt's line is ${debtLine}`);
  const links = hrefsOf(card.src);
  for (const c of [o.outlays, o.receipts, o.balance]) for (const href of [c.url, c.raw_path]) if (!links.includes(href)) problems.push(`${where}: the source does not link ${href}`);
  if (d && !(links.includes(d.verify_url) && cents(d.value) === cents(y.debt_total))) problems.push(`${where}: total debt does not link its published row`);
  // The transition quarter, on the two years either side of it.
  const tq = H.transition_quarter, tqYear = tq ? Number(/(\d{4})$/.exec(tq.period)[1]) : null, near = tq && [tqYear, tqYear + 1].includes(fy);
  if (near !== card.desc.includes('(the transition quarter) belongs to no fiscal year')) problems.push(`${where}: the transition quarter ${near ? 'is not' : 'is'} named`);
  if (near && !card.desc.includes(`OMB counts ${money(tq.receipts.value)} in and ${money(tq.outlays.value)} out for it.`)) problems.push(`${where}: the transition quarter's amounts`);
  if (near && !(lines.some((l) => l.includes(`(published in millions: ${tq.receipts.text})`)) && lines.some((l) => l.includes(`(published in millions: ${tq.outlays.text})`)))) problems.push(`${where}: the transition quarter's amounts have no source line`);
  if (!card.desc.includes("OMB restates past years to today's categories in each edition.")) problems.push(`${where}: the card does not say OMB restates past years`);
  // The two lists: every row with an amount, largest first, a bar only above zero; the note counts what is below zero,
  // gives what they add up to and how that compares with the total, and names a row with no amount.
  const groups = [[o.functions, o.outlays, 'total outlays (Table 1.1)'], [o.receipts_by_source, o.receipts, 'total receipts (Table 1.1)']];
  groups.forEach(([cells, total, totalWords], gi) => {
    const g = card.groups[gi], listed = Object.values(cells).filter((c) => c.value !== null), at = `${where} ${g.title}`;
    if (g.items.length !== listed.length) problems.push(`${at}: ${g.items.length} bars for ${listed.length} rows`);
    if (g.head !== money(total.value)) problems.push(`${at}: headed ${g.head}`);
    g.items.forEach((x, i) => { if (i && x.value > g.items[i - 1].value) problems.push(`${at}: not largest first`); if ((x.width > 0) !== (x.value > 0)) problems.push(`${at}: ${x.label} ${x.value} has a bar of ${x.width}`); if (x.text !== money(x.value)) problems.push(`${at}: ${x.label} prints ${x.text}`); });
    const sum = listed.reduce((t, c) => t + millionsOf(c.text), 0), d2 = sum - millionsOf(total.text);
    const show = (v) => (money(sum) === money(total.value) && sum !== millionsOf(total.text) ? exact : money)(v);
    if (d2 === 0 ? !g.note.includes(`That is the ${money(total.value)} OMB gives as ${totalWords}.`) : !g.note.includes(`That is ${show(Math.abs(d2))} ${d2 > 0 ? 'more' : 'less'} than the ${show(total.value)} OMB gives as ${totalWords}`)) problems.push(`${at}: the note does not give the difference to the total, ${d2}: ${g.note}`);
    for (const c of listed.filter((x) => x.value < 0)) if (!g.note.includes(`, ${money(c.value)},`) || !/below zero/.test(g.note)) problems.push(`${at}: ${c.label} below zero is not counted in the note`);
    for (const c of Object.values(cells).filter((x) => x.value === null)) if (!g.note.includes(`(published as “${c.text}”`)) problems.push(`${at}: the row published as ${c.text} is not named`);
    // Every bar opens its own pop-up: the published name, the amount exactly, the table, row and column, and the way back.
    g.items.forEach((x) => {
      const s = x.sheet, c = listed.find((k) => k.value === x.value && x.label === String(/^\d{4}$/.test(k.column) ? k.label : k.column).replace(/: Total$/, ''));
      if (!c) { problems.push(`${at}: the bar ${x.label} is no row of the table`); return; }
      if (s.value !== c.value || cents(c.value) !== cents(millionsOf(c.text)) || s.label !== `${x.label}, ${fy}`) problems.push(`${at}: the pop-up of ${x.label}`);
      const src = textOf(s.src);
      if (!src.includes(`Exactly ${exact(c.value)} (published in millions: ${c.text}) · OMB, Historical Tables, Budget for Fiscal Year ${H.edition.budget_year}, Table ${c.table}, row ${c.row}, column `)) problems.push(`${at}: ${x.label}'s source is ${src}`);
      if (!hrefsOf(s.src).includes(c.url) || !hrefsOf(s.src).includes(c.raw_path)) problems.push(`${at}: ${x.label}'s source does not link the workbook and the saved rows`);
      if (s.back?.label !== `← Fiscal year ${fy}` || s.back.sheet() !== card) problems.push(`${at}: ${x.label}'s pop-up does not lead back to the card`);
      if (s.groups || s.back.sheet().groups !== card.groups) problems.push(`${at}: something opens below ${x.label}`);
      const conv = mode === 'dollars' ? null : convert(c.value, fy, mode, P);
      if ((s.conv?.text ?? s.conv?.reason ?? null) !== (conv?.text ?? conv?.reason ?? null)) problems.push(`${at}: ${x.label} converted is ${s.conv?.text}`);
    });
  });
  // The amount converted; as a share of GDP, OMB's own percentage beside it, with OMB's GDP, both named.
  const conv = mode === 'dollars' ? null : convert(y.outlays, fy, mode, P), made = textOf(card.conv?.made);
  if ((card.conv?.text ?? null) !== (conv?.text ? `Spent ${conv.text}` : null) || (card.conv?.reason ?? null) !== (conv?.reason ?? null)) problems.push(`${where}: the amount converted is ${card.conv?.text ?? card.conv?.reason}`);
  const pct = o.pct_gdp?.outlays;
  if (mode === 'share' && pct?.value !== null && pct?.value !== undefined) {
    if (!made.includes(`OMB's own table gives ${pct.text}% (Table 1.2, row ${pct.row}), using its GDP of ${exact(o.pct_gdp.gdp.value)} (published in billions: ${o.pct_gdp.gdp.text})`) || !hrefsOf(card.conv.made).includes(pct.url)) problems.push(`${where}: Table 1.2 is not quoted: ${made}`);
  } else if (/Table 1\.2/.test(made)) problems.push(`${where}: Table 1.2 is quoted in ${mode}`);
}

test('the card of every year before 2015, in every way of showing amounts: its purposes add up to its outlays and its sources to its receipts or the note gives the gap in dollars; every bar opens its own pop-up, which leads back', { skip: SKIP }, () => {
  const problems = [];
  const fys = cardYears(H);
  assert.deepEqual(fys, H.years.filter((y) => y.fiscal_year < firstTreasury(H)).map((y) => y.fiscal_year), 'a year before Treasury\'s has no card');
  for (const fy of fys) for (const mode of MODES) {
    const card = yearCard(H, fy, { mode, P: shown(mode), debt: DEBT });
    checkCard(card, H.years.find((y) => y.fiscal_year === fy), mode, problems);
    if (cardSheets(card).length !== card.groups.reduce((t, g) => t + g.items.length, 0)) problems.push(`${fy}: cardSheets`);
  }
  // No card for a year of Treasury's statements, nor one history.json does not have.
  for (const fy of [firstTreasury(H), H.years.at(-1).fiscal_year, 1900]) assert.equal(yearCard(H, fy), null, `${fy}`);
  none(problems, 'a card');
});

// ---- Made-up history ------------------------------------------------------------------------------------------

/** A cell as history.json gives one: millions unless said, from the made-up workbook. */
const cell = (text, table, row, column, label, unit = 'millions') => ({ value: /^-?\d/.test(text) ? (unit === 'percent' ? Number(text) : millionsOf(text) * (unit === 'billions' ? 1000 : 1)) : null, text, unit, table, row, column, label, url: `https://example.invalid/${table}.xlsx`, raw_path: `data/raw/omb_historical_tables/2099-${table}.json` });
/** Made-up years 1975 to 1978, with the transition quarter, and 1979 from Treasury. 1977 has a row below zero, a row with no amount and parts that miss their total by $2M. */
function madeUp() {
  const omb = (fy, r, o, more = {}) => ({
    receipts: cell(String(r), '1.1', 80 + fy - 1975, 'Total: Receipts', String(fy)), outlays: cell(String(o), '1.1', 80 + fy - 1975, 'Total: Outlays', String(fy)), balance: cell(String(r - o), '1.1', 80 + fy - 1975, 'Total: Surplus or Deficit (-)', String(fy)),
    pct_gdp: { receipts: cell('18.0', '1.2', 50, 'Total: Receipts', String(fy), 'percent'), outlays: cell('21.5', '1.2', 50, 'Total: Outlays', String(fy), 'percent'), balance: cell('-3.5', '1.2', 50, 'Total: Surplus or Deficit (-)', String(fy), 'percent'), gdp: cell('1999.5', '1.2', 50, 'GDP (in billions of dollars)', String(fy), 'billions') },
    receipts_by_source: { 'receipts.individual_income_taxes': cell(String(r - 100), '2.1', 40, 'Individual Income Taxes', String(fy)), 'receipts.customs_duties': cell('100', '2.5', 41, 'Customs Duties and Fees', String(fy)) },
    functions: { 'function.national_defense': cell(String(o - 50), '3.1', 4, String(fy), 'National Defense'), 'function.net_interest': cell('100', '3.1', 22, String(fy), 'Net interest'), 'function.undistributed_offsetting_receipts': cell('-50', '3.1', 32, String(fy), 'Undistributed offsetting receipts') },
    debt: { public: cell(String(3 * o), '7.1', 40, 'Equals: Held by the Public: Total', String(fy)) }, budget_authority_total: null, ...more,
  });
  const y = (fy, r, o, debt, date, more = {}) => ({ fiscal_year: fy, period: fy >= 1977 ? `October ${fy - 1} to September ${fy}` : `July ${fy - 1} to June ${fy}`, months: 12, drawn_from: 'omb', receipts: millionsOf(String(r)), outlays: millionsOf(String(o)), balance: millionsOf(String(r - o)), debt_total: debt, debt_total_date: date, debt_public_budget: millionsOf(String(3 * o)), debt_public_budget_src: 'omb_historical_tables', net_interest: millionsOf('100'), net_interest_src: 'omb_historical_tables', omb: omb(fy, r, o, more.omb), treasury: null });
  const y1977 = y(1977, 1000, 1300, 7e11, '1977-09-30');
  y1977.omb.functions['function.medicare'] = cell('..........', '3.1', 8, '1977', 'Medicare');
  y1977.omb.functions['function.national_defense'] = cell('1248', '3.1', 4, '1977', 'National Defense'); // with 100 and −50, 1,298: $2M short of 1,300
  const treasury = { fiscal_year: 1978, period: 'October 1977 to September 1978', months: 12, drawn_from: 'treasury', receipts: 1.1e12, outlays: 1.5e12, balance: -0.4e12, debt_total: 8e11, debt_total_date: '1978-09-30', debt_public_budget: 4e12, debt_public_budget_src: 'mts_table_6', net_interest: 2e11, net_interest_src: 'mts_table_9', omb: null, treasury: { file: 'fiscal-years/1978.json', record_date: '1978-09-30' } };
  return {
    edition: { budget_year: 2099, title: 'Budget of the U.S. Government, Fiscal Year 2099', released: '2098-04-01', tables: {} },
    seam: { first_treasury_year: 1978, omb_last_actual: 1977, treasury_2014: { receipts: 1e9, outlays: 1.2995e9, balance: -0.2995e9, file: 'fiscal-years/1978.json', note: 'prior-year column' } },
    years: [y(1975, 900, 1000, 5e11, '1975-06-30'), y(1976, 950, 1200, 6e11, '1976-06-30'), y1977, treasury],
    transition_quarter: { period: 'July to September 1976', receipts: cell('250', '1.1', 82, 'Total: Receipts', 'TQ'), outlays: cell('300', '1.1', 82, 'Total: Outlays', 'TQ'), balance: cell('-50', '1.1', 82, 'Total: Surplus or Deficit (-)', 'TQ') },
  };
}
const madeUpIndex = { fiscal_years: [{ fiscal_year: 1978, complete: true, record_date: '1978-09-30', receipts: 1.1e12, outlays: 1.5e12, balance: -0.4e12, debt: 8e11, debt_date: '1978-09-30' }] };
const madeUpYear = { fiscal_year: 1978, complete: true, figures: { 'debt.total': { prior: 7e11 } } };

test('made-up card: a row below zero is counted in the note, a row with no amount is named with what OMB prints, parts that miss their total say by how much, and the transition quarter is on the years either side of it', () => {
  const h = madeUp(), card = yearCard(h, 1977, { debt: null });
  const [purposes, sources] = card.groups;
  assert.deepEqual(purposes.items.map((x) => [x.label, x.text, x.width > 0]), [['National Defense', '$1.25B', true], ['Net interest', '$100M', true], ['Undistributed offsetting receipts', '−$50.0M', false]]);
  assert.equal(purposes.note, 'Undistributed offsetting receipts, −$50.0M, is below zero, so it has no bar. The 2 purposes above zero add up to $1.35B; with it, $1,298,000,000.00. That is $2,000,000.00 less than the $1,300,000,000.00 OMB gives as total outlays (Table 1.1): OMB publishes each row in whole millions. Table 3.1 gives no amount for Medicare (published as “..........”: not applicable).');
  assert.deepEqual(sources.items.map((x) => x.label), ['Individual Income Taxes', 'Customs Duties and Fees']);
  assert.equal(sources.note, 'The 2 sources add up to $1.00B. That is the $1.00B OMB gives as total receipts (Table 1.1).');
  assert.match(card.desc, /July to September 1976 \(the transition quarter\) belongs to no fiscal year\. OMB counts \$250M in and \$300M out for it\.$/);
  assert.ok(yearCard(h, 1976).desc.includes('the transition quarter'));
  assert.ok(!yearCard(h, 1975).desc.includes('the transition quarter'));
  // Without debt.json the line for total debt has no link, and says the day.
  assert.equal(textOf([card.src[3]]), 'Total debt: Exactly $700,000,000,000.00 · U.S. Treasury, Historical Debt Outstanding, total debt outstanding on September 30, 1977');
  assert.equal(yearCard(h, 1978), null, 'a year of Treasury\'s statements has a card');
});

test('made-up chart since 1940: the change of compiler between the last OMB year and the first Treasury one, both dates of a year-end more than a year from the one before, the two compilers at the seam, and a click on an OMB year opens its card', () => {
  const h = madeUp(), T = historyModel(madeUpIndex, h, madeUpYear, 'dollars', null, '1940');
  assert.deepEqual(T.rows.map((r) => [r.fiscal_year, r.from]), [[1975, 'omb'], [1976, 'omb'], [1977, 'omb'], [1978, 'treasury']]);
  assert.deepEqual(T.seams.map((s) => s.at), [[1977, 1978]]);
  assert.deepEqual(T.tip(2), ['1977: in $1.00B, out $1.30B', 'Gap $300M', "OMB Historical Tables (Budget for 2099) · Treasury's total debt rose by $100B from June 30, 1976 to September 30, 1977, a period that includes the transition quarter · OMB counts $1,300,000,000.00 out for 1977; Treasury's statement of September 1978 gives $1,299,500,000.00 for that year; the two differ by $500,000.00"]);
  assert.deepEqual(T.tip(3), ['1978: in $1.10T, out $1.50T', 'Gap $400B', 'Treasury, statement of September 1978 · Total debt rose by $100B']);
  assert.deepEqual([0, 1, 2, 3].map((i) => T.pick(i).card), [true, true, true, false]);
  assert.ok(T.caption.includes("Before 1978 the amounts are OMB's Historical Tables (Budget for Fiscal Year 2099); from 1978, Treasury's September statements, as in the diagram. July to September 1976 (the transition quarter) belongs to no fiscal year and is not drawn."), T.caption);
  // The widest gap and the year on show, as dollars.
  assert.ok(T.caption.includes('The widest gap was $400B in 1978. In 1978 the gap, $400B, was wider than in any earlier year shown.') === false, 'the widest of all is not said twice');
  assert.ok(T.caption.includes('The widest gap was $400B in 1978.'), T.caption);
});

test('made-up charts since 1940 of the debt and of interest: each year drawn as the mode shows it, a year that cannot be converted left out and named, each year\'s compiler named, a Treasury year\'s pop-up its own statement\'s figure', () => {
  const h = madeUp();
  // A perspective.json with GDP for every year but 1976, from OMB for 1975 and BEA after.
  const py = (fy, gdp, src) => ({ fiscal_year: fy, period: '', months: 12, gdp, gdp_complete: gdp !== null, gdp_source: gdp === null ? null : src, gdp_quarters: src === 'bea_nipa' ? [['q', '1'], ['q', '1'], ['q', '1'], ['q', '1']] : null, gdp_release: '2099-01-01', gdp_previous: null, gdp_cell: src === 'omb_historical_tables' ? cell('2', '10.1', 9, 'GDP', String(fy), 'billions') : null, cpi: 50, cpi_months: [], cpi_never: [], cpi_complete: true, cpi_debt_month: null, population: 2e8, population_date: `${fy - 1}-07-01`, population_file: 'x', population_basis: 'resident population', population_substitute: false });
  const P2 = { base: { fiscal_year: 1978, cpi: 50 }, sources: { gdp: { url: 'u', raw_path: 'r', alfred: 'a' }, gdp_early: { edition: 2099 }, cpi: {}, population: [{ file: 'x', title: 'X', url: 'u', raw_path: 'r' }] }, years: [py(1975, 2e9, 'omb_historical_tables'), py(1976, null, null), py(1977, 4e9, 'bea_nipa'), py(1978, 5e12, 'bea_nipa')] };
  const debt = debtChartModel(h, madeUpYear, 'share', P2);
  assert.deepEqual(debt.points, [3e9 / 2e9, null, 3.9e9 / 4e9, 4e12 / 5e12]);
  // The change of GDP is marked between the years drawn either side of it: 1976 is not drawn.
  assert.deepEqual(debt.seams.map((s) => [s.at, s.right]), [[[1977, 1978], "Treasury's statements"], [[1975, 1977], "GDP: OMB's figures before 1977"]]);
  assert.match(debt.caption, /1976 is not drawn: OpenGov has no GDP for fiscal year 1976\./);
  // In view: the year not drawn, as a tag with its reason behind it; whose amounts the line is; no projection asked for, so no tag of one.
  assert.deepEqual(debt.tags.map((t) => [t.rule, t.words, t.body.join('')]), [['absent', '1976 not drawn', '1976 is not drawn: OpenGov has no GDP for fiscal year 1976.']]);
  assert.deepEqual([debt.legend.map((l) => l.label), debt.legendTag, debt.title, debt.when], [['OMB / Treasury'], null, 'Held by the public (budget measure)', '1975–1978']);
  assert.deepEqual(interestChartModel(h, madeUpYear, 'dollars', null).tags, []);
  assert.match(debt.caption, /for 1975, OMB's figure in its Historical Tables, Table 10\.1/);
  assert.equal(debt.mark, 3);
  assert.deepEqual(debt.tip(0), ['Debt owed outside the government, 1975', '150.0% of GDP', "Calculated by OpenGov with OMB's GDP for fiscal year 1975 (Historical Tables, Table 10.1) · OMB Historical Tables (Budget for 2099), Table 7.1, held by the public, at the end of each fiscal year"]);
  assert.equal(debt.tip(3)[2], "Calculated by OpenGov with BEA's GDP for fiscal year 1978 · Treasury, statement of September 1978, Table 6, line 16, at the close of September");
  // An OMB year's pop-up is the published cell; a Treasury year's is its own statement's figure, when the amounts agree.
  assert.equal(textOf(debt.sheet(0).src), 'Exactly $3,000,000,000.00 (published in millions: 3000) · OMB, Historical Tables, Budget for Fiscal Year 2099, Table 7.1, row 40, column “Equals: Held by the Public: Total” · the published workbook ↗ · see the saved data ↗');
  assert.equal(debt.needsYear(0), false);
  assert.equal(debt.needsYear(3), true);
  const file = { fiscal_year: 1978, period: 'October 1977 to September 1978', figures: { 'debt.public_budget': { id: 'debt.public_budget', label: 'Debt held by the public', value: 4e12, desc: 'Line 16.', src: 'mts_table_6', field: 'close_month_acct_bal_amt', date: '1978-09-30', rows: [['16', 'Total Borrowing from the Public', '4000000000000']], calc: 'row', verify_url: 'https://example.invalid/t6', raw_path: 'data/raw/mts_table_6/1978-09-30.json' } } };
  const sheet = debt.sheet(3, file);
  assert.deepEqual([sheet.value, sheet.desc, textOf(sheet.src)], [4e12, 'Line 16.', textOf(sourceOf(file, file.figures['debt.public_budget']))]);
  assert.equal(sheet.conv.text, `${gdpShare(0.8)} of GDP`);
  // In dollars, nothing is left out; interest names Table 3.1 and Table 9.
  const interest = interestChartModel(h, madeUpYear, 'dollars', null);
  assert.deepEqual(interest.points, [1e8, 1e8, 1e8, 2e11]);
  assert.match(interest.caption, /^Before 1978, OMB's Historical Tables \(Budget for Fiscal Year 2099\), Table 3\.1, net interest; from 1978, Treasury's September statements, Table 9, net interest .*Amounts are in dollars of each year\.$/);
  assert.equal(interest.tip(1)[2], 'OMB Historical Tables (Budget for 2099), Table 3.1, net interest');
  assert.equal(textOf(interest.sheet(1).src).split(' · ')[0], 'Exactly $100,000,000.00 (published in millions: 100)');
  // Per person: each year divided by its population.
  assert.deepEqual(interestChartModel(h, madeUpYear, 'per_person', P2).points, [0.5, 0.5, 0.5, 1000]);
  // Without history.json, no chart.
  assert.equal(debtChartModel(null, madeUpYear, 'dollars', null), null);
  assert.equal(interestChartModel({ ...h, years: [] }, madeUpYear, 'dollars', null), null);
});

// ---- The charts since 1940 of the debt and of interest -------------------------------------------------------------

test('the charts since 1940 of the debt and of interest, in every way of showing amounts: every year drawn as the mode shows it, its compiler named, a Treasury year the figure of its own statement, and the year on show marked', { skip: SKIP }, () => {
  const problems = [], first = firstTreasury(H);
  const specs = [['debt', debtChartModel, 'debt_public_budget', 'debt.public_budget', 'Table 7.1', 'Table 6, line 16', true], ['interest', interestChartModel, 'net_interest', NET, 'Table 3.1', 'Table 9', false]];
  for (const [name, make, key, id, ombAt, treasuryAt, stock] of specs) for (const mode of MODES) for (const fy of [index.default_fiscal_year, index.fiscal_years.at(-1).fiscal_year]) {
    const year = years.get(fy), m = make(H, year, mode, shown(mode)), where = `${name} ${mode} ${fy}`;
    assert.deepEqual(m.rows.map((r) => r.fiscal_year), H.years.map((y) => y.fiscal_year), `${where}: the years`);
    m.rows.forEach((r, i) => {
      const y = H.years[i], end = r.fiscal_year >= 1977 ? `${r.fiscal_year}-09` : `${r.fiscal_year}-06`;
      const c = convert(y[key], r.fiscal_year, mode, shown(mode), stock ? { stock: true, month: end } : {});
      if ((c.reason ? null : c.value) !== m.points[i]) problems.push(`${where} ${r.fiscal_year}: drawn at ${m.points[i]}, should be ${c.value ?? null}`);
      const [, amount, hint] = m.tip(i);
      if (amount !== (c.reason ? money(y[key]) : c.text)) problems.push(`${where} ${r.fiscal_year}: the tooltip gives ${amount}`);
      // Before Treasury's, OMB's published cell; from it, Treasury's figure in the year's own file.
      if (r.fiscal_year < first) {
        if (!hint.endsWith(`${ombName(H)}, ${ombAt}${name === 'debt' ? ', held by the public, at the end of each fiscal year' : ', net interest'}`)) problems.push(`${where} ${r.fiscal_year}: ${hint}`);
        const src = textOf(m.sheet(i).src), cl = name === 'debt' ? y.omb.debt.public : y.omb.functions[NET];
        if (cents(cl.value) !== cents(y[key]) || !src.startsWith(`Exactly ${exact(y[key])} (published in millions: ${cl.text}) · OMB, Historical Tables, Budget for Fiscal Year ${H.edition.budget_year}, Table ${cl.table}, row ${cl.row}`)) problems.push(`${where} ${r.fiscal_year}: the pop-up's source is ${src}`);
      } else {
        const file = years.get(r.fiscal_year), f = file?.figures?.[id];
        if (!f || cents(f.value) !== cents(y[key])) problems.push(`${where} ${r.fiscal_year}: ${y[key]} is not ${id} of the year's statement, ${f?.value}`);
        if (!hint.includes(`Treasury, statement of ${month(file.record_date)}, ${treasuryAt}`)) problems.push(`${where} ${r.fiscal_year}: ${hint}`);
        const s = m.sheet(i, file);
        if (!m.needsYear(i) || s.value !== f.value || textOf(s.src) !== textOf(sourceOf(file, f))) problems.push(`${where} ${r.fiscal_year}: the pop-up is not the statement's figure`);
      }
    });
    if (m.mark !== (year.complete ? m.rows.findIndex((r) => r.fiscal_year === fy) : null)) problems.push(`${where}: marks ${m.mark}`);
    if (!m.caption.includes(`Before ${first}, OMB's Historical Tables (Budget for Fiscal Year ${H.edition.budget_year}), ${ombAt}`) || !m.caption.includes(`from ${first}, Treasury's September statements, ${treasuryAt}`)) problems.push(`${where}: the caption does not name both compilers: ${m.caption}`);
    if ((mode === 'dollars') !== m.caption.includes('Amounts are in dollars of each year.')) problems.push(`${where}: the caption on dollars`);
    assert.deepEqual(m.seams, seamsOf(m.rows, m.points.map((p) => p !== null), mode, shown(mode)));
    assert.equal(m.seams[0]?.at.join(), `${first - 1},${first}`, `${where}: the change of compiler`);
  }
  none(problems, 'a chart since 1940');
});

test('the charts since 1940 at 340, 390, 760 and 1280 pixels, with CBO\'s projection and without: every year inside the plot, the amounts up the side inside the chart, year labels that never overlap, the words at a change of source on the chart and apart, the band behind a projection from the newest finished year to the end of the plot', { skip: SKIP }, () => {
  const problems = [], year = years.get(index.default_fiscal_year);
  for (const cbo of [null, PR ? { Pr: PR, after: lastFinished(index) } : null].filter((x, k) => !k || x)) for (const make of [debtChartModel, interestChartModel]) for (const mode of MODES) for (const width of [340, 390, 760, 1280]) {
    const m = make(H, year, mode, shown(mode), cbo), c = sinceChart(m, width), where = `${m.id} ${mode} ${width}${cbo ? ' with CBO' : ''}`;
    const first = m.rows.findIndex((r, i) => m.projected?.(i));
    if (Boolean(c.band) !== first > 0) problems.push(`${where}: the band is ${c.band ? 'drawn without' : 'not drawn with'} a projection`);
    if (c.band && !(c.points[first - 1].x < c.band.x && c.band.x < c.points[first].x && c.band.right === c.right && c.band.top === c.top && c.band.bottom === c.bottom)) problems.push(`${where}: the band does not run from between ${m.rows[first - 1].fiscal_year} and ${m.rows[first].fiscal_year} to the end of the plot`);
    if (cbo && first > 0 && m.rows[first - 1].fiscal_year !== lastFinished(index)) problems.push(`${where}: the projection does not follow the newest finished year`);
    const { width: W, height } = sinceLayout(width);
    if (c.width !== W || c.height !== height || c.width > width - 32) problems.push(`${where}: ${c.width} by ${c.height}`);
    if (width < 760 && c.height !== 240) problems.push(`${where}: not 240 high on a phone`);
    for (const p of c.points) if (p.y !== null && !(p.x >= c.left && p.x <= c.right && p.y >= c.top - 1e-9 && p.y <= c.bottom + 1e-9)) problems.push(`${where}: ${m.rows[p.i].fiscal_year} is outside the plot`);
    for (const g of c.grid) if (c.left - 6 - textWidth(g.text, SINCE_TEXT) < 0) problems.push(`${where}: “${g.text}” runs off the left`);
    for (const g of c.grid) if (g.text !== axisWords(Number(g.text.replace(/[$,%−]/g, '').replace(/T$/, 'e12').replace(/B$/, 'e9').replace(/M$/, 'e6')) * (g.text.startsWith('−') ? -1 : 1) / (mode === 'share' ? 100 : 1), mode)) problems.push(`${where}: the amount up the side “${g.text}” is not one of its own`);
    c.labels.forEach((l, i) => { if (i && l.x - c.labels[i - 1].x < textWidth(l.text, SINCE_TEXT) + 4) problems.push(`${where}: the year labels ${c.labels[i - 1].text} and ${l.text} overlap`); });
    for (const l of c.labels) if (l.x - textWidth(l.text, SINCE_TEXT) / 2 < 0 || l.x + textWidth(l.text, SINCE_TEXT) / 2 > c.width) problems.push(`${where}: the year label ${l.text} runs off the chart`);
    if (c.labels.at(-1)?.text !== String(m.rows.at(-1).fiscal_year)) problems.push(`${where}: the newest year has no label`);
    for (const s of c.seams) {
      for (const [w, side] of [[s.left, -1], [s.right, 1]]) if (w && (side < 0 ? s.x - 5 - textWidth(w, SINCE_TEXT) < 0 : s.x + 5 + textWidth(w, SINCE_TEXT) > c.width)) problems.push(`${where}: “${w}” runs off the chart`);
      if (s.y > c.top) problems.push(`${where}: the words at a change of source are inside the plot`);
      if (!s.left && !s.right && m.seams.length) problems.push(`${where}: a change of source has no words`);
      // Each side of a change of source is named: a word on one side alone would leave the other unexplained.
      const sm = m.seams[c.seams.indexOf(s)];
      if (Boolean(s.left) !== Boolean(sm.left ?? sm.short?.[0]) || Boolean(s.right) !== Boolean(sm.right ?? sm.short?.[1])) problems.push(`${where}: the change between ${sm.at.join(' and ')} names only one side`);
    }
    if (new Set(c.seams.map((s) => s.y)).size !== c.seams.length) problems.push(`${where}: two changes of source share a row`);
    // Words on two rows: a line of text is about 1.2 times its size high, so rows closer than that must not share any width.
    const boxes = c.seams.flatMap((s) => [[s.left, -1], [s.right, 1]].filter(([w]) => w).map(([w, side]) => ({ w, y: s.y, l: side < 0 ? s.x - 5 - textWidth(w, SINCE_TEXT) : s.x + 5, r: side < 0 ? s.x - 5 : s.x + 5 + textWidth(w, SINCE_TEXT) })));
    boxes.forEach((p, i) => boxes.slice(i + 1).forEach((q) => { if (Math.abs(p.y - q.y) < SINCE_TEXT * 1.2 && p.l < q.r + 4 && q.l < p.r + 4) problems.push(`${where}: “${p.w}” and “${q.w}” overlap`); }));
    // The pointer picks the year whose point is nearest.
    for (let px = 0; px <= c.width; px += 1) { const i = c.at(px), d = Math.abs(c.points[i].x - px); if (c.points.some((p) => Math.abs(p.x - px) < d - 1e-6)) { problems.push(`${where}: at ${px} the pointer picks ${m.rows[i].fiscal_year}`); break; } }
  }
  none(problems, 'the geometry of a chart since 1940');
  assert.deepEqual(ticks([1940, 1941], 340), [1940, 1941]);
});
