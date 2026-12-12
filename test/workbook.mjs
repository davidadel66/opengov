// An Excel workbook (.xlsx) made in a test: a zip, stored uncompressed, holding one worksheet. Every cell is written as
// text of its own (t="str"), so src/xlsx.mjs reads back exactly the text it was given; rows with no cells are written
// empty. `rows` are as OpenGov saves a workbook: [{ line (the worksheet row), cells: { column letter: text } }].

/** A zip archive with its files stored uncompressed. */
export function zip(files) {
  const local = [], central = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name), data = Buffer.from(text);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(n.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(n.length, 28);
    entry.writeUInt32LE(offset, 42);
    local.push(head, n, data);
    central.push(entry, n);
    offset += 30 + n.length + data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, dir, end]);
}

const escape = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The workbook whose first worksheet holds `rows`. */
export function workbookOf(rows) {
  const xml = rows.map((r) => {
    const cells = Object.entries(r.cells).map(([col, text]) => `<c r="${col}${r.line}" t="str"><v>${escape(text)}</v></c>`).join('');
    return cells ? `<row r="${r.line}">${cells}</row>` : `<row r="${r.line}"/>`;
  });
  return zip({
    'xl/sharedStrings.xml': '<sst></sst>',
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${xml.join('')}</sheetData></worksheet>`,
  });
}

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
