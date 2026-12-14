// What the About tab says: how to read the page, how amounts are shown, every source by its role, what the site's
// measures mean, the checks and their counts, and when the data last changed. The only tab of prose.
// Pure, like web/views.js: index.html draws it, and test/site-about.test.mjs checks it against index.json.

import { day } from './lib.js';
import { methodWords, cpiSource } from './perspective.js';

export const REPO = 'https://github.com/davidadel66/opengov';

/** The roles of index.json's sources, in the order About lists them, each with what it means. */
export const ROLES = [
  ['primary', 'Primary', 'figures are built from it'],
  ['supplementary', 'Supplementary', 'shown beside the figures, measured differently, and labelled so'],
  ['context', 'Context', 'what an amount is divided or converted by on request; never added to a total'],
  ['projection', 'Projection', 'a forecast, shown apart from every published amount'],
  ['series', 'Series', 'shown as its own line on the Charts tab, as published'],
  ['reference', 'Reference', 'who held office and when, drawn beside a chart; never added, converted or checked against a figure'],
  ['validation', 'Validation', 'used only to cross-check'],
];

/** The statuses of the checks, in the order of the bar, each with what it means. */
export const STATUSES = [
  ['pass', 'the two numbers agree within the stated tolerance'],
  ['known', 'a mismatch someone has explained; it stays visible, and fails again if either amount changes'],
  ['revised', 'a publisher has since changed a finished year, as publishers do'],
  ['skipped', 'the check could not be run, and the reason is recorded'],
  ['fail', 'the two numbers do not agree'],
];

/** Words that name the Charts tab, which the site does not offer while index.json names no catalog of it. */
const CHARTS_TAB = /\bCharts tab\b/;
/**
 * What a source is used for, without what it does on the Charts tab while that tab is not offered: a sentence about the
 * Charts tab is left out, and a last clause about it ("; and the CPI-U line on the Charts tab") is cut from its sentence.
 * A sentence left first that began "Also" no longer follows anything, so it loses the word. Null when nothing is left.
 */
export function usedWithoutCharts(words) {
  if (!words || !CHARTS_TAB.test(words)) return words ?? null;
  const kept = words.split(/(?<=\.)\s+/).map((s) => {
    if (!CHARTS_TAB.test(s)) return s;
    const cut = /^(.*?);\s+and\s+[^;]*$/.exec(s);
    return cut && !CHARTS_TAB.test(cut[1]) ? `${cut[1]}.` : null;
  }).filter(Boolean);
  if (kept[0]?.startsWith('Also ')) kept[0] = `${kept[0].charAt(5).toUpperCase()}${kept[0].slice(6)}`;
  return kept.join(' ') || null;
}

/**
 * The sources of index.json grouped by role, in ROLES order; a role not in ROLES comes last under its own name, so every
 * source the site uses is listed. While the Charts tab is not offered (`charts` false), no source's use names the tab, and
 * a source only that tab would show (role `series`) is left out, unless what is left of its use is a cross-check: it is
 * then listed under Validation, the role of what is left (the Federal Reserve Board's releases cross-check Treasury's
 * yields, and those checks are counted in the checks bar).
 */
export function sourceGroups(index, { charts = false } = {}) {
  const checks = (s) => /cross-check/i.test(s.used_for ?? '');
  // A title's last clause about the tab ("…, series for the Charts tab") goes too.
  const title = (t) => (charts || !CHARTS_TAB.test(t ?? '') ? t : String(t).replace(/,[^,]*\bCharts tab\b[^,]*$/, ''));
  const all = Object.entries(index?.sources ?? {}).map(([key, s]) => ({ key, role: s.role, publisher: s.publisher, title: title(s.title), url: s.dataset_page ?? s.url ?? null, cadence: s.cadence ?? null, used_for: charts ? s.used_for ?? null : usedWithoutCharts(s.used_for) }))
    .filter((s) => charts || s.role !== 'series' || checks(s)).map((s) => (!charts && s.role === 'series' ? { ...s, role: 'validation' } : s));
  const known = ROLES.map(([role, label, means]) => ({ role, label, means, sources: all.filter((s) => s.role === role) }));
  const other = [...new Set(all.map((s) => s.role).filter((r) => !ROLES.some(([k]) => k === r)))].map((role) => ({ role, label: String(role), means: null, sources: all.filter((s) => s.role === role) }));
  return [...known, ...other].filter((g) => g.sources.length);
}

