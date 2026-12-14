// Reads an Excel workbook (.xlsx) with nothing but Node's own zlib: an .xlsx file is a zip of XML. Used for the
// Census Bureau's state finance table (census.mjs) and for OMB's Historical Tables and Public Budget Database (omb.mjs).
// Only the first worksheet is read, each cell as the text the file holds: a shared string, or the number as written.

import { inflateRawSync } from 'node:zlib';

/**
 * The files of a zip archive, each as { size (unpacked, as its directory gives it), bytes: () => its contents }, unpacked only when
 * asked for: a large archive (GovInfo's Bill Status, billstatus.mjs) is read a file at a time rather than held unpacked whole.
 */
export function zipEntries(buf) {
  const files = new Map();
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Not a zip file');
  let at = buf.readUInt32LE(end + 16);
  for (let n = buf.readUInt16LE(end + 10); n > 0; n--) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw new Error('Corrupt zip directory');
    const method = buf.readUInt16LE(at + 10), packed = buf.readUInt32LE(at + 20), size = buf.readUInt32LE(at + 24);
    const nameLen = buf.readUInt16LE(at + 28), extraLen = buf.readUInt16LE(at + 30), commentLen = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.toString('utf8', at + 46, at + 46 + nameLen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + packed);
    files.set(name, { size, bytes: () => (method === 0 ? data : inflateRawSync(data)) });
    at += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

/** Read named files out of a zip archive. */
export const unzip = (buf) => new Map([...zipEntries(buf)].map(([name, e]) => [name, e.bytes()]));

const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/**
 * The first worksheet of a workbook as [{ row, cells: { column letter: text } }].
 * `row` is the row's own number in the worksheet (its r attribute). A worksheet leaves out rows that
 * are empty, so a row's position in the file is not its number.
 */
export function readSheet(xlsx) {
  const files = unzip(xlsx);
  const strings = [...files.get('xl/sharedStrings.xml').toString('utf8').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => unescape(m[1].replace(/<[^>]+>/g, '')));
  const sheet = files.get('xl/worksheets/sheet1.xml').toString('utf8');
  let last = 0;
  return [...sheet.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)].map(([, rowAttrs, body]) => {
    // A row without a number of its own is the one after the row before it.
    const row = (last = Number(/\br="(\d+)"/.exec(rowAttrs)?.[1] ?? last + 1));
    const cells = {};
    for (const [, col, attrs, cell] of (body ?? '').matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const v = /<v>([\s\S]*?)<\/v>/.exec(cell ?? '');
      if (v) cells[col] = /t="s"/.test(attrs) ? strings[Number(v[1])] : unescape(v[1]);
    }
    return { row, cells };
  });
}
