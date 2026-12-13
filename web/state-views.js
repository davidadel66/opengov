// What the diagrams on a state's page show: the federal award money used in the state, and the
// state government's own budget. Kept apart from the drawing in index.html, like web/views.js,
// so that test/site-states.test.mjs can run it over every state and year.

import { money, exact, dollars, part, day } from './lib.js';
import { C, colorOf, of100, sumOf, hasPositive, inherit, link, saved, calcSrc, trim, account, tagOf } from './views.js';

const post = (url, body) => `POST ${url} ${JSON.stringify(body)}`;

/**
 * How far a year's award figures run, as the words that follow "fiscal year N". USAspending.gov goes on
 * receiving a year's awards for months after the year has ended, so each award file for a year
 * (data/export/states, state-detail and counties) says three things: `complete`, which means only that
 * the fiscal year is over; `awards_settled`, whether its awards can be read as final; and
 * `downloaded_at`, the day its figures are from. A settled year needs no words. A year in progress is
 * "so far", and a year that has ended but is not settled is never shown as final: both give that day.
 * A number worked out from two files gives the day of each when they differ.
 * The words are "as recorded by", never "downloaded on": the figures are what USAspending.gov had
 * recorded by that day whether it is the day of the last download or of the last download that found
 * them changed, so the sentence holds under either meaning of `downloaded_at`.
 */
export function awardsWhen(...files) {
  const days = [...new Set(files.map((f) => f.downloaded_at?.slice(0, 10)).filter(Boolean))].sort().map((d) => day(d));
  const on = days.length ? `, as recorded by ${days.join(' and ')}` : '';
  if (files.some((f) => !f.complete)) return ` so far${on}`;
  return files.some((f) => f.awards_settled !== true) ? on : '';
}

/**
 * Where a state's award total comes from, and the request that returns it. The total is in the
 * file of state totals, not in the file of programs and contracts. `states` is the export for the
 * year (data/export/states/<year>.json); the request is the one it was downloaded with, narrowed to this state.
 */
export function stateTotal(st, fy, states) {
  return {
    src: [`Exactly ${exact(st.amount)} · USAspending.gov, awards by place of performance, fiscal year ${fy}${awardsWhen(states)} · `, saved(states.raw_path)],
    req: post(states.url, { ...states.request, geo_layer_filters: [st.code] }),
  };
}

// USAspending.gov gives one population for each place, the same in every year's file: the April 2020 Census count.
// Counties are divided by it in every year, and each place that shows a county's per-person figure says so.
export const POPULATION = 'Per-person figures divide by the 2020 Census population, the one count USAspending.gov reports, in every year.';
/** The same, under a state's county map or list, where the state's own figure divides by another population. */
export const COUNTY_POPULATION = 'Per-person figures for counties divide by the 2020 Census population, the one count USAspending.gov reports for them, in every year.';
const perPerson = (population) => (population > 0 ? `Per person divides by the 2020 Census population (${population.toLocaleString('en-US')}), which USAspending.gov uses for every year.` : 'Per person divides by the 2020 Census population, which USAspending.gov uses for every year.');

// A state is divided by the Census Bureau's estimate of its population on the July 1 of the fiscal year (states/<fy>.json,
// `population_estimates` and each state's `population_estimate`), or the newest July 1 published when that one is not.
// A file without estimates, and a place without one, keep USAspending.gov's figure on the 2020 count.
const newest = ', the newest it had published when OpenGov last downloaded its estimates';
/** What a state's per-person figures divide by, for the note under the national map. */
export function populationNote(states) {
  const e = states.population_estimates;
  if (!e) return POPULATION;
  return `Per-person figures divide by the Census Bureau's estimate of each state's population on ${day(e.date)} (Vintage ${e.vintage})${e.substitute ? newest : ''}.`;
}
/** A state's federal money per person, and the sentence that says what it divides by; null where there is no figure. */
export function statePerPerson(st, states) {
  const e = states.population_estimates;
  // One measure on the map: where the file has estimates, a place without one (a territory) has no per-person figure.
  if (e) return st.population_estimate > 0 ? { value: st.amount / st.population_estimate, words: `Per person divides by the Census Bureau's estimate of ${st.name}'s population on ${day(e.date)} (${st.population_estimate.toLocaleString('en-US')}; Vintage ${e.vintage}${e.substitute ? newest : ''}).` } : null;
  return typeof st.per_person === 'number' ? { value: st.per_person, words: perPerson(st.population) } : null;
}
/** The rows the national map is drawn from: a state's per-person figure is the one its page gives (statePerPerson). */
export const mapRows = (states) => states.states.map((st) => ({ ...st, per_person: statePerPerson(st, states)?.value ?? null }));

/**
 * The pop-up behind a state's headline numbers, and behind a territory's amount under the map. `rank` of `of` is its place
 * by total among the places it is ranked with: the places on the map, or (`among` 'territories') the territories.
 */
