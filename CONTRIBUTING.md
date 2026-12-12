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

- If OpenGov picked the wrong row or did the arithmetic wrong, fix `src/transform.mjs` (or the module that reads that source: `src/debt.mjs`, `src/perspective.mjs`, `src/history.mjs`, `src/accounts.mjs`, `src/projections.mjs`) and add a test.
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
- A check that compares text or counts, not two amounts, cannot be recorded as known: BLS's CPI-U against FRED's (`external.bls_cpi.<fy>`) and the Census Bureau's states against its national total (`internal.census_states_sum.*`). When one fails, look at both publishers' files.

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

### Add a data source

1. Describe it in `SOURCES` in `src/sources.mjs`, with role `primary`, `supplementary`, `validation`, `context` (a denominator or price index, never added to a total) or `projection` (a forecast, kept apart from every published amount), its cadence, and what it is used for. Set `optional: true` if the site can do without it: a run that cannot download it then reports it without failing. A primary source with an `endpoint` and `max_age_days` is checked for freshness against Treasury's API.
2. Download it in `src/fetch.mjs`, through `save()`: nothing is written until every source has answered, and each file is put in place whole. Save the response unchanged: the rows as returned, or as read from the response, with every amount as published. (A workbook is saved as its rows plus the workbook's SHA-256, not the .xlsx itself.) Refuse an answer that is empty or cut short, so it cannot replace a saved copy: give the source a key in `ENTRY` in `src/validate.mjs` that says what makes a row the same entry from one download to the next, and an answer without an entry the saved copy has is refused. A source saved one file per release or vintage (`versioned`) holds a new release to the newest saved one before writing it, and keeps the earlier files.
3. For a primary source, turn rows into figures in `src/transform.mjs`, or into its own export file in a pure module like `src/debt.mjs`; each figure or cell records its rows. For a validation source, add a comparison in `src/validate.mjs`.
4. Add tests in `test/`: the downloader against the canned network in `test/fetch-harness.mjs` (a quiet run changes nothing, a short answer is refused), and the reading against the saved data.

A source that measures the same thing independently of Treasury's accounting would be especially valuable.

### Add a section to the site

A section after the gap chart is an entry in `SECTIONS` in `index.html`: `has(index, year)` says whether its data exists (its file in `index.files`, or its figure ids in the year's file), and `draw(index, year, stale)` draws it and returns whether it drew. Until both are true the section and its link in the jump row stay hidden. A section that shows a source other than Treasury's statements adds it to `uses` as it draws, so the footer names it. Put what the section shows in a pure module in `web/` (like `web/debt-views.js`) so a `test/site-*.test.mjs` can check it over every year.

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
9. **Look at what the move changes on the site.** OMB's years before 2015 are restated (the chart since 1940, the year cards, the debt and interest charts); OMB's last actual year moves on by one, so `accounts/` gains a year and the paid-out level is offered for it; `request.json` moves to the new estimate and request years; GDP for 1940 to 1947 is the new Table 10.1's. The site needs no change for any of this: it reads the years from the files. Run `npm run serve` and look at the newest accounts year, the request table in "Where it is heading", and a year card. Then bring `README.md` up to date where it names the pinned edition or OMB's last actual year ("Covered today" names both).
10. **Not part of the move**: a recorded comparison between the outgoing and incoming editions (`revision.omb_edition`, in `docs/BACKLOG.md`) is development work that needs its own spec (what it compares, its tolerance, its statuses). The pull request that first moves the pin is the first with two saved editions to test it on, if someone builds it.
11. **Run `npm test`**, and open the pull request with `src/sources.mjs`, `validation/`, `data/raw/` (the new files and the manifest), `data/export/` and `README.md`. Say in it that you ran `npm run update`.

## Adding a CBO vintage or moving the CBO commit

OpenGov reads the vintages of CBO's ten-year baseline listed in `CBO_VINTAGES` (oldest first; the last is the one drawn), each at one commit of CBO's repository, `CBO_COMMIT`, both in `src/sources.mjs`. A file at a commit never changes, so a saved number changes only when a person moves the pin. CBO publishes a new baseline once or twice a year and corrects files in place now and then. The daily run only reports a newer vintage: "Newer edition published: CBO has published a newer baseline (2026-09). OpenGov shows 2026-02 until CBO_VINTAGES is moved."

1. **Branch** from `main`.
2. **Find the commit**: `git ls-remote https://github.com/US-CBO/cbo-data refs/heads/main` prints the SHA of CBO's main branch. Check that the vintage's file is there at that commit: `https://raw.githubusercontent.com/US-CBO/cbo-data/<sha>/data/budget/ten_year_budget/annual_fy_<vintage>.csv`.
3. **Move the pins** in `src/sources.mjs`: add the vintage at the end of `CBO_VINTAGES` (keep the older ones: they give how past projections compared), set `CBO_COMMIT` to the SHA, and put the day in the comment above them. To correct the saved vintages without adding one, move only `CBO_COMMIT`.
4. **Run `npm run update`.** The new vintage is downloaded (`new`). Moving the commit also downloads every listed vintage again at the new commit, and each answer is held to the copy saved from the old one: one that has lost a row is refused and the old copy kept. Each one taken is listed as `REVISED` even when CBO changed none of its rows, because the saved file records the commit it came from; compare its rows with the old copy to see what CBO changed. If a check fails (step 5), the run ends "Finished with failures" and exits with an error. The build reads a vintage only as saved from the pinned commit, so until it is downloaded at the new one it is left out of `projections.json` and its checks say why. Look at what CBO changed before accepting the answer by deleting the saved file. A vintage refused for its layout (not "date,variable,value", cut off, or one of the five series read missing a year) means CBO changed the dataset: see `readVintage` in `src/projections.mjs`.
5. **Review the checks.** `npm run report` shows `compilation.cbo.<vintage>.receipts`, `.outlays` and `.balance`: the vintage's first year, an actual year, against Treasury's totals as last revised, within $1 million. Record a larger difference as a known entry (the grouped form, with `"vintage"` in place of `"edition"`), saying what is known (CBO's actual year is often OMB's or an earlier Treasury figure) or "Cause not found", and run `npm run build` before the report again. If the new commit changed an older vintage's figures, its entries reopen too.
6. **Look at `projections.json`**: `newest` is the new vintage, drawn from the year after the newest finished Treasury year, and `track_record` gains an entry once a vintage's first projected year is a finished Treasury year.
7. **Run `npm test`**, and open the pull request with `src/sources.mjs`, `validation/`, `data/raw/` and `data/export/`.

## Before you open a pull request

```sh
npm run build   # rebuild the database and data/export/ from data/raw/
npm test        # calculations, validation logic, the downloader, the built database, the export, the site's diagrams, and the page and maps themselves
npm run report  # nothing should be listed as FAIL
```

- Do not edit `data/raw/` or `data/export/` by hand. They are produced by the scripts, and the build stops if a saved file no longer matches its checksum in `data/raw/manifest.json`.
- If you ran `npm run update`, say so in the pull request. Treasury revises past months, so an update can change numbers you did not touch.
- There are no dependencies. Please keep it that way unless there is a strong reason: it keeps the code easy for anyone to read and check.
