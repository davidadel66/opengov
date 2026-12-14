// Who held office, and when: presidents and their terms, the Senate's majority interval by interval, and the House's
// majority Congress by Congress, from 4 March 1933. Drawn beside a chart on the Charts tab (the ribbons and By president);
// never added to a total, used to convert, or checked against a figure. The sources are the role `reference` in sources.mjs.
//
// Six pages, one reader each, from HTML to the rows a page prints. Only the rows are saved, never the HTML (fetch.mjs):
//   house_presidents        the House Historian's "Presidents, Vice Presidents, & Coinciding Sessions of Congress": a row a
//                           president and vice president, with its years of service; a footnote says who died in office or resigned
//   house_party_divisions   the House Historian's "Party Divisions of the House of Representatives": the seats of each party in
//                           each Congress, as first elected
//   senate_party_division   the Senate Historical Office's "Party Division": each Congress's intervals (a table each, headed by
//                           its session and dates and by the two parties, the majority first) and the rows of each interval
//   senate_vice_presidents  the Senate's list of vice presidents, with their party: the party of a president who succeeded
//   nara_electoral          the National Archives' Electoral College results, one page an election: the winner and party
//   gpo_cdir_presidents     the 2000 Congressional Directory's list of presidents' terms (GPO): a second compiler of the dates
//
// A saved row is { cells, text, footnotes }: `cells` as printed, the tags taken out, so a footnote mark stays stuck to what it
// marks ("4363" is 436 seats and footnote 3), `text` the cells joined by " | " with each mark as a superscript, and `footnotes`
// [{ mark, cell, text }]: each mark, the cell it is in, and the footnote's words as printed. The rows of 1933 on are kept.
//
// termsOf turns the saved rows into charts/terms.json (build.mjs) and validate.mjs checks it. The rules, each the page's or
// written here:
//   - A presidency is a numbered row of house_presidents and the unnumbered rows after it. It runs from its first row's
//     start to its last row's end ("present": in office). A footnote on its last row that reads "Died in office" or
//     "Resigned from office" says how it ended.
//   - A presidency is split into terms at each inauguration after an election (NARA's page of that election names the
//     winner and party). Inauguration day is the day the Twentieth Amendment sets: 4 March after the elections through
//     1932, 20 January from 1936 (GPO's directory and the Senate's page both say so). The split is OpenGov's, and says so.
//   - A presidency still running on the House Historian's page ("present") is split at an inauguration only when NARA's
//     page of that election is saved and names that president. Otherwise its last term ends on that inauguration day, the
//     day the Twentieth Amendment ends it, and no term follows until the House Historian lists the next president: no
//     term is given to a president the pages do not show elected (internal.terms.cover is then `known`, and says why).
//   - A term begun at an inauguration is by election, and its party is NARA's; one begun when a president died or
//     resigned is by succession, and its party is the Senate's for that vice president.
//   - The Senate is read from its interval tables, never from the summary row of a Congress. The party listed first in an
//     interval's header holds the majority. Consecutive intervals of one Congress with the same majority make one
//     period, which keeps every row, and a period runs to the next period's start (so across a recess).
//   - A Congress begins on 4 March of its first year through the 73rd, and on 3 January from the 74th (the Twentieth
//     Amendment), and runs to the next one's start. The House's majority is the party with more than half the seats as
//     first elected, or none: OpenGov's working, and labelled so.

import { createHash } from 'node:crypto';
import { SOURCES } from './sources.mjs';

const UA = 'opengov-data-pipeline';

/** The first day drawn: the inauguration of 4 March 1933, the start of the 73rd Congress. */
export const FROM = '1933-03-04';
/**
 * The pages asked for weekly, when the saved copy was last checked more than DUE_DAYS before, and also on the first run after a
 * day of change (turnsBetween) since it was last checked.
 */
export const WEEKLY = ['house_presidents', 'house_party_divisions', 'senate_party_division', 'senate_vice_presidents'];
export const DUE_DAYS = 7;
/** NARA's pages, one an election (saved one file a year), and GPO's directory: each asked for only when not saved. */
export const NARA = 'nara_electoral';
export const CDIR = 'gpo_cdir_presidents';
export const REFERENCE_SOURCES = [...WEEKLY, NARA, CDIR];
/** Each request: given up on after 20 seconds, and tried twice. */
export const TIMEOUT = 20_000;
export const TRIES = 2;
/** The first election whose page is read: the one that brought the presidency of 4 March 1933. */
export const NARA_FIRST = 1932;
export const naraUrl = (year) => `https://www.archives.gov/electoral-college/${year}`;

