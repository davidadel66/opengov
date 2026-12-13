// The Federal Reserve Board's series for the Charts tab (sources.mjs fed_ddp; the series kept are pinned in FED_DDP).
//
// Each release's data is one zip on its statistical release page (www.federalreserve.gov/releases/<release>/data/), holding the
// release's whole history as one SDMX ("compact") XML file: a <Series> element per series, its header in attributes (SERIES_NAME,
// UNIT, UNIT_MULT, FREQ) and annotations (a short and a long description), and an <Obs> element per period (TIME_PERIOD, OBS_VALUE,
// OBS_STATUS). The Board's own downloads print the same header as "Series Description", "Unit:", "Multiplier:" and "Unique
// Identifier:" (release/dataset/name). Z.1's file is about 620 MB once inflated, more than a string can hold, so the file is read as
// it is inflated, and only the series pinned are kept.
//
// What is kept, per release: rows { series, date, text } for the pinned series, oldest first, each as published (text is
// OBS_VALUE, or the Board's status ND, NA or NC where it published no value: "no data", "not available", "not calculated"); and,
// in the saved file's request, the zip's SHA-256 and size and each series' header as found. fetch.mjs decides when the zip is asked
// for (If-Modified-Since), holds an answer to the saved copy, and writes nothing until every source has answered.

import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { createInflateRaw, crc32 } from 'node:zlib';
import { FED_DDP, fedIdentifier } from './sources.mjs';
import { attempt } from './context-fetch.mjs';

const UA = 'opengov-data-pipeline';

/** The releases kept, in FED_DDP's order. */
export const FED_RELEASES = Object.keys(FED_DDP);

/** The statuses the Board gives an observation with no value: no data, not available, not calculated. A value's status is A. */
export const NO_VALUE = ['ND', 'NA', 'NC'];

/**
 * How a release's rows are saved. A daily series (the Board's frequency code 9, a value each business day: H.15's Treasury yields,
 * H.10's dollar index) is saved one file per calendar year, `<release>/<year>` (data/raw/fed_ddp/H15/2026.json), as Treasury's
 * yield curves are, so that a new business day rewrites only the current year's file and every earlier year stays byte for byte
 * as it was. Every other series of the release is saved in the release's own file, `<release>` (data/raw/fed_ddp/H15.json). The
 * zip is still asked for and read once a run, as one answer, and held to everything saved of the release as one (fetch.mjs).
 */
export const isDaily = (pin) => pin.frequency === '9';
const dailyNames = (release) => new Set(FED_DDP[release].series.filter(isDaily).map((p) => p.name));
/** The release a saved file's key is of: 'H15' for 'H15' and for 'H15/2026'. */
export const releaseOfKey = (key) => String(key).split('/')[0];
/** The key of the saved file a row of a release is kept in: the release's own, or for a daily series its calendar year's. */
export const fedKeyOf = (release, row) => (dailyNames(release).has(row.series) ? `${release}/${row.date.slice(0, 4)}` : release);
/**
 * A release's rows (fedRows) by the saved file each is kept in: Map(key -> rows), the release's own file first, then each year,
 * oldest first; each file's rows in the order fedRows gives them (series by series in FED_DDP's order, oldest first).
 */
export function fedFiles(release, rows) {
  const out = new Map();
  for (const r of rows) {
    const key = fedKeyOf(release, r);
    (out.get(key) ?? out.set(key, []).get(key)).push(r);
  }
  return new Map([...out].sort(([a], [b]) => (a === release ? -1 : b === release ? 1 : a < b ? -1 : a > b ? 1 : 0)));
}

/**
 * Where a file is in a zip, from the zip's central directory: { method (0 stored, 8 deflated), data (its bytes as stored), size
 * (inflated), crc }. Throws when the zip has no such file, or is not a zip.
 */
export function zipEntry(buf, name) {
  if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) throw new Error('the answer is not a zip file');
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('the zip file has no directory: it is cut off');
  let at = buf.readUInt32LE(end + 16);
  const names = [];
  for (let n = buf.readUInt16LE(end + 10); n > 0; n--) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw new Error('the zip file\'s directory is damaged');
    const method = buf.readUInt16LE(at + 10), crc = buf.readUInt32LE(at + 16), stored = buf.readUInt32LE(at + 20), size = buf.readUInt32LE(at + 24);
    const nameLen = buf.readUInt16LE(at + 28), extraLen = buf.readUInt16LE(at + 30), commentLen = buf.readUInt16LE(at + 32), local = buf.readUInt32LE(at + 42);
    const entry = buf.toString('utf8', at + 46, at + 46 + nameLen);
    names.push(entry);
    if (entry === name) {
      if (![0, 8].includes(method)) throw new Error(`${name} is stored in the zip by a method OpenGov does not read (${method})`);
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      if (start + stored > buf.length) throw new Error(`${name} runs past the end of the zip file: it is cut off`);
      return { method, data: buf.subarray(start, start + stored), size, crc };
    }
    at += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error(`the zip file has no ${name} (it has ${names.join(', ') || 'no files'})`);
}

