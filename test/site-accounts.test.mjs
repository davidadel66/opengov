// Inside a purpose: money paid out, account by account, from OMB's Public Budget Database (web/accounts-views.js), and the
// toggle between it and money committed, by program, from USAspending.gov (web/views.js).
// This runs the site's own view code over data/export/: every year, every purpose, both measures. What must hold:
//   - the left node of a purpose opened on money paid out is OMB's own published total for it (Historical Tables, Table 3.2),
//     with its source, and budget authority (Table 5.1) in its pop-up;
//   - the note gives Treasury's amount for the same year and the difference when there is one;
//   - the parts drawn, the parts below zero (counted, not drawn) and OMB's rounding reach that total, and the parts are
//     every subfunction or account OMB lists;
//   - a measure a year or a purpose does not have cannot be chosen, and says why; paid out opens first where both are there;
//   - no level holds both measures.
// Rules 1 to 4 of test/site.test.mjs are checked there under both measures. That index.html draws the toggle and opens an
// account is checked in test/site-page.test.mjs. Nothing here expects an amount, a date or a count from the saved data:
// each check is a relation between the files, and the cases the data may not hold are made up at the end.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { topView, resolve, printed } from '../web/views.js';
import { accountsLevel, offerOf, programOf, MEASURES } from '../web/accounts-views.js';
import { money, exact, month } from '../web/lib.js';
import { DEFAULTS, parseRoute } from '../web/route.js';

// Stand-ins for the few browser objects the view code touches.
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
const wordsOf = (desc) => (typeof desc === 'string' ? desc : textOf(desc));
/** A source line's own lines (the budget authority under an amount), and the part before them. */
const linesOf = (parts) => (parts ?? []).filter((x) => typeof x !== 'string' && x.tag === 'span' && x.attrs.class === 'line');
const firstLine = (parts) => textOf((parts ?? []).filter((x) => !linesOf([x]).length));
const hrefs = (parts) => (parts ?? []).flatMap(function walk(x) { return typeof x === 'string' ? [] : [...(x.tag === 'a' ? [x.attrs.href] : []), ...x.children.flatMap(walk)]; });
const none = (problems, what) => assert.equal(problems.length, 0, `${what}: ${problems.length} problems.\n  ${problems.slice(0, 8).join('\n  ')}`);
/** Two amounts side by side, as the note prints them: short, or both in full where they round to the same short figure. */
const pair = (a, b) => (money(a) === money(b) && cents(a) !== cents(b) ? exact : money);

const index = read('index.json');
const debtBefore = (fy) => { const last = index.fiscal_years.find((y) => y.fiscal_year === fy - 1); return last ? { value: last.debt, date: last.debt_date } : null; };
const lastPaid = Math.max(...index.fiscal_years.filter((y) => y.accounts_file).map((y) => y.fiscal_year));
const firstDetail = index.fiscal_years.find((y) => y.detail_file)?.fiscal_year ?? null;

/**
 * Every purpose of every year, opened in each measure: { fy, info, year, detail, acc, id, measure (as chosen), path, view,
 * f (OMB's function in accounts/), fn (USAspending's) }. A purpose under "Smaller purposes" is opened from inside it.
 */
const opened = [];
for (const info of index.fiscal_years) {
  const fy = info.fiscal_year, year = read(`fiscal-years/${fy}.json`);
  const detail = info.detail_file ? read(info.detail_file) : null, acc = info.accounts_file ? read(info.accounts_file) : null;
  for (const measure of MEASURES) {
    const top = () => topView(year, detail, 'purpose', debtBefore(fy), programOf(index, fy, acc, measure));
    const first = resolve({ top, path: [] });
    const paths = first.R.flatMap((n) => (n.id === 'flow.other_functions' && n.kids ? resolve({ top, path: [n.id] }).R.filter((x) => x.kids).map((x) => [n.id, x.id]) : n.kids ? [[n.id]] : []));
    for (const path of paths) {
      const id = path.at(-1);
      opened.push({ fy, info, year, detail, acc, id, measure, path, view: resolve({ top, path: [...path] }), top, f: acc?.functions?.[id] ?? null, fn: detail?.functions?.[id] ?? null });
    }
  }
}
const paid = opened.filter((o) => o.view.program?.measure === 'paid');
/** Every level beneath a purpose opened on money paid out, as { o, path, view }: subfunctions, accounts, and groups of smaller ones. */
function below(o) {
  const out = [];
  const visit = (path) => { const view = resolve({ top: o.top, path: [...path] }); out.push({ o, path, view }); for (const n of view.R) if (n.kids) visit([...path, n.id]); };
  visit(o.path);
  return out;
}
const paidViews = paid.filter((o) => o.measure === 'paid').flatMap(below);

test('the walk opens a purpose on OMB\'s accounts in every year that has them, and on USAspending.gov\'s programs in every year that has those', () => {
  for (const info of index.fiscal_years.filter((y) => y.accounts_file)) assert.ok(paid.some((o) => o.fy === info.fiscal_year), `${info.fiscal_year}: no purpose opened on money paid out`);
  for (const info of index.fiscal_years.filter((y) => y.detail_file)) assert.ok(opened.some((o) => o.fy === info.fiscal_year && o.view.program?.measure === 'committed'), `${info.fiscal_year}: no purpose opened on money committed`);
  assert.ok(paidViews.some((v) => /^s\d+$/.test(v.path.at(-1))) || !paid.length, 'no subfunction was opened');
});

