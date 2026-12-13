// What the trust funds section shows, for one of four funds at a time (Social Security's retirement and disability
// funds, Medicare's hospital fund and its fund for doctors and drugs): what the fund took in and paid out in the year,
// how its holdings of Treasury securities moved, and those holdings at the end of every year.
// Like web/debt-views.js, this builds what the page shows without drawing it, so test/site-trust.test.mjs can check it
// over every year and fund. index.html draws it.
//
// The figures are Table 8 of the Monthly Treasury Statement, from trust-funds.json (each identical to the one in the
// year's own file). The tag on what a fund paid out, where Table 5 splits it in two, reads Table 5's lines from the year's file.
// Every amount the section prints opens a pop-up: `sheet` is what openSheet is handed. An amount in words is
// { text, sheet }, and a run of words is a list of words and amounts. The fund's money in minus money out (a tile) and the
// change in its holdings (the holdings row) are two figures, each named, and never printed as one; where they differ a
// tag gives how far apart they are. Tags are { rule, words, body } (web/info.js RULES), each kept in view.

import { money, exact, versus, month, day } from './lib.js';
import { C, link, saved, sourceOf, tagOf } from './views.js';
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
export const TRUSTEES = [['https://www.ssa.gov/oact/TR/', 'Social Security ↗'], ['https://www.cms.gov/oact/tr', 'Medicare ↗']];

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

// ---- The tiles: in, out, and Table 8's money in minus money out ----------------------------------------------

/** "FY2027 so far, through Nov 2026": how far the figures of a year in progress run. */
const soFar = (E) => `FY${E.fiscal_year} so far, through ${month(E.record_date, true)}`;
/** "Nov 30": the day of a balance, short, without its year. */
const dayShort = (iso) => day(iso, true).replace(/, \d{4}$/, '');

/**
 * The three tiles over the section for one fund in the year `E` of trust-funds.json: what it took in (`in`, with what
 * money in counts behind its ⓘ), what it paid out (`out`, with the tag that sets it beside Table 5 where they differ), and
 * Table 8's money in minus money out (`excess`; worked out from the two, and labelled so, where Table 8 gives none). Each
 * is { key, label, amount ({ text, sheet }, or null where Table 8 gives none), info (an ⓘ's words, or null), tags }.
 * A figure Table 8 does not give is named, never printed.
 */
export function trustTiles(year, E, fund) {
  const D = E?.funds?.[fund.key] ?? {};
  const amount = (part) => (D[part] ? say(partSheet(E, fund, part)) : null);
  const e = D.in && D.out ? excessSheet(E, fund) : D.excess ? partSheet(E, fund, 'excess') : null;
  const tags = [];
  // Table 8's own figure for money in minus money out, where it is not money in less money out: the tile gives Table 8's, and says by how much.
  if (D.excess && D.in && D.out && cents(D.excess.value) !== cents(D.in.value) - cents(D.out.value)) {
    const y = against(D.excess.value, minus(D.in.value, D.out.value));
    tags.push(tagOf('gap', `In − Out differs by ${money(Math.abs(minus(D.excess.value, minus(D.in.value, D.out.value))))}`, `Table 8 gives money in minus money out as ${exact(D.excess.value)}, ${y.d} ${y.way} than money in less money out, ${exact(minus(D.in.value, D.out.value))}. The tile gives Table 8's figure.`));
  }
  const t5 = E ? table5Tag(year, E, fund) : null;
  return [
    { key: 'in', label: 'In', amount: amount('in'), info: MONEY_IN, tags: [] },
    { key: 'out', label: 'Out', amount: amount('out'), info: null, tags: t5 ? [t5] : [] },
    { key: 'excess', label: D.excess || !e ? 'In − out (Table 8)' : 'In − out (calculated)', amount: e ? say(e) : null, info: null, tags },
  ];
}

/**
 * The holdings row: Treasury securities held at the start of the fiscal year → at the close of the statement, and the
 * change (calculated) between them; with the tag that gives how far that change is from money in minus money out,
 * exactly when the two differ. Where Table 8 of the year's statement prints no holdings, the sentences of noHoldings()
 * (`T`, trust-funds.json, has the next year's statement). { parts, tags }.
 */
