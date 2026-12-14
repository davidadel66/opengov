// What the Bills tab shows (spec §6.3): Federal | State, and on the federal side the money bills of the current Congress
// from GovInfo's Bill Status (bills/federal-<congress>.json, made by src/billstatus.mjs): a list with a search and filters,
// and a bill's own page. The state side is one sentence until the owner chooses a state source (a later round).
// Pure, like web/views.js: index.html draws it, and test/site-bills.test.mjs checks it.
//
// Every number traces to Bill Status through a pop-up: a bill's page names its own GovInfo XML as the request, and a count
// (calculated by OpenGov) names GovInfo's listings. CBO's cost estimates are links, never amounts. Words printed by Bill
// Status (a title, an action, a CBO estimate's title and version) are shown as printed, with any HTML entity the file
// carries written as its character (`printed`).

import { h, day } from './lib.js';
import { tagOf, link, saved } from './views.js';

/** The two sides of the tab (the address's `level`): the federal list, and the states' (one sentence, for now). */
export const LEVELS = [['federal', 'Federal'], ['state', 'State']];
/** The state side, until the owner chooses a state source (owner decision 4: Open States, in a later round). */
export const STATE_LATER = 'State bills are coming later.';
/** The federal side while index.json names no bills file (the pipeline writes it once every kind is saved). */
export const FEDERAL_LATER = 'Coming soon: bills in Congress, each linked to its official record on GovInfo.gov.';
/** The federal side while the bills file cannot be loaded. */
export const FEDERAL_FAILED = 'The list of bills could not be loaded. Reload the page to try again.';
/** How many rows the list shows at first, and adds at each press of "Show more". */
export const PAGE = 100;

/** How each kind of measure is written: H.R. 1968, S. 5, H.J.Res. 7. */
const KINDS = { hr: 'H.R.', s: 'S.', hjres: 'H.J.Res.', sjres: 'S.J.Res.', hconres: 'H.Con.Res.', sconres: 'S.Con.Res.', hres: 'H.Res.', sres: 'S.Res.' };
export const billLabel = (b) => `${KINDS[b.type] ?? String(b.type).toUpperCase()} ${b.number}`;
/** 119 -> "119th". */
export const ordinal = (n) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
const count = (n) => Number(n).toLocaleString('en-US');

/**
 * Words as Bill Status prints them, with any HTML entity left in its text (CBO's titles carry "&#039;", "&amp;") written
 * as the character it stands for.
 */
const ENTITIES = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: '\u00a0' };
export const printed = (s) => String(s ?? '').replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (all, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e.toLowerCase()] ?? all));

/**
 * The stages, from the first a bill reaches to the last, each with its words, its chip, and its rule in OpenGov's words:
 * the export's `stage_rule` is the pipeline's, and test/site-bills.test.mjs holds these to the same action types and codes.
 * `decides` says whether an action is one that decides the stage (the timeline marks those on the stage's day).
 */
export const STAGES = [
  { key: 'introduced', words: 'Introduced', chip: 'Introduced', rule: 'Introduced: none of these.', decides: () => false },
  { key: 'reported', words: 'Reported by a committee', chip: 'Reported', rule: 'Reported by a committee: a Committee action coded 5000, 1010 or 14000.', decides: (a) => a.type === 'Committee' && ['5000', '1010', '14000'].includes(a.code) },
  { key: 'passed_one', words: 'Passed one chamber', chip: 'Passed one chamber', rule: 'Passed one chamber: a Floor action coded 8000 (the House) or 17000 (the Senate).', decides: (a) => a.type === 'Floor' && ['8000', '17000'].includes(a.code) },
  { key: 'passed_both', words: 'Passed both chambers', chip: 'Passed both', rule: 'Passed both chambers: Floor actions coded 8000 and 17000, or a President action coded 28000 (presented to the President).', decides: (a) => (a.type === 'Floor' && ['8000', '17000'].includes(a.code)) || (a.type === 'President' && a.code === '28000') },
  { key: 'vetoed', words: 'Vetoed', chip: 'Vetoed', rule: 'Vetoed: a Veto action, or a President action coded 31000.', decides: (a) => a.type === 'Veto' || (a.type === 'President' && a.code === '31000') },
  { key: 'law', words: 'Became law', chip: 'Became law', rule: 'Became law: a BecameLaw action coded 36000 or 41000, or a public or private law listed for it.', decides: (a) => a.type === 'BecameLaw' && ['36000', '41000'].includes(a.code) },
];
const stageOf = (key) => STAGES.find((s) => s.key === key) ?? { key, words: String(key), chip: String(key), rule: '', decides: () => false };

