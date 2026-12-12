// The page itself: index.html's own script and the map (web/map.js, web/map-draw.js), run here as a
// browser would run them.
// test/site.test.mjs and test/site-states.test.mjs check what the view code says each diagram and
// pop-up should show. This file checks the last step, which they cannot see:
//   - index.html prints those fields: the heading, each number, each tooltip, each pop-up;
//   - the map draws the rows it is given: which outline a row matches, the colour and label of each
//     area, the square for the District of Columbia, where the colours stop;
//   - an answer that arrives late never lands on a page that has moved on;
//   - every control on the page does what it says: the buttons, the trail, the keyboard, the pointer;
//   - a map appears in its colours at once, and the page still loads with no connection for the outlines.
// Nothing is loaded from the network. The page's script is read out of index.html and run as it
// stands (Node is handed it through module.registerHooks, which needs Node 22.15 or newer). The
// browser is replaced by stand-ins: elements that remember what is put in them, and a fetch that
// reads data/export/ from disk. The two outline files the site takes from a CDN are replaced by
// rectangles under the same ids and names; the code that draws them is the site's own.
// Nothing here expects a particular amount, date, count or state from the saved data, which is
// refreshed: what the page shows is compared with what the same data gives under the site's rules,
// and the cases the data may not hold are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { isDeepStrictEqual } from 'node:util';
import { setTimeout as sleep, setImmediate as turn } from 'node:timers/promises';
import { money, dollars, fileOf } from '../web/lib.js';
import { topView, resolve, printed, bars, requestLine, headLines, headline, of100 } from '../web/views.js';
import { programOf, MEASURES, MEASURE_WORDS } from '../web/accounts-views.js';
import { kpisIn, modeNote, nodeConv, dollarsOnly } from '../web/perspective.js';
import { debtView, debtChartModel, sheetsIn } from '../web/debt-views.js';
import { interestView, interestChartModel, rateChart, sheetsIn as sheetsOfInterest, TRUST } from '../web/interest-views.js';
import { historyModel, hasHistory, cardYears, firstTreasury, yearCard, cardSheets, sinceChart } from '../web/history-views.js';
import { trustView, holdingsChart, sheetsIn as sheetsOfTrust } from '../web/trust-views.js';
import { path as pathOf, textWidth } from '../web/chart-draw.js';
import { outlookView, lastFinished, sheetsIn as sheetsOfOutlook, NOT_CONVERTED } from '../web/outlook-views.js';
import { awardsView, budgetView, budgetItem, stateSheet, countySheet, landNote, lateAwards, awardsWhen, capNote, countyPlan, countyNote, outlinesToUse, placeKey, scaleTop } from '../web/state-views.js';
import { drawMap } from '../web/map-draw.js';

const root = new URL('../', import.meta.url);
const EXPORT = new URL('data/export/', root).href;
/**
 * A file of data/export/, read once and handed to the page and to the tests alike. One thing is changed on the way.
 * A state's page draws on three award files: the state totals, the programs and contracts, and the counties. They are
 * refreshed on different days, and each figure must give the day of its own file. As saved today two of them can
 * share a day, which would hide a figure dated by the wrong file. So the day of the programs file is moved one day
 * back and the day of the county file two.
 */
const file = (() => {
  const kept = new Map(), back = { 'state-detail/': 1, 'counties/': 2 };
  return (path) => {
    if (!kept.has(path)) {
      const data = JSON.parse(readFileSync(new URL(path, EXPORT), 'utf8'));
      for (const [folder, days] of Object.entries(back)) if (path.startsWith(folder) && !Number.isNaN(Date.parse(data.downloaded_at))) data.downloaded_at = new Date(Date.parse(data.downloaded_at) - days * 864e5).toISOString();
      kept.set(path, data);
    }
    return kept.get(path);
  };
})();
const html = readFileSync(new URL('index.html', root), 'utf8');

// ---- Stand-ins for the browser ------------------------------------------------------------------

