// Who held office (spec §4.4 of the navigation spec), without drawing: an option of Over time (`gov=1`) that puts three
// ribbons over the first panel, one segment a presidential term, a Senate majority period and a Congress's House, as
// data/export/charts/terms.json gives them (src/terms.mjs reads the House Historian's, the Senate Historical Office's and
// NARA's pages). The segments run from the file's first day (4 March 1933) to the day the data last changed at most, and
// stop where CBO's band starts, so a projected year is never put under a president. Party is a letter on every segment
// wide enough for one and a fill that is not a colour (D solid, R hatched, any other party or none unfilled with a dashed
// edge); no line runs through the panels. Here: the segments, their words by width, the tooltip, the pop-ups (each row as
// printed, with its request, and where OpenGov split a term or worked out a majority), the words of the slider and the
// values pinned, and the tags (who held office is not who caused the change; a term's first fiscal year began under the
// one before, worked out per term with periodBounds; nothing before 1933).
// Pure, like web/charts-views.js, which calls it (chartsModel, chartGeometry, the tags); web/charts-page.js draws it.
// Also the By president view (spec §4.5, `by=president`): each term a line, the change since the last full month (or
// quarter) before it began, in percent or in percentage points, each with its pop-up, chips, tags and suggestion. Its model
// has chartsModel's shape plus `x` (months across), as Year by year's has (web/charts-by.js), and web/charts-views.js draws
// it (chartGeometry, tipAt, tableOf, csvOf and zoomRange read `model.x`). It imports web/charts-views.js and
// web/charts-by.js back: none of the three uses another's bindings until a function is called.

import { h, day } from './lib.js';
import { link, saved, tagOf } from './views.js';
import { periodBounds } from './route.js';
import { textWidth } from './chart-draw.js';
import { selectionOf, defsOf, valueText, periodWords, periodChip, requestText, sourceWords, inputSource, xWords, inputWords, publishedWords, gapFacts, MAX_SERIES } from './charts-views.js';
import { STYLES, MARKS, monthsAfter } from './charts-by.js';

const dayOf = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** A day as the timing note writes it: "1 October 2020". */
const dmy = (iso) => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };

/** The three rows, top to bottom, with their names in the left margin, and on a phone their shorter names. */
export const ROWS = [
  { key: 'president', name: 'President', short: 'Pres.' },
  { key: 'senate', name: 'Senate', short: 'Sen.' },
  { key: 'house', name: 'House', short: 'House' },
];
/** A row's height (12 pixels, 10 on a phone), the gap between two rows, the size of the words in them, and the room under the last row. */
export const RIBBON = { height: 12, phone: 10, gap: 2, size: 10, phoneSize: 9, below: 8 };
/** What the three rows take over the first panel: their heights, the two gaps and the room under them. */
export const ribbonBlock = (narrow) => 3 * (narrow ? RIBBON.phone : RIBBON.height) + 2 * RIBBON.gap + RIBBON.below;
/** A segment at least this many pixels wide carries its party letter. */
export const LETTER_FROM = 10;

const PARTY = { D: 'Democratic', R: 'Republican' };
/** A party's letter (D, R), or a dash where no party holds the office or the majority. */
const letterOf = (party) => (party ? String(party).charAt(0).toUpperCase() : '–');
/** How a segment is filled: D solid, R hatched, any other party or none unfilled (with a dashed edge). Never a colour. */
export const fillOf = (party) => (party === 'D' ? 'solid' : party === 'R' ? 'hatch' : 'none');
/** "111th", "101st", "102nd", "103rd", "112th". */
export const ordinal = (n) => { const t = n % 100, u = n % 10; return `${n}${t >= 11 && t <= 13 ? 'th' : u === 1 ? 'st' : u === 2 ? 'nd' : u === 3 ? 'rd' : 'th'}`; };

/**
 * The ribbons of `T` (terms.json) over a chart whose days run from `d0` to `d1`, clipped to the file's first day (`from`)
 * and to `end`, the day the data last changed or where CBO's band starts, whichever is first. Returns { T, from, r0, r1,
 * rows, drawn }: the span drawn (r0 to r1, days) and each row (ROWS) with its segments in order, each { key, row, item
 * (the file's entry), president (a term's), party, party_name, letter, fill, start, end (the entry's own days, end
 * Infinity while it runs), x0, x1 (clipped) }. Null without a file.
 */
