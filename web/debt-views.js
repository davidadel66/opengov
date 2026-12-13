// What the debt section shows: who the government owes, who holds the part owed outside it, which of its own accounts
// hold the rest, and why debt held by the public moved by a different amount from the deficit.
// Like web/views.js, this builds what the page shows without drawing it, so test/site-debt.test.mjs can check it over
// every year. index.html draws it.
//
// Every amount the section prints opens a pop-up: `sheet` is what openSheet is handed. An amount in a sentence is
// { text, sheet }, and a sentence is a list of words and amounts. A block is headed by the published amount its parts
// break down (`head`), and names the day or the months it is for (`when`). What a block says beside its numbers is its
// `note`: its `background` (behind the ⓘ at its heading), then the note of each of its `tags` (web/info.js), each
// sentence once. Where the parts do not add up to the heading, or two days or two measures meet, a tag says so in view,
// in dollars; its note gives the amounts exactly.

import { money, exact, versus, day, month } from './lib.js';
import { C, link, saved, calcSrc, sourceOf, BRIDGE, BRIDGE_END, hasBridge, tagOf } from './views.js';
import { steps } from './chart-draw.js';
import { sinceModel } from './history-views.js';

const cents = (v) => Math.round(v * 100);
const minus = (a, b) => (cents(a) - cents(b)) / 100;
const add = (xs) => xs.reduce((t, v) => t + cents(v), 0) / 100;
/** How to print two amounts set side by side: short, unless both round to the same short figure, when both are given in full. */
const pairing = (a, b) => (money(a) === money(b) ? exact : money);
/** "X, D more than the Y" in words: both amounts and the difference, in dollars. */
function against(a, b) {
  const d = minus(a, b), show = d === 0 ? money : pairing(a, b);
  return { a: show(a), b: show(b), d: show(Math.abs(d)), way: d > 0 ? 'more' : 'less', same: d === 0 };
}
const say = (sheet, text = money(sheet.value)) => ({ text, sheet });
const rose = (v) => (v < 0 ? 'fell' : 'rose');
/** An amount with its sign, as a change: "+$2.15T", "−$40.0B". */
const signed = (v, show = money) => `${v < 0 ? '−' : '+'}${show(Math.abs(v))}`;
/** A difference in a tag's words: short from a million up; below that as its note gives it (`full`: to the cent where the note is). */
const brief = (d, full) => (Math.abs(d) >= 1e6 ? money(Math.abs(d)) : full);
/** A day in a tag's words: "Sep 30". */
const monD = (iso) => day(iso, true).replace(/, \d{4}$/, '');
/** A block's note: its background, then each tag's note. */
const noteOf = (background, tags) => [background, ...tags.map((t) => t.body.join(''))].filter(Boolean).join(' ') || null;
/** What the steps of a year are for: "FY2026", or in a year in progress how far its statement runs. */
const fyWhen = (year) => (year.complete ? `FY${year.fiscal_year}` : `FY${year.fiscal_year} so far, through ${month(year.record_date, true)}`);
/** A published Treasury figure's pop-up, compared with `prior` where the figure has one. */
const figureSheet = (year, f, { label = f.label, color = C.gray, period = null } = {}) => ({ label, color, value: f.value, ch: period ? versus(f.value, f.prior, period) : null, desc: f.desc, src: sourceOf(year, f) });
const yearEnd = (year) => `the end of fiscal year ${year.fiscal_year - 1}`;

/** Whether the year has what the section needs at the least: total debt and its two parts. */
export const hasDebt = (year) => ['debt.total', 'debt.public', 'debt.intragov'].every((id) => year.figures?.[id]);

// ---- Who is owed ---------------------------------------------------------------------------------------------

/**
 * Total debt split in two, the section's lead: owed outside the government, and owed to its own accounts, under total
 * debt. A tag gives the gap where the two parts miss total debt, and both days where Debt to the Penny's parts are for a
 * day before total debt's (a year-end on a weekend).
 */
