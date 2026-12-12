// The interest section, checked as a reader would see it. This runs the section's own view code (web/interest-views.js)
// over every year of data/export/ and the saved average interest rates, and over made-up years for the cases the saved
// data may not hold: a line of the statement missing, lines from different statements, other interest above zero, a year
// in progress, interest smaller than every purpose, rates that do not reach the year. What must hold:
//   - interest on Treasury securities, minus what the trust funds received, minus other interest, is the budget's net
//     interest to the cent, and "other interest" says it is calculated, from which three lines, with each line's request;
//   - the lead gives net interest as the same "of every $100" the diagram gives, of total spending, which it names;
//   - the comparison sentence appears only when a purpose cost less, and names the largest that did;
//   - the rate chart draws every month in the file, marks the year's September (in a year in progress its newest month),
//     and says what Treasury's average leaves out; its sentence is true of the file;
//   - every pop-up gives its amount exactly and links its rows.
// That index.html prints all this, and opens every pop-up, is checked in test/site-page.test.mjs.
// Nothing here expects a particular amount, date or count from the saved data, which is refreshed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { interestView, interestLead, interestBridge, bridgeGap, rateModel, rateChart, rateLayout, sheetsIn, GROSS, TRUST, NET, EXCLUDED } from '../web/interest-views.js';
import { topView, printed, of100 } from '../web/views.js';
import { ticks } from '../web/chart-draw.js';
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
const none = (problems, what) => assert.equal(problems.length, 0, `${what}: ${problems.length} problems.\n  ${problems.slice(0, 8).join('\n  ')}`);
const MONTH = /(January|February|March|April|May|June|July|August|September|October|November|December) \d{4}/;
/** "2025-09-30" as "September 2025", worked out here apart from the site's own formatting. */
const named = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

const index = read('index.json');
const rates = fileOf(index, 'interest_rates') ? read(fileOf(index, 'interest_rates')) : null;
const years = index.fiscal_years.map((info) => { const year = read(`fiscal-years/${info.fiscal_year}.json`); return { year, model: interestView(year, rates) }; });
const months = rates ? [...rates.months].sort((a, b) => a.record_date.localeCompare(b.record_date)) : [];

test('the walk: every year with net interest has the section, with the steps and the chart its data allows', () => {
  for (const { year, model } of years) {
    const F = year.figures, fy = year.fiscal_year;
    assert.equal(Boolean(model?.lead), Boolean(F[NET] && F['outlays.total']), `${fy}: the lead`);
    if (!model) continue;
    const three = [GROSS, TRUST, NET].every((id) => F[id]) && new Set([GROSS, TRUST, NET].map((id) => F[id].date)).size === 1;
    assert.equal(Boolean(model.bridge), three, `${fy}: the steps`);
    assert.equal(model.missing === null, three, `${fy}: the sentence in place of the steps`);
    assert.equal(Boolean(model.rates), Boolean(rates?.months?.length), `${fy}: the rate chart`);
  }
  assert.ok(years.some(({ model }) => model?.bridge), 'no year has the steps');
});

