// Downloads what federal award money in each state was for, from USAspending.gov:
//   - every county's total (one request for the whole country)
//   - contracts by state (one request)
//   - per state: the largest assistance programs, and for contracts the largest agencies and recipients
//
// Like the state totals, these are awards (obligations) by the place the money was used.
// They are not Treasury outlays and do not add up to the budget totals.

import { stateDetailGaps, rowDifferences, describeDifferences, lostEntries, some, ENTRY, COUNTIES_AT_LEAST } from './validate.mjs';

export const SEARCH_URL = 'https://api.usaspending.gov/api/v2/search/';
export const CONTRACT_TYPES = ['A', 'B', 'C', 'D'];
export const KEEP = { programs: 40, agencies: 12, recipients: 15 };
const UA = 'opengov-data-pipeline';
// USAspending drops connections from a client that asks too fast, so go gently: two states at a
// time, one request after another, with a short pause between states.
const CONCURRENCY = 2;
const PAUSE_MS = 1000;

/** One request to USAspending's search: given up on after two minutes, and tried three times. (fetch.mjs asks for the state totals with it.) */
export async function post(path, body) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`${SEARCH_URL}${path}/`, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': UA }, body: JSON.stringify(body), signal: AbortSignal.timeout(120_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      if (attempt >= 3) throw new Error(`${SEARCH_URL}${path}/ ${JSON.stringify(body)}\n  failed after ${attempt} attempts: ${err.message}`);
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

async function pool(items, size, work) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await work(items[i]); }
  }));
  return out;
}

const period = (fy) => [{ start_date: `${fy - 1}-10-01`, end_date: `${fy}-09-30` }];

/** The two requests that cover the whole country: every county's total, and contracts by state. Returns their rows. */
async function nationwide(fy) {
  const time_period = period(fy);
  const rows = [];
  const counties = await post('spending_by_geography', { scope: 'place_of_performance', geo_layer: 'county', filters: { time_period } });
  for (const c of counties.results.filter((r) => r.shape_code).sort((a, b) => a.shape_code.localeCompare(b.shape_code))) {
    rows.push({ level: 'county', fips: c.shape_code, name: c.display_name, amount: c.aggregated_amount, population: c.population, per_capita: c.per_capita });
  }
  const contracts = await post('spending_by_geography', { scope: 'place_of_performance', geo_layer: 'state', filters: { time_period, award_type_codes: CONTRACT_TYPES } });
  for (const c of contracts.results.filter((r) => r.shape_code).sort((a, b) => a.shape_code.localeCompare(b.shape_code))) {
    rows.push({ level: 'contracts_total', state: c.shape_code, name: c.display_name, amount: c.aggregated_amount });
  }
  return rows;
}

/**
 * Compare a saved year with what USAspending says now, without downloading the year again: ask the two
 * nationwide requests (where the whole year takes about 150) and compare every county's total and every
 * state's contracts total with the saved rows. This is how a finished year is kept up to date.
 * What it cannot see is a change in a state's lists of programs, agencies, or recipients that leaves
 * every county's total and the state's contracts total as they were.
 * @param file  the saved file: { rows }
 * @returns {{ same, detail, top }} `top` can be handed to fetchStateDetail, so it does not ask again
 */
export async function checkStateDetail(fy, file) {
  const top = await nationwide(fy);
  const counties = top.filter((r) => r.level === 'county').length;
  // A short answer is not a change at the source. It is refused, as it would be when saving (see stateDetailGaps).
  if (counties < COUNTIES_AT_LEAST) throw new Error(`USAspending answered with ${counties} counties for fiscal year ${fy} (at least ${COUNTIES_AT_LEAST} expected), so the saved copy could not be compared with it`);
  const saved = file.rows.filter((r) => r.level === 'county' || r.level === 'contracts_total');
  // Nor is an answer without a county or a state that the saved copy of a finished year has.
  const lost = lostEntries(saved, top, ENTRY.usaspending_state_detail);
  if (lost.length) throw new Error(`USAspending answered without ${lost.length} of the ${saved.length} county totals and state contracts totals that the saved copy of fiscal year ${fy} has (${some(lost)}), so the saved copy could not be compared with it`);
  const differences = rowDifferences(saved, top, (r) => (r.level === 'county' ? `county ${r.fips}` : `contracts in ${r.state}`));
  if (differences.length) return { same: false, detail: describeDifferences(differences, saved.length, 'county totals and state contracts totals'), top };
  return { same: true, detail: `its ${counties} county totals and ${top.length - counties} state contracts totals are the ones saved`, top };
}

/**
 * @param fy fiscal year
 * @param states two-letter codes to fetch detail for
 * @param top the rows of the two nationwide requests, when checkStateDetail has just asked for them
 * @returns {{ request, rows }} flat rows, each tagged with its level and state
 */
export async function fetchStateDetail(fy, states, log = () => {}, { top = null } = {}) {
  const time_period = period(fy);
  const rows = [...(top ?? (await nationwide(fy)))];

  let done = 0;
  const perState = await pool(states, CONCURRENCY, async (state) => {
    const where = { time_period, place_of_performance_locations: [{ country: 'USA', state }] };
    const programs = await post('spending_by_category/cfda', { filters: where, limit: KEEP.programs, page: 1 });
    const agencies = await post('spending_by_category/awarding_agency', { filters: { ...where, award_type_codes: CONTRACT_TYPES }, limit: KEEP.agencies, page: 1 });
    const recipients = await post('spending_by_category/recipient', { filters: { ...where, award_type_codes: CONTRACT_TYPES }, limit: KEEP.recipients, page: 1 });
    await new Promise((r) => setTimeout(r, PAUSE_MS));
    if (++done % 10 === 0) log(`    ${fy}: ${done}/${states.length} states`);
    return { state, programs: programs.results, agencies: agencies.results, recipients: recipients.results };
  });
  for (const s of perState) {
    for (const p of s.programs) rows.push({ level: 'program', state: s.state, code: p.code, name: p.name, amount: p.amount });
    for (const a of s.agencies) rows.push({ level: 'contract_agency', state: s.state, code: a.code, name: a.name, amount: a.amount });
    for (const r of s.recipients) rows.push({ level: 'contract_recipient', state: s.state, code: r.uei ?? null, name: r.name, amount: r.amount });
  }
  // USAspending answers HTTP 200 with an empty or short list when something is wrong on its side.
  // Every saved year has all three lists for every state asked for, and over 3,200 counties, so an
  // answer without them is refused here and the copy saved earlier is kept.
  const gaps = stateDetailGaps(rows, states);
  if (gaps.length) throw new Error(`USAspending's answer for fiscal year ${fy} is incomplete: ${gaps.join('; ')}`);
  return { request: { url: SEARCH_URL, time_period, scope: 'place_of_performance', contract_award_types: CONTRACT_TYPES, kept: KEEP }, rows };
}
