// What the Charts tab lists, as data: the categories and groups, the default chart, the views each series may be drawn in
// and why one is not, the codes and addresses never used, and the words, units and links of each series.
// src/charts.mjs builds every series from the objects compute() holds and puts these words beside it; nothing here is a number
// of the data. See the export schema in the redesign's spec (and, for `default`, `views` and the catalog's schema 2, the
// navigation spec, §5.1 and §5.3).
//
// A series' `compilers` name who publishes each stretch of it. More than one means the site draws a seam between them,
// with both names (`seam`). Each compiler has a `key` that charts.mjs gives each point. `publisher` is the full name.
//
// Rules the words keep (README, "How the data is validated"; the spec's rules):
//   - Two compilers (OMB and Treasury, BEA and OMB) never share a number or a sentence without being named.
//   - A projection is never money spent; nothing here says CBO's numbers are anything but a projection.
//   - Nothing here gives a number that a refresh can change. Words that depend on the data are made by charts.mjs.

import { SOURCES, FED_DDP, CENSUS_INDICATORS, censusIdentifier, INCOME_TABLE, FHFA_HPI } from './sources.mjs';

/** The schema of each series file, charts/series/*.json. A change after this needs both lanes and a new number. */
export const SCHEMA = 1;

/**
 * The schema of charts/catalog.json, its own since the presets went (schema 1 had `presets`; 2 has none, and `default`
 * opens the tab). A change after this needs both lanes and a new number.
 */
export const CATALOG_SCHEMA = 2;

/** The most series one chart draws at once (owner decision 4). The site enforces it; the default chart keeps to it. */
export const MAX_SERIES = 4;

/**
 * Codes and addresses that never enter the catalog or a series file: FRED's own constructions and ratio series, the
 * national accounts' federal receipts and spending, CBO's potential GDP, FRED's Federal Reserve holdings, and any copy
 * on fred.stlouisfed.org. A series' `fred_id` is a link for readers only; OpenGov never takes data from FRED for Charts.
 */
export const BLOCKED = ['A091RC', 'W006RC', 'FYFSGDA188S', 'GFDEGDQ188S', 'FDHBFRBN', 'GDPPOT', 'USREC', 'T10Y2Y', 'fred.stlouisfed.org'];

/** A category's words from its parts, a sentence each, each said only when a series it names is listed (`listed(id)`). */
const said = (parts) => {
  return parts.filter(Boolean).map((p) => `${p.charAt(0).toUpperCase()}${p.slice(1)}.`).join(' ');
};

/**
 * Display order. A category or group with no series is left out of the catalog. A category's `info` is its words, or a
 * function of `listed(id)` where they depend on which series are listed, so that they never name one that is not.
 */
export const CATEGORIES = [
  {
    key: 'budget',
    label: 'Federal budget',
    info: 'Money in, money out and the gap between them, by fiscal year: from OMB\'s Historical Tables before 2015 and Treasury\'s statements from 2015. Also by month, from Treasury\'s statements.',
    groups: [
      { key: 'by_source', label: 'Receipts by source' },
      { key: 'by_purpose', label: 'Spending by purpose' },
      { key: 'monthly', label: 'Each month (Treasury)' },
    ],
  },
  {
    key: 'debt',
    label: 'Debt and interest',
    info: (listed) => said([
      'what the government owes, who holds it, and the average interest rate it pays, as Treasury and OMB publish them',
      listed('treasury_cash') && 'the cash Treasury holds at the Federal Reserve at the close of each business day, from its daily statement',
    ]),
    groups: [
      { key: 'holders', label: 'Who holds the debt' },
      { key: 'rates', label: 'Average interest rates' },
    ],
  },
  { key: 'trust', label: 'Trust funds', info: 'The Treasury securities the Social Security and Medicare trust funds hold, from Table 8 of Treasury\'s statements.', groups: [] },
  {
    key: 'prices', label: 'Prices', groups: [],
    info: (listed) => said([
      SERIES.some((d) => d.category === 'prices' && d.bls && listed(d.id)) && 'consumer prices, as the Bureau of Labor Statistics publishes them',
      listed('gdp_deflator') && 'the prices of everything produced in the United States (the GDP implicit price deflator), as the Bureau of Economic Analysis publishes them',
      (listed('pce_price') || listed('pce_core')) && 'the prices of what people buy and what is bought for them, as BEA\'s personal consumption expenditures measure them each month',
      listed('house_prices') && 'the prices of single-family houses, as the Federal Housing Finance Agency\'s index measures them each month',
    ]),
  },
  {
    key: 'economy', label: 'The economy', groups: [],
    info: (listed) => said([
      (listed('gdp') || listed('gdp.quarterly')) && 'the size of the economy: the Bureau of Economic Analysis\'s GDP, and OMB\'s before fiscal year 1948',
      (listed('gdp_real') || listed('gdp_growth')) && 'how fast the economy grows: BEA\'s real GDP, with the effect of price changes taken out, and its change from the quarter before',
      listed('indpro') && 'the output of factories, mines and utilities each month, as the Federal Reserve Board measures it',
      listed('retail_sales') && 'what stores and restaurants sell each month, as the Census Bureau estimates it',
      listed('housing_starts') && 'how many new homes builders start each month, as the Census Bureau estimates it',
    ]),
  },
  { key: 'jobs', label: 'Jobs', info: 'Jobs, unemployment and pay, from the Bureau of Labor Statistics\' monthly surveys of households, of employers and of job openings.', groups: [] },
  {
    key: 'households', label: 'Households', groups: [],
    info: (listed) => said([
      (listed('real_dpi_per_person') || listed('saving_rate')) && 'what people have to spend after taxes, with the effect of price changes taken out, and how much of it they save. The Bureau of Economic Analysis publishes them',
      (listed('consumer_credit') || listed('net_worth')) && 'what households owe on credit cards, car loans and student loans, and what they own net of everything they owe. The Federal Reserve Board publishes them',
      listed('debt_service') && 'how much of their income after taxes goes to the payments due on their debts each quarter, as the Federal Reserve Board measures it',
      listed('median_income') && 'the income of the household in the middle, before taxes, as the Census Bureau estimates it each year',
      listed('homeownership_rate') && 'how many households own the home they live in, as the Census Bureau estimates it each quarter',
    ]),
  },
  {
    key: 'market', label: 'Market interest rates', groups: [],
    info: (listed) => said([
      ['yield_3m', 'yield_2y', 'yield_10y'].some(listed) && 'what new Treasury securities yield in the market each business day, read from Treasury\'s par yield curve',
      listed('real_yield_10y') && 'the yield above inflation on Treasury Inflation-Protected Securities, from Treasury\'s par real yield curve',
      (listed('spread_10y_2y') || listed('breakeven_10y')) && 'differences between them, calculated by OpenGov',
    ]),
  },
  {
    key: 'fed', label: 'The Federal Reserve', groups: [],
    // (The category is listed only when one of its series is, so at least one part is said.)
    info: (listed) => `${said([
      listed('fed_funds') && 'the interest rate the Federal Reserve steers',
      ['fed_assets', 'fed_treasuries', 'fed_remittances'].some(listed) && 'what it holds, and what it owes the Treasury from its earnings, each Wednesday',
      listed('m2') && 'the money people hold (the money stock M2)',
    ])} Each as the Federal Reserve Board publishes it.`,
  },
  {
    key: 'trade', label: 'Trade and the dollar', groups: [],
    info: (listed) => said([
      listed('dollar_index') && 'the value of the dollar against the currencies of the United States\' trading partners, as the Federal Reserve Board publishes it',
      listed('trade_balance') && 'what the United States sells abroad minus what it buys, goods and services, as the Census Bureau and BEA publish it',
    ]),
  },
  { key: 'people', label: 'Population', info: 'How many people live in the United States, as the Census Bureau estimates it.', groups: [] },
];

/**
 * The chart the Charts tab opens when the address names no series (catalog `default`): debt held by the public, with CBO's
 * projection after it. The catalog gives null when a series it names is not listed, and the build stops unless it names 1 to
 * MAX_SERIES series. (The catalog has no presets: the owner asked for them to go. The site falls back to an older export's
 * first preset only for an export written before `default`.)
 */
export const DEFAULT = { series: ['debt.public_budget'], cbo: true };

/**
 * The views beyond Over time that each series may be drawn in (catalog `views`), written by hand: a judgement for each series,
 * which hold() in charts.mjs holds to the series' own frequency, kind, unit, transforms and revision rule. An id the build does
 * not list is skipped.
 *   years.fiscal.running_total     Year by year, October to September: each month the sum of its fiscal year's months so far.
 *   years.calendar.pct | .points   Year by year, January to December: the change since the end of the year before, in percent
 *                                  (an amount, a count or an index) or in percentage points (a rate).
 *   president.pct | .points        By president: the change since the last full month (or quarter) before each term.
 *   sum12                          12-month totals, an option of Over time: each month the sum of the 12 months ending there.
 * Whether a series may be drawn on a log scale (`log`) is never written here: charts.mjs works it out from its data and unit.
 */
export const VIEWS = {
  years: {
    fiscal: { running_total: ['mts.receipts', 'mts.outlays', 'mts.balance'] },
    calendar: {
      pct: ['cpi_u_nsa', 'cpi_u', 'cpi_core', 'cpi_medical', 'pce_price', 'pce_core', 'house_prices', 'indpro', 'm2', 'consumer_credit', 'payrolls', 'federal_employees', 'job_openings', 'hourly_earnings', 'fed_assets', 'fed_treasuries', 'dollar_index'],
      points: ['rates.total', 'rates.marketable', 'rates.bills', 'rates.notes', 'rates.bonds', 'rates.tips', 'rates.frn', 'rates.gas', 'unemployment', 'participation', 'prime_epop', 'saving_rate', 'fed_funds', 'yield_3m', 'yield_2y', 'yield_10y', 'real_yield_10y', 'spread_10y_2y', 'breakeven_10y'],
    },
  },
  president: {
    pct: ['payrolls', 'federal_employees', 'cpi_u_nsa', 'cpi_u', 'cpi_core', 'pce_price', 'pce_core', 'gdp_real', 'indpro', 'real_dpi_per_person', 'm2', 'house_prices', 'hourly_earnings'],
    points: ['unemployment', 'participation', 'prime_epop', 'fed_funds'],
  },
  sum12: ['mts.receipts', 'mts.outlays', 'mts.balance'],
};

/**
 * The first month a period covers, to compare with a month written YYYY-MM: of a month, a day or a quarter ("2009-Q1": 2009-01).
 * A year ("2009") compares as it is. (A fiscal year's series never asks: the first rule of each view catches it.)
 */
const firstMonth = (period) => {
  const q = /^(\d{4})-Q([1-4])$/.exec(period);
  return q ? `${q[1]}-${String(q[2] * 3 - 2).padStart(2, '0')}` : period.slice(0, 7);
};
const CROSSES_ZERO = 'it crosses zero, so a change in percent means nothing';
const UNCHECKED = 'not yet checked for this view';

/**
 * Why a series lacks a view (catalog `views.why`, the words of its tag "{short}: not drawn by …"): for each view, the rules in
 * order, of the series' catalog entry; the first that applies gives the words. Each list ends in a rule that always applies.
 */
export const WHY = {
  years: [
    { when: (s) => s.frequency === 'fiscal_year' || s.frequency === 'year', words: 'one value a year has no months to follow' },
    { when: (s) => s.frequency === 'quarter', words: 'four values a year are too few to follow' },
    { when: (s) => s.crosses_zero, words: CROSSES_ZERO },
    { when: (s) => s.kind === 'flow', words: 'a month\'s flow is not a level to measure a change from' },
    { when: (s) => s.id === 'treasury_cash', words: 'the cash balance swings with tax dates and the debt limit, so a change in percent misleads' },
    { when: () => true, words: UNCHECKED },
  ],
  president: [
    { when: (s) => s.frequency === 'fiscal_year', words: 'a fiscal year\'s value is no level to change from, and a term\'s first fiscal year was budgeted under the one before' },
    { when: (s) => s.frequency === 'day' || s.frequency === 'week', words: 'drawn by month or quarter only' },
    { when: (s) => s.crosses_zero, words: CROSSES_ZERO },
    { when: (s) => firstMonth(s.first) > '2008-12', words: (s) => `it starts in ${s.first.slice(0, 4)}: too few terms to compare` },
    { when: () => true, words: UNCHECKED },
  ],
};

// Who publishes what, as each series names it.
const TREASURY = { publisher: 'U.S. Department of the Treasury', publisher_short: 'Treasury' };
const OMB = { publisher: 'Office of Management and Budget', publisher_short: 'OMB' };
const BEA = { publisher: 'U.S. Bureau of Economic Analysis', publisher_short: 'BEA' };
const CENSUS = { publisher: 'U.S. Census Bureau', publisher_short: 'Census' };
const BLS = { publisher: 'U.S. Bureau of Labor Statistics', publisher_short: 'BLS' };
const FHFA = { publisher: 'Federal Housing Finance Agency', publisher_short: 'FHFA' };
const OPENGOV = 'OpenGov';

const omb = (table) => ({ key: 'omb', name: `OMB's Historical Tables, Table ${table}`, seam: "OMB's Historical Tables", ...OMB });
const mts = (table) => ({ key: 'treasury', name: `Treasury's statements, Table ${table}`, seam: "Treasury's statements", ...TREASURY });

const USD = { key: 'usd', label: 'Dollars of each year', published_as: 'dollars', scale: 1, base: null, adjustment: null, decimals: 2 };
const ALL = ['share', 'real', 'per_person'];

const FISCAL_YEARS = 'Fiscal years ran July to June until 1976 and October to September from 1977. July to September 1976, the transition quarter, belongs to no fiscal year.';
const OMB_RESTATES = 'OMB restates past years to today\'s categories in each edition, so its figures before 2015 can differ from what was reported at the time.';

const yearEnd = (what) => ({
  rule: 'as_of_year_end_statement',
  words: `Each fiscal year as Treasury's September statement for it gives ${what}; before fiscal year 2015, as OMB's Historical Tables (the pinned edition) give ${what}. Where a later statement restates a year, the year's pop-up gives the later figure.`,
});

