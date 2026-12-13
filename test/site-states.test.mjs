// The pop-ups on a state's page, checked as a reader would see them.
// This runs the site's own view-building code (web/state-views.js) over data/export/: every state
// and territory in every fiscal year, every level that can be opened, and every state budget.
//   - Every pop-up gives its amount exactly and names the source, the measure and the period.
//   - "The request that returns it" is the request the data was downloaded with, limits included.
//   - A link to "the saved data" opens the file that holds the number.
//   - What OpenGov works out itself (a group, a remainder) is labelled as calculated.
// And the maps: which rows are drawn, what the notes under them say is not drawn, and why.
// (Display rules 1 to 3 for the state diagrams are checked in test/site.test.mjs. What the page and the
// map draw, shape by shape, is checked in test/site-page.test.mjs.)
// Nothing here expects a particular amount, date, count or state from the saved data, which is refreshed:
// each test states the rule, and the cases the data may not hold are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, printed, requestLine } from '../web/views.js';
import { awardsView, budgetView, budgetTag, stateSheet, countySheet, placeKey, landNote, landTags, landStat, mapTotal, rankedRows, lateAwards, lateTag, recordedBadge, awardsWhen, countyPlan, countyCoverage, countyNote, countyTag, outlinesToUse, scaleTop, capNote, POPULATION, COUNTY_POPULATION, populationNote, statePerPerson, mapRows } from '../web/state-views.js';
import { checkTag, bodyText } from '../web/info.js';
import { drawMap } from '../web/map-draw.js';
import { exact, money, dollars, part, day } from '../web/lib.js';

// Stand-ins for the few browser objects the view code and the map touch: an element and the page's colours.
class El {
  constructor(tag) { this.tag = tag; this.attrs = {}; this.children = []; this.style = {}; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  addEventListener() {}
  append(...kids) { this.children.push(...kids); }
  appendChild(kid) { this.children.push(kid); return kid; }
  replaceChildren(...kids) { this.children = kids; }
  getBoundingClientRect() { return { width: 0 }; }
  get textContent() { return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); }
}
globalThis.Node = El;
globalThis.document = { createElement: (tag) => new El(tag), createElementNS: (ns, tag) => new El(tag), createTextNode: (s) => String(s), documentElement: {} };
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '#ff5d6c' });

const root = new URL('../', import.meta.url);
const read = (path) => JSON.parse(readFileSync(new URL(`data/export/${path}`, root), 'utf8'));
const cents = (v) => Math.round(v * 100);
const sum = (xs) => xs.reduce((t, x) => t + cents(x), 0);
const textOf = (parts) => (parts ?? []).map((x) => (typeof x === 'string' ? x : x.textContent)).join('');
const hrefs = (parts) => (parts ?? []).filter((x) => typeof x !== 'string').map((x) => x.attrs.href);
/** A printed request, taken apart: where it is sent and what is sent. */
const parse = (req) => { const m = /^POST (\S+) (\{.*\})$/.exec(req); return { url: m[1], body: JSON.parse(m[2]) }; };

/** Every view one diagram can show, as { view, node } for each node in it. */
function* nodesOf(top) {
  const visit = function* (path) {
    const fx = { top, path: [...path] };
    const view = resolve(fx);
    assert.deepEqual(fx.path, path, 'a branch that offers to open must open');
    for (const node of [...view.L, ...view.R]) yield { view, node, depth: path.length };
    for (const n of view.R) if (n.kids) yield* visit([...path, n.id]);
  };
  yield* visit([]);
}

// Walk the real data once.
const index = read('index.json');
const awards = []; // one entry per node of every awards diagram
const stateYears = [];
for (const fy of index.state_detail_years) {
  const detail = read(`state-detail/${fy}.json`), states = read(`states/${fy}.json`);
  for (const st of states.states) {
    const d = detail.states[st.code];
    if (!d) continue;
    stateYears.push({ fy, st, d, detail, states });
    for (const x of nodesOf(() => awardsView(st, d, detail, fy, states))) awards.push({ ...x, fy, st, d, detail, states, where: `${fy} ${st.code} / ${x.view.crumbs.join(' / ') || 'top'} / ${x.node.label}` });
  }
}
const budgets = [];
for (const y of index.state_budget_years) {
  const b = read(`state-budgets/${y}.json`);
  for (const [name, tree] of Object.entries(b.states)) for (const x of nodesOf(() => budgetView(tree, b))) budgets.push({ ...x, b, name, where: `${y} ${name} / ${x.view.crumbs.join(' / ') || 'top'} / ${x.node.label}` });
}
const none = (problems, what) => assert.equal(problems.length, 0, `${what}: ${problems.length} problems.\n  ${problems.slice(0, 8).join('\n  ')}`);
/**
 * How far a year's award figures run, worked out here from the award files themselves: nothing for a year
 * whose awards are settled, "so far" for a year in progress, and for both a year in progress and a year
 * that has ended but is not settled, the day each file was downloaded.
 */
const asOf = (...files) => {
  const days = [...new Set(files.map((f) => f.downloaded_at.slice(0, 10)))].sort().map((d) => day(d)).join(' and ');
  return !files[0].complete ? ` so far, as recorded by ${days}` : files.every((f) => f.awards_settled) ? '' : `, as recorded by ${days}`;
};
/** What a node of an awards diagram is, from its id. */
const kindOf = (node) => (node.id === 'state' ? 'state' : node.id === 'contracts' ? 'contracts' : node.id === 'other' ? 'group' : /^r\d+$/.test(node.id) ? 'contractor' : /^a/.test(node.id) ? 'program' : null);
/**
 * What a group on the awards diagram must be called, from the lines its pop-up lists. With what is left over in it:
 * "Smaller programs and other awards" (the Contracts line, if it is there too, is among the other awards), or the
 * remainder's own name when that is all it holds. Without: how many, and of what. Only programs are counted as
 * programs: with the Contracts line among them the lines are "items", as its pop-up calls them.
 */
function groupName(list) {
  const rest = list.some((x) => x.label === 'Other awards'), contracts = list.some((x) => x.label === 'Contracts');
  const programs = list.length - (rest ? 1 : 0) - (contracts ? 1 : 0);
  if (rest) return programs ? 'Smaller programs and other awards' : contracts ? 'Contracts and other awards' : 'Other awards';
  return contracts ? `${list.length} smaller items` : `${programs} smaller programs`;
}
/**
 * A number in a group's name is the number of the things the name counts, whatever the rule above says. The lines
 * are told apart by what they are (kindOf), not by their names: "N smaller programs" holds N programs and nothing
 * else, and "N smaller items" holds N lines. Returns what is wrong, or null. (A group of 30 programs and the
 * Contracts line was called "31 smaller programs and contracts".)
 */
function miscounted(node) {
  const m = /^([\d,]+) smaller (.+)$/.exec(node.label);
  if (!m) return /\d/.test(node.label) ? 'has a number in its name that is not a count of what it holds' : null;
  const n = Number(m[1].replace(/,/g, '')), programs = node.list.filter((x) => kindOf(x) === 'program').length;
  if (m[2] === 'programs') return n === programs && programs === node.list.length ? null : `says ${n} programs and holds ${programs} programs among its ${node.list.length} lines`;
  if (m[2] === 'items') return n === node.list.length ? null : `says ${n} items and holds ${node.list.length} lines`;
  return `counts “${m[2]}”, which is more than one kind of thing, with a single number`;
}

test('the walk covers every place in every year\'s file of state totals, and every state budget', () => {
  // Whichever places a year's file lists, each has its programs and contracts saved and is walked.
  for (const fy of index.state_detail_years) assert.deepEqual(stateYears.filter((x) => x.fy === fy).map((x) => x.st.code).sort(), read(`states/${fy}.json`).states.map((st) => st.code).sort(), `${fy}`);
  for (const kind of ['state', 'contracts', 'group', 'contractor', 'program']) assert.ok(awards.some((x) => kindOf(x.node) === kind), `no ${kind} node was reached`);
  assert.ok(awards.every((x) => kindOf(x.node)), 'a node of an unknown kind');
  for (const y of index.state_budget_years) for (const name of Object.keys(read(`state-budgets/${y}.json`).states)) assert.ok(budgets.some((x) => x.where.startsWith(`${y} ${name} / top / `)), `${y} ${name}: no budget node was reached`);
});

test('every pop-up on a state page gives its amount exactly and names the source, the measure and the period', () => {
  const problems = [];
  for (const { view, node, fy, detail, states, where } of awards) {
    const src = textOf(node.src), p = printed(view, node);
    const say = (why) => problems.push(`${where}: ${why}: “${src.slice(0, 200)}”`);
    if (!src.startsWith(`Exactly ${exact(p.sheet)} · `)) { say(`the pop-up shows ${exact(p.sheet)}, the source line does not`); continue; }
    if (!src.includes('USAspending.gov, ')) say('does not name USAspending.gov');
    if (!/awards/.test(src)) say('does not name the measure (awards)');
    // The period comes from the file the number is in: the state's total from the file of state totals, a program or
    // contractor from the file of programs and contracts, and what is left over from both.
    const files = node.id === 'state' ? [states] : node.id === 'other' && node.list.some((x) => x.label === 'Other awards') ? [detail, states] : [detail];
    if (!src.includes(`fiscal year ${fy}${asOf(...files)} · `)) say(`does not give the period as “fiscal year ${fy}${asOf(...files)}”`);
    if (!hrefs(node.src).some((h) => h?.startsWith('data/raw/'))) say('no link to the saved data');
  }
  for (const { view, node, b, where } of budgets) {
    const src = textOf(node.src), p = printed(view, node);
    const say = (why) => problems.push(`${where}: ${why}: “${src.slice(0, 200)}”`);
    if (!src.startsWith(`Exactly ${exact(p.sheet)} `)) { say(`the pop-up shows ${exact(p.sheet)}, the source line does not`); continue; }
    if (!src.includes(`U.S. Census Bureau, State Government Finances by State: ${b.year}`)) say('does not name the Census Bureau table and its year');
    if (!hrefs(node.src).includes(b.url) || !hrefs(node.src).includes(b.raw_path)) say('no link to the published workbook and the saved data');
  }
  none(problems, 'a pop-up does not say where its number comes from');
});

