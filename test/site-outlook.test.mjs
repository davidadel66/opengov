// Where the budget is heading, checked as a reader would see it: web/outlook-views.js, and the projection it adds to the
// charts of the gap, the debt and interest (web/history-views.js), run over the saved projections.json and request.json in
// every way of showing amounts, and over made-up files for the cases the saved data may not hold. What must hold:
//   - every projected tooltip and pop-up begins "CBO projection (" and says "not money spent";
//   - projections start after the newest finished year, and none enters the diagram, the headline numbers or any total;
//   - as a share of GDP the projected points are CBO's own shares, and a year CBO gives none for is not drawn, and named;
//   - rings, and the sentences of past projections, are for finished years only, each with Treasury's figure and its label;
//   - the President's request: every requested amount says "proposal" and "not law", OMB's estimates say they are estimates,
//     the deficit is calculated to the cent, and the purposes add up to total outlays or the note says by how much;
//   - in real terms and per person no projection is drawn, and the sentence says why;
//   - on the Outlook tab, in view: the two tiles headed "CBO projection · not money spent", the tags of the way amounts are
//     shown, the legend's "not money spent", what each small chart does not draw, the grid of past projections (finished
//     years only, CBO beside Treasury) under its projection tag, and the request under "A proposal, not law and not money
//     spent"; behind the ⓘ, the words they replace ('A ring', 'proposal to Congress').
// That index.html draws all this, and opens what it opens, is checked in test/site-page.test.mjs.
// Nothing here expects a particular amount, year or count from the saved data, which is refreshed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { outlookView, outlookLead, outlookTiles, outlookModeTags, pastGrid, trackRecord, requestView, gapTail, seriesTail, vintageOf, lastFinished, projectedWords, NOT_CONVERTED, PROJECTED_MODES, SWITCH_NOTE, sheetsIn, tagsIn } from '../web/outlook-views.js';
import { checkTag, bodyText } from '../web/info.js';
import { historyModel } from '../web/history-views.js';
import { debtChartModel } from '../web/debt-views.js';
import { interestChartModel } from '../web/interest-views.js';
import { topView, resolve, headline } from '../web/views.js';
import { MODES } from '../web/perspective.js';
import { money, exact, gdpShare, fileOf } from '../web/lib.js';

// Stand-ins for the few browser objects the view code touches: a link or a span, and the page's colours.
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

const at = (path) => new URL(`../data/export/${path}`, import.meta.url);
const read = (path) => JSON.parse(readFileSync(at(path), 'utf8'));
const index = read('index.json');
const saved = (key) => (fileOf(index, key) && existsSync(at(fileOf(index, key))) ? read(fileOf(index, key)) : null);
const Pr = saved('projections'), R = saved('request'), H = saved('history'), P = saved('perspective');
const SKIP = !Pr?.vintages?.length && 'no projections.json is saved';
const yearFile = (fy) => read(`fiscal-years/${fy}.json`);
const year = yearFile(index.default_fiscal_year);
const last = lastFinished(index);
const cbo = { Pr, after: last };
const cents = (v) => Math.round(v * 100);
const textOf = (parts) => [parts ?? []].flat().map((x) => (typeof x === 'string' ? x : x?.textContent ?? x?.text ?? '')).join('');
const hrefsOf = (parts) => [parts ?? []].flat().filter((x) => x && typeof x !== 'string').flatMap(function links(x) { return [...(x.tag === 'a' ? [x.attrs.href] : []), ...(x.children ?? []).filter((c) => typeof c !== 'string').flatMap(links)]; });
const none = (problems, what) => assert.equal(problems.length, 0, `${what}: ${problems.length} problems.\n  ${problems.slice(0, 8).join('\n  ')}`);
const shown = (mode) => (mode === 'dollars' ? null : P);
const BEGINS = /^CBO projection \([^)]+\), assuming today's laws do not change: not money spent\.$/;

/** Every chart model that can carry CBO's projection, in a way of showing amounts: the gap in both ranges, the debt and interest since 1940, and the outlook's three. */
function chartsIn(mode, Q = Pr) {
  const c = { Pr: Q, after: last };
  return [
    ...['2015', '1940'].map((range) => ({ name: `the gap since ${range}`, m: historyModel(index, H, year, mode, shown(mode), range, Q) })),
    { name: 'the debt since 1940', m: debtChartModel(H, year, mode, shown(mode), c) },
    { name: 'interest since 1940', m: interestChartModel(H, year, mode, shown(mode), c) },
    ...(outlookView(index, Q, R, H, year, mode, shown(mode))?.charts ?? []).map((m) => ({ name: m.title, m })),
  ].filter((x) => x.m);
}
const projectedRows = (m) => m.rows.map((r, i) => i).filter((i) => m.projected?.(i));

// ---- What a projection says it is ----------------------------------------------------------------------------------

test('every projected tooltip and pop-up, on every chart, in the lead and in the sentences of past projections, begins "CBO projection (" and says "not money spent"', { skip: SKIP }, () => {
  const problems = [];
  let seen = 0;
  for (const mode of PROJECTED_MODES) for (const { name, m } of chartsIn(mode)) {
    for (const i of projectedRows(m)) {
      seen++;
      const tip = m.tip(i), sheet = m.sheet(i, null), where = `${name}, ${mode}, ${m.rows[i].fiscal_year}`;
      if (!BEGINS.test(tip[0])) problems.push(`${where}: the tooltip begins “${tip[0]}”`);
      if (!BEGINS.test(sheet.banner ?? '')) problems.push(`${where}: the pop-up begins “${sheet.banner ?? sheet.label}”`);
      if (m.pick && !m.pick(i).projection) problems.push(`${where}: a click does not open the projection's pop-up`);
      if (m.needsYear && m.needsYear(i)) problems.push(`${where}: a projected year asks for a year's own file`);
    }
    for (const r of m.rings ?? []) {
      if (!BEGINS.test(r.tip[0])) problems.push(`${name}, ${mode}: the ring of ${r.fiscal_year} begins “${r.tip[0]}”`);
      const sheet = r.sheet(yearFile(r.load));
      if (!BEGINS.test(sheet.banner ?? '')) problems.push(`${name}, ${mode}: the pop-up of the ring of ${r.fiscal_year} begins “${sheet.label}”`);
    }
  }
  assert.ok(seen > 0, 'no projected year was drawn');
  const model = outlookView(index, Pr, R, H, year, 'dollars', null);
  const request = model.request ? [...model.request.rows, ...model.request.totals].flatMap((r) => r.cells) : [];
  for (const part of sheetsIn(model).filter((p) => !request.includes(p))) {
    const sheet = part.load ? part.sheet(yearFile(part.load)) : part.sheet;
    // Treasury's figure beside a projection is not a projection: it is the only pop-up here without the words.
    const treasury = !sheet.banner && /^Exactly .* U\.S\. Treasury/.test(textOf(sheet.src));
    if (!treasury && !BEGINS.test(sheet.banner ?? '')) problems.push(`the pop-up of “${part.text}” begins “${sheet.banner ?? sheet.label}”`);
  }
  none(problems, 'a projection that does not say what it is');
});

