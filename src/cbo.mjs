// Downloads the pinned vintages of CBO's ten-year baseline from its open data repository on GitHub (US-CBO/cbo-data), each at
// the pinned commit (CBO_VINTAGES and CBO_COMMIT in sources.mjs), and looks, on every run, for a newer vintage in CBO's
// catalog. A download returns { rows, request } as published, every value as CBO wrote it; fetch.mjs decides what is saved
// and writes nothing until every source has answered.
//
// cbo.gov itself answers scripts with a challenge page (HTTP 403), so the repository is where a script can read CBO's figures;
// CBO says its spreadsheets on cbo.gov are the canonical copy. A file at a commit never changes, so a vintage is downloaded
// only when it is not saved intact at the pinned commit.
//
// An answer is refused, and nothing of it saved, unless it is the vintage asked for: a CSV whose header is
// "date,variable,value", that ends with a line break (a cut-off answer does not), each line a fiscal year, a variable and a
// number, and in which each series OpenGov reads has the vintage's first year and every year after it (projections.mjs). A
// request that fails (no answer, an HTTP error) is asked again, up to four times, and then reported as unanswered; an answer
// that is refused is not asked again in the same run.
//
// The probe reads the catalog on the repository's main branch. It downloads nothing, writes nothing and never fails a run: a
// newer vintage is reported, and OpenGov goes on reading the pinned ones until a person moves CBO_VINTAGES.

import { cboUrl, CBO_CATALOG, CBO_COMMIT } from './sources.mjs';
import { readVintage } from './projections.mjs';

const UA = 'opengov-data-pipeline';
export const HEADER = 'date,variable,value';
/** CBO's name for the dataset in its catalog. */
export const DATASET = 'ten_year_budget';

/** An answer that came and is not the file asked for: refused at once, not asked for again in this run. */
class Refused extends Error {}

async function attempt(url, work, { tries = 4, timeout = 120_000 } = {}) {
  for (let n = 1; ; n++) {
    try {
      return await work(AbortSignal.timeout(timeout));
    } catch (err) {
      if (err instanceof Refused) throw new Error(`${url}: ${err.message}`);
      if (n >= tries) throw new Error(`${url}\n  failed after ${n} attempts: ${err.message}`);
      await new Promise((r) => setTimeout(r, 1000 * n));
    }
  }
}

/** CBO's CSV as rows { date, variable, value }, exactly as written. Throws (a refusal) when it is not that CSV. */
export function csvRows(text) {
  const body = text.replace(/^﻿/, '').replace(/\r\n/g, '\n');
  if (!body.endsWith('\n')) throw new Error('the answer does not end with a line break, so it is taken for a cut-off answer');
  const [header, ...lines] = body.slice(0, -1).split('\n');
  if (header !== HEADER) throw new Error(`the answer begins ${JSON.stringify(header.slice(0, 80))}, not the header "${HEADER}" of CBO's files, so it is not taken for the vintage`);
  return lines.map((line, i) => {
    const cells = line.split(',');
    if (cells.length !== 3) throw new Error(`line ${i + 2} of the answer, ${JSON.stringify(line.slice(0, 80))}, is not a date, a variable and a value`);
    const [date, variable, value] = cells;
    return { date, variable, value };
  });
}

/**
 * One vintage of the ten-year baseline at a commit. Returns { rows, request: { url, commit, vintage } }. Refused unless it is
 * CBO's CSV and every series OpenGov reads is whole (see readVintage in projections.mjs).
 */
export async function fetchVintage(vintage, commit = CBO_COMMIT) {
  const url = cboUrl(vintage, commit);
  const rows = await attempt(url, async (signal) => {
    const res = await fetch(url, { headers: { 'user-agent': UA }, signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    try {
      const rows = csvRows(text);
      readVintage(rows, vintage);
      return rows;
    } catch (err) {
      throw new Refused(`${err.message}. The answer is not saved`);
    }
  });
  return { rows, request: { url, commit, vintage } };
}

/**
 * Has CBO published a vintage of its ten-year baseline newer than the newest of `vintages`? One request: the catalog on the
 * repository's main branch, dataset ten_year_budget, field `vintages`. Returns { newer: [{ source, message }], unreachable:
 * [message] }; never throws.
 */
export async function probeVintages(vintages) {
  const newest = vintages.at(-1);
  const newer = [], unreachable = [];
  try {
    const res = await fetch(CBO_CATALOG, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    let catalog;
    try {
      catalog = JSON.parse(await res.text());
    } catch {
      throw new Error('the answer is not JSON');
    }
    const listed = catalog?.datasets?.find?.((d) => d?.identifier === DATASET)?.vintages;
    if (!Array.isArray(listed)) throw new Error(`the catalog lists no vintages of the dataset ${DATASET}`);
    for (const v of listed.filter((v) => typeof v === 'string' && /^\d{4}-\d\d$/.test(v) && v > newest).sort()) {
      newer.push({ source: 'cbo_baseline', message: `CBO has published a newer baseline (${v}). OpenGov shows ${newest} until CBO_VINTAGES is moved.` });
    }
  } catch (err) {
    unreachable.push(`${CBO_CATALOG}: ${err.message}`);
  }
  return { newer, unreachable };
}