export function owedView(year) {
  if (!hasDebt(year)) return null;
  const F = year.figures, total = F['debt.total'], pub = F['debt.public'], intra = F['debt.intragov'];
  const parts = [[pub, 'Outside the government', C.blue], [intra, 'Its own accounts', C.teal]].map(([f, label, color]) => ({ label, value: f.value, color, text: money(f.value), width: Math.max(0, f.value) / total.value, sheet: figureSheet(year, f, { color, period: yearEnd(year) }) }));
  const tags = [];
  const sum = add(parts.map((p) => p.value));
  if (cents(sum) !== cents(total.value)) {
    const x = against(sum, total.value);
    tags.push(tagOf('gap', `≠ ${brief(minus(sum, total.value), x.d)}`, `The two parts add up to ${x.a}, ${x.d} ${x.way} than the ${x.b} of total debt.`));
  }
  if (pub.date !== total.date) tags.push(tagOf('date', `Parts on ${monD(pub.date)} · total on ${monD(total.date)}`, `Total debt is the figure for ${day(total.date)}. The two parts are Debt to the Penny's for ${day(pub.date)}, the last day before it that Debt to the Penny gives.`, [monD(pub.date), monD(total.date)]));
  return { kind: 'split', id: 'owed', title: 'Owed to whom', when: `face value, ${day(pub.date)}`, head: say(figureSheet(year, total, { label: 'Total debt', period: yearEnd(year) })), parts, background: null, tags, note: noteOf(null, tags) };
}

// ---- Who holds the part owed outside: Treasury Bulletin, Table OFS-2 -----------------------------------

const PRIVATE = ['depository_institutions', 'savings_bonds', 'private_pensions', 'state_local_pensions', 'insurance_companies', 'mutual_funds', 'state_local_governments', 'foreign_and_international', 'other_investors'];
/** A value OFS-2 publishes in billions to one decimal, in dollars, read from its text so it is exact. */
const billions = (text) => Math.round(Number(text) * 10) * 1e8;
const ofs2Src = (H, q, key) => [`Exactly ${exact(billions(q.text[key]))} (published in billions of dollars, to one decimal: ${q.text[key]}) · U.S. Treasury, Treasury Bulletin, Table OFS-2, estimated ownership of Treasury securities at the end of ${month(q.end_of_month)} (issue of ${month(q.issue)}) · `, link(q.verify_url, 'see the published rows ↗'), ' · ', saved(H.raw_path)];
function owner(H, q, key, color, total) {
  const o = H.owners.find((x) => x.key === key), value = billions(q.text[key]);
  const sheet = { label: o.label, color, value, desc: `Treasury's estimate of what this group held at the end of ${month(q.end_of_month)}, published as “${o.published_as}”.`, src: ofs2Src(H, q, key) };
  return { key, label: o.label, value, color, text: money(value), width: Math.max(0, value) / total, sheet };
}

/** The Federal Reserve's holdings: OFS-2's "Federal Reserve and Government Accounts" minus what government accounts held the same day. */
function fedItem(H, fed, total) {
  const [ofs2, penny] = fed.made_of;
  const parts = `Table OFS-2's “${ofs2.name}”, ${exact(billions(ofs2.text))} (published in billions: ${ofs2.text}) at the end of ${month(fed.end_of_month)}, minus Debt to the Penny's ${penny.name.toLowerCase()}, ${exact(Number(penny.text))} on ${penny.date}`;
  const sheet = {
    label: 'Federal Reserve', color: C.violet, value: fed.value,
    desc: "Treasury's Bulletin gives the Federal Reserve's holdings only together with those of the government's own accounts. OpenGov takes away what those accounts held on the same day, from Debt to the Penny, to leave the Federal Reserve's part. The Bulletin's figure is rounded to $0.1 billion, so this one is no more precise than that.",
    src: [`Exactly ${exact(fed.value)} · calculated by OpenGov: ${parts} · `, link(ofs2.verify_url, 'see the OFS-2 row ↗'), ' · ', link(penny.verify_url, 'see the Debt to the Penny row ↗'), ' · ', saved(H.raw_path)],
  };
  return { key: 'fed', label: 'Federal Reserve (calculated)', value: fed.value, color: C.violet, text: money(fed.value), width: Math.max(0, fed.value) / total, calc: true, sheet };
}

