# Contributing

OpenGov works like a wiki for public money: anyone can propose a correction or add context, and every claim has to point at a public source.

## The one rule

**Every number must trace to a published government row, and every note must cite a public source.** Nothing is typed in by hand. A new figure must carry the rows it came from. A new note must link to where a reader can check it. A number OpenGov works out (a sum, a difference, a converted amount) says it is calculated and what from. Two compilers or two measures (Treasury, OMB, CBO, USAspending.gov) never share one number or one sentence without being named, and a projection or a proposal is never shown where it could be taken for money spent.

Keep wording factual and neutral. Describe what the money is; leave out whether it is too much or too little.

## Ways to help

### Add a context note

Notes explain what the raw numbers do not, such as why a line is negative. Add an entry to `notes/notes.json`:

```json
{
  "id": "short-unique-id",
  "figures": ["function.net_interest", "agency.department_of_the_treasury.*"],
  "title": "One line saying what the reader should know",
  "body": "Two to four plain sentences.",
  "sources": [{ "label": "Who published it, and what", "url": "https://..." }],
  "added": "2026-11-28",
  "author": "your name or handle (optional)"
}
```

- `figures` lists figure ids. End one with `*` to match everything that starts with it. Find ids with `npm run sql -- "SELECT id, label FROM figures WHERE fiscal_year = 2026 AND label LIKE '%interest%'"`.
- `sources` should be primary: Treasury, CBO, GAO, OMB, BEA, BLS, the Census Bureau, or the text of a law.

### Improve a plain-language name

Treasury's category names are reworded for general readers in `src/plain-language.mjs`. Treasury's own name is always kept in `figure_rows.description`.

### Report or explain a discrepancy

If `npm run report` shows a `fail`, something needs a person. Work out which side is wrong:

