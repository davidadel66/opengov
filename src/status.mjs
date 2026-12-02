// Freshness: asks each Treasury dataset, live, for its newest date and compares it with what is saved here.
// This is the one check that needs the network at the time it runs.

import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { API, SOURCES, rawFile } from './sources.mjs';
import { DB_PATH } from './build.mjs';

const DAY = 86_400_000;

async function liveLatest(endpoint) {
  const res = await fetch(`${API}${endpoint}?fields=record_date&sort=-record_date&page[size]=1`, { headers: { 'user-agent': 'opengov-data-pipeline' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()).data[0].record_date;
}

export async function status(root, { now = new Date(), log = console.log } = {}) {
  const manifest = JSON.parse(await readFile(join(root, 'data/raw/manifest.json'), 'utf8'));
  const results = [];
  for (const [id, s] of Object.entries(SOURCES).filter(([, s]) => s.role === 'primary')) {
    let ours;
    if (s.per_statement) ours = manifest.files.filter((f) => f.source === id).map((f) => f.record_date).sort().at(-1);
    else ours = JSON.parse(await readFile(join(root, rawFile(id)), 'utf8')).rows.map((r) => r.record_date).sort().at(-1);
    const age = Math.floor((now - new Date(`${ours}T00:00:00Z`)) / DAY);
    let live = null;
    let st;
    let detail;
    try {
      live = await liveLatest(s.endpoint);
      if (live > ours) {
        st = 'fail';
        detail = `Treasury has published ${live}; the saved data stops at ${ours}. Run "opengov update".`;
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
    results.push({ source: id, title: s.title, ours, live, age_days: age, status: st, detail });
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
