// Federal money bills (src/billstatus.mjs): GovInfo's Bill Status read into the rows saved and bills/federal-119.json.
// The fixtures in test/billstatus/ are real Bill Status files of the 119th Congress as GovInfo served them on 13 December 2026, one per
// stage: H.R. 1968, H.R. 1 and H.R. 7148 (law), H.R. 5349 (passed both chambers), H.R. 1152 (passed one), H.R. 4213 (reported), H.R. 131
// (vetoed) and H.R. 11379 (introduced, with no policy area yet). H.R. 1 and H.R. 7148 are trimmed of the elements the reader passes over
// (summaries, amendments, subjects, titles and the like: see PASSED_OVER); the others are whole. They are frozen, so their days are
// facts of the fixture, not of the data a refresh brings.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CONGRESS, TYPES, BILL_TYPES, COMMITTEES, POLICY_AREAS, TIMEOUT, TRIES, ZIP_FROM, ZIP_TIMEOUT, ZIP_TRIES, AT_ONCE, SELECTION, STAGE_RULE, Refused,
  readListing, readBill, parseXml, isSelected, stageOf, minuteOf, congressOn, congressStart, billsOf, keyOf, fileUrl, listingUrl, zipName, fileName, askGovInfo, readType,
} from '../src/billstatus.mjs';
import { billsCheck, lostEntries, ENTRY } from '../src/validate.mjs';
import { rawFile, SOURCES } from '../src/sources.mjs';
import { compute, writeExport } from '../src/build.mjs';
import { NOW, later, copyOfSaved, editManifest, run, fileOf, entryOf, manifestOf, shaOf, summaryOf, SAVED_CHECKS, minuteText, listingOf, zipOf } from './fetch-harness.mjs';

const DIR = fileURLToPath(new URL('./billstatus/', import.meta.url));
const xmlOf = (n) => readFileSync(join(DIR, fileName('hr', n)), 'utf8');
/** The fixtures, by number, and the stage each is at. */
const STAGES = { 1968: 'law', 1: 'law', 7148: 'law', 5349: 'passed_both', 1152: 'passed_one', 4213: 'reported', 131: 'vetoed', 11379: 'introduced' };
const FIXTURES = Object.keys(STAGES).map(Number);
const record = (n) => readBill(xmlOf(n), { type: 'hr', number: n });
const sha = (text) => createHash('sha256').update(text).digest('hex');
const ordinal = (n) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

/** A made-up Bill Status file, laid out as GovInfo's are, with what a test needs of it. */
function madeUp({ type, number, title = `A made-up measure, ${type} ${number}`, introduced = '2025-02-03', policy = null, committees = [], cbo = [], laws = [], actions = [], cosponsors = [] }) {
  const items = (list, item) => list.map(item).join('');
  return `<?xml version="1.0" encoding="utf-8" standalone="no"?>
<billStatus>
  <version>3.0.0</version>
  <bill>
    <number>${number}</number>
    <originChamber>${type.startsWith('h') ? 'House' : 'Senate'}</originChamber>
    <type>${type.toUpperCase()}</type>
    <introducedDate>${introduced}</introducedDate>
    <congress>${CONGRESS}</congress>
    <committees>${items(committees, (c) => `<item><systemCode>${c}</systemCode><name>Made-up Committee</name><chamber>${c.startsWith('h') ? 'House' : 'Senate'}</chamber><type>Standing</type></item>`)}</committees>
    <actions>${items(actions, ([date, t, code, text, source = '9']) => `<item><actionDate>${date}</actionDate><text>${text}</text><type>${t}</type><actionCode>${code}</actionCode><sourceSystem><code>${source}</code><name>${source === '9' ? 'Library of Congress' : 'House floor actions'}</name></sourceSystem></item>`)}</actions>
    <sponsors><item><bioguideId>Z000001</bioguideId><fullName>Rep. Madeup, Ann [D-ZZ-1]</fullName><firstName>Ann</firstName><lastName>Madeup</lastName><party>D</party><state>ZZ</state><district>1</district><isByRequest>N</isByRequest></item></sponsors>
    <cosponsors>${items(cosponsors, (withdrawn) => `<item><bioguideId>Z000002</bioguideId><fullName>Rep. Other, Bo [R-ZZ-2]</fullName><party>R</party><state>ZZ</state><sponsorshipDate>2025-02-04</sponsorshipDate>${withdrawn ? '<sponsorshipWithdrawnDate>2025-03-01</sponsorshipWithdrawnDate>' : ''}<isOriginalCosponsor>False</isOriginalCosponsor></item>`)}</cosponsors>
    <cboCostEstimates>${items(cbo, (c) => `<item><pubDate>${c.date}</pubDate><title>${c.title}</title><url>${c.url}</url><description>${c.version}</description></item>`)}</cboCostEstimates>
    <laws>${items(laws, ([t, n]) => `<item><type>${t}</type><number>${n}</number></item>`)}</laws>
    ${policy ? `<policyArea><name>${policy}</name></policyArea>` : ''}
    <summaries><summary><versionCode>00</versionCode><text><![CDATA[<p>A summary the reader passes over: <b>$1,000,000</b>.</p>]]></text></summary></summaries>
    <title>${title}</title>
    <textVersions><item><type>Introduced in House</type><date>${introduced}T05:00:00Z</date><formats><item><url>https://www.govinfo.gov/content/pkg/BILLS-${CONGRESS}${type}${number}ih/xml/BILLS-${CONGRESS}${type}${number}ih.xml</url></item></formats></item></textVersions>
    <latestAction><actionDate>${introduced}</actionDate><text>Introduced.</text></latestAction>
  </bill>
</billStatus>
`;
}

// ---- Reading: the listing, a bill, the selection and the stage ----

