# Backlog

## Now

- **The five federal additions are built** on the branch `federal-additions` (2 to 5 December 2026), each package reviewed, the review's findings fixed, and the documentation brought up to date (README, CONTRIBUTING, notes, the scheduled job's timing). `npm test` passes. Merging is the owner's pull request; nothing is committed yet. What each addition delivered is under "Federal additions (built)"; what was left out, and why, under "Deferred from the federal additions".
- **The scheduled job on `main` failed on 4 December 2026** on the snapshot test of `test/site-page.test.mjs` (`M727,124.000000` against `M727,124`: float noise in a path, which the old normaliser rounded only at seven decimals or more). A failing job commits nothing. The fix is in this branch: `test/site-page.test.mjs` rounds every decimal in a snapshot alike.
- **Each spring** the owner moves the pinned OMB edition, and once or twice a year adds a CBO vintage, following CONTRIBUTING ("Moving the OMB edition", "Adding a CBO vintage"). The daily run reports when either is due.

## Federal additions (built)

Researched on 2 December 2026 (every source opened, needing no key, with a real FY2025 figure read and reconciled), specified the same day, built 2 to 5 December 2026. The owner asked for all five (A to E below); the research's sixth group, further depth, was not part of them and is under "Not started".

**A. Amounts in perspective.** The switch Show amounts as (Dollars, % of GDP, {base year} dollars, Per person) converts the headline numbers and the three charts over time. GDP is BEA's fiscal-year mean of four quarters (A191RC, one saved file per release that changes it, with the earlier amount shown after a revision; OMB's Table 10.1 for 1940 to 1947), CPI-U is FRED's CPIAUCNS checked month by month against BLS, and the population is the Census Bureau's estimate for 1 July (pinned files back to 1940, every vintage since 2020). The state map's per-person figures now divide by the Census estimate. `perspective.json`; `fiscal_year_context` and `series_values` in the database; checks `external.bls_cpi.*`, `internal.census_states_sum.*`, `revision.gdp.*`, `revision.population.*`.

**B. The debt explained.** The debt section: owed outside the government and to its own accounts (Debt to the Penny), who holds the part owed outside (Treasury Bulletin OFS-2, the Federal Reserve calculated), which accounts hold the rest (MTS Table 6, Schedule D), the six Table 6 amounts from the deficit to borrowing from the public, and debt held by the public as the budget measures it since 1940. The interest section: net interest against the largest purpose below it, the steps from interest on Treasury securities to net interest, the average interest rate every month since 2001, and interest since 1940. `trust-funds.json`, `debt-holders.json`, `interest-rates.json`, `gov_accounts` and the `financing.*`, `debt.public`, `debt.intragov`, `debt.public_budget` figures; Interest Expense kept as a check of Table 5. Each part of a finished year is now also checked against Treasury's own later restatement (`revision.part.*`, `restated` in the export, both amounts in its pop-up).

**C. Social Security and Medicare trust funds.** One section, four funds (Social Security retirement and disability, Medicare hospital, and doctors and drugs), from MTS Table 8: money in, money out, holdings and their change, checked against Tables 5 and Schedule D. The Trustees' reports are linked.

**D. History back to 1940, and a second compilation.** OMB's Historical Tables (Budget for Fiscal Year 2027, pinned) give the gap since 1940, a card for each year before 2015 (purposes and receipt sources), and debt held by the public and net interest since 1940 (`history.json`). OMB's tables are checked against themselves and its Public Budget Database, and against Treasury's statements for 2015 to 2025 (`compilation.omb.*`, a new kind). Every difference above OMB's rounding is recorded with both amounts: 237 OMB-against-Treasury results are `known`, most with "cause not found".

