# The site

`index.html` and the modules in this folder are the site: a static, dark-only page with no dependencies and no build
step, which reads `data/export/` (see the README at the root for what is in it). Every chart and diagram is SVG drawn
here by hand. Run `npm run serve` at the root and open http://localhost:4173.

## Tabs and addresses

The page has eight tabs, each with its own address: Overview, Debt, Interest, Trust funds, Outlook, States, Charts and
About. `web/route.js` holds them (`TABS`, in the order of the bar) and the grammar of the address, and is pure:

```
#/<tab>?<key>=<value>&…        e.g. #/states?fy=2026&map=per_person&st=CA
```

| key | tabs | values (default first) | a change |
|---|---|---|---|
| `fy` | the tabs that show a year (all but Charts and About) | a fiscal year of `index.json`; always written | a step in the history |
| `show` | overview, debt, interest, outlook, charts | dollars, share, real, per_person | replaces the step |
| `group` | overview | purpose, agency | replaces |
| `measure` | overview | paid, committed | replaces |
| `range` | overview | 2015, 1940 | replaces |
| `at` | overview | the path of branches open in the diagram, ids joined by `/` | a step |
| `fund` | trust-funds | the file's first fund; oasi, di, hi, smi | replaces |
| `map`, `view` | states | total, per_person; map, ranked | replaces |
| `st` | states | a state's USPS code: its page, in place of the map | a step |
| `s` | charts | none (the catalog's first preset); up to 4 series ids in the order of their colours, an empty slot left empty (`s=,yield_10y`); `s=` is no series; ids past the fourth are left out, and said so | replaces |
| `t`, `from`, `to`, `cbo`, `tbl` | charts | published, index, yoy; the series' first and last years (YYYY; a `to` before `from` becomes `from`, and the toast says so); 1 where a series chosen has CBO's projection, else 0; none or 1 (the table) | replaces |
| `notes` | any | `open` opens every note | replaces |

A key at its default is left out of the address, except `fy`, so a shared link keeps its year after the default year
moves on. `parseRoute(hash, index, shown)` reads an address: an unknown tab, a tab the site does not show, an unknown key
or value falls back to its default and is named in `dropped`; series ids past the fourth are in `over`, and `said` gives
the sentences for what else the page changes in an address ("Up to 4 at once: {ids} was left out.", "The last year asked
for, {to}, is before the first: the chart shows {from}."), which the toast gives rather than that they are not in the data. `formatRoute(view, index)` writes one. `navKind` says
whether a change is a step (`push`) or not (`replace`), by the table above; another grouping or measure replaces even
where it cuts the diagram's path back. `LEGACY` maps the anchors of the old page of one column
(`#debt`, `#history`, …) to their tabs; `#history` opens the gap since 1940 without changing how amounts are shown.

In `index.html`, `go(patch, { push })` is the only way what the page shows changes: it merges the patch into `state`,
writes the address (`history.pushState` where `navKind` says the change is a step, else `replaceState`, keeping the place
scrolled to in the entry left; `push: true` where the change cannot say so itself, as for a Charts preset), and draws
what changed. Back and Forward (`popstate`), and an address typed or followed (`hashchange`), read the address again and
restore the place scrolled to. Checks that need the data are the page's: a diagram path the year does not have is cut
back to its deepest level, a state code the year does not have is dropped, and the address is replaced; a part of an
address that was not used is said once, in `#toast`. A tab chosen in the bar scrolls to the top, focuses the tab's
heading and names the window ("Debt, 2026 · OpenGov"); loading the page and Back do not move the focus.

## What draws when

`render()` is the one entry that draws, and only its newest call may (web/lib.js `newest`). It draws Overview, Debt,
Interest, Trust funds and Outlook every time, whichever tab is shown. The map and a state's page are drawn only while the
States tab is shown: the outlines and the module that reads them come from a CDN (web/map.js, loaded the first time the
map is wanted), and the map measures itself, which it cannot do while hidden. Showing the States tab draws it when the
year or what it shows has changed since it was last drawn, and otherwise measures the map again. The ranked view is drawn
with the map, which is still made in its place (hidden): the map says which places have an outline. Going back to the map
shows it before colouring it, because colouring it measures it. About is drawn from
`index.json` and `perspective.json` (web/about-views.js). Charts too is drawn only while it is shown (see "Charts"):
`chartsKey` is what it was drawn for, and showing the tab draws it again only when that has changed.

A tab is offered when its data exists on the site (the debt and interest when the default year has their figures, the
trust funds and the outlook when their files exist, the states when any year has award data), so the tabs never change
with the year. A year without a tab's data shows the tab's empty state, with a button to the default year. The Charts
tab is offered while `index.json` names its catalog (`files.charts`); without it, `#/charts` opens Overview and says so,
and the ways to Charts on the other tabs are hidden.

## Notes and tags

Explanations sit behind an ⓘ; anything that changes what a number means also stays in view as a tag. `web/info.js` makes
both, and is the only place their behaviour lives:

- `infoPair({ topic, body, cls, id, buttonId, open })` makes an ⓘ (`button.i`, named "About: {topic}") and its note
  (`div.info.<cls>#<id>[role=note]`, hidden until opened). `infoFor(el, { topic, button, open })` wires an ⓘ to a note
  that is already in the markup (`#show-note`, `#flow-note`, `#timecap`); each later call closes it again, as every
  redraw closes every note. `tagButton(tag, note)` makes a tag: one button whose words stay in view, described by its
  note (`aria-describedby`) and named by its words and ", explanation". `tagFor(el, tag, { open })` is the same for a note
  already in the markup (`#landnote`, `#st-counties-note`, `#st-budget-cap`): made and wired once, given the tag's words
  again at each draw.
- A press opens or closes a note inline, under what it is about (several can be open); Escape on the trigger or in the
  note closes it and gives the focus back to the trigger; its × closes it on a touch screen. Handlers are attached as each
  button is made; nothing is looked up by id. The address's `notes=open` draws every note open.
- `RULES` says what a tag's words must hold, by its rule (`gap`: a dollar amount and a word such as ≠, below zero or not
  drawn; `projection`: "not money spent"; `measure`: both names; `kept`: "in dollars"; …), and `checkTag(tag)` names
  what is wrong. The tests use the same table.

A view (web/views.js and the files beside it) keeps its whole `note`, and gives `tags: [{ rule, words, names?, body }]`
beside it. In the main diagram a level's note is its `background` (behind the ⓘ beside the level's name: whose figures,
the edition, the linkage of recipients), then the note of each of its tags, each sentence once: the parts that miss the
total (`Parts $1.64T − $60.9B below zero = $1.58T`), OMB's total beside Treasury's, committed beside paid out, what is not
drawn, OMB's rounding. The tags go in the bar over the diagram (`#diagram-tags`), with "Diagram in dollars" while
"Show amounts as" converts; their notes open in the trail. Under the chart of the gap (`#trend-tags`): the gap of the year
beside how total debt moved, the years a way of showing amounts cannot convert, and "No CBO projection in this mode";
in its legend, the projection's tag while the projection is drawn, and its ⓘ, whose note is the whole caption (`#timecap`).
The debt, interest and trust-fund tabs carry "In dollars" in a converted mode (web/perspective.js `dollarsOnlyTag`).

