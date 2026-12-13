// What the interest section shows: what interest on the debt cost in the year and the largest purpose it cost more than,
// how Treasury's statement gets from interest on its securities to the budget's figure, and the average interest rate on
// the debt at the end of each month.
// Like web/debt-views.js, this builds what the page shows without drawing it, so test/site-interest.test.mjs can check it
// over every year. index.html draws it.
//
// Every amount the section prints opens a pop-up: `sheet` is what openSheet is handed. An amount in a sentence is
// { text, sheet }, and a sentence is a list of words and amounts. The steps are a block of kind 'bridge', drawn as the
// debt section draws Table 6's steps.

import { money, exact, versus, month } from './lib.js';
import { C, colorOf, link, saved, sourceOf, of100, tagOf } from './views.js';
import { steps, frame, segments, ticks, nearest, placeLabels, lines as linePlaces, textWidth } from './chart-draw.js';
import { sinceModel } from './history-views.js';

// The three lines of the statement the section is built from: interest on Treasury securities (Table 5, under the
// Department of the Treasury), the interest the government's own trust funds received (Table 5, a negative line under
// Undistributed Offsetting Receipts), and the budget's net interest (Table 9), the "Interest on the debt" of the diagram.
export const GROSS = 'agency.department_of_the_treasury.interest_on_the_public_debt';
export const TRUST = 'agency.undistributed_offsetting_receipts.interest_received_by_trust_funds';
export const NET = 'function.net_interest';