test('the source of a projected amount gives it exactly as published, the variable and the year, the file at the commit OpenGov has pinned, and the saved data', { skip: SKIP }, () => {
  const problems = [], v = vintageOf(Pr);
  for (const mode of PROJECTED_MODES) for (const { name, m } of chartsIn(mode)) for (const i of projectedRows(m)) {
    const sheet = m.sheet(i, null), where = `${name}, ${mode}, ${m.rows[i].fiscal_year}`;
    const lines = [sheet.src, sheet.conv?.made].filter(Boolean);
    for (const src of lines) {
      const words = textOf(src);
      if (!/variable proj_[a-z_]+, fiscal year \d{4}/.test(words) || !words.includes(`fiscal year ${m.rows[i].fiscal_year}`)) problems.push(`${where}: the source does not name the variable and year: ${words}`);
      if (!words.includes('Congressional Budget Office') || !words.includes(v.label)) problems.push(`${where}: the source does not name CBO and the vintage`);
      const links = hrefsOf(src);
      if (!links.includes(v.url) || !v.url.includes(Pr.commit) || !links.includes(v.raw_path)) problems.push(`${where}: the source does not link the file at the pinned commit and the saved data: ${links}`);
    }
    // The amount is CBO's, exactly as published: billions of dollars read from its text.
    const series = v.series[{ 'debt-since': 'debt_public', 'interest-since': 'net_interest', 'outlook-debt': 'debt_public', 'outlook-interest': 'net_interest', 'outlook-deficit': 'balance' }[m.id] ?? 'balance'];
    const cell = series.values.find((x) => x.fiscal_year === m.rows[i].fiscal_year);
    if (!cell || cents(Math.abs(sheet.value)) !== cents(Math.abs(Number(cell.text)) * 1e9) && Math.abs(Math.abs(sheet.value) - Math.abs(Number(cell.text)) * 1e9) > 0.5) problems.push(`${where}: the pop-up gives ${sheet.value}, CBO publishes ${cell?.text} billion`);
  }
  none(problems, 'a projected amount without its source');
});

// ---- Where projections go, and where they do not ----------------------------------------------------------------------

test('projections start after the newest finished year and run to CBO\'s last year; the change to them is marked between the two', { skip: SKIP }, () => {
  const problems = [], v = vintageOf(Pr), cboYears = v.series.outlays.values.map((x) => x.fiscal_year).filter((fy) => fy > last);
  assert.ok(index.fiscal_years.some((y) => y.fiscal_year === last && y.complete));
  for (const mode of PROJECTED_MODES) for (const { name, m } of chartsIn(mode)) {
    const rows = projectedRows(m).map((i) => m.rows[i].fiscal_year), where = `${name}, ${mode}`;
    if (!rows.length) { if (m.id !== 'outlook-deficit' || mode !== 'share') problems.push(`${where}: no projection is drawn`); continue; }
    if (rows.some((fy) => fy <= last)) problems.push(`${where}: a projected year is not after ${last}`);
    if (rows[0] !== cboYears[0] || rows.at(-1) !== cboYears.at(-1)) problems.push(`${where}: the projection runs ${rows[0]} to ${rows.at(-1)}, CBO's years after ${last} are ${cboYears[0]} to ${cboYears.at(-1)}`);
    // Every projected row comes after every row of the chart's own, and the last of those is the newest finished year.
    const own = m.rows.filter((r, i) => !m.projected(i));
    if (own.at(-1).fiscal_year !== last) problems.push(`${where}: the chart's own years end in ${own.at(-1).fiscal_year}`);
    // Under the chart of the gap, how CBO's past projections of the deficit compared with Treasury's figures.
    if (m.past && JSON.stringify(m.past.map((x) => textOf(x.parts))) !== JSON.stringify(trackRecord(index, Pr, ['balance']).map((x) => textOf(x.parts)))) problems.push(`${where}: the past projections under the chart are not CBO's deficits against Treasury's`);
    if (m.past && !m.past.length && Pr.track_record.some((t) => t.series === 'balance' && t.fiscal_year <= last)) problems.push(`${where}: no past projection under the chart`);
    const seam = m.seams.find((s) => s.band);
    if (!seam || seam.at[0] !== last || seam.at[1] !== rows[0] || seam.right !== `CBO projection, ${v.label}` || seam.short[1] !== 'CBO') problems.push(`${where}: the change to the projection is marked ${JSON.stringify(seam)}`);
  }
  none(problems, 'a projection where it should not be');
});

test('nothing projected enters the diagram, the headline numbers or any total: the chart\'s own years, its widest gap and its debt sentence are the same with projections as without', { skip: SKIP }, () => {
  const problems = [];
  const words = /CBO|Congressional Budget Office|projection/;
  for (const y of index.fiscal_years) {
    const file = yearFile(y.fiscal_year), prev = index.fiscal_years.find((x) => x.fiscal_year === y.fiscal_year - 1);
    const kpis = headline(file, prev ? { value: prev.debt, date: prev.debt_date } : null);
    for (const k of kpis) if (words.test(`${k.text} ${textOf(k.sheet.src)} ${textOf(k.sheet.desc)}`)) problems.push(`${y.fiscal_year}: the headline “${k.label}” names a projection`);
    const top = resolve({ top: () => topView(file, null, 'purpose', null), path: [] });
    for (const n of [...top.L, ...top.R]) if (words.test(`${n.label} ${textOf(n.src)}`)) problems.push(`${y.fiscal_year}: the diagram's “${n.label}” names a projection`);
  }
  for (const mode of MODES) for (const range of ['2015', '1940']) for (const y of index.fiscal_years.filter((x) => x.fiscal_year >= last - 1)) {
    const file = yearFile(y.fiscal_year), where = `${y.fiscal_year} ${mode} since ${range}`;
    const without = historyModel(index, H, file, mode, shown(mode), range), withP = historyModel(index, H, file, mode, shown(mode), range, Pr);
    const n = without.rows.length;
    if (JSON.stringify(withP.points.slice(0, n)) !== JSON.stringify(without.points) || JSON.stringify(withP.rows.slice(0, n).map((r) => r.fiscal_year)) !== JSON.stringify(without.rows.map((r) => r.fiscal_year))) problems.push(`${where}: the chart's own years change with projections`);
    if (!withP.caption.startsWith(without.caption)) problems.push(`${where}: the sentence over the chart changes before its projection: ${withP.caption}`);
    for (let i = 0; i < n; i++) if (JSON.stringify(withP.tip(i)) !== JSON.stringify(without.tip(i))) problems.push(`${where}: the tooltip of ${without.rows[i].fiscal_year} changes with projections`);
  }
  none(problems, 'a projection in the diagram, the headline or a total');
});

