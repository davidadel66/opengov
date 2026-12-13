// The debt section, checked as a reader would see it. This runs the section's own view code (web/debt-views.js) over
// every year of data/export/, and over made-up years for the cases the saved data may not hold: a quarter of Treasury's
// Bulletin with no breakdown of private holders, a year-end the Bulletin has not reached yet, a year without Table 6, a
// deficit Table 6 gives differently, Table 6 amounts below zero, a year in progress. What must hold:
//   - total debt is its two parts, or a tag gives the gap in dollars;
//   - Table 6's six amounts lead to its line 16 to the cent, or a tag gives the gap and its note what in the table does not add up;
//   - the three rows after the steps name both measures of the debt held by the public and every difference, in dollars;
//   - each list adds up to the published amount over it, or a tag gives the gap, and names each row once;
//   - every difference and every second day the notes give is in view as a tag, never only behind an ⓘ;
//   - each step of Table 6 says which way its amount went, as the sign it is printed with does;
//   - the Federal Reserve's holdings say they are calculated and from what;
//   - every block names its day or its months, and every pop-up gives its amount exactly and links its rows;
//   - only total debt is called "total debt outstanding".
// That index.html prints all this, and opens every pop-up, is checked in test/site-page.test.mjs.
// Nothing here expects a particular amount, date or count from the saved data, which is refreshed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { debtView, owedView, holdersView, accountsView, bridgeView, sheetsIn, tagsIn } from '../web/debt-views.js';
import { headline, gapSheet, BRIDGE, BRIDGE_END } from '../web/views.js';
import { money, exact, fileOf, day } from '../web/lib.js';
import { checkTag, bodyText } from '../web/info.js';

// Stand-ins for the few browser objects the view code touches: a link element.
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
const textOf = (parts) => [parts ?? []].flat().map((x) => (typeof x === 'string' ? x : x.text ?? x.textContent)).join('');
const hrefs = (parts) => (parts ?? []).filter((x) => typeof x !== 'string').map((x) => x.attrs.href);
/** Two amounts as the section prints them side by side: short, or both in full when they round alike. */
const shown = (a, b) => (money(a) === money(b) ? exact : money);
/** Which way a step's words say its amount went: 'up' (added, lent), 'down' (taken, repaid), or null for words with no direction. */
const wayOf = (label) => (/^(Added|Loans made|Lent)\b/i.test(label) ? 'up' : /^(Taken|Repaid|Repayments)\b/i.test(label) ? 'down' : null);
const DATE = /(January|February|March|April|May|June|July|August|September|October|November|December) (\d{1,2}, )?\d{4}/;
/** A block's tag whose words match `words`, or null. */
const tagIn = (b, words) => b?.tags?.find((t) => words.test(t.words)) ?? null;
/** "Sep 30", as a tag gives a day. */
const short = (iso) => day(iso, true).replace(/, \d{4}$/, '');

const index = read('index.json');
const holders = fileOf(index, 'debt_holders') ? read(fileOf(index, 'debt_holders')) : null;
const years = index.fiscal_years.map((info) => {
  const year = read(`fiscal-years/${info.fiscal_year}.json`);
  const prev = year.complete || !index.fiscal_years.some((y) => y.fiscal_year === info.fiscal_year - 1) ? null : read(`fiscal-years/${info.fiscal_year - 1}.json`);
  return { year, prev, model: debtView(year, holders, prev) };
});
const blockOf = (model, id) => model?.blocks.find((b) => b.id === id) ?? null;
/**
 * Where a year's list of holders comes from: 'own' where the Bulletin has the fiscal year-end it is for (the year's own,
 * or in a year in progress the one before, with that year to head it), 'waiting' where the Bulletin has not reached that
 * year-end yet and has a quarter broken down by holder, else null. The Bulletin publishes September's quarter about three
 * months after it, so a finished year can be in either case.
 */
function holdersCase(year, prev) {
  if (!holders || !year.figures['debt.public']) return null;
  const d = year.figures['debt.public'].date;
  const end = year.complete ? `${year.fiscal_year}-09-30` : `${d.slice(5) >= '09-30' ? d.slice(0, 4) : Number(d.slice(0, 4)) - 1}-09-30`;
  if (holders.quarters.some((q) => q.end_of_month === end)) {
    if (year.complete) return 'own';
    // A year in progress is headed by the year before's figure for the Debt to the Penny day of that year-end.
    const day0 = holders.fed?.find((x) => x.end_of_month === end)?.made_of.find((m) => /^debt_to_penny/.test(m.source))?.date ?? end;
    return prev?.figures['debt.public']?.date === day0 ? 'own' : null;
  }
  return holders.quarters.every((q) => q.end_of_month < end) && holders.quarters.some((q) => q.detail) ? 'waiting' : null;
}
const none = (problems, what) => assert.equal(problems.length, 0, `${what}: ${problems.length} problems.\n  ${problems.slice(0, 8).join('\n  ')}`);

test('the walk: every year with a debt split has the section, and the blocks its data allows', () => {
  for (const { year, prev, model } of years) {
    const F = year.figures, fy = year.fiscal_year;
    const split = ['debt.total', 'debt.public', 'debt.intragov'].every((id) => F[id]);
    assert.equal(Boolean(model), split, `${fy}`);
    if (!model) continue;
    assert.equal(Boolean(blockOf(model, 'owed')), true, `${fy}: no split of total debt`);
    assert.equal(Boolean(blockOf(model, 'bridge')), [...BRIDGE.map(([id]) => id), BRIDGE_END].every((id) => F[id]), `${fy}: Table 6`);
    assert.equal(Boolean(blockOf(model, 'accounts')), Boolean(year.gov_accounts?.rows?.length), `${fy}: Schedule D`);
    const from = holdersCase(year, prev);
    if (from) assert.ok(blockOf(model, 'holders'), `${fy}: the Bulletin has ${from === 'own' ? 'the year-end' : 'a quarter broken down'} and no list of holders is shown`);
  }
  assert.ok(years.some(({ model }) => model), 'no year has the section');
});

test('total debt is its two parts, owed outside and owed to its own accounts, or a tag gives the gap in dollars; where they are for different days, a tag names both', () => {
  const problems = [];
  let even = 0;
  for (const { year, model } of years) {
    const b = blockOf(model, 'owed');
    if (!b) continue;
    const F = year.figures, fy = year.fiscal_year, total = F['debt.total'];
    // The split leads the section: nothing comes before it.
    if (model.blocks[0] !== b) problems.push(`${fy}: the split of total debt does not lead`);
    if (b.title !== 'Owed to whom' || b.when !== `face value, ${day(F['debt.public'].date)}`) problems.push(`${fy}: the heading is “${b.title} · ${b.when}”`);
    // The heading is total debt as published; the two parts are the published figures.
    if (cents(b.head.sheet.value) !== cents(total.value)) problems.push(`${fy}: the heading is not total debt`);
    if (b.parts.map((p) => cents(p.value)).join() !== [F['debt.public'], F['debt.intragov']].map((f) => cents(f.value)).join()) problems.push(`${fy}: the parts are not the two published figures`);
    const gap = cents(F['debt.public'].value) + cents(F['debt.intragov'].value) - cents(total.value);
    const tag = tagIn(b, /^≠ /);
    if (!gap) { even++; if (tag) problems.push(`${fy}: a gap tag where the parts add up`); }
    else {
      const d = shown(F['debt.public'].value + F['debt.intragov'].value, total.value)(Math.abs(gap) / 100);
      if (!b.note?.includes(d) || !tag || !bodyText(tag.body).includes(d)) problems.push(`${fy}: the parts are ${gap / 100} off total debt and no tag says so: ${b.note}`);
    }
    // Where Debt to the Penny's day is not total debt's own (a year-end on a weekend), both days are named, in view.
    const two = tagIn(b, /^Parts on /);
    if ((F['debt.public'].date !== total.date) !== Boolean(two)) problems.push(`${fy}: total debt and its parts are for ${F['debt.public'].date === total.date ? 'the same day' : 'different days'}, the date tag is ${two?.words}`);
    if (two && (two.words !== `Parts on ${short(F['debt.public'].date)} · total on ${short(total.date)}` || !bodyText(two.body).includes(day(total.date)) || !bodyText(two.body).includes(day(F['debt.public'].date)))) problems.push(`${fy}: “${two.words}”`);
    if (b.background) problems.push(`${fy}: the split has words behind an ⓘ`);
  }
  assert.ok(even > 0, 'no year has parts that add up to total debt exactly');
  none(problems, 'total debt and its two parts');
});