/** The committees of the filters: each group, its words, and the codes Bill Status gives its committees. */
export const GROUPS = [
  { key: 'appropriations', words: 'Appropriations', codes: ['hsap00', 'ssap00'] },
  { key: 'budget', words: 'Budget', codes: ['hsbu00', 'ssbu00'] },
  { key: 'ways_and_means', words: 'Ways and Means', codes: ['hswm00'] },
  { key: 'finance', words: 'Finance', codes: ['ssfi00'] },
];
const groupsOf = (b) => GROUPS.filter((g) => (b.committees ?? []).some((c) => g.codes.includes(c)));
/** The sponsor's party, as Bill Status gives its letter. */
export const PARTIES = { D: 'Democrat', R: 'Republican', I: 'Independent' };

/**
 * The filters, in groups, each chip only where a bill of the file has it: [{ key, label, chips: [{ id, words }] }]. A chip's
 * id is its `data-filter`: `stage:<key>`, `committee:<key>`, `party:<letter>` or `cbo`.
 */
export function filtersOf(file) {
  const bills = file?.bills ?? [];
  const parties = [...new Set(bills.map((b) => b.sponsor?.party).filter(Boolean))].sort((a, b) => (a in PARTIES ? Object.keys(PARTIES).indexOf(a) : 99) - (b in PARTIES ? Object.keys(PARTIES).indexOf(b) : 99) || (a < b ? -1 : 1));
  return [
    { key: 'stage', label: 'Stage', chips: STAGES.filter((s) => bills.some((b) => b.stage === s.key)).map((s) => ({ id: `stage:${s.key}`, words: s.chip })) },
    { key: 'committee', label: 'Committee', chips: GROUPS.filter((g) => bills.some((b) => groupsOf(b).includes(g))).map((g) => ({ id: `committee:${g.key}`, words: g.words })) },
    { key: 'party', label: 'Sponsor', chips: parties.map((p) => ({ id: `party:${p}`, words: PARTIES[p] ?? p })) },
    { key: 'cbo', label: 'CBO', chips: bills.some((b) => b.cbo?.length) ? [{ id: 'cbo', words: 'Has a CBO cost estimate' }] : [] },
  ].filter((g) => g.chips.length);
}
/** Whether a bill meets the filters pressed (a set of chip ids): any chip of a group, and every group with one pressed. */
export function passes(b, on) {
  const by = new Map();
  for (const id of on ?? []) { const [g, v = null] = id.split(':'); by.set(g, [...(by.get(g) ?? []), v]); }
  for (const [g, vs] of by) {
    if (g === 'stage' && !vs.includes(b.stage)) return false;
    if (g === 'committee' && !groupsOf(b).some((x) => vs.includes(x.key))) return false;
    if (g === 'party' && !vs.includes(b.sponsor?.party)) return false;
    if (g === 'cbo' && !b.cbo?.length) return false;
  }
  return true;
}
/**
 * Whether a bill is what was searched for: a number, with its kind or not ("1968", "H.R. 1968", "hr1968", "S 5"), or else
 * every word of the search in its title, in any case. Empty finds every bill.
 */