const pad = (n) => String(n).padStart(2, '0');
/** The day the term of the president elected in `year` began: 4 March of the next year through the 1932 election, 20 January from 1936. */
export const inaugurationOf = (year) => (year < 1936 ? `${year + 1}-03-04` : `${year + 1}-01-20`);
/** The nth Congress's first year, and the day it began: 4 March through the 73rd, 3 January from the 74th. */
export const congressYear = (n) => 1789 + 2 * (n - 1);
export const congressStart = (n) => `${congressYear(n)}-${n <= 73 ? '03-04' : '01-03'}`;
/** 73 -> "73rd". */
export const ordinal = (n) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
/** The first Congress drawn: the one that began on FROM. */
export const FIRST_CONGRESS = (Number(FROM.slice(0, 4)) - 1789) / 2 + 1;
/** The elections whose pages a run at `now` asks for: every fourth year from 1932 whose inauguration day has come. */
export function naraYears(now) {
  const day = String(now).slice(0, 10), out = [];
  for (let y = NARA_FIRST; inaugurationOf(y) <= day; y += 4) out.push(String(y));
  return out;
}

/**
 * The days of change after `from` and up to `to` (times or days; compared by their day): every 3 January (a Congress or a session
 * begins, from the 74th) and every inauguration day from 1937 (20 January after an election year). Who holds office can change on
 * them, so a weekly page is due on the first run after one (weeklyDue).
 */
export function turnsBetween(from, to) {
  const a = String(from).slice(0, 10), b = String(to).slice(0, 10), out = [];
  for (let y = Number(a.slice(0, 4)); y <= Number(b.slice(0, 4)); y++) {
    for (const d of [`${y}-01-03`, ...((y - 1) % 4 === 0 && y > 1936 ? [inaugurationOf(y - 1)] : [])]) if (d > a && d <= b) out.push(d);
  }
  return out;
}
/** Whether a weekly page whose saved copy was last checked at `checkedAt` is due in a run at `now`: never checked, checked more than DUE_DAYS before, or before a day of change that has come. */
export const weeklyDue = (checkedAt, now) => !checkedAt || Date.parse(now) - Date.parse(checkedAt) > DUE_DAYS * 86_400_000 || turnsBetween(checkedAt, now).length > 0;

// ---- Reading a page ----

// Numeric references 128 to 159 name the Windows-1252 characters, as browsers read them (the Senate writes &#150; for a dash).
const CP1252 = { 128: '€', 130: '‚', 131: 'ƒ', 132: '„', 133: '…', 134: '†', 135: '‡', 136: 'ˆ', 137: '‰', 138: 'Š', 139: '‹', 140: 'Œ', 142: 'Ž', 145: '‘', 146: '’', 147: '“', 148: '”', 149: '•', 150: '–', 151: '—', 152: '˜', 153: '™', 154: 'š', 155: '›', 156: 'œ', 158: 'ž', 159: 'Ÿ' };
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…', eacute: 'é', aacute: 'á', oacute: 'ó', iacute: 'í', uacute: 'ú', ntilde: 'ñ', ouml: 'ö', uuml: 'ü' };
export function decode(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] !== '#') return NAMED[e.toLowerCase()] ?? m;
    const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return CP1252[n] ?? String.fromCodePoint(n);
  });
}
const SUPER = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
export const superscript = (mark) => [...String(mark)].map((c) => SUPER[c] ?? c).join('');
const squeeze = (s) => s.replace(/\s+/g, ' ').trim();
// Tags that sit inside a line of text, taken out without a space, so a footnote mark stays stuck to what it marks as printed.
const INLINE = /<\/?(?:a|b|i|em|strong|span|font|sup|sub|u|abbr|small)\b[^>]*>/gi;
/** A cell's words as printed: the tags taken out (a footnote mark stays where it is: "4363"), entities read, spaces as one. */
export const cellText = (html) => squeeze(decode(String(html).replace(/<!--[\s\S]*?-->/g, '').replace(INLINE, '').replace(/<[^>]+>/g, ' ')));
/** The same with each footnote mark written as a superscript, for `text`. */
const shownText = (html) => cellText(String(html).replace(/<sup[^>]*>([\s\S]*?)<\/sup>/gi, (m, inner) => superscript(cellText(inner))));
/** The footnote marks in a cell: what each <sup> holds, when it is a number or a letter. */
const marksOf = (html) => [...String(html).matchAll(/<sup[^>]*>([\s\S]*?)<\/sup>/gi)].map((m) => cellText(m[1])).filter((m) => /^[0-9]{1,3}$|^[a-z]$/i.test(m));
const rowsOf = (html) => [...String(html).matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => [...m[1].matchAll(/<t([dh])\b[^>]*>([\s\S]*?)<\/t\1>/gi)].map((c) => c[2]));
const tablesOf = (html) => [...String(html).matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)].map((m) => m[1]);

/** A refused answer: the page is not laid out as read here. Not asked for again in the run. */
export class Refused extends Error {}
const refuse = (message) => { throw new Refused(message); };

/** A saved row from a row's cells (their HTML) and the page's footnotes (mark -> words). */
function rowFrom(cells, notes = {}) {
  const footnotes = cells.flatMap((html, cell) => marksOf(html).map((mark) => ({ mark, cell, text: notes[mark] ?? null })));
  return { cells: cells.map(cellText), text: cells.map(shownText).join(' | '), footnotes };
}

