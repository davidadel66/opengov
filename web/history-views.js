// History since 1940: the chart of the gap over the years since 2015 or since 1940, the card of a year before 2015, and
// the charts of one amount a year since 1940 (debt owed outside the government, and interest on the debt).
// Before 2015 the amounts are OMB's Historical Tables (history.json, from the edition OpenGov has pinned); from 2015 they
// are Treasury's September statements, the figures of the diagram. Every point says which, and where the two compilers
// meet, the chart marks the place and the tooltip there gives both.
// Pure, like web/views.js: test/site-history.test.mjs runs it over every year of history.json and every way of showing
// amounts. index.html draws what it returns.

import { h, money, exact, gdpShare, day, month } from './lib.js';
import { C, colorOf, link, saved, moved, sourceOf, gapSheet, gapDebtTag, widestOf, tagOf } from './views.js';
import { convert, trendIn, trendHint, howConverted, yearOf, lower } from './perspective.js';
import { frame, segments, ticks, nearest, textWidth, seamPlaces, SEAM_ROW } from './chart-draw.js';
import { gridStep, axisMoney } from './trust-views.js';
import { gapTail, seriesTail, trackRecord, projectionTag, noProjectionTag } from './outlook-views.js';

const cents = (v) => Math.round(v * 100);
const add = (xs) => xs.reduce((t, v) => t + cents(v), 0) / 100;
/** How to print two amounts set side by side: short, unless both round to the same short figure while they differ, when both are given in full. */
const pairing = (a, b) => (money(a) === money(b) && cents(a) !== cents(b) ? exact : money);

/** The first fiscal year history.json takes from Treasury's statements: before it, its amounts are OMB's. */
export const firstTreasury = (H) => H?.seam?.first_treasury_year ?? null;
/** Whether history.json has years before Treasury's for the page to show. */
export const hasHistory = (H) => Boolean(firstTreasury(H) && H?.edition && H?.years?.some((y) => y.fiscal_year < firstTreasury(H) && y.omb));
/** The years before Treasury's, each of which has a card. */
export const cardYears = (H) => (hasHistory(H) ? H.years.filter((y) => y.fiscal_year < firstTreasury(H) && y.omb).map((y) => y.fiscal_year) : []);
/** OMB's tables, as a tooltip names them. */
export const ombName = (H) => `OMB Historical Tables (Budget for ${H.edition.budget_year})`;
const treasuryName = (date) => `Treasury, statement of ${month(date)}`;
const restated = (H) => `OMB restates past years to today's categories in each edition. Treasury's own statements begin with ${firstTreasury(H)} on this site.`;
/** The month a fiscal year ended: June before the change of fiscal year in 1976, September from fiscal year 1977. */
const endMonth = (fy) => `${fy}-${fy >= 1977 ? '09' : '06'}`;
const monthsApart = (a, b) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));

// ---- The chart of the gap ------------------------------------------------------------------------------------

/** The two ranges the chart can show: the years of Treasury's statements (the default), or every year since 1940. */
export const RANGES = ['2015', '1940'];

/**
 * The years the chart of the gap draws, oldest first: { fiscal_year, receipts, outlays, balance, debt, debt_date, from,
 * source }. Since 2015 they are the finished years of the index; since 1940, every year of history.json.
 */
export function historyRows(index, H, range) {
  if (range === '1940' && hasHistory(H)) {
    return H.years.map((y) => ({
      fiscal_year: y.fiscal_year, receipts: y.receipts, outlays: y.outlays, balance: y.balance, debt: y.debt_total, debt_date: y.debt_total_date, from: y.drawn_from,
      source: y.drawn_from === 'omb' ? ombName(H) : treasuryName(y.treasury?.record_date ?? `${y.fiscal_year}-09-30`),
      // Total debt is Treasury's in every year; beside OMB's amounts the tooltip says so.
      debtWords: y.drawn_from === 'omb' ? "Treasury's total debt" : 'Total debt',
    }));
  }
  return index.fiscal_years.filter((y) => y.complete).map((y) => ({ fiscal_year: y.fiscal_year, receipts: y.receipts, outlays: y.outlays, balance: y.balance, debt: y.debt, debt_date: y.debt_date, from: 'treasury', source: treasuryName(y.record_date) }));
}

/**
 * How total debt moved into each year, in words. Where two year-ends are more than a year apart (June 30, 1976 to
 * September 30, 1977, when the fiscal year moved), both dates are named, and the transition quarter.
 */