export function govOf(T, { d0, d1, end = Infinity }) {
  if (!T) return null;
  const from = dayOf(T.from ?? T.terms?.[0]?.start ?? '1933-03-04'), r0 = Math.max(d0, from), r1 = Math.min(d1, end);
  const pres = new Map((T.presidents ?? []).map((p) => [p.id, p]));
  const span = (x) => ({ start: dayOf(x.start), end: x.end ? dayOf(x.end) : Infinity });
  const entries = {
    president: (T.terms ?? []).map((t) => { const p = pres.get(t.president) ?? null; return { key: t.id, item: t, president: p, party: t.party ?? p?.party ?? null, party_name: t.party_name ?? p?.party_name ?? null, ...span(t) }; }),
    senate: (T.senate ?? []).map((x) => ({ key: `senate-${x.congress}-${x.start}`, item: x, party: x.party ?? null, party_name: x.party_name ?? PARTY[x.party] ?? null, ...span(x) })),
    house: (T.house ?? []).map((x) => ({ key: `house-${x.congress}`, item: x, party: x.party ?? null, party_name: x.party_name ?? PARTY[x.party] ?? null, ...span(x) })),
  };
  const rows = ROWS.map((r) => ({ ...r, segs: r1 > r0 ? entries[r.key].map((x) => ({ ...x, row: r.key, letter: letterOf(x.party), fill: fillOf(x.party), x0: Math.max(x.start, r0), x1: Math.min(x.end, r1) })).filter((x) => x.x1 > x.x0) : [] }));
  return { T, pres, from, r0, r1, rows, drawn: rows.some((r) => r.segs.length > 0) };
}

/**
 * The words in a segment `px` pixels wide (spec §4.4): "Obama · D" on the President's row where it fits, else the party
 * letter where LETTER_FROM pixels do, else nothing. The Senate's and the House's rows carry the letter.
 */
export function segWords(seg, px, size = RIBBON.size) {
  const long = seg.row === 'president' && seg.president ? `${seg.president.short} · ${seg.letter}` : seg.letter;
  if (long !== seg.letter && textWidth(long, size) + 6 <= px) return long;
  return px >= LETTER_FROM ? seg.letter : '';
}

/** A segment's days in words: "Jan 20, 2009 – Jan 20, 2013", or "since Jan 20, 2025" while it runs. */
const daysWords = (x) => (x.end ? `${day(x.start, true)} – ${day(x.end, true)}` : `since ${day(x.start, true)}`);
/** A majority in words: "Democratic majority", or that no party has more than half the seats. */
const majority = (seg) => (seg.party ? `${seg.party_name ?? seg.party} majority` : 'no party with more than half the seats');
/** The segment of a row that holds a moment (a day), or null. */
export const segAt = (row, at) => row?.segs.find((x, i, all) => x.x0 <= at && (at < x.x1 || (i === all.length - 1 && at <= x.x1))) ?? null;
/** The segment of each row at a moment: [president, senate, house], each or null. */
export const officeAt = (gov, at) => (gov?.drawn ? gov.rows.map((r) => segAt(r, at)) : [null, null, null]);

/**
 * A segment's line of the tooltip (spec §4.4): "President: Barack Obama (D) · Jan 20, 2009 – Jan 20, 2013", "Senate:
 * Democratic majority · Jan 3, 2009 – Jan 3, 2011", "House: Democratic majority · 111th Congress".
 */
export function segLine(seg) {
  if (seg.row === 'president') return `President: ${seg.president?.name ?? seg.key} (${seg.letter}) · ${daysWords(seg.item)}`;
  if (seg.row === 'senate') return `Senate: ${majority(seg).replace(/^n/, 'N')} · ${daysWords(seg.item)}`;
  return `House: ${majority(seg).replace(/^n/, 'N')} · ${ordinal(seg.item.congress)} Congress`;
}
/** The tooltip over the ribbons at a moment: each row's line, the row under the pointer marked (`near`). */
export const officeTip = (gov, at, row = null) => officeAt(gov, at).filter(Boolean).map((seg) => ({ row: seg.row, text: segLine(seg), near: seg.row === row, seg }));

/**
 * The segments of each row over the days a value is of (`span`: [a, b), its period's first day and the day after its
 * last; or a day alone, a === b, or a number): every holder during a period (a fiscal year can span two Congresses and
 * two presidents), the one in office on a day. [president[], senate[], house[]].
 */
export function officeOver(gov, span) {
  const [a, b] = Array.isArray(span) ? span : [span, span];
  if (!gov?.drawn) return [[], [], []];
  return gov.rows.map((r) => (b > a ? r.segs.filter((x) => x.x0 < b && x.x1 > a) : [segAt(r, a)].filter(Boolean)));
}
/** Words in order, each once where it follows itself: "Trump (R) then Biden (D)", "R then D". */
const then = (ws) => ws.filter((w, i) => i === 0 || w !== ws[i - 1]).join(' then ');
/**
 * The slider's words for the days a value is of (spec §4.4, officeOver): "President Obama (D), Senate D, House R", or
 * where a holder changed during them, "President Trump (R) then Biden (D), Senate R then D"; null outside the ribbons.
 */
export function officeWords(gov, span) {
  const [p, s, hs] = officeOver(gov, span);
  if (!p.length && !s.length && !hs.length) return null;
  return [p.length ? `President ${then(p.map((x) => `${x.president?.short ?? x.key} (${x.letter})`))}` : null, s.length ? `Senate ${then(s.map((x) => x.party ?? 'none'))}` : null, hs.length ? `House ${then(hs.map((x) => x.party ?? 'none'))}` : null].filter(Boolean).join(', ');
}
/**
 * The rows of the values pinned (spec §4.4), for the days the values are of (officeOver): { row, name, parts } each,
 * a part { text, period, seg } a holder during them, a button that opens its segment's pop-up.
 */
