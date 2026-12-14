-- OpenGov database. Rebuilt from data/raw/ on every `opengov build`; never edited by hand.
-- Money is stored as whole cents (INTEGER) so sums are exact. Each amount is read from the digits of
-- the published text, with no floating-point step in between. The v_* views add dollars.

CREATE TABLE meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Where data comes from. role: 'primary' (figures are built from it), 'supplementary' (shown beside the
-- figures, measured differently), 'validation' (cross-checks only), 'context' (a denominator or price index that
-- amounts are converted with on request, never added to a total: GDP, CPI-U, the population; see fiscal_year_context),
-- 'projection' (a forecast, kept apart from every published amount), 'series' (a line of its own on the Charts tab), or
-- 'reference' (who held office and when, drawn beside a chart; never added, converted or checked against a figure: see src/terms.mjs).
CREATE TABLE sources (
  id           TEXT PRIMARY KEY,
  role         TEXT NOT NULL,
  title        TEXT NOT NULL,
  subtitle     TEXT,
  publisher    TEXT NOT NULL,
  dataset_page TEXT,
  api_url      TEXT,
  cadence      TEXT,
  used_for     TEXT
);

-- One row per saved file. sha256 is of the saved file; changed_at is when the file last changed.
-- downloaded_at is when the figures now in the file were downloaded: the last download that returned
-- something other than the copy saved before (the start time of that run). A later download that
-- returns the same figures does not move it. It is earlier than changed_at only for a file that had a
-- recipient list put in later (see spending_detail).
-- checked_at is when the file was last set against its source: for most files, the last time it was
-- downloaded again in full, whatever came back. A saved year of USAspending detail older than the two
-- newest is instead compared with the source's current top-level amounts, and downloaded again only if
-- they differ (see src/fetch.mjs). It moves on every run that reaches the source.
-- The build reads only the files the manifest lists, and stops unless each file's SHA-256 is the one
-- recorded here, so every row in raw_rows comes from a file that matches this checksum.
-- Treasury's API rows are saved as returned. The other sources are saved as rows read from the response
-- (see src/fetch.mjs). For the Census workbook that is the table as read, not the workbook itself, so
-- this sha256 is not the workbook's; the workbook's own SHA-256 is inside the saved file.
CREATE TABLE raw_files (
  path        TEXT PRIMARY KEY,
  source_id   TEXT NOT NULL REFERENCES sources(id),
  record_date TEXT,
  url         TEXT NOT NULL,
  row_count   INTEGER NOT NULL,
  sha256      TEXT NOT NULL,
  changed_at  TEXT,
  downloaded_at TEXT NOT NULL,
  checked_at  TEXT NOT NULL
);

-- Every row of every saved file, as saved. `data` is the full row as JSON. `record_date` is the row's own date, or else its file's key;
-- for a file saved whole whose rows have no date (census_income, fhfa_hpi), the period the row is about (a year, a month); for a page
-- of who held office saved whole (house_presidents and the other pages of src/terms.mjs), the day the page was read, and its
-- `description` is the row as printed; for a kind of GovInfo's Bill Status (govinfo_billstatus, src/billstatus.mjs), the file's key
-- (119-hr), one row for each file its listing names, and its `description` is the file's name. `line` is Treasury's own line number
-- where a row has one, and otherwise the row's position in the saved file.
CREATE TABLE raw_rows (
  source_id   TEXT NOT NULL REFERENCES sources(id),
  record_date TEXT NOT NULL,
  line        INTEGER NOT NULL,
  description TEXT,
  data        TEXT NOT NULL,
  PRIMARY KEY (source_id, record_date, line)
);