export function matches(b, query) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return true;
  const n = /^(hr|s|hjres|sjres|hconres|sconres|hres|sres)?(\d+)$/.exec(q.replace(/[.\s]/g, ''));
  if (n) return String(b.number) === String(Number(n[2])) && (!n[1] || b.type === n[1]);
  const title = printed(b.title).toLowerCase();
  return q.split(/\s+/).every((w) => title.includes(w));
}

/** The day of a stage in words, or what is said when no action gives it (a law listed with no action that records it). */
const stageDay = (b) => (b.stage_date ? day(b.stage_date, true) : null);
export const stageWords = (b) => (b.stage_date ? `${stageOf(b.stage).words} · ${stageDay(b)}` : b.stage === 'law' ? `${stageOf(b.stage).words} · no action gives the day` : stageOf(b.stage).words);
const LAW_KINDS = { public: 'Public Law', private: 'Private Law' };
export const lawWords = (l) => `${LAW_KINDS[l.type] ?? 'Law'} ${l.number}`;
/** A bill's laws in words. A law listed for a bill whose own actions never record it becoming law says so. */
export const UNRECORDED = 'listed by Bill Status; this bill’s actions do not record it';
const lawsOf = (b) => (b.laws ?? []).map((l) => (b.stage === 'law' ? lawWords(l) : `${lawWords(l)} (${UNRECORDED})`));

/** The list's order: the newest latest action first, then the newest introduced, then by kind and number. */
const ORDER = Object.keys(KINDS);
const newestFirst = (a, b) => (b.latest_action?.date ?? '').localeCompare(a.latest_action?.date ?? '') || (b.introduced ?? '').localeCompare(a.introduced ?? '') || ORDER.indexOf(a.type) - ORDER.indexOf(b.type) || b.number - a.number;

/** A bill's row in the list: its number, title, stage, sponsor, money committees, whether CBO estimated it, and its laws. */
export const rowOf = (b) => ({
  id: b.id, label: billLabel(b), title: printed(b.title), stage: b.stage, stageWords: stageWords(b),
  sponsor: printed(b.sponsor?.name ?? ''), groups: groupsOf(b).map((g) => g.words), cbo: Boolean(b.cbo?.length), laws: lawsOf(b),
});

/**
 * The federal list: the bills that meet the filters pressed (`on`) and the search (`query`), newest action first; the
 * first `limit` as rows, and how many more there are. `n` and `total` are counts, calculated by OpenGov.
 */
export function billsModel(file, { on = new Set(), query = '', limit = PAGE } = {}) {
  const all = [...(file?.bills ?? [])].sort(newestFirst);
  const found = all.filter((b) => passes(b, on) && matches(b, query));
  const filtered = (on?.size ?? 0) > 0 || String(query ?? '').trim() !== '';
  return { total: all.length, n: found.length, filtered, rows: found.slice(0, limit).map(rowOf), more: Math.max(0, found.length - limit), count: countPart(file, { n: found.length, filtered }) };
}

/** The lead over the list: which bills these are, in words (the export's `selection` is behind the count's pop-up). */
export const leadOf = (file) => `The ${ordinal(file.congress)} Congress's bills before Appropriations, Budget, Ways and Means or Finance, on public finance or taxes, with a CBO estimate, or enacted.`;
/** The day the saved copy last changed, for the badge over the list. */
export const asOf = (file) => (file?.data_changed_at ? `As saved ${day(file.data_changed_at.slice(0, 10), true)}` : null);

const sourceWords = (file) => `${file.source?.publisher ?? 'GovInfo'}, ${file.source?.title ?? 'Bill Status'}, ${file.source?.terms ?? ''}`.replace(/, $/, '');
/** The saved files of the bills drawn, one a kind of measure (data/raw/govinfo_billstatus/119-hr.json). */
const savedFiles = (file) => [...new Set((file.bills ?? []).map((b) => b.raw_path).filter(Boolean))].sort();

/**
 * A count, as an amount in the list's head ({ text, sheet }): how many bills meet the filters and search, of how many
 * kept. Its pop-up says it is calculated by OpenGov, from what, and names GovInfo's listings as the requests.
 */