export function officeRows(gov, span) {
  return officeOver(gov, span).filter((segs) => segs.length).map((segs) => ({
    row: segs[0].row, name: ROWS.find((r) => r.key === segs[0].row).name,
    parts: segs.map((seg) => ({ seg, text: seg.row === 'president' ? `${seg.president?.name ?? seg.key} (${seg.letter})` : majority(seg).replace(/^n/, 'N'), period: seg.row === 'house' ? `${ordinal(seg.item.congress)} Congress` : daysWords(seg.item) })),
  }));
}

// ---- The pop-ups ------------------------------------------------------------------------------------------------

const quoted = (s) => `“${s}”`;
/** A source of who held office, as a line of a pop-up: who and which page, the rows as printed, its page, the saved file and the request that returns it. */
function sourceLine(T, key, { lead = '', rows = [], notes = [], url, raw_path, at = '' }) {
  const src = T.sources?.[key] ?? {};
  return h('span', { class: 'line' }, `${lead}${src.publisher ?? key}, ${src.title ?? key}${at}, as printed: ${rows.map(quoted).join('; ')}`, ...notes.map((n) => ` ${quoted(n)}`), ' · ',
    link(url, "the publisher's page ↗"), ' · ', saved(raw_path, 'the saved file ↗'), ` · GET ${url}`);
}
/** Where a party row is from: NARA's page of the election, or the Senate's page of the Vice Presidents (a president by succession). */
const partyLine = (T, pf) => sourceLine(T, pf.source, { lead: 'Party: ', rows: [pf.row], url: pf.url, raw_path: pf.raw_path, at: pf.source === 'nara_electoral' ? `, ${/(\d{4})\/?$/.exec(pf.url)?.[1] ?? ''}`.replace(/, $/, '') : '' });

/**
 * A segment's pop-up (spec §4.4), for the page's openSheet: on the President's row, the name, party and the term's days,
 * the House Historian's rows as printed, the party row (NARA's election page, or the Senate's page of the Vice
 * Presidents for a president by succession), each with its request and saved file, and where OpenGov split a
 * presidency into terms; on the Senate's, the majority, its days and each interval and footnote as printed; on the
 * House's, the Congress, the seats as first elected and the majority OpenGov worked out from them.
 */
export function officeSheet(gov, seg) {
  const T = gov.T, x = seg.item, color = 'var(--muted)';
  if (seg.row === 'president') {
    const p = seg.president ?? {}, dates = p.dates ?? {}, pf = x.party_from ?? p.party_from ?? null;
    return {
      label: `President · ${daysWords(x)}`, color, value: null, amountText: `${p.name ?? seg.key} (${seg.letter})`,
      chips: [seg.party_name, x.by === 'succession' ? 'By succession' : x.election ? `Elected in ${x.election}` : null, x.split ? 'Term split by OpenGov' : null].filter(Boolean),
      desc: `${p.name ?? seg.key}, ${seg.party_name ?? 'no party'}, from ${day(x.start)}${x.end ? ` to ${day(x.end)}` : ''}.${x.split ? ` ${x.split}.` : ''}`,
      src: [
        sourceLine(T, dates.source ?? 'house_presidents', { lead: 'Dates: ', rows: dates.rows?.length ? dates.rows : [dates.row].filter(Boolean), notes: dates.footnote ? [dates.footnote] : [], url: dates.url, raw_path: dates.raw_path }),
        ...(pf ? [partyLine(T, pf)] : []),
      ],
    };
  }
  if (seg.row === 'senate') {
    return {
      label: `Senate · ${daysWords(x)}`, color, value: null, amountText: majority(seg).replace(/^n/, 'N'),
      chips: [`${ordinal(x.congress)} Congress`, daysWords(x)],
      desc: 'OpenGov takes the majority from the party the page lists first in each interval. Each period runs to the start of the next, so a majority carries over a recess.',
      src: [sourceLine(T, 'senate_party_division', { rows: x.rows ?? [], notes: x.notes ?? [], url: x.url, raw_path: x.raw_path, at: `, the ${ordinal(x.congress)} Congress` })],
    };
  }
  const st = x.seats ?? {};
  return {
    label: `House · ${ordinal(x.congress)} Congress`, color, value: null, amountText: majority(seg).replace(/^n/, 'N'),
    chips: [daysWords(x), 'Calculated by OpenGov'],
    desc: `Seats as first elected: ${st.D ?? '—'} Democratic, ${st.R ?? '—'} Republican and ${st.other ?? '—'} other, of ${st.total ?? '—'}. ${x.calc ?? 'Majority worked out by OpenGov from the seats as first elected'} (House Historian).`,
    src: [sourceLine(T, 'house_party_divisions', { rows: [x.row].filter(Boolean), notes: x.footnotes ?? [], url: x.url, raw_path: x.raw_path })],
  };
}

// ---- The tags ---------------------------------------------------------------------------------------------------

