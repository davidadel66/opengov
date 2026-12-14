// The ⓘ and the tag. An ⓘ is a small round button that opens a note inline, under the block it sits beside: words
// about the block, never one number's provenance (an underlined amount opens that, in the pop-up). A tag is a pill whose
// visible words are what must be read even with every note closed (`≠ $74.9M`, `CBO projection · not money spent`,
// `In dollars`); it is one button with the note behind it, so the words stay in view while the note opens and closes.
// Every rule a tag's words must keep is in RULES, which test/site-info.test.mjs and test/site-page.test.mjs use too.
// The handlers are attached as each button is made (with h()); nothing here looks an element up by its id.

import { h } from './lib.js';

/** A dollar amount as the site prints one: "$74.9M", "−$1.24B", "$3,566.56", "$0.04". */
const AMOUNT = /−?\$\d[\d,]*(\.\d+)?[KMBT]?/;
const GAP_WORDS = ['≠', 'differs', 'exceed', 'below zero', 'subtracted', 'drawn to', 'rounding', 'not drawn', 'not linked', 'no county', 'off by'];
const has = (words, phrase) => words.toLowerCase().includes(phrase.toLowerCase());

/**
 * What a tag's visible words must hold, by its rule: [what it is used for, the test]. `names` are the measures,
 * compilers, dates or phrases a tag must name (rules measure, date and scope).
 */