/** A fiscal-year flow of the budget: OMB's Historical Tables before Treasury's first year, Treasury's September statements after. */
const budget = ({ id, title, short, group = null, table, treasuryTable = '9', fred_id = null, projection = null, measure, what, why, facts = [], not_the_same_as = [] }) => ({
  id, title, short, category: 'budget', group,
  origin: 'opengov', publisher: `${OMB.publisher}; ${TREASURY.publisher}`, publisher_short: OPENGOV,
  program: `OMB Historical Tables, Table ${table}; Monthly Treasury Statement, Table ${treasuryTable}`,
  compilers: [omb(table), mts(treasuryTable)],
  code: null, fred_id, measure, frequency: 'fiscal_year', kind: 'flow',
  unit: USD, axis: 'usd:flow:fiscal_year', zero: true, sign: 1, converts: ALL, projection, calc: null,
  revision: yearEnd('it'),
  info: { what, why, facts: [FISCAL_YEARS, OMB_RESTATES, ...facts], not_the_same_as },
});

/** The seven types of receipt: Treasury's id, the label, a short name, the OMB table, and what it is. */
export const RECEIPT_SERIES = [
  ['receipts.individual_income_taxes', 'Individual income taxes', 'Individual income taxes', '2.1', 'Taxes on wages, investment income and other personal income, after refunds.'],
  ['receipts.corporation_income_taxes', 'Corporate income taxes', 'Corporate income taxes', '2.1', 'Taxes on company profits, after refunds.'],
  ['receipts.social_insurance_and_retirement_receipts', 'Payroll taxes (social insurance and retirement receipts)', 'Payroll taxes', '2.1', 'Social Security and Medicare taxes on wages, unemployment insurance taxes and federal employees\' retirement contributions.'],
  ['receipts.excise_taxes', 'Excise taxes', 'Excise taxes', '2.1', 'Taxes on particular goods and activities, such as fuel, tobacco, alcohol and air travel.'],
  ['receipts.estate_and_gift_taxes', 'Estate and gift taxes', 'Estate and gift taxes', '2.5', 'Taxes on large inheritances and gifts.'],
  ['receipts.customs_duties', 'Customs duties (tariffs)', 'Customs duties (tariffs)', '2.5', 'Taxes collected on imported goods.'],
  ['receipts.miscellaneous_receipts', 'Miscellaneous receipts', 'Miscellaneous receipts', '2.5', 'The Federal Reserve\'s earnings paid to the Treasury, and fees, fines and penalties.'],
];

/** The 19 budget functions with a Treasury counterpart, in OMB's order of codes: Treasury's id, a title, a short name, the code, and what it is. */
export const PURPOSE_SERIES = [
  ['function.national_defense', 'National defense', 'National defense', '050', 'Military pay, operations, equipment and research, and defense-related nuclear programs.'],
  ['function.international_affairs', 'International affairs', 'International affairs', '150', 'Diplomacy, foreign aid and international security assistance.'],
  ['function.general_science_space_and_technology', 'Science, space, and technology', 'Science and space', '250', 'NASA, the National Science Foundation and basic research.'],
  ['function.energy', 'Energy', 'Energy', '270', 'Energy supply, research, conservation and emergency reserves.'],
  ['function.natural_resources_and_environment', 'Natural resources and environment', 'Natural resources', '300', 'Water projects, public lands, conservation and pollution control.'],
  ['function.agriculture', 'Agriculture', 'Agriculture', '350', 'Farm income support, crop insurance and agricultural research.'],
  ['function.commerce_and_housing_credit', 'Commerce and housing credit', 'Commerce and housing', '370', 'Mortgage credit, deposit insurance, the Postal Service and support for business. Below zero when the fees and repayments collected are larger than the spending.'],
  ['function.transportation', 'Transportation', 'Transportation', '400', 'Highways, public transit, aviation, rail and shipping.'],
  ['function.community_and_regional_development', 'Community and regional development', 'Community development', '450', 'Disaster relief, community development grants and rural development.'],
  ['function.education_training_employment_and_social_services', 'Education, training, and social services', 'Education and training', '500', 'Aid to schools, student aid, job training and social services.'],
  ['function.health', 'Health', 'Health', '550', 'Medicaid, health insurance subsidies, children\'s health insurance, medical research and public health. Medicare is a purpose of its own.'],
  ['function.medicare', 'Medicare', 'Medicare', '570', 'Health insurance for people 65 and older and for some people with disabilities, after premiums.'],
  ['function.income_security', 'Income security', 'Income security', '600', 'Food assistance, Supplemental Security Income, unemployment benefits, refundable tax credits, housing assistance and federal employees\' retirement.'],
  ['function.social_security', 'Social Security', 'Social Security', '650', 'Retirement, survivors\' and disability benefits.'],
  ['function.veterans_benefits_and_services', 'Veterans benefits and services', 'Veterans benefits', '700', 'Disability payments, health care and education benefits for veterans.'],
  ['function.administration_of_justice', 'Administration of justice', 'Justice', '750', 'Federal law enforcement, border enforcement, courts and prisons.'],
  ['function.general_government', 'General government', 'General government', '800', 'Congress, the White House, tax collection and central administration.'],
  ['function.net_interest', 'Net interest (the budget function)', 'Net interest (purpose)', '900', 'Interest the government pays on its debt, minus interest it receives.'],
  ['function.undistributed_offsetting_receipts', 'Undistributed offsetting receipts', 'Undistributed receipts', '950', 'Collections not assigned to any one purpose, such as agencies\' payments toward their employees\' retirement and offshore oil and gas royalties. Recorded as spending below zero.'],
];

/** The four Social Security and Medicare trust funds, by FUNDS key in debt.mjs: a title, a short name, and the fund's name. */
const TRUST_SERIES = [
  ['oasi', 'Social Security retirement fund: securities held', 'Retirement fund', 'Federal Old-Age and Survivors Insurance Trust Fund'],
  ['di', 'Social Security disability fund: securities held', 'Disability fund', 'Federal Disability Insurance Trust Fund'],
  ['hi', 'Medicare hospital fund: securities held', 'Hospital fund', 'Federal Hospital Insurance Trust Fund'],
  ['smi', 'Medicare doctors and drugs fund: securities held', 'Doctors and drugs fund', 'Federal Supplementary Medical Insurance Trust Fund'],
];

/** The owners in Table OFS-2, by OWNERS key in debt.mjs: a title, a short name, what is held, and words of its own. */
const HOLDER_SERIES = [
  ['total', 'Total public debt (Treasury Bulletin, OFS-2)', 'OFS-2 total', 'All Treasury securities outstanding, as Table OFS-2 totals them'],
  ['fed_and_accounts', 'Held by the Federal Reserve and government accounts', 'Fed and gov\'t accounts', 'The Treasury securities the Federal Reserve and the government\'s own accounts hold together'],
  ['privately_held', 'Held privately (outside the Fed and government accounts)', 'Privately held', 'The Treasury securities held by everyone other than the Federal Reserve and the government\'s own accounts'],
  ['depository_institutions', 'Held by depository institutions', 'Depository institutions', 'The Treasury securities banks and other depository institutions hold'],
  ['savings_bonds', 'Held as U.S. savings bonds', 'Savings bonds', 'U.S. savings bonds outstanding'],
  ['private_pensions', 'Held by private pension funds', 'Private pensions', 'The Treasury securities private pension funds hold'],
  ['state_local_pensions', 'Held by state and local government pension funds', 'State/local pensions', 'The Treasury securities the pension funds of state and local governments hold'],
  ['insurance_companies', 'Held by insurance companies', 'Insurance companies', 'The Treasury securities insurance companies hold'],
  ['mutual_funds', 'Held by mutual funds', 'Mutual funds', 'The Treasury securities mutual funds hold'],
  ['state_local_governments', 'Held by state and local governments', 'State/local governments', 'The Treasury securities state and local governments hold'],
  ['foreign_and_international', 'Held by foreign and international investors', 'Foreign holders', 'The Treasury securities foreign governments, central banks and other foreign investors hold'],
  ['other_investors', 'Held by other investors', 'Other investors', 'The Treasury securities held by investors the Bulletin lists under no other owner'],
];

/**
 * The average interest rates, by RATE_SERIES key in debt.mjs: a title, a short name, and what the rate is on. Treasury's
 * averages of total marketable and total interest-bearing debt leave out TIPS and Floating Rate Notes (Fiscal Data's own words
 * for the dataset: "do not include Treasury Inflation-Protected Securities (TIPS) or Treasury Floating Rate Notes (FRNs)"), so
 * those two say so in their title, their measure and their facts (LEAVES_OUT).
 */
const RATE_SERIES_WORDS = [
  ['total', 'Average interest rate on the debt (excl. TIPS and FRNs)', 'Average rate, all debt', 'all interest-bearing Treasury debt'],
  ['marketable', 'Average rate on marketable securities (excl. TIPS and FRNs)', 'Avg rate, marketable', 'marketable Treasury securities, those bought and sold in the market'],
  ['bills', 'Average interest rate on Treasury bills', 'Avg rate, bills', 'Treasury bills, which mature in a year or less'],
  ['notes', 'Average interest rate on Treasury notes', 'Avg rate, notes', 'Treasury notes, which mature in two to ten years'],
  ['bonds', 'Average interest rate on Treasury bonds', 'Avg rate, bonds', 'Treasury bonds, which mature in twenty or thirty years'],
  ['tips', 'Average interest rate on TIPS', 'Avg rate, TIPS', 'Treasury Inflation-Protected Securities, whose principal moves with consumer prices'],
  ['frn', 'Average interest rate on Floating Rate Notes', 'Avg rate, FRNs', 'Treasury Floating Rate Notes, whose rate moves with the 13-week bill'],
  ['gas', 'Average interest rate on government account securities', 'Avg rate, gov\'t accounts', 'the Government Account Series, the securities trust funds and other government accounts hold'],
];

const LEAVES_OUT = ['total', 'marketable'];
const RATE_UNIT = { key: 'percent', label: 'Percent a year', published_as: 'percent', scale: 1, base: null, adjustment: null, decimals: 3 };
const HOLDER_UNIT = { key: 'usd', label: 'Dollars of each year', published_as: 'billions of dollars', scale: 1e9, base: null, adjustment: null, decimals: 1 };

/** BLS's units, as published: an index, a percentage, thousands of jobs, dollars an hour. */
const CPI_UNIT = (adjustment) => ({ key: 'index', label: `Index, 1982–84 = 100, ${adjustment}`, published_as: 'index', scale: 1, base: '1982-1984=100', adjustment, decimals: 3 });
const SHARE = (label) => ({ key: 'percent', label, published_as: 'percent', scale: 1, base: null, adjustment: 'seasonally adjusted', decimals: 1 });
const THOUSANDS = (label) => ({ key: 'persons', label: `${label}, seasonally adjusted`, published_as: 'thousands of persons', scale: 1e3, base: null, adjustment: 'seasonally adjusted', decimals: 0 });

/** How a decade of BLS's months is kept (see fetch.mjs): said in every BLS series' revision words. */
const BLS_KEPT = 'Each month as BLS\'s API gave it when its decade was last downloaded. The current decade is read on every run, and the decade before while BLS marks a month of it preliminary. An earlier decade is read once and then kept as saved, so a later revision to it is not picked up.';
const PRELIMINARY = 'BLS\'s newest months are preliminary, and marked so, until it revises them.';
const SURVEY_HOUSEHOLDS = 'From the Current Population Survey, BLS\'s monthly survey of households';
const POPULATION_CONTROLS = 'Each January BLS brings the survey\'s population estimates up to date without revising the months before. The change from December to January can then include that adjustment as well as the month\'s.';
const SURVEY_EMPLOYERS = 'From the Current Employment Statistics survey, BLS\'s monthly survey of businesses and government agencies';

/**
 * A monthly series as BLS publishes it, from its saved decades (charts.mjs): `bls` names the saved source, bls_cpi (CPI-U, also
 * what amounts are converted to the dollars of one year with) or bls_series. `revised` says how BLS revises it, or null for a
 * series BLS does not revise.
 */
const blsSeries = ({ id, code, title, short, category, program, fred_id = null, kind, unit, axis, zero, measure, revised, what, why, facts = [], not_the_same_as = [], bls = 'bls_series' }) => ({
  id, title, short, category, group: null,
  origin: 'publisher', ...BLS,
  program,
  compilers: [{ key: 'bls', name: `BLS, ${program}`, seam: 'BLS', ...BLS }],
  code, fred_id, measure, frequency: 'month', kind, unit, axis, zero, sign: 1, converts: [], projection: null, calc: null,
  revision: revised ? { rule: 'revised_by_publisher', words: `${revised} ${BLS_KEPT}` } : { rule: 'not_revised', words: `BLS does not revise this index once it is published. ${BLS_KEPT}` },
  info: { what, why, facts, not_the_same_as },
  // Not catalog fields: each point is a month ("2026-11"), and the saved source it is read from.
  period_format: 'month', bls,
});