On the Debt and Interest tabs a block's note is its `background` (behind the ⓘ at its heading, opening under it) and
then the note of each of its `tags`, each sentence once (web/debt-views.js `tagsIn` lists them in the order drawn):

- Debt: the split of total debt leads (no lead sentence), with `≠ {d}` where its parts miss total debt and
  `Parts on {day} · total on {day}` where they are for another day. Who holds it: OFS-2's rounding to $0.1 billion, the
  quarter not yet broken down and the Federal Reserve's calculation behind the ⓘ; `Rows ≠ heading by {d}`, and
  `Holders on {day} · heading on {day}` for a quarter that ends on a weekend; the breakdown under it with
  `≠ {d} (rounding)` (plain `≠ {d}` beyond what rounding can make); `+{n} more`. Which accounts hold the rest:
  `Rows ≠ Schedule D by {d}`, `Schedule D {s}, off by {±d}` in a finished year, and in a year in progress
  `{day} statement · Debt to the Penny {day}: {amount}`. Table 6's steps: what the table is behind the ⓘ;
  `Table 6 starts ≠ Table 5 by {d}` and `Table 6 off by {d}`; then three rows, each a published line: at face value
  (with `Face value {x} · budget measure {y}` where they differ), owed to its own accounts, and total debt (with
  `≠ {d}` where Historical Debt Outstanding's two year-ends give another change).
- Interest: three tiles (what interest cost; the same in dollars of every $100 spent, over a bar filled to the share;
  the largest purpose it cost more than, with a bar for each); the steps' ⓘ says which lines are published; the rate
  chart's line carries `All interest-bearing debt (excl. TIPS and FRNs)` with what Treasury's average leaves out behind
  it, and two labels on the chart, each a button that opens its month (`{r}% {Mon YYYY}` at the month marked,
  `lowest September: {r}% ({yyyy})`), placed clear of the lines where the chart has room, with a hairline to the point
  when away from it.
- Trust funds (web/trust-views.js): the four funds are cards (`div.funds`, each card the fund's button, `aria-pressed`):
  its name (the short one on a phone), what it held at the close of the year on show (with the day in a year in
  progress), and a bar a year of what it held at each year-end, the year in progress faint and marked "so far". Then three
  tiles, In (what money in counts behind its ⓘ), Out and `In − out (Table 8)`; under them, in one row, the tiles' tags
  (`Out ≠ Table 5 by {d}` where Table 8's money out is not the fund's own line of Table 5, the hospital fund's every year;
  `In − Out differs by {d}` where Table 8's own excess is not in less out) and, in a year in progress,
  `FY{fy} so far, through {Mon YYYY}`. The holdings row `Holdings {start} → {end} · {±change} (calculated)` carries
  `≠ in − out by {d}` where the change is not Table 8's excess. The chart "Holdings at year-end" has its ⓘ (which close
  each bar is; the Trustees), a legend with the unit at its end, and `{years} not drawn` for years Table 8 gives no
  holdings, whose note says what each statement prints: `Table 8 of the {Month YYYY} statement prints no holdings for this
  fund`, and where the next year's statement gives the fund's holdings at the start of that year, that amount (the
  holdings row of such a year says the same). Last, the line to the Trustees' reports. `tagsIn(model)` and `sheetsIn(model)` list the tags and pop-ups in
  the order drawn.
- Outlook (web/outlook-views.js): a copy of "Show amounts as" with real terms and per person drawn but not pressable
  (CBO publishes no projected price index or population; its ⓘ says so). Two dashed tiles, each headed
  "CBO projection · not money spent": the deficit and debt held by the public in CBO's last projected year. The line under
  them names the vintage, with the old lead sentence behind its ⓘ, and the tag of the way amounts are shown
  (`CBO's GDP · BEA's GDP` as a share of GDP; `In dollars` in real terms or per person). The legend of the three small
  charts is drawn (a line, a dashed line, a ring) with its old words behind its ⓘ (`.legend-words`); each small chart's
  caption is behind the ⓘ at its title, and what it does not draw is a tag under it. How past projections compared is a
  grid (`pastGrid`): a row per series, a column per vintage's first year (finished years only), each cell `○ CBO {p}` and
  `● Treasury {a}`, both amounts that open their pop-ups, under the tag `CBO projection · not money spent`; on a phone each
  row is a list. The President's request carries `A proposal, not law and not money spent` (and a gap tag where the
  purposes miss total outlays), with symbol headings (○ OMB's estimate, ● Treasury, ◌ the request); on a phone one sticky
  row of shorter headings replaces the labels each card used to repeat.
- States (web/state-views.js): over the national map, `#landcap` holds the badge of the day the award figures are from
  (`As recorded {Mon D, YYYY}`, `recordedBadge`), the tag `Not final` exactly when the year's awards are not settled
  (`Not final · so far` in a year in progress; `lateAwards` behind it; `lateTag`) and the tag `Awards, not total
  spending`, whose note is `#landnote` (`landNote`: what the map counts, and that award money is a different measure).
  `landTags` gives all three, and `Top colour from {x}` beside the scale where the colours stop short (`capNote` behind it).
  Total / Per person has `#pop-i`, whose note `#pop-note` says what per person divides by (`populationNote`); each state's
  pop-up says it too. Map | Ranked (`[data-view]`, `view=ranked`, in place of the step it is in): the ranked view
  (`#ranked`, `rankedRows`) lists the places on the map in the map's measure, largest first, a bar each on one scale from
  zero, a row a button that opens the state's page (a step); its last line is the map's total (`Total, 50 states + DC`,
  with "(not per person)" per person). Under the map, `#landstat` gives that total, worked out by OpenGov (`mapTotal`,
  an amount with its pop-up; said once, so not again in the ranked view), and the tag `+{sum} in 5 territories, not
  drawn`; `#territories` gives each territory's amount, which open their pop-ups (ranked among the territories) and add
  up to the tag's (`landStat`). On a state's page: `#st-cap` holds only the badge and `Not final`; the headings are "What
  it was for", "Where in {state}" (with `countyTag` beside it: `Counties {a} ({p} of {b}) · {c} in no county`, whose note
  is `#st-counties-note`) and "State budget, {year}" (with `State government only (not cities, counties, schools)`, whose
  note is `#st-budget-cap`, `budgetTag`). The trails of a state's two diagrams draw their tags (from `account()`, and the
  budget's `Sides drawn to {x}` and what is below zero) with the notes under them, and a level's background behind an ⓘ,
  as over the main diagram. A tag whose note is already in the markup is made once with web/info.js `tagFor`.
- The charts since 1940 on both tabs: under the heading, a copy of "Show amounts as" (`.show-mini`, made again at each
  draw; pressing it is `go({ show })`, the same choice as Overview's switch), the ⓘ whose note is the whole caption,
  and "Open in Charts →" (while Charts is offered; also under the chart of the gap, `#trend-open`); the legend names
  whose amounts the line is (`OMB / Treasury`), with
  the projection's tag while it is drawn and, as tags, the years a way of showing amounts cannot convert and "No CBO
  projection in this mode".

Inside a purpose of the main diagram, the tag that sets OMB's total beside Treasury's names Treasury's statement where its
amount is a later statement's than the diagram's (`Treasury (Sep 2018 statement) $631B · OMB differs by $32.6B`), so
Treasury never gives two amounts for one purpose in view without saying whose. The Interest tab's tiles say "so far" on
every amount of a year in progress. A link in a pop-up to a tab names the year of the pop-up (`#/debt?fy=2020` from 2020's
gap, opened from the chart while another year is on show), and following it opens that year.

On Overview, also: the note behind the switch (`#show-note`, web/perspective.js `showNote`), the note on how to read the
diagram (`#flow-note`, web/views.js `DIAGRAM_NOTE`), and the hint over the diagram (`#hint`), shown on the first visit
only: the browser keeps `og.hint` in `localStorage` once it has been shown or dismissed, every read and write inside
try/catch, so a browser that keeps nothing shows it each time. It counts as shown only once Overview is (`showTab`), so a
first visit that starts on another tab still sees it there. On a phone the long names of the purposes and sources of
money go by shorter ones (web/views.js `PHONE`); the tooltip, the screen reader and the pop-up keep the full name.

## Charts

The Charts tab draws up to four series of `data/export/charts/` (src/charts.mjs builds the catalog and the series files)
on one calendar time axis. web/charts-views.js says what is drawn and where, and is pure; web/charts-page.js draws it
(`drawCharts(ctx, stale)` from `render()`, `wireCharts(ctx)` once for the controls in the markup). `ctx` is what the
page shares: `store` (what the tab keeps between drawings, `chartsStore()`), `state`, `go`, `render`, `openSheet`,
`closeSheet`, `tipShow` and `hideTip`, `toast`, `use` (the sources line), `dropped` (a part of the address the data
does not hold), `tagPair`, `data()` (index, perspective, projections, history) and `persp()`.

- **Periods.** `periodBounds(key)` gives a period's first and last day: `FY<y>` (October to September from 1977, July
  to June from 1844 to 1976, January to June in 1843, the calendar year before; July to September 1976 is in none),
  `YYYY`, `YYYY-Qn`, `YYYY-MM`, `YYYY-MM-DD`. Time across the chart is in days. `placeOf(def, key)` puts a point by its
  kind: a flow is a step across its period; a value of a day on that day; a stock keyed by a period (a month-end level
  BLS keys by its month, `job_openings`) on the period's last day; an average, rate, index or count at its middle.
- **Choosing.** `slotsOf` and `toggle`: a series takes the first empty slot and its colour (`SLOTS`: blue, amber,
  teal, violet) and keeps it while it stays chosen; removing one leaves its slot empty in the address; a fifth is
  refused (`FIFTH`). `selectionOf(state, catalog)` reads the state against the catalog: unknown ids dropped and named,
  the transform drawn, whether CBO's projection is (by default where a series chosen has one), the years. With no `s`
  in the address the page opens `presetsOf(catalog)[0]` (`presetPatch`) before it draws anything, since the way of
  showing amounts is the whole site's.
- **What is drawn.** `chartsModel({ catalog, state, files, index, P, Pr, H })`: each series' points as published, as
  `index` (each divided by its first point in the first year every series has one, times 100), as `yoy` (against the
  same month, quarter or fiscal year a year before, 52 weeks for a weekly series), or converted with
  web/perspective.js `convert()` (only series whose catalog `converts` names the mode; a stock with its own month's
  price index). A transform is offered only when every series chosen allows it (`offerOf`, with the reasons); a series
  the mode does not convert is drawn as published. Panels: one an axis key after the change (`percent:of_gdp`,
  `usd_real:<kind>`, `usd_per_person:<kind>`, `index:common`, `percent:change_yoy`), never two units on one axis.
  Seasonal adjustment is part of an axis key where one unit is published both ways (`usd:flow:month:sa`,
  `usd:stock:sa`, `index:1982-1984=100:sa`, `persons:sa`), so series that share an axis share their adjustment, and
  an adjusted series' unit label names it.
  CBO's projection (web/outlook-views.js `seriesTail`) follows a series that has one after the newest finished year, in
  dollars or as CBO's own shares of GDP, dashed on a band. A fiscal year not over is never a point.
- **Tags** (`model.tags`), each thing said once: `CBO projection · not money spent`; `CBO's GDP · BEA's GDP` as a share
  of GDP; `{short}: CBO {years} not drawn` where CBO gives no share; `No CBO projection in this mode`; `FY{fy} so far
  ({n} months) not drawn` (the amount so far, "in dollars of each year" when amounts are shown another way, and a link
  to Overview behind it); `{years} not drawn` where a mode cannot convert; one tag for the series whose lines break at
  the same periods for the same reason (a month never published, a change with no value a year before), naming each
  (`{short} · {short}: {periods} not drawn`), the reason a never-published value is not drawn being the series' own
  facts about it where the catalog gives them (`gapFacts`); one `{short} · {short}: not converted` for the series a
  way of showing amounts does not convert; `Jul–Sep 1976 not drawn` where a fiscal-year line steps over the
  transition quarter.
- **Where it goes.** `chartSize(pageWidth, windowHeight, model)` and `chartGeometry(model, width, height)`: the panels
  stacked (each at least 120 high), amounts up each side on one round step, the unit at each panel's top left (two
  rows where it does not fit), a change of source (`seams`, and where GDP changes from OMB's to BEA's in a share of
  GDP) as a hairline through its own panel with its words on a row over it, the years along the bottom
  (`dateTicks`), flows as steps (`stepPath`), more points than pixels through `envelope` (each column's lowest and
  highest, and the first and last). The label of each line is at its right end in the margin, spread so none touch;
  on a phone, where that margin would take the plot, the panel's series are named in their colours on a row over it.