test('the row number on a state budget card is a line of the saved file the card links to, and that line holds the name and the amount on the card', () => {
  // The card says "row N" beside two links: the Bureau's workbook and the saved copy of its table. Whoever opens the
  // saved copy must find the figure on line N. (A file saved before December 2026 numbered its lines one lower.)
  const problems = [], saved = new Map();
  let cards = 0;
  for (const { view, node, b, name, where } of budgets) {
    const src = textOf(node.src), row = /, row (\d+) · /.exec(src)?.[1];
    if (!row) continue; // a number OpenGov worked out has no row of its own, and says so
    cards++;
    if (!saved.has(b.raw_path)) saved.set(b.raw_path, JSON.parse(readFileSync(new URL(b.raw_path, root), 'utf8')));
    const line = saved.get(b.raw_path).rows.find((r) => r.line === Number(row)), published = /Published as “(.+)”\.$/.exec(node.desc)?.[1];
    if (!line) problems.push(`${where}: the card says row ${row}, and ${b.raw_path} has no line ${row}`);
    else if (line.name.trim() !== published) problems.push(`${where}: the card says row ${row}, published as “${published}”; line ${row} of ${b.raw_path} is “${line.name.trim()}”`);
    else if (cents(Number(line.values[name]) * 1000) !== cents(printed(view, node).sheet)) problems.push(`${where}: the card gives ${exact(printed(view, node).sheet)} from row ${row}; line ${row} of ${b.raw_path} holds ${line.values[name]} thousand for ${name}`);
  }
  assert.ok(cards > 0, 'no budget card with a row number was checked');
  none(problems, 'a budget card does not give the line of the saved file it links to');
});

test('the state total links to the saved file that holds it, and its request returns that state\'s row', () => {
  const problems = [];
  const saved = new Map(); // the saved file of state totals for each year, as downloaded
  for (const { fy, st, d, detail, states } of stateYears) {
    if (!saved.has(fy)) saved.set(fy, JSON.parse(readFileSync(new URL(states.raw_path, root), 'utf8')));
    const node = awardsView(st, d, detail, fy, states).L[0];
    const sheet = stateSheet(st, fy, states, 1, 50); // the headline number opens the same source
    for (const [what, x] of [['diagram', node], ['headline', sheet]]) {
      const say = (why) => problems.push(`${fy} ${st.code} ${what}: ${why}`);
      const links = hrefs(x.src);
      if (links.length !== 1 || links[0] !== states.raw_path) say(`links to ${links}`);
      if (!saved.get(fy).rows.some((r) => r.shape_code === st.code && cents(r.aggregated_amount) === cents(st.amount))) say(`${states.raw_path} does not hold ${st.amount}`);
      if (textOf(x.src) !== `Exactly ${exact(st.amount)} · USAspending.gov, awards by place of performance, fiscal year ${fy}${asOf(states)} · see the saved data ↗`) say(textOf(x.src));
      // The request is the one the file was downloaded with, narrowed to this state.
      const { url, body } = parse(x.req);
      if (url !== states.url || url !== saved.get(fy).url) say(`request goes to ${url}`);
      try { assert.deepEqual(body, { ...saved.get(fy).request, geo_layer_filters: [st.code] }); } catch { say(`request body ${JSON.stringify(body)}`); }
      if (!/keeps updating its records/.test(requestLine(x).after ?? '')) say('does not say that the live answer can differ');
    }
  }
  none(problems, 'the state total is not traced to its source');
});

test('the requests on state cards are the ones the data was downloaded with, scope and limits included, so they return the number shown', () => {
  const problems = [];
  const counts = { program: 0, contracts: 0, contractor: 0 };
  const savedDetail = new Map(); // the saved file of programs and contracts for each year, as downloaded
  for (const { node, fy, st, d, detail, where } of awards) {
    const kind = kindOf(node);
    if (!(kind in counts)) continue;
    counts[kind]++;
    if (!savedDetail.has(fy)) savedDetail.set(fy, JSON.parse(readFileSync(new URL(detail.raw_path, root), 'utf8')).request);
    const downloaded = savedDetail.get(fy), kept = downloaded.kept;
    const r = requestLine(node);
    const say = (why) => problems.push(`${where}: ${why}: ${node.req}`);
    if (r?.label !== 'The request that returns it') { say('no request, or one that does not claim to return the number'); continue; }
    if (!/keeps updating its records/.test(r.after ?? '')) say('does not say that the live answer can differ');
    const { url, body } = parse(r.text);
    const here = { time_period: downloaded.time_period, place_of_performance_locations: [{ country: 'USA', state: st.code }] };
    const contractTypes = { award_type_codes: downloaded.contract_award_types };
    // What src/state-detail.mjs sends for each list. Without `limit` the API returns ten rows; without `scope` and `geo_layer` it refuses.
    const want = {
      program: [`${downloaded.url}spending_by_category/cfda/`, { filters: here, limit: kept.programs, page: 1 }],
      contracts: [`${downloaded.url}spending_by_geography/`, { scope: downloaded.scope, geo_layer: 'state', geo_layer_filters: [st.code], filters: { time_period: downloaded.time_period, ...contractTypes } }],
      contractor: [`${downloaded.url}spending_by_category/recipient/`, { filters: { ...here, ...contractTypes }, limit: kept.recipients, page: 1 }],
    }[kind];
    if (url !== want[0]) say(`goes to ${url}, not ${want[0]}`);
    try { assert.deepEqual(body, want[1]); } catch { say(`the downloader sent ${JSON.stringify(want[1])}`); }
    // The limit covers every row the page can show, so no card is beyond the reach of its request.
    if (kind === 'program' && !(d.programs.length <= body.limit)) say(`${d.programs.length} programs are shown, the request returns ${body.limit}`);
    if (kind === 'contractor' && !(d.contract_recipients.length <= body.limit)) say(`${d.contract_recipients.length} contractors are shown, the request returns ${body.limit}`);
    if (kind === 'contracts' && !(body.scope && body.geo_layer)) say('the API refuses a request without scope and geo_layer');
  }
  for (const [kind, n] of Object.entries(counts)) assert.ok(n > 0, `no ${kind} card was checked`);
  none(problems, 'a request on a state card does not return the number shown');
});

test('what is left over on a state page is labelled as calculated by OpenGov, with what it is made of, and claims no request', () => {
  const problems = [];
  let remainders = 0;
  for (const { node, view, d, detail, states, where } of awards) {
    const src = textOf(node.src);
    if (kindOf(node) !== 'group') { if (src.includes('calculated')) problems.push(`${where}: a published figure is labelled as calculated`); continue; }
    const say = (why) => problems.push(`${where}: ${why}: “${src.slice(0, 260)}”`);
    const made = /calculated by OpenGov: (.+?) · USAspending\.gov, /.exec(src)?.[1];
    if (!made) { say('not labelled as calculated'); continue; }
    if (requestLine(node)) say('a request is printed for a number no request returns');
    if (sum(node.list.map((x) => x.value)) !== cents(node.value)) say('the pieces listed do not add up to the group');
    const contractors = view.headR === 'Who received it';
    const rest = contractors ? `every other contractor (the state’s contracts total, minus the ${d.contract_recipients.length} contractors listed)` : `every other award (the state’s total, minus the ${d.programs.length} programs listed${d.contracts > 0 ? ' and its contracts' : ''})`;
    const hasRest = node.list.some((x) => x.label === (contractors ? 'Other contractors' : 'Other awards'));
    if (hasRest) remainders++;
    const inside = node.kids ? /^the sum of the (one|\d+) (items?|contractors?) inside it/.exec(made)?.[0] : null;
    if (made !== [inside, hasRest ? rest : null].filter(Boolean).join(', plus ')) say(`should be made of: ${[node.kids ? 'the items inside it' : null, hasRest ? rest : null].filter(Boolean).join(', plus ')}`);
    if (contractors) continue;
    // A group that holds what is left over is the state's total minus what is listed, so it cites both saved files.
    // A group of listed items alone cites the one file they are in, and not the file of state totals, which it does not use.
    const cited = hasRest ? [states.raw_path, detail.raw_path] : [detail.raw_path];
    try { assert.deepEqual(hrefs(node.src), cited); } catch { say(`cites ${hrefs(node.src)}, uses ${cited}`); }
    // And it is named for what is in it.
    try { assert.equal(node.label, groupName(node.list)); } catch { say(`is called “${node.label}” and holds ${node.list.map((x) => x.label).slice(-3)}: should be “${groupName(node.list)}”`); }
    if (miscounted(node)) say(`is called “${node.label}”: it ${miscounted(node)}`);
    // Where the note says other awards are not drawn, no group claims to hold them.
    if (/Other awards are not drawn/.test(view.note ?? '') && /other awards/i.test(node.label)) say('named for other awards under a note that says they are not drawn');
  }
  assert.ok(remainders > 0, 'no group holding a remainder was checked');
  for (const { node, where } of budgets) {
    const src = textOf(node.src), calculated = ['other', 'unspent', 'drawn'].includes(node.id);
    if (calculated !== /calculated by OpenGov: \S/.test(src)) problems.push(`${where}: ${calculated ? 'not labelled as calculated' : 'a published row is labelled as calculated'}: “${src.slice(0, 200)}”`);
  }
  none(problems, 'a calculated number on a state page is not labelled');
});

test('shares on a state page are never rounded up to 100% beside other items, or down to 0%', () => {
  const problems = [];
  let n = 0;
  for (const { view, node, where } of awards) {
    const p = printed(view, node);
    if (p.shareText === null) continue;
    n++;
    const m = /^(under 0\.1%|over 99\.9%|(\d+)(?:\.\d)?%) of /.exec(p.shareText);
    if (!m) { problems.push(`${where}: “${p.shareText}” is not a share this test can read`); continue; }
    if (m[2] !== undefined && Number(m[2]) >= 100 && p.share < 1) problems.push(`${where}: “${p.shareText}” for ${(p.share * 100).toFixed(3)}%`);
    if (m[2] !== undefined && Number(m[1].slice(0, -1)) === 0) problems.push(`${where}: “${p.shareText}” for a share that is not zero`);
  }
  assert.ok(n > 0, 'no share was checked');
  none(problems, 'a share is rounded to all or nothing');
});

// ---- Small made-up cases ----

const madeUp = () => {
  const st = { code: 'ZZ', name: 'Zed', amount: 1000, per_person: -12.4 };
  const states = { complete: false, url: 'https://api.usaspending.gov/api/v2/search/spending_by_geography/', raw_path: 'data/raw/usaspending_states/2030.json', request: { scope: 'place_of_performance', geo_layer: 'state', filters: { time_period: [{ start_date: '2029-10-01', end_date: '2030-09-30' }] } } };
  const detail = { complete: false, url: 'https://api.usaspending.gov/api/v2/search/', raw_path: 'data/raw/usaspending_state_detail/2030.json', request: { time_period: states.request.filters.time_period, scope: 'place_of_performance', contract_award_types: ['A', 'B', 'C', 'D'], kept: { programs: 40, agencies: 12, recipients: 15 } } };
  const d = { contracts: 300, programs: [{ code: '10.001', name: 'Program One', amount: 500 }, { code: '10.002', name: 'Program Two', amount: 100 }], contract_agencies: [{ name: 'Agency A', amount: 300 }], contract_recipients: [{ name: 'MAKER INC', amount: 200 }, { name: 'BUILDER LLC', amount: 60 }] };
  return { st, states, detail, d };
};