test('a purpose opened on money paid out: the left node is OMB\'s published total for it (Table 3.2), with its source, and budget authority (Table 5.1) in its pop-up', () => {
  const problems = [];
  for (const o of paid) {
    const { view, f, acc, fy } = o, c = f.omb_total, left = view.L[0], p = printed(view, left), where = `${fy} ${o.id}`;
    if (view.headL !== 'OMB · paid out') problems.push(`${where}: heading “${view.headL}”`);
    if (cents(view.centerValue) !== cents(c.value) || cents(p.amount) !== cents(c.value) || cents(p.sheet) !== cents(c.value)) problems.push(`${where}: the heading is ${view.centerValue}, the left node ${p.amount}, its pop-up ${p.sheet}; OMB's total is ${c.value}`);
    if (left.fig || left.ch || left.list || left.req) problems.push(`${where}: the left node carries Treasury's statement, its change from last year, its rows or a request`);
    const first = firstLine(left.src);
    const want = `Exactly ${exact(c.value)} (published in ${c.unit}: ${c.text}) · OMB, Historical Tables, Budget for Fiscal Year ${acc.edition}, Table 3.2, row ${c.row}, column ${c.column} (“${c.label}”), net outlays (money paid out`;
    if (!first.startsWith(want)) problems.push(`${where}: the source line “${first}” does not begin “${want}”`);
    if (!first.includes(`fiscal year ${fy}`)) problems.push(`${where}: the source line does not give the year`);
    if (/USAspending|U\.S\. Treasury/.test(textOf(left.src))) problems.push(`${where}: OMB's total names another source`);
    for (const need of [c.url, c.raw_path]) if (!hrefs(left.src).includes(need)) problems.push(`${where}: no link to ${need}`);
    // Budget authority: what laws allowed to be committed, from Table 5.1, with its own source line and its own words.
    const ba = f.budget_authority, line = linesOf(left.src).map((x) => x.textContent);
    if (ba && ba.value !== null) {
      if (line.length !== 1 || !line[0].startsWith(`Budget authority for ${fy}: Exactly ${exact(ba.value)} (published in ${ba.unit}: ${ba.text}) · OMB, Historical Tables, Budget for Fiscal Year ${acc.edition}, Table 5.1, row ${ba.row}`)) problems.push(`${where}: budget authority's line is ${JSON.stringify(line)}`);
      if (!wordsOf(left.desc).includes(`Budget authority for ${fy}: ${money(ba.value)}, what laws allowed the accounts under ${o.year.figures[o.id].label} to commit; it may be paid out over several years.`)) problems.push(`${where}: the pop-up does not say what budget authority is: ${wordsOf(left.desc)}`);
    } else if (line.length) problems.push(`${where}: a budget authority line without budget authority`);
    if (/restat/i.test(`${textOf(left.src)} ${wordsOf(left.desc)}`)) problems.push(`${where}: OMB's total says “restates”, which only Treasury's later statements do here`);
  }
  assert.ok(paid.length > 0 || !index.fiscal_years.some((y) => y.accounts_file), 'no purpose was opened on money paid out');
  none(problems, 'the left node is not OMB\'s total');
});

test('the note gives OMB\'s total and the Budget it is from, Treasury\'s amount for the same year and the difference, and says when the checks record the difference as known', () => {
  const problems = [];
  let differ = 0;
  for (const o of paid) {
    const { view, f, acc, fy, year } = o, note = view.note ?? '', own = f.omb_total.value, t = f.treasury, where = `${fy} ${o.id}`, label = year.figures[o.id].label;
    const released = index.omb_edition?.released;
    const lead = `These are OMB's figures: ${money(own)} paid out under ${label} in fiscal year ${fy}, net of collections, account by account, from the database published with the Budget for Fiscal Year ${acc.edition}${released ? ` (${month(released)})` : ''}.`;
    if (!note.startsWith(lead)) problems.push(`${where}: the note does not begin “${lead}”: ${note}`);
    if (!t) { if (/Treasury/.test(note)) problems.push(`${where}: Treasury is named without an amount of its own`); continue; }
    const [, date, prior] = /statement of (\d{4}-\d{2}-\d{2})(, prior-year column)?/.exec(t.from);
    // The diagram's own figure, where Treasury restated the purpose in a later statement. Any two amounts that would print alike while they differ: all in full.
    const fig = year.figures[o.id], other = date !== fig.date && cents(fig.value) !== cents(t.value);
    const shown = [own, t.value, ...(other ? [fig.value] : [])];
    const show = shown.some((a, i) => shown.some((b, j) => i < j && pair(a, b) === exact)) ? exact : money, d = Math.abs(cents(own) - cents(t.value)) / 100;
    const said = `Treasury's statement of ${month(date)} gives ${show(t.value)} for fiscal year ${fy}${prior ? ' in its prior-year column' : ''}`;
    if (d) {
      differ++;
      const want = `${said}, and OMB ${show(own)}: the two differ by ${(d < 1e6 ? exact : money)(d)}.`;
      if (!note.includes(want)) problems.push(`${where}: the note lacks “${want}”: ${note}`);
    } else if (!note.includes(`${said}, the same amount.`)) problems.push(`${where}: the note does not say Treasury gives the same amount: ${note}`);
    // Where the diagram's figure is another statement's (Treasury restated the purpose), the note gives it too.
    if (other !== note.includes(`The diagram shows Treasury's statement of ${month(fig.date)}, ${show(fig.value)}.`)) problems.push(`${where}: the diagram's ${fig.value} against Treasury's ${t.value}, and the note ${other ? 'does not give' : 'gives'} the diagram's statement, told apart from the other two: ${note}`);
    // The tag in view: both compilers, and where Treasury's amount is another statement's than the diagram's, that statement, so Treasury never gives two amounts unnamed.
    const tag = view.tags.find((x) => x.rule === 'measure') ?? null, lead2 = `${other ? `Treasury (${month(date, true)} statement)` : 'Treasury'} ${money(t.value)} · OMB `;
    if (Boolean(d || other) !== Boolean(tag) || (tag && (!tag.words.startsWith(lead2) || tag.names.join() !== 'Treasury,OMB'))) problems.push(`${where}: Treasury's ${t.value} (${date}) beside the diagram's ${fig.value} (${fig.date}), and the tag is “${tag?.words}”`);
    const known = year.validations.find((v) => v.check_id === `compilation.omb.${o.id}`)?.status === 'known';
    if ((known && d > 0) !== /OpenGov records this difference in its checks/.test(note)) problems.push(`${where}: the check is ${known ? '' : 'not '}known with a difference of ${d}, and the note ${known ? 'does not say so' : 'says it is recorded'}`);
  }
  assert.ok(differ > 0 || !paid.length, 'no purpose with a difference between OMB and Treasury was checked');
  none(problems, 'the note does not set OMB beside Treasury');
});