/** The checks bar: each status with its count and its share of all checks, in STATUSES order, then any other status. */
export function checksBar(summary) {
  const entries = Object.entries(summary ?? {}).filter(([, n]) => typeof n === 'number' && n >= 0);
  const order = [...STATUSES.map(([k]) => k), ...entries.map(([k]) => k).filter((k) => !STATUSES.some(([s]) => s === k))];
  const total = entries.reduce((t, [, n]) => t + n, 0);
  const parts = order.filter((k) => entries.some(([s]) => s === k)).map((status) => { const count = summary[status]; return { status, count, share: total ? count / total : 0, means: STATUSES.find(([s]) => s === status)?.[1] ?? null }; });
  return { total, parts };
}

/**
 * The FRED section's words: what of the site comes from FRED today, built from the data so it is never untrue. The price
 * index when perspective.json says FRED republishes the copy read; the cross-checks when index.json lists FRED series;
 * the Charts tab's links when it is shown (`charts`).
 */
export function fredWords(index, P, { charts = false } = {}) {
  const cpi = cpiSource(P), fred = Object.entries(index?.sources ?? {}).filter(([key, s]) => /^fred_/.test(key) || /\bFRED\b/.test(s.publisher ?? ''));
  const checks = fred.filter(([, s]) => s.role === 'validation').map(([key, s]) => s.series ?? key.replace(/^fred_/, ''));
  const out = [];
  const owner = `${/^U\.S\. /.test(cpi.publisher) ? 'the ' : ''}${cpi.publisher}'${/s$/.test(cpi.publisher) ? '' : 's'}`;
  if (cpi.republished?.name === 'FRED') out.push(`The price index used for amounts in the dollars of one year is ${owner} series ${cpi.series}, read from FRED's copy of it (series ${cpi.republished.series}).`);
  if (checks.length) out.push(`FRED's series ${checks.join(', ')} are used only to cross-check Treasury's figures, never shown.`);
  if (charts) out.push("Charts take each series from the agency that publishes it; each links FRED's copy for reference.");
  if (!out.length) out.push('OpenGov reads no data from FRED.');
  return out;
}

