// The Bills tab's words and model (web/bills-views.js): the federal list, its filters and search, a bill's page and the
// pop-ups, on a made-up file of every stage and on the real data/export/bills/ file. Pure: a stand-in for elements, no page.
// That the page draws them, keeps `level` and `bill` in the address and follows Back is checked in test/site-page.test.mjs.
// Nothing here expects a count, a bill, a day or a stage of the saved data, which is refreshed: what the model gives is
// compared with what the same file says under the rules written here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

class El { constructor(tag) { this.tag = tag; this.attrs = {}; this.children = []; } setAttribute(k, v) { this.attrs[k] = String(v); } addEventListener() {} append(...kids) { this.children.push(...kids); } get textContent() { return this.children.map((c) => (typeof c === 'string' ? c : c?.textContent ?? '')).join(''); } }
globalThis.Node ??= El;
globalThis.document ??= { createElement: (tag) => new El(tag), createTextNode: (s) => String(s), documentElement: {} };

const { STAGES, GROUPS, PARTIES, LEVELS, STATE_LATER, FEDERAL_LATER, FEDERAL_FAILED, PAGE, billLabel, ordinal, printed, filtersOf, passes, matches, stageWords, lawWords, UNRECORDED, rowOf, billsModel, leadOf, asOf, countPart, billSheet, washingtonDay, cboLink, stageTag, countTag, cosponsorTag, billView } = await import('../web/bills-views.js');
const { checkTag, bodyText } = await import('../web/info.js');
const { day } = await import('../web/lib.js');

const root = new URL('../', import.meta.url);
const index = JSON.parse(readFileSync(new URL('data/export/index.json', root), 'utf8'));
const REAL = index.files?.bills && existsSync(new URL(`data/export/${index.files.bills}`, root)) ? JSON.parse(readFileSync(new URL(`data/export/${index.files.bills}`, root), 'utf8')) : null;