/** The fiscal year that holds a day: { fy, start, end } (periodBounds), or null (July to September 1976 is in none). */
export function fiscalYearOf(iso) {
  const y = Number(iso.slice(0, 4));
  for (const fy of [y, y + 1]) { const b = periodBounds(`FY${fy}`); if (b && b.start <= iso && iso <= b.end) return { fy, ...b }; }
  return null;
}
/**
 * The timing note (spec §4.4), a sentence for each term drawn whose first fiscal year (the one that holds the day it
 * began, by periodBounds: October to September from 1977, July to June before) is in the chart's days from `d0`: "FY2021
 * began on 1 October 2020, under Trump; Biden took office on 20 January 2021." A president's next term says the year began
 * in the term before; the first term of the file, that it began before the president took office.
 */
export function timingNote(gov, d0) {
  const out = [];
  for (const seg of gov?.rows[0].segs ?? []) {
    const t = seg.item, fy = fiscalYearOf(t.start);
    if (!fy || fy.start >= t.start || dayOf(fy.end) + 1 <= d0) continue;
    const who = seg.president?.short ?? seg.key;
    const before = (gov.T.terms ?? []).find((x) => x.start <= fy.start && (!x.end || fy.start < x.end));
    const lead = `FY${fy.fy} began on ${dmy(fy.start)}`;
    if (!before) out.push(`${lead}, before ${who} took office on ${dmy(t.start)}.`);
    else if (before.president === t.president) out.push(`${lead}, in ${who}'s term before the one that began on ${dmy(t.start)}.`);
    else out.push(`${lead}, under ${gov.pres.get(before.president)?.short ?? before.president}; ${who} took office on ${dmy(t.start)}.`);
  }
  return out;
}
/** The words of the tags of §4.4. */
export const OFFICE_TAG = 'Who held office, not who caused the change';
export const TIMING_TAG = 'First fiscal year of each term began under the predecessor';
/** The note of the office tag (spec §4.4). */
export const OFFICE_NOTE = "Congress writes tax and spending laws, and most spending follows laws already in place, such as Social Security, Medicare and interest. The economy, the Federal Reserve and wars move these lines too. Senate majorities are the Senate Historical Office's, interval by interval. House majorities are worked out by OpenGov from the seats as first elected.";

/**
 * The tags of the ribbons (spec §4.4), in the order drawn: who held office, not who caused the change (rule office; with
 * three terms or fewer drawn, how many; where CBO's band cuts the ribbons, that a projected year is under no president);
 * while a fiscal-year series is drawn (`fiscal`), the first fiscal year of each term began under the one before (rule
 * timing, its note from timingNote); and while the chart starts before the file's first day, that nothing before it is
 * drawn (rule absent). `failed`: the file could not be loaded, and the ribbons are not drawn.
 */
export function officeTags(gov, { d0, fiscal = false, cut = false, failed = false } = {}) {
  if (failed) return [tagOf('absent', 'Who held office not drawn', 'The file of who held office could not be loaded. Reload the page to try again.')];
  if (!gov) return [];
  const tags = [], n = gov.rows[0].segs.length;
  if (gov.drawn) {
    tags.push(tagOf('office', OFFICE_TAG, [OFFICE_NOTE, n <= 3 ? `${n} term${n === 1 ? '' : 's'} in view.` : null, cut ? "The ribbons stop where CBO's projection starts: no projected year is put under a president." : null].filter(Boolean).join(' ')));
    const note = fiscal ? timingNote(gov, d0) : [];
    if (note.length) tags.push(tagOf('timing', TIMING_TAG, note.join(' ')));
  }
  if (d0 < gov.from) {
    const first = (gov.T.terms ?? [])[0], p = first ? gov.pres.get(first.president) : null;
    tags.push(tagOf('absent', `Presidents and Congress before ${gov.T.from.slice(0, 4)} not drawn`, `Who held office is drawn from ${dmy(gov.T.from)}${p && first.start === gov.T.from ? `, when ${p.name} took office` : ''}. The chart starts earlier.`));
  }
  return tags;
}

// ---- By president (spec §4.5) -----------------------------------------------------------------------------------------

/** What #ch-empty says where no chosen series suits By president (spec §4.0), and the series it offers to add, each only where the catalog has it with the view. */
export const PRESIDENT_NEED = 'By president needs a monthly or quarterly series of jobs, prices, output or rates.';
export const PRESIDENT_SUGGEST = ['payrolls', 'unemployment'];
/** Whether the catalog offers By president at all (an export written before `views` does not); the page offers it only with terms.json too. */
export const presidentOffered = (catalog) => (catalog?.series ?? []).some((d) => d.views?.president);
/** The two buttons that mark all of a party's terms (spec §4.5). */
export const PARTIES = [['D', 'Democratic terms'], ['R', 'Republican terms']];
/** The words of the tags of §4.5. */
export const TERM_TAG = "A term, not a president's doing";
export const TERM_NOTE = 'Congress makes the laws, the Federal Reserve sets interest rates, policies act with a lag, and each term inherited an economy. Terms that ended early stop early, and benchmark revisions change past lines.';
/** What the axis of By president counts, under its marks. */
export const TERM_AXIS = 'months since taking office';