export function debtMovesSince(rows, H) {
  return Object.fromEntries(rows.slice(1).map((r, i) => {
    const p = rows[i], words = moved(p.debt, r.debt);
    const long = p.debt_date && r.debt_date && monthsApart(p.debt_date, r.debt_date) > 12;
    return [r.fiscal_year, long ? `${words} from ${day(p.debt_date)} to ${day(r.debt_date)}${H?.transition_quarter ? ', a period that includes the transition quarter' : ''}` : words];
  }));
}

/** The sentence of the caption on where the amounts since 1940 come from, and the three months that are no fiscal year's. */
export function historyCaption(H) {
  const first = firstTreasury(H), tq = H.transition_quarter;
  return `Before ${first} the amounts are OMB's Historical Tables (Budget for Fiscal Year ${H.edition.budget_year}); from ${first}, Treasury's September statements, as in the diagram.${tq ? ` ${tq.period} (the transition quarter) belongs to no fiscal year and is not drawn.` : ''}`;
}

/**
 * The tooltip's words at the last year before Treasury's: OMB's amount spent and Treasury's for the same year, from the
 * prior-year column of its first September statement, and the difference, in dollars.
 */
export function seamWords(H, mode) {
  const t = H.seam?.treasury_2014, fy = firstTreasury(H) - 1, y = H.years.find((x) => x.fiscal_year === fy), next = H.years.find((x) => x.fiscal_year === fy + 1);
  if (!t || !y?.omb || typeof t.outlays !== 'number') return null;
  const show = pairing(y.outlays, t.outlays), d = Math.abs(cents(y.outlays) - cents(t.outlays)) / 100;
  const statement = next?.treasury?.record_date ? `Treasury's statement of ${month(next.treasury.record_date)}` : "Treasury's next statement";
  return `${mode === 'dollars' ? '' : 'In dollars, '}OMB counts ${show(y.outlays)} out for ${fy}; ${statement} gives ${show(t.outlays)} for that year; ${d ? `the two differ by ${(d < 1e6 ? exact : money)(d)}` : 'the two agree'}`;
}

/**
 * Where the chart marks a change of source, between two years: OMB's tables and Treasury's statements, and, in a share
 * of GDP, OMB's GDP and BEA's. `rows` have `fiscal_year` and `from`; `drawn[i]` says whether year i is drawn. Each seam
 * has its words on either side (`left`, `right`), shorter words for a phone (`short`), and a row of its own over the plot.
 */
export function seamsOf(rows, drawn, mode, P) {
  const seams = [];
  const i = rows.findIndex((r, k) => k > 0 && r.from === 'treasury' && rows[k - 1].from === 'omb');
  if (i > 0) seams.push({ at: [rows[i - 1].fiscal_year, rows[i].fiscal_year], left: "OMB's Historical Tables", right: "Treasury's statements", short: ['OMB', 'Treasury'], row: 0 });
  if (mode === 'share') {
    const shown = rows.filter((r, k) => drawn[k]), gdp = (r) => yearOf(P, r.fiscal_year)?.gdp_source;
    const k = shown.findIndex((r, j) => j > 0 && gdp(r) === 'bea_nipa' && gdp(shown[j - 1]) === 'omb_historical_tables');
    if (k > 0) seams.push({ at: [shown[k - 1].fiscal_year, shown[k].fiscal_year], left: null, right: `GDP: OMB's figures before ${shown[k].fiscal_year}`, short: [null, `GDP before ${shown[k].fiscal_year}: OMB`], row: seams.length });
  }
  return seams;
}

/**
 * The chart of the gap over `range` ('2015' or '1940'), as `mode` shows it: web/perspective.js trendIn's model (points,
 * caption, end labels, tooltips), with the rows drawn, where the sources change (`seams`), and what a click on each
 * year does (`pick(i)`: { fiscal_year, card }, a card for a year before Treasury's statements; { projection } for a year
 * CBO projects, whose pop-up is `sheet(i)`).
 * With CBO's projections (`Pr`, projections.json), in dollars and as a share of GDP the chart goes on after the newest
 * finished year: those rows are `projected`, drawn dashed on a band of their own, and the caption says what they are;
 * `past` is how CBO's past projections of the deficit compared with Treasury's figures. In the other ways of showing
 * amounts the caption says why there is no projection. Nothing projected enters the caption's widest gap or the debt sentence.
 */