export function countPart(file, { n, filtered }) {
  const total = file?.bills?.length ?? 0, c = file?.counts ?? {}, cong = `${ordinal(file?.congress)} Congress`;
  return {
    text: filtered ? `${count(n)} of ${count(total)} bills` : `${count(total)} bills`,
    sheet: {
      label: filtered ? 'Bills that meet the filters and search' : `Bills of the ${cong} kept by OpenGov`, color: 'var(--muted)', value: null, amountText: count(filtered ? n : total),
      chips: ['Calculated by OpenGov', cong, ...(filtered ? [`of ${count(total)} kept`] : [])],
      desc: [
        `Counted by OpenGov from its saved copy of GovInfo's Bill Status${file?.data_changed_at ? `, as saved ${day(file.data_changed_at.slice(0, 10), true)}` : ''}.`,
        filtered ? ' These are the bills it keeps that meet the filters and search chosen.' : ' These are the bills it keeps.',
        Number.isFinite(c.listed) ? ` GovInfo's listings named ${count(c.listed)} files; OpenGov read ${count(c.read)} and kept ${count(c.selected)}.` : '',
        file?.selection ? ` ${file.selection}` : '',
      ].join(''),
      src: [h('span', { class: 'line' }, `${sourceWords(file)} · saved: `, ...savedFiles(file).flatMap((p, i) => [i ? ', ' : '', saved(p, `${p.split('/').pop()} ↗`)]))],
      req: (file?.source?.listing_urls ?? []).map((u) => `GET ${u}`).join(' · '), reqNote: 'The requests that list every file, one a kind of measure',
    },
  };
}

/**
 * A bill's pop-up: what its page is from. Its stage (OpenGov's reading) and cosponsors (counted by OpenGov) as chips, the
 * source and its saved rows, and its own GovInfo XML as the request.
 */
export function billSheet(file, b) {
  const cong = `${ordinal(file?.congress ?? b.id.split('-')[0])} Congress`;
  return {
    label: `${billLabel(b)}, ${cong}`, color: 'var(--muted)', value: null, amountText: stageOf(b.stage).words,
    chips: [b.stage_date ? stageDay(b) : 'No action gives the day', "Stage: OpenGov's reading", `${count(b.cosponsors ?? 0)} cosponsor${b.cosponsors === 1 ? '' : 's'} · counted by OpenGov`],
    desc: [
      `Everything on this bill's page is from its Bill Status file, which GovInfo's listing last dated ${b.last_modified}.`,
      " Its stage is OpenGov's reading of the actions, and its cosponsors are counted by OpenGov, leaving out any who withdrew.",
      ' CBO\'s cost estimates are linked, never shown as amounts.',
    ].join(''),
    src: [h('span', { class: 'line' }, `${sourceWords(file)} · `, link(b.verify_url, 'the bill\'s file on GovInfo.gov ↗'), ' · ', saved(b.raw_path, 'the saved rows ↗'), b.sha256 ? ` · sha256 ${b.sha256}` : null)],
    req: `GET ${b.verify_url}`, reqNote: 'The request that returns it',
  };
}