test('made-up state: the cards print the downloader\'s requests, and the state total links to the file of state totals', () => {
  const { st, states, detail, d } = madeUp();
  const view = awardsView(st, d, detail, 2030, states);
  const TP = '"time_period":[{"start_date":"2029-10-01","end_date":"2030-09-30"}]', HERE = `${TP},"place_of_performance_locations":[{"country":"USA","state":"ZZ"}]`;
  const state = view.L[0];
  assert.equal(textOf(state.src), 'Exactly $1,000.00 · USAspending.gov, awards by place of performance, fiscal year 2030 so far · see the saved data ↗');
  assert.deepEqual(hrefs(state.src), ['data/raw/usaspending_states/2030.json']);
  assert.equal(state.req, `POST https://api.usaspending.gov/api/v2/search/spending_by_geography/ {"scope":"place_of_performance","geo_layer":"state","filters":{${TP}},"geo_layer_filters":["ZZ"]}`);
  const byId = Object.fromEntries(view.R.map((n) => [n.id, n]));
  assert.equal(byId['a10.001'].req, `POST https://api.usaspending.gov/api/v2/search/spending_by_category/cfda/ {"filters":{${HERE}},"limit":40,"page":1}`);
  assert.equal(byId.contracts.req, `POST https://api.usaspending.gov/api/v2/search/spending_by_geography/ {"scope":"place_of_performance","geo_layer":"state","geo_layer_filters":["ZZ"],"filters":{${TP},"award_type_codes":["A","B","C","D"]}}`);
  // One agency bought everything, so the list is that agency and nothing is left over.
  assert.match(byId.contracts.desc, /The list shows the agency that bought the most\.$/);
  assert.deepEqual(byId.contracts.list, [{ label: 'Agency A', value: 300 }]);
  // What is left over: 1,000 − 500 − 100 − 300 of contracts. Nothing else is in the group, so it is called what it is.
  assert.deepEqual([byId.other.label, byId.other.value, requestLine(byId.other)], ['Other awards', 100, null]);
  assert.equal(textOf(byId.other.src), 'Exactly $100.00 · calculated by OpenGov: every other award (the state’s total, minus the 2 programs listed and its contracts) · USAspending.gov, awards, fiscal year 2030 so far · the saved state totals ↗ · the saved programs and contracts ↗');
  assert.deepEqual(hrefs(byId.other.src), ['data/raw/usaspending_states/2030.json', 'data/raw/usaspending_state_detail/2030.json']);
  // Inside Contracts: 300 − 200 − 60.
  const inside = resolve({ top: () => awardsView(st, d, detail, 2030, states), path: ['contracts'] });
  assert.equal(inside.R[0].req, `POST https://api.usaspending.gov/api/v2/search/spending_by_category/recipient/ {"filters":{${HERE},"award_type_codes":["A","B","C","D"]},"limit":15,"page":1}`);
  const rest = inside.R.at(-1);
  assert.equal(textOf(rest.src), 'Exactly $40.00 · calculated by OpenGov: every other contractor (the state’s contracts total, minus the 2 contractors listed) · USAspending.gov, contract awards, fiscal year 2030 so far · see the saved data ↗');
  assert.equal(requestLine(rest), null);
  assert.equal(printed(inside, inside.R[0]).shareText, '67% of Contracts');
});

test('made-up state: a share close to all of it is not printed as 100%, and amounts below zero keep their sign', () => {
  const { st, states, detail, d } = madeUp();
  Object.assign(d, { contracts: 0, programs: [{ code: '10.001', name: 'Program One', amount: 997 }, { code: '10.002', name: 'Program Two', amount: 0.5 }] });
  const view = awardsView(st, d, detail, 2030, states);
  // Two programs, then what is left over (1,000 − 997 − 0.50). The first was printed as "100% of the total".
  assert.deepEqual(view.R.map((n) => printed(view, n).shareText), ['99.7% of the total', 'under 0.1% of the total', '0.3% of the total']);
  // A county where more was cancelled than awarded.
  const county = countySheet({ key: '99001', name: 'Low County', amount: -9297357.64, per_person: -10138.89, rank: 3, of: 3 }, st, 2030, { complete: false, raw_path: 'data/raw/usaspending_state_detail/2030.json' }, 'total');
  assert.equal(county.value, -9297357.64);
  assert.deepEqual(county.chips, ['−$10,139 per person', '#3 of 3 counties by total']);
  assert.equal(textOf(county.src), 'Exactly −$9,297,357.64 · USAspending.gov, awards by county (FIPS 99001), fiscal year 2030 so far · see the saved data ↗');
  assert.deepEqual(stateSheet(st, 2030, states, 4, 50).chips, ['−$12 per person', '#4 of 50 by total']);
});

test('made-up state: what is left over below zero is not dropped: the note gives it, and shares are of what is shown', () => {
  const { st, states, detail, d } = madeUp();
  // 1,000 in the state. Programs of 900 and −50 and contracts of 300 leave −150 for every other award.
  Object.assign(d, { programs: [{ code: '10.001', name: 'Program One', amount: 900 }, { code: '10.002', name: 'Program Two', amount: -50 }] });
  const view = awardsView(st, d, detail, 2030, states);
  assert.equal(view.centerValue, 1000);
  assert.deepEqual([printed(view, view.L[0]).text, printed(view, view.L[0]).sheet], ['$1,000', 1000]);
  assert.deepEqual(view.R.map((n) => [n.label, n.value, printed(view, n).shareText]), [['Program One', 900, '75% of the $1,200 shown'], ['Contracts', 300, '25% of the $1,200 shown']]);
  assert.deepEqual(view.gaps.map((g) => g.value), [-50, -150]);
  assert.equal(view.note, 'One item with an amount below zero (−$50) is not drawn. Other awards are not drawn: together they come to −$150, because more was cancelled than newly awarded. The parts shown add up to $1,200.');
  // On the page that note is behind one tag over the diagram, whose words give both amounts not drawn; there is no background.
  assert.deepEqual([view.tags.map((t) => [t.rule, t.words, bodyText(t.body)]), view.background], [[['gap', '−$50 and −$150 not drawn', view.note]], null]);
  // Inside Contracts: contractors of 200, 160 and −20 against a total of 300 leave −40 for every other contractor.
  d.contract_recipients = [{ name: 'MAKER INC', amount: 200 }, { name: 'BUILDER LLC', amount: 160 }, { name: 'RETURNS CO', amount: -20 }];
  const inside = resolve({ top: () => awardsView(st, d, detail, 2030, states), path: ['contracts'] });
  assert.equal(inside.centerValue, 300);
  assert.equal(printed(inside, inside.L[0]).text, '$300');
  assert.deepEqual(inside.gaps.map((g) => g.value), [-20, -40]);
  assert.equal(inside.note, 'Who the $300 of contracts in Zed went to, as reported to USAspending.gov. One contractor with an amount below zero (−$20) is not drawn. Other contractors are not drawn: together they come to −$40, because more was cancelled than newly awarded. The parts shown add up to $360.');
  assert.deepEqual(inside.R.map((n) => printed(inside, n).shareText), ['56% of the $360 shown', '44% of the $360 shown']);
});

test('the Contracts card: the agencies listed and the line for every other agency add up to the contracts total, in every state and year', () => {
  const problems = [];
  let lines = 0, others = 0, below = 0;
  // The Contracts line is at the top of a state's diagram, or inside the group of smaller items when contracts are a small part.
  const cards = awards.filter((x) => x.node.id === 'contracts' && !x.node.isParent);
  assert.equal(cards.length, stateYears.filter((x) => x.d.contracts > 0).length, 'one Contracts line for every state and year with contracts');
  for (const { node, fy, st, d } of cards) {
    const say = (why) => problems.push(`${fy} ${st.code}: ${why}`);
    // A few territories have a contracts total and no agencies saved in early years: no list, and no sentence about one.
    if (!d.contract_agencies.length) { if (node.list.length || /The list shows/.test(node.desc)) say('a list is shown although no agencies are saved'); continue; }
    if (sum(node.list.map((x) => x.value)) !== cents(d.contracts)) say(`the list adds up to ${sum(node.list.map((x) => x.value)) / 100}, the amount above it is ${d.contracts}`);
    if (node.list.length > 8) say(`${node.list.length} lines: the pop-up would fold some into “and N more”`);
    const last = node.list.at(-1), agencies = node.list.filter((x) => x.label !== 'All other agencies');
    lines += agencies.length;
    // The agencies are the largest saved, in the order saved, each with its saved amount.
    if (agencies.some((x, i) => x.label !== d.contract_agencies[i].name || x.value !== d.contract_agencies[i].amount)) say('the agencies listed are not the largest saved');
    if (agencies.length && !node.desc.includes(agencies.length === 1 ? 'The list shows the agency that bought the most.' : `The list shows the ${agencies.length} agencies that bought the most.`)) say(`the card does not say how many agencies are listed: ${node.desc}`);
    if (last?.label === 'All other agencies') { others++; if (last.value < 0) below++; if (!node.desc.includes('Its last line is every other agency: the contracts total, minus the')) say('the card does not say what the last line is'); }
  }
  // How many of each the saved data holds changes with every download. The made-up case below covers a last line below zero.
  assert.ok(lines > 0 && others > 0, `${lines} agency lines, ${others} lines for every other agency, ${below} of them below zero`);
  none(problems, 'the list on a Contracts card does not add up to the amount above it');
});

test('made-up state: the last line of the Contracts card can be below zero, and the list still adds up to the amount above it', () => {
  const { st, states, detail, d } = madeUp();
  // Contracts of 300. The two agencies saved bought 250 and 90: more than the total, so every other agency comes to −40.
  d.contract_agencies = [{ name: 'Agency A', amount: 250 }, { name: 'Agency B', amount: 90 }];
  const card = awardsView(st, d, detail, 2030, states).R.find((n) => n.id === 'contracts');
  assert.deepEqual(card.list, [{ label: 'Agency A', value: 250 }, { label: 'Agency B', value: 90 }, { label: 'All other agencies', value: -40 }]);
  assert.equal(sum(card.list.map((x) => x.value)), cents(d.contracts));
  assert.match(card.desc, /The list shows the 2 agencies that bought the most\. Its last line is every other agency: the contracts total, minus the 2 listed\.$/);
});