export function historyModel(index, H, year, mode, P, range = '2015', Pr = null) {
  const r = range === '1940' && hasHistory(H) ? '1940' : '2015';
  const rows = historyRows(index, H, r);
  const seam = r === '1940' ? firstTreasury(H) - 1 : null;
  const T = trendIn(rows, year, mode, P, r === '1940' ? { moves: debtMovesSince(rows, H), intro: historyCaption(H), extra: (i) => (rows[i].fiscal_year === seam ? seamWords(H, mode) : null) } : {});
  const seams = seamsOf(rows, T.points.map((p) => p.outlays !== null), mode, P);
  const pick = (i) => ({ fiscal_year: rows[i].fiscal_year, card: rows[i].from === 'omb' });
  const tail = Pr ? gapTail(index, Pr, mode) : null;
  const notes = gapNotes(H, rows, year, mode, P, T, tail);
  if (!tail?.rows) return { ...T, ...notes, caption: [T.caption, tail?.off].filter(Boolean).join(' '), range: r, rows, seams, pick, projected: () => false, tail: null, past: [] };
  // The projection follows on from the newest finished year: its rows and points after the chart's own.
  const n = rows.length, all = [...rows, ...tail.rows], points = [...T.points, ...tail.points];
  // Each line's label goes at the end of that line as drawn: CBO's last year where the projection reaches, saying so.
  const lastOf = (key) => points.findLastIndex((p) => p[key] !== null);
  const endWords = (key, word) => {
    const i = lastOf(key);
    if (i < n) return [i, T.ends ? T.ends[key === 'outlays' ? 'out' : 'in'] : null];
    const v = points[i][key];
    return [i, [`${word} ${mode === 'share' ? gdpShare(v) : money(v)}`, mode === 'share' ? 'of GDP, CBO' : 'CBO']];
  };
  const [outAt, outWords] = endWords('outlays', 'Out'), [inAt, inWords] = endWords('receipts', 'In');
  return {
    ...T, ...notes, range: r, rows: all, points,
    caption: [T.caption, tail.caption].join(' '),
    ends: outWords && inWords ? { out: outWords, in: inWords, at: T.ends?.at ?? -1, outAt, inAt } : T.ends,
    seams: [...seams, { ...tail.seam, row: seams.length }],
    tip: (i) => (i < n ? T.tip(i) : tail.tip(i - n)),
    pick: (i) => (i < n ? pick(i) : { fiscal_year: all[i].fiscal_year, projection: true }),
    sheet: (i) => (i < n ? null : tail.sheet(i - n)),
    projected: (i) => i >= n,
    tail: { from: tail.rows[0].fiscal_year, to: tail.rows.at(-1).fiscal_year, label: tail.v.label },
    past: trackRecord(index, Pr, ['balance']),
  };
}

/**
 * What the chart of the gap says in tags, and the label of its widest gap. `tags` go under the chart: how the gap of the
 * year on show (or the last finished year) compares with how total debt moved, both in dollars and named, with "widest
 * since" in dollars; the years a way of showing amounts cannot convert, not drawn; and, where the way of showing amounts
 * draws no projection, that there is none. `legendTag` goes in the legend while the projection is drawn. `widest` is the
 * widest gap of the years drawn, as shown (never a projected year, never a surplus): { at, fiscal_year, value, short,
 * text, needsYear, sheet(file) }, its pop-up that year's gap, from the year's own file where it is Treasury's.
 */
