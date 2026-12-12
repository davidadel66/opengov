// The Census workbook reader, on a small workbook made here: an .xlsx is a zip of XML.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseStateTotals, worksheetRows, ROW_NUMBERS } from '../src/census.mjs';
import { readSheet } from '../src/xlsx.mjs';
import { budgetTree } from '../src/build.mjs';

/** A zip archive with its files stored uncompressed. */
function zip(files) {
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

const letters = (i) => (i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(64 + Math.floor(i / 26)) + String.fromCharCode(65 + (i % 26)));
const STATES = ['United States', ...Array.from({ length: 50 }, (_, i) => `State ${i + 1}`)];

/**
 * A workbook laid out like the Bureau's: a title in row 1, nothing in row 4 (so the sheet has no
 * element for it), state names in row 5, and the table from row 6. `rows` is [worksheet row, label, value].
 */
function workbook(rows, { selfClosingRow } = {}) {
  const strings = [];
  const str = (s) => `<c r="@" t="s"><v>${strings.push(s) - 1}</v></c>`;
  const at = (cell, col, row) => cell.replace('@', `${col}${row}`);
  const line = (n, cells) => `<row r="${n}" spans="1:52">${cells.map((c, i) => at(c, letters(i), n)).join('')}</row>`;
  const xml = [
    line(1, [str('Table 1.  State Government Finances by State: 2030')]),
    line(2, [str('(Thousands of Dollars)')]),
    line(3, [str('Example &amp; test')]),
    ...(selfClosingRow ? ['<row r="4" spans="1:52"/>'] : []),
    line(5, [str('Item'), ...STATES.map(str)]),
    // A value given as text ("X", or anything else a cell might hold) goes in one column as text; the rest get 7.
    ...rows.map(([n, label, value]) => line(n, [str(label), ...STATES.map((_, i) => (typeof value === 'string' && i === 2 ? str(value) : `<c r="@"><v>${typeof value === 'string' ? 7 : value + i}</v></c>`))])),
    line(rows.at(-1)[0] + 3, [str('X - Not available.')]),
    line(rows.at(-1)[0] + 4, [str('Last Revised:  September 16, 2025')]),
  ];
  return zip({
    'xl/sharedStrings.xml': `<sst>${strings.map((s) => `<si><t xml:space="preserve">${s}</t></si>`).join('')}</sst>`,
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${xml.join('')}</sheetData></worksheet>`,
  });
}

// 62 table rows from worksheet row 6 on, with a blank worksheet row (no element) after the first ten.
// The Bureau indents a label with non-breaking spaces, five for each level of the outline.
const indented = (level, label) => '\u00a0'.repeat(5 * level) + label;
const TABLE = Array.from({ length: 62 }, (_, i) => [i < 10 ? 6 + i : 7 + i, i === 0 ? 'Total revenue' : i === 10 ? 'Total expenditure' : i === 3 ? indented(2, 'Liquor stores revenue') : indented(1, `Row ${i}`), i === 3 ? 'X' : 1000 * (i + 1)]);

test('a worksheet row keeps its own number when empty rows are left out of the file', () => {
  const sheet = readSheet(workbook(TABLE));
  assert.deepEqual(sheet.slice(0, 5).map((r) => r.row), [1, 2, 3, 5, 6]);
  assert.equal(sheet[3].cells.B, 'United States');
  assert.equal(sheet[2].cells.A, 'Example & test');
});

test('an empty row written as a self-closing element does not swallow the next row', () => {
  const sheet = readSheet(workbook(TABLE, { selfClosingRow: true }));
  assert.deepEqual(sheet.slice(0, 6).map((r) => r.row), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(sheet[3].cells, {});
  assert.equal(sheet[4].cells.B, 'United States');
});

test('each row of the table is saved with its worksheet row number', () => {
  const got = parseStateTotals(workbook(TABLE));
  assert.equal(got.title, 'Table 1.  State Government Finances by State: 2030');
  assert.equal(got.revised, 'September 16, 2025');
  assert.equal(got.rows.length, 62);
  // "Total revenue" is in worksheet row 6: rows 1, 2, 3, and 5 come before it, and row 4 is not in the file.
  assert.deepEqual([got.rows[0].line, got.rows[0].name, got.rows[0].indent], [6, 'Total revenue', 0]);
  assert.deepEqual([got.rows[9].line, got.rows[10].line, got.rows[10].name], [15, 17, 'Total expenditure']);
  assert.equal(got.rows.at(-1).line, 68);
  assert.deepEqual(Object.keys(got.rows[0].values), STATES);
  assert.equal(got.rows[0].values['United States'], '1000');
  assert.equal(got.rows[0].values['State 50'], '1050');
  // "X" is kept as published.
  assert.deepEqual([got.rows[3].indent, got.rows[3].values['State 2'], got.rows[3].values['State 1']], [2, 'X', '7']);
});

test('a workbook with a cell that is neither a number nor "X" is refused, so it cannot replace the saved copy', () => {
  for (const cell of ['1,234', '(X)', 'n/a']) {
    const bad = TABLE.map((row, i) => (i === 7 ? [row[0], row[1], cell] : row));
    assert.throws(() => parseStateTotals(workbook(bad)), (err) => err.message.includes(`worksheet row 13 "Row 7", column "State 2" holds ${JSON.stringify(cell)}, which is neither a number nor the table's "X"`), cell);
  }
});

test('a saved file is read only when it says its rows are numbered as in the worksheet', () => {
  const rows = [{ line: 6, indent: 0, name: 'Total revenue', values: {} }, { line: 87, indent: 0, name: 'Cash and security holdings', values: {} }];
  // Saved by the current reader: its row numbers are used as they are.
  assert.equal(worksheetRows({ request: { row_numbers: ROW_NUMBERS, xlsx_sha256: 'abc' }, rows }), rows);
  // A file saved before that numbered its rows by position, which is not the worksheet's number. It does
  // not say which it holds, so it is refused, not read as if it were right: whichever workbook it came from.
  for (const sha of ['abc', '7f04d99fc34828edae86c8eb61f99120e4b0cecae78aab5a1b873d53e848e0b4']) {
    assert.throws(() => worksheetRows({ url: 'https://example.test/x.xlsx', request: { xlsx_sha256: sha }, rows }), /saved before row numbers were read from the worksheet\. Delete the saved file and download it again\./);
  }
});

test('a budget tree cites the row each amount is in, and X is not zero', () => {
  const rows = [
    { line: 6, indent: 0, name: 'Total revenue', values: { A: '100' } },
    { line: 8, indent: 1, name: 'General revenue', values: { A: '90' } },
    { line: 46, indent: 1, name: 'Liquor stores revenue', values: { A: 'X' } },
    { line: 48, indent: 1, name: 'Insurance trust revenue', values: { A: '10' } },
    { line: 50, indent: 0, name: 'Total expenditure', values: { A: '80' } },
    { line: 60, indent: 0, name: 'Total expenditure', values: { A: '80' } },
    { line: 62, indent: 1, name: 'General expenditure', values: { A: '80' } },
    ...['Education', 'Public welfare', 'Hospitals', 'Health', 'Highways'].map((name, i) => ({ line: 66 + i, indent: 2, name, values: { A: '16' } })),
    { line: 85, indent: 0, name: 'Debt at end of fiscal year', values: { A: '5' } },
  ];
  const tree = budgetTree(rows, 'A');
  assert.deepEqual([tree.revenue.line, tree.revenue.value], [6, 100000]);
  assert.deepEqual([tree.spending.line, tree.spending.value], [60, 80000]);
  assert.deepEqual(tree.spending.children.map((n) => n.line), [66, 67, 68, 69, 70]);
  assert.equal(tree.insurance_trust.revenue.line, 48);
  assert.equal(tree.revenue.children.find((n) => n.label === 'Liquor stores revenue').value, null);
  assert.equal(tree.debt.line, 85);
});