/** BLS's prices: CPI-U as published, and three seasonally adjusted indexes. */
const PRICE_SERIES = [
  blsSeries({
    id: 'cpi_u_nsa', code: 'CUUR0000SA0', fred_id: 'CPIAUCNS', bls: 'bls_cpi', category: 'prices', program: 'Consumer Price Index',
    title: 'Consumer prices (CPI-U), not seasonally adjusted', short: 'CPI-U',
    kind: 'index', unit: CPI_UNIT('not seasonally adjusted'), axis: 'index:1982-1984=100', zero: false, revised: null,
    measure: 'The Consumer Price Index for All Urban Consumers, all items, U.S. city average, not seasonally adjusted, 1982–84 = 100.',
    what: 'What a fixed basket of goods and services bought by people who live in cities costs each month, not seasonally adjusted. It is an index on which the average of 1982 to 1984 is 100. OpenGov converts amounts to the dollars of one year with this series, read from BLS.',
    why: 'The most common measure of inflation, and the index behind "dollars of one year".',
    not_the_same_as: [{ id: 'cpi_u', title: 'Consumer prices (CPI-U), seasonally adjusted', words: 'The same index with the usual seasonal swings taken out; BLS revises that adjustment every year.' }],
  }),
  blsSeries({
    id: 'cpi_u', code: 'CUSR0000SA0', fred_id: 'CPIAUCSL', category: 'prices', program: 'Consumer Price Index',
    title: 'Consumer prices (CPI-U), seasonally adjusted', short: 'CPI-U, seas. adjusted',
    kind: 'index', unit: CPI_UNIT('seasonally adjusted'), axis: 'index:1982-1984=100:sa', zero: false,
    revised: 'BLS revises the seasonally adjusted figures of the last five years each February.',
    measure: 'The Consumer Price Index for All Urban Consumers, all items, U.S. city average, seasonally adjusted, 1982–84 = 100.',
    what: 'CPI-U with the usual seasonal swings in prices taken out, so that a month can be compared with the month before. It is what a fixed basket of goods and services bought by people who live in cities costs. It is an index on which the average of 1982 to 1984 is 100.',
    why: 'Inflation from one month to the next.',
    not_the_same_as: [{ id: 'cpi_u_nsa', title: 'Consumer prices (CPI-U), not seasonally adjusted', words: 'The same index before seasonal adjustment, which BLS does not revise.' }],
  }),
  blsSeries({
    id: 'cpi_core', code: 'CUSR0000SA0L1E', fred_id: 'CPILFESL', category: 'prices', program: 'Consumer Price Index',
    title: 'Consumer prices less food and energy (core CPI)', short: 'Core CPI',
    kind: 'index', unit: CPI_UNIT('seasonally adjusted'), axis: 'index:1982-1984=100:sa', zero: false,
    revised: 'BLS revises the seasonally adjusted figures of the last five years each February.',
    measure: 'The Consumer Price Index for All Urban Consumers, all items less food and energy, U.S. city average, seasonally adjusted, 1982–84 = 100.',
    what: 'CPI-U without food and energy, whose prices swing the most, seasonally adjusted. It is what the rest of the basket of goods and services bought by people who live in cities costs. It is an index on which the average of 1982 to 1984 is 100.',
    why: 'The trend of inflation without its most volatile parts.',
    not_the_same_as: [{ id: 'cpi_u', title: 'Consumer prices (CPI-U), seasonally adjusted', words: 'Every item, food and energy included.' }],
  }),
  blsSeries({
    id: 'cpi_medical', code: 'CUSR0000SAM', fred_id: 'CPIMEDSL', category: 'prices', program: 'Consumer Price Index',
    title: 'Consumer prices: medical care', short: 'CPI medical care',
    kind: 'index', unit: CPI_UNIT('seasonally adjusted'), axis: 'index:1982-1984=100:sa', zero: false,
    revised: 'BLS revises the seasonally adjusted figures of the last five years each February.',
    measure: 'The Consumer Price Index for All Urban Consumers, medical care, U.S. city average, seasonally adjusted, 1982–84 = 100.',
    what: 'The prices of medical goods and services, health insurance included, as part of CPI-U, seasonally adjusted. It prices what consumers pay themselves, directly or through their insurance premiums, not what employers, Medicare or Medicaid pay for them.',
    why: 'How fast the prices of medical care rise, beside what the government spends on health.',
    not_the_same_as: [
      { id: 'function.medicare', title: 'Medicare', words: 'Federal spending on Medicare: an amount in dollars, not a price.' },
      { id: 'function.health', title: 'Health', words: 'Federal spending on health other than Medicare: an amount in dollars, not a price.' },
    ],
  }),
];

/** BLS's jobs: three shares from the survey of households, three counts from the surveys of employers, and hourly pay. */
const JOB_SERIES = [
  blsSeries({
    id: 'unemployment', code: 'LNS14000000', fred_id: 'UNRATE', category: 'jobs', program: 'Current Population Survey',
    title: 'Unemployment rate', short: 'Unemployment rate',
    kind: 'rate', unit: SHARE('Percent of the labor force'), axis: 'percent:of_labor_force', zero: false,
    revised: 'BLS revises the seasonally adjusted figures of the last five years each January.',
    measure: 'Unemployed people as a percentage of the civilian labor force, 16 years and over, seasonally adjusted.',
    what: `The share of the labor force, everyone who has a job or is looking, that wants work and has none. That is people 16 and over without a job who looked for one in the past four weeks. ${SURVEY_HOUSEHOLDS}; seasonally adjusted.`,
    why: 'The most familiar measure of hard times; when it rises, receipts fall and the deficit widens.',
    facts: [POPULATION_CONTROLS],
    not_the_same_as: [{ id: 'payrolls', title: 'Jobs on nonfarm payrolls', words: 'A count of jobs from the survey of employers, not of people from the survey of households.' }],
  }),
  blsSeries({
    id: 'participation', code: 'LNS11300000', fred_id: 'CIVPART', category: 'jobs', program: 'Current Population Survey',
    title: 'Labor force participation rate', short: 'Participation rate',
    kind: 'rate', unit: SHARE('Percent of the population 16 and over'), axis: 'percent:of_population_16_over', zero: false,
    revised: 'BLS revises the seasonally adjusted figures of the last five years each January.',
    measure: 'The civilian labor force as a percentage of the civilian population 16 years and over outside institutions, seasonally adjusted.',
    what: `The share of people 16 and over, outside prisons, nursing homes and the armed forces, who have a job or are looking for one. ${SURVEY_HOUSEHOLDS}; seasonally adjusted.`,
    why: 'How much of the adult population is working or looking for work.',
    facts: [POPULATION_CONTROLS],
    not_the_same_as: [{ id: 'prime_epop', title: 'Employment-population ratio, ages 25 to 54', words: 'Only people aged 25 to 54, and only those with a job.' }],
  }),
  blsSeries({
    id: 'prime_epop', code: 'LNS12300060', fred_id: 'LNS12300060', category: 'jobs', program: 'Current Population Survey',
    title: 'Employment-population ratio, ages 25 to 54', short: 'Employed, ages 25–54',
    kind: 'rate', unit: SHARE('Percent of the population 25 to 54'), axis: 'percent:of_population_25_54', zero: false,
    revised: 'BLS revises the seasonally adjusted figures of the last five years each January.',
    measure: 'Employed people aged 25 to 54 as a percentage of the civilian population of that age outside institutions, seasonally adjusted.',
    what: `The share of people aged 25 to 54, outside prisons, nursing homes and the armed forces, who have a job. Leaving out younger and older people, it moves less with schooling and retirement. ${SURVEY_HOUSEHOLDS}; seasonally adjusted.`,
    why: 'How many people have work, measured so that the ageing of the population moves it less.',
    facts: [POPULATION_CONTROLS],
    not_the_same_as: [{ id: 'participation', title: 'Labor force participation rate', words: 'Everyone 16 and over, counting those looking for work as well as those with a job.' }],
  }),
  blsSeries({
    id: 'payrolls', code: 'CES0000000001', fred_id: 'PAYEMS', category: 'jobs', program: 'Current Employment Statistics',
    title: 'Jobs on nonfarm payrolls', short: 'Payroll jobs',
    kind: 'count', unit: THOUSANDS('Jobs'), axis: 'persons:sa', zero: true,
    revised: 'BLS revises each month in the two releases after its first, and the whole series once a year to a fuller count (its benchmark).',
    measure: 'All employees on nonfarm payrolls, in thousands, seasonally adjusted: jobs, so a person with two jobs counts twice.',
    what: `The number of jobs on the payrolls of employers outside farming, government included. It counts jobs, not people: someone with two jobs counts twice. ${SURVEY_EMPLOYERS}; seasonally adjusted, published in thousands.`,
    why: 'The broadest monthly count of jobs.',
    facts: [PRELIMINARY],
    not_the_same_as: [{ id: 'unemployment', title: 'Unemployment rate', words: 'From the survey of households, which counts people, not jobs.' }],
  }),
  blsSeries({
    id: 'federal_employees', code: 'CES9091000001', category: 'jobs', program: 'Current Employment Statistics',
    title: 'Federal government jobs (civilian)', short: 'Federal jobs',
    kind: 'count', unit: THOUSANDS('Jobs'), axis: 'persons:sa', zero: true,
    revised: 'BLS revises each month in the two releases after its first, and the whole series once a year to a fuller count (its benchmark).',
    measure: 'All employees of the federal government, civilian, in thousands, seasonally adjusted.',
    what: `The number of civilian jobs in the federal government, the Postal Service included and the armed forces not. ${SURVEY_EMPLOYERS}; seasonally adjusted, published in thousands.`,
    why: 'The size of the federal government\'s civilian workforce.',
    facts: [PRELIMINARY],
    not_the_same_as: [{ id: 'payrolls', title: 'Jobs on nonfarm payrolls', words: 'Every employer outside farming, the federal government among them.' }],
  }),
  blsSeries({
    id: 'job_openings', code: 'JTS000000000000000JOL', fred_id: 'JTSJOL', category: 'jobs', program: 'Job Openings and Labor Turnover Survey',
    title: 'Job openings', short: 'Job openings',
    // A level on one day, the month's last business day, which BLS keys by its month: a stock, so its point sits at the end of
    // the month, not the middle as a count over the month would.
    kind: 'stock', unit: THOUSANDS('Job openings'), axis: 'persons:sa', zero: true,
    revised: 'BLS revises each month in the release after its first, and the whole series once a year.',
    measure: 'Job openings on the last business day of the month, all nonfarm employers, in thousands, seasonally adjusted.',
    what: 'The number of jobs employers outside farming were trying to fill on the last business day of each month. From the Job Openings and Labor Turnover Survey, seasonally adjusted, published in thousands.',
    why: 'How hard employers are looking for workers, beside how many people are looking for work.',
    facts: ['A count on one day, the last business day of the month, not over the whole month. BLS gives it under the month, and its point sits at the month\'s end.', PRELIMINARY],
    not_the_same_as: [{ id: 'unemployment', title: 'Unemployment rate', words: 'People looking for work, from the survey of households.' }],
  }),
  blsSeries({
    id: 'hourly_earnings', code: 'CES0500000003', fred_id: 'CES0500000003', category: 'jobs', program: 'Current Employment Statistics',
    title: 'Average hourly earnings, private employees', short: 'Hourly earnings',
    kind: 'average', unit: { key: 'usd_per_hour', label: 'Dollars an hour', published_as: 'dollars', scale: 1, base: null, adjustment: 'seasonally adjusted', decimals: 2 }, axis: 'usd_per_hour', zero: true,
    revised: 'BLS revises each month in the two releases after its first, and the whole series once a year to a fuller count (its benchmark).',
    measure: 'Average hourly earnings of all employees on private nonfarm payrolls, in dollars of each month, seasonally adjusted.',
    what: `What employees of private employers outside farming earn an hour on average, before taxes, in dollars of each month, not adjusted for inflation. ${SURVEY_EMPLOYERS}; seasonally adjusted.`,
    why: 'What work pays; set beside consumer prices, whether pay keeps up.',
    facts: [PRELIMINARY],
    not_the_same_as: [{ id: 'cpi_u', title: 'Consumer prices (CPI-U), seasonally adjusted', words: 'Prices, which these earnings are not adjusted for.' }],
  }),
];

/** BEA's reference year (sources.mjs bea_series): real GDP is in chained dollars of it, and the GDP implicit price deflator is 100 in it. */
const BEA_YEAR = SOURCES.bea_series.reference_year;
const BEA_REVISED = 'As BEA\'s newest release saved here gives each quarter; BEA revises recent quarters in the following months and every quarter in its annual update. Earlier releases are kept.';

/**
 * A quarterly series as BEA publishes it, read from the same file as GDP and saved as bea_series (charts.mjs): `bea` names
 * the saved source, `table` the NIPA table whose line 1 it is.
 */
const beaSeries = ({ id, code, table, title, short, category, fred_id, kind, unit, axis, zero, measure, what, why, facts = [], not_the_same_as = [] }) => ({
  id, title, short, category, group: null,
  origin: 'publisher', ...BEA,
  program: `National Income and Product Accounts, Table ${table}, line 1`,
  compilers: [{ key: 'bea', name: 'BEA, National Income and Product Accounts', seam: 'BEA', ...BEA }],
  code, fred_id, measure, frequency: 'quarter', kind, unit, axis, zero, sign: 1, converts: [], projection: null, calc: null,
  revision: { rule: 'revised_by_publisher', words: BEA_REVISED },
  info: { what, why, facts, not_the_same_as },
  // Not catalog fields: each point is a quarter ("2026-Q3"), even for a rate; the saved source; and the table.
  period_format: 'quarter', bea: 'bea_series', table,
});

/**
 * BEA's implicit price deflator for GDP (Table 1.1.9): in the prices category. Not BEA's "GDP price index", which is its
 * chain-type index (A191RG, Table 1.1.4), close to this and not the same.
 */
const DEFLATOR = beaSeries({
  id: 'gdp_deflator', code: 'A191RD', table: '1.1.9', fred_id: 'GDPDEF', category: 'prices',
  title: 'GDP implicit price deflator', short: 'GDP deflator',
  kind: 'index', unit: { key: 'index', label: `Index, ${BEA_YEAR} = 100`, published_as: 'index', scale: 1, base: `${BEA_YEAR}=100`, adjustment: 'seasonally adjusted', decimals: 3 }, axis: `index:${BEA_YEAR}=100`, zero: false,
  measure: `The implicit price deflator for gross domestic product, ${BEA_YEAR} = 100, seasonally adjusted, by quarter.`,
  what: `The prices of everything produced in the United States, as an index on which ${BEA_YEAR} is 100. It is GDP in current dollars divided by real GDP, times 100. It covers what businesses invest and governments buy as well as what consumers buy, and leaves out imports. Seasonally adjusted; from BEA's newest release.`,
  why: 'Inflation across the whole economy, not only in what consumers buy.',
  not_the_same_as: [{ id: 'cpi_u', title: 'Consumer prices (CPI-U), seasonally adjusted', words: 'What people who live in cities pay, imports included, from BLS each month.' }],
});