function gapNotes(H, rows, year, mode, P, T, tail) {
  const shown = rows.map((r) => ({ fy: r.fiscal_year, gap: -cents(r.balance), text: money(Math.abs(r.balance)) }));
  const since = mode === 'dollars' && year.complete ? widestOf(shown, year.fiscal_year)?.since ?? null : null;
  const left = T.notDrawn ?? [];
  const tags = [
    gapDebtTag(rows, year, { since, body: T.debtNote }),
    left.length ? tagOf('absent', `${left.map((x) => x.fiscal_year).join(', ')} not drawn`, left.map((x) => x.words).join(' ')) : null,
    tail?.off ? tail.tag : null,
  ].filter(Boolean);
  const w = T.widest;
  const widest = w ? { ...w, text: `Widest: ${w.short}, ${w.fiscal_year}`, needsYear: rows[w.at].from !== 'omb', sheet: (file = null) => widestSheet(H, rows[w.at], mode, P, file) } : null;
  return { tags, legendTag: tail?.rows ? tail.tag : null, widest };
}
/** The pop-up of one year's gap from the chart: Treasury's, as the headline "Borrowed" of that year gives it, or OMB's, from Table 1.1; converted as the chart shows it. */
function widestSheet(H, r, mode, P, file) {
  const fy = r.fiscal_year, value = Math.abs(r.balance), color = colorOf('flow.deficit');
  const conv = mode === 'dollars' ? null : convert(value, fy, mode, P);
  if (r.from === 'omb') {
    const y = H?.years?.find((x) => x.fiscal_year === fy), c = y?.omb?.balance;
    return { label: `Borrowed, ${fy}`, color, value, desc: `What the government spent in fiscal year ${fy} (${y?.period ?? fy}) beyond what it collected, as OMB's Historical Tables count it: the deficit. ${restated(H)}`, src: c ? [...ombSrc(H, c), ' (a deficit, printed there as a negative number)'] : null, conv };
  }
  const bal = file?.figures?.balance;
  if (bal && cents(Math.abs(bal.value)) === cents(value)) { const g = gapSheet(file, null); return { color, ...g, label: `${g.label}, ${fy}`, conv }; }
  return { label: `Borrowed, ${fy}`, color, value, desc: `What the government spent in fiscal year ${fy} beyond what it collected: the deficit.`, src: [`Exactly ${exact(value)} · U.S. Treasury, Monthly Treasury Statement, money paid out minus money collected, fiscal year ${fy}`], conv };
}

/** Words for an amount up the side of the chart of the gap: "$4T" in dollars and real terms, "20%" as a share of GDP, "$20K" per person. */
export function gapAxisWords(v, mode) {
  if (mode === 'share') return `${Number((v * 100).toPrecision(10))}%`;
  if (mode === 'per_person') return v === 0 ? '$0' : Math.abs(v) >= 1000 ? `$${Number((v / 1000).toPrecision(10))}K` : `$${Number(v.toPrecision(10))}`;
  return axisMoney(Number(v.toPrecision(10)));
}

// ---- The card of a year before 2015 ----------------------------------------------------------------------------

// What OMB prints in place of an amount, and what it means. Each is read as no amount, never as zero.
const PLACEHOLDER = { '..........': 'not applicable', '...........': 'not applicable', 'N/A': 'not available', '-*': 'under $0.5 million', '*': '0.05 percent or less' };
const byYear = (c) => /^\d{4}$/.test(String(c.column ?? ''));
const columnWords = (c) => (byYear(c) ? `column ${c.column}` : `column “${c.column}”`);
/** The name OMB publishes an amount under: its row in a table with a column for each year (3.1), its column in a table with a row for each year (2.1, 2.5). */
export const publishedName = (c) => (byYear(c) ? c.label : c.column);
/** That name as a bar shows it, without a column's closing “: Total”. */
const barName = (c) => publishedName(c).replace(/: Total$/, '');
/** The source line of an amount OMB publishes: exactly, as published, where it is in which table, the workbook and the saved rows. */
export function ombSrc(H, c) {
  return [`Exactly ${exact(c.value)} (published in ${c.unit}: ${c.text}) · OMB, Historical Tables, Budget for Fiscal Year ${H.edition.budget_year}, Table ${c.table}, row ${c.row}, ${columnWords(c)} · `, link(c.url, 'the published workbook ↗'), ' · ', saved(c.raw_path)];
}
/** One line of a source of several lines: what it is for, then its source. */
const line = (what, parts) => h('span', { class: 'line' }, `${what}: `, ...parts);

/** The pop-up of one amount OMB publishes for a year (a purpose, a source of receipts), with the way back to the year's card. */
export function cellSheet(H, fy, c, { what, color = C.blue, mode = 'dollars', P = null, back = null }) {
  const y = H.years.find((x) => x.fiscal_year === fy);
  return {
    label: `${barName(c)}, ${fy}`, color, value: c.value,
    desc: `${what} in fiscal year ${fy} (${y.period}), as OMB's Historical Tables count it: Table ${c.table}, published as “${publishedName(c)}”. ${restated(H)}`,
    src: ombSrc(H, c), conv: mode === 'dollars' ? null : convert(c.value, fy, mode, P), back,
  };
}

/**
 * The rows of one table under a card, as bars, largest first: every row with an amount, those below zero with no bar of
 * their own. The note counts what is below zero in dollars, says what the rows add up to against the total the card
 * gives (and the difference, in dollars, where they do not reach it), and names a row OMB gives no amount for.
 */