test('parts plus what is subtracted reach the total: in every level of money paid out, the parts drawn, those below zero and OMB\'s rounding add up to the published amount, and the parts are every subfunction or account OMB lists', () => {
  const problems = [];
  let rounded = 0, belowZero = 0, groups = 0;
  for (const { o, path, view } of paidViews) {
    const where = `${o.fy} ${path.join(' / ')}`, last = path.at(-1), f = o.f;
    // Every level beneath the purpose keeps the purpose's toggle, a group of smaller ones included: a press goes back to the purpose.
    if (view.program?.id !== o.id || view.program.depth !== o.path.length - 1 || view.program.measure !== 'paid') problems.push(`${where}: the toggle is ${JSON.stringify(view.program)}`);
    // Inside a group of smaller ones, the heading is the group's own sum (test/site.test.mjs checks it), so nothing gives
    // the amount of the level the group was made from: no note and no tag of the level's own (the column heading names OMB
    // and the measure).
    if (last === 'other') {
      groups++;
      if (view.note !== null || view.tags.some((t) => t.rule === 'measure')) problems.push(`${where}: inside a group of ${money(view.centerValue)} the note is “${view.note}”, the tags ${JSON.stringify(view.tags.map((t) => t.words))}`);
      if (view.headL !== 'OMB · paid out') problems.push(`${where}: inside a group the heading is “${view.headL}”`);
      continue;
    }
    const sub = /^s\d+$/.test(last) ? f.subfunctions.find((s) => `s${s.code}` === last) : null;
    const split = f.subfunctions.filter((s) => s.amount.value !== null && s.amount.value !== 0).length >= 2;
    // What OMB lists here: the subfunctions with an amount (two or more), or the accounts beneath the purpose or subfunction.
    const listed = sub ? sub.accounts.map((a) => a.value) : split ? f.subfunctions.filter((s) => s.amount.value !== null).map((s) => s.amount.value) : f.subfunctions.flatMap((s) => s.accounts.map((a) => a.value));
    const own = sub ? sub.amount.value : f.omb_total.value;
    if (view.headR !== (sub || !split ? 'Accounts' : 'Subfunctions')) problems.push(`${where}: the level is “${view.headR}”`);
    if (cents(view.centerValue) !== cents(own)) problems.push(`${where}: the heading is ${view.centerValue}, OMB publishes ${own}`);
    // Drawn: everything above zero (a group of the smaller ones included). Below zero: counted in the note. The rest is rounding.
    const up = sum(listed.filter((v) => v > 0)), down = sum(listed.filter((v) => v < 0)), all = up + down;
    if (sum(view.R.map((n) => n.value)) !== up) problems.push(`${where}: the parts drawn add up to ${sum(view.R.map((n) => n.value)) / 100}, those above zero to ${up / 100}`);
    const gaps = view.gaps.map((g) => cents(g.value)).sort((a, b) => a - b), want = [...(down ? [down] : []), ...(cents(own) !== all ? [cents(own) - all] : [])].sort((a, b) => a - b);
    if (gaps.join() !== want.join()) problems.push(`${where}: the note accounts for ${JSON.stringify(gaps)}, should be ${JSON.stringify(want)} (below zero, then rounding)`);
    if (up + down + (cents(own) - all) !== cents(own)) problems.push(`${where}: the parts do not reach the total`);
    if (cents(own) !== all) {
      rounded++;
      if (Math.abs(cents(own) - all) >= 1e8) problems.push(`${where}: OMB's accounts are ${Math.abs(cents(own) - all) / 100} away from its table, more than its rounding to the million`);
      if (!view.note.includes('OMB publishes that table in millions of dollars and its accounts in thousands.')) problems.push(`${where}: the note does not say why the accounts differ from the table`);
    }
    // The parts below zero are named: the three largest, and how many more.
    if (down) {
      belowZero++;
      const names = (sub || !split ? (sub ? sub.accounts : f.subfunctions.flatMap((s) => s.accounts)).map((a) => [a.name, a.value]) : f.subfunctions.filter((s) => s.amount.value !== null).map((s) => [s.title, s.amount.value])).filter(([, v]) => v < 0).sort((a, b) => a[1] - b[1]);
      for (const [name, v] of names.slice(0, 3)) if (!view.note.includes(`${name} (${money(v)})`)) problems.push(`${where}: the note does not name ${name} (${money(v)})`);
      if (names.length > 3 && !view.note.includes(`and ${names.length - 3} more.`)) problems.push(`${where}: the note does not count the other ${names.length - 3} below zero`);
    }
    // A subfunction OMB gives no amount for is named, with what it prints.
    if (!sub && split) for (const s of f.subfunctions.filter((x) => x.amount.value === null)) if (!view.note.includes(`Table 3.2 gives no amount for ${s.title} (published as “${s.amount.text}”).`)) problems.push(`${where}: ${s.title} is not named`);
  }
  // How many of each the saved data holds changes with every edition; the made-up cases below hold both either way.
  assert.ok(paidViews.length === 0 || (belowZero > 0 && groups > 0), `${paidViews.length} levels, ${belowZero} with parts below zero, ${groups} groups of smaller ones, ${rounded} with rounding`);
  none(problems, 'a level of money paid out does not reach its total');
});