/** The day a CBO estimate was published, in Washington (Bill Status gives the moment in UTC: "2025-06-29T03:29:00Z" is June 28 there). */
const WASHINGTON = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
export function washingtonDay(iso) {
  const t = Date.parse(iso ?? '');
  if (!/T/.test(iso ?? '') || Number.isNaN(t)) return /^\d{4}-\d{2}-\d{2}/.exec(iso ?? '')?.[0] ?? null;
  const p = Object.fromEntries(WASHINGTON.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
/** A CBO cost estimate, as a link only: "CBO cost estimate, {date}, {version} ↗", and its title as printed under it. Never an amount. */
export const cboLink = (c) => {
  const d = washingtonDay(c.date);
  // The arrow is kept with the last word (a no-break space), so a long version never leaves it alone on a line.
  return { url: c.url, words: `CBO cost estimate, ${d ? day(d, true) : 'undated'}, ${printed(c.version)}\u00a0↗`, title: printed(c.title), when: c.date ?? null };
};

/** A committee, as Bill Status names it, with its chamber: "Appropriations Committee (House)". */
const committeeWords = (file, code) => { const c = file?.committees?.[code]; return c ? `${c.name}${c.chamber ? ` (${c.chamber})` : ''}` : code; };
const CHAMBER = { House: 'in the House', Senate: 'in the Senate' };

/** The tag of a stage: its words in view, and the rule behind them, a stage a line, from law down (a list in the note). */
export const stageTag = () => tagOf('scope', "Stage: OpenGov's reading of the actions", [
  "A bill's stage is OpenGov's reading of the actions the Library of Congress records for it, by type and code. The first that applies, from the top:",
  h('ul', { class: 'rules' }, [...STAGES].reverse().map((s) => h('li', {}, `${s.rule} `))),
  h('span', { class: 'after' }, 'The day beside a stage is the day of the action that decides it, the later passage where both chambers passed it. A law listed with no action that records it has no day.'),
], ["OpenGov's reading"]);
/** The tag of the counts in the list's head. */
export const countTag = () => tagOf('calc', 'Counts calculated by OpenGov', [
  'OpenGov counts the bills of its saved copy of Bill Status that its selection keeps, and of them those that meet the filters and search.',
  " The count's pop-up gives the rule and the files GovInfo listed.",
]);
/** The tag of a bill's cosponsors. */
export const cosponsorTag = () => tagOf('calc', 'Cosponsors calculated by OpenGov', [
  'OpenGov counts the cosponsors Bill Status lists for the bill, leaving out any who withdrew, as Congress.gov counts them.',
]);

/**
 * A bill's page: its number and Congress, title, stage (and the action that decides it, marked in the timeline), its laws
 * (beside the stage), the facts (sponsor, the day introduced, cosponsors, committees, policy area), CBO's estimates as links, its newest text
 * and its record on GovInfo, the actions oldest first, the tags, and its pop-up.
 */
export function billView(file, b) {
  const stage = stageOf(b.stage);
  // Bill Status lists the actions newest first; the timeline reads oldest first (a stable reverse keeps a day's own order).
  const actions = [...(b.actions ?? [])].reverse().map((a) => ({ date: a.date, when: day(a.date, true), words: printed(a.text), type: a.type, code: a.code, decides: Boolean(b.stage_date) && a.date === b.stage_date && stage.decides(a) }));
  return {
    id: b.id, label: billLabel(b), congress: `${ordinal(file?.congress ?? Number(b.id.split('-')[0]))} Congress`, title: printed(b.title),
    stage: { key: b.stage, words: stageWords(b), date: b.stage_date ?? null },
    laws: lawsOf(b),
    facts: [
      ['Sponsor', printed(b.sponsor?.name ?? '')],
      ['Introduced', `${day(b.introduced, true)}${CHAMBER[b.origin_chamber] ? `, ${CHAMBER[b.origin_chamber]}` : ''}`],
      ['Cosponsors', count(b.cosponsors ?? 0)], // drawn as an amount (`cosponsors`) with its tag
      ['Committees', (b.committees ?? []).length ? b.committees.map((c) => committeeWords(file, c)).join('; ') : 'None listed'],
      ['Policy area', b.policy_area ? printed(b.policy_area) : 'None given yet'],
    ],
    cosponsors: { text: count(b.cosponsors ?? 0), sheet: billSheet(file, b) },
    cbo: (b.cbo ?? []).map(cboLink),
    text: b.text_url ? { url: b.text_url, words: 'Newest text on GovInfo.gov ↗' } : null,
    record: { url: b.verify_url, words: 'Its Bill Status record on GovInfo.gov ↗' },
    actions,
    tags: [stageTag(), cosponsorTag()],
    sheet: billSheet(file, b),
  };
}