-- A fiscal year has run October through September since fiscal year 1977. Before that it ran July
-- through June (1844 to 1976), January to June in 1843, and the calendar year through 1842.
-- `months` and `period` say what each one covered; July to September 1976 is in no fiscal year.
-- has_statement = 1 when receipts and spending are available (fiscal year 2015 on); earlier years only
-- have the year-end debt. For those, record_date is the date Treasury gives the closing debt for: the
-- year's last day or last business day, or through 1920 the first day of the next year (1 January 1843
-- closes fiscal year 1842).
CREATE TABLE fiscal_years (
  fiscal_year   INTEGER PRIMARY KEY,
  has_statement INTEGER NOT NULL,
  record_date   TEXT,
  months        INTEGER,
  complete      INTEGER NOT NULL,
  period        TEXT
);

-- Every number OpenGov publishes.
-- kind: total | latest_total | receipt | function | agency | bureau | line | balance | debt | flow | financing | trust_fund
--   latest_total: a finished year's total as Treasury last revised it (ids ending in _latest)
--   bureau: a line directly beneath an agency. line: a program or line inside a bureau or another line.
--   Both point at the figure above them through parent_id.
--   debt: debt.total (Historical Debt Outstanding, or Debt to the Penny's newest day for the year in progress);
--     its two parts at face value, debt.public (held by the public) and debt.intragov (held by government
--     accounts), from Debt to the Penny, which point at debt.total through parent_id; and debt.public_budget,
--     debt held by the public as the budget measures it (Monthly Treasury Statement, Table 6, line 16).
--   financing: how the year's borrowing was financed (financing.*, Table 6), the year so far.
--   trust_fund: what a Social Security or Medicare trust fund took in, paid out, and holds (trust.<fund>.*),
--     and Table 8's net budget receipts and outlays (trust.total.*), the year so far.
-- prior_cents: the same figure for the fiscal year before. For statement figures it is the statement's
--   own prior-year column; for debt it is the closing debt of the fiscal year before, however long that year was.
-- calc: row (one published row, copied) | sum (several rows added) | abs / neg / negsum (sign flipped)
--   abs is the year's deficit or surplus as an amount above zero. Its prior_cents is turned the same way
--   round, so it is below zero when the year before ended on the other side (a surplus before a deficit).
CREATE TABLE figures (
  fiscal_year INTEGER NOT NULL REFERENCES fiscal_years(fiscal_year),
  id          TEXT NOT NULL,
  kind        TEXT NOT NULL,
  parent_id   TEXT,
  rank        INTEGER,
  label       TEXT NOT NULL,
  description TEXT,
  value_cents INTEGER NOT NULL,
  prior_cents INTEGER,
  source_id   TEXT NOT NULL REFERENCES sources(id),
  record_date TEXT NOT NULL,
  field       TEXT NOT NULL,
  calc        TEXT NOT NULL,
  verify_url  TEXT NOT NULL,
  raw_path    TEXT NOT NULL,
  PRIMARY KEY (fiscal_year, id)
);
CREATE INDEX figures_kind ON figures (fiscal_year, kind, rank);
CREATE INDEX figures_id ON figures (id, fiscal_year);

-- The published rows behind each figure. `amount` is the text Treasury published.
CREATE TABLE figure_rows (
  fiscal_year INTEGER NOT NULL,
  figure_id   TEXT NOT NULL,
  position    INTEGER NOT NULL,
  line        INTEGER,
  description TEXT,
  amount      TEXT NOT NULL,
  PRIMARY KEY (fiscal_year, figure_id, position),
  FOREIGN KEY (fiscal_year, figure_id) REFERENCES figures(fiscal_year, id)
);

-- The two sides of a money-flow diagram. side: source | use | center.
CREATE TABLE flow (
  fiscal_year INTEGER NOT NULL,
  side        TEXT NOT NULL,
  position    INTEGER NOT NULL,
  figure_id   TEXT NOT NULL,
  kind        TEXT,
  PRIMARY KEY (fiscal_year, side, position),
  FOREIGN KEY (fiscal_year, figure_id) REFERENCES figures(fiscal_year, id)
);

-- What each year of state_awards and state_detail covers, and when its figures were downloaded.
-- source_id: usaspending_states (state_awards) | usaspending_state_detail (state_detail).
-- USAspending goes on receiving a fiscal year's award records for months after the year ends (on
-- 1 December 2026 Defense contracts dated after 1 August 2026 were almost entirely absent), so a year
-- that is over is not yet a year whose awards are all there. downloaded_at is when the year's figures
-- were downloaded (raw_files.downloaded_at: it moves only when a download returns different figures).
-- settled = 1 only when that is at least six months after fiscal_year_end (AWARDS_SETTLE_MONTHS in
-- src/build.mjs).
-- Join this before treating a year's awards as final: fiscal_years.complete says the year is over,
-- not that its awards are settled.
CREATE TABLE award_years (
  fiscal_year     INTEGER NOT NULL,
  source_id       TEXT NOT NULL REFERENCES sources(id),
  fiscal_year_end TEXT NOT NULL,
  downloaded_at   TEXT NOT NULL,
  settled         INTEGER NOT NULL,
  raw_path        TEXT NOT NULL,
  PRIMARY KEY (fiscal_year, source_id)
);