test('as a share of GDP the projected points are CBO\'s own shares; a year CBO gives none for is not drawn, and the sentence names the years it gives', { skip: SKIP }, () => {
  const problems = [], v = vintageOf(Pr);
  const share = (key, fy) => v.series[`${key}_share`]?.values.find((x) => x.fiscal_year === fy) ?? null;
  const T = historyModel(index, H, year, 'share', P, '2015', Pr);
  for (const i of projectedRows(T)) {
    const fy = T.rows[i].fiscal_year;
    for (const [key, k] of [['receipts', 'receipts'], ['outlays', 'outlays'], ['balance', 'balance']]) {
      const c = share(key, fy), p = T.points[i][k];
      if (c ? p !== c.value / 100 : p !== null) problems.push(`the gap, ${fy}: ${k} is drawn at ${p}, CBO publishes ${c?.text ?? 'none'}`);
    }
  }
  for (const [m, key, sign] of [[debtChartModel(H, year, 'share', P, cbo), 'debt_public', 1], [interestChartModel(H, year, 'share', P, cbo), 'net_interest', 1], ...outlookView(index, Pr, R, H, year, 'share', P).charts.map((c) => [c, c.key, c.key === 'balance' ? -1 : 1])]) {
    for (const i of projectedRows(m)) { const c = share(key, m.rows[i].fiscal_year); if (c ? m.points[i] !== (sign * c.value) / 100 : m.points[i] !== null) problems.push(`${m.title}, ${m.rows[i].fiscal_year}: drawn at ${m.points[i]}, CBO publishes ${c?.text ?? 'none'}`); }
    const missing = projectedRows(m).filter((i) => m.points[i] === null);
    if (missing.length && !/as a share of GDP only for|no share of GDP for/.test(m.caption)) problems.push(`${m.title}: years without a share are not named: ${m.caption}`);
    if (!missing.length && /only for/.test(m.caption)) problems.push(`${m.title}: the caption says shares are missing`);
  }
  none(problems, 'a projected share that is not CBO\'s');
});

// ---- Past projections against what happened -------------------------------------------------------------------------

test('rings and the sentences of past projections are for finished years only, each with what CBO projected and Treasury\'s figure and its label, both amounts in full where they would print alike', { skip: SKIP }, () => {
  const problems = [];
  const sentences = trackRecord(index, Pr);
  assert.ok(sentences.length, 'no past projection is compared');
  for (const s of sentences) {
    const t = Pr.track_record.find((x) => x.vintage === s.vintage && x.series === s.series && x.fiscal_year === s.fiscal_year), words = textOf(s.parts);
    if (!(s.fiscal_year <= last)) problems.push(`${s.fiscal_year}: compared before the year is finished`);
    const [p, a] = s.series === 'balance' ? [Math.abs(t.projected), Math.abs(t.actual)] : [t.projected, t.actual];
    const show = money(p) === money(a) && cents(p) !== cents(a) ? exact : money;
    if (!words.startsWith(`CBO projected `) || !words.includes(`${show(p)} for ${t.fiscal_year} (${t.label}). Treasury's figure: `) || !words.includes(show(a))) problems.push(`${s.fiscal_year} ${s.series}: “${words}”`);
    const date = /(\d{4}-\d{2}-\d{2})/.exec(t.actual_from.label)?.[1];
    if (date && !/statement of [A-Z][a-z]+ \d{1,2}, \d{4}\)\.$/.test(words)) problems.push(`${s.fiscal_year} ${s.series}: the label of Treasury's figure is not given: ${words}`);
    const actual = s.parts.find((x) => x?.load), sheet = actual.sheet(yearFile(actual.load));
    const f = yearFile(actual.load).figures[t.actual_from.figure_id];
    if (cents(sheet.value) !== cents(f.value) || !hrefsOf(sheet.src).includes(f.verify_url)) problems.push(`${s.fiscal_year} ${s.series}: Treasury's pop-up is not its figure with its published row`);
  }
  for (const mode of PROJECTED_MODES) for (const c of outlookView(index, Pr, R, H, year, mode, shown(mode)).charts) for (const r of c.rings) {
    if (!(r.fiscal_year <= last)) problems.push(`${c.title}: a ring for ${r.fiscal_year}, not finished`);
    if (!r.tip[2].startsWith("Treasury's figure: ") || !/statement of [A-Z][a-z]+ \d{1,2}, \d{4}\)$/.test(r.tip[2])) problems.push(`${c.title} ${mode}: the ring of ${r.fiscal_year} does not give Treasury's figure and its label: ${r.tip[2]}`);
    if (!textOf(r.sheet(yearFile(r.load)).src).includes("Treasury's figure: Exactly")) problems.push(`${c.title} ${mode}: the ring of ${r.fiscal_year} has no source for Treasury's figure`);
  }
  none(problems, 'a past projection without what happened');
});

// ---- The President's request ---------------------------------------------------------------------------------------

