// The Charts tab's data: charts/catalog.json and one file per series (charts/series/<id>.json). Pure: the objects compute()
// in build.mjs already holds in, the catalog and the series files out. No network, no files, and never the export files.
//
// Each series is a list of points, each with its period, its value in base units (dollars, percent, persons), the text as
// published, and the source it came from: a request that returns the published row, the saved file, and for OpenGov's own
// figures a pointer to the figure or OMB cell the rest of the site shows, so a point's pop-up can be today's. The words,
// units and links of each series are in charts-catalog.mjs.
//
// Rules (the redesign's spec, "Data for the Charts tab"):
//   - A fiscal-year flow has a point for each finished fiscal year only. The year in progress goes in `in_progress`, never
//     as a point. OMB's Historical Tables give the years before Treasury's first (history.seam), Treasury's September
//     statements the years from it, and a seam is drawn between them with both names.
//   - A stock sits at its own published date: a year-end debt at the date Treasury gives it (1 January 1843 for fiscal year
//     1842), an OMB year-end at the last day of its fiscal year.
//   - The monthly series take each month from Table 1 of its own fiscal year's September statement, the year before the
//     first September statement from that statement's prior-year rows, and the year in progress from the newest statement
//     (see monthSources in validate.mjs). A later statement that prints a month differently gives `restated`.
//   - BLS's monthly series take each month from the saved decade it is in, as published, a preliminary month marked so;
//     only the decades that run back from the newest without a break are read.
//   - BEA's quarterly series take each quarter from the newest release saved of them, as published.
//   - Treasury's daily yields take each day from their curve's saved file for its calendar year, as published. The two
//     spreads are calculated on the days both their yields are published, with both texts as inputs. A daily series is
//     written in one file per decade (charts/series/<id>/<decade>.json), each with its own sources.
//   - BEA's monthly series take each month from the newest release saved of them; the Federal Reserve Board's take each value
//     from the saved data file of their release, a series measured over a month keyed by the month and a level at its date; and
//     Treasury's cash takes each business day's closing balance from the saved year of the Daily Treasury Statement it is in.
//   - The Census Bureau's economic indicators take each month or quarter from the saved data set of their release; its median
//     household income each year from the saved Table H-5 (the first of a year the table gives twice); FHFA's house prices each
//     month from the saved master file.
//   - Nothing before a series' first published value or after its last is a point. A gap between them (Treasury printed no
//     value, or BLS printed "-") is a point with no value, marked `never_published`, so the line breaks there instead of
//     joining across it.
//   - A series with no point is not listed.

import { API, SOURCES, FED_DDP, fedIdentifier, CENSUS_INDICATORS, censusSeries, censusIdentifier, INCOME_TABLE, rawFile, verifyUrl, apiRequest, toCents, toDollars, unitsToCents, centsText } from './sources.mjs';
import { NOT_AVAILABLE, censusPeriod, updatedDay } from './census-indicators.mjs';
import { NO_VALUE } from './fed-ddp.mjs';
import { dtsClosing } from './dts.mjs';
import { FUNDS, OWNERS, ownershipQuarters, ownershipRequest } from './debt.mjs';
import { FIRST_TREASURY_YEAR } from './history.mjs';
import { vintageOrder } from './perspective.mjs';
import { monthSources, table1Blocks, H15_TENORS } from './validate.mjs';
import { SCHEMA, CATALOG_SCHEMA, CATEGORIES, DEFAULT, VIEWS, WHY, SERIES, BLOCKED, MAX_SERIES } from './charts-catalog.mjs';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The period key of a fiscal year. */
export const fyKey = (fy) => `FY${fy}`;
/** The last day of a fiscal year: 31 December through 1842, 30 June 1843 to 1976, 30 September from 1977 (fiscalYearSpan in transform.mjs). */
export const fiscalYearEnd = (fy) => (fy <= 1842 ? `${fy}-12-31` : fy <= 1976 ? `${fy}-06-30` : `${fy}-09-30`);
/** BEA's quarter "2026Q3" as a period key, "2026-Q3". */
export const quarterKey = (q) => {
  const m = /^(\d{4})Q([1-4])$/.exec(q);
  if (!m) throw new Error(`"${q}" is not one of BEA's quarters, written YYYYQn`);
  return `${m[1]}-Q${m[2]}`;
};

/** What each period_format looks like. */
export const PERIOD_FORMS = { fy: /^FY\d{4}$/, year: /^\d{4}$/, quarter: /^\d{4}-Q[1-4]$/, month: /^\d{4}-(0[1-9]|1[0-2])$/, date: /^\d{4}-\d\d-\d\d$/ };

/**
 * The form of an axis key: two series share a panel only when theirs are equal. <unit>:<kind>[:<frequency, flows only>][:saar],
 * a named percent or spread, an index with its base (a year, years, or a month: index:2006-01=100), or a bare unit for counts of
 * people and hourly pay. Homes are counted in their own unit (housing_units), and an average in dollars of each year (the Census
 * Bureau's median household income) has the axis usd:average, apart from every flow and stock. Seasonal adjustment is part of
 * the key: series sharing an axis share their adjustment (`unit.adjustment`; none and "not seasonally adjusted" are the same, as
 * published), so a seasonally adjusted series of a unit others publish unadjusted is on an axis ending ":sa" (or ":saar" for an
 * annual rate) and is never drawn in one panel with them.
 */
export const AXIS_FORM = /^(?:(?:usd|usd_chained_2017|housing_units):(?:flow:(?:fiscal_year|year|quarter|month|week|day)(?::saar|:sa)?|stock(?::sa)?)|usd:average|percent:[a-z0-9_]+|percentage_points:[a-z0-9_]+|index:\d{4}(?:-\d{4}|-\d{2})?=100(?::sa)?|persons(?::sa)?|usd_per_hour)$/;

const ID_FORM = /^[a-z0-9][a-z0-9._-]*$/;

/**
 * The period format a series' points are written in. Stocks and month-end rates sit at a date. A series whose points the
 * publisher keys by month (BLS's) says so itself.
 */
const periodFormatOf = (def) => def.period_format ?? (def.kind === 'stock' || def.kind === 'rate' ? 'date' : { fiscal_year: 'fy', year: 'year', quarter: 'quarter', month: 'month', week: 'date', day: 'date' }[def.frequency]);

const GET = (url) => ({ method: 'GET', url, body: null });
const TABLE_OF = { mts_table_9: '9', mts_table_5: '5', mts_table_6: '6', mts_table_8: '8', mts_table_1: '1' };
const UNITS = { thousands: [1e3, 'thousands of dollars'], millions: [1e6, 'millions of dollars'], billions: [1e9, 'billions of dollars'] };