test('an account\'s pop-up: the amount exactly, one row as published or OpenGov\'s sum of its rows with each row named, the account and its Treasury account, the workbook and the saved rows, and budget authority where OMB gives it', () => {
  const problems = [];
  let n = 0, summed = 0, authority = 0;
  for (const info of index.fiscal_years.filter((y) => y.accounts_file)) {
    const acc = read(info.accounts_file), year = read(`fiscal-years/${info.fiscal_year}.json`), fy = info.fiscal_year;
    for (const [id, f] of Object.entries(acc.functions)) {
      const parent = { id, label: year.figures[id]?.label ?? f.label, short: f.label, value: 1, color: '#3b8cff' };
      const level = accountsLevel(acc, id, parent, { year });
      // Every account a reader can reach: those of the purpose, or of each subfunction that opens (one with an account above zero).
      const opens = (s) => level.head === 'Accounts' || s.accounts.some((a) => a.value > 0);
      const saved = new Map(f.subfunctions.filter(opens).flatMap((s) => s.accounts.map((a) => [`${level.head === 'Accounts' ? '' : s.code} a${a.key}`, a])));
      const seen = level.head === 'Accounts' ? level.items.map((x) => [` ${x.id}`, x]) : level.items.filter((s) => s.kids).flatMap((s) => s.kids().items.map((x) => [`${s.id.slice(1)} ${x.id}`, x]));
      for (const [key, x] of seen) {
        const a = saved.get(key), where = `${fy} ${id} ${x.label}`;
        if (!a) { problems.push(`${where}: not an account OMB lists here`); continue; }
        n++;
        const src = firstLine(x.src), rows = a.rows;
        if (cents(x.value) !== cents(a.value) || cents(x.value) !== sum(rows.map((r) => Number(r[2]) * 1000))) problems.push(`${where}: ${x.value}, OMB's rows add up to ${sum(rows.map((r) => Number(r[2]) * 1000)) / 100}`);
        const head = rows.length > 1 ? `Exactly ${exact(a.value)} · calculated by OpenGov: ${rows.length} published rows added together · ` : `Exactly ${exact(a.value)} (published in thousands: ${rows[0][2]}) · `;
        if (!src.startsWith(`${head}OMB, Public Budget Database, Budget for Fiscal Year ${acc.edition}, net outlays (money paid out`)) problems.push(`${where}: the source line “${src.slice(0, 200)}”`);
        if (!src.includes(`fiscal year ${fy} · account ${a.key}${a.treasury_account ? ` (Treasury account ${a.treasury_account})` : ''} · `)) problems.push(`${where}: the account is not named as OMB lists it`);
        for (const [r, kind, text] of rows) if (!src.includes(`row ${r} (${kind}): ${text}`)) problems.push(`${where}: row ${r} is not named`);
        if (rows.length > 1) {
          summed++;
          if (x.calc !== 'sum' || x.list?.length !== rows.length || sum(x.list.map((y) => y.value)) !== cents(a.value)) problems.push(`${where}: the pop-up does not list the ${rows.length} rows it adds up`);
          // Each bar: the row, its amount, and the kinds that set it apart from the account's other rows, which tell the bars apart.
          for (const [r, kind, text] of rows) {
            const bar = x.list?.find((y) => y.label.endsWith(`, row ${r}`));
            if (!bar || cents(bar.value) !== cents(Number(text) * 1000) || !bar.label.slice(0, -`, row ${r}`.length).split(' · ').every((part) => kind.split(' · ').includes(part))) problems.push(`${where}: row ${r} is not a bar of its own: ${JSON.stringify(bar)}`);
          }
          const names = x.list?.map((y) => y.label.replace(/, row \d+$/, '')) ?? [];
          if (new Set(names).size !== names.length && new Set(rows.map((r) => r[1])).size === rows.length) problems.push(`${where}: two rows of different kinds have bars of the same name: ${JSON.stringify(names)}`);
        } else if (x.calc !== 'row' || x.list) problems.push(`${where}: one published row is shown as a sum`);
        for (const need of [acc.outlays.url, acc.outlays.raw_path]) if (!hrefs(x.src).includes(need)) problems.push(`${where}: no link to ${need}`);
        const line = linesOf(x.src).map((y) => y.textContent), desc = wordsOf(x.desc);
        if (a.budget_authority !== null && a.budget_authority_rows.length) {
          authority++;
          const r = a.budget_authority_rows;
          const bhead = r.length > 1 ? `Exactly ${exact(a.budget_authority)} · calculated by OpenGov: ${r.length} published rows added together · ` : `Exactly ${exact(a.budget_authority)} (published in thousands: ${r[0][2]}) · `;
          if (line.length !== 1 || !line[0].startsWith(`Budget authority for ${fy}: ${bhead}OMB, Public Budget Database, Budget for Fiscal Year ${acc.edition}, budget authority`)) problems.push(`${where}: budget authority's line ${JSON.stringify(line)}`);
          for (const need of [acc.budget_authority.url, acc.budget_authority.raw_path]) if (!hrefs(x.src).includes(need)) problems.push(`${where}: no link to ${need}`);
          if (!desc.includes(`Budget authority for ${fy}: ${money(a.budget_authority)}, what laws allowed this account to commit; it may be paid out over several years.`)) problems.push(`${where}: the pop-up does not say what budget authority is`);
        } else if (line.length || /Budget authority/.test(desc)) problems.push(`${where}: budget authority without OMB's figure`);
        if (!desc.includes(a.agency)) problems.push(`${where}: the pop-up does not name the agency`);
      }
      if (seen.length !== saved.size) problems.push(`${fy} ${id}: ${seen.length} accounts are offered, OMB lists ${saved.size}`);
    }
  }
  assert.ok(n > 0 || !index.fiscal_years.some((y) => y.accounts_file), 'no account was checked');
  assert.ok((summed > 0 && authority > 0) || n === 0, `${n} accounts, ${summed} added up from several rows, ${authority} with budget authority`);
  none(problems, 'an account\'s pop-up does not say where its amount comes from');
});