export function stateSheet(st, fy, states, rank, of, among = null) {
  const each = statePerPerson(st, states);
  return { label: `Federal money in ${st.name}`, color: C.blue, value: st.amount, chips: [each ? `${dollars(each.value)} per person` : null, `#${rank} of ${of}${among ? ` ${among}` : ''} by total`].filter(Boolean), desc: `Federal award money used in ${st.name} in fiscal year ${fy}: contracts, grants, benefits, and other assistance. A different measure from total federal spending.${each ? ` ${each.words}` : ''}`, ...stateTotal(st, fy, states) };
}

/** Where a county's per-person figure and its state's differ in what they divide by, the sentence that names the state's. */
const stateEstimate = (st, states) => (states?.population_estimates && st.population_estimate > 0 ? ` ${st.name}'s own per-person figure divides by the Census Bureau's estimate of its population on ${day(states.population_estimates.date)} (${st.population_estimate.toLocaleString('en-US')}).` : '');

/** The pop-up behind a county on a state's map. `d` is the county as the map holds it; `counties` is the export for the year, `states` the state totals. */
export function countySheet(d, st, fy, counties, mode, states = null) {
  return { label: `${d.name}, ${st.name}`, color: C.blue, value: d.amount, chips: [`${dollars(d.per_person)} per person`, `#${d.rank} of ${d.of} counties ${mode === 'total' ? 'by total' : 'per person'}`], desc: `Federal award money used in ${d.name} in fiscal year ${fy}. Money is often recorded where an organisation is based, so one county, often the one with the state capital or a large contractor, can hold much of a state's total. ${perPerson(d.population)}${stateEstimate(st, states)}`, src: [`Exactly ${exact(d.amount)} · USAspending.gov, awards by county (FIPS ${d.key}), fiscal year ${fy}${awardsWhen(counties)} · `, saved(counties.raw_path)] };
}

// How many of the agencies saved for a state's contracts are listed one by one on the Contracts card.
const AGENCIES_LISTED = 7;