-- Federal award money by state, from USAspending.gov. This counts awards (obligations) by the place
-- the money was used. It is a different measure from the budget totals in `figures` and does not add up to them.
-- A recent year's amounts are still rising after the year has ended: see award_years.
-- population and per_person_cents are USAspending's: the 2020 census count, in every year.
-- population_estimate is the Census Bureau's estimate for 1 July of the fiscal year (population_date), from the saved
-- file population_file (raw_files: data/raw/census_population/<population_file>.json); NULL for a territory other than
-- Puerto Rico, which the estimates do not cover. When that 1 July is not published yet it is the newest there is, and
-- population_date says which. The export gives the amount per person it makes, rounded to the cent (calculated).
CREATE TABLE state_awards (
  fiscal_year      INTEGER NOT NULL,
  state_code       TEXT NOT NULL,
  state_name       TEXT,
  amount_cents     INTEGER,
  population       INTEGER,
  per_person_cents INTEGER,
  raw_path         TEXT NOT NULL,
  population_estimate INTEGER,
  population_date  TEXT,
  population_file  TEXT,
  PRIMARY KEY (fiscal_year, state_code)
);

-- The detail beneath each spending purpose, from USAspending.gov's Spending Explorer.
-- level: budget_function | federal_account | object_class | recipient | recipient_summary | recipient_unavailable
-- Amounts are obligations (money committed, counted gross). They are a different, larger measure than
-- the net outlays in `figures`; `figure_id` links a purpose to Treasury's figure for comparison.
-- Lower levels exist only for the largest items, and only the largest recipients are kept:
-- a recipient_summary row gives the count and total of all of them.
-- A recipient_unavailable row marks a list USAspending did not return; it is asked for again on later runs.
-- downloaded_at is set on a recipient_summary row whose list was not downloaded with the rest of its
-- year: kept from an earlier download because USAspending failed on it, or obtained on a later run.
-- Otherwise it is NULL and the list is as old as its file (raw_files.downloaded_at).
-- The amounts run from 1 October through the end of the fiscal quarter USAspending was asked for.
-- spending_detail_years says which quarter that is for each year: join it before treating a year's
-- amounts as a full year. `figure_id` is paired by USAspending's function code (PURPOSE_FIGURES in
-- src/build.mjs), and the build stops if a purpose with a code finds no Treasury figure.
CREATE TABLE spending_detail (
  fiscal_year      INTEGER NOT NULL,
  position         INTEGER NOT NULL,
  level            TEXT NOT NULL,
  function_code    TEXT,
  account_id       TEXT,
  object_class     TEXT,
  item_id          TEXT,
  account_number   TEXT,
  name             TEXT,
  amount_cents     INTEGER,
  recipient_count  INTEGER,
  figure_id        TEXT,
  downloaded_at    TEXT,
  raw_path         TEXT NOT NULL,
  PRIMARY KEY (fiscal_year, position)
);
CREATE INDEX spending_detail_parent ON spending_detail (fiscal_year, level, function_code, account_id, object_class);