/** The sentences of a run of words longer than 25 words (as test/site-page.test.mjs counts them). */
const overlong = (run) => String(run).split(/(?<=[.!?])\s+/).filter((s) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length > 25);
const SLIP = /\bnull\b|\bundefined\b|\bNaN\b|\[object /;
const words = (x) => (typeof x === 'string' ? x : Array.isArray(x) ? x.map(words).join('') : x?.textContent ?? '');

// ---- A made-up file: one bill of each stage, and the cases the real file may not hold ----

const URLS = ['hr', 's', 'hjres', 'sjres', 'hconres', 'sconres', 'hres', 'sres'].map((t) => `https://www.govinfo.gov/bulkdata/json/BILLSTATUS/120/${t}`);
const act = (date, type, code, text) => ({ date, type, code, text });
const bill = (type, number, over = {}) => ({
  id: `120-${type}-${number}`, type, number, title: `A bill ${number}`, introduced: '2027-01-10', origin_chamber: type.startsWith('s') ? 'Senate' : 'House',
  sponsor: { name: `Rep. Somebody ${number} [D-ZZ-1]`, bioguide: 'Z000001', party: 'D', state: 'ZZ', district: 1 }, cosponsors: 2,
  committees: ['hsap00'], policy_area: 'Taxation', stage: 'introduced', stage_date: '2027-01-10', latest_action: { date: '2027-01-10', text: 'Introduced' },
  actions: [act('2027-01-10', 'IntroReferral', '1000', 'Introduced in House')], laws: [], cbo: [], text_url: `https://www.govinfo.gov/content/pkg/BILLS-120${type}${number}ih/xml/BILLS-120${type}${number}ih.xml`,
  verify_url: `https://www.govinfo.gov/bulkdata/BILLSTATUS/120/${type}/BILLSTATUS-120${type}${number}.xml`, raw_path: `data/raw/govinfo_billstatus/120-${type}.json`, sha256: 'ab'.repeat(32), last_modified: '02-Feb-2027 10:11',
  ...over,
});
const MADE = {
  schema: 1, congress: 120, data_changed_at: '2027-03-01T12:00:00.000Z',
  source: { key: 'govinfo_billstatus', title: 'Bill Status (BILLSTATUS)', publisher: 'U.S. Government Publishing Office, with the Library of Congress', terms: 'public domain (17 U.S.C. 105)', listing_urls: URLS },
  selection: 'A bill or joint resolution of the 120th Congress is kept when any of these holds. One of these committees is among those Bill Status lists for it: hsap00, ssap00, hsbu00, ssbu00, hswm00, ssfi00 (Appropriations, Budget, Ways and Means, Finance). Its policy area is Economics and Public Finance or Taxation. It has a CBO cost estimate. It lists a law.',
  stage_rule: 'made up',
  counts: { listed: 40, read: 40, selected: 7 },
  committees: { hsap00: { name: 'Appropriations Committee', chamber: 'House' }, hsbu00: { name: 'Budget Committee', chamber: 'House' }, ssfi00: { name: 'Finance Committee', chamber: 'Senate' }, hsju00: { name: 'Judiciary Committee', chamber: 'House' } },
  bills: [
    bill('hr', 1),
    bill('hr', 22, { committees: ['hsbu00', 'hsju00'], stage: 'reported', stage_date: '2027-02-01', latest_action: { date: '2027-02-01', text: 'Reported' }, actions: [act('2027-02-01', 'Committee', '5000', 'Reported by the Committee on the Budget.'), act('2027-01-10', 'IntroReferral', '1000', 'Introduced in House')], sponsor: { name: 'Rep. Other [R-ZZ-2]', party: 'R', state: 'ZZ', district: 2 } }),
    bill('s', 5, { committees: ['ssfi00'], stage: 'passed_one', stage_date: '2027-02-03', latest_action: { date: '2027-02-03', text: 'Passed Senate' }, actions: [act('2027-02-03', 'Floor', '17000', 'Passed Senate without amendment by Unanimous Consent.'), act('2027-01-11', 'IntroReferral', '10000', 'Introduced in the Senate.')], sponsor: { name: 'Sen. Lone, Ann [I-ZZ]', party: 'I', state: 'ZZ', district: null },
      cbo: [{ date: '2027-02-02T03:30:00Z', title: 'S. 5, the CBO&#039;s &amp; Tax &quot;Act&quot;', version: 'As ordered reported', url: 'https://www.cbo.gov/publication/90001', amount: 123456789, cost: '$9.87 billion' }] }),
    bill('hr', 300, { committees: [], policy_area: null, stage: 'passed_both', stage_date: '2027-02-20', latest_action: { date: '2027-02-21', text: 'Presented to President.' }, actions: [act('2027-02-21', 'President', '28000', 'Presented to President.'), act('2027-02-20', 'Floor', '17000', 'Passed Senate.'), act('2027-02-05', 'Floor', '8000', 'Passed House.'), act('2027-01-10', 'IntroReferral', '1000', 'Introduced in House')], text_url: null }),
    bill('hjres', 4, { stage: 'vetoed', stage_date: '2027-02-25', latest_action: { date: '2027-02-25', text: 'Vetoed by President.' }, actions: [act('2027-02-25', 'Veto', '31000', 'Vetoed by President.'), act('2027-02-10', 'Floor', '8000', 'Passed House.'), act('2027-01-10', 'IntroReferral', '1000', 'Introduced in House')], sponsor: { name: 'Rep. Third [X-ZZ-3]', party: 'X', state: 'ZZ', district: 3 } }),
    bill('hr', 7, { stage: 'law', stage_date: '2027-02-28', latest_action: { date: '2027-02-28', text: 'Became Public Law No: 120-1.' }, laws: [{ type: 'public', number: '120-1' }], actions: [act('2027-02-28', 'BecameLaw', '36000', 'Became Public Law No: 120-1.'), act('2027-02-28', 'BecameLaw', '36000', 'Signed by President.'), act('2027-01-10', 'IntroReferral', '1000', 'Introduced in House')], cbo: [{ date: '2027-01-20', title: 'H.R. 7', version: 'As introduced', url: 'https://www.cbo.gov/publication/90002' }] }),
    // A law Bill Status lists that no action of the bill records (as H.R. 766 lists S. 766's law): the stage follows the actions.
    bill('hr', 66, { stage: 'introduced', stage_date: '2027-01-02', laws: [{ type: 'private', number: '120-2' }], latest_action: { date: '2027-01-09', text: 'Introduced in House' } }),
  ],
};
const madeBill = (id) => MADE.bills.find((b) => b.id === id);

test('the words of the tab: Federal | State, the state side says state bills are coming later, and no sentence of OpenGov\'s runs past 25 words', () => {
  assert.deepEqual(LEVELS, [['federal', 'Federal'], ['state', 'State']]);
  assert.equal(STATE_LATER, 'State bills are coming later.');
  for (const w of [STATE_LATER, FEDERAL_LATER, FEDERAL_FAILED, leadOf(MADE), ...STAGES.map((s) => s.rule)]) assert.deepEqual(overlong(w), [], w);
  assert.match(FEDERAL_LATER, /GovInfo\.gov/);
  assert.equal(leadOf(MADE), "The 120th Congress's bills before Appropriations, Budget, Ways and Means or Finance, on public finance or taxes, with a CBO estimate, or enacted.");
  assert.equal(asOf(MADE), `As saved ${day('2027-03-01', true)}`);
  assert.equal(asOf({ ...MADE, data_changed_at: null }), null);
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 101, 111, 112, 119, 120, 122, 123].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '101st', '111th', '112th', '119th', '120th', '122nd', '123rd']);
  assert.deepEqual(['hr', 's', 'hjres', 'sjres', 'hconres', 'sconres', 'hres', 'sres'].map((type) => billLabel({ type, number: 9 })), ['H.R. 9', 'S. 9', 'H.J.Res. 9', 'S.J.Res. 9', 'H.Con.Res. 9', 'S.Con.Res. 9', 'H.Res. 9', 'S.Res. 9']);
  // An HTML entity left in Bill Status's text (CBO's titles carry them) is written as its character; nothing else changes.
  assert.equal(printed('CBO&#039;s &amp; &quot;Act&quot; &#x2014; &nbsp;&unknown; 5 < 6'), 'CBO\'s & "Act" —  &unknown; 5 < 6');
  assert.equal(printed(null), '');
});

