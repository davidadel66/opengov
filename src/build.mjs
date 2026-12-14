// Rebuilds the database and the JSON export from data/raw/.
// Runs offline. Same raw files in, same output out.

import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { existsSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { dirname, join, sep } from 'node:path';
import { API, SOURCES, rawFile, verifyUrl, downloadedAt, checkedAt, numberToCents, unitsToCents, toDollars, withCents, OMB_EDITION, CBO_VINTAGES, CBO_COMMIT } from './sources.mjs';
import { buildYear, debtFigure, debtFiscalYear, fiscalYearSpan, priorRowsOf, PRIOR_FIELD } from './transform.mjs';
import { validate, summarize, skippedReasons, latestRestatement } from './validate.mjs';
import { worksheetRows } from './census.mjs';
import { FUNDS, table6Figures, table8Figures, pennySplit, yearEndRow, govAccounts, debtHolders, interestRates, ownershipValues, rateValues } from './debt.mjs';
import { perspectiveOf, statePopulation, perPerson, vintageOrder, FIRST_YEAR } from './perspective.mjs';
import { readTables, historyOf, editionOf, rowCell, TABLE_IDS } from './history.mjs';
import { DATABASE_FILES } from './omb.mjs';
import { accountsOf, requestOf } from './accounts.mjs';
import { projectionsOf, SERIES } from './projections.mjs';
import { chartsOf } from './charts.mjs';
import { YIELD_SOURCES } from './yields.mjs';
import { NO_VALUE, FED_RELEASES, releaseOfKey } from './fed-ddp.mjs';
import { dtsClosing } from './dts.mjs';
import { NOT_AVAILABLE } from './census-indicators.mjs';
import { WEEKLY, NARA, CDIR, REFERENCE_SOURCES, termsOf } from './terms.mjs';
import { TYPES as BILL_KINDS, CONGRESS, keyOf as billKey, billsOf } from './billstatus.mjs';

/**
 * The date a saved row is stored under in raw_rows, for a source saved whole in one file whose rows carry no date of their own: the
 * period the row is about (Table H-5's year, a month of FHFA's index). Every other source's rows, or file, have one.
 */
const ROW_PERIOD = { census_income: (r) => r.year, fhfa_hpi: (r) => `${r.yr}-${String(r.period).padStart(2, '0')}` };

/** The unit of a Census Bureau data set's values, as series_values names units, from its data type's unit code. */
const CENSUS_UNITS = { MLN$: 'millions', BLN$: 'billions', K: 'thousands', PCT: 'percent' };

/** The unit of a Federal Reserve Board series' values, as series_values names units, from its header (unit and multiplier). */
const fedUnit = (c) => (c.unit === 'Currency' ? { 1000000: 'millions', '1e+09': 'billions' }[c.multiplier] : /^Percent/.test(c.unit) ? 'percent' : 'index');

export const DB_PATH = 'data/opengov.sqlite';

function kindOf(id) {
  if (id.endsWith('_latest')) return ['latest_total', null];
  if (id === 'balance') return ['balance', null];
  if (id === 'debt.total' || id === 'debt.public_budget') return ['debt', null];
  // The two parts of the total debt: held by the public, and by government accounts.
  if (id === 'debt.public' || id === 'debt.intragov') return ['debt', 'debt.total'];
  if (id.startsWith('financing.')) return ['financing', null];
  if (id.startsWith('trust.')) return ['trust_fund', null];
  if (id.startsWith('flow.')) return ['flow', null];
  if (id.startsWith('receipts.')) return [id === 'receipts.total' ? 'total' : 'receipt', null];
  if (id.startsWith('outlays.')) return ['total', null];
  if (id.startsWith('function.')) return ['function', null];
  const parts = id.split('.');
  // agency.x is an agency, agency.x.y a bureau, and anything deeper a line inside its parent.
  return parts.length === 2 ? ['agency', null] : [parts.length === 3 ? 'bureau' : 'line', parts.slice(0, -1).join('.')];
}

/**
 * Read every saved download the manifest lists, and stop unless each one is exactly the file that was
 * downloaded: present, and with the SHA-256 the manifest recorded for it. An edited, damaged, or
 * half-updated file is refused here, before any number is taken from it.
 * Returns { files: Map(path -> parsed file), unlisted: paths under data/raw/ the manifest does not list }.
 * An unlisted file has no checksum to hold it to, so it is never read.
 */
export async function readRawFiles(root, manifest) {
  const files = new Map();
  const wrong = [];
  for (const f of manifest.files) {
    let bytes;
    try {
      bytes = await readFile(join(root, f.path));
    } catch {
      wrong.push(`${f.path} is listed in the manifest but is not there`);
      continue;
    }
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (sha256 !== f.sha256) wrong.push(`${f.path} is not the file that was downloaded: its SHA-256 is ${sha256.slice(0, 16)}..., the manifest recorded ${String(f.sha256).slice(0, 16)}...`);
    else files.set(f.path, JSON.parse(bytes.toString('utf8')));
  }
  if (wrong.length) throw new Error(`Nothing was built: ${wrong.length} saved download(s) do not match data/raw/manifest.json.\n  ${wrong.join('\n  ')}\nRun "opengov update" to download them again, or restore them from version control.`);
  const listed = new Set(manifest.files.map((f) => f.path));
  const onDisk = (await readdir(join(root, 'data/raw'), { recursive: true })).map((p) => `data/raw/${p.split('\\').join('/')}`).filter((p) => p.endsWith('.json') && p !== 'data/raw/manifest.json');
  return { files, unlisted: onDisk.filter((p) => !listed.has(p)).sort() };
}

/** Read data/raw/ and compute everything. No writing. */
export async function compute(root) {
  const read = async (p) => JSON.parse(await readFile(join(root, p), 'utf8'));
  const readIf = async (p) => (existsSync(join(root, p)) ? read(p) : null);

  const manifest = await read('data/raw/manifest.json');
  // Only files the manifest lists are used, each checked against its checksum first.
  const { files: raw, unlisted } = await readRawFiles(root, manifest);
  const saved = (src, date) => raw.get(rawFile(src, date)) ?? null;
  const need = (src, date) => {
    const file = saved(src, date);
    if (!file) throw new Error(`data/raw/manifest.json does not list ${rawFile(src, date)}, which the build cannot do without. Run "opengov update".`);
    return file;
  };
  const listed = (src) => manifest.files.filter((f) => f.source === src).map((f) => f.record_date).sort();
  const entries = new Map(manifest.files.map((f) => [f.path, f]));
  // When the figures in a saved file were downloaded. It moves only when a download returns different
  // figures, so the export, which carries it, does not change on a run in which no source has changed.
  const downloaded = (src, date) => downloadedAt(manifest, entries.get(rawFile(src, date)));

  const debtRaw = need('debt_outstanding');
  const penny = need('debt_to_penny');
  // Every published row is the closing debt of one fiscal year. Two rows for one year would mean one is dropped.
  const debtByFy = new Map();
  for (const r of debtRaw.rows) {
    const fy = debtFiscalYear(r);
    if (debtByFy.has(fy)) throw new Error(`Historical Debt Outstanding: the rows dated ${debtByFy.get(fy).record_date} and ${r.record_date} both fall in fiscal year ${fy}. Has Treasury changed the dataset?`);
    debtByFy.set(fy, r);
  }

  const years = [];
  const table1 = new Map();
  for (const date of listed('mts_table_9')) {
    const t9 = need('mts_table_9', date);
    const t5 = need('mts_table_5', date);
    const fy = Number(t9.rows[0].record_fiscal_year);
    const twice = years.find((y) => y.fiscal_year === fy);
    if (twice) throw new Error(`The manifest lists two statements for fiscal year ${fy}, dated ${twice.record_date} and ${date}. Only each September and the newest month are kept.`);
    const complete = date.slice(5, 7) === '09';
    const asDebt = (row) => (row ? { src: 'debt_outstanding', field: 'debt_outstanding_amt', row } : null);
    years.push(
      buildYear({
        t9: t9.rows,
        t5: t5.rows,
        debt: complete ? asDebt(debtByFy.get(fy)) : { src: 'debt_to_penny', field: 'tot_pub_debt_out_amt', row: penny.rows[0] },
        debtPrior: complete ? asDebt(debtByFy.get(fy - 1)) : null,
      }),
    );
  }
  // Every Table 1 the manifest lists is read, not only those of the statements built above. When a new
  // month's Table 1 could not be downloaded, last month's is still listed (see fetch.mjs), without its
  // Tables 9 and 5, and it is still the newest thing saved about the year before: that year's totals
  // "as last revised" and their checks go on using it until the new month's is saved.
  for (const date of listed('mts_table_1')) table1.set(date, need('mts_table_1', date).rows);

  // Treasury keeps revising a finished year in later statements. Publish those newer totals
  // alongside the September ones, so a reader can use whichever they need.
  const LATEST = [
    ['receipts.total_latest', 'Money in, as last revised', 'current_month_gross_rcpt_amt', 'receipts', 'row'],
    ['outlays.total_latest', 'Money out, as last revised', 'current_month_gross_outly_amt', 'outlays', 'row'],
    ['balance_latest', 'Surplus or deficit, as last revised', 'current_month_dfct_sur_amt', 'balance', 'neg'],
  ];
  for (const y of years.filter((y) => y.complete)) {
    const re = latestRestatement(table1, y.fiscal_year, y.record_date);
    if (!re) continue;
    for (const [id, label, field, key, calc] of LATEST) {
      const figure = {
        id,
        label,
        desc: `Treasury's most recent figure for this fiscal year, from the statement dated ${re.date}. It can differ from the September statement, which is the only one with the full category breakdown.${calc === 'neg' ? ' Table 1 publishes a deficit as a positive number; here, as everywhere else in OpenGov, a deficit is negative.' : ''}`,
        value: toDollars(re.totals.cents[key]),
        prior: null,
        src: 'mts_table_1',
        date: re.date,
        field,
        rows: [[re.totals.row.src_line_nbr, `FY ${y.fiscal_year} ${re.totals.row.classification_desc}`, re.totals.row[field]]],
        calc,
      };
      y.figures[id] = withCents(figure, { value: re.totals.cents[key], prior: null });
    }
  }

  // The debt, how it was financed, and the trust funds (see debt.mjs). Tables 6, 6-D and 8 come with each
  // statement; a table that was not downloaded leaves its figures out, and its checks say why.
  // The split of the debt is Debt to the Penny's: on the last day of a finished year (or the Friday before,
  // for a year-end on a weekend), and on its newest day for the year in progress. Last year's amount is the
  // split at the end of the fiscal year before.
  const pennyFyEnd = saved('debt_to_penny_fy_end')?.rows ?? null;
  const statements = new Map();
  for (const y of years) {
    const tables = {};
    // Interest Expense is not part of the statement; it is saved for the same months and checked against Table 5.
    for (const table of ['mts_table_6', 'mts_table_6d', 'mts_table_8', 'interest_expense']) {
      const file = saved(table, y.record_date);
      if (file) tables[table] = file.rows;
    }
    statements.set(y.record_date, tables);
    if (tables.mts_table_6) Object.assign(y.figures, table6Figures(tables.mts_table_6, y.record_date));
    if (tables.mts_table_8) Object.assign(y.figures, table8Figures(tables.mts_table_8, y.record_date));
    y.gov_accounts = tables.mts_table_6d ? govAccounts(tables.mts_table_6d, y.record_date) : null;
    const endOf = (fy) => (pennyFyEnd && debtByFy.has(fy) ? yearEndRow(pennyFyEnd, debtByFy.get(fy).record_date) : null);
    const row = y.complete ? endOf(y.fiscal_year) : penny.rows[0];
    if (row) Object.assign(y.figures, pennySplit({ src: y.complete ? 'debt_to_penny_fy_end' : 'debt_to_penny', row, prior: endOf(y.fiscal_year - 1) }));
  }

  // Years before the Monthly Treasury Statement data begins only have the year-end debt.
  // `prior` is the closing debt of the fiscal year before, however long that year was (see fiscalYearSpan).
  const withStatement = new Set(years.map((y) => y.fiscal_year));
  const debtOnly = [...debtByFy.keys()].filter((fy) => !withStatement.has(fy)).sort((a, b) => a - b).map((fy) => ({ fiscal_year: fy, ...fiscalYearSpan(fy), figure: debtFigure(debtByFy.get(fy), debtByFy.get(fy - 1)) }));

  // What amounts are converted with (see perspective.mjs): BEA's GDP, one saved file per release, oldest first; BLS's CPI-U,
  // one file per decade, oldest first; and the Census Bureau's population, one file per vintage or pinned file, earliest
  // vintage first.
  const bea = listed('bea_nipa').map((key) => ({ key, file: saved('bea_nipa', key) }));
  const census = listed('census_population').map((key) => ({ key, file: saved('census_population', key) })).sort((a, b) => vintageOrder(a.key) - vintageOrder(b.key));
  const bls = listed('bls_cpi').map((key) => ({ key, file: saved('bls_cpi', key) }));
  // BLS's monthly series for the Charts tab, one file per decade, oldest first (see fetch.mjs).
  const blsSeries = listed('bls_series').map((key) => ({ key, file: saved('bls_series', key) }));
  // BEA's quarterly series for the Charts tab, read from the same file as GDP and saved one file per release, oldest first.
  const beaSeries = listed('bea_series').map((key) => ({ key, file: saved('bea_series', key) }));
  // Treasury's daily par yield curves for the Charts tab, one file per curve and calendar year, oldest first.
  const yields = Object.fromEntries(YIELD_SOURCES.map((src) => [src, listed(src).map((key) => ({ key, file: saved(src, key) }))]));
  // BEA's monthly series for the Charts tab, one file per release, oldest first; the Federal Reserve Board's, by release (H15, H41,
  // ...), each release's own file and its daily series' files by year (fed-ddp.mjs fedFiles), as { parts: [{ key, file }], rows }
  // (every part's rows); and Treasury's daily cash (the Daily Treasury Statement), one file per calendar year, oldest first.
  const beaMonthly = listed('bea_series_monthly').map((key) => ({ key, file: saved('bea_series_monthly', key) }));
  const fedSaved = listed('fed_ddp').map((key) => ({ key, file: saved('fed_ddp', key) }));
  const fed = Object.fromEntries(FED_RELEASES.map((release) => [release, fedSaved.filter((f) => releaseOfKey(f.key) === release).sort((a, b) => (a.key < b.key ? -1 : 1))]).filter(([, parts]) => parts.length).map(([release, parts]) => [release, { parts, rows: parts.flatMap((p) => p.file.rows) }]));
  const dts = listed('dts_cash').map((key) => ({ key, file: saved('dts_cash', key) }));
  // The Census Bureau's economic indicators, one file per release (MARTS, RESCONST, HV, FTD); its Table H-5 of household income; and
  // FHFA's house price index: each saved whole, null while not saved.
  const indicators = Object.fromEntries(listed('census_indicators').map((key) => [key, saved('census_indicators', key)]));
  const income = saved('census_income');
  const fhfa = saved('fhfa_hpi');
  // Who held office (terms.mjs): the saved rows of its pages, made into charts/terms.json. While a page it needs is not saved there is
  // no file (the site then draws no ribbons and offers no By president), and its checks say why. Its saved rows passed these checks
  // when they were downloaded (fetch.mjs), so rows that can no longer be read are reported, not a reason to stop the build. A
  // presidency is split at each inauguration up to the newest day of the data.
  const referenceFiles = [...WEEKLY, ...listed(NARA).map((y) => [NARA, y])].map((k) => (Array.isArray(k) ? rawFile(...k) : rawFile(k))).filter((p) => entries.has(p));
  let termsBuilt = null, termsError = null;
  try {
    termsBuilt = termsOf({
      files: Object.fromEntries([...WEEKLY, CDIR].map((k) => [k, saved(k)])),
      nara: Object.fromEntries(listed(NARA).map((y) => [y, saved(NARA, y)])),
      read: Object.fromEntries(WEEKLY.filter((k) => entries.has(rawFile(k))).map((k) => [k, downloadedAt(manifest, entries.get(rawFile(k))).slice(0, 10)])),
      day: dataChangedAt(manifest).slice(0, 10),
      paths: rawFile,
    });
  } catch (err) {
    termsError = err.message;
  }
  // When its rows last changed: the newest change to a page it is made from.
  const terms = termsBuilt?.terms ? { schema: 1, data_changed_at: referenceFiles.map((p) => entries.get(p).changed_at).sort().at(-1), ...termsBuilt.terms } : null;

  // Federal money bills of the Congress (billstatus.mjs): the saved files of GovInfo's Bill Status, one per kind of measure, made into
  // bills/federal-119.json. Null while a kind is not saved (the Bills tab keeps its placeholder, and the check of the listings says why).
  const billFiles = Object.fromEntries(BILL_KINDS.map((t) => [t, saved('govinfo_billstatus', billKey(t))]));
  const billsBuilt = billsOf({ files: billFiles, paths: (t) => rawFile('govinfo_billstatus', billKey(t)), source: { key: 'govinfo_billstatus', ...SOURCES.govinfo_billstatus } });
  // When its rows last changed: the newest change to a kind's saved file.
  const bills = billsBuilt.bills ? { schema: 1, congress: billsBuilt.bills.congress, data_changed_at: BILL_KINDS.map((t) => entries.get(rawFile('govinfo_billstatus', billKey(t))).changed_at).sort().at(-1), ...billsBuilt.bills } : null;

  // Federal award money by state (a different measure from the budget totals; see sources.mjs). USAspending divides by
  // the 2020 census count in every year; beside it, each state's population on 1 July of the fiscal year, as the Census
  // Bureau estimates it, and the amount per person that gives (calculated).
  const states = [];
  for (const y of years) {
    const file = saved('usaspending_states', String(y.fiscal_year));
    if (!file) continue;
    const estimate = statePopulation(census, y.fiscal_year);
    states.push({
      fiscal_year: y.fiscal_year,
      complete: y.complete,
      ...awardsPeriod(y.fiscal_year, file.request.filters.time_period, downloaded('usaspending_states', String(y.fiscal_year))),
      source: 'usaspending_states',
      url: file.url,
      request: file.request,
      raw_path: rawFile('usaspending_states', String(y.fiscal_year)),
      population_estimates: estimate ? { file: estimate.file, vintage: estimate.vintage, title: estimate.title, url: estimate.url, raw_path: estimate.raw_path, date: estimate.date, substitute: estimate.substitute } : null,
      states: file.rows.map((r) => {
        const people = estimate?.byPlace.get(r.shape_code) ?? null;
        return { code: r.shape_code, name: r.display_name, amount: r.aggregated_amount, population: r.population, per_person: r.per_capita, population_estimate: people, per_person_estimate: perPerson(r.aggregated_amount, people) };
      }),
    });
  }

  // The detail beneath each purpose, from USAspending's Spending Explorer (obligations; see explorer.mjs).
  const detail = [];
  for (const y of years) {
    const file = saved('usaspending_explorer', String(y.fiscal_year));
    if (file) detail.push(buildDetail(y, file, downloaded('usaspending_explorer', String(y.fiscal_year))));
  }

  // What the award money in each state was for, and county totals.
  const stateDetail = [];
  for (const y of years) {
    const file = saved('usaspending_state_detail', String(y.fiscal_year));
    if (file) stateDetail.push({ fiscal_year: y.fiscal_year, complete: y.complete, ...awardsPeriod(y.fiscal_year, file.request.time_period, downloaded('usaspending_state_detail', String(y.fiscal_year))), source: 'usaspending_state_detail', url: file.url, request: file.request, raw_path: rawFile('usaspending_state_detail', String(y.fiscal_year)), rows: file.rows.map((r, i) => ({ ...r, position: i + 1 })) });
  }

  // Each state government's own budget, from the Census Bureau.
  const budgets = listed('census_state_finances').map((year) => buildBudgets(Number(year), saved('census_state_finances', year)));

  // Who holds the debt (Table OFS-2 of the Treasury Bulletin) and the average interest rate on it, each saved
  // whole in one file. A file that was not downloaded leaves its export file out (see debt.mjs).
  const ofs2 = saved('ofs2_ownership')?.rows ?? null;
  const rates = saved('avg_interest_rates')?.rows ?? null;
  // OMB's Historical Tables and Public Budget Database, the pinned edition only (OMB_EDITION): files of any other edition
  // the manifest lists are checked against their checksums like every file, and not read here.
  const E = OMB_EDITION;
  const ombTables = readTables(Object.fromEntries(TABLE_IDS.map((t) => [t, saved('omb_historical_tables', `${E}-${t}`)])));
  const ombDatabase = Object.fromEntries(DATABASE_FILES.map((k) => [k, saved('omb_budget_database', `${E}-${k}`)]));
  const explanations = await readIf('validation/omb-explanations.json');
  // GDP, CPI-U and the population for every fiscal year from 1940, and the base year of "dollars of one year". GDP before
  // fiscal year 1948, which BEA's quarters do not reach, is OMB's (Table 10.1).
  const t101 = ombTables['10.1'];
  const gdpEarly = t101 ? { cells: new Map(Array.from({ length: 1948 - FIRST_YEAR }, (_, i) => [FIRST_YEAR + i, rowCell(t101, FIRST_YEAR + i, 'gdp')])), source: { source: 'omb_historical_tables', table: '10.1', edition: E, url: t101.url, raw_path: rawFile('omb_historical_tables', `${E}-10.1`) } } : null;
  const perspective = perspectiveOf({ years, debtOnly, bea, cpi: bls, census, gdpEarly });
  // The gap year by year since 1940: OMB's before 2015, Treasury's after (history.json). The year-end debt of every year.
  const debtOf = new Map([...debtOnly.map((d) => [d.fiscal_year, d.figure]), ...years.filter((y) => y.complete && y.figures['debt.total']).map((y) => [y.fiscal_year, y.figures['debt.total']])]);
  const history = historyOf({ tables: ombTables, years, debt: debtOf, edition: editionOf(E), span: fiscalYearSpan });
  // Beneath each purpose, OMB's accounts (net outlays) for 2015 to OMB's last actual year, and the President's request
  // (see accounts.mjs). Both from the pinned edition only.
  const accounts = accountsOf({ tables: ombTables, database: ombDatabase, years, edition: editionOf(E) });
  const request = requestOf({ tables: ombTables, years, edition: editionOf(E) });
  // CBO's ten-year baseline (projections.json): the vintages in CBO_VINTAGES, each only as saved at the pinned commit
  // (CBO_COMMIT). A vintage saved from another commit is kept by the download and not read here, like an OMB edition the pin
  // has moved from. A projection is never a figure: nothing of it goes into `years`, the flow or history.json.
  const cbo = {
    commit: CBO_COMMIT,
    vintages: CBO_VINTAGES.map((vintage) => {
      const file = saved('cbo_baseline', vintage);
      const at = file?.request?.commit ?? null;
      return { vintage, raw_path: rawFile('cbo_baseline', vintage), file: at === CBO_COMMIT ? file : null, ...(file && at !== CBO_COMMIT ? { other_commit: at } : {}) };
    }),
  };
  const projections = projectionsOf({ vintages: cbo.vintages, commit: CBO_COMMIT, years });
  const contextYears = [...debtOnly.filter((d) => d.fiscal_year >= FIRST_YEAR), ...years].map((y) => ({ fiscal_year: y.fiscal_year, months: y.months })).sort((a, b) => a.fiscal_year - b.fiscal_year);
  const holders = ofs2 ? debtHolders(ofs2, pennyFyEnd) : null;
  const validations = validate({
    years,
    table1,
    debt: [...debtByFy].map(([fy, r]) => ({ fiscal_year: fy, record_date: r.record_date, amount: r.debt_outstanding_amt })),
    pennyFyEnd,
    pennyNewest: penny.rows,
    known: (await readIf('validation/known-discrepancies.json')) ?? [],
    awards: { states, detail, stateDetail },
    statements,
    ofs2,
    omb: { edition: E, tables: ombTables, database: ombDatabase, entities: explanations?.entities ?? [], gdp: new Map((perspective?.years ?? []).filter((p) => p.gdp_source === 'bea_nipa').map((p) => [p.fiscal_year, p.gdp_cents])) },
    cbo,
    fed: { files: fed, yields: yields.ust_yields ?? [], holdings: holders?.fed ?? null },
    terms: { built: termsBuilt, cdir: saved(CDIR)?.rows ?? null, error: termsError },
    bills: { files: billFiles },
    context: {
      years: contextYears,
      census: census.map(({ key, file }) => ({ key, rows: file.rows, title: file.request?.title ?? null })),
      bea: bea.map(({ key, file }) => ({ key, rows: file.rows })),
    },
  });
  restate(years, validations);
  const interest = rates ? interestRates(rates) : null;
  // The published values behind both, as stored in the database's series_values.
  // And those of GDP, CPI-U (BLS's) and the population, each from the saved file it was read from.
  const series = [
    ...(rates ? rateValues(rates).map((v) => ({ ...v, source: 'avg_interest_rates', unit: 'percent' })) : []),
    ...(ofs2 ? ownershipValues(ofs2).map((v) => ({ ...v, source: 'ofs2_ownership', unit: 'billions' })) : []),
    ...bea.flatMap(({ key, file }) => file.rows.map((r) => ({ source: 'bea_nipa', file: key, series: r.series, period: r.period, text: r.value, unit: 'millions' }))),
    ...beaSeries.flatMap(({ key, file }) => file.rows.map((r) => ({ source: 'bea_series', file: key, series: r.series, period: r.period, text: r.value, unit: SOURCES.bea_series.series_units[r.series] }))),
    ...bls.flatMap(({ key, file }) => file.rows.map((r) => ({ source: 'bls_cpi', file: key, series: 'CUUR0000SA0', period: `${r.year}-${r.period === 'M13' ? 'M13' : r.period.slice(1)}`, text: r.value === '-' || r.value === '' ? null : r.value, unit: 'index' }))),
    ...blsSeries.flatMap(({ key, file }) => file.rows.map((r) => ({ source: 'bls_series', file: key, series: r.series, period: `${r.year}-${r.period.slice(1)}`, text: r.value === '-' || r.value === '' ? null : r.value, unit: SOURCES.bls_series.series_units[r.series] }))),
    ...census.flatMap(({ key, file }) => file.rows.map((r) => ({ source: 'census_population', file: key, series: r.place, period: r.year, text: r.population, unit: 'persons' }))),
    ...YIELD_SOURCES.flatMap((src) => yields[src].flatMap(({ key, file }) => file.rows.map((r) => ({ source: src, file: key, series: r.tenor, period: r.date, text: r.text === '' ? null : r.text, unit: 'percent' })))),
    ...beaMonthly.flatMap(({ key, file }) => file.rows.map((r) => ({ source: 'bea_series_monthly', file: key, series: r.series, period: r.period, text: r.value, unit: SOURCES.bea_series_monthly.series_units[r.series] }))),
    ...fedSaved.flatMap(({ key, file }) => file.rows.map((r) => ({ source: 'fed_ddp', file: key, series: r.series, period: r.date, text: NO_VALUE.includes(r.text) ? null : r.text, unit: fedUnit(file.request.series.find((c) => c.series === r.series)) }))),
    ...dts.flatMap(({ key, file }) => dtsClosing(file.rows, key).map((c) => ({ source: 'dts_cash', file: key, series: c.account_type, period: c.date, text: c.text, unit: 'millions' }))),
    ...Object.entries(indicators).flatMap(([key, file]) => file.rows.map((r) => ({ source: 'census_indicators', file: key, series: r.series, period: r.period, text: r.text === NOT_AVAILABLE ? null : r.text, unit: CENSUS_UNITS[file.request.series.find((c) => c.series === r.series).unit] }))),
    ...(income ? income.rows.flatMap((r) => [['median_current_dollars', r.median], [`median_${income.request.base_year}_dollars`, r.median_real]].map(([series, text]) => ({ source: 'census_income', file: null, series, period: r.label, text, unit: 'dollars' }))) : []),
    ...(fhfa ? fhfa.rows.flatMap((r) => ['index_sa', 'index_nsa'].map((series) => ({ source: 'fhfa_hpi', file: null, series, period: `${r.yr}-${r.period.padStart(2, '0')}`, text: r[series] === '' ? null : r[series], unit: 'index' }))) : []),
  ];

  // What each trust fund took in, paid out and holds, year by year: the figures of Table 8 (see debt.mjs).
  // `published_as` is the fund's name in the newest Table 8 saved.
  const newest8 = years.filter((y) => statements.get(y.record_date).mts_table_8).at(-1);
  const trustFunds = newest8
    ? {
        funds: FUNDS.map((f) => ({ key: f.key, label: f.label, short: f.short, published_as: statements.get(newest8.record_date).mts_table_8.find((r) => String(r.line_code_nbr) === f.line_code).classification_desc, line_code: f.line_code, table5: f.table5 })),
        years: years.filter((y) => statements.get(y.record_date).mts_table_8),
      }
    : null;

  // The Charts tab (see charts.mjs): OpenGov's own series, from the objects above and the saved Table 1 statements; GDP and
  // the population from the saved BEA release and Census files; BEA's chart series from their newest saved release;
  // BLS's series from its saved decades; and Treasury's daily yields from their saved years. Null while no series has a point.
  const charts = chartsOf({ years, debtOnly, history, perspective, projections, holders, ofs2, interest, trustFunds, table1, bea, beaSeries, census, bls, blsSeries, yields, beaMonthly, fed, dts, indicators, income, fhfa, downloaded: (path) => (entries.has(path) ? downloadedAt(manifest, entries.get(path)) : null), dataChangedAt: dataChangedAt(manifest) });

  return { manifest, raw, unlisted, years, debtOnly, validations, states, detail, stateDetail, budgets, trustFunds, holders, interest, series, perspective, history, accounts, request, projections, charts, terms, termsError, bills };
}

/**
 * A part of a finished year (a type of receipt, a purpose, an agency) that Treasury has since restated
 * carries `restated`: the amount the next September statement gives it in its prior-year column, with that
 * statement's date and a request that returns exactly the rows it was added up from. It is there exactly
 * when the check revision.part.<id> is `revised` (see validate.mjs), and its value is that check's `theirs`.
 * The figure itself stays the September statement's, whose parts add up to its totals.
 */
function restate(years, validations) {
  const PREFIX = 'revision.part.';
  for (const v of validations.filter((v) => v.check_id.startsWith(PREFIX) && v.status === 'revised')) {
    const id = v.check_id.slice(PREFIX.length);
    const fig = years.find((y) => y.fiscal_year === v.fiscal_year).figures[id];
    const later = years.find((y) => y.fiscal_year === v.fiscal_year + 1 && y.months === 12).figures[id];
    const field = PRIOR_FIELD[later.src];
    const rows = priorRowsOf(later, field).map((r) => [r.src_line_nbr, r.classification_desc, r[field]]);
    fig.restated = { value: v.theirs, date: later.date, field, verify_url: verifyUrl({ src: later.src, date: later.date, field, rows }), raw_path: rawFile(later.src, later.date) };
  }
}

/**
 * The export files beyond the fiscal years, the debt and the state data, each named once it is written,
 * and null until then. The site draws a section only when its file is named here.
 */
const FILE_KEYS = ['trust_funds', 'debt_holders', 'interest_rates', 'perspective', 'history', 'request', 'projections', 'charts', 'terms', 'bills'];

/** When the saved government data last changed (not when it was last checked): the newest `changed_at` in the manifest. */
const dataChangedAt = (manifest) => manifest.files.map((f) => f.changed_at).sort().at(-1);

// The Census table is in thousands of dollars. "X" is its mark for a cell with no figure.
const thousands = (v) => (v === null || v === undefined || v === 'X' ? null : Number(v) * 1000);
const thousandsToCents = (v) => (v === null || v === undefined || v === 'X' ? null : unitsToCents(v, 3));

/**
 * One state's budget as two trees built from the published table's outline.
 * Each node is { line, label, value, children }. `line` is the row in the published workbook.
 * `value` is dollars; null is the workbook's "X", which its footnote explains as "Not available".
 */
export function budgetTree(rows, state) {
  const node = (r) => ({ line: r.line, label: r.name, value: thousands(r.values[state]), children: [] });
  // Nest rows by indent, starting a new tree at each grand total.
  const tops = [];
  const stack = [];
  for (const r of rows) {
    const n = node(r);
    n.indent = r.indent;
    while (stack.length && stack.at(-1).indent >= r.indent) stack.pop();
    if (stack.length) stack.at(-1).children.push(n);
    else tops.push(n);
    stack.push(n);
  }
  const strip = (n) => ({ line: n.line, label: n.label, value: n.value, children: n.children.map(strip) });
  const find = (list, label, nth = 0) => list.filter((n) => n.label === label)[nth];
  const revenue = find(tops, 'Total revenue');
  // The table gives total spending twice: first by type of payment, then by what it was for.
  const byFunction = find(tops, 'Total expenditure', 1);
  if (!revenue || !byFunction) throw new Error('Census state finance table: could not find the revenue and spending totals');
  const general = find(byFunction.children, 'General expenditure');
  // Under "General expenditure" the table first splits the total two ways (to other governments, and
  // direct), then lists it again by function. The "by function" heading has no amounts of its own.
  const split = ['Intergovernmental expenditure', 'Direct expenditure'];
  const functions = general?.children.filter((n) => !split.includes(n.label)) ?? [];
  if (!general || functions.length < 5) throw new Error('Census state finance table: could not find spending by function');
  const others = byFunction.children.filter((n) => n !== general);
  // Pension and other insurance trust funds are listed in the table but are not part of its
  // "Total revenue" or "Total expenditure", so they are kept apart here too.
  const trust = (n) => n.label.startsWith('Insurance trust');
  const fundIncome = revenue.children.find(trust), fundBenefits = others.find(trust);
  revenue.children = revenue.children.filter((n) => !trust(n));
  return {
    insurance_trust: { revenue: fundIncome ? strip(fundIncome) : null, benefits: fundBenefits ? strip(fundBenefits) : null },
    revenue: strip(revenue),
    spending: { line: byFunction.line, label: byFunction.label, value: byFunction.value, children: [...functions, ...others.filter((n) => !trust(n))].map(strip) },
    debt: strip(find(tops, 'Debt at end of fiscal year') ?? { line: null, label: 'Debt', value: null, children: [] }),
    holdings: strip(find(tops, 'Cash and security holdings') ?? { line: null, label: 'Holdings', value: null, children: [] }),
  };
}

/** The workbook's national column. It is the Bureau's own total, not a state, so it is kept out of the per-state data. */
const NATIONAL = 'United States';

function buildBudgets(year, file) {
  const rows = worksheetRows(file);
  const names = Object.keys(rows[0].values).filter((n) => n !== NATIONAL);
  // A cell is a whole number of thousands of dollars, or the table's "X". Anything else (a blank, a
  // number with separators, a note) is not turned into "not available" quietly: it stops the build.
  for (const r of rows) {
    for (const [column, v] of Object.entries(r.values)) {
      if (v !== 'X' && !(typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v))) throw new Error(`${rawFile('census_state_finances', String(year))}: worksheet row ${r.line} "${r.name}", column "${column}" holds ${JSON.stringify(v)}, which is neither a number nor the table's "X". Has the Census Bureau changed the workbook?`);
    }
  }
  return {
    year,
    source: 'census_state_finances',
    url: file.url,
    title: file.request.title,
    last_revised: file.request.last_revised,
    raw_path: rawFile('census_state_finances', String(year)),
    states: Object.fromEntries(names.map((n) => [n, budgetTree(rows, n)])),
    names,
    rows,
  };
}