-- What each year of spending_detail covers. quarter 4 is the whole fiscal year (complete = 1, through
-- 30 September). Any other quarter is a year in progress: its amounts stop at `through`, and Treasury's
-- figures for the same year (fiscal_years.record_date) may stop in a different month.
CREATE TABLE spending_detail_years (
  fiscal_year INTEGER PRIMARY KEY,
  quarter     INTEGER NOT NULL,
  through     TEXT NOT NULL,
  months      INTEGER NOT NULL,
  complete    INTEGER NOT NULL,
  period      TEXT NOT NULL,
  raw_path    TEXT NOT NULL
);

-- Federal award money inside each state, from USAspending.gov (awards by place the money was used).
-- level: county | contracts_total | program | contract_agency | contract_recipient
-- `place` is a county FIPS code for county rows and a two-letter state code otherwise.
-- Only the largest programs, agencies, and recipients of each state are kept.
-- A recent year's amounts are still rising after the year has ended: see award_years.
CREATE TABLE state_detail (
  fiscal_year      INTEGER NOT NULL,
  position         INTEGER NOT NULL,
  level            TEXT NOT NULL,
  place            TEXT NOT NULL,
  code             TEXT,
  name             TEXT,
  amount_cents     INTEGER,
  population       INTEGER,
  per_person_cents INTEGER,
  raw_path         TEXT NOT NULL,
  PRIMARY KEY (fiscal_year, position)
);
CREATE INDEX state_detail_place ON state_detail (fiscal_year, level, place);

-- Each state government's own finances, from the Census Bureau's Annual Survey of State
-- Government Finances, Table 1, row by row as published. `year` is the state's fiscal year.
-- `line` is the row's number in the published worksheet. `indent` is its depth in the table outline.
-- A NULL amount is the table's "X", which the workbook's footnote explains as "X - Not available."
-- Each row of the table is stored once per state, for the 50 states. The table's "United States"
-- column, the Bureau's own national total, is not stored here (as a 51st state it would double any
-- sum over states); it is in raw_rows.
-- This covers the state government only, not its cities, counties, or school districts.
CREATE TABLE state_budgets (
  year         INTEGER NOT NULL,
  state        TEXT NOT NULL,
  line         INTEGER NOT NULL,
  indent       INTEGER NOT NULL,
  name         TEXT NOT NULL,
  amount_cents INTEGER,
  raw_path     TEXT NOT NULL,
  PRIMARY KEY (year, state, line)
);

-- What each fiscal year's amounts can be converted with (perspective.json; src/perspective.mjs), from 1940 to the year
-- in progress. Each is calculated by OpenGov from published rows in series_values:
--   gdp_cents      the mean of the fiscal year's four quarters of GDP (October to September from 1977, July to June
--                  before), from BEA's release gdp_release; NULL while BEA has not published all four (gdp_complete 0).
--                  gdp_source: bea_nipa. For 1940 to 1947, which BEA's quarters do not reach, it is OMB's Historical
--                  Tables, Table 10.1 (the pinned edition, published in billions): gdp_source omb_historical_tables, and
--                  gdp_release NULL.
--   cpi_text       the mean of the CPI-U months the year covers (the months the statement covers, for the year in
--                  progress), as text; cpi_months is how many were published. A month never published (October 2025)
--                  is left out of the mean. NULL until every month is published or known never to be (cpi_complete 0).
--   population     the Census Bureau's estimate for 1 July inside the fiscal year (population_date), from the saved
--                  file population_file; when that 1 July is not published yet, the newest there is (population_substitute 1).
CREATE TABLE fiscal_year_context (
  fiscal_year           INTEGER PRIMARY KEY,
  gdp_cents             INTEGER,
  gdp_complete          INTEGER NOT NULL,
  gdp_source            TEXT,
  gdp_release           TEXT,
  cpi_text              TEXT,
  cpi_months            INTEGER NOT NULL,
  cpi_complete          INTEGER NOT NULL,
  population            INTEGER,
  population_date       TEXT,
  population_file       TEXT,
  population_substitute INTEGER NOT NULL
);