test('the President\'s request: every requested amount says it is a proposal, not law; OMB\'s estimates say they are estimates; the deficit is receipts minus outlays to the cent; the purposes add up to total outlays or the note says by how much', { skip: !R && 'no request.json is saved' }, () => {
  const problems = [], q = requestView(R);
  if (!/proposal to Congress, not law and not money spent/.test(q.banner)) problems.push(`the heading says “${q.banner}”`);
  for (const r of [...q.rows, ...q.totals]) {
    const [est, treasury, req] = r.cells, done = r.label === 'Total receipts' ? 'collected' : 'spent';
    if (!/proposal/.test(req.sheet.banner ?? '') || !/not law/.test(req.sheet.banner ?? '') || !new RegExp(`proposal, not law and not money ${done}`).test(textOf(req.sheet.desc))) problems.push(`${r.label}: the request does not say proposal and not law`);
    if (!/estimate/.test(est.sheet.label) || !new RegExp(`not money ${done}`).test(textOf(est.sheet.desc))) problems.push(`${r.label}: OMB's estimate does not say it is one`);
    if (treasury.sheet && treasury.load !== R.estimate_year) problems.push(`${r.label}: Treasury's figure is not for ${R.estimate_year}`);
  }
  // The purposes, as published, and their pop-ups.
  for (const [k, f] of R.functions.entries()) {
    const row = q.rows[k];
    if (row.label !== f.label || cents(row.cells[0].value) !== cents(f.estimate.value) || cents(row.cells[2].value) !== cents(f.request.value)) problems.push(`${f.label}: the row is not the published one`);
    if (!textOf(row.cells[2].sheet.src).includes(`(published in ${f.request.unit}: ${f.request.text})`)) problems.push(`${f.label}: the request's source does not give its published text`);
    if (f.treasury_actual) { const file = yearFile(R.estimate_year), s = row.cells[1].sheet(file); if (cents(s.value) !== cents(file.figures[f.treasury_actual.figure_id].value)) problems.push(`${f.label}: Treasury's pop-up is not its figure`); }
    else if (row.cells[1].text !== '—') problems.push(`${f.label}: Treasury has no such purpose, and the row gives ${row.cells[1].text}`);
  }
  // The deficit, calculated: total receipts minus total outlays, in each of OMB's columns, to the cent.
  const deficit = q.totals[2];
  for (const [k, col] of [[0, 'estimate'], [2, 'request']]) {
    const want = (cents(R.totals.receipts[col].value) - cents(R.totals.outlays[col].value)) / 100;
    if (cents(deficit.cells[k].value) !== cents(Math.abs(want)) || !textOf(deficit.cells[k].sheet.src).includes('calculated by OpenGov')) problems.push(`the deficit, ${col}: ${deficit.cells[k].value}, should be ${Math.abs(want)}, calculated`);
  }
  none(problems, 'the request');
  // Made up: a purpose a million dollars short of the total, and no Treasury statement yet for the year of the estimate.
  const m = JSON.parse(JSON.stringify(R));
  m.functions[0].estimate.value -= 1e6;
  for (const f of m.functions) f.treasury_actual = null;
  for (const k of ['outlays', 'receipts']) m.totals[k].treasury_actual = null;
  m.totals.balance.treasury_actual = null;
  const made = requestView(m);
  assert.match(made.note, new RegExp(`The purposes add up to \\S+ in OMB's estimates for ${R.estimate_year}, \\$1\\.00M less than total outlays`));
  assert.match(made.note, new RegExp(`Treasury's September statement for ${R.estimate_year} is not saved yet`));
  assert.ok([...made.rows, ...made.totals].every((r) => r.cells[1].text === '—' && !r.cells[1].sheet), 'Treasury\'s column gives an amount it does not have');
  assert.equal(requestView(null), null);
});

test('the President\'s request, word by word: OMB\'s estimate and the proposal of total receipts speak of money collected and proposed, never of money spent or requested; and every pop-up of OMB\'s figures, the deficit OpenGov calculates from them among them, names the publication, its edition and the fiscal year in its source', { skip: !R && 'no request.json is saved' }, () => {
  const problems = [], q = requestView(R);
  const receipts = q.totals.find((r) => r.label === 'Total receipts');
  for (const [k, cell] of [[0, receipts.cells[0]], [2, receipts.cells[2]]]) {
    // The banner is the request's as a whole ("not money spent" is true of all of it); the label and what the pop-up says are the amount's own.
    const words = `${cell.sheet.label} ${textOf(cell.sheet.desc)}`;
    for (const bad of words.match(/\b(spen[dt]|spending|request(s|ed)?)\b/gi) ?? []) problems.push(`total receipts, column ${k + 1}, says “${bad}”: ${words}`);
    if (!/\bcollect(ed)?\b/.test(words)) problems.push(`total receipts, column ${k + 1}, does not say it is money collected: ${words}`);
  }
  // OMB's columns: the estimate for the year under way, and the proposal for the year the Budget is for.
  const publication = `OMB, Historical Tables, Budget for Fiscal Year ${R.edition}`;
  for (const r of [...q.rows, ...q.totals]) for (const [k, fy] of [[0, R.estimate_year], [2, R.request_year]]) {
    const src = textOf(r.cells[k].sheet.src);
    if (!src.includes(publication)) problems.push(`${r.label}, column ${k + 1}: the source does not name ${publication}: ${src}`);
    if (!src.includes(`fiscal year ${fy}`) && !src.includes(`“${fy} estimate”`)) problems.push(`${r.label}, column ${k + 1}: the source does not name fiscal year ${fy}: ${src}`);
  }
  none(problems, 'the words of the request');
});

// ---- Real terms and per person ------------------------------------------------------------------------------------

test('in real terms and per person no projection is drawn on the charts of the gap, the debt and interest, and each says CBO\'s projections are shown in dollars and as a share of GDP only; the outlook falls back to dollars and says so', { skip: SKIP }, () => {
  const problems = [];
  for (const mode of MODES.filter((m) => !PROJECTED_MODES.includes(m))) {
    for (const { name, m } of chartsIn(mode).filter((x) => !x.m.id?.startsWith('outlook'))) {
      if (projectedRows(m).length) problems.push(`${name}, ${mode}: a projection is drawn`);
      if (m.seams.some((s) => s.band)) problems.push(`${name}, ${mode}: the change to a projection is marked`);
      if (!m.caption.includes(NOT_CONVERTED)) problems.push(`${name}, ${mode}: the caption does not say why: ${m.caption}`);
    }
    const o = outlookView(index, Pr, R, H, year, mode, P);
    const kept = o.tags.find((t) => t.rule === 'kept');
    if (!kept || kept.words !== 'In dollars' || !bodyText(kept.body).startsWith(NOT_CONVERTED) || o.tags.length !== 1) problems.push(`the outlook, ${mode}: its tags are ${JSON.stringify(o.tags)}`);
    // The outlook's charts are as in dollars, projection and all.
    const d = outlookView(index, Pr, R, H, year, 'dollars', null);
    if (JSON.stringify(o.charts.map((c) => [c.mode, c.points])) !== JSON.stringify(d.charts.map((c) => [c.mode, c.points]))) problems.push(`the outlook, ${mode}: its charts are not in dollars`);
    if (historyModel(index, H, year, mode, P, '2015', Pr).past.length) problems.push(`the gap, ${mode}: past projections are given under a chart without them`);
    if (gapTail(index, Pr, mode)?.off !== NOT_CONVERTED || seriesTail(Pr, 'debt_public', mode, last)?.off !== NOT_CONVERTED) problems.push(`${mode}: a tail is given`);
  }
  none(problems, 'a projection in real terms or per person');
});