test('the stages: from introduced to law, each with its words, chip and rule; the rule in OpenGov\'s words names the same action types and codes as the export\'s stage_rule', () => {
  assert.deepEqual(STAGES.map((s) => s.key), ['introduced', 'reported', 'passed_one', 'passed_both', 'vetoed', 'law']);
  for (const s of STAGES) assert.ok(s.words && s.chip && s.rule.startsWith(`${s.words}:`), s.key);
  const codes = (w) => [...new Set(String(w).match(/\b\d{4,5}\b/g) ?? [])].sort();
  const types = (w) => ['BecameLaw', 'Veto', 'President', 'Floor', 'Committee'].filter((t) => new RegExp(`\\b${t}\\b`).test(w));
  const ours = STAGES.map((s) => s.rule).join(' ');
  if (REAL) {
    // The export's rule (src/billstatus.mjs STAGE_RULE) and the site's words name the same codes, types and stages.
    assert.deepEqual(codes(ours), codes(REAL.stage_rule));
    assert.deepEqual(types(ours), types(REAL.stage_rule));
    for (const s of STAGES) assert.match(REAL.stage_rule, new RegExp(`\\b${s.key}\\b`), s.key);
    // Every stage the file gives is one of these.
    for (const b of REAL.bills) assert.ok(STAGES.some((s) => s.key === b.stage), `${b.id}: stage ${b.stage}`);
  }
  // Which actions decide each stage, as the rule says.
  const decides = (key, a) => STAGES.find((s) => s.key === key).decides(a);
  assert.deepEqual([decides('law', act('d', 'BecameLaw', '36000')), decides('law', act('d', 'BecameLaw', '41000')), decides('law', act('d', 'BecameLaw', '1')), decides('vetoed', act('d', 'Veto', '9')), decides('vetoed', act('d', 'President', '31000')), decides('passed_both', act('d', 'President', '28000')), decides('passed_both', act('d', 'Floor', '8000')), decides('passed_one', act('d', 'Floor', '17000')), decides('passed_one', act('d', 'Floor', '18000')), decides('reported', act('d', 'Committee', '14000')), decides('reported', act('d', 'Committee', '14500')), decides('introduced', act('d', 'IntroReferral', '1000'))], [true, true, false, true, true, true, true, true, false, true, false, false]);
  // The tag: its words in view keep their rule; its note gives each rule, from the top, sentence by sentence.
  const tag = stageTag();
  assert.deepEqual([tag.rule, tag.words, tag.names, checkTag(tag)], ['scope', "Stage: OpenGov's reading of the actions", ["OpenGov's reading"], '']);
  const note = bodyText(tag.body);
  assert.deepEqual(overlong(note), []);
  assert.deepEqual([...STAGES].reverse().map((s) => note.indexOf(s.rule) >= 0), STAGES.map(() => true));
  assert.ok(STAGES.slice(1).every((s, i) => note.indexOf(s.rule) < note.indexOf(STAGES[i].rule)), 'the rules are not from the top (law first)');
});

