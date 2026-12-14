// Every dataset OpenGov reads, and how to trace a figure back to it.
//
// role "primary":    figures are built from it.
// role "validation": only used to cross-check the primary data.
// role "supplementary": published alongside the figures, measured differently, and labelled as such.
// role "context":    a denominator or a price index (GDP, CPI-U, population) that amounts are converted with on
//                    request; never added to a total, and every converted amount says what it was converted with.
// role "projection": a forecast, shown apart from every published amount (CBO's baseline).
// role "series":     shown as its own line on the Charts tab, as published; never added to a total, used to convert, or
//                    used to cross-check, with one exception the spec names: two of the Federal Reserve Board's series
//                    (fed_ddp: H.15's Treasury yields, H.4.1's Treasury holdings) are what two cross-checks set Treasury's
//                    figures against. Every such source is optional.
// role "reference":  who held office and when (presidents and their terms, the Senate's and the House's majorities), drawn
//                    beside a chart on the Charts tab; never added to a total, used to convert, or checked against a figure.
//                    Read from the House Historian's, the Senate Historical Office's and the National Archives' pages (see
//                    terms.mjs): the rows each page prints are saved, never its HTML. Every such source is optional, and a
//                    refused or unanswered page is reported and never fails the run: the saved rows stand. `reference` says
//                    when one is asked for: 'weekly' (when its saved copy was last checked more than 7 days before, and on the
//                    first run after a 3 January or an inauguration day since; not in a run that downloads a year of USAspending
//                    detail), or 'once' (only when it is not saved). GPO's 2000
//                    Congressional Directory, which cross-checks the House Historian's dates, is read the same way, with the
//                    role "validation".
//
// per_statement: true means one saved file per key, data/raw/<id>/<key>.json: a statement's date, a fiscal year, or,
//   for the sources saved per release or edition, its key: BEA's release date, a Census vintage or pinned file, a
//   decade of BLS months, a calendar year of Treasury's yield curves, an OMB edition and its table or database file
//   (2027-3.1, 2027-outlays), a CBO baseline's vintage (2026-02). `versioned` names what the key is for those. A new release is a new file, held to the newest one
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

