// What an amount can be converted with, fiscal year by fiscal year: GDP, CPI-U and the population. Pure: saved rows in,
// perspective.json and the database's fiscal_year_context out. No network, no files.
//
// GDP      BEA's quarterly GDP (A191RC, millions of dollars at seasonally adjusted annual rates). A fiscal year's GDP is the
//          mean of its four quarters, as CBO, OMB and Treasury take it: October to September from fiscal year 1977, July
//          to June (the third quarter of one year to the second of the next) for 1948 to 1976. A year with a quarter not
//          published has none: no mean of three quarters is ever used. 1940 to 1947, which BEA's quarters do not reach,
//          come from OMB's Table 10.1 (the pinned edition of its Historical Tables), as OMB publishes them.
// CPI-U    BLS's CPI-U, not seasonally adjusted (series CUUR0000SA0), which BLS does not revise once published, from the
//          saved decades of its API (bls_cpi). A fiscal year's index is the mean of its published months (July to June
//          before 1977), and for the year in progress of the months the statement covers. A month BLS prints as "-" while a
//          later month has a value was never published (October 2025, when BLS did not collect prices); a month BLS has not
//          given yet, or a decade not saved, is not published here yet, and the year waits for it.
// Persons  The Census Bureau's estimate for the 1 July inside the fiscal year (1 July of the same year from 1977, of the
//          year before for the years that ran July to June), from the newest file that has it. A year whose 1 July is
//          not published yet is given the newest 1 July there is, and says so.

import { SOURCES, rawFile, unitsToCents, numberToCents, toDollars } from './sources.mjs';

/** The series kept from BEA's file: GDP in current dollars, seasonally adjusted at annual rates, millions of dollars (NIPA Table 1.1.5, line 1). */
export const GDP_SERIES = 'A191RC';
/** CPI-U, all items, U.S. city average, not seasonally adjusted: BLS's series. */
export const CPI_SERIES = 'CUUR0000SA0';
/** The vintage of each Census file, for ordering: a later vintage revises an earlier one. The pinned files come first, in order. */
export const vintageOrder = (key) => (key === '1900-1999' ? 1900 : key === '2000-2010' ? 2010.5 : Number(/^v(\d{4})$/.exec(key)?.[1] ?? NaN));

export const ALFRED = 'https://alfred.stlouisfed.org/graph/alfredgraph.csv?id=GDP&vintage_date=';
export const FIRST_YEAR = 1940;
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The four quarters of a fiscal year, or null before BEA's quarters begin (fiscal year 1948 is the first whole one). */
export function quartersOf(fy) {
  if (fy >= 1977) return [`${fy - 1}Q4`, `${fy}Q1`, `${fy}Q2`, `${fy}Q3`];
  if (fy >= 1948) return [`${fy - 1}Q3`, `${fy - 1}Q4`, `${fy}Q1`, `${fy}Q2`];
  return null;
}

/** The calendar months of a fiscal year as 'YYYY-MM', October to September from 1977 and July to June before; `months` cuts a year in progress short. */
export function monthsOf(fy, months = 12) {
  const start = fy >= 1977 ? [fy - 1, 10] : [fy - 1, 7];
  return Array.from({ length: months }, (_, i) => {
    const m = start[1] - 1 + i;
    return `${start[0] + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}`;
  });
}

/** The year of the 1 July inside a fiscal year. */
export const julyOf = (fy) => (fy >= 1977 ? fy : fy - 1);

/** "31,180,493" (millions of dollars) -> whole cents. */
const millions = (text) => unitsToCents(String(text).replace(/,/g, ''), 6);

/**
 * A fiscal year's GDP from one saved BEA release: { cents, quarters: [[period, text]] (those published), complete }.
 * cents is the mean of the four quarters, exactly (each is a whole number of millions), or null while one is missing.
 */
export function gdpOf(rows, fy) {
  const wanted = quartersOf(fy);
  if (!wanted || !rows) return null;
  const byPeriod = new Map(rows.filter((r) => r.series === GDP_SERIES).map((r) => [r.period, r.value]));
  const quarters = wanted.filter((q) => byPeriod.has(q)).map((q) => [q, byPeriod.get(q)]);
  const complete = quarters.length === 4;
  return { cents: complete ? quarters.reduce((t, [, v]) => t + millions(v), 0n) / 4n : null, quarters, complete };
}