test('Table 6: the six amounts lead from the deficit to line 16 to the cent, or the note gives the gap and what does not add up', () => {
  const problems = [];
  let closes = 0, open = 0;
  for (const { year, model } of years) {
    const b = blockOf(model, 'bridge');
    if (!b) continue;
    const F = year.figures, fy = year.fiscal_year, end = F[BRIDGE_END];
    // Each step is the published figure with the sign Table 6 gives it, and its row says so.
    BRIDGE.forEach(([id, sign], i) => {
      const s = b.steps[i], effect = sign * F[id].value;
      if (cents(s.value) !== cents(effect)) problems.push(`${fy}: step ${i} is ${s.value}, should be ${effect}`);
      if (s.text !== money(Math.abs(effect)) || s.sign !== (i === 0 ? (effect < 0 ? '−' : '') : effect >= 0 ? '+' : '−')) problems.push(`${fy}: step ${i} prints “${s.sign} ${s.text}”`);
      if (cents(s.sheet.value) !== cents(F[id].value)) problems.push(`${fy}: the pop-up of step ${i} is not the published figure`);
      // The row prints the amount without its sign, so its words say which way it went; the pop-up gives the published
      // amount with its sign, so below zero it names no direction.
      const way = wayOf(s.label);
      if (i > 0 && way && way !== (F[id].value < 0 ? 'down' : 'up')) problems.push(`${fy}: step ${i} reads “${s.sign} ${s.label} ${s.text}” for a published ${F[id].value}`);
      if (i > 0 && F[id].value < 0 && wayOf(s.sheet.label)) problems.push(`${fy}: the pop-up of step ${i} is “${s.sheet.label}” for a published ${F[id].value}`);
    });
    if (b.end.sign !== '=' || cents(b.end.value) !== cents(end.value) || b.end.text !== money(end.value)) problems.push(`${fy}: the last line is not line 16 as published`);
    const sum = BRIDGE.reduce((t, [id, sign]) => t + sign * cents(F[id].value), 0);
    const off = tagIn(b, /^Table 6 off by /);
    if (sum === cents(end.value)) { closes++; if (/add up to/.test(b.note ?? '') || off) problems.push(`${fy}: the steps close and the note says they do not`); continue; }
    open++;
    const fmt = shown(sum / 100, end.value), words = `The six amounts add up to ${fmt(sum / 100)}, ${fmt(Math.abs(sum - cents(end.value)) / 100)} ${sum > cents(end.value) ? 'more' : 'less'} than line 16, ${fmt(end.value)}.`;
    if (!b.note?.includes(words) || !off || !bodyText(off.body).includes(words)) problems.push(`${fy}: the steps miss line 16 and no tag's note says “${words}”: ${b.note}`);
    // What in the table does not add up, where OpenGov's checks found it.
    for (const v of year.validations.filter((x) => /^internal\.mts6\./.test(x.check_id) && !['pass', 'skipped'].includes(x.status))) if (!b.note.includes(`“${v.name}” finds it ${exact(Math.abs(v.diff))} out`)) problems.push(`${fy}: the note does not name the check ${v.check_id}`);
  }
  assert.ok(closes > 0, 'no year closes on line 16');
  // Whether the saved data has a year that does not close changes with each download; the made-up case below has one.
  none(problems, `the steps of Table 6 (${closes} years close, ${open} do not)`);
});

test('Table 6\'s deficit beside the one at the top of the page: one sentence names both and the difference when they differ, and nothing when they agree', () => {
  const problems = [];
  for (const { year, model } of years) {
    const b = blockOf(model, 'bridge');
    if (!b) continue;
    const F = year.figures, a = F['financing.deficit'].value, top = -F.balance.value, fy = year.fiscal_year;
    const differ = cents(a) !== cents(top), tag = tagIn(b, /^Table 6 starts ≠ Table 5 by /), says = Boolean(tag) && /Table 6 starts from/.test(b.note ?? '');
    if (differ !== says) { problems.push(`${fy}: Table 6's deficit and the headline ${differ ? 'differ' : 'agree'}, the tag ${says ? 'says they differ' : 'is not there'}`); continue; }
    if (differ) {
      const fmt = shown(a, top);
      for (const w of [fmt(a), fmt(top), fmt(Math.abs(a - top))]) if (!bodyText(tag.body).includes(w)) problems.push(`${fy}: the tag's note lacks ${w}`);
      if (!bodyText(tag.body).includes('published separately')) problems.push(`${fy}: the tag's note does not say the two tables are published separately`);
    }
    if (/It is the same amount as the deficit Table 5/.test(b.steps[0].sheet.desc) === differ) problems.push(`${fy}: the deficit's pop-up says the wrong thing about the headline`);
  }
  none(problems, 'Table 6\'s deficit beside the headline');
});

test('after the steps, three rows: debt held by the public at face value, with a tag naming both measures where they differ; owed to its own accounts; and total debt, with a tag where Historical Debt Outstanding gives another change; every difference in dollars', () => {
  const problems = [];
  let measured = 0;
  for (const { year, model } of years) {
    const b = blockOf(model, 'bridge');
    if (!b) continue;
    const F = year.figures, fy = year.fiscal_year, end = F[BRIDGE_END], face = F['financing.held_by_public'];
    const signed = (v, f = money) => `${v < 0 ? '−' : '+'}${f(Math.abs(v))}`;
    // The rows are lines 4, 5 and 6 of the same table, each with its sign, each opening its own figure.
    const fmt = shown(face.value, end.value);
    const want = [['face', 'At face value', face, signed(face.value, fmt)], ['own', 'Owed to its own accounts', F['financing.intragov'], signed(F['financing.intragov'].value)], ['total', 'Total debt', F['financing.total_securities'], signed(F['financing.total_securities'].value)]];
    if (JSON.stringify(b.after.map((a) => [a.id, a.label, a.text])) !== JSON.stringify(want.map(([id, label, , text]) => [id, label, text]))) problems.push(`${fy}: the rows are ${JSON.stringify(b.after.map((a) => [a.label, a.text]))}`);
    b.after.forEach((a, i) => { if (cents(a.sheet.value) !== cents(want[i]?.[2]?.value) || textOf(a.sheet.src) !== textOf(sheetsIn(model).find((s) => s === a.sheet)?.src)) problems.push(`${fy}: the pop-up of “${a.label}” is not its line`); });
    // Face value against the budget's measure: a tag naming both, with both amounts, and the definition behind it.
    const m = b.after[0].tags.find((t) => t.rule === 'measure');
    if ((cents(face.value) !== cents(end.value)) !== Boolean(m)) problems.push(`${fy}: face value and the budget's measure ${cents(face.value) === cents(end.value) ? 'agree' : 'differ'}, the tag is ${m?.words}`);
    if (m) {
      measured++;
      if (m.words !== `Face value ${signed(face.value, fmt)} · budget measure ${signed(end.value, fmt)}` || m.names.join() !== 'Face value,budget measure') problems.push(`${fy}: “${m.words}”`);
      for (const w of [fmt(Math.abs(face.value)), fmt(Math.abs(face.value - end.value)), fmt(end.value), "The budget's measure counts Treasury securities net of their premium and discount"]) if (!bodyText(m.body).includes(w)) problems.push(`${fy}: the measure tag's note lacks “${w}”`);
    } else if (!b.background.includes('by the same amount (line 4)')) problems.push(`${fy}: face value and the budget's measure agree and nothing says so`);
    // Total debt from Historical Debt Outstanding's two year-ends, where Table 6's line 6 gives a different change.
    const total = F['debt.total'], hdo = b.after[2]?.tags.find((t) => t.rule === 'gap');
    if (year.complete && typeof total.prior === 'number') {
      const moved = cents(total.value) - cents(total.prior), six = cents(F['financing.total_securities'].value);
      if (moved === six) { if (hdo) problems.push(`${fy}: a tag where the two agree`); continue; }
      const f = shown(moved / 100, six / 100), d = f(Math.abs(moved - six) / 100);
      if (!hdo || hdo.words !== `≠ ${Math.abs(moved - six) >= 1e8 ? money(Math.abs(moved - six) / 100) : d}`) { problems.push(`${fy}: the total debt row's tag is “${hdo?.words}”`); continue; }
      for (const w of [exact(total.value), exact(total.prior), f(moved / 100), f(six / 100), d, 'calculated by OpenGov', 'published separately']) if (!bodyText(hdo.body).includes(w)) problems.push(`${fy}: “${bodyText(hdo.body)}” lacks ${w}`);
    } else if (hdo) problems.push(`${fy}: a year in progress compares total debt with Historical Debt Outstanding`);
  }
  assert.ok(measured > 0, 'no year sets face value beside the budget measure');
  none(problems, 'the rows after the steps');
});