/** BEA's real GDP and its growth: in the economy category, after GDP. */
const REAL_GDP = [
  beaSeries({
    id: 'gdp_real', code: 'A191RX', table: '1.1.6', fred_id: 'GDPC1', category: 'economy',
    title: `Real gross domestic product (chained ${BEA_YEAR} dollars)`, short: 'Real GDP',
    kind: 'flow', unit: { key: `usd_chained_${BEA_YEAR}`, label: `Chained ${BEA_YEAR} dollars a year, seasonally adjusted annual rate`, published_as: `millions of chained ${BEA_YEAR} dollars`, scale: 1e6, base: null, adjustment: 'seasonally adjusted annual rate', decimals: 0 }, axis: `usd_chained_${BEA_YEAR}:flow:quarter:saar`, zero: true,
    measure: `The economy's output in each calendar quarter with the effect of price changes taken out, in chained ${BEA_YEAR} dollars, at a seasonally adjusted annual rate.`,
    what: `The value of everything produced in the United States in each quarter with the effect of price changes taken out, in chained ${BEA_YEAR} dollars. It is at a seasonally adjusted annual rate: the quarter's output at the pace of a whole year. From BEA's newest release.`,
    why: 'Whether the economy is growing once inflation is set aside.',
    facts: ['Chained dollars do not add up: in BEA\'s tables the parts of real GDP in chained dollars need not sum to it.'],
    not_the_same_as: [{ id: 'gdp.quarterly', title: 'GDP, quarterly', words: 'In the dollars of each quarter, price changes included.' }],
  }),
  beaSeries({
    id: 'gdp_growth', code: 'A191RL', table: '1.1.1', fred_id: 'A191RL1Q225SBEA', category: 'economy',
    title: 'Real GDP growth (percent change at an annual rate)', short: 'Real GDP growth',
    kind: 'rate', unit: { key: 'percent', label: 'Percent change at an annual rate', published_as: 'percent', scale: 1, base: null, adjustment: 'seasonally adjusted annual rate', decimals: 1 }, axis: 'percent:change_saar', zero: false,
    measure: 'The percent change in real gross domestic product from the quarter before, at a seasonally adjusted annual rate.',
    what: 'How fast real GDP, the economy\'s output with the effect of price changes taken out, changed from the quarter before. It is a percentage at an annual rate: the change a whole year at that quarter\'s pace would bring. Seasonally adjusted; from BEA\'s newest release.',
    why: 'The headline growth figure: below zero, the economy shrank.',
    facts: ['An annual rate compounds the quarter\'s own change over four quarters; it is not the change from a year earlier.'],
    not_the_same_as: [{ id: 'gdp_real', title: 'Real gross domestic product', words: `The level whose change this is, in chained ${BEA_YEAR} dollars.` }],
  }),
];

/**
 * A monthly series as BEA publishes it in NipaDataM.txt, saved as bea_series_monthly (charts.mjs): `table` and `line` place it in
 * BEA's tables. Each point is a month ("2026-10").
 */
const beaMonthlySeries = ({ id, code, table, line, title, short, category, fred_id, kind, unit, axis, zero, measure, what, why, facts = [], not_the_same_as = [] }) => ({
  id, title, short, category, group: null,
  origin: 'publisher', ...BEA,
  program: `National Income and Product Accounts, Table ${table}, line ${line}`,
  compilers: [{ key: 'bea', name: 'BEA, National Income and Product Accounts (monthly)', seam: 'BEA', ...BEA }],
  code, fred_id, measure, frequency: 'month', kind, unit, axis, zero, sign: 1, converts: [], projection: null, calc: null,
  revision: { rule: 'revised_by_publisher', words: 'As BEA\'s newest release saved here gives each month; BEA revises recent months in the following months and every month in its annual update. Earlier releases are kept.' },
  info: { what, why, facts, not_the_same_as },
  // Not catalog fields: each point is a month; the saved source; and where it is in BEA's tables.
  period_format: 'month', beaMonthly: 'bea_series_monthly', table, line,
});

const PCE_UNIT = { key: 'index', label: `Index, ${BEA_YEAR} = 100`, published_as: 'index', scale: 1, base: `${BEA_YEAR}=100`, adjustment: 'seasonally adjusted', decimals: 3 };

/** BEA's monthly prices of personal consumption expenditures: in the prices category, after the GDP implicit price deflator. */
const PCE_SERIES = [
  beaMonthlySeries({
    id: 'pce_price', code: 'DPCERG', table: '2.8.4', line: '1', fred_id: 'PCEPI', category: 'prices',
    title: 'Prices of personal consumption expenditures (PCE)', short: 'PCE prices',
    kind: 'index', unit: PCE_UNIT, axis: `index:${BEA_YEAR}=100`, zero: false,
    measure: `The chain-type price index for personal consumption expenditures, ${BEA_YEAR} = 100, seasonally adjusted, by month.`,
    what: `The prices of what people buy and what is bought for them, such as the medical care employers' insurance and Medicare pay for. It is an index on which ${BEA_YEAR} is 100, seasonally adjusted. From BEA's monthly release on personal income and outlays.`,
    why: 'The measure of inflation the Federal Reserve states its goal in.',
    not_the_same_as: [{ id: 'cpi_u', title: 'Consumer prices (CPI-U), seasonally adjusted', words: 'What people who live in cities pay themselves, from BLS\'s survey of prices: a narrower basket, weighted differently.' }],
  }),
  beaMonthlySeries({
    id: 'pce_core', code: 'DPCCRG', table: '2.8.4', line: '25', fred_id: 'PCEPILFE', category: 'prices',
    title: 'PCE prices less food and energy (core PCE)', short: 'Core PCE prices',
    kind: 'index', unit: PCE_UNIT, axis: `index:${BEA_YEAR}=100`, zero: false,
    measure: `The chain-type price index for personal consumption expenditures excluding food and energy, ${BEA_YEAR} = 100, seasonally adjusted, by month.`,
    what: `The prices of personal consumption expenditures without food and energy, whose prices swing the most, as an index on which ${BEA_YEAR} is 100; seasonally adjusted. From BEA's monthly release on personal income and outlays.`,
    why: 'The trend of inflation as the Federal Reserve watches it.',
    not_the_same_as: [{ id: 'cpi_core', title: 'Consumer prices less food and energy (core CPI)', words: 'BLS\'s core index: a narrower basket, weighted differently.' }],
  }),
];

/** BEA's monthly income and saving: in the households category. */
const INCOME_SERIES = [
  beaMonthlySeries({
    id: 'real_dpi_per_person', code: 'A229RX', table: '2.6', line: '39', fred_id: 'A229RX0', category: 'households',
    title: `Real disposable income per person (chained ${BEA_YEAR} dollars)`, short: 'Real income per person',
    kind: 'flow', unit: { key: `usd_chained_${BEA_YEAR}`, label: `Chained ${BEA_YEAR} dollars a person, a year (seasonally adjusted annual rate)`, published_as: `chained ${BEA_YEAR} dollars`, scale: 1, base: null, adjustment: 'seasonally adjusted annual rate', decimals: 0 }, axis: `usd_chained_${BEA_YEAR}:flow:month:saar`, zero: true,
    measure: `Disposable personal income per person, with the effect of price changes taken out, in chained ${BEA_YEAR} dollars, at a seasonally adjusted annual rate, by month.`,
    what: `What people have left to spend or save after taxes, per person, with the effect of price changes taken out (in chained ${BEA_YEAR} dollars). It is at a seasonally adjusted annual rate: the month's income at the pace of a whole year. From BEA's monthly release on personal income and outlays.`,
    why: 'Whether people\'s incomes after taxes keep up with prices.',
    facts: ['Income includes what governments pay people, such as Social Security and other benefits, so it moves with federal payments as well as with pay.'],
  }),
  beaMonthlySeries({
    id: 'saving_rate', code: 'A072RC', table: '2.6', line: '35', fred_id: 'PSAVERT', category: 'households',
    title: 'Personal saving rate', short: 'Saving rate',
    kind: 'rate', unit: { key: 'percent', label: 'Percent of disposable personal income', published_as: 'percent', scale: 1, base: null, adjustment: 'seasonally adjusted annual rate', decimals: 1 }, axis: 'percent:of_disposable_income', zero: false,
    measure: 'Personal saving as a percentage of disposable personal income, at seasonally adjusted annual rates, by month.',
    what: 'The share of what people have after taxes that they do not spend: personal saving as a percentage of disposable personal income, seasonally adjusted. From BEA\'s monthly release on personal income and outlays.',
    why: 'How much of their income households put aside.',
  }),
];

// The Federal Reserve Board's series (sources.mjs fed_ddp and FED_DDP): its own name, and the words every one of them shares.
const FED_BOARD = { publisher: 'Board of Governors of the Federal Reserve System', publisher_short: 'Fed Board' };
const FED_KEPT = 'As the Board\'s data file of the release gives each value; the file is downloaded again whenever the Board changes it.';
const WEDNESDAY = 'A Wednesday\'s level, as the Board\'s weekly H.4.1 release gives it, not an average over the week.';

/**
 * A series as the Federal Reserve Board publishes it, from the saved data file of its release (charts.mjs): `release` names the
 * release (a FED_DDP key) and `code` the Board's series name, both pinned there.
 */
const fedSeries = ({ id, release, code, title, short, category, fred_id, frequency, kind, unit, axis, zero, period_format, revised, measure, what, why, facts = [], not_the_same_as = [] }) => ({
  id, title, short, category, group: null,
  origin: 'publisher', ...FED_BOARD,
  program: `${FED_DDP[release].title}, series ${code}`,
  compilers: [{ key: 'fed', name: `Federal Reserve Board, ${FED_DDP[release].title}`, seam: 'Federal Reserve Board', ...FED_BOARD }],
  code, fred_id, measure, frequency, kind, unit, axis, zero, sign: 1, converts: [], projection: null, calc: null,
  revision: { rule: revised ? 'revised_by_publisher' : 'as_last_revised', words: `${revised ? `${revised} ` : ''}${FED_KEPT}` },
  info: { what, why, facts, not_the_same_as },
  // Not catalog fields: how its points are keyed, and the release it is read from.
  period_format, fed: release,
});

const MILLIONS = (adjustment = null) => ({ key: 'usd', label: 'Dollars of each year', published_as: 'millions of dollars', scale: 1e6, base: null, adjustment, decimals: 0 });

/** The Federal Reserve's rate, balance sheet and the money stock: the category of its own. */
const FED_SERIES = [
  fedSeries({
    id: 'fed_funds', release: 'H15', code: 'RIFSPFF_N.M', fred_id: 'FEDFUNDS', category: 'fed',
    title: 'Federal funds effective rate (monthly average)', short: 'Fed funds rate',
    frequency: 'month', kind: 'rate', period_format: 'month', axis: 'percent:interest', zero: false,
    unit: { key: 'percent', label: 'Percent a year', published_as: 'percent', scale: 1, base: null, adjustment: null, decimals: 2 },
    measure: 'The effective federal funds rate, the average of its daily values over each month, in percent a year, as the Board\'s H.15 release gives it.',
    what: 'The interest rate at which banks lend each other overnight the money they hold at the Federal Reserve, averaged over each month. It is the rate the Federal Reserve steers to set monetary policy. From the Board\'s H.15 release.',
    why: 'The Federal Reserve\'s main lever on interest rates, and so on what new government borrowing costs.',
    not_the_same_as: [{ id: 'yield_3m', title: '3-month Treasury bill yield', words: 'What it costs the Treasury to borrow for three months in the market, not what banks charge each other overnight.' }],
  }),
  fedSeries({
    id: 'fed_assets', release: 'H41', code: 'RESPPA_N.WW', fred_id: 'WALCL', category: 'fed',
    title: 'Federal Reserve total assets (H.4.1)', short: 'Fed total assets',
    frequency: 'week', kind: 'stock', period_format: 'date', axis: 'usd:stock', zero: true, unit: MILLIONS(),
    measure: 'Total assets of the Federal Reserve Banks, consolidated, each Wednesday, in millions of dollars as published.',
    what: 'Everything the Federal Reserve Banks own, chiefly Treasury securities, mortgage-backed securities and loans, each Wednesday: the size of the Federal Reserve\'s balance sheet. From the Board\'s weekly H.4.1 release.',
    why: 'It grows when the Federal Reserve buys securities or lends, and shrinks when it lets them run off.',
    facts: [WEDNESDAY],
  }),
  fedSeries({
    id: 'fed_treasuries', release: 'H41', code: 'RESPPALGUM_N.WW', fred_id: 'TREAST', category: 'fed',
    title: 'Treasury securities held by the Federal Reserve (H.4.1)', short: 'Fed: Treasuries held',
    frequency: 'week', kind: 'stock', period_format: 'date', axis: 'usd:stock', zero: true, unit: MILLIONS(),
    measure: 'U.S. Treasury securities held outright by the Federal Reserve Banks, each Wednesday, in millions of dollars as published.',
    what: 'The Treasury securities the Federal Reserve Banks own outright, each Wednesday: the part of the government\'s debt the central bank holds. From the Board\'s weekly H.4.1 release.',
    why: 'How much of the debt owed outside the government the Federal Reserve holds.',
    facts: [WEDNESDAY, 'Where a fiscal year closes on a Wednesday, OpenGov checks this against the Federal Reserve\'s holdings it calculates from Treasury\'s figures, within $0.1 billion.'],
    not_the_same_as: [{ id: 'fed_holdings', title: 'Held by the Federal Reserve (calculated)', words: 'OpenGov\'s figure for the close of each fiscal year, from Treasury\'s Table OFS-2 and Debt to the Penny; this is the Board\'s own, each Wednesday.' }],
  }),
  fedSeries({
    id: 'fed_remittances', release: 'H41', code: 'RESPPLLOP_N.WW', fred_id: 'RESPPLLOPNWW', category: 'fed',
    title: 'Federal Reserve earnings owed to the Treasury (H.4.1)', short: 'Fed: owed to Treasury',
    frequency: 'week', kind: 'stock', period_format: 'date', axis: 'usd:stock', zero: true, unit: MILLIONS(),
    measure: 'Earnings remittances due to the U.S. Treasury, a liability of the Federal Reserve Banks, each Wednesday, in millions of dollars as published.',
    what: 'What the Federal Reserve Banks owe the Treasury from their earnings, each Wednesday. They pay the Treasury their earnings beyond their costs, dividends and capital. Below zero is a deferred asset. It is what earnings must make up, after a time when they did not cover those, before payments to the Treasury resume. From the Board\'s weekly H.4.1 release.',
    why: 'Why the Federal Reserve\'s payments to the Treasury, a receipt of the budget, stop or resume.',
    facts: [WEDNESDAY],
    not_the_same_as: [{ id: 'receipts.miscellaneous_receipts', title: 'Miscellaneous receipts', words: 'What the Treasury received in each fiscal year, the Federal Reserve\'s payments among it: money paid, not what is owed on a Wednesday.' }],
  }),
  fedSeries({
    id: 'm2', release: 'H6', code: 'M2.M', fred_id: 'M2SL', category: 'fed',
    title: 'Money stock M2 (seasonally adjusted)', short: 'Money stock M2',
    frequency: 'month', kind: 'average', period_format: 'month', axis: 'usd:stock:sa', zero: true,
    unit: { key: 'usd', label: 'Dollars of each year, seasonally adjusted', published_as: 'billions of dollars', scale: 1e9, base: null, adjustment: 'seasonally adjusted', decimals: 1 },
    revised: 'The Board revises recent months, and the seasonal adjustment, in later releases.',
    measure: 'The money stock M2, the average over each month, seasonally adjusted, in billions of dollars as published.',
    what: 'The money people and businesses hold: currency, checking and savings deposits, small time deposits and retail money market funds. It is the average over each month, seasonally adjusted. From the Board\'s H.6 release.',
    why: 'How much money there is to spend.',
  }),
];