- **Pointing.** `tipAt(model, day)`: each series' own point (the one whose period holds the moment; for a series of
  days the nearest within half its spacing), with its own period, and the lead flow's period shaded. CBO's projected
  point says so after its period (`FY2030, CBO projection`) and carries CBO's pill, in the tooltip, the values pinned
  and the slider's words. A click or Enter
  pins the values under the chart (`#ch-readout`), each an amount that opens its pop-up (`pointPart`, `pointSheet`):
  Treasury's figures and OMB's cells give the pop-up the rest of the site gives them; any other point its source,
  measure, period, the request that returns it, and its FRED id as a link only; a calculated point says how and from
  what; a restated month gives the later figure. The keys on the chart: ← and → from point to point of the first
  series, Page Up and Page Down a year, Home and End.
- **Table, CSV, link.** `tableOf(model)` (newest first, at most 500 rows), `csvOf(model)` and `csvName(model)` (spec
  §8.6), the link copied with the clipboard or, where there is none, shown selected in a box.
- **Loading.** The catalog when the tab is first shown (`loadCatalog`); each series' file, only the decade parts the
  years need (`partsFor`, `loadSeriesPart`, joined with `joinParts`), when chosen. The chart is drawn at once, a chip
  reading "Loading…" until its file arrives; a file that cannot be loaded says so on its chip with Retry
  (`forgetSeriesPart`), and the others draw.