test('made-up state: a group of smaller items is named for what is in it, and cites only the files it uses', () => {
  const { st, states, detail, d } = madeUp();
  const programs = (...amounts) => amounts.map((amount, i) => ({ code: `10.0${10 + i}`, name: `Program ${i}`, amount }));
  const group = () => awardsView(st, d, detail, 2030, states).R.find((n) => n.id === 'other');
  const both = ['data/raw/usaspending_states/2030.json', 'data/raw/usaspending_state_detail/2030.json'], one = ['data/raw/usaspending_state_detail/2030.json'];
  // 1,000 in the state. Fourteen programs add up to 1,060 and there are no contracts: −60 is left for every other award.
  Object.assign(d, { contracts: 0, programs: programs(400, 300, 100, 60, 50, 40, 30, 25, 20, 15, 10, 5, 3, 2) });
  const view = awardsView(st, d, detail, 2030, states);
  assert.equal(view.note, 'Other awards are not drawn: together they come to −$60, because more was cancelled than newly awarded. The parts shown add up to $1,060.');
  // The four smallest programs are grouped. The group holds no other awards and does not say it does: it was called "4 smaller programs and other awards".
  assert.deepEqual([group().label, group().value, group().list.map((x) => x.label)], ['4 smaller programs', 20, ['Program 10', 'Program 11', 'Program 12', 'Program 13']]);
  assert.ok(!view.R.some((n) => /other awards/i.test(n.label)), 'a branch is named for other awards under a note that says they are not drawn');
  // Its number is the sum of four programs, so its pop-up cites the file of programs and not the file of state totals.
  assert.equal(textOf(group().src), 'Exactly $20.00 · calculated by OpenGov: the sum of the 4 items inside it · USAspending.gov, awards, fiscal year 2030 so far · the saved programs and contracts ↗');
  assert.deepEqual(hrefs(group().src), one);
  // Inside the group both columns still have their headings.
  const inside = resolve({ top: () => awardsView(st, d, detail, 2030, states), path: ['other'] });
  assert.deepEqual([inside.headL, inside.headR, inside.R.length], ['USAspending.gov · awards', 'What it was for', 4]);
  // With a small Contracts line among them the group holds four programs and that line: five items, not five programs.
  // (It was called "5 smaller programs and contracts".)
  d.contracts = 4;
  assert.deepEqual([group().label, group().value, hrefs(group().src)], ['5 smaller items', 24, one]);
  assert.deepEqual(group().list.map((x) => x.label).sort(), ['Contracts', 'Program 10', 'Program 11', 'Program 12', 'Program 13']);
  assert.equal(miscounted(group()), null);
  assert.match(textOf(group().src), /the sum of the 5 items inside it/);
  // The check itself tells a true count from a false one.
  assert.equal(miscounted({ ...group(), label: '4 smaller programs' }), 'says 4 programs and holds 4 programs among its 5 lines');
  assert.equal(miscounted({ ...group(), label: '5 smaller programs and contracts' }), 'counts “programs and contracts”, which is more than one kind of thing, with a single number');
  // With something left over above zero (1,100 in the state: 36 for every other award) the group holds it, says so, and cites both files.
  st.amount = 1100;
  assert.deepEqual([group().label, group().value, hrefs(group().src)], ['Smaller programs and other awards', 60, both]);
  assert.equal(group().list.find((x) => x.label === 'Other awards').value, 36);
  // Contracts and what is left over, with no program small enough to join them.
  Object.assign(d, { contracts: 1, programs: programs(600, 400, 90) });
  assert.deepEqual([group().label, group().list.map((x) => x.label), hrefs(group().src)], ['Contracts and other awards', ['Other awards', 'Contracts'], both]);
});

const row = (line, label, value, children = []) => ({ line, label, value, children });
/** A made-up state budget in the shape of the Census Bureau's table: 1,000 taken in, and `spent` spent. */
const madeUpBudget = (spent) => ({
  b: { year: 2030, title: 'Table 1. State Government Finances by State: 2030', url: 'https://example.test/finances.xlsx', raw_path: 'data/raw/census_state_finances/2030.json' },
  tree: {
    revenue: row(6, 'Total revenue', 1000, [row(7, 'General revenue', 1000, [row(8, 'Intergovernmental revenue', 400), row(9, 'Total Taxes', 500, [row(10, 'Income Taxes', 480), row(11, 'License Taxes', 12), row(12, 'Other Taxes', 8)]), row(13, 'Current charge', 100)])]),
    spending: row(60, 'Total expenditure', spent, [row(61, 'Education', spent - 30), row(62, 'Highways', 18), row(63, 'Hospitals', 12)]),
  },
});

test('made-up budget: money not spent, or spending above revenue, is its own line, calculated by OpenGov, and the note gives the amounts', () => {
  const CENSUS = 'U.S. Census Bureau, State Government Finances by State: 2030';
  // Took in 1,000 and spent 900: both sides are drawn to 1,000, the centre is the 900 spent, and the note says where the other 100 is.
  const { tree, b } = madeUpBudget(900);
  const view = budgetView(tree, b);
  assert.deepEqual([view.centerValue, view.total, view.gaps.map((g) => g.value)], [900, 1000, [-100]]);
  assert.equal(view.note, 'The state took in $1,000 and spent $900, the amount in the centre. Each side is drawn to the $1,000: the other $100 is the line “Not spent this year”.');
  // On the page that sentence is behind a tag over the diagram, whose words keep the amount the sides are drawn to.
  assert.deepEqual(view.tags.map((t) => [t.rule, t.words, bodyText(t.body), checkTag(t)]), [['gap', 'Sides drawn to $1,000', view.note, '']]);
  assert.equal(view.background, null);
  const unspent = view.R.at(-1);
  assert.deepEqual([unspent.id, unspent.value, printed(view, unspent).shareText], ['unspent', 100, '$10 of every $100 taken in']);
  assert.equal(textOf(unspent.src), `Exactly $100.00 · calculated by OpenGov: the revenue drawn on the left, minus the spending drawn on the right · ${CENSUS} · the published workbook ↗ · see the saved data ↗`);
  // Small rows are one group, labelled as OpenGov's own sum. A published row is not labelled as calculated, and gives its row in the workbook.
  const other = view.L.find((n) => n.id === 'other');
  assert.deepEqual([other.label, other.value, other.list.map((x) => x.label)], ['Other revenue', 20, ['License taxes', 'Other taxes']]);
  assert.equal(textOf(other.src), `Exactly $20.00 · calculated by OpenGov: the sum of the 2 items inside it · ${CENSUS} · the published workbook ↗ · see the saved data ↗`);
  assert.equal(textOf(view.R[0].src), `Exactly $870.00 (published in thousands) · ${CENSUS}, row 61 · the published workbook ↗ · see the saved data ↗`);
  assert.deepEqual(hrefs(view.R[0].src), [b.url, b.raw_path]);
  // Took in 1,000 and spent 1,150: the difference is drawn on the left, as a share of what was spent, and there is nothing to explain.
  const over = madeUpBudget(1150), deficit = budgetView(over.tree, over.b);
  assert.deepEqual([deficit.centerValue, deficit.total, deficit.gaps, deficit.note, deficit.tags], [1150, 1150, [], null, []]);
  const drawnDown = deficit.L.at(-1);
  assert.deepEqual([drawnDown.id, drawnDown.value, printed(deficit, drawnDown).shareText], ['drawn', 150, '$13 of every $100 spent']);
  assert.match(textOf(drawnDown.src), /^Exactly \$150\.00 · calculated by OpenGov: the spending drawn on the right, minus the revenue drawn on the left · /);
  assert.ok(!deficit.R.some((n) => n.id === 'unspent'));
  // A line of spending and one of revenue below zero: neither is drawn, and each is a tag whose words give its amount.
  const odd = madeUpBudget(900);
  odd.tree.spending.children.push(row(64, 'Hospitals', -5));
  odd.tree.revenue.children[0].children.push(row(14, 'Miscellaneous general revenue', -7));
  const v = budgetView(odd.tree, odd.b);
  assert.deepEqual(v.tags.map((t) => [t.words, bodyText(t.body)]), [['Sides drawn to $1,000', v.gaps[0].text], ['−$5 below zero, not drawn', 'Hospitals was below zero (−$5) this year and is not drawn on the right.'], ['−$7 below zero, not drawn', 'Other income was below zero (−$7) this year and is not drawn.']]);
  assert.equal(v.note, v.tags.map((t) => bodyText(t.body)).join(' '));
  for (const t of v.tags) assert.equal(checkTag(t), '', t.words);
});