test('the stage rule, one fixture per stage: law, vetoed, passed both, passed one, reported, introduced', () => {
  for (const n of FIXTURES) assert.equal(stageOf(record(n)).stage, STAGES[n], `H.R. ${n}`);
  assert.deepEqual(new Set(Object.values(STAGES)), new Set(['law', 'vetoed', 'passed_both', 'passed_one', 'reported', 'introduced']));
  // Each stage's day is that of the action that decides it, or the day introduced.
  for (const n of FIXTURES) {
    const r = record(n), { stage, stage_date } = stageOf(r);
    assert.ok(stage === 'introduced' ? stage_date === r.introduced : r.actions.some((a) => a.date === stage_date), `H.R. ${n}`);
  }
  // The rule over the types and codes, on made-up actions: passed both is the later passage; presented to the President is passed both;
  // a failed passage is not one; a veto overridden into law is law; another source's action is not read; an unknown code is not a stage.
  const at = (actions, introduced = '2025-01-02') => stageOf({ introduced, actions: actions.map(([date, type, code]) => ({ date, type, code, text: '' })) });
  assert.deepEqual(at([['2025-03-01', 'Floor', '8000'], ['2025-05-01', 'Floor', '17000']]), { stage: 'passed_both', stage_date: '2025-05-01' });
  assert.deepEqual(at([['2025-06-01', 'Floor', '17000'], ['2025-02-01', 'Floor', '8000']]), { stage: 'passed_both', stage_date: '2025-06-01' });
  assert.deepEqual(at([['2025-03-01', 'Floor', '17000'], ['2025-04-01', 'President', '28000']]), { stage: 'passed_both', stage_date: '2025-04-01' });
  assert.deepEqual(at([['2025-03-01', 'Floor', '9000'], ['2025-02-01', 'Committee', '5000']]), { stage: 'reported', stage_date: '2025-02-01' });
  assert.deepEqual(at([['2025-03-01', 'Floor', '18000'], ['2025-02-01', 'Committee', '14000']]), { stage: 'reported', stage_date: '2025-02-01' });
  assert.deepEqual(at([['2025-02-01', 'Committee', '1010']]), { stage: 'reported', stage_date: '2025-02-01' });
  assert.deepEqual(at([['2025-02-01', 'Committee', '5500']]), { stage: 'introduced', stage_date: '2025-01-02' });
  assert.deepEqual(at([['2025-04-01', 'President', '31000'], ['2025-05-01', 'BecameLaw', '36000']]), { stage: 'law', stage_date: '2025-05-01' });
  assert.deepEqual(at([['2025-04-01', 'Veto', '33000'], ['2025-03-01', 'Floor', '8000'], ['2025-03-02', 'Floor', '17000']]), { stage: 'vetoed', stage_date: '2025-04-01' });
  assert.deepEqual(at([['2025-05-01', 'BecameLaw', '41000']]), { stage: 'law', stage_date: '2025-05-01' });
  assert.deepEqual(at([['2025-03-01', 'Floor', '8000']]), { stage: 'passed_one', stage_date: '2025-03-01' });
  assert.deepEqual(at([]), { stage: 'introduced', stage_date: '2025-01-02' });
  // A law listed with no action that records it does not move the stage (Bill Status can list another bill's law).
  // With a BecameLaw action, the stage is law on that action's day.
  const listed = readBill(madeUp({ type: 'hr', number: 8, laws: [['Public Law', '119-1']], actions: [['2025-02-03', 'IntroReferral', '1000', 'Introduced in House']] }), { type: 'hr', number: 8 });
  assert.deepEqual([listed.actions.map((a) => a.type), listed.laws.length, stageOf(listed)], [['IntroReferral'], 1, { stage: 'introduced', stage_date: '2025-02-03' }]);
  const recorded = readBill(madeUp({ type: 'hr', number: 8, laws: [['Public Law', '119-1']], actions: [['2025-02-03', 'IntroReferral', '1000', 'Introduced in House'], ['2025-04-01', 'BecameLaw', '36000', 'Became Public Law No: 119-1.']] }), { type: 'hr', number: 8 });
  assert.deepEqual(stageOf(recorded), { stage: 'law', stage_date: '2025-04-01' });
  assert.ok(STAGE_RULE.includes('A law Bill Status lists that no action of the bill records does not change its stage.'));
  assert.ok(!STAGE_RULE.includes('or a public or private law listed for it'));
  // A House floor action (another source) that says the bill passed is not read: the Library of Congress's own is.
  const floor = readBill(madeUp({ type: 'hr', number: 7, actions: [['2025-03-01', 'Floor', 'H37100', 'On passage Passed by the Yeas and Nays.', '2'], ['2025-02-01', 'Committee', '5000', 'Reported by the Committee on Ways and Means.']] }), { type: 'hr', number: 7 });
  assert.deepEqual([floor.actions.map((a) => a.code), stageOf(floor).stage], [['5000'], 'reported']);
  // The rule in words names every type and code it reads.
  for (const word of ['BecameLaw', 'Veto', 'President', 'Floor', 'Committee', '36000', '41000', '31000', '8000', '17000', '28000', '5000', '1010', '14000', "OpenGov's reading"]) assert.ok(STAGE_RULE.includes(word), word);
});

test('the selection: a bill or joint resolution with a money committee, a money policy area, a CBO estimate or a law; never a resolution', () => {
  const kept = (type, o = {}) => isSelected(type, readBill(madeUp({ type, number: 9, ...o }), { type, number: 9 }));
  for (const type of BILL_TYPES) {
    assert.equal(kept(type), false, `${type} with nothing`);
    for (const c of COMMITTEES) assert.equal(kept(type, { committees: ['hsii00', c] }), true, `${type} ${c}`);
    for (const p of POLICY_AREAS) assert.equal(kept(type, { policy: p }), true, `${type} ${p}`);
    assert.equal(kept(type, { cbo: [{ date: '2025-03-11T15:41:00Z', title: 'H.R. 9', version: 'As ordered reported', url: 'https://www.cbo.gov/publication/1' }] }), true, `${type} with a CBO estimate`);
    assert.equal(kept(type, { laws: [['Private Law', '119-1']] }), true, `${type} with a law`);
    assert.equal(kept(type, { committees: ['hsii00', 'ssju00'], policy: 'Health' }), false, `${type} with other committees and policy area`);
  }
  // A resolution is never kept, whatever it is about.
  for (const type of TYPES.filter((t) => !BILL_TYPES.includes(t))) assert.equal(kept(type, { committees: ['hswm00'], policy: 'Taxation' }), false, type);
  // The fixtures: every one but the vetoed bill, which is about water projects; H.R. 11379, with no policy area yet, is kept for its
  // committee (Ways and Means); H.R. 4213, an appropriations bill reported as an original measure, never referred, for Appropriations.
  for (const n of FIXTURES) assert.equal(isSelected('hr', record(n)), n !== 131, `H.R. ${n}`);
  assert.equal(record(11379).policy_area, null);
  assert.ok(record(4213).committees.some((c) => c.code === 'hsap00'));
  const block = /<committees>[\s\S]*?<\/committees>/.exec(xmlOf(4213))[0];
  assert.deepEqual([block.includes('<systemCode>hsap00</systemCode>'), block.includes('Referred To'), block.includes('Reported Original Measure')], [true, false, true]);
  for (const word of [...COMMITTEES, ...POLICY_AREAS, 'CBO cost estimate', 'law', 'joint resolution']) assert.ok(SELECTION.includes(word), word);
});

