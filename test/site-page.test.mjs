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
import { money, dollars } from '../web/lib.js';
import { topView, resolve, printed, bars, requestLine, headLines, headline, gapCaption, debtMoves, of100 } from '../web/views.js';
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

// The elements index.html itself has: those with an id, and the buttons that switch grouping and measure.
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
    if ('data-group' in attrs || 'data-mode' in attrs) switches.push(el);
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
const REACH = 'state, render, drawFlow, openSheet, closeSheet, tip, mainFlow, stateFlow, budgetFlow, mapState, stateView';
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
const hrefsOf = (parts) => (parts ?? []).filter((x) => typeof x !== 'string').map((x) => x.attrs.href);
const withClass = (name) => (el) => el.cls.split(' ').includes(name);
const tag = (name) => (el) => el.tag === name;

/** The pop-up as a reader sees it. */
function readSheet() {
  const sheet = $('sheet'), part = (name) => sheet.children.filter(withClass(name));
  const lines = part('src'), isRequest = (el) => el.find(tag('code')).length > 0;
  const list = part('bars')[0];
  return {
    open: sheet.classList.contains('open'),
    label: text(part('top')[0]), amount: text(part('amount')[0]), chips: part('chips')[0].children.map(text), desc: text(part('desc')[0]),
    bars: list ? list.children.map((row) => [text(row.find(tag('span'))[0]), text(row.find(tag('b'))[0])]) : null,
    source: text(lines.find((el) => !isRequest(el))), links: lines.filter((el) => !isRequest(el)).flatMap((el) => el.find(tag('a')).map((a) => a.attrs.href)),
    request: text(lines.find(isRequest)),
  };
}
/** What the pop-up must show for what it is handed: openSheet's arguments, taken field by field. */
function sheetFor({ label, value, share = null, shareText, ch = null, desc, list, chips, src, req, reqNote }) {
  const b = bars(list), r = requestLine({ req, reqNote });
  return {
    open: true, label, amount: money(value),
    chips: chips ?? [share !== null ? shareText ?? of100(share) : null, ch].filter(Boolean),
    desc: desc || null,
    bars: b ? [...b.shown.map((x) => [x.label, money(x.value)]), ...(b.more ? [[b.more.label, money(b.more.value)]] : [])] : null,
    source: src ? textOf(src) : null, links: hrefsOf(src),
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
function checkFlow(fx, top, where, problems, path = []) {
  fx.path = [...path];
  page.drawFlow(fx);
  const view = resolve({ top, path: [...path] });
  const at = `${where} / ${view.crumbs.join(' / ') || 'top'}`;
  const svg = $(fx.svg), narrow = Math.max(340, screen.width) < 760;
  // The heading: the source on the left, the amount the level breaks down in the middle, what the parts are on the right.
  const heads = svg.find(withClass('colhead'));
  same(problems, at, 'the left heading', heads[0].find(tag('tspan')).length ? heads[0].find(tag('tspan')).map(text) : [text(heads[0])], headLines(view.headL, narrow));
  same(problems, at, 'the amount in the heading', svg.find(withClass('ctotal')).map(text), [money(view.centerValue)]);
  same(problems, at, 'the right heading', text(heads[1]), view.headR);
  if (!view.headL || !view.headR) problems.push(`${at}: a column has no heading`);
  // Above the diagram: where the reader is, and the note.
  same(problems, at, 'the note', text($(fx.trail).find(withClass('note'))[0]), view.note ?? null);
  same(problems, at, 'the trail', $(fx.trail).find(withClass('here')).map(text), view.crumbs.slice(-1));
  same(problems, at, 'the buttons of the trail', $(fx.trail).find(tag('button')).map(text), view.crumbs.length ? [`← ${fx.root}`, ...view.crumbs.slice(0, -1)] : []);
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
    same(problems, here, 'the pop-up', readSheet(), sheetFor({ label: n.label, value: p.sheet, share: p.shareText ? p.share : null, shareText: p.shareText, ch: n.ch, desc: n.desc, list: n.list, src: n.src, req: n.req, reqNote: n.reqNote }));
    page.closeSheet();
  });
  for (const bad of [...slips(svg), ...slips($(fx.trail))]) problems.push(`${at}: the page prints “${bad}”`);
  let levels = 1;
  for (const n of view.R) if (n.kids) levels += checkFlow(fx, top, where, problems, [...path, n.id]);
  fx.path = [];
  return levels;
}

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
const federal = (fy, group) => { const info = index.fiscal_years.find((y) => y.fiscal_year === fy); return () => topView(file(`fiscal-years/${fy}.json`), info.detail_file ? file(info.detail_file) : null, group, debtBefore(fy)); };
const finished = index.fiscal_years.filter((y) => y.complete);