const cents = (v) => Math.round(v * 100);
const say = (sheet, text = money(sheet.value)) => ({ text, sheet });
const vsPeriod = (year) => (year.complete ? 'last year' : 'the same period last year');
/** A published Treasury figure's pop-up, compared with the year before, with its source line (and what a later statement says). */
const figureSheet = (year, f, { label = f.label, color = C.gray, ...more } = {}) => ({ label, color, value: f.value, ch: versus(f.value, f.prior, vsPeriod(year)), desc: f.desc, src: sourceOf(year, f), ...more });
const during = (year) => (year.complete ? `in fiscal year ${year.fiscal_year}` : `so far in fiscal year ${year.fiscal_year}, through ${month(year.record_date)}`);
/** The name a line is published under, without the statement's "Total--". */
const published = (f) => String(f.rows?.[0]?.[1] ?? f.label).replace(/^Total--/, '');
/** Where in the statement a figure is: "Table 9, line 31". */
const where = (f) => `${/^mts_table_/.test(f.src) ? `Table ${f.src.replace(/^mts_table_/, '')}` : f.src}, ${f.rows.length > 1 ? `lines ${f.rows.map((r) => r[0]).join(' + ')}` : `line ${f.rows[0]?.[0]}`}`;
const listed = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} or ${words.at(-1)}`);
/** What the steps of a year are for: "FY2026", or in a year in progress how far its statement runs. */
const fyWhen = (year) => (year.complete ? `FY${year.fiscal_year}` : `FY${year.fiscal_year} so far, through ${month(year.record_date, true)}`);

// ---- The lead: what interest cost, and the largest purpose it cost more than ---------------------------------

/** The net interest figure's pop-up, as the diagram's: with its "of every $100" beside it. */
function netSheet(year) {
  const F = year.figures, net = F[NET], out = F['outlays.total'];
  const share = out && out.value > 0 ? net.value / out.value : null;
  return figureSheet(year, net, { color: colorOf(NET), share, shareText: share === null ? null : of100(share) });
}

/**
 * The tiles at the top of the section: what interest on the debt cost; the same as dollars of every $100 of total
 * spending, with a bar filled to that share; and, only when there is one, the largest purpose whose amount is below it,
 * with a bar for each. Every amount is { text, sheet }; the share opens interest's pop-up, which gives it. A year in
 * progress says how far it runs. Null when the year has no figure for net interest or for total spending.
 */
export function interestTiles(year) {
  const F = year.figures ?? {}, net = F[NET], out = F['outlays.total'];
  if (!net || !out) return null;
  const own = netSheet(year), fy = year.fiscal_year;
  // In a year in progress every amount here is of the months so far, and each tile says so.
  const far = year.complete ? '' : ' so far';
  const tiles = [{ key: 'net', amount: say(own), words: `interest on the debt, FY${fy}${far}`, when: year.complete ? null : `through ${month(year.record_date, true)}` }];
  if (out.value > 0) tiles.push({ key: 'share', amount: say(own, of100(net.value / out.value)), words: ['of the ', say(figureSheet(year, out)), ` spent${far}`], share: Math.max(0, Math.min(1, net.value / out.value)) });
  // The purposes the diagram shows, other than interest itself; only those above zero are amounts "spent on".
  const below = (year.functions ?? []).filter((id) => id !== NET && F[id] && F[id].value > 0 && cents(F[id].value) < cents(net.value)).sort((a, b) => F[b].value - F[a].value);
  if (below.length) {
    const f = F[below[0]], sheet = figureSheet(year, f, { color: colorOf(f.id) }), top = Math.max(net.value, f.value);
    tiles.push({ key: 'more', words: [`More than ${f.label} (`, say(sheet), `)${far}`], bars: [{ label: 'Interest', value: net.value, text: money(net.value), color: colorOf(NET), width: net.value / top, sheet: own }, { label: f.label, value: f.value, text: money(f.value), color: colorOf(f.id), width: f.value / top, sheet }] });
  }
  return tiles;
}

// ---- The steps: from interest on Treasury securities to the budget's figure ----------------------------------

/**
 * Interest on Treasury securities, minus what the government's own trust funds received, minus other interest (net,
 * worked out here as what is left), equals the budget's net interest. Each step carries its published sign: the trust
 * funds' line is published below zero. Null when one of the three lines is missing or they are from different statements.
 */
export function interestBridge(year) {
  const F = year.figures ?? {}, g = F[GROSS], t = F[TRUST], n = F[NET];
  if (!g || !t || !n || g.date !== n.date || t.date !== n.date) return null;
  const other = (cents(n.value) - cents(g.value) - cents(t.value)) / 100;
  const run = steps([{ value: g.value }, { value: t.value }, { value: other }]);
  const lo = Math.min(0, run.low, n.value), hi = Math.max(0, run.high, n.value), span = hi - lo || 1;
  const place = (from, to) => ({ left: (Math.min(from, to) - lo) / span, width: Math.abs(to - from) / span });
  // The saved files the three lines are read from, each named by its table: Table 9, and Table 5 for the other two.
  const sources = [...new Map([n, g, t].map((f) => [f.raw_path, where(f).split(',')[0]])).entries()];
  const parts = [
    ['Interest on Treasury securities', C.amber, figureSheet(year, g, { label: 'Interest on Treasury securities', color: C.amber, desc: `Interest on every Treasury security, those held by lenders outside the government and those held by the government's own accounts, as Treasury's statement counts it. Published as “${published(g)}”.` })],
    ["Received by the government's own trust funds", C.teal, figureSheet(year, t, { label: "Interest received by the government's own trust funds", color: C.teal, desc: `Interest the government's own trust funds received on the Treasury securities they hold. It is part of the line above, and it moves from one government account to another, so the budget takes it away. Published as “${published(t)}”${t.value < 0 ? ', as an amount below zero' : ''}.` })],
    ['Other interest, net (calculated)', C.gray, {
      label: 'Other interest, net', color: C.gray, value: other,
      desc: `Everything else the budget counts in interest on the debt: other interest the government paid, less other interest it received. Treasury's statement does not give it as one line, so OpenGov works it out from the three lines it does give.${other < 0 ? ' It is below zero: the government received more of this interest than it paid, so it is taken away.' : ''}`,
      src: [`Exactly ${exact(other)} · calculated by OpenGov: “${published(n)}”, ${exact(n.value)} (${where(n)}), minus “${published(g)}”, ${exact(g.value)} (${where(g)}), minus “${published(t)}”, ${exact(t.value)} (${where(t)}) · U.S. Treasury, Monthly Treasury Statement, ${year.period ?? `fiscal year ${year.fiscal_year}`} · statement dated ${n.date} · `,
        link(n.verify_url, `see ${where(n)} ↗`), ' · ', link(g.verify_url, `see ${where(g)} ↗`), ' · ', link(t.verify_url, `see ${where(t)} ↗`), ...sources.flatMap(([p, table]) => [' · ', saved(p, `see the saved ${table} ↗`)])],
    }],
  ];
  const rows = run.steps.map((s, i) => {
    const [label, color, sheet] = parts[i];
    return { sign: i === 0 ? (s.value < 0 ? '−' : '') : s.value >= 0 ? '+' : '−', label, value: s.value, text: money(Math.abs(s.value)), color, ...place(s.from, s.to), sheet };
  });
  const end = { sign: '=', label: 'Interest on the debt, as in the diagram', value: n.value, text: money(n.value), color: colorOf(NET), ...place(0, n.value), sheet: netSheet(year) };
  const note = `Treasury's statement gives the first two lines (${where(g)}; ${where(t)}) and the last (${where(n)}). The third is what is left, worked out by OpenGov.`;
  return { kind: 'bridge', id: 'interest', title: 'Gross interest to net interest', when: fyWhen(year), steps: rows, end, background: note, tags: [], note, after: [] };
}

