// Downloads the detail beneath each spending purpose from USAspending.gov's Spending Explorer:
//   purpose (budget function) -> program (federal account) -> what it buys (object class) -> who received it.
//
// These amounts are obligations: money the government committed in the year, counted gross.
// They are a different measure from Treasury's net outlays and are larger, sometimes much larger,
// because money moved between government accounts is counted and collections are not subtracted.
//
// To keep the download reasonable, the lower levels are fetched only for the largest items
// (see LIMITS), and long recipient lists are cut to the largest few with a summary row that
// records how many there were and what they added up to.
//
// USAspending fails on some recipient lists (HTTP 502 after a minute), and not always on the same ones:
// a list it would not return one day can come back the next. So a failed list never replaces a list
// saved earlier (see fetchExplorer), and a list that was never obtained is asked for again on later
// runs, a few at a time (see retryRecipientLists).
//
// A list of programs or of kinds of spending that comes back short is told apart from one that has
// really changed by the amount above it, which comes from a different request: the programs of a
// purpose add up to the purpose, and the kinds of spending of a program to the program, to the cent.
// That holds in every saved year (1,711 programs and 190 purposes in December 2026) and in part-year
// answers. A list that does not add up is not saved. A recipient list has no such amount above it.

import { numberToCents, centsText } from './sources.mjs';
import { rowDifferences, describeDifferences, lostEntries, some, ENTRY } from './validate.mjs';

export const EXPLORER_URL = 'https://api.usaspending.gov/api/v2/spending/';

export const LIMITS = {
  accounts_per_function: 10, // programs that get a "what it buys" breakdown
  classes_per_account: 3, // object classes that get a recipient list
  class_min_share: 0.01, // ...if at least this share of the program
  recipients_kept: 15,
  concurrency: 2, // USAspending drops connections from a client that asks too fast
};

/**
 * Recipient lists USAspending did not return are asked for again on later runs: this many per run,
 * taking turns, each tried this many times. A failed try takes a minute, so this bounds what a run
 * spends on them to about four minutes; over successive runs every missing list keeps being retried.
 */
export const RETRY = { lists_per_run: 4, attempts: 2 };

const UA = 'opengov-data-pipeline';

async function post(body, attempts = 5) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(EXPLORER_URL, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': UA }, body: JSON.stringify(body), signal: AbortSignal.timeout(120_000) });
      if (res.status === 400) return { unavailable: (await res.json()).detail ?? 'HTTP 400' };
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      if (attempt >= attempts) throw new Error(`${EXPLORER_URL} ${JSON.stringify(body)}\n  failed after ${attempt} attempts: ${err.message}`);
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

async function pool(items, size, work) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await work(items[i]);
    }
  }));
  return out;
}

const byAmount = (a, b) => b.amount - a.amount || String(a.name).localeCompare(String(b.name));

/** Refuse a list whose amounts do not add up, to the cent, to the amount USAspending gives for what it is a list of. */
function mustAddUp(list, whole, what) {
  const sum = list.reduce((t, x) => t + numberToCents(x.amount), 0n);
  if (sum !== numberToCents(whole.amount)) throw new Error(`USAspending's ${what} add up to ${centsText(sum)}, but it gives ${centsText(numberToCents(whole.amount))} for "${whole.name}" itself. A list that does not add up is taken for cut off and is not saved`);
}

/** A recipient list is known by the purpose, program, and kind of spending it sits beneath. */
const sameList = (at) => (r) => r.budget_function === at.budget_function && r.federal_account === at.federal_account && r.object_class === at.object_class;

/** The rows saved for one recipient list: the largest recipients, then a summary row with the count and total of all of them. */
function listRows(at, { total, results }, extra = {}) {
  return [
    ...results.slice(0, LIMITS.recipients_kept).map((r) => ({ level: 'recipient', ...at, id: r.id, name: r.name, amount: r.amount })),
    { level: 'recipient_summary', ...at, name: 'All recipients', amount: total, recipient_count: results.length, recipients_kept: Math.min(results.length, LIMITS.recipients_kept), ...extra },
  ];
}

/** One recipient list as { total, results }, or { failed: why } when USAspending does not return it in `attempts` tries. */
async function recipientList(filters, attempts) {
  let res;
  try {
    res = await post({ type: 'recipient', filters }, attempts);
  } catch (err) {
    return { failed: err.message.split('failed after')[1]?.trim() ?? err.message };
  }
  if (res.unavailable) throw new Error(`USAspending would not list the recipients for ${JSON.stringify(filters)}: ${res.unavailable}`);
  return { total: res.total, results: res.results.slice().sort(byAmount) };
}

/**
 * The two upper levels of one fiscal year: its purposes, and every program of each purpose (about 20 requests).
 * A finished year is quarter 4. With no quarter given, the latest quarter USAspending has published is used,
 * but none before `from`: the quarter a saved copy runs through. USAspending can answer that a quarter it
 * has published is not there, and an earlier quarter must not then take the place of the saved one.
 * Returns null if USAspending has not published that quarter (or, with none given, any quarter from `from` on) of the year.
 */