/** The footnotes a page prints after its table: <p><sup>1</sup>Words</p>, or "1. Words" a line. */
function notesOf(html) {
  const out = {};
  for (const m of String(html).matchAll(/<p[^>]*>\s*<sup[^>]*>\s*([0-9a-z]{1,3})\s*<\/sup>([\s\S]*?)<\/p>/gi)) out[m[1]] = cellText(m[2]);
  return out;
}
function numberedNotes(html) {
  const out = {};
  for (const line of decode(String(html).replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, ' ')).split('\n')) {
    const m = /^\s*(\d{1,3})\.\s+([\s\S]+?)\s*$/.exec(line);
    if (m) out[m[1]] = squeeze(m[2]);
  }
  return out;
}

const MONTH = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
/** "Mar. 4, 1933" or "July 9, 1850" -> "1933-03-04"; anything else, null. */
export function dayOf(text) {
  const m = /^([A-Za-z]+)\.?\s+(\d{1,2}),\s*(\d{4})$/.exec(squeeze(String(text)));
  const month = m && MONTH[m[1].toLowerCase()];
  return month ? `${m[3]}-${pad(month)}-${pad(m[2])}` : null;
}
/** "1/3/2001" -> "2001-01-03"; anything else, null. */
export function slashDay(text) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(text).trim());
  return m ? `${m[3]}-${pad(m[1])}-${pad(m[2])}` : null;
}
/** A span of service, "Mar. 4, 1933–Jan. 20, 1941" or "Jan. 20, 2025–present": { start, end (null: present) }, or null. */
export function serviceOf(text) {
  const [a, b, ...rest] = squeeze(String(text)).split(/\s*[–—-]\s*/);
  if (rest.length) return null;
  const start = dayOf(a ?? '');
  const end = /^present$/i.test(b ?? '') || b === '' ? null : dayOf(b ?? '');
  return start && (end || /^present$/i.test(b ?? '') || b === '') ? { start, end } : null;
}

/** A cell with its own footnote marks taken off: "Franklin D. Roosevelt4" -> "Franklin D. Roosevelt", "4363" -> "436". */
export function bare(row, cell) {
  let s = row.cells[cell] ?? '';
  for (const { mark } of [...row.footnotes].filter((f) => f.cell === cell).reverse()) {
    const esc = mark.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const stuck = new RegExp(`\\s*${esc}\\s*$`), slashed = new RegExp(`\\s*\\\\${esc}\\\\\\.?`);
    s = slashed.test(s) ? s.replace(slashed, '') : s.replace(stuck, '');
  }
  return squeeze(s);
}

const HEAD = {
  house_presidents: ['No.', 'President', 'Vice President', 'Years of Service', 'Congresses'],
  house_party_divisions: ['Congress (Years)', '# of House Seats'],
  senate_vice_presidents: ['Name', 'Party', 'Presidency', 'Term'],
};
const headed = (key, cells) => HEAD[key].every((h, i) => cells[i] === h);

/** The House Historian's presidents: the rows of the presidencies that were under way on or after FROM. */
function readHousePresidents(html) {
  const table = tablesOf(html).find((t) => headed('house_presidents', rowsOf(t)[0]?.map(cellText) ?? []));
  if (!table) refuse(`the page has no table headed ${HEAD.house_presidents.join(', ')}`);
  const notes = notesOf(String(html).split(/class="footnotes"/)[1] ?? '');
  const rows = [];
  for (const cells of rowsOf(table).slice(1)) {
    if (cells.length !== 5) refuse(`a row of the table has ${cells.length} cells, not 5: ${cells.map(cellText).join(' | ').slice(0, 120)}`);
    const row = rowFrom(cells, notes);
    const span = serviceOf(bare(row, 3));
    if (!span) refuse(`the years of service of a row are not two days or a day and "present": "${row.cells[3]}"`);
    if (span.end === null || span.end >= FROM) rows.push(row);
  }
  if (!rows.length || rows.at(-1).cells[3] === undefined) refuse('the table has no row of service on or after 4 March 1933');
  return rows;
}

const ORDINAL = /^(\d+)(?:st|nd|rd|th)\b/;
/** The House Historian's party divisions: the header rows and each Congress from the first drawn, as first elected. */
function readHouseParty(html) {
  const table = tablesOf(html).find((t) => headed('house_party_divisions', rowsOf(t)[0]?.map(cellText) ?? []));
  if (!table) refuse(`the page has no table headed ${HEAD.house_party_divisions.join(', ')}`);
  const notes = notesOf(String(html).split(/class="footnotes"/)[1] ?? '');
  const rows = [];
  let head = null;
  for (const cells of rowsOf(table)) {
    const row = rowFrom(cells, notes);
    if (headed('house_party_divisions', row.cells)) { head = row; continue; }
    const n = Number(ORDINAL.exec(row.cells[0] ?? '')?.[1]);
    if (!n) refuse(`a row of the table is neither a header nor a Congress: ${row.text.slice(0, 120)}`);
    if (cells.length !== 6) refuse(`the row of the ${row.cells[0]} has ${cells.length} cells, not 6`);
    if (n < FIRST_CONGRESS) continue;
    if (head) rows.push(head), (head = null);
    rows.push(row);
  }
  if (!rows.some((r) => ORDINAL.test(r.cells[0]))) refuse(`the table has no Congress from the ${ordinal(FIRST_CONGRESS)} on`);
  return rows;
}

