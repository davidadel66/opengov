// Federal money bills of the current Congress, from GovInfo's Bill Status bulk data (BILLSTATUS): one XML file per bill or
// resolution, published by the Government Publishing Office with the Library of Congress, keyless and in the public domain
// (17 U.S.C. 105). Read here into bills/federal-119.json (build.mjs) for the Bills tab.
//
// GovInfo lists each kind of measure of a Congress in a JSON listing, /bulkdata/json/BILLSTATUS/<congress>/<type>, which names
// every file with its size and the minute it last changed ("12-Dec-2026 20:21"), and a zip of all of them. A run reads the eight
// listings (bills, joint, concurrent and simple resolutions of each chamber) and then only what changed:
//   - a kind with no saved copy is read from its zip (zipEntries, xlsx.mjs: a file at a time), as is a kind with more than ZIP_FROM changed files;
//     a file the zip may be older than (one changed at or after the zip's minute, or of another size) is asked for on its own;
//   - otherwise each file whose minute or size differs from the saved copy's, or that is new, is asked for on its own, two at a time.
// Each listing or file is given up on after TIMEOUT and tried TRIES times; a host that does not answer is not asked again in the run
// (fetch.mjs). A zip (the H.R. zip is about 35 MB) is given ZIP_TIMEOUT and asked for once: one not answered keeps its kind's saved
// copy, and no further zip is asked for in the run, but the other kinds' listings and files are (fetch.mjs). What is saved, one file
// per kind, data/raw/govinfo_billstatus/119-<type>.json, is { listing_url, retrieved,
// files: [{ name, last_modified (as the listing prints it), size, sha256 (of the XML), selected, record | null }] }: the rows read,
// never the XML and never a bill's text. A kind is saved only when every file its listing names has been read, so the saved file
// always has every file listed; a file that cannot be read keeps the kind's saved copy for the run (fetch.mjs reports it).
// A refusal (Refused) is of one of two kinds: a listing that has lost a file of the saved copy (`lost`: the lost-entry rule, which
// fails the run when it repeats in the next), or a listing or file laid out another way (reported on every run, never a failure).
//
// What is kept of a bill (`record`, for a selected one only): its titles' display title, the day introduced, the chamber, the
// sponsor, how many cosponsors it has (those not withdrawn), the committees Bill Status lists for it, its policy area, the
// actions the Library of Congress records with its numeric action codes, the latest action, the laws it lists, its CBO cost
// estimates as links (CBO's dollar amounts are never in Bill Status, and never here), and a link to its newest text.
// Each rule is written below (SELECTION, STAGE_RULE), and both go into the export in words.

import { createHash } from 'node:crypto';
import { zipEntries } from './xlsx.mjs';

const UA = 'opengov-data-pipeline';

/** The Congress read: the 119th (3 January 2025 to 3 January 2027). Moved by a person once a new Congress begins (CONTRIBUTING). */
export const CONGRESS = 119;
/** Every kind of measure GovInfo lists: bills and joint resolutions (the kinds that can become law), then the resolutions. */
export const TYPES = ['hr', 's', 'hjres', 'sjres', 'hconres', 'sconres', 'hres', 'sres'];
/** The kinds a bill is selected from: a bill or a joint resolution. */
export const BILL_TYPES = ['hr', 's', 'hjres', 'sjres'];
/** The committees that select a bill: Appropriations, Budget, Ways and Means (House) and Finance (Senate). */
export const COMMITTEES = ['hsap00', 'ssap00', 'hsbu00', 'ssbu00', 'hswm00', 'ssfi00'];
/** The policy areas that select a bill. */
export const POLICY_AREAS = ['Economics and Public Finance', 'Taxation'];
/** Each listing or file: given up on after 20 seconds, and tried twice. */
export const TIMEOUT = 20_000;
export const TRIES = 2;
/**
 * A zip: given up on after 2 minutes, and asked for once. The H.R. zip is about 35 MB (13 seconds with its listing on a laptop); a
 * zip not answered is asked for again in the next run, so a second try would only double the wait when GovInfo does not answer.
 */
