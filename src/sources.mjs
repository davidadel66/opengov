// Every dataset OpenGov reads, and how to trace a figure back to it.
//
// role "primary":    figures are built from it.
// role "validation": only used to cross-check the primary data.
// role "supplementary": published alongside the figures, measured differently, and labelled as such.
// role "context":    a denominator or a price index (GDP, CPI-U, population) that amounts are converted with on
//                    request; never added to a total, and every converted amount says what it was converted with.
// role "projection": a forecast, shown apart from every published amount (CBO's baseline).
//
// per_statement: true means one saved file per key, data/raw/<id>/<key>.json: a statement's date, a fiscal year, or,
//   for the sources saved per release or edition, its key: BEA's release date, a Census vintage or pinned file, a
//   decade of BLS months, an OMB edition and its table or database file (2027-3.1, 2027-outlays), a CBO baseline's
//   vintage (2026-02). `versioned` names what the key is for those. A new release is a new file, held to the newest one
//   saved before it is written, and the earlier files are kept as they are (see fetch.mjs). An OMB edition is pinned
//   (OMB_EDITION), and so are CBO's vintages and the commit they are read at (CBO_VINTAGES, CBO_COMMIT): their files are
//   downloaded only when they are not saved intact, and a newer edition or vintage is only reported.
// optional: true means the site draws what is built from the source only when it is there. A run that cannot
//   download it, and has no saved copy of that file, reports it and does not fail for it (see summary.mjs).
// A source is checked for freshness (status.mjs) when it is primary and has an `endpoint` and `max_age_days`.
// date_field: the field of Treasury's API that dates a row, when it is not `record_date`. Table OFS-2 of the
//   Treasury Bulletin dates each row by the issue it was published in (record_date) and by the quarter it is
//   about (end_of_month); the quarter is what a request for a row, and the freshness check, go by.

export const API = 'https://api.fiscaldata.treasury.gov/services/api/fiscal_service';
export const FRED = 'https://fred.stlouisfed.org/graph/fredgraph.csv';

const TREASURY = 'U.S. Department of the Treasury, Bureau of the Fiscal Service';
const STL = 'Federal Reserve Bank of St. Louis (FRED)';
const MTS_PAGE = 'https://fiscaldata.treasury.gov/datasets/monthly-treasury-statement/';