async function upperLevels(fy, log, quarter = null, from = '1') {
  let top = null;
  for (const q of quarter ? [quarter] : ['4', '3', '2', '1'].filter((q) => q >= from)) {
    const res = await post({ type: 'budget_function', filters: { fy: String(fy), quarter: q } });
    if (!res.unavailable) { top = res; quarter = q; break; }
  }
  if (!top) return null;
  const filters = (extra) => ({ fy: String(fy), quarter, ...extra });
  const rows = [];
  const functions = top.results.filter((r) => r.id).sort(byAmount);
  for (const f of top.results.slice().sort(byAmount)) rows.push({ level: 'budget_function', id: f.id, code: f.code, name: f.name, amount: f.amount });

  const accounts = await pool(functions, LIMITS.concurrency, async (f) => {
    const res = await post({ type: 'federal_account', filters: filters({ budget_function: f.id }) });
    if (res.unavailable) throw new Error(`USAspending would not list the programs of "${f.name}", fiscal year ${fy}: ${res.unavailable}`);
    const list = res.results.filter((a) => a.amount !== 0).sort(byAmount).map((a) => ({ ...a, budget_function: f.id }));
    // A purpose with an amount has programs: in every saved year they add up to it to the cent.
    // An empty list is a cut-off answer, and saving it would take the purpose's programs off the site.
    if (!list.length && f.amount !== 0) throw new Error(`USAspending returned no programs for "${f.name}", fiscal year ${fy}, although the purpose has an amount (${f.amount})`);
    mustAddUp(list, f, `programs for the purpose, fiscal year ${fy},`);
    return list;
  });
  for (const list of accounts) for (const a of list) rows.push({ level: 'federal_account', budget_function: a.budget_function, id: a.id, code: a.code, account_number: a.account_number, name: a.name, amount: a.amount });
  log(`    ${fy}: ${functions.length} purposes, ${accounts.flat().length} programs`);
  return { quarter, end_date: top.end_date, filters, accounts, rows };
}

/**
 * Fetch one fiscal year. Returns null if USAspending has not published any period of it, or, when there
 * is a saved copy, none from the quarter that copy runs through on.
 * @param previous  the copy saved earlier, as { request, rows, downloaded_at }, when there is one. If
 *                  USAspending fails to return a recipient list that the saved copy has for the same
 *                  quarter, the saved list is kept, and its summary row says when it was downloaded.
 *                  A list USAspending would not return is never put in the place of one that was saved.
 * @param upper     the purposes and programs, when checkExplorer has just asked for them
 * @returns {{ request, end_date, rows, kept, unavailable }} rows are flat, one per result, each tagged
 *          with its level and parents. `kept` and `unavailable` count the recipient lists USAspending
 *          did not return: those carried over from the saved copy, and those left as a gap.
 */
export async function fetchExplorer(fy, log = () => {}, { previous = null, upper = null } = {}) {
  const top = upper ?? (await upperLevels(fy, log, null, previous?.request.filters.quarter ?? '1'));
  if (!top) return null;
  const { filters, accounts } = top;
  const rows = [...top.rows];

  const detailed = accounts.flatMap((list) => list.filter((a) => a.amount > 0).slice(0, LIMITS.accounts_per_function));
  const classes = await pool(detailed, LIMITS.concurrency, async (a) => {
    const res = await post({ type: 'object_class', filters: filters({ budget_function: a.budget_function, federal_account: a.id }) });
    if (res.unavailable) throw new Error(`USAspending would not list what "${a.name}" buys, fiscal year ${fy}: ${res.unavailable}`);
    const list = res.results.filter((c) => c.amount !== 0).sort(byAmount).map((c) => ({ ...c, account: a }));
    mustAddUp(list, a, `kinds of spending for the program, fiscal year ${fy},`);
    return list;
  });
  for (const list of classes) for (const c of list) rows.push({ level: 'object_class', budget_function: c.account.budget_function, federal_account: c.account.id, id: c.id, code: c.code, name: c.name, amount: c.amount });

  const wanted = classes.flatMap((list) => list.filter((c) => c.amount > 0 && c.amount >= c.account.amount * LIMITS.class_min_share).slice(0, LIMITS.classes_per_account));
  let done = 0;
  const recipients = await pool(wanted, LIMITS.concurrency, async (c) => {
    // USAspending times out on some recipient lists. Record the gap instead of losing the year.
    const list = await recipientList(filters({ budget_function: c.account.budget_function, federal_account: c.account.id, object_class: c.id }), 3);
    if (list.failed) log(`    ${fy}: no recipient list for account ${c.account.id}, class ${c.id} (${list.failed})`);
    else if (++done % 100 === 0) log(`    ${fy}: recipient lists ${done}/${wanted.length}`);
    return { c, list };
  });
  // A saved list stands in only for the same amounts: the same fiscal year and the same quarter of it.
  const saved = previous && previous.request.filters.fy === String(fy) && previous.request.filters.quarter === top.quarter ? previous : null;
  let kept = 0, unavailable = 0;
  for (const { c, list } of recipients) {
    const at = { budget_function: c.account.budget_function, federal_account: c.account.id, object_class: c.id };
    if (!list.failed) { rows.push(...listRows(at, list)); continue; }
    const before = saved ? saved.rows.filter((r) => (r.level === 'recipient' || r.level === 'recipient_summary') && sameList(at)(r)) : [];
    if (before.some((r) => r.level === 'recipient_summary')) {
      // The list as it was saved, marked with the time of the download it came from (its own, if it was already a kept one).
      rows.push(...before.map((r) => (r.level === 'recipient_summary' ? { ...r, downloaded_at: r.downloaded_at ?? saved.downloaded_at } : r)));
      kept++;
    } else {
      rows.push({ level: 'recipient_unavailable', ...at, name: 'USAspending.gov did not return this list' });
      unavailable++;
    }
  }
  if (kept || unavailable) log(`    ${fy}: USAspending did not return ${kept + unavailable} recipient list(s): ${kept} kept from the copy saved earlier, ${unavailable} recorded as unavailable and asked for again on later runs`);
  return { request: { url: EXPLORER_URL, filters: filters({}), levels: ['budget_function', 'federal_account', 'object_class', 'recipient'], limits: LIMITS }, end_date: top.end_date, rows, kept, unavailable };
}