/** How many programs per purpose the site's file lists individually; the rest are summed. */
const PROGRAMS_LISTED = 40;

/**
 * USAspending's budget function code -> the id of Treasury's figure for the same purpose.
 * USAspending gives each purpose a code and a name. Treasury's Table 9 gives only a name, and a figure's
 * id is made from that name. Pairing by USAspending's code means a reworded name on its side changes
 * nothing, and a reworded name on Treasury's side stops the build instead of quietly dropping that
 * purpose's programs from the site. Treasury's "Undistributed Offsetting Receipts" (code 950) has no
 * counterpart in USAspending's list.
 */
export const PURPOSE_FIGURES = {
  '050': 'function.national_defense',
  '150': 'function.international_affairs',
  '250': 'function.general_science_space_and_technology',
  '270': 'function.energy',
  '300': 'function.natural_resources_and_environment',
  '350': 'function.agriculture',
  '370': 'function.commerce_and_housing_credit',
  '400': 'function.transportation',
  '450': 'function.community_and_regional_development',
  '500': 'function.education_training_employment_and_social_services',
  '550': 'function.health',
  '570': 'function.medicare',
  '600': 'function.income_security',
  '650': 'function.social_security',
  '700': 'function.veterans_benefits_and_services',
  '750': 'function.administration_of_justice',
  '800': 'function.general_government',
  '900': 'function.net_interest',
  // USAspending's "Governmental Receipts": always $0, and not a spending purpose in Treasury's table.
  '000': null,
};