export const ZIP_TIMEOUT = 120_000;
export const ZIP_TRIES = 1;
/** Requests to GovInfo at once, for the files asked for one by one. */
export const AT_ONCE = 2;
/**
 * A kind with more changed files than this is read from its zip, one request, rather than file by file. GovInfo changes 6 to 524
 * files of the Congress a day, so an ordinary day asks for each one on its own (a few MB; the H.R. zip alone is about 35 MB); a day
 * GovInfo remakes most of its files (a new version of Bill Status) takes the zips.
 */
export const ZIP_FROM = 1000;

export const BULK = 'https://www.govinfo.gov/bulkdata';
export const listingUrl = (type) => `${BULK}/json/BILLSTATUS/${CONGRESS}/${type}`;
export const fileUrl = (type, name) => `${BULK}/BILLSTATUS/${CONGRESS}/${type}/${name}`;
export const zipName = (type) => `BILLSTATUS-${CONGRESS}-${type}.zip`;
export const zipUrl = (type) => fileUrl(type, zipName(type));
export const fileName = (type, number) => `BILLSTATUS-${CONGRESS}${type}${number}.xml`;
/** The key of a kind's saved file: data/raw/govinfo_billstatus/119-hr.json. */
export const keyOf = (type) => `${CONGRESS}-${type}`;
/** A bill's id in the export and the site's address: 119-hr-1968. */
export const billId = (type, number) => `${CONGRESS}-${type}-${number}`;

/** 119 -> "119th". */
const ordinal = (n) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
/** The Congress in session on a day: the nth began on 3 January of its first year (the Twentieth Amendment, from the 74th). */
export const congressOn = (day) => {
  const d = String(day).slice(0, 10), year = Number(d.slice(0, 4));
  const first = year % 2 === 1 ? year : year - 1;
  const n = (first - 1789) / 2 + 1;
  return d >= `${first}-01-03` ? n : n - 1;
};
export const congressStart = (n) => `${1789 + 2 * (n - 1)}-01-03`;

/** The rule bills are selected by, in words (the export's `selection`). */
export const SELECTION = [
  `A bill or joint resolution of the ${ordinal(CONGRESS)} Congress is kept when any of these holds.`,
  `One of these committees is among those Bill Status lists for it: ${COMMITTEES.join(', ')} (Appropriations, Budget, Ways and Means, Finance).`,
  `Its policy area is ${POLICY_AREAS.join(' or ')}.`,
  'It has a CBO cost estimate.',
  'It lists a law.',
].join(' ');

/** The rule a bill's stage is read by, in words (the export's `stage_rule`): OpenGov's reading of the actions and laws. */
export const STAGE_RULE = [
  "OpenGov's reading of the actions the Library of Congress records for a bill with its numeric action codes, and of the laws Bill Status lists for it. The first that applies:",
  'law, an action of type BecameLaw coded 36000 or 41000 (it became a public or private law);',
  'vetoed, an action of type Veto, or of type President coded 31000 (vetoed by the President);',
  'passed_both, Floor actions coded 8000 (passed in the House) and 17000 (passed in the Senate), or a President action coded 28000 (presented to the President);',
  'passed_one, a Floor action coded 8000 or 17000;',
  'reported, a Committee action coded 5000, 1010 or 14000 (reported by a committee);',
  'introduced, otherwise.',
  'stage_date is the day of the action that decides it: the later passage for passed_both, the first such action otherwise, and the day introduced for introduced.',
  'A law Bill Status lists that no action of the bill records does not change its stage.',
].join(' ');

/**
 * A refused answer: a listing or file not laid out as read here, or not the file it should be (asking again would get the same), or,
 * with `lost`, a listing that has lost a file the saved copy has (the lost-entry rule).
 */
export class Refused extends Error {
  constructor(message, { lost = false } = {}) {
    super(message);
    this.lost = lost;
  }
}
const refuse = (message, how) => { throw new Refused(message, how); };

// ---- Reading GovInfo's listing ----

const LISTED = /^\d{2}-[A-Z][a-z]{2}-\d{4} \d{2}:\d{2}$/;
const MONTHS = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
/** The listing's "12-Dec-2026 20:21" as a number of minutes that sorts in time (the listing's own clock, whatever its zone). */
export const minuteOf = (text) => {
  const [, d, m, y, hh, mm] = /^(\d{2})-([A-Z][a-z]{2})-(\d{4}) (\d{2}):(\d{2})$/.exec(text) ?? [];
  return MONTHS[m] ? Date.UTC(Number(y), MONTHS[m] - 1, Number(d), Number(hh), Number(mm)) / 60_000 : NaN;
};

