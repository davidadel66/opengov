// Inside a purpose, what was paid out, account by account: OMB's figures (accounts/<fy>.json, from the Public Budget
// Database of the Budget OpenGov has pinned), beside the money committed that USAspending.gov reports (web/views.js
// programLevel). The page offers the two as a toggle (#measure); each draws its own level, with its own heading, source
// and note, and no level holds both.
// The paid-out level is the purpose, then its subfunctions where it has two or more with amounts, then its accounts. The
// left node is OMB's own published total (Historical Tables, Table 3.2), never the sum of what is drawn; accounts below
// zero (collections credited to an account, transfers between accounts) are counted and not drawn, as in Treasury's levels.
// Pure, like web/views.js: test/site-accounts.test.mjs runs it over every year of accounts/.

import { h, money, exact, month } from './lib.js';

/** A tag, as web/views.js tagOf makes one (it is not imported: web/views.js imports this file). */
const tagOf = (rule, words, body, names = null) => ({ rule, words, body: [body].flat().filter((x) => x !== null && x !== undefined && x !== ''), ...(names ? { names } : {}) });

const cents = (v) => Math.round(v * 100);
const add = (xs) => xs.reduce((t, v) => t + cents(v), 0) / 100;
/** How to print two amounts set side by side: short, unless both round to the same short figure while they differ, when both are given in full. */
const pairing = (a, b) => (money(a) === money(b) && cents(a) !== cents(b) ? exact : money);
const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
const saved = (path) => link(path, 'see the saved data ↗');
const positive = (xs) => xs.some((x) => x > 0);

/** The two measures inside a purpose: money paid out, account by account (OMB), and money committed, by program (USAspending.gov). */
export const MEASURES = ['paid', 'committed'];
/** The words on the toggle: wide, on a phone, and in full for a screen reader. */
export const MEASURE_WORDS = { paid: ['Paid out · OMB accounts', 'Paid out · OMB', 'Paid out, account by account, from OMB'], committed: ['Committed · USAspending.gov', 'Committed · USAspending', 'Committed, by program, from USAspending.gov'] };

/**
 * What the page knows about the program level for the year on show, or null while no year has OMB's accounts (the toggle
 * is then not offered and a purpose opens on USAspending.gov's programs, as before). `accounts` is the year's
 * accounts/<fy>.json, or null; `measure` is the reader's choice. OMB's last actual year is the newest year with an
 * accounts file; USAspending.gov's first year is the first year with a file of programs.
 */
export function programOf(index, fy, accounts, measure = 'paid') {
  const years = index?.fiscal_years ?? [];
  const paid = years.filter((y) => y.accounts_file);
  if (!paid.length) return null;
  return { fiscal_year: fy, accounts, measure, last: Math.max(...paid.map((y) => y.fiscal_year)), firstDetail: years.find((y) => y.detail_file)?.fiscal_year ?? null, edition: index.omb_edition ?? null };
}

/** Whether OMB's level of a purpose has anything to draw: a subfunction above zero, or where it is not split, an account above zero. */
function paidDraws(acc, fnId) {
  const f = acc?.functions?.[fnId];
  if (!f) return false;
  const subs = withAmounts(f);
  return subs.length >= 2 ? positive(subs.map((s) => s.amount.value)) : positive(f.subfunctions.flatMap((s) => s.accounts.map((a) => a.value)));
}
const withAmounts = (f) => f.subfunctions.filter((s) => s.amount.value !== null && s.amount.value !== 0);

/**
 * Which measures a purpose offers in the year on show, and which one it opens on: { measure, paid: { on, why },
 * committed: { on, why } }. `why` is the sentence a disabled choice gives. The reader's choice opens where it is offered;
 * otherwise the other. `measure` is null when neither can be drawn.
 */