test('the steps: interest on Treasury securities, minus what the trust funds received, minus other interest, is net interest to the cent; "other" is calculated from the three lines, each linked', () => {
  const problems = [];
  let positive = 0, negative = 0;
  for (const { year, model } of years) {
    const b = model?.bridge;
    if (!b) continue;
    const F = year.figures, fy = year.fiscal_year, [g, t, o] = b.steps;
    const other = (cents(F[NET].value) - cents(F[GROSS].value) - cents(F[TRUST].value)) / 100;
    // Each step is the published line with its published sign; the third is what is left.
    if (cents(g.value) !== cents(F[GROSS].value) || cents(t.value) !== cents(F[TRUST].value) || cents(o.value) !== cents(other)) problems.push(`${fy}: the steps are ${[g, t, o].map((s) => s.value)}`);
    // gross − trust − other = net, as printed: each amount with its sign.
    const printedSum = [g, t, o].reduce((sum, s) => sum + (s.sign === '−' ? -1 : 1) * cents(Math.abs(s.value)), 0);
    if (printedSum !== cents(F[NET].value) || cents(b.end.value) !== cents(F[NET].value)) problems.push(`${fy}: ${[g, t, o].map((s) => `${s.sign}${Math.abs(s.value)}`).join(' ')} is not ${F[NET].value}`);
    if (b.end.sign !== '=' || b.end.text !== money(F[NET].value) || cents(b.end.sheet.value) !== cents(F[NET].value)) problems.push(`${fy}: the last line is not net interest as published`);
    [g, t, o].forEach((s, i) => { if (s.text !== money(Math.abs(s.value)) || s.sign !== (i === 0 ? (s.value < 0 ? '−' : '') : s.value >= 0 ? '+' : '−')) problems.push(`${fy}: step ${i} prints “${s.sign}${s.text}” for ${s.value}`); });
    // The bars start where the step before ended and stay inside the track.
    for (const s of [...b.steps, b.end]) if (!(s.left >= 0 && s.width >= 0 && s.left + s.width <= 1 + 1e-9)) problems.push(`${fy}: the bar of “${s.label}” runs off its track`);
    // "Other interest" says it is calculated, from which three lines and what each is, with each line's own request.
    const src = textOf(o.sheet.src);
    if (!/\(calculated\)$/.test(o.label)) problems.push(`${fy}: the third step is “${o.label}”`);
    if (!src.startsWith(`Exactly ${exact(other)} · calculated by OpenGov: `)) problems.push(`${fy}: “${src.slice(0, 100)}”`);
    for (const id of [NET, GROSS, TRUST]) {
      if (!src.includes(exact(F[id].value)) || !src.includes(`line ${F[id].rows[0][0]}`)) problems.push(`${fy}: the calculation does not name ${id}, ${exact(F[id].value)}, line ${F[id].rows[0][0]}`);
      if (!hrefs(o.sheet.src).includes(F[id].verify_url)) problems.push(`${fy}: the calculation does not link ${id}'s request`);
    }
    if (src.indexOf(exact(F[NET].value)) > src.indexOf(exact(F[GROSS].value)) || !/, minus .*, minus /.test(src)) problems.push(`${fy}: the calculation is not net minus the two lines: “${src}”`);
    // The note says which lines are published and which is worked out.
    if (!b.note.includes('worked out by OpenGov')) problems.push(`${fy}: the note does not say the third line is worked out`);
    if (b.when !== year.period) problems.push(`${fy}: the steps are for “${b.when}”, not the statement's ${year.period}`);
    other < 0 ? negative++ : positive++;
  }
  assert.ok(positive + negative > 0);
  none(problems, `the steps (${negative} years with other interest below zero, ${positive} at or above)`);
});

test('the lead gives net interest as the diagram\'s "of every $100" of total spending, names both, and says how far a year in progress runs', () => {
  const problems = [];
  for (const { year, model } of years) {
    if (!model?.lead) continue;
    const F = year.figures, fy = year.fiscal_year, first = model.lead[0], words = textOf(first);
    const node = topView(year, null, 'purpose', null).R.find((n) => n.id === NET);
    const share = node ? printed(topView(year, null, 'purpose', null), node).shareText : of100(F[NET].value / F['outlays.total'].value);
    const when = year.complete ? `in fiscal year ${fy}` : `so far in fiscal year ${fy}, through `;
    if (!words.startsWith(`Interest on the debt cost ${money(F[NET].value)} ${when}`)) problems.push(`${fy}: “${words}”`);
    if (!words.includes(`, ${share} of the ${money(F['outlays.total'].value)} the government spent.`)) problems.push(`${fy}: “${words}” does not give the diagram's ${share} of ${money(F['outlays.total'].value)}`);
    const amounts = first.filter((p) => typeof p !== 'string');
    if (amounts.map((a) => cents(a.sheet.value)).join() !== [F[NET], F['outlays.total']].map((f) => cents(f.value)).join()) problems.push(`${fy}: the lead's amounts do not open net interest and total spending`);
    if (amounts[0].sheet.shareText !== share) problems.push(`${fy}: the pop-up of net interest gives ${amounts[0].sheet.shareText}, the diagram ${share}`);
    if (!year.complete && !MONTH.test(words)) problems.push(`${fy}: a year in progress does not say how far it runs`);
  }
  none(problems, 'the lead');
});