/** The Board's industrial production (economy), household credit and net worth (households), and the dollar (trade). */
const INDPRO = fedSeries({
  id: 'indpro', release: 'G17', code: 'IP.B50001.S', fred_id: 'INDPRO', category: 'economy',
  title: 'Industrial production (total index)', short: 'Industrial production',
  frequency: 'month', kind: 'index', period_format: 'month', axis: 'index:2022=100', zero: false,
  unit: { key: 'index', label: 'Index, 2022 = 100', published_as: 'index', scale: 1, base: '2022=100', adjustment: 'seasonally adjusted', decimals: 4 },
  revised: 'The Board revises recent months in each release, and the whole series in its annual revision.',
  measure: 'The index of industrial production, total, 2022 = 100, seasonally adjusted, by month.',
  what: 'The output of the nation\'s factories, mines and electric and gas utilities each month, as an index on which 2022 is 100, seasonally adjusted. From the Board\'s G.17 release.',
  why: 'A monthly reading of the goods side of the economy, sooner than GDP.',
});
const HOUSEHOLD_SERIES = [
  fedSeries({
    id: 'consumer_credit', release: 'G19', code: 'DTCTL.M', fred_id: 'TOTALSL', category: 'households',
    title: 'Consumer credit outstanding (seasonally adjusted)', short: 'Consumer credit',
    frequency: 'month', kind: 'stock', period_format: 'date', axis: 'usd:stock:sa', zero: true,
    unit: { key: 'usd', label: 'Dollars of each year, seasonally adjusted', published_as: 'millions of dollars', scale: 1e6, base: null, adjustment: 'seasonally adjusted', decimals: 2 },
    revised: 'The Board revises recent months in later releases.',
    measure: 'Total consumer credit owned and securitized, outstanding at the end of each month, seasonally adjusted, in millions of dollars as published.',
    what: 'What people owe on credit cards, car loans, student loans and other personal loans, mortgages not counted, at the end of each month, seasonally adjusted. From the Board\'s G.19 release.',
    why: 'How much households borrow to spend.',
  }),
  fedSeries({
    id: 'debt_service', release: 'DSR', code: 'DSR_RATIO', fred_id: 'TDSP', category: 'households',
    title: 'Household debt service ratio', short: 'Debt service ratio',
    frequency: 'quarter', kind: 'rate', period_format: 'quarter', axis: 'percent:debt_service_of_income', zero: false,
    unit: { key: 'percent', label: 'Percent of disposable personal income, seasonally adjusted', published_as: 'percent', scale: 1, base: null, adjustment: 'seasonally adjusted', decimals: 2 },
    measure: 'Households\' required payments on mortgages and consumer debt in each quarter as a percentage of their disposable personal income in the quarter, seasonally adjusted, as the Board publishes it.',
    what: 'The share of households\' income after taxes that goes to the payments due on their debts each quarter. The debts are mortgages, and consumer debt such as car loans, student loans and credit cards. Seasonally adjusted. From the Board\'s Household Debt Service Ratios release.',
    why: 'How heavily debt weighs on household budgets.',
    facts: [
      'The Board measures the payments due from credit bureau data, from 2005. Its earlier series, by another method from 1980 through 2024, is not drawn here; the Board no longer updates it.',
      'Mortgage payments include property taxes and insurance paid with them (escrow).',
      'The income is disposable personal income as the Bureau of Economic Analysis publishes it in the national accounts.',
    ],
    not_the_same_as: [{ id: 'saving_rate', title: 'Personal saving rate', words: 'Also a percentage of disposable personal income: the part saved, not the part owed on debts.' }],
  }),
  fedSeries({
    id: 'net_worth', release: 'Z1', code: 'FL152090005.Q', fred_id: 'TNWBSHNO', category: 'households',
    title: 'Household net worth (Financial Accounts, Z.1)', short: 'Household net worth',
    frequency: 'quarter', kind: 'stock', period_format: 'date', axis: 'usd:stock', zero: true, unit: MILLIONS('not seasonally adjusted'),
    revised: 'The Board revises earlier quarters in each quarterly release.',
    measure: 'Net worth of households and nonprofit organizations at the end of each quarter, in millions of dollars as published.',
    what: 'What households and nonprofit organizations own, such as homes, businesses, stocks, bonds, deposits and pension entitlements, minus what they owe, at each quarter\'s end. From the Board\'s Financial Accounts of the United States (Z.1).',
    why: 'Household wealth, beside what the government owes.',
    facts: ['Before 1952 the Board gives one figure a year, at its end.'],
  }),
];
const DOLLAR = fedSeries({
  id: 'dollar_index', release: 'H10', code: 'JRXWTFB_N.B', fred_id: 'DTWEXBGS', category: 'trade',
  title: 'Nominal broad dollar index (H.10)', short: 'Dollar index',
  frequency: 'day', kind: 'index', period_format: 'date', axis: 'index:2006-01=100', zero: false,
  unit: { key: 'index', label: 'Index, January 2006 = 100', published_as: 'index', scale: 1, base: 'January 2006=100', adjustment: null, decimals: 4 },
  measure: 'The nominal broad dollar index, each business day, January 2006 = 100, as the Board\'s H.10 release gives it.',
  what: 'The value of the dollar against the currencies of the United States\' main trading partners each business day, each weighted by its trade. It is an index on which January 2006 is 100. Above 100, a dollar buys more of those currencies than it did then. From the Board\'s H.10 release.',
  why: 'A stronger dollar makes imports cheaper and exports dearer.',
  facts: ['The Board publishes H.10 weekly, with a value for each business day of the week before.', 'Days the Board gives no value for (it marks them ND: the markets were closed) are left out.'],
});

/** Treasury's cash at the Federal Reserve each business day (sources.mjs dts_cash): in the debt category. */
const TREASURY_CASH = {
  id: 'treasury_cash', title: 'Treasury\'s cash at the Federal Reserve (daily)', short: 'Treasury cash', category: 'debt', group: null,
  origin: 'publisher', ...TREASURY,
  program: 'Daily Treasury Statement, Table I (Operating Cash Balance), Treasury General Account',
  compilers: [{ key: 'treasury', name: 'Daily Treasury Statement, Table I', seam: 'Treasury', ...TREASURY }],
  code: null, fred_id: null,
  measure: 'The closing balance of the Treasury General Account, Treasury\'s account at the Federal Reserve, each business day, in millions of dollars as published.',
  frequency: 'day', kind: 'stock', unit: MILLIONS(), axis: 'usd:stock', zero: true, sign: 1, converts: [], projection: null, calc: null,
  revision: { rule: 'not_revised', words: 'Each day as the Daily Treasury Statement gives it. The current year is downloaded again on every run, and the year before through January. An earlier year is downloaded once and then kept as saved.' },
  info: {
    what: 'The money in Treasury\'s account at the Federal Reserve, the Treasury General Account, at the close of each business day. From Table I of the Daily Treasury Statement. Taxes and borrowing flow into it, and the government\'s payments out of it.',
    why: 'The government\'s cash on hand: it runs down when the debt limit binds and is rebuilt when borrowing resumes.',
    facts: [
      'Until 2012 Treasury also kept cash in Tax and Loan Note accounts at banks. From 2008 to 2022 it also kept some in an account for the Supplementary Financing Program. Neither is counted here.',
      'Table I named this account "Federal Reserve Account" until September 2021. From 18 April 2022 it gives the account\'s opening balance, deposits, withdrawals and closing balance.',
    ],
    not_the_same_as: [{ id: null, title: 'FRED\'s WTREGEN', words: 'The Federal Reserve\'s H.4.1 figure for the same account: an average over the week ending each Wednesday, not each day\'s close.' }],
  },
  // Not catalog fields: each point is a day, read from the saved years of the Daily Treasury Statement.
  period_format: 'date', dts: 'dts_cash',
};

// The Census Bureau's series (sources.mjs census_indicators, CENSUS_INDICATORS; census_income) and FHFA's (fhfa_hpi).
const CENSUS_KEPT = 'As the Census Bureau\'s data set of the release gives each value when last downloaded, which is on every run.';

/**
 * A series as the Census Bureau publishes it in the data set of one of its releases (charts.mjs): `program` names the release (a
 * CENSUS_INDICATORS key), whose one pinned series it is. `compiler` names who compiles it, where that is more than the Census Bureau.
 */
const censusSeries = ({ id, program, title, short, category, fred_id, frequency, kind, unit, axis, zero, period_format, revised, compiler = 'Census Bureau', measure, what, why, facts = [], not_the_same_as = [] }) => ({
  id, title, short, category, group: null,
  origin: 'publisher', ...CENSUS,
  program: `${CENSUS_INDICATORS[program].title}, data set ${program}`,
  compilers: [{ key: 'census', name: `${compiler}, ${CENSUS_INDICATORS[program].title}`, seam: 'Census Bureau', ...CENSUS }],
  code: censusIdentifier(program, CENSUS_INDICATORS[program].series[0]), fred_id, measure, frequency, kind, unit, axis, zero, sign: 1, converts: [], projection: null, calc: null,
  revision: { rule: 'revised_by_publisher', words: `${revised} ${CENSUS_KEPT}` },
  info: { what, why, facts, not_the_same_as },
  // Not catalog fields: how its points are keyed, and the release it is read from.
  period_format, census: program,
});

/** What stores and restaurants sell, and the homes builders start: in the economy category, after industrial production. */
const CENSUS_ECONOMY = [
  censusSeries({
    id: 'retail_sales', program: 'MARTS', fred_id: 'RSAFS', category: 'economy',
    title: 'Retail and food services sales', short: 'Retail sales',
    frequency: 'month', kind: 'flow', period_format: 'month', axis: 'usd:flow:month:sa', zero: true,
    unit: { key: 'usd', label: 'Dollars of each month, seasonally adjusted', published_as: 'millions of dollars', scale: 1e6, base: null, adjustment: 'seasonally adjusted', decimals: 0 },
    revised: 'The Census Bureau revises the newest months in its following releases, and earlier months and its seasonal adjustment once a year.',
    measure: 'Sales of retail and food services businesses in each month, in millions of dollars as published, adjusted for seasonal variation and for holiday and trading-day differences, not for price changes.',
    what: 'What stores, gasoline stations, online sellers, restaurants and bars sold each month, in dollars of each month. It is adjusted for the usual seasonal swings and for holiday and trading-day differences, but not for price changes. From the Census Bureau\'s Advance Monthly Sales for Retail and Food Services.',
    why: 'A monthly reading of what consumers spend on goods and meals out, ahead of BEA\'s figures.',
    facts: [
      'The newest month is an advance estimate from a smaller sample of businesses. The Census Bureau replaces it in the following months with estimates from its full Monthly Retail Trade Survey.',
      'Services other than food and drink, such as rent, health care and travel, are not counted.',
    ],
    not_the_same_as: [{ id: 'cpi_u', title: 'Consumer prices (CPI-U), seasonally adjusted', words: 'Prices, which these sales are not adjusted for: sales rise when prices do, even if no more is bought.' }],
  }),
  censusSeries({
    id: 'housing_starts', program: 'RESCONST', fred_id: 'HOUST', category: 'economy',
    title: 'Housing starts (privately owned, annual rate)', short: 'Housing starts',
    frequency: 'month', kind: 'flow', period_format: 'month', axis: 'housing_units:flow:month:saar', zero: true,
    unit: { key: 'housing_units', label: 'Homes a year, seasonally adjusted annual rate', published_as: 'thousands of housing units', scale: 1e3, base: null, adjustment: 'seasonally adjusted annual rate', decimals: 0 },
    revised: 'The Census Bureau revises the newest months in its following releases, and its seasonal adjustment once a year.',
    measure: 'New privately owned housing units started in each month, in thousands as published, at a seasonally adjusted annual rate.',
    what: 'How many new homes builders started each month, each apartment counted as a home. It is at a seasonally adjusted annual rate: the month\'s starts at the pace of a whole year. Homes built by governments are not counted. From the Census Bureau\'s New Residential Construction release.',
    why: 'Building moves early with interest rates and the economy; it slows before downturns and picks up before recoveries.',
    facts: ['Estimated from a sample, so a month\'s change can be within its margin of error, which the Census Bureau gives in its release.'],
  }),
];

