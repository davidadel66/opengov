// Freshness: asks each Treasury dataset, live, for its newest date and compares it with what is saved here.
// This is the one check that needs the network at the time it runs.

import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { API, SOURCES, rawFile } from './sources.mjs';
import { DB_PATH } from './build.mjs';

const DAY = 86_400_000;

/** The newest date Treasury's API has for a dataset, by the field that dates its rows (see `date_field` in sources.mjs). */
async function liveLatest(endpoint, field) {
  const res = await fetch(`${API}${endpoint}?fields=${field}&sort=-${field}&page[size]=1`, { headers: { 'user-agent': 'opengov-data-pipeline' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()).data[0][field];
}

/**
 * @param problems  what the download of the same `opengov update` run could not refresh (fetchAllSources' `problems`).
 *   An optional source (see sources.mjs) that had one, and is behind Treasury, is recorded as not checked
 *   (`skipped`, with `not_downloaded: true`), not as a failure: the run has already reported that it could not be
 *   downloaded, and the saved copy stands in until the next run gets it. A source that is not optional still fails.
 */
export async function status(root, { now = new Date(), log = console.log, problems = [] } = {}) {
  const manifest = JSON.parse(await readFile(join(root, 'data/raw/manifest.json'), 'utf8'));
  const results = [];
  // A dataset is checked when figures are built from it and Treasury's API can say how new it is: a primary
  // source with an endpoint, and a usual age to hold it to. (Debt to the Penny's year-end days, for one, has
  // an endpoint but no usual age: its newest year-end is not the newest day Treasury publishes.)
  // A dataset is dated by its `date_field` where it has one: Table OFS-2 by the quarter, not the Bulletin's issue.
  for (const [id, s] of Object.entries(SOURCES).filter(([, s]) => s.role === 'primary' && s.endpoint && s.max_age_days)) {
    const field = s.date_field ?? 'record_date';
    let ours;
    if (s.per_statement) ours = manifest.files.filter((f) => f.source === id).map((f) => f.record_date).sort().at(-1) ?? null;
    // A dataset saved in one file is read from it, when the manifest lists it.
    else ours = manifest.files.some((f) => f.path === rawFile(id)) ? (JSON.parse(await readFile(join(root, rawFile(id)), 'utf8')).rows.map((r) => r[field]).sort().at(-1) ?? null) : null;
    const age = ours === null ? null : Math.floor((now - new Date(`${ours}T00:00:00Z`)) / DAY);
    let live = null;
    let st;
    let detail;
    // This run could not download it (or answered short), and the run does without it: see `problems` above. Whether a
    // saved copy stands in: for a dataset saved whole, the copy saved before; for a new month of a statement table, none
    // (the site leaves out that month's figures from it until it is downloaded).
    const mine = problems.filter((p) => p.source === id);
    const notDownloaded = Boolean(s.optional) && mine.length > 0;
    const standsIn = mine.every((p) => p.kept_previous) ? 'the saved copy stands in' : 'the site leaves out what is built from it until it is';
    try {
      live = await liveLatest(s.endpoint, field);
      if (ours === null) {
        st = notDownloaded ? 'skipped' : 'fail';
        detail = notDownloaded ? `Treasury has published ${live}; nothing from this dataset is saved here, and it could not be downloaded in this run.` : `Treasury has published ${live}; nothing from this dataset is saved here. Run "opengov update".`;
      } else if (live > ours) {
        st = notDownloaded ? 'skipped' : 'fail';
        detail = notDownloaded ? `Treasury has published ${live}; the saved data stops at ${ours}. It could not be downloaded in this run; ${standsIn}.` : `Treasury has published ${live}; the saved data stops at ${ours}. Run "opengov update".`;
      } else if (age > s.max_age_days) {
        st = 'pass';
        detail = `Up to date with Treasury, but Treasury's newest data is ${age} days old (normally under ${s.max_age_days}). Publication may be delayed.`;
      } else {
        st = 'pass';
        detail = null;
      }
    } catch (err) {
      st = 'skipped';
      detail = `Could not reach the Treasury API: ${err.message}`;
    }
    results.push({ source: id, title: s.title, ours, live, age_days: age, status: st, detail, ...(st === 'skipped' && notDownloaded && live !== null ? { not_downloaded: true } : {}) });
    log(`  ${st.toUpperCase().padEnd(7)} ${s.title}: saved ${ours}, Treasury's latest ${live ?? 'unknown'}${detail ? `\n          ${detail}` : ''}`);
  }

  // Record the result next to the other validations, replacing the previous freshness rows.
  if (existsSync(join(root, DB_PATH))) {
    const db = new DatabaseSync(join(root, DB_PATH));
    db.exec('BEGIN');
    db.exec("DELETE FROM validations WHERE kind = 'freshness'");
    const st = db.prepare("INSERT INTO validations (fiscal_year, check_id, kind, name, status, compared_with, detail) VALUES (NULL, ?, 'freshness', ?, ?, ?, ?)");
    for (const r of results) st.run(`freshness.${r.source}`, `${r.title} is the newest Treasury has published`, r.status, `Treasury API, checked ${now.toISOString()}: latest ${r.live ?? 'unknown'}, saved ${r.ours}`, r.detail);
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('freshness_checked_at', ?)").run(now.toISOString());
    db.exec('COMMIT');
    db.close();
  }
  return results;
}