-- Published values that are not money in cents, or are money in a larger unit, each as published:
--   avg_interest_rates  series: the type of security (OpenGov's key: total, marketable, bills, notes, bonds, tips,
--                       frn, gas; src/debt.mjs RATE_SERIES); period: the last day of the month; unit: percent
--                       (3.363 is 3.363%).
--   ofs2_ownership      series: the owner (OpenGov's key: total, fed_and_accounts, privately_held, and the nine
--                       kinds of private owner; src/debt.mjs OWNERS); period: the last day of the quarter;
--                       unit: billions (of dollars, to one decimal).
--   bea_nipa            series: A191RC (GDP, current dollars, seasonally adjusted at annual rates); period: the quarter
--                       (2025Q3); unit: millions (of dollars, with the commas BEA prints). One set per saved release.
--   bea_series          series: BEA's code of a chart series read from the same file (src/sources.mjs
--                       bea_series.series_units); period: the quarter (2025Q3); unit: millions (A191RX, real GDP, of
--                       chained dollars of BEA's reference year, at annual rates, with the commas BEA prints), percent
--                       (A191RL, its change from the quarter before at an annual rate) or index (A191RD, the implicit price
--                       deflator for GDP, 100 in the reference year). One set per saved release.
--   bls_cpi             series: CUUR0000SA0 (CPI-U, not seasonally adjusted: what amounts are converted to the dollars of
--                       one year with); period: the month (2025-09), or YYYY-M13 for BLS's annual average; unit: index
--                       (1982-84=100). NULL where BLS prints "-" (October 2025, which BLS never published). One set per
--                       saved decade.
--   bls_series          series: BLS's id of a chart series (src/sources.mjs bls_series.series_units); period: the month
--                       (2026-11); unit: index (1982-84=100), percent, thousands (of jobs or job openings) or dollars (an
--                       hour), as series_units gives it. NULL where BLS prints "-". One set per saved decade.
--   census_population   series: US, or the two-letter code of a state, DC or Puerto Rico; period: the year of the 1 July;
--                       unit: persons (with any commas the file prints). One set per saved vintage or pinned file.
--   ust_yields          series: the maturity, as Treasury heads its column on the par yield curve (3 Mo, 2 Yr, 10 Yr);
--                       period: the business day (2026-12-11); unit: percent (a year). NULL for a day Treasury printed
--                       with no value for the maturity. One set per saved calendar year.
--   ust_real_yields     the same for the par real yield curve (10 YR, the yield above inflation on TIPS).
--   bea_series_monthly  series: BEA's code of a monthly chart series (src/sources.mjs bea_series_monthly.series_units); period:
--                       the month as BEA writes it (2026M10); unit: index (DPCERG, DPCCRG: the price indexes of personal
--                       consumption expenditures, 100 in BEA's reference year), percent (A072RC, the saving rate) or dollars
--                       (A229RX, real disposable income a person, chained dollars of the reference year at an annual rate,
--                       with the commas BEA prints). One set per saved release.
--   fed_ddp             series: the Federal Reserve Board's series name (src/sources.mjs FED_DDP); period: the day the Board
--                       dates it (a business day, a Wednesday, or the last day of a month or quarter); unit: percent, index,
--                       millions or billions (of dollars), from the series' unit and multiplier. NULL where the Board marks
--                       the day ND, NA or NC. file: the saved file's key: the release (H15, H41, H6, G17, G19, Z1, DSR), or for
--                       a daily series the release and the calendar year (H15/2026, H10/2026; src/fed-ddp.mjs fedFiles).
--   dts_cash            series: the name Table I of the Daily Treasury Statement gives the Treasury General Account's line
--                       on the day (src/dts.mjs DTS_CLOSING); period: the business day; unit: millions (of dollars). The
--                       account's closing balance only, one row a day; the file's other lines are in raw_rows. One set per
--                       saved calendar year.
--   census_indicators   series: the Census Bureau's category, data type, place and SA or NSA, as its data set codes them
--                       (src/sources.mjs CENSUS_INDICATORS; 44X72/SM/US/SA); period: as the data set names it (Oct-2026,
--                       Q3-2026); unit: millions (of dollars), thousands (of housing units) or percent, from the data type's unit
--                       code. NULL where the Bureau marks the period NA. file: the release (MARTS, RESCONST, HV, FTD).
--   census_income       series: median_current_dollars, or median_<year>_dollars (in dollars of the year Table H-5 gives its
--                       second column in); period: the year as the table writes it, with its footnote marks (2013 (39)), so a year
--                       the table gives twice is two rows; unit: dollars. The All Races block only.
--   fhfa_hpi            series: index_sa or index_nsa (FHFA's purchase-only index of the United States, monthly, seasonally
--                       adjusted or not); period: the month (2026-09); unit: index (January 1991 = 100). NULL where FHFA printed
--                       none.
-- value_text is exactly as published, and NULL where the row is published with no value (the newest OFS-2 quarter
-- has its private owners blank until the next issue of the Treasury Bulletin). A row the source does not publish
-- (a type of security in a month before it existed) is not here.
-- file: the key a saved file is named by, for a source saved one file per release, vintage or decade; NULL for a
-- source saved whole in one file. raw_path is the saved file.
CREATE TABLE series_values (
  source_id  TEXT NOT NULL REFERENCES sources(id),
  file       TEXT,
  series     TEXT NOT NULL,
  period     TEXT NOT NULL,
  value_text TEXT,
  unit       TEXT NOT NULL,
  raw_path   TEXT NOT NULL
);
CREATE UNIQUE INDEX series_values_key ON series_values (source_id, raw_path, series, period);

-- The gap year by year since 1940 (history.json; src/history.mjs): what the chart draws for each fiscal year from 1940 to
-- the newest finished one. drawn_from: 'omb' before 2015 (OMB's Historical Tables, Table 1.1, published in millions of
-- dollars: receipts, outlays and the surplus or deficit; Table 7.1 for debt held by the public; Table 3.1 for net
-- interest) or 'treasury' from 2015 (the September statement's own figures, as in `figures`, with debt held by the
-- public from Table 6, line 16). omb_edition is the Budget whose Historical Tables were read (OMB_EDITION in
-- src/sources.mjs). OMB is a second compilation of the same agency reports as Treasury's statements, not an independent
-- source. July to September 1976 (the transition quarter) belongs to no fiscal year and is not here.
CREATE TABLE history_years (
  fiscal_year             INTEGER PRIMARY KEY,
  drawn_from              TEXT NOT NULL,
  receipts_cents          INTEGER NOT NULL,
  outlays_cents           INTEGER NOT NULL,
  balance_cents           INTEGER NOT NULL,
  debt_public_budget_cents INTEGER,
  net_interest_cents      INTEGER NOT NULL,
  omb_edition             INTEGER NOT NULL
);

-- OMB's accounts beneath each spending purpose (accounts/<fy>.json; src/accounts.mjs), from OMB's Public Budget Database,
-- for each fiscal year from 2015 to OMB's last actual year, in the edition `edition` (OMB_EDITION in src/sources.mjs).
-- One row per account and subfunction. Treasury's statements give no breakdown of a purpose by account; this is OMB's,
-- a second compilation of the same agency reports, so a function's accounts add up to OMB's amount for it (Table 3.2),
-- which can differ from Treasury's (see the compilation.omb.function.* checks).
--   function_code, subfunction_code  OMB's codes (570, 571). A function's code is its subfunctions' first two digits and 0.
--   account_key       OMB's agency, bureau and account codes joined (009-38-8004).
--   treasury_account  the agency's CGAC code and the account code (075-8004), as Treasury's account symbols and
--                     USAspending.gov's federal accounts write it; NULL for OMB's own six-digit receipt accounts.
--   outlays_cents     net outlays: the sum of the account's row_count rows in this subfunction (one per budget category,
--                     grant or not, and on- or off-budget), each published in thousands of dollars. Below zero for an
--                     account that collects more than it pays (premiums, the government's own contributions).
--   budget_authority_cents  the same account's budget authority in the subfunction (what laws allowed it to commit, which
--                     may be paid out over several years); NULL when the budget authority file has no row for it.
-- An account with no outlays and no budget authority in the year is not stored. OMB's estimates are never stored here.
CREATE TABLE budget_accounts (
  edition                 INTEGER NOT NULL,
  fiscal_year             INTEGER NOT NULL,
  function_code           TEXT NOT NULL,
  subfunction_code        TEXT NOT NULL,
  account_key             TEXT NOT NULL,
  treasury_account        TEXT,
  name                    TEXT NOT NULL,
  outlays_cents           INTEGER NOT NULL,
  budget_authority_cents  INTEGER,
  row_count               INTEGER NOT NULL,
  PRIMARY KEY (edition, fiscal_year, subfunction_code, account_key)
);

-- Forecasts and proposals, kept apart from every published actual amount: never in `figures`, `flow` or history_years.
-- kind:  projection | estimate | request
--   estimate   OMB's estimate for the year in progress when the President's budget was released (request.json)
--   request    the President's request for the year the budget is for: a proposal to Congress, not law and not money spent
--   projection a CBO baseline projection, assuming today's laws do not change
-- publisher: 'Office of Management and Budget' or 'Congressional Budget Office'. vintage: OMB's edition (the budget's
-- fiscal year, '2027') or CBO's baseline ('2026-02', the month it was published; CBO_VINTAGES in src/sources.mjs).
-- variable: for OMB, the id of the figure the amount would be (function.*, outlays.total, receipts.total), or for a
-- function with no figure, 'function.' and its name (function.allowances); for CBO, its own variable name as published
-- (proj_rev_total, proj_outlays_total, proj_deficit_total, proj_outlays_net_interest, proj_debt_held_by_public, and each
-- with _gdp_share), the same as `variable` in projections.json.
-- value_text is exactly as published, in `unit` ('millions' for OMB's tables; for CBO 'billions', or 'percent of GDP' for
-- a _gdp_share variable); raw_path is the saved file. CBO's rows are its projected years only: the first year of a vintage
-- is an actual year, which is checked against Treasury's (the compilation.cbo.* checks) and not stored here.
CREATE TABLE projections (
  publisher   TEXT NOT NULL,
  vintage     TEXT NOT NULL,
  kind        TEXT NOT NULL,
  fiscal_year INTEGER NOT NULL,
  variable    TEXT NOT NULL,
  value_text  TEXT NOT NULL,
  unit        TEXT NOT NULL,
  raw_path    TEXT NOT NULL
);