- **The list of every series** (`#ch-panel`): from 1100 pixels a sticky side panel beside the chart (`PANEL_FROM`,
  `SIDE`); below, a sheet over the page that `#ch-add` ("+ Data (n)") opens: `role=dialog`, `aria-modal`, named by its
  head "Data · n of 4", 85% of the window high, with a grab handle and Done. The focus goes to the search; Tab goes round
  Done, the search and the list (`focusables`); Done, Escape and a press on `#ch-scrim` close it and give the focus back
  to "+ Data". Choosing a series leaves it open. In it: `#ch-search` (`matches`: every word typed, in any case, in the
  title, short name, publisher, code or FRED id; the address does not keep it), and `#ch-list` (`listOf`): the catalog's
  categories in order as `<details>` with their counts (`Prices · 8`) and an ⓘ (pressing it opens the category too), those in no group
  first and each group nested; a series of a category the catalog does not name comes last, under its key. A row is
  `button.ch-row[data-series][aria-pressed]`: its swatch (filled in its slot's colour while chosen), its short title, and
  `rowLine`: its newest value in its unit (the publisher's decimals), the period, its publisher, and "to {Mon YYYY}"
  where it ends further behind the day the data last changed than its frequency allows (`lateOf`, `LATE_AFTER`: 14 days
  for a daily series, 21 weekly, 100 monthly, 200 quarterly, 550 yearly, 400 a fiscal year). Its ⓘ opens under the row
  (`seriesNote`, spec §8.8): what it is; publisher, program and code · how often · its adjustment · calendar or fiscal ·
  how it is revised; "Also on FRED as {id} ↗" (a link only) and whose numbers OpenGov takes; its facts; "Not the same
  as …"; "Why: …". A press on a row is `toggle` (the same step of the history); a fifth is refused with `FIFTH` in
  `#toast`. The list is made again only when the catalog or the search changes (so a row keeps the focus); each drawing
  marks the rows chosen and opens the category of a series chosen since (by a preset, an address or a chip).
- **Presets** (`#ch-presets`): a chip each of `presetsOf(catalog)`, pressed while the chart is exactly that preset's
  (`presetOn`); a press is a step of its own and sets all the preset names, its way of showing amounts included (the
  reader's choice). With nothing chosen they are the cards of `#ch-empty` instead. Arriving with no `s` opens the first
  preset's series, transform, years and projection, but not its way of showing amounts, which stays the site's.
- **Lines that move together**: where the series chosen come from more than one category, an ⓘ at the end of the legend
  (`TOGETHER`).
- **Units.** A rate, an index or a spread as published keeps its publisher's decimals ("194.9", not "194.900"; `pointText`,
  `valueText(unit, v, text)`); calculated, converted or projected, the unit's. Homes started (`housing_units`, the Census
  Bureau's thousands at an annual rate) are whole homes a year, "1.5M" up the side; money in thousands (a household's
  income, income per person, `usd:average`, `usd_chained_2017`) reads "$40K" up the side. Axes the phase-2 sources added
  (`index:2006-01=100`, an index based on a month; `usd:average`) never share a panel with another axis. A series'
  `unit.published_as` and `unit.scale` may be null where its sources publish in different units (the budget series, OMB's
  millions then Treasury's dollars; `gdp`; `fed_holdings`): each point's own source says (`Source.published_as`).
- **Calculated points** (a spread, the Federal Reserve's holdings, a fiscal year's GDP) give their value exactly (money to
  the cent), how, and each input as published with its unit, source and request; an index or a change gives both its
  published inputs exactly (money and chained dollars to the cent, a count in whole units, an index as printed), so its
  sum works out, and the result before it is rounded for the chart. A figure made of several published rows
  (a sum of Table 9's lines) has no one text: its pop-up says the request returns its rows. A point a way of showing
  amounts cannot convert is named in its tag by its fiscal year, or by its day where it is not a year's end (the newest
  day of the debt, never "2027").
- **The plot**: a slider over the days drawn (`aria-valuemin`, `aria-valuemax`, the value where the keyboard is, its
  words what is there). The hairline and the shading are drawn in each panel's own frame, never across the rows of words
  between panels or the labels at the ends; pointing or clicking outside the plot shows and pins nothing.
- **Sources**: a Board point's source is its release (`table`: H15, H41, H6, G17, G19, Z1, H10, DSR), the Board's Unique
  Identifier (`code`), the day the Board prepared the file, and a GET of the release's whole zip; a daily series' point
  (`dollar_index`) names the saved file of its calendar year (`data/raw/fed_ddp/H10/<year>.json`), dated the day the
  file its rows were taken from was prepared, so a new day changes only the newest decade part; a quarterly one
  (`debt_service`) is keyed `YYYY-Qn` (`period_format` 'quarter'); a Daily Treasury
  Statement point's, the account's name that year and the column its balance is in; a Census point's, the release's zip
  (Table H-5's, the workbook and its row); FHFA's, its whole master file. `dollar_index` has no point on days the Board
  marks ND; `fed_remittances` and `trade_balance` cross zero (the catalog's `crosses_zero` list names every series that does).

## Pictures

Each headline number has a line under it (`svg.spark`, web/chart-draw.js `spark`, web/perspective.js `sparkOf`): every
finished year of the index, converted as the number is, zero at its bottom, a gap where a year cannot be converted, and
the year on show a dot when it is finished. The year in progress is never on it. The chart of the gap has its amounts up
the side from zero (`yTicks`; "$4T", "20%", "$20K"), and a label at the widest gap of the years drawn, as shown
("Widest: $3.13T, 2020"), a button that opens that year's gap; `placeLabels` puts it where it is clear of both lines.
The rate chart's two labels use it too (web/interest-views.js `rateChart`).

## Sources line

The footer names the sources of the tab on show, one pill each (Treasury, OMB, CBO, BEA, BLS, Census, Fed Board, FHFA,
USAspending.gov), with the full words in the pill's title. On Charts the Treasury, BEA, BLS and Census pills name the
publisher alone (`census_series` for the Census Bureau's series: its retail sales are not its population estimates). Each drawing adds what it draws on to its own tab's set (`use(tab, key)`); the
main diagram adds OMB's accounts or USAspending.gov's programs while a purpose shows them. About lists every source of
`index.json` by its role instead; while the Charts tab is not offered it leaves out the sources only that tab would show
(role `series`, unless what is left of its use is a cross-check, as for the Federal Reserve Board's releases: then it is
listed under Validation), and the words of any source's use or title that name it (web/about-views.js `usedWithoutCharts`). The words about the price index (in the pop-ups, on About and on the BLS pill) are
built from `perspective.json`'s `sources.cpi` (`publisher`, `republished_by`; a file without them names FRED by its
source key), so the page never names a source the numbers did not come from. A real-terms pop-up links the saved files
its months are read from, each named by the months it holds (`sources.cpi.files`): the year's `cpi_raw_paths`, or a
balance's own month's file, and the base year's (web/perspective.js `cpiSaved`).

## Files

| File | What it is |
|---|---|
| `route.js` | the tabs and the address (pure) |
| `info.js` | the ⓘ, the tag, their notes, and `RULES` |
| `about-views.js` | what the About tab says (pure) |
| `lib.js` | loading the data, formatting numbers, `h()` |
| `views.js` | what each federal diagram and pop-up shows |
| `accounts-views.js` | inside a purpose, OMB's accounts and the toggle with USAspending.gov's programs |
| `chart-draw.js` | where the points, lines, labels, seams and steps of a chart go |
| `history-views.js` | the gap since 2015 or since 1940, the cards of the years before 2015, the charts since 1940 |
| `debt-views.js`, `interest-views.js`, `trust-views.js`, `outlook-views.js` | what each of those tabs shows |
| `perspective.js` | what "Show amounts as" gives, and the words about how each amount was converted |
| `state-views.js` | the state diagrams, map notes and pop-ups |
| `charts-views.js` | what the Charts tab draws and where (pure) |
| `charts-page.js` | the Charts tab, drawn |
| `map.js`, `map-draw.js` | loading the outlines (CDN), and drawing the maps from them |
| `county-outlines-2023.json` | the few county outlines the CDN file lacks |

## Tests

`test/site*.test.mjs` check the site against `data/export/` and made-up data, without a browser:
`site-route.test.mjs` the address, `site-about.test.mjs` the About tab, `site-info.test.mjs` the ⓘ, the tags and their
rules over every view of Overview, every year of the Debt and Interest tabs, every year and fund of Trust funds, every
way of showing amounts on Outlook and every year of States, `site-page.test.mjs` the page itself (its
own script run against stand-ins for the browser, the history, the address and `localStorage` included: every ⓘ and tag
on Overview, Debt, Interest, Trust funds, Outlook, States and Charts, the words in view with every note closed, at most 25 words to a sentence outside a note,
the copies of "Show amounts as"; the Charts tab, with stand-ins for `Blob`, `URL.createObjectURL` and the clipboard:
its side panel, search and rows, the phone's sheet and its focus, the presets, and its address opened again in a new tab
drawing the same chart), `site-charts.test.mjs` the Charts model on a made-up catalog of every frequency and on the real
`data/export/charts/`, and one file for each view.
