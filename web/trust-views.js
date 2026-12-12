// What the trust funds section shows, for one of four funds at a time (Social Security's retirement and disability
// funds, Medicare's hospital fund and its fund for doctors and drugs): what the fund took in and paid out in the year,
// how its holdings of Treasury securities moved, and those holdings at the end of every year.
// Like web/debt-views.js, this builds what the page shows without drawing it, so test/site-trust.test.mjs can check it
// over every year and fund. index.html draws it.
//
// The figures are Table 8 of the Monthly Treasury Statement, from trust-funds.json (each identical to the one in the
// year's own file). The note on a fund whose outlays Table 5 splits in two reads Table 5's lines from the year's file.
// Every amount the section prints opens a pop-up: `sheet` is what openSheet is handed. An amount in a sentence is
// { text, sheet }, and a sentence is a list of words and amounts. The fund's money in minus money out and the change in
// its holdings are two figures, each named, and never printed as one.

import { money, exact, versus, month } from './lib.js';
import { C, link, saved, sourceOf } from './views.js';
import { frame, ticks, nearest } from './chart-draw.js';

const cents = (v) => Math.round(v * 100);
const minus = (a, b) => (cents(a) - cents(b)) / 100;
const add = (xs) => xs.reduce((t, v) => t + cents(v), 0) / 100;
const say = (sheet, text = money(sheet.value)) => ({ text, sheet });
/** How to print two amounts set side by side: short, unless both round to the same short figure while they differ, when both are given in full. */
const pairing = (a, b) => (money(a) === money(b) && cents(a) !== cents(b) ? exact : money);
/** "X, D more than the Y" in words: both amounts and the difference, in dollars. */
function against(a, b) {
  const d = minus(a, b), show = d === 0 ? money : pairing(a, b);
  return { a: show(a), b: show(b), d: show(Math.abs(d)), way: d > 0 ? 'more' : 'less', same: d === 0 };
}
const published = (f) => String(f.rows?.[0]?.[1] ?? f.label).replace(/^Total--/, '');
const lineOf = (f) => f.rows?.[0]?.[0];

// Social Security's funds are drawn in its colour in the diagram, Medicare's in Medicare's.
const COLOR = { oasi: C.blue, di: C.blue, hi: C.teal, smi: C.teal };
export const colorOfFund = (fund) => COLOR[fund.key] ?? C.gray;
/** "Social Security retirement fund". */
const nameOf = (fund) => `${fund.label} fund`;
/** "in fiscal year 2025", or in a year in progress "so far in fiscal year 2027, through October 2026". */
const during = (E) => (E.complete ? `in fiscal year ${E.fiscal_year}` : `so far in fiscal year ${E.fiscal_year}, through ${month(E.record_date)}`);
const periodOf = (E) => E.period ?? `fiscal year ${E.fiscal_year}`;
const statement = (E, f) => `U.S. Treasury, Monthly Treasury Statement, Table 8, line ${lineOf(f)} (${published(f)}), ${periodOf(E)} · statement dated ${f.date} · `;

export const MONEY_IN = 'Money in counts everything Table 8 credits to the fund, including interest on its Treasury securities and money moved to it from other government accounts.';
export const DOLLARS = 'Amounts are in dollars of each year.';
export const TRUSTEES = [['https://www.ssa.gov/oact/TR/', "the Social Security Trustees' reports ↗"], ['https://www.cms.gov/oact/tr', "the Medicare Trustees' reports ↗"]];

// ---- The pop-ups ---------------------------------------------------------------------------------------------