/**
 * The Senate's party division: each interval's rows, from the Congress that began on FROM. A saved row is one row of an interval
 * table: [Congress, interval header, the first party, the second party, the row's date, the first party's seats, the second's,
 * other, vacant, total]. The Congress's summary row is not read, but for its name.
 */
function readSenateParty(html) {
  const chunks = String(html).split(/<tr class="view"/i).slice(1);
  if (!chunks.length) refuse('the page has no row of a Congress (tr class="view")');
  const rows = [];
  for (const chunk of chunks) {
    const congress = /<date>([\s\S]*?)<\/date>/i.exec(chunk)?.[1] ?? '';
    const n = Number(ORDINAL.exec(cellText(congress))?.[1]);
    if (!n) refuse(`a Congress's row does not begin with its number: "${cellText(congress).slice(0, 80)}"`);
    if (n < FIRST_CONGRESS) continue;
    const fold = chunk.slice(chunk.search(/<tr class="fold"/i));
    const notes = numberedNotes(/<footnote>([\s\S]*?)<\/footnote>/i.exec(fold)?.[1] ?? '');
    const tables = tablesOf(fold);
    if (!tables.length) refuse(`the ${cellText(congress)} has no interval table`);
    for (const t of tables) {
      const [head, ...body] = rowsOf(t);
      const names = (head ?? []).map(cellText);
      if (names.length !== 6 || names.slice(3).join('|') !== 'Other|Vacant|Total') refuse(`an interval of the ${cellText(congress)} is headed ${names.join(', ')}, not a session, two parties, Other, Vacant and Total`);
      if (!body.length) refuse(`an interval of the ${cellText(congress)} (${names[0]}) has no row`);
      for (const cells of body) {
        if (cells.length !== 6) refuse(`a row of the ${cellText(congress)}, ${names[0]}, has ${cells.length} cells, not 6`);
        rows.push(rowFrom([congress, head[0], head[1], head[2], ...cells], notes));
      }
    }
  }
  if (!rows.length) refuse(`the page has no Congress from the ${ordinal(FIRST_CONGRESS)} on`);
  return rows;
}

/** The Senate's vice presidents: the rows of those who served on or after 1933, with their party. */
function readSenateVps(html) {
  const table = tablesOf(html).find((t) => rowsOf(t).some((r) => headed('senate_vice_presidents', r.map(cellText))));
  if (!table) refuse(`the page has no table headed ${HEAD.senate_vice_presidents.join(', ')}`);
  const notes = numberedNotes(/<footer>([\s\S]*?)<\/footer>/i.exec(String(html).slice(String(html).indexOf(table)))?.[1] ?? '');
  const rows = [];
  for (const cells of rowsOf(table)) {
    const shown = cells.map(cellText);
    if (cells.length < 4 || headed('senate_vice_presidents', shown) || !shown[0]) continue;
    if (cells.length !== 4) refuse(`a row of the table has ${cells.length} cells, not 4`);
    const row = rowFrom(cells, notes);
    const years = bare(row, 3).match(/\d{4}|present/gi) ?? [];
    if (!years.length) refuse(`the term of ${row.cells[0]} is not a year: "${row.cells[3]}"`);
    if (/present/i.test(years.at(-1)) || Number(years.at(-1)) >= Number(FROM.slice(0, 4))) rows.push(row);
  }
  if (!rows.length) refuse('the table has no vice president from 1933 on');
  return rows;
}

/** NARA's page of one election: the rows of its summary table (President, Main Opponent, Electoral Vote, ...). */
function readNara(html, year) {
  const h1 = cellText(/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1] ?? '');
  if (!h1.startsWith(`${year} Electoral College Results`)) refuse(`the page is headed "${h1.slice(0, 80)}", not "${year} Electoral College Results"`);
  const table = tablesOf(String(html).slice(String(html).search(/<h1/i)))[0];
  const rows = rowsOf(table ?? '').filter((cells) => cells.length >= 2).map((cells) => rowFrom(cells));
  const president = rows.find((r) => r.cells[0] === 'President');
  if (!president || !/\[[A-Z]+\]$/.test(president.cells[1] ?? '')) refuse(`the page's first table has no row "President" naming a winner and a party in brackets ("Barack Obama [D]")`);
  return rows;
}