const pad2 = (n) => String(n).padStart(2, '0');
/** How many months a period of a frequency spans across the axis: a quarter is three. */
const stepOf = (frequency) => (frequency === 'quarter' ? 3 : 1);
/**
 * The base of a term (spec §4.5): the last full month before the term began, 'YYYY-MM' (the month before the one it began
 * in: Dec 2024 for 20 January 2025, Mar 1945 for 12 April 1945), or for a quarterly series the last full quarter, 'YYYY-Qn'
 * (2024-Q4, 1945-Q1). `term` is a term of terms.json, or the day it began.
 */
export function baseOf(term, frequency = 'month') {
  const start = typeof term === 'string' ? term : term.start, [y, m] = start.split('-').map(Number);
  if (frequency === 'quarter') { const q = Math.ceil(m / 3) - 1; return q === 0 ? `${y - 1}-Q4` : `${y}-Q${q}`; }
  return monthsAfter(`${y}-${pad2(m)}`, -1);
}
/** The period `k` months (or quarters) after a base: 'YYYY-MM', or 'YYYY-Qn'. */
function periodAfter(base, k, frequency) {
  if (frequency !== 'quarter') return monthsAfter(base, k);
  const t = Number(base.slice(0, 4)) * 4 + Number(base.slice(6)) - 1 + k;
  return `${Math.floor(t / 4)}-Q${(t % 4) + 1}`;
}
/** The decimals a publisher printed a number with, or null. */
const decimalsOf = (text) => { const m = /^[−-]?[\d,]+(?:\.(\d+))?$/.exec(String(text ?? '').trim()); return m ? (m[1] ?? '').length : null; };
/** The entry of a row of terms.json in force on a day (each runs to the next one's start), or null. */
const entryOn = (list, iso) => (list ?? []).find((x) => x.start <= iso && (!x.end || iso < x.end)) ?? null;

/**
 * The lines of a series by president (spec §4.5): one a term of `T` whose base (baseOf) the series published. Point k is
 * the base plus k months (k quarters), kept while its period ends on or before the term's end; a term in office runs to
 * the series' newest period and is never extended. Each is the change since the base by `measure`: 'pct', (v / base − 1)
 * × 100; 'points', v − base, to the publisher's decimals. A month never published breaks the line (`reason` 'never'). A
 * term whose base the series spans but never published is in `noBase`; one whose base is before or after it, nowhere.
 */
function termLines(s, T, measure, pres) {
  const d = s.data, freq = s.def.frequency, step = stepOf(freq), at = new Map(d.periods.map((p, k) => [p, k]));
  const has = (k) => k !== undefined && d.values[k] !== null && d.values[k] !== undefined;
  const first = d.periods[0], last = d.periods.at(-1), what = step === 3 ? 'quarter' : 'month';
  const lines = [], noBase = [];
  for (const t of T.terms ?? []) {
    const b = baseOf(t, freq), bk = at.get(b), p = pres.get(t.president) ?? null;
    const party = t.party ?? p?.party ?? null, letter = party ? String(party).charAt(0).toUpperCase() : '–', year = Number(t.start.slice(0, 4));
    const chip = `${p?.short ?? t.president} ${year} · ${letter}`;
    if (!has(bk) || (measure === 'pct' && !(d.values[bk] > 0))) { if (b >= first && b <= last) noBase.push({ term: t, chip, base: b }); continue; }
    const base = { k: bk, period: b, raw: d.values[bk], text: d.texts[bk], src: d.sources[d.refs[bk]] ?? null };
    const bw = periodWords(b), bv = inputWords(s.def, base.raw, base.text);
    const points = [];
    for (let n = 1; ; n++) {
      const key = periodAfter(b, n, freq), bounds = periodBounds(key);
      if (!bounds || key > last || (t.end && bounds.end > t.end)) break;
      const k = at.get(key), raw = has(k) ? d.values[k] : null, text = k === undefined ? null : d.texts[k];
      let value = null;
      if (raw !== null) {
        if (measure === 'pct') value = (raw / base.raw - 1) * 100;
        else { const dec = Math.max(decimalsOf(text) ?? 0, decimalsOf(base.text) ?? 0, s.def.unit?.decimals ?? 0); value = Number((raw - base.raw).toFixed(Math.min(dec, 12))); }
      }
      const x = n * step, pw = periodWords(key), iv = raw === null ? null : inputWords(s.def, raw, text);
      points.push({
        k: k ?? null, n, period: key, place: { x, x0: x, x1: x, b0: x - step / 2, b1: x + step / 2, step: false, date: false },
        raw, text, src: k === undefined ? null : d.sources[d.refs[k]] ?? null, value, reason: value === null ? 'never' : null, base,
        words: `${chip}, ${what} ${n}`, when: pw, slot: `m${x}`, slotWords: `Month ${x}`,
        calcText: value === null ? '' : measure === 'pct' ? `${pw} ${iv} ÷ ${bw} ${bv} − 1` : `${pw} ${iv} − ${bw} ${bv}`,
      });
    }
    const n = points.reduce((got, q) => (q.value !== null ? q.n : got), 0);
    lines.push({ key: t.id, term: t, president: p, party, letter, year, chip, base, start: { x: 0, value: 0 }, points, running: !t.end, n, step });
  }
  return { lines, noBase };
}

