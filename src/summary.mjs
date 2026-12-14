// What one `opengov update` run did and did not do, in words, and whether it counts as failed.
// Pure: the results of the three steps in, lines of text out.
//
// The last line may say everything is current and no check failed only when that is all true. Anything
// that was not refreshed, not checked, or not published is listed first, by name.
//
// A source that cannot be refreshed in one run does not fail it: the saved copy stands in and the last
// line says so. An answer that is refused in two runs running does (see REFUSED AGAIN below), but for the
// pages of who held office and a listing or file of GovInfo's Bill Status laid out another way.

import { SOURCES, FED_DDP, CENSUS_INDICATORS, isShown } from './sources.mjs';
import { skippedReasons } from './validate.mjs';
import { REFERENCE_SOURCES, WEEKLY, DUE_DAYS, naraUrl } from './terms.mjs';
import { CONGRESS, TYPES as BILL_KINDS, congressOn, congressStart } from './billstatus.mjs';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const ordinal = (n) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
const span = (dates) => {
  const d = [...new Set(dates.filter(Boolean))].sort();
  return d.length === 0 ? '' : d.length === 1 ? d[0] : `${d[0]} to ${d.at(-1)}`;
};

/**
 * @param fetched  what fetchAllSources returned: { manifest, changed, problems, notDue, compared, retried, unpublished, downloaded }
 * @param built    what build returned: { counts, validations }
 * @param fresh    what status returned: [{ title, status, detail }]
 * @returns {{ lines: string[], failed: boolean }}
 */