/** Federal award money in one state: its largest programs, contracts, and everything else. */
export function awardsView(st, d, detail, fy, states) {
  const kept = detail.request.kept;
  const from = (what, ...files) => `USAspending.gov, ${what}, fiscal year ${fy}${awardsWhen(detail, ...files)}`;
  const src = (v, what) => [`Exactly ${exact(v)} · ${from(what)} · `, saved(detail.raw_path)];
  // The requests printed on the cards are the ones the data was downloaded with (src/state-detail.mjs),
  // with the same limits, so each returns the number on its card. The contracts total is narrowed to this state.
  const time_period = detail.request.time_period;
  const where = { time_period, place_of_performance_locations: [{ country: 'USA', state: st.code }] };
  const contractTypes = { award_type_codes: detail.request.contract_award_types };
  const reqs = {
    programs: post(`${detail.url}spending_by_category/cfda/`, { filters: where, limit: kept.programs, page: 1 }),
    contracts: post(`${detail.url}spending_by_geography/`, { scope: detail.request.scope, geo_layer: 'state', geo_layer_filters: [st.code], filters: { time_period, ...contractTypes } }),
    contractors: post(`${detail.url}spending_by_category/recipient/`, { filters: { ...where, ...contractTypes }, limit: kept.recipients, page: 1 }),
  };
  // Every program saved is counted, below zero too. One below zero cannot be drawn; the note says so.
  const items = d.programs.map((p) => ({ id: `a${p.code}`, label: p.name, short: p.name, value: p.amount, desc: `Federal assistance program ${p.code}: grants, benefits, or other aid, counted in the state where the money was used.`, src: src(p.amount, 'awards by program'), req: reqs.programs }));
  // What is left over is worked out here, not published: a total, minus everything listed under it.
  // It can be below zero, when more was cancelled than newly awarded among the awards not listed. Then it is not drawn, and the note gives it.
  const left = (total, listed) => (Math.round(total * 100) - Math.round(sumOf(listed) * 100)) / 100;
  const CANCELLED = 'more was cancelled than newly awarded';
  if (d.contracts !== 0) {
    // The card lists the agencies that bought the most, then one line for every other agency, so the list adds up to the amount above it.
    // Where no agencies are saved for a place, the card has no list.
    const agencies = d.contract_agencies.slice(0, AGENCIES_LISTED).map((a) => ({ label: a.name, value: a.amount }));
    const others = left(d.contracts, agencies);
    const contracts = { id: 'contracts', label: 'Contracts', short: 'Contracts', value: d.contracts, color: C.red, desc: `Goods and services the government bought, counted in the state where the work was done.${agencies.length ? ` The list shows the ${agencies.length === 1 ? 'agency' : `${agencies.length} agencies`} that bought the most.${others ? ` Its last line is every other agency: the contracts total, minus the ${agencies.length === 1 ? 'one' : agencies.length} listed.` : ''}` : ''}`, list: agencies.length ? [...agencies, ...(others ? [{ label: 'All other agencies', value: others }] : [])] : [], src: src(d.contracts, 'contract awards'), req: reqs.contracts };
    const rest = left(d.contracts, d.contract_recipients.map((r) => ({ value: r.amount })));
    if (d.contracts > 0) contracts.kids = () => ({
      head: 'Who received it', noun: 'contractors', one: 'contractor', source: 'awards', basis: [`${from('contract awards')} · `, saved(detail.raw_path)],
      items: [...d.contract_recipients.map((r, i) => ({ id: `r${i}`, label: r.name, short: r.name, value: r.amount, color: C.red, desc: 'The name is as it appears in USAspending.gov. A company can appear more than once when it is registered as separate units.', src: src(r.amount, 'contract awards by recipient'), req: reqs.contractors })),
        ...(rest ? [{ id: 'rest', rest: true, label: 'Other contractors', value: rest, why: CANCELLED, made: `every other contractor (the state’s contracts total, minus the ${d.contract_recipients.length} contractors listed)` }] : [])],
      note: `Who the ${money(d.contracts)} of contracts in ${st.name} went to, as reported to USAspending.gov.`,
    });
    items.push(contracts);
  }
  const rest = left(st.amount, items);
  if (rest) items.push({ id: 'rest', rest: true, label: 'Other awards', value: rest, why: CANCELLED, made: `every other award (the state’s total, minus the ${d.programs.length} programs listed${d.contracts !== 0 ? ' and its contracts' : ''})` });
  // What is left over is the state's total minus what is listed, so a group that holds it is as old as both files,
  // which can be from different days, and its pop-up cites both. At zero or below it is not drawn: the group then
  // holds listed items only, and cites only the file they are in.
  const basis = rest > 0
    ? [`${from('awards', states)} · `, saved(states.raw_path, 'the saved state totals ↗'), ' · ', saved(detail.raw_path, 'the saved programs and contracts ↗')]
    : [`${from('awards')} · `, saved(detail.raw_path, 'the saved programs and contracts ↗')];
  // A group of smaller items is named for what is in it. What is left over is "other awards", and the Contracts
  // line counts among them when both are in the group. Where nothing is left over to draw, the name says how
  // many items the group holds and does not speak of other awards. (When what is left over is below zero, the
  // note above the diagram says other awards are not drawn, and a group named for them would contradict it.)
  // The number is of the things the name counts: "N smaller programs" holds N programs and nothing else. With
  // the Contracts line among them they are "N smaller items", the word its pop-up uses for what it adds up.
  const group = (lumped, others) => {
    const programs = lumped.some((x) => x.id !== 'contracts'), contracts = lumped.some((x) => x.id === 'contracts');
    if (others.length) return programs ? 'Smaller programs and other awards' : contracts ? 'Contracts and other awards' : others[0].label;
    return `${lumped.length} smaller ${contracts ? 'items' : 'programs'}`;
  };
  const level = { head: 'What it was for', noun: 'programs and other awards', parts: 'items', one: 'item', source: 'awards', basis, group, items };
  const t = trim(level, 10);
  // The heading is the state's published total. Whatever is in it but not in the picture is a gap, said in the note.
  // On the page the tags are in view over the diagram, with their notes behind them (the note is their notes, in order).
  const { gaps, note, even, tags, background } = account(level, t, st.amount);
  const name = `Federal money in ${st.name}`;
  return {
    L: [{ id: 'state', label: name, short: name, value: t.total, shown: st.amount, real: st.amount, noShare: true, color: C.blue, desc: `Federal award money used in ${st.name} in fiscal year ${fy}: contracts, grants, benefits, and other assistance.`, ...stateTotal(st, fy, states) }],
    R: t.items, total: t.total, centerValue: st.amount, gaps, tags, background, headL: 'USAspending.gov · awards', headR: level.head, crumbs: [], note,
    // A share is of the state's total when the parts drawn add up to it. Otherwise it is of what is drawn, and says so.
    base: even ? st.amount : t.total,
    share: (x) => `${part(x)} of ${even ? 'the total' : `the ${money(t.total)} shown`}`,
  };
}