function partsOf(H, fy, cells, { title, when, total, totalWords, table, what, noun, P, mode, back }) {
  const all = Object.values(cells);
  const listed = all.filter((c) => c.value !== null).sort((a, b) => b.value - a.value);
  const max = Math.max(1, ...listed.map((c) => c.value));
  const items = listed.map((c) => ({ label: barName(c), value: c.value, text: money(c.value), width: Math.max(0, c.value) / max, sheet: cellSheet(H, fy, c, { what: what(c), P, mode, back }) }));
  const above = listed.filter((c) => c.value >= 0), below = listed.filter((c) => c.value < 0);
  const up = add(above.map((c) => c.value)), sum = add(listed.map((c) => c.value));
  const notes = [];
  if (below.length) {
    const one = below.length === 1;
    notes.push(`${below.map((c) => `${barName(c)}, ${money(c.value)},`).join(' and ')} ${one ? 'is' : 'are'} below zero, so ${one ? 'it has' : 'they have'} no bar. The ${above.length} ${noun} above zero add up to ${money(up)}; with ${one ? 'it' : 'them'}, ${pairing(sum, total)(sum)}.`);
  } else notes.push(`The ${listed.length} ${noun} add up to ${pairing(sum, total)(sum)}.`);
  const d = (cents(sum) - cents(total)) / 100;
  notes.push(d === 0 ? `That is the ${money(total)} OMB gives as ${totalWords}.` : `That is ${pairing(sum, total)(Math.abs(d))} ${d > 0 ? 'more' : 'less'} than the ${pairing(sum, total)(total)} OMB gives as ${totalWords}: OMB publishes each row in whole millions.`);
  for (const c of all.filter((x) => x.value === null)) notes.push(`Table ${c.table} gives no amount for ${barName(c)} (published as “${c.text}”${PLACEHOLDER[c.text] ? `: ${PLACEHOLDER[c.text]}` : ''}).`);
  return { title, when, head: money(total), table, items, note: notes.join(' ') };
}

/**
 * The card of a year before Treasury's statements begin: what was spent (the amount), what was collected, the gap and
 * total debt (chips, each with its own source line), the conversion the switch asks for, every purpose of Table 3.1 and
 * every source of receipts of Tables 2.1 and 2.5 as bars (a click on one opens its own pop-up, which leads back here),
 * and, for the years either side of it, the transition quarter. `debt` is debt.json, for total debt's published row.
 * Nothing opens below a purpose. Null for a year history.json has no OMB amounts for.
 */
export function yearCard(H, fy, { mode = 'dollars', P = null, debt = null } = {}) {
  const y = H?.years?.find((x) => x.fiscal_year === fy);
  if (!y?.omb || fy >= firstTreasury(H)) return null;
  const o = y.omb, gapWord = y.balance < 0 ? 'Gap' : 'Surplus';
  const card = { label: `Spent in fiscal year ${fy}`, color: C.blue, value: y.outlays };
  const back = { label: `← Fiscal year ${fy}`, sheet: () => card };
  const tq = H.transition_quarter, tqYear = tq ? Number(/(\d{4})$/.exec(tq.period)?.[1]) : null;
  const nearTq = tq && (fy === tqYear || fy === tqYear + 1);
  const d = debt?.find?.((x) => x.fiscal_year === fy && x.date === y.debt_total_date) ?? null;
  // The conversion of the amount; a share of GDP also quotes OMB's own percentage from Table 1.2, with OMB's GDP.
  let conv = mode === 'dollars' ? null : convert(y.outlays, fy, mode, P);
  const pct = o.pct_gdp?.outlays, gdp = o.pct_gdp?.gdp;
  // Its chip sits beside the chips in dollars, so it says what it converts, as they do.
  if (conv?.text) conv = { ...conv, text: `Spent ${conv.text}` };
  if (conv?.made && mode === 'share' && pct?.value !== null && pct?.value !== undefined && gdp?.value) {
    conv = { ...conv, made: [...conv.made, ` · OMB's own table gives ${pct.text}% (Table 1.2, row ${pct.row}), using its GDP of ${exact(gdp.value)} (published in billions: ${gdp.text}) · `, link(pct.url, 'Table 1.2 ↗')] };
  }
  Object.assign(card, {
    chips: [`Collected ${money(y.receipts)}`, `${gapWord} ${money(Math.abs(y.balance))}`, `Total debt ${money(y.debt_total)}`],
    desc: [`${y.period}. What the government spent in fiscal year ${fy}, as OMB's Historical Tables count it, with what it collected, the gap between the two, and total debt at the end of the year (Treasury's). ${restated(H)}`,
      nearTq ? ` ${tq.period} (the transition quarter) belongs to no fiscal year. OMB counts ${money(tq.receipts.value)} in and ${money(tq.outlays.value)} out for it.` : ''].join(''),
    groups: [
      partsOf(H, fy, o.functions, { title: 'Where it went', when: 'by purpose, Table 3.1', total: y.outlays, totalWords: 'total outlays (Table 1.1)', table: '3.1', noun: 'purposes', what: () => 'Spent', P, mode, back }),
      partsOf(H, fy, o.receipts_by_source, { title: 'Where it came from', when: 'by source, Tables 2.1 and 2.5', total: y.receipts, totalWords: 'total receipts (Table 1.1)', table: '2.1', noun: 'sources', what: () => 'Collected', P, mode, back }),
    ],
    src: [
      line('Spent', ombSrc(H, o.outlays)),
      line('Collected', ombSrc(H, o.receipts)),
      line(gapWord, [...ombSrc(H, o.balance), y.balance < 0 ? ' (a deficit, printed there as a negative number)' : '']),
      line('Total debt', [`Exactly ${exact(y.debt_total)} · U.S. Treasury, Historical Debt Outstanding, total debt outstanding on ${day(y.debt_total_date)}`, ...(d ? [' · ', link(d.verify_url, 'see the published row ↗'), ' · ', saved(d.raw_path)] : [])]),
      ...(nearTq ? [line(`${tq.period}, in`, ombSrc(H, tq.receipts)), line(`${tq.period}, out`, ombSrc(H, tq.outlays))] : []),
    ],
    conv,
  });
  return card;
}

