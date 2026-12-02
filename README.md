# OpenGov

Open, auditable US government fiscal data: how much money comes in, where it goes, the deficit, and the debt.

This repository has two parts. The **data layer** downloads official figures, stores them in a database, keeps them current on a schedule, and cross-checks them against other sources. The **site** (`index.html` and `web/`) shows them: a full-width flow diagram of where the money comes from and goes, which opens level by level (purpose, program, what the program buys, who received it), a map of federal money by state, a page for each state (what its federal money was for, a county map, and the state government's own budget), and the gap over time. Run `npm run serve` and open http://localhost:4173.

Every figure keeps the exact published rows it came from, plus a link that asks the Treasury's own API for those rows, so nobody has to trust OpenGov. A number the site works out itself (a group, a remainder, a sum of several published rows) is labelled "calculated by OpenGov" and says what it is made of.

Covered today: the federal government, fiscal years 2015 to the present (receipts, spending by purpose, spending by agency down to individual program lines, deficit), the programs and recipients beneath each purpose from fiscal year 2017, and the national debt back to the close of 1789. For each state: federal award money by program, contractor, and county (fiscal years 2015 on), and the state government's own revenue and spending (2022 and 2023, the years the Census Bureau publishes in this form).

## Quick start

Requires [Node.js](https://nodejs.org) 24 or newer. There is nothing to install: no dependencies.

```sh
npm run build     # build data/opengov.sqlite from the saved data (offline, a few seconds)
npm run update    # download the latest, rebuild, validate, check freshness, and say what was and was not refreshed
npm run report    # show every validation result that is not a plain pass
npm test          # test the calculations, the downloader (against a canned network), the built database, the JSON export, the site's diagrams, and the page and maps themselves
npm run sql -- "SELECT * FROM v_summary ORDER BY fiscal_year DESC LIMIT 5"
```

`npm test` fails when the database has not been built. Run `npm run build` first, or set `OPENGOV_SKIP_DATABASE_TESTS=1` to run only the tests that need no database.

## What you get

| Path | What it is |
|---|---|
| `data/opengov.sqlite` | The database. Rebuilt from `data/raw/` on every build, so it is not committed. |
| `data/export/` | The same data as plain JSON, for a static site that cannot open a database. |
| `data/raw/` | Every government response as saved. `manifest.json` has a checksum of each saved file and three times for it: when the file last changed (`changed_at`), when the figures now in it were downloaded (`downloaded_at`, which does not move when a later download returns the same figures), and when it was last checked against its source (`checked_at`). `downloaded_at` is earlier than `changed_at` for a file that has since had a missing recipient list put into it, and for no other. Every entry has had all three since the update of 2 December 2026; for a manifest written before that, the build works the missing ones out (`src/sources.mjs`). Treasury's API rows are saved as returned; the other sources are saved as the rows read from the response. The Census workbook is saved as its table plus the workbook's SHA-256, not the .xlsx itself. The build reads only the files the manifest lists and stops if a file's SHA-256 is not the one recorded. |

### Database tables

The schema, with comments, is in [`db/schema.sql`](db/schema.sql). Money is stored as whole cents so sums are exact, and each amount is read from the digits of the published text; the `v_*` views add dollar columns.

| Table or view | Contents |
|---|---|
| `figures` | Every published number: its fiscal year, id, kind, label, value, source, and `verify_url`. |
| `figure_rows` | The published rows behind each figure, with Treasury's own name and amount text. |
| `fiscal_years` | One row per fiscal year: whether it is complete, and the months it covered (`period`). |
| `flow` | The two balanced sides of a money-flow diagram for each year. |
| `spending_detail` | Beneath each purpose: programs, what each buys, and recipients, from USAspending.gov. A different measure from `figures`; see below. |
| `spending_detail_years` | Which quarter each year of `spending_detail` runs through, and whether that is the full year. |
| `state_awards` | Federal award money by state, from USAspending.gov. |
| `state_detail` | Inside each state: county totals, the largest assistance programs, and for contracts the largest agencies and recipients. |
| `award_years` | What each year of `state_awards` and `state_detail` covers, when its figures were downloaded, and whether its awards are settled. |
| `state_budgets` | Each state government's own revenue, spending, debt, and holdings, row by row as the Census Bureau publishes them, for the 50 states. The workbook's "United States" column is not stored here (it is in `raw_rows`). |
| `validations` | Every check and its result, including checks that could not be run, with the reason. |
| `sources`, `raw_files`, `raw_rows` | Where the data came from, when each file's figures were downloaded and when it was last checked against its source, and every row of every saved file. |
| `notes`, `note_figures` | Context written by contributors. |
| `v_summary` | Headline numbers per fiscal year, with the date of the statement and the date of the debt figure. |
| `v_figures`, `v_validations` | The same tables with amounts in dollars. |

Figure kinds: `total`, `latest_total`, `receipt`, `function` (spending by purpose), `agency`, `bureau` (child of an agency through `parent_id`), `line` (a program or line inside a bureau or another line, also through `parent_id`), `balance`, `debt`, `flow`.

```sql
-- Spending by purpose in fiscal year 2026, largest first
SELECT label, value_usd FROM v_figures WHERE fiscal_year = 2026 AND kind = 'function' ORDER BY rank;

-- The published rows behind one figure
SELECT line, description, amount FROM figure_rows WHERE fiscal_year = 2026 AND figure_id = 'receipts.social_insurance_and_retirement_receipts';

-- Bureaus inside one agency
SELECT label, value_usd FROM v_figures WHERE fiscal_year = 2026 AND parent_id = 'agency.department_of_education' ORDER BY rank;
```

## Sources

All data is public and needs no API key.

| Source | Publisher | Role |
|---|---|---|
| [Monthly Treasury Statement](https://fiscaldata.treasury.gov/datasets/monthly-treasury-statement/), Tables 5 and 9 | U.S. Treasury | Primary: receipts, spending, deficit |
| [Historical Debt Outstanding](https://fiscaldata.treasury.gov/datasets/historical-debt-outstanding/) | U.S. Treasury | Primary: year-end debt |
| [Debt to the Penny](https://fiscaldata.treasury.gov/datasets/debt-to-the-penny/) | U.S. Treasury | Primary: latest debt. Validation: year-end debt |
| [USAspending.gov](https://www.usaspending.gov/) awards by state | U.S. Treasury | Supplementary: federal award money by state (`state_awards` table). Measures awards, not total spending, so it does not add up to the budget totals and is not cross-checked yet |
| [USAspending.gov Spending Explorer](https://www.usaspending.gov/explorer/budget_function) | U.S. Treasury | Supplementary: the programs beneath each purpose, what each buys, and who received it (`spending_detail` table). Measures obligations, not net outlays; see "Two measures of spending" |
| [USAspending.gov](https://www.usaspending.gov/search) awards within each state | U.S. Treasury | Supplementary: county totals, programs, and contractors per state (`state_detail` table). Awards, not outlays |
| [Annual Survey of State Government Finances](https://www.census.gov/programs-surveys/state.html), Table 1 | U.S. Census Bureau | Supplementary: each state government's own budget (`state_budgets` table). Published as a workbook about two years after the fiscal year |
| Monthly Treasury Statement, Table 1 | U.S. Treasury | Validation, and the latest revised totals |
| [FRED](https://fred.stlouisfed.org/) series FYFR, FYONET, FYFSD, GFDEBTN | Federal Reserve Bank of St. Louis | Validation |

## How the data is validated

Every build runs these checks and stores each result in the `validations` table.

| Kind | What is compared | A mismatch means |
|---|---|---|
| `internal` | The parts against Treasury's own totals in the same statement: receipts, purposes, and agencies against the totals, every agency, bureau, and line against the lines beneath it, and every line beneath the agencies against total spending. The statement's prior-year column is checked the same way at the top level | `fail` |
| `cross_table` | Totals against a different table of the same statement. The totals "as last revised" against the prior-year column of the same later statement | `fail` |
| `cross_dataset` | Year-end debt against a second Treasury dataset, from 1993. A year-end on a weekend is compared with the Friday before | `fail` |
| `external` | Against FRED: annual totals to the cent; year-end debt (fiscal years 1977 on) within $1 million, the unit FRED publishes it in | `fail` |
| `revision` | A finished year against what later statements say about it | `revised`, or `fail` if the change is more than 1% of the year's total spending |
| `completeness` | Each saved USAspending file has all 50 states and DC, every state's lists, and programs for every purpose with an amount | `fail` |
| `freshness` | The newest date saved here against the newest date Treasury has published, live | `fail` |

Statuses:

- **pass**: the numbers agree within the stated tolerance.
- **fail**: they do not. The build and the scheduled job exit with an error.
- **revised**: Treasury has since changed a finished year's total. This is normal. See below.
- **known**: a mismatch someone has investigated and explained in [`validation/known-discrepancies.json`](validation/known-discrepancies.json). It stays visible, and becomes a failure again if either of the two amounts changes.
- **skipped**: the check could not be run, and the reason is recorded: the other source has not published that period, does not cover it, or was not downloaded. About half of all checks are recorded this way, nearly all of them year-end debt from years no second source reaches (Debt to the Penny begins in 1993; FRED's debt series is comparable from fiscal year 1977).

### Revised years

Treasury keeps adjusting a fiscal year after it ends. Only the September statement has the full breakdown by purpose and agency, so those figures (`receipts.total`, `outlays.total`, `balance`, and everything beneath them) come from September and add up exactly. Treasury's most recent totals for the same year are published next to them as `receipts.total_latest`, `outlays.total_latest`, and `balance_latest`, and `v_summary` has `*_latest_usd` columns. Most revisions are tiny; a few are not (fiscal year 2024 spending was later revised by about 0.25%).

### Two measures of spending

The headline figures, and everything under "By agency", are Treasury's **net outlays**: money actually paid out, minus certain collections. They add up exactly, and each level is checked against the one above it.

The levels beneath a purpose (programs, what they buy, recipients) come from USAspending.gov and are **obligations**: money committed during the year, counted gross. They are larger, sometimes much larger, because money moved between government accounts is counted and collections are not subtracted. For fiscal year 2026, Social Security is $1.67T paid out and $1.75T committed; Medicare is $1.07T paid out and $2.14T committed, mostly because general-fund payments into the Medicare trust funds are counted as well as the benefits those funds pay. The site says which measure it is showing at every level and never mixes the two in one diagram: inside a purpose the left node is USAspending's total for that purpose, with USAspending as its source. Treasury does not publish a breakdown of each purpose by program, so there is no net-outlay equivalent to use instead.

Other things to know about this detail:

- "What it buys" and recipients are downloaded only for the ten largest programs of each purpose, and recipients for the three largest kinds of spending in each. Only the 15 largest recipients are kept; a summary row records how many there were and their total. The limits are in `src/explorer.mjs`.
- USAspending ties only part of the money to named recipients. Payments to individuals appear as one "multiple recipients" total, and some contract spending is not linked at all (Defense is the largest gap). The site shows recipients only where at least a tenth of the amount is linked. Award records with no recipient name (USAspending prints "Blank Recipient"; the site shows "No recipient named") do not count towards that tenth.
- Money an account reported that no award record covers is drawn as "Not linked to a recipient". Where the award records add up to more than the account reported, the heading stays the account's amount and the note gives the difference.
- Amounts below zero (programs, kinds of spending, recipients) cannot be drawn. Each level is headed by the published amount, and a note gives what is not drawn, in dollars.
- USAspending's API fails on some recipient lists (HTTP 502 after a minute), and not always on the same ones. A list it does not return is recorded as a `recipient_unavailable` row and asked for again on later runs, four per run in turn. A list saved earlier is never replaced by a failure. A list downloaded at a different time from the rest of its year carries its own `downloaded_at`.
- These figures are not cross-checked against a second source. What is checked: programs add up to their purpose and object classes to their program to the cent (an answer from USAspending in which they do not is taken for cut off and is not saved), a recipient list kept whole adds up to its total, and purposes are paired with Treasury's by function code.

### State data

- **Federal money in a state** counts awards by the place the money was used. Money is often recorded where an organisation is based: North Dakota's total is dominated by about $94B of Medicare payments recorded in Cass County, far more than its residents' own care. Read a state's or county's figure as "recorded there", not "received by the people there".
- **Award data for a year keeps arriving after the year ends.** Defense contracts reach USAspending months late: on 1 December 2026 it had $2.0B of Defense contracts for August and September 2026, against $146.7B for the same months a year earlier. Each year's award files in `data/export/` say when their figures were downloaded (`downloaded_at`), when the fiscal year ended (`fiscal_year_end`), and whether the awards are settled (`awards_settled`: downloaded six months or more after the year ended, a rule of thumb). `downloaded_at` is the download that last returned different figures. A later download that returns the same figures does not move it, so the date is the day the figures shown were recorded, not the last day USAspending was asked. The database has the same in `award_years`. Until a year is settled the site does not show it as final: it says so and gives the day the figures were recorded.
- **Counties** cover only the money USAspending records against a county. Across the 50 states and DC they add up to 73% to 83% of the state totals in finished years, and for a single state anything from 1% to 98%; the site states the share under every county map. For finished years the tests check that a state's counties never add up to more than the state and that their share of it does not fall to under half of the year before's; for every year, that each per-person figure is the amount divided by the population.
- **Connecticut.** USAspending records the state's money under its nine planning regions (part of it in fiscal year 2024, nearly all from 2025). Its county data returns only the eight old counties, so from 2025 the site shows a list in place of a county map, and says why, until the region rows are downloaded.
- **Per-person figures** divide by the 2020 Census population in every year, because that is the one count USAspending reports.
- **The map total** covers the 50 states and DC. The five territories are counted separately and not drawn. DC is drawn as a marked square beside its location. An unseen area 44 pixels across around the square takes the same click, so it can be touched on a phone.
- **An amount below zero** (more cancelled than newly awarded) is shown hatched on county maps and named in the notes on state diagrams.
- **The request printed on a state card** is the one the downloader sent (40 programs, 15 contractors, contracts and the state total by place of performance). USAspending keeps revising recent years, so a live answer can differ from the saved figure until the next download.
- **A state's own budget** covers the state government only, not its cities, counties, or school districts. The Census table's totals leave out pension and other insurance trust funds, so the site keeps those apart too. The tests check that every total in the table, the three headline totals included, equals the rows beneath it exactly once the insurance trust rows are left out, for every state and year. The row "Intergovernmental revenue" is shown as "From other governments (mostly federal)"; the table does not split federal from local.
- The row number shown with each state budget figure is the row in the published workbook's worksheet, and `line` in the saved file the site links to is the same number. (Both saved files were saved again on 2 December 2026 with worksheet rows. Before that they numbered each row by its position in the file, one less; a saved file that does not say its rows are worksheet rows is no longer read.) The workbook marks some cells "X", footnoted "X - Not available."; they are stored as empty, never as zero.
- The Census workbook is read directly (an .xlsx is a zip of XML; see `src/census.mjs`), so no API key is needed. The Census Bureau's own API has the same data for more years but requires a key.
- USAspending drops connections from a client that asks too fast. The downloader goes two requests at a time; if a run is cut off, the missing years are picked up by the next run. A short or empty answer is refused and the saved copy kept. So is an answer without a state, a territory, or (for a year that is over) a county or part of a state's lists that the saved copy has: nothing USAspending sends tells a cut-off list from one a place has really left, so the run reports it and a person decides. Deleting the saved file accepts the answer. If the next run refuses the same file's answer again, that run fails (see "Keeping the data current").

### What validation does not prove

FRED republishes Treasury's figures, so agreement with FRED shows OpenGov read the right rows, periods, and units. It does not independently confirm Treasury's accounting. No source independent of Treasury's books is checked yet.

Year-end debt before fiscal year 1977 has no second source at all: 188 year-ends, back to 1789. Two errors that cancel inside one table would pass every arithmetic check; the checksum of each saved file guards against a file altered after it was downloaded, not against a wrong number at the source.

Nor does the checksum guard against someone who alters a saved file and rewrites its checksum in the manifest: a state's list of programs cut from 40 to 5 that way passes the build and every test. A count of rows kept beside the checksum would not help, because whoever can rewrite the one can rewrite the other. The guard against that is the repository's history, where a change to `data/raw/` that no update made can be seen.

## Keeping the data current

`npm run update` downloads everything again except older years of the USAspending detail (below), so a revision to an old month is noticed (the changed file is reported as `REVISED`), then rebuilds, validates, and asks Treasury whether anything newer exists. It ends with a summary of what was and was not refreshed and checked. It exits with an error when a check fails, when Treasury has data newer than what is saved, when something the site shows could not be downloaded and no saved copy exists, when Treasury's own statements or debt history cannot be downloaded or come back short, or when a source's answer for the same file is refused in two runs running (below).

A file is written only when its contents differ from the saved copy, and a download never costs anything already saved. An answer that is empty, has fewer than half the rows of the saved copy, or has lost an entry the saved copy has (a line of a statement, a year-end, a state, a county) is refused: for the cross-check and supplementary sources the saved copy stays and the summary says so; for Treasury's statements and debt history the run stops. A saved year of the Spending Explorer is never replaced by an earlier quarter of the same year. If Treasury's list of published months lacks a month that is saved here, the run stops before downloading anything. The only file a run ever removes is last month's statement, once a later month of the same fiscal year has been saved in its place. That goes table by table: if the new month's Table 1 cannot be downloaded, last month's stays, and the build goes on taking the previous year's totals "as last revised" from it.

Nothing is written until every source has been asked. A run that stops before that (a request to Treasury that fails, an answer from Treasury that is refused, the process killed) leaves `data/raw/` and its manifest exactly as they were: the build still reads them, and the next run holds every answer to the saved copies as if the stopped run had not happened. The files are then put in place one after another, each recorded in the manifest at once, so the two still agree if the run is stopped between two files. The lines `new`, `REVISED`, and `filled` are printed as each file is written, after the last download.

One refused answer does not fail a run: the saved copy stands in, and the last line says that not every source could be refreshed. The same file's answer refused again in the next run does. The update then exits with an error and its last line names the source, because either the source keeps answering short or it has really withdrawn something, and a person has to look. Until someone does, that file is not refreshed, and while a year of USAspending detail is refused no older year of the same source is compared. A source that does not answer at all (an HTTP error, no connection) is not a refusal and does not fail a run this way; the next run asks again.

The USAspending detail takes several hundred requests per year, so a year is downloaded when it is missing and the two most recent years are refreshed weekly. Each older year is compared with USAspending in turn, one per source per run (about 22 requests): its purposes and programs, or its county totals and state contracts totals. It is downloaded again only if an amount differs. A change beneath those levels that leaves them unchanged is not seen. Delete a file in `data/raw/` to force a fresh copy on the next update.

**On GitHub:** [`.github/workflows/update-data.yml`](.github/workflows/update-data.yml) runs it daily, commits `data/raw/` and `data/export/` when the data in them has changed, and attaches the database to the run. A run in which no source has changed leaves both as they were, apart from the times in `manifest.json`, and commits nothing. (The manifest's times are then not kept either, so the next run compares the same older year and asks for the same recipient lists again, and an answer it refuses counts as refused for the first time.) If the update or a test fails, the job fails and nothing is committed. It starts running once the repository is on GitHub with Actions enabled.

**On your own machine or server**, add a line like this with `crontab -e`:

```
17 22 * * *  cd /path/to/opengov && npm run update >> update.log 2>&1
```

Treasury publishes the debt every business day and the Monthly Treasury Statement on the 8th business day of each month.

## Layout

```
index.html             the site's page: draws the diagrams, charts, and maps (no build step; loads state outlines from a CDN)
web/lib.js             loading the data and formatting numbers
web/views.js           what each federal diagram and pop-up shows
web/state-views.js     what each state diagram, map note, and pop-up shows
web/map.js             loads the map outlines from the CDN and hands them to map-draw.js
web/map-draw.js        draws the maps from the outlines it is given (loads nothing, so the tests run it)
web/county-outlines-2023.json  the few outlines the CDN file lacks (Connecticut's nine planning regions, Alaska's Chugach
                       and Copper River census areas), from the Census Bureau's boundary file cb_2023_us_county_5m
demos/                 earlier design sketches
bin/opengov.mjs        command line
src/sources.mjs        every dataset, and how to build a verification link
src/fetch.mjs          download, refuse short answers, detect revisions
src/explorer.mjs       download the programs, object classes, and recipients beneath each purpose
src/state-detail.mjs   download county totals, programs, and contractors for each state
src/census.mjs         download and read the Census Bureau's state finance workbook
src/transform.mjs      rows -> figures (pure, no network)
src/validate.mjs       cross-checks, and what a list must still hold when it is downloaded again (pure, no network)
src/status.mjs         live freshness check
src/summary.mjs        what an update run did and did not do, in words
src/build.mjs          write the database and the JSON export
src/plain-language.mjs plain-language names for Treasury's categories
db/schema.sql          database schema
validation/            known, explained discrepancies
notes/notes.json       context notes from contributors
test/                  tests; test/site*.test.mjs check the site's diagrams and pop-ups against data/export/;
                       test/site-page.test.mjs runs index.html's own script and the map against stand-ins for the browser
```

## Limits to know about

- Amounts are in the dollars of their own year: not adjusted for inflation or the size of the economy.
- The Treasury API publishes the Monthly Treasury Statement from fiscal year 2015 onward. Earlier years have debt only.
- Fiscal years did not always run October to September: they were calendar years through 1842, January to June in 1843, and July to June through 1976. Treasury dates the early year-end debt the first day of the next year, so the first figure, fiscal year 1789, is dated 1 January 1790. `fiscal_years.period` says what each year covered.
- Only September statements and the latest month are stored (last month's statement is removed once a later month of the same fiscal year has been saved; a September statement is never removed), so there is a full-year view and a year-to-date view, but no month-by-month series yet.
- For the year in progress, receipts and spending run through the latest monthly statement and the debt is the newest daily figure, a later date. The site prints both dates under the headline numbers. By purpose, the diagram can be drawn before collections: the centre still shows total spending, and a note gives both amounts. By agency, "All other agencies" can be below zero and is then shown with its true amount as the thinnest line.
- Spending is net: some collections are subtracted from spending instead of counted as receipts. That is Treasury's convention.
- "Borrowed" on the site is the year's deficit: spending minus receipts. Total debt moves by a different amount, because it also counts what the government owes its own trust funds and moves with the Treasury's cash balance and federal lending. The site gives both amounts.
- OpenGov is an independent project. It is not affiliated with the U.S. government.

## Contributing and license

See [CONTRIBUTING.md](CONTRIBUTING.md). Code is under the MIT License ([LICENSE](LICENSE)). The government data in `data/` is in the public domain.