export function offerOf(program, year, detail, fnId) {
  const fy = year.fiscal_year, label = year.figures[fnId]?.label ?? fnId;
  const fn = detail?.functions?.[fnId];
  const paid = program.accounts
    ? (paidDraws(program.accounts, fnId) ? { on: true, why: null } : { on: false, why: `OMB's database has no account above zero under ${label} in ${fy}.` })
    : { on: false, why: fy > program.last ? `OMB publishes each year's accounts with the next President's budget, so ${fy} arrives in spring ${fy + 1}. Until then this shows money committed, by program.` : `OpenGov has no OMB accounts saved for ${fy}.` };
  const committed = detail
    ? (fn && positive(fn.programs.map((p) => p.amount)) ? { on: true, why: null } : { on: false, why: `USAspending.gov lists no program above zero under ${label} in ${fy}.` })
    : { on: false, why: program.firstDetail && fy < program.firstDetail ? `USAspending.gov's Spending Explorer starts with ${program.firstDetail}.` : `OpenGov has no USAspending.gov programs saved for ${fy}.` };
  const want = program.measure === 'committed' ? 'committed' : 'paid', other = want === 'paid' ? 'committed' : 'paid';
  const on = { paid, committed };
  return { measure: on[want].on ? want : on[other].on ? other : null, paid, committed };
}

// ---- Where each amount comes from ---------------------------------------------------------------------------

/** OMB's two publications, as a source line names them. */
const tables = (acc) => `OMB, Historical Tables, Budget for Fiscal Year ${acc.edition}`;
const database = (acc) => `OMB, Public Budget Database, Budget for Fiscal Year ${acc.edition}`;
const PAID = 'net outlays (money paid out, minus collections credited to the accounts)';
const COMMIT = 'budget authority (what laws allowed to be committed)';

/** The source line of an amount OMB's Historical Tables publish (Table 3.2 or 5.1): exactly, as published, where it is, the workbook and the saved rows. */
function tableSrc(acc, c, what = PAID) {
  return [`Exactly ${exact(c.value)} (published in ${c.unit}: ${c.text}) · ${tables(acc)}, Table ${c.table}, row ${c.row}, column ${c.column} (“${c.label}”), ${what}, fiscal year ${acc.fiscal_year} · `, link(c.url, 'the published workbook ↗'), ' · ', saved(c.raw_path)];
}
/** The rows of the database an account's amount is read from, in words: worksheet row, its kind, and the text as published (thousands). */
const rowWords = (rows) => rows.map(([r, kind, text]) => `row ${r} (${kind}): ${text}`).join('; ');
/**
 * The source line of an account's amount in the database: one row as published, or OpenGov's sum of several rows, which
 * says so; then the account, its Treasury account where OMB gives one, each row, the workbook and the saved rows.
 */
function databaseSrc(acc, a, value, rows, file, what) {
  const n = rows.length, summed = n > 1;
  const head = summed ? `Exactly ${exact(value)} · calculated by OpenGov: ${n} published rows added together · ` : `Exactly ${exact(value)} (published in thousands: ${rows[0]?.[2]}) · `;
  return [`${head}${database(acc)}, ${what}, fiscal year ${acc.fiscal_year} · account ${a.key}${a.treasury_account ? ` (Treasury account ${a.treasury_account})` : ''} · ${summed ? `${n} rows, in thousands: ` : ''}${rowWords(rows)} · `, link(file.url, 'the published workbook ↗'), ' · ', saved(file.raw_path)];
}
/** One line of a source of several lines: what it is for, then its source. */
const line = (what, parts) => h('span', { class: 'line' }, `${what}: `, ...parts);
/**
 * The rows of an account as bars in its pop-up: each named by what sets it apart from the account's other rows (the kinds
 * they share are left out, so the name fits a phone; the source line gives each in full) and its worksheet row, with its
 * amount in dollars.
 */
function rowBars(rows) {
  const kinds = rows.map(([, kind]) => kind.split(' · '));
  const differs = kinds[0].map((_, i) => kinds.some((k) => k[i] !== kinds[0][i]));
  return rows.map(([r, kind, text], j) => ({ label: `${differs.some(Boolean) ? kinds[j].filter((_, i) => differs[i]).join(' · ') : kind}, row ${r}`, value: Number(text) * 1000 }));
}