// The Census Bureau's row names, in plainer words. The published name is always shown on the card.
const BUDGET_WORDS = {
  // The Bureau's row is money from every other government. Its table does not split federal from local, so the label does not either.
  'Intergovernmental revenue': ['From other governments (mostly federal)', 'Money from other governments. Most of it is federal grants such as Medicaid and highway funds; a smaller part comes from local governments. The Bureau’s table gives the two as one row.', C.amber],
  'Property Taxes': ['Property taxes', null, C.orange], 'Sales and Gross Receipts Taxes': ['Sales taxes', 'General sales tax plus taxes on specific goods such as fuel, tobacco, and alcohol.', C.blue],
  'License Taxes': ['License taxes', 'Vehicle registration, business, and other licenses.', C.pink], 'Income Taxes': ['Income taxes', 'Taxes on individual and corporate income.', C.teal],
  'Other Taxes': ['Other taxes', 'Includes severance taxes on oil, gas, and minerals, and estate taxes.', C.violet],
  'Current charge': ['Fees and charges', 'What people pay for state services: university tuition, hospital bills, tolls, and similar.', C.green],
  'Miscellaneous general revenue': ['Other income', 'Interest earned, fines, sales of property, and similar.', C.gray],
  'Utility revenue': ['Utility income', null, C.gray], 'Liquor stores revenue': ['State liquor stores', null, C.gray],
  'Insurance trust revenue': ['Pension and insurance funds', 'Contributions to, and investment earnings of, the state pension, unemployment, and workers’ compensation funds. This can be negative in a year when investments lose value.', C.red],
  Education: ['Education', 'Schools, including aid to school districts, and public colleges and universities.', C.blue],
  'Public welfare': ['Public welfare', 'Medicaid and other assistance to people with low incomes.', C.green],
  Hospitals: ['Hospitals', null, C.teal], Health: ['Health', 'Public health programs other than hospitals and Medicaid.', C.pink], Highways: ['Highways', null, C.orange],
  'Police protection': ['Police', null, C.violet], Correction: ['Prisons', null, C.violet], 'Natural resources': ['Natural resources', null, C.gray], 'Parks and recreation': ['Parks and recreation', null, C.gray],
  'Governmental administration': ['Running the government', 'Courts, the legislature, tax collection, and central administration.', C.gray],
  'Interest on general debt': ['Interest on debt', null, C.amber], 'Other and unallocable': ['Other', null, C.gray],
  'Utility expenditure': ['Utilities', null, C.gray], 'Liquor stores expenditure': ['State liquor stores', null, C.gray],
  'Insurance trust expenditure': ['Pension and insurance benefits', 'Pensions paid to retired state employees, unemployment benefits, and workers’ compensation.', C.red],
};

/** The source of every row of a state's budget: the Census Bureau's table, the published workbook, and the saved copy. */
const censusBasis = (b) => [`U.S. Census Bureau, ${b.title.replace(/^Table 1\.\s*/, '')} · `, link(b.url, 'the published workbook ↗'), ' · ', saved(b.raw_path)];

export function budgetItem(node, b, color) {
  const [label, desc, own] = BUDGET_WORDS[node.label] ?? [node.label, null, undefined];
  const kids = node.children.filter((c) => c.value !== null);
  const item = { id: `l${node.line}`, label, short: label, value: node.value ?? 0, color: own ?? color, desc: `${desc ? `${desc} ` : ''}Published as “${node.label}”.`, list: kids.filter((c) => c.value !== 0).map((c) => ({ label: c.label, value: c.value })).sort((x, y) => y.value - x.value),
    src: [`Exactly ${exact(node.value ?? 0)} (published in thousands) · U.S. Census Bureau, ${b.title.replace(/^Table 1\.\s*/, '')}, row ${node.line} · `, link(b.url, 'the published workbook ↗'), ' · ', saved(b.raw_path)] };
  if (hasPositive(kids)) item.kids = () => ({ head: 'What is inside', noun: 'lines', one: 'line', source: 'census', basis: censusBasis(b), items: kids.map((c) => budgetItem(c, b, inherit(item))) });
  return item;
}