/** The two lines of the chart of the gap as drawn, money out and money in: for each, the place of every finished year's point, oldest first. */
function chartLines() {
  const points = (path) => [...path.attrs.d.matchAll(/[ML]([\d.]+),([\d.]+)/g)].map(([, x, y]) => ({ x: Number(x), y: Number(y) }));
  const lines = $('trend').find((el) => el.tag === 'path' && el.attrs.fill === 'none');
  // Money out is drawn in the colour of borrowing, as the headline number "Borrowed" is; money in is the other line.
  const out = lines.find((el) => el.attrs.stroke === THEME[document.documentElement.dataset.theme]['--borrow']);
  return { out: out ? points(out) : [], in: points(lines.find((el) => el !== out) ?? { attrs: { d: '' } }) };
}
// Node cannot measure text. In Chrome on macOS the ten characters of "Out $7.40T" are 84.3 pixels wide at the size the
// stylesheet gives them, 0.56 of the font size each (2 December 2026). Other system fonts are wider, so a label is
// allowed 0.63 of the font size for each character.
const LABEL_SIZE = Number(/#trend \.big \{[^}]*font-size: (\d+)px/.exec(css)[1]), widthOf = (words) => words.length * 0.63 * LABEL_SIZE;

/**
 * The chart of the gap, as drawn at the width of the screen: its two lines, the labels at their ends, the years under
 * it, and what pointing at it gives. Everything is read from the chart itself, so the test does not repeat its layout.
 */
function checkChart(where, problems, fy = page.state.fy) {
  const chart = $('trend'), hit = chart.children.at(-1), lines = chartLines(), moves = debtMoves(finished), last = finished.at(-1);
  const wide = Number(chart.attrs.viewBox.split(' ')[2]);
  // One point for each finished year on each line, oldest on the left, and never lower on the chart for a larger amount.
  for (const [name, key] of [['out', 'outlays'], ['in', 'receipts']]) {
    const line = lines[name];
    if (line.length !== finished.length) { problems.push(`${where}: the line of money ${name} has ${line.length} points for ${finished.length} finished years`); return; }
    line.forEach((p, i) => { if (i && p.x <= line[i - 1].x) problems.push(`${where}: on the line of money ${name}, ${finished[i].fiscal_year} is not to the right of the year before`); });
    const byAmount = finished.map((row, i) => [row[key], line[i].y, row.fiscal_year]).sort((a, b) => a[0] - b[0]);
    byAmount.forEach(([, y, fy], i) => { if (i && y > byAmount[i - 1][1]) problems.push(`${where}: on the line of money ${name}, ${fy} is drawn lower than ${byAmount[i - 1][2]}, which was less`); });
  }
  finished.forEach((row, i) => {
    // The two lines share one scale and one place for each year: the line of money out is the higher one in a year with a gap.
    if (lines.out[i].x !== lines.in[i].x || (lines.out[i].y < lines.in[i].y) !== (row.outlays > row.receipts)) problems.push(`${where}: in ${row.fiscal_year} the two lines do not show ${money(row.outlays)} out against ${money(row.receipts)} in`);
    // Pointing at a year gives that year's money in and out, its gap, and how total debt moved.
    hit.fire('pointermove', { clientX: lines.out[i].x, clientY: 100 });
    same(problems, `${where} / chart at ${row.fiscal_year}`, 'the tooltip', readTip(), [`${row.fiscal_year}: in ${money(row.receipts)}, out ${money(row.outlays)}`, `${row.balance < 0 ? 'Gap' : 'Surplus'} ${money(Math.abs(row.balance))}`, ...(moves[row.fiscal_year] ? [`Total debt ${moves[row.fiscal_year]}`] : [])]);
  });
  // The year on show is marked by a dashed line across its gap, from its point on one line to its point on the other. A year in progress is not on the chart and has no mark.
  const marks = chart.find((el) => el.tag === 'line' && 'stroke-dasharray' in el.attrs).map((el) => ['x1', 'x2', 'y1', 'y2'].map((k) => Number(Number(el.attrs[k]).toFixed(1)))), on = finished.findIndex((row) => row.fiscal_year === fy);
  same(problems, where, `the mark of the year on show, ${fy}`, marks, on < 0 ? [] : [[lines.out[on].x, lines.out[on].x, lines.out[on].y, lines.in[on].y]]);
  // The years under the chart: each stands under its own year's point, so pointing at the chart above it gives that year. The newest finished year has one.
  const yearLabels = chart.find((el) => el.tag === 'text' && !withClass('big')(el));
  for (const label of yearLabels) {
    hit.fire('pointermove', { clientX: Number(label.attrs.x), clientY: 100 });
    same(problems, `${where} / chart`, `the year the chart gives above the label “${text(label)}”`, readTip()?.[0].split(':')[0], text(label));
  }
  if (!yearLabels.some((label) => text(label) === String(last.fiscal_year))) problems.push(`${where}: the newest finished year, ${last.fiscal_year}, has no label under the chart`);
  hit.fire('pointerleave');
  same(problems, where, 'the tooltip once the pointer has left the chart', readTip(), null);
  // At the right-hand end: what the newest finished year paid out and took in, each beside the end of its own line, and all of it on the page.
  const ends = chart.find(withClass('big'));
  same(problems, where, 'the labels at the end of the chart', ends.map(text), [`Out ${money(last.outlays)}`, `In ${money(last.receipts)}`]);
  ends.forEach((label, i) => {
    const own = lines[i ? 'in' : 'out'].at(-1), other = lines[i ? 'out' : 'in'].at(-1), y = Number(label.attrs.y), x = Number(label.attrs.x);
    if (Math.abs(y - own.y) > Math.abs(y - other.y) && own.y !== other.y) problems.push(`${where}: the label “${text(label)}” is beside the end of the other line`);
    if (x < own.x) problems.push(`${where}: the label “${text(label)}” starts left of the end of its line`);
    if (x + widthOf(text(label)) > wide) problems.push(`${where}: the label “${text(label)}” starts ${(wide - x).toFixed(1)} pixels from the right edge of a chart ${wide} wide, and needs about ${widthOf(text(label)).toFixed(1)}`);
  });
}

/** The top of the page for the year on show: title, headline numbers and their pop-ups, the year buttons, and the chart of the gap. */
function checkTop(year, where, problems) {
  const fy = year.fiscal_year, spent = year.figures['outlays.total'].value;
  // The title is the amount in the middle of the diagram, with its unit written out.
  same(problems, where, 'the title', $('title').children.map(text), [`Where ${money(spent).replace('T', ' trillion').replace('B', ' billion')} went`, '', `${fy}${year.complete ? '' : ', so far'}`]);
  const kpis = headline(year, debtBefore(fy));
  same(problems, where, 'the headline numbers', $('kpis').children.map((b) => b.children.map(text)), kpis.map((k) => [k.label, ...(k.when ? [k.when] : []), k.text]));
  $('kpis').children.forEach((button, i) => {
    button.fire('click');
    same(problems, `${where} / ${kpis[i].label}`, 'the pop-up', readSheet(), sheetFor(kpis[i].sheet));
    page.closeSheet();
  });
  same(problems, where, 'the year buttons', $('years').children.map((b) => [text(b), b.attrs['aria-current'] ?? null]), index.fiscal_years.map((y) => [y.complete ? String(y.fiscal_year) : `${y.fiscal_year} so far`, y.fiscal_year === fy ? 'true' : null]));
  same(problems, where, 'the sentence over the chart of the gap', text($('timecap')), gapCaption(finished, year));
  checkChart(where, problems, fy);
  for (const id of ['title', 'kpis', 'years', 'trend', 'timecap']) for (const bad of slips($(id))) problems.push(`${where}: #${id} prints “${bad}”`);
}

test('every federal diagram, in every year and both groupings: the page prints the heading, numbers, tooltips and pop-ups the view gives, at every level', async () => {
  const problems = [];
  let levels = 0;
  for (const fy of years) for (const group of ['purpose', 'agency']) {
    await show({ fy, group });
    checkTop(file(`fiscal-years/${fy}.json`), `${fy} by ${group}`, problems);
    const n = checkFlow(page.mainFlow, federal(fy, group), `${fy} by ${group}`, problems);
    assert.ok(n >= 1 + (group === 'agency' ? 1 : 0), `${fy} by ${group}: only ${n} levels were drawn`);
    levels += n;
  }
  assert.ok(levels > years.length * 2, 'no level below the top was reached');
  none(problems, 'the page does not print what the view gives');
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
    const rows = file(`states/${defaultYear}.json`).states.filter((st) => outlineId(st.name)), problems = [];
    checkMap($('mapstage'), rows, [], mode, `after pressing ${mode}`, problems);
    none(problems, 'the map does not show the measure its button names');
    assert.ok(text($('landcap')).startsWith(mode === 'total' ? 'Federal money by state' : 'Federal money per resident'), text($('landcap')));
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

// ---- 3. The maps ----------------------------------------------------------------------------------

const NO_DATA = 'var(--line)';
const isHatch = (fill) => /^url\(#below-/.test(fill ?? '');
const isColour = (fill) => /^rgb\(/.test(fill ?? '');
/** How bright a colour of the dark scale is. The scale runs from dark to bright, so more money never has a lower number. */
const brightness = (fill) => fill.match(/\d+/g).map(Number).reduce((a, b) => a + b, 0);
const formatFor = (mode) => (v) => (mode === 'total' ? money(v) : dollars(v));
const measure = (mode) => (mode === 'total' ? 'amount' : 'per_person');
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
    const outlined = data.states.filter((st) => outlineId(st.name)), off = data.states.filter((st) => !outlineId(st.name));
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
        assert.deepEqual(readSheet().chips, [`${dollars(dc.per_person)} per person`, `#${ranked.indexOf(dc) + 1} of ${ranked.length} by total`]);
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
  const numbers = [['Federal money', money(st.amount), award], ['Per person', dollars(st.per_person), award]];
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
      same(problems, `${where} / ${row.name}`, 'the pop-up', sheet, sheetFor(countySheet({ ...row, value: row[key], rank: Number(m[1]), of: Number(m[2]) }, st, fy, counties, mode)));
    };
    if (countyPlan(st, fy, rows) === 'list') {
      const lines = rows.filter((r) => typeof r[key] === 'number').sort((a, b) => b[key] - a[key]), bars = stage.find(withClass('bar'));
      same(problems, where, 'the list of counties', bars.map((b) => [text(b.find(tag('span'))[0]), text(b.find(tag('b'))[0])]), lines.map((r) => [r.name, format(r[key])]));
      same(problems, where, 'the note under the list', note, countyNote(st, fy, rows, (k) => !k.endsWith('000'), { plan: 'list', mode }).text);
      if (stage.find(tag('svg')).length) problems.push(`${where}: a map is drawn where the list belongs`);
      if (bars.length === lines.length) bars.forEach((b, i) => checkPick(b, lines[i], values(lines)));
      // A row of the list is a button: the keyboard reaches it, and Enter or Space opens what a click opens.
      for (const key of ['Enter', ' ']) if (bars.length && bars.length === lines.length) { bars[0].fire('keydown', { key }); same(problems, where, `the pop-up of the first row of the list after ${key === ' ' ? 'Space' : key}`, [bars[0].attrs.tabindex, readSheet().open, readSheet().label], ['0', true, `${lines[0].name}, ${st.name}`]); page.closeSheet(); }
    } else {
      const has = outlinedCounties(rows), drawn = rows.filter((r) => has(r.key));
      const hatched = checkMap(stage, drawn, [], mode, `${where} counties`, problems);
      const expected = countyNote(st, fy, rows, has, { mode, capped: capOf(drawn, key), format });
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