/** "30 September 2026" */
const dayWords = (d) => `${Number(d.slice(8, 10))} ${MONTH_NAMES[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
/** A period key in words, for a sentence. */
const periodWords = (p) => (PERIOD_FORMS.date.test(p) ? dayWords(p) : PERIOD_FORMS.month.test(p) ? `${MONTH_NAMES[Number(p.slice(5, 7)) - 1]} ${p.slice(0, 4)}` : p.replace('FY', 'fiscal year ').replace('-Q', ' quarter '));
const listWords = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);
/** "September 2022", for the statement of a date. */
const monthWords = (d) => `${MONTH_NAMES[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
/** An amount Treasury prints in dollars and cents ("177396905000.00"), written with its commas: "$177,396,905,000.00". */
const moneyWords = (text) => {
  const t = centsText(toCents(text)), minus = t.startsWith('-'), [whole, cents] = t.replace('-', '').split('.');
  return `${minus ? '-' : ''}$${whole.replace(/\B(?=(\d{3})+$)/g, ',')}.${cents}`;
};
/**
 * What the publisher gives where a series has a gap (a point marked never_published), said of its own document and never of every
 * publisher: for each source the gaps are read from, "<its title> gives no value for <periods>." A series whose source says more
 * (BLS's mark and footnote; a later statement, or another publisher, that gives the same figure) words its own (`gap_facts`).
 */
const gapWords = (gaps) => [...Map.groupBy(gaps, (p) => p.src.title)].map(([title, list]) => `${title} gives no value for ${listWords(list.map((p) => periodWords(p.period)))}.`);

/**
 * The source of a Treasury figure that the rest of the site shows (a fiscal-years/<fy>.json figure, or a year-end debt in
 * debt.json): its request returns exactly the rows the figure was read from.
 * @param file  the export file the figure is in, by id, or null
 */
function figureSource(f, file) {
  const s = SOURCES[f.src];
  return {
    source: f.src, publisher: s.publisher, title: s.title, table: TABLE_OF[f.src] ?? null,
    line: f.rows.length === 1 && f.rows[0][0] !== null && f.rows[0][0] !== undefined ? String(f.rows[0][0]) : null,
    row: null, column: f.field, code: null, date: f.date, request: GET(verifyUrl(f)), page: s.dataset_page, raw_path: rawFile(f.src, f.date),
    figure: file ? { file, id: f.id } : null, cell: null, published_as: 'dollars', scale: 1,
  };
}

/**
 * The source of a cell of OMB's Historical Tables: the published workbook, its row and column, and where history.json holds
 * the same cell (`cell.key`, a path under that year's `omb`, "/" between its parts: "receipts", "functions/function.energy").
 */
function cellSource(c, fy, key, edition) {
  const s = SOURCES.omb_historical_tables;
  const [scale, published_as] = UNITS[c.unit];
  return {
    source: 'omb_historical_tables', publisher: s.publisher, title: `${s.title}, Table ${c.table}`, table: c.table, line: null,
    row: c.row, column: c.column, code: null, date: edition?.released ?? null, request: GET(c.url), page: s.dataset_page, raw_path: c.raw_path,
    figure: null, cell: key ? { fiscal_year: fy, key } : null, published_as, scale,
  };
}

/** The source of a row of Table 1: the request returns that one row of the statement. */
function table1Source(date, row, field) {
  const s = SOURCES.mts_table_1;
  return {
    source: 'mts_table_1', publisher: s.publisher, title: s.title, table: '1', line: String(row.src_line_nbr), row: null, column: field, code: null,
    date, request: GET(verifyUrl({ src: 'mts_table_1', date, field, rows: [[row.src_line_nbr]] })), page: s.dataset_page, raw_path: rawFile('mts_table_1', date),
    figure: null, cell: null, published_as: 'dollars', scale: 1,
  };
}

/**
 * Every series, from what compute() holds: Map(id -> { points, in_progress, from_prior? }). A point is { period,
 * value, text, src, compiler, fy?, mark?, restated?: { value, text, src }, inputs?, also? }: `src` is the source its request
 * and saved file come from, `compiler` the key of who published it (charts-catalog.mjs), `also` the second source a
 * calculated point is made from. A series whose source is not saved has no points, and is left out later.
 */
function buildPoints({ years, debtOnly = [], history = null, perspective = null, holders = null, ofs2 = null, interest = null, trustFunds = null, table1 = new Map(), bea = [], beaSeries = [], census = [], bls = [], blsSeries = [], yields = {}, beaMonthly = [], fed = {}, dts = [], indicators = {}, income = null, fhfa = null }) {
  const out = new Map();
  const finished = years.filter((y) => y.complete).sort((a, b) => a.fiscal_year - b.fiscal_year);
  const inProgress = years.find((y) => !y.complete) ?? null;
  const firstTreasury = history?.seam?.first_treasury_year ?? FIRST_TREASURY_YEAR;
  const ombYears = (history?.years ?? []).filter((h) => h.omb && h.fiscal_year < firstTreasury);
  const edition = history?.edition ?? null;
  const fyFile = (fy) => `fiscal-years/${fy}.json`;
  const fromFigure = (y, f, extra = {}) => ({ period: fyKey(y.fiscal_year), value: f.value, text: f.rows.length === 1 ? f.rows[0][2] : null, fy: y.fiscal_year, compiler: 'treasury', src: figureSource(f, fyFile(y.fiscal_year)), ...extra });
  const fromCell = (fy, c, key, extra = {}) => ({ period: fyKey(fy), value: c.value, text: c.text, fy, compiler: 'omb', src: cellSource(c, fy, key, edition), ...extra });
  const inProgressOf = (f) => (f ? { fiscal_year: inProgress.fiscal_year, through: inProgress.record_date.slice(0, 7), months: inProgress.months, value: f.value, text: f.rows.length === 1 ? f.rows[0][2] : null, src: figureSource(f, fyFile(inProgress.fiscal_year)) } : null);

  // The fiscal-year flows of the budget: OMB's cell before Treasury's first year, Treasury's figure from it.
  const budget = (id, figureId, cellOf) => {
    const points = [];
    for (const h of ombYears) {
      const [c, key] = cellOf(h.omb);
      if (c) points.push(fromCell(h.fiscal_year, c, key));
    }
    for (const y of finished) if (y.figures[figureId]) points.push(fromFigure(y, y.figures[figureId]));
    out.set(id, { points, in_progress: inProgress ? inProgressOf(inProgress.figures[figureId]) : null });
  };
  budget('receipts', 'receipts.total', (o) => [o.receipts, 'receipts']);
  budget('outlays', 'outlays.total', (o) => [o.outlays, 'outlays']);
  budget('balance', 'balance', (o) => [o.balance, 'balance']);
  budget('net_interest', 'function.net_interest', (o) => [o.functions['function.net_interest'], 'functions/function.net_interest']);
  for (const def of SERIES.filter((d) => d.group === 'by_source')) budget(def.id, def.id, (o) => [o.receipts_by_source[def.id], `receipts_by_source/${def.id}`]);
  for (const def of SERIES.filter((d) => d.group === 'by_purpose')) budget(def.id, def.id, (o) => [o.functions[def.id], `functions/${def.id}`]);

  // Each month, from Table 1 (see monthSources). A later statement that prints the month differently is its restatement.
  const dates = [...table1.keys()].sort();
  const blocksOf = new Map(dates.map((d) => [d, table1Blocks(table1.get(d))]));
  const monthly = monthSources(table1);
  // The fiscal year whose months come from the next year's September statement, when there is one (2014, from September 2015's).
  const fromPrior = monthly.find((s) => s.block && s.date === `${s.fiscal_year + 1}-09-30`)?.fiscal_year ?? null;
  for (const def of SERIES.filter((d) => d.group === 'monthly')) {
    const field = def.code, points = [];
    const amount = (text) => {
      const c = toCents(text);
      return c === null ? null : toDollars(BigInt(def.sign) * c);
    };
    for (const s of monthly) {
      for (const m of s.block?.months ?? []) {
        const p = { period: m.month, value: amount(m.row[field]), text: toCents(m.row[field]) === null ? null : m.row[field], compiler: 'treasury', src: table1Source(s.date, m.row, field) };
        const later = dates.filter((d) => d > s.date).reverse().map((d) => [d, blocksOf.get(d).get(s.fiscal_year)?.months.find((x) => x.month === m.month)]).find(([, x]) => x);
        if (later && toCents(later[1].row[field]) !== null && later[1].row[field] !== m.row[field]) p.restated = { value: amount(later[1].row[field]), text: later[1].row[field], src: table1Source(later[0], later[1].row, field) };
        points.push(p);
      }
    }
    out.set(def.id, { points, in_progress: null, from_prior: fromPrior });
  }

  // The year-end debt of every fiscal year (Historical Debt Outstanding), and the newest day (Debt to the Penny).
  out.set('debt.total', {
    points: [
      ...debtOnly.map((d) => ({ period: d.figure.date, value: d.figure.value, text: d.figure.rows[0][2], fy: d.fiscal_year, compiler: d.figure.src, src: figureSource(d.figure, null) })),
      ...years.filter((y) => y.figures['debt.total']).map((y) => {
        const f = y.figures['debt.total'];
        return { period: f.date, value: f.value, text: f.rows[0][2], fy: y.fiscal_year, compiler: f.src, src: figureSource(f, fyFile(y.fiscal_year)) };
      }),
    ].sort((a, b) => (a.period < b.period ? -1 : 1)),
    in_progress: null,
  });

  // Debt held by the public as the budget measures it: OMB's Table 7.1 before Treasury's first year, Table 6 line 16 of each
  // September statement from it. Year-ends only.
  out.set('debt.public_budget', {
    points: [
      ...ombYears.filter((h) => h.omb.debt.public).map((h) => fromCell(h.fiscal_year, h.omb.debt.public, 'debt/public', { period: fiscalYearEnd(h.fiscal_year) })),
      ...finished.filter((y) => y.figures['debt.public_budget']).map((y) => fromFigure(y, y.figures['debt.public_budget'], { period: y.figures['debt.public_budget'].date })),
    ],
    in_progress: null,
  });

  // The debt's two parts at face value, from Debt to the Penny: each year-end, and the newest day.
  for (const id of ['debt.public', 'debt.intragov']) {
    out.set(id, { points: years.filter((y) => y.figures[id]).sort((a, b) => a.fiscal_year - b.fiscal_year).map((y) => fromFigure(y, y.figures[id], { period: y.figures[id].date, compiler: 'debt_to_penny' })), in_progress: null });
  }

  // Who holds the debt, quarter by quarter (Table OFS-2), in billions of dollars as published; and the Federal Reserve at each
  // fiscal year-end, calculated (debt-holders.json `fed`).
  if (holders) {
    const quarters = new Map(ownershipQuarters(ofs2 ?? []).map((q) => [q.end_of_month, q]));
    const s = SOURCES.ofs2_ownership;
    const ofs2Source = (q, key) => {
      const named = quarters.get(q.end_of_month)?.rows[key]?.securities_owner ?? null;
      return {
        source: 'ofs2_ownership', publisher: s.publisher, title: s.title, table: 'OFS-2', line: null, row: null, column: 'securities_bil_amt', code: named,
        date: q.end_of_month, request: GET(named ? ownershipRequest({ end_of_month: q.end_of_month, issue: q.issue }, named) : q.verify_url), page: s.dataset_page, raw_path: rawFile('ofs2_ownership'),
        figure: null, cell: null, published_as: 'billions of dollars', scale: 1e9,
      };
    };
    for (const o of OWNERS) {
      out.set(`holders.${o.key}`, {
        points: holders.quarters.map((q) => {
          const text = q.text[o.key];
          return { period: q.end_of_month, value: text === null ? null : toDollars(unitsToCents(text, 9)), text, compiler: 'treasury', src: ofs2Source(q, o.key) };
        }),
        in_progress: null,
      });
    }
    const penny = SOURCES.debt_to_penny_fy_end;
    out.set('fed_holdings', {
      points: holders.fed.map((f) => {
        const [both, accounts] = f.made_of;
        const q = holders.quarters.find((x) => x.end_of_month === f.end_of_month);
        const fy = Number(f.end_of_month.slice(0, 4));
        return {
          period: f.end_of_month, value: f.value, text: null, fy, compiler: 'calculated', src: ofs2Source(q, 'fed_and_accounts'),
          also: { source: 'debt_to_penny_fy_end', publisher: penny.publisher, title: penny.title, table: null, line: null, row: null, column: 'intragov_hold_amt', code: null, date: accounts.date, request: GET(accounts.verify_url), page: penny.dataset_page, raw_path: rawFile('debt_to_penny_fy_end'), figure: null, cell: null, published_as: 'dollars', scale: 1 },
          inputs: [['holders.fed_and_accounts', f.end_of_month, both.text], ['debt.intragov', accounts.date, accounts.text]],
        };
      }),
      in_progress: null,
    });
  }

  // The average interest rate on each type of security at the end of every month, in percent as published.
  if (interest) {
    const s = SOURCES.avg_interest_rates;
    for (const r of interest.series) {
      out.set(`rates.${r.key}`, {
        points: interest.months.map((m) => ({
          period: m.record_date, value: m.text[r.key] === null ? null : Number(m.text[r.key]), text: m.text[r.key], compiler: 'treasury',
          src: { source: 'avg_interest_rates', publisher: s.publisher, title: s.title, table: null, line: null, row: null, column: 'avg_interest_rate_amt', code: r.published_as, date: m.record_date, request: GET(m.verify_url), page: s.dataset_page, raw_path: rawFile('avg_interest_rates'), figure: null, cell: null, published_as: 'percent', scale: 1 },
        })),
        in_progress: null,
        gap_facts: (gaps) => [`${s.title} gives no value for “${r.published_as}” on ${listWords(gaps.map((p) => periodWords(p.period)))}.`],
      });
    }
  }

  // What each trust fund holds: Table 8's closing balance of each September statement, and of the newest statement.
  if (trustFunds) {
    const s = SOURCES.mts_table_8;
    for (const fund of FUNDS) {
      out.set(`trust.${fund.key}.held`, {
        points: trustFunds.years.map((y) => {
          const f = y.figures[`trust.${fund.key}.held_end`];
          if (f) return fromFigure(y, f, { period: f.date });
          // Table 8 printed no closing balance for the fund: a gap in the line, with a request that shows the blank row.
          const field = 'close_month_acct_bal_amt';
          return { period: y.record_date, value: null, text: null, fy: y.fiscal_year, compiler: 'treasury', src: { source: 'mts_table_8', publisher: s.publisher, title: s.title, table: '8', line: null, row: null, column: field, code: fund.line_code, date: y.record_date, request: GET(apiRequest('mts_table_8', y.record_date, { filters: [`line_code_nbr:eq:${fund.line_code}`], fields: ['src_line_nbr', 'classification_desc', field] })), page: s.dataset_page, raw_path: rawFile('mts_table_8', y.record_date), figure: null, cell: null, published_as: 'dollars', scale: 1 } };
        }),
        in_progress: null,
        // What Table 8 prints, statement by statement: no holdings; and where the next year's statement gives the fund's holdings at
        // the start of its fiscal year (the same day's), that amount. One fact, so that it is read whole.
        gap_facts: (gaps) => [[
          `Table 8 of the ${listWords(gaps.map((p) => monthWords(p.period)))} statement${gaps.length > 1 ? 's' : ''} prints no holdings for this fund.`,
          ...gaps.flatMap((p) => {
            const next = trustFunds.years.find((y) => y.fiscal_year === p.fy + 1), f = next?.figures[`trust.${fund.key}.held_start`];
            return f ? [`The ${monthWords(next.record_date)} statement gives ${moneyWords(f.rows[0][2])} at the start of fiscal year ${next.fiscal_year}.`] : [];
          }),
        ].join(' ')],
      });
    }
  }

  // GDP: BEA's quarters as published in its newest release, and each fiscal year's mean of four (OMB's Table 10.1 before 1948).
  const newest = bea.at(-1) ?? null;
  if (newest) {
    const s = SOURCES.bea_nipa;
    const beaSource = { source: 'bea_nipa', publisher: s.publisher, title: s.title, table: '1.1.5', line: '1', row: null, column: null, code: 'A191RC', date: newest.key, request: GET(newest.file.url), page: s.dataset_page, raw_path: rawFile('bea_nipa', newest.key), figure: null, cell: null, published_as: 'millions of dollars', scale: 1e6 };
    out.set('gdp.quarterly', {
      points: newest.file.rows.filter((r) => r.series === 'A191RC').map((r) => ({ period: quarterKey(r.period), value: toDollars(unitsToCents(String(r.value).replace(/,/g, ''), 6)), text: r.value, compiler: 'bea', src: beaSource })),
      in_progress: null,
    });
    if (perspective) {
      out.set('gdp', {
        points: perspective.years.filter((p) => p.gdp_complete).map((p) => (p.gdp_source === 'bea_nipa'
          ? { period: fyKey(p.fiscal_year), value: p.gdp, text: null, fy: p.fiscal_year, compiler: 'bea', src: beaSource, inputs: p.gdp_quarters.map(([q, text]) => ['gdp.quarterly', quarterKey(q), text]) }
          : fromCell(p.fiscal_year, p.gdp_cell, null))),
        in_progress: null,
      });
    }
  }

  // BEA's chart series (real GDP, its growth, the GDP implicit price deflator), each quarter as published in the newest release saved of
  // them (bea_series), read from the same file as GDP. A series the release has no line of has no point.
  const newestSeries = beaSeries.at(-1) ?? null;
  if (newestSeries) {
    const s = SOURCES.bea_series;
    for (const def of SERIES.filter((d) => d.bea)) {
      const zeros = Math.round(Math.log10(def.unit.scale));
      const src = { source: 'bea_series', publisher: s.publisher, title: s.title, table: def.table, line: '1', row: null, column: null, code: def.code, date: newestSeries.key, request: GET(newestSeries.file.url), page: s.dataset_page, raw_path: rawFile('bea_series', newestSeries.key), figure: null, cell: null, published_as: def.unit.published_as, scale: def.unit.scale };
      out.set(def.id, {
        points: newestSeries.file.rows.filter((r) => r.series === def.code).map((r) => ({ period: quarterKey(r.period), value: shifted(String(r.value).replace(/,/g, ''), zeros), text: r.value, compiler: 'bea', src })),
        in_progress: null,
      });
    }
  }

  // BLS's monthly series, each month as published in the saved decade it is in (CPI-U from bls_cpi, the others from bls_series).
  // Only the decades that run back from the newest without a break are read: a decade missing between two saved ones
  // would otherwise be drawn as a line across ten years BLS did publish. A month BLS printed as "-" is a gap.
  const decadesOf = { bls_cpi: unbroken(bls), bls_series: unbroken(blsSeries) };
  for (const def of SERIES.filter((d) => d.bls)) {
    const s = SOURCES[def.bls], zeros = Math.round(Math.log10(def.unit.scale));
    const points = [];
    for (const { key, file } of decadesOf[def.bls]) {
      for (const r of file.rows.filter((x) => (def.bls === 'bls_cpi' || x.series === def.code) && /^M(0[1-9]|1[0-2])$/.test(x.period))) {
        const published = r.value !== '-' && r.value !== '';
        points.push({
          period: `${r.year}-${r.period.slice(1)}`, value: published ? shifted(r.value, zeros) : null, text: published ? r.value : null, compiler: 'bls',
          ...((r.footnotes ?? []).some((f) => f.code === 'P') && published ? { mark: 'preliminary' } : {}),
          // For the words of a gap: what BLS printed in place of a value, and its footnotes.
          ...(published ? {} : { printed: r.value, note: (r.footnotes ?? []).map((f) => f.text).filter(Boolean).join(' ') }),
          src: {
            source: def.bls, publisher: s.publisher, title: s.title, table: null, line: null, row: null, column: null, code: def.code, date: null,
            // A request that names only this series and returns its months of the year.
            request: { method: 'POST', url: file.url, body: { seriesid: [def.code], startyear: r.year, endyear: r.year } },
            page: `https://data.bls.gov/timeseries/${def.code}`, raw_path: rawFile(def.bls, key), figure: null, cell: null, published_as: def.unit.published_as, scale: def.unit.scale,
          },
        });
      }
    }
    out.set(def.id, {
      points: points.sort((a, b) => (a.period < b.period ? -1 : 1)),
      in_progress: null,
      // (A footnote is quoted as BLS prints it; one that ends a sentence of its own ends this one.)
      gap_facts: (gaps) => [...Map.groupBy(gaps, (p) => `${p.printed}\n${p.note}`).values()].map((list) => `BLS publishes no value for ${listWords(list.map((p) => periodWords(p.period)))}: it prints ${list[0].printed === '' ? 'nothing' : `“${list[0].printed}”`} in its place${list[0].note ? `, with the footnote “${list[0].note}”` : ''}${/[.!?]$/.test(list[0].note) ? '' : '.'}`),
    });
  }

  // Treasury's daily yields, each day as published in its curve's file for its calendar year (ust_yields, ust_real_yields). A
  // day Treasury printed with no value for the maturity is a gap. Each point's request is the year's file, which has its row.
  for (const def of SERIES.filter((d) => d.ust)) {
    const s = SOURCES[def.ust], points = [];
    for (const { key, file } of [...(yields[def.ust] ?? [])].sort((a, b) => (a.key < b.key ? -1 : 1))) {
      const src = { source: def.ust, publisher: s.publisher, title: s.title, table: null, line: null, row: null, column: def.code, code: def.code, date: null, request: GET(file.url), page: s.dataset_page, raw_path: rawFile(def.ust, key), figure: null, cell: null, published_as: def.unit.published_as, scale: def.unit.scale };
      for (const r of file.rows.filter((x) => x.tenor === def.code)) points.push({ period: r.date, value: r.text === '' ? null : Number(r.text), text: r.text === '' ? null : r.text, compiler: 'treasury', src });
    }
    // A day Treasury printed blank: said of Treasury's file; and where the Board's H.15 gives the same maturity's yield that day
    // (H15_TENORS: the nominal curve's 3-month, 2-year and 10-year), that value, as H.15 publishes it.
    const h15 = def.ust === 'ust_yields' && H15_TENORS[def.code] ? new Map((fed.H15?.rows ?? []).filter((r) => r.series === H15_TENORS[def.code] && !NO_VALUE.includes(r.text)).map((r) => [r.date, r.text])) : new Map();
    const days = (list) => listWords(list.map((p) => periodWords(p.period)));
    out.set(def.id, {
      points,
      in_progress: null,
      gap_facts: (gaps) => [[
        `Treasury's yield curve files print no “${def.code}” value for ${days(gaps)}.`,
        ...[...Map.groupBy(gaps.filter((p) => h15.has(p.period)), (p) => h15.get(p.period))].map(([text, list]) => `The Federal Reserve Board's H.15 gives ${text} percent at that maturity on ${days(list)}.`),
      ].join(' ')],
    });
  }
  // A difference of two of them, on each day both are published: the first's text minus the second's, worked on the digits,
  // with both published texts as its inputs and both sources among the series' sources.
  for (const def of SERIES.filter((d) => d.spread)) {
    const [first, second] = def.calc.from.map((id) => new Map((out.get(id)?.points ?? []).filter((p) => p.text !== null).map((p) => [p.period, p])));
    out.set(def.id, {
      points: [...first.values()].filter((p) => second.has(p.period)).map((p) => {
        const q = second.get(p.period);
        return { period: p.period, value: difference(p.text, q.text), text: null, compiler: 'calculated', src: p.src, also: q.src, inputs: [[def.calc.from[0], p.period, p.text], [def.calc.from[1], q.period, q.text]] };
      }),
      in_progress: null,
    });
  }

  // BEA's monthly chart series (personal consumption prices, saving, real income per person), each month as published in the
  // newest release saved of them (bea_series_monthly).
  const newestMonthly = beaMonthly.at(-1) ?? null;
  if (newestMonthly) {
    const s = SOURCES.bea_series_monthly;
    for (const def of SERIES.filter((d) => d.beaMonthly)) {
      const zeros = Math.round(Math.log10(def.unit.scale));
      const src = { source: 'bea_series_monthly', publisher: s.publisher, title: s.title, table: def.table, line: def.line, row: null, column: null, code: def.code, date: newestMonthly.key, request: GET(newestMonthly.file.url), page: s.dataset_page, raw_path: rawFile('bea_series_monthly', newestMonthly.key), figure: null, cell: null, published_as: def.unit.published_as, scale: def.unit.scale };
      out.set(def.id, {
        points: newestMonthly.file.rows.filter((r) => r.series === def.code).map((r) => ({ period: monthKey(r.period), value: shifted(String(r.value).replace(/,/g, ''), zeros), text: r.value, compiler: 'bea', src })),
        in_progress: null,
      });
    }
  }

  // The Federal Reserve Board's series, each as published in the saved files of its release (fed_ddp): the release's own file, and a
  // daily series' files by year (fed-ddp.mjs fedFiles). A month or a quarter the Board dates by its last day is a month ("2026-10")
  // or a quarter ("2026-Q3") for a series measured over it, and stays a date for a level at its end. A day the Board gives no value
  // for is a gap, except in a daily series, where such a day (ND: the markets were closed) is not a point at all. Each point's source
  // is the saved file it is in, dated the day the Board prepared the data file its rows were last taken from: a file whose rows have
  // not changed keeps its date, so the parts of a daily series before the newest stay as they were.
  for (const def of SERIES.filter((d) => d.fed)) {
    const saved = fed[def.fed];
    if (!saved) continue;
    const s = SOURCES.fed_ddp, release = FED_DDP[def.fed], pin = release.series.find((p) => p.name === def.code);
    const zeros = Math.round(Math.log10(def.unit.scale));
    const published = (r) => !NO_VALUE.includes(r.text);
    const periodOf = (date) => (def.period_format === 'month' ? date.slice(0, 7) : def.period_format === 'quarter' ? `${date.slice(0, 4)}-Q${Math.ceil(Number(date.slice(5, 7)) / 3)}` : date);
    out.set(def.id, {
      points: saved.parts.flatMap(({ key, file }) => {
        const src = { source: 'fed_ddp', publisher: s.publisher, title: release.title, table: def.fed, line: null, row: null, column: null, code: fedIdentifier(def.fed, pin), date: file.request.prepared?.slice(0, 10) ?? null, request: GET(release.file), page: release.page, raw_path: rawFile('fed_ddp', key), figure: null, cell: null, published_as: def.unit.published_as, scale: def.unit.scale };
        return file.rows.filter((r) => r.series === def.code && (def.frequency !== 'day' || published(r))).map((r) => ({
          period: periodOf(r.date), value: published(r) ? shifted(r.text, zeros) : null, text: published(r) ? r.text : null, compiler: 'fed', src,
        }));
      }).sort((a, b) => (a.period < b.period ? -1 : a.period > b.period ? 1 : 0)),
      in_progress: null,
    });
  }

  // Treasury's cash at the Federal Reserve, each business day's closing balance in the saved year of the Daily Treasury Statement it is
  // in (dts_cash; see dtsClosing for the account's three names). A point's request returns the account's closing balances of its
  // year under the name it had then, its own row among them.
  for (const def of SERIES.filter((d) => d.dts)) {
    const s = SOURCES.dts_cash, points = [];
    for (const { key, file } of [...dts].sort((a, b) => (a.key < b.key ? -1 : 1))) {
      const sources = new Map();
      for (const c of dtsClosing(file.rows, key)) {
        const at = `${c.account_type} ${c.field}`;
        if (!sources.has(at)) sources.set(at, { source: 'dts_cash', publisher: s.publisher, title: s.title, table: 'I', line: null, row: null, column: c.field, code: c.account_type, date: null, request: GET(`${API}${s.endpoint}?filter=record_date:gte:${key}-01-01,record_date:lte:${key}-12-31,account_type:eq:${c.account_type.replace(/ /g, '%20')}&fields=record_date,account_type,${c.field}&page[size]=400`), page: s.dataset_page, raw_path: rawFile('dts_cash', key), figure: null, cell: null, published_as: def.unit.published_as, scale: def.unit.scale });
        points.push({ period: c.date, value: toDollars(unitsToCents(c.text, 6)), text: c.text, compiler: 'treasury', src: sources.get(at) });
      }
    }
    out.set(def.id, { points, in_progress: null });
  }

  // The Census Bureau's economic indicators, each as published in the saved data set of its release (census_indicators): a month keyed
  // YYYY-MM, a quarter YYYY-Qn. A period the Bureau marks NA is a gap. Each point's request is the release's data set, which has its row.
  for (const def of SERIES.filter((d) => d.census)) {
    const file = indicators[def.census];
    if (!file) continue;
    const s = SOURCES.census_indicators, release = CENSUS_INDICATORS[def.census], pin = release.series[0], name = censusSeries(pin);
    const zeros = Math.round(Math.log10(def.unit.scale));
    const src = { source: 'census_indicators', publisher: s.publisher, title: release.title, table: def.census, line: null, row: null, column: null, code: censusIdentifier(def.census, pin), date: updatedDay(file.request?.updated), request: GET(release.file), page: release.page, raw_path: rawFile('census_indicators', def.census), figure: null, cell: null, published_as: def.unit.published_as, scale: def.unit.scale };
    out.set(def.id, {
      points: file.rows.filter((r) => r.series === name).map((r) => {
        const published = r.text !== NOT_AVAILABLE;
        return { period: censusPeriod(r.period, pin.period), value: published ? shifted(r.text, zeros) : null, text: published ? r.text : null, compiler: 'census', src };
      }),
      in_progress: null,
    });
  }

  // The Census Bureau's median household income, each year as Table H-5 gives it in current dollars (census_income): the first row of
  // a year the table gives twice, each estimated another way; the other is named in the series' facts. Each point's source names its
  // worksheet row, and its request is the workbook.
  if (income) {
    const s = SOURCES.census_income, def = SERIES.find((d) => d.income);
    const day = Number.isNaN(Date.parse(income.request?.last_modified ?? '')) ? null : new Date(Date.parse(income.request.last_modified)).toISOString().slice(0, 10);
    const second = income.rows.filter((r) => r.estimate === 2);
    const dollars = (t) => `$${Number(t).toLocaleString('en-US')}`;
    out.set(def.id, {
      points: income.rows.filter((r) => r.estimate === 1).sort((a, b) => Number(a.year) - Number(b.year)).map((r) => ({
        period: r.year, value: Number(r.median), text: r.median, compiler: 'census',
        src: { source: 'census_income', publisher: s.publisher, title: `${s.title}, ${INCOME_TABLE.block}`, table: 'H-5', line: null, row: r.row, column: `${INCOME_TABLE.median}, ${INCOME_TABLE.current}`, code: def.code, date: day, request: GET(s.url), page: s.dataset_page, raw_path: rawFile('census_income'), figure: null, cell: null, published_as: 'dollars', scale: 1 },
      })),
      in_progress: null,
      facts: second.map((b) => {
        const a = income.rows.find((r) => r.year === b.year && r.estimate === 1);
        return `The Census Bureau's table gives ${b.year} twice, estimated two ways that its footnotes explain: "${a.label}", ${dollars(a.median)}, and "${b.label}", ${dollars(b.median)}. The line takes the first, as the table lists it.`;
      }),
    });
  }

  // FHFA's house price index, each month as its master file gives the seasonally adjusted index (fhfa_hpi); a month FHFA printed no
  // value for is a gap. Each point's request is the master file, which has its row.
  if (fhfa) {
    const s = SOURCES.fhfa_hpi, def = SERIES.find((d) => d.fhfa);
    const src = { source: 'fhfa_hpi', publisher: s.publisher, title: s.title, table: null, line: null, row: null, column: 'index_sa', code: def.code, date: null, request: GET(s.url), page: s.dataset_page, raw_path: rawFile('fhfa_hpi'), figure: null, cell: null, published_as: 'index', scale: 1 };
    out.set(def.id, {
      points: fhfa.rows.map((r) => ({ period: `${r.yr}-${r.period.padStart(2, '0')}`, value: r.index_sa === '' ? null : Number(r.index_sa), text: r.index_sa === '' ? null : r.index_sa, compiler: 'fhfa', src })),
      in_progress: null,
    });
  }

  // The population on 1 July of each year, from the newest saved Census file that has the year.
  if (census.length) {
    const s = SOURCES.census_population;
    const files = [...census].sort((a, b) => vintageOrder(b.key) - vintageOrder(a.key));
    const years1July = [...new Set(census.flatMap(({ file }) => file.rows.filter((r) => r.place === 'US').map((r) => r.year)))].sort();
    out.set('population', {
      points: years1July.map((year) => {
        const { key, file } = files.find(({ file }) => file.rows.some((r) => r.place === 'US' && r.year === year));
        const row = file.rows.find((r) => r.place === 'US' && r.year === year);
        return { period: year, value: Number(String(row.population).replace(/,/g, '')), text: row.population, compiler: 'census', src: { source: 'census_population', publisher: s.publisher, title: file.request?.title ?? s.title, table: null, line: null, row: row.line ?? null, column: null, code: key, date: `${year}-07-01`, request: GET(file.url), page: s.dataset_page, raw_path: rawFile('census_population', key), figure: null, cell: null, published_as: 'persons', scale: 1 } };
      }),
      in_progress: null,
    });
  }
  return out;
}

/** BEA's month "2026M10" as a period key, "2026-10". */
export const monthKey = (m) => {
  const x = /^(\d{4})M(0[1-9]|1[0-2])$/.exec(m);
  if (!x) throw new Error(`"${m}" is not one of BEA's months, written YYYYMnn`);
  return `${x[1]}-${x[2]}`;
};

/** The saved decades ([{ key, file }]) that run back from the newest without a break, oldest first. */
function unbroken(decades) {
  const keys = new Map(decades.map((d) => [Number(d.key), d]));
  const out = [];
  for (let k = Math.max(...keys.keys()); keys.has(k); k -= 10) out.unshift(keys.get(k));
  return out;
}

/** A number as published, its decimal point moved `zeros` places to the right (thousands of jobs to jobs), worked on the digits. */
function shifted(text, zeros) {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(text));
  if (!m) throw new Error(`"${text}" is not a number as published`);
  const frac = (m[3] ?? '').padEnd(zeros, '0');
  return Number(`${m[1]}${m[2]}${frac.slice(0, zeros)}${frac.length > zeros ? `.${frac.slice(zeros)}` : ''}`);
}

/** One number as published minus another, "4.88" − "4.74" = 0.14, worked on the digits so that no rounding of either enters. */
export function difference(a, b) {
  const places = Math.max(...[a, b].map((t) => (String(t).split('.')[1] ?? '').length));
  const whole = (t) => {
    const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(t));
    if (!m) throw new Error(`"${t}" is not a number as published`);
    return BigInt(`${m[1]}${m[2]}${(m[3] ?? '').padEnd(places, '0')}`);
  };
  const n = whole(a) - whole(b), digits = (n < 0n ? -n : n).toString().padStart(places + 1, '0');
  return Number(`${n < 0n ? '-' : ''}${digits.slice(0, digits.length - places)}${places ? `.${digits.slice(-places)}` : ''}`);
}