/** Why the steps are not shown, in a sentence, when interestBridge gives none; else null. */
export function bridgeGap(year) {
  const F = year.figures ?? {};
  const lack = [[GROSS, 'gross interest'], [TRUST, "the trust funds' interest"], [NET, 'net interest']].filter(([id]) => !F[id]).map(([, words]) => words);
  const why = lack.length ? `this year's statement has no figure for ${listed(lack)}`
    : new Set([GROSS, TRUST, NET].map((id) => F[id].date)).size > 1 ? `the three lines are from statements of different dates (${[GROSS, TRUST, NET].map((id) => F[id].date).join(', ')})` : null;
  return why ? `The steps from gross to net interest are not shown: ${why}.` : null;
}

// ---- The average interest rate on the debt, end of each month -----------------------------------------------

export const EXCLUDED = "Treasury's average for all interest-bearing debt leaves out Treasury Inflation-Protected Securities (TIPS) and Floating Rate Notes (FRN).";
const pct = (text) => `${text}%`;

/** The pop-up of one month's rates: the average on all interest-bearing debt as published, with Treasury bills beside it. */
export function rateSheet(R, m) {
  const total = m.text?.total, bills = m.text?.bills, at = month(m.record_date);
  const name = (key, fallback) => R.series?.find((s) => s.key === key)?.published_as ?? fallback;
  return {
    label: `Average interest rate, end of ${at}`, color: C.amber, value: m.rates.total, amountText: pct(total),
    chips: bills ? [`Treasury bills ${pct(bills)}`] : [],
    desc: `Treasury's average interest rate on all its interest-bearing debt at the end of ${at}, published as “${name('total', 'Total Interest-bearing Debt')}”. ${EXCLUDED}${bills ? ` Beside it is the average for Treasury bills alone, published as “${name('bills', 'Treasury Bills')}”.` : ''}`,
    src: [`Exactly ${pct(total)}${bills ? ` for all interest-bearing debt and ${pct(bills)} for Treasury bills` : ''}, as published · U.S. Treasury, ${R.title ?? 'Average Interest Rates on U.S. Treasury Securities'}, end of ${at} · `, link(m.verify_url, 'see the published rows ↗'), ' · ', saved(R.raw_path)],
  };
}

/** The tag on the line of all interest-bearing debt: what Treasury's average covers, with what it leaves out behind it. */
export const scopeTag = () => tagOf('scope', 'All interest-bearing debt (excl. TIPS and FRNs)', EXCLUDED, ['All interest-bearing debt', 'excl. TIPS and FRNs']);

