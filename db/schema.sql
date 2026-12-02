-- OpenGov database. Rebuilt from data/raw/ on every `opengov build`; never edited by hand.
-- Money is stored as whole cents (INTEGER) so sums are exact. Each amount is read from the digits of
-- the published text, with no floating-point step in between. The v_* views add dollars.

CREATE TABLE meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Where data comes from. role: 'primary' (figures are built from it), 'supplementary' (shown beside the
-- figures, measured differently), or 'validation' (cross-checks only).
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

-- Every row of every saved file, as saved. `data` is the full row as JSON.
-- `line` is Treasury's own line number where a row has one, and otherwise the row's position in the saved file.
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
-- kind: total | latest_total | receipt | function | agency | bureau | line | balance | debt | flow
--   latest_total: a finished year's total as Treasury last revised it (ids ending in _latest)
--   bureau: a line directly beneath an agency. line: a program or line inside a bureau or another line.
--   Both point at the figure above them through parent_id.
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
CREATE TABLE state_awards (
  fiscal_year      INTEGER NOT NULL,
  state_code       TEXT NOT NULL,
  state_name       TEXT,
  amount_cents     INTEGER,
  population       INTEGER,
  per_person_cents INTEGER,
  raw_path         TEXT NOT NULL,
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

-- Results of checking the figures.
-- kind:   internal | cross_table | revision | cross_dataset | external | completeness | freshness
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
       -- As last revised by Treasury; falls back to the September figure when there is no later statement.
       COALESCE(MAX(CASE WHEN f.id = 'receipts.total_latest' THEN f.value_cents END), MAX(CASE WHEN f.id = 'receipts.total' THEN f.value_cents END)) / 100.0 AS receipts_latest_usd,
       COALESCE(MAX(CASE WHEN f.id = 'outlays.total_latest'  THEN f.value_cents END), MAX(CASE WHEN f.id = 'outlays.total'  THEN f.value_cents END)) / 100.0 AS outlays_latest_usd,
       COALESCE(MAX(CASE WHEN f.id = 'balance_latest'        THEN f.value_cents END), MAX(CASE WHEN f.id = 'balance'        THEN f.value_cents END)) / 100.0 AS balance_latest_usd
FROM fiscal_years y
LEFT JOIN figures f ON f.fiscal_year = y.fiscal_year
GROUP BY y.fiscal_year;