/** Every pop-up a card opens: one for each bar, in the order drawn. */
export const cardSheets = (card) => (card?.groups ?? []).flatMap((g) => g.items.map((x) => x.sheet));

// ---- A chart of one amount a year since 1940 -------------------------------------------------------------------

/**
 * One amount a year, every year of history.json, as `mode` shows it: OMB's before Treasury's statements begin, Treasury's
 * after. `spec` says which: { id, title, label (what a point is), color, value(y), from(y), cell(y) (OMB's), figure (its id
 * in a year's own file), stock (a balance at the end of the year, converted in real terms with the price index of that
 * month), omb and treasury (where each compiler publishes it, in words), desc(fy, y) }.
 * Returns the points (null where a year cannot be converted), where the sources change, the year on show, the caption,
 * the tooltip of each year, and its pop-up: `sheet(i, file)`, where `file` is the year's own file for a year from
 * Treasury's statements (`needsYear(i)`).
 * With CBO's projections (`cbo`: { Pr, after, key }, `after` the newest finished year), in dollars and as a share of GDP
 * the chart goes on to CBO's last year, dashed on a band of its own (rows marked `projected`); in the other ways of
 * showing amounts the caption says why it does not.
 */
export function sinceModel(H, year, mode, P, spec, cbo = null) {
  if (!hasHistory(H)) return null;
  const rows = H.years.filter((y) => typeof spec.value(y) === 'number').map((y) => ({ fiscal_year: y.fiscal_year, value: spec.value(y), from: spec.from(y), y }));
  if (!rows.length) return null;
  const how = (r) => (spec.stock ? { stock: true, month: endMonth(r.fiscal_year) } : {});
  const conv = rows.map((r) => convert(r.value, r.fiscal_year, mode, P, how(r)));
  const points = conv.map((c) => (c.reason ? null : c.value));
  const drawn = rows.filter((r, i) => points[i] !== null);
  const name = (r) => (r.from === 'omb' ? `${ombName(H)}, ${spec.omb}` : `${treasuryName(r.y.treasury?.record_date ?? `${r.fiscal_year}-09-30`)}, ${spec.treasury}`);
  const first = firstTreasury(H), last = rows.at(-1).fiscal_year;
  const left = rows.filter((r, i) => conv[i].reason).map((r) => `${r.fiscal_year} is not drawn: ${lower(conv[rows.indexOf(r)].reason.replace(/ Shown in dollars\.$/, ''))}`);
  // CBO's projection, after the newest finished year (never before the last year drawn here).
  const tail = cbo?.Pr ? seriesTail(cbo.Pr, cbo.key, mode, Math.max(last, cbo.after ?? last), { label: spec.label, color: spec.color }) : null;
  const n = rows.length, has = Boolean(tail?.rows);
  const caption = [
    `Before ${first}, OMB's Historical Tables (Budget for Fiscal Year ${H.edition.budget_year}), ${spec.omb}; from ${first}, Treasury's September statements, ${spec.treasury}.`,
    mode === 'dollars' ? 'Amounts are in dollars of each year.' : howConverted(mode, drawn.map((r) => r.fiscal_year), P),
    ...left,
    has ? tail.caption : tail?.off ?? null,
  ].filter(Boolean).join(' ');
  const mark = year?.complete ? rows.findIndex((r) => r.fiscal_year === year.fiscal_year) : -1;
  const seams = seamsOf(rows, points.map((p) => p !== null), mode, P);
  const all = has ? [...rows, ...tail.rows] : rows;
  // In view with every note closed: what the line is (whose amounts), the projection's tag while it is drawn, and what is
  // not drawn: the years the way of showing amounts cannot convert, and the projection where it draws none.
  const notDrawn = rows.filter((r, i) => conv[i].reason).map((r) => r.fiscal_year);
  const legend = [{ label: [rows.some((r) => r.from === 'omb') ? 'OMB' : null, rows.some((r) => r.from === 'treasury') ? 'Treasury' : null].filter(Boolean).join(' / '), color: spec.color }];
  const tags = [notDrawn.length ? tagOf('absent', `${runsWords(notDrawn)} not drawn`, left.join(' ')) : null, tail?.off ? noProjectionTag(tail.off) : null].filter(Boolean);
  return {
    kind: 'since', id: spec.id, title: spec.title, when: `${rows[0].fiscal_year}–${all.at(-1).fiscal_year}`,
    mode, rows: all, points: has ? [...points, ...tail.points] : points, color: spec.color, mark: mark >= 0 ? mark : null, caption, legend, tags, legendTag: has ? projectionTag(tail.caption) : null,
    seams: has ? [...seams, { ...tail.seam, row: seams.length }] : seams,
    projected: (i) => i >= n, tail: has ? { from: tail.rows[0].fiscal_year, to: tail.to, label: tail.v.label } : null, rings: [],
    tip: (i) => { if (i >= n) return tail.tip(i - n); const r = rows[i], c = conv[i]; return [`${spec.label}, ${r.fiscal_year}`, c.reason ? money(r.value) : c.text, [c.reason ?? (mode === 'dollars' ? null : trendHint(mode, r.fiscal_year, P)), name(r)].filter(Boolean).join(' · ')]; },
    needsYear: (i) => i < n && rows[i].from !== 'omb',
    sheet: (i, file = null) => {
      if (i >= n) return tail.sheet(i - n);
      const r = rows[i], c = mode === 'dollars' ? null : conv[i];
      if (r.from === 'omb') return { label: `${spec.label}, ${r.fiscal_year}`, color: spec.color, value: r.value, desc: `${spec.desc(r.fiscal_year, r.y)} ${restated(H)}`, src: ombSrc(H, spec.cell(r.y)), conv: c };
      const f = file?.figures?.[spec.figure];
      if (f && cents(f.value) === cents(r.value)) return { label: `${spec.label}, ${r.fiscal_year}`, color: spec.color, value: f.value, desc: f.desc, src: sourceOf(file, f), conv: c };
      // Without the year's own file the pop-up still says where the amount is published.
      return { label: `${spec.label}, ${r.fiscal_year}`, color: spec.color, value: r.value, desc: spec.desc(r.fiscal_year, r.y), src: [`Exactly ${exact(r.value)} · U.S. Treasury, Monthly Treasury Statement, ${spec.treasury} · statement dated ${r.y.treasury?.record_date ?? ''}`], conv: c };
    },
  };
}