/**
 * A kind's listing as GovInfo answers it ({ files: [{ name, folder, fileExtension, formattedLastModifiedTime, size, link, ... }] }), read
 * into { files: [{ name, number, last_modified, size }] (by number), zip: { last_modified, size } | null }. Refused when it is not laid
 * out so, names a file that is not a Bill Status file of the kind, links it elsewhere, or names one twice.
 */
export function readListing(body, type) {
  let json;
  try { json = JSON.parse(body); } catch { refuse(`the listing of ${type} is not JSON`); }
  if (!Array.isArray(json?.files)) refuse(`the listing of ${type} has no list of files`);
  const NAME = new RegExp(`^BILLSTATUS-${CONGRESS}${type}([1-9]\\d*)\\.xml$`);
  const files = [];
  let zip = null;
  for (const f of json.files) {
    if (!f || typeof f.name !== 'string') refuse(`the listing of ${type} has an entry with no name`);
    if (f.folder) refuse(`the listing of ${type} names a folder, ${f.name}: it is not laid out as a list of files`);
    if (!LISTED.test(f.formattedLastModifiedTime ?? '')) refuse(`the listing of ${type} gives ${f.name} no time of change as "12-Dec-2026 20:21": "${f.formattedLastModifiedTime}"`);
    if (!Number.isInteger(f.size) || f.size <= 0) refuse(`the listing of ${type} gives ${f.name} no size in bytes: ${f.size}`);
    if (f.link !== fileUrl(type, f.name)) refuse(`the listing of ${type} links ${f.name} to ${f.link}, not ${fileUrl(type, f.name)}`);
    if (f.name === zipName(type)) { zip = { last_modified: f.formattedLastModifiedTime, size: f.size }; continue; }
    const m = NAME.exec(f.name);
    if (!m) refuse(`the listing of ${type} names a file that is not a Bill Status file of the ${ordinal(CONGRESS)} Congress's ${type}: ${f.name}`);
    files.push({ name: f.name, number: Number(m[1]), last_modified: f.formattedLastModifiedTime, size: f.size });
  }
  files.sort((a, b) => a.number - b.number);
  const twice = files.filter((f, i) => i && f.number === files[i - 1].number);
  if (twice.length) refuse(`the listing of ${type} names ${twice.map((f) => f.name).join(', ')} twice`);
  return { files, zip };
}

// ---- Reading a bill's XML ----

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => (e[0] !== '#' ? ENTITY[e] ?? m : String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))));
/** Elements of <bill> that nothing here reads: passed over whole as they come (summaries, amendments, subjects...). */
const PASSED_OVER = new Set(['summaries', 'amendments', 'relatedBills', 'subjects', 'titles', 'cdata', 'constitutionalAuthorityStatementText', 'committeeReports', 'notes', 'legislationUrl', 'updateDateIncludingText', 'onBehalfOfSponsor']);
const TOKEN = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<(\/?)([A-Za-z_][\w.:-]*)[^>]*?(\/?)>/g;

/**
 * An XML document as a tree of { name, children, text }, its elements' attributes left out (Bill Status has none that matter).
 * The children of <bill> named in PASSED_OVER are passed over. Throws Refused when the document is not well formed.
 */