// ---- Made up --------------------------------------------------------------------------------------------------------

/** A made-up index: three finished years and one in progress, and a year file to go with it. */
const madeIndex = { fiscal_years: [2023, 2024, 2025, 2026].map((fy) => ({ fiscal_year: fy, complete: fy < 2026, record_date: `${fy}-09-30`, period: `October ${fy - 1} to September ${fy}`, receipts: 5e12, outlays: 7e12, balance: -2e12, debt: 36e12 + fy * 1e9, debt_date: `${fy}-09-30` })) };
const madeYear = { fiscal_year: 2025, complete: true, figures: { 'debt.total': { prior: 35e12 } } };
/** A made-up projections.json: one vintage whose first year is `first`, projecting `n` years, with shares for the years `shares` lists of each series. */
function madeUp({ first = 2024, n = 6, shares = {}, track = [] } = {}) {
  const fys = Array.from({ length: n }, (_, i) => first + 1 + i);
  const series = (key, variable, f) => ({ [key]: { variable, unit: 'dollars', values: fys.map((fy) => ({ fiscal_year: fy, value: f(fy) * 1e9, text: String(f(fy)) })) }, [`${key}_share`]: { variable: `${variable}_gdp_share`, unit: 'percent of GDP', values: (shares[key] ?? fys).map((fy) => ({ fiscal_year: fy, value: f(fy) / 300, text: String(f(fy) / 300) })) } });
  return {
    publisher: 'Congressional Budget Office', dataset: '10-Year Budget Projections', repository: 'US-CBO/cbo-data', commit: 'abcdef0123456789', newest: '2031-02', assumption: 'Assumes the laws in place when the projection was made do not change.',
    vintages: [{ vintage: '2031-02', label: 'February 2031', first_year: first, url: 'https://example.invalid/abcdef0123456789/cbo.csv', raw_path: 'data/raw/made-up/cbo.json',
      series: { ...series('receipts', 'proj_rev_total', (fy) => 5000 + fy), ...series('outlays', 'proj_outlays_total', (fy) => 7000 + fy), ...series('balance', 'proj_deficit_total', (fy) => -2000), ...series('net_interest', 'proj_outlays_net_interest', (fy) => 1000 + fy), ...series('debt_public', 'proj_debt_held_by_public', (fy) => 30000 + fy) } }],
    track_record: track,
  };
}

test('made-up: the projection starts after the newest finished year even where CBO projects earlier ones; a year in progress is not projected over; without projections, or with none after the newest finished year, nothing changes', () => {
  const Q = madeUp({ first: 2023, n: 6 }); // CBO projects 2024 to 2029; 2025 is the newest finished year
  const T = historyModel(madeIndex, null, madeYear, 'dollars', null, '2015', Q);
  assert.deepEqual(T.rows.map((r) => [r.fiscal_year, T.projected(T.rows.indexOf(r))]), [[2023, false], [2024, false], [2025, false], [2026, true], [2027, true], [2028, true], [2029, true]]);
  assert.deepEqual(T.seams.map((s) => s.at), [[2025, 2026]]);
  assert.ok(T.caption.includes('After 2025, the dashed lines on the shaded band are CBO\'s projection of February 2031, to 2029'), T.caption);
  assert.deepEqual(T.tip(3).slice(0, 2), [projectedWords(Q.vintages[0]), '2026: gap $2.00T']);
  // The labels at the end of the lines are CBO's last year, and say so.
  assert.deepEqual([T.ends.out, T.ends.in, T.ends.outAt, T.ends.inAt], [[`Out ${money((7000 + 2029) * 1e9)}`, 'CBO'], [`In ${money((5000 + 2029) * 1e9)}`, 'CBO'], 6, 6]);
  // Without projections, or with nothing after the newest finished year: the chart as it was.
  const plain = historyModel(madeIndex, null, madeYear, 'dollars', null, '2015');
  for (const Q2 of [null, madeUp({ first: 2020, n: 5 })]) {
    const U = historyModel(madeIndex, null, madeYear, 'dollars', null, '2015', Q2);
    assert.deepEqual([U.rows, U.points, U.caption, U.ends, U.seams, U.past], [plain.rows, plain.points, plain.caption, plain.ends, plain.seams, []]);
  }
  assert.equal(outlookView(madeIndex, null, null, null, madeYear, 'dollars', null), null);
  assert.equal(gapTail(madeIndex, madeUp({ first: 2020, n: 5 }), 'dollars'), null);
});

test('made-up: shares CBO gives for some years only: the lines stop where they do, the sentence names the years, and a projected year without a share is in dollars in its tooltip and pop-up and says why', () => {
  const Q = madeUp({ first: 2025, n: 5, shares: { receipts: [2026], balance: [2026], net_interest: [] } });
  const T = historyModel(madeIndex, null, madeYear, 'share', null, '2015', Q);
  // P is null, so no year of the chart's own converts; the projection is CBO's shares alone.
  const proj = projectedRows(T);
  assert.deepEqual(proj.map((i) => [T.rows[i].fiscal_year, T.points[i].receipts !== null, T.points[i].outlays !== null]), [[2026, true, true], [2027, false, true], [2028, false, true], [2029, false, true], [2030, false, true]]);
  assert.ok(T.caption.includes("CBO's projections of February 2031 give money in as a share of GDP only for 2026, so the line stops where they do."), T.caption);
  assert.ok(T.tip(proj[1])[1].startsWith('2027: no share of GDP for the gap'), T.tip(proj[1])[1]);
  assert.match(T.sheet(proj[1]).conv.reason, /give no share of GDP for the gap in 2027\. Shown in dollars\.$/);
  // A series with no share at all: no projection drawn, and the sentence says so.
  const I = seriesTail(Q, 'net_interest', 'share', 2025);
  assert.deepEqual(I, { off: "CBO's projections of February 2031 give no share of GDP for interest on the debt after 2025." });
  const D = seriesTail(Q, 'balance', 'share', 2025, { sign: -1 });
  assert.deepEqual(D.points, [2000 / 300 / 100, null, null, null, null]);
  assert.ok(D.caption.includes('give the deficit as a share of GDP only for 2026'), D.caption);
});