/** Years in runs: "1976", "1940–1947, 1976". */
const runsWords = (fys) => fys.reduce((out, fy) => { const last = out.at(-1); if (last && fy === last[1] + 1) last[1] = fy; else out.push([fy, fy]); return out; }, []).map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(', ');

/** Words for an amount on the side of a chart in the way `mode` shows it: "$30T", "100%", "$90,000". */
export function axisWords(v, mode) {
  if (mode === 'share') return `${Number((v * 100).toPrecision(10))}%`;
  if (mode === 'per_person') return v === 0 ? '$0' : `${v < 0 ? '−' : ''}$${Math.abs(Number(v.toPrecision(10))).toLocaleString('en-US')}`;
  return axisMoney(Number(v.toPrecision(10)));
}

/** The size of a chart since 1940 for a page `pageWidth` wide: as wide as a section's column, 240 high on a phone. `side` is the width of the widest amount up the side. */
export function sinceLayout(pageWidth, side = 30, seamRows = 0) {
  const page = Math.max(340, pageWidth);
  const gutter = Math.min(44, Math.max(16, page * 0.03));
  // The right margin holds half of the newest year's label, which is centred on the last point.
  return { width: Math.round(Math.min(1280, page) - 2 * gutter), height: page < 760 ? 240 : 300, margin: { l: Math.ceil(side) + 10, r: Math.ceil(textWidth('0000', SINCE_TEXT) / 2) + 6, t: 12 + SEAM_ROW * seamRows, b: 30 } };
}