/** The middle household's income and how many households own their home: in the households category. */
const CENSUS_HOUSEHOLDS = [
  {
    id: 'median_income', title: 'Median household income (dollars of each year)', short: 'Median household income', category: 'households', group: null,
    origin: 'publisher', ...CENSUS,
    program: `Historical Income Tables: Households, Table H-5, ${INCOME_TABLE.block}, ${INCOME_TABLE.median}, ${INCOME_TABLE.current}`,
    compilers: [{ key: 'census', name: 'Census Bureau, Historical Income Tables, Table H-5', seam: 'Census Bureau', ...CENSUS }],
    code: 'H-5', fred_id: 'MEHOINUSA646N',
    measure: 'The money income before taxes of the household in the middle of all households ranked by income, in each calendar year, in dollars of that year.',
    frequency: 'year', kind: 'average',
    unit: { key: 'usd', label: 'Dollars of each year', published_as: 'dollars', scale: 1, base: null, adjustment: null, decimals: 0 },
    axis: 'usd:average', zero: true, sign: 1, converts: [], projection: null, calc: null,
    revision: { rule: 'revised_by_publisher', words: 'Each September the Census Bureau adds the year before to its table, and can restate earlier years; OpenGov downloads the table on every run.' },
    info: {
      what: 'The income of the household in the middle: half of all households had more, half less. Money income before taxes, in dollars of each year, not adjusted for inflation. From the Census Bureau\'s Current Population Survey, whose Annual Social and Economic Supplement asks households early each year about the year before.',
      why: 'How a typical household\'s income has moved, beside prices and the budget.',
      facts: [
        'Money income leaves out the taxes households pay and the benefits they receive in kind, such as food assistance and health insurance.',
        'The Census Bureau\'s own headline compares years in the dollars of the newest year. This line gives each year in its own dollars, as the table also does.',
      ],
      not_the_same_as: [{ id: 'real_dpi_per_person', title: 'Real disposable income per person', words: 'BEA\'s average, after taxes, per person, with price changes taken out; this is the Census Bureau\'s middle household, before taxes, in dollars of each year.' }],
    },
    // Not catalog fields: each point is a year, read from the saved Table H-5.
    period_format: 'year', income: true,
  },
  censusSeries({
    id: 'homeownership_rate', program: 'HV', fred_id: 'RHORUSQ156N', category: 'households',
    title: 'Homeownership rate', short: 'Homeownership rate',
    frequency: 'quarter', kind: 'rate', period_format: 'quarter', axis: 'percent:of_occupied_homes', zero: false,
    unit: { key: 'percent', label: 'Percent of occupied homes', published_as: 'percent', scale: 1, base: null, adjustment: 'not seasonally adjusted', decimals: 1 },
    revised: 'The Census Bureau revises its housing estimates when the population estimates they are controlled to change, as the data set\'s own notes say.',
    measure: 'Owner-occupied housing units as a percentage of all occupied housing units, each quarter, not seasonally adjusted.',
    what: 'The share of households that own the home they live in, each quarter: owner-occupied homes as a percentage of all occupied homes, not seasonally adjusted. From the Census Bureau\'s Housing Vacancies and Homeownership survey, part of the Current Population Survey.',
    why: 'How widely the country\'s main form of household wealth is held.',
    facts: ['Estimated from a sample, so a quarter\'s change can be within its margin of error, which the Census Bureau gives in its release.', 'The Census Bureau also publishes a seasonally adjusted rate, which is not drawn here.'],
  }),
];

/** Exports minus imports of goods and services: in the trade category, after the dollar. */
const TRADE_BALANCE = censusSeries({
  id: 'trade_balance', program: 'FTD', fred_id: 'BOPGSTB', category: 'trade', compiler: 'Census Bureau and BEA',
  title: 'Trade balance, goods and services', short: 'Trade balance',
  frequency: 'month', kind: 'flow', period_format: 'month', axis: 'usd:flow:month:sa', zero: true,
  unit: { key: 'usd', label: 'Dollars of each month, seasonally adjusted', published_as: 'millions of dollars', scale: 1e6, base: null, adjustment: 'seasonally adjusted', decimals: 0 },
  revised: 'The Census Bureau and BEA revise the months before the newest in each release, and earlier years once a year.',
  measure: 'Exports minus imports of goods and services in each month, on a balance-of-payments basis, in millions of dollars as published, seasonally adjusted; below zero is a deficit.',
  what: 'What the United States sold abroad minus what it bought from abroad each month, goods and services together. Seasonally adjusted, and not adjusted for price changes. Below zero, imports were larger: a trade deficit. From U.S. International Trade in Goods and Services, which the Census Bureau and BEA publish together.',
  why: 'What the country buys from abroad beyond what it sells is matched by money it takes in from abroad, the government\'s borrowing included.',
  facts: ['The Census Bureau compiles the goods, from customs records; BEA compiles the services, and adjusts the goods to a balance-of-payments basis.'],
  not_the_same_as: [{ id: 'dollar_index', title: 'Nominal broad dollar index', words: 'The value of the dollar against trading partners\' currencies, which moves what imports and exports cost.' }],
});

/** FHFA's house price index: in the prices category, after BEA's prices. */
const HOUSE_PRICES = {
  id: 'house_prices', title: 'House prices (FHFA purchase-only index)', short: 'House prices (FHFA)', category: 'prices', group: null,
  origin: 'publisher', ...FHFA,
  program: 'FHFA House Price Index®, purchase-only, United States, monthly',
  compilers: [{ key: 'fhfa', name: 'FHFA House Price Index®', seam: 'FHFA', ...FHFA }],
  code: Object.values(FHFA_HPI.pick).filter((v) => v !== FHFA_HPI.pick.level && v !== FHFA_HPI.pick.place_name).join('/'), fred_id: 'HPIPONM226S',
  measure: 'The FHFA House Price Index for the United States, purchase-only, each month, seasonally adjusted, January 1991 = 100.',
  frequency: 'month', kind: 'index',
  unit: { key: 'index', label: 'Index, January 1991 = 100', published_as: 'index', scale: 1, base: 'January 1991=100', adjustment: 'seasonally adjusted', decimals: 2 },
  axis: 'index:1991-01=100', zero: false, sign: 1, converts: [], projection: null, calc: null,
  revision: { rule: 'revised_by_publisher', words: 'FHFA estimates the whole index again with each monthly release, as new sales are matched with earlier sales of the same houses. Earlier months therefore move a little. Each month is as FHFA\'s master file gave it when last downloaded, which is on every run.' },
  info: {
    what: 'How the prices of single-family houses have moved each month, as an index on which January 1991 is 100, seasonally adjusted. Built from repeat sales of the same houses with mortgages that Fannie Mae or Freddie Mac bought or guaranteed. From the Federal Housing Finance Agency\'s FHFA House Price Index®.',
    why: 'What it costs to buy a home, and what households\' largest asset is worth.',
    facts: [
      'Houses bought with cash or with other mortgages are not counted.',
      'FHFA House Price Index® is FHFA\'s registered mark; OpenGov names it only to say where the numbers come from.',
    ],
    not_the_same_as: [{ id: 'cpi_u', title: 'Consumer prices (CPI-U), seasonally adjusted', words: 'CPI-U counts what housing costs to live in, rents and what owners would pay as rent, not what houses sell for.' }],
  },
  // Not catalog fields: each point is a month, read from the saved master file.
  period_format: 'month', fhfa: true,
};

/** Treasury's par yield curves (sources.mjs ust_yields and ust_real_yields): what each is called, and the words every yield shares. */
const PAR = { ust_yields: 'Daily Treasury Par Yield Curve Rates', ust_real_yields: 'Daily Treasury Par Real Yield Curve Rates' };
const YIELD_UNIT = { key: 'percent', label: 'Percent a year', published_as: 'percent', scale: 1, base: null, adjustment: null, decimals: 2 };
const SPREAD_UNIT = { key: 'percentage_points', label: 'Percentage points', published_as: 'percent', scale: 1, base: null, adjustment: null, decimals: 2 };
const YIELDS_KEPT = 'Each day as Treasury\'s file for its calendar year gave it when last downloaded. The current year\'s file is read on every run, and the year before\'s through January. An earlier year\'s is read once and then kept as saved, so a later correction to it would not be picked up.';
const QUOTES = 'Treasury fits the curve each business day to indicative bid prices (quotes, not trades) of its most recently auctioned securities. The Federal Reserve Bank of New York gathers them near 3:30 p.m.';
const MONOTONE = 'On 6 December 2021 Treasury changed how it fits the curve (to a monotone convex spline). It did not recalculate the yields before then, which remain official.';
const FLOOR = 'Treasury does not let the nominal curve go below zero: a maturity that traded below zero is published as 0.00.';

/**
 * A daily yield as Treasury publishes it, from its curve's yearly files (charts.mjs): `ust` names the saved source, and `code`
 * the column, exactly as Treasury heads it.
 */
const treasuryYield = ({ id, ust, code, title, short, fred_id, measure, what, why, facts, not_the_same_as = [] }) => ({
  id, title, short, category: 'market', group: null,
  origin: 'publisher', ...TREASURY,
  program: `${PAR[ust]}, column "${code}"`,
  compilers: [{ key: 'treasury', name: `Treasury, ${PAR[ust]}`, seam: 'Treasury', ...TREASURY }],
  code, fred_id, measure, frequency: 'day', kind: 'rate', unit: YIELD_UNIT, axis: 'percent:interest', zero: false, sign: 1, converts: [], projection: null, calc: null,
  revision: { rule: 'not_revised', words: `Treasury did not recalculate earlier yields when it changed how it fits the curve. ${YIELDS_KEPT}` },
  info: { what, why, facts, not_the_same_as },
  // Not catalog fields: each point is a day ("2026-12-11"), and the saved source it is read from.
  period_format: 'date', ust,
});

/**
 * A difference of two of Treasury's daily yields, calculated by OpenGov on the days both are published (charts.mjs):
 * calc.from names the two series, the first minus the second.
 */
const yieldSpread = ({ id, title, short, from, how, measure, what, why, facts = [], not_the_same_as = [] }) => ({
  id, title, short, category: 'market', group: null,
  origin: 'calculated', publisher: `${OPENGOV}, from ${TREASURY.publisher} figures`, publisher_short: OPENGOV,
  program: `${[...new Set(from.map((f) => SERIES_UST[f]))].map((u) => PAR[u]).join(' and ')}: one yield minus another`,
  compilers: [{ key: 'calculated', name: 'Calculated by OpenGov from Treasury\'s par yield curves', seam: 'OpenGov', ...TREASURY, publisher_short: OPENGOV }],
  code: null, fred_id: null, measure, frequency: 'day', kind: 'rate', unit: SPREAD_UNIT, axis: 'percentage_points:spread', zero: false, sign: 1, converts: [], projection: null,
  calc: { how, from },
  revision: { rule: 'not_revised', words: 'Calculated by OpenGov from the two yields as saved, so it changes only when one of them does.' },
  info: { what, why, facts: ['A day on which either yield is not published has no value.', ...facts], not_the_same_as },
  // Not catalog fields: each point is a day; and it is a difference of two yields (charts.mjs).
  period_format: 'date', spread: true,
});

/** Which curve each daily yield is read from, for the spreads' words. */
const SERIES_UST = { yield_3m: 'ust_yields', yield_2y: 'ust_yields', yield_10y: 'ust_yields', real_yield_10y: 'ust_real_yields' };

/** Treasury's daily yields, then the two differences OpenGov calculates from them: the Market interest rates category. */
const MARKET_SERIES = [
  treasuryYield({
    id: 'yield_3m', ust: 'ust_yields', code: '3 Mo', fred_id: 'DGS3MO',
    title: '3-month Treasury bill yield (par yield curve)', short: '3-month yield',
    measure: 'The yield on a 3-month Treasury bill, read from Treasury\'s par yield curve each business day, in percent a year on a bond-equivalent basis.',
    what: 'What a new 3-month Treasury bill yields in the market, each business day: Treasury\'s par yield curve read at 3 months. It is a bond-equivalent yield, comparable with a note\'s coupon, not the discount rate at which bills are quoted.',
    why: 'What it costs the government to borrow for three months today.',
    facts: [QUOTES, FLOOR, MONOTONE],
    not_the_same_as: [
      { id: null, title: 'FRED\'s TB3MS', words: 'The Federal Reserve\'s rate on 3-month bills in the secondary market, averaged over each month. It is on a discount basis, which reads lower than a bond-equivalent yield.' },
      { id: 'rates.bills', title: 'Average interest rate on Treasury bills', words: 'What the bills outstanding pay on average at the end of each month, at the rates they were sold at. This is the market yield on a new bill each day.' },
    ],
  }),
  treasuryYield({
    id: 'yield_2y', ust: 'ust_yields', code: '2 Yr', fred_id: 'DGS2',
    title: '2-year Treasury note yield (par yield curve)', short: '2-year yield',
    measure: 'The yield on a 2-year Treasury note sold at its face value, read from Treasury\'s par yield curve each business day, in percent a year.',
    what: 'What a new 2-year Treasury note would yield if sold at its face value, each business day: Treasury\'s par yield curve read at 2 years.',
    why: 'It moves closely with where markets expect short-term interest rates to be over the next two years.',
    facts: [QUOTES, FLOOR, MONOTONE],
    not_the_same_as: [{ id: 'rates.notes', title: 'Average interest rate on Treasury notes', words: 'What the notes outstanding pay on average at the end of each month, at the rates they were sold at. This is the market yield on a new 2-year note each day.' }],
  }),
  treasuryYield({
    id: 'yield_10y', ust: 'ust_yields', code: '10 Yr', fred_id: 'DGS10',
    title: '10-year Treasury note yield (par yield curve)', short: '10-year yield',
    measure: 'The yield on a 10-year Treasury note sold at its face value, read from Treasury\'s par yield curve each business day, in percent a year.',
    what: 'What a new 10-year Treasury note would yield if sold at its face value, each business day: Treasury\'s par yield curve read at 10 years.',
    why: 'The benchmark long-term rate: what it costs the government to borrow for ten years today.',
    facts: [QUOTES, FLOOR, MONOTONE],
    not_the_same_as: [
      { id: 'rates.marketable', title: 'Average interest rate on marketable securities', words: 'What the marketable debt outstanding pays on average at the end of each month, at the rates it was sold at. This is the market yield on a new 10-year note each day.' },
      { id: 'real_yield_10y', title: '10-year real yield', words: 'The yield above inflation on a 10-year Treasury Inflation-Protected Security.' },
    ],
  }),
  treasuryYield({
    id: 'real_yield_10y', ust: 'ust_real_yields', code: '10 YR', fred_id: 'DFII10',
    title: '10-year real yield (TIPS, par real yield curve)', short: '10-year real yield',
    measure: 'The real yield on a 10-year Treasury Inflation-Protected Security, read from Treasury\'s par real yield curve each business day, in percent a year above inflation.',
    what: 'What a 10-year Treasury Inflation-Protected Security (TIPS) yields above inflation, each business day: Treasury\'s par real yield curve read at 10 years. Below zero, investors accepted a return below inflation.',
    why: 'The cost of borrowing for ten years once inflation is taken out.',
    facts: [
      'Treasury fits the curve each business day to indicative bid prices (quotes, not trades) of its most recently auctioned TIPS. The Federal Reserve Bank of New York gathers them near 3:30 p.m.',
      'Treasury began publishing this curve on 2 January 2004, with a year of earlier yields.',
      'From 1 December 2008 Treasury fits the curve to the most recently auctioned TIPS rather than to all of them. It did not recalculate the yields of September to November 2008, which remain official.',
    ],
    not_the_same_as: [{ id: 'yield_10y', title: '10-year Treasury note yield', words: 'The yield on an ordinary 10-year note, before inflation.' }],
  }),
  yieldSpread({
    id: 'spread_10y_2y', from: ['yield_10y', 'yield_2y'],
    title: '10-year minus 2-year Treasury yield (calculated)', short: '10-year minus 2-year',
    how: '10-year par yield minus 2-year par yield, on days both are published',
    measure: 'Treasury\'s 10-year par yield minus its 2-year par yield on each business day both are published, in percentage points.',
    what: 'How much more a new 10-year Treasury note yields than a new 2-year note each business day, in percentage points. It is Treasury\'s 10-year par yield minus its 2-year, calculated by OpenGov. Below zero, the curve is inverted: borrowing for two years costs more than for ten.',
    why: 'The slope of the yield curve in one number.',
  }),
  yieldSpread({
    id: 'breakeven_10y', from: ['yield_10y', 'real_yield_10y'],
    title: '10-year breakeven inflation (calculated)', short: '10-year breakeven',
    how: '10-year par yield minus 10-year par real yield, on days both are published',
    measure: 'Treasury\'s 10-year par yield minus its 10-year par real yield on each business day both are published, in percentage points.',
    what: 'Treasury\'s 10-year par yield minus its 10-year real (TIPS) par yield each business day, in percentage points, calculated by OpenGov. It is the inflation over ten years at which the two would pay the same. Often read as the inflation markets expect, it also moves with what investors ask for bearing inflation risk and for holding TIPS, which trade less.',
    why: 'What markets price in for inflation over the next ten years.',
    facts: ['The two yields come from two curves Treasury fits apart, the nominal and the real.'],
    not_the_same_as: [{ id: 'cpi_u', title: 'Consumer prices (CPI-U), seasonally adjusted', words: 'Inflation as measured, month by month; this is a market price for inflation expected over ten years.' }],
  }),
];