export function holdingsRow(E, fund, T = null) {
  const D = E?.funds?.[fund.key] ?? {};
  const e = D.in && D.out ? excessSheet(E, fund) : D.excess ? partSheet(E, fund, 'excess') : null;
  const c = D.held_start && D.held_end ? changeSheet(E, fund) : null;
  if (!c) {
    const at = D.held_end ? 'held_end' : D.held_start ? 'held_start' : null;
    if (!at) return { parts: noHoldings(T, fund, [E]), tags: [] };
    return { parts: ['Holdings ', say(partSheet(E, fund, at)), at === 'held_end' ? ` at the close of ${month(D.held_end.date, true)}; none at the start of the year.` : ' at the start of the year; none at its close.'], tags: [] };
  }
  // Two amounts that round alike but differ are both given in full, here and against money in minus money out.
  const pair = pairing(D.held_start.value, D.held_end.value), show = e ? pairing(Math.abs(e.value), Math.abs(c.value)) : money;
  const signed = `${c.value > 0 ? '+' : ''}${show(c.value)}`;
  const parts = ['Holdings ', say(partSheet(E, fund, 'held_start'), pair(D.held_start.value)), ' → ', say(partSheet(E, fund, 'held_end'), pair(D.held_end.value)), ' · ', say(c, signed), ' (calculated)'];
  const tags = [];
  if (e && cents(e.value) !== cents(c.value)) {
    const d = differenceSheet(E, fund, e, c), x = e.value, y = c.value;
    const crossed = (x > 0 && y < 0) || (x < 0 && y > 0);
    const both = `money in minus money out (${show(x)}) and the change in holdings (${show(y)}) differ by `;
    tags.push(tagOf('gap', `≠ in − out by ${money(d.value)}`, crossed
      ? [`The fund ${x > 0 ? 'took in more than it paid out, yet its holdings fell' : 'paid out more than it took in, yet its holdings rose'}: ${both}`, say(d), ", and Treasury's table does not explain the difference."]
      : [`${both.charAt(0).toUpperCase()}${both.slice(1)}`, say(d), "; Treasury's table does not explain the difference."]));
  }
  return { parts, tags };
}

/** The tag over a year in progress: its money in and out are of the months so far, and its holdings at the close of the newest. */
export function lateTag(E) {
  if (!E || E.complete) return null;
  return tagOf('late', soFar(E), `Money in and money out ${during(E)}; holdings at the close of ${month(E.record_date)}. The fiscal year is not over.`);
}

// ---- Table 5's lines for the same fund ------------------------------------------------------------------------

/**
 * The tag on what a fund paid out, where Table 8's figure is not the fund's own line of Table 5 (the hospital fund: Table 8
 * counts Health Care Fraud and Abuse Control in it, which Table 5 gives apart), or Table 5's lines for the fund do not add
 * up to it: `Out ≠ Table 5 by {d}`, d being how far Table 8's figure is from the fund's own line (or, where that is the same,
 * from the lines together). Behind it: the difference, Table 5's lines (each an amount that opens its pop-up) and the gap
 * to them in dollars. Null when there is nothing to say or a line is missing.
 */
export function table5Tag(year, E, fund) {
  const F = year?.figures ?? {}, out = E?.funds?.[fund.key]?.out;
  const lines = (fund.table5 ?? []).map((id) => F[id]);
  if (!out || !lines.length || lines.some((f) => !f)) return null;
  const vs = year.complete ? 'last year' : 'the same period last year';
  const sheet = (f) => ({ label: f.label, color: colorOfFund(fund), value: f.value, ch: versus(f.value, f.prior, vs), desc: f.desc, src: sourceOf(year, f) });
  const [own, ...extra] = lines;
  const sum = add(lines.map((f) => f.value));
  const dOwn = cents(out.value) - cents(own.value), dSum = cents(sum) - cents(out.value);
  if (!dOwn && !dSum) return null;
  const words = [];
  if (dOwn) {
    const x = against(out.value, own.value);
    words.push(`Table 8's ${x.a} is ${x.d} ${x.way} than Table 5's line “${published(own)}”, `, say(sheet(own), x.b), '.');
  }
  const shown = extra.filter((f) => cents(f.value) !== 0);
  if (shown.length) words.push(' Table 8 counts ', ...shown.flatMap((f, i) => [i ? ' and ' : '', 'the ', say(sheet(f)), ` Table 5 gives for “${published(f)}”`]), ` in what this fund paid out; by agency, the diagram lists ${shown.length > 1 ? 'those' : 'that'} separately, as Table 5 does.`);
  if (dSum && lines.length > 1) {
    const x = against(sum, out.value);
    words.push(` The ${COUNT[lines.length] ?? lines.length} lines of Table 5 add up to ${x.a}, ${x.d} ${x.way} than the ${x.b} Table 8 gives as paid out.`);
  }
  const check = dSum ? (year.validations ?? []).find((v) => v.check_id === `cross_table.mts8.${fund.key}`) : null;
  if (check) words.push(` OpenGov's check “${check.name}” records the difference.`);
  const d = Math.abs(dOwn || dSum) / 100;
  if (typeof words[0] === 'string') words[0] = words[0].replace(/^ /, '');
  // The tag sits with the tiles' other tags, under them, so its words name the tile they are about.
  return tagOf('gap', `Out ≠ Table 5 by ${money(d)}`, words.filter((w) => w !== ''));
}