export const RULES = {
  gap: ['parts that miss a total; tables or compilers that differ; something not drawn', (w) => AMOUNT.test(w) && GAP_WORDS.some((p) => w.includes(p))],
  projection: ['anything from CBO', (w) => w.includes('not money spent')],
  request: ["the President's request; OMB's estimate", (w) => w.includes('not law and not money spent')],
  measure: ['two measures or compilers side by side', (w, names) => names.length >= 2 && names.every((n) => w.includes(n))],
  date: ['two dates in one block', (w, names) => names.length >= 2 && names.every((n) => w.includes(n))],
  kept: ['a block that stays in dollars in a converted mode', (w) => has(w, 'in dollars')],
  asis: ['a Charts series the amounts choice does not convert', (w) => w.includes('not converted')],
  late: ['unsettled or partial figures', (w) => w.includes('Not final') || w.includes('so far')],
  scope: ['what a total covers', (w, names) => names.length >= 1 && names.every((n) => w.includes(n))],
  absent: ['a break in a line; an empty projection band', (w) => w.includes('not drawn') || w.includes('No CBO projection')],
  calc: ['calculated by OpenGov', (w) => w.includes('calculated')],
  timing: ['when a period begins or a payment falls', (w) => /began under|calendar shifts/.test(w)],
  scale: ['a log scale', (w) => /log scale/i.test(w)],
  office: ['who held office, drawn beside a chart', (w) => /not who caused|not a president's doing/.test(w)],
};

/** What is wrong with a tag, or '' when nothing is: an unknown rule, no words, words that fail the rule, or no note behind it. */
export function checkTag(tag) {
  const rule = RULES[tag?.rule];
  if (!rule) return `the rule “${tag?.rule}” is not one of RULES`;
  const words = String(tag.words ?? '');
  if (!words.trim()) return 'the tag has no words';
  if (!rule[1](words, tag.names ?? [])) return `“${words}” does not keep the rule “${tag.rule}”${tag.names ? ` (names: ${tag.names.join(', ')})` : ''}`;
  if (tag.body !== undefined && !bodyText(tag.body).trim()) return `“${words}” has nothing behind it`;
  return '';
}
/** The words of a note's parts: strings, and amounts ({ text }) or elements (their text). */
export const bodyText = (body) => (Array.isArray(body) ? body : [body]).map((p) => (p === null || p === undefined ? '' : typeof p === 'string' ? p : p.textContent ?? p.text ?? '')).join('');

/**
 * Opening and closing a note: its trigger says whether it is open (aria-expanded), and the note is shown or hidden.
 * Escape on the trigger or inside the note closes it and gives the focus back to the trigger.
 */
function wire(button, body, open) {
  const set = (on) => { body.hidden = !on; button.setAttribute('aria-expanded', String(on)); };
  const close = () => { set(false); button.focus?.(); };
  set(open);
  button.addEventListener('click', () => set(Boolean(body.hidden)));
  const escape = (e) => { if (e.key === 'Escape' && !body.hidden) { e.preventDefault?.(); e.stopPropagation?.(); close(); } };
  button.addEventListener('keydown', escape);
  body.addEventListener('keydown', escape);
  // On a touch screen there is no Escape: a × in the note closes it. It draws its × with the stylesheet, so the note's words are its own.
  body.closer = h('button', { type: 'button', class: 'info-x', 'aria-label': 'Close note', onclick: close });
  body.append(body.closer);
  return button;
}

/**
 * An ⓘ and the note it opens: [button, note]. The note is `div.info.<cls>#<id>[role=note]`, holding `body` (strings and
 * elements), hidden until opened (`open` draws it open: the address's notes=open). `buttonId` names the button where the
 * page refers to it (#measure-i).
 */
export function infoPair({ topic, body, cls = 'note', id, buttonId = null, open = false }) {
  const note = h('div', { class: `info ${cls}`.trim(), id, role: 'note' }, body);
  const button = h('button', { type: 'button', class: 'i', id: buttonId, 'aria-controls': id, 'aria-label': `About: ${topic}` }, 'i');
  wire(button, note, open);
  return [button, note];
}

/**
 * An ⓘ for a note that is already on the page (#timecap, #show-note, #flow-note, …; the markup gives it the class `info`
 * and the role of a note): `button`, the page's own ⓘ for it where it has one, else a new one. Wired once; each later
 * call (the page drawn again) closes the note, or opens it with `open`, as a redraw does every note.
 */
export function infoFor(el, { topic, button = null, open = false }) {
  if (el.wired) { el.hidden = !open; el.wired.setAttribute('aria-expanded', String(open)); return el.wired; }
  const b = button ?? h('button', { type: 'button', class: 'i' }, 'i');
  b.setAttribute('aria-controls', el.getAttribute('id'));
  b.setAttribute('aria-label', `About: ${topic}`);
  el.wired = b;
  return wire(b, el, open);
}

/**
 * A tag: one button whose words stay in view and whose note opens under it. It is described by its note, and its name
 * is its words and ", explanation". `body` is the note (an element with an id), made by the page.
 */
export function tagButton(tag, body, { open = false } = {}) {
  const id = body.getAttribute('id');
  const b = h('button', { type: 'button', class: 'tag', 'data-rule': tag.rule, 'data-names': tag.names?.length ? tag.names.join('|') : null, 'aria-controls': id, 'aria-describedby': id, 'aria-label': `${tag.words}, explanation` }, tag.words, h('span', { class: 'ti', 'aria-hidden': 'true' }, 'i'));
  return wire(b, body, open);
}

/**
 * A tag for a note that is already on the page (#landnote, #st-counties-note, #st-budget-cap): made and wired once, the
 * first time; each later call gives the same button the tag's words, rule and names, and closes the note again (or opens it
 * with `open`), as a redraw does every note. The page puts the button where the tag belongs each time it draws.
 */
export function tagFor(el, tag, { open = false } = {}) {
  if (!el.wired) { el.wired = tagButton(tag, el, { open }); return el.wired; }
  const b = el.wired;
  b.setAttribute('data-rule', tag.rule);
  if (tag.names?.length) b.setAttribute('data-names', tag.names.join('|')); else b.removeAttribute('data-names');
  b.setAttribute('aria-label', `${tag.words}, explanation`);
  b.replaceChildren(tag.words, h('span', { class: 'ti', 'aria-hidden': 'true' }, 'i'));
  el.hidden = !open;
  b.setAttribute('aria-expanded', String(open));
  return b;
}

/** The ids of the notes one part of the page draws, in the order drawn, so that the page drawn twice is the same: "flow-i1", "flow-i2", … */
export const noteIds = (section) => { let n = 0; return () => `${section}-i${++n}`; };
