// Where the budget is heading: the Congressional Budget Office's projections (projections.json), how its past projections
// compared with what Treasury later reported, and the President's request (request.json).
// A projection or a request is never shown where it could be taken for money spent: every tooltip and pop-up of one
// begins by saying what it is, its marks are dashed on a band of their own, after the newest finished year, and none of
// it enters the diagram, the headline numbers or any total. CBO publishes no projected price index or population, so its
// projections are shown in dollars and as a share of GDP (CBO's own shares, of its own projection of GDP) only.
// The tails on the charts of the gap, the debt and interest (web/history-views.js) are built here too.
// Pure, like web/views.js: test/site-outlook.test.mjs runs it over the saved files and made-up ones. index.html draws it.

import { h, money, exact, gdpShare, gdpShareExact, day, month } from './lib.js';
import { C, colorOf, link, saved, sourceOf, gapSheet } from './views.js';
import { convert, trendHint, howConverted, lower } from './perspective.js';

const cents = (v) => Math.round(v * 100);
/** How to print two amounts set side by side: short, unless both round to the same short figure while they differ, when both are given in full. */
const pairing = (a, b) => (money(a) === money(b) && cents(a) !== cents(b) ? exact : money);
/** One line of a source of several lines: what it is for, then its source. */
const line = (what, parts) => h('span', { class: 'line' }, `${what}: `, ...parts);
/** Runs of neighbouring years in words: "2027", "2027 to 2036", "2027 and 2030 to 2036". */
const yearsWords = (fys) => {
  const runs = fys.reduce((out, fy) => { const last = out.at(-1); if (last && fy === last[1] + 1) last[1] = fy; else out.push([fy, fy]); return out; }, []);
  const words = runs.map(([a, b]) => (a === b ? `${a}` : `${a} to ${b}`));
  return words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0] ?? '';
};

/** The ways of showing amounts a projection can be shown in. CBO publishes no projected price index or population. */
export const PROJECTED_MODES = ['dollars', 'share'];
/** What the page says where a way of showing amounts hides the projections. */
export const NOT_CONVERTED = "CBO's projections are shown in dollars and as a share of GDP only.";
/** The newest finished fiscal year: the last whole year of Treasury's statements in the index. Projections are drawn only after it. */
export const lastFinished = (index) => index?.fiscal_years?.filter((y) => y.complete).at(-1)?.fiscal_year ?? null;
/** The vintage drawn: projections.json's `newest`, else its first (newest) vintage, or null. */
export function vintageOf(Pr) {
  const vs = Pr?.vintages ?? [];
  return vs.find((v) => v.vintage === Pr.newest) ?? vs[0] ?? null;
}
/** The words every projected tooltip and pop-up begins with. */
export const projectedWords = (v) => `CBO projection (${v.label}), assuming today's laws do not change: not money spent.`;
/** The words every pop-up of the President's request begins with. */
export const requestWords = (R) => `The President's request for ${R.request_year} (Budget released ${month(R.released)}): a proposal to Congress, not law and not money spent.`;
/** CBO's dataset and vintage, as a tooltip names them. */
export const cboName = (Pr, v) => `CBO, ${Pr?.dataset ?? '10-Year Budget Projections'} (${v.label})`;

/** What each of CBO's series is, in the page's words. */
const WHAT = { receipts: 'money in', outlays: 'money out', balance: 'the deficit', net_interest: 'interest on the debt', debt_public: 'debt owed outside the government' };

/**
 * One series of a vintage, by fiscal year: in dollars (`dollars`), or as a share of GDP (`share`, a fraction: CBO publishes
 * a percentage). Each value is { key, fiscal_year, value, text (as published), variable, share }.
 */
function valuesOf(v, key, mode) {
  const s = v?.series?.[mode === 'share' ? `${key}_share` : key];
  return new Map((s?.values ?? []).filter((x) => typeof x.value === 'number').map((x) => [x.fiscal_year, { key, fiscal_year: x.fiscal_year, value: mode === 'share' ? x.value / 100 : x.value, text: x.text, variable: s.variable, share: mode === 'share' }]));
}

/**
 * The source line of one amount CBO publishes: exactly, as published (billions of dollars, or a percentage of GDP), the
 * variable and year, the file at the commit OpenGov has pinned, and the saved rows. A deficit is shown above zero, so
 * `flip` says it is printed there as a negative number.
 */
export function cboSrc(Pr, v, c, { flip = false } = {}) {
  const head = c.share
    ? `${gdpShareExact(flip ? -c.value : c.value)} of GDP, as CBO publishes it: a share of its own projection of GDP (published in percent: ${c.text}${flip ? '; a deficit, printed there as a negative number' : ''})`
    : `Exactly ${exact(flip ? -c.value : c.value)} (published in billions of dollars: ${c.text}${flip ? '; a deficit, printed there as a negative number' : ''})`;
  return [`${head} · Congressional Budget Office, ${Pr.dataset ?? '10-Year Budget Projections'}, ${v.label}, variable ${c.variable}, fiscal year ${c.fiscal_year} · `, link(v.url, `the published file, at commit ${String(Pr.commit ?? '').slice(0, 7)} ↗`), ' · ', saved(v.raw_path)];
}