test('made-up: past projections are compared only for finished years, with Treasury\'s figure and its label; in full where both would print alike', () => {
  const track = [
    { vintage: '2031-02', label: 'February 2031', fiscal_year: 2025, series: 'debt_public', projected: 30172402105000, projected_text: '30172.402105', actual: 30172402105220.94, actual_from: { figure_id: 'debt.public_budget', file: 'fiscal-years/2025.json', label: "Debt held by the public, as the budget measures it, Treasury's statement of 2025-09-30" } },
    { vintage: '2031-02', label: 'February 2031', fiscal_year: 2026, series: 'balance', projected: -1.9e12, projected_text: '-1900', actual: -2e12, actual_from: { figure_id: 'balance', file: 'fiscal-years/2026.json', label: "Surplus or deficit, Treasury's statement of 2026-09-30" } },
  ];
  const Q = madeUp({ first: 2024, n: 6, track });
  const s = trackRecord(madeIndex, Q);
  assert.deepEqual(s.map((x) => x.fiscal_year), [2025], 'a year in progress is compared');
  assert.equal(textOf(s[0].parts), "CBO projected debt owed outside the government of $30,172,402,105,000.00 for 2025 (February 2031). Treasury's figure: $30,172,402,105,220.94 (debt held by the public, as the budget measures it, Treasury's statement of September 30, 2025).");
  // Without the year's own file, Treasury's pop-up still says where its amount is published.
  const sheet = s[0].parts.find((p) => p?.load).sheet(null);
  assert.equal(sheet.value, track[0].actual);
  assert.match(textOf(sheet.src), /^Exactly \$30,172,402,105,220\.94 · U\.S\. Treasury, Monthly Treasury Statement, fiscal year 2025/);
  // The ring of the outlook's debt chart is drawn at what CBO projected for that finished year.
  const H2 = { years: [2023, 2024, 2025].map((fy) => ({ fiscal_year: fy, drawn_from: 'treasury', debt_public_budget: 29e12 + fy, net_interest: 9e11 })) };
  const debt = outlookView(madeIndex, Q, null, H2, madeYear, 'dollars', null).charts.find((c) => c.key === 'debt_public');
  assert.deepEqual(debt.rings.map((r) => [r.fiscal_year, r.value]), [[2025, 30000e9 + 2025e9]]);
});

test('made-up: the lead gives the last year CBO projects, the deficit in dollars and debt as CBO\'s share of GDP, or in dollars where CBO gives no share', () => {
  const Q = madeUp({ first: 2025, n: 4 });
  assert.equal(textOf(outlookLead(madeIndex, Q)), `If today's laws do not change, CBO projects a deficit of $2.00T in 2029 and debt owed outside the government of ${gdpShare((30000 + 2029) / 300 / 100)} of GDP (February 2031). These are projections, not money spent.`);
  const R2 = madeUp({ first: 2025, n: 4, shares: { debt_public: [] } });
  assert.equal(textOf(outlookLead(madeIndex, R2)), `If today's laws do not change, CBO projects a deficit of $2.00T in 2029 and debt owed outside the government of ${money((30000 + 2029) * 1e9)} (February 2031). These are projections, not money spent.`);
  assert.ok(outlookLead(madeIndex, Q).filter((p) => typeof p !== 'string').every((p) => BEGINS.test(p.sheet.banner)));
});

test('the lead of the saved data: the deficit of CBO\'s last projected year, and its debt as CBO\'s share of GDP where CBO gives one, each a pop-up of CBO\'s published amount', { skip: SKIP }, () => {
  const v = vintageOf(Pr), lead = outlookLead(index, Pr), amounts = lead.filter((p) => typeof p !== 'string');
  const bal = v.series.balance.values.at(-1), debt = v.series.debt_public.values.at(-1), share = v.series.debt_public_share.values.find((x) => x.fiscal_year === debt.fiscal_year);
  assert.equal(amounts[0].text, money(Math.abs(bal.value)));
  assert.equal(amounts[1].text, share ? `${gdpShare(share.value / 100)} of GDP` : money(debt.value));
  assert.ok(textOf(lead).includes(`in ${bal.fiscal_year}`) && textOf(lead).endsWith(`(${v.label}). These are projections, not money spent.`), textOf(lead));
  assert.equal(cents(amounts[1].sheet.value), cents(debt.value));
});

// ---- The Outlook tab, in view -----------------------------------------------------------------------------------------

test('the two tiles: each headed as CBO\'s projection, not money spent, giving the deficit and debt held by the public in CBO\'s last projected year, each a pop-up of CBO\'s published amount; the lead, behind the ⓘ of the line under them, gives the same amounts', { skip: SKIP }, () => {
  const v = vintageOf(Pr), m = outlookView(index, Pr, R, H, year, 'dollars', null), bal = v.series.balance.values.at(-1), debt = v.series.debt_public.values.at(-1);
  const share = v.series.debt_public_share.values.find((x) => x.fiscal_year === debt.fiscal_year);
  assert.deepEqual(m.tiles.map((t) => [t.key, t.head, textOf(t.words)]), [
    ['deficit', 'CBO projection · not money spent', `${bal.value < 0 ? 'Deficit' : 'Surplus'} in ${bal.fiscal_year}: ${money(Math.abs(bal.value))}`],
    ['debt', 'CBO projection · not money spent', `Debt held by the public, ${debt.fiscal_year}: ${share ? `${gdpShare(share.value / 100)} of GDP` : money(debt.value)}`],
  ]);
  for (const t of m.tiles) { const [a] = t.words.filter((p) => typeof p !== 'string'); assert.match(a.sheet.banner, BEGINS); }
  assert.equal(m.vintage, `${v.label}, if today's laws do not change`);
  assert.equal(m.lead, textOf(outlookLead(index, Pr)));
  for (const t of m.tiles) assert.ok(m.lead.includes(t.words.find((p) => typeof p !== 'string').text), `the lead does not give ${textOf(t.words)}`);
  // The same tiles in every way of showing amounts: they give CBO's own figures.
  for (const mode of MODES) assert.deepEqual(outlookView(index, Pr, R, H, year, mode, shown(mode)).tiles.map((t) => textOf(t.words)), m.tiles.map((t) => textOf(t.words)), mode);
});