/** The sections behind a disclosure: what the site's measures mean. Words only: no figure that a refresh can change. */
export function aboutDetails(index, P, opts = {}) {
  return [
    { id: 'debt-measures', title: 'Three measures of the debt', paras: [
      'Total debt is total public debt outstanding: Historical Debt Outstanding at each fiscal year-end, and Debt to the Penny for the newest day. It includes what the government owes its own trust funds and other accounts.',
      "Owed outside the government and owed to the government's own accounts are Debt to the Penny's two parts on the same day, at face value. Together they make Debt to the Penny's total for that day.",
      "Debt held by the public as the budget measures it is line 16 of Table 6 of the Monthly Treasury Statement, the measure CBO and OMB use. It counts securities net of unamortized premium and discount, and adds agency securities, so it is close to the face value but not the same. Before 2015 the charts draw OMB's Table 7.1 for it, and after the newest finished year CBO's projection.",
    ] },
    { id: 'spending-measures', title: 'Two measures of spending', paras: [
      "The headline numbers and everything by agency are Treasury's net outlays: money paid out, minus certain collections. They add up exactly, and each level is checked against the one above it.",
      "Inside a purpose, Paid out is OMB's accounts: net outlays too, from OMB's Public Budget Database, headed by OMB's own total for the purpose, with Treasury's amount and the difference beside it. OMB publishes a year's accounts with the next President's budget.",
      "Committed is USAspending.gov's programs, what they buy and who received them: obligations, money committed during the year, counted gross. It is larger, sometimes much larger, because money moved between government accounts is counted and collections are not subtracted. The two measures are never drawn in one diagram.",
    ] },
    { id: 'fiscal-years', title: 'Fiscal years and the transition quarter', paras: [
      'Fiscal years run from October to September since 1977. They were calendar years through 1842, January to June in 1843, and July to June from 1844 to 1976.',
      'July to September 1976, the transition quarter, belongs to no fiscal year. Treasury dates the early year-end debt on the first day of the next year.',
      'In the year in progress, money in and money out run through the newest monthly statement, and total debt is the newest daily figure, a later day. Each number names its own date.',
    ] },
    { id: 'revisions', title: 'Revisions', paras: [
      "Treasury keeps adjusting a fiscal year after it ends. Only the September statement has the full breakdown by purpose and agency, so the diagram keeps September's figures, which add up. Where a later statement gives a different amount, the pop-up gives both, with the later statement's month and its rows.",
      "BEA revises GDP and the Census Bureau its population estimates. A converted amount's pop-up names the release it used, and the earlier amount where BEA has revised the year.",
      'Award data for a year keeps arriving after the year ends. Until a year is settled the States tab says its figures are not final.',
    ] },
    { id: 'projections', title: 'Projections and requests', paras: [
      "CBO's projections assume the laws in place when each was made do not change. They are drawn dashed, on a band of their own, after the newest finished year, in dollars and as CBO's own shares of GDP only, and never in the diagram, the headline numbers or any total.",
      "The President's request is a proposal to Congress: not law and not money spent. It is shown beside OMB's estimate for the year in progress when the Budget was released and, once that year is over, Treasury's figures for it.",
    ] },
    { id: 'checks', title: 'What the checks prove', paras: [
      "Every build checks the figures against Treasury's own totals, against other tables and datasets of Treasury's, against OMB's Historical Tables and against the validation sources listed above, and keeps every result.",
      "OMB's tables are a second compilation of the same agency reports, so agreement shows the two compilers read the books alike, not that the books are right; where they differ, both amounts are recorded. BEA, BLS and the Census Bureau are independent of Treasury, but supply what amounts are divided by, not budget numbers. No source independent of Treasury's books checks a budget amount yet.",
    ] },
    { id: 'fred', title: 'FRED', paras: fredWords(index, P, opts) },
  ];
}

/**
 * Everything the About tab shows, in order: the intro line, how to read the page, how amounts are shown (the method of
 * each way, from web/perspective.js), the sources by role, the sections behind a disclosure, the checks bar, when the
 * data last changed, and the independence line with the link to the code.
 */
export function aboutView(index, P, opts = {}) {
  return {
    intro: "Where U.S. federal money comes from and where it goes, from the government's own published figures.",
    read: [
      'An underlined amount opens where it comes from: the publisher, the published rows and the request that returns them.',
      'A branch marked › opens the level inside it.',
      'An ⓘ opens a note on what it sits beside; several can be open at once.',
      'A pill is a tag: words that change what a number means, kept in view, with the note behind them a press away.',
      'A number OpenGov works out itself says it is calculated, and from what.',
    ],
    modes: methodWords(P),
    modesNote: 'Each converted amount is calculated by OpenGov, and its pop-up shows how. The diagram, the debt and interest lists and steps, the trust funds and the President\'s request stay in dollars.',
    groups: sourceGroups(index, opts),
    details: aboutDetails(index, P, opts),
    checks: checksBar(index?.validation_summary),
    changed: index?.data_changed_at ? day(index.data_changed_at.slice(0, 10)) : null,
    repo: REPO,
    independent: 'OpenGov is independent and not affiliated with the U.S. government.',
  };
}