const TREASURY = 'U.S. Department of the Treasury, Bureau of the Fiscal Service';
const MTS_PAGE = 'https://fiscaldata.treasury.gov/datasets/monthly-treasury-statement/';
// BEA's reference year: real GDP is in chained dollars of this year, and its implicit price deflator is 100 in it. BEA moves it at a
// comprehensive update (to 2017 in September 2023); a file with another is refused until this is moved (context-fetch.mjs).
const BEA_YEAR = 2017;
// Treasury's yield curves are published by its Office of Debt Management on home.treasury.gov, not by the Fiscal Service.
const YIELD_PUBLISHER = 'U.S. Department of the Treasury, Office of Debt Management';
const YIELDS_CSV = 'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv';
const YIELDS_PAGE = 'https://home.treasury.gov/policy-issues/financing-the-government/interest-rate-statistics';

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
    used_for: 'Why the debt rose by more than the deficit. Borrowing from the public as the budget measures it, and the federal lending, cash and other items that make up the difference.',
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
    used_for: 'The detail beneath each spending purpose: its programs, what each program buys, and who received the money. These are obligations (money committed, counted gross), a different and larger measure than Treasury net outlays. They do not add up to the budget totals.',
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
    role: 'primary',
    title: 'Monthly Treasury Statement, Table 1',
    subtitle: 'Summary of Receipts, Outlays, and the Deficit/Surplus of the U.S. Government',
    publisher: TREASURY,
    endpoint: '/v1/accounting/mts/mts_table_1',
    dataset_page: MTS_PAGE,
    cadence: 'monthly',
    used_for: 'Money in, money out and the surplus or deficit, month by month on the Charts tab, each as its fiscal year\'s September statement prints it. On the Charts tab, the months of the year in progress are the newest statement\'s. Also the latest revised totals for a finished year, and a cross-check of the totals.',
    by_line: true,
    per_statement: true,
    optional: true,
  },
  debt_to_penny_fy_end: {
    role: 'primary',
    title: 'Debt to the Penny, fiscal year-end days',
    subtitle: 'Total public debt outstanding on the last day of each fiscal year, and how much of it is held by the public and by government accounts',
    publisher: TREASURY,
    endpoint: '/v2/accounting/od/debt_to_penny',
    dataset_page: 'https://fiscaldata.treasury.gov/datasets/debt-to-the-penny/',
    cadence: 'yearly',
    used_for: 'How the debt at the end of each fiscal year splits between lenders outside the government and the government\'s own accounts. Also a cross-check of the year-end debt against a second Treasury dataset.',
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
    used_for: 'Who holds the debt owed outside the government (foreign investors, mutual funds, banks, pension funds and others), as Treasury estimates it each quarter. With Debt to the Penny, it gives what the Federal Reserve held at each fiscal year-end.',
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
    used_for: 'Cross-checks the interest on Treasury securities that Table 5 of the Monthly Treasury Statement gives, for public issues and for those government accounts hold.',
    by_line: true,
    per_statement: true,
    optional: true,
  },
  // Context: what amounts can be converted with (perspective.mjs). Each is saved as published, and none is added to a total.
  // Each is read from its publisher: BEA, BLS and the Census Bureau. No source is a copy another site republishes.
  bea_nipa: {
    role: 'context',
    title: 'Gross domestic product, quarterly (BEA, NIPA Table 1.1.5, series A191RC)',
    subtitle: 'Gross domestic product in current dollars, seasonally adjusted at annual rates, in millions of dollars',
    publisher: 'U.S. Bureau of Economic Analysis',
    url: 'https://apps.bea.gov/national/Release/TXT/NipaDataQ.txt',
    dataset_page: 'https://www.bea.gov/data/gdp/gross-domestic-product',
    cadence: 'quarterly, each quarter revised in the following months and in each September\'s annual update',
    used_for: 'The size of the economy in each fiscal year, the mean of its four quarters, for an amount given as a share of GDP. BEA\'s file holds every quarterly series of the national accounts; only A191RC is kept here, one saved file per release. Three more series are read from the same download and saved apart, as bea_series.',
    per_statement: true,
    versioned: 'release',
    optional: true,
  },
  // BEA's chart series: read from the same file as GDP, in the same download, and saved apart, one file per release, so that
  // bea_nipa's saved files stay as they are (see fetch.mjs).
  bea_series: {
    role: 'series',
    title: 'BEA National Income and Product Accounts, quarterly series for the Charts tab',
    subtitle: `Real gross domestic product in chained ${BEA_YEAR} dollars (series A191RX, Table 1.1.6), its percent change from the quarter before at an annual rate (A191RL, Table 1.1.1), and the implicit price deflator for GDP (${BEA_YEAR}=100, A191RD, Table 1.1.9), seasonally adjusted, by quarter`,
    publisher: 'U.S. Bureau of Economic Analysis',
    url: 'https://apps.bea.gov/national/Release/TXT/NipaDataQ.txt',
    dataset_page: 'https://www.bea.gov/data/gdp/gross-domestic-product',
    cadence: 'quarterly, each quarter revised in the following months and in each September\'s annual update. Read from the same file as GDP, asked for only if it has changed (If-Modified-Since)',
    used_for: 'Lines of their own on the Charts tab, as BEA publishes them; never added to a total, used to convert, or used to cross-check. One saved file per release.',
    // The series kept, by BEA's code, each with the unit its values are published in.
    series_units: { A191RX: 'millions', A191RL: 'percent', A191RD: 'index' },
    reference_year: BEA_YEAR,
    per_statement: true,
    versioned: 'release',
    optional: true,
  },
  // BLS: one request a decade (version 1 of its API, no key) carries CPI-U and the chart series, and its answer is split into
  // the two sources below, one saved file per decade each (see fetch.mjs).
  bls_cpi: {
    role: 'context',
    title: 'BLS Public Data API, CPI-U (series CUUR0000SA0)',
    subtitle: 'Consumer Price Index for All Urban Consumers, all items, U.S. city average, not seasonally adjusted, by month',
    publisher: 'U.S. Bureau of Labor Statistics',
    url: 'https://api.bls.gov/publicAPI/v1/timeseries/data/',
    dataset_page: 'https://data.bls.gov/timeseries/CUUR0000SA0',
    cadence: 'monthly; the current decade is asked for on every run, and the decade before while BLS marks a month of it preliminary. Each earlier decade from the 1930s is asked for once, two a run, until every one is saved',
    used_for: 'The price index an amount is converted to the dollars of one year with: CPI-U, not seasonally adjusted, which BLS does not revise once published. A fiscal year\'s index is the mean of its published months. Also the CPI-U line on the Charts tab. One saved file per decade.',
    per_statement: true,
    versioned: 'decade',
    optional: true,
  },
  bls_series: {
    role: 'series',
    title: 'BLS Public Data API, monthly series for the Charts tab',
    subtitle: 'Consumer prices seasonally adjusted (all items, without food and energy, medical care), the unemployment rate, labor force participation, employment of people aged 25 to 54, jobs on payrolls and in the federal government, job openings, and average hourly earnings, by month',
    publisher: 'U.S. Bureau of Labor Statistics',
    url: 'https://api.bls.gov/publicAPI/v1/timeseries/data/',
    dataset_page: 'https://www.bls.gov/data/',
    cadence: 'monthly; asked for in the same request as CPI-U, on the same schedule. The current decade is asked for on every run, and the decade before while BLS marks a month of it preliminary. Each earlier decade from the 1930s is asked for once, two a run, until every one is saved',
    used_for: 'Lines of their own on the Charts tab, as BLS publishes them; never added to a total, used to convert, or used to cross-check. One saved file per decade.',
    // The series asked for, by BLS's id, each with the unit its values are published in.
    series_units: {
      CUSR0000SA0: 'index', CUSR0000SA0L1E: 'index', CUSR0000SAM: 'index',
      LNS14000000: 'percent', LNS11300000: 'percent', LNS12300060: 'percent',
      CES0000000001: 'thousands', CES9091000001: 'thousands', JTS000000000000000JOL: 'thousands',
      CES0500000003: 'dollars',
    },
    per_statement: true,
    versioned: 'decade',
    optional: true,
  },
  // Treasury's daily par yield curves, nominal and real: one CSV per curve and calendar year on home.treasury.gov, read by
  // its columns' names (see yields.mjs). `curve` is the CSV's type, `tenors` the columns kept, exactly as Treasury heads them,
  // and `first_year` the first year asked for. The current year is asked for on every run, the year before too in January,
  // and each earlier year once (see fetch.mjs).
  ust_yields: {
    role: 'series',
    title: 'Daily Treasury Par Yield Curve Rates',
    subtitle: 'The yields on Treasury securities at fixed maturities, read each business day from the par yield curve Treasury fits to bid prices of its most recently auctioned securities, in percent; the 3-month, 2-year and 10-year yields are kept',
    publisher: YIELD_PUBLISHER,
    url: YIELDS_CSV,
    dataset_page: YIELDS_PAGE,
    cadence: 'each business day, one file per calendar year. The current year is asked for on every run, the year before too through January, and each earlier year from 1990 once',
    used_for: 'Lines of their own on the Charts tab, as Treasury publishes them; never added to a total, used to convert, or used to cross-check. Also the 10-year yield minus the 2-year, calculated by OpenGov. One saved file per calendar year.',
    curve: 'daily_treasury_yield_curve',
    tenors: ['3 Mo', '2 Yr', '10 Yr'],
    first_year: 1990,
    per_statement: true,
    versioned: 'year',
    optional: true,
  },
  ust_real_yields: {
    role: 'series',
    title: 'Daily Treasury Par Real Yield Curve Rates',
    subtitle: 'The real yields on Treasury Inflation-Protected Securities (TIPS) at fixed maturities, read each business day from the par real yield curve Treasury fits to bid prices of its most recently auctioned TIPS, in percent; the 10-year yield is kept',
    publisher: YIELD_PUBLISHER,
    url: YIELDS_CSV,
    dataset_page: YIELDS_PAGE,
    cadence: 'each business day, one file per calendar year. The current year is asked for on every run, the year before too through January, and each earlier year from 2003 once',
    used_for: 'A line of its own on the Charts tab, as Treasury publishes it; never added to a total, used to convert, or used to cross-check. Also the 10-year breakeven inflation rate (the 10-year yield minus this one), calculated by OpenGov. One saved file per calendar year.',
    curve: 'daily_treasury_real_yield_curve',
    tenors: ['10 YR'],
    first_year: 2003,
    per_statement: true,
    versioned: 'year',
    optional: true,
  },
  // BEA's monthly chart series: from NipaDataM.txt, BEA's file of every monthly series of the national accounts, asked for only
  // if it has changed (If-Modified-Since), read as it arrives, and saved one file per release, like bea_series (see fetch.mjs).
  bea_series_monthly: {
    role: 'series',
    title: 'BEA National Income and Product Accounts, monthly series for the Charts tab',
    subtitle: `The price index for personal consumption expenditures (${BEA_YEAR}=100, series DPCERG, Table 2.8.4), the same without food and energy (DPCCRG), the personal saving rate (A072RC, percent of disposable personal income, Table 2.6) and real disposable personal income per person (A229RX, chained ${BEA_YEAR} dollars at an annual rate, Table 2.6), seasonally adjusted, by month`,
    publisher: 'U.S. Bureau of Economic Analysis',
    url: 'https://apps.bea.gov/national/Release/TXT/NipaDataM.txt',
    dataset_page: 'https://www.bea.gov/data/income-saving/personal-income',
    cadence: 'monthly, with BEA\'s Personal Income and Outlays release; each month revised in the following months and in each September\'s annual update. BEA\'s file is asked for only if it has changed (If-Modified-Since), and in full while no release of it is saved. It is not asked for in a run in which BEA did not answer for its quarterly file',
    used_for: 'Lines of their own on the Charts tab, as BEA publishes them; never added to a total, used to convert, or used to cross-check. One saved file per release.',
    // The series kept, by BEA's code, each with the unit its values are published in.
    series_units: { DPCERG: 'index', DPCCRG: 'index', A072RC: 'percent', A229RX: 'dollars' },
    reference_year: BEA_YEAR,
    per_statement: true,
    versioned: 'release',
    optional: true,
  },
  // The Federal Reserve Board's series (FED_DDP below): each release's XML (SDMX) data file, from its statistical release page,
  // asked for only if it has changed (If-Modified-Since). Only the series pinned in FED_DDP are kept: a release's series in one saved
  // file of the release, but a daily series (H.15's three Treasury yields, H.10's dollar index) in one saved file per calendar year
  // (fedFiles in fed-ddp.mjs).
  fed_ddp: {
    role: 'series',
    title: 'Federal Reserve Board statistical releases, series for the Charts tab',
    subtitle: 'The Board\'s own XML data file of each release (H.15 Selected Interest Rates, H.4.1 Factors Affecting Reserve Balances, H.6 Money Stock Measures, G.17 Industrial Production, G.19 Consumer Credit, Z.1 Financial Accounts of the United States, H.10 Foreign Exchange Rates, Household Debt Service Ratios), from which only the series pinned in FED_DDP are kept, each as published',
    publisher: 'Board of Governors of the Federal Reserve System',
    url: 'https://www.federalreserve.gov/data.htm',
    dataset_page: 'https://www.federalreserve.gov/data.htm',
    cadence: 'as the Board publishes them: H.15 each business day, H.4.1 and H.10 weekly, H.6, G.17 and G.19 monthly, Z.1 and the debt service ratios quarterly. Each release\'s file is asked for on every run, only if it has changed (If-Modified-Since)',
    used_for: 'Lines of their own on the Charts tab, as the Board publishes them; never added to a total or used to convert. H.15\'s Treasury constant maturity yields are kept only to cross-check Treasury\'s own yield curve. H.4.1\'s Treasury securities held outright also cross-check the Federal Reserve\'s holdings OpenGov calculates. A release\'s series are saved in one file of the release. A daily series (H.15\'s three Treasury yields, H.10\'s dollar index) is saved in one file per calendar year.',
    per_statement: true,
    optional: true,
  },
  // Treasury's cash: the Daily Treasury Statement's operating cash balance, one file per calendar year (see dts.mjs).
  dts_cash: {
    role: 'series',
    title: 'Daily Treasury Statement, Operating Cash Balance',
    subtitle: 'The balances of Treasury\'s accounts at the opening and close of each business day, in millions of dollars (Table I)',
    publisher: TREASURY,
    endpoint: '/v1/accounting/dts/operating_cash_balance',
    dataset_page: 'https://fiscaldata.treasury.gov/datasets/daily-treasury-statement/',
    cadence: 'each business day, one file per calendar year. The current year is asked for on every run, the year before too through January, and each earlier year from 2005 once',
    used_for: 'A line of its own on the Charts tab: Treasury\'s cash in the Treasury General Account at the Federal Reserve, at each business day\'s close. On the Charts tab it is as the statement gives it; never added to a total, used to convert, or used to cross-check. One saved file per calendar year.',
    first_year: 2005,
    per_statement: true,
    versioned: 'year',
    optional: true,
  },
  // The Census Bureau's economic indicators (CENSUS_INDICATORS below): the data set of each release that its Time Series / Trend
  // Charts tool offers for download, one zip a release, of which only the series pinned are kept (census-indicators.mjs).
  census_indicators: {
    role: 'series',
    title: 'Census Bureau economic indicators, series for the Charts tab',
    subtitle: 'The data set of each release offered by the Census Bureau\'s Time Series / Trend Charts tool (Advance Monthly Sales for Retail and Food Services, New Residential Construction, Housing Vacancies and Homeownership, U.S. International Trade in Goods and Services), from which only the series pinned in CENSUS_INDICATORS are kept, each as published',
    publisher: 'U.S. Census Bureau',
    url: 'https://www.census.gov/econ_datasets/',
    dataset_page: 'https://www.census.gov/econ/currentdata/',
    cadence: 'as the Census Bureau publishes each release: retail sales, housing starts and the trade balance monthly, homeownership quarterly. Each release\'s data set is asked for whole on every run. It is small, and the Bureau\'s server dates it by when its cache last fetched it, not by when it changed',
    used_for: 'Lines of their own on the Charts tab, as the Census Bureau publishes them; never added to a total, used to convert or to cross-check. The trade balance is published with BEA, which compiles its services. One saved file per release.',
    per_statement: true,
    optional: true,
  },
  // The Census Bureau's median household income: Table H-5 of its historical income tables, one workbook, saved whole (census-income.mjs).
  census_income: {
    role: 'series',
    title: 'Historical Income Tables: Households, Table H-5',
    subtitle: 'Median and Mean Household Income by Race and Hispanic Origin of Householder, from the Current Population Survey\'s Annual Social and Economic Supplement, in current dollars and in dollars of the newest year; the All Races block\'s median income is kept',
    publisher: 'U.S. Census Bureau',
    url: 'https://www2.census.gov/programs-surveys/cps/tables/time-series/historical-income-households/h05.xlsx',
    dataset_page: 'https://www.census.gov/data/tables/time-series/demo/income-poverty/historical-income-households.html',
    cadence: 'yearly, each September, when the Census Bureau adds the year before and may restate earlier years. The workbook is asked for on every run',
    used_for: 'A line of its own on the Charts tab: the median household income each year, in that year\'s dollars, as Table H-5 gives it. On the Charts tab it is never added to a total, used to convert, or used to cross-check.',
    optional: true,
  },
  // FHFA's house price index: its master file of every index it publishes, read as it arrives, of which only the national
  // purchase-only monthly index is kept (fhfa.mjs).
  fhfa_hpi: {
    role: 'series',
    title: 'FHFA House Price Index®, master file',
    subtitle: 'Every house price index the Federal Housing Finance Agency publishes, by kind, frequency and place, seasonally adjusted and not; the purchase-only index of the United States, monthly, is kept',
    publisher: 'Federal Housing Finance Agency',
    url: 'https://www.fhfa.gov/hpi/download/monthly/hpi_master.csv',
    dataset_page: 'https://www.fhfa.gov/data/hpi/datasets',
    cadence: 'monthly, with each month\'s release; the whole index is estimated again each time. The file (about 17 MB, with no date to ask whether it has changed) is read on every run, as it arrives',
    used_for: 'A line of its own on the Charts tab, as FHFA publishes it; never added to a total, used to convert, or used to cross-check.',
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
    used_for: 'The gap between money in and money out for every fiscal year from 1940 to 2014, with spending by purpose and receipts by source. Also the debt owed outside the government, and GDP before 1948. It is also a second compilation, which Treasury\'s figures from 2015 are checked against. Also the President\'s request and OMB\'s estimate for the year in progress (request.json), a proposal and not money spent. OMB restates past years to today\'s categories in each edition.',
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
    used_for: 'The accounts behind OMB\'s totals: net outlays and budget authority by account beneath each spending purpose, for 2015 to OMB\'s last actual year (accounts/<fy>.json). It also checks that OMB\'s tables add up to its own accounts. Also the receipts and outlays of the budget entities that do not bank with Treasury, added to Treasury\'s totals before the two compilations are compared.',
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
    used_for: 'The population on 1 July of the fiscal year that a per-person amount divides by: the nation\'s, and each state\'s on the state map. Three earlier files are pinned: 1900 to 1999, 2000 to 2010, and the 2020 vintage of 2010 to 2020. Every vintage since 2020 is kept.',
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
    used_for: 'Where the budget is heading if today\'s laws do not change: CBO\'s projected receipts, outlays, deficit, net interest and debt held by the public. Drawn dashed after the newest finished year, and never in a total. Also how past projections compared with what Treasury later reported. A projection, not money spent. Each vintage\'s first year, an actual year, is checked against Treasury\'s totals.',
    per_statement: true,
    versioned: 'vintage',
    optional: true,
  },
  // Who held office, and when (terms.mjs): pages of the House Historian, the Senate Historical Office and the National Archives,
  // each saved as the rows it prints from 1933 on, never as HTML. Each is a work of the U.S. government (17 U.S.C. 105) or public
  // information. Read into charts/terms.json for the Charts tab's ribbons and its By president view.
  house_presidents: {
    role: 'reference',
    title: 'Presidents, Vice Presidents, & Coinciding Sessions of Congress',
    subtitle: 'A row for each president and vice president: their years of service and the Congresses that coincided, with footnotes on who died in office or resigned',
    publisher: 'U.S. House of Representatives, Office of the Historian',
    url: 'https://history.house.gov/Institution/Presidents-Coinciding/Presidents-Coinciding/',
    dataset_page: 'https://history.house.gov/Institution/Presidents-Coinciding/Presidents-Coinciding/',
    cadence: 'asked for weekly, when the saved copy was last checked more than 7 days before. Also on the first run after a 3 January or an inauguration day. Not in a run that downloads a year of USAspending detail',
    used_for: 'Who was president, and when: the days each presidency began and ended, and whether it ended in death or resignation. Drawn beside a chart on the Charts tab (the ribbons and By president); never added, converted or checked against a figure.',
    reference: 'weekly',
    optional: true,
  },
  house_party_divisions: {
    role: 'reference',
    title: 'Party Divisions of the House of Representatives, 1789 to Present',
    subtitle: 'The seats of each party in each Congress, as of the initial election results',
    publisher: 'U.S. House of Representatives, Office of the Historian',
    url: 'https://history.house.gov/Institution/Party-Divisions/Party-Divisions/',
    dataset_page: 'https://history.house.gov/Institution/Party-Divisions/Party-Divisions/',
    cadence: 'asked for weekly, when the saved copy was last checked more than 7 days before. Also on the first run after a 3 January or an inauguration day. Not in a run that downloads a year of USAspending detail',
    used_for: 'The House\'s majority in each Congress: the party with more than half the seats as first elected. OpenGov works it out from the seats the page gives. Drawn beside a chart on the Charts tab; never added, converted or checked against a figure.',
    reference: 'weekly',
    optional: true,
  },
  senate_party_division: {
    role: 'reference',
    title: 'Party Division',
    subtitle: 'The Senate\'s party division in each Congress, interval by interval, with the majority party listed first in each interval and footnotes on each change',
    publisher: 'U.S. Senate, Senate Historical Office',
    url: 'https://www.senate.gov/about/parties-leadership/party-division.htm',
    dataset_page: 'https://www.senate.gov/about/parties-leadership/party-division.htm',
    cadence: 'asked for weekly, when the saved copy was last checked more than 7 days before. Also on the first run after a 3 January or an inauguration day. Not in a run that downloads a year of USAspending detail',
    used_for: 'The Senate\'s majority, interval by interval: the party the page lists first in each interval, which is not always the party with more seats. Drawn beside a chart on the Charts tab; never added, converted or checked against a figure.',
    reference: 'weekly',
    optional: true,
  },
  senate_vice_presidents: {
    role: 'reference',
    title: 'Vice Presidents of the United States',
    subtitle: 'Each vice president, with party, the presidency served and the years of the term',
    publisher: 'U.S. Senate',
    url: 'https://www.senate.gov/about/officers-staff/vice-president/vice-presidents.htm',
    dataset_page: 'https://www.senate.gov/about/officers-staff/vice-president/vice-presidents.htm',
    cadence: 'asked for weekly, when the saved copy was last checked more than 7 days before. Also on the first run after a 3 January or an inauguration day. Not in a run that downloads a year of USAspending detail',
    used_for: 'The party of a president who took office when the president before died or resigned, as vice president (Truman, Johnson and Ford). Drawn beside a chart on the Charts tab; never added, converted or checked against a figure.',
    reference: 'weekly',
    optional: true,
  },
  nara_electoral: {
    role: 'reference',
    title: 'Electoral College Results',
    subtitle: 'The results of each presidential election: the winner and party, the main opponent, and the electoral votes, one page an election',
    publisher: 'National Archives and Records Administration, Office of the Federal Register',
    url: 'https://www.archives.gov/electoral-college/',
    dataset_page: 'https://www.archives.gov/electoral-college/results',
    cadence: 'one page an election, from 1932: each asked for once, from the inauguration day after the election, until it is saved',
    used_for: 'The party of each elected president, and the elections a presidency is split into terms at. Drawn beside a chart on the Charts tab; never added, converted or checked against a figure. One saved file per election.',
    reference: 'once',
    per_statement: true,
    versioned: 'year',
    optional: true,
  },
  gpo_cdir_presidents: {
    role: 'validation',
    title: 'Congressional Directory, February 2000: Presidents and Vice Presidents and the Congresses Coincident with Their Terms',
    subtitle: 'Each president\'s and vice president\'s service, as the 106th Congress\'s directory printed it',
    publisher: 'U.S. Government Publishing Office',
    url: 'https://www.govinfo.gov/content/pkg/CDIR-2000-02-01/html/CDIR-2000-02-01-STATISTICALINFORMATION-14.htm',
    dataset_page: 'https://www.govinfo.gov/content/pkg/CDIR-2000-02-01/html/CDIR-2000-02-01-STATISTICALINFORMATION-14.htm',
    cadence: 'asked for once, when it is not saved: the directory of 2000 does not change',
    used_for: 'Cross-checks the days the House Historian gives each presidency, from Franklin Roosevelt\'s to the start of Bill Clinton\'s: a second compiler of the same dates. Dates only.',
    reference: 'once',
    optional: true,
  },
  // Federal money bills of the current Congress (billstatus.mjs): GovInfo's Bill Status bulk data, one XML file per bill, of which
  // the rows read are saved, one file per kind of measure (data/raw/govinfo_billstatus/119-hr.json), never the XML or a bill's text.
  govinfo_billstatus: {
    role: 'primary',
    title: 'Bill Status (BILLSTATUS)',
    subtitle: 'The status of each bill and resolution of a Congress, one XML file each: its sponsor, committees, actions, laws, policy area and links to CBO\'s cost estimates',
    publisher: 'U.S. Government Publishing Office, with the Library of Congress',
    url: 'https://www.govinfo.gov/bulkdata/BILLSTATUS',
    dataset_page: 'https://www.govinfo.gov/bulkdata/BILLSTATUS',
    terms: 'public domain (17 U.S.C. 105)',
    cadence: 'GovInfo updates the current Congress every 4 hours. Every run reads the Congress\'s eight listings and asks only for the files that changed. A kind with no saved copy, or more than 1,000 changed files, is read from its zip',
    used_for: 'Saved for the Bills tab: the Congress\'s money bills, each with its sponsor, committees and actions, and links to its text and CBO\'s cost estimates. Kept: a bill or joint resolution before Appropriations, Budget, Ways and Means or Finance, on public finance or taxes, with a CBO estimate, or enacted. Its stage is OpenGov\'s reading of its actions and laws. Never a bill\'s text or CBO\'s amounts. One saved file per kind of measure.',
    per_statement: true,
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

/**
 * The Federal Reserve Board's series OpenGov keeps (source fed_ddp), by release: where the release's XML data file is, the file in
 * its zip that holds the data, and each series pinned as the Board heads it. Each pin was copied once, on 12 December 2026, from the
 * series' own header in the Board's file: its dataset and name (together the Board's Unique Identifier, release/dataset/name: one
 * name can be in several datasets of a release), its long description (the Series Description the Board's downloads print), its
 * unit, its multiplier and its frequency code, each exactly as the file writes them. An answer whose series differ in any of these
 * is refused, never rescaled or renamed (fed-ddp.mjs); a person compares the Board's new header and moves the pin.
 *
 * Why the release pages' files and not the Data Download Program's CSV: on 12 November 2026 the Board retired the DDP's "Build
 * Your Package", G.17 and Z.1 have no preformatted package, every DDP address stops working on 31 March 2027 and the DDP is removed
 * on 1 July 2027; the Board says its data stays on its statistical release pages as these XML files. The household debt service ratio
 * is read from the Board's release of it (www.federalreserve.gov/releases/dsr/, quarterly, from 2005, by the method the Board has
 * used since its 2024:Q2 publication); the older Household Debt Service and Financial Obligations Ratios page (housedebt), which
 * the Board no longer updates (its Financial Obligations Ratios ended with 2023:Q3), is not read.
 *
 * `from`: the first day kept, where the Board's series begins earlier and OpenGov needs only the later part (H.15's Treasury yields,
 * kept to cross-check Treasury's own yield curve, which is saved from 1990).
 */
const FRB = 'https://www.federalreserve.gov/releases';
export const FED_DDP = {
  H15: {
    title: 'H.15 Selected Interest Rates', page: `${FRB}/h15/`, file: `${FRB}/h15/data/FRB_h15_xml.zip`, entry: 'H15_data.xml',
    series: [
      { dataset: 'H15', name: 'RIFSPFF_N.M', description: 'Federal funds effective rate', unit: 'Percent:_Per_Year', multiplier: '1', frequency: '129' },
      { dataset: 'H15', name: 'RIFLGFCM03_N.B', description: 'Market yield on U.S. Treasury securities at 3-month  constant maturity, quoted on investment basis', unit: 'Percent:_Per_Year', multiplier: '1', frequency: '9', from: '1990-01-01' },
      { dataset: 'H15', name: 'RIFLGFCY02_N.B', description: 'Market yield on U.S. Treasury securities at 2-year  constant maturity, quoted on investment basis', unit: 'Percent:_Per_Year', multiplier: '1', frequency: '9', from: '1990-01-01' },
      { dataset: 'H15', name: 'RIFLGFCY10_N.B', description: 'Market yield on U.S. Treasury securities at 10-year  constant maturity, quoted on investment basis', unit: 'Percent:_Per_Year', multiplier: '1', frequency: '9', from: '1990-01-01' },
    ],
  },
  H41: {
    title: 'H.4.1 Factors Affecting Reserve Balances', page: `${FRB}/h41/`, file: `${FRB}/h41/data/FRB_h41_xml.zip`, entry: 'H41_data.xml',
    series: [
      { dataset: 'H41', name: 'RESPPA_N.WW', description: 'Assets: Total Assets: Total assets: Wednesday level', unit: 'Currency', multiplier: '1000000', frequency: '19' },
      { dataset: 'H41', name: 'RESPPALGUM_N.WW', description: 'Assets: Securities Held Outright: U.S. Treasury securities: All: Wednesday level', unit: 'Currency', multiplier: '1000000', frequency: '19' },
      { dataset: 'H41', name: 'RESPPLLOP_N.WW', description: 'Liabilities and Capital: Liabilities: Earnings remittances due to the U.S. Treasury: Wednesday level', unit: 'Currency', multiplier: '1000000', frequency: '19' },
    ],
  },
  H6: {
    title: 'H.6 Money Stock Measures', page: `${FRB}/h6/`, file: `${FRB}/h6/data/FRB_h6_xml.zip`, entry: 'H6_data.xml',
    series: [{ dataset: 'H6_M2', name: 'M2.M', description: 'M2; Seasonally adjusted', unit: 'Currency', multiplier: '1e+09', frequency: '129' }],
  },
  G17: {
    title: 'G.17 Industrial Production and Capacity Utilization', page: `${FRB}/g17/`, file: `${FRB}/g17/data/FRB_g17_xml.zip`, entry: 'G17_data.xml',
    series: [{ dataset: 'IP_MAJOR_INDUSTRY_GROUPS', name: 'IP.B50001.S', description: 'Total index; s.a. IP', unit: 'Index:_2022_100', multiplier: '1', frequency: '129' }],
  },
  G19: {
    title: 'G.19 Consumer Credit', page: `${FRB}/g19/`, file: `${FRB}/g19/data/FRB_g19_xml.zip`, entry: 'G19_data.xml',
    series: [{ dataset: 'CCOUT', name: 'DTCTL.M', description: 'Total consumer credit owned and securitized, seasonally adjusted level', unit: 'Currency', multiplier: '1000000', frequency: '129' }],
  },
  Z1: {
    title: 'Z.1 Financial Accounts of the United States', page: `${FRB}/z1/`, file: `${FRB}/z1/data/FRB_Z1_xml.zip`, entry: 'Z1_data.xml',
    series: [{ dataset: 'Z1', name: 'FL152090005.Q', description: 'Households and nonprofit organizations; net worth', unit: 'Currency', multiplier: '1000000', frequency: '162' }],
  },
  H10: {
    title: 'H.10 Foreign Exchange Rates', page: `${FRB}/h10/`, file: `${FRB}/h10/data/FRB_h10_xml.zip`, entry: 'H10_data.xml',
    series: [{ dataset: 'H10', name: 'JRXWTFB_N.B', description: 'Broad Dollar Index -- Nominal, Daily', unit: 'Number', multiplier: '1', frequency: '9' }],
  },
  DSR: {
    title: 'Household Debt Service Ratios', page: `${FRB}/dsr/`, file: `${FRB}/dsr/data/FRB_dsr_xml.zip`, entry: 'DSR_data.xml',
    series: [{ dataset: 'DSR', name: 'DSR_RATIO', description: 'Debt service ratio, seasonally adjusted', unit: 'Percent', multiplier: '1', frequency: '162' }],
  },
};
/** The Board's Unique Identifier of a pinned series: release, dataset and name. */
export const fedIdentifier = (release, pin) => `${release}/${pin.dataset}/${pin.name}`;

/**
 * The Census Bureau's series OpenGov keeps (source census_indicators), by release, as its Time Series / Trend Charts tool names the
 * release (its program code): the release's data set (a zip holding one CSV, `entry`), the release's own page, and each series pinned
 * as the data set heads it: its category code and label, its data type code, label and unit code, its geographic level, whether it
 * is seasonally adjusted, and whether its periods are months or quarters. Each was copied once, on 12 December 2026, from the data
 * set itself. An answer whose series differs in any of these is refused, never rescaled or renamed (census-indicators.mjs); a person
 * compares the new data set and moves the pin.
 *
 * Why the data sets and not the Census Bureau's Data API: the API (api.census.gov, whose economic indicators are timeseries/eits)
 * answered "Missing Key" without a key on 12 December 2026, and OpenGov uses no source that needs one.
 */
const CENSUS_ZIP = 'https://www.census.gov/econ_getzippedfile/?programCode=';
export const CENSUS_INDICATORS = {
  MARTS: {
    title: 'Advance Monthly Sales for Retail and Food Services', page: 'https://www.census.gov/retail/sales.html', file: `${CENSUS_ZIP}MARTS`, entry: 'MARTS-mf.csv',
    series: [{ category: '44X72', category_desc: '44X72: Retail Trade and Food Services', data_type: 'SM', data_type_desc: 'Sales - Monthly', unit: 'MLN$', geo: 'US', adjusted: true, period: 'month' }],
  },
  RESCONST: {
    title: 'New Residential Construction', page: 'https://www.census.gov/construction/nrc/current/index.html', file: `${CENSUS_ZIP}RESCONST`, entry: 'RESCONST-mf.csv',
    series: [{ category: 'ASTARTS', category_desc: 'Annual Rate for Housing Units Started', data_type: 'TOTAL', data_type_desc: 'Total Units', unit: 'K', geo: 'US', adjusted: true, period: 'month' }],
  },
  HV: {
    title: 'Housing Vacancies and Homeownership', page: 'https://www.census.gov/housing/hvs/current/index.html', file: `${CENSUS_ZIP}HV`, entry: 'HV-mf.csv',
    series: [{ category: 'RATE', category_desc: 'Rate', data_type: 'HOR', data_type_desc: 'Homeownership Rate', unit: 'PCT', geo: 'US', adjusted: false, period: 'quarter' }],
  },
  FTD: {
    title: 'U.S. International Trade in Goods and Services', page: 'https://www.census.gov/foreign-trade/Press-Release/current_press_release/index.html', file: `${CENSUS_ZIP}FTD`, entry: 'FTD-mf.csv',
    series: [{ category: 'BOPGS', category_desc: 'Balance of Payment Goods and Services', data_type: 'BAL', data_type_desc: 'Balance', unit: 'MLN$', geo: 'US', adjusted: true, period: 'month' }],
  },
};
/** A pinned Census series as its rows are saved: category, data type, place, and SA (seasonally adjusted) or NSA. */
export const censusSeries = (pin) => `${pin.category}/${pin.data_type}/${pin.geo}/${pin.adjusted ? 'SA' : 'NSA'}`;
/** The same with its release: what a Census series is called in the catalog and its points' sources. */
export const censusIdentifier = (program, pin) => `${program}/${censusSeries(pin)}`;

/**
 * Table H-5 of the Census Bureau's historical income tables, as OpenGov reads it (census-income.mjs): the title its workbook opens
 * with (the years after the colon move each September), the block kept, and the column kept, by the two rows that head it.
 */
export const INCOME_TABLE = {
  title: 'Table H-5. Median and Mean Household Income by Race and Hispanic Origin of Householder: 1967 to ',
  block: 'All Races',
  first: 'Race, Hispanic origin, and year',
  median: 'Median income',
  current: 'Current dollars',
};

/**
 * FHFA's house price index as OpenGov reads it from the master file (fhfa.mjs): the columns it must have, by name, and the one index
 * kept, by the values of the columns that pick it out (each copied from the file on 12 December 2026).
 */
export const FHFA_HPI = {
  columns: ['hpi_type', 'hpi_flavor', 'frequency', 'level', 'place_name', 'place_id', 'yr', 'period', 'index_nsa', 'index_sa'],
  pick: { hpi_type: 'traditional', hpi_flavor: 'purchase-only', frequency: 'monthly', level: 'USA or Census Division', place_id: 'USA', place_name: 'United States' },
};

/**
 * A source the site shows figures from (primary, supplementary, context, projection or series, or a validation source marked
 * `shown`), as opposed to one used only to cross-check.
 */
export const isShown = (src) => SOURCES[src].role !== 'validation' || SOURCES[src].shown === true;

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
 * A decimal number published in units of 10^zeros dollars -> whole cents (BigInt): BEA and OMB publish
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