test('who holds the debt and which accounts hold the rest: each list adds up to its heading or the note gives the gap, and every row is counted once', () => {
  const problems = [];
  const check = (b, where, rowsWanted) => {
    const all = [...b.items.map((x) => x.value), ...(b.more?.sheet.list.map((x) => x.value) ?? [])];
    if (rowsWanted !== null && all.length !== rowsWanted) problems.push(`${where}: ${all.length} rows listed, ${rowsWanted} published`);
    if (b.more && cents(b.more.value) !== b.more.sheet.list.reduce((t, x) => t + cents(x.value), 0)) problems.push(`${where}: “and more” is not what its list adds up to`);
    if (b.items.length > 6 || (b.more && b.items.length !== 5)) problems.push(`${where}: ${b.items.length} rows shown`);
    const sum = all.reduce((t, v) => t + cents(v), 0), head = cents(b.head.sheet.value);
    return { sum, head };
  };
  for (const { year, prev, model } of years) {
    const fy = year.fiscal_year;
    const h = blockOf(model, 'holders');
    if (h && holdersCase(year, prev) === 'waiting') {
      // The Bulletin has not reached the year-end: the newest quarter broken down, under its own published total held privately, and the note says so.
      const { sum, head } = check(h, `${fy} holders`, null), fmt = shown(sum / 100, head / 100);
      if (!/^Exactly \$[\d,.]+ \(published in billions of dollars, to one decimal: [\d.]+\) · U\.S\. Treasury, Treasury Bulletin, Table OFS-2, /.test(textOf(h.head.sheet.src))) problems.push(`${fy} holders: the heading is not the Bulletin's total held privately`);
      const end = year.complete ? fy : fy - 1;
      if (!h.note.startsWith(`Treasury's Bulletin had not published who held the debt at the end of September ${end} when OpenGov last downloaded it. This is the newest quarter it breaks down, `)) problems.push(`${fy} holders: the note does not say the Bulletin has not reached September ${end}: ${h.note}`);
      if (sum !== head && !bodyText(tagIn(h, /^≠ /)?.body ?? []).includes(`${fmt(sum / 100)}, ${fmt(Math.abs(sum - head) / 100)} ${sum > head ? 'more' : 'less'} than the ${fmt(head / 100)} published as the total held privately`)) problems.push(`${fy} holders: no tag gives the gap: “${h.note}”`);
      if (h.items.some((x) => /Federal Reserve/.test(x.label)) || h.then) problems.push(`${fy} holders: a quarter that is not a year-end lists more than the private holders`);
    } else if (h) {
      const { sum, head } = check(h, `${fy} holders`, null);
      const fmt = shown(sum / 100, head / 100);
      const rows = tagIn(h, /^Rows ≠ heading by /);
      if ((sum !== head) !== Boolean(rows) || (rows && !bodyText(rows.body).includes(`Together these come to ${fmt(sum / 100)}, ${fmt(Math.abs(sum - head) / 100)} ${sum > head ? 'more' : 'less'} than the ${fmt(head / 100)} owed outside the government`))) problems.push(`${fy} holders: off by ${(sum - head) / 100} and the tag is “${rows?.words}”`);
      // Behind its ⓘ: OFS-2 is Treasury's estimate, to $0.1 billion; which year-end, in a year in progress; the Federal Reserve's part calculated.
      if (!h.background.startsWith("Table OFS-2 is Treasury's estimate, to the nearest $0.1 billion.")) problems.push(`${fy} holders: the ⓘ says “${h.background}”`);
      // Headed by the quarter's end; where Debt to the Penny's day is the one before (a weekend), a tag names both.
      const end = year.complete ? `${fy}-09-30` : `${fy - 1}-09-30`, headDay = /on (\d{4}-\d{2}-\d{2})/.exec(textOf(h.head.sheet.src))?.[1];
      if (h.title !== 'Who holds it' || h.when !== day(end)) problems.push(`${fy} holders: the heading is “${h.title} · ${h.when}”`);
      const two = tagIn(h, /^Holders on /);
      if ((headDay !== end) !== Boolean(two) || (two && (two.words !== `Holders on ${short(end)} · heading on ${short(headDay)}` || !bodyText(two.body).includes(day(headDay))))) problems.push(`${fy} holders: the heading's figure is for ${headDay}, the date tag is “${two?.words}”`);
      if (!year.complete && !h.background.includes(`Fiscal year ${fy} is not over`)) problems.push(`${fy} holders: a year in progress does not say whose year-end this is`);
      // Headed by the published amount owed outside the government, on the day the holders are for.
      if (!/^Exactly \$[\d,.]+ · U\.S\. Treasury, Debt to the Penny, debt held by the public on /.test(textOf(h.head.sheet.src))) problems.push(`${fy} holders: the heading is not Debt to the Penny's debt held by the public`);
      if (h.then) {
        const t = check(h.then, `${fy} private holders`, null), f = shown(t.sum / 100, t.head / 100);
        const r = tagIn(h.then, /^≠ /);
        if ((t.sum !== t.head) !== Boolean(r) || (r && !bodyText(r.body).includes(`${f(t.sum / 100)}, ${f(Math.abs(t.sum - t.head) / 100)} ${t.sum > t.head ? 'more' : 'less'} than the ${f(t.head / 100)} published as the total held privately`))) problems.push(`${fy} private holders: the tag is “${r?.words}”`);
        // "(rounding)" only while the gap is within half of OFS-2's last digit for each amount added and the total.
        if (r && /\(rounding\)$/.test(r.words) !== Math.abs(t.sum - t.head) <= (h.then.items.length + (h.then.more?.sheet.list.length ?? 0) + 1) * 0.05e9 * 100) problems.push(`${fy} private holders: “${r.words}”`);
        if (h.then.title !== 'Breakdown as of' || !h.background.includes('not yet who holds it')) problems.push(`${fy} private holders: “${h.then.title}”, and the ⓘ says “${h.background}”`);
      }
    }
    const a = blockOf(model, 'accounts');
    if (a) {
      const ga = year.gov_accounts, leaves = ga.rows.filter((r) => r.leaf && r.close !== null && r.close !== 0);
      const { sum } = check(a, `${fy} accounts`, leaves.length);
      // Each row has its own name, so two rows can be told apart in the list and in "… and N more".
      const names = [...a.items, ...(a.more?.sheet.list ?? [])].map((x) => x.label), twice = names.filter((n, i) => names.indexOf(n) !== i);
      if (twice.length) problems.push(`${fy} accounts: two rows are both called ${twice.join(', ')}`);
      if (sum !== leaves.reduce((t, r) => t + cents(r.close), 0)) problems.push(`${fy} accounts: the rows listed are not Schedule D's rows`);
      const grand = cents(ga.total.value), intra = year.figures['debt.intragov'];
      if ((sum !== grand) !== Boolean(tagIn(a, /^Rows ≠ Schedule D by /)) || (sum !== grand && !a.note?.includes('The accounts listed add up to'))) problems.push(`${fy} accounts: the rows ${sum === grand ? 'add up to' : 'miss'} Schedule D's grand total and the tag is ${tagIn(a, /^Rows/)?.words}`);
      // Headed by what the government owed its own accounts on the same year-end; in a year in progress by Schedule D's own total, with the other named.
      const sameEnd = year.complete && intra.date.slice(0, 7) === ga.record_date.slice(0, 7);
      if (cents(a.head.sheet.value) !== cents(sameEnd ? intra.value : ga.total.value)) problems.push(`${fy} accounts: the heading is ${a.head.sheet.value}`);
      if (sameEnd && grand !== cents(intra.value)) {
        const f = shown(ga.total.value, intra.value);
        const t = tagIn(a, /^Schedule D /), d = (grand - cents(intra.value)) / 100;
        if (!t || t.words !== `Schedule D ${money(ga.total.value)}, off by ${d < 0 ? '−' : '+'}${Math.abs(d) >= 1e6 ? money(Math.abs(d)) : f(Math.abs(d))}` || !bodyText(t.body).includes(`Schedule D lists ${f(ga.total.value)}, ${f(Math.abs(ga.total.value - intra.value))} ${grand > cents(intra.value) ? 'more' : 'less'} than the ${f(intra.value)} owed to the government's own accounts`) || !bodyText(t.body).includes('Schedule D does not say what the difference is.')) problems.push(`${fy} accounts: the tag on Schedule D against the amount owed is “${t?.words}”: “${a.note}”`);
      } else if (tagIn(a, /^Schedule D /)) problems.push(`${fy} accounts: a Schedule D tag where it is the heading's own amount`);
      // In a year in progress: two days in one block, both named in view (the statement's, and Debt to the Penny's), and what was owed on the later.
      const two = tagIn(a, / statement · Debt to the Penny /);
      if (!sameEnd && (!two || two.words !== `${short(ga.record_date)} statement · Debt to the Penny ${short(intra.date)}: ${money(intra.value)}` || !bodyText(two.body).includes(`the government owed its own accounts ${money(intra.value)}`))) problems.push(`${fy} accounts: a year in progress does not name both days and what was owed on the later: “${two?.words}”`);
      if (sameEnd && two) problems.push(`${fy} accounts: two days named where there is one`);
    }
  }
  none(problems, 'the lists');
});