test('the committee groups are the committees of the export\'s selection, by name; the filters: only what a bill of the file has, a chip each, any chip of a group and every group pressed', () => {
  const named = (w) => [...new Set(String(w).match(/\b[hs]s[a-z]{2}\d{2}\b/g) ?? [])].sort();
  assert.deepEqual(GROUPS.flatMap((g) => g.codes).sort(), named(MADE.selection));
  if (REAL) assert.deepEqual(GROUPS.flatMap((g) => g.codes).sort(), named(REAL.selection));
  for (const g of GROUPS) assert.ok(MADE.selection.includes(g.words), g.words);
  const F = filtersOf(MADE);
  assert.deepEqual(F.map((g) => [g.key, g.label, g.chips.map((c) => [c.id, c.words])]), [
    ['stage', 'Stage', [['stage:introduced', 'Introduced'], ['stage:reported', 'Reported'], ['stage:passed_one', 'Passed one chamber'], ['stage:passed_both', 'Passed both'], ['stage:vetoed', 'Vetoed'], ['stage:law', 'Became law']]],
    ['committee', 'Committee', [['committee:appropriations', 'Appropriations'], ['committee:budget', 'Budget'], ['committee:finance', 'Finance']]],
    ['party', 'Sponsor', [['party:D', PARTIES.D], ['party:R', PARTIES.R], ['party:I', PARTIES.I], ['party:X', 'X']]],
    ['cbo', 'CBO', [['cbo', 'Has a CBO cost estimate']]],
  ]);
  // A file with none of a group has no row for it.
  assert.deepEqual(filtersOf({ bills: [bill('hr', 1, { committees: ['hsju00'] })] }).map((g) => g.key), ['stage', 'party']);
  const ids = (on) => MADE.bills.filter((b) => passes(b, new Set(on))).map((b) => b.id);
  assert.equal(ids([]).length, MADE.bills.length);
  assert.deepEqual(ids(['stage:law']), ['120-hr-7']);
  assert.deepEqual(ids(['stage:law', 'stage:vetoed']), ['120-hjres-4', '120-hr-7']);
  assert.deepEqual(ids(['stage:law', 'cbo']), ['120-hr-7']);
  assert.deepEqual(ids(['committee:budget', 'committee:finance']), ['120-hr-22', '120-s-5']);
  assert.deepEqual(ids(['committee:appropriations', 'party:R']), []);
  assert.deepEqual(ids(['party:I', 'party:R']), ['120-hr-22', '120-s-5']);
  assert.deepEqual(ids(['party:X']), ['120-hjres-4']);
});

test('the search: a number, with its kind or not, in any of the ways it is written; else every word in the title, in any case; never the address', () => {
  const found = (q) => MADE.bills.filter((b) => matches(b, q)).map((b) => b.id);
  for (const q of ['', '  ']) assert.equal(found(q).length, MADE.bills.length);
  for (const q of ['7', ' 7 ', 'H.R. 7', 'h.r.7', 'HR 7', 'hr7', 'H R 7', '007']) assert.deepEqual(found(q), ['120-hr-7'], q);
  assert.deepEqual(found('S. 5'), ['120-s-5']);
  assert.deepEqual(found('s5'), ['120-s-5']);
  assert.deepEqual(found('hjres 4'), ['120-hjres-4']);
  assert.deepEqual(found('H.J.Res. 4'), ['120-hjres-4']);
  assert.deepEqual(found('s 7'), []);
  assert.deepEqual(found('a BILL 30'), ['120-hr-300']);
  assert.deepEqual(found('bill 2'), ['120-hr-22']);
  assert.deepEqual(found('no such words'), []);
  // A title with an entity is searched as it reads.
  assert.ok(matches(bill('hr', 9, { title: 'Tax &amp; Spend' }), 'tax & spend'));
});