**E. Plans and outlook.** Inside a purpose, Paid out (OMB's accounts, net outlays: `accounts/<fy>.json`, 2015 to 2025) opens first, beside Committed (USAspending.gov, as before). CBO's ten-year baseline (three vintages at a pinned commit) is drawn dashed after the newest finished year on the gap, debt and interest charts and in "Where it is heading", with how past projections compared, each first year checked against Treasury (`compilation.cbo.*`). The President's request for 2027 beside OMB's estimate for 2026 and Treasury's actual (`request.json`), labelled a proposal.

The daily job, measured on 5 December 2026 in scratch copies of the project: an ordinary day took 5 minutes 31 seconds for the update (150 requests) and 55 seconds for `npm test`; the longest ordinary day (the weekly download of both kinds of USAspending detail, a BEA release and a new OMB edition, the last two as stand-ins) took 21 minutes 31 seconds (1,012 requests) and 56 seconds. The job's limit (now 60 minutes, from 90) and its comment in `.github/workflows/update-data.yml` were set from these, beside GitHub's own times for the job before the additions (update about 6 minutes 45 seconds, tests about a minute, in the three runs of 2 to 4 December).

## Deferred from the federal additions

Left out by the spec, each with its reason:

- **TIC foreign holders by country.** Two text layouts, a splice rule (the history file ends December 2025, and its December 2025 total is $9,269.5B against $9,270.5B in the current table), partial market valuation and attribution by custodian. OFS-2 already gives the foreign total.
- **The Federal Reserve's own figures (H.4.1 or the New York Fed's SOMA holdings).** A 127 MB XML, and the New York Fed's licence terms. The year-end Federal Reserve figure is calculated from OFS-2 and Debt to the Penny and checked against OMB Table 7.1 within $0.1B.
- **The debt limit (MSPD Table 2).** It answers none of the five questions, suspensions are published as 0 (June to December 2024), and its line arithmetic needs a $1.5M allowance. Small; add later with its own rules.
- **The composition of the debt (MSPD Table 1;** bills are 21.5% of marketable debt). Medium value, beside the rate chart later.
- **Interest Expense by type of security.** Saved, and used as a check only, until a composition view exists.
- **OMB Table 3.2 subfunctions 908 and 909 in the interest steps.** They would put a third compiler in one list, and OMB's net interest is $293.9M off Treasury's. (They are drawn inside Net interest's paid-out level, which is OMB's throughout.)
- **Treasury's text archive, FY1998 to 2014.** A fixed-width parser whose layout was verified for 2 of 17 years, with an encoding that varies (cp1252 in 2014) and amounts in millions. It is the first follow-up for a Treasury check of OMB's 1998 to 2014 history.
- **CBO's historical budget data.** Not independent: it republishes OMB's earlier editions for FY2015 to 2023 and Treasury for 2025, and its FY2024 outlays match no source found.
- **CBO's projections by account (3.7 MB a vintage).** Projected-against-actual rows by purpose would mix forecast error with OMB's classification differences (General Government: OMB's outlays are $4.0B to $6.1B a year above Treasury's for 2015 to 2025 in the Budget for Fiscal Year 2027).
- **Treasury's Combined Statement, Part Three (30 printed-report workbooks a year), and USAspending's gross outlays** ($9.81T against $7.01T net in FY2025). The Public Budget Database already gives net outlays by account.
- **Trust funds other than the four.** The Highway Trust Fund does not reconcile (Table 8 $74.30B against the FHWA line's $56.04B in FY2025).
- **The Trustees' depletion dates.** SSA's pages answer scripts with HTTP 403 and there is no machine-readable row to trace, so the site links the reports and prints no date.
- **Past Presidents' requests against what was spent.** Needs one older edition per year, and GovInfo has no spreadsheets of the FY2026 edition.
- **Projections in dollars of one year or per person.** CBO publishes no projected price index or population in this file.
- **County population estimates.** From 2020 the Census Bureau counts Connecticut by planning region, which the saved county rows do not have, so counties keep USAspending's 2020 count and the county note says so.
- **The 2010 to 2020 intercensal state estimates** (51 age-by-sex workbooks). Vintage 2020 is used for 2015 to 2019, and named.
- **A month-by-month series and timing-adjusted year-to-date comparisons.** They need every monthly statement saved, which changes the storage rule.
- **Enacted appropriations by bill, and CBO's Monthly Budget Review.** No keyless machine-readable source.
- **A recorded comparison between the outgoing and incoming OMB editions (`revision.omb_edition`).** Not designed yet: which amounts it compares, its tolerance and its statuses need a spec of their own. It is development work, not a step of the yearly move; the pull request that first moves the pin is the first with two saved editions to test it on (CONTRIBUTING, step 10).
- **The GDP price index as a second deflator.** One named index is clearer; the README names the alternatives and their FY2015 to 2025 factors.
- **Stricter independent checks** (the Financial Report of the U.S. Government, BEA's federal government accounts). They use different accounting concepts and need their own research.

Not done by the builders, each with its reason:

- **Tracing the remaining OMB-against-Treasury differences to accounts.** General Government −$4.0B to −$6.1B a year, Natural Resources, Agriculture, Community Development, Defense, Education, a residual of up to $5.4B in debt held by the public, and the FY2012 Federal Reserve holdings gap of $4.86B are recorded as known with "Cause not found", as the spec allows. Only causes that could be worked out from the saved files are stated (Treasury's own restatements, Foreign Military Sales, the entities' outlays by purpose); 25 of the 26 grouped entries have `cause_found: false`.
- **Rings for past projections on the gap chart and on the debt and interest charts since 1940.** The spec's "deficit, debt and interest charts" were taken as the three small charts of "Where it is heading", where the rings are drawn. On the gap chart the deficit is a shaded area with nothing for a ring to sit on, so the deficit's track record is a line of sentences under it instead. Add rings to the two charts since 1940 if wanted.
- **A guard that catches every cut-off CBO file that has no saved copy.** The guards (a final line break, the header, three fields a line, the five series complete over at least 10 projected years) miss only a cut ending exactly on a line in the last 20 lines (2024-06, 2025-01) or 218 lines (2026-02), all variables OpenGov does not read. GitHub's ETag is not the file's SHA-256, and pinning row counts was beyond the spec. A cut-off answer for a vintage already saved is refused by the lost-entry rule.
- **Inside a group of smaller programs on the committed level**, the note still gives the purpose's committed total (for example "$1.23T committed under Health" over "133 smaller programs $125B"). OMB's levels got a note without an amount for their groups; the same one-line change could be made for USAspending's, if the owner wants it (the spec kept Committed unchanged).
- **Converted pop-ups of OMB's levels are tested for the newest accounts year only.** The spec restricts the page test's walk to keep it fast; the conversion itself is checked year by year elsewhere.
- **Keyboard access to the months of the interest-rate chart.** Not in the spec. Every other chart can be used from the keyboard: the gap chart, the debt and interest charts since 1940 and the three outlook charts take the arrow keys once they have focus, and Enter opens what a click opens. Every amount in a sentence is a button. Only the rate chart's single months open by pointer or tap alone.
- **A year label under the selected bar of the trust funds' chart on narrow screens.** Not asked: at 390 and 800 pixels only some years are labelled; the bar's tooltip, label and pop-up name its year.
- **A unit test that `bin/opengov.mjs` passes the download's problems to the freshness check.** No test runs the command line; the rehearsals with the real command on a stand-in network show it (a table down on a new month, and the rates down while Treasury has a newer month, both exit 0).
- **A real second BEA release and a second Census vintage.** Only one of each exists so far (BEA 2026-11-25, Vintage 2025), so `revision.gdp.*` and `revision.population.*` are recorded as not run. Both paths are tested on the canned network, and the timing run of 5 December 2026 took a stand-in BEA release through the real command. BEA's next GDP release is due in late December 2026 and Vintage 2026 at the turn of the year: look at the first real run of each.
- **Checking that the 2022 Census workbook reads back byte for byte after the reader moved to `src/xlsx.mjs`.** Only the 2023 workbook was at hand (it reads back identically, and the moved code is byte-identical to the old).
- **One run of the site tests that took 31 minutes.** After S8's first page edits, one run of the site suite took 1,842 s, its first test 1,516 s; on its own that test takes about 15 s, and every later run was normal (site suite 16 to 19 s, the whole suite about 55 s). The cause was not found; the machine was heavily loaded. Watch for it.

Left from the reviews:

- **Restated parts that are inside a group have no pop-up of their own.** Small receipts under "Other taxes and receipts", negative purposes under "Offsetting collections" and the agencies in "All other agencies" carry `restated` in the export, but the group's pop-up gives the September amounts only (true, but the later amount is not shown). 14 such part-years were found (for example `function.commerce_and_housing_credit` in 2016, 2017, 2019, 2022 and 2025). Fix: one line in the group pop-up naming the parts a later statement restated and both amounts, or accept as is.
- **County per-person figures are rounded twice** (USAspending's per-person amount is already rounded to the cent and the page rounds it again): 198 of 42,018 county figures are $1 high (Jackson County, GA, FY2015 shows $3,194 for $3,193.49). States were fixed; counties should use amount ÷ population too.
- **`trust.<fund>.out` in the export reads as a complete list** ("benefits, administrative costs, and payments to other accounts"); it was not checked against every fund. The site writes its own words.
- **No built-in way to accept a new BEA release or Census vintage whose publisher really has dropped an entry**, while keeping the earlier file. The refusal message says OpenGov has to be changed (`heldTo` in `src/fetch.mjs`).
- **A BLS answer that is never a success no longer fails the job.** It is asked for again (three more requests to a service that allows few a day) and then reported as "Could not be refreshed" every day, while the saved decade is still used. BLS is only a cross-check; a lasting break shows only in the job's log.
- **On a day no data changes, a newer Last-Modified date of BEA's file is not kept** (the job puts the manifest back), so the next run downloads BEA's 36 MB file once more and finds the same GDP. On a business day Debt to the Penny has a new day and the manifest is committed, so this costs at most a download or two after a BEA release that left GDP unchanged. Fix if it shows: have the job keep the manifest when only `http_last_modified` of `bea_nipa` moved.
- **The run summary calls a newer CBO baseline a "Newer edition published"**; CBO calls it a vintage. The sentence after the colon is CBO's own wording.
- **At 390 pixels a state map path reaches x = −14** inside its SVG. The page does not scroll sideways; it was so before the additions.

## After the update of 2 December 2026

`npm run update` was run on 2 December 2026, the first time since the audit fixes, and did what was expected of it. The two Census files and the year-end Debt to the Penny file were saved again in their new form (eight more year-end debt checks now run: 402 pass, 400 not run). Every entry of `data/raw/manifest.json` got its three times. The newer debt figure and USAspending's revisions were picked up: state totals for 2023 to 2027, and awards within states for 2025, where 12 of 3,289 county and contracts totals had moved, so the year was downloaded again. Four of the 31 missing recipient lists were asked for again; none came back. The clean-up that waited on that run is done: the table that corrected the row numbers of the two older Census files is gone from `src/census.mjs`, and `raw_line_offset` from the export.

What that run could not show, because nothing was due yet or nothing came back. These are tested against a stand-in network; the first two were seen in a real run on 5 December 2026 (in a scratch copy, by setting the newest years' last check back a week):

- **The weekly download of the two newest years of USAspending detail.** Due from 5 December 2026, 21:23 UTC (Spending Explorer 2026) and 6 December, 02:49 UTC (awards within states 2026 and 2027). Seen in the timing run of 5 December: the Spending Explorer's 2026 was downloaded again in about 13 and a half minutes (three recipient lists failed and were kept from the saved copy), and awards within states for 2027 and 2026 in 45 and 95 seconds; all three came back revised.
- **Older years compared in turn**, one per source per run, from the same dates on, on runs that are not doing the weekly download. On 3 December the scheduled job compared awards within states 2017, found 7 of 3,288 totals changed, and downloaded the year again, 51 states in about 80 seconds.
- **A run in which no source has changed.** It should change nothing in `data/raw/` or `data/export/` except the times in `manifest.json`, and the scheduled job should then commit nothing. Not seen yet: Debt to the Penny has had a new day on every run so far.
- **A recipient list that comes back.** The file it is put into then has a `changed_at` later than its `downloaded_at`, the only case in which the two differ.

Still to do or to watch:

- **How long a scheduled run takes.** Measured: see "Federal additions (built)" and the comment in `.github/workflows/update-data.yml`. GitHub's own times for the job before the additions were about 8 minutes in all. Look at the job's times again after the merge, and on the first weekly download in GitHub.
- **The scheduled job starts late.** GitHub started the runs scheduled for 22:17 UTC on 2 and 3 December at 21:35 the next day and 11:04 the day after: 23 and 13 hours late. Nothing depends on the hour, but two runs can fall close together, and a day can have none.

## From the audit, not done

- **Connecticut's planning regions.** USAspending's county data returns only the eight old counties, which hold 1 to 2% of the state's money from fiscal year 2025. Download one row per region for fiscal year 2024 on (`spending_by_category` or `spending_over_time` with `place_of_performance_locations` `[{country:'USA', state:'CT', county:'110'}]` through `'190'`) and save them as county rows `09110` to `09190`. The site then draws the region map by itself, and no site test needs editing when it does: the tests follow the rows. They do count a state's people under the areas its map draws, so the region rows need populations that add up to the state's. Open questions: those endpoints give no population, and the comparison of older years (`checkStateDetail`) must ask for the regions too.
- **Rows under county code 000** (11000, 17000, 48000) are still saved and exported as counties. The site counts them as money with no county.
- **The "Blank Recipient" amount** is known only when that row is among the 15 recipients kept. The recipient summary could carry it, from the next download on.
- **The state's FIPS code** could be in `data/export/states/`, so the site need not match outlines by name, nor the tests carry a written-out table of outline ids and names (two test files do now: `test/site-states.test.mjs` and `test/site-page.test.mjs`).
- **The workbooks themselves** are not saved, only their rows and SHA-256: the Census Bureau's, and since December 2026 OMB's.
- **A list of recipient totals above their class amount** (45 views today) is not printed by the build. The site says so on each one.
- **An entry a source has really withdrawn.** A downloaded list that lacks an entry its saved copy has (a state or territory, a county of a finished year, a line of a statement, a year-end, part of a state's ranked lists) is refused, because nothing in the answer tells it apart from a cut-off one. If a source really does drop an entry, the update reports it on every run, and from the second run in a row exits with an error, until a person deletes the saved file (for Treasury's own statements and debt history the run stops every time). While a year of USAspending detail is refused it keeps its turn, so no older year of that source is compared. For a county, one more request for that county alone (`spending_by_category` with `place_of_performance_locations`) could confirm it is gone; that is not built. Between 28 November and 1 December 2026 no state, territory, or county left any of the 13 years.
- **A recipient list that comes back shorter** cannot be told from one that has changed: only its 15 largest are kept, and USAspending's total for the list has equalled the sum of the same answer in every answer looked at (33), so it would not show a cut. Programs and kinds of spending are held to the amount above them instead.
- **On a day when no data changes, the scheduled job does not commit the manifest**, so the turn among the older years of USAspending detail and among the missing recipient lists is not saved, and the next run repeats that day's comparison. Nor is the note of which answers were refused, so a refusal that began on such a day fails the job a day later than it would on a machine that keeps its manifest. Nor is a newer Last-Modified date of BEA's file (above). Treasury's debt figure changes every business day, so this is mostly weekends. A weekly download that finds nothing changed on such a day is repeated the next day.

## From the final review, minor

None of these changes a number or a sentence on the site.

- **Two narrow windows if an update is killed while writing.** Killed after one file is renamed into place and before the manifest is, the next run treats that file as damaged and does not hold the new answer against it, so a short answer could be saved (the tests catch it afterwards). Killed between a new month's Table 9 and Table 5, the build refuses until the next update. Neither happens in the scheduled job, which starts from a clean checkout. Fixes: hold an answer to the copy on disk for the lost-entry check whenever it parses, even if its checksum does not match; record the manifest once per statement month rather than once per file.
- **An HTTP 400 from the Spending Explorer counts as a refused answer** (for a purpose's programs or what a program buys), although an HTTP error is otherwise never one; README now says so. Two in a row fail the run, whose advice ("delete the saved file to accept its answer") would then save quarter 3 over a full year. Give that case its own advice: check USAspending.
- **A manifest that does not parse** is treated as no manifest (`src/fetch.mjs` reads it inside `try { } catch { }`), so every file counts as new and no guard applies. Only a missing file should be treated that way.
- **The note under a county map** compares a state total recorded on one day with county figures recorded on another (at most $36.5M apart, Maryland 2027, 0.5%). Each pop-up gives its own day.
- **"District Of Columbia"** is spelled as USAspending prints it in headings.
- **The Per person map** is set by North Dakota, so most states sit at the dark end. The cap that stops the scale short applies only when the largest value is more than twice the next.
- **The debt pop-up** gives the day as 2026-11-30 in its source line and November 30, 2026 in the sentence above.
- **At 390 pixels wide**, the labels on the national map are about 4 to 5 pixels high.

Done since: the test harness now lists published months from every monthly table, so a day on which a new month's Table 1 fails no longer fails the tests; and `test/site-chart.test.mjs` checks the gap chart's geometry (points inside the plot, labels that never overlap at four widths, the seams, the dashed projected years, the pointer).

## Not started

Further depth from the research of 2 December 2026 (medium value, not part of the five additions):

- Improper payments by program (PaymentAccuracy.gov yearly xlsx; $185.8B over 64 programs in reporting year 2025).
- Tax expenditures (Treasury Office of Tax Analysis xlsx).
- Grants to state and local governments by program (OMB Tables 12.1 and 12.3).
- COVID-19 and Infrastructure Act funding and spending (USAspending disaster codes; small effort).
- Federal workforce (OPM; large).

## Parking lot

Newer state-government budget data. Not started. Researched on 2026-12-01; pick up only after the audit fixes and UI work are done. Suggested order:

1. **Switch state budgets to the Census Bureau's bulk file** (do first).
   - `https://www2.census.gov/programs-surveys/state/data/GS00STATEFIN01.zip`: pipe-delimited, no key, all 50 states, 2012 to 2024. Same survey as the workbook the pipeline reads now, which stops at 2023.
   - Adds fiscal 2024 and replaces 2022 and 2023 with revised figures. Michigan 2023 total revenue is $91.30B in the bulk file against $90.19B on the site today.
   - Totals before 2022 include insurance trusts; 2022 to 2024 do not. Only matters if charting back past 2022.
   - Some small lines are carried forward from the prior year when a unit has not reported (Michigan liquor store revenue is identical in 2023 and 2024).
   - Next full year (fiscal 2025) is probably about March 2027: inferred from the last two releases, not announced.

2. **Add fiscal 2025 state taxes from the Bureau's tax collections survey.**
   - `https://www2.census.gov/programs-surveys/stc/data/GS00STATETAX.zip` (also a flat file and workbook under `stc/datasets/2025/` and `stc/tables/2025/`). No key, all 50 states.
   - Taxes only: about 41% of Michigan's revenue in 2024. Label it as taxes only; the 2025 release is a first release and gets revised.

3. **Pilot the states' audited annual reports (ACFRs) on five states.**
   - Use only as a separate, labelled "latest audited totals" figure per state (revenue, expenses, debt). Never chain onto the Bureau's series: the two draw the state government differently. Michigan 2023 spending is $84.2B audited against $90.8B at the Bureau, largely because the Bureau counts state universities and their hospitals.
   - Compare against the Bureau for 2024, where both exist, before committing to all 50.
   - Known costs: PDFs with no common download location or categories; a script is estimated to read 60 to 80% correctly (extrapolated from five states); Michigan's site forbids automated access and republishing without permission; Michigan's 2025 audit opinion is qualified.

Looked at and set aside: NASBO State Expenditure Report (PDF only, spending only, totals differ from the Bureau by -32% to +85% by state), state open-data portals (usable in perhaps 12 to 20 states; Michigan has none), third-party compilations (repackage Census or NASBO, or restrict reuse).