/**
 * The chart of the average rate at the end of every month in interest-rates.json (all interest-bearing debt, and
 * Treasury bills as a thin line), the month it marks for the year on show (its September; in a year in progress the
 * newest month of the year), and two labels on the chart, each a button that opens its month's pop-up: the rate at the
 * mark ("3.531% Sep 2026"), and the lowest at the end of any September in the file ("lowest September: 1.605% (2021)"),
 * or, where the mark is that September, both in one label. Where the file does not reach the year, `missing` says so.
 * The line of all interest-bearing debt carries the tag of what Treasury's average leaves out. Null without the file.
 */
export function rateModel(R, year) {
  const months = [...(R?.months ?? [])].sort((a, b) => a.record_date.localeCompare(b.record_date));
  if (!months.length) return null;
  const fy = year.fiscal_year, first = months[0].record_date, last = months.at(-1).record_date;
  const inYear = months.filter((m) => m.record_date > `${fy - 1}-09-30` && m.record_date <= `${fy}-09-30` && m.text?.total);
  const at = (year.complete ? inYear.find((m) => m.record_date.slice(5, 7) === '09') : inYear.at(-1)) ?? null;
  const sheet = (m) => rateSheet(R, m);
  const label = (key, fallback) => R.series?.find((s) => s.key === key)?.label ?? fallback;
  const lines = [['total', C.amber, 2.5, 'All interest-bearing debt'], ['bills', 'var(--muted)', 1.25, 'Treasury bills']]
    .filter(([key]) => months.some((m) => typeof m.rates?.[key] === 'number')).map(([key, color, width, fallback]) => ({ key, color, width, label: label(key, fallback) }));
  const callouts = at ? [{ key: 'mark', i: months.indexOf(at), text: `${pct(at.text.total)} ${month(at.record_date, true)}`, sheet: sheet(at) }] : [];
  // The lowest rate at the end of a September, the month each fiscal year ends, over every September in the file.
  const septembers = months.filter((m) => m.record_date.slice(5, 7) === '09' && typeof m.rates?.total === 'number' && m.text?.total);
  if (septembers.length > 1) {
    const low = septembers.reduce((a, b) => (b.rates.total < a.rates.total ? b : a));
    if (at && at.record_date.slice(5, 7) === '09' && at.rates.total <= low.rates.total) callouts[0].text += ', the lowest September';
    else callouts.push({ key: 'low', i: months.indexOf(low), text: `lowest September: ${pct(low.text.total)} (${low.record_date.slice(0, 4)})`, sheet: sheet(low) });
  }
  const missing = at ? null : `The rates saved here run from ${month(first)} to ${month(last)} and do not include ${year.complete ? `September ${fy}` : `a month of fiscal year ${fy}`}.`;
  const tip = (i) => { const m = months[i]; return [`End of ${month(m.record_date)}`, `${m.text?.total ? pct(m.text.total) : 'not published'} on all interest-bearing debt`, `${m.text?.bills ? `Treasury bills ${pct(m.text.bills)} · ` : ''}click for the source`]; };
  return { kind: 'rates', id: 'rates', title: 'Average interest rate', when: `monthly, ${first.slice(0, 4)}–${last.slice(0, 4)}`, months, lines, mark: at ? months.indexOf(at) : null, callouts, missing, scope: scopeTag(), note: EXCLUDED, sheet, tip };
}

export const RATE_TEXT = 12; // the stylesheet's size for the words of the rate chart (.ratechart text)
/** The size of the rate chart for a page `pageWidth` wide: as wide as the section's column (at most 1280, less its side margins), 240 high on a phone. */
export function rateLayout(pageWidth) {
  const page = Math.max(340, pageWidth);
  const side = Math.min(44, Math.max(16, page * 0.03));
  return { width: Math.round(Math.min(1280, page) - 2 * side), height: page < 760 ? 240 : 300, margin: { l: 40, r: 22, t: 12, b: 30 } };
}

/**
 * Where everything in the rate chart goes: a line through every month (broken where a month has no value), the
 * percentages up the side, a year under each January that ticks() keeps, the mark of the month on show, and `at(px)`,
 * the month nearest a place across the chart.
 */