test('the list: newest action first, the first page as rows and how many more, the count as an amount whose pop-up says it is calculated by OpenGov and names GovInfo\'s listings as the requests', () => {
  const m = billsModel(MADE);
  assert.deepEqual(m.rows.map((r) => r.id), ['120-hr-7', '120-hjres-4', '120-hr-300', '120-s-5', '120-hr-22', '120-hr-1', '120-hr-66']);
  assert.deepEqual([m.total, m.n, m.more, m.filtered, m.count.text], [7, 7, 0, false, '7 bills']);
  const two = billsModel(MADE, { limit: 2 });
  assert.deepEqual([two.rows.length, two.more], [2, 5]);
  const f = billsModel(MADE, { on: new Set(['stage:introduced']), query: '66' });
  assert.deepEqual([f.n, f.filtered, f.count.text, f.rows.map((r) => r.id)], [1, true, '1 of 7 bills', ['120-hr-66']]);
  assert.equal(billsModel(MADE, { query: 'nothing at all' }).count.text, '0 of 7 bills');
  assert.equal(PAGE, 100);
  // A row: its number, title, stage and its day (a law with no day says so, never "Introduced"), the sponsor as printed, the money committees, CBO, its laws.
  const row = (id) => rowOf(madeBill(id));
  assert.deepEqual(row('120-hr-7'), { id: '120-hr-7', label: 'H.R. 7', title: 'A bill 7', stage: 'law', stageWords: `Became law · ${day('2027-02-28', true)}`, sponsor: 'Rep. Somebody 7 [D-ZZ-1]', groups: ['Appropriations'], cbo: true, laws: ['Public Law 120-1'] });
  assert.deepEqual([row('120-hr-66').stage, row('120-hr-66').laws], ['introduced', [`Private Law 120-2 (${UNRECORDED})`]]);
  assert.deepEqual(row('120-hr-7').laws, ['Public Law 120-1']);
  assert.deepEqual([row('120-hr-22').stageWords, row('120-hr-22').groups], [`Reported by a committee · ${day('2027-02-01', true)}`, ['Budget']]);
  assert.deepEqual(row('120-hr-300').groups, []);
  assert.equal(stageWords({ stage: 'introduced', stage_date: '2027-01-10' }), `Introduced · ${day('2027-01-10', true)}`);
  assert.equal(lawWords({ type: 'public', number: '120-1' }), 'Public Law 120-1');
  // The count's pop-up.
  for (const [mm, amount, label] of [[m, '7', 'Bills of the 120th Congress kept by OpenGov'], [f, '1', 'Bills that meet the filters and search']]) {
    const s = mm.count.sheet;
    assert.deepEqual([s.label, s.amountText, s.chips[0], s.chips[1]], [label, amount, 'Calculated by OpenGov', '120th Congress']);
    assert.ok(s.desc.startsWith(`Counted by OpenGov from its saved copy of GovInfo's Bill Status, as saved ${day('2027-03-01', true)}.`), s.desc);
    assert.ok(s.desc.includes("GovInfo's listings named 40 files; OpenGov read 40 and kept 7.") && s.desc.endsWith(MADE.selection), s.desc);
    assert.deepEqual(overlong(s.desc), []);
    assert.equal(s.req, URLS.map((u) => `GET ${u}`).join(' · '));
    assert.equal(s.reqNote, 'The requests that list every file, one a kind of measure');
    const src = words(s.src);
    assert.ok(src.startsWith('U.S. Government Publishing Office, with the Library of Congress, Bill Status (BILLSTATUS), public domain (17 U.S.C. 105) · saved: '), src);
    for (const p of ['120-hr.json', '120-s.json', '120-hjres.json']) assert.ok(src.includes(`${p} ↗`), `${p} is not linked`);
  }
  assert.ok(f.count.sheet.chips.includes('of 7 kept'));
  // The tag of the counts.
  const t = countTag();
  assert.deepEqual([t.rule, t.words, checkTag(t)], ['calc', 'Counts calculated by OpenGov', '']);
  assert.deepEqual(overlong(bodyText(t.body)), []);
});