export const SOURCES = {
  mts_table_9: {
    role: 'primary',
    title: 'Monthly Treasury Statement, Table 9',
    subtitle: 'Summary of Receipts by Source, and Outlays by Function of the U.S. Government',
    publisher: TREASURY,
    endpoint: '/v1/accounting/mts/mts_table_9',
    dataset_page: MTS_PAGE,
    cadence: 'monthly',
    max_age_days: 75,
    used_for: 'Money in by type of tax, money out by purpose, and both totals.',
    by_line: true,
    per_statement: true,
  },
  mts_table_5: {
    role: 'primary',
    title: 'Monthly Treasury Statement, Table 5',
    subtitle: 'Outlays of the U.S. Government',
    publisher: TREASURY,
    endpoint: '/v1/accounting/mts/mts_table_5',
    dataset_page: MTS_PAGE,
    cadence: 'monthly',
    max_age_days: 75,
    used_for: 'Spending by agency and bureau, and the surplus or deficit.',
    by_line: true,
    per_statement: true,
  },
  mts_table_6: {
    role: 'primary',
    title: 'Monthly Treasury Statement, Table 6',
    subtitle: 'Means of Financing the Deficit or Disposition of Surplus by the U.S. Government',
    publisher: TREASURY,
    endpoint: '/v1/accounting/mts/mts_table_6',
    dataset_page: MTS_PAGE,
    cadence: 'monthly',
    max_age_days: 75,
    used_for: 'Why the debt rose by more than the deficit: borrowing from the public as the budget measures it, and the federal lending, cash, and other items that make up the difference.',
    by_line: true,
    per_statement: true,
    optional: true,
  },
  mts_table_6d: {
    role: 'primary',
    title: 'Monthly Treasury Statement, Table 6, Schedule D',
    subtitle: 'Investments of Federal Government Accounts in Federal Securities',
    publisher: TREASURY,
    endpoint: '/v1/accounting/mts/mts_table_6d',
    dataset_page: MTS_PAGE,
    cadence: 'monthly',
    max_age_days: 75,
    used_for: 'Which government accounts hold the debt the government owes itself, such as the Social Security and military retirement trust funds.',
    by_line: true,
    per_statement: true,
    optional: true,
  },
  mts_table_8: {
    role: 'primary',
    title: 'Monthly Treasury Statement, Table 8',
    subtitle: 'Trust Fund Impact on Budget Results and Investment Holdings',
    publisher: TREASURY,
    endpoint: '/v1/accounting/mts/mts_table_8',
    dataset_page: MTS_PAGE,
    cadence: 'monthly',
    max_age_days: 75,
    used_for: 'What the Social Security and Medicare trust funds took in and paid out, and the Treasury securities they hold.',
    by_line: true,
    per_statement: true,
    optional: true,
  },
  debt_outstanding: {
    role: 'primary',
    title: 'Historical Debt Outstanding',
    subtitle: 'Total public debt at the end of each fiscal year',
    publisher: TREASURY,
    endpoint: '/v2/accounting/od/debt_outstanding',
    dataset_page: 'https://fiscaldata.treasury.gov/datasets/historical-debt-outstanding/',
    cadence: 'yearly',
    max_age_days: 430,
    used_for: 'National debt at the end of each completed fiscal year. Treasury dates the early figures the first day of the next fiscal year: 1 January through 1843, then 1 July through 1920.',
  },
  debt_to_penny: {
    role: 'primary',
    title: 'Debt to the Penny',
    subtitle: 'Total public debt outstanding, reported each business day',
    publisher: TREASURY,
    endpoint: '/v2/accounting/od/debt_to_penny',
    dataset_page: 'https://fiscaldata.treasury.gov/datasets/debt-to-the-penny/',
    cadence: 'daily',
    max_age_days: 7,
    used_for: 'The most recent national debt figure, for the fiscal year in progress.',
  },
  usaspending_states: {
    role: 'supplementary',
    title: 'USAspending.gov, spending by state',
    subtitle: 'Federal awards (contracts, grants, benefits, and other assistance) by the state where the money was used',
    publisher: 'U.S. Department of the Treasury, Bureau of the Fiscal Service (USAspending.gov)',
    url: 'https://api.usaspending.gov/api/v2/search/spending_by_geography/',
    dataset_page: 'https://www.usaspending.gov/search',
    cadence: 'daily',
    used_for: 'How much federal award money lands in each state. This measures awards (obligations), not total spending, so it does not add up to the budget totals.',
    per_statement: true,
  },
  usaspending_explorer: {
    role: 'supplementary',
    title: 'USAspending.gov, Spending Explorer',
    subtitle: 'Obligations by budget function, federal account, object class, and recipient',
    publisher: 'U.S. Department of the Treasury, Bureau of the Fiscal Service (USAspending.gov)',
    url: 'https://api.usaspending.gov/api/v2/spending/',
    dataset_page: 'https://www.usaspending.gov/explorer/budget_function',
    cadence: 'monthly',
    used_for: 'The detail beneath each spending purpose: its programs, what each program buys, and who received the money. These are obligations (money committed, counted gross), a different and larger measure than Treasury net outlays, so they do not add up to the budget totals.',
    per_statement: true,
  },
  usaspending_state_detail: {
    role: 'supplementary',
    title: 'USAspending.gov, awards within each state',
    subtitle: 'Federal awards by county, by assistance program, and for contracts by agency and recipient',
    publisher: 'U.S. Department of the Treasury, Bureau of the Fiscal Service (USAspending.gov)',
    url: 'https://api.usaspending.gov/api/v2/search/',
    dataset_page: 'https://www.usaspending.gov/search',
    cadence: 'daily',
    used_for: 'What the federal award money in each state was for, and how much went to each county. Awards (obligations) by the place the money was used; not Treasury outlays.',
    per_statement: true,
  },
  census_state_finances: {
    role: 'supplementary',
    title: 'Annual Survey of State Government Finances, Table 1',
    subtitle: 'Each state government\'s own revenue, spending, debt, and holdings',
    publisher: 'U.S. Census Bureau',
    url: 'https://www2.census.gov/programs-surveys/state/tables/',
    dataset_page: 'https://www.census.gov/programs-surveys/state.html',
    cadence: 'yearly, about two years after the fiscal year',
    used_for: 'Each state government\'s own budget: where its money comes from and what it spends it on. Covers the state government only, not its cities, counties, or school districts.',
    per_statement: true,
  },
  mts_table_1: {
    role: 'validation',
    title: 'Monthly Treasury Statement, Table 1',
    subtitle: 'Summary of Receipts, Outlays, and the Deficit/Surplus of the U.S. Government',
    publisher: TREASURY,
    endpoint: '/v1/accounting/mts/mts_table_1',
    dataset_page: MTS_PAGE,
    cadence: 'monthly',
    used_for: 'Cross-checks the totals, and supplies the latest revised totals for a finished year.',
    by_line: true,
    per_statement: true,
  },
  debt_to_penny_fy_end: {
    role: 'primary',
    title: 'Debt to the Penny, fiscal year-end days',
    subtitle: 'Total public debt outstanding on the last day of each fiscal year, and how much of it is held by the public and by government accounts',
    publisher: TREASURY,
    endpoint: '/v2/accounting/od/debt_to_penny',
    dataset_page: 'https://fiscaldata.treasury.gov/datasets/debt-to-the-penny/',
    cadence: 'yearly',
    used_for: 'How the debt at the end of each fiscal year splits between lenders outside the government and the government\'s own accounts, and a cross-check of the year-end debt against a second Treasury dataset.',
    optional: true,
  },
  avg_interest_rates: {
    role: 'primary',
    title: 'Average Interest Rates on U.S. Treasury Securities',
    subtitle: 'The average interest rate on the debt at the end of each month, by type of security',
    publisher: TREASURY,
    endpoint: '/v2/accounting/od/avg_interest_rates',
    dataset_page: 'https://fiscaldata.treasury.gov/datasets/average-interest-rates-treasury-securities/',
    cadence: 'monthly',
    max_age_days: 75,
    used_for: 'Why interest on the debt rose: the average rate the government pays on what it owes, at the end of every month since January 2001. Treasury\'s averages leave out Treasury Inflation-Protected Securities and Floating Rate Notes.',
    optional: true,
  },
  ofs2_ownership: {
    role: 'primary',
    title: 'Treasury Bulletin, Table OFS-2',
    subtitle: 'Estimated Ownership of U.S. Treasury Securities, at the end of each quarter, in billions of dollars',
    publisher: TREASURY,
    endpoint: '/v1/accounting/tb/ofs2_estimated_ownership_treasury_securities',
    dataset_page: 'https://fiscaldata.treasury.gov/datasets/treasury-bulletin/',
    cadence: 'quarterly',
    max_age_days: 200,
    date_field: 'end_of_month',
    used_for: 'Who holds the debt owed outside the government (foreign investors, mutual funds, banks, pension funds and others), as Treasury estimates it each quarter; and, with Debt to the Penny, what the Federal Reserve held at each fiscal year-end.',
    optional: true,
  },
  interest_expense: {
    role: 'validation',
    title: 'Interest Expense on the Public Debt Outstanding',
    subtitle: 'Interest on Treasury securities by type of security, for the month and the fiscal year so far',
    publisher: TREASURY,
    endpoint: '/v2/accounting/od/interest_expense',
    dataset_page: 'https://fiscaldata.treasury.gov/datasets/interest-expense-debt-outstanding/',
    cadence: 'monthly',
    used_for: 'Cross-checks the interest on Treasury securities that Table 5 of the Monthly Treasury Statement gives, for public issues and for the securities held by government accounts.',
    by_line: true,
    per_statement: true,
    optional: true,
  },
  fred_FYFR: fred('FYFR', 'Federal Receipts', 'Cross-checks total money in for each finished fiscal year.'),
  fred_FYONET: fred('FYONET', 'Federal Net Outlays', 'Cross-checks total money out for each finished fiscal year.'),
  fred_FYFSD: fred('FYFSD', 'Federal Surplus or Deficit [-]', 'Cross-checks the surplus or deficit for each finished fiscal year.'),
  fred_GFDEBTN: fred('GFDEBTN', 'Federal Debt: Total Public Debt', 'Cross-checks the year-end national debt.'),
  // Context: what amounts can be converted with (perspective.mjs). Each is saved as published, and none is added to a total.
  bea_nipa: {
    role: 'context',
    title: 'Gross domestic product, quarterly (BEA, NIPA Table 1.1.5, series A191RC)',
    subtitle: 'Gross domestic product in current dollars, seasonally adjusted at annual rates, in millions of dollars',
    publisher: 'U.S. Bureau of Economic Analysis',
    url: 'https://apps.bea.gov/national/Release/TXT/NipaDataQ.txt',
    dataset_page: 'https://www.bea.gov/data/gdp/gross-domestic-product',
    cadence: 'quarterly, each quarter revised in the following months and in each September\'s annual update',
    used_for: 'The size of the economy in each fiscal year, the mean of its four quarters, so an amount can be given as a share of GDP. BEA\'s file holds every quarterly series of the national accounts; only A191RC is kept, one saved file per release.',
    per_statement: true,
    versioned: 'release',
    optional: true,
  },
  fred_CPIAUCNS: fred('CPIAUCNS', 'Consumer Price Index for All Urban Consumers: All Items in U.S. City Average', 'The price index an amount is converted to the dollars of one year with: CPI-U, not seasonally adjusted (BLS series CUUR0000SA0), which is never revised. A fiscal year\'s index is the mean of its published months.', { role: 'context', unit: 'index 1982-1984=100, not seasonally adjusted', cadence: 'monthly', optional: true }),
  bls_cpi: {
    role: 'validation',
    title: 'BLS Public Data API, CPI-U (series CUUR0000SA0)',
    subtitle: 'Consumer Price Index for All Urban Consumers, all items, U.S. city average, not seasonally adjusted, by month',
    publisher: 'U.S. Bureau of Labor Statistics',
    url: 'https://api.bls.gov/publicAPI/v1/timeseries/data/',
    dataset_page: 'https://data.bls.gov/timeseries/CUUR0000SA0',
    cadence: 'monthly; the current decade is asked for on every run',
    used_for: 'Cross-checks every month of FRED\'s copy of CPI-U against the Bureau of Labor Statistics, which publishes it. One saved file per decade.',
    per_statement: true,
    versioned: 'decade',
    optional: true,
  },
  // OMB: one edition of the President's budget, pinned in OMB_EDITION below and moved by a person (see CONTRIBUTING).
  // A second compilation of the budget, made from the same agency reports as Treasury's statements: not independent of
  // Treasury's books. Each saved file is that edition's workbook as read (omb.mjs), one file per table or database file.
  omb_historical_tables: {
    role: 'primary',
    title: 'OMB Historical Tables',
    subtitle: 'Budget of the U.S. Government, Historical Tables: receipts, outlays, surpluses or deficits, debt and GDP by fiscal year, mostly in millions of dollars',
    publisher: 'Office of Management and Budget (the copy the Government Publishing Office keeps on govinfo.gov)',
    url: 'https://www.govinfo.gov/app/collection/budget',
    dataset_page: 'https://www.whitehouse.gov/omb/information-resources/budget/historical-tables/',
    cadence: 'yearly, with the President\'s budget. OpenGov reads one edition, set in OMB_EDITION and moved by a person; each run only reports a newer one',
    used_for: 'The gap between money in and money out for every fiscal year from 1940 to 2014, spending by purpose and receipts by source for those years, the debt owed outside the government and GDP before 1948; and a second compilation that Treasury\'s figures from 2015 are checked against. Also the President\'s request and OMB\'s estimate for the year in progress (request.json), a proposal and not money spent. OMB restates past years to today\'s categories in each edition.',
    per_statement: true,
    versioned: 'edition',
    optional: true,
  },
  omb_budget_database: {
    role: 'primary',
    title: 'OMB Public Budget Database',
    subtitle: 'Outlays, budget authority and receipts by account and fiscal year, in thousands of dollars',
    publisher: 'Office of Management and Budget',
    url: 'https://www.whitehouse.gov/omb/information-resources/budget/supplemental-materials/',
    dataset_page: 'https://www.whitehouse.gov/omb/information-resources/budget/supplemental-materials/',
    cadence: 'yearly, with the President\'s budget; the same pinned edition as the Historical Tables',
    used_for: 'The accounts behind OMB\'s totals: net outlays and budget authority by account beneath each spending purpose, for 2015 to OMB\'s last actual year (accounts/<fy>.json); checks that OMB\'s tables add up to its own accounts; and the receipts and outlays of the budget entities that do not bank with Treasury, which are added to Treasury\'s totals before the two compilations are compared.',
    per_statement: true,
    versioned: 'edition',
    optional: true,
  },
  census_population: {
    role: 'context',
    title: 'Population estimates (Census Bureau)',
    subtitle: 'The resident population of the nation and each state on 1 July, from the Population Estimates Program',
    publisher: 'U.S. Census Bureau',
    url: 'https://www2.census.gov/programs-surveys/popest/',
    dataset_page: 'https://www.census.gov/programs-surveys/popest.html',
    cadence: 'yearly: each vintage, published about a month after the year ends, revises every year back to the last census',
    used_for: 'The population an amount is divided by for a per-person figure: the nation\'s, and each state\'s on the state map, on 1 July of the fiscal year. Three earlier files are pinned (1900 to 1999, 2000 to 2010, and the 2020 vintage of 2010 to 2020), and every vintage since 2020 is kept.',
    per_statement: true,
    versioned: 'vintage',
    optional: true,
  },
  // CBO: its ten-year baseline, the vintages in CBO_VINTAGES read at the commit CBO_COMMIT of its open data repository on
  // GitHub, both moved by a person (see CONTRIBUTING). A forecast, kept apart from every published amount; its first year is
  // CBO's figure for the year just ended, which is checked against Treasury's (validate.mjs, cboChecks).
  cbo_baseline: {
    role: 'projection',
    title: 'CBO 10-Year Budget Projections',
    subtitle: 'The Congressional Budget Office\'s baseline: revenues, outlays, the deficit, net interest and debt held by the public for the year just ended and the ten years after it, in billions of dollars and as shares of GDP',
    publisher: 'Congressional Budget Office (its open data repository, US-CBO/cbo-data on GitHub; CBO calls cbo.gov the canonical copy)',
    url: 'https://github.com/US-CBO/cbo-data',
    dataset_page: 'https://www.cbo.gov/publication/51118',
    cadence: 'one baseline or more a year. OpenGov reads the vintages set in CBO_VINTAGES, at the commit set in CBO_COMMIT, both moved by a person; each run only reports a newer vintage',
    used_for: 'Where the budget is heading if today\'s laws do not change: CBO\'s projected receipts, outlays, deficit, interest on the debt and debt held by the public, drawn dashed after the newest finished year and never in a total; and how past projections compared with what Treasury later reported. A projection, not money spent. Each vintage\'s first year, an actual year, is checked against Treasury\'s totals.',
    per_statement: true,
    versioned: 'vintage',
    optional: true,
  },
};