/** The decade a day is in, "1990" for 1990-01-02 to 1999-12-31: the part of a daily series' file the day is kept in. */
export const decadeOfDay = (period) => `${period.slice(0, 3)}0`;

/** Points without a value before the first value and after the last are left out; a gap between them stays, marked. */
function trim(points) {
  const has = (p) => p.value !== null && p.value !== undefined;
  const first = points.findIndex(has);
  if (first < 0) return [];
  const last = points.length - 1 - [...points].reverse().findIndex(has);
  return points.slice(first, last + 1).map((p) => (has(p) ? p : { ...p, mark: 'never_published' }));
}

/**
 * The file of a series, or of one part of a daily series: its points, each with an index into the file's own sources, so
 * that a part can be read without any other. `inProgress` is the source of the year in progress, which gets an index too.
 */
function fileOf(def, format, points, inProgress) {
  const sources = [], at = new Map();
  const ref = (src) => {
    const key = JSON.stringify(src);
    if (!at.has(key)) at.set(key, sources.push(src) - 1);
    return at.get(key);
  };
  const file = { id: def.id, schema: SCHEMA, period_format: format, periods: [], values: [], texts: [], refs: [] };
  const fiscal = [], marks = {}, restated = {}, inputs = {};
  points.forEach((p, i) => {
    file.periods.push(p.period);
    file.values.push(p.value ?? null);
    file.texts.push(p.text ?? null);
    file.refs.push(ref(p.src));
    if (p.also) ref(p.also);
    fiscal.push(p.fy ?? null);
    if (p.mark) marks[i] = p.mark;
    if (p.restated) restated[i] = { value: p.restated.value, text: p.restated.text, ref: ref(p.restated.src) };
    if (p.inputs) inputs[i] = p.inputs;
  });
  if (def.converts.length) {
    if (fiscal.some((fy) => fy === null)) throw new Error(`Charts, ${def.id}: a point has no fiscal year to convert with`);
    file.fiscal_years = fiscal;
  }
  file.marks = marks;
  file.restated = restated;
  file.inputs = inputs;
  const inProgressRef = inProgress ? ref(inProgress) : null;
  file.sources = sources;
  return { file, inProgressRef };
}