/** A state government's own budget: where its money came from and what it spent it on. */
export function budgetView(tree, b) {
  const general = tree.revenue.children.find((n) => n.label === 'General revenue');
  const taxes = general?.children.find((n) => n.label === 'Total Taxes');
  const sources = [...(general?.children ?? []).filter((n) => n !== taxes), ...(taxes?.children ?? []), ...tree.revenue.children.filter((n) => n !== general)];
  const group = (nodes, otherLabel, min) => {
    const items = nodes.filter((n) => n.value > 0).map((n) => budgetItem(n, b)).sort((x, y) => y.value - x.value);
    const total = sumOf(items);
    const big = items.filter((x) => x.value / total >= min), small = items.filter((x) => x.value / total < min);
    // The group is OpenGov's own sum of the Bureau's rows, and its pop-up says so.
    if (small.length > 1) big.push({ id: 'other', label: otherLabel, short: otherLabel, value: sumOf(small), color: C.gray, list: small, desc: 'Smaller items, grouped so the diagram stays readable.', src: calcSrc(sumOf(small), `the sum of the ${small.length} items inside it`, censusBasis(b)), kids: () => ({ head: otherLabel, noun: 'items', one: 'item', source: 'census', basis: censusBasis(b), items: small }) });
    else big.push(...small);
    return big;
  };
  const L = group(sources, 'Other revenue', 0.02), R = group(tree.spending.children, 'Everything else', 0.02);
  // The centre is what the state spent. A line of revenue is a share of what the state took in, a line of
  // spending a share of what it spent, and each says which: the two totals are different amounts.
  const taken = tree.revenue.value, spent = tree.spending.value;
  const IN = { base: taken, of: 'taken in' }, OUT = { base: spent, of: 'spent' };
  L.forEach((x) => Object.assign(x, IN));
  R.forEach((x) => Object.assign(x, OUT));
  const gap = sumOf(L) - sumOf(R);
  if (gap > 0) R.push({ id: 'unspent', label: 'Not spent this year', short: 'Not spent this year', value: gap, color: C.gray, desc: 'Revenue the state took in during the year but did not spend.', src: calcSrc(gap, 'the revenue drawn on the left, minus the spending drawn on the right', censusBasis(b)), ...IN });
  else if (gap < 0) L.push({ id: 'drawn', label: 'From savings or borrowing', short: 'From savings or borrowing', value: -gap, color: colorOf('flow.deficit'), desc: 'Spending above the year’s revenue, covered from reserves, fund balances, or borrowing.', src: calcSrc(-gap, 'the spending drawn on the right, minus the revenue drawn on the left', censusBasis(b)), ...OUT });
  const gaps = [], tags = [];
  // A state that took in more than it spent: both sides are drawn to what it took in, which is more than the amount in the centre.
  if (gap > 0) {
    gaps.push({ value: -gap, text: `The state took in ${money(sumOf(L))} and spent ${money(spent)}, the amount in the centre. Each side is drawn to the ${money(sumOf(L))}: the other ${money(gap)} is the line “Not spent this year”.` });
    tags.push(tagOf('gap', `Sides drawn to ${money(sumOf(L))}`, gaps[0].text));
  }
  const below = tree.spending.children.filter((n) => n.value < 0);
  if (below.length) {
    gaps.push({ value: sumOf(below), text: `${below.map((n) => `${(BUDGET_WORDS[n.label] ?? [n.label])[0]} was below zero (${money(n.value)})`).join('; ')} this year and is not drawn on the right.` });
    tags.push(tagOf('gap', `${money(sumOf(below))} below zero, not drawn`, gaps.at(-1).text));
  }
  const negative = sources.filter((n) => n.value < 0);
  if (negative.length) tags.push(tagOf('gap', `${money(sumOf(negative))} below zero, not drawn`, `${negative.map((n) => `${(BUDGET_WORDS[n.label] ?? [n.label])[0]} was below zero (${money(n.value)})`).join('; ')} this year and is not drawn.`));
  // On the page each of these is a tag over the diagram (its words in view, its sentence behind it); the note is their sentences, in order.
  return {
    L, R, total: sumOf(R), centerValue: spent, gaps, tags, background: null, headL: 'Where it comes from', headR: 'Where it goes', crumbs: [],
    note: tags.map((t) => t.body.join('')).join(' ') || null,
    share: (x, n) => `${of100(x)} ${n.of}`,
  };
}

/**
 * The tag beside a state budget's heading: what the Census Bureau's table covers (the state government only), with the
 * sentence that says so, the year, and what its pension and insurance funds, which the diagram keeps apart, took in and paid out.
 */
export function budgetTag(tree, year) {
  const funds = tree.insurance_trust ?? {};
  const body = `What the state government itself took in and spent in its ${year} fiscal year, the latest the Census Bureau has published. It covers the state government only, not cities, counties, or school districts.${funds.revenue ? ` Pension and insurance funds are kept apart, as in the Bureau's table: they took in ${money(funds.revenue.value)} and paid out ${money(funds.benefits?.value ?? 0)}.` : ''}`;
  return tagOf('scope', 'State government only (not cities, counties, schools)', body, ['State government only']);
}

// ---- The maps: what is drawn on them, and what is not -----------------------------------------

/** A state's row is matched to its outline by name. USAspending.gov writes "District Of Columbia", the outline file "District of Columbia". */
export const placeKey = (name) => name.toLowerCase();

const add = (rows) => sumOf(rows.map((r) => ({ value: r.amount })));
const minus = (a, ...bs) => (Math.round(a * 100) - bs.reduce((t, b) => t + Math.round(b * 100), 0)) / 100;

/**
 * Where a map's colour scale stops. Normally at the largest value. When that one value is more than
 * twice the next, the scale stops at the next and the largest shares the top colour: otherwise a single
 * outlier leaves every other area at the dark end. The caption says so, with the value (capNote).
 */
export function scaleTop(values) {
  const [first, second] = [...values].sort((a, b) => b - a);
  return values.length >= 3 && first > 2 * second ? second : first;
}
/** The sentence for a map whose colours stop below its largest value. `capped` is { at, above: [names] }, as the map reports it. */
export const capNote = (capped, format) => (capped ? `The colours stop at ${format(capped.at)}: ${capped.above.join(' and ')} ${capped.above.length === 1 ? 'is' : 'are'} above that and ${capped.above.length === 1 ? 'has' : 'have'} the top colour.` : null);