test('the toggle: paid out where the year has OMB\'s accounts, committed where it has USAspending.gov\'s programs; a measure that cannot be chosen says why; paid out opens first where both are there, and the reader\'s choice where it can be', () => {
  const problems = [];
  const cases = new Set();
  for (const o of opened) {
    const p = o.view.program, where = `${o.fy} ${o.id} (chosen: ${o.measure})`, label = o.year.figures[o.id].label;
    if (!p) { problems.push(`${where}: a purpose opened without the toggle`); continue; }
    if (p.id !== o.id || p.depth !== o.path.length - 1) problems.push(`${where}: the toggle is for ${p.id} at depth ${p.depth}`);
    // Paid out: where the year has an accounts file and OMB lists something above zero under the purpose.
    const f = o.f, split = f && f.subfunctions.filter((s) => s.amount.value !== null && s.amount.value !== 0).length >= 2;
    const omb = Boolean(f) && (split ? f.subfunctions.some((s) => s.amount.value > 0) : f.subfunctions.some((s) => s.accounts.some((a) => a.value > 0)));
    const paidWhy = o.acc ? (omb ? null : `OMB's database has no account above zero under ${label} in ${o.fy}.`) : o.fy > lastPaid ? `OMB publishes each year's accounts with the next President's budget, so ${o.fy} arrives in spring ${o.fy + 1}. Until then this shows money committed, by program.` : `OpenGov has no OMB accounts saved for ${o.fy}.`;
    // Committed: where the year has USAspending.gov's programs and one above zero under the purpose.
    const usa = Boolean(o.fn) && o.fn.programs.some((x) => x.amount > 0);
    const usaWhy = o.detail ? (usa ? null : `USAspending.gov lists no program above zero under ${label} in ${o.fy}.`) : firstDetail && o.fy < firstDetail ? `USAspending.gov's Spending Explorer starts with ${firstDetail}.` : `OpenGov has no USAspending.gov programs saved for ${o.fy}.`;
    if (p.paid.on !== omb || p.paid.why !== paidWhy) problems.push(`${where}: paid out is ${JSON.stringify(p.paid)}, should be ${JSON.stringify({ on: omb, why: paidWhy })}`);
    if (p.committed.on !== usa || p.committed.why !== usaWhy) problems.push(`${where}: committed is ${JSON.stringify(p.committed)}, should be ${JSON.stringify({ on: usa, why: usaWhy })}`);
    const want = omb && usa ? o.measure : omb ? 'paid' : 'committed';
    if (p.measure !== want) problems.push(`${where}: opens on ${p.measure}, should be ${want}`);
    cases.add(`${omb} ${usa}`);
  }
  // Paid out opens first: the page's default choice, and the default of programOf.
  assert.equal(programOf(index, lastPaid, null).measure, 'paid');
  // The page's state starts from the address's defaults (web/route.js), and an address that does not name a measure opens paid out.
  assert.match(readFileSync(new URL('../index.html', import.meta.url), 'utf8'), /const state = \{ \.\.\.structuredClone\(DEFAULTS\)/, 'the page does not start from the defaults of its address');
  assert.equal(DEFAULTS.measure, 'paid', 'the page does not open a purpose on money paid out first');
  assert.equal(parseRoute('#/overview', { default_fiscal_year: 2030, fiscal_years: [{ fiscal_year: 2030 }] }).measure, 'paid');
  // Which of the four cases the saved years hold changes with the data; the made-up ones below hold each.
  assert.ok(cases.size > 0, 'no purpose was opened');
  none(problems, 'a measure is offered where it cannot be drawn, or is not where it can');
});

test('no level holds both measures: beneath a purpose opened on money paid out nothing names USAspending.gov, and beneath one opened on money committed nothing names OMB', () => {
  const problems = [];
  const visit = (o, path) => {
    const view = resolve({ top: o.top, path: [...path] }), m = view.program.measure, where = `${o.fy} ${path.join(' / ')}`;
    const words = [view.note, view.headL, ...[...view.L, ...view.R].flatMap((n) => [textOf(n.src), wordsOf(n.desc ?? ''), n.req ?? ''])].join(' ');
    if (m === 'paid' && /USAspending|committed \(obligations\)/.test(words)) problems.push(`${where}: money paid out with USAspending.gov's words`);
    if (m === 'committed' && /\bOMB\b|Public Budget Database|Historical Tables/.test(words)) problems.push(`${where}: money committed with OMB's words`);
    if (path.length < 4) for (const n of view.R) if (n.kids) visit(o, [...path, n.id]);
  };
  // The newest year with both, every purpose, a few levels down in each measure.
  const both = Math.max(...index.fiscal_years.filter((y) => y.accounts_file && y.detail_file).map((y) => y.fiscal_year));
  for (const o of opened.filter((x) => x.fy === both)) visit(o, o.path);
  none(problems, 'a level mixes the two measures');
});

// ---- Made-up cases ----------------------------------------------------------------------------------

const cell = (value, label, row, table = '3.2') => ({ value, text: value === null ? '..........' : String(value / 1e6), unit: 'millions', table, row, column: '2030', label, url: `https://example.test/${table}.xlsx`, raw_path: `data/raw/omb/${table}.json` });
const account = (key, name, value, rows = [[100, 'Mandatory · Nongrant · On-budget', String(value / 1000)]], ba = null) => ({ key, treasury_account: key === '001-01-0001' ? null : '075-0001', name, agency: 'Department of Made-Up Affairs', bureau: 'Office of Examples', value, calc: rows.length > 1 ? 'sum' : 'row', rows, budget_authority: ba, budget_authority_rows: ba === null ? [] : [[50, 'Mandatory · On-budget', String(ba / 1000)]] });
/** A made-up year of OMB's accounts: Health split in two subfunctions (and one OMB gives no amount for); Medicare in one, with accounts below zero. */
function madeUpAccounts({ treasury = 2_000_000_000, medicareTreasury = 900_000_000 } = {}) {
  return {
    fiscal_year: 2030, edition: 2032, source: 'omb_budget_database', measure: 'net outlays', unit: 'thousands of dollars, as published',
    outlays: { url: 'https://example.test/outlays.xlsx', raw_path: 'data/raw/omb_budget_database/2032-outlays.json' }, budget_authority: { url: 'https://example.test/budauth.xlsx', raw_path: 'data/raw/omb_budget_database/2032-budauth.json' },
    functions: {
      'function.health': { code: '550', label: 'Health', omb_total: cell(2_000_000_000, 'Total, Health', 10), budget_authority: cell(2_500_000_000, 'Total, Health', 10, '5.1'), treasury: { value: treasury, figure_id: 'function.health', from: 'statement of 2031-09-30, prior-year column' },
        subfunctions: [
          { code: '551', title: 'Health care services', amount: cell(1_500_000_000, '551 Health care services', 7), accounts: [account('009-38-0512', 'Grants', 1_000_000_000), account('009-38-0515', 'Insurance', 499_600_000, [[101, 'Mandatory · Nongrant · On-budget', '499000'], [102, 'Discretionary · Nongrant · On-budget', '600']], 499_000_000)] },
          { code: '552', title: 'Health research', amount: cell(500_000_000, '552 Health research', 8), accounts: [account('009-25-0001', 'Research', 500_000_000)] },
          { code: '554', title: 'Consumer safety', amount: cell(null, '554 Consumer safety', 9), accounts: [] },
        ] },
      'function.medicare': { code: '570', label: 'Medicare', omb_total: cell(900_000_000, '571 Medicare', 20), budget_authority: null, treasury: { value: medicareTreasury, figure_id: 'function.medicare', from: 'statement of 2030-09-30' },
        subfunctions: [{ code: '571', title: 'Medicare', amount: cell(900_000_000, '571 Medicare', 20), accounts: [account('001-01-0001', 'Benefits', 1_300_000_000), account('009-38-8004', 'Premiums', -250_000_000), account('009-38-8005', 'Contributions', -100_000_000), account('009-38-8006', 'Recoveries', -30_000_000), account('009-38-8007', 'Fees', -20_000_500)] }] },
    },
  };
}
const fig = (id, label, value, date = '2030-09-30') => ({ id, label, value, prior: null, desc: '', rows: [['1', label, String(value)]], date, verify_url: 'https://example.test/', raw_path: 'data/raw/x.json' });
/** A finished made-up year whose two purposes are Health and Medicare, with the check of each against OMB as given. */
function madeUpYear({ health = 2_000_000_000, checks = [] } = {}) {
  const figures = Object.fromEntries([fig('receipts.total', 'Money in', 2_000_000_000), fig('receipts.individual_income_taxes', 'Individual income taxes', 2_000_000_000), fig('balance', 'Deficit', -900_000_000), fig('flow.deficit', 'Deficit', 900_000_000), fig('outlays.total', 'Money out', 2_900_000_000), fig('function.health', 'Health', health), fig('function.medicare', 'Medicare', 900_000_000)].map((f) => [f.id, f]));
  return { fiscal_year: 2030, complete: true, record_date: '2030-09-30', period: 'October 2029 to September 2030', figures, children: {}, functions: ['function.health', 'function.medicare'], agencies: [], validations: checks,
    flow: { center: 'outlays.total', sources: [{ id: 'receipts.individual_income_taxes' }, { id: 'flow.deficit' }], uses: [{ id: 'function.health' }, { id: 'function.medicare' }] } };
}
const madeUpDetail = () => ({ fiscal_year: 2030, through: '2030-09-30', url: 'https://example.test/spending/', raw_path: 'data/raw/x.json', request: { filters: { fy: '2030', quarter: '4' } },
  functions: { 'function.health': { code: '550', name: 'Health', amount: 3_000_000_000, treasury_net_outlays: 2_000_000_000, other_programs: { count: 0, amount: 0 }, negative_programs: { count: 0, amount: 0 }, programs: [{ id: '1', account_number: '075-0512', name: 'Grants', amount: 3_000_000_000, buys: null }] } } });
const madeUpIndex = (years) => ({ fiscal_years: years.map(([fiscal_year, accounts, detail]) => ({ fiscal_year, accounts_file: accounts ? `accounts/${fiscal_year}.json` : null, detail_file: detail ? `detail/${fiscal_year}.json` : null })), omb_edition: { budget_year: 2032, title: 'Budget', released: '2031-02-02' } });
const open = ({ year = madeUpYear(), acc = madeUpAccounts(), detail = madeUpDetail(), measure = 'paid', index: ix = madeUpIndex([[2029, false, false], [2030, Boolean(acc), Boolean(detail)]]) } = {}, ...path) => resolve({ top: () => topView(year, detail, 'purpose', null, programOf(ix, 2030, acc, measure)), path });

test('made-up purpose split in subfunctions: the level is the subfunctions under OMB\'s total, one OMB gives no amount for is named, and a subfunction opens on its accounts, whose rounding to the million is said in dollars', () => {
  const view = open({}, 'function.health');
  assert.deepEqual([view.headL, view.headR, view.centerValue], ['OMB · paid out', 'Subfunctions', 2_000_000_000]);
  assert.deepEqual(view.R.map((n) => [n.label, n.value]), [['Health care services', 1_500_000_000], ['Health research', 500_000_000]]);
  assert.equal(view.note, 'These are OMB\'s figures: $2.00B paid out under Health in fiscal year 2030, net of collections, account by account, from the database published with the Budget for Fiscal Year 2032 (February 2031). Treasury\'s statement of September 2031 gives $2.00B for fiscal year 2030 in its prior-year column, the same amount. Table 3.2 gives no amount for Consumer safety (published as “..........”).');
  assert.equal(textOf(view.R[0].src), 'Exactly $1,500,000,000.00 (published in millions: 1500) · OMB, Historical Tables, Budget for Fiscal Year 2032, Table 3.2, row 7, column 2030 (“551 Health care services”), net outlays (money paid out, minus collections credited to the accounts), fiscal year 2030 · the published workbook ↗ · see the saved data ↗');
  assert.equal(printed(view, view.R[0]).shareText, '75% of Health');
  // Inside the first: its accounts, which OMB publishes in thousands, add up to $400,000 less than the table's $1.5B in millions.
  const inside = open({}, 'function.health', 's551');
  assert.deepEqual([inside.headR, inside.centerValue, inside.crumbs], ['Accounts', 1_500_000_000, ['Health', 'Health care services']]);
  assert.deepEqual(inside.gaps.map((g) => g.value), [400_000]);
  assert.equal(inside.note, 'These are OMB\'s figures: $1.50B paid out under “Health care services” (subfunction 551 of Health) in fiscal year 2030, account by account, net of collections. OMB\'s accounts here add up to $1,499,600,000.00, $400,000 less than the $1,500,000,000.00 Table 3.2 gives for Health care services: OMB publishes that table in millions of dollars and its accounts in thousands.');
  assert.deepEqual(inside.program, view.program, 'the toggle under a subfunction is the purpose\'s');
  // An account added up from two rows: calculated, each row named, and budget authority with its own line and words.
  const two = inside.R.find((n) => n.label === 'Insurance');
  assert.equal(textOf(two.src), 'Exactly $499,600,000.00 · calculated by OpenGov: 2 published rows added together · OMB, Public Budget Database, Budget for Fiscal Year 2032, net outlays (money paid out, minus collections credited to the accounts), fiscal year 2030 · account 009-38-0515 (Treasury account 075-0001) · 2 rows, in thousands: row 101 (Mandatory · Nongrant · On-budget): 499000; row 102 (Discretionary · Nongrant · On-budget): 600 · the published workbook ↗ · see the saved data ↗Budget authority for 2030: Exactly $499,000,000.00 (published in thousands: 499000) · OMB, Public Budget Database, Budget for Fiscal Year 2032, budget authority (what laws allowed to be committed), fiscal year 2030 · account 009-38-0515 (Treasury account 075-0001) · row 50 (Mandatory · On-budget): 499000 · the published workbook ↗ · see the saved data ↗');
  // Its rows as bars, each named by what sets it apart from the other (the kinds both share are in the source line).
  assert.deepEqual(two.list.map((x) => [x.label, x.value]), [['Mandatory, row 101', 499_000_000], ['Discretionary, row 102', 600_000]]);
  assert.equal(two.desc, 'An account of Office of Examples, Department of Made-Up Affairs. What it paid out under “Health care services” (subfunction 551 of Health) in fiscal year 2030, minus collections credited to it, as OMB\'s Public Budget Database counts it. Budget authority for 2030: $499M, what laws allowed this account to commit; it may be paid out over several years.');
  // The left node of the purpose: OMB's total, and budget authority from Table 5.1 on a line of its own.
  assert.equal(textOf(view.L[0].src), 'Exactly $2,000,000,000.00 (published in millions: 2000) · OMB, Historical Tables, Budget for Fiscal Year 2032, Table 3.2, row 10, column 2030 (“Total, Health”), net outlays (money paid out, minus collections credited to the accounts), fiscal year 2030 · the published workbook ↗ · see the saved data ↗Budget authority for 2030: Exactly $2,500,000,000.00 (published in millions: 2500) · OMB, Historical Tables, Budget for Fiscal Year 2032, Table 5.1, row 10, column 2030 (“Total, Health”), budget authority (what laws allowed to be committed), fiscal year 2030 · the published workbook ↗ · see the saved data ↗');
});

test('made-up purpose in one subfunction: its accounts are the level, those below zero are counted, named and not drawn, and the note gives Treasury\'s amount and the difference', () => {
  const view = open({}, 'function.medicare');
  assert.deepEqual([view.headR, view.centerValue, view.R.map((n) => n.label)], ['Accounts', 900_000_000, ['Benefits']]);
  // 1,300 − 250 − 100 − 30 − 20.0005 = 899.9995 (millions): $500 of rounding, and $400,000,500 subtracted.
  assert.deepEqual(view.gaps.map((g) => g.value).sort((a, b) => a - b), [-400_000_500, 500]);
  // The note: its background, then the note of each tag, each once. The tags keep in view the rounding and what is subtracted, in dollars.
  assert.equal(view.background, 'These are OMB\'s figures: $900M paid out under Medicare in fiscal year 2030, net of collections, account by account, from the database published with the Budget for Fiscal Year 2032 (February 2031). Treasury\'s statement of September 2030 gives $900M for fiscal year 2030, the same amount.');
  assert.deepEqual(view.tags.map((t) => [t.rule, t.words]), [['gap', '≠ $500 (rounding)'], ['gap', 'Parts $1.30B − $400M below zero = $900M']]);
  assert.equal(view.note, 'These are OMB\'s figures: $900M paid out under Medicare in fiscal year 2030, net of collections, account by account, from the database published with the Budget for Fiscal Year 2032 (February 2031). Treasury\'s statement of September 2030 gives $900M for fiscal year 2030, the same amount. OMB\'s accounts here add up to $899,999,500.00, $500 less than the $900,000,000.00 Table 3.2 gives for Medicare: OMB publishes that table in millions of dollars and its accounts in thousands. 4 accounts are below zero, so they are counted and not drawn: the largest are Premiums (−$250M), Contributions (−$100M), Recoveries (−$30.0M) and 1 more. The parts shown add up to $1.30B. $400M of collections and transfers between accounts is subtracted to reach $900M.');
  // An account OMB gives no Treasury account for, and no budget authority: neither is mentioned.
  assert.equal(textOf(view.R[0].src), 'Exactly $1,300,000,000.00 (published in thousands: 1300000) · OMB, Public Budget Database, Budget for Fiscal Year 2032, net outlays (money paid out, minus collections credited to the accounts), fiscal year 2030 · account 001-01-0001 · row 100 (Mandatory · Nongrant · On-budget): 1300000 · the published workbook ↗ · see the saved data ↗');
  assert.equal(printed(view, view.R[0]).shareText, '100% of the $1.30B shown');
  // The left node has no budget authority where Table 5.1 gives none.
  assert.doesNotMatch(textOf(view.L[0].src) + view.L[0].desc, /Budget authority/);
  // Treasury's figure differs: both, and the difference in full under a million. It is the diagram's own statement, so that is not given again.
  const differs = open({ acc: madeUpAccounts({ medicareTreasury: 900_250_000.5 }) }, 'function.medicare');
  assert.match(differs.note, /Treasury's statement of September 2030 gives \$900,250,000\.50 for fiscal year 2030, and OMB \$900,000,000\.00: the two differ by \$250,000\.50\. OMB's accounts/);
  // Two compilers side by side: the tag names both, with the difference; behind it, Treasury's sentences, not in the background.
  assert.deepEqual(differs.tags[0], { rule: 'measure', words: 'Treasury $900M · OMB differs by $250,000.50', body: ["Treasury's statement of September 2030 gives $900,250,000.50 for fiscal year 2030, and OMB $900,000,000.00: the two differ by $250,000.50."], names: ['Treasury', 'OMB'] });
  assert.doesNotMatch(differs.background, /Treasury/);
});

test('made-up notes: the diagram\'s own figure where Treasury restated the purpose, and the checks\' known difference only where the check is known and there is a difference', () => {
  const known = [{ check_id: 'compilation.omb.function.health', status: 'known' }];
  const restated = open({ year: madeUpYear({ health: 2_100_000_000, checks: known }), acc: madeUpAccounts({ treasury: 2_050_000_000 }) }, 'function.health');
  assert.match(restated.note, /Treasury's statement of September 2031 gives \$2\.05B for fiscal year 2030 in its prior-year column, and OMB \$2\.00B: the two differ by \$50\.0M\. The diagram shows Treasury's statement of September 2030, \$2\.10B\. OMB compiles its figures apart from Treasury and can classify an account differently; OpenGov records this difference in its checks, with what is known of its cause\./);
  // The tag names the statement Treasury's amount is from, which is not the diagram's; and says so where OMB's is the same.
  assert.deepEqual(restated.tags.map((x) => [x.rule, x.words, x.names]), [['measure', 'Treasury (Sep 2031 statement) $2.05B · OMB differs by $50.0M', ['Treasury', 'OMB']]]);
  const sameAsOmb = open({ year: madeUpYear({ health: 2_100_000_000 }), acc: madeUpAccounts({ treasury: 2_000_000_000 }) }, 'function.health');
  assert.deepEqual(sameAsOmb.tags.map((x) => [x.rule, x.words]), [['measure', 'Treasury (Sep 2031 statement) $2.00B · OMB the same']]);
  assert.match(sameAsOmb.note, /the same amount\. The diagram shows Treasury's statement of September 2030, \$2\.10B\./);
  assert.doesNotMatch(sameAsOmb.background, /Treasury/, 'the diagram\'s other statement only behind the ⓘ');
  // The diagram's figure rounds to OMB's short figure: all three in full, so they can be told apart.
  assert.match(open({ year: madeUpYear({ health: 2_003_000_000 }), acc: madeUpAccounts({ treasury: 2_050_000_000 }) }, 'function.health').note, /gives \$2,050,000,000\.00 for fiscal year 2030 in its prior-year column, and OMB \$2,000,000,000\.00: the two differ by \$50\.0M\. The diagram shows Treasury's statement of September 2030, \$2,003,000,000\.00\./);
  // The check passes: nothing about the checks. Known but no difference: nothing either.
  assert.doesNotMatch(open({ year: madeUpYear({ checks: [{ check_id: 'compilation.omb.function.health', status: 'pass' }] }), acc: madeUpAccounts({ treasury: 2_050_000_000 }) }, 'function.health').note, /records this difference/);
  assert.doesNotMatch(open({ year: madeUpYear({ checks: known }) }, 'function.health').note, /records this difference|The diagram shows/);
});

test('made-up toggle: paid out first where both are there, the reader\'s choice where it can be, the other where it cannot, and a sentence for each measure that cannot be chosen', () => {
  const both = open({}, 'function.health');
  assert.deepEqual([both.program.measure, both.program.paid, both.program.committed, both.headL], ['paid', { on: true, why: null }, { on: true, why: null }, 'OMB · paid out']);
  const chosen = open({ measure: 'committed' }, 'function.health');
  assert.deepEqual([chosen.program.measure, chosen.headL], ['committed', 'USAspending.gov · committed']);
  assert.match(chosen.note, /^These are USAspending\.gov's figures/);
  // A year before USAspending.gov's first: paid out whatever is chosen, committed with its sentence.
  const early = open({ detail: null, measure: 'committed', index: madeUpIndex([[2030, true, false], [2031, true, true]]) }, 'function.health');
  assert.deepEqual([early.program.measure, early.program.committed], ['paid', { on: false, why: 'USAspending.gov\'s Spending Explorer starts with 2031.' }]);
  // A year after OMB's last: committed, with the sentence on when OMB publishes it.
  const late = open({ acc: null, index: madeUpIndex([[2029, true, true], [2030, false, true]]) }, 'function.health');
  assert.deepEqual([late.program.measure, late.program.paid], ['committed', { on: false, why: 'OMB publishes each year\'s accounts with the next President\'s budget, so 2030 arrives in spring 2031. Until then this shows money committed, by program.' }]);
  // A year with neither file inside the years each covers, and a purpose with nothing above zero in one measure.
  const gap = open({ acc: null, detail: null, index: madeUpIndex([[2029, true, true], [2030, false, false], [2031, true, true]]) });
  assert.equal(gap.R.find((n) => n.id === 'function.health').kids, undefined, 'a purpose with neither measure opens');
  const program = programOf(madeUpIndex([[2029, true, true], [2030, false, false], [2031, true, true]]), 2030, null);
  assert.deepEqual(offerOf(program, madeUpYear(), null, 'function.health'), { measure: null, paid: { on: false, why: 'OpenGov has no OMB accounts saved for 2030.' }, committed: { on: false, why: 'OpenGov has no USAspending.gov programs saved for 2030.' } });
  const acc = madeUpAccounts();
  acc.functions['function.medicare'].subfunctions[0].accounts[0].value = -1;
  const detail = madeUpDetail();
  detail.functions['function.medicare'] = { ...detail.functions['function.health'], programs: [{ id: '2', account_number: '075-8004', name: 'Benefits', amount: -5, buys: null }] };
  assert.deepEqual(offerOf(programOf(madeUpIndex([[2030, true, true]]), 2030, acc), madeUpYear(), detail, 'function.medicare'), { measure: null, paid: { on: false, why: 'OMB\'s database has no account above zero under Medicare in 2030.' }, committed: { on: false, why: 'USAspending.gov lists no program above zero under Medicare in 2030.' } });
  // Where no year has OMB's accounts, a purpose opens on USAspending.gov's programs as before, with no toggle.
  assert.equal(programOf(madeUpIndex([[2030, false, true]]), 2030, null), null);
  const before = resolve({ top: () => topView(madeUpYear(), madeUpDetail(), 'purpose', null, null), path: ['function.health'] });
  assert.deepEqual([before.headL, before.program], ['USAspending.gov · committed', null]);
});