/**
 * The vintages of CBO's ten-year baseline that OpenGov reads, oldest first: the month each was published. The last is the
 * newest, the one drawn. Each is read at CBO_COMMIT, the commit of US-CBO/cbo-data's main branch on the day this was set
 * (4 December 2026), so a saved number changes only when a person moves it: CBO corrects its files in place (version
 * 0.3.0 of 30 November 2026 did). A person adds a vintage and moves the commit in one pull request (see CONTRIBUTING); a
 * run only reports a newer vintage in CBO's catalog. The earlier vintages stay, for how their projections compared.
 */
export const CBO_VINTAGES = ['2024-06', '2025-01', '2026-02'];
export const CBO_COMMIT = 'c22d416f24055a05cbdf0b49dde4b99f66be66e2';
/** Where a vintage of CBO's ten-year baseline is, at a commit of its repository. */
export const cboUrl = (vintage, commit = CBO_COMMIT) => `https://raw.githubusercontent.com/US-CBO/cbo-data/${commit}/data/budget/ten_year_budget/annual_fy_${vintage}.csv`;
/** CBO's catalog of its datasets and their vintages, on its main branch: what the probe for a newer vintage reads. */
export const CBO_CATALOG = 'https://raw.githubusercontent.com/US-CBO/cbo-data/main/catalog.json';