/** The conversion line of a pop-up in a share of GDP: CBO's own share, or why there is none. */
function shareConv(Pr, v, c, { flip = false, what, fy, prefix = '' } = {}) {
  if (!c) return { reason: `CBO's projections of ${v.label} give no share of GDP for ${what} in ${fy}. Shown in dollars.` };
  const value = flip ? -c.value : c.value;
  return { value, text: `${prefix}${gdpShare(value)} of GDP`, made: ['As a share of GDP: ', ...cboSrc(Pr, v, c, { flip })] };
}

/** The mark where a projection begins on a chart: a hairline after the newest finished year, and the band's words on its right. */
const seamOf = (v, after, first) => ({ at: [after, first], left: null, right: `CBO projection, ${v.label}`, short: [null, 'CBO'], band: true });

/**
 * Which years of `fys` a share of GDP is missing for, in a sentence for a caption: CBO's files give some shares for a
 * year or two only. `maps` are [words, Map of the shares] for each line drawn.
 */
function missingShares(v, fys, maps) {
  const said = maps.map(([words, m]) => {
    const got = fys.filter((fy) => m.has(fy));
    if (got.length === fys.length) return null;
    return got.length ? `${words} as a share of GDP only for ${yearsWords(got)}` : `no share of GDP for ${words}`;
  }).filter(Boolean);
  return said.length ? `CBO's projections of ${v.label} give ${said.join(', and ')}, so the line${said.length > 1 ? 's stop' : ' stops'} where they do.` : null;
}

// ---- The tail of the chart of the gap ----------------------------------------------------------------------------

const GAP = ['receipts', 'outlays', 'balance'];

/**
 * CBO's projection after the newest finished year, for the chart of the gap, as `mode` shows amounts: { v, rows (in
 * dollars, as the chart's rows are: fiscal_year, receipts, outlays, balance, projected), points (as drawn: dollars, or
 * CBO's shares of GDP, null where CBO gives none), seam, caption, tip(k), sheet(k) }. In a way of showing amounts CBO
 * publishes nothing for it is { off: the sentence that says so }. Null without projections, or with no year after the
 * newest finished one.
 */
export function gapTail(index, Pr, mode) {
  const v = vintageOf(Pr), after = lastFinished(index);
  if (!v || after === null) return null;
  if (!PROJECTED_MODES.includes(mode)) return { off: NOT_CONVERTED };
  const d = Object.fromEntries(GAP.map((k) => [k, valuesOf(v, k, 'dollars')]));
  const s = mode === 'share' ? Object.fromEntries(GAP.map((k) => [k, valuesOf(v, k, 'share')])) : d;
  const fys = [...d.outlays.keys()].filter((fy) => fy > after && d.receipts.has(fy) && d.balance.has(fy)).sort((a, b) => a - b);
  if (!fys.length) return null;
  const rows = fys.map((fy) => ({ fiscal_year: fy, receipts: d.receipts.get(fy).value, outlays: d.outlays.get(fy).value, balance: d.balance.get(fy).value, from: 'cbo', projected: true, source: cboName(Pr, v) }));
  const points = fys.map((fy) => ({ fiscal_year: fy, receipts: s.receipts.get(fy)?.value ?? null, outlays: s.outlays.get(fy)?.value ?? null, balance: s.balance.get(fy)?.value ?? null }));
  if (mode === 'share' && points.every((p) => p.receipts === null && p.outlays === null)) return { off: `CBO's projections of ${v.label} give no share of GDP for money in or money out after ${after}.` };
  const name = cboName(Pr, v);
  const caption = [
    `After ${after}, the dashed lines on the shaded band are CBO's projection of ${v.label}, to ${fys.at(-1)}: what the government would collect and spend if the laws in place then did not change. A projection, not money spent.`,
    mode === 'share' ? `As a share of GDP they are CBO's own figures, shares of its own projection of GDP.` : null,
    mode === 'share' ? missingShares(v, fys, [['money in', s.receipts], ['money out', s.outlays]]) : null,
  ].filter(Boolean).join(' ');
  const gapWord = (b) => (b < 0 ? 'gap' : 'surplus');
  const tip = (k) => {
    const r = rows[k], p = points[k], fy = r.fiscal_year;
    if (mode === 'dollars') return [projectedWords(v), `${fy}: ${gapWord(r.balance)} ${money(Math.abs(r.balance))}`, `In ${money(r.receipts)}, out ${money(r.outlays)} · ${name}`];
    const parts = [p.receipts !== null ? `in ${gdpShare(p.receipts)}` : null, p.outlays !== null ? `out ${gdpShare(p.outlays)}` : null].filter(Boolean);
    return [projectedWords(v), `${fy}: ${p.balance !== null ? `${gapWord(p.balance)} ${gdpShare(Math.abs(p.balance))} of GDP` : 'no share of GDP for the gap'}`, `${parts.length ? `${parts.join(', ')} of GDP, ` : ''}CBO's own shares of its projected GDP${parts.length < 2 ? ` (none published for ${p.receipts === null ? 'money in' : 'money out'}${parts.length ? '' : ' or money out'})` : ''} · ${name}`];
  };
  const sheet = (k) => {
    const r = rows[k], fy = r.fiscal_year, deficit = r.balance < 0;
    const c = { receipts: d.receipts.get(fy), outlays: d.outlays.get(fy), balance: d.balance.get(fy) };
    return {
      banner: projectedWords(v), label: `${deficit ? 'The gap' : 'The surplus'} in ${fy}, as CBO projects it`, color: colorOf('flow.deficit'), value: Math.abs(r.balance),
      chips: [`In ${money(r.receipts)}`, `Out ${money(r.outlays)}`],
      desc: `What CBO, in its projections of ${v.label}, expects the government to ${deficit ? 'spend in fiscal year ' + fy + ' beyond what it collects' : 'collect in fiscal year ' + fy + ' beyond what it spends'}, if the laws in place then do not change. A projection, not money spent: Treasury's statements give what is spent once a year is over.`,
      src: [line(deficit ? 'Gap' : 'Surplus', cboSrc(Pr, v, c.balance, { flip: deficit })), line('In', cboSrc(Pr, v, c.receipts)), line('Out', cboSrc(Pr, v, c.outlays))],
      conv: mode === 'share' ? shareConv(Pr, v, s.balance.get(fy), { flip: deficit, what: 'the gap', fy, prefix: deficit ? 'Gap ' : 'Surplus ' }) : null,
    };
  };
  return { v, after, rows, points, seam: seamOf(v, after, fys[0]), caption, tip, sheet };
}