-- Results of checking the figures.
-- kind:   internal | cross_table | revision | cross_dataset | external | completeness | freshness | compilation
--   compilation: OMB's Historical Tables against Treasury's statements (src/validate.mjs, ombChecks): a second
--   compilation made from the same agency reports, so agreement shows the two read the books alike, not that the books
--   are right. A check about OMB's files as a whole that could not be run has no fiscal year (fiscal_year NULL).
-- status: pass | fail | revised | known | skipped   (see src/validate.mjs)
-- A check that could not be run is stored as skipped, with the reason in `detail`; it is never left out.
-- Amounts are NULL for checks that do not compare two amounts (completeness, freshness).
CREATE TABLE validations (
  fiscal_year     INTEGER,
  check_id        TEXT NOT NULL,
  kind            TEXT NOT NULL,
  name            TEXT NOT NULL,
  ours_cents      INTEGER,
  theirs_cents    INTEGER,
  diff_cents      INTEGER,
  tolerance_cents INTEGER,
  status          TEXT NOT NULL,
  compared_with   TEXT,
  detail          TEXT
);
CREATE INDEX validations_year ON validations (fiscal_year, kind);
CREATE INDEX validations_status ON validations (status);

-- Context written by contributors (notes/notes.json). A pattern ending in * matches a prefix of figures.id.
CREATE TABLE notes (
  id      TEXT PRIMARY KEY,
  title   TEXT NOT NULL,
  body    TEXT NOT NULL,
  sources TEXT NOT NULL,
  added   TEXT,
  author  TEXT
);
CREATE TABLE note_figures (
  note_id TEXT NOT NULL REFERENCES notes(id),
  pattern TEXT NOT NULL,
  PRIMARY KEY (note_id, pattern)
);