/**
 * The edition of OMB's Historical Tables and Public Budget Database that OpenGov reads: the Budget for this fiscal year.
 * It is moved only by a person, in its own pull request (see CONTRIBUTING): an edition can restate past years, so a move
 * can change OMB's amounts and reopen each check recorded against an amount that changed. A run only reports a newer one.
 */
export const OMB_EDITION = 2027;

/**
 * Where each pinned edition's files are. GovInfo (the Government Publishing Office) keeps each table as a workbook of its
 * own, numbered by its place in the volume, not by the table's number; each was opened and its title cell read on
 * 2 December 2026 (1.1 is TAB-2-1, 10.1 is TAB-11-1). The Public Budget Database is on whitehouse.gov only.
 */
const govinfo = (edition, n) => `https://www.govinfo.gov/content/pkg/BUDGET-${edition}-TAB/xls/BUDGET-${edition}-TAB-${n}.xlsx`;
export const OMB_FILES = {
  2027: {
    title: 'Budget of the U.S. Government, Fiscal Year 2027',
    released: '2026-04-03',
    tables: {
      '1.1': govinfo(2027, '2-1'),
      '1.2': govinfo(2027, '2-2'),
      '2.1': govinfo(2027, '3-1'),
      '2.5': govinfo(2027, '3-5'),
      '3.1': govinfo(2027, '4-1'),
      '3.2': govinfo(2027, '4-2'),
      '5.1': govinfo(2027, '6-1'),
      '7.1': govinfo(2027, '8-1'),
      '10.1': govinfo(2027, '11-1'),
    },
    database: {
      outlays: 'https://www.whitehouse.gov/wp-content/uploads/2026/04/outlays_fy2027.xlsx',
      budauth: 'https://www.whitehouse.gov/wp-content/uploads/2026/04/budauth_fy2027.xlsx',
      receipts: 'https://www.whitehouse.gov/wp-content/uploads/2026/04/receipts_fy2027.xlsx',
    },
  },
};