test('the comparison sentence appears only when a purpose cost less than interest, and names the largest that did', () => {
  const problems = [];
  let said = 0;
  for (const { year, model } of years) {
    if (!model?.lead) continue;
    const F = year.figures, fy = year.fiscal_year, net = F[NET].value;
    const smaller = year.functions.filter((id) => id !== NET && F[id].value > 0 && cents(F[id].value) < cents(net));
    const second = model.lead[1];
    if (!smaller.length) { if (second) problems.push(`${fy}: “${textOf(second)}”, but no purpose cost less`); continue; }
    if (!second) { problems.push(`${fy}: ${smaller.length} purposes cost less and nothing is said`); continue; }
    said++;
    const named = smaller.find((id) => textOf(second) === `That is more than the ${money(F[id].value)} it spent on ${F[id].label}${year.complete ? '' : ' in the same months'}.`);
    if (!named) { problems.push(`${fy}: “${textOf(second)}” names no smaller purpose`); continue; }
    if (smaller.some((id) => F[id].value > F[named].value)) problems.push(`${fy}: it names ${named}, but a larger purpose also cost less than interest`);
    const amount = second.find((p) => typeof p !== 'string');
    if (cents(amount.sheet.value) !== cents(F[named].value) || amount.text !== money(F[named].value)) problems.push(`${fy}: the amount beside ${F[named].label} is not its own`);
    if (!(cents(F[named].value) < cents(net))) problems.push(`${fy}: ${F[named].label} is not below interest`);
    if (year.complete === /in the same months/.test(textOf(second))) problems.push(`${fy}: “${textOf(second)}”`);
  }
  assert.ok(said > 0, 'no year has a comparison');
  none(problems, 'the comparison');
});