/** The marks along a view of terms: every year, or every 6, 3 or 1 months where it is zoomed to fewer; on a phone every other one where there are more than five. */
function termTicks(d0, d1) {
  const span = d1 - d0, step = span >= 30 ? 12 : span >= 12 ? 6 : span >= 6 ? 3 : 1, xs = [];
  for (let x = Math.ceil(d0 / step - 1e-9) * step || 0; x <= d1 + 1e-9; x += step) xs.push(x);
  const words = (x) => (x === 0 ? '0' : x % 12 === 0 ? `${x / 12} yr${x === 12 ? '' : 's'}` : `${x} month${x === 1 ? '' : 's'}`);
  return xs.map((x, i) => ({ m: i + 1, x, text: words(x), narrow: xs.length <= 5 || i % 2 === 0 }));
}

/**
 * What the By president view draws (spec §4.0, §4.5). Takes what chartsModel takes, terms.json (`T`; `termsFailed`: it
 * could not be loaded) and the page's store of the view: `marks` (the terms pressed, 'party:D' or 'party:R' for all of a
 * party's, or null for the newest term and the one before) and `zoom` ([x0, x1], months across, or null). Returns
 * chartsModel's shape: `series` (every chosen series, each with its status and, where the view suits it, its `lines`:
 * { key (the term's id), term, president, party, chip, label, style, color, width, opacity, labelled, listed, tip, drawn,
 * start, points }), `panels` (one a series drawn), `domain` and `span` (months since the month before each term), `zoom`,
 * `tags`, plus `x` ({ kind 'term_month', step, d0, d1, ticks, title, page }), `lines` (the chips, newest first), `parties`
 * (the two party buttons), `party` (the party marked, or null), `pressed`, `years` (the first and last term's), `suggest`
 * (where no chosen series suits the view) and `partOf(id, line, k)`, a point as an amount that opens its pop-up. Never an
 * average, a rank or a party's total.
 */