/** The largest five items and one line for the rest, "+N more", with what they add up to. */
function listed(items, noun, basis) {
  const sorted = [...items].sort((a, b) => b.value - a.value);
  const shown = sorted.length > 6 ? sorted.slice(0, 5) : sorted, rest = sorted.slice(shown.length);
  if (!rest.length) return { items: shown, more: null };
  const value = add(rest.map((x) => x.value));
  const sheet = { label: `${rest.length} more ${noun}`, color: C.gray, value, desc: `The ${noun} not listed above, added together.`, list: rest.map((x) => ({ label: x.label, value: x.value })), src: calcSrc(value, `the ${rest.length} ${noun} not listed above, added together`, basis) };
  return { items: shown, more: { label: `+${rest.length} more`, text: money(value), value, sheet } };
}

/** The fiscal year-end a year's holders are for: its own, or in a year in progress the last one on or before its debt figure's day. */
const yearEndFor = (year) => {
  if (year.complete) return `${year.fiscal_year}-09-30`;
  const d = year.figures['debt.public'].date, y = Number(d.slice(0, 4));
  return `${d.slice(5) >= '09-30' ? y : y - 1}-09-30`;
};
const byEnd = (a, b) => a.end_of_month.localeCompare(b.end_of_month);

/** The newest quarter of OFS-2 broken down by holder, or null. */
const newestDetail = (H, before) => [...H.quarters].filter((p) => p.detail && p.end_of_month < before).sort(byEnd).at(-1) ?? null;

/**
 * The newest quarter broken down by holder, under its own published total held privately. `background` is what the ⓘ
 * at its heading says. Where the holders miss that total a tag gives the difference, "(rounding)" while it is no more
 * than half of OFS-2's last digit ($0.05 billion) for each amount added and for the total.
 */
function privateView(H, q2, { id, title, background = null }) {
  const top = owner(H, q2, 'privately_held', C.blue, 1);
  const parts = PRIVATE.filter((k) => q2.text[k] !== null && q2.text[k] !== undefined).map((k) => owner(H, q2, k, C.blue, top.value));
  const sum = add(parts.map((p) => p.value)), y = against(sum, top.value), d = minus(sum, top.value);
  const basis = [`U.S. Treasury, Treasury Bulletin, Table OFS-2, end of ${month(q2.end_of_month)} · `, link(q2.verify_url, 'see the published rows ↗'), ' · ', saved(H.raw_path)];
  const rounding = Math.abs(d) <= (parts.length + 1) * 0.05e9;
  const tags = y.same ? [] : [tagOf('gap', `≠ ${brief(d, y.d)}${rounding ? ' (rounding)' : ''}`, `Each is given to the nearest $0.1 billion: together they come to ${y.a}, ${y.d} ${y.way} than the ${y.b} published as the total held privately.`)];
  return { kind: 'list', id, title, when: day(q2.end_of_month), head: say(top.sheet), ...listed(parts, 'holders', basis), background, tags, note: noteOf(background, tags), then: null };
}

/**
 * Who holds the debt owed outside the government, at the selected year-end (in a year in progress, the year-end before).
 * It is headed by Debt to the Penny's figure for the same day, from `prev` (the year before) when that is the day. Where
 * the quarter has no breakdown of private holders yet, the block gives their total, and a second list gives the newest
 * quarter that has one, named. Where Treasury's Bulletin has not reached that year-end yet, the list is the newest quarter
 * it breaks down, under its own total held privately, and says so. Behind the ⓘ: that OFS-2 is Treasury's estimate, to
 * $0.1 billion, which year-end and which quarters these are, and that the Federal Reserve's part is calculated. Where the
 * rows miss the heading, a tag gives the difference, with why behind it.
 */