/** An index published to a few decimals ("324.368", "29.3") as a whole number of thousandths, exactly. */
const thousandths = (text) => {
  const m = /^(\d+)(?:\.(\d{1,3}))?$/.exec(String(text).trim());
  if (!m) throw new Error(`BLS series ${CPI_SERIES}: "${text}" is not an index published to three decimals or fewer`);
  return BigInt(m[1] + (m[2] ?? '').padEnd(3, '0'));
};

/**
 * The months of CPI-U in the saved BLS decades (`decades`, [{ key, file }], each file's rows { year, period, value,
 * footnotes }): [{ month: 'YYYY-MM', value, file }], `value` as published or '' where BLS prints "-", `file` the saved
 * decade's key. BLS's annual average (M13) is not a month.
 */
export function blsCpiMonths(decades) {
  return (decades ?? []).flatMap(({ key, file }) => file.rows.filter((r) => /^M(0[1-9]|1[0-2])$/.test(r.period)).map((r) => ({ month: `${r.year}-${r.period.slice(1)}`, value: r.value === '-' ? '' : r.value, file: key })));
}

/** Each saved decade of CPI-U (blsCpiMonths' rows), oldest first: { raw_path, from, to }, its first and last month. */
export function cpiRanges(rows) {
  return [...Map.groupBy(rows, (r) => r.file)].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, list]) => {
    const months = list.map((r) => r.month).sort();
    return { raw_path: rawFile('bls_cpi', key), from: months[0], to: months.at(-1) };
  });
}

/**
 * The CPI-U months of a span: those published, those never published ("-" in BLS's answer, with a later month that has a
 * value), and those not published yet (or in a decade not saved). `rows` are blsCpiMonths' { month: 'YYYY-MM', value }.
 */
export function cpiMonths(rows, months) {
  const value = new Map(rows.map((r) => [r.month, r.value]));
  const lastPublished = rows.filter((r) => r.value !== '').map((r) => r.month).sort().at(-1) ?? '';
  const published = [], never = [], missing = [];
  for (const m of months) {
    const v = value.get(m);
    if (v !== undefined && v !== '') published.push([m, v]);
    else if (v !== undefined && m < lastPublished) never.push(m);
    else missing.push(m);
  }
  return { published, never, missing };
}

/** The mean of published index values, as a number. Added up exactly in thousandths, then divided once. */
export const meanIndex = (published) => (published.length ? Number(published.reduce((t, [, v]) => t + thousandths(v), 0n)) / (published.length * 1000) : null);

/**
 * Who was counted on a 1 July, in the words the Census Bureau uses in its note to the 1900 to 1999 file: "National
 * population data for the years 1900 to 1949 exclude the population residing in Alaska and Hawaii. National population
 * data for the years 1940 to 1979 cover the resident population plus Armed Forces overseas. National population data
 * for all other years cover only the resident population."
 */
export function populationBasis(year) {
  const base = year >= 1940 && year <= 1979 ? 'resident population plus armed forces overseas' : 'resident population';
  return year < 1950 ? `${base}; excludes Alaska and Hawaii` : base;
}

const persons = (text) => Number(String(text).replace(/,/g, ''));

/**
 * The population of a place on 1 July of `year`, from the newest file that has it: { population, date, file, substitute }.
 * `files` are [{ key, rows }]. A year no file has yet, later than every file, is given the newest 1 July there is, and
 * marked as a substitute. A year earlier than every file has none (null).
 */
export function populationOf(files, year, place = 'US') {
  const ordered = [...files].sort((a, b) => vintageOrder(b.key) - vintageOrder(a.key));
  const at = (y) => {
    for (const f of ordered) {
      const row = f.rows.find((r) => r.place === place && Number(r.year) === y);
      if (row) return { population: persons(row.population), text: row.population, date: `${y}-07-01`, file: f.key };
    }
    return null;
  };
  const own = at(year);
  if (own) return { ...own, substitute: false };
  const newest = Math.max(...ordered.flatMap((f) => f.rows.filter((r) => r.place === place).map((r) => Number(r.year))));
  if (!(newest < year)) return null;
  return { ...at(newest), substitute: true };
}

/** The years of a 1 July the nation is given in a file, [from, to]. */
const yearsIn = (rows) => {
  const ys = rows.filter((r) => r.place === 'US').map((r) => Number(r.year));
  return [Math.min(...ys), Math.max(...ys)];
};