function fred(series, title, used_for, { role = 'validation', unit = 'in millions of dollars', cadence = series === 'GFDEBTN' ? 'quarterly' : 'yearly', optional } = {}) {
  return {
    role,
    title: `FRED series ${series}`,
    subtitle: `${title}, ${unit}`,
    publisher: STL,
    series,
    url: `${FRED}?id=${series}`,
    dataset_page: `https://fred.stlouisfed.org/series/${series}`,
    cadence,
    used_for,
    ...(optional ? { optional } : {}),
  };
}

/** A source the site shows figures from (primary or supplementary), as opposed to one used only to cross-check. */
export const isShown = (src) => SOURCES[src].role !== 'validation';

/**
 * The 50 states and the District of Columbia: the places the site has a page for. Each has the two-digit
 * FIPS code its counties' codes begin with. USAspending also reports five territories, which are kept
 * when they come but are not required. The order is the order the per-state lists are downloaded and saved in.
 */
export const STATE_FIPS = {
  AL: '01', AK: '02', AZ: '04', AR: '05', CA: '06', CO: '08', CT: '09', DE: '10', DC: '11', FL: '12', GA: '13', HI: '15', ID: '16',
  IL: '17', IN: '18', IA: '19', KS: '20', KY: '21', LA: '22', ME: '23', MD: '24', MA: '25', MI: '26', MN: '27', MS: '28', MO: '29',
  MT: '30', NE: '31', NV: '32', NH: '33', NJ: '34', NM: '35', NY: '36', NC: '37', ND: '38', OH: '39', OK: '40', OR: '41', PA: '42',
  RI: '44', SC: '45', SD: '46', TN: '47', TX: '48', UT: '49', VT: '50', VA: '51', WA: '53', WV: '54', WI: '55', WY: '56',
};
export const STATES = Object.keys(STATE_FIPS);