export function updateSummary(fetched, built, fresh) {
  const lines = ['What this run did'];
  const { manifest, changed, problems, notDue = [], compared = [], retried = { waiting: 0, tried: [], failed: [] }, unpublished = [], kept = [], newer = [], cpi_changed: cpiChanged = [], reference = { asked: 0, waiting: [], new_rows: [] }, downloaded = manifest.files.length - notDue.length - compared.filter((c) => !c.downloaded).length - kept.length } = fetched;
  // "Changed" is a file whose answer differs from the copy saved before. Usually the publisher has revised it;
  // it is also what a file looks like the first time it is saved after OpenGov changes what it asks for or keeps.
  const fresh_ = changed.filter((c) => c.kind === 'new').length, revised = changed.filter((c) => c.kind === 'revised').length;
  lines.push(`  Downloaded: ${downloaded} of the ${manifest.files.length} saved files were asked for again and answered in full (${fresh_} new, ${revised} changed since the copy saved before, ${downloaded - fresh_ - revised} unchanged).`);

  const bySource = (list) => Object.entries(Object.groupBy(list, (x) => x.source));
  // An older year of USAspending detail is not downloaded again unless a comparison with the source finds it changed.
  for (const c of compared) {
    lines.push(`  Compared with the source: ${SOURCES[c.source].title}, fiscal year ${c.record_date}. ${c.same ? `Unchanged: ${c.detail}.` : `Changed: ${c.detail}. ${c.downloaded ? 'The year was downloaded again.' : 'It could not be downloaded again, so the copy saved earlier is still used.'}`}`);
  }
  for (const [source, list] of bySource(notDue)) {
    lines.push(`  Not asked for again: ${plural(list.length, 'file')} of ${SOURCES[source].title}. A year takes hundreds of requests, so the two newest years are downloaded again weekly and the older ones are compared with USAspending one per run; last checked ${span(list.map((x) => x.checked_at?.slice(0, 10)))}.`);
  }
  // A year USAspending has not published; a decade of which BLS has no month of a source's series; a chart series BEA's file
  // has no line of, and has never had here; a calendar year of which Treasury publishes no day of a yield curve yet (see
  // fetch.mjs).
  // (The Federal Reserve Board's are keyed by release, BEA's by the day of the file.)
  // (The Census Bureau's data sets are keyed by release; its Table H-5 and FHFA's master file are one file each, read on every run, and
  // what they lack is named in words of its own.)
  const fileOf = (u) => (u.source === 'fed_ddp' ? [`the Board's file`, `The Board's ${FED_DDP[u.record_date]?.title ?? u.record_date} data file`, 'the file changes']
    : u.source === 'census_indicators' ? ["the Census Bureau's data set", `The Census Bureau's ${CENSUS_INDICATORS[u.record_date]?.title ?? u.record_date} data set`, 'it is downloaded, on every run']
      : u.source === 'bea_series_monthly' ? ["BEA's monthly file", `BEA's monthly file of ${u.record_date}`, "BEA's monthly file is read in full"] : ["BEA's file", `BEA's file of ${u.record_date}`, "BEA's file is read in full"]);
  for (const u of unpublished) {
    if (u.source === 'nara_electoral') {
      lines.push(`  Not published yet: ${SOURCES[u.source].title} of the ${u.record_date} election (${naraUrl(u.record_date)}). Nothing is saved for it; it is asked for again in the next run.`);
      continue;
    }
    const one = u.series?.length === 1;
    const versioned = SOURCES[u.source].versioned;
    const [short, file, again] = fileOf(u);
    lines.push(u.series && ['census_income', 'fhfa_hpi'].includes(u.source)
      ? `  Not in ${SOURCES[u.source].title}: ${u.series.join(', ')}. Nothing of it is saved, and the Charts tab leaves its line out; it is looked for again on every run.`
      : u.series
      ? `  Not in ${short}: ${u.series.join(', ')}, of ${SOURCES[u.source].title}. ${file} has no line of ${one ? 'it' : 'them'}, so nothing of ${one ? 'it' : 'them'} is saved and the Charts tab leaves ${one ? 'its line' : 'their lines'} out; ${one ? 'it is' : 'they are'} looked for again whenever ${again}.`
      : versioned === 'decade'
        ? `  Not published: ${SOURCES[u.source].title}, ${u.record_date} to ${Number(u.record_date) + 9}. BLS answered with no month of it for those years, so nothing is saved for that decade; it is asked for again in a later run.`
        : versioned === 'year'
          ? `  Not published yet: ${SOURCES[u.source].title}, ${u.record_date}. Treasury has no day of it for that year, so nothing is saved for the year; it is asked for again in the next run.`
          : `  Not published yet: ${SOURCES[u.source].title}, fiscal year ${u.record_date}.`);
  }
  // Files saved one per release, vintage, decade or year, and pinned files: only the newest is asked for (see fetch.mjs). Informational.
  const earlier = { decade: 'earlier decades', year: 'earlier years' };
  // The pages of who held office (terms.mjs): the weekly ones not due yet, or waiting for a run that downloads no year of USAspending
  // detail; NARA's elections and GPO's directory, each asked for once.
  for (const [source, list] of bySource(kept)) {
    if (WEEKLY.includes(source)) { if (!reference.waiting?.includes(source)) lines.push(`  Not due: ${SOURCES[source].title} (asked for weekly; last checked ${span(list.map((k) => manifest.files.find((f) => f.path === k.path)?.checked_at?.slice(0, 10)))}).`); }
    else if (REFERENCE_SOURCES.includes(source)) lines.push(`  Kept as saved: ${plural(list.length, 'file')} of ${SOURCES[source].title} (each asked for once, while it is not saved).`);
    else lines.push(`  Kept as saved: ${plural(list.length, 'file')} of ${SOURCES[source].title} (${earlier[SOURCES[source].versioned] ?? 'earlier releases or a pinned edition'}; they are not asked for again).`);
  }
  if (reference.waiting?.length) lines.push(`  Not asked for in this run: ${reference.waiting.map((s) => SOURCES[s].title).join('; ')}. ${reference.waiting.length === 1 ? 'It is' : 'They are'} due (asked for every ${DUE_DAYS} days), but this run downloads a year of USAspending detail, so ${reference.waiting.length === 1 ? 'it waits' : 'they wait'} for the next run.`);
  // A row a page of who held office has that its saved copy did not: drawn from this run, so a person should look at it.
  for (const [source, list] of bySource(reference.new_rows ?? [])) {
    for (const r of list.slice(0, 6)) lines.push(`  New on ${SOURCES[source].title}${r.record_date ? ` (${r.record_date})` : ''}: ${r.text}. It is drawn from this run; check it.`);
    if (list.length > 6) lines.push(`    And ${plural(list.length - 6, 'more new row')} on the same page.`);
  }
  for (const n of newer) lines.push(`  Newer edition published: ${n.message}`);
  // Federal money bills (billstatus.mjs): GovInfo's listings answered, the files that changed and were read, and what that took.
  const bills = fetched.bills ?? { kinds: [] };
  if (bills.kinds.length) {
    const sum = (k) => bills.kinds.reduce((n, x) => n + x[k], 0);
    const whole = bills.kinds.length === BILL_KINDS.length;
    lines.push(`  Bills: ${bills.kinds.length} of GovInfo's ${BILL_KINDS.length} ${SOURCES.govinfo_billstatus.title} listings of the ${ordinal(CONGRESS)} Congress read, naming ${sum('listed')} files. ${sum('read') ? `${plural(sum('read'), 'file')} changed and ${sum('read') === 1 ? 'was' : 'were'} read${bills.zips.length ? ` (${bills.zips.join(', ')} from ${bills.zips.length === 1 ? 'its zip' : 'their zips'})` : ''}` : 'None changed'}, in ${bills.seconds} seconds (${plural(bills.asked, 'request')}, ${(bills.bytes / 1e6).toFixed(1)} MB).${whole ? ` ${sum('selected')} bills are kept as money bills.` : ''}`);
  }
  // A new Congress: the bills read stay the pinned one's until a person moves CONGRESS (CONTRIBUTING). Never a failure.
  const sitting = congressOn(manifest.fetched_at ?? '');
  if (sitting > CONGRESS) lines.push(`  A new Congress: the ${ordinal(sitting)} began on ${congressStart(sitting)}. The Bills tab keeps the ${ordinal(CONGRESS)} Congress's bills until CONGRESS in src/billstatus.mjs is moved (see CONTRIBUTING).`);
  // A new BEA release: which fiscal years' GDP it changed, from the checks the build made of it (revision.gdp.<fy>).
  for (const c of changed.filter((c) => c.source === 'bea_nipa')) {
    const moved = built.validations.filter((v) => v.check_id.startsWith('revision.gdp.') && ['revised', 'fail'].includes(v.status) && v.ours !== null && v.theirs !== null);
    const share = (v) => (v.ours - v.theirs) / v.theirs;
    const most = [...moved].sort((a, b) => Math.abs(share(b)) - Math.abs(share(a)))[0];
    const years = span(moved.map((v) => String(v.fiscal_year)));
    const compared = built.validations.some((v) => v.check_id.startsWith('revision.gdp.') && v.status !== 'skipped');
    lines.push(moved.length ? `  GDP revised: BEA's release of ${c.record_date} changed fiscal year${moved.length === 1 ? '' : 's'} ${years} (largest change ${share(most) >= 0 ? '+' : ''}${(share(most) * 100).toFixed(2)}%, ${most.fiscal_year}).` : compared ? `  GDP: BEA's release of ${c.record_date} is saved. It changed no fiscal year whose four quarters the release before had.` : `  GDP: BEA's release of ${c.record_date} is saved, the first here, so there is no earlier release to compare it with.`);
  }
  // A month of CPI-U that BLS now gives differently from the copy saved (see fetch.mjs): BLS does not revise CPI-U once
  // published, and amounts in the dollars of one year are converted with it.
  if (cpiChanged.length) lines.push(`  CPI-U months changed at BLS: ${cpiChanged.slice(0, 6).map((c) => `${c.month} (${c.was} when saved, ${c.now} now)`).join('; ')}${cpiChanged.length > 6 ? `; and ${cpiChanged.length - 6} more` : ''}. BLS does not revise CPI-U as a rule, and amounts in the dollars of one year are converted with it, so look at BLS's series.`);

  // Recipient lists USAspending fails to return: what a download in this run kept or left open, and what was asked for again.
  for (const f of retried.failed ?? []) {
    lines.push(`  Recipient lists: while fiscal year ${f.record_date} was downloaded, USAspending did not return ${plural(f.kept + f.unavailable, 'list')}. ${f.kept} kept from the copy saved earlier, ${f.unavailable} recorded as unavailable.`);
  }
  const obtained = retried.tried.filter((t) => t.obtained);
  const stillUnavailable = retried.waiting - obtained.length + (retried.failed ?? []).reduce((n, f) => n + f.unavailable, 0);
  if (retried.waiting) {
    const which = obtained.map((t) => `fiscal year ${t.record_date}, account ${t.federal_account}, class ${t.object_class}`).join('; ');
    // No list is asked for in a run in which a year of the Spending Explorer could not be refreshed (see fetch.mjs). Why it could not is in that year's own line.
    const blocking = span(problems.filter((p) => p.source === 'usaspending_explorer').map((p) => p.record_date));
    lines.push(`  Recipient lists: ${plural(retried.waiting, 'list')} USAspending did not return earlier ${retried.waiting === 1 ? 'was' : 'were'} saved as unavailable. ${retried.tried.length ? `${retried.tried.length} asked for again, ${obtained.length} obtained${which ? ` (${which})` : ''}; the others take their turn on later runs.` : `None was asked for again, because the Spending Explorer could not be refreshed earlier in this run${blocking ? ` (fiscal year ${blocking}; see below)` : ''}.`}`);
  }

  // Sources that could not be refreshed, each named, with what it is used for and whether a saved copy stands in.
  // REFUSED AGAIN: an answer that came and was refused, for a file whose answer the run before refused too
  // (`refused_since` is carried from one manifest to the next; see fetch.mjs). Once can be a cut-off answer.
  // Twice running, the source keeps answering short or has really withdrawn something, and nothing will
  // refresh that file until a person has looked. That fails the run, so that it is seen without reading this far.
  const again = (p) => Boolean(p.refused_since) && p.refused_since < manifest.fetched_at;
  const refusedAgain = [];
  const gone = [];
  for (const [source, list] of bySource(problems)) {
    const shown = isShown(source);
    const kept = list.filter((p) => p.kept_previous), lost = list.filter((p) => !p.kept_previous);
    // GovInfo's Bill Status: each kind named, with its own reason (one kind's listing may be laid out another way, another's zip not
    // answered, a third not asked for because of it).
    const each = source === 'govinfo_billstatus' && list.length > 1;
    const years = each ? list.map((p) => p.record_date).join(', ') : span(list.map((p) => p.record_date));
    // A problem with no path is a source whose list of files could not be read: none of its files was refreshed.
    const howMany = list.every((p) => p.path) ? plural(list.length, 'file') : 'every file';
    const use = shown ? 'shown on the site' : 'used only to cross-check';
    lines.push(`  Could not be refreshed: ${SOURCES[source].title}${years ? `, ${years}` : ''} (${use}; ${howMany}).${each ? '' : ` ${list[0].message}.`.replace(/\.\.$/, '.')}`);
    if (each) for (const p of list) lines.push(`    ${p.record_date}: ${p.message}.`.replace(/\.\.$/, '.'));
    if (kept.length) lines.push(`    ${kept.length === list.length ? 'The' : `For ${kept.length}, the`} copy saved earlier is still used, so ${shown ? 'the site shows what it showed before' : 'its checks compare against the earlier copy'}.`);
    // GovInfo's Bill Status: how old each kind's saved copy is, so a kind left behind run after run is seen (the day it last matched
    // GovInfo's listing: its manifest entry's checked_at, which a run that cannot refresh it leaves as it was).
    if (source === 'govinfo_billstatus' && kept.length) {
      const last = kept.map((p) => [p.record_date, manifest.files.find((f) => f.path === p.path)?.checked_at?.slice(0, 10)]).filter(([, d]) => d);
      if (last.length) lines.push(`    Last read in full from GovInfo: ${Object.entries(Object.groupBy(last, ([, d]) => d)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([d, ks]) => `${ks.map(([k]) => k).join(', ')} on ${d}`).join('; ')}.`);
    }
    const which = span(lost.map((p) => p.record_date));
    // The Spending Explorer publishes a year's detail months after the year starts, so a year with no saved
    // detail is normal. When USAspending cannot be reached it is not known whether there is anything to
    // download yet: that is said, and is not counted as data the site is missing.
    const maybeUnpublished = source === 'usaspending_explorer';
    // An optional source (see sources.mjs): the site draws what is built from it only when it is there.
    const optional = Boolean(SOURCES[source].optional);
    // A source saved one file per release or vintage (see sources.mjs): each revises the one before and covers what it
    // covered, so a release or vintage newer than every saved one, and not saved, has the newest saved one standing in
    // for it. (A decade of BLS months does not cover the next decade.)
    const standIn = (p) => {
      if (!shown || !['release', 'vintage'].includes(SOURCES[source].versioned) || !p.record_date) return undefined;
      const keys = manifest.files.filter((f) => f.source === source).map((f) => f.record_date).sort();
      return keys.length && keys.at(-1) < p.record_date ? keys.at(-1) : undefined;
    };
    for (const p of lost.filter(standIn)) lines.push(`    For ${p.record_date} there is no saved copy: until it is downloaded, the newest saved file, ${standIn(p)}, stands in for it, and the checks of ${p.record_date} are not run.`);
    const none = lost.filter((p) => !standIn(p));
    const whichNone = span(none.map((p) => p.record_date));
    if (none.length) lines.push(`    For ${whichNone || plural(none.length, 'file')} there is no saved copy${REFERENCE_SOURCES.includes(source) ? ': who held office is made from the saved pages only, so what needs this one waits until it is saved' : !shown ? ': its checks were not run' : maybeUnpublished ? ". USAspending publishes a year's detail some months into the year, so there may be nothing to download yet; that could not be asked" : optional ? ': the site leaves out what is built from it, and its checks were not run, until it is downloaded' : ': the site has nothing to show for it'}.`);
    if (shown && lost.length && !maybeUnpublished && !optional) gone.push(`${SOURCES[source].title}${which ? ` (${which})` : ''}`);
    // A listing or file of GovInfo's Bill Status laid out another way (refused_as 'layout'): reported on every run, never a failure, so a
    // file GovInfo has spoiled or a change to its format does not stop the budget data. A bill lost from a listing is not one of them.
    const laidOut = list.filter(again).filter((p) => p.refused_as === 'layout');
    if (laidOut.length) lines.push(`    ${laidOut.length === list.length ? 'The answer was' : `For ${laidOut.map((p) => p.record_date).join(', ')}, the answer was`} refused in the run before as well (first refused ${span(laidOut.map((p) => p.refused_since.slice(0, 10)))}). GovInfo's listing or file is laid out in a way OpenGov does not read: look at it. Until it can be read, the saved copy stands. This does not fail the run.`);
    const repeated = list.filter(again).filter((p) => p.refused_as !== 'layout');
    // A page of who held office is context drawn beside a chart: its refusal is reported, every run, and never fails one.
    const reference_ = REFERENCE_SOURCES.includes(source);
    if (repeated.length && reference_) lines.push(`    ${repeated.length === list.length ? 'The answer was' : `For ${repeated.length}, the answer was`} refused in the run before as well (first refused ${span(repeated.map((p) => p.refused_since.slice(0, 10)))}). Look at the page: until its rows can be read again, the saved rows stand. This does not fail the run.`);
    else if (repeated.length) {
      const whichAgain = span(repeated.map((p) => p.record_date));
      const detail = source === 'usaspending_explorer' || source === 'usaspending_state_detail';
      // A source saved one file per release, vintage or decade keeps earlier files its publisher may no longer serve, so
      // deleting one is not the general answer for it (see heldTo in fetch.mjs).
      const advice = SOURCES[source].versioned ? 'Look at the source. A saved file of it may be an earlier release that the publisher no longer serves, so delete one only where the reason above says to.' : 'Look at the source. If it has really withdrawn what is missing, delete the saved file to accept its answer.';
      lines.push(`    ${repeated.length === list.length ? 'The answer was' : `For ${repeated.length}, the answer was`} refused in the run before as well (first refused ${span(repeated.map((p) => p.refused_since.slice(0, 10)))}). ${advice}${detail ? ' While a year is refused, no older year of this source is compared with USAspending.' : ''}`);
      refusedAgain.push(`${SOURCES[source].title}${whichAgain ? ` (${whichAgain})` : ''}`);
    }
  }

  const c = built.counts;
  // The build has just listed each reason a check was not run; here, only how many reasons and how many of them are a missing download.
  const reasons = skippedReasons(built.validations);
  const undownloaded = reasons.filter((s) => /not downloaded|could not be downloaded/.test(s.detail)).reduce((n, s) => n + s.count, 0);
  lines.push(`  Checks: ${c.pass} pass, ${c.fail} fail, ${c.revised} revised by Treasury, ${plural(c.known, 'known discrepancy', 'known discrepancies')}, ${c.skipped} not run${c.skipped ? ` (${plural(reasons.length, 'reason')}, each listed above under "Validation")` : ''}.`);
  if (undownloaded) lines.push(`    ${plural(undownloaded, 'check')} could not be run because the source to compare with was not downloaded.`);

  // Behind Treasury because this run could not download it: an optional source (see status.mjs), already listed
  // above as not refreshed. That is not a failure; the saved copy stands in until the next run gets it.
  const held = fresh.filter((r) => r.status === 'skipped' && r.not_downloaded);
  const stale = fresh.filter((r) => r.status === 'fail'), unknown = fresh.filter((r) => r.status === 'skipped' && !r.not_downloaded);
  const confirmed = fresh.length - stale.length - unknown.length - held.length;
  lines.push(`  Freshness: ${confirmed} of ${fresh.length} Treasury datasets confirmed as the newest Treasury has published${stale.length ? `; ${stale.length} are behind (${stale.map((r) => r.title).join(', ')})` : ''}${held.length ? `; ${held.length} ${held.length === 1 ? 'is' : 'are'} behind because ${held.length === 1 ? 'it' : 'they'} could not be downloaded in this run, as listed above (${held.map((r) => r.title).join(', ')})` : ''}${unknown.length ? `; ${unknown.length} could not be checked (${unknown[0].detail})` : ''}.`);

  const failures = [];
  if (c.fail) failures.push(`${plural(c.fail, 'check')} failed`);
  if (stale.length) failures.push('Treasury has published data that is not saved here');
  if (gone.length) failures.push(`data the site shows could not be downloaded and no saved copy exists: ${gone.join('; ')}`);
  if (refusedAgain.length) failures.push(`an answer was refused in two runs running, so a person has to look at the source: ${refusedAgain.join('; ')}`);
  const failed = failures.length > 0;
  const partial = problems.length > 0 || unknown.length > 0;
  if (failed) lines.push(`Finished with failures: ${failures.join('; ')}. Run "opengov report" for details.`);
  else if (partial) lines.push(`Finished. No check that ran failed, but ${[problems.length ? 'not every source could be refreshed' : null, unknown.length ? 'freshness could not be confirmed' : null].filter(Boolean).join(' and ')} (listed above), so the saved data may not be current.`);
  else lines.push(`Finished. Every source that was due was downloaded in full${stillUnavailable ? `, except ${plural(stillUnavailable, 'recipient list')} USAspending still does not return (above)` : ''}, the saved data is the newest Treasury has published, and no check that ran failed.`);
  return { lines, failed };
}