// ---- The tail of a chart of one amount a year (the debt, interest, the deficit) -------------------------------------

/**
 * CBO's projection of one series (`key`: debt_public, net_interest or balance) after the year `after`, for a chart of one
 * amount a year, as `mode` shows amounts. `sign` turns the deficit above zero (-1 for balance). `label` is what a point is.
 * Returns { v, rows ({ fiscal_year, value (dollars, as drawn: signed), projected }), points (as drawn, null where CBO
 * gives no share), seam, caption, tip(k), sheet(k), to } or { off }, or null.
 */
export function seriesTail(Pr, key, mode, after, { sign = 1, label = WHAT[key], color = C.gray } = {}) {
  const v = vintageOf(Pr);
  if (!v || after === null || after === undefined) return null;
  if (!PROJECTED_MODES.includes(mode)) return { off: NOT_CONVERTED };
  const d = valuesOf(v, key, 'dollars'), s = mode === 'share' ? valuesOf(v, key, 'share') : d;
  const fys = [...d.keys()].filter((fy) => fy > after).sort((a, b) => a - b);
  if (!fys.length) return null;
  if (mode === 'share' && !fys.some((fy) => s.has(fy))) return { off: `CBO's projections of ${v.label} give no share of GDP for ${WHAT[key]} after ${after}.` };
  const flip = sign < 0 && key === 'balance';
  const rows = fys.map((fy) => ({ fiscal_year: fy, value: sign * d.get(fy).value, from: 'cbo', projected: true }));
  const points = fys.map((fy) => (s.has(fy) ? sign * s.get(fy).value : null));
  const name = cboName(Pr, v);
  const shown = (k) => (points[k] === null ? null : mode === 'share' ? `${gdpShare(points[k])} of GDP` : money(points[k]));
  const caption = [
    `After ${after}, the dashed line on the shaded band is CBO's projection of ${v.label}, to ${fys.at(-1)}, assuming the laws in place then do not change: not money spent${mode === 'share' ? '; as a share of GDP it is CBO\'s own figure, a share of its own projection of GDP' : ''}.`,
    mode === 'share' ? missingShares(v, fys, [[WHAT[key], s]]) : null,
  ].filter(Boolean).join(' ');
  const tip = (k) => {
    const fy = fys[k];
    return [projectedWords(v), `${fy}: ${shown(k) ?? money(rows[k].value)}`, `${label}, as CBO projects it${shown(k) === null ? '; CBO gives no share of GDP for this year, so it is not drawn' : ''} · ${name}`];
  };
  const sheet = (k) => {
    const fy = fys[k], c = d.get(fy);
    return {
      banner: projectedWords(v), label: `${label}, ${fy}, as CBO projects it`, color, value: rows[k].value,
      desc: `CBO's projection, made in ${v.label}, of ${WHAT[key]} in fiscal year ${fy}, if the laws in place then do not change. A projection, not money spent.`,
      src: cboSrc(Pr, v, c, { flip }),
      conv: mode === 'share' ? shareConv(Pr, v, s.get(fy), { flip, what: WHAT[key], fy }) : null,
    };
  };
  return { v, after, rows, points, seam: seamOf(v, after, fys[0]), caption, tip, sheet, to: fys.at(-1) };
}

// ---- How past projections compared ---------------------------------------------------------------------------------

/** "Surplus or deficit, as last revised, Treasury's statement of 2026-10-31", with its date in words and its first letter in lower case. */
const labelWords = (s) => lower(String(s).replace(/(\d{4}-\d{2}-\d{2})/g, (iso) => day(iso)));

/**
 * The pop-up of Treasury's figure for a finished year that a projection is compared with, from the year's own file
 * (`file`, loaded when the reader asks for it): the figure, exactly, with its published row. Without the file, or where its
 * figure is not the amount compared, the pop-up still says where the amount is published.
 */