test('the tags of the way amounts are shown: as a share of GDP, CBO\'s GDP beside BEA\'s; in real terms and per person, "In dollars" and why; none in dollars. The switch\'s ⓘ says why two ways cannot be pressed', () => {
  assert.deepEqual(outlookModeTags('dollars'), []);
  const [s1] = outlookModeTags('share');
  assert.deepEqual([s1.rule, s1.words, s1.names, checkTag(s1)], ['measure', "CBO's GDP · BEA's GDP", ["CBO's GDP", "BEA's GDP"], '']);
  assert.match(bodyText(s1.body), /shares of its own projection of GDP, and Treasury's figures divided by BEA's GDP/);
  for (const mode of ['real', 'per_person']) { const [k] = outlookModeTags(mode); assert.deepEqual([k.rule, k.words, checkTag(k)], ['kept', 'In dollars', '']); assert.ok(bodyText(k.body).startsWith(NOT_CONVERTED)); }
  assert.ok(SWITCH_NOTE.startsWith(NOT_CONVERTED));
  assert.deepEqual(PROJECTED_MODES, ['dollars', 'share']);
});

test('the legend of the three charts: Treasury\'s line, CBO\'s dashed projection "not money spent" where one is drawn, the ring where there is one; behind its ⓘ the words it replaces, \'A ring\' among them', { skip: SKIP }, () => {
  for (const mode of MODES) {
    const m = outlookView(index, Pr, R, H, year, mode, shown(mode)), dashed = m.charts.some((c) => c.tail), rings = m.charts.some((c) => c.rings.length);
    assert.deepEqual(m.legend.items.map((x) => [x.kind, x.label]), [['solid', 'Treasury'], ...(dashed ? [['dashed', 'CBO projection (not money spent)']] : []), ...(rings ? [['ring', 'earlier CBO projection']] : [])], mode);
    assert.equal(m.legend.words.includes('A ring: what an earlier CBO projection gave'), rings, mode);
    assert.equal(m.legend.words.includes('not money spent'), dashed, mode);
  }
});

test('the small charts: behind each ⓘ where its amounts come from (true of the Outlook tab), and nothing it does not draw only there: years not drawn and no projection are tags in view, with their reasons behind them', { skip: SKIP }, () => {
  const problems = [];
  for (const mode of MODES) for (const c of outlookView(index, Pr, R, H, year, mode, shown(mode)).charts) {
    const where = `${c.title} ${mode}`;
    if (/top of the page/.test(c.background)) problems.push(`${where}: “${c.background}”`);
    if (/not drawn|only for|no share of GDP|stops where/.test(c.background)) problems.push(`${where}: a caveat only behind the ⓘ: ${c.background}`);
    for (const t of c.tags) if (checkTag(t)) problems.push(`${where}: ${checkTag(t)}`);
    const unshared = c.rows.filter((r, i) => c.projected(i) && c.points[i] === null).map((r) => r.fiscal_year);
    const left = c.rows.filter((r, i) => !c.projected(i) && c.points[i] === null).map((r) => r.fiscal_year);
    const covered = (fy) => c.tags.some((t) => t.rule === 'absent' && t.words.replace(/ not drawn$/, '').split(', ').some((w) => { const [a, b = a] = w.split('–').map(Number); return fy >= a && fy <= b; }));
    for (const fy of [...unshared, ...left]) if (!covered(fy)) problems.push(`${where}: ${fy} is not drawn and no tag says so: ${JSON.stringify(c.tags.map((t) => t.words))}`);
  }
  none(problems, 'the small charts');
  // Made up: CBO gives the deficit as a share for its first year only, and nothing converts Treasury's years.
  const Q = madeUp({ first: 2025, n: 5, shares: { balance: [2026] } });
  const H2 = { years: [2023, 2024, 2025].map((fy) => ({ fiscal_year: fy, drawn_from: 'treasury', debt_public_budget: 29e12 + fy, net_interest: 9e11 })) };
  const d = outlookView(madeIndex, Q, null, H2, madeYear, 'share', null).charts.find((c) => c.key === 'balance');
  assert.deepEqual(d.tags.map((t) => [t.rule, t.words]), [['absent', '2023–2025 not drawn'], ['absent', '2027–2030 not drawn']]);
  assert.match(bodyText(d.tags[1].body), /give the deficit as a share of GDP only for 2026, so the line stops where they do\./);
  assert.match(bodyText(d.tags[0].body), /^2023 is not drawn: /);
});