test('a bill is read into what is kept: its title, sponsor, cosponsors not withdrawn, committees, the Library of Congress\'s coded actions, laws, CBO links and its newest text', () => {
  const r = record(1968);
  assert.deepEqual(Object.keys(r), ['title', 'introduced', 'origin_chamber', 'sponsor', 'cosponsors', 'committees', 'policy_area', 'actions', 'latest_action', 'laws', 'cbo', 'text_url']);
  assert.deepEqual([r.title, r.introduced, r.origin_chamber, r.policy_area], ['Full-Year Continuing Appropriations and Extensions Act, 2025', '2025-03-10', 'House', 'Economics and Public Finance']);
  assert.deepEqual(r.sponsor, { name: 'Rep. Cole, Tom [R-OK-4]', bioguide: 'C001053', party: 'R', state: 'OK', district: 4 });
  assert.deepEqual(r.committees.map((c) => c.code), ['hsap00', 'hsbu00']);
  assert.deepEqual(r.laws, [{ type: 'Public Law', number: '119-4' }]);
  // Only the Library of Congress's actions with a numeric code: not its "Intro-H" or "E40000" twins, nor the House's or Senate's own.
  const all = [...xmlOf(1968).matchAll(/<actionCode>([^<]*)<\/actionCode>/g)].map((m) => m[1]);
  assert.ok(all.some((c) => !/^\d+$/.test(c)) && r.actions.every((a) => /^\d+$/.test(a.code)));
  assert.deepEqual(r.actions.map((a) => a.code), ['36000', '36000', '28000', '17000', '8000', '1000']);
  assert.deepEqual(r.latest_action, { date: '2025-03-15', text: 'Became Public Law No: 119-4.' });
  assert.equal(r.text_url, 'https://www.govinfo.gov/content/pkg/BILLS-119hr1968enr/xml/BILLS-119hr1968enr.xml');
  // CBO's estimates as links: the day as published, the title, which version, the page. Nothing else is kept of them.
  assert.deepEqual(r.cbo, [{ date: '2025-03-11T15:41:00Z', title: 'H.R. 1968, Full-Year Continuing Appropriations and Extensions Act, 2025', version: 'As Posted on the Website of the House Committee on Rules, March 8, 2025', url: 'https://www.cbo.gov/publication/61248' }]);
  // Cosponsors who withdrew are not counted; what the reader passes over (a summary's words and amounts) is not kept.
  const m = readBill(madeUp({ type: 's', number: 4, cosponsors: [false, true, false] }), { type: 's', number: 4 });
  assert.equal(m.cosponsors, 2);
  assert.ok(!JSON.stringify(m).includes('summary') && !JSON.stringify(m).includes('$1,000,000'));
  // A file that is not the bill asked for, or lacks what every file has, is refused, never read wrong.
  assert.throws(() => readBill(xmlOf(1968), { type: 'hr', number: 1969 }), Refused);
  assert.throws(() => readBill(xmlOf(1968), { type: 's', number: 1968 }), Refused);
  assert.throws(() => readBill(madeUp({ type: 'hr', number: 5 }).replace(`<congress>${CONGRESS}`, `<congress>${CONGRESS - 1}`), { type: 'hr', number: 5 }), /not of 119 HR 5/);
  assert.throws(() => readBill(madeUp({ type: 'hr', number: 5 }).replace(/<title>[^<]*<\/title>/, ''), { type: 'hr', number: 5 }), /has no title/);
  assert.throws(() => readBill(madeUp({ type: 'hr', number: 5, laws: [['Treaty', '119-1']] }), { type: 'hr', number: 5 }), /not a public or private law/);
  assert.throws(() => readBill('<html><body>Service unavailable</body></html>', { type: 'hr', number: 5 }), /not a Bill Status file/);
  assert.throws(() => parseXml('<billStatus><bill></billStatus>'), Refused);
  assert.throws(() => parseXml('<billStatus><bill>'), Refused);
});

test('no CBO amount is kept: Bill Status gives each estimate as a page to link to, and only its day, title, version and address are read', () => {
  for (const n of FIXTURES) {
    for (const c of record(n).cbo) {
      assert.deepEqual(Object.keys(c), ['date', 'title', 'version', 'url'], `H.R. ${n}`);
      assert.match(c.url, /^https:\/\/www\.cbo\.gov\/publication\/\d+$/, `H.R. ${n}`);
      assert.ok(!/\$\s?\d|\bbillion\b|\bmillion\b/i.test(`${c.title} ${c.version}`), `H.R. ${n}: ${c.title}`);
    }
  }
  assert.ok(FIXTURES.some((n) => record(n).cbo.length > 1), 'a fixture has several estimates');
});

test('a listing is read file by file, with the time and size it gives, its zip apart; one laid out another way is refused', () => {
  const files = [{ name: fileName('hr', 12), last_modified: '01-Feb-2026 10:00', size: 120 }, { name: fileName('hr', 3), last_modified: '12-Dec-2026 20:21', size: 30 }];
  const json = listingOf('hr', files, '12-Dec-2026 20:24');
  const read = readListing(JSON.stringify(json), 'hr');
  assert.deepEqual(read, { files: [{ name: fileName('hr', 3), number: 3, last_modified: '12-Dec-2026 20:21', size: 30 }, { name: fileName('hr', 12), number: 12, last_modified: '01-Feb-2026 10:00', size: 120 }], zip: { last_modified: '12-Dec-2026 20:24', size: json.files.at(-1).size } });
  const refused = (edit, what) => assert.throws(() => readListing(typeof edit === 'string' ? edit : JSON.stringify(edit(structuredClone(json))), 'hr'), Refused, what);
  refused('<html>Service unavailable</html>', 'not JSON');
  refused((j) => ({ items: j.files }), 'no files');
  refused((j) => { j.files[0].folder = true; return j; }, 'a folder');
  refused((j) => { j.files[0].link = 'https://example.invalid/x.xml'; return j; }, 'linked elsewhere');
  refused((j) => { j.files[0].formattedLastModifiedTime = '2026-12-12T20:21:00Z'; return j; }, 'another time');
  refused((j) => { j.files[0].size = '12 KB'; return j; }, 'no size');
  refused((j) => { j.files[0] = { ...j.files[0], name: fileName('s', 12), link: fileUrl('hr', fileName('s', 12)) }; return j; }, 'another kind');
  refused((j) => { j.files.push({ ...j.files[0] }); return j; }, 'twice');
  // The listing's minutes sort in time, whatever their month.
  assert.ok(minuteOf('31-Jan-2026 23:59') < minuteOf('01-Feb-2026 00:00') && minuteOf('09-Dec-2026 20:24') < minuteOf('10-Dec-2026 00:01'));
  assert.equal(minuteText(minuteOf('05-Mar-2025 07:09')), '05-Mar-2025 07:09');
  assert.ok(Number.isNaN(minuteOf('Dec 12, 2026')));
});

test('the Congress in session turns on 3 January of each odd year', () => {
  const next = congressStart(CONGRESS + 1);
  assert.equal(congressOn(congressStart(CONGRESS)), CONGRESS);
  assert.equal(congressOn(`${next.slice(0, 4)}-01-02`), CONGRESS);
  assert.equal(congressOn(next), CONGRESS + 1);
  assert.equal(congressOn(`${Number(next.slice(0, 4)) + 1}-12-31`), CONGRESS + 1);
  assert.match(next, /^\d{4}-01-03$/);
});