const WHAT = {
  in: { words: 'money in', desc: (E) => `Everything Table 8 credits to the fund over ${periodOf(E)}, including interest on its Treasury securities and money moved to it from other government accounts.` },
  out: { words: 'money out', desc: (E) => `Everything Table 8 counts as paid out of the fund over ${periodOf(E)}.` },
  excess: { words: 'money in minus money out', desc: () => 'What the fund took in minus what it paid out, as Table 8 gives it. Below zero means it paid out more than it took in.' },
  held_start: { words: 'Treasury securities held at the start of the fiscal year', desc: () => 'What the fund held in Treasury securities at the start of the fiscal year, as Table 8 gives it.' },
  held_end: { words: (f) => `Treasury securities held at the close of ${month(f.date)}`, desc: (E, f) => `What the fund held in Treasury securities at the close of ${month(f.date)}, ${E.complete ? `the end of fiscal year ${E.fiscal_year}` : `the newest month of fiscal year ${E.fiscal_year} in the statement`}, as Table 8 gives it.` },
};
/** The pop-up of one of a fund's Table 8 figures (`part` is in, out, excess, held_start or held_end) for the year `E` of trust-funds.json. */
function partSheet(E, fund, part) {
  const D = E.funds[fund.key], f = D[part], w = WHAT[part];
  const ch = part === 'held_end' && D.held_start ? versus(f.value, D.held_start.value, 'the start of the fiscal year') : null;
  return { label: `${nameOf(fund)}: ${typeof w.words === 'function' ? w.words(f) : w.words}`, color: colorOfFund(fund), value: f.value, ch, desc: w.desc(E, f), src: sourceOf(E, f) };
}

/** The change in a fund's holdings over the year, which Table 8 does not give: held at the close less held at the start. */
function changeSheet(E, fund) {
  const D = E.funds[fund.key], start = D.held_start, end = D.held_end, value = minus(end.value, start.value);
  return {
    label: `${nameOf(fund)}: change in its holdings of Treasury securities`, color: colorOfFund(fund), value,
    desc: `How far what the fund held in Treasury securities ${value < 0 ? 'fell' : 'rose'} between the start of the fiscal year and the close of ${month(end.date)}. Table 8 gives the two holdings; OpenGov works out the change.`,
    src: [`Exactly ${exact(value)} · calculated by OpenGov: held at the close of ${month(end.date)}, ${exact(end.value)}, minus held at the start of the fiscal year, ${exact(start.value)} · ${statement(E, end)}`,
      link(end.verify_url, 'see the holdings at the close ↗'), ' · ', link(start.verify_url, 'see the holdings at the start ↗'), ' · ', saved(end.raw_path)],
  };
}

/** Money in minus money out, worked out when Table 8 gives no figure of its own for it. */
function excessSheet(E, fund) {
  const D = E.funds[fund.key];
  if (D.excess) return partSheet(E, fund, 'excess');
  const value = minus(D.in.value, D.out.value);
  return {
    label: `${nameOf(fund)}: money in minus money out`, color: colorOfFund(fund), value,
    desc: 'What the fund took in minus what it paid out. Table 8 gives no figure for it here, so OpenGov works it out from the two it does give. Below zero means it paid out more than it took in.',
    src: [`Exactly ${exact(value)} · calculated by OpenGov: money in, ${exact(D.in.value)}, minus money out, ${exact(D.out.value)} · ${statement(E, D.in)}`,
      link(D.in.verify_url, 'see money in ↗'), ' · ', link(D.out.verify_url, 'see money out ↗'), ' · ', saved(D.in.raw_path)],
  };
}

/** How far apart money in minus money out (`e`) and the change in holdings (`c`) are, as a calculated amount. */
function differenceSheet(E, fund, e, c) {
  const D = E.funds[fund.key], d = minus(e.value, c.value);
  const excessLink = D.excess ? [link(D.excess.verify_url, 'see money in minus money out ↗'), ' · '] : [link(D.in.verify_url, 'see money in ↗'), ' · ', link(D.out.verify_url, 'see money out ↗'), ' · '];
  return {
    label: `${nameOf(fund)}: money in minus money out, against the change in its holdings`, color: C.gray, value: Math.abs(d),
    desc: 'How far apart two figures of Table 8 are: what the fund took in less what it paid out, and how far its holdings of Treasury securities moved. Table 8 gives both, but not what separates them.',
    src: [`Exactly ${exact(Math.abs(d))} · calculated by OpenGov: the difference between money in minus money out, ${exact(e.value)}, and the change in holdings, ${exact(c.value)} (${exact(D.held_end.value)} at the close of ${month(D.held_end.date)} less ${exact(D.held_start.value)} at the start of the fiscal year) · ${statement(E, D.held_end)}`, ...excessLink,
      link(D.held_end.verify_url, 'see the holdings at the close ↗'), ' · ', link(D.held_start.verify_url, 'see the holdings at the start ↗'), ' · ', saved(D.held_end.raw_path)],
  };
}