// ---- The holdings at the end of each year ---------------------------------------------------------------------

/** Years in runs: "2020–2022", "2016, 2020–2022". */
const runsOf = (fys) => fys.reduce((out, fy) => { const last = out.at(-1); if (last && fy === last[1] + 1) last[1] = fy; else out.push([fy, fy]); return out; }, []).map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(', ');

/**
 * One bar a year, from the first year of trust-funds.json to the newest (the year in progress too, as far as its
 * statement runs): what the fund held in Treasury securities at the close of the statement. The year on show is
 * outlined. Pointing at a bar gives what the fund took in and paid out that year; each bar opens its own pop-up.
 * In view: the heading, a legend (the year in progress "so far", fainter), the unit, and a tag naming the years Table 8
 * gives no holdings for; behind the heading's ⓘ (`background`), which close each bar is, and the Trustees.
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
      tip: [`${label}: held at the close of ${at}`, f ? money(f.value) : `none in Table 8 of the ${at} statement`, [flows, f ? 'click for the source' : null].filter(Boolean).join(' · ')],
      label: `${label}: ${f ? `${money(f.value)} in Treasury securities at the close of ${at}` : `Table 8 of the ${at} statement prints no holdings for this fund`}${flows ? `; it ${flows.replace(', ', ' and ')}` : ''}`,
    };
  });
  const done = bars.filter((b) => b.complete), now = bars.filter((b) => !b.complete).at(-1) ?? null;
  const septembers = done.every((b) => b.date.slice(5, 7) === '09');
  const span = done.length ? `${septembers ? 'close of September, ' : ''}${done[0].fy}${done.length > 1 ? ` to ${done.at(-1).fy}` : ''}` : '';
  const when = [span, now ? `${now.fy} so far: close of ${month(now.date)}` : null].filter(Boolean).join('; ');
  const missing = bars.filter((b) => b.value === null);
  const selected = bars.findIndex((b) => b.fy === fy);
  const goneParts = missing.length ? noHoldings(T, fund, missing.map((b) => years.find((E) => E.fiscal_year === b.fy))) : null;
  const gone = goneParts ? goneParts.map((p) => (typeof p === 'string' ? p : p.text)).join('') : null;
  const background = [
    `What the fund held in Treasury securities ${septembers ? 'at the close of September, the end of each fiscal year' : 'at the end of each fiscal year'}${done.length ? `, ${done[0].fy}${done.length > 1 ? ` to ${done.at(-1).fy}` : ''}` : ''}, as Table 8 of the Monthly Treasury Statement gives it${now ? `; ${now.fy} so far, at the close of ${month(now.date)}` : ''}.`,
    DOLLARS,
    'The Social Security and Medicare Trustees publish their projections for each fund, including when they expect a fund to run out.',
  ].join(' ');
  return {
    kind: 'holdings', id: 'holdings', title: 'Holdings at year-end', when, background, color: colorOfFund(fund), bars,
    selected: selected < 0 ? null : selected,
    legend: [{ label: 'End of fiscal year', faint: false }, ...(now ? [{ label: `${now.fy} so far (${month(now.date, true).slice(0, 3)})`, faint: true }] : [])],
    unit: 'Dollars of each year',
    missing: gone,
    tags: gone ? [tagOf('absent', `${runsOf(missing.map((b) => b.fy))} not drawn`, goneParts)] : [],
  };
}
/**
 * What Table 8 prints where a year's statement gives no holdings for the fund, statement by statement: that it prints
 * none, and, where the next year's statement gives the fund's holdings at the start of its fiscal year (what it held as
 * the year without them closed), that amount, which opens its pop-up. `Es` are those years of trust-funds.json `T`.
 */