/** GPO's directory of 2000: its list of presidents, a line each (a line that only carries a footnote mark is joined to the one before). */
function readCdir(html) {
  // (The file ends with a control character, as GPO's text files of the time do: it is not text, so it goes.)
  const pre = decode((/<pre>([\s\S]*?)<\/pre>/i.exec(html)?.[1] ?? '').replace(/<[^>]+>/g, '')).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
  const lines = pre.split('\n');
  const title = lines.findIndex((l) => /PRESIDENTS AND VICE PRESIDENTS AND THE CONGRESSES COINCIDENT WITH THEIR TERMS/.test(l));
  if (title < 0) refuse('the page has no list headed "Presidents and Vice Presidents and the Congresses Coincident with Their Terms"');
  const rules = lines.map((l, i) => (/^-{20,}\s*$/.test(l) && i > title ? i : -1)).filter((i) => i >= 0);
  if (rules.length < 3) refuse('the list is not between rules as printed');
  const notes = {};
  let last = null;
  for (const l of lines.slice(rules[2] + 1)) {
    const m = /^\\(\d+)\\\s+(.*)$/.exec(l);
    if (m) notes[(last = m[1])] = m[2].trim();
    else if (last && l.trim()) notes[last] += ` ${l.trim()}`;
  }
  const SERVICE = /([A-Z][a-z]+\.?\s+\d{1,2},\s+\d{4})-\s*((?:[A-Z][a-z]+\.?\s+\d{1,2},\s+\d{4})?)/;
  const rows = [];
  for (const l of lines.slice(rules[1] + 1, rules[2])) {
    if (!l.trim()) continue;
    const m = SERVICE.exec(l);
    if (!m) {
      if (!rows.length) refuse(`a line of the list has no years of service: "${l.trim()}"`);
      const prev = rows.at(-1);
      prev.text = `${prev.text} ${l.trim()}`;
      for (const [, mark] of l.matchAll(/\\(\d+)\\/g)) prev.footnotes.push({ mark, cell: 1, text: notes[mark] ?? null });
      prev.cells[1] = squeeze(`${prev.cells[1]} ${l.trim()}`);
      continue;
    }
    // The two names, each followed by dot leaders: "Franklin D. Roosevelt.......  John N. Garner.....  ", "    Do.\5\....  ".
    const [president = '', ...rest] = l.slice(0, m.index).trim().split(/\.{2,}\s+|\s{2,}/).map((s) => s.trim());
    const vice = rest.find(Boolean) ?? '';
    const cells = [president.replace(/\.{2,}$/, ''), vice.replace(/\.{2,}$/, ''), squeeze(m[0]), l.slice(m.index + m[0].length).trim()];
    const footnotes = cells.flatMap((c, cell) => [...c.matchAll(/\\(\d+)\\/g)].map(([, mark]) => ({ mark, cell, text: notes[mark] ?? null })));
    rows.push({ cells, text: l.trimEnd(), footnotes });
  }
  const kept = rows.filter((r) => { const s = serviceOf(r.cells[2]); return s && (s.end === null || s.end >= FROM); });
  if (!kept.length) refuse('the list has no term on or after 4 March 1933');
  return kept;
}

const READERS = { house_presidents: readHousePresidents, house_party_divisions: readHouseParty, senate_party_division: readSenateParty, senate_vice_presidents: readSenateVps, nara_electoral: readNara, gpo_cdir_presidents: readCdir };
/** The rows of a page, read from its HTML. Throws Refused when the page is not laid out as read here. */
export function readPage(source, html, key = null) {
  if (!READERS[source]) throw new Error(`no reader for ${source}`);
  return READERS[source](String(html), key);
}

/**
 * Ask for a page: given up on after TIMEOUT, tried TRIES times. Returns { body, sha256 (of the body), last_modified }. A request that
 * fails after its tries throws "<url> failed after N attempts: ..." (see `unanswered` in fetch.mjs); HTTP 404 throws the same at once,
 * marked `final`: it is not asked again in the run, but its host is.
 */