// ---- The lead: in, out, the holdings, and how far the two moves differ ------------------------------------------

/**
 * The sentences at the top of the section for one fund in the year `E` of trust-funds.json: what it took in and paid
 * out, and how much more or less it paid out than it took in (Table 8's own figure); then, apart, how its holdings of
 * Treasury securities moved, from what to what; then, exactly when those two figures differ, by how much.
 * Returns { sentences, notes }: a note says where Table 8's figure for money in minus money out is not money in less money out.
 */
export function trustLead(E, fund) {
  const D = E?.funds?.[fund.key] ?? {};
  const name = nameOf(fund), The = `The ${name}`;
  const sentences = [], notes = [];
  // What it took in and paid out, and the difference between them. Table 8 gives that difference itself.
  const inOut = D.in && D.out;
  const e = inOut ? excessSheet(E, fund) : D.excess ? partSheet(E, fund, 'excess') : null;
  const c = D.held_start && D.held_end ? changeSheet(E, fund) : null;
  // Two amounts that round alike but differ are both given in full.
  const show = e && c ? pairing(Math.abs(e.value), Math.abs(c.value)) : money;
  if (inOut) {
    const x = e.value, tail = cents(x) === 0 ? ['as much as it took in.'] : [say(e, show(Math.abs(x))), ` ${x < 0 ? 'more' : 'less'} than it took in.`];
    sentences.push([`${The} took in `, say(partSheet(E, fund, 'in')), ` ${during(E)}${E.complete ? '' : ','} and paid out `, say(partSheet(E, fund, 'out')), ', ', ...tail]);
    if (D.excess && cents(D.excess.value) !== cents(D.in.value) - cents(D.out.value)) {
      const y = against(D.excess.value, minus(D.in.value, D.out.value));
      notes.push([`Table 8 gives money in minus money out as ${exact(D.excess.value)}, ${y.d} ${y.way} than money in less money out, ${exact(minus(D.in.value, D.out.value))}. The lead gives Table 8's figure.`]);
    }
  } else if (D.in || D.out) {
    const has = D.in ? 'in' : 'out';
    sentences.push([`${The} ${has === 'in' ? 'took in' : 'paid out'} `, say(partSheet(E, fund, has)), ` ${during(E)}. Table 8 gives no amount for what it ${has === 'in' ? 'paid out' : 'took in'}${e ? ', but gives money in minus money out as ' : '.'}`, ...(e ? [say(e, money(e.value)), '.'] : [])]);
  } else if (e) sentences.push([`Table 8 gives no amount for what the ${name} took in or paid out ${during(E)}, only money in minus money out: `, say(e, money(e.value)), '.']);
  else sentences.push([`Table 8 gives no amounts for what the ${name} took in or paid out ${during(E)}.`]);

  // How its holdings of Treasury securities moved: two published balances, and the change worked out from them.
  const at = D.held_end ? `the close of ${month(D.held_end.date)}` : E?.record_date ? `the close of ${month(E.record_date)}` : 'the close of the period';
  if (c) {
    const pair = pairing(D.held_start.value, D.held_end.value);
    const start = say(partSheet(E, fund, 'held_start'), pair(D.held_start.value)), end = say(partSheet(E, fund, 'held_end'), pair(D.held_end.value));
    sentences.push(cents(c.value) === 0
      ? ['Its holdings of Treasury securities did not change: ', start, ' at the start of the fiscal year and ', end, ` at ${at}.`]
      : [`Its holdings of Treasury securities ${c.value < 0 ? 'fell' : 'rose'} by `, say(c, show(Math.abs(c.value))), ', from ', start, ' at the start of the fiscal year to ', end, ` at ${at}.`]);
  } else if (D.held_start || D.held_end) {
    const has = D.held_end ? 'held_end' : 'held_start';
    sentences.push([`Its holdings of Treasury securities were `, say(partSheet(E, fund, has)), ` at ${has === 'held_end' ? at : 'the start of the fiscal year'}. Table 8 gives no amount for them at ${has === 'held_end' ? 'the start of the fiscal year' : at}.`]);
  } else sentences.push([`Table 8 gives no amount for the Treasury securities the fund held, at the start of the fiscal year or at ${at}.`]);

  // The two figures, side by side, exactly when they differ.
  if (e && c && cents(e.value) !== cents(c.value)) {
    const d = differenceSheet(E, fund, e, c), x = e.value, y = c.value;
    const crossed = (x > 0 && y < 0) || (x < 0 && y > 0);
    sentences.push(crossed
      ? [`The fund ${x > 0 ? 'took in more than it paid out, yet its holdings fell' : 'paid out more than it took in, yet its holdings rose'}: the two figures differ by `, say(d), ", and Treasury's table does not explain the difference."]
      : ['The two figures differ by ', say(d), "; Treasury's table does not explain the difference."]);
  }
  return { sentences, notes };
}