function noHoldings(T, fund, Es) {
  const parts = [`Table 8 of the ${listOf(Es.map((E) => month(E.record_date)))} statement${Es.length > 1 ? 's' : ''} prints no holdings for this fund.`];
  for (const E of Es) {
    const N = T?.years?.find((y) => y.fiscal_year === E.fiscal_year + 1);
    if (N?.funds?.[fund.key]?.held_start) parts.push(` The ${month(N.record_date)} statement gives `, say(partSheet(N, fund, 'held_start')), ` at the start of fiscal year ${N.fiscal_year}.`);
  }
  return parts;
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
 * The fund cards: each fund's name, what it held at the close of the year on show (in a year in progress, of its newest
 * month, with the day), and a bar a year of what it held at each year-end, the year in progress fainter. A card is the
 * fund's button; the pressed one is the fund on show. Each is { key, label, short, pressed, color, held, words, name, spark }.
 */
function cardsOf(year, T, fund) {
  const E = T.years.find((y) => y.fiscal_year === year.fiscal_year) ?? null;
  const years = [...T.years].sort((a, b) => a.fiscal_year - b.fiscal_year);
  return T.funds.map((f) => {
    const held = E?.funds?.[f.key]?.held_end ?? null;
    return {
      key: f.key, label: f.label, short: f.short ?? f.label, pressed: f.key === fund.key, color: colorOfFund(f),
      held: held ? held.value : null,
      words: held ? `${money(held.value)} held${E.complete ? '' : `, ${dayShort(held.date)}`}` : '—',
      name: `${f.label}: ${held ? `${money(held.value)} in Treasury securities at the close of ${month(held.date)}` : E ? `Table 8 of the ${month(E.record_date)} statement prints no holdings for this fund` : `OpenGov has no Table 8 for fiscal year ${year.fiscal_year}`}`,
      spark: years.map((Y) => ({ fy: Y.fiscal_year, value: Y.funds?.[f.key]?.held_end?.value ?? null, complete: Y.complete, on: Y.fiscal_year === year.fiscal_year })),
    };
  });
}

/**
 * The section for one year and one fund (`key`, the first fund when it is not one of the file's), or null without
 * trust-funds.json. `year` is the year's own file; `T` is trust-funds.json.
 */
export function trustView(year, T, key = null) {
  if (!T?.funds?.length || !T?.years?.length) return null;
  const fund = T.funds.find((f) => f.key === key) ?? T.funds[0];
  return { funds: cardsOf(year, T, fund), fund: fund.key, ...fundView(year, T, fund) };
}

/**
 * What the section shows for one fund: the tiles (in, out, Table 8's in − out), the tag of a year in progress, the
 * holdings row, the chart and the way to the Trustees' reports. A year trust-funds.json does not have says so in place
 * of the tiles and the holdings (`none`).
 */
export function fundView(year, T, fund) {
  const E = T.years.find((y) => y.fiscal_year === year.fiscal_year) ?? null;
  return {
    none: E ? null : `OpenGov has no Table 8 for fiscal year ${year.fiscal_year}, so it cannot say what the ${nameOf(fund)} took in, paid out or held that year.`,
    tiles: E ? trustTiles(year, E, fund) : null,
    late: lateTag(E),
    holdings: E ? holdingsRow(E, fund, T) : null,
    chart: holdingsModel(T, fund, year.fiscal_year),
    trustees: ["When a fund runs out: Trustees' reports, ", link(...TRUSTEES[0]), ' · ', link(...TRUSTEES[1])],
  };
}

/** Every tag of the section, in the order drawn: [where, tag]. */
export function tagsIn(model) {
  return [
    ...(model.tiles ?? []).flatMap((t) => t.tags.map((g) => [t.key, g])),
    ...(model.late ? [['late', model.late]] : []),
    ...(model.holdings?.tags ?? []).map((g) => ['holdings', g]),
    ...(model.chart?.tags ?? []).map((g) => ['chart', g]),
  ];
}

/**
 * Every pop-up the section's amounts open, in the order the page draws them: the tiles' amounts, the amounts in the
 * tiles' tags' notes, the holdings row's, those in its tag's note, and those in the notes of the chart's tags. (Each bar
 * of the chart opens its own: model.chart.bars[i].sheet.)
 */
export function sheetsIn(model) {
  const parts = (ps) => [ps ?? []].flat().filter((p) => p && typeof p !== 'string').map((p) => p.sheet);
  return [
    ...(model.tiles ?? []).map((t) => t.amount?.sheet).filter(Boolean),
    ...(model.tiles ?? []).flatMap((t) => t.tags.flatMap((g) => parts(g.body))),
    ...(model.late ? parts(model.late.body) : []),
    ...parts(model.holdings?.parts),
    ...(model.holdings?.tags ?? []).flatMap((g) => parts(g.body)),
    ...(model.chart?.tags ?? []).flatMap((g) => parts(g.body)),
  ];
}