/** Every series that can be built, in display order within its category and group. charts.mjs lists those that have points. */
export const SERIES = [
  budget({
    id: 'receipts', title: 'Money in (federal receipts)', short: 'Money in', table: '1.1', fred_id: 'FYFR', projection: 'receipts',
    measure: 'Total receipts of the federal government in each fiscal year, in dollars of that year.',
    what: 'Everything the federal government collected in each fiscal year: taxes, customs duties, fees and other receipts. From fiscal year 2015 the total in Table 9 of Treasury\'s September statement; before that, OMB\'s Historical Tables, Table 1.1.',
    why: 'One side of the deficit: what came in, set against what went out.',
    not_the_same_as: [{ id: 'mts.receipts', title: 'Money in, each month', words: 'Treasury\'s Table 1, month by month. From fiscal year 2015 a year\'s months add up to its total here.' }],
  }),
  budget({
    id: 'outlays', title: 'Money out (federal net outlays)', short: 'Money out', table: '1.1', fred_id: 'FYONET', projection: 'outlays',
    measure: 'Total net outlays of the federal government in each fiscal year: money paid out, minus certain collections.',
    what: 'Everything the federal government paid out in each fiscal year, after subtracting fees and other collections recorded as spending below zero. From fiscal year 2015 the total in Table 9 of Treasury\'s September statement; before that, OMB\'s Historical Tables, Table 1.1.',
    why: 'The other side of the deficit: what went out.',
    not_the_same_as: [{ id: 'mts.outlays', title: 'Money out, each month', words: 'Treasury\'s Table 1, month by month. From fiscal year 2015 a year\'s months add up to its total here.' }],
  }),
  budget({
    id: 'balance', title: 'Surplus or deficit', short: 'Surplus or deficit', table: '1.1', treasuryTable: '5', fred_id: 'FYFSD', projection: 'balance',
    measure: 'Receipts minus net outlays in each fiscal year; below zero is a deficit.',
    what: 'Money in minus money out in each fiscal year. Below zero is a deficit, the amount the government had to cover, mainly by borrowing. From fiscal year 2015 Table 5 of Treasury\'s September statement; before that, OMB\'s Historical Tables, Table 1.1. Both print a deficit as a negative number.',
    why: 'How far spending ran ahead of receipts, or behind them.',
    not_the_same_as: [{ id: 'mts.balance', title: 'Surplus or deficit, each month', words: 'Treasury\'s Table 1, month by month, where a deficit is printed above zero and shown here below it.' }],
  }),
  budget({
    id: 'net_interest', title: 'Net interest on the debt', short: 'Net interest', table: '3.1', projection: 'net_interest',
    measure: 'The budget function Net Interest (900) in each fiscal year: interest paid on the debt, minus interest received.',
    what: 'Interest the government paid on its debt in each fiscal year, minus interest it received: the budget function Net Interest. From fiscal year 2015 Table 9 of Treasury\'s September statement; before that, OMB\'s Historical Tables, Table 3.1.',
    why: 'What the debt costs each year.',
    not_the_same_as: [{ id: 'rates.total', title: 'Average interest rate on the debt', words: 'A rate, not an amount: what the debt outstanding pays on average at the end of a month.' }],
  }),
  ...RECEIPT_SERIES.map(([id, title, short, table, what]) => budget({
    id, title, short, group: 'by_source', table,
    measure: `${title} collected by the federal government in each fiscal year.`,
    what: `${what} From fiscal year 2015 Table 9 of Treasury's September statement; before that, OMB's Historical Tables, Table ${table}.`,
    why: 'Where the money comes from, and how that has changed.',
    facts: id === 'receipts.social_insurance_and_retirement_receipts' ? ['From fiscal year 2015 the amount is the sum of the rows Table 9 lists under the heading, calculated by OpenGov.'] : [],
  })),
  ...PURPOSE_SERIES.map(([id, title, short, code, what]) => budget({
    id, title, short, group: 'by_purpose', table: '3.1',
    measure: `Net outlays for the budget function ${title} (${code}) in each fiscal year.`,
    what: `${what} Net outlays: money paid out minus certain collections. From fiscal year 2015 Table 9 of Treasury's September statement; before that, OMB's Historical Tables, Table 3.1.`,
    why: 'Where the money goes, and how that has changed.',
    not_the_same_as: id === 'function.net_interest' ? [{ id: 'net_interest', title: 'Net interest on the debt', words: 'The same amounts, listed with the budget totals.' }] : [],
  })),
  ...[
    ['mts.receipts', 'Money in, each month', 'Money in, monthly', 'current_month_gross_rcpt_amt', 'MTSR133FMS', 1, 'Everything the federal government collected in each month.', 'receipts', 'Receipts of the federal government in each month'],
    ['mts.outlays', 'Money out, each month', 'Money out, monthly', 'current_month_gross_outly_amt', 'MTSO133FMS', 1, 'Everything the federal government paid out in each month, after subtracting collections recorded as spending below zero.', 'outlays', 'Net outlays of the federal government in each month'],
    ['mts.balance', 'Surplus or deficit, each month', 'Monthly surplus/deficit', 'current_month_dfct_sur_amt', 'MTSDS133FMS', -1, 'Money in minus money out in each month; below zero is a deficit.', 'balance', 'Receipts minus outlays in each month, a deficit below zero'],
  ].map(([id, title, short, code, fred_id, sign, what, year, measure]) => ({
    id, title, short, category: 'budget', group: 'monthly',
    origin: 'opengov', ...TREASURY,
    program: 'Monthly Treasury Statement, Table 1',
    compilers: [{ key: 'treasury', name: 'Treasury\'s statements, Table 1', seam: 'Treasury\'s statements', ...TREASURY }],
    code, fred_id,
    measure: `${measure}, as Table 1 of the Monthly Treasury Statement gives it.`,
    frequency: 'month', kind: 'flow', unit: USD, axis: 'usd:flow:month', zero: true, sign, converts: [], projection: null, calc: null,
    revision: { rule: 'as_of_year_end_statement', words: null },
    info: {
      what: `${what} Each month is as Table 1 of its fiscal year's September statement prints it. The months of the year in progress are as the newest statement prints them.`,
      why: 'The seasons of the budget: tax months, benefit months, and how a year builds up.',
      facts: sign < 0 ? ['Table 1 prints a deficit as a number above zero; here, as everywhere in OpenGov, a deficit is below zero.'] : [],
      not_the_same_as: [{ id: year, title: year === 'receipts' ? 'Money in' : year === 'outlays' ? 'Money out' : 'Surplus or deficit', words: 'The fiscal-year total: OMB\'s Historical Tables before fiscal year 2015, Treasury\'s statements from 2015.' }],
    },
  })),
  {
    id: 'debt.public_budget', title: 'Debt held by the public (budget measure)', short: 'Held by the public', category: 'debt', group: null,
    origin: 'opengov', publisher: `${OMB.publisher}; ${TREASURY.publisher}`, publisher_short: OPENGOV,
    program: 'OMB Historical Tables, Table 7.1; Monthly Treasury Statement, Table 6, line 16',
    compilers: [omb('7.1'), mts('6')],
    code: null, fred_id: 'FYGFDPUN',
    measure: 'Debt held by the public as the budget measures it, at the close of each fiscal year.',
    frequency: 'fiscal_year', kind: 'stock', unit: USD, axis: 'usd:stock', zero: true, sign: 1, converts: ALL, projection: 'debt_public', calc: null,
    revision: { rule: 'as_of_year_end_statement', words: 'Each year-end as Table 6 of Treasury\'s September statement for the year gives it. Before fiscal year 2015, as OMB\'s Historical Tables (the pinned edition) give it.' },
    info: {
      what: 'What the government owes lenders outside its own accounts, as the budget measures it. It is Treasury and agency securities held outside the government\'s accounts, net of unamortized premium and discount. The measure CBO and OMB use. From fiscal year 2015 Table 6, line 16 of Treasury\'s September statement; before that, OMB\'s Historical Tables, Table 7.1.',
      why: 'The debt that matters for credit markets, and the measure CBO projects.',
      facts: [FISCAL_YEARS, OMB_RESTATES],
      not_the_same_as: [{ id: 'debt.public', title: 'Owed outside the government, at face value', words: 'Debt to the Penny\'s measure, at face value: close to this, and not the same amount.' }, { id: 'debt.total', title: 'Total debt', words: 'Also counts what the government owes its own trust funds and other accounts.' }],
    },
  },
  {
    id: 'debt.total', title: 'Total debt (total public debt outstanding)', short: 'Total debt', category: 'debt', group: null,
    origin: 'opengov', ...TREASURY,
    program: 'Historical Debt Outstanding; Debt to the Penny for the newest day',
    compilers: [
      { key: 'debt_outstanding', name: 'Historical Debt Outstanding', seam: 'Historical Debt Outstanding', ...TREASURY },
      { key: 'debt_to_penny', name: 'Debt to the Penny', seam: 'Debt to the Penny', ...TREASURY },
    ],
    code: null, fred_id: 'GFDEBTN',
    measure: 'Total public debt outstanding at the close of each fiscal year, and on the newest day published.',
    frequency: 'fiscal_year', kind: 'stock', unit: USD, axis: 'usd:stock', zero: true, sign: 1, converts: ALL, projection: null, calc: null,
    revision: { rule: 'as_last_revised', words: 'As Treasury\'s Historical Debt Outstanding gives each year-end, downloaded again on every run; the newest day as Debt to the Penny gives it.' },
    info: {
      what: 'Everything the federal government owes, including what it owes its own trust funds and other accounts. It is given at the close of each fiscal year since 1789, and on the newest day Treasury has published. Each point sits at the date Treasury gives it.',
      why: 'The headline measure of what the government owes.',
      facts: ['Treasury dates the early year-ends the first day of the next fiscal year: 1 January through 1843, then 1 July through 1920.', 'Fiscal years were calendar years through 1842, January to June in 1843, July to June through 1976, and October to September since.'],
      not_the_same_as: [{ id: 'debt.public_budget', title: 'Debt held by the public (budget measure)', words: 'Leaves out what government accounts hold, and is net of premiums and discounts.' }],
    },
  },
  {
    id: 'debt.public', title: 'Owed outside the government, at face value', short: 'Owed outside, face value', category: 'debt', group: null,
    origin: 'opengov', ...TREASURY,
    program: 'Debt to the Penny, debt held by the public',
    compilers: [{ key: 'debt_to_penny', name: 'Debt to the Penny', seam: 'Debt to the Penny', ...TREASURY }],
    code: 'debt_held_public_amt', fred_id: null,
    measure: 'Treasury securities held outside the government\'s own accounts, at face value, at the close of each fiscal year and on the newest day.',
    frequency: 'fiscal_year', kind: 'stock', unit: USD, axis: 'usd:stock', zero: true, sign: 1, converts: ALL, projection: null, calc: null,
    revision: { rule: 'as_last_revised', words: 'As Debt to the Penny gives each day, downloaded again on every run.' },
    info: {
      what: 'Treasury securities held by investors outside the federal government, the Federal Reserve among them, at face value, from Debt to the Penny. With what government accounts hold it makes up total debt on the same day.',
      why: 'The part of the debt owed to lenders, as Treasury counts it each day.',
      facts: ['A fiscal year-end that falls on a weekend is given for the Friday before.'],
      not_the_same_as: [{ id: 'debt.public_budget', title: 'Debt held by the public (budget measure)', words: 'Table 6\'s measure, net of premiums and discounts: close to this, and not the same amount.' }],
    },
  },
  {
    id: 'debt.intragov', title: 'Owed to the government\'s own accounts', short: 'Owed to own accounts', category: 'debt', group: null,
    origin: 'opengov', ...TREASURY,
    program: 'Debt to the Penny, intragovernmental holdings',
    compilers: [{ key: 'debt_to_penny', name: 'Debt to the Penny', seam: 'Debt to the Penny', ...TREASURY }],
    code: 'intragov_hold_amt', fred_id: null,
    measure: 'Treasury securities held by federal trust funds and other government accounts, at face value, at the close of each fiscal year and on the newest day.',
    frequency: 'fiscal_year', kind: 'stock', unit: USD, axis: 'usd:stock', zero: true, sign: 1, converts: ALL, projection: null, calc: null,
    revision: { rule: 'as_last_revised', words: 'As Debt to the Penny gives each day, downloaded again on every run.' },
    info: {
      what: 'Treasury securities held by the government\'s own trust funds and other accounts, such as Social Security\'s, at face value, from Debt to the Penny. With what is owed outside the government it makes up total debt on the same day.',
      why: 'The part of the debt the government owes itself.',
      facts: ['A fiscal year-end that falls on a weekend is given for the Friday before.'],
      not_the_same_as: [],
    },
  },
  TREASURY_CASH,
  {
    id: 'fed_holdings', title: 'Held by the Federal Reserve (calculated)', short: 'Federal Reserve', category: 'debt', group: null,
    origin: 'calculated', publisher: `${OPENGOV}, from ${TREASURY.publisher} figures`, publisher_short: OPENGOV,
    program: 'Treasury Bulletin, Table OFS-2, minus Debt to the Penny',
    compilers: [{ key: 'calculated', name: 'Calculated by OpenGov from Table OFS-2 and Debt to the Penny', seam: 'OpenGov', ...TREASURY, publisher_short: OPENGOV }],
    code: null, fred_id: null,
    measure: 'The Treasury securities the Federal Reserve held at the close of each fiscal year, calculated as a difference of two published amounts.',
    frequency: 'fiscal_year', kind: 'stock', unit: USD, axis: 'usd:stock', zero: true, sign: 1, converts: [], projection: null,
    calc: { how: 'Table OFS-2\'s "Federal Reserve and Government Accounts" at the end of September minus Debt to the Penny\'s intragovernmental holdings on the same day (the Friday before, for a weekend)', from: ['holders.fed_and_accounts', 'debt.intragov'] },
    revision: { rule: 'revised_by_publisher', words: 'Calculated from the newest issue of the Treasury Bulletin that prints each September quarter, and from Debt to the Penny. Both are downloaded again on every run.' },
    info: {
      what: 'The Treasury securities the Federal Reserve held at the close of each fiscal year. It is what Table OFS-2 gives for the Federal Reserve and government accounts together, less government accounts on the same day (Debt to the Penny). Calculated by OpenGov.',
      why: 'How much of the debt the central bank holds.',
      facts: ['OMB\'s Table 7.1 publishes the Federal Reserve\'s holdings too; OpenGov checks the two against each other within $0.1 billion.'],
      not_the_same_as: [{ id: 'holders.fed_and_accounts', title: 'Held by the Federal Reserve and government accounts', words: 'The two together, as the Bulletin prints them.' }],
    },
  },
  ...HOLDER_SERIES.map(([key, title, short, what]) => ({
    id: `holders.${key}`, title, short, category: 'debt', group: 'holders',
    origin: 'opengov', ...TREASURY,
    program: 'Treasury Bulletin, Table OFS-2 (Estimated Ownership of U.S. Treasury Securities)',
    compilers: [{ key: 'treasury', name: 'Treasury Bulletin, Table OFS-2', seam: 'Treasury Bulletin', ...TREASURY }],
    code: null, fred_id: key === 'foreign_and_international' ? 'FDHBFIN' : null,
    measure: `${what}, at the end of each quarter, as Treasury estimates it, in billions of dollars to one decimal.`,
    frequency: 'quarter', kind: 'stock', unit: HOLDER_UNIT, axis: 'usd:stock', zero: true, sign: 1, converts: [], projection: null, calc: null,
    revision: { rule: 'revised_by_publisher', words: 'Each quarter as the newest issue of the Treasury Bulletin that prints it gives it; Treasury revises its estimates in later issues.' },
    info: {
      what: `${what} at the end of each quarter. Treasury estimates them in Table OFS-2 of the Treasury Bulletin, in billions of dollars to one decimal.`,
      why: 'Who lends to the government, and how that has shifted.',
      facts: [
        ...(['total', 'fed_and_accounts', 'privately_held', 'savings_bonds'].includes(key) ? [] : ['The newest quarter\'s private owners stay blank until the next issue of the Bulletin.']),
        ...(key === 'foreign_and_international' ? ['The foreign figure comes from the Treasury International Capital system and is partly at market value.'] : []),
        'These are Treasury\'s estimates; each amount is rounded on its own, so the owners need not add up to the total exactly.',
      ],
      not_the_same_as: key === 'total' ? [{ id: 'debt.total', title: 'Total debt', words: 'Historical Debt Outstanding, to the cent, at the close of each fiscal year.' }] : [],
    },
  })),
  ...RATE_SERIES_WORDS.map(([key, title, short, what]) => ({
    id: `rates.${key}`, title, short, category: 'debt', group: 'rates',
    origin: 'opengov', ...TREASURY,
    program: 'Average Interest Rates on U.S. Treasury Securities',
    compilers: [{ key: 'treasury', name: 'Average Interest Rates on U.S. Treasury Securities', seam: 'Treasury', ...TREASURY }],
    code: null, fred_id: null,
    measure: `The average interest rate on ${what.split(',')[0]} outstanding${LEAVES_OUT.includes(key) ? ' other than TIPS and Floating Rate Notes' : ''} at the end of each month, in percent.`,
    frequency: 'month', kind: 'rate', unit: RATE_UNIT, axis: 'percent:interest', zero: false, sign: 1, converts: [], projection: null, calc: null,
    revision: { rule: 'as_last_revised', words: 'As Treasury gives each month, the whole table downloaded again on every run.' },
    info: {
      what: `The average interest rate on ${what} outstanding at the end of each month. As Treasury publishes it${LEAVES_OUT.includes(key) ? ': an average that leaves out Treasury Inflation-Protected Securities (TIPS) and Floating Rate Notes (FRNs)' : ''}.`,
      why: 'What the government pays to borrow, on average, on what it already owes.',
      facts: key === 'total' ? ['Treasury\'s average for all interest-bearing debt leaves out Treasury Inflation-Protected Securities (TIPS) and Floating Rate Notes (FRN).']
        : key === 'marketable' ? ['Treasury\'s average for all marketable securities leaves out Treasury Inflation-Protected Securities (TIPS) and Floating Rate Notes (FRN), though both are marketable.']
          : [],
      not_the_same_as: [{ id: null, title: 'Market yields', words: 'What existing securities pay on average, not today\'s yield on new ones.' }],
    },
  })),
  ...TRUST_SERIES.map(([key, title, short, fund]) => ({
    id: `trust.${key}.held`, title, short, category: 'trust', group: null,
    origin: 'opengov', ...TREASURY,
    program: 'Monthly Treasury Statement, Table 8',
    compilers: [{ key: 'treasury', name: 'Treasury\'s statements, Table 8', seam: 'Treasury\'s statements', ...TREASURY }],
    code: null, fred_id: null,
    measure: `The Treasury securities the ${fund} holds at the close of each fiscal year, and at the close of the newest month.`,
    frequency: 'fiscal_year', kind: 'stock', unit: USD, axis: 'usd:stock', zero: true, sign: 1, converts: [], projection: null, calc: null,
    revision: { rule: 'as_of_year_end_statement', words: 'Each year-end as Table 8 of Treasury\'s September statement gives it; the newest month as the newest statement gives it.' },
    info: {
      what: `The Treasury securities the ${fund} held at the close of each fiscal year, and of the newest month. From Table 8 of Treasury's statements. A fund's holdings are what it has lent to the rest of the government.`,
      why: 'How much the fund has saved up, and whether it is growing or being drawn down.',
      facts: ['The Trustees\' reports give when each fund is expected to run out; OpenGov links them and does not quote them.'],
      not_the_same_as: [{ id: 'debt.intragov', title: 'Owed to the government\'s own accounts', words: 'Every government account together, from Debt to the Penny.' }],
    },
  })),
  ...PRICE_SERIES,
  DEFLATOR,
  ...PCE_SERIES,
  HOUSE_PRICES,
  {
    id: 'gdp', title: 'Gross domestic product, by fiscal year', short: 'GDP (fiscal year)', category: 'economy', group: null,
    origin: 'calculated', publisher: `${OPENGOV}, from ${BEA.publisher} figures (${OMB.publisher} before fiscal year 1948)`, publisher_short: OPENGOV,
    program: 'NIPA Table 1.1.5, line 1, the mean of four quarters; OMB Historical Tables, Table 10.1, before fiscal year 1948',
    compilers: [
      { key: 'omb', name: 'OMB\'s Historical Tables, Table 10.1', seam: 'OMB\'s Historical Tables', ...OMB },
      { key: 'bea', name: 'BEA\'s quarters, averaged by OpenGov', seam: 'BEA', ...BEA },
    ],
    code: 'A191RC', fred_id: null,
    measure: 'The economy\'s output in each fiscal year, in dollars of that year: the mean of BEA\'s four quarters at annual rates.',
    frequency: 'fiscal_year', kind: 'flow',
    unit: { key: 'usd', label: 'Dollars of each year', published_as: 'millions of dollars', scale: 1e6, base: null, adjustment: null, decimals: 0 },
    axis: 'usd:flow:fiscal_year', zero: true, sign: 1, converts: [], projection: null,
    calc: { how: 'The mean of BEA\'s four quarterly figures for the fiscal year (October to September from fiscal year 1977, July to June before), each in millions of dollars at a seasonally adjusted annual rate; before fiscal year 1948, OMB\'s Table 10.1 as published', from: ['gdp.quarterly'] },
    revision: { rule: 'revised_by_publisher', words: 'From BEA\'s newest release, which revises recent quarters in the following months and every quarter in its annual update. OMB\'s figures before 1948 are from the pinned edition of its Historical Tables.' },
    info: {
      what: 'The value of everything produced in the United States in each fiscal year. It is the mean of BEA\'s four quarterly figures, the method CBO, OMB and Treasury use, calculated by OpenGov. Before fiscal year 1948, which BEA\'s quarters do not reach, OMB\'s figure.',
      why: 'The yardstick for the budget: what "% of GDP" divides by.',
      facts: ['A fiscal year is given only once BEA has published all four of its quarters.'],
      not_the_same_as: [{ id: 'gdp.quarterly', title: 'GDP, quarterly', words: 'BEA\'s quarters as published, at annual rates, before they are averaged.' }],
    },
  },
  {
    id: 'gdp.quarterly', title: 'Gross domestic product, quarterly (annual rate)', short: 'GDP (quarterly)', category: 'economy', group: null,
    origin: 'opengov', ...BEA,
    program: 'National Income and Product Accounts, Table 1.1.5, line 1',
    compilers: [{ key: 'bea', name: 'BEA, National Income and Product Accounts', seam: 'BEA', ...BEA }],
    code: 'A191RC', fred_id: 'GDP',
    measure: 'The economy\'s output in each calendar quarter, in current dollars, at a seasonally adjusted annual rate.',
    frequency: 'quarter', kind: 'flow',
    unit: { key: 'usd', label: 'Dollars a year, seasonally adjusted annual rate', published_as: 'millions of dollars', scale: 1e6, base: null, adjustment: 'seasonally adjusted annual rate', decimals: 0 },
    axis: 'usd:flow:quarter:saar', zero: true, sign: 1, converts: [], projection: null, calc: null,
    revision: { rule: 'revised_by_publisher', words: 'As BEA\'s newest release gives each quarter; BEA revises recent quarters in the following months and every quarter in its annual update. Earlier releases are kept.' },
    info: {
      what: 'The value of everything produced in the United States in each quarter, in current dollars. It is at a seasonally adjusted annual rate: the quarter\'s output at the pace of a whole year. From BEA\'s newest release.',
      why: 'The economy quarter by quarter.',
      facts: [],
      not_the_same_as: [
        { id: 'gdp', title: 'GDP, by fiscal year', words: 'The mean of four of these quarters, for each fiscal year.' },
        { id: 'gdp_real', title: 'Real gross domestic product', words: `The same output with the effect of price changes taken out, in chained ${BEA_YEAR} dollars.` },
      ],
    },
  },
  ...REAL_GDP,
  INDPRO,
  ...CENSUS_ECONOMY,
  ...JOB_SERIES,
  ...INCOME_SERIES,
  ...HOUSEHOLD_SERIES,
  ...CENSUS_HOUSEHOLDS,
  ...MARKET_SERIES,
  ...FED_SERIES,
  DOLLAR,
  TRADE_BALANCE,
  {
    id: 'population', title: 'Population on 1 July', short: 'Population', category: 'people', group: null,
    origin: 'opengov', ...CENSUS,
    program: 'Population Estimates Program',
    compilers: [{ key: 'census', name: 'Census Bureau population estimates', seam: 'Census Bureau', ...CENSUS }],
    code: null, fred_id: null,
    measure: 'The population of the United States on 1 July of each year, as the Census Bureau estimates it.',
    frequency: 'year', kind: 'count',
    unit: { key: 'persons', label: 'Persons', published_as: 'persons', scale: 1, base: null, adjustment: null, decimals: 0 },
    axis: 'persons', zero: true, sign: 1, converts: [], projection: null, calc: null,
    revision: { rule: 'revised_by_publisher', words: 'Each year from the newest saved file that has it; each vintage of the estimates revises the years since the last census.' },
    info: {
      what: 'How many people lived in the United States on 1 July of each year, as the Census Bureau estimates it. Each year is from the newest file that has it. What "per person" divides by.',
      why: 'The yardstick for per-person amounts.',
      facts: ['The Census Bureau\'s national figures for 1900 to 1949 leave out Alaska and Hawaii. Those for 1940 to 1979 count the armed forces overseas as well as the resident population.'],
      not_the_same_as: [],
    },
  },
];