export function presidentModel({ catalog, state, files = new Map(), T = null, termsFailed = false, marks = null, zoom = null }) {
  const sel = selectionOf(state, catalog), defs = defsOf(catalog);
  const pres = new Map((T?.presidents ?? []).map((p) => [p.id, p]));
  const series = sel.chosen.map((c) => {
    const got = files.get(c.id) ?? null;
    return { ...c, status: got?.data ? 'ready' : got?.error ? 'error' : got?.loading ? 'loading' : 'none', data: got?.data ?? null, error: got?.error ?? null, lines: [], points: [], suits: Boolean(c.def.views?.president) };
  });
  const suited = series.filter((s) => s.suits);
  for (const s of suited) {
    const v = s.def.views.president, what = s.def.frequency === 'quarter' ? 'quarter' : 'month';
    const adj = s.def.unit?.adjustment && !/adjusted/i.test(s.def.short) ? ` · ${s.def.unit.adjustment}` : '';
    s.step = stepOf(s.def.frequency);
    s.unit = v.measure === 'pct'
      ? { key: 'pct_change', axis: `president:${s.id}`, label: `${s.def.short} · % change since the ${what} before each term${adj}`, zero: true, decimals: 1, csv: `percent change since the ${what} before each term` }
      : { key: 'pp_change', axis: `president:${s.id}`, label: `${s.def.short} · percentage points since the ${what} before each term${adj}`, zero: true, decimals: s.def.unit?.decimals ?? 2, csv: `percentage points since the ${what} before each term` };
    if (!s.data || !T) continue;
    const made = termLines(s, T, v.measure, pres);
    // Newest first, as the chips, the tooltip and the table's columns list them.
    s.lines = made.lines.sort((a, b) => (a.term.start < b.term.start ? 1 : a.term.start > b.term.start ? -1 : 0));
    s.noBase = made.noBase;
  }
  // The chips: a term each, newest first; the newest and the one before pressed until the reader presses others, or a
  // party's button marks all of that party's terms.
  const byKey = new Map();
  for (const s of suited) for (const l of s.lines) if (!byKey.has(l.key)) byKey.set(l.key, l);
  const keys = [...byKey.values()].sort((a, b) => (a.term.start < b.term.start ? 1 : a.term.start > b.term.start ? -1 : 0)).map((l) => l.key);
  const [current = null, previous = null] = keys;
  const party = typeof marks === 'string' && /^party:/.test(marks) && PARTIES.some(([p]) => p === marks.slice(6)) ? marks.slice(6) : null;
  const pressed = party ? keys.filter((k) => byKey.get(k).party === party) : (Array.isArray(marks) ? marks : [current, previous]).filter((k, i, all) => k && keys.includes(k) && all.indexOf(k) === i).slice(0, MARKS);
  for (const s of suited) {
    for (const l of s.lines) {
      const on = pressed.includes(l.key);
      l.style = !on ? 'faint' : l.key === current ? 'current' : l.key === previous ? 'previous' : 'marked';
      Object.assign(l, STYLES[l.style](s.color));
      l.listed = true;
      l.drawn = true;
      l.tip = l.labelled;
      // The term in office: how far it has run in the data ("so far, 22 months"), never extended.
      l.label = `${l.chip}${l.key === current && l.running ? `, so far, ${l.n} ${s.step === 3 ? `quarter${l.n === 1 ? '' : 's'}` : `month${l.n === 1 ? '' : 's'}`}` : ''}`;
    }
  }
  // Months across, from the month before each term (0) to the longest term drawn; zoomed where the reader dragged or
  // pressed + (kept in the tab, never in the address).
  const longest = Math.max(0, ...suited.flatMap((s) => s.lines.map((l) => l.points.at(-1)?.place.x ?? 0)));
  const span = [0, longest > 0 ? longest : 48];
  let d0 = span[0], d1 = span[1];
  if (zoom && zoom[1] > zoom[0]) { d0 = Math.max(span[0], zoom[0]); d1 = Math.min(span[1], zoom[1]); }
  if (!(d1 > d0)) { d0 = span[0]; d1 = span[1]; }
  const zoomed = d0 > span[0] + 1e-9 || d1 < span[1] - 1e-9;
  const step = suited.length && suited.every((s) => s.step === 3) ? 3 : 1;
  const x = { kind: 'term_month', step, daily: false, d0, d1, page: 12, title: TERM_AXIS, ticks: termTicks(d0, d1) };
  for (const s of suited) for (const l of s.lines) for (const p of l.points) p.inRange = p.place.x >= d0 - 1e-9 && p.place.x <= d1 + 1e-9;
  for (const s of suited) s.points = s.lines.filter((l) => l.drawn).flatMap((l) => l.points);
  const panels = suited.map((s) => ({ axis: s.unit.axis, ids: [s.id], label: s.unit.label, unit: s.unit, zero: true, hundred: false }));
  const starts = keys.map((k) => byKey.get(k).year);
  const model = {
    view: 'president', t: 'president', defs, sel, mode: sel.show, series, panels, domain: [d0, d1], span, seams: [], band: null, after: null, legend: [], together: null,
    zoom: zoomed && series.length ? { from: null, to: null, a: xWords(x, d0, 'start'), b: xWords(x, d1, 'end') } : null, zoomOutside: false,
    empty: !series.length, none: series.length > 0 && !suited.length, x, T,
    lines: keys.map((key) => { const l = suited.flatMap((s) => s.lines).find((y) => y.key === key); return { key, label: l.chip, party: l.party, pressed: pressed.includes(key), style: l.style, color: l.color, opacity: l.opacity }; }),
    parties: PARTIES.filter(([p]) => keys.some((k) => byKey.get(k).party === p)).map(([p, label]) => ({ key: `party:${p}`, party: p, label, pressed: party === p })),
    party, pressed, all: null, years: starts.length ? [Math.min(...starts), Math.max(...starts)] : null, suggest: null,
  };
  if (model.none) {
    const ids = PRESIDENT_SUGGEST.filter((id) => defs.get(id)?.views?.president);
    model.suggest = { words: PRESIDENT_NEED, ids, full: sel.slots.length >= MAX_SERIES && !sel.slots.includes(null) };
  }
  model.tags = termTags(model, series, suited, termsFailed);
  model.partOf = (id, key, k) => {
    const s = suited.find((y) => y.id === id), l = s?.lines.find((y) => y.key === key), p = l?.points[k];
    if (!p || p.value === null) return null;
    return { text: valueText(s.unit, p.value), sheet: () => termSheet(s, l, p, T, defs) };
  };
  return model;
}

/**
 * The view's tags (spec §4.5), in the order drawn: the change since the month (or quarter) before each term, calculated by
 * OpenGov; a term, not a president's doing; a month never published in a line, and a term whose base was never published;
 * a chosen series the view does not draw, and why; a dollar series not converted while amounts are shown another way.
 * Without terms.json (it could not be loaded), that nothing is drawn.
 */