test('the rate chart draws every month in the file, marks the year\'s September (in a year in progress its newest month), and names what Treasury\'s average leaves out', (t) => {
  if (!rates) return t.skip('there is no file of rates');
  const problems = [];
  assert.match(EXCLUDED, /leaves out Treasury Inflation-Protected Securities \(TIPS\) and Floating Rate Notes \(FRN\)/);
  for (const { year, model } of years) {
    const r = model?.rates, fy = year.fiscal_year;
    if (!r) continue;
    if (r.note !== EXCLUDED) problems.push(`${fy}: the caption under the chart is “${r.note}”`);
    // Every month of the file, in order, once.
    if (r.months.map((m) => m.record_date).join() !== months.map((m) => m.record_date).join()) problems.push(`${fy}: the chart does not hold every month of the file`);
    if (r.when !== `end of each month, ${named(months[0].record_date)} to ${named(months.at(-1).record_date)}`) problems.push(`${fy}: the chart is for “${r.when}”`);
    // The month marked: the year's September, or for a year in progress the newest month inside it.
    const inYear = months.filter((m) => m.record_date > `${fy - 1}-09-30` && m.record_date <= `${fy}-09-30`);
    const want = year.complete ? inYear.find((m) => m.record_date.slice(5, 7) === '09') : inYear.at(-1);
    if ((r.mark === null ? null : r.months[r.mark].record_date) !== (want?.record_date ?? null)) problems.push(`${fy}: the chart marks ${r.months[r.mark]?.record_date}, should mark ${want?.record_date}`);
    // The sentence: the marked month's rate as published, then the lowest September in the file, or that this is it.
    const words = textOf(r.caption), amounts = r.caption.filter((p) => typeof p !== 'string');
    if (want && !words.startsWith(`The average rate on all interest-bearing debt was ${want.text.total}% at the end of `)) problems.push(`${fy}: “${words}”`);
    const septs = months.filter((m) => m.record_date.slice(5, 7) === '09');
    const low = Math.min(...septs.map((m) => m.rates.total));
    const lowest = septs.find((m) => m.rates.total === low);
    const isLowest = want?.record_date.slice(5, 7) === '09' && want.rates.total === low;
    const claim = isLowest ? ` That is the lowest at the end of any September from ${septs[0].record_date.slice(0, 4)} to ${septs.at(-1).record_date.slice(0, 4)}.` : ` The lowest at the end of any September from ${septs[0].record_date.slice(0, 4)} to ${septs.at(-1).record_date.slice(0, 4)} was ${lowest.text.total}%, in ${lowest.record_date.slice(0, 4)}.`;
    if (!words.endsWith(claim)) problems.push(`${fy}: “${words}” should end “${claim}”`);
    // Each rate in the sentence opens the pop-up of its own month, which gives it as published and links that month's rows.
    for (const a of amounts) {
      const s = a.sheet, m = months.find((x) => s.label === `Average interest rate, end of ${named(x.record_date)}`);
      if (!m || a.text !== `${m.text.total}%` || s.amountText !== a.text || !textOf(s.src).startsWith(`Exactly ${a.text}`) || !hrefs(s.src).includes(m.verify_url)) problems.push(`${fy}: the pop-up of ${a.text} is not its month's: “${s.label}”`);
      if (!s.desc.includes(EXCLUDED)) problems.push(`${fy}: the pop-up of ${a.text} does not say what the average leaves out`);
    }
  }
  none(problems, 'the rate chart');
});