export async function askPage(url, { tries = TRIES, timeout = TIMEOUT } = {}) {
  for (let n = 1; ; n++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html' }, signal: AbortSignal.timeout(timeout) });
      // (No page is no answer, not a refused one: the next run asks again. Nor is it the host not answering: its other pages are asked.)
      if (res.status === 404) throw Object.assign(new Error(`${url}\n  failed after ${n} attempt${n === 1 ? '' : 's'}: HTTP 404`), { final: true });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const bytes = Buffer.from(await res.arrayBuffer());
      return { body: bytes.toString('utf8'), sha256: createHash('sha256').update(bytes).digest('hex'), last_modified: res.headers.get('last-modified') };
    } catch (err) {
      if (err.final) throw err;
      if (n >= tries) throw new Error(`${url}\n  failed after ${n} attempts: ${err.message}`);
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

// ---- From the saved rows to who held office ----

const PARTY = { D: 'Democratic', R: 'Republican' };
const PARTY_WORD = { democratic: 'D', democrats: 'D', democrat: 'D', republican: 'R', republicans: 'R' };
/** A name's last word, the way two compilers' spellings of one person meet: "James Earl “Jimmy” Carter", "Joseph R. Biden, Jr." -> carter, biden. */
export function surnameOf(name) {
  const words = String(name).replace(/\[[^\]]*\]|\([^)]*\)|“[^”]*”|"[^"]*"/g, ' ').replace(/,/g, ' ').split(/\s+/).filter(Boolean).filter((w) => !/^(Jr|Sr|II|III|IV)\.?$/i.test(w));
  return (words.at(-1) ?? '').replace(/[^A-Za-zÀ-ÿ'-]/g, '');
}
const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '');
const dayWords = (d) => {
  const [y, m, dd] = d.split('-').map(Number);
  return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${dd}, ${y}`;
};
const footnoteWords = (f) => `${f.mark}. ${f.text ?? ''}`.trim();

/** The presidencies on the House Historian's page, each with its rows: { n, name, short, start, end, how_ended, footnote, rows, gaps }. */
export function presidenciesOf(rows) {
  const out = [];
  for (const row of rows) {
    const number = /^(\d+)\.?$/.exec(bare(row, 0))?.[1];
    const span = serviceOf(bare(row, 3));
    if (!span) throw new Error(`the House Historian's row "${row.text}" has no years of service that can be read`);
    if (number) out.push({ n: Number(number), name: bare(row, 1), rows: [] });
    const p = out.at(-1);
    if (!p) throw new Error(`the House Historian's first row kept, "${row.text}", has no number`);
    p.rows.push({ row, ...span });
  }
  for (const p of out) {
    p.start = p.rows[0].start;
    p.end = p.rows.at(-1).end;
    p.gaps = p.rows.slice(1).flatMap((r, i) => (p.rows[i].end === r.start ? [] : [`${p.rows[i].end ?? 'present'} to ${r.start}`]));
    const last = p.rows.at(-1).row;
    const note = last.footnotes.find((f) => f.cell === 1 && /^(Died in office|Resigned from office)/i.test(f.text ?? ''));
    p.footnote = note ? note.text : null;
    p.how_ended = p.end === null ? null : !note ? 'term' : /^Died/i.test(note.text) ? 'died' : 'resigned';
    p.short = surnameOf(p.name);
  }
  return out;
}