test('the check of the listings: each listing\'s count of files equals the files read; not run while a kind is not saved', () => {
  const entry = (n, selected = false) => ({ name: fileName('hr', n), last_modified: '01-Feb-2026 10:00', size: 10, sha256: sha(String(n)), selected, record: selected ? record(1968) : null });
  const files = Object.fromEntries(TYPES.map((t) => [t, { files: [entry(1), entry(2, true)] }]));
  const ok = billsCheck({ files });
  assert.deepEqual([ok.check_id, ok.kind, ok.status, ok.fiscal_year], ['internal.billstatus.read', 'internal', 'pass', null]);
  const unread = { ...files, s: { files: [entry(1), { ...entry(2), sha256: null }] } };
  assert.deepEqual([billsCheck({ files: unread }).status, /s: 2 listed, 1 read/.test(billsCheck({ files: unread }).detail)], ['fail', true]);
  assert.equal(billsCheck({ files: { ...files, hr: { files: [{ ...entry(3, true), record: null }] } } }).status, 'fail');
  const missing = billsCheck({ files: { ...files, sres: null } });
  assert.deepEqual([missing.status, missing.detail.includes(rawFile('govinfo_billstatus', keyOf('sres')))], ['skipped', true]);
  // A bill gone from a listing is a lost entry, by its file's name.
  assert.deepEqual(lostEntries([entry(1), entry(2)], [entry(2)], ENTRY.govinfo_billstatus), [fileName('hr', 1)]);
});

test('askGovInfo gives up on a request after 20 seconds, tries it twice, and does not ask again for a file that is not there (HTTP 404)', async () => {
  assert.deepEqual([TIMEOUT, TRIES], [20_000, 2]);
  const real = globalThis.fetch;
  const seen = [];
  try {
    globalThis.fetch = async (url, init) => { seen.push(init.signal instanceof AbortSignal); throw new DOMException('The operation was aborted due to timeout', 'TimeoutError'); };
    await assert.rejects(askGovInfo(listingUrl('hr')), / failed after 2 attempts: The operation was aborted due to timeout/);
    assert.deepEqual(seen, [true, true]);
    seen.length = 0;
    globalThis.fetch = async (url, init) => { seen.push(init.signal instanceof AbortSignal); return new Response('gone', { status: 404 }); };
    await assert.rejects(askGovInfo(fileUrl('hr', fileName('hr', 1))), (err) => err.final === true && /HTTP 404/.test(err.message));
    assert.deepEqual(seen, [true]);
    // A listing is asked for as JSON (GovInfo answers its web page otherwise); a file or a zip as it is.
    const accepts = [];
    globalThis.fetch = async (url, init) => { accepts.push([url, new Headers(init.headers).get('accept'), new Headers(init.headers).get('user-agent')]); return new Response('{}'); };
    for (const url of [listingUrl('hr'), fileUrl('hr', fileName('hr', 1)), fileUrl('hr', zipName('hr'))]) await askGovInfo(url);
    assert.deepEqual(accepts, [[listingUrl('hr'), 'application/json', 'opengov-data-pipeline'], [fileUrl('hr', fileName('hr', 1)), null, 'opengov-data-pipeline'], [fileUrl('hr', zipName('hr')), null, 'opengov-data-pipeline']]);
  } finally {
    globalThis.fetch = real;
  }
});

test('readType asks for the changed files two at a time, never more, and reads them all', async () => {
  const files = Array.from({ length: ZIP_FROM }, (_, i) => ({ name: fileName('hr', i + 1), last_modified: '02-Feb-2026 10:00', xml: madeUp({ type: 'hr', number: i + 1, policy: 'Taxation' }) }));
  const savedFile = { files: files.map((f) => ({ name: f.name, last_modified: '01-Feb-2026 10:00', size: Buffer.byteLength(f.xml), sha256: null, selected: false, record: null })) };
  let open = 0, most = 0;
  const ask = async (url) => {
    if (url === listingUrl('hr')) return Buffer.from(JSON.stringify(listingOf('hr', files.map((f) => ({ ...f, size: Buffer.byteLength(f.xml) })), '02-Feb-2026 10:01')));
    open++;
    most = Math.max(most, open);
    await new Promise((r) => setImmediate(r));
    open--;
    return Buffer.from(files.find((f) => fileUrl('hr', f.name) === url).xml);
  };
  const got = await readType('hr', savedFile, { ask, heldTo: (a, b) => lostEntries(a, b, ENTRY.govinfo_billstatus) });
  assert.deepEqual([most, got.read, got.zip, got.files.every((f) => f.selected && f.sha256 === sha(files.find((k) => k.name === f.name).xml))], [AT_ONCE, ZIP_FROM, false, true]);
  assert.equal(AT_ONCE, 2);
});

test('readType unpacks a file of the zip only to read it: a file that has not changed is never unpacked', async () => {
  // S. 1 has not changed; S. 2 to S. (ZIP_FROM + 2) have, so the kind is read from its zip. S. 1 comes first in the zip, its packed
  // bytes spoiled: unpacked, it would throw.
  const files = Array.from({ length: ZIP_FROM + 2 }, (_, i) => ({ name: fileName('s', i + 1), last_modified: i ? '02-Feb-2026 10:00' : '01-Feb-2026 10:00', xml: madeUp({ type: 's', number: i + 1, policy: 'Taxation' }) }));
  const zip = zipOf(Object.fromEntries(files.map((f) => [f.name, f.xml])));
  const first = 30 + Buffer.byteLength(files[0].name);
  zip.fill(0xff, first, first + 8);
  const savedFile = { files: files.map((f) => ({ name: f.name, last_modified: '01-Feb-2026 10:00', size: Buffer.byteLength(f.xml), sha256: sha(f.xml), selected: true, record: null })) };
  const limits = [];
  const ask = async (url, how) => {
    if (url === listingUrl('s')) return Buffer.from(JSON.stringify(listingOf('s', files.map((f) => ({ ...f, size: Buffer.byteLength(f.xml) })), '02-Feb-2026 10:01')));
    if (url === fileUrl('s', zipName('s'))) { limits.push(how); return zip; }
    throw new Error(`asked for ${url}`);
  };
  const got = await readType('s', savedFile, { ask, heldTo: (a, b) => lostEntries(a, b, ENTRY.govinfo_billstatus) });
  assert.deepEqual([got.zip, got.read, got.files[0]], [true, ZIP_FROM + 1, savedFile.files[0]]);
  // The zip, up to 35 MB, has a time limit of its own, longer than a listing's or a file's, and is asked for once.
  assert.deepEqual(limits, [{ timeout: ZIP_TIMEOUT, tries: ZIP_TRIES }]);
  assert.deepEqual([ZIP_TIMEOUT, ZIP_TRIES], [120_000, 1]);
  assert.ok(ZIP_TIMEOUT > TIMEOUT);
  // While no zip is asked for in the run, a kind that needs its zip waits, said as not asked for.
  await assert.rejects(readType('s', savedFile, { ask, heldTo: (a, b) => lostEntries(a, b, ENTRY.govinfo_billstatus), zips: 'another zip was not answered' }), (err) => !(err instanceof Refused) && err.message.startsWith(`not asked for: ${zipName('s')}, because another zip was not answered (its listing names ${ZIP_FROM + 1} files to read, more than ${ZIP_FROM}`));
  assert.equal(limits.length, 1);
  assert.ok(got.files.slice(1).every((f) => f.sha256 === sha(files.find((k) => k.name === f.name).xml)));
  // Spoiled bytes of a file that is read are refused, never read wrong.
  const spoiled = structuredClone(files);
  spoiled[0].last_modified = '02-Feb-2026 10:00';
  const ask2 = async (url) => (url === listingUrl('s') ? Buffer.from(JSON.stringify(listingOf('s', spoiled.map((f) => ({ ...f, size: Buffer.byteLength(f.xml) })), '02-Feb-2026 10:01'))) : ask(url));
  await assert.rejects(readType('s', savedFile, { ask: ask2, heldTo: (a, b) => lostEntries(a, b, ENTRY.govinfo_billstatus) }), (err) => err instanceof Refused && err.message.startsWith(`${fileName('s', 1)} could not be read: `));
});