export function holdersView(year, H, prev = null) {
  if (!H?.quarters?.length || !year.figures?.['debt.public']) return null;
  const end = yearEndFor(year);
  const q = H.quarters.find((p) => p.end_of_month === end) ?? null;
  if (!q) {
    // Only a year-end after every quarter the file has is still to come; one missing among them is not.
    const q2 = [...H.quarters].sort(byEnd).at(-1).end_of_month < end ? newestDetail(H, end) : null;
    return q2 ? privateView(H, q2, { id: 'holders', title: 'Who holds the private part', background: `Treasury's Bulletin had not published who held the debt at the end of September ${end.slice(0, 4)} when OpenGov last downloaded it. This is the newest quarter it breaks down, ${month(q2.end_of_month)}: the part held privately, without the Federal Reserve.` }) : null;
  }
  const fed = H.fed?.find((x) => x.end_of_month === q.end_of_month) ?? null;
  const day0 = fed?.made_of.find((m) => /^debt_to_penny/.test(m.source))?.date ?? q.end_of_month;
  const head = [year, prev].filter(Boolean).map((y) => y.figures?.['debt.public']).find((f) => f && f.date === day0);
  if (!head) return null;
  const headYear = head === year.figures['debt.public'] ? year : prev;
  const basis = [`U.S. Treasury, Treasury Bulletin, Table OFS-2, end of ${month(q.end_of_month)} · `, link(q.verify_url, 'see the published rows ↗'), ' · ', saved(H.raw_path)];
  const items = fed ? [fedItem(H, fed, head.value)] : [];
  const missing = [];
  if (q.detail) for (const key of PRIVATE) (q.text[key] === null || q.text[key] === undefined ? missing.push(H.owners.find((o) => o.key === key).label) : items.push(owner(H, q, key, C.blue, head.value)));
  else if (q.text.privately_held !== null && q.text.privately_held !== undefined) items.push({ ...owner(H, q, 'privately_held', C.blue, head.value), label: 'Privately held (not yet broken down)' });
  else missing.push(H.owners.find((o) => o.key === 'privately_held').label);
  const all = add(items.map((x) => x.value));
  const background = ["Table OFS-2 is Treasury's estimate, to the nearest $0.1 billion."];
  if (!year.complete) background.push(`Fiscal year ${year.fiscal_year} is not over: ${day(q.end_of_month)} is the end of fiscal year ${headYear.fiscal_year}, the newest year-end OpenGov has from Treasury's Bulletin.`);
  let then = null;
  if (!q.detail) {
    const q2 = newestDetail(H, q.end_of_month);
    background.push(`For the end of ${month(q.end_of_month)} the Bulletin gives only the total held privately, not yet who holds it.${q2 ? ` The newest quarter it breaks down, ${month(q2.end_of_month)}, is below.` : ''}`);
    if (q2) then = privateView(H, q2, { id: 'holders-private', title: 'Breakdown as of' });
  }
  if (fed) background.push("The Federal Reserve's part is calculated by OpenGov: the Bulletin gives it only together with the government's own accounts.");
  // Why the rows can miss the heading go with the tag that says by how much; where they do not miss it, they are background.
  const why = [fed ? null : "The Federal Reserve's part is not listed: OpenGov works it out only at the end of a fiscal year, from Debt to the Penny on the same day.", missing.length ? `It gives no amount for ${missing.join(', ')}.` : null].filter(Boolean);
  const x = against(all, head.value), tags = [];
  // A quarter that ends on a weekend: the heading is Debt to the Penny's last day before it, and both days are named in view.
  if (head.date !== q.end_of_month) tags.push(tagOf('date', `Holders on ${monD(q.end_of_month)} · heading on ${monD(head.date)}`, `The holders are the Bulletin's, for the end of ${month(q.end_of_month)}. The heading is Debt to the Penny's figure for ${day(head.date)}, its last day before ${day(q.end_of_month)}.`, [monD(q.end_of_month), monD(head.date)]));
  if (x.same) background.push(...why, `Together these come to the ${x.b} owed outside the government on ${day(head.date)}.`);
  else tags.push(tagOf('gap', `Rows ≠ heading by ${brief(minus(all, head.value), x.d)}`, [...why, `Together these come to ${x.a}, ${x.d} ${x.way} than the ${x.b} owed outside the government on ${day(head.date)}.`].join(' ')));
  return { kind: 'list', id: 'holders', title: 'Who holds it', when: day(q.end_of_month), head: say(figureSheet(headYear, head, { color: C.blue, period: `the end of fiscal year ${headYear.fiscal_year - 1}` })), ...listed(items, 'holders', basis), background: background.join(' '), tags, note: noteOf(background.join(' '), tags), then };
}