test('the Federal Reserve\'s holdings say they are calculated, and from what: OFS-2\'s figure minus Debt to the Penny\'s, both linked', () => {
  const problems = [];
  let seen = 0;
  for (const { year, model } of years) {
    const h = blockOf(model, 'holders');
    const fed = h && [...h.items, ...(h.more?.sheet.list ?? [])].find((x) => /Federal Reserve/.test(x.label));
    if (!h || !fed) continue;
    const item = h.items.find((x) => x === fed);
    if (!item) continue; // in the "and more" line, whose pop-up is itself calculated
    seen++;
    const src = textOf(fed.sheet.src), entry = holders.fed.find((x) => cents(x.value) === cents(fed.value));
    const [ofs2, penny] = entry.made_of;
    if (!/\(calculated\)$/.test(fed.label)) problems.push(`${year.fiscal_year}: the bar is “${fed.label}”`);
    if (!src.startsWith(`Exactly ${exact(fed.value)} · calculated by OpenGov: Table OFS-2's “${ofs2.name}”, `) || !src.includes(`minus Debt to the Penny's ${penny.name.toLowerCase()}, ${exact(Number(penny.text))} on ${penny.date}`)) problems.push(`${year.fiscal_year}: “${src}”`);
    if (cents(Math.round(Number(ofs2.text) * 10) * 1e8 - Number(penny.text)) !== cents(fed.value)) problems.push(`${year.fiscal_year}: the two parts do not give the amount`);
    for (const u of [ofs2.verify_url, penny.verify_url]) if (!hrefs(fed.sheet.src).includes(u)) problems.push(`${year.fiscal_year}: no link to ${u}`);
  }
  assert.ok(seen > 0 || !holders, 'no Federal Reserve bar was reached');
  none(problems, 'the Federal Reserve');
});

test('every block names its day or its months, and in a year in progress each its own', () => {
  const problems = [];
  for (const { year, model } of years) {
    if (!model) continue;
    for (const b of model.blocks.flatMap((x) => [x, x.then].filter(Boolean))) {
      if (b.kind === 'bridge') { if (b.when !== (year.complete ? `FY${year.fiscal_year}` : `FY${year.fiscal_year} so far, through ${day(year.record_date, true).replace(/ \d+,/, '')}`)) problems.push(`${year.fiscal_year} ${b.id}: “${b.when}” is not the statement's fiscal year and month`); }
      else if (!DATE.test(b.when ?? '')) problems.push(`${year.fiscal_year} ${b.id}: “${b.when}” names no day`);
    }
  }
  none(problems, 'the days of the blocks');
});

test('every pop-up gives its amount exactly and links its rows; only total debt is called "total debt outstanding"', () => {
  const problems = [];
  let total = 0, others = 0;
  for (const { year, prev, model } of years) {
    if (!model) continue;
    const ids = new Set([year, prev].filter(Boolean).map((y) => y.figures['debt.total']?.verify_url));
    for (const s of [...sheetsIn(model), headline(year, null)[2].sheet]) {
      const src = textOf(s.src), where = `${year.fiscal_year} / ${s.label}`;
      if (!src.startsWith(`Exactly ${exact(s.value)}`)) problems.push(`${where}: the source line does not start with the amount: “${src.slice(0, 120)}”`);
      if (!hrefs(s.src).some(Boolean)) problems.push(`${where}: no link`);
      if (/calculated/.test(src) !== /calculated by OpenGov: /.test(src)) problems.push(`${where}: “calculated” without saying by whom`);
      const isTotal = hrefs(s.src).some((u) => ids.has(u));
      isTotal ? total++ : others++;
      if (/total debt outstanding/.test(src) !== isTotal) problems.push(`${where}: ${isTotal ? 'total debt is not' : 'a figure other than total debt is'} called total debt outstanding: “${src.slice(0, 140)}”`);
      if (/money paid out|money collected/.test(src)) problems.push(`${where}: a debt figure is called money paid out or collected`);
    }
  }
  assert.ok(total > 0 && others > 0);
  none(problems, 'the pop-ups of the debt section');
});

// ---- Made-up years -------------------------------------------------------------------------------