CREATE VIEW v_figures AS
SELECT fiscal_year, id, kind, parent_id, rank, label, description,
       value_cents / 100.0 AS value_usd,
       prior_cents / 100.0 AS prior_usd,
       source_id, record_date, field, calc, verify_url, raw_path
FROM figures;

CREATE VIEW v_validations AS
SELECT fiscal_year, check_id, kind, name, status,
       ours_cents / 100.0 AS ours_usd,
       theirs_cents / 100.0 AS theirs_usd,
       diff_cents / 100.0 AS diff_usd,
       tolerance_cents / 100.0 AS tolerance_usd,
       compared_with, detail
FROM validations;

-- One row per fiscal year with the headline numbers.
-- record_date is the date of the statement (receipts, outlays, balance). debt_date is the day the debt
-- figure is for: the same day in a finished year, and for the year in progress the newest daily figure,
-- which is later than the statement.
CREATE VIEW v_summary AS
SELECT y.fiscal_year, y.complete, y.period, y.record_date,
       MAX(CASE WHEN f.id = 'receipts.total' THEN f.value_cents END) / 100.0 AS receipts_usd,
       MAX(CASE WHEN f.id = 'outlays.total'  THEN f.value_cents END) / 100.0 AS outlays_usd,
       MAX(CASE WHEN f.id = 'balance'        THEN f.value_cents END) / 100.0 AS balance_usd,
       MAX(CASE WHEN f.id = 'debt.total'     THEN f.value_cents END) / 100.0 AS debt_usd,
       MAX(CASE WHEN f.id = 'debt.total'     THEN f.record_date END) AS debt_date,
       -- The two parts of the debt at face value, from Debt to the Penny on the same day as debt_date, or the
       -- Friday before it when the year ended on a weekend (their own record_date in figures says which).
       MAX(CASE WHEN f.id = 'debt.public'    THEN f.value_cents END) / 100.0 AS held_by_public_usd,
       MAX(CASE WHEN f.id = 'debt.intragov'  THEN f.value_cents END) / 100.0 AS intragov_usd,
       -- As last revised by Treasury; falls back to the September figure when there is no later statement.
       COALESCE(MAX(CASE WHEN f.id = 'receipts.total_latest' THEN f.value_cents END), MAX(CASE WHEN f.id = 'receipts.total' THEN f.value_cents END)) / 100.0 AS receipts_latest_usd,
       COALESCE(MAX(CASE WHEN f.id = 'outlays.total_latest'  THEN f.value_cents END), MAX(CASE WHEN f.id = 'outlays.total'  THEN f.value_cents END)) / 100.0 AS outlays_latest_usd,
       COALESCE(MAX(CASE WHEN f.id = 'balance_latest'        THEN f.value_cents END), MAX(CASE WHEN f.id = 'balance'        THEN f.value_cents END)) / 100.0 AS balance_latest_usd
FROM fiscal_years y
LEFT JOIN figures f ON f.fiscal_year = y.fiscal_year
GROUP BY y.fiscal_year;