const PERCENTAGES = ['percent', 'percentage_points'];

/**
 * The views a series may be drawn in (its catalog entry's `views`): Year by year and By president as the allow-list gives its id
 * (VIEWS in charts-catalog.mjs), 12-month totals likewise, a log scale where it never reaches zero and is not a percentage, and
 * for each view it lacks the words of the first rule in WHY that applies. hold() then checks the views against the series.
 * @param s     the catalog entry, or as much of it as the rules read: id, frequency, kind, unit, crosses_zero, first
 * @param list  the allow-list (VIEWS)
 */
export function viewsOf(s, list = VIEWS) {
  const measureOf = (byMeasure) => Object.keys(byMeasure).find((m) => byMeasure[m].includes(s.id)) ?? null;
  const axis = Object.keys(list.years).find((a) => measureOf(list.years[a])) ?? null;
  const views = {
    years: axis ? { axis, measure: measureOf(list.years[axis]) } : null,
    president: measureOf(list.president) ? { measure: measureOf(list.president) } : null,
    sum12: list.sum12.includes(s.id),
    log: !s.crosses_zero && !PERCENTAGES.includes(s.unit.key),
    why: {},
  };
  for (const view of ['years', 'president']) {
    if (views[view]) continue;
    const { words } = WHY[view].find((rule) => rule.when(s));
    views.why[view] = typeof words === 'function' ? words(s) : words;
  }
  return views;
}