/** An element that remembers what is done to it. Like the browser's, it turns whatever is appended that is not an element into text, `null` included. */
class Node {
  constructor(tag, attrs = {}) {
    this.tag = tag; this.attrs = { ...attrs }; this.children = []; this.listeners = {}; this.style = {}; this.parent = null; this.rect = null;
    this.hidden = 'hidden' in attrs;
    this.dataset = Object.fromEntries(Object.entries(attrs).filter(([k]) => k.startsWith('data-')).map(([k, v]) => [k.slice(5), v]));
    const names = new Set();
    this.classes = names;
    this.classList = { add: (c) => names.add(c), remove: (c) => names.delete(c), toggle: (c, on) => ((on ?? !names.has(c)) ? names.add(c) : names.delete(c)), contains: (c) => names.has(c) };
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  addEventListener(type, f) { (this.listeners[type] ??= []).push(f); }
  /** What a click, a key or a pointer does: every listener for it is called. */
  fire(type, event = {}) { for (const f of this.listeners[type] ?? []) f({ clientX: 0, clientY: 0, stopPropagation() {}, preventDefault() {}, ...event }); }
  adopt(x) { const n = x instanceof Node ? x : new Text(String(x)); n.parent = this; return n; }
  append(...kids) { for (const k of kids) this.children.push(this.adopt(k)); }
  appendChild(kid) { this.children.push(this.adopt(kid)); return kid; }
  replaceChildren(...kids) { this.children = []; this.append(...kids); }
  /** Laid out like a block: as wide as the element it is in, unless the test gives it a size of its own. Like a browser, the page settles its colours before it measures anything (see `settle`). */
  getBoundingClientRect() { settle(this); return this.rect ?? this.parent?.getBoundingClientRect() ?? { left: 0, top: 0, width: 0, height: 0 }; }
  get textContent() { return this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { this.children = [this.adopt(new Text(String(v)))]; }
  scrollIntoView() {}
  /** Every element inside this one that `want` accepts, in the order drawn. */
  find(want, out = []) { for (const c of this.children) { if (c instanceof Text) continue; if (want(c)) out.push(c); c.find(want, out); } return out; }
  get cls() { return this.attrs.class ?? ''; }
}
class Text extends Node {
  constructor(data) { super('#text'); this.data = data; }
  get textContent() { return this.data; }
  set textContent(v) { this.data = String(v); }
}
const text = (el) => (el ? el.textContent : null);
/**
 * How a browser starts a fade. The page's stylesheet gives every area of a map `transition: fill`, so an area whose
 * colour changes fades from the old colour to the new one. A browser settles the colour of every shape each time it
 * draws the page, and also whenever a script asks it to measure something. A shape settled for the first time simply
 * appears. One that was settled at another colour, or with no colour yet (which is black), starts a fade. So a new
 * map that is measured before it is coloured fades in from black. `settle` does what the browser does, for the shapes
 * in the same part of the page as `el`, and `fades` lists every shape that has started a fade. (Checked against
 * Chrome's own count of fades on 2 December 2026: none when a map is first drawn, one for each area whose colour a
 * change of year changes.)
 */
const fades = [];
function settle(el) {
  let top = el; while (top.parent) top = top.parent;
  for (const shape of top.find((x) => x.cls.split(' ').includes('state'))) {
    const fill = shape.style.fill ?? '';
    if ('settled' in shape && shape.settled !== fill) fades.push(shape);
    shape.settled = fill;
  }
}
/** The browser draws the page. Returns the shapes inside `el` that have started a fade since the last time this was asked, and forgets them. */
function paint(el) { settle(el); const inside = (x) => x === el || (x.parent ? inside(x.parent) : false); return fades.splice(0).filter(inside); }
/** An element and everything in it, as one line of text. Two pages that print the same are the same. */
const print = (n) => (n instanceof Text ? JSON.stringify(n.data)
  : `<${n.tag}${Object.entries(n.attrs).map(([k, v]) => ` ${k}=${JSON.stringify(v)}`).join('')}${Object.entries(n.style).map(([k, v]) => ` style.${k}=${v}`).join('')}${n.classes.size ? ` classes=${[...n.classes].sort()}` : ''}${n.hidden ? ' hidden' : ''}>${n.children.map(print).join('')}</${n.tag}>`);

// The elements index.html itself has: those with an id, and the buttons that switch grouping, measure and how amounts are shown.
const scriptAt = /<script type="module">\n([\s\S]*?)<\/script>/.exec(html);
const markup = html.slice(html.indexOf('<body>'), scriptAt.index);
const byId = new Map(), switches = [];
/** The page's own elements, new and empty, as a browser makes them when it opens the page. */
function lay() {
  byId.clear(); switches.length = 0;
  for (const [, tag, rest] of markup.matchAll(/<([a-z][a-z0-9]*)\b([^>]*)>/g)) {
    const attrs = Object.fromEntries([...rest.matchAll(/([a-z-]+)(?:="([^"]*)")?/g)].map(([, k, v]) => [k, v ?? '']));
    const el = new Node(tag, attrs);
    if (attrs.id) byId.set(attrs.id, el);
    if ('data-group' in attrs || 'data-mode' in attrs || 'data-show' in attrs || 'data-range' in attrs) switches.push(el);
  }
}
lay();
const $ = (id) => byId.get(id);
// The colours the page's own stylesheet gives each theme, and the three colours of the map's legend.
const css = /<style>([\s\S]*?)<\/style>/.exec(html)[1];
const variables = (block) => Object.fromEntries([...block.matchAll(/(--[a-z-]+):\s*([^;]+);/g)].map(([, k, v]) => [k, v.trim()]));
const THEME = { dark: variables(/:root \{([^}]*)\}/.exec(css)[1]), light: variables(/\[data-theme="light"\] \{([^}]*)\}/.exec(css)[1]) };
const LEGEND = { dark: /\n\s*\.scale i \{[^}]*linear-gradient\(90deg, (#\w+), (#\w+), (#\w+)\)/.exec(css).slice(1), light: /\[data-theme="light"\] \.scale i \{[^}]*linear-gradient\(90deg, (#\w+), (#\w+), (#\w+)\)/.exec(css).slice(1) };
const asRgb = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',')})`;

const screen = { width: 1440, height: 900 };
/** How wide the page's stylesheet makes the national map: the stage is at most 1280 wide, with a margin of 2% of the page each side, between 8 and 32. */
const mapWidth = (wide) => Math.min(1280, wide) - 2 * Math.max(8, Math.min(32, wide * 0.02));
function setScreen(width) {
  screen.width = width;
  globalThis.innerWidth = width;
  document.documentElement.clientWidth = width;
  $('mapstage').rect = { left: 0, top: 0, width: mapWidth(width), height: 0 };
  $('trend').rect = { left: 0, top: 0, width, height: 0 };
}
const windowListeners = {};
const timers = [];
globalThis.Node = Node;
globalThis.document = {
  createElement: (tag) => new Node(tag), createElementNS: (ns, tag) => new Node(tag), createTextNode: (s) => new Text(String(s)),
  getElementById: (id) => byId.get(id) ?? null,
  querySelectorAll: (selector) => { const m = /^\[data-(\w+)\]$/.exec(selector); assert.ok(m, `the stand-in page cannot answer querySelectorAll('${selector}')`); return switches.filter((el) => m[1] in el.dataset); },
  querySelector: (selector) => { assert.equal(selector, 'section.land', `the stand-in page cannot answer querySelector('${selector}')`); return new Node('section'); },
  documentElement: null, body: null,
};
const blank = () => Object.assign(document, { documentElement: new Node('html', { 'data-theme': /<html[^>]* data-theme="(\w+)"/.exec(html)[1] }), body: new Node('body') });
blank();
globalThis.getComputedStyle = () => ({ getPropertyValue: (name) => THEME[document.documentElement.dataset.theme][name] ?? '' });
globalThis.addEventListener = (type, f) => { (windowListeners[type] ??= []).push(f); };
globalThis.innerHeight = screen.height;
globalThis.matchMedia = () => ({ matches: true }); // no animation: a diagram is drawn in its final position at once
globalThis.requestAnimationFrame = () => {};
globalThis.scrollTo = () => {};
globalThis.setTimeout = (f) => { timers.push(f); if (timers.length > 50) timers.shift(); return timers.length; };
globalThis.clearTimeout = () => {};
setScreen(1440);

// ---- Outlines -----------------------------------------------------------------------------------

// The outline file for the national map (us-atlas@3, states-albers-10m.json) has these 51 outlines,
// under these ids and names (read from the file on 2 December 2026). The test cannot download it, so
// each is drawn here as a rectangle. The District of Columbia keeps its true size and place, 3.8 by
// 4.6 units, because the map gives an outline that small a square of its own.
const ATLAS = [['01', 'Alabama'], ['02', 'Alaska'], ['04', 'Arizona'], ['05', 'Arkansas'], ['06', 'California'], ['08', 'Colorado'], ['09', 'Connecticut'], ['10', 'Delaware'], ['11', 'District of Columbia'], ['12', 'Florida'], ['13', 'Georgia'], ['15', 'Hawaii'], ['16', 'Idaho'], ['17', 'Illinois'], ['18', 'Indiana'], ['19', 'Iowa'], ['20', 'Kansas'], ['21', 'Kentucky'], ['22', 'Louisiana'], ['23', 'Maine'], ['24', 'Maryland'], ['25', 'Massachusetts'], ['26', 'Michigan'], ['27', 'Minnesota'], ['28', 'Mississippi'], ['29', 'Missouri'], ['30', 'Montana'], ['31', 'Nebraska'], ['32', 'Nevada'], ['33', 'New Hampshire'], ['34', 'New Jersey'], ['35', 'New Mexico'], ['36', 'New York'], ['37', 'North Carolina'], ['38', 'North Dakota'], ['39', 'Ohio'], ['40', 'Oklahoma'], ['41', 'Oregon'], ['42', 'Pennsylvania'], ['44', 'Rhode Island'], ['45', 'South Carolina'], ['46', 'South Dakota'], ['47', 'Tennessee'], ['48', 'Texas'], ['49', 'Utah'], ['50', 'Vermont'], ['51', 'Virginia'], ['53', 'Washington'], ['54', 'West Virginia'], ['55', 'Wisconsin'], ['56', 'Wyoming']];
const DC = 'District of Columbia';
const DC_BOX = [825.9, 265.3, 3.8, 4.6]; // where the outline file puts it: x, y, width, height
const rectangle = (x, y, w, h) => ({ type: 'Polygon', coordinates: [[[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]] });
const outline = (id, name, box) => ({ type: 'Feature', id, properties: { name }, geometry: rectangle(...box) });
/** The outlines of the national map: the District of Columbia where it is, the 50 states in rows of eight to its west. */
const stateOutlines = () => { let i = 0; return ATLAS.map(([id, name]) => (name === DC ? outline(id, name, DC_BOX) : outline(id, name, [20 + (i % 8) * 100, 20 + Math.floor(i++ / 8) * 85, 80, 70]))); };

const index = file('index.json');
const years = index.fiscal_years.map((y) => y.fiscal_year);
const awardYears = index.state_detail_years;
const added = JSON.parse(readFileSync(new URL('web/county-outlines-2023.json', root), 'utf8'));
// The outline file for counties (counties-albers-10m.json) has an outline for every county code in the
// data of the 50 states and the District of Columbia, except a code ending 000 (the state itself, with
// no county named) and the areas saved beside the site in county-outlines-2023.json. It also still has
// the outlines those areas replace. (Checked against the file on 2 December 2026.) Here each is a rectangle.
const addedIds = new Set(added.groups.flatMap((g) => g.features.map((f) => f.id)));
const stateIds = new Set(ATLAS.map(([id]) => id));
function countyOutlines() {
  const names = new Map(added.groups.flatMap((g) => g.replaces).map((id) => [id, `Outline ${id}`]));
  for (const fy of awardYears) for (const [key, c] of Object.entries(file(`counties/${fy}.json`).counties)) if (stateIds.has(key.slice(0, 2)) && !key.endsWith('000') && !addedIds.has(key)) names.set(key, c.name);
  const place = new Map(); // each state's counties in rows of twelve
  return [...names].sort().map(([id, name]) => { const i = place.get(id.slice(0, 2)) ?? 0; place.set(id.slice(0, 2), i + 1); return outline(id, name, [100 + (i % 12) * 50, 100 + Math.floor(i / 12) * 40, 40, 30]); });
}

// ---- Loading the page ---------------------------------------------------------------------------

const requested = []; // every address the page has asked for, in order
const fakes = new Map(); // a file of data/export/ that a test makes up, by its path there: the page is handed it in place of the file on disk
const delays = new Map(); // end of an address -> milliseconds to keep the page waiting for it
let reach = () => true; // which addresses outside the site's own files can be reached: the outline files come from a CDN
const answer = (value) => ({ ok: true, status: 200, json: async () => value });
globalThis.fetch = async (address) => {
  const url = String(address);
  requested.push(url);
  for (const [end, ms] of delays) if (url.endsWith(end)) await sleep(ms);
  if (!url.startsWith(root.href) && !reach(url)) throw new TypeError('Failed to fetch'); // what a browser's fetch does when it cannot reach the server
  // The site's outline files hold one object per layer; the stand-in for topojson's feature() below hands that object back.
  if (url.endsWith('/states-albers-10m.json')) return answer({ objects: { states: { features: stateOutlines() } } });
  if (url.endsWith('/counties-albers-10m.json')) return answer({ objects: { counties: { features: countyOutlines() } } });
  assert.ok(url.startsWith(root.href), `the page asked for ${url}, which is neither one of its own files nor an outline file`);
  if (url.startsWith(EXPORT) && fakes.has(url.slice(EXPORT.length))) return answer(fakes.get(url.slice(EXPORT.length)));
  try { return answer(url.startsWith(EXPORT) ? file(url.slice(EXPORT.length)) : JSON.parse(readFileSync(new URL(url), 'utf8'))); } catch { return { ok: false, status: 404, json: async () => { throw new Error('not found'); } }; }
};

// Two things are handed to Node in place of what a browser would load:
//   - index.html: its inline script, as it stands, followed by one line that lets the tests reach
//     what the page keeps to itself (blank lines in front keep line numbers in errors the same as in the file);
//   - the one module the site imports from a CDN, topojson-client, whose feature() turns an outline
//     file into shapes. The stand-in outline files hold shapes already, so feature() hands them back.
// A second tab (inNewTab, below) is the same page under an address ending ?tab=<name>. It gets its own copy of
// web/map.js, the one module of the site that keeps what it has downloaded, so the tab starts with no outlines.
const PAGE = new URL('index.html', root).href, LOADER = new URL('web/map.js', root).href;
const REACH = 'state, render, drawFlow, openSheet, closeSheet, tip, mainFlow, stateFlow, budgetFlow, mapState, stateView, SECTIONS, uses, flowUses, trendRanges, persp, hist, proj';
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!/^https?:/.test(specifier)) {
      const found = nextResolve(specifier, context), tab = /\?tab=\w+$/.exec(context.parentURL ?? '');
      return tab && found.url === LOADER ? { ...found, url: `${LOADER}${tab[0]}` } : found;
    }
    assert.match(specifier, /\/topojson-client@/, `the site imports ${specifier} from the network, which this test has no stand-in for`);
    return { url: `data:text/javascript,${encodeURIComponent('export const feature = (topology, object) => object;')}`, shortCircuit: true };
  },
  load(url, context, nextLoad) {
    if (url.replace(/\?tab=\w+$/, '') !== PAGE) return nextLoad(url, context);
    return { format: 'module', shortCircuit: true, source: `${'\n'.repeat(html.slice(0, scriptAt.index).split('\n').length)}${scriptAt[1]}\nexport { ${REACH} };\n` };
  },
});
const page = await import(PAGE);
await turn(); // the page draws itself once as it loads

/**
 * The page opened again in a browser tab of its own: its own elements and listeners, and nothing downloaded yet.
 * While `work` runs the stand-ins are that tab's. Afterwards the first tab is put back as it was.
 */
async function inNewTab(name, work) {
  const first = { elements: [...byId], switches: [...switches], listeners: { ...windowListeners }, html: document.documentElement, body: document.body };
  const forget = () => { for (const type of Object.keys(windowListeners)) delete windowListeners[type]; };
  try {
    lay(); blank(); forget();
    setScreen(screen.width);
    const tab = await import(`${PAGE}?tab=${name}`);
    await turn();
    await work(tab);
  } finally {
    byId.clear(); for (const [id, el] of first.elements) byId.set(id, el);
    switches.splice(0, switches.length, ...first.switches);
    forget(); Object.assign(windowListeners, first.listeners);
    Object.assign(document, { documentElement: first.html, body: first.body });
  }
}

// ---- Reading the page back ------------------------------------------------------------------------

const textOf = (parts) => (parts ?? []).map((x) => (typeof x === 'string' ? x : x.textContent)).join('');
/** The links in a source line, in order, including one inside a part of it (the sentence on what a later statement says). */
const hrefsOf = (parts) => (parts ?? []).filter((x) => typeof x !== 'string').flatMap((x) => (x.tag === 'a' ? [x.attrs.href] : x.find(tag('a')).map((a) => a.attrs.href)));
const withClass = (name) => (el) => el.cls.split(' ').includes(name);
const tag = (name) => (el) => el.tag === name;

/** The pop-up as a reader sees it. `converted` is the line on how its amount was converted ("Show amounts as"), or why it was not. */
function readSheet() {
  const sheet = $('sheet'), part = (name) => sheet.children.filter(withClass(name));
  const lines = part('src'), isRequest = (el) => el.find(tag('code')).length > 0, isConv = withClass('conv');
  const list = part('bars')[0];
  return {
    open: sheet.classList.contains('open'), back: text(part('back')[0]), banner: text(part('banner')[0]),
    label: text(part('top')[0]), amount: text(part('amount')[0]), chips: part('chips')[0].children.map(text), desc: text(part('desc')[0]),
    groups: part('group').map((g) => [g.find(tag('h4'))[0].children.map(text), g.find(withClass('bar')).map((row) => [text(row.find(tag('span'))[0]), text(row.find(tag('b'))[0])]), text(g.find(withClass('note'))[0])]),
    bars: list ? list.children.map((row) => [text(row.find(tag('span'))[0]), text(row.find(tag('b'))[0])]) : null,
    source: text(lines.find((el) => !isRequest(el) && !isConv(el))), links: lines.filter((el) => !isRequest(el) && !isConv(el)).flatMap((el) => el.find(tag('a')).map((a) => a.attrs.href)),
    converted: text(lines.find(isConv)), convertedLinks: lines.filter(isConv).flatMap((el) => el.find(tag('a')).map((a) => a.attrs.href)),
    request: text(lines.find(isRequest)),
  };
}
/** What the pop-up must show for what it is handed: openSheet's arguments, taken field by field. */
function sheetFor({ banner = null, label, value, amountText = null, share = null, shareText, ch = null, desc, list, chips, src, req, reqNote, conv = null, groups = null, back = null }) {
  const b = bars(list), r = requestLine({ req, reqNote }), made = conv ? conv.made ?? [conv.reason] : null;
  return {
    open: true, back: back?.label ?? null, banner, label, amount: amountText ?? money(value),
    groups: (groups ?? []).map((g) => [[g.title, g.when, g.head].filter(Boolean), g.items.map((x) => [x.label, x.text]), g.note ?? null]),
    chips: [...(chips ?? [share !== null ? shareText ?? of100(share) : null, ch].filter(Boolean)), ...(conv?.text ? [conv.text] : [])],
    desc: desc ? (typeof desc === 'string' ? desc : textOf(desc)) : null,
    bars: b ? [...b.shown.map((x) => [x.label, money(x.value)]), ...(b.more ? [[b.more.label, money(b.more.value)]] : [])] : null,
    source: src ? textOf(src) : null, links: hrefsOf(src),
    converted: made ? textOf(made) : null, convertedLinks: hrefsOf(made),
    request: r ? `${r.label}: ${r.text}${r.after ? ` ${r.after}` : ''}` : null,
  };
}
const readTip = () => ($('tip').hidden ? null : $('tip').children.map(text));
/** Words that only reach a page by mistake: a missing value printed as text. */
const SLIP = /\bnull\b|\bundefined\b|\bNaN\b|\[object /;
const slips = (el) => [el, ...el.find(() => true)].flatMap((n) => [...Object.values(n.attrs), ...n.children.filter((c) => c instanceof Text).map((c) => c.data)]).filter((s) => SLIP.test(s));
/** Note a problem when what the page shows is not what it should show. The first few are kept in full; after that they are only counted, so a broken page fails quickly. */
const same = (problems, where, what, got, want) => { if (isDeepStrictEqual(got, want)) return; if (problems.length < 20) problems.push(`${where}: ${what} is ${JSON.stringify(got)}, should be ${JSON.stringify(want)}`); else problems.more = (problems.more ?? 0) + 1; };
const none = (problems, what) => assert.equal(problems.length, 0, `${what}: ${problems.length + (problems.more ?? 0)} problems.\n  ${problems.slice(0, 8).map((p) => (p.length > 600 ? `${p.slice(0, 600)}…` : p)).join('\n  ')}`);

/** Show one year with one grouping and measure, and optionally one state's page, and wait until it is drawn. */
async function show({ fy = page.state.fy, group = page.state.group, mode = page.mapState.mode, place = null, path = [] } = {}) {
  Object.assign(page.state, { fy, group });
  page.mapState.mode = mode;
  page.stateView.name = place;
  for (const fx of [page.mainFlow, page.stateFlow, page.budgetFlow]) fx.path = [];
  page.mainFlow.path = [...path];
  page.closeSheet();
  await page.render();
}

/**
 * One diagram, at the level `path` leads to, and every level beneath it: what the page has drawn is
 * compared with the view of the saved data, which `top` builds here, apart from the page, with the
 * site's view code. Returns how many levels were checked.
 */
function checkFlow(fx, top, where, problems, path = [], deep = true) {
  fx.path = [...path];
  page.drawFlow(fx);
  const view = resolve({ top, path: [...path] });
  // The main diagram, while "Show amounts as" converts: the note also says the diagram stays in dollars, and a pop-up gives the amount converted.
  const main = fx === page.mainFlow ? inMode() : null;
  const at = `${where} / ${view.crumbs.join(' / ') || 'top'}`;
  const svg = $(fx.svg), narrow = Math.max(340, screen.width) < 760;
  // The heading: the source on the left, the amount the level breaks down in the middle, what the parts are on the right.
  const heads = svg.find(withClass('colhead'));
  same(problems, at, 'the left heading', heads[0].find(tag('tspan')).length ? heads[0].find(tag('tspan')).map(text) : [text(heads[0])], headLines(view.headL, narrow));
  same(problems, at, 'the amount in the heading', svg.find(withClass('ctotal')).map(text), [money(view.centerValue)]);
  same(problems, at, 'the right heading', text(heads[1]), view.headR);
  if (!view.headL || !view.headR) problems.push(`${at}: a column has no heading`);
  // Above the diagram: where the reader is, and the note.
  same(problems, at, 'the note', text($(fx.trail).find(withClass('note'))[0]), [view.note, main?.note].filter(Boolean).join(' ') || null);
  same(problems, at, 'the trail', $(fx.trail).find(withClass('here')).map(text), view.crumbs.slice(-1));
  // Inside a purpose of the main diagram, a row of its own holds the measure toggle; the trail's own buttons are the levels above.
  const row = $(fx.trail).find(withClass('measure'))[0] ?? null, toggle = new Set(row ? row.find(tag('button')) : []);
  same(problems, at, 'the buttons of the trail', $(fx.trail).find(tag('button')).filter((b) => !toggle.has(b)).map(text), view.crumbs.length ? [`← ${fx.root}`, ...view.crumbs.slice(0, -1)] : []);
  same(problems, at, 'the measure toggle', readMeasure(fx), measureFor(fx === page.mainFlow ? view.program : null, narrow));
  const drawn = svg.find(withClass('item')), nodes = [...view.L.map((n) => [n, false]), ...view.R.map((n) => [n, true])];
  if (drawn.length !== nodes.length) { problems.push(`${at}: ${drawn.length} branches are drawn, the view has ${nodes.length}`); return 1; }
  nodes.forEach(([n, right], i) => {
    const g = drawn[i], p = printed(view, n), opens = right && Boolean(n.kids), here = `${at} / ${n.label}`;
    const number = g.find((el) => el.cls.split(' ').includes('num'))[0];
    same(problems, here, 'the number', text(number), p.text);
    const sub = g.find(withClass('sub'))[0];
    if (sub) same(problems, here, 'the line under the number', text(sub), p.shareText);
    same(problems, here, 'the label read to a screen reader', g.attrs['aria-label'], `${n.label}: ${p.text}${p.shareText ? `, ${p.shareText}` : ''}${opens ? '. Press Enter to look inside, I for the source.' : ''}`);
    const name = g.find(withClass('name'))[0].children.filter((c) => c instanceof Text).map(text).join('').replace(/\s+$/, '').replace(/ ›$/, '').replace(/…$/, '');
    if (!n.short.startsWith(name.trimEnd())) problems.push(`${here}: the branch is named “${name}”`);
    // The tooltip: name, amount and share, and what a click does. Nothing else, and never a missing value as a word.
    g.fire('pointermove', { clientX: 200, clientY: 200 });
    same(problems, here, 'the tooltip', readTip(), [n.label, p.shareText ? `${p.text} · ${p.shareText}` : p.text, ...(opens ? ['Click to look inside · click the number for its source'] : n.isParent ? ['Click to go back up'] : [])]);
    g.fire('pointerleave');
    same(problems, here, 'the tooltip once the pointer has left', readTip(), null);
    // The pop-up behind the number: the amount with its sign, then the chips, the list, the source and the request.
    page.closeSheet();
    number.fire('click');
    same(problems, here, 'the pop-up', readSheet(), sheetFor({ label: n.label, value: p.sheet, share: p.shareText ? p.share : null, shareText: p.shareText, ch: n.ch, desc: n.desc, list: n.list, src: n.src, req: n.req, reqNote: n.reqNote, conv: main ? nodeConv(view, p.sheet, main.year, main.detail, main.mode, main.P) : null }));
    page.closeSheet();
  });
  for (const bad of [...slips(svg), ...slips($(fx.trail))]) problems.push(`${at}: the page prints “${bad}”`);
  let levels = 1;
  if (deep) for (const n of view.R) if (n.kids) levels += checkFlow(fx, top, where, problems, [...path, n.id]);
  fx.path = [];
  return levels;
}
/** The measure toggle in a trail as a reader finds it: each button (its measure, words, whether pressed, whether it can be pressed, its words for a screen reader), and the sentence beside it. */
function readMeasure(fx) {
  const row = $(fx.trail).find(withClass('measure'))[0];
  if (!row) return null;
  return { id: row.attrs.id, buttons: row.find(tag('button')).map((b) => [b.attrs['data-measure'], text(b), b.attrs['aria-pressed'], 'disabled' in b.attrs, b.attrs['aria-label']]), why: text(row.find(withClass('why'))[0] ?? null) };
}
/** What the toggle must show for a view's `program` (null: no toggle): both measures, the one drawn pressed, one the year or purpose lacks disabled with its sentence; shorter words on a phone. */
const measureFor = (p, narrow) => (p ? { id: 'measure', buttons: MEASURES.map((m) => [m, MEASURE_WORDS[m][narrow ? 1 : 0], String(p.measure === m), !p[m].on, MEASURE_WORDS[m][2]]), why: MEASURES.map((m) => p[m].why).filter(Boolean).join(' ') || null } : null);
/**
 * The way the page shows amounts now (`page.state.show`), with what the views give for the year on show in that way:
 * its headline numbers, the note over the main diagram, and the chart of the gap. The perspective data is the page's own.
 */
function inMode(fy = page.state.fy) {
  const year = file(`fiscal-years/${fy}.json`), info = index.fiscal_years.find((y) => y.fiscal_year === fy), mode = page.state.show, P = page.persp.P;
  const kpis = kpisIn(headline(year, debtBefore(fy)), year, mode, P);
  return { year, detail: info.detail_file ? file(info.detail_file) : null, mode, P, kpis, note: modeNote(mode, year, P, kpis), trend: historyModel(index, page.hist.H, year, mode, P, page.state.range, page.proj.Pr) };
}
/** What the charts of the debt and of interest are handed for CBO's projections: the page's projections.json and the newest finished year. */
const cboOf = () => (page.proj.Pr ? { Pr: page.proj.Pr, after: lastFinished(index) } : null);

// ---- 1. A render that has been overtaken ----------------------------------------------------------
// These come first: a file can only be made to arrive late the first time the page asks for it.

const defaultYear = index.default_fiscal_year;
/**
 * Everything on the page, element by element. A branch slides to its place from where the last diagram had it, and
 * that sum leaves a different last digit depending on where it started, so positions are compared to six decimals.
 */
// Every decimal is rounded the same way, so float noise (123.99999999999999 against an exact 124) prints alike.
const snapshot = () => [...byId].map(([id, el]) => `#${id} ${print(el).replace(/\d+\.\d+/g, (n) => String(Number(Number(n).toFixed(6))))}`);
const firstDifference = (a, b) => { const i = a.findIndex((line, k) => line !== b[k]); if (i < 0) return null; let j = 0; while (a[i][j] === b[i][j]) j++; return `${a[i].slice(0, a[i].indexOf(' '))}: …${a[i].slice(Math.max(0, j - 80), j + 120)}… should be …${b[i].slice(Math.max(0, j - 80), j + 120)}…`; };
/**
 * The reader asks for one page (`older`), and while the file ending `slow` is still on its way asks for
 * another (`newer`). Returns the page as it ends up, and the page as `newer` alone draws it.
 */
async function overtake(slow, older, newer) {
  assert.ok(unasked(slow), `${slow} has been loaded already, so it cannot be made to arrive late`);
  delays.set(slow, 60);
  Object.assign(page.state, older.state ?? {}); if ('place' in older) page.stateView.name = older.place;
  const first = page.render();
  await turn(); // the older render is now waiting for its file
  assert.ok(!unasked(slow), `the page did not ask for ${slow}`);
  Object.assign(page.state, newer.state ?? {}); if ('place' in newer) page.stateView.name = newer.place;
  const second = page.render();
  await Promise.all([first, second]);
  delays.delete(slow);
  const raced = snapshot();
  await page.render();
  return { raced, alone: snapshot() };
}
// Years the page has not shown yet, to be the page the reader leaves, and a state to look at: the first one in the file that the map has an outline for.
const spare = awardYears.filter((fy) => fy !== defaultYear);
const outlineId = (name) => ATLAS.find(([, n]) => placeKey(n) === placeKey(name))?.[0];
const countyRows = (fy, id) => Object.entries(file(`counties/${fy}.json`).counties).filter(([key]) => key.startsWith(id)).map(([key, c]) => ({ key, ...c }));
const planOf = (st, fy) => (outlineId(st.name) ? countyPlan(st, fy, countyRows(fy, outlineId(st.name))) : null);
const someState = file(`states/${defaultYear}.json`).states.find((st) => planOf(st, defaultYear) === 'map');
// Every state and year whose counties the page shows as a list, not a map: the list is drawn without waiting for outlines.
const listed = awardYears.flatMap((fy) => file(`states/${fy}.json`).states.filter((st) => planOf(st, fy) === 'list').map((st) => ({ fy, st })));
const unasked = (path) => !requested.some((url) => url.endsWith(path));

test('the page as it loads: the default year, with its title, headline numbers and map', async () => {
  const year = file(`fiscal-years/${defaultYear}.json`);
  assert.equal(page.state.fy, defaultYear);
  assert.match(text($('title')), new RegExp(`^Where \\$[\\d.]+ (trillion|billion) went${defaultYear}`));
  assert.equal($('kpis').children.length, 3);
  assert.ok($('mapstage').find(withClass('state')).length >= ATLAS.length, 'the national map is drawn');
  // The browser now draws the page for the first time. The map is there in its colours: no area fades in from black.
  assert.deepEqual(paint($('mapstage')).map((el) => el.attrs['aria-label']), [], 'areas of the national map fade in when the page loads');
  assert.equal(text($('years').children.find((b) => b.attrs['aria-current'])), year.complete ? String(defaultYear) : `${defaultYear} so far`);
  assert.deepEqual(document.body.children.map(text), [], 'no error message was put on the page');
});

test('a slow answer never lands on a newer page: the year file', async () => {
  const gone = years.find((fy) => unasked(`fiscal-years/${fy}.json`));
  const { raced, alone } = await overtake(`fiscal-years/${gone}.json`, { state: { fy: gone } }, { state: { fy: defaultYear } });
  assert.equal(firstDifference(raced, alone), null, `after asking for ${gone} and then ${defaultYear}, the page is not the page for ${defaultYear}`);
  assert.match(text($('title')), new RegExp(`went${defaultYear}`));
});

test('a slow answer never lands on a newer page: county outlines that arrive after the reader has moved to a state shown as a list', async (t) => {
  // The county outlines are loaded once, the first time a county map is wanted. So this is the first test to open a state's page.
  // A state whose counties are shown as a list draws nothing from the outlines. If the saved data has one, the reader
  // goes from a state whose county map is still waiting for its outlines to that list, and the list must stay.
  const to = listed.at(-1);
  if (!to) return t.skip('no state in the saved data is shown as a list');
  const mapped = file(`states/${to.fy}.json`).states.find((st) => st.name === someState.name);
  const { raced, alone } = await overtake('/counties-albers-10m.json', { state: { fy: to.fy }, place: mapped.name }, { state: { fy: to.fy }, place: to.st.name });
  assert.equal(firstDifference(raced, alone), null, `after asking for ${mapped.name} and then ${to.st.name}, ${to.st.name}'s list is not what the page shows`);
  assert.equal($('countystage').find(tag('svg')).length, 0, 'a map was put where the list belongs');
  assert.ok($('countystage').find(withClass('bar')).length > 0, 'the list is on the page');
});

test('a slow answer never lands on a newer page: the state totals behind the map, and nothing more is fetched for the year left behind', async () => {
  const gone = spare.find((fy) => unasked(`states/${fy}.json`));
  const { raced, alone } = await overtake(`states/${gone}.json`, { state: { fy: gone }, place: someState.name }, { state: { fy: defaultYear }, place: someState.name });
  assert.equal(firstDifference(raced, alone), null, `after asking for ${gone} and then ${defaultYear}, the map or the state page is not the one for ${defaultYear}`);
  // The older render had drawn its own title before its state totals arrived. It must stop there: it has no reason to fetch the state's programs or counties for a year the reader has left.
  for (const part of ['state-detail', 'counties']) assert.ok(unasked(`${part}/${gone}.json`), `the overtaken render went on to fetch ${part}/${gone}.json`);
});

test('a slow answer never lands on a newer page: a state\'s programs and contracts', async () => {
  const gone = spare.find((fy) => unasked(`state-detail/${fy}.json`));
  const { raced, alone } = await overtake(`state-detail/${gone}.json`, { state: { fy: gone }, place: someState.name }, { state: { fy: defaultYear }, place: someState.name });
  assert.equal(firstDifference(raced, alone), null, `after asking for ${someState.name} in ${gone} and then in ${defaultYear}, the state page is not the one for ${defaultYear}`);
  assert.match(text($('st-cap')), new RegExp(`${someState.name}, ${defaultYear}`));
});

test('a slow answer never lands on a newer page: a state\'s county figures', async () => {
  // A list is drawn as soon as the county figures arrive, so the page left behind is a state shown as a list where the
  // saved data has one whose figures have not been asked for yet. Otherwise it is a state shown as a map.
  const from = listed.find(({ fy }) => fy !== defaultYear && unasked(`counties/${fy}.json`)) ?? { fy: spare.find((fy) => unasked(`counties/${fy}.json`)), st: someState };
  const { raced, alone } = await overtake(`counties/${from.fy}.json`, { state: { fy: from.fy }, place: from.st.name }, { state: { fy: defaultYear }, place: from.st.name });
  assert.equal(firstDifference(raced, alone), null, `after asking for ${from.st.name} in ${from.fy} and then in ${defaultYear}, the county map, list or note is not the one for ${defaultYear}`);
});

// ---- 2. The federal diagrams, as the page prints them ----------------------------------------------

/** Total debt at the end of the year before, as the page hands it to the views. */
const debtBefore = (fy) => { const last = index.fiscal_years.find((y) => y.fiscal_year === fy - 1); return last ? { value: last.debt, date: last.debt_date } : null; };
/** The federal diagram of one year, built from the saved files: the year, its programs and recipients where they are saved, and last year's debt. */
/**
 * The federal diagram of one year, built from the saved files: the year, its programs and recipients and OMB's accounts where
 * they are saved, and last year's debt. Inside a purpose it opens on `measure` where the year has it (the page's own choice by default).
 */
const federal = (fy, group, measure = page.state.measure) => {
  const info = index.fiscal_years.find((y) => y.fiscal_year === fy);
  return () => topView(file(`fiscal-years/${fy}.json`), info.detail_file ? file(info.detail_file) : null, group, debtBefore(fy), programOf(index, fy, info.accounts_file ? file(info.accounts_file) : null, measure));
};
const finished = index.fiscal_years.filter((y) => y.complete);
/** How many years the line of money out is drawn through, as the view gives them: the chart's own, then CBO's projected years. */
const outDrawn = () => inMode().trend.points.filter((p) => p.outlays !== null).length;
const projectedDrawn = () => { const T = inMode().trend; return T.points.filter((p, i) => p.outlays !== null && T.projected(i)).length; };

/**
 * The two lines of the chart of the gap as drawn, money out and money in: for each, the place of every finished year's
 * point drawn, oldest first. A line with a year that has no value is drawn in pieces; `pieces` says how many.
 */
function chartLines() {
  const pts = (path) => [...path.attrs.d.matchAll(/[ML]([\d.]+),([\d.]+)/g)].map(([, x, y]) => ({ x: Number(x), y: Number(y) }));
  // A line is drawn in runs, and a projection is a run of its own (dashed) that starts at the point the run before ends on: that point is one year, counted once.
  const points = (paths) => paths.reduce((all, path) => { const q = pts(path); if (all.length && q.length && all.at(-1).x === q[0].x && all.at(-1).y === q[0].y) q.shift(); return all.concat(q); }, []);
  const lines = $('trend').find((el) => el.tag === 'path' && el.attrs.fill === 'none');
  // Money out is drawn in the colour of borrowing, as the headline number "Borrowed" is; money in is the other line.
  const borrow = THEME[document.documentElement.dataset.theme]['--borrow'], out = lines.filter((el) => el.attrs.stroke === borrow), into = lines.filter((el) => el.attrs.stroke !== borrow);
  const solid = (path) => !('stroke-dasharray' in path.attrs);
  const runs = (paths) => paths.map((path) => ({ dashed: !solid(path), faint: path.attrs['stroke-opacity'] ?? null, points: pts(path) }));
  return { out: points(out), in: points(into), pieces: [out.filter(solid).length, into.filter(solid).length], runs: { out: runs(out), in: runs(into) } };
}
/** The year a tooltip of the chart of the gap is for: the start of its first line, or of its second for a projected year (whose first line says what it is). */
const tipYear = (tip) => (/^CBO projection \(/.test(tip?.[0] ?? '') ? tip[1] : tip?.[0])?.split(':')[0];
// Node cannot measure text. In Chrome on macOS the ten characters of "Out $7.40T" are 84.3 pixels wide at the size the
// stylesheet gives them, 0.56 of the font size each (2 December 2026). Other system fonts are wider, so a label is
// allowed 0.63 of the font size for each character.
const LABEL_SIZE = Number(/#trend \.big \{[^}]*font-size: (\d+)px/.exec(css)[1]), widthOf = (words) => words.length * 0.63 * LABEL_SIZE;
const YEAR_SIZE = Number(/#trend text \{[^}]*font-size: (\d+)px/.exec(css)[1]), yearWidth = (words) => words.length * 0.63 * YEAR_SIZE;

/**
 * The chart of the gap, as drawn at the width of the screen: its two lines, the labels at their ends, the years under
 * it, and what pointing at it gives, in the way the page shows amounts (web/perspective.js trendIn). Everything is read
 * from the chart itself, so the test does not repeat its layout. After the newest finished year, where the view has CBO's
 * projection: its years dashed and fainter (and the step into them, and nothing else), on a band of its own that starts
 * between the newest finished year and the first projected one, and a click on a projected year opens its pop-up.
 */
function checkChart(where, problems, fy = page.state.fy) {
  const chart = $('trend'), hit = chart.children.at(-1), lines = chartLines(), T = inMode(fy).trend;
  const wide = Number(chart.attrs.viewBox.split(' ')[2]);
  const projected = (i) => Boolean(T.projected?.(i));
  // Each line has a point for every year drawn on it: money in can stop before money out where CBO gives fewer shares of GDP.
  const drawnOf = (key) => T.rows.map((row, i) => ({ row, p: T.points[i], i })).filter((x) => x.p[key] !== null);
  const drawn = { out: drawnOf('outlays'), in: drawnOf('receipts') };
  for (const [name, key] of [['out', 'outlays'], ['in', 'receipts']]) {
    const line = lines[name], d = drawn[name];
    if (line.length !== d.length) { problems.push(`${where}: the line of money ${name} has ${line.length} points for ${d.length} years drawn`); return; }
    line.forEach((p, i) => { if (i && p.x <= line[i - 1].x) problems.push(`${where}: on the line of money ${name}, ${d[i].row.fiscal_year} is not to the right of the year before`); });
    const byAmount = d.map((x, i) => [x.p[key], line[i].y, x.row.fiscal_year]).sort((a, b) => a[0] - b[0]);
    byAmount.forEach(([, y, year], i) => { if (i && y > byAmount[i - 1][1]) problems.push(`${where}: on the line of money ${name}, ${year} is drawn lower than ${byAmount[i - 1][2]}, which was less`); });
    // Dashed and fainter exactly over the projected years and the step into them: a stretch between two neighbouring years drawn is dashed when either is projected.
    const xs = new Map(d.map((x, k) => [line[k].x, x.i]));
    for (const run of lines.runs[name]) {
      const at = run.points.map((p) => xs.get(p.x));
      at.slice(1).forEach((i, k) => {
        const want = projected(i) || projected(at[k]);
        if (run.dashed !== want) problems.push(`${where}: on the line of money ${name}, ${T.rows[at[k]]?.fiscal_year} to ${T.rows[i]?.fiscal_year} is ${run.dashed ? '' : 'not '}dashed`);
      });
      if (run.dashed && run.faint !== '0.6') problems.push(`${where}: a dashed run of money ${name} is not fainter`);
    }
  }
  // Paths are drawn to a tenth of a pixel: where the gap is less than that on the chart's scale, the two points may meet.
  const plotBox = chart.find((el) => el.tag === 'line' && el.attrs.stroke === 'var(--faint)' && !withClass('seam')(el))[0];
  const top = Math.max(...T.points.flatMap((x) => [x.outlays, x.receipts]).filter((v) => typeof v === 'number')) * 1.08, tall = Number(plotBox.attrs.y2) - Number(plotBox.attrs.y1);
  const both = drawn.out.filter((x) => x.p.receipts !== null);
  both.forEach(({ row, p, i }) => {
    const o = lines.out[drawn.out.findIndex((x) => x.i === i)], n = lines.in[drawn.in.findIndex((x) => x.i === i)];
    // The two lines share one scale and one place for each year: the line of money out is the higher one in a year with a gap.
    const fine = (Math.abs(p.outlays - p.receipts) / top) * tall < 0.1 && o.y === n.y;
    if (o.x !== n.x || (!fine && (o.y < n.y) !== (p.outlays > p.receipts))) problems.push(`${where}: in ${row.fiscal_year} the two lines do not show ${money(row.outlays)} out against ${money(row.receipts)} in`);
  });
  // Pointing at a year gives that year's money in and out and its gap, as shown, and how total debt moved or what they were converted with; a projected year says first what it is.
  drawn.out.forEach(({ row, i }, k) => {
    hit.fire('pointermove', { clientX: lines.out[k].x, clientY: 100 });
    same(problems, `${where} / chart at ${row.fiscal_year}`, 'the tooltip', readTip(), T.tip(i).filter((x) => x !== null && x !== undefined));
    if (projected(i) && !(/^CBO projection \(/.test(readTip()?.[0]) && readTip()?.[0].includes('not money spent'))) problems.push(`${where}: the tooltip of ${row.fiscal_year}, projected, does not begin by saying it is CBO's projection, not money spent`);
  });
  // The year on show is marked by a dashed line across its gap, from its point on one line to its point on the other. A year in progress is not on the chart and has no mark.
  const marks = chart.find((el) => el.tag === 'line' && 'stroke-dasharray' in el.attrs).map((el) => ['x1', 'x2', 'y1', 'y2'].map((k) => Number(Number(el.attrs[k]).toFixed(1)))), on = drawn.out.findIndex((x) => x.row.fiscal_year === fy && !projected(x.i));
  same(problems, where, `the mark of the year on show, ${fy}`, marks, on < 0 ? [] : [[lines.out[on].x, lines.out[on].x, lines.out[on].y, lines.in[drawn.in.findIndex((x) => x.i === drawn.out[on].i)].y]]);
  // The years under the chart: each stands under its own year's point, so pointing at the chart above it gives that year. The newest year drawn has one.
  const yearLabels = chart.find((el) => el.tag === 'text' && !withClass('big')(el) && !withClass('unit')(el) && !withClass('seam')(el));
  for (const label of yearLabels) {
    hit.fire('pointermove', { clientX: Number(label.attrs.x), clientY: 100 });
    same(problems, `${where} / chart`, `the year the chart gives above the label “${text(label)}”`, tipYear(readTip()), text(label));
  }
  if (!yearLabels.some((label) => text(label) === String(T.rows.at(-1).fiscal_year))) problems.push(`${where}: the newest year drawn, ${T.rows.at(-1).fiscal_year}, has no label under the chart`);
  // The years under the chart are centred on their points and never overlap one another.
  const placed = yearLabels.map((label) => [Number(label.attrs.x), text(label)]).sort((a, b) => a[0] - b[0]);
  placed.forEach(([x, words], i) => { if (i && x - placed[i - 1][0] < yearWidth(words) / 2 + yearWidth(placed[i - 1][1]) / 2 + 4) problems.push(`${where}: the year labels “${placed[i - 1][1]}” and “${words}” overlap`); });
  // Every point lies inside the plot: across the chart, and between the top and the bottom of the line that follows the pointer.
  const plot = plotBox;
  for (const [name, line] of [['out', lines.out], ['in', lines.in]]) line.forEach((p, i) => { if (!(p.x >= 0 && p.x <= wide && p.y >= Number(plot.attrs.y1) && p.y <= Number(plot.attrs.y2))) problems.push(`${where}: the point of money ${name} in ${drawn[name][i].row.fiscal_year} is outside the plot`); });
  checkSeams(chart, T.seams, drawn.out.map((d, k) => [d.row.fiscal_year, lines.out[k].x]), Number(plot.attrs.y1), where, problems);
  // The band behind CBO's years: from between the newest finished year and the first projected one to the end of the plot, its whole height. None without a projection.
  const bands = chart.find((el) => el.tag === 'rect' && withClass('band')(el)), first = T.rows.findIndex((r, i) => projected(i));
  if (bands.length !== (first > 0 ? 1 : 0)) problems.push(`${where}: ${bands.length} bands behind a projection are drawn`);
  else if (first > 0) {
    const b = bands[0], x = Number(b.attrs.x), xOf = (i) => lines.out[drawn.out.findIndex((d) => d.i === i)]?.x;
    const [a, c] = [xOf(first - 1), xOf(first)], end = lines.out.at(-1).x;
    if (!(a < x && x < c)) problems.push(`${where}: the band starts at ${x}, not between ${T.rows[first - 1].fiscal_year} and ${T.rows[first].fiscal_year} (${a}, ${c})`);
    if (Math.abs(x + Number(b.attrs.width) - end) > 0.05 || Math.abs(Number(b.attrs.y) - Number(plot.attrs.y1)) > 1e-9 || Math.abs(Number(b.attrs.y) + Number(b.attrs.height) - Number(plot.attrs.y2)) > 1e-9) problems.push(`${where}: the band does not cover the plot to ${T.rows.at(-1).fiscal_year}`);
  }
  hit.fire('pointerleave');
  same(problems, where, 'the tooltip once the pointer has left the chart', readTip(), null);
  // A click on a projected year opens its pop-up, which begins by saying what it is. The first and the last are tried.
  const proj = drawn.out.filter((d) => projected(d.i));
  for (const d of [proj[0], proj.at(-1)].filter(Boolean)) {
    page.closeSheet();
    hit.fire('click', { clientX: lines.out[drawn.out.indexOf(d)].x, clientY: 100 });
    same(problems, `${where} / click on ${d.row.fiscal_year}`, 'the pop-up', readSheet(), sheetFor(T.sheet(d.i)));
    if (!/^CBO projection \(.*not money spent/.test(readSheet().banner ?? '')) problems.push(`${where}: the pop-up of ${d.row.fiscal_year} does not begin by saying it is CBO's projection, not money spent`);
    page.closeSheet();
  }
  // At the right-hand end of each line: what its last year drawn paid out or took in, beside the end of that line, and all
  // of it on the page. In a converted mode, or at the end of CBO's projection, a second, smaller line says what it is.
  const ends = chart.find(withClass('big')), units = chart.find(withClass('unit'));
  same(problems, where, 'the labels at the end of the chart', [ends.map(text), units.map(text)], [[T.ends.out[0], T.ends.in[0]], [T.ends.out[1], T.ends.in[1]].filter(Boolean)]);
  const boxes = ends.map((label, i) => {
    const own = lines[i ? 'in' : 'out'].at(-1), other = lines[i ? 'out' : 'in'].at(-1), y = Number(label.attrs.y), x = Number(label.attrs.x);
    if (own.x === other.x && Math.abs(y - own.y) > Math.abs(y - other.y) && own.y !== other.y) problems.push(`${where}: the label “${text(label)}” is beside the end of the other line`);
    if (x < own.x || x > own.x + 12.1) problems.push(`${where}: the label “${text(label)}” does not start at the end of its line`);
    if (x + widthOf(text(label)) > wide) problems.push(`${where}: the label “${text(label)}” starts ${(wide - x).toFixed(1)} pixels from the right edge of a chart ${wide} wide, and needs about ${widthOf(text(label)).toFixed(1)}`);
    const unit = units.find((u) => Number(u.attrs.x) === x && Number(u.attrs.y) > y && Number(u.attrs.y) - y < 20) ?? null;
    if ([T.ends.out[1], T.ends.in[1]][i] && !unit) problems.push(`${where}: the words under “${text(label)}” are not under it`);
    if (unit && x + yearWidth(text(unit)) > wide) problems.push(`${where}: the words “${text(unit)}” run off the right edge`);
    return { x, right: x + Math.max(widthOf(text(label)), unit ? yearWidth(text(unit)) : 0), y, lines: unit ? 2 : 1, words: text(label) };
  });
  // Two labels whose words would meet across are far enough apart up and down not to sit on one another.
  if (boxes.length === 2) {
    const [a, b] = boxes;
    const need = Math.max(a.lines, b.lines) === 2 ? LABEL_SIZE + YEAR_SIZE + 4 : LABEL_SIZE + 3;
    if (a.x < b.right + 4 && b.x < a.right + 4 && Math.abs(a.y - b.y) < need) problems.push(`${where}: the labels “${a.words}” and “${b.words}” are ${Math.abs(a.y - b.y).toFixed(1)} pixels apart`);
  }
}

/**
 * Where a chart marks a change of source (`seams`, from the view): a hairline between the two years' points (`xs`, [fiscal
 * year, x] of each year drawn), and the words for each side, shorter on a narrow chart. Each word is on the chart, over the
 * plot (above `top`), and none sits on another.
 */
function checkSeams(chart, seams, xs, top, where, problems) {
  const wide = Number(chart.attrs.viewBox.split(' ')[2]), size = Number(new RegExp(`${chart.tag === 'svg' && withClass('sincechart')(chart) ? '\\.sincechart' : '#trend'} text \\{[^}]*font-size: (\\d+)px`).exec(css)[1]);
  const lines = chart.find((el) => el.tag === 'line' && withClass('seam')(el)), words = chart.find((el) => el.tag === 'text' && withClass('seam')(el));
  same(problems, where, 'how many changes of source are marked', lines.length, seams.length);
  // The longer words where both fit on the chart beside the hairline, else the shorter ones that fit.
  const fits = (x, w, side) => !w || (side < 0 ? x - 5 - w.length * 0.63 * size >= 0 : x + 5 + w.length * 0.63 * size <= wide);
  const want = [];
  seams.forEach((sm, k) => {
    const x = Number(lines[k]?.attrs.x1), [a, b] = sm.at.map((fy) => xs.find(([y]) => y === fy)?.[1]);
    if (a !== undefined && b !== undefined && !(a < x && x < b)) problems.push(`${where}: the hairline between ${sm.at.join(' and ')} is at ${x}, not between their points (${a}, ${b})`);
    if (lines[k] && lines[k].attrs.stroke !== 'var(--faint)') problems.push(`${where}: the hairline between ${sm.at.join(' and ')} is not faint`);
    const words = fits(x, sm.left, -1) && fits(x, sm.right, 1) ? [sm.left, sm.right] : sm.short.map((w, j) => (fits(x, w, j ? 1 : -1) ? w : null));
    // Each side that has words is named: one side alone would leave the other unexplained.
    words.forEach((w, j) => { if (!w && (j ? sm.right : sm.left)) problems.push(`${where}: the change between ${sm.at.join(' and ')} has no words on its ${j ? 'right' : 'left'}`); });
    want.push(...words.filter(Boolean));
  });
  same(problems, where, 'the words at the changes of source', words.map(text), want);
  const boxes = words.map((t) => { const w = text(t).length * 0.63 * size, x = Number(t.attrs.x), left = t.attrs['text-anchor'] === 'end' ? x - w : x; return { left, right: left + w, y: Number(t.attrs.y), words: text(t) }; });
  for (const bx of boxes) {
    if (bx.left < 0 || bx.right > wide) problems.push(`${where}: “${bx.words}” runs off a chart ${wide} wide (${bx.left.toFixed(1)} to ${bx.right.toFixed(1)})`);
    if (bx.y > top) problems.push(`${where}: “${bx.words}” is inside the plot`);
  }
  // A line of text is about 1.2 times its size high in Chrome (a 13-pixel line, 15.5): rows closer than that touch.
  boxes.forEach((p, i) => boxes.slice(i + 1).forEach((q) => { if (Math.abs(p.y - q.y) < size * 1.2 && p.left < q.right + 4 && q.left < p.right + 4) problems.push(`${where}: “${p.words}” and “${q.words}” overlap`); }));
}

/** The top of the page for the year on show: title, headline numbers and their pop-ups, the year buttons, and the chart of the gap. */
function checkTop(year, where, problems) {
  const fy = year.fiscal_year, spent = year.figures['outlays.total'].value;
  // The title is the amount in the middle of the diagram, with its unit written out.
  same(problems, where, 'the title', $('title').children.map(text), [`Where ${money(spent).replace('T', ' trillion').replace('B', ' billion')} went`, '', `${fy}${year.complete ? '' : ', so far'}`]);
  // In the way the page shows amounts: converted, with what they are in on a line under each, or in dollars.
  const M = inMode(fy), kpis = M.kpis;
  same(problems, where, 'the headline numbers', $('kpis').children.map((b) => b.children.map(text)), kpis.map((k) => [k.label, ...(k.when ? [k.when] : []), k.text, ...(k.unit ? [k.unit] : [])]));
  $('kpis').children.forEach((button, i) => {
    button.fire('click');
    same(problems, `${where} / ${kpis[i].label}`, 'the pop-up', readSheet(), sheetFor({ ...kpis[i].sheet, conv: kpis[i].conv }));
    page.closeSheet();
  });
  same(problems, where, 'the year buttons', $('years').children.map((b) => [text(b), b.attrs['aria-current'] ?? null]), index.fiscal_years.map((y) => [y.complete ? String(y.fiscal_year) : `${y.fiscal_year} so far`, y.fiscal_year === fy ? 'true' : null]));
  same(problems, where, 'the sentence over the chart of the gap', text($('timecap')), M.trend.caption);
  checkChart(where, problems, fy);
  for (const id of ['title', 'kpis', 'years', 'trend', 'timecap']) for (const bad of slips($(id))) problems.push(`${where}: #${id} prints “${bad}”`);
}

test('every federal diagram, in every year and both groupings, and inside a purpose in both measures: the page prints the heading, numbers, tooltips and pop-ups the view gives, at every level', async () => {
  const problems = [];
  let levels = 0;
  try {
    for (const fy of years) for (const group of ['purpose', 'agency']) {
      page.state.measure = 'paid';
      await show({ fy, group });
      checkTop(file(`fiscal-years/${fy}.json`), `${fy} by ${group}`, problems);
      const n = checkFlow(page.mainFlow, federal(fy, group), `${fy} by ${group}`, problems);
      assert.ok(n >= 1 + (group === 'agency' ? 1 : 0), `${fy} by ${group}: only ${n} levels were drawn`);
      levels += n;
    }
    // Money committed, in each year that has both measures: with one measure only, a purpose opens on it whatever is chosen, and that was walked above.
    for (const fy of index.fiscal_years.filter((y) => y.detail_file && y.accounts_file).map((y) => y.fiscal_year)) {
      page.state.measure = 'committed';
      await show({ fy, group: 'purpose' });
      levels += checkFlow(page.mainFlow, federal(fy, 'purpose'), `${fy} by purpose, committed`, problems);
    }
  } finally { page.state.measure = 'paid'; await show({ fy: defaultYear, group: 'purpose' }); }
  assert.ok(levels > years.length * 2, 'no level below the top was reached');
  none(problems, 'the page does not print what the view gives');
});

test('in every way of showing amounts and every year: the headline numbers and their pop-ups, the note over the diagram, the pop-ups of its branches, the chart of the gap and its sentence, the sections that stay in dollars, and the footer; "of every $100" does not change', async () => {
  const problems = [];
  // The saved perspective data, or a made-up one where none is saved, so the page is always checked converting.
  const run = async () => {
    const modes = ['share', 'real', 'per_person'].filter((m) => page.persp.on[m]);
    assert.ok(modes.length, 'no way of showing amounts other than dollars converts anything');
    const shares = () => $('flow').find(withClass('item')).map((g) => [g.attrs['aria-label'], text(g.find(withClass('sub'))[0] ?? null)]);
    for (const fy of years) {
      page.state.show = 'dollars';
      await show({ fy, group: 'purpose' });
      const inDollars = shares();
      for (const id of ['debt', 'interest', 'trust-funds']) if ($(`${id}-body`).find(withClass('kept')).length) problems.push(`${fy}: #${id} says it stays in dollars in dollars`);
      for (const mode of modes) {
        page.state.show = mode;
        await show({ fy, group: 'purpose' });
        const where = `${fy} ${mode}`, year = file(`fiscal-years/${fy}.json`);
        checkTop(year, where, problems);
        // The diagram stays in dollars: its top level is the view's, every pop-up gives the amount converted, and the shares do not move.
        checkFlow(page.mainFlow, federal(fy, 'purpose'), where, problems, [], false);
        same(problems, where, 'the branches and their shares', shares(), inDollars);
        // The sections that stay in dollars say so at their top.
        const charted = { debt: Boolean(debtChartModel(page.hist.H, year, mode, page.persp.P, cboOf())), interest: Boolean(interestChartModel(page.hist.H, year, mode, page.persp.P, cboOf())) };
        for (const id of ['debt', 'interest', 'trust-funds']) if (!$(id).hidden) same(problems, where, `the first line of #${id}`, text($(`${id}-body`).find(withClass('kept'))[0] ?? null), dollarsOnly(id, mode, { chart: charted[id] ?? false }));
        // The charts since 1940 at the end of the debt and interest sections follow the switch.
        for (const [id, make] of [['debt', debtChartModel], ['interest', interestChartModel]]) if (!$(id).hidden) await checkSince($(`${id}-body`), make(page.hist.H, year, mode, page.persp.P, cboOf()), `${where} #${id}`, problems);
        // The outlook: CBO's own shares of GDP, or in dollars where CBO publishes none, and the line that says which.
        await checkOutlook(fy, `${where} #outlook`, problems, { sheets: false });
        // The footer names the source the amounts are converted with.
        const footer = text($('footer'));
        for (const [m, name] of [['share', 'Bureau of Economic Analysis'], ['real', 'Bureau of Labor Statistics'], ['per_person', 'population estimates']]) if (footer.includes(name) !== (m === mode)) problems.push(`${where}: the footer ${footer.includes(name) ? 'names' : 'does not name'} ${name}`);
        if (!/ Amounts are in dollars of each year unless Show amounts as says otherwise\. /.test(footer)) problems.push(`${where}: the footer says ${footer}`);
      }
    }
    // Every level of the default year, in both groupings, in one way of showing amounts.
    page.state.show = modes[0];
    for (const group of ['purpose', 'agency']) { await show({ fy: defaultYear, group }); checkFlow(page.mainFlow, federal(defaultYear, group), `${defaultYear} by ${group} ${modes[0]}`, problems); }
    // Inside each purpose of the newest year with OMB's accounts, in money paid out: OMB's pop-ups give the amount converted too.
    const paidYear = Math.max(...index.fiscal_years.filter((y) => y.accounts_file).map((y) => y.fiscal_year));
    if (Number.isFinite(paidYear)) {
      page.state.measure = 'paid';
      await show({ fy: paidYear, group: 'purpose' });
      for (const n of resolve({ top: page.mainFlow.top, path: [] }).R.filter((x) => x.kids && x.id !== 'flow.other_functions')) checkFlow(page.mainFlow, federal(paidYear, 'purpose', 'paid'), `${paidYear} paid out ${modes[0]}`, problems, [n.id], false);
    }
  };
  try {
    if (fileOf(index, 'perspective')) await run();
    else await withPerspective(madeUpPerspective(), run);
  } finally { page.state.show = 'dollars'; await show({ fy: defaultYear, group: 'purpose' }); }
  none(problems, 'the page does not show amounts as the switch says');
});

test('made-up diagram: the heading is the published amount, not the height of the bars, and an amount below zero keeps its sign in the pop-up', () => {
  // Each side is drawn to 1,100; the amount the diagram breaks down is 1,000. One branch is below zero and drawn at its smallest size.
  const node = (id, label, value, more = {}) => ({ id, label, short: label, value, color: '#888888', desc: `About ${label}.`, src: [`Exactly ${value} · a made-up source`], ...more });
  const view = {
    L: [node('in', 'Money in', 1100)], R: [node('a', 'Agency A', 1100), node('rest', 'All other agencies', 0, { shown: -110, real: -110, list: [{ label: 'Agency 8', value: 5 }, { label: 'Agency 9', value: -115 }] })],
    total: 1100, base: 1000, centerValue: 1000, headL: 'Where it comes from', headR: 'Where it goes', crumbs: [], note: 'A note.', gaps: [], share: (x) => of100(x),
  };
  const real = page.mainFlow.top;
  try {
    page.mainFlow.top = () => view;
    const problems = [];
    checkFlow(page.mainFlow, () => view, 'made-up', problems);
    none(problems, 'the page does not print what the view gives');
    const flow = $('flow');
    assert.deepEqual(flow.find(withClass('ctotal')).map(text), ['$1,000']);
    // The branch below zero: its number, its tooltip and its pop-up all carry the minus sign.
    const branch = flow.find(withClass('item')).at(-1);
    assert.equal(text(branch.find((el) => el.cls.includes('num'))[0]), '−$110');
    branch.fire('pointermove');
    assert.deepEqual(readTip(), ['All other agencies', '−$110']);
    branch.fire('click'); // nothing to open and nowhere to go back to, so a click shows the source
    const sheet = readSheet();
    assert.deepEqual([sheet.open, sheet.label, sheet.amount, sheet.chips], [true, 'All other agencies', '−$110', []]);
    assert.deepEqual(sheet.bars, [['Agency 8', '$5'], ['Agency 9', '−$115']]);
    // The page's own openSheet and tip, called as the map and the headline numbers call them.
    page.openSheet({ label: 'Low County, Zed', color: '#3b8cff', value: -9297357.64, chips: ['−$10,139 per person', '#3 of 3 counties by total'], desc: 'A county.', src: ['Exactly −$9,297,357.64 · a made-up source'] });
    assert.deepEqual([readSheet().amount, readSheet().chips, readSheet().request], ['−$9.30M', ['−$10,139 per person', '#3 of 3 counties by total'], null]);
    page.tip({ clientX: 10, clientY: 10 }, 'Zed', '$1');
    assert.deepEqual(readTip(), ['Zed', '$1']);
    assert.deepEqual(slips($('tip')), []);
    // The × in the corner of a pop-up closes it.
    $('sheet').children.find(withClass('x')).fire('click');
    assert.equal(readSheet().open, false);
  } finally { page.mainFlow.top = real; }
});

test('made-up diagram three levels deep: each button of the trail goes back to the level it names, and the first one to the top', () => {
  const node = (id, label, value, inside) => ({ id, label, short: label, value, color: '#888888', desc: `About ${label}.`, src: [`Exactly ${value} · a made-up source`], ...(inside ? { kids: () => ({ head: 'What is inside', noun: 'lines', one: 'line', source: 'treasury', basis: ['a made-up source'], items: inside }) } : {}) });
  const view = {
    L: [node('in', 'Money in', 100)],
    R: [node('a', 'Agency A', 100, [node('b', 'Bureau B', 60, [node('c', 'Office C', 40, [node('d', 'Desk D', 30), node('e', 'Desk E', 10)]), node('f', 'Office F', 20)]), node('g', 'Bureau G', 40)])],
    total: 100, base: 100, centerValue: 100, headL: 'Where it comes from', headR: 'Where it goes', crumbs: [], note: null, gaps: [], share: (x) => of100(x),
  };
  const real = page.mainFlow.top, flow = $('flow'), trail = $('trail');
  const branch = (label) => flow.find(withClass('item')).find((g) => g.attrs['aria-label'].startsWith(`${label}:`));
  const button = (words) => trail.find(tag('button')).find((b) => text(b) === words);
  /** Where the reader is: the words of the trail, the name on the left of the diagram, and the amount in its heading. */
  const where = () => [trail.find((el) => el.tag === 'button' || withClass('here')(el)).map(text), flow.find(withClass('item'))[0].attrs['aria-label'].split(':')[0], flow.find(withClass('ctotal')).map(text)];
  const open = (...labels) => { for (const label of labels) branch(label).fire('click'); };
  try {
    page.mainFlow.top = () => view;
    page.mainFlow.path = [];
    page.drawFlow(page.mainFlow);
    assert.deepEqual(where(), [[], 'Money in', ['$100']]);
    // Pointing at a branch shows its tooltip. Opening the branch takes the tooltip away with the level it belonged to.
    branch('Agency A').fire('pointermove', { clientX: 5, clientY: 5 });
    assert.equal(readTip()?.[0], 'Agency A');
    open('Agency A');
    assert.equal(readTip(), null, 'the tooltip of the branch that was opened is still on the page');
    button('← All spending').fire('click');
    open('Agency A', 'Bureau B', 'Office C');
    assert.deepEqual(where(), [['← All spending', 'Agency A', 'Bureau B', 'Office C'], 'Office C', ['$40']]);
    // One level up, by the button that names it. A pop-up left open is closed on the way.
    branch('Desk D').fire('click');
    assert.equal(readSheet().open, true);
    button('Bureau B').fire('click');
    assert.deepEqual([where(), readSheet().open], [[['← All spending', 'Agency A', 'Bureau B'], 'Bureau B', ['$60']], false]);
    // Two levels up in one step.
    open('Office C');
    button('Agency A').fire('click');
    assert.deepEqual(where(), [['← All spending', 'Agency A'], 'Agency A', ['$100']]);
    // And from any depth the first button goes back to the top, where the trail has no buttons.
    for (const deeper of [[], ['Bureau B'], ['Bureau B', 'Office C']]) {
      open(...deeper);
      button('← All spending').fire('click');
      assert.deepEqual(where(), [[], 'Money in', ['$100']], `from ${1 + deeper.length} levels down`);
      open('Agency A');
    }
  } finally { page.mainFlow.top = real; page.mainFlow.path = []; page.drawFlow(page.mainFlow); }
});

test('the page\'s own controls: year, grouping, measure, opening a branch and going back, the keyboard, and a narrow screen', async () => {
  await show({ fy: defaultYear, group: 'purpose', mode: 'total' });
  const pressed = (name) => switches.filter((el) => name in el.dataset).map((el) => [el.dataset[name], el.attrs['aria-pressed']]);
  // Per person, from its button, and back to Total: the map and the sentence over it change measure, and the buttons say which is on.
  for (const mode of ['per_person', 'total']) {
    switches.find((el) => el.dataset.mode === mode).fire('click');
    await turn();
    assert.deepEqual(pressed('mode'), [['total', String(mode === 'total')], ['per_person', String(mode === 'per_person')]]);
    const rows = nationalRows(file(`states/${defaultYear}.json`)).filter((st) => outlineId(st.name)), problems = [];
    checkMap($('mapstage'), rows, [], mode, `after pressing ${mode}`, problems);
    none(problems, 'the map does not show the measure its button names');
    assert.ok(text($('landcap')).startsWith(mode === 'total' ? 'Federal money by state' : 'Federal money per resident'), text($('landcap')));
    // Per person, the map divides by the Census Bureau's estimates, and the footer names them.
    assert.equal(text($('footer')).includes('population estimates'), mode === 'per_person', `the footer with the map ${mode}`);
    // Pointing at a state gives its figure in the measure on show, and the tooltip goes when the pointer leaves.
    const pointed = rows.find((st) => typeof st[measure(mode)] === 'number'), shape = shapesOf($('mapstage')).get(pointed.name)[0];
    shape.fire('pointermove', { clientX: 300, clientY: 300 });
    assert.deepEqual(readTip(), [pointed.name, formatFor(mode)(pointed[measure(mode)])]);
    shape.fire('pointerleave');
    assert.equal(readTip(), null);
  }
  // A pop-up left open belongs to the page as it was. Each switch closes it: the measure, the year, the grouping.
  const leftOpen = () => { $('kpis').children[0].fire('click'); assert.equal(readSheet().open, true); };
  leftOpen();
  switches.find((el) => el.dataset.mode === 'total').fire('click');
  await turn();
  assert.equal(readSheet().open, false, 'a pop-up stayed open when the measure was changed');
  // Another year, from its button.
  const other = years.find((fy) => fy !== defaultYear);
  leftOpen();
  $('years').children[years.indexOf(other)].fire('click');
  await turn();
  assert.equal(readSheet().open, false, 'a pop-up stayed open when the year was changed');
  assert.equal(page.state.fy, other);
  assert.equal($('title').children.map(text).at(-1), `${other}${file(`fiscal-years/${other}.json`).complete ? '' : ', so far'}`);
  // By agency, from its button: the diagram is the agency view, and the button says so.
  leftOpen();
  switches.find((el) => el.dataset.group === 'agency').fire('click');
  await turn();
  assert.equal(readSheet().open, false, 'a pop-up stayed open when the grouping was changed');
  assert.equal(page.state.group, 'agency');
  assert.deepEqual(pressed('group'), [['purpose', 'false'], ['agency', 'true']]);
  const top = resolve({ top: page.mainFlow.top, path: [] });
  assert.deepEqual($('flow').find(withClass('item')).map((g) => g.attrs['aria-label'].split(':')[0]), [...top.L, ...top.R].map((n) => n.label));
  // A branch that opens: a click goes inside it, and a click on the node on the left comes back out.
  const opens = top.R.findIndex((n) => n.kids);
  $('flow').find(withClass('item'))[top.L.length + opens].fire('click');
  assert.deepEqual(page.mainFlow.path, [top.R[opens].id]);
  assert.deepEqual($('trail').find(withClass('here')).map(text), [top.R[opens].label]);
  const inside = resolve({ top: page.mainFlow.top, path: [...page.mainFlow.path] });
  assert.deepEqual($('flow').find(withClass('ctotal')).map(text), [money(inside.centerValue)]);
  // Enter or Space on a branch with nothing inside shows its source; I shows the source of any branch; Escape closes it.
  const leaf = inside.R.findIndex((n) => !n.kids);
  if (leaf >= 0) for (const key of ['Enter', ' ']) {
    $('flow').find(withClass('item'))[1 + leaf].fire('keydown', { key });
    assert.deepEqual([readSheet().open, readSheet().label], [true, inside.R[leaf].label]);
    for (const f of windowListeners.keydown) f({ key: 'Escape' });
    assert.equal(readSheet().open, false);
  }
  for (const key of ['i', 'I']) {
    $('flow').find(withClass('item'))[0].fire('keydown', { key });
    assert.deepEqual([readSheet().open, readSheet().amount], [true, money(printed(inside, inside.L[0]).sheet)]);
    page.closeSheet();
  }
  $('flow').find(withClass('item'))[0].fire('keydown', { key: 'i' });
  $('flow').find(withClass('item'))[0].fire('click');
  assert.deepEqual([page.mainFlow.path, readSheet().open], [[], false]);
  // A click on the chart of the gap, at a year other than the one on show, shows that year.
  // Neither the year on show nor the newest, so a click that always lands on the newest year fails.
  const picked = finished.findLast((y) => y.fiscal_year !== page.state.fy && y !== finished.at(-1));
  $('trend').children.at(-1).fire('click', { clientX: chartLines().out[finished.indexOf(picked)].x });
  await turn();
  assert.equal(page.state.fy, picked.fiscal_year);
  assert.equal($('title').children.map(text).at(-1), String(picked.fiscal_year));
  // A narrow screen. When the window changes width the page draws itself again, a moment later, as wide as the window now is.
  const drawnAt = () => ['flow', 'trend'].map((id) => Number($(id).attrs.viewBox.split(' ')[2]));
  try {
    assert.deepEqual(drawnAt(), [1440, 1440]);
    setScreen(390);
    for (const f of windowListeners.resize) f();
    timers.at(-1)(); // the page waits a moment after a resize before it draws again
    await turn();
    assert.deepEqual(drawnAt(), [390, 390], 'after the window was made 390 wide the diagram and the chart were not drawn again');
    // There the measure in the left heading moves to a second line and is not dropped, and the chart still reads true.
    const problems = [];
    for (const group of ['purpose', 'agency']) { await show({ fy: defaultYear, group }); checkFlow(page.mainFlow, federal(defaultYear, group), `390 wide, ${defaultYear} by ${group}`, problems); }
    checkChart('390 wide', problems);
    // At any width the labels at the end of the chart are on the page, not cut off at its right edge.
    for (const width of [340, 500, 760, 1024, 1280]) { setScreen(width); await show({ fy: defaultYear, group: 'purpose' }); checkChart(`${width} wide`, problems); }
    setScreen(390);
    none(problems, 'on a narrow screen the page does not print what the view gives');
    await show({ fy: defaultYear, group: 'purpose' });
    page.mainFlow.path = [resolve({ top: page.mainFlow.top, path: [] }).R.find((n) => n.kids).id];
    page.drawFlow(page.mainFlow);
    assert.equal($('flow').find(withClass('colhead'))[0].find(tag('tspan')).length, 2, 'the left heading of an opened level is on two lines');
  } finally { setScreen(1440); await show({ fy: defaultYear, group: 'purpose' }); }
});

test('inside a purpose, the measure toggle: paid out first where the year has both, a press draws the other measure at the purpose and closes a pop-up, the choice is kept from year to year, a measure that cannot be chosen says why and does nothing, an account opens its pop-up, and on a phone the toggle fits', async (t) => {
  const both = index.fiscal_years.filter((y) => y.accounts_file && y.detail_file).map((y) => y.fiscal_year);
  if (!both.length) return t.skip('no year has both OMB\'s accounts and USAspending.gov\'s programs');
  const toggleButton = (m) => $('trail').find(withClass('measure'))[0]?.find(tag('button')).find((b) => b.attrs['data-measure'] === m);
  const pressed = () => readMeasure(page.mainFlow)?.buttons.map(([m, , on, off]) => [m, on, off]) ?? null;
  const heading = () => text($('flow').find(withClass('colhead'))[0].find(tag('tspan'))[0] ?? $('flow').find(withClass('colhead'))[0]);
  const item = (label) => $('flow').find(withClass('item')).find((g) => g.attrs['aria-label'].startsWith(`${label}:`));
  const problems = [];
  try {
    page.state.measure = 'paid';
    const fy = both.at(-1);
    await show({ fy, group: 'purpose' });
    assert.equal(readMeasure(page.mainFlow), null, 'the toggle is shown at the top of the diagram');
    // A purpose opens on money paid out, OMB's accounts, and the footer names OMB while they are on show.
    const top = resolve({ top: page.mainFlow.top, path: [] });
    const purpose = top.R.find((n) => n.kids && n.id !== 'flow.other_functions');
    item(purpose.label).fire('click');
    assert.deepEqual([page.mainFlow.path, pressed(), heading()], [[purpose.id], [['paid', 'true', false], ['committed', 'false', false]], 'OMB · paid out']);
    assert.ok(page.flowUses.has('omb') && text($('footer')).includes('Office of Management and Budget'), 'the footer does not name OMB beside its accounts');
    checkFlow(page.mainFlow, federal(fy, 'purpose', 'paid'), `${fy} paid`, problems, [purpose.id], false);
    const back = () => { page.mainFlow.path = [purpose.id]; page.drawFlow(page.mainFlow); }; // checkFlow leaves the diagram's path at the top
    back();
    // Committed: a pop-up left open closes, the purpose is drawn in USAspending.gov's measure, and the choice is the page's.
    $('kpis').children[0].fire('click');
    toggleButton('committed').fire('click');
    assert.deepEqual([readSheet().open, page.state.measure, page.mainFlow.path, pressed(), heading(), page.flowUses.has('omb')], [false, 'committed', [purpose.id], [['paid', 'false', false], ['committed', 'true', false]], 'USAspending.gov · committed', false]);
    checkFlow(page.mainFlow, federal(fy, 'purpose', 'committed'), `${fy} committed`, problems, [purpose.id], false);
    back();
    // From a program inside it, paid out goes back to the purpose itself, drawn in OMB's measure.
    const program = resolve({ top: page.mainFlow.top, path: [purpose.id] }).R.find((n) => n.kids);
    if (program) {
      item(program.label).fire('click');
      assert.equal(page.mainFlow.path.length, 2);
      assert.deepEqual(readMeasure(page.mainFlow).buttons.map((b) => b[2]), ['false', 'true'], 'the toggle is not kept beneath the purpose');
      toggleButton('paid').fire('click');
      assert.deepEqual([page.mainFlow.path, heading()], [[purpose.id], 'OMB · paid out']);
      toggleButton('committed').fire('click');
    }
    // From inside a group of smaller ones, which both measures have under one name, a press goes back to the purpose
    // itself, not into the other measure's group.
    const grouped = top.R.filter((n) => n.kids && n.id !== 'flow.other_functions').find((n) => MEASURES.every((m) => resolve({ top: federal(fy, 'purpose', m), path: [n.id] }).R.some((x) => x.id === 'other' && x.kids)));
    assert.ok(grouped, `${fy}: no purpose has a group of smaller ones in both measures`);
    for (const [from, to] of [['committed', 'paid'], ['paid', 'committed']]) {
      page.state.measure = from;
      page.mainFlow.path = [grouped.id, 'other'];
      page.drawFlow(page.mainFlow);
      assert.deepEqual(page.mainFlow.path, [grouped.id, 'other']);
      toggleButton(to).fire('click');
      assert.deepEqual([page.mainFlow.path, pressed().find(([m]) => m === to)[1]], [[grouped.id], 'true'], `pressing ${to} inside a group of ${from}`);
    }
    toggleButton('committed').fire('click');
    page.mainFlow.path = [purpose.id];
    page.drawFlow(page.mainFlow);
    // The choice is kept when the year changes, in a year that has both.
    const other = both.find((y) => y !== fy);
    if (other) {
      await show({ fy: other, group: 'purpose', path: [purpose.id] });
      assert.deepEqual([pressed()?.map((b) => b[1]), heading()], [['false', 'true'], 'USAspending.gov · committed'], `${other}: the reader's choice was not kept`);
    }
    // Back to paid out, then into a subfunction, and an account there: a click opens its pop-up, as the view gives it.
    page.state.measure = 'paid';
    const split = top.R.flatMap((n) => (n.id === 'flow.other_functions' ? [] : [n])).find((n) => n.kids && resolve({ top: federal(fy, 'purpose', 'paid'), path: [n.id] }).headR === 'Subfunctions');
    const path = split ? [split.id, resolve({ top: federal(fy, 'purpose', 'paid'), path: [split.id] }).R.find((n) => n.kids).id] : [purpose.id];
    await show({ fy, group: 'purpose', path });
    const level = resolve({ top: federal(fy, 'purpose', 'paid'), path: [...path] }), account = level.R.find((n) => /^a/.test(n.id));
    assert.ok(account, `${fy}: no account is drawn at ${path.join(' / ')}`);
    item(account.label).fire('click');
    const p = printed(level, account);
    same(problems, `${fy} ${path.join(' / ')} / ${account.label}`, 'the pop-up of an account', readSheet(), sheetFor({ label: account.label, value: p.sheet, share: p.shareText ? p.share : null, shareText: p.shareText, ch: account.ch, desc: account.desc, list: account.list, src: account.src, req: account.req, reqNote: account.reqNote }));
    assert.match(readSheet().source, /^Exactly \$[\d,.]+ (\(published in thousands: -?\d+\)|· calculated by OpenGov: \d+ published rows added together) · OMB, Public Budget Database, /);
    page.closeSheet();
    // A year with one measure only: the other is disabled and says why, and pressing it changes nothing.
    for (const [y, off] of [[index.fiscal_years.find((x) => !x.accounts_file && x.detail_file), 'paid'], [index.fiscal_years.find((x) => x.accounts_file && !x.detail_file), 'committed']]) {
      if (!y) continue;
      await show({ fy: y.fiscal_year, group: 'purpose' });
      const opens = resolve({ top: page.mainFlow.top, path: [] }).R.find((n) => n.kids && n.id !== 'flow.other_functions');
      item(opens.label).fire('click');
      const view = resolve({ top: page.mainFlow.top, path: [opens.id] }), before = readMeasure(page.mainFlow);
      assert.deepEqual(pressed().find(([m]) => m === off), [off, 'false', true], `${y.fiscal_year}: ${off} can be pressed`);
      assert.equal(before.why, view.program[off].why);
      assert.ok(before.why, `${y.fiscal_year}: ${off} does not say why it cannot be chosen`);
      toggleButton(off).fire('click');
      assert.deepEqual([readMeasure(page.mainFlow), page.mainFlow.path, page.state.measure], [before, [opens.id], 'paid'], `${y.fiscal_year}: pressing ${off} changed the page`);
    }
    // Without history.json and the President's request nothing else on the page is OMB's: the footer names OMB while its accounts are on show, and only then.
    const files = index.files;
    try {
      index.files = { ...files, history: null, request: null };
      await show({ fy, group: 'purpose' });
      assert.ok(!text($('footer')).includes('Office of Management and Budget'), 'the footer names OMB at the top of the diagram');
      item(purpose.label).fire('click');
      assert.ok(text($('footer')).includes('Office of Management and Budget'), 'the footer does not name OMB beside its accounts');
      toggleButton('committed').fire('click');
      assert.ok(!text($('footer')).includes('Office of Management and Budget'), 'the footer names OMB beside USAspending.gov\'s programs');
      page.state.measure = 'paid';
    } finally { index.files = files; }
    // On a phone: shorter words, and the toggle fits on one line inside the page's margins.
    setScreen(390);
    await show({ fy, group: 'purpose', path: [purpose.id] });
    const narrowSeg = /@media \(max-width: 760px\) \{[^\n]*\.seg button \{ padding: 5px (\d+)px; font-size: (\d+)px; \}/.exec(css);
    const row = readMeasure(page.mainFlow).buttons.reduce((w, [, words]) => w + words.length * 0.63 * Number(narrowSeg[2]) + 2 * Number(narrowSeg[1]), 6);
    assert.deepEqual(readMeasure(page.mainFlow).buttons.map((b) => b[1]), MEASURES.map((m) => MEASURE_WORDS[m][1]));
    assert.ok(row <= 390 - 2 * 16, `the toggle needs about ${row.toFixed(0)} pixels`);
    checkFlow(page.mainFlow, federal(fy, 'purpose', 'paid'), `390 wide, ${fy} paid`, problems, [purpose.id], false);
  } finally { setScreen(1440); page.state.measure = 'paid'; await show({ fy: defaultYear, group: 'purpose' }); }
  none(problems, 'the program level does not show what the view gives');
});

test('thin branches: two neighbouring one-line labels never touch, on a phone or a wide screen, at the top of the diagram and inside every purpose in both measures', async () => {
  // A one-line label is centred on its branch (the label's group is moved to the branch's middle). A line of text is about
  // 1.2 times its size high in Chrome, so two such labels closer than that touch. The sizes are the stylesheet's.
  const size = (narrow) => Number((narrow ? /@media \(max-width: 760px\) \{[^\n]*\.item \.name \{ font-size: (\d+)px; \}/ : /\n\s*\.item \.name \{[^}]*font-size: (\d+)px;/).exec(css)[1]);
  const problems = [];
  const fys = [defaultYear, Math.max(...index.fiscal_years.filter((y) => y.accounts_file && y.detail_file).map((y) => y.fiscal_year))].filter(Number.isFinite);
  try {
    for (const width of [390, 1440]) {
      setScreen(width);
      const line = size(width < 760) * 1.2;
      for (const fy of fys) for (const measure of MEASURES) {
        page.state.measure = measure;
        await show({ fy, group: 'purpose' });
        const top = resolve({ top: page.mainFlow.top, path: [] });
        for (const path of [[], ...top.R.filter((n) => n.kids && n.id !== 'flow.other_functions').map((n) => [n.id])]) {
          page.mainFlow.path = [...path];
          page.drawFlow(page.mainFlow);
          // The branches on the right, top to bottom: where each label sits, and whether it is one line (no number of its own under the name).
          const right = $('flow').find(withClass('item')).slice(resolve({ top: page.mainFlow.top, path: [...path] }).L.length).map((g) => {
            const label = g.children.at(-1);
            return { y: Number(/translate\(0,([-\d.e]+)\)/.exec(label.attrs.transform)[1]), one: !label.find(withClass('val')).length, words: g.attrs['aria-label'] };
          });
          right.forEach((b, i) => { const a = right[i - 1]; if (a && a.one && b.one && b.y - a.y < line) problems.push(`${width} wide, ${fy} ${measure} / ${path.join(' / ') || 'top'}: “${a.words}” and “${b.words}” are ${(b.y - a.y).toFixed(1)} pixels apart`); });
        }
      }
    }
  } finally { setScreen(1440); page.state.measure = 'paid'; await show({ fy: defaultYear, group: 'purpose' }); }
  none(problems, 'the labels of thin branches touch');
});

// ---- 2b. The page around the diagrams: its order, the jump row, the switch and the footer ------------

/** The heading a section has in the page's markup. */
const headingOf = (id) => new RegExp(`<section[^>]* id="${id}"[^>]*>\\s*<h2[^>]*>([^<]*)</h2>`).exec(markup)?.[1] ?? null;
/** The page's links to its sections, as [href, words], in the order shown. */
const jumpLinks = () => $('jumps').children.map((a) => [a.attrs.href, text(a)]);
const SECTION_IDS = ['debt', 'interest', 'trust-funds', 'outlook'];

test('the page in order: the diagram, the year buttons, the gap, the debt, interest, the trust funds, the outlook, then the states', () => {
  const at = (id) => markup.indexOf(` id="${id}"`);
  const order = ['title', 'kpis', 'show', 'jumps', 'trail', 'stage', 'years', 'history', ...SECTION_IDS, 'states', 'statepanel', 'footer'];
  for (const id of order) assert.ok(at(id) >= 0, `the page has no #${id}`);
  assert.deepEqual([...order].sort((a, b) => at(a) - at(b)), order);
  assert.deepEqual(['history', ...SECTION_IDS].map(headingOf), ['The gap, year by year', 'The debt', 'Interest on the debt', 'Social Security and Medicare trust funds', 'Where it is heading']);
  // The map's section keeps its class, and gets the id the jump row links to.
  assert.match(markup, /<section class="land" id="states">/);
  // A section the page has no drawing for yet is hidden as the page opens, and so are the switch and the jump row.
  for (const id of [...SECTION_IDS, 'show', 'jumps']) assert.ok(new RegExp(`id="${id}"[^>]* hidden`).test(markup), `#${id} is not hidden as the page opens`);
});

test('the jump row: a link to each section that is drawn, in the order of the page, and none to a section that is not', async () => {
  const check = (where) => {
    const links = jumpLinks();
    for (const [href] of links) assert.ok($(href.slice(1)) && !$(href.slice(1)).hidden, `${where}: the jump row links ${href}, which is not drawn`);
    // Each section that is drawn has its link. "Since 1940" goes to the gap chart, and only once the chart can start in 1940.
    for (const id of [...SECTION_IDS, 'states']) assert.equal(links.some(([href]) => href === `#${id}`), !$(id).hidden, `${where}: #${id} is ${$(id).hidden ? 'hidden' : 'drawn'}`);
    assert.equal(links.some(([href]) => href === '#history'), page.trendRanges.since1940, `${where}: the link to the chart from 1940`);
    assert.equal($('jumps').hidden, links.length === 0, `${where}: the jump row`);
    for (const bad of slips($('jumps'))) assert.fail(`${where}: the jump row prints “${bad}”`);
  };
  await show({ fy: defaultYear, group: 'purpose' });
  check('as the data stands');
  for (const fy of years) { await show({ fy }); check(`${fy}`); }
  // Made up: a section with a drawing. It is drawn, and linked, only when its data exists and the drawing says it drew.
  const debtPart = page.SECTIONS.debt, kept = { ...debtPart };
  try {
    Object.assign(debtPart, { has: () => true, draw: async () => true });
    page.trendRanges.since1940 = true;
    await show({ fy: defaultYear });
    assert.equal($('debt').hidden, false);
    check('with a drawing for the debt');
    assert.deepEqual(jumpLinks().filter(([href]) => ['#debt', '#history', '#states'].includes(href)), [['#debt', 'The debt'], ['#history', 'Since 1940'], ['#states', 'States']]);
    for (const made of [{ has: () => false }, { has: () => true, draw: async () => false }]) {
      Object.assign(debtPart, made);
      await show({ fy: defaultYear });
      assert.equal($('debt').hidden, true, 'a section is drawn without its data or its drawing');
      check('without its data or its drawing');
    }
  } finally {
    Object.assign(debtPart, kept);
    page.trendRanges.since1940 = false;
    await show({ fy: defaultYear });
  }
  check('as the data stands, again');
});

/**
 * A made-up perspective.json for every year of the index and one more year to be the real-terms base (2031, which no
 * saved file has, so its name on a button can only come from here). `gdp`, `cpi` and `pop` say whether the years have
 * what each way of showing amounts needs: four quarters of GDP, every month's price index, a population.
 */
function madeUpPerspective({ gdp: all = true, cpi = true, pop = true, base = 2031, without = [] } = {}) {
  const year = (fy, gdp = all && !without.includes(fy)) => ({
    fiscal_year: fy, period: `October ${fy - 1} to September ${fy}`, months: 12,
    gdp: gdp ? 25e12 : null, gdp_complete: gdp, gdp_source: gdp ? 'bea_nipa' : null, gdp_quarters: gdp ? [`${fy - 1}Q4`, `${fy}Q1`, `${fy}Q2`, `${fy}Q3`].map((q) => [q, '25,000,000']) : without.includes(fy) ? [[`${fy - 1}Q4`, '25,000,000']] : [], gdp_release: '2031-01-01', gdp_previous: null, gdp_cell: null,
    cpi: cpi ? 300 : null, cpi_months: cpi ? Array.from({ length: 12 }, (_, i) => [`${fy - (i < 3 ? 1 : 0)}-${String(((i + 9) % 12) + 1).padStart(2, '0')}`, '300.000']) : [], cpi_never: [], cpi_complete: cpi, cpi_debt_month: cpi ? [`${fy}-09`, '300.000'] : null,
    population: pop ? 340e6 : null, population_date: pop ? `${fy}-07-01` : null, population_file: pop ? 'v2031' : null, population_basis: pop ? 'resident population' : null, population_substitute: false,
  });
  return {
    base: { fiscal_year: base, cpi: 300, months_used: 12, never_published: [] },
    sources: { gdp: { url: 'https://example.invalid/gdp.txt', raw_path: 'data/raw/made-up/gdp.json', alfred: 'https://example.invalid/alfred?vintage_date=' }, gdp_early: null, cpi: { url: 'https://example.invalid/cpi.csv', raw_path: 'data/raw/made-up/cpi.json', bls_page: 'https://example.invalid/bls' }, population: [{ file: 'v2031', title: 'Made-up estimates', url: 'https://example.invalid/pop.csv', raw_path: 'data/raw/made-up/pop.json', years: [2015, 2031] }] },
    years: [...years, base].map((fy) => year(fy)),
  };
}
/**
 * The page with a made-up perspective.json in place of the saved one (or none, for `null`), while `work` runs. The page
 * keeps a file it has loaded, by its address, so each made-up file has an address of its own; `swap(P)` puts another
 * made-up file in its place, as a new download would.
 */
let madeUpFiles = 0;
const swapPerspective = (P) => { const path = `made-up/perspective-${++madeUpFiles}.json`; fakes.set(path, P); index.files = { ...index.files, perspective: path }; };
async function withPerspective(P, work) {
  const files = index.files;
  try {
    if (P === null) index.files = { ...files, perspective: null };
    else swapPerspective(P);
    await work();
  } finally {
    index.files = files;
    page.state.show = 'dollars';
    setScreen(1440);
    await show({ fy: defaultYear });
  }
}

test('the switch "Show amounts as": offered only when a way of showing amounts other than dollars converts something; a way that converts nothing cannot be pressed; the pressed one is the reader\'s, with shorter words on a narrow screen', async () => {
  const buttons = () => switches.filter((el) => 'show' in el.dataset);
  const read = () => buttons().map((b) => [b.dataset.show, text(b), b.attrs['aria-label'] ?? null, b.attrs['aria-pressed'], Boolean(b.disabled)]);
  const footer = () => text($('footer'));
  const press = async (i) => { buttons()[i].fire('click'); await turn(); };
  await show({ fy: defaultYear });
  // It is its own switch: the map's Total and Per person keep their own attribute and state.
  assert.deepEqual(buttons().map((b) => b.dataset.show), ['dollars', 'share', 'real', 'per_person']);
  assert.ok(buttons().every((b) => !('mode' in b.dataset)), 'the switch reuses the map\'s data-mode');
  // As the data stands: offered exactly when the saved perspective data converts something, each button pressable exactly when its way converts something.
  const saved = fileOf(index, 'perspective') ? file(fileOf(index, 'perspective')) : null;
  const can = (P) => ({ dollars: true, share: P.years.some((y) => years.includes(y.fiscal_year) && y.gdp_complete && y.gdp > 0), real: P.base?.cpi > 0 && P.years.some((y) => y.fiscal_year === P.base.fiscal_year) && P.years.some((y) => years.includes(y.fiscal_year) && y.cpi_complete && y.cpi > 0), per_person: P.years.some((y) => years.includes(y.fiscal_year) && y.population > 0) });
  if (saved) {
    const on = can(saved), offered = on.share || on.real || on.per_person;
    assert.equal($('show').hidden, !offered);
    if (offered) assert.deepEqual(read().map((b) => b[4]), ['dollars', 'share', 'real', 'per_person'].map((m) => !on[m]));
  } else assert.equal($('show').hidden, true);
  // No perspective data: hidden, and the footer says amounts are not adjusted for inflation.
  await withPerspective(null, async () => {
    await show({ fy: defaultYear });
    assert.equal($('show').hidden, true, 'the switch is shown without perspective data');
    assert.match(footer(), / Amounts are in dollars of each year, not adjusted for inflation\. /);
  });
  // Perspective data that converts nothing: hidden too. Its buttons would change nothing.
  await withPerspective(madeUpPerspective({ gdp: false, cpi: false, pop: false }), async () => {
    await show({ fy: defaultYear });
    assert.equal($('show').hidden, true, 'the switch is shown although no way of showing amounts converts anything');
    assert.equal(page.state.show, 'dollars');
  });
  // Data for a share of GDP only: offered, with the two ways that convert nothing not pressable. Pressing one changes nothing.
  await withPerspective(madeUpPerspective({ cpi: false, pop: false }), async () => {
    await show({ fy: defaultYear });
    assert.equal($('show').hidden, false);
    assert.deepEqual(read(), [['dollars', 'Dollars', 'Dollars', 'true', false], ['share', '% of GDP', 'Percent of GDP', 'false', false], ['real', '2031 dollars', '2031 dollars', 'false', true], ['per_person', 'Per person', 'Per person', 'false', true]]);
    for (const i of [2, 3]) { await press(i); assert.equal(page.state.show, 'dollars', `${buttons()[i].dataset.show} could be pressed`); }
    assert.deepEqual(read().map((b) => b[3]), ['true', 'false', 'false', 'false']);
    assert.match(footer(), / Amounts are in dollars of each year unless Show amounts as says otherwise\. /);
  });
  // Everything converts: a press moves the switch and is kept; the map's own switch does not move; an open pop-up closes.
  await withPerspective(madeUpPerspective(), async () => {
    await show({ fy: defaultYear });
    assert.deepEqual(read(), [['dollars', 'Dollars', 'Dollars', 'true', false], ['share', '% of GDP', 'Percent of GDP', 'false', false], ['real', '2031 dollars', '2031 dollars', 'false', false], ['per_person', 'Per person', 'Per person', 'false', false]]);
    const mapBefore = switches.filter((el) => 'mode' in el.dataset).map((el) => el.attrs['aria-pressed']);
    $('kpis').children[0].fire('click');
    await press(2);
    assert.equal(page.state.show, 'real');
    assert.equal(readSheet().open, false, 'a pop-up stayed open when the switch was pressed');
    assert.deepEqual(read().map((b) => b[3]), ['false', 'false', 'true', 'false']);
    assert.deepEqual(switches.filter((el) => 'mode' in el.dataset).map((el) => el.attrs['aria-pressed']), mapBefore);
    await show({ fy: years.find((fy) => fy !== defaultYear) });
    assert.deepEqual(read().map((b) => b[3]), ['false', 'false', 'true', 'false'], 'the choice was lost when the year changed');
    // Under 760 pixels the words are shorter, and a screen reader is still given the full words.
    setScreen(390);
    await show({ fy: defaultYear });
    assert.deepEqual(read().map((b) => b.slice(1, 3)), [['Dollars', 'Dollars'], ['% GDP', 'Percent of GDP'], ['2031 $', '2031 dollars'], ['Per person', 'Per person']]);
  });
  // The reader's choice stops converting (here the data no longer has a price index): the page goes back to dollars.
  await withPerspective(madeUpPerspective(), async () => {
    await show({ fy: defaultYear });
    await press(2);
    swapPerspective(madeUpPerspective({ cpi: false }));
    await show({ fy: defaultYear });
    assert.deepEqual([page.state.show, read().map((b) => b[3])], ['dollars', ['true', 'false', 'false', 'false']]);
  });
  // Perspective data that cannot be read leaves the switch hidden, and the page still loads.
  const files = index.files;
  try {
    index.files = { ...files, perspective: 'made-up/missing.json' };
    await show({ fy: defaultYear });
    assert.equal($('show').hidden, true);
    assert.deepEqual(document.body.children.map(text), [], 'the page says it could not load its data');
  } finally { index.files = files; await show({ fy: defaultYear }); }
  assert.equal(page.state.show, 'dollars');
});

test('the chart of the gap with a year that cannot be converted, and with its two lines ending close together: the lines break at that year and the sentence over the chart says why; the labels of two lines each move apart', async () => {
  const gap = finished[Math.floor(finished.length / 2)].fiscal_year, last = finished.at(-1), receipts = last.receipts;
  await withPerspective(madeUpPerspective({ without: [gap] }), async () => {
    const files = index.files;
    try {
      // Without CBO's projection both lines end on the newest finished year, where their labels must move apart.
      index.files = { ...index.files, projections: null };
      last.receipts = last.outlays * 0.995; // money in ends almost where money out does
      page.state.show = 'share';
      await show({ fy: defaultYear });
      const lines = chartLines();
      assert.deepEqual([lines.pieces, lines.out.length - projectedDrawn()], [[2, 2], finished.length - 1], `the lines are not broken at ${gap}`);
      assert.ok(text($('timecap')).includes(` ${gap} is not drawn: a share of GDP is given once BEA has published all four quarters of the fiscal year. For ${gap} it has published 1 of 4.`), text($('timecap')));
      // Pointing at the year left out gives it in dollars, and why.
      $('trend').children.at(-1).fire('pointermove', { clientX: Number($('trend').find((el) => el.tag === 'text' && text(el) === String(gap))[0]?.attrs.x ?? 0), clientY: 100 });
      const problems = [];
      checkChart('made up, a year left out and the ends close', problems);
      none(problems, 'the chart of the gap');
      const ends = $('trend').find(withClass('big')).map((el) => Number(el.attrs.y));
      assert.ok(Math.abs(ends[1] - ends[0]) >= 34 - 1e-9, `the labels at the end are ${Math.abs(ends[1] - ends[0])} pixels apart`);
    } finally { last.receipts = receipts; index.files = files; }
  });
});

test('the footer names the sources of what the page shows, and no source the page does not draw on', async () => {
  const USES = { bulletin: 'Treasury Bulletin', rates: 'Average Interest Rates', census_population: 'population estimates', bea: 'Bureau of Economic Analysis', bls: 'Bureau of Labor Statistics', omb: 'Office of Management and Budget', cbo: 'Congressional Budget Office' };
  const check = (where) => {
    const words = text($('footer'));
    assert.match(words, /^Sources: the U\.S\. Treasury \(Monthly Treasury Statement, Debt to the Penny(, Treasury Bulletin)?(, Average Interest Rates on U\.S\. Treasury Securities)?\), USAspending\.gov, (and )?the U\.S\. Census Bureau \(state government finances( and population estimates)?\)/, where);
    for (const [key, name] of Object.entries(USES)) assert.equal(words.includes(name), page.uses.has(key) || page.flowUses.has(key), `${where}: the footer ${words.includes(name) ? 'names' : 'does not name'} ${name}`);
    assert.match(words, /OpenGov is independent and not affiliated with the U\.S\. government\.$/, where);
    assert.deepEqual(slips($('footer')), [], where);
  };
  await show({ fy: defaultYear });
  check('as the data stands');
  const debtPart = page.SECTIONS.debt, kept = { ...debtPart };
  try {
    // Made up: a section that draws on OMB's tables and CBO's projections.
    Object.assign(debtPart, { has: () => true, draw: async () => { page.uses.add('omb'); page.uses.add('cbo'); return true; } });
    await show({ fy: defaultYear });
    check('with a section that draws on OMB and CBO');
    assert.match(text($('footer')), /the Office of Management and Budget \(the Budget and its Historical Tables\), and the Congressional Budget Office \(projections\)\./);
    // The Census Bureau is named once, with both of the things it supplies.
    Object.assign(debtPart, { draw: async () => { page.uses.add('census_population'); return true; } });
    await show({ fy: defaultYear });
    check('with a section that divides by population');
    assert.match(text($('footer')), /the U\.S\. Census Bureau \(state government finances and population estimates\)(\. |, )/);
    assert.equal(text($('footer')).split('Census Bureau').length, 2, 'the Census Bureau is named twice');
  } finally { Object.assign(debtPart, kept); await show({ fy: defaultYear }); }
  check('as the data stands, again');
});

// ---- 2b''. Since 1940: the range of the chart of the gap, the list of years before 2015, and their cards -----------

const historyFile = () => (fileOf(index, 'history') ? file(fileOf(index, 'history')) : null);
const rangeButtons = () => switches.filter((el) => 'range' in el.dataset);
const pressedRange = () => rangeButtons().map((b) => [b.dataset.range, text(b), b.attrs['aria-pressed']]);
/** The card the page should open for a year before 2015, in the way it shows amounts now. */
const cardOf = (fy) => yearCard(page.hist.H, fy, { mode: page.state.show, P: page.persp.P, debt: file('debt.json') });
/** A card as opened: the card itself, then every bar in it, each of which opens its own pop-up that leads back to the card. */
async function checkCard(fy, where, problems) {
  const card = cardOf(fy);
  same(problems, where, 'the card', readSheet(), sheetFor(card));
  const bars = $('sheet').find(withClass('group')).flatMap((g) => g.find(withClass('bar'))), sheets = cardSheets(card);
  if (bars.length !== sheets.length) { problems.push(`${where}: ${bars.length} bars open a pop-up, the card has ${sheets.length}`); return; }
  for (let i = 0; i < sheets.length; i++) {
    $('sheet').find(withClass('group')).flatMap((g) => g.find(withClass('bar')))[i].fire('click');
    same(problems, `${where} / ${sheets[i].label}`, 'the pop-up of a bar', readSheet(), sheetFor(sheets[i]));
    if ($('sheet').find(withClass('group')).length) problems.push(`${where} / ${sheets[i].label}: something opens below it`);
    // Back to the card.
    $('sheet').children.find(withClass('back')).fire('click');
    if (readSheet().label !== card.label) { problems.push(`${where} / ${sheets[i].label}: the way back does not lead to the card`); return; }
  }
  for (const bad of slips($('sheet'))) problems.push(`${where}: the card prints “${bad}”`);
}

test('the chart of the gap since 1940, in every way of showing amounts and at every width: every year drawn once, the changes of source marked over the plot, each tooltip the view\'s, and the sentence over it the view\'s', async (t) => {
  if (!hasHistory(historyFile())) return t.skip('there is no history.json with years before Treasury\'s');
  const problems = [];
  try {
    page.state.range = '1940';
    const modes = ['dollars', 'share', 'real', 'per_person'].filter((m) => page.persp.on[m]);
    for (const fy of [defaultYear, years.at(-1)]) for (const mode of modes) {
      page.state.show = mode;
      await show({ fy });
      checkTop(file(`fiscal-years/${fy}.json`), `since 1940, ${fy} ${mode}`, problems);
      // Every year of history.json, once.
      // Every year of history.json, once, then CBO's projected years after the newest finished one, where the mode shows them.
      const T = inMode(fy).trend, own = T.rows.filter((r, i) => !T.projected(i));
      same(problems, `since 1940, ${fy} ${mode}`, 'the years of the chart', own.map((r) => r.fiscal_year), historyFile().years.map((y) => y.fiscal_year));
      if (T.rows.some((r, i) => T.projected(i) && (i < own.length || r.fiscal_year <= own.at(-1).fiscal_year))) problems.push(`since 1940, ${fy} ${mode}: a projected year is not after the chart's own`);
    }
    for (const width of [340, 390, 760, 1280]) for (const mode of modes) {
      setScreen(width);
      page.state.show = mode;
      await show({ fy: defaultYear });
      checkChart(`since 1940 at ${width}, ${mode}`, problems);
    }
  } finally { setScreen(1440); page.state.range = '2015'; page.state.show = 'dollars'; await show({ fy: defaultYear }); }
  none(problems, 'the chart since 1940 does not draw what the view gives');
});

test('the two ranges and the list of years before 2015: offered with history.json; a press draws the range, says which is pressed and is kept when the year changes; the list gives every year before 2015, newest first, and opens its card; a click on the chart opens the card of a year before 2015 and shows a later year', async (t) => {
  const H = historyFile();
  if (!hasHistory(H)) return t.skip('there is no history.json with years before Treasury\'s');
  const first = firstTreasury(H), problems = [];
  try {
    await show({ fy: defaultYear });
    assert.equal($('history-controls').hidden, false);
    assert.deepEqual(pressedRange(), [['2015', 'Since 2015', 'true'], ['1940', 'Since 1940', 'false']]);
    assert.equal(text($('history-year-k')), `Look at a year before ${first}`);
    // Every year before Treasury's statements, newest first, after a first line that chooses nothing: each reachable by keyboard.
    assert.deepEqual($('history-year').children.map((o) => [o.attrs.value, text(o)]), [['', 'Choose a year'], ...cardYears(H).reverse().map((fy) => [String(fy), String(fy)])]);
    // A press on Since 1940 draws every year since 1940, and is kept when the year changes; an open pop-up closes.
    $('kpis').children[0].fire('click');
    rangeButtons()[1].fire('click');
    await turn();
    assert.equal(readSheet().open, false, 'a pop-up stayed open when the range was changed');
    assert.deepEqual([page.state.range, pressedRange().map((b) => b[2])], ['1940', ['false', 'true']]);
    assert.equal(chartLines().out.length - projectedDrawn(), H.years.length);
    await show({ fy: years.find((fy) => fy !== defaultYear) });
    assert.deepEqual(pressedRange().map((b) => b[2]), ['false', 'true'], 'the range was lost when the year changed');
    // Pointing at a year before 2015 and clicking opens its card; at 2015 or later it shows that year, at the top of the page.
    const at = (fy) => chartLines().out[H.years.findIndex((y) => y.fiscal_year === fy)].x;
    const early = cardYears(H)[Math.floor(cardYears(H).length / 2)];
    $('trend').children.at(-1).fire('click', { clientX: at(early) });
    await turn(); await turn();
    await checkCard(early, `the card of ${early}, from the chart`, problems);
    page.closeSheet();
    const later = years.find((fy) => fy >= first && fy !== page.state.fy && file(`fiscal-years/${fy}.json`).complete);
    $('trend').children.at(-1).fire('click', { clientX: at(later) });
    await turn();
    assert.equal(page.state.fy, later);
    // From the list: each year's card, in every way of showing amounts, with the list back on its first line.
    for (const mode of ['dollars', 'share', 'real', 'per_person'].filter((m) => page.persp.on[m])) {
      page.state.show = mode;
      await show({ fy: defaultYear });
      for (const fy of [cardYears(H)[0], early, cardYears(H).at(-1), ...(H.transition_quarter ? [Number(/(\d{4})$/.exec(H.transition_quarter.period)[1]) + 1] : [])]) {
        const target = { value: String(fy) };
        $('history-year').fire('change', { target });
        await turn(); await turn();
        assert.equal(target.value, '', 'the list stays on the year chosen, so it cannot be chosen again');
        await checkCard(fy, `the card of ${fy} in ${mode}`, problems);
        page.closeSheet();
      }
    }
    // The first line chooses nothing.
    $('history-year').fire('change', { target: { value: '' } });
    await turn();
    assert.equal(readSheet().open, false);
    // Back to Since 2015.
    rangeButtons()[0].fire('click');
    await turn();
    assert.deepEqual([page.state.range, chartLines().out.length - projectedDrawn()], ['2015', finished.length]);
  } finally { page.state.range = '2015'; page.state.show = 'dollars'; page.closeSheet(); await show({ fy: defaultYear }); }
  none(problems, 'a card does not show what the view gives');
});

test('"Since 1940" in the jump row: the chart starts in 1940 and amounts are shown as a share of GDP, where the page can show them so', async (t) => {
  if (!hasHistory(historyFile())) return t.skip('there is no history.json with years before Treasury\'s');
  try {
    await show({ fy: defaultYear });
    const link = $('jumps').children.find((a) => a.attrs.href === '#history');
    assert.ok(link, 'the jump row has no link to the chart since 1940');
    assert.equal(text(link), 'Since 1940');
    let stopped = false;
    link.fire('click', { preventDefault: () => { stopped = true; } });
    await turn(); await turn();
    assert.deepEqual([page.state.range, page.state.show], ['1940', page.persp.on.share ? 'share' : 'dollars']);
    assert.ok(stopped, 'the link also jumped before the page was drawn again');
    assert.equal(chartLines().out.length - projectedDrawn(), historyFile().years.length);
    // Without perspective data the chart starts in 1940 and amounts stay in dollars.
    page.state.range = '2015';
    await withPerspective(null, async () => {
      await show({ fy: defaultYear });
      $('jumps').children.find((a) => a.attrs.href === '#history').fire('click');
      await turn(); await turn();
      assert.deepEqual([page.state.range, page.state.show], ['1940', 'dollars']);
    });
  } finally { page.state.range = '2015'; page.state.show = 'dollars'; await show({ fy: defaultYear }); }
});

test('without history.json: no ranges, no list of years, no "Since 1940" link, no chart at the end of the debt and interest sections, and the footer does not name OMB', async () => {
  const files = index.files;
  try {
    // The President's request is OMB's too: without it as well, nothing on the page is OMB's.
    index.files = { ...files, history: null, request: null };
    page.state.range = '1940'; // a range the page can no longer draw goes back to 2015
    await show({ fy: defaultYear });
    assert.equal($('history-controls').hidden, true);
    assert.equal(page.state.range, '2015');
    assert.ok(!jumpLinks().some(([href]) => href === '#history'), 'the jump row links the chart since 1940');
    assert.equal(chartLines().out.length - projectedDrawn(), finished.length);
    for (const id of ['debt-body', 'interest-body']) assert.equal($(id).find(withClass('sincechart')).length, 0, `#${id} has a chart since 1940`);
    assert.ok(!text($('footer')).includes('Office of Management and Budget'), 'the footer names OMB');
    const problems = [];
    await checkDebt(defaultYear, 'without history.json', problems);
    await checkInterest(defaultYear, 'without history.json', problems);
    none(problems, 'the sections without history.json');
  } finally { index.files = files; page.state.range = '2015'; await show({ fy: defaultYear }); }
  // With it, the footer names OMB: the page offers OMB's cards of the years before 2015, even with no section drawn and the chart since 2015.
  if (!hasHistory(historyFile())) return;
  assert.ok(text($('footer')).includes('the Office of Management and Budget (the Budget and its Historical Tables)'), 'with history.json the footer does not name OMB');
  const kept = Object.fromEntries(Object.entries(page.SECTIONS).map(([id, part]) => [id, { ...part }]));
  try {
    for (const part of Object.values(page.SECTIONS)) part.draw = async () => false;
    await show({ fy: defaultYear });
    assert.equal($('history-controls').hidden, false);
    assert.ok(text($('footer')).includes('Office of Management and Budget'), 'the list of OMB\'s years is offered and the footer does not name OMB');
  } finally { for (const [id, part] of Object.entries(kept)) Object.assign(page.SECTIONS[id], part); await show({ fy: defaultYear }); }
});

// ---- 2b'. The charts since 1940 at the end of the debt and interest sections ------------------------

/**
 * A chart of one amount a year since 1940, as drawn in `body`, against its view (`m`, or null where none should be drawn):
 * its size, its line run by run, the mark of the year on show, the changes of source, and what pointing at a year gives
 * and the pop-up a click opens, at the year on show, both ends, each side of every change of source and under each year label.
 */
async function checkSince(body, m, where, problems, svg = body.find(withClass('sincechart'))[0], size = null) {
  if (Boolean(svg) !== Boolean(m)) { problems.push(`${where}: the chart is ${svg ? 'drawn without its view' : 'not drawn'}`); return; }
  if (!svg) return;
  const c = sinceChart(m, screen.width, size);
  same(problems, where, 'the size of the chart', svg.attrs.viewBox, `0 0 ${c.width} ${c.height}`);
  // The line, run by run: CBO's projected years, and the step into them, dashed and fainter, and nothing else.
  same(problems, where, 'the line', svg.find(tag('path')).map((p) => [p.attrs.stroke, p.attrs.d, 'stroke-dasharray' in p.attrs, p.attrs['stroke-opacity'] ?? null]), c.runs.map((run) => [m.color, pathOf(run.points), run.dashed, run.dashed ? '0.6' : null]));
  const projected = (i) => Boolean(m.projected?.(i));
  for (const run of c.runs) run.points.slice(1).forEach((p, k) => { if (run.dashed !== (projected(p.i) || projected(run.points[k].i))) problems.push(`${where}: ${m.rows[run.points[k].i].fiscal_year} to ${m.rows[p.i].fiscal_year} is ${run.dashed ? '' : 'not '}dashed`); });
  // The band behind CBO's years, from between the newest finished year and the first projected one; none without them.
  const bands = svg.find((el) => el.tag === 'rect' && withClass('band')(el)), first = m.rows.findIndex((r, i) => projected(i));
  same(problems, where, 'the band behind a projection', bands.map((b) => Number(b.attrs.x).toFixed(1)), c.band ? [c.band.x.toFixed(1)] : []);
  if (first > 0 && c.band && !(c.points[first - 1].x < c.band.x && c.band.x < c.points[first].x)) problems.push(`${where}: the band does not start between ${m.rows[first - 1].fiscal_year} and ${m.rows[first].fiscal_year}`);
  same(problems, where, 'the mark of the year on show', svg.find((el) => el.tag === 'line' && 'stroke-dasharray' in el.attrs).map((el) => Number(el.attrs.x1).toFixed(1)), c.mark ? [c.mark.x.toFixed(1)] : []);
  same(problems, where, 'the amounts up the side', svg.find(tag('text')).filter((t) => t.attrs['text-anchor'] === 'end' && !withClass('seam')(t)).map(text), c.grid.map((g) => g.text));
  checkSeams(svg, m.seams, c.points.filter((p) => p.y !== null).map((p) => [m.rows[p.i].fiscal_year, p.x]), c.top, where, problems);
  for (const p of c.points) if (p.y !== null && !(p.x >= c.left - 1e-9 && p.x <= c.right + 1e-9 && p.y >= c.top - 1e-9 && p.y <= c.bottom + 1e-9)) problems.push(`${where}: ${m.rows[p.i].fiscal_year} is outside the plot`);
  svg.rect = { left: 0, top: 0, width: c.width, height: c.height };
  const hit = svg.children.find((el) => el.tag === 'rect' && el.attrs.style === 'cursor:pointer'), n = m.rows.length;
  const probe = [...new Set([m.mark, 0, n - 1, ...m.seams.flatMap((sm) => sm.at.map((fy) => m.rows.findIndex((r) => r.fiscal_year === fy))), ...c.labels.map((l) => c.at(l.x))].filter((i) => i !== null && i >= 0))];
  for (const i of probe) {
    hit.fire('pointermove', { clientX: c.points[i].x, clientY: 50 });
    same(problems, `${where} at ${m.rows[i].fiscal_year}`, 'the tooltip', readTip(), m.tip(i));
    page.closeSheet();
    hit.fire('click', { clientX: c.points[i].x, clientY: 50 });
    await turn(); await turn();
    same(problems, `${where} at ${m.rows[i].fiscal_year}`, 'the pop-up', readSheet(), sheetFor(m.sheet(i, m.needsYear(i) ? file(`fiscal-years/${m.rows[i].fiscal_year}.json`) : null)));
    page.closeSheet();
  }
  hit.fire('pointerleave');
  same(problems, where, 'the tooltip once the pointer has left', readTip(), null);
  for (let i = 0; i < n; i++) if (projected(i) && !/^CBO projection \(.*not money spent/.test(m.tip(i)[0])) problems.push(`${where}: the tooltip of ${m.rows[i].fiscal_year}, projected, does not begin by saying it is CBO's projection, not money spent`);
  // A ring of a past projection: a button of its own, for a finished year, whose tooltip and pop-up begin by saying what
  // it is and give Treasury's figure; its pop-up has that figure's row, from the year's own file.
  const rings = svg.find(withClass('ring'));
  same(problems, where, 'how many rings', rings.length, (m.rings ?? []).length);
  for (const [k, g] of rings.entries()) {
    const r = m.rings[k];
    if (!(r.fiscal_year <= lastFinished(index))) problems.push(`${where}: a ring for ${r.fiscal_year}, which is not finished`);
    g.fire('pointermove', { clientX: 1, clientY: 1 });
    same(problems, `${where} / ring ${r.fiscal_year}`, 'the tooltip', readTip(), r.tip);
    if (!/^CBO projection \(.*not money spent/.test(r.tip[0]) || !r.tip[2].startsWith("Treasury's figure: ")) problems.push(`${where} / ring ${r.fiscal_year}: the tooltip does not say what it is and give Treasury's figure`);
    g.fire('pointerleave');
    page.closeSheet();
    g.fire('click');
    await turn(); await turn();
    same(problems, `${where} / ring ${r.fiscal_year}`, 'the pop-up', readSheet(), sheetFor(r.sheet(file(`fiscal-years/${r.load}.json`))));
    page.closeSheet();
  }
}

// ---- 2c. The debt section -------------------------------------------------------------------------

const holdersFile = () => (fileOf(index, 'debt_holders') ? file(fileOf(index, 'debt_holders')) : null);
/** The debt section of one year as the view code builds it, apart from the page: the year, who holds the debt, and for a year in progress the year before. */
const debtOf = (fy) => {
  const year = file(`fiscal-years/${fy}.json`);
  return debtView(year, holdersFile(), !year.complete && years.includes(fy - 1) ? file(`fiscal-years/${fy - 1}.json`) : null);
};
const wordsOf = (parts) => parts.map((p) => (typeof p === 'string' ? p : p.text)).join('');
/** The rows of a block as the page should print them, in order: [sign,] label, amount. A list's second list follows its own rows. */
const rowsOf = (b) => (b.kind === 'split' ? b.parts.map((p) => [p.label, p.text])
  : b.kind === 'list' ? [...b.items.map((x) => [x.label, x.text]), ...(b.more ? [[b.more.label, b.more.text]] : []), ...(b.then ? rowsOf(b.then) : [])]
  : [...b.steps, b.end].map((x) => [x.sign, x.label, x.text]));
/**
 * The debt section as drawn for the year on show, against the view of the saved data: whether it is drawn, the lead, each
 * block's heading (title, day, amount), its rows and its note, the sentences after Table 6's steps, and the pop-up behind
 * every amount, opened one by one in the order they are drawn. Returns how many pop-ups were opened.
 */
async function checkDebt(fy, where, problems) {
  const model = debtOf(fy), body = $('debt-body'), chart = debtChartModel(page.hist.H, file(`fiscal-years/${fy}.json`), page.state.show, page.persp.P, cboOf());
  same(problems, where, 'whether the debt section is drawn', !$('debt').hidden, Boolean(model));
  if (!model) return 0;
  const blocks = model.blocks.flatMap((b) => [b, b.then].filter(Boolean));
  same(problems, where, 'the lead', text(body.find(withClass('lead'))[0]), wordsOf(model.lead));
  same(problems, where, 'the headings', body.find(tag('h3')).map((h3) => h3.children.map(text)), [...blocks.map((b) => [b.title, ...(b.when ? [b.when] : []), ...(b.head ? [b.head.text] : [])]), ...(chart ? [[chart.title, chart.when]] : [])]);
  same(problems, where, 'the rows', body.find((el) => el.tag === 'button' && withClass('row')(el)).map((b) => b.children.filter((c) => (c.tag === 'span' && !withClass('track')(c)) || c.tag === 'b').map(text)), model.blocks.flatMap(rowsOf));
  same(problems, where, 'the notes', body.find(withClass('note')).map(text), [...blocks.map((b) => b.note).filter(Boolean), ...(chart ? [chart.caption] : [])]);
  await checkSince(body, chart, `${where} / the chart since 1940`, problems);
  same(problems, where, 'the sentences after the steps', body.find(withClass('say')).map(text), model.blocks.filter((b) => b.kind === 'bridge').flatMap((b) => b.sentences.map(wordsOf)));
  const buttons = body.find(tag('button')), sheets = sheetsIn(model);
  if (buttons.length !== sheets.length) { problems.push(`${where}: ${buttons.length} amounts open a pop-up, the view has ${sheets.length}`); return 0; }
  buttons.forEach((b, i) => {
    page.closeSheet();
    b.fire('click');
    same(problems, `${where} / ${sheets[i].label}`, 'the pop-up', readSheet(), sheetFor(sheets[i]));
  });
  page.closeSheet();
  for (const bad of slips(body)) problems.push(`${where}: the debt section prints “${bad}”`);
  return buttons.length;
}

test('the debt section, in every year: the lead, headings, rows, notes and sentences are the view\'s, and every amount opens its pop-up', async () => {
  const problems = [];
  let opened = 0;
  for (const fy of years) {
    await show({ fy });
    opened += await checkDebt(fy, `${fy}`, problems);
    // The pop-up behind "Borrowed" links the section where it names Table 6, and the section is there.
    $('kpis').children[1].fire('click');
    const links = $('sheet').children.filter(withClass('desc')).flatMap((p) => p.find(tag('a'))).map((a) => a.attrs.href);
    if (links.includes('#debt') && $('debt').hidden) problems.push(`${fy}: "Borrowed" links the debt section, which is not drawn`);
    page.closeSheet();
  }
  assert.ok(opened > 0 || !years.some((fy) => debtOf(fy)), 'the saved data has a debt split and no pop-up of the debt section was opened');
  none(problems, 'the debt section does not print what the view gives');
  // A link in a pop-up to a section of the page closes the pop-up, so the section is not under it.
  $('kpis').children[1].fire('click');
  $('sheet').fire('click', { target: { closest: (selector) => (selector === 'a[href^="#"]' ? {} : null) } });
  assert.equal(readSheet().open, false, 'a link to a section left the pop-up open');
  $('kpis').children[1].fire('click');
  $('sheet').fire('click', { target: { closest: () => null } });
  assert.equal(readSheet().open, true, 'a click inside a pop-up that is not on such a link closed it');
  page.closeSheet();
});

test('the debt section without the file of who holds the debt: drawn without that list, and the footer does not name the Bulletin', async () => {
  const files = index.files;
  try {
    index.files = { ...files, debt_holders: null };
    const problems = [];
    for (const fy of [defaultYear, years.at(-1)]) {
      await show({ fy });
      await checkDebt(fy, `${fy} without holders`, problems);
      if ($('debt-body').find(tag('h3')).some((h3) => /^Who holds/.test(text(h3)))) problems.push(`${fy}: a list of holders is drawn without its file`);
      if (text($('footer')).includes('Treasury Bulletin')) problems.push(`${fy}: the footer names the Bulletin`);
    }
    none(problems, 'the debt section without holders');
  } finally { index.files = files; await show({ fy: defaultYear }); }
  // With the file, the footer names the Bulletin where the year on show lists who holds the debt from it.
  const listed = Boolean(debtOf(defaultYear)?.blocks.some((b) => b.id === 'holders'));
  assert.equal(text($('footer')).includes('Treasury Bulletin'), listed, `the footer ${listed ? 'does not name' : 'names'} the Bulletin`);
  assert.ok(listed || !fileOf(index, 'debt_holders') || !holdersFile().quarters.some((q) => q.detail || q.end_of_month === `${defaultYear}-09-30`), 'the file of holders has a quarter for the default year and no list is drawn');
});

// ---- 2d. Interest on the debt ---------------------------------------------------------------------

const ratesFile = () => (fileOf(index, 'interest_rates') ? file(fileOf(index, 'interest_rates')) : null);
/** The interest section of one year as the view code builds it, apart from the page. */
const interestOf = (fy, year = file(`fiscal-years/${fy}.json`)) => interestView(year, ratesFile());

/**
 * The interest section as drawn for the year on show, against the view of the saved data: whether it is drawn, the lead,
 * the headings, the steps, the notes, the sentence under the chart and its legend, every amount's pop-up (opened one by
 * one in the order drawn), and the chart: its size, its lines, the mark of the month on show, what pointing at a month
 * gives, and the pop-up a click on it opens. Returns how many pop-ups were opened.
 */
async function checkInterest(fy, where, problems, model = interestOf(fy), year = file(`fiscal-years/${fy}.json`)) {
  const body = $('interest-body'), chart = interestChartModel(page.hist.H, year, page.state.show, page.persp.P, cboOf());
  same(problems, where, 'whether the interest section is drawn', !$('interest').hidden, Boolean(model));
  if (!model) return 0;
  same(problems, where, 'the lead', text(body.find(withClass('lead'))[0]), model.lead ? model.lead.map(wordsOf).join(' ') : null);
  const blocks = [model.bridge, model.rates, chart].filter(Boolean);
  same(problems, where, 'the headings', body.find(tag('h3')).map((h3) => h3.children.map(text)), blocks.map((b) => [b.title, b.when]));
  same(problems, where, 'the steps', body.find((el) => el.tag === 'button' && withClass('row')(el)).map((b) => b.children.filter((c) => (c.tag === 'span' && !withClass('track')(c)) || c.tag === 'b').map(text)), model.bridge ? rowsOf(model.bridge) : []);
  same(problems, where, 'the notes', body.find(withClass('note')).map(text), [model.bridge?.note, model.missing, model.rates?.note, chart?.caption].filter(Boolean));
  await checkSince(body, chart, `${where} / the chart since 1940`, problems);
  same(problems, where, 'the sentence under the chart', body.find(withClass('say')).map(text), model.rates ? [wordsOf(model.rates.caption)] : []);
  same(problems, where, 'the legend', body.find(withClass('legend')).map((el) => el.children.map(text)), model.rates ? [model.rates.lines.map((l) => l.label)] : []);
  const buttons = body.find(tag('button')), sheets = sheetsOfInterest(model);
  if (buttons.length !== sheets.length) { problems.push(`${where}: ${buttons.length} amounts open a pop-up, the view has ${sheets.length}`); return 0; }
  buttons.forEach((b, i) => {
    page.closeSheet();
    b.fire('click');
    same(problems, `${where} / ${sheets[i].label}`, 'the pop-up', readSheet(), sheetFor(sheets[i]));
  });
  page.closeSheet();
  const svg = body.find(withClass('ratechart'))[0];
  if (Boolean(svg) !== Boolean(model.rates)) problems.push(`${where}: the rate chart is ${svg ? 'drawn without the rates' : 'not drawn'}`);
  if (svg) {
    const r = model.rates, c = rateChart(r, screen.width);
    same(problems, where, 'the size of the rate chart', svg.attrs.viewBox, `0 0 ${c.width} ${c.height}`);
    // The lines are the view's, run by run, through every month; the month on show is marked.
    same(problems, where, 'the lines of the rate chart', svg.find(tag('path')).map((p) => [p.attrs.stroke, p.attrs.d]), c.lines.flatMap((l) => l.runs.map((run) => [l.color, pathOf(run.points)])));
    const marks = svg.find((el) => el.tag === 'line' && 'stroke-dasharray' in el.attrs).map((el) => Number(el.attrs.x1));
    same(problems, where, 'the mark of the month on show', marks.map((x) => x.toFixed(1)), r.mark === null ? [] : [c.x(r.mark).toFixed(1)]);
    // Pointing at a month gives its rates; a click opens its pop-up. Checked at the month on show, the ends, and under each year label.
    svg.rect = { left: 0, top: 0, width: c.width, height: c.height };
    const hit = svg.children.at(-1);
    const probe = [...new Set([r.mark, 0, r.months.length - 1, ...c.labels.map((l) => c.at(l.x))].filter((i) => i !== null))];
    for (const i of probe) {
      hit.fire('pointermove', { clientX: c.x(i), clientY: 50 });
      same(problems, `${where} / rate chart at ${r.months[i].record_date}`, 'the tooltip', readTip(), r.tip(i));
      hit.fire('click', { clientX: c.x(i), clientY: 50 });
      same(problems, `${where} / rate chart at ${r.months[i].record_date}`, 'the pop-up', readSheet(), sheetFor(r.sheet(r.months[i])));
      page.closeSheet();
    }
    hit.fire('pointerleave');
    same(problems, where, 'the tooltip once the pointer has left the rate chart', readTip(), null);
  }
  for (const bad of slips(body)) problems.push(`${where}: the interest section prints “${bad}”`);
  return buttons.length;
}

test('the interest section, in every year: the lead, steps, notes, chart and sentence are the view\'s, and every amount and every month opens its pop-up', async () => {
  const problems = [];
  let opened = 0;
  for (const fy of years) {
    await show({ fy });
    opened += await checkInterest(fy, `${fy}`, problems);
    if (!$('interest').hidden && !jumpLinks().some(([href]) => href === '#interest')) problems.push(`${fy}: the interest section is drawn and the jump row does not link it`);
  }
  assert.ok(opened > 0 || !years.some((fy) => interestOf(fy)), 'the saved data has interest and no pop-up of the interest section was opened');
  none(problems, 'the interest section does not print what the view gives');
  // On a phone the chart is drawn to the column's width.
  try {
    setScreen(390);
    await show({ fy: defaultYear });
    const probs = [];
    await checkInterest(defaultYear, `${defaultYear} at 390`, probs);
    none(probs, 'the interest section at 390 pixels');
    const svg = $('interest-body').find(withClass('ratechart'))[0];
    if (svg) assert.ok(Number(svg.attrs.viewBox.split(' ')[2]) <= 390 - 2 * 16, 'the rate chart is wider than the column at 390 pixels');
  } finally { setScreen(1440); await show({ fy: defaultYear }); }
});

test('the interest section without the file of rates, and in a made-up year missing a line: no chart and no source it does not draw on; no steps, and a sentence in their place', async () => {
  const files = index.files;
  try {
    index.files = { ...files, interest_rates: null };
    const problems = [];
    for (const fy of [defaultYear, years.at(-1)]) {
      await show({ fy });
      await checkInterest(fy, `${fy} without rates`, problems, interestView(file(`fiscal-years/${fy}.json`), null));
      if ($('interest-body').find(withClass('ratechart')).length) problems.push(`${fy}: a rate chart is drawn without its file`);
      if (text($('footer')).includes('Average Interest Rates')) problems.push(`${fy}: the footer names the average interest rates`);
    }
    none(problems, 'the interest section without rates');
  } finally { index.files = files; await show({ fy: defaultYear }); }
  assert.ok(!fileOf(index, 'interest_rates') || text($('footer')).includes('Average Interest Rates on U.S. Treasury Securities'), 'with the file of rates the footer does not name them');
  // A year whose statement lacks the trust funds' line: the page draws the lead and the chart, and says why there are no steps.
  const year = structuredClone(file(`fiscal-years/${defaultYear}.json`));
  delete year.figures[TRUST];
  assert.equal(await page.SECTIONS.interest.draw(index, year, () => false), true);
  const problems = [];
  await checkInterest(defaultYear, 'made-up year without the trust funds\' line', problems, interestOf(defaultYear, year), year);
  none(problems, 'the interest section of a year missing a line');
  assert.equal($('interest-body').find(withClass('bridge')).length, 0, 'steps are drawn without one of their lines');
  assert.match(text($('interest-body')), /OpenGov has no figure for interest received by the government's own trust funds in this year's statement, so the steps/);
  await show({ fy: defaultYear });
});

test('at 390 pixels wide nothing is wider than the screen: the diagram and the chart are drawn to its width, and the rows that cannot wrap fit', async () => {
  // Node lays nothing out, so this checks what the page decides: the width it draws each picture to, and the rows the
  // stylesheet does not let wrap. The page itself was also opened in Chrome in a frame 390 pixels wide (December 2026).
  await withPerspective(madeUpPerspective(), async () => {
    setScreen(390);
    for (const fy of [defaultYear, years.at(-1)]) for (const mode of ['dollars', 'share', 'real', 'per_person']) {
      page.state.show = mode;
      await show({ fy });
      for (const id of ['flow', 'trend']) assert.ok(Number($(id).attrs.viewBox.split(' ')[2]) <= 390, `#${id} is drawn wider than the screen`);
      // The switch on one row: its four buttons, in the stylesheet's narrow font and padding, inside the page's margins.
      const narrow = /@media \(max-width: 760px\) \{[^\n]*\.seg button \{ padding: 5px (\d+)px; font-size: (\d+)px; \}/.exec(css);
      const [pad, size] = [Number(narrow[1]), Number(narrow[2])];
      const row = switches.filter((el) => 'show' in el.dataset).reduce((t, b) => t + text(b).length * 0.63 * size + 2 * pad, 6);
      assert.ok(row <= 390 - 2 * 16, `the switch needs about ${row.toFixed(0)} pixels`);
      // Each headline number, at its widest line in the stylesheet's narrow sizes, fits the screen; the row of three wraps (below) where they do not fit side by side.
      for (const b of $('kpis').children) {
        const wide = Math.max(...b.children.map((line) => text(line).length * 0.63 * (withClass('v')(line) ? 22 : 13)));
        assert.ok(wide <= 390 - 2 * 16, `${fy} ${mode}: “${b.children.map(text).join(' / ')}” needs about ${wide.toFixed(0)} pixels`);
      }
    }
    // The debt section is one column there, and its rows wrap their words rather than run off the screen.
    assert.match(css, /@media \(max-width: 760px\) \{[^@]*\.debt \.cols \{ grid-template-columns: minmax\(0, 1fr\); \}/);
    assert.doesNotMatch(css, /\.(debt|bridge|legend|ratechart|trust|trustchart|tbar)[^{}]*\{[^}]*(white-space: nowrap|text-overflow)/);
    // Since 1940, in every way of showing amounts: the chart of the gap and the charts at the end of the debt and interest sections fit.
    page.state.range = '1940';
    for (const mode of ['dollars', 'share', 'real', 'per_person']) {
      page.state.show = mode;
      await show({ fy: defaultYear });
      assert.ok(Number($('trend').attrs.viewBox.split(' ')[2]) <= 390, `the chart since 1940 is drawn wider than the screen in ${mode}`);
      for (const id of ['debt-body', 'interest-body', 'outlook-body']) for (const svg of $(id).find(withClass('sincechart'))) assert.ok(Number(svg.attrs.viewBox.split(' ')[2]) <= 390 - 2 * 16, `#${id}'s chart is wider than the column in ${mode}`);
    }
    // The outlook's three charts go one under another below 1100 pixels; on a phone the request is a card per purpose, its three amounts side by side, each labelled, the names wrapping.
    assert.match(css, /@media \(max-width: 1099px\) \{ \.outlook \.charts \{ grid-template-columns: minmax\(0, 1fr\); \} \}/);
    assert.match(css, /@media \(max-width: 760px\) \{[^@]*\.req \.r\.head \{ display: none; \}[^@]*\.req \.r \{ grid-template-columns: repeat\(3, minmax\(0, 1fr\)\);[^@]*\.req \.r \.name \{ grid-column: 1 \/ -1;[^@]*\.req \.c small \{ display: block;/);
    assert.doesNotMatch(css, /\.(req|outlook)[^{}]*\{[^}]*(white-space: nowrap|text-overflow)/);
    page.state.range = '2015';
    // The ranges and the list of years go under the heading, take the full width and wrap; the list's row fits.
    assert.match(css, /@media \(max-width: 760px\) \{ \.range \{ flex: 1 1 100%;/);
    assert.match(css, /\n\s*\.range \{ display: flex; flex-wrap: wrap;/);
    const narrowSeg = /@media \(max-width: 760px\) \{[^\n]*\.seg button \{ padding: 5px (\d+)px; font-size: (\d+)px; \}/.exec(css);
    const ranges = switches.filter((el) => 'range' in el.dataset).reduce((t, b) => t + text(b).length * 0.63 * Number(narrowSeg[2]) + 2 * Number(narrowSeg[1]), 6);
    assert.ok(ranges <= 390 - 2 * 16, `the two ranges need about ${ranges.toFixed(0)} pixels`);
    // The row wraps, so its label and the list each need to fit on a line of their own.
    for (const [what, need] of [['the label of the list', text($('history-year-k')).length * 0.63 * 14], ['the list', Math.max(...$('history-year').children.map((o) => text(o).length)) * 0.63 * 14 + 24 + 30]]) assert.ok(need <= 390 - 2 * 16, `${what} needs about ${need.toFixed(0)} pixels`);
    // The switch's buttons share the row at that width, the headline numbers wrap where they need to, and the jump row wraps.
    assert.match(css, /@media \(max-width: 760px\) \{[^\n]*\.show \.seg \{ flex: 1 1 100%; \}/);
    assert.match(css, /@media \(max-width: 760px\) \{[^\n]*\.kpis \{[^}]*flex-wrap: wrap;/);
    assert.match(css, /\.jumps \{[^}]*flex-wrap: wrap;/);
  });
});

// ---- 2d'. Where it is heading: CBO's projections, how past ones compared, and the President's request -----------

const projectionsFile = () => (fileOf(index, 'projections') ? file(fileOf(index, 'projections')) : null);
const requestFile = () => (fileOf(index, 'request') ? file(fileOf(index, 'request')) : null);
/** The outlook of one year as the view code builds it, apart from the page, in the way the page shows amounts now. */
const outlookOf = (fy) => outlookView(index, page.proj.Pr, requestFile(), page.hist.H, file(`fiscal-years/${fy}.json`), page.state.show, page.persp.P);
/** The width the outlook's small charts are drawn to: a third of the section's column (less the gaps) from 1100 pixels, the whole column below. */
const outlookWidth = (width) => { const page0 = Math.max(340, width), inner = Math.min(1280, page0) - 2 * Math.min(44, Math.max(16, page0 * 0.03)), cols = page0 >= 1100 ? 3 : 1; return (inner - (cols - 1) * 36) / cols; };
/**
 * The outlook as drawn for the year on show, against the view of the saved data: whether it is drawn, the lead, the line
 * on the switch, the words over the charts, each chart (at its size, as the charts since 1940 are checked), how past
 * projections compared, and the President's request, row by row. With `sheets`, every amount's pop-up too, opened one by
 * one in the order drawn: a pop-up that needs a year's own file loads it first.
 */
async function checkOutlook(fy, where, problems, { sheets = true } = {}) {
  const model = page.proj.Pr ? outlookOf(fy) : null, body = $('outlook-body');
  same(problems, where, 'whether the outlook is drawn', !$('outlook').hidden, Boolean(model));
  if (!model) return;
  same(problems, where, 'the lead', text(body.find(withClass('lead'))[0] ?? null), model.lead ? wordsOf(model.lead) : null);
  same(problems, where, 'the line on the switch', text(body.find(withClass('kept'))[0] ?? null), model.note);
  same(problems, where, 'the words over the charts', text(body.find(withClass('legend-words'))[0] ?? null), model.legend);
  const svgs = body.find(withClass('sincechart'));
  same(problems, where, 'the headings of the charts', body.find(withClass('charts'))[0]?.find(tag('h3')).map((h3) => h3.children.map(text)) ?? [], model.charts.map((m) => [m.title, m.when]));
  if (svgs.length !== model.charts.length) problems.push(`${where}: ${svgs.length} charts are drawn, the view has ${model.charts.length}`);
  else for (const [k, m] of model.charts.entries()) {
    const [, , w, h] = svgs[k].attrs.viewBox.split(' ').map(Number);
    if (Math.abs(w - Math.round(outlookWidth(screen.width))) > 0.5 || h !== (Math.max(340, screen.width) < 760 ? 220 : 240)) problems.push(`${where}: ${m.title} is drawn ${w} by ${h}`);
    await checkSince(body, m, `${where} / ${m.title}`, problems, svgs[k], { width: w, height: h });
  }
  // How past projections compared: a sentence each, in dollars, both amounts named.
  const past = body.find(withClass('past'))[0] ?? null;
  same(problems, where, 'how past projections compared', past ? [text(past.find(tag('h3'))[0]), past.find(withClass('say')).map(text)] : null, model.past ? [model.past.title, model.past.groups.flatMap((g) => g.sentences.map((x) => wordsOf(x.parts)))] : null);
  // The President's request: the heading, what it is, the columns, each purpose and each total with its three amounts (each labelled on a phone), and the note.
  const req = model.request, tables = body.find(withClass('req')), table = tables[0] ?? null;
  if (Boolean(req) !== Boolean(table)) problems.push(`${where}: the request is ${table ? 'drawn without its view' : 'not drawn'}`);
  if (req && table) {
    const block = body.find((el) => el.tag === 'div' && el.children.includes(table))[0];
    same(problems, where, 'the heading of the request', block.find(tag('h3'))[0].children.map(text), [req.title, req.when]);
    same(problems, where, 'what the request is', text(block.find(withClass('say'))[0]), req.banner);
    // Two tables, each with its own columns: the purposes, then the whole budget.
    same(problems, where, 'the tables of the request and their columns', tables.map((x) => [x.attrs['aria-label'], x.children[0].children.map(text)]), [[req.title, req.heads], [req.totalsTitle, req.totalHeads]]);
    same(problems, where, 'the rows of the request', tables.map((x) => x.children.slice(1).map((r) => [r.cls, ...r.children.map(text)])), [req.rows.map((r) => ['r', r.label, ...r.cells.map((c) => `${c.short ?? c.head}${c.text}`)]), req.totals.map((r) => ['r total', r.label, ...r.cells.map((c) => `${c.short ?? c.head}${c.text}`)])]);
    same(problems, where, 'the note under the request', text(block.find(withClass('note'))[0]), req.note);
  }
  for (const bad of slips(body)) problems.push(`${where}: the outlook prints “${bad}”`);
  if (!sheets) return;
  const buttons = body.find((el) => el.tag === 'button' && withClass('amt')(el)), parts = sheetsOfOutlook(model);
  if (buttons.length !== parts.length) { problems.push(`${where}: ${buttons.length} amounts open a pop-up, the view has ${parts.length}`); return; }
  for (const [k, b] of buttons.entries()) {
    const part = parts[k];
    if (text(b) !== part.text) problems.push(`${where}: amount ${k} is “${text(b)}”, should be “${part.text}”`);
    page.closeSheet();
    b.fire('click');
    await turn(); await turn();
    same(problems, `${where} / ${part.text}`, 'the pop-up', readSheet(), sheetFor(part.load ? part.sheet(file(`fiscal-years/${part.load}.json`)) : part.sheet));
    page.closeSheet();
  }
}

test('the outlook, in every year: the lead, the three charts, how past projections compared and the President\'s request are the view\'s, and every amount opens its pop-up, which begins by saying what it is where it is a projection or a request', async (t) => {
  if (!projectionsFile()) return t.skip('there is no projections.json');
  const problems = [];
  for (const fy of years) {
    await show({ fy });
    await checkOutlook(fy, `${fy}`, problems, { sheets: fy === defaultYear });
  }
  // What a projection's and a request's pop-ups begin with, as drawn.
  await show({ fy: defaultYear });
  const model = outlookOf(defaultYear), proposal = model.request ? [...model.request.rows, ...model.request.totals].flatMap((r) => r.cells.slice(2)) : [];
  for (const part of sheetsOfOutlook(model)) {
    const sheet = part.load ? part.sheet(file(`fiscal-years/${part.load}.json`)) : part.sheet;
    if (proposal.includes(part)) { if (!/proposal.*not law and not money spent/.test(sheet.banner ?? '')) problems.push(`the request's “${part.text}” does not say it is a proposal, not law`); }
    else if (sheet.banner && !/^CBO projection \(.*not money spent/.test(sheet.banner)) problems.push(`the pop-up of “${part.text}” begins “${sheet.banner}”`);
  }
  none(problems, 'the outlook does not draw what the view gives');
  assert.ok(page.uses.has('cbo'), 'the footer does not name CBO while the outlook is drawn');
});

test('the President\'s request at every width: each amount of total outlays, total receipts and the deficit sits under a heading that names what it is, whose figure and for which year; receipts and the deficit are never headed as spent or requested', async (t) => {
  if (!projectionsFile() || !requestFile()) return t.skip('there is no projections.json or request.json');
  // What the stylesheet shows: above 760 pixels the column headings, and not each amount's own label; at 760 and below, the other way round.
  assert.match(css, /\n\s*\.req \.c small \{ display: none; \}/);
  assert.match(css, /@media \(max-width: 760px\) \{[^@]*\.req \.r\.head \{ display: none; \}[^@]*\.req \.c small \{ display: block;/);
  const R = requestFile(), est = R.estimate_year, req = R.request_year;
  // What a heading claims an amount is, by its words; a total row is one of these, by its name (the third is the surplus or deficit).
  const CLAIMS = [['spent', /\b(spent|requested)\b/i], ['collected', /\bcollected\b/i], ['the balance', /\b(deficit|surplus)\b/i]];
  const kindOf = (name) => ({ 'Total outlays': 'spent', 'Total receipts': 'collected' }[name] ?? 'the balance');
  // Whose figure each column is, and for which year.
  const WHOSE = [[`OMB's estimate`, String(est)], ['Treasury', String(est)], ['', String(req)]];
  const problems = [];
  try {
    for (const width of [390, 760, 761, 1000, 1440]) {
      setScreen(width);
      await show({ fy: defaultYear });
      const rows = $('outlook-body').find(withClass('total'));
      if (rows.length !== outlookOf(defaultYear).request.totals.length) problems.push(`${width}: ${rows.length} total rows are drawn`);
      for (const row of rows) {
        const name = text(row.children[0]), kind = kindOf(name), table = row.parent;
        // The heading a reader sees over each amount: on a phone its own label; on a wider screen the nearest row of column headings above it, in its table.
        const above = table.children.slice(0, table.children.indexOf(row)).filter(withClass('head')).at(-1) ?? null;
        row.children.slice(1).forEach((cell, k) => {
          const heading = width <= 760 ? text(cell.find(tag('small'))[0] ?? null) : text(above?.children[k + 1] ?? null), where = `${width} pixels, ${name}, column ${k + 1}: “${heading}”`;
          if (!heading) { problems.push(`${where}: no heading`); return; }
          for (const [claim, words] of CLAIMS) if (words.test(heading) && claim !== kind) problems.push(`${where} heads an amount that is not ${claim}`);
          const [who, year] = WHOSE[k];
          if (!heading.includes(who) || !heading.includes(year)) problems.push(`${where} does not say it is ${who ? `${who}'s` : 'the request'} for ${year}`);
        });
      }
    }
  } finally { setScreen(1440); await show({ fy: defaultYear }); }
  none(problems, 'a total of the request under a heading untrue of it');
});

test('in real terms and per person the charts of the gap, the debt and interest have no projection, and the page says so: no band and nothing dashed but the mark of the year, the sentence over the chart of the gap and under the charts since 1940; the outlook is in dollars and says why', async (t) => {
  if (!projectionsFile()) return t.skip('there is no projections.json');
  const problems = [];
  try {
    for (const mode of ['real', 'per_person'].filter((m) => page.persp.on[m])) for (const range of ['2015', '1940']) {
      page.state.show = mode; page.state.range = range;
      await show({ fy: defaultYear });
      const where = `${mode} since ${range}`;
      // The outlook falls back to dollars, projection and all (checkOutlook, below); the other charts have none.
      const charts = [$('trend'), ...['debt-body', 'interest-body'].flatMap((id) => $(id).find(withClass('sincechart')))];
      for (const c of charts) {
        if (c.find((el) => withClass('band')(el)).length) problems.push(`${where}: a chart has a band behind a projection`);
        if (c.find((el) => el.tag === 'path' && 'stroke-dasharray' in el.attrs).length) problems.push(`${where}: a chart has a dashed line`);
      }
      if (!text($('timecap')).endsWith(NOT_CONVERTED)) problems.push(`${where}: the sentence over the chart of the gap does not say why there is no projection`);
      for (const id of ['debt-body', 'interest-body']) for (const note of $(id).find(withClass('note')).slice(-1)) if (!text(note).endsWith(NOT_CONVERTED)) problems.push(`${where}: #${id}'s chart since 1940 does not say why there is no projection`);
      if (!text($('outlook-body').find(withClass('kept'))[0] ?? null)?.startsWith(NOT_CONVERTED)) problems.push(`${where}: the outlook does not say why it is in dollars`);
      if (!$('trend-past').hidden) problems.push(`${where}: the past projections are given under a chart without them`);
      await checkOutlook(defaultYear, where, problems, { sheets: false });
    }
  } finally { page.state.show = 'dollars'; page.state.range = '2015'; await show({ fy: defaultYear }); }
  none(problems, 'a projection in real terms or per person');
});

test('under the chart of the gap, how CBO\'s past projections of the deficit compared: each sentence the view\'s, each amount opening its pop-up; with no past projection, nothing', async (t) => {
  if (!projectionsFile()) return t.skip('there is no projections.json');
  const problems = [];
  for (const range of ['2015', '1940']) {
    page.state.range = range;
    await show({ fy: defaultYear });
    const T = inMode().trend, el = $('trend-past');
    same(problems, range, 'the line under the chart', el.hidden ? null : text(el), T.past.length ? `How past projections compared: ${T.past.map((x) => wordsOf(x.parts)).join(' ')}` : null);
    const parts = T.past.flatMap((x) => x.parts.filter((p) => typeof p !== 'string')), buttons = el.find(tag('button'));
    same(problems, range, 'the amounts under the chart', buttons.map(text), parts.map((p) => p.text));
    for (const [k, b] of buttons.entries()) {
      page.closeSheet(); b.fire('click'); await turn(); await turn();
      same(problems, `${range} / ${parts[k].text}`, 'the pop-up', readSheet(), sheetFor(parts[k].load ? parts[k].sheet(file(`fiscal-years/${parts[k].load}.json`)) : parts[k].sheet));
    }
    page.closeSheet();
  }
  page.state.range = '2015';
  // Made up: no past projection saved.
  const Pr = page.proj.Pr, kept = Pr.track_record;
  try { Pr.track_record = []; await show({ fy: defaultYear }); assert.equal($('trend-past').hidden, true); assert.deepEqual($('trend-past').children, []); } finally { Pr.track_record = kept; await show({ fy: defaultYear }); }
  none(problems, 'the past projections under the chart of the gap');
});

test('the outlook\'s three charts: side by side from 1100 pixels, each a third of the section\'s column less the gaps; one under another below, each the whole column, and 220 high on a phone', async (t) => {
  if (!projectionsFile()) return t.skip('there is no projections.json');
  try {
    for (const width of [390, 760, 1099, 1100, 1440]) {
      setScreen(width);
      await show({ fy: defaultYear });
      const page0 = Math.max(340, width), column = Math.min(1280, page0) - 2 * Math.min(44, Math.max(16, page0 * 0.03));
      const sizes = $('outlook-body').find(withClass('sincechart')).map((svg) => svg.attrs.viewBox.split(' ').slice(2).map(Number));
      assert.ok(sizes.length, `${width}: no chart in the outlook`);
      for (const [w, h] of sizes) {
        assert.equal(w, Math.round(width >= 1100 ? (column - 2 * 36) / 3 : column), `${width}: a chart is ${w} wide`);
        assert.equal(h, width < 760 ? 220 : 240, `${width}: a chart is ${h} high`);
      }
    }
  } finally { setScreen(1440); await show({ fy: defaultYear }); }
});

/**
 * A chart with the keyboard: it can be reached with Tab, and in focus it shows a year as pointing does; Home and the right
 * arrow key reach every year drawn, one by one, each with the tooltip pointing at it gives, and the arrow keys stop at
 * the ends; Enter on a projected year (and, with `actual`, on that finished year) opens the pop-up a click there opens; the
 * tooltip goes when the chart loses focus. `tipOf(i)` and `sheetOf(i)` are the view's.
 */
async function checkKeys(hit, n, tipOf, sheetOf, projected, where, problems, actual = null) {
  if (hit?.attrs.tabindex !== '0') { problems.push(`${where}: the chart cannot be reached with the keyboard`); return; }
  page.closeSheet();
  hit.fire('focus');
  if (!readTip()) problems.push(`${where}: nothing is shown when the chart is in focus`);
  hit.fire('keydown', { key: 'Home' });
  for (let i = 0; i < n; i++) {
    if (i) hit.fire('keydown', { key: 'ArrowRight' });
    same(problems, `${where}, by the keyboard at ${i}`, 'the tooltip', readTip(), tipOf(i));
    if (!projected(i) && i !== actual) continue;
    hit.fire('keydown', { key: 'Enter' });
    await turn(); await turn();
    if (!$('sheet').classList.contains('open')) problems.push(`${where}: Enter at ${i} opens no pop-up`);
    else same(problems, `${where}, Enter at ${i}`, 'the pop-up', readSheet(), sheetFor(sheetOf(i)));
    page.closeSheet();
  }
  hit.fire('keydown', { key: 'ArrowRight' });
  same(problems, `${where}, the right arrow key at the end`, 'the tooltip', readTip(), tipOf(n - 1));
  hit.fire('keydown', { key: 'Home' }); hit.fire('keydown', { key: 'ArrowLeft' });
  same(problems, `${where}, the left arrow key at the start`, 'the tooltip', readTip(), tipOf(0));
  hit.fire('blur');
  same(problems, where, 'the tooltip once the chart has lost focus', readTip(), null);
}

test('CBO\'s projected years can be reached with the keyboard on every chart that draws them, as the finished years can: the chart of the gap in both ranges and two ways of showing amounts, the charts of the debt and interest since 1940, and the outlook\'s three', async (t) => {
  if (!projectionsFile()) return t.skip('there is no projections.json');
  const problems = [];
  let projectedSeen = 0;
  try {
    for (const mode of ['dollars', 'share'].filter((m) => m === 'dollars' || page.persp.on[m])) for (const range of ['2015', '1940']) {
      page.state.show = mode; page.state.range = range;
      await show({ fy: defaultYear });
      const T = inMode().trend, n = T.rows.length, projected = (i) => Boolean(T.projected?.(i));
      projectedSeen += T.rows.filter((r, i) => projected(i)).length;
      await checkKeys($('trend').children.at(-1), n, (i) => T.tip(i).filter((x) => x !== null && x !== undefined), (i) => T.sheet(i), projected, `the chart of the gap since ${range}, ${mode}`, problems);
    }
    page.state.show = 'dollars'; page.state.range = '2015';
    await show({ fy: defaultYear });
    const year = file(`fiscal-years/${defaultYear}.json`);
    const charts = [
      ...[['debt', debtChartModel], ['interest', interestChartModel]].map(([id, make]) => [`#${id}`, $(`${id}-body`).find(withClass('sincechart'))[0], make(page.hist.H, year, page.state.show, page.persp.P, cboOf())]),
      ...outlookOf(defaultYear).charts.map((m, k) => [m.title, $('outlook-body').find(withClass('sincechart'))[k], m]),
    ];
    for (const [name, svg, m] of charts) {
      if (!svg || !m) { problems.push(`${name}: the chart is not drawn`); continue; }
      const projected = (i) => Boolean(m.projected?.(i)), last = m.rows.findLastIndex((r, i) => !projected(i));
      projectedSeen += m.rows.filter((r, i) => projected(i)).length;
      const hit = svg.children.find((el) => el.tag === 'rect' && el.attrs.style === 'cursor:pointer');
      await checkKeys(hit, m.rows.length, (i) => m.tip(i), (i) => m.sheet(i, m.needsYear(i) ? file(`fiscal-years/${m.rows[i].fiscal_year}.json`) : null), projected, name, problems, last);
    }
  } finally { page.state.show = 'dollars'; page.state.range = '2015'; await show({ fy: defaultYear }); }
  assert.ok(projectedSeen > 0, 'no chart drew a projected year');
  none(problems, 'a year a pointer reaches and the keyboard does not');
});

test('without projections.json: no outlook and no link to it, no projection on any chart, no line of past projections, and the footer does not name CBO', async () => {
  const files = index.files;
  try {
    index.files = { ...files, projections: null };
    for (const range of ['2015', '1940']) {
      page.state.range = range;
      await show({ fy: defaultYear });
      assert.equal(page.proj.Pr, null);
      assert.equal($('outlook').hidden, true);
      assert.ok(!jumpLinks().some(([href]) => href === '#outlook'), 'the jump row links the outlook');
      for (const c of [$('trend'), ...['debt-body', 'interest-body'].flatMap((id) => $(id).find(withClass('sincechart')))]) assert.equal(c.find((el) => withClass('band')(el) || (el.tag === 'path' && 'stroke-dasharray' in el.attrs)).length, 0, 'a chart draws a projection');
      assert.equal(chartLines().out.length, range === '2015' ? finished.length : historyFile()?.years.length ?? finished.length);
      assert.equal($('trend-past').hidden, true);
      assert.ok(!/CBO|Congressional Budget Office/.test(text($('timecap')) + text($('footer'))), 'the page names CBO');
    }
  } finally { index.files = files; page.state.range = '2015'; await show({ fy: defaultYear }); }
  if (projectionsFile()) assert.ok(text($('footer')).includes('the Congressional Budget Office (projections)'), 'with projections.json the footer does not name CBO');
});

// ---- 2e. The Social Security and Medicare trust funds ----------------------------------------------

const trustFile = () => (fileOf(index, 'trust_funds') ? file(fileOf(index, 'trust_funds')) : null);
/** The trust funds section of one year and fund as the view code builds it, apart from the page. */
const trustOf = (fy, key, year = file(`fiscal-years/${fy}.json`)) => trustView(year, trustFile(), key);
const fundButtons = () => $('trust-funds-body').find(withClass('funds'))[0]?.children ?? [];
const pressedFund = () => fundButtons().findIndex((b) => b.attrs['aria-pressed'] === 'true');
const at3 = (v) => Number(v).toFixed(3);

/**
 * The trust funds section as drawn for the year and fund on show, against the view of the saved data: whether it is
 * drawn, the fund buttons, the lead, the notes, the chart's heading and legend, the links to the Trustees, every amount's
 * pop-up (opened one by one in the order drawn), and the chart: its size, each bar where the view puts it, the one
 * outlined, what pointing at each bar gives, and the pop-up a click or Enter on it opens. Returns how many pop-ups were opened.
 */
function checkTrust(fy, key, where, problems, model = trustOf(fy, key)) {
  const body = $('trust-funds-body');
  same(problems, where, 'whether the trust funds section is drawn', !$('trust-funds').hidden, Boolean(model));
  if (!model) return 0;
  const narrow = screen.width < 760, m = model.chart;
  same(problems, where, 'the fund buttons', fundButtons().map((b) => [text(b), b.attrs['aria-label'] ?? null, b.attrs['aria-pressed']]), model.funds.map((f) => [narrow ? f.short : f.label, narrow && f.short !== f.label ? f.label : null, String(f.pressed)]));
  same(problems, where, 'the lead', text(body.find(withClass('lead'))[0]), model.lead.map(wordsOf).join(' '));
  same(problems, where, 'the notes', body.find(withClass('note')).map(text), [...model.notes.map(wordsOf), m.missing, model.caption, textOf(model.trustees)].filter(Boolean));
  same(problems, where, 'the heading of the chart', body.find(tag('h3')).map((h3) => h3.children.map(text)), [[m.title, m.when]]);
  same(problems, where, 'the legend', body.find(withClass('legend')).map((el) => el.children.map(text)), m.legend ? [m.legend.map((l) => l.label)] : []);
  same(problems, where, 'the links to the Trustees', body.find(tag('a')).map((a) => a.attrs.href), hrefsOf(model.trustees));
  const buttons = body.find(withClass('amt')), sheets = sheetsOfTrust(model);
  if (buttons.length !== sheets.length) { problems.push(`${where}: ${buttons.length} amounts open a pop-up, the view has ${sheets.length}`); return 0; }
  buttons.forEach((b, i) => {
    page.closeSheet();
    b.fire('click');
    same(problems, `${where} / ${sheets[i].label}`, 'the pop-up', readSheet(), sheetFor(sheets[i]));
  });
  page.closeSheet();
  const svg = body.find(withClass('trustchart'))[0], c = holdingsChart(m, screen.width);
  if (!svg) { problems.push(`${where}: no chart`); return buttons.length; }
  same(problems, where, 'the size of the chart', svg.attrs.viewBox, `0 0 ${c.width} ${c.height}`);
  // Each bar where the view puts it, in the fund's colour, the year on show outlined and the year in progress faint.
  const groups = svg.find(withClass('tbar')), drawn = c.bars.filter(Boolean);
  same(problems, where, 'the bars', groups.map((g) => { const r = g.find(withClass('bar'))[0]; return [g.attrs['aria-label'], ...['x', 'y', 'width'].map((k) => at3(r.attrs[k])), at3(r.attrs.height), r.attrs.fill, r.attrs['fill-opacity'], r.attrs.stroke ?? null]; }),
    drawn.map((b) => [m.bars[b.i].label, at3(b.x), at3(b.y), at3(b.width), at3(Math.max(1, b.height)), m.color, b.faint ? '0.45' : '1', b.selected ? 'var(--fg)' : null]));
  same(problems, where, 'the years under the bars', svg.find(tag('text')).filter((t) => /^\d{4}$/.test(text(t))).map(text), c.labels.map((l) => l.text));
  // Pointing at a bar gives its year's money in and out; a click, or Enter, opens its pop-up; leaving it hides the tooltip.
  groups.forEach((g, k) => {
    const bar = m.bars[drawn[k].i], at = `${where} / the bar of ${bar.fy}`;
    g.fire('pointermove', { clientX: 10, clientY: 10 });
    same(problems, at, 'the tooltip', readTip(), bar.tip);
    g.fire('pointerleave');
    same(problems, at, 'the tooltip once the pointer has left', readTip(), null);
    g.fire('click');
    same(problems, at, 'the pop-up', readSheet(), sheetFor(bar.sheet));
    page.closeSheet();
    g.fire('keydown', { key: 'Enter' });
    same(problems, at, 'the pop-up Enter opens', readSheet(), sheetFor(bar.sheet));
    page.closeSheet();
    if (g.attrs.tabindex !== '0' || g.attrs.role !== 'button') problems.push(`${at}: the bar cannot be reached with the keyboard`);
  });
  for (const bad of slips(body)) problems.push(`${where}: the trust funds section prints “${bad}”`);
  return buttons.length + groups.length;
}

test('the trust funds section, in every year and for every fund: the buttons, lead, notes, chart and links are the view\'s, and every amount and every bar opens its pop-up', async () => {
  const problems = [];
  let opened = 0;
  const keys = trustFile()?.funds.map((f) => f.key) ?? [];
  try {
    for (const fy of years) {
      await show({ fy });
      if (!keys.length) { checkTrust(fy, null, `${fy}`, problems); continue; }
      for (const [i, key] of keys.entries()) {
        fundButtons()[i].fire('click');
        opened += checkTrust(fy, key, `${fy} ${key}`, problems);
      }
      if (!$('trust-funds').hidden && !jumpLinks().some(([href]) => href === '#trust-funds')) problems.push(`${fy}: the trust funds section is drawn and the jump row does not link it`);
    }
  } finally { fundButtons()[0]?.fire('click'); }
  assert.ok(opened > 0 || !trustFile(), 'the saved data has trust funds and no pop-up of the section was opened');
  none(problems, 'the trust funds section does not print what the view gives');
});

test('the punctuation after an amount stays on the amount\'s line in every section: the two are held in one span that does not wrap', async () => {
  // A browser may break a line after a button, which would leave ", " at the start of the next line, away from its amount.
  assert.match(css, /\n\s*\.glue \{ white-space: nowrap; \}/);
  const problems = [];
  let glued = 0;
  for (const fy of [defaultYear, years.at(-1)]) {
    await show({ fy });
    for (const id of ['debt-body', 'interest-body', 'trust-funds-body']) {
      for (const el of [$(id), ...$(id).find(() => true)]) {
        el.children.forEach((c, i) => {
          const before = el.children[i - 1];
          if (!withClass('glue')(el) && c instanceof Text && /^[,.;:)]/.test(c.data) && before?.tag === 'button') problems.push(`${fy} #${id}: “${c.data.slice(0, 20)}” follows “${text(before)}” outside a span that keeps them together`);
        });
        if (withClass('glue')(el)) {
          glued++;
          if (el.children.length !== 2 || el.children[0].tag !== 'button' || !/^[,.;:)]+$/.test(text(el.children[1]))) problems.push(`${fy} #${id}: a span holds “${text(el)}”`);
        }
      }
    }
  }
  assert.ok(glued > 0, 'no amount on the page is followed by punctuation');
  none(problems, 'punctuation after an amount');
});

test('pressing a fund: the buttons stay where they are, an open pop-up closes, the choice is kept when the year changes; on a phone the buttons give short names, and the full name to a screen reader', async (t) => {
  if (!trustFile()) return t.skip('there is no trust-funds.json');
  const keys = trustFile().funds.map((f) => f.key), other = years.find((fy) => fy !== defaultYear);
  try {
    await show({ fy: defaultYear });
    const before = fundButtons();
    $('trust-funds-body').find(withClass('amt'))[0].fire('click');
    assert.equal(readSheet().open, true);
    before.at(-1).fire('click');
    assert.equal(readSheet().open, false, 'a pop-up stayed open when another fund was pressed');
    assert.ok(fundButtons().length === before.length && fundButtons().every((b, i) => b === before[i]), 'the buttons were drawn again');
    assert.equal(pressedFund(), keys.length - 1);
    const problems = [];
    checkTrust(defaultYear, keys.at(-1), `${defaultYear} after a press`, problems);
    await show({ fy: other });
    assert.equal(pressedFund(), keys.length - 1, 'the fund was lost when the year changed');
    checkTrust(other, keys.at(-1), `${other} with the fund kept`, problems);
    // A phone: short names, which fit two to a row inside the page's margins; the full name for a screen reader.
    setScreen(390);
    await show({ fy: defaultYear });
    checkTrust(defaultYear, keys.at(-1), `${defaultYear} at 390`, problems);
    none(problems, 'the trust funds section after a press and at 390 pixels');
    const narrow = /@media \(max-width: 760px\) \{[^\n]*\.seg button \{ padding: 5px (\d+)px; font-size: (\d+)px; \}/.exec(css);
    for (const b of fundButtons()) assert.ok(text(b).length * 0.63 * Number(narrow[2]) + 2 * Number(narrow[1]) <= (390 - 2 * 16) / 2 - 3, `“${text(b)}” does not fit half the row`);
    assert.match(css, /@media \(max-width: 760px\) \{\n\s*\.trust \.funds \{ display: grid; grid-template-columns: 1fr 1fr; width: 100%; \}/);
    const svg = $('trust-funds-body').find(withClass('trustchart'))[0];
    assert.ok(Number(svg.attrs.viewBox.split(' ')[2]) <= 390 - 2 * 16, 'the chart is wider than the column at 390 pixels');
    assert.equal(svg.attrs.viewBox.split(' ')[3], '220', 'the chart is not 220 high on a phone');
  } finally { setScreen(1440); await show({ fy: defaultYear }); fundButtons()[0]?.fire('click'); }
  assert.equal(pressedFund(), 0);
});

test('the trust funds section without its file is not drawn or linked; a year the file does not have says so and still draws the chart', async () => {
  const files = index.files;
  try {
    index.files = { ...files, trust_funds: null };
    await show({ fy: defaultYear });
    assert.equal($('trust-funds').hidden, true, 'drawn without its file');
    assert.ok(!jumpLinks().some(([href]) => href === '#trust-funds'), 'linked without its file');
  } finally { index.files = files; await show({ fy: defaultYear }); }
  if (!trustFile()) return;
  // A year after the newest in the file: the lead says there is no Table 8 for it; the chart outlines no bar.
  const year = { ...structuredClone(file(`fiscal-years/${defaultYear}.json`)), fiscal_year: 2099 };
  assert.equal(await page.SECTIONS['trust-funds'].draw(index, year, () => false), true);
  const problems = [];
  checkTrust(2099, trustFile().funds[0].key, 'made-up year 2099', problems, trustOf(2099, trustFile().funds[0].key, year));
  none(problems, 'the trust funds section of a year the file does not have');
  assert.match(text($('trust-funds-body').find(withClass('lead'))[0]), /^OpenGov has no Table 8 for fiscal year 2099/);
  assert.ok(!$('trust-funds-body').find(withClass('bar')).some((r) => r.attrs.stroke), 'a bar is outlined for a year the file does not have');
  await show({ fy: defaultYear });
});

// ---- 3. The maps ----------------------------------------------------------------------------------

const NO_DATA = 'var(--line)';
const isHatch = (fill) => /^url\(#below-/.test(fill ?? '');
const isColour = (fill) => /^rgb\(/.test(fill ?? '');
/** How bright a colour of the dark scale is. The scale runs from dark to bright, so more money never has a lower number. */
const brightness = (fill) => fill.match(/\d+/g).map(Number).reduce((a, b) => a + b, 0);
const formatFor = (mode) => (v) => (mode === 'total' ? money(v) : dollars(v));
const measure = (mode) => (mode === 'total' ? 'amount' : 'per_person');
/**
 * A state's federal money per person, worked out here: the amount divided by the Census Bureau's estimate of its
 * population in the year's file. A place the file gives no estimate for has no figure. A file without estimates keeps
 * USAspending.gov's figure on the 2020 count. Counties are not changed: they keep the 2020 count.
 */
const perPersonOf = (st, data) => (data.population_estimates ? (st.population_estimate > 0 ? st.amount / st.population_estimate : null) : st.per_person);
/** The rows of the national map as the test expects them drawn: per person is perPersonOf(). */
const nationalRows = (data) => data.states.map((st) => ({ ...st, per_person: perPersonOf(st, data) }));
/** Where a map's colours stop, worked out from the values: at the largest, or at the next when the largest is more than twice it. */
function capOf(rows, key) {
  const above = rows.filter((r) => r[key] > 0).sort((a, b) => b[key] - a[key]);
  const top = above.length ? scaleTop(above.map((r) => r[key])) : 1;
  return above.length && top < above[0][key] ? { at: top, above: above.filter((r) => r[key] > top).map((r) => r.name) } : null;
}
/** The shapes of a map, by the name each is read out under. An area drawn twice (an outline and a square) has two. */
const shapesOf = (stage) => { const by = new Map(); for (const el of stage.find(withClass('state'))) { const name = el.attrs['aria-label'].replace(/: [^:]*$/, ''); by.set(name, [...(by.get(name) ?? []), el]); } return by; };
const labelsOf = (stage) => stage.find(withClass('map-labels'))[0].children.map((g) => g.children.map(text));

/**
 * One map as drawn, against the rows it was given. `outlined` are the rows the outline file has an outline for,
 * `others` the names of outlines no row was given for. Returns how many areas are hatched.
 */
function checkMap(stage, outlined, others, mode, where, problems) {
  const key = measure(mode), format = formatFor(mode), shapes = shapesOf(stage);
  const withData = outlined.filter((r) => typeof r[key] === 'number'), cap = capOf(withData, key);
  const top = cap ? cap.at : Math.max(...withData.map((r) => r[key]), 0);
  const fills = [];
  for (const r of outlined) {
    const drawn = shapes.get(r.name) ?? [];
    if (!drawn.length) { problems.push(`${where}: ${r.name} has an outline and a row, and is not drawn under its name`); continue; }
    for (const el of drawn) {
      const fill = el.style.fill, v = r[key];
      if (typeof v !== 'number') { if (fill !== NO_DATA || el.attrs['aria-label'] !== `${r.name}: no data`) problems.push(`${where}: ${r.name} has no figure and is drawn as ${fill}, “${el.attrs['aria-label']}”`); continue; }
      // A row with a number is data, whatever the number: its area is coloured or hatched and says its amount.
      if (el.attrs['aria-label'] !== `${r.name}: ${format(v)}`) problems.push(`${where}: ${r.name} is read out as “${el.attrs['aria-label']}”, its figure is ${format(v)}`);
      if (v < 0 ? !isHatch(fill) : !isColour(fill)) problems.push(`${where}: ${r.name} (${v}) is filled ${fill}`);
      if (v >= 0) fills.push([v, fill, r.name]);
    }
    if (new Set(drawn.map((el) => el.style.fill)).size > 1) problems.push(`${where}: the shapes of ${r.name} are not one colour`);
  }
  for (const name of others) for (const el of shapes.get(name) ?? []) if (el.style.fill !== NO_DATA) problems.push(`${where}: ${name} has no row and is filled ${el.style.fill}`);
  // More money is never darker; everything at or above the place the colours stop has the legend's top colour, and nothing has the colour of "no data".
  fills.sort((a, b) => a[0] - b[0]);
  fills.forEach(([v, fill, name], i) => { if (i && brightness(fill) < brightness(fills[i - 1][1])) problems.push(`${where}: ${name} (${v}) is darker than ${fills[i - 1][2]} (${fills[i - 1][0]})`); });
  for (const [v, fill, name] of fills) if (v >= top && top > 0 && fill !== asRgb(LEGEND.dark[2])) problems.push(`${where}: ${name} is at the top of the scale and is filled ${fill}, the legend ends at ${asRgb(LEGEND.dark[2])}`);
  return [...shapes.values()].flat().filter((el) => isHatch(el.style.fill)).length;
}

test('the national map, in every year and both measures: every row with an outline is drawn with its figure, the District of Columbia among them', async () => {
  const problems = [];
  for (const fy of awardYears) for (const mode of ['total', 'per_person']) {
    await show({ fy, mode });
    const data = file(`states/${fy}.json`), where = `${fy} ${mode}`, key = measure(mode), format = formatFor(mode);
    const outlined = nationalRows(data).filter((st) => outlineId(st.name)), off = data.states.filter((st) => !outlineId(st.name));
    const others = ATLAS.map(([, name]) => name).filter((name) => !outlined.some((st) => placeKey(st.name) === placeKey(name)));
    checkMap($('mapstage'), outlined, others, mode, where, problems);
    // A row with no outline (a territory) is not on the map under any name.
    const shapes = shapesOf($('mapstage'));
    for (const st of off) if (shapes.has(st.name)) problems.push(`${where}: ${st.name} has no outline and is on the map`);
    // The sentences beside the map are about the map as drawn: what is counted, what is not, and where the colours stop.
    const when = awardsWhen(data).replace(/^ /, ', ');
    same(problems, where, 'the sentence over the map', text($('landcap')), [`${mode === 'total' ? 'Federal money by state' : 'Federal money per resident'}${when}.`, 'Brighter means more.', capNote(capOf(outlined, key), format)].filter(Boolean).join(' '));
    same(problems, where, 'the note under the map', text($('landnote')), landNote(data, (name) => Boolean(outlineId(name)), lateAwards(data)).text);
    // The largest areas carry a label with their figure; no label names a place that is not a row.
    for (const [name, value] of labelsOf($('mapstage'))) {
      const st = outlined.find((x) => x.name === name || x.code === name);
      if (!st) problems.push(`${where}: a label names “${name}”`);
      else if (value !== undefined && value !== format(st[key])) problems.push(`${where}: the label of ${name} says ${value}, its figure is ${format(st[key])}`);
    }
    for (const id of ['mapstage', 'landcap', 'landnote']) for (const bad of slips($(id))) problems.push(`${where}: #${id} prints “${bad}”`);
    // The District of Columbia: its outline is matched whatever capitals the row uses, and it has a square of its own.
    const dc = data.states.find((st) => placeKey(st.name) === placeKey(DC));
    if (!dc) { problems.push(`${where}: the saved data has no row for the District of Columbia`); continue; }
    const drawn = shapes.get(dc.name) ?? [];
    same(problems, where, 'the shapes of the District of Columbia', drawn.map((el) => el.tag).sort(), ['path', 'rect']);
    if (!labelsOf($('mapstage')).some(([name]) => name === dc.code)) problems.push(`${where}: the square is not labelled ${dc.code}`);
    if (!text($('landnote')).includes('and the District of Columbia')) problems.push(`${where}: the note under the map does not count the District of Columbia`);
  }
  none(problems, 'the national map does not show the saved rows');
});

test('the sentence over the national map says where the colours stop when the map reports that they stop short', async () => {
  // Whether one state is more than twice the next depends on the saved data (none is today), so here the map is made to report it, and then not to.
  await show({ fy: defaultYear, mode: 'per_person' });
  const map = page.mapState.map, update = map.update;
  try {
    map.update = (...args) => ({ ...update(...args), capped: { at: 44935.2, above: ['North Zed'] } });
    await show({ fy: defaultYear, mode: 'per_person' });
    assert.ok(text($('landcap')).endsWith(' Brighter means more. The colours stop at $44,935: North Zed is above that and has the top colour.'), text($('landcap')));
    await show({ fy: defaultYear, mode: 'total' });
    assert.ok(text($('landcap')).endsWith(' Brighter means more. The colours stop at $44,935: North Zed is above that and has the top colour.'), text($('landcap')));
    map.update = (...args) => ({ ...update(...args), capped: null });
    await show({ fy: defaultYear, mode: 'total' });
    assert.ok(text($('landcap')).endsWith('. Brighter means more.'), text($('landcap')));
  } finally { map.update = update; }
});

test('in the light theme the map runs from light to dark, as its legend does, and the sentence over it says darker means more', async () => {
  // The page is dark today and has no switch. Its stylesheet and its map have a light theme all the same, and the sentence must follow it.
  try {
    document.documentElement.dataset.theme = 'light';
    await show({ fy: defaultYear, mode: 'total' });
    const rows = file(`states/${defaultYear}.json`).states.filter((st) => outlineId(st.name) && st.amount > 0).sort((a, b) => b.amount - a.amount);
    const fill = (st) => shapesOf($('mapstage')).get(st.name)[0].style.fill;
    assert.equal(fill(rows[0]), asRgb(LEGEND.light[2]), 'the place with the most money does not have the last colour of the light legend');
    assert.ok(brightness(fill(rows[0])) < brightness(fill(rows.at(-1))), 'the place with the most money is not darker than the place with the least');
    assert.ok(/\. Darker means more\.( |$)/.test(text($('landcap'))) && !/Brighter/.test(text($('landcap'))), text($('landcap')));
  } finally { document.documentElement.dataset.theme = 'dark'; await show({ fy: defaultYear, mode: 'total' }); }
  assert.ok(/\. Brighter means more\.( |$)/.test(text($('landcap'))) && !/Darker/.test(text($('landcap'))), text($('landcap')));
});

test('the square for the District of Columbia opens its page, and so does the unseen area around it, which is wide enough for a finger at any width', async () => {
  for (const width of [320, 390, 760, 1440]) {
    try {
      setScreen(width);
      await show({ fy: defaultYear, mode: 'total' });
      const data = file(`states/${defaultYear}.json`), dc = data.states.find((st) => placeKey(st.name) === placeKey(DC));
      const stage = $('mapstage'), square = stage.find((el) => el.tag === 'rect' && withClass('state')(el))[0], around = stage.find(withClass('map-hit'))[0];
      const scale = mapWidth(width) / 975; // CSS pixels for each unit of the map
      const box = (el) => ['x', 'y', 'width', 'height'].map((k) => Number(el.attrs[k]));
      const [sx, sy, sw, sh] = box(square), [ax, ay, aw, ah] = box(around);
      // As seen: the square itself is the same on every screen. Only the area around it changes with the width.
      assert.deepEqual([sw, sh], [13, 13], `${width}`);
      assert.ok(aw * scale >= 44 - 1e-9 && ah * scale >= 44 - 1e-9, `${width} wide: the area around the square is ${(aw * scale).toFixed(1)} by ${(ah * scale).toFixed(1)} pixels`);
      assert.ok(ax <= sx && ay <= sy && ax + aw >= sx + sw && ay + ah >= sy + sh, `${width}: the area does not hold the square`);
      assert.ok(Math.abs((ax + aw / 2) - (sx + sw / 2)) < 1e-6 && Math.abs((ay + ah / 2) - (sy + sh / 2)) < 1e-6, `${width}: the area is not centred on the square`);
      // Pointing at either gives the District's name and figure, and a click on either opens its page.
      for (const target of [square, around]) {
        await show({ fy: defaultYear, mode: 'total' });
        assert.equal($('statepanel').hidden, true);
        target.fire('pointermove', { clientX: 100, clientY: 100 });
        assert.deepEqual(readTip(), [dc.name, money(dc.amount)], `${width}`);
        target.fire('click');
        await turn();
        assert.equal($('statepanel').hidden, false, `${width}: the page of the District of Columbia did not open`);
        assert.equal(text($('st-name')), dc.name);
        // It is ranked among the places on the map: the 50 states and itself.
        const ranked = data.states.filter((st) => st.amount > 0 && outlineId(st.name)).sort((a, b) => b.amount - a.amount);
        $('st-kpis').children[0].fire('click');
        assert.deepEqual(readSheet().chips, [`${dollars(perPersonOf(dc, data))} per person`, `#${ranked.indexOf(dc) + 1} of ${ranked.length} by total`]);
        page.closeSheet();
      }
      // "All states" closes the page again, and a pop-up of the state's with it.
      $('st-kpis').children[0].fire('click');
      $('st-close').fire('click');
      assert.deepEqual([$('statepanel').hidden, page.stateView.name, readSheet().open], [true, null, false]);
    } finally { setScreen(1440); }
  }
});

// ---- A map drawn from made-up outlines and rows, so each rule is covered whatever the saved data holds ----

/** A national map of three large made-up states and a small district, as wide as `width` pixels on the page. */
function smallMap({ width = 975, rows, mode = 'total', labels = 6, theme = 'dark' } = {}) {
  const stage = new Node('div');
  stage.rect = { left: 0, top: 0, width, height: 0 };
  const picked = [], tips = [];
  const outlines = [outline('91', 'North Zed', [100, 100, 200, 100]), outline('92', 'South Zed', [100, 300, 200, 100]), outline('93', 'East Zed', [500, 100, 200, 100]), outline('94', 'District of Zed', [600, 400, 4, 5])];
  const map = drawMap(stage, { features: outlines }, { labels, onPick: (d) => picked.push(d), tip: (e, name, value) => tips.push([name, value]), hideTip: () => tips.push(null), format: (v, m) => formatFor(m)(v) });
  const result = rows ? map.update(rows, mode, theme) : null;
  return { stage, map, result, picked, tips, svg: stage.children[0] };
}

test('made-up map: a row is matched to its outline by name whatever its capitals, and a row or an outline without a partner is said to have no data', () => {
  for (const spelling of ['District of Zed', 'District Of Zed', 'DISTRICT OF ZED', 'district of zed']) {
    const { stage, map } = smallMap({ rows: [{ name: 'North Zed', code: 'NZ', amount: 50 }, { name: spelling, code: 'DZ', amount: 20 }, { name: 'Zed Islands', code: 'ZI', amount: 9 }] });
    const shapes = shapesOf(stage);
    // The district is drawn with its figure under the row's own spelling, on both of its shapes.
    assert.deepEqual((shapes.get(spelling) ?? []).map((el) => [el.tag, el.attrs['aria-label'], isColour(el.style.fill)]), [['path', `${spelling}: $20`, true], ['rect', `${spelling}: $20`, true]], spelling);
    assert.deepEqual([map.has(spelling), map.has('North Zed'), map.has('Zed Islands'), map.idOf(spelling)], [true, true, false, '94']);
    // Outlines with no row: grey, "no data", and a click does nothing. A row with no outline is not drawn.
    assert.deepEqual(shapes.get('South Zed').map((el) => [el.attrs['aria-label'], el.style.fill]), [['South Zed: no data', NO_DATA]]);
    assert.ok(!shapes.has('Zed Islands'));
  }
  const { stage, picked, tips } = smallMap({ rows: [{ name: 'North Zed', amount: 50 }] });
  const south = shapesOf(stage).get('South Zed')[0];
  south.fire('click'); south.fire('keydown', { key: 'Enter' }); south.fire('pointermove');
  assert.deepEqual([picked, tips], [[], [null]]);
});

test('made-up map: Enter or Space on an area opens it as a click does, and the tooltip goes when the pointer leaves the area', () => {
  const { stage, picked, tips } = smallMap({ rows: [{ name: 'North Zed', code: 'NZ', amount: 50 }, { name: 'District of Zed', code: 'DZ', amount: 20 }] });
  const north = shapesOf(stage).get('North Zed')[0], [, square] = shapesOf(stage).get('District of Zed'), around = stage.find(withClass('map-hit'))[0];
  for (const target of [north, square, around]) {
    target.fire('pointermove');
    assert.deepEqual(tips.at(-1), [target === north ? 'North Zed' : 'District of Zed', target === north ? '$50' : '$20']);
    target.fire('pointerleave');
    assert.equal(tips.at(-1), null, 'the tooltip was left on the page');
  }
  // The tooltip gives the figure in the measure on show: forty cents in total keeps its cents, forty cents a person is whole dollars.
  for (const [mode, shown] of [['total', '$0.40'], ['per_person', '$0']]) {
    const small = smallMap({ rows: [{ name: 'North Zed', amount: 0.4, per_person: 0.4 }], mode });
    shapesOf(small.stage).get('North Zed')[0].fire('pointermove');
    assert.deepEqual(small.tips.at(-1), ['North Zed', shown]);
  }
  // The keyboard reaches an area (it is a button that can be tabbed to), and Enter or Space opens it. Other keys do nothing.
  assert.deepEqual([north.attrs.tabindex, north.attrs.role, square.attrs.tabindex, square.attrs.role], ['0', 'button', '0', 'button']);
  for (const key of ['Enter', ' ', 'a', 'Tab', 'Escape']) for (const target of [north, square]) target.fire('keydown', { key });
  assert.deepEqual(picked.map((d) => d.name), ['North Zed', 'District of Zed', 'North Zed', 'District of Zed']);
});

test('made-up map: a new map appears in its colours at once, and only a change of colour fades', () => {
  const rows = [{ name: 'North Zed', code: 'NZ', amount: 50 }, { name: 'South Zed', code: 'SZ', amount: 30 }, { name: 'District of Zed', code: 'DZ', amount: 20 }];
  for (const width of [0, 390, 1440]) {
    fades.length = 0; // nothing is fading before the map is made
    const { stage, map } = smallMap({ width, rows });
    // The browser draws the page. Every area was coloured before the map was measured, so none starts from black.
    assert.deepEqual(paint(stage).map((el) => el.attrs['aria-label']), [], `${width} wide: areas fade in when the map is first drawn`);
    // The same figures again (the reader pressed the year already on show): nothing moves.
    map.update(rows, 'total', 'dark');
    assert.deepEqual(paint(stage), []);
    // Another year's figures: the areas whose colour changes fade to it, and that is all. South Zed's amount, and so its colour, is the same.
    map.update([{ name: 'North Zed', amount: 50 }, { name: 'South Zed', amount: 30 }, { name: 'East Zed', amount: 40 }], 'total', 'dark');
    assert.deepEqual(paint(stage).map((el) => el.attrs['aria-label']).sort(), ['District of Zed: no data', 'District of Zed: no data', 'East Zed: $40']);
  }
});

test('made-up map: an outline too small to see gets a square beside it, the same colour and the same click, with an unseen area around it for a finger', () => {
  const rows = [{ name: 'North Zed', code: 'NZ', amount: 50 }, { name: 'District Of Zed', code: 'DZ', amount: 20 }];
  for (const width of [240, 320, 374, 600, 975, 1222.4, 1600]) {
    const { stage, svg, picked, tips } = smallMap({ width, rows });
    const [, under, outlines, squares] = svg.children; // after the hatching pattern: the areas under the outlines, the outlines, the squares
    const paths = outlines.children, small = paths.find((el) => el.attrs['aria-label'].startsWith('District'));
    const [lead, square] = squares.children, around = under.children[0];
    // Only the district has a square: 13 units across, 52 to the east of its outline, joined to it by a line.
    assert.deepEqual([squares.children.map((el) => el.tag), under.children.map((el) => el.tag)], [['line', 'rect'], ['rect']]);
    assert.deepEqual(['x', 'y', 'width', 'height'].map((k) => Number(square.attrs[k])), [604 + 52, 402.5 - 6.5 + 4, 13, 13], `${width}: the square is the same on every screen`);
    assert.deepEqual([Number(lead.attrs.x1), Number(lead.attrs.x2)], [605, 655]);
    assert.equal(square.style.fill, small.style.fill);
    assert.equal(square.attrs['aria-label'], small.attrs['aria-label']);
    // The keyboard stops on the square, not on the outline nobody can see.
    assert.deepEqual([small.attrs.tabindex, square.attrs.tabindex, square.attrs.role], ['-1', '0', 'button']);
    // The area around the square: at least 44 CSS pixels each way at this width, never smaller than the square, centred on it.
    const scale = width / 975, side = Number(around.attrs.width);
    assert.equal(Number(around.attrs.height), side);
    assert.ok(Math.abs(side - Math.max(13, 44 / scale)) < 1e-9, `${width}: the area is ${side} units, ${(side * scale).toFixed(1)} pixels`);
    assert.ok(Math.abs(Number(around.attrs.x) + side / 2 - (656 + 6.5)) < 1e-9 && Math.abs(Number(around.attrs.y) + side / 2 - (400 + 6.5)) < 1e-9, `${width}`);
    // It cannot be seen, is not read out or reached by the keyboard, and lies under every outline, so it takes no click from a state it overlaps.
    assert.deepEqual([around.attrs.fill, around.style.fill, around.attrs['aria-hidden'], around.attrs.tabindex, around.attrs.class], ['transparent', undefined, 'true', undefined, 'map-hit']);
    assert.ok(svg.children.indexOf(under) < svg.children.indexOf(outlines));
    // Pointing at it or clicking it is pointing at or clicking the district.
    for (const target of [square, around, small]) { target.fire('pointermove'); target.fire('click'); }
    assert.deepEqual(tips, [['District Of Zed', '$20'], ['District Of Zed', '$20'], ['District Of Zed', '$20']]);
    assert.deepEqual(picked.map((d) => [d.name, d.value, d.rank, d.of]), [['District Of Zed', 20, 2, 2], ['District Of Zed', 20, 2, 2], ['District Of Zed', 20, 2, 2]]);
    // The square carries the place's short name, and its figure when it ranks among the areas labelled.
    assert.deepEqual(labelsOf(stage), [['North Zed', '$50'], ['DZ', '$20']]);
    // A large state has no square and no such area.
    assert.equal(paths.length, 4);
  }
  // Before the page is laid out the width is not known: the area is then 44 units, and still holds the square.
  assert.equal(smallMap({ width: 0, rows }).svg.children[1].children[0].attrs.width, '44');
  // A county map has no squares, however small a county is.
  const stage = new Node('div');
  const counties = drawMap(stage, { features: [outline('91001', 'Big', [0, 0, 300, 200]), outline('91003', 'Tiny', [400, 0, 3, 3])] }, { layer: 'counties', prefix: '91', format: () => '' });
  counties.update([], 'total', 'dark');
  assert.deepEqual(stage.find((el) => el.tag === 'rect' && el.cls).map((el) => el.cls), []);
});

test('made-up map: zero and below zero are figures, not gaps: zero has the first colour of the scale, below zero is hatched, and both are ranked and can be opened', () => {
  const rows = [{ name: 'North Zed', amount: 80, per_person: 4 }, { name: 'South Zed', amount: 0, per_person: 0 }, { name: 'East Zed', amount: -30, per_person: -2 }, { name: 'District of Zed', amount: null, per_person: null }];
  for (const mode of ['total', 'per_person']) {
    const { stage, result, picked, svg } = smallMap({ rows, mode });
    const shapes = shapesOf(stage), format = formatFor(mode);
    assert.deepEqual(shapes.get('North Zed').map((el) => [el.attrs['aria-label'], el.style.fill]), [[`North Zed: ${format(rows[0][measure(mode)])}`, asRgb(LEGEND.dark[2])]]);
    assert.deepEqual(shapes.get('South Zed').map((el) => [el.attrs['aria-label'], el.style.fill]), [['South Zed: $0', asRgb(LEGEND.dark[0])]]);
    assert.deepEqual(shapes.get('East Zed').map((el) => [el.attrs['aria-label'], el.style.fill]), [[`East Zed: ${format(rows[2][measure(mode)])}`, 'url(#below-states)']]);
    // The hatching is a pattern the map itself defines.
    assert.deepEqual(svg.find(tag('pattern')).map((el) => el.attrs.id), ['below-states']);
    // A row that gives no number for the measure is the only one without data.
    assert.deepEqual(shapes.get('District of Zed').map((el) => el.style.fill), [NO_DATA, NO_DATA]);
    assert.deepEqual(result, { capped: null, below: 1 });
    // All three with a figure are ranked, and each opens.
    for (const name of ['North Zed', 'South Zed', 'East Zed']) shapes.get(name)[0].fire('click');
    assert.deepEqual(picked.map((d) => [d.name, d.value, d.rank, d.of]), [['North Zed', rows[0][measure(mode)], 1, 3], ['South Zed', 0, 2, 3], ['East Zed', rows[2][measure(mode)], 3, 3]]);
    const problems = [];
    assert.equal(checkMap(stage, rows, [], mode, 'made-up', problems), 1);
    assert.deepEqual(problems, []);
  }
});

test('made-up map: one value more than twice the next does not set the scale, the colours follow the legend in both themes, and labels go to the largest areas', () => {
  const rows = [{ name: 'North Zed', amount: 900 }, { name: 'South Zed', amount: 400 }, { name: 'East Zed', amount: 100 }, { name: 'District of Zed', code: 'DZ', amount: 1 }];
  for (const theme of ['dark', 'light']) {
    const { stage, result } = smallMap({ rows, theme, labels: 2 });
    const fill = (name) => shapesOf(stage).get(name)[0].style.fill;
    // The colours stop at the second largest: it and the largest share the legend's last colour.
    assert.deepEqual(result, { capped: { at: 400, above: ['North Zed'] }, below: 0 });
    assert.deepEqual([fill('North Zed'), fill('South Zed')], [asRgb(LEGEND[theme][2]), asRgb(LEGEND[theme][2])], theme);
    // A quarter of the top of the scale is its middle colour: the scale follows the square root, so mid-sized areas can be told apart.
    assert.equal(fill('East Zed'), asRgb(LEGEND[theme][1]), theme);
    assert.notEqual(fill('District of Zed'), fill('East Zed'));
    // Two labels, for the two largest, each with its figure. The square keeps its short name without a figure.
    assert.deepEqual(labelsOf(stage), [['North Zed', '$900'], ['South Zed', '$400'], ['DZ']]);
  }
  // Not more than twice the next: the scale runs to the largest, and nothing is said.
  assert.deepEqual(smallMap({ rows: [{ name: 'North Zed', amount: 700 }, { name: 'South Zed', amount: 400 }, { name: 'East Zed', amount: 100 }] }).result, { capped: null, below: 0 });
  // A label that would sit on a larger area's label is left off.
  const stage = new Node('div');
  const crowded = drawMap(stage, { features: [outline('91001', 'A', [0, 0, 100, 100]), outline('91003', 'B', [20, 10, 100, 100]), outline('91005', 'C', [400, 300, 100, 100])] }, { layer: 'counties', prefix: '91', labels: 3, format: (v) => money(v) });
  crowded.update([{ key: '91001', name: 'A County', amount: 3 }, { key: '91003', name: 'B County', amount: 2 }, { key: '91005', name: 'C County', amount: 1 }], 'total', 'dark');
  assert.deepEqual(labelsOf(stage), [['A County', '$3'], ['C County', '$1']]);
});

test('made-up county map: only the state\'s counties are drawn, and an added group of outlines stands in for the ones it replaces when the rows are under it', () => {
  const features = [outline('91001', 'Old North', [0, 0, 100, 100]), outline('91003', 'Elsewhere', [200, 0, 100, 100]), outline('92001', 'Other State', [400, 0, 100, 100])];
  const group = { replaces: ['91001'], features: [outline('91011', 'New North-East', [0, 0, 50, 100]), outline('91013', 'New North-West', [50, 0, 50, 100])] };
  const draw = (rows) => { const stage = new Node('div'); const map = drawMap(stage, { features, added: [group] }, { layer: 'counties', prefix: '91', rows, format: (v) => money(v) }); map.update(rows, 'total', 'dark'); return { names: [...shapesOf(stage).keys()].sort(), map }; };
  // The rows are under the new areas: they are drawn, the one they replace is not, and the other state's county never is.
  const now = draw([{ key: '91011', name: 'North-East Area', amount: 5 }, { key: '91013', name: 'North-West Area', amount: -7 }, { key: '91003', name: 'Elsewhere County', amount: 1 }]);
  assert.deepEqual(now.names, ['Elsewhere County', 'North-East Area', 'North-West Area']);
  assert.deepEqual([now.map.has('91011'), now.map.has('91001'), now.map.has('92001')], [true, false, false]);
  // The rows are still under the old area: it stays.
  const before = draw([{ key: '91001', name: 'Old North County', amount: 9 }, { key: '91011', name: 'North-East Area', amount: 2 }]);
  assert.deepEqual(before.names, ['Elsewhere', 'Old North County']);
  assert.deepEqual([before.map.has('91001'), before.map.has('91011')], [true, false]);
});

test('made-up county map: the picture is framed by the state\'s own counties, wherever in the country they lie, and zero is a figure on it too', () => {
  // Three counties of one state in the south-east corner of the outline file's frame (975 by 610), and another state's county far away.
  const features = [outline('91001', 'A', [700, 400, 60, 40]), outline('91003', 'B', [760, 400, 40, 40]), outline('91005', 'C', [700, 440, 100, 20]), outline('92001', 'Other State', [50, 50, 100, 100])];
  const stage = new Node('div');
  drawMap(stage, { features }, { layer: 'counties', prefix: '91', format: (v) => money(v) }).update([], 'total', 'dark');
  const [x, y, wide, high] = stage.children[0].attrs.viewBox.split(' ').map(Number);
  // The state spans 700 to 800 across and 400 to 460 down. The frame holds all of it, with a margin of no more than a tenth of its width.
  assert.ok(x <= 700 && x + wide >= 800 && y <= 400 && y + high >= 460, `the frame ${[x, y, wide, high]} cuts the state off`);
  assert.ok(x >= 690 && x + wide <= 810 && y >= 390 && y + high <= 470, `the frame ${[x, y, wide, high]} is not the state's own`);
  // On a county map too, zero and below zero are figures: zero has the first colour of the scale, below zero is hatched, and only a county with no row is "no data".
  const map = drawMap(stage, { features }, { layer: 'counties', prefix: '91', format: (v) => money(v) });
  assert.deepEqual(map.update([{ key: '91001', name: 'A County', amount: 0 }, { key: '91003', name: 'B County', amount: 5 }, { key: '91005', name: 'C County', amount: -2 }], 'total', 'dark'), { capped: null, below: 1 });
  assert.deepEqual([...shapesOf(stage)].map(([name, [el]]) => [name, el.style.fill]), [['A County', asRgb(LEGEND.dark[0])], ['B County', asRgb(LEGEND.dark[2])], ['C County', 'url(#below-counties)']]);
  map.update([{ key: '91003', name: 'B County', amount: 5 }], 'total', 'dark');
  assert.deepEqual([...shapesOf(stage)].map(([name, [el]]) => [name, el.style.fill]), [['A', NO_DATA], ['B County', asRgb(LEGEND.dark[2])], ['C', NO_DATA]]);
});

// ---- 4. A state's page ------------------------------------------------------------------------------

const countyIds = new Set(countyOutlines().map((f) => f.id));
/** Which county rows have an outline, worked out apart from the map: the outline file's own, less the ones an added group replaces, plus that group's. */
function outlinedCounties(rows) {
  const use = outlinesToUse(added.groups, rows), gone = new Set(use.flatMap((g) => g.replaces)), extra = new Set(use.flatMap((g) => g.features.map((f) => f.id)));
  return (key) => (countyIds.has(key) && !gone.has(key)) || extra.has(key);
}
/** A rank as printed must be the place of the value among the values given: where several are equal, any place among them. */
const rankHolds = (rank, of, value, values) => of === values.length && rank > values.filter((v) => v > value).length && rank <= values.filter((v) => v >= value).length;

/** One state's page in one year: its heading, headline numbers, the diagram of its awards, its counties, and its budget. */
async function checkStatePage(fy, st, mode, problems) {
  await show({ fy, mode, place: st.name });
  // The browser draws the page. A county map is new each time, so none of its areas may fade in.
  if (paint($('countystage')).length) problems.push(`${fy} ${st.code} ${mode}: areas of the county map fade in from black`);
  const where = `${fy} ${st.code} ${mode}`, key = measure(mode), format = formatFor(mode);
  const states = file(`states/${fy}.json`), detail = file(`state-detail/${fy}.json`), counties = file(`counties/${fy}.json`);
  const budgetYear = index.state_budget_years.at(-1), budgets = budgetYear ? file(`state-budgets/${budgetYear}.json`) : null, tree = budgets?.states[st.name];
  if ($('statepanel').hidden) { problems.push(`${where}: the page did not open`); return; }
  same(problems, where, 'the name', text($('st-name')), st.name);
  // Under the name: the year, how far its award figures run, and that they are not final when they are not.
  same(problems, where, 'the sentence under the name', text($('st-cap')), [`Federal money used in ${st.name}, ${fy}${awardsWhen(states)}${tree ? ', and the state government’s own budget' : ''}.`, lateAwards(states)].filter(Boolean).join(' '));
  // The headline numbers. The state is ranked among the places on the map.
  const ranked = states.states.filter((x) => x.amount > 0 && outlineId(x.name)).sort((a, b) => b.amount - a.amount);
  const award = stateSheet(st, fy, states, ranked.indexOf(st) + 1, ranked.length);
  const each = perPersonOf(st, states);
  const numbers = [['Federal money', money(st.amount), award], ...(typeof each === 'number' ? [['Per person', dollars(each), award]] : [])];
  if (tree) for (const [label, node, words] of [[`State spending, ${budgetYear}`, tree.spending, 'state government spending'], [`State debt, ${budgetYear}`, tree.debt, 'state government debt']]) numbers.push([label, money(node.value), { label: `${st.name}: ${words}`, value: node.value, desc: `Published as “${node.label}”.`, src: budgetItem(node, budgets).src }]);
  same(problems, where, 'the headline numbers', $('st-kpis').children.map((b) => b.children.map(text)), numbers.map(([label, value]) => [label, value]));
  $('st-kpis').children.forEach((button, i) => { button.fire('click'); same(problems, `${where} / ${numbers[i]?.[0]}`, 'the pop-up', readSheet(), sheetFor(numbers[i]?.[2] ?? {})); page.closeSheet(); });

  // What the federal money was for: the diagram is headed by the state's published total.
  const d = detail.states[st.code];
  same(problems, where, 'whether the awards diagram is hidden', $('st-awards').hidden, !d);
  if (d) {
    same(problems, where, 'the heading over the awards diagram', text($('st-awards-h')), `What the federal money in ${st.name} was for`);
    same(problems, where, 'the amount in the heading of the awards diagram', $('st-flow').find(withClass('ctotal')).map(text), [money(st.amount)]);
    same(problems, where, 'the heading over the counties', text($('st-counties-h')), `Where in ${st.name}`);
    // Where in the state: a map of its counties, or a list where the county figures hold next to none of its money.
    const rows = countyRows(fy, outlineId(st.name)), stage = $('countystage'), note = text($('st-counties-note'));
    const open = (el) => { el.fire('click'); const sheet = readSheet(); page.closeSheet(); return sheet; };
    const values = (drawn) => drawn.filter((r) => typeof r[key] === 'number').map((r) => r[key]);
    const checkPick = (el, row, among) => {
      const sheet = open(el), m = /^#(\d+) of (\d+) counties (by total|per person)$/.exec(sheet.chips[1] ?? '');
      if (!m || !rankHolds(Number(m[1]), Number(m[2]), row[key], among) || m[3] !== (mode === 'total' ? 'by total' : 'per person')) { problems.push(`${where} / ${row.name}: ranked “${sheet.chips[1]}” for ${row[key]} among ${among.length} figures`); return; }
      same(problems, `${where} / ${row.name}`, 'the pop-up', sheet, sheetFor(countySheet({ ...row, value: row[key], rank: Number(m[1]), of: Number(m[2]) }, st, fy, counties, mode, states)));
    };
    if (countyPlan(st, fy, rows) === 'list') {
      const lines = rows.filter((r) => typeof r[key] === 'number').sort((a, b) => b[key] - a[key]), bars = stage.find(withClass('bar'));
      same(problems, where, 'the list of counties', bars.map((b) => [text(b.find(tag('span'))[0]), text(b.find(tag('b'))[0])]), lines.map((r) => [r.name, format(r[key])]));
      same(problems, where, 'the note under the list', note, countyNote(st, fy, rows, (k) => !k.endsWith('000'), { plan: 'list', mode, states }).text);
      if (stage.find(tag('svg')).length) problems.push(`${where}: a map is drawn where the list belongs`);
      if (bars.length === lines.length) bars.forEach((b, i) => checkPick(b, lines[i], values(lines)));
      // A row of the list is a button: the keyboard reaches it, and Enter or Space opens what a click opens.
      for (const key of ['Enter', ' ']) if (bars.length && bars.length === lines.length) { bars[0].fire('keydown', { key }); same(problems, where, `the pop-up of the first row of the list after ${key === ' ' ? 'Space' : key}`, [bars[0].attrs.tabindex, readSheet().open, readSheet().label], ['0', true, `${lines[0].name}, ${st.name}`]); page.closeSheet(); }
    } else {
      const has = outlinedCounties(rows), drawn = rows.filter((r) => has(r.key));
      const hatched = checkMap(stage, drawn, [], mode, `${where} counties`, problems);
      const expected = countyNote(st, fy, rows, has, { mode, capped: capOf(drawn, key), format, states });
      same(problems, where, 'the note under the county map', note, expected.text);
      // The note counts the counties below zero; the map hatches the same ones.
      if (mode === 'total') same(problems, where, 'how many counties are hatched', hatched, expected.below.length);
      const shapes = shapesOf(stage);
      for (const r of drawn.filter((x) => typeof x[key] === 'number' && shapes.get(x.name)?.length === 1)) checkPick(shapes.get(r.name)[0], r, values(drawn));
    }
    for (const id of ['countystage', 'st-counties-note']) for (const bad of slips($(id))) problems.push(`${where}: #${id} prints “${bad}”`);
    checkFlow(page.stateFlow, () => awardsView(st, d, detail, fy, states), `${where} awards`, problems);
  }
  // The state government's own budget: headed by what the state spent.
  same(problems, where, 'whether the budget is hidden', $('st-budget').hidden, !tree);
  if (tree) {
    same(problems, where, 'the heading over the budget', text($('st-budget-h')), `${st.name}'s own budget, ${budgetYear}`);
    // Under it: the year the budget is for, and what the pension and insurance funds, which the diagram keeps apart, took in and paid out.
    // The Bureau's own row names say which is which: "Insurance trust revenue" and "Insurance trust expenditure".
    const cap = text($('st-budget-cap')), funds = Object.values(tree.insurance_trust).filter(Boolean);
    const tookIn = funds.find((n) => /revenue/i.test(n.label)), paidOut = funds.find((n) => /expenditure/i.test(n.label));
    if (!cap.includes(`in its ${budgetYear} fiscal year`)) problems.push(`${where}: the sentence under the budget heading does not give the year ${budgetYear}: “${cap}”`);
    same(problems, where, 'what the pension and insurance funds took in and paid out', /they took in (\S+) and paid out (\S+)\.$/.exec(cap)?.slice(1) ?? null, tookIn ? [money(tookIn.value), money(paidOut?.value ?? 0)] : null);
    same(problems, where, 'the amount in the heading of the budget', $('sb-flow').find(withClass('ctotal')).map(text), [money(tree.spending.value)]);
    checkFlow(page.budgetFlow, () => budgetView(tree, budgets), `${where} budget`, problems);
  }
  for (const id of ['st-name', 'st-cap', 'st-kpis', 'st-budget-cap']) for (const bad of slips($(id))) problems.push(`${where}: #${id} prints “${bad}”`);
}

test('a state\'s page: every place on the map in the default year and in the newest year, the District of Columbia in every year, and every state shown as a list', async () => {
  const problems = [], seen = new Set();
  const downloads = () => requested.filter((url) => url.endsWith('/counties-albers-10m.json')).length, before = downloads();
  const visit = async (fy, st, mode) => { if (seen.has(`${fy} ${st.code} ${mode}`)) return; seen.add(`${fy} ${st.code} ${mode}`); await checkStatePage(fy, st, mode, problems); };
  const places = (fy) => file(`states/${fy}.json`).states.filter((st) => outlineId(st.name));
  for (const st of places(defaultYear)) await visit(defaultYear, st, 'total');
  for (const st of places(awardYears.at(-1))) await visit(awardYears.at(-1), st, 'per_person');
  for (const fy of awardYears) for (const st of places(fy).filter((x) => placeKey(x.name) === placeKey(DC))) await visit(fy, st, 'total');
  for (const { fy, st } of listed) for (const mode of ['total', 'per_person']) await visit(fy, st, mode);
  assert.ok(seen.size >= places(defaultYear).length + places(awardYears.at(-1)).length, `only ${seen.size} pages were opened`);
  none(problems, 'a state\'s page does not show the saved data');
  // However many county maps are drawn, the outlines of the counties are downloaded once: here, if no earlier test has drawn one, and otherwise not again.
  assert.equal(downloads(), Math.max(before, 1), `the county outlines were downloaded ${downloads() - before} times for the ${seen.size} pages opened here`);
});

test('picking a state on the map, by a click or with Enter, opens its page at the top of both diagrams, whatever was open on the last state', async () => {
  await show({ fy: defaultYear, mode: 'total' });
  const states = file(`states/${defaultYear}.json`), detail = file(`state-detail/${defaultYear}.json`), budgets = file(`state-budgets/${index.state_budget_years.at(-1)}.json`);
  // The diagrams of a state, and the branches at the top of each that open. Two states are wanted that share one in each diagram.
  const diagrams = (st) => [['st-flow', 'st-trail', awardsView(st, detail.states[st.code], detail, defaultYear, states)], ['sb-flow', 'sb-trail', budgetView(budgets.states[st.name], budgets)]];
  const opening = (view) => view.R.filter((n) => n.kids).map((n) => n.id);
  const places = states.states.filter((st) => outlineId(st.name) && detail.states[st.code] && budgets.states[st.name]);
  let pair = null;
  for (const a of places) { const b = places.find((x) => x !== a && diagrams(a).every(([, , view], i) => opening(view).some((id) => opening(diagrams(x)[i][2]).includes(id)))); if (b) { pair = [a, b]; break; } }
  assert.ok(pair, 'no two states have a branch that opens in common in both diagrams');
  const [first, second] = pair;
  const shape = (st) => shapesOf($('mapstage')).get(st.name)[0];
  // The first state, by a click. In each of its diagrams a branch the second state also has is opened.
  shape(first).fire('click');
  await turn();
  assert.equal(text($('st-name')), first.name);
  diagrams(first).forEach(([svg, trail, view], i) => {
    const id = opening(view).find((x) => opening(diagrams(second)[i][2]).includes(x)), n = view.R.find((x) => x.id === id);
    $(svg).find(withClass('item'))[view.L.length + view.R.indexOf(n)].fire('click');
    assert.deepEqual($(trail).find(withClass('here')).map(text), [n.label], `${first.name}: the branch did not open`);
  });
  // The second state, with Enter on its outline. Its page starts at the top of both diagrams, not inside the branch left open,
  // and a pop-up of the first state's is closed.
  $('st-kpis').children[0].fire('click');
  assert.equal(readSheet().open, true);
  shape(second).fire('keydown', { key: 'Enter' });
  await turn();
  assert.equal(text($('st-name')), second.name, 'Enter on a state did not open its page');
  assert.equal(readSheet().open, false, `a pop-up about ${first.name} stayed open over ${second.name}'s page`);
  for (const [svg, trail, view] of diagrams(second)) {
    assert.deepEqual($(trail).find((el) => el.tag === 'button' || withClass('here')(el)).map(text), [], `${second.name}'s page opened inside a branch of ${first.name}'s`);
    const drawn = $(svg).find(withClass('item')), nodes = [...view.L, ...view.R];
    assert.ok(drawn.length === nodes.length && drawn.every((g, i) => g.attrs['aria-label'].startsWith(`${nodes[i].label}: `)), `${second.name}: the diagram is not its top level`);
    assert.deepEqual($(svg).find(withClass('ctotal')).map(text), [money(view.centerValue)]);
  }
  await show({ fy: defaultYear, mode: 'total' });
});

test('every county map, in every state and year and both measures: each county row with an outline is drawn with its figure, below zero is hatched, and the map reports what the note says', () => {
  const problems = [], outlines = countyOutlines();
  let maps = 0;
  for (const fy of awardYears) for (const st of file(`states/${fy}.json`).states.filter((x) => outlineId(x.name))) {
    const id = outlineId(st.name), rows = countyRows(fy, id);
    if (countyPlan(st, fy, rows) === 'list') continue;
    const has = outlinedCounties(rows), drawn = rows.filter((r) => has(r.key));
    for (const mode of ['total', 'per_person']) {
      const where = `${fy} ${st.code} ${mode}`, key = measure(mode), stage = new Node('div');
      const map = drawMap(stage, { features: outlines, added: added.groups }, { layer: 'counties', prefix: id, rows, labels: 4, format: (v, m) => formatFor(m)(v) });
      const result = map.update(rows, mode, 'dark');
      maps++;
      for (const r of rows) if (map.has(r.key) !== has(r.key)) problems.push(`${where}: ${r.key} ${r.name} ${map.has(r.key) ? 'is' : 'is not'} on the map`);
      const hatched = checkMap(stage, drawn, [], mode, where, problems);
      same(problems, where, 'what the map reports', result, { capped: capOf(drawn.filter((r) => typeof r[key] === 'number'), key), below: drawn.filter((r) => r[key] < 0).length });
      same(problems, where, 'how many areas are hatched', hatched, result.below);
      // The note under the map is written from the same rows: what it says is hatched is what is hatched.
      if (mode === 'total') same(problems, where, 'the counties the note calls below zero', countyNote(st, fy, rows, map.has, { mode }).below.length, hatched);
      // Every outline of the state is on the map, and none of another state's.
      if (stage.find(withClass('state')).length !== [...countyIds].filter((k) => k.startsWith(id) && has(k)).length + [...addedIds].filter((k) => k.startsWith(id) && has(k)).length) problems.push(`${where}: ${stage.find(withClass('state')).length} areas are drawn`);
    }
  }
  assert.ok(maps > 0, 'no county map was drawn');
  none(problems, 'a county map does not show the saved rows');
});

// ---- 5. The page with no connection for the outlines ------------------------------------------------

test('with no connection for the outline files the page still loads: the place of a map says what the map needs, and everything else works', async () => {
  // The outlines come from a CDN; everything else the page needs is its own. So the page is opened again, in a tab that has downloaded nothing, with only its own files in reach.
  try {
    reach = () => false;
    await inNewTab('offline', async () => {
      const year = file(`fiscal-years/${defaultYear}.json`), problems = [];
      const said = () => text($('mapstage'));
      assert.match(said(), /internet connection/, `where the map belongs the page says “${said()}”`);
      assert.equal($('mapstage').find(tag('svg')).length, 0);
      assert.deepEqual(document.body.children.map(text), [], 'the page says it could not load its data');
      // The rest of the page is there: the title, the headline numbers, the diagram, the chart.
      checkTop(year, 'with no connection', problems);
      assert.ok($('flow').find(withClass('item')).length > 0, 'the diagram is not drawn');
      // Another year, from its button: the page follows, and the message stays where the map belongs.
      const other = years.find((fy) => fy !== defaultYear);
      $('years').children[years.indexOf(other)].fire('click');
      await turn();
      checkTop(file(`fiscal-years/${other}.json`), `with no connection, ${other}`, problems);
      none(problems, 'without the map the rest of the page is not what it should be');
      assert.match(said(), /internet connection/);
      assert.deepEqual([$('statepanel').hidden, document.body.children.map(text)], [true, []]);
    });
    // The connection is lost after the national map has loaded, before any county map was wanted: only the county outlines are out of reach.
    reach = (url) => !url.endsWith('/counties-albers-10m.json');
    await inNewTab('nocounties', async () => {
      const states = file(`states/${defaultYear}.json`), st = states.states.find((x) => x.name === someState.name);
      assert.ok($('mapstage').find(withClass('state')).length >= ATLAS.length, 'the national map is drawn');
      shapesOf($('mapstage')).get(st.name)[0].fire('click');
      await turn();
      // The state's page opens with its numbers and diagrams. Where its county map belongs it says what the map needs, and no note is left about a map that is not there.
      assert.deepEqual([$('statepanel').hidden, text($('st-name')), $('st-kpis').children[0].children.map(text)], [false, st.name, ['Federal money', money(st.amount)]]);
      assert.ok($('st-flow').find(withClass('item')).length > 0, 'the diagram of the state\'s awards is not drawn');
      assert.match(text($('countystage')), /internet connection/, `where the county map belongs the page says “${text($('countystage'))}”`);
      assert.deepEqual([$('countystage').find(tag('svg')).length, text($('st-counties-note')), document.body.children.map(text)], [0, '', []]);
    });
  } finally { reach = () => true; }
  // The first tab is as it was, map and all.
  await show({ fy: defaultYear, mode: 'total' });
  assert.ok($('mapstage').find(withClass('state')).length >= ATLAS.length);
});