const attrs = (text) => Object.fromEntries([...text.matchAll(/(\w+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/**
 * A reader of a release's SDMX file, fed its text piece by piece (push), that keeps only the series `wanted(dataset, name)` is true
 * for. end() returns { prepared (the file's own date of preparation), series: [{ dataset, name, unit, multiplier, frequency, short,
 * description, obs: [{ status, value, period }] }] }, in the order the file has them. Every other series is passed over as it comes.
 */
export function sdmxReader(wanted) {
  let buf = '', parts = [], state = 'outside', closing = null, dataset = null, prepared = null, current = null;
  const series = [];
  const settle = (text) => {
    for (const m of text.matchAll(/<\w+:DataSet\b[^>]*\bid="([^"]*)"/g)) dataset = m[1];
    const p = /<\w+:Prepared>([^<]*)<\/\w+:Prepared>/.exec(text);
    if (p) prepared = p[1];
  };
  const take = (body) => {
    for (const [, block] of body.matchAll(/<\w+:Annotation>([\s\S]*?)<\/\w+:Annotation>/g)) {
      const type = /<\w+:AnnotationType>([\s\S]*?)<\/\w+:AnnotationType>/.exec(block)?.[1];
      const text = unescape(/<\w+:AnnotationText>([\s\S]*?)<\/\w+:AnnotationText>/.exec(block)?.[1] ?? '');
      if (type === 'Short Description') current.short = text;
      if (type === 'Long Description') current.description = text;
    }
    for (const [, a] of body.matchAll(/<\w+:Obs\s([^>]*?)\/?>/g)) {
      const o = attrs(a);
      current.obs.push({ status: o.OBS_STATUS ?? null, value: o.OBS_VALUE ?? null, period: o.TIME_PERIOD ?? null });
    }
    series.push(current);
  };
  const step = () => {
    for (;;) {
      if (state === 'outside') {
        const m = /<(\w+):Series\s/.exec(buf);
        if (!m) {
          // Between series: what is read of the header and of each dataset's tag is settled, and enough of the end kept that a
          // tag cut short (an element with its text, such as the date the file was prepared) is whole once the rest arrives.
          settle(buf);
          buf = buf.slice(Math.max(0, buf.length - 4096));
          return;
        }
        const end = buf.indexOf('>', m.index);
        if (end < 0) {
          settle(buf.slice(0, m.index));
          buf = buf.slice(m.index);
          return;
        }
        settle(buf.slice(0, m.index));
        const a = attrs(buf.slice(m.index, end));
        closing = `</${m[1]}:Series>`;
        const keep = wanted(dataset, a.SERIES_NAME);
        if (keep) current = { dataset, name: a.SERIES_NAME, unit: a.UNIT ?? null, multiplier: a.UNIT_MULT ?? null, frequency: a.FREQ ?? null, short: null, description: null, obs: [] };
        state = keep ? 'in' : 'skip';
        buf = buf.slice(end + 1);
      } else {
        const at = buf.indexOf(closing);
        if (at < 0) {
          // Only what could be the start of the closing tag stays to be searched again: a series kept sets the rest aside in
          // parts (so a long series is not searched from its start at every piece), one passed over drops it.
          const rest = Math.max(0, buf.length - closing.length + 1);
          if (state === 'in') parts.push(buf.slice(0, rest));
          buf = buf.slice(rest);
          return;
        }
        if (state === 'in') take(parts.join('') + buf.slice(0, at));
        parts = [];
        buf = buf.slice(at + closing.length);
        state = 'outside';
      }
    }
  };
  return {
    push(text) {
      buf += text;
      step();
    },
    end() {
      if (state !== 'outside') throw new Error('the data file ends inside a series: it is cut off');
      return { prepared, series };
    },
  };
}

const NUMBER = /^-?\d+(\.\d+)?$/;
const DAY = /^\d{4}-\d\d-\d\d$/;
const isDay = (iso) => DAY.test(iso) && !Number.isNaN(Date.parse(`${iso}T00:00:00Z`)) && new Date(`${iso}T00:00:00Z`).toISOString().slice(0, 10) === iso;
const some = (list) => `${list.slice(0, 3).join(', ')}${list.length > 3 ? `, and ${list.length - 3} more` : ''}`;
const HEADER = [['description', 'Series Description'], ['unit', 'Unit'], ['multiplier', 'Multiplier'], ['frequency', 'frequency code (FREQ)']];

/**
 * The rows of a release's pinned series in what the reader found: [{ series, date, text }], series by series in FED_DDP's order,
 * each oldest first, from the pin's `from` on. Refused, each with the reason:
 *   - a pinned series given twice;
 *   - a pinned series whose Series Description, Unit, Multiplier or frequency is not the pinned one (a value is never rescaled);
 *   - a period that is not a day, or a day given twice;
 *   - a value with status A that is not a number, or a status other than A, ND, NA and NC.
 * Returns { rows, missing (the names of pinned series the file has none of), columns (each series' header as found) }.
 */
export function fedRows(release, found) {
  const pins = FED_DDP[release].series;
  const rows = [], missing = [], columns = [];
  const where = `The Board's ${FED_DDP[release].title} data file`;
  for (const pin of pins) {
    const mine = found.series.filter((s) => s.dataset === pin.dataset && s.name === pin.name);
    if (!mine.length) { missing.push(pin.name); continue; }
    const id = fedIdentifier(release, pin);
    if (mine.length > 1) throw new Error(`${where} gives the series ${id} ${mine.length} times`);
    const [s] = mine;
    const changed = HEADER.filter(([key]) => s[key] !== pin[key]);
    if (changed.length) throw new Error(`${where} heads the series ${id} differently from the header OpenGov pinned (FED_DDP in src/sources.mjs): ${changed.map(([key, label]) => `${label} "${s[key]}", pinned "${pin[key]}"`).join('; ')}. A changed unit, multiplier or series is never rescaled or taken for the same one, so the answer is not taken; a person compares the Board's new header and moves the pin`);
    columns.push({ identifier: id, dataset: s.dataset, series: s.name, short: s.short, description: s.description, unit: s.unit, multiplier: s.multiplier, frequency: s.frequency });
    const bad = s.obs.filter((o) => !isDay(o.period ?? ''));
    if (bad.length) throw new Error(`${where} gives ${id} ${bad.length} period(s) that are not a day (${some(bad.map((o) => `"${o.period}"`))})`);
    const days = s.obs.map((o) => o.period);
    const twice = [...new Set(days.filter((d, i) => days.indexOf(d) !== i))];
    if (twice.length) throw new Error(`${where} gives ${id} ${twice.length} day(s) twice (${some(twice)})`);
    const odd = s.obs.filter((o) => (o.status === 'A' ? !NUMBER.test(o.value ?? '') : !NO_VALUE.includes(o.status)));
    if (odd.length) throw new Error(`${where} gives ${id} ${some(odd.map((o) => `${o.period} as "${o.value}" with status "${o.status}"`))}: a value with status A must be a number, and the other statuses OpenGov knows are ${NO_VALUE.join(', ')}`);
    const kept = s.obs.filter((o) => !pin.from || o.period >= pin.from).sort((a, b) => (a.period < b.period ? -1 : 1));
    rows.push(...kept.map((o) => ({ series: s.name, date: o.period, text: o.status === 'A' ? o.value : o.status })));
  }
  return { rows, missing, columns };
}

/** The zip's bytes in slices, so a stream can be made of them. */
function* slices(data, size = 1 << 20) {
  for (let at = 0; at < data.length; at += size) yield data.subarray(at, at + size);
}

/**
 * One release's zip, asked for only if it has changed since `since` (an HTTP date, from the manifest), or in full when `since` is
 * null. Returns { notModified: true } on HTTP 304. Otherwise the data file is inflated and read as it comes, and only the pinned
 * series kept: { found: { prepared, series }, last_modified, request: { url, last_modified, zip_sha256, zip_bytes, entry,
 * entry_bytes } }. The Board not answering, or answering with something that is not a zip (a page in its place), is asked again,
 * as any request that fails; neither is a refusal. A zip without the release's data file, or one whose data file is damaged or cut
 * off, is refused by the caller's handling of the error thrown here.
 */
export async function fetchFed(release, since = null) {
  const { file: url, entry } = FED_DDP[release];
  const got = await attempt(url, async (signal) => {
    const res = await fetch(url, { headers: { 'user-agent': UA, ...(since ? { 'if-modified-since': since } : {}) }, signal });
    if (res.status === 304) return { notModified: true };
    // A release's file that is not there is not asked for again in the run, and does not stop the other releases.
    if (res.status === 404) throw Object.assign(new Error('HTTP 404'), { final: true });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = Buffer.from(await res.arrayBuffer());
    if (body.length < 4 || body.readUInt32LE(0) !== 0x04034b50) throw new Error(`the Board answered with ${res.headers.get('content-type') ?? 'no content type'}, not a zip file`);
    return { body, lastModified: res.headers.get('last-modified') };
  }, { timeout: 180_000 });
  if (got.notModified) return got;
  const { body, lastModified } = got;
  const pins = new Set(FED_DDP[release].series.map((p) => `${p.dataset} ${p.name}`));
  const reader = sdmxReader((dataset, name) => pins.has(`${dataset} ${name}`));
  const e = zipEntry(body, entry);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const stream = e.method === 8 ? Readable.from(slices(e.data)).pipe(createInflateRaw()) : Readable.from(slices(e.data));
  let bytes = 0, crc = 0;
  for await (const chunk of stream) {
    bytes += chunk.length;
    crc = crc32(chunk, crc);
    reader.push(decoder.decode(chunk, { stream: true }));
  }
  reader.push(decoder.decode());
  if (bytes !== e.size || crc !== e.crc) throw new Error(`${entry} in the Board's zip does not inflate to the size and checksum its zip records, so it is damaged`);
  return { found: reader.end(), last_modified: lastModified, request: { url, last_modified: lastModified, zip_sha256: createHash('sha256').update(body).digest('hex'), zip_bytes: body.length, entry, entry_bytes: bytes } };
}