/** What is wrong with the rate chart's geometry at one width: months missing or outside the plot, labels that overlap or leave the chart, the pointer. */
function geometry(model, width) {
  const problems = [], c = rateChart(model, width), where = `${width}`;
  const LABEL = Number(/\.ratechart text \{[^}]*font-size: (\d+)px/.exec(css)[1]), widthOf = (s) => s.length * 0.63 * LABEL;
  if (c.width > Math.max(340, width) - 32 + 0.5) problems.push(`${where}: the chart is ${c.width} wide`);
  if (c.height !== (Math.max(340, width) < 760 ? 240 : 300)) problems.push(`${where}: the chart is ${c.height} high`);
  for (const l of c.lines) {
    // One point per month, left to right, and a line through every month that has a value.
    if (l.points.length !== model.months.length) problems.push(`${where}: the ${l.key} line has ${l.points.length} points for ${model.months.length} months`);
    l.points.forEach((p, i) => { if (i && p.x <= l.points[i - 1].x) problems.push(`${where}: month ${i} is not right of the one before`); });
    const drawn = new Set(l.runs.flatMap((r) => r.points.map((p) => p.i)));
    model.months.forEach((m, i) => { if ((typeof m.rates[l.key] === 'number') !== drawn.has(i)) problems.push(`${where}: ${m.record_date} is ${drawn.has(i) ? 'drawn without' : 'not drawn with'} a ${l.key} rate`); });
    for (const p of l.points) if (p.y !== null && !(p.x >= c.left && p.x <= c.right && p.y >= c.top && p.y <= c.bottom)) problems.push(`${where}: month ${p.i} is outside the plot`);
    // A higher rate is never drawn lower.
    const by = l.points.filter((p) => p.y !== null).map((p) => [model.months[p.i].rates[l.key], p.y]).sort((a, b) => a[0] - b[0]);
    by.forEach(([, y], i) => { if (i && y > by[i - 1][1]) problems.push(`${where}: a higher ${l.key} rate is drawn lower`); });
  }
  // Year labels sit under their January, inside the chart, never overlapping; the newest January has one.
  c.labels.forEach((l, i) => {
    const m = model.months[c.at(l.x)];
    if (m.record_date.slice(0, 7) !== `${l.text}-01`) problems.push(`${where}: the label ${l.text} is over ${m.record_date}`);
    if (l.x - widthOf(l.text) / 2 < 0 || l.x + widthOf(l.text) / 2 > c.width) problems.push(`${where}: the label ${l.text} leaves the chart`);
    if (i && l.x - c.labels[i - 1].x < widthOf(l.text) / 2 + widthOf(c.labels[i - 1].text) / 2 + 4) problems.push(`${where}: the labels ${c.labels[i - 1].text} and ${l.text} overlap`);
  });
  const januaries = model.months.filter((m) => m.record_date.slice(5, 7) === '01').map((m) => m.record_date.slice(0, 4));
  if (c.labels.at(-1)?.text !== januaries.at(-1)) problems.push(`${where}: the newest January, ${januaries.at(-1)}, has no label`);
  // The percentages up the side fit the left margin, and reach above every rate.
  for (const g of c.grid) if (c.left - 6 - widthOf(g.text) < 0) problems.push(`${where}: the label ${g.text} leaves the chart`);
  if (Math.min(...c.grid.map((g) => g.y)) > Math.min(...c.lines.flatMap((l) => l.points.filter((p) => p.y !== null).map((p) => p.y)))) problems.push(`${where}: a rate is above the highest gridline`);
  // The pointer picks the nearest month anywhere across the chart, and each month's own point picks it.
  for (let px = 0; px <= c.width && problems.length < 20; px += 0.5) {
    const i = c.at(px), gap = Math.abs(c.x(i) - px);
    if (model.months.some((_, k) => Math.abs(c.x(k) - px) < gap - 1e-6)) problems.push(`${where}: at ${px} the pointer picks month ${i}, not the nearest`);
  }
  model.months.forEach((_, i) => { if (c.at(c.x(i)) !== i) problems.push(`${where}: pointing at month ${i}'s own point picks another`); });
  // The mark is over the month on show, on the line of all interest-bearing debt.
  if (model.mark !== null && (c.mark.x !== c.x(model.mark) || c.mark.y !== c.lines.find((l) => l.key === 'total').points[model.mark].y)) problems.push(`${where}: the mark is not on its month`);
  return problems;
}

test('the rate chart at 340, 390, 760 and 1280 pixels: every month inside the plot, labels that never overlap, the pointer on the nearest month', (t) => {
  if (!rates) return t.skip('there is no file of rates');
  const model = years.find(({ model }) => model?.rates)?.model.rates;
  const problems = [];
  for (const width of [340, 390, 760, 1280, 1440]) problems.push(...geometry(model, width));
  none(problems, 'the rate chart');
  // The chart is as wide as the section's column: at most 1280 less the side margins of 3% of the page, between 16 and 44 pixels.
  assert.deepEqual([390, 760, 1440].map((w) => rateLayout(w).width), [358, 714, 1194]);
});

test('every pop-up of the section gives its amount exactly and links its rows; "calculated" always says by whom', () => {
  const problems = [];
  let n = 0;
  for (const { year, model } of years) {
    if (!model) continue;
    for (const s of sheetsIn(model)) {
      n++;
      const src = textOf(s.src), where = `${year.fiscal_year} / ${s.label}`;
      if (!src.startsWith(`Exactly ${s.amountText ?? exact(s.value)}`)) problems.push(`${where}: the source line does not start with the amount: “${src.slice(0, 120)}”`);
      if (!hrefs(s.src).some(Boolean)) problems.push(`${where}: no link`);
      if (/calculated/.test(src) !== /calculated by OpenGov: /.test(src)) problems.push(`${where}: “calculated” without saying by whom`);
      if (/total debt outstanding/.test(src)) problems.push(`${where}: called total debt outstanding`);
    }
  }
  assert.ok(n > 0);
  none(problems, 'the pop-ups of the interest section');
});

