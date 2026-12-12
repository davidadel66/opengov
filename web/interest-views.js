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
import { C, colorOf, link, saved, sourceOf, of100 } from './views.js';
import { steps, frame, segments, ticks, nearest } from './chart-draw.js';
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

// ---- The lead: what interest cost, and the largest purpose it cost more than ---------------------------------

/** The net interest figure's pop-up, as the diagram's: with its "of every $100" beside it. */
function netSheet(year) {
  const F = year.figures, net = F[NET], out = F['outlays.total'];
  const share = out && out.value > 0 ? net.value / out.value : null;
  return figureSheet(year, net, { color: colorOf(NET), share, shareText: share === null ? null : of100(share) });
}

/**
 * The sentences at the top of the section: what interest on the debt cost, as dollars of every $100 of total spending
 * (both amounts open their pop-ups), and, only when there is one, the largest purpose whose amount is below it.
 * Null when the year has no figure for net interest or for total spending.
 */
export function interestLead(year) {
  const F = year.figures ?? {}, net = F[NET], out = F['outlays.total'];
  if (!net || !out) return null;
  const first = ['Interest on the debt cost ', say(netSheet(year)), ` ${during(year)}`];
  if (out.value > 0) first.push(`, ${of100(net.value / out.value)} of the `, say(figureSheet(year, out)), ' the government spent.');
  else first.push('.');
  // The purposes the diagram shows, other than interest itself; only those above zero are amounts "spent on".
  const below = (year.functions ?? []).filter((id) => id !== NET && F[id] && F[id].value > 0 && cents(F[id].value) < cents(net.value)).sort((a, b) => F[b].value - F[a].value);
  if (!below.length) return [first];
  const f = F[below[0]];
  // No brackets round the amount: on a phone a bracket can be left at the end of a line, away from its amount.
  return [first, ['That is more than the ', say(figureSheet(year, f, { color: colorOf(f.id) })), ` it spent on ${f.label}${year.complete ? '' : ' in the same months'}.`]];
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
  return { kind: 'bridge', id: 'interest', title: "From interest on Treasury securities to the budget's figure", when: year.period ?? `fiscal year ${year.fiscal_year}`, steps: rows, end, note, sentences: [] };
}

/** Why the steps are not shown, in a sentence, when interestBridge gives none; else null. */
export function bridgeGap(year) {
  const F = year.figures ?? {};
  const lack = [[GROSS, 'interest on Treasury securities'], [TRUST, "interest received by the government's own trust funds"], [NET, 'interest on the debt']].filter(([id]) => !F[id]).map(([, words]) => words);
  const why = lack.length ? `OpenGov has no figure for ${listed(lack)} in this year's statement`
    : new Set([GROSS, TRUST, NET].map((id) => F[id].date)).size > 1 ? `The three lines are from statements of different dates (${[GROSS, TRUST, NET].map((id) => F[id].date).join(', ')})` : null;
  return why ? `${why}, so the steps from interest on Treasury securities to the budget's figure are not shown.` : null;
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

/**
 * The chart of the average rate at the end of every month in interest-rates.json (all interest-bearing debt, and
 * Treasury bills as a thin line), the month it marks for the year on show (its September; in a year in progress the
 * newest month of the year), the sentence under it, and the exclusion Treasury notes. Null without the file.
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
  const caption = at
    ? ['The average rate on all interest-bearing debt was ', say(sheet(at), pct(at.text.total)), ` at the end of ${month(at.record_date)}.`]
    : [`The rates saved here run from ${month(first)} to ${month(last)} and do not include ${year.complete ? `September ${fy}` : `a month of fiscal year ${fy}`}.`];
  // The lowest rate at the end of a September, the month each fiscal year ends, over every September in the file.
  const septembers = months.filter((m) => m.record_date.slice(5, 7) === '09' && typeof m.rates?.total === 'number' && m.text?.total);
  if (septembers.length > 1) {
    const low = septembers.reduce((a, b) => (b.rates.total < a.rates.total ? b : a));
    const span = `from ${septembers[0].record_date.slice(0, 4)} to ${septembers.at(-1).record_date.slice(0, 4)}`;
    if (at && at.record_date.slice(5, 7) === '09' && at.rates.total <= low.rates.total) caption.push(` That is the lowest at the end of any September ${span}.`);
    else caption.push(` The lowest at the end of any September ${span} was `, say(sheet(low), pct(low.text.total)), `, in ${low.record_date.slice(0, 4)}.`);
  }
  const tip = (i) => { const m = months[i]; return [`End of ${month(m.record_date)}`, `${m.text?.total ? pct(m.text.total) : 'not published'} on all interest-bearing debt`, `${m.text?.bills ? `Treasury bills ${pct(m.text.bills)} · ` : ''}click for the source`]; };
  return { kind: 'rates', id: 'rates', title: 'Average interest rate on the debt', when: `end of each month, ${month(first)} to ${month(last)}`, months, lines, mark: at ? months.indexOf(at) : null, caption, note: EXCLUDED, sheet, tip };
}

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
  return { width, height, left: f.left, right: f.right, top: f.top, bottom: f.bottom, x: f.x, lines, labels, grid, mark, at: (px) => nearest(f, idx, px) };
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
    id: 'interest-since', title: 'Interest on the debt since 1940', label: 'Interest on the debt', color: colorOf(NET), stock: false,
    value: (y) => y.net_interest, from: (y) => (y.net_interest_src === 'omb_historical_tables' ? 'omb' : 'treasury'),
    cell: (y) => y.omb?.functions?.[NET], figure: NET,
    omb: 'Table 3.1, net interest', treasury: 'Table 9, net interest (the “Interest on the debt” of the diagram)',
    desc: (fy, y) => `Net interest in fiscal year ${fy} (${y.period}), as OMB's Historical Tables give it in Table 3.1, published as “Net interest”: interest on Treasury's debt securities, less what the government's own trust funds received on them, with other interest paid and received.`,
  }, cbo && { ...cbo, key: 'net_interest' });
}

// ---- The whole section ---------------------------------------------------------------------------------------

/** The section for one year, or null when it has neither net interest nor the rates. `rates` is interest-rates.json. */
export function interestView(year, rates = null) {
  const lead = interestLead(year), bridge = interestBridge(year), r = rateModel(rates, year);
  if (!lead && !r) return null;
  return { lead, bridge, missing: bridge ? null : bridgeGap(year), rates: r };
}

/** Every pop-up the section's buttons open, in the order the page draws them. (The chart opens the pop-up of the month pointed at.) */
export function sheetsIn(model) {
  const words = (parts) => (parts ?? []).filter((p) => typeof p !== 'string').map((p) => p.sheet);
  return [...(model.lead ?? []).flatMap(words), ...(model.bridge ? [...model.bridge.steps.map((s) => s.sheet), model.bridge.end.sheet] : []), ...(model.rates ? words(model.rates.caption) : [])];
}