/** Budget authority, in words, for a pop-up: what it is, and that it is not what was paid out. */
const authorityWords = (fy, value, whose) => `Budget authority for ${fy}: ${money(value)}, what laws allowed ${whose} to commit; it may be paid out over several years.`;
/** "Treasury's statement of September 2026" and whether the amount is its prior-year column, from the accounts file's words. */
function statementOf(from) {
  const m = /statement of (\d{4}-\d{2}-\d{2})(, prior-year column)?/.exec(from ?? '');
  return m ? { date: m[1], prior: Boolean(m[2]) } : null;
}

// ---- The level ------------------------------------------------------------------------------------------------

/** One account, as a leaf of the diagram: its net outlays, its rows, and its budget authority in the pop-up. */
function accountItem(acc, a, color, under) {
  const fy = acc.fiscal_year;
  const whose = a.bureau && a.bureau !== a.agency ? `${a.bureau}, ${a.agency}` : a.agency;
  const desc = [
    `An account of ${whose}. What it paid out ${under} in fiscal year ${fy}, minus collections credited to it, as OMB's Public Budget Database counts it.`,
    a.value < 0 ? ' It took in more than it paid out, so it is below zero.' : '',
    a.budget_authority !== null && a.budget_authority !== undefined ? ` ${authorityWords(fy, a.budget_authority, 'this account')}` : '',
  ].join('');
  const src = databaseSrc(acc, a, a.value, a.rows, acc.outlays, PAID);
  if (a.budget_authority !== null && a.budget_authority !== undefined && a.budget_authority_rows?.length) src.push(line(`Budget authority for ${fy}`, databaseSrc(acc, a, a.budget_authority, a.budget_authority_rows, acc.budget_authority, COMMIT)));
  // An amount added up from several rows is OpenGov's sum, and says so (`calc`, as a Treasury figure's).
  const item = { id: `a${a.key}`, label: a.name, short: a.name, value: a.value, color, desc, src, calc: a.rows.length > 1 ? 'sum' : 'row' };
  if (a.rows.length > 1) item.list = rowBars(a.rows).sort((x, y) => y.value - x.value);
  return item;
}

/**
 * What separates OMB's published amount (`own`, in millions) from what its accounts add up to (in thousands), as a gap
 * the note states in dollars, or none when they agree.
 */
function rounding(own, all, of) {
  const d = (cents(own) - cents(all)) / 100;
  if (!d) return [];
  const text = `OMB's accounts here add up to ${exact(all)}, ${money(Math.abs(d))} ${d > 0 ? 'less' : 'more'} than the ${exact(own)} ${of}: OMB publishes that table in millions of dollars and its accounts in thousands.`;
  return [{ value: d, text, tag: tagOf('gap', `≠ ${money(Math.abs(d))} (rounding)`, text) }];
}

/**
 * The parts below zero, by name: they are counted and not drawn (web/views.js account() gives what they come to), so the
 * note names the largest three, or null where there are none.
 */
function belowWords(items, noun) {
  const below = items.filter((x) => x.value < 0).sort((a, b) => a.value - b.value);
  if (!below.length) return null;
  const named = below.slice(0, 3).map((x) => `${x.label} (${money(x.value)})`);
  const rest = below.length - named.length;
  const list = rest ? `${named.join(', ')} and ${rest} more` : named.length > 1 ? `${named.slice(0, -1).join(', ')} and ${named.at(-1)}` : named[0];
  return `${below.length === 1 ? `One ${noun.one} is below zero, so it is counted and not drawn` : `${below.length} ${noun.many} are below zero, so they are counted and not drawn`}: ${rest ? 'the largest are ' : ''}${list}.`;
}
const ACCOUNTS = { one: 'account', many: 'accounts' }, SUBFUNCTIONS = { one: 'subfunction', many: 'subfunctions' };