/**
 * perspective.json, and a row per fiscal year for the database.
 * @param years    the fiscal years with a statement (transform.buildYear, plus the debt figure build.mjs gives them)
 * @param debtOnly the years before the statements: { fiscal_year, period, months, figure } (the year-end debt)
 * @param bea      the saved BEA releases, oldest first: [{ key, file }]
 * @param cpi      BLS's saved CPI-U, one file per decade: [{ key, file }]
 * @param census   the saved Census files: [{ key, file }]
 * @param gdpEarly OMB's GDP for the fiscal years before 1948: { cells: Map(fy -> cell of Table 10.1), source }, or null
 * Returns null unless all three are saved.
 */
export function perspectiveOf({ years, debtOnly, bea, cpi, census, gdpEarly = null }) {
  if (!bea?.length || !cpi?.length || !census?.length) return null;
  const cpiRows = blsCpiMonths(cpi);
  const newest = bea.at(-1), before = bea.length > 1 ? bea.at(-2) : null;
  const files = census.map(({ key, file }) => ({ key, rows: file.rows }));
  const statement = new Map(years.map((y) => [y.fiscal_year, y]));
  const early = new Map(debtOnly.map((d) => [d.fiscal_year, d]));
  const last = Math.max(...years.map((y) => y.fiscal_year));
  // The saved decade file each month is read from, as the path a pop-up links.
  const fileOfMonth = new Map(cpiRows.map((r) => [r.month, rawFile('bls_cpi', r.file)]));
  const filesOf = (months) => [...new Set(months.map((m) => fileOfMonth.get(m)).filter(Boolean))].sort();
  const out = [];
  for (let fy = FIRST_YEAR; fy <= last; fy++) {
    const y = statement.get(fy), d = early.get(fy);
    if (!y && !d) continue;
    const period = y ? y.period : d.period;
    const months = y ? y.months : d.months;
    // GDP: the newest release's, and the one before's when it gave this year a different amount.
    const now = gdpOf(newest.file.rows, fy), then = before ? gdpOf(before.file.rows, fy) : null;
    const previous = now?.complete && then?.complete && then.cents !== now.cents ? { release: before.key, value: toDollars(then.cents) } : null;
    // Before 1948, OMB's figure (Table 10.1), as a cell with the row and column it is published in.
    const omb = !now ? gdpEarly?.cells.get(fy) ?? null : null;
    const gdpCents = now?.complete ? now.cents : omb?.cents ?? null;
    // CPI-U: the months the year (or the statement, in a year in progress) covers, and the month of the debt figure.
    const spanMonths = monthsOf(fy, months);
    const c = cpiMonths(cpiRows, spanMonths);
    const complete = c.missing.length === 0 && c.published.length > 0;
    const debtDate = y ? y.figures['debt.total']?.date : d.figure.date;
    const debtMonth = debtDate ? cpiMonths(cpiRows, [debtDate.slice(0, 7)]).published[0] ?? null : null;
    const pop = populationOf(files, julyOf(fy));
    out.push({
      fiscal_year: fy,
      period,
      months,
      gdp: gdpCents === null ? null : toDollars(gdpCents),
      gdp_complete: gdpCents !== null,
      gdp_source: now?.complete ? 'bea_nipa' : omb?.cents != null ? 'omb_historical_tables' : null,
      gdp_quarters: now ? now.quarters : null,
      gdp_release: now ? newest.key : null,
      gdp_previous: previous,
      gdp_cell: omb?.cents != null ? omb : null,
      cpi: complete ? meanIndex(c.published) : null,
      cpi_months: c.published,
      cpi_never: c.never,
      cpi_complete: complete,
      cpi_debt_month: debtMonth,
      // The saved files the year's months are read from (one, or two where its months span two decades), and that of the month
      // of its debt figure.
      cpi_raw_paths: filesOf([...c.published.map(([m]) => m), ...c.never]),
      cpi_debt_raw_path: debtMonth ? fileOfMonth.get(debtMonth[0]) ?? null : null,
      population: pop?.population ?? null,
      population_date: pop?.date ?? null,
      population_file: pop?.file ?? null,
      population_basis: pop ? populationBasis(Number(pop.date.slice(0, 4))) : null,
      population_substitute: Boolean(pop?.substitute),
    });
    // Exact cents for the database, kept off the export.
    Object.defineProperty(out.at(-1), 'gdp_cents', { value: gdpCents });
  }
  // The base of "dollars of one year": the newest fiscal year with a September statement and every month of its CPI-U
  // published or never published. It moves by itself when a newer year qualifies.
  const base = [...out].reverse().find((p) => statement.get(p.fiscal_year)?.complete && p.cpi_complete);
  // The saved decades whose months some year is converted with (its own months, a month BLS never published, or the month of
  // its debt figure), oldest first; the newest of them is `raw_path`.
  const used = new Set(out.flatMap((p) => [...p.cpi_months.map(([m]) => m), ...p.cpi_never, ...(p.cpi_debt_month ? [p.cpi_debt_month[0]] : [])]));
  const cpiFiles = [...new Set(cpiRows.filter((r) => used.has(r.month)).map((r) => r.file))].sort().map((key) => rawFile('bls_cpi', key));
  const newestCpi = [...cpi].sort((a, b) => (a.key < b.key ? -1 : 1)).at(-1);
  return {
    base: base ? { fiscal_year: base.fiscal_year, cpi: base.cpi, months_used: base.cpi_months.length, never_published: base.cpi_never } : null,
    sources: {
      gdp: { source: 'bea_nipa', series: GDP_SERIES, title: SOURCES.bea_nipa.title, unit: 'millions of dollars, seasonally adjusted annual rate', url: newest.file.url, release: newest.key, raw_path: rawFile('bea_nipa', newest.key), alfred: ALFRED },
      gdp_early: gdpEarly && out.some((p) => p.gdp_source === 'omb_historical_tables') ? gdpEarly.source : null,
      // The months are BLS's own, from its API, one saved file per decade: `raw_path` is the newest, `raw_paths` every one a
      // year's months are read from, and `files` each saved decade with the first and last month it holds, so that the file of any
      // month can be named (each year also names its own: `cpi_raw_paths`, `cpi_debt_raw_path`). No one republishes the copy
      // read, so `republished_by` is null. The site builds every word about CPI-U from `publisher` and `republished_by`.
      cpi: { source: 'bls_cpi', bls_series: CPI_SERIES, title: `${SOURCES.bls_cpi.subtitle} (${SOURCES.bls_cpi.title})`, publisher: SOURCES.bls_cpi.publisher, republished_by: null, url: SOURCES.bls_cpi.url, raw_path: rawFile('bls_cpi', newestCpi.key), raw_paths: cpiFiles, files: cpiRanges(cpiRows), bls_page: SOURCES.bls_cpi.dataset_page },
      population: [...census].sort((a, b) => vintageOrder(a.key) - vintageOrder(b.key)).map(({ key, file }) => ({ file: key, title: file.request?.title ?? null, url: file.url, raw_path: rawFile('census_population', key), years: yearsIn(file.rows) })),
    },
    years: out,
  };
}