export function treasurySheet(fy, from, value, file, { label = null, color = C.gray } = {}) {
  const f = file?.figures?.[from.figure_id];
  const name = label ?? (from.label ? String(from.label).replace(/, Treasury's statement of .*$/, '') : 'Treasury');
  if (!f || cents(f.value) !== cents(value)) {
    return { label: `${name}, ${fy}`, color, value, desc: `Treasury's figure for fiscal year ${fy}: ${labelWords(from.label ?? from.figure_id)}.`, src: [`Exactly ${exact(value)} · U.S. Treasury, Monthly Treasury Statement, fiscal year ${fy} · `, saved(`data/export/${from.file}`, 'see the year\'s file ↗')] };
  }
  // The deficit as last revised comes from Table 1 of a later statement: money collected minus money paid out.
  if (f.id === 'balance_latest') return { label: `${f.label}, ${fy}`, color, value: f.value, desc: f.desc, src: [`Exactly ${exact(f.value)} · U.S. Treasury, Monthly Treasury Statement, Table 1, money collected minus money paid out in fiscal year ${fy} (below zero, a deficit), as last revised · statement dated ${f.date} · `, link(f.verify_url, 'see the published row ↗'), ' · ', saved(f.raw_path)] };
  return { label: `${f.label}, ${fy}`, color, value: f.value, desc: f.desc, src: sourceOf(file, f) };
}

/** What a series is called in a sentence of the track record, with its amount after it. */
const TRACKED = { balance: (x) => (x < 0 ? 'a deficit of' : 'a surplus of'), debt_public: () => 'debt owed outside the government of', net_interest: () => 'interest on the debt of' };

/**
 * How past projections compared: for each finished year that a saved vintage projected as its first projected year, the
 * amount CBO projected and Treasury's figure, each named, in dollars: "CBO projected a deficit of $1.85T for 2026 (February
 * 2026). Treasury's figure: a deficit of $1.99T (surplus or deficit, as last revised, …)." `keys` are the series wanted.
 * Each is { series, fiscal_year, vintage, parts } where `parts` are words and amounts ({ text, sheet } or, for Treasury's
 * figure, { text, load: the fiscal year whose file it needs, sheet(file) }).
 */
export function trackRecord(index, Pr, keys = ['balance', 'debt_public', 'net_interest']) {
  const last = lastFinished(index);
  if (!Pr?.track_record || last === null) return [];
  return Pr.track_record.filter((t) => keys.includes(t.series) && t.fiscal_year <= last && typeof t.projected === 'number' && typeof t.actual === 'number').map((t) => {
    const v = Pr.vintages?.find((x) => x.vintage === t.vintage) ?? { vintage: t.vintage, label: t.label, url: null, raw_path: null };
    const c = valuesOf(v, t.series, 'dollars').get(t.fiscal_year) ?? { key: t.series, fiscal_year: t.fiscal_year, value: t.projected, text: t.projected_text, variable: t.series, share: false };
    const deficit = t.series === 'balance';
    const [p, a] = deficit ? [Math.abs(t.projected), Math.abs(t.actual)] : [t.projected, t.actual];
    const show = pairing(p, a);
    const projected = { text: show(p), sheet: ringSheet(Pr, v, t, c, null) };
    const actual = { text: show(a), load: t.fiscal_year, sheet: (file) => treasurySheet(t.fiscal_year, t.actual_from, t.actual, file) };
    return {
      series: t.series, fiscal_year: t.fiscal_year, vintage: t.vintage, projected: t.projected, actual: t.actual, from: t.actual_from,
      parts: [`CBO projected ${TRACKED[t.series](t.projected)} `, projected, ` for ${t.fiscal_year} (${t.label}). Treasury's figure: ${deficit ? `${TRACKED.balance(t.actual)} ` : ''}`, actual, ` (${labelWords(t.actual_from.label)}).`],
    };
  });
}

/** The pop-up of what a vintage projected for its first projected year, now finished, with Treasury's figure beside it (its row from the year's `file`, when loaded). */
function ringSheet(Pr, v, t, c, file, { label = WHAT[t.series], color = C.gray, conv = null } = {}) {
  const deficit = t.series === 'balance';
  const [p, a] = deficit ? [Math.abs(t.projected), Math.abs(t.actual)] : [t.projected, t.actual];
  const show = pairing(p, a), d = (cents(a) - cents(p)) / 100;
  const actual = treasurySheet(t.fiscal_year, t.actual_from, t.actual, file);
  const name = `${label.charAt(0).toUpperCase()}${label.slice(1)}`;
  return {
    banner: projectedWords(v), label: `${name}, ${t.fiscal_year}, as CBO projected it in ${t.label}`, color, value: p,
    chips: [`Treasury's figure ${show(a)}`],
    desc: `CBO projected ${TRACKED[t.series](t.projected)} ${show(p)} for fiscal year ${t.fiscal_year} in ${t.label}, the first year that projection covered. The year is now finished. Treasury's figure is ${deficit ? `${TRACKED.balance(t.actual)} ` : ''}${show(a)} (${labelWords(t.actual_from.label)}): ${d === 0 ? 'the same' : `${pairing(Math.abs(d), p)(Math.abs(d))} ${d > 0 ? 'more' : 'less'} than CBO projected`}.`,
    src: [line('CBO', cboSrc(Pr, v, c, { flip: deficit && c.value < 0 })), line("Treasury's figure", actual.src)],
    conv,
  };
}

// ---- The three charts of #outlook ------------------------------------------------------------------------------------

/**
 * The three small charts of the outlook: the deficit, debt owed outside the government, and interest on the debt. Each is
 * solid for the years of Treasury's statements up to the newest finished one, dashed after it for CBO's projection on its
 * band, with a hollow ring for each finished year a past projection covered first. Each has the shape of
 * web/history-views.js sinceModel's (so sinceChart lays it out), plus `rings`. Amounts follow `mode` in dollars and as a
 * share of GDP; in the other ways of showing amounts they are in dollars (the section says why).
 */
export function outlookCharts(index, Pr, H, year, mode, P) {
  const v = vintageOf(Pr), last = lastFinished(index);
  if (!v || last === null) return [];
  const m = PROJECTED_MODES.includes(mode) ? mode : 'dollars';
  const first = index.fiscal_years.find((y) => y.complete)?.fiscal_year ?? null;
  const fromH = (pick) => (H?.years ?? []).filter((y) => y.fiscal_year >= first && y.fiscal_year <= last && y.drawn_from === 'treasury' && typeof pick(y) === 'number').map((y) => ({ fiscal_year: y.fiscal_year, value: pick(y), date: y.treasury?.record_date ?? null }));
  const specs = [
    { id: 'outlook-deficit', key: 'balance', sign: -1, title: 'The deficit', label: 'the deficit', color: colorOf('flow.deficit'), figure: 'balance', treasury: "the deficit in Treasury's September statements, as at the top of the page",
      actual: index.fiscal_years.filter((y) => y.complete && y.fiscal_year <= last).map((y) => ({ fiscal_year: y.fiscal_year, value: -y.balance, date: y.record_date })) },
    { id: 'outlook-debt', key: 'debt_public', sign: 1, stock: true, title: 'Debt owed outside the government', label: 'debt owed outside the government', color: C.blue, figure: 'debt.public_budget', treasury: "Treasury's Table 6, line 16, at the close of September (as the budget measures it)",
      actual: fromH((y) => y.debt_public_budget) },
    { id: 'outlook-interest', key: 'net_interest', sign: 1, title: 'Interest on the debt', label: 'interest on the debt', color: colorOf('function.net_interest'), figure: 'function.net_interest', treasury: "Treasury's Table 9, net interest (the “Interest on the debt” of the diagram)",
      actual: fromH((y) => y.net_interest) },
  ];
  return specs.filter((sp) => sp.actual.length).map((sp) => smallChart(index, Pr, v, sp, year, m, P, last));
}

function smallChart(index, Pr, v, sp, year, m, P, last) {
  const name = `${sp.label.charAt(0).toUpperCase()}${sp.label.slice(1)}`;
  const tail = seriesTail(Pr, sp.key, m, last, { sign: sp.sign, label: name, color: sp.color });
  const has = Boolean(tail?.rows);
  const how = (r) => (sp.stock ? { stock: true, month: `${r.fiscal_year}-09` } : {});
  const conv = sp.actual.map((r) => (m === 'dollars' ? null : convert(r.value, r.fiscal_year, m, P, how(r))));
  const rows = [...sp.actual.map((r) => ({ fiscal_year: r.fiscal_year, value: r.value, from: 'treasury', date: r.date })), ...(has ? tail.rows : [])];
  const points = [...sp.actual.map((r, i) => (m === 'dollars' ? r.value : conv[i].reason ? null : conv[i].value)), ...(has ? tail.points : [])];
  const n = sp.actual.length, firstFy = rows[0].fiscal_year, lastFy = rows.at(-1).fiscal_year;
  const left = sp.actual.filter((r, i) => conv[i]?.reason).map((r) => `${r.fiscal_year} is not drawn: ${lower(conv[sp.actual.indexOf(r)].reason.replace(/ Shown in dollars\.$/, ''))}`);
  // Rings: what each saved vintage projected for its first projected year, now finished, where this way of showing amounts has it.
  const rings = trackRecord(index, Pr, [sp.key]).map((t) => {
    const tv = Pr.vintages.find((x) => x.vintage === t.vintage);
    const c = valuesOf(tv, sp.key, 'dollars').get(t.fiscal_year), s = m === 'share' ? valuesOf(tv, sp.key, 'share').get(t.fiscal_year) : c;
    if (!c || !s) return null;
    const value = sp.sign * s.value;
    const shownP = m === 'share' ? `${gdpShare(value)} of GDP` : money(value);
    const actualShown = m === 'share' ? convert(sp.sign * t.actual, t.fiscal_year, 'share', P) : null;
    const tr = Pr.track_record.find((x) => x.vintage === t.vintage && x.series === sp.key && x.fiscal_year === t.fiscal_year);
    const ringConv = m === 'share' ? shareConv(Pr, tv, s, { flip: sp.sign < 0, what: sp.label, fy: t.fiscal_year }) : null;
    return {
      fiscal_year: t.fiscal_year, vintage: t.vintage, value,
      tip: [projectedWords(tv), `${t.fiscal_year}: ${shownP}, as CBO projected it in ${tv.label}`, `Treasury's figure: ${m === 'share' ? (actualShown?.text ? `${actualShown.text}, calculated by OpenGov with BEA's GDP` : `${money(Math.abs(t.actual))}, in dollars`) : money(sp.sign * t.actual)} (${labelWords(t.from.label)})`],
      load: t.fiscal_year, sheet: (file) => ringSheet(Pr, tv, tr, c, file, { label: sp.label, color: sp.color, conv: ringConv }),
    };
  }).filter(Boolean);
  const when = `${firstFy} to ${lastFy}${m === 'share' ? ', as a share of GDP' : ''}`;
  // The words over the three charts say what solid, dashed and a ring are; each chart's own say where its amounts come from.
  const variable = v.series?.[m === 'share' ? `${sp.key}_share` : sp.key]?.variable ?? null;
  const caption = [
    `To ${last}, ${sp.treasury}.`,
    has ? `After it, CBO's ${variable}${m === 'share' ? ', a share of its own projection of GDP' : ''} (${v.label}).` : tail?.off ?? null,
    has && m === 'share' ? missingShares(v, tail.rows.map((r) => r.fiscal_year), [[WHAT[sp.key], valuesOf(v, sp.key, 'share')]]) : null,
    m === 'share' ? howConverted('share', sp.actual.filter((r, i) => !conv[i]?.reason).map((r) => r.fiscal_year), P) : null,
    ...left,
  ].filter(Boolean).join(' ');
  const mark = year?.complete ? rows.findIndex((r, i) => i < n && r.fiscal_year === year.fiscal_year) : -1;
  const fromName = (r) => `Treasury, statement of ${month(r.date ?? `${r.fiscal_year}-09-30`)}`;
  return {
    kind: 'since', id: sp.id, key: sp.key, title: sp.title, when, mode: m, rows, points, color: sp.color, mark: mark >= 0 ? mark : null, caption, rings,
    seams: has ? [{ ...tail.seam, row: 0 }] : [], projected: (i) => i >= n, tail: has ? { from: rows[n].fiscal_year, to: lastFy, v } : null,
    tip: (i) => {
      if (i >= n) return tail.tip(i - n);
      const r = rows[i], c = conv[i];
      return [`${name}, ${r.fiscal_year}`, m === 'dollars' ? money(r.value) : c.reason ? money(r.value) : c.text, [m === 'dollars' ? null : c.reason ?? trendHint(m, r.fiscal_year, P), fromName(r)].filter(Boolean).join(' · ')];
    },
    needsYear: (i) => i < n,
    sheet: (i, file = null) => {
      if (i >= n) return tail.sheet(i - n);
      const r = rows[i], c = m === 'dollars' ? null : conv[i];
      if (file) {
        if (sp.key === 'balance' && file.figures?.balance && cents(-file.figures.balance.value) === cents(r.value)) return { color: sp.color, ...gapSheet(file, null), conv: c };
        const f = file.figures?.[sp.figure];
        if (f && cents(f.value) === cents(r.value)) return { label: `${f.label}, ${r.fiscal_year}`, color: sp.color, value: f.value, desc: f.desc, src: sourceOf(file, f), conv: c };
      }
      return { label: `${name}, ${r.fiscal_year}`, color: sp.color, value: r.value, desc: `${name} in fiscal year ${r.fiscal_year}: ${sp.treasury}.`, src: [`Exactly ${exact(r.value)} · U.S. Treasury, Monthly Treasury Statement, fiscal year ${r.fiscal_year} · statement dated ${r.date ?? ''}`], conv: c };
    },
  };
}

// ---- The President's request -----------------------------------------------------------------------------------------

/** Where an amount of OMB's tables is published: exactly, as published, table, row and column, the workbook and the saved rows. */
function ombCellSrc(R, c) {
  const row = c.label && /estimate$/.test(c.label) ? `row ${c.row} (“${c.label}”)` : `row ${c.row}`;
  return [`Exactly ${exact(c.value)} (published in ${c.unit}: ${c.text}) · OMB, Historical Tables, Budget for Fiscal Year ${R.edition}, Table ${c.table}, ${row}, column “${c.column}” · `, link(c.url, 'the published workbook ↗'), ' · ', saved(c.raw_path)];
}

/**
 * The President's request (request.json): for each purpose of OMB's Table 3.1, OMB's estimate for the year under way when
 * the Budget was released, Treasury's figure for that year once it is finished, and the amount requested for the year the
 * Budget is for; then total outlays, total receipts and the deficit (OMB's calculated by OpenGov as receipts minus
 * outlays). Every amount is { text, sheet } (Treasury's: { text, load, sheet(file) }), or { text: '—' } where there is none.
 * Always in dollars. Null without the file.
 */
export function requestView(R) {
  if (!R?.functions?.length || !R.totals?.outlays || !R.totals?.receipts) return null;
  const est = R.estimate_year, req = R.request_year, when = month(R.released), banner = requestWords(R);
  const title = String(R.title).replace(/^The /, 'the '); // in the middle of a sentence
  const estHead = `OMB's estimate for ${est}, made in ${when}`;
  // Money to be spent is requested; money to be collected (receipts) is proposed, and is neither requested nor spent.
  const WORDS = { spend: { done: 'spent', asked: 'requested', law: 'Congress decides what is spent' }, collect: { done: 'collected', asked: 'proposed', law: 'Congress writes the laws that decide what is collected' } };
  const verbs = (what) => WORDS[what.split(' ')[0]];
  const estimate = (name, c, what) => ({ short: `OMB's estimate for ${est}`, text: money(c.value), value: c.value, sheet: { label: `${name}: ${estHead}`, color: C.gray, value: c.value, desc: `OMB's estimate of what the government would ${what} in fiscal year ${est}, published in ${when} with ${title}, while that year was under way. An estimate, not money ${verbs(what).done}: Treasury's statements give what was ${verbs(what).done}.`, src: ombCellSrc(R, c) } });
  const request = (name, c, what) => ({ text: money(c.value), value: c.value, sheet: { banner, label: `${name}: ${verbs(what).asked} for ${req}`, color: C.gray, value: c.value, desc: `What ${title}, released on ${day(R.released)}, proposes the government ${what} in fiscal year ${req}. ${verbs(what).law}: a proposal, not law and not money ${verbs(what).done}.`, src: ombCellSrc(R, c) } });
  const treasury = (name, t) => (t ? { text: money(t.value), value: t.value, load: est, sheet: (file) => treasurySheet(est, t, t.value, file, { label: `${name}, Treasury` }) } : { text: '—', value: null });
  const heads = [estHead, `Spent in ${est} (Treasury)`, `Requested for ${req}`];
  const rows = R.functions.map((f) => {
    const what = `spend on ${f.label}`;
    return { label: f.label, code: f.code, cells: [{ head: heads[0], ...estimate(f.label, f.estimate, what) }, { head: heads[1], ...treasury(f.label, f.treasury_actual) }, { head: heads[2], ...request(f.label, f.request, what) }] };
  });
  // The totals: outlays and receipts as published; the deficit OMB's tables imply, calculated, and Treasury's as published.
  const o = R.totals.outlays, r = R.totals.receipts, b = R.totals.balance ?? {};
  const deficitOf = (rc, oc) => (cents(rc.value) - cents(oc.value)) / 100;
  const calc = (rc, oc, fy, label, banner0 = null) => {
    const bal = deficitOf(rc, oc), deficit = bal < 0;
    return { text: money(Math.abs(bal)), value: Math.abs(bal), sheet: { ...(banner0 ? { banner: banner0 } : {}), label, color: colorOf('flow.deficit'), value: Math.abs(bal), desc: `${deficit ? 'The deficit' : 'The surplus'} OMB's figures imply: total ${deficit ? 'outlays minus total receipts' : 'receipts minus total outlays'}, calculated by OpenGov.${banner0 ? ' A proposal, not law and not money spent.' : ' An estimate, not money spent.'}`, src: [`Exactly ${exact(Math.abs(bal))} · calculated by OpenGov for fiscal year ${fy} from OMB, Historical Tables, Budget for Fiscal Year ${R.edition}: total receipts ${exact(rc.value)} (Table ${rc.table}, row ${rc.row}) minus total outlays ${exact(oc.value)} (Table ${oc.table}, row ${oc.row}), ${exact(bal)}${deficit ? ', a deficit' : ''} · `, link(oc.url, `Table ${oc.table} ↗`), ' · ', link(rc.url, `Table ${rc.table} ↗`), ' · ', saved(oc.raw_path, `Table ${oc.table}, saved ↗`), ' · ', saved(rc.raw_path, `Table ${rc.table}, saved ↗`)] } };
  };
  const tb = b.treasury_actual ?? null;
  const deficits = [deficitOf(r.estimate, o.estimate), deficitOf(r.request, o.request), ...(tb ? [tb.value] : [])];
  const deficitWord = deficits.every((x) => x < 0) ? 'Deficit' : deficits.every((x) => x >= 0) ? 'Surplus' : 'Surplus or deficit';
  const totals = [
    { label: 'Total outlays', cells: [{ head: heads[0], ...estimate('Total outlays', o.estimate, 'spend') }, { head: `Spent in ${est} (Treasury)`, ...treasury('Total outlays', o.treasury_actual) }, { head: heads[2], ...request('Total outlays', o.request, 'spend') }] },
    { label: 'Total receipts', cells: [{ head: estHead, ...estimate('Total receipts', r.estimate, 'collect') }, { head: `Collected in ${est} (Treasury)`, ...treasury('Total receipts', r.treasury_actual) }, { head: `Proposed for ${req}`, ...request('Total receipts', r.request, 'collect') }] },
    { label: deficitWord, cells: [{ head: estHead, short: `OMB's estimate for ${est}`, ...calc(r.estimate, o.estimate, est, `${deficitWord}: ${estHead}`) }, { head: `${deficitWord} in ${est} (Treasury)`, ...(tb ? { text: money(Math.abs(tb.value)), value: Math.abs(tb.value), load: est, sheet: (file) => treasurySheet(est, tb, tb.value, file, { label: `${deficitWord}, Treasury` }) } : { text: '—', value: null }) }, { head: `Proposed for ${req}`, ...calc(r.request, o.request, req, `${deficitWord}: proposed for ${req}`, banner) }] },
  ];
  // Whether the purposes add up to total outlays in each column, and what has no amount.
  const notes = [];
  const sum = (k) => R.functions.reduce((t, f) => t + cents(k(f) ?? 0), 0) / 100;
  for (const [k, total, words] of [[(f) => f.estimate?.value, o.estimate.value, `OMB's estimates for ${est}`], [(f) => f.request?.value, o.request.value, `the amounts requested for ${req}`], ...(o.treasury_actual ? [[(f) => f.treasury_actual?.value, o.treasury_actual.value, `Treasury's figures for ${est}`]] : [])]) {
    const got = sum(k), d = (cents(got) - cents(total)) / 100;
    if (d) notes.push(`The purposes add up to ${pairing(got, total)(got)} in ${words}, ${pairing(Math.abs(d), total)(Math.abs(d))} ${d > 0 ? 'more' : 'less'} than total outlays, ${pairing(got, total)(total)}.`);
  }
  const without = R.functions.filter((f) => !f.treasury_actual);
  if (o.treasury_actual && without.length) notes.push(`Treasury's statements have no purpose matching ${without.map((f) => `${f.label} (${f.code})`).join(' or ')}, which OMB's Table 3.1 lists.`);
  if (!o.treasury_actual) notes.push(`Treasury's September statement for ${est} is not saved yet, so its figures are not given.`);
  notes.push(`OMB's ${deficitWord.toLowerCase()} in each column is calculated by OpenGov from its total receipts and total outlays${tb ? "; Treasury's is its published figure" : ''}.`);
  // The totals have column headings of their own, true of receipts and the deficit too, which are neither spent nor requested.
  const totalHeads = ['The whole budget', estHead, `Treasury's figure for ${est}`, `Proposed for ${req}`];
  return { title: `The President's request for ${req}`, when: `Budget released ${when}`, banner, heads: ['Purpose', ...heads], rows, totalsTitle: `The President's request for ${req}: the whole budget`, totalHeads, totals, note: notes.join(' ') };
}

// ---- The section ---------------------------------------------------------------------------------------------------

/**
 * The lead of the outlook: where CBO projects the deficit and debt owed outside the government in the last year it
 * projects, as CBO publishes them (the deficit in dollars, the debt as a share of GDP where CBO gives one), each amount a
 * button that opens its pop-up, and that these are projections, not money spent.
 */
export function outlookLead(index, Pr) {
  const v = vintageOf(Pr), after = lastFinished(index);
  if (!v) return null;
  const bal = [...valuesOf(v, 'balance', 'dollars').values()].filter((c) => c.fiscal_year > after).at(-1);
  const debtD = [...valuesOf(v, 'debt_public', 'dollars').values()].filter((c) => c.fiscal_year > after).at(-1);
  if (!bal || !debtD) return null;
  const debtS = valuesOf(v, 'debt_public', 'share').get(debtD.fiscal_year) ?? null;
  const deficit = bal.value < 0;
  const balSheet = { banner: projectedWords(v), label: `The ${deficit ? 'deficit' : 'surplus'} in ${bal.fiscal_year}, as CBO projects it`, color: colorOf('flow.deficit'), value: Math.abs(bal.value), desc: `CBO's projection, made in ${v.label}, of the ${deficit ? 'deficit' : 'surplus'} in fiscal year ${bal.fiscal_year}, the last year it projects, if the laws in place then do not change. A projection, not money spent.`, src: cboSrc(Pr, v, bal, { flip: deficit }) };
  const debtSheet = { banner: projectedWords(v), label: `Debt owed outside the government, ${debtD.fiscal_year}, as CBO projects it`, color: C.blue, value: debtD.value, desc: `CBO's projection, made in ${v.label}, of debt held by the public at the end of fiscal year ${debtD.fiscal_year}, as the budget measures it, if the laws in place then do not change. A projection, not money owed today.`, src: cboSrc(Pr, v, debtD), conv: debtS ? shareConv(Pr, v, debtS, {}) : null };
  const same = bal.fiscal_year === debtD.fiscal_year;
  return [
    `If today's laws do not change, CBO projects a ${deficit ? 'deficit' : 'surplus'} of `, { text: money(Math.abs(bal.value)), sheet: balSheet }, ` in ${bal.fiscal_year} and debt owed outside the government of `,
    { text: debtS ? `${gdpShare(debtS.value)} of GDP` : money(debtD.value), sheet: debtSheet }, `${same ? '' : ` in ${debtD.fiscal_year}`} (${v.label}). These are projections, not money spent.`,
  ];
}

/**
 * The whole section: the lead; what the switch does here; the three charts and the words over them; how past projections
 * compared, by series; and the President's request. Null without projections.json. `R` is request.json (or null).
 */
export function outlookView(index, Pr, R, H, year, mode, P) {
  const v = vintageOf(Pr), last = lastFinished(index);
  if (!v || last === null) return null;
  const lead = outlookLead(index, Pr);
  const charts = outlookCharts(index, Pr, H, year, mode, P);
  const past = ['balance', 'debt_public', 'net_interest'].map((key) => ({ key, sentences: trackRecord(index, Pr, [key]) })).filter((g) => g.sentences.length);
  const request = requestView(R);
  const tailTo = charts.map((c) => c.tail?.to).filter(Boolean);
  const legend = charts.length ? [
    `Solid: Treasury's figures to ${last}.`,
    tailTo.length ? `Dashed, on the shaded band: CBO's projection of ${v.label}, ${last + 1} to ${Math.max(...tailTo)}, assuming the laws in place then do not change: not money spent.` : null,
    charts.some((c) => c.rings.length) ? 'A ring: what an earlier CBO projection gave for a year now finished, the first year it covered.' : null,
  ].filter(Boolean).join(' ') : null;
  const note = mode === 'dollars' ? null
    : PROJECTED_MODES.includes(mode) ? `The charts give CBO's projections as CBO publishes them, as shares of its own projection of GDP, and Treasury's figures divided by BEA's GDP. The comparisons and the President's request stay in dollars.`
      : `${NOT_CONVERTED} This section is in dollars of each year.`;
  if (!lead && !charts.length && !past.length && !request) return null;
  return { lead, note, legend, charts, past: past.length ? { title: 'How past projections compared', groups: past } : null, request, v };
}

/** Every pop-up the section opens from its words and tables, in the order the page draws them (the charts open theirs from a point). */
export function sheetsIn(model) {
  const parts = (ps) => (ps ?? []).filter((p) => typeof p !== 'string');
  return [
    ...parts(model.lead),
    ...(model.past?.groups ?? []).flatMap((g) => g.sentences.flatMap((s) => parts(s.parts))),
    ...(model.request ? [...model.request.rows, ...model.request.totals].flatMap((r) => r.cells.filter((c) => c.sheet)) : []),
  ];
}