/**
 * Which groups of added outlines (web/county-outlines-2023.json) to draw in place of the atlas
 * outlines they replace: a group is used when the year's rows hold more money under its areas than
 * under the ones it replaces.
 */
export function outlinesToUse(groups, rows) {
  const held = (ids) => rows.filter((r) => ids.includes(r.key)).reduce((t, r) => t + Math.abs(r.amount), 0);
  return groups.filter((g) => held(g.features.map((f) => f.id)) > held(g.replaces));
}

/**
 * Award figures for a year in progress are not final, and neither are those of a year that has ended
 * until its awards are settled: Defense contract data is published late. Returns the sentence to show,
 * or null for a settled year. `file` is the year's award file (data/export/states/<year>.json), which
 * says whether the fiscal year is over (`complete`), when it ended (`fiscal_year_end`) and whether its
 * awards are settled (`awards_settled`). The day the figures are from is given beside them (awardsWhen).
 */
export function lateAwards(file) {
  if (!file.complete) return 'Defense contract data is published late, so the most recent months are incomplete.';
  if (file.awards_settled === true) return null;
  return `Fiscal year ${file.fiscal_year} ended on ${day(file.fiscal_year_end)}, but its award figures are not final: Defense contract data is published late, so the last months of the year are incomplete and these figures will rise.`;
}

/**
 * What the national map counts: the note behind the tag "Awards, not total spending" (#landnote). The total it gives is the
 * total of what the map shows: the rows with an outline (`has(name)`). The rows without one, the territories (`off`), are
 * said under the map with their own tag (landStat); whether the figures are final, by the tag "Not final" (lateTag); and
 * what per person divides by, behind the ⓘ of Total / Per person (populationNote). Each sentence is in one note.
 */
export function landNote(states, has) {
  const on = states.states.filter((s) => has(s.name)), off = states.states.filter((s) => !has(s.name)).sort((a, b) => b.amount - a.amount);
  const drawn = add(on), rest = add(off);
  const dc = on.some((s) => s.code === 'DC');
  const text = [
    `Counts ${money(drawn)} in federal awards (contracts, grants, benefits, and other assistance) in the ${on.length - (dc ? 1 : 0)} states${dc ? ' and the District of Columbia' : ''}, by the place where the money was used.`,
    'Award money is a different measure from total spending and leaves out items with no location, such as interest on the debt. A state can stand out because a nationwide program is paid through an organisation based there, so a high figure does not always mean the state’s own residents received the money.',
  ].join(' ');
  return { text, on, off, drawn, rest, dc };
}

/** The day a year's award figures are from, as the badge over the map and over a state's page gives it: "As recorded Dec 12, 2026". */
export const recordedBadge = (file) => (file?.downloaded_at ? `As recorded ${day(file.downloaded_at.slice(0, 10), true)}` : null);

/**
 * The tag that says a year's award figures are not final (lateAwards behind it), or null for a settled year. In a year in
 * progress the figures are also for part of the year, and the tag says so too.
 */
export function lateTag(file) {
  const why = lateAwards(file);
  if (!why) return null;
  return file.complete ? tagOf('late', 'Not final', why) : tagOf('late', 'Not final · so far', `Fiscal year ${file.fiscal_year} is not over: these are the awards recorded so far. ${why}`);
}

/**
 * Over the national map: the badge of the day the figures are from; the tag "Not final" where they are not; the tag of what
 * the map counts, "Awards, not total spending", whose note is landNote (#landnote); and, beside the colour scale, where the
 * colours stop when they stop short of the largest value (`capped`, as the map reports it), with capNote behind it.
 */
export function landTags(states, has, { capped = null, format = money } = {}) {
  return {
    badge: recordedBadge(states),
    late: lateTag(states),
    scope: tagOf('scope', 'Awards, not total spending', landNote(states, has).text, ['Awards, not total spending']),
    cap: capped ? tagOf('scope', `Top colour from ${format(capped.at)}`, capNote(capped, format), ['Top colour from']) : null,
  };
}

/**
 * The total of the places on the map (the 50 states and the District of Columbia, as the rows say), worked out by OpenGov
 * from the year's file of state totals: { value, text, places ('50 states + DC'), sheet }.
 */