const B = 1e9;
const fig = (id, value, more = {}) => ({ id, label: `Label of ${id}`, desc: `About ${id}.`, value, prior: null, src: 'mts_table_6', date: '2030-09-30', field: 'fytd_net_txn_amt', calc: 'row', rows: [['9', `Row of ${id}`, String(value)]], verify_url: `https://example.test/${id}`, raw_path: 'data/raw/x.json', ...more });
/** A finished year 2030: $1,000B of debt ($120B more than a year before), $800B outside and $200B in its own accounts; Table 6 from a $100B deficit to $118B borrowed. */
function madeUpYear() {
  const F = Object.fromEntries([
    fig('debt.total', 1000 * B, { src: 'debt_outstanding', field: 'debt_outstanding_amt', prior: 880 * B, rows: [[null, null, '1000000000000']] }),
    fig('debt.public', 800 * B, { src: 'debt_to_penny_fy_end', field: 'debt_held_public_amt', prior: 700 * B, rows: [[null, null, '800000000000']] }),
    fig('debt.intragov', 200 * B, { src: 'debt_to_penny_fy_end', field: 'intragov_hold_amt', prior: 200 * B, rows: [[null, null, '200000000000']] }),
    fig('balance', -100 * B, { src: 'mts_table_5', field: 'current_fytd_net_outly_amt' }),
    fig('financing.deficit', 100 * B), fig('financing.direct_loans', 20 * B), fig('financing.guaranteed_loans', 5 * B), fig('financing.cash_and_other_assets', 10 * B, { calc: 'sum', formula: 'lines 41 + 42 + 45', rows: [['41', 'Cash', '5000000000'], ['42', 'Securities', '3000000000'], ['45', 'Other', '2000000000']] }),
    fig('financing.other_liabilities', 15 * B), fig('financing.not_applied', 2 * B), fig('financing.borrowing_from_public', 118 * B),
    fig('financing.held_by_public', 117 * B), fig('financing.intragov', 0), fig('financing.total_securities', 117 * B),
  ].map((f) => [f.id, f]));
  const row = (line, name, parent_line, parent_name, close, leaf = true) => ({ line, name, parent_line, parent_name, level: 3, leaf, close, close_text: String(close), begin: close, begin_text: String(close), verify_url: `https://example.test/6d/${line}` });
  return {
    fiscal_year: 2030, complete: true, record_date: '2030-09-30', period: 'October 2029 to September 2030', figures: F, validations: [],
    gov_accounts: { record_date: '2030-09-30', src: 'mts_table_6d', raw_path: 'data/raw/6d.json', verify_url: 'https://example.test/6d', total: { value: 199 * B, text: '199000000000', line: 9 }, trust_funds: { value: 150 * B, text: '', line: 8 }, federal_funds: { value: 49 * B, text: '', line: 4 },
      rows: [row(2, 'Department of Agriculture', 1, 'Federal Funds:', 9 * B), row(3, 'Other', 1, 'Federal Funds:', 40 * B), row(4, 'Total Federal Funds', 1, 'Federal Funds:', 49 * B, false), row(5, 'Department of Agriculture', 7, 'Trust Funds:', 10 * B), row(6, 'Treasury Securities', 5, 'Civil Service Retirement and Disability Fund', 100 * B), row(7, 'Federal Old-Age and Survivors Insurance Trust Fund', 6, 'Social Security Administration:', 40 * B), row(9, 'Grand Total', null, null, 199 * B, false)] },
  };
}
const OWNERS = ['total', 'fed_and_accounts', 'privately_held', 'depository_institutions', 'savings_bonds', 'private_pensions', 'state_local_pensions', 'insurance_companies', 'mutual_funds', 'state_local_governments', 'foreign_and_international', 'other_investors'];
/** The Bulletin's quarters for 2030: June broken down by holder, September with only its totals. */
function madeUpHolders({ septemberDetail = false } = {}) {
  const quarter = (end, texts, detail) => ({ end_of_month: end, issue: '2030-12-31', detail, values: {}, text: Object.fromEntries(OWNERS.map((k) => [k, texts[k] ?? null])), verify_url: `https://example.test/ofs2/${end}` });
  const nine = { depository_institutions: '100.0', savings_bonds: '10.0', private_pensions: '20.0', state_local_pensions: '30.0', insurance_companies: '40.0', mutual_funds: '150.0', state_local_governments: '50.0', foreign_and_international: '150.0', other_investors: '50.1' }; // 600.1
  return {
    source: 'ofs2_ownership', raw_path: 'data/raw/ofs2.json', owners: OWNERS.map((key) => ({ key, label: `Holder ${key}`, published_as: key })),
    quarters: [quarter('2030-06-30', { total: '990.0', fed_and_accounts: '400.0', privately_held: '590.0', ...nine, other_investors: '40.1' }, true), quarter('2030-09-30', { total: '1000.0', fed_and_accounts: '400.0', privately_held: '600.0', ...(septemberDetail ? nine : { savings_bonds: '10.0' }) }, septemberDetail)],
    fed: [{ end_of_month: '2030-09-30', value: 200 * B, unit: 'dollars', calc: 'difference', made_of: [{ name: 'Federal Reserve and Government Accounts', source: 'ofs2_ownership', text: '400.0', unit: 'billions', verify_url: 'https://example.test/ofs2/fed' }, { name: 'Intragovernmental holdings', source: 'debt_to_penny_fy_end', date: '2030-09-30', text: '200000000000.00', unit: 'dollars', verify_url: 'https://example.test/penny' }] }],
  };
}

