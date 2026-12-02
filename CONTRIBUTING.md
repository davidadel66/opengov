# Contributing

OpenGov works like a wiki for public money: anyone can propose a correction or add context, and every claim has to point at a public source.

## The one rule

**Every number must trace to a published government row, and every note must cite a public source.** Nothing is typed in by hand. A new figure must carry the rows it came from. A new note must link to where a reader can check it.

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
- `sources` should be primary: Treasury, CBO, GAO, OMB, the Census Bureau, or the text of a law.

### Improve a plain-language name

Treasury's category names are reworded for general readers in `src/plain-language.mjs`. Treasury's own name is always kept in `figure_rows.description`.

### Report or explain a discrepancy

If `npm run report` shows a `fail`, something needs a person. Work out which side is wrong:

- If OpenGov picked the wrong row or did the arithmetic wrong, fix `src/transform.mjs` and add a test.
- If two official sources really do disagree, record it in `validation/known-discrepancies.json` with the fiscal year, the check id, both amounts as text (`ours` and `theirs`), and an explanation that names both figures and which one OpenGov publishes. The check then reports `known`, and fails again if either amount ever changes.

Never widen a tolerance to make a failure go away.

### Add a data source

1. Describe it in `SOURCES` in `src/sources.mjs`, with role `primary`, `supplementary`, or `validation`.
2. Download it in `src/fetch.mjs`. Save the response unchanged: the rows as returned, or as read from the response, with every amount as published. (The Census workbook is the one exception: its table is saved as read, with the workbook's SHA-256, not the .xlsx itself.) Refuse an answer that is empty or cut short, so it cannot replace a saved copy: give the source a key in `ENTRY` in `src/validate.mjs` that says what makes a row the same entry from one download to the next, and an answer without an entry the saved copy has is refused.
3. For a primary source, turn rows into figures in `src/transform.mjs`; each figure records its rows. For a validation source, add a comparison in `src/validate.mjs`.
4. Add tests in `test/`.

A source that measures the same thing independently of Treasury's accounting would be especially valuable.

## Before you open a pull request

```sh
npm run build   # rebuild the database and data/export/ from data/raw/
npm test        # calculations, validation logic, the downloader, the built database, the export, the site's diagrams, and the page and maps themselves
npm run report  # nothing should be listed as FAIL
```

- Do not edit `data/raw/` or `data/export/` by hand. They are produced by the scripts, and the build stops if a saved file no longer matches its checksum in `data/raw/manifest.json`.
- If you ran `npm run update`, say so in the pull request. Treasury revises past months, so an update can change numbers you did not touch.
- There are no dependencies. Please keep it that way unless there is a strong reason: it keeps the code easy for anyone to read and check.