/**
 * One series: its catalog entry and its files ({ path, data }: one, or a daily series' one per decade), or null when it has
 * no point.
 * @param downloaded  (raw_path) -> when the figures in that saved file were downloaded (manifest downloaded_at), or null
 */
function assemble(def, built, { projections, downloaded, listed }) {
  const points = trim(built?.points ?? []);
  if (!points.length) return null;
  const format = periodFormatOf(def);
  points.forEach((p, i) => {
    if (!PERIOD_FORMS[format].test(p.period)) throw new Error(`Charts, ${def.id}: the period "${p.period}" is not written as a ${format}`);
    if (i && !(p.period > points[i - 1].period)) throw new Error(`Charts, ${def.id}: the period ${p.period} does not come after ${points[i - 1].period}`);
  });

  // Who publishes each stretch, and a seam between two.
  const present = def.compilers.filter((c) => points.some((p) => p.compiler === c.key));
  const compilers = present.map((c, k) => {
    const mine = points.filter((p) => p.compiler === c.key);
    return { name: c.name, publisher_short: c.publisher_short, from: mine[0].period, to: k === present.length - 1 ? null : mine.at(-1).period };
  });
  const seams = present.slice(1).map((c, k) => ({ after: compilers[k].to, left: present[k].seam, right: c.seam }));
  const one = present.length === 1 && def.origin !== 'calculated';

  // A daily series is kept in one file per decade, so that a new day rewrites only the newest part; every other series in
  // one file. Each part has the seams that fall in it.
  const groups = def.frequency === 'day' ? [...Map.groupBy(points, (p) => decadeOfDay(p.period))] : [[null, points]];
  const parts = groups.map(([decade, list]) => {
    const { file, inProgressRef } = fileOf(def, format, list, decade === null ? built.in_progress?.src ?? null : null);
    file.seams = seams.filter((s) => decade === null || decadeOfDay(s.after) === decade);
    return { path: decade === null ? `charts/series/${def.id}.json` : `charts/series/${def.id}/${decade}.json`, file, inProgressRef };
  });
  const inProgress = built.in_progress ? { fiscal_year: built.in_progress.fiscal_year, through: built.in_progress.through, months: built.in_progress.months, value: built.in_progress.value, text: built.in_progress.text, ref: parts[0].inProgressRef } : null;
  const sources = parts.flatMap((p) => p.file.sources);

  const values = points.map((p) => p.value ?? null).filter((v) => v !== null);
  const crossesZero = values.some((v) => v <= 0);
  const percent = PERCENTAGES.includes(def.unit.key);
  const transforms = ['published', ...(!crossesZero && !percent && def.kind !== 'rate' ? ['index'] : []), ...(!crossesZero && !percent && def.frequency !== 'day' ? ['yoy'] : [])];
  const last = points.length - 1;
  const newestVintage = projections?.vintages?.[0] ?? null;
  const projection = def.projection && newestVintage
    ? { key: def.projection, share_key: newestVintage.series[`${def.projection}_share`]?.values.length ? `${def.projection}_share` : null, vintage: newestVintage.vintage, label: `CBO projection, ${newestVintage.label}`, assumption: 'if the laws in place then do not change' }
    : null;
  const gaps = points.filter((p) => p.mark === 'never_published');
  const prior = built.from_prior ?? null;
  const revision = def.revision.words !== null ? def.revision : {
    rule: def.revision.rule,
    words: `Each month as Treasury's September statement for its fiscal year prints it${prior !== null ? ` (fiscal year ${prior}: as the September ${prior + 1} statement prints it)` : ''}. A later restatement, where there is one, is in the month's pop-up. FRED keeps each month as first published, so some months differ from FRED's copy.`,
  };
  const updated = sources.map((s) => downloaded(s.raw_path)).filter(Boolean).sort().at(-1)?.slice(0, 10) ?? null;
  // The unit the publishers' texts are in. One series can join compilers that publish in different units (OMB's millions
  // before fiscal year 2015, Treasury's dollars after; OMB's billions of GDP before 1948, BEA's millions after), and a
  // calculated point can be made from two: each point's source then gives its own (`published_as`, `scale`), and the
  // series' unit says none, rather than the newest compiler's, so that "text × unit.scale × sign = value" is never claimed
  // of a text it is not true of. Where every source agrees, it is theirs (the older compiler's alone, while only its
  // stretch is saved).
  const published = new Set(sources.map((s) => JSON.stringify([s.published_as, s.scale])));
  const [published_as, scale] = published.size === 1 ? JSON.parse([...published][0]) : [null, null];
  const entry = {
    id: def.id, title: def.title, short: def.short, category: def.category, group: def.group, origin: def.origin,
    publisher: one ? present[0].publisher : def.publisher, publisher_short: one ? present[0].publisher_short : def.publisher_short,
    program: def.program, compilers, code: def.code, fred_id: def.fred_id, measure: def.measure, frequency: def.frequency, kind: def.kind,
    unit: { ...def.unit, published_as, scale }, axis: def.axis, zero: def.zero, crosses_zero: crossesZero, sign: def.sign, transforms, converts: def.converts,
    views: viewsOf({ id: def.id, frequency: def.frequency, kind: def.kind, unit: def.unit, crosses_zero: crossesZero, first: points[0].period }),
    projection, calc: def.calc, revision,
    first: points[0].period, last: points[last].period, count: points.length,
    latest: { period: points[last].period, text: points[last].text ?? null, value: points[last].value ?? null, mark: points[last].mark ?? null },
    in_progress: inProgress, updated,
    parts: parts.map((p) => ({ from: p.file.periods[0], to: p.file.periods.at(-1), file: p.path })),
    info: {
      what: def.info.what, why: def.info.why,
      facts: [...def.info.facts, ...(built.facts ?? []), ...(gaps.length ? (built.gap_facts ?? gapWords)(gaps) : [])],
      not_the_same_as: def.info.not_the_same_as.filter((n) => n.id === null || listed(n.id)),
    },
  };
  return { entry, files: parts.map((p) => ({ path: p.path, data: p.file })) };
}