test('a bill\'s page: its number and Congress, title, stage, facts, CBO\'s estimates as links only (never an amount), its text and record, the actions oldest first with the one that decides its stage marked, its tags; its pop-up names its GovInfo XML as the request', () => {
  const v = billView(MADE, madeBill('120-hr-7'));
  assert.deepEqual([v.id, v.label, v.congress, v.title, v.stage, v.laws], ['120-hr-7', 'H.R. 7', '120th Congress', 'A bill 7', { key: 'law', words: `Became law · ${day('2027-02-28', true)}`, date: '2027-02-28' }, ['Public Law 120-1']]);
  assert.deepEqual(v.facts, [['Sponsor', 'Rep. Somebody 7 [D-ZZ-1]'], ['Introduced', `${day('2027-01-10', true)}, in the House`], ['Cosponsors', '2'], ['Committees', 'Appropriations Committee (House)'], ['Policy area', 'Taxation']]);
  assert.deepEqual(v.cosponsors.text, '2');
  // Oldest first, a day's own order kept; the action that decides the stage on its day marked.
  assert.deepEqual(v.actions.map((a) => [a.date, a.words, a.decides]), [['2027-01-10', 'Introduced in House', false], ['2027-02-28', 'Signed by President.', true], ['2027-02-28', 'Became Public Law No: 120-1.', true]]);
  assert.deepEqual(v.actions.map((a) => a.when), [day('2027-01-10', true), day('2027-02-28', true), day('2027-02-28', true)]);
  assert.deepEqual([v.text, v.record], [{ url: madeBill('120-hr-7').text_url, words: 'Newest text on GovInfo.gov ↗' }, { url: madeBill('120-hr-7').verify_url, words: 'Its Bill Status record on GovInfo.gov ↗' }]);
  // CBO's estimates: "CBO cost estimate, {date}, {version} ↗", the title as printed; nothing of an amount the entry may carry.
  assert.deepEqual(v.cbo, [{ url: 'https://www.cbo.gov/publication/90002', words: `CBO cost estimate, ${day('2027-01-20', true)}, As introduced\u00a0↗`, title: 'H.R. 7', when: '2027-01-20' }]);
  const s5 = billView(MADE, madeBill('120-s-5'));
  assert.deepEqual(s5.cbo, [{ url: 'https://www.cbo.gov/publication/90001', words: `CBO cost estimate, ${day('2027-02-01', true)}, As ordered reported\u00a0↗`, title: 'S. 5, the CBO\'s & Tax "Act"', when: '2027-02-02T03:30:00Z' }]);
  const everything = JSON.stringify(s5) + words(s5.sheet.src);
  assert.ok(!everything.includes('123456789') && !everything.includes('9.87') && !/\$\d/.test(everything), 'an amount of CBO\'s reached the page');
  assert.deepEqual([s5.facts[0], s5.facts[1], s5.actions.map((a) => a.decides)], [['Sponsor', 'Sen. Lone, Ann [I-ZZ]'], ['Introduced', `${day('2027-01-10', true)}, in the Senate`], [false, true]]);
  // Passed both: the later passage is the stage's day; the President's action the next day is not marked.
  const both = billView(MADE, madeBill('120-hr-300'));
  assert.deepEqual([both.actions.map((a) => [a.code, a.decides]), both.text, both.facts.find(([k]) => k === 'Committees')[1], both.facts.find(([k]) => k === 'Policy area')[1]], [[['1000', false], ['8000', false], ['17000', true], ['28000', false]], null, 'None listed', 'None given yet']);
  assert.deepEqual(billView(MADE, madeBill('120-hjres-4')).actions.map((a) => a.decides), [false, false, true]);
  assert.deepEqual(billView(MADE, madeBill('120-hr-22')).facts.find(([k]) => k === 'Committees')[1], 'Budget Committee (House); Judiciary Committee (House)');
  // A law listed that no action records: the stage follows the actions, and the law carries the caveat.
  const listed = billView(MADE, madeBill('120-hr-66'));
  assert.deepEqual([listed.stage.key, listed.laws], ['introduced', [`Private Law 120-2 (${UNRECORDED})`]]);
  // A bill at law with no day (an older export's shape) still says so.
  const noDay = billView(MADE, { ...madeBill('120-hr-66'), stage: 'law', stage_date: null });
  assert.deepEqual([noDay.stage.words, noDay.laws], ['Became law · no action gives the day', ['Private Law 120-2']]);
  // The pop-up: the stage and its day, OpenGov's reading, the cosponsors counted by OpenGov; the source, the bill's file and its saved rows; the request.
  const s = v.sheet;
  assert.deepEqual([s.label, s.amountText, s.chips], ['H.R. 7, 120th Congress', 'Became law', [day('2027-02-28', true), "Stage: OpenGov's reading", '2 cosponsors · counted by OpenGov']]);
  assert.deepEqual([s.req, s.reqNote], [`GET ${madeBill('120-hr-7').verify_url}`, 'The request that returns it']);
  assert.ok(s.desc.includes('02-Feb-2027 10:11') && s.desc.includes("OpenGov's reading of the actions") && s.desc.includes('never shown as amounts'), s.desc);
  const src = s.src[0];
  assert.deepEqual(src.children.filter((c) => c?.tag === 'a').map((a) => a.attrs.href), [madeBill('120-hr-7').verify_url, madeBill('120-hr-7').raw_path]);
  assert.ok(words(src).includes(`sha256 ${'ab'.repeat(32)}`));
  assert.deepEqual(noDay.sheet.chips[0], 'No action gives the day');
  assert.deepEqual(billSheet(MADE, { ...madeBill('120-hr-1'), cosponsors: 1 }).chips[2], '1 cosponsor · counted by OpenGov');
  for (const x of [s, noDay.sheet]) assert.deepEqual(overlong(x.desc), []);
  // The tags of the page: the stage's, and the cosponsors' (calculated).
  assert.deepEqual(v.tags.map((t) => [t.rule, t.words, checkTag(t)]), [['scope', "Stage: OpenGov's reading of the actions", ''], ['calc', 'Cosponsors calculated by OpenGov', '']]);
  assert.deepEqual(overlong(bodyText(cosponsorTag().body)), []);
});