// ---- Table 5's lines for the same fund ------------------------------------------------------------------------

/**
 * The note on a fund whose outlays Table 5 gives in more than one line (the hospital fund: its own line and Health
 * Care Fraud and Abuse Control), and on any fund whose Table 5 lines do not add up to Table 8's outlays: the lines, as
 * amounts that open their pop-ups, and the gap in dollars. Null when there is nothing to say or a line is missing.
 */
export function table5Note(year, E, fund) {
  const F = year?.figures ?? {}, out = E?.funds?.[fund.key]?.out;
  const lines = (fund.table5 ?? []).map((id) => F[id]);
  if (!out || !lines.length || lines.some((f) => !f)) return null;
  const vs = year.complete ? 'last year' : 'the same period last year';
  const sheet = (f) => ({ label: f.label, color: colorOfFund(fund), value: f.value, ch: versus(f.value, f.prior, vs), desc: f.desc, src: sourceOf(year, f) });
  const [own, ...extra] = lines;
  const words = [];
  const shown = extra.filter((f) => cents(f.value) !== 0);
  if (shown.length) {
    words.push('Table 8 counts ', ...shown.flatMap((f, i) => [i ? ' and ' : '', 'the ', say(sheet(f)), ` Table 5 gives for “${published(f)}”`]), ` in what this fund paid out. By agency, the diagram lists ${shown.length > 1 ? 'those' : 'that'} separately, as Table 5 does, from the `, say(sheet(own)), ` line “${published(own)}”.`);
  }
  const sum = add(lines.map((f) => f.value));
  if (cents(sum) !== cents(out.value)) {
    const x = against(sum, out.value);
    const check = (year.validations ?? []).find((v) => v.check_id === `cross_table.mts8.${fund.key}`);
    words.push(`${words.length ? ' ' : ''}${lines.length > 1 ? `The ${COUNT[lines.length] ?? lines.length} lines of Table 5 add up to` : `Table 5 gives the fund's line, “${published(own)}”, as`} ${x.a}, ${x.d} ${x.way} than the ${x.b} Table 8 gives as paid out.`, check ? ` OpenGov's check “${check.name}” records the difference.` : '');
  }
  return words.length ? words.filter((w) => w !== '') : null;
}

// ---- The holdings at the end of each year ---------------------------------------------------------------------

/**
 * One bar a year, from the first year of trust-funds.json to the newest (the year in progress too, as far as its
 * statement runs): what the fund held in Treasury securities at the close of the statement. The year on show is
 * outlined. Pointing at a bar gives what the fund took in and paid out that year; each bar opens its own pop-up.
 */
export function holdingsModel(T, fund, fy) {
  const years = [...T.years].sort((a, b) => a.fiscal_year - b.fiscal_year);
  const bars = years.map((E) => {
    const D = E.funds?.[fund.key] ?? {}, f = D.held_end ?? null, at = month(f?.date ?? E.record_date);
    const label = `${E.fiscal_year}${E.complete ? '' : ' so far'}`;
    const flows = [D.in ? `took in ${money(D.in.value)}` : null, D.out ? `paid out ${money(D.out.value)}` : null].filter(Boolean).join(', ');
    return {
      fy: E.fiscal_year, complete: E.complete, date: f?.date ?? E.record_date, value: f ? f.value : null, text: f ? money(f.value) : null,
      sheet: f ? partSheet(E, fund, 'held_end') : null,
      tip: [`${label}: held at the close of ${at}`, f ? money(f.value) : 'no amount published', [flows, f ? 'click for the source' : null].filter(Boolean).join(' · ')],
      label: `${label}: ${f ? `${money(f.value)} in Treasury securities` : 'no amount published for its holdings'} at the close of ${at}${flows ? `; it ${flows.replace(', ', ' and ')}` : ''}`,
    };
  });
  const done = bars.filter((b) => b.complete), now = bars.filter((b) => !b.complete).at(-1) ?? null;
  const septembers = done.every((b) => b.date.slice(5, 7) === '09');
  const span = done.length ? `${septembers ? 'close of September, ' : ''}${done[0].fy}${done.length > 1 ? ` to ${done.at(-1).fy}` : ''}` : '';
  const when = [span, now ? `${now.fy} so far: close of ${month(now.date)}` : null].filter(Boolean).join('; ');
  const missing = bars.filter((b) => b.value === null);
  const selected = bars.findIndex((b) => b.fy === fy);
  return {
    kind: 'holdings', id: 'holdings', title: 'Treasury securities held at the end of each fiscal year', when, color: colorOfFund(fund), bars,
    selected: selected < 0 ? null : selected,
    legend: now ? [{ label: 'At the end of the fiscal year', faint: false }, { label: `${now.fy} so far, at the close of ${month(now.date)}`, faint: true }] : null,
    missing: missing.length ? `Table 8 gives no amount for this fund's holdings at the close of ${listOf(missing.map((b) => month(b.date)))}.` : null,
  };
}
const COUNT = { 2: 'two', 3: 'three', 4: 'four' };
const listOf = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

/** The size of the chart for a page `pageWidth` wide: as wide as the section's column (at most 1280, less its side margins), 220 high on a phone. */
export function holdingsLayout(pageWidth) {
  const page = Math.max(340, pageWidth);
  const side = Math.min(44, Math.max(16, page * 0.03));
  return { width: Math.round(Math.min(1280, page) - 2 * side), height: page < 760 ? 220 : 260, margin: { l: 52, r: 8, t: 12, b: 30 } };
}

/** A round step for the gridlines: 1, 2 or 5 times a power of ten, so that about four steps reach the top. */
export function gridStep(span) {
  if (!(span > 0)) return 1;
  const raw = span / 4, mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((k) => k * mag).find((s) => s >= raw);
}
/** A gridline's amount, short: "$0", "$500B", "$1T", "$1.5T". */
export function axisMoney(v) {
  if (v === 0) return '$0';
  const a = Math.abs(v), s = v < 0 ? '−' : '';
  const [letter, size] = a >= 1e12 ? ['T', 1e12] : a >= 1e9 ? ['B', 1e9] : a >= 1e6 ? ['M', 1e6] : ['', 1];
  return `${s}$${Number((a / size).toPrecision(6))}${letter}`;
}

/**
 * Where everything in the chart goes: each bar (null where Table 8 gives no amount), with the band around it that a
 * pointer or a finger can hit, the gridlines and their amounts, a year under the bars that ticks() keeps, and `at(px)`,
 * the bar nearest a place across the chart.
 */
export function holdingsChart(model, pageWidth) {
  const { width, height, margin } = holdingsLayout(pageWidth);
  const n = model.bars.length, idx = model.bars.map((_, i) => i);
  const values = model.bars.map((b) => b.value).filter((v) => typeof v === 'number');
  const high = Math.max(0, ...values), low = Math.min(0, ...values);
  const step = gridStep(high - low);
  const top = Math.max(step, Math.ceil(high / step) * step), bottom = Math.floor(low / step) * step;
  const f = frame({ width, height, margin, x: [-0.5, n - 0.5], y: [bottom, top] });
  const band = (f.right - f.left) / n, w = Math.max(2, band * 0.62);
  const bars = model.bars.map((b, i) => (b.value === null ? null : {
    i, x: f.x(i) - w / 2, width: w, y: Math.min(f.y(b.value), f.y(0)), height: Math.abs(f.y(0) - f.y(b.value)),
    band: { x: f.x(i) - band / 2, width: band }, selected: i === model.selected, faint: !b.complete,
  }));
  const years = model.bars.map((b) => b.fy);
  const labels = ticks(years, width).map((fy) => ({ text: String(fy), x: f.x(years.indexOf(fy)) }));
  const grid = Array.from({ length: Math.round((top - bottom) / step) + 1 }, (_, k) => bottom + k * step).map((v) => ({ text: axisMoney(v), y: f.y(v), zero: v === 0 }));
  return { width, height, left: f.left, right: f.right, top: f.top, bottom: f.bottom, x: f.x, bars, labels, grid, at: (px) => nearest(f, idx, px) };
}

// ---- The whole section --------------------------------------------------------------------------------------

/**
 * The section for one year and one fund (`key`, the first fund when it is not one of the file's), or null without
 * trust-funds.json. `year` is the year's own file; `T` is trust-funds.json.
 */
export function trustView(year, T, key = null) {
  if (!T?.funds?.length || !T?.years?.length) return null;
  const fund = T.funds.find((f) => f.key === key) ?? T.funds[0];
  return { funds: T.funds.map((f) => ({ key: f.key, label: f.label, short: f.short ?? f.label, pressed: f.key === fund.key })), fund: fund.key, ...fundView(year, T, fund) };
}

/** What the section shows for one fund: the lead, the notes under it, the chart, and the notes under that. */
export function fundView(year, T, fund) {
  const E = T.years.find((y) => y.fiscal_year === year.fiscal_year) ?? null;
  const lead = E ? trustLead(E, fund) : { sentences: [[`OpenGov has no Table 8 for fiscal year ${year.fiscal_year}, so it cannot say what the ${nameOf(fund)} took in, paid out or held that year.`]], notes: [] };
  const table5 = E ? table5Note(year, E, fund) : null;
  return {
    lead: lead.sentences, notes: [...lead.notes, ...(table5 ? [table5] : [])],
    chart: holdingsModel(T, fund, year.fiscal_year),
    caption: `${MONEY_IN} ${DOLLARS}`,
    trustees: ['The Social Security and Medicare Trustees publish their projections for each fund, including when they expect a fund to run out: ', link(...TRUSTEES[0]), ' and ', link(...TRUSTEES[1]), '.'],
  };
}

/** Every pop-up the section's amounts open, in the order the page draws them. (Each bar of the chart opens its own: model.chart.bars[i].sheet.) */
export function sheetsIn(model) {
  const words = (parts) => (parts ?? []).filter((p) => typeof p !== 'string').map((p) => p.sheet);
  return [...model.lead.flatMap(words), ...model.notes.flatMap(words)];
}