/** The years views there are: an axis and the measures it goes with. */
const YEARS_VIEWS = { fiscal: ['running_total'], calendar: ['pct', 'points'] };

/**
 * Throws unless a catalog entry and each of its files keep the schema's rules that do not depend on another series, among them
 * the views the allow-list gives it: each must suit the series' own frequency, kind, unit, transforms and revision rule.
 */
export function hold(entry, files) {
  const where = `Charts, ${entry.id}`;
  if (!ID_FORM.test(entry.id)) throw new Error(`${where}: an id may hold only lower-case letters, digits, ".", "_" and "-"`);
  if (entry.title.length > 60) throw new Error(`${where}: the title "${entry.title}" is longer than 60 characters`);
  if (entry.short.length > 24) throw new Error(`${where}: the short name "${entry.short}" is longer than 24 characters`);
  if (!AXIS_FORM.test(entry.axis)) throw new Error(`${where}: the axis "${entry.axis}" is not of the form the catalog allows`);
  if (entry.kind === 'flow' && entry.axis.startsWith('usd') && !entry.axis.includes(`:flow:${entry.frequency}`)) throw new Error(`${where}: a flow's axis names its frequency, ${entry.frequency}`);
  if (entry.converts.length && !(entry.origin === 'opengov' && entry.unit.key === 'usd' && entry.frequency === 'fiscal_year')) throw new Error(`${where}: only OpenGov's own fiscal-year amounts in dollars can be converted`);
  if (!entry.publisher || !entry.measure || !entry.info.what) throw new Error(`${where}: a series needs a publisher, a measure and the words of its ⓘ`);
  const { years, president, sum12 } = entry.views;
  if (years && !YEARS_VIEWS[years.axis]?.includes(years.measure)) throw new Error(`${where}: Year by year has no ${years.axis} view by ${years.measure}`);
  if (president && !['pct', 'points'].includes(president.measure)) throw new Error(`${where}: By president has no view by ${president.measure}`);
  const fiscalTotal = years?.axis === 'fiscal' && years.measure === 'running_total';
  if (fiscalTotal && !(entry.frequency === 'month' && entry.kind === 'flow' && entry.unit.key === 'usd' && entry.revision.rule === 'as_of_year_end_statement')) {
    throw new Error(`${where}: a fiscal year's running total needs a monthly flow in dollars, each month as its year's September statement prints it (revision rule as_of_year_end_statement)`);
  }
  if (years?.axis === 'calendar' && !['month', 'week', 'day'].includes(entry.frequency)) throw new Error(`${where}: Year by year by calendar year needs a monthly, weekly or daily series, not one by ${entry.frequency}`);
  if ([years?.measure, president?.measure].includes('pct') && !entry.transforms.includes('index')) throw new Error(`${where}: a change in percent needs a series that can be indexed (not a rate or a percentage, and never at or below zero)`);
  if ([years?.measure, president?.measure].includes('points') && !PERCENTAGES.includes(entry.unit.key)) throw new Error(`${where}: a change in percentage points needs a unit in percent or percentage points, not ${entry.unit.key}`);
  if (president && !['month', 'quarter'].includes(entry.frequency)) throw new Error(`${where}: By president needs a monthly or quarterly series, not one by ${entry.frequency}`);
  if (sum12 && !fiscalTotal) throw new Error(`${where}: 12-month totals are offered only with the fiscal year's running total`);
  for (const { path, data: file } of files) {
    if (!file.sources.some((s) => s.request?.url)) throw new Error(`${where}: no source of ${path} has a request`);
    if (file.refs.some((r) => !Number.isInteger(r) || r < 0 || r >= file.sources.length)) throw new Error(`${where}: a point of ${path} names a source that is not there`);
  }
}