// ---- Which of its own accounts hold the rest: Monthly Treasury Statement, Table 6, Schedule D --------------

// Four funds the page names in plain words elsewhere; the pop-up gives the published name.
const PLAIN = { 'Federal Old-Age and Survivors Insurance Trust Fund': 'Social Security retirement fund', 'Federal Disability Insurance Trust Fund': 'Social Security disability fund', 'Federal Hospital Insurance Trust Fund': 'Medicare hospital fund', 'Federal Supplementary Medical Insurance Trust Fund': 'Medicare doctors and drugs fund' };
const clean = (s) => (s ?? '').replace(/:\s*$/, '').trim();
/** A row's name as the list prints it. Schedule D names some rows only by what they hold ("Treasury Securities") or "Other", under the account above them. */
function accountName(r) {
  const name = clean(r.name), parent = clean(r.parent_name);
  if (/^treasury securities$/i.test(name)) return /^other$/i.test(parent) ? 'Other accounts' : parent;
  if (/^agency securities$/i.test(name)) return `${/^other$/i.test(parent) ? 'Other accounts' : parent}, agency securities`;
  if (/^other$/i.test(name)) return /^(federal|trust) funds$/i.test(parent) ? `Other ${parent.toLowerCase()}` : /^other$/i.test(parent) ? 'Other accounts' : `Other accounts, ${parent}`;
  return PLAIN[name] ?? name;
}

/**
 * Which government accounts hold the debt the government owes itself, from Schedule D of the same statement: every row
 * with a closing balance that has nothing listed beneath it. In a finished year it is headed by Debt to the Penny's
 * figure for the year-end. In a year in progress that figure is for a later day, so the list is headed by Schedule D's
 * own grand total and the note gives the other.
 */