test('the tag beside a state budget: what the Census Bureau\'s table covers, in view; the year, and what the pension and insurance funds took in and paid out, behind it', () => {
  for (const { b, name } of budgets.filter((x) => !x.view.crumbs.length && x.node === x.view.L[0])) {
    const tree = b.states[name], t = budgetTag(tree, b.year), funds = tree.insurance_trust ?? {};
    assert.deepEqual([t.rule, t.words, t.names, checkTag(t)], ['scope', 'State government only (not cities, counties, schools)', ['State government only'], ''], name);
    const body = bodyText(t.body);
    assert.ok(body.includes('It covers the state government only, not cities, counties, or school districts.'), name);
    if (funds.revenue) assert.ok(body.endsWith(`they took in ${money(funds.revenue.value)} and paid out ${money(funds.benefits?.value ?? 0)}.`), `${name}: ${body}`);
  }
  const { tree } = madeUpBudget(900);
  assert.equal(bodyText(budgetTag(tree, 2030).body), 'What the state government itself took in and spent in its 2030 fiscal year, the latest the Census Bureau has published. It covers the state government only, not cities, counties, or school districts.');
  assert.match(bodyText(budgetTag({ ...tree, insurance_trust: { revenue: { value: 40 }, benefits: { value: 25 } } }, 2030).body), / Pension and insurance funds are kept apart, as in the Bureau's table: they took in \$40 and paid out \$25\.$/);
});

test('"From the federal government" is gone: the Census row for money from other governments is named for what it holds', () => {
  const labels = new Set(budgets.map((x) => x.node.label));
  assert.ok(!labels.has('From the federal government'));
  const node = budgets.find((x) => x.node.label === 'From other governments (mostly federal)').node;
  assert.match(node.desc, /^Money from other governments\. Most of it is federal grants .* a smaller part comes from local governments\. .* Published as “Intergovernmental revenue”\.$/);
});

// ---- The maps -----------------------------------------------------------------------------------

// The outline file of the national map (us-atlas@3) has an outline for each of the 50 states and for the
// District of Columbia, under these ids and names (read from the file on 2 December 2026). County codes
// start with the state's id. The tests cannot download the file, so each outline is a made-up rectangle
// here. The map is the site's own (web/map-draw.js): it is asked which rows it has an outline for, as the
// page asks it. (What the map draws for each row is checked in test/site-page.test.mjs.)
const OUTLINES = { AL: ['01', 'Alabama'], AK: ['02', 'Alaska'], AZ: ['04', 'Arizona'], AR: ['05', 'Arkansas'], CA: ['06', 'California'], CO: ['08', 'Colorado'], CT: ['09', 'Connecticut'], DE: ['10', 'Delaware'], DC: ['11', 'District of Columbia'], FL: ['12', 'Florida'], GA: ['13', 'Georgia'], HI: ['15', 'Hawaii'], ID: ['16', 'Idaho'], IL: ['17', 'Illinois'], IN: ['18', 'Indiana'], IA: ['19', 'Iowa'], KS: ['20', 'Kansas'], KY: ['21', 'Kentucky'], LA: ['22', 'Louisiana'], ME: ['23', 'Maine'], MD: ['24', 'Maryland'], MA: ['25', 'Massachusetts'], MI: ['26', 'Michigan'], MN: ['27', 'Minnesota'], MS: ['28', 'Mississippi'], MO: ['29', 'Missouri'], MT: ['30', 'Montana'], NE: ['31', 'Nebraska'], NV: ['32', 'Nevada'], NH: ['33', 'New Hampshire'], NJ: ['34', 'New Jersey'], NM: ['35', 'New Mexico'], NY: ['36', 'New York'], NC: ['37', 'North Carolina'], ND: ['38', 'North Dakota'], OH: ['39', 'Ohio'], OK: ['40', 'Oklahoma'], OR: ['41', 'Oregon'], PA: ['42', 'Pennsylvania'], RI: ['44', 'Rhode Island'], SC: ['45', 'South Carolina'], SD: ['46', 'South Dakota'], TN: ['47', 'Tennessee'], TX: ['48', 'Texas'], UT: ['49', 'Utah'], VT: ['50', 'Vermont'], VA: ['51', 'Virginia'], WA: ['53', 'Washington'], WV: ['54', 'West Virginia'], WI: ['55', 'Wisconsin'], WY: ['56', 'Wyoming'] };
const FIPS = Object.fromEntries(Object.entries(OUTLINES).map(([code, [id]]) => [code, id]));
const nationalMap = drawMap(new El('div'), { features: Object.values(OUTLINES).map(([id, name], i) => ({ id, properties: { name }, geometry: { type: 'Polygon', coordinates: [[[i * 15, 0], [i * 15 + 10, 0], [i * 15 + 10, 10], [i * 15, 10], [i * 15, 0]]] } })) }, { format: () => '' });
/** Is there an outline for this row? The page asks the map, and so do the tests. */
const onMap = (name) => nationalMap.has(name);
const added = JSON.parse(readFileSync(new URL('web/county-outlines-2023.json', root), 'utf8'));
// Every county row is drawn except a row under county code 000, which is the state itself with no county named.
// (The outline file has every other county code in the data, once the added outlines stand in for the ones they replace.)
const drawn = (key) => !key.endsWith('000');
const countyYears = index.state_detail_years.map((fy) => ({ fy, counties: read(`counties/${fy}.json`), states: read(`states/${fy}.json`) }));
const countyRows = (counties, code) => Object.entries(counties.counties).filter(([k]) => k.startsWith(FIPS[code])).map(([key, c]) => ({ key, ...c }));

test('every state\'s row is matched to its outline by name, whatever its capitals: the 50 states and the District of Columbia are on the map', () => {
  for (const { fy, states } of countyYears) {
    const on = states.states.filter((x) => onMap(x.name)), off = states.states.filter((x) => !onMap(x.name));
    // Every outline is taken by exactly one row: the row of the place it is the outline of.
    assert.deepEqual(on.map((x) => [x.code, nationalMap.idOf(x.name)]).sort(), Object.entries(FIPS).sort(), `${fy}`);
    // A row with no outline is a place the outline file does not have. No state, and not the District of Columbia, is among them.
    for (const x of off) assert.ok(!(x.code in OUTLINES), `${fy}: ${x.name} has no outline`);
  }
  // USAspending.gov writes "District Of Columbia" and the outline file "District of Columbia". Capitals do not matter.
  for (const name of ['District of Columbia', 'District Of Columbia', 'DISTRICT OF COLUMBIA']) assert.deepEqual([onMap(name), nationalMap.idOf(name), placeKey(name)], [true, '11', 'district of columbia']);
  assert.deepEqual([onMap('Puerto Rico'), onMap('Columbia')], [false, false]);
});

test('what the national map counts (the note behind "Awards, not total spending"): its total is the total of what is drawn, and the places not drawn, whether the figures are final and what per person divides by are said elsewhere, once', () => {
  const head = (drawn, n, dc) => `Counts ${money(drawn)} in federal awards (contracts, grants, benefits, and other assistance) in the ${n} states${dc ? ' and the District of Columbia' : ''}, by the place where the money was used.`;
  const measure = ' Award money is a different measure from total spending and leaves out items with no location, such as interest on the debt. A state can stand out because a nationwide program is paid through an organisation based there, so a high figure does not always mean the state’s own residents received the money.';
  for (const { fy, states } of countyYears) {
    const note = landNote(states, onMap);
    const on = states.states.filter((x) => onMap(x.name)), off = states.states.filter((x) => !onMap(x.name));
    assert.equal(cents(note.drawn) + cents(note.rest), sum(states.states.map((x) => x.amount)), `${fy}: drawn and not drawn add up to every row saved`);
    assert.equal(cents(note.drawn), sum(on.map((x) => x.amount)), `${fy}`);
    // How many states it counts, and whether the District of Columbia is among them, come from the rows.
    const dc = on.some((x) => x.code === 'DC');
    assert.equal(note.text, `${head(note.drawn, on.length - (dc ? 1 : 0), dc)}${measure}`, `${fy}`);
    assert.ok(dc, `${fy}: the District of Columbia is not among the places drawn`);
    assert.equal(note.off.length, off.length, `${fy}`);
    // The tag it is behind, with the same words every year.
    const T = landTags(states, onMap);
    assert.deepEqual([T.scope.rule, T.scope.words, T.scope.names, bodyText(T.scope.body)], ['scope', 'Awards, not total spending', ['Awards, not total spending'], note.text], `${fy}`);
  }
  // Made-up rows: two states, the District and one territory. The territory is not in what the map counts.
  const rows = [{ code: 'OH', name: 'Ohio', amount: 700 }, { code: 'TX', name: 'Texas', amount: 200 }, { code: 'DC', name: 'District Of Columbia', amount: 90 }, { code: 'GU', name: 'Guam', amount: 10 }];
  assert.equal(landNote({ states: rows }, onMap).text, `${head(990, 2, true)}${measure}`);
  assert.equal(landNote({ states: rows.slice(0, 2) }, onMap).text, `${head(900, 2, false)}${measure}`);
});

test('under the national map: the total of the places on it, the tag of the places it does not draw, and each of those places with its amount, which add up to the tag\'s', () => {
  for (const { fy, states } of countyYears) {
    const S = landStat(states, onMap, fy), on = states.states.filter((x) => onMap(x.name)), off = states.states.filter((x) => !onMap(x.name)).sort((a, b) => b.amount - a.amount);
    const dc = on.some((x) => x.code === 'DC'), n = on.length - (dc ? 1 : 0);
    // The total: worked out here from the rows on the map, said as calculated, from the file of state totals and its request.
    assert.deepEqual([cents(S.total.value), S.total.text, S.places, S.words], [sum(on.map((x) => x.amount)), money(sum(on.map((x) => x.amount)) / 100), `${n} states${dc ? ' + DC' : ''}`, 'in federal awards'], `${fy}`);
    assert.match(textOf(S.total.sheet.src), new RegExp(`^Exactly \\$[\\d,.]+ · calculated by OpenGov: the sum of the ${on.length} places on the map · USAspending\\.gov, awards by place of performance, fiscal year ${fy}`), `${fy}`);
    assert.deepEqual([hrefs(S.total.sheet.src), parse(S.total.sheet.req).url, parse(S.total.sheet.req).body], [[states.raw_path], states.url, states.request], `${fy}`);
    // The places not drawn, largest first, each with its own pop-up, ranked among them; their amounts add up to the tag's.
    assert.deepEqual(S.territories.map((t) => [t.code, t.text]), off.map((x) => [x.code, money(x.amount)]), `${fy}`);
    S.territories.forEach((t, i) => assert.deepEqual(t.sheet, stateSheet(off[i], fy, states, i + 1, off.length, off.length === 1 ? 'territory' : 'territories'), `${fy} ${t.code}`));
    if (!off.length) { assert.equal(S.tag, null, `${fy}`); continue; }
    const rest = sum(off.map((x) => x.amount)) / 100;
    assert.equal(S.tag.words, `${rest < 0 ? '' : '+'}${money(rest)} in ${off.length === 1 ? 'one territory' : `${off.length} territories`}, not drawn`, `${fy}`);
    assert.equal(checkTag(S.tag), '', `${fy}`);
    const body = bodyText(S.tag.body);
    for (const x of off) assert.ok(body.includes(x.name), `${fy}: the note does not name ${x.name}`);
    assert.ok(body.includes(`not in the ${S.total.text}`) && body.includes(`another ${money(rest)}.`), `${fy}: ${body}`);
  }
  // Made up: one territory, below zero; and none.
  const rows = [{ code: 'OH', name: 'Ohio', amount: 700, population_estimate: 7 }, { code: 'GU', name: 'Guam', amount: -10 }];
  const S = landStat({ states: rows, url: 'u', request: {}, raw_path: 'r' }, onMap, 2030);
  assert.deepEqual([S.places, S.tag.words, bodyText(S.tag.body), S.territories[0].sheet.chips], ['1 state', '−$10 in one territory, not drawn', 'Guam has no outline on this map, so it is not drawn and not in the $700. It adds another −$10.', ['#1 of 1 territory by total']]);
  assert.equal(landStat({ states: rows.slice(0, 1), url: 'u', request: {}, raw_path: 'r' }, onMap, 2030).tag, null);
});

test('the ranked view: the places on the map, largest first, in the map\'s measure, each with a bar on one scale from zero; a place with no figure last; the last line the map\'s total', () => {
  for (const { fy, states } of countyYears) for (const mode of ['total', 'per_person']) {
    const where = `${fy} ${mode}`, key = mode === 'total' ? 'amount' : 'per_person', format = mode === 'total' ? money : dollars;
    const R = rankedRows(states, onMap, mode, fy), shown = mapRows(states).filter((x) => onMap(x.name));
    // The 51 places on the map, each once, in the measure the map shows (per person, as mapRows gives it).
    assert.deepEqual(R.rows.map((r) => r.code).sort(), shown.map((x) => x.code).sort(), where);
    const values = R.rows.filter((r) => r.value !== null);
    values.forEach((r, i) => {
      const x = shown.find((s) => s.code === r.code);
      assert.deepEqual([r.value, r.text, r.rank, r.name], [x[key], format(x[key]), i + 1, x.name], `${where} ${r.code}`);
      if (i) assert.ok(values[i - 1].value >= r.value, `${where}: ${r.code} is out of order`);
      // One scale from zero: the largest is the whole bar, each other its share of it, nothing below zero drawn.
      assert.ok(Math.abs(r.width - (r.value > 0 ? r.value / values[0].value : 0)) < 1e-12, `${where} ${r.code}: width ${r.width}`);
    });
    assert.equal(values[0].width, 1, where);
    for (const r of R.rows.slice(values.length)) assert.deepEqual([r.value, r.text, r.rank, r.width], [null, '—', null, 0], `${where} ${r.code}`);
    // The last line is the map's total, the same as the line under the map, whatever the measure.
    assert.deepEqual(R.total, landStat(states, onMap, fy).total, where);
    assert.deepEqual(R.total, mapTotal(states, onMap, fy), where);
    assert.equal(R.label, `Total, ${R.total.places}${mode === 'total' ? '' : ' (not per person)'}`, where);
  }
  // Made up: a place below zero has no bar, and one with no per-person figure comes last.
  const rows = [{ code: 'OH', name: 'Ohio', amount: 700, population: 7, per_person: 100 }, { code: 'TX', name: 'Texas', amount: -20, population: 2, per_person: -10 }, { code: 'IA', name: 'Iowa', amount: 50, population: 5 }];
  const file = { states: rows, url: 'u', request: {}, raw_path: 'r' };
  assert.deepEqual(rankedRows(file, onMap, 'total', 2030).rows.map((r) => [r.code, r.rank, r.width]), [['OH', 1, 1], ['IA', 2, 50 / 700], ['TX', 3, 0]]);
  assert.deepEqual(rankedRows(file, onMap, 'per_person', 2030).rows.map((r) => [r.code, r.rank, r.text, r.width]), [['OH', 1, '$100', 1], ['TX', 2, '−$10', 0], ['IA', null, '—', 0]]);
  assert.equal(rankedRows(file, onMap, 'per_person', 2030).total.text, '$730');
});

test('over the national map: the day the figures are from, "Not final" exactly when the awards are not settled (and "so far" in a year in progress), and where the colours stop when they stop short', () => {
  for (const { fy, states } of countyYears) {
    const T = landTags(states, onMap);
    assert.equal(T.badge, `As recorded ${day(states.downloaded_at.slice(0, 10), true)}`, `${fy}`);
    assert.equal(T.badge, recordedBadge(states));
    if (states.awards_settled) { assert.equal(T.late, null, `${fy}`); continue; }
    assert.deepEqual([T.late.rule, T.late.words, checkTag(T.late)], ['late', states.complete ? 'Not final' : 'Not final · so far', ''], `${fy}`);
    assert.ok(bodyText(T.late.body).endsWith(lateAwards(states)), `${fy}`);
    assert.equal(T.cap, null, `${fy}: the colours stop short with nothing reported`);
  }
  const file = (more) => ({ fiscal_year: 2030, complete: true, downloaded_at: '2030-12-05T22:17:00.000Z', awards_settled: false, fiscal_year_end: '2030-09-30', states: [], ...more });
  assert.deepEqual([lateTag(file()).words, bodyText(lateTag(file()).body)], ['Not final', lateAwards(file())]);
  assert.deepEqual([lateTag(file({ complete: false })).words, bodyText(lateTag(file({ complete: false })).body)], ['Not final · so far', 'Fiscal year 2030 is not over: these are the awards recorded so far. Defense contract data is published late, so the most recent months are incomplete.']);
  assert.equal(lateTag(file({ awards_settled: true })), null);
  assert.equal(recordedBadge(file()), 'As recorded Dec 5, 2030');
  assert.equal(recordedBadge({}), null);
  // The colours stop short: a tag beside the scale, with the sentence that says where behind it.
  const cap = landTags(file(), onMap, { capped: { at: 44935.2, above: ['North Dakota'] }, format: dollars }).cap;
  assert.deepEqual([cap.rule, cap.words, cap.names, bodyText(cap.body), checkTag(cap)], ['scope', 'Top colour from $44,935', ['Top colour from'], 'The colours stop at $44,935: North Dakota is above that and has the top colour.', '']);
});

test('per-person figures: a state divides by the Census Bureau\'s estimate in the year\'s file, and says its day and vintage; a county by the 2020 count, which is the same in every year\'s file, and says so beside the state\'s', () => {
  const seen = new Map();
  for (const { fy, states, counties } of countyYears) {
    for (const [key, population] of [...states.states.map((x) => [x.code, x.population]), ...Object.entries(counties.counties).map(([k, c]) => [k, c.population])]) {
      if (seen.has(key)) assert.equal(population, seen.get(key), `${fy} ${key}: the population differs from another year's`);
      seen.set(key, population);
    }
  }
  // The one figure written into these tests on purpose. The page says "the 2020 Census population", and the saved data
  // cannot show which count it holds. The Census Bureau's April 2020 count for the District of Columbia is 689,545;
  // it is not a figure a download revises. If USAspending.gov ever reports another population, this fails, and it
  // should: the sentence on the page would then be untrue.
  assert.equal(seen.get('DC'), 689545);
  assert.match(POPULATION, /2020 Census population/);
  assert.match(COUNTY_POPULATION, /^Per-person figures for counties divide by the 2020 Census population/);
  let checked = 0;
  for (const { fy, states, counties } of countyYears) {
    const e = states.population_estimates, rows = mapRows(states);
    for (const st of states.states) {
      // Worked out here: the amount over the estimate, or no figure where the file gives none. A file without estimates keeps USAspending.gov's.
      const want = e ? (st.population_estimate > 0 ? st.amount / st.population_estimate : null) : st.per_person;
      const each = statePerPerson(st, states), row = rows.find((r) => r.code === st.code);
      assert.equal(row.per_person, want, `${fy} ${st.code}: the map's per-person figure`);
      assert.equal(each?.value ?? null, want, `${fy} ${st.code}`);
      const sheet = stateSheet(st, fy, states, 1, 51);
      if (want === null) { assert.ok(!sheet.chips.some((c) => /per person/.test(c)) && !/Per person/.test(sheet.desc), `${fy} ${st.code}: a per-person figure with no population`); continue; }
      assert.equal(sheet.chips[0], `${dollars(want)} per person`, `${fy} ${st.code}`);
      // The pop-up names what it divides by: the estimate, its day and its vintage (and that it is the newest when it stands in for the year's own).
      if (e) assert.ok(sheet.desc.endsWith(`Per person divides by the Census Bureau's estimate of ${st.name}'s population on ${day(e.date)} (${st.population_estimate.toLocaleString('en-US')}; Vintage ${e.vintage}${e.substitute ? ', the newest it had published when OpenGov last downloaded its estimates' : ''}).`), `${fy} ${st.code}: ${sheet.desc}`);
      else assert.match(sheet.desc, /2020 Census population/);
      checked++;
    }
    // A substitute is the year's own July 1 that is not published yet: the file's day is before the fiscal year's July.
    if (e) assert.equal(e.substitute, e.date < `${fy}-07-01`, `${fy}: the estimate for ${e.date} ${e.substitute ? 'is' : 'is not'} called the newest`);
    // A county: the 2020 count, and, where its state has an estimate, the state's own figure beside it.
    const st = states.states.find((x) => FIPS[x.code] && countyRows(counties, x.code).length && x.population_estimate > 0);
    const row = countyRows(counties, st.code)[0];
    const beside = e ? ` ${st.name}'s own per-person figure divides by the Census Bureau's estimate of its population on ${day(e.date)} (${st.population_estimate.toLocaleString('en-US')}).` : '';
    assert.ok(countySheet({ ...row, rank: 1, of: 2 }, st, fy, counties, 'total', states).desc.endsWith(`Per person divides by the 2020 Census population (${row.population.toLocaleString('en-US')}), which USAspending.gov uses for every year.${beside}`), `${fy} ${st.code}`);
    assert.ok(countyNote(st, fy, countyRows(counties, st.code), drawn, { mode: 'per_person', states }).text.endsWith(`${COUNTY_POPULATION}${beside}`), `${fy} ${st.code}`);
    assert.ok(!/population/.test(countyNote(st, fy, countyRows(counties, st.code), drawn, { mode: 'total', states }).text), `${fy} ${st.code}: the note in total names a population`);
    // The same under a state's list of counties (a state whose county data does not hold its areas).
    for (const x of states.states.filter((s) => FIPS[s.code] && countyPlan(s, fy, countyRows(counties, s.code)) === 'list')) {
      const besideX = e && x.population_estimate > 0 ? ` ${x.name}'s own per-person figure divides by the Census Bureau's estimate of its population on ${day(e.date)} (${x.population_estimate.toLocaleString('en-US')}).` : '';
      assert.ok(countyNote(x, fy, countyRows(counties, x.code), drawn, { plan: 'list', mode: 'per_person', states }).text.endsWith(`${COUNTY_POPULATION}${besideX}`), `${fy} ${x.code}: the note under the list`);
    }
  }
  assert.ok(checked > 0, 'no state was checked');
  // Made up: a state shown as a list, in a file with estimates, so the rule holds whether or not the saved data has one.
  const zz = { code: 'ZZ', name: 'Zed', amount: 100, population_estimate: 50 };
  assert.ok(countyNote(zz, 2030, [], drawn, { plan: 'list', mode: 'per_person', states: { population_estimates: { date: '2029-07-01', vintage: 2029 } } }).text.endsWith(`${COUNTY_POPULATION} Zed's own per-person figure divides by the Census Bureau's estimate of its population on July 1, 2029 (50).`));
  // Made up: a file with no estimates keeps USAspending.gov's figure and its sentence; one with them, a substitute, is called the newest.
  const zed = { code: 'ZZ', name: 'Zed', amount: 1000, population: 50, per_person: 20, population_estimate: 40 };
  assert.deepEqual([statePerPerson(zed, { states: [zed] }).value, populationNote({ states: [zed] })], [20, POPULATION]);
  const est = { population_estimates: { date: '2029-07-01', vintage: 2029, substitute: true }, states: [zed] };
  assert.deepEqual([statePerPerson(zed, est).value, populationNote(est)], [25, "Per-person figures divide by the Census Bureau's estimate of each state's population on July 1, 2029 (Vintage 2029), the newest it had published when OpenGov last downloaded its estimates."]);
  assert.equal(statePerPerson({ ...zed, population_estimate: null }, est), null);
});

test('the written-out ids are right: each state\'s counties hold exactly the state\'s population', () => {
  const { states, counties } = countyYears.at(-1);
  // A state's people are counted once: under the areas its map draws. Where an added group of outlines is in use, that is
  // the group's areas and not the ones they replace; where it is not, the other way round.
  const areas = (rows) => {
    const use = outlinesToUse(added.groups, rows);
    const left = new Set(added.groups.flatMap((g) => (use.includes(g) ? g.replaces : g.features.map((f) => f.id))));
    return rows.filter((r) => drawn(r.key) && !left.has(r.key));
  };
  for (const st of states.states.filter((x) => FIPS[x.code])) assert.equal(areas(countyRows(counties, st.code)).reduce((t, r) => t + r.population, 0), st.population, st.code);
  assert.equal(Object.keys(FIPS).length, 51);
});

test('under every county map: how much of the state\'s total the counties shown add up to, and what the rest is', () => {
  const problems = [];
  let maps = 0;
  for (const { fy, states, counties } of countyYears) {
    for (const st of states.states.filter((x) => FIPS[x.code])) {
      const rows = countyRows(counties, st.code), plan = countyPlan(st, fy, rows);
      const note = countyNote(st, fy, rows, drawn, { plan });
      const say = (why) => problems.push(`${fy} ${st.code}: ${why}: ${note.text}`);
      // Counted here from the saved rows: the counties drawn, and the rest of the state's total.
      const shown = sum(rows.filter((r) => drawn(r.key)).map((r) => r.amount)), rest = cents(st.amount) - shown;
      if (cents(note.shown) !== shown || cents(note.rest) !== rest || note.elsewhere !== 0) say(`shown ${note.shown}, rest ${note.rest}, counted ${shown / 100} and ${rest / 100}`);
      if (!note.text.includes(money(shown / 100))) say(`lacks “${money(shown / 100)}”`);
      // The counties' sum is given as a share of the state's total when it is a part of it. Otherwise the two amounts are given side by side.
      const isPart = st.amount > 0 && shown >= 0 && rest >= 0;
      const share = `${isPart ? part(shown / cents(st.amount)) : ''} of the ${money(st.amount)} of federal money in ${st.name}`;
      if (isPart !== note.text.includes(share)) say(isPart ? `lacks “${share}”` : 'gives a share although the counties are not a part of the total');
      // The tag beside the heading keeps its rule, gives the counties' sum and, as a part of the state's total, its share; and in
      // dollars what is in no county. Every amount in its words is in the note behind it.
      if (checkTag(note.tag)) say(checkTag(note.tag));
      if (bodyText(note.tag.body) !== note.text) say('the tag is not in front of the note');
      for (const a of note.tag.words.match(/−?\$[\d,.]+[KMBT]?/g) ?? []) if (!note.text.includes(a.replace(/^−/, ''))) say(`the tag gives ${a}, the note does not`);
      if (!note.tag.words.includes(`${money(shown / 100)}${isPart ? ` (${part(shown / cents(st.amount))} of ${money(st.amount)})` : ''}`)) say(`the tag “${note.tag.words}” does not give the counties' sum as a share`);
      if (rest > 0 && !note.tag.words.endsWith(`· ${money(rest / 100)} ${plan === 'list' ? 'under regions or no county' : 'in no county'}`)) say(`the tag “${note.tag.words}” does not give what is in no county`);
      if (!isPart && !note.text.includes(`The federal money in ${st.name} comes to ${money(st.amount)}.`)) say('does not give the state\'s total');
      if (plan === 'list') {
        // A list stands in for the map only where the county rows saved hold less of the state's money than is recorded elsewhere, and the note says why.
        if (!(shown < rest)) say('a list is shown although the county rows hold most of the state\'s money');
        if (!/under the state’s nine planning regions, which replaced its eight counties, and its county data does not return the regions\. So there is no county map for fiscal year \d{4}\./.test(note.text)) say('does not say why there is no map');
        if (!note.text.includes(`The other ${money(rest / 100)} is recorded under the planning regions or with no county.`)) say('does not say where the rest is');
        continue;
      }
      maps++;
      // What is in the state's total and in no county; or, where the counties add up to more than the state, that the two do not agree.
      if (rest > 0 && !note.text.includes(`USAspending.gov’s county data does not place the other ${money(rest / 100)} in any county.`)) say('does not say what the rest is');
      if (rest < 0 && !note.text.includes(`That is ${money(-rest / 100)} more than the state’s total: USAspending.gov’s county data and its state total do not agree here.`)) say('does not say that the counties add up to more than the state');
      if (rest <= 0 && /does not place the other/.test(note.text)) say('speaks of a rest where there is none');
      const below = rows.filter((r) => drawn(r.key) && r.amount < 0).length;
      if (below && !note.text.includes(below === 1 ? 'One county is below zero' : `${below} counties are below zero`)) say(`${below} counties below zero are not mentioned`);
      if (!below && /below zero/.test(note.text)) say('mentions counties below zero where there are none');
    }
  }
  assert.ok(maps > 0, 'no county map was checked');
  none(problems, 'the note under a county map does not account for the state\'s total');
});

test('Connecticut: a list when its money is recorded under planning regions the county data does not return, a map again when it does', () => {
  const st = { code: 'CT', name: 'Connecticut', amount: 1000 };
  const [, connecticut] = added.groups;
  // The eight old counties with 16 between them, as the saved data has them from fiscal year 2025.
  const old = connecticut.replaces.map((key, i) => ({ key, name: `Old County ${i + 1}`, amount: 2, population: 100, per_person: 0.02 }));
  assert.deepEqual([countyPlan(st, 2023, old), countyPlan(st, 2024, old), countyPlan(st, 2025, old), countyPlan(st, 2031, old), countyPlan({ ...st, code: 'NY' }, 2025, old)], ['map', 'map', 'list', 'list', 'map']);
  const list = countyNote(st, 2025, old, drawn, { plan: 'list' });
  assert.equal(list.text, 'USAspending.gov records Connecticut’s federal money under the state’s nine planning regions, which replaced its eight counties, and its county data does not return the regions. So there is no county map for fiscal year 2025. The list is what is still recorded under the old county codes: $16, 1.6% of the $1,000 of federal money in Connecticut. The other $984 is recorded under the planning regions or with no county.');
  // Fiscal year 2024: still a map, and the note says part of the money has moved to the regions. No other state or earlier year is told so.
  const sentence = 'Connecticut replaced its eight counties with nine planning regions. From fiscal year 2024 USAspending.gov records money under the regions, and its county data does not return them, so that money is in the part not shown.';
  assert.ok(countyNote(st, 2024, old, drawn).text.includes(sentence));
  assert.ok(!countyNote(st, 2023, old, drawn).text.includes('planning regions'));
  assert.ok(!countyNote({ ...st, code: 'NY', name: 'New York' }, 2025, old, drawn).text.includes('planning regions'));
  // With rows for the regions (the saved data has none yet): they are drawn in place of the old counties, and what is left under the old codes is said.
  const regions = connecticut.features.map((f, i) => ({ key: f.id, name: f.properties.name, amount: i ? 100 : -50, population: 1000, per_person: 1 }));
  const rows = [...old, ...regions];
  assert.deepEqual(outlinesToUse(added.groups, rows), [connecticut]);
  assert.equal(countyPlan(st, 2026, rows), 'map');
  const note = countyNote(st, 2026, rows, (key) => regions.some((r) => r.key === key));
  assert.deepEqual([note.shown, note.elsewhere, note.rest], [750, 16, 234]);
  assert.ok(note.text.startsWith('Federal award money by planning region, in total. The planning regions on this map add up to $750, 75% of the $1,000 of federal money in Connecticut. Another $16 is recorded under 8 areas this map has no outline for: Old County 1, '), note.text);
  assert.ok(note.text.includes('One planning region is below zero') && !note.text.includes(sentence), note.text);
});

test('the added outlines: a group is drawn in place of the outlines it replaces when the year\'s rows hold more money under it', () => {
  const ids = added.groups.map((g) => g.features.map((f) => f.id));
  assert.deepEqual(ids, [['02063', '02066'], ['09110', '09120', '09130', '09140', '09150', '09160', '09170', '09180', '09190']]);
  assert.deepEqual(added.groups.map((g) => g.replaces), [['02261'], ['09001', '09003', '09005', '09007', '09009', '09011', '09013', '09015']]);
  for (const f of added.groups.flatMap((g) => g.features)) {
    // Drawn like the outline file's own shapes: pieces of rings of [x, y], inside the 975 x 610 frame.
    assert.equal(f.geometry.type, 'MultiPolygon');
    const points = f.geometry.coordinates.flat(2);
    assert.ok(points.length >= 50 && points.every(([x, y]) => x >= 0 && x <= 975 && y >= 0 && y <= 610), f.id);
    assert.match(f.properties.name, / (Census Area|Planning Region)$/);
  }
  // In the saved data, for every state: which group is used follows from the rows alone, counted here apart from
  // the site's code, whatever the rows are. (Only a state a group belongs to can use one.)
  const held = (rows, keys) => rows.filter((r) => keys.includes(r.key)).reduce((t, r) => t + Math.abs(r.amount), 0);
  for (const { fy, counties } of countyYears) for (const code of Object.keys(FIPS)) {
    const rows = countyRows(counties, code);
    assert.deepEqual(outlinesToUse(added.groups, rows), added.groups.filter((g) => held(rows, g.features.map((f) => f.id)) > held(rows, g.replaces)), `${fy} ${code}`);
  }
  // Made-up rows. Money under the new areas only: they are drawn. Under the old area only: it stays. More under the old than the new: it stays.
  const [alaska, connecticut] = added.groups;
  assert.deepEqual(outlinesToUse(added.groups, [{ key: '02063', amount: 5 }, { key: '02066', amount: -7 }]), [alaska]);
  assert.deepEqual(outlinesToUse(added.groups, [{ key: '02261', amount: 5 }]), []);
  assert.deepEqual(outlinesToUse(added.groups, [{ key: '09003', amount: 54e9 }, { key: '09110', amount: 24e9 }]), []);
  assert.deepEqual(outlinesToUse(added.groups, [{ key: '09003', amount: 2e9 }, { key: '09110', amount: 24e9 }, { key: '02066', amount: 1 }]), [alaska, connecticut]);
  assert.deepEqual(outlinesToUse(added.groups, []), []);
});

test('made-up county rows: a row with no outline, counties that add up to more than the state, and one area', () => {
  const st = { code: 'ZZ', name: 'Zed', amount: 1000 };
  const rows = [{ key: '99001', name: 'High County', amount: 700 }, { key: '99003', name: 'Low County', amount: -100 }, { key: '99005', name: 'New Area', amount: 150 }, { key: '99000', name: 'Zed', amount: 30 }];
  const note = countyNote(st, 2030, rows, (key) => key !== '99005' && key !== '99000');
  assert.deepEqual([note.shown, note.elsewhere, note.rest], [600, 150, 250]); // the row under code 000 is part of the rest
  assert.equal(note.text, 'Federal award money by county, in total. The counties on this map add up to $600, 60% of the $1,000 of federal money in Zed. Another $150 is recorded under an area this map has no outline for: New Area. USAspending.gov’s county data does not place the other $250 in any county. Money paid to a state government, such as Medicaid grants, is often recorded for the state as a whole. One county is below zero, because more was cancelled than newly awarded there, and is hatched.');
  // The tag beside the heading: every amount the note gives, in dollars, with the note behind it.
  assert.deepEqual([note.tag.rule, note.tag.words, bodyText(note.tag.body)], ['gap', 'Counties $600 (60% of $1,000) · $150 not drawn · $250 in no county', note.text]);
  const over = countyNote({ ...st, amount: 500 }, 2030, rows.slice(0, 1), () => true);
  assert.equal(over.rest, -200);
  assert.match(over.text, /The one area on this map adds up to \$700\. The federal money in Zed comes to \$500\. That is \$200 more than the state’s total: USAspending\.gov’s county data and its state total do not agree here\./);
  assert.deepEqual([over.tag.rule, over.tag.words, checkTag(over.tag)], ['gap', 'Counties $700 exceed $500 by $200', '']);
  // More than the state with a row that has no outline: the tag counts every county row, drawn or not, as the gap does;
  // the counties drawn alone ($600) are less than the state ($650) and must not be said to exceed it.
  const outside = countyNote({ ...st, amount: 650 }, 2030, rows.slice(0, 3), (key) => key !== '99005');
  assert.deepEqual([outside.shown, outside.elsewhere, outside.rest], [600, 150, -100]);
  assert.deepEqual([outside.tag.rule, outside.tag.words, checkTag(outside.tag)], ['gap', 'County rows $750 exceed $650 by $100', '']);
  assert.match(outside.text, /Another \$150 is recorded under an area this map has no outline for: New Area\. Together the county rows come to \$750, \$100 more than the state’s total/);
  // Counties that hold all of the state's money: nothing is left out, so the tag says what they cover.
  const all = countyNote(st, 2030, [{ key: '99001', name: 'High County', amount: 1000 }], () => true);
  assert.deepEqual([all.tag.rule, all.tag.words, all.tag.names, checkTag(all.tag)], ['scope', 'Counties $1,000 (100% of $1,000)', ['Counties'], '']);
  // A state shown as a list, and planning regions on the map: each named for what it is.
  assert.equal(countyTag(st, countyCoverage(st, rows.slice(0, 1), () => true), { plan: 'list', body: 'x' }).words, 'Old county codes $700 (70% of $1,000) · $300 under regions or no county');
  assert.equal(countyTag(st, countyCoverage(st, rows.slice(0, 1), () => true), { regions: true, body: 'x' }).words, 'Planning regions $700 (70% of $1,000) · $300 in no county');
  assert.deepEqual(countyCoverage(st, rows, () => true).below.map((r) => r.name), ['Low County']);
});

test('the colour scale: one value more than twice the next no longer sets the scale, and the caption says where the colours stop', () => {
  assert.equal(scaleTop([133215, 44935, 43040, 9606]), 44935);
  assert.equal(scaleTop([133215, 77352, 44935]), 133215); // not more than twice the next: the scale runs to the largest
  assert.equal(scaleTop([90, 44]), 90); // two areas: nothing to spread
  assert.equal(scaleTop([7]), 7);
  assert.equal(capNote(null, money), null);
  assert.equal(capNote({ at: 3120000000, above: ['Jefferson County'] }, money), 'The colours stop at $3.12B: Jefferson County is above that and has the top colour.');
  assert.equal(capNote({ at: 44935.2, above: ['North Dakota'] }, dollars), 'The colours stop at $44,935: North Dakota is above that and has the top colour.');
  // In the saved data, for every state and year: the colours stop at the second largest county exactly when the largest is
  // more than twice it and there is a third; and when they do, the note under the map says so.
  for (const { fy, states, counties } of countyYears) for (const st of states.states.filter((x) => FIPS[x.code])) {
    const rows = countyRows(counties, st.code).filter((r) => drawn(r.key) && r.amount > 0).sort((a, b) => b.amount - a.amount);
    if (!rows.length) continue;
    const stops = rows.length >= 3 && rows[0].amount > 2 * rows[1].amount;
    assert.equal(scaleTop(rows.map((r) => r.amount)), stops ? rows[1].amount : rows[0].amount, `${fy} ${st.code}`);
    if (!stops) continue;
    assert.ok(countyNote(st, fy, rows, drawn, { capped: { at: rows[1].amount, above: [rows[0].name] } }).text.includes(`The colours stop at ${money(rows[1].amount)}: ${rows[0].name} is above that and has the top colour.`), `${fy} ${st.code}`);
  }
  // A made-up state, so the sentence is covered whatever the saved data holds.
  const st = { code: 'ZZ', name: 'Zed', amount: 1000 };
  assert.ok(countyNote(st, 2030, [{ key: '99001', name: 'High County', amount: 700 }], () => true, { capped: { at: 300, above: ['High County'] } }).text.endsWith(' The colours stop at $300: High County is above that and has the top colour.'));
});

test('award figures are shown as final only when the year’s awards are settled: a year that has ended is not enough', () => {
  // Each award file says three things: `complete` (the fiscal year is over), `awards_settled`, and when it was downloaded.
  const file = (more) => ({ fiscal_year: 2026, complete: true, fiscal_year_end: '2026-09-30', downloaded_at: '2026-11-29T13:57:47.984Z', awards_settled: false, ...more });
  const ended = 'Fiscal year 2026 ended on September 30, 2026, but its award figures are not final: Defense contract data is published late, so the last months of the year are incomplete and these figures will rise.';
  assert.equal(lateAwards(file()), ended);
  assert.equal(awardsWhen(file()), ', as recorded by November 29, 2026');
  // Settled: nothing is added, whatever the date.
  assert.equal(lateAwards(file({ awards_settled: true, downloaded_at: '2027-04-01T00:00:00.000Z' })), null);
  assert.equal(awardsWhen(file({ awards_settled: true, downloaded_at: '2027-04-01T00:00:00.000Z' })), '');
  // The decision is the file's own flag, not a date worked out on the page.
  assert.equal(lateAwards(file({ downloaded_at: '2027-06-01T00:00:00.000Z' })), ended);
  // A year in progress.
  const running = file({ fiscal_year: 2027, complete: false, fiscal_year_end: '2027-09-30' });
  assert.equal(lateAwards(running), 'Defense contract data is published late, so the most recent months are incomplete.');
  assert.equal(awardsWhen(running), ' so far, as recorded by November 29, 2026');
  // A number worked out from two files downloaded on different days gives both days.
  assert.equal(awardsWhen(file(), file({ downloaded_at: '2026-12-05T22:17:00.000Z' })), ', as recorded by November 29, 2026 and December 5, 2026');
  // The file gives a time. A plain day reads the same, and two files from one day give it once.
  assert.equal(awardsWhen(file({ downloaded_at: '2026-11-29' }), file()), ', as recorded by November 29, 2026');
  assert.equal(awardsWhen(file({ awards_settled: true }), file({ awards_settled: true })), '');
  // On a state's page: the state's total is dated by the file of state totals, a program by the file of programs
  // and contracts, and what is left over, which is worked out from both, by both.
  {
    const { st, states, detail, d } = madeUp();
    Object.assign(states, file({ fiscal_year: 2030, fiscal_year_end: '2030-09-30', downloaded_at: '2030-12-05T22:17:00.000Z' }));
    Object.assign(detail, file({ fiscal_year: 2030, fiscal_year_end: '2030-09-30', downloaded_at: '2030-11-29T02:49:31.387Z' }));
    const view = awardsView(st, d, detail, 2030, states);
    const byId = Object.fromEntries(view.R.map((n) => [n.id, n]));
    assert.equal(textOf(view.L[0].src), 'Exactly $1,000.00 · USAspending.gov, awards by place of performance, fiscal year 2030, as recorded by December 5, 2030 · see the saved data ↗');
    assert.equal(textOf(byId['a10.001'].src), 'Exactly $500.00 · USAspending.gov, awards by program, fiscal year 2030, as recorded by November 29, 2030 · see the saved data ↗');
    assert.equal(textOf(byId.other.src), 'Exactly $100.00 · calculated by OpenGov: every other award (the state’s total, minus the 2 programs listed and its contracts) · USAspending.gov, awards, fiscal year 2030, as recorded by November 29, 2030 and December 5, 2030 · the saved state totals ↗ · the saved programs and contracts ↗');
    // A group that holds only listed programs (nothing is left over above zero) comes from the one file.
    d.contracts = 0;
    d.programs = [400, 300, 100, 60, 40, 30, 25, 20, 10, 8, 4, 3].map((amount, i) => ({ code: `10.0${10 + i}`, name: `Program ${i}`, amount })); // 1,000 in all
    const group = awardsView(st, d, detail, 2030, states).R.at(-1);
    assert.deepEqual([group.id, group.list.map((x) => x.label)], ['other', ['Program 10', 'Program 11']]);
    assert.match(textOf(group.src), /^Exactly \$7\.00 · calculated by OpenGov: the sum of the 2 items inside it · USAspending\.gov, awards, fiscal year 2030, as recorded by November 29, 2030 · /);
  }

  // As saved: every year's three award files carry the fields, and what the page says follows them, whichever years
  // are settled when the data was last refreshed.
  for (const { fy, states, counties } of countyYears) {
    const detail = read(`state-detail/${fy}.json`);
    for (const f of [states, counties, detail]) {
      assert.equal(typeof f.awards_settled, 'boolean', `${fy}`);
      // The day the figures are from. The page reads its first ten characters, a day, whatever follows them.
      assert.match(f.downloaded_at, /^\d{4}-\d\d-\d\d/, `${fy}`);
      assert.equal(f.fiscal_year_end, `${fy}-09-30`, `${fy}`);
      // A year in progress is never settled.
      assert.ok(f.complete || !f.awards_settled, `${fy}`);
    }
    // Any place will do: the first in the file that is on the map, and a made-up county in it.
    const sentence = lateAwards(states), st = states.states.find((x) => onMap(x.name));
    const sheet = textOf(stateSheet(st, fy, states, 1, 51).src), county = textOf(countySheet({ key: '99001', name: 'Some County', amount: 1, per_person: 1, population: 1, rank: 1, of: 2 }, st, fy, counties, 'total').src);
    if (states.awards_settled) {
      assert.equal(sentence, null, `${fy}`);
      assert.ok(!/so far|as recorded by/.test(sheet), `${fy}: ${sheet}`);
      assert.equal(lateTag(states), null, `${fy}`);
    } else {
      // Not final: the tag over the national map says why, and each number gives the day its figures are from.
      assert.ok(bodyText(lateTag(states).body).endsWith(sentence), `${fy}`);
      assert.match(sentence, states.complete ? new RegExp(`^Fiscal year ${fy} ended on September 30, ${fy}, but its award figures are not final`) : /^Defense contract data is published late, so the most recent months are incomplete\.$/, `${fy}`);
      assert.ok(sheet.includes(`fiscal year ${fy}${states.complete ? '' : ' so far'}, as recorded by ${day(states.downloaded_at.slice(0, 10))} · `), `${fy}: ${sheet}`);
    }
    // A county's figure follows the county file's own flags, which is another file and can be from another day.
    if (counties.awards_settled) assert.ok(!/so far|as recorded by/.test(county), `${fy}: ${county}`);
    else assert.ok(county.includes(`fiscal year ${fy}${counties.complete ? '' : ' so far'}, as recorded by ${day(counties.downloaded_at.slice(0, 10))} · `), `${fy}: ${county}`);
    // The day in a file may be the last download or the last download that found a change, so nothing says "downloaded".
    assert.doesNotMatch(`${sheet} ${county} ${sentence ?? ''}`, /downloaded/i, `${fy}`);
  }
});