export function parseXml(xml) {
  const root = { name: null, children: [], text: '' };
  const stack = [root];
  // `skip`: the element being passed over, and how many of that name are open inside it.
  let at = 0, skip = null, depth = 0;
  TOKEN.lastIndex = 0;
  for (let m; (m = TOKEN.exec(xml)); ) {
    const top = stack.at(-1);
    if (!skip && m.index > at) top.text += unescape(xml.slice(at, m.index));
    at = TOKEN.lastIndex;
    if (m[1] !== undefined) { if (!skip) top.text += m[1]; continue; }
    const name = m[3];
    if (name === undefined) continue; // a comment, the declaration, a doctype
    if (skip) {
      if (name === skip && m[2]) depth--;
      else if (name === skip && !m[4]) depth++;
      if (depth === 0) skip = null;
      continue;
    }
    if (m[2]) {
      if (top.name !== name) refuse(`the XML closes <${name}> where <${top.name}> is open`);
      stack.pop();
      continue;
    }
    if (top.name === 'bill' && PASSED_OVER.has(name)) {
      if (!m[4]) { skip = name; depth = 1; }
      continue;
    }
    const node = { name, children: [], text: '' };
    top.children.push(node);
    if (!m[4]) stack.push(node);
  }
  if (skip || stack.length !== 1) refuse(`the XML ends with <${skip ?? stack.at(-1).name}> still open`);
  if (root.children.length !== 1) refuse('the XML has no single root element');
  return root.children[0];
}
const kid = (node, name) => node?.children.find((c) => c.name === name) ?? null;
const kids = (node, name) => node?.children.filter((c) => c.name === name) ?? [];
/** The text of the element at a path ('sponsors/item'), trimmed; null when it is not there or empty. */
const textAt = (node, path) => {
  let n = node;
  for (const p of path.split('/')) n = kid(n, p);
  const t = n?.text.trim();
  return t ? t : null;
};
const items = (node, path) => {
  let n = node;
  const parts = path.split('/');
  for (const p of parts.slice(0, -1)) n = kid(n, p);
  return kids(n, parts.at(-1));
};

/** The law types Bill Status gives, and the export's word for each. */
export const LAW_TYPES = { 'Public Law': 'public', 'Private Law': 'private' };
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A bill's Bill Status XML read into what is kept of it (see the head of this file). Refused when it is not the Bill Status file of
 * the bill asked for (another Congress, type or number), or lacks what every file has: a title, the day introduced, a sponsor.
 */
export function readBill(xml, { type, number }) {
  const root = parseXml(xml);
  if (root.name !== 'billStatus') refuse(`${fileName(type, number)} is not a Bill Status file: its root is <${root.name}>`);
  const b = kid(root, 'bill');
  if (!b) refuse(`${fileName(type, number)} has no <bill>`);
  const said = [textAt(b, 'congress'), textAt(b, 'type'), textAt(b, 'number')];
  if (said[0] !== String(CONGRESS) || (said[1] ?? '').toLowerCase() !== type || said[2] !== String(number)) refuse(`${fileName(type, number)} is the Bill Status of ${said.map((s) => s ?? '?').join(' ')}, not of ${CONGRESS} ${type.toUpperCase()} ${number}`);
  const title = textAt(b, 'title'), introduced = textAt(b, 'introducedDate');
  if (!title) refuse(`${fileName(type, number)} has no title`);
  if (!DAY.test(introduced ?? '')) refuse(`${fileName(type, number)} has no day introduced: "${introduced}"`);
  const sponsor = items(b, 'sponsors/item')[0];
  if (!sponsor || !textAt(sponsor, 'fullName')) refuse(`${fileName(type, number)} has no sponsor`);
  const laws = items(b, 'laws/item').map((l) => ({ type: textAt(l, 'type'), number: textAt(l, 'number') }));
  for (const l of laws) if (!LAW_TYPES[l.type] || !/^\d+-\d+$/.test(l.number ?? '')) refuse(`${fileName(type, number)} lists a law that is not a public or private law with a number: ${l.type} ${l.number}`);
  const actions = items(b, 'actions/item')
    .filter((a) => textAt(a, 'sourceSystem/code') === '9' && /^\d+$/.test(textAt(a, 'actionCode') ?? ''))
    .map((a) => ({ date: textAt(a, 'actionDate'), type: textAt(a, 'type'), code: textAt(a, 'actionCode'), text: textAt(a, 'text') }));
  for (const a of actions) if (!DAY.test(a.date ?? '') || !a.type) refuse(`${fileName(type, number)} has an action of the Library of Congress with no day or type: ${JSON.stringify(a)}`);
  // The newest text: Bill Status lists the versions newest first (a law's own text last); the first link of the first listed.
  const version = items(b, 'textVersions/item').find((v) => items(v, 'formats/item').some((f) => textAt(f, 'url')));
  const links = version ? items(version, 'formats/item').map((f) => ({ url: textAt(f, 'url'), type: textAt(f, 'type') })).filter((f) => f.url) : [];
  const latest = kid(b, 'latestAction');
  const district = textAt(sponsor, 'district');
  return {
    title,
    introduced,
    origin_chamber: textAt(b, 'originChamber'),
    sponsor: { name: textAt(sponsor, 'fullName'), bioguide: textAt(sponsor, 'bioguideId'), party: textAt(sponsor, 'party'), state: textAt(sponsor, 'state'), district: district === null ? null : Number(district) },
    // Cosponsors who have withdrawn are left out of the count, as Congress.gov counts them.
    cosponsors: items(b, 'cosponsors/item').filter((c) => !textAt(c, 'sponsorshipWithdrawnDate')).length,
    committees: items(b, 'committees/item').map((c) => ({ code: textAt(c, 'systemCode'), name: textAt(c, 'name'), chamber: textAt(c, 'chamber') })),
    policy_area: textAt(b, 'policyArea/name'),
    actions,
    latest_action: latest ? { date: textAt(latest, 'actionDate'), text: textAt(latest, 'text') } : null,
    laws,
    // Links only: Bill Status gives each estimate's page, never an amount.
    cbo: items(b, 'cboCostEstimates/item').map((c) => ({ date: textAt(c, 'pubDate'), title: textAt(c, 'title'), version: textAt(c, 'description'), url: textAt(c, 'url') })),
    text_url: (links.find((f) => !f.type) ?? links[0])?.url ?? null,
  };
}