// ---- Made-up years -------------------------------------------------------------------------------

const B = 1e9;
const fig = (id, value, more = {}) => ({ id, label: `Label of ${id}`, desc: `About ${id}.`, value, prior: null, src: 'mts_table_5', date: '2030-09-30', field: 'current_fytd_net_outly_amt', calc: 'row', rows: [['7', `Total--Row of ${id}`, String(value)]], verify_url: `https://example.test/${id}`, raw_path: 'data/raw/mts_table_5/2030-09-30.json', ...more });
/** A finished year 2030: $500B of interest on Treasury securities, $100B received by trust funds, $360B of net interest, so $40B of other interest below zero; five purposes. */
function madeUpYear() {
  const F = Object.fromEntries([
    fig(GROSS, 500 * B), fig(TRUST, -100 * B, { rows: [['8', 'Total--Interest Received by Trust Funds', '-100000000000']] }),
    fig(NET, 360 * B, { label: 'Interest on the debt', src: 'mts_table_9', rows: [['31', 'Net Interest', '360000000000']], raw_path: 'data/raw/mts_table_9/2030-09-30.json' }),
    fig('outlays.total', 3000 * B, { label: 'Money out', src: 'mts_table_9' }),
    fig('function.a', 900 * B, { label: 'Purpose A', src: 'mts_table_9' }), fig('function.b', 350 * B, { label: 'Purpose B', src: 'mts_table_9' }), fig('function.c', 359.99 * B, { label: 'Purpose C', src: 'mts_table_9' }),
    fig('function.d', 30 * B, { label: 'Purpose D', src: 'mts_table_9' }), fig('function.e', -50 * B, { label: 'Purpose E', src: 'mts_table_9' }),
  ].map((f) => [f.id, f]));
  return { fiscal_year: 2030, complete: true, record_date: '2030-09-30', period: 'October 2029 to September 2030', figures: F, functions: ['function.a', NET, 'function.c', 'function.b', 'function.d', 'function.e'], validations: [] };
}
/** Rates for September 2028 to October 2030, with Treasury bills missing one month. */
function madeUpRates() {
  const months = [];
  for (let k = 0; k < 26; k++) {
    const y = 2028 + Math.floor((8 + k) / 12), m = ((8 + k) % 12) + 1, end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    const total = (2 + k / 10).toFixed(3), bills = k === 5 ? null : (1 + k / 20).toFixed(3);
    months.push({ record_date: end, rates: { total: Number(total), bills: bills === null ? null : Number(bills) }, text: { total, bills }, verify_url: `https://example.test/rates/${end}` });
  }
  return { title: 'Average Interest Rates on U.S. Treasury Securities', raw_path: 'data/raw/avg_interest_rates.json', series: [{ key: 'total', label: 'All interest-bearing debt', published_as: 'Total Interest-bearing Debt' }, { key: 'bills', label: 'Treasury bills', published_as: 'Treasury Bills' }], months };
}

