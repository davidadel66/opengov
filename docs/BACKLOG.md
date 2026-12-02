# Backlog

## Now

- Nothing in progress. The data audit (1 to 2 December 2026) and three rounds of fixes, each independently re-checked, are done; the last review found nothing that must be fixed before relying on the site or the scheduled job. What it left as minor is under "From the final review" below.

## After the update of 2 December 2026

`npm run update` was run on 2 December 2026, the first time since the audit fixes, and did what was expected of it. The two Census files and the year-end Debt to the Penny file were saved again in their new form (eight more year-end debt checks now run: 402 pass, 400 not run). Every entry of `data/raw/manifest.json` got its three times. The newer debt figure and USAspending's revisions were picked up: state totals for 2023 to 2027, and awards within states for 2025, where 12 of 3,289 county and contracts totals had moved, so the year was downloaded again. Four of the 31 missing recipient lists were asked for again; none came back. The clean-up that waited on that run is done: the table that corrected the row numbers of the two older Census files is gone from `src/census.mjs`, and `raw_line_offset` from the export.

What that run could not show, because nothing was due yet or nothing came back. These four are tested against a stand-in network; none has been seen in a real run:

- **The weekly download of the two newest years of USAspending detail.** Due from 5 December 2026, 21:23 UTC (Spending Explorer 2026) and 6 December, 02:49 UTC (awards within states 2026 and 2027). It will not rewrite `data/raw/usaspending_explorer/2026.json` unless one of its figures has changed: a year whose figures all come back the same is left exactly as saved (its saved request still records four requests at a time; a year saved from now on records two).
- **Older years compared in turn**, one per source per run, from the same dates on, on runs that are not doing the weekly download. On 2 December only one was compared, awards within states 2025, and only because that year's state totals had come back revised.
- **A run in which no source has changed.** It should change nothing in `data/raw/` or `data/export/` except the times in `manifest.json`, and the scheduled job should then commit nothing.
- **A recipient list that comes back.** The file it is put into then has a `changed_at` later than its `downloaded_at`, the only case in which the two differ.

Still to do or to watch:

- **How long a scheduled run takes.** The job's limit is 90 minutes and no real run has been timed since the downloader went to two requests at a time and the retry pass was added. The long runs are the weekly download and any day an older year is found changed: the estimate is 30 to 45 minutes (the reasoning is in `.github/workflows/update-data.yml`). If they are much shorter, lower the limit.
- **The scheduled job itself.** It has not run: the repository has no commit yet. Until the first one, nothing in `data/` can be put back from history.

## From the audit, not done

- **Connecticut's planning regions.** USAspending's county data returns only the eight old counties, which hold 1 to 2% of the state's money from fiscal year 2025. Download one row per region for fiscal year 2024 on (`spending_by_category` or `spending_over_time` with `place_of_performance_locations` `[{country:'USA', state:'CT', county:'110'}]` through `'190'`) and save them as county rows `09110` to `09190`. The site then draws the region map by itself, and no site test needs editing when it does: the tests follow the rows. They do count a state's people under the areas its map draws, so the region rows need populations that add up to the state's. Open questions: those endpoints give no population, and the comparison of older years (`checkStateDetail`) must ask for the regions too.
- **Rows under county code 000** (11000, 17000, 48000) are still saved and exported as counties. The site counts them as money with no county.
- **The "Blank Recipient" amount** is known only when that row is among the 15 recipients kept. The recipient summary could carry it, from the next download on.
- **The state's FIPS code** could be in `data/export/states/`, so the site need not match outlines by name, nor the tests carry a written-out table of outline ids and names (two test files do now: `test/site-states.test.mjs` and `test/site-page.test.mjs`).
- **The Census workbook itself** is not saved, only its table and its SHA-256.
- **A list of recipient totals above their class amount** (45 views today) is not printed by the build. The site says so on each one.
- **An entry a source has really withdrawn.** A downloaded list that lacks an entry its saved copy has (a state or territory, a county of a finished year, a line of a statement, a year-end, part of a state's ranked lists) is refused, because nothing in the answer tells it apart from a cut-off one. If a source really does drop an entry, the update reports it on every run, and from the second run in a row exits with an error, until a person deletes the saved file (for Treasury's own statements and debt history the run stops every time). While a year of USAspending detail is refused it keeps its turn, so no older year of that source is compared. For a county, one more request for that county alone (`spending_by_category` with `place_of_performance_locations`) could confirm it is gone; that is not built. Between 28 November and 1 December 2026 no state, territory, or county left any of the 13 years.
- **A recipient list that comes back shorter** cannot be told from one that has changed: only its 15 largest are kept, and USAspending's total for the list has equalled the sum of the same answer in every answer looked at (33), so it would not show a cut. Programs and kinds of spending are held to the amount above them instead.
- **On a day when no data changes, the scheduled job does not commit the manifest**, so the turn among the older years of USAspending detail and among the missing recipient lists is not saved, and the next run repeats that day's comparison. Nor is the note of which answers were refused, so a refusal that began on such a day fails the job a day later than it would on a machine that keeps its manifest. Treasury's debt figure changes every business day, so this is mostly weekends. A weekly download that finds nothing changed on such a day is repeated the next day.

## From the final review, minor

None of these changes a number or a sentence on the site.

- **Two narrow windows if an update is killed while writing.** Killed after one file is renamed into place and before the manifest is, the next run treats that file as damaged and does not hold the new answer against it, so a short answer could be saved (the tests catch it afterwards). Killed between a new month's Table 9 and Table 5, the build refuses until the next update. Neither happens in the scheduled job, which starts from a clean checkout. Fixes: hold an answer to the copy on disk for the lost-entry check whenever it parses, even if its checksum does not match; record the manifest once per statement month rather than once per file.
- **The test harness lists published months from the saved Table 9 files**, so on a day a new month's Table 1 fails to download, about 25 tests fail and the job commits nothing until the next day. Fix: have the harness list every month-end from the first saved month to the newest, as Treasury does.
- **An HTTP 400 from the Spending Explorer counts as a refused answer**, although README says an HTTP error is never one. Two in a row fail the run, whose advice ("delete the saved file to accept its answer") would then save quarter 3 over a full year. Fix the README sentence and give that case its own advice: check USAspending.
- **No test looks at the gap chart's geometry**: the pointer area, the spacing of year labels, bar widths in a pop-up, the tooltip's position, the cross-line.
- **A manifest that does not parse** is treated as no manifest (`src/fetch.mjs` reads it inside `try { } catch { }`), so every file counts as new and no guard applies. Only a missing file should be treated that way.
- **The note under a county map** compares a state total recorded on one day with county figures recorded on another (at most $36.5M apart, Maryland 2027, 0.5%). Each pop-up gives its own day.
- **"District Of Columbia"** is spelled as USAspending prints it in headings.
- **The Per person map** is set by North Dakota, so most states sit at the dark end. The cap that stops the scale short applies only when the largest value is more than twice the next.
- **The debt pop-up** gives the day as 2026-11-30 in its source line and November 30, 2026 in the sentence above.
- **At 390 pixels wide**, the labels on the national map are about 4 to 5 pixels high.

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