function termTags(model, series, suited, failed) {
  const tags = [], many = suited.length > 1, who = (s) => (many ? `${s.def.short}: ` : '');
  if (failed && suited.length) tags.push(tagOf('absent', 'By president not drawn', 'The file of who held office could not be loaded. Reload the page to try again.'));
  else if (suited.length) {
    // (Spec §4.5's note in sentences of 25 words or fewer: as one, its first ran to 29.)
    const what = [...new Set(suited.map((s) => (s.step === 3 ? 'quarter' : 'month')))].sort().join(' or ');
    tags.push(tagOf('calc', `Change since the ${what} before each term · calculated by OpenGov`, "Each line is the change from the last full month before the term began, or quarter for a quarterly series. It is in percent for an amount or index, and in percentage points for a rate. A point's pop-up gives both published values."));
    tags.push(tagOf('office', TERM_TAG, TERM_NOTE));
  }
  for (const s of suited) {
    const gaps = [...new Set(s.lines.filter((l) => l.drawn).flatMap((l) => l.points.filter((p) => p.inRange && p.reason === 'never').map((p) => p.period)))].sort();
    const lost = s.noBase ?? [], facts = gapFacts(s.def), says = [];
    if (gaps.length) says.push(facts.length ? `${gaps.map(periodWords).join(', ')} ${gaps.length > 1 ? 'are' : 'is'} not drawn. ${facts.join(' ')}` : `${gaps.map(periodWords).join(', ')} ${gaps.length > 1 ? 'are' : 'is'} not drawn: its source prints no value for ${gaps.length > 1 ? 'them' : 'it'}.`, 'The line breaks there.');
    for (const x of lost) says.push(`${x.chip} is not drawn: ${periodWords(x.base)}, the ${s.step === 3 ? 'quarter' : 'month'} before the term, has no published value to measure from.`);
    if (says.length) tags.push(tagOf('absent', `${who(s)}${[...gaps.map(periodWords), ...lost.map((x) => x.chip)].join(', ')} not drawn`, `${s.def.title}: ${says.join(' ')}`));
  }
  // (Its reason a sentence of its own: the catalog's longest runs to 22 words.)
  const why = (s) => { const w = s.def.views?.why?.president ?? 'not yet checked for this view'; return `${w.charAt(0).toUpperCase()}${w.slice(1)}.`; };
  for (const s of series.filter((x) => !x.suits)) tags.push(tagOf('absent', `${s.def.short}: not drawn by president`, `${s.def.title}: not drawn by president. ${why(s)}`));
  const kept = model.sel.show !== 'dollars' ? suited.filter((s) => s.def.unit?.key === 'usd') : [];
  if (kept.length) tags.push(tagOf('asis', `${kept.map((s) => s.def.short).join(' · ')}: not converted`, 'By president draws each series as published. Show amounts as converts amounts in Over time only.'));
  return tags;
}

/** A published value as a line of a pop-up: when, the value exactly and as published, its source and the request that returns it; a value OpenGov calculated gives each of its inputs so. */
function valueLines(s, k, defs) {
  const def = s.def, d = s.data, raw = d.values[k], text = d.texts[k], when = periodWords(d.periods[k]), src = d.sources[d.refs[k]] ?? null, ins = d.inputs?.[k];
  const line = (words, from) => h('span', { class: 'line' }, words, ...(from ? sourceWords(from) : []), ...(requestText(from) ? [` · ${requestText(from)}`] : []));
  if (!ins) return [line(`${when}: ${publishedWords(src, raw, text, { key: def.unit?.key, decimals: def.unit?.decimals })} · `, src)];
  return [h('span', { class: 'line' }, `${when}: ${inputWords(def, raw, text)}, calculated by OpenGov: ${def.calc?.how ?? 'from the values below'}.`),
    ...ins.map(([iid, ip, itext], j) => line(`${defs.get(iid)?.title ?? iid}, ${periodWords(ip)}: ${itext} as published · `, inputSource(d, k, j)))];
}

/**
 * The pop-up of a point by president (spec §4.5): "{title}, {name} term ({start} – {end or 'in office'}), {period} ({k}
 * months in): {change}. Calculated by OpenGov: {period} {value} ÷ {base period} {value} − 1." ("−" for a rate, in place of
 * the division); both published values, each with its source and request; the term's House Historian row and its party
 * row, each as printed with its page, saved file and request, and where OpenGov split the presidency; and the Congress
 * at the term's start, "House R · Senate D".
 */
function termSheet(s, l, p, T, defs) {
  const def = s.def, t = l.term, pr = l.president ?? {}, dates = pr.dates ?? {}, pf = t.party_from ?? pr.party_from ?? null;
  const q = s.step === 3, inWords = `${p.n} ${q ? 'quarter' : 'month'}${p.n === 1 ? '' : 's'} in`;
  const house = entryOn(T?.house, t.start), senate = entryOn(T?.senate, t.start), letter = (x) => (x?.party ?? '–');
  const congress = house || senate ? [h('span', { class: 'line' }, `Congress at the term's start${house ? `, the ${ordinal(house.congress)}` : ''}: House ${letter(house)} · Senate ${letter(senate)}. The House majority is worked out by OpenGov from the seats as first elected (House Historian); the Senate's is the Senate Historical Office's.`)] : [];
  return {
    label: `${def.title}, ${p.words}`, color: s.color, value: p.value, amountText: valueText(s.unit, p.value),
    chips: [periodChip(p.period), ...(def.unit?.adjustment ? [def.unit.adjustment.charAt(0).toUpperCase() + def.unit.adjustment.slice(1)] : []), l.chip, 'Calculated by OpenGov'],
    desc: `${def.title}, ${pr.name ?? t.president} term (${day(t.start, true)} – ${t.end ? day(t.end, true) : 'in office'}), ${periodWords(p.period)} (${inWords}): ${valueText(s.unit, p.value)}. Calculated by OpenGov: ${p.calcText}.`,
    src: [
      ...valueLines(s, p.k, defs), ...valueLines(s, l.base.k, defs),
      ...(T ? [sourceLine(T, dates.source ?? 'house_presidents', { lead: 'Term: ', rows: dates.rows?.length ? dates.rows : [dates.row].filter(Boolean), notes: dates.footnote ? [dates.footnote] : [], url: dates.url, raw_path: dates.raw_path })] : []),
      ...(T && pf ? [partyLine(T, pf)] : []),
      ...(t.split ? [h('span', { class: 'line' }, `${t.split}.`)] : []),
      ...congress,
    ],
  };
}