test('made-up year: the steps close on net interest, other interest is calculated and below zero, and the lead compares with the largest purpose below interest', () => {
  const year = madeUpYear();
  const m = interestView(year, madeUpRates());
  assert.equal(textOf(m.lead[0]), 'Interest on the debt cost $360B in fiscal year 2030, $12 of every $100 of the $3.00T the government spent.');
  // Purpose C is $10 million below interest: it is the one named, not the smaller B, and not A, which cost more.
  assert.equal(textOf(m.lead[1]), 'That is more than the $360B it spent on Purpose C.');
  assert.deepEqual([...m.bridge.steps, m.bridge.end].map((s) => `${s.sign}${s.text}`), ['$500B', '−$100B', '−$40.0B', '=$360B']);
  assert.deepEqual(m.bridge.steps.map((s) => s.value), [500 * B, -100 * B, -40 * B]);
  const other = m.bridge.steps[2].sheet;
  assert.equal(textOf(other.src), 'Exactly −$40,000,000,000.00 · calculated by OpenGov: “Net Interest”, $360,000,000,000.00 (Table 9, line 31), minus “Row of agency.department_of_the_treasury.interest_on_the_public_debt”, $500,000,000,000.00 (Table 5, line 7), minus “Interest Received by Trust Funds”, −$100,000,000,000.00 (Table 5, line 8) · U.S. Treasury, Monthly Treasury Statement, October 2029 to September 2030 · statement dated 2030-09-30 · see Table 9, line 31 ↗ · see Table 5, line 7 ↗ · see Table 5, line 8 ↗ · see the saved Table 9 ↗ · see the saved Table 5 ↗');
  assert.match(other.desc, /It is below zero: the government received more of this interest than it paid, so it is taken away\.$/);
  assert.equal(m.bridge.note, "Treasury's statement gives the first two lines (Table 5, line 7; Table 5, line 8) and the last (Table 9, line 31). The third is what is left, worked out by OpenGov.");
  assert.equal(m.missing, null);
  // The bars: the first runs from nothing to $500B, the trust funds back to $400B, other interest to $360B, and the last from nothing to $360B.
  assert.deepEqual([...m.bridge.steps, m.bridge.end].map((s) => [s.left, s.width]), [[0, 1], [0.8, 0.2], [0.72, 0.08], [0, 0.72]]);
  // Other interest above zero is added, with a plus.
  year.figures[NET].value = 410 * B;
  const up = interestBridge(year);
  assert.deepEqual(up.steps.map((s) => `${s.sign}${s.text}`), ['$500B', '−$100B', '+$10.0B']);
  assert.doesNotMatch(up.steps[2].sheet.desc, /below zero/);
});

test('made-up year: with no purpose below interest there is no comparison; a year in progress says so far and in the same months', () => {
  const small = madeUpYear();
  small.figures[NET].value = 20 * B;
  assert.equal(interestLead(small).length, 1, 'a comparison is made with no purpose below interest');
  const equal = madeUpYear();
  equal.figures['function.c'].value = 360 * B;
  assert.equal(textOf(interestLead(equal)[1]), 'That is more than the $350B it spent on Purpose B.', 'a purpose costing the same as interest is not below it');
  const now = madeUpYear();
  Object.assign(now, { complete: false, record_date: '2030-10-31', period: 'October 2030 only' });
  const lead = interestLead(now).map(textOf);
  assert.equal(lead[0], 'Interest on the debt cost $360B so far in fiscal year 2030, through October 2030, $12 of every $100 of the $3.00T the government spent.');
  assert.equal(lead[1], 'That is more than the $360B it spent on Purpose C in the same months.');
  assert.equal(interestBridge(now).when, 'October 2030 only');
});

test('made-up year missing a line, or with lines from different statements: no steps, and a sentence that says why', () => {
  for (const [id, words] of [[GROSS, 'interest on Treasury securities'], [TRUST, "interest received by the government's own trust funds"], [NET, 'interest on the debt']]) {
    const year = madeUpYear();
    delete year.figures[id];
    const m = interestView(year, madeUpRates());
    assert.equal(m.bridge, null, `steps without ${id}`);
    assert.equal(m.missing, `OpenGov has no figure for ${words} in this year's statement, so the steps from interest on Treasury securities to the budget's figure are not shown.`);
    assert.equal(Boolean(m.lead), id !== NET);
    assert.ok(!sheetsIn(m).some((s) => s.label === 'Other interest, net'));
  }
  const two = madeUpYear();
  delete two.figures[GROSS]; delete two.figures[TRUST];
  assert.match(bridgeGap(two), /^OpenGov has no figure for interest on Treasury securities or interest received by the government's own trust funds in this year's statement/);
  const apart = madeUpYear();
  apart.figures[TRUST].date = '2030-08-31';
  assert.equal(interestBridge(apart), null);
  assert.match(bridgeGap(apart), /^The three lines are from statements of different dates \(2030-09-30, 2030-08-31, 2030-09-30\), so the steps/);
  assert.equal(bridgeGap(madeUpYear()), null);
  // Neither net interest nor the rates: no section.
  const bare = madeUpYear();
  delete bare.figures[NET];
  assert.equal(interestView(bare, null), null);
});