// data/raw/manifest.json keeps three times for each saved file. Each is the time at which a run started
// (a run that downloads a year of USAspending detail can take a while).
//   changed_at     when the file last changed in any way.
//   downloaded_at  when the figures now in the file were downloaded: the last download that returned
//                  something other than the copy saved before. A later download that returns the same
//                  figures does not move it, so it changes only when the data does. It is earlier than
//                  changed_at in one case: a recipient list USAspending had not returned was put into the
//                  file later, and that list carries its own time.
//   checked_at     when the saved copy was last set against its source: downloaded again in full, or,
//                  for an older year of USAspending detail, compared with it (see fetch.mjs). It moves on
//                  every run that reaches the source, whether or not anything changed.
// data/export/ and the site are given downloaded_at only, so the export does not change from one run to
// the next unless the data has.

/**
 * When the figures now in a saved file were downloaded, from its entry in data/raw/manifest.json.
 * An entry written before this was recorded has no `downloaded_at`; no list had been put into a file
 * later at that time, so it is when the file's contents last changed.
 */
export function downloadedAt(manifest, f) {
  return f.downloaded_at ?? f.changed_at ?? manifest.fetched_at;
}

/**
 * When a saved file was last set against its source, from its entry in data/raw/manifest.json.
 * An entry written before this was recorded for every file has it only for the USAspending detail (the
 * time of its download). Every other file was asked for on every run, so its time is the run's own
 * (`fetched_at`), unless that run reported it could not refresh the source, in which case all that is
 * known is when its contents last changed.
 */