export function mapTotal(states, has, fy) {
  const { on, drawn, dc } = landNote(states, has);
  const n = on.length - (dc ? 1 : 0), named = `the ${n} states${dc ? ' and the District of Columbia' : ''}`;
  return {
    value: drawn, text: money(drawn), places: `${n} state${n === 1 ? '' : 's'}${dc ? ' + DC' : ''}`,
    sheet: { label: `Federal money in ${named}`, color: C.blue, value: drawn, desc: `Federal award money used in ${named} in fiscal year ${fy}, by the place where it was used: contracts, grants, benefits, and other assistance. A different measure from total federal spending. The territories, which the map does not draw, are not in it.`,
      src: calcSrc(drawn, `the sum of the ${on.length} places on the map`, [`USAspending.gov, awards by place of performance, fiscal year ${fy}${awardsWhen(states)} · `, saved(states.raw_path)]),
      req: post(states.url, states.request), reqNote: 'The request that returns the rows it adds up' },
  };
}

/**
 * Under the map: the total of the places on it and what they are ("$5.44T in federal awards · 50 states + DC"), the tag of
 * the places the map does not draw ("+$48.1B in 5 territories, not drawn"), and those places, largest first, each an
 * amount that opens its pop-up (stateSheet, ranked among them). Their amounts add up to the tag's.
 */
export function landStat(states, has, fy) {
  const { off, drawn, rest } = landNote(states, has);
  const total = mapTotal(states, has, fy);
  const one = off.length === 1;
  const names = one ? off[0].name : `${off.slice(0, -1).map((s) => s.name).join(', ')} and ${off.at(-1)?.name}`;
  const tag = off.length ? tagOf('absent', `${rest < 0 ? '' : '+'}${money(rest)} in ${one ? 'one territory' : `${off.length} territories`}, not drawn`,
    `${names} ${one ? 'has' : 'have'} no outline on this map, so ${one ? 'it is' : 'they are'} not drawn and not in the ${money(drawn)}. ${one ? 'It adds' : 'Together they add'} another ${money(rest)}.`) : null;
  const territories = off.map((s, i) => ({ code: s.code, name: s.name, value: s.amount, text: money(s.amount), sheet: stateSheet(s, fy, states, i + 1, off.length, one ? 'territory' : 'territories') }));
  return { total, words: 'in federal awards', places: total.places, tag, territories };
}

/**
 * The ranked view of the map: the places on it, in the map's measure (`mode`: 'total', or 'per_person' as mapRows gives
 * it), largest first, each with its share of the largest (zero-based: a bar of `width`), and a place with no figure last.
 * Its last line is the map's total, the same as landStat's.
 */
export function rankedRows(states, has, mode, fy) {
  const key = mode === 'total' ? 'amount' : 'per_person', format = mode === 'total' ? money : dollars;
  const rows = mapRows(states).filter((s) => has(s.name));
  const valued = rows.filter((s) => typeof s[key] === 'number').sort((a, b) => b[key] - a[key]), blank = rows.filter((s) => typeof s[key] !== 'number');
  const max = Math.max(...valued.map((s) => s[key]), 0) || 1;
  const total = mapTotal(states, has, fy);
  return {
    rows: [...valued.map((s, i) => ({ code: s.code, name: s.name, rank: i + 1, value: s[key], text: format(s[key]), width: s[key] > 0 ? s[key] / max : 0 })),
      ...blank.map((s) => ({ code: s.code, name: s.name, rank: null, value: null, text: '—', width: 0 }))],
    // Per person, the total under the list is still in dollars, and says it is not one more figure per person.
    total, label: `Total, ${total.places}${mode === 'total' ? '' : ' (not per person)'}`,
  };
}

// Connecticut replaced its eight counties with nine planning regions (county codes 110 to 190) in 2022.
// USAspending.gov began to record the state's money under the regions in fiscal year 2024 and has recorded
// nearly all of it there since fiscal year 2025. Its county data, which is what OpenGov downloads, returns
// only the old county codes: two thirds of the state's money in 2024, and 1 to 2% from 2025.
const CT = { code: 'CT', some: 2024, most: 2025, region: (key) => /^091[1-9]0$/.test(key) };

/**
 * How to show where in a state the money was used: a 'map', or a 'list' when the state's money is recorded
 * under areas the saved county data does not have, so that a map would show next to nothing.
 */
export const countyPlan = (st, fy, rows) => (st.code === CT.code && fy >= CT.most && !rows.some((r) => CT.region(r.key)) ? 'list' : 'map');

/**
 * What a state's county rows cover, to the cent: `shown` on the map (or in the list), `elsewhere` in
 * rows that have no outline, and the `rest` of the state's total, which the county data puts in no county.
 * A row under county code 000 is the state itself with no county named, so it is part of the rest.
 * `has(key)` says whether a row is drawn.
 */
export function countyCoverage(st, rows, has) {
  const on = rows.filter((r) => has(r.key)), off = rows.filter((r) => !has(r.key) && !r.key.endsWith('000'));
  const shown = add(on), elsewhere = add(off);
  return { on, off, shown, elsewhere, rest: minus(st.amount, shown, elsewhere), below: on.filter((r) => r.amount < 0) };
}

/**
 * The note under a state's county map or list: how much of the state's total the counties shown add
 * up to, and what the rest is. `capped` is what the map reports when its colours stop below the largest value.
 */