export function rateChart(model, pageWidth) {
  const { width, height, margin } = rateLayout(pageWidth);
  const months = model.months, n = months.length, idx = months.map((_, i) => i);
  const high = Math.max(1, ...months.flatMap((m) => model.lines.map((l) => m.rates?.[l.key])).filter((v) => typeof v === 'number'));
  const step = high > 4 ? 2 : 1, top = Math.ceil(high / step) * step;
  const f = frame({ width, height, margin, x: [0, Math.max(1, n - 1)], y: [0, top] });
  const point = (key) => months.map((m, i) => ({ x: f.x(i), y: typeof m.rates?.[key] === 'number' ? f.y(m.rates[key]) : null, i }));
  const lines = model.lines.map((l) => ({ ...l, points: point(l.key), runs: segments(point(l.key)) }));
  const january = new Map(months.map((m, i) => [m.record_date.slice(0, 7), i]).filter(([ym]) => ym.endsWith('-01')));
  const years = [...january.keys()].map((ym) => Number(ym.slice(0, 4)));
  const labels = ticks(years, width).map((y) => ({ text: String(y), x: f.x(january.get(`${y}-01`)) }));
  const grid = Array.from({ length: top / step + 1 }, (_, k) => ({ text: `${k * step}%`, y: f.y(k * step) }));
  const m = model.mark, total = lines.find((l) => l.key === 'total');
  const mark = m === null || m === undefined ? null : { x: f.x(m), y: total?.points[m].y ?? null };
  // The labels on the chart, each by its month's point on the line of all interest-bearing debt (a dot there), and
  // clear of the mark of the month on show and of the other label and its hairline. The places nearest the point come
  // first: a row over or under it, up to the edges of the plot, the label slid along the row 16 pixels at a time.
  const markBox = mark ? [{ left: mark.x - 3, right: mark.x + 3, top: f.top, bottom: f.bottom }] : [];
  const avoid = [...linePlaces(...lines.map((l) => l.points)), ...markBox];
  const spots = (p, w) => {
    const out = [], rows = [];
    for (let dy = -10; p.y + dy >= f.top + RATE_TEXT; dy -= 16) rows.push(dy);
    for (let dy = 22; p.y + dy <= f.bottom - 3; dy += 16) rows.push(dy);
    for (const dy of rows) for (let dx = -w / 2 - 8; dx <= w / 2 + 8; dx += 16) out.push({ x: p.x + dx, y: p.y + dy, anchor: 'middle', far: Math.hypot(Math.max(0, Math.abs(dx) - w / 2), Math.abs(dy) - 10) + Math.abs(dx) / 1000 });
    return out.sort((a, b) => a.far - b.far);
  };
  // On a wide chart, the nearest place clear of both lines, with a hairline to the point when it is away from it. On a
  // phone, or where no place is clear of the lines, the nearest place, over the lines (the words have a band of the
  // background round them); where the label is wider than the plot either side of the mark, the nearest clear of the other label.
  const bounds = { left: f.left, right: f.right, top: f.top, bottom: f.bottom }, narrow = f.right - f.left < 600, placed = [];
  const meets = (b, others) => others.some((o) => o.left < b.right && b.left < o.right && o.top < b.bottom && b.top < o.bottom);
  const reach = (p, b) => ({ x: Math.max(b.left, Math.min(p.x, b.right)), y: p.y < b.top ? b.top : p.y > b.bottom ? b.bottom : p.y });
  const away = (p, b) => { const q = reach(p, b); return Math.hypot(q.x - p.x, q.y - p.y); };
  // The longer label is placed first: it has fewer places to go.
  const asked = (model.callouts ?? []).filter((k) => total?.points[k.i] && total.points[k.i].y !== null);
  // Every label keeps clear of the dots of the others too, so a hairline never starts under a label.
  const dots = asked.map((k) => ({ k, box: { left: total.points[k.i].x - 5, right: total.points[k.i].x + 5, top: total.points[k.i].y - 5, bottom: total.points[k.i].y + 5 } }));
  const done = new Map([...asked].sort((a, b) => b.text.length - a.text.length).map((k) => {
    const others = dots.filter((d) => d.k !== k).map((d) => d.box);
    const width = textWidth(k.text, RATE_TEXT), p = total.points[k.i];
    const label = { ...k, width, height: RATE_TEXT, point: p, spots: spots(p, width) };
    let [at] = placeLabels([label], bounds, [...avoid, ...placed, ...others]);
    const [near] = placeLabels([label], bounds, [...markBox, ...placed, ...others]);
    if (meets(at.box, [...avoid, ...placed, ...others]) || (narrow && away(p, near.box) < away(p, at.box))) at = near;
    if (meets(at.box, [...markBox, ...placed, ...others])) [at] = placeLabels([label], bounds, [...placed, ...others]);
    const q = reach(p, at.box), leader = Math.hypot(q.x - p.x, q.y - p.y) > 8 ? { x1: p.x, y1: p.y, x2: q.x, y2: q.y } : null;
    placed.push(at.box, ...(leader ? linePlaces([{ x: leader.x1, y: leader.y1 }, { x: leader.x2, y: leader.y2 }]) : []));
    // The words are set from the side of the box nearest the point (the box allows for the widest letters), so the
    // hairline meets them.
    const side = p.x >= (at.box.left + at.box.right) / 2 ? 'end' : 'start';
    return [k, { ...at, x: side === 'end' ? at.box.right : at.box.left, anchor: side, leader }];
  }));
  const callouts = asked.map((k) => done.get(k));
  return { width, height, left: f.left, right: f.right, top: f.top, bottom: f.bottom, x: f.x, lines, labels, grid, mark, callouts, at: (px) => nearest(f, idx, px) };
}