test('the grid of past projections: a column per vintage\'s first year, finished years only, a row per series; each cell CBO\'s projection and Treasury\'s figure, each opening its own pop-up; both in full where they would print alike; behind its tag, that a projection is not money spent', { skip: SKIP }, () => {
  const g = pastGrid(index, Pr), problems = [];
  assert.ok(g, 'no past projection is compared');
  const done = Pr.track_record.filter((t) => t.fiscal_year <= last && ['balance', 'debt_public', 'net_interest'].includes(t.series));
  assert.deepEqual(g.columns.map((c) => [c.vintage, c.fiscal_year]), [...new Map(done.map((t) => [t.vintage, [t.vintage, t.fiscal_year]])).values()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])));
  assert.deepEqual(g.rows.map((r) => r.label), ['Deficit', 'Debt held by the public', 'Interest on the debt'].filter((l, k) => done.some((t) => t.series === ['balance', 'debt_public', 'net_interest'][k])));
  for (const r of g.rows) r.cells.forEach((c, k) => {
    const col = g.columns[k], t = done.find((x) => x.series === r.key && x.vintage === col.vintage), where = `${r.label} ${col.head}`;
    if (!t) { if (c) problems.push(`${where}: a cell without a projection`); return; }
    const sign = r.key === 'balance' ? -1 : 1, p = sign * t.projected, a = sign * t.actual, show = money(p) === money(a) && cents(p) !== cents(a) ? exact : money;
    if (c.cbo.text !== show(p) || c.treasury.text !== show(a)) problems.push(`${where}: CBO ${c.cbo.text}, Treasury ${c.treasury.text}`);
    const file = yearFile(t.fiscal_year), cs = c.cbo.sheet(file), ts = c.treasury.sheet(file), f = file.figures[t.actual_from.figure_id];
    if (!BEGINS.test(cs.banner ?? '') || !textOf(cs.src).includes("Treasury's figure: Exactly")) problems.push(`${where}: CBO's pop-up begins “${cs.banner}”`);
    if (cents(ts.value) !== cents(f.value) || !hrefsOf(ts.src).includes(f.verify_url) || ts.banner) problems.push(`${where}: Treasury's pop-up is not its figure with its row`);
    if (!(t.fiscal_year <= last)) problems.push(`${where}: a year not finished`);
  });
  none(problems, 'the grid of past projections');
  assert.deepEqual([g.tag.rule, g.tag.words, checkTag(g.tag)], ['projection', 'CBO projection · not money spent', '']);
  assert.ok(g.background.startsWith('Each column is the first year a CBO baseline projected, now finished'));
  // Made up: a year in progress is not a column; two amounts that would print alike are both in full; a vintage without a series leaves its cell empty.
  const track = [
    { vintage: '2031-02', label: 'February 2031', fiscal_year: 2025, series: 'debt_public', projected: 30172402105000, projected_text: '30172.402105', actual: 30172402105220.94, actual_from: { figure_id: 'debt.public_budget', file: 'fiscal-years/2025.json', label: "Debt held by the public, as the budget measures it, Treasury's statement of 2025-09-30" } },
    { vintage: '2030-06', label: 'June 2030', fiscal_year: 2024, series: 'balance', projected: -1.9e12, projected_text: '-1900', actual: -2e12, actual_from: { figure_id: 'balance_latest', file: 'fiscal-years/2024.json', label: "Surplus or deficit, as last revised, Treasury's statement of 2025-09-30" } },
    { vintage: '2032-01', label: 'January 2032', fiscal_year: 2026, series: 'balance', projected: -1.9e12, projected_text: '-1900', actual: -2e12, actual_from: { figure_id: 'balance', file: 'fiscal-years/2026.json', label: "Surplus or deficit, Treasury's statement of 2026-09-30" } },
  ];
  const made = pastGrid(madeIndex, madeUp({ first: 2024, n: 6, track }));
  assert.deepEqual(made.columns.map((c) => c.head), ['2024 (Jun 2030)', '2025 (Feb 2031)']);
  assert.deepEqual(made.rows.map((r) => [r.label, r.cells.map((c) => (c ? [c.cbo.text, c.treasury.text] : null))]), [['Deficit', [['$1.90T', '$2.00T'], null]], ['Debt held by the public', [null, ['$30,172,402,105,000.00', '$30,172,402,105,220.94']]]]);
  assert.equal(pastGrid(madeIndex, madeUp({ first: 2024, n: 6, track: [] })), null);
});

test('the request in view: under its heading the tag "A proposal, not law and not money spent", the President\'s request a proposal to Congress behind it; columns headed by symbol, whose figure and year, and one shorter row of them on a phone; purposes that miss the total are a tag in dollars', { skip: !R && 'no request.json is saved' }, () => {
  const q = requestView(R), est = R.estimate_year, req = R.request_year;
  assert.deepEqual([q.tags[0].rule, q.tags[0].words, checkTag(q.tags[0])], ['request', 'A proposal, not law and not money spent', '']);
  assert.match(bodyText(q.tags[0].body), /proposal to Congress, not law and not money spent/);
  assert.deepEqual(q.heads, ['Purpose', `○ OMB's estimate, ${est}`, `● Spent, ${est} (Treasury)`, `◌ Requested, ${req}`]);
  assert.deepEqual(q.totalHeads, ['The whole budget', `○ OMB's estimate, ${est}`, `● Treasury, ${est}`, `◌ Proposed, ${req}`]);
  assert.deepEqual([q.phone, q.totalPhone], [[`○ OMB est. ${est}`, `● Spent ${est} (Treasury)`, `◌ Req. ${req}`], [`○ OMB est. ${est}`, `● Treasury ${est}`, `◌ Prop. ${req}`]]);
  assert.match(q.background, /calculated by OpenGov from its total receipts and total outlays/);
  for (const t of q.tags) assert.equal(checkTag(t), '', t.words);
  // Made up: a purpose a million dollars short of the total is a tag in view, its sentence behind it.
  const m = JSON.parse(JSON.stringify(R));
  m.functions[0].estimate.value -= 1e6;
  const made = requestView(m), gap = made.tags.find((t) => t.rule === 'gap');
  assert.deepEqual([gap.words, checkTag(gap)], [`Purposes ≠ total outlays by $1.00M (OMB's estimate, ${est})`, '']);
  assert.match(bodyText(gap.body), new RegExp(`^The purposes add up to \\S+ in OMB's estimates for ${est}, \\$1\\.00M less than total outlays`));
  assert.ok(!/The purposes add up/.test(made.background), 'the gap only behind the ⓘ');
});

test('every tag the Outlook tab draws, in every way of showing amounts, keeps its rule and has a note; "not money spent" or "not law and not money spent" is in view wherever a projection or the request is', { skip: SKIP }, () => {
  const problems = [];
  for (const mode of MODES) {
    const m = outlookView(index, Pr, R, H, year, mode, shown(mode));
    for (const [id, t] of tagsIn(m)) { const bad = checkTag(t); if (bad) problems.push(`${mode} ${id}: ${bad}`); if (!bodyText(t.body).trim()) problems.push(`${mode} ${id}: no note`); }
    if (m.tiles?.some((t) => !t.head.includes('not money spent'))) problems.push(`${mode}: a tile without "not money spent"`);
    if (m.charts.some((c) => c.tail) && !m.legend.items.some((x) => x.label.includes('not money spent'))) problems.push(`${mode}: projections drawn and the legend does not say "not money spent"`);
    if (m.past && !m.past.tag.words.includes('not money spent')) problems.push(`${mode}: the grid's tag`);
    if (m.request && !m.request.tags.some((t) => t.words.includes('not law and not money spent'))) problems.push(`${mode}: the request's tag`);
  }
  none(problems, 'the tags of the Outlook tab');
});
