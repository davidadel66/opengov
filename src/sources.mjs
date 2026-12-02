// Every dataset OpenGov reads, and how to trace a figure back to it.
//
// role "primary":    figures are built from it.
// role "validation": only used to cross-check the primary data.
// role "supplementary": published alongside the figures, measured differently, and labelled as such.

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
    role: 'validation',
    title: 'Debt to the Penny, fiscal year-end days',
    subtitle: 'Total public debt outstanding on the last day of each fiscal year',
    publisher: TREASURY,
    endpoint: '/v2/accounting/od/debt_to_penny',
    dataset_page: 'https://fiscaldata.treasury.gov/datasets/debt-to-the-penny/',
    cadence: 'yearly',
    used_for: 'Cross-checks the year-end debt against a second Treasury dataset.',
  },
  fred_FYFR: fred('FYFR', 'Federal Receipts', 'Cross-checks total money in for each finished fiscal year.'),
  fred_FYONET: fred('FYONET', 'Federal Net Outlays', 'Cross-checks total money out for each finished fiscal year.'),
  fred_FYFSD: fred('FYFSD', 'Federal Surplus or Deficit [-]', 'Cross-checks the surplus or deficit for each finished fiscal year.'),
  fred_GFDEBTN: fred('GFDEBTN', 'Federal Debt: Total Public Debt', 'Cross-checks the year-end national debt.'),
};

function fred(series, title, used_for) {
  return {
    role: 'validation',
    title: `FRED series ${series}`,
    subtitle: `${title}, in millions of dollars`,
    publisher: STL,
    series,
    url: `${FRED}?id=${series}`,
    dataset_page: `https://fred.stlouisfed.org/series/${series}`,
    cadence: series === 'GFDEBTN' ? 'quarterly' : 'yearly',
    used_for,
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
 * A live Treasury API URL that returns exactly the rows a figure was built from,
 * so anyone can check the number without trusting OpenGov.
 */
export function verifyUrl(fig) {
  const s = SOURCES[fig.src];
  const filters = [`record_date:eq:${fig.date}`];
  const fields = ['record_date'];
  if (s.by_line) {
    const lines = fig.rows.map((r) => r[0]);
    filters.push(lines.length === 1 ? `src_line_nbr:eq:${lines[0]}` : `src_line_nbr:in:(${lines.join(',')})`);
    fields.push('src_line_nbr', 'classification_desc');
  }
  fields.push(fig.field);
  return `${API}${s.endpoint}?filter=${filters.join(',')}&fields=${fields.join(',')}&page[size]=${Math.max(fig.rows.length, 1)}`;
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