/** The level of one subfunction: its accounts, under the subfunction's own published amount, in its colour (`color`). */
function subfunctionLevel(acc, f, s, color, label) {
  // The subfunction by its published title, in quotation marks: a title keeps its capitals ("Interest on Treasury debt securities").
  const under = `under “${s.title}” (subfunction ${s.code} of ${label})`;
  const items = s.accounts.map((a) => accountItem(acc, a, color, under));
  return {
    head: 'Accounts', noun: 'accounts', one: 'account', source: 'omb', basis: basisOf(acc), items, more: belowWords(items, ACCOUNTS), groupNote: null,
    gaps: rounding(s.amount.value, add(items.map((x) => x.value)), `Table 3.2 gives for ${s.title}`),
    note: `These are OMB's figures: ${money(s.amount.value)} paid out ${under} in fiscal year ${acc.fiscal_year}, account by account, net of collections.`,
  };
}
/** The source and measure of a level's parts, for the pop-up of a group made from them. */
const basisOf = (acc) => [`${database(acc)}, ${PAID}, fiscal year ${acc.fiscal_year}, in thousands · `, link(acc.outlays.url, 'the published workbook ↗'), ' · ', saved(acc.outlays.raw_path)];

/**
 * The sentences that set OMB's total for a purpose beside Treasury's (`words`): Treasury's amount for the same year (as its
 * next September statement restates it, else its own September), the difference, the diagram's own figure where that is
 * another statement's, and, where OpenGov's checks record the difference as known, that it does. Where the two differ,
 * also the tag that names both compilers with the difference (`tag`).
 */
function treasuryBeside(acc, f, year, fnId) {
  const t = f.treasury;
  if (!t || typeof t.value !== 'number') return null;
  const own = f.omb_total.value, s = statementOf(t.from), fig = year?.figures?.[fnId];
  // The diagram's own figure, where it is another statement's and another amount.
  const diagram = fig && s && s.date !== fig.date && cents(fig.value) !== cents(t.value) ? fig : null;
  // All in full where any two of the amounts set side by side would print as the same short figure while they differ.
  const shown = [own, t.value, ...(diagram ? [diagram.value] : [])];
  const show = shown.some((a, i) => shown.some((b, j) => i < j && money(a) === money(b) && cents(a) !== cents(b))) ? exact : money;
  const d = Math.abs(cents(own) - cents(t.value)) / 100;
  const said = `Treasury's statement of ${s ? month(s.date) : 'September'} gives ${show(t.value)} for fiscal year ${acc.fiscal_year}${s?.prior ? ' in its prior-year column' : ''}`;
  const words = [d ? `${said}, and OMB ${show(own)}: the two differ by ${(d < 1e6 ? exact : money)(d)}.` : `${said}, the same amount.`];
  if (diagram) words.push(`The diagram shows Treasury's statement of ${month(diagram.date)}, ${show(diagram.value)}.`);
  const check = year?.validations?.find?.((v) => v.check_id === `compilation.omb.${fnId}`);
  if (d && check?.status === 'known') words.push('OMB compiles its figures apart from Treasury and can classify an account differently; OpenGov records this difference in its checks, with what is known of its cause.');
  const all = words.join(' ');
  // Where Treasury's amount here is another statement's than the diagram's, the tag names that statement, so Treasury
  // never gives two amounts for one purpose and year in view without saying whose.
  const whose = diagram ? `Treasury (${s ? month(s.date, true) : 'September'} statement)` : 'Treasury';
  const tag = d ? tagOf('measure', `${whose} ${money(t.value)} · OMB differs by ${(d < 1e6 ? exact : money)(d)}`, all, ['Treasury', 'OMB'])
    : diagram ? tagOf('measure', `${whose} ${money(t.value)} · OMB the same`, all, ['Treasury', 'OMB']) : null;
  return { words: all, tag };
}

