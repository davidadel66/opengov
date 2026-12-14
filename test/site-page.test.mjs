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
import { kpisIn, modeNote, nodeConv, dollarsOnly, dollarsOnlyTag, sparkOf, modeLabel, MODES } from '../web/perspective.js';
import { debtView, debtChartModel, sheetsIn, tagsIn } from '../web/debt-views.js';
import { interestView, interestChartModel, rateChart, sheetsIn as sheetsOfInterest, TRUST } from '../web/interest-views.js';
import { historyModel, hasHistory, cardYears, firstTreasury, yearCard, cardSheets, sinceChart } from '../web/history-views.js';
import { trustView, holdingsChart, sheetsIn as sheetsOfTrust, tagsIn as trustTagsIn, MONEY_IN } from '../web/trust-views.js';
import { path as pathOf, textWidth, spark } from '../web/chart-draw.js';
import { outlookView, lastFinished, sheetsIn as sheetsOfOutlook, tagsIn as outlookTagsIn, NOT_CONVERTED, PROJECTED_MODES, SWITCH_NOTE } from '../web/outlook-views.js';
import { awardsView, budgetView, budgetItem, budgetTag, stateSheet, countySheet, landNote, landTags, landStat, rankedRows, mapTotal, lateTag, recordedBadge, populationNote, capNote, countyPlan, countyNote, outlinesToUse, placeKey, scaleTop } from '../web/state-views.js';
import { drawMap } from '../web/map-draw.js';
import { TABS, TOP, topOf, formatRoute, BACKWARDS } from '../web/route.js';
import { aboutView } from '../web/about-views.js';
import { checkTag, bodyText } from '../web/info.js';
import { chartsModel, chartGeometry, chartSize, selectionOf, partsFor, loadFrom, joinParts, tipAt, momentOf, pointPart, csvOf, csvName, tableOf, defaultChart, listOf, rowLine, seriesNote, zoomRange, zoomStep, allWords, dayOf, isoOf, periodBounds, periodWords, OUTSIDE, TOO_SHORT, SLOTS, FIFTH, MAX_SERIES } from '../web/charts-views.js';
import { SIDE, RAIL, DRAG, chartsKey } from '../web/charts-page.js';
import { yearsModel, YEARS_NEED, MARKS, MARKS_FULL } from '../web/charts-by.js';
import { officeSheet, officeWords, officeTip, officeRows, presidentModel, PRESIDENT_NEED, PRESIDENT_SUGGEST } from '../web/charts-terms.js';
import { billsModel, billView, billLabel, filtersOf, leadOf, asOf, countTag, stageTag, STATE_LATER, FEDERAL_LATER, FEDERAL_FAILED, PAGE as BILLS_PAGE } from '../web/bills-views.js';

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
  removeAttribute(k) { delete this.attrs[k]; }
  /** Focus moves to the element; where the page asks for it, without scrolling. */
  focus(options = {}) { document.activeElement = this; this.focused = options; }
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
    if (['data-group', 'data-mode', 'data-show', 'data-range', 'data-tab', 'data-top', 'data-view'].some((k) => k in attrs)) switches.push(el);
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
const blank = () => Object.assign(document, { documentElement: new Node('html', { 'data-theme': /<html[^>]* data-theme="(\w+)"/.exec(html)[1] }), body: new Node('body'), title: '', activeElement: null });
blank();
/**
 * The address bar and the browser's history: a list of entries, each an address (here, its hash) and the state the page
 * kept with it. pushState and replaceState change the list and the address as a browser does; back() and forward() move
 * along it and fire popstate. `go(hash)` is the reader typing an address or following a link to one: a new entry, then
 * popstate and hashchange, as a browser fires them.
 */
const browser = { entries: [{ hash: '', state: null }], at: 0 };
const fire = (type, event = {}) => { for (const f of windowListeners[type] ?? []) f(event); };
globalThis.location = { get hash() { return browser.entries[browser.at].hash; }, get href() { return `https://opengov.example/index.html${browser.entries[browser.at].hash}`; } };
const urlOf = (url) => (url === undefined || url === null ? browser.entries[browser.at].hash : String(url).replace(/^[^#]*/, ''));
globalThis.history = {
  scrollRestoration: 'auto',
  get state() { return browser.entries[browser.at].state; },
  get length() { return browser.entries.length; },
  pushState(state, title, url) { browser.entries.splice(browser.at + 1, Infinity, { hash: urlOf(url), state: structuredClone(state) }); browser.at++; },
  replaceState(state, title, url) { browser.entries[browser.at] = { hash: urlOf(url), state: structuredClone(state) }; },
  back() { if (browser.at > 0) { browser.at--; fire('popstate', { state: this.state }); } },
  forward() { if (browser.at < browser.entries.length - 1) { browser.at++; fire('popstate', { state: this.state }); } },
  go(hash) { this.pushState(null, '', hash); fire('popstate', { state: null }); fire('hashchange', {}); },
};
/** A fresh history holding one address, as a new tab opened at it has. */
const freshHistory = (hash = '') => Object.assign(browser, { entries: [{ hash, state: null }], at: 0 });
globalThis.getComputedStyle = () => ({ getPropertyValue: (name) => THEME[document.documentElement.dataset.theme][name] ?? '' });
globalThis.addEventListener = (type, f) => { (windowListeners[type] ??= []).push(f); };
globalThis.innerHeight = screen.height;
globalThis.matchMedia = () => ({ matches: true }); // no animation: a diagram is drawn in its final position at once
globalThis.requestAnimationFrame = () => {};
globalThis.scrollY = 0;
globalThis.scrollTo = (to) => { globalThis.scrollY = typeof to === 'object' ? to.top ?? globalThis.scrollY : Number(to ?? 0); };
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
const REACH = 'state, render, go, drawFlow, openSheet, closeSheet, tip, mainFlow, stateFlow, budgetFlow, mapState, stateView, SECTIONS, uses, flowUses, persp, hist, proj, site, chartsState, billsState';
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
async function inNewTab(name, work, hash = '') {
  const first = { elements: [...byId], switches: [...switches], listeners: { ...windowListeners }, html: document.documentElement, body: document.body, title: document.title, browser: structuredClone(browser), scrollY: globalThis.scrollY };
  const forget = () => { for (const type of Object.keys(windowListeners)) delete windowListeners[type]; };
  try {
    lay(); blank(); forget(); freshHistory(hash); globalThis.scrollY = 0;
    setScreen(screen.width);
    const tab = await import(`${PAGE}?tab=${name}`);
    await turn();
    await work(tab);
  } finally {
    byId.clear(); for (const [id, el] of first.elements) byId.set(id, el);
    switches.splice(0, switches.length, ...first.switches);
    forget(); Object.assign(windowListeners, first.listeners);
    Object.assign(document, { documentElement: first.html, body: first.body, title: first.title });
    Object.assign(browser, first.browser); globalThis.scrollY = first.scrollY;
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

/** The USPS code of a place in a year's award file, or null. */
const codeOf = (place, fy) => (place ? file(`states/${fy}.json`).states.find((x) => x.name === place)?.code ?? null : null);
/**
 * Show one year with one grouping and measure on one tab, and optionally one state's page, and wait until it is drawn.
 * The map and a state's page are drawn only while the States tab is shown, so asking for a map's measure or a place
 * shows that tab unless another is named.
 */
async function show(asked = {}) {
  const { fy = page.state.fy, group = page.state.group, mode = page.state.map, place = null, path = [], tab = null } = asked;
  Object.assign(page.state, { fy, group, map: mode, st: codeOf(place, fy), at: [...path], tab: tab ?? (place || 'mode' in asked ? 'states' : 'overview') });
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
  const crumb = (b) => !toggle.has(b) && !['i', 'info-x', 'tag'].some((c) => withClass(c)(b));
  same(problems, at, 'the buttons of the trail', $(fx.trail).find(tag('button')).filter(crumb).map(text), view.crumbs.length ? [`← ${fx.root}`, ...view.crumbs.slice(0, -1)] : []);
  same(problems, at, 'the measure toggle', readMeasure(fx), measureFor(fx === page.mainFlow ? view.program : null, narrow));
  {
    // Over it, the level's tags in view (and, converted, "Diagram in dollars"): over the main diagram in the bar, over a
    // state's in its trail. Its background is behind the ⓘ beside its name.
    const kept = main && main.mode !== 'dollars' ? ['Diagram in dollars'] : [];
    const drawnTags = fx === page.mainFlow ? $('diagram-tags').children : $(fx.trail).find(withClass('tag'));
    same(problems, at, 'the tags over the diagram', drawnTags.map((b) => [b.attrs['data-rule'], b.children.filter((c) => c instanceof Text).map(text).join('')]), [...(view.tags ?? []).map((t) => [t.rule, t.words]), ...kept.map((w) => ['kept', w])]);
    const i = $(fx.trail).children.find(withClass('i')) ?? null, body = i ? $(fx.trail).find((el) => el.attrs.id === i.attrs['aria-controls'])[0] : null;
    const background = view.tags ? view.background ?? null : view.note; // a view without tags (made up) has only background
    same(problems, at, 'the note behind the level\'s ⓘ', body ? [text(body), body.hidden, i.attrs['aria-label']] : null, background ? [background, page.state.notes !== 'open', `About: ${view.crumbs.at(-1) ?? (fx === page.mainFlow ? 'the diagram' : fx.root)}`] : null);
  }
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
    // Its name, shortened to fit: on a phone a long one goes by its phone name (web/views.js PHONE).
    const called = narrow && n.phone ? n.phone : n.short;
    if (!called.startsWith(name.trimEnd()) || (name.trimEnd().length < 4 && called.length >= 4)) problems.push(`${here}: the branch is named “${name}”, should be “${called}”`);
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
  const why = row.find(withClass('why'))[0] ?? null, i = row.find(withClass('i'))[0] ?? null;
  // The sentence is the note behind the row's ⓘ, #measure-i.
  return { id: row.attrs.id, buttons: row.find((b) => b.tag === 'button' && 'data-measure' in b.attrs).map((b) => [b.attrs['data-measure'], text(b), b.attrs['aria-pressed'], 'disabled' in b.attrs, b.attrs['aria-label']]), why: text(why), info: why ? [i?.attrs.id, i?.attrs['aria-controls'] === why.attrs.id, why.hidden] : null };
}
/** What the toggle must show for a view's `program` (null: no toggle): both measures, the one drawn pressed, one the year or purpose lacks disabled with its sentence; shorter words on a phone. */
const measureFor = (p, narrow) => { if (!p) return null; const why = MEASURES.map((m) => p[m].why).filter(Boolean).join(' ') || null; return { id: 'measure', buttons: MEASURES.map((m) => [m, MEASURE_WORDS[m][narrow ? 1 : 0], String(p.measure === m), !p[m].on, MEASURE_WORDS[m][2]]), why, info: why ? ['measure-i', true, page.state.notes !== 'open'] : null }; };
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
  const place = (view) => { if ('place' in view) Object.assign(page.state, { tab: 'states', st: codeOf(view.place, page.state.fy) }); };
  Object.assign(page.state, older.state ?? {}); place(older);
  const first = page.render();
  await turn(); // the older render is now waiting for its file
  assert.ok(!unasked(slow), `the page did not ask for ${slow}`);
  Object.assign(page.state, newer.state ?? {}); place(newer);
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

test('the page as it loads: Overview of the default year at its own address; nothing from the CDN, and no map, until the States tab is shown', async () => {
  const year = file(`fiscal-years/${defaultYear}.json`);
  assert.deepEqual([page.state.tab, page.state.fy], ['overview', defaultYear]);
  assert.match(text($('title')), new RegExp(`^Where \\$[\\d.]+ (trillion|billion) went${defaultYear}`));
  assert.equal($('kpis').children.length, 3);
  // The address names the tab and the year, in the same entry of the history; the window is named; the focus has not moved.
  assert.deepEqual([location.hash, history.length, document.title, document.activeElement], [`#/overview?fy=${defaultYear}`, 1, `Overview, ${defaultYear} · OpenGov`, null]);
  assert.equal($('year').value, String(defaultYear));
  assert.equal(text($('year').children.find((o) => o.attrs.value === String(defaultYear))), year.complete ? String(defaultYear) : `${defaultYear} so far`);
  assert.deepEqual(TABS.filter((t) => !$(`panel-${t.key}`).hidden).map((t) => t.key), ['overview']);
  // The map is drawn only once the States tab is shown: until then nothing is asked of the CDN, and no award file either.
  assert.deepEqual(requested.filter((url) => !url.startsWith(root.href) || url.includes('/charts/')), [], 'something was asked of the CDN, or of the Charts tab, as the page loaded');
  assert.ok(unasked(`states/${defaultYear}.json`), 'the award file was loaded before the States tab was shown');
  assert.equal($('mapstage').find(withClass('state')).length, 0, 'the national map is drawn on a tab that is not shown');
  switches.find((a) => a.dataset.top === 'state').fire('click', { button: 0 });
  for (let i = 0; i < 6; i++) await turn();
  assert.ok($('mapstage').find(withClass('state')).length >= ATLAS.length, 'the national map is not drawn once the States tab is shown');
  // The browser now draws the tab for the first time. The map is there in its colours: no area fades in from black.
  assert.deepEqual(paint($('mapstage')).map((el) => el.attrs['aria-label']), [], 'areas of the national map fade in when the tab is shown');
  // Shown again later, the map is measured again (the place of the District of Columbia's square depends on its width), not drawn again.
  const map = page.mapState.map, update = map.update, outlines = requested.filter((url) => url.endsWith('/states-albers-10m.json')).length;
  let measured = 0;
  try {
    map.update = (...args) => { measured++; return update(...args); };
    switches.find((a) => a.dataset.top === 'federal').fire('click', { button: 0 });
    for (let i = 0; i < 4; i++) await turn();
    switches.find((a) => a.dataset.top === 'state').fire('click', { button: 0 });
    for (let i = 0; i < 4; i++) await turn();
  } finally { map.update = update; }
  assert.deepEqual([measured, page.mapState.map, requested.filter((url) => url.endsWith('/states-albers-10m.json')).length], [1, map, outlines]);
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
  assert.deepEqual([text($('st-name')), text($('st-cap').children[0])], [someState.name, recordedBadge(file(`states/${defaultYear}.json`))]);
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
/** The area of the chart of the gap that a pointer moves over and clicks: an unseen rectangle across all of it. The label of the widest gap is drawn over it, a button of its own. */
const trendHit = () => $('trend').children.find((el) => el.tag === 'rect' && el.attrs.fill === 'transparent');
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
  const chart = $('trend'), hit = trendHit(), lines = chartLines(), T = inMode(fy).trend;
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
  const yearLabels = chart.find((el) => el.tag === 'text' && !withClass('big')(el) && !withClass('unit')(el) && !withClass('seam')(el) && !withClass('tick')(el) && !withClass('widest')(el.parent));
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
  checkAxis(chart, T, lines, where, problems);
  // The tags: under the chart, the view's; in the legend, the projection's while it is drawn.
  const words = (el) => el.children.filter((b) => withClass('tag')(b)).map((b) => [b.attrs['data-rule'], b.children.filter((c) => c instanceof Text).map(text).join('')]);
  same(problems, where, 'the tags under the chart', words($('trend-tags')), T.tags.map((t) => [t.rule, t.words]));
  same(problems, where, 'the tag in the legend', words($('trend-legend-tags')), T.legendTag ? [[T.legendTag.rule, T.legendTag.words]] : []);
}

/**
 * The amounts up the side of the chart of the gap and its widest gap. Up the side: from zero at the bottom of the plot,
 * in what the chart shows ($4T, 20%, $20K), evenly spaced, each on its gridline, all on the chart and never touching. The
 * label of the widest gap: the view's words, at that year, inside the plot, clear of every other word on the chart, and
 * a button that opens that year's gap.
 */
function checkAxis(chart, T, lines, where, problems) {
  const wide = Number(chart.attrs.viewBox.split(' ')[2]);
  const grid = chart.find((el) => el.tag === 'line' && withClass('grid')(el)), ticks = chart.find((el) => el.tag === 'text' && withClass('tick')(el));
  const plot = chart.find((el) => el.tag === 'line' && el.attrs.stroke === 'var(--faint)' && !withClass('seam')(el))[0];
  const [top, bottom] = [Number(plot.attrs.y1), Number(plot.attrs.y2)], [left, right] = [Number(grid[0]?.attrs.x1), Number(grid[0]?.attrs.x2)];
  if (ticks.length < 2 || ticks.length !== grid.length) { problems.push(`${where}: ${ticks.length} amounts up the side, ${grid.length} gridlines`); return; }
  const ys = ticks.map((t) => Number(t.attrs.y) - 4);
  same(problems, where, 'the gridlines of the amounts up the side', grid.map((g) => Number(Number(g.attrs.y1).toFixed(3))), ys.map((y) => Number(y.toFixed(3))));
  if (Math.abs(ys[0] - bottom) > 1e-6) problems.push(`${where}: the lowest amount up the side, “${text(ticks[0])}”, is not at the bottom of the plot`);
  if (!/^(\$0|0%)$/.test(text(ticks[0]))) problems.push(`${where}: the axis starts at “${text(ticks[0])}”, not zero`);
  ys.forEach((y, i) => {
    if (y < top - 1e-6 || y > bottom + 1e-6) problems.push(`${where}: “${text(ticks[i])}” is outside the plot`);
    if (i && ys[i - 1] - y < YEAR_SIZE * 1.2) problems.push(`${where}: “${text(ticks[i - 1])}” and “${text(ticks[i])}” are ${(ys[i - 1] - y).toFixed(1)} pixels apart`);
    if (i > 1 && Math.abs((ys[i - 1] - y) - (ys[0] - ys[1])) > 1e-6) problems.push(`${where}: the amounts up the side are not evenly spaced`);
    if (Number(ticks[i].attrs.x) - yearWidth(text(ticks[i])) < 0) problems.push(`${where}: “${text(ticks[i])}” runs off the left of the chart`);
  });
  const unit = { dollars: /^\$[\d.]+[MBT]?$|^\$0$/, real: /^\$[\d.]+[MBT]?$|^\$0$/, share: /^\d+(\.\d+)?%$/, per_person: /^\$[\d.]+K?$|^\$0$/ }[T.mode];
  for (const t of ticks) if (!unit.test(text(t))) problems.push(`${where}: “${text(t)}” up the side of a chart in ${T.mode}`);
  // The widest gap.
  const g = chart.find(withClass('widest'))[0] ?? null, w = T.widest && T.points[T.widest.at]?.outlays !== null ? T.widest : null;
  if (Boolean(g) !== Boolean(w)) { problems.push(`${where}: the label of the widest gap is ${g ? 'drawn' : 'not drawn'}, the view's is ${w?.text}`); return; }
  if (!g) return;
  const label = g.children[0], x = Number(label.attrs.x), y = Number(label.attrs.y), wd = yearWidth(w.text);
  same(problems, where, 'the label of the widest gap', [text(label), g.attrs.role, g.attrs.tabindex], [w.text, 'button', '0']);
  if (x < left - 1e-6 || x + wd > right + 1e-6 || y - YEAR_SIZE * 0.8 < top - 1e-6 || y + YEAR_SIZE * 0.25 > bottom + 1e-6) problems.push(`${where}: “${w.text}” is outside the plot (${x.toFixed(1)}–${(x + wd).toFixed(1)} across ${left.toFixed(1)}–${right.toFixed(1)}, at ${y.toFixed(1)} in ${top}–${bottom})`);
  const at = lines.out[T.points.slice(0, w.at).filter((p) => p.outlays !== null).length].x;
  // (A point is read from its line's path, which gives it to a tenth of a pixel.)
  if (at < x - 4 - 0.05 || at > x + wd + 4 + 0.05) problems.push(`${where}: “${w.text}” is not over ${w.fiscal_year} (at ${at.toFixed(1)})`);
  // Clear of every other word on the chart: the years, the amounts up the side, the labels at the ends, the words at a change of source.
  const box = { l: x, r: x + wd, t: y - YEAR_SIZE * 0.8, b: y + YEAR_SIZE * 0.25 };
  // And of both lines: no stretch of either crosses it.
  for (const line of [lines.out, lines.in]) for (let k = 1; k < line.length; k++) {
    const [a, b] = [line[k - 1], line[k]];
    for (let u = 0; u <= 1; u += 0.02) { const px = a.x + (b.x - a.x) * u, py = a.y + (b.y - a.y) * u; if (px > box.l && px < box.r && py > box.t && py < box.b) { problems.push(`${where}: a line crosses “${w.text}”`); k = line.length; break; } }
  }
  for (const other of chart.find((el) => el.tag === 'text' && el !== label)) {
    const ox = Number(other.attrs.x), oy = Number(other.attrs.y), size = withClass('big')(other) ? LABEL_SIZE : YEAR_SIZE, ow = text(other).length * 0.63 * size;
    const ol = other.attrs['text-anchor'] === 'end' ? ox - ow : other.attrs['text-anchor'] === 'middle' ? ox - ow / 2 : ox;
    if (ol < box.r && box.l < ol + ow && oy - size * 0.8 < box.b && box.t < oy + size * 0.25) problems.push(`${where}: “${w.text}” sits on “${text(other)}”`);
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
  const sparkYears = `${finished[0].fiscal_year}–${finished.at(-1).fiscal_year}`;
  same(problems, where, 'the headline numbers', $('kpis').children.map((b) => b.children.map(text)), kpis.map((k) => [k.label, ...(k.when ? [k.when] : []), k.text, ...(k.unit ? [k.unit] : []), sparkYears]));
  $('kpis').children.forEach((button, i) => {
    button.fire('click');
    same(problems, `${where} / ${kpis[i].label}`, 'the pop-up', readSheet(), sheetFor({ ...kpis[i].sheet, conv: kpis[i].conv }));
    page.closeSheet();
  });
  // The year control in the bar: every year, the one in progress "so far"; the year on show chosen; ‹ and › stop at the ends.
  same(problems, where, 'the year control', [$('year').children.map((o) => [o.attrs.value, text(o)]), $('year').value, $('year-prev').disabled, $('year-next').disabled], [index.fiscal_years.map((y) => [String(y.fiscal_year), y.complete ? String(y.fiscal_year) : `${y.fiscal_year} so far`]), String(fy), fy === years[0], fy === years.at(-1)]);
  same(problems, where, 'the sentence over the chart of the gap', text($('timecap')), M.trend.caption);
  checkChart(where, problems, fy);
  for (const id of ['title', 'kpis', 'year', 'trend', 'timecap']) for (const bad of slips($(id))) problems.push(`${where}: #${id} prints “${bad}”`);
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
        for (const id of ['debt', 'interest', 'trust-funds']) if (!$(id).hidden) {
          same(problems, where, `the first line of #${id}`, text($(`${id}-body`).find(withClass('kept'))[0] ?? null), dollarsOnly(id, mode, { chart: charted[id] ?? false }));
          // In view: the tag "In dollars"; its sentences behind it, hidden until it is pressed.
          const tag = $(`${id}-body`).find(withClass('tag'))[0], kept = $(`${id}-body`).find(withClass('kept'))[0];
          same(problems, where, `the tag at the top of #${id}`, [tag?.attrs['data-rule'], tag?.attrs['aria-controls'], kept?.attrs.id, kept?.hidden], ['kept', `${id}-i1`, `${id}-i1`, true]);
        }
        // The charts since 1940 at the end of the debt and interest sections follow the switch; every tag of the two tabs is the view's, its note too.
        for (const [id, make] of [['debt', debtChartModel], ['interest', interestChartModel]]) if (!$(id).hidden) {
          const chart = make(page.hist.H, year, mode, page.persp.P, cboOf());
          await checkSince($(`${id}-body`), chart, `${where} #${id}`, problems);
          const own = id === 'debt' ? tagsIn(debtOf(fy)).map(([, t]) => t) : [interestOf(fy)?.rates?.scope];
          same(problems, where, `the tags of #${id}`, tagsDrawn($(`${id}-body`)), tagsWanted([keptOf(id, chart), ...own, chart?.legendTag, ...(chart?.tags ?? [])]));
        }
        // The outlook: CBO's own shares of GDP, or in dollars where CBO publishes none, and the line that says which.
        await checkOutlook(fy, `${where} #outlook`, problems, { sheets: false });
        // The sources line of Overview names the source the amounts are converted with.
        const footer = await sourceWords('overview');
        for (const [m, name] of [['share', 'Bureau of Economic Analysis'], ['real', 'Bureau of Labor Statistics'], ['per_person', 'population estimates']]) if (footer.includes(name) !== (m === mode)) problems.push(`${where}: the sources line ${footer.includes(name) ? 'names' : 'does not name'} ${name}`);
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
    // The map, not the ranked view, with its scale; what per person divides by is behind the ⓘ beside the switch, in either measure.
    assert.deepEqual([$('mapstage').hidden, $('ranked').hidden, $('scale').hidden, text($('pop-note')), $('pop-i').attrs['aria-controls']], [false, true, false, populationNote(file(`states/${defaultYear}.json`)), 'pop-note']);
    // Per person, the map divides by the Census Bureau's estimates, and the sources line of the States tab names them.
    assert.equal((await sourceWords('states')).includes('population estimates'), mode === 'per_person', `the sources line with the map ${mode}`);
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
  // Another year, from the year control in the bar.
  const other = years.find((fy) => fy !== defaultYear);
  leftOpen();
  $('year').fire('change', { target: { value: String(other) } });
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
  trendHit().fire('click', { clientX: chartLines().out[finished.indexOf(picked)].x });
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
    assert.ok(page.flowUses.has('omb') && (await sourceWords('overview')).includes('Office of Management and Budget'), 'the sources line does not name OMB beside its accounts');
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
      assert.ok(!(await sourceWords('overview')).includes('Office of Management and Budget'), 'the sources line names OMB at the top of the diagram');
      item(purpose.label).fire('click');
      assert.ok((await sourceWords('overview')).includes('Office of Management and Budget'), 'the sources line does not name OMB beside its accounts');
      toggleButton('committed').fire('click');
      assert.ok(!(await sourceWords('overview')).includes('Office of Management and Budget'), 'the sources line names OMB beside USAspending.gov\'s programs');
      assert.ok((await sourceWords('overview')).includes('USAspending.gov'), 'the sources line does not name USAspending.gov beside its programs');
      page.state.measure = 'paid';
    } finally { index.files = files; }
    // On a phone: shorter words, and the toggle fits on one line inside the page's margins.
    setScreen(390);
    await show({ fy, group: 'purpose', path: [purpose.id] });
    const narrowSeg = /@media \(max-width: 760px\) \{[^\n]*\.seg button \{ padding: 5px (\d+)px; font-size: (\d+)px; \}/.exec(css);
    // With its ⓘ beside it where a measure cannot be chosen: 12 pixels on, 18 across.
    const row = readMeasure(page.mainFlow).buttons.reduce((w, [, words]) => w + words.length * 0.63 * Number(narrowSeg[2]) + 2 * Number(narrowSeg[1]), 6) + (readMeasure(page.mainFlow).info ? 12 + 18 : 0);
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

// ---- 2b. The page around the diagrams: the tabs, the address, the switch and the sources line ------------

/** The heading a section has in the page's markup. */
const headingOf = (id) => new RegExp(`<section[^>]* id="${id}"[^>]*>\\s*<h2[^>]*>([^<]*)</h2>`).exec(markup)?.[1] ?? null;
const SECTION_IDS = ['debt', 'interest', 'trust-funds', 'outlook'];
/** The two rows of tabs: the sections of the top row (`[data-top]`), and the views (`[data-tab]`: the row of views under a section, and About), and one of each by its key. */
const topLinks = () => switches.filter((el) => 'top' in el.dataset);
const topLink = (key) => topLinks().find((a) => a.dataset.top === key);
const tabLinks = () => switches.filter((el) => 'tab' in el.dataset);
const tabLink = (key) => tabLinks().find((a) => a.dataset.tab === key);
/**
 * Whether the page offers a tab, as the bar shows it: About's link; a section's link, for a section of one view; the
 * view's own link, in the section on show. A view of another section has no link shown, so the page's own list
 * (`site.tabs`) answers; the tab-bar test checks that the links shown are exactly the tabs that list offers.
 */
const offered = (key) => {
  const top = topOf(key), link = top ? topLink(top.key) : tabLink(key);
  if (!top || link.hidden || top.tabs.length === 1) return !link.hidden;
  return link.attrs['aria-current'] ? !tabLink(key).hidden : Boolean(page.site.tabs?.has(key));
};
/** Plain clicks, as the reader makes them, and the page given time to draw. */
const idle = async (n = 4) => { for (let i = 0; i < n; i++) await turn(); };
const press = async (a) => { a.fire('click', { button: 0 }); await idle(); };
/** The way to a tab a reader takes: its own link where it is shown (a view of the section on show, or About), else its section's, and then, where that opens another of its views, the view's own. */
async function choose(key) {
  const own = tabLink(key);
  if (own && !own.hidden) return press(own);
  await press(topLink(topOf(key).key));
  if (own && own.attrs['aria-current'] !== 'page') await press(own);
}
/** The sources line of a tab, after showing that tab: [name, full words] of each pill. */
async function sourcesOn(tab) {
  await page.go({ tab });
  return $('footer-src').hidden ? [] : $('footer-src').children.filter(withClass('pub')).map((p) => [text(p), p.attrs.title]);
}
const sourceWords = async (tab) => (await sourcesOn(tab)).map(([, words]) => words).join(', ');
/** The panels shown, by tab key. */
const panelsShown = () => TABS.filter((t) => !$(`panel-${t.key}`).hidden).map((t) => t.key);
/**
 * The words in a tab's panel. The stand-in page does not nest the elements of the markup in one another, so the panel's
 * words are those of every element with an id inside it in the markup, each with what the page has put in it.
 */
const panelText = (key, leave = []) => {
  const at = (id) => markup.indexOf(` id="${id}"`), from = at(`panel-${key}`), i = TABS.findIndex((t) => t.key === key);
  const to = i + 1 < TABS.length ? at(`panel-${TABS[i + 1].key}`) : at('footer');
  return [...byId].filter(([id]) => at(id) > from && at(id) < to && !$(id).hidden && !leave.includes(id)).map(([, el]) => text(el)).join(' ');
};
/** The element with an id in the markup that holds each element with an id (the stand-in page does not nest them). */
const staticParent = (() => {
  const out = new Map(), stack = [], VOID = new Set(['br', 'input', 'img', 'meta', 'link', 'hr']);
  for (const [whole, close, tag, rest] of markup.matchAll(/<(\/?)([a-z][a-z0-9]*)\b([^>]*)>/g)) {
    if (close) { const k = stack.map((x) => x.tag).lastIndexOf(tag); if (k >= 0) stack.length = k; continue; }
    const id = /\bid="([^"]*)"/.exec(rest)?.[1] ?? null;
    if (id) out.set(id, stack.findLast((x) => x.id)?.id ?? null);
    if (!VOID.has(tag) && !whole.endsWith('/>')) stack.push({ tag, id });
  }
  return out;
})();
/** Whether an element is shown: neither it nor anything it is in is hidden, in what the page put there and in the markup. */
function shown(el) {
  let x = el, top = el;
  for (; x; top = x, x = x.parent) if (x.hidden) return false;
  for (let id = [...byId].find(([, e]) => e === top)?.[0] ?? null; id; id = staticParent.get(id)) if ($(id).hidden) return false;
  return true;
}
/** Every element of a tab's panel: those of the markup in it and everything the page has put in them. */
const panelNodes = (key) => {
  const at = (id) => markup.indexOf(` id="${id}"`), from = at(`panel-${key}`), i = TABS.findIndex((t) => t.key === key);
  const to = i + 1 < TABS.length ? at(`panel-${TABS[i + 1].key}`) : at('footer');
  const tops = [...byId].filter(([id]) => at(id) > from && at(id) < to).map(([, el]) => el);
  return [...new Set(tops.flatMap((el) => [el, ...el.find(() => true)]))];
};
/**
 * The words a reader sees in an element: what is in it, leaving out whatever is hidden. Each run of words between two
 * elements is a line of its own, so the sentences of one element are never joined to another's.
 */
const visibleRuns = (el) => (!shown(el) ? [] : [el.children.filter((c) => c instanceof Text).map((c) => c.data).join(''), ...el.children.filter((c) => !(c instanceof Text) && !c.hidden).flatMap((c) => visibleRuns(c))].filter((w) => w.trim()));

/** The runs of words written in the markup of a tab's panel, between its tags (the stand-in page keeps elements, not those words). */
const markupRuns = (key) => {
  const at = (id) => markup.lastIndexOf('<', markup.indexOf(` id="${id}"`)), i = TABS.findIndex((t) => t.key === key);
  const part = markup.slice(at(`panel-${key}`), i + 1 < TABS.length ? at(`panel-${TABS[i + 1].key}`) : at('footer'));
  return part.split(/<[^>]*>/).map((w) => w.replace(/\s+/g, ' ').trim()).filter((w) => /[\p{L}\p{N}]/u.test(w));
};
/** The words a reader sees in an element as visibleRuns gives them, leaving out what Bill Status prints (`.printed`: a bill's title, an action, CBO's words), which are its words, not OpenGov's. */
const ownRuns = (el) => (!shown(el) || withClass('printed')(el) ? [] : [el.children.filter((c) => c instanceof Text).map((c) => c.data).join(''), ...el.children.filter((c) => !(c instanceof Text) && !c.hidden && !withClass('printed')(c)).flatMap(ownRuns)].filter((w) => w.trim()));
/** The words of a tab's panel that are OpenGov's own (ownRuns of each element of its markup), one string. */
const ownText = (key) => panelNodes(key).filter((el) => !(el instanceof Text) && !el.parent).flatMap(ownRuns).join(' ');
/** The sentences of a run of words that are longer than 25 words (a sentence ends at . ! or ?, or at a closing quote or bracket after one, as site-charts' does). */
const overlong = (run) => run.split(/(?<=[.!?][”"’)]?)\s+/).filter((sentence) => sentence.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length > 25);

test('the two rows of tabs: Federal, State, Bills and Charts in order, About at the right; under Federal its five views; each link the address of what it opens; the section and the view on show marked; a click focuses the tab\'s heading and names the window', async () => {
  // The markup: the bar holds the name, the four sections, About (outside the sections) and the year control; the row of
  // Federal's views follows the bar; each panel is a region named by its heading. (The stand-in page keeps elements, not
  // the words written between their tags in the markup: those are read from the markup.)
  const words = (inner) => inner.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  assert.deepEqual([...markup.matchAll(/<a class="tab" data-top="([^"]+)"[^>]*>(.*?)<\/a>/g)].map((m) => [m[1], words(m[2])]), TOP.map((t) => [t.key, t.label]));
  assert.deepEqual(topLinks().map((a) => [a.dataset.top, a.attrs['aria-label'] ?? null]), TOP.map((t) => [t.key, null]), 'the accessible name of a section');
  // Bills shows bills (B2): no "coming soon" beside it, at any width.
  assert.match(markup, /<a class="tab" data-top="bills" href="#\/bills">Bills<\/a>/);
  assert.doesNotMatch(html, /class="soon"|\.soon\b|coming soon/i);
  const federalViews = TOP.find((t) => t.key === 'federal').tabs;
  assert.deepEqual([...markup.matchAll(/<a class="subtab" data-tab="([^"]+)"[^>]*>([^<]*)<\/a>/g)].map((m) => m.slice(1)), federalViews.map((k) => [k, TABS.find((t) => t.key === k).label]));
  assert.deepEqual(tabLinks().map((a) => a.dataset.tab), ['about', ...federalViews]);
  // Every tab but About is in exactly one section, and the views of each section are the tabs that name it, in order.
  for (const t of TABS) assert.equal(TOP.filter((x) => x.tabs.includes(t.key)).length, t.key === 'about' ? 0 : 1, t.key);
  for (const x of TOP) assert.deepEqual(x.tabs, TABS.filter((t) => t.top === x.key).map((t) => t.key), x.key);
  const at = (id) => markup.indexOf(` id="${id}"`);
  assert.ok(at('tabs') < at('about-link') && markup.indexOf('</nav>', at('tabs')) < at('about-link') && at('about-link') < at('yearpick') && at('yearpick') < markup.indexOf('</header>'), 'About is not at the right of the top row, outside the sections');
  assert.match(markup, /<a id="about-link" class="tab about" data-tab="about" href="#\/about">About<\/a>/);
  assert.ok(markup.indexOf('</header>') < at('subtabs') && at('subtabs') < at('main'), 'the row of views is not under the bar');
  assert.match(markup, /<nav id="subtabs" aria-label="Federal" hidden><a class="subtab"/);
  assert.equal($('tabs').attrs['aria-label'], 'Sections');
  assert.equal($('mark').attrs.href, '#/overview');
  assert.deepEqual(['year-prev', 'year', 'year-next'].map((id) => $(id).attrs['aria-label']), ['Previous fiscal year', 'Fiscal year', 'Next fiscal year']);
  for (const t of TABS) {
    const panel = $(`panel-${t.key}`);
    assert.deepEqual([panel.attrs.role, panel.attrs['aria-labelledby'], $(t.heading)?.attrs.tabindex], ['region', t.heading, '-1'], `panel-${t.key}`);
  }
  // Each section keeps its id and its heading, inside its tab's panel; the panels are in the order of TABS.
  assert.deepEqual(TABS.map((t) => at(`panel-${t.key}`)), TABS.map((t) => at(`panel-${t.key}`)).sort((a, b) => a - b));
  const inside = { overview: ['title', 'kpis', 'show', 'diagram-bar', 'trail', 'stage', 'history'], debt: ['debt', 'empty-debt'], interest: ['interest', 'empty-interest'], 'trust-funds': ['trust-funds', 'empty-trust-funds'], outlook: ['outlook', 'empty-outlook'], states: ['states', 'national', 'mapstage', 'ranked', 'landnote', 'statepanel', 'empty-states'], bills: ['bills', 'bills-level', 'bills-state', 'bills-federal', 'bills-none', 'bills-index', 'bills-search', 'bills-filters', 'bills-list', 'bills-more', 'bill-page'], charts: ['charts'], about: ['about', 'about-body'] };
  TABS.forEach((t, i) => { const from = at(`panel-${t.key}`), to = i + 1 < TABS.length ? at(`panel-${TABS[i + 1].key}`) : at('footer'); for (const id of inside[t.key]) assert.ok(at(id) > from && at(id) < to, `#${id} is not in panel-${t.key}`); });
  assert.deepEqual(['history', ...SECTION_IDS, 'bills'].map(headingOf), ['The gap, year by year', 'The debt', 'Interest on the debt', 'Social Security and Medicare trust funds', 'Where it is heading', 'Bills']);
  // Bills: the heading is the markup's only words; the rest is drawn (its own test is below).
  assert.deepEqual(markupRuns('bills'), ['Bills']);
  assert.ok(switches.filter((el) => 'group' in el.dataset).every((b) => at('diagram-bar') < markup.indexOf(`data-group="${b.dataset.group}"`)), 'the grouping is not in the bar over the diagram');
  // What the old page had and this one does not.
  for (const id of ['years', 'jumps', 'trend-past']) assert.equal($(id), undefined, `#${id} is still on the page`);
  // The labels of the switch and of the list of years before 2015 are for a screen reader; the way to Charts is shown while the site offers that tab.
  assert.deepEqual(['show-k', 'history-year-k'].map((id) => $(id).attrs.class), ['sr-only', 'sr-only']);
  assert.deepEqual([$('trend-open').hidden, text($('trend-open')) || /id="trend-open"[^>]*>([^<]*)</.exec(markup)[1]], [!offered('charts'), 'Open in Charts →']);
  // The footer: the sources line, the way to About, and the independence line; the toast for a link the data does not hold.
  assert.match(markup, /<footer id="footer"><span id="footer-src"><\/span><a id="footer-about" href="#\/about">Sources &amp; method<\/a><span id="footer-own">OpenGov is independent and not affiliated with the U\.S\. government\.<\/span><\/footer>/);
  assert.deepEqual([$('toast').attrs.role, $('toast').attrs['aria-live'], $('toast').hidden], ['status', 'polite', true]);
  // As drawn, after a click on each tab offered: its panel alone; its section marked ("true" over a row of views, "page"
  // where it has none) and the view marked "page"; the row of views shown, named by its section, exactly while the section
  // offers two or more; every link shown exactly while what it opens is offered (a view of a section only while that
  // section is on show), each the address of what a press opens with everything else as it is now; the heading focused;
  // the window named; the year control exactly on the tabs that show a year; no sources line on Bills or About.
  const on = (key) => page.site.tabs.has(key);
  try {
    await show({ fy: defaultYear });
    assert.ok(TABS.some((t) => t.key === 'bills') && on('bills') && on('overview') && on('about'), 'Overview, Bills and About are not always offered');
    for (const t of TABS.filter((x) => on(x.key))) {
      globalThis.scrollY = 500;
      $('subtabs').setAttribute('aria-label', ''); // the page names the row each time it shows it, whatever the markup said
      await choose(t.key);
      const where = `the ${t.key} tab`, here = topOf(t.key), views = here ? here.tabs.filter(on) : [], row = views.length >= 2;
      assert.deepEqual(panelsShown(), [t.key], where);
      assert.deepEqual(topLinks().filter((a) => a.attrs['aria-current']).map((a) => [a.dataset.top, a.attrs['aria-current']]), here ? [[here.key, row ? 'true' : 'page']] : [], `${where}: the section marked`);
      assert.deepEqual(tabLinks().filter((a) => a.attrs['aria-current']).map((a) => [a.dataset.tab, a.attrs['aria-current']]), tabLink(t.key) ? [[t.key, 'page']] : [], `${where}: the view marked`);
      assert.deepEqual([$('subtabs').hidden, row ? $('subtabs').attrs['aria-label'] : null], [!row, row ? here.label : null], `${where}: the row of views`);
      for (const a of topLinks()) {
        const x = TOP.find((y) => y.key === a.dataset.top), to = [page.site.last[x.key], ...x.tabs].find(on) ?? null;
        assert.equal(a.hidden, !to, `${where}: whether ${x.key} is shown`);
        if (to) assert.equal(a.attrs.href, formatRoute({ ...page.state, tab: to }, index), `${where}: the link of ${x.key}`);
      }
      for (const a of tabLinks()) {
        const key = a.dataset.tab, x = topOf(key);
        assert.equal(a.hidden, !on(key) || (x !== null && x !== here), `${where}: whether ${key} is shown`);
        assert.equal(a.attrs.href, formatRoute({ ...page.state, tab: key }, index), `${where}: the link of ${key}`);
      }
      assert.equal(location.hash, formatRoute(page.state, index), where);
      assert.deepEqual([document.activeElement, document.activeElement?.focused?.preventScroll, globalThis.scrollY], [$(t.heading), true, 0], `${where}: the heading is not focused at the top of the page`);
      assert.equal(document.title, t.year ? `${t.label}, ${page.state.fy} · OpenGov` : `${t.label} · OpenGov`, where);
      assert.equal($('yearpick').hidden, !t.year, `${where}: the year control`);
      if (t.key === 'about') assert.equal($('footer-src').hidden, true, `${where}: a line of sources`);
      // Bills names GovInfo while it shows the federal bills, and nothing else.
      if (t.key === 'bills') assert.deepEqual($('footer-src').hidden ? [] : $('footer-src').children.filter(withClass('pub')).map(text), fileOf(index, 'bills') ? ['GovInfo'] : [], `${where}: the line of sources`);
    }
    await choose('bills');
    assert.deepEqual([document.title, $('yearpick').hidden, $('footer-src').hidden], ['Bills · OpenGov', true, !fileOf(index, 'bills')]);
    // The year control is on the five views of Federal and on States, and nowhere else.
    assert.deepEqual(TABS.filter((t) => t.year).map((t) => t.key), [...federalViews, 'states']);
    // Charts is offered exactly while index.json names its catalog.
    assert.equal(offered('charts'), Boolean(fileOf(index, 'charts')));
    // A section opens the last of its views shown during the visit: after Debt and then Charts, Federal is Debt's address,
    // and a press on it opens Debt with its heading focused. Not kept in the browser: a new visit opens Overview.
    const away = offered('charts') ? 'charts' : 'bills';
    if (offered('debt')) {
      await choose('debt');
      await choose(away);
      assert.equal(topLink('federal').attrs.href, formatRoute({ ...page.state, tab: 'debt' }, index));
      const at0 = browser.at;
      await press(topLink('federal'));
      assert.deepEqual([page.state.tab, panelsShown(), document.activeElement, browser.at], ['debt', ['debt'], $('h-debt'), at0 + 1]);
      await inNewTab('lastview', async () => { await idle(6); assert.equal(topLink('federal').attrs.href, `#/overview?fy=${defaultYear}`); await choose(away); assert.equal(topLink('federal').attrs.href, `#/overview?fy=${defaultYear}`); });
      await choose('overview');
    }
    // A row that scrolls sideways brings the link on show to its middle, and never scrolls the page: on a phone the row of
    // views is in the flow of the page, and a change of year with the page scrolled down must leave it where it is.
    if (offered('outlook') && offered('debt')) {
      await choose('outlook');
      const row = $('subtabs'), link = tabLink('outlook'), other = years.find((fy) => fy !== page.state.fy);
      try {
        Object.assign(row, { rect: { left: 0, top: 84, width: 390, height: 40 }, scrollWidth: 520, clientWidth: 390, scrollLeft: 0 });
        link.rect = { left: 400, top: 84, width: 60, height: 40 };
        globalThis.scrollY = 700;
        $('year').fire('change', { target: { value: String(other) } });
        await idle();
        assert.deepEqual([row.scrollLeft, globalThis.scrollY], [400 + 30 - 195, 700], 'the view on show is not brought to the middle of its row, or the page scrolled');
        // A row that fits is not scrolled.
        Object.assign(row, { scrollWidth: 390, scrollLeft: 0 });
        $('year').fire('change', { target: { value: String(defaultYear) } });
        await idle();
        assert.equal(row.scrollLeft, 0);
      } finally { for (const el of [row, link]) { delete el.rect; delete el.scrollWidth; delete el.clientWidth; delete el.scrollLeft; } globalThis.scrollY = 0; }
    }
    // The stylesheet: either mark of the section on show looks as the view on show does; from 760 pixels the row of views
    // is sticky under the bar (56 high), and a heading scrolled to clears both rows; between a phone and 980 pixels the
    // name loses its tagline, so the four sections fit beside About and the year control.
    assert.match(css, /\n\s*\.tab\[aria-current\] \{ color: var\(--fg\); border-bottom-color: var\(--fg\); font-weight: 650; \}/);
    assert.match(css, /@media \(min-width: 760px\) \{\n\s*#subtabs \{ position: sticky; top: 56px; z-index: 14; \}\n\s*section\.part, section\.time \{ scroll-margin-top: 104px; \}/);
    assert.match(css, /\n\s*#subtabs \{ display: flex;[^}]*height: 40px;/);
    assert.match(css, /@media \(min-width: 760px\) and \(max-width: 979px\) \{ #mark span \{ display: none; \} \}/);
    // A middle click, or one with a key held, is the browser's: it opens the tab's address elsewhere and this page stays as it is.
    const before = [page.state.tab, location.hash];
    for (const a of [tabLink('debt') ?? tabLink('about'), topLink('bills')]) { a.fire('click', { button: 1 }); a.fire('click', { button: 0, metaKey: true }); }
    await idle();
    assert.deepEqual([page.state.tab, location.hash], before);
    // Back is not a click: the tab before is shown and the focus stays where it was.
    const focused = document.activeElement;
    history.back();
    await idle();
    assert.equal(document.activeElement, focused, 'Back moved the focus');
  } finally { await show({ fy: defaultYear }); }
});

test('no tab prints an instruction to click or tap: the words on the page are about the numbers', async () => {
  const said = [];
  const place = file(`states/${defaultYear}.json`).states.find((st) => st.name === someState.name);
  try {
    for (const view of [...TABS.filter((t) => offered(t.key)).map((t) => ({ fy: defaultYear, tab: t.key })), { fy: defaultYear, place: place.name }, { fy: defaultYear, group: 'agency' }]) {
      await show(view);
      // Inside a purpose too, where the trail used to say it.
      if (view.tab === 'overview') { page.mainFlow.path = [resolve({ top: page.mainFlow.top, path: [] }).R.find((n) => n.kids).id]; page.drawFlow(page.mainFlow); }
      // The hint over the diagram on a first visit is the one line that says how to use it (its own test is below).
      // On Bills, the words Bill Status prints (a bill's title, an action) are its own, not the page's.
      const words = `${page.state.tab === 'bills' ? ownText('bills') : panelText(page.state.tab, ['hint'])} ${text($('footer-src'))}`;
      assert.ok(words.length > 50, `${JSON.stringify(view)}: the panel has no words`);
      if (/\b(click|tap)\b/i.test(words)) said.push(`${JSON.stringify(view)}: “${/[^.]*\b(click|tap)\b[^.]*/i.exec(words)[0].trim()}”`);
    }
  } finally { await show({ fy: defaultYear, group: 'purpose' }); }
  assert.deepEqual(said, []);
});

test('a tab for each part of the site that has data, the same in every year; a year without a tab\'s data shows the tab\'s empty state, whose button shows the default year', async () => {
  const def = file(`fiscal-years/${defaultYear}.json`);
  const check = (where) => {
    for (const id of SECTION_IDS) assert.equal(offered(id), page.SECTIONS[id].has(index, def), `${where}: the ${id} tab`);
    assert.equal(offered('states'), index.fiscal_years.some((y) => y.states_file), `${where}: the states tab`);
    for (const id of ['overview', 'about']) assert.ok(offered(id), `${where}: ${id}`);
    // A tab offered shows its section or its empty state, never both and never neither.
    for (const id of [...SECTION_IDS, 'states']) if (offered(id)) assert.equal($(id).hidden, !$(`empty-${id}`).hidden, `${where}: #${id} and its empty state`);
    for (const id of [...SECTION_IDS, 'states']) for (const bad of slips($(`empty-${id}`))) assert.fail(`${where}: the empty state of ${id} prints “${bad}”`);
  };
  await show({ fy: defaultYear });
  check('as the data stands');
  const bar = () => [...topLinks(), ...tabLinks()].map((a) => a.hidden), tabs = bar();
  for (const fy of years) { await show({ fy }); check(`${fy}`); assert.deepEqual(bar(), tabs, `${fy}: the tabs changed with the year`); }
  // Made up: the debt's data only in the default year. Its tab stays; another year shows the empty state, and its button the default year.
  const debtPart = page.SECTIONS.debt, kept = { ...debtPart }, other = years.find((fy) => fy !== defaultYear);
  try {
    Object.assign(debtPart, { has: (ix, year) => year?.fiscal_year === defaultYear && kept.has(ix, year) });
    await show({ fy: other, tab: 'debt' });
    check('the debt only in the default year');
    assert.deepEqual([offered('debt'), $('debt').hidden, $('empty-debt').hidden], [kept.has(index, def), true, !kept.has(index, def)]);
    if (kept.has(index, def)) {
      assert.deepEqual($('empty-debt').children.map(text), [`Debt has nothing for fiscal year ${other}.`, `Show ${defaultYear}`]);
      const at = browser.at;
      $('empty-debt').children[1].fire('click');
      await idle();
      assert.deepEqual([page.state.fy, page.state.tab, $('debt').hidden, $('empty-debt').hidden, browser.at], [defaultYear, 'debt', false, true, at + 1]);
    }
    // No data in any year: no tab, in any year.
    Object.assign(debtPart, { has: () => false });
    for (const fy of [defaultYear, other]) { await show({ fy }); assert.equal(offered('debt'), false); }
  } finally { Object.assign(debtPart, kept); await show({ fy: defaultYear }); }
  check('as the data stands, again');
});

test('the address: every tab opens from its own, and a shared address draws the same page as the same view reached by clicks', async () => {
  const other = finished.findLast((y) => y.fiscal_year !== defaultYear).fiscal_year;
  const top = resolve({ top: federal(other, 'agency'), path: [] }), agency = top.R.find((n) => n.kids);
  const funds = trustFile()?.funds.map((f) => f.key) ?? [];
  const place = file(`states/${other}.json`).states.find((st) => st.name === someState.name);
  const views = [
    [`#/debt?fy=${other}${page.persp.on.share ? '&show=share' : ''}`, async () => { if (page.persp.on.share) { switches.find((b) => b.dataset.show === 'share').fire('click'); await idle(); } $('year').fire('change', { target: { value: String(other) } }); await idle(); await choose('debt'); }],
    [`#/overview?fy=${other}&group=agency&at=${encodeURIComponent(agency.id)}`, async () => { $('year').fire('change', { target: { value: String(other) } }); await idle(); switches.find((b) => b.dataset.group === 'agency').fire('click'); await idle(); $('flow').find(withClass('item')).find((g) => g.attrs['aria-label'].startsWith(`${agency.label}:`)).fire('click'); await idle(); }],
    ...(funds.length > 1 ? [[`#/trust-funds?fy=${other}&fund=${funds.at(-1)}`, async () => { $('year').fire('change', { target: { value: String(other) } }); await idle(); await choose('trust-funds'); $('trust-funds-body').find(withClass('funds'))[0].children.at(-1).fire('click'); await idle(); }]] : []),
    [`#/states?fy=${other}&map=per_person&st=${place.code}`, async () => { $('year').fire('change', { target: { value: String(other) } }); await idle(); await choose('states'); switches.find((b) => b.dataset.mode === 'per_person').fire('click'); await idle(); shapesOf($('mapstage')).get(place.name)[0].fire('click'); await idle(6); }],
    // A view of Federal reached from outside the section (About, which every drawing draws; Bills and Charts are drawn only
    // once shown): its section's link, then the view's in the row under it.
    ...(offered('interest') ? [[`#/interest?fy=${other}`, async () => { $('year').fire('change', { target: { value: String(other) } }); await idle(); await choose('about'); await press(topLink('federal')); await press(tabLink('interest')); }]] : []),
    ['#/bills', async () => { await choose('bills'); }],
    // A bill's page: the newest of the list (the first row), opened from its row.
    ...(fileOf(index, 'bills') ? [[`#/bills?bill=${billsModel(file(fileOf(index, 'bills'))).rows[0].id}`, async () => { await choose('bills'); await idle(6); $('bills-list').find(withClass('bill-row'))[0].fire('click', { button: 0 }); await idle(6); }]] : []),
    ['#/about', async () => { await choose('about'); }],
  ];
  for (const [i, [hash, clicks]] of views.entries()) {
    let opened, clicked;
    await inNewTab(`address${i}`, async () => { await idle(); opened = { page: snapshot(), hash: location.hash, toast: $('toast').hidden }; }, hash);
    await inNewTab(`clicks${i}`, async () => { await idle(); await clicks(); clicked = { page: snapshot(), hash: location.hash }; });
    assert.equal(opened.hash, hash, `${hash} was rewritten as ${opened.hash}`);
    assert.equal(clicked.hash, hash, `the clicks for ${hash} led to ${clicked.hash}`);
    assert.equal(opened.toast, true, `${hash}: the page said part of the link was not in the data`);
    assert.equal(firstDifference(opened.page, clicked.page), null, `${hash} does not draw the page the clicks draw`);
  }
  // Every tab offered opens from an address with nothing but its name.
  // Charts with no series named opens the catalog's default chart, and the address says which series (and nothing else: how amounts are shown is the site's, and the years are all of them).
  const arrival = (key) => (key === 'charts' ? defaultChart(CATALOG) : {});
  for (const t of TABS.filter((x) => offered(x.key))) await inNewTab(`tab${t.key.replace(/\W/g, '')}`, async () => { await idle(8); assert.deepEqual([panelsShown(), location.hash], [[t.key], formatRoute({ tab: t.key, fy: defaultYear, ...arrival(t.key) }, index)]); }, `#/${t.key}`);
  // A section's own address opens its first view, says nothing, and is replaced in the same entry by the view's own address.
  for (const [alias, tab] of [['federal', 'overview'], ['state', 'states']].filter(([, k]) => offered(k))) {
    await inNewTab(`alias${alias}`, async () => {
      await idle(8);
      assert.deepEqual([panelsShown(), location.hash, history.length, $('toast').hidden], [[tab], `#/${tab}?fy=${defaultYear}`, 1, true], `#/${alias}`);
      assert.ok(['true', 'page'].includes(topLink(alias).attrs['aria-current']), `#/${alias}: its section is not marked`);
    }, `#/${alias}`);
  }
});

test('an address the data does not hold: the page draws what it can, replaces the address, and says once what it left out', async () => {
  const cases = [
    ['#/overview?fy=2999', `#/overview?fy=${defaultYear}`, 'fy=2999'],
    [`#/overview?fy=${defaultYear}&at=flow.no_such_branch`, `#/overview?fy=${defaultYear}`, `flow.no_such_branch (${defaultYear})`],
    [`#/states?fy=${defaultYear}&st=ZZ`, `#/states?fy=${defaultYear}`, `ZZ (${defaultYear})`],
    [`#/debt?fy=${defaultYear}&group=agency&show=sideways`, `#/debt?fy=${defaultYear}`, 'group=agency; show=sideways'],
    ['#/no-such-tab', `#/overview?fy=${defaultYear}`, 'no-such-tab'],
  ];
  for (const [i, [hash, kept, what]] of cases.entries()) {
    await inNewTab(`dropped${i}`, async (tab) => {
      await idle(6);
      assert.equal(location.hash, kept, hash);
      assert.deepEqual([$('toast').hidden, text($('toast'))], [false, `Part of this link is not in the data: ${what}.`], hash);
      assert.equal(history.length, 1, `${hash}: the address was not replaced`);
      // Said once: the page drawn again later says nothing more.
      $('toast').textContent = '';
      await tab.render();
      assert.equal(text($('toast')), '', `${hash}: the toast was said again`);
    }, hash);
  }
  // A path the year has in part is cut back to its deepest level that exists, and names the rest.
  const purpose = resolve({ top: federal(defaultYear, 'purpose'), path: [] }).R.find((n) => n.kids && n.id !== 'flow.other_functions');
  await inNewTab('cut', async (tab) => {
    await idle(6);
    assert.deepEqual([location.hash, tab.mainFlow.path, text($('toast'))], [`#/overview?fy=${defaultYear}&at=${encodeURIComponent(purpose.id)}`, [purpose.id], `Part of this link is not in the data: ${purpose.label} › nothing.here (${defaultYear}).`]);
  }, `#/overview?fy=${defaultYear}&at=${encodeURIComponent(purpose.id)}/nothing.here`);
  // The old anchors of the page of one column open their tabs.
  for (const [hash, tab] of [['#debt', 'debt'], ['#interest', 'interest'], ['#trust-funds', 'trust-funds'], ['#outlook', 'outlook'], ['#states', 'states'], ['#statepanel', 'states'], ['#footer', 'about'], ['#anything', 'overview']]) {
    if (!offered(tab)) continue;
    await inNewTab(`legacy${tab.replace(/\W/g, '')}${hash.replace(/\W/g, '')}`, async (opened) => { await idle(6); assert.deepEqual([opened.state.tab, location.hash, $('toast').hidden], [tab, formatRoute({ tab, fy: defaultYear }, index), true], hash); }, hash);
  }
});

test('Back and Forward: a tab, a year, a level of the diagram and a state are each a step; how amounts are shown, the grouping, the measure, the range, the fund and the map\'s measure replace the step they are in; Back restores the place scrolled to', async () => {
  try {
    await show({ fy: defaultYear });
    const other = finished.findLast((y) => y.fiscal_year !== defaultYear).fiscal_year;
    // Where the page is in the history: earlier tests may have left steps ahead of it, which a new step replaces, as in a browser.
    const base = browser.at;
    const step = async (what, act, push) => { const n = browser.at; await act(); await idle(); assert.deepEqual([browser.at, history.length], [n + (push ? 1 : 0), browser.at + 1], `${what}: ${push ? 'not a step in the history' : 'a new step in the history'}`); return location.hash; };
    const press = (name, value) => async () => switches.find((b) => b.dataset[name] === value).fire('click');
    if (page.persp.on.share) await step('how amounts are shown', press('show', 'share'), false);
    await step('the grouping', press('group', 'agency'), false);
    await step('the grouping, back', press('group', 'purpose'), false);
    if (page.hist.H) await step('the range', press('range', '1940'), false);
    const both = (fy) => resolve({ top: federal(fy, 'purpose'), path: [] }).R.filter((n) => n.kids && n.id !== 'flow.other_functions').map((n) => n.id);
    const id = both(defaultYear).find((x) => both(other).includes(x));
    const e0 = location.hash;
    const e1 = await step('a level of the diagram', async () => $('flow').find(withClass('item')).find((g) => g.attrs['aria-label'].startsWith(`${resolve({ top: page.mainFlow.top, path: [] }).R.find((n) => n.id === id).label}:`)).fire('click'), true);
    const measured = page.state.measure;
    globalThis.scrollY = 1234;
    const e2 = await step('a year', async () => $('year').fire('change', { target: { value: String(other) } }), true);
    const keys = trustFile()?.funds.map((f) => f.key) ?? [];
    let e3 = null;
    if (offered('trust-funds')) {
      globalThis.scrollY = 321;
      e3 = await step('a tab', () => choose('trust-funds'), true);
      if (keys.length > 1) e3 = await step('the fund', async () => $('trust-funds-body').find(withClass('funds'))[0].children.at(-1).fire('click'), false);
    }
    const e4a = await step('the States tab', () => choose('states'), true);
    const e4 = await step('the map\'s measure', press('mode', 'per_person'), false);
    const place = file(`states/${other}.json`).states.find((st) => st.name === someState.name);
    const e5 = await step('a state', async () => shapesOf($('mapstage')).get(place.name)[0].fire('click'), true);
    assert.equal(e4a.replace(/&map=per_person/, ''), e4.replace(/&map=per_person/, ''));
    assert.deepEqual([page.state.st, $('statepanel').hidden, $('national').hidden], [place.code, false, true]);
    // Back, step by step: each restores what the step changed, and the place scrolled to where one was kept.
    const back = async () => { history.back(); await idle(6); return location.hash; };
    assert.equal(await back(), e4);
    assert.deepEqual([page.state.tab, page.state.st, page.state.map, $('statepanel').hidden, $('national').hidden], ['states', null, 'per_person', true, false]);
    if (e3) {
      assert.equal(await back(), e3);
      assert.deepEqual([page.state.tab, panelsShown(), page.state.fund], ['trust-funds', ['trust-funds'], keys.length > 1 ? keys.at(-1) : null]);
      if (keys.length > 1) assert.equal($('trust-funds-body').find(withClass('funds'))[0].children.at(-1).attrs['aria-pressed'], 'true');
    }
    assert.equal(await back(), e2);
    assert.deepEqual([page.state.tab, page.state.fy, page.mainFlow.path, globalThis.scrollY], ['overview', other, [id], e3 ? 321 : 1234]);
    assert.equal(await back(), e1);
    assert.deepEqual([page.state.fy, page.mainFlow.path, page.state.measure, text($('title').children.at(-1)), globalThis.scrollY], [defaultYear, [id], measured, `${defaultYear}${file(`fiscal-years/${defaultYear}.json`).complete ? '' : ', so far'}`, 1234]);
    assert.equal(await back(), e0);
    assert.deepEqual(page.mainFlow.path, []);
    assert.deepEqual([browser.at, history.length], [base, base + (e3 ? 5 : 4) + 1], 'Back added or lost steps');
    // And Forward to the state again.
    for (let i = 0; i < (e3 ? 5 : 4); i++) { history.forward(); await idle(6); }
    assert.deepEqual([location.hash, page.state.st, $('statepanel').hidden, text($('st-name'))], [e5, place.code, false, place.name]);
    // "‹ All states" closes the page as a step of its own, and Back opens it again.
    $('st-close').fire('click');
    await idle(6);
    assert.deepEqual([page.state.st, $('statepanel').hidden, browser.at], [null, true, base + (e3 ? 6 : 5)]);
    history.back(); await idle(6);
    assert.deepEqual([page.state.st, text($('st-name'))], [place.code, place.name]);
  } finally { page.state.show = 'dollars'; page.state.range = '2015'; page.state.measure = 'paid'; page.state.fund = null; await show({ fy: defaultYear, mode: 'total', tab: 'overview' }); }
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

// ---- 2b'. The ⓘ, the tags, the hint, and the lines under the headline numbers ---------------------------------------

/** The Overview views these tests walk: the top in dollars and converted, inside a purpose in each measure, since 1940, the year in progress. */
async function overviewViews(each) {
  const both = index.fiscal_years.filter((y) => y.accounts_file && y.detail_file).map((y) => y.fiscal_year).at(-1);
  const committedOnly = index.fiscal_years.find((y) => !y.accounts_file && y.detail_file && y.complete)?.fiscal_year;
  const views = [
    { where: 'the top, in dollars', fy: defaultYear },
    ...(page.persp.on.share ? [{ where: 'the top, as a share of GDP', fy: defaultYear, show: 'share' }] : []),
    { where: 'by agency', fy: defaultYear, group: 'agency' },
    ...(both ? [{ where: `inside a purpose, paid out, ${both}`, fy: both, open: true }] : []),
    ...(committedOnly ? [{ where: `inside a purpose, committed only, ${committedOnly}`, fy: committedOnly, open: true }] : []),
    ...(page.hist.H ? [{ where: 'since 1940', fy: defaultYear, range: '1940' }] : []),
    ...(page.persp.on.per_person && page.hist.H ? [{ where: 'since 1940, per person', fy: defaultYear, range: '1940', show: 'per_person' }] : []),
    { where: 'the year in progress', fy: years.at(-1) },
  ];
  try {
    for (const v of views) {
      Object.assign(page.state, { show: v.show ?? 'dollars', range: v.range ?? '2015', measure: 'paid' });
      await show({ fy: v.fy, group: v.group ?? 'purpose' });
      if (v.open) { page.mainFlow.path = [resolve({ top: page.mainFlow.top, path: [] }).R.find((n) => n.kids && n.id !== 'flow.other_functions').id]; page.drawFlow(page.mainFlow); }
      await each(v.where);
    }
  } finally { Object.assign(page.state, { show: 'dollars', range: '2015', measure: 'paid' }); await show({ fy: defaultYear }); }
}
/** Every ⓘ and tag on a tab that a reader can reach, and the note each names. */
const triggers = (key = 'overview') => { const nodes = panelNodes(key); return nodes.filter((el) => el.tag === 'button' && (withClass('i')(el) || withClass('tag')(el)) && shown(el)).map((b) => ({ b, note: nodes.find((n) => n.attrs.id === b.attrs['aria-controls']) ?? null })); };
/**
 * The views of the Debt and Interest tabs these tests walk: the default year in dollars and converted, the year in
 * progress, and every year whose views give a tag the default year's do not (a Table 6 that does not match, a weekend
 * year-end), so every kind of tag the saved data has is drawn.
 */
async function tabViews(tab, each) {
  if (tab === 'trust-funds' || tab === 'outlook') return moreViews(tab, each);
  if (tab === 'states') return statesViews(each);
  const kinds = (fy) => { const year = file(`fiscal-years/${fy}.json`), m = tab === 'debt' ? debtOf(fy) : interestOf(fy); return m ? (tab === 'debt' ? tagsIn(m).map(([id, t]) => `${id}:${t.words.replace(/[−+]?\$[\d,.]+[KMBT]?/g, '$').replace(/[A-Z][a-z]{2} \d+/g, 'day')}`) : [m.bridge ? 'steps' : 'none']).concat(year.complete ? [] : ['in progress']) : []; };
  const seen = new Set(kinds(defaultYear)), more = [];
  for (const fy of years) if (kinds(fy).some((k) => !seen.has(k))) { more.push(fy); kinds(fy).forEach((k) => seen.add(k)); }
  const views = [{ where: `${defaultYear}, in dollars`, fy: defaultYear }, ...(page.persp.on.share ? [{ where: `${defaultYear}, as a share of GDP`, fy: defaultYear, show: 'share' }] : []), ...(page.persp.on.per_person ? [{ where: `${defaultYear}, per person`, fy: defaultYear, show: 'per_person' }] : []), ...more.map((fy) => ({ where: `${fy}`, fy }))];
  try {
    for (const v of views) {
      page.state.show = v.show ?? 'dollars';
      await show({ fy: v.fy, tab });
      await each(v.where);
    }
  } finally { page.state.show = 'dollars'; await show({ fy: defaultYear }); }
}

/**
 * The views of the States tab these tests walk: the map of the default year, the newest year (in progress) and a settled
 * year; the ranked view per person; a state's page in the default and the newest year; a state shown as a list.
 */
async function statesViews(each) {
  const settled = awardYears.find((fy) => file(`states/${fy}.json`).awards_settled), last = awardYears.at(-1);
  const views = [
    { where: `${defaultYear}, the map`, fy: defaultYear, mode: 'total' },
    { where: `${defaultYear}, ranked per person`, fy: defaultYear, mode: 'per_person', view: 'ranked' },
    { where: `${last}, the map`, fy: last, mode: 'total' },
    ...(settled ? [{ where: `${settled}, settled, the map`, fy: settled, mode: 'total' }] : []),
    { where: `${defaultYear}, ${someState.name}`, fy: defaultYear, mode: 'total', place: someState.name },
    { where: `${last}, ${someState.name}, per person`, fy: last, mode: 'per_person', place: someState.name },
    ...listed.slice(0, 1).map(({ fy, st }) => ({ where: `${fy}, ${st.name}, a list`, fy, mode: 'total', place: st.name })),
  ];
  try {
    for (const v of views) {
      page.state.view = v.view ?? 'map';
      await show({ fy: v.fy, mode: v.mode, place: v.place ?? null });
      await each(v.where);
    }
  } finally { page.state.view = 'map'; await show({ fy: defaultYear, mode: 'total', tab: 'overview' }); }
}

/**
 * The views of the Trust funds and Outlook tabs these tests walk. Trust funds: the default year with each fund, the year
 * in progress, a year a fund has no holdings for, and a converted mode. Outlook: the default year in every way of showing
 * amounts that converts anything.
 */
async function moreViews(tab, each) {
  const T = trustFile(), modes = ['dollars', 'share', 'real', 'per_person'].filter((m) => m === 'dollars' || page.persp.on[m]);
  const bare = T ? T.funds.map((f) => [f.key, T.years.find((E) => E.funds[f.key] && !E.funds[f.key].held_end)?.fiscal_year]).filter(([, fy]) => fy && years.includes(fy)) : [];
  const views = tab === 'outlook' ? modes.map((show) => ({ where: `${defaultYear}, ${show}`, fy: defaultYear, show }))
    : [...(T?.funds ?? []).map((f) => ({ where: `${defaultYear} ${f.key}`, fy: defaultYear, fund: f.key })), { where: `${years.at(-1)}, in progress`, fy: years.at(-1) },
      ...bare.slice(0, 1).map(([fund, fy]) => ({ where: `${fy} ${fund}, no holdings`, fy, fund })), ...modes.slice(1, 2).map((show) => ({ where: `${defaultYear}, ${show}`, fy: defaultYear, show }))];
  try {
    for (const v of views) {
      Object.assign(page.state, { show: v.show ?? 'dollars', fund: v.fund ?? null });
      await show({ fy: v.fy, tab });
      await each(v.where);
    }
  } finally { Object.assign(page.state, { show: 'dollars', fund: null }); await show({ fy: defaultYear }); }
}

test('every ⓘ and tag on Overview: closed as drawn, pointing at a note on the page that is hidden and has words; a press opens it and another closes it; Escape on it or in its note closes it and gives the focus back', async () => {
  const problems = [];
  let seen = 0;
  await overviewViews(async (where) => {
    for (const { b, note } of triggers()) {
      seen++;
      const what = `${where}: “${b.attrs['aria-label']}”`;
      if (b.attrs['aria-expanded'] !== 'false') problems.push(`${what} is drawn open`);
      if (!note) { problems.push(`${what} points at ${b.attrs['aria-controls']}, which is not on the page`); continue; }
      if (!note.hidden || !text(note).trim()) problems.push(`${what}: its note is ${note.hidden ? '' : 'not '}hidden, with words “${text(note)}”`);
      if (withClass('tag')(b) && b.attrs['aria-describedby'] !== note.attrs.id) problems.push(`${what} is not described by its note`);
      b.fire('click');
      if (note.hidden || b.attrs['aria-expanded'] !== 'true' || !shown(note)) problems.push(`${what}: a press does not open its note`);
      b.fire('click');
      if (!note.hidden || b.attrs['aria-expanded'] !== 'false') problems.push(`${what}: a second press does not close it`);
      for (const on of [b, note]) {
        b.fire('click'); document.activeElement = null;
        on.fire('keydown', { key: 'Escape' });
        if (!note.hidden || document.activeElement !== b) problems.push(`${what}: Escape ${on === b ? 'on it' : 'in its note'} does not close it and give it the focus`);
      }
    }
  });
  assert.ok(seen > 20, `only ${seen} ⓘ and tags were found`);
  none(problems, 'the ⓘ and tags of Overview');
});

test('with every note closed, the words in view on Overview keep the rules: each tag\'s words its own rule; the ⓘ of the switch, the diagram and the chart; and no sentence outside a note or a pop-up runs past 25 words', async () => {
  const problems = [];
  await overviewViews(async (where) => {
    const tags = triggers().filter(({ b }) => withClass('tag')(b));
    for (const { b, note } of tags) {
      const words = b.children.filter((c) => c instanceof Text).map((c) => c.data).join('');
      const bad = checkTag({ rule: b.attrs['data-rule'], words, names: b.attrs['data-names']?.split('|') ?? [], body: [text(note)] });
      if (bad) problems.push(`${where}: ${bad}`);
      if (b.attrs['aria-label'] !== `${words}, explanation`) problems.push(`${where}: “${words}” is read as “${b.attrs['aria-label']}”`);
    }
    // In a converted mode the diagram says it stays in dollars, in view.
    if (page.state.show !== 'dollars' && !tags.some(({ b }) => b.attrs['data-rule'] === 'kept')) problems.push(`${where}: nothing in view says the diagram stays in dollars`);
    for (const id of ['flow-i', 'trend-i', ...(!$('show').hidden ? ['show-i'] : [])]) if (!shown($(id))) problems.push(`${where}: #${id} is not in view`);
    // What the page put on the panel, and the words written in its markup (which the stand-in page does not keep).
    const at = (id) => markup.indexOf(` id="${id}"`), written = markup.slice(at('panel-overview'), at('panel-debt')).split(/<[^>]*>/).filter((w) => w.trim());
    for (const run of [...panelNodes('overview').filter((el) => !(el instanceof Text) && !el.parent).flatMap(visibleRuns), ...written]) {
      for (const sentence of run.split(/(?<=[.!?])\s+/)) { const n = sentence.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length; if (n > 25) problems.push(`${where}: ${n} words in view: “${sentence}”`); }
    }
  });
  none(problems, 'the words in view on Overview');
});

test('an address with notes=open draws every note on Overview open, and the page drawn again keeps them open', async () => {
  await inNewTab('notesopen', async (tab) => {
    await idle(6);
    const all = triggers();
    assert.ok(all.length >= 4, `${all.length} ⓘ and tags`);
    for (const { b, note } of all) assert.deepEqual([b.attrs['aria-expanded'], note?.hidden], ['true', false], b.attrs['aria-label']);
    switches.find((x) => x.dataset.group === 'agency').fire('click');
    await idle(6);
    assert.ok(triggers().every(({ b, note }) => b.attrs['aria-expanded'] === 'true' && note && !note.hidden), 'a note was closed when the page was drawn again');
    assert.match(location.hash, /[?&]notes=open\b/);
  }, `#/overview?fy=${defaultYear}&notes=open`);
});

test('every ⓘ and tag on the Debt, Interest, Trust funds, Outlook and States tabs: closed as drawn, pointing at a note on the page that is hidden and has words; a press opens it and another closes it; Escape on it or in its note closes it and gives the focus back; with every note closed, each tag\'s words keep its rule, and no sentence in view runs past 25 words', async () => {
  const problems = [];
  const seen = { debt: 0, interest: 0, 'trust-funds': 0, outlook: 0, states: 0 };
  for (const tab of ['debt', 'interest', 'trust-funds', 'outlook', 'states'].filter(offered)) {
    await tabViews(tab, async (where) => {
      where = `${tab}, ${where}`;
      for (const { b, note } of triggers(tab)) {
        seen[tab]++;
        const what = `${where}: “${b.attrs['aria-label']}”`;
        if (b.attrs['aria-expanded'] !== 'false') problems.push(`${what} is drawn open`);
        if (!note) { problems.push(`${what} points at ${b.attrs['aria-controls']}, which is not on the page`); continue; }
        if (!note.hidden || !text(note).trim()) problems.push(`${what}: its note is ${note.hidden ? '' : 'not '}hidden, with words “${text(note)}”`);
        if (withClass('tag')(b)) {
          if (b.attrs['aria-describedby'] !== note.attrs.id) problems.push(`${what} is not described by its note`);
          const bad = checkTag({ rule: b.attrs['data-rule'], words: tagWords(b), names: b.attrs['data-names']?.split('|') ?? [], body: [text(note)] });
          if (bad) problems.push(`${where}: ${bad}`);
          // Every amount in its words is in its note: as printed, or to the cent there.
          const said = text(note).replace(/−/g, ''), full = [...said.matchAll(/\$[\d,]+\.\d\d/g)].map((x) => money(Number(x[0].replace(/[$,]/g, ''))));
          for (const a of [...tagWords(b).matchAll(/−?\$\d[\d,]*(\.\d+)?[KMBT]?/g)].map((x) => x[0].replace(/^−/, ''))) if (!said.includes(a) && !full.includes(a)) problems.push(`${where}: “${tagWords(b)}” gives ${a}, its note does not`);
          if (b.attrs['aria-label'] !== `${tagWords(b)}, explanation`) problems.push(`${where}: “${tagWords(b)}” is read as “${b.attrs['aria-label']}”`);
        }
        b.fire('click');
        if (note.hidden || b.attrs['aria-expanded'] !== 'true' || !shown(note)) problems.push(`${what}: a press does not open its note`);
        b.fire('click');
        if (!note.hidden || b.attrs['aria-expanded'] !== 'false') problems.push(`${what}: a second press does not close it`);
        for (const on of [b, note]) {
          b.fire('click'); document.activeElement = null;
          on.fire('keydown', { key: 'Escape' });
          if (!note.hidden || document.activeElement !== b) problems.push(`${what}: Escape ${on === b ? 'on it' : 'in its note'} does not close it and give it the focus`);
        }
      }
      // In a converted mode the section says it stays in dollars, in view; the outlook, as a share of GDP, whose GDP each share is of.
      const rules = triggers(tab).map(({ b }) => b.attrs['data-rule']);
      if (tab === 'outlook' && page.state.show === 'share') { if (!rules.includes('measure')) problems.push(`${where}: nothing in view says whose GDP the shares are of`); }
      else if (page.state.show !== 'dollars' && !rules.includes('kept')) problems.push(`${where}: nothing in view says the section stays in dollars`);
      // Where a projection or the request is drawn, what it is stays in view.
      if (tab === 'outlook') {
        const words = panelNodes(tab).filter((el) => !(el instanceof Text) && !el.parent).flatMap(visibleRuns).join(' ');
        if (page.proj.Pr && !words.includes('CBO projection · not money spent')) problems.push(`${where}: “not money spent” is not in view`);
        if (requestFile() && !words.includes('A proposal, not law and not money spent')) problems.push(`${where}: “not law and not money spent” is not in view`);
      }
      // The words in view with every note closed: no sentence past 25 words (the tab's markup is its heading alone).
      const at = (id) => markup.indexOf(` id="${id}"`), next = TABS[TABS.findIndex((t) => t.key === tab) + 1].key;
      const written = markup.slice(at(`panel-${tab}`), at(`panel-${next}`)).split(/<[^>]*>/).filter((w) => w.trim());
      for (const run of [...panelNodes(tab).filter((el) => !(el instanceof Text) && !el.parent).flatMap(visibleRuns), ...written]) {
        for (const sentence of run.split(/(?<=[.!?])\s+/)) { const n = sentence.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length; if (n > 25) problems.push(`${where}: ${n} words in view: “${sentence}”`); }
      }
    });
  }
  assert.ok(seen.debt > 5 || !offered('debt'), `only ${seen.debt} ⓘ and tags on the Debt tab`);
  assert.ok(seen.interest > 3 || !offered('interest'), `only ${seen.interest} ⓘ and tags on the Interest tab`);
  assert.ok(seen['trust-funds'] > 8 || !offered('trust-funds'), `only ${seen['trust-funds']} ⓘ and tags on the Trust funds tab`);
  assert.ok(seen.outlook > 12 || !offered('outlook'), `only ${seen.outlook} ⓘ and tags on the Outlook tab`);
  assert.ok(seen.states > 20 || !offered('states'), `only ${seen.states} ⓘ and tags on the States tab`);
  none(problems, 'the ⓘ, tags and words of the Debt, Interest, Trust funds, Outlook and States tabs');
});

test('an address with notes=open draws every note on the Debt tab open, and so does a redraw', async (t) => {
  if (!offered('debt')) return t.skip('no Debt tab');
  await inNewTab('debtnotesopen', async () => {
    await idle(8);
    const all = triggers('debt');
    assert.ok(all.length >= 4, `${all.length} ⓘ and tags`);
    for (const { b, note } of all) assert.deepEqual([b.attrs['aria-expanded'], note?.hidden], ['true', false], b.attrs['aria-label']);
    $('year').fire('change', { target: { value: String(years.at(-1)) } });
    await idle(8);
    assert.ok(triggers('debt').every(({ b, note }) => b.attrs['aria-expanded'] === 'true' && note && !note.hidden), 'a note was closed when the page was drawn again');
    assert.match(location.hash, /^#\/debt\?.*notes=open/);
  }, `#/debt?fy=${defaultYear}&notes=open`);
});

test('an address with notes=open draws every note on the Trust funds, Outlook and States tabs open, and on a state\'s page, and so does a redraw', async (t) => {
  for (const tab of ['trust-funds', 'outlook', 'states', `states?st=${someState.code}`].filter((x) => offered(x.replace(/\?.*/, '')))) {
    await inNewTab(`${tab.replace(/\W/g, '')}notesopen`, async () => {
      await idle(8);
      const key = tab.replace(/\?.*/, ''), all = triggers(key);
      assert.ok(all.length >= 3, `${tab}: ${all.length} ⓘ and tags`);
      for (const { b, note } of all) assert.deepEqual([b.attrs['aria-expanded'], note?.hidden], ['true', false], `${tab}: ${b.attrs['aria-label']}`);
      $('year').fire('change', { target: { value: String(years.at(-1)) } });
      await idle(8);
      assert.ok(triggers(key).length >= 3 && triggers(key).every(({ b, note }) => b.attrs['aria-expanded'] === 'true' && note && !note.hidden), `${tab}: a note was closed when the page was drawn again`);
    }, `#/${tab.replace(/\?.*/, '')}?fy=${defaultYear}${tab.includes('?') ? `&${tab.replace(/^.*\?/, '')}` : ''}&notes=open`);
  }
});

test('the year control from the keyboard (S9): ‹ or › pressed onto the first or last year is disabled under the focus, which goes to the year; onto any other year it keeps the focus', async () => {
  try {
    for (const [fy, id, to] of [[years.at(-2), 'year-next', years.at(-1)], [years[1], 'year-prev', years[0]]]) {
      if (fy === undefined) continue;
      await show({ fy, tab: 'overview' });
      document.activeElement = $(id);
      $(id).fire('click'); await idle(6);
      assert.deepEqual([page.state.fy, $(id).disabled, document.activeElement === $('year')], [to, true, true], id);
    }
    if (years.length > 2) {
      await show({ fy: years.at(-3), tab: 'overview' });
      document.activeElement = $('year-next');
      $('year-next').fire('click'); await idle(6);
      assert.deepEqual([page.state.fy, document.activeElement === $('year-next')], [years.at(-2), true]);
    }
  } finally { document.activeElement = null; await show({ fy: defaultYear }); }
});

test('the copies of "Show amounts as" beside the charts since 1940: pressing one changes how amounts are shown everywhere, as Overview\'s switch does; the address keeps it; a way that converts nothing cannot be pressed', async (t) => {
  const run = async () => {
    const minis = (id) => $(`${id}-body`).find(withClass('show-mini'))[0]?.children ?? [];
    const pressed = (id) => minis(id).find((b) => b.attrs['aria-pressed'] === 'true')?.attrs['data-mini'] ?? null;
    page.state.show = 'dollars';
    await show({ fy: defaultYear, tab: 'debt' });
    if (!minis('debt').length && !minis('interest').length) return t.skip('neither chart since 1940 is drawn');
    const problems = [];
    for (const [tab, mode] of [['debt', 'share'], ['interest', 'per_person'], ['debt', 'dollars']].filter(([, m]) => page.persp.on[m])) {
      await show({ fy: defaultYear, tab });
      const b = minis(tab).find((x) => x.attrs['data-mini'] === mode);
      // (Pressed from the keyboard: the copy is made again with its chart, and its button of that way has the focus, S9.)
      document.activeElement = b;
      b.fire('click');
      await idle(6);
      const where = `pressing ${mode} on the ${tab} tab`;
      same(problems, where, 'the button with the focus', document.activeElement === minis(tab).find((x) => x.attrs['data-mini'] === mode), true);
      // One choice: the state, the address, Overview's switch, the other copy, and the chart it is beside, drawn in it.
      same(problems, where, 'the way amounts are shown', [page.state.show, page.state.tab], [mode, tab]);
      if ((mode === 'dollars') === /[?&]show=/.test(location.hash)) problems.push(`${where}: the address is ${location.hash}`);
      same(problems, where, 'what Overview\'s switch presses', switches.filter((x) => 'show' in x.dataset && x.attrs['aria-pressed'] === 'true').map((x) => x.dataset.show), [mode]);
      same(problems, where, 'what each copy presses', ['debt', 'interest'].map(pressed), ['debt', 'interest'].map((id) => (minis(id).length ? mode : null)));
      for (const [id, make] of [['debt', debtChartModel], ['interest', interestChartModel]]) if (!$(id).hidden) await checkSince($(`${id}-body`), make(page.hist.H, file(`fiscal-years/${defaultYear}.json`), mode, page.persp.P, cboOf()), `${where} #${id}`, problems);
      same(problems, where, 'the headline numbers', $('kpis').children.map((k) => text(k.children.find(withClass('v')))), kpisIn(headline(file(`fiscal-years/${defaultYear}.json`), debtBefore(defaultYear)), file(`fiscal-years/${defaultYear}.json`), mode, page.persp.P).map((k) => k.text));
    }
    // A way that converts nothing is not pressable, and a press on it changes nothing.
    const off = MODES.find((m) => !page.persp.on[m]);
    if (off) { const before = page.state.show; minis('debt').find((x) => x.attrs['data-mini'] === off)?.fire('click'); await idle(); same(problems, `pressing ${off}`, 'the way amounts are shown', page.state.show, before); }
    none(problems, 'the copies of the switch');
  };
  try {
    if (fileOf(index, 'perspective')) await run();
    else await withPerspective(madeUpPerspective(), run);
  } finally { page.state.show = 'dollars'; await show({ fy: defaultYear }); }
});

test('the hint over the diagram: shown on a first visit, kept in this browser once shown, gone with its ×, and shown when the browser keeps nothing or refuses to', async () => {
  // As this page loaded, the browser had no storage at all (the stand-in has none): the hint is shown.
  assert.equal($('hint').hidden, false);
  assert.deepEqual([$('hint-x').attrs['aria-label'], text($('hint'))], ['Dismiss', '']);
  assert.match(markup, /<p class="hint" id="hint" hidden><span>Tap a branch to open it · tap a number for its source<\/span><button class="x" id="hint-x" type="button" aria-label="Dismiss">×<\/button><\/p>/);
  const visit = async (name, storage) => {
    const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    let hint;
    try {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => { if (storage === 'refuses') throw new DOMException('The operation is insecure.', 'SecurityError'); return storage; } });
      await inNewTab(name, async () => { await idle(); hint = !$('hint').hidden; if (name === 'hintdismissed') { $('hint-x').fire('click'); hint = [hint, !$('hint').hidden]; } });
    } finally { if (had) Object.defineProperty(globalThis, 'localStorage', had); else delete globalThis.localStorage; }
    return hint;
  };
  const kept = new Map(), store = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)) };
  assert.equal(await visit('hintrefused', 'refuses'), true, 'a browser that refuses storage does not show the hint');
  assert.equal(await visit('hintfirst', store), true, 'the first visit does not show the hint');
  assert.equal(kept.get('og.hint'), 'seen');
  assert.equal(await visit('hintsecond', store), false, 'the second visit shows the hint again');
  kept.clear();
  assert.deepEqual(await visit('hintdismissed', store), [true, false], 'the × does not take the hint away');
  assert.equal(kept.get('og.hint'), 'dismissed');
  const full = { getItem: () => null, setItem: () => { throw new DOMException('Quota exceeded', 'QuotaExceededError'); } };
  assert.equal(await visit('hintfull', full), true, 'a browser whose storage is full does not show the hint');
});

test('the line under each headline number: every finished year, oldest first, as the number is shown; zero at its bottom; a gap where a year cannot be converted; the year on show a dot when it is finished; and its years under it', async () => {
  const problems = [];
  const fys = [defaultYear, years.at(-1), finished[0].fiscal_year];
  try {
    for (const mode of ['dollars', 'share', 'real', 'per_person'].filter((m) => page.persp.on[m])) for (const fy of fys) {
      page.state.show = mode;
      await show({ fy });
      const where = `${fy} ${mode}`, kpis = inMode(fy).kpis;
      $('kpis').children.forEach((b, k) => {
        const series = sparkOf(index, kpis[k].key, mode, page.persp.P), c = spark(series.map((p) => p.value)), svg = b.find(tag('svg'))[0];
        // The series is every finished year of the index, as the tile converts its own number.
        same(problems, `${where} ${kpis[k].label}`, 'the years of the line', series.map((p) => p.fiscal_year), finished.map((y) => y.fiscal_year));
        for (const [i, y] of finished.entries()) {
          const v = { receipts: y.receipts, borrowed: -y.balance, debt: y.debt }[kpis[k].key];
          if (mode === 'dollars' && series[i].value !== v) problems.push(`${where} ${kpis[k].label}: ${y.fiscal_year} is ${series[i].value}, the index gives ${v}`);
        }
        if (!svg) { problems.push(`${where} ${kpis[k].label}: no line`); return; }
        same(problems, `${where} ${kpis[k].label}`, 'the line', [svg.attrs['aria-hidden'], svg.find(tag('path')).map((x) => x.attrs.d)], ['true', c.runs.filter((r) => r.points.length > 1).map((r) => pathOf(r.points))]);
        // Zero-based: zero is the bottom where every year is above zero, and a line marks it.
        if (series.every((p) => p.value === null || p.value >= 0) && Math.abs(c.zero - (c.height - 3)) > 1e-9) problems.push(`${where} ${kpis[k].label}: zero is not at the bottom`);
        same(problems, `${where} ${kpis[k].label}`, 'the zero line', svg.find(tag('line')).map((l) => Number(l.attrs.y1)), [c.zero]);
        const on = series.findIndex((p) => p.fiscal_year === fy), dot = svg.find(withClass('on'));
        same(problems, `${where} ${kpis[k].label}`, 'the dot', dot.map((d) => [Number(d.attrs.cx), Number(d.attrs.cy)]), on >= 0 && c.points[on].y !== null ? [[c.points[on].x, c.points[on].y]] : []);
        same(problems, `${where} ${kpis[k].label}`, 'the years under it', text(b.find(withClass('yrs'))[0]), `${finished[0].fiscal_year}–${finished.at(-1).fiscal_year}`);
      });
    }
  } finally { page.state.show = 'dollars'; await show({ fy: defaultYear }); }
  none(problems, 'the lines under the headline numbers');
});

test('the switch "Show amounts as": offered only when a way of showing amounts other than dollars converts something; a way that converts nothing cannot be pressed; the pressed one is the reader\'s, with shorter words on a narrow screen', async () => {
  const buttons = () => switches.filter((el) => 'show' in el.dataset);
  const read = () => buttons().map((b) => [b.dataset.show, text(b), b.attrs['aria-label'] ?? null, b.attrs['aria-pressed'], Boolean(b.disabled)]);
  const modesOnAbout = () => $('about-body').find(tag('dt')).map(text);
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
  // No perspective data: hidden, and so are its copies beside the charts since 1940; About gives Dollars alone, not adjusted for inflation.
  const copies = () => ['debt', 'interest'].flatMap((id) => $(`${id}-body`).find(withClass('show-mini')));
  await withPerspective(null, async () => {
    await show({ fy: defaultYear });
    assert.equal($('show').hidden, true, 'the switch is shown without perspective data');
    assert.equal(copies().length, 0, 'a copy of the switch is drawn without perspective data');
    assert.deepEqual(modesOnAbout(), ['Dollars']);
    assert.match(text($('about-body')), /Dollars of each year, as published: not adjusted for inflation\./);
  });
  // Perspective data that converts nothing: hidden too. Its buttons would change nothing.
  await withPerspective(madeUpPerspective({ gdp: false, cpi: false, pop: false }), async () => {
    await show({ fy: defaultYear });
    assert.equal($('show').hidden, true, 'the switch is shown although no way of showing amounts converts anything');
    assert.equal(copies().length, 0, 'a copy of the switch is drawn although no way of showing amounts converts anything');
    assert.equal(page.state.show, 'dollars');
  });
  // Data for a share of GDP only: offered, with the two ways that convert nothing not pressable. Pressing one changes nothing.
  await withPerspective(madeUpPerspective({ cpi: false, pop: false }), async () => {
    await show({ fy: defaultYear });
    assert.equal($('show').hidden, false);
    assert.deepEqual(read(), [['dollars', 'Dollars', 'Dollars of each year', 'true', false], ['share', '% of GDP', 'Percent of GDP', 'false', false], ['real', '2031 dollars', '2031 dollars', 'false', true], ['per_person', 'Per person', 'Per person', 'false', true]]);
    for (const i of [2, 3]) { await press(i); assert.equal(page.state.show, 'dollars', `${buttons()[i].dataset.show} could be pressed`); }
    assert.deepEqual(read().map((b) => b[3]), ['true', 'false', 'false', 'false']);
    assert.deepEqual(modesOnAbout(), ['Dollars', '% of GDP', '2031 dollars', 'Per person']);
  });
  // Everything converts: a press moves the switch and is kept; the map's own switch does not move; an open pop-up closes.
  await withPerspective(madeUpPerspective(), async () => {
    await show({ fy: defaultYear });
    assert.deepEqual(read(), [['dollars', 'Dollars', 'Dollars of each year', 'true', false], ['share', '% of GDP', 'Percent of GDP', 'false', false], ['real', '2031 dollars', '2031 dollars', 'false', false], ['per_person', 'Per person', 'Per person', 'false', false]]);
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
    assert.deepEqual(read().map((b) => b.slice(1, 3)), [['Dollars', 'Dollars of each year'], ['% GDP', 'Percent of GDP'], ['2031 $', '2031 dollars'], ['Per person', 'Per person']]);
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
      trendHit().fire('pointermove', { clientX: Number($('trend').find((el) => el.tag === 'text' && text(el) === String(gap))[0]?.attrs.x ?? 0), clientY: 100 });
      const problems = [];
      checkChart('made up, a year left out and the ends close', problems);
      none(problems, 'the chart of the gap');
      const ends = $('trend').find(withClass('big')).map((el) => Number(el.attrs.y));
      assert.ok(Math.abs(ends[1] - ends[0]) >= 34 - 1e-9, `the labels at the end are ${Math.abs(ends[1] - ends[0])} pixels apart`);
    } finally { last.receipts = receipts; index.files = files; }
  });
});

test('the sources line: on each tab, exactly the sources that tab drew on, each a pill with its full words; none on About; the way to About and "not affiliated" on every tab', async () => {
  const NAMES = { Treasury: ['treasury', 'bulletin', 'rates'], OMB: ['omb'], CBO: ['cbo'], BEA: ['bea'], BLS: ['bls'], Census: ['census', 'census_population', 'census_series'], 'Fed Board': ['fed'], FHFA: ['fhfa'], 'USAspending.gov': ['usaspending'], 'House Historian': ['house_historian'], Senate: ['senate'], NARA: ['nara'], GovInfo: ['govinfo'] };
  const drew = (tab) => new Set([...page.uses.get(tab), ...(tab === 'overview' ? page.flowUses : [])]);
  const check = async (tab, where) => {
    const pills = await sourcesOn(tab), on = drew(tab);
    assert.deepEqual(pills.map(([name]) => name), Object.keys(NAMES).filter((name) => NAMES[name].some((k) => on.has(k))), `${where}: the pills of the ${tab} tab`);
    const words = Object.fromEntries(pills);
    // On Charts a pill names the publisher alone: its series are many, and each pop-up names its own.
    if (tab === 'charts') {
      for (const [name, full] of pills.filter(([name]) => !['OMB', 'CBO'].includes(name))) assert.doesNotMatch(full, /\(/, `${where}: the ${name} pill on Charts says “${full}”`);
      if (words.Census) assert.equal(words.Census, 'the U.S. Census Bureau', where);
    } else {
      if (words.Treasury) assert.equal(words.Treasury, `the U.S. Treasury (Monthly Treasury Statement, Debt to the Penny${on.has('bulletin') ? ', Treasury Bulletin' : ''}${on.has('rates') ? ', Average Interest Rates on U.S. Treasury Securities' : ''})`, where);
      if (words.Census) assert.equal(words.Census, `the U.S. Census Bureau (${[on.has('census') ? 'state government finances' : null, on.has('census_population') ? 'population estimates' : null].filter(Boolean).join(' and ')})`, where);
    }
    // The way to About and the independence line are the footer's own markup, the same on every tab, and never hidden.
    assert.deepEqual([$('footer').hidden, $('footer-about').hidden, $('footer-own').hidden, $('footer-about').attrs.href], [false, false, false, '#/about'], where);
    assert.deepEqual(slips($('footer')), [], where);
  };
  try {
    await show({ fy: defaultYear });
    for (const t of TABS.filter((x) => offered(x.key) && x.key !== 'about')) await check(t.key, 'as the data stands');
    // What each tab draws on, as the data stands: Treasury's statements everywhere but States, whose awards are USAspending.gov's.
    if (offered('trust-funds')) assert.deepEqual((await sourcesOn('trust-funds')).map(([name]) => name), ['Treasury']);
    if (offered('outlook')) assert.ok((await sourcesOn('outlook')).some(([name]) => name === 'CBO'), 'the outlook does not name CBO');
    if (offered('states')) assert.deepEqual((await sourcesOn('states')).map(([name]) => name), ['USAspending.gov']);
    assert.ok((await sourcesOn('overview')).some(([name]) => name === 'Treasury'));
    // About lists every source itself: no line of pills there.
    await sourcesOn('about');
    assert.equal($('footer-src').hidden, true);
    // Made up: the debt section draws on OMB's tables and CBO's projections. The Debt tab names them, and no other tab takes them.
    const debtPart = page.SECTIONS.debt, kept = { ...debtPart };
    try {
      Object.assign(debtPart, { has: () => true, draw: async () => { page.uses.get('debt').add('omb'); page.uses.get('debt').add('cbo'); return true; } });
      await show({ fy: defaultYear });
      await check('debt', 'with a section that draws on OMB and CBO');
      assert.deepEqual((await sourcesOn('debt')).map(([name]) => name), ['OMB', 'CBO']);
      if (offered('trust-funds')) assert.deepEqual((await sourcesOn('trust-funds')).map(([name]) => name), ['Treasury']);
    } finally { Object.assign(debtPart, kept); }
    // A state's page with its own budget, per person: the Census Bureau once, with both of the things it supplies.
    if (offered('states')) {
      const budgets = index.state_budget_years.length ? file(`state-budgets/${index.state_budget_years.at(-1)}.json`) : null;
      const st = file(`states/${defaultYear}.json`).states.find((x) => outlineId(x.name) && budgets?.states[x.name] && x.population_estimate > 0);
      if (st && file(`states/${defaultYear}.json`).population_estimates) {
        await show({ fy: defaultYear, mode: 'per_person', place: st.name });
        await check('states', `${st.name}, per person`);
        assert.deepEqual(Object.fromEntries(await sourcesOn('states')).Census, 'the U.S. Census Bureau (state government finances and population estimates)');
      }
    }
  } finally { await show({ fy: defaultYear, mode: 'total', tab: 'overview' }); }
});

test('the About tab as drawn: every source of index.json under its role, the checks bar and its counts, the ways of showing amounts, the sections behind a disclosure, and when the data last changed', async () => {
  try {
    await show({ fy: defaultYear, tab: 'about' });
    const m = aboutView(index, page.persp.P, { charts: offered('charts') }), body = $('about-body');
    assert.deepEqual(body.find((el) => 'data-role' in el.attrs).map((g) => [g.attrs['data-role'], g.find(tag('li')).map((li) => li.attrs['data-source'])]), m.groups.map((g) => [g.role, g.sources.map((x) => x.key)]));
    for (const li of body.find((el) => 'data-source' in el.attrs)) { const x = index.sources[li.attrs['data-source']]; assert.ok(text(li).startsWith(`${x.publisher} · ${x.title}`), text(li)); }
    const bar = body.find(withClass('checks'))[0];
    assert.deepEqual(bar.children.map((i) => Number(/flex:(\d+) /.exec(i.attrs.style)[1])), m.checks.parts.map((x) => x.count));
    assert.ok(body.find(tag('p')).some((p) => text(p) === m.checks.parts.map((x) => `${x.count.toLocaleString('en-US')} ${x.status}`).join(' · ')), 'the counts are not under the bar');
    assert.deepEqual(body.find(tag('dt')).map(text), m.modes.map((x) => x.label));
    assert.deepEqual(body.find(tag('details')).map((d) => [d.attrs.id, text(d.find(tag('summary'))[0])]), m.details.map((d) => [`about-${d.id}`, d.title]));
    assert.ok(body.find(tag('p')).some((p) => text(p) === `Data last changed ${m.changed} · Code and data on GitHub ↗`));
    assert.deepEqual(slips(body), []);
    assert.equal($('footer-src').hidden, true, 'the About tab has a line of sources under it');
  } finally { await show({ fy: defaultYear }); }
});

test('the price index is named by where its numbers come from: "through FRED" only while perspective.json says FRED republishes the copy read; with its own publisher\'s copy (republished_by null), no text on any tab or in any pop-up names FRED as where a number came from', async () => {
  const sources = index.sources;
  // A Charts series links its FRED id for reference only ("Also on FRED as UNRATE ↗"), and says whose numbers OpenGov takes: that names FRED, not as a source.
  // So does a series' note that says how FRED's copy differs from the publisher's.
  const reference = (words) => words.replace(/Also on FRED as [\w.]+ ↗/g, '').replace(/[^.]*\bFRED's copy\b[^.]*\./g, '');
  const fredOn = (el) => /\bFRED\b/.test(reference(text(el)));
  const seen = async (where) => {
    const said = [];
    for (const t of TABS.filter((x) => offered(x.key))) {
      await show({ fy: defaultYear, tab: t.key });
      // About lists every source and has a section on FRED: FRED may be named there, under the sources used only to cross-check, and in that section.
      if (t.key === 'about') {
        for (const el of $('about-body').find((x) => x.tag === 'li' || x.tag === 'p')) {
          if (!fredOn(el)) continue;
          let up = el; while (up && !(up.attrs?.['data-role'] === 'validation' || up.attrs?.id === 'about-fred')) up = up.parent;
          if (!up) said.push(`${where} About: “${text(el)}”`);
        }
      } else {
        // On Charts, the list's notes are each series' own words from the catalog, which name FRED's copy for reference (spec §8.8): the rest of the tab is checked.
        const words = reference(t.key === 'charts' ? panelText(t.key).split(text($('ch-list'))).join(' ') : panelText(t.key));
        if (/\bFRED\b/.test(words)) said.push(`${where} ${t.key}: “${/[^.]*\bFRED\b[^.]*/.exec(words)[0].trim()}”`);
      }
      for (const [name, words] of await sourcesOn(t.key)) if (/\bFRED\b/.test(words)) said.push(`${where} ${t.key}: the ${name} pill says “${words}”`);
    }
    // In dollars of one year, every headline number's pop-up says what it was converted with.
    await show({ fy: defaultYear });
    for (const b of $('kpis').children) { b.fire('click'); if (/\bFRED\b/.test(`${readSheet().converted} ${readSheet().chips.join(' ')}`)) said.push(`${where}: the pop-up of ${text(b.children[0])} says “${readSheet().converted}”`); page.closeSheet(); }
    return said;
  };
  const P = madeUpPerspective();
  try {
    // As after the price index is read from BLS itself: perspective.json says so, and index.json lists no FRED copy of it.
    index.sources = Object.fromEntries(Object.entries(sources).filter(([key]) => key !== 'fred_CPIAUCNS').map(([key, x]) => [key, key === 'bls_cpi' ? { ...x, role: 'context', used_for: 'The price index an amount is converted to the dollars of one year with.' } : x]));
    await withPerspective({ ...P, sources: { ...P.sources, cpi: { ...P.sources.cpi, source: 'bls_cpi', publisher: 'U.S. Bureau of Labor Statistics', republished_by: null } } }, async () => {
      page.state.show = 'real';
      assert.deepEqual(await seen('BLS\'s own copy'), []);
      // The pop-up still names the publisher and its series.
      $('kpis').children[0].fire('click');
      assert.match(readSheet().converted, /CPI-U is the U\.S\. Bureau of Labor Statistics' series CUUR0000SA0, not seasonally adjusted · /);
      page.closeSheet();
      assert.deepEqual(Object.fromEntries(await sourcesOn('overview')).BLS, 'the Bureau of Labor Statistics (consumer prices)');
    });
    index.sources = sources;
    // A file written before `republished_by` existed: FRED is named by its source key, and the words say so.
    await withPerspective({ ...P, sources: { ...P.sources, cpi: { ...P.sources.cpi, source: 'fred_CPIAUCNS', url: 'https://example.invalid/fred.csv' } } }, async () => {
      page.state.show = 'real';
      await show({ fy: defaultYear });
      $('kpis').children[0].fire('click');
      assert.match(readSheet().converted, /CPI-U is the U\.S\. Bureau of Labor Statistics' series CUUR0000SA0, not seasonally adjusted, as FRED republishes it \(series CPIAUCNS\) · /);
      page.closeSheet();
      assert.deepEqual(Object.fromEntries(await sourcesOn('overview')).BLS, 'the Bureau of Labor Statistics, through FRED (consumer prices)');
    });
  } finally { index.sources = sources; page.state.show = 'dollars'; await show({ fy: defaultYear }); }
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
    assert.deepEqual($('history-year').children.map((o) => [o.attrs.value, text(o)]), [['', `Year before ${first}…`], ...cardYears(H).reverse().map((fy) => [String(fy), String(fy)])]);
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
    trendHit().fire('click', { clientX: at(early) });
    await turn(); await turn();
    await checkCard(early, `the card of ${early}, from the chart`, problems);
    page.closeSheet();
    const later = years.find((fy) => fy >= first && fy !== page.state.fy && file(`fiscal-years/${fy}.json`).complete);
    trendHit().fire('click', { clientX: at(later) });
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

test('the address #/overview?range=1940 draws the gap since 1940 and leaves how amounts are shown alone; so does the old anchor #history, which also scrolls to the chart', async (t) => {
  if (!hasHistory(historyFile())) return t.skip('there is no history.json with years before Treasury\'s');
  try {
    await show({ fy: defaultYear });
    const n = browser.at;
    history.go(`#/overview?fy=${defaultYear}&range=1940`);
    await idle(6);
    assert.deepEqual([page.state.range, page.state.show, location.hash], ['1940', 'dollars', `#/overview?fy=${defaultYear}&range=1940`]);
    assert.equal(chartLines().out.length - projectedDrawn(), historyFile().years.length);
    // The old anchor, while amounts are shown another way: the range changes and nothing else, the address takes its new form, and the chart is scrolled to.
    page.state.range = '2015'; page.state.show = page.persp.on.share ? 'share' : 'dollars';
    await show({ fy: defaultYear });
    let scrolled = 0;
    $('history').scrollIntoView = () => { scrolled++; };
    history.go('#history');
    await idle(6);
    assert.deepEqual([page.state.range, page.state.show, page.state.tab, scrolled], ['1940', page.persp.on.share ? 'share' : 'dollars', 'overview', 1]);
    assert.equal(location.hash, formatRoute(page.state, index));
    assert.equal(browser.at, n + 2, 'an address followed is one step in the history');
  } finally { delete $('history').scrollIntoView; page.state.range = '2015'; page.state.show = 'dollars'; await show({ fy: defaultYear }); }
});

test('without history.json: no ranges, no list of years, no chart at the end of the debt and interest sections, and the sources line does not name OMB', async () => {
  const files = index.files;
  try {
    // The President's request is OMB's too: without it as well, nothing on the page is OMB's.
    index.files = { ...files, history: null, request: null };
    page.state.range = '1940'; // a range the page can no longer draw goes back to 2015
    await show({ fy: defaultYear });
    assert.equal($('history-controls').hidden, true);
    assert.equal(page.state.range, '2015');
    assert.equal(chartLines().out.length - projectedDrawn(), finished.length);
    for (const id of ['debt-body', 'interest-body']) assert.equal($(id).find(withClass('sincechart')).length, 0, `#${id} has a chart since 1940`);
    assert.ok(!(await sourceWords('overview')).includes('Office of Management and Budget'), 'the sources line names OMB');
    const problems = [];
    await checkDebt(defaultYear, 'without history.json', problems);
    await checkInterest(defaultYear, 'without history.json', problems);
    none(problems, 'the sections without history.json');
  } finally { index.files = files; page.state.range = '2015'; await show({ fy: defaultYear }); }
  // With it, the footer names OMB: the page offers OMB's cards of the years before 2015, even with no section drawn and the chart since 2015.
  if (!hasHistory(historyFile())) return;
  assert.ok((await sourceWords('overview')).includes('the Office of Management and Budget (the Budget and its Historical Tables)'), 'with history.json the sources line does not name OMB');
  const kept = Object.fromEntries(Object.entries(page.SECTIONS).map(([id, part]) => [id, { ...part }]));
  try {
    for (const part of Object.values(page.SECTIONS)) part.draw = async () => false;
    await show({ fy: defaultYear });
    assert.equal($('history-controls').hidden, false);
    assert.ok((await sourceWords('overview')).includes('Office of Management and Budget'), 'the list of OMB\'s years is offered and the sources line does not name OMB');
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
/** The note a trigger (an ⓘ or a tag) opens, found in `root` by its id. */
const noteFor = (root, b) => root.find((n) => n.attrs.id === b.attrs['aria-controls'])[0] ?? null;
/** A tag's words as the reader sees them: its own text, without its small "i". */
const tagWords = (b) => b.children.filter((c) => c instanceof Text).map((c) => c.data).join('');
/** Every tag in `root`, in the order drawn: [rule, words, its note's words, whether its note is hidden]; and the same of a view's tags. */
const tagsDrawn = (root) => root.find(withClass('tag')).map((b) => [b.attrs['data-rule'], tagWords(b), text(noteFor(root, b)), noteFor(root, b)?.hidden]);
const tagsWanted = (tags) => tags.filter(Boolean).map((t) => [t.rule, t.words, bodyText(t.body), page.state.notes !== 'open']);
/** Every ⓘ in `root`, in the order drawn: [its name, its note's words, whether its note is hidden]. */
const infosDrawn = (root) => root.find((b) => b.tag === 'button' && withClass('i')(b)).map((b) => [b.attrs['aria-label'], text(noteFor(root, b)), noteFor(root, b)?.hidden]);
/** The buttons that open a pop-up: every button but an ⓘ, a tag, a note's × and a copy of the switch. */
const amountButtons = (root) => root.find((b) => b.tag === 'button' && !['i', 'tag', 'info-x'].some((c) => withClass(c)(b)) && !('data-mini' in b.attrs));
/** A heading's words: its title, its day or months, and its amount, without its ⓘ. */
const headingWords = (h3) => h3.children.filter((c) => !withClass('i')(c)).map(text);
/** The tag "In dollars" at the top of a section, as the view gives it in the way amounts are shown now. */
const keptOf = (id, chart) => dollarsOnlyTag(id, page.state.show, { chart: Boolean(chart) });
/**
 * The bar and legend of a chart since 1940 on the Debt or Interest tab, against its view: the copy of "Show amounts as"
 * (offered where Overview's is, the way shown pressed, a way that converts nothing not pressable), the ⓘ whose note is the
 * caption, the way to Charts (shown while the site offers that tab), and the legend (whose amounts the line is).
 */
function checkSinceBar(body, m, series, where, problems) {
  const block = body.find(withClass('since'))[0];
  if (Boolean(block) !== Boolean(m)) { problems.push(`${where}: the chart's bar is ${block ? 'drawn without its view' : 'not drawn'}`); return; }
  if (!block) return;
  const mini = block.find(withClass('show-mini'))[0];
  const offered = MODES.some((x) => x !== 'dollars' && page.persp.on[x]);
  same(problems, where, 'the copy of the switch', mini ? mini.children.map((b) => [b.attrs['data-mini'], text(b), b.attrs['aria-pressed'], 'disabled' in b.attrs, b.attrs['aria-label']]) : null,
    offered ? MODES.map((x) => [x, modeLabel(x, page.persp.P)[1], String(page.state.show === x), !page.persp.on[x], modeLabel(x, page.persp.P)[2]]) : null);
  same(problems, where, 'the chart\'s ⓘ', infosDrawn(block), [['About: this chart', m.caption, page.state.notes !== 'open']]);
  const link = block.find((el) => el.tag === 'a' && withClass('charts-link')(el))[0];
  // The way to the same series on Charts names no years: Charts opens on all of them.
  same(problems, where, 'the way to Charts', link ? [text(link), link.hidden, link.attrs.href] : null, ['Open in Charts →', topLink('charts').hidden, formatRoute({ tab: 'charts', s: [series], show: page.state.show, cbo: '1' }, index)]);
  same(problems, where, 'the legend', block.find(withClass('legend'))[0]?.children.filter((c) => c.tag === 'span').map(text), m.legend.map((l) => l.label));
}

/**
 * The debt section as drawn for the year on show, against the view of the saved data: whether it is drawn, each block's
 * heading (title, day, amount) and its ⓘ, its rows, every tag with its note, the rows after Table 6's steps, the chart
 * since 1940 and its bar, and the pop-up behind every amount, opened one by one in the order they are drawn. Returns how
 * many pop-ups were opened.
 */
async function checkDebt(fy, where, problems) {
  const model = debtOf(fy), body = $('debt-body'), chart = debtChartModel(page.hist.H, file(`fiscal-years/${fy}.json`), page.state.show, page.persp.P, cboOf());
  same(problems, where, 'whether the debt section is drawn', !$('debt').hidden, Boolean(model));
  if (!model) return 0;
  const blocks = model.blocks.flatMap((b) => [b, b.then].filter(Boolean));
  // No lead sentence: the split of total debt leads.
  same(problems, where, 'a lead', body.find(withClass('lead')).length, 0);
  same(problems, where, 'the headings', body.find(tag('h3')).map(headingWords), [...blocks.map((b) => [b.title, ...(b.when ? [b.when] : []), ...(b.head ? [b.head.text] : [])]), ...(chart ? [[chart.title, chart.when]] : [])]);
  same(problems, where, 'the ⓘ at the headings', infosDrawn(body), [...blocks.filter((b) => b.background).map((b) => [`About: ${b.title}`, b.background, page.state.notes !== 'open']), ...(chart ? [['About: this chart', chart.caption, page.state.notes !== 'open']] : [])]);
  same(problems, where, 'the rows', body.find((el) => el.tag === 'button' && withClass('row')(el)).map((b) => b.children.filter((c) => (c.tag === 'span' && !withClass('track')(c)) || c.tag === 'b').map(text)), model.blocks.flatMap(rowsOf));
  same(problems, where, 'the tags', tagsDrawn(body), tagsWanted([keptOf('debt', chart), ...tagsIn(model).map(([, t]) => t), ...(chart ? [chart.legendTag, ...chart.tags] : [])]));
  const bridge = model.blocks.find((b) => b.kind === 'bridge');
  same(problems, where, 'the rows after the steps', body.find(withClass('after-row')).map((r) => r.children.filter((c) => c.tag === 'span' && !withClass('tags')(c) || withClass('amt')(c)).map(text)), (bridge?.after ?? []).map((a) => ['', a.label, a.text]));
  same(problems, where, 'the sentences', body.find(withClass('say')).map(text), []);
  await checkSince(body, chart, `${where} / the chart since 1940`, problems);
  checkSinceBar(body, chart, 'debt.public_budget', `${where} / the chart since 1940`, problems);
  const buttons = amountButtons(body), sheets = sheetsIn(model);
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

test('the debt section, in every year: the headings and their ⓘ, rows, tags and the rows after the steps are the view\'s, and every amount opens its pop-up', async () => {
  const problems = [];
  let opened = 0;
  for (const fy of years) {
    await show({ fy, tab: 'debt' });
    opened += await checkDebt(fy, `${fy}`, problems);
    // The pop-up behind "Borrowed" links the section where it names Table 6, and the section is there.
    $('kpis').children[1].fire('click');
    const links = $('sheet').children.filter(withClass('desc')).flatMap((p) => p.find(tag('a'))).map((a) => a.attrs.href);
    if (links.some((l) => l.startsWith('#/debt')) && $('debt').hidden) problems.push(`${fy}: "Borrowed" links the Debt tab, which has nothing for the year`);
    if (links.some((l) => l.startsWith('#/debt') && l !== `#/debt?fy=${fy}`)) problems.push(`${fy}: "Borrowed" links the Debt tab of another year: ${links}`);
    page.closeSheet();
  }
  assert.ok(opened > 0 || !years.some((fy) => debtOf(fy)), 'the saved data has a debt split and no pop-up of the debt section was opened');
  none(problems, 'the debt section does not print what the view gives');
  // A link in a pop-up to a tab closes the pop-up and opens the tab, for the same year, at its heading.
  await show({ fy: defaultYear });
  $('kpis').children[1].fire('click');
  let stopped = false;
  $('sheet').fire('click', { target: { closest: (selector) => (selector === 'a[href^="#"]' ? { getAttribute: (k) => (k === 'href' ? '#/debt' : null) } : null) }, preventDefault: () => { stopped = true; } });
  await idle();
  assert.deepEqual([readSheet().open, page.state.tab, page.state.fy, stopped, document.activeElement], [false, offered('debt') ? 'debt' : 'overview', defaultYear, offered('debt'), offered('debt') ? $('h-debt') : document.activeElement], 'a link to a tab');
  $('kpis').children[1].fire('click');
  $('sheet').fire('click', { target: { closest: () => null } });
  assert.equal(readSheet().open, true, 'a click inside a pop-up that is not on such a link closed it');
  page.closeSheet();
  // The pop-up of another year's gap, opened from the chart's widest label, links that year's Debt tab, and its link opens
  // that year, as a step Back undoes; not the year on show.
  if (!offered('debt')) return;
  const target = (href) => ({ closest: (selector) => (selector === 'a[href^="#"]' ? { getAttribute: (k) => (k === 'href' ? href : null) } : null) });
  await show({ fy: defaultYear });
  const widest = $('trend').find(withClass('widest'))[0], wfy = inMode().trend.widest?.fiscal_year;
  if (!widest || !wfy || wfy === defaultYear || !years.includes(wfy)) return;
  widest.fire('click');
  await idle();
  const link = $('sheet').children.filter(withClass('desc')).flatMap((p) => p.find(tag('a')))[0];
  assert.equal(link?.attrs.href, `#/debt?fy=${wfy}`, 'the widest gap\'s pop-up does not link its own year\'s Debt tab');
  const at = browser.at;
  $('sheet').fire('click', { target: target(link.attrs.href), preventDefault() {} });
  await idle(6);
  assert.deepEqual([readSheet().open, page.state.tab, page.state.fy, location.hash, browser.at, document.activeElement], [false, 'debt', wfy, formatRoute({ ...page.state, tab: 'debt', fy: wfy }, index), at + 1, $('h-debt')], 'the link of another year\'s pop-up');
  history.back();
  await idle(6);
  assert.deepEqual([page.state.tab, page.state.fy], ['overview', defaultYear]);
  await show({ fy: defaultYear });
});

test('the debt section without the file of who holds the debt: drawn without that list, and the sources line does not name the Bulletin', async () => {
  const files = index.files;
  try {
    index.files = { ...files, debt_holders: null };
    const problems = [];
    for (const fy of [defaultYear, years.at(-1)]) {
      await show({ fy, tab: 'debt' });
      await checkDebt(fy, `${fy} without holders`, problems);
      if ($('debt-body').find(tag('h3')).some((h3) => /^Who holds/.test(text(h3)))) problems.push(`${fy}: a list of holders is drawn without its file`);
      if ((await sourceWords('debt')).includes('Treasury Bulletin')) problems.push(`${fy}: the sources line names the Bulletin`);
    }
    none(problems, 'the debt section without holders');
  } finally { index.files = files; await show({ fy: defaultYear, tab: 'debt' }); }
  // With the file, the footer names the Bulletin where the year on show lists who holds the debt from it.
  const listed = Boolean(debtOf(defaultYear)?.blocks.some((b) => b.id === 'holders'));
  assert.equal((await sourceWords('debt')).includes('Treasury Bulletin'), listed, `the sources line of the Debt tab ${listed ? 'does not name' : 'names'} the Bulletin`);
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
  // The tiles: each amount, its words, and the bars, as the view gives them.
  same(problems, where, 'a lead', body.find(withClass('lead')).length, 0);
  same(problems, where, 'the tiles', body.find(withClass('tile')).map((t) => [text(t.find(withClass('big'))[0] ?? null), text(t.find(withClass('tw'))[0]), text(t.children.find(tag('small')) ?? null), t.find(withClass('sharebar'))[0]?.children[0].attrs.style ?? null, t.find(withClass('row')).map((r) => [text(r.children.find(tag('span'))), text(r.children.find(tag('b')))])]),
    (model.tiles ?? []).map((t) => [t.amount?.text ?? null, wordsOf([t.words].flat()), t.when ?? null, t.key === 'share' ? `width:${t.share * 100}%` : null, (t.bars ?? []).map((x) => [x.label, x.text])]));
  const blocks = [model.bridge, model.rates, chart].filter(Boolean);
  same(problems, where, 'the headings', body.find(tag('h3')).map(headingWords), blocks.map((b) => [b.title, b.when]));
  same(problems, where, 'the ⓘ at the headings', infosDrawn(body), [...(model.bridge ? [[`About: ${model.bridge.title}`, model.bridge.background, page.state.notes !== 'open']] : []), ...(chart ? [['About: this chart', chart.caption, page.state.notes !== 'open']] : [])]);
  same(problems, where, 'the steps', body.find((el) => el.tag === 'button' && withClass('row')(el) && !el.parent?.parent?.cls.includes('tile')).map((b) => b.children.filter((c) => (c.tag === 'span' && !withClass('track')(c)) || c.tag === 'b').map(text)), model.bridge ? rowsOf(model.bridge) : []);
  same(problems, where, 'the tags', tagsDrawn(body), tagsWanted([keptOf('interest', chart), model.rates?.scope, ...(chart ? [chart.legendTag, ...chart.tags] : [])]));
  same(problems, where, 'the sentences', body.find(withClass('say')).map(text), [model.missing, model.rates?.missing].filter(Boolean));
  await checkSince(body, chart, `${where} / the chart since 1940`, problems);
  checkSinceBar(body, chart, 'net_interest', `${where} / the chart since 1940`, problems);
  // The rate chart's legend: its line of all interest-bearing debt is its tag; then Treasury bills.
  same(problems, where, 'the legend', body.find(withClass('legend')).filter((el) => !el.parent?.cls.includes('since')).map((el) => el.children.filter((c) => c.tag === 'span').map((sp) => tagWords(sp.find(withClass('tag'))[0] ?? { children: sp.children }))), model.rates ? [model.rates.lines.map((l) => (l.key === 'total' ? model.rates.scope.words : l.label))] : []);
  const buttons = amountButtons(body), sheets = sheetsOfInterest(model).slice(0, sheetsOfInterest(model).length - (model.rates?.callouts.length ?? 0));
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
    const hit = svg.children.find((el) => el.tag === 'rect' && el.attrs.fill === 'transparent');
    // The labels on the chart, over everything else: each where the view puts it, a button that opens its month's pop-up, by click or key.
    const callouts = svg.children.filter(withClass('callout'));
    same(problems, where, 'the labels on the rate chart', callouts.map((g) => [g.attrs.role, g.attrs.tabindex, text(g.find(tag('text'))[0]), Number(g.find(tag('text'))[0].attrs.x).toFixed(1), Number(g.find(tag('text'))[0].attrs.y).toFixed(1), g.find(tag('text'))[0].attrs['text-anchor'], g.find(withClass('leader')).length]), c.callouts.map((k) => ['button', '0', k.text, k.x.toFixed(1), k.y.toFixed(1), k.anchor, k.leader ? 1 : 0]));
    if (callouts.length && svg.children.indexOf(callouts[0]) < svg.children.indexOf(hit)) problems.push(`${where}: the labels are under the chart's pointer area`);
    callouts.forEach((g, k) => {
      for (const how of [['click', {}], ['keydown', { key: 'Enter' }]]) {
        page.closeSheet();
        g.fire(...how);
        same(problems, `${where} / ${c.callouts[k].text}`, 'the pop-up', readSheet(), sheetFor(c.callouts[k].sheet));
      }
    });
    page.closeSheet();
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

test('the interest section, in every year: the tiles, steps, tags, charts and the labels on the rate chart are the view\'s, and every amount, every label and every month opens its pop-up', async () => {
  const problems = [];
  let opened = 0;
  for (const fy of years) {
    await show({ fy, tab: 'interest' });
    opened += await checkInterest(fy, `${fy}`, problems);
    if (!$('interest').hidden && !offered('interest')) problems.push(`${fy}: the interest section is drawn and its tab is not offered`);
  }
  assert.ok(opened > 0 || !years.some((fy) => interestOf(fy)), 'the saved data has interest and no pop-up of the interest section was opened');
  none(problems, 'the interest section does not print what the view gives');
  // On a phone the chart is drawn to the column's width.
  try {
    setScreen(390);
    await show({ fy: defaultYear, tab: 'interest' });
    const probs = [];
    await checkInterest(defaultYear, `${defaultYear} at 390`, probs);
    none(probs, 'the interest section at 390 pixels');
    const svg = $('interest-body').find(withClass('ratechart'))[0];
    if (svg) assert.ok(Number(svg.attrs.viewBox.split(' ')[2]) <= 390 - 2 * 16, 'the rate chart is wider than the column at 390 pixels');
  } finally { setScreen(1440); await show({ fy: defaultYear, tab: 'interest' }); }
});

test('the interest section without the file of rates, and in a made-up year missing a line: no chart and no source it does not draw on; no steps, and a sentence in their place', async () => {
  const files = index.files;
  try {
    index.files = { ...files, interest_rates: null };
    const problems = [];
    for (const fy of [defaultYear, years.at(-1)]) {
      await show({ fy, tab: 'interest' });
      await checkInterest(fy, `${fy} without rates`, problems, interestView(file(`fiscal-years/${fy}.json`), null));
      if ($('interest-body').find(withClass('ratechart')).length) problems.push(`${fy}: a rate chart is drawn without its file`);
      if ((await sourceWords('interest')).includes('Average Interest Rates')) problems.push(`${fy}: the sources line names the average interest rates`);
    }
    none(problems, 'the interest section without rates');
  } finally { index.files = files; await show({ fy: defaultYear, tab: 'interest' }); }
  assert.ok(!fileOf(index, 'interest_rates') || (await sourceWords('interest')).includes('Average Interest Rates on U.S. Treasury Securities'), 'with the file of rates the sources line does not name them');
  // A year whose statement lacks the trust funds' line: the page draws the lead and the chart, and says why there are no steps.
  const year = structuredClone(file(`fiscal-years/${defaultYear}.json`));
  delete year.figures[TRUST];
  assert.equal(await page.SECTIONS.interest.draw(index, year, () => false), true);
  const problems = [];
  await checkInterest(defaultYear, 'made-up year without the trust funds\' line', problems, interestOf(defaultYear, year), year);
  none(problems, 'the interest section of a year missing a line');
  assert.equal($('interest-body').find(withClass('bridge')).length, 0, 'steps are drawn without one of their lines');
  assert.match(text($('interest-body')), /The steps from gross to net interest are not shown: this year's statement has no figure for the trust funds' interest\./);
  await show({ fy: defaultYear, tab: 'interest' });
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
      // Its ⓘ beside it, 12 pixels on and 18 across.
      const row = switches.filter((el) => 'show' in el.dataset).reduce((t, b) => t + text(b).length * 0.63 * size + 2 * pad, 6) + 12 + 18;
      assert.ok(row <= 390 - 2 * 16, `the switch and its ⓘ need about ${row.toFixed(0)} pixels`);
      // The headline numbers are three columns, 12 pixels apart (below): each number, which cannot wrap, fits its column.
      for (const b of $('kpis').children) {
        const wide = text(b.children.find(withClass('v'))).length * 0.63 * 22;
        assert.ok(wide <= (390 - 2 * 16 - 2 * 12) / 3 + 1, `${fy} ${mode}: “${text(b.children.find(withClass('v')))}” needs about ${wide.toFixed(0)} pixels`);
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
    assert.match(css, /@media \(max-width: 760px\) \{[^@]*\.req \.r\.head \{ display: none; \}[^@]*\.req \.r \{ grid-template-columns: repeat\(3, minmax\(0, 1fr\)\);[^@]*\.req \.r \.name \{ grid-column: 1 \/ -1;/);
    // The outlook's tiles one under another, and each row of past projections a list of its own; the trust funds' tiles three across.
    assert.match(css, /@media \(max-width: 760px\) \{[^@]*\.outlook \.cbo-tiles \{ grid-template-columns: minmax\(0, 1fr\); \}[^@]*\.past \.gr\.head \{ display: none; \}[^@]*\.past \.gr \{ grid-template-columns: minmax\(0, 1fr\);/);
    assert.match(css, /\n\s*\.debt\.outlook, \.debt\.trust \{ grid-template-columns: minmax\(0, 1fr\); \}/);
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
    // The switch's buttons share the row at that width with its ⓘ, and the headline numbers are three columns.
    assert.match(css, /@media \(max-width: 760px\) \{[^\n]*\.show \.seg \{ flex: 1 1 0; min-width: 0; \}/);
    assert.match(css, /@media \(max-width: 760px\) \{[^\n]*\.kpis \{ display: grid; grid-template-columns: repeat\(3, minmax\(0, 1fr\)\);/);
    // The bar on a phone, two rows: the name and About (row 1, 40 high) scroll away, and the sections and the year control
    // (row 2, 44 high) stay (sticky 40 pixels above the top). The sections scroll sideways in a column that can shrink to
    // nothing (minmax(0, 1fr)), so row 2 is never wider than the screen: beside them, the year control is the list alone,
    // 72 wide.
    assert.match(css, /\n\s*#bar \{ position: sticky; top: 0;/);
    const phone = /@media \(max-width: 759px\) \{\n([^@]*)\n {2}\}/.exec(css)[1];
    assert.match(phone, /^\s*#bar \{ top: -40px; height: 84px; display: grid; grid-template-columns: minmax\(0, 1fr\) auto; grid-template-rows: 40px 44px;/);
    assert.match(phone, /#mark \{ grid-row: 1; grid-column: 1;[^}]*\}[^@]*#mark span \{ display: none; \}/);
    assert.match(phone, /\.tab\.about \{ grid-row: 1; grid-column: 2; justify-self: end;/);
    assert.match(phone, /#tabs \{ grid-row: 2; grid-column: 1;[^}]*mask-image: linear-gradient\(90deg, #000 calc\(100% - 28px\), transparent\)/);
    assert.match(phone, /#yearpick \{ grid-row: 2; grid-column: 2;[^}]*\}[^@]*#yearpick button \{ display: none; \}[^@]*#year \{ width: 72px;/);
    assert.match(css, /\n\s*#tabs \{[^}]*min-width: 0;[^}]*overflow-x: auto;[^}]*scroll-snap-type: x/);
    // Row 1: the name (17 pixels, bold) and About (14 pixels), each with 16 pixels each side, side by side.
    const row1 = 'OpenGov'.length * 0.63 * 17 + 32 + 'About'.length * 0.63 * 14 + 32;
    assert.ok(row1 <= 390, `the name and About need about ${row1.toFixed(0)} pixels`);
    // Row 2: the year control's column, the list and its padding (4 and 12), leaves the sections most of the row.
    const year = 72 + 4 + 12;
    assert.ok(390 - year >= 0.7 * 390, `the year control takes ${year} of 390 pixels`);
    // The row of Federal's views: in the flow of the page on a phone (sticky under the bar only from 760 pixels), 40 high,
    // scrolling sideways with the same snap and right-hand fade, so it is never wider than the screen either.
    assert.match(css, /\n\s*#subtabs \{[^}]*height: 40px;[^}]*overflow-x: auto;[^}]*scroll-snap-type: x/);
    assert.match(css, /@media \(min-width: 760px\) \{\n\s*#subtabs \{ position: sticky; top: 56px; z-index: 14; \}/);
    assert.doesNotMatch(phone, /#subtabs \{[^}]*sticky/);
    assert.match(phone, /#subtabs \{[^}]*mask-image: linear-gradient\(90deg, #000 calc\(100% - 28px\), transparent\)/);
    // (In Chrome, in a frame 390 pixels wide, December 2026: the page is 390 wide on every tab; row 2's four sections end
    // at 288 beside the year control; the five views end at 356 and need no scrolling.)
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
 * The outlook as drawn for the year on show, against the view of the saved data: whether it is drawn, the copy of the
 * switch (Dollars and % of GDP the only ways it can be pressed), the two tiles, the line under them, every ⓘ and every
 * tag with its note, the legend, each chart (at its size, as the charts since 1940 are checked), the grid of past
 * projections, and the President's request, row by row, with its rows of headings. With `sheets`, every amount's pop-up
 * too, opened one by one in the order drawn: a pop-up that needs a year's own file loads it first.
 */
async function checkOutlook(fy, where, problems, { sheets = true } = {}) {
  const model = page.proj.Pr ? outlookOf(fy) : null, body = $('outlook-body'), closed = page.state.notes !== 'open';
  same(problems, where, 'whether the outlook is drawn', !$('outlook').hidden, Boolean(model));
  if (!model) return;
  const mini = body.find(withClass('show-mini'))[0] ?? null, offered = MODES.some((x) => x !== 'dollars' && page.persp.on[x]);
  same(problems, where, 'the copy of the switch', mini ? mini.children.map((b) => [b.attrs['data-mini'], b.attrs['aria-pressed'], 'disabled' in b.attrs]) : null, offered ? MODES.map((x) => [x, String(page.state.show === x), !(page.persp.on[x] && PROJECTED_MODES.includes(x))]) : null);
  same(problems, where, 'the tiles', body.find(withClass('cbo')).map((t) => t.children.map(text)), (model.tiles ?? []).map((t) => [t.head, wordsOf(t.words)]));
  same(problems, where, 'the line under the tiles', body.find(withClass('vline')).map((v) => v.children[0].children.filter((c) => !withClass('i')(c)).map(text).join('')), [model.vintage]);
  same(problems, where, 'the ⓘ', infosDrawn(body), [
    ...(offered ? [['About: how amounts are shown here', SWITCH_NOTE, closed]] : []),
    ...(model.lead ? [['About: the projection', model.lead, closed]] : []),
    ...(model.legend ? [['About: the charts', model.legend.words, closed]] : []),
    ...model.charts.map((c) => [`About: ${c.title}`, c.background, closed]),
    ...(model.past ? [[`About: ${model.past.title}`, model.past.background, closed]] : []),
    ...(model.request ? [[`About: ${model.request.title}`, model.request.background, closed]] : []),
  ]);
  same(problems, where, 'the tags', tagsDrawn(body), tagsWanted(outlookTagsIn(model).map(([, t]) => t)));
  same(problems, where, 'the legend', body.find(withClass('legend'))[0]?.children.filter((c) => c.tag === 'span').map((x) => x.children.filter((c) => !withClass('i')(c)).map(text).join('')) ?? null, model.legend ? model.legend.items.map((x) => x.label) : null);
  if (model.legend) same(problems, where, 'the class of the legend\'s note', body.find(withClass('legend-words')).map(text), [model.legend.words]);
  const svgs = body.find(withClass('sincechart'));
  same(problems, where, 'the headings of the charts', body.find(withClass('charts'))[0]?.find(tag('h3')).map(headingWords) ?? [], model.charts.map((m) => [m.title, m.when]));
  if (svgs.length !== model.charts.length) problems.push(`${where}: ${svgs.length} charts are drawn, the view has ${model.charts.length}`);
  else for (const [k, m] of model.charts.entries()) {
    const [, , w, h] = svgs[k].attrs.viewBox.split(' ').map(Number);
    if (Math.abs(w - Math.round(outlookWidth(screen.width))) > 0.5 || h !== (Math.max(340, screen.width) < 760 ? 220 : 240)) problems.push(`${where}: ${m.title} is drawn ${w} by ${h}`);
    await checkSince(body, m, `${where} / ${m.title}`, problems, svgs[k], { width: w, height: h });
  }
  // How past projections compared: the grid, a row per series and a column per year, each cell CBO's and Treasury's amounts (and, for a phone, its column's heading).
  const past = body.find(withClass('past'))[0] ?? null, g = model.past;
  same(problems, where, 'how past projections compared', past ? [headingWords(past.find(tag('h3'))[0]), past.find(withClass('gr')).map((r) => r.children.map(text))] : null,
    g ? [[g.title], [['', ...g.columns.map((c) => c.head)], ...g.rows.map((r) => [r.label, ...r.cells.map((c, k) => `${g.columns[k].head}${c ? `○ CBO ${c.cbo.text}● Treasury ${c.treasury.text}` : '—'}`)])]] : null);
  // The President's request: the heading, the columns (and the one row of them on a phone), each purpose and each total with its three amounts.
  const req = model.request, tables = body.find(withClass('req')), table = tables[0] ?? null;
  if (Boolean(req) !== Boolean(table)) problems.push(`${where}: the request is ${table ? 'drawn without its view' : 'not drawn'}`);
  if (req && table) {
    const block = body.find((el) => el.tag === 'div' && el.children.includes(table))[0];
    same(problems, where, 'the heading of the request', headingWords(block.find(tag('h3'))[0]), [req.title, req.when]);
    same(problems, where, 'the tables of the request and their columns', tables.map((x) => [x.attrs['aria-label'], x.children[0].children.map(text), x.children[1].children.map(text), x.children[1].attrs['aria-hidden']]), [[req.title, req.heads, req.phone, 'true'], [req.totalsTitle, req.totalHeads, req.totalPhone, 'true']]);
    same(problems, where, 'the rows of the request', tables.map((x) => x.children.slice(2).map((r) => [r.cls, ...r.children.map(text)])), [req.rows.map((r) => ['r', r.label, ...r.cells.map((c) => c.text)]), req.totals.map((r) => ['r total', r.label, ...r.cells.map((c) => c.text)])]);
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
    await show({ fy, tab: 'outlook' });
    await checkOutlook(fy, `${fy}`, problems, { sheets: fy === defaultYear });
  }
  // What a projection's and a request's pop-ups begin with, as drawn.
  await show({ fy: defaultYear, tab: 'outlook' });
  const model = outlookOf(defaultYear), proposal = model.request ? [...model.request.rows, ...model.request.totals].flatMap((r) => r.cells.slice(2)) : [];
  for (const part of sheetsOfOutlook(model)) {
    const sheet = part.load ? part.sheet(file(`fiscal-years/${part.load}.json`)) : part.sheet;
    if (proposal.includes(part)) { if (!/proposal.*not law and not money spent/.test(sheet.banner ?? '')) problems.push(`the request's “${part.text}” does not say it is a proposal, not law`); }
    else if (sheet.banner && !/^CBO projection \(.*not money spent/.test(sheet.banner)) problems.push(`the pop-up of “${part.text}” begins “${sheet.banner}”`);
  }
  none(problems, 'the outlook does not draw what the view gives');
  assert.ok(page.uses.get('outlook').has('cbo'), 'the sources line of the Outlook tab does not name CBO while the outlook is drawn');
});

test('the President\'s request at every width: each amount of total outlays, total receipts and the deficit sits under a heading that names what it is, whose figure and for which year; receipts and the deficit are never headed as spent or requested', async (t) => {
  if (!projectionsFile() || !requestFile()) return t.skip('there is no projections.json or request.json');
  // What the stylesheet shows: above 760 pixels the column headings; at 760 and below one shorter row of them, which stays in view (under the bar) while the table scrolls by.
  assert.match(css, /\n\s*\.req \.r\.phone \{ display: none; \}/);
  assert.match(css, /@media \(max-width: 760px\) \{[^@]*\.req \.r\.head \{ display: none; \}[^@]*\.req \.r\.phone \{ display: grid; position: sticky; top: 44px;/);
  assert.match(css, /@media \(max-width: 759px\) \{\n\s*#bar \{ top: -40px; height: 84px;/, 'the bar no longer leaves 44 pixels in view');
  const R = requestFile(), est = R.estimate_year, req = R.request_year;
  // What a heading claims an amount is, by its words; a total row is one of these, by its name (the third is the surplus or deficit).
  const CLAIMS = [['spent', /\b(spent|requested)\b/i], ['collected', /\bcollected\b/i], ['the balance', /\b(deficit|surplus)\b/i]];
  const kindOf = (name) => ({ 'Total outlays': 'spent', 'Total receipts': 'collected' }[name] ?? 'the balance');
  // Whose figure each column is, and for which year.
  const WHOSE = [['OMB', String(est)], ['Treasury', String(est)], ['', String(req)]];
  const problems = [];
  try {
    for (const width of [390, 760, 761, 1000, 1440]) {
      setScreen(width);
      await show({ fy: defaultYear, tab: 'outlook' });
      const rows = $('outlook-body').find(withClass('total'));
      if (rows.length !== outlookOf(defaultYear).request.totals.length) problems.push(`${width}: ${rows.length} total rows are drawn`);
      for (const row of rows) {
        const name = text(row.children[0]), kind = kindOf(name), table = row.parent;
        // The heading a reader sees over each amount: on a phone its own label; on a wider screen the nearest row of column headings above it, in its table.
        const above = table.children.slice(0, table.children.indexOf(row)).filter(withClass('head')).at(-1) ?? null;
        row.children.slice(1).forEach((cell, k) => {
          const heading = width <= 760 ? text(table.children.find(withClass('phone'))?.children[k] ?? null) : text(above?.children[k + 1] ?? null), where = `${width} pixels, ${name}, column ${k + 1}: “${heading}”`;
          if (!heading) { problems.push(`${where}: no heading`); return; }
          for (const [claim, words] of CLAIMS) if (words.test(heading) && claim !== kind) problems.push(`${where} heads an amount that is not ${claim}`);
          const [who, year] = WHOSE[k];
          if (!heading.includes(who) || !heading.includes(year)) problems.push(`${where} does not say it is ${who ? `${who}'s` : 'the request'} for ${year}`);
        });
      }
    }
  } finally { setScreen(1440); await show({ fy: defaultYear, tab: 'outlook' }); }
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
      const kept = $('outlook-body').find(withClass('tag')).find((b) => b.attrs['data-rule'] === 'kept');
      if (!kept || tagWords(kept) !== 'In dollars' || !text(noteFor($('outlook-body'), kept)).startsWith(NOT_CONVERTED)) problems.push(`${where}: the outlook does not say in view that it is in dollars, and why`);
      await checkOutlook(defaultYear, where, problems, { sheets: false });
    }
  } finally { page.state.show = 'dollars'; page.state.range = '2015'; await show({ fy: defaultYear }); }
  none(problems, 'a projection in real terms or per person');
});

test('how CBO\'s past projections compared is given once, in the Outlook tab: nothing of it under the chart of the gap', async (t) => {
  if (!projectionsFile()) return t.skip('there is no projections.json');
  for (const range of ['2015', '1940']) {
    page.state.range = range;
    await show({ fy: defaultYear });
    assert.equal($('trend-past'), undefined);
    assert.ok(!/How past projections compared|CBO projected/.test(panelText('overview')), `since ${range}: the panel of Overview says how past projections compared`);
    if (outlookOf(defaultYear).past) assert.match(text($('outlook-body')), /How past projections compared/);
  }
  page.state.range = '2015';
  await show({ fy: defaultYear });
});

test('the outlook\'s three charts: side by side from 1100 pixels, each a third of the section\'s column less the gaps; one under another below, each the whole column, and 220 high on a phone', async (t) => {
  if (!projectionsFile()) return t.skip('there is no projections.json');
  try {
    for (const width of [390, 760, 1099, 1100, 1440]) {
      setScreen(width);
      await show({ fy: defaultYear, tab: 'outlook' });
      const page0 = Math.max(340, width), column = Math.min(1280, page0) - 2 * Math.min(44, Math.max(16, page0 * 0.03));
      const sizes = $('outlook-body').find(withClass('sincechart')).map((svg) => svg.attrs.viewBox.split(' ').slice(2).map(Number));
      assert.ok(sizes.length, `${width}: no chart in the outlook`);
      for (const [w, h] of sizes) {
        assert.equal(w, Math.round(width >= 1100 ? (column - 2 * 36) / 3 : column), `${width}: a chart is ${w} wide`);
        assert.equal(h, width < 760 ? 220 : 240, `${width}: a chart is ${h} high`);
      }
    }
  } finally { setScreen(1440); await show({ fy: defaultYear, tab: 'outlook' }); }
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
      await checkKeys(trendHit(), n, (i) => T.tip(i).filter((x) => x !== null && x !== undefined), (i) => T.sheet(i), projected, `the chart of the gap since ${range}, ${mode}`, problems);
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

test('without projections.json: no Outlook tab, no projection on any chart, and the sources line does not name CBO', async () => {
  const files = index.files;
  try {
    index.files = { ...files, projections: null };
    for (const range of ['2015', '1940']) {
      page.state.range = range;
      await show({ fy: defaultYear });
      assert.equal(page.proj.Pr, null);
      assert.equal($('outlook').hidden, true);
      assert.ok(!offered('outlook'), 'the Outlook tab is offered');
      for (const c of [$('trend'), ...['debt-body', 'interest-body'].flatMap((id) => $(id).find(withClass('sincechart')))]) assert.equal(c.find((el) => withClass('band')(el) || (el.tag === 'path' && 'stroke-dasharray' in el.attrs)).length, 0, 'a chart draws a projection');
      assert.equal(chartLines().out.length, range === '2015' ? finished.length : historyFile()?.years.length ?? finished.length);
      assert.ok(!/CBO|Congressional Budget Office/.test(text($('timecap')) + (await sourceWords('overview'))), 'the page names CBO');
    }
  } finally { index.files = files; page.state.range = '2015'; await show({ fy: defaultYear }); }
  if (projectionsFile()) assert.ok((await sourceWords('overview')).includes('the Congressional Budget Office (projections)'), 'with projections.json the sources line does not name CBO');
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
 * drawn, the fund cards (name, what each held, its bars, "so far", pressed), the tiles, every tag with its note and every
 * ⓘ, the holdings row, the chart's heading, legend and unit, the line to the Trustees, every amount's pop-up (opened one
 * by one in the order drawn), and the chart: its size, each bar where the view puts it, the one outlined, what pointing
 * at each bar gives, and the pop-up a click or Enter on it opens. Returns how many pop-ups were opened.
 */
function checkTrust(fy, key, where, problems, model = trustOf(fy, key)) {
  const body = $('trust-funds-body');
  same(problems, where, 'whether the trust funds section is drawn', !$('trust-funds').hidden, Boolean(model));
  if (!model) return 0;
  const narrow = screen.width < 760, m = model.chart, closed = page.state.notes !== 'open';
  same(problems, where, 'the fund cards', fundButtons().map((b) => [...b.children.map(text), b.attrs['aria-label'], b.attrs['aria-pressed'], b.find(tag('rect')).length, b.find(tag('rect')).map((r) => r.attrs['fill-opacity'])]),
    model.funds.map((f) => [narrow ? f.short : f.label, f.words, f.spark.some((p) => !p.complete) ? 'so far' : '', f.name, String(f.pressed), f.spark.filter((p) => p.value !== null).length, f.spark.filter((p) => p.value !== null).map((p) => (!p.complete ? '0.3' : p.on ? '1' : '0.6'))]));
  same(problems, where, 'the tiles', body.find(withClass('tile')).map((t) => [t.children[0].children.filter((c) => !withClass('i')(c)).map(text).join(''), text(t.children[1])]), (model.tiles ?? []).map((t) => [t.label, t.amount?.text ?? '—']));
  same(problems, where, 'the tags', tagsDrawn(body), tagsWanted([keptOf('trust-funds', false), ...trustTagsIn(model).map(([, t]) => t)]));
  same(problems, where, 'the ⓘ', infosDrawn(body), [...(model.tiles ? [['About: money in', MONEY_IN, closed]] : []), [`About: ${m.title}`, m.background, closed]]);
  same(problems, where, 'the holdings row', text(body.find(withClass('hrow'))[0] ?? null), model.holdings ? wordsOf(model.holdings.parts) : null);
  same(problems, where, 'what the year lacks', body.find(withClass('say')).map(text), [...(model.none ? [model.none] : []), textOf(model.trustees)]);
  same(problems, where, 'the heading of the chart', body.find(tag('h3')).map(headingWords), [[m.title]]);
  same(problems, where, 'the legend', body.find(withClass('legend')).map((el) => el.children.filter((c) => !withClass('info')(c)).map(text)), [[...m.legend.map((l) => l.label), m.unit]]);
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
      await show({ fy, tab: 'trust-funds' });
      if (!keys.length) { checkTrust(fy, null, `${fy}`, problems); continue; }
      for (const [i, key] of keys.entries()) {
        fundButtons()[i].fire('click');
        opened += checkTrust(fy, key, `${fy} ${key}`, problems);
      }
      if (!$('trust-funds').hidden && !offered('trust-funds')) problems.push(`${fy}: the trust funds section is drawn and its tab is not offered`);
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
    await show({ fy: defaultYear, tab: 'trust-funds' });
    const before = fundButtons();
    $('trust-funds-body').find(withClass('amt'))[0].fire('click');
    assert.equal(readSheet().open, true);
    before.at(-1).fire('click');
    assert.equal(readSheet().open, false, 'a pop-up stayed open when another fund was pressed');
    assert.ok(fundButtons().length === before.length && fundButtons().every((b, i) => b === before[i]), 'the buttons were drawn again');
    assert.equal(pressedFund(), keys.length - 1);
    const problems = [];
    checkTrust(defaultYear, keys.at(-1), `${defaultYear} after a press`, problems);
    await show({ fy: other, tab: 'trust-funds' });
    assert.equal(pressedFund(), keys.length - 1, 'the fund was lost when the year changed');
    checkTrust(other, keys.at(-1), `${other} with the fund kept`, problems);
    // A phone: short names, which fit two to a row inside the page's margins; the full name for a screen reader.
    setScreen(390);
    await show({ fy: defaultYear, tab: 'trust-funds' });
    checkTrust(defaultYear, keys.at(-1), `${defaultYear} at 390`, problems);
    none(problems, 'the trust funds section after a press and at 390 pixels');
    const narrow = /@media \(max-width: 760px\) \{[^\n]*\.seg button \{ padding: 5px (\d+)px; font-size: (\d+)px; \}/.exec(css);
    // Each card's amount and its bars (120 wide), which cannot wrap, fit half the row inside the card's padding; its short name may wrap.
    const card = /\n\s*\.fund \{[^}]*padding: \d+px (\d+)px;/.exec(css), held = /\.fund \.held \{[^}]*font-size: (\d+)px/.exec(css);
    const room = (390 - 2 * 16 - 10) / 2 - 2 * Number(card[1]) - 2;
    for (const b of fundButtons()) assert.ok(text(b.children[1]).length * 0.63 * Number(held[1]) <= room, `“${text(b.children[1])}” does not fit its card`);
    assert.ok(120 <= room, 'the bars do not fit a card');
    assert.match(css, /@media \(max-width: 760px\) \{\n\s*\.trust \.funds \{ grid-template-columns: 1fr 1fr; \}/);
    assert.match(css, /\n\s*\.trust \.funds \{ display: grid; grid-template-columns: repeat\(4, minmax\(0, 1fr\)\); gap: 10px; \}/);
    const svg = $('trust-funds-body').find(withClass('trustchart'))[0];
    assert.ok(Number(svg.attrs.viewBox.split(' ')[2]) <= 390 - 2 * 16, 'the chart is wider than the column at 390 pixels');
    assert.equal(svg.attrs.viewBox.split(' ')[3], '220', 'the chart is not 220 high on a phone');
  } finally { setScreen(1440); await show({ fy: defaultYear, tab: 'trust-funds' }); fundButtons()[0]?.fire('click'); }
  assert.equal(pressedFund(), 0);
});

test('the trust funds section without its file is not drawn and its tab not offered; a year the file does not have says so and still draws the chart', async () => {
  const files = index.files;
  try {
    index.files = { ...files, trust_funds: null };
    await show({ fy: defaultYear, tab: 'trust-funds' });
    assert.equal($('trust-funds').hidden, true, 'drawn without its file');
    assert.ok(!offered('trust-funds'), 'its tab is offered without its file');
  } finally { index.files = files; await show({ fy: defaultYear, tab: 'trust-funds' }); }
  if (!trustFile()) return;
  // A year after the newest in the file: the lead says there is no Table 8 for it; the chart outlines no bar.
  const year = { ...structuredClone(file(`fiscal-years/${defaultYear}.json`)), fiscal_year: 2099 };
  assert.equal(await page.SECTIONS['trust-funds'].draw(index, year, () => false), true);
  const problems = [];
  checkTrust(2099, trustFile().funds[0].key, 'made-up year 2099', problems, trustOf(2099, trustFile().funds[0].key, year));
  none(problems, 'the trust funds section of a year the file does not have');
  assert.match(text($('trust-funds-body').find(withClass('say'))[0]), /^OpenGov has no Table 8 for fiscal year 2099/);
  assert.ok(!$('trust-funds-body').find(withClass('bar')).some((r) => r.attrs.stroke), 'a bar is outlined for a year the file does not have');
  await show({ fy: defaultYear, tab: 'trust-funds' });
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

/** A tag as drawn: its rule, its words (without the small "i"), and its note's words and whether the note is hidden. */
const tagAsDrawn = (b, root) => [b.attrs['data-rule'], tagWords(b), text(root.find((n) => n.attrs.id === b.attrs['aria-controls'])[0] ?? $(b.attrs['aria-controls'])), (root.find((n) => n.attrs.id === b.attrs['aria-controls'])[0] ?? $(b.attrs['aria-controls']))?.hidden];
const tagAsWanted = (t) => [t.rule, t.words, bodyText(t.body), page.state.notes !== 'open'];
/**
 * Over and under the national map, against the year's file, worked out here: the badge and tags over it (#landcap, the note
 * of what it counts in #landnote), the ⓘ of Total / Per person, where the colours stop (#scale-tag), the total and the
 * territories under it (#landstat, #territories), and every amount there opening its pop-up.
 */
function checkLand(data, outlined, mode, where, problems) {
  const has = (name) => Boolean(outlineId(name)), fy = data.fiscal_year ?? page.state.fy, key = measure(mode), format = formatFor(mode);
  const T = landTags(data, has, { capped: capOf(outlined.filter((r) => typeof r[key] === 'number'), key), format });
  const cap = $('landcap');
  same(problems, where, 'the badge over the map', text(cap.children[0]), `As recorded ${new Date(`${data.downloaded_at.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}`);
  same(problems, where, 'the tags over the map', cap.find(withClass('tag')).map((b) => tagAsDrawn(b, cap)), [T.late, T.scope].filter(Boolean).map(tagAsWanted));
  // "Not final" exactly when the year's awards are not settled; the note behind it says why.
  same(problems, where, 'whether “Not final” is in view', cap.find(withClass('tag')).some((b) => /^Not final/.test(tagWords(b))), !data.awards_settled);
  same(problems, where, 'what the map counts', [text($('landnote')), $('landnote').hidden], [landNote(data, has).text, page.state.notes !== 'open']);
  if (!text($('landnote')).includes('and the District of Columbia')) problems.push(`${where}: the note of what the map counts does not count the District of Columbia`);
  same(problems, where, 'the ⓘ of per person', [$('pop-i').attrs['aria-expanded'], text($('pop-note')), $('pop-note').hidden], [String(page.state.notes === 'open'), populationNote(data), page.state.notes !== 'open']);
  same(problems, where, 'where the colours stop', $('scale-tag').find(withClass('tag')).map((b) => tagAsDrawn(b, $('scale-tag'))), page.state.view === 'map' && T.cap ? [tagAsWanted(T.cap)] : []);
  // Under the map: the total of the places on it, worked out here, and the territories, whose amounts add up to their tag's.
  const on = data.states.filter((x) => has(x.name)), off = data.states.filter((x) => !has(x.name)).sort((a, b) => b.amount - a.amount);
  const total = on.reduce((t, x) => t + Math.round(x.amount * 100), 0) / 100, rest = off.reduce((t, x) => t + Math.round(x.amount * 100), 0) / 100;
  const stat = $('landstat'), S = landStat(data, has, fy);
  if (page.state.view === 'map') {
    same(problems, where, 'the line under the map', text(stat.children[0]), `${money(total)} in federal awards · ${on.length - 1} states + DC`);
    const button = stat.children[0].find(withClass('amt'))[0];
    if (!button) problems.push(`${where}: the total under the map is not an amount that opens its pop-up`);
    else { button.fire('click'); same(problems, where, 'the pop-up of the total', readSheet(), sheetFor(mapTotal(data, has, fy).sheet)); page.closeSheet(); }
  } else if (stat.children[0]?.tag === 'span' && !withClass('tag')(stat.children[0])) problems.push(`${where}: the total is said twice in the ranked view`);
  same(problems, where, 'the tag of the places not drawn', stat.find(withClass('tag')).map((b) => tagAsDrawn(b, stat)), off.length ? [['absent', `${rest < 0 ? '' : '+'}${money(rest)} in ${off.length === 1 ? 'one territory' : `${off.length} territories`}, not drawn`, bodyText(S.tag.body), page.state.notes !== 'open']] : []);
  const amounts = $('territories').find(withClass('amt'));
  same(problems, where, 'the territories', $('territories').find(withClass('t')).map((t) => [t.children[0].data ?? text(t.children[0]), text(t.find(withClass('amt'))[0])]), off.map((x) => [`${x.name} `, money(x.amount)]));
  if (off.length && money(off.reduce((t, x) => t + Math.round(x.amount * 100), 0) / 100) !== money(rest)) problems.push(`${where}: the territories do not add up to their tag`);
  amounts.forEach((b, i) => { b.fire('click'); same(problems, `${where} / ${off[i]?.name}`, 'the pop-up', readSheet(), sheetFor(stateSheet(off[i], fy, data, i + 1, off.length, off.length === 1 ? 'territory' : 'territories'))); page.closeSheet(); });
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
    // Over the map, about the map as drawn: the day the figures are from, "Not final" exactly when they are not settled, what
    // the map counts (behind its tag, #landnote), what per person divides by (#pop-note), and where the colours stop.
    checkLand(data, outlined, mode, where, problems);
    // The largest areas carry a label with their figure; no label names a place that is not a row.
    for (const [name, value] of labelsOf($('mapstage'))) {
      const st = outlined.find((x) => x.name === name || x.code === name);
      if (!st) problems.push(`${where}: a label names “${name}”`);
      else if (value !== undefined && value !== format(st[key])) problems.push(`${where}: the label of ${name} says ${value}, its figure is ${format(st[key])}`);
    }
    for (const id of ['mapstage', 'landcap', 'landnote', 'pop-note', 'scale-tag', 'landstat', 'territories']) for (const bad of slips($(id))) problems.push(`${where}: #${id} prints “${bad}”`);
    // The District of Columbia: its outline is matched whatever capitals the row uses, and it has a square of its own.
    const dc = data.states.find((st) => placeKey(st.name) === placeKey(DC));
    if (!dc) { problems.push(`${where}: the saved data has no row for the District of Columbia`); continue; }
    const drawn = shapes.get(dc.name) ?? [];
    same(problems, where, 'the shapes of the District of Columbia', drawn.map((el) => el.tag).sort(), ['path', 'rect']);
    if (!labelsOf($('mapstage')).some(([name]) => name === dc.code)) problems.push(`${where}: the square is not labelled ${dc.code}`);
  }
  none(problems, 'the national map does not show the saved rows');
});

test('beside the colour scale, a tag says where the colours stop when the map reports that they stop short, with the sentence behind it; none in the ranked view', async () => {
  // Whether one state is more than twice the next depends on the saved data (none is today), so here the map is made to report it, and then not to.
  await show({ fy: defaultYear, mode: 'per_person' });
  const map = page.mapState.map, update = map.update;
  const drawn = () => $('scale-tag').find(withClass('tag')).map((b) => tagAsDrawn(b, $('scale-tag')));
  const want = ['scope', 'Top colour from $44,935', 'The colours stop at $44,935: North Zed is above that and has the top colour.', true];
  try {
    map.update = (...args) => ({ ...update(...args), capped: { at: 44935.2, above: ['North Zed'] } });
    await show({ fy: defaultYear, mode: 'per_person' });
    assert.deepEqual(drawn(), [want]);
    await show({ fy: defaultYear, mode: 'total' });
    assert.deepEqual(drawn(), [['scope', `Top colour from ${money(44935.2)}`, `The colours stop at ${money(44935.2)}: North Zed is above that and has the top colour.`, true]]);
    // The ranked view has no colours: no scale and no tag.
    page.state.view = 'ranked';
    await show({ fy: defaultYear, mode: 'total' });
    assert.deepEqual([drawn(), $('scale').hidden], [[], true]);
    page.state.view = 'map';
    map.update = (...args) => ({ ...update(...args), capped: null });
    await show({ fy: defaultYear, mode: 'total' });
    assert.deepEqual([drawn(), $('scale').hidden], [[], false]);
  } finally { map.update = update; page.state.view = 'map'; }
});

test('in the light theme the map runs from light to dark, as its legend does, and no sentence says which way more runs: the scale does', async () => {
  // The page is dark today and has no switch. Its stylesheet and its map have a light theme all the same.
  try {
    document.documentElement.dataset.theme = 'light';
    await show({ fy: defaultYear, mode: 'total' });
    const rows = file(`states/${defaultYear}.json`).states.filter((st) => outlineId(st.name) && st.amount > 0).sort((a, b) => b.amount - a.amount);
    const fill = (st) => shapesOf($('mapstage')).get(st.name)[0].style.fill;
    assert.equal(fill(rows[0]), asRgb(LEGEND.light[2]), 'the place with the most money does not have the last colour of the light legend');
    assert.ok(brightness(fill(rows[0])) < brightness(fill(rows.at(-1))), 'the place with the most money is not darker than the place with the least');
    assert.doesNotMatch(panelText('states'), /(Brighter|Darker) means more/);
  } finally { document.documentElement.dataset.theme = 'dark'; await show({ fy: defaultYear, mode: 'total' }); }
  assert.doesNotMatch(panelText('states'), /(Brighter|Darker) means more/);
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
      assert.deepEqual([$('statepanel').hidden, page.state.st, readSheet().open], [true, null, false]);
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
  // The map is not beside a state's page, so its Total and Per person are repeated there, pressed as the map's are.
  same(problems, where, 'the Total and Per person of the page', $('st-mode').children.map((b) => [b.attrs['data-st-mode'], text(b), b.attrs['aria-pressed']]), [['total', 'Total', String(mode === 'total')], ['per_person', 'Per person', String(mode === 'per_person')]]);
  same(problems, where, 'the map beside the page', [$('national').hidden, $('h-states').classes.has('sr-only')], [true, true]);
  // Beside the name: only the day its award figures are from, and "Not final" exactly when they are not settled.
  same(problems, where, 'the badge beside the name', text($('st-cap').children[0]), recordedBadge(states));
  same(problems, where, 'the tags beside the name', $('st-cap').find(withClass('tag')).map((b) => tagAsDrawn(b, $('st-cap'))), [lateTag(states)].filter(Boolean).map(tagAsWanted));
  same(problems, where, 'whether “Not final” is beside the name', $('st-cap').find(withClass('tag')).some((b) => /^Not final/.test(tagWords(b))), !states.awards_settled);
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
    same(problems, where, 'the heading over the awards diagram', text($('st-awards-h')), 'What it was for');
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
      const expected = countyNote(st, fy, rows, (k) => !k.endsWith('000'), { plan: 'list', mode, states });
      same(problems, where, 'the note under the list', note, expected.text);
      same(problems, where, 'the tag beside the heading over the list', $('st-counties-stat').children.map((b) => tagAsDrawn(b, $('st-counties-stat'))), [tagAsWanted(expected.tag)]);
      if (stage.find(tag('svg')).length) problems.push(`${where}: a map is drawn where the list belongs`);
      if (bars.length === lines.length) bars.forEach((b, i) => checkPick(b, lines[i], values(lines)));
      // A row of the list is a button: the keyboard reaches it, and Enter or Space opens what a click opens.
      for (const key of ['Enter', ' ']) if (bars.length && bars.length === lines.length) { bars[0].fire('keydown', { key }); same(problems, where, `the pop-up of the first row of the list after ${key === ' ' ? 'Space' : key}`, [bars[0].attrs.tabindex, readSheet().open, readSheet().label], ['0', true, `${lines[0].name}, ${st.name}`]); page.closeSheet(); }
    } else {
      const has = outlinedCounties(rows), drawn = rows.filter((r) => has(r.key));
      const hatched = checkMap(stage, drawn, [], mode, `${where} counties`, problems);
      const expected = countyNote(st, fy, rows, has, { mode, capped: capOf(drawn, key), format, states });
      same(problems, where, 'the note under the county map', note, expected.text);
      // Beside the heading: what the counties add up to, of the state's total, and what is in no county, with the note behind it.
      same(problems, where, 'the tag beside the heading over the county map', $('st-counties-stat').children.map((b) => tagAsDrawn(b, $('st-counties-stat'))), [tagAsWanted(expected.tag)]);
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
    same(problems, where, 'the heading over the budget', text($('st-budget-h')), `State budget, ${budgetYear}`);
    same(problems, where, 'the tag beside the budget\'s heading', $('st-budget-tags').children.map((b) => tagAsDrawn(b, $('st-budget-tags'))), [tagAsWanted(budgetTag(tree, budgetYear))]);
    // Under it: the year the budget is for, and what the pension and insurance funds, which the diagram keeps apart, took in and paid out.
    // The Bureau's own row names say which is which: "Insurance trust revenue" and "Insurance trust expenditure".
    const cap = text($('st-budget-cap')), funds = Object.values(tree.insurance_trust).filter(Boolean);
    const tookIn = funds.find((n) => /revenue/i.test(n.label)), paidOut = funds.find((n) => /expenditure/i.test(n.label));
    if (!cap.includes(`in its ${budgetYear} fiscal year`)) problems.push(`${where}: the sentence under the budget heading does not give the year ${budgetYear}: “${cap}”`);
    same(problems, where, 'what the pension and insurance funds took in and paid out', /they took in (\S+) and paid out (\S+)\.$/.exec(cap)?.slice(1) ?? null, tookIn ? [money(tookIn.value), money(paidOut?.value ?? 0)] : null);
    same(problems, where, 'the amount in the heading of the budget', $('sb-flow').find(withClass('ctotal')).map(text), [money(tree.spending.value)]);
    checkFlow(page.budgetFlow, () => budgetView(tree, budgets), `${where} budget`, problems);
  }
  for (const id of ['st-name', 'st-cap', 'st-kpis', 'st-budget-cap', 'st-budget-tags', 'st-counties-stat']) for (const bad of slips($(id))) problems.push(`${where}: #${id} prints “${bad}”`);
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
    assert.deepEqual($(trail).find((el) => (el.tag === 'button' && !['tag', 'i', 'info-x'].some((c) => withClass(c)(el))) || withClass('here')(el)).map(text), [], `${second.name}'s page opened inside a branch of ${first.name}'s`);
    const drawn = $(svg).find(withClass('item')), nodes = [...view.L, ...view.R];
    assert.ok(drawn.length === nodes.length && drawn.every((g, i) => g.attrs['aria-label'].startsWith(`${nodes[i].label}: `)), `${second.name}: the diagram is not its top level`);
    assert.deepEqual($(svg).find(withClass('ctotal')).map(text), [money(view.centerValue)]);
  }
  // Per person from the page's own switch: the same choice as the map's, kept in the address, the page still open.
  $('st-mode').children[1].fire('click');
  await idle(6);
  assert.deepEqual([page.state.map, page.state.st, $('st-kpis').children.length > 0, switches.filter((b) => 'mode' in b.dataset).map((b) => b.attrs['aria-pressed'])], ['per_person', second.code, true, ['false', 'true']]);
  assert.match(location.hash, /&map=per_person&st=/);
  await show({ fy: defaultYear, mode: 'total' });
});

test('Map | Ranked: the ranked view lists the places on the map in its measure, largest first, each with a bar on one scale from zero, and the map\'s total last; the choice replaces the step it is in and is kept in the address; a row opens its state\'s page, and Back returns to the list; the map is shown again before it is measured', async () => {
  const data = file(`states/${defaultYear}.json`), views = () => switches.filter((b) => 'view' in b.dataset), press = (v) => views().find((b) => b.dataset.view === v).fire('click');
  const map = () => page.mapState.map;
  try {
    await show({ fy: defaultYear, mode: 'total' });
    const at = browser.at;
    press('ranked');
    await idle(6);
    assert.deepEqual([page.state.view, browser.at, $('mapstage').hidden, $('ranked').hidden, views().map((b) => b.attrs['aria-pressed'])], ['ranked', at, true, false, ['false', 'true']], 'the ranked view in place of the map, in the same step');
    assert.match(location.hash, /[?&]view=ranked(&|$)/);
    for (const mode of ['total', 'per_person']) {
      if (mode === 'per_person') { switches.find((b) => b.dataset.mode === mode).fire('click'); await idle(6); }
      // Worked out here from the year's file: the places with an outline, in the measure the map shows, largest first.
      const key = measure(mode), onMap = nationalRows(data).filter((st) => outlineId(st.name));
      const valued = onMap.filter((st) => typeof st[key] === 'number').sort((a, b) => b[key] - a[key]), blank = onMap.filter((st) => typeof st[key] !== 'number');
      const rows = $('ranked').find(withClass('rank-row'));
      assert.deepEqual(rows.map((b) => [text(b.children[0]), text(b.children[1]), text(b.children[3])]), [...valued.map((st, i) => [String(i + 1), st.name, formatFor(mode)(st[key])]), ...blank.map((st) => ['', st.name, '—'])], mode);
      rows.forEach((b, i) => {
        const bar = b.find(tag('i'))[0], width = bar ? Number(/width:([^%]+)%/.exec(bar.attrs.style)[1]) / 100 : 0, v = valued[i]?.[key] ?? 0;
        assert.ok(Math.abs(width - (v > 0 ? v / valued[0][key] : 0)) < 1e-9, `${mode} ${valued[i]?.name}: a bar ${width} long`);
      });
      // The last line: the total of the places on the map, in dollars in either measure; its pop-up says it is calculated.
      const total = onMap.reduce((t, st) => t + Math.round(st.amount * 100), 0) / 100, last = $('ranked').find(withClass('rank-total'))[0];
      assert.deepEqual(last.children.map(text), [`Total, ${onMap.length - 1} states + DC${mode === 'total' ? '' : ' (not per person)'}`, money(total)], mode);
      last.find(withClass('amt'))[0].fire('click');
      assert.equal(readSheet().amount, money(total));
      assert.ok(readSheet().source.includes(`calculated by OpenGov: the sum of the ${onMap.length} places on the map`), readSheet().source);
      page.closeSheet();
      // The total is not said twice: under the list only the places it leaves out.
      assert.ok($('landstat').children.every((c) => withClass('tag')(c) || withClass('info')(c)), 'the total is said again under the list');
    }
    // A row opens its state's page, a step in the history; Back returns to the list.
    const first = $('ranked').find(withClass('rank-row'))[0], name = text(first.children[1]), n = browser.at;
    first.fire('click');
    await idle(6);
    assert.deepEqual([page.state.st, text($('st-name')), $('statepanel').hidden, browser.at], [codeOf(name, defaultYear), name, false, n + 1]);
    history.back();
    await idle(6);
    assert.deepEqual([page.state.st, page.state.view, $('statepanel').hidden, $('national').hidden, $('ranked').hidden], [null, 'ranked', true, false, false]);
    // The map again: shown before it is coloured and measured, in the same step.
    const update = map().update, hiddenWhenMeasured = [];
    map().update = (...args) => { hiddenWhenMeasured.push($('mapstage').hidden); return update(...args); };
    const m = browser.at;
    press('map');
    await idle(6);
    map().update = update;
    assert.deepEqual([page.state.view, $('mapstage').hidden, $('ranked').hidden, $('ranked').children.length, browser.at, hiddenWhenMeasured], ['map', false, true, 0, m, [false]]);
    assert.doesNotMatch(location.hash, /view=/);
  } finally { page.state.view = 'map'; await show({ fy: defaultYear, mode: 'total', tab: 'overview' }); }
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
      await choose('states');
      assert.match(said(), /internet connection/, `where the map belongs the page says “${said()}”`);
      assert.equal($('mapstage').find(tag('svg')).length, 0);
      assert.deepEqual(document.body.children.map(text), [], 'the page says it could not load its data');
      // The rest of the page is there: the title, the headline numbers, the diagram, the chart.
      checkTop(year, 'with no connection', problems);
      assert.ok($('flow').find(withClass('item')).length > 0, 'the diagram is not drawn');
      // Another year, from the year control: the page follows, and the message stays where the map belongs.
      const other = years.find((fy) => fy !== defaultYear);
      $('year').fire('change', { target: { value: String(other) } });
      await idle();
      checkTop(file(`fiscal-years/${other}.json`), `with no connection, ${other}`, problems);
      none(problems, 'without the map the rest of the page is not what it should be');
      assert.match(said(), /internet connection/);
      assert.deepEqual([$('statepanel').hidden, document.body.children.map(text)], [true, []]);
    });
    // The connection is lost after the national map has loaded, before any county map was wanted: only the county outlines are out of reach.
    reach = (url) => !url.endsWith('/counties-albers-10m.json');
    await inNewTab('nocounties', async () => {
      const states = file(`states/${defaultYear}.json`), st = states.states.find((x) => x.name === someState.name);
      await choose('states');
      assert.ok($('mapstage').find(withClass('state')).length >= ATLAS.length, 'the national map is drawn');
      shapesOf($('mapstage')).get(st.name)[0].fire('click');
      await idle();
      // The state's page opens with its numbers and diagrams. Where its county map belongs it says what the map needs, and no note is left about a map that is not there.
      assert.deepEqual([$('statepanel').hidden, text($('st-name')), $('st-kpis').children[0].children.map(text)], [false, st.name, ['Federal money', money(st.amount)]]);
      assert.ok($('st-flow').find(withClass('item')).length > 0, 'the diagram of the state\'s awards is not drawn');
      assert.match(text($('countystage')), /internet connection/, `where the county map belongs the page says “${text($('countystage'))}”`);
      assert.deepEqual([$('countystage').find(tag('svg')).length, text($('st-counties-note')), document.body.children.map(text)], [0, '', []]);
    });
  } finally { reach = () => true; }
  // The first tab is as it was, map and all.
  await show({ fy: defaultYear, mode: 'total' });
  await show({ fy: defaultYear, mode: 'total', tab: 'states' });
  assert.ok($('mapstage').find(withClass('state')).length >= ATLAS.length);
});

// ---- 6. The Charts tab: drawn while shown, on the real catalog and a made-up one ------------------------------------
// The tab is offered while index.json names its catalog (files.charts).

const chartsPath = () => fileOf(index, 'charts');
const CATALOG = chartsPath() ? file(chartsPath()) : null;
/** What the Charts tab must draw for the page's state now: the model of web/charts-views.js, from the files on disk and the page's own perspective, projections and history, and where everything goes at the page's width. */
function chartsNow(tab = page, catalog = CATALOG, read = (path) => file(path)) {
  const sel = selectionOf(tab.state, catalog), byYear = tab.state.by === 'year', byPresident = tab.state.by === 'president';
  // Year by year (spec §4.1) and By president (§4.5) load every part of each file, and draw the lines the reader pressed,
  // with their own zoom; 12-month totals load from 11 months before the period (loadFrom).
  const files = new Map(sel.chosen.map((c) => { const parts = byYear || byPresident ? partsFor(c.def) : partsFor(c.def, loadFrom(c.def, sel), sel.to); return [c.id, { data: joinParts(parts.map((x) => read(x.file))) }]; }));
  // Who held office (spec §4.4) and By president: the terms file the page loaded, when it has.
  const T = tab.chartsState.terms?.data ?? null, termsFailed = Boolean(tab.chartsState.terms?.error);
  const m = byYear ? yearsModel({ catalog, state: tab.state, files, marks: tab.chartsState.marks, all: tab.chartsState.allYears, zoom: tab.chartsState.zoom })
    : byPresident ? presidentModel({ catalog, state: tab.state, files, T, termsFailed, marks: tab.chartsState.marks, zoom: tab.chartsState.zoom })
      : chartsModel({ catalog, state: tab.state, files, index, P: tab.persp.P, Pr: tab.proj.Pr, H: tab.hist.H, T, termsFailed });
  // From 1100 pixels the list beside the chart takes 324 of the main column's width, or its rail 56 while it is collapsed (web/charts-page.js SIDE and RAIL).
  const size = chartSize(screen.width, globalThis.innerHeight, m, { side: screen.width >= 1100 ? (tab.chartsState.panel === 'closed' ? RAIL : SIDE) : 0 });
  return { m, g: chartGeometry(m, size.width, size.height) };
}
/** The Charts tab shown, at `hash` if one is given: as a reader following a link to it. */
async function openCharts(tab = page, hash = null) {
  await tab.render();
  if (hash) { history.go(hash); await idle(8); } else { await tab.go({ tab: 'charts' }, { push: true }); await idle(8); }
}
const pathNumbers = (d) => [...String(d).matchAll(/[MLHV](-?[\d.]+)(?:,(-?[\d.]+))?/g)].map((x) => [x[0][0], Number(x[1]), x[2] === undefined ? null : Number(x[2])]);

test('the Charts tab is offered exactly while index.json names its catalog: without it, no tab, no way to it, no series source on About, and its address opens Overview and says so; nothing under charts/ is asked for while the tab is not shown', async () => {
  // (That nothing under charts/ is asked for as the page loads is checked first of all.) Another tab asks for nothing of it.
  const before = requested.length;
  for (const t of TABS.filter((x) => offered(x.key) && x.key !== 'charts')) await choose(t.key);
  assert.equal(offered('charts'), Boolean(fileOf(index, 'charts')));
  assert.deepEqual(requested.slice(before).filter((u) => u.includes('/charts/')), [], 'the page asked for chart files with the Charts tab not shown');
  await show({ fy: defaultYear });
  const files = index.files;
  try {
    index.files = { ...files, charts: null };
    await inNewTab('nocharts', async (tab) => {
      await idle(8);
      assert.deepEqual([offered('charts'), location.hash, text($('toast'))], [false, `#/overview?fy=${defaultYear}`, 'Part of this link is not in the data: charts.']);
      assert.equal($('trend-open').hidden, true, 'the way to Charts is shown with no Charts tab');
      await choose('about');
      assert.ok(!$('about-body').find((el) => 'data-role' in el.attrs).some((g) => g.attrs['data-role'] === 'series'), 'About lists the series group with no Charts tab');
      assert.doesNotMatch(text($('about-body')), /Charts tab/);
    }, '#/charts');
  } finally { index.files = files; }
});

test('the Charts tab: the catalog is asked for only when it is shown; with no series in the address the default chart opens, its series and projection in the address, while the way the site shows amounts and the years asked for stay as they were; the page draws the chips, lines, words, legend and tags web/charts-views.js gives, at 340, 390, 760, 1280 and 1440 pixels, every line inside the plot', async (t) => {
  if (!CATALOG) return t.skip('there is no charts export');
  const first = defaultChart(CATALOG);
  try {
    const before = requested.filter((u) => u.includes('/charts/')).length;
    await page.render();
    assert.ok(offered('charts'), 'the tab is not offered');
    assert.equal(requested.filter((u) => u.includes('/charts/')).length, before, 'the catalog was asked for before the tab was shown');
    // The way to Charts under the chart of the gap names no years: Charts opens on all of them.
    assert.equal($('trend-open').attrs.href, formatRoute({ tab: 'charts', s: ['receipts', 'outlays'], show: page.state.show, cbo: '1' }, index));
    assert.doesNotMatch($('trend-open').attrs.href, /[?&](from|to)=/);
    // In every way of showing amounts the site offers, arriving on Charts with no series named opens the default chart and
    // keeps how amounts are shown, and the years asked for (none: all of them).
    assert.ok(first && first.s.length, 'the catalog gives no default chart');
    for (const show of MODES.filter((m) => page.persp.on[m])) for (const from of [null, '2010']) {
      Object.assign(page.state, { s: null, from, to: null, cbo: null, show });
      await choose('overview');
      await choose('charts');
      assert.ok(requested.some((u) => u.endsWith(chartsPath())), 'the catalog was not asked for');
      assert.deepEqual(['s', 'cbo', 'show', 'from', 'to'].map((k) => page.state[k]), [first.s, first.cbo, show, from, null], `${show}, from ${from}`);
      assert.equal(location.hash, formatRoute({ tab: 'charts', s: first.s, cbo: first.cbo, show, from }, index), `${show}, from ${from}`);
      await choose('overview');
      assert.deepEqual([page.state.show, switches.find((b) => b.dataset.show === show)?.attrs['aria-pressed'] ?? 'true'], [show, 'true'], `back on Overview from Charts, ${show}`);
      await choose('charts');
    }
    Object.assign(page.state, { show: 'dollars', from: null });
    await page.render();
    assert.equal(location.hash, formatRoute(page.state, index));
    assert.match(location.hash, /[?&]s=/);
    assert.deepEqual([panelsShown(), document.title], [['charts'], 'Charts · OpenGov']);
    for (const width of [340, 390, 760, 1280, 1440]) {
      setScreen(width);
      await page.render();
      const { m, g } = chartsNow(), where = `at ${width}`;
      // Chips: one a series, its short title, its publisher and a way to remove it.
      assert.deepEqual($('ch-chips').children.map((c) => [c.attrs['data-series'], text(c.find(withClass('nm'))[0]), text(c.find(withClass('pub'))[0])]), m.series.map((x) => [x.id, x.def.short, x.def.publisher_short]), where);
      // The lines: the paths the geometry gives, in order, every point of each inside the plot.
      const paths = $('ch-plot').find((el) => el.tag === 'path' && withClass('line')(el));
      assert.deepEqual(paths.map((el) => el.attrs.d), g.panels.flatMap((pn) => pn.lines.filter((l) => l.d).map((l) => l.d)), where);
      for (const el of paths) for (const [, x, y] of pathNumbers(el.attrs.d)) if (!(x >= g.left - 0.5 && x <= g.right + 0.5) || (y !== null && !(y >= g.top - 0.5 && y <= g.bottom + 0.5))) assert.fail(`${where}: a line runs outside the plot at ${x},${y}`);
      assert.deepEqual(paths.map((el) => el.attrs['stroke-dasharray'] ?? null), g.panels.flatMap((pn) => pn.lines.filter((l) => l.d).map((l) => (l.dashed ? '6 5' : null))), `${where}: dashed only for CBO`);
      // The words on the chart: those the geometry places (and checks for overlaps), drawn as given.
      const words = $('ch-plot').find((el) => el.tag === 'text').map(text).sort();
      assert.deepEqual(words, g.texts.map((x) => x.text).sort(), where);
      // The legend and the tags, in view: what the model says, each tag keeping its rule; the ⓘ on lines that move together where the series' categories differ.
      assert.deepEqual($('ch-legend').children.filter(withClass('lk')).map((lk) => lk.children.filter((c) => !withClass('i')(c)).map(text).join('')), m.legend.map((l) => `${l.title} · ${l.who}${l.projection ?? ''}`), where);
      assert.equal($('ch-legend').find(withClass('i')).length, m.together ? 1 : 0, where);
      const tags = $('ch-tags').children.filter(withClass('tag'));
      assert.deepEqual(tags.map((b) => [b.attrs['data-rule'], b.children.filter((c) => c instanceof Text).map(text).join('')]), m.tags.map((x) => [x.rule, x.words]), where);
      for (const b of tags) assert.equal(checkTag({ rule: b.attrs['data-rule'], words: b.children.filter((c) => c instanceof Text).map(text).join(''), names: b.attrs['data-names']?.split('|') ?? [], body: [text($('ch-tags').find((n) => n.attrs.id === b.attrs['aria-controls'])[0])] }), '', where);
      for (const bad of slips($('ch-plot'))) assert.fail(`${where}: the chart prints “${bad}”`);
    }
    // The sources line names the publishers of what is drawn.
    assert.ok((await sourcesOn('charts')).length > 0);
  } finally { setScreen(1440); Object.assign(page.state, { s: null, from: null, to: null, cbo: null, show: 'dollars' }); await show({ fy: defaultYear }); }
});

test('the Charts tab: the pointer gives each series\' own point and period, a click pins them under the chart, each value opens its pop-up; the keyboard moves from point to point and a year at a time, and Enter pins', async (t) => {
  if (!CATALOG) return t.skip('there is no charts export');
  try {
    await openCharts();
    Object.assign(page.state, { s: ['mts.balance', 'receipts', 'unemployment'], show: 'dollars', from: '2010', to: null, cbo: null });
    await page.render();
    const { m, g } = chartsNow(), svg = $('ch-plot');
    for (const px of [g.left + 3, (g.left + g.right) / 2, g.right - 3]) {
      svg.fire('pointermove', { clientX: px, clientY: 100 });
      const tp = tipAt(m, g.at(px));
      assert.deepEqual(readTip(), [tp.title, ...tp.rows.map((r) => `${r.short} · ${r.text}${r.period ? ` · ${r.period}` : ''} · ${r.publisher}`)], `at ${px}`);
    }
    svg.fire('pointerleave');
    assert.equal(readTip(), null);
    // The hairline is drawn in each panel's own frame, never across the words between panels or the labels at the ends.
    svg.fire('pointermove', { clientX: (g.left + g.right) / 2, clientY: 100 });
    assert.deepEqual(svg.find(withClass('cross')).map((l) => [Number(l.attrs.y1), Number(l.attrs.y2), l.attrs.visibility]), g.panels.map((pn) => [pn.frame.top, pn.frame.bottom, 'visible']));
    // Past the plot, in the margins where the amounts and the lines' labels are, nothing: no tooltip of a month with no data, no hairline, no pin.
    for (const px of [g.right + 6, g.width - 2, g.left - 6, 1]) {
      svg.fire('pointermove', { clientX: px, clientY: 100 });
      assert.equal(readTip(), null, `at ${px}, outside the plot, a tooltip`);
      assert.ok(svg.find(withClass('cross')).every((l) => l.attrs.visibility === 'hidden'), `at ${px}: a hairline outside the plot`);
      svg.fire('click', { clientX: px, clientY: 100 });
      assert.equal($('ch-readout').hidden, true, `at ${px}: values pinned from outside the plot`);
    }
    // A slider over the days the chart spans, its value inside them.
    const [lo, hi, now] = ['aria-valuemin', 'aria-valuemax', 'aria-valuenow'].map((k) => Number(svg.attrs[k]));
    assert.deepEqual([svg.attrs.role, lo, hi], ['slider', Math.round(m.domain[0]), Math.round(m.domain[1])]);
    assert.ok(now >= lo && now <= hi, `the slider's value ${now} is outside ${lo}–${hi}`);
    // A click pins the values; each is an amount that opens the pop-up of that point.
    const px = (g.left + g.right) / 2;
    svg.fire('click', { clientX: px, clientY: 100 });
    assert.equal($('ch-readout').hidden, false);
    const tp = tipAt(m, g.at(px)), rows = $('ch-readout').children.filter(withClass('rr'));
    assert.deepEqual(rows.map((r) => text(r.find(withClass('nm'))[0])), tp.rows.map((r) => r.short));
    let opened = 0;
    for (const [i, r] of tp.rows.entries()) {
      if (r.k < 0) continue;
      const part = pointPart(m, r.id, r.k, { H: page.hist.H }), button = rows[i].find(withClass('amt'))[0];
      assert.equal(text(button), part.text);
      page.closeSheet();
      button.fire('click');
      await idle(4);
      const file0 = part.load ? file(`fiscal-years/${part.load}.json`) : null;
      assert.deepEqual(readSheet(), sheetFor(part.sheet(file0)), `${r.id}: the pop-up`);
      assert.match(readSheet().label, new RegExp(r.period.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `${r.id}: the pop-up names no period`);
      opened++;
    }
    assert.ok(opened > 0);
    page.closeSheet();
    // The keyboard: focus shows the last point of the first series; the arrows move one point, Page Up a year, Home and End the ends; Enter pins.
    const lead = m.series.find((x) => x.points.some((p) => p.inRange && p.value !== null)).points.filter((p) => p.inRange && p.value !== null).map((p) => p.place.x);
    const at = () => Number(svg.attrs['aria-valuenow']);
    svg.fire('focus');
    assert.equal(at(), Math.round(lead.at(-1)));
    svg.fire('keydown', { key: 'ArrowLeft' });
    assert.equal(at(), Math.round(lead.at(-2)));
    svg.fire('keydown', { key: 'Home' });
    assert.equal(at(), Math.round(lead[0]));
    svg.fire('keydown', { key: 'PageDown' });
    assert.ok(Math.abs(Number(svg.attrs['aria-valuenow']) - lead[0] - 365.25) <= 20, `Page Down moved ${Number(svg.attrs['aria-valuenow']) - lead[0]} days, not a year`);
    svg.fire('keydown', { key: 'End' });
    assert.equal(at(), Math.round(lead.at(-1)));
    svg.fire('keydown', { key: 'Enter' });
    assert.deepEqual([$('ch-readout').hidden, text($('ch-readout').children[0].find(tag('b'))[0])], [false, tipAt(m, lead.at(-1)).title]);
    assert.match(svg.attrs['aria-valuetext'], new RegExp(m.series[0].def.short.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  } finally { Object.assign(page.state, { s: null, from: null, to: null, cbo: null, show: 'dollars' }); await show({ fy: defaultYear }); }
});

test('the Charts tab as the owner asked: none of the removed controls; the chips and the download icon at the top right, the options under them, then the chart, the way to the table, the values pinned, the legend and the tags; the list\'s head holds its toggle and count, its body the search and the list; the heading is for a screen reader', () => {
  // Gone from the markup: the presets, the measure control and its ⓘ, the years, the table button, the link, and the ⓘ of "Show amounts as".
  for (const id of ['ch-presets', 'ch-from', 'ch-to', 'ch-table-toggle', 'ch-link', 'ch-linkbox', 'ch-ct-i', 'ch-ct-note', 'ch-show-i', 'ch-show-note']) assert.equal($(id), undefined, `#${id} is still on the page`);
  for (const attr of ['data-ct', 'data-span', 'data-preset', 'data-chshow']) assert.doesNotMatch(markup, new RegExp(`\\b${attr}=`), attr);
  const at = (id) => markup.indexOf(` id="${id}"`);
  // No ⓘ anywhere above the plot.
  assert.doesNotMatch(markup.slice(at('ch-main'), at('ch-plot')), /class="i"|class="info/);
  // The order of §3.2, with what the tab says while nothing is drawn (#ch-empty) in the plot's place (W11): with no series
  // chosen, or none the view suits, it is read and reached before the tags that say why.
  const order = ['ch-top', 'ch-toolbar', 'ch-empty', 'ch-plot', 'ch-table-link', 'ch-readout', 'ch-lines', 'ch-legend', 'ch-tags', 'ch-table'];
  assert.deepEqual(order.map(at), order.map(at).sort((a, b) => a - b), 'the parts of the chart are not in order');
  for (const id of order) assert.equal(staticParent.get(id), 'ch-main', `#${id} is not in #ch-main`);
  // The download: a button with an icon, the last thing in #ch-top, so at the chart's top right.
  assert.deepEqual(['ch-add', 'ch-chips', 'ch-csv'].map((id) => staticParent.get(id)), ['ch-top', 'ch-top', 'ch-top']);
  assert.match(markup, /<div class="ch-top" id="ch-top">.*<button class="icon" id="ch-csv" type="button" aria-label="Download CSV of this chart" title="Download CSV" disabled><svg [^>]*aria-hidden="true"[^>]*><path [^>]*\/><\/svg><\/button><\/div>\n/);
  assert.match(markup, /<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"/);
  assert.match(css, /\n\s*button\.icon \{[^}]*width: 32px; height: 32px;/);
  assert.match(css, /@media \(pointer: coarse\) \{ button\.icon \{ width: 44px; height: 44px; \} \}/);
  // The view first in the row of options (spec §3.4): a group named "View"; then the options, "Show amounts as" as a select,
  // and CBO's projection, in #ch-opts. Year by year's lines under the plot: a group named "Years".
  assert.deepEqual([staticParent.get('ch-views'), at('ch-views') < at('ch-opts'), $('ch-views').attrs.role, $('ch-views').attrs['aria-label'], $('ch-views').attrs.class], ['ch-toolbar', true, 'group', 'View', 'seg ch-views']);
  assert.deepEqual([$('ch-lines').attrs.role, $('ch-lines').attrs['aria-label'], 'hidden' in $('ch-lines').attrs], ['group', 'Years', true]);
  assert.deepEqual(['ch-show', 'ch-cbo-box', 'ch-sum-box', 'ch-log-box', 'ch-gov-box'].map((id) => staticParent.get(id)), ['ch-opts', 'ch-opts', 'ch-opts', 'ch-opts', 'ch-opts']);
  assert.deepEqual(['ch-show', 'ch-cbo-box', 'ch-sum-box', 'ch-log-box', 'ch-gov-box'].map(at), ['ch-show', 'ch-cbo-box', 'ch-sum-box', 'ch-log-box', 'ch-gov-box'].map(at).sort((a, b) => a - b), 'the options are not in the order of §3.4');
  assert.deepEqual([$('ch-show').tag, $('ch-show').attrs['aria-label'], staticParent.get('ch-opts')], ['select', 'Show amounts as', 'ch-toolbar']);
  // While zoomed, "Show all" at the end of that row, at its right (spec §3.8): a button, hidden until the chart is zoomed.
  assert.deepEqual([staticParent.get('ch-all'), $('ch-all').tag, $('ch-all').attrs.type, at('ch-all') > at('ch-opts'), at('ch-all') < at('ch-plot')], ['ch-toolbar', 'button', 'button', true, true]);
  assert.match(markup, /<\/div>\n\s*<button class="pill ch-all" id="ch-all" type="button" hidden><\/button>\n\s*<\/div>\n\s*<div class="ch-empty" id="ch-empty" hidden><\/div>\n\s*<svg id="ch-plot"/);
  assert.match(css, /\n\s*\.ch-all \{ margin-left: auto;/);
  // The chart: a slider with the zoom's keys as its shortcuts; a touch may scroll the page up and down and pinch-zoom it, a
  // drag across it zooms the chart and selects no words; a drag's box is the page's colour at a tenth, edged in the muted one.
  assert.match(markup, /<svg id="ch-plot" role="slider" tabindex="0" aria-label="Chart" aria-keyshortcuts="\+ - 0"/);
  assert.match(css, /\n\s*#ch-plot \{[^}]*touch-action: pan-y pinch-zoom; user-select: none;/);
  assert.match(css, /\n\s*#ch-plot rect\.zoombox \{ fill: var\(--fg\); fill-opacity: 0\.1; stroke: var\(--muted\); stroke-width: 1; pointer-events: none; \}/);
  // The list: its head (the toggle and the count) first, then its body (the search and the list); the sheet's head as before.
  assert.match(markup, /<aside class="ch-panel" id="ch-panel" aria-label="Data" hidden><div class="ch-side-head" id="ch-side-head" hidden><button class="ch-panel-toggle" id="ch-panel-toggle" type="button" aria-controls="ch-panel-body" aria-expanded="true" aria-label="Hide the list of data">‹<\/button><span id="ch-side-k">/);
  assert.deepEqual(['ch-search', 'ch-list'].map((id) => staticParent.get(id)), ['ch-panel-body', 'ch-panel-body']);
  assert.deepEqual(['ch-side-head', 'ch-sheet-head', 'ch-panel-body'].map((id) => staticParent.get(id)), ['ch-panel', 'ch-panel', 'ch-panel']);
  // Beside the chart the list scrolls up and down only (S9; Chrome, 14 December 2026: content a pixel wider than its 300
  // drew a horizontal scrollbar under it).
  assert.match(css, /\n\s*\.ch-panel \{ position: sticky;[^}]*overflow-y: auto; overflow-x: hidden;/);
  // Collapsed, the list is a rail of 40 pixels, 16 from the chart.
  assert.match(css, /\.ch-grid\.with-panel\.collapsed \{ grid-template-columns: 40px minmax\(0, 1fr\); column-gap: 16px; \}/);
  // The chips wrap under one another at every width (none hidden in a row that scrolls), and the download keeps to the
  // top of the row; with the heading for a screen reader only, the chart starts close under the bar (Chrome, 13 December
  // 2026: the plot 108 pixels under it at 1440 × 900).
  assert.match(css, /\n\s*\.ch-top \{ display: flex; align-items: flex-start;/);
  assert.match(css, /\n\s*\.ch-chips \{ display: flex; flex-wrap: wrap;/);
  assert.doesNotMatch(css, /\.ch-chips \{[^}]*nowrap/);
  // W12 at 390 pixels (S9; Chrome, 14 December 2026: "Who held office" wrapped onto a row of its own, 10 pixels short):
  // the options on one row; a chip its title and ×, its publisher (named in the legend and over the panel) kept for a
  // screen reader only.
  assert.match(css, /@media \(max-width: 759px\) \{[^@]*\n\s*\.ch-opts \{ column-gap: 6px; \}\n\s*\.ch-opts \.ch-cbo, \.ch-opts \.ch-opt \{ gap: 4px; \}\n\s*\.ch-toolbar select \{ padding: 4px 6px; \}\n\s*\.ch-chip \.pub \{ position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset\(50%\); white-space: nowrap; \}/);
  assert.match(css, /\n\s*\.panel > section\.part\.charts:first-child \{ padding-top: 18px; \}/);
  // The heading is for a screen reader, and is still what the tab focuses.
  assert.match(markup, /<h2 id="h-charts" class="sr-only" tabindex="-1">Charts<\/h2>/);
  // The table: visually hidden, reached by its button right after the chart; the button is hidden until it has the focus.
  assert.match(markup, /<svg id="ch-plot"[^>]*><\/svg>\n\s*<button class="pill skip" id="ch-table-link" type="button" hidden>Data table for this chart<\/button>/);
  assert.deepEqual([$('ch-table').attrs.class, $('ch-table').attrs.tabindex], ['ch-table sr-only', '-1']);
  assert.match(css, /\n\s*\.skip:not\(:focus\) \{ position: absolute; width: 1px; height: 1px;/);
});

test('the Charts tab: "Show amounts as" and CBO\'s projection each shown only while they apply, each replacing the step it is in and kept in the address; the download icon saves the CSV of what is drawn; the table for a screen reader is what is drawn, and its button moves the focus to it; the address opened again in a new tab draws the same', async (t) => {
  if (!CATALOG) return t.skip('there is no charts export');
  const made = [];
  const blob = globalThis.Blob, url = URL.createObjectURL;
  const converts = CATALOG.series.find((d) => d.converts?.length && d.projection), plain = CATALOG.series.find((d) => !d.converts?.length && !d.projection && d.frequency === 'month');
  try {
    globalThis.Blob = class { constructor(parts, opts) { this.parts = parts; this.type = opts?.type; } };
    URL.createObjectURL = (b) => { made.push(b); return `blob:made-${made.length}`; };
    // A series that converts nothing and has no projection: neither of these applies, so the row holds the view (none at all
    // from a catalog without views, which offers Over time only) and the options of their own tests, 12-month totals and a
    // log scale, where they apply.
    await openCharts(page, `#/charts?s=${plain.id}`);
    const offersViews = CATALOG.series.some((d) => d.views?.years);
    assert.deepEqual([$('ch-show').hidden, $('ch-cbo-box').hidden, $('ch-views').hidden, $('ch-toolbar').hidden, 'hidden' in $('ch-toolbar').attrs], [true, true, !offersViews, !offersViews, !offersViews]);
    // With one that converts and has CBO's projection: both, and nothing else; no ⓘ among the chips or the options.
    await openCharts(page, `#/charts?s=${converts.id},${plain.id}`);
    assert.deepEqual(page.state.s, [converts.id, plain.id]);
    assert.deepEqual([$('ch-show').hidden, $('ch-cbo-box').hidden, $('ch-toolbar').hidden], [false, false, false]);
    assert.deepEqual([...$('ch-chips').find(withClass('i')), ...$('ch-show').find(withClass('i'))], []);
    // The select: each way of showing amounts in modeLabel's words; a way that converts nothing cannot be chosen; the site's choice selected.
    const on = page.persp.on;
    assert.deepEqual($('ch-show').children.map((o) => [o.attrs.value, text(o), 'disabled' in o.attrs]), MODES.map((m) => [m, modeLabel(m, page.persp.P)[0], m !== 'dollars' && !(on[m] && converts.converts.includes(m))]));
    assert.equal($('ch-show').value, 'dollars');
    const replaces = async (what, act) => { const n = history.length; act(); await idle(8); assert.equal(history.length, n, `${what} made a new step`); };
    const other = MODES.find((m) => m !== 'dollars' && on[m]);
    if (other) {
      await replaces(`show=${other}`, () => $('ch-show').fire('change', { target: { value: other } }));
      assert.deepEqual([page.state.show, $('ch-show').value], [other, other]);
      assert.match(location.hash, new RegExp(`[?&]show=${other}(&|$)`));
      await replaces('show=dollars', () => $('ch-show').fire('change', { target: { value: 'dollars' } }));
      assert.equal(page.state.show, 'dollars');
    }
    // CBO's projection off, then on: nothing dashed while off.
    await replaces('cbo=0', () => $('ch-cbo').fire('change', { target: { checked: false } }));
    assert.deepEqual([page.state.cbo, $('ch-plot').find((el) => el.attrs['stroke-dasharray'] === '6 5').length], ['0', 0]);
    assert.match(location.hash, /[?&]cbo=0(&|$)/);
    await replaces('cbo=1', () => $('ch-cbo').fire('change', { target: { checked: true } }));
    assert.equal(page.state.cbo, '1');
    // The download: enabled once something is drawn; the CSV of what is drawn, made in the browser.
    assert.equal($('ch-csv').disabled, false);
    $('ch-csv').fire('click');
    const now = chartsNow().m;
    assert.equal(made.length, 1);
    assert.deepEqual([made[0].parts.join(''), made[0].type], [csvOf(now), 'text/csv;charset=utf-8']);
    const a = document.body.children.findLast((el) => el.tag === 'a');
    assert.deepEqual([a.attrs.href, a.attrs.download], ['blob:made-1', csvName(now)]);
    // The table for a screen reader: built from what is drawn, newest first, a column a series; visually hidden, never `hidden`; nothing in it takes the focus.
    const tb = tableOf(now), table = $('ch-table');
    assert.deepEqual([table.hidden, table.attrs.class, table.attrs.tabindex], [false, 'ch-table sr-only', '-1']);
    // (Its caption names the series by their short titles, as its columns do: with four full titles it would run past 25 words.)
    assert.equal(text(table.find(tag('caption'))[0]), `${now.series.map((x) => x.def.short).join(', ')}, by period, newest first. The CSV has every row.`);
    assert.deepEqual(table.find(tag('thead'))[0].find(tag('th')).map(text), tb.head);
    const rows = table.find(tag('tbody'))[0].children;
    assert.deepEqual(rows.map((r) => r.children.map(text)), tb.rows.map((r) => [r.period, ...r.cells]));
    assert.deepEqual(table.find((el) => ['button', 'a', 'input', 'select'].includes(el.tag) || 'tabindex' in el.attrs), []);
    assert.equal(text(table.find(tag('p'))[0]), tb.more ? `${tb.more.toLocaleString('en-US')} older rows are in the CSV.` : null);
    // Its button, right after the chart, moves the focus to it.
    assert.equal($('ch-table-link').hidden, false);
    document.activeElement = $('ch-table-link');
    $('ch-table-link').fire('click');
    assert.equal(document.activeElement, table);
    // The address opened again in a new tab: the series, the way amounts are shown, the years and CBO's projection come
    // back, and the tab is drawn the same.
    page.state.show = page.persp.on.share ? 'share' : page.state.show;
    await page.render();
    $('ch-readout').find((el) => el.tag === 'button' && withClass('x')(el))[0]?.fire('click');
    // (Which categories of the list are open is the reader's and not in the address; the categories of the series chosen are open in both: the side panel's test.)
    // (Nor is where the keyboard last was on the chart: the slider's value and its words.)
    const hash = location.hash, charts = () => snapshot().filter((line) => line.startsWith('#ch-') && !/^#ch-list /.test(line)).map((line) => line.replace(/ aria-value(now|text)="[^"]*"/g, ''));
    const here = charts();
    let reopened;
    await inNewTab('chartsagain', async (tab) => { await openCharts(tab, hash); reopened = { hash: location.hash, page: charts(), state: ['s', 'show', 'from', 'to', 'cbo'].map((k) => tab.state[k]) }; });
    assert.equal(reopened.hash, hash);
    assert.deepEqual(reopened.state, ['s', 'show', 'from', 'to', 'cbo'].map((k) => page.state[k]));
    assert.equal(firstDifference(reopened.page, here), null, `${hash} opened again does not draw the same chart`);
    // A series of more points than the table holds: at most 500 rows, and the table says how many more are in the CSV.
    const long = CATALOG.series.find((d) => d.frequency === 'day' && d.count > 600);
    if (long) {
      await openCharts(page, `#/charts?s=${long.id}`);
      const lt = tableOf(chartsNow().m);
      assert.ok(lt.more > 0);
      assert.deepEqual([$('ch-table').find(tag('tbody'))[0].children.length, text($('ch-table').find(tag('p'))[0])], [500, `${lt.more.toLocaleString('en-US')} older rows are in the CSV.`]);
    }
  } finally {
    globalThis.Blob = blob; URL.createObjectURL = url;
    Object.assign(page.state, { s: null, from: null, to: null, cbo: null, show: 'dollars' }); await show({ fy: defaultYear });
  }
});

test('a Charts address with more series than the chart draws keeps the first four and says the rest were left out, not that they are missing; a period that ends before it starts opens on all years, and the toast says so', async (t) => {
  if (!CATALOG) return t.skip('there is no charts export');
  const ids = CATALOG.series.slice(0, MAX_SERIES + 1).map((d) => d.id);
  if (ids.length <= MAX_SERIES) return t.skip('the catalog has no more series than the chart draws');
  await inNewTab('fifth', async (tab) => {
    await idle(8);
    assert.deepEqual(tab.state.s, ids.slice(0, MAX_SERIES));
    assert.equal(location.hash, formatRoute({ tab: 'charts', s: ids.slice(0, MAX_SERIES) }, index));
    assert.deepEqual([$('toast').hidden, text($('toast'))], [false, `Up to ${MAX_SERIES} at once: ${ids[MAX_SERIES]} was left out.`]);
    assert.equal(history.length, 1, 'the address was not replaced');
  }, `#/charts?s=${ids.join(',')}`);
  await inNewTab('backwards', async (tab) => {
    await idle(8);
    assert.deepEqual([tab.state.from, tab.state.to, location.hash, history.length], [null, null, formatRoute({ tab: 'charts', s: ids.slice(0, 1) }, index), 1]);
    assert.deepEqual([text($('toast')), $('ch-all').hidden, chartsNow(tab).m.zoom], [BACKWARDS, true, null]);
  }, `#/charts?s=${ids[0]}&from=2010-05&to=2009-01`);
});

// ---- Drag to zoom (spec §3.8) ----------------------------------------------------------------------------------------

/** A pointer as a browser describes it: a mouse by default, the primary one, its main button. */
const ptr = (type = 'mouse', id = 1) => ({ pointerId: id, pointerType: type, button: 0, isPrimary: true });
/** Where a point of the chart is drawn, near enough: the stand-in places the chart at the page's top left, one pixel a pixel. */
const near = (a, b) => Math.abs(a - b) < 0.01;
/** Every line drawn on the chart inside the plot, across and down. */
function linesInside(g, where) {
  for (const el of $('ch-plot').find((x) => x.tag === 'path' && withClass('line')(x))) for (const [op, a, b] of pathNumbers(el.attrs.d)) {
    const x = op === 'V' ? null : a, y = op === 'V' ? a : b; // H gives a place across, V one down
    if ((x !== null && !(x >= g.left - 0.5 && x <= g.right + 0.5)) || (y !== null && !(y >= g.top - 0.5 && y <= g.bottom + 0.5))) assert.fail(`${where}: a line runs outside the plot at ${op}${a}${b === null ? '' : `,${b}`}`);
    // No step drawn at the plot's edge for a period that only meets it.
    if (op === 'M' && el.attrs.d.startsWith(`M${a.toFixed(1)},${b.toFixed(1)}H${a.toFixed(1)}V`)) assert.fail(`${where}: a step of no width at ${a}`);
  }
}

test('the Charts tab, drag to zoom (spec §3.8): past 6 pixels sideways a box over every panel and the period it would zoom to, snapped to the lead series\' periods; let go, the chart is that period, in the address in place of the step it is in, every line inside the plot, "Show all" saying it, and the click after it pins nothing; a press that moves less pins; Escape, pointercancel, too short a drag and a finger moving up or down zoom nothing; a drag over the whole span leaves no keys; a double-click and "Show all" show all years again', async (t) => {
  if (!CATALOG) return t.skip('there is no charts export');
  const svg = $('ch-plot'), boxes = () => svg.find(withClass('zoombox'));
  const unpin = () => { $('ch-readout').find((el) => el.tag === 'button' && withClass('x')(el))[0]?.fire('click'); };
  try {
    setScreen(1440);
    await openCharts(page, '#/charts?s=receipts,mts.balance');
    let { m, g } = chartsNow();
    const y = (g.panels[0].frame.top + g.panels[0].frame.bottom) / 2, steps = history.length, at = browser.at;
    // Below DRAG pixels the tooltip follows the pointer, as it does without a press, and nothing is drawn over the chart.
    assert.equal(DRAG, 6);
    const x0 = g.left + (g.right - g.left) * 0.4, x1 = g.left + (g.right - g.left) * 0.75;
    svg.fire('pointerdown', { ...ptr(), clientX: x0, clientY: y });
    svg.fire('pointermove', { ...ptr(), clientX: x0 + DRAG - 1, clientY: y });
    assert.deepEqual([boxes().length, readTip()?.[0]], [0, tipAt(m, g.at(x0 + DRAG - 1)).title]);
    // Past them: a box in every panel's frame from the press to the pointer, the hairline gone, and the tooltip the period
    // it would zoom to, snapped to the lead series' periods (here a fiscal year's), at its precision.
    svg.fire('pointermove', { ...ptr(), clientX: x1, clientY: y + 40 });
    const z = zoomRange(m, g.at(x0), g.at(x1));
    assert.ok(z?.from && z.to, 'the drag would not zoom');
    assert.ok(/^\d{4}-\d{2}$/.test(z.from) && /^\d{4}-\d{2}$/.test(z.to), `${z.from}–${z.to}: not months`);
    assert.equal(boxes().length, g.panels.length);
    boxes().forEach((r, i) => assert.ok(near(Number(r.attrs.x), x0) && near(Number(r.attrs.width), x1 - x0) && near(Number(r.attrs.y), g.panels[i].frame.top) && near(Number(r.attrs.height), g.panels[i].frame.bottom - g.panels[i].frame.top), `box ${i}: ${JSON.stringify(r.attrs)}`));
    assert.deepEqual(readTip(), [`Zoom to ${z.a} – ${z.b}`]);
    assert.ok(svg.find(withClass('cross')).every((l) => l.attrs.visibility === 'hidden'), 'the hairline stayed');
    // Let go: the period zoomed to, in the address, in place of the step; the click a browser fires after it pins nothing.
    svg.fire('pointerup', { ...ptr(), clientX: x1, clientY: y });
    svg.fire('click', { clientX: x1, clientY: y });
    await idle(10);
    assert.deepEqual([page.state.from, page.state.to, history.length, browser.at], [z.from, z.to, steps, at]);
    assert.equal(location.hash, formatRoute(page.state, index));
    assert.match(location.hash, new RegExp(`[?&]from=${z.from}&to=${z.to}(&|$)`));
    assert.deepEqual([$('ch-readout').hidden, boxes().length, readTip()], [true, 0, null], 'the click after the drag pinned, or the box or the tooltip stayed');
    ({ m, g } = chartsNow());
    assert.deepEqual(m.domain, [z.x0, z.x1], 'the chart is not the periods the drag touched');
    assert.deepEqual(m.domain, [dayOf(periodBounds(z.from).start), dayOf(periodBounds(z.to).end) + 1]);
    linesInside(g, 'zoomed');
    assert.deepEqual($('ch-plot').find((el) => el.tag === 'text').map(text).sort(), g.texts.map((x) => x.text).sort());
    // "Show all": the period on show, at the end of the options, named for a screen reader.
    const all = allWords(m);
    assert.deepEqual([$('ch-all').hidden, text($('ch-all')), $('ch-all').attrs['aria-label'], $('ch-toolbar').hidden], [false, all.text, all.label, false]);
    // The next click pins, as it always did.
    svg.fire('click', { clientX: (g.left + g.right) / 2, clientY: y });
    assert.equal($('ch-readout').hidden, false, 'a click after the one a drag ends in does not pin');
    unpin();
    // A press that moves less than DRAG pixels is a click: it pins, and zooms nothing.
    svg.fire('pointerdown', { ...ptr(), clientX: x0, clientY: y });
    svg.fire('pointermove', { ...ptr(), clientX: x0 + DRAG - 1, clientY: y });
    svg.fire('pointerup', { ...ptr(), clientX: x0 + DRAG - 1, clientY: y });
    svg.fire('click', { clientX: x0 + DRAG - 1, clientY: y });
    await idle(6);
    assert.deepEqual([page.state.from, page.state.to, $('ch-readout').hidden, boxes().length], [z.from, z.to, false, 0]);
    unpin();
    // Escape, or pointercancel, in the middle of a drag: the box and its words go, nothing is zoomed, and the release pins nothing.
    for (const stop of [() => svg.fire('keydown', { key: 'Escape' }), () => svg.fire('pointercancel', ptr())]) {
      svg.fire('pointerdown', { ...ptr(), clientX: g.left + 10, clientY: y });
      svg.fire('pointermove', { ...ptr(), clientX: g.right - 10, clientY: y });
      assert.equal(boxes().length, g.panels.length);
      stop();
      assert.deepEqual([boxes().length, readTip()], [0, null], `${stop}: the box or its words stayed`);
      svg.fire('pointerup', { ...ptr(), clientX: g.right - 10, clientY: y });
      svg.fire('click', { clientX: g.right - 10, clientY: y });
      await idle(6);
      assert.deepEqual([page.state.from, page.state.to, $('ch-readout').hidden], [z.from, z.to, true], `${stop}`);
    }
    // Too short: across fewer than two of the lead series' points. The tooltip says so, and letting go changes nothing.
    const lead = m.series.find((s) => s.points.some((p) => p.inRange && p.value !== null)), p1 = lead.points.find((p) => p.inRange && p.value !== null && g.x(p.place.b1) - g.x(p.place.b0) > DRAG + 4);
    const xm = g.x((p1.place.b0 + p1.place.b1) / 2);
    svg.fire('pointerdown', { ...ptr(), clientX: xm - (DRAG + 2) / 2, clientY: y });
    svg.fire('pointermove', { ...ptr(), clientX: xm + (DRAG + 2) / 2, clientY: y });
    assert.deepEqual(readTip(), [TOO_SHORT]);
    svg.fire('pointerup', { ...ptr(), clientX: xm + (DRAG + 2) / 2, clientY: y });
    svg.fire('click', { clientX: xm + (DRAG + 2) / 2, clientY: y });
    await idle(6);
    assert.deepEqual([page.state.from, page.state.to, history.length, $('ch-readout').hidden, readTip()], [z.from, z.to, steps, true, null]);
    // A finger that moves up or down first scrolls the page: no drag, even when it then moves sideways; one moving sideways zooms.
    svg.fire('pointerdown', { ...ptr('touch', 2), clientX: x0, clientY: y });
    svg.fire('pointermove', { ...ptr('touch', 2), clientX: x0 + 2, clientY: y + 40 });
    svg.fire('pointermove', { ...ptr('touch', 2), clientX: x1, clientY: y + 60 });
    assert.equal(boxes().length, 0, 'a finger moving up the page started a drag');
    svg.fire('pointerup', { ...ptr('touch', 2), clientX: x1, clientY: y + 60 });
    await idle(6);
    assert.deepEqual([page.state.from, page.state.to], [z.from, z.to]);
    const tx0 = g.left + 20, tx1 = g.left + (g.right - g.left) * 0.5, tz = zoomRange(m, g.at(tx0), g.at(tx1));
    svg.fire('pointerdown', { ...ptr('touch', 3), clientX: tx0, clientY: y });
    svg.fire('pointermove', { ...ptr('touch', 3), clientX: tx1, clientY: y + 3 });
    assert.equal(boxes().length, g.panels.length, 'a finger moving sideways did not drag');
    svg.fire('pointerup', { ...ptr('touch', 3), clientX: tx1, clientY: y + 3 });
    await idle(10);
    assert.deepEqual([page.state.from, page.state.to], [tz.from, tz.to]);
    // A press outside every panel's frame (the years under the chart, a margin) is no drag.
    ({ m, g } = chartsNow());
    svg.fire('pointerdown', { ...ptr(), clientX: (g.left + g.right) / 2, clientY: g.bottom + 12 });
    svg.fire('pointermove', { ...ptr(), clientX: g.right - 4, clientY: g.bottom + 12 });
    assert.equal(boxes().length, 0, 'a press under the chart started a drag');
    svg.fire('pointerup', { ...ptr(), clientX: g.right - 4, clientY: g.bottom + 12 });
    // A double-click: all years, and the values pinned let go.
    svg.fire('pointerdown', { ...ptr(), clientX: (g.left + g.right) / 2, clientY: y });
    svg.fire('pointerup', { ...ptr(), clientX: (g.left + g.right) / 2, clientY: y });
    svg.fire('click', { clientX: (g.left + g.right) / 2, clientY: y });
    assert.equal($('ch-readout').hidden, false);
    svg.fire('dblclick', { clientX: (g.left + g.right) / 2, clientY: y });
    await idle(10);
    assert.deepEqual([page.state.from, page.state.to, $('ch-readout').hidden, $('ch-all').hidden, history.length], [null, null, true, true, steps]);
    assert.doesNotMatch(location.hash, /[?&](from|to)=/);
    // A drag over the whole span is all years: no keys.
    ({ m, g } = chartsNow());
    svg.fire('pointerdown', { ...ptr(), clientX: g.left + 0.5, clientY: y });
    svg.fire('pointermove', { ...ptr(), clientX: g.right - 0.5, clientY: y });
    svg.fire('pointerup', { ...ptr(), clientX: g.right - 0.5, clientY: y });
    svg.fire('click', { clientX: g.right - 0.5, clientY: y });
    await idle(10);
    assert.deepEqual([page.state.from, page.state.to, zoomRange(m, g.at(g.left + 0.5), g.at(g.right - 0.5)).from], [null, null, null]);
    assert.doesNotMatch(location.hash, /[?&](from|to)=/);
    // "Show all": zoomed again, a press shows all years, in the same step, and it goes.
    svg.fire('pointerdown', { ...ptr(), clientX: x0, clientY: y });
    svg.fire('pointermove', { ...ptr(), clientX: x1, clientY: y });
    svg.fire('pointerup', { ...ptr(), clientX: x1, clientY: y });
    svg.fire('click', { clientX: x1, clientY: y });
    await idle(10);
    assert.equal($('ch-all').hidden, false);
    $('ch-all').fire('click');
    await idle(10);
    assert.deepEqual([page.state.from, page.state.to, $('ch-all').hidden, history.length], [null, null, true, steps]);
    // On a phone "Show all" is the period and ×.
    setScreen(390);
    await openCharts(page, `#/charts?s=receipts&from=${z.from}&to=${z.to}`);
    assert.deepEqual([$('ch-all').hidden, text($('ch-all'))], [false, allWords(chartsNow().m, true).text]);
    assert.match(text($('ch-all')), /^.+–.+ ×$/);
  } finally { setScreen(1440); Object.assign(page.state, { s: null, from: null, to: null, cbo: null, show: 'dollars' }); await show({ fy: defaultYear }); }
});

test('the Charts tab, zoom from the keyboard (spec §3.8): + and = halve the period on show around the keyboard\'s point, − doubles it, 0 shows all years, each in place of the step it is in; the chart says so to a screen reader; values pinned outside the period are let go; a view that keeps its zoom in the tab (not the address) keeps it until its series change', async (t) => {
  if (!CATALOG) return t.skip('there is no charts export');
  const svg = $('ch-plot');
  try {
    setScreen(1440);
    await openCharts(page, '#/charts?s=mts.balance');
    const steps = history.length;
    // Named for a screen reader: the keys, in its name and as its shortcuts.
    assert.equal(svg.attrs['aria-keyshortcuts'], '+ - 0');
    assert.match(svg.attrs['aria-label'], /, plus and minus zoom, 0 shows all$/);
    svg.fire('focus');
    let { m } = chartsNow();
    const keyAt = () => page.chartsState.at;
    // + : half the period, around the keyboard's point (the newest month, where the keyboard starts).
    for (const [key, by] of [['+', 0.5], ['=', 0.5], ['-', 2]]) {
      const z = zoomStep(m, keyAt(), by);
      svg.fire('keydown', { key });
      await idle(10);
      assert.deepEqual([page.state.from, page.state.to, history.length], [z.from, z.to, steps], key);
      ({ m } = chartsNow());
      assert.ok(m.domain[0] <= keyAt() && keyAt() <= m.domain[1], `${key}: the keyboard's point left the chart`);
      // A series with nothing else to choose: the row of options is there for "Show all" alone.
      assert.deepEqual([$('ch-toolbar').hidden, $('ch-show').hidden, $('ch-cbo-box').hidden, $('ch-all').hidden, text($('ch-all'))], [false, true, true, false, allWords(m).text], key);
    }
    // Values pinned at a moment the chart then leaves are let go, and do not come back with all years.
    const { g } = chartsNow(), y = (g.panels[0].frame.top + g.panels[0].frame.bottom) / 2;
    svg.fire('pointerdown', { ...ptr(), clientX: g.left + 2, clientY: y });
    svg.fire('pointerup', { ...ptr(), clientX: g.left + 2, clientY: y });
    svg.fire('click', { clientX: g.left + 2, clientY: y });
    assert.equal($('ch-readout').hidden, false);
    const away = zoomRange(m, g.at(g.left + (g.right - g.left) * 0.6), g.at(g.right - 1));
    page.go({ from: away.from, to: away.to });
    await idle(10);
    assert.deepEqual([page.chartsState.pinned, $('ch-readout').hidden], [null, true]);
    // So is the keyboard's point, once a zoom leaves it out: on the chart again, the keyboard starts at the newest point in view.
    ({ m } = chartsNow());
    const g2 = chartsNow().g, early = zoomRange(m, g2.at(g2.left + 1), g2.at(g2.left + (g2.right - g2.left) * 0.4));
    assert.ok(keyAt() > dayOf(periodBounds(early.to).end) + 1, 'the keyboard\'s point is not after the period');
    page.go({ from: early.from, to: early.to });
    await idle(10);
    assert.equal(page.chartsState.at, null);
    ({ m } = chartsNow());
    svg.fire('focus');
    const lead2 = m.series[0].points.filter((p) => p.inRange && p.value !== null);
    assert.equal(Number(svg.attrs['aria-valuenow']), Math.round(lead2.at(-1).place.x));
    svg.fire('keydown', { key: '0' });
    await idle(10);
    assert.deepEqual([page.state.from, page.state.to, $('ch-readout').hidden, history.length], [null, null, true, steps]);
    // − from all years stays there.
    svg.fire('keydown', { key: '-' });
    await idle(10);
    assert.deepEqual([page.state.from, page.state.to], [null, null]);
    // With Ctrl, Cmd or Alt the keys are the browser's own page zoom: left to it.
    for (const mod of ['ctrlKey', 'metaKey', 'altKey']) for (const key of ['+', '=', '-', '0']) {
      let stopped = false;
      svg.fire('keydown', { key, [mod]: true, preventDefault() { stopped = true; } });
      await idle(6);
      assert.deepEqual([page.state.from, page.state.to, stopped], [null, null, false], `${mod} ${key}`);
    }
    // A view that keeps its zoom in the tab, not the address (Year by year, and By president to come, set `by`): a drag
    // keeps the period in the store, in the view's own units across, the address unchanged; drawn again it stays; a
    // double-click lets it go, and so does a change of series or of view.
    try {
      page.state.by = 'year';
      await page.render(); await idle(10);
      ({ m } = chartsNow());
      const gg = chartsNow().g, hash = location.hash, z = zoomRange(m, gg.at(gg.left + 100), gg.at(gg.left + 400));
      const drag = async () => { svg.fire('pointerdown', { ...ptr(), clientX: gg.left + 100, clientY: y }); svg.fire('pointermove', { ...ptr(), clientX: gg.left + 400, clientY: y }); svg.fire('pointerup', { ...ptr(), clientX: gg.left + 400, clientY: y }); svg.fire('click', { clientX: gg.left + 400, clientY: y }); await idle(10); };
      await drag();
      assert.deepEqual([location.hash, page.state.from, page.state.to, page.chartsState.zoom, history.length], [hash, null, null, [z.x0, z.x1], steps]);
      await page.render(); await idle(10);
      assert.deepEqual(page.chartsState.zoom, [z.x0, z.x1], 'drawn again, the zoom was let go');
      svg.fire('dblclick');
      await idle(6);
      assert.equal(page.chartsState.zoom, null);
      await drag();
      await page.go({ s: ['mts.balance', 'receipts'] });
      await idle(10);
      assert.equal(page.chartsState.zoom, null, 'a change of series kept the zoom');
      await page.go({ s: ['mts.balance'] }); await idle(10);
      await drag();
      assert.deepEqual(page.chartsState.zoom, [z.x0, z.x1]);
      page.state.by = 'time';
      await page.render(); await idle(10);
      // (The address names the view, and no period: Over time is all years again.)
      assert.deepEqual([page.chartsState.zoom, location.hash], [null, hash.replace(/&by=year(?=&|$)/, '')], 'a change of view kept the zoom');
    } finally { page.state.by = 'time'; }
  } finally { Object.assign(page.state, { s: null, from: null, to: null, cbo: null, show: 'dollars' }); await show({ fy: defaultYear }); }
});

test('the Charts tab zoomed by an address: years as the old range selector wrote them open as a zoom with "Show all"; a period wholly outside the data opens on all years and says so; zoomed into CBO\'s band, the band\'s words and its tag are drawn; the fiscal year in progress keeps its tag; money keeps zero; three weeks of a daily series are marked by day', async (t) => {
  if (!CATALOG) return t.skip('there is no charts export');
  const tagsNow = () => $('ch-tags').children.filter(withClass('tag')).map((b) => [b.attrs['data-rule'], b.children.filter((c) => c instanceof Text).map(text).join('')]);
  // An old link: from 1 January of its year, "Show all" saying the period, nothing said in the toast.
  await inNewTab('oldyears', async (tab) => {
    await idle(10);
    const { m } = chartsNow(tab);
    assert.deepEqual([tab.state.s, tab.state.from, tab.state.to, m.domain[0], location.hash], [['receipts', 'outlays'], '1940', null, Math.max(m.span[0], dayOf('1940-01-01')), '#/charts?s=receipts,outlays&from=1940']);
    assert.deepEqual([$('ch-all').hidden, text($('ch-all')), $('toast').hidden], [false, allWords(m).text, true]);
    assert.match(text($('ch-all')), /^1940 – \d{4} · Show all$/);
  }, '#/charts?s=receipts,outlays&from=1940');
  // Wholly outside the data, after it or before it: all years, the address without the period, the toast says why.
  const receipts = CATALOG.series.find((d) => d.id === 'receipts'), after = Number(periodBounds(receipts.last).end.slice(0, 4)) + 30, before = Number(periodBounds(receipts.first).start.slice(0, 4)) - 5;
  for (const [name, q] of [['outsideafter', `from=${after}`], ['outsidebefore', `from=${before - 10}-03&to=${before}`]]) {
    await inNewTab(name, async (tab) => {
      await idle(10);
      assert.deepEqual([tab.state.from, tab.state.to, location.hash, text($('toast')), $('ch-all').hidden, history.length], [null, null, '#/charts?s=receipts', OUTSIDE, true, 1], q);
      assert.deepEqual(chartsNow(tab).m.domain, chartsNow(tab).m.span, q);
    }, `#/charts?s=receipts&${q}`);
  }
  try {
    setScreen(1440);
    // The default chart zoomed into CBO's band: the band's words over its panel, at its left, and CBO's tag.
    await openCharts(page, '#/charts?s=debt.public_budget');
    let { m } = chartsNow();
    assert.ok(m.band, 'the default chart has no CBO band');
    const inside = [isoOf(m.band.x + 500).slice(0, 7), isoOf(m.span[1] - 400).slice(0, 7)];
    await openCharts(page, `#/charts?s=debt.public_budget&from=${inside[0]}&to=${inside[1]}`);
    let g;
    ({ m, g } = chartsNow());
    assert.ok(m.domain[0] > m.band.x, 'the zoom is not inside the band');
    const words = g.panels[0].seams.find((x) => x.band);
    assert.ok(words?.right && $('ch-plot').find((el) => el.tag === 'text' && text(el) === words.right).length === 1, 'the band\'s words are not drawn');
    assert.ok($('ch-plot').find((el) => el.tag === 'rect' && withClass('band')(el)).every((r) => Number(r.attrs.x) >= g.left - 0.5), 'the band runs left of the plot');
    // It began before the period: no hairline where the plot starts, as if it began there.
    assert.deepEqual($('ch-plot').find((el) => el.tag === 'line' && withClass('seam')(el) && Number(el.attrs.x1) <= g.left + 0.5), [], 'a hairline at the plot\'s left edge');
    assert.ok(tagsNow().some(([rule, w]) => rule === 'projection' && w === 'CBO projection · not money spent'), JSON.stringify(tagsNow()));
    assert.deepEqual($('ch-plot').find((el) => el.tag === 'text').map(text).sort(), g.texts.map((x) => x.text).sort());
    linesInside(g, 'in the band');
    // A fiscal-year flow zoomed: the year in progress keeps its tag, and money keeps zero.
    await openCharts(page, '#/charts?s=receipts');
    const late = tagsNow().filter(([rule]) => rule === 'late');
    await openCharts(page, '#/charts?s=receipts&from=1990-01&to=2008-12');
    ({ m, g } = chartsNow());
    assert.deepEqual(tagsNow().filter(([rule]) => rule === 'late'), late);
    assert.equal(g.panels[0].ticks[0].value, 0, 'the money axis lost zero');
    // Before CBO's years nothing of CBO's is drawn: no band, no dashed key in the legend, no CBO pill in the sources line.
    assert.deepEqual([m.band, text($('ch-legend')).includes('CBO projection'), (await sourcesOn('charts')).some(([k]) => k === 'CBO')], [null, false, false]);
    await openCharts(page, '#/charts?s=receipts');
    assert.deepEqual([text($('ch-legend')).includes('CBO projection'), (await sourcesOn('charts')).some(([k]) => k === 'CBO')], [true, true]);
    assert.ok(m.series[0].points.filter((p) => p.inRange && p.value !== null).every((p) => p.value > 0));
    // Three weeks of a daily series: marked by day along the bottom.
    const yields = CATALOG.series.find((d) => d.frequency === 'day' && d.parts.length > 1);
    if (yields) {
      const to = yields.last, from = isoOf(dayOf(to) - 20);
      await openCharts(page, `#/charts?s=${yields.id}&from=${from}&to=${to}`);
      ({ m, g } = chartsNow());
      assert.deepEqual([page.state.from, page.state.to], [from, to]);
      const marks = $('ch-plot').find((el) => el.tag === 'text' && withClass('year')(el)).map(text);
      assert.ok(marks.length >= 2 && marks.every((x) => /^[A-Z][a-z]{2} \d{1,2}$/.test(x)), JSON.stringify(marks));
      assert.deepEqual(marks, g.xticks.map((x) => x.text));
      // Only the decade part the three weeks are in was needed.
      assert.equal(page.chartsState.files.get(yields.id).key, partsFor(yields, from, to).map((p) => p.file).join('|'));
      assert.ok(partsFor(yields, from, to).length < yields.parts.length);
    }
  } finally { setScreen(1440); Object.assign(page.state, { s: null, from: null, to: null, cbo: null, show: 'dollars' }); await show({ fy: defaultYear }); }
});

test('the Charts tab after "Show amounts as" was changed on another tab: shown again, it is drawn in the new way, its own select showing it, and so is an address that names it', async (t) => {
  if (!CATALOG) return t.skip('there is no charts export');
  const others = MODES.filter((m) => m !== 'dollars' && page.persp.on[m]);
  if (!others.length) return t.skip('no way of showing amounts but dollars converts anything');
  const units = () => $('ch-plot').find(withClass('unit')).map(text);
  const pressed = () => [$('ch-show').value];
  try {
    for (const mode of others) {
      await show({ fy: defaultYear });
      await openCharts(page, '#/charts?s=receipts,outlays');
      const before = units();
      assert.deepEqual(pressed(), ['dollars']);
      // On Overview, its switch: then back to Charts.
      await choose('overview');
      switches.find((b) => b.dataset.show === mode).fire('click');
      await idle();
      assert.equal(page.state.show, mode);
      await choose('charts');
      const { g } = chartsNow();
      assert.equal(page.state.show, mode);
      assert.notDeepEqual(units(), before, `${mode}: the panels' units are still those of dollars`);
      assert.deepEqual($('ch-plot').find((el) => el.tag === 'text').map(text).sort(), g.texts.map((x) => x.text).sort(), mode);
      assert.deepEqual(pressed(), [mode], `${mode}: the Charts tab's select`);
      assert.match(location.hash, new RegExp(`[?&]show=${mode}(&|$)`));
    }
  } finally { Object.assign(page.state, { s: null, from: null, to: null, cbo: null, show: 'dollars' }); await show({ fy: defaultYear }); }
});

test('the Charts tab on a made-up catalog: a chip reads "Loading…" until its file arrives and nothing can be downloaded until something is drawn, a file that cannot be loaded says so with a way to ask again while the others draw, a series the catalog does not have is dropped and said once, and no series at all says what to do', async () => {
  const base = 'made-up/charts-s6', files = index.files;
  const def = (id, over = {}) => ({ id, title: `Made-up ${id}`, short: `Made ${id}`, category: 'budget', group: null, origin: 'publisher', publisher: 'Made-up Publisher', publisher_short: 'BLS', program: 'x', compilers: [{ name: 'x', publisher_short: 'BLS', from: null, to: null }], code: null, fred_id: null, measure: 'Made up.', frequency: 'month', kind: 'rate', unit: { key: 'percent', label: 'Percent', published_as: 'percent', scale: 1, base: null, adjustment: null, decimals: 1 }, axis: 'percent:of_labor_force', zero: true, crosses_zero: false, sign: 1, transforms: ['published'], converts: [], projection: null, calc: null, revision: { rule: 'not_revised', words: 'x' }, first: '2020-01', last: '2020-12', count: 12, latest: null, in_progress: null, updated: '2026-01-01', parts: [{ from: '2020-01', to: '2020-12', file: `${base}/${id}.json` }], info: { what: 'Made up.', why: 'x', facts: [], not_the_same_as: [] }, ...over });
  const months = Array.from({ length: 12 }, (_, i) => `2020-${String(i + 1).padStart(2, '0')}`);
  const series = (id) => ({ id, schema: 1, period_format: 'month', periods: months, values: months.map((x, i) => 4 + i / 10), texts: months.map((x, i) => (4 + i / 10).toFixed(1)), refs: months.map(() => 0), marks: {}, restated: {}, inputs: {}, sources: [{ source: 'made', publisher: 'Made-up Publisher', title: 'Made-up', table: null, line: null, row: null, column: null, code: 'X', date: null, request: { method: 'POST', url: 'https://example.invalid/api', body: { seriesid: ['X'] } }, page: 'https://example.invalid/x', raw_path: 'data/raw/made/x.json', figure: null, cell: null, published_as: 'percent', scale: 1 }], seams: [] });
  const catalog = { schema: 1, data_changed_at: '2026-01-01T00:00:00Z', categories: [{ key: 'budget', label: 'x', info: 'x', groups: [] }], series: [def('a'), def('b'), def('c', { converts: ['share'] })], default: { series: ['a'], cbo: false } };
  fakes.set(`${base}/catalog.json`, catalog);
  fakes.set(`${base}/a.json`, series('a'));
  fakes.set(`${base}/c.json`, series('c'));
  try {
    index.files = { ...files, charts: `${base}/catalog.json` };
    await inNewTab('chartsmadeup', async (tab) => {
      await tab.render();
      // a arrives late; b is not there at all; "zz" is not in the catalog.
      delays.set(`${base}/a.json`, 40);
      history.go('#/charts?s=a,b,zz');
      await idle(3);
      const chips = () => $('ch-chips').children.map((c) => text(c.find(withClass('nm'))[0]));
      assert.ok(chips().includes('Made a · Loading…'), `the chips read ${JSON.stringify(chips())}`);
      // Nothing is drawn yet: nothing to download, and no table.
      assert.deepEqual([$('ch-csv').disabled, $('ch-table').hidden, $('ch-table-link').hidden], [true, true, true]);
      await sleep(80); await idle(8);
      delays.delete(`${base}/a.json`);
      assert.deepEqual(chips(), ['Made a', 'Could not load Made b']);
      assert.deepEqual(tab.state.s, ['a', 'b'], 'the series not in the catalog is still in the state');
      assert.equal(text($('toast')), 'Part of this link is not in the data: zz.');
      assert.ok($('ch-plot').find((el) => el.attrs['data-series'] === 'a').length > 0, 'a is not drawn');
      assert.deepEqual([$('ch-csv').disabled, $('ch-table').hidden, $('ch-table-link').hidden], [false, false, false]);
      // Asked again once its file is there, b draws.
      fakes.set(`${base}/b.json`, series('b'));
      $('ch-chips').children[1].find(withClass('retry'))[0].fire('click');
      await idle(10);
      assert.deepEqual(chips(), ['Made a', 'Made b']);
      assert.ok($('ch-plot').find((el) => el.attrs['data-series'] === 'b').length > 0, 'b is not drawn after Retry');
      // Remove both: nothing chosen, the address says so, and the tab says what to do, with no preset: from the list beside
      // it, or on a narrower screen with "+ Data".
      for (let i = 0; i < 2; i++) { $('ch-chips').children[0].find((el) => el.tag === 'button' && withClass('x')(el))[0].fire('click'); await idle(6); }
      assert.deepEqual([tab.state.s, location.hash.includes('s=&') || location.hash.endsWith('s=')], [[], true]);
      // An SVG element has no `hidden` property in a browser: the attribute hides it.
      assert.deepEqual([$('ch-empty').hidden, $('ch-plot').hidden, 'hidden' in $('ch-plot').attrs, 'hidden' in $('ch-toolbar').attrs, $('ch-csv').disabled, $('ch-table').hidden], [false, true, true, true, true, true]);
      assert.deepEqual([text($('ch-empty')), $('ch-empty').find(tag('button')).length], ['Pick up to 4 series from the list.', 0]);
      setScreen(1099);
      await tab.render(); await idle(6);
      assert.deepEqual([text($('ch-empty')), $('ch-empty').find(tag('button')).length], ['Pick up to 4 series: press + Data.', 0]);
      setScreen(1440);
      // "Show amounts as" is shown while a series chosen converts, and a way that converts none of them cannot be chosen
      // (c converts only to a share of GDP).
      history.go('#/charts?s=a');
      await idle(10);
      assert.equal($('ch-show').hidden, true);
      history.go('#/charts?s=a,c');
      await idle(10);
      const on = tab.persp.on;
      assert.deepEqual([$('ch-show').hidden, $('ch-show').children.map((o) => [o.attrs.value, 'disabled' in o.attrs])], [false, [['dollars', false], ['share', !on.share], ['real', true], ['per_person', true]]]);
      // A catalog written before `views` offers Over time only: no view control, and Year by year asked for is not in the data, and said.
      assert.equal($('ch-views').hidden, true);
      history.go('#/charts?s=a&by=year');
      await idle(10);
      assert.deepEqual([tab.state.by, $('ch-views').hidden, $('ch-lines').hidden, text($('toast'))], ['time', true, true, 'Part of this link is not in the data: by=year.']);
      assert.doesNotMatch(location.hash, /by=/);
    }, '#/overview');
  } finally { setScreen(1440); index.files = files; for (const k of ['catalog', 'a', 'b', 'c']) fakes.delete(`${base}/${k}.json`); delays.delete(`${base}/a.json`); }
});

test('the Charts tab: drawn only while shown; another tab and another year draw nothing of it and ask for nothing under charts/; arriving again draws it only when what it shows has changed', async (t) => {
  if (!CATALOG) return t.skip('there is no charts export');
  try {
    await openCharts(page, '#/charts?s=receipts');
    const drawn = page.chartsState.model;
    assert.ok(drawn && page.chartsState.drawn);
    const asked = requested.filter((u) => u.includes('/charts/')).length;
    await choose('overview');
    $('year').fire('change', { target: { value: String(years.find((fy) => fy !== page.state.fy)) } });
    await idle(6);
    assert.equal(page.chartsState.model, drawn, 'the chart was drawn again while not shown');
    assert.equal(requested.filter((u) => u.includes('/charts/')).length, asked);
    await choose('charts');
    assert.equal(page.chartsState.model, drawn, 'arriving again with nothing changed drew it again');
    setScreen(390);
    await choose('overview'); await choose('charts');
    assert.notEqual(page.chartsState.model, drawn, 'a narrower window did not draw it again');
  } finally { setScreen(1440); Object.assign(page.state, { s: null }); await show({ fy: defaultYear }); }
});

test('every ⓘ and tag on the Charts tab: closed as drawn, pointing at a note on the page that is hidden and has words; a press opens it, Escape closes it and gives the focus back; each tag keeps its rule; and no sentence in view runs past 25 words', async (t) => {
  if (!CATALOG) return t.skip('there is no charts export');
  const problems = [];
  try {
    // Over time, and Year by year (spec §4): the default chart it does not suit, running totals with the year in progress,
    // the change since the end of the year before, and both axes chosen together with another way of showing amounts.
    for (const hash of ['#/charts', '#/charts?s=receipts,unemployment&show=share&cbo=1', '#/charts?s=cpi_u,payrolls', '#/charts?s=debt.total,fed_holdings&show=real', '#/charts?s=yield_10y,mts.balance,debt.public_budget,payrolls',
      '#/charts?by=year', '#/charts?s=mts.balance&by=year', '#/charts?s=cpi_u,unemployment,yield_10y&by=year', '#/charts?s=mts.receipts,cpi_u,debt.public_budget&by=year&show=share',
      // Over time's options (spec §4.2, §4.3, §4.4): 12-month totals beside a fiscal year's amounts; a log scale beside a
      // rate, and beside a share of GDP; who held office over the default chart, over years before 1933, and zoomed in.
      '#/charts?s=mts.receipts,mts.balance,receipts&sum=12', '#/charts?log=1', '#/charts?s=debt.public_budget,yield_10y,mts.receipts&log=1&sum=12', '#/charts?s=debt.public_budget,payrolls&show=share&log=1',
      ...(fileOf(index, 'terms') ? ['#/charts?gov=1', '#/charts?s=debt.total,unemployment&gov=1&log=1', '#/charts?s=receipts&from=2019&to=2022&gov=1',
        // By president (spec §4.5): the default chart it does not suit, a count beside a rate, prices beside output by quarter and a series it does not suit, in another way of showing amounts.
        '#/charts?by=president', '#/charts?s=payrolls,unemployment&by=president', '#/charts?s=cpi_u,gdp_real,m2,receipts&by=president&show=share'] : [])]) {
      await openCharts(page, hash);
      for (const { b, note } of triggers('charts')) {
        const what = `${hash}: “${b.attrs['aria-label']}”`;
        if (b.attrs['aria-expanded'] !== 'false') problems.push(`${what} is drawn open`);
        if (!note || !note.hidden || !text(note).trim()) { problems.push(`${what}: its note is missing, open or empty`); continue; }
        b.fire('click');
        if (note.hidden) problems.push(`${what}: a press does not open its note`);
        document.activeElement = null;
        note.fire('keydown', { key: 'Escape' });
        if (!note.hidden || document.activeElement !== b) problems.push(`${what}: Escape does not close it and give it the focus`);
        if (withClass('tag')(b)) { const bad = checkTag({ rule: b.attrs['data-rule'], words: b.children.filter((c) => c instanceof Text).map(text).join(''), names: b.attrs['data-names']?.split('|') ?? [], body: [text(note)] }); if (bad) problems.push(`${hash}: ${bad}`); }
        // A tag's note is in view once opened (S9): none of its sentences past 25 words either.
        if (withClass('tag')(b)) for (const sentence of overlong(text(note))) problems.push(`${what}: its note has a sentence past 25 words: “${sentence}”`);
      }
      for (const run of panelNodes('charts').filter((el) => !(el instanceof Text) && !el.parent).flatMap(visibleRuns)) for (const sentence of run.split(/(?<=[.!?])\s+/)) { const n = sentence.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length; if (n > 25) problems.push(`${hash}: ${n} words in view: “${sentence}”`); }
    }
  } finally { Object.assign(page.state, { s: null, show: 'dollars', cbo: null, by: 'time', sum: null, log: null, gov: null }); await show({ fy: defaultYear }); }
  none(problems, 'the ⓘ and tags of Charts');
});

test('the Charts tab, Year by year (spec §4.0, §4.1): the view a press in place of the step the address is in, kept in it, the zoom let go; the default chart says what the view needs, offers series to add and says why its own is not drawn; "Add" draws the lines, the year in progress and the one before pressed; the lines, words, chips and tags are the model\'s at 390 and 1440 pixels; a fifth mark is refused and said, and a change of series lets the marks go; the table, the CSV and the values pinned follow the view; Over time again', async (t) => {
  if (!CATALOG) return t.skip('there is no charts export');
  const offered = (id) => CATALOG.series.some((d) => d.id === id && d.views?.years);
  if (!offered('mts.balance')) return t.skip('the catalog offers no monthly budget series by year');
  const made = [], blob = globalThis.Blob, url = URL.createObjectURL;
  const first = defaultChart(CATALOG), views = () => $('ch-views').children, chips = () => $('ch-lines').find(withClass('ch-line'));
  const tagWords = () => $('ch-tags').children.filter(withClass('tag')).map((b) => b.children.filter((c) => c instanceof Text).map(text).join(''));
  const short = (id) => CATALOG.series.find((d) => d.id === id).short;
  try {
    globalThis.Blob = class { constructor(parts, opts) { this.parts = parts; this.type = opts?.type; } };
    URL.createObjectURL = (b) => { made.push(b); return `blob:made-${made.length}`; };
    setScreen(1440);
    // The default chart, zoomed by an address. The view: Over time pressed; on a phone shorter words, the long ones its name.
    await openCharts(page, '#/charts?from=2010');
    const steps = history.length;
    // (By president is offered too while index.json names terms.json and the catalog has a series with `views.president`.)
    const byPresident = Boolean(fileOf(index, 'terms')) && CATALOG.series.some((d) => d.views?.president);
    assert.deepEqual(views().map((b) => [b.attrs['data-by'], text(b), b.attrs['aria-pressed'], b.attrs['aria-label']]), [['time', 'Over time', 'true', 'Over time'], ['year', 'Year by year', 'false', 'Year by year'], ...(byPresident ? [['president', 'By president', 'false', 'By president']] : [])]);
    views()[1].fire('click');
    await idle(10);
    assert.deepEqual([page.state.by, page.state.from, page.state.to, history.length], ['year', null, null, steps], 'Year by year is a new step, or kept the zoom');
    assert.equal(location.hash, formatRoute(page.state, index));
    assert.match(location.hash, /[?&]by=year(&|$)/);
    assert.deepEqual(views().map((b) => b.attrs['aria-pressed']), ['false', 'true', ...(byPresident ? ['false'] : [])]);
    // None of the default chart's series suits the view: what it needs in the plot's place, the series to add, and why each is not drawn.
    assert.deepEqual([$('ch-empty').hidden, 'hidden' in $('ch-plot').attrs, $('ch-lines').hidden, $('ch-tags').hidden, $('ch-csv').disabled, $('ch-table').hidden], [false, true, true, false, true, true]);
    assert.equal(text($('ch-empty').children[0]), YEARS_NEED);
    const adds = $('ch-empty').find((el) => 'data-suggest' in el.attrs);
    assert.deepEqual(adds.map((b) => [b.attrs['data-suggest'], text(b), 'disabled' in b.attrs]), ['mts.balance', 'cpi_u'].filter(offered).map((id) => [id, `Add ${short(id)}`, false]));
    assert.deepEqual(tagWords(), first.s.map((id) => `${short(id)}: not drawn by year`));
    // "Add Monthly surplus/deficit": to the first free slot, in place of the step the address is in; its lines drawn.
    adds[0].fire('click');
    await idle(10);
    assert.deepEqual([page.state.s, page.state.by, history.length], [[...first.s, 'mts.balance'], 'year', steps]);
    for (const width of [390, 1440]) {
      setScreen(width);
      await page.render(); await idle(8);
      const { m, g } = chartsNow(), where = `at ${width}`;
      assert.deepEqual([$('ch-empty').hidden, 'hidden' in $('ch-plot').attrs, $('ch-lines').hidden], [true, false, false], where);
      assert.deepEqual(views().map(text), [...(width < 760 ? ['Time', 'Years'] : ['Over time', 'Year by year']), ...(byPresident ? [width < 760 ? 'Presidents' : 'By president'] : [])], where);
      const paths = $('ch-plot').find((el) => el.tag === 'path' && withClass('line')(el));
      assert.deepEqual(paths.map((el) => [el.attrs.d, el.attrs['data-line'], el.attrs.stroke, Number(el.attrs['stroke-width'])]), g.panels.flatMap((pn) => pn.lines.filter((l) => l.d).map((l) => [l.d, l.line, l.color, l.width])), where);
      for (const el of paths) for (const [, x, y] of pathNumbers(el.attrs.d)) if (!(x >= g.left - 0.5 && x <= g.right + 0.5) || (y !== null && !(y >= g.top - 0.5 && y <= g.bottom + 0.5))) assert.fail(`${where}: a line runs outside the plot at ${x},${y}`);
      assert.deepEqual($('ch-plot').find((el) => el.tag === 'text').map(text).sort(), g.texts.map((x) => x.text).sort(), where);
      // The chips: a line each, newest first, the year in progress and the one before pressed.
      assert.deepEqual(chips().map((b) => [b.attrs['data-line'], text(b), b.attrs['aria-pressed']]), m.lines.map((l) => [l.key, l.label, String(l.pressed)]), where);
      assert.deepEqual(m.pressed, m.lines.slice(0, 2).map((l) => l.key), where);
      assert.match(m.lines[0].label, /^FY\d{4}( so far)?$/);
      assert.deepEqual(tagWords(), m.tags.map((x) => x.words), where);
      assert.ok(m.tags.some((x) => x.rule === 'timing') && m.tags.some((x) => x.words === `${short(first.s[0])}: not drawn by year`), where);
      for (const b of $('ch-tags').children.filter(withClass('tag'))) assert.equal(checkTag({ rule: b.attrs['data-rule'], words: b.children.filter((c) => c instanceof Text).map(text).join(''), names: b.attrs['data-names']?.split('|') ?? [], body: [text($('ch-tags').find((n) => n.attrs.id === b.attrs['aria-controls'])[0])] }), '', where);
      for (const bad of slips($('ch-plot'))) assert.fail(`${where}: the chart prints “${bad}”`);
      // No "Show amounts as" and no CBO projection in this view.
      assert.deepEqual([$('ch-show').hidden, $('ch-cbo-box').hidden], [true, true], where);
    }
    // Marks: up to four pressed; a fifth refused and said; a marked line in the page's colour.
    const pressed = () => chips().filter((b) => b.attrs['aria-pressed'] === 'true').map((b) => b.attrs['data-line']);
    const keys = chips().map((b) => b.attrs['data-line']);
    chips()[2].fire('click'); await idle(4);
    chips()[3].fire('click'); await idle(4);
    assert.deepEqual(pressed(), keys.slice(0, 4));
    chips()[4].fire('click'); await idle(4);
    assert.deepEqual([text($('toast')), pressed(), page.chartsState.marks], [MARKS_FULL, keys.slice(0, MARKS), keys.slice(0, MARKS)]);
    assert.ok($('ch-plot').find((el) => el.tag === 'path' && el.attrs['data-line'] === keys[2]).every((el) => el.attrs.stroke === 'var(--fg)'));
    chips()[0].fire('click'); await idle(4);
    assert.deepEqual(pressed(), [keys[1], keys[2], keys[3]]);
    assert.equal(location.hash, formatRoute(page.state, index), 'a mark changed the address');
    // The table and the CSV follow the view.
    let { m } = chartsNow();
    const tb = tableOf(m);
    assert.deepEqual([text($('ch-table').find(tag('caption'))[0]), $('ch-table').find(tag('thead'))[0].find(tag('th')).map(text)], [tb.caption, tb.head]);
    assert.deepEqual($('ch-table').find(tag('tbody'))[0].children.map((r) => r.children.map(text)), tb.rows.map((r) => [r.period, ...r.cells]));
    $('ch-csv').fire('click');
    const a = document.body.children.findLast((el) => el.tag === 'a');
    assert.deepEqual([made.at(-1).parts.join(''), a.attrs.download], [csvOf(m), csvName(m)]);
    assert.match(a.attrs.download, /^opengov-year-mts\.balance-\d{4}-\d{4}\.csv$/);
    // A click pins every year's running total there; each opens its pop-up, which lists the months it adds up.
    const { g } = chartsNow(), y = (g.panels[0].frame.top + g.panels[0].frame.bottom) / 2, x = g.x(6.2);
    $('ch-plot').fire('click', { clientX: x, clientY: y });
    await idle(4);
    const tp = tipAt(m, g.at(x));
    assert.deepEqual([$('ch-readout').hidden, text($('ch-readout').find(tag('b'))[0])], [false, tp.title]);
    assert.match(tp.title, /^Through [A-Z][a-z]+$/);
    const amounts = $('ch-readout').find(withClass('amt'));
    assert.equal(amounts.length, tp.rows.filter((r) => r.k >= 0).length);
    amounts[0].fire('click'); await idle(6);
    assert.match(text($('sheet')), /Calculated by OpenGov: the sum of \d+ months? as Table \d+ prints them\./);
    page.closeSheet?.();
    // A change of series lets the marks go.
    await page.go({ s: ['mts.balance'] }); await idle(10);
    assert.equal(page.chartsState.marks, null);
    assert.deepEqual(pressed(), chartsNow().m.lines.slice(0, 2).map((l) => l.key));
    // Two panels: the pointer over one lists that series' lines only, each named by its year; the keyboard's, both.
    if (offered('mts.receipts')) {
      await page.go({ s: ['mts.balance', 'mts.receipts'] }); await idle(10);
      const { m: m2, g: g2 } = chartsNow(), pn = g2.panels[1];
      $('ch-plot').fire('pointermove', { ...ptr(), clientX: g2.x(6.2), clientY: (pn.frame.top + pn.frame.bottom) / 2 });
      const rows = $('tip').children.filter(withClass('tr')).map(text);
      assert.deepEqual(rows.map((r) => r.split(' · ')[0]), m2.series[1].lines.filter((l) => l.listed).map((l) => l.label));
      $('ch-plot').fire('pointerleave');
    }
    // A calendar series: the ten newest years and "All {n} years", which draws the rest as faint lines.
    if (offered('cpi_u')) {
      await page.go({ s: ['cpi_u'] }); await idle(10);
      ({ m } = chartsNow());
      const all = chips().find((b) => b.attrs['data-line'] === 'all');
      assert.deepEqual([chips().length, text(all), all.attrs['aria-pressed']], [m.lines.length + 1, `All ${m.all.n} years`, 'false']);
      const before = $('ch-plot').find((el) => el.tag === 'path' && withClass('line')(el)).length;
      all.fire('click'); await idle(4);
      assert.ok($('ch-plot').find((el) => el.tag === 'path' && withClass('line')(el)).length > before && page.chartsState.allYears === true);
      assert.equal(chips().find((b) => b.attrs['data-line'] === 'all').attrs['aria-pressed'], 'true');
    }
    // A moment pinned in Year by year, and the keyboard's place, are months across: with a series chosen that reaches back
    // before 1970, Over time would read them as days of January 1970. Both are let go with the view.
    const old = CATALOG.series.find((d) => !d.views?.years && (periodBounds(d.first)?.start ?? '9999') < '1969-12-01');
    if (old) {
      await page.go({ s: [old.id, 'mts.balance'] }); await idle(10);
      const { g: gp } = chartsNow(), yp = (gp.panels[0].frame.top + gp.panels[0].frame.bottom) / 2;
      $('ch-plot').fire('click', { clientX: gp.x(6.2), clientY: yp });
      $('ch-plot').fire('keydown', { key: 'ArrowLeft' });
      await idle(4);
      assert.ok(page.chartsState.pinned > 0 && page.chartsState.pinned < 13 && page.chartsState.at > 0 && page.chartsState.at < 13 && !$('ch-readout').hidden, 'nothing pinned in Year by year');
    }
    // Over time again: in place of the step, the view's own zoom and marks let go, no zoom in the address; nothing pinned.
    views()[0].fire('click'); await idle(10);
    assert.deepEqual([page.state.by, history.length, page.chartsState.marks, page.chartsState.allYears, $('ch-lines').hidden], ['time', steps, null, false, true]);
    assert.deepEqual([page.chartsState.pinned, page.chartsState.at, $('ch-readout').hidden, $('ch-plot').find((el) => withClass('pinned')(el)).length], [null, null, true, 0], 'a moment pinned in Year by year carried into Over time');
    assert.doesNotMatch(location.hash, /[?&](by|from|to)=/);
  } finally {
    globalThis.Blob = blob; URL.createObjectURL = url;
    setScreen(1440);
    Object.assign(page.state, { s: null, from: null, to: null, cbo: null, show: 'dollars', by: 'time' }); await show({ fy: defaultYear });
  }
});

/** The row of a series in the side panel, and the words of a part of a note as the page draws them. */
const rowOf = (id) => $('ch-list').find((el) => withClass('ch-row')(el) && el.attrs['data-series'] === id)[0];
const partWords = (parts) => parts.map((x) => (typeof x === 'string' ? x : text(x))).join('');
/** Whether an element is open: a <details> with its attribute, and every <details> it is in. */
const openAll = (el) => { for (let up = el.parent; up; up = up.parent) if (up.tag === 'details' && !('open' in up.attrs)) return false; return true; };

test('the side panel from 1100 pixels: every series once, under its category and group in the catalog\'s order with how many each lists; a row is its swatch and title only, and its ⓘ begins with its newest value, period and publisher; a row adds its series (the same step), marks it in its colour and opens its category, and a second press takes it off; a fifth is refused and said; the search finds by title, short name, publisher, code and FRED id; each row\'s ⓘ says what the catalog says', async (t) => {
  if (!CATALOG) return t.skip('there is no charts export');
  try {
    setScreen(1440);
    await openCharts(page, '#/charts?s=');
    assert.deepEqual([$('ch-panel').hidden, $('ch-add').hidden, $('ch-grid').classes.has('with-panel'), $('ch-panel').attrs.role ?? null, $('ch-sheet-head').hidden, $('ch-side-head').hidden, $('ch-panel-body').hidden, text($('ch-side-k'))], [false, true, true, null, true, false, false, `Data · 0 of ${MAX_SERIES}`]);
    assert.deepEqual([$('ch-search').attrs.type, $('ch-search').attrs.placeholder], ['search', 'Find data or a FRED id']);
    const rows = () => $('ch-list').find(withClass('ch-row'));
    // Every series once, in the catalog's categories and groups, each heading with its count.
    const tree = listOf(CATALOG, '');
    assert.deepEqual(rows().map((r) => r.attrs['data-series']), tree.flatMap((c) => [...c.series, ...c.groups.flatMap((g) => g.series)]).map((d) => d.id));
    assert.deepEqual(rows().map((r) => r.attrs['data-series']).sort(), CATALOG.series.map((d) => d.id).sort());
    assert.deepEqual($('ch-list').children.filter(tag('details')).map((d) => text(d.children.find(tag('summary'))).replace(/i$/, '')), tree.map((c) => `${c.label} · ${c.count}`));
    // Each row: its swatch and short title, nothing else (its full title in `title`); its ⓘ's note is the catalog's words, the
    // first line its newest value, period and publisher, and where it stops when it stops early.
    for (const r of rows()) {
      const d = CATALOG.series.find((x) => x.id === r.attrs['data-series']), line = rowLine(d, CATALOG), item = r.parent;
      assert.deepEqual([r.children.map((c) => c.cls), text(r), r.attrs['aria-pressed'], r.attrs.title], [['sw', 'nm'], d.short, 'false', d.title], d.id);
      const i = item.children.find(withClass('i')), note = item.children.find((el) => el.attrs.id === i?.attrs['aria-controls']);
      assert.deepEqual([i.attrs['aria-label'], note.hidden, text(note)], [`About: ${d.title}`, true, seriesNote(d, CATALOG).map(partWords).join('')], d.id);
      assert.equal(text(note.children.find(withClass('line'))), `Newest: ${[line.value, line.period, line.publisher].filter(Boolean).join(' · ')}${line.late ? ` · stops at ${line.late}` : ''}`, d.id);
      for (const bad of slips(item)) assert.fail(`${d.id}: the row prints “${bad}”`);
    }
    // A series from each of five categories: four are taken in order, in the slots' colours, each in the same step of the history; the fifth is refused.
    const five = tree.slice(0, 5).map((c) => (c.series[0] ?? c.groups[0].series[0]).id);
    assert.equal(five.length, MAX_SERIES + 1);
    const steps = history.length;
    for (const [k, id] of five.slice(0, MAX_SERIES).entries()) {
      const el = rowOf(id);
      el.fire('click');
      await idle(8);
      assert.deepEqual(page.state.s, five.slice(0, k + 1), id);
      assert.deepEqual([history.length, rowOf(id), el.attrs['aria-pressed'], el.find(withClass('sw'))[0].attrs.style], [steps, el, 'true', `background:${SLOTS[k]};border-color:${SLOTS[k]}`], `${id}: a new step, a new row, or not marked`);
      assert.ok(openAll(el), `${id}: its category is closed`);
    }
    assert.deepEqual([text($('ch-panel-h')), text($('ch-side-k'))], [`Data · ${MAX_SERIES} of ${MAX_SERIES}`, `Data · ${MAX_SERIES} of ${MAX_SERIES}`]);
    rowOf(five[MAX_SERIES]).fire('click');
    await idle(8);
    assert.deepEqual([page.state.s, text($('toast')), rowOf(five[MAX_SERIES]).attrs['aria-pressed']], [five.slice(0, MAX_SERIES), FIFTH, 'false']);
    // A chosen row pressed again takes its series off; the others keep their slots and colours.
    rowOf(five[1]).fire('click');
    await idle(8);
    assert.deepEqual([page.state.s, rowOf(five[1]).attrs['aria-pressed'], rowOf(five[1]).find(withClass('sw'))[0].attrs.style, rowOf(five[2]).find(withClass('sw'))[0].attrs.style], [[five[0], null, five[2], five[3]], 'false', '', `background:${SLOTS[2]};border-color:${SLOTS[2]}`]);
    // Every category closed by the reader, then a series chosen another way (an address): its category opens, so its row is in view.
    for (const d of $('ch-list').find(tag('details'))) { d.removeAttribute('open'); d.fire('toggle'); }
    const far = tree.at(-1), farId = (far.series[0] ?? far.groups[0].series[0]).id;
    await openCharts(page, `#/charts?s=${five[0]},${farId}`);
    assert.ok(openAll(rowOf(farId)) && rowOf(farId).attrs['aria-pressed'] === 'true', `${farId}: chosen by the address, its category stays closed`);
    const other = tree[1].series[0] ?? tree[1].groups[0].series[0];
    assert.equal(openAll(rowOf(other.id)), false, 'a category with no series newly chosen in it was opened');
    await openCharts(page, `#/charts?s=${five[0]},,${five[2]},${five[3]}`);
    // Series of more than one category: the ⓘ on lines that move together.
    assert.equal(text($('ch-legend').find((el) => el.attrs.id === 'ch-together')[0]), 'Lines that move together do not show that one causes the other.');
    // The Census Bureau's series name the Bureau alone in the sources line.
    const census = CATALOG.series.find((d) => d.publisher_short === 'Census' && d.category !== 'people');
    if (census) { await openCharts(page, `#/charts?s=${census.id}`); assert.equal(Object.fromEntries(await sourcesOn('charts')).Census, 'the U.S. Census Bureau'); await openCharts(page, '#/charts?s='); }
    // The search: by a word of the title in capitals, the short name, the publisher, the code and the FRED id in small letters.
    const search = async (q) => { $('ch-search').value = q; $('ch-search').fire('input', { target: { value: q } }); await idle(2); return rows().map((r) => r.attrs['data-series']); };
    for (const d of [CATALOG.series[0], CATALOG.series.find((x) => x.fred_id), CATALOG.series.find((x) => x.code && x.publisher_short !== 'OpenGov'), CATALOG.series.at(-1)].filter(Boolean)) {
      for (const q of [d.title.split(/\s+/)[0].toUpperCase(), d.short, d.publisher, d.code, d.fred_id?.toLowerCase()].filter(Boolean)) {
        const found = await search(q);
        assert.ok(found.includes(d.id), `“${q}” does not find ${d.id}`);
        assert.deepEqual(found, listOf(CATALOG, q).flatMap((c) => [...c.series, ...c.groups.flatMap((g) => g.series)]).map((x) => x.id), q);
        assert.ok(found.every((id) => openAll(rowOf(id))), `“${q}”: a row found is in a closed category`);
      }
    }
    assert.deepEqual([await search('zz no such series zz'), text($('ch-list'))], [[], 'Nothing matches “zz no such series zz”.']);
    assert.equal((await search('')).length, CATALOG.series.length);
    // A category's ⓘ opens its note, and the category with it.
    const cat = $('ch-list').children.filter(tag('details')).find((d) => !('open' in d.attrs) && d.find(withClass('i'))[0]?.parent?.tag === 'summary');
    if (cat) { const i = cat.children.find(tag('summary')).children.find(withClass('i')); i.fire('click'); assert.deepEqual(['open' in cat.attrs, cat.find((el) => el.attrs.id === i.attrs['aria-controls'])[0].hidden], [true, false]); }
  } finally { setScreen(1440); $('ch-search').value = ''; $('ch-search').fire('input', { target: { value: '' } }); Object.assign(page.state, { s: null, from: null, to: null, cbo: null, show: 'dollars' }); await show({ fy: defaultYear }); }
});

test('below 1100 pixels the list is a sheet "+ Data" opens: a dialog that keeps the focus, says how many are chosen, stays open while series are chosen, and closes with Done, with Escape and with a press beside it, each giving the focus back to "+ Data"', async (t) => {
  if (!CATALOG) return t.skip('there is no charts export');
  try {
    for (const width of [390, 760, 1099]) {
      setScreen(width);
      await openCharts(page, '#/charts');
      const n = page.state.s.filter(Boolean).length, where = `at ${width}`;
      assert.deepEqual([$('ch-add').hidden, text($('ch-add')), $('ch-panel').hidden, $('ch-grid').classes.has('with-panel'), $('ch-scrim').hidden], [false, `+ Data (${n})`, true, false, true], where);
      // No toggle below 1100 pixels: "+ Data" opens the list; the sheet's own head counts the series.
      assert.deepEqual([$('ch-panel-toggle').hidden, $('ch-side-head').hidden, $('ch-grid').classes.has('collapsed')], [true, true, false], where);
      const open = () => { $('ch-add').fire('click'); };
      open();
      assert.deepEqual([$('ch-panel').hidden, $('ch-panel').attrs.role, $('ch-panel').attrs['aria-modal'], $('ch-panel').attrs['aria-labelledby'], text($('ch-panel-h')), $('ch-sheet-head').hidden, $('ch-scrim').hidden, $('ch-add').attrs['aria-expanded'], document.activeElement === $('ch-search'), document.body.classes.has('ch-sheet-open')], [false, 'dialog', 'true', 'ch-panel-h', `Data · ${n} of ${MAX_SERIES}`, false, false, 'true', true, true], where);
      // Tab goes round inside it: from its first element back past the start to its last, and on from the last to the first.
      document.activeElement = $('ch-done');
      $('ch-panel').fire('keydown', { key: 'Tab', shiftKey: true });
      const last = document.activeElement;
      assert.ok(last !== $('ch-done') && $('ch-list').find((el) => el === last).length === 1, `${where}: Shift+Tab from Done did not go to the end of the list`);
      $('ch-panel').fire('keydown', { key: 'Tab' });
      assert.equal(document.activeElement, $('ch-done'), `${where}: Tab from the last element left the sheet`);
      // A series chosen in it: the sheet stays open and counts it.
      const id = CATALOG.series.find((d) => !page.state.s.includes(d.id)).id;
      rowOf(id).fire('click');
      await idle(8);
      assert.deepEqual([$('ch-panel').hidden, text($('ch-panel-h')), text($('ch-add'))], [false, `Data · ${n + 1} of ${MAX_SERIES}`, `+ Data (${n + 1})`], where);
      // Escape, Done and a press beside it each close it, and the focus goes back to "+ Data".
      for (const close of [() => $('ch-panel').fire('keydown', { key: 'Escape' }), () => $('ch-done').fire('click'), () => $('ch-scrim').fire('click')]) {
        if ($('ch-panel').hidden) open();
        document.activeElement = $('ch-search');
        close();
        assert.deepEqual([$('ch-panel').hidden, $('ch-panel').attrs.role ?? null, $('ch-panel').attrs['aria-modal'] ?? null, $('ch-scrim').hidden, document.activeElement === $('ch-add'), $('ch-add').attrs['aria-expanded'], document.body.classes.has('ch-sheet-open')], [true, null, null, true, true, 'false', false], `${where}: ${close}`);
      }
    }
    // Left open, and another tab shown: the sheet is closed and the page scrolls again; Back to Charts does not reopen it.
    $('ch-add').fire('click');
    assert.deepEqual([$('ch-panel').hidden, document.body.classes.has('ch-sheet-open')], [false, true]);
    await choose('overview');
    history.back();
    await idle(8);
    assert.deepEqual([page.state.tab, $('ch-panel').hidden, document.body.classes.has('ch-sheet-open')], ['charts', true, false], 'Back to Charts reopened the sheet');
    // Left open, and an address of another tab followed: the same.
    $('ch-add').fire('click');
    history.go('#/about');
    await idle(8);
    assert.deepEqual([page.state.tab, document.body.classes.has('ch-sheet-open'), page.chartsState.sheet], ['about', false, false], 'leaving Charts with the sheet open left the page unable to scroll');
    // From 1100 pixels the same list is the side panel again, not a dialog.
    setScreen(1440);
    await openCharts(page, '#/charts');
    assert.deepEqual([$('ch-panel').hidden, $('ch-panel').attrs.role ?? null, $('ch-add').hidden], [false, null, true]);
  } finally { setScreen(1440); Object.assign(page.state, { s: null, from: null, to: null, cbo: null, show: 'dollars' }); await show({ fy: defaultYear }); }
});

test('the list beside the chart collapses to a rail and opens again (from 1100 pixels): the toggle says which, the chart widens by SIDE − RAIL and is drawn again, the focus stays on the toggle, the address never changes, and the choice is kept in the browser for the next visit; with nothing chosen and the list collapsed, "Show the list" opens it; a browser that keeps nothing opens it, and it still toggles', async (t) => {
  if (!CATALOG) return t.skip('there is no charts export');
  const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const kept = new Map(), store = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)) };
  /** The list as drawn: the store's state, the toggle's state, words and glyph, the count, and whether the list and the rail are shown. */
  const looks = (tab) => [tab.chartsState.panel, $('ch-panel-toggle').hidden, $('ch-panel-toggle').attrs['aria-expanded'], $('ch-panel-toggle').attrs['aria-label'], text($('ch-panel-toggle')), text($('ch-side-k')), $('ch-panel-body').hidden, $('ch-grid').classes.has('collapsed')];
  const open = (n) => ['open', false, 'true', 'Hide the list of data', '‹', `Data · ${n} of ${MAX_SERIES}`, false, false];
  const closed = (n) => ['closed', false, 'false', `Show the list of data (${n} chosen)`, '›', String(n), true, true];
  /** The width the chart is drawn to now, and the one the model gives with the list open and collapsed. */
  const widths = (tab) => { const { m } = chartsNow(tab); return [tab.chartsState.geo.width, chartSize(screen.width, globalThis.innerHeight, m, { side: SIDE }).width, chartSize(screen.width, globalThis.innerHeight, m, { side: RAIL }).width]; };
  /** A press on the toggle, with the focus on it: it stays there, and the address and the history do not change. */
  const press = async (tab, what) => {
    const tg = $('ch-panel-toggle'), hash = location.hash, steps = history.length, at = browser.at;
    document.activeElement = tg;
    tg.fire('click');
    await idle(10);
    assert.deepEqual([document.activeElement === tg, location.hash, history.length, browser.at], [true, hash, steps, at], `${what}: the focus moved, or the address changed`);
  };
  try {
    setScreen(1440);
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => store });
    await inNewTab('panelfirst', async (tab) => {
      await tab.render(); await idle(10);
      const n = tab.state.s.filter(Boolean).length;
      // Open on a first visit: the chart as wide as the main column less the list.
      assert.deepEqual(looks(tab), open(n));
      const [w0, wOpen, wRail] = widths(tab);
      assert.equal(w0, wOpen);
      assert.equal(wRail - wOpen, SIDE - RAIL);
      // Collapsed: a rail with the toggle and the count, the chart wider by SIDE − RAIL and drawn again, kept in the browser.
      // (What the tab was drawn for includes whether the list is open, so arriving again with it changed draws it again.)
      assert.notEqual(chartsKey(tab.state, { panel: 'open' }), chartsKey(tab.state, { panel: 'closed' }));
      const drawn = tab.chartsState.model;
      await press(tab, 'collapse');
      assert.deepEqual(looks(tab), closed(n));
      assert.deepEqual([tab.chartsState.geo.width, kept.get('og.chPanel')], [wRail, 'closed']);
      assert.notEqual(tab.chartsState.model, drawn, 'the chart was not drawn again');
      assert.deepEqual($('ch-plot').attrs.viewBox, `0 0 ${wRail} ${tab.chartsState.geo.height}`);
      // Nothing chosen, with the list collapsed: "Show the list" opens it, the focus in its search.
      history.go('#/charts?s=');
      await idle(10);
      const show = $('ch-empty').find(tag('button'))[0];
      assert.deepEqual([text($('ch-empty').find(tag('p'))[0]), text(show)], ['Pick up to 4 series from the list.', 'Show the list']);
      show.fire('click');
      await idle(10);
      assert.deepEqual([looks(tab), document.activeElement === $('ch-search'), kept.get('og.chPanel'), $('ch-empty').find(tag('button')).length], [open(0), true, 'open', 0]);
      history.back();
      await idle(10);
      await press(tab, 'collapse again');
      assert.deepEqual(looks(tab), closed(n));
    }, '#/charts');
    // A new visit opens it as it was left: collapsed, and the chart drawn to the rail's width.
    await inNewTab('panelagain', async (tab) => {
      await tab.render(); await idle(10);
      const n = tab.state.s.filter(Boolean).length;
      assert.deepEqual(looks(tab), closed(n));
      const [w, , wRail] = widths(tab);
      assert.equal(w, wRail);
      await press(tab, 'open');
      assert.deepEqual([looks(tab), kept.get('og.chPanel')], [open(n), 'open']);
      // Below 1100 pixels there is no toggle, whatever was kept: "+ Data" opens the list as a sheet.
      await press(tab, 'collapse');
      setScreen(1099);
      await tab.render(); await idle(10);
      assert.deepEqual([$('ch-panel-toggle').hidden, $('ch-side-head').hidden, $('ch-grid').classes.has('collapsed'), $('ch-panel').hidden, $('ch-add').hidden], [true, true, false, true, false]);
      setScreen(1440);
    }, '#/charts');
    // A browser that keeps nothing, or refuses to: the list opens, and toggles all the same.
    for (const [name, get] of [['panelnone', () => undefined], ['panelrefused', () => { throw new Error('The operation is insecure.'); }]]) {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, get });
      await inNewTab(name, async (tab) => {
        await tab.render(); await idle(10);
        const n = tab.state.s.filter(Boolean).length;
        assert.deepEqual(looks(tab), open(n), name);
        await press(tab, `${name}: collapse`);
        assert.deepEqual(looks(tab), closed(n), name);
        await press(tab, `${name}: open`);
        assert.deepEqual(looks(tab), open(n), name);
      }, '#/charts');
    }
  } finally {
    setScreen(1440);
    if (had) Object.defineProperty(globalThis, 'localStorage', had); else delete globalThis.localStorage;
  }
});

test('the Charts tab from the keyboard (S9): a view\'s button keeps the focus when its row is made again; a chip\'s × gives it to the next chip\'s × (or the one before), the last chip\'s to where a series is chosen (the search; "Show the list" while the list is collapsed; "+ Data" on a phone); "Show all", Unpin and "Add {short}" give it to the chart; a press while the focus is elsewhere moves nothing', async (t) => {
  if (!CATALOG) return t.skip('there is no charts export');
  const views = () => $('ch-views').children, viewOf = (by) => views().find((b) => b.attrs['data-by'] === by);
  /** A press from the keyboard: the focus on the button, then its click (as Enter or Space gives it). */
  const press = async (b, n = 10) => { document.activeElement = b; b.fire('click'); await idle(n); };
  const xOf = (id) => $('ch-chips').find((el) => el.attrs['data-series'] === id)[0]?.find(withClass('x'))[0] ?? null;
  const ids = ['debt.public_budget', 'yield_10y', 'unemployment'].filter((id) => CATALOG.series.some((d) => d.id === id));
  const chosen = () => (page.state.s ?? []).filter(Boolean);
  try {
    setScreen(1440);
    await openCharts(page, `#/charts?s=${ids.join(',')}`);
    // A view's button: the row is made again, and the button of the view pressed has the focus; with the focus elsewhere
    // (a pointer in a browser that does not focus a button), none.
    if (!$('ch-views').hidden) {
      for (const by of ['year', 'time']) {
        await press(viewOf(by));
        assert.deepEqual([page.state.by ?? 'time', document.activeElement === viewOf(by)], [by, true], `the view ${by}`);
      }
      document.activeElement = null;
      viewOf('year').fire('click'); await idle(10);
      assert.deepEqual([page.state.by, document.activeElement], ['year', null]);
      viewOf('time').fire('click'); await idle(10);
    }
    // A chip's ×: the next chip's ×; the last chip's, the one before; the only chip's, the search beside the chart.
    await press(xOf(ids[0]));
    assert.deepEqual([chosen(), document.activeElement === xOf(ids[1])], [ids.slice(1), true], 'the first chip\'s ×');
    await press(xOf(ids.at(-1)));
    assert.deepEqual([chosen(), document.activeElement === xOf(ids.at(-2))], [ids.slice(1, -1), true], 'the last chip\'s ×');
    await press(xOf(ids[1]));
    assert.deepEqual([chosen(), document.activeElement === $('ch-search')], [[], true], 'the only chip\'s ×');
    // With the list collapsed: "Show the list"; and a press with the focus elsewhere moves nothing.
    await openCharts(page, `#/charts?s=${ids[0]}`);
    await press($('ch-panel-toggle'));
    assert.equal(page.chartsState.panel, 'closed');
    await press(xOf(ids[0]));
    assert.deepEqual([document.activeElement === $('ch-empty').find(tag('button'))[0], text(document.activeElement)], [true, 'Show the list']);
    $('ch-empty').find(tag('button'))[0].fire('click'); await idle(10);
    assert.equal(page.chartsState.panel, 'open');
    await openCharts(page, `#/charts?s=${ids[0]}`);
    document.activeElement = null;
    xOf(ids[0]).fire('click'); await idle(10);
    assert.deepEqual([chosen(), document.activeElement], [[], null]);
    // "Show all": the chart, with all years in the address.
    await openCharts(page, `#/charts?s=${ids[0]}&from=2010&to=2016`);
    assert.equal($('ch-all').hidden, false);
    await press($('ch-all'));
    assert.deepEqual([page.state.from, page.state.to, $('ch-all').hidden, document.activeElement === $('ch-plot')], [null, null, true, true], '"Show all"');
    // Unpin: the chart the values were pinned from.
    $('ch-plot').fire('keydown', { key: 'Enter' }); await idle();
    assert.equal($('ch-readout').hidden, false);
    await press($('ch-readout').find((el) => el.tag === 'button' && withClass('x')(el))[0]);
    assert.deepEqual([$('ch-readout').hidden, document.activeElement === $('ch-plot')], [true, true], 'Unpin');
    // "Add {short}", where the view suits none of the series chosen: the chart it draws.
    if (CATALOG.series.some((d) => d.views?.years)) {
      await openCharts(page, `#/charts?s=${ids[0]}&by=year`);
      const add = $('ch-empty').find((el) => 'data-suggest' in el.attrs)[0];
      await press(add);
      assert.deepEqual([chosen(), $('ch-empty').hidden, document.activeElement === $('ch-plot')], [[ids[0], add.attrs['data-suggest']], true, true], '"Add"');
    }
    // On a phone the last chip's × gives the focus to "+ Data", where a series is chosen.
    setScreen(390);
    await openCharts(page, `#/charts?s=${ids[0]}`);
    await press(xOf(ids[0]));
    assert.deepEqual([chosen(), document.activeElement === $('ch-add')], [[], true], 'on a phone');
  } finally {
    setScreen(1440);
    page.chartsState.panel = 'open';
    Object.assign(page.state, { s: null, by: 'time', from: null, to: null }); await show({ fy: defaultYear });
  }
});

test('a pop-up takes the focus when it opens, so the keyboard and a screen reader are in it; Escape and its × give the focus back to the button that opened it; one opened from inside it keeps that button; a pop-up closed by another control leaves the focus on that control', async (t) => {
  if (!CATALOG) return t.skip('there is no charts export');
  const escape = () => { for (const f of windowListeners.keydown) f({ key: 'Escape' }); };
  try {
    await openCharts(page, '#/charts?s=debt.public_budget');
    $('ch-plot').fire('keydown', { key: 'Enter' }); await idle();
    const amount = $('ch-readout').find(withClass('amt'))[0];
    assert.ok(amount, 'no value is pinned');
    for (const close of ['Escape', '×']) {
      document.activeElement = amount;
      amount.fire('click'); await idle();
      assert.deepEqual([readSheet().open, document.activeElement === $('sheet'), $('sheet').attrs.tabindex, $('sheet').attrs.role], [true, true, '-1', 'dialog'], close);
      if (close === 'Escape') escape();
      else { const x = $('sheet').children.find(withClass('x')); document.activeElement = x; x.fire('click'); }
      assert.deepEqual([readSheet().open, document.activeElement === amount], [false, true], close);
    }
    // Closed by another control (the focus on it): the focus stays there.
    document.activeElement = amount;
    amount.fire('click'); await idle();
    document.activeElement = $('ch-csv');
    page.closeSheet();
    escape();
    assert.deepEqual([readSheet().open, document.activeElement === $('ch-csv')], [false, true]);
    // A pop-up opened from a button inside one: Escape still gives the focus to the button outside that opened the first.
    document.activeElement = amount;
    amount.fire('click'); await idle();
    const inside = $('sheet').children.find((el) => el.tag === 'button' && !withClass('x')(el)) ?? $('sheet').children.find(withClass('x'));
    document.activeElement = inside;
    page.openSheet({ label: 'Another', color: '#fff', value: 1, desc: 'Opened from inside the first.' });
    assert.equal(document.activeElement, $('sheet'));
    escape();
    assert.deepEqual([readSheet().open, document.activeElement === amount], [false, true]);
  } finally { page.closeSheet(); Object.assign(page.state, { s: null }); await show({ fy: defaultYear }); }
});

test('the hint over the diagram on a first visit that starts on another tab: not counted as seen until Overview is shown', async () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const kept = new Map(), store = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)) };
  try {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => store });
    await inNewTab('hintelsewhere', async () => {
      await idle(6);
      assert.deepEqual([page.state && location.hash.startsWith('#/debt'), kept.has('og.hint')], [true, false], 'the hint was counted as seen on the Debt tab');
      await choose('overview');
      assert.deepEqual([$('hint').hidden, kept.get('og.hint')], [false, 'seen']);
    }, '#/debt');
    await inNewTab('hintagain', async () => { await idle(6); assert.equal($('hint').hidden, true, 'the hint is shown on the second visit'); });
  } finally { if (had) Object.defineProperty(globalThis, 'localStorage', had); else delete globalThis.localStorage; }
});

// ---- Over time's options: 12-month totals (S5, spec §4.2) and a log scale (S6, spec §4.3) ---------------------------------

/** The words of the tags under the chart, and whether each keeps its rule with its note as the page draws it. */
const chartTagWords = () => $('ch-tags').children.filter(withClass('tag')).map((b) => b.children.filter((c) => c instanceof Text).map(text).join(''));
const chartTagProblems = () => $('ch-tags').children.filter(withClass('tag')).map((b) => checkTag({ rule: b.attrs['data-rule'], words: b.children.filter((c) => c instanceof Text).map(text).join(''), names: b.attrs['data-names']?.split('|') ?? [], body: [text($('ch-tags').find((n) => n.attrs.id === b.attrs['aria-controls'])[0])] })).filter(Boolean);

test('the Charts tab, 12-month totals (spec §4.2): offered exactly while a chosen series has them, in Over time only; a press draws them in place of the step the address is in, sum=12 in it, the chart, tags and pinned values the model\'s at 390 and 1440 pixels, its tags keeping their rules; no words in view say a total equals a fiscal-year table, and a September total\'s pop-up lists its 12 months; Year by year keeps sum=12 in the address and does not offer it; opened again in a new tab, the same chart', async (t) => {
  if (!CATALOG) return t.skip('there is no charts export');
  const offered = CATALOG.series.filter((d) => d.views?.sum12);
  if (!offered.length) return t.skip('the catalog offers no 12-month totals');
  const id = offered[0].id, other = CATALOG.series.find((d) => !d.views?.sum12 && d.frequency === 'fiscal_year' && d.kind === 'flow'), box = () => $('ch-sum-box');
  const has = (ids) => ids.some((x) => CATALOG.series.find((d) => d.id === x)?.views?.sum12);
  // (" = " with its spaces, as words write it: a request's address has "=" in it too.)
  const claims = /\s=\s|\bequals?\b|same as|fiscal[- ]year('s)? (total|amount)/i;
  try {
    setScreen(1440);
    // The markup: label[data-opt=sum] > input#ch-sum "12-month totals", in #ch-opts after CBO's projection, hidden until it applies.
    assert.deepEqual([box().tag, box().attrs['data-opt'], staticParent.get('ch-sum-box'), staticParent.get('ch-sum'), $('ch-sum').attrs.type, 'hidden' in box().attrs], ['label', 'sum', 'ch-opts', 'ch-sum-box', 'checkbox', true]);
    assert.match(markup, /<label class="ch-opt" id="ch-sum-box" data-opt="sum" hidden><input id="ch-sum" type="checkbox"><span>12-month totals<\/span><\/label>/);
    assert.ok(markup.indexOf(' id="ch-cbo-box"') < markup.indexOf(' id="ch-sum-box"'));
    // Offered exactly while a chosen series has them: the default chart, a fiscal-year series, and with one that has them.
    for (const hash of ['#/charts', `#/charts?s=${other.id}`, `#/charts?s=${other.id},${id}`, `#/charts?s=${id}&sum=12`]) {
      await openCharts(page, hash);
      assert.equal(box().hidden, !has(page.state.s), hash);
    }
    await openCharts(page, `#/charts?s=${other.id},${id}`);
    assert.deepEqual([box().hidden, $('ch-sum').checked, $('ch-toolbar').hidden, page.state.sum], [false, false, false, null]);
    // A press: in place of the step, sum=12 in the address.
    const steps = history.length;
    $('ch-sum').fire('change', { target: { checked: true } });
    await idle(8);
    assert.deepEqual([page.state.sum, history.length, $('ch-sum').checked], ['12', steps, true]);
    assert.match(location.hash, /[?&]sum=12(&|$)/);
    assert.equal(location.hash, formatRoute(page.state, index));
    for (const width of [390, 1440]) {
      setScreen(width);
      await page.render(); await idle(8);
      const { m, g } = chartsNow(), where = `at ${width}`;
      assert.deepEqual(m.panels.map((p) => p.axis), [other.axis, 'usd:flow:12m'], where);
      assert.deepEqual($('ch-plot').find((el) => el.tag === 'text').map(text).sort(), g.texts.map((x) => x.text).sort(), where);
      const paths = $('ch-plot').find((el) => el.tag === 'path' && withClass('line')(el));
      assert.deepEqual(paths.map((el) => el.attrs.d), g.panels.flatMap((pn) => pn.lines.filter((l) => l.d).map((l) => l.d)), where);
      assert.deepEqual(chartTagWords(), m.tags.map((x) => x.words), where);
      assert.ok(['12-month totals · calculated by OpenGov', 'Not adjusted for calendar shifts'].every((w) => chartTagWords().includes(w)), where);
      assert.deepEqual(chartTagProblems(), [], where);
      // No words in view, nor behind the tags, say a total equals a fiscal-year table.
      for (const run of visibleRuns($('ch-main'))) assert.doesNotMatch(run, claims, `${where}: “${run}”`);
      for (const note of $('ch-tags').children.filter((n) => withClass('info')(n))) assert.doesNotMatch(text(note), claims, where);
      for (const bad of slips($('ch-plot'))) assert.fail(`${where}: the chart prints “${bad}”`);
    }
    // A September total pinned: its row says the 12 months it adds; its pop-up lists them, each with its request, and says
    // what September's total is, and nothing more.
    setScreen(1440); await page.render(); await idle(8);
    const { m, g } = chartsNow(), s = m.series.find((x) => x.id === id), sept = s.points.findLast((p) => p.value !== null && p.period.endsWith('-09'));
    const pn = g.panels.find((p) => p.axis === 'usd:flow:12m');
    $('ch-plot').fire('click', { clientX: g.x(sept.place.x), clientY: (pn.frame.top + pn.frame.bottom) / 2 });
    await idle(4);
    const row = $('ch-readout').find(withClass('rr')).find((r) => text(r.find(withClass('nm'))[0]) === s.def.short);
    assert.equal(text(row.find(withClass('per'))[0]), `12 months to ${periodWords(sept.period)}`);
    row.find(withClass('amt'))[0].fire('click'); await idle(6);
    const sheet = text($('sheet'));
    assert.match(sheet, /= the fiscal year's 12 months of Table \d+\. Calculated by OpenGov: the sum of 12 months as Table \d+ prints them\./);
    assert.equal(sheet.match(/(GET|POST) https:\/\//g)?.length, 12, 'the pop-up does not give 12 requests');
    assert.deepEqual([...sheet.matchAll(/\s=\s([^.]*)/g)].map((x) => x[1]), [sheet.match(/= (the fiscal year's 12 months of Table \d+)/)[1]]);
    page.closeSheet?.();
    // Year by year: the address keeps sum=12; the option is not offered there. Over time again: offered, and on.
    $('ch-views').children[1].fire('click'); await idle(10);
    assert.deepEqual([page.state.by, page.state.sum, box().hidden], ['year', '12', true]);
    assert.match(location.hash, /[?&]by=year&sum=12(&|$)/);
    $('ch-views').children[0].fire('click'); await idle(10);
    assert.deepEqual([page.state.by, page.state.sum, box().hidden, $('ch-sum').checked], ['time', '12', false, true]);
    // Opened again in a new tab: the same chart.
    const hash = location.hash, charts = () => snapshot().filter((line) => line.startsWith('#ch-') && !/^#ch-list /.test(line)).map((line) => line.replace(/ aria-value(now|text)="[^"]*"/g, ''));
    $('ch-readout').find((el) => el.tag === 'button' && withClass('x')(el))[0]?.fire('click');
    await idle(4);
    const here = charts();
    let again;
    await inNewTab('sumagain', async (tab) => { await openCharts(tab, hash); again = { hash: location.hash, page: charts(), sum: tab.state.sum }; });
    assert.deepEqual([again.hash, again.sum], [hash, '12']);
    assert.equal(firstDifference(again.page, here), null, `${hash} opened again does not draw the same chart`);
    // Pressed again: off, and gone from the address.
    $('ch-sum').fire('change', { target: { checked: false } }); await idle(8);
    assert.deepEqual([page.state.sum, history.length], [null, steps]);
    assert.doesNotMatch(location.hash, /[?&]sum=/);
    assert.ok(!chartTagWords().includes('12-month totals · calculated by OpenGov'));
  } finally {
    setScreen(1440);
    Object.assign(page.state, { s: null, from: null, to: null, cbo: null, show: 'dollars', by: 'time', sum: null, log: null }); await show({ fy: defaultYear });
  }
});

test('the Charts tab on a made-up catalog, 12-month totals of a series in two parts zoomed to the start of its second: the page loads the part before too, so every total in view is drawn', async () => {
  const base = 'made-up/charts-sum12', files = index.files;
  const months = (y) => Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, '0')}`);
  const part = (y) => ({ id: 'p', schema: 1, period_format: 'month', periods: months(y), values: months(y).map((x, i) => 1e9 + i * 1e7 + (y - 2019) * 1e8), texts: months(y).map((x, i) => String(1e9 + i * 1e7 + (y - 2019) * 1e8)), refs: months(y).map(() => 0), marks: {}, restated: {}, inputs: {}, sources: [{ source: 'made', publisher: 'Made-up Publisher', title: 'Made-up Statement, Table 1', table: '1', line: '2', row: null, column: null, code: null, date: `${y}-09-30`, request: { method: 'GET', url: `https://example.invalid/mts?y=${y}`, body: null }, page: 'https://example.invalid/x', raw_path: `data/raw/made/${y}.json`, figure: null, cell: null, published_as: 'dollars', scale: 1 }], seams: [] });
  const def = { id: 'p', title: 'Made-up money in', short: 'Made in', category: 'budget', group: null, origin: 'publisher', publisher: 'Made-up Publisher', publisher_short: 'Treasury', program: 'x', compilers: [{ name: 'x', publisher_short: 'Treasury', from: null, to: null }], code: null, fred_id: null, measure: 'Made up.', frequency: 'month', kind: 'flow', unit: { key: 'usd', label: 'Dollars of each year', published_as: 'dollars', scale: 1, base: null, adjustment: null, decimals: 2 }, axis: 'usd:flow:month', zero: true, crosses_zero: false, sign: 1, transforms: ['published'], converts: [], projection: null, calc: null, revision: { rule: 'as_of_year_end_statement', words: 'Each month as its September statement prints it.' }, first: '2019-01', last: '2020-12', count: 24, latest: null, in_progress: null, updated: '2026-01-01', parts: [2019, 2020].map((y) => ({ from: `${y}-01`, to: `${y}-12`, file: `${base}/p/${y}.json` })), info: { what: 'Made up.', why: 'x', facts: [], not_the_same_as: [] }, views: { years: { axis: 'fiscal', measure: 'running_total' }, president: null, sum12: true, log: true, why: {} } };
  fakes.set(`${base}/catalog.json`, { schema: 2, data_changed_at: '2026-01-01T00:00:00Z', categories: [{ key: 'budget', label: 'x', info: 'x', groups: [] }], series: [def], default: { series: ['p'], cbo: false } });
  for (const y of [2019, 2020]) fakes.set(`${base}/p/${y}.json`, part(y));
  try {
    index.files = { ...files, charts: `${base}/catalog.json` };
    await inNewTab('chartssum12parts', async (tab) => {
      await tab.render();
      history.go('#/charts?s=p&sum=12&from=2020-01&to=2020-12');
      await idle(12);
      const m = tab.chartsState.model, inView = m.series[0].points.filter((p) => p.inRange);
      assert.deepEqual([inView.length, inView.every((p) => p.calc?.kind === 'sum12' && p.value !== null)], [12, true], 'a total in view is not drawn: the part before it was not loaded');
      const all = [...part(2019).values, ...part(2020).values];
      assert.deepEqual(inView.map((p) => p.value), inView.map((p, j) => all.slice(j + 1, j + 13).reduce((t, v) => t + Math.round(v * 100), 0) / 100));
      assert.equal($('ch-sum-box').hidden, false);
    }, '#/overview');
  } finally { index.files = files; fakes.delete(`${base}/catalog.json`); for (const y of [2019, 2020]) fakes.delete(`${base}/p/${y}.json`); }
});

test('the Charts tab, a log scale (spec §4.3, W9): offered exactly while a panel could be drawn on one, in Over time only ("Log" on a phone); a press draws it in place of the step the address is in, log=1 in it; the panels, amounts up the side, unit and tags the model\'s at 390 and 1440 pixels: 1, 2 and 5 times a power of ten, no zero line in a log panel, " · log scale" on its unit only, and the tag naming a panel that stays linear; a zoom works the amounts out afresh; Year by year keeps log=1 and does not offer it; opened again in a new tab, the same chart', async (t) => {
  if (!CATALOG) return t.skip('there is no charts export');
  const first = defaultChart(CATALOG), box = () => $('ch-log-box');
  const rate = CATALOG.series.find((d) => d.unit?.key === 'percent' && !d.views?.log), jobs = CATALOG.series.find((d) => d.views?.log && !d.converts?.length && d.unit?.key === 'persons');
  if (!first || !rate || !CATALOG.series.some((d) => d.views?.log)) return t.skip('the catalog offers no log scale');
  const is125 = (v) => { const k = Math.floor(Math.log10(v) + 1e-9), m = v / 10 ** k; return [1, 2, 5].some((x) => Math.abs(m - x) < 1e-9); };
  try {
    setScreen(1440);
    // The markup: label[data-opt=log] > input#ch-log, "Log scale", after 12-month totals, hidden until it applies.
    assert.deepEqual([box().tag, box().attrs['data-opt'], staticParent.get('ch-log-box'), staticParent.get('ch-log'), $('ch-log').attrs.type, 'hidden' in box().attrs], ['label', 'log', 'ch-opts', 'ch-log-box', 'checkbox', true]);
    assert.match(markup, /<label class="ch-opt" id="ch-log-box" data-opt="log" hidden><input id="ch-log" type="checkbox"><span id="ch-log-words">Log scale<\/span><\/label><label class="ch-opt" id="ch-gov-box"/);
    // Offered exactly while a panel could be drawn on one: the model's `log.offered`, and never in Year by year.
    for (const hash of ['#/charts', `#/charts?s=${rate.id}`, `#/charts?s=${first.s.join(',')}&show=share`, ...(jobs ? [`#/charts?s=${first.s.join(',')},${jobs.id}&show=share`] : []), '#/charts?s=mts.balance', '#/charts?s=mts.balance&sum=12', '#/charts?s=mts.receipts&by=year']) {
      await openCharts(page, hash);
      const { m } = chartsNow();
      assert.equal(box().hidden, page.state.by === 'year' || !m.log.offered, hash);
      if (page.state.by !== 'year') assert.equal(m.log.offered, m.panels.some((p) => p.logOK), hash);
    }
    assert.equal(box().hidden, true, 'offered in Year by year');
    // The default chart beside a rate: offered; a press draws the log scale, in place of the step.
    await openCharts(page, `#/charts?s=${first.s.join(',')},${rate.id}`);
    assert.deepEqual([box().hidden, $('ch-log').checked, page.state.log], [false, false, null]);
    const steps = history.length;
    $('ch-log').fire('change', { target: { checked: true } });
    await idle(8);
    assert.deepEqual([page.state.log, history.length, $('ch-log').checked], ['1', steps, true]);
    assert.match(location.hash, /[?&]log=1(&|$)/);
    assert.equal(location.hash, formatRoute(page.state, index));
    for (const width of [390, 1440]) {
      setScreen(width);
      await page.render(); await idle(8);
      const { m, g } = chartsNow(), where = `at ${width}`;
      assert.equal(text($('ch-log-words')), width < 760 ? 'Log' : 'Log scale', where);
      assert.deepEqual(m.panels.map((p) => p.log), [...first.s.map(() => true), false], where);
      assert.deepEqual($('ch-plot').find((el) => el.tag === 'text').map(text).sort(), g.texts.map((x) => x.text).sort(), where);
      assert.deepEqual($('ch-plot').find((el) => el.tag === 'text' && withClass('tick')(el)).map(text), g.panels.flatMap((pn) => pn.ticks.map((x) => x.text)), where);
      for (const pn of g.panels.filter((p) => p.log)) {
        assert.ok(pn.ticks.length >= 2 && pn.ticks.every((x) => is125(x.value)), `${where}: ${pn.ticks.map((x) => x.value)}`);
        const f = pn.frame, inside = (el) => Number(el.attrs.y1) >= f.top - 0.5 && Number(el.attrs.y1) <= f.bottom + 0.5;
        assert.deepEqual($('ch-plot').find((el) => el.tag === 'line' && withClass('zero')(el) && inside(el)), [], `${where}: a zero line in a log panel`);
        assert.ok(pn.label.lines.map((l) => l.text).join(' · ').includes('log scale'), where);
      }
      for (const pn of g.panels.filter((p) => !p.log)) assert.ok(!pn.label.lines.some((l) => l.text.includes('log scale')), where);
      assert.deepEqual(chartTagWords(), m.tags.map((x) => x.words), where);
      assert.ok(chartTagWords().includes('Log scale: equal steps are equal % changes'), where);
      const note = text($('ch-tags').find((n) => n.attrs.id === $('ch-tags').children.find((b) => withClass('tag')(b) && b.attrs['data-rule'] === 'scale').attrs['aria-controls'])[0]);
      assert.ok(note.includes(`${m.panels.at(-1).label} stays linear: a rate.`), `${where}: ${note}`);
      assert.deepEqual(chartTagProblems(), [], where);
      for (const bad of slips($('ch-plot'))) assert.fail(`${where}: the chart prints “${bad}”`);
    }
    // A zoom by the address: the amounts up the side worked out afresh, for the values in range.
    setScreen(1440);
    const before = chartsNow().g.panels[0].ticks.map((x) => x.value);
    await page.go({ from: '2015', to: '2020' }); await idle(10);
    const { g: zg } = chartsNow(), after = zg.panels[0].ticks.map((x) => x.value);
    assert.notDeepEqual(after, before, 'the amounts up the side were not worked out again for the zoom');
    assert.deepEqual($('ch-plot').find((el) => el.tag === 'text' && withClass('tick')(el)).map(text), zg.panels.flatMap((pn) => pn.ticks.map((x) => x.text)));
    await page.go({ from: null, to: null }); await idle(10);
    // Year by year: the address keeps log=1; the option is not offered there. Over time again: offered, and on.
    $('ch-views').children[1].fire('click'); await idle(10);
    assert.deepEqual([page.state.by, page.state.log, box().hidden], ['year', '1', true]);
    assert.match(location.hash, /[?&]log=1(&|$)/);
    $('ch-views').children[0].fire('click'); await idle(10);
    assert.deepEqual([page.state.by, page.state.log, box().hidden, $('ch-log').checked], ['time', '1', false, true]);
    // Opened again in a new tab: the same chart.
    const hash = location.hash, charts = () => snapshot().filter((line) => line.startsWith('#ch-') && !/^#ch-list /.test(line)).map((line) => line.replace(/ aria-value(now|text)="[^"]*"/g, ''));
    const here = charts();
    let again;
    await inNewTab('logagain', async (tab) => { await openCharts(tab, hash); again = { hash: location.hash, page: charts(), log: tab.state.log }; });
    assert.deepEqual([again.hash, again.log], [hash, '1']);
    assert.equal(firstDifference(again.page, here), null, `${hash} opened again does not draw the same chart`);
    // Pressed again: linear, and gone from the address.
    $('ch-log').fire('change', { target: { checked: false } }); await idle(8);
    assert.deepEqual([page.state.log, history.length, chartsNow().m.panels.some((p) => p.log)], [null, steps, false]);
    assert.doesNotMatch(location.hash, /[?&]log=/);
    assert.ok(!chartTagWords().includes('Log scale: equal steps are equal % changes'));
  } finally {
    setScreen(1440);
    Object.assign(page.state, { s: null, from: null, to: null, cbo: null, show: 'dollars', by: 'time', sum: null, log: null }); await show({ fy: defaultYear });
  }
});

// ---- Over time's option: who held office (S7, spec §4.4, W9) -----------------------------------------------------------

test('the Charts tab, who held office (spec §4.4, W9): offered exactly while index.json names its file, in Over time only; a press draws the ribbons in place of the step the address is in, gov=1 in it, the file asked for only then; the rows, segments, fills and words the model\'s at 390 and 1440 pixels, every segment of 10 pixels or more lettered, D solid, R hatched, no colour and no line through the panels; its tags keep their rules; a pointer over a ribbon names who held each office, and a click opens its pop-up and pins nothing; the values pinned add the three rows, each a button to the same pop-up, and the slider says them; Year by year keeps gov=1 and does not offer it; opened again in a new tab, the same chart', async (t) => {
  const termsPath = fileOf(index, 'terms');
  if (!CATALOG || !termsPath) return t.skip('there is no charts or terms export');
  const box = () => $('ch-gov-box'), first = defaultChart(CATALOG), T = file(termsPath);
  const FILLS = { D: 'var(--line)', R: 'url(#ch-hatch)' };
  const sheetHas = (sh) => { const words = text($('sheet')); return [sh.label, sh.amountText, ...sh.src.map((x) => x.textContent)].every((w) => words.includes(w)); };
  try {
    setScreen(1440);
    // The markup: label[data-opt=gov] > input#ch-gov "Who held office", last in #ch-opts, hidden until it applies; and the
    // hatch of a Republican segment, a pattern in the page's own colours.
    assert.deepEqual([box().tag, box().attrs['data-opt'], staticParent.get('ch-gov-box'), staticParent.get('ch-gov'), $('ch-gov').attrs.type, 'hidden' in box().attrs], ['label', 'gov', 'ch-opts', 'ch-gov-box', 'checkbox', true]);
    assert.match(markup, /<label class="ch-opt" id="ch-gov-box" data-opt="gov" hidden><input id="ch-gov" type="checkbox"><span>Who held office<\/span><\/label><\/div>/);
    assert.match(markup, /<svg class="ch-defs"[^>]*aria-hidden="true"[^>]*><defs><pattern id="ch-hatch" [^>]*><rect [^>]*fill="var\(--faint\)"\/><\/pattern><\/defs><\/svg>/);
    // Offered while the file is named, in Over time; in a new tab (the same file under a path not yet asked for), nothing of
    // it asked for until it is pressed, then once.
    const files = index.files, fresh = 'made-up/terms-s7.json', freshAsked = () => requested.filter((u) => u.endsWith(fresh)).length;
    try {
      fakes.set(fresh, T); index.files = { ...files, terms: fresh };
      await inNewTab('govasked', async (tab) => {
        await openCharts(tab, '#/charts'); await idle(8);
        assert.deepEqual([box().hidden, $('ch-gov').checked, tab.state.gov, freshAsked(), tab.chartsState.terms], [false, false, null, 0, null]);
        $('ch-gov').fire('change', { target: { checked: true } }); await idle(10);
        assert.deepEqual([tab.state.gov, freshAsked(), Boolean(tab.chartsState.terms?.data)], ['1', 1, true]);
        await tab.go({ gov: null }); await idle(4); await tab.go({ gov: '1' }); await idle(8);
        assert.equal(freshAsked(), 1, 'the file was asked for again');
      }, '#/overview');
    } finally { index.files = files; fakes.delete(fresh); }
    await openCharts(page, '#/charts');
    assert.deepEqual([box().hidden, $('ch-gov').checked, page.state.gov], [false, false, null]);
    const steps = history.length;
    $('ch-gov').fire('change', { target: { checked: true } });
    await idle(10);
    assert.deepEqual([page.state.gov, history.length, $('ch-gov').checked], ['1', steps, true]);
    assert.match(location.hash, /[?&]gov=1(&|$)/);
    assert.equal(location.hash, formatRoute(page.state, index));
    for (const width of [390, 1440]) {
      setScreen(width);
      await page.render(); await idle(8);
      const { m, g } = chartsNow(), where = `at ${width}`;
      assert.ok(m.gov?.drawn && g.gov, `${where}: no ribbons`);
      // Each segment drawn where the geometry puts it, filled by its party, never a colour; its words where they fit.
      const rects = $('ch-plot').find((el) => el.tag === 'rect' && withClass('rib')(el));
      assert.deepEqual(rects.map((r) => [r.attrs['data-row'], r.attrs['data-key'], r.attrs.x, r.attrs.width, r.attrs.fill, r.attrs.stroke ?? null]), g.gov.rows.flatMap((row) => row.segs.map((sg) => [row.key, sg.key, String(sg.x), String(sg.width), FILLS[sg.party] ?? 'none', FILLS[sg.party] ? null : 'var(--faint)'])), where);
      assert.deepEqual([...new Set(rects.map((r) => r.attrs.fill))].filter((f) => !Object.values(FILLS).includes(f) && f !== 'none'), [], `${where}: a ribbon filled with a colour`);
      for (const row of g.gov.rows) for (const sg of row.segs) if (sg.width >= 10) assert.ok(sg.words === sg.letter || sg.words.endsWith(` · ${sg.letter}`), `${where}: ${sg.key} says “${sg.words}”`);
      const ribTexts = $('ch-plot').find((el) => el.tag === 'text' && withClass('rib')(el)).map(text);
      assert.deepEqual(ribTexts, g.gov.rows.flatMap((row) => row.segs.filter((sg) => sg.words).map((sg) => sg.words)), where);
      assert.deepEqual($('ch-plot').find((el) => el.tag === 'text' && withClass('rib-name')(el)).map(text), width < 760 ? ['Pres.', 'Sen.', 'House'] : ['President', 'Senate', 'House'], where);
      assert.deepEqual($('ch-plot').find((el) => el.tag === 'text').map(text).sort(), g.texts.map((x) => x.text).sort(), where);
      // No line through the panels: the lines drawn are those of the chart without the ribbons.
      const lines = () => $('ch-plot').find((el) => el.tag === 'line').map((el) => el.attrs.class).sort();
      const on = lines();
      await page.go({ gov: null }); await idle(8);
      assert.deepEqual(on, lines(), `${where}: the ribbons drew a line`);
      assert.equal($('ch-plot').find((el) => withClass('rib')(el)).length, 0);
      await page.go({ gov: '1' }); await idle(8);
      // The tags: the model's, who held office first; each keeping its rule; none of their sentences past 25 words.
      assert.deepEqual(chartTagWords(), m.tags.map((x) => x.words), where);
      assert.ok(chartTagWords().includes('Who held office, not who caused the change'), where);
      assert.equal(chartTagWords().includes('First fiscal year of each term began under the predecessor'), m.series.some((s) => s.def.frequency === 'fiscal_year'), where);
      assert.deepEqual(chartTagProblems(), [], where);
      for (const b of $('ch-tags').children.filter((x) => withClass('tag')(x) && ['office', 'timing'].includes(x.attrs['data-rule']))) assert.deepEqual(overlong(text($('ch-tags').find((n) => n.attrs.id === b.attrs['aria-controls'])[0])), [], where);
      for (const bad of slips($('ch-plot'))) assert.fail(`${where}: the chart prints “${bad}”`);
    }
    // A pointer over a ribbon: who held each office then, the row under it marked, and no hairline; a click opens the
    // segment's pop-up (its rows as printed, with their requests) and pins nothing.
    setScreen(1440); await page.render(); await idle(8);
    const { m, g } = chartsNow();
    for (const row of g.gov.rows) {
      const sg = row.segs.filter((x) => x.width >= 10).at(-2), at = (sg.x0 + sg.x1) / 2;
      $('ch-plot').fire('pointermove', { clientX: g.x(at), clientY: row.y + row.height / 2, pointerId: 1 });
      const lines = officeTip(m.gov, g.at(g.x(at)), row.key);
      assert.deepEqual(readTip()?.slice(1), lines.map((l) => l.text), row.key);
      assert.ok(lines.find((l) => l.row === row.key).near);
      assert.ok(page.chartsState.cross.every((c) => c.attrs.visibility === 'hidden'), `${row.key}: a hairline over the ribbons`);
      page.closeSheet();
      $('ch-plot').fire('click', { clientX: g.x(at), clientY: row.y + row.height / 2 });
      await idle(4);
      assert.ok($('sheet').classes.has('open'), `${row.key}: no pop-up`);
      assert.ok(sheetHas(officeSheet(m.gov, m.gov.rows.find((r) => r.key === row.key).segs.find((x) => x.key === sg.key))), `${row.key}: the pop-up is not the segment's`);
      const sheet = text($('sheet'));
      const entry = sg.item, urls = row.key === 'president' ? [T.presidents.find((p) => p.id === entry.president).dates.url, entry.party_from.url] : [entry.url];
      for (const u of urls) assert.ok(sheet.includes(`GET ${u}`), `${row.key}: no request for ${u}`);
      assert.equal(page.chartsState.pinned, null, `${row.key}: a click on a ribbon pinned the values`);
      page.closeSheet();
    }
    // A click in the panel pins: the values pinned add a row each for the President, the Senate and the House, each a button that opens the same pop-up; the slider says them.
    const pn = g.panels[0], at = m.gov.rows[0].segs.at(-2).x0 + 200;
    $('ch-plot').fire('click', { clientX: g.x(at), clientY: (pn.frame.top + pn.frame.bottom) / 2 });
    await idle(4);
    // (Read over the days of the values pinned, as their title names them: a balance's day, a fiscal year's twelve months.)
    const pinned = page.chartsState.pinned, office = $('ch-readout').find(withClass('office')), want = officeRows(m.gov, momentOf(m, pinned));
    assert.deepEqual(office.map((r) => [r.attrs['data-row'], text(r.find(withClass('nm'))[0]), r.find(withClass('amt')).map(text), r.find(withClass('per')).map(text)]), want.map((r) => [r.row, r.name, r.parts.map((x) => x.text), r.parts.map((x) => x.period)]));
    assert.equal(office.length, 3);
    for (const [i, r] of want.entries()) for (const [j, x] of r.parts.entries()) { page.closeSheet(); office[i].find(withClass('amt'))[j].fire('click'); await idle(4); assert.ok(sheetHas(officeSheet(m.gov, x.seg)), `${r.row}: the button does not open its pop-up`); }
    page.closeSheet();
    const slider = page.chartsState.at ?? page.chartsState.lead.at(-1);
    assert.ok($('ch-plot').attrs['aria-valuetext'].endsWith(officeWords(m.gov, momentOf(m, slider))), $('ch-plot').attrs['aria-valuetext']);
    // A fiscal year that ran under two Congresses: both, each its own button.
    const fiscal = CATALOG.series.find((d) => d.frequency === 'fiscal_year' && d.kind === 'flow');
    if (fiscal) {
      await page.go({ s: [fiscal.id], cbo: null }); await idle(10);
      const { m: fm, g: fg } = chartsNow(), odd = fm.series[0].points.findLast((x) => x.value !== null && x.inRange && Number(x.period.slice(2)) % 2 === 1 && officeRows(fm.gov, momentOf(fm, x.place.x)).length);
      $('ch-plot').fire('click', { clientX: fg.x(odd.place.x), clientY: (fg.panels[0].frame.top + fg.panels[0].frame.bottom) / 2 }); await idle(4);
      const rows = $('ch-readout').find(withClass('office')), fw = officeRows(fm.gov, momentOf(fm, odd.place.x));
      assert.deepEqual(rows.map((r) => r.find(withClass('amt')).map(text)), fw.map((r) => r.parts.map((x) => x.text)), odd.period);
      assert.ok(fw.find((r) => r.row === 'house').parts.length === 2, `${odd.period}: the House of both Congresses of the fiscal year`);
      // The slider says the same of the fiscal year where the pointer (or the keyboard) is on it.
      $('ch-plot').fire('pointermove', { clientX: fg.x(odd.place.x), clientY: (fg.panels[0].frame.top + fg.panels[0].frame.bottom) / 2, pointerId: 1 });
      const said = officeWords(fm.gov, momentOf(fm, odd.place.x));
      assert.ok(said.includes(' then ') && $('ch-plot').attrs['aria-valuetext'].endsWith(said), $('ch-plot').attrs['aria-valuetext']);
      await page.go({ s: first.s, cbo: first.cbo }); await idle(10);
    }
    // The sources line names whose rows the ribbons are.
    const pills = (await sourcesOn('charts')).map(([k]) => k);
    assert.ok(['House Historian', 'Senate'].every((k) => pills.includes(k)), pills.join(', '));
    await choose('charts');
    // Year by year: the address keeps gov=1; the option is not offered there, and nothing is drawn of it. Over time again: on.
    $('ch-views').children[1].fire('click'); await idle(10);
    assert.deepEqual([page.state.by, page.state.gov, box().hidden, $('ch-plot').find((el) => withClass('rib')(el)).length], ['year', '1', true, 0]);
    assert.match(location.hash, /[?&]by=year&gov=1(&|$)/);
    $('ch-views').children[0].fire('click'); await idle(10);
    assert.deepEqual([page.state.by, page.state.gov, box().hidden, $('ch-gov').checked], ['time', '1', false, true]);
    // Opened again in a new tab: the same chart.
    const hash = location.hash, charts = () => snapshot().filter((line) => line.startsWith('#ch-') && !/^#ch-list /.test(line)).map((line) => line.replace(/ aria-value(now|text)="[^"]*"/g, ''));
    $('ch-readout').find((el) => el.tag === 'button' && withClass('x')(el))[0]?.fire('click');
    await idle(4);
    const here = charts();
    let again;
    await inNewTab('govagain', async (tab) => { await openCharts(tab, hash); await idle(8); again = { hash: location.hash, page: charts(), gov: tab.state.gov }; });
    assert.deepEqual([again.hash, again.gov], [hash, '1']);
    assert.equal(firstDifference(again.page, here), null, `${hash} opened again does not draw the same chart`);
    // Pressed again: gone, from the chart, its tags and the address.
    $('ch-gov').fire('change', { target: { checked: false } }); await idle(8);
    assert.deepEqual([page.state.gov, history.length], [null, steps]);
    assert.doesNotMatch(location.hash, /[?&]gov=/);
    assert.ok(!chartTagWords().includes('Who held office, not who caused the change'));
    assert.equal($('ch-plot').find((el) => withClass('rib')(el)).length, 0);
    assert.ok(first);
  } finally {
    setScreen(1440);
    Object.assign(page.state, { s: null, from: null, to: null, cbo: null, show: 'dollars', by: 'time', sum: null, log: null, gov: null }); await show({ fy: defaultYear });
  }
});

test('the Charts tab without files.terms: no "Who held office" and no By president, and an address that asks for either opens the chart without it and says it is not in the data; nothing breaks', async (t) => {
  if (!CATALOG) return t.skip('there is no charts export');
  const files = index.files;
  try {
    index.files = { ...files, terms: null };
    await inNewTab('noterms', async (tab) => {
      await tab.render();
      history.go('#/charts?by=president&s=payrolls'); await idle(12);
      assert.deepEqual([tab.state.tab, tab.state.by, $('ch-views').children.map((b) => b.attrs['data-by']).includes('president'), $('ch-lines').hidden], ['charts', 'time', false, true]);
      assert.match(text($('toast')), /by=president/);
      assert.doesNotMatch(location.hash, /by=/);
      assert.ok($('ch-plot').find((el) => el.tag === 'path' && withClass('line')(el)).length > 0, 'the chart is not drawn');
      history.go('#/charts?gov=1'); await idle(12);
      assert.deepEqual([tab.state.tab, tab.state.gov, $('ch-gov-box').hidden], ['charts', null, true]);
      assert.match(text($('toast')), /gov=1/);
      assert.doesNotMatch(location.hash, /gov=/);
      assert.ok($('ch-plot').find((el) => el.tag === 'path' && withClass('line')(el)).length > 0, 'the chart is not drawn');
      assert.equal($('ch-plot').find((el) => withClass('rib')(el)).length, 0);
      assert.ok(!chartTagWords().some((w) => /held office/.test(w)));
    }, '#/overview');
  } finally { index.files = files; }
});

test('the Charts tab, By president (spec §4.0, §4.5, W10, W12): offered exactly while index.json names terms.json, the file asked for only once it is pressed; a press in place of the step the address is in, by=president in it, the zoom let go; the default chart says what the view needs and offers series to add; a line a term, the newest and the one before pressed; the lines, words, chips and tags the model\'s at 390 and 1440 pixels, the terms in "Terms ({n})" on a phone with the party buttons outside; "Democratic terms" marks exactly the D terms and a single press clears it; no average, rank or party total in view; the table, the CSV and the values pinned follow the view, each opening its pop-up; a drag zooms in the tab; Over time again', async (t) => {
  const termsPath = fileOf(index, 'terms');
  if (!CATALOG || !termsPath) return t.skip('there is no charts or terms export');
  const offered = (id) => CATALOG.series.some((d) => d.id === id && d.views?.president);
  if (!offered('payrolls')) return t.skip('the catalog offers no jobs series by president');
  const made = [], blob = globalThis.Blob, url = URL.createObjectURL, T = file(termsPath), first = defaultChart(CATALOG);
  const views = () => $('ch-views').children, button = (by) => views().find((b) => b.attrs['data-by'] === by);
  const chips = () => $('ch-lines').find((el) => withClass('ch-line')(el) && !withClass('party')(el)), parties = () => $('ch-lines').children.filter(withClass('party'));
  const pressed = () => chips().filter((b) => b.attrs['aria-pressed'] === 'true').map((b) => b.attrs['data-line']);
  const short = (id) => CATALOG.series.find((d) => d.id === id).short;
  const svg = $('ch-plot');
  try {
    globalThis.Blob = class { constructor(parts, opts) { this.parts = parts; this.type = opts?.type; } };
    URL.createObjectURL = (b) => { made.push(b); return `blob:made-${made.length}`; };
    setScreen(1440);
    // In a new tab, the same file under a path not yet asked for: nothing of it asked for until By president is pressed, then once.
    const files = index.files, fresh = 'made-up/terms-s8.json', freshAsked = () => requested.filter((u) => u.endsWith(fresh)).length;
    try {
      fakes.set(fresh, T); index.files = { ...files, terms: fresh };
      await inNewTab('presasked', async (tab) => {
        await openCharts(tab, '#/charts?s=payrolls'); await idle(8);
        assert.equal(freshAsked(), 0);
        button('president').fire('click'); await idle(12);
        assert.deepEqual([tab.state.by, freshAsked(), Boolean(tab.chartsState.terms?.data), chips().length > 0], ['president', 1, true, true]);
      }, '#/overview');
    } finally { index.files = files; fakes.delete(fresh); }
    // The default chart, zoomed by an address: the view, a step it does not take; the zoom let go.
    await openCharts(page, '#/charts?from=2010');
    const steps = history.length;
    assert.deepEqual([text(button('president')), button('president').attrs['aria-pressed'], button('president').attrs['aria-label']], ['By president', 'false', 'By president']);
    button('president').fire('click');
    await idle(12);
    assert.deepEqual([page.state.by, page.state.from, page.state.to, history.length], ['president', null, null, steps]);
    assert.equal(location.hash, formatRoute(page.state, index));
    assert.match(location.hash, /[?&]by=president(&|$)/);
    assert.deepEqual(views().map((b) => b.attrs['aria-pressed']), ['false', 'false', 'true']);
    // None of the default chart's series suits the view: what it needs, the series to add, and why each is not drawn.
    assert.deepEqual([$('ch-empty').hidden, 'hidden' in $('ch-plot').attrs, $('ch-lines').hidden, $('ch-csv').disabled], [false, true, true, true]);
    assert.equal(text($('ch-empty').children[0]), PRESIDENT_NEED);
    const adds = $('ch-empty').find((el) => 'data-suggest' in el.attrs);
    assert.deepEqual(adds.map((b) => [b.attrs['data-suggest'], text(b), 'disabled' in b.attrs]), PRESIDENT_SUGGEST.filter(offered).map((id) => [id, `Add ${short(id)}`, false]));
    assert.deepEqual(chartTagWords(), first.s.map((id) => `${short(id)}: not drawn by president`));
    adds[0].fire('click');
    await idle(12);
    assert.deepEqual([page.state.s, page.state.by, history.length], [[...first.s, 'payrolls'], 'president', steps]);
    await page.go({ s: ['payrolls'] }); await idle(10);
    for (const width of [390, 1440]) {
      setScreen(width);
      await page.render(); await idle(8);
      const { m, g } = chartsNow(), where = `at ${width}`;
      assert.deepEqual([$('ch-empty').hidden, 'hidden' in $('ch-plot').attrs, $('ch-lines').hidden, $('ch-lines').attrs['aria-label']], [true, false, false, 'Terms'], where);
      assert.deepEqual(views().map(text), width < 760 ? ['Time', 'Years', 'Presidents'] : ['Over time', 'Year by year', 'By president'], where);
      const paths = $('ch-plot').find((el) => el.tag === 'path' && withClass('line')(el));
      assert.deepEqual(paths.map((el) => [el.attrs.d, el.attrs['data-line'], el.attrs.stroke, Number(el.attrs['stroke-width'])]), g.panels.flatMap((pn) => pn.lines.filter((l) => l.d).map((l) => [l.d, l.line, l.color, l.width])), where);
      for (const el of paths) for (const [, x, y] of pathNumbers(el.attrs.d)) if (!(x >= g.left - 0.5 && x <= g.right + 0.5) || (y !== null && !(y >= g.top - 0.5 && y <= g.bottom + 0.5))) assert.fail(`${where}: a line runs outside the plot at ${x},${y}`);
      assert.deepEqual($('ch-plot').find((el) => el.tag === 'text').map(text).sort(), g.texts.map((x) => x.text).sort(), where);
      assert.deepEqual(g.xticks.map((x) => x.text), ['0', '1 yr', '2 yrs', '3 yrs', '4 yrs'], where);
      assert.ok($('ch-plot').find((el) => el.tag === 'text').some((el) => text(el) === 'months since taking office'), where);
      // The party buttons first; then a chip a term, newest first, the newest two pressed; on a phone inside "Terms ({n})".
      assert.deepEqual(parties().map((b) => [b.attrs['data-line'], text(b), b.attrs['aria-pressed']]), m.parties.map((p) => [p.key, p.label, 'false']), where);
      assert.deepEqual(m.parties.map((p) => p.label), ['Democratic terms', 'Republican terms'], where);
      assert.deepEqual(chips().map((b) => [b.attrs['data-line'], text(b), b.attrs['aria-pressed']]), m.lines.map((l) => [l.key, l.label, String(l.pressed)]), where);
      assert.deepEqual(pressed(), m.lines.slice(0, 2).map((l) => l.key), where);
      assert.match(m.lines[0].label, /^\S+ \d{4} · [DR]$/, where);
      const details = $('ch-lines').children.filter((el) => el.tag === 'details');
      if (width < 760) {
        assert.equal(details.length, 1, where);
        assert.equal(text(details[0].children[0]), `Terms (${m.lines.length})`, where);
        assert.ok(chips().every((b) => b.parent.parent === details[0]) && parties().every((b) => b.parent === $('ch-lines')), `${where}: the party buttons are not outside the list of terms`);
      } else assert.deepEqual([details.length, chips().every((b) => b.parent === $('ch-lines'))], [0, true], where);
      // The tags: the model's, the change calculated by OpenGov and a term, not a president's doing, each keeping its rule.
      assert.deepEqual(chartTagWords(), m.tags.map((x) => x.words), where);
      assert.deepEqual(chartTagWords().slice(0, 2), ['Change since the month before each term · calculated by OpenGov', "A term, not a president's doing"], where);
      assert.deepEqual(chartTagProblems(), [], where);
      // No average, rank or party total anywhere in view: the chart, the chips, the tags and their notes.
      const said = [...$('ch-plot').find((el) => el.tag === 'text').map(text), text($('ch-lines')), text($('ch-tags'))].join(' · ');
      assert.doesNotMatch(said, /average|median|\bmean\b|\brank|party total|\btotal\b/i, where);
      for (const bad of slips($('ch-main'))) assert.fail(`${where}: the chart prints “${bad}”`);
      // Over time's options are not offered here.
      assert.deepEqual(['ch-show', 'ch-cbo-box', 'ch-sum-box', 'ch-log-box', 'ch-gov-box'].map((id) => $(id).hidden), [true, true, true, true, true], where);
    }
    // "Democratic terms": exactly the Democratic terms pressed and drawn in a style of their own; a single press clears it.
    setScreen(1440); await page.render(); await idle(8);
    const lines = chartsNow().m.lines, D = lines.filter((l) => l.party === 'D').map((l) => l.key), R = lines.filter((l) => l.party === 'R').map((l) => l.key);
    const styled = () => [...new Set($('ch-plot').find((el) => el.tag === 'path' && withClass('line')(el) && el.attrs.stroke !== 'var(--faint)').map((el) => el.attrs['data-line']))].sort();
    parties()[0].fire('click'); await idle(4);
    assert.deepEqual([pressed(), parties().map((b) => b.attrs['aria-pressed']), page.chartsState.marks], [D, ['true', 'false'], 'party:D']);
    assert.deepEqual(styled(), [...D].sort());
    assert.deepEqual(chartsNow().g.panels[0].labels.map((l) => l.line).sort(), [...D].sort(), 'the Democratic terms are not all labelled');
    chips().find((b) => b.attrs['data-line'] === R[1]).fire('click'); await idle(4);
    assert.deepEqual([pressed(), parties().map((b) => b.attrs['aria-pressed']), page.chartsState.marks], [[R[1]], ['false', 'false'], [R[1]]]);
    // The row is made again at each press: the button pressed keeps the focus.
    assert.equal(document.activeElement, chips().find((b) => b.attrs['data-line'] === R[1]), 'the term pressed lost the focus');
    // "Republican terms", pressed and pressed again: the newest term and the one before once more.
    parties()[1].fire('click'); await idle(4);
    assert.deepEqual([pressed(), styled()], [R, [...R].sort()]);
    parties()[1].fire('click'); await idle(4);
    assert.deepEqual([pressed(), page.chartsState.marks], [lines.slice(0, 2).map((l) => l.key), null]);
    // Single terms: up to four, a fifth refused and said; the address never changes.
    for (const k of [2, 3]) { chips()[k].fire('click'); await idle(4); }
    chips()[4].fire('click'); await idle(4);
    assert.deepEqual([text($('toast')), pressed().length], [MARKS_FULL, MARKS]);
    assert.equal(location.hash, formatRoute(page.state, index), 'a mark changed the address');
    // The table and the CSV follow the view.
    let { m, g } = chartsNow();
    const tb = tableOf(m);
    assert.deepEqual([text($('ch-table').find(tag('caption'))[0]), $('ch-table').find(tag('thead'))[0].find(tag('th')).map(text)], [tb.caption, tb.head]);
    $('ch-csv').fire('click');
    const a = document.body.children.findLast((el) => el.tag === 'a');
    assert.deepEqual([made.at(-1).parts.join(''), a.attrs.download], [csvOf(m), csvName(m)]);
    assert.match(a.attrs.download, /^opengov-president-payrolls-\d{4}-\d{4}\.csv$/);
    // A click pins each labelled term's change there; each opens its pop-up, with both values and the Congress at its start.
    const y = (g.panels[0].frame.top + g.panels[0].frame.bottom) / 2;
    $('ch-plot').fire('click', { clientX: g.x(12.2), clientY: y }); await idle(4);
    const tp = tipAt(m, g.at(g.x(12.2)));
    assert.deepEqual([$('ch-readout').hidden, text($('ch-readout').find(tag('b'))[0])], [false, 'Month 12 in office']);
    assert.deepEqual(tp.title, 'Month 12 in office');
    const amounts = $('ch-readout').find(withClass('amt'));
    assert.equal(amounts.length, tp.rows.filter((r) => r.k >= 0).length);
    amounts[0].fire('click'); await idle(6);
    assert.match(text($('sheet')), /Calculated by OpenGov: \w{3} \d{4} [\d,]+ ÷ \w{3} \d{4} [\d,]+ − 1\./);
    assert.match(text($('sheet')), /Congress at the term's start, the \d+(st|nd|rd|th): House [DR–] · Senate [DR–]\./);
    page.closeSheet?.();
    // A drag keeps its zoom in the tab, in months across; the address unchanged.
    const hash = location.hash, z = zoomRange(m, g.at(g.left + 100), g.at(g.left + 400));
    svg.fire('pointerdown', { ...ptr(), clientX: g.left + 100, clientY: y }); svg.fire('pointermove', { ...ptr(), clientX: g.left + 400, clientY: y }); svg.fire('pointerup', { ...ptr(), clientX: g.left + 400, clientY: y }); svg.fire('click', { clientX: g.left + 400, clientY: y });
    await idle(10);
    assert.deepEqual([location.hash, page.chartsState.zoom, text($('ch-all'))], [hash, [z.x0, z.x1], `${z.a} – ${z.b} · Show all`]);
    assert.match(z.a, /^Month \d+$/);
    // Over time again: in place of the step; the view's zoom, marks and pinned values let go; no zoom in the address.
    button('time').fire('click'); await idle(10);
    assert.deepEqual([page.state.by, history.length, page.chartsState.marks, page.chartsState.zoom, page.chartsState.pinned, $('ch-lines').hidden], ['time', steps, null, null, null, true]);
    assert.doesNotMatch(location.hash, /[?&](by|from|to)=/);
  } finally {
    globalThis.Blob = blob; URL.createObjectURL = url;
    setScreen(1440);
    Object.assign(page.state, { s: null, from: null, to: null, cbo: null, show: 'dollars', by: 'time' }); await show({ fy: defaultYear });
  }
});

// ---- Bills (spec §6.3): Federal | State, the federal list, a bill's page ----

const BILLS = fileOf(index, 'bills') ? file(fileOf(index, 'bills')) : null;
const billRows = () => $('bills-list').find(withClass('bill-row'));
const billsNow = () => billsModel(page.billsState.file, { on: page.billsState.on, query: page.billsState.query, limit: page.billsState.limit });
const levelButton = (key) => $('bills-level').children.find((b) => b.attrs['data-level'] === key);
const chipOf = (id) => $('bills-filters').find(tag('button')).find((b) => b.attrs['data-filter'] === id);
const searchBills = async (q) => { $('bills-search').value = q; $('bills-search').fire('input', { target: { value: q } }); await idle(2); };
const tagWordsOf = (b) => b.children.filter((c) => c instanceof Text).map(text).join('');
/** The tags of an element: each one's words, rule and names, as checkTag reads them, with the note it opens. */
const billTags = (el) => el.find(withClass('tag')).map((b) => ({ b, rule: b.attrs['data-rule'], words: tagWordsOf(b), names: b.attrs['data-names']?.split('|') ?? [], note: el.find((n) => n.attrs.id === b.attrs['aria-controls'])[0] ?? null }));
/** What is wrong on the Bills tab as drawn: a tag that fails its rule or has no note, a sentence of OpenGov's past 25 words, a slip, an instruction to click. */
function billsProblems(where) {
  const problems = [];
  for (const id of ['bills-count', 'bill-page']) for (const t of billTags($(id))) { const bad = checkTag({ rule: t.rule, words: t.words, names: t.names, body: [text(t.note)] }); if (bad || !t.note) problems.push(`${where}: ${bad || `“${t.words}” has no note`}`); }
  for (const run of panelNodes('bills').filter((el) => !(el instanceof Text) && !el.parent).flatMap(ownRuns)) for (const sentence of overlong(run)) problems.push(`${where}: past 25 words: “${sentence}”`);
  for (const id of ['bills-level', 'bills-state', 'bills-none', 'bills-lead', 'bills-count', 'bills-filters', 'bills-list', 'bills-more', 'bill-page']) for (const bad of slips($(id))) problems.push(`${where}: #${id} prints “${bad}”`);
  if (/\b(click|tap)\b/i.test(ownText('bills'))) problems.push(`${where}: an instruction to click or tap`);
  return problems;
}

test('the Bills tab (spec §6.3): Federal | State under the heading; the federal list (its lead, the count with its pop-up and tags, the filters, a row a bill, newest action first, "Show more bills"), the filters and the search drawing it again without touching the address; the sources line names GovInfo', { skip: !BILLS && 'no bills file in data/export' }, async () => {
  try {
    await show({ fy: defaultYear });
    await choose('bills');
    await idle(6);
    const at0 = browser.at, steps = history.length;
    assert.deepEqual([page.state.tab, page.state.level, page.state.bill, location.hash, document.title], ['bills', 'federal', null, '#/bills', 'Bills · OpenGov']);
    // Federal | State: a group of two buttons under the heading, the side on show pressed.
    assert.deepEqual([$('bills-level').attrs.role, $('bills-level').attrs['aria-label'], $('bills-level').hidden], ['group', 'Bills of', false]);
    assert.deepEqual($('bills-level').children.map((b) => [b.attrs['data-level'], text(b), b.attrs['aria-pressed']]), [['federal', 'Federal', 'true'], ['state', 'State', 'false']]);
    assert.deepEqual([$('bills-federal').hidden, $('bills-state').hidden, $('bills-none').hidden, $('bills-index').hidden, $('bill-page').hidden, $('yearpick').hidden], [false, true, true, false, true, true]);
    // The list: the lead, the count (an amount that opens its pop-up), the day saved, and the tags; then the rows.
    const m = billsNow();
    assert.equal(text($('bills-lead')), leadOf(BILLS));
    const count = $('bills-count').find(withClass('amt'))[0];
    assert.equal(text(count), m.count.text);
    assert.ok(text($('bills-count')).includes(asOf(BILLS)), 'the day the copy was saved');
    assert.deepEqual(billTags($('bills-count')).map((t) => [t.rule, t.words, t.b.attrs['aria-expanded'], t.note?.hidden]), [countTag(), stageTag()].map((t) => [t.rule, t.words, 'false', true]));
    count.fire('click'); await idle();
    assert.deepEqual(readSheet(), sheetFor(m.count.sheet));
    assert.match(readSheet().request, /^The requests that list every file, one a kind of measure: GET https:\/\/www\.govinfo\.gov\/bulkdata\/json\/BILLSTATUS\//);
    page.closeSheet();
    assert.deepEqual(billRows().map((a) => a.attrs['data-bill']), m.rows.map((r) => r.id));
    assert.equal(billRows().length, Math.min(BILLS_PAGE, BILLS.bills.length));
    for (const [a, r] of billRows().map((x, i) => [x, m.rows[i]]).slice(0, 20)) {
      assert.equal(a.attrs.href, formatRoute({ ...page.state, bill: r.id }, index), r.id);
      assert.deepEqual(a.children.map((c) => [c.attrs.class, text(c).slice(0, 40)]).slice(0, 2), [['bn', r.label], ['bt printed', r.title.slice(0, 40)]]);
      const meta = text(a.children[2]);
      assert.ok(meta.startsWith(r.stageWords) && meta.includes(r.sponsor) && r.groups.every((g) => meta.includes(g)) && meta.includes('CBO estimate') === r.cbo, `${r.id}: “${meta}”`);
    }
    assert.deepEqual([$('bills-more').hidden, text($('bills-more'))], [BILLS.bills.length <= BILLS_PAGE, 'Show more bills']);
    // The filters: a group a row, each named, a chip a button, none pressed.
    assert.deepEqual($('bills-filters').children.map((g) => [g.attrs.role, g.attrs['aria-label'], g.find(tag('button')).map((b) => [b.attrs['data-filter'], text(b), b.attrs['aria-pressed']])]), filtersOf(BILLS).map((g) => ['group', g.label, g.chips.map((c) => [c.id, c.words, 'false'])]));
    // The sources line: GovInfo.
    assert.deepEqual(await sourcesOn('bills'), [['GovInfo', 'GovInfo.gov (Bill Status, from the U.S. Government Publishing Office with the Library of Congress)']]);
    none(billsProblems('the list'), 'the Bills tab');
    // A filter pressed: the rows that meet it, the count "n of N bills"; another group narrows; pressed again, let go. Never the address or the history.
    const [first] = filtersOf(BILLS), a = first.chips.at(-1).id;
    chipOf(a).fire('click'); await idle();
    assert.deepEqual([chipOf(a).attrs['aria-pressed'], billRows().map((x) => x.attrs['data-bill']), text($('bills-count').find(withClass('amt'))[0])], ['true', billsModel(BILLS, { on: new Set([a]) }).rows.map((r) => r.id), billsModel(BILLS, { on: new Set([a]) }).count.text]);
    assert.match(text($('bills-count').find(withClass('amt'))[0]), /^[\d,]+ of [\d,]+ bills$/);
    const cbo = chipOf('cbo');
    if (cbo) { cbo.fire('click'); await idle(); assert.deepEqual(billRows().map((x) => x.attrs['data-bill']), billsModel(BILLS, { on: new Set([a, 'cbo']) }).rows.map((r) => r.id)); cbo.fire('click'); await idle(); }
    chipOf(a).fire('click'); await idle();
    assert.deepEqual([chipOf(a).attrs['aria-pressed'], billRows().map((x) => x.attrs['data-bill'])], ['false', m.rows.map((r) => r.id)]);
    // The search: a bill's number as it is written finds it; the address does not keep it.
    const b0 = BILLS.bills.find((b) => b.id === m.rows.at(-1).id);
    await searchBills(billLabel(b0));
    assert.deepEqual(billRows().map((x) => x.attrs['data-bill']), [b0.id]);
    await searchBills('no bill has these words zqxj');
    assert.deepEqual([billRows().length, text($('bills-list')), $('bills-more').hidden], [0, 'No bill meets these filters and this search.', true]);
    await searchBills('');
    assert.deepEqual(billRows().map((x) => x.attrs['data-bill']), m.rows.map((r) => r.id));
    assert.deepEqual([location.hash, browser.at, history.length], ['#/bills', at0, steps], 'a filter or the search changed the address');
    // "Show more bills": the next page, the focus on its first row.
    if (!$('bills-more').hidden) {
      $('bills-more').fire('click'); await idle();
      assert.equal(billRows().length, Math.min(2 * BILLS_PAGE, BILLS.bills.length));
      assert.equal(document.activeElement, billRows()[BILLS_PAGE]);
    }
    none(billsProblems('the list, longer'), 'the Bills tab');
    // A middle click, or one with a key held, on a row is the browser's.
    billRows()[0].fire('click', { button: 1 }); billRows()[0].fire('click', { button: 0, metaKey: true }); await idle();
    assert.deepEqual([page.state.bill, location.hash], [null, '#/bills']);
    // The state side: in place of the step; one sentence, no list, no sources. Pressed from the keyboard, the row is made
    // again and the side's button keeps the focus (S9).
    document.activeElement = levelButton('state');
    levelButton('state').fire('click'); await idle(6);
    assert.deepEqual([page.state.level, location.hash, browser.at, history.length], ['state', '#/bills?level=state', at0, steps]);
    assert.deepEqual([$('bills-state').hidden, text($('bills-state')), $('bills-federal').hidden, $('footer-src').hidden, levelButton('state').attrs['aria-pressed']], [false, STATE_LATER, true, true, 'true']);
    assert.equal(document.activeElement, levelButton('state'), 'the side pressed lost the focus');
    none(billsProblems('the state side'), 'the Bills tab');
    document.activeElement = levelButton('federal');
    levelButton('federal').fire('click'); await idle(6);
    assert.deepEqual([page.state.level, location.hash, $('bills-federal').hidden, $('bills-index').hidden, document.activeElement === levelButton('federal')], ['federal', '#/bills', false, false, true]);
  } finally {
    page.billsState.on.clear(); await searchBills('');
    Object.assign(page.state, { level: 'federal', bill: null });
    await show({ fy: defaultYear });
  }
});

test('a bill\'s page (spec §6.3): opened from its row as a step, in place of the list, its heading focused; its number, title, stage (whose pop-up names its GovInfo XML as the request), laws, facts, CBO\'s estimates as links, its text and record, the actions oldest first; Back closes it, and "‹ All bills" goes back to its row', { skip: !BILLS && 'no bills file in data/export' }, async () => {
  try {
    await show({ fy: defaultYear });
    await choose('bills');
    await idle(6);
    // The newest bill with the most of a page to show: one with a CBO estimate and a law, where the list has one.
    const m = billsNow(), withAll = m.rows.find((r) => r.cbo && r.laws.length) ?? m.rows.find((r) => r.cbo) ?? m.rows[0];
    const b = BILLS.bills.find((x) => x.id === withAll.id), v = billView(BILLS, b), at0 = browser.at;
    globalThis.scrollY = 600;
    billRows().find((a) => a.attrs['data-bill'] === b.id).fire('click', { button: 0 }); await idle(6);
    assert.deepEqual([page.state.bill, location.hash, browser.at, globalThis.scrollY, document.title], [b.id, `#/bills?bill=${b.id}`, at0 + 1, 0, `${v.label} · Bills · OpenGov`]);
    assert.deepEqual([$('bills-index').hidden, $('bill-page').hidden, $('bills-level').hidden], [true, false, true]);
    assert.equal(document.activeElement, page.billsState.heading);
    assert.deepEqual([page.billsState.heading.tag, page.billsState.heading.attrs.id, text(page.billsState.heading)], ['h3', 'bill-h', v.title]);
    assert.equal($('bill-page').attrs['aria-labelledby'], 'bill-h');
    const pg = $('bill-page'), kids = pg.children;
    assert.deepEqual([text(kids[0]), text(kids[1])], ['‹ All bills', `${v.label}${v.congress}`]);
    const stage = kids[3];
    assert.deepEqual([text(stage.children[0]), stage.children[0].attrs.class], [v.stage.words, 'amt']);
    if (v.laws.length) assert.ok(text(stage).includes(v.laws.join(', ')), 'the law number');
    assert.deepEqual(pg.find(tag('dt')).map(text), v.facts.map(([k]) => k));
    assert.deepEqual(pg.find(tag('dd')).map((dd) => text(dd).replace(/Cosponsors calculated by OpenGovi.*$/, '')), v.facts.map(([, w]) => w));
    // CBO's estimates: a link each, "CBO cost estimate, {date}, {version} ↗", its title as printed under it; never an amount.
    const cboLinks = pg.find(tag('a')).filter((a) => /^CBO cost estimate, /.test(text(a)));
    assert.deepEqual(cboLinks.map((a) => [a.attrs.href, text(a), a.attrs.target]), v.cbo.map((c) => [c.url, c.words, '_blank']));
    assert.deepEqual(cboLinks.map((a) => text(a.parent.find(tag('small'))[0] ?? { textContent: '' })), v.cbo.map((c) => c.title));
    // Its text and its record on GovInfo, and the pop-up.
    const links = pg.find(withClass('links'))[0];
    assert.deepEqual(links.find(tag('a')).map((a) => [a.attrs.href, text(a)]), [...(v.text ? [[v.text.url, v.text.words]] : []), [b.verify_url, 'Its Bill Status record on GovInfo.gov ↗']]);
    // The actions, oldest first; the one that decides the stage marked.
    const items = pg.find(withClass('timeline'))[0].children;
    assert.deepEqual(items.map((li) => [text(li.find(tag('time'))[0]), text(li.find(withClass('printed'))[0]), li.attrs.class === 'decides']), v.actions.map((x) => [x.when, x.words, x.decides]));
    if (b.stage_date && b.stage !== 'introduced') assert.ok(items.some((li) => li.attrs.class === 'decides'), 'no action is marked as deciding the stage');
    // The stage, the cosponsors and "Where this page comes from" each open the bill's pop-up, which names its GovInfo XML as the request.
    for (const opener of [stage.children[0], pg.find(tag('dd'))[2].find(withClass('amt'))[0], links.find(withClass('amt'))[0]]) {
      opener.fire('click'); await idle();
      assert.deepEqual(readSheet(), sheetFor(v.sheet));
      assert.equal(readSheet().request, `The request that returns it: GET ${b.verify_url}`);
      page.closeSheet();
    }
    assert.deepEqual(billTags(pg).map((t) => [t.rule, t.words]), v.tags.map((t) => [t.rule, t.words]));
    none(billsProblems(`${b.id}'s page`), 'a bill\'s page');
    // Back closes it: the list again, where the reader was.
    history.back(); await idle(6);
    assert.deepEqual([page.state.bill, location.hash, $('bill-page').hidden, $('bills-index').hidden, $('bills-level').hidden, document.title, globalThis.scrollY], [null, '#/bills', true, false, false, 'Bills · OpenGov', 600]);
    history.forward(); await idle(6);
    assert.deepEqual([page.state.bill, $('bill-page').hidden], [b.id, false]);
    // "‹ All bills": a step to the list, the focus on the bill's row.
    const before = browser.at;
    $('bill-page').children[0].fire('click'); await idle(6);
    assert.deepEqual([page.state.bill, location.hash, browser.at, $('bills-index').hidden], [null, '#/bills', before + 1, false]);
    assert.equal(document.activeElement?.attrs?.['data-bill'], b.id);
  } finally {
    Object.assign(page.state, { level: 'federal', bill: null });
    globalThis.scrollY = 0;
    await show({ fy: defaultYear });
  }
});

test('Bills from an address: the state side opens as it is; a bill the data does not have opens the list and says so once; notes=open draws a bill\'s tags open; an export with no bills file says federal bills are coming, and a file that cannot be loaded says so; a made-up file: a law no action dates, and never a CBO amount', async () => {
  // The state side: its sentence, and the federal file not asked for.
  await inNewTab('billsstate', async () => {
    await idle(8);
    assert.deepEqual([location.hash, history.length, $('toast').hidden, $('bills-state').hidden, text($('bills-state')), $('bills-federal').hidden, $('footer-src').hidden], ['#/bills?level=state', 1, true, false, STATE_LATER, true, true]);
    assert.deepEqual($('bills-level').children.map((b) => b.attrs['aria-pressed']), ['false', 'true']);
  }, '#/bills?level=state');
  if (BILLS) {
    const congress = BILLS.congress, absent = `${congress}-hr-${Math.max(...BILLS.bills.filter((b) => b.type === 'hr').map((b) => b.number)) + 1}`;
    await inNewTab('billgone', async () => {
      await idle(8);
      assert.deepEqual([location.hash, history.length, $('bills-index').hidden, $('bill-page').hidden, $('toast').hidden, text($('toast'))], ['#/bills', 1, false, true, false, `Part of this link is not in the data: ${absent}.`]);
    }, `#/bills?bill=${absent}`);
    const id = billsModel(BILLS).rows[0].id;
    await inNewTab('billnotes', async () => {
      await idle(8);
      const tags = billTags($('bill-page'));
      assert.ok(tags.length >= 2, `${tags.length} tags`);
      for (const t of tags) assert.deepEqual([t.b.attrs['aria-expanded'], t.note?.hidden], ['true', false], t.words);
      assert.equal(location.hash, `#/bills?bill=${id}&notes=open`);
      none(billsProblems('notes=open'), 'a bill\'s page with its notes open');
    }, `#/bills?bill=${id}&notes=open`);
  }
  const files = index.files;
  try {
    // No bills file: the federal side says what is coming; no list, no sources; the state side as ever.
    index.files = Object.fromEntries(Object.entries(files).filter(([k]) => k !== 'bills'));
    await show({ fy: defaultYear, tab: 'bills' }); await idle(6);
    assert.deepEqual([$('bills-none').hidden, text($('bills-none')), $('bills-index').hidden, $('footer-src').hidden, $('bills-level').hidden], [false, FEDERAL_LATER, true, true, false]);
    none(billsProblems('no bills file'), 'the Bills tab with no bills file');
    // A file that cannot be loaded.
    index.files = { ...files, bills: 'made-up/no-such-bills.json' };
    await show({ fy: defaultYear, tab: 'bills' }); await idle(6);
    assert.deepEqual([$('bills-none').hidden, text($('bills-none')), $('bills-index').hidden, $('footer-src').hidden], [false, FEDERAL_FAILED, true, true]);
    // A made-up file: a law Bill Status lists with no action that records it, and a CBO estimate whose entry carries amounts.
    const act = (date, type, code, words) => ({ date, type, code, text: words });
    const one = (number, over) => ({ id: `120-hr-${number}`, type: 'hr', number, title: `A made-up bill ${number}`, introduced: '2027-01-10', origin_chamber: 'House', sponsor: { name: `Rep. Made, Up [R-ZZ-${number}]`, party: 'R', state: 'ZZ', district: number }, cosponsors: 3, committees: ['hswm00'], policy_area: 'Taxation', stage: 'introduced', stage_date: '2027-01-10', latest_action: { date: '2027-01-10', text: 'Introduced in House' }, actions: [act('2027-01-10', 'IntroReferral', '1000', 'Introduced in House')], laws: [], cbo: [], text_url: null, verify_url: `https://www.govinfo.gov/bulkdata/BILLSTATUS/120/hr/BILLSTATUS-120hr${number}.xml`, raw_path: 'data/raw/govinfo_billstatus/120-hr.json', sha256: 'cd'.repeat(32), last_modified: '01-Mar-2027 09:00', ...over });
    const MADE = { schema: 1, congress: 120, data_changed_at: '2027-03-02T00:00:00.000Z', source: { key: 'govinfo_billstatus', title: 'Bill Status (BILLSTATUS)', publisher: 'U.S. Government Publishing Office, with the Library of Congress', terms: 'public domain (17 U.S.C. 105)', listing_urls: ['https://www.govinfo.gov/bulkdata/json/BILLSTATUS/120/hr'] }, selection: 'A bill or joint resolution of the 120th Congress is kept when any of these holds.', stage_rule: 'made up', counts: { listed: 9, read: 9, selected: 2 }, committees: { hswm00: { name: 'Ways and Means Committee', chamber: 'House' } },
      bills: [
        one(5, { stage: 'law', stage_date: null, laws: [{ type: 'public', number: '120-9' }], latest_action: { date: '2027-02-01', text: 'Became Public Law No: 120-9.' }, cbo: [{ date: '2027-01-30T22:00:00Z', title: 'H.R. 5, the Made&#039;Up Act', version: 'As ordered reported by the Committee on Ways and Means', url: 'https://www.cbo.gov/publication/99999', cost: 987654321, amount: '$4.56 billion', deficit: -123 }] }),
        one(6),
      ] };
    fakes.set('made-up/bills-120.json', MADE);
    index.files = { ...files, bills: 'made-up/bills-120.json' };
    await show({ fy: defaultYear, tab: 'bills' }); await idle(6);
    assert.deepEqual(billRows().map((a) => a.attrs['data-bill']), ['120-hr-5', '120-hr-6']);
    assert.ok(text(billRows()[0]).includes('Became law · no action gives the day (Public Law 120-9)'), text(billRows()[0]));
    assert.equal(text($('bills-count').find(withClass('amt'))[0]), '2 bills');
    billRows()[0].fire('click', { button: 0 }); await idle(6);
    const pg = $('bill-page');
    assert.deepEqual([text(pg.children[3].children[0]), pg.find(withClass('decides')).length], ['Became law · no action gives the day', 0]);
    assert.deepEqual(pg.find(tag('a')).filter((a) => /^CBO/.test(text(a))).map(text), [`CBO cost estimate, Jan 30, 2027, As ordered reported by the Committee on Ways and Means\u00a0↗`]);
    assert.ok(text(pg).includes("H.R. 5, the Made'Up Act"), 'the CBO title as it reads');
    assert.ok(text(pg).includes('Bill Status links no text for it yet.'));
    const all = text(pg) + text($('bills-count')) + text($('bills-list'));
    for (const amount of ['987654321', '987,654,321', '4.56', '$', '123']) assert.ok(!all.includes(amount), `“${amount}” is on the page`);
    pg.children[3].children[0].fire('click'); await idle();
    assert.ok(!JSON.stringify(readSheet()).includes('987') && !readSheet().amount.includes('$'), 'an amount of CBO\'s in the pop-up');
    assert.deepEqual(readSheet().chips.slice(0, 2), ['No action gives the day', "Stage: OpenGov's reading"]);
    page.closeSheet();
    none(billsProblems('made up'), 'the made-up bills');
  } finally {
    index.files = files;
    Object.assign(page.state, { level: 'federal', bill: null });
    await show({ fy: defaultYear });
  }
});

test('Bills at 390 pixels: nothing wider than the screen; each group of filters a row that scrolls sideways, a row a bill in one column, a bill\'s facts and actions in one column', () => {
  const phone = [...css.matchAll(/@media \(max-width: 759px\) \{\n([^@]*?)\n {2}\}/g)].map((m) => m[1]).find((b) => b.includes('.bf'));
  assert.ok(phone, 'no phone rules for Bills');
  assert.match(phone, /#bills-search \{ flex: 1 1 100%; \}/);
  assert.match(phone, /\.bf \{ flex-wrap: nowrap; overflow-x: auto;/);
  assert.match(phone, /a\.bill-row \{ grid-template-columns: minmax\(0, 1fr\);/);
  assert.match(phone, /\.bill dl \{ grid-template-columns: minmax\(0, 1fr\);/);
  assert.match(phone, /\.timeline li \{ grid-template-columns: minmax\(0, 1fr\); \}/);
  // Every grid and row of the tab can shrink: a column of minmax(0, …), and long words broken anywhere.
  assert.match(css, /\n\s*\.bf \{[^}]*min-width: 0;/);
  assert.match(css, /\n\s*\.bill-row \.bt \{[^}]*min-width: 0;[^}]*overflow-wrap: anywhere;/);
  assert.match(css, /\n\s*\.bill dd \{[^}]*min-width: 0;[^}]*overflow-wrap: anywhere;/);
  assert.match(css, /\n\s*#bills-search \{[^}]*min-width: 0;/);
});