/**
 * The catalog's `default`, the chart the Charts tab opens when the address names none: `chart`'s series and CBO's projection
 * while `listed(id)` holds for each series it names, else null. Throws unless it names 1 to MAX_SERIES series, as a chart draws.
 */
export function defaultOf(listed, chart = DEFAULT) {
  if (chart.series.length < 1 || chart.series.length > MAX_SERIES) throw new Error(`Charts, the default chart: ${chart.series.length} series; a chart draws 1 to ${MAX_SERIES}`);
  return chart.series.every((id) => listed(id)) ? { series: [...chart.series], cbo: chart.cbo } : null;
}

const BLOCKED_FORM = new RegExp(BLOCKED.map((b) => (b.includes('.') ? b.replace(/\./g, '\\.') : `\\b${b}\\b`)).join('|'), 'g');
/** The BLOCKED codes and addresses that anything in `obj` names, each once. */
export const blockedIn = (obj) => [...new Set(JSON.stringify(obj).match(BLOCKED_FORM) ?? [])];

/**
 * charts/catalog.json and the series files: { catalog, files: [{ path, data }] }, or null when no series has a point.
 * @param data  what compute() holds: years, debtOnly, history, perspective, projections, holders, ofs2 (the saved rows of
 *              Table OFS-2), interest, trustFunds, table1 (Map(record_date -> rows)), bea and beaSeries (the saved releases
 *              of bea_nipa and bea_series, [{ key, file }], oldest first), census ([{ key, file }]), bls and blsSeries (the
 *              saved decades of bls_cpi and bls_series, [{ key, file }]), yields (the saved years of each of Treasury's yield
 *              curves, { ust_yields: [{ key, file }], ust_real_yields: [...] }), beaMonthly (the saved releases of
 *              bea_series_monthly, oldest first), fed (the saved files of each Federal Reserve Board release, { H15: { parts: [{ key, file }],
 *              rows } }: its own file and its daily series' files by year),
 *              dts (the saved years of the Daily Treasury Statement, [{ key, file }]), indicators (the saved data set of each of the
 *              Census Bureau's releases, { MARTS: file, ... }), income (the saved Table H-5, or null), fhfa (FHFA's saved index, or
 *              null), downloaded ((raw_path) -> downloaded_at or null), dataChangedAt
 * Each file's path is charts/series/<id>.json, or for a daily series charts/series/<id>/<decade>.json, one per decade.
 */