- If OpenGov picked the wrong row or did the arithmetic wrong, fix `src/transform.mjs` (or the module that reads that source: `src/debt.mjs`, `src/perspective.mjs`, `src/history.mjs`, `src/accounts.mjs`, `src/projections.mjs`, and for a Charts series `src/charts.mjs`) and add a test.
- If two official sources really do disagree, record it in `validation/known-discrepancies.json`. The check then reports `known`, and fails again if either amount ever changes. An entry is either one year:

  ```json
  { "fiscal_year": 2021, "check_id": "internal.mts6.49", "ours": "2772181596961.63", "theirs": "2772178788289.42",
    "explanation": "…", "added": "2026-12-02" }
  ```

  or one check over several years (the grouped form, used for the OMB and CBO comparisons):

  ```json
  { "check_id": "compilation.omb.function.general_government", "edition": 2027,
    "years": { "2015": { "ours": "…", "theirs": "…" }, "2016": { "ours": "…", "theirs": "…" } },
    "explanation": "…", "cause_found": false, "added": "2026-12-04" }
  ```

  Both amounts are text, exactly as the check compared them (`npm run report` prints the difference; `npm run sql -- "SELECT fiscal_year, ours_usd, theirs_usd FROM v_validations WHERE check_id = '…'"` gives both). The explanation names both figures (a grouped one may give each year's difference instead), says which one OpenGov publishes, and says what is known of the cause: in the grouped form "Cause: …" with `cause_found: true`, or "Cause not found" with `cause_found: false` (`npm test` checks that the two agree). `edition` (OMB) or `vintage` (CBO) and `cause_found` are for readers; the matcher ignores them. A year recorded twice stops the build. A recorded year whose check now passes must be taken out: `npm test` fails on a known entry that no result matches. The checks read this file when the database is built, so run `npm run build` after changing it, before `npm run report`.
- A check that compares counts, not two amounts, cannot be recorded as known: the Census Bureau's states against its national total (`internal.census_states_sum.*`). When it fails, look at the publisher's file.
- The H.15 check (`cross_dataset.h15.yields`) compares texts. A failing year keeps each side's differing values, and an entry for it gives them as `ours` and `theirs`: each `<day> <maturity> <value>`, as Treasury and H.15 print it, joined by `; ` (for example ours `2015-09-29 2 Yr 0.64`, theirs `2015-09-29 2 Yr 0.65`). It holds while both sides still print exactly those values; a change on either side reopens it, and the failure says what was recorded. H.15 takes these yields from Treasury, so a difference usually means one side has corrected a day: compare Treasury's CSV for the year with the Board's H.15 file before recording it.

Never widen a tolerance to make a failure go away. A tolerance covers the publishers' rounding only, and each one in `TOLERANCE` in `src/validate.mjs` says why it is what it is.

When a revision check fails:

- `revision.gdp.<fy>` (BEA moved a fiscal year's GDP by more than 5%): compare the two saved releases in `data/raw/bea_nipa/` with BEA's own file, quarter by quarter, before accepting it. More than 5% is far beyond BEA's usual revisions and more likely a misread file or another series.
- `revision.population.<year>` (a new Census vintage moved a year by more than 1%): compare the two saved vintages in `data/raw/census_population/` with the Census Bureau's files.
- `revision.part.<id>` (a later September statement moved a part of a finished year by more than 1% of the year's spending): look at both statements' rows for that id.

When the build stops on something a publisher changed:

- "an owner OpenGov does not know" (Treasury Bulletin Table OFS-2): add the owner to `OWNERS` in `src/debt.mjs`, with its published name.
- "no average rate for all interest-bearing debt": look at Treasury's Average Interest Rates table; the site's rate chart needs the total line.
- A Table 6 line code missing, or a Table 8 fund missing: look at the statement; lines are matched by Treasury's `line_code_nbr`.
- An OMB row label OpenGov does not know, or an amount for Allowances in an actual year: see "Moving the OMB edition" below.

When an update refuses a Charts source's answer for something its publisher changed (the summary says why; the same refusal in the next run fails the job):

- the Federal Reserve Board's header of a pinned series (its description, unit, multiplier or frequency): compare the Board's new header with the pin in `FED_DDP` (`src/sources.mjs`) and move the pin; never rescale;
- a Census Bureau label or unit code, a heading of Table H-5, or a column of FHFA's file: compare the new file and move `CENSUS_INDICATORS`, `INCOME_TABLE` or `FHFA_HPI` in `src/sources.mjs`;
- BEA's reference year (its price indexes no longer average 100 over 2017): move `BEA_YEAR` in `src/sources.mjs` (the `reference_year` of `bea_series` and `bea_series_monthly`), and check the words of the series that name the year;
- a layout BEA has changed (`NipaDataQ.txt` or `NipaDataM.txt` with another header, or no line of GDP): look at the file before changing the reader in `src/context-fetch.mjs`;
- a line name of the Daily Treasury Statement's Table I that Treasury has not used before: add it to `DTS_CLOSING` (a line of the Treasury General Account's closing balance, with the column it is printed in) or `DTS_OTHER` (any other line) in `src/dts.mjs`, once you have read the statement;
- a yield curve without a kept maturity: look at Treasury's CSV for the year (`src/yields.mjs` finds each column by its name).

Table H-5's footnote numbers change each September, when the Census Bureau adds a year; its rows are held by year (a year it gives twice, estimated two ways, is two rows), so a renumbered footnote is not a lost entry and is not refused.

### Add a data source

1. Describe it in `SOURCES` in `src/sources.mjs`, with role `primary`, `supplementary`, `validation`, `context` (a denominator or price index, never added to a total), `projection` (a forecast, kept apart from every published amount) `series` (a line of its own on the Charts tab; see "Adding a Charts series") or `reference` (who held office and when, drawn beside a chart; never added, converted or checked against a figure, and never failing a run), its cadence, and what it is used for. About lists every source's cadence and use as written, and `test/site-about.test.mjs` holds each sentence to 25 words. The source must be its publisher's own: a test fails if any source points at fred.stlouisfed.org. Set `optional: true` if the site can do without it: a run that cannot download it then reports it without failing. A primary source with an `endpoint` and `max_age_days` is checked for freshness against Treasury's API.
2. Download it in `src/fetch.mjs`, through `save()`: nothing is written until every source has answered, and each file is put in place whole. Save the response unchanged: the rows as returned, or as read from the response, with every amount as published. (A workbook is saved as its rows plus the workbook's SHA-256, not the .xlsx itself.) Refuse an answer that is empty or cut short, so it cannot replace a saved copy: give the source a key in `ENTRY` in `src/validate.mjs` that says what makes a row the same entry from one download to the next, and an answer without an entry the saved copy has is refused. A source saved one file per release or vintage (`versioned`) holds a new one to the newest saved one before writing it (`heldTo`); one saved per decade or year holds each file only to its own saved copy. Either way the earlier files are kept.
3. For a primary source, turn rows into figures in `src/transform.mjs`, or into its own export file in a pure module like `src/debt.mjs`; each figure or cell records its rows. For a validation source, add a comparison in `src/validate.mjs`.
4. Add tests in `test/`: the downloader against the canned network in `test/fetch-harness.mjs` (a quiet run changes nothing, a short answer is refused, a refusal in two runs running fails the run), and the reading against the saved data. Never pin a number, date, count, first or last period, or series length that a refresh, a backfill, a new release or a decade's turn can change, and never assume the month or the year: a test whose runs follow one another by minutes, about something that turns with the calendar, starts from `DAYTIME` in the harness (a time with hours of its day to come), and `keptAt(at)` says what a run at that time does not ask for.

A source that measures the same thing independently of Treasury's accounting would be especially valuable.

### Add a tab to the site

The site's tabs are `TABS` in `web/route.js`, in the order of the panels, each with its panel in `index.html`'s markup and its section of the top row (`top`: one of `TOP`, Federal, State, Bills or Charts; About is in none). A section with two or more tabs shows them in the second row (`#subtabs`); a new view of Federal goes there, and a new section is a new entry in `TOP` and a link in `#tabs`. The grammar of the address is in `web/route.js` too: a tab's own keys, and whether a change is a step in the history (`navKind`). A tab drawn only while it is shown (Charts, Bills) keeps the key of what it was drawn for (`chartsKey`, `billsKey`) and is drawn from `showTab` when that changes. A tab after Overview that draws on every render is also an entry in `SECTIONS` in `index.html`: `has(index, year)` says whether its data exists (its file in `index.files`, or its figure ids in the year's file), and `draw(index, year, stale)` draws it and returns whether it drew. The tab is offered when `has` holds for the default year, and a year without its data shows the tab's empty state. A tab that shows a source other than Treasury's statements adds it as it draws (`use(tab, key)`), so its sources line names it. Put what the tab shows in a pure module in `web/` (like `web/debt-views.js`) so a `test/site-*.test.mjs` can check it over every year; anything that changes what a number means returns a tag, whose words `RULES` in `web/info.js` checks. [web/README.md](web/README.md) says how the page draws, and what each tab's tags must hold.

## Adding a Charts series

A Charts series is a line of its own on the Charts tab, as its publisher publishes it: role `series`, never added to a total, used to convert, or used to cross-check. Before adding one:

- **Take it from its publisher.** Find it in the publisher's own file or API, keyless and machine-readable, and read the publisher's terms (README, "Terms of the Charts sources"). Never read it from FRED or another site that republishes it: `BLOCKED` in `src/charts-catalog.mjs` lists the codes and the address that never enter the catalog, and a test fails if any source points at fred.stlouisfed.org. FRED's id may go in `fred_id`, as a link for readers only.
- **Check its newest value by hand** against the publisher's release page, and say so in the pull request.

Then:

1. **Download it.** If its source is read already, pin the series where the source lists what it keeps, in `src/sources.mjs`:
   - BLS: its id and unit in `series_units` of `bls_series`. It rides in the one request a run (a request carries at most 25 series). The current decade is asked for on every run; earlier decades are kept as saved, so the series has only the current decade until the earlier `data/raw/bls_series/<decade>.json` files are downloaded again: delete them (not `bls_cpi`'s), and the runs of step 4 ask for them, two a run, newest first. Until every one is back, every line read from `bls_series` on the Charts tab, not only the new one (CPI-U not seasonally adjusted comes from `bls_cpi` and keeps its full history), starts at the oldest decade saved without a break from the newest (the decade after the newest one missing), because `src/charts.mjs` reads only those.
   - BEA: its code and unit in `series_units` of `bea_series` (`NipaDataQ.txt`) or `bea_series_monthly` (`NipaDataM.txt`).
   - The Federal Reserve Board: the series' header as the Board writes it in the release's XML file (dataset, name, description, unit, multiplier, frequency) in its release's `series` in `FED_DDP`; a new release is a new entry with its page, its zip and the zip's entry. A series with the Board's frequency code 9 (daily) is saved one file per calendar year by itself (`fedFiles` in `src/fed-ddp.mjs`).
   - The Census Bureau's indicators: the series' category, data type, unit code, place and adjustment in its release's `series` in `CENSUS_INDICATORS`. (`src/charts.mjs` reads one series a release today, the first.)

   BEA's files and the Board's are asked for with the Last-Modified date of the saved copy, so a series pinned in a file already saved arrives with the publisher's next change to the file. A new source is a new entry in `SOURCES` (role `series`, `optional: true`) and a download in `src/fetch.mjs` through `save()`, with its `ENTRY` key and guards, as in "Add a data source" above.
2. **Describe it** in `SERIES` in `src/charts-catalog.mjs`, with its source's helper (`blsSeries`, `beaSeries`, `fedSeries`, `censusSeries`, …) or as an object: `id`, `title`, `short`, `category` and `group`, `publisher` and `program`, `code`, `fred_id`, `measure`, `frequency`, `kind`, `unit` (`key`, `label`, `published_as`, `scale`, `base`, `adjustment`, `decimals`), `axis`, `zero`, `sign`, `converts`, `projection`, `revision` (how the publisher revises it, in words) and `info` (`what`, `why`, `facts`, `not_the_same_as`). What each must hold:
   - **The axis key** decides which series share a panel. Two units, two frequencies of a flow, or a series seasonally adjusted and one not never share an axis: a unit published both ways has `:sa` in its key where adjusted (`usd:flow:month:sa`), and its label names the adjustment. The keys' form is `AXIS_FORM` in `src/charts.mjs`. A new unit also needs its cases in `valueText`, `axisText` and `CSV_UNIT` in `web/charts-views.js`, or the site prints the raw number (`test/site-charts.test.mjs` fails on a bare run of digits in the side panel).
   - **The kind** says where a point sits: a `flow` is a step across its period; a `stock` sits at its date (a level keyed by a month, at the month's end); a `rate`, `index`, `count` or `average` at the middle of its period.
   - **The words** give no number a refresh can change (words that depend on the data are made in `src/charts.mjs`), name both compilers where there are two, never call a projection money spent, and say what the series is not the same as. No sentence runs past 25 words, the site's rule for what is in view: `test/charts.test.mjs` holds every series' and category's words to it. A category's words are a sentence for each part, so they stay short whichever series are listed.
   - **`converts`** is for OpenGov's own fiscal-year amounts in dollars only; the build refuses it on any other series.
   - **The views** it may be drawn in beyond Over time go in `VIEWS`, the hand-written allow-list: `years` (fiscal running totals; or a calendar year's change in percent, `pct`, or in percentage points, `points`), `president` (`pct` or `points`), and `sum12` (12-month totals). The build stops on an entry the series does not suit: a fiscal running total needs a monthly flow in dollars whose months are as the September statement prints them; a calendar year needs a monthly, weekly or daily series; `pct` needs a series that can be indexed; `points` needs a percentage; By president needs a monthly or quarterly series; `sum12` comes only with the fiscal running total. `log` is never written by hand: it is true when the series never reaches zero and is not a percentage. A view a series lacks gets the first reason of `WHY` that applies, shown in its tag; one that fits no specific rule reads "not yet checked for this view". Put a series in a view only when its measure makes sense there: a percent change of a series near zero, or of a count that grows with the population, can mislead.
   - **The default chart**, `DEFAULT`, names 1 to `MAX_SERIES` (4) series; the build stops otherwise, and the catalog's `default` is null while one of them is not listed.
   - If the series adds to what its category says, bring the category's words in `CATEGORIES` up to date.
3. **Build its points** in `src/charts.mjs`. A series of a source already read is picked up by its helper's marker (`bls`, `bea`, `beaMonthly`, `fed`, `census`, `ust`, …); a new source needs a reader in `buildPoints`, giving each point its period, its value in base units, its text as published and its source (the request that returns the row, the saved file, and `published_as` and `scale`, the unit of the text). A calculated series gives each point its inputs as published. Nothing before the first published value or after the last is a point; a value the publisher left blank inside them is a point with no value, so the line breaks there.
4. **Run `npm run update`, `npm run build` and `npm test`.** For a BLS series whose earlier decades you deleted, run `npm run update` until `data/raw/bls_series/` has a file for every decade from 1930 again: a run for every two decades deleted, so five for nine (a run prints `new data/raw/bls_series/<decade>.json`, or `REVISED` while the manifest still lists the deleted file, for each decade it gets back, and, while more than two are missing, "BLS: n earlier decades are not saved yet"). Each run sends BLS three requests (four around a decade's turn), and version 1 of its API allows few a day: a run in which BLS answers that its limit is reached reports it and asks BLS nothing more, so carry on the next day. Do not commit in between: until the last of these runs, the export's BLS lines are cut back. `test/charts.test.mjs` checks the catalog's fields and axis form, the views and the default chart, and the length of its sentences, on made-up data; `test/export.test.mjs` that every point's text parses to its value and equals its saved row, and that no `BLOCKED` code or FRED address is in the files; `test/site-charts.test.mjs` that the series loads, draws alone with every point inside its panel, and that every point's pop-up names its source, measure, period and request. A new source also gets a downloader test on the canned network (`test/fetch-harness.mjs`).
5. **Bring README.md up to date**: "Covered today"; the Sources table's row of its source, which names each series kept with its code and says how many (and the terms, for a new publisher); any sentence that counts a source's series ("the ten chart series" under "Keeping the data current"); the JSON export's `charts/catalog.json` row, which lists every series id by category and counts the series in each view; and the `charts/` rows where a new unit or category appears.

## Moving the OMB edition (each spring)

OpenGov reads one edition of OMB's Historical Tables and Public Budget Database: `OMB_EDITION` in `src/sources.mjs`. OMB can restate past years in any edition, so a move can change OMB's amounts for years already shown, which reopens each check recorded against an amount that changed; and OMB's newest actual year is compared with Treasury's for the first time. It is done by hand, once a year, in its own pull request. The daily run only reports a newer edition: its summary says "Newer edition published: OMB's Historical Tables for the Budget for Fiscal Year 2028 are on GovInfo …" (or that whitehouse.gov's page links its Table 1.1).

1. **Wait for both halves.** The tables are on GovInfo (`https://www.govinfo.gov/content/pkg/BUDGET-2028-TAB/`), the database files on whitehouse.gov's supplemental materials page (`outlays_fy2028.xlsx`, `budauth_fy2028.xlsx`, `receipts_fy2028.xlsx`).
2. **Branch** from `main`, for example `omb-2028`.
3. **Add the edition's files** to `OMB_FILES` in `src/sources.mjs`: `title` ("Budget of the U.S. Government, Fiscal Year 2028"), `released` (the day the Budget was released), the nine tables (`1.1`, `1.2`, `2.1`, `2.5`, `3.1`, `3.2`, `5.1`, `7.1`, `10.1`) and the three database files. GovInfo numbers its workbooks by their place in the volume, not by the table's number (in the 2027 edition, Table 1.1 is `TAB-2-1` and Table 10.1 is `TAB-11-1`), so open each one and check that cell A1 names the table. A wrong address is refused by the download in any case: GovInfo answers a missing file with a redirect, and a workbook whose A1 names another table is refused.
4. **Move the pin**: `OMB_EDITION = 2028`. Leave `OMB_FILES[2027]` and the 2027 files in `data/raw/` as they are: the download keeps them (the summary lists them as kept), and the build reads only the pinned edition. Do not delete them.
5. **Run `npm run update`.** It downloads the twelve new files (about 11 MB). Each should be listed as `new`; a refused one says why (a redirect: no file at that address; A1: another table; a header or a year missing: the table's layout changed). Checks the move reopens fail, and while any does the run ends "Finished with failures" and exits with an error: that is expected, and step 8 deals with them.
6. **If the build stops**, OMB has changed something the build relies on, and it says what:
   - a row label it does not know in Table 3.1, 2.1 or 2.5 (a purpose or receipt source renamed or added): map it in `FUNCTIONS` or `RECEIPTS` in `src/history.mjs`;
   - a header cell missing from a table: check the table and its entry in `TABLES` in `src/history.mjs`;
   - an amount for Allowances in an actual year, or an account with outlays in a subfunction Table 3.2 lacks: look at the workbook before changing anything (`src/history.mjs`, `src/accounts.mjs`);
   - a database file whose header lacks a column OpenGov reads by: `DATABASE` in `src/omb.mjs`.
7. **Find the budget entities that do not bank with Treasury again** in the new receipts and outlays files, by the agency names in `validation/omb-explanations.json`, and update its `edition`, `found_in`, the edition its `about` names, and each account's bureau and account code. Check Foreign Military Sales (bureau 184/70 in 2027) the same way. Their receipts and outlays are added to Treasury's before the two compilations are compared.
8. **Review every reopened check.** Run `npm run build`, then `npm run report` (the report reads the database, so build again after every change to `validation/`). While any check fails, `npm run build` prints each `FAIL` and exits with an error after writing the database: that is expected and is not step 6's "build stops", which writes nothing and names what it could not read. Two kinds of `compilation.omb.*` check fail: those of OMB's new last actual year, compared with Treasury's for the first time, wherever the two differ by more than OMB's rounding; and those of earlier years wherever the new edition restated an amount, so that the recorded amounts no longer match. `external.gdp_omb` is compared with the new Table 10.1. For each failing check, work out what moved (OMB's restatement, Treasury's own later restatement, Foreign Military Sales, the entities, rounding) and record it in the check's grouped entry in `validation/known-discrepancies.json`: add the year, or replace that year's two amounts, both as text, and bring the explanation up to date (the edition it names, each year's difference, and what is known, or "Cause not found"). A check that has no grouped entry yet gets one. Set `"edition": 2028` on every OMB entry, once you have checked that its explanation still holds; a year that now passes comes out of its entry. Never widen `omb_compilation` or any other tolerance. Every `compilation.omb.*` result must end `pass` or `known` (`external.gdp_omb` may also be `revised`: BEA has revised GDP since OMB's edition).
9. **Look at what the move changes on the site.** OMB's years before 2015 are restated (the gap since 1940 and its year cards on Overview, the debt and interest charts since 1940, and on the Charts tab the budget's series, debt held by the public and GDP before Treasury's and BEA's years); OMB's last actual year moves on by one, so `accounts/` gains a year and the paid-out level is offered for it; `request.json` moves to the new estimate and request years; GDP for 1940 to 1947 is the new Table 10.1's. The site needs no change for any of this: it reads the years from the files. Run `npm run serve` and look at the newest accounts year on Overview, the request table on the Outlook tab, a year card, and on the Charts tab Money in and Money out shown as % of GDP (`#/charts?s=receipts,outlays&show=share`). Then bring `README.md` up to date where it names the pinned edition or OMB's last actual year ("Covered today" names both).
10. **Not part of the move**: a recorded comparison between the outgoing and incoming editions (`revision.omb_edition`, in `docs/BACKLOG.md`) is development work that needs its own spec (what it compares, its tolerance, its statuses). The pull request that first moves the pin is the first with two saved editions to test it on, if someone builds it.
11. **Run `npm test`**, and open the pull request with `src/sources.mjs`, `validation/`, `data/raw/` (the new files and the manifest), `data/export/` and `README.md`. Say in it that you ran `npm run update`.

## Adding a CBO vintage or moving the CBO commit

OpenGov reads the vintages of CBO's ten-year baseline listed in `CBO_VINTAGES` (oldest first; the last is the one drawn), each at one commit of CBO's repository, `CBO_COMMIT`, both in `src/sources.mjs`. A file at a commit never changes, so a saved number changes only when a person moves the pin. CBO publishes a new baseline once or twice a year and corrects files in place now and then. The daily run only reports a newer vintage: "Newer edition published: CBO has published a newer baseline (2026-09). OpenGov shows 2026-02 until CBO_VINTAGES is moved."

1. **Branch** from `main`.
2. **Find the commit**: `git ls-remote https://github.com/US-CBO/cbo-data refs/heads/main` prints the SHA of CBO's main branch. Check that the vintage's file is there at that commit: `https://raw.githubusercontent.com/US-CBO/cbo-data/<sha>/data/budget/ten_year_budget/annual_fy_<vintage>.csv`.
3. **Move the pins** in `src/sources.mjs`: add the vintage at the end of `CBO_VINTAGES` (keep the older ones: they give how past projections compared), set `CBO_COMMIT` to the SHA, and put the day in the comment above them. To correct the saved vintages without adding one, move only `CBO_COMMIT`.
4. **Run `npm run update`.** The new vintage is downloaded (`new`). Moving the commit also downloads every listed vintage again at the new commit, and each answer is held to the copy saved from the old one: one that has lost a row is refused and the old copy kept. Each one taken is listed as `REVISED` even when CBO changed none of its rows, because the saved file records the commit it came from; compare its rows with the old copy to see what CBO changed. If a check fails (step 5), the run ends "Finished with failures" and exits with an error. The build reads a vintage only as saved from the pinned commit, so until it is downloaded at the new one it is left out of `projections.json` and its checks say why. Look at what CBO changed before accepting the answer by deleting the saved file. A vintage refused for its layout (not "date,variable,value", cut off, or one of the five series read missing a year) means CBO changed the dataset: see `readVintage` in `src/projections.mjs`.
5. **Review the checks.** `npm run report` shows `compilation.cbo.<vintage>.receipts`, `.outlays` and `.balance`: the vintage's first year, an actual year, against Treasury's totals as last revised, within $1 million. Record a larger difference as a known entry (the grouped form, with `"vintage"` in place of `"edition"`), saying what is known (CBO's actual year is often OMB's or an earlier Treasury figure) or "Cause not found", and run `npm run build` before the report again. If the new commit changed an older vintage's figures, its entries reopen too.
6. **Look at `projections.json`**: `newest` is the new vintage, drawn from the year after the newest finished Treasury year, and `track_record` gains an entry once a vintage's first projected year is a finished Treasury year. On the site, the Outlook tab and the Charts tab's dashed continuation (its default chart, debt held by the public with CBO's projection, and the same as % of GDP: `#/charts?show=share`) now draw the new vintage.
7. **Run `npm test`**, and open the pull request with `src/sources.mjs`, `validation/`, `data/raw/` and `data/export/`.

## A new president, Congress or Senate majority

Nothing to do: who held office (`charts/terms.json`, the Charts tab's ribbons and By president) is made from the saved rows on every build, and the pages bring the change.

- The House Historian's two pages and the Senate's two are asked for a week after they were last checked, and on the first run after any 3 January or inauguration day since then. A new president, Congress or Senate interval is drawn from the run that saves it, and the summary names each new row: "New on {page}: {row}. It is drawn from this run; check it." Read that line against the page it names.
- NARA's page of a new election is asked for from the inauguration day after it, until it is saved. Before NARA has a page (HTTP 404) the summary lists it as not published, which is not a problem.
- Until the House Historian lists a new Congress, the House's list ends before the newest day of the data, and `internal.terms.cover` is `known` and says so; it passes again once the page lists it. At an inauguration, a presidency the House Historian still shows as "present" is split into a new term only when NARA's saved page of that election names that president. Otherwise its last term ends that day and no term follows until the page lists the next president, and the check says so too.
- If a page is refused ("Could not be refreshed …", "refused in the run before as well"), look at the page. A page whose new rows would make one of the four checks fail is refused with every page that changed in that run, and the summary names the check. If the publisher has changed the page's layout, change that page's reader in `src/terms.mjs`, refresh `test/terms-fixture.mjs` by running `readPage` over the six pages (it holds their rows as read on 13 December 2026, and writes them back as each publisher lays out its page), and keep its round-trip test passing. A refused page never fails the run: the saved rows stand meanwhile.

## The bills: GovInfo's Bill Status

The Bills tab holds one Congress's money bills: `CONGRESS` in `src/billstatus.mjs` (the 119th). Each run reads GovInfo's eight JSON listings of that Congress, one a kind of measure (`hr`, `s`, `hjres`, `sjres`, `hconres`, `sconres`, `hres`, `sres`), and then only the files that changed. GovInfo answers a listing as JSON only when asked with `Accept: application/json`; asked otherwise, it answers the page's HTML, which is refused. A kind with no saved copy, or with more than `ZIP_FROM` (1,000) changed files, is read from its zip instead: GovInfo changes 6 to 524 files of a Congress a day, so only a new version of Bill Status passes it, and below it a day's changes are a few MB file by file where the H.R. zip alone is about 35 MB.

### Moving to a new Congress

From 3 January of an odd year the summary says "A new Congress: the 120th began on 2027-01-03. The Bills tab keeps the 119th Congress's bills until CONGRESS in src/billstatus.mjs is moved (see CONTRIBUTING)." It never fails the run, and the old Congress's bills stay on the tab meanwhile.

1. **Wait until each of the new Congress's eight listings names a file**: `https://www.govinfo.gov/bulkdata/json/BILLSTATUS/120/<type>`, asked with `Accept: application/json`. A kind with no saved copy whose listing names no file is refused ("the listing of … names no file, so nothing is saved for this kind until it names one") and reported on every run until it names one, and `bills/federal-<congress>.json` is written only once all eight kinds are saved: until then the Bills tab says the federal bills are coming.
2. **Branch** from `main`, and move `CONGRESS` to the new Congress.
3. **Run `npm run update`.** The first run reads each kind from its zip (about 25 seconds and 57 MB for a whole Congress; a new Congress's zips are much smaller) and lists each kind `new`. The old Congress's saved files (`data/raw/govinfo_billstatus/119-*.json`) drop out of the manifest, and the build names them as not used: delete them in the same pull request. The build writes the new Congress's file and removes the old one (`index.json`'s `files.bills` names the new file).
4. **Old links.** A bill's id carries its Congress (`119-hr-1968`), so an old link to a bill of the Congress before opens the list, and the page says once that the data does not have that bill. No test pins a Congress or a bill number, so none needs changing.
5. **Run `npm test`**, look at the Bills tab, and open the pull request with `src/billstatus.mjs`, `data/raw/` and `data/export/`. Say in it that you ran `npm run update`.

### When Bill Status is refused or not answered

- **A listing that has lost a bill** the saved copy has is refused, and the saved copy stands ("the listing of hr lacks 1 file that the saved copy has (…)"). Refused again in the next run, it fails the run: nothing in the answer tells a cut-off listing from a bill GovInfo has withdrawn. Look at GovInfo's listing. If the bill really is gone, delete that kind's saved file (`data/raw/govinfo_billstatus/119-<type>.json`) to accept the listing; the next run reads the kind again from its zip.
- **A listing or a file laid out another way** (not JSON, a file that is not a Bill Status XML, a spoiled file) is refused and reported on every run, and never fails it; the kind's saved copy stands. If GovInfo has changed the format, change `readListing` or `readBill` in `src/billstatus.mjs`, with a file of the new format in `test/billstatus/`.
- **GovInfo not answering** keeps every kind's saved copy and is asked again the next run. A zip it does not answer within 2 minutes is asked for again the next run too, and the summary names each kind with its own reason and the day it was last read in full ("Last read in full from GovInfo: …"), so a kind left stale run after run is seen. Look at GovInfo if one stays stale for days.

## Before you open a pull request

```sh
npm run build   # rebuild the database and data/export/ from data/raw/
npm test        # calculations, validation logic, the downloader, the built database, the export and the Charts files, the site's views and charts, and the page and maps themselves
npm run report  # nothing should be listed as FAIL
```

- Do not edit `data/raw/` or `data/export/` by hand. They are produced by the scripts, and the build stops if a saved file no longer matches its checksum in `data/raw/manifest.json`.
- If you ran `npm run update`, say so in the pull request. Treasury revises past months, so an update can change numbers you did not touch.
- There are no dependencies. Please keep it that way unless there is a strong reason: it keeps the code easy for anyone to read and check.