export function checkedAt(manifest, f) {
  if (f.checked_at) return f.checked_at;
  return (manifest.problems ?? []).some((p) => p.source === f.source) ? f.changed_at : manifest.fetched_at;
}

/** Path, relative to the repository root, of the saved copy of a source. */
export function rawFile(src, date) {
  if (SOURCES[src].per_statement) return `data/raw/${src}/${date}.json`;
  return `data/raw/${src}.json`;
}

/**
 * A live Treasury API URL for the rows of one source dated `date` (by its `date_field`, record_date unless it
 * says otherwise), narrowed by `filters` ("field:eq:value", the value as published), with `fields` after the
 * date. Treasury's API adds up the rows that share every field asked for, so `fields` must name what tells the
 * rows apart.
 */
export function apiRequest(src, date, { filters = [], fields = [], size = 1 } = {}) {
  const s = SOURCES[src];
  const day = s.date_field ?? 'record_date';
  const filter = [`${day}:eq:${date}`, ...filters].map((f) => f.replace(/ /g, '%20')).join(',');
  return `${API}${s.endpoint}?filter=${filter}&fields=${[day, ...fields].join(',')}&page[size]=${Math.max(size, 1)}`;
}

/**
 * A live Treasury API URL that returns exactly the rows a figure was built from,
 * so anyone can check the number without trusting OpenGov.
 */
export function verifyUrl(fig) {
  const s = SOURCES[fig.src];
  const filters = [];
  const fields = [];
  if (s.by_line) {
    const lines = fig.rows.map((r) => r[0]);
    filters.push(lines.length === 1 ? `src_line_nbr:eq:${lines[0]}` : `src_line_nbr:in:(${lines.join(',')})`);
    fields.push('src_line_nbr', 'classification_desc');
  }
  fields.push(fig.field);
  return apiRequest(fig.src, fig.date, { filters, fields, size: fig.rows.length });
}

// Money is carried as whole cents in a BigInt from the published text to the database. The digits are
// read as an integer and never pass through a floating-point number, so the stored amount is exact at
// any size. Dollars as a JavaScript number are made only for the JSON export and the site, which also
// carry each row's published text.

/** "1051753969311.11" -> whole cents (BigInt). Blank or "null" -> null. Anything else is an error. */
export function toCents(str) {
  if (str === null || str === undefined || str === 'null' || str === '') return null;
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(str).trim());
  if (!m) throw new Error(`Not a money amount: ${str}`);
  const cents = BigInt(m[2] + (m[3] ?? '').padEnd(2, '0'));
  return m[1] ? -cents : cents;
}

/**
 * A decimal number published in units of 10^zeros dollars -> whole cents (BigInt): FRED publishes
 * millions (zeros = 6), the Census Bureau thousands (zeros = 3). Worked on the digits, so it is exact.
 * Digits smaller than a cent are rounded, half away from zero.
 */
export function unitsToCents(text, zeros = 0) {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(text).trim());
  if (!m) throw new Error(`Not a number: ${text}`);
  const frac = (m[3] ?? '').padEnd(zeros + 3, '0');
  const cents = BigInt(m[2] + frac.slice(0, zeros + 2)) + (frac[zeros + 2] >= '5' ? 1n : 0n);
  return m[1] ? -cents : cents;
}

/**
 * A JSON number -> whole cents (BigInt), or null. USAspending publishes amounts as numbers, not text;
 * the number's shortest decimal form is what it published, and that is what is converted.
 */
export function numberToCents(v) {
  if (v === null || v === undefined) return null;
  const text = String(v);
  return unitsToCents(text.includes('e') ? v.toFixed(20) : text);
}

/** Whole cents -> "-1234.56". */
export function centsText(cents) {
  const digits = (cents < 0n ? -cents : cents).toString().padStart(3, '0');
  return `${cents < 0n ? '-' : ''}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

/** Whole cents -> dollars as a JavaScript number: the nearest one to the exact amount. null stays null. */
export const toDollars = (cents) => (cents === null ? null : Number(centsText(cents)));

/**
 * Attach exact amounts, in whole cents (BigInt), to a figure or a check as `obj.cents`.
 * The property is not enumerable, so JSON.stringify and object spread leave it out: the export
 * publishes dollars and the rows' own text, and the database stores these integers.
 */
export const withCents = (obj, cents) => Object.defineProperty(obj, 'cents', { value: cents });