/**
 * The paid-out level of a purpose (`fnId`, a function.* id) from accounts/<fy>.json, under `parent`, the purpose's item
 * in the diagram (Treasury's figure). Its amount and its left node are OMB's published total for the purpose (Table 3.2),
 * with budget authority (Table 5.1) in that node's pop-up. With two or more subfunctions that have amounts, the level is
 * the subfunctions, each opening on its accounts; otherwise it is the accounts. `ctx`: { year (the year's own file, for
 * Treasury's figure and the checks), edition (index.omb_edition, for the month the Budget was released), inherit (web/views.js
 * inherit: the colour a part takes from the item it is inside, or none, so the diagram gives it one) }.
 */
export function accountsLevel(acc, fnId, parent, { year = null, edition = null, inherit = (p) => p.color } = {}) {
  const f = acc?.functions?.[fnId];
  if (!f) return null;
  const fy = acc.fiscal_year, label = parent.label, own = f.omb_total.value;
  const subs = withAmounts(f);
  let level;
  if (subs.length >= 2) {
    const items = f.subfunctions.filter((s) => s.amount.value !== null).map((s) => {
      const item = { id: `s${s.code}`, label: s.title, short: s.title, value: s.amount.value, color: inherit(parent), desc: `Subfunction ${s.code} of ${label}: what was paid out under it in fiscal year ${fy}, minus collections, as OMB's Historical Tables count it (Table 3.2, published as “${s.amount.label}”).`, src: tableSrc(acc, s.amount) };
      if (positive(s.accounts.map((a) => a.value))) item.kids = () => subfunctionLevel(acc, f, s, inherit(item), label);
      return item;
    });
    const missing = f.subfunctions.filter((s) => s.amount.value === null);
    level = {
      head: 'Subfunctions', noun: 'subfunctions', one: 'subfunction', source: 'omb', items, groupNote: null,
      basis: [`${tables(acc)}, Table 3.2, ${PAID}, fiscal year ${fy} · `, link(f.omb_total.url, 'the published workbook ↗'), ' · ', saved(f.omb_total.raw_path)],
      gaps: rounding(own, add(items.map((x) => x.value)), `Table 3.2 gives for ${label}`),
      more: [belowWords(items, SUBFUNCTIONS), ...missing.map((s) => `Table 3.2 gives no amount for ${s.title} (published as “${s.amount.text}”).`)].filter(Boolean).join(' ') || null,
    };
  } else {
    const items = f.subfunctions.flatMap((s) => s.accounts.map((a) => accountItem(acc, a, inherit(parent), `under ${label}`)));
    level = { head: 'Accounts', noun: 'accounts', one: 'account', source: 'omb', basis: basisOf(acc), items, more: belowWords(items, ACCOUNTS), groupNote: null, gaps: rounding(own, add(items.map((x) => x.value)), `Table 3.2 gives for ${label}`) };
  }
  const released = edition?.released ? ` (${month(edition.released)})` : '';
  const ba = f.budget_authority;
  const src = tableSrc(acc, f.omb_total);
  if (ba && ba.value !== null) src.push(line(`Budget authority for ${fy}`, tableSrc(acc, ba, COMMIT)));
  const beside = treasuryBeside(acc, f, year, fnId);
  return {
    ...level, amount: own,
    // Where OMB's total and Treasury's differ, Treasury's sentences are the note of the tag that names both, with the difference.
    note: [`These are OMB's figures: ${money(own)} paid out under ${label} in fiscal year ${fy}, net of collections, account by account, from the database published with the Budget for Fiscal Year ${acc.edition}${released}.`, beside?.tag ? null : beside?.words].filter(Boolean).join(' '),
    tags: beside?.tag ? [beside.tag] : [],
    // The parent item is Treasury's figure for the purpose. This level is OMB's, so the left node carries OMB's amount and source.
    self: {
      ch: null, fig: null, list: null, req: null,
      desc: [`What the government paid out under ${label} in fiscal year ${fy}, minus collections credited to its accounts, as OMB's Historical Tables count it (Table 3.2, published as “${f.omb_total.label}”).`, ba && ba.value !== null ? ` ${authorityWords(fy, ba.value, `the accounts under ${label}`)}` : '', ' Each Budget reclassifies past years into its own categories, so these can differ from the amounts an earlier Budget gave.'].join(''),
      src,
    },
  };
}