// ---- Interest on the debt since 1940 ---------------------------------------------------------------------------

/**
 * The chart at the end of the section: net interest in every fiscal year of history.json (`H`), in the way "Show amounts
 * as" shows amounts. Before Treasury's statements it is OMB's Table 3.1, “Net interest”; after it, Table 9 of the
 * September statement (function.net_interest, the "Interest on the debt" of the diagram). With CBO's projections (`cbo`:
 * { Pr, after }), it goes on after the newest finished year with CBO's projection of net interest, dashed. Null without history.json.
 */
export function interestChartModel(H, year, mode, P, cbo = null) {
  return sinceModel(H, year, mode, P, {
    id: 'interest-since', title: 'Interest on the debt', label: 'Interest on the debt', color: colorOf(NET), stock: false,
    value: (y) => y.net_interest, from: (y) => (y.net_interest_src === 'omb_historical_tables' ? 'omb' : 'treasury'),
    cell: (y) => y.omb?.functions?.[NET], figure: NET,
    omb: 'Table 3.1, net interest', treasury: 'Table 9, net interest (the “Interest on the debt” of the diagram)',
    desc: (fy, y) => `Net interest in fiscal year ${fy} (${y.period}), as OMB's Historical Tables give it in Table 3.1, published as “Net interest”: interest on Treasury's debt securities, less what the government's own trust funds received on them, with other interest paid and received.`,
  }, cbo && { ...cbo, key: 'net_interest' });
}

// ---- The whole section ---------------------------------------------------------------------------------------

/** The section for one year, or null when it has neither net interest nor the rates. `rates` is interest-rates.json. */
export function interestView(year, rates = null) {
  const tiles = interestTiles(year), bridge = interestBridge(year), r = rateModel(rates, year);
  if (!tiles && !r) return null;
  return { tiles, bridge, missing: bridge ? null : bridgeGap(year), rates: r };
}

/** Every pop-up the section's buttons open, in the order the page draws them. (The chart opens the pop-up of the month pointed at.) */
export function sheetsIn(model) {
  const words = (parts) => [parts ?? []].flat().filter((p) => typeof p !== 'string').map((p) => p.sheet);
  const tile = (t) => [t.amount?.sheet, ...words(t.words), ...(t.bars ?? []).map((b) => b.sheet)].filter(Boolean);
  return [...(model.tiles ?? []).flatMap(tile), ...(model.bridge ? [...model.bridge.steps.map((s) => s.sheet), model.bridge.end.sheet] : []), ...(model.rates ? model.rates.callouts.map((k) => k.sheet) : [])];
}