/**
 * The Census Bureau's estimate of each state's population on the 1 July of a fiscal year (from 2015, all October to
 * September), from the newest file with states that has it; the newest 1 July there is, marked, when it is not out yet.
 * Returns null when no file with states is saved. `files` are [{ key, file }].
 */
export function statePopulation(files, fy) {
  const withStates = files.filter(({ file }) => file.rows.some((r) => r.place !== 'US'));
  if (!withStates.length) return null;
  const us = populationOf(withStates.map(({ key, file }) => ({ key, rows: file.rows })), julyOf(fy));
  if (!us) return null;
  const { file } = withStates.find((f) => f.key === us.file);
  const year = us.date.slice(0, 4);
  const byPlace = new Map(file.rows.filter((r) => r.year === year && r.place !== 'US').map((r) => [r.place, persons(r.population)]));
  return {
    file: us.file,
    vintage: Number(us.file.slice(1)),
    title: file.request?.title ?? null,
    url: file.url,
    raw_path: rawFile('census_population', us.file),
    date: us.date,
    substitute: us.substitute,
    byPlace,
  };
}

/** amount (a JSON number of dollars) ÷ persons, to the cent, half a cent away from zero. */
export function perPerson(amount, population) {
  if (amount === null || amount === undefined || !population) return null;
  const c = numberToCents(amount), p = BigInt(population);
  const q = (2n * (c < 0n ? -c : c) + p) / (2n * p);
  return toDollars(c < 0n ? -q : q);
}

/** The months of a fiscal year in words: "October 2024 to September 2025". */
export const spanWords = (months) => {
  const word = (m) => `${MONTH_NAMES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
  return months.length === 1 ? word(months[0]) : `${word(months[0])} to ${word(months.at(-1))}`;
};