export function countyNote(st, fy, rows, has, { plan = 'map', mode = 'total', capped = null, format = money, states = null } = {}) {
  const c = countyCoverage(st, rows, has);
  const regions = c.on.length > 0 && c.on.every((r) => CT.region(r.key));
  const [one, many] = regions ? ['planning region', 'planning regions'] : ['county', 'counties'];
  const share = st.amount > 0 && c.shown >= 0 && c.rest >= 0 ? `, ${part(c.shown / st.amount)} of the ${money(st.amount)} of federal money in ${st.name}.` : `. The federal money in ${st.name} comes to ${money(st.amount)}.`;
  const n = c.below.length;
  const text = plan === 'list' ? [
    `USAspending.gov records ${st.name}’s federal money under the state’s nine planning regions, which replaced its eight counties, and its county data does not return the regions. So there is no county map for fiscal year ${fy}.`,
    mode === 'total' ? `The list is what is still recorded under the old county codes: ${money(c.shown)}${share}` : `The list is what is still recorded under the old county codes, per resident. In total that is ${money(c.shown)}${share}`,
    c.rest > 0 ? `The other ${money(c.rest)} is recorded under the planning regions or with no county.` : null,
    mode === 'total' ? null : `${COUNTY_POPULATION}${stateEstimate(st, states)}`,
  ] : [
    `Federal award money by ${one}, ${mode === 'total' ? 'in total' : 'per resident'}.`,
    `${c.on.length === 1 ? 'The one area on this map adds up to' : `The ${many} on this map add up to`} ${money(c.shown)}${share}`,
    c.elsewhere ? `Another ${money(c.elsewhere)} is recorded under ${c.off.length === 1 ? 'an area' : `${c.off.length} areas`} this map has no outline for: ${c.off.map((r) => r.name).join(', ')}.` : null,
    c.rest > 0 ? `USAspending.gov’s county data does not place the other ${money(c.rest)} in any county. Money paid to a state government, such as Medicaid grants, is often recorded for the state as a whole.` : null,
    c.rest < 0 ? `${c.elsewhere ? `Together the county rows come to ${money(c.shown + c.elsewhere)}, ` : 'That is '}${money(-c.rest)} more than the state’s total: USAspending.gov’s county data and its state total do not agree here.` : null,
    st.code === CT.code && fy >= CT.some && !regions ? `${st.name} replaced its eight counties with nine planning regions. From fiscal year ${CT.some} USAspending.gov records money under the regions, and its county data does not return them, so that money is in the part not shown.` : null,
    n ? `${n === 1 ? `One ${one} is` : `${n} ${many} are`} below zero, because more was cancelled than newly awarded there, and ${n === 1 ? 'is' : 'are'} hatched.` : null,
    capNote(capped, format),
    // Per person, the counties and the state's own figure above them divide by different populations, and both are named.
    mode === 'total' ? null : `${COUNTY_POPULATION}${stateEstimate(st, states)}`,
  ];
  // (That money is often recorded where an organisation is based is said once, behind the tag over the national map, and in each county's pop-up.)
  const words = text.filter(Boolean).join(' ');
  return { ...c, text: words, tag: countyTag(st, c, { plan, regions, body: words }) };
}

/**
 * The tag beside "Where in {state}": what the counties shown add up to, as a share of the state's total when they are a part
 * of it, and in dollars what they leave out: `Counties $346B (69% of $503B) · $157B in no county`. Where the counties add up to
 * more than the state, by how much; where they account for all of it, what they cover. `c` is countyCoverage's; `body` is
 * the note under it (countyNote), which gives every amount the tag does.
 */
export function countyTag(st, c, { plan = 'map', regions = false, body }) {
  const name = plan === 'list' ? 'Old county codes' : regions ? 'Planning regions' : 'Counties';
  const isPart = st.amount > 0 && c.shown >= 0 && c.rest >= 0;
  // More than the state: what exceeds it is every county row, those drawn and those with no outline (rest = amount − shown − elsewhere).
  if (c.rest < 0) return tagOf('gap', `${c.elsewhere ? (plan === 'list' ? 'Old county code rows' : 'County rows') : name} ${money(c.shown + c.elsewhere)} exceed ${money(st.amount)} by ${money(-c.rest)}`, body);
  const parts = [`${name} ${money(c.shown)}${isPart ? ` (${part(c.shown / st.amount)} of ${money(st.amount)})` : ''}`,
    c.elsewhere ? `${money(c.elsewhere)} not drawn` : null,
    c.rest > 0 ? `${money(c.rest)} ${plan === 'list' ? 'under regions or no county' : 'in no county'}` : null].filter(Boolean);
  return parts.length > 1 ? tagOf('gap', parts.join(' · '), body) : tagOf('scope', parts[0], body, [name]);
}