export const SINCE_TEXT = 12; // the stylesheet's size for the words of these charts (.sincechart text)
/**
 * Where everything in a chart since 1940 goes: the line through every year (broken where a year is not drawn, dashed
 * over projected years and the step into them), the amounts up the side, the years under it that ticks() keeps, the
 * hairline and words of each change of source (over the plot, each on its own row), the band behind a projection, the
 * mark of the year on show, the rings of past projections, and `at(px)`, the year nearest a place across the chart.
 * The outlook's small charts are laid out the same way, `size` wide and high in place of a section's column.
 */
export function sinceChart(model, pageWidth, size = null) {
  const values = [...model.points, ...(model.rings ?? []).map((r) => r.value)].filter((v) => typeof v === 'number');
  const high = Math.max(0, ...values), low = Math.min(0, ...values), step = gridStep(high - low);
  const top = Math.max(step, Math.ceil(high / step) * step), bottom = Math.floor(low / step) * step;
  const ticksUp = Array.from({ length: Math.round((top - bottom) / step) + 1 }, (_, k) => bottom + k * step);
  const side = Math.max(...ticksUp.map((v) => textWidth(axisWords(v, model.mode), SINCE_TEXT)));
  const rows = model.seams.length ? Math.max(...model.seams.map((s) => s.row)) + 1 : 0;
  const laid = sinceLayout(pageWidth, side, rows);
  const { width, height, margin } = size ? { ...laid, width: Math.round(size.width), height: size.height ?? laid.height } : laid;
  const years = model.rows.map((r) => r.fiscal_year), span = years.at(-1) - years[0] || 1;
  // A change of source near the right end must leave room for at least its shorter words to the right of the hairline:
  // where they would not fit, the plot ends that much further left.
  for (const s of model.seams) {
    const w = s.short?.[1] ?? s.right;
    if (!w) continue;
    const share = ((s.at[0] + s.at[1]) / 2 - years[0]) / span;
    const room = (width - margin.l - 5 - textWidth(w, SINCE_TEXT)) / share; // the widest the plot can be
    if (margin.l + room < width - margin.r) margin.r = Math.ceil(width - margin.l - room);
  }
  const f = frame({ width, height, margin, x: [years[0], years.at(-1)], y: [bottom, top] });
  const projected = model.projected ?? (() => false);
  const points = model.rows.map((r, i) => ({ x: f.x(r.fiscal_year), y: model.points[i] === null ? null : f.y(model.points[i]), i, projected: projected(i) }));
  const grid = ticksUp.map((v) => ({ text: axisWords(v, model.mode), y: f.y(v), zero: v === 0 }));
  const labels = ticks(years, width).map((fy) => ({ text: String(fy), x: f.x(fy) }));
  const seams = seamPlaces(model.seams, f, width, SINCE_TEXT);
  const m = model.mark;
  // The band behind a projection: from halfway between the newest finished year and the first projected one, to the end of the plot.
  const first = model.rows.findIndex((r, i) => projected(i));
  const band = first > 0 ? { x: f.between(model.rows[first - 1].fiscal_year, model.rows[first].fiscal_year), right: f.right, top: f.top, bottom: f.bottom } : null;
  const rings = (model.rings ?? []).map((r, k) => ({ x: f.x(r.fiscal_year), y: f.y(r.value), k }));
  return { width, height, left: f.left, right: f.right, top: f.top, bottom: f.bottom, x: f.x, points, runs: segments(points, (p) => p.projected), grid, labels, seams, band, rings, mark: m === null ? null : { x: points[m].x, y: points[m].y }, at: (px) => nearest(f, years, px) };
}