test('made-up quarter with no breakdown of private holders: the total held privately and the Federal Reserve, then the newest quarter broken down, named', () => {
  const h = holdersView(madeUpYear(), madeUpHolders());
  assert.deepEqual(h.items.map((x) => [x.label, x.text]), [['Privately held (not yet broken down)', '$600B'], ['Federal Reserve (calculated)', '$200B']]);
  assert.equal(h.when, 'September 30, 2030');
  // Behind the ⓘ, in this order: OFS-2 is an estimate to $0.1 billion, the quarter not yet broken down, the Federal Reserve calculated; and here, where the rows meet the heading, that they do.
  assert.equal(h.background, "Table OFS-2 is Treasury's estimate, to the nearest $0.1 billion. For the end of September 2030 the Bulletin gives only the total held privately, not yet who holds it. The newest quarter it breaks down, June 2030, is below. The Federal Reserve's part is calculated by OpenGov: the Bulletin gives it only together with the government's own accounts. Together these come to the $800B owed outside the government on September 30, 2030.");
  assert.deepEqual([h.title, h.tags, h.note], ['Who holds it', [], h.background]);
  // The newest breakdown: June's nine holders under June's own published total, which they miss by $0.1 billion.
  assert.equal(h.then.when, 'June 30, 2030');
  assert.equal(h.then.head.text, '$590B');
  assert.deepEqual([h.then.title, h.then.items.length, h.then.more.label, h.then.more.text], ['Breakdown as of', 5, '+4 more', '$100B']);
  assert.deepEqual(h.then.tags.map((t) => [t.rule, t.words]), [['gap', '≠ $100M (rounding)']]);
  assert.match(bodyText(h.then.tags[0].body), /^Each is given to the nearest \$0\.1 billion: together they come to \$590,100,000,000\.00, \$100,000,000\.00 more than the \$590,000,000,000\.00 published as the total held privately\.$/);
  assert.equal(h.then.note, bodyText(h.then.tags[0].body));
  // A gap wider than rounding could make is not called rounding.
  const wide = madeUpHolders();
  wide.quarters[0].text.privately_held = '580.0';
  assert.deepEqual(holdersView(madeUpYear(), wide).then.tags.map((t) => t.words), ['≠ $10.1B']);
  // Broken down: the Federal Reserve and the nine holders, five shown and the rest added up, $0.1 billion over the heading.
  const d = holdersView(madeUpYear(), madeUpHolders({ septemberDetail: true }));
  assert.equal(d.then, null);
  assert.deepEqual(d.items.map((x) => x.text), ['$200B', '$150B', '$150B', '$100B', '$50.1B']);
  assert.equal(d.more.sheet.list.length, 5);
  assert.deepEqual(d.tags.map((t) => [t.rule, t.words]), [['gap', 'Rows ≠ heading by $100M']]);
  assert.match(bodyText(d.tags[0].body), /^Together these come to \$800,100,000,000\.00, \$100,000,000\.00 more than the \$800,000,000,000\.00 owed outside the government/);
  assert.match(textOf(d.items[0].sheet.src), /^Exactly \$200,000,000,000\.00 · calculated by OpenGov: Table OFS-2's “Federal Reserve and Government Accounts”, \$400,000,000,000\.00 \(published in billions: 400\.0\) at the end of September 2030, minus Debt to the Penny's intragovernmental holdings, \$200,000,000,000\.00 on 2030-09-30 · /);
  assert.match(textOf(d.items[1].sheet.src), /^Exactly \$150,000,000,000\.00 \(published in billions of dollars, to one decimal: 150\.0\) · U\.S\. Treasury, Treasury Bulletin, Table OFS-2, /);
  // A quarter with no Debt to the Penny day: no Federal Reserve bar, and the note says why.
  const noFed = madeUpHolders({ septemberDetail: true });
  noFed.fed = [];
  const n = holdersView(madeUpYear(), noFed);
  assert.ok(!n.items.some((x) => /Federal Reserve/.test(x.label)) && !n.more.sheet.list.some((x) => /Federal Reserve/.test(x.label)));
  // Why the rows miss the heading goes with the tag that says by how much.
  assert.deepEqual(n.tags.map((t) => t.words), ['Rows ≠ heading by $200B']);
  assert.match(bodyText(n.tags[0].body), /^The Federal Reserve's part is not listed: .*\$200B less than the \$800B owed outside/);
  assert.doesNotMatch(n.background, /not listed/);
  // A quarter whose private total is not published either: nothing is printed for it as $0, and the note says what is missing.
  const bare = madeUpHolders();
  bare.quarters[1].text.privately_held = null;
  const nb = holdersView(madeUpYear(), bare);
  assert.deepEqual(nb.items.map((x) => x.label), ['Federal Reserve (calculated)']);
  assert.match(bodyText(nb.tags[0].body), /It gives no amount for Holder privately_held\. Together these come to \$200B, \$600B less than the \$800B owed outside the government/);
  // No file of holders: no block.
  assert.equal(holdersView(madeUpYear(), null), null);
});

test('made-up year in progress: the holders are the last year-end\'s, headed by that day\'s figure, and the accounts by Schedule D\'s own total', () => {
  const last = madeUpYear(), year = madeUpYear();
  Object.assign(year, { fiscal_year: 2031, complete: false, record_date: '2030-10-31', period: 'October 2030 only' });
  for (const id of ['debt.total', 'debt.public', 'debt.intragov']) Object.assign(year.figures[id], { date: '2030-12-01', src: 'debt_to_penny', value: year.figures[id].value + 10 * B });
  year.gov_accounts.record_date = '2030-10-31';
  const h = holdersView(year, madeUpHolders(), last);
  assert.equal(h.head.sheet.value, last.figures['debt.public'].value);
  assert.equal(h.when, 'September 30, 2030');
  assert.match(h.background, /Fiscal year 2031 is not over: September 30, 2030 is the end of fiscal year 2030, the newest year-end OpenGov has from Treasury's Bulletin\./);
  assert.equal(holdersView(year, madeUpHolders(), null), null, 'without the year before there is no figure for that day to head the list');
  const a = accountsView(year);
  assert.equal(a.head.sheet.value, 199 * B);
  assert.equal(a.when, 'statement of October 31, 2030');
  // Two days in one block: both in view.
  assert.deepEqual(a.tags.map((t) => [t.rule, t.words, t.names]), [['date', 'Oct 31 statement · Debt to the Penny Dec 1: $210B', ['Oct 31', 'Dec 1']]]);
  assert.match(a.note, /^On December 1, 2030 the government owed its own accounts \$210B \(Debt to the Penny\)\. Schedule D gives what each account held at the close of October 2030/);
  // No lead: the split of total debt leads, headed by total debt on Debt to the Penny's day.
  const first = debtView(year, madeUpHolders(), last).blocks[0];
  assert.deepEqual([first.id, first.when, first.head.text, first.parts.map((p) => p.text)], ['owed', 'face value, December 1, 2030', '$1.01T', ['$810B', '$210B']]);
  assert.equal(bridgeView(year).when, 'FY2031 so far, through Oct 2030');
  // A quarter after that year-end published (December 2030, broken down): the list is still the year-end's, the one with a figure to head it.
  const later = madeUpHolders({ septemberDetail: true });
  later.quarters.push({ ...later.quarters[1], end_of_month: '2030-12-31', issue: '2031-03-31', verify_url: 'https://example.test/ofs2/2030-12-31' });
  Object.assign(year, { record_date: '2031-02-28', period: 'October 2030 to February 2031' });
  for (const id of ['debt.total', 'debt.public', 'debt.intragov']) year.figures[id].date = '2031-03-31';
  const k = holdersView(year, later, last);
  assert.deepEqual([k.title, k.when, k.head.sheet.value], ['Who holds it', 'September 30, 2030', last.figures['debt.public'].value]);
  assert.ok(debtView(year, later, last).blocks.some((b) => b.id === 'holders'));
});

test('made-up year-end the Bulletin has not reached yet: the newest quarter broken down, under its own total held privately, and one sentence that says so; a year-end missing among later quarters is not called unpublished', () => {
  // The year is finished; the Bulletin's newest quarter is June 2030, broken down.
  const june = madeUpHolders();
  june.quarters = june.quarters.filter((q) => q.end_of_month !== '2030-09-30');
  june.fed = [];
  const h = holdersView(madeUpYear(), june);
  assert.deepEqual([h.id, h.title, h.when, h.head.text, h.head.sheet.label], ['holders', 'Who holds the private part', 'June 30, 2030', '$590B', 'Holder privately_held']);
  assert.match(textOf(h.head.sheet.src), /^Exactly \$590,000,000,000\.00 \(published in billions of dollars, to one decimal: 590\.0\) · U\.S\. Treasury, Treasury Bulletin, Table OFS-2, estimated ownership of Treasury securities at the end of June 2030 /);
  assert.equal(h.background, "Treasury's Bulletin had not published who held the debt at the end of September 2030 when OpenGov last downloaded it. This is the newest quarter it breaks down, June 2030: the part held privately, without the Federal Reserve.");
  assert.equal(h.note, `${h.background} Each is given to the nearest $0.1 billion: together they come to $590,100,000,000.00, $100,000,000.00 more than the $590,000,000,000.00 published as the total held privately.`);
  assert.deepEqual([h.items.length, h.more.label, h.then, h.tags.map((t) => t.words)], [5, '+4 more', null, ['≠ $100M (rounding)']]);
  assert.ok(!h.items.some((x) => /Federal Reserve/.test(x.label)));
  assert.ok(debtView(madeUpYear(), june).blocks.some((b) => b.id === 'holders'));
  // The newest quarter has only its totals (as the Bulletin first publishes one): the newest broken down before it.
  const totals = madeUpHolders();
  totals.quarters = [{ ...totals.quarters[0], end_of_month: '2030-03-31', verify_url: 'https://example.test/ofs2/2030-03-31' }, { ...totals.quarters[1], end_of_month: '2030-06-30' }];
  const t = holdersView(madeUpYear(), totals);
  assert.equal(t.when, 'March 31, 2030');
  assert.match(t.background, /^Treasury's Bulletin had not published who held the debt at the end of September 2030 when OpenGov last downloaded it\. This is the newest quarter it breaks down, March 2030: /);
  // The year in progress after it: the same list, for the year-end before it.
  const now = madeUpYear();
  Object.assign(now, { fiscal_year: 2031, complete: false, record_date: '2030-10-31', period: 'October 2030 only' });
  for (const id of ['debt.total', 'debt.public', 'debt.intragov']) now.figures[id].date = '2030-12-01';
  assert.match(holdersView(now, june, madeUpYear()).background, /^Treasury's Bulletin had not published who held the debt at the end of September 2030 when OpenGov last downloaded it\. This is the newest quarter it breaks down, June 2030: /);
  // A year-end the file skips, with later quarters in it, is not one still to come: no list, and nothing said about publishing.
  const gap = madeUpHolders();
  gap.quarters = [gap.quarters[0], { ...gap.quarters[1], end_of_month: '2030-12-31' }];
  assert.equal(holdersView(madeUpYear(), gap), null);
  // A year before the file's first quarter: no list.
  const old = madeUpYear();
  old.fiscal_year = 2029;
  assert.equal(holdersView(old, madeUpHolders()), null);
});

test('made-up accounts: a row named only "Treasury Securities" or "Other" takes the name above it, a name in both parts of Schedule D says which, and the gap to the amount owed is given', () => {
  const a = accountsView(madeUpYear());
  assert.deepEqual([...a.items, ...(a.more?.sheet.list ?? [])].map((x) => x.label), ['Civil Service Retirement and Disability Fund', 'Other federal funds', 'Social Security retirement fund', 'Department of Agriculture (trust funds)', 'Department of Agriculture (federal funds)']);
  // Schedule D's "Treasury Securities" under an "Other" in each part, beside the "Other" of the federal funds: three names, none twice.
  const others = madeUpYear(), row = (line, name, parent_name, close) => ({ line, name, parent_line: line - 1, parent_name, level: 4, leaf: true, close, close_text: String(close), begin: close, begin_text: String(close), verify_url: `https://example.test/6d/${line}` });
  const kept = others.gov_accounts.rows;
  others.gov_accounts.rows = [row(2, 'Treasury Securities', 'Other', 14 * B), row(3, 'Other', 'Federal Funds:', 26 * B), ...kept.slice(2, -1), row(8, 'Treasury Securities', 'Other', 2 * B), kept.at(-1)];
  const o = accountsView(others), labels = [...o.items, ...(o.more?.sheet.list ?? [])].map((x) => x.label);
  assert.deepEqual(labels.filter((l) => /^Other/.test(l)).sort(), ['Other accounts (federal funds)', 'Other accounts (trust funds)', 'Other federal funds']);
  // Two rows still named alike in the same part give their lines.
  const same = madeUpYear();
  same.gov_accounts.rows = [row(2, 'Treasury Securities', 'Other', 14 * B), row(3, 'Treasury Securities', 'Other', 26 * B), ...same.gov_accounts.rows.slice(2)];
  const sl = accountsView(same);
  assert.deepEqual([...sl.items, ...(sl.more?.sheet.list ?? [])].map((x) => x.label).filter((l) => /^Other/.test(l)).sort(), ['Other accounts (federal funds), line 2', 'Other accounts (federal funds), line 3']);
  assert.match(a.items[0].sheet.desc, /Published as “Treasury Securities” under “Civil Service Retirement and Disability Fund”, in the trust funds part of Schedule D\./);
  assert.equal(a.note, "Schedule D lists $199B, $1.00B less than the $200B owed to the government's own accounts. Schedule D does not say what the difference is.");
  assert.deepEqual(a.tags.map((t) => [t.rule, t.words, bodyText(t.body)]), [['gap', 'Schedule D $199B, off by −$1.00B', a.note]]);
  assert.equal(a.background, null);
  const short = madeUpYear();
  short.gov_accounts.rows = short.gov_accounts.rows.filter((r) => r.line !== 2);
  assert.match(accountsView(short).note, /^The accounts listed add up to \$190B, \$9\.00B less than the \$199B Schedule D gives as its grand total\./);
  assert.deepEqual(accountsView(short).tags.map((t) => t.words), ['Rows ≠ Schedule D by $9.00B', 'Schedule D $199B, off by −$1.00B']);
  assert.deepEqual([a.more, accountsView(short).items.length], [null, 4]);
  const none = madeUpYear();
  none.gov_accounts = null;
  assert.equal(accountsView(none), null);
  assert.ok(!debtView(none).blocks.some((b) => b.id === 'accounts'));
});

test('made-up Table 6: the steps close on line 16; a gap is named in dollars with the check that finds it; a deficit Table 6 gives differently is named beside the headline', () => {
  const year = madeUpYear();
  const b = bridgeView(year);
  assert.equal(b.title, 'Why debt held by the public rose more than the deficit');
  assert.deepEqual(b.steps.map((s) => `${s.sign}${s.text}`), ['$100B', '+$20.0B', '+$5.00B', '+$10.0B', '−$15.0B', '−$2.00B']);
  // The steps close: no tag, and behind the ⓘ only what Table 6 is.
  assert.deepEqual([b.tags, b.note, b.when], [[], b.background, 'FY2030']);
  assert.match(b.background, /^Table 6 of the Monthly Treasury Statement gives the deficit \(its line 49\) and five other amounts/);
  // The three rows after the steps, each a published line with its sign; a tag names both measures, another the other change in total debt.
  assert.deepEqual(b.after.map((a) => [a.label, a.text, a.sheet.value, a.tags.map((t) => [t.rule, t.words])]), [
    ['At face value', '+$117B', 117 * B, [['measure', 'Face value +$117B · budget measure +$118B']]],
    ['Owed to its own accounts', '+$0', 0, []],
    ['Total debt', '+$117B', 117 * B, [['gap', '≠ $3.00B']]],
  ]);
  assert.equal(bodyText(b.after[0].tags[0].body), "At face value, debt held by the public rose by $117B (line 4), $1.00B less than the $118B the budget counts. The budget's measure counts Treasury securities net of their premium and discount, adds securities other agencies issue, and takes away what government accounts hold, net of its discount.");
  assert.match(bodyText(b.after[2].tags[0].body), /^Historical Debt Outstanding's two year-end figures, \$1,000,000,000,000\.00 on 2030-09-30 less \$880,000,000,000\.00 a year earlier, give a change of \$120B \(calculated by OpenGov\), \$3\.00B more than Table 6's \$117B\. The two are published separately\.$/);
  assert.deepEqual(sheetsIn({ blocks: [b] }).slice(-3), b.after.map((a) => a.sheet));
  // Face value and the budget's measure the same: no tag, and the ⓘ says so.
  const level = madeUpYear();
  level.figures['financing.held_by_public'].value = 118 * B;
  assert.deepEqual(bridgeView(level).after[0].tags, []);
  assert.match(bridgeView(level).background, /At face value, debt held by the public rose by the same amount \(line 4\)\.$/);
  // Line 16 a little off the six amounts, as Treasury's own table was in one saved year.
  year.figures[BRIDGE_END].value = 118 * B + 2808672.21;
  year.validations = [{ check_id: 'internal.mts6.49', name: 'Table 6: line 49 equals line 47 plus line 48', status: 'known', diff: 2808672.21 }];
  const t6 = bridgeView(year);
  assert.deepEqual(t6.tags.map((t) => [t.rule, t.words]), [['gap', 'Table 6 off by $2.81M']]);
  assert.equal(bodyText(t6.tags[0].body), 'The six amounts add up to $118,000,000,000.00, $2,808,672.21 less than line 16, $118,002,808,672.21. Table 6 itself does not add up in this statement: OpenGov\'s check “Table 6: line 49 equals line 47 plus line 48” finds it $2,808,672.21 out.');
  assert.equal(t6.note, `${t6.background} ${bodyText(t6.tags[0].body)}`);
  // Table 6's deficit $24.30 off the headline's.
  const off = madeUpYear();
  off.figures['financing.deficit'].value = 100 * B - 24.3;
  off.figures[BRIDGE_END].value = 118 * B - 24.3;
  assert.deepEqual(bridgeView(off).tags.map((t) => [t.rule, t.words, bodyText(t.body)]), [['gap', 'Table 6 starts ≠ Table 5 by $24.30', 'Table 6 starts from $99,999,999,975.70 (its line 49), $24.30 less than the $100,000,000,000.00 deficit that Table 5 of the same statement gives (Borrowed, on Overview). The two tables are published separately, and OpenGov has not found why they differ.']]);
  assert.match(bridgeView(off).steps[0].sheet.desc, /The deficit Table 5 of the same statement gives \(Borrowed, on Overview\) is \$100,000,000,000\.00; the tag under the steps gives the difference\./);
  // A surplus, and borrowing that falls.
  const surplus = madeUpYear();
  surplus.figures['financing.deficit'].value = -50 * B;
  surplus.figures.balance.value = 50 * B;
  surplus.figures[BRIDGE_END].value = -32 * B;
  const s = bridgeView(surplus);
  assert.deepEqual([s.title, s.steps[0].label, s.steps[0].sign], ['From the surplus to borrowing from the public', 'The surplus', '−']);
  // Lending repaid and cash drawn down (published below zero): each row says what happened, each pop-up names the line without a direction.
  const down = madeUpYear();
  down.figures['financing.direct_loans'].value = -20 * B;
  down.figures['financing.cash_and_other_assets'].value = -10 * B;
  down.figures[BRIDGE_END].value = 58 * B;
  const d = bridgeView(down);
  assert.deepEqual(d.steps.slice(1, 4).map((x) => `${x.sign} ${x.label} ${x.text}`), ['− Repaid on federal loans, more than was lent $20.0B', '+ Label of financing.guaranteed_loans $5.00B', "− Taken from Treasury's cash and other assets $10.0B"]);
  assert.deepEqual(d.steps.slice(1, 4).map((x) => [x.sheet.label, x.sheet.value]), [['Net lending through federal loan programs', -20 * B], ['Label of financing.guaranteed_loans', 5 * B], ["Change in Treasury's cash and other assets", -10 * B]]);
  assert.deepEqual([d.tags, d.note], [[], d.background]);
  assert.deepEqual(b.steps.slice(1, 4).map((x) => x.label), ['Label of financing.direct_loans', 'Label of financing.guaranteed_loans', 'Label of financing.cash_and_other_assets'], 'above zero the published label');
  // A sum of rows is labelled calculated, with its lines.
  assert.equal(textOf(b.steps[3].sheet.src), 'Exactly $10,000,000,000.00 · calculated by OpenGov: 3 published rows added together (lines 41 + 42 + 45) · U.S. Treasury, Monthly Treasury Statement, Table 6, change over October 2029 to September 2030 · statement dated 2030-09-30 · see the 3 published rows ↗');
  assert.match(textOf(b.steps[1].sheet.src), /^Exactly \$20,000,000,000\.00 · U\.S\. Treasury, Monthly Treasury Statement, Table 6, line 9 \(Row of financing\.direct_loans\), change over October 2029 to September 2030 · /);
});

test('made-up year without Table 6: no steps, and the pop-up behind "Borrowed" explains the debt in general words; with Table 6 it names its two largest amounts and links the debt section', () => {
  const year = madeUpYear();
  const words = (desc) => textOf(desc);
  const withSix = gapSheet(year);
  assert.ok(Array.isArray(withSix.desc));
  assert.match(words(withSix.desc), /Total debt rose by a different amount, \$120B, in the same year\. Table 6 of the same statement shows why: besides the deficit, the largest amounts were loans made through federal programs \(\+\$20\.0B\) and interest owed but not yet paid, and other liabilities \(−\$15\.0B\)\. Open the Debt tab\.$/);
  // The link opens the Debt tab for the pop-up's own year, whichever year is on show.
  assert.deepEqual(withSix.desc.filter((x) => typeof x !== 'string').map((a) => [a.tag, a.attrs.href, a.textContent]), [['a', `#/debt?fy=${year.fiscal_year}`, 'Open the Debt tab']]);
  for (const id of Object.keys(year.figures)) if (id.startsWith('financing.')) delete year.figures[id];
  assert.equal(bridgeView(year), null);
  assert.ok(!debtView(year).blocks.some((b) => b.kind === 'bridge'));
  assert.equal(gapSheet(year).desc, 'What the government spent in fiscal year 2030, minus what it collected. This is the deficit, and borrowing covers it. Total debt rose by a different amount, $120B, in the same year. Total debt also counts what the government owes its own trust funds, and it moves with the Treasury’s cash balance and federal lending.');
  // A year in progress: total debt is for a later day than the statement runs to, so Table 6 cannot say why it moved. The general words.
  const now = madeUpYear();
  Object.assign(now, { complete: false, record_date: '2030-10-31' });
  for (const id of ['debt.total', 'debt.public', 'debt.intragov']) now.figures[id].date = '2030-12-01';
  const later = gapSheet(now, { value: 880 * B, date: '2029-09-30' });
  assert.equal(typeof later.desc, 'string');
  assert.doesNotMatch(later.desc, /Table 6/);
  assert.match(later.desc, /Total debt is counted to a different date: on December 1, 2030 it was \$120B higher than at the end of fiscal year 2029\. Total debt also counts what the government owes its own trust funds/);
  // Net lending below zero is named for what happened: repaid, more than was lent.
  const repaid = madeUpYear();
  repaid.figures['financing.direct_loans'].value = -40 * B;
  repaid.figures[BRIDGE_END].value = 58 * B;
  assert.match(words(gapSheet(repaid).desc), /the largest amounts were repayments on federal loans, more than was lent \(−\$40\.0B\) and interest owed but not yet paid, and other liabilities \(−\$15\.0B\)\./);
});

test('made-up parts that do not add up to total debt, and a year-end on a weekend: the note gives the gap in dollars and both days', () => {
  const year = madeUpYear();
  year.figures['debt.public'].value = 800 * B - 5;
  for (const id of ['debt.public', 'debt.intragov']) year.figures[id].date = '2030-09-27';
  const b = owedView(year);
  assert.equal(b.when, 'face value, September 27, 2030');
  assert.equal(b.note, "The two parts add up to $999,999,999,995.00, $5.00 less than the $1,000,000,000,000.00 of total debt. Total debt is the figure for September 30, 2030. The two parts are Debt to the Penny's for September 27, 2030, the last day before it that Debt to the Penny gives.");
  // Both in view: the gap in dollars (to the cent below a million), and both days.
  assert.deepEqual(b.tags.map((t) => [t.rule, t.words, t.names ?? null]), [['gap', '≠ $5.00', null], ['date', 'Parts on Sep 27 · total on Sep 30', ['Sep 27', 'Sep 30']]]);
  assert.equal(b.background, null);
  // The pop-ups of the parts are Debt to the Penny's, and do not call themselves total debt.
  assert.deepEqual(b.parts.map((p) => textOf(p.sheet.src)), [
    'Exactly $799,999,999,995.00 · U.S. Treasury, Debt to the Penny, debt held by the public on 2030-09-27 · ',
    "Exactly $200,000,000,000.00 · U.S. Treasury, Debt to the Penny, intragovernmental holdings (owed to the government's own accounts) on 2030-09-27 · ",
  ].map((t) => `${t}see the published row ↗`));
  assert.equal(textOf(b.head.sheet.src), 'Exactly $1,000,000,000,000.00 · U.S. Treasury, total debt outstanding on 2030-09-30 · see the published row ↗');
  // Without the split there is no section.
  delete year.figures['debt.intragov'];
  assert.equal(debtView(year), null);
});