/** Whether a bill is selected (SELECTION): a bill or joint resolution with a money committee, a money policy area, a CBO estimate or a law. */
export const isSelected = (type, record) => BILL_TYPES.includes(type) && Boolean(record) && (record.committees.some((c) => COMMITTEES.includes(c.code)) || POLICY_AREAS.includes(record.policy_area) || record.cbo.length > 0 || record.laws.length > 0);

/** A bill's stage and the day of the action that decides it, by STAGE_RULE. */
export function stageOf(record) {
  const first = (pred) => record.actions.filter(pred).map((a) => a.date).sort()[0] ?? null;
  const law = first((a) => a.type === 'BecameLaw' && ['36000', '41000'].includes(a.code));
  if (law) return { stage: 'law', stage_date: law };
  // Only an action makes the stage `law`. Bill Status can list a law that no action of the bill records (in the 119th
  // Congress, H.R. 766 lists Public Law 119-120, which S. 766's own BecameLaw action records), so a listed law alone
  // never moves the stage; the site shows such a law with a caveat (`law_unrecorded`).
  const veto = first((a) => a.type === 'Veto' || (a.type === 'President' && a.code === '31000'));
  if (veto) return { stage: 'vetoed', stage_date: veto };
  const house = first((a) => a.type === 'Floor' && a.code === '8000'), senate = first((a) => a.type === 'Floor' && a.code === '17000');
  if (house && senate) return { stage: 'passed_both', stage_date: house > senate ? house : senate };
  const presented = first((a) => a.type === 'President' && a.code === '28000');
  if (presented) return { stage: 'passed_both', stage_date: presented };
  if (house || senate) return { stage: 'passed_one', stage_date: house ?? senate };
  const reported = first((a) => a.type === 'Committee' && ['5000', '1010', '14000'].includes(a.code));
  if (reported) return { stage: 'reported', stage_date: reported };
  return { stage: 'introduced', stage_date: record.introduced };
}

// ---- Asking GovInfo ----

/**
 * Ask for a listing, a file or a zip: given up on after TIMEOUT, tried TRIES times (a zip: ZIP_TIMEOUT, ZIP_TRIES, passed by readType).
 * Returns the body as a Buffer. A request that fails after its tries throws "<url> failed after N attempts: ..." (`unanswered` in
 * fetch.mjs); HTTP 404 throws the same at once, marked `final`: not asked again, but its host is.
 */
