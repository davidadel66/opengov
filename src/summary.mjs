// What one `opengov update` run did and did not do, in words, and whether it counts as failed.
// Pure: the results of the three steps in, lines of text out.
//
// The last line may say everything is current and no check failed only when that is all true. Anything
// that was not refreshed, not checked, or not published is listed first, by name.
//
// A source that cannot be refreshed in one run does not fail it: the saved copy stands in and the last
// line says so. An answer that is refused in two runs running does (see REFUSED AGAIN below).

import { SOURCES, isShown } from './sources.mjs';
import { skippedReasons } from './validate.mjs';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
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
  const { manifest, changed, problems, notDue = [], compared = [], retried = { waiting: 0, tried: [], failed: [] }, unpublished = [], downloaded = manifest.files.length - notDue.length - compared.filter((c) => !c.downloaded).length } = fetched;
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
  for (const u of unpublished) lines.push(`  Not published yet: ${SOURCES[u.source].title}, fiscal year ${u.record_date}.`);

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
    const years = span(list.map((p) => p.record_date));
    // A problem with no path is a source whose list of files could not be read: none of its files was refreshed.
    const howMany = list.every((p) => p.path) ? plural(list.length, 'file') : 'every file';
    // Table 1 is a cross-check, and also where a finished year's totals "as last revised" come from.
    const use = shown ? 'shown on the site' : source === 'mts_table_1' ? 'used to cross-check, and for the totals "as last revised"' : 'used only to cross-check';
    lines.push(`  Could not be refreshed: ${SOURCES[source].title}${years ? `, ${years}` : ''} (${use}; ${howMany}). ${list[0].message}.`.replace(/\.\.$/, '.'));
    if (kept.length) lines.push(`    ${kept.length === list.length ? 'The' : `For ${kept.length}, the`} copy saved earlier is still used, so ${shown ? 'the site shows what it showed before' : 'its checks compare against the earlier copy'}.`);
    const which = span(lost.map((p) => p.record_date));
    // The Spending Explorer publishes a year's detail months after the year starts, so a year with no saved
    // detail is normal. When USAspending cannot be reached it is not known whether there is anything to
    // download yet: that is said, and is not counted as data the site is missing.
    const maybeUnpublished = source === 'usaspending_explorer';
    if (lost.length) lines.push(`    For ${which || plural(lost.length, 'file')} there is no saved copy${!shown ? ': its checks were not run' : maybeUnpublished ? ". USAspending publishes a year's detail some months into the year, so there may be nothing to download yet; that could not be asked" : ': the site has nothing to show for it'}.`);
    if (shown && lost.length && !maybeUnpublished) gone.push(`${SOURCES[source].title}${which ? ` (${which})` : ''}`);
    const repeated = list.filter(again);
    if (repeated.length) {
      const whichAgain = span(repeated.map((p) => p.record_date));
      const detail = source === 'usaspending_explorer' || source === 'usaspending_state_detail';
      lines.push(`    ${repeated.length === list.length ? 'The answer was' : `For ${repeated.length}, the answer was`} refused in the run before as well (first refused ${span(repeated.map((p) => p.refused_since.slice(0, 10)))}). Look at the source. If it has really withdrawn what is missing, delete the saved file to accept its answer.${detail ? ' While a year is refused, no older year of this source is compared with USAspending.' : ''}`);
      refusedAgain.push(`${SOURCES[source].title}${whichAgain ? ` (${whichAgain})` : ''}`);
    }
  }

  const c = built.counts;
  // The build has just listed each reason a check was not run; here, only how many reasons and how many of them are a missing download.
  const reasons = skippedReasons(built.validations);
  const undownloaded = reasons.filter((s) => /not downloaded|could not be downloaded/.test(s.detail)).reduce((n, s) => n + s.count, 0);
  lines.push(`  Checks: ${c.pass} pass, ${c.fail} fail, ${c.revised} revised by Treasury, ${plural(c.known, 'known discrepancy', 'known discrepancies')}, ${c.skipped} not run${c.skipped ? ` (${plural(reasons.length, 'reason')}, each listed above under "Validation")` : ''}.`);
  if (undownloaded) lines.push(`    ${plural(undownloaded, 'check')} could not be run because the source to compare with was not downloaded.`);

  const stale = fresh.filter((r) => r.status === 'fail'), unknown = fresh.filter((r) => r.status === 'skipped');
  const confirmed = fresh.length - stale.length - unknown.length;
  lines.push(`  Freshness: ${confirmed} of ${fresh.length} Treasury datasets confirmed as the newest Treasury has published${stale.length ? `; ${stale.length} are behind (${stale.map((r) => r.title).join(', ')})` : ''}${unknown.length ? `; ${unknown.length} could not be checked (${unknown[0].detail})` : ''}.`);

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