/**
 * How many months after a fiscal year ends its award figures are still taken to be arriving.
 * USAspending goes on receiving a year's award records after the year is over, and Defense contracts
 * reach it months late: on 1 December 2026 it had $2.0 billion of Defense contracts for August and
 * September 2026, against $146.7 billion for the same two months a year earlier. Its records thinned
 * out at the start of August, four months back ($36.5 billion for July, $1.9 billion for August).
 * Six months leaves a margin over that. It is a rule of thumb drawn from that one observation, not
 * something USAspending publishes.
 */
export const AWARDS_SETTLE_MONTHS = 6;

/**
 * What a saved file of awards for one fiscal year covers, when its figures were downloaded, and whether
 * it can be read as the whole year. `complete` on the same file says only that the fiscal year is over
 * (Treasury's September statement exists). `awards_settled` is true when the figures were downloaded at
 * least AWARDS_SETTLE_MONTHS after the year ended. Until then the year's figures are still rising,
 * contracts most of all, and a year that is `complete` but not `awards_settled` must not be shown as final.
 * `downloaded_at` is the download that last returned different figures (see sources.mjs), not the last
 * time USAspending was asked. So figures USAspending has left unchanged since before the six months were
 * up stay "not settled" until it next changes one of them. That errs on the side of the caveat.
 * @param timePeriod  the time_period the file was asked for, as saved with it
 * @param downloaded  when the figures in the file were downloaded (ISO time)
 */