// ---- On the stand-in network (fetch-harness.mjs) ----

const SRC = 'govinfo_billstatus';
const pathOf = (type) => rawFile(SRC, keyOf(type));
const T0 = Math.floor(Date.parse(NOW) / 60_000) - 24 * 60;
/** GovInfo's files of each kind: the fixtures as H.R.s; a made-up Senate bill on taxes and one on other things; one measure of every other kind. */
function govinfo() {
  const at = minuteText(T0);
  const kinds = Object.fromEntries(TYPES.map((t) => [t, []]));
  for (const n of FIXTURES) kinds.hr.push({ name: fileName('hr', n), last_modified: at, xml: xmlOf(n) });
  kinds.s.push({ name: fileName('s', 21), last_modified: at, xml: madeUp({ type: 's', number: 21, policy: 'Taxation' }) }, { name: fileName('s', 22), last_modified: at, xml: madeUp({ type: 's', number: 22, policy: 'Health', committees: ['sshr00'] }) });
  for (const t of TYPES.filter((x) => !['hr', 's'].includes(x))) kinds[t].push({ name: fileName(t, 1), last_modified: at, xml: madeUp({ type: t, number: 1, policy: 'Taxation', committees: ['hswm00'] }) });
  return kinds;
}
/** A copy of the project with no kind of Bill Status saved, and a first run at NOW that reads every kind from GovInfo's stand-in. */
async function seeded(kinds = govinfo()) {
  const root = await copyOfSaved();
  await editManifest(root, (m) => { m.files = m.files.filter((f) => f.source !== SRC); });
  await rm(join(root, 'data/raw', SRC), { recursive: true, force: true });
  const net = { states: 'whole', bills: { kinds } };
  const first = await run(root, net);
  return { root, first, net, kinds };
}
const shas = (root) => Object.fromEntries(TYPES.map((t) => [t, shaOf(root, pathOf(t))]));
const asked = (net) => net.asked.bills.map((a) => [a.kind, a.type, a.name]);
const ours = (r) => r.problems.filter((p) => p.source === SRC);

test('a first run reads each kind from its zip, saves the rows read (never the XML), and the build exports every selected bill with its GovInfo XML', async () => {
  const { root, first, net, kinds } = await seeded();
  // Eight listings and eight zips; no file one by one.
  assert.deepEqual(asked(net), TYPES.flatMap((t) => [['listing', t, null], ['zip', t, zipName(t)]]));
  assert.ok(net.asked.bills.every((a) => a.limited));
  assert.deepEqual(ours(first), []);
  assert.deepEqual(first.changed.filter((c) => c.source === SRC).map((c) => [c.path, c.kind]), TYPES.map((t) => [pathOf(t), 'new']));
  for (const t of TYPES) {
    const file = await fileOf(root, pathOf(t));
    assert.deepEqual(Object.keys(file), ['listing_url', 'retrieved', 'files']);
    assert.deepEqual([file.listing_url, file.retrieved], [listingUrl(t), NOW]);
    assert.deepEqual(file.files.map((f) => f.name), kinds[t].map((f) => f.name).sort((a, b) => Number(/(\d+)\.xml/.exec(a)[1]) - Number(/(\d+)\.xml/.exec(b)[1])));
    for (const f of file.files) {
      const given = kinds[t].find((k) => k.name === f.name);
      assert.deepEqual(Object.keys(f), ['name', 'last_modified', 'size', 'sha256', 'selected', 'record']);
      assert.deepEqual([f.last_modified, f.size, f.sha256], [given.last_modified, Buffer.byteLength(given.xml), sha(given.xml)]);
      assert.equal(f.record === null, !f.selected);
    }
    assert.ok(!/<billStatus|<bill>|<actions>/.test(readFileSync(join(root, pathOf(t)), 'utf8')), t);
    assert.equal(entryOf(first.manifest, pathOf(t)).sha256, shaOf(root, pathOf(t)));
    assert.equal(entryOf(first.manifest, pathOf(t)).rows, kinds[t].length);
  }
  // The build: every selected bill, with its stage, its GovInfo XML as the request, and the saved file and entry it was read from.
  const data = await compute(root);
  const b = data.bills;
  assert.deepEqual(Object.keys(b), ['schema', 'congress', 'data_changed_at', 'source', 'selection', 'stage_rule', 'counts', 'committees', 'bills']);
  assert.deepEqual([b.schema, b.congress, b.data_changed_at, b.selection, b.stage_rule], [1, CONGRESS, NOW, SELECTION, STAGE_RULE]);
  assert.deepEqual(b.source, { key: SRC, title: SOURCES[SRC].title, publisher: SOURCES[SRC].publisher, terms: 'public domain (17 U.S.C. 105)', listing_urls: TYPES.map(listingUrl) });
  const total = TYPES.reduce((n, t) => n + kinds[t].length, 0);
  const selected = [...FIXTURES.filter((n) => n !== 131).map((n) => `${CONGRESS}-hr-${n}`), `${CONGRESS}-s-21`, `${CONGRESS}-hjres-1`, `${CONGRESS}-sjres-1`];
  assert.deepEqual(b.counts, { listed: total, read: total, selected: selected.length });
  assert.deepEqual(b.bills.map((x) => x.id).sort(), selected.sort());
  for (const x of b.bills) {
    const t = x.type, given = kinds[t].find((k) => k.name === fileName(t, x.number));
    assert.deepEqual([x.verify_url, x.raw_path, x.sha256, x.last_modified], [fileUrl(t, fileName(t, x.number)), pathOf(t), sha(given.xml), given.last_modified]);
    assert.deepEqual(Object.keys(x), ['id', 'type', 'number', 'title', 'introduced', 'origin_chamber', 'sponsor', 'cosponsors', 'committees', 'policy_area', 'stage', 'stage_date', 'latest_action', 'actions', 'laws', 'cbo', 'text_url', 'verify_url', 'raw_path', 'sha256', 'last_modified']);
  }
  const hr = (n) => b.bills.find((x) => x.id === `${CONGRESS}-hr-${n}`);
  for (const n of FIXTURES.filter((n) => n !== 131)) assert.equal(hr(n).stage, STAGES[n], `H.R. ${n}`);
  assert.deepEqual([hr(1968).laws, hr(1968).committees], [[{ type: 'public', number: '119-4' }], ['hsap00', 'hsbu00']]);
  // A bill with no policy area yet is kept, with none.
  assert.equal(hr(11379).policy_area, null);
  // Each committee named once, by its code, as Bill Status names it.
  assert.deepEqual(b.committees.hsap00, { name: 'Appropriations Committee', chamber: 'House' });
  assert.ok(b.bills.every((x) => x.committees.every((c) => b.committees[c])));
  // The check of the listings passed; the index names the file, and the export writes it.
  assert.equal(data.validations.find((v) => v.check_id === 'internal.billstatus.read').status, 'pass');
  await writeExport(root, data);
  const index = JSON.parse(readFileSync(join(root, 'data/export/index.json'), 'utf8'));
  assert.equal(index.files.bills, `bills/federal-${CONGRESS}.json`);
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'data/export', index.files.bills), 'utf8')), data.bills);
  // The run says what it read.
  const s = summaryOf(SAVED_CHECKS, first);
  assert.ok(s.lines.some((l) => l.startsWith(`  Bills: 8 of GovInfo's 8 ${SOURCES[SRC].title} listings of the ${ordinal(CONGRESS)} Congress read, naming ${total} files. ${total} files changed and were read (${TYPES.join(', ')} from their zips), in `) && l.endsWith(` ${selected.length} bills are kept as money bills.`)), s.lines.join('\n'));
});