test('made-up rates: every month drawn, a month without a bills rate is a gap in that line only, the mark and the sentence follow the year, and a year the file does not reach says so', () => {
  const R = madeUpRates();
  const r = rateModel(R, madeUpYear());
  assert.equal(r.months.length, 26);
  assert.equal(r.months[r.mark].record_date, '2030-09-30');
  assert.equal(r.when, 'end of each month, September 2028 to October 2030');
  // September 2028 is the lowest September in the file; 2030's is not.
  assert.equal(textOf(r.caption), 'The average rate on all interest-bearing debt was 4.400% at the end of September 2030. The lowest at the end of any September from 2028 to 2030 was 2.000%, in 2028.');
  const first = rateModel(R, { ...madeUpYear(), fiscal_year: 2028 });
  assert.equal(textOf(first.caption), 'The average rate on all interest-bearing debt was 2.000% at the end of September 2028. That is the lowest at the end of any September from 2028 to 2030.');
  const c = rateChart(r, 390);
  assert.deepEqual(c.lines.map((l) => [l.key, l.runs.map((run) => run.points.length)]), [['total', [26]], ['bills', [5, 20]]]);
  assert.deepEqual(c.grid.map((g) => g.text), ['0%', '2%', '4%', '6%']);
  // A year in progress marks its newest month; a year the file does not reach marks nothing and says so.
  const now = rateModel(R, { ...madeUpYear(), fiscal_year: 2031, complete: false });
  assert.equal(now.months[now.mark].record_date, '2030-10-31');
  assert.match(textOf(now.caption), /^The average rate on all interest-bearing debt was 4\.500% at the end of October 2030\. The lowest at the end of any September/);
  const later = rateModel(R, { ...madeUpYear(), fiscal_year: 2032 });
  assert.equal(later.mark, null);
  assert.equal(rateChart(later, 390).mark, null);
  assert.match(textOf(later.caption), /^The rates saved here run from September 2028 to October 2030 and do not include September 2032\./);
  // The pop-up of a month: the rate as published, Treasury bills beside it, the exclusion, and that month's rows.
  const s = r.sheet(r.months[r.mark]);
  assert.deepEqual([s.label, s.amountText, s.chips], ['Average interest rate, end of September 2030', '4.400%', ['Treasury bills 2.200%']]);
  assert.equal(textOf(s.src), 'Exactly 4.400% for all interest-bearing debt and 2.200% for Treasury bills, as published · U.S. Treasury, Average Interest Rates on U.S. Treasury Securities, end of September 2030 · see the published rows ↗ · see the saved data ↗');
  assert.deepEqual(hrefs(s.src), ['https://example.test/rates/2030-09-30', 'data/raw/avg_interest_rates.json']);
  assert.ok(s.desc.includes(EXCLUDED));
  assert.deepEqual(r.tip(5), ['End of February 2029', '2.500% on all interest-bearing debt', 'click for the source']);
  assert.deepEqual(r.sheet(r.months[5]).chips, []);
  assert.equal(rateModel(null, madeUpYear()), null);
  assert.equal(rateModel({ months: [] }, madeUpYear()), null);
  // The geometry holds on the made-up months too.
  for (const width of [340, 390, 760, 1280]) assert.deepEqual(geometry(r, width).slice(0, 5), [], `${width}`);
  assert.deepEqual(ticks([2029, 2030], 390), [2029, 2030]);
});