export function chartsOf(data) {
  const built = buildPoints(data);
  const ids = new Set();
  const listed = (id) => ids.has(id);
  // Which series have points decides what a series' "not the same as" may name, so that is known first.
  for (const def of SERIES) if (trim(built.get(def.id)?.points ?? []).length) ids.add(def.id);
  const made = SERIES.map((def) => assemble(def, built.get(def.id), { projections: data.projections ?? null, downloaded: data.downloaded ?? (() => null), listed })).filter(Boolean);
  if (!made.length) return null;
  for (const { entry, files } of made) hold(entry, files);
  const series = made.map((m) => m.entry);
  const byId = new Map(series.map((s) => [s.id, s]));
  const categories = CATEGORIES.filter((c) => series.some((s) => s.category === c.key)).map((c) => ({
    key: c.key, label: c.label, ...(c.info ? { info: typeof c.info === 'function' ? c.info(listed) : c.info } : {}),
    groups: c.groups.filter((g) => series.some((s) => s.category === c.key && s.group === g.key)),
  }));
  for (const s of series) {
    const c = CATEGORIES.find((x) => x.key === s.category);
    if (!c || (s.group !== null && !c.groups.some((g) => g.key === s.group))) throw new Error(`Charts, ${s.id}: the category ${s.category} has no group ${s.group}`);
  }
  // The chart that opens when the address names none, while every series it names is listed. There are no presets (schema 2).
  const catalog = { schema: CATALOG_SCHEMA, data_changed_at: data.dataChangedAt ?? null, categories, series, default: defaultOf((id) => byId.has(id)) };
  const files = made.flatMap((m) => m.files);
  // Codes and addresses can be only in the catalog and in the sources; a series' values and periods are numbers and dates.
  const blocked = blockedIn({ catalog, sources: files.map((f) => f.data.sources) });
  if (blocked.length) throw new Error(`Charts: the catalog or a series file names ${blocked.join(', ')}, which OpenGov never uses for Charts`);
  return { catalog, files };
}