export async function askGovInfo(url, { tries = TRIES, timeout = TIMEOUT } = {}) {
  // A listing is JSON only when asked for as JSON: asked for otherwise, GovInfo answers its web page (HTML) at the same address.
  const headers = { 'user-agent': UA, ...(url.startsWith(`${BULK}/json/`) ? { accept: 'application/json' } : {}) };
  for (let n = 1; ; n++) {
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(timeout) });
      if (res.status === 404) throw Object.assign(new Error(`${url}\n  failed after ${n} attempt${n === 1 ? '' : 's'}: HTTP 404`), { final: true });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      if (err.final) throw err;
      if (n >= tries) throw new Error(`${url}\n  failed after ${n} attempt${n === 1 ? '' : 's'}: ${err.message}`);
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

/** Run `work` on each item, `n` at a time; the first error stops the rest from being started, and is thrown once all have settled. */
async function inTurn(list, n, work) {
  let next = 0, failed = null;
  const one = async () => {
    while (!failed && next < list.length) {
      const item = list[next++];
      try { await work(item); } catch (err) { failed ??= err; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, one));
  if (failed) throw failed;
}

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

/**
 * One kind's listing, and the files it names that changed since the saved copy, read into the saved file's entries.
 * @param type   'hr', 's', ...
 * @param saved  the saved file ({ listing_url, retrieved, files }) or null
 * @param ask    (url, { timeout, tries }?) => Buffer (askGovInfo, counted by fetch.mjs)
 * @param heldTo (savedFiles, listedFiles) => the entries of the saved copy the listing has lost (lostEntries in validate.mjs)
 * @param zips   null, or why no zip is asked for in this run (a zip not answered earlier in it): a kind that needs its zip then waits
 * @returns { same: true } when the listing names exactly the saved files, unchanged; else { files (the entries to save, by number),
 *   read (how many files were read in this run), zip (true when read from its zip) }
 * Throws Refused for a listing or file laid out another way, or (`lost`) a listing that has lost a file; the request's error when
 * GovInfo does not answer, marked `zip` when it is the zip that was not answered (its listing was); and an error that begins
 * "not asked for" for a kind that needs its zip while `zips` says why none is asked for.
 */
export async function readType(type, saved, { ask, heldTo, log = () => {}, zips = null }) {
  const listing = readListing((await ask(listingUrl(type))).toString('utf8'), type);
  if (saved) {
    // (A listing with fewer than half the saved files has lost some: every file has a name of its own.)
    const lost = heldTo(saved.files, listing.files);
    if (lost.length) refuse(`the listing of ${type} lacks ${lost.length} ${lost.length === 1 ? 'file' : 'files'} that the saved copy has (${lost.slice(0, 6).join(', ')}${lost.length > 6 ? ', ...' : ''}). A listing that has lost a bill is taken for a cut-off listing, so the saved copy is kept. If GovInfo has really withdrawn it, delete the saved file to accept the listing`, { lost: true });
  } else if (!listing.files.length) {
    refuse(`the listing of ${type} names no file, so nothing is saved for this kind until it names one`);
  }
  const had = new Map((saved?.files ?? []).map((f) => [f.name, f]));
  const due = listing.files.filter((f) => { const h = had.get(f.name); return !h || h.last_modified !== f.last_modified || h.size !== f.size; });
  if (!due.length) return { same: true };
  // Each file to read, by name: () => its bytes. A file of the zip is unpacked only as it is read, so a kind's zip is never held
  // unpacked whole (GovInfo's H.R. zip unpacks to about 160 MB).
  const got = new Map();
  const viaZip = !saved || due.length > ZIP_FROM;
  if (viaZip) {
    if (!listing.zip) refuse(`the listing of ${type} names no zip, ${zipName(type)}`);
    const one = due.length === 1;
    const why = `its listing names ${due.length} ${one ? 'file' : 'files'} to read, ${saved ? `more than ${ZIP_FROM}` : 'and no copy of this kind is saved'}, so ${one ? 'it is' : 'they are'} read from ${zipName(type)}`;
    if (zips) throw new Error(`not asked for: ${zipName(type)}, because ${zips} (${why})`);
    let entries;
    try {
      entries = zipEntries(await ask(zipUrl(type), { timeout: ZIP_TIMEOUT, tries: ZIP_TRIES }));
    } catch (err) {
      // GovInfo answered the listing but not the zip: said as it is, so the run does not take GovInfo for silent (fetch.mjs).
      if (/ failed after \d+ attempts?: /.test(err.message)) throw Object.assign(new Error(`${err.message}. GovInfo answered the listing of ${type}, but not ${zipName(type)} within ${ZIP_TIMEOUT / 1000} seconds (${why}). The zip is asked for again in the next run`), { zip: true, final: Boolean(err.final) });
      refuse(`${zipName(type)} could not be read as a zip: ${err.message}`);
    }
    const byName = new Map([...entries].map(([name, entry]) => [name.split('/').at(-1), entry]));
    const zipped = minuteOf(listing.zip.last_modified);
    // A file of the zip is taken when it is the listed size and the listing dates it before the zip's minute; another is asked for.
    for (const f of due) {
      const entry = byName.get(f.name);
      if (entry && entry.size === f.size && minuteOf(f.last_modified) < zipped) got.set(f.name, entry.bytes);
    }
    log(`  ${zipName(type)}: ${got.size} of ${due.length} files to read taken from the zip`);
  }
  await inTurn(due.filter((f) => !got.has(f.name)), AT_ONCE, async (f) => {
    const bytes = await ask(fileUrl(type, f.name));
    got.set(f.name, () => bytes);
  });
  const files = listing.files.map((f) => {
    if (!got.has(f.name)) return had.get(f.name);
    let bytes, record;
    try {
      bytes = got.get(f.name)();
      record = readBill(bytes.toString('utf8'), { type, number: f.number });
    } catch (err) {
      if (err instanceof Refused) throw err;
      throw new Refused(`${f.name} could not be read: ${err.message}`);
    }
    const selected = isSelected(type, record);
    // (The size is the file's as read: where the listing gave another, the next run asks for it again.)
    return { name: f.name, last_modified: f.last_modified, size: bytes.length, sha256: sha(bytes), selected, record: selected ? record : null };
  });
  return { files, read: got.size, zip: viaZip };
}

// ---- The export ----

/**
 * bills/federal-119.json, but its data_changed_at, from the saved files. Null while a kind's file is not saved: the Bills tab then
 * keeps its placeholder, and the check of the listings is not run.
 * @param files  { type: saved file | null }
 * @param paths  (type) -> the saved file's path
 * @param titles { title, publisher } of the source (sources.mjs)
 */
export function billsOf({ files, paths, source }) {
  const missing = TYPES.filter((t) => !files[t]);
  if (missing.length) return { bills: null, missing };
  const committees = {};
  const bills = [];
  let listed = 0, read = 0;
  for (const type of TYPES) {
    const file = files[type];
    for (const f of file.files) {
      listed++;
      if (f.sha256) read++;
      if (!f.selected || !f.record) continue;
      const r = f.record, number = Number(/(\d+)\.xml$/.exec(f.name)[1]);
      for (const c of r.committees) committees[c.code] ??= { name: c.name, chamber: c.chamber };
      bills.push({
        id: billId(type, number), type, number, title: r.title, introduced: r.introduced, origin_chamber: r.origin_chamber,
        sponsor: r.sponsor, cosponsors: r.cosponsors,
        committees: r.committees.map((c) => c.code), policy_area: r.policy_area,
        ...stageOf(r),
        latest_action: r.latest_action,
        actions: r.actions,
        laws: r.laws.map((l) => ({ type: LAW_TYPES[l.type], number: l.number })),
        cbo: r.cbo,
        text_url: r.text_url,
        verify_url: fileUrl(type, f.name),
        raw_path: paths(type), sha256: f.sha256, last_modified: f.last_modified,
      });
    }
  }
  return {
    bills: {
      congress: CONGRESS,
      source: { key: source.key, title: source.title, publisher: source.publisher, terms: source.terms, listing_urls: TYPES.map(listingUrl) },
      selection: SELECTION,
      stage_rule: STAGE_RULE,
      // Calculated by OpenGov from the saved listings: every file listed, those read, and the bills selected.
      counts: { listed, read, selected: bills.length },
      committees: Object.fromEntries(Object.entries(committees).sort(([a], [b]) => (a < b ? -1 : 1))),
      bills,
    },
    missing: [],
  };
}