export function awardsPeriod(fy, timePeriod, downloaded) {
  const span = timePeriod?.[0];
  if (span?.start_date !== `${fy - 1}-10-01` || span?.end_date !== `${fy}-09-30`) throw new Error(`USAspending awards, fiscal year ${fy}: the saved file was asked for ${JSON.stringify(timePeriod)}, not 1 October ${fy - 1} to 30 September ${fy}`);
  if (!/^\d{4}-\d\d-\d\dT/.test(String(downloaded))) throw new Error(`USAspending awards, fiscal year ${fy}: the manifest does not say when the saved file was downloaded`);
  // The year ends with 30 September, so the first day counted as settled is 1 April of the next year.
  const settledFrom = new Date(Date.UTC(fy, 9 + AWARDS_SETTLE_MONTHS, 1)).toISOString().slice(0, 10);
  return { fiscal_year_end: span.end_date, downloaded_at: downloaded, awards_settled: downloaded.slice(0, 10) >= settledFrom };
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * The months a saved Spending Explorer file covers. USAspending is asked for a fiscal quarter, and the
 * amounts are cumulative from 1 October through the end of that quarter: quarter 4 is the whole year,
 * anything else is a year in progress and must never be shown as a full year.
 */
export function detailPeriod(fy, request) {
  const quarter = Number(request.filters.quarter);
  const through = String(request.end_date).slice(0, 10);
  if (![1, 2, 3, 4].includes(quarter) || !/^\d{4}-\d\d-\d\d$/.test(through)) throw new Error(`USAspending fiscal year ${fy}: the saved file does not say which quarter it covers or when that quarter ends`);
  const complete = quarter === 4;
  if (complete !== (through === `${fy}-09-30`)) throw new Error(`USAspending fiscal year ${fy}: the saved file is for quarter ${quarter} but ends on ${through}. A full year ends on ${fy}-09-30.`);
  const [y, m] = through.split('-').map(Number);
  return { quarter, through, months: quarter * 3, complete, period: `October ${fy - 1} to ${MONTH_NAMES[m - 1]} ${y}` };
}

/**
 * Nest the flat explorer rows as purpose -> programs -> what it buys -> recipients, keyed by Treasury's figure id.
 * `downloaded` is when the figures in the file were downloaded. A recipient list downloaded at another
 * time (kept from an earlier copy because USAspending failed on it, or obtained later) carries its own `downloaded_at`.
 */
export function buildDetail(year, file, downloaded = null) {
  const fy = year.fiscal_year;
  const rows = file.rows.map((r, i) => ({ ...r, position: i + 1 }));
  const at = (level, match) => rows.filter((r) => r.level === level && Object.entries(match).every(([k, v]) => r[k] === v));
  // Added up in whole cents, so a sum of many published amounts carries no floating-point residue.
  const total = (list) => toDollars(list.reduce((t, a) => t + numberToCents(a.amount), 0n));
  const functions = {};
  for (const f of at('budget_function', {})) {
    f.figure_id = null;
    // "Unreported Data" has no code and no purpose in Treasury's table.
    if (!f.id) continue;
    if (!Object.hasOwn(PURPOSE_FIGURES, f.id)) throw new Error(`USAspending fiscal year ${fy}: the purpose "${f.name}" has the code ${f.id}, which PURPOSE_FIGURES in src/build.mjs does not pair with a Treasury purpose. Add it there.`);
    const figureId = PURPOSE_FIGURES[f.id];
    if (figureId === null) {
      if (f.amount !== 0) throw new Error(`USAspending fiscal year ${fy}: "${f.name}" (code ${f.id}) has an amount, ${f.amount}, but no Treasury purpose to sit beneath.`);
      continue;
    }
    if (!year.figures[figureId]) throw new Error(`Fiscal year ${fy}: Treasury's Table 9 has no purpose with the id ${figureId}, which USAspending's "${f.name}" (code ${f.id}) belongs beneath. Has Treasury renamed it? Its programs would vanish from the site, so nothing was built.`);
    f.figure_id = figureId;
    const accounts = at('federal_account', { budget_function: f.id });
    const positive = accounts.filter((a) => a.amount > 0);
    const programs = positive.slice(0, PROGRAMS_LISTED).map((a) => {
      const classes = at('object_class', { budget_function: f.id, federal_account: a.id });
      return {
        id: a.id,
        account_number: a.account_number,
        name: a.name,
        amount: a.amount,
        buys: classes.length
          ? classes.map((c) => {
              const where = { budget_function: f.id, federal_account: a.id, object_class: c.id };
              const summary = at('recipient_summary', where)[0];
              return {
                id: c.id,
                name: c.name,
                amount: c.amount,
                recipients: summary ? { count: summary.recipient_count, total: summary.amount, largest: at('recipient', where).map((r) => ({ name: r.name, amount: r.amount })), ...(summary.downloaded_at ? { downloaded_at: summary.downloaded_at } : {}) } : null,
                recipients_unavailable: at('recipient_unavailable', where).length > 0,
              };
            })
          : null,
      };
    });
    const rest = positive.slice(PROGRAMS_LISTED);
    functions[figureId] = {
      code: f.id,
      name: f.name,
      amount: f.amount,
      treasury_net_outlays: year.figures[figureId].value,
      programs,
      other_programs: { count: rest.length, amount: total(rest) },
      // Below zero only: an account at exactly $0 is neither listed nor counted as below zero.
      negative_programs: { count: accounts.filter((a) => a.amount < 0).length, amount: total(accounts.filter((a) => a.amount < 0)) },
    };
  }
  const span = detailPeriod(fy, file.request);
  return {
    fiscal_year: fy,
    source: 'usaspending_explorer',
    measure: 'obligations',
    url: file.url,
    request: file.request,
    // What these amounts cover, and what the Treasury figures set beside them cover. They are the same
    // months only when `same_period` is true; a year in progress usually is not.
    ...span,
    treasury: { through: year.record_date, months: year.months, complete: year.complete, period: year.period },
    same_period: span.months === year.months,
    downloaded_at: downloaded,
    raw_path: rawFile('usaspending_explorer', String(fy)),
    functions,
    rows,
  };
}

export async function writeDatabase(root, { manifest, raw, years, debtOnly, validations, states, detail, stateDetail, budgets, series = [], perspective = null, history = null, accounts = null, request = null, projections = null }) {
  const read = async (p) => JSON.parse(await readFile(join(root, p), 'utf8'));
  const tmp = join(root, `${DB_PATH}.tmp`);
  rmSync(tmp, { force: true });
  const db = new DatabaseSync(tmp);
  db.exec(await readFile(join(root, 'db/schema.sql'), 'utf8'));
  db.exec('BEGIN');
  const ins = (table, cols) => {
    const st = db.prepare(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`);
    return (...v) => st.run(...v.map((x) => (x === undefined ? null : typeof x === 'boolean' ? Number(x) : x)));
  };

  const meta = ins('meta', ['key', 'value']);
  meta('fetched_at', manifest.fetched_at);
  meta('latest_statement', manifest.latest_statement ?? years.at(-1).record_date);
  meta('default_fiscal_year', String(years.filter((y) => y.complete).at(-1)?.fiscal_year ?? years.at(-1).fiscal_year));
  meta('fetch_problems', JSON.stringify(manifest.problems ?? []));

  const source = ins('sources', ['id', 'role', 'title', 'subtitle', 'publisher', 'dataset_page', 'api_url', 'cadence', 'used_for']);
  for (const [id, s] of Object.entries(SOURCES)) source(id, s.role, s.title, s.subtitle, s.publisher, s.dataset_page, s.url ?? `${API}${s.endpoint}`, s.cadence, s.used_for);

  const rawFileRow = ins('raw_files', ['path', 'source_id', 'record_date', 'url', 'row_count', 'sha256', 'changed_at', 'downloaded_at', 'checked_at']);
  const rawRow = db.prepare('INSERT OR REPLACE INTO raw_rows (source_id, record_date, line, description, data) VALUES (?,?,?,?,?)');
  for (const f of manifest.files) {
    rawFileRow(f.path, f.source, f.record_date, f.url, f.rows, f.sha256, f.changed_at, downloadedAt(manifest, f), checkedAt(manifest, f));
    // The rows come from the copy compute() read and checked against this checksum, not from a second read of the disk.
    if (!raw?.has(f.path)) throw new Error(`${f.path} was not read and checked against its checksum, so its rows cannot be stored`);
    const file = raw.get(f.path);
    // (A page of who held office is one file with no key, and its rows no date: they are stored under the day the page was read. A kind
    // of GovInfo's Bill Status holds `files`, a row for each file its listing names, stored under its key, 119-hr, by the file's name.)
    const reference = REFERENCE_SOURCES.includes(f.source);
    (file.rows ?? file.files).forEach((r, i) => {
      rawRow.run(f.source, r.record_date ?? r.observation_date ?? f.record_date ?? ROW_PERIOD[f.source]?.(r) ?? (reference ? file.retrieved.slice(0, 10) : undefined), Number(r.src_line_nbr ?? i + 1), reference ? r.text : typeof r.name === 'string' ? r.name : (r.classification_desc ?? r.display_name ?? r.security_desc ?? r.securities_owner ?? r.expense_type_desc ?? r.cells?.A ?? null), JSON.stringify(r));
    });
  }

  // Published values that are not money in cents (interest rates in percent), or money in a larger unit
  // (Table OFS-2's billions), as published.
  const seriesRow = ins('series_values', ['source_id', 'file', 'series', 'period', 'value_text', 'unit', 'raw_path']);
  for (const v of series) seriesRow(v.source, v.file ?? null, v.series, v.period, v.text, v.unit, rawFile(v.source, v.file));

  // What each fiscal year's amounts are converted with (perspective.json). GDP in exact cents: the mean of four quarters,
  // each a whole number of millions. The CPI as the number perspective.json gives, in text.
  const contextRow = ins('fiscal_year_context', ['fiscal_year', 'gdp_cents', 'gdp_complete', 'gdp_source', 'gdp_release', 'cpi_text', 'cpi_months', 'cpi_complete', 'population', 'population_date', 'population_file', 'population_substitute']);
  for (const p of perspective?.years ?? []) contextRow(p.fiscal_year, p.gdp_cents, p.gdp_complete, p.gdp_source, p.gdp_release, p.cpi === null ? null : String(p.cpi), p.cpi_months.length, p.cpi_complete, p.population, p.population_date, p.population_file, p.population_substitute);

  // The gap year by year since 1940 (history.json): what the chart draws for each year, and where it is drawn from.
  const historyRow = ins('history_years', ['fiscal_year', 'drawn_from', 'receipts_cents', 'outlays_cents', 'balance_cents', 'debt_public_budget_cents', 'net_interest_cents', 'omb_edition']);
  for (const h of history?.years ?? []) historyRow(h.fiscal_year, h.drawn_from, h.cents.receipts, h.cents.outlays, h.cents.balance, h.cents.debt_public_budget, h.cents.net_interest, history.edition.budget_year);

  // OMB's accounts beneath each purpose (accounts/<fy>.json): one row per account and subfunction, net outlays and budget
  // authority in exact cents, added up from the database's rows in thousands of dollars.
  const accountRow = ins('budget_accounts', ['edition', 'fiscal_year', 'function_code', 'subfunction_code', 'account_key', 'treasury_account', 'name', 'outlays_cents', 'budget_authority_cents', 'row_count']);
  for (const a of accounts ?? []) {
    for (const f of Object.values(a.functions)) for (const s of f.subfunctions) for (const x of s.accounts) accountRow(a.edition, a.fiscal_year, f.code, s.code, x.key, x.treasury_account, x.name, x.cents.value, x.cents.budget_authority, x.cents.row_count);
  }
  // The President's request (request.json), as OMB publishes it: its estimate for the year in progress at release, and the
  // request for the year the Budget is for. Never an actual amount; kept apart from every figure.
  const projectionRow = ins('projections', ['publisher', 'vintage', 'kind', 'fiscal_year', 'variable', 'value_text', 'unit', 'raw_path']);
  if (request) {
    const variable = (f) => f.figure_id ?? `function.${f.label.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
    const rows = [...request.functions.map((f) => [variable(f), f]), ['outlays.total', request.totals.outlays], ['receipts.total', request.totals.receipts]];
    for (const [kind, key, fy] of [['estimate', 'estimate', request.estimate_year], ['request', 'request', request.request_year]]) {
      for (const [name, r] of rows) projectionRow('Office of Management and Budget', String(request.edition), kind, fy, name, r[key].text, r[key].unit, r[key].raw_path);
    }
  }
  // CBO's baseline (projections.json): every projected year of each series OpenGov reads, in each saved vintage, newest
  // vintage first. The text as CBO wrote it, in billions of dollars or as a percentage of GDP; never the first, actual year.
  for (const v of projections?.vintages ?? []) {
    for (const [key] of SERIES) {
      for (const [k, unit] of [[key, 'billions'], [`${key}_share`, 'percent of GDP']]) {
        const s = v.series[k];
        for (const x of s.values) projectionRow(projections.publisher, v.vintage, 'projection', x.fiscal_year, s.variable, x.text, unit, v.raw_path);
      }
    }
  }

  const fyRow = ins('fiscal_years', ['fiscal_year', 'has_statement', 'record_date', 'months', 'complete', 'period']);
  const figRow = ins('figures', ['fiscal_year', 'id', 'kind', 'parent_id', 'rank', 'label', 'description', 'value_cents', 'prior_cents', 'source_id', 'record_date', 'field', 'calc', 'verify_url', 'raw_path']);
  const figRowRow = ins('figure_rows', ['fiscal_year', 'figure_id', 'position', 'line', 'description', 'amount']);
  const flowRow = ins('flow', ['fiscal_year', 'side', 'position', 'figure_id', 'kind']);
  const addFigure = (fy, f, rank = null) => {
    const [kind, parent] = kindOf(f.id);
    // The stored amount is the whole cents added up from the published text, never the dollar value turned back into cents.
    if (!f.cents) throw new Error(`FY${fy} ${f.id}: the figure has no exact amount in cents`);
    figRow(fy, f.id, kind, parent, rank, f.label, f.desc, f.cents.value, f.cents.prior, f.src, f.date, f.field, f.calc, verifyUrl(f), rawFile(f.src, f.date));
    f.rows.forEach(([line, desc, amount], i) => figRowRow(fy, f.id, i + 1, line === null ? null : Number(line), desc, amount));
  };

  for (const d of debtOnly) {
    // A year Treasury gives a closing debt for is over, so it is complete. Its length and months come from fiscalYearSpan.
    fyRow(d.fiscal_year, false, d.figure.date, d.months, true, d.period);
    addFigure(d.fiscal_year, d.figure);
  }
  for (const y of years) {
    fyRow(y.fiscal_year, true, y.record_date, y.months, y.complete, y.period);
    const rank = new Map();
    [y.receipts, y.functions, y.agencies.map((a) => a.id), ...Object.values(y.children)].forEach((list) => list.forEach((id, i) => rank.set(id, i + 1)));
    for (const f of Object.values(y.figures)) addFigure(y.fiscal_year, f, rank.get(f.id) ?? null);
    y.flow.sources.forEach((x, i) => flowRow(y.fiscal_year, 'source', i + 1, x.id, x.kind));
    y.flow.uses.forEach((x, i) => flowRow(y.fiscal_year, 'use', i + 1, x.id, x.kind));
    flowRow(y.fiscal_year, 'center', 1, y.flow.center, null);
  }

  const stateRow = ins('state_awards', ['fiscal_year', 'state_code', 'state_name', 'amount_cents', 'population', 'per_person_cents', 'raw_path', 'population_estimate', 'population_date', 'population_file']);
  for (const s of states) for (const r of s.states) stateRow(s.fiscal_year, r.code, r.name, numberToCents(r.amount), r.population, numberToCents(r.per_person), s.raw_path, r.population_estimate, r.population_estimate == null ? null : s.population_estimates.date, r.population_estimate == null ? null : s.population_estimates.file);

  const awardYear = ins('award_years', ['fiscal_year', 'source_id', 'fiscal_year_end', 'downloaded_at', 'settled', 'raw_path']);
  for (const a of [...states, ...stateDetail]) awardYear(a.fiscal_year, a.source, a.fiscal_year_end, a.downloaded_at, a.awards_settled, a.raw_path);

  const detailYear = ins('spending_detail_years', ['fiscal_year', 'quarter', 'through', 'months', 'complete', 'period', 'raw_path']);
  for (const d of detail) detailYear(d.fiscal_year, d.quarter, d.through, d.months, d.complete, d.period, d.raw_path);

  const detailRow = ins('spending_detail', ['fiscal_year', 'position', 'level', 'function_code', 'account_id', 'object_class', 'item_id', 'account_number', 'name', 'amount_cents', 'recipient_count', 'figure_id', 'downloaded_at', 'raw_path']);
  for (const d of detail) {
    for (const r of d.rows) {
      const fn = r.level === 'budget_function' ? r.id : r.budget_function;
      const account = r.level === 'federal_account' ? r.id : r.federal_account;
      const cls = r.level === 'object_class' ? r.id : r.object_class;
      detailRow(d.fiscal_year, r.position, r.level, fn, account, cls, r.id == null ? null : String(r.id), r.account_number, r.name, numberToCents(r.amount), r.recipient_count, r.figure_id, r.downloaded_at, d.raw_path);
    }
  }

  const sdRow = ins('state_detail', ['fiscal_year', 'position', 'level', 'place', 'code', 'name', 'amount_cents', 'population', 'per_person_cents', 'raw_path']);
  for (const d of stateDetail) for (const r of d.rows) sdRow(d.fiscal_year, r.position, r.level, r.fips ?? r.state, r.code, r.name, numberToCents(r.amount), r.population, numberToCents(r.per_capita), d.raw_path);

  const budgetRow = ins('state_budgets', ['year', 'state', 'line', 'indent', 'name', 'amount_cents', 'raw_path']);
  // One row per state. The workbook's "United States" column is left out, as it is in the export: stored
  // as if it were a state it would double every sum over states. It stays in raw_rows.
  for (const b of budgets) for (const r of b.rows) for (const state of b.names) budgetRow(b.year, state, r.line, r.indent, r.name, thousandsToCents(r.values[state]), b.raw_path);

  const val = ins('validations', ['fiscal_year', 'check_id', 'kind', 'name', 'ours_cents', 'theirs_cents', 'diff_cents', 'tolerance_cents', 'status', 'compared_with', 'detail']);
  // ours, theirs, and their difference are the exact cents that were compared. The tolerance is OpenGov's own threshold, not a published amount.
  for (const v of validations) val(v.fiscal_year, v.check_id, v.kind, v.name, v.cents.ours, v.cents.theirs, v.cents.diff, v.tolerance === null ? null : BigInt(Math.round(v.tolerance * 100)), v.status, v.compared_with, v.detail);

  const note = ins('notes', ['id', 'title', 'body', 'sources', 'added', 'author']);
  const noteFig = ins('note_figures', ['note_id', 'pattern']);
  for (const n of await read('notes/notes.json')) {
    note(n.id, n.title, n.body, JSON.stringify(n.sources ?? []), n.added, n.author);
    n.figures.forEach((p) => noteFig(n.id, p));
  }

  db.exec('COMMIT');
  db.exec('VACUUM');
  db.close();
  await rename(tmp, join(root, DB_PATH));
}

/** Plain JSON copies of the same data, for a static site that cannot open a database. */
export async function writeExport(root, { manifest, years, debtOnly, validations, states, detail, stateDetail, budgets, trustFunds = null, holders = null, interest = null, perspective = null, history = null, accounts = null, request = null, projections = null, charts = null, terms = null, bills = null }) {
  const dir = join(root, 'data/export');
  await mkdir(join(dir, 'fiscal-years'), { recursive: true });
  const written = new Set();
  const write = (p, obj) => {
    written.add(p);
    return writeFile(join(dir, p), JSON.stringify(obj) + '\n');
  };
  const withLinks = (f) => ({ ...f, verify_url: verifyUrl(f), raw_path: rawFile(f.src, f.date) });

  for (const y of years) {
    const figures = Object.fromEntries(Object.entries(y.figures).map(([id, f]) => [id, withLinks(f)]));
    const { checks, ...rest } = y;
    await write(`fiscal-years/${y.fiscal_year}.json`, { ...rest, figures, validations: validations.filter((v) => v.fiscal_year === y.fiscal_year) });
  }
  const debt = [...debtOnly.map((d) => ({ fiscal_year: d.fiscal_year, ...withLinks(d.figure) })), ...years.filter((y) => y.figures['debt.total']).map((y) => ({ fiscal_year: y.fiscal_year, ...withLinks(y.figures['debt.total']) }))];
  await write('debt.json', debt);
  await mkdir(join(dir, 'states'), { recursive: true });
  for (const s of states) await write(`states/${s.fiscal_year}.json`, s);
  await mkdir(join(dir, 'detail'), { recursive: true });
  for (const { rows, ...d } of detail) await write(`detail/${d.fiscal_year}.json`, d);
  // Per fiscal year: what each state's award money was for, and every county's total.
  await mkdir(join(dir, 'state-detail'), { recursive: true });
  await mkdir(join(dir, 'counties'), { recursive: true });
  for (const { rows, ...d } of stateDetail) {
    const byState = {};
    const of = (code) => (byState[code] ??= { contracts: null, programs: [], contract_agencies: [], contract_recipients: [] });
    for (const r of rows) {
      if (r.level === 'contracts_total') of(r.state).contracts = r.amount;
      else if (r.level === 'program') of(r.state).programs.push({ code: r.code, name: r.name, amount: r.amount });
      else if (r.level === 'contract_agency') of(r.state).contract_agencies.push({ name: r.name, amount: r.amount });
      else if (r.level === 'contract_recipient') of(r.state).contract_recipients.push({ name: r.name, amount: r.amount });
    }
    await write(`state-detail/${d.fiscal_year}.json`, { ...d, states: byState });
    await write(`counties/${d.fiscal_year}.json`, { ...d, counties: Object.fromEntries(rows.filter((r) => r.level === 'county').map((r) => [r.fips, { name: r.name, amount: r.amount, population: r.population, per_person: r.per_capita }])) });
  }
  await mkdir(join(dir, 'state-budgets'), { recursive: true });
  for (const { rows, names, ...b } of budgets) await write(`state-budgets/${b.year}.json`, b);
  // The other files, by their key in index.json `files`.
  const files = {};
  if (trustFunds) {
    // Each figure is the one in that year's fiscal-years file, links and all.
    const fig = (y, id) => (y.figures[id] ? withLinks(y.figures[id]) : null);
    await write('trust-funds.json', {
      source: 'mts_table_8',
      title: SOURCES.mts_table_8.title,
      dataset_page: SOURCES.mts_table_8.dataset_page,
      funds: trustFunds.funds,
      years: trustFunds.years.map((y) => ({
        fiscal_year: y.fiscal_year,
        complete: y.complete,
        record_date: y.record_date,
        period: y.period,
        raw_path: rawFile('mts_table_8', y.record_date),
        funds: Object.fromEntries(trustFunds.funds.map((f) => [f.key, Object.fromEntries(['in', 'out', 'excess', 'held_start', 'held_end'].map((part) => [part, fig(y, `trust.${f.key}.${part}`)]))])),
        totals: { in: fig(y, 'trust.total.in'), out: fig(y, 'trust.total.out') },
      })),
    });
    files.trust_funds = 'trust-funds.json';
  }
  // Who holds the debt, quarter by quarter, and the average interest rate on it, month by month (see debt.mjs).
  if (holders) {
    await write('debt-holders.json', holders);
    files.debt_holders = 'debt-holders.json';
  }
  if (interest) {
    await write('interest-rates.json', interest);
    files.interest_rates = 'interest-rates.json';
  }
  // GDP, CPI-U and the population of each fiscal year, from 1940: what the site converts an amount with (see perspective.mjs).
  if (perspective) {
    await write('perspective.json', perspective);
    files.perspective = 'perspective.json';
  }
  // The gap year by year since 1940, from OMB's Historical Tables before 2015 and Treasury's statements after (see history.mjs).
  if (history) {
    await write('history.json', history);
    files.history = 'history.json';
  }
  // Beneath each purpose, OMB's accounts for each year from 2015 to OMB's last actual year, and the President's request
  // (see accounts.mjs).
  if (accounts?.length) await mkdir(join(dir, 'accounts'), { recursive: true });
  for (const a of accounts ?? []) await write(`accounts/${a.fiscal_year}.json`, a);
  if (request) {
    await write('request.json', request);
    files.request = 'request.json';
  }
  // CBO's ten-year baseline, each pinned vintage, and how each vintage's first projected year compared with Treasury's figure
  // once that year was over (see projections.mjs). Projections only: no figure, total or year of history comes from it.
  if (projections) {
    await write('projections.json', projections);
    files.projections = 'projections.json';
  }
  // The Charts tab: the catalog of every series, and one file per series, or for a daily series one per decade in a folder
  // of its own (see charts.mjs).
  if (charts) {
    await mkdir(join(dir, 'charts/series'), { recursive: true });
    for (const f of charts.files) {
      await mkdir(dirname(join(dir, f.path)), { recursive: true });
      await write(f.path, f.data);
    }
    await write('charts/catalog.json', charts.catalog);
    files.charts = 'charts/catalog.json';
  }
  // Who held office, from 4 March 1933 (see terms.mjs): drawn beside a chart, never added to a total or used to convert.
  if (terms) {
    await mkdir(join(dir, 'charts'), { recursive: true });
    await write('charts/terms.json', terms);
    files.terms = 'charts/terms.json';
  }
  // The federal money bills of the Congress (see billstatus.mjs): each with its stage, OpenGov's reading of its actions, and links.
  if (bills) {
    await mkdir(join(dir, 'bills'), { recursive: true });
    await write(`bills/federal-${CONGRESS}.json`, bills);
    files.bills = `bills/federal-${CONGRESS}.json`;
  }
  await write('validations.json', validations);
  await write('index.json', {
    // When the saved government data last changed (not when it was last checked), so this file only changes when data does.
    data_changed_at: dataChangedAt(manifest),
    default_fiscal_year: years.filter((y) => y.complete).at(-1)?.fiscal_year ?? years.at(-1).fiscal_year,
    fiscal_years: years.map((y) => ({
      fiscal_year: y.fiscal_year,
      record_date: y.record_date,
      months: y.months,
      complete: y.complete,
      period: y.period,
      receipts: y.figures['receipts.total'].value,
      outlays: y.figures['outlays.total'].value,
      balance: y.figures['balance'].value,
      debt: y.figures['debt.total']?.value ?? null,
      // The debt has its own date. For the year in progress it is the newest daily figure, later than record_date.
      debt_date: y.figures['debt.total']?.date ?? null,
      file: `fiscal-years/${y.fiscal_year}.json`,
      states_file: states.some((s) => s.fiscal_year === y.fiscal_year) ? `states/${y.fiscal_year}.json` : null,
      detail_file: detail.some((d) => d.fiscal_year === y.fiscal_year) ? `detail/${y.fiscal_year}.json` : null,
      // OMB's accounts beneath each purpose: from 2015 to OMB's last actual year only (OMB publishes a year's accounts with
      // the next President's budget).
      accounts_file: (accounts ?? []).some((a) => a.fiscal_year === y.fiscal_year) ? `accounts/${y.fiscal_year}.json` : null,
    })),
    state_detail_years: stateDetail.map((d) => d.fiscal_year),
    state_budget_years: budgets.map((b) => b.year),
    files: Object.fromEntries(FILE_KEYS.map((key) => [key, files[key] ?? null])),
    // The edition of OMB's Historical Tables and Public Budget Database read (OMB_EDITION), once its tables are saved.
    omb_edition: history ? { budget_year: history.edition.budget_year, title: history.edition.title, released: history.edition.released } : null,
    validation_summary: summarize(validations),
    sources: SOURCES,
  });
  // A file an earlier build wrote and this one did not is removed, so no page of stale numbers is left that the index no
  // longer names: history.json and request.json when a table of OMB's pinned edition is not saved, an accounts file when
  // the database files are not, and the like.
  for (const p of await readdir(dir, { recursive: true })) {
    const path = p.split(sep).join('/');
    if (path.endsWith('.json') && !written.has(path)) await rm(join(dir, p));
  }
}

export async function build(root, log = console.log) {
  const data = await compute(root);
  await writeDatabase(root, data);
  await writeExport(root, data);
  const counts = summarize(data.validations);
  const figures = data.years.reduce((n, y) => n + Object.keys(y.figures).length, 0) + data.debtOnly.length;
  log(`Built ${DB_PATH}: ${data.years.length} fiscal years with statements, ${data.debtOnly.length} earlier years of debt, ${figures} figures`);
  log(`Read ${data.manifest.files.length} saved downloads; each matches the checksum recorded when it was downloaded`);
  if (data.unlisted.length) log(`  not used: ${data.unlisted.length} file(s) under data/raw/ that the manifest does not list: ${data.unlisted.join(', ')}`);
  if (data.termsError) log(`  Who held office was not made (charts/terms.json is left out): its saved rows could not be read: ${data.termsError}`);
  log(`Validation: ${counts.pass} pass, ${counts.fail} fail, ${counts.revised} revised by Treasury, ${counts.known} known discrepancies, ${counts.skipped} not run`);
  for (const v of data.validations.filter((v) => v.status === 'fail')) {
    log(`  FAIL  FY${v.fiscal_year} ${v.name}: ${v.ours === null ? '' : `ours ${v.ours} vs ${v.theirs} `}(${v.compared_with})${v.detail ? `\n        ${v.detail}` : ''}`);
  }
  // Say what was not checked, and why, instead of leaving it to a count.
  for (const s of skippedReasons(data.validations)) log(`  not run: ${s.count} ${s.kind} check(s). ${s.detail}`);
  return { ...data, counts };
}