/**
 * Compare a saved year with what USAspending says now, without downloading the year again: ask for its
 * purposes and every program of each purpose (about 20 requests, where the whole year takes several
 * hundred) and compare each one with the saved rows. This is how a finished year is kept up to date.
 * What it cannot see is a change beneath a program (what it buys, who received it) that leaves every
 * program's amount as it was.
 * @param file  the saved file: { request, rows }
 * @returns {{ same, detail, upper }} `upper` can be handed to fetchExplorer, so it does not ask again
 */
export async function checkExplorer(file, log = () => {}) {
  const { fy, quarter } = file.request.filters;
  const upper = await upperLevels(Number(fy), log, quarter);
  if (!upper) throw new Error(`USAspending says quarter ${quarter} of fiscal year ${fy} is not published, although a copy of it was saved earlier`);
  // A finished year does not lose a purpose. An answer without one is a short answer, not a change at the source.
  const lost = lostEntries(file.rows, upper.rows, ENTRY.usaspending_explorer);
  if (lost.length) throw new Error(`USAspending answered without ${lost.length} purpose(s) that the saved copy of fiscal year ${fy} has (${some(lost)}), so the saved copy could not be compared with it`);
  const saved = file.rows.filter((r) => r.level === 'budget_function' || r.level === 'federal_account');
  const key = (r) => (r.level === 'budget_function' ? `purpose ${r.id ?? r.name}` : `purpose ${r.budget_function}, program ${r.id}`);
  const differences = rowDifferences(saved, upper.rows, key);
  const count = (level) => upper.rows.filter((r) => r.level === level).length;
  if (upper.end_date !== file.request.end_date) return { same: false, detail: `USAspending now gives the period as ending ${upper.end_date}; the saved copy ends ${file.request.end_date}`, upper };
  if (differences.length) return { same: false, detail: describeDifferences(differences, saved.length, 'purposes and programs'), upper };
  return { same: true, detail: `its ${count('budget_function')} purposes and ${count('federal_account')} programs are the ones saved`, upper };
}

/** The recipient lists a saved year lacks: [{ budget_function, federal_account, object_class }]. */
export const unavailableLists = (rows) => rows.filter((r) => r.level === 'recipient_unavailable').map((r) => ({ budget_function: r.budget_function, federal_account: r.federal_account, object_class: r.object_class }));

/**
 * Ask again for recipient lists USAspending did not return when their year was downloaded.
 * @param wanted  [{ request, at }]: the saved file's request, and the list as given by unavailableLists
 * @param now     the time of this run; each list obtained is marked with it, since it is newer than the rest of its file
 * @returns for each one, the rows to save in place of its recipient_unavailable row, or null when USAspending still did not return it
 */
export async function retryRecipientLists(wanted, now, log = () => {}) {
  return pool(wanted, LIMITS.concurrency, async ({ request, at }) => {
    const { fy, quarter } = request.filters;
    let list;
    try {
      list = await recipientList({ fy, quarter, ...at }, RETRY.attempts);
    } catch (err) {
      list = { failed: err.message };
    }
    log(`    ${fy}: recipient list for account ${at.federal_account}, class ${at.object_class}: ${list.failed ? `still not returned (${list.failed})` : `obtained, ${list.results.length} recipients`}`);
    return list.failed ? null : listRows(at, list, { downloaded_at: now });
  });
}

/** `rows` with the gap recorded for one recipient list replaced by the list itself, in the same place. */
export function fillList(rows, at, list) {
  const i = rows.findIndex((r) => r.level === 'recipient_unavailable' && sameList(at)(r));
  if (i < 0) throw new Error(`No unavailable recipient list is recorded for ${JSON.stringify(at)}`);
  return [...rows.slice(0, i), ...list, ...rows.slice(i + 1)];
}