/** The Senate's intervals, in order: { congress, header, parties: [first, second], start, rows }. */
export function intervalsOf(rows) {
  const out = [];
  for (const row of rows) {
    const congress = Number(ORDINAL.exec(row.cells[0])?.[1]);
    const header = row.cells[1];
    let at = out.at(-1);
    if (!at || at.congress !== congress || at.header !== header) {
      const start = slashDay(/\(\s*(\d{1,2}\/\d{1,2}\/\d{4})/.exec(header)?.[1] ?? '');
      out.push((at = { congress, header, shown: row.text.split(' | ')[1], parties: [bare(row, 2), bare(row, 3)], start, rows: [] }));
    }
    at.rows.push(row);
  }
  for (const i of out) {
    // An interval whose header has no day begins at its first row's day.
    i.start ??= slashDay(bare(i.rows[0], 4));
    if (!i.start) throw new Error(`the Senate's interval "${i.header}" of the ${ordinal(i.congress)} Congress has no first day that can be read`);
  }
  return out;
}

/** The party letter for a party as a page names it ("Democrats", "Republican", "[D]"), or null for any other. */
const partyLetter = (word) => PARTY_WORD[String(word).toLowerCase()] ?? null;

/**
 * charts/terms.json, but its schema and data_changed_at, from the saved files. Null when a page it needs is not saved.
 * @param files  { house_presidents, house_party_divisions, senate_party_division, senate_vice_presidents, gpo_cdir_presidents }: each
 *               saved file ({ url, retrieved, sha256, http_last_modified, rows }) or null
 * @param nara   { '<year>': saved file } of NARA's pages
 * @param read   { '<source>': 'YYYY-MM-DD' } the day each weekly page's saved rows were read (its downloaded_at)
 * @param day    the newest day of the data ('YYYY-MM-DD'): a presidency is split at each inauguration up to it, and each list
 *               is held to run to it (internal.terms.cover)
 * @param paths  (source, key) -> the saved file's path
 * Returns { terms, missing: [source], notes: { gaps, party, elections, read, day, held } } (`notes` is what validate.mjs checks
 * with; `held`: [{ term, day, election, detail }], a running presidency's last term ended at an inauguration, and why).
 */
export function termsOf({ files, nara = {}, read = {}, day, paths }) {
  const missing = WEEKLY.filter((k) => !files[k]);
  if (missing.length) return { terms: null, missing, notes: null };
  const ref = (source, key = null) => ({ url: files[source]?.url ?? nara[key]?.url, raw_path: paths(source, key), sha256: (key ? nara[key] : files[source]).sha256 });

  // Presidents and their terms.
  const presidencies = presidenciesOf(files.house_presidents.rows).filter((p) => p.start >= FROM);
  const counts = Map.groupBy(presidencies, (p) => slug(p.short));
  const idOf = (p) => (counts.get(slug(p.short)).length > 1 ? `${slug(p.short)}-${p.n}` : slug(p.short));
  const elections = [];
  for (let y = NARA_FIRST; inaugurationOf(y) <= day; y += 4) elections.push(y);
  const winner = (year) => {
    const file = nara[String(year)];
    const cell = file?.rows.find((r) => r.cells[0] === 'President')?.cells[1] ?? null;
    const m = /^(.*?)\s*\[([A-Z]+)\]$/.exec(cell ?? '');
    return file ? { saved: true, cell, name: m?.[1] ?? null, party: m?.[2] ?? null, file } : { saved: false };
  };
  const vps = files.senate_vice_presidents.rows;
  const party = { missing: [], wrong: [] };
  // Running presidencies whose last term ends at an inauguration that NARA's saved pages do not show them winning (see the head).
  const held = [];
  const terms = [], presidents = [];
  presidencies.forEach((p, i) => {
    const before = presidencies[i - 1] ?? null;
    const id = idOf(p);
    const starts = [p.start];
    let cut = null;
    for (const y of elections.filter((e) => inaugurationOf(e) > p.start && (p.end === null || inaugurationOf(e) < p.end))) {
      const w = p.end === null ? winner(y) : null;
      if (w && !(w.saved && w.name && surnameOf(w.name).toLowerCase() === p.short.toLowerCase())) {
        cut = { day: inaugurationOf(y), election: y, why: w.saved ? `NARA's page of the ${y} election names ${w.cell ?? 'no winner'} as President` : `NARA's page of the ${y} election is not saved` };
        break;
      }
      starts.push(inaugurationOf(y));
    }
    starts.forEach((start, k) => {
      const election = elections.find((y) => inaugurationOf(y) === start) ?? null;
      const by = election === null ? 'succession' : 'election';
      let from = null, letter = null, why = null;
      if (by === 'election') {
        const w = winner(election);
        if (!w.saved) why = { saved: false, detail: `NARA's page of the ${election} election is not saved` };
        else if (!w.name || surnameOf(w.name).toLowerCase() !== p.short.toLowerCase()) why = { saved: true, detail: `NARA's page of the ${election} election names ${w.cell ?? 'no winner'} as President, not ${p.name}` };
        else { letter = w.party; from = { source: NARA, row: w.cell, ...ref(NARA, String(election)) }; }
      } else {
        const row = before && vps.find((r) => surnameOf(bare(r, 0)).toLowerCase() === p.short.toLowerCase() && surnameOf(bare(r, 2)).toLowerCase() === before.short.toLowerCase());
        if (!row) why = { saved: true, detail: `the Senate's list of vice presidents has no row of ${p.name} as vice president to ${before?.name ?? 'the president before'}` };
        else { letter = partyLetter(bare(row, 1)); from = { source: 'senate_vice_presidents', row: row.text, ...ref('senate_vice_presidents') }; if (!letter) why = { saved: true, detail: `the Senate's list gives ${p.name}'s party as ${bare(row, 1)}` }; }
      }
      const term = {
        id: `${slug(p.short)}-${start.slice(0, 4)}`, president: id, start, end: starts[k + 1] ?? cut?.day ?? p.end,
        by, election,
        split: k === 0 ? null : `Term split by OpenGov at the inauguration of ${dayWords(start)}, after the ${election} election (NARA)`,
        party: letter, party_name: letter ? PARTY[letter] ?? letter : null, party_from: from,
      };
      if (why) (why.saved ? party.wrong : party.missing).push({ term: term.id, detail: why.detail });
      terms.push(term);
    });
    if (cut) held.push({ term: terms.at(-1).id, day: cut.day, election: cut.election, detail: `${cut.why}, and the House Historian's page lists ${p.name} as in office with no president after` });
    const first = terms.find((t) => t.president === id);
    presidents.push({
      id, n: p.n, name: p.name, short: p.short, party: first.party, party_name: first.party_name,
      start: p.start, end: p.end, how_ended: p.how_ended,
      dates: { source: 'house_presidents', row: p.rows[0].row.text, rows: p.rows.map((r) => r.row.text), footnote: p.footnote, ...ref('house_presidents') },
      party_from: first.party_from,
    });
  });

  // The Senate: intervals merged into majority periods within a Congress; a period runs to the next one's start.
  const intervals = intervalsOf(files.senate_party_division.rows).filter((i) => i.congress >= FIRST_CONGRESS);
  const periods = [];
  for (const i of intervals) {
    const letter = partyLetter(i.parties[0]);
    const at = periods.at(-1);
    if (at && at.congress === i.congress && at.party_word === i.parties[0]) at.intervals.push(i);
    else periods.push({ congress: i.congress, party_word: i.parties[0], party: letter, start: i.start, intervals: [i] });
  }
  const senate = periods.map((s, k) => {
    const marks = new Map();
    for (const i of s.intervals) for (const r of i.rows) for (const f of r.footnotes) marks.set(f.mark, f);
    return {
      congress: s.congress, start: s.start, end: periods[k + 1]?.start ?? null,
      party: s.party, party_name: s.party ? PARTY[s.party] : s.party_word,
      rows: s.intervals.map((i) => i.shown), notes: [...marks.values()].sort((a, b) => Number(a.mark) - Number(b.mark)).map(footnoteWords),
      ...ref('senate_party_division'),
    };
  });

  // The House: each Congress as first elected; the majority is more than half the seats.
  const house = [];
  let columns = null;
  for (const row of files.house_party_divisions.rows) {
    if (headed('house_party_divisions', row.cells)) { columns = row.cells; continue; }
    if (!columns) throw new Error(`the House Historian's row "${row.text}" comes before any header row`);
    const m = /^(\d+)(?:st|nd|rd|th)\s*\((\d{4})\s*[–—-]\s*(\d{4})\)/.exec(bare(row, 0));
    const n = Number(m?.[1]);
    if (!m || Number(m[2]) !== congressYear(n) || Number(m[3]) !== congressYear(n) + 2) throw new Error(`the House Historian's row "${row.text}" does not give a Congress and the two years it ran`);
    const count = (i) => {
      const t = bare(row, i);
      if (!/^\d+$/.test(t)) throw new Error(`the House Historian's ${columns[i]} of the ${ordinal(n)} Congress is "${row.cells[i]}", not a number of seats`);
      return Number(t);
    };
    const col = (word) => columns.findIndex((c) => partyLetter(c) === word);
    if (col('D') < 0 || col('R') < 0) throw new Error(`the House Historian's table has no column of Democrats and Republicans for the ${ordinal(n)} Congress`);
    const total = count(1), D = count(col('D')), R = count(col('R'));
    const otherCell = bare(row, columns.indexOf('Other'));
    const other = otherCell === '0' ? 0 : [...otherCell.matchAll(/\((\d+)\)/g)].reduce((t, x) => t + Number(x[1]), 0);
    const letter = D * 2 > total ? 'D' : R * 2 > total ? 'R' : null;
    house.push({
      congress: n, start: congressStart(n), end: congressStart(n + 1), party: letter, party_name: letter ? PARTY[letter] : null,
      seats: { total, D, R, other }, row: row.text, footnotes: row.footnotes.map(footnoteWords),
      ...ref('house_party_divisions'),
      calc: 'Majority worked out by OpenGov from the seats as first elected',
    });
  }

  const source = (key, file) => ({ title: SOURCES[key].title, publisher: SOURCES[key].publisher, url: file.url, raw_path: paths(key, null), sha256: file.sha256, retrieved: file.retrieved });
  const sources = Object.fromEntries(WEEKLY.map((k) => [k, source(k, files[k])]));
  sources[NARA] = { title: SOURCES[NARA].title, publisher: SOURCES[NARA].publisher, url: SOURCES[NARA].dataset_page, years: Object.fromEntries(Object.entries(nara).sort().map(([y, f]) => [y, { url: f.url, raw_path: paths(NARA, y), sha256: f.sha256, retrieved: f.retrieved }])) };
  const through = WEEKLY.map((k) => read[k]).filter(Boolean).sort().at(-1) ?? null;
  return {
    terms: { from: FROM, through, presidents, terms, senate, house, sources },
    missing: [],
    notes: { gaps: presidencies.flatMap((p) => p.gaps.map((g) => `${p.name}: ${g}`)), party, elections, read, day, held },
  };
}

/** GPO's presidencies from its 2000 directory: { name, short, start, end }, a row "Do." continuing the one before. */
export function cdirPresidencies(rows) {
  const out = [];
  for (const row of rows) {
    const name = bare(row, 0).replace(/\\\d+\\/g, '').trim();
    const span = serviceOf(row.cells[2].replace(/-\s*$/, '–present'));
    if (!span) throw new Error(`GPO's row "${row.text.trim()}" has no years of service that can be read`);
    if (/^Do\.?$/i.test(name.replace(/\s+/g, ''))) { if (!out.length) throw new Error(`GPO's first row kept, "${row.text.trim()}", is "Do."`); out.at(-1).end = span.end; continue; }
    out.push({ name, short: surnameOf(name), start: span.start, end: span.end });
  }
  return out;
}

/** The rows of a page an answer has that its saved copy did not: what the run summary names, so a person can check them. */
export function newRows(saved, rows) {
  const had = new Set((saved ?? []).map((r) => r.text));
  return rows.filter((r) => !had.has(r.text));
}