test('the next day: the eight listings, then only the files that changed or are new, one by one; every other kind\'s file stays byte for byte', async () => {
  const { root, kinds } = await seeded();
  const before = shas(root);
  // H.R. 1152 has passed the Senate since; S. 23 is new.
  const next = structuredClone(kinds);
  const at = minuteText(T0 + 60);
  const k1152 = next.hr.find((f) => f.name === fileName('hr', 1152));
  Object.assign(k1152, { last_modified: at, xml: k1152.xml.replace('<actions>', '<actions>\n      <item>\n        <actionDate>2026-11-20</actionDate>\n        <text>Passed/agreed to in Senate: Passed Senate without amendment by Unanimous Consent.</text>\n        <type>Floor</type>\n        <actionCode>17000</actionCode>\n        <sourceSystem>\n          <code>9</code>\n          <name>Library of Congress</name>\n        </sourceSystem>\n      </item>') });
  next.s.push({ name: fileName('s', 23), last_modified: at, xml: madeUp({ type: 's', number: 23, committees: ['ssfi00'] }) });
  const net = { states: 'whole', bills: { kinds: next } };
  const r = await run(root, net, later(1, NOW));
  assert.deepEqual(asked(net), [...TYPES.map((t) => ['listing', t, null]).slice(0, 1), ['file', 'hr', fileName('hr', 1152)], ['listing', 's', null], ['file', 's', fileName('s', 23)], ...TYPES.slice(2).map((t) => ['listing', t, null])]);
  assert.deepEqual(ours(r), []);
  assert.deepEqual(r.changed.filter((c) => c.source === SRC).map((c) => [c.path, c.kind]), [[pathOf('hr'), 'revised'], [pathOf('s'), 'revised']]);
  const after = shas(root);
  for (const t of TYPES.filter((x) => !['hr', 's'].includes(x))) assert.equal(after[t], before[t], t);
  for (const t of TYPES.filter((x) => !['hr', 's'].includes(x))) assert.equal(entryOf(r.manifest, pathOf(t)).checked_at, later(1, NOW), t);
  const hr = await fileOf(root, pathOf('hr'));
  const e1152 = hr.files.find((f) => f.name === fileName('hr', 1152));
  assert.deepEqual([e1152.last_modified, e1152.sha256, stageOf(e1152.record).stage], [at, sha(k1152.xml), 'passed_both']);
  // An unchanged entry is as it was saved.
  const saved1968 = (await fileOf(root, pathOf('hr'))).files.find((f) => f.name === fileName('hr', 1968));
  assert.equal(saved1968.last_modified, minuteText(T0));
  assert.ok((await compute(root)).bills.bills.some((x) => x.id === `${CONGRESS}-s-23`));
  // A day after that, nothing has changed: eight listings, and nothing is written.
  const quiet = { states: 'whole', bills: { kinds: next } };
  const q = await run(root, quiet, later(2, NOW));
  assert.deepEqual(asked(quiet), TYPES.map((t) => ['listing', t, null]));
  assert.deepEqual([shas(root), q.changed.filter((c) => c.source === SRC)], [after, []]);
  const s = summaryOf(SAVED_CHECKS, q);
  assert.ok(s.lines.some((l) => / naming \d+ files\. None changed, in [\d.]+ seconds \(8 requests, /.test(l)), s.lines.join('\n'));
});

test('more than ZIP_FROM changed files of a kind are read from its zip; a file dated at or after the zip\'s minute is asked for on its own', async () => {
  const { root, kinds } = await seeded();
  const next = structuredClone(kinds);
  const at = minuteText(T0 + 60), late = minuteText(T0 + 120);
  for (let n = 1; n <= ZIP_FROM; n++) next.sres.push({ name: fileName('sres', 100 + n), last_modified: at, xml: madeUp({ type: 'sres', number: 100 + n }) });
  next.sres.push({ name: fileName('sres', 99), last_modified: late, xml: madeUp({ type: 'sres', number: 99 }) });
  const net = { states: 'whole', bills: { kinds: next, zipModified: (t) => (t === 'sres' ? late : minuteText(T0 + 1)) } };
  const r = await run(root, net, later(1, NOW));
  assert.deepEqual(asked(net).filter(([, t]) => t === 'sres'), [['listing', 'sres', null], ['zip', 'sres', zipName('sres')], ['file', 'sres', fileName('sres', 99)]]);
  assert.deepEqual(ours(r), []);
  const file = await fileOf(root, pathOf('sres'));
  assert.equal(file.files.length, ZIP_FROM + 2);
  assert.ok(file.files.every((f) => f.sha256 === sha(next.sres.find((k) => k.name === f.name).xml)));
  // A file of the zip that is not the size the listing gives (the zip holds an older copy) is asked for on its own too.
  const stale = structuredClone(next);
  const k21 = stale.sres.find((f) => f.name === fileName('sres', 150));
  const older = k21.xml;
  for (const f of stale.sres.filter((x) => x.name !== fileName('sres', 99))) Object.assign(f, { last_modified: minuteText(T0 + 150), xml: f.xml.replace('Introduced.', 'Referred.') });
  const zipped = zipOf(Object.fromEntries(stale.sres.map((f) => [f.name, f.name === k21.name ? older : f.xml])));
  const net1 = { states: 'whole', bills: { kinds: stale, zipModified: () => minuteText(T0 + 160), zip: (t, buf) => (t === 'sres' ? zipped : buf) } };
  await run(root, net1, later(2, NOW));
  assert.deepEqual(asked(net1).filter(([, t]) => t === 'sres'), [['listing', 'sres', null], ['zip', 'sres', zipName('sres')], ['file', 'sres', k21.name]]);
  assert.equal((await fileOf(root, pathOf('sres'))).files.find((f) => f.name === k21.name).sha256, sha(k21.xml));
  // Fewer changed files than that are asked for one by one.
  const few = structuredClone(stale);
  // (Every file but S. Res. 99 reads "Referred." by now.)
  for (const f of few.sres.slice(0, 3)) Object.assign(f, { last_modified: minuteText(T0 + 180), xml: f.xml.replace('Referred.', 'Agreed to.') });
  // (One of them changed size only, at the minute it had: that is a change too.)
  Object.assign(few.sres[3], { xml: few.sres[3].xml.replace('Referred.', 'Referred, at length.') });
  assert.ok(few.sres.slice(0, 4).every((f, i) => f.xml !== stale.sres[i].xml), 'each of the four files changed');
  const net2 = { states: 'whole', bills: { kinds: few } };
  await run(root, net2, later(3, NOW));
  assert.deepEqual(asked(net2).filter(([, t]) => t === 'sres').map(([k]) => k), ['listing', 'file', 'file', 'file', 'file']);
});

test('a bill gone from a listing is refused and the saved copy stands; refused again in the next run, the run fails', async () => {
  const { root, kinds } = await seeded();
  const before = shas(root);
  const next = structuredClone(kinds);
  next.hr = next.hr.filter((f) => f.name !== fileName('hr', 5349));
  const one = await run(root, { states: 'whole', bills: { kinds: next } }, later(1, NOW));
  const two = await run(root, { states: 'whole', bills: { kinds: next } }, later(2, NOW));
  for (const r of [one, two]) {
    assert.deepEqual(ours(r).map((p) => [p.record_date, p.kept_previous, p.refused_since, p.refused_as ?? null]), [[keyOf('hr'), true, later(1, NOW), null]]);
    assert.match(ours(r)[0].message, new RegExp(`the listing of hr lacks 1 file that the saved copy has \\(${fileName('hr', 5349)}\\)`));
  }
  assert.deepEqual(shas(root), before);
  assert.equal(summaryOf(SAVED_CHECKS, one).failed, false);
  const s = summaryOf(SAVED_CHECKS, two);
  assert.equal(s.failed, true);
  assert.match(s.lines.join('\n'), new RegExp(`refused in two runs running, so a person has to look at the source: ${SOURCES[SRC].title.replace(/[()]/g, '\\$&')} \\(${keyOf('hr')}\\)`));
});

test('a listing or a file laid out another way is refused, and the kind\'s saved copy stands; refused again in the next run, it is reported and the run does not fail', async () => {
  const { root, kinds } = await seeded();
  const before = shas(root);
  const next = structuredClone(kinds);
  const k = next.s.find((f) => f.name === fileName('s', 21));
  Object.assign(k, { last_modified: minuteText(T0 + 60), xml: k.xml.replace(`<number>21</number>`, '<number>12</number>') });
  const net = () => ({ states: 'whole', bills: { kinds: next, listing: (type, json) => (type === 'hjres' ? { error: 'Service unavailable' } : json) } });
  const r = await run(root, net(), later(1, NOW));
  const two = await run(root, net(), later(2, NOW));
  for (const x of [r, two]) {
    assert.deepEqual(ours(x).map((p) => [p.record_date, p.kept_previous, p.refused_since, p.refused_as]), [[keyOf('s'), true, later(1, NOW), 'layout'], [keyOf('hjres'), true, later(1, NOW), 'layout']]);
    assert.match(ours(x)[0].message, /is the Bill Status of 119 S 12, not of 119 S 21/);
    assert.match(ours(x)[1].message, /the listing of hjres has no list of files/);
  }
  assert.deepEqual(shas(root), before);
  // (A spoiled file or a new format at GovInfo must not stop the budget data: the run says so, and when each kind was last read.)
  const s = summaryOf(SAVED_CHECKS, two);
  assert.equal(s.failed, false);
  const text = s.lines.join('\n');
  // Each kind with its own reason.
  for (const [i, t] of ['s', 'hjres'].entries()) assert.ok(s.lines.includes(`    ${keyOf(t)}: ${ours(two)[i].message}.`), t);
  assert.ok(text.includes(`    The answer was refused in the run before as well (first refused ${later(1, NOW).slice(0, 10)}). GovInfo's listing or file is laid out in a way OpenGov does not read: look at it. Until it can be read, the saved copy stands. This does not fail the run.`), text);
  assert.ok(text.includes(`    Last read in full from GovInfo: ${keyOf('s')}, ${keyOf('hjres')} on ${NOW.slice(0, 10)}.`), text);
  assert.doesNotMatch(text, /refused in two runs running/);
});

test('a zip GovInfo does not answer, given its own longer limit, keeps its kind\'s saved copy; no further zip is asked for, but the other kinds are read, and the run says so and does not fail', async () => {
  const { root, kinds } = await seeded();
  // H. Res. has more than ZIP_FROM new files, so it takes its zip, which never comes; S. has one changed file; S. Res. is not saved,
  // so it would take its zip too.
  const next = structuredClone(kinds);
  const at = minuteText(T0 + 60);
  for (let n = 1; n <= ZIP_FROM + 1; n++) next.hres.push({ name: fileName('hres', 100 + n), last_modified: at, xml: madeUp({ type: 'hres', number: 100 + n }) });
  const k21 = next.s.find((f) => f.name === fileName('s', 21));
  Object.assign(k21, { last_modified: at, xml: k21.xml.replace('Introduced.', 'Referred.') });
  await editManifest(root, (m) => { m.files = m.files.filter((f) => f.path !== pathOf('sres')); });
  await rm(join(root, pathOf('sres')), { force: true });
  const before = { hres: shaOf(root, pathOf('hres')) };
  const net = { states: 'whole', bills: { kinds: next, hang: (w) => w.kind === 'zip' && w.type === 'hres' } };
  const r = await run(root, net, later(1, NOW));
  // Every listing is read; the H. Res. zip is asked for once; S.'s changed file is read; no zip of S. Res. is asked for.
  assert.deepEqual(asked(net), TYPES.flatMap((t) => [['listing', t, null], ...(t === 's' ? [['file', 's', fileName('s', 21)]] : t === 'hres' ? [['zip', 'hres', zipName('hres')]] : [])]));
  assert.deepEqual(r.changed.filter((c) => c.source === SRC).map((c) => [c.path, c.kind]), [[pathOf('s'), 'revised']]);
  assert.equal(shaOf(root, pathOf('hres')), before.hres);
  assert.deepEqual(ours(r).map((p) => [p.record_date, p.kept_previous, p.refused_since ?? null]), [[keyOf('hres'), true, null], [keyOf('sres'), false, null]]);
  assert.match(ours(r)[0].message, new RegExp(`${zipName('hres')} failed after 1 attempt: .*GovInfo answered the listing of hres, but not ${zipName('hres')} within ${ZIP_TIMEOUT / 1000} seconds \\(its listing names ${ZIP_FROM + 1} files to read, more than ${ZIP_FROM}, so they are read from ${zipName('hres')}\\)\\. The zip is asked for again in the next run$`));
  const one = kinds.sres.length === 1;
  assert.equal(ours(r)[1].message, `not asked for: ${zipName('sres')}, because ${zipName('hres')} was not answered earlier in this run (its listing names ${kinds.sres.length} file${one ? '' : 's'} to read, and no copy of this kind is saved, so ${one ? 'it is' : 'they are'} read from ${zipName('sres')})`);
  const s = summaryOf(SAVED_CHECKS, r);
  assert.equal(s.failed, false);
  for (const p of ours(r)) assert.ok(s.lines.includes(`    ${p.record_date}: ${p.message}.`), p.record_date);
  assert.ok(s.lines.includes(`    Last read in full from GovInfo: ${keyOf('hres')} on ${NOW.slice(0, 10)}.`), s.lines.join('\n'));
});

test('a kind not saved whose listing names no file is refused, nothing is saved or listed for it, and the run does not fail', async () => {
  const { root, kinds } = await seeded();
  await editManifest(root, (m) => { m.files = m.files.filter((f) => f.path !== pathOf('sconres')); });
  await rm(join(root, pathOf('sconres')), { force: true });
  const net = { states: 'whole', bills: { kinds: { ...kinds, sconres: [] }, zipModified: () => minuteText(T0) } };
  const r = await run(root, net, later(1, NOW));
  assert.deepEqual(ours(r).map((p) => [p.record_date, p.kept_previous, p.refused_as]), [[keyOf('sconres'), false, 'layout']]);
  assert.match(ours(r)[0].message, /the listing of sconres names no file, so nothing is saved for this kind until it names one/);
  assert.ok(r.manifest.files.every((f) => typeof f.path === 'string'));
  assert.equal(entryOf(r.manifest, pathOf('sconres')), undefined);
  assert.equal(summaryOf(SAVED_CHECKS, r).failed, false);
});

test('the About page\'s words for Bill Status say what is saved for the Bills tab, not that the tab shows it, each sentence 25 words or fewer', () => {
  const words = SOURCES[SRC].used_for;
  assert.match(words, /^Saved for the Bills tab: /);
  assert.doesNotMatch(words, /^The Bills tab/);
  for (const sentence of words.split(/(?<=\.)\s+/)) assert.ok(sentence.split(/\s+/).length <= 25, sentence);
});

test('with GovInfo not answering, each request is tried twice with a time limit, no further kind is asked for, the saved copies stand, and the run does not fail', async () => {
  const { root, kinds } = await seeded();
  const before = shas(root), entries = await manifestOf(root);
  for (const how of ['down', 'hang']) {
    const net = { states: 'whole', bills: { kinds, [how]: () => true } };
    const r = await run(root, net, later(1, NOW));
    assert.deepEqual(asked(net), [['listing', 'hr', null], ['listing', 'hr', null]], how);
    assert.ok(net.asked.bills.every((a) => a.limited), how);
    assert.deepEqual(ours(r).map((p) => [p.record_date, p.kept_previous, p.refused_since ?? null]), TYPES.map((t) => [keyOf(t), true, null]), how);
    assert.match(ours(r)[0].message, / failed after 2 attempts: /);
    assert.ok(ours(r).slice(1).every((p) => p.message === 'not asked for, because www.govinfo.gov had not answered earlier in this run'), how);
    assert.deepEqual(shas(root), before);
    for (const t of TYPES) assert.deepEqual(entryOf(r.manifest, pathOf(t)), entryOf(entries, pathOf(t)), `${how}: ${t}`);
    assert.equal(summaryOf(SAVED_CHECKS, r).failed, false, how);
  }
  // A changed file GovInfo does not give keeps that kind's saved copy whole; the next run asks again.
  const next = structuredClone(kinds);
  Object.assign(next.hr.find((f) => f.name === fileName('hr', 4213)), { last_modified: minuteText(T0 + 60) });
  const net = { states: 'whole', bills: { kinds: next, down: (w) => w.kind === 'file' } };
  const r = await run(root, net, later(1, NOW));
  assert.deepEqual(ours(r).map((p) => [p.record_date, p.kept_previous]), [[keyOf('hr'), true], ...TYPES.slice(1).map((t) => [keyOf(t), true])]);
  assert.deepEqual(shas(root), before);
});

test('a kind not saved whose listing GovInfo answers HTTP 404 is reported, with nothing to fall back on, and the run does not fail; the export waits for every kind', async () => {
  const { root, kinds } = await seeded();
  await editManifest(root, (m) => { m.files = m.files.filter((f) => f.path !== pathOf('sconres')); });
  await rm(join(root, pathOf('sconres')), { force: true });
  const net = { states: 'whole', bills: { kinds, gone: (w) => w.type === 'sconres' } };
  const r = await run(root, net, later(1, NOW));
  assert.deepEqual(ours(r).map((p) => [p.record_date, p.kept_previous, p.refused_since ?? null]), [[keyOf('sconres'), false, null]]);
  assert.match(ours(r)[0].message, /HTTP 404/);
  assert.equal(summaryOf(SAVED_CHECKS, r).failed, false);
  const data = await compute(root);
  assert.equal(data.bills, null);
  const check = data.validations.find((v) => v.check_id === 'internal.billstatus.read');
  assert.deepEqual([check.status, check.detail.includes(pathOf('sconres'))], ['skipped', true]);
});

test('once the next Congress has begun, the run says the Bills tab keeps this one\'s bills until a person moves CONGRESS, and does not fail', async () => {
  const { first } = await seeded();
  const start = congressStart(CONGRESS + 1);
  const at = (day) => summaryOf(SAVED_CHECKS, { ...first, manifest: { ...first.manifest, fetched_at: `${day}T22:17:00.000Z` } });
  const turned = at(start);
  assert.ok(turned.lines.includes(`  A new Congress: the ${ordinal(CONGRESS + 1)} began on ${start}. The Bills tab keeps the ${ordinal(CONGRESS)} Congress's bills until CONGRESS in src/billstatus.mjs is moved (see CONTRIBUTING).`), turned.lines.join('\n'));
  assert.equal(turned.failed, false);
  assert.ok(!at(`${start.slice(0, 4)}-01-02`).lines.some((l) => l.startsWith('  A new Congress')));
});

test('billsOf makes nothing while a kind is not saved, and names what is missing', () => {
  const kinds = Object.fromEntries(TYPES.map((t) => [t, { files: [] }]));
  assert.deepEqual(billsOf({ files: { ...kinds, hres: null }, paths: (t) => pathOf(t), source: { key: SRC, ...SOURCES[SRC] } }), { bills: null, missing: ['hres'] });
});