test('the day of a CBO estimate is the day in Washington of the moment Bill Status gives (UTC), and a plain day stays as it is', () => {
  assert.deepEqual(['2025-06-29T03:29:00Z', '2025-06-04T14:00:00Z', '2025-06-28T23:32:00Z', '2026-01-01T04:59:59Z', '2026-01-01T05:00:00Z', '2026-03-08T06:59:00Z', '2026-11-01T05:30:00Z', '2027-01-20', '', null, 'soon'].map(washingtonDay),
    ['2025-06-28', '2025-06-04', '2025-06-28', '2025-12-31', '2026-01-01', '2026-03-08', '2026-11-01', '2027-01-20', null, null, null]);
  assert.equal(cboLink({ date: null, version: 'V', title: 'T', url: 'u' }).words, 'CBO cost estimate, undated, V\u00a0↗');
});

test('the real file: every bill has a page and a row with no slip, its record is its own GovInfo XML (the request of its pop-up), the stage of every bill with a day is decided by one of its actions, the counts are the file\'s, and a bill is found by its number', { skip: !REAL && 'no bills file in data/export' }, () => {
  const problems = [];
  const m = billsModel(REAL, { limit: Infinity });
  assert.deepEqual([m.total, m.n, m.rows.length, m.more], [REAL.bills.length, REAL.bills.length, REAL.bills.length, 0]);
  assert.equal(REAL.counts.selected, REAL.bills.length);
  for (let i = 1; i < m.rows.length; i++) { const a = REAL.bills.find((b) => b.id === m.rows[i - 1].id), b = REAL.bills.find((x) => x.id === m.rows[i].id); if (a.latest_action.date < b.latest_action.date) problems.push(`${a.id} is before ${b.id}, whose latest action is newer`); }
  const KIND = { hr: 'hr', s: 's', hjres: 'hjres', sjres: 'sjres' };
  for (const b of REAL.bills) {
    const v = billView(REAL, b), r = rowOf(b), where = b.id;
    const [cong, type, number] = b.id.split('-');
    if (b.verify_url !== `https://www.govinfo.gov/bulkdata/BILLSTATUS/${cong}/${type}/BILLSTATUS-${cong}${type}${number}.xml`) problems.push(`${where}: its record is ${b.verify_url}`);
    if (!KIND[type] || `${billLabel(b)}` !== r.label) problems.push(`${where}: label ${r.label}`);
    if (v.sheet.req !== `GET ${b.verify_url}`) problems.push(`${where}: the request is ${v.sheet.req}`);
    if (v.record.url !== b.verify_url) problems.push(`${where}: the record links ${v.record.url}`);
    const seen = [v.label, v.congress, v.title, v.stage.words, ...v.laws, ...v.facts.flat(), v.cosponsors.text, ...v.cbo.flatMap((c) => [c.words, c.title]), v.text?.words ?? '', v.record.words, ...v.actions.flatMap((a) => [a.when, a.words]), v.sheet.label, v.sheet.amountText, ...v.sheet.chips, v.sheet.desc, words(v.sheet.src), r.label, r.title, r.stageWords, r.sponsor, ...r.groups, ...r.laws].join(' | ');
    if (SLIP.test(seen)) problems.push(`${where}: “${SLIP.exec(seen)[0]}” in ${seen.slice(Math.max(0, seen.search(SLIP) - 60), seen.search(SLIP) + 20)}`);
    if (b.stage_date && b.stage !== 'introduced' && !v.actions.some((a) => a.decides)) problems.push(`${where}: no action decides its stage ${b.stage} on ${b.stage_date}`);
    if (!b.stage_date && b.stage !== 'law') problems.push(`${where}: no day for the stage ${b.stage}`);
    if (b.stage === 'law' && !b.stage_date && !r.stageWords.includes('no action gives the day')) problems.push(`${where}: a law with no day reads “${r.stageWords}”`);
    // CBO's estimates are links only: what the page shows of one is its day, version and title, and the link.
    for (const c of v.cbo) {
      if (!/^https:\/\/(www\.)?cbo\.gov\//.test(c.url)) problems.push(`${where}: a CBO link to ${c.url}`);
      if (!/^CBO cost estimate, [A-Z][a-z]{2} \d{1,2}, \d{4}, /.test(c.words) || !c.words.endsWith('\u00a0↗')) problems.push(`${where}: “${c.words}”`);
    }
    for (const x of v.cbo) if (Object.keys(x).join() !== 'url,words,title,when') problems.push(`${where}: a CBO link carries ${Object.keys(x)}`);
    if (v.actions.length !== b.actions.length || v.actions.some((a, i) => i && a.date < v.actions[i - 1].date)) problems.push(`${where}: the actions are not oldest first`);
    if (problems.length > 12) break;
  }
  assert.deepEqual(problems, []);
  // A bill is found by its number as it is written, and by nothing else; a few of the newest, a few of the oldest.
  for (const b of [...m.rows.slice(0, 5), ...m.rows.slice(-5)].map((r) => REAL.bills.find((x) => x.id === r.id))) assert.deepEqual(billsModel(REAL, { query: billLabel(b) }).rows.map((r) => r.id), [b.id], billLabel(b));
  // Every filter chip finds a bill, and the chips of a group together find every bill that has one of them.
  for (const g of filtersOf(REAL)) {
    for (const c of g.chips) assert.ok(billsModel(REAL, { on: new Set([c.id]) }).n > 0, c.id);
    if (g.key === 'stage' || g.key === 'party') assert.equal(billsModel(REAL, { on: new Set(g.chips.map((c) => c.id)) }).n, REAL.bills.length, g.key);
  }
  // The count's pop-up names every listing, and the selection's sentences are each 25 words or fewer.
  assert.equal(m.count.sheet.req, REAL.source.listing_urls.map((u) => `GET ${u}`).join(' · '));
  assert.deepEqual(overlong(m.count.sheet.desc), []);
  assert.deepEqual(overlong(leadOf(REAL)), []);
});