export function accountsView(year) {
  const ga = year.gov_accounts, F = year.figures ?? {}, intra = F['debt.intragov'];
  if (!ga?.rows?.length) return null;
  const sameEnd = Boolean(intra) && year.complete && intra.date.slice(0, 7) === ga.record_date.slice(0, 7);
  const at = month(ga.record_date);
  const statement = `U.S. Treasury, Monthly Treasury Statement, Table 6, Schedule D, balances at the close of ${at} · statement dated ${ga.record_date} · `;
  const grand = { label: 'Schedule D, grand total', color: C.teal, value: ga.total.value, desc: 'What all government accounts held in federal securities at the close of the month, as Schedule D adds it up.', src: [`Exactly ${exact(ga.total.value)} · U.S. Treasury, Monthly Treasury Statement, Table 6, Schedule D, line ${ga.total.line} (Grand Total), balance at the close of ${at} · statement dated ${ga.record_date} · `, link(ga.verify_url, 'see every row of Schedule D ↗')] };
  const head = sameEnd ? say(figureSheet(year, intra, { color: C.teal, period: yearEnd(year) })) : say(grand);
  const leaves = ga.rows.filter((r) => r.leaf && r.close !== null && r.close !== 0);
  const names = leaves.map(accountName);
  const section = (r) => (r.line <= ga.federal_funds.line ? 'federal funds' : 'trust funds');
  // The same name twice (a department with accounts in both parts of the schedule) says which part each is in; two rows
  // named alike in the same part also give their line.
  const twice = (list, i) => list.filter((n) => n === list[i]).length > 1;
  const parts = names.map((n, i) => (twice(names, i) ? `${n} (${section(leaves[i])})` : n));
  const labels = parts.map((n, i) => (twice(parts, i) ? `${n}, line ${leaves[i].line}` : n));
  const items = leaves.map((r, i) => {
    const label = labels[i];
    const sheet = { label, color: C.teal, value: r.close, ch: r.begin === null ? null : versus(r.close, r.begin, `the start of fiscal year ${year.fiscal_year}`), desc: `Federal securities this account held at the close of ${at}. Published as “${clean(r.name)}”${r.parent_name ? ` under “${clean(r.parent_name)}”` : ''}, in the ${section(r)} part of Schedule D.`, src: [`Exactly ${exact(r.close)} · U.S. Treasury, Monthly Treasury Statement, Table 6, Schedule D, line ${r.line}, balance at the close of ${at} · statement dated ${ga.record_date} · `, link(r.verify_url, 'see the published row ↗')] };
    return { label, value: r.close, color: C.teal, text: money(r.close), width: Math.max(0, r.close) / head.sheet.value, sheet };
  });
  const tags = [];
  const sum = add(leaves.map((r) => r.close));
  if (cents(sum) !== cents(ga.total.value)) {
    const x = against(sum, ga.total.value);
    tags.push(tagOf('gap', `Rows ≠ Schedule D by ${brief(minus(sum, ga.total.value), x.d)}`, `The accounts listed add up to ${x.a}, ${x.d} ${x.way} than the ${x.b} Schedule D gives as its grand total.`));
  }
  if (sameEnd) {
    const x = against(ga.total.value, intra.value), d = minus(ga.total.value, intra.value);
    if (!x.same) tags.push(tagOf('gap', `Schedule D ${money(ga.total.value)}, off by ${d < 0 ? '−' : '+'}${brief(d, x.d)}`, `Schedule D lists ${x.a}, ${x.d} ${x.way} than the ${x.b} owed to the government's own accounts${intra.date !== ga.record_date ? ` on ${day(intra.date)}, Debt to the Penny's last day of the fiscal year` : ''}. Schedule D does not say what the difference is.`));
  } else if (intra) {
    // Two days in one block: the statement's month-end, and Debt to the Penny's newest day, each named in view.
    tags.push(tagOf('date', `${monD(ga.record_date)} statement · Debt to the Penny ${monD(intra.date)}: ${money(intra.value)}`, `On ${day(intra.date)} the government owed its own accounts ${money(intra.value)} (Debt to the Penny). Schedule D gives what each account held at the close of ${at}, the month this year's statement runs through, so the list is headed by its own total for that day.`, [monD(ga.record_date), monD(intra.date)]));
  }
  return { kind: 'list', id: 'accounts', title: 'Which accounts hold the rest', when: `statement of ${day(ga.record_date)}`, head, ...listed(items, 'accounts', [statement, link(ga.verify_url, 'see every row of Schedule D ↗')]), background: null, tags, note: noteOf(null, tags), then: null };
}

// ---- Why debt held by the public moved by a different amount from the deficit: Table 6 ---------------------

function bridgeTitle(deficit, end) {
  if (deficit <= 0) return 'From the surplus to borrowing from the public';
  if (end < 0) return 'Why debt held by the public fell although there was a deficit';
  return cents(end) === cents(deficit) ? 'From the deficit to borrowing from the public' : `Why debt held by the public rose ${end > deficit ? 'more' : 'less'} than the deficit`;
}

// Two of the steps are named for what they do above zero. A row prints its amount without the sign, so below zero it says
// what happened instead; the pop-up gives the published amount with its sign, so it names the line without a direction.
const BELOW_ZERO = {
  'financing.direct_loans': ['Repaid on federal loans, more than was lent', 'Net lending through federal loan programs'],
  'financing.cash_and_other_assets': ["Taken from Treasury's cash and other assets", "Change in Treasury's cash and other assets"],
};

/**
 * The six published amounts of Table 6 that lead from the deficit to borrowing from the public (line 16), as steps,
 * then what the same table says about the debt at face value and total debt. Null for a year without Table 6.
 */
export function bridgeView(year) {
  if (!hasBridge(year) || !year.figures.balance) return null;
  const F = year.figures, end = F[BRIDGE_END], vs = year.complete ? 'last year' : 'the same period last year';
  const run = steps(BRIDGE.map(([id, sign]) => ({ id, value: F[id].value, sign })));
  const lo = Math.min(0, run.low, end.value), hi = Math.max(0, run.high, end.value), span = hi - lo || 1;
  const place = (from, to) => ({ left: (Math.min(from, to) - lo) / span, width: Math.abs(to - from) / span });
  const rows = run.steps.map((s, i) => {
    const f = F[s.id], effect = s.sign * f.value, first = i === 0;
    const turned = f.value < 0 ? BELOW_ZERO[s.id] : null;
    const label = first ? (f.value >= 0 ? 'The deficit' : 'The surplus') : turned?.[0] ?? f.label;
    const color = first ? 'var(--borrow)' : effect >= 0 ? C.amber : C.gray;
    const how = first ? '' : effect >= 0 ? ' Table 6 adds it to what had to be borrowed.' : ' Table 6 takes it away from what had to be borrowed.';
    const desc = first ? `What Table 6 of the statement gives as the deficit to be financed (its line 49), positive for a deficit.${cents(f.value) === -cents(F.balance.value) ? ' It is the same amount as the deficit Table 5 of the same statement gives (Borrowed, on Overview).' : ` The deficit Table 5 of the same statement gives (Borrowed, on Overview) is ${exact(Math.abs(F.balance.value))}; the tag under the steps gives the difference.`}` : `${f.desc}${how}`;
    return { sign: first ? (effect < 0 ? '−' : '') : effect >= 0 ? '+' : '−', label, value: effect, text: money(Math.abs(effect)), color, ...place(s.from, s.to), sheet: { label: turned?.[1] ?? label, color, value: f.value, ch: versus(f.value, f.prior, vs), desc, src: sourceOf(year, f) } };
  });
  const last = { sign: '=', label: end.label, value: end.value, text: money(end.value), color: C.blue, ...place(0, end.value), sheet: figureSheet(year, end, { color: C.blue, period: vs }) };
  const tags = [];
  const deficit = F['financing.deficit'];
  if (cents(deficit.value) !== -cents(F.balance.value)) {
    const x = against(deficit.value, -F.balance.value);
    tags.push(tagOf('gap', `Table 6 starts ≠ Table 5 by ${brief(minus(deficit.value, -F.balance.value), x.d)}`, `Table 6 starts from ${x.a} (its line 49), ${x.d} ${x.way} than the ${x.b} deficit that Table 5 of the same statement gives (Borrowed, on Overview). The two tables are published separately, and OpenGov has not found why they differ.`));
  }
  if (cents(run.end) !== cents(end.value)) {
    const x = against(run.end, end.value);
    const off = (year.validations ?? []).filter((v) => /^internal\.mts6\./.test(v.check_id) && !['pass', 'skipped'].includes(v.status) && typeof v.diff === 'number');
    tags.push(tagOf('gap', `Table 6 off by ${brief(minus(run.end, end.value), x.d)}`, [`The six amounts add up to ${x.a}, ${x.d} ${x.way} than line 16, ${x.b}.`, ...off.map((v) => `Table 6 itself does not add up in this statement: OpenGov's check “${v.name}” finds it ${exact(Math.abs(v.diff))} out.`)].join(' ')));
  }
  const background = [`Table 6 of the Monthly Treasury Statement gives the deficit (its line 49) and five other amounts that together make what was borrowed from the public, as the budget measures it (line 16). Each amount's pop-up names its line.`];
  // After the steps, what the same table says about the debt: at face value (line 4), owed to the government's own
  // accounts (line 5), and in total (line 6). Where face value and the budget's measure differ, a tag names both; where
  // Historical Debt Outstanding's two year-ends give total debt a different change, a tag gives the difference.
  const face = F['financing.held_by_public'], own = F['financing.intragov'], all = F['financing.total_securities'];
  const after = [];
  if (face) {
    const x = against(face.value, end.value), show = pairing(face.value, end.value);
    const measured = x.same ? [] : [tagOf('measure', `Face value ${signed(face.value, show)} · budget measure ${signed(end.value, show)}`, `At face value, debt held by the public ${rose(face.value)} by ${show(Math.abs(face.value))} (line 4), ${x.d} ${x.way} than the ${x.b} the budget counts. The budget's measure counts Treasury securities net of their premium and discount, adds securities other agencies issue, and takes away what government accounts hold, net of its discount.`, ['Face value', 'budget measure'])];
    if (x.same) background.push(`At face value, debt held by the public ${rose(face.value)} by the same amount (line 4).`);
    after.push({ id: 'face', label: 'At face value', value: face.value, text: signed(face.value, show), sheet: figureSheet(year, face, { color: C.blue, period: vs }), tags: measured });
  }
  if (own && all) {
    after.push({ id: 'own', label: 'Owed to its own accounts', value: own.value, text: signed(own.value), sheet: figureSheet(year, own, { color: C.teal, period: vs }), tags: [] });
    const total = F['debt.total'], hdo = [];
    if (year.complete && total && typeof total.prior === 'number') {
      const moved = minus(total.value, total.prior), x = against(moved, all.value);
      if (!x.same) hdo.push(tagOf('gap', `≠ ${brief(minus(moved, all.value), x.d)}`, `Historical Debt Outstanding's two year-end figures, ${exact(total.value)} on ${total.date} less ${exact(total.prior)} a year earlier, give a change of ${x.a} (calculated by OpenGov), ${x.d} ${x.way} than Table 6's ${x.b}. The two are published separately.`));
    }
    after.push({ id: 'total', label: 'Total debt', value: all.value, text: signed(all.value), sheet: figureSheet(year, all, { period: vs }), tags: hdo });
  }
  return { kind: 'bridge', id: 'bridge', title: bridgeTitle(deficit.value, end.value), when: fyWhen(year), steps: rows, end: last, background: background.join(' '), tags, note: noteOf(background.join(' '), tags), after };
}

// ---- Debt owed outside the government since 1940 --------------------------------------------------------------

/**
 * The chart at the end of the section: debt held by the public as the budget measures it, at the end of every fiscal year
 * of history.json (`H`), in the way "Show amounts as" shows amounts. Before Treasury's statements it is OMB's Table 7.1,
 * after it Table 6, line 16 of the September statement (debt.public_budget). A balance at the end of the year, so in real
 * terms it is converted with the price index of that month. With CBO's projections (`cbo`: { Pr, after }), it goes on
 * after the newest finished year with CBO's projection of debt held by the public, dashed. Null without history.json.
 */
export function debtChartModel(H, year, mode, P, cbo = null) {
  return sinceModel(H, year, mode, P, {
    id: 'debt-since', title: 'Held by the public (budget measure)', label: 'Debt owed outside the government', color: C.blue, stock: true,
    value: (y) => y.debt_public_budget, from: (y) => (y.debt_public_budget_src === 'omb_historical_tables' ? 'omb' : 'treasury'),
    cell: (y) => y.omb?.debt?.public, figure: 'debt.public_budget',
    omb: 'Table 7.1, held by the public, at the end of each fiscal year', treasury: 'Table 6, line 16, at the close of September',
    desc: (fy, y) => `Federal debt held by the public at the end of fiscal year ${fy} (${y.period}), as the budget measures it: what the government owed lenders outside it, as OMB's Historical Tables give it in Table 7.1.`,
  }, cbo && { ...cbo, key: 'debt_public' });
}

/**
 * The whole section for one year, or null when the year has no debt split: the split of total debt (the lead), who holds
 * the part owed outside, which accounts hold the rest, and Table 6's steps. `holders` is debt-holders.json; `prev` is the
 * year before, for a year in progress.
 */
export function debtView(year, holders = null, prev = null) {
  if (!hasDebt(year)) return null;
  return { blocks: [owedView(year), holdersView(year, holders, prev), accountsView(year), bridgeView(year)].filter(Boolean) };
}

/** Every pop-up the section opens, in the order the page draws the amounts that open them. */
export function sheetsIn(model) {
  const block = (b) => (b.kind === 'split' ? [b.head?.sheet, ...b.parts.map((p) => p.sheet)]
    : b.kind === 'list' ? [b.head?.sheet, ...b.items.map((x) => x.sheet), b.more?.sheet, ...(b.then ? block(b.then) : [])]
    : [...b.steps.map((s) => s.sheet), b.end.sheet, ...b.after.map((a) => a.sheet)]).filter(Boolean);
  return model.blocks.flatMap(block);
}

/** Every tag the section gives, with where it is: [block id, tag], in the order drawn. */
export function tagsIn(model) {
  const block = (b) => [...(b.tags ?? []).map((t) => [b.id, t]), ...(b.then ? block(b.then) : []), ...(b.after ?? []).flatMap((a) => a.tags.map((t) => [`${b.id}.${a.id}`, t]))];
  return model.blocks.flatMap(block);
}
